'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Facts = require('./speech-facts.js');
const { safeEntry } = require('./agent-log.cjs');

function context(size = 12) {
  return {
    seat: 6,
    round: 4,
    role: '狼人',
    players: Array.from({ length: size }, (_, i) => ({ seat: i + 1 })),
    privateHistory: [],
    voteHistory: [
      { round: 3, stage: 'initial', ballots: [{ seat: 6, target: 4, eligible: true }] },
    ],
    selfVoteHistory: [],
    speeches: [
      { seat: 5, round: 3, sequence: 1, text: '我是预言家。' },
      { seat: 6, round: 3, sequence: 2, text: '暂定投1。' },
    ],
    speechTurn: {
      stage: 'discussion',
      pendingSeats: [6],
      remainingSeats: [],
      nextStage: 'initialVote',
    },
  };
}
function claim(text, fields = {}) {
  return {
    text,
    kind: 'vote',
    source: 'official',
    certainty: 'certain',
    round: 3,
    stage: 'initial',
    subjectSeat: 6,
    targetSeat: 1,
    value: 'cast',
    affirmed: true,
    evidenceRefs: ['vote-3-initial-6'],
    ...fields,
  };
}
function audit(text, claims, input = context(), declarations = []) {
  return Facts.audit({ speakerSeat: input.seat, speech: text, claims: declarations }, input, {
    claims,
    uncertainties: [],
  });
}

test('过去暂定投1与正式投4分别建模，避免误拦历史意向', () => {
  const text = '昨天我发言时暂定投1，最后实际投了4号。';
  const report = audit(text, [
    claim('昨天我发言时暂定投1', {
      kind: 'intention',
      source: 'public_speech',
      stage: 'discussion',
      value: 'past',
      evidenceRefs: ['speech-2'],
    }),
    claim('最后实际投了4号', { targetSeat: 4 }),
  ]);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(
    report.checks.map((item) => item.status),
    ['intention', 'supported'],
  );
});

test('推测分句不会屏蔽同一句中的错误票型或伪造系统通知', () => {
  const text = '6号可能是狼，昨天我投了1号，系统通知我首夜获救。';
  const report = audit(text, [
    claim('6号可能是狼', { kind: 'inference', source: 'inference', certainty: 'uncertain' }),
    claim('昨天我投了1号'),
    claim('系统通知我首夜获救', {
      kind: 'notification',
      source: 'private_notice',
      round: 1,
      stage: 'night',
      targetSeat: 6,
      value: 'saved',
      evidenceRefs: [],
    }),
  ]);
  assert.deepEqual(
    report.issues.map((item) => item.rule),
    ['SPEECH_SELF_VOTE', 'SPEECH_PRIVATE_SOURCE'],
  );
});

for (const size of [6, 12]) {
  for (const stage of ['discussion', 'pk', 'lastWords']) {
    test(size + '人局' + stage + '末位等其他人说完的语义表达统一核验', () => {
      const input = context(size);
      input.speechTurn.stage = stage;
      const text = '我等其他人发言以后再决定投谁。';
      const item = claim(text, {
        kind: 'remaining_turns',
        round: 4,
        stage,
        value: 'has_following',
        targetSeat: null,
        evidenceRefs: ['current-turn'],
      });
      assert.equal(audit(text, [item], input).issues[0].rule, 'SPEECH_REMAINING_TURNS');
      input.speechTurn.remainingSeats = [2];
      assert.deepEqual(audit(text, [item], input).issues, []);
    });
  }
}

test('否定的发言机会主张仍核对实际已发言记录', () => {
  const text = '昨天5号跳预言家之后，我没有发言机会。';
  const item = claim(text, {
    kind: 'opportunity',
    stage: 'discussion',
    value: 'had_turn',
    targetSeat: null,
    affirmed: false,
    evidenceRefs: ['speech-1'],
  });
  const report = audit(text, [item]);
  assert.equal(report.issues[0].rule, 'SPEECH_OPPORTUNITY');
  assert.deepEqual(report.issues[0].expected.completedRefs, ['speech-2']);
});

