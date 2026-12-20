'use strict';
const {
  test,
  assert,
  vm,
  setup,
  speechPipeline,
  until,
} = require('./test-support/app-harness.cjs');
const { safeEntry } = require('./agent-log.cjs');

function validator() {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  read('reset(12);game.start()');
  const input = {
    seat: 6,
    round: 3,
    role: '猎人',
    privateHistory: [],
    players: Array.from({ length: 12 }, (_, i) => ({
      seat: i + 1,
      name: i === 5 ? '星野' : i === 4 ? '阿洛' : '玩家' + (i + 1),
    })),
    allowedTargets: [],
    speechTurn: {
      stage: 'discussion',
      isLastSpeaker: true,
      remainingSeats: [],
      nextStage: 'initialVote',
    },
    speeches: [7, 8, 2].map((seat, index) => ({
      seat,
      round: 3,
      pk: false,
      sequence: index + 1,
      text: '公开发言',
    })),
  };
  context.inputContext = input;
  return {
    read,
    context,
    input,
    issues(text) {
      context.inputSpeech = text;
      return JSON.parse(read('JSON.stringify(speechFactIssues(inputSpeech,inputContext))'));
    },
  };
}

test('结构化席位必填并核对类型、范围及请求席位，自然正文可直接通过', () => {
  const h = validator();
  for (const [value, rule] of [
    [undefined, 'SPEAKER_SEAT_REQUIRED'],
    [null, 'SPEAKER_SEAT_TYPE'],
    ['6', 'SPEAKER_SEAT_TYPE'],
    [6.5, 'SPEAKER_SEAT_TYPE'],
    [0, 'SPEAKER_SEAT_RANGE'],
    [13, 'SPEAKER_SEAT_RANGE'],
    [5, 'SPEAKER_SEAT_MISMATCH'],
  ]) {
    h.context.inputJSON = JSON.stringify({ speakerSeat: value, speech: '我想先回应刚才的质疑。' });
    assert.throws(
      () => h.read('validateAgentDecision(5,"speech",inputJSON,inputContext)'),
      (error) => error.validation.rule === rule && error.validation.expectedSeat === 6,
    );
  }
  h.context.inputJSON = JSON.stringify({ speakerSeat: 6, speech: '我想先回应刚才的质疑。' });
  assert.equal(h.read('validateAgentDecision(5,"speech",inputJSON,inputContext).speakerSeat'), 6);
  h.input.players = h.input.players.slice(0, 6);
  h.context.inputJSON = JSON.stringify({ speakerSeat: 7, speech: '直接讨论。' });
  assert.throws(
    () => h.read('validateAgentDecision(5,"speech",inputJSON,inputContext)'),
    (error) => error.validation.rule === 'SPEAKER_SEAT_RANGE',
  );
});

test('正文座号交由结构化speakerSeat核对，点名开场和历史自报均正常通过', () => {
  const h = validator();
  for (const speech of [
    '10号、9号都点到我昨晚守谁，我先说清楚：我守了自己。',
    '我是5号。',
    '五号，我先回应刚才的质疑。',
    '5号，我先回应你的质疑。',
  ]) {
    h.context.inputJSON = JSON.stringify({ speakerSeat: 6, speech, claims: [] });
    assert.equal(h.read('validateAgentDecision(5,"speech",inputJSON,inputContext).speakerSeat'), 6);
    assert.deepEqual(
      JSON.parse(
        h.read(
          'JSON.stringify(validateSpeechFacts(JSON.parse(inputJSON),inputContext,inputJSON).issues)',
        ),
      ),
      [],
    );
  }
});

test('实际问题原句命中通知来源、发言顺序及末位校验', () => {
  const h = validator();
  const cases = [
    [
      '我有10号首夜救我的私有信息，所以10号说自己是女巫、首夜救6，我能对上。',
      'SPEECH_PRIVATE_SOURCE',
    ],
    ['8号指出这个偏差后，7号还没有正面解释，就把焦点转成票型。', 'SPEECH_CHRONOLOGY'],
    [
      '7号的问题不只是听漏了5号已经明确把10放第一位，而是8号指出这个偏差后，7号还没有正面解释，就把焦点转成5号前后判断没串起来。',
      'SPEECH_CHRONOLOGY',
    ],
    ['等听完后续发言，再看有没有新的信息能改变我的判断。', 'SPEECH_REMAINING_TURNS'],
    ['我会根据后续回应再定票。', 'SPEECH_REMAINING_TURNS'],
  ];
  for (const [text, rule] of cases)
    assert.ok(
      h.issues(text).some((issue) => issue.rule === rule),
      text,
    );
});

test('策略发言、引语、否定、假设、问题及未来轮次保留', () => {
  const h = validator();
  for (const text of [
    '我是预言家，昨夜查验8号是狼人。',
    '我是女巫，首夜救了6号。',
    '10号说首夜救了我，我暂时相信这个说法。',
    '我没有收到被救通知，这只是10号的公开自述。',
    '我没有私有信息，只能从公开发言推测。',
    '“我有10号救我的私有信息。”这句话有问题。',
    '如果系统通知我被救，我才会确认。',
    '我可能记错了，8号指出后7号又回应了吗？',
    '系统告诉我8号是好人吗？',
    '7号目前尚未解释这个问题。',
    '明天我会根据后续回应再定票。',
    '下一轮等听完后续发言，再决定投谁。',
    '8号指出这个问题后，7号还没有正面解释。',
  ])
    assert.deepEqual(h.issues(text), [], text);
});

