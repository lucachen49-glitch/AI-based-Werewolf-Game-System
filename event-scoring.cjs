'use strict';

const WEIGHTS = Object.freeze({
  changed_winner: 100,
  wolf_collective_push: 90,
  verifiable_correction: 85,
  character_argument: 75,
  humorous_callback: 60,
  ordinary_vote: 20,
});

function scoreEvent(event = {}) {
  let score = WEIGHTS.ordinary_vote;
  let type = 'ordinary_vote';
  if (event.changesWinner) [score, type] = [WEIGHTS.changed_winner, 'changed_winner'];
  else if (Array.isArray(event.wolfSeats) && event.wolfSeats.length >= 2 && event.target != null)
    [score, type] = [WEIGHTS.wolf_collective_push, 'wolf_collective_push'];
  else if (event.factCorrection || event.correctsEventId)
    [score, type] = [WEIGHTS.verifiable_correction, 'verifiable_correction'];
  else if (event.argument || event.kind === 'conflict') [score, type] = [WEIGHTS.character_argument, 'character_argument'];
  else if (event.humor) [score, type] = [WEIGHTS.humorous_callback, 'humorous_callback'];
  const evidence = Array.isArray(event.evidenceRefs)
    ? event.evidenceRefs.filter(Boolean)
    : Array.isArray(event.sourceEventIds)
      ? event.sourceEventIds.filter(Boolean)
      : [];
  if (!evidence.length) score = Math.min(score, 30);
  return { ...event, score, type, evidenceSufficient: evidence.length > 0 };
}

function rankThemes(themes = [], max = 5) {
  const seen = new Set();
  return themes.map(scoreEvent).filter((row) => {
    const key = row.topic || row.id || JSON.stringify(row.sourceEventIds || []);
    if (seen.has(key) || !row.evidenceSufficient) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => b.score - a.score).slice(0, Math.min(5, max));
}

module.exports = { WEIGHTS, scoreEvent, rankThemes };
