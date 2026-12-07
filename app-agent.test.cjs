'use strict';
const {
  test,
  assert,
  vm,
  fs,
  os,
  path,
  Nightfall,
  APP_SCRIPTS,
  setup,
  voteStream,
  batchCompatibleFetch,
  installStory,
  until,
  prepareAuto,
  installSpeech,
  installRuleAudio,
  installNatural,
  speechPipeline,
  votingHarness,
  wolfHarness,
  agentConfigFetch,
  settle,
} = require('./test-support/app-harness.cjs');

test('夜间请求与开眼旁白重叠，女巫用最终刀口并独立于预言家的停止和重试', async (t) => {
  const h = wolfHarness(t, { extraSpeeches: 0 });
  const { context, read, groups, wolves } = h;
  const cues = new Map();
  const requests = [];
  let running;
  t.after(async () => {
    for (const release of cues.values()) release();
    await running;
  });
  context.holdNightCue = (id) =>
    new Promise((resolve) => {
      cues.set(id, resolve);
    });
  read(`
    turnDelay = 0;
    game.random = () => 0.1;
    flushCommentary = async () => {
      const cue = commentaryQueue.find((event) => event.kind === 'night-cue');
      commentaryQueue.length = 0;
      if (cue) await holdNightCue(cue.actors[0]);
    };
    for (const id of [4, 5, 7])
      Object.assign(profiles[id], { control: 'api', endpoint: 'https://example.test/v1', model: 'night-test' });
  `);
  const batchFetch = context.fetch;
  context.fetch = (url, options) => {
    if (url !== '/api/chat') return batchFetch(url, options);
    return new Promise((resolve, reject) => {
      const { signal } = options;
      const abort = () => reject(Object.assign(Error('cancelled'), { name: 'AbortError' }));
      signal.addEventListener('abort', abort, { once: true });
      const body = JSON.parse(options.body);
      requests.push({
        seat: body.action.seat,
        input: JSON.parse(body.messages[1].content).context,
        signal,
        finish(action) {
          signal.removeEventListener('abort', abort);
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ choices: [{ message: { content: JSON.stringify(action) } }] }),
          });
        },
      });
    });
  };
  running = read('runNight(epoch)');
  await until(() => cues.has(7) && requests.length === 1);
  assert.equal(requests[0].seat, 8);
  assert.equal(read('agentPending'), null);
  requests[0].finish({ target: null });
  cues.get(7)();

  await until(() => cues.has(0) && groups.length === 1);
  assert.equal(read('voteBatchStatus()'), null);
  for (const id of wolves) groups[0].result(id + 1, id % 2 ? 10 : 9);
  assert.equal(requests.length, 1);
  cues.get(0)();
  await until(() => groups.length === 2);
  assert.equal(requests.length, 1);
  for (const id of wolves) groups[1].result(id + 1, id % 2 ? 10 : 9);

  await until(() => cues.has(4) && requests.length === 3);
  const [, witch, seer] = requests;
  assert.equal(witch.seat, 6);
  assert.equal(witch.input.tonightVictim, 9);
  assert.equal(witch.input.nightRules.canSave, true);
  assert.equal(seer.seat, 5);
  assert.equal('tonightVictim' in seer.input, false);
  assert.equal(cues.has(5), false);
  cues.get(4)();
  await until(() => read('agentPending?.id') === 4);
  read('stopAgentWait()');
  assert.equal(seer.signal.aborted, true);
  assert.equal(witch.signal.aborted, false);
  witch.finish({ save: true, poison: null });
  await until(() => read('apiWaiting?.id') === 4);
  assert.equal(read('game.potions.save'), true);
  read('retryAPI()');
  await until(() => requests.length === 4);
  assert.equal(requests[3].seat, 5);
  requests[3].finish({ target: null });
  await until(() => cues.has(5));
  cues.get(5)();
  await running;
  assert.equal(requests.filter((request) => request.seat === 6).length, 1);
  assert.equal(read('game.potions.save'), false);
  assert.equal(read('game.players[8].alive'), true);
  assert.equal(read('preparedNightActions.size'), 0);
});

test('女巫行动提示区分解药合法性与毒药目标限制', () => {
  const { context } = setup(new Map(), false);
  vm.runInContext('size=6;game=new Nightfall.Game(6).start();game.players[3].role="女巫"', context);
  const messages = JSON.parse(
    vm.runInContext(
      'JSON.stringify(agentMessages(3,profiles[3],"night",{allowedTargets:[1,3,4,5,6],nightRules:{canSave:true,poisonAvailable:true},tonightVictim:2}))',
      context,
    ),
  );
  assert.match(messages[0].content, /需要选择座位目标的行动/);
  assert.match(messages[0].content, /save.*合法性由 context\.nightRules\.canSave 决定/);
  assert.match(messages[0].content, /canSave 为 true.*允许救当前狼刀目标.*不代表必须用药/);
  assert.match(messages[0].content, /poison.*必须来自 context\.allowedTargets/);
});