test('通知核对本人已收到的跨轮次观察、查验结果和刀口', () => {
  const h = validator();
  h.input.privateHistory = [
    { round: 1, type: 'seer-action', stage: 'settled', data: { target: 8, result: '好人' } },
  ];
  assert.deepEqual(h.issues('系统告诉我8号是好人。'), []);
  assert.equal(h.issues('系统告诉我8号是狼人。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  assert.equal(h.issues('系统告诉我9号是好人。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  assert.deepEqual(h.issues('第一轮系统告诉我8号是好人。'), []);
  assert.equal(h.issues('第二轮系统告诉我8号是好人。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  h.input.privateHistory = [
    { round: 3, type: 'witch-observation', data: { victimVisible: true, target: 8 } },
  ];
  assert.deepEqual(h.issues('系统告诉我昨夜刀口是8号。'), []);
  assert.equal(h.issues('系统告诉我昨夜刀口是9号。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  h.input.privateHistory[0].data.victimVisible = false;
  assert.equal(h.issues('系统告诉我昨夜刀口是8号。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
});

test('系统公开公告与普通系统提示可自然引用，私有通知按具体内容核对', () => {
  const h = validator();
  for (const text of [
    '系统告诉我昨晚是平安夜。',
    '系统通知我们现在天亮了。',
    '系统告诉我9号已经出局。',
    '系统告诉我狼人获胜了。',
    '系统提示我现在轮到我发言。',
  ])
    assert.deepEqual(h.issues(text), [], text);
});

test('旧对局保留的本人查验与狼刀信息支持通知校验，并继续核对目标结果', () => {
  const h = validator();
  h.input.role = '预言家';
  h.input.checks = { 8: '好人' };
  assert.deepEqual(h.issues('第一轮系统告诉我8号是好人。'), []);
  assert.equal(h.issues('系统告诉我8号是狼人。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  h.input.role = '狼人';
  h.input.wolfAttackHistory = [{ round: 2, target: 8 }];
  assert.deepEqual(h.issues('第二轮系统告诉我狼刀是8号。'), []);
  assert.equal(h.issues('第一轮系统告诉我狼刀是8号。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
  assert.equal(h.issues('第二轮系统告诉我狼刀是9号。')[0].rule, 'SPEECH_PRIVATE_SOURCE');
});

test('先后校验按轮次和阶段区分，真实后续回应通过', () => {
  const h = validator();
  const text = '8号指出偏差后，7号又回应了票型。';
  assert.equal(h.issues(text)[0].rule, 'SPEECH_CHRONOLOGY');
  h.input.speeches.push({ seat: 7, round: 3, pk: true, text: 'PK回应' });
  assert.equal(h.issues(text)[0].rule, 'SPEECH_CHRONOLOGY');
  h.input.speeches.push({ seat: 7, round: 3, pk: false, lastWords: true, text: '遗言回应' });
  assert.equal(h.issues(text)[0].rule, 'SPEECH_CHRONOLOGY');
  h.input.speeches.unshift({ seat: 8, round: 2, pk: false }, { seat: 7, round: 2, pk: false });
  assert.deepEqual(h.issues('上一轮' + text), []);
  h.input.speeches.push({ seat: 7, round: 3, pk: false, text: '实际后续回应' });
  assert.deepEqual(h.issues(text), []);
});

for (const count of [6, 12]) {
  for (const stage of ['discussion', 'pk', 'lastWords']) {
    test(`${count}人${stage}上下文顺序、末位与下一阶段按实际队列生成且隔离副本`, () => {
      const { context } = setup(new Map(), false);
      const read = (code) => vm.runInContext(code, context);
      read(`reset(${count});game.start();game.phase='${stage === 'pk' ? 'voting' : stage}';
        game.speechOrder=[2,0,1];game.pk=${stage === 'pk' ? '[2,0,1]' : 'null'};
        game.lastWordsQueue=[0,1];game.lastWordsDestination='night';
        game.speeches=[{id:2,pk:${stage === 'pk'}}];
        game.speechHistory=[{id:2,text:'实际前文',round:1,pk:${stage === 'pk'}}];
        globalThis.built=buildAgentContext(0,'speech');`);
      const built = JSON.parse(read('JSON.stringify(built)'));
      assert.deepEqual(built.speechTurn, {
        stage,
        pendingSeats: [1, 2],
        remainingSeats: [2],
        isLastSpeaker: false,
        nextStage: stage === 'lastWords' ? 'night' : stage === 'pk' ? 'pkVote' : 'initialVote',
      });
      assert.equal(built.speeches[0].sequence, 1);
      read('built.speechTurn.pendingSeats.pop();built.speeches[0].text="修改副本"');
      assert.equal(read('game.speechHistory[0].text'), '实际前文');
      assert.deepEqual(
        JSON.parse(read('JSON.stringify(buildAgentContext(1,"speech").speechTurn.remainingSeats)')),
        [],
      );
      assert.equal(read('buildAgentContext(1,"speech").speechTurn.isLastSpeaker'), true);
      if (stage === 'lastWords') {
        read('game.lastWordsDestination="discussion"');
        assert.equal(read('buildAgentContext(1,"speech").speechTurn.nextStage'), 'discussion');
      }
    });
  }
}

test('结构化席位错误自动重写一次，错误草稿不进入后文和播放，正文无需自报', async (t) => {
  const h = speechPipeline(t, { actors: [0, 1] });
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('错误草稿', 2);
  await until(() => h.chat.length === 2);
  assert.equal(h.read('game.speechHistory.length'), 0);
  assert.equal(h.read('transcript.length'), 0);
  assert.equal(h.playbacks.length, 0);
  assert.notEqual(h.chat[0].body.requestId, h.chat[1].body.requestId);
  assert.equal(h.chat[0].body.messages[1].content, h.chat[1].body.messages[1].content);
  assert.equal(h.events[0].validation.rule, 'SPEAKER_SEAT_MISMATCH');
  h.chat[1].speech('我想先回应刚才的质疑。');
  await until(() => h.chat.length === 3 && h.playbacks.length === 1);
  const next = JSON.parse(h.chat[2].body.messages[1].content).context;
  assert.deepEqual(
    next.speeches.map(({ text }) => text),
    ['我想先回应刚才的质疑。'],
  );
  assert.equal(Object.hasOwn(next.speeches[0], 'speakerSeat'), false);
  assert.deepEqual(h.playbacks[0], {
    id: 0,
    text: '我想先回应刚才的质疑。',
    finish: h.playbacks[0].finish,
  });
  h.chat[2].speech('我也回应这张票。');
  h.playbacks[0].finish();
  await until(() => h.playbacks.length === 2);
  h.playbacks[1].finish();
  await running;
});

for (const [rule, draft] of [
  ['SPEECH_PRIVATE_SOURCE', '我有10号首夜救我的私有信息。'],
  ['SPEECH_CHRONOLOGY', '8号指出问题后，7号就把焦点转成票型。'],
  ['SPEECH_REMAINING_TURNS', '等听完后续发言，再决定投谁。'],
  ['SPEECH_SELF_VOTE', '昨天我首投11。'],
  ['SPEECH_OPPORTUNITY', '第一轮8号指出问题后，我又回应了他。'],
]) {
  test(`${rule}在实际发言入口重写一次，仅采纳修正正文`, async (t) => {
    const h = speechPipeline(t, { size: 12, actors: [0] });
    h.read(`game.privateHistory[0]=[];game.speechHistory=[
      {id:6,round:1,pk:false,text:'7号原发言'},
      {id:7,round:1,pk:false,text:'8号指出问题'}]`);
    if (rule === 'SPEECH_SELF_VOTE')
      h.read(
        `game.round=2;game.voteHistory=[{round:1,stage:'initial',ballots:[{seat:1,eligible:true,target:4}],pkCandidates:[]}];`,
      );
    const running = h.start();
    await until(() => h.chat.length === 1);
    h.chat[0].speech(draft);
    await until(() => h.chat.length === 2);
    assert.equal(h.events[0].validation.rule, rule);
    assert.equal(h.read('game.speechHistory.length'), 2);
    assert.equal(h.read('transcript.length'), 0);
    assert.equal(h.playbacks.length, 0);
    assert.equal(h.chat[1].body.messages[1].content, h.chat[0].body.messages[1].content);
    assert.notEqual(h.chat[1].body.requestId, h.chat[0].body.requestId);
    h.chat[1].speech('我根据已有发言和票型判断。');
    await until(() => h.playbacks.length === 1);
    assert.equal(h.playbacks[0].text, '我根据已有发言和票型判断。');
    h.playbacks[0].finish();
    await running;
    assert.equal(h.read('game.speechHistory.length'), 3);
    assert.equal(h.read('transcript.length'), 1);
    assert.doesNotMatch(h.read('JSON.stringify(transcript)'), /speakerSeat/);
    assert.equal(h.chat.length, 2);
  });
}

test('自动重写中重置对局，迟到的结构化结果无法落库或播放', async (t) => {
  const h = speechPipeline(t, { actors: [0], ignoreAbort: true });
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('错误草稿', 2);
  await until(() => h.chat.length === 2);
  h.read('reset()');
  h.chat[1].speech('迟到的修正发言');
  await running;
  assert.equal(h.read('game.speechHistory.length'), 0);
  assert.equal(h.read('transcript.length'), 0);
  assert.equal(h.playbacks.length, 0);
  assert.equal(h.chat.length, 2);
});

test('不同错误共用一次重写预算，再次失败暂停，手动重试可恢复', async (t) => {
  const h = speechPipeline(t, { actors: [0] });
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('错误席位草稿', 2);
  await until(() => h.chat.length === 2);
  h.chat[1].speech('我有10号首夜救我的私有信息。');
  await until(() => h.read('!!apiWaiting'));
  assert.equal(h.chat.length, 2);
  assert.equal(h.read('game.speechHistory.length'), 0);
  assert.equal(h.playbacks.length, 0);
  assert.equal(h.events[1].validation.rule, 'SPEECH_PRIVATE_SOURCE');
  h.read('retryAPI()');
  await until(() => h.chat.length === 3);
  h.chat[2].speech('我依据公开票型判断。');
  await until(() => h.playbacks.length === 1);
  h.playbacks[0].finish();
  await running;
  assert.equal(h.read('game.speechHistory.length'), 1);
});

test('多项明确事实冲突同时收集，诊断仅保留白名单字段', () => {
  const h = validator();
  h.context.inputSpeech =
    '我有10号首夜救我的私有信息。8号指出偏差后，7号又回应了。等听完后续发言，再决定投谁。';
  let diagnostic;
  try {
    h.read('validateSpeechFacts({speech:inputSpeech},inputContext,inputSpeech)');
  } catch (error) {
    diagnostic = error.validation;
  }
  assert.equal(diagnostic.issues.length, 3);
  diagnostic.issues[0].apiKey = 'private-data';
  diagnostic.issues.push({ rule: 'unknown', message: 'private-data' });
  const result = safeEntry({
    event: 'validation_failed',
    code: 'INVALID_AGENT_RESPONSE',
    validation: diagnostic,
  });
  assert.equal(result.validation.issues.length, 3);
  assert.doesNotMatch(JSON.stringify(result), /private-data|首夜救我/);
  const seat = safeEntry({
    event: 'validation_failed',
    code: 'INVALID_AGENT_RESPONSE',
    validation: {
      version: 1,
      rule: 'SPEAKER_SEAT_MISMATCH',
      roomSize: 6,
      expectedSeat: 5,
      actualSeat: 6,
      fieldTypes: { speakerSeat: 'number', apiKey: 'string' },
      reply: 'private-data',
    },
  });
  assert.equal(seat.validation.expectedSeat, 5);
  assert.equal(seat.validation.actualSeat, 6);
  assert.deepEqual(seat.validation.fieldTypes, { speakerSeat: 'number' });
});

function selfVotes(h) {
  h.input.round = 5;
  h.input.selfVoteHistory = [
    { round: 1, stage: 'initial', eligible: true, target: 5 },
    { round: 2, stage: 'initial', eligible: true, target: 4 },
    { round: 2, stage: 'pk', eligible: true, target: 11 },
    { round: 3, stage: 'initial', eligible: true, target: 4 },
    { round: 4, stage: 'initial', eligible: true, target: 10 },
  ];
  h.input.voteHistory = h.input.selfVoteHistory.map(({ round, stage, eligible, target }) => ({
    round,
    stage,
    ballots: [{ seat: h.input.seat, eligible, target }],
    pkCandidates: [],
  }));
}

test('本局错误自述逐轮核对首投、复投、相对日期和不存在的复投', () => {
  const h = validator();
  selfVotes(h);
  for (const text of [
    '第三轮我首投4、复投11，当时担心误出守卫。',
    '昨天首投、复投我都投11，第三天投4。',
    '第二轮我首投11。',
    '第三天我复投四号。',
    '昨天我弃票了。',
    '昨天我没有投票资格。',
  ])
    assert.equal(h.issues(text)[0]?.rule, 'SPEECH_SELF_VOTE', text);
  h.input.round = 4;
  assert.equal(h.issues('昨天首投、复投我都投11，第三天投4。')[0]?.rule, 'SPEECH_SELF_VOTE');
  for (const text of [
    '第二轮我首投4、PK改投11。第三轮我首投4。第四轮我投10。',
    '昨天我投10。前天我首投四号。',
    '第三轮我投4，明天我想投11。',
    '第三轮我没投11。',
    '第三轮他首投4、复投11。',
    '8号第三轮首投4、复投11。',
    '8第三轮首投4、复投11。',
    '8号说我第三轮复投11。',
    '如果第三轮我复投11，就会改写结果。',
    '第三轮我复投11了吗？',
    '“第三轮我复投11。”这句话记错了。',
    '第五轮我准备投11。',
    '昨天复投，1从投我转投11，2从投11转投我。',
    '8、9、10昨天复投了11，现在请重新比较我和4的身份发言，也说清楚昨天为什么继续投11。',
    '昨天我投10号，之前首投、复投都投11号。',
    '再加上我前天PK亲自指出过4突然改变对我的排序，这些疑点一直存在，所以最后投4。',
    '我是预言家，第三夜查验11号是狼人。',
  ]) {
    h.input.round = 5;
    assert.deepEqual(h.issues(text), [], text);
  }
});

test('历史发言中的多轮枚举和他人主语不归入本人单票', () => {
  const h = validator();
  selfVotes(h);
  for (const text of [
    '我三轮投票分别投了9、11、7，票型记录也对得上。',
    '我的四票分别投了9、11、7、1。',
    '今天先听2号回应，再看1、3、6能否把自己昨天投5的依据补清楚。',
    '票型大家记准，二、三、四、八、九、十、十一、十二投我，五、六和我投四，一号单投十二。',
    '他自己也承认，后置位没有增加新依据，最后却改投七号。',
    '把1号记进投6的人里，是我记错了，1号实际投10，这里纠正。',
    '今天我发言时把3号排在1号前面，后来重新想了想，3号质疑我为什么用同样的理由投5却反过来怀疑他。',
  ])
    assert.deepEqual(h.issues(text), [], text);
  assert.equal(h.issues('第三轮我投的是11。')[0]?.rule, 'SPEECH_SELF_VOTE');
  assert.deepEqual(h.issues('第三轮我投的是4。'), []);
});

test('真实PK发言保留拉票意向和跨天票型枚举', () => {
  const h = validator();
  h.input.seat = 8;
  h.input.round = 3;
  h.input.speechTurn.stage = 'pk';
  h.input.selfVoteHistory = [
    { round: 1, stage: 'initial', eligible: true, target: 6 },
    { round: 2, stage: 'initial', eligible: true, target: 9 },
    { round: 3, stage: 'initial', eligible: true, target: 3 },
  ];
  for (const text of [
    '我的疑点和底牌都交了，请大家复投3。',
    '我前两天投6、9的票型和当时公开信息完全一致。',
    '我底牌平民，前两天分别投6、9，今天首投3。',
  ])
    assert.deepEqual(h.issues(text), [], text);
  assert.deepEqual(h.issues('今天我复投3。'), []);
  h.input.selfVoteHistory.push({ round: 3, stage: 'pk', eligible: false, target: null });
  assert.deepEqual(h.issues('我底牌平民，前两天投6、9，今天首投3，复投没有资格。'), []);
  h.input.selfVoteHistory.at(-1).eligible = true;
  assert.equal(h.issues('今天我复投没有资格。')[0]?.rule, 'SPEECH_SELF_VOTE');
});

test('本人票型兼容旧上下文并区分弃票、无资格与未完成投票', () => {
  const h = validator();
  selfVotes(h);
  delete h.input.selfVoteHistory;
  assert.equal(h.issues('第三轮我复投11。')[0]?.rule, 'SPEECH_SELF_VOTE');
  h.input.selfVoteHistory = [
    { round: 2, stage: 'initial', eligible: true, target: null },
    { round: 2, stage: 'pk', eligible: false, target: null },
  ];
  for (const text of ['第二轮我首投弃票。', '第二轮PK我没有投票资格。'])
    assert.deepEqual(h.issues(text), [], text);
  for (const text of ['第二轮我首投4。', '第二轮PK我弃票。'])
    assert.equal(h.issues(text)[0]?.rule, 'SPEECH_SELF_VOTE', text);
  h.input.selfVoteHistory = [];
  h.input.voteHistory = [];
  assert.deepEqual(h.issues('今天我投11。'), []);
});

test('私有通知逐项绑定查验目标和结果，兼容同句介绍、跨夜及混合通知', () => {
  const h = validator();
  h.input.seat = 3;
  h.input.role = '预言家';
  h.input.privateHistory = [
    { round: 1, type: 'seer-action', data: { target: 8, result: '好人' } },
    { round: 2, type: 'seer-action', data: { target: 6, result: '狼人' } },
    { round: 2, type: 'witch-observation', data: { target: 10, victimVisible: true } },
  ];
  for (const text of [
    '系统通知我8号是好人，6号是狼人。',
    '我是3号，系统通知我8号是好人。',
    '系统通知我8号是好人和6号是狼人。',
    '系统通知我第一夜8号是好人，第二夜6号是狼人。',
    '系统通知我第一夜8号是好人和第二夜6号是狼人。',
    '系统通知我8号是好人，刀口是10号。',
    '系统通知我8号是好人，而6号说8号是狼人。',
    '系统通知我8号是好人，我判断6号是好人。',
    '系统通知我8号是好人，而6号说8号是狼人，系统又告诉我6号是狼人。',
  ])
    assert.deepEqual(h.issues(text), [], text);
  for (const text of [
    '系统通知我8号是狼人，6号是好人。',
    '我是3号，系统通知我9号是好人。',
    '系统通知我8号是好人，6号是好人。',
    '系统通知我第一夜6号是狼人。',
    '系统通知我8号是好人，刀口是9号。',
    '系统通知我8号是好人，而6号说8号是狼人，系统又告诉我6号是好人。',
  ])
    assert.equal(h.issues(text)[0]?.rule, 'SPEECH_PRIVATE_SOURCE', text);
});

test('本人回应顺序跨普通发言、PK及遗言核对，主观动机与未来回应保留', () => {
  const h = validator();
  h.input.seat = 7;
  h.input.speechTurn.isLastSpeaker = false;
  h.input.speeches = [
    ...[7, 8, 9, 10, 11, 12, 1, 2, 3, 4].map((seat, i) => ({
      seat,
      round: 2,
      pk: false,
      sequence: i + 1,
      text: seat === 4 ? '我是守卫' : '公开发言',
    })),
    { seat: 4, round: 2, pk: true, sequence: 11, text: 'PK发言' },
    { seat: 11, round: 2, pk: true, sequence: 12, text: 'PK发言' },
  ];
  for (const text of [
    '昨天4号跳守卫后，我又回应了他。',
    '昨天4号跳守卫后，我还有发言机会，选择了隐藏身份。',
  ])
    assert.equal(h.issues(text)[0]?.rule, 'SPEECH_OPPORTUNITY', text);
  for (const text of [
    '没有立刻拍身份，是想留住守卫，也想继续听他怎么解释。',
    '昨天4号跳守卫后，我没有发言机会。',
    '昨天4号跳守卫后，我当时没有发言机会。',
    '昨天4号跳守卫后，我想回应他。',
    '如果昨天4号跳守卫后，我还有发言机会，就会回应。',
    '昨天4号跳守卫后，我还有发言机会吗？',
    '明天4号跳守卫后，我再回应。',
  ])
    assert.deepEqual(h.issues(text), [], text);
  h.input.speeches.push({ seat: 7, round: 2, pk: true, sequence: 13, text: '实际PK回应' });
  assert.deepEqual(h.issues('昨天4号跳守卫后，我又回应了他。'), []);
  assert.deepEqual(h.issues('昨天4号跳守卫后，我还有发言机会。'), []);
  h.input.speeches[12] = { seat: 7, round: 2, lastWords: true, sequence: 13, text: '遗言回应' };
  assert.deepEqual(h.issues('昨天4号跳守卫后，我又回应了他。'), []);
});

test('新诊断规则保留可复核轮次和席位并过滤原始内容', () => {
  for (const rule of ['SPEECH_SELF_VOTE', 'SPEECH_OPPORTUNITY', 'SPEECH_PUBLIC_DEATH']) {
    const result = safeEntry({
      event: 'validation_failed',
      code: 'INVALID_AGENT_RESPONSE',
      validation: {
        version: 1,
        rule,
        roomSize: 12,
        issues: [{ rule, round: 3, stage: 'pk', relatedSeats: [4, 7], speech: 'private-data' }],
      },
    });
    assert.equal(result.validation?.rule, rule);
    assert.equal(result.validation.issues[0].round, 3);
    assert.doesNotMatch(JSON.stringify(result), /private-data/);
  }
});

for (const count of [6, 12]) {
  test(`${count}人发言机会含普通、PK和遗言并明确区分PK发言与投票资格`, () => {
    const { context } = setup(new Map(), false);
    const read = (code) => vm.runInContext(code, context);
    read(`reset(${count});game.start();game.round=3;game.phase='discussion';game.speechOrder=[0,1];
      game.speechHistory=[
        {id:0,round:2,pk:false,text:'前置位'},
        {id:3,round:2,pk:false,text:'最后跳守'},
        {id:0,round:2,pk:true,text:'PK回应'},
        {id:0,round:2,lastWords:true,text:'遗言回应'}
      ];
      game.voteHistory=[
        {round:2,stage:'initial',ballots:[],pkCandidates:[1,4]},
        {round:2,stage:'pk',ballots:[{seat:1,eligible:false,target:null}],pkCandidates:[1,4]}
      ];globalThis.built=buildAgentContext(0,'speech');`);
    const built = JSON.parse(read('JSON.stringify(built)'));
    assert.deepEqual(built.speechOpportunities, [
      {
        round: 2,
        completedTurns: [
          { sequence: 1, stage: 'discussion' },
          { sequence: 3, stage: 'pk' },
          { sequence: 4, stage: 'lastWords' },
        ],
        currentTurn: null,
        pkCandidates: [1, 4],
        pkVoteEligible: false,
      },
      {
        round: 3,
        completedTurns: [],
        currentTurn: { stage: 'discussion', afterSequence: 4 },
        pkCandidates: [],
        pkVoteEligible: null,
      },
    ]);
    assert.match(
      read(`agentMessages(0,profiles[0],'speech',built)[0].content`),
      /context.speechOpportunities/,
    );
    read(
      'built.speechOpportunities[0].completedTurns[0].sequence=99;built.speechOpportunities[0].pkCandidates.push(6)',
    );
    assert.equal(read('game.context(0).speeches[0].sequence'), 1);
    assert.equal(read('game.voteHistory[0].pkCandidates.length'), 2);
  });
}

test('正确的多项通知在正常入口只请求一次并传播给下一席', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [0, 1] });
  h.read(`game.privateHistory[0]=[
    {round:1,type:'seer-action',data:{target:8,result:'好人'}},
    {round:2,type:'seer-action',data:{target:6,result:'狼人'}}
  ];`);
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('我是1号，系统通知我8号是好人，6号是狼人。');
  await until(() => h.chat.length === 2 && h.playbacks.length === 1);
  const next = JSON.parse(h.chat[1].body.messages[1].content).context;
  assert.equal(next.speeches.at(-1).text, '我是1号，系统通知我8号是好人，6号是狼人。');
  assert.equal(next.speechOpportunities[0].currentTurn.afterSequence, 1);
  assert.equal(h.events.filter((entry) => entry.event !== 'action_validated').length, 0);
  h.chat[1].speech('我会结合公开信息判断。');
  h.playbacks[0].finish();
  await until(() => h.playbacks.length === 2);
  h.playbacks[1].finish();
  await running;
  assert.equal(h.chat.length, 2);
});

test('新增事实错误共用一次重写预算，再次失败后暂停，重试采用修正正文', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [0] });
  h.read(`game.round=2;game.voteHistory=[{round:1,stage:'initial',ballots:[{seat:1,eligible:true,target:4}],pkCandidates:[]}];
    game.speechHistory=[{id:7,round:1,pk:false,text:'指出问题'}];`);
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('昨天我投11。');
  await until(() => h.chat.length === 2);
  assert.equal(h.events[0].validation.rule, 'SPEECH_SELF_VOTE');
  h.chat[1].speech('昨天8号指出问题后，我又回应了他。');
  await until(() => h.read('!!apiWaiting'));
  assert.equal(h.events[1].validation.rule, 'SPEECH_OPPORTUNITY');
  assert.equal(h.read('game.speechHistory.length'), 1);
  assert.equal(h.playbacks.length, 0);
  h.read('retryAPI()');
  await until(() => h.chat.length === 3);
  h.chat[2].speech('昨天我投4号，当时没有后续发言机会。');
  await until(() => h.playbacks.length === 1);
  h.playbacks[0].finish();
  await running;
  assert.equal(h.read('game.speechHistory.length'), 2);
  assert.equal(h.read('transcript.length'), 1);
});

function localSpeech(reply, speech, declarations = []) {
  const facts = require('./speech-facts.js');
  const context = JSON.parse(
    reply.body.messages.findLast((message) => message.role === 'user').content,
  ).context;
  const action = { speakerSeat: context.seat, speech, claims: declarations };
  const speechAudit = facts.localAudit(action, context);
  reply.reply({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify(action) } }],
      speechAudit,
    }),
  });
  return { action, speechAudit, context };
}
function followingClaim(text, context) {
  return {
    text,
    kind: 'remaining_turns',
    source: 'official',
    certainty: 'certain',
    round: context.round,
    stage: context.speechTurn.stage,
    subjectSeat: context.seat,
    targetSeat: null,
    value: 'has_following',
    affirmed: true,
    evidenceRefs: ['current-turn'],
  };
}

