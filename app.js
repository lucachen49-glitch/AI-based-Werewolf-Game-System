'use strict';
const Limits = globalThis.NightfallLimits || {
  SPEECH_CHAR_LIMIT: 1400,
  AGENT_OUTPUT_MAX_TOKENS: 25000,
  SPEECH_OUTPUT_MAX_TOKENS: 25000,
  ACTION_OUTPUT_MAX_TOKENS: 25000,
  CONNECTION_TEST_OUTPUT_MAX_TOKENS: 350,
  SPEECH_BROWSER_TIMEOUT_MS: 280000,
  AGENT_BROWSER_TIMEOUT_MS: 185000,
  truncateUnicode: (value, limit = 1400) =>
    Array.from(String(value ?? ''))
      .slice(0, limit)
      .join(''),
  unicodeLength: (value) => Array.from(String(value ?? '')).length,
};
const limitSpeech = (value) => Limits.truncateUnicode(value, Limits.SPEECH_CHAR_LIMIT);
const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const Zodiac = globalThis.NightfallZodiac;
if (!Zodiac && document.body?.classList.contains('zodiac')) {
  throw Error('星座阵容加载失败，请刷新页面重试。');
}
const initialSize = Zodiac ? 12 : 6;
const Avatar = NightfallAvatar;
const AVATARS = Avatar.AVATARS;
const LEGACY_NAMES = [
  '岚',
  '夜莺',
  '白桃',
  '灰塔',
  '阿洛',
  '星野',
  '栗子',
  '白昼',
  '青禾',
  '渡鸦',
  '小满',
  '南枝',
];
const LEGACY_PERSONALITIES = [
  '沉着、有主见，愿意为自己的判断承担风险。',
  '逻辑清晰，习惯对比前后发言。',
  '开朗幽默，擅长用问题试探别人。',
  '谨慎内敛，关注每一处细节。',
  '勇敢直接，总能提出不同的观点。',
  '温柔坚定，善于倾听并总结信息。',
];
const NAMES = [
  '唐小梨',
  'Victor',
  'Leo',
  '苏晚晴',
  'Iris',
  '周小满',
  '顾知行',
  'Felix',
  '江燃',
  'Claire',
  '陆不凡',
  'Sunny',
];
const PERSONALITY_PRESETS = [
  {
    id: 'fiery',
    label: '暴躁甜妹',
    description:
      '急性子、直球追问、嘴硬心软。说话利落，遇到含糊的逻辑会立即追问，确认误解后也愿意坦率改口。',
  },
  {
    id: 'strategist',
    label: '冷面军师',
    description:
      '沉稳克制、逻辑严密、简洁犀利。习惯先列依据再给结论，善于发现前后矛盾，很少情绪化站队。',
  },
  {
    id: 'dramatic',
    label: '戏精少爷',
    description:
      '表达夸张、擅长反问、情绪丰富。喜欢把推理讲得有戏剧感，受到质疑时会生动回应，同时交代自己的判断依据。',
  },
  {
    id: 'social',
    label: '吃瓜掌柜',
    description:
      '热情健谈、善于倾听、擅长串联观点。喜欢回应其他玩家，把零散信息整理清楚，再用亲切自然的口吻提出疑问。',
  },
  {
    id: 'sharp',
    label: '毒舌学霸',
    description:
      '敏锐挑剔、重视证据、表达犀利。对推理漏洞一针见血，评论围绕当轮观点展开，也会承认他人的合理解释。',
  },
  {
    id: 'relaxed',
    label: '佛系锦鲤',
    description:
      '松弛乐观、温和坚定、善于化解紧张。面对争论先耐心梳理信息，以轻松从容的口吻表达独立判断。',
  },
  {
    id: 'meticulous',
    label: '较真老干部',
    description:
      '严谨认真、重视发言顺序与细节。喜欢逐项核对公开信息，明确区分事实和推测，表达有条理，表态慎重。',
  },
  {
    id: 'curious',
    label: '脑洞侦探',
    description:
      '好奇多问、善于联想、主动求证。会提出多种可能，再结合真实记录逐一核对，善于用问题推动讨论。',
  },
  {
    id: 'bold',
    label: '热血大侠',
    description:
      '豪爽果断、敢于表态、愿意承担判断责任。说话直接有力量，愿意为有依据的观点据理力争，发现新证据时及时调整。',
  },
  {
    id: 'composed',
    label: '淡定茶姐',
    description:
      '温柔从容、善于总结、绵里藏针。语气平和却能抓住关键，用简洁追问指出逻辑空白，不轻易被情绪带动。',
  },
  {
    id: 'skeptic',
    label: '反骨嘴替',
    description:
      '独立判断、敢于质疑、擅长犀利反问。会检查多数人的共识是否有依据，指出随大流的问题，也能清楚说明自己的立场。',
  },
  {
    id: 'upbeat',
    label: '社牛气氛组',
    description:
      '活泼外向、互动积极、善用自嘲。喜欢接住其他玩家的话题，让讨论有来有回，并在活跃气氛后给出明确判断。',
  },
];
const PERSONALITIES = PERSONALITY_PRESETS.map((preset) => preset.description);
const DEFAULT_HUMOR_LEVELS = [3, 1, 4, 3, 2, 2, 0, 2, 1, 1, 3, 4];
const HUMOR_LEVELS = [
  { label: '严肃认真', description: '专注清晰推理，表达克制，避免主动开玩笑。' },
  { label: '偶尔调侃', description: '以推理为主，合适时加一句轻微调侃或冷幽默。' },
  { label: '轻松幽默', description: '自然融入贴合局面的比喻、自嘲或接梗，让分析轻松易懂。' },
  { label: '段子选手', description: '较多使用机智吐槽、趣味比喻和互动接梗，随后说清判断依据。' },
  {
    label: '喜剧拉满',
    description: '积极使用夸张表达、反差、自嘲和连续接梗，保持内容紧扣本轮局势与推理。',
  },
];
const BOARDS = {
  6: {
    title: '经典 6 人局',
    roles: ['狼人 × 2', '预言家 × 1', '女巫 × 1', '平民 × 2'],
    note: '2 狼 · 2 神 · 2 民，轻量入门。',
  },
  12: {
    title: Zodiac ? '十二星座狼人杀' : '守卫猎人 12 人局',
    roles: ['狼人 × 4', '预言家 × 1', '女巫 × 1', '猎人 × 1', '守卫 × 1', '平民 × 4'],
    note: '4 狼 · 4 神 · 4 民，无警长标准局。',
  },
};
const Voices = NightfallVoices;
const Manor = NightfallManor,
  failedPortraits = new Set();
