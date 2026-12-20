'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Facts = require('./speech-facts.js');
const Zodiac = require('./zodiac.js');
const { Game } = require('./engine.js');
const { safeEntry } = require('./agent-log.cjs');
const AgentRequest = require('./agent-request.js');
const { createStreamModeCache, createServer } = require('./server.cjs');
const { setup, vm, votingHarness, until } = require('./test-support/app-harness.cjs');

function context(extra = {}) {
  return {
    seat: 9,
    round: 4,
    role: '平民',
    privateHistory: [],
    speeches: [],
    publicEvents: [],
    players: Array.from({ length: 12 }, (_, i) => ({ seat: i + 1 })),
    voteHistory: [
      {
        round: 4,
        stage: 'initial',
        eliminated: 10,
        decisionPublicOrder: 20,
        ballots: [
          { seat: 9, target: 11, eligible: true },
          { seat: 11, target: 7, eligible: true },
        ],
      },
    ],
    ...extra,
  };
}
const audit = (speech, c = context(), claims = []) =>
  Facts.localAudit({ speakerSeat: c.seat, speech, claims }, c);
const rules = (speech, c) => audit(speech, c).issues.map((i) => i.rule);

test('并列座位主语不会继承前文的我，明确本人错票仍拦截', () => {
  const c = context({
    seat: 11,
    round: 2,
    voteHistory: [
      { round: 1, stage: 'initial', ballots: [{ seat: 11, target: 8, eligible: true }] },
    ],
  });
  for (const seats of ['5、6、12', '5和6和12', '5号与6号及12号'])
    assert.deepEqual(rules('我先把三票放桌上，' + seats + '首轮都投了3号。我首轮投了8号。', c), []);
  assert.ok(rules('首轮我投了3号。', c).includes('SPEECH_SELF_VOTE'));
  for (const seats of ['5、11、12', '我和5号'])
    assert.ok(rules(seats + '首轮都投了3号。', c).includes('SPEECH_SELF_VOTE'));
  assert.deepEqual(rules('5号说“首轮我投了3号”。如果我投3号会怎样？', c), []);
});

test('多轮省略轮次仅警告，显式轮次与复投独立核对', () => {
  const c = context({
    voteHistory: [
      { round: 3, stage: 'initial', ballots: [{ seat: 9, target: 4, eligible: true }] },
      { round: 4, stage: 'initial', ballots: [{ seat: 9, target: 11, eligible: true }] },
    ],
  });
  const ambiguous = audit('我首投了7号。', c);
  assert.equal(ambiguous.issues.length, 0);
  assert.ok(ambiguous.warnings.some((w) => w.code === 'VOTE_ROUND_AMBIGUOUS'));
  assert.ok(rules('昨天我首投了7号。', c).includes('SPEECH_SELF_VOTE'));
  const pending = audit('今天PK我投12号。', {
    ...c,
    currentVote: { stage: 'pk', eligible: false },
  });
  assert.deepEqual(pending.issues, []);
  assert.ok(pending.warnings.some((w) => w.code === 'VOTE_STAGE_UNRECORDED'));
  assert.ok(!pending.issues.some((i) => i.evidenceRefs?.includes('vote-4-initial-9')));
});

test('资格使用引擎规则，无资格仍可建议放逐，所有人PK时允许投票', () => {
  const c = context({ currentVote: { stage: 'pk', eligible: false } });
  assert.deepEqual(rules('PK我支持放逐12号。', c), []);
  assert.ok(rules('我现在有复投资格。', c).includes('SPEECH_VOTE_ELIGIBILITY'));
  assert.deepEqual(
    rules('我现在有复投资格。', { ...c, currentVote: { stage: 'pk', eligible: true } }),
    [],
  );
  const game = new Game(6);
  game.start();
  game.phase = 'voting';
  game.pk = game.alive().map((p) => p.id);
  assert.ok(game.alive().every((p) => game.canVote(p.id)));
});

test('明确把同次票型公布作为首投原因会触发时序修订', () => {
  assert.ok(rules('11说最疑10却投7，我因此首投11。').includes('SPEECH_CHRONOLOGY'));
  for (const text of [
    '现在回看11却投7，我因此首投11。',
    '11说最疑10却投7，现在我重新评估他。',
    '如果11却投7，我因此首投11。',
  ])
    assert.ok(!rules(text).includes('SPEECH_CHRONOLOGY'));
});