test('真实发言入口独立核验漏报事实，定点修订后再核验并采用', async (t) => {
  const h = speechPipeline(t, { actors: [0] });
  const running = h.start();
  await until(() => h.chat.length === 1);
  assert.equal(h.chat[0].body.action.speechProtocolVersion, 3);
  const context = JSON.parse(
    h.chat[0].body.messages.findLast((message) => message.role === 'user').content,
  ).context;
  assert.equal(context.factCatalog.version, 3);
  const bad = '我怀疑2号，我等其他人发言以后再决定投谁。';
  localSpeech(h.chat[0], bad);
  await until(() => h.chat.length === 2);
  assert.equal(h.playbacks.length, 0);
  assert.equal(h.events[0].validation.issues[0].rule, 'SPEECH_REMAINING_TURNS');
  assert.equal(h.events[0].speechAudit.speech, bad);
  const correction = h.chat[1].body.messages[0].content;
  assert.match(correction, /保留其余推理、身份策略、怀疑对象及当前投票意向/);
  assert.match(correction, /我怀疑2号/);
  assert.match(correction, /current-turn/);
  const good = '我怀疑2号，结合现有信息我投2号。';
  localSpeech(h.chat[1], good);
  await until(() => h.playbacks.length === 1);
  assert.equal(h.playbacks[0].text, good);
  h.playbacks[0].finish();
  await running;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(h.events.some((entry) => entry.code === 'ACTION_VALIDATED'));
  const accepted = h.events.find((entry) => entry.code === 'ACTION_VALIDATED');
  assert.equal(accepted.speechAudit.speech, good);
  assert.deepEqual(accepted.speechAudit.issues, []);
});