test('第三天女巫的发言请求带入已结算的两次用药，刀口和用药记录按角色隔离', async () => {
  const { context } = setup(new Map(), false);
  prepareAuto(context, 12);
  vm.runInContext(
    `
      game.start();
      const replayRoles = ['女巫','守卫','狼人','平民','平民','狼人','狼人','狼人','猎人','平民','平民','预言家'];
      game.players.forEach((player, id) => { player.role = replayRoles[id]; });
      game.resolveNight({ 0: { save: true }, 1: { target: 1 } }, 9);
      game.openVoting();
      game.resolveVotes({ 0: 11 });
      game.addLastWord(11, '我是预言家。');
      game.finishLastWords();
      game.resolveNight({ 1: { target: 5 } }, 9);
      game.openVoting();
      game.resolveVotes({ 0: 4 });
      game.addLastWord(4, '我是平民。');
      game.finishLastWords();
      profiles[0].endpoint = 'https://example.test';
      profiles[0].model = 'witch';
    `,
    context,
  );
  const view = (id, task, extra = {}) =>
    JSON.parse(
      vm.runInContext(
        `JSON.stringify(buildAgentContext(${id}, ${JSON.stringify(task)}, ${JSON.stringify(extra)}))`,
        context,
      ),
    );
  const saved = { round: 1, type: 'save', target: 10 };
  const poisoned = { round: 3, type: 'poison', target: 6 };
  const night = view(0, 'night', { victim: 0 });
  assert.deepEqual(night.potionHistory, [saved]);
  assert.equal(Object.hasOwn(night, 'tonightVictim'), false);
  vm.runInContext('game.resolveNight({ 0: { poison: 5 }, 1: { target: 0 } }, 0)', context);

  let messages;
  context.fetch = async (url, options) => {
    if (url !== '/api/chat') return { ok: true };
    ({ messages } = JSON.parse(options.body));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '{"speakerSeat":1,"speech":"我今天投7号。"}' } }],
      }),
    };
  };
  const outcome = await vm.runInContext("requestAgentDecision(0, 'speech', {}, epoch)", context);
  assert.equal(outcome.action?.speech, '我今天投7号。', outcome.error?.message);
  assert.match(messages[0].content, /以 context\.potionHistory 和 context\.potions 为准/);
  const speech = JSON.parse(messages[1].content).context;
  assert.equal(speech.round, 3);
  assert.deepEqual(speech.potions, { save: false, poison: false });
  assert.deepEqual(speech.potionHistory, [saved, poisoned]);
  assert.equal(Object.hasOwn(speech, 'tonightVictim'), false);
  for (const task of ['speech', 'vote', 'night']) {
    assert.equal(Object.hasOwn(view(2, task), 'potionHistory'), false);
  }
  assert.deepEqual(speech.publicEvents, view(2, 'speech').publicEvents);
  assert.match(speech.publicEvents.at(-1).text, /6 号玩家昨夜出局/);

  vm.runInContext('game.openVoting()', context);
  assert.deepEqual(view(0, 'vote').potionHistory, [saved, poisoned]);
  vm.runInContext('game.resolveVotes({ 2: 0 })', context);
  const lastWords = view(0, 'speech');
  assert.equal(lastWords.lastWords, true);
  assert.deepEqual(lastWords.potionHistory, [saved, poisoned]);
});

test('完整流程重置取消请求，API 故障等待修复后继续终局', async () => {
  const { context } = setup();
  prepareAuto(context, 6);
  vm.runInContext(
    "game.random=()=>.9999;profiles[0].control='api';profiles[0].endpoint='https://example.test';profiles[0].model='first-seat'",
    context,
  );
  let cancelled = false;
  context.fetch = batchCompatibleFetch(
    async (url, { signal }) =>
      new Promise((resolve, reject) =>
        signal.addEventListener(
          'abort',
          () => {
            cancelled = true;
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          { once: true },
        ),
      ),
  );
  const playing = vm.runInContext('start()', context);
  await until(() =>
    vm.runInContext('activeRequest!==null||voteBatch?.controllers?.size>0', context),
  );
  vm.runInContext('reset(12)', context);
  await playing;
  assert.equal(cancelled, true);
  assert.equal(vm.runInContext('game.phase', context), 'lobby');
  assert.equal(vm.runInContext('game.logs.length', context), 0);
  assert.equal(vm.runInContext('feed.length', context), 1);
  context.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: '测试密钥无效', code: 'AUTH_FAILED' } }),
  });
  const recovering = vm.runInContext('start()', context);
  await until(() => vm.runInContext('apiWaiting!==null||voteBatch?.errorPause', context));
  assert.notEqual(vm.runInContext('game.phase', context), 'ended');
  context.fetch = batchCompatibleFetch(async (url, options) => {
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify(
                input.task === 'speech'
                  ? { speakerSeat: input.context.seat, speech: '按信息判断' }
                  : input.task === 'night' && input.context.role === '女巫'
                    ? { save: false, poison: null }
                    : { target: input.context.allowedTargets[0] ?? null },
              ),
            },
          },
        ],
      }),
    };
  });
  vm.runInContext('retryAPI()', context);
  await recovering;
  assert.equal(vm.runInContext('game.phase', context), 'ended');
  assert.equal(vm.runInContext('profiles[0].connection', context), 'ok');
});

test('语音接口失败和浏览器禁止播放有提示，不回退成机械语音或修改 Agent 在线状态', async () => {
  const { context } = setup(new Map(), false, false);
  const { spoken } = installSpeech(context);
  vm.runInContext("profiles[0].voiceProvider='neural';profiles[0].connection='ok'", context);
  installNatural(context);
  vm.runInContext('voiceEnabled=true', context);
  context.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: '语音密钥无效', attempts: 1 } }),
  });
  const failed = vm.runInContext("speakText('公开台词',{seat:0})", context);
  await until(() => !!vm.runInContext('speechFailure', context));
  assert.equal(spoken.length, 0);
  assert.equal(vm.runInContext('profiles[0].connection', context), 'ok');
  assert.match(vm.runInContext("$('voiceStatus').textContent", context), /语音密钥无效/);
  assert.equal(vm.runInContext('speechFailure.attempts', context), 1);
  assert.equal(vm.runInContext('paused', context), true);
  vm.runInContext('continueSpeechWithoutAudio()', context);
  assert.equal(await failed, false);
  const next = installNatural(context);
  context.Audio.prototype.play = () =>
    Promise.reject(Object.assign(Error('blocked'), { name: 'NotAllowedError' }));
  assert.equal(await vm.runInContext("speakText('公开台词',{seat:0})", context), false);
  assert.equal(next.revoked.length, 1);
  assert.match(vm.runInContext("$('voiceStatus').textContent", context), /浏览器暂停了声音/);
});

