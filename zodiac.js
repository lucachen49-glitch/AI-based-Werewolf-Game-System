(function (root, create) {
  const api = create();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NightfallZodiac = api;
})(globalThis, () => {
  'use strict';
  // The cast never carries a dealt role, a model credential or another player's notes.
  const cast = [
    [
      'aries',
      '白羊',
      '小燃',
      '女',
      '#ff866c',
      3,
      '直球先锋',
      '急性子，短句先亮判断再逼问，冲错了会当场笑自己。',
      '先抓最含糊的理由，敢先举手。',
      '主动挑一个真实漏洞打，不盲保队友。',
      '正面接招，能认错也敢反问。',
      '先别给我铺红毯，直接走重点。',
      '说错了我自己收回，躲着不表态可不行。',
    ],
    [
      'taurus',
      '金牛',
      '大壮',
      '男',
      '#65e2a5',
      2,
      '精打细算',
      '慢半拍再开口，擅长用日常消费打比方，笑话说得像在报账。',
      '比较两种投法的实际代价。',
      '用稳妥的选择换信任，少做无谓承诺。',
      '拆开质疑逐项算账。',
      '我这票是辛苦钱，不能冲动消费。',
      '理由能值几票，得看它经不经得起复盘。',
    ],
    [
      'gemini',
      '双子',
      '阿双',
      '男',
      '#ffda63',
      4,
      '双向辩手',
      '接话飞快，喜欢短暂扮演两个立场再拆自己的台，结尾必须选边。',
      '试着替嫌疑人辩护，看哪一步讲不通。',
      '给同一件事另一个合理解释。',
      '用对方的逻辑反问，别自己绕晕。',
      '我脑子里俩人刚开完会，投票还得我来。',
      '换个角度想一遍，兴许刚才替人辩护的我才离谱。',
    ],
    [
      'cancer',
      '巨蟹',
      '糖糖',
      '女',
      '#ffacb3',
      2,
      '温柔补刀',
      '有亲和力，记得谁替谁解围，先安抚再轻声指出不对劲。',
      '从谁在帮谁说话入手。',
      '安抚被怀疑的好人，以退为进。',
      '温和地分清关心和包庇。',
      '先把情绪放我这儿，理由你自己拿好。',
      '愿意替人说话是好事，可别顺手替人做决定。',
    ],
    [
      'leo',
      '狮子',
      '耀哥',
      '男',
      '#ffb847',
      3,
      '高调领队',
      '气场很足，喜欢拍板和领票，翻车会拿自己的面子开玩笑。',
      '提出可验证的主张，主动承担责任。',
      '争取讨论主导权，放大合理分歧。',
      '自信回应，必要时给自己找个好笑的台阶。',
      '我先把面子寄存一下，免得待会儿摔了。',
      '谁有反证现在就摆，我这人输得起。',
    ],
    [
      'virgo',
      '处女',
      '知微',
      '女',
      '#7ce7da',
      2,
      '细节校对',
      '留意一个词、一个先后顺序，用精准的短评制造冷幽默。',
      '核对轮次和原话，区分推测与断言。',
      '挑细节立论，避免伪造记录。',
      '指出对方偷换了哪个词。',
      '我没带红笔，今天就口头批注。',
      '把猜测和亲眼看见分开说，就是帮大忙了。',
    ],
    [
      'libra',
      '天秤',
      '阿衡',
      '男',
      '#a7bcff',
      2,
      '公平裁判',
      '优雅调停，拿同一把尺量两边，纠结过后给一个果断结论。',
      '做对称检验，让证据决定站边。',
      '用公平标准质疑强势好人。',
      '把同样的问题问回去。',
      '先把滤镜摘了，两边用同一套标准。',
      '我可以纠结，但我的票不能同时坐两把椅子。',
    ],
    [
      'scorpio',
      '天蝎',
      '夜岚',
      '女',
      '#d496ff',
      2,
      '伏笔猎手',
      '语气低调，记得旧承诺，停顿后用短句精准回击。',
      '等关键承诺出现落差再追问。',
      '保留一处真实矛盾，在关键时机提出。',
      '先引原话再反击，克制少解释。',
      '我话少，记性倒还行。',
      '现在怎么答都行，下轮我会记得。',
    ],
    [
      'sagittarius',
      '射手',
      '阿野',
      '男',
      '#79cbff',
      4,
      '自由散人',
      '松弛爱冒险，拿旅行和运动作夸张类比，敢一句话打破共识。',
      '质疑最省事的结论。',
      '用意外但说得通的角度转移焦点。',
      '先自嘲卸力，再回击核心。',
      '先踩个刹车，我还不想跟团游。',
      '万一全车坐反了方向，靠人多也到不了站。',
    ],
    [
      'capricorn',
      '摩羯',
      '简宁',
      '女',
      '#67cfab',
      2,
      '冷面经理',
      '高效务实，推演下一轮，偶尔一本正经地用职场语言说荒诞的事。',
      '给出今天的选择和明天验证的办法。',
      '推动最有利的处理顺序。',
      '拿行动结果说话。',
      '先明确一下，咱们今天的任务是找狼。',
      '开会不能只产出下一次会议。',
    ],
    [
      'aquarius',
      '水瓶',
      '阿澈',
      '男',
      '#54ddff',
      3,
      '逆向实验',
      '联想跳脱，会从被忽略的小事提出反例，再回到可验证的事实。',
      '试着推翻当前最顺的故事。',
      '用反例制造真实的不确定性。',
      '把质疑变成一个能验证的实验。',
      '我想把这个问题倒过来放一下。',
      '一个猜想要是怎么都能解释，那它跟没解释差不多。',
    ],
    [
      'pisces',
      '双鱼',
      '泡泡',
      '女',
      '#f5a7ee',
      3,
      '共情戏精',
      '共情丰富，擅长代入对手演一小段内心戏，再用反差收尾。',
      '比较玩家动机与真实行动。',
      '用可信的感受讲另一种可能。',
      '先承认对方的感受，再说哪里演不通。',
      '让我代入一下，先别急着给这出戏发奖。',
      '感动归感动，投票的时候我还是得看行动。',
    ],
  ].map(
    (
      [id, sign, nick, gender, color, humor, title, style, good, wolf, defense, opening, aside],
      seat,
    ) =>
      Object.freeze({
        seat,
        id,
        sign: sign + '座',
        nick,
        gender,
        color,
        humor,
        title,
        style,
        good,
        wolf,
        defense,
        opening,
        aside,
        glyph: String.fromCodePoint(0x2648 + seat) + '︎',
        evidenceHabit: good,
        voteChangeCondition: '出现可核对的新票型、行动或前后矛盾时重新评估。',
        pressureResponse: defense,
        wolfStrategy: wolf,
        expressionBoundary: '涉及票数、轮次或座位时说清号码，不把星座或人设当作身份线索。',

      }),
  );
  Object.freeze(cast);
  function roster() {
    return cast.map(({ seat, id, sign, nick, gender, title, style }) => ({
      seat,
      id,
      sign,
      name: nick,
      gender,
      title,
      style,
    }));
  }
  function bind(p, seat) {
    const c = cast[seat],
      opts = p.zodiacOptions?.id === c.id ? p.zodiacOptions : {};
    const { name, personality, personalityPreset, humorLevel } = p;
    return {
      ...p,
      baseIdentity: { name, personality, personalityPreset, humorLevel },
      castId: c.id,
      name: c.nick,
      personality:
        typeof opts.style === 'string' && opts.style.trim()
          ? opts.style.trim().slice(0, 500)
          : c.style,
      personalityPreset: 'custom',
      humorLevel:
        Number.isInteger(opts.humor) && opts.humor >= 0 && opts.humor <= 4 ? opts.humor : c.humor,
    };
  }
  function serialize({ baseIdentity, castId, ...p }) {
    return {
      ...p,
      ...baseIdentity,
      zodiacOptions: { id: castId, style: p.personality, humor: p.humorLevel },
    };
  }
  const path = (id, mode = '') => 'assets/zodiac/' + id + (mode ? '-' + mode : '') + '.webp';
  const rounds = [
    [40, 70, 70, '依据已有信息给出初步判断，存在疑点时说明依据或验证方法。'],
    [60, 100, 100, '结合上一轮的发言和票型核对变化，有身份对跳时比较双方依据。'],
    [80, 120, 120, '串联历轮表态、投票和身份对跳，解释关键矛盾和改票原因。'],
    [
      80,
      150,
      150,
      '必要时完整盘狼坑，对照票型变化、前后矛盾和不同身份假设，说明哪条证据决定你的选择。',
    ],
  ];
  const lastWordsLimits = [120, 160, 180, 180];
  const pkLimits = [80, 110, 140, 170];
  function speechPolicy({ round, lastWords, pk }) {
    const index = Number.isInteger(round) && round > 0 ? Math.min(round, rounds.length) - 1 : 0;
    const [min, max, limit, guidance] = rounds[index];
    if (lastWords)
      return {
        min: 40,
        max: lastWordsLimits[index],
        limit: lastWordsLimits[index],
        guidance: '留下最关键的判断和可供核查的线索。',
      };
    if (pk)
      return {
        min: 40,
        max: pkLimits[index],
        limit: pkLimits[index],
        guidance: '集中回应争议，解释关键票型或为自己辩护。',
      };
    return { min, max, limit, guidance };
  }
  function prompt(c, context) {
    const { min, max, limit, guidance } = speechPolicy(context);
    return (
      '你是常驻嘉宾' +
      c.sign +
      '的' +
      c.nick +
      '，' +
      c.title +
      '。' +
      '本局行动习惯：' +
      (context.role === '狼人' ? c.wolf : c.good) +
      '受质疑时：' +
      c.defense +
      '星座只塑造表达，不是身份线索。不要介绍星座、念人设或透露幕后提示。' +
      '本次以' +
      min +
      '–' +
      max +
      '字为宜，' +
      (context.pk || context.lastWords ? '最多' : '关键推理可以展开到') +
      limit +
      '字。' +
      guidance +
      '信息不足可以更短，不要凑字数。' +
      '有人点名时结合原话回应关键质疑，能引用几个原字就别整段复述。没有实质分歧或新问题时，可以简短认可已有解释、直接表态或有依据地保留判断，无需制造分歧或强行追问。对方已充分解释的问题及时收口，再次追问须指出新增事实或尚未回答的具体部分。首位缺信息时可以提出验证方法，不要虚构上文，也不要从头总结。' +
      '先想自己上回说了什么，改口要解释变化。不要照搬别人的比喻、开头和结尾。笑点来自本局，偶尔接梗或自嘲即可；没有机会就直接说人话。提人优先说几号。'
    );
  }
  function focus(context) {
    const mine = context.speeches.filter((s) => s.seat === context.seat);
    const chinese = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][
      context.seat - 1
    ];
    const mention = new RegExp(
      '(?:^|[^0-9一二三四五六七八九十])(?:' + context.seat + '|' + chinese + ')\\s*号',
    );
    const ids = (rows) => rows.map((s) => s.sequence);
    const last = mine.at(-1)?.sequence || 0;
    const since = context.speeches.filter((entry) => entry.sequence > last);
    const questions = context.speeches.filter((entry) =>
      /[？?]|请.*(?:解释|说明|回应|补充)|为什么/u.test(entry.text),
    );
    const exchanges = questions.slice(-8).map((entry) => {
      const addressed = (context.players || [])
        .filter(
          (player) =>
            player.seat !== entry.seat &&
            new RegExp('(?:^|[^0-9])' + player.seat + '\\s*号').test(entry.text),
        )
        .map((player) => player.seat);
      const replies = context.speeches.filter(
        (reply) =>
          reply.sequence > entry.sequence &&
          addressed.includes(reply.seat) &&
          new RegExp('(?:^|[^0-9])' + entry.seat + '\\s*号').test(reply.text),
      );
      const uniqueQuestion =
        addressed.length === 1 &&
        questions.filter(
          (question) =>
            question.seat === entry.seat &&
            new RegExp('(?:^|[^0-9])' + addressed[0] + '\\s*号').test(question.text),
        ).length === 1;
      const accepted =
        uniqueQuestion &&
        entry.seat === context.seat &&
        context.speeches.find(
          (reply) =>
            reply.seat === context.seat &&
            replies.some(
              (answer) =>
                answer.sequence < reply.sequence &&
                new RegExp(
                  '(?:^|[^0-9])' +
                    answer.seat +
                    '\\s*号(?:这(?:个|处)|的)?解释(?:我接受|能成立|我认可)(?=[，,。！？!?]|$)',
                ).test(reply.text),
            ),
        );
      return {
        question: entry.sequence,
        replies: ids(replies),
        status: accepted ? 'accepted_by_self' : 'unconfirmed',
        ...(accepted ? { acceptedAt: accepted.sequence } : {}),
      };
    });
    return {
      myPrevious: ids(mine.slice(-2)),
      addressedToMe: ids(
        context.speeches.filter((s) => s.seat !== context.seat && mention.test(s.text)).slice(-3),
      ),
      recent: ids(context.speeches.slice(-4)),
      sinceMyLastSpeech: ids(since),
      newPublicEvents: (context.publicEvents || [])
        .filter(
          (entry) =>
            Number.isInteger(entry.publicOrder) &&
            entry.publicOrder > (mine.at(-1)?.publicOrder || 0),
        )
        .map((entry) => 'event-' + entry.publicOrder),
      exchanges,
    };
  }
  // Index only this seat's own public statements. A bluff is not a private system fact.
  function stanceHistory(context) {
    const mine = context.speeches.filter((s) => s.seat === context.seat);
    const notes = [];
    const seen = new Set();
    for (const speech of mine) {
      const parts = speech.text.match(/[^。！？\n]+[。！？]?/gu) || [];
      for (const part of parts) {
        const matches = part.matchAll(
          /(?:我(?:现在|暂时|还是|更|决定|改为)?)(怀疑|不信|信任|相信|信|保|站|想投|投给|投|改投|改票给|认好)\s*(1[0-2]|[1-9]|十一|十二|十|[一二三四五六七八九])\s*号/gu,
        );
        for (const match of matches) {
          const index = [
            '',
            '一',
            '二',
            '三',
            '四',
            '五',
            '六',
            '七',
            '八',
            '九',
            '十',
            '十一',
            '十二',
          ].indexOf(match[2]);
          const target = index > 0 ? index : Number(match[2]);
          if (target === context.seat || seen.has(speech.sequence + ':' + target)) continue;
          seen.add(speech.sequence + ':' + target);
          notes.push({
            round: speech.round,
            sequence: speech.sequence,
            wording: match[1],
            target,
            excerpt: part.slice(0, 100),
          });
        }
      }
    }
    return {
      statements: notes.slice(-6),
      myLastVotes: context.voteHistory
        .flatMap((v) => {
          const b = v.ballots.find((row) => row.seat === context.seat);
          return b?.eligible ? [{ round: v.round, stage: v.stage, target: b.target }] : [];
        })
        .slice(-3),
    };
  }
  function claimIndex(context) {
    const speeches = context.speeches || [];
    return speeches.map((speech) => {
      const text = String(speech.text || '');
      const sentences = text.match(/[^。！？!?]+[。！？!?]?/gu) || [text];
      const coreClaims = sentences.filter(Boolean).slice(0, 3).map((part) => part.trim()).filter(Boolean);
      const explicit = Array.isArray(speech.evidenceRefs) ? speech.evidenceRefs.filter(Boolean) : [];
      const inferred = [...text.matchAll(/event[-_]?([0-9]+)/giu)].map((m) => 'event-' + m[1]);
      const evidenceRefs = [...new Set([...explicit, ...inferred])];
      const responses = speeches
        .filter((reply) => reply.sequence > speech.sequence &&
          new RegExp('(?:回应|回答|解释|反驳|针对).*?' + speech.seat + '\\s*号|(?:^|[^0-9])' + speech.seat + '\\s*号').test(reply.text || ''))
        .map((reply) => reply.sequence);
      return {
        sequence: speech.sequence,
        seat: speech.seat,
        round: speech.round,
        coreClaims,
        evidenceRefs,
        responses,
        newJudgment: /改|重新|更相信|更怀疑|因此|但是|不过|撤回|认可|补充/u.test(text),
      };
    });
  }

  function strategy(c, context, task) {
    const role = context.role;
    const behavior=context.personalityStrategy===false?'':[
      c.evidenceHabit,c.voteChangeCondition,c.pressureResponse,role==='狼人'?c.wolfStrategy:'',c.expressionBoundary
    ].filter(Boolean).join(' ');
    const play = {
      狼人: '结合队友与公开身份声明安排掩护和施压，保留悍跳与反向投票的空间。首轮独立选刀，复选再参考首轮意见。',
      守卫: '核对守护记录，结合公开身份声明判断狼队下一步，权衡同守同救风险。',
      预言家: '优先核实有分歧的存活席位，权衡公开查验对当轮投票和自身存活的影响。',
      女巫: '综合已知信息、剩余药水与存活人数评估用药收益，勿把猜测当成真实刀口。',
      猎人: '权衡可信证据和误伤风险，信息不足可以不发动技能。',
      平民: '交叉核对声明、公开票型和改口依据，不要假设隐藏身份。',
    };
    return (
      (play[role] || '') + behavior +
      (task !== 'speech' ? '你的决策风格：' + (role === '狼人' ? c.wolf : c.good) : '') +
      (['vote', 'speech'].includes(task)
        ? 'stanceHistory 是本人先前表态的原话索引和近期票型，不代表真实身份或私有事实。核对上下文、引用和假设，优先回应点名。可以依据新信息、重新评估已有证据或承认先前错误来调整判断和改票，说明变化原因，无需等待新增证据。禁止披露内部思考过程。' +
          '已充分回应且本人认可的旧争议可以简短收口，避免轮流复述同一处措辞或认错。出现新的已公开票型或行动后，优先比较谁推动放逐、各自承担的行动风险、可能收益，以及这些信息如何改变先前判断。同票只作为关系线索，结合独立同判、倒钩和好人犯错等解释比较，不能仅凭同票确定阵营。没有已公开票型或有效新线索时，可以直接表态或保留判断，不必虚构证据、制造分歧或追问。' +
          (role === '狼人'
            ? '接近终局时，先结合 context.players 中的存活玩家、屠边胜负条件、本人可见私有信息和公开身份声明，比较不同身份说法与当前局面能否相容，再自主选择诈身份、反打或其他路线。公开身份主张可能有诈，不能直接当成真实身份。不要假设未获知的他人身份。仍可认错、撤回身份、改票、弃票或策略性欺骗，无需强制悍跳或套用固定出人结论。'
            : '')
        : '')
    );
  }
  const clean = (text) => Array.from(text.replace(/[\s\p{P}\p{S}]/gu, ''));
  function similar(a, b) {
    const left = clean(a),
      right = clean(b);
    if (Math.min(left.length, right.length) < 12) return false;
    const grams = (s) => new Set(s.slice(2).map((_, i) => s.slice(i, i + 3).join('')));
    const A = grams(left),
      B = grams(right);
    return (2 * [...A].filter((t) => B.has(t)).length) / (A.size + B.size) >= 0.78;
  }
  function review(text, context) {
    const n = Array.from(text).length;
    const { min, max, limit } = speechPolicy(context);
    if (n > limit)
      return `这段有${n}字，请压缩到${limit}字以内，保留核心推理。一般以${min}–${max}字为宜。`;
    const opening=text.split(/[，。！？]/u)[0];
    const prior=context.speeches.find(s=>opening.length>=12&&s.text.split(/[，。！？]/u)[0]===opening);
    if(prior&&!/因为|改判|但|票型|撤回|复投|回应|刚才|新增|所以/u.test(text.slice(opening.length)))
      return '开场已出现，直接回应公开事实或简短收口，保留有新依据的同判。';
    const repeated = context.speeches
      .filter((s, i) => s.seat === context.seat || i >= context.speeches.length - 5)
      .find((s) => similar(text, s.text));
    return repeated
      ? '与第' +
          repeated.sequence +
          '段发言太像。避免复述，说明判断变化或未回应的关键点，也可以简短认可已有解释。'
      : '';
  }
  // Inference contexts use 1-based seat numbers. Engine choices use zero-based ids.
  function local(seat, context, target, known, humor) {
    const c = cast[seat],
      mine = context.speeches.filter((x) => x.seat === context.seat);
    const turns = mine.length;
    const addressed = focus(context).addressedToMe.at(-1);
    const reply = context.speeches.find(
      (s) => s.sequence === addressed && s.sequence > (mine.at(-1)?.sequence || 0),
    );
    const last = context.voteHistory.at(-1);
    const ballot = last?.ballots.find((x) => x.seat === target + 1 && x.eligible);
    const vote = ballot
      ? (last.stage === 'pk' ? '上次复投，' : '上次首投，') +
        ballot.seat +
        '号' +
        (ballot.target == null ? '弃票了。' : '投给了' + ballot.target + '号。')
      : '';
    const check =
      known && context.role === '预言家'
        ? '我跳预言家，验到' + (Number(known[0]) + 1) + '号是狼人。'
        : '';
    const other = target == null ? '大家' : target + 1 + '号';
    const question = [
      '你最想投谁？别只划范围，给个具体理由。',
      '这票要是投错，明天的损失你怎么算？',
      '如果立场翻过来，哪句话你还愿意认？',
      '你现在最想替谁说句话？我想听原因。',
      '敢不敢先把判断亮出来？我跟你对答案。',
      '你的依据是已经发生的事，还是推测？',
      '换个你不信任的人这样讲，你也买账吗？',
      '哪一句判断，你愿意留到下轮再认一次？',
      '要是一个跟票的都没有，你还坚持吗？',
      '明天先验证谁，能排个优先级吗？',
      '如果你猜错了，什么证据能推翻它？',
      '站在对面的角度，你最怕被问到什么？',
    ][seat];
    const retort = [
      '我敢点人，也敢改票，前提是新理由够硬。',
      '要我跟票可以，先把证据的明细给我看看。',
      '替你解释容易，替你投票这事可就难了。',
      '我心软归心软，帮忙打圆场也得先看理由。',
      '声音大不等于证据足，这条对我也有效。',
      '把“可能”两个字拿掉，意思就变了。',
      '我听理由，不给先发言的人额外加分。',
      '我会回头查，最初那句话到底是谁说的。',
      '我跟丢过旅行团，倒还没跟丢自己的判断。',
      '我只认能在下一轮得到检验的结论。',
      '如果正好反过来，眼下的解释还站得住吗？',
      '我愿意信那份委屈，可我还得看看行动。',
    ][seat];
    const joke = humor > 0 ? (turns === 0 ? c.opening : turns === 1 ? c.aside : '') : '';
    const challenge = reply ? reply.seat + '号，你提到我了。' : '';
    if (context.lastWords)
      return (
        (check || vote || challenge) +
        retort +
        '我先退场，剩下的人请把' +
        other +
        '的说法和最终票型放在一起看。'
      );
    if (context.pk) {
      const voters =
        last?.ballots.filter((b) => b.eligible && b.target === context.seat).map((b) => b.seat) ||
        [];
      const defense = voters.length ? voters.join('、') + '号刚才投了我。' : '';
      return (check || defense) + retort + '麻烦' + other + '再想想，' + question;
    }
    const lastSpeaker = context.speeches.at(-1);
    const bridge =
      lastSpeaker && lastSpeaker.seat !== context.seat
        ? [
            '顺着' + lastSpeaker.seat + '号刚才的思路，我再补一个问题。',
            '听完' + lastSpeaker.seat + '号，我想换个人问问。',
            lastSpeaker.seat + '号的判断我先记下，等投完再对照。',
            '比起马上回应' + lastSpeaker.seat + '号，我更想看下一票。',
          ][(seat + turns) % 4]
        : '这轮信息还少，我先给个验证的办法。';
    const opening = check || vote || challenge || bridge;
    const response = turns > 1 && !reply && turns % 2 === 0 ? retort : joke;
    const ask =
      turns % 2
        ? question
        : [
            '谁先提出这个判断，谁只是跟着点头？',
            '下一轮怎么检验你的想法？',
            '哪条新信息会让你改主意？',
          ][Math.floor(turns / 2 + seat) % 3];
    const lead = reply && !vote && !check ? retort : '';
    const targetLine = [
      '我点一下' + other + '，',
      '想跟' + other + '对笔账。',
      '换' + other + '来答，',
      '想请' + other + '帮个忙，',
      other + '，轮到你表态了。',
      '跟' + other + '核对一下。',
      other + '，换你来评评。',
      '我记下' + other + '了。',
      other + '，接个球。',
      '给' + other + '留个问题。',
      other + '，来做个实验。',
      other + '，借我一个视角。',
    ][seat];
    return (
      response +
      opening +
      lead +
      targetLine +
      (turns ? ask : question) +
      (turns === 0 && !reply && humor === 0 ? retort : '')
    );
  }
  return {
    cast,
    roster,
    bind,
    serialize,
    path,
    speechPolicy,
    prompt,
    focus,
    review,
    local,
    similar,
    stanceHistory,
    claimIndex,
    strategy,
  };
});