test('结构化发言没有复核报告仍可本地校验并直接采用', async (t) => {
  const h = speechPipeline(t, { actors: [0] });
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].reply({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({ speakerSeat: 1, speech: '我怀疑2号。', claims: [] }),
          },
        },
      ],
    }),
  });
  await until(() => h.playbacks.length === 1);
  assert.equal(h.chat.length, 1);
  assert.equal(h.read('apiWaiting'), null);
  h.playbacks[0].finish();
  await running;
  await new Promise((resolve) => setTimeout(resolve, 40));
  const accepted = h.events.find((entry) => entry.code === 'ACTION_VALIDATED');
  assert.equal(accepted.speechAudit.method, 'local-rules');
});

test('客户端重算核验结果，服务返回错误的空问题列表也不能放行矛盾', () => {
  const facts = require('./speech-facts.js');
  const h = validator();
  const action = { speakerSeat: 6, speech: '我等其他人发言以后再决定投谁。', claims: [] };
  const report = facts.audit(action, h.input, {
    claims: [followingClaim(action.speech, h.input)],
    uncertainties: [],
  });
  report.issues = [];
  h.context.structuredAction = action;
  h.context.structuredReport = report;
  assert.throws(
    () =>
      h.read(
        'validateSpeechFacts(structuredAction,inputContext,structuredAction.speech,structuredReport)',
      ),
    (error) => error.validation.issues[0].rule === 'SPEECH_REMAINING_TURNS',
  );
  h.context.structuredReport = { ...report, speech: '另一份正文' };
  assert.throws(
    () =>
      h.read(
        'validateSpeechFacts(structuredAction,inputContext,structuredAction.speech,structuredReport)',
      ),
    (error) => error.validation.issues[0].rule === 'SPEECH_REMAINING_TURNS',
  );
});

