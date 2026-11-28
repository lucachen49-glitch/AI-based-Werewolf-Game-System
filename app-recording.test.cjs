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

test('日志按钮按局导出公开记录与含身份的诊断，本地对局在重置后仍可下载', async () => {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  const downloads = [];
  context.Blob = Blob;
  context.downloadGameFile = (blob, filename) => downloads.push({ blob, filename });
  context.fetch = async () => ({ ok: false, status: 404 });
  assert.equal(read("$('downloadPublicLogBtn').disabled"), true);
  read(`
    game.start();
    profiles[0].name='第一位';
    addSpeech(0,'公开发言');
    profiles[0].name='新名字';
    addObserver({round:1,publicText:'公开事件'});
    addObserver({round:1,private:true,godText:'秘密目标'});
    game.endWithoutWinner();
    syncLogs();
    reset();
  `);
  read("$('downloadPublicLogBtn').listeners.click()");
  const exported = JSON.parse(await downloads[0].blob.text());
  assert.equal(exported.phase, 'ended');
  assert.equal(exported.speeches[0].seat, 1);
  assert.equal(exported.speeches[0].name, '第一位');
  assert.doesNotMatch(JSON.stringify(exported), /秘密目标|"roles"/);
  assert.notEqual(exported.gameId, read('gameId'));
  await read("$('downloadGameLogBtn').listeners.click()");
  const diagnostic = JSON.parse(await downloads[1].blob.text());
  assert.equal(diagnostic.gameId, exported.gameId);
  assert.equal(diagnostic.roles.length, 6);
  assert.ok(diagnostic.commentary.some((entry) => entry.text === '秘密目标'));
  assert.ok(diagnostic.commentary.some((entry) => entry.text === '公开事件'));
  context.fetch = async () => ({
    ok: true,
    blob: async () => new Blob(['{"requestId":"test"}\n']),
  });
  await read("$('downloadGameLogBtn').listeners.click()");
  assert.equal(
    JSON.parse((await downloads[2].blob.text()).trim().split('\n')[1]).requestId,
    'test',
  );
  read("game.start();$('downloadPublicLogBtn').listeners.click()");
  assert.equal(JSON.parse(await downloads[3].blob.text()).gameId, read('gameId'));
});

test('终局关闭录屏和共享轨道，提交未结束的台词并按完局保存', async () => {
  const { context } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  prepareAuto(context, 6);
  vm.runInContext(fs.readFileSync('recording.js', 'utf8'), context);
  const calls = [];
  context.capture = (value) => calls.push(value);
  context.navigator = {};
  context.clearInterval = clearInterval;
  context.AbortSignal = AbortSignal;
  context.fetch = async (url, options) => {
    if (options?.body) calls.push({ url, data: JSON.parse(options.body) });
    return { ok: true, json: async () => ({ recordings: [] }) };
  };
  read(`
    activeRecording = {
      id:'local-game', started:Date.now()-1000, queue:Promise.resolve(), count:1,
      transcriptEntries:[{id:'line', startedMs:10, endedMs:0}],
      recorder:{state:'recording',stop(){capture('stop');void finishRecording(activeRecording)}},
      stream:{getTracks:()=>[{stop:()=>capture('track')}]},
      surface:{stop:()=>capture('surface')}
    };
    prepareRecording=async()=>true;
    animateDeal=revealDeal=async()=>true;
    runNight=async()=>{game.endWithoutWinner();syncLogs()};
    flushCommentary=async()=>{};
  `);
  await read('start()');
  await until(() => read('activeRecording===null'));
  assert.equal(read('game.phase'), 'ended');
  assert.deepEqual(
    calls.filter((entry) => typeof entry === 'string'),
    ['stop', 'surface', 'track'],
  );
  assert.equal(
    calls.find((entry) => entry.url?.endsWith('/transcript')).data.entries[0].speechStatus,
    'interrupted',
  );
  assert.deepEqual(calls.find((entry) => entry.url?.endsWith('/finish')).data, {
    complete: true,
    expected: 1,
  });
});

test('剪辑稿只上传待同步条目，失败后保留新版并恢复旧剪辑稿队列', async () => {
  const { context, saved } = setup(new Map(), false);
  const read = (code) => vm.runInContext(code, context);
  vm.runInContext(fs.readFileSync('recording.js', 'utf8'), context);
  context.AbortSignal = AbortSignal;
  const id = '00000000-0000-4000-8000-000000000000';
  const sent = [];
  let offline = false;
  context.fetch = async (_url, options) => {
    const { entries } = JSON.parse(options.body);
    sent.push(entries);
    if (offline) throw Error('offline');
    return { ok: true, json: async () => ({}) };
  };
  context.recordingId = id;
  read(`activeRecording={id:recordingId,transcriptEntries:[]};`);
  const first = read("recordingTranscriptBegin({text:'第一句'})");
  await read('activeRecording.transcriptQueue');
  offline = true;
  context.firstEntry = first;
  read("recordingTranscriptUpdate(firstEntry,{speechStatus:'played'})");
  await read('activeRecording.transcriptQueue');
  assert.match(read('recordingTranscriptStatus(recordingId)'), /1 条剪辑稿待同步/);
  const pending = JSON.parse(saved.get('nightfall-recording-transcript-pending-v1'));
  assert.equal(pending[id].entries[0].syncRevision, 2);
  offline = false;
  await read('recordingFlushPending()');
  read("recordingTranscriptBegin({text:'第二句'})");
  await read('activeRecording.transcriptQueue');
  assert.deepEqual(
    sent.map((entries) => entries.map((entry) => entry.text)),
    [['第一句'], ['第一句'], ['第一句'], ['第二句']],
  );
  const legacy = Array.from({ length: 33 }, (_, i) => ({ id: 'legacy-' + i, text: '旧剪辑稿' }));
  saved.set(
    'nightfall-recording-transcript-pending-v1',
    JSON.stringify({ [id]: { entries: legacy } }),
  );
  await read('recordingFlushPending()');
  assert.deepEqual(
    sent.slice(-2).map((entries) => entries.length),
    [32, 1],
  );
  assert.equal(read('recordingTranscriptStatus(recordingId)'), '');
});

