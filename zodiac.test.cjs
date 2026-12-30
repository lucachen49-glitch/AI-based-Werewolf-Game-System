'use strict';
const { test, assert, vm, fs, setup } = require('./test-support/app-harness.cjs');
const zodiac = require('./zodiac.js'),
  topics = require('./zodiac-topics.js');
const { createHash } = require('node:crypto');
function show(saved = new Map()) {
  const { context } = setup(saved, false, false, false, true, { zodiac: true });
  const run = (code) => vm.runInContext(code, context);
  return { run, context };
}
for (const [name, stage, budgets] of [
  [
    '普通发言',
    {},
    [
      [40, 70, 70],
      [60, 100, 100],
      [80, 120, 120],
      [80, 150, 150],
    ],
  ],
  [
    'PK发言',
    { pk: [1, 2] },
    [
      [40, 80, 80],
      [40, 110, 110],
      [40, 140, 140],
      [40, 170, 170],
    ],
  ],
  [
    '遗言',
    { lastWords: true },
    [
      [40, 120, 120],
      [40, 160, 160],
      [40, 180, 180],
      [40, 180, 180],
    ],
  ],
]) {
  test(name + '独立配置各轮预算，按Unicode计数并允许短句', () => {
    for (const round of [undefined, 0, -1, '2', 1, 2, 3, 4, 9]) {
      const index = Number.isInteger(round) && round > 0 ? Math.min(round, 4) - 1 : 0;
      const [min, max, limit] = budgets[index];
      const context = { seat: 1, speeches: [], round, ...stage };
      const policy = zodiac.speechPolicy(context);
      assert.deepEqual([policy.min, policy.max, policy.limit], [min, max, limit]);
      assert.deepEqual(Object.keys(policy).sort(), ['guidance', 'limit', 'max', 'min']);
      assert.equal(typeof policy.guidance, 'string');
      const suggested = min + '–' + max;
      const prompt = zodiac.prompt(zodiac.cast[0], context);
      assert.ok(prompt.includes(suggested) && prompt.includes(limit + '字'));
      assert.match(prompt, /信息不足可以更短，不要凑字数/);
      const boundary = '🌓'.repeat(limit - 1) + '。';
      assert.equal(zodiac.review(boundary, context), '');
      for (const speech of [
        '我再听听。',
        '我认可解释，暂不追加问题。',
        '依据现有信息，我暂时保留判断。',
      ])
        assert.equal(zodiac.review(speech, context), '');
      const correction = zodiac.review(boundary + '！', context);
      assert.ok(correction.includes(suggested) && correction.includes(limit + '字以内'));
      assert.match(correction, new RegExp('有' + (limit + 1) + '字'));
    }
  });
}
test('遗言优先使用独立预算且不随隐藏身份变化', () => {
  for (const round of [1, 2, 3, 4, 9]) {
    const policy = zodiac.speechPolicy({ round, lastWords: true });
    for (const role of ['狼人', '守卫', '预言家', '女巫', '猎人', '平民'])
      assert.deepEqual(zodiac.speechPolicy({ round, lastWords: true, pk: true, role }), policy);
  }
});
test('实际发言提示允许认可和收口，改票可重评旧证据并核对他人回应机会', () => {
  const { run, context } = show();
  run('game.start();game.phase="discussion"');
  for (const role of ['狼人', '平民']) {
    context.testRole = role;
    run('game.players[0].role=testRole');
    for (const stage of [{}, { pk: [1, 2] }, { lastWords: true }]) {
      context.testStage = stage;
      const prompt = run(
        'agentMessages(0,profiles[0],"speech",{...buildAgentContext(0,"speech"),...testStage})[0].content',
      );
      for (const phrase of [
        '可以简短认可已有解释、直接表态或有依据地保留判断',
        '无需制造分歧或强行追问',
        '对方已充分解释的问题及时收口',
        '再次追问须指出新增事实或尚未回答的具体部分',
        '重新评估已有证据或承认先前错误',
        '说明变化原因，无需等待新增证据',
        '对方尚无回应机会',
        '不因未回答直接认定回避',
        '允许诈身份和编角色结果等策略',
      ])
        assert.ok(prompt.includes(phrase), phrase);
      assert.doesNotMatch(
        prompt,
        /没人点名就找一处真分歧|给一条能改变判断的依据或追问|改票须有新依据/,
      );
    }
    const votePrompt = run(
      'agentMessages(0,profiles[0],"vote",buildAgentContext(0,"vote"))[0].content',
    );
    assert.match(votePrompt, /重新评估已有证据或承认先前错误/);
    assert.doesNotMatch(votePrompt, /改票须有新依据/);
  }
});
test('各角色实际发言和投票收到讨论指导，狼人残局提醒不进入其他角色或任务', () => {
  const { run, context } = show();
  run('game.start()');
  const discussion = '出现新的已公开票型或行动后';
  const endgame = '接近终局时，先结合 context.players';
  for (const role of ['狼人', '守卫', '预言家', '女巫', '猎人', '平民']) {
    context.strategyRole = role;
    run('game.players[0].role=strategyRole');
    for (const stage of [
      { phase: 'discussion', pk: null },
      { phase: 'voting', pk: [0, 1] },
      { phase: 'lastWords', pk: null },
    ]) {
      context.strategyStage = stage;
      run(
        'game.phase=strategyStage.phase;game.pk=strategyStage.pk;game.lastWordsQueue=[0];game.lastWordsDestination="night"',
      );
      for (const task of ['speech', 'vote']) {
        context.strategyTask = task;
        const { prompt, input, unchanged } = JSON.parse(
          run(`JSON.stringify((()=>{
            const c=buildAgentContext(0,strategyTask), before=JSON.stringify(c);
            const messages=agentMessages(0,profiles[0],strategyTask,c);
            return {prompt:messages[0].content,input:JSON.parse(messages[1].content),unchanged:before===JSON.stringify(c)};
          })())`),
        );
        for (const phrase of [
          discussion,
          '谁推动放逐、各自承担的行动风险、可能收益',
          '已充分回应且本人认可的旧争议可以简短收口',
          '同票只作为关系线索',
          '独立同判、倒钩和好人犯错',
          '不能仅凭同票确定阵营',
          '没有已公开票型或有效新线索时，可以直接表态或保留判断',
          '不必虚构证据、制造分歧或追问',
          '重新评估已有证据或承认先前错误',
        ])
          assert.ok(prompt.includes(phrase), role + '/' + task + '/' + stage.phase + '/' + phrase);
        assert.equal(prompt.split(discussion).length - 1, 1);
        assert.equal(prompt.includes(endgame), role === '狼人');
        assert.equal(unchanged, true);
        assert.deepEqual(input.context.voteHistory, []);
        assert.equal(input.context.round, 1);
        if (role === '狼人') {
          for (const phrase of [
            '屠边胜负条件、本人可见私有信息和公开身份声明',
            '公开身份主张可能有诈，不能直接当成真实身份',
            '不要假设未获知的他人身份',
            '仍可认错、撤回身份、改票、弃票或策略性欺骗',
            '无需强制悍跳或套用固定出人结论',
          ])
            assert.ok(prompt.includes(phrase), phrase);
        }
        if (task === 'speech') {
          assert.ok(prompt.includes('无需制造分歧或强行追问'));
          assert.ok(prompt.includes('允许诈身份和编角色结果等策略'));
          const expectedStage =
            stage.phase === 'lastWords' ? 'lastWords' : stage.pk ? 'pk' : 'discussion';
          assert.equal(input.context.speechTurn.stage, expectedStage);
        }
      }
    }
    run('game.phase="night";game.pk=null');
    for (const task of ['night', 'hunter']) {
      context.strategyTask = task;
      const prompt = run(
        'agentMessages(0,profiles[0],strategyTask,buildAgentContext(0,strategyTask))[0].content',
      );
      assert.ok(!prompt.includes(discussion));
      assert.ok(!prompt.includes(endgame));
    }
  }
});

