(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NightfallSpeechFacts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 3;
  const kinds = [
    'vote',
    'intention',
    'notification',
    'opportunity',
    'chronology',
    'remaining_turns',
    'self_seat',
    'role_claim',
    'inference',
    'quotation',
  ];
  const values = [
    'cast',
    'eligible',
    'ineligible',
    'good',
    'wolf',
    'saved',
    'guarded',
    'wolf_target',
    'witch_victim',
    'poisoned',
    'can_shoot',
    'had_turn',
    'responded',
    'has_following',
    'past',
    'current',
    'future',
    null,
  ];
  const stages = ['initial', 'pk', 'discussion', 'lastWords', 'night', null];
  const sources = ['official', 'public_speech', 'private_notice', 'player_claim', 'inference'];
  const claimSchema = {
    type: 'object',
    properties: {
      text: { type: 'string' },
      kind: { type: 'string', enum: kinds },
      source: { type: 'string', enum: sources },
      certainty: { type: 'string', enum: ['certain', 'uncertain', 'hypothetical'] },
      round: { type: ['integer', 'null'] },
      stage: { type: ['string', 'null'], enum: stages },
      subjectSeat: { type: ['integer', 'null'] },
      targetSeat: { type: ['integer', 'null'] },
      value: { type: ['string', 'null'], enum: values },
      affirmed: { type: 'boolean' },
      evidenceRefs: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'text',
      'kind',
      'source',
      'certainty',
      'round',
      'stage',
      'subjectSeat',
      'targetSeat',
      'value',
      'affirmed',
      'evidenceRefs',
    ],
    additionalProperties: false,
  };
  const stageOf = (entry) => (entry.lastWords ? 'lastWords' : entry.pk ? 'pk' : 'discussion');
  const speechRef = (entry, index) => 'speech-' + (entry.sequence ?? index + 1);
  function catalog(context, compact = false) {
    const entries = [];
    for (const record of context.voteHistory || [])
      for (const ballot of record.ballots || [])
        entries.push({
          id: 'vote-' + record.round + '-' + record.stage + '-' + ballot.seat,
          kind: 'vote',
          round: record.round,
          stage: record.stage,
          subjectSeat: ballot.seat,
          data: { target: ballot.target, eligible: ballot.eligible },
          ...(Number.isInteger(record.publicOrder) ? { publicOrder: record.publicOrder } : {}),
        });
    for (const record of context.selfVoteHistory || []) {
      const id = 'vote-' + record.round + '-' + record.stage + '-' + context.seat;
      if (!entries.some((entry) => entry.id === id))
        entries.push({
          id,
          kind: 'vote',
          round: record.round,
          stage: record.stage,
          subjectSeat: context.seat,
          data: { target: record.target, eligible: record.eligible },
        });
    }
    (context.speeches || []).forEach((entry, index) =>
      entries.push({
        id: speechRef(entry, index),
        kind: 'speech',
        round: entry.round,
        stage: stageOf(entry),
        subjectSeat: entry.seat,
        data: { sequence: entry.sequence ?? index + 1, ...(compact ? {} : { text: entry.text }) },
        ...(Number.isInteger(entry.publicOrder) ? { publicOrder: entry.publicOrder } : {}),
      }),
    );
    (context.privateHistory || []).forEach((entry, index) =>
      entries.push({
        id: 'private-' + (index + 1),
        kind: 'private',
        round: entry.round,
        stage: entry.stage,
        subjectSeat: context.seat,
        data: { type: entry.type, ...entry.data },
      }),
    );
    entries.push(...publicDeaths(context));
    (context.publicEvents || []).forEach((entry, index) =>
      entries.push({
        id: 'event-' + (entry.publicOrder ?? index + 1),
        kind: 'public_event',
        round: entry.round,
        stage: entry.phase,
        ...(Number.isInteger(entry.publicOrder) ? { publicOrder: entry.publicOrder } : {}),
        data: compact ? {} : { text: entry.text },
      }),
    );
    if (context.currentVote)
      entries.push({
        id: 'current-vote',
        kind: 'eligibility',
        round: context.round,
        stage: context.currentVote.stage,
        subjectSeat: context.seat,
        data: { ...context.currentVote },
      });
    if (context.speechTurn)
      entries.push({
        id: 'current-turn',
        kind: 'turn',
        round: context.round,
        stage: context.speechTurn.stage,
        subjectSeat: context.seat,
        data: JSON.parse(JSON.stringify(context.speechTurn)),
      });
    return { version: VERSION, seat: context.seat, round: context.round, entries };
  }
  function validClaim(claim, speech, roomSize) {
    if (
      !claim ||
      typeof claim !== 'object' ||
      Array.isArray(claim) ||
      Object.keys(claim).length !== claimSchema.required.length ||
      claimSchema.required.some((field) => !Object.hasOwn(claim, field))
    )
      return false;
    return (
      typeof claim.text === 'string' &&
      claim.text.trim().length > 0 &&
      speech.includes(claim.text) &&
      kinds.includes(claim.kind) &&
      sources.includes(claim.source) &&
      ['certain', 'uncertain', 'hypothetical'].includes(claim.certainty) &&
      (claim.round === null || (Number.isInteger(claim.round) && claim.round >= 1)) &&
      stages.includes(claim.stage) &&
      [claim.subjectSeat, claim.targetSeat].every(
        (seat) => seat === null || (Number.isInteger(seat) && seat >= 1 && seat <= roomSize),
      ) &&
      values.includes(claim.value) &&
      typeof claim.affirmed === 'boolean' &&
      Array.isArray(claim.evidenceRefs) &&
      claim.evidenceRefs.length <= 12 &&
      claim.evidenceRefs.every((ref) => typeof ref === 'string' && ref.length <= 100)
    );
  }
  function invalidReview(message) {
    const error = new Error(message);
    error.code = 'SPEECH_REVIEW_INVALID';
    throw error;
  }
  function validateReview(review, speech, context) {
    if (
      !review ||
      typeof review !== 'object' ||
      Array.isArray(review) ||
      Object.keys(review).length !== 2 ||
      !Array.isArray(review.claims) ||
      review.claims.length > 128 ||
      !Array.isArray(review.uncertainties) ||
      review.uncertainties.length > 128 ||
      !review.claims.every((claim) => validClaim(claim, speech, context.players.length)) ||
      !review.uncertainties.every(
        (item) =>
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          Object.keys(item).length === 2 &&
          typeof item.text === 'string' &&
          item.text.trim() &&
          speech.includes(item.text) &&
          typeof item.reason === 'string' &&
          item.reason.length <= 1000,
      )
    )
      invalidReview('结构化事实格式或原文定位无效。');
  }
  const ruleMessages = {
    SPEECH_SELF_VOTE: '历史投票陈述与正式票型矛盾',
    SPEECH_VOTE_ELIGIBILITY: '本人当前投票资格陈述与规则不符',
    SPEECH_PRIVATE_SOURCE: '系统通知陈述与本人可见通知矛盾',
    SPEECH_OPPORTUNITY: '发言机会陈述与实际顺序矛盾',
    SPEECH_CHRONOLOGY: '发言先后关系与实际顺序矛盾',
    SPEECH_REMAINING_TURNS: '本批后续发言安排与当前阶段矛盾',
    SPEECH_PUBLIC_DEATH: '出局陈述与正式公开记录矛盾',
  };
  function privateActionClaim(text, value) {
    if (/被守|被救|被毒|获救|救我|守我|守护成功|守住|守救|同守同救/u.test(text)) return false;
    const action =
      value === 'guarded'
        ? /空守|守(?:护)?(?:了|过)?(?:自己|\d|[一二三四五六七八九十])/u
        : value === 'poisoned'
          ? /(?:毒(?:了|过|杀)?|毒药(?:毒(?:了)?)?)(?:自己|\d|[一二三四五六七八九十])/u
          : /(?:救(?:了|过)?|解药(?:救(?:了)?)?)(?:自己|\d|[一二三四五六七八九十])/u;
    if (!action.test(text)) return null;
    if (
      /(?:\d{1,2}|十[一二]?|[一二三四五六七八九])号(?:玩家)?(?:说|声称|守|救|毒|用)|[你他她](?:守|救|毒|用)/u.test(
        text,
      )
    )
      return null;
    return true;
  }

  function audit(action, context, review) {
    validateReview(review, action.speech, context);
    const evidence = catalog(context);
    const byRef = new Map(evidence.entries.map((entry) => [entry.id, entry]));
    const issues = [],
      warnings = review.uncertainties.map((item) => ({ code: 'SEMANTIC_UNCERTAIN', ...item }));
    const checks = [];
    const warn = (claim, reason) =>
      warnings.push({ code: 'EVIDENCE_UNCERTAIN', text: claim.text, reason });
    function check(claim, origin) {
      const refs = claim.evidenceRefs.map((ref) => byRef.get(ref));
      let supported = null,
        rule,
        expected;
      if (
        claim.certainty !== 'certain' ||
        ['inference', 'quotation', 'role_claim', 'self_seat'].includes(claim.kind)
      ) {
        checks.push({
          origin,
          text: claim.text,
          kind: claim.kind,
          evidenceRefs: claim.evidenceRefs,
          status: 'strategy',
        });
        return;
      }
      if (refs.some((entry) => !entry)) {
        warn(claim, '引用未出现在本人可见证据目录中');
      }
      switch (claim.kind) {
        case 'vote': {
          rule = 'SPEECH_SELF_VOTE';
          const ballot = evidence.entries.find(
            (entry) =>
              entry.kind === 'vote' &&
              entry.round === claim.round &&
              entry.stage === claim.stage &&
              entry.subjectSeat === claim.subjectSeat,
          );
          if (ballot && ['cast', 'eligible', 'ineligible'].includes(claim.value)) {
            let matches = null;
            if (claim.value === 'cast') {
              if (typeof ballot.data.eligible === 'boolean' || Number.isInteger(ballot.data.target))
                matches = ballot.data.eligible !== false && ballot.data.target === claim.targetSeat;
            } else if (typeof ballot.data.eligible === 'boolean') {
              matches = ballot.data.eligible === (claim.value === 'eligible');
            }
            if (matches !== null) supported = matches === claim.affirmed;
            expected = { evidenceRef: ballot.id, ...ballot.data };
          }
          break;
        }
        case 'notification': {
          rule = 'SPEECH_PRIVATE_SOURCE';
          const notices = evidence.entries.filter(
            (entry) => entry.kind === 'private' && entry.round === claim.round,
          );
          let matches = false;
          if (
            claim.subjectSeat === context.seat &&
            Number.isInteger(claim.round) &&
            claim.round <= context.round
          ) {
            matches = notices.some(({ data }) => {
              const targetMatches = data.target === claim.targetSeat;
              switch (claim.value) {
                case 'good':
                case 'wolf':
                  return (
                    data.type === 'seer-action' &&
                    targetMatches &&
                    data.result === (claim.value === 'good' ? '好人' : '狼人')
                  );
                case 'wolf_target':
                  return data.type === 'wolf-result' && targetMatches;
                case 'witch_victim':
                  return (
                    data.type === 'witch-observation' &&
                    data.victimVisible === true &&
                    targetMatches
                  );
                case 'guarded':
                  return (
                    context.role === '守卫' &&
                    privateActionClaim(claim.text, 'guarded') === true &&
                    data.type === 'guard-action' &&
                    targetMatches
                  );
                case 'poisoned':
                  return (
                    context.role === '女巫' &&
                    privateActionClaim(claim.text, 'poisoned') === true &&
                    data.type === 'witch-action' &&
                    Number.isInteger(data.poison) &&
                    data.poison === claim.targetSeat
                  );
                case 'saved':
                  return (
                    context.role === '女巫' &&
                    privateActionClaim(claim.text, 'saved') === true &&
                    data.type === 'witch-action' &&
                    data.save === true &&
                    notices.some(
                      ({ data: observation }) =>
                        observation.type === 'witch-observation' &&
                        observation.victimVisible === true &&
                        observation.target === claim.targetSeat,
                    )
                  );
                case 'can_shoot':
                  return data.type === 'hunter-opportunity' && data.canShoot === true;
                default:
                  return false;
              }
            });
            if (
              claim.value === 'saved' &&
              context.role === '女巫' &&
              !notices.some(({ data }) => data.type === 'witch-action') &&
              privateActionClaim(claim.text, 'saved') === true
            )
              matches ||= (context.potionHistory || []).some(
                (entry) =>
                  entry.round === claim.round &&
                  entry.type === 'save' &&
                  entry.target === claim.targetSeat,
              );
            if (
              claim.value === 'guarded' &&
              context.role === '守卫' &&
              !notices.some(({ data }) => data.type === 'guard-action') &&
              privateActionClaim(claim.text, 'guarded') === true
            )
              matches = (context.guardHistory || []).some(
                (entry) => entry.round === claim.round && entry.target === claim.targetSeat,
              );
            if (
              claim.value === 'poisoned' &&
              context.role === '女巫' &&
              !notices.some(({ data }) => data.type === 'witch-action') &&
              privateActionClaim(claim.text, 'poisoned') === true
            )
              matches = (context.potionHistory || []).some(
                (entry) =>
                  entry.round === claim.round &&
                  entry.type === 'poison' &&
                  entry.target === claim.targetSeat,
              );
            if (
              ['guarded', 'saved', 'poisoned'].includes(claim.value) &&
              privateActionClaim(claim.text, claim.value) === null
            ) {
              break;
            }
            if (
              [
                'good',
                'wolf',
                'saved',
                'guarded',
                'wolf_target',
                'witch_victim',
                'poisoned',
                'can_shoot',
              ].includes(claim.value)
            ) {
              supported = matches === claim.affirmed;
              expected = { visibleNoticeRefs: notices.map((entry) => entry.id), received: matches };
            }
          }
          break;
        }
        case 'remaining_turns': {
          rule = 'SPEECH_REMAINING_TURNS';
          const turn = context.speechTurn;
          if (
            turn &&
            claim.round === context.round &&
            claim.stage === turn.stage &&
            claim.value === 'has_following'
          ) {
            supported = turn.remainingSeats.length > 0 === claim.affirmed;
            expected = {
              evidenceRef: 'current-turn',
              remainingSeats: [...turn.remainingSeats],
              nextStage: turn.nextStage,
            };
          }
          break;
        }
        case 'opportunity': {
          rule = 'SPEECH_OPPORTUNITY';
          const anchor = refs[0];
          if (
            anchor?.kind === 'speech' &&
            claim.round === anchor.round &&
            ['discussion', 'pk', 'lastWords'].includes(claim.stage) &&
            claim.value === 'had_turn'
          ) {
            const completed = evidence.entries.filter(
              (entry) =>
                entry.kind === 'speech' &&
                entry.subjectSeat === claim.subjectSeat &&
                entry.round === claim.round &&
                entry.stage === claim.stage &&
                entry.data.sequence > anchor.data.sequence,
            );
            const turn = context.speechTurn;
            const current =
              context.round === claim.round &&
              turn?.stage === claim.stage &&
              (turn.pendingSeats || []).includes(claim.subjectSeat);
            const hadTurn = completed.length > 0 || current;
            supported = !!hadTurn === claim.affirmed;
            expected = {
              anchorRef: anchor.id,
              completedRefs: completed.map((entry) => entry.id),
              current: !!current,
            };
          }
          break;
        }
        case 'chronology': {
          rule = 'SPEECH_CHRONOLOGY';
          const [before, after] = refs;
          if (refs.length === 2 && before?.kind === 'speech' && after?.kind === 'speech') {
            supported = before.data.sequence < after.data.sequence === claim.affirmed;
            expected = {
              beforeRef: before.id,
              afterRef: after.id,
              beforeSequence: before.data.sequence,
              afterSequence: after.data.sequence,
            };
          }
          break;
        }
        case 'intention':
          if (claim.value === 'past') warn(claim, '历史意向引用公开原文，保留校验结果供诊断');
          else if (!['current', 'future'].includes(claim.value))
            warn(claim, '投票意向的时间范围不明确');
          checks.push({
            origin,
            text: claim.text,
            kind: claim.kind,
            evidenceRefs: claim.evidenceRefs,
            status: 'intention',
          });
          return;
      }
      const status = supported === null ? 'uncertain' : supported ? 'supported' : 'contradiction';
      checks.push({
        origin,
        text: claim.text,
        kind: claim.kind,
        evidenceRefs: claim.evidenceRefs,
        status,
        ...(expected ? { expected } : {}),
      });
      if (supported === null) warn(claim, '现有证据无法确定该原子陈述');
      if (supported === false) {
        if (origin === 'review')
          issues.push({
            rule,
            text: claim.text,
            round: claim.round,
            stage: claim.stage,
            evidenceRefs: claim.evidenceRefs,
            expected,
          });
        else warn(claim, '作者申报与记录矛盾，正文以独立提取结果核验');
      }
    }
    // Extracted claims cover the final prose independently of the author's declarations.
    for (const claim of review.claims) check(claim, 'review');
    if (Array.isArray(action.claims)) {
      for (const claim of action.claims.slice(0, 128)) {
        if (validClaim(claim, action.speech, context.players.length)) check(claim, 'author');
        else
          warnings.push({
            code: 'DECLARATION_INVALID',
            text: '',
            reason: '作者陈述格式或原文定位无效，已执行本地正文规则',
          });
      }
    } else
      warnings.push({
        code: 'DECLARATION_MISSING',
        text: '',
        reason: '作者未提供结构化陈述，已执行本地正文规则',
      });
    return {
      version: VERSION,
      seat: context.seat,
      round: context.round,
      speech: action.speech,
      claims: review.claims,
      issues: issues.filter(
        (issue, index) =>
          issues.findIndex((other) => other.rule === issue.rule && other.text === issue.text) ===
          index,
      ),
      warnings,
      checks,
    };
  }
  function speechSeatNumber(value) {
    return /^\d+$/u.test(value)
      ? Number(value)
      : '一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ').indexOf(value) + 1;
  }

  function unquotedSpeech(speech) {
    return speech.normalize('NFKC').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  }

  function speechRoundReference(text, currentRound) {
    const markers = [
      ...text.matchAll(
        /第(\d{1,2}|十[一二]?|[一二三四五六七八九])(?:轮|天|夜|晚)|首轮|次轮|前天|前两轮|昨天|昨日|上一轮|上轮|首夜|第一晚|今天|今日|本轮|这一轮|这轮|昨夜|昨晚|今夜|今晚/gu,
      ),
    ];
    const last = markers.at(-1);
    if (!last) return null;
    if (last[1]) return speechSeatNumber(last[1]);
    if (last[0] === '首轮') return 1;
    if (last[0] === '次轮') return 2;
    if (/前天|前两轮/u.test(last[0])) return currentRound - 2;
    if (/昨天|昨日|上一轮|上轮/u.test(last[0])) return currentRound - 1;
    return /首夜|第一晚/u.test(last[0]) ? 1 : currentRound;
  }

  function selfVoteFactIssues(sentence, context, warnings = []) {
    const history = context.selfVoteHistory?.length
      ? context.selfVoteHistory
      : (context.voteHistory || []).flatMap((record) => {
          const ballot = record.ballots?.find((entry) => entry.seat === context.seat);
          return ballot ? [{ round: record.round, stage: record.stage, ...ballot }] : [];
        });
    const number = '(\\d{1,2}|十[一二]?|[一二三四五六七八九])';
    const stages = '(?:首投|初投|复投|重投|PK(?:投票)?)';
    const action = new RegExp(
      '(' +
        stages +
        '(?:[、和与及]' +
        stages +
        ')*(?:我|本人)?(?:都|也)?(?:改投|投(?:的是|是|了|给|向)?|是|选择)?|改投|投(?:的是|是|了|给|向)?)' +
        '(?:我|本人)?(?:都|也|已经)?\\s*' +
        number +
        '(?:号)?|' +
        '(' +
        stages +
        ')?(?:我|本人)?(?:都|也)?(弃票|没有投票资格|无投票资格|没资格投票|没有资格|没资格)',
      'giu',
    );
    const issues = [];
    let previousRound = context.round;
    let explicitRound = false;
    for (const claim of sentence.matchAll(action)) {
      const prefix = sentence.slice(0, claim.index);
      const clausePrefix = prefix.split(/[，,]/u).at(-1);
      if (/能否|是否|请.*(?:解释|说明|补充)/u.test(clausePrefix)) continue;
      if (/(?:号|他|她|你)[^，,]{0,6}(?:说|声称|认为|怀疑|质疑|追问|指出|问)/u.test(clausePrefix))
        continue;
      const scope = prefix + claim[0].slice(0, claim[0].length - (claim[2]?.length || 0));
      const subjects = [
        ...scope.matchAll(
          /我(?=都|也|首投|复投|PK|投)|(?<![投给向对和])我(?!和|与)|本人|他|她|你|(\d{1,2}|十[一二]?|[一二三四五六七八九])号?(?=第|昨天|昨日|首投|初投|复投|PK|(?:实际|单|最后|最终|也|都|却)*投|从)/giu,
        ),
      ];
      const subject = subjects.at(-1);
      const localSubject = scope.split(/[，,：:]/u).at(-1);
      const seatList =
        /(?:\d{1,2}|十[一二]?|[一二三四五六七八九])号?(?:、|和|与|及)(?:\d{1,2}|十[一二]?|[一二三四五六七八九])/u;
      const group = localSubject.match(
        /(?:我|本人|\d{1,2}号?|十[一二]?号?|[一二三四五六七八九]号?)(?:(?:、|和|与|及)(?:我|本人|\d{1,2}号?|十[一二]?号?|[一二三四五六七八九]号?))+/u,
      )?.[0];
      const groupSelf =
        !!group &&
        (/我|本人/u.test(group) ||
          [...group.matchAll(/\d{1,2}|十[一二]?|[一二三四五六七八九]/gu)].some(
            (match) => speechSeatNumber(match[0]) === context.seat,
          ));
      if (seatList.test(localSubject) && !groupSelf) continue;
      if (!subject && !groupSelf) {
        warnings.push({
          code: 'VOTE_SUBJECT_AMBIGUOUS',
          text: sentence.trim(),
          reason: '未能唯一确定投票主语',
        });
        continue;
      }
      if (
        !groupSelf &&
        (!subject ||
          (!/我|本人|自己/u.test(subject[0]) && speechSeatNumber(subject[1]) !== context.seat))
      )
        continue;
      if (
        /明天|下一轮|下轮|下一天|准备|打算|暂定|暂时|原计划|接下来|将|会|想|希望|建议|倾向|请|请求|呼吁|没有|没|未|不是|并非/u.test(
          clausePrefix,
        )
      )
        continue;
      // A multi-round list does not assign its first target to the current round.
      if (/分别\s*$|前两天|前几天|前几轮|这几轮/u.test(clausePrefix)) continue;
      const localRound = speechRoundReference(clausePrefix, context.round);
      if (localRound === null && /之前|此前|早先|那次|当时/u.test(clausePrefix)) continue;
      if (localRound !== null) explicitRound = true;
      const round = localRound ?? previousRound;
      previousRound = round;
      const records = history.filter((entry) => entry.round === round);
      const stageText =
        claim[1] ||
        claim[3] ||
        prefix.match(/(?:首投|初投|复投|重投|PK)(?:我|本人)?$/iu)?.[0] ||
        '';
      const claimedStages = [];
      if (/首投|初投/u.test(stageText)) claimedStages.push('initial');
      if (/PK|复投|重投/iu.test(stageText)) claimedStages.push('pk');
      if (!explicitRound && history.some((entry) => entry.round !== round)) {
        warnings.push({
          code: 'VOTE_ROUND_AMBIGUOUS',
          text: sentence.trim(),
          reason: '省略轮次且存在多轮历史票型',
        });
        continue;
      }
      if (!records.length || round > context.round) continue;
      if (!claimedStages.length) claimedStages.push(null);
      const target = claim[2] ? speechSeatNumber(claim[2]) : null;
      const ineligible = /资格/u.test(claim[4] || '');
      for (const stage of claimedStages) {
        const stageRecords = records.filter((entry) => !stage || entry.stage === stage);
        if (!stageRecords.length) {
          if (round < context.round) {
            issues.push({
              rule: 'SPEECH_SELF_VOTE',
              round,
              stage: stage === 'pk' ? 'pk' : 'discussion',
              text: sentence.trim(),
              evidenceRefs: [],
              expected: { timing: 'stage_not_completed' },
            });
            continue;
          }
          warnings.push({
            code: 'VOTE_STAGE_UNRECORDED',
            text: sentence.trim(),
            reason: '该阶段投票尚无完成记录，保留为意向或不确定陈述',
          });
          continue;
        }
        const supported = records.some(
          (entry) =>
            (!stage || entry.stage === stage) &&
            (ineligible
              ? entry.eligible !== true
              : (entry.eligible === undefined && !Number.isInteger(entry.target)) ||
                (entry.eligible !== false && entry.target === target)),
        );
        if (!supported)
          issues.push({
            rule: 'SPEECH_SELF_VOTE',
            round,
            stage: stage === 'pk' ? 'pk' : 'discussion',
          });
      }
    }
    return issues;
  }

  const privateNotificationSource =
    /我(?:有|收到|接到|获得|拿到)[^，,]{0,40}(?:私有信息|私下(?:通知|提示)|系统(?:通知|提示)|主持人(?:通知|提示))|(?:系统|主持人)(?:曾经|已经|刚才|私下|明确|直接|亲自|确实|也|又|还|都|早就|就|向我)*[，,\s]*(?:(?:通知|告诉|提示|告知)(?:过)?我|(?:显示|展示)(?:给我)?)|我[^，,]{0,8}(?:收到|接到)[^，,]{0,12}(?:通知|提示)/u;

  function supportsPrivateNotification(statement, context, initialRound = null) {
    const records = [...(context.privateHistory || [])];
    if (context.role === '预言家' && !records.some((entry) => entry.type === 'seer-action'))
      records.push(
        ...Object.entries(context.checks || {}).map(([target, result]) => ({
          type: 'seer-action',
          data: { target: Number(target), result },
        })),
      );
    if (context.role === '狼人' && !records.some((entry) => entry.type === 'wolf-result'))
      records.push(
        ...(context.wolfAttackHistory || []).map(({ round, target }) => ({
          round,
          type: 'wolf-result',
          data: { target },
        })),
      );
    let round = initialRound;
    let privateClaim = true;
    for (const clause of statement.split(
      /[，,]|(?=第(?:\d{1,2}|十[一二]?|[一二三四五六七八九])(?:轮|天|夜))/u,
    )) {
      if (privateNotificationSource.test(clause)) privateClaim = true;
      else if (
        /^\s*(?:而|但|不过|至于)?(?:我(?:认为|判断|觉得|猜测|推测)|(?:\d{1,2}|十[一二]?|[一二三四五六七八九])号(?:自己|也|却|还)*(?:说|声称|认为|怀疑|质疑)|[他她你](?:自己|也|却|还)*(?:说|声称|认为|怀疑|质疑))/u.test(
          clause,
        )
      )
        privateClaim = false;
      if (!privateClaim) continue;
      round = speechRoundReference(clause, context.round) ?? round;
      const observations = records.filter(
        (entry) =>
          (round === null || entry.round === undefined || entry.round === round) &&
          ['witch-observation', 'seer-action', 'wolf-result', 'hunter-opportunity'].includes(
            entry.type,
          ),
      );
      if (
        /救(?:了|过|下)?我|我被[^，,]{0,10}救|被救|获救|守护成功|守住|守救|同守同救|被守/u.test(
          clause,
        )
      )
        return false;
      const check = /查验|验出|金水|查杀|好人|狼人/u.test(clause);
      const knife = /刀口|狼刀|被刀/u.test(clause);
      const hunter = /开枪|开枪机会/u.test(clause);
      if (!check && !knife && !hunter) {
        if (/私有信息|私下(?:通知|提示)|私密(?:通知|信息)/u.test(clause) && !observations.length)
          return false;
        continue;
      }
      const seats = [...clause.matchAll(/(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*号/gu)];
      if (check) {
        const claims = seats.flatMap((seat, index) => {
          const start = seat.index + seat[0].length;
          const tail = clause.slice(start, seats[index + 1]?.index);
          const result =
            tail.match(/好人|狼人|金水|查杀/u) ||
            (/^\s*(?:和|与|、|以及)\s*$/u.test(tail)
              ? clause.slice(start).match(/好人|狼人|金水|查杀/u)
              : null);
          // A seat preceding another check target may identify the speaker of the notification.
          if (!result && seats[index + 1]) return [];
          return [{ target: speechSeatNumber(seat[1]), result: result?.[0] }];
        });
        if (!claims.length)
          claims.push({ target: null, result: clause.match(/好人|狼人|金水|查杀/u)?.[0] });
        if (
          !claims.every((claim) =>
            observations.some(
              (entry) =>
                entry.type === 'seer-action' &&
                (claim.target === null || entry.data.target === claim.target) &&
                (!claim.result ||
                  entry.data.result === (/好人|金水/u.test(claim.result) ? '好人' : '狼人')),
            ),
          )
        )
          return false;
      }
      if (
        knife &&
        !observations.some(
          (entry) =>
            (entry.type === 'wolf-result' ||
              (entry.type === 'witch-observation' && entry.data.victimVisible)) &&
            (!seats.length || entry.data.target === speechSeatNumber(seats.at(-1)[1])),
        )
      )
        return false;
      if (
        hunter &&
        !observations.some((entry) => entry.type === 'hunter-opportunity' && entry.data.canShoot)
      )
        return false;
    }
    return true;
  }

  function speechOpportunityIssues(sentence, context, round) {
    if (/明天|下一轮|下轮|未来/u.test(sentence)) return [];
    const relation =
      /(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*号([^。！？]{0,40}?)(?:之后|以后|后)[，,\s]*我([^。！？]{0,60})/gu;
    const issues = [];
    for (const match of sentence.matchAll(relation)) {
      if (!/说|发言|指出|质疑|问|反驳|提|批评|跳|拍|报/u.test(match[2])) continue;
      const claimedNoOpportunity =
        /(?:没有|没)(?:再)?(?:发言机会|机会(?:再)?发言|轮到(?:我)?(?:白天)?发言)/u.test(match[3]);
      const response = match[3].replace(/[^，,]*(?:没有|没|未|不曾)[^，,]*/gu, '');
      const claimedResponse =
        /(?:又|就|随后|接着|然后|已经)[^，,]{0,10}(?:回应|解释|反驳|发言)(?:了|过)|回应了|解释了/u.test(
          response,
        );
      const claimedOpportunity =
        /(?:还|仍|本来)?有(?:一次|再次|继续)?发言机会|(?:本来|当时)可以(?:继续)?发言/u.test(
          response,
        );
      if (!claimedResponse && !claimedOpportunity && !claimedNoOpportunity) continue;
      if (/^(?:还|也|仍|尚|一直|从来|根本|并|确实|都)*(?:没有|没|未|不曾)/u.test(response))
        continue;
      const seat = speechSeatNumber(match[1]);
      const speeches = (context.speeches || []).filter((entry) => entry.round === round);
      const anchorStage = /遗言/u.test(sentence.slice(0, match.index) + match[2])
        ? 'lastWords'
        : /PK|复投/iu.test(sentence.slice(0, match.index) + match[2])
          ? 'pk'
          : 'discussion';
      const anchor = speeches.findLastIndex(
        (entry) =>
          entry.seat === seat &&
          (anchorStage === 'lastWords'
            ? entry.lastWords
            : !entry.lastWords && !!entry.pk === (anchorStage === 'pk')),
      );
      if (anchor < 0) continue;
      const responded = speeches
        .slice(anchor + 1)
        .some(
          (entry) => entry.seat === context.seat && (!/白天/u.test(match[3]) || !entry.lastWords),
        );
      const currentOpportunity = round === context.round && !!context.speechTurn;
      if (
        (claimedNoOpportunity && responded) ||
        (!responded && (claimedResponse || (!claimedNoOpportunity && !currentOpportunity)))
      )
        issues.push({
          rule: 'SPEECH_OPPORTUNITY',
          round,
          stage: 'discussion',
          relatedSeats: [seat, context.seat],
        });
    }
    return issues;
  }

  function informationChronologyIssues(sentence, context, round, stage) {
    const seat = '(\\d{1,2}|十[一二]?|[一二三四五六七八九])\\s*号';
    const assertions = [];
    const heard = new RegExp(
      seat +
        '听(?:到|完)' +
        seat +
        '([^，,。！？]{0,40}?)(?:以后|之后|后)[，,\\s]*(?:仍然|仍|还|又)([^。！？]{0,60})',
      'gu',
    );
    for (const match of sentence.matchAll(heard)) {
      if (
        /报|公布|解释|说|发言/u.test(match[3]) &&
        /把|质疑|施压|压力|回应|解释|反驳/u.test(match[4])
      )
        assertions.push({ first: speechSeatNumber(match[2]), second: speechSeatNumber(match[1]) });
    }
    const reported = new RegExp(
      seat +
        '(?:已经|已)?是' +
        seat +
        '报(?:出|过)?的(好人|金水|狼人|查杀)[，,\\s]*' +
        seat +
        '(?:仍然|仍|还)([^。！？]{0,80})',
      'gu',
    );
    for (const match of sentence.matchAll(reported)) {
      if (/把|质疑|施压|压力|回应|解释|反驳/u.test(match[5]))
        assertions.push({
          first: speechSeatNumber(match[2]),
          second: speechSeatNumber(match[4]),
          target: speechSeatNumber(match[1]),
          result: match[3],
        });
    }
    const speeches = (context.speeches || []).filter(
      (entry) =>
        entry.round === round &&
        (stage === 'lastWords'
          ? entry.lastWords
          : !entry.lastWords && !!entry.pk === (stage === 'pk')),
    );
    return assertions.flatMap(({ first, second, target, result }) => {
      if (first === second) return [];
      const anchor = speeches.findLastIndex(
        (entry) =>
          entry.seat === first &&
          (!target ||
            (new RegExp('(?:^|[^0-9])' + target + '\\s*号').test(entry.text || '') &&
              (/(?:好人|金水)/u.test(result) ? /好人|金水/u : /狼人|查杀/u).test(
                entry.text || '',
              ))),
      );
      if (anchor < 0 || speeches.slice(anchor + 1).some((entry) => entry.seat === second))
        return [];
      return [
        {
          rule: 'SPEECH_CHRONOLOGY',
          round,
          stage,
          relatedSeats: [first, second],
          evidenceRefs: Number.isInteger(speeches[anchor].sequence)
            ? ['speech-' + speeches[anchor].sequence]
            : [],
          text: sentence.trim(),
        },
      ];
    });
  }

  function speechFactIssues(speech, context, warnings = []) {
    const issues = [];
    const text = unquotedSpeech(speech);
    const seatToken = '(\\d{1,2}|十[一二]?|[一二三四五六七八九])\\s*号';
    const uncertain =
      /如果|假如|假设|要是|也许|可能|或许|难道|是否|会不会|并非|并不|不是|不代表|不能说|我没(?:有)?说/u;
    for (const sentence of text.match(/[^。！？!?；;\n]+[。！？!?；;]?/gu) || []) {
      if (!sentence.trim() || /[？?]/u.test(sentence)) continue;
      if (uncertain.test(sentence)) {
        if (!/如果|假如|假设|要是/u.test(sentence)) {
          const clauses = sentence.split(/[，,]/u);
          if (clauses.length > 1)
            for (const clause of clauses) issues.push(...speechFactIssues(clause, context));
        }
        continue;
      }
      const roundMatch = sentence.match(/第(\d{1,2}|十[一二]?|[一二三四五六七八九])(?:轮|天|夜)/u);
      const round = roundMatch
        ? speechSeatNumber(roundMatch[1])
        : /前天|前两轮/u.test(sentence)
          ? context.round - 2
          : /昨天|昨日|上一轮|上轮/u.test(sentence)
            ? context.round - 1
            : /首夜|第一晚/u.test(sentence)
              ? 1
              : context.round;
      const stage = /遗言/u.test(sentence)
        ? 'lastWords'
        : /PK|复投/iu.test(sentence)
          ? 'pk'
          : context.speechTurn?.stage || 'discussion';
      const detail = { round, stage, text: sentence.trim() };
      const issueStart = issues.length;
      const asserted = sentence.replace(
        /[^，,]*(?:没有|没收到|未收到|没得到|未得到|不曾)[^，,]*/gu,
        '',
      );
      const source = privateNotificationSource.test(asserted);
      const saved = /救(?:了|过|下)?我|我被[^，,]{0,10}救|被救|获救/u.test(asserted);
      const guarded = /守护成功|守住|守救|同守同救|被守/u.test(asserted);
      const check =
        /查验|验出|金水|查杀/u.test(asserted) ||
        new RegExp(seatToken + '[^，,]{0,8}(?:好人|狼人)', 'u').test(asserted);
      const knife = /刀口|狼刀|被刀/u.test(asserted);
      const hunter = /开枪|开枪机会/u.test(asserted);
      const privateSource = /私有信息|私下(?:通知|提示)|私密(?:通知|信息)/u.test(asserted);
      if (source && (privateSource || saved || guarded || check || knife || hunter)) {
        const sourceStart = asserted.search(privateNotificationSource);
        if (
          !supportsPrivateNotification(
            asserted.slice(Math.max(0, sourceStart)),
            context,
            speechRoundReference(asserted.slice(0, Math.max(0, sourceStart)), context.round),
          )
        )
          issues.push({ rule: 'SPEECH_PRIVATE_SOURCE', ...detail });
      }
      issues.push(...selfVoteFactIssues(sentence, context, warnings));
      issues.push(...speechOpportunityIssues(sentence, context, round));

      if (/明天|下一轮|下轮|下一天|未来/u.test(sentence)) continue;
      issues.push(...informationChronologyIssues(sentence, context, round, stage));

      const relation = new RegExp(
        '(?=' +
          seatToken +
          '([^。！？]{0,60}?)(?:之后|以后|后)[，,\\s]*' +
          seatToken +
          '([^。！？]{0,80}))',
        'gu',
      );
      for (const match of sentence.matchAll(relation)) {
        const first = speechSeatNumber(match[1]);
        const second = speechSeatNumber(match[3]);
        if (first === second || !/说|发言|指出|质疑|问|反驳|提|批评|报|公布|解释/u.test(match[2]))
          continue;
        const response = match[4].replace(
          /(?:^|[，,])\s*(?:还|也|仍|尚|一直|从来|根本|并|确实|都)*(?:没有|没|未|不曾)[^，,]*/gu,
          '',
        );
        if (
          !/(?:又|就|才|随后|接着|然后|却|转而|直接|已经|开始)[^，,]{0,16}(?:说|解释|回应|反驳|改口|转|把|指)|回应了|解释了|改口|转移/u.test(
            response,
          )
        )
          continue;
        const speeches = (context.speeches || []).filter(
          (entry) =>
            entry.round === round &&
            (stage === 'lastWords'
              ? entry.lastWords
              : !entry.lastWords && !!entry.pk === (stage === 'pk')),
        );
        const firstIndex = speeches.findLastIndex((entry) => entry.seat === first);
        if (
          firstIndex >= 0 &&
          !speeches.slice(firstIndex + 1).some((entry) => entry.seat === second)
        ) {
          issues.push({ rule: 'SPEECH_CHRONOLOGY', relatedSeats: [first, second], ...detail });
        }
      }
      if (
        context.speechTurn &&
        context.speechTurn.remainingSeats.length === 0 &&
        !/明天|下一轮|下轮|下一天|赛后|未来/u.test(sentence) &&
        /(?:等(?:听完|听听|待|到)?|听完|听听|根据|结合|看完)[^。！？]{0,16}(?:后续|后面|接下来|剩下|后置位|其他)[^。！？]{0,8}(?:发言|回应|玩家|人)[^。！？]{0,24}再[^。！？]{0,8}(?:决定|定票|判断|投票|看|考虑)/u.test(
          sentence,
        )
      ) {
        issues.push({ rule: 'SPEECH_REMAINING_TURNS', ...detail });
      }
      for (const issue of issues.slice(issueStart)) issue.text ??= sentence.trim();
    }
    return issues.filter(
      (issue, index) => issues.findIndex((other) => other.rule === issue.rule) === index,
    );
  }

  function publicDeaths(context) {
    const deaths = [];
    (context.publicEvents || []).forEach((event, index) => {
      if (!Number.isInteger(event.round) || event.round > context.round) return;
      let seats = [];
      let timing;
      const night = event.text?.match(/^天亮了。((?:\d{1,2} 号)(?:、\d{1,2} 号)*)玩家昨夜出局。$/u);
      const exile = event.text?.match(/^(\d{1,2}) 号玩家被投票放逐。$/u);
      const hunter = event.text?.match(/^\d{1,2} 号猎人发动技能，带走 (\d{1,2}) 号玩家。$/u);
      if (night) {
        timing = 'night';
        seats = [...night[1].matchAll(/(\d{1,2}) 号/gu)].map((match) => Number(match[1]));
      } else if (exile) {
        timing = 'exile';
        seats = [Number(exile[1])];
      } else if (event.kind === 'hunter-result' && Number.isInteger(event.target)) {
        timing = 'hunter';
        seats = [event.target];
      } else if (hunter) {
        timing = 'hunter';
        seats = [Number(hunter[1])];
      }
      for (const seat of seats) {
        if (!(context.players || []).some((player) => player.seat === seat)) continue;
        deaths.push({
          id: 'public-death-' + (index + 1) + '-' + seat,
          kind: 'public_death',
          round: event.round,
          stage: timing === 'night' ? 'night' : 'discussion',
          subjectSeat: seat,
          data: { timing },
        });
      }
    });
    return deaths;
  }

  function publicDeathFacts(speech, context) {
    const issues = [];
    const repairs = [];
    const deaths = publicDeaths(context);
    const number = '(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])';
    const time =
      '(?:第' +
      number +
      '(?:夜|晚|轮|天)|首夜|昨夜|昨晚|今夜|今晚|昨天|昨日|今天|今日|本轮|这轮|这一轮|上一轮|上轮|前天|前两轮)';
    const seat = '(?<seat>' + number + ')\\s*号(?:玩家)?';
    const action =
      '(?<action>被(?:投票)?放逐|被猎人(?:开枪)?带走|被带走|出局|死亡|死了|倒牌)(?:了)?';
    const patterns = [
      new RegExp('(?<time>' + time + ')\\s*(?:是)?' + seat + '(?:已经|也|就|才)?' + action, 'gu'),
      new RegExp(seat + '(?:在|是|于)?(?<time>' + time + ')(?:已经|也|就|才)?' + action, 'gu'),
    ];
    // Preserve source offsets so a correction only touches the matched time marker.
    const visible = speech.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, (quote) =>
      ' '.repeat(quote.length),
    );
    for (const sentence of visible.matchAll(/[^。！？!?；;\n]+[。！？!?；;]?/gu)) {
      if (/[？?]|如果|假如|假设|要是/u.test(sentence[0])) continue;
      for (const clause of sentence[0].matchAll(/[^，,]+/gu)) {
        if (
          /可能|也许|或许|是否|会不会|难道|不|没|未|并非|说|声称|认为|听说|记错|记岔/u.test(
            clause[0],
          )
        )
          continue;
        for (const pattern of patterns) {
          for (const match of clause[0].matchAll(pattern)) {
            const subjectSeat = speechSeatNumber(match.groups.seat);
            const records = deaths.filter((entry) => entry.subjectSeat === subjectSeat);
            if (records.length !== 1) continue;
            const record = records[0];
            const marker = match.groups.time;
            const explicit = marker.match(new RegExp('^第(' + number + ')(?:夜|晚|轮|天)$', 'u'));
            const round = explicit
              ? speechSeatNumber(explicit[1])
              : speechRoundReference(marker, context.round);
            const actionTiming = /放逐/u.test(match.groups.action)
              ? 'exile'
              : /带走/u.test(match.groups.action)
                ? 'hunter'
                : null;
            const timing = /夜|晚/u.test(marker) ? 'night' : actionTiming;
            const wrongTiming =
              (timing !== null && timing !== record.data.timing) ||
              (actionTiming !== null && actionTiming !== record.data.timing);
            if (round === record.round && !wrongTiming) continue;
            const detail = {
              rule: 'SPEECH_PUBLIC_DEATH',
              text: match[0],
              round: record.round,
              stage: record.stage,
              evidenceRefs: [record.id],
              expected: { seat: subjectSeat, round: record.round, timing: record.data.timing },
            };
            if (wrongTiming || round === null || round > context.round) {
              issues.push(detail);
              continue;
            }
            const replacement = '第' + record.round + (/夜|晚/u.test(marker) ? '夜' : '轮');
            const start = sentence.index + clause.index + match.index + match[0].indexOf(marker);
            repairs.push({
              text: marker,
              replacement,
              start,
              code: 'PUBLIC_DEATH_CORRECTED',
              reason: '明确的出局轮次与正式公开记录不一致',
              evidenceRefs: [record.id],
            });
          }
        }
      }
    }
    let correctedSpeech = speech;
    for (const repair of [...repairs].sort((a, b) => b.start - a.start))
      correctedSpeech =
        correctedSpeech.slice(0, repair.start) +
        repair.replacement +
        correctedSpeech.slice(repair.start + repair.text.length);
    return { issues, repairs, correctedSpeech };
  }

  function localPublicFacts(speech, context) {
    const warnings = [];
    const repairs = [];
    let correctedSpeech = speech;
    const number = '(\\d{1,2}|十[一二]?|[一二三四五六七八九])';
    const votePattern = new RegExp(
      number +
        '号(?:玩家)?(?:在)?第' +
        number +
        '(?:轮|天)(首投|初投|复投|PK投票)?(?:时)?(?:实际|最终|最后)(?:投了|投给|投向)' +
        number +
        '号(?=$|[，,。！？!?；;\\s])',
      'giu',
    );
    for (const sentence of speech.match(/[^。！？!?；;\n]+[。！？!?；;]?/gu) || []) {
      const clean = unquotedSpeech(sentence);
      if (
        /[？?]|如果|假如|假设|要是|可能|也许|或许|没(?:有)?|不是|并非|声称|说|认为|听说/u.test(
          clean,
        )
      )
        continue;
      for (const match of clean.matchAll(votePattern)) {
        if (
          !sentence.includes(match[0]) ||
          sentence.indexOf(match[0]) !== sentence.lastIndexOf(match[0])
        )
          continue;
        const seat = speechSeatNumber(match[1]);
        const round = speechSeatNumber(match[2]);
        const target = speechSeatNumber(match[4]);
        if (seat === context.seat || round > context.round) continue;
        const stage = /复投|PK/iu.test(match[3] || '') ? 'pk' : match[3] ? 'initial' : null;
        const records = (context.voteHistory || []).filter(
          (record) => record.round === round && (!stage || record.stage === stage),
        );
        if (records.length !== 1) continue;
        const ballot = records[0].ballots?.find((item) => item.seat === seat);
        if (
          !ballot ||
          ballot.eligible !== true ||
          !Number.isInteger(ballot.target) ||
          ballot.target === target
        )
          continue;
        const original = match[0];
        if (speech.indexOf(original) !== speech.lastIndexOf(original)) continue;
        const replacement = original.replace(new RegExp(number + '号$', 'u'), ballot.target + '号');
        const evidenceRef = 'vote-' + round + '-' + records[0].stage + '-' + seat;
        correctedSpeech = correctedSpeech.replace(original, replacement);
        repairs.push({
          text: original,
          replacement,
          code: 'PUBLIC_VOTE_CORRECTED',
          reason: '明确的历史投票与正式票型不一致',
          evidenceRefs: [evidenceRef],
        });
      }
      const ambiguousVote = clean.match(new RegExp('(?:把票压向|把票推向)' + number + '号', 'u'));
      if (ambiguousVote)
        warnings.push({
          text: ambiguousVote[0],
          code: 'AMBIGUOUS_VOTE',
          reason: '表述可能指投票意向或实际投票，请结合公开票型核对',
        });
      const today = clean.match(
        new RegExp(
          number + '号[^。！？]{0,25}(?:今天|今日|这一轮|这轮)(?:的)?(?:表现|发言|说话)',
          'u',
        ),
      );
      if (today) {
        const seat = speechSeatNumber(today[1]);
        const player = (context.players || []).find((item) => item.seat === seat);
        const priorLastWords = (context.speeches || []).find(
          (entry) => entry.seat === seat && entry.lastWords && entry.round < context.round,
        );
        if (player?.alive === false && priorLastWords)
          warnings.push({
            text: today[0],
            code: 'ELIMINATED_TODAY_SPEECH',
            reason: '该玩家此前已发表遗言，当前轮次的表现可能指其他内容，请结合原话核对',
            evidenceRefs: [
              speechRef(priorLastWords, (context.speeches || []).indexOf(priorLastWords)),
            ],
          });
      }
    }
    const deathFacts = publicDeathFacts(correctedSpeech, context);
    repairs.push(...deathFacts.repairs);
    return {
      correctedSpeech: deathFacts.correctedSpeech,
      repairs,
      warnings,
      issues: deathFacts.issues,
    };
  }

  function voteEligibilityIssues(speech, context) {
    if (typeof context.currentVote?.eligible !== 'boolean') return [];
    const issues = [];
    for (const sentence of unquotedSpeech(speech).split(/[。！？!?；;\n]/u)) {
      if (/如果|假如|可能|昨天|昨日|上轮|号说|号声称/u.test(sentence)) continue;
      const affirmative =
        /(?:我|本人)(?:现在|本轮|这轮|今天|PK|复投|仍|还|也|有)*有(?:复投|投票)?资格/iu.test(
          sentence,
        );
      const negative =
        /(?:我|本人)(?:现在|本轮|这轮|今天|PK|复投)*(?:没有|无|没)(?:复投|投票)?资格/iu.test(
          sentence,
        );
      if (
        (affirmative && !context.currentVote.eligible) ||
        (negative && context.currentVote.eligible)
      )
        issues.push({
          rule: 'SPEECH_VOTE_ELIGIBILITY',
          round: context.round,
          stage: context.currentVote.stage,
          text: sentence.trim(),
          evidenceRefs: ['current-vote'],
        });
    }
    return issues;
  }

  // This deliberately recognizes only explicit causal links. A changed opinion
  // or an ambiguous paraphrase cannot establish a historical contradiction.
  function voteCausalityIssues(speech, context, warnings) {
    const issues = [];
    for (const sentence of unquotedSpeech(speech).split(/[。！？!?；;\n]/u)) {
      if (/如果|假如|假设|可能|也许|现在回看|现在重估|重新评估/u.test(sentence)) continue;
      let causal = sentence.match(
        /(.+?)[，,]?我(?:因此|所以|才)(首投|初投|复投|投了?|选择了?)(\d{1,2}|十[一二]?|[一二三四五六七八九])号?/u,
      );
      // The historical action can precede its stated reason in the same sentence.
      const retrospective = sentence.match(
        /((?:第\d{1,2}轮|昨天|上轮)?我(?:确实|当时|此前|那时)*(首投|初投|复投|投了)(\d{1,2})号?)[，,].*?(?:但当时|当时是因为|当时因为)(.+)/u,
      );
      if (!causal && retrospective)
        causal = [
          retrospective[0],
          retrospective[1] + '，' + retrospective[4],
          retrospective[2],
          retrospective[3],
        ];
      if (!causal) continue;
      const round = speechRoundReference(causal[1], context.round) ?? context.round;
      const stage = /复投/u.test(causal[2]) ? 'pk' : 'initial';
      const record = (context.voteHistory || []).find(
        (entry) => entry.round === round && entry.stage === stage,
      );
      if (!record) continue;
      const evidenceRefs = [];
      let late = false;
      const decision = (context.privateHistory || []).find(
        (entry) => entry.type === 'vote-decision' && entry.round === round && entry.stage === stage,
      );
      const visibleOrder = decision?.data?.visiblePublicOrder ?? record.decisionPublicOrder;
      for (const match of causal[1].matchAll(
        /(\d{1,2})号(?:猎人)?(?:开枪带走|开枪击杀|开枪打死|带走)(\d{1,2})号/gu,
      )) {
        const candidates = (context.publicEvents || []).filter(
          (entry) =>
            entry.kind === 'hunter-result' &&
            entry.round === round &&
            entry.shooter === Number(match[1]) &&
            entry.target === Number(match[2]),
        );
        if (
          candidates.length === 1 &&
          Number.isInteger(visibleOrder) &&
          Number.isInteger(candidates[0].publicOrder) &&
          candidates[0].publicOrder > visibleOrder
        ) {
          late = true;
          evidenceRefs.push('event-' + candidates[0].publicOrder);
        }
      }
      // A completed ballot belonging to another seat is public only at tally.
      for (const match of causal[1].matchAll(
        /(\d{1,2})\s*号?(?:说[^，,]{0,24}?却|却|首票|首投|复投|实际|最后|最终)*投(?:了|给)?\s*(\d{1,2})号?/gu,
      )) {
        const seat = Number(match[1]),
          target = Number(match[2]);
        if (seat === context.seat) continue;
        const ballot = record.ballots?.find((entry) => entry.seat === seat);
        if (ballot?.eligible && ballot.target === target) {
          evidenceRefs.push('vote-' + round + '-' + stage + '-' + seat);
          late = true;
        }
      }
      const anchors = [];
      for (const match of causal[1].matchAll(
        /(\d{1,2})\s*号?(?:的)?(遗言|PK|复投发言|发言|说|自称|报)/giu,
      )) {
        const seat = Number(match[1]);
        const candidates = (context.speeches || []).filter(
          (entry) =>
            entry.round === round &&
            entry.seat === seat &&
            (/遗言/u.test(match[2])
              ? entry.lastWords
              : /PK|复投/iu.test(match[2])
                ? entry.pk
                : true),
        );
        if (candidates.length === 1) anchors.push(candidates[0]);
      }
      if (retrospective && /他(?:的)?(?:女巫|预言家|猎人|守卫)自述/u.test(retrospective[4])) {
        const seat = Number(retrospective[3]);
        const role = retrospective[4].match(/(女巫|预言家|猎人|守卫)自述/u)[1];
        const changedTarget = retrospective[4].match(/改投(\d{1,2})号/u)?.[1];
        const candidates = (context.speeches || []).filter(
          (entry) =>
            entry.round <= round &&
            entry.seat === seat &&
            new RegExp('我(?:是|认|自称)' + role).test(entry.text) &&
            (!changedTarget || entry.text.includes('改投' + changedTarget + '号')),
        );
        if (candidates.length === 1) anchors.push(candidates[0]);
      }
      for (const anchor of anchors) {
        const orderKnown = Number.isInteger(visibleOrder) && Number.isInteger(anchor.publicOrder);
        const after = orderKnown
          ? anchor.publicOrder > visibleOrder
          : (stage === 'initial' && anchor.pk) ||
            (anchor.lastWords &&
              (record.eliminated === anchor.seat ||
                (context.publicEvents || []).some(
                  (entry) =>
                    entry.round === round &&
                    entry.kind === 'hunter-result' &&
                    entry.target === anchor.seat,
                )));
        if (after) {
          late = true;
          evidenceRefs.push(speechRef(anchor, context.speeches.indexOf(anchor)));
        }
      }
      if (late)
        issues.push({
          rule: 'SPEECH_CHRONOLOGY',
          round,
          stage,
          text: sentence.trim(),
          evidenceRefs,
        });
      else
        warnings.push({
          code: 'VOTE_CAUSE_UNCERTAIN',
          text: sentence.trim(),
          reason: '因果引用不能唯一定位到行动前后，未触发修订',
        });
    }
    return issues;
  }

  function voteDecisionSummary(action, context) {
    const summary = action?.decisionSummary;
    const refs = new Set(catalog(context).entries.map((entry) => entry.id));
    if (
      !summary ||
      typeof summary !== 'object' ||
      Array.isArray(summary) ||
      typeof summary.text !== 'string' ||
      !summary.text.trim() ||
      Array.from(summary.text).length > 160 ||
      !['new_information', 'reevaluation', 'strategy', 'unchanged', 'unspecified'].includes(
        summary.change,
      ) ||
      !Array.isArray(summary.evidenceRefs) ||
      summary.evidenceRefs.length > 8 ||
      summary.evidenceRefs.some((ref) => typeof ref !== 'string' || !refs.has(ref))
    )
      return { warning: 'VOTE_SUMMARY_INVALID' };
    return {
      summary: {
        text: summary.text,
        change: summary.change,
        evidenceRefs: [...summary.evidenceRefs],
      },
    };
  }

  function localAudit(action, context) {
    const startedAt = Date.now();
    const declarations = Array.isArray(action.claims) ? action.claims : [];
    const valid = declarations
      .slice(0, 128)
      .filter((claim) => validClaim(claim, action.speech, context.players.length));
    const report = audit({ ...action, claims: [] }, context, { claims: valid, uncertainties: [] });
    report.method = 'local-rules';
    report.checks.forEach((check) => {
      check.origin = 'author';
    });
    report.warnings = report.warnings.filter((warning) => warning.code !== 'DECLARATION_MISSING');
    if (!Array.isArray(action.claims))
      report.warnings.push({
        code: 'DECLARATION_MISSING',
        text: '',
        reason: '缺少结构化申报，已执行本地正文规则',
      });
    if (valid.length !== declarations.length) {
      const invalid = declarations
        .slice(0, 128)
        .filter((claim) => !validClaim(claim, action.speech, context.players.length));
      const reasons = [];
      if (
        invalid.some(
          (claim) =>
            typeof claim?.text !== 'string' ||
            !claim.text.trim() ||
            !action.speech.includes(claim.text),
        )
      )
        reasons.push('原文定位无效');
      if (
        invalid.some(
          (claim) =>
            !claim ||
            typeof claim !== 'object' ||
            Object.keys(claim).length !== claimSchema.required.length ||
            claimSchema.required.some((field) => !Object.hasOwn(claim, field)),
        )
      )
        reasons.push('字段结构无效');
      if (invalid.length && !reasons.length) reasons.push('字段值或证据引用格式无效');
      if (declarations.length > 128) reasons.push('申报超过128条');
      report.warnings.push({
        code: 'DECLARATION_INVALID',
        text: '',
        reason: reasons.join('、') + '，已执行本地正文规则',
      });
    }
    const publicFacts = localPublicFacts(action.speech, context);
    report.warnings.push(...publicFacts.warnings);
    report.repairs = publicFacts.repairs;
    report.correctedSpeech = publicFacts.correctedSpeech;
    const issues = [
      ...speechFactIssues(action.speech, context, report.warnings),
      ...publicFacts.issues,
    ];
    issues.push(...voteEligibilityIssues(action.speech, context));
    issues.push(...voteCausalityIssues(action.speech, context, report.warnings));
    for (const issue of report.issues) {
      const confirmed = issues.find(
        (found) => found.rule === issue.rule && found.text?.includes(issue.text),
      );
      if (!confirmed)
        report.warnings.push({
          code: 'DECLARATION_CONTRADICTION',
          text: issue.text,
          reason: '申报字段与记录矛盾，正文含义尚未由本地规则确认',
        });
    }
    const evidence = catalog(context);
    for (const issue of issues) {
      if (issue.rule === 'SPEECH_SELF_VOTE') {
        const ballots = evidence.entries.filter(
          (entry) =>
            entry.kind === 'vote' &&
            entry.round === issue.round &&
            entry.stage === (issue.stage === 'pk' ? 'pk' : 'initial') &&
            entry.subjectSeat === context.seat,
        );
        const ballot =
          issue.expected?.timing === 'stage_not_completed'
            ? null
            : ballots.length === 1
              ? ballots[0]
              : ballots.find((entry) => entry.stage === (issue.stage === 'pk' ? 'pk' : 'initial'));
        if (ballot) {
          issue.evidenceRefs = [ballot.id];
          issue.expected = { evidenceRef: ballot.id, ...ballot.data };
        }
      }
      if (issue.rule === 'SPEECH_PRIVATE_SOURCE') {
        const notices = evidence.entries.filter(
          (entry) => entry.kind === 'private' && entry.round === issue.round,
        );
        issue.evidenceRefs = notices.map((entry) => entry.id);
        issue.expected = { visibleNoticeRefs: issue.evidenceRefs };
      }
      if (issue.relatedSeats && !issue.evidenceRefs?.length) {
        const speeches = evidence.entries.filter(
          (entry) => entry.kind === 'speech' && entry.round === issue.round,
        );
        issue.evidenceRefs = speeches
          .filter((entry) => issue.relatedSeats.includes(entry.subjectSeat))
          .map((entry) => entry.id);
      }
      if (issue.rule === 'SPEECH_REMAINING_TURNS') {
        issue.evidenceRefs = ['current-turn'];
        issue.expected = {
          remainingSeats: [...context.speechTurn.remainingSeats],
          nextStage: context.speechTurn.nextStage,
        };
      }
    }
    report.issues = issues;
    report.validationDurationMs = Date.now() - startedAt;
    return report;
  }
  const claimInstructions =
    'claims仅申报需要核验的票型、系统通知、本人行动、发言机会、先后顺序和剩余发言事实。普通推理、怀疑、策略、角色主张和转述无需逐项申报。text必须逐字截取正文的连续短片段，不能改写或概括，不必重复整段，每条只含一个独立事实。' +
    'kind可用vote已完成票型、intention投票意向、notification自称系统通知、opportunity发言机会、chronology先后顺序、remaining_turns本批后续发言、role_claim诈身份或角色结果、inference判断、quotation转述。' +
    'source分别使用official正式记录、public_speech公开原话、private_notice系统私有通知、player_claim玩家身份主张、inference推测。certainty使用certain确定陈述、uncertain推测、hypothetical假设。' +
    'round用绝对轮次，stage投票用initial/pk，发言用discussion/pk/lastWords，夜间用night。subjectSeat是行为者或通知接收者，targetSeat是目标，可无则null。' +
    'value在vote用cast表示实际投向（弃票targetSeat为null），eligible/ineligible仅表示有无资格，intention用past/current/future，notification用good/wolf/saved/guarded/wolf_target/witch_victim/poisoned/can_shoot，opportunity用had_turn，remaining_turns用has_following，其余null。guarded表示本人选择守护目标，saved表示本人对目标使用解药，poisoned表示本人对目标使用毒药，witch_victim仅表示观察到狼刀目标，须对应本人行动记录；被守或被救者不会因此收到系统通知。本人座号仅填写speakerSeat，无需在claims重复申报。' +
    'affirmed为陈述肯定或否定，否定用false。evidenceRefs引用context.factCatalog.entries的id。opportunity第一个引用是被回应的锚点发言，chronology依次引用声称在前和在后的两条发言。' +
    '已有投票意向与完成投票分别申报。允许诈身份及编角色结果，引用系统通知或正式票型必须对应本人可见证据。无事实陈述时claims可为空。';
  function correction(action, report) {
    return (
      '请仅修订下列明确矛盾对应的原文片段，保留其余推理、身份策略、怀疑对象及当前投票意向。' +
      '逐条对照证据，修订后返回完整speakerSeat、speech、claims。此前原文与核验结果如下\n' +
      JSON.stringify({
        original: action,
        issues: report.issues.map((issue) => ({ ...issue, reason: ruleMessages[issue.rule] })),
      })
    );
  }
  return {
    VERSION,
    claimSchema,
    catalog,
    audit,
    localAudit,
    voteDecisionSummary,
    speechFactIssues,
    claimInstructions,
    correction,
    ruleMessages,
  };
});