test('实际语音与字幕完整播放，准备请求取消不停止音频且录屏对白按实际播放记录', async (t) => {
  const h = speechPipeline(t, { actors: [0, 1], realPlayback: true }),
    { context, read, chat } = h;
  const audios = installRuleAudio(context),
    speechRequests = [],
    recorded = [],
    finished = [],
    waits = [];
  context.URL = class extends URL {
    static createObjectURL() {
      return 'blob:pipeline-' + speechRequests.length;
    }
    static revokeObjectURL() {}
  };
  const agentFetch = context.fetch;
  context.fetch = async (url, options) => {
    if (url !== '/api/speech') return agentFetch(url, options);
    speechRequests.push(options);
    return { ok: true, blob: async () => ({ size: 512, type: 'audio/mpeg' }) };
  };
  context.recordingTranscriptBegin = (entry) => {
    recorded.push(entry);
    return String(recorded.length);
  };
  context.recordingTranscriptEnd = (id, status) => finished.push({ id, status });
  context.pipelineWait = () => new Promise((resolve) => waits.push(resolve));
  read(
    'voiceEnabled=true;profiles.forEach(p=>{p.voiceProvider="neural";p.voiceMatch="custom"});presentationWait=pipelineWait',
  );
  const running = h.start();
  await until(() => chat.length === 1);
  chat[0].speech('第一句完整的对白');
  await until(() => chat.length === 2 && audios.length === 1 && recorded.length === 1);
  assert.equal(recorded[0].seat, 0);
  assert.equal(speechRequests.length, 1);
  audios[0].duration = 8;
  audios[0].currentTime = 2;
  audios[0].ontimeupdate();
  const caption = read('speechBubble.caption');
  read('togglePause()');
  audios[0].currentTime = 5;
  audios[0].ontimeupdate();
  assert.equal(read('speechBubble.caption'), caption);
  assert.equal(audios[0].pauses, 1);
  read('togglePause();stopAgentWait()');
  await until(() => read('preparedSpeech.status') === 'failed');
  assert.equal(read('paused'), false);
  assert.equal(read('narration.seat'), 0);
  assert.equal(speechRequests[0].signal.aborted, false);
  assert.equal(audios[0].pauses, 1);
  assert.equal(read('transcript.length'), 1);
  assert.equal(recorded.length, 1);
  audios[0].onended();
  await until(() => waits.length === 1);
  assert.equal(read('speechBubble.caption'), '第一句完整的对白');
  waits.shift()(true);
  await until(() => read('!!apiWaiting'));
  assert.equal(read('apiWaiting.id'), 1);
  assert.equal(recorded.length, 1);
  read('retryAPI()');
  await until(() => chat.length === 3);
  chat[2].speech('第二句完整的对白');
  await until(() => audios.length === 2 && recorded.length === 2);
  assert.equal(recorded[1].seat, 1);
  assert.equal(recorded[1].text, '第二句完整的对白');
  audios[1].onended();
  await until(() => waits.length === 1);
  waits.shift()(true);
  await running;
  assert.deepEqual(
    recorded.map((item) => item.seat),
    [0, 1],
  );
  assert.deepEqual(finished, [
    { id: '1', status: 'played' },
    { id: '2', status: 'played' },
  ]);
  assert.equal(chat.length, 3);
  assert.equal(speechRequests.length, 2);
});

test('无声字幕阅读期间提前结果不提前写入录屏对白，结束后才切换席位', async (t) => {
  const h = speechPipeline(t, { actors: [0, 1], realPlayback: true }),
    { context, read, chat } = h;
  const recorded = [],
    finished = [],
    waits = [];
  context.recordingTranscriptBegin = (entry) => {
    recorded.push(entry);
    return String(recorded.length);
  };
  context.recordingTranscriptEnd = (id, status) => finished.push({ id, status });
  context.pipelineWait = (ms, token, valid, replay, progress) =>
    new Promise((resolve) => waits.push({ ms, progress, finish: resolve }));
  read('voiceEnabled=false;presentationWait=pipelineWait');
  const running = h.start();
  await until(() => chat.length === 1);
  chat[0].speech('阅读第一句全文');
  await until(() => chat.length === 2 && waits.length === 1);
  chat[1].speech('阅读第二句全文');
  await until(() => read('preparedSpeech.status') === 'ready');
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].seat, 0);
  waits[0].progress(0.5);
  assert.equal(read('speechBubble.id'), 0);
  waits[0].progress(1);
  assert.equal(read('speechBubble.caption'), '阅读第一句全文');
  waits[0].finish(true);
  await until(() => waits.length === 2);
  assert.equal(recorded.length, 2);
  assert.equal(recorded[1].seat, 1);
  waits[1].finish(true);
  await running;
  assert.deepEqual(finished, [
    { id: '1', status: 'fallback-reading' },
    { id: '2', status: 'fallback-reading' },
  ]);
  assert.equal(chat.length, 2);
});