test('轮到当前玩家的待发言安排也算回应机会', () => {
  const input = context();
  input.speeches = [{ seat: 5, round: 4, sequence: 3, text: '请6号回应。' }];
  const text = '5号质疑后我没有机会回应。';
  const item = claim(text, {
    kind: 'opportunity',
    round: 4,
    stage: 'discussion',
    value: 'had_turn',
    affirmed: false,
    evidenceRefs: ['speech-3'],
  });
  assert.equal(audit(text, [item], input).issues[0].expected.current, true);
});

test('真实没有后续回应机会可以通过，其他轮次的发言不混用', () => {
  const input = context();
  input.speeches[1].round = 2;
  const text = '昨天5号说完后我没有发言机会。';
  const item = claim(text, {
    kind: 'opportunity',
    stage: 'discussion',
    value: 'had_turn',
    affirmed: false,
    evidenceRefs: ['speech-1'],
  });
  assert.deepEqual(audit(text, [item], input).issues, []);
});

test('作者漏报的正文事实仍独立核验，作者自报的误分类只记诊断', () => {
  const text = '昨天我投了1号。';
  assert.equal(audit(text, [claim(text)]).issues.length, 1);
  const intended = claim(text, { kind: 'intention', value: 'past' });
  assert.equal(audit(text, [claim(text)], context(), [intended]).issues.length, 1);
  const correctText = '昨天我投了4号。';
  const report = audit(correctText, [claim(correctText, { targetSeat: 4 })], context(), [
    claim(correctText),
  ]);
  assert.deepEqual(report.issues, []);
  assert.ok(report.warnings.length);
});

test('投票轮次、复投、弃票与禁投资格分别核对', () => {
  const input = context();
  input.voteHistory.push({
    round: 3,
    stage: 'pk',
    ballots: [
      { seat: 6, target: null, eligible: false },
      { seat: 2, target: null, eligible: true },
    ],
  });
  const text = '昨天复投我没有资格，2号弃票。';
  assert.deepEqual(
    audit(
      text,
      [
        claim('昨天复投我没有资格', { stage: 'pk', targetSeat: null, value: 'ineligible' }),
        claim('2号弃票', {
          stage: 'pk',
          subjectSeat: 2,
          targetSeat: null,
          evidenceRefs: ['vote-3-pk-2'],
        }),
      ],
      input,
    ).issues,
    [],
  );
  assert.equal(
    audit(
      text,
      [claim('昨天复投我没有资格', { stage: 'initial', targetSeat: null, value: 'ineligible' })],
      input,
    ).issues.length,
    1,
  );
});

test('有资格投票的主张与实际投向分开核验', () => {
  const text = '我昨天有投票资格。';
  assert.deepEqual(audit(text, [claim(text, { value: 'eligible', targetSeat: null })]).issues, []);
});

test('本人历史投票补充记录在旧存档中仍可引用', () => {
  const input = context();
  input.voteHistory = [];
  input.selfVoteHistory = [{ round: 3, stage: 'initial', eligible: true, target: 4 }];
  const text = '昨天投了4号。';
  assert.deepEqual(audit(text, [claim(text, { targetSeat: 4 })], input).issues, []);
});

test('夜间结果逐条对照本人通知，诈身份和编查验保留策略空间', () => {
  const input = context();
  input.privateHistory = [{ round: 3, type: 'seer-action', data: { target: 2, result: '好人' } }];
  const text = '系统告诉我2号好人，我是预言家，3号查杀。';
  assert.deepEqual(
    audit(
      text,
      [
        claim('系统告诉我2号好人', {
          kind: 'notification',
          source: 'private_notice',
          targetSeat: 2,
          stage: 'night',
          value: 'good',
          evidenceRefs: ['private-1'],
        }),
        claim('我是预言家', { kind: 'role_claim', source: 'player_claim' }),
        claim('3号查杀', { kind: 'role_claim', source: 'player_claim' }),
      ],
      input,
    ).issues,
    [],
  );
  const other = '系统告诉我2号狼人。';
  assert.equal(
    audit(
      other,
      [
        claim(other, {
          kind: 'notification',
          source: 'private_notice',
          targetSeat: 2,
          stage: 'night',
          value: 'wolf',
        }),
      ],
      input,
    ).issues.length,
    1,
  );
});

