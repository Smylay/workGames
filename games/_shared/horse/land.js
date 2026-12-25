// Country to put round the horse: ground, hills, trees, grass and flowers, rods and boards. Everything is a mesh with a
// `part` name for HorsePaint, and is meant to stand still. Used by the horse viewer and by Hock and Hoof.
//
//   const land = HorseLand(THREE, { seed: 41 });
//   land.disc(group); land.hills(group);              // flat ground 170 m across, and two rings of hills
//   land.trees([[x, z, size], …], group);
//   land.grass(1500, () => [x, z], group);            // tufts, one in six with a flower
//   land.rod('post', [x, y, z], [x, y, z], radius, stripes, group);
//   paint.scenery(land.meshes);                       // every mesh made so far
(function () {
  'use strict';
  window.HorseLand = function (THREE, { seed = 41 } = {}) {
    const meshes = [];
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const span = (a, b) => a + rnd() * (b - a);
    /** form: two numbers a point. The first is how open it is to the sky; the second belongs to the part. */
    const mesh = (part, pos, nor, idx, form, to) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('form', new THREE.Float32BufferAttribute(form, 2));
      g.setIndex(idx);
      const m = new THREE.Mesh(g);
      m.part = part;
      m.frustumCulled = false;
      to.add(m);
      meshes.push(m);
      return m;
    };

    function disc(to) {
      const pos = [];
      const nor = [];
      const form = [];
      const idx = [];
      const [R, S] = [26, 72];
      for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) {
        const r = 170 * (i / R) ** 2.2;
        const a = (j / S) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
        nor.push(0, 1, 0);
        form.push(1, 0.5);
        if (i < R && j < S) {
          const k = i * (S + 1) + j;
          idx.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1);
        }
      }
      return mesh('ground', pos, nor, idx, form, to);
    }

    /** Two rings of hills, the far one higher. */
    function hills(to) {
      [['hill1', 150, 13, 9, 5], ['hill2', 95, 4.5, 4.5, 7]].forEach(([part, R, h, v, k], n) => {
        const pos = [];
        const nor = [];
        const form = [];
        const idx = [];
        const S = 220;
        for (let j = 0; j <= S; j++) {
          const a = (j / S) * Math.PI * 2;
          const y = h + v * (0.5 * Math.sin(a * k + n) + 0.3 * Math.sin(a * Math.round(k * 2.3) + 2 + n * 3) + 0.14 * Math.sin(a * Math.round(k * 5.1) + 1));
          for (const [q, w] of [[-2, 1], [y * 0.6, 0.97], [y, 0.93]]) {
            pos.push(Math.cos(a) * R * w, q, Math.sin(a) * R * w);
            nor.push(-Math.cos(a) * 0.5, 0.85, -Math.sin(a) * 0.5);
            form.push(1, q / 20);
          }
          if (j < S) for (let i = 0; i < 2; i++) {
            const c = j * 3 + i;
            idx.push(c, c + 1, c + 3, c + 1, c + 4, c + 3);
          }
        }
        mesh(part, pos, nor, idx, form, to);
      });
    }

    /** A few round masses of leaf on a trunk, for each [x, z, size]. */
    const ico = new THREE.IcosahedronGeometry(1, 2);
    const ip = ico.attributes.position;
    function trees(list, to) {
      const [P, N, F, I] = [[], [], [], []];
      const [TP, TN, TF, TI] = [[], [], [], []];
      const tree = (x, z, s) => {
        // small clumps scattered over an egg-shaped crown, lower ones tucked in
        const lobes = Math.hypot(x, z) > 45 ? 12 : 20;
        const lean = span(-0.25, 0.25);
        for (let b = 0; b < lobes; b++) {
          const a = b * 2.4 + x;
          const up = 1 - (2 * (b + 0.5)) / lobes;
          const ring = Math.sqrt(1 - up * up) * span(0.75, 1.15);
          const [cx, cy, cz] = [x + (Math.cos(a) * ring * 1.15 + lean * up) * s, s * (2.45 + up * 1.05 + span(-0.12, 0.12)), z + Math.sin(a) * ring * s];
          const q = s * span(0.42, 0.72);
          const o = P.length / 3;
          for (let i = 0; i < ip.count; i++) {
            const [u, v, w] = [ip.getX(i), ip.getY(i), ip.getZ(i)];
            const k = 1 + 0.13 * Math.sin(u * 5 + b) * Math.sin(v * 6 + x) + 0.1 * Math.sin(w * 11 + u * 9 + b);
            P.push(cx + u * q * k, cy + v * q * k * 0.85, cz + w * q * k);
            N.push(u * 0.6 + (cx - x) / s * 0.5, v * 0.6 + up * 0.5, w * 0.6 + (cz - z) / s * 0.5);
            F.push(0.55 + 0.25 * v + 0.2 * up, 0.5);
            I.push(o + i);
          }
        }
        const o = TP.length / 3;
        for (let j = 0; j <= 7; j++) for (const [y, r] of [[0, 0.17], [s * 0.9, 0.11], [s * 2.2, 0.08]]) {
          const a = (j / 7) * Math.PI * 2;
          TP.push(x + Math.cos(a) * r * s, y, z + Math.sin(a) * r * s);
          TN.push(Math.cos(a), 0, Math.sin(a));
          TF.push(0.8, 0.5);
          if (j < 7) for (let i = 0; i < 2; i++) {
            const c = o + j * 3 + i;
            TI.push(c, c + 1, c + 3, c + 1, c + 4, c + 3);
          }
        }
      };
      for (const [x, z, s] of list) tree(x, z, s);
      return [mesh('leaf', P, N, I, F, to), mesh('trunk', TP, TN, TI, TF, to)];
    }

    /** Tufts of grass and a few flowers. place() says where each one goes. */
    function grass(count, place, to) {
      const [P, N, F, I] = [[], [], [], []];
      const [HP, HN, HF, HI] = [[], [], [], []];
      const blade = (x, z, h, lean, a, w) => {
        const o = P.length / 3;
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        P.push(x - dz * w, 0, z + dx * w, x + dz * w, 0, z - dx * w, x + dx * lean * 0.35 - dz * w * 0.7, h * 0.6, z + dz * lean * 0.35 + dx * w * 0.7, x + dx * lean * 0.35 + dz * w * 0.7, h * 0.6, z + dz * lean * 0.35 - dx * w * 0.7, x + dx * lean, h, z + dz * lean);
        for (const f of [0.15, 0.15, 0.7, 0.7, 1]) {
          N.push(dx * 0.25, 0.95, dz * 0.25 + 0.1);
          F.push(f, h);
        }
        I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
      };
      for (let i = 0; i < count; i++) {
        const [x, z] = place(i);
        const n = 3 + ((rnd() * 5) | 0);
        const big = span(0.06, 0.23);
        for (let j = 0; j < n; j++) blade(x + span(-0.07, 0.07), z + span(-0.07, 0.07), big * span(0.6, 1.2), big * span(0.15, 0.6), rnd() * 6.28, 0.0095);
        if (rnd() < 0.16) {
          const h = big * span(1.1, 1.6);
          const o = HP.length / 3;
          const q = 0.016;
          const tone = rnd();
          for (let j = 0; j < 6; j++) {
            const t = (j / 6) * 6.283;
            HP.push(x + Math.cos(t) * q, h + Math.sin(t) * q, z + Math.cos(t * 2) * q * 0.5);
            HN.push(0, 0.7, 0.7);
            HF.push(1, tone);
            if (j > 1) HI.push(o, o + j - 1, o + j);
          }
        }
      }
      return [mesh('grass', P, N, I, F, to), mesh('flower', HP, HN, HI, HF, to)];
    }

    const UP = new THREE.Vector3(0, 1, 0);
    /** A round bar from a to b. */
    function rod(part, a, b, r, stripes, to) {
      const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
      const g = new THREE.CylinderGeometry(r, r, d.length(), 14, 24);
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      const uv = g.attributes.uv;
      const f = [];
      for (let i = 0; i < uv.count; i++) f.push(1, stripes ? uv.getY(i) : 0);
      return mesh(part, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array), Array.from(g.index.array), f, to);
    }
    return { meshes, rnd, span, mesh, disc, hills, trees, grass, rod };
  };
})();
