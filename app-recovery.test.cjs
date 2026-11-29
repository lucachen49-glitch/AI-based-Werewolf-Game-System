'use strict';
const { test, assert, vm, setup, until, prepareAuto } = require('./test-support/app-harness.cjs');

function hunterGame(t, portrait) {
  const { context } = setup(new Map(), false, true, false, true);
  const read = (code) => vm.runInContext(code, context);
  prepareAuto(context, 12);
  read(`
    game.start();
    game.players.forEach((p,i)=>{
      p.role=Nightfall.ROLES[12][i];
      p.alive=[0,6,8].includes(i);
    });
    game.round=2;
    game.resolveNight({},6);
    globalThis.hunterResolutions=0;
    const shoot=game.shoot.bind(game);
    game.shoot=(target)=>{hunterResolutions++;return shoot(target)};
    Object.assign(profiles[6],{
      control:'api',endpoint:'https://example.test/v1',model:'hunter-test',connection:'ok'
    });
    spectatorPrefs.perspective='public';
    busy=true;
    portraitMode=${portrait};
    Object.assign($('portraitAPIDialog'),{
      open:false,
      showModal(){this.open=true},
      close(){this.open=false}
    });
    globalThis.configViews=[];
    switchView=(next)=>configViews.push(next);
    setPortraitMode=(enabled)=>{portraitMode=enabled};
  `);
  let running;
  t.after(async () => {
    read('reset(12)');
    await running;
  });
  return {
    context,
    read,
    start() {
      running = read('settleElimination(epoch)');
      return running;
    },
  };
}

function assertAnonymous(read) {
  for (const code of [
    "$('actionPanel').innerHTML",
    "$('centerHint').textContent",
    "$('portraitAPIStatus').textContent",
    "$('portraitAPIDialogTitle').textContent",
    "$('portraitAPIDialogText').textContent",
    "$('portraitCaptionLabel').textContent",
    "$('portraitCaption').textContent",
  ])
    assert.doesNotMatch(read(code), /猎人|栗子|7\s*号|request-secret|private-error|raw-secret/);
}

for (const portrait of [false, true]) {
  for (const failure of ['invalid', 'network', 'timeout', 'stop']) {
    for (const target of [1, null]) {
      test(`公开${portrait ? '竖屏' : '桌面'}猎人${failure}后匿名恢复，目标${target}`, async (t) => {
        const h = hunterGame(t, portrait);
        const { context, read } = h;
        let calls = 0;
        context.fetch = async (url, options) => {
          if (url === '/api/agent-events') return { ok: true };
          calls++;
          if (calls === 1) {
            if (failure === 'network') throw Error('private-error');
            if (failure === 'timeout')
              return {
                ok: false,
                status: 504,
                json: async () => ({
                  error: { message: 'private-error', code: 'UPSTREAM_TIMEOUT' },
                }),
              };
            if (failure === 'stop')
              return new Promise((resolve, reject) => {
                options.signal.addEventListener(
                  'abort',
                  () => reject(Object.assign(Error('private-error'), { name: 'AbortError' })),
                  { once: true },
                );
              });
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                {
                  message: {
                    content: calls === 1 ? '{"raw-secret":true}' : JSON.stringify({ target }),
                  },
                },
              ],
            }),
          };
        };
        const running = h.start();
        if (failure === 'stop') {
          await until(() => calls === 1 && read('agentPending!==null'));
          assert.match(read("$('actionPanel').innerHTML"), /data-command="stop-api"/);
          assert.match(read("$('centerHint').textContent"), /等待接口/);
          if (portrait) {
            assert.equal(read("$('portraitAPIStop').hidden"), false);
            assert.match(read("$('portraitCaption').textContent"), /等待接口/);
          }
          assertAnonymous(read);
          read("handleAPIWaitCommand('stop-api')");
        }
        await until(() => read('apiWaiting!==null'));
        read(
          "apiWaiting.requestId='request-secret';apiWaiting.message='private-error raw-secret';renderAll()",
        );
        assert.equal(read('paused'), true);
        if (failure === 'timeout') assert.equal(read('apiWaiting.code'), 'UPSTREAM_TIMEOUT');
        if (failure === 'stop') assert.equal(read('apiWaiting.code'), 'AGENT_WAIT_CANCELLED');
        assert.equal(read('game.pendingHunter'), 6);
        assert.equal(read('game.winner'), null);
        assert.equal(read('game.logs.some(e=>e.kind==="hunter-result")'), false);
        assert.equal(read("$('pauseBtn').disabled"), true);
        assert.equal(read("$('autoState').textContent"), '已暂停');
        assert.match(read("$('centerHint').textContent"), /结算已暂停/);
        assert.match(read("$('actionPanel').innerHTML"), /data-command="retry-api"/);
        assert.match(read("$('actionPanel').innerHTML"), /data-command="edit-api"/);
        if (portrait) {
          assert.equal(read("$('portraitAPIRetry').hidden"), false);
          assert.equal(read("$('portraitAPIEdit').hidden"), false);
          assert.match(read("$('portraitAPIStatus').textContent"), /出局结算.*已暂停/);
          assert.match(read("$('portraitCaption').textContent"), /手动重试/);
        }
        read("handleAPIWaitCommand('details-api')");
        assert.equal(read("$('portraitAPIDialog').open"), true);
        assertAnonymous(read);
        read("spectatorPrefs.perspective='god';renderAll()");
        assert.match(
          read("$('portraitAPIDialogText').textContent"),
          /private-error.*request-secret/,
        );
        read("spectatorPrefs.perspective='public';renderAll()");
        assertAnonymous(read);
        read("handleAPIWaitCommand('edit-api')");
        assert.equal(read("$('modalBackdrop').classList.contains('hidden')"), true);
        assert.equal(read('configViews.at(-1)'), 'agents');
        read("handleAPIWaitCommand('retry-api');handleAPIWaitCommand('retry-api')");
        await running;
        assert.equal(calls, 2);
        assert.equal(read('game.pendingHunter'), null);
        assert.equal(read('game.winner'), target === null ? '狼人' : '好人');
        assert.equal(read('game.players[0].alive'), target === null);
        assert.equal(read('hunterResolutions'), 1);
        assert.equal(
          read('game.logs.filter(e=>e.kind==="hunter-result").length'),
          target === null ? 0 : 1,
        );
      });
    }
  }
}

