// Golden ink: how the horse game is painted. Pen lines over flat washes, in low evening sun.
//
// The scene is drawn once into three plain pictures: the bare colour of things, which way they face,
// and how the sun falls on them. The final image is then painted from those, as screen work.
//
//   const paint = HorsePaint(THREE, renderer);
//   paint.dress(rig, HorseCoats.look(genes, age));   // each horse has its own colours
//   paint.dress(rig, look, { data, wide, tall, x0, cell });   // and mud: see groom.js for the squares. Then rig.mud.needsUpdate
//   paint.scenery(meshes);                           // anything else: a mesh with a `part` from PARTS
//   paint.size(width, height);
//   paint.render(scene, camera, { time, focus: [x, y, z], hide: [meshes that cast no shadow] });
//
// Scenery needs a `form` attribute, two numbers a point: how open it is to the sky (1 is fully), and a
// second that depends on the part (stripes on a pole, the tone of a flower).
(function () {
  'use strict';
  const PARTS = {
    sky: 0, hill1: 1, hill2: 2, leaf: 3, trunk: 4, ground: 5, grass: 6, flower: 7, pole: 8, post: 9,
    horse: 10, ear: 11, mane: 12, tail: 13, saddle: 14, pad: 15, flap: 16, bridle: 17, rein: 18, metal: 19, leather: 20,
    face: 21, hands: 22, top: 23, arms: 24, breeches: 25, boots: 26, cap: 27, hair: 28, glasses: 29, gold: 30, bead: 31, collar: 32, buckle: 19,
    // a riding ring: sand, painted boards, boards with a letter, hoofprints, a line to follow and clods of sand
    sand: 33, board: 34, sign: 35, print: 36, guide: 37, clod: 38,
    // painted timber, brick, straw and so on: form.x picks a colour from COLOURS.paint, form.y is how open to the sky it is
    wood: 39,
    // stone setts in a stable yard, open water, and grass with a path worn in it (form.y: how worn; above 1 it is a beach, darker where the sea has been)
    setts: 40, water: 41, field: 42,
  };
  // Neighbours that should not get a hard line between them share a number.
  const LINE = { ear: 10, arms: 21, hands: 21, cap: 27, hair: 27, grass: 5, flower: 5, leaf: 3, trunk: 3, collar: 17, sand: 6, board: 11, sign: 22, print: 6, guide: 6, clod: 6, wood: 11, setts: 5, water: 6, field: 5 };

  const NOISE = `
    uniform sampler2D tNoise; // r: clouds, g: paper, b: fine, a: speckle. Tiles.
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n3(vec3 p) { // cloud noise on an object, from two sides
      return texture(tNoise, p.xy * 0.13 + p.z * 0.071).r * 0.5 + texture(tNoise, p.zy * 0.13 + 0.37 + p.x * 0.053).r * 0.5;
    }
  `;

  const COLOURS = {
    paper: '#fbf0d8', sun: [-0.62, 0.42, 0.5], sky: ['#6f9cc0', '#e6d0a4', '#f8c884'],
    // grass and leaves are kept a step lighter than dark legs, so those stay easy to see
    grass: ['#66752f', '#bfa54c'], ground: '#87883f', hill1: '#86a6c6', hill2: '#5f8a70', leaf: ['#4d6c33', '#b8a447'], trunk: '#4a3a2c', flower: ['#f1c24e', '#d8694a', '#f2e6c8'],
    pole: ['#b23a2c', '#f0e6d2'], post: '#8a6a48',
    sand: ['#cfb489', '#a88a5e'], board: '#efe8da', guide: ['#3f78a8', '#fffdf4', '#cf4a2c', '#5a2d6e', '#3a2a24', '#3f8f4e', '#e8a127', '#fff6dc'], // guide: walk, trot, canter, gallop, halt, good, nearly, a plain mark
    //      white      red        blue       green      yellow     dark wood  pale wood  black      brick      stone      straw      slate      teal       orange     plum       shade inside  skin
    paint: ['#f1e9da', '#b8402a', '#35638c', '#3f6b4a', '#e2b04a', '#5b4030', '#b48a5a', '#2f2826', '#a8583f', '#a59a8a', '#d9b468', '#5d6470', '#2f6b66', '#cf7a35', '#6b4668', '#3a2c28', '#cf9170'],
    top: '#f5f2ea', trim: '#3f6a62', breeches: '#c8b096', boots: '#4a2a1a', leather: '#6b3a1e', pad: '#e8e4d8', skin: '#eab79a', hair: ['#77522c', '#c4965a', '#e8c890'],
  };

  window.HorsePaint = function (THREE, renderer) {
    const col = (c) => new THREE.Color(c);
    const shared = {
      tNoise: { value: null }, uSun: { value: new THREE.Vector3() }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uSlide: { value: new THREE.Vector2() },
      cA: { value: null }, uEye: { value: new THREE.Vector3() }, uNostril: { value: new THREE.Vector3() }, uMuzzle: { value: new THREE.Vector2() }, uMouth: { value: new THREE.Vector4() }, uPoll: { value: new THREE.Vector4() }, uHead: { value: new THREE.Vector2() },
      tFace: { value: null }, tShut: { value: null }, tTattoo: { value: null }, tSign: { value: null }, cSand: { value: null }, cBoard: { value: null }, cGuide: { value: null }, cPaint: { value: null },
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
    shared.tFace.value = picture(window.HorseFace.face({ big: 1.24, bold: 1.35 }));
    shared.tShut.value = picture(window.HorseFace.face({ big: 1.24, bold: 1.35, shut: true }));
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
      uniform float uPart; uniform float uLine; uniform vec2 uSlide;
      uniform vec3 uSun; uniform float uTime; uniform highp sampler2D uShadow; uniform mat4 uShadowM;
      uniform vec3 cBase, cDeep, cLight, cPoints, cMane, cMuzzle, cIris; // this horse's colours
      uniform vec4 uCoat; // dapples, strength of the dark points, roan, flecks
      uniform vec4 uMark; // star, blaze, snip, dun stripe
      uniform vec4 uSocks; // white on each leg, 0 to 1
      uniform vec3 uPatch; // how much is white, where it falls, foal fluff
      uniform vec2 uLids; // how far shut its eyes and hers are
      uniform float uEyeBig;
      uniform sampler2D tMud; uniform vec4 uMud; // mud, dust and shine on each side, and where: left edge, width, height, 1 if any
      uniform vec3 uEye, uNostril; uniform vec4 uMouth, uPoll; uniform vec2 uMuzzle, uHead;
      uniform sampler2D tFace, tShut, tTattoo, tSign;
      uniform vec3 cSand[2]; uniform vec3 cBoard; uniform vec3 cGuide[8]; uniform vec3 cPaint[17];
      uniform vec3 cA[24];
      ${NOISE}
      bool is(float p) { return abs(uPart - p) < 0.5; }
      float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }

      // large white patches with clean edges: over the back and down the legs, the head left coloured
      float patchAt(vec3 p) {
        if (uPatch.x < 0.01) return 0.0;
        vec3 q = p * vec3(2.3, 1.9, 1.5) + vec3(uPatch.y * 31.0, uPatch.y * 17.0, uPatch.y * 23.0);
        float f = n3(q) + 0.16 * (n3(p * 9.0) - 0.5) + 0.2 * smoothstep(0.85, 0.6, p.y) - 0.5 * smoothstep(0.9, 1.0, p.x) + 0.05 * smoothstep(1.35, 1.6, p.y);
        float w = smoothstep(-0.012, 0.012, f - (1.0 - uPatch.x));
        return max(w, smoothstep(0.62, 0.58, p.y + (n3(p * 7.0) - 0.5) * 0.3));
      }

      vec3 horse(vec3 p, vec3 n, inout float gloss) {
        float m = n3(p * 3.0) - 0.5;
        float m2 = n3(p * 9.0 + 3.0) - 0.5;
        vec3 c = cBase;
        c = mix(c, cDeep, clamp(smoothstep(1.3, 1.62, p.y) * 0.45 + m * 0.7, 0.0, 0.75) * step(p.x, 0.95));
        // paler where the coat is thin: belly, flank, inside of the legs, round the muzzle and eye
        float under = smoothstep(0.15, -0.8, n.y) * smoothstep(0.55, 0.85, p.y) * step(p.y, 1.15);
        c = mix(c, cLight, clamp(under * 0.75 + smoothstep(0.1, 0.02, abs(p.x + 0.3)) * 0.1, 0.0, 0.8));
        // dapples: pale discs with dark rims
        if (uCoat.x > 0.02) {
          vec2 q = vec2(p.x, p.y + abs(p.z) * 0.6) * 11.0;
          vec2 g = floor(q);
          float d = 1.0;
          for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            vec2 h = g + vec2(i, j);
            vec2 o = vec2(hash(h), hash(h + 7.7));
            d = min(d, length(q - h - o) * (0.8 + 0.5 * hash(h + 3.1)));
          }
          float where = smoothstep(0.75, 1.05, p.y) * smoothstep(1.0, 0.55, p.x) + 0.15;
          c = mix(c, mix(cLight, cDeep, smoothstep(0.2, 0.62, d)), clamp(where, 0.0, 1.0) * 0.62 * uCoat.x);
          c = mix(c, cLight, smoothstep(0.85, 1.2, p.x) * 0.55 * uCoat.x);
        }
        // points: legs, muzzle, ear tips
        bool fore = p.x > 0.1;
        float legTop = fore ? 0.68 : 0.78;
        float leg = smoothstep(legTop + 0.06, legTop - 0.2, p.y + m * 0.25);
        // white hairs mixed through a roan's body, but not its head or legs
        if (uCoat.z > 0.01) {
          float hairs = texture(tNoise, vec2(p.x + p.z * 0.6, p.y) * vec2(3.1, 1.3)).b;
          float body = smoothstep(0.62, 0.95, p.y) * smoothstep(1.02, 0.78, p.x);
          c = mix(c, vec3(0.9, 0.86, 0.82), clamp(0.2 + hairs * 0.62, 0.0, 0.8) * body * uCoat.z);
        }
        c = mix(c, cPoints, leg * uCoat.y);
        if (uMark.w > 0.01) {
          // the dun stripe down the back, a bar across the shoulder, and rungs on the legs
          float back = smoothstep(0.03, 0.017, abs(p.z) + m2 * 0.012) * smoothstep(0.2, 0.5, n.y) * step(p.x, 0.62);
          float bar = smoothstep(0.024, 0.01, abs(p.x - 0.46 - (1.6 - p.y) * 0.1)) * smoothstep(1.34, 1.52, p.y) * step(p.x, 0.6);
          float y = p.y - (fore ? 0.6 : 0.68);
          float rung = smoothstep(0.35, 0.75, sin(y * 105.0 + m2 * 9.0)) * smoothstep(0.02, 0.09, y) * smoothstep(0.26, 0.16, y);
          c = mix(c, cPoints, clamp(max(back, max(bar * 0.6, rung * 0.7)), 0.0, 1.0) * uMark.w);
        }
        // a grey that has gone white keeps flecks of its old colour
        if (uCoat.w > 0.01) c = mix(c, vec3(0.5, 0.36, 0.3), smoothstep(0.74, 0.86, texture(tNoise, vec2(p.x + p.z, p.y - p.z * 0.4) * 1.9).b) * uCoat.w * 0.5 * smoothstep(0.7, 1.0, p.y));
        float muz = distance(p.xy, uMuzzle);
        c = mix(c, cMuzzle, smoothstep(0.17, 0.05, muz + m * 0.07) * (0.35 + 0.5 * uCoat.y));
        // white socks
        float sock = fore ? (p.z > 0.0 ? uSocks.x : uSocks.y) : (p.z > 0.0 ? uSocks.z : uSocks.w);
        float white = patchAt(p);
        c = mix(c, vec3(0.96, 0.94, 0.9), white);
        float tall = mix(0.11, fore ? 0.52 : 0.62, sock);
        c = mix(c, vec3(0.96, 0.94, 0.9), step(0.02, sock) * smoothstep(0.02, -0.02, p.y - tall + m2 * 0.09 * (0.4 + sock)));
        sock = max(step(0.02, sock), step(0.01, uPatch.x));
        // a star, or a star with a blaze, down the front of the face
        vec2 fromPoll = p.xy - uPoll.xy;
        float s = dot(fromPoll, uPoll.zw);
        float up = dot(fromPoll, vec2(-uPoll.w, uPoll.z));
        if (up > 0.02 && p.x > 0.95) {
          float star = uMark.x < 0.02 ? 1.0 : length(vec2((s - 0.17) * 0.8, p.z * 1.05)) - (0.012 + 0.034 * uMark.x);
          float blaze = uMark.y < 0.02 ? 1.0 : max(abs(p.z) - (0.005 + 0.027 * uMark.y) - 0.013 * uMark.y * smoothstep(0.4, 0.55, s) + m2 * 0.02, max(-s + 0.15, s - 0.36 - 0.25 * uMark.y));
          float snip = uMark.z < 0.02 ? 1.0 : length(vec2((s - 0.565) * 0.7, p.z)) - (0.008 + 0.018 * uMark.z);
          float w = min(star, min(blaze, snip));
          c = mix(c, vec3(0.97, 0.95, 0.91), smoothstep(0.006, -0.006, w + m2 * 0.014));
        }
        // hoof
        float hoof = smoothstep(0.1, 0.088, p.y);
        c = mix(c, mix(vec3(0.27, 0.23, 0.2), vec3(0.72, 0.62, 0.48), max(sock * 0.8, 0.2)), hoof);
        // eye: a runs from its back corner to its front one, b is up
        if (p.x > 0.95) {
          float big = uEyeBig;
          vec2 e = (p.xy - uEye.xy) / big;
          e = vec2(dot(e, vec2(0.891, -0.454)), dot(e, vec2(0.454, 0.891)));
          float side_ = step(0.04, abs(p.z));
          float ball = max(length(e + vec2(0.0, 0.0104)) - 0.0239, length(e - vec2(0.0, 0.0196)) - 0.0291);
          c = mix(c, c * 0.42, smoothstep(0.016, 0.0, ball) * side_ * 0.8); // dark skin round it
          c = mix(c, cLight, smoothstep(0.004, 0.0, abs(ball - 0.0125)) * smoothstep(0.004, 0.012, e.y) * side_ * 0.35);
          float in_ = smoothstep(0.0012, -0.0012, ball) * side_;
          vec3 iris = mix(cIris, cIris * vec3(0.28, 0.32, 0.5), smoothstep(-0.008, 0.005, e.y));
          iris = mix(iris, vec3(0.03, 0.02, 0.03), smoothstep(0.0012, -0.0012, length(e * vec2(0.62, 1.25) - vec2(0.0, 0.0008)) - 0.0062));
          c = mix(c, iris, in_);
          c = mix(c, vec3(0.05, 0.03, 0.03), smoothstep(0.0022, 0.0004, abs(ball)) * step(-0.002, e.y) * side_);
          gloss *= 1.0 - smoothstep(0.012, 0.0, ball);
          float lid = smoothstep(0.001, -0.001, mix(0.012, -0.012, uLids.x) - e.y) * step(0.01, uLids.x);
          vec2 g1 = e - vec2(-0.0035, 0.0052);
          c = mix(c, vec3(0.93, 0.97, 1.0), smoothstep(0.0012, -0.0006, length(g1 * vec2(0.7, 1.0)) - 0.0034) * in_);
          c = mix(c, vec3(0.62, 0.72, 0.8), smoothstep(0.003, -0.001, length((e - vec2(0.006, -0.004)) * vec2(0.6, 1.2)) - 0.002) * in_ * 0.6);
          // the lid comes down over all that
          c = mix(c, mix(cBase, cDeep, 0.6) * 0.72, in_ * lid);
          c = mix(c, vec3(0.05, 0.03, 0.03), smoothstep(0.0016, 0.0004, abs(e.y - mix(0.012, -0.012, uLids.x))) * in_ * step(0.01, uLids.x));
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
        vec2 at = vec2(p.z / 0.16 + 0.5, (q.y + 0.125) / 0.2);
        vec4 t = uLids.y > 0.45 ? texture(tShut, at) : texture(tFace, at);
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
        vec3 slide = vec3(uSlide.x, 0.0, uSlide.y);
        if (is(10.0)) {
          gloss = 0.3; c = horse(p, n, gloss);
          if (uMud.w > 0.5 && p.y < uMud.z) {
            // left side in the lower half of the picture, right in the upper; they meet along the back
            vec2 q = vec2((p.x - uMud.x) / uMud.y, p.y / uMud.z * 0.5);
            vec3 m = mix(texture(tMud, q).rgb, texture(tMud, q + vec2(0.0, 0.5)).rgb, smoothstep(-0.02, 0.02, p.z));
            float grain = texture(tNoise, vec2(p.x + p.z * 0.5, p.y) * 2.3).a;
            float cake = smoothstep(0.42, 0.5, m.r + (n3(p * 26.0) - 0.5) * 0.4);
            c = mix(c, vec3(0.66, 0.56, 0.43) * (0.9 + 0.2 * grain), clamp(m.g * 0.62, 0.0, 0.5));
            c = mix(c, vec3(0.45, 0.35, 0.24) * (0.82 + 0.4 * n3(p * 45.0)), cake * 0.96);
            // brushed hair catches the light along the big muscles
            float sheen = smoothstep(0.55, 0.95, m.b) * smoothstep(0.7, 0.95, p.y);
            c = mix(c, mix(c * 1.12, cLight, 0.22), sheen * 0.75 * smoothstep(0.5, 0.78, n3(p * vec3(3.0, 6.5, 3.0) + 7.0)) * smoothstep(0.0, 0.5, n.y + 0.35));
            gloss = mix(0.12, 0.62, m.b) * (1.0 - cake);
          }
        }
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
          } else {
            c = mix(cMane, mix(cMane, cBase, 0.5) * 1.15, clamp((str - 0.45) * 1.1 + (vStrand.z - 0.5) * 0.35 + t * 0.15, 0.0, 0.7));
            // a dun's mane is pale at the sides; a patched horse's is white where it grows from white
            if (is(12.0)) c = mix(c, mix(cBase, cLight, 0.5), uMark.w * step(0.8, vStrand.z) * 0.6);
            float root = is(12.0) ? patchAt(vec3(vStrand.w, 1.5 + (vStrand.w - 0.45) * 0.9, 0.06)) : smoothstep(0.35, 0.6, t + vStrand.z * 0.3) * step(0.01, uPatch.x);
            if (vStrand.w < 0.96) c = mix(c, vec3(0.95, 0.93, 0.89), root);
            c = mix(c, mix(c, vec3(0.8), 0.4), uCoat.z * 0.4 * step(0.6, str));
          }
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
        else if (is(32.0)) { c = cA[9] * 1.25; gloss = 0.1; } // headcollar webbing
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
        else if (is(33.0)) {
          // raked sand, worn darker where the horses go round
          vec3 w = vWorld + slide;
          float fine = smoothstep(16.0, 4.0, distance(cameraPosition, vWorld));
          float rake = texture(tNoise, vec2(w.x * 0.035, w.z * 1.9)).b - 0.5;
          float k = n3(w * 0.34) - 0.5;
          c = mix(cSand[0], cSand[1], clamp(vForm.y * (0.62 + k * 0.9) + rake * 0.55 * fine + k * 0.5, 0.0, 1.0));
        }
        else if (is(34.0)) { c = cBoard * (0.95 + 0.1 * n3(p * 2.0)); soft = 0.3; }
        else if (is(39.0)) { c = cPaint[int(vForm.x + 0.5)] * (0.93 + 0.14 * n3(p * vec3(2.0, 5.0, 2.0))); ao = vForm.y; soft = 0.3; }
        else if (is(40.0)) {
          // rows of stone setts, each a little different, with dust between them
          vec2 q = vWorld.xz * vec2(4.6, 3.1);
          q.y += 0.5 * mod(floor(q.x), 2.0);
          vec2 cell = floor(q);
          vec2 e = abs(fract(q) - 0.5);
          float fine = smoothstep(22.0, 7.0, distance(cameraPosition, vWorld));
          c = mix(cPaint[9], cSand[0], 0.42 + 0.3 * (n3(vWorld * 0.4) - 0.5)) * (1.0 + 0.2 * (hash(cell) - 0.5) * fine);
          c = mix(c, c * 0.72, smoothstep(0.4, 0.49, max(e.x, e.y)) * 0.75 * fine);
        }
        else if (is(41.0)) {
          // water: the sky in it, broken up by slow bands
          vec3 w = vWorld * vec3(1.3, 1.0, 2.0) + vec3(0.0, 0.0, uTime * 0.55);
          float k = n3(w) * 0.65 + n3(w * 2.7 + 4.0) * 0.35;
          c = mix(vec3(0.24, 0.42, 0.5), vec3(0.56, 0.72, 0.76), smoothstep(0.3, 0.62, k));
          c = mix(c, vec3(0.94, 0.9, 0.76), smoothstep(0.7, 0.77, k) * 0.6);
          soft = 0.3; ao = 1.0;
        }
        else if (is(42.0)) {
          vec3 w = vWorld * 0.35;
          float k = n3(w * vec3(0.6, 1.0, 1.4)) * 0.7 + n3(w * 0.12) * 0.6 - 0.15;
          c = mix(cA[2], mix(cA[0], cA[1], smoothstep(0.25, 0.8, k)), 0.75);
          float worn = smoothstep(0.35, 0.65, vForm.y + (n3(vWorld * 1.7) - 0.5) * 0.55);
          c = mix(c, mix(cSand[0], cSand[1], 0.35 + 0.5 * n3(vWorld * 0.7)), worn * 0.9);
          float beach = clamp(vForm.y - 1.0, 0.0, 1.0);
          float damp = smoothstep(0.2, 0.06, vWorld.y + (n3(vWorld * vec3(0.5, 0.0, 1.3)) - 0.5) * 0.12);
          c = mix(c, mix(mix(cSand[0], cSand[1], 0.05 + 0.4 * n3(vWorld * vec3(0.35, 0.35, 0.8))), cSand[1] * vec3(0.86, 0.85, 0.9), damp), beach);
          c *= mix(mix(0.8, 1.1, smoothstep(0.45, 0.85, dot(n, uSun))), 1.0, beach); // slopes that face away from the sun are duller
        }
        else if (is(35.0)) c = texture(tSign, vForm).rgb;
        else if (is(36.0)) {
          // a hoofprint: a crescent, open at the heel
          vec2 q = vForm;
          float d = length(q * vec2(1.0, 1.08));
          if (d > 0.94 || (d < 0.5 && q.x < 0.3) || (q.x < -0.45 && abs(q.y) < 0.4)) discard;
          c = mix(cSand[1] * 0.74, cSand[0], smoothstep(0.55, 0.15, d));
        }
        else if (is(37.0)) c = cGuide[int(vForm.x + 0.5)];
        else if (is(38.0)) c = mix(cSand[0], cSand[1], vForm.y);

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
        if (is(5.0) || is(33.0) || is(40.0)) lit *= step(0.5, vForm.x);
        if (is(42.0)) lit *= smoothstep(0.47, 0.53, vForm.x + (n3(vWorld * 1.6) - 0.5) * 0.5); // a ragged edge to the shade of trees // shade painted on the ground: a flat piece with no sky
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
    // One program for the lot; each horse carries its own colours.
    const clean = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    clean.needsUpdate = true;
    const skinOf = () => ({
      cBase: { value: col('#fff') }, cDeep: { value: col('#fff') }, cLight: { value: col('#fff') }, cPoints: { value: col('#fff') }, cMane: { value: col('#fff') }, cMuzzle: { value: col('#fff') }, cIris: { value: col('#fff') },
      uCoat: { value: new THREE.Vector4() }, uMark: { value: new THREE.Vector4() }, uSocks: { value: new THREE.Vector4() }, uPatch: { value: new THREE.Vector3() }, uLids: { value: new THREE.Vector2() }, uEyeBig: { value: 1.34 }, tMud: { value: clean }, uMud: { value: new THREE.Vector4() },
    });
    const none = skinOf();
    const material = (part, strands, own) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      vertexShader: vert, fragmentShader: frag, defines: strands ? { STRANDS: 1 } : {},
      uniforms: { ...shared, ...own, uPart: { value: PARTS[part] }, uLine: { value: LINE[part] !== undefined ? LINE[part] : PARTS[part] } },
    });
    const mats = {};
    /** Materials for scenery: meshes with a `part` name from PARTS. */
    const scenery = (meshes) => {
      for (const m of meshes) m.material = mats[m.part] || (mats[m.part] = material(m.part, false, none));
    };
    /** Paint a horse from HorseRig in a coat from HorseCoats.look(). Call it again to change the coat. */
    function dress(rig, coat, mud = null) {
      if (!rig.skin) {
        rig.skin = skinOf();
        rig.skin.uLids.value = rig.lids;
        rig.skin.uEyeBig.value = 1.34 + 0.26 * (1 - rig.grown);
        const own = {};
        for (const m of rig.meshes) {
          const strands = !!m.geometry.attributes.strand;
          const key = m.part + strands;
          m.material = own[key] || (own[key] = material(m.part, strands, rig.skin));
        }
      }
      const u = rig.skin;
      for (const [n, k] of [['cBase', 'base'], ['cDeep', 'deep'], ['cLight', 'light'], ['cPoints', 'points'], ['cMane', 'mane'], ['cMuzzle', 'muzzle'], ['cIris', 'iris']]) u[n].value.set(coat[k]);
      u.uCoat.value.set(coat.dapple, coat.k, coat.roan, coat.fleck);
      u.uMark.value.set(coat.star, coat.blaze, coat.snip, coat.dun);
      u.uSocks.value.fromArray(coat.legs);
      u.uPatch.value.set(coat.patch, coat.seed, coat.fluff);
      if (rig.mud && (!mud || rig.mud.image.data !== mud.data)) {
        rig.mud.dispose();
        rig.mud = null;
      }
      if (mud) {
        if (!rig.mud) {
          rig.mud = new THREE.DataTexture(mud.data, mud.wide, mud.tall * 2);
          rig.mud.magFilter = rig.mud.minFilter = THREE.LinearFilter;
        }
        rig.mud.needsUpdate = true;
        u.uMud.value.set(mud.x0, mud.wide * mud.cell, mud.tall * mud.cell, 1);
      } else u.uMud.value.w = 0;
      u.tMud.value = rig.mud || clean;
    }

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

    // The first pass lays the paint: colour in rgb, how much of it in a.
    const lay = pass(`${READ}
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
        // the evening sun, a little weaker on coats and hair and less yellow on skin: flat paint shows it all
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
          } else if (id == 6.0) {
            // sand: one flat paint with slow bands of a warmer one, so the line and the prints on it stay clear
            float band = cloudAt(q * vec2(0.4, 1.9) + 20.0, 1.4);
            c = mix(sunny * vec3(0.93, 0.95, 0.99), blaze, 0.16 * smoothstep(0.46, 0.74, band));
            c = mix(c, air, clamp(far * 0.7, 0.0, 0.4));
            c = mix(c * vec3(0.53, 0.58, 0.72), c, smoothstep(0.3, 0.6, l.g + edge));
          } else if (id == 3.0) c = mix(mix(shady, tone(al * (sunC * 0.8 + amb)), smoothstep(0.38, 0.46, l.r + edge * 2.0)), air, clamp(far, 0.0, 0.6));
          else if (id < 2.5) c = mix(c, air, clamp(far * 0.8 + 0.12 * big, 0.0, 0.66));
        }
        o = vec4(c, id < 0.5 ? 0.0 : id < 3.5 ? 0.3 : id < 7.5 ? 0.55 : 1.0);
      }`, G);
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
          bool soft = (id == 27.0 && k == 27.0) || (id == 12.0 && k == 12.0) || (id == 13.0 && k == 13.0) || id == 3.0 || id == 5.0 || id == 6.0;
          if (abs(k - id) > 0.5) outer += (max(k, id) > 7.5 || dz > 4.0) ? 1.0 : 0.3;
          else if (id > 7.5) {
            if (dz > 0.09) outer += soft ? 0.12 : 0.85;
            else if (!soft) inner += smoothstep(0.35, 0.9, distance(g.xyz, f.xyz)) * 0.8;
            else inner += smoothstep(0.02, 0.06, dz) * 0.3;
          } else if (id == 3.0 && dz > 1.0) outer += 0.5;
        }
        return vec2(outer, inner) / 8.0;
      }`;
    const finish = pass(`${READ} ${LINES}
      uniform sampler2D tIn, tSoft;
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
        // the grade: cooler darks, a little more colour, corners held back
        float L = lum(c);
        vec3 g = mix(c, c * vec3(0.9, 0.97, 1.14) + vec3(0.0, 0.004, 0.016), smoothstep(0.42, 0.05, L) * 0.6);
        g = mix(vec3(lum(g)), g, 1.1);
        vec2 m = vUv - 0.5;
        o = vec4(g * (1.0 - dot(m, m) * 0.34), 1.0);
      }`, { ...G, tIn: T(), tSoft: T() });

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

    {
      const c = COLOURS;
      shared.cA.value = [c.grass[0], c.grass[1], c.ground, c.hill1, c.hill2, c.flower[0], c.flower[1], c.flower[2], c.top, c.trim, c.breeches, c.boots, c.leather, c.skin, c.hair[0], c.hair[1], c.hair[2], c.pad, c.leaf[0], c.leaf[1], c.trunk, c.pole[0], c.pole[1], c.post].map(col);
      shared.cSand.value = c.sand.map(col);
      shared.cBoard.value = col(c.board);
      shared.cGuide.value = c.guide.map(col);
      shared.cPaint.value = c.paint.map(col);
      for (const m of [lay, finish]) {
        m.uniforms.cPaper.value = col(c.paper);
        m.uniforms.cSky.value = c.sky.map(col);
      }
      // markings are painted by where a point is on the horse as it was built, whatever its age
      const A = window.HORSE_MESH.anchors;
      shared.uEye.value.fromArray(A.eye);
      shared.uNostril.value.fromArray(A.nostril);
      shared.uMuzzle.value.fromArray(A.muzzle);
      shared.uMouth.value.set(...A.mouth[0], ...A.mouth[1]);
      shared.uPoll.value.set(A.face.x, A.face.y, A.face.c, A.face.s);
      shared.uHead.value.fromArray(A.eyes);
    }

    const v = new THREE.Vector3();
    const dirs = [new THREE.Vector2(0.8, 0), new THREE.Vector2(0, 0.8)];
    /**
     * Paint one picture. focus: the middle of what casts shadows, and reach how far round it they fall.
     * hide: things that must cast none (ground, hills, trees). slide: how far the country has been moved
     * back under a horse that stays put, so the grain of the ground moves with it. sunX: turn the sun a little.
     */
    function render(scene, camera, { time = 0, slide = [0, 0], focus = [0.2, 1.2, 0], reach = 3.6, hide = [], out = null, sunX = COLOURS.sun[0] } = {}) {
      shared.uSun.value.set(sunX, COLOURS.sun[1], COLOURS.sun[2]).normalize();
      shared.uTime.value = time;
      shared.uSlide.value.fromArray(slide);
      renderer.autoClear = true;
      const s = shared.uSun.value;
      shadowCam.position.set(focus[0] + s.x * 10, focus[1] + s.y * 10, focus[2] + s.z * 10);
      shadowCam.lookAt(v.fromArray(focus));
      Object.assign(shadowCam, { left: -reach, right: reach, top: reach, bottom: -reach });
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
      const A = target('a');
      run(lay, A, g);
      run(blur, target('b'), { tIn: A.texture, uDir: dirs[0] });
      run(blur, target('c'), { tIn: rts.b.texture, uDir: dirs[1] });
      run(finish, out, { ...g, tIn: A.texture, tSoft: rts.c.texture });
      renderer.setRenderTarget(null);
    }
    /** The picture that 'sign' meshes show: a canvas. Their form is a place in it, 0 to 1 each way. */
    const signs = (canvas) => (shared.tSign.value = picture(canvas));
    /** The colours of the cloth under the saddle and of its edge, which the headcollar shares. */
    const tack = (pad, trim) => {
      shared.cA.value[17].set(pad);
      shared.cA.value[9].set(trim);
    };
    return { size, dress, scenery, signs, tack, render };
  };
  window.HorsePaint.PARTS = PARTS;
  window.HorsePaint.COLOURS = COLOURS;
})();
