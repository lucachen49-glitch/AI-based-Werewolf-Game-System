const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Game, ROLES } = require('./engine.js');
function fixed(size = 6) {
  const g = new Game(size, () => 0.4);
  g.start();
  g.players.forEach((p, i) => (p.role = ROLES[size][i]));
  return g;
}

test('六与十二人女巫用药前条件、未生效原因与最终结算一致', () => {
  const O = require('./observer.js');
  for (const size of [6, 12])
    for (const kind of [
      'save',
      'poison',
      'unused',
      'spent',
      'no-victim',
      'self',
      'invalid',
      'save-spent',
      'poison-spent',
    ]) {
      const g = fixed(size),
        w = size === 6 ? 3 : 5,
        target = size === 6 ? 4 : 8;
      if (kind === 'self') g.round = 2;
      if (kind === 'spent') g.potions = { save: false, poison: false };
      if (kind === 'save-spent') g.potions.save = false;
      if (kind === 'poison-spent') g.potions.poison = false;
      const victim = kind === 'no-victim' ? null : kind === 'self' ? w : target;
      const action = {
        save: ['save', 'no-victim', 'self', 'save-spent'].includes(kind),
        poison:
          kind === 'poison' ? target : kind === 'invalid' ? w : kind === 'poison-spent' ? 0 : null,
      };
      const choices = { [w]: action, ...(size === 12 ? { 7: { target } } : {}) },
        before = JSON.stringify(g);
      const plan = g.nightPlan(choices, victim);
      assert.equal(JSON.stringify(g), before);
      assert.deepEqual(plan.witchState, g.witchOptions(victim));
      const result = g.resolveNight(choices, victim);
      assert.deepEqual(result.witchOutcome, plan.witchOutcome);
      const e = O.nightAction('女巫', plan, [w]),
        cue = O.nightCue('女巫', g.round, [w], plan.witchState);
      assert.equal(O.project(e, 'public'), '');
      assert.equal(O.project(cue, 'public'), '');
      assert.match(cue.godText, /女巫请睁眼/);
      assert.match(cue.godText, kind === 'self' ? /今晚不能自救/ : /首夜/);
      if (kind === 'save') {
        assert.equal(plan.saved, true);
        assert.equal(g.players[target].alive, size === 6);
        assert.match(e.godText, new RegExp(`${w + 1} 号女巫对 ${target + 1} 号 使用解药`));
        assert.match(e.godText, size === 12 ? /同守同救/ : /抵挡本夜的狼刀/);
      } else if (kind === 'poison') {
        assert.equal(plan.poisoned, target);
        assert.equal(g.players[target].cause, 'poison');
        assert.match(e.godText, /毒药无视守护/);
      } else {
        assert.equal(plan.witchOutcome.type, 'none');
        const expected = {
          unused: 'unused',
          spent: 'potions-spent',
          'no-victim': 'no-victim',
          self: 'self-save-forbidden',
          invalid: 'invalid-poison',
          'save-spent': 'save-spent',
          'poison-spent': 'poison-spent',
        };
        assert.ok(plan.witchOutcome.reasons.includes(expected[kind]));
        assert.match(e.godText, /本夜没有使用药水/);
      }
      assert.doesNotMatch(e.godText, /已经死亡|已经出局|因为害怕|怀疑/);
    }
});

test('狼人可选择任意存活玩家，包括自己和队友，弃权及非法目标仍按规则处理', () => {
  const g = fixed();
  g.players[5].alive = false;
  for (const [raw, status, target] of [
    [4, 'selected', 4],
    ['3', 'selected', 3],
    [0, 'selected', 0],
    [1, 'selected', 1],
    [null, 'abstained', null],
    [undefined, 'invalid', null],
    ['', 'invalid', null],
    [5, 'invalid', null],
    [99, 'invalid', null],
  ]) {
    const choices = { 0: { target: raw }, 1: { target: null } },
      before = JSON.stringify(g);
    assert.deepEqual(g.wolfChoices(choices), [
      { id: 0, target, status },
      { id: 1, target: null, status: 'abstained' },
    ]);
    assert.equal(JSON.stringify(g), before);
    assert.equal(g.wolfTarget(choices), target);
  }
  g.players[1].alive = false;
  assert.equal(g.wolfChoices({}).length, 1);
});

