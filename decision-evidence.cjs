'use strict';

function recordDecision(action = {}, evidence = {}, visibleEvents = []) {
  const byId = new Map(visibleEvents.filter((event) => !event.private && event.visibility === 'public' && Number.isInteger(event.publicOrder) && event.publicOrder <= (evidence.publicOrder ?? evidence.capturedPublicOrder ?? Infinity)).map((event) => [event.id, event]));
  const refs = [...new Set(Array.isArray(evidence.refs) ? evidence.refs : [])];
  for (const ref of refs) if (!byId.has(ref)) throw new Error(`决策证据必须来自当时公开事件: ${ref}`);
  const summary = String(evidence.summary || '').trim();
  if (summary.length > 240) throw new Error('决策证据摘要过长');
  return {
    ...action,
    decisionEvidence: {
      refs,
      summary,
      capturedPublicOrder: Math.max(0, ...refs.map((ref) => byId.get(ref).publicOrder || 0)),
      privateThoughts: undefined,
    },
  };
}

function validateEvidence(row, visibleEvents = []) {
  try {
    recordDecision({}, row, visibleEvents);
    return { valid: true, issues: [] };
  } catch (error) {
    return { valid: false, issues: [error.message] };
  }
}

module.exports = { recordDecision, validateEvidence };
