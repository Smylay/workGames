// Builds the rough horse, rider and saddle for the look proposals and writes them as mesh.js.
// Development only: the page loads the file this writes.
//
//   node dev/mockups/horse/bake.cjs
//
// How it works. Every shape is a "tube": a row of points with a radius to the front, the back and
// the side. Tubes melt into each other (a smooth union), the surface is traced on a grid, and each
// point keeps the bones of the tubes nearest to it. All lengths are metres. The horse faces +x, y is
// up, and only the +z (right) half is built: the page mirrors it.
'use strict';
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- bones: [name, parent, x, y, z]
// Names ending in R have a mirrored twin ending in L, made by the page.
const BONES = [
  ['hips', null, -0.5, 1.3, 0],
  ['loin', 'hips', -0.24, 1.34, 0],
  ['back', 'loin', 0.08, 1.32, 0],
  ['chest', 'back', 0.42, 1.32, 0],
  ['neck1', 'chest', 0.56, 1.36, 0],
  ['neck2', 'neck1', 0.765, 1.65, 0],
  ['head', 'neck2', 1.02, 2.01, 0],
  ['dock', 'hips', -0.8, 1.46, 0],
  ['shoulderR', 'chest', 0.46, 1.46, 0.13],
  ['armR', 'shoulderR', 0.67, 1.13, 0.15],
  ['foreR', 'armR', 0.48, 0.94, 0.15],
  ['cannonR', 'foreR', 0.505, 0.515, 0.14],
  ['pasternR', 'cannonR', 0.5, 0.215, 0.14],
  ['hoofR', 'pasternR', 0.555, 0.1, 0.14],
  ['thighR', 'hips', -0.52, 1.25, 0.13],
  ['gaskinR', 'thighR', -0.39, 0.93, 0.16],
  ['hcannonR', 'gaskinR', -0.7, 0.575, 0.148],
  ['hpasternR', 'hcannonR', -0.685, 0.22, 0.145],
  ['hhoofR', 'hpasternR', -0.625, 0.1, 0.145],
  // rider
  ['pelvis', 'back', 0.03, 1.665, 0],
  ['waist', 'pelvis', 0.03, 1.82, 0],
  ['ribs', 'waist', 0.035, 1.98, 0],
  ['rneck', 'ribs', 0.03, 2.185, 0],
  ['rhead', 'rneck', 0.045, 2.275, 0],
  ['rthighR', 'pelvis', 0.05, 1.655, 0.105],
  ['rshinR', 'rthighR', 0.42, 1.36, 0.305],
  ['rfootR', 'rshinR', 0.235, 0.97, 0.325],
  ['rarmR', 'ribs', 0.03, 2.125, 0.165],
  ['rforeR', 'rarmR', 0.085, 1.865, 0.215],
  ['rhandR', 'rforeR', 0.325, 1.765, 0.105],
];
const B = Object.fromEntries(BONES.map((b, i) => [b[0], i]));

// ---------------------------------------------------------------- distance fields
const cat = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** pts: [x, y, z, front, back, side, bone | {bone: weight}]. k: how softly it melts into the rest. */
function tube(pts, k = 0.05, { sub = false, seg = 6, side = [0, 0, 1] } = {}) {
  const P = [];
  const W = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let s = 0; s < seg; s++) {
      const t = s / seg;
      P.push([0, 1, 2, 3, 4, 5].map((j) => (j < 3 ? cat(a[j], b[j], c[j], d[j], t) : Math.max(0.002, cat(a[j], b[j], c[j], d[j], t)))));
      W.push([b[6], c[6], t]);
    }
  }
  const e = pts[pts.length - 1];
  P.push(e.slice(0, 6));
  W.push([e[6], e[6], 0]);
  const lo = [9, 9, 9];
  const hi = [-9, -9, -9];
  for (const p of P) {
    const r = Math.max(p[3], p[4], p[5]);
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], p[j] - r);
      hi[j] = Math.max(hi[j], p[j] + r);
    }
  }
  return { P, W, k, sub, lo, hi, side };
}
/** An ellipsoid with radii rx, ry, rz, tipped by deg in the side view. */
const blob = (x, y, z, rx, ry, rz, bone, k = 0.05, deg = 0, sub = false) => ({
  blob: [x, y, z, rx, ry, rz], c: Math.cos((deg * Math.PI) / 180), s: Math.sin((deg * Math.PI) / 180), k, sub, W: bone,
  lo: [x - Math.max(rx, ry), y - Math.max(rx, ry), z - rz], hi: [x + Math.max(rx, ry), y + Math.max(rx, ry), z + rz],
});

const boxDist = (q, x, y, z) => {
  const dx = Math.max(q.lo[0] - x, 0, x - q.hi[0]);
  const dy = Math.max(q.lo[1] - y, 0, y - q.hi[1]);
  const dz = Math.max(q.lo[2] - z, 0, z - q.hi[2]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

const hit = { i: 0, t: 0 };
function primDist(q, x, y, z) {
  if (q.blob) {
    const [cx, cy, cz, rx, ry, rz] = q.blob;
    const ax = x - cx;
    const ay = y - cy;
    const a = (ax * q.c + ay * q.s) / rx;
    const b = (-ax * q.s + ay * q.c) / ry;
    const c = (z - cz) / rz;
    const f = Math.sqrt(a * a + b * b + c * c);
    const g = Math.sqrt((a / rx) ** 2 + (b / ry) ** 2 + (c / rz) ** 2);
    return g < 1e-6 ? -Math.min(rx, ry, rz) : (f * (f - 1)) / g;
  }
  const P = q.P;
  let best = 1e9;
  let bi = 0;
  let bt = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i];
    const b = P[i + 1];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    let t = ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz || 1e-9);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - a[0] - ux * t;
    const dy = y - a[1] - uy * t;
    const dz = z - a[2] - uz * t;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) {
      best = d;
      bi = i;
      bt = t;
    }
  }
  hit.i = bi;
  hit.t = bt;
  const a = P[bi];
  const b = P[bi + 1];
  const m = (j) => a[j] + (b[j] - a[j]) * bt;
  let tx = b[0] - a[0];
  let ty = b[1] - a[1];
  let tz = b[2] - a[2];
  const tl = Math.hypot(tx, ty, tz) || 1e-9;
  tx /= tl;
  ty /= tl;
  tz /= tl;
  // front = side x tangent; side is then squared up against both.
  const [sx, sy, sz] = q.side;
  let nx = sy * tz - sz * ty;
  let ny = sz * tx - sx * tz;
  let nz = sx * ty - sy * tx;
  const nl = Math.hypot(nx, ny, nz) || 1e-9;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const lx = ty * nz - tz * ny;
  const ly = tz * nx - tx * nz;
  const lz = tx * ny - ty * nx;
  const dx = x - m(0);
  const dy = y - m(1);
  const dz = z - m(2);
  const along = dx * tx + dy * ty + dz * tz;
  const u = dx * nx + dy * ny + dz * nz;
  const v = dx * lx + dy * ly + dz * lz;
  const ru = u > 0 ? m(3) : m(4);
  const rv = m(5);
  const rw = Math.min(ru, rv);
  const A = u / ru;
  const C = v / rv;
  const D = along / rw;
  const f = Math.sqrt(A * A + C * C + D * D);
  const g = Math.sqrt((A / ru) ** 2 + (C / rv) ** 2 + (D / rw) ** 2);
  return g < 1e-6 ? -rw : (f * (f - 1)) / g;
}

