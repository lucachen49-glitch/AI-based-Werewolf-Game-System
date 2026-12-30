'use strict';

function extractDuels(events = []) {
  const byId = new Map(events.map((event) => [event.id, event]));
  return events
    .filter((event) => event.replyTo && byId.has(event.replyTo) && event.seat != null)
    .map((reply) => {
      const point = byId.get(reply.replyTo);
      if (point.seat == null || point.seat === reply.seat || !point.text || !reply.text) return null;
      return {
        id: `duel-${point.id}-${reply.id}`,
        seats: [point.seat, reply.seat],
        eventIds: [point.id, reply.id],
        round: reply.round ?? point.round ?? null,
        pointText: point.text,
        responseText: reply.text,
      };
    })
    .filter(Boolean);
}

const duelHistoryApi = { extractDuels };
if (typeof module === 'object' && module.exports) module.exports = duelHistoryApi;
else globalThis.NightfallDuelHistory = duelHistoryApi;
