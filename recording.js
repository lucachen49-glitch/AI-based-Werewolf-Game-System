/* The recorder captures the same portrait element that the game renders. */
let activeRecording = null,
  recordingPreparing = false,
  recordingConfigPause = null,
  recordingNotice = '';
let autoRecording = false, recordingReplay = null;
const removedRecordings = new Set();
const recordingTranscriptPendingKey = 'nightfall-recording-transcript-pending-v1';
const recordingTranscriptOutbox = new Map();
const recordingTranscriptUploads = new Map();
const recordingTranscriptBatchSize = 32;
function recordingContentSpec() {
  const value =
    globalThis.NightfallContentSpec ||
    globalThis.contentSpec ||
    (typeof spectatorPrefs === 'object' && spectatorPrefs ? spectatorPrefs.contentSpec : null) ||
    typeof document !== 'undefined'
      ? {
          target_platform: document.getElementById('targetPlatformInput')?.value,
          content_mode: document.getElementById('contentModeInput')?.value,
        }
      : {};
  const target = String(value.target_platform || value.targetPlatform || '').trim();
  const mode = String(value.content_mode || value.contentMode || '').trim();
  const currentGameId = typeof gameId === 'string' ? gameId : '';
  const source = String(value.source_version || value.sourceVersion || currentGameId || '').trim();
  if (!target || !mode || !source) return {};
  return {
    target_platform: target,
    content_mode: mode,
    source_version: source,
    ...(value.frame_version ? { frame_version: String(value.frame_version) } : {}),
    ...(value.caption_version ? { caption_version: String(value.caption_version) } : {}),
    ...(value.title_version ? { title_version: String(value.title_version) } : {}),
    ...(value.review_status ? { review_status: String(value.review_status) } : {}),
  };
}
function recordingTimelineNow(session = activeRecording) {
  if (!session) return 0;
  const pause = Number(session.pausedMs) || 0;
  const livePause = session.timelinePausedAt ? Date.now() - session.timelinePausedAt : 0;
  return Math.max(0, Date.now() - session.started - pause - livePause);
}
function recordingSetPauseReason(reason, value) {
  const session = activeRecording;
  if (!session || !reason) return;
  if (!session.pauseReasons) session.pauseReasons = new Set();
  const had = session.pauseReasons.has(reason);
  if (value && !had) {
    if (!session.pauseReasons.size) {
      if (session.recorder?.state === 'recording') session.recorder.pause();
      session.timelinePausedAt = Date.now();
    }
    session.pauseReasons.add(reason);
  } else if (!value && had) {
    session.pauseReasons.delete(reason);
    if (!session.pauseReasons.size && session.timelinePausedAt) {
      try { session.surface?.validate?.(); } catch (error) {
        session.failed=true; stopRecording(false); recordingStatus(error.message,{sticky:true});return;
      }
      if (session.recorder?.state === 'paused') session.recorder.resume();
      session.pausedMs = (Number(session.pausedMs) || 0) + Date.now() - session.timelinePausedAt;
      session.timelinePausedAt = 0;
    }
  }
  session.pausedAt = session.timelinePausedAt || 0;
}
function recordingTranscriptPending() {
  try {
    const value = JSON.parse(localStorage.getItem(recordingTranscriptPendingKey) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}
function recordingTranscriptChanges(id) {
  const saved = recordingTranscriptPending()[id]?.entries;
  const entries = new Map(
    (Array.isArray(saved) ? saved : [])
      .filter((entry) => typeof entry?.id === 'string' && entry.id)
      .map((entry) => [entry.id, entry]),
  );
  for (const [key, entry] of recordingTranscriptOutbox.get(id) || []) {
    if ((entries.get(key)?.syncRevision || 0) <= (entry.syncRevision || 0)) entries.set(key, entry);
  }
  return entries;
}
function recordingTranscriptSavePending(id, entries) {
  try {
    const pending = recordingTranscriptPending();
    if (entries.size) pending[id] = { recordingId: id, entries: [...entries.values()] };
    else delete pending[id];
    localStorage.setItem(recordingTranscriptPendingKey, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}
function recordingTranscriptSync(id) {
  if (removedRecordings.has(id)) return Promise.resolve();
  const current = recordingTranscriptUploads.get(id);
  if (current) return current;
  const changes = recordingTranscriptChanges(id);
  if (!changes.size) return Promise.resolve();
  const upload = (async () => {
    let queued = changes;
    while (queued.size && !removedRecordings.has(id)) {
      const batch = [...queued.values()].slice(0, recordingTranscriptBatchSize);
      await recordingRequest('/api/recordings/' + id + '/transcript', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({ recordingId: id, entries: batch }),
      });
      if (removedRecordings.has(id)) return;
      queued = recordingTranscriptChanges(id);
      for (const entry of batch)
        if (JSON.stringify(queued.get(entry.id)) === JSON.stringify(entry)) queued.delete(entry.id);
      if (queued.size) recordingTranscriptOutbox.set(id, queued);
      else recordingTranscriptOutbox.delete(id);
      if (!recordingTranscriptSavePending(id, queued) && !recordingTranscriptOutbox.has(id)) break;
    }
  })()
    .catch(() => {})
    .finally(() => recordingTranscriptUploads.delete(id));
  recordingTranscriptUploads.set(id, upload);
  return upload;
}
function recordingTranscriptUpload(session, changed) {
  if (removedRecordings.has(session.id)) return;
  const queued = recordingTranscriptChanges(session.id);
  for (const entry of changed) {
    entry.syncRevision = (entry.syncRevision || 0) + 1;
    queued.set(entry.id, {
      ...entry,
      ...(entry.captionPages ? { captionPages: entry.captionPages.map((p) => ({ ...p })) } : {}),
    });
  }
  if (queued.size) {
    recordingTranscriptOutbox.set(session.id, queued);
    recordingTranscriptSavePending(session.id, queued);
    session.transcriptQueue = recordingTranscriptSync(session.id);
  }
}
function recordingTranscriptBegin(meta = {}) {
  const session = activeRecording;
  if (!session || session.stopping) return null;
  const text = String(meta.text ?? '').trim();
  if (!text) return null;
  const id = globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : 'entry-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const entry = {
    id,
    sequence: session.transcriptEntries.length,
    kind: meta.kind === 'commentary' ? 'commentary' : 'dialogue',
    seat: Number.isInteger(meta.seat) ? meta.seat : null,
    name: String(meta.name || ''),
    round: Number.isInteger(meta.round)
      ? meta.round
      : typeof game !== 'undefined' && Number.isInteger(game.round)
        ? game.round
        : null,
    phase: String(
      meta.phase ||
        (typeof game !== 'undefined' &&
          (typeof publicSettlement === 'function' && publicSettlement()
            ? 'settlement'
            : game.phase)) ||
        '',
    ),
    text,
    spokenText: String(meta.spokenText || text),
    audioMode: meta.audioMode === 'caption_only' ? 'caption_only' : 'voice',
    ...(typeof meta.characterId === 'string' && meta.characterId
      ? { characterId: meta.characterId.slice(0, 120) }
      : {}),
    ...(globalThis.NightfallZodiac
      ? {
          eventKind: meta.kind === 'commentary' ? meta.eventKind : 'dialogue',
          eligibleVoters: meta.eligibleVoters,
          pkCandidates: meta.pkCandidates,
          stage: meta.stage,
          voter: meta.voter,
          target: meta.target,
          revealedRoles: meta.revealedRoles,
        }
      : {}),
    startedMs: recordingTimelineNow(session),
    endedMs: 0,
    durationMs: 0,
    voiceProvider: String(meta.voiceProvider || ''),
    voice: String(meta.voice || ''),
    voiceModel: String(meta.voiceModel || ''),
    modelRequested: String(meta.modelRequested || meta.voiceModel || ''),
    modelSelected: String(meta.modelSelected || meta.voiceModel || ''),
    fallbackReason: String(meta.fallbackReason || ''),
    speechStatus: String(meta.speechStatus || 'playing'),
    attempts: Number.isInteger(meta.attempts) && meta.attempts > 0 ? meta.attempts : 1,
    pausedMs: 0,
  };
  session.transcriptEntries.push(entry);
  recordingTranscriptUpload(session, [entry]);
  return id;
}
function recordingTranscriptCaption(id, frame) {
  const session = activeRecording;
  const entry = session?.transcriptEntries.find((item) => item.id === id);
  if (
    !entry ||
    entry.endedMs ||
    session.stopping ||
    session.timelinePausedAt ||
    !Number.isInteger(frame.start) ||
    !Number.isInteger(frame.end) ||
    !frame.text ||
    frame.start < 0 ||
    frame.end > entry.text.length ||
    !entry.text.slice(frame.start, frame.end).startsWith(frame.text)
  )
    return;
  const pages = entry.captionPages || (entry.captionPages = []);
  const previous = pages.at(-1);
  const now = recordingTimelineNow(session);
  const end = frame.start + frame.text.length;
  if (previous?.start === frame.start) {
    if (end < previous.end) return;
    Object.assign(previous, { text: frame.text, end, lastMs: now });
    return;
  }
  if (previous && previous.end > frame.start) return;
  if (previous) previous.lastMs = now;
  pages.push({ start: frame.start, end, text: frame.text, firstMs: now, lastMs: now });
  // Page changes and transcript end flush the accumulated evidence together.
  recordingTranscriptUpload(session, [entry]);
}
function recordingTranscriptUpdate(id, patch = {}) {
  const session = activeRecording;
  if (!session || !id) return;
  const entry = session.transcriptEntries.find((item) => item.id === id);
  if (!entry) return;
  Object.assign(entry, patch);
  if (Number.isFinite(entry.endedMs))
    entry.durationMs = Math.max(0, entry.endedMs - entry.startedMs);
  recordingTranscriptUpload(session, [entry]);
}
function recordingTranscriptEnd(id, status = 'played') {
  const session = activeRecording;
  if (!session || !id) return;
  const entry = session.transcriptEntries.find((item) => item.id === id);
  if (!entry) return;
  if (entry.endedMs) return;
  const ended = recordingTimelineNow(session);
  const page = entry.captionPages?.at(-1);
  if (page) page.lastMs = ended;
  recordingTranscriptUpdate(id, {
    endedMs: Math.max(entry.startedMs, ended),
    durationMs: Math.max(0, ended - entry.startedMs),
    speechStatus: status,
    pausedMs: Number(session.pausedMs) || 0,
  });
}
function recordingTranscriptFinalize(session) {
  if (!session) return;
  const ended = recordingTimelineNow(session);
  const changed = [];
  for (const entry of session.transcriptEntries) {
    if (!entry.endedMs) {
      entry.endedMs = Math.max(entry.startedMs, ended);
      entry.durationMs = entry.endedMs - entry.startedMs;
      entry.speechStatus = 'interrupted';
      const page = entry.captionPages?.at(-1);
      if (page) page.lastMs = entry.endedMs;
      changed.push(entry);
    }
  }
  if (changed.length) recordingTranscriptUpload(session, changed);
}
function recordingTranscriptPendingIds() {
  const ids = new Set([
    ...Object.keys(recordingTranscriptPending()),
    ...recordingTranscriptOutbox.keys(),
  ]);
  return [...ids].filter((id) => /^[a-f0-9-]{36}$/.test(id));
}
function recordingFlushPending() {
  return Promise.all(recordingTranscriptPendingIds().map(recordingTranscriptSync));
}
function recordingTranscriptStatus(id) {
  const count = recordingTranscriptChanges(id).size;
  return count ? ' · ' + count + ' 条剪辑稿待同步' : '';
}
function recordingSupported() {
  return !!(
    navigator.mediaDevices?.getDisplayMedia &&
    globalThis.MediaRecorder &&
    (globalThis.CropTarget || globalThis.RestrictionTarget) &&
    navigator.mediaDevices.setCaptureHandleConfig
  );
}
function recordingStatus(text, options = {}) {
  if (options.sticky) recordingNotice = text;
  const node = document.getElementById('recordingStatus');
  if (node) node.textContent = text;
}
function recordingClearNotice() {
  recordingNotice = '';
}
function recordingUpdateControls() {
  const recordButton = document.getElementById('recordStart');
  if (!recordButton) return;
  if (globalThis.NightfallZodiac) {
    const locked = !!activeRecording || recordingPreparing;
    document.getElementById('perspectiveInput').disabled = locked;
    document.getElementById('startBtn').disabled =
      locked || busy || !!connectionBatch || connectionTests > 0;
  }
  recordButton.hidden = busy;
  recordButton.disabled =
    !recordingSupported() || !!activeRecording || document.getElementById('startBtn').disabled;
  document.getElementById('recordingSupport').textContent = recordingSupported()
    ? ''
    : '录制请使用桌面 Chrome 或 Edge';
  if (recordingPreparing) document.getElementById('startBtn').disabled = true;
}
async function recordingRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error?.message || '本地录像服务不可用'), {
      status: response.status,
    });
  return data;
}
function recordingJSON(data) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
}
function recordingTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return (
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  );
}
function recordingLatestPlayback(items) {
  const latest = recordingLatestJob(
    items.filter((item) => !['missing', 'empty'].includes(item.status)),
  );
  return latest?.status === 'ready' && latest.url ? latest : null;
}
function recordingUpdateLatestPlayback(items) {
  const link = document.getElementById('latestRecordingPlayback');
  if (!link) return;
  const latest = recordingLatestPlayback(items);
  if (!latest) {
    link.hidden = true;
    link.removeAttribute('href');
    link.removeAttribute('data-recording-id');
    return;
  }
  link.href = latest.url;
  link.dataset.recordingId = latest.id;
  link.hidden = false;
}
function recordingLatestJob(items) {
  return [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] || null;
}
function recordingStatusForJobs(items) {
  const latest = recordingLatestJob(items);
  if (!latest) return '录屏准备就绪 · 查看本地录像';
  const chunks = Number.isFinite(Number(latest.chunks)) ? Number(latest.chunks) : 0;
  if (latest.status === 'saving')
    return '录像合成中 · 已收到 ' + chunks + ' 个片段，完成后可打开回放。';
  if (latest.status === 'ready')
    return latest.complete
      ? '录像已保存 · 可打开最新回放。'
      : '未完局录像已保存 · 可打开最新回放。';
  if (latest.status === 'failed')
    return '录像合成失败 · ' + (latest.reason || '可在录像库中重新合成。');
  if (latest.status === 'recording')
    return (
      '录像仍在进行 · 已收到 ' +
      chunks +
      ' 个片段 · 已记录 ' +
      (latest.transcriptCount || 0) +
      ' 条对白/旁白。'
    );
  if (latest.status === 'empty') return '没有可保存的录像片段。';
  if (latest.status === 'missing') return '最近一局视频缺失 · 可在录像库管理稿件';
  return '录像状态 · ' + (latest.status || '未知');
}
function recordingUpdateStatusFromList(items) {
  // Recording, authorization, pause, and configuration messages are more current
  // than the five-second list refresh and must remain visible while active.
  if (activeRecording || recordingPreparing || recordingNotice) return;
  const pending = recordingTranscriptPendingIds().reduce(
    (total, id) => total + recordingTranscriptChanges(id).size,
    0,
  );
  recordingStatus(
    recordingStatusForJobs(items) + (pending ? ' · ' + pending + ' 条剪辑稿待同步' : ''),
  );
}
function recordingRenderList(items) {
  const box = document.getElementById('recordingList');
  if (!box) return;
  box.replaceChildren();
  for (const job of items) {
    const row = document.createElement('div');
    row.className = 'recording-item';
    const label = document.createElement('span');
    const states = {
      recording: '录制中',
      saving: '正在合成',
      ready: job.complete ? '已保存' : '未完局 · 已保存',
      failed: '合成失败',
      empty: '没有录制片段',
      missing: '文件缺失',
    };
    label.textContent =
      (states[job.status] || job.status) +
      ' · ' +
      job.roomSize +
      ' 人 · ' +
      new Date(job.createdAt).toLocaleString('zh-CN', { hour12: false }) +
      (job.contentSpec
        ? ' · ' + job.contentSpec.target_platform + ' / ' + job.contentSpec.content_mode
        : '') +
      (job.transcriptCount ? ' · ' + job.transcriptCount + ' 条对白/旁白' : '') +
      recordingTranscriptStatus(job.id) +
      (job.archiveReadable ? ' · 归档可读' : '') +
      (job.sourceImportable?' · 数据可导入':'') + (job.needsRebuild?' · 画面需重建':'') +
      (job.machineChecked?' · 机器已核验':'') + (job.humanReviewed?' · 已人工复核':'') +
      (job.materialReady && !recordingTranscriptChanges(job.id).size
        ? ' · 素材可剪辑'
        : ' · 素材待核验') +
      (job.releaseReady ? ' · 成片已验收' : ' · 成片未验收') +
      (job.reason ? ' · ' + job.reason : '');
    if (job.edition === 'zodiac')
      label.textContent =
        (job.perspective === 'god' ? '上帝视角' : '猜狼视角') + ' · ' + label.textContent;
    label.title = job.filename;
    libraryRow(row, label, job);
    if (
      job.edition === 'zodiac' &&
      job.complete &&
      job.url &&
      job.transcriptCount &&
      !recordingTranscriptChanges(job.id).size
    ) {
      const topics = document.createElement('button');
      topics.textContent = '精彩片段与选题';
      topics.addEventListener('click', () => globalThis.ZodiacTopics.show(job));
      row.append(topics);
    }
    if (job.url) {
      for (const [title, suffix] of [
        ['播放', ''],
        ['下载', '?download=1'],
      ]) {
        const a = document.createElement('a');
        a.href = job.url + suffix;
        a.textContent = title;
        if (title === '播放') {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        row.append(a);
      }
    }
    if (job.rawUrl) {
      const a = document.createElement('a');
      a.href = job.rawUrl + '?download=1';
      a.textContent = '下载原始录像';
      row.append(a);
    }
    if (job.transcriptCount) {
      for (const [title, url] of [
        ['剪辑数据（JSON）', job.transcriptUrl],
        ['TXT', job.transcriptTxtUrl],
        ['SRT', job.transcriptSrtUrl],
        ['VTT', job.transcriptVttUrl],
      ]) {
        const a = document.createElement('a');
        a.href = url;
        a.textContent = title;
        a.download = '';
        row.append(a);
      }
    }
    if (job.status === 'failed') {
      const button = document.createElement('button');
      button.textContent = '重新合成';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await recordingRequest('/api/recordings/' + job.id + '/retry', recordingJSON({}));
          await refreshRecordings();
        } catch (e) {
          document.getElementById('libraryMessage').textContent = e.message;
        } finally {
          button.disabled = false;
        }
      });
      row.append(button);
    }
    box.append(row);
  }
}
let libraryRequest = 0;
async function refreshRecordings() {
  const generation = ++libraryRequest;
  try {
    const result = await recordingRequest('/api/recordings?library=1');
    if (generation !== libraryRequest) return;
    void recordingFlushPending();
    recordingUpdateLatestPlayback(result.recordings);
    recordingUpdateStatusFromList(result.recordings);
    if (typeof updateLibrary === 'function') updateLibrary(result.recordings);
  } catch {
    if (generation === libraryRequest && typeof view !== 'undefined' && view === 'library')
      document.getElementById('libraryMessage').textContent =
        '读取录像库失败，请检查本机服务后刷新。';
  }
}
function initRecording() {
  recordingUpdateControls();
  void refreshRecordings();
  setInterval(() => {
    // The recorder has its own heartbeat. Avoid inspecting every local chunk during capture.
    if (!document.hidden && (!activeRecording || view === 'library')) void refreshRecordings();
  }, 5000);
  window.addEventListener('pagehide', () => {
    if (activeRecording) stopRecording(false);
  });
}
// Start the timeout only after permission has been granted. Some browsers
// never settle cropTo() or video.play() if the shared tab is resized.
async function prepareCaptureSurface(stream, track, frame) {
  const restrict = typeof track.restrictTo === 'function' && !!globalThis.RestrictionTarget;
  const cropped = typeof track.cropTo === 'function' && !!globalThis.CropTarget;
  let expired = false,
    timer;
  async function initialize() {
    if (cropped) await track.cropTo(await CropTarget.fromElement(frame));
    else if(restrict) await track.restrictTo(await RestrictionTarget.fromElement(frame));
    else throw Error('当前浏览器未提供可用画框裁剪能力');
    if (expired) return;
    const surface = await NightfallRecordingSurface.create(stream, frame, {
      cropped: true,
      mode: cropped ? 'region' : 'element',
    });
    if (expired) surface.stop();
    return surface;
  }
  try {
    return await Promise.race([
      initialize(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(Error('画框采集超时，请保持窗口可见，刷新后重新开始。'));
        }, 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function prepareRecording(token) {
  if (!autoRecording) return true;
  recordingClearNotice();
  recordingPreparing = true;
  recordingUpdateControls();
  recordingUpdateLatestPlayback([]);
  recordingStatus('请选择当前游戏标签页，并勾选分享标签页音频。');
  let stream, job, session, surface;
  try {
    const handle = crypto.randomUUID();
    navigator.mediaDevices.setCaptureHandleConfig({
      handle,
      exposeOrigin: true,
      permittedOrigins: [location.origin],
    });
    // This call is made directly from the click handler, before awaiting any work.
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser', frameRate: { ideal: 30, max: 30 } },
      audio: true,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
    });
    if (token !== epoch) throw Error('对局已重置，请重新开始。');
    const track = stream.getVideoTracks()[0],
      capture = track?.getCaptureHandle?.();
    if (
      track?.getSettings().displaySurface !== 'browser' ||
      capture?.handle !== handle ||
      capture.origin !== location.origin
    )
      throw Error('请选择当前游戏标签页，再重新开始。');
    if (!stream.getAudioTracks().length) throw Error('请勾选“分享标签页音频”，再重新开始。');
    if (typeof track.cropTo !== 'function' && typeof track.restrictTo !== 'function')
      throw Error('当前浏览器无法只录制游戏画框，请使用支持此功能的桌面 Chrome。');
    setPortraitMode(true);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const frame = document.getElementById('portraitFrame');
    surface = await prepareCaptureSurface(stream, track, frame);
    if (token !== epoch) throw Error('对局已重置，请重新开始。');
    job = await recordingRequest(
      '/api/recordings',
      recordingJSON({
        roomSize: size,
        story: typeof selectedStoryId !== 'undefined' && !!selectedStoryId,
        capture: surface.metadata,
        ...recordingContentSpec(),
        ...(globalThis.NightfallZodiac
          ? {
              edition: 'zodiac',
              perspective: spectatorPrefs.perspective,
              gameId: typeof gameId === 'string' ? gameId : undefined,
            }
          : {}),
      }),
    );
    if (token !== epoch) throw Error('对局已重置，请重新开始。');
    const mime = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find(
      (type) => MediaRecorder.isTypeSupported(type),
    );
    if (!mime) throw Error('浏览器无法创建录像，请选择开始观战。');
    const recorder = new MediaRecorder(surface.stream, {
      mimeType: mime,
      videoBitsPerSecond: 5000000,
      audioBitsPerSecond: 160000,
    });
    session = {
      id: job.id,
      stream,
      track,
      recorder,
      surface,
      queue: Promise.resolve(),
      transcriptQueue: Promise.resolve(),
      transcriptEntries: [],
      count: 0,
      started: Date.now(),
      pausedAt: 0,
      timelinePausedAt: 0,
      pauseReasons: new Set(),
      pausedMs: 0,
      complete: false,
      failed: false,
      stopping: false,
    };
    activeRecording = session;
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      const index = session.count++;
      session.queue = session.queue
        .then(async () => {
          let lastError;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await recordingRequest('/api/recordings/' + session.id + '/chunks/' + index, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: event.data,
              });
              return;
            } catch (error) {
              lastError = error;
              if (error.status === 507) break;
              await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
            }
          }
          throw lastError;
        })
        .catch((error) => {
          session.failed = true;
          recordingStatus('录像写入失败，正在保留已保存片段。' + error.message);
          if (!session.stopping) stopRecording(false);
        });
    };
    recorder.onerror = () => {
      session.failed = true;
      stopRecording(false);
    };
    recorder.onstop = () => {
      void finishRecording(session);
    };
    track.addEventListener('captureinvalid', (event) => {
      if (activeRecording !== session || session.stopping) return;
      session.failed=true; stopRecording(false); recordingStatus(event.detail,{sticky:true});
    });
    track.addEventListener('ended', () => {
      if (activeRecording === session && !session.stopping) {
        recordingStatus('标签页共享已停止，本局录像将保存为未完局。');
        stopRecording(false);
      }
    });
    recorder.start(3000);
    session.timer = setInterval(() => {
      if (activeRecording !== session) return;
      recordingStatus(
        (session.timelinePausedAt ? '录制已暂停' : '正在录制') +
          ' · ' +
          recordingTime(recordingTimelineNow(session)) +
          ' · 已记录 ' +
          session.transcriptEntries.length +
          ' 条对白/旁白' +
          recordingTranscriptStatus(session.id),
      );
      void recordingRequest(
        '/api/recordings/' + session.id + '/heartbeat',
        recordingJSON({}),
      ).catch(() => {});
    }, 1000);
    recordingStatus('正在录制 · 00:00');
    return true;
  } catch (error) {
    if (activeRecording === session) activeRecording = null;
    surface?.stop();
    stream?.getTracks().forEach((track) => track.stop());
    if (job)
      void recordingRequest(
        '/api/recordings/' + job.id + '/finish',
        recordingJSON({ complete: false, expected: 0 }),
      ).catch(() => {});
    const notice =
      error.name === 'NotAllowedError' ? '未授权录屏，可重新录制或选择开始观战。' : error.message;
    recordingStatus(notice, { sticky: true });
    if (typeof toast === 'function') toast(notice);
    return false;
  } finally {
    recordingPreparing = false;
    recordingUpdateControls();
    void refreshRecordings();
  }
}
function stopRecording(complete) {
  const session = activeRecording;
  if (!session || session.stopping) return;
  session.stopping = true;
  session.complete = complete;
  clearInterval(session.timer);
  recordingTranscriptFinalize(session);
  if (session.recorder.state !== 'inactive') session.recorder.stop();
  else void finishRecording(session);
  session.surface?.stop();
  session.stream.getTracks().forEach((track) => track.stop());
  recordingStatus(complete ? '录制结束，正在保存。' : '录制已中断，正在保存已收到的片段。');
}
async function finishRecording(session) {
  if (session.finished) return;
  session.finished = true;
  await session.queue;
  await session.transcriptQueue;
  try {
    await recordingRequest(
      '/api/recordings/' + session.id + '/finish',
      recordingJSON({
        complete: session.complete && !session.failed,
        expected: session.count,
        ...(globalThis.NightfallZodiac ? { expectedEvents: session.transcriptEntries.length } : {}),
      }),
    );
    if (activeRecording === session)
      recordingStatus(
        session.complete && !session.failed
          ? '录像正在合成，完成后可在录像库播放。'
          : '未完局录像正在保存。',
      );
  } catch {
    if (activeRecording === session)
      recordingStatus('保存请求未完成，已收到的片段将在服务恢复后找回。');
  }
  if (activeRecording === session) activeRecording = null;
  recordingUpdateControls();
  void refreshRecordings();
}
function recordingOpenConfig() {
  if (!activeRecording || recordingConfigPause) return;
  recordingConfigPause = { wasPaused: paused, portrait: portraitMode };
  if (busy && !paused) togglePause();
  recordingSetPauseReason('config', true);
}
function recordingCloseConfig() {
  const state = recordingConfigPause;
  if (!state) return;
  recordingConfigPause = null;
  if (!activeRecording) return;
  if (state.portrait && !portraitMode) setPortraitMode(true);
  recordingSetPauseReason('config', false);
  if (busy && !state.wasPaused && paused) togglePause();
}

if (typeof module === 'object' && module.exports)
  module.exports = {
    recordingLatestPlayback,
    recordingLatestJob,
    recordingStatusForJobs,
    recordingContentSpec,
  };