for (const [value, type, data] of [
  ['wolf_target', 'wolf-result', { target: 2 }],
  ['witch_victim', 'witch-observation', { target: 2, victimVisible: true }],
  ['can_shoot', 'hunter-opportunity', { canShoot: true }],
]) {
  test(value + '通知依据实际可见结果核验', () => {
    const input = context();
    input.privateHistory = [{ round: 3, type, data }];
    const text = '我收到了系统通知。';
    const item = claim(text, {
      kind: 'notification',
      source: 'private_notice',
      stage: 'night',
      value,
      targetSeat: value === 'can_shoot' ? null : 2,
    });
    assert.deepEqual(audit(text, [item], input).issues, []);
    input.privateHistory = [];
    assert.equal(audit(text, [item], input).issues.length, 1);
  });
}

test('未公开刀口、他人私有通知、缺失轮次均不会被推断成可用证据', () => {
  const input = context();
  input.privateHistory = [
    { round: 3, type: 'witch-observation', data: { target: 2, victimVisible: false } },
  ];
  const text = '系统告诉我刀口是2号。';
  const item = claim(text, {
    kind: 'notification',
    source: 'private_notice',
    stage: 'night',
    value: 'witch_victim',
    targetSeat: 2,
  });
  assert.equal(audit(text, [item], input).issues.length, 1);
  assert.equal(audit(text, [{ ...item, subjectSeat: 2 }], input).checks[0].status, 'uncertain');
  assert.equal(audit(text, [{ ...item, round: null }], input).checks[0].status, 'uncertain');
});

test('先后顺序根据发言引用核验，非法引用不补猜', () => {
  const text = '6号先说，5号后说。';
  const item = claim(text, {
    kind: 'chronology',
    source: 'public_speech',
    stage: 'discussion',
    value: null,
    evidenceRefs: ['speech-2', 'speech-1'],
  });
  assert.equal(audit(text, [item]).issues[0].rule, 'SPEECH_CHRONOLOGY');
  const report = audit(text, [{ ...item, evidenceRefs: ['speech-404', 'speech-1'] }]);
  assert.deepEqual(report.issues, []);
  assert.ok(report.warnings.length);
});

test('明确未来轮次、假设及转述不当作当前官方事实拦截', () => {
  const text = '明天等其他人发言。如果我昨天投1号。5号说我投了1号。';
  assert.deepEqual(
    audit(text, [
      claim('明天等其他人发言', {
        kind: 'remaining_turns',
        round: 5,
        stage: 'discussion',
        value: 'has_following',
      }),
      claim('如果我昨天投1号', { certainty: 'hypothetical' }),
      claim('5号说我投了1号', { kind: 'quotation', source: 'public_speech' }),
    ]).issues,
    [],
  );
});

test('缺少原文定位、错误枚举、超出席位、错误复核结构会拒绝采用', () => {
  const text = '昨天我投了1号。';
  for (const item of [
    claim('原文没有这段'),
    claim(text, { source: 'secret' }),
    claim(text, { targetSeat: 13 }),
    { ...claim(text), extra: true },
  ])
    assert.throws(() => audit(text, [item]), { code: 'SPEECH_REVIEW_INVALID' });
  for (const review of [
    {},
    { claims: [], uncertainties: [], extra: true },
    { claims: [], uncertainties: [{ text: '不存在', reason: '不清楚' }] },
  ])
    assert.throws(() => Facts.audit({ speech: text }, context(), review), {
      code: 'SPEECH_REVIEW_INVALID',
    });
});