function field(prims, clip) {
  const F = (x, y, z) => {
    if (z < 0) z = -z;
    let d = 1e3;
    for (const q of prims) {
      if (q.sub) {
        if (boxDist(q, x, y, z) > q.k + 0.05) continue;
        const e = -primDist(q, x, y, z);
        const h = Math.max(q.k - Math.abs(d - e), 0) / q.k;
        d = Math.max(d, e) + (h * h * q.k) / 4;
      } else {
        const bd = boxDist(q, x, y, z);
        if (bd > d + q.k) continue;
        const e = primDist(q, x, y, z);
        const h = Math.max(q.k - Math.abs(d - e), 0) / q.k;
        d = Math.min(d, e) - (h * h * q.k) / 4;
      }
    }
    return clip ? clip(d, x, y, z) : d;
  };
  F.prims = prims;
  return F;
}

function weightsAt(prims, x, y, z) {
  const w = {};
  const ds = [];
  let lo = 1e9;
  const add = (o, k) => {
    if (typeof o === 'string') w[o] = (w[o] || 0) + k;
    else for (const n in o) w[n] = (w[n] || 0) + o[n] * k;
  };
  for (const q of prims) {
    if (q.sub) continue;
    const d = primDist(q, x, y, z);
    ds.push([q, d, hit.i, hit.t]);
    if (d < lo) lo = d;
  }
  for (const [q, d, i, t] of ds) {
    const k = Math.exp(-(d - lo) / 0.022);
    if (k < 0.01) continue;
    if (q.blob) add(q.W, k);
    else {
      const [a, b, s] = q.W[i];
      const nx = q.W[i + 1];
      const f = s + ((nx && nx[0] === a && nx[2] > s ? nx[2] : 1) - s) * t;
      add(a, k * (1 - f));
      add(b, k * f);
    }
  }
  return w;
}

// ---------------------------------------------------------------- surface nets on half a grid
function mesh(F, lo, hi, step, { smooth = 14, rigid } = {}) {
  const nx = Math.ceil((hi[0] - lo[0]) / step) + 2;
  const ny = Math.ceil((hi[1] - lo[1]) / step) + 2;
  const nz = Math.ceil(hi[2] / step) + 2;
  const at = (i, j, k) => (k * ny + j) * nx + i;
  const V = new Float32Array(nx * ny * nz);
  const X = (i) => lo[0] + (i - 0.5) * step;
  const Y = (j) => lo[1] + (j - 0.5) * step;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V[at(i, j, k)] = F(X(i), Y(j), k * step);
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [];
    let m = 0;
    for (let n = 0; n < 8; n++) {
      const v = V[at(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2))];
      c.push(v);
      if (v < 0) m |= 1 << n;
    }
    if (m === 0 || m === 255) continue;
    let [sx, sy, sz, n] = [0, 0, 0, 0];
    for (const [a, b] of E) {
      if (c[a] < 0 === c[b] < 0) continue;
      const t = c[a] / (c[a] - c[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t;
      sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      n++;
    }
    id[at(i, j, k)] = pos.length;
    pos.push([X(i) + (sx / n) * step, Y(j) + (sy / n) * step, (k + sz / n) * step]);
  }
  const N = pos.length;
  // Quads: one per grid edge that crosses the surface. mirrored cells (k = -1) are index + N.
  const tri = [];
  const mid = [];
  const quad = (out, a, b, c, d, flip) => (flip ? out.push(a, c, b, a, d, c) : out.push(a, b, c, a, c, d));
  for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = V[at(i, j, k)] < 0;
    const cell = (a, b, c) => (c < 0 ? id[at(a, b, 0)] + N : id[at(a, b, c)]);
    if (s !== V[at(i + 1, j, k)] < 0) quad(k ? tri : mid, cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), !s);
    if (s !== V[at(i, j + 1, k)] < 0) quad(k ? tri : mid, cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1), !s);
    if (s !== V[at(i, j, k + 1)] < 0) quad(tri, cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), !s);
  }
  // Pull the points onto the true surface, then read normals, hollows and folds from the field.
  const e = step * 0.35;
  const grad = (p) => {
    const g = [F(p[0] + e, p[1], p[2]) - F(p[0] - e, p[1], p[2]), F(p[0], p[1] + e, p[2]) - F(p[0], p[1] - e, p[2]), F(p[0], p[1], p[2] + e) - F(p[0], p[1], p[2] - e)];
    const l = Math.hypot(...g) || 1e-9;
    return [g[0] / l, g[1] / l, g[2] / l, l / (2 * e)];
  };
  const nor = [];
  const ao = [];
  const fold = [];
  for (const p of pos) {
    for (let r = 0; r < 2; r++) {
      const g = grad(p);
      const d = Math.max(-step * 0.6, Math.min(step * 0.6, F(...p) / Math.max(0.5, g[3])));
      for (let j = 0; j < 3; j++) p[j] -= g[j] * d * 0.8;
      if (p[2] < 0) p[2] = 0;
    }
    const g = grad(p);
    nor.push(g.slice(0, 3));
    let o = 0;
    for (const h of [0.03, 0.07, 0.14]) o += Math.max(0, Math.min(1, F(p[0] + g[0] * h, p[1] + g[1] * h, p[2] + g[2] * h) / h)) / 3;
    ao.push(o);
    const h = 0.018;
    let c = -6 * F(...p);
    for (let j = 0; j < 3; j++) for (const s of [-h, h]) c += F(p[0] + (j === 0 ? s : 0), p[1] + (j === 1 ? s : 0), p[2] + (j === 2 ? s : 0));
    fold.push(Math.max(0, Math.min(1, 0.5 + (c / h) * 0.6)));
  }
  // Face every triangle outwards.
  const all = (i) => (i < N ? pos[i] : [pos[i - N][0], pos[i - N][1], -pos[i - N][2]]);
  const nall = (i) => (i < N ? nor[i] : [nor[i - N][0], nor[i - N][1], -nor[i - N][2]]);
  for (const list of [tri, mid]) for (let t = 0; t < list.length; t += 3) {
    const [a, b, c] = [all(list[t]), all(list[t + 1]), all(list[t + 2])];
    const u = b.map((v, j) => v - a[j]);
    const w = c.map((v, j) => v - a[j]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    let dot = 0;
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) dot += n[j] * nall(list[t + k])[j];
    if (dot < 0) [list[t + 1], list[t + 2]] = [list[t + 2], list[t + 1]];
  }
  // Skin weights, relaxed over the surface so joints bend softly.
  let W = pos.map((p) => (rigid ? { [rigid]: 1 } : weightsAt(F.prims, ...p)));
  if (!rigid) {
    const nb = pos.map(() => new Set());
    for (let t = 0; t < tri.length; t += 3) for (let a = 0; a < 3; a++) nb[tri[t + a]].add(tri[t + ((a + 1) % 3)]).add(tri[t + ((a + 2) % 3)]);
    const unit = (w) => {
      let s = 0;
      for (const n in w) s += w[n];
      for (const n in w) w[n] /= s;
      return w;
    };
    W.forEach(unit);
    for (let r = 0; r < smooth; r++) {
      W = W.map((w, i) => {
        const o = {};
        for (const n in w) o[n] = w[n] * 0.5;
        const k = 0.5 / (nb[i].size || 1);
        for (const j of nb[i]) for (const n in W[j]) o[n] = (o[n] || 0) + W[j][n] * k;
        return unit(o);
      });
    }
  }
  return { pos, nor, ao, fold, W, tri, mid };
}