test('新增公开票型核对在客户端本地修订并记录依据', () => {
  const h = validator();
  h.input.voteHistory = [
    { round: 2, stage: 'initial', ballots: [{ seat: 4, target: 3, eligible: true }] },
  ];
  h.context.structuredAction = {
    speakerSeat: 6,
    speech: '4号第二轮实际投了12号。我继续观察。',
    claims: [],
  };
  const report = h.read(
    'validateSpeechFacts(structuredAction,inputContext,structuredAction.speech)',
  );
  assert.equal(h.context.structuredAction.speech, '4号第二轮实际投了3号。我继续观察。');
  assert.equal(report.originalSpeech, '4号第二轮实际投了12号。我继续观察。');
  assert.equal(report.repairs[0].evidenceRefs[0], 'vote-2-initial-4');
});

test('公开票型本地修订经正常发言入口播放且仅请求一次', async (t) => {
  const h = speechPipeline(t, { actors: [0] });
  h.read(
    'game.round=3;game.voteHistory=[{round:2,stage:"initial",ballots:[{seat:4,target:3,eligible:true}],result:"exile",eliminated:12,pkCandidates:[]}]',
  );
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('4号第二轮实际投了12号。我继续观察。');
  await until(() => h.playbacks.length === 1);
  assert.equal(h.playbacks[0].text, '4号第二轮实际投了3号。我继续观察。');
  assert.equal(h.chat.length, 1);
  h.playbacks[0].finish();
  await running;
  await new Promise((resolve) => setTimeout(resolve, 40));
  const accepted = h.events.find((entry) => entry.code === 'ACTION_VALIDATED');
  assert.equal(accepted.speechAudit.repairs[0].evidenceRefs[0], 'vote-2-initial-4');
});

