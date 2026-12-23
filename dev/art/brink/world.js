/* The place: palette, air, cliffs, shacks, cables. Dev only (see paint.js). */
(() => {
  const A = window.PAINT; const { clamp, lerp, smooth, rng, vn, fbm, rgb, mix, mul, poly, blob, rect, disc, limb, line, text, sag, rough } = A;
  const C = { ink: '#15110f', umber: '#3d2e28', rust: '#6f4e40', clay: '#8a6b58', haze: '#a98c7c', bone: '#d6c6ae', slate: '#47525a', steel: '#6a7378', teal: '#4f6d6d', deep: '#1c3032', amber: '#eba550', ember: '#e0703a', core: '#66c6ca', brood: '#a3b85e', red: '#b8493b', blue: '#4b6a7e', cloth: '#6d5f50', ochre: '#a07c46' };
  const pick = (r, a) => a[Math.floor(r() * a.length)];

  /** The air of the chasm: pale dust where daylight falls in, ash and rust above, teal below, near black at the bottom. */
  function air(o) {
    const { cx, cy, w, h } = o; const top = rgb(o.top || '#6d4f45'), mid = rgb(o.mid || '#7d6d64'), low = rgb(o.low || '#48605f'), deep = rgb(o.deep || '#162527'), lite = rgb(o.lite || '#e6d6c0'); const lk = o.lk ?? 0.85, sp = o.spread ?? 0.3; const sd = o.seed || 0;
    const haze = (x, y) => { const t = y / h; const a = t < 0.35 ? [top, mid, t / 0.35] : t < 0.7 ? [mid, low, (t - 0.35) / 0.35] : [low, deep, Math.min(1, (t - 0.7) / 0.3)]; const u = smooth(0, 1, a[2]); const dx = (x - cx) / (w * sp * (0.7 + t * 0.6)), dy = (y - cy) / (h * 0.55); const l = lk * Math.exp(-(dx * dx) - dy * dy * (dy > 0 ? 1 : 1.6)); return [lerp(lerp(a[0][0], a[1][0], u), lite[0], l), lerp(lerp(a[0][1], a[1][1], u), lite[1], l), lerp(lerp(a[0][2], a[1][2], u), lite[2], l)]; };
    const sky = (x, y) => { const c = haze(x, y); const n = fbm(x / (w * 0.16) + sd, y / (h * 0.09) + sd, 5); const k = 0.72 + n * 0.55; return [c[0] * k, c[1] * k, c[2] * k]; };
    const mist = (x, y, f) => { const n = fbm(x / 190 + sd * 3, y / 62 + 3 + sd, 5); const wisps = smooth(0.46, 0.78, n); const t = y / h; return (0.04 + 0.62 * wisps * (o.wisp ?? 1)) * smooth(0, 0.6, f) * (0.45 + 0.55 * smooth(0.25, 0.85, t)) + (o.f0 >= 1.1 ? 0 : (o.floor ?? 0.75) * smooth(o.f0 ?? 0.8, 1.12, t + (n - 0.5) * 0.35)) * (0.25 + 0.75 * smooth(0, 0.35, f)); };
    return { sky, haze, mist };
  }

  /** A wall of standing slabs. side -1: rock to the left of edge(y); +1: to the right. */
  function wall(S, o) {
    const r = rng(o.seed || 1); const { side, fog = 0 } = o; const y0 = o.y0 ?? 0, y1 = o.y1; const far = side < 0 ? -40 : S.w + 40; const col = o.col || C.rust;
    // body
    const body = []; for (let y = y0; y <= y1; y += 26) body.push([o.edge(y) + (r() - 0.5) * (o.jag ?? 16), y]); body.push([o.edge(y1), y1 + 20]); S.part(poly([[far, y0], ...body, [far, y1 + 20]]), { col, mat: 'rock', bevel: 9, fog, rough: o.rough ?? 0.9, shade: 0.5, shadeR: 14 });
    // slabs in front of it, thickest at the edge
    for (let k = 0; k < (o.slabs ?? 16); k++) { const hh = 60 + r() * 190, cy = Math.max(y0 > 0 ? y0 + hh * 0.5 + 14 : -1e9, lerp(y0, y1, r())), ww = 16 + r() * 46, d = Math.pow(r(), 1.4) * (o.depth ?? 260); const ex = o.edge(cy) + side * d - side * 4; const x0 = side < 0 ? ex - ww : ex, x1 = x0 + ww; const sl = (r() - 0.5) * 14; S.part(poly(rough([[x0 + sl, cy - hh / 2], [x1 + sl * 0.5, cy - hh / 2 + (r() - 0.5) * 24], [x1 - sl, cy + hh / 2 - r() * 24], [lerp(x0, x1, 0.4), cy + hh / 2 + 18], [x0, cy + hh / 2 - r() * 20]], 5, 22, r)), { col: mix(col, pick(r, [C.clay, C.umber, C.slate, C.rust]), 0.35), mat: 'rock', bevel: 6, fog, rough: o.rough ?? 0.9, shade: 0.45, shadeR: 9 }); }
  }

  /** A flat-topped spire standing in the mist. */
  function spire(S, x, w, top, fog, seed, o = {}) { const r = rng(seed), h = o.h || S.h; const L = [], R = []; let a = -w / 2, b = w / 2; for (let y = top; y <= h + 30; y += 22 + r() * 22) { L.push([x + a + (r() - 0.5) * w * 0.12, y]); R.push([x + b + (r() - 0.5) * w * 0.12, y]); const g = w * (0.012 + r() * 0.03); a -= g; b += g; if (r() < 0.12) a -= w * 0.1; if (r() < 0.12) b += w * 0.1; } S.part(poly([...L, ...R.reverse()]), { col: o.col || C.rust, mat: 'rock', bevel: 7, fog, shade: 0.4, shadeR: 12, ox: seed * 90, rough: 0.9 }); return { L: x - w / 2, R: x + w / 2, top }; }

  const HUTC = ['#6b4a3a', '#5a4a40', '#6f6357', '#4d5a5c', '#7a5540', '#5f5a4a', '#6a3f34', '#46555a'];
  /** One shack bolted to a wall, facing the gap. (x, y) is the foot of its wall side; dir is the way it sticks out. */
  function hut(S, x, y, w, h, o) {
    const { r, fog = 0, dir = 1 } = o; const X = (u) => x + dir * u; const box = (u, v, ww, hh) => rect(dir > 0 ? x + u : x - u - ww, y - v - hh, ww, hh); const det = fog < 0.55; const col = pick(r, HUTC);
    // struts below
    for (let k = 0; k < 2; k++) S.part(line([[X(-4), y + h * (0.35 + 0.3 * k)], [X(w * (0.45 + 0.45 * k)), y - 2]], 2.4, { straight: 1 }), { col: C.umber, mat: 'metal', fog, bevel: 1, shade: 0.3, shadeR: 3 });
    S.part(box(-6, 0, w + 6, h), { col, mat: pick(r, ['sheet', 'plank', 'metal', 'sheet', 'concrete']), pitch: 4 + r() * 3, bevel: 1.6, fog, shade: 0.6, shadeR: 8, ox: r() * 900, oy: r() * 900, rough: 0.8 });
    // a patched panel
    if (det && r() < 0.7) S.part(box(w * r() * 0.5, h * r() * 0.4, w * 0.4, h * 0.45), { col: pick(r, HUTC), mat: pick(r, ['sheet', 'metal']), pitch: 4, bevel: 1, fog, shade: 0.4, shadeR: 3, ox: r() * 900 });
    // openings
    const n = 1 + Math.floor((w / 26) * (0.5 + r() * 0.6)); for (let k = 0; k < n; k++) { const u = 5 + ((w - 12) / n) * k + r() * 4, ww = Math.min(13, (w - 14) / n - 2) * (0.6 + r() * 0.4), hh = h * (0.24 + r() * 0.2), v = h * (0.32 + r() * 0.14); if (ww < 3) continue; const on = r() < (o.lit ?? 0.45); const lc = r() < 0.84 ? C.amber : pick(r, [C.core, C.red, C.ember]); S.part(box(u - 1, v - 1, ww + 2, hh + 2), { col: C.umber, mat: 'metal', smooth: 1, bevel: 0.8, fog, shade: 0.3, shadeR: 2 }); S.part(box(u, v, ww, hh), { col: on ? lc : '#120f0e', em: on ? (0.55 + r() * 0.9) * (o.lk ?? 1) : 0, bevel: 0.5, shade: 0, fog: on ? fog * 0.8 : fog }); if (det) S.part(box(u + ww / 2 - 0.5, v, 1, hh), { col: C.ink, fog, shade: 0, bevel: 0.5 }); if (on && r() < 0.5) S.light(X(u + ww / 2), y - v - hh / 2, 46 + r() * 30, lc, 0.9 * (o.lk ?? 1), { fog, glow: 0.12 }); }
    // roof: a slanting sheet with an overhang
    const ov = 5 + r() * 9, dp = 4 + r() * 8; S.part(poly([[X(-8), y - h - dp], [X(w + ov), y - h + 1 + r() * 3], [X(w + ov), y - h + 5], [X(-8), y - h - dp + 5]]), { col: pick(r, ['#70503f', '#5d5650', '#4a4543', '#7a4b39']), mat: 'sheet', pitch: 4.4, bevel: 1.2, fog, shade: 0.75, shadeR: 7 });
    if (!det) return;
    // balcony, pipe, tank, washing, dish
    if (r() < 0.6) { const by = y - 1; S.part(box(w - 2, -3, 15, 3), { col: C.umber, mat: 'plank', fog, bevel: 0.8, shadeR: 5 }); for (let k = 0; k < 4; k++) S.part(line([[X(w + 1 + k * 4), by], [X(w + 1 + k * 4), by - 11]], 0.9), { col: C.steel, fog, bevel: 0.5, shade: 0 }); S.part(line([[X(w), by - 11], [X(w + 13), by - 11]], 1.3), { col: C.steel, fog, bevel: 0.6, shade: 0 }); }
    if (r() < 0.45) S.part(line([[X(w * 0.2), y - h + 3], [X(w * 0.2), y + 24], [X(-6), y + 38]], 3.4), { col: C.rust, mat: 'metal', smooth: 1, fog, bevel: 1.6, round: 1.2, shadeR: 4 });
    if (r() < 0.3) { S.part(box(w * 0.3, h + 6, 16, 15), { col: C.slate, mat: 'sheet', pitch: 3, fog, bevel: 3, round: 1.2, shadeR: 4 }); }
    if (r() < 0.4) wash(S, X(w * 0.1), y + 6, X(w + 12), y + 4, { r, fog });
    if (r() < 0.35) S.part(line([[X(w * 0.7), y - h], [X(w * 0.7), y - h - 18 - r() * 16]], 1), { col: C.ink, fog, bevel: 0.5, shade: 0 });
  }
  /** Washing on a line: rags in muted colours. */
  function wash(S, x1, y1, x2, y2, o) { const { r, fog = 0 } = o; const p = sag(x1, y1, x2, y2, 4); S.part(line(p, 0.8), { col: C.ink, fog, bevel: 0.4, shade: 0 }); const n = Math.max(2, Math.floor(Math.abs(x2 - x1) / 9)); for (let k = 0; k < n; k++) { if (r() < 0.3) continue; const t = (k + 0.5) / n; const X = lerp(x1, x2, t), Y = lerp(y1, y2, t) + 4 * 4 * t * (1 - t); const w = 4 + r() * 4, h = 7 + r() * 9; S.part(poly([[X - w / 2, Y], [X + w / 2, Y], [X + w / 2 + r() * 2, Y + h], [X - w / 2 - r() * 2, Y + h - r() * 3]]), { col: pick(r, ['#8b7a68', '#6f5146', '#56656a', '#8a5a46', '#a39684']), mat: 'cloth', fold: 3, fog, bevel: 0.8, shade: 0.25, shadeR: 3 }); } }
  /** A hanging sign with a made-up name. */
  function sign(S, x, y, w, h, s, o = {}) { const { fog = 0 } = o; const c = o.col || C.red; S.part(rect(x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4), { col: '#2a2422', mat: 'metal', smooth: 1, fog, bevel: 1.4, shadeR: 5 }); S.part(rect(x - w / 2, y - h / 2, w, h), { col: o.back || '#33211d', mat: 'metal', smooth: 1, fog, bevel: 0.7, shade: 0 }); if (o.vert) [...s].forEach((ch, i) => S.part(text(ch, x, y - h / 2 + (i + 0.55) * (h / s.length), o.px || 10), { col: c, em: o.em ?? 1.1, fog: fog * 0.7, bevel: 0.6, shade: 0 })); else S.part(text(s, x, y + 0.5, o.px || 10), { col: c, em: o.em ?? 1.1, fog: fog * 0.7, bevel: 0.6, shade: 0 }); S.light(x, y, Math.max(w, h) * 1.2, c, 0.55, { fog, glow: 0.2 }); }
  /** A hanging lamp. */
  function lamp(S, x, y, o = {}) { const { fog = 0, r = 70, col = C.amber, k = 1.5 } = o; if (o.drop) S.part(line([[x, y - o.drop], [x, y]], 0.9), { col: C.ink, fog, bevel: 0.4, shade: 0 }); const q = o.size || 1; S.part(poly([[x - 5 * q, y + 1.5 * q], [x + 5 * q, y + 1.5 * q], [x + 2 * q, y - 3 * q], [x - 2 * q, y - 3 * q]]), { col: C.umber, mat: 'metal', smooth: 1, fog, bevel: 0.8, shadeR: 3 }); S.part(disc(x, y + 2.6 * q, 2.4 * q, 1.8 * q), { col, em: 3, fog: fog * 0.6, bevel: 0.6, shade: 0 }); S.light(x, y + 5 * q, r, col, k, { fog, z: r * 0.22, glow: o.glow ?? 0.3 }); }
  /** A town of shacks up one wall. */
  function town(S, o) { const r = rng(o.seed || 5); for (let k = 0; k < o.n; k++) { const y = lerp(o.y0, o.y1, (k + r() * 0.9) / o.n); const w = (22 + r() * 46) * (o.size ?? 1), h = (22 + r() * 22) * (o.size ?? 1); hut(S, o.edge(y) + (o.side < 0 ? -6 : 6) + (r() - 0.5) * 10, y, w, h, { r, fog: o.fog, dir: o.side < 0 ? 1 : -1, lit: o.lit, lk: o.lk }); } }
  function cable(S, x1, y1, x2, y2, s, o = {}) { S.part(line(sag(x1, y1, x2, y2, s), o.w || 1.1), { col: o.col || C.ink, fog: o.fog || 0, bevel: 0.6, shade: 0 }); }
  window.WORLD = { spire, C, pick, air, wall, hut, wash, sign, lamp, town, cable };
})();