// ================================================================ the horse
// In the side view "front" of a tube is up for the body, the crest for the neck, the face for the
// head and forward for the legs.
const T = (x, top, bottom, w, bone) => [x, (top + bottom) / 2, 0, (top - bottom) / 2, (top - bottom) / 2, w, bone];
const horsePrims = [
  tube([
    T(-0.72, 1.535, 1.08, 0.165, 'hips'),
    T(-0.6, 1.585, 1.0, 0.232, 'hips'),
    T(-0.42, 1.605, 0.985, 0.25, 'hips'),
    T(-0.22, 1.56, 0.955, 0.262, { hips: 0.3, loin: 0.7 }),
    T(0.02, 1.52, 0.885, 0.278, { loin: 0.35, back: 0.65 }),
    T(0.2, 1.535, 0.858, 0.264, { back: 0.85, chest: 0.15 }),
    T(0.36, 1.59, 0.86, 0.228, { back: 0.2, chest: 0.8 }),
    T(0.5, 1.6, 0.895, 0.19, 'chest'),
    T(0.63, 1.5, 0.965, 0.165, 'chest'),
    T(0.725, 1.37, 1.06, 0.115, 'chest'),
  ], 0.06),
  // withers
  tube([[0.26, 1.535, 0, 0.05, 0.08, 0.045, 'chest'], [0.42, 1.585, 0, 0.055, 0.1, 0.042, 'chest'], [0.56, 1.585, 0, 0.05, 0.1, 0.045, 'chest']], 0.09),
  // breast
  blob(0.68, 1.15, 0.075, 0.085, 0.13, 0.075, 'chest', 0.07),
  // neck
  tube([
    [0.45, 1.29, 0, 0.25, 0.25, 0.14, 'chest'],
    [0.62, 1.45, 0, 0.215, 0.21, 0.112, { chest: 0.25, neck1: 0.75 }],
    [0.765, 1.65, 0, 0.172, 0.158, 0.083, { neck1: 0.5, neck2: 0.5 }],
    [0.895, 1.86, 0, 0.138, 0.118, 0.066, 'neck2'],
    [1.0, 2.0, 0, 0.098, 0.1, 0.062, { neck2: 0.5, head: 0.5 }],
  ], 0.09),
  // skull and muzzle
  tube([
    [1.015, 2.04, 0, 0.055, 0.08, 0.056, 'head'],
    [1.085, 1.98, 0, 0.082, 0.115, 0.081, 'head'],
    [1.15, 1.905, 0, 0.086, 0.12, 0.09, 'head'],
    [1.22, 1.82, 0, 0.074, 0.1, 0.07, 'head'],
    [1.285, 1.74, 0, 0.065, 0.085, 0.056, 'head'],
    [1.342, 1.667, 0, 0.059, 0.074, 0.05, 'head'],
    [1.388, 1.608, 0, 0.054, 0.066, 0.05, 'head'],
    [1.41, 1.578, 0, 0.044, 0.056, 0.044, 'head'],
  ], 0.05),
  blob(1.098, 1.87, 0.045, 0.125, 0.105, 0.036, 'head', 0.045, -35), // jowl
  blob(1.192, 1.943, 0.066, 0.045, 0.022, 0.022, 'head', 0.035, -50), // brow
  blob(1.186, 1.927, 0.077, 0.027, 0.02, 0.018, 'head', 0.012, -35), // eye
  blob(1.26, 1.775, 0.05, 0.09, 0.012, 0.012, 'head', 0.035, -52), // cheekbone
  blob(1.425, 1.615, 0.029, 0.02, 0.03, 0.017, 'head', 0.035, -40), // nostril
  blob(1.437, 1.616, 0.05, 0.01, 0.017, 0.01, 'head', 0.014, -40, true),
  blob(1.378, 1.553, 0, 0.034, 0.024, 0.03, 'head', 0.03, -30), // chin
  blob(1.025, 1.82, 0.07, 0.035, 0.1, 0.02, 'neck2', 0.05, 20, true), // throat hollow
  // shoulder, breast and upper arm
  tube([[0.42, 1.5, 0.105, 0.07, 0.09, 0.05, { chest: 0.6, shoulderR: 0.4 }], [0.54, 1.33, 0.14, 0.1, 0.11, 0.068, 'shoulderR'], [0.65, 1.14, 0.15, 0.095, 0.1, 0.075, { shoulderR: 0.5, armR: 0.5 }]], 0.05),
  tube([[0.65, 1.13, 0.15, 0.085, 0.09, 0.075, { shoulderR: 0.4, armR: 0.6 }], [0.56, 1.04, 0.155, 0.09, 0.1, 0.075, 'armR'], [0.48, 0.96, 0.152, 0.07, 0.08, 0.066, { armR: 0.5, foreR: 0.5 }]], 0.05),
  blob(0.42, 1.12, 0.165, 0.13, 0.12, 0.066, { shoulderR: 0.4, armR: 0.6 }, 0.05, -40), // triceps
  // foreleg
  tube([
    [0.5, 1.02, 0.152, 0.075, 0.085, 0.062, 'armR'],
    [0.485, 0.92, 0.15, 0.072, 0.078, 0.06, { armR: 0.35, foreR: 0.65 }],
    [0.492, 0.79, 0.146, 0.06, 0.056, 0.05, 'foreR'],
    [0.5, 0.64, 0.142, 0.043, 0.042, 0.038, 'foreR'],
    [0.507, 0.555, 0.14, 0.045, 0.043, 0.041, { foreR: 0.75, cannonR: 0.25 }],
    [0.507, 0.495, 0.14, 0.043, 0.045, 0.04, { foreR: 0.25, cannonR: 0.75 }],
    [0.5, 0.43, 0.14, 0.03, 0.038, 0.03, 'cannonR'],
    [0.498, 0.33, 0.14, 0.026, 0.035, 0.025, 'cannonR'],
    [0.499, 0.26, 0.14, 0.029, 0.037, 0.028, 'cannonR'],
    [0.503, 0.212, 0.14, 0.035, 0.041, 0.034, { cannonR: 0.5, pasternR: 0.5 }],
    [0.53, 0.155, 0.14, 0.028, 0.03, 0.029, 'pasternR'],
    [0.553, 0.11, 0.14, 0.035, 0.036, 0.036, { pasternR: 0.5, hoofR: 0.5 }],
  ], 0.035),
  tube([[0.558, 0.092, 0.14, 0.046, 0.044, 0.047, 'hoofR'], [0.572, 0.05, 0.14, 0.056, 0.05, 0.055, 'hoofR'], [0.588, -0.012, 0.14, 0.066, 0.054, 0.063, 'hoofR']], 0.012),
  // quarters
  blob(-0.5, 1.4, 0.13, 0.25, 0.165, 0.115, 'hips', 0.06, 8),
  blob(-0.685, 1.22, 0.11, 0.12, 0.22, 0.095, { hips: 0.45, thighR: 0.55 }, 0.09, 10),
  tube([
    [-0.555, 1.28, 0.125, 0.19, 0.2, 0.115, { hips: 0.45, thighR: 0.55 }],
    [-0.525, 1.1, 0.148, 0.18, 0.185, 0.104, 'thighR'],
    [-0.485, 0.95, 0.158, 0.125, 0.145, 0.08, { thighR: 0.6, gaskinR: 0.4 }],
    [-0.53, 0.825, 0.156, 0.08, 0.102, 0.061, 'gaskinR'],
    [-0.61, 0.69, 0.151, 0.05, 0.056, 0.044, 'gaskinR'],
    [-0.677, 0.605, 0.148, 0.046, 0.05, 0.041, { gaskinR: 0.7, hcannonR: 0.3 }],
    [-0.7, 0.535, 0.147, 0.042, 0.047, 0.039, { gaskinR: 0.2, hcannonR: 0.8 }],
    [-0.698, 0.46, 0.146, 0.032, 0.041, 0.031, 'hcannonR'],
    [-0.692, 0.35, 0.145, 0.028, 0.036, 0.027, 'hcannonR'],
    [-0.688, 0.27, 0.145, 0.03, 0.038, 0.029, 'hcannonR'],
    [-0.682, 0.216, 0.145, 0.036, 0.042, 0.035, { hcannonR: 0.5, hpasternR: 0.5 }],
    [-0.654, 0.158, 0.145, 0.028, 0.03, 0.029, 'hpasternR'],
    [-0.628, 0.11, 0.145, 0.035, 0.036, 0.036, { hpasternR: 0.5, hhoofR: 0.5 }],
  ], 0.05),
  // point of hock and its tendon
  tube([[-0.62, 0.74, 0.152, 0.016, 0.018, 0.018, 'gaskinR'], [-0.705, 0.66, 0.149, 0.014, 0.018, 0.017, { gaskinR: 0.6, hcannonR: 0.4 }], [-0.742, 0.602, 0.148, 0.022, 0.022, 0.022, { gaskinR: 0.3, hcannonR: 0.7 }], [-0.732, 0.52, 0.147, 0.018, 0.016, 0.018, 'hcannonR']], 0.03),
  tube([[-0.624, 0.092, 0.145, 0.045, 0.043, 0.045, 'hhoofR'], [-0.612, 0.05, 0.145, 0.053, 0.048, 0.052, 'hhoofR'], [-0.598, -0.012, 0.145, 0.062, 0.052, 0.06, 'hhoofR']], 0.012),
  // stifle and flank
  blob(-0.385, 0.96, 0.165, 0.05, 0.06, 0.04, { thighR: 0.6, gaskinR: 0.4 }, 0.05),
  blob(-0.27, 1.36, 0.29, 0.075, 0.11, 0.035, 'loin', 0.07, 15, true),
  blob(0.62, 1.36, 0.2, 0.018, 0.2, 0.05, 'chest', 0.05, 32, true), // in front of the shoulder
  blob(0.27, 1.2, 0.31, 0.02, 0.24, 0.045, 'back', 0.06, 12, true), // behind the shoulder
  tube([[-0.8, 1.47, 0, 0.045, 0.045, 0.04, 'hips'], [-0.88, 1.43, 0, 0.036, 0.036, 0.034, 'dock'], [-0.945, 1.33, 0, 0.022, 0.022, 0.022, 'dock']], 0.04),
];
const horse = field(horsePrims, (d, x, y) => Math.max(d, -y));

