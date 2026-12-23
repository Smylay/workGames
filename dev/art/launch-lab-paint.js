// Paints every picture Launch Lab uses: skies, clouds, land, the test range, sprites lit by the
// light of their altitude band, explosions, and the shop icons. Development only. The game ships
// the result (games/launch-lab/atlas.js), so nothing is painted while a player waits.
// After changing anything here run: node dev/art/launch-lab.cjs
window.LaunchLabBake = (function () {
  'use strict';
  const { clamp, lerp, smooth, mod, TAU, seeded, canvasOf, rgb, mix, unit, bayer, noise, fbm, paint, LIGHTS, GLOW, tones, toneIndex } = WorkGames.launchLabPixels;
  const BW = 480;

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
  /** The same sprite in any of the four lights, baked on first use. */
  const lit = (fn) => { const c = []; return (li) => c[li] || (c[li] = fn(li)); };

  function build() {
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
      ['#2c5c94', '#4484b8', '#64acd4', '#94d0ec', '#c8f0fc', '#ffffff'], // frost
    ].map((r) => r.map(rgb));
    const C_LIGHT = [unit(0.62, 0.42, 0.5), unit(0.58, 0.2, 0.6), unit(-0.2, -0.8, 0.5), unit(0.3, -0.7, 0.6), unit(0.5, -0.5, 0.6)];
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
      return c;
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

    // ---------------------------------------------------------------- high up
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
    const ring = (ry, kind, li) => [false, true].map((near) => {
      const m = kind === 'hot' ? 'red' : kind === 'warp' ? 'blue' : kind === 'used' ? 'dark' : 'green';
      const p = [];
      const rx = ry * 0.36;
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * TAU;
        if (Math.cos(a) > 0 !== near) continue;
        p.push({ s: [Math.cos(a) * rx, Math.sin(a) * ry, Math.cos(a) * 9, 2.5], m: i % 15 < 3 && kind !== 'used' ? 'white' : m });
        if (kind === 'hot' && i % 9 === 0) p.push({ c: [Math.cos(a) * rx, Math.sin(a) * ry, Math.cos(a) * (rx + 5), Math.sin(a) * (ry + 5), 1, Math.cos(a) * 9], m: 'orange' });
      }
      return bake(Math.ceil(rx * 2 + 18), ry * 2 + 18, li, p);
    });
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
    // ================================================================ the newer obstacles
    /** Any solid you can describe as "at this pixel: normal and material", shaded like bake(). */
    function solid(w, h, li, at) {
      const light = LIGHTS[li];
      const [lx, ly, lz] = light.L;
      const out = Array.from({ length: w * h }, (_, i) => {
        const x = i % w;
        const y = (i / w) | 0;
        const p = at(x - w / 2 + 0.5, y - h / 2 + 0.5, x, y);
        if (!p) return null;
        return GLOW[p.m] || tones(p.m, li)[toneIndex(p.n[0] * lx + p.n[1] * ly + p.n[2] * lz, bayer(x, y))];
      });
      return paint(w, h, (x, y) => {
        const i = y * w + x;
        if (out[i]) return out[i];
        return (x > 0 && out[i - 1]) || (x < w - 1 && out[i + 1]) || (y > 0 && out[i - w]) || (y < h - 1 && out[i + w]) ? light.ink : null;
      });
    }
    /** Lay one sprite over another, centred. */
    const over = (a, b2, dx = 0, dy = 0) => { a.getContext('2d').drawImage(b2, Math.round((a.width - b2.width) / 2 + dx), Math.round((a.height - b2.height) / 2 + dy)); return a; };

    // Wrecking ball: a lattice crane (its pulley is at the top of the sprite's centre line) and the ball.
    const crane = (() => {
      const p = [];
      for (const x of [-32, -22]) p.push({ c: [x, 62, x, -58, 1.5], m: 'yellow' });
      for (let y = 60; y > -56; y -= 10) p.push({ c: [-32, y, -22, y - 10, 0.8, -1], m: 'orange' }, { c: [-22, y, -32, y - 10, 0.8, -2], m: 'orange' });
      p.push({ c: [-42, -58, 6, -58, 1.5], m: 'yellow' }, { c: [-42, -52, 4, -52, 1.2], m: 'yellow' });
      for (let x = -40; x < 4; x += 8) p.push({ c: [x, -58, x + 4, -52, 0.8, -1], m: 'orange' }, { c: [x + 4, -52, x + 8, -58, 0.8, -1], m: 'orange' });
      p.push({ c: [-27, -58, -27, -65, 1.2], m: 'yellow' }, { c: [-27, -65, 4, -58, 0.7, -1], m: 'dark' }, { c: [-27, -65, -40, -58, 0.7, -1], m: 'dark' });
      p.push({ b: [-47, -56, 9, 9, 3], m: 'dark' }, { b: [-47, -53, 9, 3, 4], m: 'red' }); // counterweight
      p.push({ b: [-34, -50, 14, 10, 6], m: 'red' }, { b: [-28, -48, 7, 5, 7], m: 'gAmber' }); // cab
      p.push({ s: [0, -56, 4, 3.4], m: 'steel' }, { b: [-42, 60, 30, 6, 4], m: 'dark' }, { b: [-42, 60, 30, 1.6, 5], m: 'yellow' });
      return bake(100, 134, 0, p);
    })();
    const ball = bake(32, 36, 0, [
      { s: [0, 4, 0, 12], m: 'dark' }, { c: [-9.5, 4, 9.5, 4, 2.4, 9], m: 'red' }, { c: [0, -8, 0, -13, 2, 4], m: 'steel' }, { s: [-4, 0, 11, 1.4], m: 'steel' }, { s: [4, 0, 11, 1.4], m: 'steel' }, { s: [-4, 9, 10, 1.4], m: 'steel' }, { s: [4, 9, 10, 1.4], m: 'steel' },
    ]);
    // Tesla gate: a copper-wound pylon with a steel ball on top.
    const pylon = (() => {
      const p = [{ b: [-8, 26, 16, 5, 6], m: 'dark' }, { b: [-8, 26, 16, 1.6, 7], m: 'yellow' }, { c: [0, 26, 0, -20, 2.4], m: 'dark' }];
      for (let y = 22; y > -16; y -= 4) p.push({ c: [-4 - (y + 16) * 0.05, y, 4 + (y + 16) * 0.05, y, 1.5, 3], m: 'orange' });
      p.push({ c: [-3, -18, 3, -18, 1.4, 4], m: 'white' }, { s: [0, -24, 2, 5.6], m: 'steel' });
      return bake(26, 66, 0, p);
    })();
    // Bumpers: neon pinball caps, dark and lit.
    const bumper = ['pink', 'blue', 'yellow'].flatMap((m) => [0, 1].map((on) => solid(28, 28, 0, (u, v) => {
      const d = Math.hypot(u, v);
      if (d > 11.6) return null;
      const star = Math.abs(u) + Math.abs(v) < 3.4 || (Math.min(Math.abs(u), Math.abs(v)) < 1 && d < 5.6);
      if (d > 9) return { m: 'steel', n: unit(u / 11, v / 11, 0.6) };
      if (d > 6.4) return { m: on ? 'gWhite' : 'white', n: unit(-u / 14, -v / 14, 0.9) };
      return { m: star ? (on ? 'gWhite' : 'cream') : on ? { pink: 'gPink', blue: 'gIce', yellow: 'gAmber' }[m] : m, n: unit(u / 8, v / 8, 0.7) };
    })));
    // Fireworks crate.
    const crate = (() => {
      const p = [{ b: [-14, -1, 28, 14, 4], m: 'wood' }, { b: [-14, 3, 28, 1, 5], m: 'mud' }, { b: [-14, 8, 28, 1, 5], m: 'mud' }, { b: [-14, -1, 3, 14, 6], m: 'wood' }, { b: [11, -1, 3, 14, 6], m: 'wood' }, { b: [-5, 3, 10, 6, 7], m: 'red' }, { b: [-1, 4, 2, 4, 8], m: 'cream' }];
      [['red', -9, -0.16, 14], ['blue', -3.4, 0.05, 17], ['yellow', 2.6, -0.04, 15], ['violet', 8.6, 0.18, 13]].forEach(([m, x, a, n]) => {
        const c = Math.sin(a);
        p.push({ c: [x, 0, x + c * n, -n, 2.2], m }, { c: [x + c * n * 0.45, -n * 0.45, x + c * n * 0.6, -n * 0.6, 2.4, 0.4], m: 'white' }, { c: [x + c * n, -n, x + c * (n + 3), -n - 3, 1.2, 1], m: 'cream' });
      });
      return bake(38, 38, 0, p);
    })();
    // Hot-air balloon: gores in three colours under one light, a skirt, ropes and a basket.
    const hotair = [0, 1].map((li) => solid(56, 82, li, (u, v0) => {
      const v = v0 + 15;
      const R = 23;
      if (v0 > 30 && v0 < 38 && Math.abs(u) < 5.5) return { m: v0 < 31.6 ? 'cream' : (Math.floor(u + 20) + Math.floor(v0)) % 2 ? 'wood' : 'mud', n: unit(u / 6, -0.1, 0.8) };
      if (v0 > 20 && v0 <= 30 && [-5.5, -1.8, 1.8, 5.5].some((q) => Math.abs(u - q) < 0.6)) return { m: 'cream', n: [0, 0, 1] };
      const taper = v > 6 ? R * Math.cos(Math.min(1, (v - 6) / 32) * 1.32) : Math.sqrt(Math.max(0, R * R - (v < 0 ? v * v : v * v * 0.1)));
      if (v < -R || v > 35 || Math.abs(u) > taper) return null;
      const q = u / Math.max(1, taper);
      const gore = Math.floor((Math.asin(clamp(q, -1, 1)) / Math.PI + 0.5) * 7);
      const n = unit(q, v < 6 ? v / R : 0.35 + (v - 6) / 60, Math.sqrt(Math.max(0.02, 1 - q * q)));
      if (v > 31) return { m: 'dark', n };
      if (Math.abs(v - 3) < 2.4) return { m: 'cream', n };
      return { m: ['red', 'yellow', 'red', 'cream', 'red', 'yellow', 'red'][clamp(gore, 0, 6)], n };
    }));
    /** Put a one-pixel outline round whatever is painted, so it stands off a busy sky. */
    const inked = (c, color) => {
      const g = c.getContext('2d');
      const { width: w, height: h } = c;
      const d = g.getImageData(0, 0, w, h).data;
      const solidAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 0;
      g.fillStyle = color;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!solidAt(x, y) && (solidAt(x - 1, y) || solidAt(x + 1, y) || solidAt(x, y - 1) || solidAt(x, y + 1))) g.fillRect(x, y, 1, 1);
      return c;
    };
    // Twister: streaks wrapped round a funnel, eight frames to a turn.
    const twister = Array.from({ length: 8 }, (_, f) => inked(paint(72, 90, (x0, y0) => {
      const x = x0 - 1;
      const y = y0 - 2;
      const t = Math.max(0, y) / 86;
      const wob = Math.sin(t * 5 + (f / 8) * TAU) * (1 + (1 - t) * 1.5);
      const w = 5 + (1 - t) ** 1.5 * 27;
      const q = (x - 35 - wob) / w;
      if (Math.abs(q) > 1.12) return null;
      // Its open mouth: a tilted ring at the top, dark inside.
      const mouth = Math.sqrt(Math.max(0, 1 - q * q));
      if (y < 9 - mouth * 8) return null;
      if (y < 9 + mouth * 5) return y < 11 - mouth * 8 ? C_RAMP[1][4] : (noise(x / 5 + f * 1.6, y / 1.6, 64) + (9 - y) * 0.03 > 0.55 ? rgb('#7c4a9c') : rgb('#4c2c74'));
      const a = Math.asin(clamp(q, -1, 1)) / TAU + f / 8;
      const lip = noise(a * 12, y / 2.6 + a * 3, 61, 12);
      if (Math.abs(q) > 0.86 + (lip - 0.5) * 0.5) return null;
      const v = noise(a * 8, y / 2.2, 62, 8) * 0.7 + noise(a * 16, y / 1.4, 63, 16) * 0.3 + q * 0.26 + (bayer(x, y) - 0.5) * 0.14;
      return C_RAMP[1][clamp(Math.floor(v * 7.4), 0, 5)];
    }), '#4a2260'));
    // Frost cloud with icicles, and the block of ice it puts you in.
    const frost = (() => {
      const c = canvasOf(70, 58);
      const g = c.getContext('2d');
      const r = seeded(77);
      for (let i = 0; i < 9; i++) {
        const x = 12 + i * 5.6 + r() * 2;
        const n = 6 + r() * 11;
        for (let j = 0; j < n; j++) { const w = Math.max(1, Math.round((1 - j / n) * 4)); g.fillStyle = '#1c3c78'; g.fillRect(Math.round(x - w / 2) - 1, 36 + j, w + 2, 2); }
        for (let j = 0; j < n; j++) { const w = Math.max(1, Math.round((1 - j / n) * 4)); g.fillStyle = '#8cd4f4'; g.fillRect(Math.round(x - w / 2), 36 + j, w, 1); g.fillStyle = '#ffffff'; g.fillRect(Math.round(x + w / 2) - 1, 36 + j, 1, 1); }
      }
      g.drawImage(cloud(70, 44, [[15, 27, 0, 11], [27, 20, 4, 13], [41, 18, 6, 14], [55, 26, 2, 11], [35, 29, 9, 12], [21, 31, 5, 9], [49, 31, 6, 9]], 4, { flat: 40 }), 0, 0);
      return c;
    })();
    const ice = paint(50, 50, (x, y) => {
      const u = x - 24.5;
      const v = y - 24.5;
      const d = Math.max(Math.abs(u) * 0.92 + Math.abs(v) * 0.42, Math.abs(v) * 0.94 + Math.abs(u) * 0.16);
      if (d > 21.5) return null;
      if (d > 20) return [28, 60, 120, 255];
      if (d > 18.4) return [236, 252, 255, 235];
      const facet = Math.sin(u * 0.32 + v * 0.18) + Math.sin(v * 0.27 - u * 0.21);
      const k = (u - v) / 40 + facet * 0.2 + (bayer(x, y) - 0.5) * 0.2;
      return k > 0.42 ? [240, 253, 255, 190] : k > 0.05 ? [150, 224, 250, 120] : [92, 170, 232, 120];
    });
    // Missile, nose left, in three attitudes.
    const missile = [-0.3, 0, 0.3].map((a) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const P = (u, v) => [u * c - v * s, u * s + v * c];
      const R = (u0, v0, u1, v1, r, z, m) => ({ c: [...P(u0, v0), ...P(u1, v1), r, z], m });
      return bake(48, 30, 2, [R(-12, 0, 13, 0, 3.6, 0, 'white'), R(-16, 0, -12, 0, 2.6, 1, 'red'), R(-13, 0, -11, 0, 3.7, 0.4, 'red'), R(-3, 0, -1, 0, 3.8, 0.4, 'dark'), R(8, -3, 14, -8, 1.3, 1, 'red'), R(8, 3, 14, 8, 1.3, 1, 'red'), R(9, 0, 14, 0, 1.2, 5, 'red'), R(13, 0, 15, 0, 2.6, 0.5, 'dark'), R(-7, -1, -6, -1, 1, 4, 'gRed')]);
    });
    // One seamless length of slipstream: fast streaks of light.
    const slip = paint(192, 46, (x, y) => {
      const e = 1 - Math.abs(y - 22.5) / 23;
      const v = noise(x / 24, y / 1.7, 91, 8) * 0.75 + noise(x / 12, y / 1.2, 92, 16) * 0.25;
      const s = v * Math.min(1, e * 2.2) + (bayer(x, y) - 0.5) * 0.08;
      return s > 0.72 ? [236, 255, 250, 235] : s > 0.62 ? [120, 255, 220, 190] : s > 0.52 ? [60, 200, 232, 130] : s > 0.42 ? [70, 110, 220, 80] : null;
    });
    // Black hole: a tilted disc of light, its far side bent up over the top.
    const HOT = ['#fffdf0', '#ffe8a0', '#ffb84c', '#ff7a4c', '#e0407c', '#8c34a8', '#3c2478'].map(rgb);
    const hole = Array.from({ length: 12 }, (_, f) => paint(140, 84, (x, y) => {
      const u = x - 69.5;
      const v = y - 41.5;
      const d = Math.hypot(u, v);
      const swirl = (a, r) => noise((a / TAU + 0.5) * 18 + (f / 12) * 18 - r * 0.12, r * 0.42, 66, 18);
      const tilt = v / 0.24;
      const r = Math.hypot(u, tilt);
      const front = v > 0;
      let best = 0;
      if (r > 19 && r < 66 && (front || d > 14)) {
        const k = 1 - (r - 19) / 47;
        best = Math.max(best, k ** 0.8 * (0.42 + swirl(Math.atan2(tilt, u), r) * 0.85) * (1.12 - u / 150));
      }
      if (d > 13.4 && d < 25 && !(front && Math.abs(v) < 3)) best = Math.max(best, (1 - (d - 13.4) / 11.6) ** 1.3 * (v < 0 ? 1.15 : 0.55) * (0.6 + swirl(Math.atan2(v, u), d) * 0.6));
      if (d > 12.4 && d <= 14.2) best = 1.3;
      if (d <= 12.4 && !(front && r > 19 && r < 40 && best > 0.3)) return [2, 2, 8];
      const s = best + (bayer(x, y) - 0.5) * 0.14;
      if (s < 0.14) return null;
      return [...HOT[clamp(Math.floor((1.12 - s) * 7), 0, 6)], s < 0.26 ? 130 : 255];
    }));
    // Comet, flying right and a little down, its tail blown back.
    const ICE = ['#ffffff', '#dcfbff', '#8ce8ff', '#4cb0ff', '#5c70ec', '#5a3cb4'].map(rgb);
    const comet = Array.from({ length: 6 }, (_, f) => paint(150, 60, (x, y) => {
      const u = x - 128;
      const v = y - 41;
      const back = -(u * 0.976 + v * 0.217);
      const side = u * -0.217 + v * 0.976;
      const d = Math.hypot(u, v);
      let s = 0;
      if (back > 0) {
        const w = 6 + back * 0.12;
        const n = noise(back / 13 - f * 1.35, side / 2.4 + 40, 67) * 0.7 + noise(back / 6 - f * 2, side / 1.4, 68) * 0.3;
        s = (1 - back / 134) * (1 - (Math.abs(side) / w) ** 1.5) * (0.5 + n * 0.9);
      }
      if (d < 16) s = Math.max(s, 1.25 - d / 13);
      s += (bayer(x, y) - 0.5) * 0.12;
      if (d < 7.4) { const l = u * 0.5 - v * 0.5 + (noise(x / 2.4, y / 2.4, 69) - 0.5) * 7; return l > 1.4 ? ICE[0] : l > -1.6 ? ICE[1] : ICE[2]; }
      if (s < 0.1) return null;
      return [...ICE[clamp(Math.floor((1 - s) * 6), 0, 5)], s < 0.24 ? 120 : s < 0.4 ? 190 : 255];
    }));
    // A gate over the runway at every big distance.
    const gate = (() => {
      const p = [];
      for (const x of [-42, 42]) { p.push({ c: [x - 3, 40, x - 3, -20, 1.3], m: 'steel' }, { c: [x + 3, 40, x + 3, -20, 1.3], m: 'steel' }); for (let y = 38; y > -18; y -= 8) p.push({ c: [x - 3, y, x + 3, y - 8, 0.7, -1], m: 'steel' }); p.push({ b: [x - 7, 37, 14, 4, 4], m: 'dark' }); }
      p.push({ b: [-50, -38, 100, 20, 5], m: 'ink' }, { b: [-50, -39, 100, 2, 6], m: 'yellow' }, { b: [-50, -19, 100, 2, 6], m: 'yellow' });
      for (const x of [-44, 44]) p.push({ s: [x, -42, 2, 2.6], m: 'red' });
      return bake(108, 92, 0, p);
    })();
    // Shafts of light fanning up from the sun.
    const rays = paint(360, 170, (x, y) => {
      const u = x - 179.5;
      const v = 169 - y;
      const a = Math.atan2(v, u);
      const d = Math.hypot(u, v) / 176;
      const s = noise(a * 7, 1, 88) * noise(a * 17, 2, 89) * 2.4 * (1 - d) * Math.min(1, d * 5) + (bayer(x, y) - 0.5) * 0.1;
      return s > 0.62 ? [255, 236, 170, 64] : s > 0.42 ? [255, 214, 140, 44] : s > 0.24 ? [255, 190, 120, 26] : null;
    });

    // Shop icons, 26 × 26.
    const icon = {
      cannon: bake(26, 26, 0, [{ c: [-4, 3, 7, -7, 4.6], m: 'steel' }, { c: [5, -5, 8, -8, 5.4, 1], m: 'red' }, { c: [0, -1, 1, -2, 4.9, 1], m: 'yellow' }, { s: [-5, 6, 6, 4.6], m: 'dark' }, { s: [-5, 6, 10, 1.6], m: 'yellow' }]),
      aero: bake(26, 26, 0, [{ c: [-7, 7, 6, -6, 3], m: 'white' }, { c: [6, -6, 9, -9, 1.6, 1], m: 'red' }, { c: [-6, 2, -10, 3, 1.6, 1], m: 'red' }, { c: [-2, 6, -3, 10, 1.6, 1], m: 'red' }, { c: [-9, 9, -11, 11, 1.2], m: 'gAmber' }]),
      boost: bake(26, 26, 0, [{ c: [0, 10, 0, 1, 2], m: 'wood' }, { c: [0, 1, -6, -6, 1.8], m: 'wood' }, { c: [0, 1, 6, -6, 1.8], m: 'wood' }, { c: [-6, -6, 0, -2, 0.8, 3], m: 'cream' }, { c: [6, -6, 0, -2, 0.8, 3], m: 'cream' }, { s: [0, -3, 5, 3.2], m: 'orange' }]),
      bounce: bake(26, 26, 0, [...Array.from({ length: 5 }, (_, i) => ({ c: [-6, 7 - i * 3.4, 6, 5.4 - i * 3.4, 1.5, i % 2], m: 'steel' })), { b: [-9, 8, 18, 3, 6], m: 'dark' }, { b: [-9, -11, 18, 3, 6], m: 'red' }]),
      jetpack: bake(26, 26, 0, [{ c: [-4.5, -6, -4.5, 3, 3.8], m: 'steel' }, { c: [4.5, -6, 4.5, 3, 3.8], m: 'steel' }, { b: [-8, -3, 16, 3, 8], m: 'red' }, { c: [-4.5, 8, -4.5, 10, 2.2], m: 'gAmber' }, { c: [4.5, 8, 4.5, 10, 2.2], m: 'gAmber' }, { c: [-4.5, 6, -4.5, 7, 2.6, 1], m: 'dark' }, { c: [4.5, 6, 4.5, 7, 2.6, 1], m: 'dark' }]),
      shield: bake(26, 26, 0, [...Array.from({ length: 28 }, (_, i) => ({ s: [Math.cos((i / 28) * TAU) * 10, Math.sin((i / 28) * TAU) * 10, 0, 1.6], m: 'blue' })), ...Array.from({ length: 20 }, (_, i) => ({ s: [Math.cos((i / 20) * TAU) * 4, Math.sin((i / 20) * TAU) * 10, 1, 1.1], m: 'steel' })), { c: [-10, 0, 10, 0, 1.1, 2], m: 'steel' }, { s: [0, 0, 0, 4.6], m: 'suit' }]),
      luck: bake(26, 26, 0, [[-4, -5], [4, -5], [-5, 3], [5, 3]].flatMap(([x, y]) => [{ s: [x - 1.6, y, 0, 3.4], m: 'green' }, { s: [x + 1.6, y, 0, 3.4], m: 'green' }]).concat([{ s: [0, -1, 3, 2], m: 'green' }, { c: [0, 1, 2, 11, 1.1, -1], m: 'green' }])),
    };

    // ================================================================ what goes in the atlas
    // The cannon barrel at every angle it can point, in 1/36 radian steps from 0.
    const barrel = (a, m) => {
      const c = Math.cos(a);
      const s = -Math.sin(a);
      const R = (t0, t1, r, z, mm) => ({ c: [c * t0, s * t0, c * t1, s * t1, r, z], m: mm });
      const plate = (t, r, z, mm) => { const p = []; for (let k = -r; k <= r; k += 0.5) p.push({ s: [c * t - s * k, s * t + c * k, z - Math.abs(k) * 0.3, 1.1], m: mm }); return p; };
      return bake(78, 78, 0, [R(-6, 22, 6.4, 0, m), R(-8, -4, 7.4, 0, 'dark'), ...plate(6, 6.4, 6.4, 'yellow'), ...plate(14, 6.4, 6.4, 'yellow'), ...plate(27, 7.2, 5, 'red'), ...plate(28.5, 7.2, 5, 'red'), R(23, 25, 6.6, 0, 'dark')]);
    };
    const all = [0, 1, 2, 3];
    const sprites = {
      sun: [sun], moon: [moon], rays: [rays], cloud0: cloudArt[0], cloud1: cloudArt[1], streak: streaks,
      trampoline: [GSPR.trampoline(0)], mine: [GSPR.mine(0)], spikes: [GSPR.spikes(0)], ramp: [GSPR.ramp(0)], vent: [GSPR.vent(0)], base: [GSPR.base(0)], balloon: [GSPR.balloon(0)],
      drone: [0, 1].map((f) => GSPR.drone[f](2)), sling: all.map((li) => GSPR.sling(li)),
      junk: junkArt.map((f) => f(3)), bird: birdArt.map((f) => f(0)), storm: stormArt,
      ringOk: ring(22, 'ok', 2), ringHot: ring(22, 'hot', 2), ringUsed: ring(22, 'used', 2), warpOk: ring(25, 'warp', 3), warpHot: ring(25, 'hot', 3), warpUsed: ring(25, 'used', 3), slipRing: ring(23, 'warp', 2),
      barrel: Array.from({ length: 51 }, (_, i) => barrel(i / 36, 'steel')), relay: [barrel(0.85, 'pink'), barrel(0.85, 'steel')],
      crane: [crane], ball: [ball], pylon: [pylon], bumper, crate: [crate], hotair, twister, frost: [frost], ice: [ice], missile, hole, comet, gate: [gate],
      ...Object.fromEntries(Object.entries(SHEET).map(([k, v]) => [`fx${k[0].toUpperCase()}${k.slice(1)}`, v])),
      ...Object.fromEntries(Object.entries(icon).map(([k, v]) => [`icon${k[0].toUpperCase()}${k.slice(1)}`, [v]])),
    };
    for (const li of all) { sprites[`coin${li}`] = coinArt.map((f) => f(li)); sprites[`gem${li}`] = [gemArt(li)]; }
    // Backdrops that tile or stretch across the screen keep an image of their own.
    const strips = { sky, bars, seaA: sea[0], seaB: sea[1], mesaFar, mesaNear, floor, range, ground, front, planet, slip };
    return { sprites, strips };
  }

  /** Pack the sprites into one sheet, trimming empty edges: frames are [x, y, w, h, offsetX, offsetY]. */
  function pack(sprites, width = 1024) {
    const list = [];
    for (const [name, frames] of Object.entries(sprites)) frames.forEach((c, f) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3]) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
      if (x1 < 0) (x0 = y0 = x1 = y1 = 0);
      // Offsets are from the sprite's centre (as put() places it) to the trimmed corner.
      list.push({ name, f, c, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    });
    list.sort((a, b) => b.h - a.h || b.w - a.w);
    const frames = {};
    let x = 0;
    let y = 0;
    let row = 0;
    for (const s of list) {
      if (x + s.w > width) (x = 0), (y += row + 1), (row = 0);
      s.x = x;
      s.y = y;
      x += s.w + 1;
      row = Math.max(row, s.h);
      (frames[s.name] = frames[s.name] || [])[s.f] = [s.x, s.y, s.w, s.h, s.x0 - Math.round(s.c.width / 2), s.y0 - Math.round(s.c.height / 2), Math.round(s.c.height / 2)];
    }
    const sheet = canvasOf(width, y + row);
    const g = sheet.getContext('2d');
    for (const s of list) g.drawImage(s.c, s.x0, s.y0, s.w, s.h, s.x, s.y, s.w, s.h);
    return { sheet, frames };
  }

  return { build, pack };
})();
