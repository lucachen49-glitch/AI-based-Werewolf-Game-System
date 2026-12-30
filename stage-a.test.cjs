'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { direct } = require('./zodiac-director.cjs');
const { resolveSource } = require('./zodiac-source.cjs');

const M3 = '9643e7d2-692c-4fd1-830b-53e74693d474';
const M2 = '6c3a2416-4dac-4d34-985c-608f5f854dd5';
const M6 = 'c07bf465-0278-44ef-b730-c0e4e7678add';
const source = (id) => resolveSource(id).transcript;

test('M6 automatically ranks the public final shot and delays role reveal to its win event', () => {
  const result = direct(source(M6));
  const selected = result.items[0];
  assert.equal(selected.type, 'decisive-shot');
  assert.equal(selected.sourceFacts.lastWolf, true);
  assert.deepEqual([selected.sourceFacts.shooter, selected.sourceFacts.target], [7, 4]);
  assert.equal(selected.revealsAtEventId, selected.sourceEventIds.at(-1));
  assert.equal(selected.earliestReveal, selected.sources.at(-1).startedMs);
  assert.match(selected.sources[0].text, /7\s*号玩家昨夜出局/);
  assert.match(selected.sources[1].text, /带走\s*4\s*号/);
});

test('M3 ranks two complete voting rounds with distinct ballot evidence and terminal identity check', () => {
  const transcript = source(M3);
  const selected = direct(transcript).items.slice(0, 3).find(item => item.type === 'cross-round-reversal');
  assert.ok(selected);
  assert.deepEqual(selected.sourceFacts.targets, [3, 7]);
  assert.deepEqual(selected.sourceFacts.roleFacts, { 3: '平民', 7: '狼人' });
  assert.deepEqual(selected.sourceFacts.ballots, [12, 11]);
  const ids = new Set(selected.sourceEventIds);
  const rounds = selected.sourceFacts.rounds;
  const groups = rounds.map(round => transcript.entries.filter(e => e.eventKind === 'vote-reveal' && e.round === round));
  assert.deepEqual(groups.map(group => group.filter(e => ids.has(e.id)).length), [12, 11]);
  for (const summary of transcript.entries.filter(e => e.eventKind === 'vote-summary' && rounds.includes(e.round)))
    assert.ok(ids.has(summary.id));
  const outcome = transcript.entries.find(e => e.eventKind === 'winner');
  assert.ok(ids.has(outcome.id));
  assert.equal(selected.revealsAtEventId, outcome.id);
  assert.ok(selected.sources.filter(e => e.kind === 'dialogue' && rounds.includes(e.round)).length > 10);
});

test('ranking follows shifted source time and withdraws conclusions when decisive evidence is removed', () => {
  const shifted = structuredClone(source(M6));
  for (const event of shifted.entries) { event.startedMs += 1700; event.endedMs += 1700; }
  const before = direct(source(M6)).items[0];
  const after = direct(shifted).items[0];
  assert.equal(after.earliestReveal, before.earliestReveal + 1700);
  const missingShot = structuredClone(source(M6));
  missingShot.entries = missingShot.entries.filter(e => e.eventKind !== 'hunter-result');
  assert.ok(!direct(missingShot).items.some(item => item.type === 'decisive-shot'));
  const wrongRole = structuredClone(source(M6));
  wrongRole.entries.find(e => e.eventKind === 'winner').revealedRoles[3] = '平民';
  assert.ok(!direct(wrongRole).items.some(item => item.type === 'decisive-shot'));
});

test('M2 without a hunter shot receives no fabricated decisive-shot candidate', () => {
  const result = direct(source(M2));
  assert.ok(!result.items.some(item => item.type === 'decisive-shot'));
});
