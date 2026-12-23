// Blackseam effects: sparks, smoke, embers and dust; blast balls; the marks shots leave on walls; brass and splinters that
// bounce; moonbeams, lamp cones and the shimmer over the slag. All of it is for show: the rules never read any of it.
// Positions here are drawing space: x right, y up, z down the map (map x, height, map y).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const rnd = Math.random;
  const mid = (a, b) => a + (b - a) * rnd();

  BS.makeEffects = function makeEffects(THREE, G) {
    const group = new THREE.Group();
    let sim = null;
    let W = null;
    const L4 = [0, 0, 0, 0];
    /** Light at a drawing-space point as [r, g, b], the slag's share included. */
    function lit(x, y, z) {
      W.lightAt(x, z, y, 0, 0, 0, L4);
      const s = L4[3] * G.slagPulse.value;
      return [L4[0] + s, L4[1] + s * 0.36, L4[2] + s * 0.07];
    }

    // ================================================================ particles: one cloud that glows, one that is lit
    // (no bigger than the picture, however close to your eye one drifts: huge ones are slow to draw)
    const POINT_VS = 'in vec4 col; in float size; uniform float px; out vec4 c; void main(){ c = col; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(size * px / max(0.05, -m.z), 1.0, px * 1.2); gl_Position = projectionMatrix * m; }';
    function cloud(n, glow) {
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 4);
      const size = new Float32Array(n);
      const list = Array.from({ length: n }, () => ({ life: 0 }));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('col', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { px: G.px },
        vertexShader: POINT_VS,
        fragmentShader: glow
          ? 'precision highp float; in vec4 c; out vec4 o; void main(){ o = vec4(c.rgb, 1.0); }'
          : 'precision highp float; in vec4 c; out vec4 o; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; o = vec4(c.rgb, c.a > 0.95 ? 1.0 : c.a * pow(1.0 - r, 0.7)); }',
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = glow ? 6 : 5;
      group.add(points);
      let next = 0;
      return {
        list,
        /** grav: pull, drag: how fast it slows, grow: size gained a second, bounce: 0 passes through floors. */
        add(o) {
          const p = list[next];
          next = (next + 1) % n;
          Object.assign(p, { vx: 0, vy: 0, vz: 0, a: 1, s: 0.02, grav: 0, drag: 0, grow: 0, bounce: 0, wave: 0, soft: false, ...o });
          p.max = p.life;
          return p;
        },
        clear() {
          for (const p of list) p.life = 0;
        },
        step(dt) {
          let used = 0;
          for (const p of list) {
            if (p.life <= 0) continue;
            p.life -= dt;
            if (p.life <= 0) continue;
            const slow = p.drag ? Math.exp(-p.drag * dt) : 1;
            p.vx *= slow;
            p.vz *= slow;
            p.vy = p.vy * slow - p.grav * dt;
            if (p.wave) p.vx += Math.sin(p.life * 5 + p.wave) * dt * 0.5;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.s += p.grow * dt;
            if (p.bounce) {
              const f = sim.floorAt(p.x, p.z, p.y + 0.12);
              if (p.y < f + 0.01 && p.vy < 0) {
                p.y = f + 0.012;
                p.vy *= -p.bounce;
                p.vx *= 0.6;
                p.vz *= 0.6;
              }
            }
            const f = p.life / p.max;
            const fade = p.soft ? Math.sin(f * Math.PI) : f;
            const k = used++;
            pos[k * 3] = p.x;
            pos[k * 3 + 1] = p.y;
            pos[k * 3 + 2] = p.z;
            col[k * 4] = glow ? p.r * fade : p.r;
            col[k * 4 + 1] = glow ? p.g * fade : p.g;
            col[k * 4 + 2] = glow ? p.b * fade : p.b;
            col[k * 4 + 3] = p.a === 1 ? 1 : p.a * fade;
            size[k] = p.s;
          }
          geo.setDrawRange(0, used);
          for (const a of ['position', 'col', 'size']) geo.attributes[a].needsUpdate = true;
        },
      };
    }
    const glow = cloud(1100, true);
    const matter = cloud(500, false);

    /** A spray of glowing sparks along (nx, ny, nz); spread 1 is all directions. */
    function sparks(x, y, z, n, o = {}) {
      const { speed = 3, col = [4, 1.5, 0.3], nx = 0, ny = 0, nz = 0, up = 1, size = 0.018, life = 0.7, grav = 9 } = o;
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.283;
        const u = rnd() * 2 - 1;
        const q = Math.sqrt(1 - u * u);
        const v = speed * mid(0.25, 1);
        glow.add({ x, y, z, vx: (Math.cos(a) * q + nx * 1.1) * v, vy: (u + ny * 1.1 + up * 0.4) * v, vz: (Math.sin(a) * q + nz * 1.1) * v, r: col[0], g: col[1], b: col[2], s: size * mid(0.6, 1.4), life: life * mid(0.4, 1.4), grav, bounce: 0.35 });
      }
    }
    function smoke(x, y, z, n, o = {}) {
      const { size = 0.12, grow = 0.3, life = 1.1, speed = 0.5, shade = 0.3, up = 0.5, a = 0.4 } = o;
      const l = lit(x, y, z);
      for (let i = 0; i < n; i++) {
        const k = shade * mid(0.7, 1.3);
        matter.add({ x: x + mid(-0.05, 0.05), y, z: z + mid(-0.05, 0.05), vx: mid(-1, 1) * speed, vy: up * mid(0.4, 1.2), vz: mid(-1, 1) * speed, r: (l[0] + 0.06) * k, g: (l[1] + 0.06) * k, b: (l[2] + 0.07) * k, a, s: size * mid(0.7, 1.3), grow, life: life * mid(0.6, 1.3), drag: 2.4, soft: true });
      }
    }
    const BLOOD = { hollowed: [0.5, 0.02, 0.03], foreman: [0.5, 0.02, 0.03], rockjaw: [0.55, 0.1, 0.02], gloamer: [0.32, 0.08, 0.6], slagger: null, motherlode: null };
    /** What comes out of a monster: blood from the ones that still have some, sparks and slag from the rest. */
    function gore(type, x, y, z, n, o = {}) {
      const c = BLOOD[type];
      if (!c) {
        sparks(x, y, z, n, { speed: o.speed || 2.6, col: [3.6, 1.1, 0.16], life: 0.8 });
        return;
      }
      const l = lit(x, y, z);
      const { speed = 2, dx = 0, dy = 0, dz = 0 } = o;
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.283;
        const v = speed * mid(0.2, 1);
        matter.add({ x, y, z, vx: Math.cos(a) * v + dx, vy: mid(0.2, 1.3) * v + dy, vz: Math.sin(a) * v + dz, r: c[0] * (l[0] + 0.25), g: c[1] * (l[1] + 0.25), b: c[2] * (l[2] + 0.25), a: 1, s: mid(0.018, 0.05), life: mid(0.4, 1), grav: 9, bounce: 0.02 });
      }
    }

    // ================================================================ additive shapes: beams, cones, haze, blast balls
    const NOISE = 'float hsh(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); } float ns(vec2 q){ vec2 i = floor(q), f = fract(q); f = f*f*(3.0-2.0*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }';
    const airMat = (fs, uniforms = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { time: G.time, pulse: G.slagPulse, ...uniforms },
      vertexShader: 'in vec3 tone; out vec2 v; out vec3 p; out vec3 vn; out vec3 tn; void main(){ v = uv; tn = tone; vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; vn = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `precision highp float; uniform float time, pulse; in vec2 v; in vec3 p; in vec3 vn; in vec3 tn; out vec4 o; ${NOISE} ${fs}`,
    });
    const beamMat = airMat('void main(){ float view = abs(dot(normalize(cameraPosition - p), vn)); float a = pow(view, 1.6) * smoothstep(0.0, 0.35, v.y) * smoothstep(1.0, 0.7, v.y) * (0.55 + 0.45 * ns(vec2(v.x * 14.0, p.y * 0.6 - time * 0.12))); o = vec4(tn * a * smoothstep(0.3, 2.0, length(cameraPosition - p)), 1.0); }');
    const coneMat = airMat('void main(){ float view = abs(dot(normalize(cameraPosition - p), vn)); o = vec4(tn * pow(view, 2.0) * pow(v.y, 2.2) * smoothstep(0.2, 1.2, length(cameraPosition - p)), 1.0); }');
    const hazeMat = airMat('void main(){ float n = ns(vec2(p.x + p.z, p.y * 1.4 - time * 0.55) * 1.7) * 0.7 + ns(vec2(p.x - p.z, p.y * 2.0 - time * 0.9) * 3.1) * 0.3; float ends = smoothstep(0.0, 0.16, v.x) * smoothstep(1.0, 0.84, v.x) * smoothstep(0.1, 0.6, abs(dot(normalize(cameraPosition - p), vn))); o = vec4(tn * pow(1.0 - v.y, 2.4) * n * ends * 1.3 * pulse * smoothstep(0.2, 1.6, length(cameraPosition - p)), 1.0); }');
    /** Join many small shapes into one, each with its own colour. list: [geometry, matrix, [r, g, b]]. */
    function joined(list, mat) {
      if (!list.length) return null;
      const pos = [];
      const nor = [];
      const uv = [];
      const tone = [];
      const idx = [];
      for (const [geo, m, col] of list) {
        const g = geo.clone().applyMatrix4(m);
        const base = pos.length / 3;
        pos.push(...g.attributes.position.array);
        nor.push(...g.attributes.normal.array);
        uv.push(...g.attributes.uv.array);
        for (let i = 0; i < g.attributes.position.count; i++) tone.push(...col);
        for (const i of g.index.array) idx.push(base + i);
        g.dispose();
        geo.dispose();
      }
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      b.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      b.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      b.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 3));
      b.setIndex(idx);
      const mesh = new THREE.Mesh(b, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      return mesh;
    }
    const put = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);

    const boomGeo = new THREE.IcosahedronGeometry(1, 2);
    boomGeo.setAttribute('tone', new THREE.Float32BufferAttribute(new Float32Array(boomGeo.attributes.position.count * 3).fill(1), 3));
    const booms = Array.from({ length: 6 }, () => {
      const fade = { value: 0 };
      const cool = { value: 0 };
      const mat = airMat('uniform float fade, cool; void main(){ float k = ns(p.xz * 5.0 + p.y * 3.0 + time * 4.0); float rim = abs(dot(normalize(cameraPosition - p), vn)); vec3 a = mix(vec3(2.2, 0.55, 0.08), vec3(0.5, 0.05, 0.02), cool), b = mix(vec3(3.4, 2.3, 1.0), vec3(1.6, 0.4, 0.05), cool); o = vec4(mix(a, b, rim * k) * fade * k * (0.25 + rim), 1.0); }', { fade, cool });
      const mesh = new THREE.Mesh(boomGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 7;
      group.add(mesh);
      return { mesh, fade, cool, t: 9, r: 1 };
    });
    const flashes = []; // lights that fade: { x, y, z, col, r, t, max }
    const flash = (x, y, z, col, r, max) => flashes.push({ x, y, z, col, r, t: 0, max });
    let shake = 0;
    function boom(x, y, z, r, eye) {
      const b = booms.reduce((a, q) => (q.t > a.t ? q : a));
      Object.assign(b, { t: 0, r });
      b.mesh.position.set(x, y, z);
      flash(x, y, z, [5, 2.4, 0.8], 3 + r * 1.6, 0.45);
      sparks(x, y, z, Math.round(55 * r), { speed: 4.6, life: 0.9, size: 0.024 });
      smoke(x, y + 0.1, z, 14, { size: 0.3, grow: 0.7, life: 1.7, speed: 1.6, a: 0.42, shade: 0.35 });
      for (let k = 0; k < 10; k++) chunk(x, y, z, { size: mid(0.03, 0.07), speed: 4, col: [0.3, 0.27, 0.25] });
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      shake = Math.min(1, shake + Math.max(0, 1 - d / 7) * 0.8);
    }

    // ================================================================ marks: bullet holes, gashes, scorch, blood
    const MARKS = 700;
    const mPos = new Float32Array(MARKS * 12);
    const mUv = new Float32Array(MARKS * 12); // u, v, kind
    const mCol = new Float32Array(MARKS * 12);
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    mGeo.setAttribute('at', new THREE.BufferAttribute(mUv, 3));
    mGeo.setAttribute('col', new THREE.BufferAttribute(mCol, 3));
    mGeo.setIndex(Array.from({ length: MARKS }, (_, k) => [k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3]).flat());
    const mMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: {},
      vertexShader: 'in vec3 at; in vec3 col; out vec3 q; out vec3 c; void main(){ q = at; c = col; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // drawn on a coarse grid, so a mark has the same chunky texels as the wall it is on
      fragmentShader: `precision highp float; in vec3 q; in vec3 c; out vec4 o; ${NOISE}
        void main(){
          int kind = int(q.z + 0.5) & 3; float seed = floor(q.z / 4.0);
          float grid = kind == 0 ? 7.0 : kind == 1 ? 13.0 : kind == 2 ? 48.0 : 30.0;
          vec2 p = (floor(q.xy * grid) + 0.5) / grid - 0.5; float r = length(p) * 2.0;
          float n = ns(p * 9.0 + seed * 3.7) * 0.6 + hsh(floor(q.xy * grid) + seed) * 0.4;
          float a;
          if (kind == 0) a = r < 0.45 ? 0.95 : r < 0.9 ? 0.45 * n : 0.0;
          else if (kind == 1) a = abs(p.y + p.x * 0.5) < 0.11 * (1.0 - r) + 0.03 && r < 1.0 ? 0.85 : 0.0;
          else if (kind == 2) a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.7) * 0.86;
          else a = step(r + (n - 0.5) * 0.9, 0.62) * 0.86;
          if (a < 0.04) discard;
          o = vec4(c, a);
        }`,
    });
    const marksMesh = new THREE.Mesh(mGeo, mMat);
    marksMesh.frustumCulled = false;
    marksMesh.renderOrder = 2;
    group.add(marksMesh);
    let mNext = 0;
    let mUsed = 0;
    const KIND = { hole: 0, gash: 1, scorch: 2, blood: 3 };
    /**
     * Leave a mark on the surface at (x, y, z) facing (nx, ny, nz). A big one is laid as a grid of small tiles, and tiles with
     * nothing behind them are left out, so scorch never hangs in the air past an edge.
     */
    function mark(x, y, z, nx, ny, nz, size, what, col = [0.012, 0.01, 0.009]) {
      const cell = Math.floor(z) * sim.L.w + Math.floor(x);
      if (sim.L.lifts.some((f) => f.cells.includes(cell)) || sim.L.solid[cell] === 2) return; // it would not move with them
      const flat = Math.abs(ny) > 0.5;
      const ux = flat ? 1 : -nz;
      const uz = flat ? 0 : nx;
      const [vx, vy, vz] = flat ? [0, 0, 1] : [0, 1, 0];
      const n = size > 0.3 ? 5 : size > 0.15 ? 2 : 1;
      const seed = Math.floor(rnd() * 60);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const cx = ((i + 0.5) / n - 0.5) * size;
          const cy = ((j + 0.5) / n - 0.5) * size;
          const px = x + ux * cx + vx * cy;
          const py = y + vy * cy;
          const pz = z + uz * cx + vz * cy;
          if (!sim.rockAt(px - nx * 0.04, pz - nz * 0.04, py - ny * 0.04) || sim.rockAt(px + nx * 0.04, pz + nz * 0.04, py + ny * 0.04)) continue;
          const k = mNext;
          mNext = (mNext + 1) % MARKS;
          mUsed = Math.max(mUsed, k + 1);
          [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([a, b], c) => {
            const u = (i + a) / n;
            const v = (j + b) / n;
            const o = (k * 4 + c) * 3;
            mPos[o] = x + ux * (u - 0.5) * size + vx * (v - 0.5) * size + nx * 0.004;
            mPos[o + 1] = y + vy * (v - 0.5) * size + ny * 0.004;
            mPos[o + 2] = z + uz * (u - 0.5) * size + vz * (v - 0.5) * size + nz * 0.004;
            mUv[o] = u;
            mUv[o + 1] = v;
            mUv[o + 2] = KIND[what] + seed * 4;
            mCol[o] = col[0];
            mCol[o + 1] = col[1];
            mCol[o + 2] = col[2];
          });
        }
      }
      mGeo.setDrawRange(0, mUsed * 6);
      for (const a of ['position', 'at', 'col']) mGeo.attributes[a].needsUpdate = true;
    }
    /** A splash of blood on the floor (or slag scorch, for the ones that bleed slag). */
    function stain(type, x, y, z, size) {
      const c = BLOOD[type];
      const f = sim.floorAt(x, z, y + 0.1);
      if (y - f > 1.2) return;
      const l = lit(x, f + 0.1, z);
      mark(x, f, z, 0, 1, 0, size, c ? 'blood' : 'scorch', c ? c.map((v, k) => v * 0.26 * (l[k] + 0.08)) : undefined);
    }

    // ================================================================ solid bits: brass, splinters, stone
    const BITS = 140;
    const bitMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: {},
      vertexShader: 'out vec3 c; void main(){ vec4 w = instanceMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(instanceMatrix) * normal); c = instanceColor * (0.6 + 0.4 * n.y); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'precision highp float; in vec3 c; out vec4 o; void main(){ o = vec4(c, 1.0); }',
    });
    const bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bitMat, BITS);
    bits.frustumCulled = false;
    bits.setColorAt(0, new THREE.Color(0, 0, 0));
    group.add(bits);
    const bitList = Array.from({ length: BITS }, () => ({ life: 0 }));
    let bNext = 0;
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const E = new THREE.Euler();
    const V = new THREE.Vector3();
    const S = new THREE.Vector3();
    const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
    function bit(o) {
      const b = bitList[bNext];
      const l = lit(o.x, o.y, o.z);
      Object.assign(b, { rx: rnd() * 6, rz: rnd() * 6, wx: mid(-14, 14), wz: mid(-14, 14), life: 7, rest: false, ...o });
      bits.setColorAt(bNext, new THREE.Color((l[0] + 0.12) * o.col[0], (l[1] + 0.12) * o.col[1], (l[2] + 0.12) * o.col[2]));
      bits.instanceColor.needsUpdate = true;
      bNext = (bNext + 1) % BITS;
    }
    function chunk(x, y, z, { size, speed, col, nx = 0, ny = 0.5, nz = 0 }) {
      const a = rnd() * 6.283;
      bit({ x, y, z, vx: (Math.cos(a) * 0.7 + nx) * speed * rnd(), vy: (ny + rnd()) * speed * 0.7, vz: (Math.sin(a) * 0.7 + nz) * speed * rnd(), sx: size, sy: size * 0.7, sz: size * 0.85, col });
    }
    /** An empty case out of the side of a gun. dir: which way is right. */
    function casing(x, y, z, rx, rz, shell) {
      bit({ x, y, z, vx: rx * mid(0.8, 1.4) + mid(-0.2, 0.2), vy: mid(1.2, 1.9), vz: rz * mid(0.8, 1.4) + mid(-0.2, 0.2), sx: shell ? 0.022 : 0.012, sy: shell ? 0.022 : 0.012, sz: shell ? 0.06 : 0.034, col: shell ? [0.7, 0.07, 0.06] : [0.95, 0.68, 0.2] });
    }
    function stepBits(dt) {
      bitList.forEach((b, i) => {
        if (b.life <= 0) {
          if (!b.gone) bits.setMatrixAt(i, NONE);
          b.gone = true;
          return;
        }
        b.gone = false;
        b.life -= dt;
        if (!b.rest) {
          b.vy -= 11 * dt;
          const nx = b.x + b.vx * dt;
          const nz = b.z + b.vz * dt;
          if (sim.rockAt(nx, nz, b.y + 0.05)) {
            b.vx *= -0.4;
            b.vz *= -0.4;
          } else {
            b.x = nx;
            b.z = nz;
          }
          b.y += b.vy * dt;
          b.rx += b.wx * dt;
          b.rz += b.wz * dt;
          const f = sim.floorAt(b.x, b.z, b.y + 0.15) + b.sy * 0.5;
          if (b.y < f) {
            b.y = f;
            b.rest = Math.abs(b.vy) < 0.8;
            b.vy *= -0.35;
            b.vx *= 0.6;
            b.vz *= 0.6;
            b.wx *= 0.5;
            b.wz *= 0.5;
            if (b.rest) b.rx = b.rz = 0;
          }
        }
        const k = Math.min(1, b.life * 1.5);
        M.compose(V.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.rx, b.rz, b.rz)), S.set(b.sx * k, b.sy * k, b.sz * k));
        bits.setMatrixAt(i, M);
      });
      bits.instanceMatrix.needsUpdate = true;
    }

    // ================================================================ the air of the level
    let scenery = [];
    let embers = []; // cells of slag
    let fires = []; // burning barrels
    let beams = [];
    function reset(newSim, world) {
      sim = newSim;
      W = world;
      for (const m of scenery) {
        group.remove(m);
        m.geometry.dispose();
      }
      scenery = [];
      glow.clear();
      matter.clear();
      flashes.length = 0;
      shake = 0;
      for (const b of booms) {
        b.t = 9;
        b.mesh.visible = false;
      }
      for (const b of bitList) b.life = 0;
      mNext = mUsed = 0;
      mGeo.setDrawRange(0, 0);
      const L = sim.L;
      const addAll = (list, mat) => {
        const m = joined(list, mat);
        if (m) {
          scenery.push(m);
          group.add(m);
        }
      };
      // shafts of moonlight, only where a hole in the roof is small enough for the light to look like a shaft
      beams = W.skies.filter((s) => s.cells.length < 60).map((s) => ({ x: (s.x0 + s.x1) / 2, z: (s.y0 + s.y1) / 2, r: Math.sqrt(s.cells.length / Math.PI), y0: Math.min(...s.cells.map((c) => L.flo[c])), y1: s.c }));
      const [mx, mz, my] = [0.24, -0.3, 0.92]; // the moon, as in world.js
      addAll(beams.flatMap((b) => [1, 0.68, 0.36].map((k) => {
        const len = b.y1 - b.y0;
        const g = new THREE.CylinderGeometry(b.r * k * 0.95, b.r * k * 1.1, len, 20, 1, true);
        const m = new THREE.Matrix4().set(1, mx / my, 0, 0, 0, 1, 0, 0, 0, mz / my, 1, 0, 0, 0, 0, 1);
        return [g, m.setPosition(b.x - (mx / my) * len * 0.5, b.y0 + len / 2, b.z - (mz / my) * len * 0.5), [0.03, 0.044, 0.078]];
      })), beamMat);
      addAll(W.lamps.filter((q) => q.kind !== 'fire' && q.kind !== 'post').map((q) => {
        const f = sim.floorAt(q.x, q.y, q.z);
        const len = Math.min(1.5, Math.max(0.3, q.z - f));
        const s = 0.085 * Math.min(1.2, q.k / 2);
        return [new THREE.ConeGeometry(0.5 * len, len, 16, 1, true), put(q.x, q.z - len / 2 + 0.05, q.y), q.col.map((v) => v * s)];
      }), coneMat);
      addAll(W.pools.filter((q) => q.cells.length > 1).flatMap((q) => {
        const slag = L.hazard[q.cells[0]] === 1;
        const col = slag ? [0.24, 0.077, 0.014] : [0.02, 0.07, 0.014];
        const top = Math.min(slag ? 3.2 : 1.4, q.c - q.z);
        const list = [];
        for (let z = q.y0 + 0.45; z < q.y1; z += 0.95) list.push([new THREE.PlaneGeometry(q.x1 - q.x0, top), put((q.x0 + q.x1) / 2, q.z + top / 2, z), col]);
        for (let x = q.x0 + 0.45; x < q.x1; x += 1.6) list.push([new THREE.PlaneGeometry(q.y1 - q.y0, top), put(x, q.z + top / 2, (q.y0 + q.y1) / 2, Math.PI / 2), col]);
        return list;
      }), hazeMat);
      embers = [];
      for (let i = 0; i < L.hazard.length; i++) if (!L.solid[i] && (L.hazard[i] === 1 || (L.poolAt[i] && L.pools[L.poolAt[i] - 1].kind === 'slag'))) embers.push([i % L.w, (i / L.w) | 0, i]);
      fires = sim.decor.filter((d) => d.type === 'fireBarrel');
    }

    /** The things in the air near the eye: embers over slag, dust in the light, flames on the fire barrels. */
    let owed = 0;
    function ambient(dt, eye) {
      owed = Math.min(4, owed + dt);
      while (owed > 0.016) {
        owed -= 0.016;
        const e = embers.length ? embers[Math.floor(rnd() * embers.length)] : null;
        if (e && sim.L.hazard[e[2]] && Math.hypot(e[0] - eye.x, e[1] - eye.z) < 15) glow.add({ x: e[0] + rnd(), y: sim.L.flo[e[2]] + 0.05, z: e[1] + rnd(), vx: mid(-0.15, 0.15), vy: mid(0.5, 1.6), vz: mid(-0.15, 0.15), r: 3.2, g: 1, b: 0.16, s: mid(0.012, 0.028), life: mid(1.6, 4), wave: 1 + rnd() * 6 });
        if (rnd() < 0.35) {
          const b = beams.length && rnd() < 0.6 ? beams[Math.floor(rnd() * beams.length)] : null;
          if (b && Math.hypot(b.x - eye.x, b.z - eye.z) < 16) glow.add({ x: b.x + mid(-1, 1) * b.r, y: mid(b.y0, b.y1 * 0.8), z: b.z + mid(-1, 1) * b.r, vx: mid(-0.05, 0.05), vy: mid(-0.09, -0.02), vz: mid(-0.05, 0.05), r: 0.27, g: 0.33, b: 0.44, s: mid(0.008, 0.016), life: mid(5, 10), soft: true });
          else if (!b) glow.add({ x: eye.x + mid(-5, 5), y: eye.y + mid(-1, 1.6), z: eye.z + mid(-5, 5), vx: mid(-0.05, 0.05), vy: mid(-0.06, 0.02), vz: mid(-0.05, 0.05), r: 0.08, g: 0.085, b: 0.1, s: mid(0.006, 0.012), life: mid(4, 8), soft: true });
        }
        for (const f of fires) {
          if (rnd() > 0.5 || Math.hypot(f.x - eye.x, f.y - eye.z) > 14) continue;
          const a = rnd() * 6.283;
          const q = rnd() * 0.12;
          glow.add({ x: f.x + Math.cos(a) * q, y: f.z + 0.5, z: f.y + Math.sin(a) * q, vx: -Math.cos(a) * q * 0.8, vy: mid(0.5, 1.1), vz: -Math.sin(a) * q * 0.8, r: 1.6, g: 0.55, b: 0.08, s: mid(0.05, 0.1), grow: -0.09, life: mid(0.3, 0.65) });
          if (rnd() < 0.05) glow.add({ x: f.x, y: f.z + 0.7, z: f.y, vx: mid(-0.3, 0.3), vy: mid(0.8, 1.8), vz: mid(-0.3, 0.3), r: 3, g: 1, b: 0.16, s: 0.014, life: mid(0.8, 2), wave: 2 });
        }
      }
    }

    function step(dt, eye) {
      ambient(dt, eye);
      glow.step(dt);
      matter.step(dt);
      stepBits(dt);
      for (let i = flashes.length - 1; i >= 0; i--) if ((flashes[i].t += dt) > flashes[i].max) flashes.splice(i, 1);
      for (const b of booms) {
        if (b.t > 8) continue;
        b.t += dt;
        const f = b.t / 0.42;
        b.mesh.visible = f < 1;
        if (f >= 1) {
          b.t = 9;
          continue;
        }
        b.mesh.scale.setScalar((0.15 + Math.sqrt(f) * 0.62) * b.r);
        b.fade.value = Math.max(0, 1 - f) ** 1.3;
        b.cool.value = f;
      }
      shake *= Math.exp(-dt * 6);
    }
    return { group, reset, step, sparks, smoke, gore, boom, mark, stain, chunk, casing, flash, flashes, glow, matter, get shake() { return shake; }, addShake: (k) => (shake = Math.min(1, shake + k)) };
  };
})(window.WorkGames);
