// Launch Lab's picture: draws the game into a 480 × 270 buffer (one pixel is 2 × 2 world px) and
// scales it up. It only looks at the game's state; nothing here changes a run.
//   - Sprites and backdrops come from atlas.js (painted by dev/art/launch-lab-paint.js).
//   - The dummy, the aurora and pools of light are drawn live, so light stays put as things turn.
//   - Each altitude band is its own place: test range at golden hour, cloud sea, aurora, orbit.
// Usage: const art = await WorkGames.launchLabArt.create({ reducedMotion });
//        art.event('mine', { o }) when something happens; art.frame(scene, dt); art.blit(g, w, h, scale, shake)
(function (WG) {
  'use strict';
  const { clamp, lerp, smooth, mod, TAU, seeded, canvasOf, rgb, mix, unit, bayer, noise, paint, LIGHTS, BAND_Y, bandOf, tones, toneIndex, textWidth, textImage } = WG.launchLabPixels;
  const BW = 480;
  const BH = 270;
  const GY = 235; // buffer row of the ground with the camera at ground level
  const HORIZON = 27; // rows between the horizon and the ground line at ground level
  const SKY_H = 1240;
  const SUN_X = 338;
  const FLOOR_N = 128; // the floor picture has this many depths, horizon to feet
  const RANGE_T = 0.4; // how far forward on the floor the test range stands
  const RANGE_BASE = 66; // row of its picture that touches the floor
  const G_H = 60;
  const rnd = (a, b) => a + Math.random() * (b - a);

  /** Decode the atlas once; later games reuse it. */
  let atlas = null;
  function load() {
    if (!atlas) {
      const { images, frames } = WG.launchLabAtlas;
      atlas = Promise.all(
        Object.entries(images).map(async ([name, src]) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          // Copy to a canvas: drawing from one is quicker than from a compressed picture.
          const c = canvasOf(img.width, img.height);
          c.getContext('2d').drawImage(img, 0, 0);
          return [name, c];
        }),
      ).then((list) => ({ img: Object.fromEntries(list), frames }));
      atlas.catch(() => (atlas = null));
    }
    return atlas;
  }

  async function create({ reducedMotion = false } = {}) {
    const { img, frames } = await load();
    const buf = canvasOf(BW, BH);
    const b = buf.getContext('2d');
    const big = canvasOf(1, 1); // the buffer in whole-pixel steps, then smoothed to the real size: no uneven pixels
    const bigG = big.getContext('2d');

    let S = null; // this frame's scene
    let ccx = 0; // camera in buffer px, snapped so everything moves in whole pixels together
    let ccy = 0;
    let clock = 0; // seconds; keeps running through a hit-stop
    const bx = (x) => Math.round(x / 2) - ccx;
    const by = (y) => GY - Math.round(y / 2) + ccy;
    const rect = (x, y, w, h, c) => { b.fillStyle = c; b.fillRect(x, y, w, h); };
    /** Draw a sprite centred on a point; `stand` puts its bottom edge there instead. */
    function spr(name, f, x, y) {
      const [sx, sy, w, h, ox, oy] = frames[name][f];
      b.drawImage(img.sheet, sx, sy, w, h, Math.round(x) + ox, Math.round(y) + oy, w, h);
    }
    const stand = (name, f, x, y) => spr(name, f, x, Math.round(y) - frames[name][f][6]);
    const put = (c, x, y) => b.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));
    function text(str, x, y, fill, opt = {}) {
      const e = opt.edge ?? 1;
      const w = textWidth(str, opt.scale);
      x = Math.round(opt.align === 'right' ? x - w : opt.align === 'center' ? x - w / 2 : x) - e;
      y = Math.round(y - e);
      if (!/\d/.test(str)) return b.drawImage(textImage(str, fill, opt), x, y);
      // Numbers change all the time, so they are set from single letters, which stay cached.
      for (const ch of str) {
        if (ch !== ' ') b.drawImage(textImage(ch, fill, opt), x, y);
        x += textWidth(ch, opt.scale) + (opt.scale || 1);
      }
    }

    // ---------------------------------------------------------------- light pools
    // Firework colours: core, rim, ember.
    const SHELLS = [['#ffffff', '#ff7cc0', '#e0307c'], ['#ffffff', '#a8f4ff', '#2ca8ee'], ['#fffbe0', '#ffd23c', '#ff7a28'], ['#ffffff', '#c8ffb0', '#34d070'], ['#ffffff', '#ecd8ff', '#a060ff']];
    const masks = new Map(); // the stepped falloff for each radius, painted once
    const pools = new Map(); // a mask in a colour
    function poolOf(r, color) {
      const key = r + color;
      let c = pools.get(key);
      if (c) return c;
      if (!masks.has(r)) masks.set(r, paint(r * 2, r * 2, (px, py) => {
        const k = 1 - Math.hypot(px - r + 0.5, py - r + 0.5) / r;
        const step = Math.floor(clamp(k + (bayer(px, py) - 0.5) * 0.12, 0, 1) * 5);
        return step > 0 ? [255, 255, 255, step * step * 7] : null;
      }));
      c = canvasOf(r * 2, r * 2);
      const pg = c.getContext('2d');
      pg.drawImage(masks.get(r), 0, 0);
      pg.globalCompositeOperation = 'source-in';
      pg.fillStyle = color;
      pg.fillRect(0, 0, r * 2, r * 2);
      if (pools.size > 240) pools.delete(pools.keys().next().value);
      pools.set(key, c);
      return c;
    }
    // The big ones up front, so the first explosion doesn't stop to paint its own light.
    for (const [r, ...cols] of [[136, ...SHELLS.map((q) => q[2])], [112, '#ff9a48', '#ffb060'], [120, '#c8d8ff', '#7cd8ff', '#ff9a5c'], [96, '#ffc890'], [104, '#a8b0ff', '#b060ff'], [80, '#ff5cc0', '#a040c8', '#ff9a48']]) for (const c of cols) poolOf(r, c);
    /** A stepped pool of light, added on top of the picture. */
    function pool(x, y, r, color, power = 1) {
      r = r > 40 ? Math.round(r / 8) * 8 : Math.max(2, Math.round(r / 2) * 2);
      if (x + r < 0 || x - r > BW || y + r < 0 || y - r > BH) return;
      b.globalCompositeOperation = 'lighter';
      b.globalAlpha = clamp(power, 0, 1);
      put(poolOf(r, color), x, y);
      b.globalAlpha = 1;
      b.globalCompositeOperation = 'source-over';
    }
    function line(x0, y0, x1, y1, c, s = 1) {
      const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      b.fillStyle = c;
      for (let i = 0; i <= n; i++) b.fillRect(Math.round(lerp(x0, x1, i / n)), Math.round(lerp(y0, y1, i / n)), s, s);
    }
    /** A crackling bolt between two points. */
    function bolt(x0, y0, x1, y1, seed, wild = 7, thin = false) {
      const r = seeded(seed);
      const n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0) / 6));
      let px = x0;
      let py = y0;
      for (let i = 1; i <= n; i++) {
        const e = i === n ? 0 : wild;
        const qx = lerp(x0, x1, i / n) + (r() - 0.5) * e;
        const qy = lerp(y0, y1, i / n) + (r() - 0.5) * e;
        if (!thin) line(px - 1, py, qx - 1, qy, '#7c6cff', 3);
        line(px, py, qx, qy, thin ? '#b8c4ff' : '#ffffff');
        px = qx;
        py = qy;
      }
    }

    // ================================================================ effects
    let fx = []; // baked blasts and puffs: { sheet, x, y, t, dur, vx, vy }
    let bits = []; // debris, shreds and sparks: { x, y, vx, vy, t, life, c, s, g }
    let waves = [];
    let lamps = []; // short flashes of light
    let later = []; // { t, run }: things due in a moment, such as the next firework
    let scorch = [];
    let impact = null; // { x, y, t, color }: a drawn impact frame is showing
    let impactAt = -9;
    let zap = 0; // the dummy flashes to bones
    let afterglow = null; // { t, c }: a coloured trail after a comet or slipstream
    let streakLines = [];
    let firedAt = -9;
    let flooring = 0; // time until the next puff while rolling or jetting
    const play = (sheet, x, y, dur, o = {}) => fx.length < 90 && fx.push({ sheet, x, y, t: -(o.delay || 0), dur, vx: o.vx || 0, vy: o.vy || 0 });
    const wave = (x, y, r, c, flat = 1) => waves.push({ x, y, r, c, flat, t: 0 });
    const lamp = (x, y, r, c, life = 0.35) => lamps.push({ x, y, r, c, t: 0, life });
    function spray(x, y, n, cols, speed, { up = 0.4, life = 0.9, g = 900, size = 2 } = {}) {
      for (let i = 0; i < n && bits.length < 420; i++) {
        const a = Math.random() * TAU;
        const s = speed * rnd(0.3, 1);
        bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + up * speed, t: 0, life: life * rnd(0.6, 1.2), c: cols[i % cols.length], s: Math.random() < 0.4 ? size + 1 : size, g });
      }
    }
    /** One firework shell bursting: a round or a palm-shaped spray that droops as it fades. */
    function shell(x, y, k = Math.floor(rnd(0, SHELLS.length))) {
      const cols = SHELLS[k];
      const palm = Math.random() < 0.4;
      const n = palm ? 26 : 46;
      for (let i = 0; i < n && bits.length < 420; i++) {
        // An even ball of sparks: seen from the side, most of them sit near its rim.
        const a = (i / n) * TAU * 7.3;
        const q = palm ? rnd(0.8, 1.05) : Math.sqrt(1 - (1 - (i + 0.5) / n) ** 2);
        bits.push({ x, y, vx: Math.cos(a) * 520 * q, vy: Math.sin(a) * 520 * q + 70, t: 0, life: rnd(0.9, 1.5), c: cols[q > 0.75 ? 1 : i % 2 ? 0 : 2], s: q > 0.75 ? 3 : 2, g: palm ? 330 : 190, drag: 2.5, tail: true });
      }
      lamp(x, y, 260, cols[2], 0.5);
      lamp(x, y, 60, '#ffffff', 0.18);
    }
    /** A few shells around the dummy, wherever it has got to by then. */
    const show = (n) => { for (let i = 0; i < n; i++) later.push({ t: 0.12 + i * 0.17, run: () => S.dummy && shell(S.dummy.x + rnd(-120, 460), S.dummy.y + rnd(20, 230), i % SHELLS.length) }); };
    /** A drawn impact frame: at most two a second, none with reduced motion. */
    function hit(x, y, color = '#ff5a34') {
      if (reducedMotion || clock - impactAt < 0.5) return;
      impactAt = clock;
      impact = { x, y, t: 0, color };
    }
    function boom(x, y, size, strong) {
      const [dur, light, far, n, speed] = { big: [0.95, 230, 190, 34, 620], mid: [0.7, 140, 120, 16, 420], small: [0.5, 80, 70, 12, 380] }[size];
      play({ big: 'fxBig', mid: 'fxMid', small: 'fxSmall' }[size], x, y, dur);
      lamp(x, y, light, '#ff9a48', size === 'big' ? 0.6 : 0.4);
      wave(x, y, far, '#fff0b0');
      spray(x, y, n, ['#fff09c', '#ff9424', '#f2542c', '#3c2040'], speed, { up: 0.5, life: 1 });
      if (size === 'big') for (let i = 0; i < 4; i++) play('fxSmoke', x + rnd(-60, 60), y + rnd(0, 70), rnd(0.9, 1.4), { delay: 0.15 + i * 0.06, vy: rnd(40, 110), vx: rnd(-40, 40) });
      if (strong) hit(x, y);
    }
    function muzzle(x, y, a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      play('fxMid', x + c * 10, y + s * 10, 0.6);
      for (let i = 0; i < 5; i++) play('fxSmoke', x + c * i * 16, y + s * i * 16, 0.8, { delay: i * 0.03, vx: c * 120 + rnd(-30, 30), vy: s * 120 + rnd(-10, 40) });
      play('fxDust', x - 50, 14, 0.7);
      play('fxDust', x + 20, 14, 0.7);
      lamp(x, y, 220, '#ffb060', 0.45);
      wave(x, y, 130, '#fff0b0');
      hit(x, y, '#ff8a2c');
      spray(x, y, 26, ['#fff09c', '#ff9424'], 600, { up: 0.2 });
    }

    const EVENTS = {
      reset() { fx = []; bits = []; waves = []; lamps = []; later = []; scorch = []; impact = null; tips = null; afterglow = null; zap = 0; trail.length = 0; streakLines = []; firedAt = -9; },
      fire({ x, y, a }) { firedAt = clock; muzzle(x, y, a); },
      relayFire({ x, y, a }) { muzzle(x, y, a); },
      bounce({ x }) { play('fxDust', x, 14, 0.55); spray(x, 4, 8, ['#e8b08c', '#b87a7c'], 220, { up: 0.8 }); },
      pellet({ x, y, bullseye }) {
        play('fxSmall', x, y, 0.4);
        lamp(x, y, 110, '#ff9a48', 0.3);
        if (bullseye) { wave(x, y, 110, '#fff09c'); wave(x, y, 70, '#ff9424'); spray(x, y, 22, ['#fff09c', '#ffcc3c'], 480, { up: 0, g: 100 }); }
      },
      saved({ x, y }) { wave(x, y, 80, '#a8f4ff'); wave(x, y, 50, '#ffffff'); lamp(x, y, 90, '#5cd0ff', 0.35); spray(x, y, 18, ['#ffffff', '#7ce0ff'], 420, { up: 0, g: 200, life: 0.5 }); },
      mach({ x, y }) { wave(x, y, 220, '#ffffff'); wave(x, y, 150, '#c8f4ff'); for (let i = 0; i < 6; i++) play('fxSteam', x + rnd(-30, 10), y + rnd(-50, 50), 0.5, { vx: -200 }); },
      record({ x, y }) {
        for (let i = 0; i < 46; i++) bits.push({ x: x + rnd(-60, 380), y: y + rnd(60, 260), vx: rnd(160, 560), vy: rnd(-60, 120), t: 0, life: rnd(1.2, 2.4), c: ['#ff5c9a', '#ffd23c', '#5cd0ff', '#7dffa8', '#ffffff'][i % 5], s: 2, g: 90, drag: 0.8, flutter: true });
        show(6);
      },
      mine({ o }) { boom(o.x, 44, 'big', true); for (const s of [-1, 1]) play('fxDust', o.x + s * 130, 20, 0.7, { vx: s * 160 }); scorch.push(o.x); if (scorch.length > 30) scorch.shift(); },
      fireworks({ o }) { boom(o.x, 30, 'mid', true); show(9); scorch.push(o.x); },
      trampoline({ o }) { wave(o.x, 20, 90, '#a8f4ff', 0.3); for (const s of [-1, 1]) play('fxPuff', o.x + s * 40, 8, 0.4); spray(o.x, 20, 8, ['#a8f4ff', '#ffffff'], 220, { up: 1 }); },
      boostpad({ o }) { lamp(o.x, 10, 130, '#5cff9c', 0.5); spray(o.x, 8, 20, ['#7dffa8', '#eaffea'], 380, { up: 0.6, g: 200, life: 0.5 }); },
      geyser({ o }) { for (let i = 0; i < 9; i++) play('fxSteam', o.x + rnd(-24, 24), 20 + i * 24, 0.8, { delay: i * 0.03, vy: 260 }); wave(o.x, 10, 120, '#e8fbff', 0.3); },
      ramp({ o }) { spray(o.x + 40, 34, 26, ['#fff09c', '#ffb63a'], 420, { up: 0.5 }); play('fxDust', o.x - 40, 14, 0.6); },
      relay({ o }) { play('fxPuff', o.x - 20, 20, 0.4); play('fxPuff', o.x + 24, 20, 0.4); },
      mud({ o }) { spray(o.x, 8, 26, ['#7c4a2c', '#b07844', '#4c2c28'], 340, { up: 1, size: 3 }); },
      spikes({ d }) { hit(d.x, 20, '#e0302c'); spray(d.x, 24, 18, ['#ffc824', '#f6eee2', '#e8402e'], 340, { up: 0.8 }); },
      coin({ o }) { spray(o.x, o.y, 5, ['#fff6c0', '#ffc42c'], 150, { up: 0.3, g: 200, life: 0.4, size: 1 }); lamp(o.x, o.y, 36, '#ffd860', 0.2); },
      gem({ o }) { spray(o.x, o.y, 9, ['#ecd8ff', '#a060ff'], 220, { up: 0.3, g: 200, life: 0.5, size: 1 }); lamp(o.x, o.y, 60, '#b080ff', 0.3); },
      balloon({ o }) { spray(o.x, o.y, 18, ['#ff5c9a', '#ff9ac0', '#c02c64'], 380, { up: 0.2, size: 3 }); wave(o.x, o.y, 80, '#ffd0e0'); },
      hotair({ o }) { wave(o.x, o.y + 44, 90, '#fff0c8', 0.3); for (let i = 0; i < 5; i++) play('fxPuff', o.x + rnd(-40, 40), o.y + rnd(10, 40), 0.4, { delay: i * 0.03 }); },
      gust({ o }) { for (let i = 0; i < 4; i++) play('fxSteam', o.x + rnd(-40, 40), o.y + rnd(-40, 40), 0.5, { vx: 260 }); },
      twister({ o }) { for (let i = 0; i < 6; i++) play('fxPuff', o.x + rnd(-40, 40), o.y + rnd(-50, 60), 0.5, { delay: i * 0.07, vy: 120 }); },
      fling({ x, y }) { wave(x, y, 130, '#ffd8e4'); for (let i = 0; i < 5; i++) play('fxSteam', x + rnd(-20, 20), y + rnd(-20, 20), 0.5, { vx: 200, vy: 200 }); },
      ring({ o, hot }) {
        const warp = o.kind === 'warp';
        if (hot) return boom(o.x, o.y, warp ? 'big' : 'mid', true);
        const c = warp ? '#8cecff' : '#7dffa8';
        wave(o.x, o.y, 150, c);
        wave(o.x, o.y, 90, '#ffffff');
        lamp(o.x, o.y, 170, c, 0.4);
        spray(o.x, o.y, 26, [c, '#ffffff'], 520, { up: 0, g: 0, life: 0.5 });
        if (warp) afterglow = { t: 0.9, c: '#5cd0ff' };
      },
      slip() { afterglow = { t: 0.8, c: '#5cffd8' }; },
      comet({ o }) { lamp(o.x, o.y, 220, '#7cd8ff', 0.5); wave(o.x, o.y, 170, '#dcfbff'); spray(o.x, o.y, 40, ['#ffffff', '#8ce8ff', '#4cb0ff'], 620, { up: 0, g: 60, life: 0.8 }); hit(o.x, o.y, '#4cb0ff'); afterglow = { t: 1.6, c: '#8ce8ff' }; },
      assist({ o }) { wave(o.x, o.y, 260, '#ffb84c'); wave(o.x, o.y, 180, '#ff7cc0'); lamp(o.x, o.y, 230, '#ff9a5c', 0.5); afterglow = { t: 1.4, c: '#ffb84c' }; },
      hole({ d }) { wave(d.x, d.y, 60, '#ffffff'); wave(d.x, d.y, 200, '#b060ff'); lamp(d.x, d.y, 200, '#b060ff', 0.5); hit(d.x, d.y, '#8c34e8'); },
      bird({ o }) { spray(o.x, o.y, 18, ['#ffffff', '#d8d4e4', '#a4aec4'], 260, { up: 0.4, g: 180, life: 1.3 }); },
      storm({ d }) { zap = 0.35; lamp(d.x, d.y, 240, '#c8d8ff', 0.3); },
      tesla({ o, d }) { zap = 0.35; lamp(o.x, 60, 200, '#a8b0ff', 0.35); spray(d.x, d.y + 14, 24, ['#ffffff', '#b8c4ff', '#ffd23c'], 460, { up: 0.3, life: 0.6 }); hit(d.x, d.y + 14, '#7c6cff'); },
      frost({ d }) { spray(d.x, d.y, 24, ['#ffffff', '#c8f0fc', '#64acd4'], 300, { up: 0.1, g: 300 }); wave(d.x, d.y + 14, 90, '#dcfbff'); },
      thaw({ x, y }) { spray(x, y + 14, 30, ['#ffffff', '#c8f0fc', '#8cd4f4'], 460, { up: 0.3, size: 3 }); wave(x, y + 14, 70, '#dcfbff'); },
      drone({ o }) { boom(o.x, o.y, 'mid'); spray(o.x, o.y, 14, ['#a4aec4', '#4a4662', '#e8402e'], 420, { size: 3 }); },
      junk({ o }) { boom(o.x, o.y, 'mid', true); spray(o.x, o.y, 18, ['#a4aec4', '#2c4c94', '#ffc42c'], 460, { size: 3, g: 200 }); },
      missile({ o }) { boom(o.x, o.y, 'big', true); spray(o.x, o.y, 14, ['#f6eee2', '#e8402e', '#4a4662'], 460, { size: 3 }); },
      bumper({ x, y, i }) { const c = ['#ff7cc0', '#a8f4ff', '#ffb63a'][i]; wave(x, y, 70, c); lamp(x, y, 110, c, 0.3); spray(x, y, 14, ['#ffffff', c], 380, { up: 0.2, g: 300, life: 0.5 }); },
      wrecker({ x, y, good }) { wave(x, y, 140, good ? '#ffe08a' : '#ff8a7c'); lamp(x, y, 150, good ? '#ffc860' : '#ff5040', 0.35); spray(x, y, 26, ['#fffbe0', '#ffb63a', '#a4aec4'], 560, { up: 0.2 }); hit(x, y, good ? '#ffb02c' : '#e0302c'); },
    };
    function event(name, data = {}) {
      if (EVENTS[name]) EVENTS[name]({ d: S && S.dummy, ...data });
    }

    function step(dt) {
      for (const l of later) l.t -= dt;
      for (const l of later.filter((q) => q.t <= 0)) l.run();
      later = later.filter((l) => l.t > 0);
      for (const f of fx) { f.t += dt; if (f.t > 0) { f.x += f.vx * dt; f.y += f.vy * dt; } }
      fx = fx.filter((f) => f.t < f.dur);
      for (const p of bits) {
        p.t += dt;
        p.vy -= p.g * dt;
        if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < 1 && p.vy < 0) { p.y = 1; p.vy *= -0.42; p.vx *= 0.6; }
      }
      bits = bits.filter((p) => p.t < p.life);
      for (const w of waves) w.t += dt / 0.42;
      waves = waves.filter((w) => w.t < 1);
      for (const l of lamps) l.t += dt;
      lamps = lamps.filter((l) => l.t < l.life);
      if (impact && (impact.t += dt) > 0.075) impact = null;
      if (afterglow && (afterglow.t -= dt) <= 0) afterglow = null;
      zap = Math.max(0, zap - dt);

      // Things that smoke for as long as they go on.
      const d = S.dummy;
      flooring -= dt;
      if (flooring > 0) return;
      flooring = 0.03;
      if (S.state === 'flying' && !S.captured) {
        if (d.rolling && d.vx > 60) play('fxPuff', d.x - 14, 8, 0.45, { vx: -20, vy: 30 });
        // Little jets of air from the side you're steering away from.
        const { x: sx = 0, y: sy = 0 } = S.steer || {};
        if (sx || sy) for (let i = 0; i < 2; i++) bits.push({ x: d.x - sx * 20 + rnd(-8, 8), y: d.y + 14 - sy * 20 + rnd(-8, 8), vx: d.vx * 0.9 - sx * 220, vy: d.vy * 0.9 - sy * 220, t: 0, life: 0.25, c: i ? '#ffffff' : '#c8ecff', s: 2, g: 0 });
        if (S.jet) play('fxPuff', d.x - 14, d.y - 4, 0.4, { vy: -160, vx: d.vx * 0.3 });
        if (afterglow) spray(d.x, d.y + 14, 2, [afterglow.c, '#ffffff'], 60, { up: 0, g: 0, life: 0.7 });
        if (burning() && Math.random() < 0.7) play('fxSmoke', d.x, d.y + 20, 0.6, { vx: d.vx * 0.5, vy: d.vy * 0.5 });
      }
      for (const o of S.objects) if (o.kind === 'missile' && !o.used && o.lit && Math.abs(o.x - S.camX - 480) < 700) play('fxPuff', o.x + 34, o.y + rnd(-3, 3), 0.7);
    }
    /** Falling fast out of the sky: the air in front of the dummy glows. */
    const burning = () => { const d = S.dummy; return S.state === 'flying' && !S.captured && d.vy < -1300 && d.y > 500 && d.y < 4200; };

    const field = Array.from({ length: 20 }, (_, i) => {
      const r = seeded(300 + i * 17);
      const depth = [0.28, 0.45, 0.7][i % 3];
      return { x: r() * 1500, alt: 330 + r() ** 0.8 * 1500, depth, size: i % 3 === 0 ? (r() < 0.5 ? 0 : 1) : i % 3 === 1 ? 1 + (r() < 0.4 ? 1 : 0) : 2 + (r() < 0.4 ? 1 : 0) };
    }).sort((p, q) => p.depth - q.depth);
    const jets = Array.from({ length: 12 }, (_, i) => {
      const r = seeded(700 + i * 13);
      return { x: r() * 900, alt: 1500 + r() * 1900, depth: 0.5 + r() * 0.5, art: i % 3 };
    });
    const AU_H = 120;
    const auroraC = canvasOf(BW, AU_H);
    const auroraG = auroraC.getContext('2d');
    const auroraImg = auroraG.createImageData(BW, AU_H);
    let auroraAt = -1;
    const AU = [rgb('#6cffa0'), rgb('#38f0a0'), rgb('#20c4a8'), rgb('#5470e8'), rgb('#b054e0')];
    function drawAurora(power) {
      const step = Math.floor(clock * 15);
      if (step !== auroraAt) {
        auroraAt = step;
        const t = step / 15;
        const d = auroraImg.data;
        d.fill(0);
        for (const [k, base, amp, sp] of [[0, 78, 16, 0.22], [1, 104, 10, -0.16]]) for (let x = 0; x < BW; x++) {
          const wx = x + ccx * (0.05 + k * 0.03);
          const foot = base + Math.sin(wx / 61 + t * sp * 3 + k * 2) * amp + Math.sin(wx / 23 - t * sp * 4) * amp * 0.35;
          const fold = 0.35 + 0.65 * noise(wx / 7 + t * 1.2, k * 5 + t * 0.4, 80);
          const tall = (34 + 34 * noise(wx / 38 - t * 0.3, k + t * 0.1, 81)) * (k ? 0.8 : 1);
          for (let y = Math.max(0, Math.floor(foot - tall)); y < Math.min(AU_H, foot); y++) {
            const f = (foot - y) / tall;
            const a = Math.floor(clamp((1 - f) * fold * 1.5 * Math.min(1, (foot - y) / 3) + (bayer(x, y) - 0.5) * 0.2, 0, 1) * 5) / 5;
            if (a <= 0) continue;
            const c = AU[clamp(Math.floor(f * 5 + (bayer(x, y) - 0.5) * 0.8), 0, 4)];
            const i = (y * BW + x) * 4;
            if (d[i + 3] > a * 200) continue;
            d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a * 200;
          }
        }
        auroraG.putImageData(auroraImg, 0, 0);
      }
      b.globalCompositeOperation = 'lighter';
      b.globalAlpha = power * 0.85;
      b.drawImage(auroraC, 0, 26);
      b.globalAlpha = 1;
      b.globalCompositeOperation = 'source-over';
    }

    // ================================================================ backdrop
    /** Repeat a strip across the screen, sliding at a share of the camera's speed. */
    function tile(strip, speed, y) {
      const ox = -mod(Math.round(ccx * speed), strip.width);
      for (let x = ox; x < BW; x += strip.width) b.drawImage(strip, x, y);
    }
    /** Somebody else's launch, far away behind the mesas: a spark climbing on a long lit trail. */
    function drawDistantLaunch(hy) {
      const t = mod(clock - 4, 26);
      if (t > 12) return;
      const x0 = 118 - ccx * 0.03;
      const base = hy - 6;
      const up = Math.min(t, 7) ** 2 * 3.4;
      const fade = t < 7 ? 1 : 1 - (t - 7) / 5;
      const n = Math.min(150, Math.round(up));
      for (let i = 0; i < n; i++) {
        const age = i / 150;
        const w = 1 + Math.round(age * 3);
        const x = x0 + Math.sin(i * 0.09 + t * 0.4) * (1 + age * 3) + (up - i) * 0.12;
        if ((1 - age) * fade * 1.1 < bayer(Math.round(x), i)) continue;
        rect(Math.round(x), Math.round(base - up + i), w, 1, i < 24 ? '#fff0c0' : i < 70 ? '#ffb088' : '#d87c8c');
      }
      if (t < 7) { const x = Math.round(x0 + up * 0.12); rect(x, Math.round(base - up) - 2, 2, 3, '#ffffff'); pool(x + 1, base - up, 14, '#ffd890', 1); }
    }
    /** People on the grandstand; they do the wave while a dummy is in the air. */
    function drawCrowd(ox, ry) {
      for (let row = 0; row < 6; row++) for (let i = 0; i < 4; i++) {
        const x = ox + 541 + row * 9 + i * 2 + (row % 2);
        const jump = S.state === 'flying' ? Math.max(0, Math.sin(clock * 6 - (row * 4 + i) * 0.5)) > 0.6 : (row * 5 + i * 3 + Math.floor(clock * 1.4)) % 11 === 0;
        rect(x, ry - 8 - row * 4 - (jump ? 1 : 0), 1, 2, ['#ffcc3c', '#ff7a5c', '#a8e4ff', '#ffe8d0'][(row + i * 3) % 4]);
      }
    }
    function shootingStar(power) {
      const t = mod(clock, 3.7);
      if (t > 0.55) return;
      const r = seeded(Math.floor(clock / 3.7) * 77 + 5);
      const x0 = 60 + r() * 360;
      const y0 = 10 + r() * 90;
      for (let i = 0; i < 26; i++) { const k = t * 200 - i * 1.6; if (k > 0) { b.fillStyle = `rgba(255,250,232,${(power * (1 - i / 26) * (1 - t / 0.55)).toFixed(2)})`; b.fillRect(Math.round(x0 + k), Math.round(y0 + k * 0.42), i < 3 ? 2 : 1, 1); } }
    }
    function drawWorld() {
      const alt = S.camY;
      const hy = GY - HORIZON + Math.round(ccy * 0.16); // horizon row
      const gr = by(0);
      const top = clamp(SKY_H - hy - 1, 0, SKY_H - BH);
      b.drawImage(img.sky, 0, top, BW, BH, 0, 0, BW, BH);

      const night = smooth((alt - 1100) / 900) * (1 - smooth((alt - 3000) / 900));
      if (alt > 700) twinkle(top, smooth((alt - 700) / 900));
      if (night > 0) { b.fillStyle = `rgba(8,14,46,${(night * 0.5).toFixed(3)})`; b.fillRect(0, 0, BW, BH); drawAurora(night); }
      if (alt > 1300) shootingStar(smooth((alt - 1300) / 500));
      const orbit = smooth((alt - 2700) / 1300);
      if (orbit > 0) {
        spr('moon', 0, 96 - ccx * 0.004, 74 + ccy * 0.006);
        const py = Math.round(BH + 6 - orbit * 84);
        b.drawImage(img.planet, 0, py);
        // Two satellites crossing, blinking.
        for (const [q, h, sp] of [[0, 40, 7], [260, 96, -5]]) { const qx = mod(q + clock * sp, 560) - 40; rect(Math.round(qx), h, 2, 1, '#c8d4f0'); rect(Math.round(qx) - 2, h, 1, 1, '#5c70b4'); rect(Math.round(qx) + 3, h, 1, 1, '#5c70b4'); if (mod(clock + q, 1.4) < 0.15) pool(qx + 1, h, 8, '#ff8a7c', orbit); }
        const sy = py + 58; // the sun, just clearing the planet's edge
        pool(418, sy - 6, 96, '#ffc890', 0.9 * orbit);
        pool(418, sy - 6, 34, '#fff4e0', orbit);
        rect(414, sy - 10, 8, 8, '#fffdf0');
        rect(415, sy - 11, 6, 10, '#fffdf0');
        b.globalCompositeOperation = 'lighter';
        rect(368, sy - 7, 100, 1, 'rgba(255,224,180,0.5)');
        rect(396, sy - 6, 44, 1, 'rgba(255,240,210,0.6)');
        b.globalCompositeOperation = 'source-over';
      }

      // The cloud sea sweeps down past you on the way up, then lies below with the sun on its edge.
      const seaOn = alt > 170;
      const seaY = lerp(-125, 182, smooth((alt - 170) / 520)) + Math.max(0, alt - 700) * 0.075;
      const sunY = lerp(hy - 17, Math.min(hy - 17, seaY + 8), smooth((alt - 560) / 260));
      if (sunY < BH + 80) {
        // Shafts of light, slowly brightening and fading.
        b.globalCompositeOperation = 'lighter';
        b.globalAlpha = (0.62 + 0.2 * Math.sin(clock * 0.7)) * (1 - smooth((alt - 900) / 700));
        spr('rays', 0, SUN_X, sunY - 85);
        b.globalAlpha = 1;
        b.globalCompositeOperation = 'source-over';
        spr('sun', 0, SUN_X, sunY);
        tile(img.bars, 0.02, hy - 158);
      }
      if (hy < BH + 60) {
        drawDistantLaunch(hy);
        tile(img.mesaFar, 0.035, hy - 42);
        tile(img.mesaNear, 0.075, hy - 63);
      }
      if (hy < BH) {
        // The floor, one row at a time: each row further down is nearer and slides past faster.
        const rows = gr - hy;
        for (let y = Math.max(0, hy); y < Math.min(BH, gr); y++) {
          const t = (y - hy + 0.5) / rows;
          const ox = -mod(Math.round(ccx * Math.max(0.05, t)), 960);
          const src = clamp(Math.floor(t * FLOOR_N), 0, FLOOR_N - 1);
          b.drawImage(img.floor, 0, src, 960, 1, ox, y, 960, 1);
          if (ox + 960 < BW) b.drawImage(img.floor, 0, src, 960, 1, ox + 960, y, 960, 1);
        }
        // Sunlight glinting back along the floor.
        const tick = Math.floor(clock * 7);
        for (let y = Math.max(0, hy); y < Math.min(BH, hy + rows * 0.8); y++) {
          const t = (y - hy) / rows;
          const w = 9 + t * 34;
          const r = seeded(y * 977 + tick * 31);
          for (let i = 0; i < 4; i++) if (r() > t * 0.9) { const gx = SUN_X + (r() - 0.5) * 2 * w; b.fillStyle = r() < 0.5 ? '#fff2bc' : '#ffcc88'; b.fillRect(Math.round(gx), y, 1 + Math.floor(r() * (3 + t * 9)), 1); }
        }
        const ry = hy + Math.round(rows * RANGE_T);
        if (ry - RANGE_BASE < BH) {
          const RANGE_W = img.range.width;
          tile(img.range, RANGE_T, ry - RANGE_BASE);
          const ox = -mod(Math.round(ccx * RANGE_T), RANGE_W);
          for (const o of [ox, ox + RANGE_W]) {
            if (Math.sin(clock * 5) > 0) { rect(o + 63, ry - 64, 3, 2, '#ff5a4a'); pool(o + 64, ry - 63, 12, '#ff4a3a', 0.9); }
            for (const x of [20, 150, 300, 500, 720, 960, 1100, 1240]) if (o + x > -20 && o + x < BW + 20) pool(o + x, ry - 22, 14, '#ffe0a0', 0.5);
            if (o + 600 > 0 && o + 540 < BW) drawCrowd(o, ry);
            // Windsock on the grandstand.
            for (let i = 0; i < 12; i++) rect(o + 598 + i, ry - 50 + Math.round(Math.sin(clock * 6 - i * 0.6) * i * 0.14), 1, 5 - (i >> 2), (i >> 1) % 2 ? '#fff0dc' : '#b8284c');
          }
        }
      }

      // Clouds, far to near, then the cloud sea.
      for (const c of field) {
        const name = c.alt > 900 ? 'cloud1' : 'cloud0';
        const half = frames[name][c.size][6];
        const y = GY - Math.round((c.alt / 2) * c.depth) + Math.round(ccy * c.depth) - 40;
        if (y < -half * 2 || y > BH) continue;
        const x = mod(Math.round(c.x - ccx * c.depth * 0.7 - clock * 2 * c.depth), 1500) - 120;
        if (x < BW) spr(name, c.size, x + 56, y + half);
      }
      if (seaOn) for (const i of [0, 1]) {
        const y = Math.round(seaY + i * 26);
        if (y > BH || y < -120) continue;
        const strip = i ? img.seaB : img.seaA;
        const end = y + strip.height - 40;
        const fill = smooth((alt - 420) / 200); // solid below you once you are above it
        if (end < BH && fill > 0) { b.globalAlpha = fill; b.fillStyle = i ? '#9a5aa4' : '#6a4a9c'; b.fillRect(0, end, BW, BH - end); b.globalAlpha = 1; }
        // Now and then a storm lights the bank from inside.
        const t = mod(clock + i * 2.3, 5.1);
        if (alt > 480 && t < 0.4) { const r = seeded(Math.floor((clock + i * 2.3) / 5.1) * 31 + i); const fx0 = 40 + r() * 400; tile(strip, 0.2 + i * 0.22, y); pool(fx0, y + 46, 72, '#b8a0ff', (Math.floor(t * 22) % 3 ? 0.75 : 0.2) * (1 - t / 0.4)); continue; }
        tile(strip, 0.2 + i * 0.22, y);
      }
      if (alt > 900) for (const j of jets) {
        const y = GY - Math.round((j.alt / 2) * j.depth) + Math.round(ccy * j.depth);
        if (y > -14 && y < BH) spr('streak', j.art, mod(Math.round(j.x - ccx * j.depth * 1.3 - clock * 26), 900) - 110, y + 7);
      }
    }
    const tw = Array.from({ length: 46 }, (_, i) => { const r = seeded(1200 + i * 7); return [Math.floor(r() * BW), Math.floor(r() * SKY_H), r() * TAU, r()]; });
    function twinkle(top, power) {
      for (const [x, h, p, k] of tw) {
        const y = mod(h - Math.round(top * 1), BH);
        const v = Math.sin(clock * (1.5 + k * 2) + p) * power;
        if (v < 0.3) continue;
        rect(x, y, 1, 1, '#fffbe8');
        if (v > 0.8 && k > 0.6) { rect(x - 1, y, 3, 1, 'rgba(255,251,232,0.6)'); rect(x, y - 1, 1, 3, 'rgba(255,251,232,0.6)'); }
      }
    }

    function drawGround() {
      const gr = by(0);
      if (gr >= BH) return;
      tile(img.ground, 1, gr);
      if (gr + G_H < BH) rect(0, gr + G_H, BW, BH - gr - G_H, '#442848');
      for (const x of scorch) {
        const px = bx(x);
        rect(px - 18, gr, 36, 2, '#3c2040');
        rect(px - 11, gr + 2, 22, 2, '#5c3850');
        for (let i = -16; i < 18; i += 5) rect(px + i, gr + 2, 2, 1 + (Math.abs(i * 7) % 4), '#3c2040');
      }
      // Runway lamps set in the face, one lit after the other.
      for (let i = Math.floor(ccx / 32) - 1; i * 32 < ccx + BW + 32; i++) {
        const x = i * 32 - ccx + 16;
        const on = mod(i - Math.floor(clock * 9), 8) === 0;
        rect(x, gr + 4, 3, 2, on ? '#fffbe0' : '#c8784c');
        if (on) pool(x + 1, gr + 4, 12, '#ffc860', 0.9);
      }
      const step50 = 400;
      for (let x = 60 + Math.floor(S.camX / step50) * step50; x < S.camX + 960 + step50; x += step50) {
        if (x <= 60) continue;
        rect(bx(x), gr, 2, 15, '#fff4cc');
      }
      // A lit gate at every big distance; its lamps turn green once you are through.
      for (const m of [250, 500, 1000, 1500, 2000]) drawGate(m, gr);
      const km = Math.max(3, Math.floor((S.camX - 60) / 8000));
      for (let q = km; q < km + 2; q++) drawGate(q * 1000, gr);
      if (S.best > 0) {
        const x = bx(60 + S.best * 8);
        if (x > -40 && x < BW + 20) {
          rect(x, gr - 40, 2, 40, '#ffe8c0');
          for (let i = 0; i < 30; i++) { const w = Math.round(Math.sin(clock * 7 - i * 0.35) * (0.5 + i * 0.05)); rect(x + 2 + i, gr - 40 + w, 1, 13, i > 24 && (i + w) % 2 ? '#a82c34' : Math.cos(clock * 7 - i * 0.35) > 0.2 ? '#ff5c44' : '#d83c34'); }
          text('BEST', x + 5, gr - 37, '#fff4dc', { ink: null, edge: 0 });
        }
      }
    }

    function drawFront() {
      const y = BH - img.front.height + 8 + Math.round(ccy * 1.6);
      if (y < BH) tile(img.front, 1.7, y);
      // Distances last, so no cactus stands on them; not under the speed gauge either.
      const gr = by(0);
      const room = S.state === 'aim' || S.state === 'power' ? BW : BW - 190;
      if (gr < BH && !S.clean) for (let x = 60 + Math.ceil(S.camX / 400) * 400; bx(x) < room; x += 400) if (x > 60) text(`${(x - 60) / 8}`, bx(x) + 6, gr + 18, '#ffd8a4', { ink: '#2c1834' });
    }
    function drawGate(m, gr) {
      const x = bx(60 + m * 8);
      if (x < -60 || x > BW + 60) return;
      const past = S.dummy.x > 60 + m * 8 && S.state !== 'menu';
      shadow(x - 42, gr, 6, 20);
      shadow(x + 42, gr, 6, 20);
      stand('gate', 0, x, gr + 2);
      text(m >= 1000 ? `${m / 1000} KM` : `${m} M`, x, gr - 78, past ? ['#f4fff0', '#7dffa8'] : ['#fffbe0', '#ffc42c'], { scale: 2, ink: null, edge: 0, align: 'center' });
      for (let i = 0; i < 12; i++) { const on = past || mod(i - Math.floor(clock * 8), 4) === 0; rect(x - 46 + i * 8, gr - 84, 2, 1, on ? (past ? '#7dffa8' : '#fffbe0') : '#7c4a2c'); }
      for (const s of [-1, 1]) pool(x + s * 44, gr - 86, 14, past ? '#5cff9c' : '#ff5a4a', 0.5 + 0.5 * Math.sin(clock * 5));
    }

    // ================================================================ objects
    let labels = []; // this frame's object labels, so neighbours can stack instead of overlapping
    function label(str, x, y, c) {
      const scale = S.small ? 2 : 1;
      const w = textWidth(str, scale) / 2 + 3;
      for (let i = 0; i < labels.length; i++) { const q = labels[i]; if (Math.abs(q.x - x) < q.w + w && Math.abs(q.y - y) < 9 * scale) { y = q.y - 10 * scale; i = -1; } }
      labels.push({ x, y, w });
      text(str, x, y, c, { align: 'center', scale });
    }
    function shadow(x, gr, w, h = 0) {
      // The sun is low on the right, so shadows fall long to the left.
      b.fillStyle = 'rgba(58,24,72,0.5)';
      b.fillRect(Math.round(x - w * 1.6 - h), gr + 1, Math.round(w * 2.2 + h), 1);
      b.fillRect(Math.round(x - w * 1.9 - h), gr + 2, Math.round(w * 2 + h), 1);
    }
    const RARE = { geyser: ['GEYSER', '#a8f4ff'], ramp: ['STUNT RAMP', '#ffd860'], relay: ['RELAY CANNON', '#ff9ab8'] };
    function beacon(o, gr) {
      const x = bx(o.x);
      const c = RARE[o.kind][1];
      b.globalCompositeOperation = 'lighter';
      const [r, g2, bl] = rgb(c);
      for (let i = 0; i < 5; i++) {
        b.fillStyle = `rgba(${r},${g2},${bl},${(0.045 + 0.015 * Math.sin(clock * 4)).toFixed(3)})`;
        const w = 15 - i * 3;
        b.fillRect(x - w, gr - 170 + i * 16, w * 2, 170 - i * 16);
      }
      for (let i = 0; i < 6; i++) { const k = (clock * 0.5 + i / 6) % 1; rect(x - 10 + ((i * 37) % 21), Math.round(gr - k * 150), 1, 3, c); }
      b.globalCompositeOperation = 'source-over';
    }
    /** Hoops are drawn in two halves, the near one after the dummy, so it flies through them. */
    function drawObjects(near) {
      const gr = by(0);
      for (const o of S.objects) {
        const x = bx(o.x);
        const wide = o.kind === 'slip' ? o.hw / 2 + 30 : o.kind === 'comet' ? 150 : 100;
        if (x < -wide || x > BW + wide) continue;
        const y = by(o.y);
        const seen = y > -90 && y < BH + 90;
        if (o.kind === 'rocket' || o.kind === 'warp') { if (seen) drawRing(o, x, y, near); }
        else if (o.kind === 'slip') { if (seen) drawSlip(o, x, y, near); }
        else if (near) continue;
        else if (o.y > 0) { if (seen) drawAir(o, x, y); } else if (gr < BH + 140) drawPad(o, x, gr);
      }
    }
    function drawPad(o, x, gr) {
      if (o.rare && !o.used) beacon(o, gr);
      switch (o.kind) {
        case 'trampoline': {
          shadow(x, gr, 18, 4);
          stand('trampoline', 0, x, gr + 2);
          const sag = typeof o.used === 'number' ? Math.sin((o.used / 0.3) * Math.PI * 3) * 5 * (o.used / 0.3) : Math.sin(clock * 3) * 0.4;
          for (let i = -15; i <= 15; i++) {
            const yy = gr - 8 + Math.round(sag * (1 - (i / 15) ** 2));
            rect(x + i, yy, 1, 2, i > 8 ? '#8ce4ff' : i > -4 ? '#2ca8ee' : '#1c70c0');
            rect(x + i, yy - 1, 1, 1, i > 2 ? '#f0fdff' : '#7cd4ff');
            if (i % 4 === 0) rect(x + i, yy + 2, 1, 2, '#c8b8cc');
          }
          break;
        }
        case 'boostpad': {
          const off = !!o.used;
          rect(x - 18, gr - 3, 36, 3, '#24102e');
          rect(x - 17, gr - 3, 34, 1, off ? '#4a6a5c' : '#c8ffd8');
          rect(x - 17, gr - 2, 34, 1, off ? '#2c4038' : '#34d070');
          if (off) break;
          pool(x, gr - 2, 34, '#34ff88', 0.7);
          for (let i = 0; i < 4; i++) {
            const k = (clock * 1.8 + i / 4) % 1;
            const px = x - 15 + Math.round(k * 28);
            const a = Math.round(Math.sin(k * Math.PI) * 4);
            for (let j = 0; j <= a; j++) { rect(px + j, gr - 5 - j, 2, 1, '#7dffa8'); rect(px + j, gr - 5 - a * 2 + j, 2, 1, '#7dffa8'); }
          }
          break;
        }
case 'wrecker': drawWrecker(o, x, gr); break;
        case 'tesla': {
          const live = o.used ? 0 : S.live(o); // 0 off, 1 about to switch on, 2 live
          for (const s of [-1, 1]) { shadow(x + s * 17, gr, 7, 24); stand('pylon', 0, x + s * 17, gr + 2); }
          const top = gr - 55;
          if (live === 2) {
            const t = Math.floor(clock * 20);
            pool(x, gr - 32, 52, '#7c6cff', 0.85);
            for (let i = 0; i < 4; i++) bolt(x - 16, top + i * 15 + (i ? 4 : 0), x + 16, top + i * 15 + (i ? 4 : 0), t * 7 + i * 131 + Math.floor(o.x), i ? 9 : 12, i > 0 && (t + i) % 3 === 0);
            rect(x - 15, gr, 30, 1, t % 2 ? '#c8c4ff' : '#8c7cff');
            for (const s of [-1, 1]) pool(x + s * 17, top, 16, '#ffffff', 0.8);
          } else if (live === 1 || o.used) {
            // Sparks on the balls: a second's warning, or a gate that has shorted out.
            for (const s of [-1, 1]) if (Math.random() < (live ? 0.8 : 0.25)) { const a = Math.random() * TAU; bolt(x + s * 17, top, x + s * 17 + Math.cos(a) * 10, top + Math.sin(a) * 10, Math.floor(Math.random() * 1e6), 5, true); }
            if (live) for (const s of [-1, 1]) pool(x + s * 17, top, 14, '#7c6cff', 0.7);
          }
          for (const s of [-1, 1]) rect(x + s * 17 - 1, gr - 1, 2, 1, live === 2 ? '#ff4c3c' : live ? '#ffb63a' : '#7dffa8');
          break;
        }
        case 'bumpers': {
          S.caps.forEach(([dx, h], i) => {
            const px = x + Math.round(dx / 2);
            const py = gr - Math.round(h / 2);
            const t = o.lit ? o.lit[i] : 0;
            rect(px - 2, py, 4, gr - py, '#24102e');
            rect(px - 1, py, 1, gr - py, '#8c7a9c');
            rect(px, py, 1, gr - py, '#ffe8c0');
            shadow(px, gr, 5, h / 6);
            const kick = t > 0 ? Math.round(Math.sin(t * 60) * 2) : 0;
            const blink = t > 0 || Math.floor(clock * 3 + i * 0.7) % 3 === 0;
            pool(px, py, blink ? 26 : 18, ['#ff5c9a', '#2ca8ee', '#ffb63a'][i], blink ? 0.9 : 0.4);
            spr('bumper', i * 2 + (blink ? 1 : 0), px + kick, py);
          });
          break;
        }
        case 'fireworks': {
          shadow(x, gr, 15, 6);
          if (o.used) { rect(x - 13, gr - 3, 26, 4, '#3c2040'); rect(x - 11, gr - 4, 8, 1, '#7c4a2c'); break; }
          stand('crate', 0, x, gr + 2);
          const k = (clock * 9) % 1;
          rect(x + 13 + Math.round(k * 3), gr - 13 - Math.round(k * 5), 1, 1, '#fff09c');
          rect(x + 11 - Math.round(k * 2), gr - 14 - Math.round(k * 7), 1, 1, '#ff9424');
          pool(x + 12, gr - 13, 12 + (Math.floor(clock * 12) % 2) * 4, '#ffb63a', 0.9);
          break;
        }
        case 'mine': {
          if (o.used) break;
          shadow(x, gr, 7, 3);
          stand('mine', 0, x, gr + 2);
          const on = Math.floor(clock * 4) % 2;
          rect(x - 1, gr - 13, 2, 2, on ? '#ff5a4a' : '#7c2434');
          if (on) pool(x, gr - 12, 18, '#ff3c30', 1);
          break;
        }
        case 'mud': {
          for (let i = -27; i <= 27; i++) {
            const e = Math.sqrt(1 - (i / 28) ** 2);
            const w = noise(i / 6 + clock * 0.6, 1, 90);
            rect(x + i, gr - Math.round(e * 2 + w), 1, Math.round(e * 6) + 2, '#5c3428');
            rect(x + i, gr - Math.round(e * 2 + w), 1, 1, w > 0.55 ? '#ffc88c' : '#9c6440');
          }
          rect(x + 6, gr, 11, 1, '#d89468');
          rect(x - 14, gr + 1, 8, 1, '#8a5438');
          for (let i = 0; i < 3; i++) { const k = (clock * 0.7 + i * 0.37) % 1; const px = x - 14 + i * 13; if (k < 0.7) { const s = 1 + Math.round(k * 3); rect(px - (s >> 1), gr - 2 - s, s, s, '#7c4a2c'); rect(px + (s >> 1), gr - 2 - s, 1, 1, '#ffc88c'); } else rect(px - 2, gr - 4, 5, 1, '#9c6440'); }
          break;
        }
        case 'spikes': {
          shadow(x, gr, 14, 6);
          stand('spikes', 0, x, gr + 1);
          const k = Math.floor(clock * 1.6 + o.x) % 5;
          const gl = (clock * 1.6 + o.x) % 1;
          if (gl < 0.25) { const gx = x - 11 + k * 6; rect(gx - 1, gr - 13, 3, 1, '#fff'); rect(gx, gr - 14, 1, 3, '#fff'); }
          break;
        }
        case 'geyser': {
          stand('vent', 0, x, gr + 2);
          if (o.used) break;
          for (let i = 0; i < 12; i++) {
            const k = (clock * 1.3 + i / 12) % 1;
            spr('fxSteam', Math.min(11, 1 + Math.floor(k * 11)), x + Math.sin(i * 2.4 + clock * 2) * 5 * k, gr - 6 - k * 62);
          }
          label('GEYSER', x, gr - 88, '#d8fbff');
          break;
        }
        case 'ramp': {
          shadow(x + 4, gr, 28, 6);
          stand('ramp', 0, x, gr + 2);
          if (o.used) break;
          for (let i = 0; i < 6; i++) { const on = mod(Math.floor(clock * 10) - i, 6) === 0; const lx = x - 24 + i * 10; const ly = gr - 2 - Math.round(((lx - x + 31) / 61) * 18); if (on) { rect(lx, ly - 1, 2, 1, '#fffbe0'); pool(lx, ly, 12, '#ffd860', 1); } }
          label('STUNT RAMP', x, gr - 36, '#ffe08a');
          break;
        }
        case 'relay': {
          shadow(x, gr, 18, 10);
          const hold = S.captured && S.captured.o === o;
          spr('relay', o.used && !hold ? 1 : 0, x + (hold ? ((clock * 30) | 0) % 2 : 0), gr - 15);
          stand('base', 0, x, gr + 2);
          if (hold) pool(x + 12, gr - 28, 40, '#ff9a48', 1);
          if (!o.used) label('RELAY CANNON', x, gr - 48, '#ffc0d4');
          break;
        }
      }
    }
    /** The lab cannon's barrel; the atlas has one for every 1/36 radian. */
    function drawBarrel(x, y, angle, recoil) {
      spr('barrel', clamp(Math.round(angle * 36), 0, frames.barrel.length - 1), x - Math.cos(angle) * recoil, y + Math.sin(angle) * recoil);
    }

    /** Crane, cable and ball. The glow says which way it will send you: green on, red back. */
    function drawWrecker(o, x, gr) {
      shadow(x - 27, gr, 16, 60);
      stand('crane', 0, x, gr + 2);
      const p = S.ball(o);
      const [px, py] = [x, by(S.wreck.pivot)];
      const [qx, qy] = [bx(p.x), by(p.y)];
      if (!o.used) {
        const c = p.dir > 0 ? '#4cff94' : '#ff5040';
        // Ghosts along the arc it has just swung through.
        for (let i = 4; i > 0; i--) { const g = S.ball(o, i * 0.06); pool(bx(g.x), by(g.y), 22 - i * 3, c, 0.3 + p.speed * 0.5); }
        pool(qx, qy, 34, c, 0.7 + p.speed * 0.3);
        for (let i = 0; i < 3; i++) { const ax = qx + p.dir * (17 + i * 6 + Math.round((clock * 12) % 3)); for (let j = -4; j <= 4; j++) { rect(ax - p.dir * Math.abs(j) - 1, qy + j - 1, 4, 3, '#24102e'); } for (let j = -4; j <= 4; j++) rect(ax - p.dir * Math.abs(j), qy + j, 2, 1, i === Math.floor(clock * 8) % 3 ? '#ffffff' : c); }
      }
      line(px, py, qx, qy - 14, '#24102e', 2);
      line(px, py, qx, qy - 14, '#c8b8cc');
      spr('ball', 0, qx, qy - 4);
      if (!o.used) for (const s of [-1, 1]) rect(qx + s * 9 - 2, qy, 4, 3, p.dir > 0 ? '#7dffa8' : '#ff5040');
      rect(x - 28, gr - 134, 2, 2, Math.floor(clock * 2) % 2 ? '#ff5040' : '#7c2434');
      if (Math.floor(clock * 2) % 2) pool(x - 27, gr - 133, 10, '#ff4a3a', 0.9);
    }
    /** A stretch of fast air: streaks running through three hoops. Drawn round the dummy, back then front. */
    function drawSlip(o, x, y, near) {
      const hw = Math.round(o.hw / 2);
      const x0 = Math.max(0, x - hw);
      const x1 = Math.min(BW, x + hw);
      if (!near && x1 > x0) {
        for (let i = 0; i < 4; i++) pool(x - hw + 40 + i * ((hw * 2 - 80) / 3), y, 46, '#1c8c9c', 0.7);
        const w = img.slip.width;
        for (const [sp, al] of [[260, 0.9], [150, 0.5]]) {
          b.globalAlpha = al;
          let px = x0;
          while (px < x1) {
            const src = mod(Math.round(px - x - clock * sp), w);
            const n = Math.min(w - src, x1 - px);
            b.drawImage(img.slip, src, 0, n, 46, px, y - 23, n, 46);
            px += n;
          }
        }
        b.globalAlpha = 1;
        for (let i = 0; i < 7; i++) {
          const k = (clock * 1.3 + i / 7) % 1;
          const px = Math.round(x - hw + k * hw * 2);
          for (let j = -7; j <= 7; j++) rect(px - Math.abs(j), y + j, 2, 1, k < 0.08 || k > 0.92 ? '#2ca8b4' : '#dcfff4');
        }
      }
      for (const s of [-1, 0, 1]) spr('slipRing', near ? 1 : 0, x + s * (hw - 6), y);
      if (near) label('SLIPSTREAM', x - hw + 20, y - 40, '#c8fff0');
    }
    /** A hole in space: matter spiralling in, and a dashed line at the distance that throws you onward. */
    function drawHole(o, x, y) {
      const r = S.holeReach / 2;
      pool(x, y, 80, '#a040c8', 0.5);
      if (!o.used) {
        for (let i = 0; i < 132; i++) { if (i % 6 > 2) continue; const a = (i / 132) * TAU + clock * 0.35; rect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 2, 2, i % 22 < 3 ? '#ffffff' : '#ffb84c'); }
        label('SKIM IT FOR SPEED', x, y - Math.round(r) - 12, '#ffd890');
      }
      for (let i = 0; i < 16; i++) {
        const k = (clock * 0.45 + i * 0.137) % 1;
        const a = i * 2.4 + k * 7;
        const q = 74 * (1 - k) + 12;
        const n = 2 + Math.round(k * 5);
        for (let j = 0; j < n; j++) rect(Math.round(x + Math.cos(a - j * 0.05) * q), Math.round(y + Math.sin(a - j * 0.05) * q * 0.5), 1, 1, j ? '#ff7a4c' : '#fff4d0');
      }
      spr('hole', Math.floor(clock * 16) % 12, x, y);
    }

    // A tailwind's curls: a line that ends by rolling up, as [x, y] steps from the middle.
    const GUST = [[-15, -30, 12, 7, -1], [-3, -36, 20, 8, -1], [9, -26, 8, 6, 1]].map(([y0, x0, x1, r, up]) => {
      const path = [];
      const add = (px, py) => { const q = [Math.round(px), Math.round(py)]; const l = path[path.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) path.push(q); };
      for (let q = x0; q <= x1; q++) add(q, y0 + Math.sin((q - x0) * 0.16) * 1.5);
      const y1 = y0 + Math.sin((x1 - x0) * 0.16) * 1.5;
      for (let a = 0; a < 4.6; a += 0.12) { const rr = r * (1 - a * 0.09); add(x1 + Math.sin(a) * rr, y1 + up * (r - Math.cos(a) * rr)); }
      return path;
    });

    function drawAir(o, x, y) {
      const li = bandOf(o.y);
      if (o.used && o.kind !== 'hotair' && o.kind !== 'hole' && !(S.captured && S.captured.o === o)) return;
      switch (o.kind) {
        case 'coin': spr(`coin${li}`, Math.floor(clock * 9 + o.x / 34) % 4, x, y); if ((clock * 1.2 + o.x * 0.013) % 1 < 0.08) { rect(x + 3, y - 5, 1, 3, '#fff'); rect(x + 2, y - 4, 3, 1, '#fff'); } break;
        case 'gem': pool(x, y, 18, '#a060ff', 0.55); spr(`gem${li}`, 0, x, y + Math.round(Math.sin(clock * 3 + o.x) * 1.5)); if ((clock + o.x * 0.01) % 1 < 0.15) { rect(x + 2, y - 7, 1, 5, '#fff'); rect(x, y - 5, 5, 1, '#fff'); } break;
        case 'balloon': {
          const sway = Math.sin(clock * 2 + o.x) * 2;
          for (let i = 0; i < 16; i++) rect(x + Math.round(sway * (i / 16) + Math.sin(i * 0.5 + clock * 3) * 0.8), y + 13 + i, 1, 1, '#ffe8dc');
          spr('balloon', 0, x, y);
          break;
        }
        case 'gust': {
          // Three curls of wind, a gleam running along each, blowing the way they will push you.
          pool(x, y, 34, '#ff9ab8', 0.35);
          GUST.forEach((path, i) => {
            const at = Math.floor((clock * 1.4 + i * 0.3) * path.length) % (path.length + 14);
            for (const [px, py] of path) rect(x + px - 1, y + py - 1, 4, 4, '#4a2260');
            path.forEach(([px, py], n) => { const k = at - n; rect(x + px, y + py, 2, 2, k >= 0 && k < 14 ? '#ffffff' : n < 6 ? '#c87ca8' : '#ffd0dc'); });
          });
          // Leaves caught up in it.
          for (let i = 0; i < 4; i++) { const k = (clock * 1.1 + i * 0.27) % 1; const px = Math.round(x - 40 + k * 84); const py = Math.round(y - 14 + i * 9 + Math.sin(k * 9 + i) * 4); rect(px, py, Math.sin(clock * 12 + i) > 0 ? 3 : 2, Math.sin(clock * 12 + i) > 0 ? 1 : 2, i % 2 ? '#ffb63a' : '#8ce070'); }
          break;
        }
        case 'hotair': {
          // Squashes when you land on it, then springs back; you can bounce on it again.
          const k = typeof o.used === 'number' ? Math.sin((o.used / 0.35) * Math.PI * 2.5) * (o.used / 0.35) : 0;
          const [sx, sy, w, h, ox, oy] = frames.hotair[Math.min(li, 1)];
          const nw = Math.round(w * (1 + k * 0.18));
          const nh = Math.round(h * (1 - k * 0.16));
          const cy = y + 15 + Math.round(Math.sin(clock * 1.3 + o.x) * 1.5);
          b.drawImage(img.sheet, sx, sy, w, h, x + ox - ((nw - w) >> 1), cy + oy + h - nh, nw, nh);
          if (mod(clock * 0.5 + o.phase * 3, 1) < 0.35 || k) { rect(x - 1, cy + 17, 3, 5, '#ffcc3c'); rect(x, cy + 15, 1, 7, '#fffbe0'); pool(x, cy + 14, 30, '#ff9a48', 0.8); }
          break;
        }
        case 'twister': {
          const f = Math.floor(clock * 15) % 8;
          pool(x, y - 6, 40, '#c85c9c', 0.4);
          const orbit = (front) => { for (let i = 0; i < 9; i++) { const a = clock * (6 + (i % 3)) + i * 2.1; if (Math.sin(a) > 0 !== front) continue; const t = (i * 0.137 + clock * 0.13) % 1; const w = 8 + (1 - t) ** 1.5 * 34; rect(Math.round(x + Math.cos(a) * w), Math.round(y - 32 + t * 78 + Math.sin(a) * 4), i % 3 ? 1 : 2, i % 4 ? 1 : 2, ['#fff0dc', '#6a4a9c', '#ffcc3c'][i % 3]); } };
          orbit(false);
          spr('twister', f, x, y + 10);
          orbit(true);
          break;
        }
        case 'frost': {
          pool(x, y, 44, '#4cb0ff', 0.4);
          for (let i = 0; i < 14; i++) { const k = (clock * 0.8 + i * 0.31) % 1; const px = x - 27 + ((i * 23) % 54) + Math.round(Math.sin(clock * 2 + i) * 3); rect(px, y + 14 + Math.round(k * 30), 1, 1, '#ffffff'); if (i % 4 === 0) { rect(px - 1, y + 14 + Math.round(k * 30), 3, 1, '#dcfbff'); rect(px, y + 13 + Math.round(k * 30), 1, 3, '#dcfbff'); } }
          spr('frost', 0, x, y + 4);
          if ((clock * 0.9 + o.phase) % 1 < 0.12) { rect(x - 14, y - 12, 5, 1, '#fff'); rect(x - 12, y - 14, 1, 5, '#fff'); }
          break;
        }
        case 'missile': {
          const tilt = o.tilt > 40 ? 2 : o.tilt < -40 ? 0 : 1;
          if (o.lit) for (let i = 0; i < 16; i++) { const h = 3 - i * 0.18; rect(x + 16 + i, Math.round(y - h + (tilt - 1) * -(i + 15) * 0.3 + (Math.random() - 0.5)), 1, Math.max(1, Math.round(h * 2)), i < 4 ? '#fffbe0' : i < 8 ? '#ffcc3c' : i < 12 ? '#ff7a28' : '#c8344c'); }
          if (o.lit) pool(x + 20, y, 28, '#ff9a48', 0.8);
          spr('missile', tilt, x, y);
          if (Math.floor(clock * 10) % 2) pool(x - 7, y, 10, '#ff3c30', 1);
          break;
        }
        case 'comet': {
          pool(x - 6, y, 48, '#3c8cff', 0.7);
          spr('comet', Math.floor(clock * 14) % 6, x - 53, y - 11);
          for (let i = 0; i < 6; i++) { const k = (clock * 1.6 + i / 6) % 1; rect(Math.round(x - 12 - k * 110), Math.round(y - 4 - k * 26 + Math.sin(i * 9 + clock * 5) * 8 * k), 1, 1, '#ffffff'); }
          break;
        }
        case 'hole': drawHole(o, x, y); break;
        case 'bird': for (const [dx, dy, ph] of [[-8, 7, 2], [8, 3, 1], [-3, -7, 0]]) spr('bird', Math.floor(clock * 9 + o.phase * 4 + ph) % 4, x + dx, y + dy + Math.round(Math.sin(clock * 9 + ph * 2) * 1.2)); break;
        case 'storm': {
          const on = (clock * 1.3 + o.phase * 7) % 1 < 0.22;
          for (let i = 0; i < 12; i++) { const k = (clock * 2.4 + i * 0.37) % 1; rect(x - 24 + ((i * 17) % 48) - Math.round(k * 5), y + 14 + Math.round(k * 24), 1, 3, 'rgba(160,190,240,0.55)'); }
          if (on) {
            const r = seeded(Math.floor(clock * 14) + Math.floor(o.x));
            let lx = x + 2;
            for (let i = 0; i < 9; i++) { const nx = lx + Math.round((r() - 0.5) * 11); const y0 = y + 14 + i * 4; for (let j = 0; j < 4; j++) { const q = Math.round(lerp(lx, nx, j / 4)); rect(q - 1, y0 + j, 4, 1, '#8c9cff'); rect(q, y0 + j, 2, 1, '#ffffff'); } lx = nx; }
            pool(x, y + 20, 60, '#9cb0ff', 0.8);
          }
          spr('storm', on ? 1 : 0, x, y - 2);
          break;
        }
        case 'drone': {
          // Its searchlight shows where it is looking for trouble.
          b.globalCompositeOperation = 'lighter';
          const lean = Math.sin(clock * 1.4 + o.x) * 0.5;
          for (let i = 0; i < 30; i++) rect(Math.round(x + i * lean - i * 0.3), y + 6 + i, Math.round(i * 0.6) + 1, 1, `rgba(255,90,70,${(0.34 * (1 - i / 30)).toFixed(3)})`);
          b.globalCompositeOperation = 'source-over';
          spr('drone', Math.floor(clock * 24) % 2, x, y);
          pool(x, y + 4, 14, '#ff4030', 0.8);
          break;
        }
        case 'junk': spr('junk', mod(Math.floor(clock * 5 + o.phase * 16), 16), x, y); break;
      }
    }
    function drawRing(o, x, y, near) {
      const warp = o.kind === 'warp';
      const hot = !o.used && S.hot(o);
      const ry = warp ? 25 : 22;
      const art = (warp ? 'warp' : 'ring') + (o.used ? 'Used' : hot ? 'Hot' : 'Ok');
      const c = hot ? '#ff5040' : warp ? '#5cd8ff' : '#4cff94';
      if (near) {
        spr(art, 1, x, y);
        if (!o.used) label(hot ? 'UNSTABLE' : warp ? 'WARP' : 'BOOST', x, y - ry - 16, hot ? '#ffb0a0' : warp ? '#d4f8ff' : '#d4ffe4');
        return;
      }
      if (!o.used) {
        pool(x, y, 44, c, hot && Math.floor(clock * 14) % 2 ? 0.95 : 0.6);
        // The film inside: chevrons rushing through when it is safe, static when it is not.
        const rx = ry * 0.36;
        for (let j = -ry + 3; j < ry - 2; j++) {
          const w = Math.floor(rx * Math.sqrt(1 - (j / ry) ** 2)) - 1;
          for (let i = -w; i <= w; i++) {
            const v = hot ? noise(i * 0.8, j * 0.8 + Math.floor(clock * 20) * 3, 95) : mod(i + Math.abs(j) * 0.6 - clock * 26, 9) / 9;
            if (hot ? v > 0.62 : v > 0.66) rect(x + i, y + j, 1, 1, hot ? '#ff8a5c' : v > 0.88 ? '#ffffff' : c);
          }
        }
      }
      spr(art, 0, x, y);
      if (hot) for (let i = 0; i < 4; i++) { const a = Math.random() * TAU; rect(Math.round(x + Math.cos(a) * 11), Math.round(y + Math.sin(a) * (ry + 3)), 2, 1, '#fff0b0'); }
    }

    // ================================================================ the dummy: a lit rag doll
    const D = 72;
    const dollC = canvasOf(D, D);
    const dollG = dollC.getContext('2d');
    const dollImg = dollG.createImageData(D, D);
    const ghostC = canvasOf(D, D);
    const ghostG = ghostC.getContext('2d');
    let tips = null; // where each hand and foot is, in px from the chest, with velocity
    let lastT = 0;
    let lastV = [0, 0];
    const trail = [];
    const LIMB = [ // attach (u, v), rest tip (u, v), length, bend
      { a: [-4.5, -5], r: [-13, -8], len: 13, bend: 1, arm: true }, { a: [4.5, -5], r: [13, -8], len: 13, bend: -1, arm: true },
      { a: [-2.8, 6], r: [-6, 17], len: 12.5, bend: -1 }, { a: [2.8, 6], r: [6, 17], len: 12.5, bend: 1 },
    ];
    function pose(groundGap) {
      const d = S.dummy;
      const c = Math.cos(d.angle);
      const s = Math.sin(d.angle);
      const R = (u, v) => [u * c + v * s, -u * s + v * c];
      const dt = clamp(S.time - lastT, 0, 1 / 30);
      lastT = S.time;
      if (!tips) { tips = LIMB.map((l) => [...R(...l.r), 0, 0]); lastV = [d.vx, d.vy]; }
      if (dt > 0) {
        const kick = [clamp((d.vx - lastV[0]) * 0.5, -260, 260), clamp((d.vy - lastV[1]) * 0.5, -260, 260)];
        lastV = [d.vx, d.vy];
        const wind = [clamp(-d.vx * 0.32, -420, 420), clamp(d.vy * 0.32, -420, 420)];
        LIMB.forEach((l, i) => {
          const p = tips[i];
          const [rx, ry] = R(...l.r);
          p[2] += ((rx - p[0]) * 190 + wind[0] * 3) * dt - kick[0];
          p[3] += ((ry - p[1]) * 190 + wind[1] * 3 + 200) * dt + kick[1];
          const damp = Math.exp(-7 * dt);
          p[2] *= damp;
          p[3] *= damp;
          p[0] += p[2] * dt + Math.sin(S.time * 23 + i * 1.7) * 0.25;
          p[1] += p[3] * dt;
        });
      }
      return LIMB.map((l, i) => {
        const p = tips[i];
        const [ax, ay] = R(...l.a);
        let dx = p[0] - ax;
        let dy = p[1] - ay;
        const q = Math.hypot(dx, dy) || 1;
        const m = clamp(q, l.len * 0.55, l.len);
        dx *= m / q;
        dy *= m / q;
        let ty = ay + dy;
        // A hand or boot is four pixels deep with its outline, and a boot also points away from the ankle.
        ty = Math.min(ty, groundGap - 4 - (l.arm ? 0 : Math.max(0, -s * 1.8)));
        p[0] = ax + dx;
        p[1] = ty;
        const h = Math.sqrt(Math.max(0, (l.len / 2) ** 2 - (m / 2) ** 2));
        return { ax, ay, ex: ax + dx / 2 + (-dy / m) * h * l.bend, ey: Math.min(groundGap - 4, ay + (ty - ay) / 2 + (dx / m) * h * l.bend), tx: p[0], ty, arm: l.arm };
      });
    }
    /** Shade the dummy pixel by pixel in screen space, so the sun stays put however it tumbles. */
    const zBuf = new Float32Array(D * D);
    const part = new Int8Array(D * D); // which part shows at each pixel: -1 none, -2 an outline
    const nX = new Float32Array(D * D);
    const nY = new Float32Array(D * D);
    const nZ = new Float32Array(D * D);
    const SKINS = ['suit', 'limb', 'glove', 'joint', 'white', 'ink', 'steel', 'red'];
    function renderDummy(mode) {
      const d = S.dummy;
      const c = Math.cos(d.angle);
      const s = Math.sin(d.angle);
      const R = (u, v) => [u * c + v * s, -u * s + v * c];
      const gap = Math.max(10, by(0) - Math.round(S.chest.y / 2));
      const L = pose(gap);
      const alt = clamp(d.y, 0, 5000);
      const li = bandOf(alt);
      const li2 = Math.min(3, li + 1);
      const k = li < 3 ? smooth((alt - (BAND_Y[li] - 220)) / 220) : 0;
      let light = LIGHTS[li].L.map((v, i) => lerp(v, LIGHTS[li2].L[i], k));
      if (burning()) light = [0.35, 0.8, 0.4]; // lit from below by its own fire
      const [lx, ly, lz] = unit(...light);
      const T = {};
      for (const m of SKINS) { const a = tones(m, li); const e = tones(m, li2); T[m] = k ? a.map((v, i) => mix(v, e[i], k)) : a; }
      const ink = mix(LIGHTS[li].ink, LIGHTS[li2].ink, k);
      const parts = [];
      const rod = (ax, ay, ex, ey, r0, r1, z, m, tag) => parts.push({ ax, ay, ex: ex - ax, ey: ey - ay, q: (ex - ax) ** 2 + (ey - ay) ** 2 || 1, r0, r1, z, m, tag });
      const limb = (p, z) => {
        rod(p.ax, p.ay, p.ex, p.ey, 2.5, 2.2, z, 'limb');
        rod(p.ex, p.ey, p.tx, p.ty, 2.2, 1.9, z + 0.1, 'limb');
        rod(p.ex, p.ey, p.ex, p.ey, 1.7, 1.7, z + 1.6, 'joint');
        rod(p.tx, p.ty, p.tx + (p.arm ? 0 : c * 1.8), p.ty - (p.arm ? 0 : s * 1.8), p.arm ? 2.5 : 2.7, p.arm ? 2.5 : 2.4, z + 1, 'glove');
      };
      if (S.fuelMax > 0) { const a = R(-7, -5); const e = R(-7, 4); rod(a[0], a[1], e[0], e[1], 3, 3, -4, 'steel'); const n = R(-7, 6); rod(e[0], e[1], n[0], n[1], 1.6, 2.4, -5, 'red'); }
      limb(L[0], -9);
      limb(L[2], -8);
      const [n0, n1] = R(0, -4);
      const [h0, h1] = R(0.4, -14.4);
      const [w0, w1] = R(0, 5);
      rod(n0, n1, h0, h1, 2.4, 2.4, 0, 'joint');
      rod(n0, n1, w0, w1, 5.8, 4.8, 2, 'suit', 'chest');
      rod(h0, h1, h0, h1, 6.6, 6.6, 3, 'suit', 'head');
      limb(L[3], 6);
      limb(L[1], 7);

      // Lay the parts down back to front, keeping the nearest surface and an outline round each.
      const O = D / 2;
      zBuf.fill(-99);
      part.fill(-1);
      parts.forEach((p, pi) => {
        const rr = Math.max(p.r0, p.r1) * (mode === 'xray' ? 1.05 : 1) + 1.05;
        const x0 = Math.max(0, Math.floor(O + Math.min(p.ax, p.ax + p.ex) - rr));
        const x1 = Math.min(D - 1, Math.ceil(O + Math.max(p.ax, p.ax + p.ex) + rr));
        const y0 = Math.max(0, Math.floor(O + Math.min(p.ay, p.ay + p.ey) - rr));
        const y1 = Math.min(D - 1, Math.ceil(O + Math.max(p.ay, p.ay + p.ey) + rr));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const u = x - O + 0.5 - p.ax;
          const v = y - O + 0.5 - p.ay;
          const t = clamp((u * p.ex + v * p.ey) / p.q, 0, 1);
          const dx = u - p.ex * t;
          const dy = v - p.ey * t;
          let r = p.r0 + (p.r1 - p.r0) * t;
          if (mode === 'xray') r *= 1.05;
          const dd = dx * dx + dy * dy;
          if (dd > (r + 1.05) ** 2) continue;
          const i = y * D + x;
          if (dd > r * r) {
            if (part[i] === -1) part[i] = -2;
            else if (part[i] >= 0 && p.z > zBuf[i] + 3 && p.z > 5) (part[i] = -2), (zBuf[i] = p.z);
            continue;
          }
          const zz = Math.sqrt(r * r - dd);
          if (p.z + zz <= zBuf[i]) continue;
          zBuf[i] = p.z + zz;
          part[i] = pi;
          nX[i] = dx / r;
          nY[i] = dy / r;
          nZ[i] = zz / r;
        }
      });
      const px = dollImg.data;
      px.fill(0);
      const fast = Math.hypot(d.vx, d.vy) > 900 && !S.frozen;
      const out = S.state === 'done' || S.state === 'menu';
      for (let i = 0; i < D * D; i++) {
        if (part[i] === -1) continue;
        let col;
        if (part[i] === -2) col = mode === 'xray' ? [168, 190, 255] : ink;
        else {
          const x = i % D;
          const y = (i / D) | 0;
          const u = x - O + 0.5;
          const v = y - O + 0.5;
          const p = parts[part[i]];
          const l = nX[i] * lx + nY[i] * ly + nZ[i] * lz + 0.1 + nZ[i] * 0.08;
          let m = p.m;
          if (p.tag === 'chest') {
            const cu = u * c - v * s;
            const cv = u * s + v * c;
            const rr = Math.hypot(cu, cv);
            if (rr < 4.2) m = rr > 3.4 ? 'ink' : cu < 0 === cv < 0 ? 'ink' : 'white';
          } else if (p.tag === 'head') {
            const hu = (u - h0) * c - (v - h1) * s;
            const hv = (u - h0) * s + (v - h1) * c;
            const eye = (ex) => Math.hypot(hu - ex, hv + 1) < (fast ? 1.9 : 1.5);
            const pupil = (ex) => (out ? Math.abs(Math.abs(hu - ex - 0.2) - Math.abs(hv + 1)) < 0.6 && Math.abs(hu - ex - 0.2) < 1.9 : Math.hypot(hu - ex - 0.5, hv + 0.8) < 0.8);
            if (pupil(0.4) || pupil(4)) m = 'ink';
            else if (eye(0.4) || eye(4)) m = 'white';
            else if (fast ? Math.hypot((hu - 2.2) / 1.5, (hv - 3) / 1.4) < 1 : Math.abs(hv - 3) < 0.6 && hu > 0.6 && hu < 4.2) m = 'ink';
            else if (Math.abs(hu + 3.4) < 0.8) m = 'red';
          }
          if (mode === 'xray') { const e = Math.hypot(nX[i], nY[i]); col = e < 0.42 || (p.tag === 'head' && e < 0.72) ? [255, 255, 255] : [26, 20, 60]; } else col = mode === 'flat' ? [255, 244, 208] : T[m][m === 'ink' ? 1 : toneIndex(l, bayer(x, y))];
        }
        if (mode === 'flat') col = [255, 244, 208];
        const q = i * 4;
        px[q] = col[0];
        px[q + 1] = col[1];
        px[q + 2] = col[2];
        px[q + 3] = 255;
      }
      dollG.putImageData(dollImg, 0, 0);
    }
    function drawDummy() {
      const d = S.dummy;
      if (!S.launched || S.state === 'aim' || S.state === 'power' || S.hidden) { trail.length = 0; return; }
      const x = bx(d.x);
      const y = Math.round(S.chest.y / 2);
      const gr = by(0);
      const speed = Math.hypot(d.vx, d.vy);
      renderDummy(zap > 0 && (reducedMotion || Math.floor(clock * 24) % 3) ? 'xray' : 'normal');
      if (gr < BH && gr - y < 90) { const h = gr - y; const w = Math.max(3, 12 - h * 0.1); b.fillStyle = `rgba(58,24,72,${(0.6 * (1 - h / 90)).toFixed(2)})`; b.fillRect(Math.round(x - w - h * 0.4), gr, Math.round(w * 2), 2); }
      // After-images: the faster it goes, the longer the smear.
      trail.push([d.x, S.chest.y / 2 + ccy * -1]);
      if (trail.length > 14) trail.shift();
      if (speed > 700 && !S.captured) {
        const n = speed > 2400 ? 4 : speed > 1400 ? 3 : 2;
        const cols = afterglow ? [afterglow.c, afterglow.c, '#5c70ec', '#5a3cb4'] : ['#ffb63a', '#ff6a34', '#c8344c', '#6c2c74'];
        for (let i = n; i > 0; i--) {
          const p = trail[trail.length - 1 - i * 2];
          if (!p) continue;
          ghostG.globalCompositeOperation = 'source-over';
          ghostG.clearRect(0, 0, D, D);
          ghostG.drawImage(dollC, 0, 0);
          ghostG.globalCompositeOperation = 'source-in';
          ghostG.fillStyle = cols[i - 1];
          ghostG.fillRect(0, 0, D, D);
          b.globalAlpha = [0.62, 0.44, 0.3, 0.2][i - 1];
          put(ghostC, bx(p[0]), Math.round(p[1] + ccy));
          b.globalAlpha = 1;
        }
      }
      if (burning()) {
        // Coming back down through the air: a sheath of fire ahead of it, tongues streaming off behind.
        const a = Math.atan2(-d.vy, d.vx);
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        pool(x + ca * 8, y + sa * 8, 60, '#ff6a28', 0.8);
        const tick = Math.floor(clock * 30);
        for (let i = -17; i <= 17; i++) {
          const q = Math.abs(i) / 17;
          const n = Math.round((1 - q * q) * 7 + 10 + noise(i * 0.7, tick * 0.9, 97) * 30);
          for (let j = 0; j < n; j += 2) {
            const back = 19 - q * q * 16 - j;
            const f = j / n + q * 0.25;
            if (f > 0.55 && (j + tick) % 3 === 0) continue;
            rect(Math.round(x + ca * back - sa * i * (1 + j * 0.006)), Math.round(y + sa * back + ca * i * (1 + j * 0.006)), 2, 2, f < 0.12 ? '#fffbe0' : f < 0.3 ? '#ffcc3c' : f < 0.6 ? '#ff7a28' : '#c8344c');
          }
        }
      } else if (speed > 2200) {
        // Vapour cone.
        const a = Math.atan2(-d.vy, d.vx);
        for (let k = 0; k < 2; k++) for (let i = -16; i <= 16; i++) {
          const back = 4 + Math.abs(i) * 0.75 + k * 7 + Math.sin(clock * 40 + i) * 0.8;
          const px = x + Math.cos(a) * (14 - back) - Math.sin(a) * i * (1.1 + k * 0.2);
          const py = y + Math.sin(a) * (14 - back) + Math.cos(a) * i * (1.1 + k * 0.2);
          rect(Math.round(px), Math.round(py), 1, 1, k ? 'rgba(220,240,255,0.5)' : '#f0faff');
        }
      }
      if (S.jet) {
        const c = Math.cos(d.angle);
        const s = Math.sin(d.angle);
        for (let i = 0; i < 12; i++) { const u = -7 + rnd(-1, 1) * (1 + i * 0.18); const v = 8 + i * 1.3; rect(Math.round(x + u * c + v * s), Math.round(y - u * s + v * c), i < 7 ? 3 : 2, i < 7 ? 3 : 2, i < 3 ? '#fffbe0' : i < 6 ? '#ffcc3c' : i < 9 ? '#ff7a28' : '#c8344c'); }
        pool(x - 6, y + 10, 34, '#ff9a48', 0.9);
      }
      put(dollC, x, y);
      if (S.frozen) { spr('ice', 0, x, y); if (S.frozen < 0.5) for (let i = 0; i < 3; i++) bolt(x, y, x + Math.cos(i * 2.1 + 0.4) * 19, y + Math.sin(i * 2.1 + 0.4) * 19, i + 40, 6, true); }
      if ((S.state === 'done' || S.state === 'menu') && d.vx < 30) {
        // Seeing stars.
        const [hx, hy] = [x + Math.sin(d.angle) * -14, y - Math.cos(d.angle) * 14];
        for (let i = 0; i < 4; i++) { const a = clock * 4 + (i / 4) * TAU; const px = Math.round(hx + Math.cos(a) * 12); const py = Math.round(hy - 9 + Math.sin(a) * 4); rect(px - 1, py, 3, 1, '#ffd23c'); rect(px, py - 1, 1, 3, Math.sin(a) > 0 ? '#fffbe0' : '#ffb63a'); }
      }
      if (S.shields > 0) {
        // The crash cage is something you can see, one bar per charge left.
        const n = S.shieldsMax;
        for (let i = 0; i < n; i++) {
          const a0 = clock * 0.8 + (i / n) * TAU;
          for (let j = 0; j < 90 / n; j++) { const a = a0 + (j / 90) * TAU * 0.82; rect(Math.round(x + Math.cos(a) * 22), Math.round(y + Math.sin(a) * 22), 1, 1, i < S.shields ? (j % 9 < 2 ? '#ffffff' : '#7ce0ff') : 'rgba(120,140,190,0.35)'); }
        }
      }
    }

    // ================================================================ cannon, slingshot drone, effects
    function drawCannon() {
      const x = bx(60);
      if (x < -60) return;
      const gr = by(0);
      const since = clock - firedAt;
      const rec = since < 0.7 ? 9 * Math.exp(-since * 7) : 0;
      shadow(x, gr, 20, 12);
      if (S.state === 'aim' || S.state === 'power') {
        const c = Math.cos(S.aimAngle);
        const s = Math.sin(S.aimAngle);
        for (let i = 0; i < 9; i++) { const t = 34 + i * 9 + ((clock * 18) % 9); const p = i > 6 ? 1 : 2; rect(Math.round(x + c * t), Math.round(gr - 17 - s * t), p, p, i < 5 ? '#fffbe0' : '#ffd8a4'); }
        // The arc scale the barrel sweeps across.
        for (let a = 14; a <= 74; a += 3) { const q = (a * Math.PI) / 180; const major = (a - 14) % 15 === 0; for (let k = 0; k < (major ? 5 : 2); k++) rect(Math.round(x + Math.cos(q) * (52 + k)), Math.round(gr - 17 - Math.sin(q) * (52 + k)), 1, 1, '#fff0c8'); }
        text(`${Math.round((S.aimAngle * 180) / Math.PI)}°`, x + c * 66 - 2, gr - 17 - s * 66 - 8, ['#fffbe0', '#ffd860', '#ff9a3c'], { scale: 2 });
      }
      const charge = S.state === 'power' ? (S.power - 0.55) / 0.45 : 0;
      drawBarrel(x + (charge > 0.6 ? Math.floor(clock * 40) % 2 : 0), gr - 17, S.aimAngle, rec);
      if (charge > 0) {
        // The fuse fizzes and the muzzle heats up as the charge builds.
        pool(x + Math.cos(S.aimAngle) * 28, gr - 17 - Math.sin(S.aimAngle) * 28, 12 + charge * 26, '#ff9a48', charge);
        for (let i = 0; i < 4; i++) rect(Math.round(x - 9 + rnd(-5, 3)), Math.round(gr - 20 + rnd(-6, 3)), 1, 1, i % 2 ? '#fff09c' : '#ff9424');
        pool(x - 8, gr - 19, 14, '#ffd860', 0.9);
      }
      stand('base', 0, x, gr + 2);
      if (since < 1.4) for (let i = 0; i < 2; i++) { const k = (since + i * 0.4) % 1; spr('fxPuff', Math.min(9, 2 + Math.floor(k * 7)), x + Math.cos(S.aimAngle) * 30 + Math.sin(k * 5) * 2, gr - 17 - Math.sin(S.aimAngle) * 30 - k * 24); }
      if (S.state === 'power' || S.state === 'aim') {
        // Power as a pressure gauge on the machine rather than a bar in a box.
        const gx = x + 74;
        const gy = gr - 34;
        const p = S.state === 'power' ? (S.power - 0.55) / 0.45 : 0;
        for (let i = 0; i < 14; i++) {
          const on = i / 14 < p;
          const c = i < 7 ? '#6cf08c' : i < 11 ? '#ffd23c' : '#ff5040';
          rect(gx + i * 6, gy - Math.round(i * 0.9), 5, 8 + Math.round(i * 0.9), '#24102e');
          rect(gx + 1 + i * 6, gy + 1 - Math.round(i * 0.9), 3, 6 + Math.round(i * 0.9), on ? c : '#6a3c64');
          if (on && i / 14 > p - 0.08) pool(gx + 2 + i * 6, gy, 16, c, 0.9);
        }
        text(S.state === 'aim' ? 'CLICK TO SET THE ANGLE' : 'CLICK TO FIRE!', gx, gy + 12, '#fff4dc', { scale: S.small ? 2 : 1 });
      }
    }

    function drawSling() {
      if (S.state !== 'flying' && S.state !== 'done') return;
      const x = Math.round(33 - S.slingKick * 40);
      const y = Math.round(195 + Math.sin(clock * 3) * 2);
      const li = bandOf(S.camY + 150);
      const fork = [x + 11, y - 9];
      const c = S.chest;
      const aim = S.aimPt ? [S.aimPt.x / 2, S.aimPt.y / 2] : [c.x / 2, c.y / 2];
      const loaded = S.boosts > 0 && S.state === 'flying';
      if (loaded && S.aimPt) {
        const miss = Math.hypot(S.aimPt.x - c.x, S.aimPt.y - c.y);
        const tint = miss <= 8 ? '#ff5040' : miss <= 28 ? '#ffd23c' : '#fff4dc';
        const n = Math.hypot(aim[0] - fork[0], aim[1] - fork[1]) / 7;
        for (let i = 1; i < n; i++) { const t = (i - (clock * 3) % 1) / n; if (t > 0) rect(Math.round(lerp(fork[0], aim[0], t)), Math.round(lerp(fork[1], aim[1], t)), 1, 1, '#fff0d0'); }
        const [ax, ay] = aim.map(Math.round);
        const g2 = miss <= 28 ? 5 : 8;
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { rect(ax + dx * g2 - (dx > 0 ? 3 : 0), ay + dy * g2, 4, 1, tint); rect(ax + dx * g2, ay + dy * g2 - (dy > 0 ? 3 : 0), 1, 4, tint); }
        rect(ax, ay, 1, 1, tint);
      }
      const w = Math.floor(clock * 24) % 2 ? 7 : 4;
      spr('sling', li, x, y);
      for (const dx of [-13, 6]) rect(x + dx - w, y - 7, w * 2 + 1, 1, '#f0ecf4');
      const a = Math.atan2(aim[1] - fork[1], aim[0] - fork[0]);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const pull = loaded && S.slingKick <= 0 ? -6 : 1;
      const line = (x0, y0, x1, y1, col, s2 = 1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0))); for (let i = 0; i <= n; i++) rect(Math.round(lerp(x0, x1, i / n)), Math.round(lerp(y0, y1, i / n)), s2, s2, col); };
      const P = (u, v) => [fork[0] + u * ca - v * sa, fork[1] + u * sa + v * ca];
      line(...P(-1, 0), x + 8, y - 1, '#7a4a2c', 2);
      for (const k of [-1, 1]) { line(...P(0, 0), ...P(5, 4.5 * k), k < 0 ? '#ffb070' : '#a86c3c', 2); line(...P(5, 4.5 * k), ...P(pull, 0), '#ffe8c0'); }
      if (loaded && S.slingKick <= 0) { const [px, py] = P(pull, 0); rect(Math.round(px) - 1, Math.round(py) - 1, 3, 3, '#ff7a28'); rect(Math.round(px), Math.round(py) - 1, 1, 1, '#fffbe0'); pool(px, py, 10, '#ff9a48', 0.8); }
      for (const pl of S.pellets) {
        pl.trail.forEach((q, i) => rect(Math.round(q.x / 2) - 1, Math.round(q.y / 2) - 1, i > 3 ? 3 : 2, i > 3 ? 3 : 2, ['#6c2c74', '#c8344c', '#f2542c', '#ff9424', '#ffcc3c', '#fffbe0'][i] || '#fffbe0'));
        if (!pl.done) pool(pl.x / 2, pl.y / 2, 20, '#ff9a48', 1);
      }
    }

    function drawEffects() {
      for (const l of lamps) pool(bx(l.x), by(l.y), l.r / 2, l.c, 1 - l.t / l.life);
      for (const f of fx) {
        if (f.t < 0) continue;
        const x = bx(f.x);
        const y = by(f.y);
        if (x > -70 && x < BW + 70 && y > -70 && y < BH + 70) { const n = frames[f.sheet].length; spr(f.sheet, Math.min(n - 1, Math.floor((f.t / f.dur) * n)), x, y); }
      }
      for (const w of waves) {
        const k = 1 - (1 - w.t) ** 3;
        const r = (w.r / 2) * k;
        const n = Math.round(10 + r * 5);
        const x = bx(w.x);
        const y = by(w.y);
        const thick = w.t < 0.35 ? 2 : 1;
        b.fillStyle = w.c;
        for (let i = 0; i < n; i++) if (w.t < 0.5 || i % 3 === 0) b.fillRect(Math.round(x + Math.cos((i / n) * TAU) * r), Math.round(y + Math.sin((i / n) * TAU) * r * w.flat), thick, thick);
      }
      for (const p of bits) {
        const k = p.t / p.life;
        if (k > 0.75 && Math.floor(p.t * 40) % 2) continue;
        const s = k > 0.6 ? Math.max(1, p.s - 1) : p.s;
        if (p.tail) for (const q of [0.03, 0.06, 0.09]) rect(bx(p.x - p.vx * q), by(p.y - p.vy * q), q < 0.05 ? 2 : 1, 1, p.c);
        if (p.flutter) { rect(bx(p.x), by(p.y), Math.sin(p.t * 14 + p.life * 9) > 0 ? 3 : 1, 2, p.c); continue; }
        rect(bx(p.x), by(p.y) - s + 1, s, s, p.c);
      }
    }

    /** Air rushing past, along the line of flight. */
    function drawSpeed(dt) {
      const d = S.dummy;
      if (!d || S.state !== 'flying' || S.captured) { streakLines = []; return; }
      const v = Math.hypot(d.vx, d.vy);
      const want = reducedMotion ? 0 : clamp((v - 700) / 90, 0, 26);
      const ux = d.vx / (v || 1);
      const uy = -d.vy / (v || 1);
      while (streakLines.length < want) streakLines.push({ x: rnd(0, BW), y: rnd(0, BH), k: rnd(0.5, 1.4) });
      if (streakLines.length > want) streakLines.length = Math.ceil(want);
      const col = S.camY < 1200 ? '255,240,210' : '200,228,255';
      for (const l of streakLines) {
        l.x -= ux * v * 0.7 * l.k * dt;
        l.y -= uy * v * 0.7 * l.k * dt;
        if (l.x < -60 || l.y < -60 || l.y > BH + 60) { const side = Math.random() < Math.abs(ux); l.x = side ? BW + rnd(0, 50) : rnd(0, BW); l.y = side ? rnd(0, BH) : uy < 0 ? -rnd(0, 40) : BH + rnd(0, 40); }
        const n = Math.min(44, (v / 60) * l.k);
        b.fillStyle = `rgba(${col},${(0.16 + l.k * 0.2).toFixed(2)})`;
        for (let i = 0; i < n; i += 1) b.fillRect(Math.round(l.x + ux * i), Math.round(l.y + uy * i), 1, 1);
      }
    }

    const WORD = { '#ff6b35': ['#fffbe0', '#ffd23c', '#ff7a28', '#e0302c'], '#ffe066': ['#ffffff', '#fff09c', '#ffc42c', '#ff8a24'], '#46d369': ['#ffffff', '#c8ffd8', '#5cf08c', '#24a85c'], '#4cc9f0': ['#ffffff', '#c8f8ff', '#5cd0ff', '#2c80e0'], '#7cf0ff': ['#ffffff', '#dcfbff', '#8ce8ff', '#4c8cf0'], '#ffb84c': ['#ffffff', '#ffe8a0', '#ffb84c', '#e0407c'], '#ff7cc0': ['#ffffff', '#ffd0e8', '#ff7cc0', '#c0307c'], '#ff6b6b': ['#fff0e0', '#ffa08c', '#ff4c44', '#b0203c'] };
    function drawWords() {
      for (const f of S.floaters) {
        if (f.band) continue; // on the height gauge
        const x = bx(f.x);
        const y = by(f.y) - 14 - (f.row ? 10 + f.row * 17 : Math.round(10 * (1 - (1 - f.t) ** 3)));
        if (f.t > 0.8 && Math.floor(f.t * 40) % 2) continue;
        const fill = WORD[f.color] || ['#ffffff', '#fff4dc', f.color, f.color];
        // Letters land one after the other.
        const s = f.text;
        const total = textWidth(s, 2);
        let cx = x - total / 2;
        [...s].forEach((ch, i) => {
          const t = clamp((f.t - i * 0.018) / 0.12, 0, 1);
          if (t > 0 && ch !== ' ') b.drawImage(textImage(ch, fill, { scale: 2 }), Math.round(cx) - 1, Math.round(y - 14 * (1 - t) ** 2 + (t > 0.7 && t < 1 ? 1 : 0)));
          cx += textWidth(ch, 2) + 2;
        });
      }
    }

    /** One or two flat drawn frames on the biggest hits, in place of a white flash. */
    function drawImpact() {
      const cx = bx(impact.x);
      const cy = by(impact.y);
      const flip = impact.t > 0.034;
      rect(0, 0, BW, BH, flip ? impact.color : '#2a0e38');
      const wedge = (n, r0, w, col, seed) => {
        const r = seeded(seed);
        b.fillStyle = col;
        b.beginPath();
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + r() * 0.2;
          const near = r0 * (0.7 + r() * 0.8);
          b.moveTo(cx + Math.cos(a) * near, cy + Math.sin(a) * near);
          b.lineTo(cx + Math.cos(a - w) * 600, cy + Math.sin(a - w) * 600);
          b.lineTo(cx + Math.cos(a + w) * 600, cy + Math.sin(a + w) * 600);
        }
        b.fill();
      };
      wedge(22, 58, 0.06, flip ? '#2a0e38' : impact.color, 3);
      wedge(16, 86, 0.035, '#ffd884', 8);
      const gr = by(0);
      if (gr < BH) rect(0, gr, BW, BH - gr, '#14061e');
      b.fillStyle = flip ? '#fff4d0' : '#ffd884';
      b.beginPath();
      for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; const r = i % 2 ? 24 : 44; b.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      b.fill();
      if (S.launched && !S.hidden) { renderDummy(flip ? 'normal' : 'flat'); put(dollC, bx(S.dummy.x), S.chest.y / 2); }
    }

    // ================================================================ HUD
    function drawHud() {
      if (S.state !== 'flying' && S.state !== 'done') return;
      const size = S.small ? 2 : 1; // on a phone the small print doubles
      const d = S.dummy;
      // Altitude ladder: where you are, and what the next band is.
      const x = BW - 14;
      const y0 = 36;
      const y1 = 196;
      const yOf = (a) => {
        const s = [0, 480, 1440, 3200, 9000];
        let i = 0;
        while (i < 3 && a > s[i + 1]) i++;
        return Math.round(y1 - ((i + clamp((a - s[i]) / (s[i + 1] - s[i]), 0, 1)) / 4) * (y1 - y0));
      };
      const cols = ['#ffae5c', '#ff9ab0', '#5cf0b4', '#9cc4ff'];
      rect(x - 1, y0 - 1, 6, y1 - y0 + 2, '#24102e');
      for (let i = 0; i < 4; i++) { const t = y1 - ((i + 1) / 4) * (y1 - y0); rect(x, t + 1, 4, (y1 - y0) / 4 - 1, bandOf(d.y) === i ? cols[i] : `${cols[i]}66`); }
      const my = yOf(Math.max(0, d.y));
      for (let i = 0; i < 5; i++) rect(x - 8 + i, my - 4 + i, 1, 9 - i * 2, '#24102e');
      for (let i = 0; i < 4; i++) rect(x - 7 + i, my - 3 + i, 1, 7 - i * 2, '#fffbe0');
      text(`${Math.max(0, Math.round(d.y / 8))}M`, x - 11, my - 3 * size, '#fffbe0', { align: 'right', scale: size });

      for (const f of S.floaters) if (f.band && (f.t < 0.8 || Math.floor(f.t * 40) % 2)) text(f.text, x - 11 + Math.round(60 * Math.max(0, 1 - f.t * 6) ** 2), my - 22, ['#ffffff', '#fff4dc', cols[bandOf(d.y)]], { align: 'right', scale: 2 });

      // Speed: big number on a sweep that fills and changes colour.
      const v = Math.round(Math.hypot(d.vx, d.vy) / 8);
      const p = clamp(v / 450, 0, 1);
      for (let i = 0; i < 20; i++) { const on = i / 20 < p; const h = 4 + Math.round(i * 0.45); rect(BW - 156 + i * 4, BH - 6 - h, 4, h + 2, '#24102e'); rect(BW - 155 + i * 4, BH - 5 - h, 2, h, on ? (i < 10 ? '#ffd23c' : i < 15 ? '#ff8a28' : '#ff4c3c') : '#6c3c68'); }
      text(`${v}`, BW - 28, BH - 19, ['#ffffff', '#fff4c8', '#ffd860', '#ffa83c'], { scale: 2, align: 'right' });
      text('M/S', BW - 24, BH - 12, '#ffe8c0');

      // Pellets, jetpack and cage as things, not words in a box.
      let hx = 12;
      const hy = 14;
      for (let i = 0; i < S.boostsMax; i++) {
        const on = i < S.boosts;
        rect(hx - 1, hy - 6, 10, 10, '#24102e');
        rect(hx, hy - 5, 8, 8, on ? '#ff7a28' : '#4c2c54');
        if (on) { rect(hx + 4, hy - 5, 4, 5, '#ffb050'); rect(hx + 5, hy - 4, 2, 2, '#fffbe0'); }
        hx += 12;
      }
      if (S.fuelMax > 0) {
        hx += 6;
        const w = 64;
        rect(hx - 1, hy - 6, w + 2, 10, '#24102e');
        rect(hx, hy - 5, w, 8, '#4c2c54');
        const f = Math.round(w * (S.fuel / S.fuelMax));
        rect(hx, hy - 5, f, 8, '#ff8a28');
        rect(hx, hy - 5, f, 2, '#ffd884');
        if (f > 2 && S.jet) rect(hx + f - 2, hy - 5, 2, 8, '#fffbe0');
        text('JET', hx + 3, hy - 4, '#fff4dc', { ink: '#6a2c34' });
        hx += w + 8;
      }
      for (let i = 0; i < S.shieldsMax; i++) {
        const on = i < S.shields;
        for (let j = 0; j < 9; j++) { const w = j < 5 ? 7 : 7 - (j - 4) * 1.6; rect(Math.round(hx + 4 - w / 2) - 1, hy - 6 + j, Math.round(w) + 2, 2, '#24102e'); }
        for (let j = 0; j < 8; j++) { const w = j < 5 ? 7 : 7 - (j - 4) * 1.8; rect(Math.round(hx + 4 - w / 2), hy - 5 + j, Math.max(1, Math.round(w)), 1, on ? (j < 2 ? '#e0fbff' : '#5cd0ff') : '#4c3c64'); }
        hx += 11;
      }
      if (S.tip && S.state === 'flying' && d.y < 1200) text(S.small ? 'TAP THE DUMMY TO BOOST IT' : 'WASD STEER    SHIFT JETPACK    CLICK THE DUMMY TO SLING A BOOST', BW / 2, 26, '#fff4dc', { align: 'center', scale: size });
      drawWarnings();
      // The next rare booster, once it is close.
      if (d.y < 1000) {
        let next = null;
        for (const o of S.objects) if (o.rare && !o.used && bx(o.x) > BW - 20 && (!next || o.x < next.x)) next = o;
        const m = next ? Math.round((next.x - d.x) / 8) : 999;
        if (m <= 220) { const [n, c] = RARE[next.kind]; const y = clamp(by(0) - 24, 206, 214); const k = Math.floor(clock * 6) % 3; text(`${n} ${m}M`, BW - 34, y - (size - 1) * 4, c, { align: 'right', scale: size }); for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const cc = j === k ? '#ffffff' : c; rect(BW - 30 + j * 6 + i, y + i, 1, 1, cc); rect(BW - 30 + j * 6 + i, y + 6 - i, 1, 1, cc); } }
      }
    }
    /** A missile on its way in: a blinking sign at the edge, at the height it is flying. */
    function drawWarnings() {
      for (const o of S.objects) {
        if (o.kind !== 'missile' || o.used || !o.lit || bx(o.x) < BW - 6 || Math.abs(o.y - S.dummy.y) > 700) continue; // one far above or below is no threat
        const y = clamp(by(o.y), 34, BH - 34);
        const near = clamp(1 - (o.x - S.camX - 960) / 1400, 0, 1);
        if (Math.floor(clock * (5 + near * 9)) % 2) continue;
        const x = BW - 38;
        for (let i = 0; i < 15; i++) { rect(x - (i >> 1) - 1, y - 8 + i, (i >> 1) * 2 + 4, 1, '#24102e'); if (i > 1 && i < 14) rect(x - (i >> 1) + 1, y - 8 + i, (i >> 1) * 2, 1, near > 0.6 ? '#ff4c3c' : '#ffb63a'); }
        rect(x, y - 3, 2, 5, '#24102e');
        rect(x, y + 3, 2, 2, '#24102e');
        pool(x + 1, y, 24, near > 0.6 ? '#ff3c30' : '#ffb63a', 0.7);
      }
    }

    // ================================================================ frame
    /** Draw one moment. dt is real time, so effects keep moving through a hit-stop. */
    function frame(scene, dt) {
      S = scene;
      dt = clamp(dt, 0, 0.05);
      clock += dt;
      ccx = Math.round(S.camX / 2);
      ccy = Math.round(S.camY / 2);
      labels = [];
      step(dt);
      if (impact) return drawImpact();
      drawWorld();
      drawGround();
      drawObjects(false);
      drawCannon();
      if (!S.clean) drawSpeed(dt);
      drawEffects();
      if (!S.clean) drawWords();
      drawDummy();
      drawObjects(true);
      drawFront();
      if (S.clean) return;
      drawSling();
      drawHud();
    }

    /**
     * Copy the picture onto a canvas context, filling (0, 0, w, h). `scale` is how many real pixels
     * one unit of w covers. Normally it goes through a whole-pixel enlargement first, so no pixel
     * looks fatter than its neighbours at odd window sizes. That costs a second big copy, so on a
     * PC that can't keep up (no graphics card, say) it switches to a plain enlargement for good.
     */
    let plain = false;
    let lateness = 0;
    let blitAt = 0;
    function blit(g, w, h, scale, shake = 0) {
      const now = performance.now();
      const gap = now - blitAt;
      blitAt = now;
      if (gap < 100) lateness = clamp(lateness + (gap > 20 ? 4 : -1), 0, 120); // over a fifth of frames late, for a second or so
      if (lateness >= 120) plain = true;
      const amp = reducedMotion ? 0 : shake * 9;
      const ox = Math.round((Math.random() - 0.5) * amp);
      const oy = Math.round((Math.random() - 0.5) * amp);
      const n = Math.ceil((w * scale) / BW - 0.02);
      if (plain || n < 2 || Math.abs((w * scale) / BW - n) < 0.02) {
        g.imageSmoothingEnabled = n < 2; // smaller than life: blend, or pixels go missing
        if (ox || oy) g.drawImage(buf, 0, 0, w, h); // fill the edge the shake uncovers
        g.drawImage(buf, (ox * w) / BW, (oy * h) / BH, w, h);
        return;
      }
      const k = Math.min(n, 3);
      if (big.width !== BW * k) (big.width = BW * k), (big.height = BH * k), (bigG.imageSmoothingEnabled = false);
      if (ox || oy) bigG.drawImage(buf, 0, 0, BW * k, BH * k);
      bigG.drawImage(buf, ox * k, oy * k, BW * k, BH * k);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'low';
      g.drawImage(big, 0, 0, w, h);
    }

    /** One of the shop's pictures, as a canvas to put in the page. */
    function icon(name) {
      const [sx, sy, w, h] = frames[`icon${name[0].toUpperCase()}${name.slice(1)}`][0];
      const c = canvasOf(28, 28);
      c.getContext('2d').drawImage(img.sheet, sx, sy, w, h, (28 - w) >> 1, (28 - h) >> 1, w, h);
      return c;
    }

    /** A line of the game's lettering, as a canvas to put in the page. */
    function words(str, fill, scale) {
      const t = textImage(str, fill, { scale });
      const c = canvasOf(t.width, t.height);
      c.getContext('2d').drawImage(t, 0, 0);
      return c;
    }

    return { buffer: buf, frame, event, blit, icon, words, /** Buffer pixel of a world point, as last drawn. */ point: (x, y) => ({ x: bx(x), y: by(y) }), get impact() { return !!impact; } };
  }

  WG.launchLabArt = { create };
})(window.WorkGames);
