// Rally: what grows and lies on the land in the real picture: trees, grass, scrub, stones.
//
//   const wood = Rally.makeWood(THREE, { make, U, scene });    make: a material with the shared uniforms (real.js)
//   wood.show(stage);  wood.chill(cold);                       cold: how snowy the land is beside each metre of road, 0 to 1
//   wood.frame(eye, { reach, plants, all });                   what is drawn from here; all: build everything near at once
//
// The trees are the stage's own (stage.trees), one picture for each trunk, so what you see is what you hit. Grass and
// stones are too small to matter to a car: they are laid out block by block as the car gets near, always the same ones.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const CELL = 40; // metres: trees are drawn in squares this wide
  const BLOCK = 16; // metres of road with its own grass and stones
  const NEAR = 105; // metres to the furthest block that is drawn; the shader fades grass out before that
  const EACH = { plants: 66, stones: 37, rocks: 1.3 }; // tries for every metre of road; most places turn out to be wrong

  function makeWood(THREE, { make, U, scene }) {
    const G = Rally.GLSL;
    const right = { value: new THREE.Vector3(1, 0, 0) }; // the way the pictures turn: to the eye, and for shadows to the sun
    const across = { value: new THREE.Vector3(1, 0, 0) };
    const card = new THREE.InstancedBufferGeometry();
    card.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    card.setIndex([0, 1, 2, 0, 2, 3]);
    const both = THREE.DoubleSide;
    const leaves = make(G.TREE_V, G.TREE_F, { uniforms: { uEyeR: right, uDark: { value: 0 } }, side: both, alphaToCoverage: true });
    const shade = make(G.TREE_V, G.TREE_F, { uniforms: { uEyeR: across, uDark: { value: 1 } }, side: both });
    const blades = make(G.BRUSH_V, G.BRUSH_F, { uniforms: { uEyeR: right }, side: both, alphaToCoverage: true });
    const stone = make(G.STONE_V, G.STONE_F);

    /** A ball with its corners knocked about. Points that meet are shared, so it has no cracks. */
    function rock(detail) {
      const from = new THREE.IcosahedronGeometry(1, detail).attributes.position;
      const known = {};
      const points = [];
      const index = [];
      for (let i = 0; i < from.count; i++) {
        const v = [from.getX(i), from.getY(i), from.getZ(i)];
        const key = v.map((c) => Math.round(c * 1000)).join();
        if (known[key] === undefined) {
          known[key] = points.length / 3;
          const r = 1 + 0.2 * Rally.noise(v[0] * 1.3 + 5, v[1] * 1.3 + v[2] * 0.9) + 0.09 * Rally.noise(v[0] * 3.1 + v[1] * 2, v[2] * 3.1);
          points.push(...v.map((c) => c * r));
        }
        index.push(known[key]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      return g;
    }
    const rocks = [rock(0), rock(1), rock(2)];

    /** Many of one shape. list: eight numbers for each, the place and size (aT) and the kind, luck, side and snow (aW). */
    function many(shape, material, list, high) {
      const g = new THREE.InstancedBufferGeometry();
      for (const name of Object.keys(shape.attributes)) g.setAttribute(name, shape.attributes[name]);
      g.setIndex(shape.index);
      const a = new Float32Array(list.length * 4);
      const b = new Float32Array(list.length * 4);
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      list.forEach((q, i) => {
        for (let k = 0; k < 4; k++) {
          a[i * 4 + k] = q[k];
          b[i * 4 + k] = q[k + 4];
        }
        box.expandByPoint(p.set(q[0], q[1], q[2]));
      });
      g.setAttribute('aT', new THREE.InstancedBufferAttribute(a, 4));
      g.setAttribute('aW', new THREE.InstancedBufferAttribute(b, 4));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, material);
      // The shaders place everything themselves. The mesh only stands in the middle of it, so that three.js draws near ones
      // first and leaves out what is behind the camera.
      const ball = box.getBoundingSphere(new THREE.Sphere());
      mesh.position.copy(ball.center);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), ball.radius + high);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      return mesh;
    }
    const drop = (mesh) => {
      scene.remove(mesh);
      mesh.geometry.dispose();
    };

    // ---------------------------------------------------------------- trees
    let stage = null;
    let cold = null;
    let cells = []; // { x, z, tree, dark, owners }
    const ownerAt = (x, z) => {
      const c = clamp(Math.round((x - stage.minX) / stage.grid), 0, stage.gw - 1);
      const r = clamp(Math.round((z - stage.minZ) / stage.grid), 0, stage.gh - 1);
      return stage.owner[r * stage.gw + c];
    };
    function plant() {
      const dice = Rally.dice(stage.def.seed + 11);
      const squares = new Map();
      for (const t of stage.trees) {
        const own = ownerAt(t.x, t.z);
        const birches = Rally.noise(t.x / 30 + 9, t.z / 30) * 0.5 + 0.5 > 0.68;
        const [roll, pick, luck, side] = [dice(), dice(), dice(), dice()];
        const kind = roll < (birches ? 0.53 : 0.13) && stage.styles[own].verge !== 'drift' ? 4 : roll > 0.86 ? 3 : Math.floor(pick * 3);
        const key = `${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
        if (!squares.has(key)) squares.set(key, { list: [], owners: [] });
        const to = squares.get(key);
        to.list.push([t.x, t.y - 0.13, t.z, t.back ? t.h : t.h * 1.08, kind, luck, side < 0.5 ? 0 : 1, 0]);
        to.owners.push(own);
      }
      cells = [...squares.values()].map(({ list, owners }) => {
        const tree = many(card, leaves, list, 17);
        const dark = new THREE.Mesh(tree.geometry, shade);
        dark.layers.set(1); // only the lamps that make shadows see it
        dark.position.copy(tree.position);
        dark.updateMatrix();
        dark.matrixAutoUpdate = false;
        scene.add(dark);
        return { x: tree.position.x, z: tree.position.z, tree, dark, owners };
      });
    }

    // ---------------------------------------------------------------- grass and stones
    let blocks = []; // { x, z, dice seed, meshes }
    function lay(b) {
      const dice = Rally.dice(stage.def.seed * 7919 + b.k * 131 + 5);
      const { n, closed, half, styles, px, pz, tx, tz } = stage;
      const from = b.k * BLOCK;
      const long = Math.min(BLOCK, n - from);
      const plants = [];
      const stones = [[], [], []];
      /** A point beside the road, or null where another part of the road or the round pad is. */
      const spot = (s, d, gap) => {
        const i = Math.min(n - 1, Math.floor(s));
        const u = s - i;
        const x = px[i] + tx[i] * u - tz[i] * d;
        const z = pz[i] + tz[i] * u + tx[i] * d;
        const own = stage.nearest(x, z);
        if (gap && own >= 0 && Math.abs((z - pz[own]) * tx[own] - (x - px[own]) * tz[own]) < half[own] + gap && (closed || (own > 0 && own < n - 1))) return null;
        if (stage.pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 0.5)) return null;
        return { x, z, y: stage.shapeAt(own, x, z) + (own >= 0 && stage.within[own] >= 0 && Math.abs(d) < half[i] + 1 ? stage.fineAt(own, x, z) : 0), snow: cold[Math.max(0, own < 0 ? i : own)] };
      };
      for (let t = 0; t < long * EACH.plants; t++) {
        const s = from + dice() * long;
        const [side, out, a, c, e, f, g] = [dice() < 0.5 ? -1 : 1, dice() ** 1.7 * 19, dice(), dice(), dice(), dice(), dice()];
        const p = spot(s, side * (half[Math.floor(s)] + 0.55 + out), 0.5);
        if (!p || (p.snow > 0.5 && a < 0.86)) continue;
        const v = Rally.noise(p.x / 7, p.z / 7) * 0.5 + 0.5;
        const w = Rally.noise(p.x / 2.1 + 40, p.z / 2.1) * 0.5 + 0.5;
        if (w * 0.7 + v * 0.5 < 0.4 + (out < 0.8 ? 0.22 : 0)) continue;
        const kind = p.snow > 0.5 ? 1 : c < 0.1 + (v > 0.62 ? 0.3 : 0) ? 3 : v < 0.44 || e < 0.16 ? 1 : 0;
        const high = (kind === 3 ? 0.62 : kind === 1 ? 0.6 : 0.46) * (0.55 + f * 0.85) * (out < 1.2 ? 0.7 : 1);
        plants.push([p.x, p.y - 0.05, p.z, high, kind, g, a < 0.5 ? 0 : 1, p.snow]);
      }
      for (let t = 0; t < long * EACH.stones; t++) {
        const s = from + dice() * long;
        const [across, a, b2, size, luck] = [dice(), dice(), dice(), dice(), dice()];
        const i = Math.floor(s);
        const made = stage.override || styles[i].surface;
        if (made !== 'gravel' && made !== 'hardpack') continue;
        const d = (across - 0.5) * 2 * (half[i] + 1);
        const swept = Math.exp(-(((Math.abs(d) - 0.8) / 0.36) ** 2)); // the wheels of others threw them out of here
        if (a < swept * 0.93 || (made === 'hardpack' && b2 < 0.6)) continue;
        const p = spot(s, d, 0);
        const r = 0.01 + 0.03 * size ** 3.2;
        if (p) stones[r < 0.025 ? 0 : 1].push([p.x, p.y + r * 0.25, p.z, r, 0, luck, 0, 0]);
      }
      for (let t = 0; t < long * EACH.rocks; t++) {
        const s = from + dice() * long;
        const [side, a, b2, size, luck] = [dice() < 0.5 ? -1 : 1, dice(), dice(), dice(), dice()];
        const p = spot(s, side * (half[Math.floor(s)] + 1.4 + a * b2 * 22), 0.8);
        const r = 0.05 + 0.12 * size ** 3; // none so big that a car should have felt it
        if (p) stones[2].push([p.x, p.y + r * 0.15, p.z, r, 1, luck, 0, p.snow]);
      }
      b.meshes = [];
      if (plants.length) b.meshes.push(many(card, blades, plants, 1.5));
      b.grass = plants.length ? b.meshes[0].geometry : null;
      b.all = plants.length;
      stones.forEach((list, k) => list.length && b.meshes.push(many(rocks[k], stone, list, 0.5)));
    }
    function clear(b) {
      if (!b.meshes) return;
      b.meshes.forEach(drop);
      b.meshes = b.grass = null;
    }

    return {
      get counts() {
        return { trees: cells.reduce((n, c) => n + c.owners.length, 0), blocks: blocks.filter((b) => b.meshes).length };
      },
      show(next) {
        for (const c of cells) {
          drop(c.tree);
          scene.remove(c.dark);
        }
        blocks.forEach(clear);
        stage = next;
        cells = [];
        blocks = [];
        if (!stage) return;
        plant();
        for (let k = 0; k * BLOCK < stage.n; k++) {
          const i = Math.min(stage.n - 1, Math.round((k + 0.5) * BLOCK));
          blocks.push({ k, x: stage.px[i], z: stage.pz[i], meshes: null });
        }
      },
      /** Snow on everything, or none: it goes with what lies beside the road. */
      chill(next) {
        cold = next;
        for (const { tree, owners } of cells) {
          const a = tree.geometry.attributes.aW;
          owners.forEach((own, i) => (a.array[i * 4 + 3] = cold[own]));
          a.needsUpdate = true;
        }
        blocks.forEach(clear);
      },
      frame(eye, { reach, plants, all }) {
        const { x, z } = eye.position;
        const m = eye.matrixWorld.elements;
        right.value.set(m[0], m[1], m[2]);
        const sun = U.uSun.value;
        across.value.set(-sun.z, 0, sun.x).normalize();
        for (const c of cells) c.tree.visible = Math.hypot(c.x - x, c.z - z) < reach + CELL;
        let next = null;
        let best = NEAR + 15;
        for (const b of blocks) {
          const far = Math.hypot(b.x - x, b.z - z);
          if (b.meshes) {
            if (far > 220) clear(b);
            else {
              for (const mesh of b.meshes) mesh.visible = far < NEAR;
              if (b.grass) b.grass.instanceCount = Math.ceil(b.all * plants);
            }
          } else if (far < NEAR + 15 && all) lay(b);
          else if (far < best) [next, best] = [b, far];
        }
        if (next) lay(next); // one a frame is enough: a car needs 15 frames and more for one block
      },
      close() {
        this.show(null);
        for (const o of [leaves, shade, blades, stone, card, ...rocks]) o.dispose();
      },
    };
  }

  Object.assign(Rally, { makeWood });
})();
