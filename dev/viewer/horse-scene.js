// The stand-in field for looking at the horse: ground, grass, flowers, trees, hills and one fence.
// Development only. It repeats for ever: around(x, z) keeps it under the horse wherever it goes.
(function () {
  'use strict';
  window.HorseScene = function (THREE) {
    const group = new THREE.Group();
    const near = new THREE.Group(); // ground and hills, which go where the horse goes
    const grass = new THREE.Group();
    const trees = new THREE.Group();
    group.add(near, grass, trees);
    const meshes = [];
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const span = (a, b) => a + rnd() * (b - a);
    const PATCH = 22; // the grass repeats every 22 m
    const COUNTRY = 116; // and the trees every 116 m
    const add = (part, pos, nor, idx, form, to) => {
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

    // ground
    {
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
      add('ground', pos, nor, idx, form, near);
    }
    // hills: two rings, the far one higher
    [['hill1', 150, 13, 9, 5], ['hill2', 95, 4.5, 4.5, 7]].forEach(([part, R, h, v, k], n) => {
      const pos = [];
      const nor = [];
      const form = [];
      const idx = [];
      const S = 220;
      for (let j = 0; j <= S; j++) {
        const a = (j / S) * Math.PI * 2;
        const y = h + v * (0.5 * Math.sin(a * k + n) + 0.3 * Math.sin(a * k * 2.3 + 2 + n * 3) + 0.14 * Math.sin(a * k * 5.1 + 1));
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
      add(part, pos, nor, idx, form, near);
    });
    // trees: a few round masses of leaf on a trunk
    const ico = new THREE.IcosahedronGeometry(1, 2);
    const ip = ico.attributes.position;
    {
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
      for (const [x, z, s] of [[-12, -15, 1.9], [-16.5, -20, 2.3], [7, -34, 1.7], [13, -27, 2.2], [18, -23, 1.6], [-27, -36, 2.4], [-31, -43, 2.1], [24, -44, 2.6], [33, -36, 2.3], [-40, -30, 2.4], [3.5, -58, 2.1], [-3, -66, 2.4], [42, -18, 2.4], [-30, 24, 2.3], [26, 26, 2.2], [-12, 34, 2.4], [10, 40, 2.4]]) tree(x, z, s);
      add('leaf', P, N, I, F, trees);
      add('trunk', TP, TN, TI, TF, trees);
    }
    // grass and flowers
    {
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
      for (let i = 0; i < 1500; i++) {
        const x = span(-PATCH / 2, PATCH / 2);
        const z = span(-PATCH / 2, PATCH / 2);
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
      add('grass', P, N, I, F, grass);
      add('flower', HP, HN, HI, HF, grass);
    }
    // one upright fence: striped poles between plain wooden stands, as high as you ask
    const fence = new THREE.Group();
    group.add(fence);
    const rails = [];
    {
      const rod = (part, a, b, r, stripes, to = fence) => {
        const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
        const g = new THREE.CylinderGeometry(r, r, d.length(), 14, 24);
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())));
        g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
        const uv = g.attributes.uv;
        const f = [];
        for (let i = 0; i < uv.count; i++) f.push(1, stripes ? uv.getY(i) : 0);
        return add(part, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array), Array.from(g.index.array), f, to);
      };
      for (let i = 0; i < 4; i++) rails.push(rod('pole', [0, 0, -1.55], [0, 0, 1.55], 0.05, 1));
      for (const s of [-1, 1]) {
        rod('post', [0, 0, 1.62 * s], [0, 1.6, 1.62 * s], 0.05);
        rod('post', [0, 0, 2.15 * s], [0, 1.15, 2.15 * s], 0.045);
        rod('post', [-0.35, 0.03, 1.62 * s], [0.35, 0.03, 1.62 * s], 0.04);
        rod('post', [-0.35, 0.03, 2.15 * s], [0.35, 0.03, 2.15 * s], 0.04);
        rod('post', [0, 1.4, 1.62 * s], [0, 1.02, 2.15 * s], 0.035);
        rod('post', [0, 0.85, 1.62 * s], [0, 0.62, 2.15 * s], 0.03);
        rod('post', [0, 0.4, 1.62 * s], [0, 0.3, 2.15 * s], 0.03);
      }
    }
    /** Stand the fence at (x, z), square to someone coming at this heading, its top rail `height` metres up. */
    function setFence(x, z, heading, height) {
      fence.position.set(x, 0, z);
      fence.rotation.y = heading;
      const n = height > 1.15 ? 4 : height > 0.75 ? 3 : 2;
      rails.forEach((m, i) => {
        m.visible = i < n;
        m.position.y = height - 0.05 - (i * (height - 0.05)) / n;
      });
    }
    setFence(0, 0, 0, 1);

    // copies on every side, so the country never runs out
    const copy = (from, size, at) => {
      for (const m of [...from.children]) for (const [i, j] of at) {
        const c = i || j ? m.clone() : m;
        c.part = m.part;
        c.position.set(i * size, 0, j * size);
        if (c !== m) from.add(c), meshes.push(c);
      }
    };
    copy(grass, PATCH, [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j])));
    copy(trees, COUNTRY, [[0, 0], [1, 0], [0, 1], [1, 1]]);
    /** Bring the country round to wherever the horse has got to. */
    function around(x, z) {
      near.position.set(x, 0, z);
      grass.position.set(Math.round(x / PATCH) * PATCH, 0, Math.round(z / PATCH) * PATCH);
      trees.position.set(Math.floor(x / COUNTRY) * COUNTRY, 0, Math.floor(z / COUNTRY) * COUNTRY);
    }
    around(0, 0);
    /** Everything but the fence: too big or too flat to be worth a shadow. */
    const far = meshes.filter((m) => m.part !== 'pole' && m.part !== 'post');
    return { group, fence, meshes, far, around, setFence };
  };
})();
