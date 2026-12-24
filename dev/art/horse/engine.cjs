// The modelling tools behind horse.cjs. Development only.
//
// Every shape is a "tube" (a row of points with a radius to the front, the back and the side) or a
// "blob" (an ellipsoid). They melt into each other, the surface is traced on a grid, and each point
// keeps the bones of the shapes nearest to it. All lengths are metres. Only the +z half is built.
'use strict';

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
/** fine: [axis, from, to, step] bands where the grid is closer, for a head or a hand. */
function mesh(F, lo, hi, step, { smooth = 14, rigid, fine = [], weights } = {}) {
  const axis = (n, a, b) => {
    const out = [];
    let v = a;
    while (v < b + step * 2) {
      out.push(v);
      const f = fine.find((q) => q[0] === n && v >= q[1] - 1e-9 && v < q[2]);
      v += f ? f[3] : step;
    }
    return out;
  };
  const gx = axis(0, lo[0] - step / 2, hi[0]);
  const gy = axis(1, lo[1] - step / 2, hi[1]);
  const gz = axis(2, 0, hi[2]);
  const [nx, ny, nz] = [gx.length, gy.length, gz.length];
  const at = (i, j, k) => (k * ny + j) * nx + i;
  const V = new Float32Array(nx * ny * nz);
  const X = (i) => gx[i];
  const Y = (j) => gy[j];
  const Zk = (k) => gz[k];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V[at(i, j, k)] = F(X(i), Y(j), Zk(k));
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
    pos.push([gx[i] + (sx / n) * (gx[i + 1] - gx[i]), gy[j] + (sy / n) * (gy[j + 1] - gy[j]), gz[k] + (sz / n) * (gz[k + 1] - gz[k])]);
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
  const tight = Math.min(step, ...fine.map((q) => q[3]));
  const e = tight * 0.35;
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
      const d = Math.max(-tight * 0.6, Math.min(tight * 0.6, F(...p) / Math.max(0.5, g[3])));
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
  let W = pos.map((p) => (rigid ? { [rigid]: 1 } : weights ? weights(...p) : weightsAt(F.prims, ...p)));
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

// ---------------------------------------------------------------- sheets and straps laid on a surface
// Cloth and leather laid on the horse: a sheet of points around the barrel, lifted off the coat.
function drape(horse, cols, rows, shape, lift, thick) {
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
    out.W.push(weightsAt(horse.prims, ...p));
    if (i && j) {
      const [a, b, c, d] = [(j - 1) * w + i - 1, (j - 1) * w + i, j * w + i, j * w + i - 1];
      out.tri.push(a, d, b, b, d, c);
    }
  }
  return out;
}
// Straps around the head: rays from the middle of the head out to the skin, in a tipped plane.
function strap(F, center, tip, width, from, to, n, lift, bone) {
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
        if (F(o[0] + dir[0] * m, o[1] + dir[1] * m, o[2] + dir[2] * m) < 0) lo = m;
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
const L = (a, b, t) => a + (b - a) * t;

module.exports = { cat, tube, blob, primDist, field, weightsAt, mesh, drape, strap, join, L };