// Fixed excerpts from the completed game reviewed on 2026-12-20, without reading live logs.
function strategyFixture(round, livingSeats) {
  const { run, context } = show();
  context.strategyRoles = [
    '狼人',
    '预言家',
    '猎人',
    '狼人',
    '狼人',
    '狼人',
    '女巫',
    '平民',
    '平民',
    '平民',
    '守卫',
    '平民',
  ];
  context.strategyRound = round;
  context.strategyLiving = livingSeats;
  run(`game.start();game.phase="discussion";game.round=strategyRound;
    game.players.forEach((p,i)=>{p.role=strategyRoles[i];p.alive=strategyLiving.includes(i+1)});
    game.logs=[];game.speechHistory=[];game.speeches=[];game.publicOrder=0;`);
  return { run, context };
}

test('第三天分票公布后的提示保留公开票型，未把狼队或他人用药信息注入好人上下文', () => {
  const { run, context } = strategyFixture(4, [1, 3, 4, 9, 12]);
  context.strategyBallots = [
    [1, 11],
    [3, null],
    [4, 11],
    [5, 11],
    [7, 5],
    [9, 4],
    [11, 5],
    [12, 4],
  ];
  run(`game.voteHistory=[{round:3,stage:"initial",decisionPublicOrder:45,publicOrder:46,
    ballots:strategyBallots.map(([seat,target])=>({seat,target,eligible:true})),
    result:"exile",eliminated:11,pkCandidates:[]}];
    game.logs=[{publicOrder:50,round:4,phase:"discussion",text:"天亮了。5 号、7 号玩家昨夜出局。"}];
    game.publicOrder=50;
    game.privateHistory[0]=[{round:4,phase:"night",type:"wolf-choice",stage:"initial",data:{target:7}}];
    game.privateHistory[6]=[{round:4,phase:"night",type:"witch-action",stage:"action",data:{save:false,poison:5}}];
    game.privateHistory[10]=[{round:3,phase:"night",type:"guard-action",stage:"action",data:{target:7}}];`);
  for (const id of [0, 8, 11]) {
    context.strategyId = id;
    for (const task of ['speech', 'vote']) {
      context.strategyTask = task;
      const [system, user] = JSON.parse(
        run(
          'JSON.stringify(agentMessages(strategyId,profiles[strategyId],strategyTask,buildAgentContext(strategyId,strategyTask)))',
        ),
      );
      const c = JSON.parse(user.content).context;
      assert.deepEqual(
        c.voteHistory[0].ballots.map(({ seat, target }) => [seat, target]),
        context.strategyBallots,
      );
      assert.deepEqual(
        c.players.filter((p) => p.alive).map((p) => p.seat),
        [1, 3, 4, 9, 12],
      );
      assert.ok(c.players.every((p) => !Object.hasOwn(p, 'role')));
      assert.ok(system.content.includes('同票只作为关系线索'));
      assert.equal(c.publicEvents[0].text, '天亮了。5 号、7 号玩家昨夜出局。');
      assert.doesNotMatch(user.content, /witch-action|guard-action|poison/);
      if (id === 0) {
        assert.deepEqual(c.wolfTeammates, [4, 5, 6]);
        assert.equal(c.privateHistory[0].data.target, 7);
      } else {
        assert.equal(c.role, '平民');
        assert.deepEqual(c.privateHistory, []);
        assert.equal(Object.hasOwn(c, 'wolfTeammates'), false);
        assert.equal(Object.hasOwn(c, 'wolfAttackHistory'), false);
        assert.doesNotMatch(user.content, /wolf-choice/);
      }
    }
  }
});

