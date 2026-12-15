'use strict';
const { test, assert, setup, vm, fs, os, path } = require('./test-support/app-harness.cjs');
const { createServer } = require('./server.cjs');
const { createAgentConfigStore } = require('./agent-config.cjs');
const { ZODIAC_BUDGET } = require('./limits.js');

function stage() {
  const { context } = setup(new Map(), false, false, false, true, { zodiac: true });
  const run = (code) => vm.runInContext(code, context);
  return { run, context };
}

test(
  '星座局以十二个 API 席位跑通单人及并发行动，按行动限额请求，计入修订及实报用量',
  { timeout: 30000 },
  async (t) => {
    const sent = [];
    async function upstream(_endpoint, init) {
      const body = JSON.parse(init.body);
      const format = body.text?.format;
      let text = 'OK';
      if (format) {
        const { task, context } = JSON.parse(body.input.at(-1).content[0].text);
        const { seat, round } = context;
        const targets = format.schema.properties.target?.enum;
        const action =
          task === 'speech'
            ? {
                speakerSeat: seat,
                speech:
                  '我想先听不同的判断。这一轮我更关心大家的理由是否一致，尤其是发言前后的变化。等所有人说完再做选择。',
                claims: [],
              }
            : format.schema.properties.poison
              ? { save: false, poison: null }
              : { target: task === 'vote' || format.name.endsWith('wolf') ? targets[0] : null };
        text = JSON.stringify(action);
        sent.push({
          task,
          seat,
          round,
          budget: body.max_output_tokens,
          hasHistory: !!context.stanceHistory,
        });
      }
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text }],
          },
        ],
        usage: { input_tokens: 900, output_tokens: 100, total_tokens: 1000 },
      });
    }
    const server = createServer({
      gameFetchImpl: upstream,
      recoverVideoJobs: false,
      agentLogger: () => {},
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const { run, context } = stage();
    context.fetch = async (url, init) => {
      if (!['/api/chat', '/api/chat/batch'].includes(url)) return Response.json({ saved: true });
      return fetch(origin + url, { ...init, headers: { ...init.headers, Origin: origin } });
    };
    run(`
      turnDelay=0;
      game.random=(()=>{let seed=37;return ()=>((seed=seed*16807%2147483647)/2147483647)})();
      profiles.forEach(p=>Object.assign(p,{control:'api',endpoint:'https://fixture.example/v1',model:'test',key:'fixture'}));
    `);
    const task = run('start()');
    t.after(() => run('if(busy)reset()'));
    while (run('busy && !paused')) await new Promise((r) => setTimeout(r, 20));
    assert.equal(
      run('paused'),
      false,
      run('apiWaiting?.error?.message || voteBatchStatus()?.failed[0]?.error?.message'),
    );
    await task;
    assert.equal(run('runError'), '');
    assert.equal(run('game.phase'), 'ended');
    assert.equal(new Set(sent.map((s) => s.seat)).size, 12);
    for (const x of sent) {
      assert.equal(x.budget, ZODIAC_BUDGET[x.task]);
      assert.equal(x.hasHistory, ['vote', 'speech'].includes(x.task));
    }
    const summary = run('usageSummary()');
    assert.equal(summary.requests, sent.length);
    assert.equal(summary.reportedRequests, sent.length);
    assert.equal(summary.reportedTokens, sent.length * 1000);
    assert.equal(summary.estimatedInput, 0);
    assert.ok(summary.retries > 0);
    assert.equal(run('spectatorExport().reason'), run('game.winReason'));
    assert.equal(run('reset();usageSummary().requests'), 0);
  },
);

test('批量复制只改指定席位的模型配置，来源密钥只在相同接口的加密存储内复制', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stars-config-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const store = createAgentConfigStore(path.join(tmp, 'agent.json'), {
    protectSecretImpl: async (s, decrypt) =>
      decrypt
        ? Buffer.from(s.slice(8), 'hex').toString()
        : '01000000' + Buffer.from(s).toString('hex'),
  });
  const { run, context } = stage();
  run(fs.readFileSync('studio.js', 'utf8'));
  const defaults = run('serializedProfiles()');
  const endpoint = 'https://fixture.example/v1';
  Object.assign(defaults[0], {
    control: 'api',
    endpoint,
    key: 'fixture-secret',
    rememberKey: true,
  });
  const saved = await store.save(defaults);
  context.source = saved.profiles[0];
  run(`Object.assign(profiles[0],source,{key:''});`);
  const old = run('profiles[1]');
  const { draft, data } = run(
    `makeBulkDraft([1],{endpoint:source.endpoint,model:'new-model',effort:'high',sourceIndex:0,key:'',copy:true,remember:true})`,
  );
  assert.equal(draft[1].name, old.name);
  assert.equal(draft[1].personality, old.personality);
  assert.equal(draft[1].voice, old.voice);
  assert.equal(draft[1].model, 'new-model');
  assert.equal(draft[2], run('profiles[2]'));
  assert.equal(data[1].copyKeyFrom, 1);
  assert.equal(JSON.stringify(data).includes('fixture-secret'), false);
  const result = await store.save(data, { baseSavedAt: saved.savedAt });
  assert.equal((await store.credential(2)).apiKey, 'fixture-secret');
  assert.equal(result.profiles[1].hasKey, true);
  assert.doesNotMatch(JSON.stringify(result), /fixture-secret|copyKeyFrom/);
  data[1].endpoint = 'https://another.example/v1';
  await assert.rejects(store.save(data), { code: 'PROFILE_CHANGED' });
  assert.equal((await store.credential(2)).endpoint, endpoint);
});

test('手动暂停、接口等待和配置暂停共用录制时钟，重叠时最后一次恢复才继续', () => {
  const { run, context } = stage();
  context.navigator = {};
  run(fs.readFileSync('recording.js', 'utf8'));
  run(`game.start(); busy=true; let clock=1000; Date.now=()=>clock;
 activeRecording={started:clock,recorder:{state:'recording',changes:[],
 pause(){this.state='paused';this.changes.push(this.state)},resume(){this.state='recording';this.changes.push(this.state)}}};
 clock+=250; togglePause(); clock+=200; recordingOpenConfig(); clock+=400; recordingCloseConfig();`);
  assert.equal(run('activeRecording.recorder.state'), 'paused');
  assert.equal(run('recordingTimelineNow()'), 250);
  run(
    'togglePause();clock+=150;paused=true;updatePauseState();clock+=800;paused=false;updatePauseState();clock+=100',
  );
  assert.equal(run('recordingTimelineNow()'), 500);
  assert.equal(run('activeRecording.recorder.changes.join()'), 'paused,recording,paused,recording');
});

test('猜狼视角隐藏失败席位和延迟，主持人诊断退出后重新隐藏', () => {
  const { run } = stage();
  run(
    `game.start();Object.assign(profiles[0],{control:'api',connection:'error',connectionError:'fixture-detail',hasKey:true}); agentLatencies.set(profiles[0],963);renderAgents()`,
  );
  assert.doesNotMatch(run("$('agentGrid').innerHTML"), /fixture-detail|963 ms/);
  assert.equal(run("$('hostDiagnostics').hidden"), false);
  run('hostDiagnostics=true;renderAgents()');
  assert.match(run("$('agentGrid').innerHTML"), /fixture-detail/);
  assert.match(run("$('agentGrid').innerHTML"), /963 ms/);
  assert.doesNotMatch(run("$('agentGrid').innerHTML"), /请补填并保存/);
  run("switchView('table');switchView('agents')");
  assert.doesNotMatch(run("$('agentGrid').innerHTML"), /fixture-detail|963 ms/);
});