// ================================================================ the rider: a grown woman, riding out in ordinary clothes
const headPrims = [
  blob(0.035, 2.385, 0, 0.098, 0.09, 0.075, 'rhead', 0.04), // skull
  blob(0.082, 2.335, 0, 0.055, 0.078, 0.058, 'rhead', 0.04), // face
  tube([[0.05, 2.3, 0.045, 0.02, 0.02, 0.016, 'rhead'], [0.095, 2.272, 0.026, 0.017, 0.017, 0.016, 'rhead'], [0.119, 2.264, 0, 0.0155, 0.0155, 0.015, 'rhead']], 0.035), // jaw
  tube([[0.13, 2.363, 0, 0.007, 0.007, 0.008, 'rhead'], [0.143, 2.335, 0, 0.009, 0.009, 0.009, 'rhead'], [0.146, 2.322, 0, 0.011, 0.01, 0.0115, 'rhead']], 0.02), // nose
  blob(0.118, 2.367, 0.025, 0.018, 0.008, 0.024, 'rhead', 0.02), // brow
  blob(0.104, 2.328, 0.034, 0.022, 0.018, 0.018, 'rhead', 0.03), // cheek
  blob(0.131, 2.295, 0, 0.009, 0.0065, 0.017, 'rhead', 0.012), // lips
  blob(0.129, 2.286, 0, 0.009, 0.006, 0.014, 'rhead', 0.01),
  blob(0.133, 2.349, 0.03, 0.012, 0.011, 0.016, 'rhead', 0.016, 0, true), // eye sockets
  tube([[0.028, 2.33, 0, 0.044, 0.046, 0.044, 'rhead'], [0.022, 2.25, 0, 0.044, 0.044, 0.043, 'rneck'], [0.026, 2.17, 0, 0.052, 0.054, 0.062, { rneck: 0.4, ribs: 0.6 }]], 0.03),
];
const torso = (g) => [
  tube([
    [0.022, 1.75, 0, 0.09 + g, 0.095 + g, 0.135 + g, { pelvis: 0.6, waist: 0.4 }],
    [0.028, 1.85, 0, 0.078 + g, 0.075 + g, 0.112 + g, 'waist'],
    [0.036, 1.96, 0, 0.092 + g, 0.085 + g, 0.126 + g, { waist: 0.4, ribs: 0.6 }],
    [0.034, 2.06, 0, 0.098 + g, 0.098 + g, 0.14 + g, 'ribs'],
    [0.026, 2.135, 0, 0.06 + g, 0.075 + g, 0.128 + g, 'ribs'],
    [0.024, 2.175, 0, 0.045 + g, 0.05 + g, 0.075 + g, 'ribs'],
  ], 0.04, { side: [0, 0, 1] }),
  blob(0.098, 2.025, 0.06, 0.05 + g, 0.052 + g, 0.056 + g, 'ribs', 0.045),
];
const sleeve = tube([
  [0.026, 2.128, 0.128, 0.045, 0.047, 0.043, { ribs: 0.5, rarmR: 0.5 }],
  [0.034, 2.085, 0.17, 0.044, 0.047, 0.042, 'rarmR'],
  [0.055, 1.98, 0.2, 0.043, 0.046, 0.041, 'rarmR'],
  [0.08, 1.885, 0.214, 0.042, 0.048, 0.042, { rarmR: 0.6, rforeR: 0.4 }],
  [0.125, 1.842, 0.2, 0.042, 0.043, 0.042, 'rforeR'],
  [0.215, 1.808, 0.156, 0.04, 0.046, 0.04, 'rforeR'],
  [0.29, 1.782, 0.12, 0.029, 0.031, 0.029, 'rforeR'],
], 0.035);
const shirt = field([
  ...torso(0),
  sleeve,
  tube([[-0.01, 2.198, 0.03, 0.014, 0.014, 0.03, 'ribs'], [0.03, 2.194, 0.056, 0.014, 0.014, 0.014, 'ribs'], [0.074, 2.166, 0.032, 0.013, 0.013, 0.013, 'ribs']], 0.02), // collar
]);
// Waistcoat: the torso a little bigger, open in a V at the neck and cut away at the arms.
const vest = field(torso(0.012), (d, x, y, z) => {
  const v = (z - Math.max(0, (y - 2.0) * 0.42)) * 0.92; // the V
  const cut = x > 0.05 ? -v : -1;
  const arm = 0.082 - Math.hypot((x - 0.03) * 0.95, (y - 2.115) * 0.72, z - 0.185);
  const top = y - 2.165 - (x < 0.03 ? 0.015 : 0);
  return Math.max(d, cut, arm, top, 1.735 - y);
});
const thigh = (g) => tube([
  [0.03, 1.665, 0.085, 0.1 + g, 0.1 + g, 0.085 + g, { pelvis: 0.6, rthighR: 0.4 }],
  [0.13, 1.6, 0.155, 0.088 + g, 0.088 + g, 0.078 + g, 'rthighR'],
  [0.27, 1.485, 0.245, 0.075 + g, 0.072 + g, 0.066 + g, 'rthighR'],
  [0.405, 1.375, 0.3, 0.061 + g, 0.058 + g, 0.055 + g, { rthighR: 0.55, rshinR: 0.45 }],
  [0.4, 1.29, 0.312, 0.052 + g, 0.055 + g, 0.05 + g, 'rshinR'],
  [0.36, 1.2, 0.317, 0.048 + g, 0.055 + g, 0.048 + g, 'rshinR'],
], 0.04);
const breeches = field([
  tube([[0.02, 1.62, 0, 0.1, 0.11, 0.13, 'pelvis'], [0.018, 1.7, 0, 0.1, 0.115, 0.15, 'pelvis'], [0.022, 1.785, 0, 0.086, 0.088, 0.128, { pelvis: 0.7, waist: 0.3 }]], 0.05),
  blob(-0.055, 1.655, 0.065, 0.07, 0.075, 0.075, 'pelvis', 0.05),
  thigh(0),
]);
const boots = field([
  tube([
    [0.395, 1.285, 0.312, 0.058, 0.06, 0.056, 'rshinR'],
    [0.36, 1.2, 0.317, 0.055, 0.062, 0.054, 'rshinR'],
    [0.315, 1.11, 0.32, 0.048, 0.053, 0.047, 'rshinR'],
    [0.262, 1.01, 0.324, 0.04, 0.041, 0.038, { rshinR: 0.8, rfootR: 0.2 }],
    [0.235, 0.955, 0.326, 0.042, 0.046, 0.038, { rshinR: 0.2, rfootR: 0.8 }],
  ], 0.03),
  tube([[0.205, 0.925, 0.327, 0.036, 0.036, 0.033, 'rfootR'], [0.28, 0.93, 0.34, 0.036, 0.032, 0.038, 'rfootR'], [0.36, 0.925, 0.355, 0.026, 0.026, 0.041, 'rfootR'], [0.405, 0.922, 0.362, 0.018, 0.02, 0.03, 'rfootR']], 0.03),
  tube([[0.195, 0.893, 0.327, 0.02, 0.018, 0.03, 'rfootR'], [0.215, 0.89, 0.329, 0.018, 0.018, 0.03, 'rfootR']], 0.012), // heel
], (d, x, y) => Math.max(d, y - 0.55 * (x - 0.39) - 1.292));
const hands = field([
  tube([[0.285, 1.782, 0.122, 0.021, 0.021, 0.018, 'rforeR'], [0.33, 1.768, 0.1, 0.022, 0.023, 0.018, 'rhandR'], [0.375, 1.758, 0.083, 0.028, 0.031, 0.021, 'rhandR'], [0.405, 1.745, 0.072, 0.024, 0.03, 0.024, 'rhandR']], 0.02),
  tube([[0.405, 1.735, 0.06, 0.012, 0.012, 0.012, 'rhandR'], [0.4, 1.712, 0.055, 0.012, 0.012, 0.014, 'rhandR'], [0.38, 1.705, 0.06, 0.011, 0.011, 0.012, 'rhandR']], 0.012), // curled fingers
  tube([[0.375, 1.778, 0.07, 0.01, 0.01, 0.01, 'rhandR'], [0.41, 1.772, 0.056, 0.009, 0.009, 0.009, 'rhandR']], 0.012), // thumb
]);
// Hair close to the skull; the loose hair is moving strands made by the page.
const cap = field([
  blob(0.022, 2.396, 0, 0.107, 0.097, 0.085, 'rhead', 0.03),
  blob(-0.035, 2.335, 0, 0.06, 0.08, 0.07, 'rhead', 0.04),
  blob(0.03, 2.33, 0.07, 0.036, 0.06, 0.014, 'rhead', 0.03),
], (d, x, y, z) => {
  // hairline: a smooth cut that leaves the face open
  const face = 0.071 - Math.hypot((x - 0.128) * 0.92, (y - 2.33) * 0.8, z * 0.86);
  return Math.max(d, face);
});

