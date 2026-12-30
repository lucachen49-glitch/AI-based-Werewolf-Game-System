'use strict';

function deriveEmotion({ text = '', pressure = 'normal', enabled = true } = {}) {
  if (!enabled) return 'neutral';
  const value = String(text);
  if (/[？?]/u.test(value) || /为什么|凭什么|一直改票|解释/u.test(value)) return pressure === 'high' ? 'tense' : 'suspicious';
  if (/真的|居然|没想到|竟然/u.test(value)) return 'surprised';
  if (/委屈|误会|别怪我/u.test(value)) return 'hurt';
  if (/稳了|抓到了|看吧/u.test(value)) return 'smug';
  return 'neutral';
}

const emotionApi = { deriveEmotion };
if (typeof module === 'object' && module.exports) module.exports = emotionApi;
else globalThis.NightfallEmotion = emotionApi;
