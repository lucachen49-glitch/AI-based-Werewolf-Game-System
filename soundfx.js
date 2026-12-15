(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NightfallAudio = api;
})(globalThis, function () {
  'use strict';
  const bellNames = [
    'shuffle',
    'deal',
    'flip',
    'night',
    'wolf',
    'guard',
    'seer',
    'save',
    'poison',
    'vote',
    'exile',
    'hunter',
    'good-win',
    'wolf-win',
  ];
  const shortCues = {
    shuffle: 'shuffle-paper',
    deal: 'deal-paper',
    'deal-alt': 'deal-paper-alt',
    flip: 'flip-paper',
    'flip-last': 'flip-paper-last',
    dawn: 'dawn',
    'vote-reveal': 'vote-tap',
    pk: 'pk-duel',
    exile: 'exile-seal',
    'no-exile': 'no-exile',
    'last-words': 'last-words',
    'no-winner': 'no-winner',
  };
  const names = [...new Set([...bellNames, ...Object.keys(shortCues)])];
  const zodiacSources = Object.fromEntries(
    'orbit eclipse comet land land-alt turn seal night dawn guard seer save poison wolf vote ballot ballot-alt pk exile good-win wolf-win'
      .split(' ')
      .map((name) => [name, 'assets/sfx/zodiac-' + name + '-v1.wav']),
  );
  // Follow the public event on screen. The engine can already be in the next phase.
  function zodiacScore(event, winner) {
    switch (event) {
      case 'opening':
        return ['snow', 0.8];
      case 'night':
        return ['night', 1];
      case 'dawn':
      case 'discussion':
        return ['candle', 0.88];
      case 'voting':
      case 'pk':
        return ['vote', 1];
      case 'last-words':
        return ['candle', 0.45];
      case 'winner':
        return [winner === '狼人' ? 'night' : 'dawn', 0.78];
      case 'no-winner':
        return ['snow', 0.52];
      default:
        return null;
    }
  }
  const source = (name) =>
    'assets/sfx/' +
    (Object.hasOwn(shortCues, name) ? shortCues[name] + '-short-v1' : name + '-bell-v1') +
    '.wav';
  const legacySources = bellNames.flatMap((name) => [
    'assets/sfx/' + name + '.wav',
    'assets/sfx/' + name + '-bell-v1.wav',
  ]);
  const musicTracks = {
    manor: 'assets/music/manor-nocturne.ogg',
    snow: 'assets/music/snow-arrival.ogg',
    candle: 'assets/music/candle-intrigue.ogg',
    night: 'assets/music/bloodmoon-night.ogg',
    vote: 'assets/music/verdict-pulse.ogg',
    dawn: 'assets/music/dawn-accord.ogg',
  };
  // Only public setting, current picture and public phase affect music, never roles or targets.
  function storyMusic({ size = 6, story, phase = 'lobby', scene } = {}) {
    if (!story || (story.roomSize || 6) !== size) return 'manor';
    const setting = String(story.title || '') + ' ' + String(story.background || '');
    if (scene !== undefined) {
      const text = String(scene);
      if (/失踪|断裂|危机|退路|袭击|missing|broken|danger/i.test(text)) return 'night';
      if (/雪|风暴|吊桥|室外|snow|storm|exterior/i.test(text)) return 'snow';
      return 'candle';
    }
    if (phase === 'night') return 'night';
    if (phase === 'voting' || phase === 'hunter') return 'vote';
    if (phase === 'ended') return 'dawn';
    if (phase === 'lobby' && /雪|北境|snow|storm/i.test(setting)) return 'snow';
    return 'candle';
  }
  function create({
    AudioImpl = globalThis.Audio,
    zodiac = false,
    isSpeaking = () => false,
    save = () => {},
  } = {}) {
    let enabled = true,
      volume = 0.3,
      unlocked = false,
      paused = false,
      timer = null;
    const active = new Map(),
      preloaded = new Map(),
      attempts = new WeakMap(),
      seen = new Set();
    const url = (name) =>
      zodiac && Object.hasOwn(zodiacSources, name)
        ? zodiacSources[name]
        : names.includes(name)
          ? source(name)
          : null;
    const sync = () => {
      if (!active.size) return;
      const gain = volume * (isSpeaking() ? 0.28 : 1);
      for (const a of active.keys()) a.volume = gain;
    };
    const finish = (a) => {
      active.delete(a);
      attempts.delete(a);
      a.onended = a.onerror = null;
      if (!active.size) {
        clearInterval(timer);
        timer = null;
      }
    };
    const playAudio = (a) => {
      const attempt = {};
      attempts.set(a, attempt);
      a.play()?.catch(() => {
        if (attempts.get(a) === attempt) finish(a);
      });
    };
    const stop = () => {
      for (const [a, name] of active) {
        try {
          a.pause();
          if (preloaded.get(name) === a) a.currentTime = 0;
          else a.src = '';
        } catch {}
        finish(a);
      }
    };
    return {
      configure(p = {}) {
        enabled = p.enabled !== false;
        const n = Number(p.volume);
        volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.3;
        if (!enabled) stop();
        sync();
      },
      preferences() {
        return { enabled, volume };
      },
      unlock() {
        unlocked = true;
      },
      preload(cues) {
        if (!enabled || !AudioImpl) return;
        for (const name of cues) {
          if (!url(name) || preloaded.has(name)) continue;
          try {
            const audio = new AudioImpl();
            audio.preload = 'auto';
            audio.onerror = () => {
              if (preloaded.get(name) === audio) preloaded.delete(name);
            };
            audio.src = url(name);
            preloaded.set(name, audio);
          } catch {}
        }
      },
      play(name, id) {
        if (!enabled || !unlocked || paused || !AudioImpl || !url(name) || (id && seen.has(id)))
          return false;
        if (id) seen.add(id);
        let a;
        try {
          a = preloaded.get(name);
          if (!a || active.has(a)) a = new AudioImpl(url(name));
          else a.currentTime = 0;
          active.set(a, name);
          a.onended = () => finish(a);
          a.onerror = () => {
            if (preloaded.get(name) === a) preloaded.delete(name);
            finish(a);
          };
          sync();
          playAudio(a);
          if (active.size && !timer) timer = setInterval(sync, 120);
          return true;
        } catch {
          if (a) finish(a);
          return false;
        }
      },
      pause(value) {
        paused = !!value;
        for (const a of active.keys())
          try {
            if (paused) {
              attempts.delete(a);
              a.pause();
            } else playAudio(a);
          } catch {
            finish(a);
          }
      },
      stop,
      reset() {
        stop();
        seen.clear();
        paused = false;
      },
      toggle() {
        enabled = !enabled;
        if (!enabled) stop();
        save({ enabled, volume });
        return enabled;
      },
      setVolume(value) {
        const n = Number(value);
        if (Number.isFinite(n)) volume = Math.max(0, Math.min(1, n));
        sync();
        save({ enabled, volume });
      },
      sync,
    };
  }
  // Stable loops across renders, with a two-second crossfade when public scenes change.
  function createMusic({
    AudioImpl = globalThis.Audio,
    isSpeaking = () => false,
    save = () => {},
    schedule = setInterval,
    cancel = clearInterval,
  } = {}) {
    let enabled = true,
      volume = 0.15,
      sceneGain = 1,
      unlocked = false,
      wanted = false,
      paused = false,
      current = null,
      timer = null,
      failed = false,
      track = 'manor';
    const retiring = new Set();
    const preferences = () => ({ enabled, volume });
    const release = (r) => {
      r.audio.onerror = r.audio.onplaying = null;
      try {
        r.audio.pause();
        r.audio.src = '';
      } catch {}
      retiring.delete(r);
    };
    const sync = () => {
      if (paused) return;
      if (current?.ready) {
        current.gain = Math.min(1, current.gain + 0.04);
        for (const r of [...retiring]) {
          r.gain = Math.max(0, r.gain - 0.04);
          if (!r.gain) release(r);
        }
      }
      const target = volume * sceneGain * (isSpeaking() ? 0.22 : 1);
      for (const r of [current, ...retiring])
        if (r) {
          const goal = target * r.gain;
          r.audio.volume =
            Math.abs(goal - r.audio.volume) < 0.002
              ? goal
              : r.audio.volume + (goal - r.audio.volume) * 0.22;
        }
    };
    const clearTimer = () => {
      if (timer !== null) cancel(timer);
      timer = null;
    };
    const dispose = () => {
      clearTimer();
      const old = current;
      current = null;
      if (old) release(old);
      for (const r of [...retiring]) release(r);
    };
    const fail = (r) => {
      if (current !== r) {
        if (retiring.has(r)) release(r);
        return;
      }
      failed = true;
      release(r);
      current = [...retiring].at(-1) || null;
      if (current) {
        retiring.delete(current);
        current.gain = 1;
      } else clearTimer();
    };
    const play = (r) => {
      const attempt = (r.attempt = {});
      try {
        r.audio
          .play()
          ?.then(() => {
            if (current === r && r.attempt === attempt) r.ready = true;
          })
          .catch(() => {
            if (r.attempt === attempt) fail(r);
          });
      } catch {
        fail(r);
      }
    };
    const resume = () => {
      if (!enabled || !unlocked || !wanted || paused || failed || !AudioImpl) return;
      try {
        if (!current || current.track !== track) {
          const audio = new AudioImpl(musicTracks[track]),
            r = { audio, track, gain: current ? 0 : 1, ready: false };
          for (const old of [...retiring]) release(old);
          if (current) retiring.add(current);
          current = r;
          audio.loop = true;
          audio.volume = 0;
          audio.preload = 'auto';
          audio.onerror = () => fail(r);
          audio.onplaying = () => {
            if (current === r) r.ready = true;
          };
        }
        for (const r of [current, ...retiring]) if (r?.audio.paused !== false) play(r);
        if (current && timer === null) timer = schedule(sync, 80);
      } catch {
        failed = true;
        if (!current) dispose();
      }
    };
    return {
      configure(p = {}) {
        enabled = p.enabled !== false;
        const n = Number(p.volume);
        volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.15;
        if (!enabled) dispose();
      },
      preferences,
      unlock() {
        unlocked = true;
        failed = false;
      },
      start() {
        wanted = true;
        resume();
      },
      setTrack(value, gain = 1) {
        sceneGain = gain;
        const next = Object.hasOwn(musicTracks, value) ? value : 'manor';
        if (next === track) return;
        track = next;
        failed = false;
        resume();
      },
      currentTrack() {
        return current?.track || track;
      },
      pause(value) {
        paused = !!value;
        if (paused) {
          clearTimer();
          for (const r of [current, ...retiring])
            try {
              if (r) {
                r.attempt = null;
                r.audio.pause();
              }
            } catch {}
        } else resume();
      },
      stop() {
        wanted = false;
        paused = false;
        failed = false;
        dispose();
      },
      toggle() {
        enabled = !enabled;
        if (enabled) {
          failed = false;
          resume();
        } else dispose();
        save(preferences());
        return enabled;
      },
      setVolume(value) {
        const n = Number(value);
        if (Number.isFinite(n)) volume = Math.max(0, Math.min(1, n));
        if (volume === 0) for (const r of [current, ...retiring]) if (r) r.audio.volume = 0;
        save(preferences());
      },
      sync,
    };
  }
  return {
    names,
    source,
    legacySources,
    zodiacSources,
    zodiacScore,
    create,
    createMusic,
    musicTracks,
    storyMusic,
  };
});
