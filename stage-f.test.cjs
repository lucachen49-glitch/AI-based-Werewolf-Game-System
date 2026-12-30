'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const production = require('./production-management.cjs');
const storage = require('./storage-manager.cjs');
const season = require('./season-mvp.cjs');
const content = require('./content-review.cjs');

test('制作管理可恢复中断，只重跑失败或输入指纹变化的步骤，并保留计费标记', () => {
  let project = production.createProject({ gameId: 'g2', target_platform: 'xhs' });
  project = production.recordStep(project, 'import', { status: 'passed', inputFingerprint: 'a' });
  project = production.recordStep(project, 'voice', {
    status: 'failed',
    inputFingerprint: 'b',
    error: '音频缺失',
    charged: true,
  });
  const resumed = production.resumeProject(project, { import: 'a', voice: 'c' });
  assert.deepEqual(resumed.rerun, ['voice']);
  assert.equal(resumed.project.steps.voice.charged, true);
  assert.equal(resumed.project.steps.import.status, 'passed');
  assert.equal(production.acquireRunLock('g2', 'owner-a'), true);
  assert.equal(production.acquireRunLock('g2', 'owner-b'), false);
  assert.equal(production.releaseRunLock('g2', 'owner-b'), false);
  assert.equal(production.releaseRunLock('g2', 'owner-a'), true);
});

test('存储清理默认只生成预览，并保护原片、批准录音、成片、运行中工程和目录外路径', () => {
  const report = storage.planCleanup({
    root: 'D:/wolf-video',
    entries: [
      { path: 'D:/wolf-video/tmp/a.wav', bytes: 10, kind: 'cache', ageDays: 40 },
      { path: 'D:/wolf-video/output/recordings/g2.mp4', bytes: 20, kind: 'original', ageDays: 40 },
      { path: 'D:/wolf-video/audio/g2-approved.wav', bytes: 30, kind: 'approved_audio', ageDays: 40 },
      { path: 'D:/wolf-video/runs/g2', bytes: 40, kind: 'running', ageDays: 40 },
      { path: 'C:/outside/keep.bin', bytes: 50, kind: 'cache', ageDays: 40 },
    ],
    olderThanDays: 14,
  });
  assert.equal(report.apply, false);
  assert.deepEqual(report.reclaimable.map((row) => row.path), ['D:/wolf-video/tmp/a.wav']);
  assert.ok(report.protected.some((row) => row.kind === 'original'));
  assert.ok(report.issues.some((row) => row.kind === 'outside_root'));
  assert.equal(storage.validateCleanupPlan(report).length, 0);
});

test('赛季统计按 gameId 去重，排除测试和未完成局，公布公式并能复算并列 MVP', () => {
  const games = [
    { gameId: 'g1', status: 'complete', winner: '好人', players: [{ characterId: 'aries', seat: 1, role: '平民', alive: true, keyVotes: 1 }] },
    { gameId: 'g1', status: 'complete', winner: '好人', source: 'xhs', players: [{ characterId: 'aries', seat: 1, role: '平民', alive: true, keyVotes: 1 }] },
    { gameId: 'g2', status: 'test', winner: '狼人', players: [{ characterId: 'aries', seat: 1, role: '狼人', alive: false }] },
    { gameId: 'g3', status: 'complete', winner: null, players: [{ characterId: 'taurus', seat: 2, role: '狼人', alive: true }] },
  ];
  const result = season.aggregateSeason(games, { seasonId: 's1' });
  assert.equal(result.games.counted, 1);
  assert.equal(result.games.excluded, 2);
  assert.equal(result.formula.version, 1);
  assert.equal(result.players[0].characterId, 'aries');
  assert.ok(result.players[0].evidence.length > 0);
  assert.deepEqual(season.recalculateMvp(result), result.mvp);
});

test('内容复盘缺失指标显示未知，只比较同平台同类型，并限制每次实验一个主要变量', () => {
  const result = content.reviewContent([
    {
      gameId: 'g1', target_platform: 'xhs', perspective: 'public', version: 'v1',
      title: '标题 A', cover: 'cover-a', durationSec: 60, topicId: 't1',
      window: '2026-W52', metrics: { views: 100, saves: null, comments: 4 },
      source: 'platform-export', denominator: { views: 100 },
    },
    {
      gameId: 'g2', target_platform: 'douyin', perspective: 'public', version: 'v1',
      title: '标题 B', cover: 'cover-b', durationSec: 55, topicId: 't2',
      window: '2026-W52', metrics: { views: 200 }, source: 'manual', denominator: { views: 200 },
    },
  ], { target_platform: 'xhs', content_mode: 'episode' });
  assert.equal(result.rows[0].metrics.saves, '未知');
  assert.equal(result.rows.length, 1);
  assert.equal(content.validateExperiment({ changed: ['title', 'cover'] }).length, 1);
  assert.equal(content.validateExperiment({ changed: ['title'] }).length, 0);
  assert.ok(result.recommendations.every((row) => row.action && !row.autoPublish));
});