const PROFILE_STORAGE_KEY = 'nightfall-profiles-v1',
  PROFILE_SAVED_AT_KEY = 'nightfall-profiles-saved-at-v1';

let apiWaiting = null,
  apiWake = null,
  agentPending = null,
  agentRequestSequence = 0,
  watchRecordBefore = null,
  preparedSpeech = null,
  voteBatch = null;
const decisionConfigs = new WeakMap(),
  decisionAttempts = new WeakMap(),
  preparedNightActions = new Map();
let profiles = loadProfiles();
const agentLatencies = new WeakMap();
let agentUsage = new Map(),
  hostDiagnostics = false;
let game = new Nightfall.Game(initialSize),
  gameId = newGameId(),
  size = initialSize,
  view = 'table',
  ruleSize = initialSize,
  busy = false,
  epoch = 0,
  logCursor = 0,
  selectedAgent = 0,
  draftAvatar = '',
  lastFocus = null,
  lastConnectionTest = null;
let feed = [],
  transcript = [],
  toastTimer,
  activeRequest = null,
  activeRequestControllers = new Set();
let paused = false,
  stalemateRound = null,
  activeSeat = null,
  actionText = '',
  autoTask = null,
  runError = '',
  turnDelay = 1200,
  waitTimer = null,
  waitResolve = null;
let voiceEnabled = false,
  narration = null,
  voiceMessage = '',
  speechFailure = null,
  watchMode = false,
  nativeWatch = false,
  fullscreenPending = false,
  rulesIntroSize = initialSize,
  rulesFocus = null;
let connectionBatch = null,
  connectionTests = 0;

const phaseLabels = {
  lobby: '准备 · 等待入座',
  night: '夜晚 · 秘密行动',
  discussion: '白天 · 轮流发言',
  voting: '白天 · 公开投票',
  hunter: '出局结算',
  settlement: '出局结算',
  lastWords: '出局遗言',
  ended: '终局 · 身份揭晓',
};

let agentPersistenceRevision = 0,
  agentConfigSyncChain = Promise.resolve();

// When the local service is reachable it keeps the DPAPI-encrypted secrets; the browser copy never stores keys.

// Newer browser data wins, but keys now live only in the local service: reuse its stored secrets,
// and rewrite legacy plaintext browser copies only after the service confirms the save.

const voicePreviewTexts = {
  analysis: '我把前后两轮的发言对了一遍。现在还不能确定身份，我们先看理由，再看票型。',
  question: '等一下，你刚才的说法和上一轮不一样吧？为什么突然改票？我想听听你的解释。',
  defense: '我理解大家在怀疑我，但请先听我把话说完。我没有拿到查验信息，这一票是根据发言判断的。',
};

