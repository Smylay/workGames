// Copy That: everything that is drawn, with three.js. It reads the state of a run (run.G) and hears
// its events, and never changes either.
//
//   const look = CopyThat.makeLook(sceneCanvas, signCanvas)   null when there is no WebGL
//   look.load(run)            show this run: builds the sector's room, bugs and boss if they changed
//   look.event(name, data)    pass on what the rules say
//   look.draw(dt, state)      state: play, demo, paused or over
//   look.aim(clientX)         where on the lane a pointer is, in the rules' units
//   look.low                  true for the low camera
//   look.pose                 null, or { at, to, fov }: a camera of its own, for the cover (dev/covers/copy-that.cjs)
//   look.shift                moves the picture right by this share of the width (for the title)
//   look.stop()
//
// The picture gives the lane more room than the rules do, and the side columns less: wide() turns a
// place across the lane into where it is drawn, and rule() turns it back.
(() => {
  const CT = globalThis.CopyThat;
  const { rgb, mix, TONE, Build, models, THEMES, WARES, clamp, rng, COLS, SPZ, GATE_Z, SLOTS, MONO } = CT;
  const HALF = 217;
  const SIDE = 0.8;
  const BIG = 1.3; // fighters are drawn this much bigger than life
  const ROWS = 60; // rows of scripts drawn; past that a row stands for more
  const TAU = Math.PI * 2;
  const wide = (x) => Math.sign(x) * (Math.abs(x) <= 150 ? (Math.abs(x) * HALF) / 150 : HALF + (Math.abs(x) - 150) * SIDE);
  const rule = (x) => Math.sign(x) * (Math.abs(x) <= HALF ? (Math.abs(x) * 150) / HALF : 150 + (Math.abs(x) - HALF) / SIDE);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const V = (h) => new THREE.Vector3(...rgb(h));

  // One set of rules for light, used by everything. uFront: bugs from, bugs to, scripts from,
  // scripts to (up the lane): both crowds light the ground they stand on.
  const LIGHT = `
    uniform float uT, uCharge; uniform vec4 uFront; uniform vec3 uFog, uFar, uEnemy, uPale, uLow, uHigh, uRim, uLane;
    float near1(float z, float a, float b, float w){ float d = max(max(a - z, z - b), 0.); return exp(-d * d / (w * w)); }
    #ifdef SOFT
    // without a graphics chip: the same idea in plain sums
    float near2(float z, float a, float b, float w){ float d = max(0., 1. - max(max(a - z, z - b), 0.) * .5 / w); return d * d; }
    vec3 spill(vec3 p, vec3 n){
      float z = -p.z, side = max(0., 1. - max(abs(p.x) - 217., 0.) * .006) * max(0., 1. - p.y * .005) * (.6 + .25 * n.y);
      return side * (uEnemy * near2(z, uFront.x, uFront.y, 80.) * step(uFront.x, uFront.y) * .34 + uPale * near2(z, uFront.w, uFront.z, 60.) * step(uFront.w, uFront.z) * .15);
    }
    #else
    vec3 spill(vec3 p, vec3 n){
      float z = -p.z, side = exp(-max(abs(p.x) - 217., 0.) / 95.) * exp(-p.y / 120.), face = .55 + .45 * clamp(-sign(p.x) * n.x * step(217., abs(p.x)) + n.y * .5, 0., 1.);
      vec3 c = uEnemy * near1(z, uFront.x, uFront.y, 80.) * step(uFront.x, uFront.y) * .34;
      c += uPale * near1(z, uFront.w, uFront.z, 60.) * step(uFront.w, uFront.z) * .15;
      c += uPale * exp(-pow((z - 380.) / 60., 2.)) * (.06 + .16 * uCharge);
      return c * side * face;
    }
    #endif
    vec3 lit(vec3 col, vec3 n, vec3 p){
      float key = max(dot(n, normalize(vec3(-.45, .8, .42))), 0.), rim = max(dot(n, normalize(vec3(.5, .35, -.8))), 0.);
      return col * (mix(uLow, uHigh, n.y * .5 + .5) + key * vec3(.72, .7, .62) + rim * uRim + spill(p, n) * 1.6);
    }
    vec3 fog(vec3 c, vec3 p){ float d = distance(p, cameraPosition), f = smoothstep(700., 3100., d); return mix(c, mix(uFog, uFar, smoothstep(1500., 3300., d)), f); }`;

  /** A crowd in COLS files. The dead leave from the front of a file and the rest of it steps up. */
  class Army {
    constructor(up) {
      this.up = up; // 1 when the crowd stretches up the lane, -1 when it stretches down
      this.files = Array.from({ length: COLS }, () => []);
      this.n = 0;
      this.dead = [];
    }
    clear() {
      for (const f of this.files) f.length = 0;
      this.n = this.dead.length = 0;
    }
    fx(i) {
      return -HALF + 8 + ((i + 0.5) * (HALF * 2 - 16)) / COLS;
    }
    add(x, z) {
      let best = 0;
      let cost = 1e9;
      for (let i = 0; i < COLS; i++) {
        const c = this.files[i].length * 26 + Math.abs(this.fx(i) - x) * 0.4 + Math.random() * 14;
        if (c < cost) {
          cost = c;
          best = i;
        }
      }
      this.files[best].push({
        x,
        z,
        id: Math.random(),
        dx: rnd(-4.4, 4.4),
        dz: rnd(-5, 5) + (best % 2 ? 4 : -4),
        s: rnd(0.9, 1.13) * BIG,
        t: rnd(0.8, 1.06),
        v: rnd(0.85, 1.2),
        run: 0,
      });
      this.n++;
    }
    longest() {
      let m = 0;
      for (const f of this.files) m = Math.max(m, f.length);
      return m;
    }
    fall(u, burst, e) {
      if (this.dead.length < 190) {
        u.h = 0;
        u.vx = rnd(-46, 46);
        u.vz = this.up * rnd(-75, -8);
        u.vh = rnd(40, 130);
        u.life = u.max = rnd(0.4, 0.75);
        this.dead.push(u);
      }
      if (burst && e < 26) burst(u);
    }
    kill(k, burst) {
      for (let e = 0; e < k && this.n; e++) {
        let i = Math.floor(Math.random() * COLS);
        const most = this.longest();
        for (let n = 0; n < COLS && (!this.files[i].length || this.files[i].length < most - 2); n++) i = (i + 1) % COLS;
        const u = this.files[i].shift();
        if (!u) continue;
        this.n--;
        this.fall(u, burst, e);
      }
    }
    /** Take k from anywhere in the crowd. */
    pluck(k, burst) {
      for (let e = 0; e < k && this.n; e++) {
        const f = this.files[Math.floor(Math.random() * COLS)];
        if (!f.length) continue;
        const [u] = f.splice(Math.floor(Math.random() * f.length), 1);
        this.n--;
        this.fall(u, burst, 0);
      }
    }
    /** Take k quietly off the back. */
    drop(k) {
      for (let e = 0; e < k && this.n; e++) {
        let b = this.files[0];
        for (const f of this.files) if (f.length > b.length) b = f;
        b.pop();
        this.n--;
      }
    }
    snap(front, gap) {
      this.files.forEach((f, i) =>
        f.forEach((u, j) => {
          u.x = this.fx(i) + u.dx;
          u.z = front + this.up * gap * (j + 0.5) + u.dz;
        }),
      );
    }
    move(dt, time, front, gap, speed, fight) {
      const k = Math.min(1, gap / SPZ);
      for (let i = 0; i < COLS; i++) {
        const f = this.files[i];
        const X = this.fx(i);
        for (let j = 0; j < f.length; j++) {
          const u = f[j];
          let tz = front + this.up * (gap * (j + 0.5) + u.dz * k);
          let tx = X + u.dx;
          if (fight && j < 2) {
            tz -= this.up * (4 + Math.sin(time * 9 * u.v + u.id * 40) * 11);
            tx += Math.sin(time * 6 + u.id * 60) * 4;
          }
          const dz = tz - u.z;
          const sp = speed * u.v * dt;
          u.run = Math.min(1, Math.abs(dz) / 40);
          u.z += clamp(dz, -sp, sp);
          u.x += clamp(tx - u.x, -sp * 0.6, sp * 0.6);
        }
      }
      for (let i = this.dead.length - 1; i >= 0; i--) {
        const u = this.dead[i];
        u.life -= dt;
        if (u.life <= 0) {
          this.dead[i] = this.dead[this.dead.length - 1];
          this.dead.pop();
          continue;
        }
        u.x += u.vx * dt;
        u.z += u.vz * dt;
        u.h = Math.max(0, u.h + u.vh * dt);
        u.vh -= 420 * dt;
      }
    }
    draw(near, far, split) {
      for (const f of this.files) for (const u of f) (u.z > split ? far : near).put(u.x, u.z, u.id, u.s, 0, 0, u.t, u.run);
      for (const u of this.dead) {
        const q = 1 - u.life / u.max;
        near.put(u.x, u.z, u.id, u.s * (1 - q * q * 0.8), u.h, Math.min(1, q * 1.7), u.t * (1 - q * 0.4), 0);
      }
    }
  }

  CT.makeLook = (canvas, signs) => {
    const api = { tier: 2, scale: 1, soft: false, low: false, shift: 0, rows: ROWS, counts: [0, 0, 0, 0], room: -1 };
    const dead = new AbortController();
    let ren;
    try {
      const make = (o) => new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', ...o });
      // A graphics chip, or the processor doing its work? Ask a spare canvas, because a canvas keeps
      // the settings it was first given.
      const probe = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
      if (!probe) return null;
      const info = probe.getExtension('WEBGL_debug_renderer_info');
      const name = info ? String(probe.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      api.soft = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name) && !/fancy/.test(location.search);
      if (api.soft) {
        api.tier = 1;
        api.scale = 0.7;
      }
      ren = make({ antialias: !api.soft });
    } catch {
      return null;
    }
    const soft = api.soft;
    const ctx = signs.getContext('2d');
    THREE.ColorManagement.enabled = false;
    ren.outputEncoding = THREE.LinearEncoding;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(36, 1.6, 60, 5600);
    const U = {
      uT: { value: 0 },
      uCharge: { value: 0 },
      uFront: { value: new THREE.Vector4() },
      uFog: { value: V('#0e1d1f') },
      uFar: { value: V('#1a3432') },
      uEnemy: { value: V('#7ed3a2') },
      uPale: { value: V('#cfe6dd') },
      uLane: { value: V('#091010') },
      uLow: { value: new THREE.Vector3() },
      uHigh: { value: new THREE.Vector3() },
      uRim: { value: new THREE.Vector3() },
    };
    let run = null;
    let G = null;
    let T = THEMES[0];
    let time = 0;
    let camX = 0;
    let pan = 0.5;
    let halfW = 400;
    let vw = 1;
    let vh = 1;
    let ratio = 1;
    let shake = 0;
    let gap = SPZ;

    // ============================================================ materials
    const mat = (vertexShader, fragmentShader, o = {}) =>
      new THREE.ShaderMaterial({
        uniforms: Object.assign({}, U, o.uniforms),
        vertexShader: LIGHT + vertexShader,
        fragmentShader: LIGHT + fragmentShader,
        defines: soft ? { SOFT: 1 } : {},
        ...o.set,
      });
    const canvasTex = (c, o = {}) => Object.assign(new THREE.CanvasTexture(c), { anisotropy: soft ? 1 : 8, ...o });

    const solid = mat(
      `attribute vec4 tone; attribute float limb; varying vec3 vC, vP, vN; varying float vG;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.); vN = normalize(mat3(modelMatrix) * normal); vP = w.xyz;
        vG = tone.a * (limb > 9. ? .25 + .75 * step(.0, sin(uT * (1.3 + fract(limb * .37) * 4.) + limb * 7.)) : 1.);
        float ao = mix(.5, 1., smoothstep(0., 26., w.y)); vC = mix(lit(tone.rgb * ao, vN, vP), tone.rgb * 1.25, vG);
        #ifdef SOFT
        vC = fog(vC, vP);
        #endif
        gl_Position = projectionMatrix * viewMatrix * w; }`,
      `varying vec3 vC, vP, vN; varying float vG;
      void main(){
        #ifdef SOFT
        gl_FragColor = vec4(vC, 1.); return;
        #endif
        vec3 v = normalize(cameraPosition - vP), h = normalize(v + normalize(vec3(-.45, .8, -.5)));
        float s = pow(max(dot(normalize(vN), h), 0.), 36.) * .34 * (1. - vG), e = pow(1. - max(dot(normalize(vN), v), 0.), 4.) * .16 * (1. - vG);
        gl_FragColor = vec4(fog(vC + s * vec3(.8, .95, .9) + e * (uRim + .2), vP), 1.); }`,
    );
    // The crowds. inst: across, up the lane, own number, size. pose: height, fall 0 to 1, tint, hurry
    // (or, for machines, which have no gait: the way they are turned).
    const walker = mat(
      `attribute vec4 tone, inst, pose; attribute float limb; uniform float uGait, uDim, uTall; varying vec3 vC;
      void main(){
        vec3 p = position, n = normal; float ph = inst.z * 6.283, st = uT * (uGait + fract(inst.z * 7.3) * 2.) * (1. + pose.w * .7) + ph, a = abs(limb), yw;
        if (uGait > 1.) {
          if (a > 2.5) p.y += sin(uT * 58. + ph) * abs(p.x) * .55;
          else if (a > .5) {
            float s = sin(st) * sign(limb), piv = a > 1.5 ? 21. : 10.8;
            if (uGait > 11.) { p.y += max(0., s) * 1.6 * step(p.y, 3.); p.z += s * 2.2; } else p.z -= s * .62 * (piv - p.y) * (a > 1.5 ? .5 : 1.);
          }
          p.y += abs(sin(st)) * 1.1; p.x += p.y * sin(st) * .055;
          float lean = -pose.w * .16 + sin(st * .5) * .04 + pose.y * 1.75, cl = cos(lean), sl = sin(lean);
          p.yz = mat2(cl, sl, -sl, cl) * p.yz; n.yz = mat2(cl, sl, -sl, cl) * n.yz;
          yw = (fract(inst.z * 13.7) - .5) * .5;
        } else yw = pose.w;
        float cy = cos(yw), sy = sin(yw); p.xz = mat2(cy, -sy, sy, cy) * p.xz; n.xz = mat2(cy, -sy, sy, cy) * n.xz;
        vec4 w = vec4(p * inst.w + vec3(inst.x, pose.x, -inst.y), 1.);
        float ao = mix(.26, 1., smoothstep(0., uTall, position.y));
        vec3 c = mix(lit(tone.rgb * pose.z * ao, normalize(n), w.xyz), tone.rgb * 1.2, tone.a * uDim * (1. - pose.y));
        vC = fog(c, w.xyz) * .5 + c * .5; gl_Position = projectionMatrix * viewMatrix * w; }`,
      `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.); }`,
      { uniforms: { uGait: { value: 10 }, uDim: { value: 1 }, uTall: { value: 10 } } },
    );
    const blob = mat(
      `attribute vec4 inst, pose; varying vec2 vU; void main(){ vU = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(inst.x + position.x * 11.5 * inst.w, .5, -inst.y + position.z * 9. * inst.w, 1.); }`,
      `varying vec2 vU; void main(){ gl_FragColor = vec4(uFog * .1, .62 * smoothstep(1., .1, dot(vU, vU))); }`,
      { set: { transparent: true, depthWrite: false } },
    );
    // Sparks. look: size, and shape: 0 a chip of paper, 1 a nought, 2 a one, 3 a glow, 4 a heart,
    // 5 a coin, 6 an envelope, 7 smoke.
    const bits = mat(
      `attribute vec4 tone; attribute vec2 look; varying vec4 vC; varying float vK; uniform float uPx; void main(){ vec4 m = viewMatrix * vec4(position, 1.); vC = tone; vK = look.y; gl_Position = projectionMatrix * m; gl_PointSize = look.x * uPx / -m.z; }`,
      `varying vec4 vC; varying float vK; void main(){
        vec2 p = gl_PointCoord - .5; float a = 1.; vec3 c = vC.rgb;
        if (vK > 6.5) a = smoothstep(.5, .1, length(p)) * .7;
        else if (vK > 5.5) { a = step(abs(p.x), .48) * step(abs(p.y), .32); c *= 1. - .55 * step(abs(p.y + .3 - (.5 - abs(p.x)) * .75), .045); }
        else if (vK > 4.5) { float r = length(p); a = step(r, .46); c *= .7 + .3 * step(r, .33) + .3 * step(abs(p.x), .06) * step(abs(p.y), .2); }
        else if (vK > 3.5) { vec2 q = vec2(p.x, -p.y) * 2.5; float e = q.x * q.x + q.y * q.y - .75; a = step(e * e * e - q.x * q.x * q.y * q.y * q.y * 1.4, 0.); }
        else if (vK > 2.5) a = smoothstep(.5, .0, length(p));
        else if (vK > 1.5) a = step(abs(p.x), .13) * step(abs(p.y), .42);
        else if (vK > .5) { float r = length(p * vec2(1.5, 1.)); a = step(r, .45) * step(.25, r); }
        else a = step(abs(p.x) + abs(p.y) * .4, .42);
        if (a < .02) discard; gl_FragColor = vec4(c, vC.a * a); }`,
      { uniforms: { uPx: { value: 900 } }, set: { transparent: true, depthWrite: false } },
    );
    const shadowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const q = c.getContext('2d');
      const im = q.createImageData(64, 64);
      const f = (v) => {
        const e = Math.min(v + 0.5, 63.5 - v) / 20;
        return e >= 1 ? 1 : e * e * (3 - 2 * e);
      };
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) im.data[(y * 64 + x) * 4 + 3] = 255 * f(x) * f(y);
      q.putImageData(im, 0, 0);
      return canvasTex(c);
    })();
    const shadow = mat(
      `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      `varying vec2 vU; uniform sampler2D t; void main(){ gl_FragColor = vec4(uFog * .12, texture2D(t, vU).a * .62); }`,
      {
        uniforms: { t: { value: shadowTex } },
        set: { transparent: true, depthWrite: false },
      },
    );

    const mesh = (geo, m, parent) => {
      const e = new THREE.Mesh(geo, m);
      e.frustumCulled = false;
      parent.add(e);
      return e;
    };
    /** Take a group off the scene and free what it holds. */
    const scrap = (g) => {
      if (!g) return;
      scene.remove(g);
      g.traverse((e) => {
        if (e.geometry) e.geometry.dispose();
        const m = e.material;
        if (m && ![solid, shadow, walker, blob, bits].includes(m)) {
          for (const u of Object.values(m.uniforms || {})) if (u.value && u.value.isTexture) u.value.dispose();
          if (m.map) m.map.dispose();
          m.dispose();
        }
      });
    };
    /** Soft shadows under things that stand still: a list of [x, z, w, d]. */
    function shadows(list, parent) {
      const p = [];
      const u = [];
      for (const [x, z, w, d] of list) {
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          p.push(x + (a - 0.5) * w, 0.45, -(z + (b - 0.5) * d));
          u.push(a, b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      mesh(g, shadow, parent).renderOrder = 1;
    }

    // ============================================================ the lane, which every sector shares
    const plane = (w, d, z) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0, -z);
    const base = new THREE.Group();
    scene.add(base);
    {
      const lane = mesh(
        plane(HALF * 2 + 8, 3900, 1250).translate(0, 0.3, 0),
        mat(
          `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
          `varying vec3 vP; void main(){
            float z = -vP.z, x = vP.x; vec3 c = uLane; float w = fwidth(x) * 1.2, wz = fwidth(z) * 1.2;
            float g = 1. - smoothstep(0., w + .5, abs(mod(x + 15., 30.) - 15.)), gz = 1. - smoothstep(0., wz + .4, abs(mod(z + 30., 60.) - 30.));
            c += (uLane * .8 + .022) * g * .8 + (uLane * .6 + .016) * gz * .5;
            float col = floor((x + 15.) / 30.), bit = step(.86, fract(sin(floor((z - uT * 60.) / 12.) * 12.9898 + col * 78.233) * 43758.5453)) * g; c += uEnemy * bit * .16;
            c += uEnemy * near1(z, uFront.x + 6., uFront.y, 34.) * step(uFront.x, uFront.y) * .26 + uPale * near1(z, uFront.w, uFront.z - 4., 34.) * step(uFront.w, uFront.z) * .17;
            c += uPale * exp(-pow((z - 380.) / 40., 2.)) * (.08 + .16 * uCharge);
            float root = step(abs(z - 60.), 2.6) * step(.35, fract(x / 26.)); c = mix(c, vec3(.89, .72, .47), root * .75);
            gl_FragColor = vec4(fog(c, vP), 1.); }`,
          { set: { extensions: { derivatives: true } } },
        ),
        base,
      );
      lane.renderOrder = 0;
      const b = new Build();
      const S = [];
      for (const s of [-1, 1]) {
        b.box(s * (HALF + 4), 0, 1250, 7, 9, 3900, '#2b3b39', { ch: 1.5 });
        // the fork: two towers with a light running between them
        const x = s * (HALF + 3);
        b.box(x, 0, 386, 26, 66, 40, '#4a5a55', { ch: 3 })
          .box(x, 66, 386, 18, 9, 28, '#2a3633', { ch: 2 })
          .box(x - s * 12.6, 6, 386, 1.4, 52, 7, TONE.ice, { glow: 0.9 });
        for (let i = 0; i < 4; i++) b.box(x, 14 + i * 9, 365.6, 14, 3, 1, i === 3 ? TONE.ice : '#202b29', { glow: i === 3 ? 0.9 : 0 });
        S.push([x, 386, 66, 80]);
      }
      mesh(b.done(), solid, base);
      shadows(S, base);
      const beam = mesh(
        new THREE.PlaneGeometry(HALF * 2 - 16, 58),
        mat(
          `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
          `varying vec2 vU; void main(){ float s = fract(uT * .55), b = exp(-abs(vU.x - abs(s * 2. - 1.)) * 26.), e = pow(1. - vU.y, 3.); gl_FragColor = vec4(uPale * (.07 + .16 * uCharge) * e + uPale * b * (.14 + .2 * uCharge) * (1. - vU.y * .6), 1.); }`,
          { set: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } },
        ),
        base,
      );
      beam.position.set(0, 30, -382);
      beam.renderOrder = 6;
      // the sky, for the low camera
      const sky = mesh(
        new THREE.PlaneGeometry(2, 2),
        mat(
          `varying vec2 vU; void main(){ vU = position.xy; gl_Position = vec4(position.xy, .99999, 1.); }`,
          `varying vec2 vU; uniform float uH, uAsp; void main(){
            float h = (vU.y - uH) * 1.6; vec2 p = vec2(vU.x * uAsp, vU.y) * 34.; vec2 q = floor(p);
            float r = fract(sin(dot(q, vec2(12.99, 78.23))) * 43758.5), dot1 = smoothstep(.2, .08, length(fract(p) - .5)) * step(.72, r) * (.35 + .65 * step(0., sin(uT * (1. + r * 3.) + r * 40.)));
            vec3 c = mix(uFar, uFog * .7, smoothstep(0., 1.1, h)); c += uEnemy * dot1 * .17 * smoothstep(.05, .5, h); gl_FragColor = vec4(c, 1.); }`,
          { uniforms: { uH: { value: 0.5 }, uAsp: { value: 1.6 } }, set: { depthWrite: false, depthTest: false } },
        ),
        base,
      );
      sky.renderOrder = -5;
      base.sky = sky;
    }

    // ============================================================ a sector's room
    let room = null;
    const anims = [];
    /** Pictures share one big canvas. Each says how big it wants to be, and they are all shrunk
     * together until they fit. */
    function atlas(list, parent) {
      if (!list.length) return;
      const size = soft ? 1024 : 2048;
      const uniq = [...new Map(list.map((e) => [e.key, e])).values()].sort((a, b) => b.h * b.dens - a.h * a.dens);
      const place = (k) => {
        let x = 2;
        let y = 2;
        let row = 0;
        for (const e of uniq) {
          e.W = Math.max(8, Math.min(size - 4, Math.round(e.w * e.dens * k)));
          e.H = Math.max(6, Math.round(e.h * e.dens * k));
          if (x + e.W + 3 > size) {
            x = 2;
            y += row + 3;
            row = 0;
          }
          e.X = x;
          e.Y = y;
          x += e.W + 3;
          row = Math.max(row, e.H);
        }
        return y + row + 2 <= size;
      };
      let k = 1.6;
      while (!place(k)) k *= 0.93;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const q = c.getContext('2d');
      const by = {};
      for (const e of uniq) {
        by[e.key] = e;
        q.save();
        q.beginPath();
        q.rect(e.X, e.Y, e.W, e.H);
        q.clip();
        q.translate(e.X, e.Y);
        e.draw(q, e.W, e.H);
        q.restore();
      }
      const p = [];
      const u = [];
      const n = [];
      const m4 = new Build();
      const v = new THREE.Vector3();
      for (const e of list) {
        const a = e.at;
        const s = by[e.key];
        m4.at(a.x, a.y, a.z, a.ry || 0, a.rx || 0, a.rz || 0);
        const up = a.up || 0;
        const out = a.out || 0;
        const [w, h] = [e.w / 2, e.h / 2];
        const Q = a.flat
          ? [
              [-w, 0, h],
              [w, 0, h],
              [w, 0, -h],
              [-w, 0, -h],
            ]
          : [
              [-w, up - h, out],
              [w, up - h, out],
              [w, up + h, out],
              [-w, up + h, out],
            ];
        const N = a.flat ? [0, 1, 0] : [0, 0, 1];
        const nn = v
          .set(...N)
          .applyMatrix3(m4.r)
          .normalize()
          .toArray();
        const uv = [
          [s.X, s.Y + s.H],
          [s.X + s.W, s.Y + s.H],
          [s.X + s.W, s.Y],
          [s.X, s.Y],
        ].map(([x, y]) => [x / size, 1 - y / size]);
        for (const i of [0, 1, 2, 0, 2, 3]) {
          v.set(...Q[i]).applyMatrix4(m4.m);
          p.push(v.x, v.y, v.z);
          u.push(...uv[i], a.glow || 0);
          n.push(...nn);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setAttribute('pic', new THREE.Float32BufferAttribute(u, 3));
      const tex = canvasTex(c, soft ? { generateMipmaps: false, minFilter: THREE.LinearFilter } : {});
      mesh(
        g,
        mat(
          `attribute vec3 pic; varying vec3 vI, vP, vN; void main(){ vI = pic; vN = normal; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
          `varying vec3 vI, vP, vN; uniform sampler2D t; void main(){ vec4 c = texture2D(t, vI.xy); if (c.a < .06) discard; c.rgb /= max(c.a, .001); gl_FragColor = vec4(fog(mix(lit(c.rgb, vN, vP), c.rgb * 1.1, vI.z), vP), c.a); }`,
          { uniforms: { t: { value: tex } }, set: { transparent: true, premultipliedAlpha: false } },
        ),
        parent,
      ).renderOrder = 2;
      tex.premultiplyAlpha = true;
    }
    const pen = document.createElement('canvas').getContext('2d');

    function setRoom(i) {
      if (api.room === i) return;
      api.room = i;
      T = THEMES[i];
      const lane = mix(T.floor, '#000000', 0.42);
      U.uFog.value.set(...rgb(T.fog));
      U.uFar.value.set(...rgb(T.far));
      U.uEnemy.value.set(...rgb(T.enemy));
      U.uLane.value.set(...mix(lane, '#0a1212', 0.45));
      U.uLow.value.set(...T.low);
      U.uHigh.value.set(...T.high);
      U.uRim.value.set(...T.rim);
      ren.setClearColor(new THREE.Color(...rgb(T.far)), 1);
      scrap(room);
      anims.length = 0;
      room = new THREE.Group();
      scene.add(room);
      const [A, B] = CT.floor(i, soft ? 1024 : 2048);
      const rep = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
      mesh(
        plane(6000, 5200, 1700),
        mat(
          `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
          `varying vec3 vP; uniform sampler2D tA, tB; void main(){
            vec2 u = vec2(vP.x, -vP.z) / 1024. + vec2(.5, .13); vec3 c = texture2D(tA, u).rgb;
            #ifdef SOFT
            gl_FragColor = vec4(fog(c * 1.35, vP), 1.); return;
            #endif
            vec3 n = vec3(0., 1., 0.), v = normalize(cameraPosition - vP), s = spill(vP, n), col = c * 1.15 + c * s * 4. + s * .05;
            #ifdef RUNS
            vec3 p = texture2D(tB, u).rgb; float ph = fract(p.g - uT * .16 + floor(u.y) * .37), go = smoothstep(.78, .985, ph) * (1. - smoothstep(.985, 1., ph));
            col += uEnemy * p.r * (.05 + go * .7) * (1. - smoothstep(900., 2400., distance(vP, cameraPosition)));
            #endif
            float sh = pow(max(dot(reflect(-v, n), normalize(vec3(-.2, .34, -.9))), 0.), 14.); col += (uRim * .3 + .05) * sh * (.4 + c.g * 2.);
            gl_FragColor = vec4(fog(col, vP), 1.); }`,
          {
            uniforms: { tA: { value: canvasTex(A, rep) }, tB: { value: B && !soft ? canvasTex(B, rep) : null } },
            set: { defines: { ...(soft ? { SOFT: 1 } : {}), ...(B && !soft ? { RUNS: 1 } : {}) } },
          },
        ),
        room,
      );
      const b = new Build();
      const S = [];
      const pics = [];
      for (const s of [-1, 1]) b.box(s * (HALF + 4), 8.9, 1250, 1.8, 0.7, 3900, T.enemy, { glow: 0.7, no: 'fblr' });
      const k = {
        b,
        T,
        parts: [],
        R: rng(900 + i),
        shade: (x, z, w, d) => S.push([x, z, w + 58, d + 58]),
        pic(w, h, draw, at) {
          pics.push({ w, h, draw, at, key: at.key ? `${at.key}/${Math.round((w / h) * 20)}` : `#${pics.length}`, dens: 1.5 * clamp(1000 / (700 + at.z), 0.3, 1.25) });
        },
        text(words, h, at) {
          const font = (s) => `700 ${s}px ${at.font || MONO}`;
          pen.font = font(100);
          const w = (pen.measureText(words).width / 100) * h + h * 0.1;
          const s = at.max && w > at.max ? at.max / w : 1;
          k.pic(
            w * s,
            h * 1.24 * s,
            (g, W, H) => {
              g.font = font(H / 1.24);
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillStyle = at.col;
              g.fillText(words, W / 2, H * 0.54);
            },
            { glow: 0.55, ...at, key: at.key },
          );
        },
        part(fn) {
          const q = new Build();
          fn(q);
          const m = mesh(q.done(), solid, room);
          k.parts.push(m);
          return m;
        },
        anim: (fn) => anims.push(fn),
      };
      CT.room(i, k);
      for (const g of b.blocks(420, 420)) {
        g.computeBoundingSphere();
        mesh(g, solid, room).frustumCulled = true;
      }
      api.size = b.size;
      shadows(S, room);
      atlas(pics, room);
      setBugs(i);
      setBoss(i);
    }

    // ============================================================ the side columns
    let court = null;
    let courtKey = '';
    function setCourt() {
      const key = G.cols.map((c) => c.type + c.x).join();
      if (key === courtKey) return;
      courtKey = key;
      scrap(court);
      court = new THREE.Group();
      scene.add(court);
      const b = new Build();
      const S = [];
      for (const c of G.cols) {
        const x = wide(c.x);
        const s = c.side;
        b.from()
          .box(x, 0, 800, 92, 1.2, 840, '#16211f', { no: 'b' })
          .box(x + s * 52, 0, 800, 5, 11, 840, '#34433f', { ch: 1.4 });
        if (c.i === 0) b.box(x - s * 50, 0, 800, 4, 11, 840, '#34433f', { ch: 1.4 });
        for (let i = 0; i < 7; i++) b.box(x, 1.2, 470 + i * 110, 70, 0.5, 2, '#4c6b60', { glow: 0.35, no: 'fblr' });
        for (let i = 0; i < 4; i++) {
          const z = 474 + i * 118;
          b.from().box(x, 0, z, 68, 9, 68, '#28332f', { ch: 2.5 });
          S.push([x, z, 104, 104]);
          models.WARE[c.type](b.from(x, 9, z));
        }
        b.from();
        for (const e of [-1, 1]) b.box(x + e * 43, 0, 384, 8, 38, 16, '#3a4844', { ch: 1.5 });
        b.at(x, 32, 384, 0, -0.42).box(0, 0, 0, 98, 66, 8, '#101918', { ch: 1.5 }).box(0, -3, -1, 88, 3, 5, '#3a4844');
        b.at().box(x, 29.4, 377, 78, 1.4, 2, TONE.amber, { glow: 0.8 });
      }
      mesh(b.done(), solid, court);
      shadows(S, court);
    }

    // ============================================================ crowds
    function pool(geo, n, gait, tall = 10) {
      const q = new THREE.InstancedBufferGeometry();
      q.setIndex(geo.index);
      for (const k in geo.attributes) q.setAttribute(k, geo.attributes[k]);
      const buf = () => new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const I = buf();
      const P = buf();
      q.setAttribute('inst', I);
      q.setAttribute('pose', P);
      const m = walker.clone();
      m.uniforms = Object.assign({}, walker.uniforms, { uGait: { value: gait }, uDim: { value: 1 }, uTall: { value: tall } });
      const g = new THREE.Group();
      scene.add(g);
      const body = mesh(q, m, g);
      const sg = new THREE.InstancedBufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
      sg.setAttribute('inst', I);
      sg.setAttribute('pose', P);
      mesh(sg, blob, g).renderOrder = 3;
      return {
        g,
        n: 0,
        dim: body.material.uniforms.uDim,
        put(x, z, id, size, y, fall, tint, hurry) {
          if (this.n >= n) return;
          const i = this.n++ * 4;
          I.array[i] = x;
          I.array[i + 1] = z;
          I.array[i + 2] = id;
          I.array[i + 3] = size;
          P.array[i] = y;
          P.array[i + 1] = fall;
          P.array[i + 2] = tint;
          P.array[i + 3] = hurry;
        },
        flush() {
          q.instanceCount = sg.instanceCount = this.n;
          I.updateRange.count = P.updateRange.count = this.n * 4;
          I.needsUpdate = P.needsUpdate = true;
          g.visible = this.n > 0;
        },
      };
    }
    const built = (fn) => {
      const b = new Build();
      fn(b);
      return b.done();
    };
    const P = {
      script: pool(models.script(), 2100, 9, 25),
      farScript: pool(models.script(true), 2000, 9, 25),
      term: pool(built(models.terminal), 20, 0),
      tri: pool(built(models.tricore), 20, 0),
      gun: pool(built(models.WARE.debugger), 2, 0),
      lock: pool(
        built((b) =>
          b
            .box(0, 0, 0, 42, 32, 20, '#c8453f', { ch: 4, glow: 0.12 })
            .hoop(0, 30, 0, 13, 4, 0, Math.PI, 12, 8, '#c3cbc7')
            .box(0, 14, -10.2, 8, 8, 1, '#22090a')
            .box(0, 7, -10.2, 4, 8, 1, '#22090a'),
        ),
        4,
        0,
      ),
    };
    function setBugs(i) {
      for (const k of ['bug', 'farBug']) if (P[k]) scrap(P[k].g);
      P.bug = pool(CT.bug(i, T, false), 1300, 13);
      P.farBug = pool(CT.bug(i, T, true), 5200, 13);
    }
    const bugs = new Army(1);
    const crowd = new Army(-1);

    // ============================================================ sparks, floating words and rings
    const MAX = 1600;
    const dots = [];
    const words = [];
    const rings = [];
    const bolts = [];
    const dg = new THREE.BufferGeometry();
    for (const [k, n] of [
      ['position', 3],
      ['tone', 4],
      ['look', 2],
    ])
      dg.setAttribute(k, new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage));
    const cloud = new THREE.Points(dg, bits);
    cloud.frustumCulled = false;
    cloud.renderOrder = 7;
    scene.add(cloud);
    const COL = { paper: rgb(TONE.paper), ice: rgb(TONE.ice), amber: rgb(TONE.amber), red: rgb(TONE.red), smoke: [0.36, 0.37, 0.4] };
    const spark = (x, z, h, k, c, s, o = {}) =>
      dots.length < MAX && dots.push({ x, z, h, k, c, s, vx: rnd(-55, 55), vz: rnd(-55, 55), vh: rnd(30, 130), g: 220, life: rnd(0.4, 0.9), a: 0.9, ...o });
    const fly = (a, b, life, k, c, s, o = {}) =>
      spark(a[0], a[1], a[2], k, c, s, { vx: (b[0] - a[0]) / life, vz: (b[1] - a[1]) / life, vh: (b[2] - a[2]) / life, g: 0, life, ...o });
    const enemy = () => rgb(T.enemy);
    const bugBurst = (u) => {
      const c = enemy();
      for (let i = 0; i < 3; i++) spark(u.x, u.z, rnd(4, 12), Math.random() < 0.5 ? 1 : 2, c, rnd(6, 9), { g: -20, vh: rnd(20, 70), life: rnd(0.5, 1.1), a: 0.85 });
    };
    const scriptBurst = (u) => {
      for (let i = 0; i < 2; i++) spark(u.x, u.z, rnd(6, 18), 0, COL.paper, rnd(2.5, 5));
    };
    const say = (x, z, text, o = {}) => words.push({ x, z, h: 60, text, col: '#f0d9ae', t: 0, max: 1.5, ...o });
    const ring = (x, z, r, col) => rings.push({ x, z, r, col, t: 0, max: 0.6 });

    // ============================================================ the boss
    let boss = null;
    const beams = [];
    function setBoss(i) {
      if (boss) scrap(boss.g);
      const g = new THREE.Group();
      scene.add(g);
      const body = new THREE.Group();
      g.add(body);
      const k = {
        group(parent = body) {
          const e = new THREE.Group();
          parent.add(e);
          return e;
        },
        part(fn, parent = body, kind) {
          const b = new Build();
          fn(b);
          if (kind !== 'beam') return mesh(b.done(), solid, parent);
          const m = mat(
            `attribute vec4 tone; varying vec3 vC; void main(){ vC = tone.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
            `varying vec3 vC; uniform float uA; void main(){ gl_FragColor = vec4(vC * uA, 1.); }`,
            { uniforms: { uA: { value: 0 } }, set: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } },
          );
          const e = mesh(b.done(), m, parent);
          e.renderOrder = 6;
          return e;
        },
        screen(w, h, W, H, bulge = 0, parent = body) {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const tex = canvasTex(c);
          const geo = new THREE.PlaneGeometry(w, h, bulge ? 12 : 1, bulge ? 8 : 1);
          const q = geo.attributes.position;
          if (bulge) for (let n = 0; n < q.count; n++) q.setZ(n, bulge * (1 - ((q.getX(n) * 2) / w) ** 2) * (1 - ((q.getY(n) * 2) / h) ** 2));
          const m = mat(
            `varying vec2 vU; varying vec3 vP; void main(){ vU = uv; vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
            `varying vec2 vU; varying vec3 vP; uniform sampler2D t; void main(){ vec4 c = texture2D(t, vU); if (c.a < .3) discard; gl_FragColor = vec4(mix(fog(c.rgb, vP), c.rgb, .7), 1.); }`,
            { uniforms: { t: { value: tex } } },
          );
          return { mesh: mesh(geo, m, parent), ctx: c.getContext('2d'), tex };
        },
      };
      boss = { g, body, pose: CT.bosses[i](T, k), down: 0, after: 0, walk: 0, z: 0, size: 1, shown: false };
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(420, 300).rotateX(-Math.PI / 2).translate(0, 1.2, 0), shadow);
      sh.renderOrder = 2;
      g.add(sh);
    }
    const bossAt = (h = 150) => [0, boss.z + 60, h * boss.size * 1.5];
    function drawBoss(dt, still) {
      const b = G.boss;
      const alive = b && b.alive;
      if (alive) {
        boss.z = b.z;
        boss.size = b.size;
        boss.down = 0;
      }
      boss.shown = !!alive || boss.down > 0;
      boss.g.visible = boss.shown && boss.z < 2700;
      if (!boss.g.visible) return;
      const hot = !!alive && G.contact && G.bugs === 0;
      if (!still) {
        boss.walk += dt * (hot ? 2 : 5);
        boss.after = Math.max(0, boss.after - dt / 0.9);
        boss.down = Math.max(0, boss.down - dt);
      }
      const q = alive ? 1 : boss.down / 1.3;
      boss.g.position.set(hot ? Math.sin(time * 31) * 1.6 : 0, 0, -(boss.z + 100));
      boss.g.scale.setScalar(boss.size * 1.5);
      boss.body.position.y = alive ? 0 : -(1 - q) * (1 - q) * 160;
      boss.body.rotation.z = alive ? 0 : (1 - q) * 0.5 + Math.sin(time * 50) * 0.02;
      boss.body.rotation.x = alive ? 0 : (1 - q) * -0.35;
      if (still && boss.posed) return;
      boss.posed = true;
      boss.pose(b || { split: 0 }, {
        t: time,
        dt: still ? 0 : dt,
        hot,
        cast: alive && b.cast > 0 ? clamp(1 - b.cast / CT.WARN, 0.001, 1) : 0,
        after: boss.after,
        walk: boss.walk,
        reboot: G.reboot,
        rebootTime: CT.REBOOT_TIME,
        fake: G.fake,
        count: alive ? b.wait : 0,
      });
    }

    // ============================================================ what the rules say
    let spent = 0;
    let pluck = 0;
    let shotT = 0;
    const EFFECTS = {
      buy({ c, n, l, pct }) {
        const x = wide(c.x);
        const w = WARES[c.type];
        ring(x, 420, 70, TONE.amber);
        for (let i = 0; i < 16; i++) spark(x + rnd(-30, 30), 400 + rnd(-10, 60), 30, 3, COL.amber, rnd(8, 16), { vh: rnd(60, 190) });
        say(
          x,
          420,
          c.type === 'terminal' ? '+1 terminal' : c.type === 'tricore' ? 'Tri-core' : c.type === 'bomb' ? 'Boom' : pct != null ? `${w.what} ${w.does[0]}${pct}%` : `${w.name} ${n}`,
          { h: 112 },
        );
        if (l) ring(wide(G.bx + SLOTS[l.slot].x), SLOTS[l.slot].z, 40, TONE.ice);
      },
      bomb({ z }) {
        shake = 1;
        for (const r of [120, 200, 280]) ring(0, z + 50, r, TONE.amber);
        for (let i = 0; i < 90; i++)
          spark(rnd(-160, 160), z + rnd(-10, 110), rnd(4, 40), i % 3 ? 3 : 0, i % 2 ? COL.amber : COL.red, rnd(14, 46), {
            vx: rnd(-160, 160),
            vz: rnd(-120, 160),
            vh: rnd(90, 330),
            life: rnd(0.4, 1),
          });
      },
      clash: ({ spent: k }) => (spent += k),
      bite: ({ k }) => (spent += k),
      shots() {
        shotT -= CT.DT * Math.min(4, 1 + G.lv.debugger);
        if (shotT > 0) return;
        shotT = 0.11;
        const z = run.front();
        if (z == null) return;
        const s = Math.random() < 0.5 ? -1 : 1;
        fly([s * (HALF - 4), 420, 98], [rnd(-HALF, HALF), z + rnd(4, 60), 8], 0.16, 3, COL.amber, 15, { a: 1 });
      },
      return({ n }) {
        const z = G.zR + run.bugDepth();
        for (let i = 0; i < Math.min(6, n * 2); i++) spark(rnd(-HALF, HALF), z, 8, 3, enemy(), 18, { vh: 60, life: 0.4 });
      },
      broke({ l }) {
        const s = SLOTS[l.slot];
        const x = wide(G.bx + s.x);
        for (let i = 0; i < 12; i++) spark(x, s.z, 14, i % 3 ? 7 : 0, i % 3 ? COL.smoke : COL.amber, i % 3 ? 26 : 5, { vh: rnd(60, 160) });
        say(x, s.z, 'Broken', { h: 34, col: '#ff9d86', max: 1.1 });
      },
      cast({ b }) {
        say(0, boss.z + 60, b.call, { h: 260 * boss.size, col: T.eye, max: CT.WARN + 0.5, big: 1.5 });
      },
      move({ b, text, n, cols }) {
        boss.after = 1;
        say(0, boss.z + 60, text, { h: 200 * boss.size, col: T.eye, max: 2.2, big: 1.15, delay: 0.2 });
        const mid = (run.crowdBack() + G.zB) / 2;
        const M = {
          iloveyou() {
            pluck += n;
            for (let i = 0; i < 26; i++) fly(bossAt(110), [rnd(-HALF, HALF), rnd(run.crowdBack(), G.zB), 14], rnd(0.35, 0.8), 6, [1, 0.93, 0.94], 26);
          },
          mirai() {
            for (let i = 0; i < 14; i++) ring(wide(G.bx) + rnd(-90, 90), rnd(-30, 40), 50, T.enemy);
          },
          zeus() {
            bolts.push({ a: bossAt(170), b: [wide(G.bx), 20, 20], t: 0 }, { a: bossAt(170), b: [rnd(-150, 150), GATE_Z, 30], t: 0 });
            shake = 0.6;
            for (let i = 0; i < 34; i++) fly([wide(G.bx) + rnd(-80, 80), rnd(-20, 60), rnd(10, 40)], bossAt(150), rnd(0.6, 1.3), 5, rgb('#f2cf6b'), rnd(12, 20), { a: 1 });
          },
          melissa() {
            for (let i = 0; i < 50; i++) fly(bossAt(120), [rnd(-HALF, HALF), G.zR + run.bugDepth() - rnd(0, 40), 6], rnd(0.4, 0.9), 6, [0.96, 0.9, 1], 24);
          },
          chernobyl() {
            shake = 0.7;
            for (const s of [-1, 1]) bolts.push({ a: bossAt(120), b: [s * HALF, GATE_Z, 70], t: 0 });
            for (let i = 0; i < 60; i++)
              spark(rnd(-HALF, HALF), GATE_Z + rnd(-8, 8), rnd(4, 60), i % 2 ? 3 : 0, i % 2 ? COL.ice : [0.5, 0.6, 0.6], rnd(10, 22), { vh: rnd(-10, 60) });
          },
          wannacry() {
            for (const c of cols) {
              bolts.push({ a: bossAt(150), b: [wide(c.x), 420, 50], t: 0 });
              ring(wide(c.x), 420, 80, T.enemy);
              say(wide(c.x), 430, 'Encrypted', { h: 92, col: '#ff9d86' });
            }
          },
          blaster() {
            shake = 0.8;
            for (let i = 0; i < 24; i++) fly(bossAt(70), [wide(G.bx) + rnd(-70, 70), rnd(-30, 40), 10], rnd(0.25, 0.45), 3, enemy(), 40);
          },
          michelangelo() {
            shake = 0.6;
            for (const c of cols) {
              for (let i = 0; i < 40; i++)
                spark(wide(c.x) + rnd(-44, 44), 420 + rnd(-20, 60), rnd(6, 60), 7, [0.8, 0.78, 0.84], rnd(18, 40), { vh: rnd(-10, 70), g: 10, life: rnd(0.7, 1.5) });
              say(wide(c.x), 430, '−1 level', { h: 92, col: '#ff9d86' });
            }
          },
          stuxnet() {
            ring(wide(G.bx), 10, 130, T.enemy);
          },
          morris() {
            shake = 0.7;
            for (let i = 0; i < 60; i++) spark(rnd(-120, 120), boss.z + rnd(0, 90), rnd(10, 160), i % 2 ? 3 : 0, enemy(), rnd(10, 30), { vx: rnd(-150, 150), vh: rnd(40, 220) });
          },
        };
        if (mid === mid && M[b.id]) M[b.id]();
      },
      bossdown({ b, got }) {
        boss.down = 1.3;
        shake = 1;
        const [x, z, h] = bossAt(110);
        for (const r of [160, 260, 360]) ring(x, z, r, T.enemy);
        for (let i = 0; i < 150; i++)
          spark(x + rnd(-120, 120), z + rnd(-40, 60), rnd(10, h * 1.5), [3, 1, 2, 0][i % 4], i % 3 ? enemy() : COL.paper, rnd(10, 34), {
            vx: rnd(-200, 200),
            vz: rnd(-160, 160),
            vh: rnd(60, 360),
            life: rnd(0.6, 1.5),
          });
        say(0, z, `${b.name} deleted`, { h: 200 * boss.size, col: '#fff4da', max: 2.4, big: 1.5 });
        if (got) {
          say(0, z, `${got} bits returned`, { h: 130 * boss.size, max: 2.4, delay: 0.3 });
          for (let i = 0; i < 40; i++) fly([x, z, h], [wide(G.bx) + rnd(-80, 80), rnd(-20, 60), 10], rnd(0.6, 1.3), 5, rgb('#f2cf6b'), 16, { a: 1 });
        }
      },
      wave() {
        if (G.cfg.look !== api.room) {
          setRoom(G.cfg.look);
          api.wipe = 1;
        }
      },
    };
    api.event = (name, data) => EFFECTS[name] && EFFECTS[name](data);

    // ============================================================ keeping the crowds in step
    function follow(dt, snap) {
      // A boss's bugs and the ones that fell: the horde loses whoever stands in front.
      if (G.bugs < bugs.n) bugs.kill(bugs.n - G.bugs, bugBurst);
      for (let i = 0; bugs.n < G.bugs && i < (snap ? 1e5 : 60); i++) bugs.add(rnd(-HALF, HALF), G.zR + run.bugDepth());
      const up = G.zB >= GATE_Z + 8;
      let fresh = 0;
      let cx = 0;
      let cz = GATE_Z + 6;
      for (const c of G.copies) {
        fresh += c.n;
        if (c.age < 0.12) cx = wide(c.x);
      }
      if (!G.copies.length && !up) cz = run.crowdBack();
      const space = G.zB - (GATE_Z + 8);
      const rows = Math.max(1, Math.ceil(G.crowd / COLS));
      const shown = Math.min(rows, up ? clamp(Math.floor(space / 5.5), 1, api.rows) : 40);
      gap += (clamp(up ? space / shown : SPZ, 4.5, SPZ) - gap) * (snap ? 1 : Math.min(1, dt * 3));
      if (pluck) crowd.pluck(Math.min(pluck, crowd.n), (u) => Math.random() < 0.5 && spark(u.x, u.z, 26, 4, enemy(), 20, { vx: 0, vz: 0, vh: 60, g: 0, life: 0.9 }));
      if (spent) crowd.kill(Math.min(spent, 60, crowd.n), scriptBurst);
      pluck = spent = 0;
      const want = Math.min(G.crowd, shown * COLS) + Math.min(fresh, 700);
      if (crowd.n > want + 3) crowd.drop(Math.min(crowd.n - want, snap ? 1e4 : 40));
      for (let k = 0; crowd.n < want && k < (snap ? 1e4 : 90); k++) crowd.add(cx + rnd(-30, 30), cz + rnd(-8, 12));
      if (snap) {
        bugs.snap(G.zR, SPZ);
        crowd.snap(G.zB, gap);
      }
      bugs.move(dt, time, G.zR, SPZ, 110, G.contact && G.bugs > 0);
      crowd.move(dt, time, G.zB, gap, 330, G.contact);
    }

    // ============================================================ words, drawn flat so they stay sharp
    const V3 = (x, y, z) => new THREE.Vector3(x, y, -z);
    const eyeAt = new THREE.Vector3();
    const at = (x, y, z) => {
      const p = V3(x, y, z);
      const d = p.distanceTo(eyeAt);
      p.project(cam);
      return [((p.x + 1) / 2) * vw, ((1 - p.y) / 2) * vh, d];
    };
    const px = (d) => vh / 2 / Math.tan((cam.fov * Math.PI) / 360) / d; // pixels a unit at distance d
    const cards = new Map();
    /** Numbers in lit dots, kept so that each is only drawn once. */
    function dotSign(text, cell, col, off) {
      const key = text + cell + col;
      if (cards.has(key)) return cards.get(key);
      const c = document.createElement('canvas');
      c.width = Math.ceil((text.length * 6 - 1) * cell + 4);
      c.height = Math.ceil(7 * cell + 4);
      const q = c.getContext('2d');
      [...text].forEach((ch, i) =>
        (CT.DOTS[ch] || CT.DOTS['?']).forEach((v, a) => {
          for (let b = 0; b < 7; b++) {
            const on = v & (1 << b);
            if (!on && !off) continue;
            q.fillStyle = on ? col : off;
            q.beginPath();
            q.arc(2 + (i * 6 + a + 0.5) * cell, 2 + (b + 0.5) * cell, cell * (on ? 0.47 : 0.3), 0, 7);
            q.fill();
          }
        }),
      );
      if (cards.size > 400) cards.clear();
      cards.set(key, c);
      return c;
    }
    function drawSigns(dt, state) {
      const c = ctx;
      const r = signs.width / vw;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, signs.width, signs.height);
      c.setTransform(r, 0, 0, r, 0, 0);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const put = (img, x, y, k = 1) => c.drawImage(img, x - (img.width / r / 2) * k, y - (img.height / r / 2) * k, (img.width / r) * k, (img.height / r) * k);
      const ink = `rgba(${rgb(T.fog).map((v) => Math.round(v * 110))},.82)`;
      const glow = (t, x, y, s, col, w = 700) => {
        c.font = `${w} ${s}px ${MONO}`;
        c.lineWidth = s * 0.32;
        c.lineJoin = 'round';
        c.strokeStyle = ink;
        c.strokeText(t, x, y);
        c.fillStyle = col;
        c.fillText(t, x, y);
      };
      // Words on a column sign: smaller until they fit, and left out where they would be too small to read.
      const fit = (t, x, y, s, room, weight, col, least) => {
        const s2 = Math.min(s, room / (t.length * 0.62));
        if (s2 < least) return;
        c.font = `${weight} ${s2}px ${MONO}`;
        c.fillStyle = col;
        c.fillText(t, x, y);
      };
      // the columns: price in dots, what it is, what it does
      for (const q of G.cols) {
        const [x, y, d] = at(wide(q.x), 65, 397);
        const k = px(d);
        if (x < -80 * k || x > vw + 80 * k) continue;
        const st = run.colState(q);
        const w = WARES[q.type];
        const shut = st === 'locked';
        const text = shut ? `${Math.ceil(q.lock)}` : st === 'open' ? String(q.left) : st === 'full' ? 'MAX' : '--';
        const cell = Math.max(1.3, Math.min(3.3, 84 / (text.length * 6)) * k);
        const col = shut ? '#ff7a6c' : st === 'open' ? TONE.amber : '#8b8a78';
        put(dotSign(text, Math.round(cell * r * 4) / 4, col, 'rgba(227,184,120,.09)'), x, y - 12.5 * k, 1 + q.pop * 0.12);
        fit(shut ? 'ENCRYPTED' : w.name.toUpperCase(), x, y + 7.5 * k, Math.max(7.5, 8 * k), 96 * k, 700, shut ? '#ff9d86' : '#e6ece2', 5);
        if (k > 0.7)
          fit(
            shut
              ? 'NO ENTRY'
              : q.type === 'terminal'
                ? '+1 TERMINAL'
                : q.type === 'tricore'
                  ? 'ONE BECOMES ×3'
                  : q.type === 'bomb'
                    ? 'BLAST AT FRONT'
                    : `${w.what.toUpperCase()} ${w.does}`,
            x,
            y + 17.5 * k,
            Math.max(7, 7 * k),
            96 * k,
            600,
            shut ? '#c98' : '#b3c4b8',
            6.4,
          );
        if (q.bought && !['terminal', 'tricore', 'bomb'].includes(q.type)) glow('LV ' + q.bought, x, y - 38 * k, Math.max(9, 9.5 * k), TONE.amber);
      }
      // the fork: how many copies, and how hot it is
      {
        const [x, y, d] = at(0, 84, 380);
        const k = px(d);
        const m = run.mult();
        const img = dotSign('×' + (m < 10 ? m.toFixed(1) : Math.round(m)), Math.round(Math.max(2, 4.3 * k) * r * 2) / 2, '#d9fff2');
        const w = img.width / r + 20 * k;
        const h = img.height / r + 12 * k;
        c.fillStyle = 'rgba(9,20,22,.82)';
        c.fillRect(x - w / 2, y - h / 2, w, h);
        c.strokeStyle = 'rgba(191,234,223,.5)';
        c.lineWidth = 1;
        c.strokeRect(x - w / 2 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
        put(img, x, y);
        c.fillStyle = 'rgba(191,234,223,.2)';
        c.fillRect(x - w / 2, y + h / 2 + 2, w, 4);
        c.fillStyle = mixed(TONE.ice, TONE.amber, G.heat);
        c.fillRect(x - w / 2, y + h / 2 + 2, w * G.heat, 4);
      }
      // the boss
      if (G.boss && G.boss.alive && boss.g.visible) {
        const [x, y0, d] = at(0, 250 * boss.size * 1.5, boss.z + 100);
        const k = px(d);
        const y = Math.max(y0, api.top + 26);
        const w = Math.max(130, 230 * k);
        glow(G.boss.name, x, y - 13, Math.max(12, 15 * k), T.eye);
        c.fillStyle = ink;
        c.fillRect(x - w / 2 - 2, y - 4, w + 4, 10);
        c.fillStyle = T.enemy;
        c.fillRect(x - w / 2, y - 2, (w * G.boss.hp) / G.boss.hpMax, 6);
      }
      // terminals that are not working say why
      if (G.reboot > 0 && Math.floor(time * 3) % 4) {
        const [x, y, d] = at(wide(G.bx), 60, 0);
        glow(`RESTARTING ${Math.ceil(G.reboot)}`, x, y, Math.max(12, 15 * px(d)), '#ffd9a0');
      } else if (G.flood > 0) {
        const [x, y, d] = at(wide(G.bx), 60, 0);
        glow('503 HALF SPEED', x, y, Math.max(11, 13 * px(d)), '#bfe6ff');
      }
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.t += dt;
        if (b.t > 0.34) {
          bolts.splice(i, 1);
          continue;
        }
        const [ax, ay] = at(b.a[0], b.a[2], b.a[1]);
        const [bx, by] = at(b.b[0], b.b[2], b.b[1]);
        c.lineJoin = 'round';
        for (const [w, col] of [
          [9, T.enemy],
          [3, '#fffbe6'],
        ]) {
          c.strokeStyle = col;
          c.globalAlpha = (w > 4 ? 0.45 : 1) * (1 - b.t / 0.34);
          c.lineWidth = w;
          c.beginPath();
          c.moveTo(ax, ay);
          for (let e = 1; e < 9; e++) c.lineTo(ax + ((bx - ax) * e) / 9 + rnd(-16, 16), ay + ((by - ay) * e) / 9 + rnd(-10, 10));
          c.lineTo(bx, by);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const e = rings[i];
        e.t += dt;
        if (e.t > e.max) {
          rings.splice(i, 1);
          continue;
        }
        const [x, y, d] = at(e.x, 1, e.z);
        const q = e.t / e.max;
        const k = px(d) * e.r * (0.25 + q);
        c.globalAlpha = (1 - q) * 0.8;
        c.strokeStyle = e.col;
        c.lineWidth = 2.5;
        c.beginPath();
        c.ellipse(x, y, k, k * (api.low ? 0.24 : 0.5), 0, 0, 7);
        c.stroke();
        c.globalAlpha = 1;
      }
      for (let i = words.length - 1; i >= 0; i--) {
        const w = words[i];
        if (w.delay > 0) {
          w.delay -= dt;
          continue;
        }
        w.t += dt;
        if (w.t > w.max) {
          words.splice(i, 1);
          continue;
        }
        const [x, y, d] = at(w.x, w.h + w.t * 16, w.z);
        const s = clamp(15 * px(d) * (w.big || 1), 12, 30);
        c.globalAlpha = clamp(Math.min(w.t / 0.12, (w.max - w.t) / 0.4), 0, 1);
        c.font = `700 ${s}px ${MONO}`;
        const half = Math.min(vw / 2, c.measureText(w.text).width / 2 + 10);
        glow(w.text, clamp(x, half, vw - half), Math.max(y, api.top + 60), s, w.col);
        c.globalAlpha = 1;
      }
      const b = G.banner;
      if (b && state !== 'demo') {
        const life = b.bad ? 3.4 : 2.4;
        c.globalAlpha = clamp(Math.min(b.t / 0.25, (life - b.t) / 0.4), 0, 1);
        const s = clamp(vw / 34, 17, 32);
        const y = api.top + (vh - api.top) * 0.2;
        c.font = `500 ${clamp(s * 0.5, 11, 16)}px ${MONO}`;
        const lines = wrap(b.sub, Math.min(vw - 40, 720));
        const hh = s * 1.75 + lines.length * s * 0.72;
        c.fillStyle = ink;
        c.fillRect(0, y - s * 0.9, vw, hh);
        c.fillStyle = b.bad ? T.enemy : TONE.ice;
        c.fillRect(0, y - s * 0.9, vw, 2);
        c.fillRect(0, y - s * 0.9 + hh - 2, vw, 2);
        c.font = `700 ${s}px ${MONO}`;
        c.fillStyle = '#fff8ea';
        c.fillText(b.text, vw / 2, y);
        c.font = `500 ${clamp(s * 0.5, 11, 16)}px ${MONO}`;
        c.fillStyle = b.bad ? T.eye : '#c6d6cc';
        lines.forEach((t, i) => c.fillText(t, vw / 2, y + s * (1 + i * 0.72)));
        c.globalAlpha = 1;
      }
      if (state === 'play' && G.t < 7 && !b) {
        const [x, y] = at(wide(G.bx), 0, -95);
        glow('MOVE LEFT AND RIGHT TO AIM', clamp(x, 130, vw - 130), Math.min(y, vh - 18), 12.5, '#e3eee4', 600);
      }
      if (G.over === 'lose' && state !== 'demo') {
        c.fillStyle = `rgba(${rgb(T.shellDark).map((v) => Math.round(v * 200))},${clamp(api.ended / 1.1, 0, 0.62)})`;
        c.fillRect(0, 0, vw, vh);
      }
      if (api.wipe > 0) {
        api.wipe = Math.max(0, api.wipe - dt * 1.6);
        c.globalAlpha = api.wipe;
        c.fillStyle = T.fog;
        c.fillRect(0, 0, vw, vh);
        c.globalAlpha = 1;
      }
    }
    const mixed = (a, b, t) => `rgb(${mix(a, b, t).map((v) => Math.round(v * 255))})`;
    /** Break words over lines no wider than w, in the font that is set. */
    function wrap(t, w) {
      const out = [''];
      for (const word of t.split(' ')) {
        const next = (out[out.length - 1] + ' ' + word).trim();
        if (ctx.measureText(next).width > w && out[out.length - 1]) out.push(word);
        else out[out.length - 1] = next;
      }
      return out;
    }

    // ============================================================ glow, for machines that can afford it
    let post = null;
    function makePost() {
      const tri = new THREE.BufferGeometry();
      tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
      const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const s = new THREE.Scene();
      const m = mesh(tri, solid, s);
      const sh = (f, u) =>
        new THREE.ShaderMaterial({
          depthTest: false,
          depthWrite: false,
          uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])),
          vertexShader: 'varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
          fragmentShader: 'varying vec2 v; ' + f,
        });
      const rt = (o) => new THREE.WebGLRenderTarget(4, 4, o);
      post = {
        rt: rt({ samples: 4, stencilBuffer: true }), // with a stencil the depth buffer has 24 bits, not 16
        a: rt(),
        b: rt(),
        pick: sh(
          'uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += texture2D(t, v + p * vec2(i < 2 ? -1. : 1., i == 0 || i == 2 ? -1. : 1.)).rgb; c *= .25; float l = max(c.r, max(c.g, c.b)), s = l - min(c.r, min(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.7, 1.1, l + s * .5) * (.16 + clamp(s, 0., .7)), 1.); }',
          { t: null, p: new THREE.Vector2() },
        ),
        blur: sh(
          'uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = texture2D(t, v).rgb * .204; c += (texture2D(t, v + p * 1.41).rgb + texture2D(t, v - p * 1.41).rgb) * .304; c += (texture2D(t, v + p * 3.29).rgb + texture2D(t, v - p * 3.29).rgb) * .094; gl_FragColor = vec4(c, 1.); }',
          { t: null, p: new THREE.Vector2() },
        ),
        mix: sh('uniform sampler2D t, b; void main(){ gl_FragColor = vec4(texture2D(t, v).rgb + texture2D(b, v).rgb * .85, 1.); }', { t: null, b: null }),
        go(mt, to) {
          m.material = mt;
          ren.setRenderTarget(to);
          ren.render(s, c);
        },
        size(w, h) {
          this.rt.setSize(w, h);
          this.w = Math.max(2, w >> 2);
          this.h = Math.max(2, h >> 2);
          this.a.setSize(this.w, this.h);
          this.b.setSize(this.w, this.h);
          this.pick.uniforms.p.value.set(1 / w, 1 / h);
        },
      };
      post.size(Math.round(vw * ratio), Math.round(vh * ratio));
    }
    function render() {
      if (api.tier < 2) {
        ren.setRenderTarget(null);
        ren.render(scene, cam);
        return;
      }
      if (!post) makePost();
      const p = post;
      ren.setRenderTarget(p.rt);
      ren.render(scene, cam);
      p.pick.uniforms.t.value = p.rt.texture;
      p.go(p.pick, p.a);
      for (const r of [1, 2.2]) {
        p.blur.uniforms.t.value = p.a.texture;
        p.blur.uniforms.p.value.set(r / p.w, 0);
        p.go(p.blur, p.b);
        p.blur.uniforms.t.value = p.b.texture;
        p.blur.uniforms.p.value.set(0, r / p.h);
        p.go(p.blur, p.a);
      }
      p.mix.uniforms.t.value = p.rt.texture;
      p.mix.uniforms.b.value = p.a.texture;
      p.go(p.mix, null);
    }

    // ============================================================ the camera
    let tilt = 0; // 0 high, 1 low: it swings between the two
    const look3 = new THREE.Vector3();
    api.top = 0; // pixels at the top that the bar covers
    function frame(dt) {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      const r = Math.min(window.devicePixelRatio || 1, 2) * api.scale;
      if (w !== vw || h !== vh || r !== ratio) {
        vw = w;
        vh = h;
        ratio = r;
        ren.setPixelRatio(r);
        ren.setSize(w, h, false);
        if (post) post.size(Math.round(w * r), Math.round(h * r));
        const s = Math.min(window.devicePixelRatio || 1, 2);
        signs.width = Math.round(w * s);
        signs.height = Math.round(h * s);
      }
      const a = vw / vh;
      const tall = clamp((1.45 - a) / 0.95, 0, 1);
      tilt += clamp((api.low ? 1 : 0) - tilt, -dt * 2.2, dt * 2.2);
      const e = tilt * tilt * (3 - 2 * tilt);
      const L = (p, q) => p + (q - p) * e;
      cam.aspect = a;
      cam.fov = 36 + tall * 17;
      const y = L(590, 300) + tall * 160;
      const back = L(660, 640) - tall * 40;
      const to = L(455, 520) + tall * 40;
      shake = Math.max(0, shake - dt * 2.4);
      const q = shake * shake * 9;
      cam.position.set(camX + rnd(-q, q), y + rnd(-q, q), back);
      cam.lookAt(look3.set(camX, L(0, 20), -to));
      if (api.pose) {
        cam.fov = api.pose.fov;
        cam.position.set(...api.pose.at);
        cam.lookAt(look3.set(...api.pose.to));
      }
      const drop = api.top * 0.5; // the bar takes room at the top, so the picture moves down a little
      if (api.shift || drop) cam.setViewOffset(vw, vh, -vw * api.shift, -drop, vw, vh);
      else cam.clearViewOffset();
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      eyeAt.copy(cam.position);
      const f = cam.getWorldDirection(new THREE.Vector3());
      const D = V3(camX, 10, 0).sub(cam.position).dot(f);
      halfW = D * Math.tan((cam.fov * Math.PI) / 360) * a;
      pan = clamp(1 - (halfW - 80) / wide(G.court - 24), 0.1, 0.86);
      bits.uniforms.uPx.value = (vh * ratio) / 2 / Math.tan((cam.fov * Math.PI) / 360);
      // where the horizon is, for the sky
      const s = base.sky.material.uniforms;
      s.uH.value = Math.tan(Math.atan2(y - L(0, 20), back + to)) / Math.tan((cam.fov * Math.PI) / 360) - (2 * drop) / vh;
      s.uAsp.value = a;
      base.sky.visible = s.uH.value < 1;
    }
    api.aim = (clientX) => {
      const r = canvas.getBoundingClientRect();
      const n = ((clientX - r.left) / r.width - api.shift) * 2 - 1;
      return rule((n * halfW) / (1 - pan));
    };
    /** Where a place across the lane is on the page (for the tests). */
    api.pageX = (x) => {
      const r = canvas.getBoundingClientRect();
      return r.left + r.width * (((wide(x) * (1 - pan)) / halfW + 1) / 2 + api.shift);
    };

    // ============================================================ a frame
    api.load = (next) => {
      run = next;
      G = run.G;
      setRoom(G.cfg.look);
      setCourt();
      bugs.clear();
      crowd.clear();
      dots.length = words.length = rings.length = bolts.length = 0;
      spent = pluck = shake = 0;
      boss.down = boss.after = 0;
      boss.posed = false;
      api.wipe = 0;
      api.ended = 0;
      gap = SPZ;
      for (const f of [bugs, crowd]) f.clear();
      frame(0);
      camX = wide(G.bx) * pan;
      follow(0.001, true);
    };

    let slow = 0;
    let seen = 0;
    api.draw = (dt, state) => {
      if (!G) return;
      const still = state === 'paused';
      const d = still ? 0 : Math.min(dt, 0.05);
      time += d;
      U.uT.value = time;
      frame(dt);
      camX += (wide(G.bx) * pan - camX) * Math.min(1, dt * 8);
      if (G.over) api.ended += d;
      if (!still) follow(d, false);
      const back = crowd.n ? Math.max(GATE_Z, G.zB - gap * crowd.longest()) : 1;
      U.uFront.value.set(G.bugs ? G.zR : 1, G.bugs ? G.zR + SPZ * bugs.longest() : 0, crowd.n ? G.zB : 0, back);
      U.uCharge.value = G.heat;

      for (const k in P) P[k].n = 0;
      bugs.draw(P.bug, P.farBug, api.tier < 2 ? 430 : 900);
      crowd.draw(P.script, P.farScript, api.tier < 2 ? 0 : 760);
      for (const s of G.runners) P.script.put(wide(s.x), s.z, (s.x * 0.013 + 9) % 1, 1.12 * BIG, 0, 0, 1, 0.8);
      const off = G.reboot > 0;
      for (const l of G.terms) {
        const s = SLOTS[l.slot];
        const x = wide(G.bx + s.x);
        const shut = l.down > 0 || off;
        const turn = l.spin > 0 ? (3 - l.spin) * (3 - l.spin) * 9 : l.down > 0 ? 0.5 + l.slot : Math.sin(time * 1.3 + l.slot) * 0.03;
        (l.kind === 'tri' ? P.tri : P.term).put(
          x,
          s.z - l.flash * 40,
          0.5,
          1.16 + l.pop * 0.35 + l.flash * 0.5,
          off && l.pop <= 0 ? Math.abs(Math.sin(time * 20 + l.slot)) : 0,
          0,
          l.down > 0 ? 0.35 : shut ? 0.6 : 1,
          turn,
        );
        if (still) continue;
        if (l.flash > 0.12) spark(x, s.z + 12, 18, 3, COL.ice, 26, { vx: 0, vz: 30, vh: 6, g: 0, life: 0.16, a: 0.5 });
        if (l.down > 0 && Math.random() < dt * 5) spark(x, s.z, 24, 7, COL.smoke, rnd(20, 34), { vx: 4, vz: 0, vh: rnd(30, 60), g: -8, life: 1.1, a: 0.6 });
        if (l.spin > 0 && Math.random() < dt * 30) spark(x, s.z, 16, 3, COL.amber, 10, { vx: rnd(-150, 150), vz: rnd(-150, 150) });
      }
      P.term.dim.value = P.tri.dim.value = off ? (Math.sin(time * 34) > 0.7 ? 0.7 : 0.06) : G.flood > 0 ? 0.45 + 0.4 * Math.random() : 1;
      if (G.lv.debugger) for (const s of [-1, 1]) P.gun.put(s * (HALF + 3), 390, 0.5, 0.86, 75, 0, 1, s * 0.12 + Math.sin(time * 2 + s) * 0.3);
      for (const c of G.cols)
        if (c.lock > 0)
          P.lock.put(wide(c.x), 470, 0.5, 1.7 * Math.min(1, (CT.LOCK_TIME - c.lock) * 5, c.lock * 5) + 0.01, 46 + Math.sin(time * 3) * 4, 0, 1, Math.sin(time * 1.6) * 0.4);
      for (const k in P) P[k].flush();

      if (!still) {
        if (G.contact)
          for (let i = 0; i < 2; i++)
            if (Math.random() < dt * 40)
              spark(rnd(-HALF + 8, HALF - 8), G.zB + rnd(-8, 8), rnd(6, 18), 3, Math.random() < 0.5 ? enemy() : COL.paper, rnd(12, 26), { life: 0.14, vh: 10, a: 0.55 });
        for (const c of G.copies) if (c.age < 0.05) spark(wide(c.x), GATE_Z + 4, 20, 3, COL.ice, 60, { vx: 0, vz: 0, vh: 0, g: 0, life: 0.16, a: 0.16 });
        // junk traffic, all the way from the boss
        if (G.flood > 0)
          for (let i = 0; i < 4; i++)
            if (Math.random() < dt * 60)
              fly([rnd(-160, 160), rnd(500, 800), rnd(60, 200)], [wide(G.bx) + rnd(-90, 90), rnd(-40, 40), 10], rnd(0.3, 0.5), Math.random() < 0.5 ? 1 : 2, enemy(), 14, { a: 1 });
        for (let i = dots.length - 1; i >= 0; i--) {
          const e = dots[i];
          e.life -= d;
          if (e.life <= 0) {
            dots[i] = dots[dots.length - 1];
            dots.pop();
            continue;
          }
          e.x += e.vx * d;
          e.z += e.vz * d;
          e.h += e.vh * d;
          e.vh -= e.g * d;
          if (e.h < 1) {
            e.h = 1;
            e.vh = 0;
            e.vx *= 0.8;
            e.vz *= 0.8;
          }
        }
        for (const fn of anims) fn(time, d);
      }
      const A = dg.attributes;
      dots.forEach((e, i) => {
        A.position.array.set([e.x, e.h, -e.z], i * 3);
        A.tone.array.set([e.c[0], e.c[1], e.c[2], e.a * Math.min(1, e.life * 4)], i * 4);
        A.look.array.set([e.s, e.k], i * 2);
      });
      dg.setDrawRange(0, dots.length);
      for (const k in A) A[k].needsUpdate = true;

      drawBoss(d, still);
      render();
      drawSigns(d, state);
      api.counts = [crowd.n, bugs.n, G.crowd, G.bugs];

      // A slow machine: first drop the glow, then the sharpness, then some of the back rows.
      if (dt < 0.3 && !api.lock) {
        slow = slow * 0.94 + dt * 0.06;
        if (++seen > 45 && slow > 1 / 34) {
          if (api.tier > 1) api.tier = 1;
          else if (api.scale > 0.5) api.scale = Math.max(0.5, api.scale - 0.1);
          else if (slow > 1 / 26) api.rows = 40;
          seen = 0;
        }
      }
    };
    api.guts = { ren, scene, cam, P, U, bossOf: () => boss };
    canvas.addEventListener('webglcontextlost', () => api.onlost?.(), { signal: dead.signal });
    api.stop = () => {
      dead.abort();
      for (const g of [room, court, boss && boss.g, base, ...Object.values(P).map((p) => p.g)]) scrap(g);
      for (const m of [solid, walker, blob, bits, shadow]) m.dispose();
      dg.dispose();
      shadowTex.dispose();
      if (post) for (const k of ['rt', 'a', 'b', 'pick', 'blur', 'mix']) post[k].dispose();
      ren.dispose();
      ren.forceContextLoss();
    };
    return api;
  };

  // Dot letters for prices and the fork: five columns each, lowest bit at the top.
  CT.DOTS = {
    ' ': [0, 0, 0, 0, 0],
    '×': [0x22, 0x14, 8, 0x14, 0x22],
    '.': [0, 0x60, 0x60, 0, 0],
    '-': [8, 8, 8, 8, 8],
    '?': [2, 1, 0x51, 9, 6],
    0: [0x3e, 0x51, 0x49, 0x45, 0x3e],
    1: [0, 0x42, 0x7f, 0x40, 0],
    2: [0x42, 0x61, 0x51, 0x49, 0x46],
    3: [0x21, 0x41, 0x45, 0x4b, 0x31],
    4: [0x18, 0x14, 0x12, 0x7f, 0x10],
    5: [0x27, 0x45, 0x45, 0x45, 0x39],
    6: [0x3c, 0x4a, 0x49, 0x49, 0x30],
    7: [1, 0x71, 9, 5, 3],
    8: [0x36, 0x49, 0x49, 0x49, 0x36],
    9: [6, 0x49, 0x49, 0x29, 0x1e],
    A: [0x7e, 0x11, 0x11, 0x11, 0x7e],
    M: [0x7f, 2, 0x0c, 2, 0x7f],
    X: [0x63, 0x14, 8, 0x14, 0x63],
  };
})();
