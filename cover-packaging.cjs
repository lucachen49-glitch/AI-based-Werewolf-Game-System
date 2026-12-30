'use strict';

function buildCoverPackage({ target_platform, gameId, perspective = 'public', series = false, conflictSeats = [], evidence = [] } = {}) {
  const source = evidence.map((row) => ({ eventId: String(row.eventId), text: String(row.text || '') })).filter((row) => row.text);
  const seats = series ? Array.from({ length: 12 }, (_, index) => index + 1) : [...new Set(conflictSeats.map(Number).filter((seat) => seat >= 1 && seat <= 12))].slice(0, 3);
  const layout = series ? 'series_cast' : 'episode_conflict';
  const evidenceIds = source.map((row) => row.eventId);
  const titleCandidates = series
    ? ['十二星座狼人杀 · 今晚谁最会演？', '十二人同桌，证据决定站队', '每一票都能回放的狼人杀']
    : [
        '这句指控，票型真的支持吗？',
        '一轮弃票引发的正面对峙',
        '先看证据，再决定站谁',
      ].map((text) => ({ text, evidenceIds }));
  return {
    schemaVersion: 1,
    target_platform,
    gameId,
    perspective,
    layout,
    characterSeats: seats,
    evidence: source,
    titleCandidates,
    spoilerPolicy: perspective === 'public' ? 'no_identity_before_reveal' : 'god_allowed',
  };
}

function validateCoverPackage(row = {}) {
  const issues = [];
  if (!['douyin', 'xhs', 'bili'].includes(row.target_platform)) issues.push({ kind: 'invalid_platform' });
  if (!['series_cast', 'episode_conflict'].includes(row.layout)) issues.push({ kind: 'invalid_layout' });
  if (!Array.isArray(row.characterSeats) || row.characterSeats.length > (row.layout === 'series_cast' ? 12 : 3)) issues.push({ kind: 'too_many_characters' });
  if (!Array.isArray(row.titleCandidates) || row.titleCandidates.length !== 3) issues.push({ kind: 'title_candidates_required' });
  if (row.layout === 'episode_conflict' && (!row.evidence?.length || row.titleCandidates.some((title) => !title.evidenceIds?.length))) issues.push({ kind: 'evidence_required' });
  return issues;
}

const coverPackagingApi = { buildCoverPackage, validateCoverPackage };
if (typeof module === 'object' && module.exports) module.exports = coverPackagingApi;
else globalThis.NightfallCoverPackaging = coverPackagingApi;