test('语音三次失败后可重试当前原句，不重复调用 Agent；无声继续保留文字阅读流程', async () => {
  const { context } = setup(new Map(), false, false),
    natural = installNatural(context);
  vm.runInContext('voiceEnabled=true', context);
  vm.runInContext(
    "profiles[0].voiceProvider='api';profiles[0].voiceMatch='custom';profiles[0].voiceEndpoint='https://speech.example.test/v1';profiles[0].voiceModel='voice-model';profiles[0].voiceApiVoice='speaker-a';profiles[0].voiceKey='private-key';game.start();game.players.forEach((p,i)=>{p.alive=i===0});game.phase='discussion';turnDelay=0;busy=true;decisionCalls=0;decision=async()=>{decisionCalls++;return {speech:'同一段公开发言'}}",
    context,
  );
  context.fetch = async (url, request) => {
    natural.requests.push({ url, request, body: JSON.parse(request.body) });
    if (natural.requests.length === 1)
      return {
        ok: false,
        status: 503,
        json: async () => ({
          error: { code: 'VOICE_NETWORK_ERROR', message: '语音服务暂不可用', attempts: 3 },
        }),
      };
    return { ok: true, blob: async () => ({ size: 512, type: 'audio/mpeg' }) };
  };
  const turn = vm.runInContext('aiSpeeches(false,epoch)', context);
  try {
    await until(() => !!vm.runInContext('speechFailure', context));
    assert.equal(vm.runInContext('decisionCalls', context), 1);
    assert.equal(vm.runInContext('game.speeches.length', context), 1);
    assert.match(vm.runInContext("$('voiceStatus').textContent", context), /1 号.*已尝试 3 次/);
    assert.equal(
      vm.runInContext("$('speechRecovery').classList.contains('hidden')", context),
      false,
    );
    vm.runInContext("profiles[0].voiceApiVoice='speaker-b';retryFailedSpeech()", context);
    await until(() => natural.audios.length === 1);
    assert.equal(natural.requests.length, 2);
    assert.equal(natural.requests[0].body.text, natural.requests[1].body.text);
    assert.equal(natural.requests[1].body.voice, 'speaker-b');
    assert.equal(vm.runInContext('decisionCalls', context), 1);
    natural.audios[0].onended();
    await turn;
    assert.equal(vm.runInContext('speechBubble', context), null);
    assert.doesNotMatch(vm.runInContext("$('voiceStatus').textContent", context), /private-key/);
  } finally {
    if (vm.runInContext('speechFailure', context))
      vm.runInContext('continueSpeechWithoutAudio()', context);
    vm.runInContext('reset()', context);
  }
});

test('夜间 API 失败的私有席位与原因不会通过普通观战动态泄露', async () => {
  const { context } = setup();
  vm.runInContext("game.phase='night';setPerspective('public')", context);
  context.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { code: 'AUTH_FAILED', message: '专用接口故障' } }),
  });
  const pending = vm.runInContext("decision(8,'night')", context);
  await until(() => vm.runInContext('!!apiWaiting', context));
  assert.doesNotMatch(vm.runInContext("$('actionPanel').innerHTML", context), /9 号|专用接口故障/);
  vm.runInContext("setPerspective('god');renderAction()", context);
  assert.match(vm.runInContext("$('actionPanel').innerHTML", context), /9 号|专用接口故障/);
  vm.runInContext('reset()', context);
  await pending;
});

test('完整自动对局关键旁白按事件顺序播放，旁白不进入玩家上下文', async () => {
  const { context } = setup();
  prepareAuto(context, 12);
  const seen = [];
  context.capture = (text) => {
    seen.push(text);
    return Promise.resolve(true);
  };
  vm.runInContext(
    'spectatorPrefs.narratorEnabled=true;voiceEnabled=false;speakText=capture;game.random=()=>.9999',
    context,
  );
  await vm.runInContext('start()', context);
  assert.match(seen[0], /随机发牌/);
  assert.match(seen[1], /第 1 夜开始/);
  assert.ok(seen.some((t) => /天亮了/.test(t)));
  assert.ok(seen.some((t) => /开始公开投票/.test(t)));
  assert.match(seen.at(-1), /阵营获胜/);
  assert.equal(seen.length, vm.runInContext('observerEvents.length', context));
  assert.doesNotMatch(
    vm.runInContext('JSON.stringify(game.context(8))', context),
    /守护了|随机发牌完成|夜间角色将依次/,
  );
});

test('实际夜间行动期间只有当前角色睁眼，闭眼不改变Agent上下文，旧旁白不能跨重置恢复', async () => {
  const { context } = setup();
  vm.runInContext(
    "game.phase='night';turnDelay=0;let eyeActions=[];decision=async(id,task,extra)=>{eyeActions.push({id,open:game.players.filter(p=>!eyesClosed(p)).map(p=>p.id),context:game.context(id)});return localDecision(id,task,extra)}",
    context,
  );
  await vm.runInContext('runNight()', context);
  const observations = vm.runInContext('eyeActions', context);
  assert.ok(observations.length > 0);
  for (const step of observations) {
    assert.ok(step.open.includes(step.id));
    assert.equal(
      vm.runInContext(
        'game.players.filter(p=>' +
          JSON.stringify(Array.from(step.open)) +
          '.includes(p.id)).every(p=>p.role===game.players[' +
          step.id +
          '].role)',
        context,
      ),
      true,
    );
    assert.doesNotMatch(JSON.stringify(step.context), /nightAwake|eyeNight|eyeStates/);
  }
  assert.equal(vm.runInContext('nightAwake.length', context), 0);
  vm.runInContext(
    "spectatorPrefs.narratorEnabled=true;let releaseEye;commentaryQueue=[];speakText=()=>new Promise(r=>releaseEye=r);addObserver({kind:'night-cue',private:true,actors:[0],godText:'请睁眼'});let oldEyeFlush=flushCommentary(epoch)",
    context,
  );
  await until(() => vm.runInContext("typeof releaseEye==='function'", context));
  vm.runInContext('reset();releaseEye(true)', context);
  await vm.runInContext('oldEyeFlush', context);
  assert.equal(vm.runInContext('eyeNight||nightAwake.length>0', context), false);
});

