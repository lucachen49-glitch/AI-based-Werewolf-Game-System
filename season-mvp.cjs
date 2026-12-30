'use strict';

const FORMULA = { version: 1, name: 'evidence_score', weights: { win: 3, survival: 1, keyVote: 1, skill: 1, reasoning: 2, disguise: 2 }, exclusions: ['test', 'unfinished', 'rehearsal', 'no_winner'] };

function canonicalGames(games = []) {
  const map = new Map();
  const excluded = [];
  for (const game of games) {
    const status = String(game.status || 'complete');
    if (FORMULA.exclusions.includes(status)) {
      excluded.push({ gameId: game.gameId, status });
      continue;
    }
    if (!game.gameId || !game.winner) {
      excluded.push({ gameId: game.gameId || null, status: game.winner ? status : 'no_winner' });
      continue;
    }
    if (!map.has(game.gameId)) map.set(game.gameId, game);
  }
  return { games: [...map.values()], excluded };
}

function playerScore(player, game) {
  const winning = (player.role === '狼人' && game.winner === '狼人') || (player.role !== '狼人' && game.winner === '好人');
  return (winning ? FORMULA.weights.win : 0) + (player.alive ? FORMULA.weights.survival : 0) + (Number(player.keyVotes) || 0) * FORMULA.weights.keyVote + (Number(player.skill) || 0) * FORMULA.weights.skill + (Number(player.reasoning) || 0) * FORMULA.weights.reasoning + (Number(player.disguise) || 0) * FORMULA.weights.disguise;
}

function aggregateSeason(games = [], { seasonId = null } = {}) {
  const canonical = canonicalGames(games);
  const map = new Map();
  for (const game of canonical.games) {
    for (const player of game.players || []) {
      if (!player.characterId) continue;
      const row = map.get(player.characterId) || { characterId: player.characterId, games: 0, wins: 0, alive: 0, score: 0, roles: {}, evidence: [] };
      const winning = (player.role === '狼人' && game.winner === '狼人') || (player.role !== '狼人' && game.winner === '好人');
      row.games++;
      if (winning) row.wins++;
      if (player.alive) row.alive++;
      row.roles[player.role || '未知'] = (row.roles[player.role || '未知'] || 0) + 1;
      row.score += playerScore(player, game);
      row.evidence.push({ gameId: game.gameId, seat: player.seat, role: player.role || '未知',alive:!!player.alive,winning,keyVotes:player.keyVotes??null,skill:player.skill??null,reasoning:player.reasoning??null,disguise:player.disguise??null,source:player.scoreEvidence??[],score: playerScore(player, game) });
      map.set(player.characterId, row);
    }
  }
  const players = [...map.values()].map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : null, survivalRate: row.games ? row.alive / row.games : null })).sort((a, b) => b.score - a.score || a.characterId.localeCompare(b.characterId));
  const top = players.length ? players[0].score : null;
  return { seasonId, formula: FORMULA, games: { counted: canonical.games.length, excluded: canonical.excluded.length, excludedRows: canonical.excluded }, players, mvp: players.filter((row) => row.score === top).map((row) => row.characterId) };
}

function recalculateMvp(result) {
  const top = result.players.length ? Math.max(...result.players.map((row) => row.score)) : null;
  return result.players.filter((row) => row.score === top).map((row) => row.characterId);
}

const seasonMvpApi = { FORMULA, canonicalGames, aggregateSeason, recalculateMvp };
if (typeof module === 'object' && module.exports) module.exports = seasonMvpApi;
else globalThis.NightfallSeason = seasonMvpApi;
