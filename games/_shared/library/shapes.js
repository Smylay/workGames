// The asset library: 3D shapes. A mesh builder that needs no engine: it makes plain arrays of corners and triangles, which
// three.js.js (beside this file) turns into geometry. No page code, so it also runs in Node. Needs core.js.
//
//   const S = L.shapes;
//   const m = S.box([2, 1, 1], { colour: '#a86' });          // every shape is centred on x and z and stands on y = 0
//   m.add(S.cone(0.6, 1.2, { colour: '#5a3' }), { at: [0, 1, 0] });   // so stacking is adding heights
//   m.flat();                                                // faceted, for a low-poly look
//   const geo = L.three.geometry(THREE, m);
//
// Units are metres, y is up, and a thing that has a front faces +z. Colours are '#rrggbb' and are stored per corner, so
// one material draws a whole scene. Faces wind counter-clockwise seen from outside (three.js's front side).
// A transform t is { at: [x, y, z], rot: [x, y, z] (radians: about x, then z, then y), turn: (about y), scale: n or [x, y, z] }.
// UVs: metres on flat faces (box, plane, extrude), so a texture tiles at the same size everywhere; on round things u goes
// 0 to 1 around and v is metres along.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;
  const { TAU } = L;
  const unit = (c) => (Array.isArray(c) ? (c.some((v) => v > 1) ? c.map((v) => v / 255) : c) : L.colour.unit(c));

  // ---------------------------------------------------------------- transforms
  function matrix(t = {}) {
    const s = t.scale === undefined ? [1, 1, 1] : typeof t.scale === 'number' ? [t.scale, t.scale, t.scale] : t.scale;
    const [rx, ry0, rz] = t.rot || [0, 0, 0];
    const ry = ry0 + (t.turn || 0);
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
    // R = Ry * Rz * Rx: about x first, then z, then y.
    const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
    const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
    const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    const mul = (a, b) => {
      const o = new Array(9);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
      return o;
    };
    const R = mul(Ry, mul(Rz, Rx));
    const at = t.at || [0, 0, 0];
    return {
      point(x, y, z) {
        x *= s[0];
        y *= s[1];
        z *= s[2];
        return [R[0] * x + R[1] * y + R[2] * z + at[0], R[3] * x + R[4] * y + R[5] * z + at[1], R[6] * x + R[7] * y + R[8] * z + at[2]];
      },
      normal(x, y, z) {
        x /= s[0];
        y /= s[1];
        z /= s[2];
        const n = [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z];
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        return [n[0] / l, n[1] / l, n[2] / l];
      },
      flips: s[0] * s[1] * s[2] < 0,
    };
  }

  // ---------------------------------------------------------------- the mesh
  class Mesh {
    constructor() {
      this.pos = [];
      this.nor = [];
      this.col = [];
      this.uv = [];
      this.idx = [];
      this.colour = [1, 1, 1];
    }
    get vertices() {
      return this.pos.length / 3;
    }
    get triangles() {
      return this.idx.length / 3;
    }
    /** Add a corner and return its number. c: a colour, or the mesh's current one (m.colour = …). */
    vert(x, y, z, nx = 0, ny = 1, nz = 0, u = 0, v = 0, c = this.colour) {
      const k = unit(c);
      this.pos.push(x, y, z);
      this.nor.push(nx, ny, nz);
      this.uv.push(u, v);
      this.col.push(k[0], k[1], k[2]);
      return this.vertices - 1;
    }
    tri(a, b, c) {
      this.idx.push(a, b, c);
      return this;
    }
    /** Four corners counter-clockwise seen from outside. */
    quad(a, b, c, d) {
      this.idx.push(a, b, c, a, c, d);
      return this;
    }
    /** Copy another mesh in, moved by transform t. Parts and anchors come along, moved too. */
    add(other, t) {
      const M = matrix(t);
      const base = this.vertices;
      const o = other;
      for (let i = 0; i < o.vertices; i++) {
        const p = M.point(o.pos[i * 3], o.pos[i * 3 + 1], o.pos[i * 3 + 2]);
        const n = M.normal(o.nor[i * 3], o.nor[i * 3 + 1], o.nor[i * 3 + 2]);
        this.pos.push(p[0], p[1], p[2]);
        this.nor.push(n[0], n[1], n[2]);
      }
      this.uv.push(...o.uv);
      this.col.push(...o.col);
      for (let i = 0; i < o.idx.length; i += 3) {
        const [a, b, c] = [o.idx[i] + base, o.idx[i + 1] + base, o.idx[i + 2] + base];
        if (M.flips) this.idx.push(a, c, b);
        else this.idx.push(a, b, c);
      }
      if (o.parts) {
        this.parts = this.parts || {};
        for (const [name, part] of Object.entries(o.parts)) this.parts[name] = { mesh: new Mesh().add(part.mesh, t), pivot: M.point(...part.pivot) };
      }
      if (o.anchors) {
        this.anchors = this.anchors || {};
        for (const [name, a] of Object.entries(o.anchors)) this.anchors[name] = M.point(...a);
      }
      return this;
    }
    /** Move, turn or scale this mesh where it is. */
    transform(t) {
      const copy = this.clone();
      this.pos.length = this.nor.length = this.uv.length = this.col.length = this.idx.length = 0;
      delete this.parts;
      delete this.anchors;
      return this.add(copy, t);
    }
    /** Recolour every corner: a colour, or fn(x, y, z, nx, ny, nz, old [r, g, b] 0 to 1) returning a colour. */
    paint(c) {
      for (let i = 0; i < this.vertices; i++) {
        const k = typeof c === 'function' ? c(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2], this.nor[i * 3], this.nor[i * 3 + 1], this.nor[i * 3 + 2], this.col.slice(i * 3, i * 3 + 3)) : c;
        const u = unit(k);
        this.col[i * 3] = u[0];
        this.col[i * 3 + 1] = u[1];
        this.col[i * 3 + 2] = u[2];
      }
      return this;
    }
    /** Faceted: every triangle gets its own corners and a flat normal. The low-poly look. Triangles with no area go. */
    flat() {
      const { pos, uv, col, idx } = this;
      const P = [];
      const N = [];
      const U = [];
      const C = [];
      for (let i = 0; i < idx.length; i += 3) {
        const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
        const raw = faceNormal(pos, a, b, c, false);
        if (Math.hypot(raw[0], raw[1], raw[2]) < 1e-12) continue; // no area: a tip or a seam, nothing to draw
        const n = faceNormal(pos, a, b, c);
        for (const v of [a, b, c]) {
          P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
          N.push(...n);
          U.push(uv[v * 2], uv[v * 2 + 1]);
          C.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]);
        }
      }
      this.pos = P;
      this.nor = N;
      this.uv = U;
      this.col = C;
      this.idx = Array.from({ length: P.length / 3 }, (_, i) => i);
      return this;
    }
    /** Smooth normals, averaged over every corner at the same place (so seams don't show). */
    smooth() {
      const key = (i) => `${Math.round(this.pos[i * 3] * 1e4)},${Math.round(this.pos[i * 3 + 1] * 1e4)},${Math.round(this.pos[i * 3 + 2] * 1e4)}`;
      const sum = new Map();
      const { idx, pos } = this;
      for (let i = 0; i < idx.length; i += 3) {
        const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
        const n = faceNormal(pos, a, b, c, false);
        for (const v of [a, b, c]) {
          const k = key(v);
          const s = sum.get(k) || [0, 0, 0];
          s[0] += n[0];
          s[1] += n[1];
          s[2] += n[2];
          sum.set(k, s);
        }
      }
      for (let i = 0; i < this.vertices; i++) {
        const s = sum.get(key(i));
        if (!s) continue;
        const l = Math.hypot(s[0], s[1], s[2]) || 1;
        this.nor[i * 3] = s[0] / l;
        this.nor[i * 3 + 1] = s[1] / l;
        this.nor[i * 3 + 2] = s[2] / l;
      }
      return this;
    }
    /** { min: [x, y, z], max, size } of the corners, parts included. */
    bounds() {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      const take = (m) => {
        for (let i = 0; i < m.pos.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], m.pos[i + k]);
            max[k] = Math.max(max[k], m.pos[i + k]);
          }
        }
      };
      take(this);
      if (this.parts) for (const p of Object.values(this.parts)) take(p.mesh);
      return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
    }
    /** Move it so that it is centred on x and z and stands on y = 0. */
    stand() {
      const b = this.bounds();
      return this.transform({ at: [-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2] });
    }
    clone() {
      const m = new Mesh();
      m.pos = this.pos.slice();
      m.nor = this.nor.slice();
      m.uv = this.uv.slice();
      m.col = this.col.slice();
      m.idx = this.idx.slice();
      m.colour = this.colour;
      if (this.parts) m.parts = Object.fromEntries(Object.entries(this.parts).map(([k, p]) => [k, { mesh: p.mesh.clone(), pivot: p.pivot.slice() }]));
      if (this.anchors) m.anchors = Object.fromEntries(Object.entries(this.anchors).map(([k, a]) => [k, a.slice()]));
      return m;
    }
    /** Give this mesh a moving part: a mesh that turns about `pivot`. The adapter makes it its own object. */
    part(name, mesh, pivot) {
      this.parts = this.parts || {};
      this.parts[name] = { mesh, pivot: pivot.slice() };
      return this;
    }
    /** Name a point of the mesh: where a light hangs, where a gun fires from, where a rider sits. */
    anchor(name, point) {
      this.anchors = this.anchors || {};
      this.anchors[name] = point.slice();
      return this;
    }
  }

  function faceNormal(pos, a, b, c, normalise = true) {
    const ux = pos[b * 3] - pos[a * 3];
    const uy = pos[b * 3 + 1] - pos[a * 3 + 1];
    const uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3];
    const vy = pos[c * 3 + 1] - pos[a * 3 + 1];
    const vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (!normalise) return n;
    const l = Math.hypot(n[0], n[1], n[2]);
    return l ? [n[0] / l, n[1] / l, n[2] / l] : [0, 1, 0];
  }

  const mesh = () => new Mesh();
  const colourOf = (o, fallback = '#ffffff') => (o && o.colour) || fallback;

  // ---------------------------------------------------------------- shapes
  /** A box [w, h, d]. o: { colour, top: colour of the top face, bottom }. */
  function box([w, h, d], o = {}) {
    const m = mesh();
    const [x, z] = [w / 2, d / 2];
    const side = colourOf(o);
    // face: normal, then four corners counter-clockwise from outside, and the two axes its UVs follow
    const faces = [
      [[0, 0, 1], [[-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z]], side, 0, 1],
      [[0, 0, -1], [[x, 0, -z], [-x, 0, -z], [-x, h, -z], [x, h, -z]], side, 0, 1],
      [[1, 0, 0], [[x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z]], side, 2, 1],
      [[-1, 0, 0], [[-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z]], side, 2, 1],
      [[0, 1, 0], [[-x, h, z], [x, h, z], [x, h, -z], [-x, h, -z]], o.top || side, 0, 2],
      [[0, -1, 0], [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]], o.bottom || side, 0, 2],
    ];
    for (const [n, corners, c, ua, va] of faces) {
      const ids = corners.map((p) => m.vert(p[0], p[1], p[2], n[0], n[1], n[2], p[ua], p[va], c));
      m.quad(...ids);
    }
    return m;
  }

  /** A cylinder, or a cone when rTop is 0. o: { sides: 12, caps: true, colour, top: colour of the top cap }. */
  function cylinder(rBottom, rTop, h, o = {}) {
    const m = mesh();
    const sides = o.sides || 12;
    const c = colourOf(o);
    const slope = (rBottom - rTop) / h;
    const ny = slope / Math.hypot(1, slope);
    const nr = 1 / Math.hypot(1, slope);
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU;
      const a1 = ((i + 1) / sides) * TAU;
      const am = (a0 + a1) / 2;
      const p = (a, r, y, u) => m.vert(Math.sin(a) * r, y, Math.cos(a) * r, Math.sin(a) * nr, ny, Math.cos(a) * nr, u, y, c);
      if (rTop > 0) {
        m.quad(p(a0, rBottom, 0, i / sides), p(a1, rBottom, 0, (i + 1) / sides), p(a1, rTop, h, (i + 1) / sides), p(a0, rTop, h, i / sides));
      } else {
        // a cone: its tip gets one corner per side, so each face can have its own normal there
        m.tri(p(a0, rBottom, 0, i / sides), p(a1, rBottom, 0, (i + 1) / sides), m.vert(0, h, 0, Math.sin(am) * nr, ny, Math.cos(am) * nr, (i + 0.5) / sides, h, c));
      }
    }
    if (o.caps !== false) {
      const cap = (r, y, up, col) => {
        if (r <= 0) return;
        const mid = m.vert(0, y, 0, 0, up, 0, 0, 0, col);
        const ring = [];
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * TAU;
          ring.push(m.vert(Math.sin(a) * r, y, Math.cos(a) * r, 0, up, 0, Math.sin(a) * r, Math.cos(a) * r, col));
        }
        for (let i = 0; i < sides; i++) {
          const [a, b] = [ring[i], ring[(i + 1) % sides]];
          if (up > 0) m.tri(mid, a, b);
          else m.tri(mid, b, a);
        }
      };
      cap(rBottom, 0, -1, o.bottom || c);
      cap(rTop, h, 1, o.top || c);
    }
    return m;
  }

  /** A cone: cylinder(r, 0, h). */
  const cone = (r, h, o = {}) => cylinder(r, 0, h, o);

  /** A ball of radius r, from y = 0 to 2r. o: { segments: 16, rings: 10, colour }. */
  function sphere(r, o = {}) {
    const m = mesh();
    const segs = o.segments || 16;
    const rings = o.rings || 10;
    const c = colourOf(o);
    const ids = [];
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const phi = t * Math.PI;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * TAU;
        const n = [Math.sin(phi) * Math.sin(a), -Math.cos(phi), Math.sin(phi) * Math.cos(a)];
        ids.push(m.vert(n[0] * r, r + n[1] * r, n[2] * r, n[0], n[1], n[2], i / segs, t * Math.PI * r, c));
      }
    }
    const at = (i, j) => ids[j * (segs + 1) + i];
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < segs; i++) {
        if (j > 0) m.tri(at(i, j), at(i + 1, j), at(i + 1, j + 1));
        if (j < rings - 1) m.tri(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
    return m;
  }

  /** A geodesic ball, from y = 0 to 2r: even triangles, good for rocks and low-poly leaves. o: { detail: 1 (0 to 4), colour }. */
  function ico(r, o = {}) {
    const t = (1 + Math.sqrt(5)) / 2;
    let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    V = V.map((v) => {
      const l = Math.hypot(...v);
      return v.map((k) => k / l);
    });
    for (let d = 0; d < Math.min(4, o.detail === undefined ? 1 : o.detail); d++) {
      const cache = new Map();
      const midpoint = (a, b) => {
        const k = a < b ? `${a},${b}` : `${b},${a}`;
        if (!cache.has(k)) {
          const p = [0, 1, 2].map((i) => (V[a][i] + V[b][i]) / 2);
          const l = Math.hypot(...p);
          V.push(p.map((x) => x / l));
          cache.set(k, V.length - 1);
        }
        return cache.get(k);
      };
      const next = [];
      for (const [a, b, c] of F) {
        const [ab, bc, ca] = [midpoint(a, b), midpoint(b, c), midpoint(c, a)];
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      F = next;
    }
    const m = mesh();
    const c = colourOf(o);
    for (const v of V) m.vert(v[0] * r, r + v[1] * r, v[2] * r, v[0], v[1], v[2], 0.5 + Math.atan2(v[0], v[2]) / TAU, (v[1] + 1) * r, c);
    for (const [a, b, cc] of F) m.tri(a, b, cc);
    return m;
  }

  /**
   * A rock: a lumpy ball, flattened underneath, faceted. o: { seed, rough: 0.35 (how lumpy), squash: 0.75 (height over
   * width), cut: -0.35 (where the flat underside is, from -1 at the bottom to 1 at the top; -1 for none), detail: 1, colour }.
   */
  function rock(r, o = {}) {
    const n = L.noise(o.seed === undefined ? 1 : o.seed);
    const rough = o.rough === undefined ? 0.35 : o.rough;
    const squash = o.squash === undefined ? 0.75 : o.squash;
    const cut = o.cut === undefined ? -0.35 : o.cut;
    const m = ico(1, { detail: o.detail === undefined ? 1 : o.detail, colour: colourOf(o, '#8a8680') });
    for (let i = 0; i < m.vertices; i++) {
      const [x, y, z] = [m.pos[i * 3], m.pos[i * 3 + 1] - 1, m.pos[i * 3 + 2]];
      const k = 1 + (n.fbm3(x * 1.3 + 5, y * 1.3, z * 1.3, 3) - 0.5) * 2 * rough;
      m.pos[i * 3] = x * k * r;
      m.pos[i * 3 + 1] = Math.max(cut, y * k) * r * squash;
      m.pos[i * 3 + 2] = z * k * r;
    }
    return m.flat().stand();
  }

  /** A shape turned on a lathe: profile is [[radius, y], …] from the bottom up. o: { sides: 16, colour, flat }. */
  function lathe(profile, o = {}) {
    const m = mesh();
    const sides = o.sides || 16;
    const c = colourOf(o);
    const ids = [];
    let along = 0;
    profile.forEach(([r, y], j) => {
      if (j) along += Math.hypot(r - profile[j - 1][0], y - profile[j - 1][1]);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * TAU;
        ids.push(m.vert(Math.sin(a) * r, y, Math.cos(a) * r, Math.sin(a), 0, Math.cos(a), i / sides, along, c));
      }
    });
    const at = (i, j) => ids[j * (sides + 1) + i];
    for (let j = 0; j < profile.length - 1; j++) {
      for (let i = 0; i < sides; i++) {
        const lowFlat = profile[j][0] === 0;
        const highFlat = profile[j + 1][0] === 0;
        if (!lowFlat) m.tri(at(i, j), at(i + 1, j), at(i + 1, j + 1));
        if (!highFlat) m.tri(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
    m.smooth();
    return o.flat ? m.flat() : m;
  }

  /** Cut a flat polygon [[x, y], …] into triangles (ear clipping). Returns triples of indices. */
  function triangulate(points) {
    const n = points.length;
    if (n < 3) return [];
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [a, b] = [points[i], points[(i + 1) % n]];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const ring = [...Array(n).keys()];
    if (area < 0) ring.reverse();
    const out = [];
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
    let guard = 0;
    while (ring.length > 3 && guard++ < n * n) {
      let cut = false;
      for (let i = 0; i < ring.length; i++) {
        const [ia, ib, ic] = [ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]];
        const [a, b, c] = [points[ia], points[ib], points[ic]];
        if (cross(a, b, c) <= 1e-12) continue;
        if (ring.some((k) => k !== ia && k !== ib && k !== ic && inside(points[k], a, b, c))) continue;
        out.push([ia, ib, ic]);
        ring.splice(i, 1);
        cut = true;
        break;
      }
      if (!cut) break;
    }
    if (ring.length === 3) out.push(ring.slice());
    return out;
  }

  /**
   * A flat shape [[x, y], …] (y up, drawn standing on y = 0 if it should stand) pushed out `depth` along z, centred on
   * z = 0. Any simple polygon works, also a concave one such as an arch. o: { colour, side: colour of the edges }.
   */
  function extrude(shape, depth, o = {}) {
    const m = mesh();
    const c = colourOf(o);
    const side = o.side || c;
    const z = depth / 2;
    const tris = triangulate(shape);
    let area = 0;
    for (let i = 0; i < shape.length; i++) {
      const [a, b] = [shape[i], shape[(i + 1) % shape.length]];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const front = shape.map(([x, y]) => m.vert(x, y, z, 0, 0, 1, x, y, c));
    const back = shape.map(([x, y]) => m.vert(x, y, -z, 0, 0, -1, -x, y, c));
    for (const [a, b, cc] of tris) {
      m.tri(front[a], front[b], front[cc]);
      m.tri(back[a], back[cc], back[b]);
    }
    const ccw = area > 0;
    for (let i = 0; i < shape.length; i++) {
      const [a, b] = ccw ? [shape[i], shape[(i + 1) % shape.length]] : [shape[(i + 1) % shape.length], shape[i]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0];
      const v = (p, zz, u) => m.vert(p[0], p[1], zz, n[0], n[1], n[2], u, zz, side);
      m.quad(v(a, z, 0), v(a, -z, 0), v(b, -z, l), v(b, z, l));
    }
    return m;
  }

  /**
   * A tube along a path [[x, y, z], …]. radius: a number or fn(t from 0 to 1). o: { sides: 8, closed: false, caps: true, colour }.
   * Branches, pipes, ropes, hoses, tails, rails.
   */
  function tube(path, radius, o = {}) {
    const m = mesh();
    const sides = o.sides || 8;
    const c = colourOf(o);
    const rad = typeof radius === 'function' ? radius : () => radius;
    const n = path.length;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v) => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const tangents = path.map((p, i) => norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
    // parallel transport: the frame turns only as much as the path does, so the tube never twists
    let t0 = tangents[0];
    let up = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let nrm = norm(crossV(crossV(t0, up), t0));
    const frames = [];
    let along = 0;
    for (let i = 0; i < n; i++) {
      const t = tangents[i];
      if (i) {
        along += Math.hypot(...sub(path[i], path[i - 1]));
        const b = crossV(t0, t);
        const bl = Math.hypot(...b);
        if (bl > 1e-6) {
          const axis = b.map((k) => k / bl);
          const ang = Math.acos(Math.max(-1, Math.min(1, t0[0] * t[0] + t0[1] * t[1] + t0[2] * t[2])));
          const [ca, sa] = [Math.cos(ang), Math.sin(ang)];
          const d = axis[0] * nrm[0] + axis[1] * nrm[1] + axis[2] * nrm[2];
          const cr = crossV(axis, nrm);
          nrm = norm([0, 1, 2].map((k) => nrm[k] * ca + cr[k] * sa + axis[k] * d * (1 - ca)));
        }
        t0 = t;
      }
      frames.push({ n: nrm, b: crossV(t, nrm), along });
    }
    const ids = [];
    for (let i = 0; i < n; i++) {
      const p = path[i];
      const { n: fn, b, along: v } = frames[i];
      const r = rad(n > 1 ? i / (n - 1) : 0);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * TAU;
        const d = [0, 1, 2].map((j) => fn[j] * Math.cos(a) + b[j] * Math.sin(a));
        ids.push(m.vert(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r, d[0], d[1], d[2], k / sides, v, c));
      }
    }
    const at = (k, i) => ids[i * (sides + 1) + k];
    const rows = o.closed ? n : n - 1;
    for (let i = 0; i < rows; i++) {
      const j = (i + 1) % n;
      for (let k = 0; k < sides; k++) m.quad(at(k, i), at(k + 1, i), at(k + 1, j), at(k, j));
    }
    if (!o.closed && o.caps !== false) {
      for (const [i, sign] of [[0, -1], [n - 1, 1]]) {
        const t = tangents[i];
        if (rad(n > 1 ? i / (n - 1) : 0) <= 0) continue;
        const mid = m.vert(...path[i], t[0] * sign, t[1] * sign, t[2] * sign, 0.5, 0.5, c);
        const ring = [];
        for (let k = 0; k < sides; k++) ring.push(m.vert(m.pos[at(k, i) * 3], m.pos[at(k, i) * 3 + 1], m.pos[at(k, i) * 3 + 2], t[0] * sign, t[1] * sign, t[2] * sign, 0, 0, c));
        for (let k = 0; k < sides; k++) {
          const [a, b] = [ring[k], ring[(k + 1) % sides]];
          if (sign > 0) m.tri(mid, a, b);
          else m.tri(mid, b, a);
        }
      }
    }
    return m;
  }

  /**
   * A skin over rings of points: sections is [[[x, y, z], …], …], every ring with the same number of points, going round
   * the same way: counter-clockwise seen from beyond the last ring, looking back. Hulls, bodies, bottles that are not round. o: { closed: true (each ring closes on itself), caps: true, colour }.
   */
  function loft(sections, o = {}) {
    const m = mesh();
    const c = colourOf(o);
    const count = sections[0].length;
    const closed = o.closed !== false;
    const ids = sections.map((ring, j) => ring.map((p, i) => m.vert(p[0], p[1], p[2], 0, 1, 0, i / count, j, c)));
    const spans = closed ? count : count - 1;
    for (let j = 0; j < sections.length - 1; j++) {
      for (let i = 0; i < spans; i++) {
        const k = (i + 1) % count;
        m.quad(ids[j][i], ids[j][k], ids[j + 1][k], ids[j + 1][i]);
      }
    }
    m.smooth();
    if (closed && o.caps !== false) {
      // each end gets its own corners, so the cap is flat while the sides stay smooth
      for (const [j, flip] of [[0, true], [sections.length - 1, false]]) {
        const ring = sections[j];
        const nrm = [0, 0, 0];
        for (let i = 0; i < count; i++) {
          const [p, q] = [ring[i], ring[(i + 1) % count]];
          nrm[0] += (p[1] - q[1]) * (p[2] + q[2]);
          nrm[1] += (p[2] - q[2]) * (p[0] + q[0]);
          nrm[2] += (p[0] - q[0]) * (p[1] + q[1]);
        }
        const l = Math.hypot(...nrm) || 1;
        const n = nrm.map((k) => ((flip ? -1 : 1) * k) / l);
        const mid = [0, 1, 2].map((k) => ring.reduce((s, p) => s + p[k], 0) / count);
        const centre = m.vert(...mid, ...n, 0.5, 0.5, c);
        const rim = ring.map((p) => m.vert(p[0], p[1], p[2], ...n, 0, 0, c));
        for (let i = 0; i < count; i++) {
          const [a, b] = [rim[i], rim[(i + 1) % count]];
          if (flip) m.tri(centre, b, a);
          else m.tri(centre, a, b);
        }
      }
    }
    return o.flat ? m.flat() : m;
  }

  /**
   * Ground: a grid of w × d metres, centred, with height(x, z) giving y. o: { segments: 16 or [x, z], height, colour: a
   * colour or fn(x, y, z) → colour }. Its UVs are metres.
   */
  function plane(w, d, o = {}) {
    const m = mesh();
    const [sx, sz] = Array.isArray(o.segments) ? o.segments : [o.segments || 16, o.segments || 16];
    const hf = o.height || (() => 0);
    const cf = typeof o.colour === 'function' ? o.colour : null;
    const ids = [];
    for (let j = 0; j <= sz; j++) {
      for (let i = 0; i <= sx; i++) {
        const x = (i / sx - 0.5) * w;
        const z = (j / sz - 0.5) * d;
        const y = hf(x, z);
        ids.push(m.vert(x, y, z, 0, 1, 0, x, -z, cf ? cf(x, y, z) : colourOf(o)));
      }
    }
    const at = (i, j) => ids[j * (sx + 1) + i];
    for (let j = 0; j < sz; j++) for (let i = 0; i < sx; i++) m.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j));
    return m.smooth();
  }

  /** A ring lying flat: R from the middle to the middle of the tube, r the tube. From y = 0 to 2r. o: { sides: 8, rings: 24, colour }. */
  function torus(R, r, o = {}) {
    const m = mesh();
    const sides = o.sides || 8;
    const rings = o.rings || 24;
    const c = colourOf(o);
    const ids = [];
    for (let j = 0; j <= rings; j++) {
      const a = (j / rings) * TAU;
      for (let i = 0; i <= sides; i++) {
        const b = (i / sides) * TAU;
        const n = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
        ids.push(m.vert(Math.sin(a) * (R + r * Math.cos(b)), r + r * Math.sin(b), Math.cos(a) * (R + r * Math.cos(b)), n[0], n[1], n[2], j / rings, i / sides, c));
      }
    }
    const at = (i, j) => ids[j * (sides + 1) + i];
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) m.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
    return m;
  }

  /** Several meshes as one: join(a, b, [c, t], …) where [mesh, transform] places one. */
  function join(...items) {
    const m = mesh();
    for (const it of items) {
      if (Array.isArray(it)) m.add(it[0], it[1]);
      else m.add(it);
    }
    return m;
  }

  L.shapes = { Mesh, mesh, matrix, triangulate, box, cylinder, cone, sphere, ico, rock, lathe, extrude, tube, loft, plane, torus, join };
})();
