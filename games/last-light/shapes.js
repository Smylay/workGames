// Last Light: the shapes. Everything that moves is built from a few simple solids, then baked into one mesh per
// kind, so a crowd of two hundred costs a handful of draw calls.
//
// An "ink" says how a part is printed: beast (dark shell), pale (light shell), red (glows in the danger colour),
// coat, suit and visor (you), glow (your lamp). See INKS in view.js for the numbers.
(function (G) {
  'use strict';

  function Shapes(T) {
    const rnd = (s) => () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Unit solids, standing on y = 0.
    const up = (g) => {
      g.translate(0, 0.5, 0);
      return g;
    };
    const rock = (s) => {
      const g = new T.IcosahedronGeometry(0.62, 1),
        p = g.attributes.position,
        R = rnd(s),
        mem = {};
      for (let i = 0; i < p.count; i++) {
        const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join();
        const q = (mem[k] = mem[k] || 0.72 + R() * 0.55);
        p.setXYZ(i, p.getX(i) * q, Math.max(-0.12, p.getY(i) * q * 0.9), p.getZ(i) * q);
      }
      g.computeVertexNormals();
      return g;
    };
    const geo = {
      box: up(new T.BoxGeometry(1, 1, 1)),
      hex: up(new T.CylinderGeometry(0.5, 0.58, 1, 6)),
      cyl: up(new T.CylinderGeometry(0.5, 0.5, 1, 9)),
      stick: up(new T.CylinderGeometry(0.5, 0.5, 1, 5, 1, true)),
      cone: up(new T.ConeGeometry(0.5, 1, 7)),
      ball: new T.SphereGeometry(0.5, 9, 6),
      rock0: rock(3),
      rock1: rock(14),
      rock2: rock(25),
      ring: new T.TorusGeometry(0.5, 0.075, 5, 22),
      obelisk: up(new T.CylinderGeometry(0.3, 0.5, 1, 4)),
      plane: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      rib: new T.TorusGeometry(0.5, 0.045, 6, 14, Math.PI),
      dome: new T.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      wing: (() => {
        const g = new T.BufferGeometry(),
          v = [
            [0, 0.12, 0.6],
            [1, 0.02, -0.1],
            [0, 0.1, -0.55],
            [-1, 0.02, -0.1],
            [0, -0.1, 0],
          ];
        const f = [
          [0, 1, 2],
          [0, 2, 3],
          [0, 4, 1],
          [1, 4, 2],
          [2, 4, 3],
          [3, 4, 0],
        ];
        g.setAttribute('position', new T.BufferAttribute(new Float32Array(f.flat().flatMap((i) => v[i])), 3));
        g.computeVertexNormals();
        return g;
      })(),
      cloak: (() => {
        const g = up(new T.CylinderGeometry(0.2, 0.5, 1, 14, 1, true)),
          a = g.attributes.position;
        for (let i = 0; i < a.count; i++)
          if (a.getY(i) < 0.1) {
            const an = Math.round(Math.atan2(a.getZ(i), a.getX(i)) / (Math.PI / 7)),
              k = (an + 14) % 2;
            a.setY(i, k ? 0.17 : -0.06);
            a.setX(i, a.getX(i) * (k ? 0.95 : 1.04));
            a.setZ(i, a.getZ(i) * (k ? 0.95 : 1.04));
          }
        return g;
      })(),
    };

    /** Add a solid to a figure. */
    const part = (p, g, m, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
      const o = new T.Mesh(geo[g]);
      o.userData.ink = m;
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      o.rotation.set(rx, ry, rz);
      p.add(o);
      return o;
    };
    /** A thin rod from a to b. */
    const limb = (p, m, a, b, r, r2 = r) => {
      const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
        o = part(p, 'stick', m, a[0], a[1], a[2], r, d.length(), r2);
      o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
      return o;
    };
    const resize = (p, k) => {
      for (const c of p.children) {
        c.position.multiplyScalar(k);
        c.scale.multiplyScalar(k);
      }
    };
    const spider = (p, eggs) => {
      part(p, 'ball', 'beast', 0, 1.15, -1.05, 1.5, 1.25, 1.75, -0.25);
      part(p, 'ball', 'beast', 0, 1, 0.15, 0.95, 0.62, 1.05);
      part(p, 'ball', 'beast', 0, 0.98, 0.72, 0.6, 0.5, 0.5);
      for (const q of [-1, 1]) {
        part(p, 'ball', 'red', q * 0.12, 1.1, 0.95, 0.15, 0.15, 0.12);
        part(p, 'ball', 'red', q * 0.27, 1.14, 0.86, 0.11, 0.11, 0.11);
        limb(p, 'pale', [q * 0.14, 0.82, 0.92], [q * 0.1, 0.4, 1.12], 0.1);
        for (let k = 0; k < 4; k++) {
          const an = -0.95 + k * 0.62,
            c = Math.cos(an),
            n = Math.sin(an) * -1;
          const kn = [q * (0.4 + c * 1.25), 1.95 - Math.abs(k - 1.5) * 0.12, 0.1 + n * 1.35],
            ft = [q * (0.5 + c * 2.15), 0, 0.1 + n * 2.35];
          limb(p, 'beast', [q * 0.35, 1, 0.1 + n * 0.35], kn, 0.17);
          limb(p, 'beast', kn, ft, 0.11);
        }
      }
      if (eggs)
        for (let k = 0; k < 5; k++)
          part(p, 'ball', k % 2 ? 'red' : 'pale', Math.sin(k * 1.3) * 0.45, 1.62 + (k % 3) * 0.08, -1.05 + Math.cos(k * 1.9) * 0.5, 0.28, 0.24, 0.28);
    };
    const BEASTS = {
      // ---- you
      keeper(p) {
        part(p, 'cloak', 'coat', 0, 0.12, -0.08, 1.5, 1.5, 1.35);
        part(p, 'cloak', 'coat', 0, 0.95, -0.04, 1.12, 0.62, 0.95);
        part(p, 'cyl', 'visor', 0, 1.42, 0, 0.62, 0.1, 0.6);
        part(p, 'ball', 'suit', 0, 1.78, 0.04, 0.6, 0.62, 0.62);
        part(p, 'box', 'visor', 0, 1.74, 0.3, 0.44, 0.13, 0.14);
        part(p, 'cyl', 'coat', 0.42, 1.05, 0.2, 0.17, 0.62, 0.17, 1.2, 0.35);
        part(p, 'cyl', 'visor', 0.62, 0, 0.72, 0.09, 2.7, 0.09);
        part(p, 'cyl', 'visor', 0.62, 2.62, 0.7, 0.08, 0.62, 0.08, 1.57);
        part(p, 'cyl', 'visor', 0.62, 2.3, 1.2, 0.4, 0.09, 0.4);
        part(p, 'cyl', 'glow', 0.62, 1.84, 1.2, 0.34, 0.46, 0.34);
        part(p, 'cyl', 'visor', 0.62, 1.76, 1.2, 0.4, 0.09, 0.4);
        part(p, 'box', 'visor', -0.2, 1.9, -0.34, 0.05, 1, 0.05, -0.25);
      },
      // ---- the three bosses
      matriarch(p) {
        BEASTS.worm(p);
        resize(p, 2.1);
        const h = [Math.sin(5) * 0.25, 5.4, 3.7];
        for (let k = 0; k < 9; k++) {
          const an = (k / 9) * Math.PI * 2;
          part(
            p,
            'cone',
            k % 2 ? 'pale' : 'beast',
            h[0] + Math.cos(an) * 1.5,
            h[1] + Math.sin(an) * 1.4,
            h[2] - 0.6,
            0.7,
            2.6,
            0.5,
            -0.7 - Math.sin(an) * 0.9,
            0,
            -Math.cos(an) * 1.2,
          );
        }
        for (let k = 0; k < 5; k++) part(p, 'cone', 'pale', 0, 3.4 + Math.sin(k * 0.8) * 2.4, -1.8 + k * 0.9, 0.6, 1.8, 0.6, -0.7 + k * 0.15);
        for (let k = 0; k < 6; k++) part(p, 'ball', 'red', Math.cos(k * 1.05) * 1.15, 1.2 + (k % 3) * 0.7, -2.2 + Math.sin(k * 1.05) * 0.9, 0.55, 0.45, 0.55);
      },
      heart(p) {
        BEASTS.golem(p);
        resize(p, 1.45);
        part(p, 'ring', 'pale', 0, 4, -0.2, 7.4, 7.4, 8, 0.25);
        part(p, 'ring', 'red', 0, 4, -0.1, 6.2, 6.2, 4, 0.25);
        part(p, 'ball', 'red', 0, 3.4, 1.75, 1.5, 1.5, 1);
        for (let k = 0; k < 6; k++) {
          const an = (k / 6) * Math.PI * 2;
          part(p, 'box', 'pale', Math.cos(an) * 3.6, 4 + Math.sin(an) * 3.6 - 0.45, -0.2 + Math.sin(an) * -0.9, 0.9, 0.9, 0.9, 0.25, 0, an);
        }
      },
      overseer(p) {
        part(p, 'hex', 'beast', 0, 2.6, 0, 3, 2.2, 3);
        part(p, 'hex', 'pale', 0, 4.6, 0, 3.5, 0.5, 3.5);
        part(p, 'hex', 'pale', 0, 2.3, 0, 2.6, 0.45, 2.6);
        part(p, 'ball', 'red', 0, 3.7, 1.15, 1.35, 1.35, 0.9);
        part(p, 'ring', 'pale', 0, 3.7, 1.3, 2, 2, 3);
        for (const y of [3, 4.3]) part(p, 'box', 'red', 0, y, 1.36, 1.7, 0.1, 0.1);
        part(p, 'ring', 'beast', 0, 3.6, 0, 5.4, 5.4, 5, Math.PI / 2 + 0.16);
        for (let k = 0; k < 6; k++) {
          const an = (k / 6) * Math.PI * 2 + 0.52,
            c = Math.cos(an),
            n = Math.sin(an);
          part(p, 'box', 'pale', c * 2.7, 3.25 - n * 0.42, n * 2.7, 0.7, 0.8, 0.7, 0, -an);
          part(p, 'box', 'red', c * 2.95, 3.55 - n * 0.42, n * 2.95, 0.25, 0.2, 0.25, 0, -an);
          limb(p, 'beast', [c * 0.8, 2.4, n * 0.8], [c * 1.3, 1.2, n * 1.3], 0.13);
          limb(p, 'beast', [c * 1.3, 1.2, n * 1.3], [c * 0.9, 0.25, n * 0.9], 0.08);
        }
        for (const q of [-0.5, 0.5]) limb(p, 'beast', [q, 5, -0.3], [q * 1.4, 6.4, -0.6], 0.12);
      },
      // ---- the station: machines still running their last orders
      drone(p) {
        part(p, 'dome', 'pale', 0, 2.05, 0, 0.95, 0.6, 1.05);
        part(p, 'box', 'beast', 0, 1.8, 0, 0.7, 0.26, 0.85);
        part(p, 'ball', 'red', 0, 2, 0.5, 0.34, 0.3, 0.2);
        for (const [q, w] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          limb(p, 'beast', [q * 0.25, 1.98, w * 0.25], [q * 0.8, 2.1, w * 0.72], 0.1);
          part(p, 'ring', 'pale', q * 0.92, 2.12, w * 0.84, 0.82, 0.82, 1, Math.PI / 2);
          part(p, 'cyl', 'beast', q * 0.92, 2.02, w * 0.84, 0.13, 0.18, 0.13);
        }
        for (const q of [-1, 1]) {
          limb(p, 'beast', [q * 0.2, 1.8, 0.2], [q * 0.32, 1.3, 0.42], 0.07);
          limb(p, 'beast', [q * 0.32, 1.3, 0.42], [q * 0.1, 1.12, 0.55], 0.06);
        }
      },
      welder(p) {
        part(p, 'box', 'pale', 0, 0.62, -0.1, 1.05, 0.5, 1.35);
        part(p, 'box', 'beast', 0, 1.1, -0.35, 0.8, 0.3, 0.7);
        part(p, 'cyl', 'beast', 0, 0.5, -0.1, 1.2, 0.18, 1.5);
        for (const q of [-1, 1]) {
          part(p, 'box', 'red', q * 0.26, 0.86, 0.6, 0.2, 0.12, 0.08);
          for (const w of [-0.55, 0.15]) {
            const kn = [q * 1.05, 1.05, w * 1.5],
              ft = [q * 1.35, 0, w * 1.9];
            limb(p, 'beast', [q * 0.45, 0.7, w], kn, 0.15);
            limb(p, 'pale', kn, ft, 0.12);
            part(p, 'box', 'beast', ft[0], 0, ft[2], 0.3, 0.1, 0.3);
          }
        }
        limb(p, 'beast', [0.1, 1.35, -0.3], [0.25, 2.1, 0.2], 0.16);
        limb(p, 'beast', [0.25, 2.1, 0.2], [0.1, 1.55, 1.15], 0.12);
        part(p, 'cone', 'pale', 0.1, 1.3, 1.1, 0.26, 0.36, 0.26, 2.6);
        part(p, 'ball', 'red', 0.07, 1.24, 1.28, 0.24, 0.24, 0.24);
      },
      warden(p) {
        for (const q of [-1, 1]) {
          part(p, 'box', 'beast', q * 0.27, 0, q * 0.08, 0.32, 0.62, 0.42);
          part(p, 'box', 'pale', q * 0.27, 0.55, q * 0.04, 0.27, 0.5, 0.3);
          part(p, 'box', 'pale', q * 0.68, 1.62, 0, 0.42, 0.42, 0.55);
        }
        part(p, 'box', 'beast', 0, 0.98, 0, 0.74, 0.35, 0.44);
        part(p, 'box', 'pale', 0, 1.25, 0, 0.98, 0.72, 0.6);
        part(p, 'box', 'beast', 0, 1.98, 0.03, 0.46, 0.44, 0.48);
        part(p, 'box', 'red', 0, 2.14, 0.28, 0.4, 0.11, 0.06);
        limb(p, 'beast', [0.7, 1.65, 0.05], [0.72, 1.2, 0.5], 0.2);
        part(p, 'box', 'pale', 0.46, 0.28, 0.84, 1.15, 1.75, 0.12, 0, 0.12);
        part(p, 'box', 'beast', 0.46, 1.5, 0.91, 0.78, 0.14, 0.06, 0, 0.12);
        limb(p, 'beast', [-0.72, 1.6, 0], [-0.8, 1.1, 0.42], 0.2);
        limb(p, 'red', [-0.8, 1.1, 0.42], [-0.72, 1.75, 1.25], 0.08);
      },
      sentry(p) {
        for (const q of [-1, 1]) {
          part(p, 'box', 'beast', q * 0.6, 0, 0, 0.42, 0.56, 1.9);
          part(p, 'cyl', 'pale', q * 0.84, 0.28, 0.55, 0.42, 0.06, 0.42, 0, 0, q * -1.57);
          part(p, 'cyl', 'pale', q * 0.84, 0.28, -0.55, 0.42, 0.06, 0.42, 0, 0, q * -1.57);
        }
        part(p, 'box', 'pale', 0, 0.42, -0.05, 0.95, 0.4, 1.3);
        part(p, 'cyl', 'beast', 0, 0.8, 0, 0.36, 0.75, 0.36);
        part(p, 'box', 'pale', 0, 1.45, -0.1, 0.9, 0.6, 1.1);
        part(p, 'box', 'beast', -0.62, 1.42, -0.2, 0.36, 0.6, 0.8);
        part(p, 'ball', 'red', 0.2, 1.85, 0.44, 0.28, 0.28, 0.2);
        for (const q of [-0.14, 0.14]) limb(p, 'beast', [q, 1.62, 0.4], [q, 1.62, 1.75], 0.13);
        limb(p, 'red', [0.2, 1.85, 0.5], [0.05, 0.5, 6.4], 0.035);
      },
      loader(p) {
        for (const q of [-1, 1]) {
          part(p, 'box', 'beast', q * 0.85, 0, 0.1, 0.8, 0.35, 1.5);
          part(p, 'box', 'pale', q * 0.85, 0.35, -0.1, 0.55, 1.1, 0.7, 0.1);
          part(p, 'cyl', 'beast', q * 0.52, 1.4, 0, 0.7, 0.5, 0.7, 0, 0, q * -1.57);
          part(p, 'box', 'pale', q * 1.55, 2.5, 0, 0.75, 0.95, 1.15);
          limb(p, 'beast', [q * 1.6, 2.7, 0.2], [q * 1.75, 1.55, 0.9], 0.42);
          part(p, 'box', 'pale', q * 1.7, 1.1, 1.3, 0.5, 0.75, 1.1);
          for (const w of [0.85, 1.55]) part(p, 'box', 'beast', q * 1.45, w, 2.15, 0.2, 0.18, 1.3);
          limb(p, 'beast', [q * 0.6, 3.3, -0.75], [q * 0.65, 4.4, -0.95], 0.26);
        }
        part(p, 'box', 'pale', 0, 1.75, -0.1, 2.3, 1.6, 1.6);
        part(p, 'box', 'beast', 0, 2.35, 0.72, 1.3, 0.85, 0.35);
        part(p, 'box', 'red', 0, 2.72, 0.92, 1, 0.16, 0.06);
        part(p, 'box', 'red', -0.8, 1.98, 0.73, 0.2, 0.2, 0.06);
        part(p, 'box', 'beast', 0, 3.3, -0.2, 1.4, 0.35, 1);
      },
      // ---- the planet: animals, all curves and bone
      mite(p) {
        part(p, 'dome', 'pale', 0, 0.42, -0.1, 0.95, 1, 1.15);
        part(p, 'ball', 'beast', 0, 0.42, 0, 0.8, 0.4, 1.05);
        part(p, 'ball', 'beast', 0, 0.48, 0.58, 0.45, 0.38, 0.4);
        for (const q of [-1, 1]) {
          part(p, 'ball', 'red', q * 0.13, 0.56, 0.74, 0.13, 0.13, 0.1);
          limb(p, 'pale', [q * 0.1, 0.4, 0.7], [q * 0.2, 0.3, 1.05], 0.08);
          for (const w of [-0.4, 0, 0.4]) limb(p, 'beast', [q * 0.3, 0.45, w * 0.7], [q * 0.72, 0, w * 1.3], 0.11);
        }
      },
      runner(p) {
        part(p, 'ball', 'beast', 0, 1.25, 0, 0.72, 0.78, 1.6, 0.1);
        part(p, 'ball', 'beast', 0, 1.2, -0.55, 0.62, 0.66, 0.9);
        limb(p, 'beast', [0, 1.4, 0.6], [0, 1.95, 1.2], 0.36);
        part(p, 'cone', 'pale', 0, 1.98, 1, 0.5, 1.15, 0.42, 1.68);
        part(p, 'cone', 'beast', 0, 1.78, 1.05, 0.36, 0.9, 0.24, 1.95);
        for (const q of [-1, 1]) {
          part(p, 'ball', 'red', q * 0.21, 2.06, 1.3, 0.15, 0.15, 0.2);
          limb(p, 'beast', [q * 0.28, 1.2, -0.15], [q * 0.4, 0.78, 0.4 * q + 0.15], 0.3);
          limb(p, 'beast', [q * 0.4, 0.78, 0.4 * q + 0.15], [q * 0.4, 0.42, 0.35 * q - 0.35], 0.17);
          limb(p, 'pale', [q * 0.4, 0.42, 0.35 * q - 0.35], [q * 0.4, 0, 0.35 * q + 0.05], 0.12);
        }
        limb(p, 'beast', [0, 1.25, -0.8], [0, 1.55, -1.7], 0.28);
        limb(p, 'beast', [0, 1.55, -1.7], [0, 1.45, -2.6], 0.13);
        for (let k = 0; k < 5; k++) part(p, 'cone', 'pale', 0, 1.55 - Math.abs(k - 1) * 0.05, 0.5 - k * 0.32, 0.12, 0.5, 0.22, -0.6);
      },
      strider(p) {
        part(p, 'ball', 'beast', 0, 4.1, 0, 1.15, 0.95, 1.9);
        part(p, 'dome', 'pale', 0, 4.25, -0.05, 1.05, 0.95, 1.7);
        part(p, 'ball', 'red', 0, 3.72, 0.1, 0.55, 0.4, 0.8);
        for (const q of [-1, 1])
          for (const w of [-1, 1]) {
            const kn = [q * 1.05, 2.5, w * 1.15 + q * 0.2],
              ft = [q * 0.95, 0, w * 1.45 + q * w * 0.4];
            limb(p, 'beast', [q * 0.4, 4, w * 0.6], kn, 0.18);
            limb(p, 'beast', kn, ft, 0.1);
            part(p, 'ball', 'pale', kn[0], kn[1], kn[2], 0.24, 0.24, 0.24);
          }
        limb(p, 'beast', [0, 4.2, 0.8], [0, 4.6, 1.7], 0.26);
        limb(p, 'beast', [0, 4.6, 1.7], [0, 3.5, 2.35], 0.18);
        part(p, 'cone', 'pale', 0, 3.6, 2.2, 0.3, 0.95, 0.3, 2.6);
      },
      maw(p) {
        limb(p, 'beast', [0, 0, 0], [0.1, 1.25, 0.1], 0.5);
        part(p, 'ball', 'beast', 0.05, 1.55, 0.15, 1.15, 0.95, 1.15);
        part(p, 'ball', 'red', 0.05, 1.85, 0.45, 0.72, 0.62, 0.6);
        for (let k = 0; k < 7; k++) {
          const an = k * 0.8976;
          part(
            p,
            'cone',
            k % 2 ? 'pale' : 'beast',
            0.05 + Math.cos(an) * 0.42,
            1.78 + Math.sin(an) * 0.32,
            0.4 - Math.sin(an) * 0.3,
            0.42,
            1.25,
            0.2,
            0.55 - Math.sin(an) * 0.75,
            0,
            -Math.cos(an) * 1.05,
          );
        }
        for (let k = 0; k < 6; k++) {
          const an = k * 1.047 + 0.4;
          const m = [Math.cos(an) * 0.9, 0.42, Math.sin(an) * 0.9];
          limb(p, 'beast', [0, 0.2, 0], m, 0.2);
          limb(p, 'beast', m, [Math.cos(an) * 1.6, 0, Math.sin(an) * 1.6], 0.12);
        }
      },
      worm(p) {
        const at = (t) => [Math.sin(t * 5) * 0.12, Math.sin(Math.min(1, t * 1.12) * 2.35) * 3.4, -1.3 + t * 3];
        for (let k = 0; k <= 11; k++) {
          const t = k / 11,
            q = at(t),
            r = 1.12 + Math.sin(t * 3) * 0.24;
          part(p, 'ball', k % 3 === 1 ? 'pale' : 'beast', q[0], q[1] - 0.2, q[2], r, r * 0.86, r);
        }
        const h = at(1);
        part(p, 'ball', 'red', h[0], h[1] - 0.42, h[2] + 0.42, 0.8, 0.8, 0.5);
        for (let k = 0; k < 8; k++) {
          const an = k * 0.785;
          part(p, 'cone', 'pale', h[0] + Math.cos(an) * 0.46, h[1] - 0.32 + Math.sin(an) * 0.4, h[2] + 0.42, 0.18, 0.62, 0.18, 2.1);
        }
        for (let k = 0; k < 7; k++) {
          const an = k * 0.9;
          part(p, 'rock' + (k % 3), 'beast', Math.cos(an) * 1.05, 0, -1.3 + Math.sin(an) * 1.05, 0.7, 0.5, 0.7, 0, k);
        }
      },
      ram(p) {
        part(p, 'dome', 'pale', 0, 0.75, -0.25, 2.7, 2.7, 3.3);
        part(p, 'ball', 'beast', 0, 0.8, -0.2, 2.3, 0.85, 2.9);
        for (const w of [-0.9, -0.2, 0.5]) part(p, 'rib', 'beast', 0, 0.78, w, 2.72 - Math.abs(w + 0.2) * 0.55, 2.8 - Math.abs(w + 0.2) * 0.7, 2.2);
        part(p, 'ball', 'beast', 0, 0.95, 1.55, 1.15, 0.85, 0.95);
        part(p, 'cone', 'pale', 0, 1.05, 1.75, 0.5, 1.9, 0.5, 1.15);
        for (const q of [-1, 1]) {
          part(p, 'ball', 'red', q * 0.4, 1.12, 1.92, 0.18, 0.18, 0.18);
          part(p, 'cone', 'pale', q * 0.45, 0.75, 1.75, 0.24, 0.9, 0.24, 1.4, 0, -q * 0.5);
          for (const w of [-1, -0.1, 0.8]) limb(p, 'beast', [q * 0.85, 0.75, w], [q * 1.25, 0, w + 0.1], 0.36);
        }
      },
      ray(p) {
        part(p, 'wing', 'beast', 0, 2.9, 0, 1.9, 1.6, 1.7, 0.08, 0, 0.12);
        part(p, 'ball', 'pale', 0, 2.95, 0.1, 0.62, 0.36, 1.5, 0.08);
        limb(p, 'beast', [0, 2.95, -0.7], [0.2, 3.1, -2.5], 0.09);
        for (const q of [-1, 1]) {
          part(p, 'ball', 'red', q * 0.34, 2.95, 0.72, 0.17, 0.13, 0.17);
          part(p, 'cone', 'pale', q * 0.2, 2.88, 0.85, 0.13, 0.5, 0.13, 1.6);
        }
      },
      // ---- the caves: big spiders, stone golems and the watchers the old machines wake
      hatchling(p) {
        spider(p, 0);
        for (const c of p.children) {
          c.position.multiplyScalar(0.44);
          c.scale.multiplyScalar(0.44);
        }
      },
      spider(p) {
        spider(p, 1);
        for (const c of p.children) {
          c.position.multiplyScalar(1.22);
          c.scale.multiplyScalar(1.22);
        }
      },
      shard(p) {
        part(p, 'rock2', 'beast', 0, 1.25, 0, 1.05, 1.15, 0.9);
        part(p, 'rock0', 'pale', 0, 2.02, 0.12, 0.62, 0.6, 0.6);
        part(p, 'box', 'red', 0, 2.08, 0.42, 0.34, 0.09, 0.1);
        part(p, 'box', 'red', 0, 1.3, 0.5, 0.13, 0.5, 0.1, 0, 0, 0.5);
        for (const q of [-1, 1]) {
          part(p, 'rock1', 'beast', q * 0.32, 0.12, q * 0.12, 0.5, 0.95, 0.52);
          part(p, 'rock0', 'beast', q * 0.82, 1.45, 0.1, 0.5, 0.5, 0.5);
          part(p, 'rock2', 'pale', q * 0.95, 0.75, 0.35, 0.52, 0.78, 0.52);
        }
      },
      golem(p) {
        for (const q of [-1, 1]) {
          part(p, 'rock1', 'beast', q * 0.8, 0.2, q * 0.15, 1.15, 1.7, 1.2);
          part(p, 'rock2', 'pale', q * 1.75, 3.1, 0, 1.5, 1.3, 1.5);
          part(p, 'rock0', 'beast', q * 2.05, 1.9, 0.3, 0.95, 1.4, 0.95);
          part(p, 'rock1', 'pale', q * 2.1, 0.75, 0.65, 1.25, 1.25, 1.25);
          part(p, 'ball', 'red', q * 0.2, 3.62, 1.12, 0.17, 0.12, 0.12);
        }
        part(p, 'rock0', 'beast', 0, 2.4, 0, 2.9, 2.5, 2.1);
        part(p, 'rock2', 'pale', 0, 3.55, 0.6, 0.95, 0.9, 0.9);
        part(p, 'ring', 'red', 0, 2.35, 1.15, 0.95, 0.95, 1.4, -0.12);
        part(p, 'ball', 'red', 0, 2.35, 1.12, 0.42, 0.42, 0.3);
        for (let k = 0; k < 3; k++) part(p, 'obelisk', 'beast', (k - 1) * 0.75, 3.1, -0.65, 0.6, 1.5 - Math.abs(k - 1) * 0.4, 0.6, -0.45, 0, (1 - k) * 0.3);
      },
      watcher(p) {
        part(p, 'ball', 'beast', 0, 3.1, 0, 1.15, 1.15, 1.15);
        part(p, 'ring', 'pale', 0, 3.1, 0, 1.7, 1.7, 1.6, 0.25);
        part(p, 'ball', 'red', 0, 3.1, 0.42, 0.56, 0.56, 0.4);
        for (let k = 0; k < 3; k++) {
          const an = k * 2.094 + 0.52,
            c = Math.cos(an),
            n = Math.sin(an);
          const kn = [c * 1.15, 2.2, n * 1.15];
          limb(p, 'beast', [c * 0.35, 2.8, n * 0.35], kn, 0.15);
          limb(p, 'pale', kn, [c * 1.35, 0, n * 1.35], 0.12);
        }
      },
    };

    /** One figure as a loose group of solids. */
    const figure = (kind) => {
      const p = new T.Group();
      BEASTS[kind](p);
      return p;
    };

    // How each kind walks: [hip height, stride]. Everything below the hip swings, left against right and front
    // against back. Kinds left out glide.
    const GAIT = {
      keeper: [0.5, 0.1],
      mite: [0.45, 0.16],
      runner: [1.15, 0.5],
      strider: [3.4, 0.7],
      ram: [0.8, 0.22],
      hatchling: [0.45, 0.2],
      spider: [1.4, 0.5],
      shard: [0.9, 0.26],
      golem: [1.7, 0.5],
      heart: [2.4, 0.6],
      watcher: [2.2, 0.35],
      welder: [0.9, 0.26],
      warden: [1, 0.36],
      loader: [1.4, 0.45],
    };
    /**
     * Bake a figure into one geometry. Attributes: ink (index into names), leg (phase, weight).
     * scale: how big the figure is drawn in metres per unit.
     */
    function bake(kind, names, scale = 1.12) {
      const g = figure(kind),
        pos = [],
        nor = [],
        ink = [],
        leg = [],
        [hip, stride] = GAIT[kind] || [0, 0];
      g.scale.setScalar(scale);
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        if (!o.isMesh) return;
        const q = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld),
          a = q.attributes.position.array,
          n = q.attributes.normal.array,
          id = names.indexOf(o.userData.ink);
        const mid = new T.Vector3().setFromMatrixPosition(o.matrixWorld),
          step =
            (mid.x > 0 ? 0 : Math.PI) +
            (Math.abs(mid.z) > 0.25 && !/keeper|runner|warden|loader|golem|shard|heart/.test(kind) ? Math.round(mid.z * 1.4) * Math.PI : 0);
        for (let i = 0; i < a.length; i += 3) {
          pos.push(a[i], a[i + 1], a[i + 2]);
          nor.push(n[i], n[i + 1], n[i + 2]);
          ink.push(id);
          leg.push(step, hip ? Math.max(0, 1 - a[i + 1] / (hip * scale)) * stride : 0);
        }
        q.dispose();
      });
      const b = new T.BufferGeometry();
      b.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      b.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      b.setAttribute('ink', new T.Float32BufferAttribute(ink, 1));
      b.setAttribute('leg', new T.Float32BufferAttribute(leg, 2));
      return b;
    }
    return { geo, bake, figure, kinds: Object.keys(BEASTS) };
  }
  G.LastLightShapes = { Shapes };
})(window);
