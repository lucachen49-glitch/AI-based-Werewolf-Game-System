'use strict';
const fs = require('node:fs/promises');
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { run, inspect } = require('./video-media.cjs');
const { assertSameOrigin } = require('./request-guard.cjs');
const {
  EVENT_SCHEMA_VERSION,
  eventFingerprint,
  recordingManifest,
  recordingState,
  audioModeFor,
} = require('./recording-manifest.cjs');
const { normalizeContentSpec } = require('./content-mode.cjs');

const zodiac = require('./zodiac.js');
const privateNightEvents = new Set([
  'night-cue',
  'guard',
  'wolf',
  'seer',
  'save',
  'poison',
  'witch-idle',
  'hunter',
]);
function transcriptData(job, entries) {
  return {
    version: 1,
    eventSchemaVersion: EVENT_SCHEMA_VERSION,
    recordingId: job.id,
    recordingStatus: job.status,
    ...recordingState(job, entries),
    ...(job.gameId ? { gameId: job.gameId } : {}),
    ...(job.legacySource ? { migration: job.legacySource } : {}),
    manifest: recordingManifest(job, entries),
    ...(job.edition === 'zodiac' ? { perspective: job.perspective, cast: job.cast } : {}),
    ...(job.contentSpec ? { contentSpec: job.contentSpec } : {}),
    entries,
  };
}
function eventFields(entry, job) {
  if (job.edition !== 'zodiac') return {};
  const validSeat = (x) => Number.isInteger(x) && x >= 0 && x < 12;
  const stage = ['initial', 'pk', 'lastWords'].includes(entry.stage) ? entry.stage : undefined;
  if (entry.kind === 'dialogue') return { eventKind: 'dialogue', stage };
  const { eventKind, voter, target } = entry;
  if (privateNightEvents.has(eventKind)) return { eventKind };
  if (
    eventKind === 'vote-reveal' &&
    validSeat(voter) &&
    (target === null || validSeat(target)) &&
    ['initial', 'pk'].includes(stage)
  )
    return {
      eventKind,
      voter,
      target,
      stage,
      ...Object.fromEntries(
        ['eligibleVoters', 'pkCandidates']
          .filter((k) => Array.isArray(entry[k]) && entry[k].every(validSeat))
          .map((k) => [k, [...new Set(entry[k])]]),
      ),
    };
  if (
    ['winner', 'no-winner'].includes(eventKind) &&
    entry.phase === 'ended' &&
    Array.isArray(entry.revealedRoles) &&
    entry.revealedRoles.length === 12 &&
    entry.revealedRoles.every((role) =>
      ['狼人', '预言家', '猎人', '女巫', '守卫', '平民'].includes(role),
    )
  )
    return { eventKind, revealedRoles: entry.revealedRoles };
  return [
    'pk',
    'vote-summary',
    'exile',
    'no-exile',
    'no-winner',
    'winner',
    'dawn',
    'night',
    'voting',
    'hunter-result',
    'start',
    'discussion',
  ].includes(eventKind)
    ? { eventKind, stage }
    : {};
}
const rootDir = path.join(__dirname, 'output', 'recordings');
const idPattern = /^[a-f0-9-]{36}$/;
const chunkLimit = 24 * 1024 * 1024;
const GiB = 1024 * 1024 * 1024;
const gb = (bytes) => String(Math.round((bytes / GiB) * 10) / 10);
// Free space of the volume holding dir; null when the platform or Node version cannot tell.
async function diskFreeBytes(dir) {
  if (typeof fs.statfs !== 'function') return null;
  try {
    const s = await fs.statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}
class RecordingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
async function convert(source, target, job = {}) {
  await run(
    [
      '-hide_banner',
      '-y',
      '-i',
      source,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      job.capture?.version === 'portrait-1080-v2'
        ? 'fps=30,scale=1080:1920,setsar=1'
        : 'scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x191310,setsar=1',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      target,
    ],
    2 * 60 * 60 * 1000,
  );
}
function createRecordingAPI({
  sendJSON,
  readJSON,
  root = rootDir,
  readOnly = false, archiveIds,
  transcode = convert,
  leaseMs = 45000,
  maxTotalBytes = 4 * GiB,
  minFreeBytes = 2 * GiB,
  freeBytes = diskFreeBytes,
}) {
  const jobs = new Map(),
    processing = new Map();
  let loaded,
    interval,
    queue = Promise.resolve();
  const dir = (job) => path.join(root, job.id);
  const raw = (job) => path.join(dir(job), job.filename + '.webm');
  const output = (job) => path.join(root, job.filename + '.mp4');
  const transcriptFile = (job) =>
    path.join(dir(job), job.legacySource ? 'transcript.v4.json' : 'transcript.json');
  const mediaChecks = new WeakMap();
  async function mediaState(job, file = output(job)) {
    const stat = await fs.lstat(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    const missing = { hasMp4: false, mediaSha256: null };
    if (!stat?.isFile() || !stat.size || stat.isSymbolicLink()) return missing;
    const key = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
    const cached = mediaChecks.get(job);
    if (cached?.key === key) return cached.result;
    if (transcode === convert) {
      const meta = await inspect(file).catch(() => null);
      if (!meta?.video || !meta.duration) return missing;
    }
    const hash = createHash('sha256');
    for await (const part of createReadStream(file)) hash.update(part);
    const result = { hasMp4: true, mediaSha256: hash.digest('hex') };
    mediaChecks.set(job, { key, result });
    return result;
  }
  async function refreshMedia(job) {
    if (readOnly || job.status !== 'ready') return;
    const media = await mediaState(job);
    if (job.mediaSha256 && media.mediaSha256 !== job.mediaSha256) media.hasMp4 = false;
    if (job.hasMp4 !== media.hasMp4 || (!job.mediaSha256 && media.hasMp4)) {
      Object.assign(job, media, { mediaSha256: job.mediaSha256 || media.mediaSha256 });
      await writeTranscript(job, await readTranscript(job));
    }
  }
  // Old ten-seat recordings are readable archives, never a new game mode.
  function ownsName(job, id) {
    return (
      job.id === id &&
      idPattern.test(id) &&
      [6, 10, 12].includes(job.roomSize) &&
      /^nightfall-\d{4}-\d{2}-\d{2}T[\d-]+-(6|10|12)-[a-f0-9-]{36}$/.test(job.filename) &&
      job.filename.endsWith('-' + job.roomSize + '-' + id)
    );
  }
  const unsafe = () => new RecordingError(409, '文件归属不明确或存在目录链接，未执行清理。');
  async function regularDirectory(folder) {
    const stat = await fs.lstat(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw unsafe();
  }
  async function inspectFiles(job) {
    if (!ownsName(job, job.id)) throw unsafe();
    await regularDirectory(root);
    await regularDirectory(dir(job));
    const names = await fs.readdir(dir(job));
    const files = [output(job), output(job) + '.part.mp4'];
    const owned = new Set([
      'recording.json',
      'recording.json.tmp',
      'transcript.json',
      'transcript.json.tmp',
      'transcript.v4.json',
      'transcript.v4.json.tmp',
      job.filename + '.webm',
      job.filename + '.webm.part',
    ]);
    for (const name of names) {
      if (!owned.has(name) && !/^\d{9}\.chunk(?:\.part)?$/.test(name)) throw unsafe();
      if (name !== 'recording.json') files.push(path.join(dir(job), name));
    }
    // Keep the manifest until the end so a locked file can be retried after restart.
    files.push(path.join(dir(job), 'recording.json'));
    let bytes = 0,
      hasVideo = false;
    for (const file of files) {
      const stat = await fs.lstat(file).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      });
      if (!stat) continue;
      if (!stat.isFile() || stat.isSymbolicLink()) throw unsafe();
      bytes += stat.size;
      if (file === output(job) && stat.size > 0) hasVideo = true;
    }
    return { files, bytes, hasVideo };
  }
  function inUse(job) {
    return (
      processing.has(job.id) ||
      job.status === 'recording' ||
      job.status === 'saving' ||
      job.deleting
    );
  }
  async function libraryEntry(job) {
    const entry = publicJob(job);
    try {
      const { bytes, hasVideo } = await inspectFiles(job);
      if (job.status === 'ready' && !hasVideo) {
        entry.status = 'missing';
        entry.materialReady = entry.publishable = false;
        entry.url = null;
      }
      return { ...entry, bytes, canDelete: !readOnly && !inUse(job) };
    } catch {
      return {
        ...entry,
        bytes: null,
        canDelete: false,
        reason: '无法安全核对文件，请检查录像目录。',
      };
    }
  }
  async function removeRecording(job) {
    if (inUse(job)) throw new RecordingError(409, '录制或合成尚未结束，请稍后再试。');
    job.deleting = true;
    try {
      const { files, bytes } = await inspectFiles(job);
      const manifest = JSON.parse(await fs.readFile(files.at(-1), 'utf8'));
      if (!ownsName(manifest, job.id) || manifest.filename !== job.filename) throw unsafe();
      for (const file of files) await fs.rm(file, { force: true });
      try {
        await fs.rmdir(dir(job));
      } catch (error) {
        // Keep a failed final directory removal recoverable after a service restart.
        await regularDirectory(dir(job));
        await fs.writeFile(files.at(-1), JSON.stringify(manifest), { flag: 'wx' });
        throw error;
      }
      jobs.delete(job.id);
      return { id: job.id, deleted: true, bytes };
    } catch (error) {
      if (error instanceof RecordingError) throw error;
      throw new RecordingError(409, '录像清理未完成，请关闭占用文件的程序后重试。');
    } finally {
      delete job.deleting;
    }
  }
  const files = async (folder) =>
    fs.readdir(folder).catch((e) => {
      if (e.code === 'ENOENT') return [];
      throw e;
    });
  const chunks = async (job) =>
    (await files(dir(job))).filter((n) => /^\d{9}\.chunk$/.test(n)).sort();
  async function save(job, patch = {}) {
    const { liveUntil, pending, transcriptEntries, bytes, ...data } = { ...job, ...patch };
    const file = path.join(dir(job), 'recording.json');
    await fs.writeFile(file + '.tmp', JSON.stringify(data));
    await fs.rename(file + '.tmp', file);
    Object.assign(job, patch);
  }
  function publicJob(job) {
    const media = '/api/recordings/' + job.id + '/media',
      transcript = '/api/recordings/' + job.id + '/transcript';
    const count = Number.isFinite(job.transcriptCount)
      ? job.transcriptCount
      : Array.isArray(job.transcriptEntries)
        ? job.transcriptEntries.length
        : 0;
    return {
      id: job.id,
      createdAt: job.createdAt,
      roomSize: job.roomSize,
      ...(job.edition ? { edition: job.edition, perspective: job.perspective } : {}),
      ...(job.contentSpec
        ? {
            contentSpec: job.contentSpec,
            target_platform: job.contentSpec.target_platform,
            content_mode: job.contentSpec.content_mode,
            source_version: job.contentSpec.source_version,
          }
        : {}),
      story: job.story,
      status: job.status,
      ...recordingState(job, job.transcriptEntries || []),
      eventSchemaVersion: EVENT_SCHEMA_VERSION,
      capture: job.capture || null,
      complete: job.complete,
      filename: job.filename + '.mp4',
      chunks: job.chunks,
      transcriptCount: count,
      transcriptUrl: transcript + '/json',
      transcriptTxtUrl: transcript + '/txt',
      transcriptSrtUrl: transcript + '/srt',
      transcriptVttUrl: transcript + '/vtt',
      reason: job.reason || '',
      url: job.status === 'ready' && job.hasMp4 ? media + '/mp4' : null,
      rawUrl: job.status === 'failed' && job.hasRaw ? media + '/webm' : null,
    };
  }
  function normalizeTranscriptEntry(entry, job, strict = false) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      typeof entry.text !== 'string'
    )
      return null;
    if (
      job.edition === 'zodiac' &&
      job.perspective !== 'god' &&
      privateNightEvents.has(entry.eventKind)
    )
      return null;
    const startedMs = Math.max(0, Math.round(Number(entry.startedMs) || 0));
    const endedMs = Math.max(startedMs, Math.round(Number(entry.endedMs) || startedMs));
    const text = Array.from(entry.text).slice(0, 1400).join('');
    if (!text) return null;
    const allowedKind = entry.kind === 'commentary' ? 'commentary' : 'dialogue';
    const person = allowedKind === 'dialogue' ? job.cast?.[entry.seat] : null;
    const fields = eventFields({ ...entry, kind: allowedKind }, job);
    const mode =
      job.edition === 'zodiac'
        ? audioModeFor({ ...entry, kind: allowedKind })
        : entry.audioMode === 'caption_only'
          ? 'caption_only'
          : 'voice';
    if (strict && job.edition === 'zodiac') {
      const conflict = (reason) => {
        throw new RecordingError(400, entry.id + ' · ' + reason);
      };
      if (
        allowedKind === 'dialogue' &&
        (!person ||
          (entry.characterId && entry.characterId !== person.id) ||
          (entry.name && entry.name !== person.name))
      )
        conflict('人物与座号不符');
      if (allowedKind==='commentary' && (!fields.eventKind ||
        (entry.visibility && entry.visibility !== (privateNightEvents.has(fields.eventKind)?'god':'public')) ||
        (entry.phase==='hunter' && !['hunter','hunter-result','exile','dawn'].includes(fields.eventKind)))) conflict('缺少事件类型或可见范围冲突');
      if (entry.audioMode && mode !== entry.audioMode) conflict('音频模式与事件类型不符');
      if (entry.eventKind === 'vote-reveal') {
        const match = /^(\d+)\s*号(?:玩家)?\s*(?:投给\s*(\d+)\s*号|弃票)/u.exec(text);
        if (
          fields.eventKind !== 'vote-reveal' ||
          fields.target === fields.voter ||
          (fields.eligibleVoters && !fields.eligibleVoters.includes(fields.voter)) ||
          (fields.stage === 'pk' &&
            fields.target !== null &&
            fields.pkCandidates &&
            !fields.pkCandidates.includes(fields.target)) ||
          !match ||
          Number(match[1]) !== entry.voter + 1 ||
          (match[2] ? Number(match[2]) - 1 : null) !== entry.target
        )
          conflict('票型、资格或唱票原文不符');
      }
    }
    const pages = [];
    for (const page of Array.isArray(entry.captionPages) ? entry.captionPages : []) {
      const previous = pages.at(-1);
      if (
        !page ||
        !Number.isInteger(page.start) ||
        !Number.isInteger(page.end) ||
        page.start < (previous?.end ?? 0) ||
        page.end <= page.start ||
        page.end > text.length ||
        typeof page.text !== 'string' ||
        !page.text ||
        text.slice(page.start, page.end) !== page.text ||
        !Number.isFinite(page.firstMs) ||
        !Number.isFinite(page.lastMs) ||
        page.firstMs < (previous?.lastMs ?? startedMs) ||
        page.lastMs < page.firstMs ||
        (endedMs > startedMs && page.lastMs > endedMs)
      ) {
        if (strict) throw new RecordingError(400, entry.id + ' · 字幕页文字、时钟或区间不符');
        continue;
      }
      pages.push({
        start: page.start,
        end: page.end,
        text: page.text,
        firstMs: Math.round(page.firstMs),
        lastMs: Math.round(page.lastMs),
      });
    }
    const normalized = {
      id: entry.id.slice(0, 100),
      ...(Number.isSafeInteger(entry.sequence) && entry.sequence >= 0
        ? { sequence: entry.sequence }
        : {}),
      ...(person
        ? { characterId: person.id }
        : allowedKind === 'dialogue' && typeof entry.characterId === 'string' && entry.characterId
          ? { characterId: entry.characterId.slice(0, 120) }
          : {}),
      ...(pages.length ? { captionPages: pages } : {}),
      visibility: privateNightEvents.has(fields.eventKind) ? 'god' : 'public',
      ...(Number.isSafeInteger(entry.syncRevision) && entry.syncRevision > 0
        ? { syncRevision: entry.syncRevision }
        : {}),
      kind: allowedKind,
      ...fields,
      seat: Number.isInteger(entry.seat) && entry.seat >= 0 && entry.seat < 12 ? entry.seat : null,
      name: person?.name || (typeof entry.name === 'string' ? entry.name.slice(0, 120) : ''),
      round: Number.isInteger(entry.round) && entry.round >= 0 ? entry.round : null,
      phase: typeof entry.phase === 'string' ? entry.phase.slice(0, 80) : '',
      text,
      spokenText:
        typeof entry.spokenText === 'string' && entry.spokenText
          ? Array.from(entry.spokenText).slice(0, 1400).join('')
          : text,
      audioMode: mode,
      startedMs,
      endedMs,
      durationMs: endedMs - startedMs,
      voiceProvider:
        typeof entry.voiceProvider === 'string' ? entry.voiceProvider.slice(0, 40) : '',
      voice: typeof entry.voice === 'string' ? entry.voice.slice(0, 120) : '',
      voiceModel: typeof entry.voiceModel === 'string' ? entry.voiceModel.slice(0, 120) : '',
      modelRequested:
        typeof entry.modelRequested === 'string' ? entry.modelRequested.slice(0, 120) : '',
      modelSelected:
        typeof entry.modelSelected === 'string' ? entry.modelSelected.slice(0, 120) : '',
      fallbackReason:
        typeof entry.fallbackReason === 'string' ? entry.fallbackReason.slice(0, 240) : '',
      speechStatus: typeof entry.speechStatus === 'string' ? entry.speechStatus.slice(0, 40) : '',
      attempts: Number.isInteger(entry.attempts) && entry.attempts > 0 ? entry.attempts : 1,
      pausedMs: Math.max(0, Math.round(Number(entry.pausedMs) || 0)),
    };
    normalized.eventFingerprint = eventFingerprint(normalized);
    return normalized;
  }
  async function readTranscript(job) {
    if (Array.isArray(job.transcriptEntries)) return job.transcriptEntries;
    try {
      const original = path.join(dir(job), 'transcript.json');
      let value = JSON.parse(await fs.readFile(original, 'utf8'));
      if (value.recordingId && value.recordingId !== job.id)
        throw new RecordingError(409, '台词录制编号不一致');
      if ((value.eventSchemaVersion || 1) < EVENT_SCHEMA_VERSION) {
        job.legacySource = {
          eventSchemaVersion: value.eventSchemaVersion ?? 1,
          recordingStatus: value.recordingStatus ?? null,
          original: 'transcript.json',
          reviewRequired: true,
        };
        const updated = await fs.readFile(transcriptFile(job), 'utf8').catch((e) => {
          if (e.code !== 'ENOENT') throw e;
          return null;
        });
        if (updated) value = JSON.parse(updated);
      }
      if (value.recordingId && value.recordingId !== job.id)
        throw new RecordingError(409, '台词录制编号不一致');
      if (value.gameId && job.gameId && value.gameId!==job.gameId) throw new RecordingError(409,'游戏编号不一致');
      job.transcriptEntries = Array.isArray(value.entries)
        ? value.entries.map((e) => normalizeTranscriptEntry(e, job)).filter(Boolean)
        : [];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      job.transcriptEntries = [];
    }
    job.transcriptCount = job.transcriptEntries.length;
    return job.transcriptEntries;
  }
  async function writeTranscript(job, entries) {
    const normalized = entries
      .map((e) => normalizeTranscriptEntry(e, job))
      .filter(Boolean)
      .sort(
        (a, b) =>
          a.startedMs - b.startedMs ||
          (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER) ||
          a.id.localeCompare(b.id),
      );
    await fs.writeFile(
      transcriptFile(job) + '.tmp',
      JSON.stringify(transcriptData(job, normalized)),
    );
    await fs.rename(transcriptFile(job) + '.tmp', transcriptFile(job));
    job.transcriptEntries = normalized;
    job.transcriptCount = normalized.length;
  }
  function formatTimestamp(ms, separator = ',') {
    const value = Math.max(0, Math.round(ms));
    const h = Math.floor(value / 3600000),
      m = Math.floor((value % 3600000) / 60000),
      s = Math.floor((value % 60000) / 1000),
      f = value % 1000;
    return (
      String(h).padStart(2, '0') +
      ':' +
      String(m).padStart(2, '0') +
      ':' +
      String(s).padStart(2, '0') +
      separator +
      String(f).padStart(3, '0')
    );
  }
  function transcriptText(entries) {
    return (
      entries
        .map((entry) => {
          const who =
            entry.kind === 'commentary'
              ? '旁白'
              : (entry.seat == null ? '' : String(entry.seat + 1) + '号 · ') +
                (entry.name || '玩家');
          return (
            '[' +
            formatTimestamp(entry.startedMs, '.') +
            ' - ' +
            formatTimestamp(entry.endedMs, '.') +
            '] ' +
            who +
            '\n' +
            entry.text
          );
        })
        .join('\n\n') + '\n'
    );
  }
  function transcriptSrt(entries) {
    return entries
      .map(
        (entry, index) =>
          String(index + 1) +
          '\n' +
          formatTimestamp(entry.startedMs) +
          ' --> ' +
          formatTimestamp(Math.max(entry.startedMs + 1, entry.endedMs)) +
          '\n' +
          (entry.kind === 'commentary'
            ? '旁白'
            : (entry.seat == null ? '' : String(entry.seat + 1) + '号 · ') +
              (entry.name || '玩家')) +
          '：' +
          entry.text +
          '\n',
      )
      .join('\n');
  }
  function transcriptVtt(entries) {
    return (
      'WEBVTT\n\n' +
      entries
        .map(
          (entry) =>
            formatTimestamp(entry.startedMs, '.') +
            ' --> ' +
            formatTimestamp(Math.max(entry.startedMs + 1, entry.endedMs), '.') +
            '\n' +
            (entry.kind === 'commentary'
              ? '旁白'
              : (entry.seat == null ? '' : String(entry.seat + 1) + '号 · ') +
                (entry.name || '玩家')) +
            '：' +
            entry.text +
            '\n',
        )
        .join('\n')
    );
  }
  function transcriptResponse(res, job, format) {
    const entries = job.transcriptEntries || [];
    let body, type;
    if (format === 'txt') {
      body = transcriptText(entries);
      type = 'text/plain; charset=utf-8';
    } else if (format === 'srt') {
      body = transcriptSrt(entries);
      type = 'application/x-subrip; charset=utf-8';
    } else if (format === 'vtt') {
      body = transcriptVtt(entries);
      type = 'text/vtt; charset=utf-8';
    } else {
      body = JSON.stringify(transcriptData(job, entries), null, 2);
      type = 'application/json; charset=utf-8';
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': Buffer.byteLength(body),
      'Content-Disposition':
        'attachment; filename="' + job.filename + '.transcript.' + format + '"',
      'Cache-Control': 'no-store',
    });
    return res.end(body);
  }
  async function* readParts(job, parts) {
    for (const name of parts) yield* createReadStream(path.join(dir(job), name));
  }
  async function settleRecording(job, patch) {
    return exclusive(job, async () => {
      const entries = await readTranscript(job);
      await save(job, patch);
      await writeTranscript(job, entries);
    });
  }
  function assemble(job) {
    if (processing.has(job.id)) return;
    // Serializing encodes keeps simultaneous saves from taking resources away from play.
    const task = queue.then(async () => {
      const source = raw(job),
        target = output(job),
        temp = target + '.part.mp4',
        merged = source + '.part';
      let rawComplete = false;
      try {
        const parts = await chunks(job);
        const sourceBytes = await fs.stat(source).then(
          (stat) => stat.size,
          (error) => {
            if (error.code === 'ENOENT') return 0;
            throw error;
          },
        );
        if (sourceBytes > 0) {
          let partsBytes = 0;
          for (const part of parts) partsBytes += (await fs.stat(path.join(dir(job), part))).size;
          rawComplete = !parts.length || sourceBytes === partsBytes;
        }
        if (!rawComplete) {
          if (!parts.length) {
            await settleRecording(job, { status: 'empty', reason: '未收到可保存的录制片段。' });
            return;
          }
          await pipeline(Readable.from(readParts(job, parts)), createWriteStream(merged));
          await fs.rename(merged, source);
          rawComplete = true;
        }
        await transcode(source, temp, job);
        const media = await mediaState(job, temp);
        if (!media.hasMp4) throw new Error('合成文件无有效画面');
        await fs.rename(temp, target);
        await settleRecording(job, {
          ...media,
          status: 'ready',
          hasRaw: true,
          ...(parts.length
            ? { chunks: parts.length, complete: job.complete && parts.length === job.chunks }
            : {}),
        });
        // Keep the complete WebM as an independent source alongside the MP4.
        for (const part of parts)
          await fs.rm(path.join(dir(job), part), { force: true }).catch(() => {});
      } catch {
        await fs.rm(temp, { force: true }).catch(() => {});
        await fs.rm(merged, { force: true }).catch(() => {});
        const hasRaw = rawComplete;
        const reason =
          job.reason ||
          (hasRaw ? 'MP4 合成失败，已保留原始 WebM。' : '暂时无法合并，已保留收到的录制片段。');
        if (job.status !== 'ready')
          await settleRecording(job, { status: 'failed', hasRaw, hasMp4: false, reason }).catch(
            () => {},
          );
      }
    });
    processing.set(job.id, task);
    queue = task.catch(() => {}).finally(() => processing.delete(job.id));
  }
  const storageFull = (message) => new RecordingError(507, message);
  async function recordedBytes(job) {
    if (Number.isFinite(job.bytes)) return job.bytes;
    let total = 0;
    for (const name of await chunks(job)) {
      try {
        total += (await fs.stat(path.join(dir(job), name))).size;
      } catch {}
    }
    return (job.bytes = total);
  }
  async function finish(job, complete, expected, reason, expectedEvents) {
    if (job.status !== 'recording') return;
    const count = (await chunks(job)).length;
    await save(job, {
      status: 'saving',
      chunks: count,
      ...(Number.isSafeInteger(expectedEvents) && expectedEvents >= 0 ? { expectedEvents } : {}),
      complete: complete && count === expected,
      reason: complete && count === expected ? '' : reason || '录制中断，保存已收到的片段。',
    });
    assemble(job);
  }
  function exclusive(job, action) {
    const pending = (job.pending || Promise.resolve()).then(() => {
      if (jobs.get(job.id) !== job) throw new RecordingError(404, '找不到这局录制。');
      return action();
    });
    job.pending = pending.catch(() => {});
    return pending;
  }
  async function recover() {
    if ((await fs.lstat(root).catch(() => null))?.isSymbolicLink()) throw unsafe();
    for (const name of await files(root)) {
      if (!idPattern.test(name)|| (archiveIds && !archiveIds.includes(name))) continue;
      try {
        await regularDirectory(path.join(root, name));
        if (!(await fs.lstat(path.join(root, name, 'recording.json'))).isFile()) continue;
        const job = JSON.parse(await fs.readFile(path.join(root, name, 'recording.json'), 'utf8'));
        if (!ownsName(job, name)) continue;
        jobs.set(job.id, job);
        await readTranscript(job);
        if(readOnly){
          if(job.status==='ready')job.hasMp4=(await fs.stat(output(job)).catch(()=>null))?.size>0;
          continue;
        }
        if (job.status === 'recording') await finish(job, false);
        else if (job.status === 'saving') assemble(job);
        else if (job.transcriptEntries.length) {
          const media =
            job.status === 'ready' ? await mediaState(job) : { hasMp4: false, mediaSha256: null };
          if (job.mediaSha256 && media.mediaSha256 !== job.mediaSha256) media.hasMp4 = false;
          Object.assign(job, media, { mediaSha256: job.mediaSha256 || media.mediaSha256 });
          await writeTranscript(job, job.transcriptEntries);
        }
      } catch {
        /* Other local files do not prevent recovery. */
      }
    }
  }
  function sweep() {
    for (const job of jobs.values())
      if (job.status === 'recording' && Date.now() >= job.liveUntil) {
        void exclusive(job, () =>
          Date.now() >= job.liveUntil ? finish(job, false) : undefined,
        ).catch(() => {});
      }
  }
  async function putChunk(req, job, index) {
    if (job.status !== 'recording') throw new RecordingError(409, '这局录制已经结束。');
    job.liveUntil = Date.now() + leaseMs;
    if (index > job.chunks) throw new RecordingError(409, '录制片段顺序不一致。');
    if (index < job.chunks) {
      req.resume();
      return;
    }
    if (Number(req.headers['content-length']) > chunkLimit)
      throw new RecordingError(413, '录制片段过大。');
    const used = await recordedBytes(job),
      declared = Number(req.headers['content-length']) || 0;
    const totalMessage =
      '本局录像已达到 ' + gb(maxTotalBytes) + ' GB 上限，已停止录制并保存已录片段。';
    const diskMessage = '磁盘剩余空间不足 ' + gb(minFreeBytes) + ' GB，已停止录制并保存已录片段。';
    if (used + declared > maxTotalBytes) {
      req.resume();
      await finish(job, false, undefined, totalMessage);
      throw storageFull(totalMessage);
    }
    const free = await freeBytes(root);
    if (free !== null && free - declared < minFreeBytes) {
      req.resume();
      await finish(job, false, undefined, diskMessage);
      throw storageFull(diskMessage);
    }
    const file = path.join(dir(job), String(index).padStart(9, '0') + '.chunk');
    let length = 0;
    try {
      // A complete chunk is renamed into place only after its bytes reach disk.
      await pipeline(
        Readable.from(
          (async function* () {
            for await (const buffer of req) {
              length += buffer.length;
              if (length > chunkLimit) throw new RecordingError(413, '录制片段过大。');
              if (used + length > maxTotalBytes) throw storageFull(totalMessage);
              const available = await freeBytes(root);
              if (available !== null && available - buffer.length < minFreeBytes)
                throw storageFull(diskMessage);
              yield buffer;
            }
          })(),
        ),
        createWriteStream(file + '.part'),
      );
      if (!length) throw new RecordingError(400, '录制片段为空。');
      await fs.rename(file + '.part', file);
      job.chunks++;
      job.bytes = used + length;
    } catch (error) {
      if (error?.status === 507 && job.status === 'recording')
        await finish(job, false, undefined, error.message);
      throw error;
    } finally {
      job.liveUntil = Date.now() + leaseMs;
      await fs.rm(file + '.part', { force: true }).catch(() => {});
    }
  }
  async function sendMedia(req, res, job, extension, download) {
    if (
      (extension === 'mp4' && job.status !== 'ready') ||
      (extension === 'webm' && (job.status !== 'failed' || !job.hasRaw))
    )
      throw new RecordingError(404, '此录像文件暂不可用。');
    const file = extension === 'mp4' ? output(job) : raw(job);
    const { size } = await fs.stat(file);
    let from = 0,
      to = size - 1,
      status = 200;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (match && (match[1] || match[2])) {
        from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
        if (match[1] && match[2]) to = Math.min(to, Number(match[2]));
      } else from = size;
      if (from >= size || from > to) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size });
        return res.end();
      }
      status = 206;
      res.setHeader('Content-Range', `bytes ${from}-${to}/${size}`);
    }
    res.writeHead(status, {
      'Content-Type': 'video/' + extension,
      'Content-Length': to - from + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${job.filename}.${extension}"`,
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(file, { start: from, end: to });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }
  async function handle(req, res, name) {
    try {
      const sameOrigin = 'http://' + req.headers.host;
      const reading = req.method === 'GET' || req.method === 'HEAD';
      if(readOnly && !reading)throw new RecordingError(403,'只读归档');
      if (!assertSameOrigin(req, { write: !reading }))
        throw new RecordingError(403, '请从游戏本机地址打开录制功能。');
      res.setHeader('Cache-Control', 'no-store');
      loaded ??= recover();
      await loaded;
      if (!readOnly && !interval) {
        interval = setInterval(sweep, 3000);
        interval.unref();
      }
      if (name === 'api/recordings') {
        if (req.method === 'GET' && new URL(req.url, sameOrigin).searchParams.has('library')) {
          const recordings = await Promise.all(
            [...jobs.values()]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map(libraryEntry),
          );
          return sendJSON(res, 200, { recordings });
        }
        if (req.method === 'GET')
          return sendJSON(res, 200, {
            recordings: [...jobs.values()]
              .filter((j) => j.chunks || j.status === 'saving')
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map(publicJob),
          });
        if (req.method === 'POST') {
          const {
            roomSize,
            story,
            capture,
            edition,
            perspective,
            gameId,
            target_platform,
            content_mode,
            source_version,
            frame_version,
            caption_version,
            title_version,
            review_status,
          } = await readJSON(
            req,
            4096,
          );
          let contentSpec;
          if (
            [
              target_platform,
              content_mode,
              source_version,
              frame_version,
              caption_version,
              title_version,
              review_status,
            ].some((value) => value !== undefined)
          ) {
            try {
              contentSpec = normalizeContentSpec({
                target_platform,
                content_mode,
                source_version,
                frame_version,
                caption_version,
                title_version,
                review_status,
              });
            } catch (error) {
              throw new RecordingError(400, error.message);
            }
          }
          if (
            edition === 'zodiac' &&
            (roomSize !== 12 || story || !['public', 'god'].includes(perspective))
          )
            throw new RecordingError(400, '星座局需固定十二席并选择观战视角。');
          if (
            capture &&
            (capture.version !== 'portrait-1080-v2' ||
              capture.width !== 1080 ||
              capture.height !== 1920 ||
              !['region', 'element'].includes(capture.mode) ||
              ![capture.sourceWidth, capture.sourceHeight].every(
                (n) => Number.isFinite(n) && n > 0 && n <= 16384,
              ) ||
              !capture.region ||
              capture.cropped === false ||
              Math.abs(capture.region.width - capture.region.height * 9 / 16) > 3 ||
              (capture.cropped && (capture.region.width !== capture.sourceWidth || capture.region.height !== capture.sourceHeight)) ||
              capture.region.width <= 0 ||
              capture.region.height <= 0 ||
              capture.region.x + capture.region.width > capture.sourceWidth + 1 ||
              capture.region.y + capture.region.height > capture.sourceHeight + 1 ||
              ![
                capture.region.x,
                capture.region.y,
                capture.region.width,
                capture.region.height,
              ].every((n) => Number.isFinite(n) && n >= 0 && n <= 16384))
          )
            throw new RecordingError(400, '录屏画面尺寸无效，请重新开始。');
          if (roomSize !== 6 && roomSize !== 12)
            throw new RecordingError(400, '录制房间人数无效。');
          await fs.mkdir(root, { recursive: true });
          const free = await freeBytes(root);
          if (free !== null && free < minFreeBytes)
            throw storageFull(
              '磁盘剩余空间不足 ' + gb(minFreeBytes) + ' GB，暂不能开始录制，请清理磁盘后重试。',
            );
          const id = randomUUID(),
            createdAt = new Date().toISOString();
          const job = {
            id,
            createdAt,
            roomSize,
            ...(typeof gameId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(gameId)
              ? { gameId }
              : {}),
            ...(edition === 'zodiac' ? { edition, perspective, cast: zodiac.roster() } : {}),
            ...(contentSpec ? { contentSpec } : {}),
            ...(capture
              ? {
                  capture: {
                    version: capture.version,
                    width: 1080,
                    height: 1920,
                    mode: capture.mode,
                    ...(capture.cropped === true ? {cropped:true} : {}),
                    sourceWidth: capture.sourceWidth,
                    sourceHeight: capture.sourceHeight,
                    region: capture.region,
                  },
                }
              : {}),
            story: story === true,
            complete: false,
            chunks: 0,
            transcriptEntries: [],
            transcriptCount: 0,
            status: 'recording',
            liveUntil: Date.now() + leaseMs,
            filename:
              'nightfall-' +
              createdAt.replace(/[:.]/g, '-').replace('Z', '') +
              '-' +
              roomSize +
              '-' +
              id,
          };
          await fs.mkdir(dir(job), { recursive: true });
          await save(job);
          jobs.set(id, job);
          return sendJSON(res, 201, publicJob(job));
        }
      }
      const match = /^api\/recordings\/([a-f0-9-]{36})(?:\/(.*))?$/.exec(name);
      const job = match && jobs.get(match[1]),
        action = match?.[2] || '';
      if (!job) throw new RecordingError(404, '找不到这局录制。');
      if (!action && req.method === 'DELETE') {
        return sendJSON(res, 200, await exclusive(job, () => removeRecording(job)));
      }
      if (job.deleting) throw new RecordingError(409, '正在清理此录像。');
      if (reading && (!action || action.startsWith('transcript')))
        await exclusive(job, () => refreshMedia(job));
      if (!action && req.method === 'GET') {
        await readTranscript(job);
        return sendJSON(res, 200, publicJob(job));
      }
      if (reading && /^media\/(mp4|webm)$/.test(action))
        return await sendMedia(
          req,
          res,
          job,
          action.slice(6),
          new URL(req.url, sameOrigin).searchParams.has('download'),
        );
      if (reading && /^transcript\/(json|txt|srt|vtt)$/.test(action)) {
        await readTranscript(job);
        return transcriptResponse(res, job, action.slice(11));
      }
      if (req.method === 'GET' && action === 'transcript') {
        await readTranscript(job);
        return sendJSON(res, 200, transcriptData(job, job.transcriptEntries));
      }
      if (req.method === 'PUT' && action === 'transcript') {
        const body = await readJSON(req, 2 * 1024 * 1024),
          incoming = Array.isArray(body?.entries) ? body.entries : [];
        const transcriptCount = await exclusive(job, async () => {
          if (body?.recordingId && body.recordingId !== job.id)
            throw new RecordingError(400, '台词录制编号不一致');
          await refreshMedia(job);
          const current = await readTranscript(job);
          const merged = new Map(current.map((entry) => [entry.id, entry]));
          let changed = false;
          for (const entry of incoming) {
            const existing = merged.get(entry?.id);
            if (existing?.syncRevision && existing.syncRevision >= (entry.syncRevision || 0))
              continue;
            const next = normalizeTranscriptEntry(entry, job, true);
            if (!next) continue;
            if (
              job.edition === 'zodiac' &&
              next.sequence != null &&
              [...merged.values()].some((e) => e.id !== next.id && e.sequence === next.sequence)
            )
              throw new RecordingError(400, next.id + ' · 序号重复');
            merged.set(next.id, next);
            changed = true;
          }
          if (changed) await writeTranscript(job, [...merged.values()]);
          return job.transcriptCount;
        });
        return sendJSON(res, 200, { recordingId: job.id, transcriptCount });
      }
      if (req.method === 'PUT' && /^chunks\/\d{1,7}$/.test(action)) {
        await exclusive(job, () => putChunk(req, job, Number(action.slice(7))));
        return sendJSON(res, 200, { chunks: job.chunks });
      }
      if (req.method === 'POST' && action === 'heartbeat') {
        if (job.status === 'recording') job.liveUntil = Date.now() + leaseMs;
        return sendJSON(res, 200, publicJob(job));
      }
      if (req.method === 'POST' && action === 'finish') {
        const { complete, expected, expectedEvents } = await readJSON(req, 2048);
        await exclusive(job, () =>
          finish(job, complete === true, expected, undefined, expectedEvents),
        );
        return sendJSON(res, 200, publicJob(job));
      }
      if (req.method === 'POST' && action === 'retry') {
        await exclusive(job, async () => {
          if (job.status === 'failed') {
            await save(job, { status: 'saving' });
            assemble(job);
          }
        });
        return sendJSON(res, 200, publicJob(job));
      }
      throw new RecordingError(405, '该录制操作不可用。');
    } catch (error) {
      if (!res.headersSent && !res.destroyed)
        sendJSON(res, error.status || 500, {
          error: { message: error.status ? error.message : '无法写入或读取本地录制目录。' },
        });
    }
  }
  return {
    handle,
    close() {
      clearInterval(interval);
      interval = null;
    },
  };
}
module.exports = { createRecordingAPI };
