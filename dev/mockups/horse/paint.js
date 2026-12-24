// Four ways of painting the same scene. Golden ink is the chosen one: the drawing of Ink and wash in
// the light and colours of Painted light.
//
// The scene is drawn once into three plain pictures: the bare colour of things, which way they face,
// and how the sun falls on them. Each look then paints the final image from those, so a look is only
// screen work: it can be swapped without touching the horse, the rider or the scenery.
(function () {
  'use strict';
  const PARTS = {
    sky: 0, hill1: 1, hill2: 2, leaf: 3, trunk: 4, ground: 5, grass: 6, flower: 7, pole: 8, post: 9,
    horse: 10, ear: 11, mane: 12, tail: 13, saddle: 14, pad: 15, flap: 16, bridle: 17, rein: 18, metal: 19, leather: 20,
    face: 21, hands: 22, top: 23, arms: 24, breeches: 25, boots: 26, cap: 27, hair: 28, glasses: 29, gold: 30, bead: 31,
  };
  // Neighbours that should not get a hard line between them share a number.
  const LINE = { ear: 10, arms: 21, hands: 21, cap: 27, hair: 27, grass: 5, flower: 5, leaf: 3, trunk: 3 };

  const NOISE = `
    uniform sampler2D tNoise; // r: clouds, g: paper, b: fine, a: speckle. Tiles.
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n3(vec3 p) { // cloud noise on an object, from two sides
      return texture(tNoise, p.xy * 0.13 + p.z * 0.071).r * 0.5 + texture(tNoise, p.zy * 0.13 + 0.37 + p.x * 0.053).r * 0.5;
    }
  `;

  const COATS = {
    bay: { name: 'Bay', base: '#9a5a30', deep: '#6e3a1e', light: '#c38a55', points: '#2b1c17', mane: '#241813', socks: [0, 0, 1, 0], face: 1, dapple: 0, k: 1 },
    chestnut: { name: 'Chestnut', base: '#b8672f', deep: '#8a431c', light: '#dc9a5c', points: '#96502a', mane: '#c98646', socks: [1, 0, 1, 1], face: 2, dapple: 0, k: 0.4 },
    palomino: { name: 'Palomino', base: '#d9a65c', deep: '#b07a38', light: '#f0cf94', points: '#c69350', mane: '#f3e6cb', socks: [0, 1, 1, 0], face: 2, dapple: 0, k: 0.3 },
    grey: { name: 'Dapple grey', base: '#a9adb4', deep: '#747b88', light: '#e6e6e4', points: '#4d525e', mane: '#d9dade', socks: [0, 0, 0, 0], face: 0, dapple: 1, k: 1 },
  };

  // ================================================================ looks
  const LOOKS = {
    wash: {
      id: 0, name: 'Wet wash', paper: '#f8f4ea', sun: [-0.42, 0.74, 0.55],
      grass: ['#7fa04a', '#b7c25c'], ground: '#a3b45a', hill1: '#a8c0c8', hill2: '#8fae9c', leaf: ['#6f9263', '#a5b863'], trunk: '#7d6a58', flower: ['#e9b44c', '#d9738a', '#f4efe2'],
      pole: ['#c8503f', '#f6f1e6'], post: '#b99c78', sky: ['#8fbfd8', '#d8e6e4', '#f6ecd6'],
      top: '#f5f2ea', trim: '#5f8a8b', breeches: '#d8c3a0', boots: '#6b4128', leather: '#7c4526', pad: '#eef0ee', skin: '#eebd9c', hair: ['#80592f', '#cf9f5c', '#f0d29a'],
    },
    light: {
      id: 1, name: 'Painted light', paper: '#efe3c8', sun: [-0.62, 0.42, 0.5],
      grass: ['#56632a', '#b59a45'], ground: '#7a7a38', hill1: '#8aa3bb', hill2: '#5f7f66', leaf: ['#43602f', '#b09c42'], trunk: '#4a3a2c', flower: ['#f1c24e', '#d8694a', '#f2e6c8'],
      pole: ['#b23a2c', '#f0e6d2'], post: '#8a6a48', sky: ['#6f9cc0', '#e6d0a4', '#f8c884'],
      top: '#f5f2ea', trim: '#3f6a62', breeches: '#cbb08a', boots: '#4a2a1a', leather: '#6b3a1e', pad: '#e8e4d8', skin: '#e4b294', hair: ['#6b4a28', '#bd9254', '#ecce98'],
    },
    ink: {
      id: 2, name: 'Ink and wash', paper: '#fbf6ea', sun: [-0.45, 0.72, 0.52],
      grass: ['#8dbb5c', '#c4d56f'], ground: '#b4cf74', hill1: '#a9d3d8', hill2: '#9ccfae', leaf: ['#66a86c', '#a9cc62'], trunk: '#9a7657', flower: ['#ffc94d', '#f2708a', '#ffffff'],
      pole: ['#e2513f', '#fffaf0'], post: '#caa070', sky: ['#7cc7de', '#c6e8e4', '#fbeed0'],
      top: '#f5f2ea', trim: '#3f9c98', breeches: '#e6cda0', boots: '#7e4726', leather: '#94522a', pad: '#ffffff', skin: '#f8c6a2', hair: ['#94632f', '#dfae5e', '#fbdc9c'],
    },
  };
  // Cartoon proportions for the ink looks: a bigger head and eye, finer legs, broader hooves.
  LOOKS.ink.style = {
    mane: 1.28, tail: 1.08, hair: 1.12, ear: 1.08,
    warp(x, y, z, rider) {
      const step = (a, b, v) => {
        const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };
      if (rider) {
        // head a little larger
        const k = 1 + 0.12 * step(2.24, 2.32, y);
        return [0.034 + (x - 0.034) * k, y > 2.27 ? 2.27 + (y - 2.27) * k : y, z * k];
      }
      const { x: px, y: py, c, s } = window.HORSE_MESH.anchors.face;
      const down = (x - px) * c + (y - py) * s; // distance down the face, and out from it
      const front = -(x - px) * s + (y - py) * c;
      if (x > 0.75 && y > 1.4) {
        const e = step(-0.12, 0.08, down) * step(-0.32, -0.2, front);
        const k = 0.1 * step(0.45, 0.15, down) + 0.05;
        return [px + (x - px) * (1 + 0.08 * e), py + (y - py) * (1 + 0.05 * e), z * (1 + k * e)];
      }
      if (y < 0.86 && (x > 0.3 || x < -0.35)) {
        const low = Math.max(0, 0.2 - y) * 0.45;
        const mid = x > 0 ? 0.5 + low : x + (-0.793 + low - x) * step(0.74, 0.56, y);
        const zc = Math.sign(z) * 0.142;
        const hoof = step(0.13, 0.08, y);
        const k = 1 - 0.08 * step(0.86, 0.56, y) * (1 - hoof) + 0.17 * hoof;
        return [mid + (x - mid) * k, y, zc + (z - zc) * k];
      }
      return [x, y, z];
    },
  };
  // The chosen mix. Grass and leaves are a step lighter than in Painted light, so dark legs stay clear of them.
  LOOKS.gold = {
    ...LOOKS.light, id: 3, name: 'Golden ink', paper: '#fbf0d8', style: LOOKS.ink.style,
    grass: ['#66752f', '#bfa54c'], ground: '#87883f', leaf: ['#4d6c33', '#b8a447'], skin: '#eab79a', hair: ['#77522c', '#c4965a', '#e8c890'], breeches: '#c8b096', hill1: '#86a6c6', hill2: '#5f8a70',
  };

  window.HorsePaint = function (THREE, renderer) {
    const col = (c) => new THREE.Color(c);
    const shared = {
      tNoise: { value: null }, uSun: { value: new THREE.Vector3() }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uSlide: { value: 0 },
      cBase: { value: col('#fff') }, cDeep: { value: col('#fff') }, cLight: { value: col('#fff') }, cPoints: { value: col('#fff') }, cMane: { value: col('#fff') }, uSocks: { value: new THREE.Vector4() }, uCoat: { value: new THREE.Vector3() },
      cA: { value: null }, uCartoon: { value: 0 }, uEye: { value: new THREE.Vector3() }, uNostril: { value: new THREE.Vector3() }, uMuzzle: { value: new THREE.Vector2() }, uMouth: { value: new THREE.Vector4() }, uPoll: { value: new THREE.Vector4() }, uHead: { value: new THREE.Vector2() },
      tFace: { value: null }, tTattoo: { value: null },
    };

    // ------------------------------------------------------------ tiling noise
    {
      const S = 512;
      const out = new Uint8Array(S * S * 4);
      let s = 12345;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const layer = (cells) => {
        const g = new Float32Array(cells * cells).map(rnd);
        const f = (t) => t * t * (3 - 2 * t);
        return (x, y) => {
          const u = (x / S) * cells;
          const v = (y / S) * cells;
          const [i, j] = [u | 0, v | 0];
          const [a, b] = [f(u - i), f(v - j)];
          const q = (p, r) => g[(r % cells) * cells + (p % cells)];
          return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
        };
      };
      const stack = (cells, amps) => {
        const ls = cells.map(layer);
        const t = amps.reduce((a, b) => a + b);
        return (x, y) => ls.reduce((a, l, i) => a + l(x, y) * amps[i], 0) / t;
      };
      const cloud = stack([5, 11, 23, 47, 97], [1, 0.62, 0.36, 0.2, 0.1]);
      const paper = stack([64, 128, 256], [0.6, 1, 0.8]);
      const fine = stack([32, 71, 151], [1, 0.8, 0.5]);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4;
        const st = (v, k) => Math.max(0, Math.min(255, ((v - 0.5) * k + 0.5) * 255));
        out[i] = st(cloud(x, y), 2);
        out[i + 1] = st(paper(x, y), 1.9);
        out[i + 2] = st(fine(x, y), 1.8);
        out[i + 3] = rnd() * 255;
      }
      const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      shared.tNoise.value = t;
    }

    // ------------------------------------------------------------ her face and tattoo, drawn once
    const picture = (canvas) => {
      const t = new THREE.CanvasTexture(canvas);
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    const faces = { plain: picture(window.HorseFace.face({ big: 1.08, bold: 1.1 })), cartoon: picture(window.HorseFace.face({ big: 1.24, bold: 1.35 })) };
    shared.tTattoo.value = picture(window.HorseFace.tattoo());

    // ------------------------------------------------------------ the shadow of horse and jump
    const SH = 2048;
    const shadowRT = new THREE.WebGLRenderTarget(SH, SH, { depthTexture: new THREE.DepthTexture(SH, SH, THREE.UnsignedIntType) });
    const shadowCam = new THREE.OrthographicCamera(-3.6, 3.6, 3.6, -3.6, 0.5, 24);
    const shadowMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
    shared.uShadow.value = shadowRT.depthTexture;

    // ------------------------------------------------------------ first drawing: colour, facing, light
    const vert = `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec2 form;
      #ifdef USE_SKINNING
      attribute vec3 built;
      #endif
      #ifdef STRANDS
      attribute vec4 strand;
      #endif
      varying vec3 vBuilt; varying vec3 vWorld; varying vec3 vN; varying vec2 vForm; varying vec4 vStrand;
      uniform float uTime; uniform float uPart; uniform vec2 uHead;
      void main() {
        #include <beginnormal_vertex>
        // a face lit as if it were a smooth egg: no hard shadow blots across the cheek
        if (abs(uPart - 21.0) < 0.5) objectNormal = normalize(mix(objectNormal, normalize((position - vec3(uHead.x - 0.02, uHead.y - 0.015, 0.0)) * vec3(1.0, 0.4, 1.0)), 0.8 * smoothstep(uHead.y - 0.115, uHead.y - 0.08, position.y)));
        #include <begin_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vStrand = vec4(0.0);
        vForm = vec2(1.0, 0.5);
        #ifdef STRANDS
          vStrand = strand;
        #else
          vForm = form;
        #endif
        #ifdef USE_SKINNING
          vBuilt = built;
        #else
          vBuilt = position;
        #endif
        vec4 w = modelMatrix * vec4(transformed, 1.0);
        if (uPart > 5.5 && uPart < 7.5) {
          float k = uPart < 6.5 ? form.x * form.x * form.y : position.y;
          w.x += (sin(uTime * 2.1 + w.x * 0.9 + w.z * 0.7) * 0.18 - 0.1) * k;
        }
        vWorld = w.xyz;
        vN = normalize(mat3(modelMatrix) * objectNormal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`;
    const frag = `
      precision highp float;
      layout(location = 0) out vec4 oColor;
      layout(location = 1) out vec4 oFacing;
      layout(location = 2) out vec4 oLight;
      varying vec3 vBuilt; varying vec3 vWorld; varying vec3 vN; varying vec2 vForm; varying vec4 vStrand;
      uniform float uPart; uniform float uLine; uniform float uCartoon; uniform float uSlide;
      uniform vec3 uSun; uniform highp sampler2D uShadow; uniform mat4 uShadowM;
      uniform vec3 cBase, cDeep, cLight, cPoints, cMane, uCoat, uEye, uNostril; uniform vec4 uSocks, uMouth, uPoll; uniform vec2 uMuzzle, uHead;
      uniform sampler2D tFace, tTattoo;
      uniform vec3 cA[24];
      ${NOISE}
      bool is(float p) { return abs(uPart - p) < 0.5; }
      float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }

      vec3 horse(vec3 p, vec3 n, inout float gloss) {
        float m = n3(p * 3.0) - 0.5;
        float m2 = n3(p * 9.0 + 3.0) - 0.5;
        vec3 c = cBase;
        c = mix(c, cDeep, clamp(smoothstep(1.3, 1.62, p.y) * 0.45 + m * 0.7, 0.0, 0.75) * step(p.x, 0.95));
        // paler where the coat is thin: belly, flank, inside of the legs, round the muzzle and eye
        float under = smoothstep(0.15, -0.8, n.y) * smoothstep(0.55, 0.85, p.y) * step(p.y, 1.15);
        c = mix(c, cLight, clamp(under * 0.75 + smoothstep(0.1, 0.02, abs(p.x + 0.3)) * 0.1, 0.0, 0.8));
        // dapples: pale discs with dark rims
        if (uCoat.x > 0.5) {
          vec2 q = vec2(p.x, p.y + abs(p.z) * 0.6) * 11.0;
          vec2 g = floor(q);
          float d = 1.0;
          for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            vec2 h = g + vec2(i, j);
            vec2 o = vec2(hash(h), hash(h + 7.7));
            d = min(d, length(q - h - o) * (0.8 + 0.5 * hash(h + 3.1)));
          }
          float where = smoothstep(0.75, 1.05, p.y) * smoothstep(1.0, 0.55, p.x) + 0.15;
          c = mix(c, mix(cLight, cDeep, smoothstep(0.2, 0.62, d)), clamp(where, 0.0, 1.0) * 0.62);
          c = mix(c, cLight, smoothstep(0.85, 1.2, p.x) * 0.55);
        }
        // points: legs, muzzle, ear tips
        bool fore = p.x > 0.1;
        float legTop = fore ? 0.68 : 0.78;
        float leg = smoothstep(legTop + 0.06, legTop - 0.2, p.y + m * 0.25);
        c = mix(c, cPoints, leg * uCoat.y);
        float muz = distance(p.xy, uMuzzle);
        c = mix(c, mix(cPoints, vec3(0.42, 0.33, 0.32), 0.35), smoothstep(0.17, 0.05, muz + m * 0.07) * (0.35 + 0.5 * uCoat.y));
        // white socks
        float sock = fore ? (p.z > 0.0 ? uSocks.x : uSocks.y) : (p.z > 0.0 ? uSocks.z : uSocks.w);
        c = mix(c, vec3(0.96, 0.94, 0.9), sock * smoothstep(0.02, -0.02, p.y - (fore ? 0.3 : 0.38) + m2 * 0.09));
        // a star, or a star with a blaze, down the front of the face
        vec2 fromPoll = p.xy - uPoll.xy;
        float s = dot(fromPoll, uPoll.zw);
        float up = dot(fromPoll, vec2(-uPoll.w, uPoll.z));
        if (up > 0.02 && p.x > 0.95) {
          float star = length(vec2((s - 0.17) * 0.8, p.z * 1.05)) - 0.03;
          float blaze = max(abs(p.z) - 0.02 - 0.013 * smoothstep(0.4, 0.55, s) + m2 * 0.02, max(-s + 0.15, s - 0.6));
          float w = uCoat.z > 1.5 ? min(star, blaze) : uCoat.z > 0.5 ? star : 1.0;
          c = mix(c, vec3(0.97, 0.95, 0.91), smoothstep(0.006, -0.006, w + m2 * 0.014));
        }
        // hoof
        float hoof = smoothstep(0.1, 0.088, p.y);
        c = mix(c, mix(vec3(0.27, 0.23, 0.2), vec3(0.72, 0.62, 0.48), max(sock * 0.8, 0.2)), hoof);
        // eye: a runs from its back corner to its front one, b is up
        if (p.x > 0.95) {
          float big = mix(1.12, 1.34, uCartoon);
          vec2 e = (p.xy - uEye.xy) / big;
          e = vec2(dot(e, vec2(0.891, -0.454)), dot(e, vec2(0.454, 0.891)));
          float side_ = step(0.04, abs(p.z));
          float ball = max(length(e + vec2(0.0, 0.0104)) - 0.0239, length(e - vec2(0.0, 0.0196)) - 0.0291);
          c = mix(c, c * 0.42, smoothstep(0.016, 0.0, ball) * side_ * 0.8); // dark skin round it
          c = mix(c, cLight, smoothstep(0.004, 0.0, abs(ball - 0.0125)) * smoothstep(0.004, 0.012, e.y) * side_ * 0.35);
          float in_ = smoothstep(0.0012, -0.0012, ball) * side_;
          vec3 iris = mix(vec3(0.36, 0.19, 0.09), vec3(0.1, 0.06, 0.05), smoothstep(-0.008, 0.005, e.y));
          iris = mix(iris, vec3(0.03, 0.02, 0.03), smoothstep(0.0012, -0.0012, length(e * vec2(0.62, 1.25) - vec2(0.0, 0.0008)) - 0.0062));
          c = mix(c, iris, in_);
          c = mix(c, vec3(0.05, 0.03, 0.03), smoothstep(0.0022, 0.0004, abs(ball)) * step(-0.002, e.y) * side_);
          gloss *= 1.0 - smoothstep(0.012, 0.0, ball);
          vec2 g1 = e - vec2(-0.0035, 0.0052);
          c = mix(c, vec3(0.93, 0.97, 1.0), smoothstep(0.0012, -0.0006, length(g1 * vec2(0.7, 1.0)) - 0.0034) * in_);
          c = mix(c, vec3(0.62, 0.72, 0.8), smoothstep(0.003, -0.001, length((e - vec2(0.006, -0.004)) * vec2(0.6, 1.2)) - 0.002) * in_ * 0.6);
          // nostril and the line of the mouth
          vec2 q = p.xy - uNostril.xy;
          q = vec2(dot(q, uPoll.zw), dot(q, vec2(-uPoll.w, uPoll.z)));
          float hole = length((q - vec2(0.0, q.x * q.x * -9.0)) * vec2(0.72, 1.2)) - 0.0145;
          c = mix(c, vec3(0.09, 0.05, 0.05), smoothstep(0.005, -0.005, hole) * step(0.02, abs(p.z)) * 0.92);
          c = mix(c, c * 0.4, smoothstep(0.0055, 0.0015, seg(p.xy, uMouth.xy, uMouth.zw)) * 0.8);
        }
        return c;
      }

      vec3 skin(vec3 p) { return cA[13] * (1.0 + (n3(p * 9.0) - 0.5) * 0.07); }
      vec3 face(vec3 p) {
        vec3 c = skin(p);
        vec2 q = p.xy - uHead;
        c = mix(c, c * vec3(1.02, 0.84, 0.8), smoothstep(0.02, 0.0, length(p - vec3(uHead.x + 0.095, uHead.y - 0.035, 0.0))) * 0.45); // tip of the nose
        c = mix(c, c * vec3(1.0, 0.82, 0.78), step(0.0685, abs(p.z)) * step(-0.05, q.y) * 0.5); // ear
        // the shadow under the jaw, from the ear down to the chin
        float jaw = -0.105 + (0.056 - q.x) * 1.08;
        c = mix(c, c * vec3(0.84, 0.72, 0.7), smoothstep(0.003, -0.006, q.y - jaw) * smoothstep(-0.185, -0.1, q.y) * 0.85);
        vec4 t = texture(tFace, vec2(p.z / 0.16 + 0.5, (q.y + 0.125) / 0.2));
        return mix(c, t.rgb, t.a * smoothstep(0.018, 0.034, q.x) * step(-0.125, q.y));
      }
      vec3 arm(vec3 p) {
        vec3 c = skin(p);
        // the tattoo: outside of the left arm only
        vec2 q = vec2(p.x - 0.027, p.y - (uHead.y - 0.236));
        float middle = 0.156 - (q.y + 0.03) * 0.21;
        vec4 t = texture(tTattoo, vec2((q.x + 0.05) / 0.12, (q.y + 0.17) / 0.22));
        return mix(c, t.rgb, t.a * smoothstep(middle - 0.004, middle + 0.01, -p.z) * step(-0.168, q.y) * step(q.y, 0.048));
      }

      void main() {
        vec3 n = normalize(vN);
        vec3 toEye = normalize(cameraPosition - vWorld);
        bool back = dot(n, toEye) < 0.0;
        if (!is(1.0) && !is(2.0) && !is(5.0) && !is(6.0) && back) n = -n;
        vec3 p = vBuilt;
        vec3 c = vec3(0.5);
        float gloss = 0.0, soft = 0.0, ao = vForm.x;
        vec3 slide = vec3(uSlide, 0.0, 0.0);
        if (is(10.0)) { gloss = 0.3; c = horse(p, n, gloss); }
        else if (is(11.0)) { c = back ? mix(cDeep, cPoints, 0.4) : mix(cBase, cPoints, smoothstep(2.09, 2.18, p.y) * uCoat.y * 0.8); if (back) ao *= 0.6; }
        else if (is(12.0) || is(13.0) || is(28.0)) {
          float t = vStrand.x;
          float u = vStrand.y;
          float str = texture(tNoise, vec2(u * 0.09 + vStrand.z * 3.7, t * 0.05 + vStrand.z)).b;
          float cut = texture(tNoise, vec2(u * 0.14 + vStrand.z * 5.0, 0.3 + vStrand.z)).b;
          if (t > 0.62 + cut * 0.42) discard;
          if (is(28.0)) {
            // brown at the parting, blonde by the ears, a touch of peach at the tips; browner underneath
            float g = clamp(0.12 + t * 1.35 + (str - 0.5) * 0.75 + (vStrand.z - 0.5) * 0.5 + (vStrand.w > 1.5 ? 0.0 : vStrand.w * 0.22 - 0.16), 0.0, 1.0);
            c = g < 0.5 ? mix(cA[14], cA[15], g * 2.0) : mix(cA[15], cA[16], g * 2.0 - 1.0);
            c = mix(c, c * vec3(1.03, 0.9, 0.82), smoothstep(0.45, 0.8, t) * 0.7);
            if (vStrand.w > 1.5) c *= 0.8 + 0.3 * abs(sin(u * 3.14159));
          } else c = mix(cMane, mix(cMane, cBase, 0.5) * 1.15, clamp((str - 0.45) * 1.1 + (vStrand.z - 0.5) * 0.35 + t * 0.15, 0.0, 0.7));
          c *= 0.86 + 0.28 * str;
          ao = mix(0.62, 1.0, smoothstep(0.0, 0.3, t));
          gloss = 0.35; soft = 1.0;
        }
        else if (is(27.0)) {
          float a = atan(p.z, p.y - uHead.y);
          float str = texture(tNoise, vec2(a * 0.9, p.x * 0.3 + 0.2)).b;
          float g = clamp(0.1 + (str - 0.5) * 0.8 + smoothstep(0.1, -0.09, p.y - uHead.y) * 0.65, 0.0, 1.0);
          c = g < 0.5 ? mix(cA[14], cA[15], g * 2.0) : mix(cA[15], cA[16], g * 2.0 - 1.0);
          gloss = 0.12; soft = 1.0;
        }
        else if (is(21.0)) { c = face(p); soft = 0.6; ao = mix(1.0, ao, 0.2); }
        else if (is(22.0)) { c = skin(p); c = mix(c, c * vec3(1.0, 0.8, 0.76), smoothstep(0.55, 0.9, vForm.y) * 0.6); }
        else if (is(23.0)) {
          // ribbed cotton: the ribs fade out before they get too fine to draw
          c = cA[8];
          float a = atan(p.z, p.x - 0.028) * 34.0;
          c *= 1.0 - 0.13 * smoothstep(0.1, 0.9, sin(a * 3.14159) * 0.5 + 0.5) * smoothstep(0.55, 0.2, fwidth(a));
          c = mix(c, c * 0.86, smoothstep(0.62, 0.85, vForm.y));
        }
        else if (is(24.0)) { c = arm(p); soft = 0.2; }
        else if (is(29.0)) { c = vForm.y < 0.5 ? vec3(0.17, 0.11, 0.1) : vec3(0.8, 0.6, 0.28); gloss = 0.6; }
        else if (is(30.0)) { c = vec3(0.88, 0.67, 0.29); gloss = 1.0; }
        else if (is(31.0)) { c = vForm.y < 0.25 ? vec3(0.12, 0.1, 0.11) : vForm.y < 0.56 ? vec3(0.86, 0.78, 0.6) : vForm.y < 0.8 ? vec3(0.62, 0.47, 0.25) : vec3(0.5, 0.72, 0.84); gloss = 0.6; }
        else if (is(25.0)) { c = cA[10]; c = mix(c, c * 0.72, smoothstep(0.006, 0.002, abs(p.y - uHead.y + 0.61)) ); }
        else if (is(26.0)) { c = cA[11]; if (p.y > uHead.y - 1.11 + 0.55 * (p.x - 0.39)) c *= 0.72; gloss = 0.6; }
        else if (is(14.0) || is(16.0)) { c = cA[12] * (is(16.0) ? 1.12 : 1.0); c = mix(c, c * 0.6, smoothstep(0.55, 0.9, vForm.y)); gloss = 0.5; }
        else if (is(15.0)) { c = cA[17]; vec2 q = abs(fract(vec2(p.x + p.y, p.x - p.y) * 9.0) - 0.5); c *= 1.0 - 0.06 * smoothstep(0.44, 0.5, max(q.x, q.y)); c = mix(c, cA[9], smoothstep(0.6, 0.85, vForm.y)); }
        else if (is(17.0) || is(18.0) || is(20.0)) { c = cA[12] * 0.72; gloss = 0.4; }
        else if (is(19.0)) { c = vec3(0.72, 0.73, 0.74); gloss = 1.0; }
        else if (is(5.0)) {
          vec3 w = vWorld + slide;
          float far = smoothstep(4.0, 60.0, length(vWorld.xz));
          float k = n3(w * vec3(0.6, 1.0, 1.4)) * 0.7 + n3(w * 0.12) * 0.6 - 0.15;
          c = mix(cA[2], mix(cA[0], cA[1], smoothstep(0.25, 0.8, k)), 0.75);
          c = mix(c, cA[1], far * 0.35);
        }
        else if (is(6.0)) { c = mix(cA[0] * 0.9, cA[1], clamp(vForm.x * 0.8 + n3((vWorld + slide) * 0.5) * 0.9 - 0.45, 0.0, 1.0)); ao = 0.6 + 0.4 * vForm.x; soft = 1.0; }
        else if (is(7.0)) { c = vForm.y < 0.4 ? cA[5] : vForm.y < 0.7 ? cA[6] : cA[7]; soft = 1.0; }
        else if (is(1.0)) c = cA[3];
        else if (is(2.0)) c = mix(cA[4], cA[0], 0.25 * n3(vWorld * 0.05));
        else if (is(3.0)) { c = mix(cA[18], cA[19], clamp(n.y * 0.45 + 0.35 + (n3(p * 0.9) - 0.5) * 1.4, 0.0, 1.0)); soft = 1.0; }
        else if (is(4.0)) c = cA[20];
        else if (is(8.0)) { float s = vForm.y * 5.0; c = mod(floor(s), 2.0) < 0.5 ? cA[21] : cA[22]; }
        else if (is(9.0)) c = cA[23];

        // creases are painted darker, except on her face and by the horse's eye, where they read as bruises
        float crease = is(21.0) ? 0.1 : 0.6;
        if (is(10.0) && p.x > 0.95) { float k = smoothstep(0.13, 0.05, distance(p.xy, uEye.xy)); crease *= 1.0 - 0.75 * k; ao = mix(ao, 1.0, 0.5 * k); }

        // sun and shadow
        float nl = dot(n, uSun);
        vec4 sp = uShadowM * vec4(vWorld + n * 0.018, 1.0);
        float lit = 0.0;
        float turn = hash(gl_FragCoord.xy) * 6.283;
        for (int i = 0; i < 6; i++) {
          float a = turn + float(i) * 1.047;
          vec2 o = vec2(cos(a), sin(a)) * (0.35 + 0.65 * float(i) / 6.0) * 0.0016;
          lit += step(sp.z - 0.0012, texture(uShadow, sp.xy + o).r);
        }
        lit = any(greaterThan(abs(sp.xy - 0.5), vec2(0.495))) ? 1.0 : lit / 6.0;
        if (is(21.0)) lit = mix(1.0, lit, mix(0.22, 0.34, smoothstep(-0.08, -0.115, p.y - uHead.y))); // no hard blots of shadow on her face or neck: the shade under the jaw is painted
        if (soft > 0.5) nl = nl * 0.6 + 0.35;
        else if (soft > 0.0) nl = nl * 0.7 + 0.24;
        vec3 h = normalize(uSun + toEye);
        float spec = pow(max(0.0, dot(n, h)), 26.0) * gloss * lit;
        if (is(12.0) || is(13.0) || is(28.0)) spec *= smoothstep(0.4, 0.75, texture(tNoise, vec2(vStrand.y * 0.09 + vStrand.z * 3.7, vStrand.x * 0.05)).b);
        float rim = pow(1.0 - max(0.0, dot(n, toEye)), 3.0);
        float dist = distance(cameraPosition, vWorld);
        oColor = vec4(c, (uLine + 0.5) / 32.0);
        oFacing = vec4(n, dist);
        oLight = vec4(nl, lit, clamp(ao * (1.0 - crease * smoothstep(0.55, 0.95, vForm.y)), 0.0, 1.0), spec + floor(clamp(rim, 0.0, 0.99) * 50.0) * 4.0);
      }`;
    const mats = {};
    function material(part, strands) {
      const key = part + strands;
      if (mats[key]) return mats[key];
      const m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
        vertexShader: vert, fragmentShader: frag, defines: strands ? { STRANDS: 1 } : {},
        uniforms: { ...shared, uPart: { value: PARTS[part] }, uLine: { value: LINE[part] !== undefined ? LINE[part] : PARTS[part] } },
      });
      return (mats[key] = m);
    }
    const dress = (meshes) => {
      for (const m of meshes) m.material = material(m.part, !!m.geometry.attributes.strand);
    };

    // ------------------------------------------------------------ screen passes
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    const flat = new THREE.Scene();
    flat.add(quad);
    const flatCam = new THREE.Camera();
    const pass = (body, uniforms, defines = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, defines,
      uniforms: { tNoise: shared.tNoise, uSun: shared.uSun, uRes: { value: new THREE.Vector2() }, uPx: { value: 1 }, uSeed: { value: 0 }, ...uniforms },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        precision highp float;
        layout(location = 0) out vec4 o;
        varying vec2 vUv;
        uniform vec2 uRes; uniform float uPx; uniform float uSeed; uniform vec3 uSun;
        ${NOISE}
        float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
        ${body}`,
    });
    const T = () => ({ value: null });
    const G = { tColor: T(), tFacing: T(), tLight: T(), cPaper: { value: col('#fff') }, cSky: { value: [col('#fff'), col('#fff'), col('#fff')] }, uSunAt: { value: new THREE.Vector2() }, uHorizon: { value: 0.5 } };
    const READ = `
      uniform sampler2D tColor, tFacing, tLight; uniform vec3 cPaper; uniform vec3 cSky[3]; uniform vec2 uSunAt; uniform float uHorizon;
      float idAt(vec2 uv) { return floor(texture(tColor, uv).a * 32.0); }
      // paper coordinates: the same grain whatever the picture size
      vec2 sheet(vec2 uv) { return uv * uRes / uPx; }
      float cloudAt(vec2 q, float s) { return texture(tNoise, q / (512.0 * s)).r; }
      // the same clouds twice, turned and stretched, so the eye never finds the repeat
      float wideAt(vec2 q) {
        float a = cloudAt(q, 2.6);
        float b = cloudAt(mat2(0.8, 0.6, -0.6, 0.8) * q + 310.0, 0.97);
        return clamp((a * 0.62 + b * 0.5 - 0.56) * 1.35 + 0.5, 0.0, 1.0);
      }
    `;

    // The first pass of each look lays the paint: colour in rgb, how much of it in a.
    const lay = {
      wash: pass(`${READ}
        void main() {
          vec2 q = sheet(vUv);
          vec2 wob = (vec2(cloudAt(q, 0.18), cloudAt(q + 200.0, 0.18)) - 0.5) * 5.5 * uPx / uRes + (vec2(texture(tNoise, q / 190.0).b, texture(tNoise, q / 190.0 + 0.4).b) - 0.5) * 2.4 * uPx / uRes;
          float was = idAt(vUv);
          wob *= was > 7.5 ? 0.4 : was > 2.5 && was < 3.5 ? 2.6 : 1.0;
          vec2 uv = vUv + wob;
          vec4 a = texture(tColor, uv);
          float id = floor(a.a * 32.0);
          vec4 l = texture(tLight, uv);
          vec4 f = texture(tFacing, uv);
          float big = wideAt(q);
          float mid = cloudAt(q + 77.0, 0.33);
          vec3 c;
          float amount = 1.0;
          if (id < 0.5) {
            // sky: one wet wash with soft gaps for clouds
            float h = clamp((vUv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
            float gap = smoothstep(0.32, 0.56, big * 0.7 + mid * 0.35 + (h - 0.45) * 0.3);
            c = mix(cSky[2], mix(cSky[1], cSky[0], smoothstep(0.15, 1.0, h)), gap);
            amount = mix(0.12, 0.82, gap) * smoothstep(-0.02, 0.2, h) + 0.08;
          } else {
            float spec = mod(l.a, 4.0);
            float lit = min(l.g, smoothstep(-0.25, 0.75, l.r));
            bool skin_ = id == 21.0; // skin gets a calmer wash than cloth or coat
            float k = lit * (0.55 + 0.45 * l.b) + ((mid - 0.5) * 0.3 + (big - 0.5) * 0.12) * (skin_ ? 0.35 : 1.0) + (skin_ ? 0.16 : 0.0);
            bool hero = id > 7.5;
            vec3 dark = mix(a.rgb * a.rgb, a.rgb * 0.6, 0.45) * vec3(0.95, 0.94, 1.02) + vec3(0.03, 0.03, 0.05);
            vec3 full = a.rgb;
            vec3 pale = mix(a.rgb, cPaper, skin_ ? 0.16 : id > 7.5 ? 0.14 + 0.36 * smoothstep(0.04, 0.34, lum(a.rgb)) : 0.5);
            if (id == 5.0) dark = a.rgb * vec3(0.62, 0.68, 0.82);
            if (skin_) dark = a.rgb * vec3(0.8, 0.68, 0.68);
            c = k < 0.42 ? mix(dark, full, smoothstep(0.1, 0.42, k)) : mix(full, pale, smoothstep(0.5, 0.95, k));
            // a second colour bleeds into the shadows
            c = mix(c, c * vec3(0.84, 0.9, 1.04), (1.0 - smoothstep(0.1, 0.5, k)) * smoothstep(0.42, 0.7, big) * 0.7);
            c = mix(c, c * vec3(1.14, 0.96, 0.8), smoothstep(0.5, 0.75, mid) * smoothstep(0.2, 0.6, k) * 0.45);
            c = mix(c, cPaper, clamp(spec * 1.3, 0.0, 0.85));
            c *= mix(0.72, 1.0, smoothstep(0.1, 0.7, l.b));
            if (!hero) {
              float d = f.a;
              float fade = smoothstep(4.0, 30.0, d);
              if (id == 5.0) {
                c = mix(c, mix(a.rgb, cPaper, 0.2) * mix(0.62, 1.0, l.g), 0.55);
                c = mix(c, c * vec3(0.72, 0.78, 0.98), (1.0 - l.g) * 0.5);
                amount = mix(1.0, 0.6, fade) * (0.7 + 0.8 * mid);
                float r = length((vUv - vec2(0.5, uHorizon - 0.14)) * vec2(1.0, 2.0));
                amount *= mix(1.0, 0.4, smoothstep(0.3, 0.7, r + (big - 0.5) * 0.35));
                amount = mix(amount, 0.8, (1.0 - l.g) * 0.75);
              } else amount = id == 3.0 ? 0.55 + 0.4 * mid : id < 2.5 ? 0.42 + 0.35 * big : 1.0;
              if (id == 3.0) c = mix(c, a.rgb, 0.4);
            }
          }
          o = vec4(mix(cPaper, c, clamp(amount, 0.0, 1.0)), id < 0.5 ? 0.0 : id < 3.5 ? 0.3 : id < 7.5 ? 0.55 : 1.0);
        }`, G),
      light: pass(`${READ}
        vec3 lin(vec3 c) { return c * c; }
        void main() {
          vec2 q = sheet(vUv);
          vec2 uv = vUv + (vec2(cloudAt(q, 0.12), cloudAt(q + 200.0, 0.12)) - 0.5) * 2.5 * uPx / uRes;
          vec4 a = texture(tColor, uv);
          float id = floor(a.a * 32.0);
          vec4 l = texture(tLight, uv);
          vec4 f = texture(tFacing, uv);
          vec3 sunC = vec3(1.62, 1.3, 0.92);
          float h = clamp((vUv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
          float near = exp(-3.2 * length((vUv - uSunAt) * vec2(uRes.x / uRes.y, 1.15)));
          vec3 sky = lin(mix(cSky[2], mix(cSky[1], cSky[0], smoothstep(0.1, 0.85, h)), smoothstep(-0.02, 0.4, h)));
          float cl = wideAt(q * vec2(0.5, 1.35)) * 0.75 + cloudAt(q * vec2(0.8, 2.0) + 90.0, 0.4) * 0.35;
          float puff = smoothstep(0.52, 0.78, cl) * smoothstep(0.02, 0.3, h);
          sky = mix(sky, mix(lin(vec3(0.62, 0.6, 0.68)), vec3(1.15, 0.86, 0.58), smoothstep(0.55, 0.8, wideAt(q * vec2(0.5, 1.35) + vec2(26.0, 22.0)) * 0.8 + near * 0.5 + 0.1)), puff * 0.85);
          sky += vec3(1.0, 0.62, 0.24) * near * 0.75;
          vec3 c;
          if (id < 0.5) c = sky;
          else {
            float spec = mod(l.a, 4.0);
            float rim = floor(l.a / 4.0) / 50.0;
            float lit = l.g * smoothstep(-0.12, 0.85, l.r);
            vec3 al = lin(a.rgb);
            if (id > 7.5) al = mix(vec3(lum(al)), al, 0.84);
            vec3 amb = mix(vec3(0.3, 0.24, 0.15), vec3(0.34, 0.43, 0.62), f.y * 0.5 + 0.5) * (0.3 + 0.7 * l.b);
            c = al * (sunC * lit * (0.6 + 0.4 * l.b) + amb * 0.95);
            // light through skin, leaves and hair
            c += al * vec3(1.0, 0.4, 0.16) * smoothstep(-0.35, 0.15, l.r) * smoothstep(0.45, 0.1, l.r) * 0.22 * l.g;
            if (id > 7.5) c += (spec * vec3(1.0, 0.78, 0.5) * 0.9 + rim * vec3(1.0, 0.72, 0.42) * (0.08 + 0.5 * l.g * smoothstep(-0.7, 0.4, dot(f.xz, uSun.xz))) * l.b) * (0.4 + 0.6 * lum(a.rgb));
            if (id == 27.0) c *= 1.12;
            if (id == 3.0) c *= 0.9;
            float haze = 1.0 - exp(-max(0.0, f.a - 8.0) * 0.0085);
            vec3 air = lin(mix(mix(cSky[2], cSky[1], 0.5), vec3(0.6, 0.7, 0.76), 0.55)) * 0.85 + vec3(1.0, 0.6, 0.25) * near * 0.4;
            c = mix(c, air, clamp(haze, 0.0, 0.9));
          }
          c = c / (1.0 + c * 0.22) * 1.12;
          o = vec4(sqrt(max(c, 0.0)), id < 0.5 ? 0.0 : id < 7.5 ? 0.5 : 1.0);
        }`, G),
      gold: pass(`${READ}
        vec3 lin(vec3 c) { return c * c; }
        vec3 tone(vec3 c) { c = max(c, 0.0); return sqrt(c / (1.0 + c * 0.22) * 1.12); }
        void main() {
          vec2 q = sheet(vUv);
          vec2 wob = (vec2(cloudAt(q, 0.2), cloudAt(q + 200.0, 0.2)) - 0.5) * 3.2 * uPx / uRes;
          float was = idAt(vUv);
          if (was > 2.5 && was < 3.5) wob *= 3.0;
          vec2 uv = vUv + wob + vec2(1.1, -0.9) * uPx / uRes; // the wash misses its lines by a hair
          vec4 a = texture(tColor, uv);
          float id = floor(a.a * 32.0);
          vec4 l = texture(tLight, uv);
          vec4 f = texture(tFacing, uv);
          float big = cloudAt(q, 0.9);
          float mid = cloudAt(q + 77.0, 0.36);
          // Painted light's sun, a little weaker on coats and hair and less yellow on skin: flat paint shows it all
          vec3 sunC = id == 21.0 ? vec3(1.34, 1.14, 0.93) : id == 10.0 || id == 27.0 ? vec3(1.4, 1.16, 0.88) : vec3(1.62, 1.3, 0.92);
          float near = exp(-3.2 * length((vUv - uSunAt) * vec2(uRes.x / uRes.y, 1.15)));
          vec3 c;
          if (id < 0.5) {
            // the evening sky, with cut-out clouds: cream where the sun reaches, mauve below
            float h = clamp((vUv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
            vec3 sky = lin(mix(cSky[2], mix(cSky[1], cSky[0], smoothstep(0.1, 0.85, h)), smoothstep(-0.02, 0.4, h)));
            sky = tone(sky * (0.94 + 0.16 * big) + vec3(1.0, 0.62, 0.24) * near * 0.6);
            float cloud = wideAt(q * vec2(0.6, 1.35) + vec2(40.0, 0.0)) + 0.22 * cloudAt(q, 0.3) - 0.1;
            float lift = wideAt((q + vec2(-14.0, 24.0)) * vec2(0.6, 1.35) + vec2(40.0, 0.0)) + 0.22 * cloudAt(q, 0.3) - 0.1;
            float body = smoothstep(0.55, 0.565, cloud - h * 0.05) * smoothstep(0.0, 0.12, h);
            float sunlit = smoothstep(0.56, 0.6, lift - h * 0.05);
            vec3 puff = mix(tone(vec3(0.52, 0.46, 0.5) + vec3(0.5, 0.26, 0.08) * near), tone(vec3(1.0, 0.78, 0.52) + 0.2 * near), sunlit);
            c = mix(sky, puff, body * 0.86);
          } else {
            float spec = mod(l.a, 4.0);
            float rim = floor(l.a / 4.0) / 50.0;
            bool hero = id > 7.5;
            float edge = (mid - 0.5) * (id == 10.0 ? 0.08 : 0.16);
            float n = min(l.g, smoothstep(-0.06, 0.5, l.r + 0.06)) * (0.4 + 0.6 * l.b);
            float t = smoothstep(0.36, 0.42, n + edge);
            float t2 = smoothstep(0.80, 0.9, n + edge * 1.3);
            // three flat paints for each thing, mixed by the light: in shadow, in sun, and full in the sun
            vec3 al = lin(a.rgb);
            if (hero) al = mix(vec3(lum(al)), al, id == 10.0 ? 0.84 : 0.9);
            vec3 amb = mix(vec3(0.34, 0.27, 0.19), vec3(0.4, 0.46, 0.64), f.y * 0.5 + 0.5) * (0.62 + 0.38 * l.b);
            vec3 sunny = tone(al * (sunC * 0.86 + amb) * (0.95 + 0.16 * (big - 0.5)));
            vec3 shady = tone(al * (amb * 1.2 + vec3(0.1, 0.04, 0.02)));
            vec3 blaze = tone(al * (sunC * 1.3 + amb) + vec3(0.12, 0.08, 0.035) * lum(al));
            float dry = smoothstep(0.26, 0.37, n + edge) * (1.0 - t);
            shady *= (1.0 - 0.12 * dry) * (0.92 + 0.12 * mid);
            if (id == 21.0) shady = mix(shady, sunny * vec3(0.8, 0.66, 0.64), 0.55); // her skin keeps its warmth in the shade
            c = mix(shady, sunny, t);
            c = mix(c, blaze, t2 * (id == 21.0 ? 0.2 : id == 27.0 ? 0.6 : 0.8));
            if (hero) {
              if (spec > 0.1) c = mix(c, vec3(1.0, 0.89, 0.68), smoothstep(0.13, 0.2, spec + edge * 0.4) * (id == 10.0 ? 0.34 : 0.45));
              // the low sun catches the edge that faces it
              float side = l.g * smoothstep(-0.3, 0.5, dot(normalize(f.xz + 1e-4), normalize(uSun.xz)));
              c = mix(c, tone(al * 2.0 + vec3(0.4, 0.26, 0.12)), smoothstep(0.3, 0.36, rim * side + edge * 0.3) * (id == 21.0 ? 0.3 : 0.55));
            }
            float far = 1.0 - exp(-max(0.0, f.a - 8.0) * 0.0085);
            vec3 air = tone(lin(mix(mix(cSky[2], cSky[1], 0.5), vec3(0.6, 0.7, 0.76), 0.5)) * 0.92 + vec3(1.0, 0.6, 0.25) * near * 0.4);
            if (id == 5.0) {
              float band = cloudAt(q * vec2(0.45, 1.7) + 60.0, 1.3);
              vec3 straw = tone(lin(vec3(0.8, 0.68, 0.34)) * (sunC * 0.8 + 0.3));
              c = mix(sunny * vec3(0.88, 0.93, 0.9), straw, 0.34 * smoothstep(0.42, 0.72, band) + 0.03);
              c = mix(c, air, clamp(far * 1.1, 0.0, 0.7));
              c = mix(c * vec3(0.5, 0.58, 0.72), c, smoothstep(0.3, 0.6, l.g + edge));
            } else if (id == 3.0) c = mix(mix(shady, tone(al * (sunC * 0.8 + amb)), smoothstep(0.38, 0.46, l.r + edge * 2.0)), air, clamp(far, 0.0, 0.6));
            else if (id < 2.5) c = mix(c, air, clamp(far * 0.8 + 0.12 * big, 0.0, 0.66));
          }
          o = vec4(c, id < 0.5 ? 0.0 : id < 3.5 ? 0.3 : id < 7.5 ? 0.55 : 1.0);
        }`, G),
      ink: pass(`${READ}
        void main() {
          vec2 q = sheet(vUv);
          vec2 wob = (vec2(cloudAt(q, 0.2), cloudAt(q + 200.0, 0.2)) - 0.5) * 3.2 * uPx / uRes;
          float was = idAt(vUv);
          if (was > 2.5 && was < 3.5) wob *= 3.0;
          vec2 uv = vUv + wob + vec2(1.1, -0.9) * uPx / uRes; // the wash misses its lines by a hair
          vec4 a = texture(tColor, uv);
          float id = floor(a.a * 32.0);
          vec4 l = texture(tLight, uv);
          vec4 f = texture(tFacing, uv);
          float big = cloudAt(q, 0.9);
          float mid = cloudAt(q + 77.0, 0.36);
          vec3 c;
          if (id < 0.5) {
            float h = clamp((vUv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
            // plain round clouds left as bare paper
            float cloud = wideAt(q * vec2(0.75, 1.3) + vec2(40.0, 0.0)) + 0.22 * cloudAt(q, 0.3) - 0.1;
            float white = smoothstep(0.56, 0.575, cloud - h * 0.06);
            float under = smoothstep(0.56, 0.575, wideAt((q + vec2(0.0, 26.0)) * vec2(0.75, 1.3) + vec2(40.0, 0.0)) + 0.22 * cloudAt(q, 0.3) - 0.1 - h * 0.06);
            c = mix(cSky[2], mix(cSky[1], cSky[0], smoothstep(0.2, 1.0, h)), smoothstep(0.0, 0.35, h));
            c = mix(cPaper, c, 0.78 + 0.2 * big);
            c = mix(c, mix(c, cPaper, 0.72 + 0.28 * under), white);
          } else {
            float spec = mod(l.a, 4.0);
            float edge = (mid - 0.5) * (id == 10.0 ? 0.08 : 0.16); // a coat takes a cleaner wash than cloth or leaves
            float n = min(l.g, smoothstep(-0.02, 0.5, l.r + 0.08)) * (0.4 + 0.6 * l.b) ;
            bool hero = id > 7.5;
            float t = smoothstep(0.36, 0.42, n + edge);
            float t2 = smoothstep(0.80, 0.9, n + edge * 1.3);
            vec3 glaze = mix(vec3(0.70, 0.62, 0.80), vec3(0.76, 0.66, 0.70), mid);
            vec3 full = a.rgb * (0.97 + 0.14 * (big - 0.5));
            vec3 shade = full * glaze;
            // a glaze dries darker along its own edge
            float dry = smoothstep(0.26, 0.37, n + edge) * (1.0 - t);
            shade *= 1.0 - 0.13 * dry;
            shade *= 0.84 + 0.2 * smoothstep(0.0, 0.5, n) + 0.1 * mid;
            c = mix(shade, full, t);
            c = mix(c, mix(full, cPaper, 0.34), t2 * (id == 21.0 ? 0.2 : hero ? 0.8 * smoothstep(0.04, 0.34, lum(a.rgb)) : 0.45)); // dark things stay dark in the sun
            if (hero && spec > 0.1) c = mix(c, cPaper, smoothstep(0.13, 0.2, spec + edge * 0.4) * (id == 10.0 ? 0.38 : 0.55));
            if (id == 5.0) { float lay_ = cloudAt(q * vec2(0.45, 1.7) + 60.0, 1.3); c = mix(a.rgb, cPaper, 0.08 + 0.3 * smoothstep(0.4, 0.75, lay_) + 0.3 * smoothstep(5.0, 40.0, f.a)); c = mix(c * vec3(0.62, 0.72, 0.8), c, smoothstep(0.3, 0.6, l.g + edge)); }
            if (id < 2.5) c = mix(a.rgb, cPaper, 0.15 + 0.35 * big);
            if (id == 3.0) c = mix(mix(a.rgb * vec3(0.74, 0.8, 0.84), a.rgb, smoothstep(0.42, 0.5, l.r + edge * 2.0)), cPaper, 0.12 + 0.12 * mid);
          }
          o = vec4(c, id < 0.5 ? 0.0 : id < 3.5 ? 0.3 : id < 7.5 ? 0.55 : 1.0);
        }`, G),
    };
    const blur = pass(`uniform sampler2D tIn; uniform vec2 uDir;
      void main() {
        vec4 s = vec4(0.0); float w = 0.0;
        for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) / 9.0); s += texture(tIn, vUv + uDir * float(i) * uPx / uRes) * k; w += k; }
        o = s / w;
      }`, { tIn: T(), uDir: { value: new THREE.Vector2() } });

    // Lines from the first drawing. Two strengths: round the outside of things, and along folds inside them.
    const LINES = `
      vec2 lines(vec2 uv, float r) {
        vec2 e = r * uPx / uRes;
        float id = idAt(uv);
        vec4 f = texture(tFacing, uv);
        float outer = 0.0, inner = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7854 + 0.39;
          vec2 u = uv + vec2(cos(a), sin(a)) * e;
          float k = idAt(u);
          vec4 g = texture(tFacing, u);
          float dz = abs(g.a - f.a);
          bool soft = (id == 27.0 && k == 27.0) || (id == 12.0 && k == 12.0) || (id == 13.0 && k == 13.0) || id == 3.0 || id == 5.0;
          if (abs(k - id) > 0.5) outer += (max(k, id) > 7.5 || dz > 4.0) ? 1.0 : 0.3;
          else if (id > 7.5) {
            if (dz > 0.09) outer += soft ? 0.12 : 0.85;
            else if (!soft) inner += smoothstep(0.35, 0.9, distance(g.xyz, f.xyz)) * 0.8;
            else inner += smoothstep(0.02, 0.06, dz) * 0.3;
          } else if (id == 3.0 && dz > 1.0) outer += 0.5;
        }
        return vec2(outer, inner) / 8.0;
      }`;
    const finish = {
      wash: pass(`${READ} ${LINES}
        uniform sampler2D tIn, tSoft;
        void main() {
          vec2 q = sheet(vUv);
          vec4 s = texture(tIn, vUv);
          vec4 b = texture(tSoft, vUv);
          float grain = texture(tNoise, q / 330.0).g - 0.5;
          float fine = texture(tNoise, q / 210.0 + 0.3).b - 0.5;
          float big = wideAt(q);
          float mid = cloudAt(q + 33.0, 0.3);
          // wet in wet: the scenery runs, the horse holds its edge
          float run = mix(0.85, 0.0, smoothstep(0.35, 0.8, b.a));
          vec3 c = mix(s.rgb, b.rgb, run * smoothstep(0.35, 0.6, mid));
          // paint gathers where a wash stops
          float edge = clamp((lum(b.rgb) - lum(s.rgb)) * 2.6, 0.0, 0.5);
          float loss = clamp((lum(s.rgb) - lum(b.rgb)) * 1.2, 0.0, 0.25);
          vec3 ink = c / max(cPaper, 0.01);
          float d = 1.0 + edge * 1.5 - loss * 0.5 + (big - 0.5) * 0.5 + grain * 0.5 + fine * 0.18;
          ink = pow(clamp(ink, 0.02, 1.0), vec3(d));
          // the sheet shows through where the brush ran dry
          float dry = smoothstep(0.2, 0.42, grain + (lum(ink) - 0.72) * 0.8);
          ink = mix(ink, vec3(1.0), dry * 0.45);
          // the picture stops short of the edge of the sheet
          vec2 m = min(vUv, 1.0 - vUv) * uRes / uPx;
          float rim = min(m.x * 0.85, m.y) + (big - 0.5) * 120.0 + (mid - 0.5) * 60.0 + fine * 14.0 - 34.0;
          float in_ = smoothstep(0.0, 5.0, rim);
          ink = pow(ink, vec3(1.0 + 0.55 * smoothstep(13.0, 3.0, rim) * in_));
          ink = mix(vec3(1.0), ink, in_);
          // pencil, drawn first and half lost
          vec2 j = (vec2(cloudAt(q, 0.14), cloudAt(q + 90.0, 0.14)) - 0.5) * 5.0 * uPx / uRes;
          vec2 e = lines(vUv + j, 0.9);
          float pen = smoothstep(0.1, 0.55, e.x * 0.8 + e.y * 0.7) * smoothstep(-0.32, 0.22, grain + (mid - 0.42) * 0.9);
          pen *= texture(tIn, vUv).a > 0.7 || idAt(vUv) > 7.5 ? 0.5 : 0.2;
          ink = mix(ink, ink * vec3(0.42, 0.36, 0.36), pen * in_);
          vec3 sheetC = cPaper * (1.0 + grain * 0.05 + fine * 0.015);
          o = vec4(ink * sheetC, 1.0);
        }`, { ...G, tIn: T(), tSoft: T() }),
      ink: pass(`${READ} ${LINES}
        uniform sampler2D tIn, tSoft; uniform float uGold;
        void main() {
          vec2 q = sheet(vUv);
          vec4 s = texture(tIn, vUv);
          vec4 b = texture(tSoft, vUv);
          float grain = texture(tNoise, q / 330.0).g - 0.5;
          float big = cloudAt(q, 0.9);
          float mid = cloudAt(q + 33.0, 0.3);
          float edge = clamp((lum(b.rgb) - lum(s.rgb)) * 2.0, 0.0, 0.3);
          vec3 c = pow(clamp(s.rgb / cPaper, 0.02, 1.0), vec3(1.0 + edge * 0.7 + (big - 0.5) * 0.28 + grain * 0.24));
          vec2 j = (vec2(cloudAt(q, 0.16), cloudAt(q + 90.0, 0.16)) - 0.5) * 3.4 * uPx / uRes;
          vec2 uv = vUv + j;
          float id = idAt(uv);
          // the pen presses harder in shadow and lifts in the sun
          vec4 l = texture(tLight, uv);
          float press = mix(1.75, 0.95, smoothstep(0.1, 0.8, min(l.g, l.r + 0.2))) * (0.72 + 0.62 * mid);
          vec2 e = lines(uv, press);
          vec2 e2 = lines(uv, press * 0.55);
          float hero = step(7.5, id);
          float pen = smoothstep(0.16, 0.42, max(e.x, e2.x)) + smoothstep(0.22, 0.5, e.y) * 0.75 * step(0.33, mid + (1.0 - l.g) * 0.3);
          vec3 far = mix(c * 0.62, vec3(0.33, 0.25, 0.22), 0.25);
          vec3 inkC = vec3(0.24, 0.14, 0.12);
          float d = texture(tFacing, uv).a;
          bool nearHero = max(e.x, 0.0) > 0.0 && (hero > 0.5 || d < 11.0);
          c = mix(c, nearHero ? inkC : far, clamp(pen, 0.0, 1.0) * (nearHero ? 0.9 : 0.5));
          c *= cPaper * (1.0 + grain * 0.045);
          // the grade of Painted light: cooler darks, a little more colour, corners held back
          float L = lum(c);
          vec3 g = mix(c, c * vec3(0.9, 0.97, 1.14) + vec3(0.0, 0.004, 0.016), smoothstep(0.42, 0.05, L) * 0.6);
          g = mix(vec3(lum(g)), g, 1.1);
          vec2 m = vUv - 0.5;
          c = mix(c, g * (1.0 - dot(m, m) * 0.34), uGold);
          o = vec4(c, 1.0);
        }`, { ...G, tIn: T(), tSoft: T(), uGold: { value: 0 } }),
      // Which way the brush should run, from the way the colours change.
      flow: pass(`uniform sampler2D tIn;
        void main() {
          vec2 e = 1.2 * uPx / uRes;
          #define S(x, y) texture(tIn, vUv + vec2(x, y) * e).rgb
          vec3 gx = S(1, -1) + 2.0 * S(1, 0) + S(1, 1) - S(-1, -1) - 2.0 * S(-1, 0) - S(-1, 1);
          vec3 gy = S(-1, 1) + 2.0 * S(0, 1) + S(1, 1) - S(-1, -1) - 2.0 * S(0, -1) - S(1, -1);
          o = vec4(dot(gx, gx), dot(gy, gy), dot(gx, gy), 1.0);
        }`, { tIn: T() }),
      brush: pass(`uniform sampler2D tIn, tFlow;
        void main() {
          vec3 t = texture(tFlow, vUv).rgb;
          float r = sqrt(max(0.0, (t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z));
          float l1 = 0.5 * (t.x + t.y + r), l2 = 0.5 * (t.x + t.y - r);
          vec2 v = vec2(l1 - t.x, -t.z);
          v = length(v) > 1e-5 ? normalize(v) : vec2(0.0, 1.0);
          float an = l1 + l2 > 1e-5 ? (l1 - l2) / (l1 + l2) : 0.0;
          vec4 me = texture(tIn, vUv);
          float R = mix(7.5, 3.1, me.a) * uPx;
          vec2 ax = v * R * (1.0 + an * 0.9);
          vec2 ay = vec2(-v.y, v.x) * R / (1.0 + an * 0.9);
          vec4 sum = vec4(0.0);
          vec3 mid = me.rgb;
          for (int k = 0; k < 8; k++) {
            vec3 m = mid * 0.7, s = mid * mid * 0.7; float w = 0.7;
            for (int i = 0; i < 7; i++) {
              float d = i < 1 ? 0.33 : i < 3 ? 0.62 : 1.0;
              float a = i < 1 ? 0.0 : i < 3 ? (float(i) - 1.5) * 0.44 : (float(i) - 4.5) * 0.2;
              a += float(k) * 0.7854;
              vec2 p = (ax * cos(a) + ay * sin(a)) * d / uRes;
              vec3 c = texture(tIn, vUv + p).rgb;
              float q = exp(-d * d * 0.9);
              m += c * q; s += c * c * q; w += q;
            }
            m /= w; s = abs(s / w - m * m);
            float g = 1.0 / (1.0 + pow(900.0 * (s.r + s.g + s.b), 3.0));
            sum += vec4(m, 1.0) * g;
          }
          o = vec4(sum.rgb / sum.a, me.a);
        }`, { tIn: T(), tFlow: T() }),
      light: pass(`${READ} uniform sampler2D tIn, tFlow, tRaw;
        void main() {
          vec2 q = sheet(vUv);
          vec3 t = texture(tFlow, vUv).rgb;
          float r = sqrt(max(0.0, (t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z));
          vec2 v = vec2(0.5 * (t.x + t.y + r) - t.x, -t.z);
          v = length(v) > 1e-4 ? normalize(v) : normalize(vec2(1.0, 0.25));
          vec4 c = texture(tIn, vUv);
          // bristle marks: grain dragged along the stroke
          float b = 0.0;
          for (int i = -4; i <= 4; i++) b += texture(tNoise, (q + v * float(i) * 2.6) / 250.0).b;
          b = b / 9.0 - 0.5;
          float s2 = 0.0;
          vec2 side = vec2(-v.y, v.x);
          for (int i = -4; i <= 4; i++) s2 += texture(tNoise, (q + side * 1.1 + v * float(i) * 2.6) / 250.0).b;
          s2 = s2 / 9.0 - 0.5;
          float ridge = (b - s2);
          vec3 p = c.rgb;
          // bring back a little of the drawing on the horse and rider, so faces and tack stay crisp
          bool skin_ = idAt(vUv) == 21.0;
          p = mix(p, texture(tRaw, vUv).rgb, c.a > 0.75 ? (skin_ ? 0.62 : 0.4) : 0.0);
          float rough = skin_ ? 0.35 : 1.0;
          p *= 1.0 + b * 0.34 * rough;
          p += ridge * 0.3 * rough * (0.3 + lum(p));
          float weave = texture(tNoise, q / 300.0).g - 0.5;
          p *= 1.0 + weave * 0.05;
          // warm lights, cool darks
          float L = lum(p);
          p = mix(p, p * vec3(0.9, 0.97, 1.16) + vec3(0.0, 0.004, 0.02), smoothstep(0.42, 0.05, L) * 0.7);
          p = mix(vec3(L), p, 1.12);
          vec2 m = vUv - 0.5;
          p *= 1.0 - dot(m, m) * 0.42;
          o = vec4(p, 1.0);
        }`, { ...G, tIn: T(), tFlow: T(), tRaw: T() }),
      show: pass('uniform sampler2D tIn; void main() { o = vec4(texture(tIn, vUv).rgb, 1.0); }', { tIn: T() }),
    };

    // ------------------------------------------------------------ targets
    let W = 0;
    let H = 0;
    let px = 1;
    let gbuf = null;
    const rts = {};
    const target = (name, linear = true) => {
      if (!rts[name]) rts[name] = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter, magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter });
      return rts[name];
    };
    /** w, h: pixels to paint at. Strokes, lines and paper scale with the height, so any size looks alike. */
    function size(w, h) {
      if (w === W && h === H) return;
      W = w;
      H = h;
      px = h / 900;
      if (gbuf) gbuf.dispose();
      gbuf = new THREE.WebGLMultipleRenderTargets(w, h, 3, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      gbuf.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      for (const k in rts) {
        rts[k].dispose();
        delete rts[k];
      }
    }
    const run = (mat, to, set = {}) => {
      for (const k in set) mat.uniforms[k].value = set[k];
      mat.uniforms.uRes.value.set(W, H);
      mat.uniforms.uPx.value = px;
      quad.material = mat;
      renderer.setRenderTarget(to);
      renderer.render(flat, flatCam);
    };

    let look = null;
    function setLook(name) {
      look = LOOKS[name];
      const c = look;
      shared.cA.value = [c.grass[0], c.grass[1], c.ground, c.hill1, c.hill2, c.flower[0], c.flower[1], c.flower[2], c.top, c.trim, c.breeches, c.boots, c.leather, c.skin, c.hair[0], c.hair[1], c.hair[2], c.pad, c.leaf[0], c.leaf[1], c.trunk, c.pole[0], c.pole[1], c.post].map(col);
      shared.uCartoon.value = c.style ? 1 : 0;
      shared.tFace.value = c.style ? faces.cartoon : faces.plain;
      finish.ink.uniforms.uGold.value = name === 'gold' ? 1 : 0;
      shared.uSun.value.fromArray(c.sun).normalize();
      G.cPaper.value = col(c.paper);
      G.cSky.value = c.sky.map(col);
      for (const m of [...Object.values(lay), ...Object.values(finish)]) if (m.uniforms.cPaper) {
        m.uniforms.cPaper.value = G.cPaper.value;
        m.uniforms.cSky.value = G.cSky.value;
      }
    }
    function setCoat(name) {
      const c = COATS[name];
      for (const [u, k] of [['cBase', 'base'], ['cDeep', 'deep'], ['cLight', 'light'], ['cPoints', 'points'], ['cMane', 'mane']]) shared[u].value = col(c[k]);
      shared.uSocks.value.fromArray(c.socks);
      shared.uCoat.value.set(c.dapple, c.k, c.face);
    }

    const v = new THREE.Vector3();
    /** Paint one picture. hide: things that must not cast a shadow (ground, hills, trees). */
    function render(scene, camera, { time = 0, slide = 0, focus = [0.2, 1.2, 0], hide = [], out = null, anchors, sunX = null } = {}) {
      shared.uSun.value.fromArray(look.sun);
      if (sunX !== null) shared.uSun.value.x = sunX;
      shared.uSun.value.normalize();
      shared.uTime.value = time;
      shared.uSlide.value = slide;
      if (anchors) {
        // markings are painted by where a point was before any change of proportions
        const A = window.HORSE_MESH.anchors;
        shared.uEye.value.fromArray(A.eye);
        shared.uNostril.value.fromArray(A.nostril);
        shared.uMuzzle.value.fromArray(A.muzzle);
        shared.uMouth.value.set(...A.mouth[0], ...A.mouth[1]);
        shared.uPoll.value.set(A.face.x, A.face.y, A.face.c, A.face.s);
        shared.uHead.value.fromArray(A.eyes);
      }
      renderer.autoClear = true;
      const s = shared.uSun.value;
      shadowCam.position.set(focus[0] + s.x * 10, focus[1] + s.y * 10, focus[2] + s.z * 10);
      shadowCam.lookAt(v.fromArray(focus));
      shadowCam.updateMatrixWorld(true);
      shadowCam.updateProjectionMatrix();
      const was = hide.map((m) => m.visible);
      hide.forEach((m) => (m.visible = false));
      scene.overrideMaterial = shadowMat;
      renderer.setRenderTarget(shadowRT);
      renderer.render(scene, shadowCam);
      scene.overrideMaterial = null;
      hide.forEach((m, i) => (m.visible = was[i]));
      shared.uShadowM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(shadowCam.projectionMatrix).multiply(shadowCam.matrixWorldInverse);

      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(gbuf);
      renderer.render(scene, camera);

      camera.updateMatrixWorld();
      v.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const horizon = 0.5 - (Math.tan(Math.asin(v.y)) / Math.tan((camera.fov * Math.PI) / 360)) * 0.5;
      v.copy(camera.position).addScaledVector(s, 100).project(camera);
      const g = { tColor: gbuf.texture[0], tFacing: gbuf.texture[1], tLight: gbuf.texture[2], uHorizon: horizon, uSunAt: new THREE.Vector2(0.16, horizon + 0.22) };
      const name = Object.keys(LOOKS).find((k) => LOOKS[k] === look);
      const A = target('a');
      run(lay[name], A, g);
      if (name === 'light') {
        run(finish.flow, target('f'), { tIn: A.texture });
        run(blur, target('g'), { tIn: rts.f.texture, uDir: new THREE.Vector2(1, 0) });
        run(blur, rts.f, { tIn: rts.g.texture, uDir: new THREE.Vector2(0, 1) });
        run(finish.brush, target('b'), { tIn: A.texture, tFlow: rts.f.texture });
        run(finish.light, out, { ...g, tIn: rts.b.texture, tFlow: rts.f.texture, tRaw: A.texture });
      } else {
        const k = name === 'wash' ? 1.25 : 0.8;
        run(blur, target('b'), { tIn: A.texture, uDir: new THREE.Vector2(k, 0) });
        run(blur, target('c'), { tIn: rts.b.texture, uDir: new THREE.Vector2(0, k) });
        run(finish[name === 'gold' ? 'ink' : name], out, { ...g, tIn: A.texture, tSoft: rts.c.texture });
      }
      renderer.setRenderTarget(null);
    }
    return { size, setLook, setCoat, dress, render, looks: LOOKS, coats: COATS };
  };
  window.HorsePaint.LOOKS = LOOKS;
  window.HorsePaint.COATS = COATS;
})();
