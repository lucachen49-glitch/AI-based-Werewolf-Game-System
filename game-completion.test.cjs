'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { createAgentLogger, safeGameSnapshot } = require('./agent-log.cjs');
const { createServer } = require('./server.cjs');
const { setup } = require('./test-support/app-harness.cjs');
const Nightfall = require('./engine.js');

function snapshot() {
  const game = new Nightfall.Game(6).start();
  return {
    version: 1,
    phase: 'ended',
    winner: '狼人',
    round: 4,
    players: game.players.map((p) => ({ seat: p.id + 1, role: p.role, alive: p.alive })),
    logs: [{ round: 4, phase: 'ended', text: '狼人获胜。', apiKey: 'secret-field' }],
    voteHistory: [{ round: 4, eliminated: 2, ballots: [{ seat: 1, target: 2 }] }],
    speechHistory: [],
    privateHistory: [
      {
        seat: 1,
        entries: [{ round: 1, type: 'seer-action', data: { target: 2, result: '好人' } }],
      },
    ],
    apiKey: 'secret-root',
  };
}
function temporaryLogger(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nightfall-completed-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'agent-requests.jsonl');
  return {
    directory,
    file,
    logger: createAgentLogger({ file }),
    gameFile: path.join(directory, 'agent-games', 'completed-game.jsonl'),
  };
}
function storage(entries = []) {
  const map = new Map(entries);
  return {
    getItem: (key) => map.get(key) || null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

test('终局写入排队去重，服务重启后重复提交仍只有一个完成事件', async (t) => {
  const f = temporaryLogger(t),
    entry = { gameId: 'completed-game', snapshot: snapshot() };
  f.logger({
    gameId: entry.gameId,
    event: 'action_validated',
    code: 'ACTION_VALIDATED',
    task: 'hunter',
    validatedAction: { target: 10 },
  });
  await Promise.all([f.logger.complete(entry), f.logger.complete(entry)]);
  await createAgentLogger({ file: f.file }).complete(entry);
  const events = fs.readFileSync(f.gameFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(
    events.map((e) => e.event),
    ['action_validated', 'game_completed'],
  );
  assert.equal(events[1].source, 'browser');
  assert.deepEqual(events[1].snapshot.voteHistory, entry.snapshot.voteHistory);
  assert.equal(events[1].snapshot.privateHistory[0].entries[0].data.target, 2);
  assert.doesNotMatch(JSON.stringify(events), /secret-root|secret-field|apiKey/);
  assert.equal(fs.readFileSync(f.file, 'utf8').trim().split('\n').length, 2);
});

test('终局快照校验拒绝未结束、重复席位、非法身份及无效结构', () => {
  for (const change of [
    { phase: 'hunter' },
    { winner: '未知' },
    { round: 0 },
    { players: snapshot().players.map((p) => ({ ...p, seat: 1 })) },
    { privateHistory: {} },
  ])
    assert.throws(() => safeGameSnapshot({ ...snapshot(), ...change }));
  assert.equal(safeGameSnapshot({ ...snapshot(), winner: null }).winner, null);
});

test('终局接口写入成功后可下载，校验同源、编号、终局状态并报告写入失败', async (t) => {
  const f = temporaryLogger(t);
  const server = createServer({
    agentLogger: f.logger,
    agentGameLogDirectory: path.join(f.directory, 'agent-games'),
    recoverVideoJobs: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  const base = 'http://127.0.0.1:' + server.address().port;
  const url = base + '/api/game-logs/completed-game';
  const headers = {
    Origin: base,
    'Content-Type': 'application/json',
    'X-Nightfall-Diagnostics': 'host',
    'Sec-Fetch-Site': 'same-origin',
  };
  const body = { gameId: 'completed-game', snapshot: snapshot() };
  const post = (value = body, extra = {}) =>
    fetch(url, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(value) });
  assert.equal((await post(body, { Origin: 'https://elsewhere.invalid' })).status, 403);
  assert.equal((await post(body, { 'X-Nightfall-Diagnostics': '' })).status, 403);
  assert.equal((await post({ ...body, gameId: 'different-game' })).status, 400);
  assert.equal(
    (await post({ ...body, snapshot: { ...body.snapshot, phase: 'hunter' } })).status,
    400,
  );
  const response = await post();
  assert.deepEqual(await response.json(), { saved: true });
  const download = await fetch(url, { headers });
  assert.equal(download.status, 200);
  assert.equal(JSON.parse((await download.text()).trim()).snapshot.phase, 'ended');
  f.logger.complete = async () => {
    throw Error('disk unavailable');
  };
  const failed = await post();
  assert.equal(failed.status, 500);
  assert.equal((await failed.json()).error.code, 'GAME_LOG_WRITE_ERROR');
});

test('日志写入失败向终局调用者报告，恢复后可重试且队列继续工作', async (t) => {
  const f = temporaryLogger(t);
  fs.writeFileSync(path.join(f.directory, 'agent-games'), 'blocked');
  const entry = { gameId: 'completed-game', snapshot: snapshot() };
  await assert.rejects(f.logger.complete(entry));
  fs.unlinkSync(path.join(f.directory, 'agent-games'));
  await f.logger.complete(entry);
  assert.equal(JSON.parse(fs.readFileSync(f.gameFile, 'utf8').trim()).event, 'game_completed');
  assert.equal(fs.readFileSync(f.file, 'utf8').trim().split('\n').length, 1);
});

test('猎人开枪结算后的终局快照包含实际胜负、死亡状态与最终行动', async () => {
  let submitted;
  const h = setup(new Map(), false, true, false, false, {
    gameLogFetch: async (_url, request) => {
      submitted = JSON.parse(request.body);
      return { ok: true };
    },
  });
  const read = (code) => vm.runInContext(code, h.context);
  read(`reset(12);game.start();game.round=4;
    game.players.forEach((p,i)=>{p.role=['预言家','女巫','守卫','平民','平民','平民','狼人','狼人','猎人','狼人','平民','狼人'][i];p.alive=[7,9,10,11].includes(i)});
    game.phase='hunter';game.pendingHunter=8;game.afterHunter='night';game.shoot(9);rememberCompletedGame();`);
  await read('savingGameLogs.get(gameId)');
  assert.equal(submitted.snapshot.phase, 'ended');
  assert.equal(submitted.snapshot.winner, '狼人');
  assert.deepEqual(
    submitted.snapshot.players.filter((p) => p.alive).map((p) => p.seat),
    [8, 11, 12],
  );
  assert.ok(submitted.snapshot.logs.some((e) => e.kind === 'hunter-result' && e.target === 9));
  assert.ok(
    submitted.snapshot.privateHistory
      .find((e) => e.seat === 9)
      .entries.some((e) => e.type === 'hunter-action' && e.data.target === 10),
  );
  assert.doesNotMatch(JSON.stringify(submitted), /secret-test-key|apiKey|endpoint/);
  assert.deepEqual(safeGameSnapshot(submitted.snapshot).players, submitted.snapshot.players);
});

test('保存期间重置保持冻结快照，同一游戏并发保存共用一个请求', async () => {
  let finish,
    submitted,
    count = 0;
  const h = setup(new Map(), false, true, false, false, {
    sessionStorage: storage(),
    gameLogFetch: (_url, request) => {
      count++;
      submitted = JSON.parse(request.body);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  const read = (code) => vm.runInContext(code, h.context);
  read(
    "reset(6);game.start();game.phase='ended';game.winner='狼人';rememberCompletedGame();rememberCompletedGame()",
  );
  const saving = read('savingGameLogs.get(gameId)');
  const old = JSON.stringify(submitted);
  read('reset(12)');
  assert.equal(count, 1);
  assert.equal(JSON.stringify(submitted), old);
  finish({ ok: true });
  assert.equal(await saving, true);
  assert.equal(read('pendingGameLogs.size'), 0);
});

test('保存失败按1秒和3秒重试，待保存快照在页面恢复时补交', async () => {
  const cache = storage();
  const delays = [];
  let count = 0;
  const h = setup(new Map(), false, true, false, false, {
    sessionStorage: cache,
    gameLogFetch: async () => {
      count++;
      return { ok: false };
    },
  });
  const read = (code) => vm.runInContext(code, h.context);
  h.context.setTimeout = (callback, delay) => {
    if ([1000, 3000].includes(delay)) {
      delays.push(delay);
      return setTimeout(callback, 0);
    }
    return setTimeout(callback, delay);
  };
  read("reset(6);game.start();game.phase='ended';game.winner='狼人';rememberCompletedGame()");
  assert.equal(await read('savingGameLogs.get(gameId)'), false);
  assert.equal(count, 3);
  assert.deepEqual(delays, [1000, 3000]);
  assert.equal(JSON.parse(cache.getItem('nightfall-pending-game-logs-v1')).length, 1);
  let restored;
  const next = setup(new Map(), false, true, false, false, {
    sessionStorage: cache,
    gameLogFetch: async (_url, request) => {
      restored = JSON.parse(request.body);
      return { ok: true };
    },
  });
  await vm.runInContext('Promise.all([...savingGameLogs.values()])', next.context);
  assert.equal(restored.snapshot.phase, 'ended');
  assert.equal(JSON.parse(cache.getItem('nightfall-pending-game-logs-v1')).length, 0);
});

for (const savedFile of ['file', 'gameFile']) {
  test('终局部分写入后重启补齐且不重复 ' + savedFile, async (t) => {
    const f = temporaryLogger(t);
    const entry = { gameId: 'completed-game', snapshot: snapshot() };
    await f.logger.complete(entry);
    const missingFile = savedFile === 'file' ? f.gameFile : f.file;
    fs.unlinkSync(missingFile);
    await createAgentLogger({ file: f.file }).complete(entry);
    for (const target of [f.file, f.gameFile]) {
      const events = fs.readFileSync(target, 'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(events.length, 1);
      assert.equal(events[0].event, 'game_completed');
      assert.deepEqual(events[0].snapshot.voteHistory, entry.snapshot.voteHistory);
    }
  });
}
