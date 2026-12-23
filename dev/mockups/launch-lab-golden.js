// Launch Lab design proposal, "Golden Hour": a second renderer for the real game. It reads the
// game's state through the debug hook (__launchLab.scene) and draws the same moment in the
// proposed look. It changes nothing in the game. Development only; nothing in the app loads it.
//
// How it differs from the current look:
//   - 480 × 270 buffer (one pixel = 2 world px, was 3)
//   - every sprite is built from lit shapes, so one low sun shades everything the same way
//   - clean colour bands in the sky, dithered only at the seams
//   - a floor that recedes to the horizon, row by row
//   - each altitude band is its own place: golden hour, cloud sea, aurora, orbit
window.LaunchLabGolden = (function () {
  'use strict';
  const BW = 480;
  const BH = 270;
  const GY = 235; // buffer row of the ground with the camera at ground level
  const HORIZON = 27; // rows between the horizon and the ground line at ground level

  // ================================================================ small helpers
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => ((t = clamp(t, 0, 1)), t * t * (3 - 2 * t));
  const mod = (a, n) => ((a % n) + n) % n;
  const TAU = Math.PI * 2;
  const seeded = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 4294967296);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const mul = (a, b) => [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
  const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

  /** Value noise; `px` makes it repeat every px cells sideways. */
  function noise(x, y, seed = 0, px = 0) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const h = (i, j) => {
      if (px) i = mod(i, px);
      let n = Math.imul(i + 137, 374761393) ^ Math.imul(j + 911, 668265263) ^ Math.imul(seed + 7, 1274126177);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const fx = smooth(x - xi);
    const fy = smooth(y - yi);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), fx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), fx), fy);
  }
  const fbm = (x, y, s = 0) => noise(x, y, s) * 0.6 + noise(x * 2.1, y * 2.1, s + 1) * 0.28 + noise(x * 4.3, y * 4.3, s + 2) * 0.12;

  function paint(w, h, fn) {
    const c = canvasOf(w, h);
    const g = c.getContext('2d');
    const img = g.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const col = fn(x, y);
      if (!col) continue;
      const i = (y * w + x) * 4;
      d[i] = col[0];
      d[i + 1] = col[1];
      d[i + 2] = col[2];
      d[i + 3] = col.length > 3 ? col[3] : 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ================================================================ light
  // One light per altitude band. Materials are plain base colours; each light turns them into five
  // tones (deep shadow, shadow, base, lit, rim), so a mine in the desert and a satellite in orbit
  // are shaded by the same rules with different suns.
  const LIGHTS = [
    { L: unit(0.78, -0.3, 0.42), deep: '#54286a', shade: '#b07a9c', mid: '#fff2e4', key: '#ffd08a', rim: '#fff4c8', ink: '#24102e' }, // golden hour
    { L: unit(0.62, 0.36, 0.5), deep: '#4c3288', shade: '#a488c0', mid: '#fff0f4', key: '#ffb8b0', rim: '#fff0dc', ink: '#241440' }, // cloud sea
    { L: unit(-0.3, -0.78, 0.44), deep: '#26346c', shade: '#7c94bc', mid: '#e4f4ff', key: '#a0ffd8', rim: '#e4fff0', ink: '#0c1030' }, // aurora
    { L: unit(0.86, -0.22, 0.34), deep: '#1c2450', shade: '#6a80b4', mid: '#f4f8ff', key: '#f4fbff', rim: '#ffffff', ink: '#050818' }, // orbit
  ].map((l) => ({ ...l, deep: rgb(l.deep), shade: rgb(l.shade), mid: rgb(l.mid), key: rgb(l.key), rim: rgb(l.rim), ink: rgb(l.ink) }));
  const BAND_Y = [480, 1440, 3200]; // world height where each next band starts
  const bandOf = (y) => (y < BAND_Y[0] ? 0 : y < BAND_Y[1] ? 1 : y < BAND_Y[2] ? 2 : 3);

  const MAT = {};
  for (const [k, v] of Object.entries({
    suit: '#ffc824', limb: '#f59a1c', glove: '#e0402c', joint: '#4a3a56', white: '#f6eee2', ink: '#241c30', steel: '#a4aec4', dark: '#4a4662', red: '#e8402e', yellow: '#ffcc2c', blue: '#2ca8ee',
    green: '#34d070', wood: '#a86c3c', rock: '#8c6c7c', pink: '#ff5c9a', gold: '#ffc42c', violet: '#a060ff', navy: '#2c4c94', mud: '#7c4a2c', orange: '#ff7c28', cream: '#ffe8c0',
  })) MAT[k] = rgb(v);
  /** Colours that shine by themselves, unshaded. */
  const GLOW = {};
  for (const [k, v] of Object.entries({ gRed: '#ff4a3a', gAmber: '#ffb63a', gGreen: '#7dffa8', gIce: '#a8f4ff', gWhite: '#fffbe8' })) GLOW[k] = rgb(v);

  const toneCache = new Map();
  function tones(m, li) {
    const key = m + li;
    let t = toneCache.get(key);
    if (!t) toneCache.set(key, (t = tonesFor(MAT[m], LIGHTS[li])));
    return t;
  }
  function tonesFor(base, l) {
    return [mul(base, l.deep), mul(base, l.shade), mul(base, l.mid), mix(mul(base, l.mid), l.key, 0.42), mix(base, l.rim, 0.82)];
  }
  const toneIndex = (l, d) => ((l += (d - 0.5) * 0.14), l < -0.12 ? 0 : l < 0.3 ? 1 : l < 0.7 ? 2 : l < 0.9 ? 3 : 4);

  /**
   * Bake a sprite out of lit solids with a depth buffer. Parts:
   *   { s: [x, y, z, r], m }                 ball
   *   { c: [ax, ay, bx, by, r, z?], m }      rod with round ends
   *   { b: [x, y, w, h, z?], m, n? }         flat plate with bevelled edges (n: its facing)
   * Coordinates are in pixels from the sprite's centre. A material starting with g glows.
   */
  function bake(w, h, li, parts, { outline = true } = {}) {
    const z = new Float32Array(w * h).fill(-1e9);
    const out = new Array(w * h).fill(null);
    const light = LIGHTS[li];
    const [lx, ly, lz] = light.L;
    const put = (i, x, y, zz, nx, ny, nz, m) => {
      if (zz <= z[i]) return;
      z[i] = zz;
      out[i] = GLOW[m] || tones(m, li)[toneIndex(nx * lx + ny * ly + nz * lz, bayer(x, y))];
    };
    const cx = w / 2;
    const cy = h / 2;
    for (const p of parts) {
      let x0, x1, y0, y1;
      if (p.s) [x0, x1, y0, y1] = [p.s[0] - p.s[3], p.s[0] + p.s[3], p.s[1] - p.s[3], p.s[1] + p.s[3]];
      else if (p.c) [x0, x1, y0, y1] = [Math.min(p.c[0], p.c[2]) - p.c[4], Math.max(p.c[0], p.c[2]) + p.c[4], Math.min(p.c[1], p.c[3]) - p.c[4], Math.max(p.c[1], p.c[3]) + p.c[4]];
      else [x0, x1, y0, y1] = [p.b[0], p.b[0] + p.b[2], p.b[1], p.b[1] + p.b[3]];
      for (let y = Math.max(0, Math.floor(y0 + cy)); y < Math.min(h, Math.ceil(y1 + cy)); y++) for (let x = Math.max(0, Math.floor(x0 + cx)); x < Math.min(w, Math.ceil(x1 + cx)); x++) {
        const u = x - cx + 0.5;
        const v = y - cy + 0.5;
        const i = y * w + x;
        if (p.s) {
          const [sx, sy, sz, r] = p.s;
          const dx = u - sx;
          const dy = v - sy;
          const q = r * r - dx * dx - dy * dy;
          if (q > 0) { const zz = Math.sqrt(q); put(i, x, y, sz + zz, dx / r, dy / r, zz / r, p.m); }
        } else if (p.c) {
          const [ax, ay, bx, by, r, cz = 0] = p.c;
          const ex = bx - ax;
          const ey = by - ay;
          const t = clamp(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
          const dx = u - ax - ex * t;
          const dy = v - ay - ey * t;
          const q = r * r - dx * dx - dy * dy;
          if (q > 0) { const zz = Math.sqrt(q); put(i, x, y, cz + zz, dx / r, dy / r, zz / r, p.m); }
        } else {
          const [bx, by, bw, bh, bz = 0] = p.b;
          const l = u - bx;
          const t = v - by;
          let n = p.n || [0, 0, 1];
          if (!p.n) n = bw - l < 1 ? [0.85, 0, 0.5] : l < 1 ? [-0.85, 0, 0.5] : t < 1 ? [0.1, -0.9, 0.4] : bh - t < 1 ? [0, 0.9, 0.4] : n;
          put(i, x, y, bz, n[0], n[1], n[2], p.m);
        }
      }
    }
    return paint(w, h, (x, y) => {
      const i = y * w + x;
      if (out[i]) return out[i];
      if (!outline) return null;
      return (x > 0 && out[i - 1]) || (x < w - 1 && out[i + 1]) || (y > 0 && out[i - w]) || (y < h - 1 && out[i + w]) ? light.ink : null;
    });
  }
  /** The same sprite in all four lights, baked on first use. */
  const lit = (fn) => { const c = []; return (li) => c[li] || (c[li] = fn(li)); };

  // ================================================================ text (generic 5 × 7 dot-matrix)
  const FONT = {
    '!': '5f', $: '242a7f2a12', '%': '2313086462', "'": '0503', '(': '1c2241', ')': '41221c', '+': '08083e0808', ',': '4020', '-': '080808', '.': '40', '/': '2010080402',
    0: '3e5149453e', 1: '427f40', 2: '7249494946', 3: '21414d4d33', 4: '1814127f10', 5: '2745454539', 6: '3c4a494931', 7: '4121110907', 8: '3649494936', 9: '464949291e', ':': '14', '?': '0201590906',
    A: '7c1211127c', B: '7f49494936', C: '3e41414122', D: '7f4141413e', E: '7f49494941', F: '7f09090901', G: '3e41415173', H: '7f0808087f', I: '417f41', J: '2040413f01', K: '7f08142241', L: '7f40404040', M: '7f021c027f',
    N: '7f0408107f', O: '3e4141413e', P: '7f09090906', Q: '3e4151215e', R: '7f09192946', S: '2649494932', T: '03017f0103', U: '3f4040403f', V: '1f2040201f', W: '3f4038403f', X: '6314081463', Y: '0304780403', Z: '6159494d43',
    '×': '140814', '°': '06090906', '→': '08082a1c08',
  };
  const glyph = (ch) => (FONT[ch] ? FONT[ch].match(/../g).map((c) => parseInt(c, 16)) : [0, 0, 0]);
  const textWidth = (s, k = 1) => ([...String(s).toUpperCase()].reduce((w, ch) => w + glyph(ch).length + 1, 0) - 1) * k;
  const textCache = new Map();
  /** A baked line of text. fill: one colour, or a list of row colours from top to bottom. */
  function textImage(str, fill, { scale = 1, ink = '#24102e', edge = 1 } = {}) {
    const key = [str, fill, scale, ink, edge].join('|');
    if (textCache.has(key)) return textCache.get(key);
    if (textCache.size > 400) textCache.clear();
    const s = String(str).toUpperCase();
    const c = canvasOf(textWidth(s, scale) + edge * 2, 7 * scale + edge * 2 + (scale > 1 ? 1 : 0));
    const g = c.getContext('2d');
    const pass = (ox, oy, col) => {
      let x = edge + ox;
      for (const ch of s) {
        const cols = glyph(ch);
        cols.forEach((bits, i) => {
          for (let r = 0; r < 7; r++) if ((bits >> r) & 1) for (let k = 0; k < scale; k++) {
            g.fillStyle = col || (Array.isArray(fill) ? fill[Math.floor(((r * scale + k) / (7 * scale)) * fill.length)] : fill);
            g.fillRect(x + i * scale, edge + r * scale + k + oy, scale, 1);
          }
        });
        x += (cols.length + 1) * scale;
      }
    };
    if (ink) {
      for (let oy = -edge; oy <= edge; oy++) for (let ox = -edge; ox <= edge; ox++) if (ox || oy) pass(ox, oy, ink);
      if (scale > 1) pass(0, edge + 1, ink);
    }
    pass(0, 0, null);
    textCache.set(key, c);
    return c;
  }

  // ================================================================ the renderer
  function create(getScene, { reducedMotion = false } = {}) {
    const buf = canvasOf(BW, BH);
    const b = buf.getContext('2d');
    const big = canvasOf(BW * 3, BH * 3); // whole-pixel upscale, then smoothed to the real size: no uneven pixels
    const bigG = big.getContext('2d');
    bigG.imageSmoothingEnabled = false;
    const options = { impact: true, foreground: true, hud: true };

    let S = null; // this frame's scene
    let ccx = 0;
    let ccy = 0;
    let clock = 0;
    const bx = (x) => Math.round(x / 2) - ccx;
    const by = (y) => GY - Math.round(y / 2) + ccy;
    const rect = (x, y, w, h, c) => { b.fillStyle = c; b.fillRect(x, y, w, h); };
    const put = (img, x, y) => b.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
    const stand = (img, x, y) => b.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height));
    function text(str, x, y, fill, opt = {}) {
      const img = textImage(str, fill, opt);
      const e = opt.edge ?? 1;
      b.drawImage(img, Math.round(opt.align === 'right' ? x - img.width + e : opt.align === 'center' ? x - img.width / 2 : x - e), Math.round(y - e));
    }

    // ---------------------------------------------------------------- light pools
    const pools = new Map();
    /** A stepped pool of light, added on top of the picture. */
    function pool(x, y, r, color, power = 1) {
      r = Math.max(2, Math.round(r / 2) * 2);
      const key = r + color;
      if (!pools.has(key)) {
        const c = rgb(color);
        pools.set(key, paint(r * 2, r * 2, (px, py) => {
          const k = 1 - Math.hypot(px - r + 0.5, py - r + 0.5) / r;
          const step = Math.floor(clamp(k + (bayer(px, py) - 0.5) * 0.12, 0, 1) * 5);
          return step > 0 ? [...c, step * step * 7] : null;
        }));
        if (pools.size > 160) pools.delete(pools.keys().next().value);
      }
      b.globalCompositeOperation = 'lighter';
      b.globalAlpha = clamp(power, 0, 1);
      put(pools.get(key), x, y);
      b.globalAlpha = 1;
      b.globalCompositeOperation = 'source-over';
    }

    // ---------------------------------------------------------------- sky
    const SKY = [[0, '#fff0b0'], [18, '#ffd884'], [40, '#ffb066'], [66, '#ff8a58'], [94, '#f4645e'], [126, '#cc4a76'], [164, '#963e88'], [206, '#643690'], [256, '#403084'], [316, '#282a6c'], [390, '#182052'], [480, '#0e163c'], [600, '#080c26'], [820, '#040614'], [1200, '#020308']];
    const SKY_H = 1240;
    const sky = (() => {
      const row = [];
      for (let h = 0; h < SKY_H; h++) {
        let i = 0;
        while (i < SKY.length - 2 && h >= SKY[i + 1][0]) i++;
        const t = clamp((h - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]), 0, 1);
        // Two flat steps per stop, with a short dithered seam between steps.
        const st = t * 2;
        const k = Math.floor(st);
        const c = (n) => mix(rgb(SKY[i][1]), rgb(SKY[i + 1][1]), clamp(n / 2, 0, 1));
        row.push([c(k), c(k + 1), clamp((st - k - 0.62) / 0.38, 0, 1)]);
      }
      const r = seeded(11);
      const stars = new Map();
      for (let i = 0; i < 1500; i++) {
        const h = 230 + Math.floor(r() * (SKY_H - 240));
        if (r() > (h - 230) / 380) continue;
        const v = r();
        stars.set(h * BW + Math.floor(r() * BW), v < 0.06 ? 3 : v < 0.3 ? 2 : 1);
      }
      const TONE = [null, [104, 116, 176], [190, 200, 236], [255, 250, 232]];
      return paint(BW, SKY_H, (x, y) => {
        const h = SKY_H - 1 - y;
        const s = stars.get(h * BW + x);
        if (s) return TONE[s];
        // A faint river of stars across the top.
        if (h > 420) {
          const d = Math.abs(h - 640 - (x - 240) * 0.75 + (fbm(x / 40, h / 40, 5) - 0.5) * 90);
          const m = (1 - d / 95) * fbm(x / 16, h / 16, 8) * clamp((h - 420) / 120, 0, 1);
          if (m > 0.36 + bayer(x, y) * 0.16) return m > 0.62 ? [66, 58, 118] : m > 0.5 ? [44, 40, 92] : [26, 26, 66];
        }
        const [a, c, k] = row[h];
        return k > bayer(x, y) ? c : a;
      });
    })();

    const SUN_X = 338;
    const sun = paint(150, 150, (x, y) => {
      const d = Math.hypot(x - 74.5, y - 74.5) + (bayer(x, y) - 0.5) * 1.6;
      if (d < 25) return [255, 252, 232];
      if (d < 27) return [255, 240, 176];
      return d < 36 ? [255, 222, 130, 150] : d < 48 ? [255, 196, 110, 96] : d < 62 ? [255, 170, 100, 54] : d < 74 ? [255, 150, 100, 26] : null;
    });

    // Long bars of cloud near the horizon, lit from underneath by the low sun.
    const bars = (() => {
      const w = 960;
      const h = 150;
      const r = seeded(21);
      const list = Array.from({ length: 17 }, () => ({ x: r() * w, y: 8 + r() * 134, rx: 50 + r() * 120, ry: 2 + r() * 4.5 }));
      return paint(w, h, (x, y) => {
        for (const c of list) {
          const dx = Math.min(Math.abs(x - c.x), w - Math.abs(x - c.x)) / c.rx;
          if (dx >= 1) continue;
          const dy = y - c.y + (noise(x / 13, c.y, 4, Math.round(w / 13)) - 0.5) * 4;
          const e = c.ry * Math.sqrt(1 - dx * dx);
          if (Math.abs(dy) > e) continue;
          const t = y / h; // low bars burn, high ones cool
          const low = mix(rgb('#ff8a78'), rgb('#ffe6a0'), t);
          const body = mix(rgb('#7c3c8c'), rgb('#f07058'), t);
          return dy > e - 1.4 ? low : dy > e * 0.1 ? mix(low, body, 0.55) : body;
        }
        return null;
      });
    })();

    // ---------------------------------------------------------------- clouds built from lit balls
    const C_RAMP = [
      ['#8a4488', '#b4507e', '#e06a72', '#ff9668', '#ffc684', '#fff0c0'],
      ['#6a4a9c', '#9a5aa4', '#cc74a4', '#f498a4', '#ffc4b0', '#fff2dc'],
      ['#222c68', '#2c3c7c', '#3a5490', '#4e76a4', '#6ea4b8', '#a4dccc'],
      ['#1a1638', '#2a2450', '#40386c', '#5c528c', '#8478b0', '#b8b0dc'], // storm
    ].map((r) => r.map(rgb));
    const C_LIGHT = [unit(0.62, 0.42, 0.5), unit(0.58, 0.2, 0.6), unit(-0.2, -0.8, 0.5), unit(0.3, -0.7, 0.6)];
    function cloud(w, h, balls, k, { flat = h, wrap = false, boost = 0 } = {}) {
      const z = new Float32Array(w * h).fill(-1e9);
      const out = new Array(w * h).fill(null);
      const [lx, ly, lz] = C_LIGHT[k];
      // Grow small lumps out of the big ones, so a bank reads as cloud and not as a pile of balls.
      const grow = seeded(Math.round(w * 7 + balls.length));
      balls = balls.flatMap((q) => [q, ...Array.from({ length: q[3] > 6 ? 5 : 2 }, () => { const a = grow() * TAU; const m = q[3] * (0.55 + grow() * 0.4); return [q[0] + Math.cos(a) * m, q[1] + Math.sin(a) * m * 0.8, q[2] + q[3] * (0.1 + grow() * 0.45), q[3] * (0.28 + grow() * 0.24)]; })]);
      for (const [cx, cy, cz, r] of balls) for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, flat, cy + r); y++) for (let xx = Math.floor(cx - r); xx < cx + r; xx++) {
        const x = wrap ? mod(xx, w) : xx;
        if (x < 0 || x >= w) continue;
        const n = (noise(x / 4, y / 4, 3) - 0.5) * Math.min(4.2, r * 0.5);
        const dx = xx + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const q = (r + n) ** 2 - dx * dx - dy * dy;
        if (q <= 0) continue;
        const zz = Math.sqrt(q);
        const i = y * w + x;
        if (cz + zz <= z[i]) continue;
        z[i] = cz + zz;
        const l = (dx * lx + dy * ly + zz * lz) / r + (bayer(x, y) - 0.5) * 0.16 + boost;
        out[i] = C_RAMP[k][clamp(Math.floor((l + 0.42) * 4.4), 0, 5)];
      }
      return paint(w, h, (x, y) => out[y * w + x]);
    }
    function puffCloud(seed, w, k, opt) {
      const r = seeded(seed);
      const h = Math.round(w * 0.46);
      const balls = [];
      const n = 7 + Math.round(w / 14);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const hump = Math.sin(t * Math.PI) ** 0.7;
        const rad = w * (0.07 + 0.1 * hump * (0.6 + r() * 0.6));
        balls.push([w * (0.1 + 0.8 * t), h - 2 - rad * 0.5 - r() * hump * h * 0.36, r() * 6, rad]);
      }
      return cloud(w, h, balls, k, { flat: h - 1, ...opt });
    }
    const cloudArt = [0, 1].map((k) => [[41, 34], [57, 52], [73, 78], [95, 112]].map(([s, w]) => puffCloud(s + k, w, k)));
    // Thin streaks for the jet stream.
    const streaks = [0, 1, 2].map((i) => paint(200, 14, (x, y) => {
      const e = Math.sin((x / 200) * Math.PI) ** 0.6;
      const v = noise(x / 34, y / 2.2 + i * 9, 30 + i) * e;
      const s = v + (bayer(x, y) - 0.5) * 0.1;
      return s > 0.66 ? [120, 170, 200, 150] : s > 0.52 ? [84, 120, 176, 120] : s > 0.42 ? [60, 84, 148, 90] : null;
    }));
    const field = Array.from({ length: 22 }, (_, i) => {
      const r = seeded(300 + i * 17);
      const depth = [0.28, 0.45, 0.7][i % 3];
      return { x: r() * 1500, alt: 330 + r() ** 0.8 * 1500, depth, size: i % 3 === 0 ? (r() < 0.5 ? 0 : 1) : i % 3 === 1 ? 1 + (r() < 0.4 ? 1 : 0) : 2 + (r() < 0.4 ? 1 : 0) };
    }).sort((p, q) => p.depth - q.depth);
    const jets = Array.from({ length: 12 }, (_, i) => {
      const r = seeded(700 + i * 13);
      return { x: r() * 900, alt: 1500 + r() * 1900, depth: 0.5 + r() * 0.5, art: i % 3 };
    });
    // The cloud sea: two rolling banks you break through on the way up.
    const sea = [[0, 88, 6, 1], [1, 104, 9, 1]].map(([i, h, rad, k]) => {
      const r = seeded(900 + i);
      const balls = [];
      for (let j = 0; j < 110; j++) {
        const d = r();
        const swell = Math.sin((j / 110) * TAU * 5 + i * 2) * 7;
        balls.push([(j / 110) * 960 + r() * 30, 24 + swell * (1 - d) + d * (h - 22), d * 40, rad + r() * 7 + d * 8]);
      }
      return cloud(960, h + 26, balls, k, { wrap: true });
    });

    // ---------------------------------------------------------------- land
    // Buttes: a cap of hard rock, a cliff that steps in and out, and a long skirt of scree.
    const mesaLayer = (seed, w, h, cols, minH, maxH, gap) => {
      const [litC, mid, shade, dark] = cols.map(rgb);
      const r = seeded(seed);
      const cliff = new Float32Array(w); // height of the cliff top
      const scree = new Float32Array(w); // height of the skirt
      const at = (arr, x, v) => { x = mod(Math.round(x), w); if (v > arr[x]) arr[x] = v; };
      for (let x = r() * gap; x < w - 40; x += gap * (0.45 + r() * 1.3)) {
        const mh = minH + r() ** 1.4 * (maxH - minH);
        const mw = mh * (0.5 + r() * 1.9);
        const skirt = mh * (0.9 + r() * 0.6);
        for (let i = -mw / 2 - skirt; i <= mw / 2 + skirt; i++) {
          const out = Math.abs(i) - mw / 2;
          at(scree, x + i, out < 0 ? mh * 0.5 : mh * 0.5 * (1 - out / skirt) ** 1.5);
          if (out < 0) at(cliff, x + i, mh * (0.93 + 0.07 * noise((x + i) / 6, 1, seed)) - (out > -2 ? mh * 0.16 : 0) - (noise((x + i) / 11, 5, seed) > 0.7 ? mh * 0.12 : 0));
        }
        if (r() < 0.45) { const sx = x + (r() < 0.5 ? -1 : 1) * (mw / 2 + 4 + r() * 8); const sw = 1 + r() * 2; for (let i = -sw; i <= sw; i++) at(cliff, sx + i, mh * (0.72 + r() * 0.1)); } // a lone spire
      }
      return paint(w, h, (x, y) => {
        const up = h - y;
        const lowland = 2.5 + noise(x / 24, 9, seed, Math.round(w / 24)) * 4;
        const base = Math.max(scree[x], lowland);
        const top = Math.max(base, cliff[x]);
        if (up > top) return null;
        const d = (bayer(x, y) - 0.5) * 0.5;
        if (up > base) {
          // How far this bit of cliff is from the sun side, and how the rock folds.
          let run = 0;
          while (run < 9 && Math.max(cliff[mod(x + run + 1, w)], 0) >= up) run++;
          const fold = noise(x / 3.2, up / 26, seed) - noise((x + 1.6) / 3.2, up / 26, seed);
          if (up > top - 1.2) return litC;
          const l = (run < 2 ? 1 : run < 6 ? 0.3 : -0.12) + fold * 1.1 + d * 0.5;
          return l > 0.62 ? litC : l > 0.12 ? mid : l > -0.32 ? shade : dark;
        }
        const slope = scree[mod(x - 2, w)] - scree[mod(x + 2, w)]; // facing right when falling to the right
        const l = slope * 0.55 + (up > base - 1 ? 0.35 : 0) + d + (noise(x / 5, up / 3, seed + 3) - 0.5) * 0.5;
        return l > 0.42 ? litC : l > -0.18 ? mid : shade;
      });
    };
    const mesaFar = mesaLayer(5, 960, 44, ['#ffc48c', '#ee9078', '#d4727c', '#bc6280'], 9, 26, 74);
    const mesaNear = mesaLayer(12, 1200, 66, ['#ffa468', '#cc6068', '#944672', '#783a6e'], 14, 52, 150);

    // The floor: 128 depths from the horizon (0) to your feet (1), each scrolled at its own speed.
    const FLOOR_N = 128;
    const floor = paint(960, FLOOR_N, (x, y) => {
      const t = (y + 0.5) / FLOOR_N;
      const G = [[0, '#ffcc8c'], [0.12, '#f49a74'], [0.34, '#c8686e'], [0.62, '#8a4670'], [1, '#54305e']];
      let i = 0;
      while (i < G.length - 2 && t > G[i + 1][0]) i++;
      const base = mix(rgb(G[i][1]), rgb(G[i + 1][1]), (t - G[i][0]) / (G[i + 1][0] - G[i][0]));
      const cells = Math.max(4, Math.round(960 / (6 + t * 60)));
      const n = noise((x / 960) * cells, y * 0.55, 60, cells);
      const crack = noise((x / 960) * cells * 3, y * 0.9, 64, cells * 3);
      if (crack > 0.86) return mix(base, [48, 24, 62], 0.4);
      return n > 0.68 ? mix(base, [255, 190, 130], 0.24) : n < 0.3 ? mix(base, [70, 34, 84], 0.3) : base;
    });

    // The test range, standing on the floor part-way back.
    const RANGE_T = 0.4;
    const RANGE_W = 1300;
    const range = (() => {
      const h = 84;
      const base = 66;
      const c = canvasOf(RANGE_W, h);
      const g = c.getContext('2d');
      const R = (x, y, w, hh, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(hh)); };
      const [LIT, MID, SHADE, DARK] = ['#ffbe7c', '#a8566c', '#74406e', '#4c2c5c'];
      const shadow = (x, w, len) => { for (let i = 0; i < 12; i++) R(x - i * len, base + i, w, 1, i < 9 || i % 2 ? 'rgba(66,28,84,0.42)' : 'rgba(66,28,84,0.2)'); };
      const block = (x, w, hh, { side = 3, roof = 1 } = {}) => {
        shadow(x, w, 2.4);
        R(x, base - hh, w, hh, SHADE);
        R(x + w * 0.5, base - hh, w * 0.5, hh, MID);
        R(x + w - side, base - hh, side, hh, LIT);
        R(x, base - hh, w, roof, LIT);
        R(x, base - 1, w, 1, DARK);
      };
      const windows = (x, y, n, gap, on = '#ffe08a') => { for (let i = 0; i < n; i++) R(x + i * gap, y, 2, 2, (i * 7) % 5 === 0 ? DARK : on); };
      // Control tower.
      block(60, 10, 40);
      R(54, base - 52, 22, 12, DARK); R(55, base - 50, 20, 6, '#ffd884'); R(60, base - 50, 1, 6, DARK); R(68, base - 50, 1, 6, DARK);
      R(73, base - 52, 3, 12, LIT); R(54, base - 53, 22, 1, LIT); R(64, base - 62, 1, 10, SHADE);
      block(76, 40, 14); windows(80, base - 9, 8, 4);
      // Hangar with its doors open.
      shadow(180, 84, 2.4);
      for (let x = 0; x < 84; x++) {
        const hh = Math.round(Math.sqrt(1 - ((x - 42) / 42) ** 2) * 14) + 16;
        const col = x > 72 ? LIT : x > 50 ? MID : SHADE;
        R(180 + x, base - hh, 1, hh, x % 8 === 0 ? DARK : col);
        R(180 + x, base - hh, 1, 1, LIT);
      }
      R(196, base - 18, 46, 18, '#2c1838'); R(198, base - 16, 42, 16, '#6c3448'); R(204, base - 9, 30, 9, '#ff9e58'); R(210, base - 13, 16, 13, '#ffd884'); R(215, base - 9, 7, 9, '#4c2c5c');
      // Radar dish.
      shadow(330, 6, 2.4); R(332, base - 22, 4, 22, SHADE); R(335, base - 22, 1, 22, LIT);
      for (let i = -11; i <= 11; i++) { const e = Math.round(Math.sqrt(121 - i * i) * 0.5); R(334 + i, base - 32 - e, 1, e * 2 + 1, i > 5 ? LIT : i > -3 ? MID : SHADE); }
      R(338, base - 36, 7, 1, DARK); R(345, base - 37, 2, 3, LIT);
      // Water tower.
      shadow(420, 26, 2.4);
      for (const x of [422, 432, 442]) R(x, base - 28, 1, 28, x > 440 ? LIT : SHADE);
      R(422, base - 15, 21, 1, SHADE); R(418, base - 44, 28, 16, SHADE); R(432, base - 44, 14, 16, MID); R(443, base - 44, 3, 16, LIT); R(422, base - 48, 20, 4, MID); R(418, base - 44, 28, 1, LIT); R(418, base - 38, 28, 2, '#e8402e');
      // Grandstand and scoreboard.
      for (let i = 0; i < 6; i++) { shadow(540 + i * 9, 9, 2.4); R(540 + i * 9, base - 6 - i * 4, 10, 6 + i * 4, i % 2 ? SHADE : MID); R(540 + i * 9, base - 6 - i * 4, 10, 1, LIT); }
      R(594, base - 40, 3, 40, LIT); R(540, base - 42, 58, 2, SHADE); R(540, base - 43, 58, 1, LIT);
      shadow(640, 44, 2.4); R(646, base - 14, 2, 14, SHADE); R(676, base - 14, 2, 14, LIT); R(638, base - 34, 46, 20, '#2c1838'); R(638, base - 35, 46, 1, LIT); R(683, base - 34, 2, 20, LIT);
      for (let i = 0; i < 34; i++) if (noise(i / 2, 1, 77) > 0.42) R(642 + i, base - 29 + (i % 3) * 4, 1, 2, '#ffb63a');
      // Gantry with a spare rocket, tanks and huts.
      shadow(780, 22, 2.4); for (let y = 0; y < 54; y += 6) { R(780, base - 54 + y, 10, 1, SHADE); R(780 + (y % 12 ? 0 : 9), base - 54 + y, 1, 6, SHADE); }
      R(780, base - 54, 1, 54, SHADE); R(789, base - 54, 1, 54, LIT);
      R(794, base - 42, 10, 40, '#d8a0a0'); R(794, base - 42, 4, 40, MID); R(802, base - 42, 2, 40, '#fff0c8'); for (let i = 0; i < 8; i++) R(794 + i * 0.6, base - 42 - i, 10 - i * 1.2, 1, i > 4 ? '#e8402e' : '#ff8a5a'); R(794, base - 26, 10, 3, '#e8402e'); R(791, base - 9, 3, 7, '#e8402e'); R(804, base - 9, 3, 7, '#ff9a6a');
      for (const x of [870, 892, 914]) { shadow(x, 18, 2.4); R(x, base - 14, 18, 14, SHADE); R(x + 9, base - 14, 9, 14, MID); R(x + 15, base - 14, 3, 14, LIT); R(x + 2, base - 16, 14, 2, MID); R(x, base - 14, 18, 1, LIT); }
      block(990, 64, 12); windows(996, base - 8, 13, 4); block(1010, 20, 20); windows(1013, base - 16, 4, 4);
      shadow(1130, 40, 2.4); block(1130, 40, 9, { side: 2 }); R(1136, base - 5, 6, 5, DARK);
      for (const x of [20, 150, 300, 500, 720, 960, 1100, 1240]) { R(x, base - 24, 1, 24, SHADE); R(x - 3, base - 25, 7, 2, DARK); R(x - 3, base - 23, 7, 1, '#fff0c0'); }
      return { img: c, base };
    })();

    // Runway face and the soil under it.
    const G_W = 512;
    const G_H = 60;
    const ground = (() => {
      const r = seeded(31);
      const bits = Array.from({ length: 60 }, () => [Math.floor(r() * G_W), 20 + Math.floor(r() * 38), 1 + Math.floor(r() * 4), r()]);
      const c = paint(G_W, G_H, (x, y) => {
        if (y === 0) return rgb('#fff4cc');
        if (y === 1) return rgb('#ffdca4');
        if (y < 8) {
          if (x % 64 === 0) return rgb('#7a5a6e');
          if (x % 64 === 1) return rgb('#ffdca4');
          const n = noise(x / 9, y / 2, 41, Math.round(G_W / 9));
          return rgb(y === 7 ? '#8a6478' : n > 0.72 ? '#b08a8c' : n < 0.2 ? '#e4bc9c' : '#d0a696');
        }
        if (y < 14) {
          const worn = noise(x / 6, y / 3, 42, Math.round(G_W / 6)) > 0.76;
          const on = mod(x + y, 16) < 8;
          return rgb(worn ? '#8a6478' : on ? (y === 8 ? '#fff0a0' : y === 13 ? '#d08a2c' : '#ffc42c') : y === 8 ? '#4a3450' : '#2c1c34');
        }
        if (y === 14) return rgb('#1e1028');
        for (const [bxx, byy, s, v] of bits) if (Math.hypot(x - bxx, (y - byy) * 1.3) < s) return rgb(v < 0.5 ? '#3c2040' : y < byy ? '#c08068' : '#8a5458');
        const wave = noise(x / 40, 2, 43, Math.round(G_W / 40)) * 8;
        const d = y + wave + (bayer(x, y) - 0.5) * 2;
        return rgb(d < 26 ? '#80485a' : d < 30 ? '#a8605c' : d < 42 ? '#643a56' : d < 45 ? '#7c4658' : '#442848');
      });
      return c;
    })();

    // Silhouettes that whip past in front, always below the ground line so they never hide play.
    const front = (() => {
      const w = 900;
      const h = 34;
      const c = canvasOf(w, h);
      const g = c.getContext('2d');
      const col = '#2a1238';
      const P = (x, y, ww, hh) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); };
      const r = seeded(51);
      const cells = Math.round(w / 22);
      for (let x = 0; x < w; x++) { const k = Math.floor(5 + noise(x / 22, 1, 52, cells) * 9); P(x, h - k, 1, k); }
      for (const x of [70, 420, 760]) { P(x, 5, 5, 29); P(x + 1, 4, 3, 1); P(x - 6, 11, 3, 9); P(x - 6, 18, 7, 3); P(x + 8, 8, 3, 9); P(x + 4, 15, 7, 3); } // cactus
      for (const x of [230, 590]) for (let k = 0; k < 3; k++) { P(x - (k % 2), 13 + k * 7, 20, 6); P(x + 1 - (k % 2), 12 + k * 7, 18, 8); } // tyres
      for (let k = 0; k < 40; k++) { const x = Math.floor(r() * w); const q = 3 + Math.floor(r() * 7); for (let m = -2; m <= 2; m++) P(x + m * 2, h - 8 - q + Math.abs(m) * 2, 1, q + 4); }
      const img = g.getImageData(0, 0, w, h);
      const on = (x, y) => x >= 0 && x < w && y >= 0 && img.data[(y * w + x) * 4 + 3] > 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && !on(x + 1, y) && x < w - 1) { g.fillStyle = on(x - 1, y) ? '#b4504e' : '#5c2850'; g.fillRect(x, y, 1, 1); }
      return c;
    })();

    // ---------------------------------------------------------------- high up: aurora and the planet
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

    const PLANET_H = 130;
    const planet = (() => {
      const R = 640;
      const cx = 215;
      const cy = 24 + R;
      const sea1 = ['#0a1438', '#0f2050', '#17306c', '#2450a0', '#3c80cc'].map(rgb);
      const cl = ['#1c2c60', '#345090', '#6090c8', '#ffb890', '#fff0dc'].map(rgb);
      const r = seeded(71);
      const cities = new Set(Array.from({ length: 170 }, () => { const x = Math.floor(r() * 300); return Math.floor(44 + r() * 80) * BW + x + (noise(x / 14, 3, 72) > 0.5 ? 0 : 9999999); }));
      return paint(BW, PLANET_H, (x, y) => {
        const d = Math.hypot(x - cx, y - cy);
        const sunward = clamp((x - 180) / 260, 0, 1); // the day side is on the right
        if (d > R) {
          const k = (d - R) / (5 + sunward * 13) + (bayer(x, y) - 0.5) * 0.22;
          if (k > 1) return null;
          const c = mix(rgb('#3c8cf0'), rgb('#ffd8a0'), sunward * (1 - k));
          return [...c, k < 0.25 ? 255 : k < 0.5 ? 170 : k < 0.75 ? 96 : 44];
        }
        const deep = (R - d) / 100;
        const li = clamp(sunward * 1.25 - deep * 1.1 + 0.12, 0, 1);
        const s = clamp(Math.floor((li + (bayer(x, y) - 0.5) * 0.16) * 5), 0, 4);
        if (d > R - 1.5) return mix(rgb('#7cd0ff'), rgb('#fff4d8'), sunward);
        const v = fbm(x / 34 + y / 60, (y + deep * 40) / 9, 73);
        if (v > 0.56) return cl[s];
        if (s < 2 && cities.has(y * BW + x)) return rgb('#ffc870');
        return sea1[s];
      });
    })();
    const moon = paint(46, 46, (x, y) => {
      const dx = (x - 22.5) / 20;
      const dy = (y - 22.5) / 20;
      const q = 1 - dx * dx - dy * dy;
      if (q <= 0) return null;
      const crater = [[-0.3, 0.2, 0.24], [0.25, -0.35, 0.18], [0.1, 0.45, 0.14], [-0.45, -0.35, 0.13], [0.5, 0.15, 0.12]].some(([a, c, r]) => Math.hypot(dx - a, dy - c) < r);
      const l = dx * 0.7 - dy * 0.2 + Math.sqrt(q) * 0.5 + (bayer(x, y) - 0.5) * 0.14 - (crater ? 0.2 : 0);
      return rgb(l > 0.62 ? '#fffbe8' : l > 0.36 ? '#d8d4e4' : l > 0.1 ? '#9c9cc4' : l > -0.2 ? '#565a90' : '#262c5c');
    });

    // ================================================================ sprites
    const GSPR = {
      trampoline: lit((li) => bake(46, 14, li, [
        { c: [-17, 6, -13, -2, 1.1], m: 'steel' }, { c: [17, 6, 13, -2, 1.1], m: 'steel' }, { c: [-13, 5, 13, -1, 0.7, -3], m: 'dark' }, { c: [13, 5, -13, -1, 0.7, -3], m: 'dark' },
        { c: [-18.5, -3, -13, -3, 2, 3], m: 'red' }, { c: [18.5, -3, 13, -3, 2, 3], m: 'red' },
      ])),
      mine: lit((li) => bake(22, 16, li, [
        { s: [0, 3.5, 0, 6], m: 'dark' }, { b: [-7, 4, 14, 3, 8], m: 'yellow' }, { b: [-4, 4, 3, 3, 9], m: 'ink' }, { b: [2, 4, 3, 3, 9], m: 'ink' },
        { c: [-5.5, -1.5, -7.5, -3.5, 0.9], m: 'steel' }, { c: [5.5, -1.5, 7.5, -3.5, 0.9], m: 'steel' }, { c: [0, -3, 0, -5, 1.2, 4], m: 'steel' },
      ])),
      spikes: lit((li) => {
        const p = [{ b: [-14, 5, 28, 4, 5], m: 'dark' }, { b: [-14, 5, 28, 1, 6], m: 'red' }];
        for (let i = -2; i <= 2; i++) for (let j = 0; j < 13; j++) {
          const w = 3 - j * 0.23;
          const x = i * 5.6;
          p.push({ b: [x - w, 5 - j, w, 1.01, 2], m: 'steel', n: [-0.6, 0, 0.6] }, { b: [x, 5 - j, w, 1.01, 2], m: 'steel', n: [0.94, -0.2, 0.3] });
        }
        return bake(34, 18, li, p);
      }),
      ramp: lit((li) => {
        const p = [];
        for (let i = 0; i < 62; i++) {
          const top = 9 - (i / 61) * 18;
          p.push({ b: [i - 31, top, 1.01, 3, 4], m: mod(i, 12) < 6 ? 'yellow' : 'ink', n: mod(i, 12) < 6 ? [0.5, -0.6, 0.6] : [0, 0, 1] });
        }
        for (const x of [-10, 6, 22]) p.push({ c: [x, 9.5, x, 9 - ((x + 31) / 61) * 18 + 3, 1.1], m: 'steel' });
        p.push({ c: [-10, 9, 6, 1, 0.7, -2], m: 'steel' }, { c: [6, 9, 22, -3, 0.7, -2], m: 'steel' }, { c: [28, 9.5, 28, -5, 1.2], m: 'steel' });
        return bake(68, 26, li, p);
      }),
      vent: lit((li) => bake(36, 14, li, [{ s: [-9, 6, 0, 7], m: 'rock' }, { s: [9, 6, 0, 7], m: 'rock' }, { s: [-3, 5, 2, 6], m: 'rock' }, { s: [4, 5, 3, 6], m: 'rock' }, { b: [-5, -2, 10, 2, 20], m: 'gIce' }])),
      base: lit((li) => {
        const p = [];
        for (let j = 0; j < 15; j++) p.push({ b: [-9 - j * 0.5, -7 + j, 18 + j, 1.01, 0], m: 'dark', n: [0, -0.1, 1] }, { b: [6 + j * 0.5, -7 + j, 3, 1.01, 1], m: 'dark', n: [0.95, 0, 0.3] });
        p.push({ b: [-17, 6, 34, 2, 2], m: 'yellow' }, { s: [0, -6, 4, 5], m: 'steel' }, { s: [0, -6, 9, 2], m: 'red' });
        return bake(38, 18, li, p);
      }),
      balloon: lit((li) => {
        const p = [];
        for (let j = 0; j < 12; j++) p.push({ s: [0, -3 + j * 0.9, 0, 12 - j * 0.75], m: 'pink' });
        p.push({ s: [0, 13, 1, 2], m: 'red' });
        const c = bake(30, 36, li, p);
        const g = c.getContext('2d');
        g.fillStyle = '#fff4f0';
        g.fillRect(9, 7, 3, 2);
        g.fillRect(8, 9, 2, 4);
        return c;
      }),
      drone: [0, 1].map((f) => lit((li) => bake(46, 22, li, [
        { c: [-14, -2, 14, -2, 1.2], m: 'dark' }, { s: [0, 1, 0, 6], m: 'steel' }, { b: [-7, -3, 14, 4, 5], m: 'steel' }, { b: [-7, -1, 14, 1, 6], m: 'red' }, { s: [0, 4, 6, 2.4], m: 'gRed' },
        { c: [-14, -2, -14, -6, 1], m: 'dark' }, { c: [14, -2, 14, -6, 1], m: 'dark' }, { b: f ? [-21, -8, 14, 1, 2] : [-17, -8, 6, 1, 2], m: 'white' }, { b: f ? [7, -8, 14, 1, 2] : [11, -8, 6, 1, 2], m: 'white' },
        { c: [-6, 5, -8, 9, 0.8], m: 'dark' }, { c: [6, 5, 8, 9, 0.8], m: 'dark' },
      ]))),
      sling: lit((li) => bake(50, 26, li, [
        { c: [-13, -2, 13, -2, 1.2], m: 'dark' }, { b: [-11, -1, 23, 8, 3], m: 'white' }, { b: [-11, 2, 23, 2, 4], m: 'red' }, { s: [-7, 6, 4, 2.6], m: 'gIce' },
        { c: [-13, -2, -13, -6, 1], m: 'dark' }, { c: [6, -2, 6, -6, 1], m: 'dark' }, { c: [-7, 7, -9, 10, 0.8], m: 'dark' }, { c: [7, 7, 9, 10, 0.8], m: 'dark' },
      ])),
    };
    const coinArt = [0, 1, 2, 3].map((f) => lit((li) => {
      const rx = [6, 4.4, 1.4, 4.4][f];
      const l = LIGHTS[li].L;
      const T = tones('gold', li);
      return paint(16, 16, (x, y) => {
        const u = (x - 7.5) / rx;
        const v = (y - 7.5) / 6;
        const d = Math.hypot(u, v);
        const o = Math.hypot((x - 7.5) / (rx + 1.2), (y - 7.5) / 7.2);
        if (d > 1) return o <= 1 ? LIGHTS[li].ink : null;
        if (rx < 2) return T[3];
        const rim = d > 0.74;
        const s = Math.abs(u) + Math.abs(v) * 0.9 < 0.42;
        const n = (u * l[0] + v * l[1]) * (rim ? 1 : -0.7);
        return T[s ? 4 : rim ? (n > 0.2 ? 4 : n > -0.4 ? 2 : 1) : n > 0.2 ? 3 : 2];
      });
    }));
    const gemArt = lit((li) => {
      const T = tones('violet', li);
      return paint(18, 18, (x, y) => {
        const u = x - 8.5;
        const v = y - 8.5;
        const d = Math.abs(u) + Math.abs(v) * 0.9;
        if (d > 8.4) return null;
        if (d > 7.2) return LIGHTS[li].ink;
        if (v < -2) return T[u > 1.6 ? 4 : u > -1.6 ? 3 : 2];
        return T[u > 2.2 - v * 0.2 ? 3 : u > -2.2 + v * 0.2 ? 2 : u > -5 ? 1 : 0];
      });
    });
    const junkArt = Array.from({ length: 16 }, (_, f) => lit((li) => {
      const a = (f / 16) * Math.PI;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const p = [];
      const P = (u, v) => [u * c - v * s, u * s + v * c];
      for (const k of [-1, 1]) for (let i = 0; i < 12; i++) for (let j = -4; j <= 4; j++) {
        const [x, y] = P(k * (7 + i), j);
        p.push({ b: [x - 0.75, y - 0.75, 1.5, 1.5, i % 4 === 0 || j === 0 ? 1.1 : 1], m: i % 4 === 0 || j === 0 ? 'white' : 'navy', n: [0.5 * c, 0.5 * s - 0.3, 0.75] });
      }
      p.push({ s: [0, 0, 0, 6], m: 'steel' }, { c: [...P(0, -4), ...P(0, 4), 5, 1], m: 'gold' }, { c: [...P(0, -5), ...P(0, -11), 0.8, 2], m: 'white' }, { s: [...P(0, -11), 3, 1.8], m: 'gRed' });
      return bake(48, 48, li, p);
    }));
    const birdArt = [-7, -2, 4, -2].map((lift) => lit((li) => bake(36, 26, li, [
      { c: [-3, 2, 5, 1, 3.4], m: 'white' }, { s: [8, -0.5, 2, 2.6], m: 'white' }, { c: [10.5, 0, 13, 0.6, 1], m: 'gAmber' }, { b: [8.4, -1.4, 1, 1, 9], m: 'ink' },
      { c: [-5, 2, -9, 3, 1.5], m: 'white' }, { c: [0, 0, -4, lift * 0.75, 1.9, 5], m: 'white' }, { c: [-4, lift * 0.75, -9, lift, 1.4, 5], m: 'steel' },
      { c: [2, 0, 1, lift * 0.75 - 1, 1.6, -4], m: 'steel' }, { c: [1, lift * 0.75 - 1, -2, lift - 2, 1.1, -4], m: 'dark' },
    ])));
    /** Ring standing across the flight path, split so the dummy passes between its two halves. */
    const ringArt = new Map();
    function ring(ry, kind, li) {
      const key = ry + kind + li;
      if (!ringArt.has(key)) {
        const m = kind === 'hot' ? 'red' : kind === 'warp' ? 'blue' : kind === 'used' ? 'dark' : 'green';
        const half = (near) => {
          const p = [];
          const rx = ry * 0.36;
          for (let i = 0; i < 90; i++) {
            const a = (i / 90) * TAU;
            if (Math.cos(a) > 0 !== near) continue;
            const jag = kind === 'hot' && i % 9 === 0;
            p.push({ s: [Math.cos(a) * rx, Math.sin(a) * ry, Math.cos(a) * 9, 2.5], m: i % 15 < 3 && kind !== 'used' ? 'white' : m });
            if (jag) p.push({ c: [Math.cos(a) * rx, Math.sin(a) * ry, Math.cos(a) * (rx + 5), Math.sin(a) * (ry + 5), 1, Math.cos(a) * 9], m: 'orange' });
          }
          return bake(Math.ceil(rx * 2 + 18), ry * 2 + 18, li, p);
        };
        ringArt.set(key, [half(false), half(true)]);
      }
      return ringArt.get(key);
    }
    const stormArt = [0, 0.34].map((boost) => cloud(68, 44, [[14, 26, 0, 12], [26, 20, 4, 14], [40, 17, 6, 15], [54, 25, 2, 12], [34, 29, 9, 13], [20, 31, 5, 10], [48, 31, 6, 10]], 3, { boost, flat: 40 }));

    // ---------------------------------------------------------------- blasts, smoke and dust, baked as frames
    const FIRE = ['#fffbe0', '#fff09c', '#ffcc3c', '#ff9424', '#f2542c', '#b42c3c', '#6c2048'].map(rgb);
    function blastSheet(size, frames, seed, { heat = 1, smoke = ['#2a1638', '#4a2a54', '#7c4a6c', '#c07c78'], spread = 1 } = {}) {
      const r = seeded(seed);
      const R = size / 2;
      const S4 = smoke.map(rgb);
      const balls = Array.from({ length: 11 }, (_, i) => {
        const a = r() * TAU;
        const d = i ? 0.2 + r() * 0.62 : 0;
        return [Math.cos(a) * d * spread, Math.sin(a) * d * 0.86 - 0.05, i ? 0.24 + r() * 0.24 : 0.5];
      });
      return Array.from({ length: frames }, (_, f) => {
        const a = (f + 0.7) / frames;
        const e = 1 - (1 - a) ** 3;
        return paint(size, size, (x, y) => {
          const u = (x - R + 0.5) / R;
          const v = (y - R + 0.5) / R + a * 0.12;
          let best = -9;
          let nx = 0;
          let ny = 0;
          for (const [cx, cy, cr] of balls) {
            const dx = u - cx * e;
            const dy = v - cy * e;
            const rr = cr * (0.42 + 0.58 * e);
            const q = 1 - Math.hypot(dx, dy) / rr;
            if (q > best) (best = q), (nx = dx / rr), (ny = dy / rr);
          }
          const n = fbm(x / (size / 11), y / (size / 11) + a * 5, seed);
          const body = best + (n - 0.5) * 0.9 - a ** 2.4 * 0.95;
          if (body <= 0.05) return null;
          const h = (body * 1.3 + 0.78) * heat - a * 1.22 + (bayer(x, y) - 0.5) * 0.07;
          if (h > 0.02) return FIRE[clamp(Math.floor((1 - h) * 7.2), 0, 6)];
          const l = nx * 0.75 - ny * 0.35 + n * 0.5 + (bayer(x, y) - 0.5) * 0.2;
          return S4[l > 0.75 ? 3 : l > 0.35 ? 2 : l > 0 ? 1 : 0];
        });
      });
    }
    const TAN = { heat: -9, smoke: ['#7c4a68', '#b87a7c', '#e8b08c', '#ffe4b4'] };
    const SHEET = {
      big: blastSheet(150, 20, 3),
      mid: blastSheet(72, 14, 9),
      small: blastSheet(40, 11, 14),
      dust: blastSheet(56, 12, 22, { ...TAN, spread: 1.3 }),
      puff: blastSheet(26, 10, 27, TAN),
      steam: blastSheet(34, 12, 33, { heat: -9, smoke: ['#a08cb4', '#d8c0d0', '#fff0e4', '#ffffff'] }),
      smoke: blastSheet(34, 14, 38, { heat: -9 }),
    };

    // ================================================================ effects, driven by what changes in the game
    let fx = []; // { sheet, x, y, t, dur }
    let bits = []; // debris, shreds and sparks: { x, y, vx, vy, t, life, c, s, g, spin }
    let waves = [];
    let scorch = [];
    let lamps = []; // short flashes of light
    let impact = null; // { x, y, t, color }
    let impactAt = -9;
    let zap = 0;
    let streakLines = [];
    const used = new WeakMap();
    let prev = null;
    const play = (sheet, x, y, dur, o = {}) => fx.push({ sheet, x, y, t: -(o.delay || 0), dur, vx: o.vx || 0, vy: o.vy || 0 });
    const wave = (x, y, r, c, flat = 1) => waves.push({ x, y, r, c, flat, t: 0 });
    const lamp = (x, y, r, c, life = 0.35) => lamps.push({ x, y, r, c, t: 0, life });
    function spray(x, y, n, cols, speed, { up = 0.4, life = 0.9, g = 900, size = 2 } = {}) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const s = speed * rnd(0.3, 1);
        bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + up * speed, t: 0, life: life * rnd(0.6, 1.2), c: cols[i % cols.length], s: Math.random() < 0.4 ? size + 1 : size, g });
      }
    }
    function hit(x, y, color = '#ff5a34') {
      if (reducedMotion || !options.impact || clock - impactAt < 0.5) return;
      impactAt = clock;
      impact = { x, y, t: 0, color };
    }
    function boom(x, y, size, strong) {
      play(SHEET[size], x, y, size === 'big' ? 0.95 : size === 'mid' ? 0.7 : 0.5);
      lamp(x, y, size === 'big' ? 230 : size === 'mid' ? 140 : 80, '#ff9a48', size === 'big' ? 0.6 : 0.4);
      wave(x, y, size === 'big' ? 190 : size === 'mid' ? 120 : 70, '#fff0b0');
      spray(x, y, size === 'big' ? 34 : 16, ['#fff09c', '#ff9424', '#f2542c', '#3c2040'], size === 'big' ? 620 : 420, { up: 0.5, life: 1 });
      if (size === 'big') for (let i = 0; i < 4; i++) play(SHEET.smoke, x + rnd(-60, 60), y + rnd(0, 70), rnd(0.9, 1.4), { delay: 0.15 + i * 0.06, vy: rnd(40, 110), vx: rnd(-40, 40) });
      if (strong) hit(x, y);
    }
    function onUsed(o) {
      const d = S.dummy;
      const li = bandOf(o.y);
      const hot = S.hot && (o.kind === 'rocket' || o.kind === 'warp') && S.hot(o);
      switch (o.kind) {
        case 'mine': boom(o.x, 44, 'big', true); play(SHEET.dust, o.x - 130, 20, 0.7, { vx: -160 }); play(SHEET.dust, o.x + 130, 20, 0.7, { vx: 160 }); scorch.push(o.x); if (scorch.length > 30) scorch.shift(); break;
        case 'trampoline': wave(o.x, 20, 90, '#a8f4ff', 0.3); play(SHEET.puff, o.x - 40, 8, 0.4); play(SHEET.puff, o.x + 40, 8, 0.4); spray(o.x, 20, 8, ['#a8f4ff', '#fff'], 220, { up: 1 }); break;
        case 'boostpad': lamp(o.x, 10, 130, '#5cff9c', 0.5); spray(o.x, 8, 20, ['#7dffa8', '#eaffea'], 380, { up: 0.6, g: 200, life: 0.5 }); break;
        case 'geyser': for (let i = 0; i < 9; i++) play(SHEET.steam, o.x + rnd(-24, 24), 20 + i * 24, 0.8, { delay: i * 0.03, vy: 260 }); wave(o.x, 10, 120, '#e8fbff', 0.3); break;
        case 'ramp': spray(o.x + 40, 34, 26, ['#fff09c', '#ffb63a'], 420, { up: 0.5 }); play(SHEET.dust, o.x - 40, 14, 0.6); break;
        case 'mud': spray(o.x, 8, 26, ['#7c4a2c', '#b07844', '#4c2c28'], 340, { up: 1, size: 3 }); break;
        case 'spikes': hit(d.x, 20, '#e0302c'); spray(d.x, 24, 18, ['#ffc824', '#f6eee2', '#e8402e'], 340, { up: 0.8 }); break;
        case 'coin': spray(o.x, o.y, 5, ['#fff6c0', '#ffc42c'], 150, { up: 0.3, g: 200, life: 0.4, size: 1 }); lamp(o.x, o.y, 36, '#ffd860', 0.2); break;
        case 'gem': spray(o.x, o.y, 9, ['#ecd8ff', '#a060ff'], 220, { up: 0.3, g: 200, life: 0.5, size: 1 }); lamp(o.x, o.y, 60, '#b080ff', 0.3); break;
        case 'balloon': spray(o.x, o.y, 18, ['#ff5c9a', '#ff9ac0', '#c02c64'], 380, { up: 0.2, size: 3 }); wave(o.x, o.y, 80, '#ffd0e0'); break;
        case 'gust': for (let i = 0; i < 4; i++) play(SHEET.steam, o.x + rnd(-40, 40), o.y + rnd(-40, 40), 0.5, { vx: 260 }); break;
        case 'rocket': case 'warp':
          if (hot) boom(o.x, o.y, o.kind === 'warp' ? 'big' : 'mid', true);
          else { const c = o.kind === 'warp' ? '#8cecff' : '#7dffa8'; wave(o.x, o.y, 150, c); wave(o.x, o.y, 90, '#ffffff'); lamp(o.x, o.y, 170, c, 0.4); spray(o.x, o.y, 26, [c, '#ffffff'], 520, { up: 0, g: 0, life: 0.5 }); }
          break;
        case 'bird': spray(o.x, o.y, 18, ['#ffffff', '#d8d4e4', '#a4aec4'], 260, { up: 0.4, g: 180, life: 1.3, size: 2 }); break;
        case 'storm': zap = 0.3; lamp(d.x, d.y, 240, '#c8d8ff', 0.3); break;
        case 'drone': case 'junk': boom(o.x, o.y, 'mid', o.kind === 'junk'); spray(o.x, o.y, 14, ['#a4aec4', '#4a4662', '#e8402e'], 420, { size: 3 }); break;
      }
      return li;
    }

    function watch(dt) {
      const d = S.dummy;
      for (const o of S.objects) {
        const was = used.get(o);
        if (o.used && !was) { if (was !== undefined) onUsed(o); used.set(o, 1); } else if (!o.used && was !== 0) used.set(o, 0);
      }
      if (prev && d === prev.d) {
        if (S.state === 'flying') {
          if (prev.state === 'power') muzzle(d.x, d.y, S.aimAngle);
          if (prev.captured && !S.captured) muzzle(d.x, d.y, 0.85);
          // A bounce: falling a moment ago, rising now, at the ground.
          if (prev.vy < -140 && d.vy > 0 && d.y < 40) { play(SHEET.dust, d.x, 14, 0.55); spray(d.x, 4, 8, ['#e8b08c', '#b87a7c'], 220, { up: 0.8 }); }
          if (d.rolling && d.vx > 60 && Math.random() < dt * 24) play(SHEET.puff, d.x - 14, 8, 0.45, { vx: -20, vy: 30 });
          if (S.fuel < prev.fuel) { jet = 0.08; if (Math.random() < dt * 50) play(SHEET.puff, d.x - 14, d.y - 4, 0.4, { vy: -160, vx: d.vx * 0.3 }); }
          for (const p of S.pellets) if (p.done && p.hit && !used.has(p)) {
            used.set(p, 1);
            play(SHEET.small, d.x, d.y + 14, 0.4);
            lamp(d.x, d.y, 110, '#ff9a48', 0.3);
            if (p.bullseye) { wave(d.x, d.y + 14, 110, '#fff09c'); wave(d.x, d.y + 14, 70, '#ff9424'); spray(d.x, d.y + 14, 22, ['#fff09c', '#ffcc3c'], 480, { up: 0, g: 100 }); }
          }
        }
      } else { fx = []; bits = []; waves = []; scorch = []; lamps = []; impact = null; tips = null; }
      prev = { d, state: S.state, captured: S.captured, vx: d ? d.vx : 0, vy: d ? d.vy : 0, fuel: S.fuel };
    }
    let jet = 0;
    function muzzle(x, y, a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      play(SHEET.mid, x + c * 10, y + s * 10, 0.6);
      for (let i = 0; i < 5; i++) play(SHEET.smoke, x + c * i * 16, y + s * i * 16, 0.8, { delay: i * 0.03, vx: c * 120 + rnd(-30, 30), vy: s * 120 + rnd(-10, 40) });
      play(SHEET.dust, x - 50, 14, 0.7);
      play(SHEET.dust, x + 20, 14, 0.7);
      lamp(x, y, 220, '#ffb060', 0.45);
      wave(x, y, 130, '#fff0b0');
      hit(x, y, '#ff8a2c');
      spray(x, y, 26, ['#fff09c', '#ff9424'], 600, { up: 0.2 });
    }

    function step(dt) {
      for (const f of fx) { f.t += dt; if (f.t > 0) { f.x += f.vx * dt; f.y += f.vy * dt; } }
      fx = fx.filter((f) => f.t < f.dur);
      for (const p of bits) {
        p.t += dt;
        p.vy -= p.g * dt;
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
      zap = Math.max(0, zap - dt);
      jet = Math.max(0, jet - dt);
    }

    // ================================================================ backdrop
    function tile(img, speed, y) {
      const ox = -mod(Math.round(ccx * speed), img.width);
      for (let x = ox; x < BW; x += img.width) b.drawImage(img, x, y);
    }
    function drawWorld() {
      const alt = S.camY;
      const hy = GY - HORIZON + Math.round(ccy * 0.16); // horizon row
      const gr = by(0);
      const top = clamp(SKY_H - hy - 1, 0, SKY_H - BH);
      b.drawImage(sky, 0, top, BW, BH, 0, 0, BW, BH);

      const night = smooth((alt - 1100) / 900) * (1 - smooth((alt - 3000) / 900));
      if (alt > 700) twinkle(top, smooth((alt - 700) / 900));
      if (night > 0) { b.fillStyle = `rgba(8,14,46,${(night * 0.5).toFixed(3)})`; b.fillRect(0, 0, BW, BH); drawAurora(night); }
      const orbit = smooth((alt - 2700) / 1300);
      if (orbit > 0) {
        put(moon, 96 - ccx * 0.004, 74 + ccy * 0.006);
        const py = Math.round(BH + 6 - orbit * 84);
        b.drawImage(planet, 0, py);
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
        put(sun, SUN_X, sunY);
        tile(bars, 0.02, hy - 158);
      }
      if (hy < BH + 60) {
        tile(mesaFar, 0.035, hy - 42);
        tile(mesaNear, 0.075, hy - 63);
      }
      if (hy < BH) {
        // The floor, one row at a time: each row further down is nearer and slides past faster.
        const rows = gr - hy;
        for (let y = Math.max(0, hy); y < Math.min(BH, gr); y++) {
          const t = (y - hy + 0.5) / rows;
          const ox = -mod(Math.round(ccx * Math.max(0.05, t)), 960);
          const src = clamp(Math.floor(t * FLOOR_N), 0, FLOOR_N - 1);
          b.drawImage(floor, 0, src, 960, 1, ox, y, 960, 1);
          if (ox + 960 < BW) b.drawImage(floor, 0, src, 960, 1, ox + 960, y, 960, 1);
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
        if (ry - range.base < BH) {
          tile(range.img, RANGE_T, ry - range.base);
          const ox = -mod(Math.round(ccx * RANGE_T), RANGE_W);
          for (const o of [ox, ox + RANGE_W]) {
            if (Math.sin(clock * 5) > 0) { rect(o + 63, ry - 64, 3, 2, '#ff5a4a'); pool(o + 64, ry - 63, 12, '#ff4a3a', 0.9); }
            for (const x of [20, 150, 300, 500, 720, 960, 1100, 1240]) if (o + x > -20 && o + x < BW + 20) pool(o + x, ry - 22, 14, '#ffe0a0', 0.5);
            // Windsock on the grandstand.
            for (let i = 0; i < 12; i++) rect(o + 598 + i, ry - 50 + Math.round(Math.sin(clock * 6 - i * 0.6) * i * 0.14), 1, 5 - (i >> 2), (i >> 1) % 2 ? '#fff0dc' : '#ff6a3c');
          }
        }
      }

      // Clouds, far to near, then the cloud sea.
      for (const c of field) {
        const art = cloudArt[c.alt > 900 ? 1 : 0][c.size];
        const y = GY - Math.round((c.alt / 2) * c.depth) + Math.round(ccy * c.depth) - 40;
        if (y < -art.height || y > BH) continue;
        const x = mod(Math.round(c.x - ccx * c.depth * 0.7 - clock * 2 * c.depth), 1500) - 120;
        if (x < BW) b.drawImage(art, x, y);
      }
      if (seaOn) for (const i of [0, 1]) {
        const y = Math.round(seaY + i * 26);
        if (y > BH || y < -120) continue;
        const end = y + sea[i].height - 40;
        const fill = smooth((alt - 420) / 200); // solid below you once you are above it
        if (end < BH && fill > 0) { b.globalAlpha = fill; b.fillStyle = i ? '#9a5aa4' : '#6a4a9c'; b.fillRect(0, end, BW, BH - end); b.globalAlpha = 1; }
        tile(sea[i], 0.2 + i * 0.22, y);
      }
      if (alt > 900) for (const j of jets) {
        const y = GY - Math.round((j.alt / 2) * j.depth) + Math.round(ccy * j.depth);
        if (y > -14 && y < BH) b.drawImage(streaks[j.art], mod(Math.round(j.x - ccx * j.depth * 1.3 - clock * 26), 900) - 210, y);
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
      tile(ground, 1, gr);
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
        if (bx(x) < BW - 190 || S.state === 'aim' || S.state === 'power') text(`${(x - 60) / 8}`, bx(x) + 6, gr + 18, '#ffd8a4', { ink: '#2c1834' });
      }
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
      if (!options.foreground) return;
      const y = BH - front.height + 8 + Math.round(ccy * 1.6);
      if (y < BH) tile(front, 1.7, y);
    }

    // ================================================================ objects
    const label = (str, x, y, c) => text(str, x, y, c, { align: 'center' });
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
    function drawObjects(front2) {
      const gr = by(0);
      for (const o of S.objects) {
        const x = bx(o.x);
        if (x < -70 || x > BW + 70) continue;
        const y = by(o.y);
        const isRing = o.kind === 'rocket' || o.kind === 'warp';
        if (front2) { if (isRing && y > -60 && y < BH + 60) drawRing(o, x, y, 1); continue; }
        if (o.y > 0) { if (y > -60 && y < BH + 60) (isRing ? drawRing(o, x, y, 0) : drawAir(o, x, y)); } else if (gr < BH + 40) drawPad(o, x, gr);
      }
    }
    function drawPad(o, x, gr) {
      if (o.rare && !o.used) beacon(o, gr);
      switch (o.kind) {
        case 'trampoline': {
          shadow(x, gr, 18, 4);
          stand(GSPR.trampoline(0), x, gr + 2);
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
        case 'mine': {
          if (o.used) break;
          shadow(x, gr, 7, 3);
          stand(GSPR.mine(0), x, gr + 2);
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
          stand(GSPR.spikes(0), x, gr + 1);
          const k = Math.floor(clock * 1.6 + o.x) % 5;
          const gl = (clock * 1.6 + o.x) % 1;
          if (gl < 0.25) { const gx = x - 11 + k * 6; rect(gx - 1, gr - 13, 3, 1, '#fff'); rect(gx, gr - 14, 1, 3, '#fff'); }
          break;
        }
        case 'geyser': {
          stand(GSPR.vent(0), x, gr + 2);
          if (o.used) break;
          for (let i = 0; i < 12; i++) {
            const k = (clock * 1.3 + i / 12) % 1;
            put(SHEET.steam[Math.min(11, 1 + Math.floor(k * 11))], x + Math.sin(i * 2.4 + clock * 2) * 5 * k, gr - 6 - k * 62);
          }
          label('GEYSER', x, gr - 88, '#d8fbff');
          break;
        }
        case 'ramp': {
          shadow(x + 4, gr, 28, 6);
          stand(GSPR.ramp(0), x, gr + 2);
          if (o.used) break;
          for (let i = 0; i < 6; i++) { const on = mod(Math.floor(clock * 10) - i, 6) === 0; const lx = x - 24 + i * 10; const ly = gr - 2 - Math.round(((lx - x + 31) / 61) * 18); if (on) { rect(lx, ly - 1, 2, 1, '#fffbe0'); pool(lx, ly, 12, '#ffd860', 1); } }
          label('STUNT RAMP', x, gr - 36, '#ffe08a');
          break;
        }
        case 'relay': {
          shadow(x, gr, 18, 10);
          const hold = S.captured && S.captured.o === o;
          drawBarrel(x + (hold ? ((clock * 30) | 0) % 2 : 0), gr - 15, 0.85, 0, o.used && !hold ? 'steel' : 'pink');
          stand(GSPR.base(0), x, gr + 2);
          if (hold) pool(x + 12, gr - 28, 40, '#ff9a48', 1);
          if (!o.used) label('RELAY CANNON', x, gr - 48, '#ffc0d4');
          break;
        }
      }
    }
    const barrels = new Map();
    /** Cannon barrel at any angle, baked in five-degree steps. */
    function drawBarrel(x, y, angle, recoil, m) {
      const a = Math.round(angle * 36) / 36;
      const key = a + m;
      if (!barrels.has(key)) {
        if (barrels.size > 140) barrels.clear();
        const c = Math.cos(a);
        const s = -Math.sin(a);
        const R = (t0, t1, r, z, mm) => ({ c: [c * t0, s * t0, c * t1, s * t1, r, z], m: mm });
        const plate = (t, r, z, mm) => { const p = []; for (let k = -r; k <= r; k += 0.5) p.push({ s: [c * t - s * k, s * t + c * k, z - Math.abs(k) * 0.3, 1.1], m: mm }); return p; };
        barrels.set(key, bake(78, 78, 0, [R(-6, 22, 6.4, 0, m), R(-8, -4, 7.4, 0, 'dark'), ...plate(6, 6.4, 6.4, 'yellow'), ...plate(14, 6.4, 6.4, 'yellow'), ...plate(27, 7.2, 5, 'red'), ...plate(28.5, 7.2, 5, 'red'), R(23, 25, 6.6, 0, 'dark')]));
      }
      put(barrels.get(key), x - Math.cos(angle) * recoil, y + Math.sin(angle) * recoil);
    }

    function drawAir(o, x, y) {
      const li = bandOf(o.y);
      if (o.used) return;
      switch (o.kind) {
        case 'coin': put(coinArt[Math.floor(clock * 9 + o.x / 34) % 4](li), x, y); if ((clock * 1.2 + o.x * 0.013) % 1 < 0.08) { rect(x + 3, y - 5, 1, 3, '#fff'); rect(x + 2, y - 4, 3, 1, '#fff'); } break;
        case 'gem': pool(x, y, 18, '#a060ff', 0.55); put(gemArt(li), x, y + Math.round(Math.sin(clock * 3 + o.x) * 1.5)); if ((clock + o.x * 0.01) % 1 < 0.15) { rect(x + 2, y - 7, 1, 5, '#fff'); rect(x, y - 5, 5, 1, '#fff'); } break;
        case 'balloon': {
          const sway = Math.sin(clock * 2 + o.x) * 2;
          for (let i = 0; i < 16; i++) rect(x + Math.round(sway * (i / 16) + Math.sin(i * 0.5 + clock * 3) * 0.8), y + 13 + i, 1, 1, '#ffe8dc');
          put(GSPR.balloon(li), x, y);
          break;
        }
        case 'gust': {
          // Ribbons of wind blowing the way it will push you, wrapped by two turns of a tunnel.
          for (const [k, front2] of [[-1, 0], [1, 1]]) for (let i = 0; i < 40; i++) {
            const a = clock * 5 * k + (i / 40) * TAU;
            if (i % 10 > 6) continue;
            rect(Math.round(x + k * 8 + Math.cos(a) * 6), Math.round(y + Math.sin(a) * 18), 1, 2, front2 ? '#ffe4dc' : '#c890b4');
          }
          for (let i = 0; i < 5; i++) {
            const run = (clock * 1.5 + i * 0.37) % 1;
            const head = x - 26 + run * 62;
            const n = 20 + (i % 3) * 5;
            for (let q = 0; q < n; q++) {
              const px = Math.round(head - q);
              if (px < x - 26 || px > x + 26) continue;
              const py = Math.round(y - 13 + i * 6.5 + Math.sin(px * 0.2 + i * 2) * 1.6);
              const f = q / n;
              rect(px, py + 1, 1, 1, '#5c2c74');
              rect(px, py, 1, f < 0.3 ? 2 : 1, f < 0.35 ? '#ffffff' : f < 0.7 ? '#ffd8d4' : '#e09cb0');
            }
            const hx = Math.round(head);
            if (hx < x + 26 && hx > x - 22) { const hy = Math.round(y - 13 + i * 6.5 + Math.sin(hx * 0.2 + i * 2) * 1.6); rect(hx - 2, hy - 2, 1, 5, '#ffffff'); rect(hx - 1, hy - 1, 1, 4, '#ffffff'); rect(hx, hy, 2, 2, '#ffffff'); }
          }
          break;
        }
        case 'bird': for (const [dx, dy, ph] of [[-8, 7, 2], [8, 3, 1], [-3, -7, 0]]) put(birdArt[Math.floor(clock * 9 + o.phase * 4 + ph) % 4](li), x + dx, y + dy + Math.round(Math.sin(clock * 9 + ph * 2) * 1.2)); break;
        case 'storm': {
          const on = (clock * 1.3 + o.phase * 7) % 1 < 0.22;
          for (let i = 0; i < 12; i++) { const k = (clock * 2.4 + i * 0.37) % 1; rect(x - 24 + ((i * 17) % 48) - Math.round(k * 5), y + 14 + Math.round(k * 24), 1, 3, 'rgba(160,190,240,0.55)'); }
          if (on) {
            const r = seeded(Math.floor(clock * 14) + Math.floor(o.x));
            let lx = x + 2;
            for (let i = 0; i < 9; i++) { const nx = lx + Math.round((r() - 0.5) * 11); const y0 = y + 14 + i * 4; for (let j = 0; j < 4; j++) { const q = Math.round(lerp(lx, nx, j / 4)); rect(q - 1, y0 + j, 4, 1, '#8c9cff'); rect(q, y0 + j, 2, 1, '#ffffff'); } lx = nx; }
            pool(x, y + 20, 60, '#9cb0ff', 0.8);
          }
          put(stormArt[on ? 1 : 0], x, y - 2);
          break;
        }
        case 'drone': {
          // Its searchlight shows where it is looking for trouble.
          b.globalCompositeOperation = 'lighter';
          const lean = Math.sin(clock * 1.4 + o.x) * 0.5;
          for (let i = 0; i < 30; i++) rect(Math.round(x + i * lean - i * 0.3), y + 6 + i, Math.round(i * 0.6) + 1, 1, `rgba(255,90,70,${(0.34 * (1 - i / 30)).toFixed(3)})`);
          b.globalCompositeOperation = 'source-over';
          put(GSPR.drone[Math.floor(clock * 24) % 2](li), x, y);
          pool(x, y + 4, 14, '#ff4030', 0.8);
          break;
        }
        case 'junk': put(junkArt[mod(Math.floor(clock * 5 + o.phase * 16), 16)](li), x, y); break;
      }
    }
    function drawRing(o, x, y, near) {
      const li = bandOf(o.y);
      const warp = o.kind === 'warp';
      const hot = !o.used && S.hot(o);
      const ry = warp ? 25 : 22;
      const art = ring(ry, o.used ? 'used' : hot ? 'hot' : warp ? 'warp' : 'ok', li);
      const c = hot ? '#ff5040' : warp ? '#5cd8ff' : '#4cff94';
      if (near) {
        put(art[1], x, y);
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
      put(art[0], x, y);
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
        if (ty > groundGap - 2) ty = groundGap - 2;
        p[0] = ax + dx;
        p[1] = ty;
        const h = Math.sqrt(Math.max(0, (l.len / 2) ** 2 - (m / 2) ** 2));
        return { ax, ay, ex: ax + dx / 2 + (-dy / m) * h * l.bend, ey: Math.min(groundGap - 2, ay + (ty - ay) / 2 + (dx / m) * h * l.bend), tx: p[0], ty, arm: l.arm };
      });
    }
    /** Shade the dummy pixel by pixel in screen space, so the sun stays put however it tumbles. */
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
      const light = unit(...LIGHTS[li].L.map((v, i) => lerp(v, LIGHTS[li2].L[i], k)));
      const T = {};
      for (const m of ['suit', 'limb', 'glove', 'joint', 'white', 'ink', 'steel', 'red']) { const a = tones(m, li); const e = tones(m, li2); T[m] = a.map((v, i) => mix(v, e[i], k)); }
      const ink = mix(LIGHTS[li].ink, LIGHTS[li2].ink, k);
      const parts = [];
      const rod = (ax, ay, bbx, bby, r0, r1, z, m, tag) => parts.push({ ax, ay, ex: bbx - ax, ey: bby - ay, q: (bbx - ax) ** 2 + (bby - ay) ** 2 || 1, r0, r1, z, m, tag });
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
      const px = dollImg.data;
      px.fill(0);
      const O = D / 2;
      const [lx, ly, lz] = light;
      const fast = Math.hypot(d.vx, d.vy) > 900;
      for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
        const u = x - O + 0.5;
        const v = y - O + 0.5;
        let bestZ = -99;
        let hitP = null;
        let nx = 0;
        let ny = 0;
        let nz = 1;
        let edge = false;
        for (const p of parts) {
          const t = clamp(((u - p.ax) * p.ex + (v - p.ay) * p.ey) / p.q, 0, 1);
          const dx = u - p.ax - p.ex * t;
          const dy = v - p.ay - p.ey * t;
          const r = mode === 'xray' ? (p.r0 + (p.r1 - p.r0) * t) * 1.05 : p.r0 + (p.r1 - p.r0) * t;
          const dd = dx * dx + dy * dy;
          if (dd > (r + 1.05) ** 2) continue;
          if (dd > r * r) { edge = true; if (hitP && p.z > bestZ + 3 && p.z > 5) (hitP = null), (bestZ = p.z); continue; }
          const zz = Math.sqrt(r * r - dd);
          if (p.z + zz <= bestZ) continue;
          bestZ = p.z + zz;
          hitP = p;
          nx = dx / r;
          ny = dy / r;
          nz = zz / r;
        }
        let col = null;
        if (hitP) {
          const l = nx * lx + ny * ly + nz * lz + 0.1 + nz * 0.08;
          const ti = toneIndex(l, bayer(x, y));
          let m = hitP.m;
          if (hitP.tag === 'chest') {
            const [cu, cv] = [u * c - v * s, u * s + v * c];
            const rr = Math.hypot(cu, cv);
            if (rr < 4.2) m = rr > 3.4 ? 'ink' : cu < 0 === cv < 0 ? 'ink' : 'white';
          } else if (hitP.tag === 'head') {
            const hu = (u - h0) * c - (v - h1) * s;
            const hv = (u - h0) * s + (v - h1) * c;
            const eye = (ex) => Math.hypot(hu - ex, hv + 1) < (fast ? 1.9 : 1.5);
            const pupil = (ex) => Math.hypot(hu - ex - 0.5, hv + 0.8) < 0.8;
            if (pupil(0.4) || pupil(4)) m = 'ink';
            else if (eye(0.4) || eye(4)) m = 'white';
            else if (fast ? Math.hypot((hu - 2.2) / 1.5, (hv - 3) / 1.4) < 1 : Math.abs(hv - 3) < 0.6 && hu > 0.6 && hu < 4.2) m = 'ink';
            else if (Math.abs(hu + 3.4) < 0.8) m = 'red';
          }
          col = T[m][m === 'ink' ? 1 : ti];
          if (mode === 'xray') col = Math.hypot(nx, ny) < 0.42 || (hitP.tag === 'head' && Math.hypot(nx, ny) < 0.72) ? [255, 255, 255] : [26, 20, 60];
        } else if (edge) col = mode === 'xray' ? [168, 190, 255] : ink;
        if (!col) continue;
        const i = (y * D + x) * 4;
        if (mode === 'flat') col = [255, 244, 208];
        px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = 255;
      }
      dollG.putImageData(dollImg, 0, 0);
    }
    function drawDummy() {
      const d = S.dummy;
      if (!d || S.state === 'menu' || S.state === 'aim' || S.state === 'power' || S.captured) { trail.length = 0; return; }
      const x = bx(d.x);
      const y = Math.round(S.chest.y / 2);
      const gr = by(0);
      const speed = Math.hypot(d.vx, d.vy);
      renderDummy(zap > 0 && Math.floor(clock * 24) % 3 ? 'xray' : 'normal');
      if (gr < BH && gr - y < 90) { const h = gr - y; const w = Math.max(3, 12 - h * 0.1); b.fillStyle = `rgba(58,24,72,${(0.6 * (1 - h / 90)).toFixed(2)})`; b.fillRect(Math.round(x - w - h * 0.4), gr, Math.round(w * 2), 2); }
      // After-images: the faster it goes, the longer the smear.
      trail.push([d.x, S.chest.y / 2 + ccy * -1]);
      if (trail.length > 14) trail.shift();
      if (speed > 700) {
        const n = speed > 2400 ? 4 : speed > 1400 ? 3 : 2;
        const cols = ['#ffb63a', '#ff6a34', '#c8344c', '#6c2c74'];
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
      if (speed > 2200) {
        // Vapour cone.
        const a = Math.atan2(-d.vy, d.vx);
        for (let k = 0; k < 2; k++) for (let i = -16; i <= 16; i++) {
          const back = 4 + Math.abs(i) * 0.75 + k * 7 + Math.sin(clock * 40 + i) * 0.8;
          const px = x + Math.cos(a) * (14 - back) - Math.sin(a) * i * (1.1 + k * 0.2);
          const py = y + Math.sin(a) * (14 - back) + Math.cos(a) * i * (1.1 + k * 0.2);
          rect(Math.round(px), Math.round(py), 1, 1, k ? 'rgba(220,240,255,0.5)' : '#f0faff');
        }
      }
      if (jet > 0) {
        const c = Math.cos(d.angle);
        const s = Math.sin(d.angle);
        for (let i = 0; i < 12; i++) { const u = -7 + rnd(-1, 1) * (1 + i * 0.18); const v = 8 + i * 1.3; rect(Math.round(x + u * c + v * s), Math.round(y - u * s + v * c), i < 7 ? 3 : 2, i < 7 ? 3 : 2, i < 3 ? '#fffbe0' : i < 6 ? '#ffcc3c' : i < 9 ? '#ff7a28' : '#c8344c'); }
        pool(x - 6, y + 10, 34, '#ff9a48', 0.9);
      }
      put(dollC, x, y);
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
    let firedAt = -9;
    function drawCannon() {
      const x = bx(60);
      if (x < -60) return;
      const gr = by(0);
      if (prev && prev.state === 'power' && S.state === 'flying') firedAt = clock;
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
      drawBarrel(x, gr - 17, S.aimAngle, rec, 'steel');
      stand(GSPR.base(0), x, gr + 2);
      if (since < 1.4) for (let i = 0; i < 2; i++) { const k = (since + i * 0.4) % 1; put(SHEET.puff[Math.min(9, 2 + Math.floor(k * 7))], x + Math.cos(S.aimAngle) * 30 + Math.sin(k * 5) * 2, gr - 17 - Math.sin(S.aimAngle) * 30 - k * 24); }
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
        text(S.state === 'aim' ? 'CLICK TO SET THE ANGLE' : 'CLICK TO FIRE!', gx, gy + 12, '#fff4dc');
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
      put(GSPR.sling(li), x, y);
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
      for (const l of lamps) pool(bx(l.x), by(l.y), (l.r / 2) * (1 - (l.t / l.life) * 0.3), l.c, 1 - l.t / l.life);
      for (const f of fx) {
        if (f.t < 0) continue;
        const x = bx(f.x);
        const y = by(f.y);
        if (x > -70 && x < BW + 70 && y > -70 && y < BH + 70) put(f.sheet[Math.min(f.sheet.length - 1, Math.floor((f.t / f.dur) * f.sheet.length))], x, y);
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

    const WORD = { '#ff6b35': ['#fffbe0', '#ffd23c', '#ff7a28', '#e0302c'], '#ffe066': ['#ffffff', '#fff09c', '#ffc42c', '#ff8a24'], '#46d369': ['#ffffff', '#c8ffd8', '#5cf08c', '#24a85c'], '#4cc9f0': ['#ffffff', '#c8f8ff', '#5cd0ff', '#2c80e0'], '#ff6b6b': ['#fff0e0', '#ffa08c', '#ff4c44', '#b0203c'] };
    function drawWords() {
      for (const f of S.floaters) {
        const x = bx(f.x);
        const y = by(f.y) - 14 - Math.round(24 * (1 - (1 - f.t) ** 3));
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
      if (S.dummy && !S.captured) { renderDummy(flip ? 'normal' : 'flat'); put(dollC, bx(S.dummy.x), S.chest.y / 2); }
    }

    // ================================================================ HUD
    function drawHud() {
      if (!options.hud || (S.state !== 'flying' && S.state !== 'done')) return;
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
      text(`${Math.max(0, Math.round(d.y / 8))}M`, x - 11, my - 3, '#fffbe0', { align: 'right' });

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
        if (f > 2 && jet > 0) rect(hx + f - 2, hy - 5, 2, 8, '#fffbe0');
        text('JET', hx + 3, hy - 4, '#fff4dc', { ink: '#6a2c34' });
        hx += w + 8;
      }
      for (let i = 0; i < S.shieldsMax; i++) {
        const on = i < S.shields;
        for (let j = 0; j < 9; j++) { const w = j < 5 ? 7 : 7 - (j - 4) * 1.6; rect(Math.round(hx + 4 - w / 2) - 1, hy - 6 + j, Math.round(w) + 2, 2, '#24102e'); }
        for (let j = 0; j < 8; j++) { const w = j < 5 ? 7 : 7 - (j - 4) * 1.8; rect(Math.round(hx + 4 - w / 2), hy - 5 + j, Math.max(1, Math.round(w)), 1, on ? (j < 2 ? '#e0fbff' : '#5cd0ff') : '#4c3c64'); }
        hx += 11;
      }
      if (S.tip && S.state === 'flying') text('WASD STEER    SHIFT JETPACK    CLICK THE DUMMY TO SLING A BOOST', BW / 2, 26, '#fff4dc', { align: 'center' });
      // The next rare booster, once it is close.
      if (d.y < 1000) {
        let next = null;
        for (const o of S.objects) if (o.rare && !o.used && bx(o.x) > BW - 20 && (!next || o.x < next.x)) next = o;
        const m = next ? Math.round((next.x - d.x) / 8) : 999;
        if (m <= 220) { const [n, c] = RARE[next.kind]; const y = clamp(by(0) - 24, 206, 214); const k = Math.floor(clock * 6) % 3; text(`${n} ${m}M`, BW - 34, y, c, { align: 'right' }); for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const cc = j === k ? '#ffffff' : c; rect(BW - 30 + j * 6 + i, y + i, 1, 1, cc); rect(BW - 30 + j * 6 + i, y + 6 - i, 1, 1, cc); } }
      }
    }

    // ================================================================ frame
    let last = 0;
    function frame(now) {
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      S = getScene();
      if (!S || !S.dummy) return false;
      clock += dt;
      ccx = Math.round(S.camX / 2);
      ccy = Math.round(S.camY / 2);
      drawCannonState();
      watch(dt);
      step(dt);
      if (impact) drawImpact();
      else {
        drawWorld();
        drawGround();
        drawObjects(false);
        if (firing) firedAt = clock;
        drawCannon();
        drawSpeed(dt);
        drawEffects();
        drawWords();
        drawDummy();
        drawObjects(true);
        drawFront();
        drawSling();
        drawHud();
      }
      return true;
    }
    let firing = false;
    function drawCannonState() { firing = !!(prev && prev.state === 'power' && S.state === 'flying'); }

    /** Copy the finished buffer onto a canvas context at (x, y, w, h), without uneven pixels. */
    function blit(g, x, y, w, h) {
      const amp = reducedMotion || !S ? 0 : S.shake * 9;
      const ox = Math.round((Math.random() - 0.5) * amp);
      const oy = Math.round((Math.random() - 0.5) * amp);
      bigG.drawImage(buf, 0, 0, BW * 3, BH * 3);
      if (ox || oy) bigG.drawImage(buf, ox * 3, oy * 3, BW * 3, BH * 3);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'medium';
      g.drawImage(big, x, y, w, h);
    }
    return { buffer: buf, options, frame, blit };
  }

  return { create, textImage, BW, BH };
})();
