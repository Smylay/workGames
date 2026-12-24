// Chess, Frost & Ember look: a 3D board where a frozen sea meets a lava field. It reads the game through G and
// changes nothing in it. The pieces (pieces.js) and the ground (ground.js) are made by dev/art/chess.py. All
// lighting is worked out in the shaders below, and the soft shadows are pictures, so it stays quick without a
// strong graphics card. If it still can't keep up it draws fewer dots, then stops the snow and the sparks, and in
// the end asks for the Classic board.
(function (C) {
  'use strict';
  const KINDS = ' PNBRQK';
  const SCALE = 1 / 16000;
  let ready = null;
  let shapes = null; // { frost: { P: geometry… }, ember: … }
  let pictures = null;
  let faces = null; // small pictures of the pieces, for the panel
  let quality = 0; // 0 is best; kept for the next game

  C.loadFrost = () => {
    ready = ready || (async () => {
      const THREE = window.THREE;
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) throw new Error('No WebGL here');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (info && /swiftshader|llvmpipe|basic render|software/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) quality = 3; // no graphics card: start low
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();

      const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      shapes = {};
      for (const army of ['frost', 'ember']) {
        shapes[army] = {};
        for (const [kind, m] of Object.entries(C.MODELS[army])) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(bytes(m.p).buffer), 3));
          g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(m.q).buffer), 3, true));
          g.setAttribute('extra', new THREE.BufferAttribute(bytes(m.c), 2, true));
          g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(m.i).buffer), 1));
          g.computeBoundingSphere();
          shapes[army][kind] = g;
        }
      }
      pictures = await WorkGames.kit.images({ ...C.PICTURES, shadows: C.MODELS.shadows });
      await Promise.all(['20px "Chess Title"', '700 20px "Chess Text"'].map((f) => document.fonts.load(f).catch(() => {})));
    })();
    ready.catch(() => (ready = null));
    return ready;
  };

  // ------------------------------------------------------------------ shaders
  const COMMON = `
    precision highp float;
    uniform float uTime;
    const vec3 MOON = vec3(-0.520, 0.780, 0.348);
    const vec3 FIRE = vec3(0.10, 0.28, -0.955);
    vec3 heat(float h) { return vec3(1.15 * pow(h, 0.7), 0.50 * pow(h, 1.9), 0.13 * pow(h, 4.0)); }
    vec3 finish(vec3 c) { c = c / (1.0 + 0.22 * c); return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
    // What the ice mirrors: a night sky with a moon, and the glow of the lava on the horizon.
    vec3 sky(vec3 d) {
      vec3 c = mix(vec3(0.015, 0.045, 0.10), vec3(0.12, 0.27, 0.46), smoothstep(-0.2, 0.9, d.y));
      c += vec3(0.42, 0.70, 0.95) * smoothstep(0.16, 0.0, abs(d.y - 0.42 - 0.12 * d.x)) * 0.75;
      c += vec3(0.95, 1.05, 1.15) * 2.6 * smoothstep(0.86, 0.95, dot(d, MOON));
      c += vec3(1.0, 0.30, 0.05) * 1.25 * smoothstep(0.30, 1.0, dot(d, FIRE));
      return c;
    }`;
  const PIECE_VERTEX = `
    attribute vec2 extra;
    uniform float uTime;
    varying vec3 vL; varying vec3 vM; varying vec3 vW; varying vec3 vN; varying vec2 vE;
    void main() {
      vL = position * ${SCALE.toExponential(4)};
      vM = normal;
      vE = extra;
      vec4 w = modelMatrix * vec4(position, 1.0);
      #ifdef EMBER
        // Flames lean about.
        float loose = smoothstep(0.98, 0.55, extra.y) * step(0.5, extra.y);
        w.x += loose * 0.030 * sin(uTime * 7.0 + w.x * 9.0 + w.z * 5.0);
        w.z += loose * 0.024 * sin(uTime * 5.6 + w.x * 4.0 - w.z * 8.0);
      #endif
      vW = w.xyz;
      vN = mat3(modelMatrix) * normal;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const PIECE_FRAGMENT = `
    ${COMMON}
    uniform sampler2D uStone; uniform float uDie; uniform float uLit; uniform float uPhase;
    varying vec3 vL; varying vec3 vM; varying vec3 vW; varying vec3 vN; varying vec2 vE;
    vec3 stone(vec3 p, vec3 n) {
      vec3 k = pow(abs(n), vec3(4.0));
      k /= k.x + k.y + k.z;
      return texture2D(uStone, p.zy).rgb * k.x + texture2D(uStone, p.xz).rgb * k.y + texture2D(uStone, p.xy).rgb * k.z;
    }
    void main() {
      vec3 n = normalize(vN);
      vec3 v = normalize(cameraPosition - vW);
      vec3 s = stone(vL * 1.15 + uPhase, normalize(vM));
      float open = vE.x;
      float facing = max(dot(n, v), 0.0);
      float rim = pow(1.0 - facing, 3.0);
      float moon = max(dot(n, MOON), 0.0);
      float fire = max(dot(n, FIRE), 0.0);
      vec3 c;
      #ifdef EMBER
        n = normalize(n + (s.g - 0.5) * 0.55 * vec3(1.0, 0.4, -0.8));
        moon = max(dot(n, MOON), 0.0);
        vec3 rock = vec3(0.052, 0.043, 0.045) * (0.35 + 1.2 * s.g);
        c = rock * (0.20 + 0.50 * open) * vec3(0.75, 0.9, 1.15) + rock * open * (moon * vec3(1.45, 1.62, 1.85) + fire * vec3(2.2, 0.75, 0.20));
        vec3 h = normalize(v + MOON);
        c += vec3(0.20, 0.24, 0.30) * pow(max(dot(n, h), 0.0), 26.0) * open;
        c += rim * open * (vec3(0.10, 0.14, 0.22) + vec3(0.42, 0.12, 0.02));
        float beat = 0.80 + 0.20 * sin(uTime * 1.7 + vL.y * 6.0 + uPhase * 9.0);
        float crack = smoothstep(0.14, 0.80, s.r) * (1.15 - 0.42 * vL.y) * beat + 0.10 * s.r;
        c += heat(clamp(crack + uLit * 0.5, 0.0, 1.2)) * smoothstep(0.08, 0.36, crack) * 1.5;
        float hot = vE.y;
        if (hot > 0.30) c = mix(c, heat(clamp(1.5 * hot - 0.42 + 0.10 * sin(uTime * 9.0 + vW.x * 13.0 + vL.y * 10.0), 0.0, 1.2)) * (1.05 + 0.4 * facing), smoothstep(0.30, 0.55, hot));
        float edge = s.g * 0.7 + 0.3 * vL.y;
      #else
        // Ice: white where the moon falls on a face, deep blue where you look into it, and what it mirrors on top.
        n = normalize(n + (s.b - 0.5) * 0.16 * vec3(1.0, 0.0, 0.7));
        moon = max(dot(n, MOON), 0.0);
        float lit = smoothstep(0.10, 0.95, moon);
        vec3 body = mix(vec3(0.030, 0.140, 0.330), vec3(0.150, 0.430, 0.740), 0.35 + 0.65 * (1.0 - facing));
        body += sky(refract(-v, n, 0.76)) * vec3(0.30, 0.55, 0.80) * 0.45;
        body = mix(body, vec3(0.92, 1.06, 1.16), lit * lit * (0.74 + 0.26 * s.b));
        body += vec3(0.95, 0.34, 0.08) * fire * 0.30 * open;
        c = body * (0.22 + 0.80 * open);
        c += sky(reflect(-v, n)) * (0.10 + 1.0 * rim) * (0.35 + 0.65 * open);
        c += vec3(0.50, 0.82, 1.05) * rim * 0.60;
        c = mix(c, vec3(0.10, 0.75, 1.15) * (1.0 + 0.25 * sin(uTime * 2.0 + uPhase * 9.0)), min(1.0, vE.y * 1.25) * (0.45 + 0.4 * facing));
        c += vec3(0.20, 0.55, 0.80) * uLit * 0.6;
        float edge = s.b * 0.7 + 0.3 * vL.y;
      #endif
      if (uDie > 0.0) {
        float left = edge * 0.9 + 0.12 - uDie * 1.15;
        if (left < 0.0) discard;
        #ifdef EMBER
          c += heat(1.0) * smoothstep(0.12, 0.0, left) * 1.6;
        #else
          c += vec3(0.5, 0.9, 1.2) * smoothstep(0.12, 0.0, left) * 1.3;
        #endif
      }
      gl_FragColor = vec4(finish(c), 1.0);
    }`;
  const FLAT_VERTEX = `
    varying vec2 vUv; varying vec3 vW;
    void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const BOARD_FRAGMENT = `
    ${COMMON}
    uniform sampler2D uMap; uniform sampler2D uMarks; uniform vec2 uCursor; uniform vec4 uWave; uniform float uWaveSide;
    varying vec2 vUv; varying vec3 vW;
    void main() {
      vec3 t = texture2D(uMap, vUv).rgb;
      vec3 c = pow(t, vec3(2.2)) * mix(1.0, 0.76, smoothstep(0.25, 0.75, t.b));
      vec3 v = normalize(cameraPosition - vW);
      c += sky(reflect(-v, vec3(0.0, 1.0, 0.0))) * (0.012 + 0.06 * t.b);
      vec2 p = vec2(vW.x + 4.0, 4.0 - vW.z);
      if (p.x > 0.0 && p.y > 0.0 && p.x < 8.0 && p.y < 8.0) {
        vec4 m = texture2D(uMarks, (floor(p) + 0.5) / 8.0);
        vec2 q = abs(fract(p) - 0.5) * 2.0;
        float e = max(q.x, q.y);
        float r = length(q);
        float beat = 0.5 + 0.5 * sin(uTime * 3.2);
        float inside = smoothstep(0.985, 0.95, e);
        vec3 gold = vec3(0.95, 0.62, 0.16);
        vec3 jade = vec3(0.10, 0.95, 0.52);
        // The last move: a gold edge. The piece you hold: jade. Where it can go: a dot, or a ring round a victim.
        if (m.r > 0.5) c = mix(c, gold, inside * (0.20 + 0.55 * smoothstep(0.62, 0.97, e)));
        if (m.b > 0.75) c = mix(c, jade, inside * (0.30 + 0.55 * smoothstep(0.60, 0.97, e)));
        else if (m.b > 0.25) c = mix(c, jade, inside * (0.22 + 0.16 * beat + 0.5 * smoothstep(0.70, 0.97, e)));
        if (m.g > 0.75) c = mix(c, jade, inside * smoothstep(0.80, 0.88, r) * 0.85);
        else if (m.g > 0.25) c = mix(c, jade * 1.05, smoothstep(0.34, 0.27, r) * 0.88);
        if (m.a > 0.5) c = mix(c, vec3(1.0, 0.03, 0.05), inside * (0.45 + 0.35 * beat) * smoothstep(0.15, 0.9, r));
        if (floor(p) == uCursor) c = mix(c, vec3(1.0), smoothstep(0.80, 0.86, e) * inside * 0.95);
      }
      // A won game: the winner's weather runs over the board.
      if (uWave.w > 0.0) {
        float d = length(vW.xz - uWave.xy) - uWave.z;
        vec3 w = mix(vec3(0.35, 0.75, 1.0), vec3(1.0, 0.28, 0.04), uWaveSide);
        c = mix(c, w * (0.35 + 0.65 * t.b + 0.25 * t.r), smoothstep(0.4, -1.6, d) * 0.42 * uWave.w);
        c += w * smoothstep(0.55, 0.0, abs(d)) * 1.3 * uWave.w;
      }
      gl_FragColor = vec4(finish(c), 1.0);
    }`;
  const LAND_FRAGMENT = `
    ${COMMON}
    uniform sampler2D uMap;
    varying vec2 vUv; varying vec3 vW;
    void main() {
      vec3 c = pow(texture2D(uMap, vUv).rgb, vec3(2.2));
      float hot = smoothstep(0.02, 0.30, c.r - c.b * 1.5);
      c *= 0.80 + hot * (0.35 + 0.22 * sin(uTime * 0.9 + vW.x * 0.8 + sin(vW.z * 1.1 + uTime * 0.3) * 2.0));
      float far = smoothstep(6.5, 16.0, length(vW.xz));
      c = mix(c, mix(vec3(0.022, 0.050, 0.095), vec3(0.055, 0.016, 0.010), smoothstep(2.0, -2.0, vW.z)), far * 0.93);
      gl_FragColor = vec4(finish(c), 1.0);
    }`;
  const SIDE_FRAGMENT = `
    ${COMMON}
    uniform sampler2D uMap; varying vec2 vUv; varying vec3 vW;
    void main() { gl_FragColor = vec4(finish(pow(texture2D(uMap, vUv).rgb, vec3(2.2)) * (0.35 + 0.65 * smoothstep(-0.44, -0.05, vW.y))), 1.0); }`;
  const SHADOW_FRAGMENT = `
    precision mediump float;
    uniform sampler2D uMap; uniform float uStrength; varying vec2 vUv;
    void main() { gl_FragColor = vec4(0.008, 0.014, 0.035, texture2D(uMap, vUv).r * uStrength); }`;
  // Snow over one half, sparks over the other: every flake finds its own way from its number and the time.
  const AIR_VERTEX = `
    attribute vec4 seed; uniform float uTime; uniform float uSize; varying vec4 vC;
    void main() {
      float ember = step(0.5, seed.w);
      float t = fract(seed.z + uTime * mix(0.035, 0.085, ember) * (0.7 + 0.6 * seed.x));
      vec3 p = vec3((seed.x - 0.5) * 20.0, mix(7.0 - 7.6 * t, -0.4 + 5.0 * t, ember), mix(0.5 + 9.0 * seed.y, -0.5 - 9.0 * seed.y, ember));
      p.x += sin(uTime * 0.7 + seed.z * 40.0) * 0.5;
      p.z += cos(uTime * 0.5 + seed.x * 30.0) * 0.4;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      gl_PointSize = uSize * mix(0.10, 0.075, ember) * (0.5 + seed.y) / gl_Position.w;
      float a = smoothstep(0.0, 0.15, t) * smoothstep(1.0, 0.7, t);
      vC = mix(vec4(0.85, 0.94, 1.0, 0.55 * a), vec4(1.0, 0.55 - 0.3 * t, 0.12, 0.95 * a), ember);
    }`;
  const BURST_VERTEX = `
    attribute vec4 seed; uniform float uAge; uniform float uSize; uniform vec3 uAt; uniform float uEmber; uniform float uBig; varying vec4 vC;
    void main() {
      float t = uAge * (0.8 + 0.5 * seed.w);
      vec3 way = vec3(cos(seed.x * 6.283) * seed.y, 0.35 + seed.z, sin(seed.x * 6.283) * seed.y);
      vec3 p = uAt + vec3(0.0, 0.15 + 0.6 * seed.w * uBig, 0.0) + way * vec3(1.5, 2.1, 1.5) * uBig * t * (1.0 - 0.25 * t);
      p.y -= mix(2.6, 0.5, uEmber) * t * t;
      p.y = max(p.y, 0.03);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      gl_PointSize = uSize * (0.05 + 0.10 * seed.w) * (1.0 - 0.5 * uAge) / gl_Position.w;
      float a = smoothstep(1.0, 0.55, uAge);
      vC = mix(vec4(0.75, 0.92, 1.0, a), vec4(1.0, 0.62 - 0.45 * uAge, 0.16 * (1.0 - uAge), a), uEmber);
    }`;
  const DOT_FRAGMENT = `
    precision mediump float; varying vec4 vC;
    void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(1.0, 0.25, r)); }`;

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const RATIOS = [2, 1.25, 1, 0.75, 0.55]; // dots per point of the screen, at each quality

  C.frost = function frost(G) {
    const THREE = window.THREE;
    const { stage, h, R } = G;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dice = 11; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 20; i++) random();

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x04070d, 1);
    const canvas = renderer.domElement;
    canvas.className = 'fe-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    G.root.prepend(canvas); // behind everything, the panel too: the ground goes on under it
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 80);

    const time = { value: 0 };
    const size = { value: 1 }; // how many dots a thing one square wide takes at a distance of one
    const texture = (img, { tile = false, mips = true } = {}) => {
      const t = new THREE.Texture(img);
      t.wrapS = t.wrapT = tile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.generateMipmaps = mips;
      t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      t.anisotropy = quality < 3 ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
      t.needsUpdate = true;
      return t;
    };
    const maps = { board: texture(pictures.board), sides: texture(pictures.sides), land: texture(pictures.land), stone: texture(pictures.stone, { tile: true }), shadows: texture(pictures.shadows, { mips: false }) };
    const flat = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({ vertexShader: FLAT_VERTEX, fragmentShader, uniforms: { uTime: time, ...uniforms }, ...more });

    // ---------------------------------------------------------------- the ground and the board
    const land = new THREE.Mesh(new THREE.PlaneGeometry(34, 34).rotateX(-Math.PI / 2), flat(LAND_FRAGMENT, { uMap: { value: maps.land } }));
    land.position.y = -0.43;
    const marks = new THREE.DataTexture(new Uint8Array(256), 8, 8);
    marks.needsUpdate = true;
    const boardLook = flat(BOARD_FRAGMENT, { uMap: { value: maps.board }, uMarks: { value: marks }, uCursor: { value: new THREE.Vector2(-1, -1) }, uWave: { value: new THREE.Vector4(0, 0, 0, 0) }, uWaveSide: { value: 0 } });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(9.72, 9.72).rotateX(-Math.PI / 2), boardLook);
    scene.add(land, board);
    const sideLook = flat(SIDE_FRAGMENT, { uMap: { value: maps.sides } });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.PlaneGeometry(9.72, 0.435);
      const uv = g.attributes.uv;
      for (let k = 0; k < 4; k++) uv.setY(k, 1 - (i + (uv.getY(k) ? 0.22 : 0.99)) / 4);
      const wall = new THREE.Mesh(g, sideLook);
      wall.position.set(4.86 * Math.sin((i * Math.PI) / 2), -0.2175, 4.86 * Math.cos((i * Math.PI) / 2));
      wall.rotation.y = (i * Math.PI) / 2;
      scene.add(wall);
    }

    // ---------------------------------------------------------------- the armies
    const looksOf = {};
    for (const army of ['frost', 'ember']) {
      looksOf[army] = new THREE.ShaderMaterial({
        vertexShader: PIECE_VERTEX,
        fragmentShader: PIECE_FRAGMENT,
        defines: army === 'ember' ? { EMBER: 1 } : {},
        uniforms: { uTime: time, uStone: { value: maps.stone }, uDie: { value: 0 }, uLit: { value: 0 }, uPhase: { value: 0 } },
      });
    }
    const shadowLook = new THREE.ShaderMaterial({ vertexShader: FLAT_VERTEX, fragmentShader: SHADOW_FRAGMENT, uniforms: { uMap: { value: maps.shadows }, uStrength: { value: 1 } }, transparent: true, depthWrite: false });
    const shadowShapes = {};
    for (const [row, army] of ['frost', 'ember'].entries()) {
      for (let k = 1; k < 7; k++) {
        const g = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2);
        const uv = g.attributes.uv;
        for (let i = 0; i < 4; i++) uv.setXY(i, (k - 1 + uv.getX(i)) / 6, (1 - row + uv.getY(i)) / 2);
        shadowShapes[army + k] = g;
      }
    }
    function dress(mesh, look, own) {
      mesh.onBeforeRender = () => {
        look.uniforms.uDie.value = own.die;
        look.uniforms.uLit.value = own.lit;
        look.uniforms.uPhase.value = own.phase;
        look.uniformsNeedUpdate = true;
      };
    }
    for (const [army, kind, x, z, size, turn] of [
      ['frost', 'rock0', -7.6, 3.6, 1.5, 0], ['frost', 'rock1', 7.7, 4.6, 1.7, 1], ['frost', 'rock1', -9.6, 1.4, 1.2, 2], ['frost', 'rock0', 9.9, 1.8, 1.3, 3], ['frost', 'rock0', -5.2, 8.6, 1.5, 4], ['frost', 'rock1', 4.6, 9.2, 1.4, 5], ['frost', 'rock1', 0.4, 10.4, 1.7, 0.5],
      ['ember', 'rock0', 7.5, -3.4, 1.5, 0], ['ember', 'rock1', -7.7, -4.4, 1.7, 1], ['ember', 'rock1', 9.8, -1.2, 1.2, 2], ['ember', 'rock0', -9.8, -1.6, 1.3, 3], ['ember', 'rock0', 5.0, -8.6, 1.5, 4], ['ember', 'rock1', -4.4, -9.2, 1.4, 5], ['ember', 'rock1', -0.6, -10.6, 1.7, 0.5],
    ]) {
      const mesh = new THREE.Mesh(shapes[army][kind], looksOf[army]);
      mesh.position.set(x, -0.45, z);
      mesh.scale.setScalar(SCALE * size);
      mesh.rotation.y = turn;
      dress(mesh, looksOf[army], { die: 0, lit: 0, phase: turn * 0.37 });
      scene.add(mesh);
    }

    const X = (s) => (s & 7) - 3.5;
    const Z = (s) => 3.5 - (s >> 4);
    const men = new Map(); // id → { v, s, mesh, shadow, die, lit, x, y, z }
    function clothe(man, v) {
      if (man.mesh) scene.remove(man.mesh, man.shadow);
      const army = v & 8 ? 'ember' : 'frost';
      man.v = v;
      man.mesh = new THREE.Mesh(shapes[army][KINDS[v & 7]], looksOf[army]);
      man.mesh.scale.setScalar(SCALE);
      dress(man.mesh, looksOf[army], man);
      man.shadow = new THREE.Mesh(shadowShapes[army + (v & 7)], shadowLook);
      man.shadow.renderOrder = 1;
      man.mesh.renderOrder = 2;
      man.shadow.onBeforeRender = () => {
        shadowLook.uniforms.uStrength.value = (1 - man.die) * Math.max(0, 1 - man.y * 0.75);
        shadowLook.uniformsNeedUpdate = true;
      };
      scene.add(man.shadow, man.mesh);
    }
    function set(man) {
      man.mesh.position.set(man.x, man.y, man.z);
      man.shadow.position.set(man.x + man.y * 0.35, 0.012, man.z - man.y * 0.1);
      man.mesh.visible = man.shadow.visible = man.die < 1;
    }

    // ---------------------------------------------------------------- the air
    const points = (n, vertexShader, uniforms) => {
      const g = new THREE.BufferGeometry();
      const seeds = Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 && vertexShader === AIR_VERTEX ? Number(i % 8 === 3) : random()));
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
      const o = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader, fragmentShader: DOT_FRAGMENT, uniforms: { uTime: time, uSize: size, ...uniforms }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      o.frustumCulled = false;
      o.renderOrder = 4;
      scene.add(o);
      return o;
    };
    const air = points(190, AIR_VERTEX, {});
    const bursts = Array.from({ length: 3 }, () => {
      const o = points(90, BURST_VERTEX, { uAge: { value: 0 }, uAt: { value: new THREE.Vector3() }, uEmber: { value: 0 }, uBig: { value: 1 } });
      o.visible = false;
      return o;
    });
    let nextBurst = 0;
    function burst(man, big = 1) {
      if (calm) return;
      const o = bursts[nextBurst++ % bursts.length];
      const u = o.material.uniforms;
      u.uAt.value.set(man.x, man.y, man.z);
      u.uEmber.value = man.v & 8 ? 1 : 0;
      u.uBig.value = big;
      o.visible = true;
      play(o, 0.95 * Math.sqrt(big), (t) => (u.uAge.value = t), () => (o.visible = false));
    }

    // The way of a hint: an arrow lying on the board.
    const arrowLook = new THREE.MeshBasicMaterial({ color: 0x35f0a0, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide });
    const arrow = new THREE.Mesh(new THREE.BufferGeometry(), arrowLook);
    arrow.position.y = 0.03;
    arrow.renderOrder = 3;
    arrow.visible = false;
    scene.add(arrow);
    function point(a, b) {
      arrow.visible = Boolean(b >= 0);
      if (!arrow.visible) return;
      const dx = X(b) - X(a);
      const dz = Z(b) - Z(a);
      const d = Math.hypot(dx, dz);
      const [w, head] = [0.085, 0.42];
      const shape = new THREE.Shape([[0.42, -w], [d - head, -w], [d - head, -0.24], [d - 0.04, 0], [d - head, 0.24], [d - head, w], [0.42, w]].map(([x, y]) => new THREE.Vector2(x, y)));
      arrow.geometry.dispose();
      arrow.geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      arrow.position.set(X(a), 0.03, Z(a));
      arrow.rotation.y = -Math.atan2(dz, dx);
    }

    // ---------------------------------------------------------------- the camera
    let yaw = 0;
    let turned = false;
    const mid = new THREE.Vector3();
    /** Come as near as the board, with everything standing on it, still fits its place on the page. */
    function aim() {
      const w = canvas.clientWidth;
      const tall = canvas.clientHeight;
      if (!w || !tall) return;
      const place = stage.getBoundingClientRect();
      const page = canvas.getBoundingClientRect();
      const room = { w: place.width - 12, h: place.height - 12 };
      const lean = Math.min(1, Math.max(0, (1.25 - room.w / room.h) / 0.55));
      const pitch = ((51 + 9 * lean) * Math.PI) / 180;
      camera.aspect = w / tall;
      camera.clearViewOffset();
      const marks_ = [[-4.86, 0, 4.86], [4.86, 0, 4.86], [-4.86, 0, -4.86], [4.86, 0, -4.86], [-3.5, 0.95, -3.6], [3.5, 0.95, -3.6], [0, 1.38, -3.5], [-4.86, -0.4, 4.86], [4.86, -0.4, 4.86]];
      let near = 8;
      let far = 60;
      let box = null;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const put = (d) => {
        camera.position.set(s * Math.cos(pitch) * d, Math.sin(pitch) * d, c * Math.cos(pitch) * d);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        box = { x: 0, lo: 9e9, hi: -9e9 };
        for (const [x, y, z] of marks_) {
          mid.set(x * c + z * s, y, -x * s + z * c).project(camera);
          box.x = Math.max(box.x, (Math.abs(mid.x) * w) / 2);
          box.lo = Math.min(box.lo, (mid.y * tall) / 2);
          box.hi = Math.max(box.hi, (mid.y * tall) / 2);
        }
        return box.x * 2 <= room.w && box.hi - box.lo <= room.h;
      };
      for (let i = 0; i < 22; i++) {
        const d = (near + far) / 2;
        if (put(d)) far = d;
        else near = d;
      }
      put(far);
      const x = w / 2 - (place.left + place.width / 2 - page.left);
      const y = tall / 2 - (place.top + place.height / 2 - page.top) - (box.hi + box.lo) / 2;
      camera.setViewOffset(w, tall, x, y, w, tall);
      camera.updateProjectionMatrix();
      size.value = (tall * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      dirty = true;
    }
    function resize() {
      const w = canvas.clientWidth;
      const tall = canvas.clientHeight;
      if (!w || !tall) return;
      renderer.setPixelRatio(Math.min(RATIOS[quality], window.devicePixelRatio || 1));
      renderer.setSize(w, tall, false);
      aim();
    }

    // ---------------------------------------------------------------- time
    let dirty = true;
    const moving = new Map(); // thing → { from, long, step, done }: one motion each
    function play(thing, long, step, done, wait = 0) {
      moving.set(thing, { from: performance.now() + wait * 1000, long: long * 1000, step, done });
    }
    let last = 0;
    let frame = 0;
    let slow = 0;
    let counted = 0;
    let skip = 8; // the first frames are slow anywhere: shaders are being built
    const lively = () => !calm && quality < 4;
    const loop = WorkGames.kit.loop(G.signal, (_, now) => {
      frame += 1;
      const t = performance.now();
      const busy = moving.size > 0;
      for (const [thing, m] of [...moving]) {
        const k = Math.min(1, (t - m.from) / m.long);
        if (k < 0) continue;
        m.step(k);
        if (k >= 1) {
          if (moving.get(thing) === m) moving.delete(thing);
          if (m.done) m.done();
        }
      }
      // Snow and sparks at half speed: nobody sees the difference, and a laptop stays cool.
      if (!busy && !dirty && !(lively() && frame % 2 === 0)) {
        if (!lively()) last = 0; // nothing is measured while nothing moves
        return;
      }
      dirty = false;
      time.value = calm ? 4 : (t / 1000) % 4000;
      renderer.render(scene, camera);
      if (busy) judge(now);
      else if (lively()) judge(now, 2);
      else last = 0;
    });
    /** Draw less if frames take too long. */
    function judge(now, every = 1) {
      const took = last ? (now - last) / every : 0;
      last = now;
      if (!took || took > 1500 || document.hidden) return;
      if (skip > 0) {
        skip -= 1;
        return;
      }
      slow += took;
      counted += 1;
      if (counted < 14) return;
      const average = slow / counted;
      slow = counted = 0;
      if (average > 27 && quality < RATIOS.length - 1) {
        quality += 1;
        skip = 4;
        resize();
      } else if (average > 140 && quality === RATIOS.length - 1) G.tooSlow();
    }

    // ---------------------------------------------------------------- pointing
    const ray = new THREE.Raycaster();
    const spot = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    function shoot(x, y) {
      const page = canvas.getBoundingClientRect();
      spot.set(((x - page.left) / page.width) * 2 - 1, 1 - ((y - page.top) / page.height) * 2);
      ray.setFromCamera(spot, camera);
    }
    function onBoard(height = 0) {
      plane.constant = -height;
      return ray.ray.intersectPlane(plane, mid) ? mid : null;
    }

    const watch = new ResizeObserver(resize);
    watch.observe(stage);
    resize();
    if (!faces) faces = portraits(THREE, renderer, looksOf);
    loop.start();

    const api = {
      names: ['Frost', 'Ember'],
      icon: (v) => h('img', { src: faces[v], alt: '', draggable: 'false' }),
      place(now, animate) {
        const seen = new Set();
        const smooth = animate && !calm;
        for (const { id, v, s } of now) {
          seen.add(id);
          let man = men.get(id);
          const fresh = !man;
          if (fresh) {
            man = { v: 0, s: -2, die: 0, lit: 0, phase: ((id * 37) % 101) / 101, x: X(id), y: 0, z: Z(id) };
            men.set(id, man);
          }
          if (man.v !== v) {
            const was = man.v;
            const change = () => clothe(man, v);
            if (!smooth || fresh) change();
            else {
              // A pawn becomes a queen when it gets there.
              man.v = v;
              setTimeout(() => {
                if (men.get(id) !== man || man.v !== v || G.signal.aborted) return;
                change();
                set(man);
                burst(man);
                dirty = true;
              }, (was & 7) === 1 ? 340 : 0);
            }
          }
          if (s < 0) {
            if (man.s !== -1 && smooth && !fresh) {
              play(man, 0.55, (k) => {
                man.die = Math.max(0.001, k);
                set(man);
              }, null, 0.24);
              setTimeout(() => man.s === -1 && !G.signal.aborted && burst(man), 240);
            } else if (!smooth || fresh) {
              moving.delete(man);
              man.die = 1;
              set(man);
            }
            man.s = -1;
            continue;
          }
          const to = { x: X(s), z: Z(s) };
          const from = { x: man.x, y: man.y, z: man.z, die: man.die };
          const d = Math.hypot(to.x - from.x, to.z - from.z);
          man.s = s;
          man.lit = 0;
          if (!smooth || fresh || (d < 0.01 && !from.y && !from.die)) {
            moving.delete(man);
            Object.assign(man, to, { y: 0, die: 0 });
            set(man);
          } else {
            // Horses jump; the others are lifted just clear of the board.
            const high = from.y > 0.1 || d < 0.01 ? 0 : (v & 7) === R.KNIGHT ? 0.95 : 0.16;
            play(man, from.y > 0.1 ? 0.16 : 0.30 + 0.030 * d, (k) => {
              const e = ease(k);
              man.x = from.x + (to.x - from.x) * e;
              man.z = from.z + (to.z - from.z) * e;
              man.y = from.y * (1 - e) + high * Math.sin(Math.PI * e);
              man.die = from.die * (1 - e) < 0.02 ? 0 : from.die * (1 - e);
              set(man);
            });
          }
        }
        for (const [id, man] of men) {
          if (seen.has(id)) continue;
          scene.remove(man.mesh, man.shadow);
          moving.delete(man);
          men.delete(id);
        }
        dirty = true;
      },
      marks({ last: moved, picked, targets, check, hint, cursor }) {
        const d = marks.image.data;
        d.fill(0);
        const at = (s, channel, value) => {
          if (s >= 0) d[((s >> 4) * 8 + (s & 7)) * 4 + channel] = value;
        };
        if (moved) moved.forEach((s) => at(s, 0, 255));
        for (const t of targets) at(t.s, 1, t.take ? 255 : 128);
        if (hint) {
          at(hint.from, 2, 128);
          at(hint.to, 2, 128);
        }
        at(picked, 2, 255);
        at(check, 3, 255);
        marks.needsUpdate = true;
        boardLook.uniforms.uCursor.value.set(cursor < 0 ? -1 : cursor & 7, cursor < 0 ? -1 : cursor >> 4);
        point(hint ? hint.from : -1, hint ? hint.to : -1);
        for (const man of men.values()) man.lit = man.s >= 0 && man.s === picked ? 1 : 0;
        dirty = true;
      },
      turn(next, animate) {
        if (next === turned) return;
        turned = next;
        const from = yaw;
        const to = next ? Math.PI : 0;
        if (!animate || calm) {
          moving.delete(camera);
          yaw = to;
          aim();
        } else play(camera, 1.1, (k) => {
          yaw = from + (to - from) * ease(k);
          aim();
        });
      },
      squareAt(x, y, ground = false) {
        shoot(x, y);
        if (!ground) {
          let near = Infinity;
          let hit = -1;
          for (const man of men.values()) {
            if (man.s < 0) continue;
            const got = ray.intersectObject(man.mesh, false)[0];
            if (got && got.distance < near) {
              near = got.distance;
              hit = man.s;
            }
          }
          if (hit >= 0) return hit;
        }
        const p = onBoard();
        if (!p) return -1;
        const f = Math.floor(p.x + 4);
        const r = Math.floor(4 - p.z);
        return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : (r << 4) | f;
      },
      centre(s) {
        const page = canvas.getBoundingClientRect();
        mid.set(X(s), 0.02, Z(s)).project(camera);
        return { x: page.left + ((mid.x + 1) / 2) * page.width, y: page.top + ((1 - mid.y) / 2) * page.height };
      },
      drag(s, x, y) {
        if (s < 0) return;
        for (const man of men.values()) {
          if (man.s !== s) continue;
          moving.delete(man);
          shoot(x, y);
          const p = onBoard(0);
          if (!p) return;
          // Held up a little, and over the square the pointer is on.
          man.x = Math.max(-5, Math.min(5, p.x));
          man.z = Math.max(-5, Math.min(5, p.z));
          man.y = 0.35;
          set(man);
          dirty = true;
        }
      },
      on(name, data) {
        const wave = boardLook.uniforms.uWave.value;
        if (name === 'new') {
          wave.w = 0;
          moving.delete(wave);
          dirty = true;
        } else if (name === 'over' && data.winner !== null) {
          // The beaten king falls apart, and the weather of the winner runs over the board.
          const kings = [...men.values()].filter((man) => (man.v & 7) === R.KING);
          const winner = kings.find((man) => (man.v & 8) === data.winner);
          const loser = kings.find((man) => (man.v & 8) !== data.winner);
          boardLook.uniforms.uWaveSide.value = data.winner ? 1 : 0;
          if (winner) wave.set(X(winner.s), Z(winner.s), 0, 1);
          if (calm) wave.z = 14;
          else {
            play(wave, 2.2, (k) => (wave.z = 13 * k * k), null, 0.35);
            if (loser && data.kind === 'mate') {
              setTimeout(() => wave.w && !G.signal.aborted && burst(loser, 2), 700);
              play(loser, 1.3, (k) => {
                loser.die = Math.min(0.999, k);
                set(loser);
              }, null, 0.6);
            }
          }
          dirty = true;
        }
      },
      get quality() { return quality; },
      /** For tests and pictures: draw with this quality from now on, however slow it is. */
      fix(q) {
        quality = q;
        skip = Infinity;
        resize();
      },
      remove() {
        loop.stop();
        watch.disconnect();
        scene.traverse((o) => {
          if (o.geometry && !Object.values(shapes).some((army) => Object.values(army).includes(o.geometry))) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        for (const army of Object.values(shapes)) for (const g of Object.values(army)) g.dispose();
        for (const t of Object.values(maps)) t.dispose();
        marks.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      },
    };
    air.visible = lively();
    return api;
  };

  /** A small picture of every piece, for the panel and for choosing a promotion. */
  function portraits(THREE, renderer, looksOf) {
    const n = 128;
    const target = new THREE.WebGLRenderTarget(n, n, { samples: 4 });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(20, 1, 0.5, 20);
    const out = {};
    const buffer = new Uint8Array(n * n * 4);
    renderer.setClearColor(0, 0);
    for (const army of ['frost', 'ember']) {
      for (let k = 1; k < 7; k++) {
        const mesh = new THREE.Mesh(shapes[army][KINDS[k]], looksOf[army]);
        const tall = [0, 0.68, 0.98, 1.04, 0.84, 1.18, 1.42][k];
        mesh.scale.setScalar(SCALE / Math.max(0.9, tall));
        const side = army === 'ember' ? -1 : 1;
        camera.position.set(0, 1.35, 3.1 * side);
        camera.lookAt(0, 0.47, 0);
        scene.add(mesh);
        renderer.setRenderTarget(target); // every time: reading the picture back leaves the wrong one set
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, n, n, buffer);
        scene.remove(mesh);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = n;
        const c = canvas.getContext('2d');
        const image = c.createImageData(n, n);
        for (let y = 0; y < n; y++) image.data.set(buffer.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), y * n * 4);
        c.putImageData(image, 0, 0);
        out[k | (army === 'ember' ? 8 : 0)] = canvas.toDataURL();
      }
    }
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x04070d, 1);
    target.dispose();
    return out;
  }
})(WorkGames.chess);
