/*
 * Turns the concept painter's parts into game sprites with see-through edges. Dev only: dev/art/brink.cjs runs it and packs
 * the pictures into the atlases the games load. Units are Brinkhold's: one cell is 40.
 */
(() => {
  const A = window.PAINT; const { clamp, lerp, smooth, rgb } = A;
  const LIGHT = { up: '#a08a7c', down: '#1d2425', amb: 0.36, key: { dir: [0.8, -0.62, 0.16], col: '#f0dcc2', k: 0.95 }, rim: { dir: [0.92, -0.38], col: '#ecd9c2', k: 1.1 } };
  /** Inside the rock: hardly any daylight, the lamps do the work. */
  const INSIDE = { up: '#8a7a70', down: '#1d2425', amb: 0.4, key: { dir: [0.5, -0.7, 0.4], col: '#d8c8b4', k: 0.2 }, rim: { dir: [0.92, -0.38], col: '#ecd9c2', k: 0.12 } };
  /** From straight above, daylight from the upper right. */
  const ABOVE = { up: '#a08a7c', down: '#2a2c2c', amb: 0.42, key: { dir: [0.62, -0.62, 0.5], col: '#f0dcc2', k: 0.95 }, rim: { dir: [0.7, -0.7], col: '#ecd9c2', k: 0.5 } };
  const Z = [0, 0, 0];

  /** Grow the colour outwards past the edge, so painting over the edge never drags black in. */
  function spread(px, cov, W, H, n) {
    let live = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) live[i] = cov[i] > 0.35 ? 1 : 0;
    for (let p = 0; p < n; p++) { const next = live.slice(); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { if (live[i]) continue; let r = 0, g = 0, b = 0, c = 0; for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const X = x + k, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = Y * W + X; if (!live[q]) continue; r += px[q * 3]; g += px[q * 3 + 1]; b += px[q * 3 + 2]; c++; } if (c) { px[i * 3] = r / c; px[i * 3 + 1] = g / c; px[i * 3 + 2] = b / c; next[i] = 1; } } live = next; }
  }

  /** Light, grade and paint a surface into a canvas with alpha. */
  function shoot(S, o = {}) {
    const { W, H, s, cov, ao } = S; if (!o.glow) S.glows = [];
    const px = S.render({ sky: () => Z, haze: () => Z, ...(o.light || LIGHT), ...(o.dim ? { dim: o.dim } : {}) });
    for (let i = 0; i < W * H; i++) { const c = cov[i]; if (c > 0.02 && c < 1) for (let k = 0; k < 3; k++) px[i * 3 + k] /= c; }
    const dab = Math.max(1, Math.round((o.dab ?? 0.7) * s)); spread(px, cov, W, H, dab + 3);
    A.grade(px, { ex: 1.75, sat: 0.7, ...o.grade }); let p = dab > 1 ? A.paint(px, W, H, dab, o.keep ?? 0.34) : px; A.tooth(p, W, H, s, o.tooth ?? 0.035); if (o.bloom) A.bloom(p, W, H, Math.round(4 * s), o.bloom, 0.62);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); const I = g.createImageData(W, H), D = I.data; const sh = o.shadow ?? 0.75;
    for (let i = 0; i < W * H; i++) { const c = cov[i], d = (1 - c) * (1 - ao[i]) * sh, a = c + d; if (a < 0.004) continue; const k = c / a; for (let q = 0; q < 3; q++) D[i * 4 + q] = clamp(p[i * 3 + q] * k + 0.03 * (1 - k)) * 255; D[i * 4 + 3] = clamp(a) * 255; }
    g.putImageData(I, 0, 0); return cv;
  }

  /**
   * How bright the finished pictures are: 1 is as painted, lower is brighter. Dark parts gain the most and lamps hardly change,
   * so the art keeps its colours and its highlights. As painted, the rock was too dark on an office monitor.
   */
  const LIFT = 0.72;
  function lift(cv) {
    const g = cv.getContext('2d'); const I = g.getImageData(0, 0, cv.width, cv.height), D = I.data;
    for (let i = 0; i < D.length; i += 4) { const top = Math.max(D[i], D[i + 1], D[i + 2]); if (!top || !D[i + 3]) continue; const k = (top / 255) ** (LIFT - 1); for (let q = 0; q < 3; q++) D[i + q] = Math.round(D[i + q] * k); }
    g.putImageData(I, 0, 0);
  }

  const out = [];
  /** One sprite. (ax, ay) is where the drawing's (0, 0) sits in the box; s is pixels per unit. */
  function add(id, box, s, draw, o = {}) {
    const [x0, y0, x1, y1] = box; const S = new A.Surface(x1 - x0, y1 - y0, s); draw(S, -x0, -y0); const push = (n, cv) => out.push({ id: n, cv, ax: -x0 * s, ay: -y0 * s, s, pins: o.pins });
    if (o.both) { const keep = { lights: S.lights, em: S.em, glows: S.glows }; push(id, shoot(S, o)); S.lights = keep.lights.map((l) => ({ ...l, k: l.k * 0.05 })); S.em = keep.em.map((v) => v * 0.07); S.glows = []; push(id + '.off', shoot(S, { ...o, glow: 0, bloom: 0 })); } else push(id, shoot(S, o));
  }
  window.SPRITES = { add, shoot, out, LIGHT, INSIDE, ABOVE, sets: {}, run(names) { out.length = 0; for (const n of names) this.sets[n](); for (const cv of new Set(out.map((q) => q.cv))) lift(cv); return out; } };
})();
