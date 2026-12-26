// The asset library: core. Seeded dice, tileable noise, small maths, colours, and the loader for the other files.
// No page code, so it also runs in Node. Every other file of the library needs this one first.
//
//   await kit.script('games/_shared/library/core.js');
//   const L = WorkGames.library;
//   await L.load('props', 'three');          // loads those files and what they need, once
//
//   const r = L.rng('level-3');              // same seed, same numbers, on every machine
//   const n = L.noise(7);                    // n.fbm(x, y, { period: 8 }) tiles every 8 units
//   L.colour.mix('#204060', '#f0e0c0', 0.3)  // '#5a6a74'
//
// What is in the library, and how to call it: INDEX.md beside this file. See it all drawn: dev/viewer/library.html.
// The library is shared: never change what an existing call returns for the same arguments, because the games that use it
// would change their look. Add an option, or a new name, instead.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const WG = (root.WorkGames = root.WorkGames || {});
  const L = (WG.library = WG.library || {});

  // ---------------------------------------------------------------- maths
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const remap = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);
  const fract = (v) => v - Math.floor(v);
  const mod = (v, m) => ((v % m) + m) % m;
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------- dice
  /** A 32-bit hash of any mix of numbers and strings. */
  function hash(...parts) {
    let h = 0x811c9dc5;
    for (const p of parts) {
      const s = String(p);
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      h ^= 0xff;
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return h >>> 0;
  }

  /** Seeded dice (mulberry32). seed: a number or a string. r() is a float in [0, 1). */
  function rng(seed = 1) {
    let s = typeof seed === 'number' && Number.isInteger(seed) ? seed >>> 0 : hash(seed);
    const r = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.range = (a, b) => a + (b - a) * r();
    r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
    r.pick = (list) => list[Math.floor(r() * list.length)];
    r.chance = (p) => r() < p;
    r.sign = () => (r() < 0.5 ? -1 : 1);
    /** Roughly normal, mean 0, spread 1. */
    r.gauss = () => {
      const u = Math.max(1e-9, r());
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * r());
    };
    /** A shuffled copy. */
    r.shuffle = (list) => {
      const a = list.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    /** Independent dice for one part of the job, so adding a roll here never changes the rolls there. */
    r.fork = (label) => rng(hash(s, label));
    return r;
  }

  // ---------------------------------------------------------------- noise
  /**
   * Noise from a seed. Coordinates are in lattice units: one unit is one bump. Give period to make it tile: the noise at
   * x and at x + period is the same, so a texture of `period` cells across has no seam. period is a whole number, or
   * [across, down] for noise stretched one way (0 for an axis that need not tile).
   *   perlin(x, y, period)   -1 to 1, smooth
   *   fbm(x, y, opts)         0 to 1, octaves of perlin: { octaves: 5, period, gain: 0.5, lacunarity: 2 }
   *   ridge(x, y, opts)       0 to 1, sharp crests (mountain ridges, veins, cracks)
   *   warp(x, y, opts)        0 to 1, fbm pushed about by fbm: swirls, marble, smoke. opts.amount: how far (1)
   *   worley(x, y, opts)      cells: { f1, f2, id, cx, cy }, distances to the nearest and second-nearest points, and which
   *                           cell. opts: { period, jitter: 1 }. f2 - f1 is near 0 on the walls between cells.
   *   value3(x, y, z)          0 to 1, smooth, in 3D (for bending meshes)
   *   fbm3(x, y, z, octaves)  0 to 1
   */
  function noise(seed = 1) {
    const r = rng(typeof seed === 'number' ? seed : hash(seed));
    const P = new Uint8Array(512);
    const perm = r.shuffle([...Array(256).keys()]);
    for (let i = 0; i < 512; i++) P[i] = perm[i & 255];
    const GX = new Float32Array(256);
    const GY = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const a = (i / 256) * TAU + r() * 0.01;
      GX[i] = Math.cos(a);
      GY[i] = Math.sin(a);
    }
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const wrap = (i, p) => (p ? mod(i, p) : i) & 255;
    /** [px, py] from a period given as a number or a pair, rounded to whole cells, times f for an octave. */
    const periods = (period, f = 1) => {
      if (!period) return [0, 0];
      const [a, b] = Array.isArray(period) ? period : [period, period];
      return [a ? Math.max(1, Math.round(a * f)) : 0, b ? Math.max(1, Math.round(b * f)) : 0];
    };
    const cell = (ix, iy) => P[P[ix & 255] + (iy & 255)];

    function perlin(x, y, period = 0) {
      const [px, py] = periods(period);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const ax = wrap(x0, px);
      const bx = wrap(x0 + 1, px);
      const ay = wrap(y0, py);
      const by = wrap(y0 + 1, py);
      const g = (ix, iy, dx, dy) => {
        const h = cell(ix, iy);
        return GX[h] * dx + GY[h] * dy;
      };
      const u = fade(fx);
      const v = fade(fy);
      const a = lerp(g(ax, ay, fx, fy), g(bx, ay, fx - 1, fy), u);
      const b = lerp(g(ax, by, fx, fy - 1), g(bx, by, fx - 1, fy - 1), u);
      return lerp(a, b, v) * 1.41;
    }

    function fbm(x, y, { octaves = 5, period = 0, gain = 0.5, lacunarity = 2 } = {}) {
      let sum = 0;
      let amp = 1;
      let norm = 0;
      let f = 1;
      for (let o = 0; o < octaves; o++) {
        sum += perlin(x * f + o * 17.3, y * f - o * 9.1, periods(period, f)) * amp;
        norm += amp;
        amp *= gain;
        f *= lacunarity;
      }
      return clamp(0.5 + (sum / norm) * 0.75);
    }

    function ridge(x, y, { octaves = 5, period = 0, gain = 0.5, lacunarity = 2 } = {}) {
      let sum = 0;
      let amp = 1;
      let norm = 0;
      let f = 1;
      for (let o = 0; o < octaves; o++) {
        const n = 1 - Math.abs(perlin(x * f + o * 31.7, y * f + o * 5.3, periods(period, f)));
        sum += n * n * amp;
        norm += amp;
        amp *= gain;
        f *= lacunarity;
      }
      return clamp(sum / norm);
    }

    function warp(x, y, { amount = 1, octaves = 5, period = 0 } = {}) {
      const o = { octaves: 3, period };
      const qx = fbm(x + 1.7, y + 9.2, o) - 0.5;
      const qy = fbm(x + 8.3, y + 2.8, o) - 0.5;
      // q tiles, and so does the noise it pushes about, so a warp with a period still tiles.
      return fbm(x + qx * 4 * amount, y + qy * 4 * amount, { octaves, period });
    }

    function worley(x, y, { period = 0, jitter = 1 } = {}) {
      const [px, py] = periods(period);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      let f1 = 9;
      let f2 = 9;
      let id = 0;
      let cx = 0;
      let cy = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const ix = x0 + i;
          const iy = y0 + j;
          const h = cell(wrap(ix, px), wrap(iy, py));
          const h2 = P[h + 37];
          const qx = ix + 0.5 + (GX[h] * 0.5) * jitter;
          const qy = iy + 0.5 + (GY[h2] * 0.5) * jitter;
          const d = Math.hypot(x - qx, y - qy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
            id = h * 256 + h2;
            cx = qx;
            cy = qy;
          } else if (d < f2) f2 = d;
        }
      }
      return { f1, f2, id, cx, cy };
    }

    const V = new Float32Array(256);
    for (let i = 0; i < 256; i++) V[i] = r();
    const lat3 = (x, y, z) => V[P[P[P[x & 255] + (y & 255)] + (z & 255)]];
    function value3(x, y, z) {
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const z0 = Math.floor(z);
      const u = fade(x - x0);
      const v = fade(y - y0);
      const w = fade(z - z0);
      const c = (i, j, k) => lat3(x0 + i, y0 + j, z0 + k);
      const a = lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v);
      const b = lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v);
      return lerp(a, b, w);
    }
    function fbm3(x, y, z, octaves = 4) {
      let sum = 0;
      let amp = 1;
      let norm = 0;
      let f = 1;
      for (let o = 0; o < octaves; o++) {
        sum += value3(x * f + o * 7.1, y * f, z * f - o * 3.3) * amp;
        norm += amp;
        amp *= 0.5;
        f *= 2;
      }
      return sum / norm;
    }

    return { perlin, fbm, ridge, warp, worley, value3, fbm3 };
  }

  // ---------------------------------------------------------------- colour
  // Colours go in and come out as '#rrggbb' strings, except where a name says otherwise.
  const colour = {
    /** '#rrggbb' or '#rgb' to [r, g, b], each 0 to 255. Passes an [r, g, b] through. */
    rgb(c) {
      if (Array.isArray(c)) return c;
      let s = String(c).replace('#', '');
      if (s.length === 3) s = s.replace(/./g, (d) => d + d);
      const n = parseInt(s.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    },
    /** [r, g, b] (0 to 255) to '#rrggbb'. */
    hex([r, g, b]) {
      const t = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
      return `#${t(r)}${t(g)}${t(b)}`;
    },
    /** In between two colours; t from 0 (a) to 1 (b). */
    mix(a, b, t) {
      const p = colour.rgb(a);
      const q = colour.rgb(b);
      return colour.hex([lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)]);
    },
    /** Lighter (amount > 0, towards white) or darker (amount < 0, towards black). */
    shade(c, amount) {
      return amount >= 0 ? colour.mix(c, '#ffffff', amount) : colour.mix(c, '#000000', -amount);
    },
    /** 'rgba(…)' for a canvas. */
    alpha(c, a) {
      const [r, g, b] = colour.rgb(c);
      return `rgba(${r},${g},${b},${a})`;
    },
    /** Turn the hue by some degrees and scale the saturation: a quick recolour of a whole palette. */
    hue(c, degrees, saturation = 1) {
      let [r, g, b] = colour.rgb(c).map((v) => v / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      let h = 0;
      let s = 0;
      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        h /= 6;
      }
      h = fract(h + degrees / 360);
      s = clamp(s * saturation);
      const f = (n) => {
        const k = (n + h * 12) % 12;
        const a = s * Math.min(l, 1 - l);
        return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
      };
      return colour.hex([f(0), f(8), f(4)]);
    },
    /** [r, g, b] from 0 to 1 in linear light, as three.js and shaders want it. */
    linear(c) {
      return colour.rgb(c).map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
    },
    /** [r, g, b] from 0 to 1, as they are (not linear). */
    unit(c) {
      return colour.rgb(c).map((v) => v / 255);
    },
    /** How readable one colour is on the other: 1 (not at all) to 21. Text wants 4.5 or more. */
    contrast(a, b) {
      const lum = (c) => {
        const [r, g, bl] = colour.linear(c);
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      };
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    },
    /**
     * A gradient through several colours, as a function of t from 0 to 1.
     *   const sky = L.colour.ramp(['#0b1a33', '#3d6fa8', '#f6c18a']); sky(0.5) → '#3d6fa8'
     * Stops may be [t, colour] pairs to space them unevenly. ramp(list).rgb(t) gives [r, g, b] (0 to 255), which is
     * quicker in a loop over pixels.
     */
    ramp(stops) {
      const list = stops.map((s, i) => (Array.isArray(s) && typeof s[0] === 'number' && s.length === 2 ? [s[0], colour.rgb(s[1])] : [i / Math.max(1, stops.length - 1), colour.rgb(s)]));
      const rgbAt = (t) => {
        t = clamp(t);
        let i = 0;
        while (i < list.length - 2 && t > list[i + 1][0]) i++;
        const [ta, a] = list[i];
        const [tb, b] = list[Math.min(i + 1, list.length - 1)];
        const k = tb > ta ? clamp((t - ta) / (tb - ta)) : 0;
        return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
      };
      const f = (t) => colour.hex(rgbAt(t));
      f.rgb = rgbAt;
      return f;
    },
  };

  // ---------------------------------------------------------------- loading
  const HERE = 'games/_shared/library/';
  // Which files each file needs before it, in order.
  const NEEDS = { palettes: [], shapes: [], props: ['shapes'], three: ['shapes'], textures: [], canvas: ['textures'], particles: [] };

  /**
   * Load other files of the library, and the ones they need, once each: await L.load('props', 'three').
   * Fonts are stylesheets: L.font('inter') loads fonts/inter.css. Both use kit.script and kit.css where the kit is
   * there, so a file is never loaded twice.
   */
  async function load(...names) {
    const order = [];
    const visit = (n) => {
      if (!(n in NEEDS)) throw new Error(`The library has no file called ${n}. It has: ${Object.keys(NEEDS).join(', ')}`);
      NEEDS[n].forEach(visit);
      if (!order.includes(n)) order.push(n);
    };
    names.flat().forEach(visit);
    for (const n of order) await addScript(`${HERE}${n}.js`);
    return L;
  }

  const loaded = new Map();
  function addScript(src) {
    const kit = WG.kit;
    if (kit && kit.script) return kit.script(src);
    if (typeof document === 'undefined') throw new Error('L.load needs a page. In Node, require the files in the order of INDEX.md.');
    if (!loaded.has(src)) {
      loaded.set(
        src,
        new Promise((resolve, reject) => {
          const el = document.createElement('script');
          el.src = src;
          el.onload = resolve;
          el.onerror = () => reject(new Error(`Could not load ${src}`));
          document.head.append(el);
        }),
      );
    }
    return loaded.get(src);
  }

  // The fonts of the library: fonts/<id>.css, made by dev/art/library-fonts.cjs from this list. Each is a family to use in
  // CSS and on a canvas once it is loaded. To add one, add a line here and run that script.
  const FONTS = [
    { id: 'inter', family: 'Inter', weights: [400, 700], use: 'clean sans for menus, labels and body text' },
    { id: 'barlow-condensed', family: 'Barlow Condensed', weights: [500, 700], use: 'narrow sans for scores, timers and HUDs' },
    { id: 'bebas-neue', family: 'Bebas Neue', weights: [400], use: 'tall capitals for titles and big numbers' },
    { id: 'lora', family: 'Lora', weights: [400, 700], use: 'book serif for stories, letters and rules' },
    { id: 'jetbrains-mono', family: 'JetBrains Mono', weights: [400, 700], use: 'monospace for code, terminals and tables of numbers' },
    { id: 'patrick-hand', family: 'Patrick Hand', weights: [400], use: 'handwriting for notes, chalk and doodles' },
    { id: 'metamorphous', family: 'Metamorphous', weights: [400], use: 'fantasy capitals for spells, quests and old maps' },
    { id: 'press-start-2p', family: 'Press Start 2P', weights: [400], use: 'blocky pixel letters for arcade and retro' },
    { id: 'cinzel', family: 'Cinzel', weights: [400, 700], use: 'carved Roman capitals for temples, crowns and awards' },
    { id: 'pacifico', family: 'Pacifico', weights: [400], use: 'round script for diners, beaches and signs' },
    { id: 'fredoka', family: 'Fredoka', weights: [500, 700], use: 'soft rounded sans for friendly and young games' },
  ];

  /**
   * Load a font of the library by its id (fonts/<id>.css) and resolve with its family name once the lettering can be
   * drawn: const family = await L.font('bebas-neue'); ctx.font = `48px "${family}"`.
   */
  async function font(id) {
    const entry = FONTS.find((f) => f.id === id);
    if (!entry) throw new Error(`The library has no font called ${id}. It has: ${FONTS.map((f) => f.id).join(', ')}`);
    const href = `${HERE}fonts/${id}.css`;
    const kit = WG.kit;
    if (kit && kit.css) await kit.css(href);
    else if (!loaded.has(href)) {
      loaded.set(
        href,
        new Promise((resolve, reject) => {
          const el = document.createElement('link');
          el.rel = 'stylesheet';
          el.href = href;
          el.onload = resolve;
          el.onerror = () => reject(new Error(`Could not load ${href}`));
          document.head.append(el);
        }),
      );
    }
    await loaded.get(href);
    if (document.fonts) await Promise.all(entry.weights.map((w) => document.fonts.load(`${w} 16px "${entry.family}"`)));
    return entry.family;
  }

  Object.assign(L, { clamp, lerp, smoothstep, remap, fract, mod, TAU, hash, rng, noise, colour, load, font, FONTS, FILES: Object.keys(NEEDS) });
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})();
