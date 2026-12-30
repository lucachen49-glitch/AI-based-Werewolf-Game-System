'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { setup } = require('./test-support/app-harness.cjs');
const { createReplay, scanReplayLeaks } = require('./perspective-replay.cjs');
const { extractDuels } = require('./duel-history.cjs');
const quiz = require('./audience-quiz.cjs');
const emotion = require('./emotion.cjs');
const covers = require('./cover-packaging.cjs');

const fixture = {
  gameId: 'g2',
  phase: 'ended',
  winner: '好人',
  players: [
    { seat: 3, name: '双子', role: '平民' },
    { seat: 8, name: '天蝎', role: '狼人' },
  ],
  events: [
    { id: 'night-1', publicOrder: 1, kind: 'wolf', private: true, visibility: 'god', actorRole: '狼人', target: 8 },
    { id: 'claim', publicOrder: 2, kind: 'speech', seat: 3, text: '8号连续弃票', visibility: 'public' },
    { id: 'reply', publicOrder: 3, kind: 'speech', seat: 8, text: '我只有第一轮弃票', visibility: 'public', replyTo: 'claim' },
    { id: 'reveal', publicOrder: 4, kind: 'winner', visibility: 'public', revealedRoles: { 3: '平民', 8: '狼人' } },
  ],
};

test('猜狼视角独立重放只保留公开事件，揭晓前不泄露夜间行动或身份', () => {
  const replay = createReplay(fixture, { perspective: 'public' });
  assert.equal(replay.replaySource, 'g2');
  assert.equal(replay.events.some((event) => event.id === 'night-1'), false);
  assert.equal(replay.players.find((player) => player.seat === 8).role, undefined);
  assert.deepEqual(replay.events.map((event) => event.id), ['claim', 'reply', 'reveal']);
  assert.deepEqual(scanReplayLeaks(replay), []);
});

test('上帝视角重放保留私有事件，重放不重新请求 AI 且结果可复现', () => {
  const one = createReplay(fixture, { perspective: 'god' });
  const two = createReplay(fixture, { perspective: 'god' });
  assert.equal(one.events.some((event) => event.id === 'night-1'), true);
  assert.deepEqual(one, two);
  assert.equal(one.aiRequests, 0);
});

test('双人对峙只在存在点名和回应时生成，历史证词绑定事件 ID', () => {
  const duels = extractDuels(fixture.events);
  assert.equal(duels.length, 1);
  assert.deepEqual(duels[0].eventIds, ['claim', 'reply']);
  assert.deepEqual(duels[0].seats, [3, 8]);
});

test('竞猜在唱票前锁定，查看上帝视角后不计盲猜成绩，刷新可恢复', () => {
  let state = quiz.createQuiz({ gameId: 'g2', perspective: 'public' });
  state = quiz.chooseIdentity(state, 8, '狼人');
  state = quiz.lockRound(state, 1, { beforeVote: true });
  assert.throws(() => quiz.chooseIdentity(state, 8, '平民'), /锁定/);
  state = quiz.restoreQuiz(JSON.parse(JSON.stringify(state)));
  const viewed = quiz.markGodView(state);
  const result = quiz.scoreQuiz(viewed, { 8: '狼人' });
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'god_view_seen');
});

test('情绪只由公开话语和压力触发，关闭后回退中性，不能读取真实阵营', () => {
  const publicEmotion = emotion.deriveEmotion({ text: '你为什么一直改票？', pressure: 'high', role: '狼人' });
  const sameText = emotion.deriveEmotion({ text: '你为什么一直改票？', pressure: 'high', role: '平民' });
  assert.equal(publicEmotion, sameText);
  assert.notEqual(publicEmotion, 'neutral');
  assert.equal(emotion.deriveEmotion({ text: '你为什么一直改票？', pressure: 'high', enabled: false }), 'neutral');
});

test('栏目封面与单集封面分离，每次输出三组有证据标题并阻止剧透', () => {
  const series = covers.buildCoverPackage({ target_platform: 'xhs', gameId: 'g2', perspective: 'public', series: true, evidence: [] });
  const episode = covers.buildCoverPackage({
    target_platform: 'xhs',
    gameId: 'g2',
    perspective: 'public',
    series: false,
    conflictSeats: [3, 8, 10],
    evidence: [{ eventId: 'claim', text: '8号连续弃票' }],
  });
  assert.equal(series.layout, 'series_cast');
  assert.equal(series.characterSeats.length, 12);
  assert.equal(episode.layout, 'episode_conflict');
  assert.ok(episode.characterSeats.length <= 3);
  assert.equal(episode.titleCandidates.length, 3);
  assert.ok(episode.titleCandidates.every((title) => title.evidenceIds.includes('claim')));
  assert.deepEqual(covers.validateCoverPackage(episode), []);
});

test('观战页和制作管理页以浏览器脚本顺序加载，不发生全局声明冲突', () => {
  const { context } = setup(new Map(), false, false, false, true, { zodiac: true });
  for (const file of [
    'audience-quiz.cjs',
    'production-management.cjs',
    'storage-manager.cjs',
    'season-mvp.cjs',
    'content-review.cjs',
    'production-studio.js',
  ])
    vm.runInContext(fs.readFileSync(file, 'utf8'), context);
  vm.runInContext(
    'audienceQuizState=NightfallAudienceQuiz.createQuiz({gameId:"ui-test",perspective:"public"});renderAudienceQuiz();initProductionStudio()',
    context,
  );
  assert.equal(vm.runInContext('typeof NightfallProduction', context), 'object');
  assert.equal(vm.runInContext('typeof NightfallStorage', context), 'object');
  assert.equal(vm.runInContext('typeof NightfallAudienceQuiz', context), 'object');
});