test('第7局反向叙述的遗言原因可定位，重评和不唯一来源保留不确定', () => {
  const c = context({
    round: 5,
    speeches: [
      { sequence: 39, seat: 10, round: 4, text: '我今天倾向4号。', publicOrder: 18 },
      {
        sequence: 43,
        seat: 10,
        round: 4,
        lastWords: true,
        text: '我是女巫，这轮我改投1号。',
        publicOrder: 22,
      },
    ],
  });
  const text =
    '第4轮我确实投了10号，和口头排序有落差，但当时判断他女巫自述可疑、又改投1号，优先验证这条线。';
  assert.ok(rules(text, c).includes('SPEECH_CHRONOLOGY'));
  assert.ok(
    !rules('第4轮我投了10号。今天听完10号遗言，我重新评价他女巫自述和改投1号。', c).includes(
      'SPEECH_CHRONOLOGY',
    ),
  );
  const prior = {
    sequence: 38,
    seat: 10,
    round: 4,
    text: '我是女巫，这轮我改投1号。',
    publicOrder: 16,
  };
  assert.ok(!rules(text, { ...c, speeches: [prior, ...c.speeches] }).includes('SPEECH_CHRONOLOGY'));
  assert.ok(!rules('我此前已知10号是女巫，现在听遗言继续施压。', c).includes('SPEECH_CHRONOLOGY'));
});

test('冻结的投票可见位置优先于结算位置，首夜遗言不会误判成白天投票之后', () => {
  const c = context({
    speeches: [{ sequence: 1, seat: 10, round: 4, text: '我是猎人。', publicOrder: 19 }],
    privateHistory: [
      { type: 'vote-decision', round: 4, stage: 'initial', data: { visiblePublicOrder: 18 } },
    ],
  });
  assert.ok(rules('10号发言，我因此首投11。', c).includes('SPEECH_CHRONOLOGY'));
  c.speeches[0].publicOrder = 17;
  c.speeches[0].lastWords = true;
  assert.ok(!rules('10号遗言，我因此首投11。', c).includes('SPEECH_CHRONOLOGY'));
});

test('技能公开结果与投票冻结位置统一比较，旧记录无顺序时只警告', () => {
  const c = context({
    publicEvents: [{ round: 4, kind: 'hunter-result', shooter: 11, target: 7, publicOrder: 25 }],
  });
  const text = '猎人11号开枪带走7号，我因此首投11。';
  assert.ok(rules(text, c).includes('SPEECH_CHRONOLOGY'));
  c.publicEvents[0].publicOrder = 15;
  assert.ok(!rules(text, c).includes('SPEECH_CHRONOLOGY'));
  delete c.publicEvents[0].publicOrder;
  assert.equal(audit(text, c).issues.length, 0);
  assert.ok(audit(text, c).warnings.some((w) => w.code === 'VOTE_CAUSE_UNCERTAIN'));
});

test('女巫毒药申报v3分别核对本人行动，旧错误申报仅诊断且正文独立核验', () => {
  const c = context({
    role: '女巫',
    privateHistory: [{ round: 3, type: 'witch-action', data: { save: false, poison: 6 } }],
  });
  const claim = {
    text: '昨天我毒了6号',
    kind: 'notification',
    source: 'private_notice',
    certainty: 'certain',
    round: 3,
    stage: 'night',
    subjectSeat: 9,
    targetSeat: 6,
    value: 'poisoned',
    affirmed: true,
    evidenceRefs: [],
  };
  const good = audit(claim.text, c, [claim]);
  assert.deepEqual(good.issues, []);
  assert.ok(good.checks.some((check) => check.status === 'supported'));
  const bad = audit('昨天我毒了6号', c, [{ ...claim, value: 'witch_victim' }]);
  assert.deepEqual(bad.issues, []);
  assert.ok(bad.warnings.some((w) => w.code === 'DECLARATION_CONTRADICTION'));
  const invalid = audit(
    '昨天我投了7号。',
    {
      ...c,
      voteHistory: [
        { round: 3, stage: 'initial', ballots: [{ seat: 9, target: 4, eligible: true }] },
      ],
    },
    [{ ...claim, text: '概括改写' }],
  );
  assert.ok(invalid.issues.some((i) => i.rule === 'SPEECH_SELF_VOTE'));
  assert.match(
    invalid.warnings.find((w) => w.code === 'DECLARATION_INVALID').reason,
    /原文定位无效/,
  );
});