test('三人残局复用存活与身份声明，自己的角色和狼队信息继续隔离', () => {
  const { run, context } = strategyFixture(5, [1, 3, 12]);
  run(`game.speechHistory=[
    {id:2,round:4,pk:false,publicOrder:52,text:"我是猎人。"},
    {id:11,round:5,pk:false,publicOrder:62,text:"我仍是平民。1号请明确身份。"}
  ];game.publicOrder=62;`);
  const wolfSpeech = JSON.parse(
    run('JSON.stringify(agentMessages(0,profiles[0],"speech",buildAgentContext(0,"speech")))'),
  );
  const wolfContext = JSON.parse(wolfSpeech[1].content).context;
  assert.equal(wolfContext.role, '狼人');
  assert.deepEqual(wolfContext.wolfTeammates, [4, 5, 6]);
  assert.deepEqual(
    wolfContext.players.filter((p) => p.alive).map((p) => p.seat),
    [1, 3, 12],
  );
  assert.deepEqual(
    wolfContext.speeches.map((s) => [s.seat, s.text]),
    [
      [3, '我是猎人。'],
      [12, '我仍是平民。1号请明确身份。'],
    ],
  );
  assert.ok(wolfSpeech[0].content.includes('比较不同身份说法与当前局面能否相容'));
  run(
    'game.speechHistory.push({id:0,round:5,pk:false,publicOrder:63,text:"我是平民。"});game.publicOrder=63',
  );
  for (const [id, role] of [
    [2, '猎人'],
    [11, '平民'],
  ]) {
    context.strategyId = id;
    const [system, user] = JSON.parse(
      run(
        'JSON.stringify(agentMessages(strategyId,profiles[strategyId],"vote",buildAgentContext(strategyId,"vote")))',
      ),
    );
    const c = JSON.parse(user.content).context;
    assert.equal(c.role, role);
    assert.deepEqual(
      c.speeches.map((s) => s.seat),
      [3, 12, 1],
    );
    assert.equal(c.speeches.at(-1).text, '我是平民。');
    assert.ok(c.players.every((p) => !Object.hasOwn(p, 'role')));
    assert.equal(Object.hasOwn(c, 'wolfTeammates'), false);
    assert.ok(!system.content.includes('接近终局时，先结合 context.players'));
    assert.ok(system.content.includes('出现新的已公开票型或行动后'));
  }
});

