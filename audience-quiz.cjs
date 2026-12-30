'use strict';

function copy(state) {
  return JSON.parse(JSON.stringify(state));
}

function createQuiz({ gameId, perspective = 'public' } = {}) {
  return {
    version: 3, active:"1:initial",
    gameId: gameId || null,
    perspective,
    predictions: {},
    roundSelections: {},
    wolfTeamPrediction: [],
    changes: [],
    skipped: false,
    lockedRounds: [],
    godViewSeen: perspective==="god",
  };
}

function isLocked(state){return state.godViewSeen || !!state.roundSelections[state.active]?.locked}
function beginRound(state,round,stage='initial'){
 if(!Number.isInteger(round)||round<=0||!['initial','pk'].includes(stage))throw Error('无效投票阶段')
 const next=restoreQuiz(state),key=round+':'+stage
 if(next.active===key)return next
 const rank=k=>Number(k.split(':')[0])*2+Number(k.endsWith(':pk'))
 if(rank(key)<rank(next.active))throw Error('历史竞猜不能改写')
 next.active=key;next.skipped=false
 next.changes.push({type:'round',key})
 return next
}
function chooseIdentity(state, seat, role) {
  const next = copy(state);
  if (isLocked(next)) throw new Error('本局竞猜已锁定');
  if(!Number.isInteger(Number(seat))||Number(seat)<1||Number(seat)>12)throw Error("座号无效")
  next.skipped=false;
  next.predictions[String(seat)] = { role: String(role), updatedAt: Date.now() };
  next.changes.push({ type: 'identity', seat: Number(seat), role: String(role), at: Date.now() });
  return next;
}

function chooseWolfTeam(state, seats) {
  const next = copy(state);
  if (isLocked(next)) throw new Error('本局竞猜已锁定');
  next.skipped=false;
  next.wolfTeamPrediction = [...new Set((seats || []).map(Number).filter((seat) => seat >= 1 && seat <= 12))].slice(0, 4);
  next.changes.push({ type: 'wolf-team', seats: next.wolfTeamPrediction, at: Date.now() });
  return next;
}

function skip(state) {
  const next = copy(state);
  if (isLocked(next)) throw new Error('本局竞猜已锁定');
  next.skipped = true;
  next.changes.push({ type: 'skip', at: Date.now() });
  return next;
}

function lockRound(state, round, { beforeVote = false, stage="initial" } = {}) {
  if (!beforeVote) throw new Error('竞猜必须在唱票前锁定');
  const next = beginRound(state,round,stage);
  if (next.roundSelections[next.active]?.locked)return next;
  next.roundSelections[next.active]={locked:true,round,stage,predictions:copy(next.predictions),wolfTeamPrediction:copy(next.wolfTeamPrediction),skipped:next.skipped};
  if (!next.lockedRounds.includes(round)) next.lockedRounds.push(round);
  return next;
}

function markGodView(state) {
  const next = copy(state);
  next.godViewSeen = true;
  return next;
}

function restoreQuiz(state) {
  const next = copy(state || {});
  return {
    version: 3,active:next.active||"1:initial",
    gameId: next.gameId || null,
    perspective: next.perspective === 'god' ? 'god' : 'public',
    predictions: next.predictions && typeof next.predictions === 'object' ? next.predictions : {},
    roundSelections: next.roundSelections && typeof next.roundSelections === 'object' ? next.roundSelections : {},
    wolfTeamPrediction: Array.isArray(next.wolfTeamPrediction) ? next.wolfTeamPrediction.map(Number) : [],
    changes: Array.isArray(next.changes) ? next.changes : [],
    skipped: next.skipped === true,
    lockedRounds: Array.isArray(next.lockedRounds) ? next.lockedRounds : [],
    godViewSeen: next.godViewSeen === true,
  };
}

function scoreQuiz(state, actualRoles = {}) {
  if (state.godViewSeen) return { eligible: false, reason: 'god_view_seen', score: 0, correct: [] };
  const last=Object.values(state.roundSelections||{}).filter(x=>x.locked&&!x.skipped).at(-1);
  if(!last&&state.skipped)return {eligible:false,score:0,reason:'skipped',correct:[]}
  const saved=last||state;
  const correct = Object.entries(saved.predictions || {}).filter(([seat, row]) => actualRoles[seat] === row.role || (row.role==='好人'&&['平民','预言家','女巫','守卫','猎人'].includes(actualRoles[seat]))).map(([seat]) => Number(seat));
  const actualWolves = Object.entries(actualRoles).filter(([, role]) => role === '狼人').map(([seat]) => Number(seat)).sort((a, b) => a - b);
  const teamCorrect = actualWolves.length===4 && JSON.stringify(actualWolves) === JSON.stringify([...saved.wolfTeamPrediction].sort((a, b) => a - b));
  return { eligible: true, reason: '', score: correct.length + (teamCorrect ? 2 : 0), correct, teamCorrect, title: correct.length >= 4 ? '真相猎手' : correct.length >= 2 ? '证据观察员' : '入场观众' };
}

const audienceQuizApi = { createQuiz, beginRound, isLocked, chooseIdentity, chooseWolfTeam, skip, lockRound, markGodView, restoreQuiz, scoreQuiz };
if (typeof module === 'object' && module.exports) module.exports = audienceQuizApi;
else globalThis.NightfallAudienceQuiz = audienceQuizApi;
