// Blackseam models: the guns in your hands, the monsters, and everything standing about in the mine, all built in code
// from tapered boxes and tubes wearing painted 64 x 64 skins. No model files.
//
//   const M = BS.makeModels(THREE, layerOf)
//   M.gun(id)        { o: group, P: named moving parts, muzzle, pose(state) } in camera space: right, up, towards you
//   M.monster(type)  { o: group, P: named parts } facing +z, feet at 0; the parts are rigid, so a kill can come apart
//   M.scenery(L, g)  bakes the props that never move into one geometry
//
// Skins are named layers of the texture array; BS.SKINS paints them (render.js adds them after the walls and floors).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ================================================================ skins
  BS.paintSkins = function paintSkins() {
    const art = BS.art;
    const { R, c } = art;
    const dither = (x, y) => (art.BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 1.2;
    const skin = (ramp, base, amp, line) => art.tex((x, y) => {
      const n = art.fbm(x, y, ramp * 7 + 3, 16);
      const crack = line === undefined ? 0 : art.ridge(x, y, 91, 32);
      if (crack > 0.955) return c(line, crack > 0.98 ? 12 : 8);
      return c(ramp, clamp(Math.round(base + (n - 0.5) * amp + dither(x, y)), 1, 15));
    });
    /** Brushed or machined metal: fine streaks one way, a scratch here and there, a line of wear at the edge of each tile. */
    const metal = (ramp, base, amp) => art.tex((x, y) => {
      const streak = art.vnoise(x, y * 8, 32, 64, ramp + 40) - 0.5;
      const n = art.fbm(x, y, ramp * 5 + 11, 16) - 0.5;
      const scratch = art.ridge(x, y * 2, ramp + 60, 16) > 0.97 ? 3 : 0;
      return c(ramp, clamp(Math.round(base + streak * amp + n * amp * 0.7 + scratch + dither(x, y) * 0.7), 1, 15));
    });
    const wood = art.tex((x, y) => {
      const n = art.vnoise(x * 6, y, 64, 16, 21) * 4 + art.fbm(x, y, 22, 16) * 5;
      return c(R.earth, clamp(Math.round(4 + n + (x % 16 === 0 ? -3 : 0) + dither(x, y)), 1, 15));
    });
    const knurl = (ramp, base) => art.tex((x, y) => c(ramp, clamp(base + ((x + y) % 4 === 0 ? -3 : (x - y + 64) % 4 === 0 ? -2 : 1), 1, 15)));
    const leather = art.tex((x, y) => {
      const n = art.fbm(x, y, 77, 8);
      return c(R.rust, clamp(Math.round(6.5 + (n - 0.5) * 6 + (art.ridge(x, y, 78, 16) > 0.93 ? -3 : 0) + dither(x, y)), 1, 15));
    });
    const cloth = (ramp, base) => art.tex((x, y) => c(ramp, clamp(Math.round(base + ((x ^ y) & 1 ? 0.8 : -0.8) + (art.fbm(x, y, ramp + 90, 16) - 0.5) * 7), 1, 15)));
    const crate = art.tex((x, y) => {
      const edge = Math.min(x, y, 63 - x, 63 - y);
      const brace = Math.abs(x - y) < 5 && edge >= 7;
      const n = art.vnoise(x, y * 6, 16, 64, 31) * 3;
      const lift = edge < 7 ? 2 : brace ? 1.5 : 0;
      const dark = edge === 7 || (edge > 7 && (Math.abs(x - y) === 5)) || (edge >= 7 && !brace && y % 14 === 0) ? -4 : 0;
      return c(R.earth, clamp(Math.round(5.5 + n + lift + dark + dither(x, y)), 1, 15));
    });
    return {
      steel: metal(R.steel, 7, 7), dark: metal(R.steel, 3, 4), iron: metal(R.stone, 6, 6), brass: metal(R.gold, 7.5, 6), rust: skin(R.rust, 8, 8), paint: metal(R.rust, 8.5, 5),
      wood, grip: knurl(R.rust, 5), knurl: knurl(R.steel, 5), leather, sleeve: cloth(R.teal, 6), coat: cloth(R.steel, 6), shirt: cloth(R.bone, 7), hat: cloth(R.earth, 6), vest: cloth(R.rust, 8), crate,
      stone: skin(R.stone, 5, 8), gold: skin(R.gold, 10, 7), bone: skin(R.bone, 12, 5), earth: skin(R.earth, 7, 8), hide: skin(R.rust, 7, 9), gum: skin(R.blood, 5, 6), violet: skin(R.violet, 8, 9),
      crack: skin(R.stone, 5, 7, R.fire), red: skin(R.blood, 9, 5), glowFire: skin(R.fire, 12, 4), glowIce: skin(R.ice, 13, 4), glowRed: skin(R.fire, 7, 3), glowWhite: skin(R.white, 13, 3), glowAcid: skin(R.acid, 12, 3),
    };
  };

  BS.makeModels = function makeModels(THREE, layerOf) {
    const { hash } = BS.art;

    // ================================================================ the kit: shapes pushed through a movable frame
    class Shape {
      /** dens: texels per block, as a multiple of the 64 the walls have. A gun a hand's breadth away needs more. */
      constructor(dens = 1) {
        Object.assign(this, { pos: [], nor: [], uv: [], lay: [], idx: [], dens, m: new THREE.Matrix4(), pick: [] });
      }
      /** Everything drawn inside fn is moved to (x, y, z) and turned by (rx, ry, rz). */
      at(x, y, z, rx, ry, rz, fn) {
        const was = this.m;
        const t = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
        t.setPosition(x, y, z);
        this.m = was.clone().multiply(t);
        fn(this);
        this.m = was;
        return this;
      }
      quad(layer, pts, mid, qu, qv) {
        const lay = layerOf[layer];
        if (lay === undefined) throw new Error(`no skin called ${layer}`);
        const v = pts.map((q) => new THREE.Vector3(...q).applyMatrix4(this.m));
        const c = new THREE.Vector3(...mid).applyMatrix4(this.m);
        const n = v[1].clone().sub(v[0]).cross(v[3].clone().sub(v[0]));
        if (n.lengthSq() < 1e-14) n.copy(v[1]).sub(v[0]).cross(v[2].clone().sub(v[0])); // the end of a tube is made of triangles
        n.normalize();
        const f = v[0].clone().add(v[2]).multiplyScalar(0.5);
        if (n.dot(f.clone().sub(c)) < 0) n.negate();
        const base = this.pos.length / 3;
        const uo = hash(base, 3, 9);
        const vo = hash(base, 5, 9);
        const D = this.dens;
        [[0, qv], [qu, qv], [qu, 0], [0, 0]].forEach(([a, b], k) => {
          this.pos.push(v[k].x, v[k].y, v[k].z);
          this.nor.push(n.x, n.y, n.z);
          this.uv.push(qu === 1 && layer === 'crate' ? a : uo + a * D, layer === 'crate' ? b : vo + b * D);
          this.lay.push(lay);
        });
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      /** A box with its base centre at (x, y, z), a bottom size (w, d) and a top size (tw, td). */
      box(layer, x, y, z, w, h, d, tw = w, td = d, tz = 0) {
        const b = [[-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2]].map((q) => [x + q[0], y, z + q[2]]);
        const t = [[-tw / 2, h, -td / 2], [tw / 2, h, -td / 2], [tw / 2, h, td / 2], [-tw / 2, h, td / 2]].map((q) => [x + q[0], y + h, z + q[2] + tz]);
        const mid = [x, y + h / 2, z + tz / 2];
        const whole = layer === 'crate';
        for (const [pts, qu, qv] of [[[b[1], b[0], t[0], t[1]], w, h], [[b[2], b[1], t[1], t[2]], d, h], [[b[3], b[2], t[2], t[3]], w, h], [[b[0], b[3], t[3], t[0]], d, h], [[t[0], t[3], t[2], t[1]], td, tw], [[b[0], b[1], b[2], b[3]], w, d]]) this.quad(layer, pts, mid, whole ? 1 : qu, whole ? 1 : qv);
        return this;
      }
      /** A tube of n sides. axis 'y' stands it up from its base, 'z' lays it from z towards you. r0, r1: the radius at each end. */
      tube(layer, axis, x, y, z, r0, r1, len, n = 8, caps = 3) {
        const P = (a, r, t) => (axis === 'y' ? [x + Math.cos(a) * r, y + t, z + Math.sin(a) * r] : axis === 'z' ? [x + Math.cos(a) * r, y + Math.sin(a) * r, z + t] : [x + t, y + Math.cos(a) * r, z + Math.sin(a) * r]);
        const mid = P(0, 0, len / 2);
        const off = Math.PI / n;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + off;
          const b = ((k + 1) / n) * Math.PI * 2 + off;
          const side = (Math.PI * (r0 + r1)) / n;
          this.quad(layer, [P(a, r0, 0), P(b, r0, 0), P(b, r1, len), P(a, r1, len)], mid, side, len);
          if (caps & 1 && r0 > 0) this.quad(layer, [P(0, 0, 0), P(a, r0, 0), P(b, r0, 0), P(0, 0, 0)], P(0, 0, len / 2), r0, r0);
          if (caps & 2 && r1 > 0) this.quad(layer, [P(0, 0, len), P(a, r1, len), P(b, r1, len), P(0, 0, len)], P(0, 0, len / 2), r1, r1);
        }
        return this;
      }
      geometry() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setAttribute('lay', new THREE.Float32BufferAttribute(this.lay, 1));
        g.setIndex(this.idx);
        g.computeBoundingSphere();
        return g;
      }
    }

    // Geometry is built once per kind and shared; only the material differs from one monster to the next.
    const cache = new Map();
    /** A part: a mesh on its own pivot. key must be unique to the shape. */
    function part(parent, P, key, name, x, y, z, dens, build, mat) {
      const id = `${key}.${name}`;
      if (!cache.has(id)) {
        const s = new Shape(dens);
        build(s);
        cache.set(id, s.geometry());
      }
      const m = new THREE.Mesh(cache.get(id), mat);
      m.position.set(x, y, z);
      m.userData.rest = [x, y, z];
      parent.add(m);
      P[name] = m;
      return m;
    }

    // ================================================================ the guns
    // Camera space: x right, y up, -z ahead. A gun is about as long as a forearm; the camera that draws it has its own,
    // narrower lens, so nothing near the edge is stretched.
    const GD = 5; // skin detail

    let fistOff = false; // guns lying on the ground have no hands on them
    /** A gloved fist round a grip at the origin, with the sleeve running back to (sx, sy, sz). s: 1 right hand, -1 left. */
    function fist(g, s, sx, sy, sz) {
      if (fistOff) return;
      g.box('leather', 0, -0.034, 0.004, 0.046, 0.07, 0.05, 0.05, 0.054); // palm
      for (let k = 0; k < 4; k++) {
        const y = 0.02 - k * 0.0165;
        g.box('leather', -0.006 * s, y - 0.007, -0.031, 0.05, 0.0145, 0.022, 0.046, 0.018);
        g.box('leather', -0.03 * s, y - 0.007, -0.017, 0.014, 0.0145, 0.03);
      }
      g.at(-0.016 * s, 0.03, 0.004, -0.5, 0, 0.35 * s, (q) => q.box('leather', 0, 0, 0, 0.018, 0.017, 0.046, 0.016, 0.04));
      g.box('dark', 0.02 * s, 0.01, 0.004, 0.012, 0.02, 0.05);
      // cuff, buckle and sleeve
      const len = Math.hypot(sx, sy, sz);
      const rx = Math.atan2(-sy, Math.hypot(sx, sz));
      const ry = Math.atan2(sx, sz);
      g.at(0, -0.012, 0.024, rx, ry, 0, (q) => {
        q.tube('leather', 'z', 0, 0, 0, 0.031, 0.04, 0.05, 8, 0);
        q.tube('brass', 'z', 0, 0, 0.018, 0.0385, 0.0395, 0.013, 8, 0);
        q.box('brass', 0, 0.03, 0.0245, 0.02, 0.012, 0.018);
        q.tube('sleeve', 'z', 0, 0, 0.045, 0.037, 0.058, len, 8, 1);
      });
    }

    const GUNS = {
      // ---------------------------------------------------------------- pick: a curved steel head on a long ash handle
      pick(part) {
        part('arm', 0, 0, 0, (g) => {
          g.tube('wood', 'y', 0, -0.12, 0, 0.0135, 0.0125, 0.4, 6);
          g.box('leather', 0, -0.015, 0, 0.031, 0.075, 0.033);
          g.box('iron', 0, 0.225, 0, 0.042, 0.05, 0.05, 0.036, 0.044);
          g.box('brass', 0, 0.272, 0, 0.03, 0.012, 0.034);
          g.box('iron', 0, 0.2, 0, 0.03, 0.028, 0.034);
          // the head: a point ahead and a chisel behind, each bent in three steps
          const bend = (dir, last) => {
            let z = 0.018 * dir;
            let y = 0.25;
            let a = -0.1;
            [[0.06, 0.036, 0.03], [0.058, 0.03, 0.025], [0.056, 0.022, 0.019], [0.05, 0.014, 0.012]].forEach(([l, t, wd], k) => {
              g.at(0, y, z, dir > 0 ? Math.PI / 2 - a : -Math.PI / 2 + a, 0, 0, (q) => q.box('steel', 0, -0.004, 0, wd * 1.15, l + 0.008, t, k === 3 ? (last ? 0.034 : 0.003) : wd, k === 3 ? 0.004 : t * 0.78));
              z += Math.cos(a) * l * dir;
              y += Math.sin(a) * l;
              a -= 0.24;
            });
          };
          bend(-1, false);
          bend(1, true);
          g.at(0, 0, 0, 0, 0, 0, (q) => fist(q, 1, 0.05, -0.2, 0.2));
        });
        return { rest: [0.17, -0.165, -0.36, 0.12, 0.42, -0.16], muzzle: [0, 0.24, -0.2] };
      },
      // ---------------------------------------------------------------- rivet pistol: brass nozzle, serrated slide, air hose
      pistol(part) {
        part('frame', 0, 0, 0, (g) => {
          g.box('dark', 0, -0.022, -0.045, 0.034, 0.026, 0.2, 0.036, 0.2);
          g.at(0, -0.016, 0.028, 0.28, 0, 0, (q) => q.box('grip', 0, -0.1, 0, 0.03, 0.1, 0.044, 0.032, 0.05));
          g.box('dark', 0, -0.052, -0.03, 0.007, 0.007, 0.052);
          g.box('dark', 0, -0.05, -0.053, 0.007, 0.03, 0.007);
          g.at(0, -0.022, -0.028, -0.3, 0, 0, (q) => q.box('steel', 0, -0.024, 0, 0.008, 0.026, 0.008));
          // the drum of rivets under the barrel
          g.tube('brass', 'z', 0, -0.03, -0.128, 0.02, 0.02, 0.058, 8);
          for (let k = 0; k < 6; k++) g.tube('steel', 'z', Math.cos(k * 1.047) * 0.0125, -0.03 + Math.sin(k * 1.047) * 0.0125, -0.1335, 0.0036, 0.0036, 0.007, 5);
          // gauge on the left
          g.tube('brass', 'x', -0.034, 0.012, 0.014, 0.0165, 0.0165, 0.014, 8);
          g.tube('glowIce', 'x', -0.0355, 0.012, 0.014, 0.012, 0.012, 0.004, 8);
          g.box('dark', -0.036, 0.012, 0.014, 0.003, 0.011, 0.003);
          // air hose out of the back, looping down to the right
          let a = 0;
          let x = 0.012;
          let y = 0.012;
          let z = 0.054;
          for (let k = 0; k < 9; k++) {
            const sy = Math.cos(a) * 0.004 - Math.sin(a) * 0.02;
            const sz = Math.cos(a) * 0.02;
            g.at(x, y, z, a, 0.35, 0, (q) => q.tube(k & 1 ? 'dark' : 'iron', 'z', 0, 0, -0.003, 0.0088, 0.0088, 0.026, 6, 0));
            x += 0.0075;
            y += sy;
            z += sz;
            a += 0.24;
          }
          g.at(0, -0.062, 0.042, 0.24, 0, 0, (q) => fist(q, 1, 0.06, -0.14, 0.24));
        });
        part('slide', 0, 0, 0, (g) => {
          g.box('steel', 0, 0.002, -0.045, 0.036, 0.024, 0.204, 0.036, 0.204);
          g.box('steel', 0, 0.026, -0.045, 0.036, 0.009, 0.204, 0.022, 0.198);
          for (let k = 0; k < 6; k++) g.box('dark', 0, 0.004, 0.012 + k * 0.0072, 0.0385, 0.02, 0.0026);
          g.box('dark', 0.0168, 0.009, -0.05, 0.004, 0.013, 0.044);
          g.box('brass', 0, 0.034, 0.045, 0.016, 0.008, 0.007);
          g.box('brass', 0, 0.034, -0.136, 0.005, 0.01, 0.008);
        });
        part('nozzle', 0, 0, 0, (g) => {
          g.tube('brass', 'z', 0, 0.014, -0.166, 0.0155, 0.0195, 0.022, 8);
          g.tube('brass', 'z', 0, 0.014, -0.212, 0.0125, 0.0145, 0.048, 8);
          g.tube('dark', 'z', 0, 0.014, -0.2135, 0.0075, 0.0075, 0.006, 8);
          g.tube('steel', 'z', 0, 0.014, -0.196, 0.0165, 0.0165, 0.007, 8);
        });
        return { rest: [0.112, -0.102, -0.35, 0.02, 0.05, 0], muzzle: [0, 0.014, -0.24] };
      },
      // ---------------------------------------------------------------- scattergun: long vented barrel, ridged pump
      scattergun(part) {
        part('frame', 0, 0, 0, (g) => {
          g.tube('steel', 'z', 0, 0.022, -0.36, 0.0165, 0.0165, 0.34, 8, 1);
          g.tube('dark', 'z', 0, 0.022, -0.3625, 0.0115, 0.0115, 0.006, 8);
          g.tube('dark', 'z', 0, 0.022, -0.35, 0.0195, 0.0195, 0.016, 8);
          g.tube('iron', 'z', 0, -0.014, -0.335, 0.0125, 0.0125, 0.32, 8, 1);
          g.tube('brass', 'z', 0, -0.014, -0.342, 0.0145, 0.0145, 0.012, 8);
          g.box('dark', 0, 0.039, -0.19, 0.012, 0.008, 0.3); // vented rib
          for (let k = 0; k < 8; k++) g.box('steel', 0, 0.045, -0.325 + k * 0.038, 0.013, 0.005, 0.02);
          g.box('brass', 0, 0.048, -0.342, 0.006, 0.01, 0.006);
          // receiver, with a rack of shells on its side
          g.box('iron', 0, -0.03, 0.03, 0.046, 0.058, 0.13, 0.046, 0.13);
          g.box('iron', 0, 0.028, 0.03, 0.046, 0.013, 0.13, 0.026, 0.12);
          g.box('dark', 0.0225, 0, 0.02, 0.004, 0.022, 0.056);
          for (let k = 0; k < 4; k++) {
            g.tube('red', 'y', -0.0295, -0.021, -0.012 + k * 0.0215, 0.0085, 0.0085, 0.036, 6);
            g.tube('brass', 'y', -0.0295, -0.028, -0.012 + k * 0.0215, 0.0092, 0.0092, 0.009, 6);
          }
          // stock running back past your shoulder
          g.at(0, -0.014, 0.09, 0.2, 0, 0, (q) => {
            q.box('wood', 0, -0.03, 0.07, 0.034, 0.044, 0.15, 0.03, 0.15);
            q.box('wood', 0, -0.075, 0.2, 0.036, 0.09, 0.14, 0.03, 0.14);
          });
          g.at(0.004, -0.044, 0.1, 0.45, 0, 0, (q) => fist(q, 1, 0.06, -0.12, 0.2));
        });
        part('pump', 0, 0, 0, (g) => {
          g.box('wood', 0, -0.036, -0.19, 0.046, 0.034, 0.12, 0.05, 0.12);
          for (let k = 0; k < 6; k++) g.box('dark', 0, -0.0375, -0.24 + k * 0.0195, 0.0515, 0.036, 0.006);
          g.at(-0.008, -0.036, -0.18, 0.1, 0, 1.25, (q) => fist(q, -1, -0.2, -0.1, 0.16));
        });
        return { rest: [0.11, -0.125, -0.3, 0.015, 0.06, 0], muzzle: [0, 0.022, -0.4] };
      },
      // ---------------------------------------------------------------- spinner: a ring of barrels that turns, belt-fed
      spinner(part) {
        part('ring', 0, 0.012, 0, (g) => {
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            g.tube('steel', 'z', Math.cos(a) * 0.031, Math.sin(a) * 0.031, -0.31, 0.0105, 0.0105, 0.27, 6, 1);
            g.tube('dark', 'z', Math.cos(a) * 0.031, Math.sin(a) * 0.031, -0.3125, 0.0065, 0.0065, 0.005, 6);
          }
          g.tube('iron', 'z', 0, 0, -0.29, 0.014, 0.014, 0.25, 6);
          for (const z of [-0.292, -0.17]) g.tube('brass', 'z', 0, 0, z, 0.0465, 0.0465, 0.013, 12);
          for (let k = 0; k < 6; k++) g.box('dark', Math.cos((k + 0.5) * 1.047) * 0.04, Math.sin((k + 0.5) * 1.047) * 0.04 - 0.003, -0.2925, 0.006, 0.006, 0.004);
        });
        part('frame', 0, 0, 0, (g) => {
          g.tube('iron', 'z', 0, 0.012, -0.055, 0.052, 0.056, 0.05, 10);
          g.tube('dark', 'z', 0, 0.012, -0.006, 0.047, 0.047, 0.09, 10);
          g.tube('iron', 'z', 0, 0.012, 0.075, 0.053, 0.04, 0.04, 10);
          g.tube('brass', 'z', 0, 0.012, 0.03, 0.0495, 0.0495, 0.01, 10);
          for (let k = 0; k < 5; k++) g.box('iron', -0.03 + k * 0.015, 0.055, 0.02, 0.005, 0.012, 0.07); // cooling fins
          // carrying handle
          g.box('iron', -0.012, 0.062, -0.03, 0.012, 0.045, 0.012);
          g.box('iron', -0.012, 0.062, 0.06, 0.012, 0.045, 0.012);
          g.box('wood', -0.012, 0.104, 0.015, 0.02, 0.018, 0.11);
          // ammunition box and the belt out of it
          g.box('paint', 0.105, -0.055, 0.02, 0.07, 0.085, 0.12);
          g.box('brass', 0.105, 0.012, 0.02, 0.0725, 0.007, 0.1225);
          g.box('brass', 0.105, -0.045, 0.02, 0.0725, 0.007, 0.1225);
          g.box('wood', -0.02, -0.06, -0.035, 0.04, 0.03, 0.07); // and the left hand steadies it from below
          g.at(-0.026, -0.066, -0.035, 0.1, 0, 1.15, (q) => fist(q, -1, -0.2, -0.12, 0.18));
          g.at(0.012, -0.05, 0.115, 0.5, 0, 0, (q) => fist(q, 1, 0.08, -0.12, 0.18));
        });
        part('belt', 0, 0, 0, (g) => {
          for (let k = 0; k < 7; k++) {
            const t = k / 6;
            g.tube('brass', 'z', 0.052 + t * 0.045, 0.018 + Math.sin(t * Math.PI) * 0.03 + t * 0.014, -0.008, 0.0056, 0.0056, 0.046, 6);
            g.tube('steel', 'z', 0.052 + t * 0.045, 0.018 + Math.sin(t * Math.PI) * 0.03 + t * 0.014, -0.022, 0.002, 0.0052, 0.015, 6);
          }
        });
        return { rest: [0.085, -0.178, -0.32, 0.04, 0.07, 0], muzzle: [0, 0.043, -0.34] };
      },
      // ---------------------------------------------------------------- thumper: a fat mortar tube fed with red charges
      thumper(part) {
        part('frame', 0, 0, 0, (g) => {
          g.tube('paint', 'z', 0, 0.01, -0.24, 0.053, 0.056, 0.2, 8, 0);
          g.tube('dark', 'z', 0, 0.01, -0.236, 0.043, 0.043, 0.19, 8, 0); // the bore
          for (const z of [-0.215, -0.06]) g.tube('brass', 'z', 0, 0.01, z, 0.0585, 0.0585, 0.014, 8);
          g.tube('steel', 'z', 0, 0.01, -0.262, 0.062, 0.062, 0.028, 8, 0);
          g.tube('steel', 'z', 0, 0.01, -0.262, 0.045, 0.045, 0.028, 8, 0);
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            g.quad('steel', [[Math.cos(a) * 0.062, 0.01 + Math.sin(a) * 0.062, -0.262], [Math.cos(a + 0.785) * 0.062, 0.01 + Math.sin(a + 0.785) * 0.062, -0.262], [Math.cos(a + 0.785) * 0.045, 0.01 + Math.sin(a + 0.785) * 0.045, -0.262], [Math.cos(a) * 0.045, 0.01 + Math.sin(a) * 0.045, -0.262]], [0, 0.01, 0], 0.04, 0.02);
          }
          // breech block, with a window you can see the next charge through
          g.box('iron', 0, -0.045, 0.02, 0.088, 0.03, 0.12);
          g.box('iron', 0, 0.045, 0.02, 0.088, 0.024, 0.12, 0.066, 0.11);
          g.box('iron', 0.038, -0.02, 0.02, 0.014, 0.07, 0.12);
          for (const z of [-0.035, 0.07]) g.box('iron', -0.038, -0.02, z, 0.014, 0.07, 0.024);
          g.box('brass', 0, 0.069, 0.05, 0.02, 0.02, 0.012); // sight
          g.box('brass', 0, 0.071, -0.2, 0.008, 0.022, 0.008);
          g.box('wood', 0, -0.07, -0.13, 0.042, 0.03, 0.1, 0.05, 0.1);
          g.at(-0.006, -0.072, -0.13, 0.1, 0, 1.2, (q) => fist(q, -1, -0.2, -0.12, 0.2));
          g.at(0.006, -0.085, 0.07, 0.35, 0, 0, (q) => {
            q.box('grip', 0, -0.035, 0, 0.03, 0.09, 0.044);
            fist(q, 1, 0.07, -0.12, 0.2);
          });
        });
        part('charge', 0, 0, 0, (g) => {
          g.tube('red', 'z', 0, 0.012, -0.03, 0.033, 0.033, 0.09, 8);
          g.tube('bone', 'z', 0, 0.012, 0.006, 0.0338, 0.0338, 0.018, 8);
          g.tube('brass', 'z', 0, 0.012, 0.056, 0.018, 0.012, 0.014, 6);
        });
        part('lid', 0, 0.045, 0.082, (g) => {
          g.box('steel', 0, -0.075, 0.006, 0.08, 0.078, 0.014);
          g.box('glowRed', 0.022, -0.02, 0.0135, 0.012, 0.012, 0.003);
          g.box('dark', 0, -0.06, 0.016, 0.03, 0.02, 0.014);
        });
        return { rest: [0.105, -0.145, -0.31, 0.03, 0.08, 0], muzzle: [0, 0.01, -0.3] };
      },
      // ---------------------------------------------------------------- sunlamp: a big brass reflector fed by a cold cell
      sunlamp(part) {
        part('frame', 0, 0, 0, (g) => {
          g.tube('iron', 'z', 0, 0.01, -0.13, 0.017, 0.02, 0.2, 8);
          for (let k = 0; k < 5; k++) g.tube('brass', 'z', 0, 0.01, -0.09 + k * 0.021, 0.0245, 0.0245, 0.008, 8); // coil
          g.tube('glowFire', 'z', 0, 0.01, -0.122, 0.0235, 0.0235, 0.012, 8, 0); // light leaking out behind the dish
          g.box('dark', 0, -0.022, 0.02, 0.04, 0.03, 0.1);
          g.box('iron', 0.054, -0.028, 0.02, 0.05, 0.075, 0.075);
          g.box('brass', 0.054, 0.047, 0.02, 0.053, 0.008, 0.078);
          g.box('brass', 0.054, -0.034, 0.02, 0.053, 0.008, 0.078);
          g.at(0.002, -0.05, 0.045, 0.3, 0, 0, (q) => {
            q.box('grip', 0, -0.045, 0, 0.028, 0.09, 0.04);
            fist(q, 1, 0.06, -0.14, 0.22);
          });
          g.at(-0.004, -0.018, -0.085, 0.1, 0, 1.2, (q) => fist(q, -1, -0.2, -0.13, 0.22));
        });
        part('dish', 0, 0.01, -0.13, (g) => {
          // the reflector: petals of brass, dished, with a rolled rim
          const N = 12;
          const rings = [[0.02, 0], [0.05, -0.012], [0.078, -0.04], [0.09, -0.075]];
          for (let k = 0; k < N; k++) {
            const a = (k / N) * Math.PI * 2;
            const b = ((k + 1) / N) * Math.PI * 2;
            for (let r = 0; r < 3; r++) {
              const [r0, z0] = rings[r];
              const [r1, z1] = rings[r + 1];
              const P = (t, q, z) => [Math.cos(t) * q, Math.sin(t) * q, z];
              g.quad(k & 1 ? 'brass' : 'gold', [P(a, r0, z0), P(b, r0, z0), P(b, r1, z1), P(a, r1, z1)], [0, 0, -0.2], r1 * 0.5, 0.04);
              g.quad(k % 3 ? 'brass' : 'iron', [P(a, r0, z0 + 0.006), P(b, r0, z0 + 0.006), P(b, r1, z1 + 0.006), P(a, r1, z1 + 0.006)], [0, 0, -0.3], r1 * 0.5, 0.04);
            }
          }
          g.tube('steel', 'z', 0, 0, -0.082, 0.094, 0.094, 0.012, 12, 0);
          for (let k = 0; k < 3; k++) g.at(0, 0, -0.074, 0, 0, (k * Math.PI * 2) / 3 + 0.5, (q) => q.box('dark', 0, 0.018, 0, 0.004, 0.074, 0.004));
        });
        part('bulb', 0, 0.01, -0.13, (g) => {
          g.tube('glowWhite', 'z', 0, 0, -0.05, 0.012, 0.022, 0.022, 8);
          g.tube('glowWhite', 'z', 0, 0, -0.03, 0.022, 0.012, 0.03, 8);
        });
        part('cell', 0.054, -0.028, 0.02, (g) => {
          g.box('glowIce', -0.0255, 0.012, 0, 0.004, 0.054, 0.05);
          g.box('glowIce', 0, 0.012, 0.0375, 0.032, 0.054, 0.004);
        });
        return { rest: [0.1, -0.13, -0.3, 0.04, 0.1, 0], muzzle: [0, 0.01, -0.26] };
      },
    };

    const ease = (t) => t * t * (3 - 2 * t);
    const bump = (t, a, b, c0) => (t < a || t > c0 ? 0 : t < b ? ease((t - a) / (b - a)) : 1 - ease((t - b) / (c0 - b))); // 0 -> 1 -> 0
    // How each gun moves. t: tics since the trigger, spin: seconds of spin-up, P: parts. Sets o's offset from rest: k.
    const MOVES = {
      pick(t, k, P) {
        // back over the shoulder, then down across the view; the blow lands on tic 4
        const back = bump(t, 0, 2.2, 4.4);
        const hit = bump(t, 2.4, 5, 12.5);
        k.rx += back * 0.5 - hit * 1.35;
        k.rz += back * 0.1 + hit * 0.5;
        k.ry += hit * 0.35;
        k.x -= hit * 0.13;
        k.y += back * 0.045 + hit * 0.02;
        k.z -= hit * 0.09;
      },
      pistol(t, k, P) {
        const kick = Math.exp(-t * 0.32) * (t < 40 ? 1 : 0);
        k.z += kick * 0.045;
        k.rx += kick * 0.17;
        k.y += kick * 0.008;
        const slide = bump(t, -0.5, 0.8, 5);
        P.slide.position.z = slide * 0.042;
        P.nozzle.position.z = bump(t, -0.5, 0.4, 3) * 0.014;
      },
      scattergun(t, k, P) {
        const kick = Math.exp(-t * 0.24) * (t < 60 ? 1 : 0);
        k.z += kick * 0.085;
        k.rx += kick * 0.2;
        k.y += kick * 0.012;
        const rack = bump(t, 13, 18, 24);
        P.pump.position.z = rack * 0.085;
        k.rz -= bump(t, 11, 17, 27) * 0.16;
        k.rx += bump(t, 11, 17, 27) * 0.05;
        k.y -= bump(t, 11, 17, 27) * 0.012;
      },
      spinner(t, k, P, s) {
        const kick = Math.exp(-t * 0.6) * (t < 20 ? 1 : 0);
        k.z += kick * 0.022;
        k.x += Math.sin(s.clock * 90) * 0.0025 * s.spin;
        k.y += Math.cos(s.clock * 77) * 0.0025 * s.spin;
        P.ring.rotation.z = s.turn;
        P.belt.position.x = -((s.turn * 0.4) % 0.0075) * (s.spin > 0.05 ? 1 : 0);
      },
      thumper(t, k, P) {
        const kick = Math.exp(-t * 0.2) * (t < 60 ? 1 : 0);
        k.z += kick * 0.1;
        k.rx += kick * 0.24;
        k.y += kick * 0.01;
        const swap = bump(t, 6, 11, 19);
        P.lid.rotation.x = -swap * 1.5;
        P.charge.visible = t > 11;
        P.charge.position.z = t > 11 && t < 18 ? (1 - ease((t - 11) / 7)) * 0.13 : 0;
        k.rz += swap * 0.12;
        k.rx += swap * 0.06;
      },
      sunlamp(t, k, P, s) {
        const kick = Math.exp(-t * 0.5) * (t < 20 ? 1 : 0);
        k.z += kick * 0.018;
        k.rx += kick * 0.03;
        P.dish.rotation.z = s.turn * 0.12;
        P.bulb.scale.setScalar(1 + kick * 0.5 + Math.sin(s.clock * 9) * 0.03);
      },
    };

    /** A gun, ready to add to the scene. glowMat is for the parts that light up (the sunlamp's bulb and cell). */
    function gun(id, mat, glowMat) {
      const o = new THREE.Group();
      const inner = new THREE.Group();
      o.add(inner);
      const P = {};
      const lit = new Set(['bulb', 'cell']);
      const spec = GUNS[id]((name, x, y, z, build) => part(inner, P, `gun.${id}`, name, x, y, z, GD, build, lit.has(name) ? glowMat : mat));
      const muzzle = new THREE.Object3D();
      muzzle.position.set(...spec.muzzle);
      inner.add(muzzle);
      const s = { clock: 0, spin: 0, turn: 0 };
      const k = {};
      return {
        id, o, P, muzzle,
        /**
         * t: tics since the last shot, firing: is the trigger down, down: 0 in the hands .. 1 put away, sway: { x, y, rx, ry }.
         */
        pose(t, firing, down, sway, dt) {
          s.clock += dt;
          s.spin += ((firing ? 1 : 0) - s.spin) * Math.min(1, dt * (firing ? 9 : 2.2));
          s.turn += dt * s.spin * 26;
          const r = spec.rest;
          Object.assign(k, { x: r[0], y: r[1], z: r[2], rx: r[3], ry: r[4], rz: r[5] });
          MOVES[id](t, k, P, s);
          const q = ease(clamp(down, 0, 1));
          o.position.set(k.x + sway.x, k.y + sway.y - q * 0.26, k.z + q * 0.04);
          o.rotation.set(k.rx + sway.rx - q * 0.7, k.ry + sway.ry, k.rz, 'YXZ');
        },
        spin: () => s.spin,
      };
    }
    /** The same gun lying about in the mine, hands off: a copy without the fists, scaled up a little and centred. */
    function gunPickup(id, mat, glowMat) {
      const keep = fistOff;
      fistOff = true;
      const o = new THREE.Group();
      const P = {};
      const lit = new Set(['bulb', 'cell']);
      GUNS[id]((name, x, y, z, build) => part(o, P, `lying.${id}`, name, x, y, z, 3, build, lit.has(name) ? glowMat : mat));
      fistOff = keep;
      const box = new THREE.Box3().setFromObject(o);
      const mid = box.getCenter(new THREE.Vector3());
      for (const m of o.children) m.position.sub(mid);
      const outer = new THREE.Group();
      o.rotation.y = Math.PI / 2;
      outer.add(o);
      outer.scale.setScalar(1.55);
      return outer;
    }

    // ================================================================ the monsters
    const MONSTERS = {
      hollowed(part) {
        for (const s of [-1, 1]) {
          const n = s < 0 ? 'L' : 'R';
          part(`leg${n}`, 0.085 * s, 0.3, 0, (g) => {
            g.box('coat', 0, -0.26, 0, 0.1, 0.26, 0.11, 0.12, 0.13);
            g.box('stone', 0, -0.3, 0.03, 0.13, 0.08, 0.2, 0.11, 0.17);
          });
          part(`arm${n}`, 0.2 * s, 0.58, 0, (g) => {
            g.box('coat', 0.015 * s, -0.17, 0, 0.09, 0.19, 0.1, 0.11, 0.13);
            g.box('coat', 0.02 * s, -0.32, 0.02, 0.085, 0.16, 0.095, 0.08, 0.09);
            g.box('steel', 0.02 * s, -0.37, 0.03, 0.07, 0.06, 0.08);
            if (s > 0) {
              // the pick it was holding when the deep took it
              g.box('wood', 0.03, -0.36, 0.14, 0.035, 0.035, 0.52);
              g.box('steel', 0.03, -0.42, 0.39, 0.04, 0.14, 0.06);
              g.at(0.03, -0.3, 0.39, 0.4, 0, 0, (q) => q.box('steel', 0, 0, 0, 0.036, 0.13, 0.05, 0.03, 0.01));
              g.at(0.03, -0.41, 0.39, Math.PI - 0.4, 0, 0, (q) => q.box('steel', 0, 0, 0, 0.036, 0.13, 0.05, 0.03, 0.01));
            }
          });
        }
        part('body', 0, 0.28, 0, (g) => {
          g.box('vest', 0, 0, 0, 0.32, 0.33, 0.2, 0.36, 0.22);
          g.box('bone', 0, 0.05, 0, 0.335, 0.035, 0.215);
          g.box('bone', 0, 0.18, 0, 0.35, 0.035, 0.222);
          g.box('dark', 0, -0.01, 0.1, 0.02, 0.33, 0.02);
          g.box('dark', 0, 0.02, -0.14, 0.2, 0.26, 0.1, 0.16, 0.06);
        });
        part('head', 0, 0.62, 0.01, (g) => {
          g.box('dark', 0, 0, 0, 0.14, 0.15, 0.15, 0.18, 0.17);
          for (const s of [-1, 1]) g.box('glowIce', 0.045 * s, 0.085, 0.082, 0.03, 0.025, 0.02);
          for (let k = -2; k < 3; k++) g.box('bone', k * 0.026, 0.02, 0.078, 0.016, 0.03, 0.016);
          g.box('gold', 0, 0.13, 0.015, 0.27, 0.025, 0.29);
          g.box('gold', 0, 0.15, 0, 0.23, 0.1, 0.24, 0.14, 0.14);
          g.box('glowIce', 0, 0.17, 0.115, 0.06, 0.05, 0.03);
        });
      },
      foreman(part) {
        for (const s of [-1, 1]) {
          part(s < 0 ? 'legL' : 'legR', 0.08 * s, 0.26, 0, (g) => {
            g.box('dark', 0, -0.2, 0, 0.1, 0.2, 0.11, 0.12, 0.13);
            g.box('hat', 0, -0.26, 0.03, 0.12, 0.08, 0.2, 0.11, 0.14);
          });
        }
        part('body', 0, 0.24, 0, (g) => {
          g.box('coat', 0, -0.13, 0, 0.42, 0.16, 0.28, 0.34, 0.23); // coat skirts
          g.box('coat', 0, 0.03, 0, 0.34, 0.33, 0.21, 0.37, 0.22);
          g.box('shirt', 0, 0.05, 0.102, 0.08, 0.3, 0.02);
          g.box('leather', 0, 0.0, 0, 0.36, 0.05, 0.24);
          g.box('brass', 0, 0.0, 0.117, 0.055, 0.05, 0.02);
          for (const s of [-1, 1]) g.box('coat', 0.075 * s, 0.24, 0.1, 0.06, 0.13, 0.04, 0.08, 0.02);
        });
        // both arms hold the long gun, so left and right are one piece each side of it
        part('armL', -0.2, 0.55, 0, (g) => {
          g.box('coat', -0.01, -0.16, 0.0, 0.1, 0.19, 0.11, 0.12, 0.13);
          g.at(0.02, -0.17, 0.02, -0.9, 0.5, 0, (q) => q.box('coat', 0, -0.03, 0.08, 0.085, 0.08, 0.22));
          g.box('shirt', 0.12, -0.12, 0.27, 0.075, 0.07, 0.08);
        });
        part('armR', 0.2, 0.55, 0, (g) => {
          g.box('coat', 0.01, -0.16, 0, 0.1, 0.19, 0.11, 0.12, 0.13);
          g.box('coat', 0, -0.19, 0.09, 0.09, 0.08, 0.2);
          g.box('shirt', -0.02, -0.18, 0.2, 0.075, 0.07, 0.07);
          // a hunting gun with a brass-bound stock
          g.at(-0.05, -0.15, 0.16, 0, -0.1, 0, (q) => {
            q.box('wood', 0, -0.04, -0.1, 0.045, 0.08, 0.2, 0.04, 0.2);
            q.box('iron', 0, -0.02, 0.05, 0.05, 0.06, 0.12);
            q.tube('steel', 'z', 0, 0.02, 0.08, 0.018, 0.018, 0.34, 6);
            q.box('wood', 0, -0.025, 0.2, 0.04, 0.03, 0.16);
            q.tube('brass', 'z', 0, 0.02, 0.4, 0.022, 0.022, 0.02, 6);
          });
        });
        part('head', 0, 0.62, 0.01, (g) => {
          g.box('stone', 0, 0, 0, 0.13, 0.15, 0.14, 0.17, 0.16);
          for (const s of [-1, 1]) g.box('glowFire', 0.04 * s, 0.085, 0.076, 0.028, 0.02, 0.016);
          g.box('iron', 0, -0.035, 0.055, 0.12, 0.075, 0.06, 0.13, 0.05); // beard of slag
          g.box('hat', 0, 0.13, 0, 0.36, 0.022, 0.36, 0.34, 0.34);
          g.box('hat', 0, 0.15, 0, 0.21, 0.1, 0.22, 0.17, 0.18);
          g.box('leather', 0, 0.152, 0, 0.217, 0.025, 0.227);
        });
      },
      slagger(part) {
        for (const s of [-1, 1]) {
          part(s < 0 ? 'legL' : 'legR', 0.08 * s, 0.34, 0, (g) => {
            g.box('crack', 0, -0.17, 0.01, 0.09, 0.17, 0.1, 0.13, 0.14);
            g.box('stone', 0, -0.34, -0.02, 0.07, 0.18, 0.08, 0.09, 0.09);
            g.box('glowFire', 0, -0.34, 0.07, 0.1, 0.03, 0.1);
          });
          part(s < 0 ? 'armL' : 'armR', 0.17 * s, 0.6, 0, (g) => {
            g.box('stone', 0.03 * s, -0.17, 0, 0.08, 0.2, 0.09, 0.12, 0.13);
            g.box('crack', 0.06 * s, -0.36, 0.03, 0.1, 0.2, 0.1, 0.07, 0.08);
            for (let k = -1; k < 2; k++) g.box('glowFire', 0.06 * s + k * 0.035, -0.44, 0.04, 0.012, 0.09, 0.02, 0.028, 0.03);
            g.box('stone', 0.07 * s, 0.0, -0.03, 0.09, 0.18, 0.09, 0.01, 0.01);
          });
        }
        part('body', 0, 0.32, 0, (g) => {
          g.box('crack', 0, 0, 0, 0.18, 0.32, 0.15, 0.33, 0.22);
          for (let k = 0; k < 3; k++) g.box('stone', 0, 0.08 + k * 0.09, -0.1 - k * 0.012, 0.06, 0.1, 0.05, 0.01, 0.01, -0.05);
        });
        part('head', 0, 0.63, 0.03, (g) => {
          g.box('stone', 0, 0, 0, 0.13, 0.17, 0.15, 0.19, 0.18);
          for (const s of [-1, 1]) {
            g.box('glowFire', 0.05 * s, 0.09, 0.088, 0.045, 0.028, 0.02);
            g.box('stone', 0.11 * s, 0.12, -0.02, 0.07, 0.2, 0.07, 0.01, 0.01);
          }
          g.box('glowFire', 0, 0.03, 0.08, 0.1, 0.018, 0.02);
        });
      },
      rockjaw(part) {
        // low and wide: most of it is mouth
        part('body', 0, 0.2, 0, (g) => {
          g.box('hide', 0, 0, -0.1, 0.5, 0.24, 0.5, 0.42, 0.4);
          g.box('stone', 0, 0.2, -0.12, 0.36, 0.13, 0.42, 0.18, 0.22);
          for (let k = 0; k < 4; k++) g.box('stone', 0, 0.28 - k * 0.02, 0.02 - k * 0.11, 0.1, 0.12, 0.09, 0.01, 0.01, -0.03);
          g.box('hide', 0, 0.06, -0.36, 0.2, 0.14, 0.12, 0.12, 0.06);
        });
        part('head', 0, 0.36, 0.14, (g) => {
          g.box('hide', 0, 0, 0.08, 0.46, 0.19, 0.38, 0.34, 0.24, -0.05);
          g.box('stone', 0, 0.12, 0.02, 0.36, 0.08, 0.26, 0.22, 0.14);
          for (const s of [-1, 1]) {
            g.box('glowFire', 0.13 * s, 0.09, 0.235, 0.075, 0.042, 0.03);
            g.box('stone', 0.13 * s, 0.13, 0.23, 0.12, 0.03, 0.06);
          }
          for (let k = -3; k <= 3; k++) g.box('bone', k * 0.058, -0.075, 0.24, 0.018, 0.08, 0.018, 0.042, 0.04);
        });
        part('jaw', 0, 0.32, 0.12, (g) => {
          g.box('hide', 0, -0.11, 0.1, 0.36, 0.11, 0.34, 0.44, 0.38);
          g.box('gum', 0, -0.012, 0.1, 0.36, 0.02, 0.3);
          for (let k = -3; k <= 3; k++) g.box('bone', k * 0.056 + 0.01, -0.01, 0.265, 0.042, 0.07, 0.036, 0.014, 0.014);
        });
        for (const s of [-1, 1]) {
          for (const f of [0, 1]) {
            part(`leg${s < 0 ? 'L' : 'R'}${f}`, 0.25 * s, 0.32, f ? -0.26 : 0.12, (g) => {
              g.box('stone', 0.03 * s, -0.12, 0, 0.13, 0.2, 0.17, 0.16, 0.2);
              g.box('hide', 0.05 * s, -0.28, 0.02, 0.1, 0.17, 0.12, 0.11, 0.13);
              g.box('stone', 0.05 * s, -0.32, 0.05, 0.14, 0.06, 0.18);
              for (let k = -1; k < 2; k++) g.box('bone', 0.05 * s + k * 0.045, -0.32, 0.15, 0.03, 0.045, 0.05, 0.02, 0.02);
            });
          }
        }
      },
      gloamer(part) {
        part('body', 0, 0.36, 0, (g) => {
          g.box('violet', 0, 0, 0, 0.44, 0.17, 0.44, 0.62, 0.62);
          g.box('violet', 0, 0.17, 0, 0.62, 0.17, 0.62, 0.44, 0.44);
          g.box('violet', 0, 0.34, 0, 0.44, 0.1, 0.44, 0.14, 0.14);
          g.box('dark', 0, 0.06, 0.24, 0.26, 0.22, 0.12);
          for (const s of [-1, 1]) g.box('violet', 0.24 * s, 0.24, 0, 0.08, 0.2, 0.08, 0.01, 0.01);
        });
        part('eye', 0, 0.53, 0.29, (g) => {
          g.box('glowIce', 0, -0.075, 0, 0.17, 0.075, 0.04, 0.2, 0.06);
          g.box('glowIce', 0, 0, 0, 0.2, 0.075, 0.06, 0.13, 0.04);
          g.box('dark', 0, -0.062, 0.022, 0.035, 0.12, 0.03);
          g.box('violet', 0, 0.045, 0.01, 0.26, 0.05, 0.08, 0.2, 0.04); // lid
        });
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          part(`t${k}`, Math.cos(a) * 0.17, 0.38, Math.sin(a) * 0.17, (g) => {
            g.box('violet', 0, -0.2, 0, 0.045, 0.22, 0.045, 0.075, 0.075);
            g.box('violet', 0, -0.36, 0, 0.02, 0.17, 0.02, 0.045, 0.045);
            g.box('glowIce', 0, -0.38, 0, 0.022, 0.03, 0.022);
          });
        }
      },
      motherlode(part) {
        for (const s of [-1, 1]) {
          const n = s < 0 ? 'L' : 'R';
          part(`leg${n}`, 0.32 * s, 0.72, 0, (g) => {
            g.box('stone', 0.02 * s, -0.36, 0, 0.3, 0.4, 0.34, 0.36, 0.42);
            g.box('crack', 0.03 * s, -0.62, 0.02, 0.34, 0.3, 0.36, 0.28, 0.3);
            g.box('stone', 0.03 * s, -0.72, 0.08, 0.44, 0.14, 0.56, 0.36, 0.44);
          });
          part(`arm${n}`, 0.62 * s, 1.5, 0, (g) => {
            g.box('stone', 0.06 * s, -0.12, 0, 0.36, 0.3, 0.4, 0.24, 0.28);
            g.box('crack', 0.12 * s, -0.5, 0, 0.24, 0.42, 0.26, 0.28, 0.3);
            g.box('stone', 0.16 * s, -0.84, 0.08, 0.34, 0.36, 0.38, 0.26, 0.28);
            for (let k = -1; k < 2; k++) g.box('dark', 0.16 * s + k * 0.1, -1.02, 0.16, 0.03, 0.2, 0.05, 0.08, 0.1);
          });
        }
        part('body', 0, 0.66, 0, (g) => {
          g.box('crack', 0, 0, 0, 0.7, 0.3, 0.46, 0.92, 0.6);
          g.box('crack', 0, 0.3, 0, 0.92, 0.52, 0.6, 1.08, 0.56);
          g.box('stone', 0, 0.7, -0.14, 0.9, 0.3, 0.4, 0.5, 0.2);
          for (let k = 0; k < 5; k++) g.box('stone', (k - 2) * 0.2, 0.5 + (k % 2) * 0.12, -0.34, 0.16, 0.34, 0.16, 0.03, 0.03, -0.1);
          for (const s of [-1, 1]) g.box('iron', 0.17 * s, 0.18, 0.33, 0.04, 0.4, 0.05); // the furnace door
          g.box('iron', 0, 0.55, 0.33, 0.44, 0.06, 0.06);
          g.box('iron', 0, 0.14, 0.3, 0.44, 0.06, 0.09);
          for (const x of [-0.07, 0.07]) g.box('dark', x, 0.2, 0.345, 0.022, 0.36, 0.022);
        });
        part('core', 0, 0.86, 0.305, (g) => {
          g.box('glowFire', 0, 0, 0, 0.3, 0.34, 0.03);
          g.box('glowWhite', 0, 0.1, 0.012, 0.14, 0.14, 0.02);
        });
        part('head', 0, 1.56, 0.12, (g) => {
          g.box('stone', 0, 0, 0, 0.34, 0.26, 0.34, 0.38, 0.34);
          for (const s of [-1, 1]) g.box('glowFire', 0.09 * s, 0.15, 0.17, 0.1, 0.05, 0.03);
          for (let k = -3; k < 4; k++) g.box('bone', k * 0.044, 0.02, 0.165, 0.034, 0.055, 0.03);
          g.box('gold', 0, 0.24, 0.02, 0.56, 0.04, 0.58);
          g.box('gold', 0, 0.28, 0, 0.46, 0.17, 0.48, 0.24, 0.26);
          g.box('dark', 0, 0.3, 0.21, 0.18, 0.12, 0.08);
          g.box('glowIce', 0, 0.32, 0.245, 0.11, 0.08, 0.03);
        });
      },
    };
    const SCALE = { hollowed: 0.98, foreman: 0.98, slagger: 0.98, rockjaw: 1.06, gloamer: 1, motherlode: 1 };
    function monster(type, mat) {
      const o = new THREE.Group();
      const P = {};
      MONSTERS[type]((name, x, y, z, build) => part(o, P, `mon.${type}`, name, x, y, z, 1.5, build, mat));
      o.scale.setScalar(SCALE[type]);
      return { o, P, type };
    }
    /** Put a monster's parts where its state says. m: the rules' monster, t: seconds, walk: 0..1 how hard it is walking. */
    function poseMonster(q, m, t, walk, tic) {
      const { P, type } = q;
      const id = m.id * 1.7;
      const ph = Math.sin(tic * (type === 'rockjaw' ? 0.62 : type === 'motherlode' ? 0.2 : 0.32) + id) * walk;
      const wind = m.state === 'wind' ? 1 : 0;
      const hit = m.state === 'release' ? 1 : 0;
      const pain = m.state === 'pain' ? 1 : 0;
      const ease1 = (o, axis, to, k = 0.35) => (o.rotation[axis] += (to - o.rotation[axis]) * k);
      const breathe = Math.sin(t * 1.8 + id);
      if (type === 'gloamer') {
        for (let k = 0; k < 6; k++) {
          P[`t${k}`].rotation.x = Math.sin(t * 2 + k + id) * 0.28 + wind * 0.7;
          P[`t${k}`].rotation.z = Math.cos(t * 1.7 + k * 1.3 + id) * 0.28;
        }
        const s = 1 + wind * 0.5 * Math.abs(Math.sin(t * 22)) + hit * 0.3;
        P.eye.scale.set(s, s, 1);
        ease1(P.body, 'x', pain * -0.4 + walk * 0.12);
        P.eye.rotation.x = P.body.rotation.x;
        return;
      }
      if (type === 'rockjaw') {
        for (const [n, f] of [['legL0', 1], ['legR1', 1], ['legR0', -1], ['legL1', -1]]) P[n].rotation.x = ph * 0.75 * f;
        const gape = wind ? 0.75 : hit ? -0.05 : 0.12 + Math.abs(ph) * 0.18 + breathe * 0.03 + pain * 0.5;
        ease1(P.jaw, 'x', gape, 0.5);
        ease1(P.head, 'x', wind ? -0.42 : hit ? 0.12 : pain * -0.3 + breathe * 0.02, 0.5);
        P.body.position.y = 0.2 + Math.abs(ph) * 0.03;
        return;
      }
      P.legL.rotation.x = ph * 0.62;
      P.legR.rotation.x = -ph * 0.62;
      P.head.rotation.z = Math.sin(t * 1.1 + id) * 0.07;
      ease1(P.head, 'x', Math.sin(t * 0.7 + id) * 0.06 - pain * 0.5 - wind * 0.15);
      ease1(P.body, 'x', 0.05 - pain * 0.3 + hit * 0.14);
      if (type === 'foreman') {
        // gun at the hip, up to the shoulder to fire, thrown back by the shot
        const aim = wind ? -0.22 : hit ? -0.42 : 0.28 + breathe * 0.02;
        ease1(P.armR, 'x', aim - pain * 0.5, 0.4);
        ease1(P.armL, 'x', aim - pain * 0.5, 0.4);
        return;
      }
      const melee = m.atkKind === 'melee';
      if (type === 'motherlode') {
        ease1(P.armL, 'x', wind ? (melee ? -2.2 : -2.7) : hit ? 0.5 : -ph * 0.4 + breathe * 0.04, 0.22);
        ease1(P.armR, 'x', wind ? (melee ? -2.2 : -2.7) : hit ? 0.5 : ph * 0.4 - breathe * 0.04, 0.22);
        const s = 1 + (wind ? 0.35 : 0.06) * Math.sin(t * (wind ? 24 : 3));
        P.core.scale.set(s, s, 1);
        return;
      }
      ease1(P.armL, 'x', wind ? (melee ? -1.6 : -0.6) : hit ? -0.3 : -ph * 0.5 + breathe * 0.05, 0.35);
      ease1(P.armR, 'x', wind ? -2.5 : hit ? 0.35 : (type === 'hollowed' ? -0.55 : 0) + ph * 0.4, wind ? 0.35 : 0.6);
    }

    // ================================================================ things that stand about
    const PROPS = {
      barrel(g) {
        g.tube('paint', 'y', 0, 0, 0, 0.18, 0.2, 0.16, 10);
        g.tube('paint', 'y', 0, 0.16, 0, 0.2, 0.2, 0.24, 10, 0);
        g.tube('paint', 'y', 0, 0.4, 0, 0.2, 0.18, 0.16, 10);
        for (const y of [0.05, 0.27, 0.49]) g.tube('iron', 'y', 0, y, 0, 0.207, 0.207, 0.025, 10, 0);
        g.tube('glowRed', 'y', 0.05, 0.555, 0.04, 0.03, 0.03, 0.014, 6);
        g.box('red', 0, 0.18, 0.2, 0.15, 0.08, 0.012);
        g.box('bone', 0, 0.2, 0.207, 0.1, 0.012, 0.01);
        g.box('bone', 0, 0.225, 0.207, 0.1, 0.012, 0.01);
      },
      fireBarrel(g) {
        g.tube('rust', 'y', 0, 0, 0, 0.19, 0.2, 0.52, 10, 1);
        g.tube('dark', 'y', 0, 0.04, 0, 0.17, 0.17, 0.44, 10, 1);
        for (const y of [0.04, 0.26, 0.49]) g.tube('iron', 'y', 0, y, 0, 0.207, 0.207, 0.025, 10, 0);
        g.tube('glowFire', 'y', 0, 0.4, 0, 0.16, 0.13, 0.04, 8);
        for (let k = 0; k < 5; k++) g.box('glowRed', Math.cos(k * 1.257) * 0.198, 0.12, Math.sin(k * 1.257) * 0.198, 0.04, 0.05, 0.04);
      },
      lamp(g) {
        g.tube('iron', 'y', 0, 0, 0, 0.13, 0.06, 0.05, 8);
        g.tube('dark', 'y', 0, 0.05, 0, 0.022, 0.018, 0.7, 6);
        g.tube('brass', 'y', 0, 0.74, 0, 0.05, 0.06, 0.03, 8);
        g.tube('glowFire', 'y', 0, 0.77, 0, 0.042, 0.042, 0.14, 8);
        for (let k = 0; k < 4; k++) g.box('dark', Math.cos(k * 1.571) * 0.052, 0.77, Math.sin(k * 1.571) * 0.052, 0.01, 0.14, 0.01);
        g.tube('brass', 'y', 0, 0.91, 0, 0.07, 0.02, 0.05, 8);
      },
      post(g, h) {
        g.box('wood', 0, 0, 0, 0.24, h, 0.24, 0.22, 0.22);
        g.box('iron', 0, 0.12, 0, 0.27, 0.07, 0.27);
        g.box('iron', 0, h - 0.24, 0, 0.27, 0.07, 0.27);
        for (const s of [-1, 1]) g.at(0.1 * s, h - 0.36, 0, 0, 0, -0.75 * s, (q) => q.box('wood', 0, 0, 0, 0.09, 0.46, 0.1));
      },
      crate(g) {
        g.at(0, 0, 0, 0, 0.12, 0, (q) => q.box('crate', 0, 0, 0, 0.52, 0.52, 0.52));
      },
      tub(g) {
        // an ore tub on four wheels, heaped; it runs along z
        for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) g.tube('dark', 'x', x - 0.02, 0.1, z, 0.09, 0.09, 0.045, 10);
        g.box('iron', 0, 0.12, 0, 0.36, 0.06, 0.62);
        g.box('rust', 0, 0.18, 0, 0.42, 0.34, 0.56, 0.58, 0.74);
        for (const y of [0.2, 0.47]) g.box('iron', 0, y, 0, y < 0.3 ? 0.45 : 0.6, 0.04, y < 0.3 ? 0.59 : 0.76);
        for (let k = 0; k < 7; k++) g.at(Math.cos(k * 2.4) * 0.15, 0.48, Math.sin(k * 2.4) * 0.22, k * 0.7, k, 0, (q) => q.box(k % 3 ? 'crack' : 'dark', 0, 0, 0, 0.17, 0.13, 0.17, 0.09, 0.1));
      },
      skip(g) {
        // a great iron bucket of rock, hung from a bail
        g.box('rust', 0, 0, 0, 0.62, 0.5, 0.62, 0.92, 0.92);
        for (const y of [0.02, 0.24, 0.45]) g.box('iron', 0, y, 0, 0.66 + y * 0.6, 0.05, 0.66 + y * 0.6);
        for (let k = 0; k < 9; k++) g.at(Math.cos(k * 2.4) * 0.26, 0.42, Math.sin(k * 2.4) * 0.26, k * 0.8, k, 0, (q) => q.box(k % 4 ? 'dark' : 'crack', 0, 0, 0, 0.26, 0.2, 0.24, 0.14, 0.14));
        for (const e of [-1, 1]) g.at(0.44 * e, 0.44, 0, 0, 0, 0.95 * e, (q) => q.box('iron', 0, 0, 0, 0.05, 0.54, 0.08));
      },
      skipChain(g, len) {
        for (let y = 0, k = 0; y < len; y += 0.11, k++) g.box('iron', 0, y, 0, k & 1 ? 0.07 : 0.024, 0.1, k & 1 ? 0.024 : 0.07);
      },
      corpse(g) {
        // a miner who did not get out
        g.at(0, 0.05, 0, 0, 0.6, 0, (q) => {
          q.box('vest', 0, 0, 0, 0.3, 0.13, 0.36, 0.27, 0.33);
          q.box('bone', 0, 0.05, 0.02, 0.305, 0.02, 0.05);
          q.box('dark', 0, 0.0, 0.29, 0.15, 0.13, 0.15);
          for (const s of [-1, 1]) {
            q.at(0.08 * s, 0, -0.18, 0, 0.18 * s, 0, (r) => r.box('coat', 0, 0, -0.16, 0.1, 0.1, 0.32));
            q.at(0.18 * s, 0, 0.1, 0, 0.9 * s, 0, (r) => r.box('coat', 0, 0, 0.14, 0.09, 0.08, 0.3));
          }
          q.at(0.24, 0, 0.42, 0.9, 0.4, 0, (r) => {
            r.box('gold', 0, 0, 0, 0.26, 0.02, 0.28);
            r.box('gold', 0, 0.02, 0, 0.22, 0.1, 0.23, 0.13, 0.13);
          });
        });
        g.box('gum', 0.06, -0.044, 0.05, 0.62, 0.05, 0.52, 0.5, 0.4);
      },
      gibs(g) {
        g.box('gum', 0, -0.044, 0, 0.66, 0.05, 0.6, 0.5, 0.44);
        for (let k = 0; k < 7; k++) g.at(Math.cos(k * 2.4) * 0.2, 0, Math.sin(k * 2.4) * 0.18, k, k * 2, 0, (q) => q.box(['gum', 'bone', 'coat'][k % 3], 0, 0, 0, 0.08, 0.07, 0.11, 0.06, 0.08));
      },
      // lamps: hang is on a rod from the roof, wall is a bracket, pole stands on the ground beneath it
      hang(g, warm, rod = 0.4) {
        g.tube('dark', 'y', 0, 0.09, 0, 0.012, 0.012, Math.max(0.02, rod - 0.09), 5);
        g.tube('iron', 'y', 0, 0.05, 0, 0.11, 0.03, 0.06, 8);
        g.tube(warm, 'y', 0, -0.06, 0, 0.045, 0.05, 0.11, 8);
        g.tube('iron', 'y', 0, -0.075, 0, 0.055, 0.055, 0.018, 8);
      },
      wall(g, warm) {
        g.box('iron', 0, 0.06, 0, 0.17, 0.045, 0.17, 0.08, 0.08);
        g.box(warm, 0, -0.07, 0, 0.1, 0.13, 0.1);
        g.box('iron', 0, -0.095, 0, 0.14, 0.03, 0.14);
        for (const [x, z] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) g.box('dark', x, -0.07, z, 0.014, 0.13, 0.014);
      },
    };
    /** Scenery from a level's deco list. Heights are map heights; x and y are the map. add(x, z, y, build) places it. */
    const DECO = {
      truss: (add, [x0, x1, y, z]) => {
        for (let x = x0; x < x1; x++) add(x + 0.5, y, z, (g) => {
          g.box('wood', 0, 0, 0, 1, 0.24, 0.22);
          if ((x - x0) % 4 === 2) g.box('iron', 0, -0.02, 0, 0.1, 0.28, 0.26);
        });
      },
      column: (add, [x, y, z0, z1]) => add(x, y, z0, (g) => {
        g.box('wood', 0, 0, 0, 0.18, z1 - z0, 0.18);
        g.box('iron', 0, 0.02, 0, 0.23, 0.07, 0.23);
        g.box('iron', 0, z1 - z0 - 0.1, 0, 0.23, 0.07, 0.23);
      }),
      prop: (add, [x, y, z0, z1]) => {
        for (const s of [-1, 1]) add(x + 0.4 * s, y, z0, (g) => g.box('wood', 0, 0, 0, 0.14, z1 - z0, 0.14));
        add(x, y, z1 - 0.2, (g) => g.box('wood', 0, 0, 0, 1.05, 0.14, 0.14));
      },
      chain: (add, [x, y, z0, z1]) => {
        for (let z = z0 + 0.12, k = 0; z < z1; z += 0.11, k++) add(x, y, z, (g) => g.box('iron', 0, 0, 0, k & 1 ? 0.05 : 0.018, 0.1, k & 1 ? 0.018 : 0.05));
        add(x, y, z0, (g) => {
          g.box('iron', 0, 0.02, 0, 0.04, 0.12, 0.04);
          g.at(0, 0, 0, 0, 0, 0.6, (q) => q.box('iron', 0.01, -0.06, 0, 0.03, 0.1, 0.035));
          g.box('iron', -0.03, -0.07, 0, 0.1, 0.03, 0.035);
        });
      },
      rails: (add, [x0, y0, x1, y1, z]) => {
        const len = Math.hypot(x1 - x0, y1 - y0) + 1.2;
        const across = Math.abs(x1 - x0) > 0.1;
        add((x0 + x1) / 2, (y0 + y1) / 2, z, (g) => g.at(0, 0, 0, 0, across ? Math.PI / 2 : 0, 0, (q) => {
          for (let d = -len / 2 + 0.2; d < len / 2; d += 0.5) q.box('wood', 0, 0, d, 0.66, 0.025, 0.14);
          for (const e of [-1, 1]) for (let d = 0; d < len; d += 1) q.box('iron', 0.2 * e, 0.02, -len / 2 + d + Math.min(1, len - d) / 2, 0.045, 0.045, Math.min(1, len - d));
        }));
      },
      pipe: (add, [x0, x1, y, z]) => {
        for (let x = x0; x < x1; x++) add(x, y, z, (g) => {
          g.tube('rust', 'x', 0, 0, 0, 0.09, 0.09, 1, 8, 0);
          g.tube('iron', 'x', 0.46, 0, 0, 0.12, 0.12, 0.07, 8);
        });
      },
      wheel: (add, [x, y, z]) => add(x, y, z, (g) => {
        g.tube('iron', 'y', 0, 0, 0, 0.75, 0.68, 0.16, 12);
        g.tube('rust', 'y', 0, 0.16, 0, 0.34, 0.26, 0.3, 10);
        g.tube('glowRed', 'y', 0, 0.46, 0, 0.1, 0.08, 0.05, 8);
        for (let k = 0; k < 8; k++) g.box('brass', Math.cos(k * 0.785) * 0.55, 0.15, Math.sin(k * 0.785) * 0.55, 0.08, 0.05, 0.08);
      }),
      locker: (add, [x, y, z]) => add(x, y, z, (g) => {
        g.box('coat', 0, 0, 0, 0.54, 1.15, 0.36);
        g.box('dark', 0, 0.06, -0.182, 0.46, 1.02, 0.012);
        for (let k = 0; k < 3; k++) g.box('coat', 0, 0.86 + k * 0.05, -0.19, 0.3, 0.02, 0.01);
        g.box('brass', 0.16, 0.5, -0.195, 0.03, 0.09, 0.02);
      }),
      headframe: (add, [x, y, z]) => add(x, y, z, (g) => {
        // the winding tower over the old shaft, which has fallen in
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          g.at(sx * 1.05, 0, sz * 1.05, sz * -0.12, 0, sx * 0.12, (q) => q.box('wood', 0, 0, 0, 0.26, 4.9, 0.26, 0.2, 0.2));
        }
        for (const [yy, s] of [[1.5, 0.88], [3.1, 0.7], [4.7, 0.5]]) {
          for (const q of [-1, 1]) {
            g.box('wood', 0, yy, q * s, s * 2 + 0.3, 0.16, 0.14);
            g.box('wood', q * s, yy, 0, 0.14, 0.16, s * 2 + 0.3);
          }
        }
        for (const q of [-1, 1]) {
          g.at(0, 1.6, q * 0.84, 0, 0, 0.82, (r) => r.box('wood', 0, -0.95, 0, 0.1, 2.1, 0.08));
          g.at(q * 0.84, 1.6, 0, 0.82, 0, 0, (r) => r.box('wood', 0, -0.95, 0, 0.08, 2.1, 0.1));
        }
        g.at(0, 5.1, 0, 0, 0, 0, (r) => {
          r.tube('iron', 'x', -0.09, 0, 0, 0.62, 0.62, 0.05, 14, 0);
          r.tube('iron', 'x', 0.04, 0, 0, 0.62, 0.62, 0.05, 14, 0);
          for (let k = 0; k < 4; k++) r.at(0, 0, 0, k * 0.785, 0, 0, (s2) => s2.box('iron', 0, -0.6, 0, 0.05, 1.2, 0.06));
          r.tube('brass', 'x', -0.16, 0, 0, 0.09, 0.09, 0.32, 8);
        });
        g.tube('stone', 'y', 0, 0, 0, 0.8, 0.66, 0.34, 10);
        g.tube('dark', 'y', 0, 0.335, 0, 0.5, 0.5, 0.012, 10);
        for (let k = 0; k < 30; k++) g.box('iron', 0, 0.35 + k * 0.14, 0.6 - k * 0.0, k & 1 ? 0.05 : 0.018, 0.12, k & 1 ? 0.018 : 0.05);
      }),
      cage: () => {}, // moves, so render.js makes it from CAGE below
    };
    const CAGE = (g, rope) => {
      g.box('iron', 0, 0, 0, 1.3, 0.1, 1.3);
      g.box('iron', 0, 1.25, 0, 1.3, 0.1, 1.3, 0.8, 0.8);
      for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) g.box('brass', x, 0.1, z, 0.08, 1.15, 0.08);
      for (let k = 1; k < 4; k++) for (const s of [-1, 1]) g.box('dark', 0.62 * s, 0.1 + k * 0.28, 0, 0.03, 0.03, 1.2);
      for (let z = 1.35, k = 0; z < rope; z += 0.15, k++) g.box('iron', 0, z, 0, k & 1 ? 0.07 : 0.03, 0.12, k & 1 ? 0.03 : 0.07);
    };

    return { Shape, gun, gunPickup, monster, poseMonster, PROPS, DECO, CAGE, part };
  };
})(window.WorkGames);