// ================================================================ saddle
const saddle = field([
  tube([
    [-0.235, 1.695, 0, 0.012, 0.04, 0.1, 'back'],
    [-0.2, 1.668, 0, 0.022, 0.07, 0.165, 'back'],
    [-0.1, 1.602, 0, 0.026, 0.07, 0.17, 'back'],
    [0.04, 1.577, 0, 0.026, 0.06, 0.135, 'back'],
    [0.17, 1.6, 0, 0.026, 0.07, 0.1, 'back'],
    [0.27, 1.652, 0, 0.024, 0.08, 0.075, 'back'],
    [0.315, 1.662, 0, 0.012, 0.06, 0.05, 'back'],
  ], 0.03),
  tube([[-0.19, 1.555, 0.12, 0.03, 0.035, 0.05, 'back'], [0.0, 1.52, 0.13, 0.03, 0.035, 0.055, 'back'], [0.26, 1.56, 0.1, 0.03, 0.035, 0.045, 'back']], 0.04),
], (d, x, y, z) => Math.max(d, 0.004 - horse(x, y, z)));

// Cloth and leather laid on the horse: a sheet of points around the barrel, lifted off the coat.
function drape(cols, rows, shape, lift, thick) {
  const cy = 1.25;
  const surf = (x, a) => {
    let [lo, hi] = [0.1, 0.6];
    for (let i = 0; i < 26; i++) {
      const m = (lo + hi) / 2;
      if (horse(x, cy + Math.cos(a) * m, Math.sin(a) * m) < 0) lo = m;
      else hi = m;
    }
    return lo;
  };
  // walk down from the spine so rows are spaced by true length
  const point = (x, s) => {
    let a = 0;
    let r = surf(x, 0);
    let left = s;
    while (left > 0 && a < 3.1) {
      const b = a + 0.02;
      const q = surf(x, b);
      const l = Math.hypot(Math.sin(b) * q - Math.sin(a) * r, Math.cos(b) * q - Math.cos(a) * r);
      if (l > left) {
        a += (0.02 * left) / l;
        r = surf(x, a);
        break;
      }
      left -= l;
      a = b;
      r = q;
    }
    return [x, cy + Math.cos(a) * r, Math.sin(a) * r];
  };
  const out = { pos: [], nor: [], ao: [], fold: [], W: [], tri: [], mid: [] };
  const e = 0.004;
  const w = cols + 3;
  for (let j = 0; j <= rows + 2; j++) for (let i = 0; i <= cols + 2; i++) {
    const u = Math.min(1, Math.max(0, (i - 1) / cols));
    const v = Math.min(1, Math.max(0, (j - 1) / rows));
    const rim = i === 0 || j === rows + 2 || i === cols + 2 || (j === 0 && shape(0, 0)[1] > 0);
    const [x, s] = shape(u, v);
    const p = point(x, s);
    const n = [horse(p[0] + e, p[1], p[2]) - horse(p[0] - e, p[1], p[2]), horse(p[0], p[1] + e, p[2]) - horse(p[0], p[1] - e, p[2]), horse(p[0], p[1], p[2] + e) - horse(p[0], p[1], p[2] - e)];
    if (p[2] < 1e-3) n[2] = 0;
    const l = Math.hypot(...n);
    const h = rim ? lift - thick : lift;
    out.pos.push(p.map((c, k) => c + (n[k] / l) * h));
    out.nor.push(n.map((c) => c / l));
    out.ao.push(rim ? 0.4 : 1);
    out.fold.push(rim ? 0.9 : 0.5);
    out.W.push(weightsAt(horsePrims, ...p));
    if (i && j) {
      const [a, b, c, d] = [(j - 1) * w + i - 1, (j - 1) * w + i, j * w + i, j * w + i - 1];
      out.tri.push(a, d, b, b, d, c);
    }
  }
  return out;
}
const L = (a, b, t) => a + (b - a) * t;
const pad = drape(22, 18, (u, v) => {
  const s = v * (0.5 + 0.05 * u);
  const back = L(-0.27, -0.235, v);
  const front = L(0.4, 0.36, v);
  const round = v > 0.82 ? 0.05 * (1 - Math.sqrt(Math.max(0, 1 - ((v - 0.82) / 0.18) ** 2))) : 0;
  return [L(back + round, front - round, u), s];
}, 0.012, 0.012);
const flap = drape(16, 16, (u, v) => {
  const s = 0.13 + v * 0.4;
  const front = 0.255 + 0.125 * Math.sin(Math.min(1, v * 1.25) * Math.PI * 0.62);
  const back = L(-0.02, 0.09, Math.pow(v, 0.8));
  const round = v > 0.75 ? 0.09 * (1 - Math.sqrt(Math.max(0, 1 - ((v - 0.75) / 0.25) ** 2))) : 0;
  return [L(back + round, front - round, u), s];
}, 0.024, 0.014);
const girth = drape(4, 40, (u, v) => [L(0.235, 0.305, u) , 0.5 + v * 0.46], 0.016, 0.014);