test('个人选刀在上帝历史和导出保留，普通观战及实际 Agent 请求不增加观众信息', async () => {
  const { context, requests } = setup(new Map(), false);
  const shown = [];
  context.fetch = async (url, request) => {
    requests.push(JSON.parse(request.body));
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"speakerSeat":1,"speech":"请说明判断依据。"}' } }],
      }),
    };
  };
  context.capture = async (text) => {
    shown.push(text);
    return true;
  };
  vm.runInContext(
    'var productionDecision=decision;game.start();game.players.forEach((p,i)=>p.role=Nightfall.ROLES[6][i]);turnDelay=0;spectatorPrefs.narratorEnabled=true;speakText=capture;decision=async(id)=>id<2?{target:id+4}:id===3?{save:false,poison:null}:{target:0}',
    context,
  );
  await vm.runInContext('runNight()', context);
  assert.match(
    vm.runInContext("$('commentaryList').innerHTML+JSON.stringify(spectatorExport())", context),
    /1 号狼人提议袭击 \d+ 号/,
  );
  vm.runInContext("setPerspective('public')", context);
  assert.doesNotMatch(
    vm.runInContext(
      "$('playersGrid').innerHTML+$('commentaryText').textContent+$('commentaryList').innerHTML+JSON.stringify(spectatorExport())",
      context,
    ),
    /提议袭击|票数相同|wolfChoices|wolf-choice/,
  );
  vm.runInContext(
    "decision=productionDecision;profiles[0].control='api';profiles[0].endpoint='https://chat.test';profiles[0].model='test'",
    context,
  );
  await vm.runInContext("decision(0,'speech')", context);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(
    JSON.stringify(requests[0].messages),
    /wolfChoices|提议袭击|票数相同|godText/,
  );
  const sent = JSON.parse(requests[0].messages.at(-1).content).context;
  assert.ok(sent.privateHistory.some((entry) => entry.type === 'wolf-choice'));
  vm.runInContext("setPerspective('god')", context);
  assert.match(
    vm.runInContext("$('commentaryList').innerHTML", context),
    /1 号狼人提议袭击 \d+ 号/,
  );
});

test('狼人 API 离线停留原行动，恢复后选刀与最终目标一致', async (t) => {
  const h = wolfHarness(t, { size: 6 }),
    { read, groups } = h;
  const running = h.start();
  await until(() => groups.length === 1);
  const first = groups[0].requests[0].action.seat;
  groups[0].error(first, 'UPSTREAM_ERROR');
  await until(() => read('voteBatch?.errorPause===true'));
  assert.equal(read("observerEvents.filter(e=>e.kind==='wolf').length"), 0);
  groups[0].result(groups[0].requests[1].action.seat, 2);
  read('retryVoteBatch()');
  await until(() => groups.length === 2);
  const retry = groups[1].requests.find((request) => request.action.seat === first);
  assert.ok(retry);
  groups[1].result(first, 3);
  const output = await running;
  assert.equal(output[first - 1].target, 2);
  assert.equal(read('paused'), false);
  assert.equal(read('voteBatch'), null);
  assert.equal(groups.length, 2);
});

test('模型上下文容量不足时保留完整输入、暂停并仅在手动重试后重新请求', async (t) => {
  const { context } = setup();
  let n = 0;
  const sent = [];
  t.after(() => vm.runInContext('reset()', context));
  context.fetch = async (url, options) => {
    if (url === '/api/agent-events') return { ok: true };
    sent.push(JSON.parse(options.body));
    n++;
    return n === 1
      ? {
          ok: false,
          status: 400,
          json: async () => ({
            error: {
              code: 'CONTEXT_CAPACITY_EXCEEDED',
              message: '完整对局上下文超过当前模型或接口的容量上限。系统未删减或概括历史信息。',
            },
          }),
        }
      : { ok: true, json: async () => ({ choices: [{ message: { content: '{"target":2}' } }] }) };
  };
  vm.runInContext('busy=true', context);
  const pending = vm.runInContext("decision(8,'vote')", context);
  await until(() => vm.runInContext('!!apiWaiting', context));
  assert.equal(vm.runInContext('paused', context), true);
  assert.equal(vm.runInContext('apiWaiting.code', context), 'CONTEXT_CAPACITY_EXCEEDED');
  assert.match(vm.runInContext('apiWaiting.message', context), /未删减或概括历史信息/);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(n, 1);
  vm.runInContext('retryAPI()', context);
  assert.equal((await pending).target, 1);
  assert.equal(n, 2);
  assert.deepEqual(sent[0].messages, sent[1].messages);
});

