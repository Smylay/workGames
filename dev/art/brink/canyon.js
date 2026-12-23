/*
 * The canyon behind Brinkhold: its two walls with other holds dug into them, the blood moon between, and a red sky.
 * Dev only (see sprites.js). games/brinkhold/canyon.js places these and runs the war in them.
 */
(() => {
  const A = window.PAINT, W = window.WORLD, SP = window.SPRITES; const { rng, rect, poly, disc, line, rough, lerp, fbm, vn, smooth, clamp, rgb, sag } = A; const { C } = W;
  // Lit by the moon: a red edge on whatever faces the gap, dull daylight on the rest.
  const MOONLIT = { up: '#8d6a60', down: '#241a1c', amb: 0.5, key: { dir: [0.92, -0.3, 0.3], col: '#d98a70', k: 0.5 }, rim: { dir: [0.97, -0.24], col: '#ff9a78', k: 0.55 } };
  const LAMPS = ['#eba550', '#eba550', '#f0b86a', '#e0703a', '#66c6ca'];

  /** One room of a far hold: a dark box in the rock, a lamp or two in it, and machines standing against the light. Some are asleep. */
  function room(S, r, x, y, w, h) {
    const col = LAMPS[Math.floor(r() * LAMPS.length)], on = r() < 0.74;
    S.part(rect(x - 5, y - 5, w + 10, h + 10), { col: '#4a4342', mat: 'metal', smooth: 1, bevel: 2, shadeR: 8 });
    S.part(rect(x, y, w, h), { col: '#4b3b34', mat: 'metal', smooth: 1, bevel: 0.6, shade: 0 }); S.dark(x, y, w, h, on ? 0.45 : 0.78, 2);
    for (let u = x + 18 + r() * 8; u < x + w - 6; u += 24) S.part(rect(u, y, 2.4, h), { col: '#2b2422', bevel: 0.5, shade: 0.3, shadeR: 3 });
    const m = { col: '#2f2826', mat: 'metal', smooth: 1, bevel: 1.4, shadeR: 5 }, kind = Math.floor(r() * 5), f = y + h;
    if (kind === 0) { S.part(disc(x + w * 0.5, y + h * 0.52, h * 0.4), m); S.part(disc(x + w * 0.5, y + h * 0.52, h * 0.24), { col, em: on ? 0.9 : 0, bevel: 1, shade: 0 }); S.part(rect(x + w * 0.5 - h * 0.45, f - 6, h * 0.9, 6), m); }
    else if (kind === 1) for (let u = x + 6; u < x + w - 16; u += 19) { S.part(rect(u, y + h * 0.28, 13, h * 0.72), { ...m, bevel: 4, round: 1.3 }); S.part(rect(u + 4.5, y + h * 0.42, 3.4, h * 0.36), { col, em: on ? 0.8 : 0, bevel: 0.4, shade: 0 }); }
    else if (kind === 2) for (let q = 0; q < 2; q++) for (let u = x + 5; u < x + w - 20; u += 28) S.part(rect(u, y + h * (0.42 + q * 0.32), 22, 5), { ...m, col: '#5b4a40' });
    else { S.part(poly([[x + 6, f], [x + 9, y + h * 0.38], [x + w * 0.42, y + h * 0.3], [x + w * 0.47, f]]), m); S.part(line([[x + w * 0.26, y + h * 0.36], [x + w * 0.26, y + 5], [x + w * 0.8, y + 5], [x + w * 0.8, y + h * 0.5]], 3.4, { straight: 1 }), m); S.part(rect(x + w * 0.62, y + h * 0.5, w * 0.28, h * 0.5), m); }
    const figure = x + w * (0.3 + r() * 0.5); S.part(poly([[figure - 3, f], [figure - 3.6, f - 15], [figure + 3.6, f - 15], [figure + 3, f]]), { ...m, bevel: 1, col: '#1d1817' }); S.part(disc(figure, f - 18, 3), { ...m, col: '#1d1817', bevel: 1 });
    if (on) for (let k = 0; k < (w > 90 ? 2 : 1); k++) { const u = x + w * (w > 90 ? 0.27 + k * 0.46 : 0.5); S.part(rect(u - 4, y + 2, 8, 3), { col, em: 1.5, bevel: 0.4, shade: 0 }); S.light(u, y + 9, 62, col, 2.1, { glow: 0.42 }); }
    S.part(rect(x - 5, f, w + 10, 5), { col: '#6d625c', mat: 'metal', bevel: 1, shadeR: 5 });
  }
  /** A shelf bolted to the rim, for a gun or a rod to stand on. */
  function shelf(S, x, y, w) {
    S.part(rect(x - 30, y, w + 30, 7), { col: '#6b5a50', mat: 'plank', across: 1, bevel: 1.4, shadeR: 8 });
    S.part(line([[x + w - 8, y + 5], [x - 14, y + 46]], 4, { straight: 1 }), { col: '#4c4441', mat: 'metal', smooth: 1, bevel: 1.2 });
    S.part(line([[x + w * 0.45, y + 5], [x - 14, y + 26]], 3, { straight: 1 }), { col: '#4c4441', mat: 'metal', smooth: 1, bevel: 1 });
  }
  /** What stands on the clifftop: stacks, a lattice mast, tanks, a wall of plate. */
  function skyline(S, r, x, y, kind) {
    const m = { col: '#4a403d', mat: 'metal', smooth: 1, bevel: 1.6, shadeR: 6 };
    if (kind === 'stack') { const h = 90 + r() * 110, w = 15 + r() * 12; S.part(poly([[x - w * 0.62, y + 8], [x - w * 0.4, y - h], [x + w * 0.4, y - h], [x + w * 0.62, y + 8]]), { ...m, mat: 'concrete', bevel: 4, round: 1.3 }); S.part(rect(x - w * 0.55, y - h - 4, w * 1.1, 8), m); return [x, y - h - 10, 'smoke']; }
    if (kind === 'mast') { const h = 130 + r() * 90; for (const d of [-1, 1]) S.part(line([[x + d * 13, y + 6], [x + d * 2, y - h]], 3, { straight: 1 }), m); for (let k = 0; k < 8; k++) { const t = k / 8, u = (1 - t) * 11 + 2, v = (1 - (k + 1) / 8) * 11 + 2; S.part(line([[x - u, y - h * t], [x + v, y - (h * (k + 1)) / 8]], 1.6, { straight: 1 }), { ...m, bevel: 0.6 }); } S.part(line([[x, y - h], [x, y - h - 34]], 1.6, { straight: 1 }), m); return [x, y - h - 36, 'red']; }
    if (kind === 'tank') { for (const d of [-14, 14]) S.part(rect(x + d - 2, y - 26, 4, 32), m); S.part(rect(x - 24, y - 66, 48, 42), { ...m, mat: 'sheet', pitch: 6, bevel: 9, round: 1.4 }); S.part(poly([[x - 27, y - 65], [x, y - 82], [x + 27, y - 65]]), m); return null; }
    const w = 60 + r() * 50, h = 34 + r() * 40; S.part(rect(x - w / 2, y - h, w, h + 8), { ...m, mat: 'concrete', bevel: 3 }); S.part(rect(x - w / 2 - 5, y - h - 6, w + 10, 9), m); for (let k = 0; k < 3; k++) if (r() < 0.75) { const u = x - w / 2 + 9 + (k * (w - 14)) / 3; S.part(rect(u, y - h * 0.68, 9, 8), { col: '#eba550', em: 1.1, bevel: 0.4, shade: 0 }); S.light(u + 4, y - h * 0.6, 46, '#eba550', 0.9, { glow: 0.5 }); }
    return null;
  }

  /**
   * One wall of the canyon: rock to the left, the gap to the right of x = 0. Pins: [x, y, what], where what is gun, rod, room (a
   * place a shell can hit), red (a warning light),
   * smoke or brood (a foothold for eggs).
   */
  function wall(id, seed) {
    const L = 1360, T = 330, H = 1560, out = 190; const pins = [];
    SP.add(id, [-L, -T, out, H], 0.62, (S, ox, oy) => {
      const r = rng(seed); const nx = (y) => ox + (fbm(y / 230 + seed, seed * 3.1, 3) - 0.5) * 210 - smooth(0, 90, 90 - (y - oy)) * 26 - Math.max(0, y - oy - 700) * 0.05;
      const top = (x) => oy + (fbm(x / 170 + seed * 7, 4, 3) - 0.5) * 80;
      const far = ox - L - 40, base = oy + H + 30; const crest = []; for (let x = far; x < nx(oy + 20) - 30; x += 22) crest.push([x, top(x) + (r() - 0.5) * 10]);
      const face = []; for (let y = oy + 14; y < base; y += 24) face.push([nx(y) + (r() - 0.5) * 18, y]);
      S.part(poly([[far, base], ...crest, ...face, [ox, base]]), { col: C.rust, mat: 'rock', bevel: 14, rough: 0.55, shade: 0 });
      for (let k = 0; k < 46; k++) {
        const h = 70 + r() * 210, y = lerp(oy + h * 0.5 + 20, base - 60, r()), w = 22 + r() * 56, d = r() ** 1.6 * 900; const x1 = nx(y) + 5 - d, x0 = x1 - w, sl = (r() - 0.5) * 16;
        S.part(poly(rough([[x0 + sl, y - h / 2], [x1 + sl * 0.5, y - h / 2 + (r() - 0.5) * 26], [x1 - sl, y + h / 2 - r() * 26], [lerp(x0, x1, 0.4), y + h / 2 + 18], [x0, y + h / 2 - r() * 20]], 5, 22, r)), { col: A.mix(C.rust, W.pick(r, [C.clay, C.umber, C.slate, C.rust]), 0.35), mat: 'rock', bevel: 9, rough: 0.6, shade: 0.5, shadeR: 14 });
      }
      const pin = (x, y, w) => pins.push([Math.round(x - ox), Math.round(y - oy), w]);
      // the skyline, thickest near the rim
      const kinds = ['hall', 'stack', 'mast', 'hall', 'tank', 'stack', 'hall', 'mast'];
      for (let k = 0, x = nx(oy + 20) - 74; k < 8; k++) { const p = skyline(S, r, x, top(x) + 4, kinds[(k + seed) % 8]); if (p) pin(p[0], p[1], p[2]); x -= 74 + r() * 95; }
      // the hold: storeys of rooms behind the rim, a shaft down through them
      const cols = 92, rows = 88; const y0 = oy + 74;
      for (let j = 0; j < 7; j++) {
        const y = y0 + j * rows + (r() - 0.5) * 16; const e = nx(y + 26) - 58; let x = e; const n = [2, 4, 3, 4, 2, 3, 1][j];
        S.part(rect(e - n * cols - 26, y + 48, n * cols + 40, 7), { col: '#3a3230', mat: 'plank', across: 1, bevel: 1, shadeR: 6 });
        for (let k = 0; k < n; k++) { const w = r() < 0.3 ? 122 : 74; x -= w + 14; if (r() < 0.86) { room(S, r, x, y, w, 46); if (k < 2) pin(x + w * 0.7, y + 26, 'room'); } }
      }
      S.dark(nx(y0) - 208, y0 - 6, 22, 480, 0.4, 3);
      // shelves along the rim: guns above, rods below them
      for (const [dy, what] of [[34, 'gun'], [168, 'rod'], [300, 'gun'], [470, 'gun'], [560, 'rod']]) { const y = oy + dy; const x = nx(y); shelf(S, x, y, 46); pin(x + 16, y, what); }
      // where a brood can hang its eggs
      for (const dy of [430, 640, 820, 1010]) pin(nx(oy + dy) + 2, oy + dy, 'brood');
      // cables looping down the face
      for (let k = 0; k < 5; k++) { const a = oy + 60 + r() * 500, b = a + 90 + r() * 240; S.part(line(sag(nx(a) + 2, a, nx(b) + 2, b, 30), 1.8), { col: '#2a2221', bevel: 0.6, shade: 0 }); }
    }, { light: MOONLIT, shadow: 0, dab: 1, keep: 0.3, bloom: 0.35, grade: { ex: 1.7, sat: 0.62 }, pins });
  }
  SP.sets.canyonWallA = () => wall('canyon.0', 5);
  SP.sets.canyonWallB = () => wall('canyon.1', 12);

  /** The moon: a worn disc with dark seas and a few ringed craters. Plain colour, so the game can tint it from bone to blood. */
  SP.sets.canyonMoon = () => {
    const N = 720, R = 340, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), I = g.createImageData(N, N), D = I.data, r = rng(21);
    const pits = Array.from({ length: 40 }, () => { const a = r() * 6.283, d = Math.sqrt(r()) * 0.9; return [Math.cos(a) * d, Math.sin(a) * d, 0.014 + r() ** 5 * 0.12]; });
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i += 4) {
      const u = (x - N / 2) / R, v = (y - N / 2) / R, d = Math.hypot(u, v); if (d > 1.01) continue;
      const z = Math.sqrt(Math.max(0, 1 - d * d)); const seas = smooth(0.44, 0.62, fbm(u * 1.7 + 8.3, v * 1.7 + 2.1, 4)); let k = 0.95 - seas * 0.36 + (fbm(u * 9 + 3, v * 9, 4) - 0.5) * 0.24;
      for (const [a, b, q] of pits) { const e = Math.hypot(u - a, v - b) / q; if (e < 1.4) { const side = (u - a + (b - v)) / q; k += e < 0.9 ? -0.05 + side * 0.07 : 0.13 * (1 - Math.abs(e - 1.05) / 0.35) * (0.7 - 0.3 * side); } }
      k *= 0.6 + 0.4 * Math.pow(z, 0.45); const t = Math.round(k * 7) / 7; k = lerp(k, t, 0.35); // a few flat steps of tone, like dabs of paint
      D[i] = 255 * clamp(k * 0.98); D[i + 1] = 255 * clamp(k * 0.93); D[i + 2] = 255 * clamp(k * 0.86); D[i + 3] = 255 * smooth(1.004, 0.985, d);
    }
    g.putImageData(I, 0, 0); SP.out.push({ id: 'canyon.moon', cv, ax: N / 2, ay: N / 2, s: R, q: 82 });
  };
  /** Red night: smoke-dark above, a band of blood light low in the gap. */
  SP.sets.canyonSky = () => {
    const S = new A.Surface(1200, 1500, 0.8); const px = new Float32Array(S.W * S.H * 3);
    const bands = [[0, '#150b0d'], [0.2, '#2a1212'], [0.38, '#561d17'], [0.5, '#8a3424'], [0.6, '#692a1f'], [0.78, '#341a18'], [1, '#1a1112']].map(([t, c]) => [t, rgb(c)]);
    for (let y = 0, i = 0; y < S.H; y++) for (let x = 0; x < S.W; x++, i += 3) {
      const X = x / S.s, Y = y / S.s; const warp = (fbm(X / 300 + 4, Y / 120, 4) - 0.5) * 0.16; const t = clamp(Y / 1500 + warp); let q = 0; while (q < bands.length - 2 && t > bands[q + 1][0]) q++;
      const u = smooth(0, 1, (t - bands[q][0]) / (bands[q + 1][0] - bands[q][0])), a = bands[q][1], b = bands[q + 1][1]; const smog = smooth(0.48, 0.7, fbm(X / 420 + 11, Y / 70 + 3, 5)); const lit = Math.exp(-(((X - 600) / 420) ** 2)) * Math.exp(-(((Y - 700) / 330) ** 2));
      const k = (0.86 + 0.3 * fbm(X / 190, Y / 90 + 8, 4)) * (1 - smog * 0.3) * (1 + lit * 0.5); for (let c = 0; c < 3; c++) px[i + c] = lerp(a[c], b[c], u) * k;
    }
    A.grade(px, { ex: 1.1, sat: 0.8, shadow: '#2c1a20' }); const p = A.paint(px, S.W, S.H, 4, 0.2); SP.out.push({ id: 'sky.blood', cv: A.toCanvas(p, S.W, S.H), ax: 0, ay: 0, s: 0.8, q: 70 });
  };
})();