test('语义不确定保留可追溯诊断，并且不强制重写玩家策略', () => {
  const text = '刚才大概没机会回应。';
  const report = Facts.audit({ speech: text }, context(), {
    claims: [],
    uncertainties: [{ text, reason: '缺少具体锚点' }],
  });
  assert.deepEqual(report.issues, []);
  assert.equal(report.warnings[0].code, 'SEMANTIC_UNCERTAIN');
  assert.equal(report.warnings[1].code, 'DECLARATION_MISSING');
});

test('目录由玩家可见记录重建，发送目录省略重复的历史发言正文', () => {
  const input = context();
  input.factCatalog = { entries: [{ id: 'injected', data: { role: '隐藏身份' } }] };
  const evidence = Facts.catalog(input);
  assert.equal(
    evidence.entries.some((item) => item.id === 'injected'),
    false,
  );
  assert.equal(evidence.entries.find((item) => item.id === 'speech-2').data.text, '暂定投1。');
  const compact = Facts.catalog(input, true);
  assert.equal(compact.entries.find((item) => item.id === 'speech-2').data.text, undefined);
  assert.equal(compact.entries.find((item) => item.id === 'speech-2').data.sequence, 2);
  assert.deepEqual(
    compact.entries.map((item) => item.id),
    evidence.entries.map((item) => item.id),
  );
});

test('定点修订保留原稿、精确问题片段及证据', () => {
  const action = { speakerSeat: 6, speech: '我怀疑2号，昨天投了1号，今天仍投2号。', claims: [] };
  const report = audit(action.speech, [claim('昨天投了1号')]);
  const correction = Facts.correction(action, report);
  assert.match(correction, /保留其余推理、身份策略、怀疑对象及当前投票意向/);
  assert.match(correction, /今天仍投2号/);
  assert.match(correction, /vote-3-initial-6/);
  assert.match(correction, /"target":4/);
});

test('结构化审计日志保留核验链并过滤未知字段与凭证', () => {
  const report = audit('昨天投了1号。', [claim('昨天投了1号')]);
  report.apiKey = 'never-log-this';
  report.issues[0].apiKey = 'never-log-this';
  report.issues[0].expected.apiKey = 'never-log-this';
  const entry = safeEntry({ event: 'speech_review_received', task: 'speech', speechAudit: report });
  assert.equal(entry.event, 'speech_review_received');
  assert.equal(entry.speechAudit.issues[0].expected.target, 4);
  assert.doesNotMatch(JSON.stringify(entry), /never-log-this|apiKey/);
  assert.deepEqual(safeEntry(entry).speechAudit, entry.speechAudit);
});

test('旧票型缺少资格字段时保留已知投向，资格和空票的不确定性进入诊断', () => {
  const input = context();
  delete input.voteHistory[0].ballots[0].eligible;
  const text = '昨天投了4号。';
  assert.equal(audit(text, [claim(text, { targetSeat: 4 })], input).checks[0].status, 'supported');
  assert.equal(
    audit(text, [claim(text, { value: 'eligible' })], input).checks[0].status,
    'uncertain',
  );
  input.voteHistory[0].ballots[0].target = null;
  assert.equal(
    audit(text, [claim(text, { targetSeat: null })], input).checks[0].status,
    'uncertain',
  );
});

for (const declarations of [
  undefined,
  [],
  [claim('昨天我投了1号', { kind: 'inference', source: 'inference' })],
]) {
  test('本地正文规则独立于作者申报 ' + JSON.stringify(declarations), () => {
    const report = Facts.localAudit(
      { speakerSeat: 6, speech: '昨天我投了1号。', claims: declarations },
      context(),
    );
    assert.equal(report.method, 'local-rules');
    assert.equal(report.version, 2);
    assert.equal(report.issues[0].rule, 'SPEECH_SELF_VOTE');
    assert.equal(report.issues[0].expected.target, 4);
    assert.ok(report.validationDurationMs >= 0);
  });
}

