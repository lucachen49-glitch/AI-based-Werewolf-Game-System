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
    wrongSeat(text) {
      context.inputSpeech = text;
      return read('hasWrongSpeechSeat(inputSpeech,inputContext)');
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

test('正文明确自报支持中文数字、全角数字、昵称和自然开场，同时保留引用与称呼他人', () => {
  const h = validator();
  for (const text of [
    '我是5号。',
    '我才是五号。',
    '这里是５号阿洛。',
    '5号阿洛，我来讲一下本人的票。',
    '五号，我先回应刚才的质疑。',
    '我想先说票型。我是5号。',
    '我先回应质疑，我是五号阿洛。',
    '我是6号。这里是5号。',
  ]) {
    assert.equal(h.wrongSeat(text), true, text);
  }
  for (const text of [
    '我想先回应这张票。',
    '我是六号星野。',
    '6号星野，我来讲一下本人的票。',
    '5号刚才说“我是5号”，我想核对他的票。',
    '5号，我想问你昨天的票。',
    '5号，我先回应你的质疑。',
    '如果我是5号，我会先解释。',
    '10号怀疑我是5号。',
    '这里是5号刚才说过的线索。',
    '“我是5号。”这是他的原话。',
  ]) {
    assert.equal(h.wrongSeat(text), false, text);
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
]) {
  test(`${rule}在实际发言入口重写一次，仅采纳修正正文`, async (t) => {
    const h = speechPipeline(t, { size: 12, actors: [0] });
    h.read(`game.privateHistory[0]=[];game.speechHistory=[
      {id:6,round:1,pk:false,text:'7号原发言'},
      {id:7,round:1,pk:false,text:'8号指出问题'}]`);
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