test('公开出局轮次经正常发言入口本地修订、记录证据并仅发送一次请求', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [0] });
  h.read('game.round=3;game.event("天亮了。7 号玩家昨夜出局。")');
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('第二夜7号出局，也不能只因我守过他就断定狼刀是他。');
  await until(() => h.playbacks.length === 1);
  assert.equal(h.playbacks[0].text, '第3夜7号出局，也不能只因我守过他就断定狼刀是他。');
  assert.equal(h.chat.length, 1);
  h.playbacks[0].finish();
  await running;
  await new Promise((resolve) => setTimeout(resolve, 40));
  const accepted = h.events.find((entry) => entry.code === 'ACTION_VALIDATED');
  assert.equal(
    accepted.speechAudit.originalSpeech,
    '第二夜7号出局，也不能只因我守过他就断定狼刀是他。',
  );
  assert.equal(accepted.speechAudit.repairs[0].code, 'PUBLIC_DEATH_CORRECTED');
  assert.match(accepted.speechAudit.repairs[0].evidenceRefs[0], /^public-death-/);
  assert.equal(h.read('game.speechHistory.at(-1).text'), h.playbacks[0].text);
});

test('出局方式冲突经正常入口重写一次后采纳，原稿不进入公开历史', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [0] });
  h.read('game.round=2;game.event("12 号玩家被投票放逐。")');
  const running = h.start();
  await until(() => h.chat.length === 1);
  h.chat[0].speech('第二夜12号出局。');
  await until(() => h.chat.length === 2);
  assert.equal(h.playbacks.length, 0);
  assert.equal(h.read('game.speechHistory.length'), 0);
  assert.equal(h.events[0].validation.rule, 'SPEECH_PUBLIC_DEATH');
  assert.match(h.chat[1].body.messages[0].content, /出局陈述与正式公开记录矛盾/);
  h.chat[1].speech('第二轮12号被投票放逐。');
  await until(() => h.playbacks.length === 1);
  assert.equal(h.playbacks[0].text, '第二轮12号被投票放逐。');
  h.playbacks[0].finish();
  await running;
});