test('重置后丢弃猎人迟到响应，保留新局状态', async (t) => {
  const h = hunterGame(t, true);
  const { context, read } = h;
  let release;
  context.fetch = async (url) => {
    if (url === '/api/agent-events') return { ok: true };
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const running = h.start();
  await until(() => !!release);
  read('reset(6)');
  release({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: '{"target":1}' } }] }),
  });
  await running;
  assert.equal(read('game.phase'), 'lobby');
  assert.equal(read('game.players.length'), 6);
  assert.equal(read('game.pendingHunter'), null);
  assert.equal(read('apiWaiting'), null);
  assert.equal(read('game.logs.some(e=>e.kind==="hunter-result")'), false);
});

test('猎人失败暂停后重置，旧重试入口不再提交行动', async (t) => {
  const h = hunterGame(t, false);
  const { context, read } = h;
  let calls = 0;
  context.fetch = async (url) => {
    if (url === '/api/agent-events') return { ok: true };
    calls++;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{}' } }] }),
    };
  };
  const running = h.start();
  await until(() => read('apiWaiting!==null'));
  read("reset(12);handleAPIWaitCommand('retry-api')");
  await running;
  assert.equal(calls, 1);
  assert.equal(read('game.phase'), 'lobby');
  assert.equal(read('apiWaiting'), null);
  assert.equal(read('hunterResolutions'), 0);
});

