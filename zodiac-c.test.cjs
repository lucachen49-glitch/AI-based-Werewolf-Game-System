'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('./engine.js');
const zodiac = require('./zodiac.js');

test('首夜候选排序可注入随机过程且不改变合法集合', () => {
  const game = new Game(12, () => 0.5);
  game.start();
  const wolf = game.players.findIndex((p) => p.role === '狼人');
  const legal = game.legalTargets(wolf, 'night');
  const order = game.candidateOrder(wolf, 'night', () => 0.37);
  assert.deepEqual([...order].sort((a,b) => a-b), [...legal].sort((a,b) => a-b));
  assert.equal(new Set(order).size, legal.length);
  let state = 0x12345678;
  for (let seed = 0; seed < 1000; seed += 1) {
    const shuffled = game.candidateOrder(wolf, 'night', () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 0x100000000;
    });
    assert.deepEqual([...shuffled].sort((a,b) => a-b), [...legal].sort((a,b) => a-b));
    assert.equal(new Set(shuffled).size, legal.length);
  }
});

test('发言目标范围使用阶段 C 的常规字数并保留遗言和 PK 独立配置', () => {
  assert.deepEqual([1,2,3,4].map((round) => {
    const p=zodiac.speechPolicy({round});
    return [p.min,p.max,p.limit];
  }), [[40,70,70],[60,100,100],[80,120,120],[80,150,150]]);
  assert.equal(zodiac.speechPolicy({round:2,pk:true}).limit,110);
  assert.equal(zodiac.speechPolicy({round:2,lastWords:true}).limit,160);
});

test('每位星座配置可观察的取证、改票、受压和边界行为', () => {
  assert.equal(zodiac.cast.length, 12);
  for (const profile of zodiac.cast) {
    for (const key of ['evidenceHabit','voteChangeCondition','pressureResponse','wolfStrategy','expressionBoundary'])
      assert.equal(typeof profile[key], 'string');
  }
});

test('讨论索引记录主张、证据、回应和新增判断', () => {
  const result = zodiac.claimIndex({
    speeches: [
      {sequence:1,seat:1,round:1,text:'我怀疑8号，因为他撤回了昨天的解释。',evidenceRefs:['event-1']},
      {sequence:2,seat:8,round:1,text:'我回应1号，我只是记错了。',evidenceRefs:['event-2']},
    ],
  });
  assert.equal(result.length,2);
  assert.deepEqual(Object.keys(result[0]).sort(),['coreClaims','evidenceRefs','newJudgment','responses','round','seat','sequence']);
  assert.deepEqual(result[0].responses,[2]);
});