document.querySelectorAll('.room-option').forEach((b) =>
  b.addEventListener('click', () => {
    if (+b.dataset.room !== size) requestReset(+b.dataset.room);
  }),
);
document
  .querySelectorAll('.nav-item[data-view]')
  .forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
document.querySelectorAll('.rule-mode').forEach((b) =>
  b.addEventListener('click', () => {
    if (narration?.kind === 'rules') stopNarration();
    ruleSize = +b.dataset.rule;
    renderRules();
  }),
);
$('fullscreenBtn').addEventListener('click', toggleFullscreen);
$('voiceBtn').addEventListener('click', toggleDialogueVoice);
$('speechRetryBtn').addEventListener('click', retryFailedSpeech);
$('speechSkipBtn').addEventListener('click', continueSpeechWithoutAudio);
$('ruleIntroBtn').addEventListener('click', openRulesIntro);
$('readRulesBtn').addEventListener('click', () => readRules(ruleSize));
$('modalReadRulesBtn').addEventListener('click', () => readRules(rulesIntroSize));
$('closeRulesIntro').addEventListener('click', closeRulesIntro);
$('returnToTableBtn').addEventListener('click', closeRulesIntro);
$('rulesBackdrop').addEventListener('click', (e) => {
  if (e.target === $('rulesBackdrop')) closeRulesIntro();
});
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && nativeWatch) {
    nativeWatch = false;
    setWatchMode(false);
  }
});
document.addEventListener('keydown', (e) => {
  if (!$('rulesBackdrop').classList.contains('hidden')) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeRulesIntro();
    }
    if (e.key === 'Tab') {
      const first = $('closeRulesIntro'),
        last = $('returnToTableBtn');
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    return;
  }
  if (e.key === 'Escape' && watchMode && !document.fullscreenElement) void toggleFullscreen();
});
$('startBtn').addEventListener('click', () =>
  typeof requestGameStart === 'function' ? requestGameStart(false) : start(),
);
$('pauseBtn').addEventListener('click', togglePause);
$('endStalemateBtn').addEventListener('click', endStalemate);
$('speedInput').addEventListener('change', () => {
  turnDelay = Number($('speedInput').value);
});
$('resetBtn').addEventListener('click', () => requestReset());
$('actionPanel').addEventListener('click', (e) => {
  const command = e.target.closest('[data-command]')?.dataset.command;
  if (command === 'agents') switchView('agents');
  handleAPIWaitCommand(command);
});
$('playersGrid').addEventListener('click', (e) => {
  const replay = e.target.closest('[data-replay]');
  if (replay) {
    void replaySpeech(+replay.dataset.replay);
    return;
  }
  const button = e.target.closest('.seat-profile,.manor-art-button')?.closest('[data-player]');
  if (!button) return;
  const id = +button.dataset.player;
  recordSeat = String(id);
  recordTab = 'speeches';
  spectatorPrefs.railOpen = true;
  Object.assign(recordScroll.speeches, { top: 0, bottom: true, seen: 0 });
  saveSpectatorPrefs();
  renderTranscript();
  renderSpectator();
});
$('agentGrid').addEventListener('click', (e) => {
  const id = e.target.closest('[data-agent]')?.dataset.agent;
  if (id !== undefined) openAgent(+id);
});
$('profileBtn').addEventListener('click', () => openAgent(0));
$('voiceProviderInput').addEventListener('change', updateVoiceForm);
$('voicePreviewBtn').addEventListener('click', previewVoice);
$('modalClose').addEventListener('click', closeModal);
$('modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('modalBackdrop')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if ($('modalBackdrop').classList.contains('hidden')) return;
  if (e.key === 'Escape') closeModal();
  if (e.key === 'Tab') {
    const items = [
      ...document.querySelectorAll('.modal button,.modal input,.modal select,.modal textarea'),
    ].filter((x) => !x.disabled);
    const first = items[0],
      last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});