test('狼人2号的实际消息只包含本人私有历史、允许的队友选刀及已发生的公开发言', () => {
  const h = validator();
  h.read(`
    game.players.forEach((player,index)=>{
      player.role=['平民','狼人','狼人','猎人','平民','平民','预言家','狼人','狼人','女巫','守卫','平民'][index];
    });
    game.round=4;game.phase='discussion';game.speechOrder=[0,1,2,3,8];
    game.players[7].alive=false;
    game.speeches=[{id:0,pk:false}];
    game.speechHistory=[
      {id:2,round:3,pk:false,text:'第三轮解释12号遗言'},
      {id:0,round:4,pk:false,text:'第四轮1号发言'}
    ];
    game.knowledge={6:{0:'好人'}};
    game.guardHistory=[{round:3,target:11}];
    game.potionHistory=[{round:1,type:'save',target:6}];
    game.wolfAttackHistory=[{round:3,target:6}];
    game.rememberPrivate(1,'wolf-result',{target:7},'settled');
    game.rememberPrivate(6,'seer-action',{target:1,result:'好人'});
    game.rememberPrivate(9,'witch-action',{save:true,poison:null});
    game.rememberPrivate(10,'guard-action',{target:11});
    game.event('系统私有事件',true);
    game.event('天亮了。11 号玩家昨夜出局。');
    globalThis.messages=agentMessages(1,profiles[1],'speech',buildAgentContext(1,'speech'));
  `);
  const messages = JSON.parse(h.read('JSON.stringify(messages)'));
  assert.deepEqual(
    messages.map((message) => message.role),
    ['system', 'user'],
  );
  const { context } = JSON.parse(messages[1].content);
  assert.equal(context.role, '狼人');
  assert.deepEqual(context.wolfTeammates, [3, 8, 9]);
  assert.deepEqual(
    context.speeches.filter((speech) => speech.round === 4).map((speech) => speech.seat),
    [1],
  );
  assert.deepEqual(
    context.privateHistory.map((entry) => entry.type),
    ['wolf-result'],
  );
  assert.deepEqual(context.checks, {});
  for (const key of [
    'guardHistory',
    'lastGuard',
    'potionHistory',
    'potions',
    'tonightVictim',
    'firstRoundChoices',
  ])
    assert.equal(Object.hasOwn(context, key), false, key);
  assert.equal(
    context.players.some((player) => Object.hasOwn(player, 'role')),
    false,
  );
  assert.equal(
    context.publicEvents.some((event) => event.text === '系统私有事件'),
    false,
  );
  const privateFacts = context.factCatalog.entries.filter((entry) => entry.kind === 'private');
  assert.deepEqual(
    privateFacts.map((entry) => [entry.subjectSeat, entry.data.type]),
    [[2, 'wolf-result']],
  );
  assert.deepEqual(
    context.factCatalog.entries
      .filter((entry) => entry.kind === 'public_death')
      .map((entry) => entry.data),
    [{ timing: 'night' }],
  );
  const firstRoundChoices = { 1: { target: 6 }, 2: { target: 10 }, 8: { target: 6 } };
  h.context.choices = firstRoundChoices;
  const night = JSON.parse(
    h.read('JSON.stringify(buildAgentContext(1,"night",{firstRoundChoices:choices}))'),
  );
  assert.deepEqual(night.firstRoundChoices, [
    { seat: 2, target: 7 },
    { seat: 3, target: 11 },
    { seat: 9, target: 7 },
  ]);
  assert.deepEqual(night.privateHistory, context.privateHistory);
});