test('本地校验不会因错误申报或非逐字定位要求重写正确正文', () => {
  const speech = '昨天我投了4号。';
  for (const declarations of [[claim(speech)], [claim('昨天投了4号')], [{ text: speech }]]) {
    const report = Facts.localAudit({ speakerSeat: 6, speech, claims: declarations }, context());
    assert.deepEqual(report.issues, []);
    assert.ok(report.warnings.length);
  }
});

test('本地校验在不同分句处理推测和可确定的错误事实', () => {
  const report = Facts.localAudit(
    { speech: '5号可能是狼，昨天我投了1号，系统通知我首夜获救。', claims: [] },
    context(),
  );
  assert.deepEqual(
    report.issues.map((issue) => issue.rule),
    ['SPEECH_SELF_VOTE', 'SPEECH_PRIVATE_SOURCE'],
  );
});

test('本地审计日志保留版本、来源和分段耗时', () => {
  const speechAudit = Facts.localAudit({ speech: '我怀疑2号。', claims: [] }, context());
  const entry = safeEntry({
    event: 'speech_local_checked',
    task: 'speech',
    speechAudit,
    generationDurationMs: 1234,
    validationDurationMs: 2,
  });
  assert.equal(entry.event, 'speech_local_checked');
  assert.equal(entry.speechAudit.version, 2);
  assert.equal(entry.speechAudit.method, 'local-rules');
  assert.equal(entry.generationDurationMs, 1234);
  assert.equal(entry.validationDurationMs, 2);
  assert.deepEqual(safeEntry(entry).speechAudit, entry.speechAudit);
});

test('本地票型检查兼容缺少资格字段的旧记录', () => {
  const input = context();
  delete input.voteHistory[0].ballots[0].eligible;
  const check = (speech) => Facts.localAudit({ speakerSeat: 6, speech, claims: [] }, input);
  assert.deepEqual(check('昨天我投了4号。').issues, []);
  assert.equal(check('昨天我投了1号。').issues[0].rule, 'SPEECH_SELF_VOTE');
  assert.deepEqual(check('昨天我没有投票资格。').issues, []);
  input.voteHistory[0].ballots[0].target = null;
  assert.deepEqual(check('昨天我弃票。').issues, []);
  assert.deepEqual(check('昨天我投了4号。').issues, []);
});

test('本地发言机会检查对照已经完成的轮次，当前首次机会可自然解释此前未发言', () => {
  const input = context();
  const check = (speech) => Facts.localAudit({ speakerSeat: 6, speech, claims: [] }, input);
  assert.equal(check('昨天5号发言后，我没有发言机会。').issues[0].rule, 'SPEECH_OPPORTUNITY');
  assert.equal(check('昨天5号起跳后，我没有再轮到白天发言。').issues[0].rule, 'SPEECH_OPPORTUNITY');
  input.speeches = input.speeches.slice(0, 1);
  assert.deepEqual(check('昨天5号发言后，我没有发言机会。').issues, []);
  input.speeches[0].round = input.round;
  assert.deepEqual(check('5号起跳之后，我没有发言机会，直到现在才开口。').issues, []);
  input.speeches.push({
    seat: 6,
    round: input.round,
    sequence: 2,
    text: '这是遗言。',
    lastWords: true,
  });
  assert.deepEqual(check('5号起跳以后，我没有再轮到白天发言。').issues, []);
});

test('自然身份主张及角色结果进入本地提示，明确伪造通知仍被核出', () => {
  const input = context();
  const speech = '我底牌女巫。首夜我看到的刀口是2号，我用解药救了2号。';
  const declarations = [
    claim('首夜我看到的刀口是2号', {
      kind: 'notification',
      source: 'private_notice',
      round: 1,
      stage: 'night',
      value: 'witch_victim',
      targetSeat: 2,
    }),
  ];
  const report = Facts.localAudit({ speakerSeat: 6, speech, claims: declarations }, input);
  assert.deepEqual(report.issues, []);
  assert.ok(report.warnings.some((warning) => warning.code === 'DECLARATION_CONTRADICTION'));
  assert.equal(
    Facts.localAudit({ speakerSeat: 6, speech: '系统通知我首夜刀口是2号。', claims: [] }, input)
      .issues[0].rule,
    'SPEECH_PRIVATE_SOURCE',
  );
});

