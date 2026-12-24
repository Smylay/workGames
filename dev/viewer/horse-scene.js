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
    const land = window.HorseLand(THREE, { seed: 41 });
    const { meshes, span } = land;
    const PATCH = 22; // the grass repeats every 22 m
    const COUNTRY = 116; // and the trees every 116 m
    land.disc(near);
    land.hills(near);
    land.trees([[-12, -15, 1.9], [-16.5, -20, 2.3], [7, -34, 1.7], [13, -27, 2.2], [18, -23, 1.6], [-27, -36, 2.4], [-31, -43, 2.1], [24, -44, 2.6], [33, -36, 2.3], [-40, -30, 2.4], [3.5, -58, 2.1], [-3, -66, 2.4], [42, -18, 2.4], [-30, 24, 2.3], [26, 26, 2.2], [-12, 34, 2.4], [10, 40, 2.4]], trees);
    land.grass(1500, () => [span(-PATCH / 2, PATCH / 2), span(-PATCH / 2, PATCH / 2)], grass);
    // one upright fence: striped poles between plain wooden stands, as high as you ask
    const fence = new THREE.Group();
    group.add(fence);
    const rails = [];
    {
      const rod = (part, a, b, r, stripes) => land.rod(part, a, b, r, stripes, fence);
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