test('夜间展示计划无副作用，固定狼刀不再次随机且与结算结果一致', () => {
  const g = fixed(12);
  let rolls = 0;
  g.random = () => {
    rolls++;
    return 0.2;
  };
  const choices = {
    0: { target: 6 },
    1: { target: 8 },
    4: { target: 0 },
    5: { save: true, poison: 0 },
    7: { target: 6 },
  };
  const victim = g.wolfTarget(choices),
    before = JSON.stringify(g);
  const plan = g.nightPlan(choices, victim);
  assert.equal(JSON.stringify(g), before);
  assert.equal(rolls, 1);
  assert.equal(g.potions.save, true);
  assert.deepEqual(g.knowledge, {});
  const result = g.resolveNight(choices, victim);
  assert.equal(rolls, 1);
  for (const key of Object.keys(plan)) assert.deepEqual(result[key], plan[key]);
  assert.deepEqual(g.wolfAttackHistory, [{ round: 1, target: victim }]);
  assert.deepEqual(g.context(0).wolfAttackHistory, [{ round: 1, target: victim + 1 }]);
  assert.equal(result.saved, true);
  assert.equal(result.poisoned, null);
  assert.deepEqual(result.deaths, [6]);
  assert.deepEqual(g.context(5).potionHistory, [{ round: 1, type: 'save', target: 7 }]);
});

test('女巫用药记录只包含实际扣药，返回独立副本并在重开时清空', () => {
  const g = fixed();
  const witch = 3;
  const save = { [witch]: { save: true, poison: null } };
  assert.deepEqual(g.context(witch).potionHistory, []);
  g.nightPlan(save, 4);
  g.nightPlan(save, 4);
  assert.deepEqual(g.context(witch).potionHistory, []);
  g.resolveNight({ [witch]: { save: true, poison: 99 } }, null);
  assert.deepEqual(g.context(witch).potionHistory, []);

  g.openVoting();
  g.resolveVotes();
  g.resolveNight(save, 4);
  const expected = [{ round: 2, type: 'save', target: 5 }];
  const history = g.context(witch).potionHistory;
  assert.deepEqual(history, expected);
  history[0].target = 6;
  history.pop();
  assert.deepEqual(g.context(witch).potionHistory, expected);
  assert.equal(Object.hasOwn(g.context(0), 'potionHistory'), false);
  assert.deepEqual(g.context(witch).publicEvents, g.context(0).publicEvents);
  assert.match(g.context(0).publicEvents.at(-1).text, /平安夜/);

  g.reset();
  g.start();
  const nextWitch = g.players.find((player) => player.role === '女巫');
  assert.deepEqual(g.context(nextWitch.id).potionHistory, []);
});

test('守卫可查完整的已结算守护记录，空守单独记录，重开清空', () => {
  const g = fixed(12);
  const guard = g.players.find((p) => p.role === '守卫').id;
  const villager = g.players.find((p) => p.role === '平民').id;
  const targets = [null, 11, 10, 2];
  for (const target of targets) {
    const choices = { [guard]: { target: target === null ? null : target - 1 } };
    const previous = g.context(guard).guardHistory;
    g.nightPlan(choices, null);
    g.nightPlan(choices, null);
    assert.deepEqual(g.context(guard).guardHistory, previous);
    g.resolveNight(choices, null);
    assert.equal(g.context(guard).lastGuard, target);
    g.openVoting();
    g.resolveVotes();
  }
  const expected = targets.map((target, i) => ({ round: i + 1, target }));
  const view = g.context(guard).guardHistory;
  assert.deepEqual(view, expected);
  view[0].target = 12;
  assert.deepEqual(g.context(guard).guardHistory, expected);
  assert.equal(Object.hasOwn(g.context(villager), 'guardHistory'), false);
  g.resolveNight({}, guard);
  assert.deepEqual(g.context(guard).guardHistory, [...expected, { round: 5, target: null }]);
  g.openVoting();
  g.resolveVotes();
  g.resolveNight({}, null);
  assert.equal(g.context(guard).guardHistory.length, 5);
  g.reset().start();
  assert.deepEqual(g.context(g.players.find((p) => p.role === '守卫').id).guardHistory, []);
});

test('夜间无效目标与药水限制在展示和结算采用相同规则', () => {
  const g = fixed(12);
  g.lastGuard = 8;
  g.round = 2;
  const choices = { 4: { target: 4 }, 5: { save: true, poison: 6 }, 7: { target: 8 } };
  const plan = g.nightPlan(choices, 5);
  assert.equal(plan.guardTarget, null);
  assert.equal(plan.seerCheck, null);
  assert.equal(plan.saved, false);
  assert.equal(plan.poisoned, 6);
  g.resolveNight(choices, 5);
  assert.equal(g.pendingHunter, null);
  assert.equal(g.players[6].cause, 'poison');
  assert.equal(g.potions.poison, false);
});