test('竖屏真实API断连与恢复立即同步人物和字幕，不重建媒体或重播亮相', async (t) => {
  for (const count of [6, 12]) {
    const { context } = setup(new Map(), false, true, false, true),
      read = (code) => vm.runInContext(code, context);
    t.after(() => read('reset()'));
    read(
      `reset(${count});game.start();game.phase='discussion';activeSeat=0;busy=true;profiles[0].control='api';profiles[0].endpoint='https://example.test/v1/chat/completions';profiles[0].model='test-model';profiles[0].key='test-key';setPortraitMode(true)`,
    );
    let requests = 0;
    context.fetch = async () =>
      ++requests === 1
        ? {
            ok: false,
            status: 503,
            json: async () => ({
              error: { code: 'UPSTREAM_NETWORK_ERROR', message: '服务暂时不可用' },
            }),
          }
        : {
            ok: true,
            json: async () => ({
              choices: [
                { message: { content: '{"speakerSeat":1,"speech":"先听听大家的意见。"}' } },
              ],
            }),
          };
    const focus = read("$('portraitHero').dataset.focus"),
      running = read("decision(0,'speech')");
    await until(() => read('!!apiWaiting'));
    assert.equal(read("$('portraitHeroState').textContent"), '已暂停');
    assert.match(read("$('portraitCaption').textContent"), /1 号的当前行动已暂停，请手动重试/);
    assert.match(read("$('portraitAPIStatus').textContent"), /1号.*已暂停/);
    assert.equal(read("$('portraitAPIBar').classList.contains('waiting')"), true);
    assert.equal(read("$('portraitHero').dataset.focus"), focus);
    read('paused=true;renderAction()');
    assert.equal(read("$('portraitAPIRetry').disabled"), false);
    assert.equal(read("$('portraitHeroState').textContent"), '已暂停');
    read("paused=false;renderAction();handleAPIWaitCommand('retry-api')");
    assert.equal((await running).speech, '先听听大家的意见。');
    assert.equal(requests, 2);
    assert.equal(read('apiWaiting'), null);
    assert.equal(read("$('portraitAPIStatus').textContent"), '接口等待：无');
    assert.equal(read("$('portraitHeroState').textContent"), '思考中');
    assert.doesNotMatch(read("$('portraitCaption').textContent"), /当前行动已暂停/);
    assert.equal(read("$('portraitHero').dataset.focus"), focus);
    assert.equal(read('narration'), null);
    assert.equal(read('speechBubble'), null);
  }
});

test('模拟席位在轮到时计算，写入前文后才提前请求紧邻API席位', async (t) => {
  const h = speechPipeline(t, { actors: [0, 1, 2, 3], api: [0, 2, 3] }),
    { read, chat, playbacks, context } = h;
  context.localTurns = [];
  read(
    'const actualLocalDecision=localStoryDecision;localStoryDecision=(id,task,extra)=>{localTurns.push(id);return actualLocalDecision(id,task,extra)}',
  );
  const running = h.start();
  await until(() => chat.length === 1);
  chat[0].speech('第一位');
  await until(() => playbacks.length === 1);
  assert.equal(chat.length, 1);
  assert.equal(context.localTurns.length, 0);
  playbacks[0].finish();
  await until(() => playbacks.length === 2 && chat.length === 2);
  assert.deepEqual(context.localTurns, [1]);
  assert.equal(JSON.parse(chat[1].body.messages.at(-1).content).context.speeches.at(-1).seat, 2);
  chat[1].speech('第三位');
  await until(() => read('preparedSpeech.status') === 'ready');
  assert.equal(chat.length, 2);
  playbacks[1].finish();
  await until(() => playbacks.length === 3 && chat.length === 3);
  chat[2].speech('第四位');
  await until(() => read('preparedSpeech.status') === 'ready');
  playbacks[2].finish();
  await until(() => playbacks.length === 4);
  playbacks[3].finish();
  await running;
  assert.deepEqual(
    playbacks.map((p) => p.id),
    [0, 1, 2, 3],
  );
});

test('5 号结构化席位错误自动重生成一次，前稿不播出也不传给后置位', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [4, 5] });
  const { read, chat, events, playbacks } = h;
  const running = h.start();
  await until(() => chat.length === 1);
  assert.match(chat[0].body.messages[0].content, /进行白天发言。你的座号是 5 号/);
  chat[0].speech('我6号，先把大家问的接住。', 6);
  await until(() => chat.length === 2);
  assert.equal(read('game.speechHistory.length'), 0);
  assert.equal(playbacks.length, 0);
  assert.notEqual(chat[0].body.requestId, chat[1].body.requestId);
  assert.equal(chat[0].body.messages[1].content, chat[1].body.messages[1].content);
  assert.match(chat[1].body.messages[0].content, /speakerSeat 必须是本人当前整数座号/);
  assert.match(chat[1].body.messages[0].content, /"speakerSeat":5/);
  const { safeEntry } = require('./agent-log.cjs');
  const logged = safeEntry({ ...events[0], event: 'validation_failed' });
  assert.equal(logged.validation.rule, 'SPEAKER_SEAT_MISMATCH');

  const accepted = '6 号刚才说“我6号”，我想核对的是他的投票。';
  chat[1].speech(accepted);
  await until(() => chat.length === 3 && playbacks.length === 1);
  assert.equal(playbacks[0].text, accepted);
  const next = JSON.parse(chat[2].body.messages[1].content).context;
  assert.deepEqual(
    next.speeches.map(({ text }) => text),
    [accepted],
  );
  chat[2].speech('我是6号。');
  playbacks[0].finish();
  await until(() => playbacks.length === 2);
  playbacks[1].finish();
  await running;
  assert.equal(chat.length, 3);
});