test('风格诊断保留长度和修订关联，摘要验证失败不影响合法目标', () => {
  const entry = safeEntry({
    event: 'validation_failed',
    code: 'INVALID_AGENT_RESPONSE',
    validation: { version: 1, rule: 'SPEECH_STYLE', actualLength: 186, maxLength: 170 },
    previousRequestId: 'prior-1',
    retryKind: 'style',
  });
  assert.equal(entry.validation.actualLength, 186);
  assert.equal(entry.validation.maxLength, 170);
  assert.equal(entry.previousRequestId, 'prior-1');
  assert.equal(entry.retryKind, 'style');
  const c = context(),
    summary = {
      text: '听完解释后重新比较',
      change: 'reevaluation',
      evidenceRefs: ['vote-4-initial-11'],
    };
  assert.deepEqual(Facts.voteDecisionSummary({ decisionSummary: summary }, c).summary, summary);
  for (const invalid of [
    null,
    { ...summary, evidenceRefs: ['future'] },
    { ...summary, text: '字'.repeat(161) },
  ])
    assert.equal(
      Facts.voteDecisionSummary({ decisionSummary: invalid }, c).warning,
      'VOTE_SUMMARY_INVALID',
    );
});

test('公开顺序只累计公开事件，决定摘要仅本人上下文可见', () => {
  const g = new Game(6);
  g.start();
  const start = g.publicOrder;
  g.event('秘密', true);
  g.rememberPrivate(0, 'vote-decision', { text: '仅本人摘要' });
  assert.equal(g.publicOrder, start);
  g.phase = 'discussion';
  g.recordSpeech(0, '公开发言');
  assert.equal(g.publicOrder, start + 1);
  assert.match(JSON.stringify(g.context(0)), /仅本人摘要/);
  assert.doesNotMatch(JSON.stringify(g.context(1)), /仅本人摘要|秘密/);
});

test('回应索引仅对唯一问题与明确认可标记已回应，完整发言保留', () => {
  const c = context({
    seat: 1,
    speeches: [
      { seat: 1, sequence: 1, text: '2号，请解释投票？' },
      { seat: 2, sequence: 2, text: '1号，因为我重新评价了3号。' },
      { seat: 1, sequence: 3, text: '2号的解释我接受。' },
    ],
  });
  assert.equal(Zodiac.focus(c).exchanges[0].status, 'accepted_by_self');
  c.speeches[2].text = '2号的解释我接受不了。';
  assert.equal(Zodiac.focus(c).exchanges[0].status, 'unconfirmed');
  c.speeches.splice(1, 0, { seat: 1, sequence: 1.5, text: '2号，为什么怀疑4号？' });
  assert.ok(Zodiac.focus(c).exchanges.every((e) => e.status === 'unconfirmed'));
  assert.equal(c.speeches.length, 4);
});

test('旧版投票协议与v1新版摘要兼容，发言v1v2v3都保留claims', () => {
  for (const version of [undefined, 1, 2, 3]) {
    const body = AgentRequest.responsesBody({
      model: 'mock',
      messages: [],
      actionTask: 'speech',
      speechProtocolVersion: version,
    });
    assert.equal(body.text.format.schema.required.includes('claims'), version !== undefined);
  }
  for (const version of [undefined, 1]) {
    const schema = AgentRequest.responsesBody({
      model: 'mock',
      messages: [],
      actionTask: 'vote',
      voteProtocolVersion: version,
    }).text.format.schema;
    assert.equal(schema.required.includes('decisionSummary'), version === 1);
    assert.ok(schema.required.includes('target'));
  }
});

test('决定摘要只进入本人后续上下文与诊断，旧目标和无效摘要均正常入账', async (t) => {
  const h = votingHarness(t);
  const running = h.start();
  await until(() => h.groups.length === 1);
  const group = h.groups[0];
  for (const request of group.requests) {
    const seat = request.action.seat;
    const decisionSummary =
      seat === 1
        ? { text: '专属决定说明甲', change: 'strategy', evidenceRefs: [] }
        : seat === 2
          ? { text: '无效决定说明乙', change: 'unknown', evidenceRefs: ['future'] }
          : undefined;
    group.emit({
      type: 'result',
      seat,
      requestId: request.requestId,
      result: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                target: null,
                ...(decisionSummary ? { decisionSummary } : {}),
              }),
            },
          },
        ],
      },
    });
  }
  await running;
  assert.match(h.read('JSON.stringify(buildAgentContext(0,"speech"))'), /专属决定说明甲/);
  assert.doesNotMatch(
    h.read('JSON.stringify(buildAgentContext(1,"speech"))'),
    /专属决定说明甲|无效决定说明乙/,
  );
  for (const perspective of ['public', 'god']) {
    assert.doesNotMatch(
      h.read('JSON.stringify(spectatorExport("' + perspective + '"))'),
      /专属决定说明甲|无效决定说明乙/,
    );
  }
  assert.doesNotMatch(h.read('JSON.stringify(observerEvents)'), /专属决定说明甲|无效决定说明乙/);
  assert.ok(h.events.some((e) => e.decisionSummary?.text === '专属决定说明甲'));
  assert.ok(h.events.some((e) => e.decisionWarning === 'VOTE_SUMMARY_INVALID'));
  assert.equal(h.read('game.voteHistory[0].ballots.length'), 6);
});

