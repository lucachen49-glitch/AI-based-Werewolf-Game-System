'use strict';

function valueOrUnknown(value) {
  return value === null || value === undefined || value === '' ? '未知' : value;
}

function validateExperiment({ changed = [] } = {}) {
  return changed.length <= 1 ? [] : [{ kind: 'multiple_primary_variables', changed: [...changed] }];
}

function reviewContent(records = [], { target_platform = null, content_mode = null, window = null } = {}) {
  const rows = records.filter((row) => (!target_platform || row.target_platform === target_platform) && (!content_mode || row.content_mode === content_mode || !row.content_mode) && (!window || row.window === window)).map((row) => ({ ...row, metrics: Object.fromEntries(Object.entries(row.metrics || {}).map(([key, value]) => [key, valueOrUnknown(value)])), denominator: row.denominator || {}, source: row.source || 'unknown' }));
  const recommendations = [];
  if (rows.some((row) => row.metrics.views === '未知')) recommendations.push({ action: '补充平台导出数据', reason: '缺少播放量分母', autoPublish: false });
  if (rows.some((row) => row.metrics.saves === '未知')) recommendations.push({ action: '在同平台同类型样本中补录收藏指标', reason: '收藏数据未知', autoPublish: false });
  return { schemaVersion: 1, filters: { target_platform, content_mode, window }, rows, recommendations };
}

function createContentRecord(input = {}) {
  return { content_mode:input.content_mode||"unknown",sampleSize:valueOrUnknown(input.sampleSize),trafficSource:valueOrUnknown(input.trafficSource),metricNames:input.metricNames||{}, gameId: input.gameId || null, target_platform: input.target_platform || 'unknown', perspective: input.perspective || 'unknown', version: input.version || 'unknown', title: input.title || '未知', cover: input.cover || '未知', durationSec: valueOrUnknown(input.durationSec), topicId: input.topicId || '未知', window: input.window || '未知', metrics: Object.fromEntries(Object.entries(input.metrics || {}).map(([key, value]) => [key, valueOrUnknown(value)])), denominator: input.denominator || {}, source: input.source || 'manual' };
}

const contentReviewApi = { valueOrUnknown, validateExperiment, reviewContent, createContentRecord };
if (typeof module === 'object' && module.exports) module.exports = contentReviewApi;
else globalThis.NightfallContentReview = contentReviewApi;
