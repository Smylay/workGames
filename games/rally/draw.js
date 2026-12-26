// Rally: the picture. It only reads the car and the stage, and changes neither.
//
// Alone this file draws the plain one, for PCs without a graphics chip: boxes, cones and flat colours. The real one
// (real/real.js) is put over it with view.wear(skin): the land, the road, the posts and the cameras are then still from
// here, and the skin gives them materials, light, weather, another car, trees and dust.
//
//   const view = Rally.makeView(THREE, canvas);
//   view.show(stage);               // build the land, the road and the trees
//   view.paint();                   // colour the ground again, after stage.override has changed
//   view.frame(dt, car, ahead);     // ahead: seconds the picture is further than the last physics step
//   view.camera = 'chase' | 'far' | 'bonnet';
//   view.weather = 'rain';          // one of Rally.WEATHER; call paint() when the ground has to change with it
//
// The ground is drawn from stage.shapeAt and stage.surfaceAt, the same functions the wheels ask.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

  // One colour for each surface, and how much it varies from place to place.
  const COLOURS = {
    tarmac: ['#565b61', 0.05], wet: ['#343c46', 0.05], hardpack: ['#a8957a', 0.08], gravel: ['#c9a468', 0.14], mud: ['#6a4e38', 0.16],
    snow: ['#dfe7ee', 0.04], ice: ['#93c4dc', 0.07], grass: ['#7f9464', 0.12], drift: ['#f4f8fb', 0.03],
    slick: ['#7a6b57', 0.08], sodden: ['#94774a', 0.14], soaked: ['#5f7350', 0.12],
  };
  // The weather in the plain picture: the sky, metres to where the air begins to hide things and to where it hides all, and
  // how much light comes from everywhere and from the sun.
  const AIR = { clear: ['#c3ced6', 90, 430, 0.72, 0.42], evening: ['#e3c6a4', 90, 430, 0.62, 0.5], rain: ['#9aa5ae', 40, 330, 0.66, 0.16], night: ['#26304a', 30, 260, 0.34, 0.14], fog: ['#d6d6d2', 8, 125, 0.74, 0.2] };
  const FAR = 430;

  function makeView(THREE, canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const scene = new THREE.Scene();
    const sky = new THREE.Color();
    scene.fog = new THREE.Fog(sky, 90, FAR);
    const eye = new THREE.PerspectiveCamera(62, 1, 0.12, FAR + 60);
    const soft = new THREE.HemisphereLight('#ffffff', '#8b8577', 0.72);
    scene.add(soft);
    const sun = new THREE.DirectionalLight('#fff4e0', 0.42);
    sun.position.set(-0.5, 1, 0.35);
    scene.add(sun);
    let skin = null;
    let weather = 'clear';
    function air() {
      const [colour, from, to, all, one] = AIR[weather];
      sky.set(colour);
      scene.background = skin ? null : sky;
      Object.assign(scene.fog, { color: sky, near: from, far: to });
      soft.intensity = all;
      sun.intensity = one;
      if (skin) skin.dress(weather);
    }
    const tones = Object.fromEntries(Object.entries(COLOURS).map(([id, [hex, vary]]) => [id, { c: new THREE.Color(hex), vary }]));

    // Grain, so that speed can be seen on an empty road.
    function grain(size, draw) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    }
    const rnd = Rally.dice(7);
    const speckle = grain(256, (g, n) => {
      g.fillStyle = '#ececec';
      g.fillRect(0, 0, n, n);
      for (let i = 0; i < 2600; i++) {
        const v = 200 + Math.floor(rnd() * 55);
        g.fillStyle = `rgb(${v},${v},${v})`;
        const s = 1 + rnd() * rnd() * 5;
        g.fillRect(rnd() * n, rnd() * n, s, s);
      }
    });
    const ground = new THREE.MeshLambertMaterial({ vertexColors: true, map: speckle });

    const world = new THREE.Group();
    scene.add(world);
    let stage = null;
    let pieces = []; // { x, z, near, far }: the bumps, finely drawn close by and coarser further off
    let sheets = []; // { points, colours, mesh }: what paint() colours
    let woods = [];

    const tint = new THREE.Color();
    const sample = Rally.blankSurface();
    function colourAt(i, x, z, out, o) {
      const s = stage.surfaceAt(i, x, z, sample) && sample;
      const a = tones[s.a.id];
      const b = tones[s.b.id];
      const t = s.t;
      const k = 1 + (Rally.noise(x / 3.1, z / 3.1) * 0.6 + Rally.noise(x / 19, z / 19)) * lerp(a.vary, b.vary, t);
      tint.copy(a.c).lerp(b.c, t).multiplyScalar(k);
      out[o] = tint.r;
      out[o + 1] = tint.g;
      out[o + 2] = tint.b;
    }

    // Slopes are asked of the stage too, not worked out from the triangles, so that no seam shows where two sheets meet.
    const normal = [0, 1, 0];
    function slopeAt(x, z) {
      const e = 0.5;
      const at = (a, b) => stage.shapeAt(stage.nearest(a, b), a, b);
      const nx = at(x - e, z) - at(x + e, z);
      const nz = at(x, z - e) - at(x, z + e);
      const l = Math.hypot(nx, 2 * e, nz);
      normal[0] = nx / l;
      normal[1] = (2 * e) / l;
      normal[2] = nz / l;
      return normal;
    }

    function sheet(points, uvs, index, centre, slopes, shade) {
      const n = points.length / 3;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setIndex(index);
      const normals = new Float32Array(n * 3);
      if (slopes) normals.set(slopes);
      else for (let v = 0; v < n * 3; v += 3) normals.set(slopeAt(centre[v + 1], centre[v + 2]), v);
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, skin ? skin.ground : ground);
      mesh.matrixAutoUpdate = false;
      world.add(mesh);
      if (skin) skin.survey({ points: centre, mesh });
      sheets.push({ points: centre, colours: geo.attributes.color, mesh, shade });
      return mesh;
    }

    function buildRoad() {
      const { n, closed, half, room, px, pz, tx, tz } = stage;
      const STEP = 2;
      const ROWS = 60; // in one piece
      const rows = closed ? Math.ceil(n / STEP) : Math.floor((n - 1) / STEP);
      for (let r0 = 0; r0 < rows; r0 += ROWS) {
        const points = [];
        const uvs = [];
        const index = [];
        const at = [];
        const r1 = Math.min(rows, r0 + ROWS);
        let width = 0;
        for (let r = r0; r <= r1; r++) {
          const i = closed ? (r * STEP) % n : Math.min(n - 1, r * STEP);
          const hw = half[i];
          const cut = stage.sections.some((q) => i > q.from && i < q.to); // buildRough draws the road itself here
          const line = [];
          for (const side of [-1, 1]) {
            const end = room[side < 0 ? 0 : 1][i];
            const outer = [hw - 0.9, hw - 0.25, hw + 0.3, hw + 0.9, hw + 1.5, hw + 2.3, hw + 4, hw + 6.5, end];
            const list = [0.42, 0.82, 1.25, ...outer.map((o) => Math.min(o, end))];
            list.push(end + 0.8); // a little too far, so that no gap is left where it meets the land or another road
            if (side < 0) line.push([-end - 0.8, 0.7], ...list.reverse().map((o) => [-o, 0]), [0, 0]);
            else line.push(...list.map((o) => [o, 0]), [end + 0.8, 0.7]);
          }
          width = line.length;
          for (const [d, drop] of line) {
            const x = px[i] - tz[i] * d;
            const z = pz[i] + tx[i] * d;
            const own = Math.abs(d) < hw + 0.5 ? i : stage.nearest(x, z);
            points.push(x, stage.shapeAt(own, x, z) - drop - (cut && Math.abs(d) < hw + 0.5 ? 0.4 : 0), z);
            uvs.push(d / 3.4, (r * STEP) / 3.4);
            at.push(own, x, z);
          }
        }
        for (let r = 0; r < r1 - r0; r++) {
          for (let c = 0; c < width - 1; c++) {
            const a = r * width + c;
            index.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
          }
        }
        // Rows run along the road and columns to the right of it, so these triangles face up.
        for (let q = 0; q < index.length; q += 3) [index[q + 1], index[q + 2]] = [index[q + 2], index[q + 1]];
        sheet(points, uvs, index, at);
      }
    }

    /** The washboard, the holes and the rest, point by point as fine as each needs: what you see is what the tyres feel. */
    function buildRough() {
      const { n, px, pz, tx, tz, half } = stage;
      for (const q of stage.sections) {
        const wide = half[Math.round((q.from + q.to) / 2)] + 0.9;
        const cols = Math.ceil((wide * 2) / q.mesh[1]) + 1;
        const all = Math.round((q.to - q.from) / q.mesh[0]);
        const piece = Math.max(4, Math.round(14 / q.mesh[0])); // rows in one mesh: 14 m, so that what is behind is not drawn
        const point = (r, c) => {
          const s = q.from + ((q.to - q.from) * r) / all;
          const d = -wide + (2 * wide * c) / (cols - 1);
          const i = Math.min(n - 2, Math.floor(s));
          const t = s - i;
          const own = t < 0.5 ? i : i + 1;
          const x = lerp(px[i], px[i + 1], t) - lerp(tz[i], tz[i + 1], t) * d;
          const z = lerp(pz[i], pz[i + 1], t) + lerp(tx[i], tx[i + 1], t) * d;
          const fine = stage.fineAt(own, x, z);
          return { own, x, y: stage.shapeAt(own, x, z) + fine, z, fine, u: d / 3.4, v: s / 3.4 };
        };
        for (let r0 = 0; r0 < all; r0 += piece) {
          const r1 = Math.min(all, r0 + piece);
          // one row more at each end, for the slopes there
          const rows = [];
          for (let r = r0 - 1; r <= r1 + 1; r++) rows.push(Array.from({ length: cols }, (_, c) => point(clamp(r, 0, all), c)));
          const points = [], uvs = [], at = [], shade = [], normals = [], index = [];
          for (let r = 1; r < rows.length - 1; r++) {
            for (let c = 0; c < cols; c++) {
              const p = rows[r][c];
              const a = rows[r - 1][c], b = rows[r + 1][c];
              const l = rows[r][Math.max(0, c - 1)], m = rows[r][Math.min(cols - 1, c + 1)];
              const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z, bx = m.x - l.x, by = m.y - l.y, bz = m.z - l.z;
              const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
              const k = 1 / (Math.hypot(nx, ny, nz) || 1);
              normals.push(nx * k, ny * k, nz * k);
              points.push(p.x, p.y, p.z);
              uvs.push(p.u, p.v);
              at.push(p.own, p.x, p.z);
              shade.push(clamp(1 + p.fine * 5, 0.55, 1.18)); // hollows are darker
              if (r < rows.length - 2 && c < cols - 1) {
                const o = (r - 1) * cols + c;
                index.push(o, o + 1, o + cols, o + 1, o + cols + 1, o + cols);
              }
            }
          }
          const near = sheet(points, uvs, index, at, normals, shade);
          // The same points, but only some of them.
          const lines = (count, by) => [...Array(count).keys()].filter((v) => v % by === 0 || v === count - 1);
          const R = lines(r1 - r0 + 1, Math.max(1, Math.floor(0.25 / q.mesh[0])));
          const C = lines(cols, Math.max(1, Math.floor(0.4 / q.mesh[1])));
          const few = [];
          for (let r = 1; r < R.length; r++) {
            for (let c = 1; c < C.length; c++) {
              const a = R[r - 1] * cols, b = R[r] * cols;
              few.push(a + C[c - 1], a + C[c], b + C[c - 1], a + C[c], b + C[c], b + C[c - 1]);
            }
          }
          const geo = new THREE.BufferGeometry();
          for (const name of Object.keys(near.geometry.attributes)) geo.setAttribute(name, near.geometry.attributes[name]);
          geo.setIndex(few);
          geo.boundingSphere = near.geometry.boundingSphere;
          const far = new THREE.Mesh(geo, near.material);
          far.matrixAutoUpdate = false;
          world.add(far);
          const { x, z } = geo.boundingSphere.center;
          pieces.push({ x, z, near, far });
        }
      }
    }

    /** Which pieces of the bumps are drawn finely, seen from here. */
    function detail(x, z) {
      for (const p of pieces) {
        p.near.visible = Math.hypot(p.x - x, p.z - z) < 48;
        p.far.visible = !p.near.visible;
      }
    }

    function buildLand() {
      const { gw, gh, grid, minX, minZ, land, away } = stage;
      const SIZE = 32;
      for (let r0 = 0; r0 < gh - 1; r0 += SIZE) {
        for (let c0 = 0; c0 < gw - 1; c0 += SIZE) {
          const r1 = Math.min(gh - 1, r0 + SIZE);
          const c1 = Math.min(gw - 1, c0 + SIZE);
          let near = Infinity;
          for (let r = r0; r <= r1; r += 4) for (let c = c0; c <= c1; c += 4) near = Math.min(near, away[r * gw + c]);
          if (near > 250) continue;
          const points = [];
          const uvs = [];
          const at = [];
          const under = [];
          const w = c1 - c0 + 1;
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const x = minX + c * grid;
              const z = minZ + r * grid;
              const i = away[r * gw + c] < 20 ? stage.nearest(x, z) : -1;
              let y = land[r * gw + c];
              let inside = false;
              if (i >= 0) {
                const d = -(x - stage.px[i]) * stage.tz[i] + (z - stage.pz[i]) * stage.tx[i];
                if (Math.abs(d) < stage.room[d > 0 ? 1 : 0][i] && !stage.locate(x, z).over) {
                  inside = true;
                  y = Math.min(y, stage.shapeAt(i, x, z)) - 0.5; // out of the way of the road's own mesh
                }
              }
              points.push(x, y, z);
              uvs.push(x / 7, z / 7);
              at.push(i, x, z);
              under.push(inside);
            }
          }
          const index = [];
          for (let r = 0; r < r1 - r0; r++) {
            for (let c = 0; c < c1 - c0; c++) {
              const a = r * w + c;
              if (under[a] && under[a + 1] && under[a + w] && under[a + w + 1]) continue;
              index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
            }
          }
          if (index.length) sheet(points, uvs, index, at);
        }
      }
    }

    // ---------------------------------------------------------------- trees, gates
    const crown = new THREE.MeshLambertMaterial({ color: '#5d7350', flatShading: true });
    const frosted = new THREE.MeshLambertMaterial({ color: '#8d9f98', flatShading: true });
    const bark = new THREE.MeshLambertMaterial({ color: '#6b5c4c' });
    const cone = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
    const post = new THREE.CylinderGeometry(1, 1.25, 1, 6).translate(0, 0.5, 0);
    function buildTrees() {
      woods = [];
      const groups = new Map();
      for (const t of stage.trees) {
        // Those at the back stand so thick that only the nearest are drawn.
        const wide = t.back ? 60 : 120;
        const key = `${!!t.back},${Math.floor(t.x / wide)},${Math.floor(t.z / wide)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(t);
      }
      const m = new THREE.Matrix4();
      for (const list of groups.values()) {
        const box = new THREE.Box3();
        for (const t of list) box.expandByPoint(new THREE.Vector3(t.x, t.y, t.z));
        const ball = box.getBoundingSphere(new THREE.Sphere());
        ball.radius += 14;
        const i = Math.max(0, stage.nearest(list[0].x, list[0].z));
        const cold = stage.styles[stage.owner[Math.round((list[0].z - stage.minZ) / stage.grid) * stage.gw + Math.round((list[0].x - stage.minX) / stage.grid)] || i].verge === 'drift';
        for (const [shape, mat, put] of [
          [cone, cold ? frosted : crown, (t) => m.makeScale(t.h * 0.24, t.h * 0.86, t.h * 0.24).setPosition(t.x, t.y + t.h * 0.16, t.z)],
          [post, bark, (t) => m.makeScale(t.r, t.h * 0.3, t.r).setPosition(t.x, t.y - 0.2, t.z)],
        ]) {
          const geo = new THREE.BufferGeometry();
          geo.setIndex(shape.index);
          for (const name of ['position', 'normal', 'uv']) geo.setAttribute(name, shape.attributes[name]);
          geo.boundingSphere = ball;
          const mesh = new THREE.InstancedMesh(geo, mat, list.length);
          list.forEach((t, j) => mesh.setMatrixAt(j, put(t)));
          world.add(mesh);
          woods.push({ mesh, x: ball.center.x, z: ball.center.z, reach: list[0].back ? 170 : FAR + 60 });
        }
      }
    }
    const plain = (color) => new THREE.MeshLambertMaterial({ color });
    const block = (w, h, d, mat, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      return mesh;
    };
    function gate(s, color) {
      const p = stage.at(s);
      const g = new THREE.Group();
      const w = p.half + 1.1;
      const [leg, beam] = skin ? [skin.post(3), skin.post(s > 20 ? 5 : 4)] : [plain('#e9e9e6'), plain(color)];
      g.add(block(0.4, 5.6, 0.4, leg, 0, 2.6, -w), block(0.4, 5.6, 0.4, leg, 0, 2.6, w), block(0.5, 0.9, w * 2 + 0.4, beam, 0, 5.2, 0));
      g.position.set(p.x, p.y, p.z);
      g.rotation.y = p.heading;
      world.add(g);
    }

    // Posts beside the road, orange on the outside of corners, and cones on the pad. An empty road shows no speed; these
    // do. They only fold over when the car runs into them.
    let posts = [];
    const postShape = new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0);
    const coneShape = new THREE.ConeGeometry(0.24, 0.75, 8).translate(0, 0.375, 0);
    function buildPosts() {
      posts = [];
      const kinds = [[], [], []]; // white, orange, cones
      const add = (kind, x, z) => kinds[kind].push({ x, z, y: stage.shapeAt(stage.nearest(x, z), x, z) });
      const { n, k, px, pz, tx, tz, half } = stage;
      for (let i = 6; i < n - 6; i += 8) {
        const bend = k[i];
        const tight = Math.abs(bend) > 1 / 110;
        if (!tight && i % 24 !== 6) continue;
        for (const side of [-1, 1]) {
          const outside = tight && bend * side > 0; // a left turn has its outside on the right
          if (tight && !outside) continue;
          const d = side * (half[i] + 0.9);
          add(outside ? 1 : 0, px[i] - tz[i] * d, pz[i] + tx[i] * d);
        }
      }
      for (const p of stage.pads) for (const d of [-26, 0, 26]) add(2, p.x + d, p.z);
      const m = new THREE.Matrix4();
      const mats = ['#f4f4f0', '#e8743b', '#e8743b'].map(plain);
      kinds.forEach((list, kind) => {
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(kind === 2 ? coneShape.clone() : postShape.clone(), skin ? skin.post(kind) : mats[kind], list.length);
        mesh.frustumCulled = false;
        list.forEach((t, j) => {
          mesh.setMatrixAt(j, m.makeTranslation(t.x, t.y - 0.05, t.z));
          posts.push({ ...t, mesh, j, up: true });
        });
        world.add(mesh);
      });
    }
    const flat = new THREE.Matrix4();
    const lay = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const spot = new THREE.Vector3();
    const over = new THREE.Vector3();
    function knock(car, x, y, z) {
      for (const p of posts) {
        const dx = p.x - x;
        const dz = p.z - z;
        const near = dx * dx + dz * dz;
        if (p.up && near < 5 && y - p.y < 1.3) {
          const a = dx * car.f[0] + dz * car.f[2];
          const b = dx * car.r[0] + dz * car.r[2];
          if (Math.abs(a) > 2.05 || Math.abs(b) > 0.95) continue;
          p.up = false;
          over.set(car.vz, 0, -car.vx).normalize();
          flat.compose(spot.set(p.x, p.y + 0.06, p.z), lay.setFromAxisAngle(over, 1.45), one);
        } else if (!p.up && near > 3600) {
          p.up = true;
          flat.makeTranslation(p.x, p.y - 0.05, p.z);
        } else continue;
        p.mesh.setMatrixAt(p.j, flat);
        p.mesh.instanceMatrix.needsUpdate = true;
      }
    }

    function show(next) {
      stage = next;
      for (const child of [...world.children]) {
        world.remove(child);
        child.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.isInstancedMesh) o.dispose();
        });
      }
      sheets = [];
      pieces = [];
      buildRoad();
      buildRough();
      buildLand();
      woods = [];
      if (!skin) buildTrees();
      buildPosts();
      gate(stage.closed ? 0 : 20, '#e8743b');
      if (!stage.closed) gate(stage.length - 12, '#3f7fb0');
      if (skin) {
        const solid = [];
        world.traverse((o) => (o.isInstancedMesh || o.parent.parent === world) && o.isMesh && solid.push(o));
        skin.show(stage, solid);
      }
      paint();
      dust.clear();
      me.cut = true;
    }
    function paint() {
      marks.clear();
      if (skin) return skin.paint(sheets);
      for (const { points, colours, mesh, shade } of sheets) {
        const a = colours.array;
        for (let i = 0, o = 0; i < points.length; i += 3, o += 3) {
          colourAt(points[i], points[i + 1], points[i + 2], a, o);
          if (shade) for (let q = 0; q < 3; q++) a[o + q] *= shade[i / 3];
        }
        colours.needsUpdate = true;
        mesh.updateMatrix();
      }
      return undefined;
    }
    /** Put the real picture over this one, or take it off again (null). */
    function wear(next) {
      if (next === skin) return;
      if (skin) skin.wear(false);
      skin = next;
      if (skin) skin.wear(true);
      for (const o of blocks) o.visible = !skin;
      shadow.visible = marks.mesh.visible = dust.mesh.visible = !skin;
      air();
      if (stage) show(stage);
      resize();
    }

    // ---------------------------------------------------------------- the car: a few boxes
    const shell = new THREE.Group();
    const wheels = [];
    const lamps = [];
    const blocks = []; // what is only seen in the plain picture
    {
      const body = plain('#f2f1ec');
      const accent = plain('#e8743b');
      const dark = plain('#2b3036');
      const glass = plain('#3d4a56');
      const y = -Rally.SPEC.cg; // the group sits at the centre of mass; y = 0 below is the ground
      const add = (...o) => {
        shell.add(...o);
        blocks.push(...o);
      };
      add(block(3.9, 0.44, 1.76, body, 0, y + 0.56, 0)); // lower body
      add(block(1.15, 0.2, 1.64, body, 1.3, y + 0.86, 0)); // bonnet
      add(block(0.42, 0.24, 1.8, accent, 1.86, y + 0.42, 0)); // nose
      add(block(0.3, 0.3, 1.78, dark, -1.9, y + 0.46, 0)); // tail
      add(block(3.2, 0.12, 1.8, dark, 0, y + 0.36, 0)); // sills
      const cabin = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.3, 0.56, 4, 1).rotateY(Math.PI / 4), glass);
      cabin.scale.set(1.18, 1, 0.92);
      cabin.position.set(-0.38, y + 1.05, 0);
      add(cabin);
      add(block(1.45, 0.07, 1.2, accent, -0.4, y + 1.36, 0)); // roof
      add(block(0.34, 0.05, 1.5, dark, -1.86, y + 1.36, 0), block(0.3, 0.45, 0.05, dark, -1.78, y + 1.14, 0.62), block(0.3, 0.45, 0.05, dark, -1.78, y + 1.14, -0.62));
      add(block(0.34, 0.1, 0.34, dark, -0.1, y + 1.44, 0)); // roof vent
      for (const z of [-0.62, 0.62]) add(block(0.06, 0.14, 0.34, plain('#fff6d8'), 2.05, y + 0.62, z));
      for (const z of [-0.66, 0.66]) {
        const lamp = block(0.05, 0.16, 0.3, new THREE.MeshBasicMaterial({ color: '#5a1512' }), -2.0, y + 0.74, z);
        lamps.push(lamp);
        add(lamp);
      }
      const tyre = plain('#23262a');
      const rim = plain('#d9d6cc');
      for (let i = 0; i < 4; i++) {
        const hub = new THREE.Group();
        const spin = new THREE.Group();
        const t = new THREE.Mesh(new THREE.CylinderGeometry(Rally.SPEC.wheel, Rally.SPEC.wheel, 0.21, 18).rotateX(Math.PI / 2), tyre);
        spin.add(t, block(0.4, 0.09, 0.225, rim), block(0.09, 0.4, 0.225, rim));
        blocks.push(...spin.children);
        hub.add(spin);
        wheels.push({ hub, spin });
        shell.add(hub);
      }
      scene.add(shell);
    }

    // Shadow: a dark patch laid on the ground under the car. It shows how high a jump is.
    const shadow = new THREE.Mesh();
    const shade = (() => {
      const NX = 7, NZ = 5;
      const geo = new THREE.PlaneGeometry(1, 1, NX - 1, NZ - 1);
      const tex = grain(64, (g, n) => {
        g.clearRect(0, 0, n, n);
        const a = g.createImageData(n, n);
        for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
            const dx = Math.max(0, Math.abs(x - n / 2 + 0.5) - n * 0.26) / (n * 0.24);
            const dy = Math.max(0, Math.abs(y - n / 2 + 0.5) - n * 0.2) / (n * 0.3);
            a.data[(y * n + x) * 4 + 3] = 255 * clamp(1 - Math.hypot(dx, dy)) ** 1.3;
          }
        }
        g.putImageData(a, 0, 0);
      });
      const mesh = Object.assign(shadow, { geometry: geo, material: new THREE.MeshBasicMaterial({ color: '#000000', map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }) });
      mesh.frustumCulled = false;
      scene.add(mesh);
      return (car, x, y, z) => {
        const p = geo.attributes.position;
        const c = Math.cos(car.heading), s = -Math.sin(car.heading);
        const low = stage.shapeAt(stage.nearest(x, z), x, z);
        const high = clamp((y - Rally.SPEC.cg - low) / 3);
        for (let j = 0; j < NZ; j++) {
          for (let i = 0; i < NX; i++) {
            const a = (i / (NX - 1) - 0.5) * (4.9 + high);
            const b = (j / (NZ - 1) - 0.5) * (2.7 + high);
            const wx = x + c * a - s * b;
            const wz = z + s * a + c * b;
            const own = stage.nearest(wx, wz);
            p.setXYZ(j * NX + i, wx, stage.shapeAt(own, wx, wz) + (stage.within[own] >= 0 ? Math.max(0, stage.fineAt(own, wx, wz)) : 0) + 0.03, wz);
          }
        }
        p.needsUpdate = true;
        mesh.material.opacity = 0.55 * (1 - 0.6 * high);
      };
    })();

    // ---------------------------------------------------------------- tyre marks
    const marks = (() => {
      const MAX = 700; // for each wheel
      const pos = new Float32Array(MAX * 4 * 4 * 3);
      const col = new Float32Array(MAX * 4 * 4 * 4);
      const index = new Uint32Array(MAX * 4 * 6);
      for (let q = 0; q < MAX * 4; q++) index.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      geo.setIndex(new THREE.BufferAttribute(index, 1));
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
      mesh.frustumCulled = false;
      scene.add(mesh);
      const last = [null, null, null, null];
      const next = [0, 0, 0, 0];
      // how dark a rolling and a sliding wheel mark each surface, and with what colour
      const INK = { tarmac: [0, 0.6, 0.02], wet: [0.05, 0.25, 0.02], hardpack: [0.1, 0.4, 0.13], gravel: [0.28, 0.6, 0.16], mud: [0.5, 0.75, 0.05], snow: [0.3, 0.6, 0.42], ice: [0.06, 0.3, 0.75], grass: [0.14, 0.5, 0.09], drift: [0.5, 0.75, 0.5], slick: [0.2, 0.5, 0.09], sodden: [0.35, 0.65, 0.1], soaked: [0.25, 0.6, 0.06] };
      return {
        mesh,
        clear() {
          pos.fill(0);
          col.fill(0);
          last.fill(null);
          geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
        },
        frame(car) {
          let changed = false;
          for (const w of car.wheels) {
            const l = last[w.i];
            if (!w.down) {
              last[w.i] = null;
              continue;
            }
            const s = w.g.surface;
            const [roll, slip, shadeOf] = INK[(s.t > 0.5 ? s.b : s.a).id];
            const a = clamp(Math.max(roll, slip * clamp((w.rub - 0.8) / 4)) * clamp(w.load / 2600, 0.2, 1.2));
            if (!l) {
              last[w.i] = { x: w.px, z: w.pz, y: w.py, a: 0, ax: 0, az: 0 };
              continue;
            }
            const dx = w.px - l.x;
            const dz = w.pz - l.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.3) continue;
            const nx = (-dz / d) * 0.1;
            const nz = (dx / d) * 0.1;
            if (d < 4 && (a > 0.02 || l.a > 0.02)) {
              const q = w.i * MAX + (next[w.i]++ % MAX);
              const y = w.py + 0.025;
              pos.set([l.x + (l.ax || nx), l.y, l.z + (l.az || nz), l.x - (l.ax || nx), l.y, l.z - (l.az || nz), w.px + nx, y, w.pz + nz, w.px - nx, y, w.pz - nz], q * 12);
              for (let v = 0; v < 4; v++) col.set([shadeOf, shadeOf, shadeOf * 0.95, v < 2 ? l.a : a], q * 16 + v * 4);
              changed = true;
            }
            last[w.i] = { x: w.px, y: w.py + 0.025, z: w.pz, a, ax: nx, az: nz };
          }
          if (changed) geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
        },
      };
    })();

    // ---------------------------------------------------------------- dust, snow, mud and spray
    const dust = (() => {
      const MAX = 900;
      const at = new Float32Array(MAX * 3);
      const look = new Float32Array(MAX * 4); // colour, strength
      const size = new Float32Array(MAX);
      const v = new Float32Array(MAX * 3);
      const life = new Float32Array(MAX);
      const kind = new Float32Array(MAX * 3); // life at birth, growth, fall
      const born = new Float32Array(MAX); // size at birth
      const strong = new Float32Array(MAX);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('look', new THREE.BufferAttribute(look, 4).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tall: { value: 800 } },
        vertexShader: 'attribute vec4 look; attribute float size; varying vec4 c; uniform float tall; void main(){ c = look; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = min(420.0, size * tall / max(0.5, -p.z)); c.a *= smoothstep(0.6, 2.5, -p.z); }',
        fragmentShader: 'varying vec4 c; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = c.a * (1.0 - smoothstep(0.25, 1.0, d)); if (a < 0.004) discard; gl_FragColor = vec4(c.rgb, a); }',
      });
      const cloud = new THREE.Points(geo, mat);
      cloud.frustumCulled = false;
      scene.add(cloud);
      let next = 0;
      const owed = [0, 0, 0, 0];
      function emit(x, y, z, vx, vy, vz, c, strength, s, grow, fall, t) {
        const i = next++ % MAX;
        at.set([x, y, z], i * 3);
        v.set([vx, vy, vz], i * 3);
        look.set([c.r, c.g, c.b, strength], i * 4);
        strong[i] = strength;
        born[i] = size[i] = s;
        kind.set([t, grow, fall], i * 3);
        life[i] = t;
      }
      const mist = new THREE.Color('#aebcc8');
      const white = new THREE.Color('#ffffff');
      const pale = new THREE.Color();
      return {
        mesh: cloud,
        size: (tall) => (mat.uniforms.tall.value = tall),
        clear() {
          life.fill(0);
          size.fill(0);
          geo.attributes.size.needsUpdate = true;
        },
        frame(dt, car) {
          for (const w of car.wheels) {
            const s = w.g.surface;
            const main = s.t > 0.5 ? s.b : s.a;
            if (!w.down || !main.spray) continue;
            const pace = car.speed;
            const work = main.spray === 'water' ? clamp((pace - 6) / 20) : clamp((pace - 5) / 26) * 0.55 + clamp((w.rub - 1.5) / 9);
            owed[w.i] += dt * work * 46 * clamp(w.load / 3000, 0.2, 1.3);
            while (owed[w.i] >= 1) {
              owed[w.i]--;
              const j = () => Math.random() - 0.5;
              // The tread throws it back; the car drags some of it along.
              const back = clamp(w.spin * 0.32 - w.vx, -4, 14);
              const { f, r } = car;
              const vx = car.vx * 0.22 - f[0] * back * 0.35 + r[0] * j() * 1.6;
              const vz = car.vz * 0.22 - f[2] * back * 0.35 + r[2] * j() * 1.6;
              const x = w.px - f[0] * 0.2 + j() * 0.2;
              const z = w.pz - f[2] * 0.2 + j() * 0.2;
              const c = tones[main.id].c;
              if (main.spray === 'water') emit(x, w.py + 0.1, z, vx, 1 + Math.random() * 1.6, vz, mist, 0.13, 0.35, 1.6, 3, 0.6);
              else if (main.spray === 'mud') emit(x, w.py + 0.08, z, vx * 1.6 + j() * 2, 1.4 + Math.random() * 2.6, vz * 1.6 + j() * 2, c, 0.85, 0.09 + Math.random() * 0.09, 0, 9.8, 0.8);
              else {
                const snow = main.spray === 'snow';
                pale.copy(c).lerp(white, snow ? 0.6 : 0.42);
                emit(x, w.py + 0.15, z, vx, 0.6 + Math.random() * 1.2, vz, pale, (snow ? 0.5 : 0.42) * (0.45 + work * 0.55), 0.6 + Math.random() * 0.5, snow ? 1.7 : 2.9, snow ? 0.7 : -0.12, (snow ? 1 : 1.7) + Math.random() * 0.8);
                if (Math.random() < work * 0.5) emit(x, w.py + 0.06, z, vx * 2 + j() * 3, 1.2 + Math.random() * 2.4, vz * 2 + j() * 3, c, 0.9, 0.05 + Math.random() * 0.05, 0, 9.8, 0.7); // stones and clods
              }
            }
          }
          for (let i = 0; i < MAX; i++) {
            if (life[i] <= 0) {
              if (size[i]) size[i] = 0;
              continue;
            }
            life[i] -= dt;
            const [t, grow, fall] = [kind[i * 3], kind[i * 3 + 1], kind[i * 3 + 2]];
            const age = 1 - Math.max(0, life[i]) / t;
            const slow = fall > 5 ? 1 : Math.exp(-dt * 1.7);
            v[i * 3] *= slow;
            v[i * 3 + 1] = v[i * 3 + 1] * slow - fall * dt;
            v[i * 3 + 2] *= slow;
            at[i * 3] += v[i * 3] * dt;
            at[i * 3 + 1] += v[i * 3 + 1] * dt;
            at[i * 3 + 2] += v[i * 3 + 2] * dt;
            size[i] = born[i] + grow * Math.sqrt(age);
            look[i * 4 + 3] = strong[i] * (1 - age) * Math.min(1, age * 12 + 0.3);
          }
          for (const name of ['position', 'look', 'size']) geo.attributes[name].needsUpdate = true;
        },
      };
    })();

    // ---------------------------------------------------------------- cameras
    const me = {
      camera: 'chase', scene, eye, renderer, show, paint, frame, resize, detail, calm: false, cut: true, shake: 0, scale: 1, shell, wear, spins: wheels.map((w) => w.spin),
      get weather() {
        return weather;
      },
      set weather(id) {
        weather = AIR[id] ? id : 'clear';
        air();
        if (stage && !skin) paint(); // wet ground has other colours; the skin does that with light
      },
      get skin() {
        return skin;
      },
      get stage() {
        return stage;
      },
    };
    const cam = { yaw: 0, y: 0, pitch: 0, back: 0, q: new THREE.Quaternion(), fov: 62 };
    const pose = new THREE.Quaternion();
    const turn = new THREE.Quaternion();
    const UP = new THREE.Vector3(0, 1, 0);
    const look = new THREE.Vector3();
    function film(dt, car, x, y, z) {
      const pace = car.speed;
      // The camera looks mostly where the car is going, not where it points: a slide has to be seen as one.
      const heading = car.heading;
      const moving = clamp((car.forward - 3) / 6);
      const yaw = heading - car.slide * (me.camera === 'bonnet' ? 0.2 : 0.62) * moving;
      const f = car.f;
      if (me.cut) {
        cam.yaw = yaw;
        cam.y = y;
        cam.pitch = 0;
        cam.back = 0;
        cam.q.copy(pose);
      }
      cam.yaw += wrapAngle(yaw - cam.yaw) * ease(car.forward < -1 ? 2 : 6.5, dt);
      cam.y += (y - cam.y) * ease(11, dt);
      cam.pitch += (clamp(Math.asin(clamp(f[1], -1, 1)), -0.35, 0.35) - cam.pitch) * ease(3, dt);
      cam.back += (clamp(car.gLong, -1.2, 1.2) - cam.back) * ease(4, dt);
      const rattle = me.calm ? 0 : me.shake;
      me.shake *= Math.exp(-dt * 7);
      const jx = (Math.random() - 0.5) * rattle * 0.12;
      const jy = (Math.random() - 0.5) * rattle * 0.12;
      let fov;
      if (me.camera === 'bonnet') {
        cam.q.slerp(pose, ease(30, dt));
        look.set(0.42, 0.84, 0).applyQuaternion(cam.q);
        eye.position.set(x + look.x, y + look.y + jy, z + look.z);
        turn.setFromAxisAngle(UP, -Math.PI / 2 - car.slide * 0.18 * moving);
        eye.quaternion.copy(cam.q).multiply(turn);
        fov = 66 + pace * 0.18;
      } else {
        const far = me.camera === 'far';
        const dist = (far ? 8.6 : 6) + cam.back * 0.45;
        const c = Math.cos(cam.yaw), s = -Math.sin(cam.yaw);
        const ex = x - c * dist;
        const ez = z - s * dist;
        const low = stage.shapeAt(stage.nearest(ex, ez), ex, ez) + 0.7;
        const ey = Math.max(low, cam.y + (far ? 2.8 : 1.7) - Math.sin(cam.pitch) * dist * 0.75);
        eye.position.set(ex + jx, ey + jy, ez);
        look.set(x + c * 3.5, cam.y + (far ? 0.4 : 0.55) + Math.sin(cam.pitch) * 2.5, z + s * 3.5);
        eye.lookAt(look);
        fov = (far ? 54 : 58) + pace * 0.3;
      }
      cam.fov += (fov - cam.fov) * ease(5, dt);
      if (Math.abs(eye.fov - cam.fov) > 0.02) {
        eye.fov = cam.fov;
        eye.updateProjectionMatrix();
      }
    }

    function resize() {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, skin ? skin.ratio : 1.75) * me.scale);
      renderer.setSize(w, h, false);
      eye.aspect = w / h;
      eye.updateProjectionMatrix();
      dust.size((renderer.domElement.height * 0.5) / Math.tan((60 * Math.PI) / 360));
    }

    function frame(dt, car, ahead = 0) {
      const x = car.x + car.vx * ahead;
      const y = car.y + car.vy * ahead;
      const z = car.z + car.vz * ahead;
      pose.set(car.qx, car.qy, car.qz, car.qw);
      shell.position.set(x, y, z);
      shell.quaternion.copy(pose);
      shell.visible = true;
      for (let i = 0; i < 4; i++) {
        const w = car.wheels[i];
        const { hub, spin } = wheels[i];
        hub.position.set(w.bx, car.hang[w.axle] + w.s, w.bz);
        hub.rotation.y = w.steer;
        spin.rotation.z = -w.angle;
      }
      for (const lamp of lamps) lamp.material.color.set(car.brake > 0.1 ? '#ff3b2f' : '#5a1512');
      if (dt > 0) knock(car, x, y, z);
      const { cut } = me;
      film(dt, car, x, y, z);
      me.cut = false;
      detail(eye.position.x, eye.position.z);
      if (skin) {
        if (dt > 0) skin.move(dt, car);
        skin.render(dt, car, x, y, z, cut);
        return;
      }
      shade(car, x, y, z);
      if (dt > 0) {
        marks.frame(car);
        dust.frame(dt, car);
      }
      for (const w of woods) w.mesh.visible = Math.hypot(w.x - eye.position.x, w.z - eye.position.z) < Math.min(w.reach, scene.fog.far + 60);
      renderer.render(scene, eye);
    }

    air();
    me.close = () => {
      if (skin) skin.wear(false);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      speckle.dispose();
      renderer.dispose();
    };
    return me;
  }

  Object.assign(Rally, { makeView, COLOURS });
})();