test('跨轮保留公开发言，重开清空历史', () => {
  const g = fixed();
  g.phase = 'discussion';
  g.addSpeech(4, '我怀疑1号。');
  g.openVoting();
  g.resolveVotes({});
  g.resolveNight({});
  assert.equal(g.context(5).speeches[0].text, '我怀疑1号。');
  assert.equal(g.context(5).speeches[0].round, 1);
  assert.equal(g.speeches.length, 0);
  g.reset();
  assert.equal(g.speechHistory.length, 0);
});
test('投票上下文可带入超过120条的完整公开发言并保留轮次和PK标记', () => {
  const g = fixed(12);
  for (let i = 0; i < 125; i++)
    g.speechHistory.push({
      id: i % 12,
      text: `发言${i + 1}`,
      round: Math.floor(i / 12) + 1,
      pk: i === 123,
    });
  assert.equal(g.context(0).speeches.length, 125);
  const vote = g.context(0, [], { includeAllSpeeches: true });
  assert.equal(vote.speeches.length, 125);
  assert.deepEqual(vote.speeches[0], { sequence: 1, seat: 1, text: '发言1', round: 1, pk: false });
  assert.deepEqual(vote.speeches.at(-2), {
    sequence: 124,
    seat: 4,
    text: '发言124',
    round: 11,
    pk: true,
  });
  assert.deepEqual(vote.speeches.at(-1), {
    sequence: 125,
    seat: 5,
    text: '发言125',
    round: 11,
    pk: false,
  });
  for (let i = 0; i < 25; i++)
    g.logs.push({ text: `公开事件${i + 1}`, round: Math.floor(i / 6) + 1, phase: 'voting' });
  const night = g.context(0, [], { includeAllSpeeches: true, includeAllPublicEvents: true });
  assert.equal(night.speeches.length, 125);
  assert.equal(night.publicEvents.length, 26);
  assert.deepEqual(night.publicEvents.at(-1), { round: 5, phase: 'voting', text: '公开事件25' });
});
test('旧 recent/full 参数均提供完整发言和公开事件，兼容6/12人对局', () => {
  for (const size of [6, 12]) {
    const g = fixed(size);
    g.round = 4;
    g.speechHistory = Array.from({ length: size * 4 }, (_, i) => ({
      id: i % size,
      text: '发言' + (i + 1),
      round: Math.floor(i / size) + 1,
      pk: i % 7 === 0,
    }));
    g.logs = Array.from({ length: 19 }, (_, i) => ({
      text: '事件' + (i + 1),
      round: Math.floor(i / size) + 1,
      phase: 'voting',
    }));
    const recent = g.context(0, [], { recentSpeechRounds: 2, includeAllPublicEvents: true });
    const full = g.context(0, [], { includeAllSpeeches: true, includeAllPublicEvents: true });
    assert.equal(recent.speeches.length, size * 4);
    assert.equal(recent.speeches[0].round, 1);
    assert.equal(recent.speeches.at(-1).round, 4);
    assert.equal(full.speeches.length, size * 4);
    assert.equal(recent.publicEvents.length, 19);
    assert.equal(full.publicEvents.length, 19);
  }
});

test('普通、PK和遗言接受完整1400字符，超限校验先于任何状态变更', () => {
  for (const task of ['speech', 'pk', 'lastWords']) {
    const g = fixed();
    g.phase = task === 'lastWords' ? 'lastWords' : 'discussion';
    if (task === 'pk') g.pk = [0, 1];
    if (task === 'lastWords') g.lastWordsQueue = [0, 1];
    const add = (text) => (task === 'lastWords' ? g.addLastWord(0, text) : g.addSpeech(0, text));
    const before = JSON.stringify(g);
    assert.throws(() => add('🧛'.repeat(1401)), {
      code: 'SPEECH_TOO_LONG',
      actualLength: 1401,
      maxLength: 1400,
    });
    assert.equal(JSON.stringify(g), before);
    const valid = '🧛'.repeat(1400);
    add(valid);
    assert.equal(g.speechHistory[0].text, valid);
    assert.equal(g.context(1).speeches[0].text, valid);
    assert.equal(g.speechHistory[0].pk, task === 'pk');
    if (task === 'lastWords') assert.deepEqual(g.lastWordsQueue, [1]);
  }
});

