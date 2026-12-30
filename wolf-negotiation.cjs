'use strict';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class WolfNegotiation {
  constructor({ enabled = false, maxRounds = 2, budget = 3, maxMessageChars = 240 } = {}) {
    this.enabled = Boolean(enabled);
    this.maxRounds = Math.max(0, Math.min(4, Number(maxRounds) || 0));
    this.budget = Math.max(0, Math.min(12, Number(budget) || 0));
    this.maxMessageChars = Math.max(40, Math.min(1000, Number(maxMessageChars) || 240));
    this.sessions = new Map();
  }

  start({ round, wolfIds = [] } = {}) {
    const ids = [...new Set(wolfIds.filter(Number.isInteger))].sort((a, b) => a - b);
    const session = this.sessions.get(round);
    if (session) return clone(session);
    const next = {
      round,
      mode: this.enabled ? 'experimental' : 'classic',
      wolfIds: ids,
      messages: [],
      used: 0,
      finalized: null,
      fallback: this.enabled ? null : 'classic_flow',
    };
    this.sessions.set(round, next);
    return clone(next);
  }

  _session(round) {
    const session = this.sessions.get(round);
    if (!session) throw new Error('狼队协商尚未开始');
    return session;
  }

  message({ round, sender, content, recipients = [] } = {}) {
    const session = this._session(round);
    if (!this.enabled) throw new Error('经典模式关闭狼队私密协商');
    if(session.finalized || session.messages.filter(m=>m.sender===sender).length>=this.maxRounds)throw Error('协商轮数已用尽');
    if (session.used >= this.budget) throw new Error('狼队协商预算已用尽');
    if (!session.wolfIds.includes(sender)) throw new Error('只有存活狼人可以协商');
    const text = String(content || '').trim();
    if (!text || text.length > this.maxMessageChars) throw new Error('狼队协商消息长度无效');
    const targetIds = [...new Set(recipients.filter((id) => session.wolfIds.includes(id)))];
    if (!targetIds.length) throw new Error('狼队协商必须指定队友');
    const row = { id: `${round}-${session.messages.length + 1}`, round, sender, recipients: targetIds, content: text };
    session.messages.push(row);
    session.used += 1;
    return clone(row);
  }

  finalize({ round, actionId, choices = {} } = {}) {
    const session = this._session(round);
    if (session.finalized) return clone(session.finalized);
    const safeChoices = Object.fromEntries(session.wolfIds.map((id) => [id, choices[id] ?? null]));
    session.finalized = { actionId: String(actionId || `${round}-final`), round, choices: safeChoices, fallback: false };
    return clone(session.finalized);
  }

  viewFor({ viewerId, round, alive=true } = {}) {
    const session = this._session(round ?? [...this.sessions.keys()].at(-1));
    return alive && session.wolfIds.includes(viewerId) ? clone(session.messages.filter(m=>m.sender===viewerId||m.recipients.includes(viewerId))) : [];
  }

  publicView() {
    return [];
  }
}

module.exports = { WolfNegotiation };
