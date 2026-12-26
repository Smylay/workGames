// The asset library: textures. Pictures of materials, painted from noise in code, that tile without a seam. No page code,
// so it also runs in Node. Needs core.js.
//
//   const wood = L.tex.planks({ size: 256, seed: 4, colours: ['#4a2e18', '#c08a50'] });
//   ctx.drawImage(L.toCanvas(wood), 0, 0);                     // canvas.js, in a page
//   mesh.material.map = L.three.texture(THREE, wood, { repeat: [4, 4] });
//   const bumps = L.tex.normalMap(wood, { strength: 3 });     // for a material's normalMap
//
// A texture is { w, h, data, height }: data is RGBA, 4 bytes a pixel from the top row down (the same as ImageData), and
// height says how high each pixel stands (0 to 1), for normal maps and for recolouring. Every painter takes { size: 256
// (or w and h), seed: 1, colours: [darkest, …, lightest] } and names its own other options in INDEX.md. They take a
// moment (a 256 × 256 texture is 10 to 60 ms), so paint them once when the game loads, not every frame.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;
  const { clamp, smoothstep, fract, mod, lerp, TAU } = L;

  /** Paint a texture: fn(u, v, out) sets out = [r, g, b, a, height] for the pixel at u, v (0 to 1 across and down). */
  function make(w, h, fn) {
    const data = new Uint8ClampedArray(w * h * 4);
    const height = new Float32Array(w * h);
    const out = [0, 0, 0, 255, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        out[3] = 255;
        out[4] = NaN;
        fn(x / w, y / h, out, x, y);
        const i = (y * w + x) * 4;
        data[i] = out[0];
        data[i + 1] = out[1];
        data[i + 2] = out[2];
        data[i + 3] = out[3];
        height[y * w + x] = Number.isNaN(out[4]) ? (0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]) / 255 : clamp(out[4]);
      }
    }
    return { w, h, data, height };
  }

  const sizeOf = (o) => [o.w || o.size || 256, o.h || o.size || 256];
  /** Set the colour of out from a ramp at t, and the height. */
  const put = (out, ramp, t, height = t) => {
    const c = ramp.rgb(t);
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    out[4] = height;
  };
  const blend = (out, colour, k) => {
    const c = L.colour.rgb(colour);
    out[0] = lerp(out[0], c[0], k);
    out[1] = lerp(out[1], c[1], k);
    out[2] = lerp(out[2], c[2], k);
  };
  /** A number from 0 to 1 that depends only on its arguments: one dice roll per brick, tile or star. */
  const roll = (...k) => L.hash(...k) / 4294967296;
  const setup = (o, colours) => {
    const [w, h] = sizeOf(o);
    const seed = o.seed === undefined ? 1 : o.seed;
    return { w, h, seed, n: L.noise(seed), ramp: L.colour.ramp(o.colours || colours) };
  };

  // ---------------------------------------------------------------- general
  /** Plain noise through a ramp. o: { scale: 4, octaves: 5 } */
  function noise(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#000000', '#ffffff']);
    const s = o.scale || 4;
    return make(w, h, (u, v, out) => put(out, ramp, n.fbm(u * s, v * s, { octaves: o.octaves || 5, period: s })));
  }

  /** Clouds on sky. o: { scale: 3, cover: 0.5, soft: 0.2, alpha: false (true: clouds on a clear background) }; colours: [sky, cloud] */
  function clouds(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#5b8ed6', '#ffffff']);
    const s = o.scale || 3;
    const cover = o.cover === undefined ? 0.5 : o.cover;
    const soft = o.soft || 0.2;
    const top = ramp.rgb(1);
    return make(w, h, (u, v, out) => {
      const f = n.fbm(u * s, v * s, { octaves: 6, period: s });
      const k = smoothstep(1 - cover - soft, 1 - cover + soft, f);
      if (o.alpha) {
        const lit = 0.8 + 0.2 * smoothstep(0.4, 0.8, f);
        out[0] = top[0] * lit;
        out[1] = top[1] * lit;
        out[2] = top[2] * lit;
        out[3] = k * 255;
        out[4] = k;
      } else put(out, ramp, k, k);
    });
  }

  /** Stars and a faint nebula. o: { density: 0.5, nebula: 0.5 }; colours: [space, …, nebula] */
  function starfield(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#05060f', '#141236', '#3a2a6a']);
    const density = o.density === undefined ? 0.5 : o.density;
    const neb = o.nebula === undefined ? 0.5 : o.nebula;
    const layers = [[Math.round(w / 6), 0.35 * density, 0.6], [Math.round(w / 20), 0.5 * density, 1.4]];
    return make(w, h, (u, v, out) => {
      const cloud = n.warp(u * 3, v * 3, { period: 3, amount: 0.8 });
      put(out, ramp, clamp(smoothstep(0.35, 0.85, cloud) * neb * 1.6), 0);
      let light = 0;
      for (const [cells, chance, size] of layers) {
        const gx = u * cells;
        const gy = v * cells;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const cx = Math.floor(gx) + i;
            const cy = Math.floor(gy) + j;
            const k = [mod(cx, cells), mod(cy, cells)];
            if (roll(seed, cells, k[0], k[1]) > chance) continue;
            const sx = cx + roll(seed, 'x', cells, k[0], k[1]);
            const sy = cy + roll(seed, 'y', cells, k[0], k[1]);
            const d = Math.hypot((gx - sx) * (w / cells), (gy - sy) * (h / cells));
            const b = roll(seed, 'b', k[0], k[1]);
            light += Math.max(0, 1 - d / (size * (0.6 + b))) * (0.4 + b * 0.6);
          }
        }
      }
      out[0] += light * 255;
      out[1] += light * 255;
      out[2] += light * 255;
      out[4] = clamp(light);
    });
  }

  // ---------------------------------------------------------------- wood
  /** Wood grain, running across. o: { rings: 10, knots: true }; colours: [dark, light] */
  function wood(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#6e4424', '#c08a52']);
    const rings = Math.round(o.rings || 10);
    return make(w, h, (u, v, out) => {
      const bend = n.fbm(u * 3, v * 2, { octaves: 4, period: [3, 2] }) - 0.5;
      const at = v * rings + bend * 3;
      const band = Math.pow(0.5 + 0.5 * Math.sin(at * TAU), 2.2);
      const fibre = n.fbm(u * 4, v * 96, { octaves: 3, period: [4, 96] });
      put(out, ramp, clamp(0.75 - band * 0.5 + (fibre - 0.5) * 0.4));
    });
  }

  /** Floor boards, running across. o: { boards: 4 (rows), joints: 1 (across each row), gap: 0.03 }; colours: [dark, light], and gap colour o.gapColour */
  function planks(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#5a3a20', '#b07a44']);
    const boards = Math.round(o.boards || 4);
    const joints = Math.max(1, Math.round(o.joints || 1));
    const gap = o.gap === undefined ? 0.03 : o.gap;
    const gapColour = o.gapColour || L.colour.shade(ramp(0), -0.55);
    return make(w, h, (u, v, out) => {
      const row = Math.floor(v * boards);
      const lv = fract(v * boards);
      const shift = roll(seed, 'row', row);
      const along = fract(u - shift) * joints;
      const piece = Math.floor(along);
      const lu = fract(along);
      const tone = (roll(seed, row, piece) - 0.5) * 0.25;
      const bend = n.fbm(u * 4 + piece * 13.7, lv * 1.5 + row * 3.1, { octaves: 3, period: [4, 0] }) - 0.5;
      const band = Math.pow(0.5 + 0.5 * Math.sin((lv * 3 + bend * 2.5 + roll(seed, 'g', row, piece) * 7) * TAU), 2);
      const fibre = n.fbm(u * 6, v * boards * 24, { octaves: 3, period: [6, boards * 24] });
      const edge = Math.min(lv, 1 - lv, (lu / joints) * (w / h) * boards, ((1 - lu) / joints) * (w / h) * boards);
      put(out, ramp, clamp(0.7 - band * 0.35 + (fibre - 0.5) * 0.35 + tone), 0.8 + (fibre - 0.5) * 0.1);
      if (edge < gap) {
        blend(out, gapColour, 1 - smoothstep(gap * 0.4, gap, edge) * 0.6);
        out[4] = 0.2;
      }
    });
  }

  /** Bark, running up. o: { scale: 1 }; colours: [dark, light] */
  function bark(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#2e2218', '#7a5a40']);
    const s = o.scale || 1;
    const cols = Math.round(7 * s);
    const rows = Math.round(2 * s);
    return make(w, h, (u, v, out) => {
      const r = n.ridge(u * cols, v * rows, { octaves: 4, period: [cols, rows] });
      const f = n.fbm(u * cols * 3, v * rows * 6, { octaves: 3, period: [cols * 3, rows * 6] });
      const t = clamp(r * 0.75 + (f - 0.5) * 0.4);
      put(out, ramp, smoothstep(0.15, 0.95, t), t);
    });
  }

  // ---------------------------------------------------------------- stone
  /** Cobbles: rounded stones in mortar. o: { cells: 6, gap: 0.08 }; colours: [dark, light], and o.mortar */
  function stone(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#5e5850', '#b4aa9c']);
    const cells = Math.round(o.cells || 6);
    const gap = o.gap === undefined ? 0.08 : o.gap;
    const mortar = o.mortar || '#4a4038';
    return make(w, h, (u, v, out) => {
      const c = n.worley(u * cells, v * cells, { period: cells });
      const edge = c.f2 - c.f1;
      const tone = (roll(c.id) - 0.5) * 0.35;
      const f = n.fbm(u * cells * 4, v * cells * 4, { octaves: 3, period: cells * 4 });
      const dome = smoothstep(gap, gap * 4, edge);
      put(out, ramp, clamp(0.55 + tone + (f - 0.5) * 0.35 + dome * 0.15), dome * 0.85 + f * 0.15);
      if (edge < gap) blend(out, mortar, 1 - smoothstep(gap * 0.5, gap, edge));
    });
  }

  /** Bricks in running bond. o: { rows: 8, cols: 4, gap: 0.1 (of a brick's height) }; colours: [dark, light], and o.mortar */
  function brick(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#7a3424', '#c0684a']);
    const rows = Math.round((o.rows || 8) / 2) * 2;
    const cols = Math.round(o.cols || 4);
    const gap = o.gap === undefined ? 0.1 : o.gap;
    const mortar = o.mortar || '#c8bca8';
    const gapU = (gap * cols * h) / (rows * w);
    return make(w, h, (u, v, out) => {
      const row = Math.floor(v * rows);
      const along = u * cols + (row % 2) * 0.5;
      const col = mod(Math.floor(along), cols);
      const lu = fract(along);
      const lv = fract(v * rows);
      const tone = (roll(seed, row, col) - 0.5) * 0.45;
      const f = n.fbm(u * cols * 6, v * rows * 3, { octaves: 3, period: [cols * 6, rows * 3] });
      const inset = Math.min(lv / gap, (1 - lv) / gap, lu / gapU, (1 - lu) / gapU);
      put(out, ramp, clamp(0.55 + tone + (f - 0.5) * 0.4), smoothstep(0.5, 1.5, inset) * 0.8 + f * 0.2);
      if (inset < 1) {
        const m = n.fbm(u * 40, v * 40, { octaves: 2, period: 40 });
        blend(out, L.colour.shade(mortar, (m - 0.5) * 0.3), 1);
      }
    });
  }

  /** Square tiles in grout. o: { count: 4 (across), gap: 0.05, chequer: false }; colours: [dark, light] (chequer: the two tiles), and o.grout */
  function tiles(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#c8c0b0', '#ece8e0']);
    const count = Math.round(o.count || 4);
    const gap = o.gap === undefined ? 0.05 : o.gap;
    const grout = o.grout || '#8a847a';
    return make(w, h, (u, v, out) => {
      const [gx, gy] = [Math.floor(u * count), Math.floor(v * count)];
      const [lu, lv] = [fract(u * count), fract(v * count)];
      const f = n.fbm(u * count * 3, v * count * 3, { octaves: 3, period: count * 3 });
      const t = o.chequer ? (gx + gy) % 2 : roll(seed, gx, gy);
      const inset = Math.min(lu, 1 - lu, lv, 1 - lv) / gap;
      put(out, ramp, clamp(t * (o.chequer ? 1 : 0.6) + (o.chequer ? 0 : 0.2) + (f - 0.5) * 0.12), smoothstep(0.5, 1.6, inset) * 0.9);
      const shine = smoothstep(0.7, 1, 1 - Math.hypot(lu - 0.3, lv - 0.3));
      out[0] += shine * 18;
      out[1] += shine * 18;
      out[2] += shine * 18;
      if (inset < 1) blend(out, grout, 1);
    });
  }

  /** Marble: pale stone with veins. o: { scale: 2, veins: 2 }; colours: [dark, light], and o.vein */
  function marble(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#d0ccc4', '#f6f4f0']);
    const s = Math.round(o.scale || 2);
    const veins = Math.round(o.veins || 2);
    const vein = o.vein || '#5a5a62';
    return make(w, h, (u, v, out) => {
      const q = n.warp(u * s, v * s, { amount: 1.3, period: s });
      const line = Math.abs(Math.sin(Math.PI * (u * veins + v * veins + q * 3)));
      const thin = 1 - smoothstep(0, 0.07, line);
      const soft = 1 - smoothstep(0, 0.35, line);
      put(out, ramp, clamp(0.5 + (q - 0.5) * 1.2));
      blend(out, vein, thin * 0.85 + soft * 0.12);
      out[4] = 0.6 - thin * 0.2;
    });
  }

  /** A rock face: crags and cracks. o: { scale: 3 }; colours: [dark, light] */
  function rock(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#3e3a36', '#a49c92']);
    const s = Math.round(o.scale || 3);
    return make(w, h, (u, v, out) => {
      const crag = n.ridge(u * s, v * s, { octaves: 6, period: s });
      const f = n.fbm(u * s * 2, v * s * 2, { octaves: 4, period: s * 2 });
      const c = n.worley(u * s * 2, v * s * 2, { period: s * 2 });
      const crack = 1 - smoothstep(0, 0.05, c.f2 - c.f1);
      const t = clamp(crag * 0.6 + f * 0.45 - crack * 0.35 - 0.05);
      put(out, ramp, t, t);
    });
  }

  // ---------------------------------------------------------------- metal
  /** Brushed metal, optionally in plates with rivets. o: { plates: 0 (plates across, 0 for none), rivets: true, scratches: 0.5 }; colours: [dark, light] */
  function metal(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#5e6268', '#c4c8ce']);
    const plates = Math.round(o.plates || 0);
    const scratches = o.scratches === undefined ? 0.5 : o.scratches;
    return make(w, h, (u, v, out) => {
      const brush = n.fbm(u * 2, v * 128, { octaves: 3, period: [2, 128] });
      const cloud = n.fbm(u * 3, v * 3, { octaves: 4, period: 3 });
      const scratch = n.ridge(u * 6, v * 6, { octaves: 2, period: 6 });
      let t = 0.5 + (brush - 0.5) * 0.45 + (cloud - 0.5) * 0.3;
      if (scratch > 1 - 0.03 * scratches) t += 0.25;
      let height = 0.7;
      if (plates) {
        const [lu, lv] = [fract(u * plates), fract(v * plates)];
        const seam = Math.min(lu, 1 - lu, lv, 1 - lv) * (w / plates);
        if (seam < 1.5) {
          t *= 0.45;
          height = 0.3;
        } else if (seam < 3) t *= 1.12;
        if (o.rivets !== false) {
          const step = 0.09;
          const near = (x) => Math.min(Math.abs(x - step), Math.abs(x - 1 + step));
          const d = Math.hypot(near(lu), near(lv)) * (w / plates);
          const r = Math.max(2, w / plates / 26);
          if (d < r) {
            t = 0.4 + (1 - d / r) * 0.5;
            height = 0.7 + (1 - d / r) * 0.3;
          }
        }
      }
      put(out, ramp, clamp(t), height);
    });
  }

  /** Rusty metal. o: { amount: 0.5 }; colours: the metal [dark, light], and o.rust: [dark, light] */
  function rust(o = {}) {
    const { w, h, n } = setup(o, ['#5e6268', '#a4a8ae']);
    const steel = metal({ ...o, plates: 0 });
    const amount = o.amount === undefined ? 0.5 : o.amount;
    const ramp = L.colour.ramp(o.rust || ['#4a200e', '#b8642e']);
    const tex = make(w, h, (u, v, out, x, y) => {
      const i = (y * w + x) * 4;
      out[0] = steel.data[i];
      out[1] = steel.data[i + 1];
      out[2] = steel.data[i + 2];
      out[4] = steel.height[y * w + x];
      const patch = n.fbm(u * 4 + 9, v * 4, { octaves: 5, period: 4 }) + (n.fbm(u * 24, v * 24, { octaves: 2, period: 24 }) - 0.5) * 0.3;
      const k = smoothstep(1 - amount - 0.08, 1 - amount + 0.04, patch);
      if (k > 0) {
        const c = ramp.rgb(clamp(n.fbm(u * 32, v * 32, { octaves: 3, period: 32 }) * 1.2 - 0.1));
        out[0] = lerp(out[0], c[0], k);
        out[1] = lerp(out[1], c[1], k);
        out[2] = lerp(out[2], c[2], k);
        out[4] = lerp(out[4], 0.5 + patch * 0.2, k);
      }
    });
    return tex;
  }

  // ---------------------------------------------------------------- cloth and paper
  /** Paper: fibres and soft blotches. o: { fibres: 0.5, blotches: 0.5 }; colours: [dark, light] */
  function paper(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#dccfb2', '#faf4e4']);
    const fibres = o.fibres === undefined ? 0.5 : o.fibres;
    const blotches = o.blotches === undefined ? 0.5 : o.blotches;
    return make(w, h, (u, v, out, x, y) => {
      const blot = n.fbm(u * 3, v * 3, { octaves: 4, period: 3 });
      const fa = n.fbm(u * 6, v * 200, { octaves: 2, period: [6, 200] });
      const fb = n.fbm(u * 200, v * 6, { octaves: 2, period: [200, 6] });
      const grain = roll(seed, x, y);
      const t = 0.66 + (blot - 0.5) * 1.1 * blotches + ((fa + fb) / 2 - 0.5) * 1.2 * fibres + (grain - 0.5) * 0.12;
      put(out, ramp, clamp(t), 0.5 + (fa + fb - 1) * 0.3);
    });
  }

  /** Woven cloth. o: { threads: 48 (across) }; colours: [dark, light], and o.weft: another colour for the threads across */
  function fabric(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#24406a', '#5a80b8']);
    const threads = Math.round(o.threads || 48);
    const weft = o.weft ? L.colour.ramp([L.colour.shade(o.weft, -0.45), o.weft]) : ramp;
    return make(w, h, (u, v, out) => {
      const [gx, gy] = [Math.floor(u * threads), Math.floor(v * threads)];
      const [lu, lv] = [fract(u * threads), fract(v * threads)];
      const over = (gx + gy) % 2 === 0;
      const f = n.fbm(u * threads * 0.5, v * threads * 0.5, { octaves: 2, period: threads * 0.5 });
      const prof = over ? Math.sin(Math.PI * lv) * (0.75 + 0.25 * Math.sin(Math.PI * lu)) : Math.sin(Math.PI * lu) * (0.75 + 0.25 * Math.sin(Math.PI * lv));
      put(out, over ? weft : ramp, clamp(prof * 0.8 + (f - 0.5) * 0.3 + 0.1), prof);
    });
  }

  /** Scales, like a fish or a dragon. o: { rows: 8, cols: 8 }; colours: [dark, light], and o.edge */
  function scales(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#24583a', '#8ad08a']);
    const rows = Math.round((o.rows || 8) / 2) * 2;
    const cols = Math.round(o.cols || 8);
    const edge = o.edge || L.colour.shade(ramp(0), -0.5);
    const R = 0.72;
    return make(w, h, (u, v, out) => {
      const X = u * cols;
      const Y = v * rows;
      let best = null;
      for (let j = Math.floor(Y) - 1; j <= Math.floor(Y) + 2; j++) {
        const off = mod(j, 2) * 0.5;
        for (let i = Math.floor(X - off) - 1; i <= Math.floor(X - off) + 1; i++) {
          const cx = i + 0.5 + off;
          const d = Math.hypot(X - cx, (Y - j) * 1.15);
          if (d < R && Y <= j + 0.02 && (!best || j < best.j)) best = { j, d, i: mod(i, cols), row: mod(j, rows) };
        }
      }
      if (!best) {
        put(out, ramp, 0.1, 0);
        return;
      }
      const k = best.d / R;
      const f = n.fbm(u * cols * 2, v * rows * 2, { octaves: 2, period: [cols * 2, rows * 2] });
      put(out, ramp, clamp(0.85 - k * 0.55 + (roll(seed, best.i, best.row) - 0.5) * 0.2 + (f - 0.5) * 0.15), 1 - k * k);
      if (k > 0.86) blend(out, edge, smoothstep(0.86, 1, k));
    });
  }

  // ---------------------------------------------------------------- ground
  /** Grass seen from above. o: { flowers: 0 (0 to 1, how many) }; colours: [dark, light], and o.flowerColours: [..] */
  function grass(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#2c5a20', '#86b850']);
    const flowers = o.flowers || 0;
    const petals = o.flowerColours || ['#f4e04a', '#ffffff', '#e86a8a'];
    const cells = Math.round(w / 10);
    return make(w, h, (u, v, out) => {
      const blades = n.fbm(u * 80, v * 24, { octaves: 3, period: [80, 24] });
      const cross = n.fbm(u * 24, v * 80, { octaves: 3, period: [24, 80] });
      const patch = n.fbm(u * 4, v * 4, { octaves: 4, period: 4 });
      const t = clamp(0.5 + (blades - 0.5) * 0.9 + (cross - 0.5) * 0.5 + (patch - 0.5) * 0.5);
      put(out, ramp, t, t);
      if (flowers > 0) {
        const c = n.worley(u * cells, v * cells, { period: cells });
        if (roll(seed, c.id) < flowers * 0.4 && c.f1 < 0.18) {
          blend(out, petals[Math.floor(roll(seed, 'c', c.id) * petals.length)], 1 - smoothstep(0.1, 0.18, c.f1));
          out[4] = 0.9;
        }
      }
    });
  }

  /** Sand with ripples. o: { ripples: 0.5 }; colours: [dark, light] */
  function sand(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#c09a62', '#f0d8a8']);
    const ripples = o.ripples === undefined ? 0.5 : o.ripples;
    return make(w, h, (u, v, out, x, y) => {
      const bend = n.fbm(u * 2, v * 2, { octaves: 3, period: 2 });
      const rip = Math.sin((v * 10 + bend * 2.5) * TAU);
      const grain = roll(seed, x, y);
      const f = n.fbm(u * 6, v * 6, { octaves: 4, period: 6 });
      const t = clamp(0.55 + rip * 0.12 * ripples + (grain - 0.5) * 0.18 + (f - 0.5) * 0.3);
      put(out, ramp, t, 0.5 + rip * 0.3 * ripples);
    });
  }

  /** Earth with pebbles. o: { pebbles: 0.5 }; colours: [dark, light], and o.pebble */
  function dirt(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#3e2c1e', '#8a6a4a']);
    const pebbles = o.pebbles === undefined ? 0.5 : o.pebbles;
    const pebble = o.pebble || '#9a8e80';
    const cells = Math.round(w / 14);
    return make(w, h, (u, v, out) => {
      const f = n.fbm(u * 5, v * 5, { octaves: 5, period: 5 });
      const fine = n.fbm(u * 40, v * 40, { octaves: 2, period: 40 });
      put(out, ramp, clamp(f * 0.8 + (fine - 0.5) * 0.4 + 0.1));
      const c = n.worley(u * cells, v * cells, { period: cells, jitter: 0.8 });
      const r = 0.18 + roll(seed, 'r', c.id) * 0.18;
      if (roll(seed, c.id) < pebbles * 0.6 && c.f1 < r) {
        const k = c.f1 / r;
        blend(out, L.colour.shade(pebble, (roll(seed, 's', c.id) - 0.5) * 0.4 + (0.5 - k) * 0.3), 1 - smoothstep(0.75, 1, k));
        out[4] = 0.6 + (1 - k) * 0.4;
      }
    });
  }

  /** Snow with drifts and glints. o: { sparkle: 0.5 }; colours: [shadow, white] */
  function snow(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#b8cce2', '#ffffff']);
    const sparkle = o.sparkle === undefined ? 0.5 : o.sparkle;
    return make(w, h, (u, v, out, x, y) => {
      const drift = n.fbm(u * 3, v * 3, { octaves: 5, period: 3 });
      const fine = n.fbm(u * 30, v * 30, { octaves: 2, period: 30 });
      put(out, ramp, clamp(0.55 + (drift - 0.5) * 0.9 + (fine - 0.5) * 0.15), drift);
      if (roll(seed, x, y) > 1 - 0.006 * sparkle) {
        out[0] = out[1] = out[2] = 255;
      }
    });
  }

  /** Water with the light playing on it. o: { cells: 5 }; colours: [deep, shallow], and o.light */
  function water(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#0b4a6e', '#2f9ac0']);
    const cells = Math.round(o.cells || 5);
    const light = o.light || '#d8f4ff';
    return make(w, h, (u, v, out) => {
      const depth = n.fbm(u * 3, v * 3, { octaves: 4, period: 3 });
      put(out, ramp, clamp(depth * 1.2 - 0.1));
      let k = 0;
      for (const [s, a] of [[cells, 0.7], [cells * 2, 0.35]]) {
        const wu = (n.fbm(u * 2 + 3, v * 2, { octaves: 2, period: 2 }) - 0.5) * 0.6;
        const c = n.worley(u * s + wu * s * 0.3, v * s, { period: s });
        k += (1 - smoothstep(0, 0.12, c.f2 - c.f1)) * a;
      }
      blend(out, light, clamp(k) * 0.75);
      out[4] = clamp(k);
    });
  }

  /** Lava: dark crust split by glowing cracks. o: { cells: 5, glow: 0.5 }; colours: the crust [dark, light], and o.hot: [red, yellow] */
  function lava(o = {}) {
    const { w, h, n, ramp } = setup(o, ['#161010', '#3e2c26']);
    const cells = Math.round(o.cells || 5);
    const glow = o.glow === undefined ? 0.5 : o.glow;
    const hot = L.colour.ramp(o.hot || ['#c2200a', '#ff7a1a', '#ffe08a']);
    return make(w, h, (u, v, out) => {
      const c = n.worley(u * cells, v * cells, { period: cells });
      const f = n.fbm(u * cells * 3, v * cells * 3, { octaves: 3, period: cells * 3 });
      const wide = 0.05 + glow * 0.12 + (f - 0.5) * 0.08;
      const k = 1 - smoothstep(0, wide, c.f2 - c.f1);
      put(out, ramp, clamp(f), 0.7 + f * 0.3 - k * 0.7);
      const g = hot.rgb(clamp(k * 1.1));
      out[0] = lerp(out[0], g[0], clamp(k * 1.4));
      out[1] = lerp(out[1], g[1], clamp(k * 1.4));
      out[2] = lerp(out[2], g[2], clamp(k * 1.4));
    });
  }

  /** Hexagons: a game board or a sci-fi floor. o: { count: 6 (across), gap: 0.08 }; colours: [dark, light], and o.edge */
  function hex(o = {}) {
    const { w, h, n, ramp, seed } = setup(o, ['#16263a', '#2a4a6a']);
    const count = Math.round(o.count || 6);
    const gap = o.gap === undefined ? 0.08 : o.gap;
    const edge = o.edge || '#5ad0ff';
    // pointy-topped hexes; rows is the even number that makes them nearest to regular in this size of picture
    const rows = Math.max(2, Math.round((count * Math.sqrt(3) * h) / (1.5 * w) / 2) * 2);
    return make(w, h, (u, v, out) => {
      const X = u * count * Math.sqrt(3);
      const Y = v * rows * 1.5;
      // to axial coordinates, then round to the nearest hex
      const q = (X / Math.sqrt(3) - Y / 3);
      const r = (2 * Y) / 3;
      let [cx, cz] = [q, r];
      let cy = -cx - cz;
      let [rx, ry, rz] = [Math.round(cx), Math.round(cy), Math.round(cz)];
      const [dx, dy, dz] = [Math.abs(rx - cx), Math.abs(ry - cy), Math.abs(rz - cz)];
      if (dx > dy && dx > dz) rx = -ry - rz;
      else if (dy > dz) ry = -rx - rz;
      else rz = -rx - ry;
      const hx = Math.sqrt(3) * (rx + rz / 2);
      const hy = 1.5 * rz;
      const px = X - hx;
      const py = Y - hy;
      const a = Math.abs(px);
      const b = Math.abs(py);
      const inner = Math.max(a, (a * 0.5 + b * Math.sqrt(3) / 2)) / (Math.sqrt(3) / 2);
      const id = [mod(rx + Math.floor(rz / 2), count), mod(rz, rows)];
      const f = n.fbm(u * count * 2, v * rows * 2, { octaves: 2, period: [count * 2, rows * 2] });
      put(out, ramp, clamp(roll(seed, id[0], id[1]) * 0.6 + 0.2 + (f - 0.5) * 0.2), smoothstep(1, 1 - gap * 2, inner));
      if (inner > 1 - gap) blend(out, edge, smoothstep(1 - gap, 1 - gap * 0.4, inner));
    });
  }

  // ---------------------------------------------------------------- after painting
  /** A normal map from a texture's height (tangent space, as three.js's normalMap wants). o: { strength: 2 } */
  function normalMap(tex, o = {}) {
    const { w, h, height } = tex;
    const s = o.strength === undefined ? 2 : o.strength;
    const at = (x, y) => height[mod(y, h) * w + mod(x, w)];
    return make(w, h, (u, v, out, x, y) => {
      const dx = (at(x + 1, y) - at(x - 1, y)) * s;
      const dy = (at(x, y + 1) - at(x, y - 1)) * s;
      const l = Math.hypot(dx, dy, 1);
      out[0] = (0.5 - dx / l / 2) * 255;
      out[1] = (0.5 + dy / l / 2) * 255;
      out[2] = (0.5 + 1 / l / 2) * 255;
      out[4] = at(x, y);
    });
  }

  /** The same texture in other colours: its height through a new ramp. */
  function recolour(tex, colours) {
    const ramp = L.colour.ramp(colours);
    return make(tex.w, tex.h, (u, v, out, x, y) => put(out, ramp, tex.height[y * tex.w + x]));
  }

  /** Mix a colour over a texture: tint(tex, '#ff8800', 0.3). */
  function tint(tex, colour, amount = 0.5) {
    return make(tex.w, tex.h, (u, v, out, x, y) => {
      const i = (y * tex.w + x) * 4;
      out[0] = tex.data[i];
      out[1] = tex.data[i + 1];
      out[2] = tex.data[i + 2];
      out[3] = tex.data[i + 3];
      out[4] = tex.height[y * tex.w + x];
      blend(out, colour, amount);
    });
  }

  const painters = { noise, clouds, starfield, wood, planks, bark, stone, brick, tiles, marble, rock, metal, rust, paper, fabric, scales, grass, sand, dirt, snow, water, lava, hex };
  L.tex = { ...painters, make, normalMap, recolour, tint, PAINTERS: Object.keys(painters) };
})();