test('残局策略提醒不拦截合法诈身份、撤回或弃票，也不增加请求', async () => {
  for (const speech of [
    '我是平民，今天倾向投12号。',
    '我收回猎人身份，暂时保留判断。',
    '我认可解释，今天弃票。',
  ]) {
    const { run, context } = strategyFixture(5, [1, 3, 12]);
    let calls = 0;
    context.reply = async () => {
      calls++;
      return JSON.stringify({ speakerSeat: 1, speech, claims: [] });
    };
    const result = await run('apiCall=reply;requestAgentDecision(0,"speech",{},epoch)');
    assert.equal(result.action?.speech, speech);
    assert.equal(calls, 1);
  }
  const { run, context } = strategyFixture(5, [1, 3, 12]);
  let calls = 0;
  context.reply = async () => {
    calls++;
    return JSON.stringify({ target: null });
  };
  const result = await run('apiCall=reply;requestAgentDecision(0,"vote",{},epoch)');
  assert.equal(result.action?.target, null);
  assert.equal(calls, 1);
});

test('后期超长只修订一次，合法次稿完整进入字幕与记录，硬限制不变', async () => {
  const { run, context } = show();
  const text = '我想再核对一下大家的判断。'.repeat(30);
  const attempts = [];
  context.reply = async (p, messages, opts) => {
    attempts.push([messages[0].content, opts.maxTokens]);
    return JSON.stringify({ speakerSeat: 1, speech: text, claims: [] });
  };
  const result = await run(
    'game.start();game.phase="discussion";game.round=4;apiCall=reply;requestAgentDecision(0,"speech",{},epoch)',
  );
  assert.equal(result.action?.speech, text);
  assert.deepEqual(
    attempts.map((a) => a[1]),
    [12000, 12000],
  );
  assert.match(attempts[1][0], /压缩到150字以内/);
  context.body = text;
  assert.equal(run('addSpeech(0,body);transcript.at(-1).text'), text);
  assert.equal(run('NightfallObserver.speechSegments(body).map(x=>x.text).join("")'), text);
  assert.equal(run('NightfallObserver.readingTime(body)'), text.length * 200);
  assert.throws(() => run('game.addSpeech(0,"字".repeat(1401))'), /1400/);
});
test('星盘发牌只洗牌一次，翻牌结束后才开始行动，暂停重置取消开场', async () => {
  const { run, context } = show();
  const stages = [];
  context.capture = (ms, token, valid, ignore, onProgress) => {
    onProgress(0);
    stages.push([ms, run('game.phase'), run('dealState.stage')]);
    onProgress(1);
    return Promise.resolve(valid());
  };
  await run(
    'let deals=0,actions=0;const deal=game.start.bind(game);game.start=()=>{deals++;return deal()};presentationWait=capture;runGame=async()=>{if(!dealState)actions++};start()',
  );
  assert.deepEqual(stages, [
    [3400, 'lobby', 'flight'],
    [1600, 'night', 'reveal'],
  ]);
  assert.equal(run('deals'), 1);
  assert.equal(run('actions'), 1);
  assert.equal(run('commentaryQueue.some(e=>e.kind==="start")'), false);
  let release;
  context.hold = () => new Promise((r) => (release = r));
  const opening = run('reset();presentationWait=hold;start()');
  await new Promise(setImmediate);
  assert.equal(run('togglePause();paused'), true);
  assert.equal(run('setPerspective("god");dealState.stage'), 'flight');
  run('reset()');
  release(true);
  await opening;
  assert.equal(run('dealState'), null);
  assert.equal(run('game.phase'), 'lobby');
  assert.equal(run('actions'), 1);
});
test('开场音效只在时间点跨越时响，跳帧和隐藏标签页不会积压', () => {
  const { run, context } = show();
  const played = [];
  context.cue = (name) => played.push(name);
  run(
    'effects.play=cue;let s={elapsed:-1};for(const t of [0,0,1200,2000,2620,3300,3400,4500])ZodiacOpening.advance(s,t,epoch)',
  );
  assert.deepEqual(played, ['orbit', 'eclipse', 'comet', 'land', 'land-alt', 'turn', 'seal']);
  assert.equal(run('s.revealed'), 12);
  run('document.hidden=true;ZodiacOpening.advance({elapsed:-1},0,epoch)');
  assert.equal(played.length, 7);
});
test('星座版产品只展示 12 人，旧房间、旧剧本和旧人格不会串入对局', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.doesNotMatch(html, /data-room="6"|data-rule="6"|scenario-settings.html|story-game.js/);
  assert.match(html, /src="zodiac.js"/);
  const base = {
    name: '旧名',
    personality: '过往的人设',
    humorLevel: 0,
    control: 'api',
    model: 'sample',
    endpoint: 'https://example.test',
    hasKey: true,
  };
  const saved = new Map([
    ['nightfall-profiles-v1', JSON.stringify([base])],
    ['nightfall-spectator-v1', JSON.stringify({ perspective: 'god', narratorEnabled: true })],
    ['nightfall-story-id', 'legacy'],
  ]);
  const { run } = show(saved);
  assert.equal(run('game.size'), 12);
  assert.equal(run('reset(6);game.size'), 12);
  assert.equal(run('spectatorPrefs.perspective'), 'public');
  assert.equal(run('spectatorPrefs.narratorEnabled'), false);
  assert.equal(run('profiles[0].name'), '小燃');
  assert.equal(run('new Set(profiles.map(x=>x.castId)).size'), 12);
  assert.equal(run('profiles[0].humorLevel'), 3);
  const raw = run(
    'profiles[0].personality="开门见山";profiles[0].humorLevel=1;serializedProfiles()[0]',
  );
  for (const [k, v] of Object.entries(base)) assert.equal(raw[k], v);
  assert.equal(raw.zodiacOptions.style, '开门见山');
  assert.equal(run('buildProfiles(serializedProfiles())[0].humorLevel'), 1);
  assert.equal(run('buildProfiles(serializedProfiles())[0].personality'), '开门见山');
  assert.equal(run('buildProfiles(serializedProfiles())[0].name'), '小燃');
});
test('十二位原画、昼夜状态及缩略图可访问且与生产清单一致', () => {
  const manifest = JSON.parse(fs.readFileSync('assets/zodiac/art.json', 'utf8'));
  const { allowed } = require('./static-manifest.cjs');
  for (const id of [...zodiac.cast.map((c) => c.id), 'stage']) {
    const art = manifest[id];
    assert.equal(art.status, 'done');
    assert.ok(art.prompt);
    for (const mode of id === 'stage' ? [''] : ['', 'thumb', 'closed']) {
      const file = zodiac.path(id, mode);
      assert.ok(allowed.has(file));
      const buf = fs.readFileSync(file);
      assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
      assert.equal(
        createHash('sha256').update(buf).digest('hex'),
        art.outputs[file.split('/').pop()],
      );
    }
  }
});
test('十二席共享可见星座，私有角色隔离，提示词和模拟发言均区分人物与场合', () => {
  const { run } = show();
  run(
    'game.start();game.phase="discussion";game.players.forEach((p,i)=>p.role=Nightfall.ROLES[12][i])',
  );
  const voices = new Set();
  for (const c of zodiac.cast) {
    const context = run('buildAgentContext(' + c.seat + ',"speech")');
    assert.equal(context.players[c.seat].sign, c.sign);
    assert.equal(
      context.players.some((p) => p.role),
      false,
    );
    assert.equal(context.name, c.nick);
    const prompt = run(
      'agentMessages(' +
        c.seat +
        ',profiles[' +
        c.seat +
        '],"speech",buildAgentContext(' +
        c.seat +
        ',"speech"))[0].content',
    );
    assert.ok(prompt.includes(c.title) && prompt.includes('40–70') && !prompt.includes('300—500'));
    assert.ok(prompt.includes(context.role === '狼人' ? c.wolf : c.good));
    assert.ok(zodiac.prompt(c, { ...context, pk: true }).includes('40–80'));
    const line = run('localDecision(' + c.seat + ',"speech").speech');
    assert.ok(line.includes(c.opening));
    voices.add(line);
  }
  assert.equal(voices.size, 12);
});
test('复读、点名和长度检查区分 1 号与 11 号，保留必要的短句', () => {
  const text = '我今天只问一个问题，昨天你为什么最后又投给七号？';
  const context = {
    seat: 1,
    speeches: [
      { seat: 11, text: '11号', sequence: 1 },
      { seat: 2, text: '我想问1号。', sequence: 2 },
      { seat: 1, text, sequence: 3 },
    ],
  };
  assert.deepEqual(zodiac.focus(context).addressedToMe, [2]);
  assert.deepEqual(
    zodiac.focus({
      ...context,
      speeches: [
        { seat: 3, sequence: 4, text: '十一号。' },
        { seat: 3, sequence: 5, text: '一号呢？' },
      ],
    }).addressedToMe,
    [5],
  );
  assert.match(zodiac.review(text + '！', context), /太像/);
  assert.equal(zodiac.review('我投七号。', context), '');
  assert.match(zodiac.review('字'.repeat(161), context), /压缩/);
  assert.equal(zodiac.review('字'.repeat(81), { ...context, lastWords: true }), '');
  assert.match(zodiac.review('字'.repeat(121), { ...context, lastWords: true }), /40–120/);
});
test('风格修订与格式和事实纠错共用一次预算，第二次合法正文原样保留', async () => {
  const { run, context } = show();
  const text = '我想问七号一个问题，为什么你前后两次说法不一样？';
  let calls = 0;
  context.reply = async () => {
    calls++;
    return JSON.stringify({ speakerSeat: 1, speech: text, claims: [] });
  };
  const result = await run(
    'game.start(); game.phase="discussion";game.addSpeech(1,"' +
      text +
      '");apiCall=reply;requestAgentDecision(0,"speech",{},epoch)',
  );
  assert.equal(result.action?.speech, text);
  assert.equal(calls, 2);
});
test('选题保留原话与时间，区分投票意向和 PK 资格限制，缺少证据时留空', () => {
  const cast = zodiac.roster(),
    entries = [];
  const add = (text, meta) => {
    const n = entries.length;
    entries.push({
      id: 'e' + n,
      startedMs: n * 1000,
      endedMs: n * 1000 + 890,
      text,
      kind: 'dialogue',
      round: 1,
      stage: 'initial',
      ...meta,
    });
  };
  const pick = () => topics.pick({ cast, entries });
  assert.deepEqual(pick(), []);
  add('我怀疑11号。', { seat: 0 });
  add('1号为什么这么说？我投给十二号。', { seat: 10 });
  add('11 号玩家投给 1 号。', {
    kind: 'commentary',
    eventKind: 'vote-reveal',
    voter: 10,
    target: 0,
  });
  assert.equal(pick()[0].rank, 5);
  assert.equal(pick()[0].startedMs, 1000);
  assert.match(topics.format(pick()[0]), /11号水瓶座.*我投给十二号/);
  assert.ok(pick().some((c) => c.rank === 4));
  add('11 号玩家投给 3 号。', {
    kind: 'commentary',
    eventKind: 'vote-reveal',
    voter: 10,
    target: 2,
    stage: 'pk',
  });
  assert.ok(pick().some((c) => c.rank === 3));
  assert.equal(pick().filter((c) => c.rank === 5).length, 1);
  add('平票', { eventKind: 'pk', kind: 'commentary' });
  assert.equal(pick().filter((c) => c.rank === 3).length, 1);
  entries.length = 0;
  add('如果没人解释，我投给3号。', { seat: 2 });
  add('3 号玩家投给 1 号。', { kind: 'commentary', eventKind: 'vote-reveal', voter: 2, target: 0 });
  assert.deepEqual(pick(), []);
  entries[0].text = '我投给11号。理由是他的解释前后矛盾。';
  assert.equal(pick()[0].rank, 5);
  for (const text of ['他当时说“我投给11号。”', '我投给11号。我改投1号。', '我不投11号。']) {
    entries[0].text = text;
    assert.deepEqual(pick(), []);
  }
});
test('表态索引只收录本人的发言和有资格的投票，座号使用一至十二', () => {
  const history = zodiac.stanceHistory({
    seat: 1,
    speeches: [
      { seat: 11, round: 1, sequence: 1, text: '我怀疑3号。' },
      { seat: 1, round: 1, sequence: 2, text: '我怀疑十一号。我投给12号。' },
    ],
    voteHistory: [
      {
        round: 1,
        stage: 'initial',
        ballots: [
          { seat: 11, eligible: true, target: 1 },
          { seat: 1, eligible: true, target: 12 },
        ],
      },
      { round: 1, stage: 'pk', ballots: [{ seat: 1, eligible: false, target: null }] },
    ],
  });
  assert.deepEqual(
    history.statements.map((s) => s.target),
    [11, 12],
  );
  assert.deepEqual(history.myLastVotes, [{ round: 1, stage: 'initial', target: 12 }]);
});
for (const perspective of ['public', 'god'])
  test(
    '完整星座模拟局 ' + perspective + '，录制从台词首字开始、所有唱票逐笔对应且不请求配音',
    async () => {
      const { run, context } = show();
      const entries = [];
      context.recordingTranscriptBegin = (m) => {
        entries.push({ ...m, caption: run('$("portraitCaption").textContent') });
        return 'e' + entries.length;
      };
      context.recordingTranscriptEnd = () => {};
      run(
        'turnDelay=0;portraitMode=true;setPerspective("' +
          perspective +
          '");speakText=()=>{throw Error("不应发音")};game.random=(()=>{let seed=37;return ()=>((seed=seed*16807%2147483647)/2147483647)})();',
      );
      await run('start()');
      assert.equal(run('runError'), '');
      assert.equal(run('game.phase'), 'ended');
      const lines = entries.filter((e) => e.kind === 'dialogue');
      assert.ok(lines.length > 0);
      assert.equal(lines.length, run('game.speechHistory.length'));
      for (const line of lines) {
        assert.equal(line.caption, Array.from(line.text)[0]);
        assert.equal(line.name, zodiac.cast[line.seat].nick);
      }
      assert.equal(
        entries.filter((e) => e.eventKind === 'vote-reveal').length,
        run('game.voteHistory.flatMap(r=>r.ballots).filter(b=>b.eligible).length'),
      );
      assert.equal(
        entries.filter((e) => e.eventKind === 'vote-summary').length,
        run('game.voteHistory.length'),
      );
      assert.equal(
        entries.some((e) => e.eventKind === 'night-cue'),
        perspective === 'god',
      );
      assert.equal(entries.at(-1).revealedRoles.length, 12);
      assert.equal(
        entries.slice(0, -1).some((e) => e.revealedRoles),
        false,
      );
    },
  );