test('流式缓存10分钟失效，最多128项并隔离接口模型与凭据', () => {
  let now = 0;
  const cache = createStreamModeCache({ now: () => now });
  cache.set('a', 'm', 'secret');
  assert.equal(cache.get('a', 'm', 'secret'), true);
  for (const args of [
    ['b', 'm', 'secret'],
    ['a', 'other', 'secret'],
    ['a', 'm', 'other'],
  ])
    assert.equal(cache.get(...args), false);
  now = 599999;
  assert.equal(cache.get('a', 'm', 'secret'), true);
  now++;
  assert.equal(cache.get('a', 'm', 'secret'), false);
  for (let i = 0; i < 129; i++) cache.set('a', 'm' + i, 'secret');
  assert.equal(cache.size, 128);
  assert.equal(cache.get('a', 'm0', 'secret'), false);
  cache.remove('a', 'm128', 'secret');
  assert.equal(cache.size, 127);
});

test('等待上限支持0及显式配置，非法值启动时报错', () => {
  const old = process.env.NIGHTFALL_GAME_REQUEST_TIMEOUT_MS;
  try {
    for (const value of ['-1', 'NaN', '', '1.5', '2147483001']) {
      process.env.NIGHTFALL_GAME_REQUEST_TIMEOUT_MS = value;
      assert.throws(() => createServer({ recoverVideoJobs: false }), TypeError);
    }
    for (const value of [0, 50, 180000])
      assert.doesNotThrow(() =>
        createServer({ recoverVideoJobs: false, gameRequestTimeoutMs: value }),
      );
  } finally {
    if (old === undefined) delete process.env.NIGHTFALL_GAME_REQUEST_TIMEOUT_MS;
    else process.env.NIGHTFALL_GAME_REQUEST_TIMEOUT_MS = old;
  }
});

test('慢请求提醒在60和120秒出现，0上限不会错误提示即将超时', () => {
  const { context: sandbox } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, sandbox);
  read('Date.now=()=>1000000');
  for (const [elapsed, pattern] of [
    [59999, /^$/],
    [60001, /60秒/],
    [120001, /120秒/],
  ])
    assert.match(read('slowAgentNotice(Date.now()-' + elapsed + ')'), pattern);
  read('gameRequestTimeoutMs=0');
  assert.match(read('slowAgentNotice(Date.now()-120001)'), /未设置等待上限/);
  assert.equal(read('slowAgentNotice(Date.now()-120001,Date.now())'), '');
});

test('批次超时保留已成功席位，手动仅重试未完成项，迟到结果被丢弃', async (t) => {
  const h = votingHarness(t, { ignoreAbort: true });
  const timers = [];
  const original = h.context.setTimeout;
  h.context.setTimeout = (callback, delay) => {
    if (delay === 5180) {
      const timer = { callback, cancelled: false };
      timers.push(timer);
      return timer;
    }
    return original(callback, delay);
  };
  const clear = h.context.clearTimeout;
  h.context.clearTimeout = (timer) => (timer?.callback ? (timer.cancelled = true) : clear(timer));
  h.read('gameRequestTimeoutMs=180');
  const running = h.start();
  await until(() => h.groups.length === 1);
  const first = h.groups[0];
  first.result(1, 2);
  await until(() => h.read('voteBatch.items[0].status') === 'done');
  for (const timer of timers) if (!timer.cancelled) timer.callback();
  assert.equal(h.read('paused'), true);
  assert.equal(h.groups.length, 1);
  first.result(2, 3);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.read('voteBatch.items[1].status'), 'failed');
  h.read('retryAPI()');
  await until(() => h.groups.length === 2);
  assert.deepEqual(
    h.groups[1].requests.map((r) => r.action.seat),
    [2, 3, 4, 5, 6],
  );
  h.replyAll(h.groups[1]);
  await running;
  assert.equal(h.read('game.voteHistory[0].ballots[0].target'), 2);
  assert.ok(h.events.some((entry) => entry.retryKind === 'manual' && entry.previousRequestId));
});
