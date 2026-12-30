'use strict';

const ZODIAC_VOICE_PROFILES = Object.freeze({
  aries: { characterId: 'aries', seat: 1, voice: 'Vivian', speed: [5.5, 6.0], direction: '快速选边，出现反证就直说' },
  taurus: { characterId: 'taurus', seat: 2, voice: 'Ryan', speed: [4.5, 5.1], direction: '比较放逐代价，改票门槛较高' },
  gemini: { characterId: 'gemini', seat: 3, voice: 'Dylan', speed: [5.5, 6.0], direction: '替双方辩护后选边，遇反问能转向' },
  cancer: { characterId: 'cancer', seat: 4, voice: 'Serena', speed: [4.7, 5.3], direction: '留意谁替谁解围，先共情再追问' },
  leo: { characterId: 'leo', seat: 5, voice: 'Uncle_fu', speed: [5.0, 5.6], direction: '主动领票，翻车后解释责任' },
  virgo: { characterId: 'virgo', seat: 6, voice: 'Sohee', speed: [5.0, 5.6], direction: '查原话、座号和先后顺序' },
  libra: { characterId: 'libra', seat: 7, voice: 'Eric', speed: [4.7, 5.3], direction: '对双方采用相同尺度，权衡后给结论' },
  scorpio: { characterId: 'scorpio', seat: 8, voice: 'Vivian', speed: [4.5, 5.1], direction: '记旧承诺，等真实投票再反击' },
  sagittarius: { characterId: 'sagittarius', seat: 9, voice: 'Ryan', speed: [5.5, 6.0], direction: '质疑跟票，敢于押少数意见' },
  capricorn: { characterId: 'capricorn', seat: 10, voice: 'Serena', speed: [4.5, 5.1], direction: '考虑下一轮收益，提出验证顺序' },
  aquarius: { characterId: 'aquarius', seat: 11, voice: 'Uncle_fu', speed: [5.0, 5.6], direction: '用反例检验共识' },
  pisces: { characterId: 'pisces', seat: 12, voice: 'Sohee', speed: [4.7, 5.3], direction: '从动机入手，对照言行变化' },
});

const NARRATOR_VOICE = 'Aiden';

function bindVoice({ characterId = null, role = null, voice = null, narrator = false } = {}) {
  if (narrator) return { characterId: null, role, voice: NARRATOR_VOICE, bindingKey: 'narrator' };
  const profile = ZODIAC_VOICE_PROFILES[characterId];
  if (!profile) throw new Error(`未知 characterId: ${characterId}`);
  return {
    ...profile,
    role,
    voice: voice || profile.voice,
    bindingKey: `character:${profile.characterId}`,
  };
}

function applyCharacterBindings(items, bindings = {}) {
  return items.map((item) => {
    const characterId = item.characterId || bindings[item.speaker] || item.character_id;
    if (!characterId) return { ...item };
    const bound = bindVoice({ characterId, role: item.role, voice: bindings[characterId]?.voice });
    return { ...item, characterId: bound.characterId, voice: bound.voice, voiceBinding: bound.bindingKey };
  });
}

function blindListenMatrix(pairs = []) {
  const lineTypes = ['same_line', 'adjacent', 'dense_numbers'];
  return pairs.flatMap(([left, right]) => lineTypes.map((lineType) => ({
    pair: [left, right],
    lineType,
    leftVoice: ZODIAC_VOICE_PROFILES[left]?.voice || null,
    rightVoice: ZODIAC_VOICE_PROFILES[right]?.voice || null,
    needsHumanReview: true,
    result: 'pending',
  })));
}

module.exports = { ZODIAC_VOICE_PROFILES, NARRATOR_VOICE, bindVoice, applyCharacterBindings, blindListenMatrix };
