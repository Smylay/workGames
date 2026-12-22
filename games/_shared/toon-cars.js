// Cartoon vehicles shared by Apex Circuit and Fast Lane: two detailed player cars (mesh data in
// toon-cars-data.js, modelled by dev/models/toon-cars.py) and chunky traffic built here in code.
// Load after toon-cars-data.js. Everything faces -z with its origin on the ground, mid-footprint.
//
//   const cars = WorkGames.toonCars(THREE);
//   cars.hero('gt', { paint: '#e01b2a' })            -> { body, glow, front, rear, axles }
//   cars.traffic('van', { w: 2, l: 5.4 }, '#fff')    -> { solid, glow, ind, arrow }
//
// The geometries carry vertex colours and flat normals, ready for the materials in ink.js.
// Traffic keeps to the w × l footprint it is given, because the games use that for collisions; the
// exaggeration is in the shapes. CHUNK sets how far it goes: 0 is ordinary, 1 is full cartoon.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});
  const CHUNK = 1;
  const mixN = (a, b) => a + (b - a) * CHUNK;

  WG.toonCars = function (THREE) {
    const rgb = (c) => {
      const k = new THREE.Color(c);
      return [k.r, k.g, k.b];
    };
    const tint = (c, f) => c.map((v) => Math.max(0, Math.min(1, v * f)));

    // ---------------------------------------------------------------- player cars
    const bytes = (b64) => {
      const s = atob(b64);
      const a = new Uint8Array(s.length);
      for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
      return a.buffer;
    };
    function decode(part, colors, pick) {
      const p = new Int16Array(bytes(part.p));
      const n = new Int8Array(bytes(part.n));
      const m = new Uint8Array(bytes(part.m));
      const P = [];
      const N = [];
      const Q = [];
      for (let t = 0; t < part.tris; t++) {
        const c = colors[m[t]];
        if (!pick(m[t])) continue;
        const l = Math.hypot(n[t * 3], n[t * 3 + 1], n[t * 3 + 2]) || 1;
        for (let v = 0; v < 3; v++) {
          const i = (t * 3 + v) * 3;
          P.push(p[i] / 1000, p[i + 1] / 1000, p[i + 2] / 1000);
          N.push(n[t * 3] / l, n[t * 3 + 1] / l, n[t * 3 + 2] / l);
          Q.push(c[0], c[1], c[2]);
        }
      }
      return geo(P, N, Q);
    }
    function geo(P, N, Q) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(Q, 3));
      g.computeBoundingSphere();
      return g;
    }
    function hero(kind, colors = {}) {
      const data = WG.toonCarData;
      const d = data[kind];
      const set = { paint: '#e01b2a', glass: '#1d2a4a', trim: '#1c1a22', tyre: '#17161c', rim: '#e9e6f0', head: '#fff6d0', tail: '#ff2a35', accent: '#ffc21a', metal: '#b9bcc8', stripe: '#ffffff', ...colors };
      const table = data.mats.map((m) => rgb(set[m]));
      const lamp = [data.mats.indexOf('head'), data.mats.indexOf('tail')];
      const solid = (m) => !lamp.includes(m);
      return {
        body: decode(d.body, table, solid),
        glow: decode(d.body, table, (m) => lamp.includes(m)),
        front: decode(d.front, table, solid),
        rear: decode(d.rear, table, solid),
        axles: d.axles,
      };
    }

    // ---------------------------------------------------------------- traffic
    const K = {
      glass: rgb('#2a3c63'), shine: rgb('#8fb4e0'), tyre: rgb('#1a1920'), hub: rgb('#d5d8e2'), trim: rgb('#2b2a33'), black: rgb('#16151b'), chassis: rgb('#33323c'),
      plateR: rgb('#ffc928'), plateF: rgb('#f6f4ec'), tail: rgb('#ff2a35'), head: rgb('#fff6d0'), amber: rgb('#ffa31a'), cream: rgb('#fbf0d6'), chrome: rgb('#c3cad8'), white: rgb('#fbfaf6'), orange: rgb('#ff8a1c'), red: rgb('#e0262e'),
    };
    /** Collects flat-shaded triangles. `solid` is lit, `glow` holds the lamps. */
    function maker() {
      const B = { solid: { p: [], n: [], c: [] }, glow: { p: [], n: [], c: [] }, dz: 0 };
      const tri = (key, a, b, c, col) => {
        const k = B[key];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(...n);
        if (l < 1e-9) return;
        for (const q of [a, b, c]) {
          k.p.push(q[0], q[1], q[2] + B.dz);
          k.n.push(n[0] / l, n[1] / l, n[2] / l);
          k.c.push(col[0], col[1], col[2]);
        }
      };
      const quad = (key, a, b, c, d, col) => {
        tri(key, a, b, c, col);
        tri(key, a, c, d, col);
      };
      /** A box whose top may be smaller than its bottom: bottom z0..z1 half width w, top likewise. */
      const wedge = (y0, y1, z0, z1, w, z2, z3, w2, col, { x = 0, top = true, bottom = false, key = 'solid' } = {}) => {
        const b = [[x - w, y0, z0], [x + w, y0, z0], [x + w, y0, z1], [x - w, y0, z1]];
        const t = [[x - w2, y1, z2], [x + w2, y1, z2], [x + w2, y1, z3], [x - w2, y1, z3]];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          quad(key, b[j], b[i], t[i], t[j], col);
        }
        if (top) quad(key, t[3], t[2], t[1], t[0], col);
        if (bottom) quad(key, b[0], b[1], b[2], b[3], col);
      };
      const box = (x, y, z, sx, sy, sz, col, key = 'solid') => wedge(y - sy / 2, y + sy / 2, z - sz / 2, z + sz / 2, sx / 2, z - sz / 2, z + sz / 2, sx / 2, col, { x, bottom: true, key });
      /** Extrude a side view, a list of [z, y] running nose, roof, tail, underside. */
      const slab = (pts, w, col, inset = 0) => {
        let area = 0;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          area += a[0] * b[1] - b[0] * a[1];
        }
        const P = area > 0 ? pts : [...pts].reverse();
        const ys = P.map((q) => q[1]);
        const lo = Math.min(...ys);
        const hi = Math.max(...ys);
        const wx = (y) => w - inset * ((y - lo) / (hi - lo || 1));
        const faces = THREE.ShapeUtils.triangulateShape(P.map((q) => new THREE.Vector2(q[0], q[1])), []);
        for (const [i, j, k] of faces) {
          const at = (q, s) => [s * wx(q[1]), q[1], q[0]];
          tri('solid', at(P[i], -1), at(P[j], -1), at(P[k], -1), col);
          tri('solid', at(P[k], 1), at(P[j], 1), at(P[i], 1), col);
        }
        for (let i = 0; i < P.length; i++) {
          const a = P[i];
          const b = P[(i + 1) % P.length];
          quad('solid', [-wx(a[1]), a[1], a[0]], [wx(a[1]), a[1], a[0]], [wx(b[1]), b[1], b[0]], [-wx(b[1]), b[1], b[0]], col);
        }
      };
      /** Points of a half circle over a wheel at z, from its front edge to its back (for undersides). */
      const archPts = (z, r, yc, y0, n = 8) => {
        const a0 = Math.asin(Math.max(-1, Math.min(1, (y0 - yc) / r)));
        return Array.from({ length: n + 1 }, (_, i) => {
          const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / n;
          return [z + Math.cos(a) * r, yc + Math.sin(a) * r];
        });
      };
      /** A swollen wheel arch on both sides. */
      const flare = (z, yc, r0, r1, x0, x1, y0, col, n = 8) => {
        const a0 = Math.asin(Math.max(-1, Math.min(1, (y0 - yc) / r1)));
        const at = (i, r, x) => {
          const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / n;
          return [x, yc + Math.sin(a) * r, z + Math.cos(a) * r];
        };
        for (const s of [-1, 1]) {
          const q = (a, b, c, d) => (s > 0 ? quad('solid', a, b, c, d, col) : quad('solid', d, c, b, a, col));
          for (let i = 0; i < n; i++) {
            q(at(i, r1, s * x1), at(i, r0, s * x1), at(i + 1, r0, s * x1), at(i + 1, r1, s * x1));
            q(at(i, r1 + 0.05, s * x0), at(i, r1, s * x1), at(i + 1, r1, s * x1), at(i + 1, r1 + 0.05, s * x0));
          }
        }
      };
      const wheel = (x, z, r, w, col = K.hub) => {
        const n = 14;
        const s = Math.sign(x) || 1;
        const pt = (i, rr, xx) => {
          const a = (i / n) * Math.PI * 2;
          return [xx, r + Math.sin(a) * rr, z + Math.cos(a) * rr];
        };
        const o = x + (s * w) / 2;
        const inn = x - (s * w) / 2;
        const q = (key, a, b, c, d, k) => (s < 0 ? quad(key, a, b, c, d, k) : quad(key, d, c, b, a, k));
        for (let i = 0; i < n; i++) {
          q('solid', pt(i, r, inn), pt(i + 1, r, inn), pt(i + 1, r, o), pt(i, r, o), K.tyre);
          q('solid', pt(i, r, o), pt(i + 1, r, o), pt(i + 1, r * 0.66, o + s * 0.02), pt(i, r * 0.66, o + s * 0.02), K.tyre);
          // A chunky cross-spoked hub: every other wedge is dark.
          const k = i % 3 === 0 ? K.black : col;
          const a = pt(i, r * 0.64, o + s * 0.025);
          const b = pt(i + 1, r * 0.64, o + s * 0.025);
          const c = [o + s * 0.045, r, z];
          if (s < 0) tri('solid', a, b, c, k);
          else tri('solid', c, b, a, k);
        }
      };
      const lamp = (x, y, z, sx, sy, col) => {
        for (const s of [-1, 1]) box(s * x, y, z, sx, sy, 0.06, col, 'glow');
      };
      const plate = (y, z, col) => box(0, y, z, 0.56, 0.15, 0.04, col);
      return { B, tri, quad, wedge, box, slab, archPts, flare, wheel, lamp, plate };
    }
    /** A glasshouse: dark glass with a body-coloured roof, corner posts and a painted-on reflection. */
    function cabin(M, y0, y1, z0, z1, w0, z2, z3, w1, P, post = 0) {
      const { wedge, quad } = M;
      wedge(y0, y1, z0, z1, w0, z2, z3, w1, K.glass, { top: false });
      wedge(y1, y1 + 0.09, z2 - 0.05, z3 + 0.05, w1 + 0.05, z2 + 0.06, z3 - 0.06, w1 - 0.06, P);
      for (const s of [-1, 1]) {
        const side = (t, z) => {
          const y = y0 + (y1 - y0) * t;
          const w = w0 + (w1 - w0) * t + 0.012;
          return [s * w, y, z];
        };
        const q = (a, b, c, d, col) => (s > 0 ? quad('solid', a, b, c, d, col) : quad('solid', d, c, b, a, col));
        const bar = (za, zb, zc, zd, col) => q(side(0, za), side(1, zc), side(1, zd), side(0, zb), col);
        bar(z0, z0 + 0.13, z2, z2 + 0.13, P);
        bar(z1 - 0.2, z1, z3 - 0.2, z3, P);
        if (post) bar(post, post + 0.13, post, post + 0.13, P);
        // Slanted glint, the way a cartoon draws glass.
        const g0 = z0 + (z1 - z0) * 0.3;
        q(side(0.08, g0), side(0.92, g0 + 0.24), side(0.92, g0 + 0.38), side(0.08, g0 + 0.14), K.shine);
      }
    }
    function mCar(M, kind, w, l, P) {
      const { slab, archPts, flare, wheel, lamp, plate, wedge, box } = M;
      const suv = kind === 'suv';
      const hw = w / 2;
      const r = suv ? mixN(0.38, 0.5) : mixN(0.32, 0.42);
      const y0 = suv ? 0.4 : 0.24;
      const belt = suv ? 1.02 : 0.8;
      const F = -l / 2;
      const R = l / 2;
      const zf = F + r + 0.42;
      const zr = R - r - 0.4;
      const bw = hw - 0.12;
      const arch = r + 0.07;
      const hatch = kind === 'hatch';
      const wagon = kind === 'estate' || suv;
      const tail = hatch || wagon ? belt + 0.04 : belt;
      slab(
        [[F + 0.04, y0 + 0.08], [F + 0.02, belt - 0.16], [F + 0.16, belt - 0.03], [F + l * 0.27, belt + 0.06], [R - 0.2, tail + 0.07], [R - 0.03, tail - 0.08], [R - 0.05, y0 + 0.1], ...archPts(zr, arch, r, y0).reverse(), ...archPts(zf, arch, r, y0).reverse()],
        bw, P, 0.07,
      );
      for (const z of [zf, zr]) flare(z, r, arch - 0.02, arch + 0.09, bw - 0.1, hw - 0.02, y0 + 0.02, P);
      for (const z of [zf, zr]) for (const s of [-1, 1]) wheel(s * (hw - 0.17), z, r, 0.32);
      const top = belt + 0.05 + (suv ? 0.52 : mixN(0.5, 0.4));
      const c0 = F + l * (hatch ? 0.27 : 0.3);
      const c1 = hatch || wagon ? R - 0.12 : R - l * 0.16;
      cabin(M, belt + 0.02, top, c0, c1, bw - 0.06, c0 + 0.52, hatch ? c1 - 0.36 : wagon ? c1 - 0.16 : c1 - 0.5, bw - 0.27, P, (c0 + c1) / 2 + 0.12);
      // Bumpers, grille and lamps, all a size too big.
      wedge(y0 - 0.02, y0 + 0.24, F - 0.02, F + 0.3, hw - 0.06, F + 0.03, F + 0.3, hw - 0.1, K.trim);
      wedge(y0 - 0.02, y0 + 0.24, R - 0.3, R + 0.02, hw - 0.06, R - 0.3, R - 0.03, hw - 0.1, K.trim);
      box(0, belt - 0.24, F + 0.01, w * 0.42, 0.15, 0.05, K.black);
      lamp(hw - 0.36, belt - 0.23, F, 0.42, 0.18, K.head);
      box(0, tail - 0.14, R - 0.02, w - 0.34, 0.22, 0.05, K.trim);
      lamp(hw - 0.38, tail - 0.14, R + 0.01, 0.42, 0.17, K.tail);
      plate(y0 + 0.13, R + 0.03, K.plateR);
      plate(y0 + 0.13, F - 0.03, K.plateF);
      for (const s of [-1, 1]) box(s * (bw + 0.02), belt + 0.14, c0 + 0.3, 0.18, 0.14, 0.1, P);
      if (kind === 'taxi') {
        box(0, top + 0.21, (c0 + c1) / 2 + 0.05, 0.74, 0.24, 0.3, rgb('#fff2a0'), 'glow');
        for (let i = 0; i < 7; i++) for (const s of [-1, 1]) box(s * (bw - 0.02), belt - 0.18 + (i % 2) * 0.09, -0.6 + i * 0.2, 0.03, 0.09, 0.2, K.black);
      }
      if (suv) {
        box(0, belt - 0.06, R + 0.05, 0.62, 0.62, 0.16, K.tyre);
        for (const s of [-1, 1]) box(s * (bw - 0.3), top + 0.13, (c0 + c1) / 2 + 0.3, 0.07, 0.08, c1 - c0 - 0.9, K.trim);
      }
      return { ind: [hw - 0.2, tail - 0.14, R + 0.05] };
    }
    function mVan(M, w, l, P) {
      const { slab, archPts, flare, wheel, lamp, plate, wedge, quad, box } = M;
      const hw = w / 2;
      const F = -l / 2;
      const R = l / 2;
      const r = mixN(0.36, 0.46);
      const y0 = 0.32;
      const zf = F + 0.95;
      const zr = R - 0.95;
      const bw = hw - 0.09;
      slab(
        [[F + 0.03, y0 + 0.08], [F, 0.86], [F + 0.2, 1.06], [F + 0.66, 1.2], [F + 1.36, 2.18], [F + 1.7, 2.34], [R - 0.12, 2.4], [R - 0.01, 2.26], [R - 0.01, y0 + 0.08], ...archPts(zr, r + 0.07, r, y0).reverse(), ...archPts(zf, r + 0.07, r, y0).reverse()],
        bw, P, 0.12,
      );
      for (const z of [zf, zr]) flare(z, r, r + 0.05, r + 0.16, bw - 0.1, hw, y0 + 0.02, P);
      for (const z of [zf, zr]) for (const s of [-1, 1]) wheel(s * (hw - 0.17), z, r, 0.32);
      // Raked screen and side glass laid just proud of the body.
      quad('solid', [bw - 0.18, 1.25, F + 0.66], [-bw + 0.18, 1.25, F + 0.66], [-bw + 0.26, 2.13, F + 1.29], [bw - 0.26, 2.13, F + 1.29], K.glass);
      quad('solid', [0.42, 1.25, F + 0.65], [0.2, 1.25, F + 0.65], [-0.1, 2.13, F + 1.28], [0.14, 2.13, F + 1.28], K.shine);
      for (const s of [-1, 1]) {
        const x = (y) => s * (bw - (0.12 * (y - y0)) / 2.08 + 0.012);
        const a = [x(1.3), 1.3, F + 0.86], b = [x(2.06), 2.06, F + 1.42], c = [x(2.06), 2.06, F + 2.1], d = [x(1.3), 1.3, F + 2.1];
        if (s > 0) quad('solid', a, b, c, d, K.glass);
        else quad('solid', d, c, b, a, K.glass);
        box(s * (hw - 0.02), 1.42, F + 0.94, 0.16, 0.34, 0.12, K.trim);
        box(s * (bw - 0.04), 0.86, 0.7, 0.04, 0.1, l - 2.6, K.trim);
      }
      wedge(y0 - 0.03, y0 + 0.28, F - 0.04, F + 0.3, hw - 0.02, F + 0.02, F + 0.3, hw - 0.08, K.trim);
      wedge(y0 - 0.03, y0 + 0.22, R - 0.3, R + 0.06, hw - 0.02, R - 0.3, R, hw - 0.08, K.trim);
      box(0, 1.35, R, 0.04, 1.75, 0.03, K.trim);
      for (const s of [-1, 1]) box(s * 0.44, 1.86, R, 0.62, 0.5, 0.03, K.glass);
      box(0, 0.74, F - 0.01, 0.9, 0.2, 0.05, K.black);
      lamp(hw - 0.36, 0.78, F, 0.44, 0.24, K.head);
      lamp(hw - 0.2, 1.12, R + 0.01, 0.2, 0.62, K.tail);
      plate(0.72, R + 0.02, K.plateR);
      return { ind: [hw - 0.2, 1.54, R + 0.05] };
    }
    function mPickup(M, w, l, P) {
      const { slab, archPts, flare, wheel, lamp, plate, wedge, box } = M;
      const hw = w / 2;
      const F = -l / 2;
      const R = l / 2;
      const r = mixN(0.38, 0.54);
      const y0 = 0.52;
      const belt = 1.16;
      const zf = F + 0.98;
      const zr = R - 1.05;
      const bw = hw - 0.14;
      slab([[F + 0.02, y0 + 0.06], [F, belt - 0.1], [F + 0.14, belt + 0.02], [0.52, belt + 0.06], [0.52, y0], ...archPts(zf, r + 0.08, r, y0).reverse()], bw, P, 0.05);
      slab([[0.56, y0], [0.56, belt - 0.28], [R - 0.02, belt - 0.28], [R - 0.02, y0], ...archPts(zr, r + 0.08, r, y0).reverse()], bw, P);
      for (const s of [-1, 1]) box(s * (bw - 0.06), belt - 0.08, (R + 0.54) / 2, 0.12, 0.42, R - 0.58, P);
      box(0, belt - 0.08, R - 0.07, w - 0.3, 0.42, 0.12, P);
      box(0, belt - 0.24, (R + 0.54) / 2, w - 0.5, 0.05, R - 0.7, K.chassis);
      for (const z of [zf, zr]) flare(z, r, r + 0.06, r + 0.19, bw - 0.08, hw, y0 - 0.05, K.trim);
      for (const z of [zf, zr]) for (const s of [-1, 1]) wheel(s * (hw - 0.18), z, r, 0.36);
      cabin(M, belt + 0.02, belt + 0.56, F + 1.55, 0.5, bw - 0.05, F + 2.02, 0.36, bw - 0.24, P);
      box(0, belt + 0.72, 0.28, w - 0.7, 0.12, 0.12, K.black);
      for (const x of [-0.45, -0.15, 0.15, 0.45]) box(x, belt + 0.74, 0.2, 0.2, 0.14, 0.06, K.head, 'glow');
      box(0, belt + 0.09, F + 0.95, 0.8, 0.12, 0.7, K.trim);
      wedge(y0 - 0.05, y0 + 0.26, F - 0.08, F + 0.24, hw - 0.04, F - 0.02, F + 0.24, hw - 0.1, K.chrome);
      wedge(y0 - 0.05, y0 + 0.2, R - 0.2, R + 0.06, hw - 0.04, R - 0.2, R, hw - 0.1, K.chrome);
      box(0, belt - 0.24, F - 0.01, 0.98, 0.26, 0.05, K.black);
      lamp(hw - 0.36, belt - 0.22, F, 0.34, 0.24, K.head);
      lamp(hw - 0.24, belt - 0.16, R + 0.01, 0.2, 0.4, K.tail);
      plate(y0 + 0.06, R + 0.08, K.plateR);
      return { ind: [hw - 0.24, belt + 0.1, R + 0.05] };
    }
    /** A cab-over lorry cab: tall, blunt and leaning on its bumper. */
    function cab(M, F, hw, len, top, P) {
      const { slab, wedge, quad, box, lamp } = M;
      const y0 = 0.62;
      slab([[F + 0.06, y0], [F + 0.02, 1.62], [F + 0.22, top - 0.22], [F + 0.46, top], [F + len - 0.1, top], [F + len, top - 0.12], [F + len, y0]], hw - 0.04, P, 0.1);
      const ys = 1.72;
      const yt = top - 0.36;
      const z = (y) => F + 0.02 + (0.2 * (y - 1.62)) / (top - 1.84) - 0.012;
      quad('solid', [hw - 0.2, ys, z(ys)], [-hw + 0.2, ys, z(ys)], [-hw + 0.24, yt, z(yt)], [hw - 0.24, yt, z(yt)], K.glass);
      quad('solid', [0.5, ys, z(ys) - 0.006], [0.2, ys, z(ys) - 0.006], [-0.04, yt, z(yt) - 0.006], [0.28, yt, z(yt) - 0.006], K.shine);
      // Sun visor, grille, bumper and mirrors.
      wedge(yt + 0.02, yt + 0.16, z(yt) - 0.22, z(yt) + 0.1, hw - 0.12, z(yt) - 0.1, z(yt) + 0.1, hw - 0.12, K.black, { bottom: true });
      box(0, 1.3, F + 0.01, hw * 1.25, 0.44, 0.06, K.black);
      for (const dy of [-0.12, 0, 0.12]) box(0, 1.3 + dy, F - 0.02, hw * 1.2, 0.05, 0.05, K.chrome);
      wedge(0.42, 0.98, F - 0.06, F + 0.4, hw, F, F + 0.4, hw - 0.05, K.trim, { bottom: true });
      lamp(hw - 0.4, 0.78, F - 0.05, 0.5, 0.24, K.head);
      for (const s of [-1, 1]) {
        box(s * (hw + 0.06), (ys + yt) / 2 + 0.1, F + 0.16, 0.16, 0.62, 0.14, K.trim);
        const x = s * (hw + 0.006 - 0.04 - 0.06);
        const a = [x, ys, F + 0.42], b = [x - s * 0.03, yt, F + 0.52], c = [x - s * 0.03, yt, F + len - 0.5], d = [x, ys, F + len - 0.5];
        const o = (q) => [q[0] + s * 0.06, q[1], q[2]];
        if (s > 0) quad('solid', o(a), o(b), o(c), o(d), K.glass);
        else quad('solid', o(d), o(c), o(b), o(a), K.glass);
      }
    }
    /** Box body with ribs down the sides and a band of the cab colour. */
    function cargo(M, z0, z1, y0, y1, hw, Q, P) {
      const { box, wedge } = M;
      const z = (z0 + z1) / 2;
      box(0, (y0 + y1) / 2, z, hw * 2 - 0.08, y1 - y0, z1 - z0, Q);
      wedge(y1, y1 + 0.1, z0 + 0.02, z1 - 0.02, hw - 0.08, z0 + 0.12, z1 - 0.12, hw - 0.2, tint(Q, 0.92));
      for (const e of [z0 + 0.05, z1 - 0.05]) for (const s of [-1, 1]) box(s * (hw - 0.05), (y0 + y1) / 2, e, 0.1, y1 - y0 + 0.08, 0.14, tint(Q, 0.72));
      const h = y1 - y0;
      box(0, y0 + h * 0.3, z, hw * 2, h * 0.22, z1 - z0 - 0.3, P);
      box(0, y0 + h * 0.3 + h * 0.15, z, hw * 2 - 0.02, h * 0.05, z1 - z0 - 0.3, tint(P, 1.25));
      // Doors at the back.
      box(0, (y0 + y1) / 2, z1 + 0.01, 0.05, h - 0.2, 0.04, K.trim);
      for (const x of [-0.45, 0.45]) box(x, (y0 + y1) / 2, z1 + 0.02, 0.06, h - 0.3, 0.05, K.chrome);
      for (let x = -hw + 0.3; x < hw - 0.2; x += 0.42) box(x, y0 - 0.02, z1 + 0.01, 0.24, 0.14, 0.05, K.red);
    }
    function mBox(M, w, l, P, Q, works) {
      const { box, wheel, lamp, plate } = M;
      const hw = w / 2;
      const F = -l / 2;
      const R = l / 2;
      const r = mixN(0.5, 0.6);
      cab(M, F, hw, 2.05, 3.05, P);
      box(0, 0.86, 0.9, 1.2, 0.36, l - 1.9, K.chassis);
      for (const s of [-1, 1]) {
        wheel(s * (hw - 0.19), F + 1.25, r, 0.38);
        wheel(s * (hw - 0.19), R - 1.55, r, 0.38);
        wheel(s * (hw - 0.62), R - 1.55, r, 0.34);
        box(s * (hw - 0.1), 1.3, R - 1.55, 0.36, 0.08, 1.5, K.trim);
      }
      if (works) {
        box(0, 1.25, 1.2, w, 0.34, l - 2.6, K.chassis);
        box(0, 1.46, 0.5, w - 0.3, 0.5, l - 4.4, K.orange);
        box(0, 2.62, R - 0.35, 2.2, 2.1, 0.16, K.black);
        for (let i = 0; i < 6; i++) box(-hw + 0.2 + i * 0.4, 1.0, R + 0.01, 0.2, 0.46, 0.03, i % 2 ? K.white : K.red);
        for (const x of [-0.7, 0.7]) box(x, 3.26, F + 1.1, 0.34, 0.26, 0.34, K.amber, 'glow');
      } else {
        cargo(M, F + 2.25, R - 0.02, 1.25, 4.0, hw, Q, P);
        lamp(hw - 0.14, 4.0, R + 0.02, 0.14, 0.12, K.amber);
      }
      lamp(hw - 0.3, 0.82, R + 0.01, 0.42, 0.24, K.tail);
      plate(0.76, R, K.plateR);
      return { ind: [hw - 0.1, 0.82, R + 0.05], arrow: works ? [0, 2.62, R - 0.26] : null };
    }
    function mLorry(M, w, l, P, Q, tanker) {
      const { box, wheel, lamp, plate, quad, tri } = M;
      const hw = w / 2;
      const F = -l / 2;
      const R = l / 2;
      const r = mixN(0.52, 0.62);
      cab(M, F, hw, 2.35, 3.55, P);
      // Roof deflector and twin exhaust stacks.
      M.wedge(3.55, 4.05, F + 0.6, F + 2.3, hw - 0.2, F + 1.7, F + 2.3, hw - 0.3, P);
      for (const s of [-1, 1]) box(s * (hw - 0.14), 3.0, F + 2.62, 0.2, 2.6, 0.2, K.chrome);
      box(0, 0.98, 0.7, w - 1.0, 0.42, l - 1.9, K.chassis);
      const z0 = F + 3.05;
      if (tanker) {
        const n = 12;
        const cy = 2.55;
        const pt = (i, k, z) => [Math.cos((i / n) * Math.PI * 2) * 1.22 * k, cy + Math.sin((i / n) * Math.PI * 2) * 1.3 * k, z];
        const rings = [[z0, 0.72], [z0 + 0.35, 1], [R - 0.4, 1], [R - 0.05, 0.72]];
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < 3; j++) quad('solid', pt(i, rings[j][1], rings[j][0]), pt(i + 1, rings[j][1], rings[j][0]), pt(i + 1, rings[j + 1][1], rings[j + 1][0]), pt(i, rings[j + 1][1], rings[j + 1][0]), j === 1 && (i === 11 || i === 0 || i === 5 || i === 6) ? P : Q);
          tri('solid', pt(i + 1, 0.72, z0), pt(i, 0.72, z0), [0, cy, z0], Q);
          tri('solid', pt(i, 0.72, R - 0.05), pt(i + 1, 0.72, R - 0.05), [0, cy, R - 0.05], K.red);
        }
        for (const t of [0.28, 0.5, 0.72]) box(0, 3.9, z0 + (R - z0) * t, 0.5, 0.22, 0.6, K.chassis);
      } else cargo(M, z0, R - 0.02, 1.3, 4.05, hw, Q, P);
      for (const s of [-1, 1]) {
        wheel(s * (hw - 0.19), F + 1.2, r, 0.38);
        wheel(s * (hw - 0.19), F + 3.5, r, 0.38);
        for (const z of [R - 3.5, R - 2.15, R - 0.8]) wheel(s * (hw - 0.19), z, r, 0.38);
        box(s * (hw - 0.03), 1.0, 0.8, 0.06, 0.42, l - 10.2, K.trim);
      }
      lamp(hw - 0.32, 1.0, R + 0.01, 0.46, 0.24, K.tail);
      lamp(hw - 0.14, 4.0, R + 0.02, 0.14, 0.12, K.amber);
      plate(0.9, R, K.plateR);
      return { ind: [hw - 0.1, 1.0, R + 0.05] };
    }
    function mCoach(M, w, l, P) {
      const { slab, archPts, flare, wheel, lamp, plate, quad, box, wedge } = M;
      const hw = w / 2;
      const F = -l / 2;
      const R = l / 2;
      const r = mixN(0.5, 0.58);
      const y0 = 0.42;
      const wz = [F + 2.3, R - 3.3, R - 2.0];
      slab([[F + 0.05, y0], [F, 1.3], [F + 0.34, 3.1], [F + 0.62, 3.42], [R - 0.24, 3.5], [R - 0.02, 3.3], [R - 0.02, y0], ...archPts(wz[2], r + 0.08, r, y0).reverse(), ...archPts(wz[1], r + 0.08, r, y0).reverse(), ...archPts(wz[0], r + 0.08, r, y0).reverse()], hw - 0.05, P, 0.07);
      for (const z of wz) {
        flare(z, r, r + 0.05, r + 0.15, hw - 0.14, hw - 0.01, y0 + 0.02, K.white);
        for (const s of [-1, 1]) wheel(s * (hw - 0.19), z, r, 0.36);
      }
      // One big wraparound window band with body-coloured posts.
      box(0, 2.35, 0.1, w - 0.1, 1.1, l - 1.5, K.glass);
      for (let z = F + 2.4; z < R - 1; z += 1.75) for (const s of [-1, 1]) box(s * (hw - 0.05), 2.35, z, 0.05, 1.12, 0.16, P);
      const zf = (y) => F + (0.34 * (y - 1.3)) / 1.8 - 0.014;
      quad('solid', [hw - 0.16, 1.45, zf(1.45)], [-hw + 0.16, 1.45, zf(1.45)], [-hw + 0.2, 3.0, zf(3.0)], [hw - 0.2, 3.0, zf(3.0)], K.glass);
      quad('solid', [0.6, 1.45, zf(1.45) - 0.006], [0.22, 1.45, zf(1.45) - 0.006], [-0.1, 3.0, zf(3.0) - 0.006], [0.3, 3.0, zf(3.0) - 0.006], K.shine);
      box(0, 1.2, 0.1, w - 0.04, 0.24, l - 0.7, K.white);
      wedge(y0 - 0.02, y0 + 0.34, F - 0.04, F + 0.3, hw, F + 0.02, F + 0.3, hw - 0.05, K.trim);
      box(0, 2.75, R, w - 0.6, 0.8, 0.04, K.glass);
      box(0, 0.7, R, w - 0.2, 0.36, 0.06, K.trim);
      for (const s of [-1, 1]) box(s * (hw + 0.04), 2.7, F + 0.02, 0.16, 0.6, 0.2, K.trim);
      lamp(hw - 0.42, 0.98, F - 0.01, 0.52, 0.24, K.head);
      lamp(hw - 0.2, 1.5, R + 0.01, 0.22, 0.8, K.tail);
      plate(0.7, R + 0.04, K.plateR);
      return { ind: [hw - 0.2, 2.02, R + 0.05] };
    }
    function mCaravan(M, w, l, P) {
      const { slab, archPts, flare, wheel, lamp, plate, box } = M;
      const R = l / 2;
      M.B.dz = -l / 2 + 2.15;
      mCar(M, 'estate', 1.8, 4.3, P);
      M.B.dz = 0;
      const hw = w / 2;
      const z0 = R - 5.3;
      const r = 0.4;
      box(0, 0.55, z0 - 0.4, 0.14, 0.12, 1.1, K.chassis);
      slab([[z0 + 0.1, 0.5], [z0, 1.4], [z0 + 0.5, 2.6], [z0 + 0.9, 2.78], [R - 0.5, 2.78], [R - 0.12, 2.5], [R - 0.02, 1.4], [R - 0.08, 0.5], ...archPts(R - 2.7, r + 0.08, r, 0.5).reverse()], hw - 0.05, K.cream, 0.08);
      flare(R - 2.7, r, r + 0.05, r + 0.14, hw - 0.14, hw, 0.5, P);
      for (const s of [-1, 1]) wheel(s * (hw - 0.17), R - 2.7, r, 0.28);
      box(0, 1.2, R - 2.65, w - 0.06, 0.26, 4.9, P);
      for (const z of [R - 3.9, R - 1.4]) box(0, 1.92, z, w - 0.1, 0.62, 1.2, K.glass);
      box(0, 1.95, R - 0.06, 1.5, 0.62, 0.1, K.glass);
      box(0, 2.88, R - 2.6, 0.7, 0.16, 0.7, K.white);
      box(0, 0.62, R - 0.02, w - 0.2, 0.26, 0.08, K.trim);
      lamp(hw - 0.3, 0.98, R - 0.01, 0.4, 0.22, K.tail);
      plate(0.64, R + 0.03, K.plateR);
      return { ind: [hw - 0.12, 1.24, R + 0.03] };
    }
    function traffic(type, { w, l }, paint = '#ffffff', trim = '#ffffff') {
      const M = maker();
      const P = rgb(paint);
      const Q = rgb(trim);
      const info =
        type === 'van' ? mVan(M, w, l, P)
        : type === 'pickup' ? mPickup(M, w, l, P)
        : type === 'box' ? mBox(M, w, l, P, Q, false)
        : type === 'works' ? mBox(M, w, l, K.orange, K.orange, true)
        : type === 'lorry' ? mLorry(M, w, l, P, Q, false)
        : type === 'tanker' ? mLorry(M, w, l, P, K.chrome, true)
        : type === 'coach' ? mCoach(M, w, l, P)
        : type === 'caravan' ? mCaravan(M, w, l, P)
        : mCar(M, type, w, l, type === 'taxi' ? rgb('#ffc61a') : P);
      const { solid, glow } = M.B;
      return { solid: geo(solid.p, solid.n, solid.c), glow: geo(glow.p, glow.n, glow.c), ind: info.ind, arrow: info.arrow || null };
    }
    /** Wing mirrors, bumpers and wheels all count: used by the tests to check the footprint. */
    const footprint = (g) => {
      g.computeBoundingBox();
      const s = g.boundingBox;
      return { w: s.max.x - s.min.x, l: s.max.z - s.min.z, h: s.max.y };
    };
    return { hero, traffic, footprint };
  };
})();
