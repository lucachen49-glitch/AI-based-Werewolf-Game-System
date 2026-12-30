'use strict';

const crypto = require('node:crypto');
const { normalizeContentSpec } = require('./content-mode.cjs');

const EVENT_SCHEMA_VERSION = 4;
const captionKinds = new Set(['voting', 'vote-reveal', 'vote-summary', 'pk']);
function audioModeFor(entry) {
  return entry.kind === 'commentary' && captionKinds.has(entry.eventKind)
    ? 'caption_only'
    : 'voice';
}
function recordingState(job, entries) {
  const complete = job.status === 'ready' && job.complete === true;
  const sourceImportable =
    complete &&
    job.hasMp4 === true &&
    Boolean(job.mediaSha256) &&
    entries.length > 0 &&
    (job.expectedEvents == null || entries.length === job.expectedEvents) &&
    entries.every(
      (e) => (!job.perspective || (e.eventKind && e.visibility === (['night-cue','guard','wolf','seer','save','poison','witch-idle','hunter'].includes(e.eventKind)?'god':'public'))) && e.endedMs > e.startedMs && !['interrupted', 'failed'].includes(e.speechStatus),
    );
  const needsRebuild = !!job.capture && (job.capture.cropped!==true || job.framingFailed===true);
  const materialReady = sourceImportable && !needsRebuild;
  return {
    sourceImportable, needsRebuild, machineChecked:false, humanReviewed:false,
    complete,
    archiveReadable: entries.length > 0,
    materialReady,
    publishable: false,
    releaseReady: false,
  };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stable(value[key])]),
    );
  return value;
}

function digest(value) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(stable(value)))
    .digest('hex');
}

function eventFingerprint(entry) {
  return digest({
    id: entry.id,
    sequence: entry.sequence ?? null,
    kind: entry.kind ?? 'dialogue',
    eventKind: entry.eventKind ?? null,
    phase: entry.phase ?? '',
    stage: entry.stage ?? null,
    name: entry.name ?? '',
    captionPages: entry.captionPages ?? [],
    revealedRoles: entry.revealedRoles ?? null,
    eligibleVoters: entry.eligibleVoters ?? null,
    pkCandidates: entry.pkCandidates ?? null,
    visibility: entry.visibility ?? 'public',
    protectedIntervals: entry.protectedIntervals ?? [],
    waits: entry.waits ?? [],
    seat: entry.seat ?? null,
    voter: entry.voter ?? null,
    target: entry.target ?? null,
    round: entry.round ?? null,
    characterId: entry.characterId ?? null,
    text: entry.text ?? '',
    spokenText: entry.spokenText ?? null,
    audioMode: entry.audioMode ?? 'voice',
    startedMs: entry.startedMs ?? 0,
    endedMs: entry.endedMs ?? 0,
  });
}

function recordingManifest(job, entries = []) {
  const normalized = [...entries].sort(
    (a, b) =>
      (a.startedMs ?? 0) - (b.startedMs ?? 0) ||
      (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER) ||
      String(a.id).localeCompare(String(b.id)),
  );
  const contentSpec = job.contentSpec
    ? normalizeContentSpec(job.contentSpec)
    : undefined;
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    recordingId: job.id,
    status: job.status,
    ...recordingState(job, normalized),
    hasMp4: job.hasMp4 === true,
    mediaSha256: job.mediaSha256 ?? null,
    gameId: job.gameId ?? null,
    perspective: job.perspective ?? null,
    ...(contentSpec ? { contentSpec } : {}),
    entries: normalized.map((entry) => ({
      id: entry.id,
      eventFingerprint: eventFingerprint(entry),
      audioMode: entry.audioMode || 'voice',
      startedMs: entry.startedMs,
      endedMs: entry.endedMs,
    })),
  };
}

function isPublishableRecording(job) {
  return Boolean(
    job &&
    job.releaseReady === true && job.humanReviewed === true && job.machineChecked === true &&
    job.status === 'ready' &&
    job.complete === true &&
    job.hasMp4 !== false &&
    (job.hasRaw !== true || job.hasMp4 === true),
  );
}

module.exports = {
  EVENT_SCHEMA_VERSION,
  audioModeFor,
  recordingState,
  stable,
  digest,
  eventFingerprint,
  recordingManifest,
  isPublishableRecording,
};