test('API 目标统一使用1起始座位号，守卫信息只对自己可见', () => {
  const g = fixed(12);
  g.lastGuard = 0;
  assert.equal(g.context(7).lastGuard, 1);
  assert.equal(g.context(8).lastGuard, undefined);
  assert.equal(g.legalTargets(7, 'night').includes(1), false);
  assert.ok(g.legalTargets(7, 'night').includes(8));
  assert.deepEqual(g.legalTargets(0, 'night'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  g.pk = [8, 9];
  assert.deepEqual(g.legalTargets(8, 'vote'), []);
  assert.deepEqual(g.legalTargets(7, 'vote'), [9, 10]);
});
test('6/12 人角色数量正确且随机发牌', () => {
  for (const n of [6, 12]) {
    const g = new Game(n).start();
    assert.equal(g.alive().length, n);
    assert.equal(g.players.filter((p) => p.role === '狼人').length, n === 6 ? 2 : 4);
    assert.deepEqual(g.players.map((p) => p.role).sort(), [...ROLES[n]].sort());
  }
});
test('预言家信息私有，不向平民暴露任何身份', () => {
  const g = fixed();
  g.resolveNight({ 0: { target: 4 }, 1: { target: 4 }, 2: { target: 0 }, 3: { save: true } });
  assert.equal(g.knowledge[2][0], '狼人');
  assert.deepEqual(g.context(4).checks, {});
  assert.ok(g.context(4).players.every((p) => !('role' in p)));
  assert.equal(g.context(4).wolfTeammates, undefined);
  assert.deepEqual(g.context(0).wolfTeammates, [2]);
});
test('女巫解药只用一次，且每晚不得同时用毒', () => {
  const g = fixed();
  let result = g.resolveNight({ 0: { target: 4 }, 1: { target: 4 }, 3: { save: true, poison: 0 } });
  assert.equal(result.saved, true);
  assert.equal(result.poisoned, null);
  assert.equal(g.potions.save, false);
  assert.equal(g.potions.poison, true);
  g.phase = 'night';
  g.round = 2;
  result = g.resolveNight({ 0: { target: 5 }, 1: { target: 5 }, 3: { save: true } });
  assert.equal(result.saved, false);
  assert.equal(g.players[5].alive, false);
});
test('女巫同时选择救人与投毒时明确记录冲突，仅消耗解药且私密说明原因', () => {
  const O = require('./observer.js');
  const g = fixed(6);
  const plan = g.nightPlan({ 3: { save: true, poison: 0 } }, 4);
  assert.equal(plan.saved, true);
  assert.equal(plan.poisoned, null);
  assert.deepEqual(plan.witchOutcome.reasons, ['potion-conflict']);
  const event = O.nightAction('女巫', plan, [3]);
  assert.equal(O.project(event, 'public'), '');
  assert.match(event.godText, /每晚最多使用一瓶/);
  const result = g.resolveNight({ 3: { save: true, poison: 0 } }, 4);
  assert.deepEqual(result.witchOutcome, plan.witchOutcome);
  assert.equal(g.potions.save, false);
  assert.equal(g.potions.poison, true);
  assert.equal(g.players[0].alive, true);
  assert.equal(g.players[4].alive, true);
});

test('女巫仅首夜可自救', () => {
  for (const round of [1, 2]) {
    const g = fixed();
    g.round = round;
    g.resolveNight({ 0: { target: 3 }, 1: { target: 3 }, 3: { save: true } });
    assert.equal(g.players[3].alive, round === 1);
  }
});
test('守卫不能连续守同一人，毒药无视守护', () => {
  const g = fixed(12);
  g.resolveNight({
    0: { target: 8 },
    1: { target: 8 },
    2: { target: 8 },
    3: { target: 8 },
    7: { target: 8 },
  });
  assert.equal(g.players[8].alive, true);
  g.phase = 'night';
  g.round = 2;
  g.resolveNight({
    0: { target: 8 },
    1: { target: 8 },
    2: { target: 8 },
    3: { target: 8 },
    7: { target: 8 },
    5: { poison: 9 },
  });
  assert.equal(g.players[8].alive, false);
  assert.equal(g.players[9].alive, false);
});
test('猎人被狼刀可开枪，中毒不能开枪', () => {
  const g = fixed(12);
  g.resolveNight({ 0: { target: 6 }, 1: { target: 6 }, 2: { target: 6 }, 3: { target: 6 } });
  assert.equal(g.phase, 'hunter');
  g.shoot(0);
  assert.equal(g.players[0].alive, false);
  assert.equal(g.phase, 'lastWords');
  const poisoned = fixed(12);
  poisoned.resolveNight({ 5: { poison: 6 } });
  assert.equal(poisoned.pendingHunter, null);
  assert.equal(poisoned.phase, 'lastWords');
});
test('猎人拒绝空字符串及非法、已出局和自射目标，状态保持待处理', () => {
  for (const target of ['', ' ', 'abc', false, true, [], {}, NaN, 1.5, -1, 99, 5]) {
    const g = fixed(12);
    g.resolveNight({ 0: { target: 6 }, 1: { target: 6 }, 2: { target: 6 }, 3: { target: 6 } });
    g.players[5].alive = false;
    assert.equal(g.phase, 'hunter');
    const before = JSON.stringify(g);
    assert.throws(() => g.shoot(target), /猎人目标无效/);
    assert.equal(JSON.stringify(g), before);
  }
  const g = fixed(12);
  g.resolveNight({ 0: { target: 6 }, 1: { target: 6 }, 2: { target: 6 }, 3: { target: 6 } });
  assert.throws(() => g.shoot(6), /猎人目标无效/);
  assert.equal(g.phase, 'hunter');
  assert.equal(g.pendingHunter, 6);
  assert.equal(g.players[6].alive, false);
  assert.equal(g.shoot(null), undefined);
  assert.equal(g.phase, 'lastWords');
});

test('首轮平票 PK、二轮平票无人出局，PK 候选人不能投票', () => {
  const g = fixed();
  g.phase = 'discussion';
  g.openVoting();
  let r = g.resolveVotes({ 0: 2, 1: 2, 2: 3, 3: 2, 4: 3, 5: 3 });
  assert.equal(r.tie, true);
  assert.deepEqual(g.pk, [2, 3]);
  r = g.resolveVotes({ 0: 2, 1: 3, 2: 3, 3: 2, 4: 2, 5: 3 });
  assert.equal(r.eliminated, null);
  assert.equal(g.alive().length, 6);
  assert.equal(g.phase, 'night');
  assert.equal(g.votes[2], null);
  assert.equal(g.votes[3], null);
  const publicTally = g
    .context(0)
    .publicEvents.filter((event) => event.text.startsWith('票型'))
    .at(-1);
  assert.match(publicTally.text, /3→无投票资格，4→无投票资格/);
});
test('公开结构化票型按日保留首投与复投，区分弃票和无资格', () => {
  const g = fixed(12);
  const history = () => g.context(0, [], { includeVoteHistory: true }).voteHistory;
  g.resolveNight({}, null);
  g.openVoting();
  g.resolveVotes();
  g.resolveNight({}, null);
  g.openVoting();
  g.resolveVotes();
  g.resolveNight({}, null);
  for (const id of [0, 4, 6, 10]) g.players[id].alive = false;
  g.openVoting();
  assert.deepEqual(
    history().map(({ round }) => round),
    [1, 2],
  );
  assert.deepEqual(history()[0].ballots[0], { seat: 1, eligible: true, target: null });

  g.resolveVotes({ 1: 3, 2: 11, 3: 11, 5: 3, 7: 11, 8: 11, 9: 3, 11: 3 });
  const first = history().at(-1);
  assert.equal(first.stage, 'initial');
  assert.equal(first.result, 'pk');
  assert.deepEqual(first.pkCandidates, [4, 12]);
  assert.equal(first.ballots.filter(({ target }) => target === 4).length, 4);
  assert.equal(first.ballots.filter(({ target }) => target === 12).length, 4);
  assert.equal(
    first.ballots.every(({ eligible }) => eligible),
    true,
  );

  g.resolveVotes({ 1: 3, 2: 11, 3: 11, 5: 3, 7: 11, 8: 11, 9: 3, 11: 3 });
  const runoff = history().at(-1);
  assert.equal(runoff.stage, 'pk');
  assert.equal(runoff.result, 'no-exile');
  assert.equal(runoff.eliminated, null);
  assert.equal(runoff.ballots.filter(({ target }) => target === 4).length, 3);
  assert.equal(runoff.ballots.filter(({ target }) => target === 12).length, 3);
  assert.deepEqual(
    runoff.ballots.filter(({ target }) => target === null),
    [
      { seat: 4, eligible: false, target: null },
      { seat: 12, eligible: false, target: null },
    ],
  );
  assert.deepEqual(
    history().map(({ round }) => round),
    [1, 2, 3, 3],
  );
  runoff.ballots[2].eligible = true;
  assert.equal(history().at(-1).ballots[2].eligible, false);
});

test('自投与出局玩家选票无效，全员弃票进入下一夜', () => {
  const g = fixed();
  g.phase = 'discussion';
  g.openVoting();
  g.resolveVotes({ 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 });
  assert.equal(g.alive().length, 6);
  assert.equal(g.round, 2);
});
test('最终狼人被放逐，好人获胜', () => {
  const g = fixed();
  g.players[0].alive = false;
  g.phase = 'discussion';
  g.openVoting();
  g.resolveVotes({ 1: 2, 2: 1, 3: 1, 4: 1, 5: 1 });
  assert.equal(g.winner, '好人');
  assert.equal(g.phase, 'ended');
  assert.deepEqual(g.lastWordsQueue, []);
});
test('平民全部出局时狼人胜', () => {
  const g = fixed();
  g.players[4].alive = false;
  g.players[5].alive = false;
  assert.equal(g.checkWinner(), '狼人');
});
test('随机全 AI 对局在 6/12 人下能完成并保持状态一致', () => {
  for (const size of [6, 12])
    for (let run = 0; run < 60; run++) {
      const g = new Game(size).start();
      let steps = 0;
      while (!g.winner && steps++ < 100) {
        if (g.phase === 'night') {
          const choices = {};
          for (const p of g.alive()) {
            const targets = g
              .alive()
              .filter((t) => (p.role === '狼人' ? t.role !== '狼人' : t.id !== p.id));
            choices[p.id] = { target: g.pick(targets)?.id ?? null };
            if (p.role === '女巫') choices[p.id] = { save: g.potions.save, poison: null };
          }
          g.resolveNight(choices);
        } else if (g.phase === 'lastWords') {
          for (const id of [...g.lastWordsQueue]) g.addLastWord(id, '遗言');
          g.finishLastWords();
        } else if (g.phase === 'discussion') g.openVoting();
        else if (g.phase === 'voting') {
          const votes = {};
          for (const p of g.alive()) {
            const targets = g
              .alive()
              .filter((t) => t.id !== p.id && (!g.pk || g.pk.includes(t.id)));
            votes[p.id] = g.pick(targets)?.id ?? null;
          }
          g.resolveVotes(votes);
        } else if (g.phase === 'hunter') g.shoot(g.pick(g.alive())?.id ?? null);
        assert.equal(g.players.length, size);
      }
      assert.ok(g.winner, `${size} 人对局应能结束`);
      assert.equal(g.phase, 'ended');
    }
});

test('Agent 上下文不暴露全员身份表，并仅提供角色有权知道的私有信息', () => {
  const g = fixed(12);
  g.knowledge[4] = { 0: '狼人' };
  g.lastGuard = 2;
  g.potions = { save: false, poison: true };

  for (let id = 0; id < g.size; id++) {
    const context = g.context(id, [], { includeAllSpeeches: true, includeAllPublicEvents: true });
    assert.equal(Object.hasOwn(context, 'board'), false);
    assert.ok(context.players.every((player) => !Object.hasOwn(player, 'role')));
    if (id !== 4) assert.deepEqual(context.checks, {});
    if (id !== 5) assert.equal(context.potions, undefined);
    if (id !== 7) assert.equal(context.lastGuard, undefined);
    if (id < 4)
      assert.deepEqual(
        context.wolfTeammates,
        [1, 2, 3, 4].filter((seat) => seat !== id + 1),
      );
    else assert.equal(context.wolfTeammates, undefined);
  }

  assert.deepEqual(g.context(4).checks, { 1: '狼人' });
  assert.deepEqual(g.context(5).potions, { save: false, poison: true });
  assert.equal(g.context(7).lastGuard, 3);
});

test('同夜双死先结算猎人，遗言按座位且仅一次，后续夜死没有遗言', () => {
  for (const round of [1, 2]) {
    const g = fixed(12);
    g.round = round;
    const result = g.resolveNight({ 5: { poison: 1 } }, 6);
    assert.deepEqual(result.deaths, [1, 6]);
    assert.equal(g.checkWinner(), null);
    assert.throws(() => g.resolveNight({}, 0));
    g.shoot(8);
    assert.equal(g.afterHunter, null);
    assert.equal(g.pendingHunter, null);
    assert.throws(() => g.shoot(9));
    if (round === 1) {
      assert.deepEqual(g.lastWordsQueue, [1, 6, 8]);
      assert.throws(() => g.addLastWord(8, '抢先'));
      assert.throws(() => g.finishLastWords());
      for (const id of [1, 6, 8]) {
        g.addLastWord(id, '遗言');
        assert.throws(() => g.addLastWord(id, '重复'));
      }
      g.finishLastWords();
      assert.equal(g.context(0).speeches.filter((s) => s.lastWords).length, 3);
    }
    assert.equal(g.phase, 'discussion');
    assert.throws(() => g.recordSpeech(6, '普通发言'));
    assert.deepEqual(
      [...g.speechOrder].sort((a, b) => a - b),
      g.alive().map((p) => p.id),
    );
  }
});

test('最后一神猎人带走最后一狼时好人胜，终局不能重复行动或重复记胜', () => {
  const g = fixed(12);
  for (const id of [1, 2, 3, 4, 5, 7]) g.players[id].alive = false;
  g.resolveNight({}, 6);
  assert.equal(g.checkWinner(), null);
  g.shoot(0);
  const before = JSON.stringify(g);
  assert.equal(g.checkWinner(), '好人');
  for (const act of [
    () => g.shoot(null),
    () => g.resolveVotes({}),
    () => g.resolveNight({}),
    () => g.openVoting(),
    () => g.recordSpeech(8, '终局'),
  ])
    assert.throws(act);
  assert.equal(JSON.stringify(g), before);
});

test('全员 PK 允许互投且拒绝自投，白天放逐遗言之后才入夜', () => {
  const g = fixed();
  g.phase = 'discussion';
  g.openVoting();
  assert.equal(g.resolveVotes({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 0 }).tie, true);
  assert.deepEqual(g.legalTargets(1, 'vote'), [1, 3, 4, 5, 6]);
  assert.equal(g.resolveVotes({ 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }).eliminated, 0);
  assert.equal(g.votes[0], null);
  assert.throws(() => g.resolveVotes({}));
  g.addLastWord(0, '遗言');
  g.finishLastWords();
  assert.equal(g.phase, 'night');
  assert.equal(g.round, 2);
});

test('单人夜死后顺时针跳过死者，重复查验和格式错误的座位都无效', () => {
  const g = fixed();
  g.round = 2;
  g.players[5].alive = false;
  g.knowledge[2] = { 0: '狼人' };
  assert.ok(!g.legalTargets(2, 'night').includes(1));
  assert.equal(g.nightPlan({ 2: { target: 0 } }, null).seerCheck, null);
  for (const target of [false, [], {}, ' ']) {
    assert.equal(g.wolfChoices({ 0: { target } })[0].status, 'invalid');
    assert.equal(g.normalizedVote(1, target), null);
  }
  g.resolveNight({}, 3);
  assert.deepEqual(g.speechOrder, [4, 0, 1, 2]);
});

test('狼人获得完整最终狼刀历史，记录空刀及被救目标并隔离私有信息', () => {
  for (const size of [6, 12]) {
    const g = fixed(size);
    const witch = size === 6 ? 3 : 5;
    const targets = [size - 2, null, size - 1];
    const expected = [];
    assert.deepEqual(g.context(0).wolfAttackHistory, []);
    for (const target of targets) {
      const choices = { [witch]: { save: g.round === 1, poison: null } };
      g.nightPlan(choices, target);
      g.nightPlan(choices, target);
      assert.deepEqual(g.context(0).wolfAttackHistory, expected);
      g.resolveNight(choices, target);
      expected.push({ round: g.round, target: target === null ? null : target + 1 });
      for (const wolf of g.players.filter((p) => p.role === '狼人'))
        assert.deepEqual(g.context(wolf.id).wolfAttackHistory, expected);
      assert.throws(() => g.resolveNight(choices, target));
      assert.deepEqual(g.context(0).wolfAttackHistory, expected);
      if (g.round < 3) {
        g.openVoting();
        g.resolveVotes();
      }
    }
    const view = g.context(0).wolfAttackHistory;
    view[0].target = 1;
    view.push({ round: 99, target: null });
    assert.deepEqual(g.context(0).wolfAttackHistory, expected);
    for (const player of g.players.filter((p) => p.role !== '狼人'))
      assert.equal(Object.hasOwn(g.context(player.id), 'wolfAttackHistory'), false);
    g.openVoting();
    g.resolveVotes({ [witch]: 0 });
    assert.equal(g.phase, 'lastWords');
    assert.deepEqual(g.context(0).wolfAttackHistory, expected);
    g.reset().start();
    assert.deepEqual(g.wolfAttackHistory, []);
    const wolf = g.players.find((p) => p.role === '狼人');
    assert.deepEqual(g.context(wolf.id).wolfAttackHistory, []);
  }
});

test('狼人记得被守住的刀口，私有历史独立于公开事件窗口', () => {
  const g = fixed(12);
  g.resolveNight({ 7: { target: 8 } }, 8);
  assert.equal(g.players[8].alive, true);
  assert.deepEqual(g.context(0).wolfAttackHistory, [{ round: 1, target: 9 }]);
  for (let round = 2; round <= 20; round++) {
    g.openVoting();
    g.resolveVotes();
    g.resolveNight({}, null);
  }
  const view = g.context(0);
  assert.equal(view.publicEvents.length, g.logs.filter((event) => !event.private).length);
  assert.equal(view.wolfAttackHistory.length, 20);
  assert.deepEqual(view.wolfAttackHistory[0], { round: 1, target: 9 });
  assert.deepEqual(view.wolfAttackHistory.at(-1), { round: 20, target: null });
});

test('双死后公开猎人开枪者与目标，其他夜死身份及原因保持私有', () => {
  const views = [];
  for (const shooter of [6, 8]) {
    const g = fixed(12);
    if (shooter === 8)
      [g.players[6].role, g.players[8].role] = [g.players[8].role, g.players[6].role];
    const poisoned = shooter === 6 ? 8 : 6;
    g.resolveNight({ 5: { poison: poisoned } }, shooter);
    g.shoot(0);
    const log = g.logs.find((event) => event.kind === 'hunter-result');
    assert.deepEqual({ shooter: log.shooter, target: log.target }, { shooter, target: 0 });
    assert.match(log.text, new RegExp(shooter + 1 + ' 号猎人发动技能，带走 1 号玩家'));
    const view = g.context(9);
    const result = view.publicEvents.find((event) => event.kind === 'hunter-result');
    assert.deepEqual(result, {
      publicOrder: log.publicOrder,
      round: 1,
      phase: 'hunter',
      text: log.text,
      kind: 'hunter-result',
      shooter: shooter + 1,
      target: 1,
    });
    assert.doesNotMatch(JSON.stringify(view), /poison|cause|被毒|被狼刀/);
    assert.equal(
      view.players.every((player) => !Object.hasOwn(player, 'role')),
      true,
    );
    views.push(view.publicEvents);
  }
  assert.notDeepEqual(views[0], views[1]);
});

test('私有记忆隔离席位、深拷贝、同轮幂等，兼容旧状态并在重开清空', () => {
  const g = fixed(12);
  const data = { nested: { targets: [2, 3] } };
  g.rememberPrivate(0, 'wolf-choice', data, 'initial');
  data.nested.targets.push(9);
  g.rememberPrivate(0, 'wolf-choice', { target: 9 }, 'initial');
  assert.equal(g.context(0).privateHistory.length, 1);
  assert.deepEqual(g.context(0).privateHistory[0].data.nested.targets, [2, 3]);
  g.context(0).privateHistory[0].data.nested.targets.push(8);
  assert.deepEqual(g.context(0).privateHistory[0].data.nested.targets, [2, 3]);
  for (let id = 1; id < 12; id++) assert.deepEqual(g.context(id).privateHistory, []);
  g.round++;
  g.rememberPrivate(0, 'wolf-choice', { target: null }, 'initial');
  assert.equal(g.context(0).privateHistory.length, 2);
  delete g.privateHistory;
  assert.deepEqual(g.context(0).privateHistory, []);
  g.rememberPrivate(0, 'wolf-choice', { target: null }, 'initial');
  g.reset();
  assert.deepEqual(g.privateHistory, {});
});

test('女巫完整记住可见刀口、空刀、药水状态和不使用选择，用尽解药后隐藏刀口', () => {
  for (const size of [6, 12]) {
    const g = fixed(size);
    const witch = g.players.find((p) => p.role === '女巫').id;
    g.observeNight(witch);
    g.observeNight(witch, 0);
    assert.deepEqual(g.context(witch).privateHistory[0].data, {
      victimVisible: true,
      target: null,
      potions: { save: true, poison: true },
      canSave: false,
      poisonAvailable: true,
    });
    g.resolveNight({}, null);
    assert.deepEqual(g.context(witch).privateHistory.at(-1).data, { save: false, poison: null });
    g.round = 2;
    g.phase = 'night';
    g.observeNight(witch, 0);
    g.resolveNight({ [witch]: { save: true, poison: null } }, 0);
    const observations = () =>
      g.context(witch).privateHistory.filter((e) => e.stage === 'observation');
    assert.equal(observations()[1].data.target, 1);
    assert.equal(observations()[1].data.canSave, true);
    assert.deepEqual(g.context(witch).privateHistory.at(-1).data, { save: true, poison: null });
    g.round = 3;
    g.phase = 'night';
    g.observeNight(witch, 1);
    assert.deepEqual(observations()[2].data, {
      victimVisible: false,
      potions: { save: false, poison: true },
      canSave: false,
      poisonAvailable: true,
    });
    g.resolveNight({ [witch]: { poison: 1 } }, null);
    assert.deepEqual(g.context(witch).privateHistory.at(-1).data, { save: false, poison: 2 });
    for (const p of g.players.filter((p) => p.id !== witch))
      assert.equal(
        g.context(p.id).privateHistory.some((e) => e.type.startsWith('witch-')),
        false,
      );
  }
});

test('预言家和守卫保留查验与守护的采纳结果以及空行动，猎人保留机会和开枪结果', () => {
  const g = fixed(12);
  g.resolveNight({ 4: { target: 0 }, 7: { target: 8 } }, null);
  assert.deepEqual(g.context(4).privateHistory.at(-1).data, { target: 1, result: '狼人' });
  assert.deepEqual(g.context(7).privateHistory.at(-1).data, { target: 9 });
  g.round = 2;
  g.phase = 'night';
  g.resolveNight({}, null);
  assert.deepEqual(g.context(4).privateHistory.at(-1).data, { target: null, result: null });
  assert.deepEqual(g.context(7).privateHistory.at(-1).data, { target: null });
  for (const target of [null, 0]) {
    const hunterGame = fixed(12);
    hunterGame.resolveNight({}, 6);
    assert.equal(hunterGame.phase, 'hunter');
    assert.deepEqual(hunterGame.context(6).privateHistory.at(-1).data, { canShoot: true });
    hunterGame.shoot(target);
    assert.deepEqual(hunterGame.context(6).privateHistory.at(-1).data, {
      target: target === null ? null : 1,
    });
    assert.deepEqual(hunterGame.context(8).privateHistory, []);
  }
});
