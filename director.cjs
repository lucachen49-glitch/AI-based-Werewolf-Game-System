'use strict';

const { rankThemes } = require('./event-scoring.cjs');

function eventRows(snapshot) {
  return [...(snapshot.logs || []), ...(snapshot.publicEvents || [])].filter((event) => !event.private && event.visibility !== 'private');
}

function analyzeGame(snapshot = {}, { maxThemes = 5 } = {}) {
  if (snapshot.entries) return require('./zodiac-director.cjs').direct(snapshot).items.slice(0,maxThemes);
  if (snapshot.phase !== 'ended' && !snapshot.winner) throw new Error('导演分析只读取已完成对局');
  const events = eventRows(snapshot);
  const ids = new Set(events.map((event) => event.id).filter(Boolean));
  const candidates = [];
  for (const speech of snapshot.speechHistory || snapshot.speeches || []) {
    const refs = (speech.evidenceRefs || []).filter((id) => ids.has(id));
    if (refs.length) candidates.push({
      id: `speech-${speech.id || speech.publicOrder}`,
      topic: `围绕${speech.seat || ''}号的证据争论`,
      sourceEventIds: refs,
      start: speech.startedMs ?? speech.publicOrder ?? 0,
      end: speech.endedMs ?? speech.publicOrder ?? 0,
      earliestReveal: Math.min(...refs.map((id) => events.find((event) => event.id === id)?.publicOrder ?? 0)),
      necessaryContext: '保留被引用的公开事件和回应',
      visiblePerspective: snapshot.perspective || 'public',
      endingQuestion: '这份证据是否足以改变投票？',
      uncertainty: [],
      argument: true,
      evidenceRefs: refs,
    });
  }
  for (const vote of (snapshot.voteHistory || []).filter((row) => row.ballots)) {
    const matches=events.filter(e=>(e.round===vote.round||e.round==null)&&
      (e.stage===vote.stage||e.voteRound===vote.stage||e.kind==='vote'&&e.stage==null&&e.voteRound==null));
    const voteEvent=matches.length===1&&(matches[0].round!=null||snapshot.voteHistory.length===1)?matches[0]:null;
    const refs = [voteEvent?.id].filter(Boolean);
    if (refs.length) candidates.push({
      id: `vote-${vote.round}-${vote.stage}`,
      topic: `${vote.stage === 'pk' ? 'PK复投' : '首投'}票型`,
      sourceEventIds: refs,
      start: vote.publicOrder ?? 0,
      end: vote.publicOrder ?? 0,
      earliestReveal: vote.publicOrder ?? 0,
      necessaryContext: '保留逐票、资格和结算结果',
      visiblePerspective: snapshot.perspective || 'public',
      endingQuestion: '票型与公开理由是否一致？',
      uncertainty: [],
      evidenceRefs: refs,
    });
  }
  return rankThemes(candidates, maxThemes).map((theme) => ({
    ...theme,
    title: theme.topic,
    revealAfter: theme.earliestReveal,
  }));
}

module.exports = { analyzeGame, eventRows, direct:require('./zodiac-director.cjs').direct };