test('已完局两类遗漏通过正式校验入口拦截并附带可修订证据', () => {
  const h = validator();
  Object.assign(h.input, {
    seat: 3,
    round: 2,
    speeches: [
      { seat: 6, round: 2, sequence: 15, text: '我怀疑2号。' },
      { seat: 1, round: 2, sequence: 21, text: '11号是好人。' },
    ],
  });
  for (const speech of [
    '11号已经是1号报出的好人，6号仍然把主要压力放在2号。',
    '1号报完11号金水之后，6号又把主要压力放在2号。',
    '6号听到1号报11号金水以后，仍然把主要压力放在2号。',
  ]) {
    h.context.inputAction = { speakerSeat: 3, speech, claims: [] };
    assert.throws(
      () => h.read('validateSpeechFacts(inputAction,inputContext,JSON.stringify(inputAction))'),
      (error) =>
        error.validation.rule === 'SPEECH_CHRONOLOGY' &&
        error.validation.issues[0].evidenceRefs.includes('speech-21'),
    );
  }
  Object.assign(h.input, {
    seat: 2,
    role: '女巫',
    round: 3,
    privateHistory: [
      { round: 1, type: 'witch-observation', data: { victimVisible: true, target: 4 } },
    ],
  });
  h.context.inputAction = { speakerSeat: 2, speech: '第一夜系统显示5号是狼刀目标。', claims: [] };
  assert.throws(
    () => h.read('validateSpeechFacts(inputAction,inputContext,JSON.stringify(inputAction))'),
    (error) => error.validation.rule === 'SPEECH_PRIVATE_SOURCE',
  );
  h.context.inputAction.speech = '第一夜系统显示4号是狼刀目标。';
  assert.equal(
    h.read(
      'validateSpeechFacts(inputAction,inputContext,JSON.stringify(inputAction)).issues.length',
    ),
    0,
  );
});

test('实际发言校验保留首轮次轮的正确多轮票型并拦截对应错误', () => {
  const h = validator();
  h.input.selfVoteHistory = [
    { round: 1, stage: 'initial', eligible: true, target: 10 },
    { round: 2, stage: 'initial', eligible: true, target: 12 },
    { round: 3, stage: 'initial', eligible: true, target: 4 },
  ];
  assert.deepEqual(h.issues('首轮我投10号，次轮投12号，第三轮投4号。'), []);
  assert.equal(h.issues('首轮我投9号，次轮投12号，第三轮投4号。')[0]?.rule, 'SPEECH_SELF_VOTE');
  assert.equal(h.issues('首轮我投10号，次轮投11号，第三轮投4号。')[0]?.rule, 'SPEECH_SELF_VOTE');
});
