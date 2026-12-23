// Throughput: everything solid in the town, built from simple shapes. No image files.
// Plain script: adds WorkGames.throughput.makeModels(THREE).
//
// Every corner carries `aux`: x says what it is (KIND), y is a random number (which window, which
// clump of leaves), z is how much snow settles on it, w is height within a plant, for shading and sway.
(function (WG) {
  'use strict';
  const TP = WG.throughput;

  TP.makeModels = function (THREE) {
    const KIND = { plain: 0, window: 1, leaf: 2, pine: 3, paint: 4, lamp: 5, tail: 6, head: 7, bulb: 9, blossom: 10, signal: 11, road: 20, wall: 21, roof: 22, accent: 23 };
    const lin = (hex) => {
      const c = new THREE.Color(hex).convertSRGBToLinear();
      return [c.r, c.g, c.b];
    };
    const rnd = TP.mulberry32(77);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const icoOf = (n) => {
      const a = new THREE.IcosahedronGeometry(1, n).attributes.position.array;
      const o = [];
      for (let i = 0; i < a.length; i += 3) o.push([a[i], a[i + 1], a[i + 2]]);
      return o;
    };
    const BLOB = [icoOf(0), icoOf(1)];
    const [GLASS, WHITE, STONE, DARK, WOOD, IRON, BRICK] = ['#5d7f8c', '#fbf5ea', '#cfc4b2', '#4a4247', '#8a5f42', '#3d4448', '#b5674b'].map(lin);
    const AWN = ['#d9553f', '#2f7f79', '#e0a02f', '#4f6fa3', '#7f9a4c'].map(lin);
    const SIDE = [0, 0, 0, 0]; // walls: snow doesn't settle
    const TOP = [0, 0, 1, 0];
    const WALL = [KIND.wall, 0, 0, 0];
    const ROOF = [KIND.roof, 0, 1, 0];
    const ACC = [KIND.accent, 0, 0, 0];

    // ---------------------------------------------------------------- shapes
    class Geo {
      constructor() {
        this.p = [];
        this.n = [];
        this.c = [];
        this.a = [];
      }
      v(p, n, c, a) {
        this.p.push(p[0], p[1], p[2]);
        this.n.push(n[0], n[1], n[2]);
        this.c.push(c[0], c[1], c[2]);
        this.a.push(a[0], a[1], a[2], a[3]);
      }
      tri(a, b, c, col, aux = TOP) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]; // prettier-ignore
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; // prettier-ignore
        let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        n = [n[0] / l, n[1] / l, n[2] / l];
        this.v(a, n, col, aux);
        this.v(b, n, col, aux);
        this.v(c, n, col, aux);
      }
      quad(a, b, c, d, col, aux = TOP) {
        this.tri(a, b, c, col, aux);
        this.tri(a, c, d, col, aux);
      }
      /** Tools that draw in a frame standing at (x, y, z) and turned by yaw: local +x is the front. */
      at(x, y, z, yaw = 0) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const G = this;
        const P = (q) => [x + q[0] * c - q[2] * s, y + q[1], z + q[0] * s + q[2] * c];
        const F = {
          P,
          yaw,
          sub: (q, turn) => G.at(...P(q), yaw + turn),
          quad: (a, b, d, e, col, aux) => G.quad(P(a), P(b), P(d), P(e), col, aux),
          tri: (a, b, d, col, aux) => G.tri(P(a), P(b), P(d), col, aux),
          /** Box with chamfered edges, standing on cy. */
          box(cx, cy, cz, w, h, d, col, aux = TOP, k = 0.4) {
            k = Math.min(k, w / 3, h / 3, d / 3);
            const V = (sx, sy, sz, m) => P([cx + sx * (w / 2 - (m === 0 ? 0 : k)), cy + h / 2 + sy * (h / 2 - (m === 1 ? 0 : k)), cz + sz * (d / 2 - (m === 2 ? 0 : k))]);
            const dir = (a, b, e) => [a * c - e * s, b, a * s + e * c];
            const f = (a, b, q, e, out) => {
              const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]; // prettier-ignore
              const vx = q[0] - a[0], vy = q[1] - a[1], vz = q[2] - a[2]; // prettier-ignore
              const flip = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2] < 0;
              if (e) flip ? G.quad(a, e, q, b, col, aux) : G.quad(a, b, q, e, col, aux);
              else flip ? G.tri(a, q, b, col, aux) : G.tri(a, b, q, col, aux);
            };
            for (const q of [-1, 1]) {
              f(V(q, -1, -1, 0), V(q, 1, -1, 0), V(q, 1, 1, 0), V(q, -1, 1, 0), dir(q, 0, 0));
              if (q > 0 || cy > 0.5) f(V(-1, q, -1, 1), V(1, q, -1, 1), V(1, q, 1, 1), V(-1, q, 1, 1), dir(0, q, 0));
              f(V(-1, -1, q, 2), V(1, -1, q, 2), V(1, 1, q, 2), V(-1, 1, q, 2), dir(0, 0, q));
              if (k < 0.12) continue;
              for (const r of [-1, 1]) {
                f(V(q, r, -1, 0), V(q, r, 1, 0), V(q, r, 1, 1), V(q, r, -1, 1), dir(q, r, 0));
                f(V(q, -1, r, 0), V(q, 1, r, 0), V(q, 1, r, 2), V(q, -1, r, 2), dir(q, 0, r));
                f(V(-1, q, r, 1), V(1, q, r, 1), V(1, q, r, 2), V(-1, q, r, 2), dir(0, q, r));
                for (const t of [-1, 1]) f(V(q, r, t, 0), V(q, r, t, 1), V(q, r, t, 2), null, dir(q, r, t));
              }
            }
          },
          cyl(cx, cy, cz, r0, r1, h, n, col, aux = TOP, cap = true) {
            const q = (t, r, y2) => P([cx + Math.cos(t) * r, y2, cz + Math.sin(t) * r]);
            for (let i = 0; i < n; i++) {
              const a = (i / n) * 6.2832;
              const b = ((i + 1) / n) * 6.2832;
              G.quad(q(a, r0, cy), q(a, r1, cy + h), q(b, r1, cy + h), q(b, r0, cy), col, aux);
              if (cap && r1 > 0.05) G.tri(P([cx, cy + h, cz]), q(b, r1, cy + h), q(a, r1, cy + h), col, aux);
            }
          },
          /** Pitched roof over w (x) by d (z), ridge along z, with thickness and overhang. */
          gable(cx, cy, cz, w, d, rise, over, roof, wall, ra = TOP, wa = SIDE, th = 0.9) {
            const hw = w / 2;
            const hd = d / 2;
            const ox = hw + over;
            const oy = (-over * rise) / hw;
            const oz = hd + over * 0.8;
            const edge = [ra[0], ra[1], 0.3, 0];
            for (const q of [-1, 1]) {
              const t = [[cx, cy + rise + th, cz - oz], [cx, cy + rise + th, cz + oz], [cx + q * ox, cy + oy + th, cz + oz], [cx + q * ox, cy + oy + th, cz - oz]];
              q > 0 ? F.quad(t[0], t[1], t[2], t[3], roof, ra) : F.quad(t[3], t[2], t[1], t[0], roof, ra);
              const low = t.map((p) => [p[0], p[1] - th, p[2]]);
              F.quad(t[2], t[3], low[3], low[2], roof, edge);
              for (const [i, j] of [[0, 3], [1, 2]]) F.quad(t[i], t[j], low[j], low[i], roof, edge);
              F.tri([cx - hw, cy, cz + q * hd], [cx + hw, cy, cz + q * hd], [cx, cy + rise, cz + q * hd], wall, wa);
            }
          },
          /** Window on a wall. face: 'x+', 'x-', 'z+' or 'z-'. */
          win(face, a, y0, b, w, h, frame, k = 1, trim = 0.6) {
            const q = face[1] === '+' ? 1 : -1;
            const m = (s1, t1, o) => (face[0] === 'x' ? [b + q * o, y0 + t1, a + s1] : [a + s1, y0 + t1, b + q * o]);
            const r = (e, o, col, aux) => F.quad(m(-w / 2 - e, -e, o), m(w / 2 + e, -e, o), m(w / 2 + e, h + e, o), m(-w / 2 - e, h + e, o), col, aux);
            if (frame) r(trim, 0.12, frame, SIDE);
            r(0, 0.24, GLASS, [k, rnd(), 0, 0]);
          },
          /** Lumpy ball of leaves. */
          blob(cx, cy, cz, r, sy, kind, n = 0, seed = rnd()) {
            const ico = BLOB[n];
            const h0 = cy - r * sy;
            for (const e of ico) {
              const l = 1 + 0.13 * Math.sin(e[0] * 5 + seed * 40) * Math.cos(e[1] * 4 + e[2] * 5 + seed * 17);
              const y2 = cy + e[1] * r * sy * l;
              const len = Math.hypot(e[0], e[1] / sy, e[2]);
              const nn = [(e[0] * c - e[2] * s) / len, e[1] / sy / len, (e[0] * s + e[2] * c) / len];
              G.v(P([cx + e[0] * r * l, y2, cz + e[2] * r * l]), nn, [1, 1, 1], [kind, seed, 1, Math.min(1, 0.25 + (0.75 * (y2 - h0)) / (2 * r * sy))]);
            }
          },
        };
        return F;
      }
      get count() {
        return this.p.length / 3;
      }
      done() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
        g.setAttribute('aux', new THREE.Float32BufferAttribute(this.a, 4));
        return g;
      }
    }
    const build = (draw) => {
      const G = new Geo();
      const F = G.at(0, 0, 0);
      const extra = draw(F, G) || {};
      return Object.assign(G.done(), { extra });
    };

    // ---------------------------------------------------------------- homes
    // Drawn once each and placed many times: walls, roofs and doors take their colour per house.
    // Local +x faces the road; the front wall is about 6 from the pavement.
    const ones = [1, 1, 1];
    function garden(F, w, d, seed) {
      // The hedge is on one side; the drive runs up the other.
      if (seed % 3) for (let s = -6; s < 8; s += 3.1) F.blob(s, 1.2, -(w / 2 + 1.9), 1.6, 0.85, KIND.leaf, 0, 0.5 + rnd() * 0.2);
      if (seed % 2) F.blob(d / 2 + 2.4, 0.9, -w / 3, 1.4, 0.9, KIND.blossom);
      for (let s = d / 2 + 2; s < d / 2 + 6; s += 2.4) F.box(s, 0, (seed % 3) * 3 - 3, 1.8, 0.22, 2.2, STONE, TOP, 0.06);
    }
    const front = (F, d, w, n, y, door) => {
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * (w / n);
        if (i === door) {
          F.box(d / 2, 0.6, a, 0.5, 5.2, 2.7, ones, ACC, 0.1);
          F.box(d / 2 + 1.3, 5.8, a, 3, 0.5, 4.2, ones, ROOF, 0.12);
          F.box(d / 2 + 1, 0, a, 2.2, 0.7, 3.8, STONE);
        } else F.win('x+', a, y, d / 2, 2.8, 3, WHITE);
        F.win('x-', a, y, -d / 2, 2.6, 2.8, WHITE);
      }
    };
    const homes = [
      // Cottage, ridge along the road.
      build((F) => {
        const d = 11.5, w = 15, h = 8.2; // prettier-ignore
        F.box(0, 0, 0, d + 0.6, 0.9, w + 0.6, STONE, SIDE, 0.2);
        F.box(0, 0.6, 0, d, h, w, ones, WALL, 0.3);
        F.gable(0, h + 0.6, 0, d, w, 6, 1.4, ones, ones, ROOF, WALL);
        front(F, d, w, 3, 2.9, 1);
        for (const q of [-1, 1]) F.win(q > 0 ? 'z+' : 'z-', 0, 3, q * (w / 2), 2.6, 3, WHITE);
        F.box(-2, h + 2, w * 0.28, 2, 7, 2, BRICK, TOP, 0.2);
        garden(F, w, d, 1);
        return { smoke: [-2, h + 9.4, w * 0.28] };
      }),
      // Cottage, gable end to the road.
      build((F) => {
        const d = 13, w = 12.5, h = 8.6; // prettier-ignore
        F.box(0, 0, 0, d + 0.6, 0.9, w + 0.6, STONE, SIDE, 0.2);
        F.box(0, 0.6, 0, d, h, w, ones, WALL, 0.3);
        F.sub([0, 0, 0], Math.PI / 2).gable(0, h + 0.6, 0, w, d, 6.4, 1.3, ones, ones, ROOF, WALL);
        front(F, d, w, 2, 2.9, 0);
        F.win('x+', 0, h + 2.2, d / 2, 2.3, 2.3, WHITE);
        for (const q of [-1, 1]) for (const a of [-3, 3]) F.win(q > 0 ? 'z+' : 'z-', a, 3, q * (w / 2), 2.4, 3, WHITE);
        F.box(-3, h + 1, -w * 0.28, 2, 7.4, 2, BRICK, TOP, 0.2);
        garden(F, w, d, 2);
        return { smoke: [-3, h + 9, -w * 0.28] };
      }),
      // L-shaped house with a porch wing.
      build((F) => {
        const h = 7.8;
        F.box(-1.5, 0, 0, 10.6, 0.9, 16.4, STONE, SIDE, 0.2);
        F.box(-1.5, 0.6, 0, 10, h, 15.8, ones, WALL, 0.3);
        F.gable(-1.5, h + 0.6, 0, 10, 15.8, 5.6, 1.3, ones, ones, ROOF, WALL);
        F.box(4, 0.4, -3.8, 6.4, h, 7.4, ones, WALL, 0.3);
        F.sub([4, 0, -3.8], Math.PI / 2).gable(0, h + 0.4, 0, 7.4, 6.4, 4.4, 1, ones, ones, ROOF, WALL);
        F.win('x+', -3.8, 2.7, 7.2, 3.6, 3.4, WHITE);
        F.box(3.6, 0.6, 3.6, 0.5, 5.2, 2.7, ones, ACC, 0.1);
        F.win('x+', 6.4, 2.9, 3.5, 2, 2.8, WHITE);
        for (const a of [-5, 0, 5]) F.win('x-', a, 2.9, -6.5, 2.6, 2.8, WHITE);
        F.box(-3.4, h + 1.6, 4.6, 2, 7, 2, BRICK, TOP, 0.2);
        garden(F, 16, 11, 3);
        return { smoke: [-3.4, h + 9, 4.6] };
      }),
      // Two tall town houses.
      build((F) => {
        const d = 11.5, w = 16, h = 13.4; // prettier-ignore
        F.box(0, 0, 0, d + 0.6, 0.9, w + 0.4, STONE, SIDE, 0.2);
        F.box(0, 0.6, 0, d, h, w, ones, WALL, 0.3);
        F.gable(0, h + 0.6, 0, d, w, 5.6, 1, ones, ones, ROOF, WALL);
        for (const q of [-1, 1]) {
          F.box(d / 2, 0.8, q * 6, 0.5, 5, 2.5, ones, ACC, 0.1);
          F.box(d / 2 + 0.8, 0, q * 6, 1.8, 0.9, 3.4, STONE);
          for (const y of [2.6, 8.6]) for (const a of y > 5 ? [2, 6] : [2.2]) F.win('x+', q * a, y, d / 2, 2.4, 3.2, WHITE);
          for (const y of [2.6, 8.6]) for (const a of [2, 6]) F.win('x-', q * a, y, -d / 2, 2.4, 3.2, WHITE);
          F.box(-1.6, h + 2, q * 7, 2.4, 7.4, 1.9, BRICK, TOP, 0.2);
          F.box(1.6, h + 3.4, q * 4, 3.4, 3, 3, ones, WALL, 0.2);
          F.win('x+', q * 4, h + 3.9, 3.3, 1.8, 1.8, WHITE);
        }
        garden(F, w, d, 4);
        return { smoke: [-1.6, h + 9.6, 7] };
      }),
      // Flats.
      build((F) => {
        const d = 12.5, w = 16.5, h = 20; // prettier-ignore
        F.box(0, 0, 0, d + 0.6, 0.9, w + 0.6, STONE, SIDE, 0.2);
        F.box(0, 0.4, 0, d, h, w, ones, WALL, 0.5);
        F.box(0, h + 0.2, 0, d + 0.8, 1.1, w + 0.8, WHITE, TOP, 0.25);
        F.box(-1, h + 1.2, 3, 5, 3, 5, ones, WALL, 0.3);
        for (let i = 0; i < 3; i++) F.blob(3.4, h + 2, -6 + i * 3.4, 1.4, 0.8, KIND.leaf);
        for (let f = 0; f < 4; f++) {
          for (const a of [-5.4, 0, 5.4]) {
            if (f || a < 0) F.win('x+', a, 2 + f * 4.7, d / 2, 2.5, 3, WHITE, 1, 0.4);
            F.win('x-', a, 2 + f * 4.7, -d / 2, 2.5, 3, WHITE, 1, 0.4);
          }
          for (const q of [-1, 1]) for (const a of [-3, 3]) F.win(q > 0 ? 'z+' : 'z-', a, 2 + f * 4.7, q * (w / 2), 2.2, 3, WHITE, 1, 0.4);
          if (f) for (const a of [-5.4, 5.4]) F.box(d / 2 + 0.9, 1 + f * 4.7, a, 1.8, 1.5, 4, ones, ACC, 0.15);
        }
        // The way into the garage underneath.
        F.box(d / 2, 0.1, 0, 0.5, 5.4, 6, DARK, SIDE, 0.1);
        F.box(d / 2 + 0.8, 5.6, 0, 2, 0.5, 7.4, ones, ACC, 0.1);
        F.box(d / 2, 0.5, 6.4, 0.5, 4.6, 2.2, ones, ACC, 0.1);
        return { smoke: null };
      }),
    ];

    // ---------------------------------------------------------------- workplaces: (frame, size 1-3)
    // Each draws around its own centre with the drive arriving from +x.
    const PLACE = {
      office(F, n) {
        const block = (x, z, w, h, d, c) => {
          F.box(x, 0, z, w, h, d, c, SIDE, 0.7);
          F.box(x, h, z, w - 2.2, 1.1, d - 2.2, STONE, TOP, 0.3);
          for (let y = 3; y < h - 3.6; y += 5) {
            for (let a = -d / 2 + 3; a < d / 2 - 1.6; a += 4) for (const q of [-1, 1]) F.win(q > 0 ? 'x+' : 'x-', z + a, y, x + (q * w) / 2, 2.5, 3.3, WHITE, 1, 0.35);
            for (let a = -w / 2 + 3; a < w / 2 - 1.6; a += 4) for (const q of [-1, 1]) F.win(q > 0 ? 'z+' : 'z-', x + a, y, z + (q * d) / 2, 2.5, 3.3, WHITE, 1, 0.35);
          }
        };
        const h1 = [0, 22, 33, 46][n];
        block(-9, -5, 16, h1, 18, lin('#e9dcc6'));
        block(4, -11, 13, h1 * 0.66, 12, lin('#d99873'));
        F.box(-1, 0.1, 0, 0.5, 5.6, 6.4, DARK, SIDE, 0.1);
        F.box(0.4, 5.9, 0, 3.4, 0.5, 8, STONE);
        block(-6, 12, 22, 12 + n * 2, 12, lin('#9db7b3'));
        F.box(-9, h1 + 1, -5, 5, 3.6, 5, STONE);
        if (n > 1) F.cyl(-9, h1 + 4, -5, 0.25, 0.15, 8, 5, IRON);
        if (n > 1) F.box(-9, h1 + 11.6, -5, 0.9, 0.9, 0.9, lin('#ff5a40'), [KIND.bulb, 0, 0, 0], 0.1);
        for (let i = 0; i < 3; i++) F.blob(-13 + i * 6.6, 14 + n * 2, 12, 1.9, 0.8, KIND.leaf);
        F.blob(7.4, 1.6, 17.4, 2.2, 0.8, KIND.leaf);
        F.blob(11.4, 1.4, 17.8, 1.9, 0.8, KIND.blossom);
        F.blob(14.8, 1.4, 17.2, 1.7, 0.8, KIND.leaf);
      },
      shop(F, n) {
        const hall = (x, z, w, d, h, wall, roof) => {
          F.box(x, 0, z, d, h, w, wall, SIDE, 0.4);
          F.gable(x, h, z, d, w, d * 0.42, 1.3, roof, WHITE);
          for (let a = -w / 2 + 3.4; a < w / 2 - 2; a += 5) {
            F.win('x+', z + a, 1.2, x + d / 2, 3.6, 4.6, WHITE);
            F.win('x-', z + a, 1.2, x - d / 2, 3.4, 4.4, WHITE);
          }
          for (const q of [-1, 1]) F.win(q > 0 ? 'z+' : 'z-', x, h * 0.9, z + (q * w) / 2, 4, 3.4, WHITE);
        };
        hall(-8, 0, 34, 14, 8, lin('#e7c9a0'), lin('#3f7f78'));
        F.box(-0.8, 0.1, 0, 0.5, 5.4, 6, DARK, SIDE, 0.1);
        F.box(0.5, 5.7, 0, 3, 0.5, 8, AWN[0], TOP, 0.15);
        if (n > 1) hall(-3, -13, 12, 22, 9, lin('#e58f6b'), lin('#7b4a42'));
        if (n > 2) {
          F.box(-8, 0, 13, 8, 23, 8, lin('#e8dcc3'), SIDE, 0.4);
          F.cyl(-8, 23, 13, 6.2, 0.1, 9, 4, lin('#3f7f78'), [0, 0, 0.6, 0]);
          F.win('x+', 13, 16, -4, 3.6, 3.6, DARK, KIND.window, 0.5);
        }
        for (let i = 0; i < 4 + n; i++) {
          const a = -15 + i * 5.4;
          const c = AWN[i % 5];
          if (Math.abs(a) < 4.2) continue;
          for (const q of [-2, 2]) F.box(9, 0, a + q, 0.35, 4.2, 0.35, WOOD, SIDE, 0.05);
          F.box(8, 1.4, a, 2.4, 0.5, 4.2, WOOD);
          F.quad([5.6, 5.4, a - 2.5], [5.6, 5.4, a + 2.5], [10.4, 4, a + 2.5], [10.4, 4, a - 2.5], c, [0, 0, 0.8, 0]);
        }
      },
      school(F, n) {
        const w = lin('#efd9a8');
        const r = lin('#a9523d');
        F.box(-14, 0, 0, 14, 10.5, 42, w, SIDE, 0.4);
        F.gable(-14, 10.5, 0, 14, 42, 5.6, 1.2, r, w);
        for (let a = -18; a < 20; a += 5.2) {
          if (Math.abs(a) > 4) F.win('x+', a, 2, -7, 3.2, 4.8, WHITE);
          F.win('x-', a, 2, -21, 3.2, 4.8, WHITE);
        }
        F.box(-10, 0, 0, 9, 22, 9, WHITE, SIDE, 0.4);
        F.cyl(-10, 22, 0, 6.8, 0.1, 7.4, 4, r, [0, 0, 0.6, 0]);
        F.win('x+', 0, 14.6, -5.5, 4, 4, DARK, KIND.window, 0.6);
        F.box(-5.4, 0.1, 0, 0.5, 6.6, 7, WOOD, SIDE, 0.1);
        F.box(-5.2, 0.1, 0, 0.5, 5.6, 5.8, DARK, SIDE, 0.1);
        if (n > 1) {
          F.box(1, 0, -16, 20, 9.5, 11, w, SIDE, 0.4);
          F.sub([1, 0, -16], Math.PI / 2).gable(0, 9.5, 0, 11, 20, 5, 1.1, r, w);
          for (let a = -5; a < 11; a += 5) F.win('z+', a, 2, -10.5, 3.2, 4.6, WHITE);
        }
        if (n > 2) {
          F.box(4, 0, 19, 20, 8, 13, lin('#8fb3a5'), SIDE, 0.6);
          F.box(4, 8, 19, 21, 1.4, 14, WHITE, TOP, 0.5);
        } else {
          F.quad([-4, 0.2, 8], [15, 0.2, 8], [15, 0.2, 22], [-4, 0.2, 22], lin('#cf8a63'));
          F.quad([5.3, 0.26, 8], [5.7, 0.26, 8], [5.7, 0.26, 22], [5.3, 0.26, 22], WHITE);
        }
        F.blob(4, 2.2, -7, 2.4, 0.9, KIND.leaf, 1);
      },
      factory(F, n) {
        const br = lin('#b8694d');
        const rf = lin('#5d6f74');
        const bays = 2 + n;
        const L = bays * 9;
        const x1 = 10;
        F.box(x1 - L / 2, 0, 0, L, 12, 32, br, SIDE, 0.6);
        for (let i = 0; i < bays; i++) {
          const x0 = x1 - L + i * 9;
          F.quad([x0, 12, -16], [x0, 12, 16], [x0 + 9, 17.4, 16], [x0 + 9, 17.4, -16], rf);
          F.quad([x0 + 9, 17.4, -16], [x0 + 9, 17.4, 16], [x0 + 9, 12, 16], [x0 + 9, 12, -16], GLASS, [1, 0.1 + i * 0.13, 0, 0]);
          for (const q of [-16, 16]) F.tri([x0, 12, q], [x0 + 9, 12, q], [x0 + 9, 17.4, q], br, SIDE);
          for (const q of [-1, 1]) F.win(q > 0 ? 'z+' : 'z-', x0 + 4.5, 4, q * 16, 4.6, 4.6, WHITE);
        }
        const smoke = [];
        for (let i = 0; i < Math.min(2, n); i++) {
          const x = -6 - i * 13;
          const h = 38 - i * 7;
          F.cyl(x, 0, -21, 3.5, 2.4, h, 12, BRICK, SIDE);
          F.cyl(x, h - 5, -21, 2.8, 2.6, 2.2, 12, WHITE, SIDE);
          smoke.push([x, h + 1.6, -21, 2.2]);
        }
        for (const z of [-8, 0, 8]) F.box(x1 + 0.1, z ? 0.4 : 0.1, z, 0.5, 6.6, z ? 5 : 6.4, z ? lin('#e0a02f') : DARK, SIDE, 0.1);
        F.box(x1 + 2, 8, 0, 4.6, 0.6, 24, STONE);
        if (n > 2) {
          F.cyl(2, 0, 22, 5, 5, 13, 14, lin('#e6e0d2'));
          F.cyl(2, 13, 22, 5, 0.4, 2.6, 14, rf);
        }
        return { smoke };
      },
      depot(F, n) {
        F.box(-8, 0, 0, 24, 10, 34, lin('#cdd6cf'), SIDE, 0.6);
        F.box(-8, 10, 0, 25, 1.3, 35, lin('#3f7f78'), TOP, 0.4);
        for (let a = -12; a <= 12; a += 8) F.box(4.1, a === 4 ? 0.1 : 0.6, a, 0.5, a === 4 ? 6.8 : 6.2, a === 4 ? 6.4 : 5.4, a === 4 ? DARK : lin('#e0a02f'), SIDE, 0.1);
        for (let i = 0; i < 4; i++) F.box(-12, 11.3, -12 + i * 7.6, 6.6, 0.5, 4.8, lin('#3a4f6b'), [0, 0, 0.7, 0], 0.1);
        for (let i = 0; i < 3 + n * 2; i++) {
          const col = i % 4;
          F.box(9 - (i >> 2) * 0.4, (i >> 2) * 4.4, -22 + col * 3.8 + (col > 1 ? 32 : 0), 11, 4.2, 3.4, AWN[(i * 3) % 5], TOP, 0.15);
        }
        if (n > 1) F.box(-14, 0, 22, 12, 7, 8, lin('#dfa45a'), SIDE, 0.4);
        if (n > 1) F.box(-14, 7, 22, 12.8, 1, 8.8, WHITE, TOP, 0.3);
      },
      farm(F, n) {
        const barn = (x, z, s) => {
          F.box(x, 0, z, 13 * s, 8 * s, 18 * s, lin('#b4483a'), SIDE, 0.3);
          F.gable(x, 8 * s, z, 13 * s, 18 * s, 6.4 * s, 1.1, lin('#5a4a4a'), lin('#b4483a'));
          F.box(x + 6.6 * s, 0.3, z, 0.5, 6.2 * s, 6 * s, WHITE, SIDE, 0.1);
          F.box(x + 6.9 * s, 0.7, z, 0.3, 5.4 * s, 5 * s, lin('#8d3a30'), SIDE, 0.05);
        };
        barn(-7, -11, 1);
        F.box(-6, 0, 11, 10, 7, 13, lin('#f2e8d5'), SIDE, 0.3);
        F.gable(-6, 7, 11, 10, 13, 5, 1.2, lin('#8d5a3e'), lin('#f2e8d5'));
        for (const a of [7.5, 14.5]) F.win('x+', a, 2.4, -1, 2.4, 2.8, WHITE);
        F.box(-1, 0.4, 11, 0.4, 4.8, 2.4, AWN[1], SIDE, 0.1);
        F.box(-8, 9, 15, 1.9, 6, 1.9, BRICK);
        for (let i = 0; i < n; i++) {
          F.cyl(-19 + i * 0.6, 0, -4 + i * 7, 3, 3, 14 - i, 12, lin('#dfe3e0'), SIDE);
          F.cyl(-19 + i * 0.6, 14 - i, -4 + i * 7, 3, 0.4, 2, 12, lin('#9fb0b5'));
        }
        if (n > 2) barn(8, -20, 0.7);
        for (const [x, z] of [[8, -7], [11.6, -8.4], [9.6, -7.6]]) F.cyl(x, x === 9.6 ? 2.6 : 0, z, 1.5, 1.5, 2.6, 9, lin('#e2bd62'));
        // Rows of crops round the back.
        for (let i = 0; i < 6; i++) F.box(6 + i * 3, 0, 20, 1.5, 1.1, 11, lin(i % 2 ? '#9fb04a' : '#c9a93f'), [0, 0, 0.8, 0], 0.4);
        return { smoke: [[-8, 15.6, 15, 1]] };
      },
      lake(F, n) {
        const w = lin('#f3ead6');
        const r = lin('#8d5a3e');
        const L = 18 + n * 4;
        F.box(-6, 0, 0, 13, 12, L, w, SIDE, 0.4);
        F.gable(-6, 12, 0, 13, L, 7.4, 1.5, r, w);
        F.box(2, 0, 4, 9, 8.4, 11, w, SIDE, 0.4);
        F.sub([2, 0, 4], Math.PI / 2).gable(0, 8.4, 0, 11, 9, 5.4, 1.1, r, w);
        for (let z = -L / 2 + 3; z < L / 2 - 1; z += 5) {
          for (const y of [2.4, 7.4]) {
            F.win('x-', z, y, -12.5, 2.3, 2.8, WOOD);
            if (z < -3) F.win('x+', z, y, 0.5, 2.3, 2.8, WOOD);
          }
        }
        for (const z of [1.6, 6.4]) F.win('x+', z, 2.6, 6.5, 2.4, 3.4, WOOD);
        F.box(-8, 16, -L * 0.3, 2.3, 7, 2.3, BRICK);
        for (let i = 0; i < 3 + n; i++) {
          const x = 4.4 + (i % 3) * 4.6;
          const z = -8 - Math.floor(i / 3) * 6;
          F.cyl(x, 0, z, 0.2, 0.2, 4.4, 5, WOOD);
          F.cyl(x, 3.8, z, 2.6, 0.1, 1.3, 8, AWN[i % 5]);
        }
        return { smoke: [[-8, 23.8, -L * 0.3, 1]] };
      },
      green(F) {
        // A bandstand, a ring of path, big old trees and flower beds.
        const path = lin('#d9c7a4');
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * 6.2832;
          const b = ((i + 1) / 28) * 6.2832;
          const q = (t, r) => [Math.cos(t) * r, 0.18, Math.sin(t) * r];
          F.quad(q(a, 13), q(b, 13), q(b, 16), q(a, 16), path, [0, 0, 0.5, 0]);
        }
        F.quad([15, 0.19, -1.6], [15, 0.19, 1.6], [24, 0.19, 1.6], [24, 0.19, -1.6], path, [0, 0, 0.5, 0]);
        F.cyl(0, 0, 0, 5.4, 5.2, 1.2, 10, STONE);
        for (let i = 0; i < 10; i++) F.cyl(Math.cos(i * 0.6283) * 4.6, 1.2, Math.sin(i * 0.6283) * 4.6, 0.22, 0.22, 5, 5, WHITE, SIDE);
        F.cyl(0, 6.2, 0, 6, 0.3, 3.4, 10, lin('#3f7f78'));
        F.box(0, 9.4, 0, 0.8, 1, 0.8, lin('#ffcf70'), [KIND.bulb, 0, 0, 0], 0.2);
        for (let i = 0; i < 9; i++) {
          const a = 0.5 + i * 0.66;
          const r = 21.5 + (i % 3) * 2;
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          if (x > 12 && Math.abs(z) < 18.5) continue; // the car park
          F.cyl(x, 0, z, 0.7, 0.5, 4.4, 6, lin('#7d5b45'), SIDE, false);
          F.blob(x, 7, z, 3.8, 0.9, KIND.leaf, 1);
        }
        for (let i = 0; i < 12; i++) F.blob(Math.cos(i * 0.5236) * 9.4, 0.7, Math.sin(i * 0.5236) * 9.4, 1.2, 0.7, KIND.blossom);
      },
    };
    const cache = new Map();
    function place(type, size) {
      const key = type + size;
      if (!cache.has(key)) cache.set(key, build((F) => PLACE[type](F, size)));
      return cache.get(key);
    }
    /** Tents and stalls that stand on the village green while the fair is on. */
    const fair = build((F) => {
      for (let i = 0; i < 5; i++) {
        const a = 0.9 + i * 0.85;
        const x = Math.cos(a) * 14.5;
        const z = Math.sin(a) * 14.5;
        F.cyl(x, 0, z, 3, 3, 3.4, 8, i % 2 ? WHITE : AWN[i], SIDE, false);
        F.cyl(x, 3.4, z, 3.7, 0.1, 3.4, 8, i % 2 ? AWN[(i + 2) % 5] : WHITE);
        F.box(x, 6.8, z, 0.7, 0.7, 0.7, lin('#ffcf70'), [KIND.bulb, 0, 0, 0], 0.15);
      }
      for (const z of [-3, 3]) for (const x of [-1, 1]) F.quad([-21 + x * 8 - 0.5, 0, z], [-21 + x * 8 + 0.5, 0, z], [-20.5, 21, z], [-21.5, 21, z], WHITE, SIDE);
    });
    const wheel = build((F) => {
      const cols = ['#e5593f', '#f2b134', '#3f8f86', '#5b7fb8', '#e58fa3', '#8fae4f'].map(lin);
      for (const z of [-2, 2]) {
        const q = (t, rr) => [Math.cos(t) * rr, Math.sin(t) * rr, z];
        for (let i = 0; i < 24; i++) F.quad(q((i / 24) * 6.283, 17), q(((i + 1) / 24) * 6.283, 17), q(((i + 1) / 24) * 6.283, 16), q((i / 24) * 6.283, 16), WHITE, SIDE);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * 6.283;
          const c = Math.cos(a);
          const s = Math.sin(a);
          F.quad([c - s * 0.25, s + c * 0.25, z], [c * 16.4 - s * 0.25, s * 16.4 + c * 0.25, z], [c * 16.4 + s * 0.25, s * 16.4 - c * 0.25, z], [c + s * 0.25, s - c * 0.25, z], WHITE, SIDE);
          F.box(c * 16.6, s * 16.6 - 0.6, z * 1.12, 1.2, 1.2, 0.6, lin(i % 2 ? '#ffcf70' : '#ff9a62'), [KIND.bulb, 0, 0, 0], 0.2);
        }
      }
      for (let i = 0; i < 12; i++) F.box(Math.cos((i / 12) * 6.283) * 16.4, Math.sin((i / 12) * 6.283) * 16.4 - 2.4, 0, 3, 2.9, 3, cols[i % 6], [0, 0, 0.6, 0], 0.7);
    });
    /** A jetty with boats, for the lakeside inn: runs out along +x from the bank. */
    const jetty = build((F) => {
      F.box(14, 0.2, 0, 30, 0.7, 4.4, WOOD, TOP, 0.1);
      for (const a of [6, 14, 22, 28]) for (const b of [-1.8, 1.8]) F.cyl(a, -7, b, 0.4, 0.4, 8.4, 5, WOOD, SIDE);
      const boat = (x, z, yaw, c) => {
        const Q = F.sub([x, -2.2, z], yaw);
        Q.box(0, 0, 0, 8.4, 1.4, 3.2, WHITE, SIDE, 0.6);
        Q.box(0, 1.1, 0, 7.4, 0.6, 2.6, c, [0, 0, 0.6, 0], 0.2);
        Q.cyl(0.6, 1.5, 0, 0.18, 0.12, 8.4, 5, WOOD, SIDE);
        Q.tri([0.4, 9.4, 0], [0.4, 2.6, 0], [-3.8, 2.8, 0.6], WHITE, SIDE);
      };
      boat(22, 5.4, 0.1, AWN[0]);
      boat(28, -5.6, -0.2, AWN[1]);
      boat(37, 7, 1.2, AWN[3]);
    });

    // ---------------------------------------------------------------- trees
    const bark = lin('#7d5b45');
    const trees = [
      build((F) => {
        F.cyl(0, 0, 0, 0.7, 0.45, 5, 5, bark, SIDE, false);
        F.blob(0, 7.4, 0, 3.8, 0.95, KIND.leaf, 1, 0.1);
        F.blob(2, 5.8, 1.2, 2.6, 0.9, KIND.leaf, 0, 0.42);
        F.blob(-1.9, 6, 1, 2.5, 0.9, KIND.leaf, 0, 0.65);
        F.blob(0.2, 5.8, -2.2, 2.6, 0.9, KIND.leaf, 0, 0.85);
      }),
      build((F, G) => {
        F.cyl(0, 0, 0, 0.6, 0.5, 2.6, 5, bark, SIDE, false);
        const n = 8;
        for (let i = 0; i < 4; i++) {
          const r = 4 - i * 0.85;
          const y = 1.9 + i * 2.8;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * 6.283;
            const m = a + 3.1416 / n;
            const b = a + 6.283 / n;
            const q = (t, rr, yy) => [Math.cos(t) * rr, yy, Math.sin(t) * rr];
            const tip = [0, y + 4.4, 0];
            const mid = q(m, r * 0.86, y - 0.55);
            for (const v of [q(a, r, y), tip, mid, mid, tip, q(b, r, y)]) {
              const l = Math.hypot(v[0], v[2]) || 1;
              const top = v === tip;
              G.v(v, top ? [Math.cos(m) * 0.7, 0.7, Math.sin(m) * 0.7] : [(v[0] / l) * 0.85, 0.5, (v[2] / l) * 0.85], ones, [KIND.pine, (i * 0.27) % 1, 1, top ? 1 : 0.35]);
            }
          }
        }
      }),
      build((F) => {
        F.cyl(0, 0, 0, 0.42, 0.3, 5.4, 5, lin('#e2d8c8'), SIDE, false);
        F.blob(0, 7, 0, 2.6, 1.25, KIND.leaf, 1, 0.55);
        F.blob(0.5, 10.4, 0.2, 1.9, 1.2, KIND.leaf, 0, 0.2);
        F.blob(-0.9, 5.2, 0.7, 1.7, 1, KIND.leaf, 0, 0.8);
      }),
    ];

    // ---------------------------------------------------------------- vehicles
    const vehicles = {};
    const P4 = [KIND.paint, 0, 1, 0];
    const wheels = (F, xs, z, r) => {
      for (const x of xs) {
        for (const q of [-1, 1]) {
          const p = (t, zz) => [x + Math.cos(t) * r, r + Math.sin(t) * r, zz];
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * 6.283;
            const b = ((i + 1) / 8) * 6.283;
            F.quad(p(a, q * z), p(b, q * z), p(b, q * (z - 1)), p(a, q * (z - 1)), DARK, SIDE);
            F.tri([x, r, q * z], p(a, q * z), p(b, q * z), DARK, SIDE);
          }
        }
      }
    };
    const lamps = (F, xf, xb, y, z) => {
      for (const q of [-1, 1]) {
        F.box(xf, y, q * z, 0.5, 0.9, 1.3, lin('#fff2cf'), [KIND.head, 0, 0, 0], 0.1);
        F.box(xb, y, q * z, 0.5, 0.8, 1.3, lin('#c8362c'), [KIND.tail, 0, 0, 0], 0.1);
      }
    };
    vehicles.car = build((F) => {
      F.box(0, 1, 0, 9, 2.3, 4.7, WHITE, P4, 0.75);
      F.box(-0.5, 3, 0, 5.2, 2.2, 4.1, GLASS, [KIND.window, 2, 0, 0], 0.8);
      F.box(-0.5, 4.5, 0, 4.1, 0.9, 3.7, WHITE, P4, 0.4);
      wheels(F, [-2.8, 2.8], 2.45, 1.05);
      lamps(F, 4.4, -4.4, 1.8, 1.5);
    });
    const lorry = (len, w, h, cargo) =>
      build((F) => {
        const f = len / 2;
        F.box(f - 2, 1, 0, 4, 5, w - 0.6, WHITE, P4, 0.7);
        F.box(f - 0.55, 3.5, 0, 1.6, 1.9, w - 1.1, GLASS, [KIND.window, 2, 0, 0], 0.3);
        F.box(-2.2, 1.2, 0, len - 4.6, 0.8, w - 0.6, DARK, SIDE, 0.1);
        F.box(-2.2, 2, 0, len - 4.6, h, w, lin(cargo), TOP, 0.4);
        F.box(-2.2, 2 + h * 0.4, 0, len - 5.6, h * 0.22, w + 0.12, WHITE, P4, 0.05);
        wheels(F, len > 16 ? [f - 2.4, -f + 5.6, -f + 2.6] : [f - 2.4, -f + 2.6], w / 2, 1.2);
        lamps(F, f, -f - 0.1, 1.8, w / 2 - 1);
      });
    vehicles.van = lorry(11, 5.4, 4.6, '#f3ead8');
    vehicles.hauler = lorry(14, 5.8, 5.6, '#eadfc8');
    vehicles.freighter = lorry(20, 6.2, 6.6, '#e8dcc6');

    // ---------------------------------------------------------------- street furniture
    const lamp = build((F) => {
      F.cyl(0, 0, 0, 0.45, 0.28, 11, 5, IRON, SIDE);
      F.box(2, 10.8, 0, 4.4, 0.45, 0.45, IRON, [0, 0, 0.4, 0], 0.1);
      F.box(3.9, 9.7, 0, 1.9, 1.1, 1.5, lin('#ffd9a0'), [KIND.lamp, 0, 0, 0], 0.3);
    });
    const bulb = build((F) => F.box(0, 0, 0, 0.7, 1.25, 1.35, ones, [KIND.signal, 0, 0, 0], 0.3));

    const WALLS = ['#f7ead2', '#f1d3b4', '#e9e6dc', '#d9e0c8', '#f3c9b0', '#cfdde0', '#f6dc9e', '#e6b9a4'].map(lin);
    const ROOFS = ['#b8583f', '#a34a3c', '#7b4a42', '#5c6672', '#8d5a3e', '#c26b45', '#4d6c70', '#96604a'].map(lin);
    /** A road sign on two posts, 1.2 above the ground at its foot. The board's front is the +x side. */
    const signpost = build((F) => {
      for (const q of [-1, 1]) F.box(0, -1, q * 5.4, 0.6, 9.6, 0.6, IRON, SIDE, 0.05);
      F.box(0, 3.4, 0, 0.5, 5.4, 13.6, lin('#3b4d48'), SIDE, 0.1);
    });
    return { KIND, Geo, lin, signpost, homes, place, fair, wheel, jetty, trees, vehicles, lamp, bulb, WALLS, ROOFS, AWN, colours: { WHITE, STONE, DARK, WOOD, IRON, BRICK }, SIDE, TOP };
  };
})(window.WorkGames);