test('猎人获得超过默认窗口的全部公开历史，票型副本与角色私有数据隔离', () => {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  prepareAuto(context, 12);
  read(`
    game.start();game.round=5;game.phase='hunter';game.pendingHunter=6;
    game.players.forEach((p,i)=>p.role=Nightfall.ROLES[12][i]);
    game.speechHistory=Array.from({length:130},(_,i)=>({id:i%12,text:'发言'+i,round:1+Math.floor(i/26)}));
    game.logs=Array.from({length:24},(_,i)=>({text:'公开'+i,round:1+Math.floor(i/5),private:false}));
    game.logs.push({text:'private-secret',round:5,private:true});
    game.voteHistory=Array.from({length:8},(_,i)=>({
      round:1+Math.floor(i/2),stage:i%2?'pk':'initial',result:'no-exile',eliminated:null,
      pkCandidates:[1,2],ballots:[{seat:7,eligible:true,target:i%2?null:1}]
    }));
    game.wolfAttackHistory=[{round:1,target:0}];
    game.guardHistory=[{round:1,target:0}];
    game.potionHistory=[{round:1,type:'save',target:1}];
    game.knowledge[2]={0:'狼人'};
    globalThis.fullHunter=buildAgentContext(6,'hunter');
  `);
  const full = JSON.parse(read('JSON.stringify(fullHunter)'));
  assert.equal(full.speeches.length, 130);
  assert.equal(full.publicEvents.length, 24);
  assert.equal(full.voteHistory.length, 8);
  assert.deepEqual(
    full.voteHistory.map(({ stage }) => stage),
    ['initial', 'pk', 'initial', 'pk', 'initial', 'pk', 'initial', 'pk'],
  );
  assert.deepEqual(full.checks, {});
  for (const field of [
    'wolfAttackHistory',
    'wolfTeammates',
    'guardHistory',
    'lastGuard',
    'potionHistory',
    'potions',
  ])
    assert.equal(field in full, false);
  assert.doesNotMatch(JSON.stringify(full), /private-secret/);
  assert.match(
    read("agentMessages(6,profiles[6],'hunter',fullHunter)[0].content"),
    /context.voteHistory/,
  );
  read(
    'fullHunter.voteHistory[0].ballots[0].target=12;fullHunter.voteHistory[0].pkCandidates.push(12)',
  );
  assert.equal(read('game.voteHistory[0].ballots[0].target'), 1);
  assert.equal(read('game.voteHistory[0].pkCandidates.length'), 2);
  assert.equal(read('game.context(6).voteHistory.length'), 8);
});

for (const size of [6, 12]) {
  for (const phase of ['discussion', 'pk', 'lastWords']) {
    test(`${size}人${phase}发言带本人全程票型并区分弃票和无资格`, () => {
      const { context } = setup(new Map(), false);
      const read = (code) => vm.runInContext(code, context);
      prepareAuto(context, size);
      read(`
        game.start();game.round=4;game.phase='${phase}';
        game.pk=${phase === 'pk' ? '[0,1]' : 'null'};
        game.voteHistory=[
          {round:1,stage:'initial',result:'pk',pkCandidates:[1,2],ballots:[{seat:1,eligible:true,target:2}]},
          {round:1,stage:'pk',result:'no-exile',pkCandidates:[1,2],ballots:[{seat:1,eligible:false,target:null}]},
          {round:2,stage:'initial',result:'no-exile',pkCandidates:[],ballots:[{seat:1,eligible:true,target:null}]},
          {round:3,stage:'initial',result:'exile',pkCandidates:[],ballots:[{seat:1,eligible:true,target:3}]},
          {round:4,stage:'initial',result:'no-exile',pkCandidates:[],ballots:[{seat:2,eligible:true,target:null}]}
        ];
        globalThis.speechContext=buildAgentContext(0,'speech');
      `);
      assert.deepEqual(JSON.parse(read('JSON.stringify(speechContext.selfVoteHistory)')), [
        { round: 1, stage: 'initial', eligible: true, target: 2 },
        { round: 1, stage: 'pk', eligible: false, target: null },
        { round: 2, stage: 'initial', eligible: true, target: null },
        { round: 3, stage: 'initial', eligible: true, target: 3 },
      ]);
      assert.equal(read('speechContext.lastWords===true'), phase === 'lastWords');
      const prompt = read("agentMessages(0,profiles[0],'speech',speechContext)[0].content");
      assert.match(prompt, /context.selfVoteHistory/);
      assert.match(prompt, /无投票资格/);
      assert.match(prompt, /弃票/);
      assert.match(prompt, /投票意向/);
      read('speechContext.selfVoteHistory[0].target=6');
      assert.equal(read('game.voteHistory[0].ballots[0].target'), 2);
      read('game.voteHistory=[]');
      assert.equal(read("buildAgentContext(0,'speech').selfVoteHistory.length"), 0);
      assert.equal(read("'selfVoteHistory' in buildAgentContext(0,'vote')"), false);
    });
  }
}
