'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const voiceProfiles = require('./character-voice-profiles.cjs');
const { WolfNegotiation } = require('./wolf-negotiation.cjs');
const evidence = require('./decision-evidence.cjs');
const director = require('./director.cjs');
const scoring = require('./event-scoring.cjs');
const contentMode = require('./content-mode.cjs');
const g2Fixture = require('./test-support/g2-director.fixture.json');

test('characterId 绑定音色且换游戏身份不换音色，旁白保留 Aiden', () => {
  const first = voiceProfiles.bindVoice({ characterId: 'aries', role: '狼人' });
  const second = voiceProfiles.bindVoice({ characterId: 'aries', role: '平民' });
  assert.equal(first.voice, second.voice);
  assert.equal(first.characterId, 'aries');
  assert.equal(voiceProfiles.bindVoice({ narrator: true }).voice, 'Aiden');
});

test('共用音色盲听矩阵保留同句、相邻对白和报号三类人工复核', () => {
  const rows = voiceProfiles.blindListenMatrix([
    ['aries', 'scorpio'],
    ['taurus', 'sagittarius'],
  ]);
  assert.deepEqual([...new Set(rows.map((row) => row.lineType))].sort(), ['adjacent', 'dense_numbers', 'same_line']);
  assert.ok(rows.every((row) => row.needsHumanReview));
});

test('实验狼队协商有轮数、预算、失败回退和幂等提交，私聊不进入公开视图', () => {
  const classic = new WolfNegotiation({ enabled: false });
  assert.equal(classic.start({ round: 1, wolfIds: [1, 2] }).mode, 'classic');
  const experimental = new WolfNegotiation({ enabled: true, maxRounds: 2, budget: 2 });
  experimental.start({ round: 1, wolfIds: [1, 2] });
  experimental.message({ round: 1, sender: 1, content: '优先看8号', recipients: [2] });
  experimental.message({ round: 1, sender: 2, content: '同意', recipients: [1] });
  assert.equal(experimental.viewFor({ viewerId: 3 }).length, 0);
  assert.equal(experimental.viewFor({ viewerId: 1 }).length, 2);
  const first = experimental.finalize({ round: 1, actionId: 'a1', choices: { 1: 8, 2: 8 } });
  assert.deepEqual(experimental.finalize({ round: 1, actionId: 'a1', choices: { 1: 7 } }), first);
});

test('决策证据只接受当时公开事件，不索取内部思考', () => {
  const visible = [
    { id: 'e1', publicOrder: 10, text: '10号撤回发言', visibility: 'public' },
    { id: 'private', publicOrder: 11, text: '夜间刀口', visibility: 'private', private: true },
  ];
  const row = evidence.recordDecision(
    { action: 'vote', actorSeat: 5, targetSeat: 10 },
    { refs: ['e1'], summary: '引用公开撤回发言' },
    visible,
  );
  assert.deepEqual(row.decisionEvidence.refs, ['e1']);
  assert.throws(() => evidence.recordDecision({ action: 'vote' }, { refs: ['private'] }, visible), /公开/);
});

test('赛后导演模块只读完成对局并为主题保留证据和最早揭晓时刻', () => {
  const snapshot = {
    phase: 'ended',
    winner: '好人',
    logs: [
      { id: 'e1', publicOrder: 1, text: '3号投8号', kind: 'vote', visibility: 'public' },
      { id: 'e2', publicOrder: 2, text: '8号被放逐', kind: 'exile', visibility: 'public' },
    ],
    speeches: [{ id: 's1', publicOrder: 0, seat: 3, text: '我怀疑8号', evidenceRefs: ['e1'] }],
  };
  const themes = director.analyzeGame(snapshot);
  assert.ok(themes.length > 0 && themes.length <= 5);
  assert.ok(themes.every((theme) => theme.sourceEventIds.length > 0 && theme.earliestReveal !== undefined));
});

test('精彩事件评分区分集体冲票与普通同票，最多返回五个主题', () => {
  const collective = scoring.scoreEvent({ id: 'e', kind: 'vote-summary', wolfSeats: [3, 10, 11], target: 8, evidenceRefs: ['v1'] });
  const ordinary = scoring.scoreEvent({ id: 'x', kind: 'vote-summary', target: 8, evidenceRefs: ['v2'] });
  assert.ok(collective.score > ordinary.score);
  assert.equal(scoring.rankThemes(Array.from({ length: 8 }, (_, i) => ({ id: String(i), score: 100 - i, sourceEventIds: [String(i)] }))).length, 5);
});

test('target_platform 与 content_mode 分离，旧版本不可复用过期画幅和审核', () => {
  const spec = contentMode.normalizeContentSpec({ target_platform: 'xhs', content_mode: 'highlights', source_version: 'g2-v1' });
  assert.equal(spec.target_platform, 'xhs');
  assert.equal(spec.content_mode, 'highlights');
  assert.equal(contentMode.canReuseArtifact({ target_platform: 'xhs', content_mode: 'highlights', source_version: 'g2-v1', frame_version: 'old', caption_version: spec.caption_version, title_version: spec.title_version, review_status: 'approved' }, { ...spec, frame_version: 'new' }), false);
});

test('G2 必测剧情的导演候选只引用公开事件，集体冲票评分高于普通同票', () => {
  const themes = director.analyzeGame(g2Fixture);
  assert.ok(themes.some((theme) => theme.sourceEventIds.includes('8686bd4d-4893-41d0-bb5b-ad40f372a138')));
  const collective = scoring.scoreEvent(g2Fixture.scoringEvents[0]);
  const ordinary = scoring.scoreEvent(g2Fixture.scoringEvents[1]);
  assert.equal(collective.type, 'wolf_collective_push');
  assert.ok(collective.score > ordinary.score);
});