test('PK 连续两次结构化席位错误暂停当前席位，手动重试后继续', async (t) => {
  const h = speechPipeline(t, { size: 12, actors: [3, 11], api: [3], pk: true });
  const { read, chat, events, playbacks } = h;
  const running = h.start();
  await until(() => chat.length === 1);
  assert.match(chat[0].body.messages[0].content, /进行 PK 发言。你的座号是 4 号/);
  chat[0].speech('我是１２号。', 12);
  await until(() => chat.length === 2);
  chat[1].speech('我才是十二号。', 12);
  await until(() => read('apiWaiting?.code') === 'INVALID_AGENT_RESPONSE');
  assert.equal(chat.length, 2);
  assert.equal(playbacks.length, 0);
  assert.equal(read('game.speechHistory.length'), 0);
  assert.deepEqual(
    events.map(({ requestId }) => requestId),
    chat.map(({ body }) => body.requestId),
  );

  read('retryAPI()');
  await until(() => chat.length === 3);
  chat[2].speech('4号这两天确实一直关注9号。');
  await until(() => playbacks.length === 1);
  playbacks[0].finish();
  await until(() => playbacks.length === 2);
  playbacks[1].finish();
  await running;
});

test('遗言与次日发言均收到官方票型，且仅守卫能查守护记录', () => {
  const { context } = setup();
  const read = (code) => vm.runInContext(code, context);
  read(`
    reset(12);game.start();
    const secondGameRoles=["狼人","平民","预言家","女巫","平民","守卫","平民","猎人","平民","狼人","狼人","狼人"];
    game.players.forEach((p,i)=>p.role=secondGameRoles[i]);
    const guardSeat=game.players.find(p=>p.role==="守卫").id;
    game.round=3;
    game.resolveNight({[guardSeat]:{target:1}},null);
    for(const id of [0,2,3,5,9,11])game.players[id].alive=false;
    game.openVoting();
    game.resolveVotes({1:4,4:10,6:4,7:4,8:4,10:4});
  `);
  const lastWords = JSON.parse(read('JSON.stringify(buildAgentContext(4,"speech"))'));
  assert.equal(lastWords.lastWords, true);
  assert.deepEqual(
    lastWords.voteHistory[0].ballots.map(({ seat, target }) => [seat, target]),
    [
      [2, 5],
      [5, 11],
      [7, 5],
      [8, 5],
      [9, 5],
      [11, 5],
    ],
  );
  read('game.addLastWord(4,"其他人都投11号。");game.finishLastWords();game.resolveNight({},null)');
  const next = JSON.parse(read('JSON.stringify(buildAgentContext(7,"speech"))'));
  assert.deepEqual(next.voteHistory, lastWords.voteHistory);
  assert.equal(next.speeches.at(-1).text, '其他人都投11号。');
  assert.equal(Object.hasOwn(next, 'guardHistory'), false);
  const guard = JSON.parse(read('JSON.stringify(buildAgentContext(guardSeat,"speech"))'));
  assert.equal(guard.guardHistory[0].target, 2);
  assert.match(
    read(
      'agentMessages(guardSeat,profiles[guardSeat],"speech",buildAgentContext(guardSeat,"speech"))[0].content',
    ),
    /以 context\.guardHistory 为准/,
  );
});

test('非法自投、非PK目标和残缺JSON分别暂停，成功席位保留，错误不会自动重发', async (t) => {
  const h = votingHarness(t, { pk: true }),
    { read, groups } = h;
  const running = h.start();
  await until(() => groups.length === 1);
  groups[0].result(1, 1);
  groups[0].result(3, 6);
  const request = groups[0].requests.find((x) => x.action.seat === 5);
  groups[0].emit({
    type: 'result',
    seat: 5,
    requestId: request.requestId,
    result: { choices: [{ message: { content: '{"target":' } }] },
  });
  groups[0].result(6, 2);
  await until(() => read('voteBatchStatus().failed.length') === 3);
  assert.equal(read('voteBatchStatus().received'), 1);
  assert.equal(groups.length, 1);
  assert.equal(read('Object.keys(votePresentation.votes).length'), 0);
  assert.deepEqual(
    h.events.map((e) => e.code),
    ['INVALID_ACTION', 'INVALID_ACTION', 'INVALID_AGENT_RESPONSE', 'ACTION_VALIDATED'],
  );
  assert.deepEqual(
    h.events.map((e) => e.validation?.rule),
    ['TARGET_NOT_ALLOWED', 'TARGET_NOT_ALLOWED', undefined, undefined],
  );
  assert.deepEqual(
    h.events.slice(0, 2).map((e) => e.validation.targetAllowed),
    [false, false],
  );
  read('retryAPI()');
  await until(() => groups.length === 2);
  assert.deepEqual(
    groups[1].requests.map((x) => x.action.seat),
    [1, 3, 5],
  );
  h.replyAll();
  await running;
});

test('猎人必须明确放弃，普通席位和观战记录均不包含私有结算', () => {
  const { context } = setup();
  const read = (code) => vm.runInContext(code, context);
  prepareAuto(context, 12);
  read(
    `game.start();game.players.forEach((p,i)=>p.role=Nightfall.ROLES[12][i]);game.resolveNight({},6);`,
  );
  for (const reply of ['{}', '{"speech":"我要带走1号"}']) {
    assert.throws(
      () =>
        read(
          `validateAgentDecision(6,'hunter',${JSON.stringify(reply)},buildAgentContext(6,'hunter'))`,
        ),
      (error) => error.code === 'INVALID_ACTION' && error.validation.rule === 'TARGET_REQUIRED',
    );
  }
  assert.equal(
    read(
      `validateAgentDecision(6,'hunter','{"target":null}',buildAgentContext(6,'hunter')).target`,
    ),
    null,
  );
  read("spectatorPrefs.perspective='public'");
  assert.equal(read('spectatorExport().phase'), 'settlement');
  read('game.shoot(null);syncLogs();');
  assert.doesNotMatch(read('JSON.stringify(spectatorExport())'), /猎人出局|放弃开枪|可选择开枪/);
  read("spectatorPrefs.perspective='god'");
  assert.match(read('spectatorExport().log.join(" ")'), /放弃开枪/);
  assert.doesNotMatch(read(`JSON.stringify(game.context(0).publicEvents)`), /猎人|开枪/);
  assert.equal(
    read(
      `observerEvents.filter(e=>/放弃开枪/.test(e.godText)).every(e=>!NightfallObserver.project(e,'public'))`,
    ),
    true,
  );
  assert.match(read(`observerEvents.map(e=>e.godText).join(' ')`), /放弃开枪/);
});

