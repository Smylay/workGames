// The drawing toolkit behind Launch Lab's look: seeded noise, dithering, one light per altitude
// band, materials in five tones, and a 5 × 7 pixel font. art.js draws with it while you play, and
// dev/art/launch-lab-paint.js uses the same rules to paint the picture atlas (atlas.js), so
// sprites and live drawing always match. No page code beyond offscreen canvases.
(function (WG) {
  'use strict';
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
  for (const [k, v] of Object.entries({ gRed: '#ff4a3a', gAmber: '#ffb63a', gGreen: '#7dffa8', gIce: '#a8f4ff', gWhite: '#fffbe8', gPink: '#ff7cc0' })) GLOW[k] = rgb(v);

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

  // ================================================================ text (generic 5 × 7 dot-matrix)
  const FONT = {
    '!': '5f', $: '242a7f2a12', '%': '2313086462', "'": '0503', '(': '1c2241', ')': '41221c', '+': '08083e0808', ',': '4030', '-': '080808', '.': '40', '/': '2010080402',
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

  WG.launchLabPixels = {
    clamp, lerp, smooth, mod, TAU, seeded, canvasOf, rgb, hex, mix, mul, unit, bayer, noise, fbm, paint,
    LIGHTS, BAND_Y, bandOf, GLOW, tones, toneIndex, textWidth, textImage,
  };
})(window.WorkGames);