test('错误申报轮次不会覆盖本地正文定位到的官方票型证据', () => {
  const input = context();
  input.voteHistory.push({
    round: 2,
    stage: 'initial',
    ballots: [{ seat: 6, target: 9, eligible: true }],
  });
  const speech = '昨天我投了1号。';
  const report = Facts.localAudit(
    {
      speakerSeat: 6,
      speech,
      claims: [
        claim('昨天我投了1号', {
          round: 2,
          evidenceRefs: ['vote-2-initial-6'],
        }),
      ],
    },
    input,
  );
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0].round, 3);
  assert.equal(report.issues[0].expected.target, 4);
  assert.deepEqual(report.issues[0].evidenceRefs, ['vote-3-initial-6']);
});

test('公开票型错误本地提出精确修订，意向、引用和不完整票型不改写', () => {
  const input = context();
  input.voteHistory = [
    { round: 2, stage: 'initial', ballots: [{ seat: 4, target: 3, eligible: true }] },
  ];
  const check = (speech) => Facts.localAudit({ speakerSeat: 6, speech, claims: [] }, input);
  const report = check('4号第二轮实际投了12号。我怀疑他。');
  assert.equal(report.correctedSpeech, '4号第二轮实际投了3号。我怀疑他。');
  assert.equal(report.repairs[0].evidenceRefs[0], 'vote-2-initial-4');
  for (const text of [
    '4号第二轮倾向投12号。',
    '“4号第二轮实际投了12号”是他的说法。',
    '如果4号第二轮实际投了12号，我会怀疑他。',
    '4号第二轮实际投了12号吗？',
  ]) {
    assert.equal(check(text).correctedSpeech, text);
  }
  input.voteHistory.push({
    round: 2,
    stage: 'pk',
    ballots: [{ seat: 4, target: 12, eligible: true }],
  });
  assert.equal(check('4号第二轮实际投了12号。').repairs.length, 0);
  assert.equal(check('4号第二轮首投实际投了12号。').correctedSpeech, '4号第二轮首投实际投了3号。');
});

test('本局模糊票型和已出局玩家当日表现分别提示而保留原文', () => {
  const input = context();
  input.round = 2;
  input.players[7].alive = false;
  input.speeches.push({ seat: 8, round: 1, lastWords: true, sequence: 9, text: '遗言' });
  const text = '现在8号遗言和今天的表现确实让我重新评估。你第二轮末尾也把票压向12号。';
  const report = Facts.localAudit({ speakerSeat: 6, speech: text, claims: [] }, input);
  assert.equal(report.correctedSpeech, text);
  assert.deepEqual(
    report.warnings.map((item) => item.code),
    ['ELIMINATED_TODAY_SPEECH', 'AMBIGUOUS_VOTE'],
  );
  assert.deepEqual(report.warnings[0].evidenceRefs, ['speech-9']);
});

test('修订审计和超时阶段经过诊断日志保留', () => {
  const input = context();
  input.voteHistory = [
    { round: 2, stage: 'initial', ballots: [{ seat: 4, target: 3, eligible: true }] },
  ];
  const report = Facts.localAudit(
    { speakerSeat: 6, speech: '4号第二轮实际投了12号。', claims: [] },
    input,
  );
  report.originalSpeech = report.speech;
  const entry = safeEntry({
    event: 'failed',
    task: 'speech',
    timeoutPhase: 'awaiting_upstream_headers',
    timeoutLimitMs: 180000,
    speechAudit: report,
  });
  assert.equal(entry.timeoutPhase, 'awaiting_upstream_headers');
  assert.equal(entry.timeoutLimitMs, 180000);
  assert.equal(entry.speechAudit.repairs[0].replacement, '4号第二轮实际投了3号');
  assert.equal(entry.speechAudit.originalSpeech, report.speech);
});