test('狼人实际请求携带被守住的最终刀口，所有行动上下文按角色隔离', async () => {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  prepareAuto(context, 12);
  read(
    'game.start();game.players.forEach((p,i)=>p.role=Nightfall.ROLES[12][i]);game.round=4;game.resolveNight({7:{target:1},5:{poison:3}},1);',
  );
  read(
    'Object.assign(profiles[0],{control:"api",endpoint:"https://example.test/v1",model:"wolf-test"});',
  );
  const requests = [];
  context.fetch = async (url, options) => {
    if (url !== '/api/chat') return { ok: true };
    const body = JSON.parse(options.body);
    requests.push(body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                body.action.task === 'speech'
                  ? JSON.stringify({ speakerSeat: body.action.seat, speech: '我会结合票型判断。' })
                  : '{"target":null}',
            },
          },
        ],
      }),
    };
  };
  for (const task of ['speech', 'vote', 'night']) {
    const outcome = await read('requestAgentDecision(0,' + JSON.stringify(task) + ',{},epoch)');
    assert.equal(outcome.error, undefined);
    const request = requests.at(-1);
    const input = JSON.parse(request.messages[1].content).context;
    assert.deepEqual(input.wolfAttackHistory, [{ round: 4, target: 2 }]);
    assert.match(request.messages[0].content, /以 context\.wolfAttackHistory 为准/);
    assert.match(input.publicEvents.at(-1).text, /4 号玩家昨夜出局/);
    for (const seat of [4, 5, 6, 7, 8, 9, 10, 11]) {
      const other = JSON.parse(
        read('JSON.stringify(buildAgentContext(' + seat + ',' + JSON.stringify(task) + '))'),
      );
      assert.equal(Object.hasOwn(other, 'wolfAttackHistory'), false);
    }
  }
  assert.equal(read('game.wolfAttackHistory.length'), 1);
});

test('猎人错误响应暂停并保留技能，手动重试明确开枪或放弃后正确判胜', async (t) => {
  const cases = [
    ['{}', 'TARGET_REQUIRED', 1],
    ['{"speech":"我要带走1号"}', 'TARGET_REQUIRED', null],
    ['{"target":"1"}', 'TARGET_TYPE', 1],
    ['{"target":false}', 'TARGET_TYPE', null],
    ['{"target":0}', 'TARGET_OUT_OF_RANGE', 1],
    ['{"target":13}', 'TARGET_OUT_OF_RANGE', null],
    ['{"target":7}', 'TARGET_NOT_ALLOWED', 1],
    ['{"target":2}', 'TARGET_NOT_ALLOWED', null],
  ];
  for (const [invalidReply, rule, target] of cases) {
    await t.test(invalidReply, async (t) => {
      const { context } = setup(new Map(), false);
      const read = (code) => vm.runInContext(code, context);
      prepareAuto(context, 12);
      read(
        'game.start();game.players.forEach((p,i)=>{p.role=Nightfall.ROLES[12][i];p.alive=[0,6,8].includes(i)});game.round=2;game.resolveNight({},6);',
      );
      read(
        'Object.assign(profiles[6],{control:"api",endpoint:"https://example.test/v1",model:"hunter-test",connection:"ok"});',
      );
      const requests = [];
      const events = [];
      context.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        if (url === '/api/agent-events') {
          events.push(body);
          return { ok: true };
        }
        assert.equal(url, '/api/chat');
        requests.push(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [
              {
                message: {
                  content: requests.length === 1 ? invalidReply : JSON.stringify({ target }),
                },
              },
            ],
          }),
        };
      };
      const running = read('settleElimination(epoch)');
      t.after(async () => {
        read('reset(12)');
        await running;
      });
      await until(() => read('apiWaiting!==null'));
      assert.equal(read('apiWaiting.code'), 'INVALID_ACTION');
      assert.equal(read('paused'), true);
      assert.equal(read('game.phase'), 'hunter');
      assert.equal(read('game.pendingHunter'), 6);
      assert.equal(read('game.winner'), null);
      assert.equal(read('game.players[0].alive'), true);
      assert.equal(read('game.logs.some(e=>e.kind==="hunter-result")'), false);
      assert.equal(requests.length, 1);
      assert.deepEqual(requests[0].action.allowedTargets, [1, 9]);
      assert.match(requests[0].messages[0].content, /必须明确提供 target 字段/);
      assert.equal(events[0].validation.rule, rule);
      await new Promise(setImmediate);
      assert.equal(requests.length, 1);
      read('retryAPI()');
      await running;
      assert.equal(requests.length, 2);
      assert.equal(read('paused'), false);
      assert.equal(read('game.pendingHunter'), null);
      assert.equal(read('game.winner'), target === null ? '狼人' : '好人');
      assert.equal(read('game.players[0].alive'), target === null);
      await new Promise((resolve) => setTimeout(resolve, 35));
      const validated = events.filter((event) => event.code === 'ACTION_VALIDATED');
      assert.equal(validated.length, 1);
      assert.equal(validated[0].task, 'hunter');
      assert.deepEqual(validated[0].validatedAction, { target });
    });
  }
});

