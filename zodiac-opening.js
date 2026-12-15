'use strict';

// No animation timers. A frame is a function of the pause-aware presentation clock.
const ZodiacOpening = (() => {
  const split = 3400,
    end = 5000;
  const clamp = (n) => Math.max(0, Math.min(1, n));
  function smooth(x) {
    x = clamp(x);
    return x * x * (3 - 2 * x);
  }
  const landAt = (i) => 2620 + i * 69;
  const flipAt = (i) => split + i * 77;
  const cues = [
    [0, 'orbit'],
    [1200, 'eclipse'],
    [2000, 'comet'],
    ...Array.from({ length: 12 }, (_, i) => [landAt(i), i % 2 ? 'land-alt' : 'land']),
    ...Array.from({ length: 12 }, (_, i) => [flipAt(i), 'turn']),
    [4500, 'seal'],
  ];
  function advance(state, t, token) {
    const previous = state.elapsed;
    state.elapsed = t;
    state.dealt = clampCount((t - 2620) / 69);
    state.revealed = clampCount((t - split - 110) / 77);
    // Do not play a backlog of cues after a dropped frame or a hidden tab.
    const cue = cues.findLast(([at]) => at > previous && at <= t);
    if (cue && !document.hidden && t - cue[0] < 180)
      effects?.play(cue[1], token + ':opening:' + cue[0]);
    state.view?.draw(t);
  }
  function clampCount(n) {
    return Math.min(12, Math.max(0, Math.floor(n) + 1));
  }
  const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  const star =
    '<path d="M0 -10 Q1 -1 7 0 Q1 1 0 10 Q-1 1 -7 0 Q-1 -1 0 -10" fill="#fff2bd" stroke="none"/>';
  function orrery() {
    return `<svg class="orrery" viewBox="-280 -280 560 560" fill="none" stroke="#fbd78e" aria-hidden="true">
    <defs>
      <radialGradient id="lunar"><stop stop-color="#fffbe4"/><stop offset=".74" stop-color="#ffe6aa"/><stop offset="1" stop-color="#eeac68"/></radialGradient>
      <radialGradient id="ember"><stop offset=".55" stop-color="#06051a"/><stop offset=".88" stop-color="#240e22"/><stop offset="1" stop-color="#923121"/></radialGradient>
      <radialGradient id="halo"><stop offset=".48" stop-color="#ffdcc3"/><stop offset=".53" stop-color="#ff542c" stop-opacity=".94"/><stop offset=".68" stop-color="#ff3824" stop-opacity=".39"/><stop offset="1" stop-color="#a81638" stop-opacity="0"/></radialGradient>
      <clipPath id="moonBoundary"><circle r="85"/></clipPath>
    </defs>
    <circle r="233" fill="#0a0b24" fill-opacity=".63"/>
    <g class="z-outer">
      <circle r="248" stroke-width=".6"/><circle r="243" stroke-opacity=".38"/><circle r="225" stroke-width="2"/>
      ${repeat(144, (i) => `<path transform="rotate(${i * 2.5})" stroke-width="${i % 3 ? 0.8 : 1.9}" d="M0 -239v${i % 3 ? 5 : 10}"/>`)}
      ${repeat(12, (i) => `<g transform="rotate(${i * 30 + 15})"><path d="M-9 -247L0 -260L9 -247L0 -234Z M0 -225V-161" fill="#1d1534"/><circle cy="-248" r="3" fill="#ffe19a"/></g>`)}
    </g>
    <circle r="219" stroke-opacity=".4"/><circle r="165"/><circle r="160" stroke-opacity=".53"/>
    <g class="z-inner">
      ${repeat(6, (i) => `<rect x="-109" y="-109" width="218" height="218" transform="rotate(${i * 15})" stroke-opacity=".52"/>`)}
      ${repeat(12, (i) => `<g transform="rotate(${i * 30}) translate(0 -142)">${star}</g>`)}
      <circle r="126" stroke-dasharray="1 5" stroke-width="3"/><circle r="118"/>
    </g>
    ${Zodiac.cast.map((c, i) => `<g transform="rotate(${i * 30}) translate(0 -192) rotate(${-i * 30})"><text class="z-sign" text-anchor="middle" y="14" fill="#ffe8ab" stroke="none" font-size="40" font-family="Segoe UI Symbol, sans-serif">${c.glyph}</text></g>`).join('')}
    <circle class="z-corona" r="165" fill="url(#halo)" stroke="none"/>
    <g clip-path="url(#moonBoundary)" stroke="none">
    <circle r="85" fill="url(#lunar)"/>
    ${repeat(49, (i) => `<circle cx="${Math.sin(i * 42) * 76}" cy="${Math.cos(i * 91) * 76}" r="${2 + (i % 12)}" fill="#ad7448" opacity=".063"/>`)}
    <circle class="z-shadow" r="82" fill="url(#ember)"/></g>
    <circle r="85" stroke="#fff5cf" stroke-width="1.8"/>
    <g transform="rotate(52) translate(0 -85) scale(1.9)">${star}</g>
    </svg>`;
  }
  function pathPoint(a, u) {
    const bend = Math.sin(u * Math.PI) * 0.29;
    return [a.x * u - a.y * bend, a.y * u + a.x * bend];
  }
  function trails(ctx, anchors, t, scale, reduce) {
    const { width, height } = ctx.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(scale, 0, 0, scale, width / 2, height / 2);
    ctx.globalCompositeOperation = 'lighter';
    const unit = Math.min(width, height) / scale / 470;
    for (let i = 1; i <= 350; i++) {
      const x = (Math.sin(i * 174.31) * width) / scale / 2,
        y = (Math.cos(i * 77.1) * height) / scale / 2;
      ctx.fillStyle = i % 3 ? '#bbbeff' : '#ffdf99';
      ctx.globalAlpha = reduce ? 0.58 : 0.52 + 0.36 * Math.sin(i * 73 + t * 0.003);
      const r = (i % 9 === 0 ? 2 : 1) * unit;
      ctx.fillRect(x, y, r, r);
      if (i % 17 === 0) {
        ctx.fillRect(x - 3 * r, y, 7 * r, r);
        ctx.fillRect(x, y - 4 * r, r, 9 * r);
      }
    }
    if (reduce) return;
    anchors.forEach((a, i) => {
      if (!a) return;
      const p = (t - landAt(i) + 620) / 620;
      if (p < 0 || p > 1.6) return;
      for (let j = 0; j < 58; j++) {
        const u = p - j * 0.009;
        if (u < 0 || u > 1) continue;
        const [x, y] = pathPoint(a, u);
        const tail = 1 - j / 58;
        ctx.globalAlpha = tail * tail;
        ctx.fillStyle = '#ff973b';
        const r = unit * (2 + tail * 2);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = '#ffdc82';
        ctx.fillRect(
          x + j * 0.55 * Math.sin(j * 91 + i),
          y + j * 0.5 * Math.cos(j * 19 + i),
          2 * unit,
          2 * unit,
        );
        if (j === 0) {
          const glow = ctx.createRadialGradient(x, y, 0, x, y, 28 * unit);
          glow.addColorStop(0, '#fffae3');
          glow.addColorStop(0.28, '#ffab45ab');
          glow.addColorStop(1, '#ff813300');
          ctx.fillStyle = glow;
          ctx.fillRect(x - 28 * unit, y - 28 * unit, 56 * unit, 56 * unit);
        }
      }
    });
  }
  function mount(state) {
    const node = $('sceneEffect'),
      god = spectatorPrefs.perspective === 'god';
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    node.classList.remove('hidden');
    node.setAttribute('data-effect', 'zodiac-opening');
    // eslint-disable-next-line no-unsanitized/property -- Fixed SVG, numeric indices and the local zodiac glyphs.
    node.innerHTML = `<div class="z-sky"></div>${orrery()}<canvas class="z-dust"></canvas>
      ${Zodiac.cast.map((c, i) => `<div class="z-card" data-reveal="${i}"><div class="z-hinge"><div class="z-back"><i>${c.glyph}</i><small>${String(i + 1).padStart(2, '0')}</small></div><div class="z-front"></div></div></div>`).join('')}
      <div class="z-verdict">${god ? '命运揭晓' : '身份已分配'}</div>`;
    if (!node.querySelector) return;
    const get = (s) => node.querySelector(s),
      wheel = get('.orrery'),
      sky = get('.z-sky'),
      canvas = get('canvas'),
      ctx = canvas.getContext('2d'),
      outer = get('.z-outer'),
      inner = get('.z-inner'),
      shadow = get('.z-shadow'),
      corona = get('.z-corona'),
      label = get('.z-verdict'),
      signs = node.querySelectorAll('.z-sign');
    const cards = Array.from(node.querySelectorAll('.z-card'), (el) => ({
      el,
      hinge: el.firstElementChild,
      front: el.querySelector('.z-front'),
      ready: false,
    }));
    let anchors = [],
      scale;
    function resize() {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) return;
      scale = Math.min(2, globalThis.devicePixelRatio || 1);
      canvas.width = Math.round(box.width * scale);
      canvas.height = Math.round(box.height * scale);
      anchors = cards.map((_, i) => {
        const seat =
          portraitSeatFace(i) || document.querySelector('[data-player="' + i + '"] .player-avatar');
        const r = seat?.getBoundingClientRect();
        if (!r?.width) return null;
        return {
          x: r.left + r.width / 2 - box.left - box.width / 2,
          y: r.top + r.height / 2 - box.top - box.height / 2,
          w: Math.min(
            106,
            r.width * (portraitMode ? 1.08 : 0.69),
            r.height * (portraitMode ? 1.04 : 0.58),
          ),
        };
      });
      cards.forEach(({ el }, i) => {
        const a = anchors[i];
        if (!a) return;
        el.style.left = box.width / 2 + a.x + 'px';
        el.style.top = box.height / 2 + a.y + 'px';
        el.style.width = a.w + 'px';
      });
      draw(state.elapsed);
    }
    function draw(t) {
      if (!scale) return;
      const enter = smooth(t / 540),
        out = smooth((t - 4520) / 480),
        eclipse = smooth((t - 1200) / 800),
        shrink = smooth((t - 2010) / 1370);
      node.style.setProperty('--z-fade', String(enter * (1 - out)));
      sky.style.opacity = String(1 - shrink * 0.48);
      wheel.style.transform =
        'translate(-50%,-50%) scale(' +
        (reduce ? 1 : 0.72 + 0.28 * enter - (portraitMode ? 0.46 : 0.72) * shrink) +
        ')';
      wheel.style.opacity = String(1 - shrink * (portraitMode && !reduce ? 0.16 : 1));
      if (!reduce) {
        outer.setAttribute('transform', 'rotate(' + (-18 * (1 - enter) + eclipse * 60) + ')');
        inner.setAttribute('transform', 'rotate(' + (18 * (1 - enter) - eclipse * 84) + ')');
      }
      corona.style.opacity = String(eclipse);
      shadow.setAttribute('cx', reduce ? (eclipse < 0.5 ? 170 : 0) : 170 * (1 - eclipse));
      signs.forEach((el, i) => {
        el.style.opacity = String(0.17 + 0.83 * smooth((t - 110 - i * 80) / 200));
      });
      label.style.opacity = String(smooth((t - 3200) / 300));
      if (ctx) trails(ctx, anchors, t, scale, reduce);
      cards.forEach((card, i) => {
        const land = smooth((t - landAt(i) + 40) / 220),
          flip = smooth((t - flipAt(i)) / 220);
        const { el, hinge, front } = card;
        el.style.opacity = String(land);
        el.style.transform = 'translate(-50%,-50%) scale(' + (reduce ? 1 : 0.2 + 0.8 * land) + ')';
        if (!card.ready && flip >= 0.5 && state.stage === 'reveal') {
          // eslint-disable-next-line no-unsanitized/property -- Public seals never embed private role information.
          front.innerHTML = god
            ? visibleRoleBadge(game.players[i], true, true)
            : '<b>✦</b><small>已分配</small>';
          card.ready = true;
        }
        hinge.style.transform = 'rotateY(' + (reduce ? Number(flip >= 0.5) : flip) * 180 + 'deg)';
      });
    }
    state.view = { resize, draw };
    resize();
  }
  return { advance, mount, split, end };
})();