test('本地嘉宾从自己的发言计算轮次，用真实票型应对质疑', () => {
  const context = {
    seat: 1,
    round: 2,
    speeches: [{ seat: 2, sequence: 1, text: '1号，你提名谁？' }],
    voteHistory: [],
  };
  const line = zodiac.local(0, context, 1, null, 2);
  assert.ok(line.startsWith(zodiac.cast[0].opening));
  assert.match(line, /2号，你提到我了/);
  context.speeches.push({ seat: 1, sequence: 2, text: line });
  context.voteHistory.push({
    stage: 'initial',
    ballots: [{ seat: 2, eligible: true, target: 11 }],
  });
  const next = zodiac.local(0, context, 1, null, 2);
  assert.match(next, /2号投给了11号/);
  assert.ok(!zodiac.similar(line, next));
});

test('录制实测无对白、两位座号与旁白翻页，末页可按 UTF-16 区间还原', async () => {
  const { run, context } = show();
  const seen = [];
  context.recordingTranscriptBegin = (e) => {
    seen.push({ ...e, pages: new Map() });
    return String(seen.length);
  };
  context.recordingTranscriptCaption = (id, frame) => {
    const entry = seen[Number(id) - 1];
    assert.equal(entry.text.slice(frame.start, frame.start + frame.text.length), frame.text);
    entry.pages.set(frame.start, frame.text);
  };
  context.recordingTranscriptEnd = () => {};
  run(
    'presentationWait=async(ms,token,valid,ignore,onProgress)=>{for(let i=0;i<=200;i++) onProgress?.(i/200);return true}',
  );
  run(
    'turnDelay=0;portraitMode=true;setPerspective("god");game.random=(()=>{let seed=37;return ()=>((seed=seed*16807%2147483647)/2147483647)})();',
  );
  await run('start()');
  assert.equal(run('runError'), '');
  assert.ok(seen.some((e) => e.kind === 'dialogue' && e.pages.size > 1));
  assert.ok(seen.some((e) => e.kind === 'commentary' && e.pages.size > 1));
  for (const e of seen) {
    assert.equal([...e.pages.values()].join(''), e.text);
    if (e.eventKind === 'vote-reveal') assert.equal(e.audioMode, 'caption_only');
  }
  const obs = require('./observer.js');
  const parts = obs.speechSegments('🙂这是接近分页边缘的一段很长很长的文字12号。');
  assert.equal(obs.captionFrame(parts, 0, 1).text, '🙂');
  assert.ok(!parts.some((part) => part.text.endsWith('1')));
});