test('狼队首轮选择、确认时看到的队友选择和确认结果完整保留，首次请求隔离未公开选择', async (t) => {
  const h = wolfHarness(t, { size: 6, historyContext: 'recent' });
  const { read, groups } = h;
  const initial = h.start();
  await until(() => groups.length === 1);
  for (const request of groups[0].requests) {
    const sent = JSON.parse(request.messages.at(-1).content).context;
    assert.equal(sent.speeches.length, 130);
    assert.equal(sent.publicEvents.length, 22);
    assert.deepEqual(sent.privateHistory, []);
    assert.equal(sent.firstRoundChoices, undefined);
  }
  groups[0].result(1, 5);
  groups[0].result(2, 6);
  groups[0].close();
  const choices = await initial;
  h.context.confirmationChoices = choices;
  const confirmation = read(
    'collectWolfChoices(game.alive().filter(p=>p.role==="狼人"),epoch,null,confirmationChoices)',
  );
  await until(() => groups.length === 2);
  for (const request of groups[1].requests) {
    const sent = JSON.parse(request.messages.at(-1).content).context;
    assert.equal(sent.privateHistory.length, 2);
    assert.deepEqual(sent.privateHistory[0].data, { target: request.action.seat === 1 ? 5 : 6 });
    assert.deepEqual(sent.privateHistory[1].data.choices, [
      { seat: 1, target: 5 },
      { seat: 2, target: 6 },
    ]);
  }
  groups[1].result(1, 5);
  groups[1].result(2, 5);
  groups[1].close();
  h.context.confirmedChoices = await confirmation;
  read('game.resolveNight(confirmedChoices,4)');
  const memories = JSON.parse(read('JSON.stringify(game.context(0).privateHistory)'));
  assert.deepEqual(
    memories.map((e) => [e.type, e.stage]),
    [
      ['wolf-choice', 'initial'],
      ['wolf-confirmation', 'observation'],
      ['wolf-choice', 'confirmation'],
      ['wolf-result', 'settled'],
    ],
  );
  assert.deepEqual(memories[0].data, { target: 5 });
  assert.deepEqual(memories[2].data, { target: 5 });
  assert.deepEqual(memories[3].data, { target: 5 });
  assert.equal(read('game.context(4).privateHistory.length'), 0);
});

test('人物姓名、性格和幽默档位进入实际 API 发言请求及校验重试', async () => {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  read(
    'game.start();game.phase="discussion";profiles.forEach(p=>Object.assign(p,{control:"api",endpoint:"https://example.test/v1",model:"personality-test"}))',
  );
  const requests = [];
  context.fetch = async (url, options) => {
    if (url === '/api/agent-events') return { ok: true };
    const body = JSON.parse(options.body);
    requests.push(body);
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                speakerSeat: requests.length === 1 ? 6 : body.action.seat,
                speech: '我先听大家说明依据。',
              }),
            },
          },
        ],
      }),
    };
  };
  const first = await read('requestAgentDecision(1,"speech",{},epoch)');
  assert.equal(first.error, undefined);
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.match(request.messages[0].content, /你的姓名：Victor/);
    assert.match(request.messages[0].content, /沉稳克制、逻辑严密、简洁犀利/);
    assert.match(request.messages[0].content, /幽默程度共5档，编号为0—4/);
    const levels = read('HUMOR_LEVELS');
    for (const [index, level] of levels.entries()) {
      assert.ok(
        request.messages[0].content.includes(`${index}档（${level.label}）${level.description}`),
      );
    }
    assert.match(request.messages[0].content, /你当前的幽默程度：1\/4（偶尔调侃）/);
    assert.match(request.messages[0].content, /输出必须是一个合法的 JSON 对象/);
  }
  read('profiles[1].humorLevel=0');
  await read('requestAgentDecision(1,"speech",{},epoch)');
  assert.match(requests.at(-1).messages[0].content, /幽默程度：0\/4（严肃认真）/);
  for (const stage of ['discussion', 'pk', 'lastWords']) {
    read(
      stage === 'lastWords'
        ? 'game.phase="lastWords";game.lastWordsQueue=[2];game.pk=null'
        : 'game.phase="discussion";game.pk=' + (stage === 'pk' ? '[1,2]' : 'null'),
    );
    const result = await read('requestAgentDecision(2,"speech",{},epoch)');
    assert.equal(result.error, undefined);
    const request = requests.at(-1);
    assert.match(request.messages[0].content, /你的姓名：Leo/);
    assert.match(request.messages[0].content, /表达夸张、擅长反问、情绪丰富/);
    assert.match(request.messages[0].content, /幽默程度：4\/4（喜剧拉满）/);
    assert.equal(JSON.parse(request.messages[1].content).context.speechTurn.stage, stage);
  }
});

test('批量行动沿用席位性格与幽默，剧情姓名优先生效且使用统一说明', async (t) => {
  const h = votingHarness(t);
  const { read, groups, context } = h;
  context.storyContext = async (id) => ({
    self: { name: '剧情人物' + (id + 1), personality: '剧情性格' },
  });
  const running = h.start();
  await until(() => groups.length === 1);
  for (const request of groups[0].requests) {
    const seat = request.action.seat;
    const input = JSON.parse(request.messages[1].content).context;
    assert.equal(input.storyUsage, read('agentStoryUsage()'));
    assert.ok(request.messages[0].content.includes('你的姓名：剧情人物' + seat));
    assert.ok(
      request.messages[0].content.includes(read('profiles[' + (seat - 1) + '].personality')),
    );
    assert.ok(
      request.messages[0].content.includes(
        '幽默程度：' + read('profiles[' + (seat - 1) + '].humorLevel') + '/4',
      ),
    );
    groups[0].result(seat, null);
  }
  await running;
});