$('avatarPicker').addEventListener('click', (e) => {
  const a = e.target.closest('[data-avatar]')?.dataset.avatar;
  if (a) {
    draftAvatar = a;
    renderAvatarPicker();
  }
});
$('avatarUpload').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
    toast('请选择不大于 1MB 的 PNG、JPG 或 WebP 图片');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    if (!Avatar.valid(reader.result)) {
      toast('请选择不大于 1MB 的 PNG、JPG 或 WebP 图片');
      e.target.value = '';
      return;
    }
    draftAvatar = reader.result;
    renderAvatarPicker();
  };
  reader.readAsDataURL(file);
});
$('personalityPresetInput').addEventListener('change', applyPersonalityPreset);
$('personalityInput').addEventListener('input', () => {
  $('personalityPresetInput').value = 'custom';
});
$('humorLevelInput').addEventListener('input', updateHumorLevel);
$('saveAgent').addEventListener('click', saveAgent);
$('testConnection').addEventListener('click', () => testConnection());
$('testAllBtn').addEventListener('click', testAll);
$('saveAllAgents').addEventListener('click', () => {
  if (persist(true)) toast('全部配置已保存；勾选记住的密钥将在本机游戏服务加密保存');
});
$('showKey').addEventListener('click', () => {
  const hidden = $('keyInput').type === 'password';
  $('keyInput').type = hidden ? 'text' : 'password';
  $('showKey').textContent = hidden ? '隐藏' : '显示';
});
$('endpointInput').addEventListener('change', () => updateCredentialInput('agent'));
$('voiceEndpointInput').addEventListener('change', () => updateCredentialInput('voice'));
$('copyRoomBtn').textContent = '↗ 导出对局记录';
$('copyRoomBtn').addEventListener('click', () => {
  const data = spectatorExport();
  const a = document.createElement('a'),
    url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
  a.href = url;
  a.download = '十二星座狼人杀-对局记录.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('对局记录已导出，不包含密钥');
});
function downloadGameFile(blob, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const lastGameLogsKey = 'nightfall-last-completed-game-v1';
let lastGameLogs = null;
try {
  const saved = JSON.parse(sessionStorage.getItem(lastGameLogsKey));
  if (saved?.public?.gameId && saved.public.gameId === saved.god?.gameId) lastGameLogs = saved;
} catch {}

function gameLogForDownload(perspective) {
  if (game.phase === 'lobby') return lastGameLogs?.[perspective];
  const snapshot = spectatorExport(perspective);
  if (perspective === 'public') delete snapshot.roles;
  return snapshot;
}

const pendingGameLogsKey = 'nightfall-pending-game-logs-v1';
const pendingGameLogs = new Map();
const savingGameLogs = new Map();
const savedGameLogs = new Set();
try {
  const pending = JSON.parse(sessionStorage.getItem(pendingGameLogsKey));
  if (Array.isArray(pending))
    for (const entry of pending) {
      if (
        entry &&
        typeof entry.gameId === 'string' &&
        /^[a-zA-Z0-9_-]{1,80}$/.test(entry.gameId) &&
        entry.snapshot?.phase === 'ended'
      )
        pendingGameLogs.set(entry.gameId, entry);
    }
} catch {}
function cachePendingGameLogs() {
  try {
    sessionStorage.setItem(pendingGameLogsKey, JSON.stringify([...pendingGameLogs.values()]));
  } catch {
    /* The in-memory copy remains available for another save attempt. */
  }
}
function saveCompletedGame(entry) {
  if (savedGameLogs.has(entry.gameId)) return Promise.resolve(true);
  if (savingGameLogs.has(entry.gameId)) return savingGameLogs.get(entry.gameId);
  pendingGameLogs.set(entry.gameId, entry);
  cachePendingGameLogs();
  const saving = (async () => {
    for (const delay of [0, 1000, 3000]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch('/api/game-logs/' + encodeURIComponent(entry.gameId), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Nightfall-Diagnostics': 'host' },
          body: JSON.stringify(entry),
          signal: controller.signal,
        });
        if (!response.ok) throw Error('终局日志保存失败');
        savedGameLogs.add(entry.gameId);
        pendingGameLogs.delete(entry.gameId);
        cachePendingGameLogs();
        return true;
      } catch {
        /* Retry the frozen snapshot, including after a game reset. */
      } finally {
        clearTimeout(timer);
      }
    }
    toast('终局日志保存失败，已保留待保存快照，返回大厅或下载诊断时将重试。');
    return false;
  })();
  savingGameLogs.set(entry.gameId, saving);
  void saving.finally(() => savingGameLogs.delete(entry.gameId));
  return saving;
}
function retryPendingGameLogs() {
  return Promise.all([...pendingGameLogs.values()].map(saveCompletedGame));
}
function completedGameEntry() {
  return JSON.parse(
    JSON.stringify({
      gameId,
      snapshot: {
        version: 1,
        phase: game.phase,
        round: game.round,
        winner: game.winner,
        players: game.players.map((player) => ({
          seat: player.id + 1,
          role: player.role,
          alive: player.alive,
          ...(player.cause ? { cause: player.cause } : {}),
        })),
        logs: game.logs,
        voteHistory: game.voteHistory,
        speechHistory: game.speechHistory,
        privateHistory: game.players.map((player) => ({
          seat: player.id + 1,
          entries: game.privateHistory?.[player.id] || [],
        })),
      },
    }),
  );
}