// Straps around the head: rays from the middle of the head out to the skin, in a tipped plane.
function strap(center, tip, width, from, to, n, lift, bone, prims = horse) {
  const c = Math.cos((tip * Math.PI) / 180);
  const s = Math.sin((tip * Math.PI) / 180);
  // the plane holds z and the direction (c, s); the strap is wide along (-s, c)
  const out = { pos: [], nor: [], ao: [], fold: [], W: [], tri: [], mid: [] };
  const prof = [[-1, -0.6], [-1, 1], [1, 1], [1, -0.6]];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    const dir = [c * Math.cos(a), s * Math.cos(a), Math.sin(a)];
    for (const [e, h] of prof) {
      const o = [center[0] - s * e * width, center[1] + c * e * width, 0];
      let [lo, hi] = [0.01, 0.4];
      for (let k = 0; k < 24; k++) {
        const m = (lo + hi) / 2;
        if (prims(o[0] + dir[0] * m, o[1] + dir[1] * m, o[2] + dir[2] * m) < 0) lo = m;
        else hi = m;
      }
      const p = o.map((v, k) => v + dir[k] * (lo + lift * h));
      p[2] = Math.max(0, p[2]);
      out.pos.push(p);
      out.nor.push([dir[0] * 0.9 - s * e * 0.35, dir[1] * 0.9 + c * e * 0.35, dir[2] * 0.9]);
      out.ao.push(h > 0 ? 1 : 0.4);
      out.fold.push(h > 0 ? 0.5 : 0.9);
      out.W.push({ [bone]: 1 });
    }
    if (i) for (let k = 0; k < 3; k++) {
      const a0 = (i - 1) * 4 + k;
      const b0 = i * 4 + k;
      out.tri.push(a0, a0 + 1, b0 + 1, a0, b0 + 1, b0);
    }
  }
  return out;
}
const join = (...ms) => ms.reduce((o, m) => {
  const n = o.pos.length;
  for (const k of ['pos', 'nor', 'ao', 'fold', 'W']) o[k].push(...m[k]);
  o.tri.push(...m.tri.map((i) => i + n));
  return o;
}, { pos: [], nor: [], ao: [], fold: [], W: [], tri: [], mid: [] });
const PI = Math.PI;
const bridle = join(
  strap([1.26, 1.77], 38, 0.0125, 0, PI, 34, 0.007, 'head'), // noseband
  strap([1.14, 1.935], 52, 0.01, 0, PI / 2, 18, 0.007, 'head'), // browband
  strap([1.07, 1.95], 118, 0.0105, 0, PI, 34, 0.007, 'head'), // headpiece and throat lash
);

