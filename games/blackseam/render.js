// Blackseam renderer: draws the rules' world with WebGL (Three.js), seen from the player's eyes.
//
//   const view = BS.makeRenderer(THREE, canvas)      throws if there is no WebGL: check first
//   view.setLevel(sim)                                build and light a level
//   view.event(e)                                     show one of sim.events' { n: 'fx' } entries
//   view.frame(sim, { alpha, dt, gun, sway })         draw; alpha is how far we are between two tics
//   view.setLook('lamp' | 'crunch'), view.resize()
//
// Two looks. Lamplight: about 400 rows, full colour, glow, and the painted shading of the textures read as relief.
// Crunch: about 200 rows, squeezed into the game's own 256 colours with a dither, for slow PCs and old hands.
// The light of lamps and slag is worked out once per level (world.js); the cap lamp, shots and blasts are added live.
// Drawing space is x right, y up, z down the map, so a map point (x, y, z) is drawn at (x, z, y).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rnd = Math.random;
  const DL = 6; // moving lights drawn at once
  const LOOKS = {
    lamp: { rows: 400, bump: 1, bloom: 0.7, palette: 0 },
    crunch: { rows: 200, bump: 0, bloom: 0.25, palette: 1 },
  };
  const FOV = 72;
  const GUN_FOV = 54;

  BS.makeRenderer = function makeRenderer(THREE, canvas) {
    const art = BS.art;
    const { PAL, EMISSIVE_FROM } = art;
    const built = art.build();
    const S = BS.sprites.build();

    // ================================================================ textures: one stack of 64 x 64 layers
    const layers = [];
    const layerOf = {};
    const addLayer = (name, px) => {
      layerOf[name] = layers.length;
      layers.push(px);
    };
    for (let i = 1; i <= 16; i++) addLayer(`w${i}`, built.walls[i]);
    for (let i = 1; i <= 10; i++) addLayer(`f${i}`, built.flats[i]);
    for (let i = 0; i < 4; i++) addLayer(`slag${i}`, built.flatFrames[6][i]);
    for (let i = 0; i < 4; i++) addLayer(`sludge${i}`, built.flatFrames[7][i]);
    for (const [name, px] of Object.entries(BS.paintSkins())) addLayer(name, px);
    const glows = {}; // machines say pixel by pixel what shines
    for (const [name, m] of Object.entries(BS.paintMachines())) {
      glows[layers.length] = m.glow;
      addLayer(name, m.px);
    }
    const texData = new Uint8Array(layers.length * 4096 * 4);
    layers.forEach((px, l) => {
      for (let i = 0; i < 4096; i++) {
        const o = (l * 4096 + i) * 4;
        const p = px[i];
        texData[o] = PAL[p * 3];
        texData[o + 1] = PAL[p * 3 + 1];
        texData[o + 2] = PAL[p * 3 + 2];
        texData[o + 3] = glows[l] ? glows[l][i] : p >= EMISSIVE_FROM ? (l === layerOf.w6 ? 60 : l >= layerOf.slag0 && l <= layerOf.sludge3 ? 190 : 255) : 0; // these colours shine by themselves, ore only a little
      }
    });
    const texArray = new THREE.DataArrayTexture(texData, 64, 64, layers.length);
    texArray.format = THREE.RGBAFormat;
    texArray.magFilter = THREE.NearestFilter;
    texArray.minFilter = THREE.NearestMipmapLinearFilter;
    texArray.wrapS = texArray.wrapT = THREE.RepeatWrapping;
    texArray.generateMipmaps = true;
    texArray.needsUpdate = true;

    // ================================================================ the surface shader
    const G = {
      tex: { value: texArray }, beltLay: { value: layerOf.belt }, lmap: { value: null }, time: { value: 0 }, px: { value: 300 },
      slagCol: { value: new THREE.Vector3(1, 0.36, 0.07) }, slagFrame: { value: 0 }, sludgeFrame: { value: 0 }, slagPulse: { value: 1 },
      dlPos: { value: Array.from({ length: DL }, () => new THREE.Vector4(0, -99, 0, 1)) }, dlCol: { value: Array.from({ length: DL }, () => new THREE.Vector3()) },
      lampPos: { value: new THREE.Vector3() }, lampDir: { value: new THREE.Vector3(0, 0, 1) }, bump: { value: 1 },
      fogCol: { value: new THREE.Vector3(0.006, 0.009, 0.018) }, fogK: { value: 0.04 },
    };
    const VS = /* glsl */ `
      in float lay;
      #ifdef LM
        in vec2 luv; out vec2 vLuv;
      #endif
      #ifdef VL
        in vec4 vlit; out vec4 vLit;
      #endif
      out vec2 vUv; out vec3 vPos; out vec3 vN; flat out float vLay;
      void main() {
        vUv = uv; vLay = lay;
        #ifdef LM
          vLuv = luv;
        #endif
        #ifdef VL
          vLit = vlit;
        #endif
        vec4 w = modelMatrix * vec4(position, 1.0);
        vPos = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
    const FS = /* glsl */ `
      precision highp float; precision highp sampler2DArray;
      uniform sampler2DArray tex; uniform float time, beltLay, slagFrame, sludgeFrame, slagPulse, bump, fogK;
      uniform vec3 slagCol, fogCol, lampPos, lampDir; uniform vec4 dlPos[${DL}]; uniform vec3 dlCol[${DL}];
      uniform vec4 objLight; uniform vec3 glow; uniform float shine;
      #ifdef LM
        uniform sampler2D lmap; in vec2 vLuv;
      #endif
      #ifdef VL
        in vec4 vLit;
      #endif
      in vec2 vUv; in vec3 vPos; in vec3 vN; flat in float vLay;
      out vec4 outCol;
      float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
      void main() {
        float lay = vLay; vec2 uv = vUv;
        // slag and sludge creep along in whole texels, so they stay pixel art
        // a running belt says how fast in its layer number: -3 is standing still
        if (lay < -2.5) { uv.x -= floor((-3.0 - lay) * time * 64.0) / 64.0; lay = beltLay; }
        else if (lay < -1.5) { lay = sludgeFrame; uv = vPos.xz * 0.5 + floor(vec2(sin(time * 0.3) * 9.0, time * 1.5)) / 64.0; }
        else if (lay < 0.0) { lay = slagFrame; uv = vPos.xz * 0.5 + floor(vec2(time * 3.0, sin(time * 0.35) * 14.0)) / 64.0; }
        vec4 t = texture(tex, vec3(uv, lay));
        vec3 alb = pow(t.rgb, vec3(2.2));
        vec3 n = normalize(vN);
        vec3 bn = n;
        if (bump > 0.0) {
          // read the painted shading as relief: compare with the texel to the right and the one below
          float h0 = lum(t.rgb), hx = lum(texture(tex, vec3(uv + vec2(1.0 / 64.0, 0.0), lay)).rgb), hy = lum(texture(tex, vec3(uv + vec2(0.0, 1.0 / 64.0), lay)).rgb);
          vec3 dpx = dFdx(vPos), dpy = dFdy(vPos); vec2 dux = dFdx(vUv), duy = dFdy(vUv);
          float det = dux.x * duy.y - dux.y * duy.x;
          if (abs(det) > 1e-9) {
            vec3 T = normalize((dpx * duy.y - dpy * dux.y) / det), B = normalize((dpy * dux.x - dpx * duy.x) / det);
            bn = normalize(n - (T * (hx - h0) + B * (hy - h0)) * 1.7 * bump);
          }
        }
        #if defined(LM)
          vec4 L = texture(lmap, vLuv);
        #elif defined(VL)
          vec4 L = vLit;
        #else
          vec4 L = objLight * (0.64 + 0.36 * bn.y + 0.14 * bn.x);
        #endif
        vec3 light = L.rgb + slagCol * L.a * slagPulse;
        for (int i = 0; i < ${DL}; i++) {
          vec3 d = dlPos[i].xyz - vPos; float r = length(d);
          float f = max(0.0, 1.0 - r / dlPos[i].w);
          light += dlCol[i] * max(0.0, dot(bn, d / max(r, 1e-3)) * 0.8 + 0.2) * f * f;
        }
        vec3 ld = lampPos - vPos; float lr = length(ld); ld /= max(lr, 1e-3);
        float cone = smoothstep(0.80, 0.97, dot(-ld, lampDir));
        light += vec3(1.0, 0.86, 0.62) * cone * max(0.0, dot(bn, ld)) * 1.25 / (1.0 + lr * lr * 0.05) * smoothstep(0.0, 0.7, lr);
        vec3 col = alb * light + alb * t.a * 2.2 * shine + glow;
        float far = length(cameraPosition - vPos);
        col = mix(fogCol, col, exp(-far * fogK));
        outCol = vec4(col, 1.0);
      }`;
    const surface = (defines, side = THREE.FrontSide) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, defines, side,
      uniforms: { ...G, objLight: { value: new THREE.Vector4(0.2, 0.2, 0.2, 0) }, glow: { value: new THREE.Vector3() }, shine: { value: 1 } },
    });
    const worldMat = surface({ LM: 1 }, THREE.DoubleSide);
    const stillMat = surface({ VL: 1 }, THREE.DoubleSide);
    const objMat = () => surface({}, THREE.DoubleSide);

    // ================================================================ the scene
    const gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: /[?&]debug\b/.test(location.search) });
    gl.autoClear = false;
    gl.setPixelRatio(1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.03, 80);
    camera.rotation.order = 'YXZ';
    const gunScene = new THREE.Scene();
    const gunCam = new THREE.PerspectiveCamera(GUN_FOV, 16 / 9, 0.01, 4);
    gunCam.rotation.order = 'YXZ';
    gunScene.add(gunCam);
    const models = BS.makeModels(THREE, layerOf);
    const fx = BS.makeEffects(THREE, G);
    scene.add(fx.group);
    const level = new THREE.Group(); // everything that is thrown away with the level
    scene.add(level);

    // the night over the yard: stars, a moon and slow cloud, on a grid so they are chunky
    const sky = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { time: G.time },
      vertexShader: 'out vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `precision highp float; in vec3 d; out vec4 o; uniform float time;
        float hsh(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
        float ns(vec2 q){ vec2 i = floor(q), f = fract(q); f = f*f*(3.0-2.0*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 n = normalize(d); vec2 p = floor(n.xz / (abs(n.y) + 0.35) * 90.0) / 90.0;
          vec3 c = mix(vec3(0.05, 0.05, 0.11), vec3(0.008, 0.012, 0.04), clamp(n.y * 1.3, 0.0, 1.0));
          float s = hsh(p * 90.0); c += step(0.9935, s) * vec3(0.5, 0.6, 0.8) * (0.4 + 0.6 * hsh(p * 90.0 + 3.0));
          float cl = ns(p * 3.0 + vec2(time * 0.01, 0.0)) * 0.6 + ns(p * 7.0 + vec2(time * 0.016, 4.0)) * 0.4;
          c = mix(c, vec3(0.045, 0.05, 0.085), smoothstep(0.5, 0.78, cl));
          vec3 m = normalize(vec3(0.24, 0.92, -0.3)); float k = dot(n, m);
          vec2 q = floor(n.xz * 160.0); c += step(0.9962, k) * vec3(1.9, 2.1, 2.5) * (0.75 + 0.25 * hsh(floor(q / 3.0))) + pow(max(0.0, k), 60.0) * vec3(0.05, 0.07, 0.12);
          o = vec4(c, 1.0);
        }`,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);

    // soft dark discs under things that stand or hover, so that they sit on the ground
    const SHADOWS = 90;
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shadows = new THREE.InstancedMesh(shadowGeo, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: 'out vec2 v; out float k; void main(){ v = uv - 0.5; k = instanceColor.r; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'precision highp float; in vec2 v; in float k; out vec4 o; void main(){ o = vec4(0.0, 0.0, 0.0, smoothstep(0.5, 0.12, length(v)) * k); }',
    }), SHADOWS);
    shadows.setColorAt(0, new THREE.Color(0, 0, 0));
    shadows.frustumCulled = false;
    shadows.renderOrder = 1;
    scene.add(shadows);
    let shadowN = 0;
    const M4 = new THREE.Matrix4();
    const COL = new THREE.Color();
    function shadow(sim, x, z, y, size, k) {
      if (shadowN >= SHADOWS) return;
      const f = sim.floorAt(x, z, y + 0.15);
      const drop = y - f;
      if (drop > 1.6 || drop < -0.3) return;
      const s = size * (1 + drop * 0.5);
      shadows.setMatrixAt(shadowN, M4.makeScale(s, 1, s).setPosition(x, f + 0.006, z));
      shadows.setColorAt(shadowN++, COL.setRGB(k * (1 - drop / 1.6), 0, 0));
    }

    // round glows: shots in flight, keys, lamps' bulbs
    const HALOS = 72;
    const haloGeo = new THREE.BufferGeometry();
    for (const [name, n] of [['position', 3], ['col', 3], ['size', 1]]) haloGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(HALOS * n), n).setUsage(THREE.DynamicDrawUsage));
    const halos = new THREE.Points(haloGeo, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { px: G.px },
      vertexShader: 'in vec3 col; in float size; uniform float px; out vec3 c; void main(){ c = col; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * px / max(0.1, -m.z); gl_Position = projectionMatrix * m; }',
      fragmentShader: 'precision highp float; in vec3 c; out vec4 o; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; o = vec4(c * pow(max(0.0, 1.0 - r), 2.2), 1.0); }',
    }));
    halos.frustumCulled = false;
    halos.renderOrder = 6;
    scene.add(halos);
    let haloN = 0;
    function halo(x, y, z, size, r, g, b) {
      if (haloN >= HALOS) return;
      haloGeo.attributes.position.setXYZ(haloN, x, y, z);
      haloGeo.attributes.col.setXYZ(haloN, r, g, b);
      haloGeo.attributes.size.setX(haloN++, size);
    }

    // ================================================================ pickups: painted sprites that turn to face you
    const spriteTexes = new Map();
    function spriteTex(s) {
      if (spriteTexes.has(s)) return spriteTexes.get(s);
      const px = new Uint8Array(s.w * s.h * 4);
      for (let i = 0; i < s.d.length; i++) {
        const p = s.d[i];
        px[i * 4] = PAL[p * 3];
        px[i * 4 + 1] = PAL[p * 3 + 1];
        px[i * 4 + 2] = PAL[p * 3 + 2];
        px[i * 4 + 3] = p ? (p >= EMISSIVE_FROM ? 255 : 128) : 0;
      }
      const t = new THREE.DataTexture(px, s.w, s.h, THREE.RGBAFormat);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      t.needsUpdate = true;
      spriteTexes.set(s, t);
      return t;
    }
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    function billboard(s, w, h) {
      const m = new THREE.Mesh(quad, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { t: { value: spriteTex(s) }, L: { value: new THREE.Vector3(1, 1, 1) }, fogK: G.fogK, fogCol: G.fogCol },
        vertexShader: 'out vec2 v; out vec3 p; void main(){ v = vec2(uv.x, 1.0 - uv.y); vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: 'precision highp float; uniform sampler2D t; uniform vec3 L, fogCol; uniform float fogK; in vec2 v; in vec3 p; out vec4 o; void main(){ vec4 c = texture(t, v); if (c.a < 0.2) discard; vec3 a = pow(c.rgb, vec3(2.2)); a = a * L * 1.2 + (c.a > 0.8 ? a * 1.8 : vec3(0.0)); o = vec4(mix(fogCol, a, exp(-length(cameraPosition - p) * fogK)), 1.0); }',
      }));
      m.scale.set(w, h, 1);
      return m;
    }
    const SIZES = { tonic: 0.36, medkit: 0.42, vest: 0.46, plate: 0.5, bullets: 0.38, clip: 0.28, shells: 0.38, charges: 0.4, cells: 0.38, satchel: 0.46, keyCrimson: 0.36, keyCobalt: 0.36, keyBrass: 0.36 };
    const KEY_GLOW = { keyCrimson: [1, 0.12, 0.08], keyCobalt: [0.15, 0.55, 1], keyBrass: [1, 0.66, 0.16] };

    // ================================================================ building a level
    let cur = null; // everything belonging to the level on screen
    const bakes = new Map(); // light maps by level, so a retry starts at once
    const L4 = [0, 0, 0, 0];
    function lightObject(mat, x, y, z, k = 1.15) {
      cur.W.lightAt(x, z, y, 0, 0, 0, L4);
      mat.uniforms.objLight.value.set(L4[0] * k + 0.025, L4[1] * k + 0.025, L4[2] * k + 0.035, L4[3] * k);
    }
    function clearLevel() {
      if (!cur) return;
      for (const g of cur.geos) g.dispose();
      for (const m of cur.mats) m.dispose();
      cur.lmap.dispose();
      level.clear();
      cur = null;
    }
    function faceGeometry(list) {
      const g = { pos: [], nor: [], uv: [], lay: [], luv: [], idx: [] };
      for (const f of list) {
        const base = g.pos.length / 3;
        const lay = f.tex === 'slag' ? -1 : f.tex === 'sludge' ? -2 : layerOf[f.tex];
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          g.pos.push(f.p[0] + f.u[0] * a + f.v[0] * b, f.p[2] + f.u[2] * a + f.v[2] * b, f.p[1] + f.u[1] * a + f.v[1] * b);
          g.nor.push(f.n[0], f.n[2], f.n[1]);
          const [ua, ub] = f.uv[4] ? [b, a] : [a, b]; // turned a quarter
          g.uv.push(f.uv[0] + (f.uv[2] - f.uv[0]) * ua, f.uv[1] + (f.uv[3] - f.uv[1]) * ub);
          g.lay.push(lay);
          g.luv.push(a ? f.lm[2] : f.lm[0], b ? f.lm[3] : f.lm[1]);
        }
        g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      b.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
      b.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      b.setAttribute('lay', new THREE.Float32BufferAttribute(g.lay, 1));
      b.setAttribute('luv', new THREE.Float32BufferAttribute(g.luv, 2));
      b.setIndex(g.idx);
      return b;
    }
    /** Props, lamps and scenery that never move, in one mesh, with the light on each corner worked out here. */
    function stillGeometry(sim, W, saved) {
      const L = sim.L;
      const s = new models.Shape();
      const turn = (d) => (d.seed || 0) * 1.7;
      for (const d of sim.decor) {
        if (d.type === 'barrel' || d.rail || !models.PROPS[d.type]) continue;
        const cell = Math.floor(d.y) * L.w + Math.floor(d.x);
        s.at(d.x, d.z, d.y, 0, d.type === 'post' ? 0 : turn(d), 0, (g) => models.PROPS[d.type](g, L.cei[cell] - d.z));
      }
      for (const q of L.lamps) {
        const skin = q.col[2] > 0.7 ? 'glowIce' : q.col[1] > 0.95 ? 'glowAcid' : q.col[1] < 0.3 ? 'glowRed' : 'glowFire';
        if (q.kind === 'hang') {
          const cell = Math.floor(q.y) * L.w + Math.floor(q.x);
          s.at(q.x, q.z, q.y, 0, 0, 0, (g) => models.PROPS.hang(g, skin, Math.max(0.1, L.cei[cell] - q.z)));
        } else if (q.kind === 'wall') s.at(q.x, q.z, q.y, 0, 0, 0, (g) => models.PROPS.wall(g, skin));
        else if (q.kind === 'pole') {
          const f = sim.floorAt(q.x, q.y, q.z);
          s.at(q.x, q.z, q.y, 0, 0, 0, (g) => {
            models.PROPS.wall(g, skin);
            g.box('wood', 0, f - q.z, 0.14, 0.12, q.z - f + 0.3, 0.12);
            g.box('wood', 0, 0.12, 0.05, 0.07, 0.07, 0.26);
          });
        }
      }
      for (const q of L.powered) s.at(q.x, q.z, q.y, 0, 0, 0, (g) => models.PROPS.hang(g, 'bone', Math.max(0.1, L.cei[Math.floor(q.y) * L.w + Math.floor(q.x)] - q.z)));
      const add = (x, y, z, build) => s.at(x, z, y, 0, 0, 0, build);
      for (const [type, ...args] of L.deco) models.DECO[type](add, args);
      for (const q of L.tubs) models.DECO.rails(add, [q.x, q.y, q.tx, q.ty, sim.floorAt(q.x, q.y, 99)]);
      const n = s.pos.length / 3;
      const lit = saved || new Float32Array(n * 4);
      if (!saved) {
        for (let q = 0; q < n; q += 4) {
          const at = (k, i) => s.pos[(q + k) * 3 + i];
          const mid = [0, 1, 2].map((i) => (at(0, i) + at(1, i) + at(2, i) + at(3, i)) / 4);
          const far = Math.hypot(at(0, 0) - at(2, 0), at(0, 1) - at(2, 1), at(0, 2) - at(2, 2));
          const nn = [0, 1, 2].map((i) => s.nor[q * 3 + i]);
          const pull = far > 0.6 ? 0.92 : 0;
          for (let k = 0; k < 4; k++) {
            if (k === 0 || pull) {
              const [x, y, z] = [0, 1, 2].map((i) => mid[i] + (at(k, i) - mid[i]) * pull + nn[i] * 0.03);
              W.lightAt(x, z, y, nn[0], nn[2], nn[1], L4);
            }
            lit.set(L4, (q + k) * 4);
          }
        }
      }
      const g = s.geometry();
      g.setAttribute('vlit', new THREE.BufferAttribute(lit, 4));
      return { g, lit };
    }
    function setLevel(sim) {
      clearLevel();
      const id = sim.L.id;
      const was = bakes.get(id);
      const W = BS.buildWorld(sim, was && was.light);
      const half = new Uint16Array(W.light.length);
      for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(W.light[i]);
      const lmap = new THREE.DataTexture(half, W.LW, W.LH, THREE.RGBAFormat, THREE.HalfFloatType);
      lmap.magFilter = lmap.minFilter = THREE.LinearFilter;
      lmap.needsUpdate = true;
      G.lmap.value = lmap;
      cur = { sim, W, lmap, geos: [], mats: [], groups: [], monsters: new Map(), items: new Map(), decor: new Map(), shots: new Map(), debris: [], later: [], switchOn: false, owed: 0 };
      const mesh = (geo, mat) => {
        cur.geos.push(geo);
        const m = new THREE.Mesh(geo, mat);
        level.add(m);
        return m;
      };
      const all = mesh(faceGeometry(W.faces.filter((f) => !f.g)), worldMat);
      all.frustumCulled = false;
      cur.solid = all;
      let still0 = 0;
      const vertOf = W.faces.map((f) => (f.g ? -1 : still0++ * 4)); // where each face starts in the fixed mesh
      cur.switchVerts = W.switches.map((s) => vertOf[s.face]);
      cur.panels = W.panels.map((q) => ({ panel: q.panel, vert: vertOf[q.face], shows: '' }));
      cur.belts = W.belts.map((q) => ({ belt: q.belt, vert: vertOf[q.face], runs: null }));
      cur.skips = sim.L.skips.map((q) => {
        const mat = objMat();
        cur.mats.push(mat);
        const P = {};
        const o = new THREE.Group();
        models.part(o, P, 'machine', 'skip', 0, 0, 0, 1, models.PROPS.skip, mat);
        const c = q.y * sim.L.w + q.x;
        const chain = models.part(o, P, 'machine', `chain${(sim.L.cei[c] - q.z).toFixed(1)}`, 0, 0.72, 0, 1, (g) => models.PROPS.skipChain(g, sim.L.cei[c] - q.z - 0.72), mat);
        o.position.set(q.x + 0.5, q.z, q.y + 0.5);
        level.add(o);
        lightObject(mat, q.x + 0.5, q.z + 0.4, q.y + 0.5);
        return { q, o, mat, chain };
      });
      W.groups.forEach((g, k) => cur.groups.push({ ...g, mesh: mesh(faceGeometry(W.faces.filter((f) => f.g === k + 1)), worldMat) }));
      const still = stillGeometry(sim, W, was && was.still);
      mesh(still.g, stillMat).frustumCulled = false;
      bakes.set(id, { light: W.light, still: still.lit });
      const cage = sim.L.deco.find((d) => d[0] === 'cage');
      if (cage) {
        const [, x, y, z, top] = cage;
        const s = new models.Shape();
        models.CAGE(s, top - z);
        const mat = objMat();
        cur.mats.push(mat);
        const m = mesh(s.geometry(), mat);
        m.position.set(x, z, y);
        cur.cage = { m, mat, x, y, z };
      }
      fx.reset(sim, W);
      shots = sim.player.ws.shots;
      gunFlash = 0;
      hurt.k = 0;
      lastHealth = sim.player.health;
      roll = 0;
      waitCase = 0;
    }

    // ================================================================ the gun in your hands
    const gunMat = objMat();
    const gunGlow = objMat();
    const guns = new Map();
    let gun = null;
    function holdGun(id) {
      if (gun && gun.id === id) return;
      if (!guns.has(id)) guns.set(id, models.gun(id, gunMat, gunGlow));
      if (gun) gunCam.remove(gun.o);
      gun = guns.get(id);
      gunCam.add(gun.o);
    }
    const starMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { col: { value: new THREE.Vector3() }, seed: { value: 0 }, k: { value: 0 } },
      vertexShader: 'out vec2 v; void main(){ v = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `precision highp float; in vec2 v; out vec4 o; uniform vec3 col; uniform float seed, k;
        void main(){
          vec2 p = (floor(v * 28.0) + 0.5) / 28.0; float r = length(p) * 2.0; float a = atan(p.y, p.x);
          float spikes = 0.42 + 0.3 * abs(sin(a * 2.5 + seed)) + 0.22 * abs(sin(a * 4.0 - seed * 1.7));
          float body = smoothstep(spikes, spikes * 0.2, r);
          o = vec4((col * body + vec3(2.5) * smoothstep(0.3, 0.0, r)) * k, 1.0);
        }`,
    });
    const star = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), starMat);
    star.renderOrder = 9;
    gunCam.add(star);
    // what each gun does to the air when it goes off: flash colour, size of the star, sparks, smoke
    const SHOT = {
      pistol: { col: [2.6, 1.7, 0.7], star: 0.2, sparks: 5, smoke: 1, light: 4.5, tint: [2.4, 1.5, 0.6] },
      scattergun: { col: [3, 1.7, 0.6], star: 0.29, sparks: 16, smoke: 5, light: 6, tint: [3.4, 2, 0.8] },
      spinner: { col: [2.6, 1.7, 0.7], star: 0.24, sparks: 4, smoke: 1, light: 5, tint: [2.4, 1.5, 0.6] },
      thumper: { col: [2.6, 1, 0.3], star: 0.28, sparks: 12, smoke: 8, light: 5, tint: [2.8, 1.3, 0.4] },
      sunlamp: { col: [2.2, 2, 1.4], star: 0.26, sparks: 3, smoke: 0, light: 6, tint: [2.4, 2.1, 1.3] },
    };
    let shots = 0;
    let gunFlash = 0;
    let gunTint = [0, 0, 0];
    let waitCase = 0;
    let caseAt = 0;
    const muzzle = new THREE.Vector3();
    const V = new THREE.Vector3();
    /** Where the gun's muzzle is in the world, allowing for the gun being drawn with a narrower lens. dz pushes it ahead. */
    function muzzleAt(ahead = 0) {
      gun.muzzle.getWorldPosition(V);
      gunCam.worldToLocal(V);
      const k = Math.tan((FOV * Math.PI) / 360) / Math.tan((GUN_FOV * Math.PI) / 360);
      muzzle.set(V.x * k, V.y * k, V.z - ahead);
      return camera.localToWorld(muzzle);
    }
    function onShot(id, p) {
      const s = SHOT[id];
      if (!s) {
        fx.addShake(0.08);
        return;
      }
      gunFlash = 1;
      gunTint = s.tint;
      starMat.uniforms.seed.value = rnd() * 6.28;
      starMat.uniforms.col.value.set(...s.col);
      star.userData.size = s.star;
      const m = muzzleAt(0.1);
      const dx = Math.cos(p.angle) * Math.cos(p.pitch);
      const dz = Math.sin(p.angle) * Math.cos(p.pitch);
      const dy = Math.sin(p.pitch);
      fx.sparks(m.x, m.y, m.z, s.sparks, { speed: 4, nx: dx, ny: dy, nz: dz, up: 0.1, size: 0.01, life: 0.3, col: s.col.map((v) => v * 1.4) });
      if (s.smoke) fx.smoke(m.x, m.y, m.z, s.smoke, { size: 0.05, grow: 0.22, life: 0.8, speed: 0.2, up: 0.3, a: 0.22 });
      if (id === 'pistol' || id === 'spinner') waitCase = 0.02;
      else if (id === 'scattergun') waitCase = 0.48;
      caseAt = id === 'scattergun' ? 1 : 0;
      fx.addShake({ scattergun: 0.22, thumper: 0.26, spinner: 0.05, pistol: 0.05, sunlamp: 0.03 }[id]);
    }

    // ================================================================ showing what the rules say happened
    function event(e) {
      const { x, z: y, y: z } = e; // into drawing space
      switch (e.k) {
        case 'boom':
          fx.boom(x, y, z, e.r || 2, camera.position);
          break;
        case 'mark':
          fx.mark(x, y, z, e.nx, e.nz, e.ny, e.size, e.what);
          break;
        case 'chip':
          fx.sparks(x, y, z, 5, { speed: 2.4, nx: e.nx, ny: e.nz, nz: e.ny, size: 0.011, life: 0.4 });
          fx.smoke(x + e.nx * 0.05, y, z + e.ny * 0.05, 2, { size: 0.05, grow: 0.25, life: 0.7, speed: 0.3, up: 0.2, a: 0.35, shade: 0.55 });
          if (rnd() < 0.7) fx.chunk(x, y, z, { size: 0.018, speed: 2, col: [0.4, 0.36, 0.34], nx: e.nx, ny: 0.3, nz: e.ny });
          break;
        case 'splat': {
          fx.gore(e.type, x, y, z, clamp(Math.round(e.dmg * 0.5), 4, 14), { dx: e.dx * 1.4, dy: e.dz * 1.4, dz: e.dy * 1.4 });
          if (rnd() < 0.5) fx.stain(e.type, x + (rnd() - 0.5) * 0.5, y, z + (rnd() - 0.5) * 0.5, 0.2 + rnd() * 0.25);
          const sim = cur.sim;
          const d = sim.cast(x, z, y, e.dx, e.dy, e.dz, 1.8); // and on the wall behind
          if (d < 1.8 && sim.ray.side < 2 && e.type !== 'slagger' && e.type !== 'motherlode') fx.mark(x + e.dx * d, y + e.dz * d, z + e.dy * d, sim.ray.nx, 0, sim.ray.ny, 0.25 + rnd() * 0.25, 'blood', e.type === 'gloamer' ? [0.05, 0.012, 0.1] : [0.07, 0.004, 0.005]);
          break;
        }
        case 'burst':
          if (e.what === 'gloam') {
            fx.sparks(x, y, z, 16, { speed: 2.2, col: [0.6, 2.4, 3.6], grav: 2, life: 0.6 });
            fx.flash(x, y, z, [0.5, 1.8, 2.6], 3, 0.25);
          } else if (e.what === 'sun') {
            fx.sparks(x, y, z, 8, { speed: 2.6, col: [3.4, 2.8, 1.6], life: 0.4, size: 0.014 });
            fx.flash(x, y, z, [1.8, 1.5, 0.9], 2.6, 0.15);
          } else {
            fx.sparks(x, y, z, 18, { speed: 2.4, life: 0.8 });
            fx.flash(x, y, z, [2.4, 1, 0.25], 3, 0.3);
          }
          break;
        case 'splash':
          if (e.hz === 1) {
            fx.sparks(x, y + 0.05, z, 26, { speed: 2.6, up: 2, life: 0.9 });
            fx.flash(x, y + 0.3, z, [2, 0.8, 0.2], 3, 0.4);
          } else fx.sparks(x, y + 0.05, z, 14, { speed: 1.8, up: 2, col: [0.3, 1.5, 0.2], life: 0.6 });
          break;
        case 'barrel':
          for (let k = 0; k < 12; k++) fx.chunk(x, y + 0.3, z, { size: 0.05 + rnd() * 0.08, speed: 5, col: k % 3 ? [0.55, 0.24, 0.1] : [0.35, 0.35, 0.38], ny: 0.9 });
          break;
        case 'gong':
          fx.sparks(x, y, z, 22, { speed: 2.6, col: [3.4, 2.4, 0.9], life: 0.7, size: 0.016 });
          fx.flash(x, y, z, [1.4, 2.4, 0.7], 4, 0.5);
          break;
        case 'rubble':
          for (let k = 0; k < 20; k++) fx.chunk(x + (rnd() - 0.5) * 0.8, y + (rnd() - 0.4) * 0.8, z + (rnd() - 0.5) * 0.8, { size: 0.05 + rnd() * 0.13, speed: 2.6, col: k % 3 ? [0.3, 0.28, 0.27] : [0.36, 0.28, 0.2], ny: 0.6 });
          fx.smoke(x, y, z, 12, { size: 0.24, grow: 0.7, life: 1.6, speed: 0.9, up: 0.25, a: 0.45, shade: 0.6 });
          fx.addShake(0.4 * clamp(1 - Math.hypot(x - camera.position.x, z - camera.position.z) / 14, 0, 1));
          break;
        case 'stamp': {
          const near = clamp(1 - Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z) / 9, 0, 1);
          for (let k = 0; k < 8; k++) fx.smoke(x + Math.cos(k * 0.785) * e.r, y - 0.05, z + Math.sin(k * 0.785) * e.r, 1, { size: 0.1, grow: 0.5, life: 0.7, speed: 0.5, up: 0.1, a: 0.3, shade: 0.7 });
          fx.addShake(0.3 * near);
          break;
        }
        case 'gust':
          fx.smoke(x, y + 0.1, z, 5, { size: 0.12, grow: 0.5, life: 0.7, speed: 0.5, up: 2.4, a: 0.16 });
          break;
        case 'flash':
          fx.flash(x, y, z, [2.6, 1.7, 0.7], 4, 0.1);
          fx.sparks(x, y, z, 6, { speed: 1.6, size: 0.02, life: 0.12, grav: 0, up: 0 });
          fx.smoke(x, y, z, 2, { size: 0.05, life: 0.7, a: 0.25 });
          break;
        default:
      }
    }

    // ================================================================ keeping the pictures in step with the rules
    const lerp = (a, b, t) => a + (b - a) * t;
    const turnTo = (a, b, k) => a + BS.normAngle(b - a) * k;
    function breakUp(q, m) {
      // the whole body comes apart at the joints; the harder the last blow, the further the pieces go
      const hit = m.hit || { x: m.x, y: m.y, z: m.z, dmg: 10 };
      let dx = m.x - hit.x;
      let dz = m.y - hit.y;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const force = m.xdeath ? 3 : 0.7 + Math.min(1.2, (hit.dmg || 10) / 40);
      const big = m.type === 'motherlode';
      q.o.updateWorldMatrix(true, true);
      for (const mesh of Object.values(q.P)) {
        const pos = new THREE.Vector3();
        const rot = new THREE.Quaternion();
        const size = new THREE.Vector3();
        mesh.matrixWorld.decompose(pos, rot, size);
        level.attach(mesh);
        mesh.position.copy(pos);
        mesh.quaternion.copy(rot);
        const b = mesh.geometry.boundingBox || (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox);
        const spin = () => (rnd() - 0.5) * (m.xdeath ? 16 : 7);
        const out = m.xdeath ? 1.6 : 0.7;
        cur.debris.push({
          mesh, mat: q.mat, t: 0, rest: false, half: Math.max(0.03, Math.min(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) * 0.42 * size.x), spin: [spin(), spin(), spin()],
          vx: dx * force * (0.4 + rnd()) + (rnd() - 0.5) * out * 2, vy: (m.xdeath ? 2 + rnd() * 3 : 0.4 + rnd() * 1.6) * (big ? 1.2 : 1), vz: dz * force * (0.4 + rnd()) + (rnd() - 0.5) * out * 2,
        });
      }
      level.remove(q.o);
      const y = m.z + m.tall * 0.5;
      fx.gore(m.type, m.x, y, m.y, m.xdeath ? 40 : 18, { speed: m.xdeath ? 4 : 2.2 });
      fx.stain(m.type, m.x, m.z + 0.1, m.y, big ? 1.8 : 0.85);
      if (m.xdeath) for (let k = 0; k < 4; k++) fx.stain(m.type, m.x + (rnd() - 0.5) * 1.6, m.z + 0.1, m.y + (rnd() - 0.5) * 1.6, 0.3 + rnd() * 0.4);
      if (m.type === 'slagger' || big) fx.flash(m.x, y, m.y, [2.6, 1, 0.25], big ? 7 : 3.5, 0.6);
      if (m.type === 'gloamer') fx.flash(m.x, y, m.y, [0.4, 1.4, 2.2], 3.5, 0.5);
      if (big) for (let k = 0; k < 7; k++) cur.later.push({ t: 0.12 + k * 0.2, fn: () => fx.boom(m.x + (rnd() - 0.5) * 1.8, m.z + rnd() * 1.8, m.y + (rnd() - 0.5) * 1.8, 1.3, camera.position) });
      // old wreckage makes way for new
      while (cur.debris.length > 110) level.remove(cur.debris.shift().mesh);
    }
    function stepDebris(sim, dt) {
      const SPIN = new THREE.Quaternion();
      const E = new THREE.Euler();
      for (const d of cur.debris) {
        if (d.rest) continue;
        d.t += dt;
        d.mat.uniforms.shine.value = Math.max(0.12, 1 - d.t * 0.8); // the light goes out of its eyes
        d.vy -= 12.5 * dt;
        const p = d.mesh.position;
        const nx = p.x + d.vx * dt;
        const nz = p.z + d.vz * dt;
        if (sim.rockAt(nx, nz, p.y + 0.05)) {
          d.vx *= -0.35;
          d.vz *= -0.35;
        } else {
          p.x = nx;
          p.z = nz;
        }
        p.y += d.vy * dt;
        const f = sim.floorAt(p.x, p.z, p.y + 0.2) + d.half;
        if (p.y < f) {
          p.y = f;
          if (Math.abs(d.vy) < 1 && Math.hypot(d.vx, d.vz) < 0.5) {
            d.rest = true;
            lightObject(d.mat, p.x, p.y + 0.15, p.z);
          }
          d.vy = Math.abs(d.vy) > 1 ? d.vy * -0.3 : 0;
          d.vx *= 0.55;
          d.vz *= 0.55;
          d.spin = d.spin.map((v) => v * 0.45);
        }
        d.mesh.quaternion.premultiply(SPIN.setFromEuler(E.set(d.spin[0] * dt, d.spin[1] * dt, d.spin[2] * dt)));
      }
    }
    let frameNo = 0;
    const lights = [];
    const addLight = (x, y, z, r, cr, cg, cb) => lights.push({ x, y, z, r, cr, cg, cb, k: Math.max(cr, cg, cb) / (0.6 + Math.max(0, Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z) - r * 0.5)) });

    function syncMonsters(sim, alpha, dt, t) {
      const seen = cur.monsters;
      if (seen.size > sim.monsters.length) {
        for (const [m, q] of seen) {
          if (sim.monsters.includes(m)) continue;
          level.remove(q.o);
          seen.delete(m);
        }
      }
      for (const m of sim.monsters) {
        let q = seen.get(m);
        if (!q) {
          const mat = objMat();
          cur.mats.push(mat);
          q = { ...models.monster(m.type, mat), mat, yaw: Math.PI / 2 - m.facing, walk: 0, hp: m.hp, hurt: 0, alive: true };
          seen.set(m, q);
          level.add(q.o);
          lightObject(mat, m.x, m.z + m.tall * 0.6, m.y);
          if (m.state === 'dead') {
            q.alive = false;
            level.remove(q.o);
          }
        }
        if (!q.alive) continue;
        const x = lerp(m.px, m.x, alpha);
        const z = lerp(m.py, m.y, alpha);
        const y = lerp(m.pz, m.z, alpha);
        q.o.position.set(x, y, z);
        q.yaw = turnTo(q.yaw, Math.PI / 2 - m.facing, Math.min(1, dt * 11));
        q.o.rotation.y = q.yaw;
        const going = Math.hypot(m.x - m.px, m.y - m.py) > 0.004 && m.state === 'chase' ? 1 : 0;
        q.walk += (going - q.walk) * Math.min(1, dt * 9);
        if (m.state === 'dead') {
          q.alive = false;
          breakUp(q, m);
          continue;
        }
        if (dt > 0) models.poseMonster(q, m, t, q.walk, m.age + alpha);
        if (m.hp < q.hp) q.hurt = 1;
        q.hp = m.hp;
        q.hurt *= Math.exp(-dt * 12);
        q.mat.uniforms.glow.value.set(0.3 * q.hurt, 0.1 * q.hurt, 0.06 * q.hurt);
        q.mat.uniforms.shine.value = m.state === 'wind' ? 1.5 : 1;
        if ((frameNo + m.id) % 4 === 0) lightObject(q.mat, x, y + m.tall * 0.6, z);
        shadow(sim, x, z, y, m.def.r * 3.1, 0.62);
        if (m.type === 'gloamer') addLight(x + Math.sin(q.yaw) * 0.5, y + 0.55, z + Math.cos(q.yaw) * 0.5, 3.2, 0.25, 0.9, 1.3);
        else if (m.type === 'motherlode') addLight(x + Math.sin(q.yaw) * 0.8, y + 1, z + Math.cos(q.yaw) * 0.8, 6, 1.9 * (m.state === 'wind' ? 1.8 : 1), 0.75, 0.16);
        else if (m.type === 'slagger') addLight(x + Math.sin(q.yaw) * 0.45, y + 0.4, z + Math.cos(q.yaw) * 0.45, 1.9, m.state === 'wind' ? 1.5 : 0.6, 0.24, 0.05);
      }
    }
    function syncItems(sim, t, yaw, pitch) {
      const seen = cur.items;
      const now = new Set(sim.items);
      for (const [it, q] of seen) {
        if (now.has(it)) continue;
        level.remove(q.o);
        seen.delete(it);
        // taken: a little puff of light where it was
        fx.sparks(it.x, it.z + 0.3, it.y, 10, { speed: 1.1, up: 1.4, grav: 1, col: KEY_GLOW[it.type] ? KEY_GLOW[it.type].map((v) => v * 3) : [1.6, 1.2, 0.5], life: 0.6, size: 0.014 });
      }
      let n = 0;
      for (const it of sim.items) {
        let q = seen.get(it);
        n++;
        if (!q) {
          const gunId = BS.WEAPONS.some((w) => w.id === it.type) ? it.type : null;
          const mat = gunId ? objMat() : null;
          if (mat) cur.mats.push(mat);
          const s = S.items[it.type === 'clip' ? 'bullets' : it.type];
          const size = SIZES[it.type] || 0.4;
          q = { gunId, mat, o: gunId ? models.gunPickup(gunId, mat, gunGlow) : billboard(s, (size * s.w) / Math.max(s.w, s.h), (size * s.h) / Math.max(s.w, s.h)) };
          if (!mat) cur.mats.push(q.o.material);
          seen.set(it, q);
          level.add(q.o);
        }
        const key = KEY_GLOW[it.type];
        const bob = Math.sin(t * 2.2 + it.x * 3 + it.y) * 0.025;
        const y = it.z + (q.gunId ? 0.36 : key ? 0.2 : 0.05) + bob;
        q.o.position.set(it.x, y, it.y);
        if (q.gunId) q.o.rotation.y = t * 1.4 + it.x;
        else {
          q.o.rotation.order = 'YXZ';
          q.o.rotation.set(clamp(pitch, -1, 1) * 0.5, yaw, 0);
        }
        if (!q.lit || (frameNo + n) % 16 === 0) {
          q.lit = true;
          if (q.mat) lightObject(q.mat, it.x, it.z + 0.35, it.y, 1.5);
          else {
            cur.W.lightAt(it.x, it.y, it.z + 0.3, 0, 0, 0, L4);
            q.o.material.uniforms.L.value.set(L4[0] + L4[3] + 0.16, L4[1] + L4[3] * 0.36 + 0.16, L4[2] + L4[3] * 0.07 + 0.17);
          }
        }
        shadow(sim, it.x, it.y, it.z, q.gunId ? 0.6 : 0.34, 0.4);
        if (key) {
          halo(it.x, y + 0.18, it.y, 0.95, key[0] * 0.5, key[1] * 0.5, key[2] * 0.5);
          addLight(it.x, y + 0.3, it.y, 2.8, key[0] * 1.3, key[1] * 1.3, key[2] * 1.3);
        }
      }
    }
    function syncDecor(sim, dt) {
      for (const d of sim.decor) {
        if (d.type !== 'barrel' && !d.rail) continue;
        let q = cur.decor.get(d);
        if (!q) {
          const mat = objMat();
          cur.mats.push(mat);
          const P = {};
          const o = new THREE.Group();
          const kind = d.rail ? 'tub' : 'barrel';
          models.part(o, P, 'prop', kind, 0, 0, 0, 1, models.PROPS[kind], mat);
          o.position.set(d.x, d.z, d.y);
          o.rotation.y = d.rail ? (d.rail.ux ? Math.PI / 2 : 0) : d.seed * 1.3;
          lightObject(mat, d.x, d.z + 0.4, d.y);
          level.add(o);
          cur.decor.set(d, (q = { o, mat }));
        }
        if (d.rail && (Math.abs(q.o.position.x - d.x) > 1e-3 || Math.abs(q.o.position.z - d.y) > 1e-3)) {
          // the rules move it a tic at a time; here it rolls
          q.o.position.x += (d.x - q.o.position.x) * Math.min(1, dt * 18);
          q.o.position.z += (d.y - q.o.position.z) * Math.min(1, dt * 18);
          lightObject(q.mat, d.x, d.z + 0.4, d.y);
        }
        q.o.visible = !d.gone;
        if (!d.gone) shadow(sim, d.x, d.y, d.z, 0.62, 0.6);
      }
    }
    // shots in flight: a small model each, with a glow and a trail
    const SHOT_LOOK = {
      slag: { glow: [1.5, 0.55, 0.1], size: 0.75, light: [2, 0.8, 0.2, 3.2], build: (g) => g.box('glowFire', 0, -0.06, 0, 0.11, 0.12, 0.11, 0.08, 0.08) },
      gloam: { glow: [0.3, 1.1, 1.6], size: 0.85, light: [0.4, 1.4, 2, 3.2], build: (g) => g.box('glowIce', 0, -0.06, 0, 0.08, 0.12, 0.08, 0.08, 0.08) },
      boulder: { glow: [1, 0.3, 0.05], size: 0.9, light: [1.6, 0.6, 0.12, 3], build: (g) => { g.box('crack', 0, -0.16, 0, 0.24, 0.17, 0.26, 0.34, 0.32); g.box('crack', 0, 0.01, 0, 0.34, 0.16, 0.32, 0.2, 0.22); } },
      charge: { glow: [1.2, 0.5, 0.12], size: 0.5, light: [1.7, 0.85, 0.25, 3.2], build: (g) => { g.tube('red', 'z', 0, 0, -0.07, 0.036, 0.036, 0.13, 8); g.tube('bone', 'z', 0, 0, -0.02, 0.038, 0.038, 0.03, 8); g.tube('glowFire', 'z', 0, 0, -0.1, 0.012, 0.022, 0.03, 6); } },
      sun: { glow: [1.3, 1.1, 0.6], size: 0.55, light: [1.5, 1.3, 0.75, 3], build: (g) => g.tube('glowWhite', 'z', 0, 0, -0.09, 0.016, 0.03, 0.2, 6) },
    };
    function syncShots(sim, alpha, dt, t) {
      const seen = cur.shots;
      const now = new Set(sim.projectiles);
      for (const [pr, q] of seen) {
        if (now.has(pr)) continue;
        level.remove(q.o);
        seen.delete(pr);
      }
      for (const pr of sim.projectiles) {
        let q = seen.get(pr);
        const look = SHOT_LOOK[pr.def.fx];
        if (!q) {
          const mat = objMat();
          cur.mats.push(mat);
          const P = {};
          const o = new THREE.Group();
          models.part(o, P, 'shot', pr.def.fx, 0, 0, 0, 1, look.build, mat);
          o.rotation.order = 'YXZ';
          level.add(o);
          q = { o, mat, owed: 0, from: null };
          if (pr.def.fromPlayer && gun) q.from = muzzleAt(0.05).clone(); // leave from the gun, then join the true path
          seen.set(pr, q);
        }
        let x = lerp(pr.px, pr.x, alpha);
        let z = lerp(pr.py, pr.y, alpha);
        let y = lerp(pr.pz, pr.z, alpha);
        if (q.from) {
          const k = clamp((pr.age + alpha) / 7, 0, 1);
          if (q.first === undefined) q.first = [q.from.x - x, q.from.y - y, q.from.z - z];
          x += q.first[0] * (1 - k);
          y += q.first[1] * (1 - k);
          z += q.first[2] * (1 - k);
        }
        q.o.position.set(x, y, z);
        const vz = pr.vz || 0;
        const flat = Math.hypot(pr.vx, pr.vy);
        q.o.rotation.set(-Math.atan2(vz, flat), Math.atan2(pr.vx, pr.vy), 0);
        if (pr.def.fx === 'boulder' || pr.def.fx === 'slag') q.o.rotation.x += t * 7;
        lightObject(q.mat, x, y, z);
        const near = pr.def.fromPlayer && Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z) < 0.7;
        const f = near ? 0.25 : 1;
        halo(x, y, z, look.size, look.glow[0] * f, look.glow[1] * f, look.glow[2] * f);
        addLight(x, y, z, look.light[3], look.light[0], look.light[1], look.light[2]);
        q.owed += dt;
        while (q.owed > 0.022) {
          q.owed -= 0.022;
          const kind = pr.def.fx;
          if (kind === 'charge') {
            fx.smoke(x, y, z, 1, { size: 0.045, grow: 0.16, life: 0.7, speed: 0.12, up: 0.15, a: 0.3, shade: 0.5 });
            fx.sparks(x, y, z, 1, { speed: 0.6, life: 0.35, size: 0.012 });
          } else fx.glow.add({ x: x + (rnd() - 0.5) * 0.07, y: y + (rnd() - 0.5) * 0.07, z: z + (rnd() - 0.5) * 0.07, vy: kind === 'slag' ? -0.3 : 0, r: look.glow[0] * 1.4, g: look.glow[1] * 1.4, b: look.glow[2] * 1.4, s: kind === 'sun' ? 0.02 : 0.045, grow: -0.05, life: kind === 'sun' ? 0.16 : 0.4 });
        }
      }
    }
    function syncGroups(sim, alpha, t) {
      for (const g of cur.groups) {
        if (g.kind === 'door') {
          g.mesh.position.y = g.door.open * 0.995;
          if (g.door.kind === 'crack') g.mesh.visible = g.door.open < 1;
        } else if (g.kind === 'lift') g.mesh.position.y = lerp(g.lift.pz, g.lift.z, alpha) - g.lift.lo;
        else if (g.kind === 'pool') g.mesh.position.y = lerp(g.pool.pz, g.pool.z, alpha) - g.pool.hi;
        else if (g.kind === 'crusher') g.mesh.position.y = -lerp(g.crusher.pk, g.crusher.k, alpha) * (g.crusher.top - g.crusher.bottom);
        else if (g.kind === 'plate') {
          g.mesh.position.y += ((g.plate.down ? -0.042 : 0) - g.mesh.position.y) * 0.3;
          setLay(g.mesh, 0, g.plate.down ? layerOf.pad1 : layerOf.pad0);
        }
      }
      // buttons, dials and lamps show what the rules say
      const on = sim.machines.on;
      for (const q of cur.panels) {
        const { kind, glyph, state, dots, lit } = q.panel;
        const shows = kind === 'dial' ? `dial${state}` : kind === 'button' ? `button${glyph}${state ? 1 : 0}` : kind === 'note' ? 'note' : kind === 'sign' ? (lit === undefined ? `sign${glyph}${dots}` : `light${glyph}${lit === true || (lit && on(lit)) ? 1 : 0}`) : `${kind}${state ? 1 : 0}`;
        if (shows === q.shows) continue;
        q.shows = shows;
        setLay(cur.solid, q.vert, layerOf[shows]);
      }
      for (const q of cur.belts) {
        const runs = !(q.belt.stop && on(q.belt.stop));
        if (runs === q.runs) continue;
        q.runs = runs;
        setLay(cur.solid, q.vert, runs ? -3 - q.belt.speed : -3);
      }
      for (const { q, o, mat, chain } of cur.skips) {
        o.position.y = q.z;
        chain.visible = !q.fallen;
        if (q.fallen) o.rotation.z = Math.min(0.16, o.rotation.z + 0.02);
        else o.rotation.y = Math.sin(t * 0.5 + q.x) * 0.16;
        if (q.fallen && frameNo % 4 === 0) lightObject(mat, q.x + 0.5, q.z + 0.4, q.y + 0.5);
      }
      airOf(sim, t);
      if (cur.cage) {
        const { m, mat, x, y, z } = cur.cage;
        m.position.y = z + Math.sin(t * 0.4) * 0.22;
        m.rotation.y = Math.sin(t * 0.5) * 0.1;
        if (frameNo % 8 === 0) lightObject(mat, x, z + 0.6, y);
      }
      // the exit switch lights up when it is pressed
      if (!cur.switchOn && sim.L.switches.some((s) => sim.L.wall[s.cell] === 15)) {
        cur.switchOn = true;
        const lay = cur.solid.geometry.attributes.lay;
        for (const v of cur.switchVerts) for (let k = 0; k < 4; k++) lay.setX(v + k, layerOf.w15);
        lay.needsUpdate = true;
      }
    }
    /** Give one face of a mesh another picture. */
    function setLay(mesh, vert, to) {
      const lay = mesh.geometry.attributes.lay;
      if (lay.getX(vert) === Math.fround(to)) return;
      for (let k = 0; k < 4; k++) lay.setX(vert + k, to);
      lay.needsUpdate = true;
    }
    /** What the machines do to the air: wind over the running fans, and the light of slag that is on the rise. */
    function airOf(sim, t) {
      const eye = camera.position;
      const { L, machines } = sim;
      cur.owed = Math.min(4, cur.owed + stepT);
      while (cur.owed > 0) {
        cur.owed -= 0.03;
        for (const q of L.vents) {
          if (q.on && !machines.on(q.on)) continue;
          const x = q.x0 + rnd() * (q.x1 + 1 - q.x0);
          const z = q.y0 + rnd() * (q.y1 + 1 - q.y0);
          if (Math.hypot(x - eye.x, z - eye.z) > 18) continue;
          const y = L.flo[q.cells[0]];
          fx.glow.add({ x, y: y + 0.03, z, vx: (rnd() - 0.5) * 0.3, vy: 2.6 + rnd() * 2.2, vz: (rnd() - 0.5) * 0.3, r: 0.3, g: 0.4, b: 0.52, s: 0.012 + rnd() * 0.02, life: q.up / 3.4, soft: true });
          if (rnd() < 0.3) fx.smoke(x, y + 0.1, z, 1, { size: 0.1, grow: 0.3, life: 0.9, speed: 0.15, up: 2.6, a: 0.07 });
        }
      }
      for (const q of L.vents) if (!q.on || machines.on(q.on)) addLight((q.x0 + q.x1 + 1) / 2, L.flo[q.cells[0]] + 0.25, (q.y0 + q.y1 + 1) / 2, 2.4, 0.25, 0.5, 0.7);
      for (const q of L.powered) {
        if (!machines.on(q.on) || Math.hypot(q.x - eye.x, q.y - eye.z) > 16) continue;
        addLight(q.x, q.z, q.y, q.r, q.col[0] * q.k, q.col[1] * q.k, q.col[2] * q.k);
        halo(q.x, q.z, q.y, 0.5, q.col[0] * 0.9, q.col[1] * 0.9, q.col[2] * 0.9);
      }
      for (const q of L.pools) {
        if (q.kind !== 'slag' || q.z < q.lo + 0.05) continue;
        const k = 1.6 * Math.min(1, (q.z - q.lo) * 1.5) * (1 + Math.sin(t * 2.3) * 0.12);
        addLight(clamp(eye.x, q.x0 + 1, q.x1), q.z + 0.7, clamp(eye.z, q.y0 + 1, q.y1), 7, k, k * 0.36, k * 0.07);
        addLight((q.x0 + q.x1 + 1) / 2, q.z + 1.2, (q.y0 + q.y1 + 1) / 2, 11, k, k * 0.36, k * 0.07);
      }
    }
    let stepT = 0;
    function lampLight(sim, t) {
      cur.W.lamps.forEach((q, i) => {
        const near = Math.hypot(q.x - camera.position.x, q.y - camera.position.z);
        if (near > 16) return;
        if (q.flick) {
          const on = (Math.imul((Math.floor(t * 9) + 7) ^ (i * 91), 2654435761) >>> 13) % 5 >= 2;
          if (on) addLight(q.x, q.z, q.y, q.r, q.col[0] * q.k * 0.75, q.col[1] * q.k * 0.75, q.col[2] * q.k * 0.75);
        } else if (q.kind === 'fire') {
          const k = 0.35 + 0.25 * Math.sin(t * 11 + i) + 0.2 * Math.sin(t * 17.3 + i * 2);
          addLight(q.x, q.z + 0.1, q.y, 3.4, q.col[0] * k, q.col[1] * k, q.col[2] * k);
        }
        if (near < 11 && q.kind !== 'fire') halo(q.x, q.z - (q.kind === 'post' ? 0.02 : 0), q.y, 0.42, q.col[0] * 0.3, q.col[1] * 0.3, q.col[2] * 0.3);
      });
    }

    // ================================================================ from the scene to the screen
    let look = 'lamp';
    let slow = 0; // steps taken down because the PC could not keep up
    let rt = null;
    let mips = [];
    let vw = 0;
    let vh = 0;
    const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    fsQuad.frustumCulled = false;
    const fsScene = new THREE.Scene();
    fsScene.add(fsQuad);
    const fsCam = new THREE.Camera();
    const pass = (fs, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, vertexShader: 'out vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `precision highp float; precision highp sampler3D; in vec2 v; out vec4 o; ${fs}` });
    const down = pass('uniform sampler2D t; uniform vec2 px; uniform float cut; void main(){ vec3 s = vec3(0.0); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec3 q = min(texture(t, v + vec2(i, j) * px * 1.3).rgb, vec3(6.0)); s += max(q - cut, 0.0); } o = vec4(s / 9.0, 1.0); }', { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
    let lut = null;
    /** Crunch's table from any colour to the nearest of the game's 256. Made the first time it is wanted. */
    function lutTexture() {
      if (lut) return lut;
      const px = new Uint8Array(32 * 32 * 32 * 4);
      let o = 0;
      for (let b = 0; b < 32; b++) {
        for (let g = 0; g < 32; g++) {
          for (let r = 0; r < 32; r++, o += 4) {
            let best = 1e9;
            let bi = 1;
            for (let i = 1; i < 256; i++) {
              const e = (PAL[i * 3] - r * 8.23) ** 2 * 0.3 + (PAL[i * 3 + 1] - g * 8.23) ** 2 * 0.55 + (PAL[i * 3 + 2] - b * 8.23) ** 2 * 0.15;
              if (e < best) {
                best = e;
                bi = i;
              }
            }
            px[o] = PAL[bi * 3];
            px[o + 1] = PAL[bi * 3 + 1];
            px[o + 2] = PAL[bi * 3 + 2];
            px[o + 3] = 255;
          }
        }
      }
      lut = new THREE.Data3DTexture(px, 32, 32, 32);
      lut.format = THREE.RGBAFormat;
      lut.magFilter = lut.minFilter = THREE.NearestFilter;
      lut.needsUpdate = true;
      return lut;
    }
    const final = pass(`uniform sampler2D t, m0, m1, m2, m3; uniform sampler3D lut; uniform float bloom, pal; uniform vec2 res; uniform vec4 tint; uniform vec3 hurt;
      const float B[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
      void main(){
        vec3 c = texture(t, v).rgb + (texture(m0, v).rgb * 0.5 + texture(m1, v).rgb * 0.6 + texture(m2, v).rgb * 0.7 + texture(m3, v).rgb * 0.8) * bloom;
        c = 1.0 - exp(-c * 1.9);
        c = pow(c, vec3(1.0 / 2.2));
        vec2 q = v - 0.5; float edge = dot(q, q);
        c *= 1.0 - edge * 0.55;
        c = mix(c, tint.rgb * (0.35 + 0.65 * dot(c, vec3(0.4, 0.5, 0.1))), tint.a * (0.45 + edge * 1.6));
        // a hit reddens the side it came from
        c = mix(c, vec3(0.62, 0.02, 0.02), clamp(hurt.z * smoothstep(0.12, 0.62, dot(q, hurt.xy)), 0.0, 0.85));
        if (pal > 0.5) { ivec2 p = ivec2(v * res) & 3; c += (B[p.y * 4 + p.x] / 16.0 - 0.47) * 0.055; c = texture(lut, clamp(c, 0.0, 1.0) * (31.0 / 32.0) + 0.5 / 32.0).rgb; }
        o = vec4(c, 1.0);
      }`, { t: { value: null }, m0: { value: null }, m1: { value: null }, m2: { value: null }, m3: { value: null }, lut: { value: null }, bloom: { value: 0.6 }, pal: { value: 0 }, res: { value: new THREE.Vector2() }, tint: { value: new THREE.Vector4() }, hurt: { value: new THREE.Vector3() } });
    /** Fit the canvas to its parent in whole screen pixels per picture pixel, so every one of them is the same size. */
    function resize() {
      const box = canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(2, Math.round(box.clientWidth * dpr));
      const h = Math.max(2, Math.round(box.clientHeight * dpr));
      const rows = look === 'lamp' ? [400, 320, 256][slow] : LOOKS[look].rows;
      const k = Math.max(1, Math.round(h / rows));
      vw = Math.ceil(w / k);
      vh = Math.ceil(h / k);
      gl.setSize(vw, vh, false);
      canvas.style.width = `${(vw * k) / dpr}px`;
      canvas.style.height = `${(vh * k) / dpr}px`;
      if (rt) rt.dispose();
      for (const m of mips) m.dispose();
      const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
      rt = new THREE.WebGLRenderTarget(vw, vh, { ...opt, depthBuffer: true });
      mips = [1, 2, 3, 4].map((q) => new THREE.WebGLRenderTarget(Math.max(2, vw >> q), Math.max(2, vh >> q), opt));
      camera.aspect = gunCam.aspect = vw / vh;
      camera.updateProjectionMatrix();
      gunCam.updateProjectionMatrix();
      G.px.value = vh / (2 * Math.tan((FOV * Math.PI) / 360));
    }

    // ================================================================ one frame
    let time = 0;
    let lastHealth = 100;
    const hurt = { x: 0, y: 0, k: 0 };
    let roll = 0;
    /** view: { alpha, dt, gun: draw the gun, sway: { x, y } mouse speed, still: a menu picture, nobody at home }. */
    function frame(sim, view) {
      const { alpha, dt } = view;
      const p = sim.player;
      time += dt;
      stepT = dt;
      frameNo++;
      G.time.value = time;
      G.slagFrame.value = layerOf.slag0 + (Math.floor(time * 3) & 3);
      G.sludgeFrame.value = layerOf.sludge0 + (Math.floor(time * 2) & 3);
      G.slagPulse.value = 1 + Math.sin(time * 2.3) * 0.1 + Math.sin(time * 5.1) * 0.05;
      G.bump.value = LOOKS[look].bump;

      // the eye: feet, stairs smoothed out, a dip on landing, a slow nod while running, and a stagger from blasts
      const yaw = p.pAngle + BS.normAngle(p.angle - p.pAngle) * alpha;
      const pitch = lerp(p.pPitch, p.pitch, alpha);
      const ex = lerp(p.px, p.x, alpha);
      const ez = lerp(p.py, p.y, alpha);
      const ey = lerp(p.pz, p.z, alpha) + lerp(p.pSmooth, p.smooth, alpha) + p.eye - p.land + (p.dead ? 0 : Math.sin(p.bobPhase * 2) * 0.011 * p.bobAmp);
      const side = (-Math.sin(yaw) * (p.x - p.px) + Math.cos(yaw) * (p.y - p.py)) * BS.TICRATE;
      roll += ((p.dead ? 0.5 : -side * 0.0045) - roll) * Math.min(1, dt * (p.dead ? 3 : 9));
      const sh = fx.shake * fx.shake * 0.05;
      const jolt = (k) => (dt > 0 ? (rnd() - 0.5) * 2 * sh * k : 0);
      const kick = gun && !p.dead ? Math.exp(-p.ws.since * 0.35) * { pick: 0, pistol: 0.008, scattergun: 0.03, spinner: 0.005, thumper: 0.032, sunlamp: 0.003 }[gun.id] : 0;
      camera.position.set(ex, ey, ez);
      camera.rotation.set(pitch + kick + jolt(1), -yaw - Math.PI / 2 + jolt(1), roll + jolt(0.7));
      camera.updateMatrixWorld();
      gunCam.position.copy(camera.position);
      gunCam.rotation.copy(camera.rotation);
      sky.position.copy(camera.position);
      sky.visible = sim.L.sky;
      G.lampPos.value.set(ex, ey + 0.1, ez);
      camera.getWorldDirection(G.lampDir.value);

      lights.length = 0;
      haloN = 0;
      shadowN = 0;
      syncMonsters(sim, alpha, dt, time);
      stepDebris(sim, dt);
      syncItems(sim, time, camera.rotation.y, pitch);
      syncDecor(sim, dt);

      // the gun
      const showGun = view.gun && !(p.dead && p.ws.y >= 1);
      gunFlash = Math.max(0, gunFlash - dt * 14);
      if (showGun) {
        const ws = p.ws;
        const id = BS.WEAPONS[p.weapon].id;
        holdGun(id);
        if (gun.lagX === undefined) gun.lagX = gun.lagY = 0;
        gun.lagX += (clamp(view.sway.x, -1, 1) - gun.lagX) * Math.min(1, dt * 10);
        gun.lagY += (clamp(view.sway.y, -1, 1) - gun.lagY) * Math.min(1, dt * 10);
        const air = p.ground ? 0 : clamp(p.vz * BS.TICRATE, -5, 5);
        const bx = Math.sin(p.bobPhase) * p.bobAmp;
        const by = Math.abs(Math.cos(p.bobPhase)) * p.bobAmp;
        gun.pose(ws.since + (ws.since < 900 ? alpha : 0), ws.state === 'fire', lerp(ws.py, ws.y, alpha), { x: bx * 0.011 - gun.lagX * 0.02, y: -by * 0.009 - air * 0.0035 - p.land * 0.35 + Math.sin(time * 1.5) * 0.0015 + gun.lagY * 0.012, rx: -air * 0.008 + gun.lagY * 0.05, ry: gun.lagX * 0.09 }, dt);
        gunCam.updateMatrixWorld(true);
        if (frameNo % 3 === 0) {
          lightObject(gunMat, ex, ey - 0.05, ez, 1.25);
          const u = gunMat.uniforms.objLight.value;
          u.x += 0.07;
          u.y += 0.07;
          u.z += 0.08;
          gunGlow.uniforms.objLight.value.copy(u);
        }
        if (ws.shots !== shots) {
          if (ws.shots > shots) onShot(id, p);
          shots = ws.shots;
        }
        if (waitCase > 0 && (waitCase -= dt) <= 0) {
          const m = muzzleAt(-0.22);
          fx.casing(m.x, m.y + 0.02, m.z, -Math.sin(yaw), Math.cos(yaw), caseAt === 1);
        }
        gun.muzzle.getWorldPosition(V);
        gunCam.worldToLocal(V);
        star.position.copy(V);
        star.scale.setScalar((star.userData.size || 0.2) * (0.6 + 0.5 * gunFlash));
        star.rotation.z = starMat.uniforms.seed.value;
        starMat.uniforms.k.value = gunFlash;
        if (gunFlash > 0.02) addLight(ex + Math.cos(yaw) * 0.55, ey + 0.05 + Math.sin(pitch) * 0.5, ez + Math.sin(yaw) * 0.55, (SHOT[id] || SHOT.pistol).light, gunTint[0] * gunFlash, gunTint[1] * gunFlash, gunTint[2] * gunFlash);
        if (id === 'sunlamp') addLight(ex + Math.cos(yaw) * 0.4, ey - 0.1, ez + Math.sin(yaw) * 0.4, 2.4, 0.5, 0.42, 0.24);
      }
      star.visible = showGun && gunFlash > 0.02;

      syncShots(sim, alpha, dt, time);
      syncGroups(sim, alpha, time);
      lampLight(sim, time);
      for (const f of fx.flashes) {
        const k = 1 - f.t / f.max;
        addLight(f.x, f.y, f.z, f.r, f.col[0] * k, f.col[1] * k, f.col[2] * k);
      }
      if (dt > 0) {
        fx.step(dt, camera.position);
        for (let i = cur.later.length - 1; i >= 0; i--) if ((cur.later[i].t -= dt) <= 0) cur.later.splice(i, 1)[0].fn();
      }
      lights.sort((a, b) => b.k - a.k);
      for (let i = 0; i < DL; i++) {
        const l = lights[i];
        G.dlPos.value[i].set(l ? l.x : 0, l ? l.y : -99, l ? l.z : 0, l ? l.r : 1);
        G.dlCol.value[i].set(l ? l.cr : 0, l ? l.cg : 0, l ? l.cb : 0);
      }
      shadows.count = shadowN;
      shadows.instanceMatrix.needsUpdate = shadows.instanceColor.needsUpdate = true;
      haloGeo.setDrawRange(0, haloN);
      for (const a of ['position', 'col', 'size']) haloGeo.attributes[a].needsUpdate = true;

      // what the state of your health does to the picture
      if (p.health < lastHealth && !view.still) {
        hurt.k = clamp(hurt.k + (lastHealth - p.health) / 22, 0.35, 1.3);
        hurt.x = Math.sin(p.hurtAngle);
        hurt.y = -Math.cos(p.hurtAngle) * 0.6;
      }
      lastHealth = p.health;
      hurt.k *= Math.exp(-dt * 3.2);
      const u = final.uniforms;
      u.hurt.value.set(hurt.x, hurt.y, view.still ? 0 : hurt.k);
      const dmg = Math.min(1, p.damageCount / 45);
      const got = Math.min(1, p.bonusCount / 10);
      if (view.still) u.tint.value.set(0, 0, 0, 0);
      else if (p.dead) u.tint.value.set(0.8, 0.03, 0.02, 0.55);
      else if (dmg > 0.02) u.tint.value.set(1, 0.05, 0.03, 0.5 * dmg);
      else if (p.wet === 1) u.tint.value.set(1, 0.4, 0.08, 0.4); // in the slag
      else if (p.wet) u.tint.value.set(0.35, 0.9, 0.12, 0.25);
      else u.tint.value.set(1, 0.8, 0.3, 0.22 * got);

      gl.setRenderTarget(rt);
      gl.setClearColor(0x000000, 1);
      gl.clear();
      gl.render(scene, camera);
      if (showGun) {
        gl.clearDepth();
        gl.render(gunScene, gunCam);
      }
      let src = rt;
      mips.forEach((m, k) => {
        down.uniforms.t.value = src.texture;
        down.uniforms.px.value.set(1 / src.width, 1 / src.height);
        down.uniforms.cut.value = k === 0 ? 0.55 : 0;
        fsQuad.material = down;
        gl.setRenderTarget(m);
        gl.render(fsScene, fsCam);
        src = m;
      });
      u.t.value = rt.texture;
      mips.forEach((m, k) => (u[`m${k}`].value = m.texture));
      u.lut.value = lutTexture();
      u.bloom.value = LOOKS[look].bloom;
      u.pal.value = LOOKS[look].palette;
      u.res.value.set(vw, vh);
      fsQuad.material = final;
      gl.setRenderTarget(null);
      gl.render(fsScene, fsCam);
    }

    return {
      setLevel, event, frame, resize,
      setLook(name) {
        look = LOOKS[name] ? name : 'lamp';
        resize();
      },
      /** Fewer rows, for a PC that cannot keep up. Returns false when there is nothing left to give. */
      ease() {
        if (look !== 'lamp' || slow >= 2) return false;
        slow++;
        resize();
        return true;
      },
      get size() {
        return [vw, vh];
      },
      dispose() {
        clearLevel();
        if (rt) rt.dispose();
        for (const m of mips) m.dispose();
        texArray.dispose();
        gl.dispose();
        gl.forceContextLoss();
      },
      scene, camera, fx, models, gl, layerOf,
      get level() {
        return cur;
      },
    };
  };
})(window.WorkGames);