function rememberCompletedGame() {
  if (game.phase !== 'ended') return;
  void saveCompletedGame(completedGameEntry());
  lastGameLogs = { public: gameLogForDownload('public'), god: gameLogForDownload('god') };
  try {
    sessionStorage.setItem(lastGameLogsKey, JSON.stringify(lastGameLogs));
  } catch {
    // Keep the current tab's in-memory copy if the storage quota is exhausted.
    try {
      sessionStorage.removeItem(lastGameLogsKey);
    } catch {}
  }
}
$('downloadPublicLogBtn')?.addEventListener('click', () => {
  const data = gameLogForDownload('public');
  if (!data) return;
  downloadGameFile(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    `十二星座狼人杀-${data.gameId}-公开对局日志.json`,
  );
});
$('downloadGameLogBtn')?.addEventListener('click', async () => {
  if (spectatorPrefs.perspective !== 'god') return;
  const snapshot = gameLogForDownload('god');
  if (!snapshot) return;
  await retryPendingGameLogs();
  const requestedGame = snapshot.gameId;
  const parts = [JSON.stringify({ type: 'game', ...snapshot }) + '\n'];
  try {
    const url = `/api/game-logs/${encodeURIComponent(requestedGame)}`;
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { 'X-Nightfall-Diagnostics': 'host' },
    });
    if (response.ok) parts.push(await response.blob());
    else if (response.status !== 404) throw Error('Agent 日志读取失败');
  } catch {
    toast('已保留对局诊断，Agent 请求日志暂时不可读取。');
  }
  const currentGame = game.phase === 'lobby' ? lastGameLogs?.god.gameId : gameId;
  if (spectatorPrefs.perspective === 'god' && currentGame === requestedGame)
    downloadGameFile(
      new Blob(parts, { type: 'application/x-ndjson' }),
      `十二星座狼人杀-${requestedGame}-主持人诊断.jsonl`,
    );
});
$('musicBtn').addEventListener('click', toggleMusic);
$('musicVolume').addEventListener('input', () => {
  music?.setVolume(Number($('musicVolume').value) / 100);
  renderMusicControls();
});
$('soundBtn').addEventListener('click', toggleEffects);
$('effectsBtn').addEventListener('click', toggleEffects);
$('effectsVolume').addEventListener('input', () => {
  effects?.setVolume(Number($('effectsVolume').value) / 100);
  renderEffectsControls();
});

const tips = [
  '观察同一名玩家前后两轮的观点有没有变化，通常比只听一句话更有用。',
  '女巫每晚只能用一瓶药，解药和毒药都只有一次。',
  '点击人物查看其完整发言；收起记录可获得更宽的圆桌视野。',
  '星座和人物跟随席位，狼人杀身份每局重新随机分配。',
];
let tip = 0;
$('closeTip').textContent = '↻';
$('closeTip').title = '换一条提示';
$('closeTip').addEventListener('click', () => {
  $('tipText').textContent = tips[++tip % tips.length];
});
$('manorPortraitInput').addEventListener('change', () => {
  renderManorPreview();
  updateVoiceMatch();
});
$('voiceMatchInput').addEventListener('change', updateVoiceForm);
document.addEventListener(
  'error',
  (e) => {
    const img = e.target,
      id = img?.dataset?.portrait;
    if (img?.dataset?.eyePortrait) {
      failedEyePortraits.add(img.dataset.eyePortrait);
      img.style.display = 'none';
      return;
    }
    if (id && (Zodiac || Manor.imagePath(id)) && !failedPortraits.has(id)) {
      failedPortraits.add(id);
      renderPlayers();
      renderTranscript();
    } else if (img?.dataset?.manorAsset) {
      img.classList.add('asset-failed');
    }
  },
  true,
);
for (const img of document.querySelectorAll('img[data-manor-asset]'))
  if (img.complete && !img.naturalWidth) img.classList.add('asset-failed');
initSpectator();
if (typeof initPortrait === 'function') initPortrait();
reset();
void retryPendingGameLogs();
if (typeof initStory === 'function') initStory();
if (typeof initRecording === 'function') initRecording();
if (typeof initStudio === 'function') initStudio();
if (typeof initLibrary === 'function') initLibrary();
if (typeof initProductionStudio === 'function') initProductionStudio();
void restoreAgentProfiles();