// ================================================================ write it out
function pack(m) {
  const n = m.pos.length;
  const bytes = Buffer.alloc(n * 20);
  m.pos.forEach((p, i) => {
    const o = i * 20;
    p.forEach((v, j) => bytes.writeInt16LE(Math.round(v * 10000), o + j * 2));
    m.nor[i].forEach((v, j) => bytes.writeInt8(Math.round(Math.max(-1, Math.min(1, v)) * 127), o + 6 + j));
    bytes.writeUInt8(Math.round(m.ao[i] * 255), o + 9);
    bytes.writeUInt8(Math.round(m.fold[i] * 255), o + 10);
    let w = Object.entries(m.W[i]).map(([k, v]) => [B[k], v]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = w.reduce((a, x) => a + x[1], 0);
    let left = 255;
    w.forEach(([b, v], j) => {
      const q = j === w.length - 1 ? left : Math.min(left, Math.round((v / s) * 255));
      left -= q;
      bytes.writeUInt8(b, o + 12 + j);
      bytes.writeUInt8(q, o + 16 + j);
    });
  });
  const u16 = (a) => Buffer.from(Uint16Array.from(a).buffer).toString('base64');
  if (n * 2 > 65535) throw new Error('too many points for 16-bit indices');
  return { n, v: bytes.toString('base64'), t: u16(m.tri), m: u16(m.mid) };
}
const parts = {};
const add = (name, m) => {
  parts[name] = pack(m);
  console.log(name.padEnd(9), String(m.pos.length * 2).padStart(6), 'points', String(((m.tri.length * 2 + m.mid.length) / 3) | 0).padStart(6), 'triangles');
};
console.time('built');
add('horse', mesh(horse, [-1.0, -0.03, 0], [1.52, 2.1, 0.36], 0.0135));
add('face', mesh(field(headPrims), [-0.09, 2.14, 0], [0.17, 2.5, 0.1], 0.0062));
add('hands', mesh(hands, [0.24, 1.66, 0], [0.46, 1.84, 0.16], 0.007));
add('shirt', mesh(shirt, [-0.13, 1.68, 0], [0.36, 2.24, 0.29], 0.012));
add('vest', mesh(vest, [-0.13, 1.7, 0], [0.2, 2.22, 0.2], 0.0085, { smooth: 6 }));
add('breeches', mesh(breeches, [-0.16, 1.1, 0], [0.5, 1.84, 0.4], 0.0135));
add('boots', mesh(boots, [0.12, 0.84, 0], [0.5, 1.4, 0.43], 0.01));
add('cap', mesh(cap, [-0.13, 2.22, 0], [0.16, 2.52, 0.12], 0.0075, { rigid: 'rhead' }));
add('saddle', mesh(saddle, [-0.28, 1.44, 0], [0.36, 1.74, 0.21], 0.0115, { rigid: 'back' }));
add('pad', pad);
add('flap', join(flap, girth));
add('bridle', bridle);
console.timeEnd('built');
// Points the page hangs things on: the crest for the mane, the scalp for the rider's hair, and so on.
const out = (F, o, d, far = 0.5) => {
  let [lo, hi] = [0, far];
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (F(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) < 0) lo = m;
    else hi = m;
  }
  const p = o.map((v, j) => v + d[j] * lo);
  const w = Object.entries(weightsAt(F.prims, ...p)).sort((a, b) => b[1] - a[1]).slice(0, 2);
  const t = w.reduce((a, x) => a + x[1], 0);
  return { p: p.map((v) => +v.toFixed(4)), w: w.map(([n, v]) => [n, +(v / t).toFixed(3)]) };
};
const anchors = { mane: [], scalp: [], tail: [] };
const crest = [[0.98, 2.0], [0.895, 1.86], [0.765, 1.65], [0.62, 1.45], [0.47, 1.36]];
for (let i = 0; i <= 32; i++) {
  const t = (i / 32) * (crest.length - 1);
  const k = Math.min(crest.length - 2, t | 0);
  const [a, b, c, d] = [crest[Math.max(0, k - 1)], crest[k], crest[k + 1], crest[Math.min(crest.length - 1, k + 2)]];
  const o = [cat(a[0], b[0], c[0], d[0], t - k), cat(a[1], b[1], c[1], d[1], t - k), 0];
  const q = Math.atan2(b[1] - c[1], b[0] - c[0]) + Math.PI / 2;
  anchors.mane.push(out(horse, o, [Math.cos(q), Math.sin(q), 0]));
}
const capF = cap;
for (let ring = 0; ring < 5; ring++) for (let i = 0; i <= 8; i++) {
  // rings from the parting down to the nape; 0 is the crown
  const up = [78, 52, 30, 8, -14][ring] * (Math.PI / 180);
  const round = ((i / 8) * [150, 130, 118, 100, 84][ring] - (ring ? 0 : 0)) * (Math.PI / 180);
  const d = [-Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round)];
  const a = out(capF, [0.012, 2.375, 0], d, 0.2);
  anchors.scalp.push({ p: a.p, w: [['rhead', 1]], d: d.map((v) => +v.toFixed(3)), ring, side: i });
}
// along the hairline, from the middle of the forehead down past the ear
const bare = field([blob(0.022, 2.396, 0, 0.107, 0.097, 0.085, 'rhead', 0.03), blob(0.03, 2.33, 0.07, 0.036, 0.06, 0.014, 'rhead', 0.03)]);
for (let i = 0; i <= 10; i++) {
  const a = (i / 10) * 112 * (Math.PI / 180);
  for (let r = 0.03; r < 0.13; r += 0.001) {
    const y = 2.33 + Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (bare(0.0, y, z) > 0) break;
    const p = out(bare, [0.0, y, z], [1, 0, 0], 0.2).p;
    if (Math.hypot((p[0] - 0.128) * 0.92, (y - 2.33) * 0.8, z * 0.86) > 0.0735) {
      anchors.scalp.push({ p, w: [['rhead', 1]], d: [0.35, +(Math.cos(a) * 0.9).toFixed(3), +(Math.sin(a) * 0.9).toFixed(3)], ring: 5, side: i });
      break;
    }
  }
}
for (const [x, y] of [[-0.81, 1.47], [-0.86, 1.445], [-0.9, 1.4], [-0.935, 1.345], [-0.95, 1.315]]) anchors.tail.push({ p: [x, y, 0], w: [['dock', 1]] });
anchors.eye = out(horse, [1.186, 1.927, 0], [0, 0, 1], 0.2).p;
anchors.nostril = out(horse, [1.425, 1.612, 0.03], [0.6, 0, 0.8], 0.2).p;
anchors.bit = out(horse, [1.305, 1.655, 0], [0, 0, 1], 0.2).p;
anchors.ear = out(horse, [1.0, 1.99, 0.035], [0.1, 0.98, 0.15], 0.2).p;
anchors.rnose = out(field(headPrims), [0.05, 2.322, 0], [1, 0, 0], 0.2).p;
console.log(JSON.stringify({ ...anchors, mane: anchors.mane.filter((_, i) => i % 8 === 0), scalp: anchors.scalp.length }));
const js = `// Generated by dev/mockups/horse/bake.cjs. Don't edit by hand.\nwindow.HORSE_MESH = ${JSON.stringify({ bones: BONES, anchors, parts })};\n`;
fs.writeFileSync(path.join(__dirname, 'mesh.js'), js);
console.log('mesh.js', (js.length / 1024) | 0, 'KB');
