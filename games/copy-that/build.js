// Copy That: a small mesh builder, and the models that every sector shares (scripts, terminals and
// the ten power-ups).
//
// Space: x across the lane, y up, z up the lane (three.js has that as -z, so the camera looks along
// it). Every corner carries a colour, how much it glows (0 to 1) and a limb number: 1 and 2 are
// legs and arms (signed: left or right), 3 is a wing, and 10 or more is a lamp that blinks in its
// own time.
(() => {
  const CT = (globalThis.CopyThat = globalThis.CopyThat || {});
  const TAU = Math.PI * 2;
  const rgb = (c) => (Array.isArray(c) ? c : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255));
  const mix = (a, b, t) => {
    const p = rgb(a);
    const q = rgb(b);
    return p.map((v, i) => v + (q[i] - v) * t);
  };

  // The colours of the player's own things: the same in every sector.
  const TONE = {
    paper: '#fbf3e4',
    paperDim: '#d6cfc0',
    ice: '#bfeadf',
    amber: '#e3b878',
    case: '#aab1a6',
    caseDark: '#6f7a74',
    metal: '#8b9793',
    dark: '#1b2927',
    gold: '#a8935a',
    green: '#86d9a8',
    red: '#e0705f',
  };

  class Build {
    constructor() {
      this.p = [];
      this.n = [];
      this.c = [];
      this.l = [];
      this.ix = [];
      this.root = new THREE.Matrix4();
      this.m = new THREE.Matrix4();
      this.r = new THREE.Matrix3();
      this.e = new THREE.Euler(0, 0, 0, 'YXZ');
      this.q = new THREE.Quaternion();
      this.a = new THREE.Vector3();
      this.b = new THREE.Vector3();
    }
    pose(x, y, z, ry, rx, rz, s, out) {
      this.q.setFromEuler(this.e.set(rx, ry, rz, 'YXZ'));
      return out.compose(this.a.set(x, y, -z), this.q, this.b.set(s, s, s));
    }
    /** Where the next shapes stand, on top of from(). */
    at(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
      this.pose(x, y, z, ry, rx, rz, s, this.m).premultiply(this.root);
      this.r.getNormalMatrix(this.m);
      return this;
    }
    /** Move the origin that at() works from. */
    from(x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) {
      this.pose(x, y, z, ry, rx, rz, s, this.root);
      return this.at();
    }
    v(p, n, col, glow, limb) {
      const a = this.a.set(p[0], p[1], p[2]).applyMatrix4(this.m);
      const b = this.b.set(n[0], n[1], n[2]).applyMatrix3(this.r).normalize();
      this.p.push(a.x, a.y, a.z);
      this.n.push(b.x, b.y, b.z);
      this.c.push(col[0], col[1], col[2], glow);
      this.l.push(limb);
      return this.l.length - 1;
    }
    /** Four corners, anticlockwise seen from outside. ns: a normal for each, for a rounded look. */
    quad(a, b, c, d, col, glow = 0, limb = 0, ns = null) {
      col = rgb(col);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const i = [a, b, c, d].map((q, k) => this.v(q, ns ? ns[k] : n, col, glow, limb));
      this.ix.push(i[0], i[1], i[2], i[0], i[2], i[3]);
      return this;
    }
    tri(a, b, c, col, glow = 0, limb = 0, ns = null) {
      col = rgb(col);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      this.ix.push(...[a, b, c].map((q, k) => this.v(q, ns ? ns[k] : n, col, glow, limb)));
      return this;
    }
    /** A box standing on y. o: ch (bevel on top), top (how much narrower the top is), glow, limb,
     * no (faces to leave out: f r b l t). */
    box(x, y, z, w, h, d, col, o = {}) {
      col = rgb(col);
      const { glow = 0, limb = 0, top = 1, ch = 0, no = '' } = o;
      const Z = -z;
      const X = w / 2;
      const D = d / 2;
      const y1 = y + h - ch;
      const k = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ];
      const f = (c, yy, s, r) => [x + c[0] * s, yy, Z + c[1] * r];
      for (let i = 0; i < 4; i++) {
        if (no.includes('frbl'[i])) continue;
        const a = k[i];
        const b = k[(i + 1) % 4];
        this.quad(f(a, y, X, D), f(b, y, X, D), f(b, y1, X * top, D * top), f(a, y1, X * top, D * top), col, glow, limb);
        if (ch)
          this.quad(f(a, y1, X * top, D * top), f(b, y1, X * top, D * top), f(b, y + h, X * top - ch, D * top - ch), f(a, y + h, X * top - ch, D * top - ch), col, glow, limb);
      }
      if (!no.includes('t')) this.quad(...k.map((c) => f(c, y + h, X * top - ch, D * top - ch)), col, glow, limb);
      return this;
    }
    /** A drum from y to y + h: radius r0 at the foot, r1 at the top, n sides. */
    drum(x, y, z, r0, r1, h, n, col, o = {}) {
      col = rgb(col);
      const { glow = 0, limb = 0, open = false } = o;
      const P = (i, r, yy) => [x + Math.sin((i / n) * TAU) * r, yy, -z + Math.cos((i / n) * TAU) * r];
      const N = (i) => [Math.sin((i / n) * TAU), (r0 - r1) / h, Math.cos((i / n) * TAU)];
      for (let i = 0; i < n; i++) {
        this.quad(P(i, r0, y), P(i + 1, r0, y), P(i + 1, r1, y + h), P(i, r1, y + h), col, glow, limb, [N(i), N(i + 1), N(i + 1), N(i)]);
        if (!open) this.tri(P(i, r1, y + h), P(i + 1, r1, y + h), [x, y + h, -z], col, glow, limb);
      }
      return this;
    }
    /** The top half of an egg; whole: all of it, with y at its middle. paint(u, v) and shine(u, v)
     * colour and light each facet. */
    dome(x, y, z, rx, ry, rz, nu, nv, col, o = {}) {
      const { glow = 0, limb = 0, paint, shine, whole } = o;
      const lo = whole ? -nv : 0;
      const P = (u, v) => {
        const a = (u / nu) * TAU;
        const b = (v / nv) * (Math.PI / 2);
        return [x + Math.sin(a) * Math.cos(b) * rx, y + Math.sin(b) * ry, -z + Math.cos(a) * Math.cos(b) * rz];
      };
      const N = (p) => [(p[0] - x) / rx / rx, (p[1] - y) / ry / ry, (p[2] + z) / rz / rz];
      for (let v = lo; v < nv; v++) {
        for (let u = 0; u < nu; u++) {
          const q = [P(u, v), P(u + 1, v), P(u + 1, v + 1), P(u, v + 1)];
          const c = paint ? paint(u, v) || col : col;
          const g = shine ? shine(u, v) : glow;
          if (v === nv - 1) this.tri(q[0], q[1], q[2], c, g, limb, q.slice(0, 3).map(N));
          else if (v === -nv) this.tri(q[0], q[2], q[3], c, g, limb, [q[0], q[2], q[3]].map(N));
          else this.quad(...q, c, g, limb, q.map(N));
        }
      }
      return this;
    }
    /** Part of a hoop standing up and facing the camera: radius R, thickness r, from a0 to a1. */
    hoop(x, y, z, R, r, a0, a1, n, m, col, o = {}) {
      const { glow = 0, limb = 0, flat = 1 } = o;
      const P = (i, j) => {
        const a = a0 + ((a1 - a0) * i) / n;
        const b = (j / m) * TAU;
        const q = R + Math.cos(b) * r;
        return [
          [x + Math.cos(a) * q, y + Math.sin(a) * q, -z + Math.sin(b) * r * flat],
          [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)],
        ];
      };
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < m; j++) {
          const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
          this.quad(
            ...q.map((e) => e[0]),
            col,
            glow,
            limb,
            q.map((e) => e[1]),
          );
        }
      }
      return this;
    }
    /** A flat shape cut from a sheet: points [x, y] anticlockwise, d thick, facing the camera.
     * It must be star-shaped around `mid`. rim: colour of the edge. */
    cut(pts, z, d, col, o = {}) {
      const { glow = 0, limb = 0, rim = col, rimGlow = glow, mid = [0, 0], back = false } = o;
      const F = -z + d / 2;
      const B = -z - d / 2;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        this.tri([a[0], a[1], F], [b[0], b[1], F], [mid[0], mid[1], F], col, glow, limb);
        if (back) this.tri([b[0], b[1], B], [a[0], a[1], B], [mid[0], mid[1], B], col, glow, limb);
        if (d) this.quad([a[0], a[1], B], [b[0], b[1], B], [b[0], b[1], F], [a[0], a[1], F], rim, rimGlow, limb);
      }
      return this;
    }
    /** A pole from one point to another ([x, y, z]), r0 thick at the start and r1 at the end. */
    pole(a, b, r0, r1, n, col, o = {}) {
      const { glow = 0, limb = 0 } = o;
      const A = new THREE.Vector3(a[0], a[1], -a[2]);
      const D = new THREE.Vector3(b[0], b[1], -b[2]).sub(A);
      const len = D.length() || 1;
      const u = D.clone().normalize();
      const s = new THREE.Vector3(0, 1, 0).cross(u);
      if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
      s.normalize();
      const w = u.clone().cross(s);
      const P = (i, t, r) => {
        const e = (i / n) * TAU;
        const d = [0, 1, 2].map((k) => s.getComponent(k) * Math.cos(e) + w.getComponent(k) * Math.sin(e));
        return [[0, 1, 2].map((k) => A.getComponent(k) + u.getComponent(k) * len * t + d[k] * r), d];
      };
      for (let i = 0; i < n; i++) {
        const q = [P(i, 0, r0), P(i + 1, 0, r0), P(i + 1, 1, r1), P(i, 1, r1)];
        this.quad(
          ...q.map((e) => e[0]),
          col,
          glow,
          limb,
          q.map((e) => e[1]),
        );
        if (r1 > 0.5)
          this.tri(
            q[3][0],
            q[2][0],
            [0, 1, 2].map((k) => A.getComponent(k) + D.getComponent(k)),
            col,
            glow,
            limb,
          );
      }
      return this;
    }
    get size() {
      return this.l.length;
    }
    done() {
      const g = new THREE.BufferGeometry();
      const F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
      g.setIndex(new THREE.BufferAttribute(this.l.length > 65535 ? new Uint32Array(this.ix) : new Uint16Array(this.ix), 1));
      g.setAttribute('position', F(this.p, 3));
      g.setAttribute('normal', F(this.n, 3));
      g.setAttribute('tone', F(this.c, 4));
      g.setAttribute('limb', F(this.l, 1));
      return g;
    }
    /** The same in blocks of floor, w wide and d deep, so that what is off the screen can be left
     * out. Corners of one face are always next to each other, so each face keeps its own. */
    blocks(w, d) {
      const by = new Map();
      for (let i = 0; i < this.ix.length; i += 3) {
        const [a, b, c] = [this.ix[i], this.ix[i + 1], this.ix[i + 2]];
        // a face of four corners is two triangles that start at the same corner
        const key = `${Math.floor(this.p[a * 3] / w)},${Math.floor(this.p[a * 3 + 2] / d)}`;
        if (!by.has(key)) by.set(key, { b: new Build(), at: new Map() });
        const e = by.get(key);
        for (const v of [a, b, c]) {
          if (!e.at.has(v)) {
            e.at.set(v, e.b.l.length);
            e.b.p.push(this.p[v * 3], this.p[v * 3 + 1], this.p[v * 3 + 2]);
            e.b.n.push(this.n[v * 3], this.n[v * 3 + 1], this.n[v * 3 + 2]);
            e.b.c.push(this.c[v * 4], this.c[v * 4 + 1], this.c[v * 4 + 2], this.c[v * 4 + 3]);
            e.b.l.push(this.l[v]);
          }
          e.b.ix.push(e.at.get(v));
        }
      }
      return [...by.values()].map((e) => e.b.done());
    }
  }

  /** Points of a rounded rectangle, anticlockwise from the bottom right. */
  function round(x, y, w, h, r, n = 4) {
    const out = [];
    for (const [cx, cy, a0] of [
      [x + w / 2 - r, y - h / 2 + r, -Math.PI / 2],
      [x + w / 2 - r, y + h / 2 - r, 0],
      [x - w / 2 + r, y + h / 2 - r, Math.PI / 2],
      [x - w / 2 + r, y - h / 2 + r, Math.PI],
    ]) {
      for (let i = 0; i <= n; i++) out.push([cx + Math.cos(a0 + ((i / n) * Math.PI) / 2) * r, cy + Math.sin(a0 + ((i / n) * Math.PI) / 2) * r]);
    }
    return out;
  }
  /** Points of a heart, about 2 * s wide. */
  function heart(s, n = 22) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * TAU;
      out.push([-(16 * Math.sin(t) ** 3 * s) / 16, ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s) / 16]);
    }
    return out;
  }

  // ============================================================ the scripts
  /** A figure folded out of one sheet, with a status light on its back. far: fewer corners. */
  function script(far) {
    const b = new Build();
    const P = TONE.paper;
    const D = TONE.paperDim;
    const slab = (pts, t, col) => {
      const f = (p) => [p[0], p[1], t];
      for (let i = 1; i < pts.length - 1; i++) b.tri(f(pts[0]), f(pts[i]), f(pts[i + 1]), col);
      for (let i = 1; i < pts.length; i++) {
        if (far && i !== pts.length / 2) continue;
        const p = pts[i];
        const q = pts[(i + 1) % pts.length];
        b.quad([p[0], p[1], -t], [q[0], q[1], -t], [q[0], q[1], t], [p[0], p[1], t], D);
      }
    };
    if (far) {
      slab(
        [
          [-2.7, 10],
          [2.7, 10],
          [5.4, 20.6],
          [-5.4, 20.6],
        ],
        0.7,
        P,
      );
      slab(
        [
          [-2.8, 21.8],
          [2.8, 21.8],
          [2.4, 28.6],
          [-2.4, 28.6],
        ],
        1.3,
        P,
      );
      b.quad([-1, 14.2, 0.9], [1, 14.2, 0.9], [1, 18.6, 0.9], [-1, 18.6, 0.9], TONE.ice, 0.95);
      for (const s of [-1, 1]) b.quad([s * 1.9 - 1, 0, 0], [s * 1.9 + 1, 0, 0], [s * 1.9 + 1, 10.6, 0], [s * 1.9 - 1, 10.6, 0], D, 0, s);
      return b.done();
    }
    slab(
      [
        [-2.7, 10],
        [2.7, 10],
        [4.9, 19.4],
        [3.6, 21],
        [-3.6, 21],
        [-4.9, 19.4],
      ],
      0.7,
      P,
    );
    slab(
      [
        [-1.9, 21.8],
        [1.9, 21.8],
        [3, 23.4],
        [3, 26.4],
        [1.5, 28.6],
        [-1.9, 28.6],
        [-3, 27.2],
        [-3, 23.4],
      ],
      1.3,
      P,
    );
    b.box(0, 14.2, -0.8, 2, 4.4, 0.5, TONE.ice, { glow: 0.95, no: 'blr' });
    b.box(0, 12.2, -0.8, 2, 0.9, 0.5, '#4a5654', { no: 'blr' });
    for (const s of [-1, 1]) {
      b.box(s * 1.9, 0, 0, 2, 10.6, 1.4, D, { limb: s, no: 'tb' });
      b.at(s * 4.7, 20, 0, 0, 0, s * 2.66);
      b.box(0, 0, 0, 1.6, 10.6, 1.3, D, { limb: -s * 2, no: 'b' });
      b.at();
    }
    return b.done();
  }

  // ============================================================ terminals and power-ups
  const { ice, amber, dark, metal, caseDark } = TONE;
  /** A terminal, screen to the camera, about 24 across. */
  function terminal(b) {
    b.box(0, 0, 3, 22, 3, 16, caseDark);
    b.box(0, 3, 4, 24, 20, 15, TONE.case, { ch: 2.4 });
    b.box(0, 6, 13, 16, 13, 6, caseDark, { ch: 2 });
    b.box(0, 5.6, -3.7, 20, 14.4, 0.8, '#0d1a19', { no: 'b' });
    b.quad([-6.4, 15.4, 4.4], [-2.8, 12.9, 4.4], [-2.8, 14.5, 4.4], [-6.4, 17.4, 4.4], ice, 1);
    b.quad([-6.4, 9.8, 4.4], [-2.8, 12.5, 4.4], [-2.8, 14.1, 4.4], [-6.4, 11.4, 4.4], ice, 1);
    b.quad([-0.6, 9.2, 4.4], [5.6, 9.2, 4.4], [5.6, 11.2, 4.4], [-0.6, 11.2, 4.4], ice, 1);
    b.box(0, 0, -11, 23, 3, 9, TONE.case, { ch: 1 });
    b.box(0, 3, -11, 19, 0.5, 6, '#59655f', { no: 'b' });
  }
  /** A tri-core: three lit cores on one board. */
  function tricore(b) {
    b.box(0, 0, 0, 33, 5, 25, '#22302f', { ch: 1.2 });
    b.box(0, 5, 0, 30, 7, 21, caseDark, { ch: 1.6 });
    for (let i = -1; i < 2; i++) {
      b.drum(i * 9.4, 12, 0, 4.2, 4.2, 11, 10, '#2b3b39', { open: true });
      b.drum(i * 9.4, 14, 0, 4.5, 4.5, 6.6, 10, ice, { glow: 0.9, open: true });
      b.drum(i * 9.4, 23, 0, 4.6, 3.6, 2.4, 10, TONE.case);
    }
    b.box(0, 6.6, -10.8, 26, 2.4, 0.8, ice, { glow: 0.85, no: 'b' });
  }
  /** What each column sells: about 60 across, standing at the head of its channel. */
  const WARE = {
    terminal: (b) => terminal(b.at(0, 0, 2, 0, 0, 0, 2.1)),
    tricore: (b) => tricore(b.at(0, 0, 0, 0, 0, 0, 1.75)),
    overclock(b) {
      b.box(0, 0, 0, 52, 5, 52, '#1c3a33', { ch: 1.5 });
      b.box(0, 5, 0, 40, 6, 40, metal, { ch: 2 });
      for (let i = 0; i < 7; i++) b.box(-18 + i * 6, 11, 0, 2.2, 20, 36, i % 2 ? '#d58a52' : '#e8a062', { glow: 0.28 });
      b.drum(0, 31, 0, 21, 21, 6, 20, dark);
      for (let i = 0; i < 6; i++) {
        b.at(0, 37.4, 0, (i / 6) * TAU);
        b.quad([4, 0, 5], [18, 0.5, 6], [18, 2.5, -4], [4, 2, -4], '#f0b06a', 0.5);
      }
    },
    debugger(b) {
      b.drum(0, 0, 0, 22, 18, 9, 14, dark);
      b.drum(0, 9, 0, 9, 8, 9, 10, metal);
      b.box(0, 18, -2, 30, 17, 32, TONE.case, { ch: 4 });
      for (const s of [-1, 1]) {
        b.pole([s * 9, 27, 12], [s * 9, 30, 44], 3.4, 3, 8, caseDark);
        b.pole([s * 9, 30, 42], [s * 9, 30.4, 46], 4.4, 4.4, 8, amber, { glow: 0.8 });
      }
      b.box(0, 24, -18.4, 17, 5, 1, TONE.red, { glow: 0.95, no: 'b' });
      b.box(9, 35, 4, 2, 12, 2, metal);
      b.drum(9, 47, 4, 2.6, 2.6, 3, 8, TONE.red, { glow: 1 });
    },
    ram(b) {
      b.at(0, 9, 0, 0.55, -0.34);
      b.box(0, 0, 0, 62, 36, 4, '#1f5344');
      b.box(0, -5, 0, 56, 5, 3, TONE.gold);
      for (let i = 0; i < 4; i++) b.box(-22 + i * 14.6, 10, -3, 11, 19, 2.4, '#141d1c');
      b.box(0, 36, 0, 62, 3, 5, ice, { glow: 0.85 });
    },
    miner(b) {
      for (const s of [-1, 1]) for (const e of [-1, 1]) b.box(s * 26, 0, e * 17, 3, 38, 3, metal);
      for (const e of [-1, 1]) for (const y of [2, 35]) b.box(0, y, e * 17, 52, 3, 3, metal);
      for (let i = 0; i < 3; i++) {
        const x = -16 + i * 16;
        b.box(x, 6, 0, 13, 27, 26, '#27343a', { ch: 1.5 });
        b.at(x, 19, -13.6, 0, Math.PI / 2);
        b.drum(0, 0, 0, 5.4, 5.4, 1, 12, amber, { glow: 0.65 });
        b.drum(0, 1, 0, 2, 2, 0.6, 8, dark);
        b.at();
      }
      for (let i = 0; i < 4; i++) b.drum(-14 + i * 0.7, 38 + i * 4, 0, 9, 9, 3.4, 14, i % 2 ? '#a18f58' : '#d2b96f');
      for (let i = 0; i < 2; i++) b.drum(13, 38 + i * 4, 2, 9, 9, 3.4, 14, i % 2 ? '#a18f58' : '#d2b96f');
    },
    throttle(b) {
      b.box(0, 0, 4, 40, 6, 22, dark, { ch: 2 });
      b.at(0, 30, 2, 0, Math.PI / 2 - 0.35);
      b.drum(0, 0, 0, 27, 27, 5, 24, TONE.case);
      b.drum(0, 5, 0, 23.5, 23.5, 0.6, 24, '#101b1c');
      b.at(0, 30, 2, 0, -0.35);
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * (1.16 - (i / 8) * 1.32);
        b.at(Math.cos(a) * 18, 30 + Math.sin(a) * 17, -5 + Math.sin(a) * -6, 0, -0.35, a - Math.PI / 2);
        b.box(0, -2.4, -1.4, 2.4, 5, 0.6, i < 3 ? '#8fd3ff' : '#55686a', { glow: i < 3 ? 1 : 0, no: 'b' });
      }
      b.at(0, 30, -6, 0, -0.35, 1.05);
      b.box(0, -2, 0, 2.8, 18, 1.2, '#8fd3ff', { glow: 0.9 });
    },
    patch(b) {
      const strip = (rz, y) => {
        b.at(0, 22, 0, 0, -1.02, rz);
        b.cut(round(0, 0, 62, 20, 9), y, 4, '#e6b58e', { rim: '#b78561' });
        for (const s of [-1, 1])
          for (const [x, q] of [
            [17, 4],
            [17, -4],
            [23, 4],
            [23, -4],
          ])
            b.box(s * x, q - 1, y - 2.2, 2, 2, 0.6, '#a87551', { no: 'b' });
      };
      strip(0.75, 0);
      strip(-0.75, -4);
      b.at(0, 22, -8, 0, -1.02);
      b.box(0, -8, 0, 16, 16, 3, '#f3e6d6');
      b.box(0, -6, -2, 4, 12, 1, TONE.green, { glow: 1 });
      b.box(0, -2, -2, 12, 4, 1, TONE.green, { glow: 1 });
    },
    lock(b) {
      b.box(0, 0, 0, 42, 32, 20, '#c6a15a', { ch: 4 });
      b.hoop(0, 30, 0, 13, 4, 0, Math.PI, 12, 8, metal);
      b.box(0, 14, -10.2, 8, 8, 1, dark);
      b.box(0, 7, -10.2, 4, 8, 1, dark);
      b.box(0, 26, -10.2, 26, 2, 1, amber, { glow: 0.8 });
    },
    bomb(b) {
      b.dome(0, 24, 0, 23, 23, 23, 16, 5, '#262b33', { whole: true });
      b.drum(0, 45, 0, 7, 7, 6, 12, metal);
      b.pole([0, 50, 0], [8, 60, 3], 1.6, 1.4, 6, '#a58d68');
      b.dome(9, 62, 3, 4, 4, 4, 8, 3, '#ffb347', { whole: true, glow: 1 });
      b.box(0, 17, -21, 25, 13, 4, '#11181a', { ch: 1 });
      for (let i = 0; i < 4; i++) b.box(-8.4 + i * 5.6, 20, -23.2, 3.4, 7, 0.6, TONE.red, { glow: 1, limb: 300 + i, no: 'b' });
    },
  };

  Object.assign(CT, { Build, rgb, mix, TONE, round, heart, models: { script, terminal, tricore, WARE } });
})();
