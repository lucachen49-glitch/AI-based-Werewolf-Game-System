'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { safeEntry } = require('./agent-log.cjs');

test('请求诊断保留逻辑动作编号、尝试次数和失败类型', () => {
  const row = safeEntry({
    event: 'failed',
    requestId: 'req-1',
    logicalActionId: 'logical-1',
    attemptNumber: 2,
    failureType: 'timeout',
    code: 'UPSTREAM_TIMEOUT',
    task: 'vote',
    gameId: 'game-1',
    seat: 1,
    round: 2,
  });
  assert.equal(row.logicalActionId, 'logical-1');
  assert.equal(row.attemptNumber, 2);
  assert.equal(row.failureType, 'timeout');
});

test('非法请求追踪字段不会进入诊断日志', () => {
  const row = safeEntry({
    event: 'failed',
    requestId: 'req-1',
    logicalActionId: 'bad value',
    attemptNumber: -1,
    failureType: 'unknown',
  });
  assert.equal('logicalActionId' in row, false);
  assert.equal('attemptNumber' in row, false);
  assert.equal('failureType' in row, false);
});
