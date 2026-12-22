// Inked, cel-shaded renderer shared by Apex Circuit and Fast Lane (needs three.js, already loaded).
// Load it with `await WorkGames.kit.script('games/_shared/ink.js')`.
//
//   const ink = WorkGames.ink.create(THREE, renderer);
//   ink.setLook('badlands');                    // one of WorkGames.ink.LOOKS
//   const mat = ink.mat({ vertexColors: true }); // use for everything that should be cel-shaded
//   scene.add(ink.sky);                         // painted sky dome; keep it centred on the camera
//   ink.render(scene, camera, { speed: 0..1 }); // draws the scene, then outlines, blur, speed lines
//   if (ink.pacing()) resize();                 // multiply the pixel ratio by ink.scale
//
// How it works. The scene is drawn once. Each material writes flat, two-tone colour and puts a small
// part number in the alpha channel. A full-screen pass then draws an ink line wherever the part
// number or the depth jumps, or the surface folds. On High a second pass adds the motion blur, speed
// lines, glow and smoothing. Changing the look only changes uniforms, so nothing is recompiled.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});

  // ================================================================ looks
  // lit / shade: colour of the light on sunlit and shaded faces. half: how lit a glancing face is.
  // line: outline width in pixels at 900 px height. fade: distance (m) at which lines thin out.
  const LOOKS = {
    storybook: {
      name: 'Storybook', ink: '#3b2415', inkFar: '#8a8a5c', line: 1.7, wobble: 1.1, fade: 260, farLine: 0.25, hatch: 0.4, grime: 0.55, spec: 0.8,
      lit: '#fff3c9', shade: '#87a08f', half: 0.72, sun: [-0.55, 0.62, 0.45], rim: '#fff0b8', rimK: 0.35,
      fog: '#eef0cf', fogHigh: '#cfe6d8', fogSteps: 7, back: 0.62, streak: '#fffbe6', glint: '#dff0d8', glass: '#2f4a4a',
      cabin: ['#f6ead0', '#dcc79c', '#2f5846', '#4c8560', '#8dbb80', '#203c33', '#e0924a', '#b56a34', '#f0e2b8', '#ffd35c', '#cfe6d8'],
      ui: { ink: '#3b2415', paper: '#fbf2d8', text: '#3b2415', soft: '#8d7a5c', a: '#e8662a', b: '#4f9150', hi: '#ffd35c', hud: '#fffbe6' },
      sky(g, W, H, R, P) {
        P.grad(['#5fb3c4', '#8fcfca', '#c8e6cf', '#f6efc6', '#fbe6ae']);
        P.sun('#fff8dc', 58, 'rgba(255,246,205,.45)');
        P.strokes(['rgba(255,252,232,.75)', 'rgba(255,240,196,.7)'], 30, 0.28, 0.74);
        P.clouds(11, [70, 170], [1.0, 1.6], ['#a9c9b4', '#e6ecc9', '#fffbe4', '#ffffff'], { ink: '#7d8a63', lw: 2.5 });
      },
    },
    summer: {
      name: 'Summer Cel', ink: '#27225a', inkFar: '#5c7fc4', line: 1.45, wobble: 0, fade: 280, farLine: 0.3, hatch: 0, grime: 0, spec: 1, rim: '#bfe4ff', rimK: 0.6,
      lit: '#fffdf4', shade: '#7f92da', half: 1, sun: [-0.55, 0.66, 0.42],
      fog: '#c9ebfb', fogHigh: '#a4d6fa', fogSteps: 9, back: 0.72, streak: '#ffffff', glint: '#a7dcff', glass: '#263a78',
      cabin: ['#f2f6ff', '#c5d3f4', '#2a3b8f', '#4b69cf', '#93aefc', '#1f2a68', '#ff4a5c', '#cf2a49', '#f3f6ff', '#7fe6ff', '#a4d6fa'],
      ui: { ink: '#27225a', paper: '#ffffff', text: '#27225a', soft: '#6f7bb0', a: '#ff2b3f', b: '#2459d8', hi: '#ffd23a', hud: '#ffffff' },
      sky(g, W, H, R, P) {
        P.grad(['#0f62d6', '#2486ee', '#52adf8', '#9ad7fd', '#d8f3ff']);
        P.sun('#ffffff', 46, 'rgba(255,255,255,.35)');
        P.strokes(['rgba(255,255,255,.55)', 'rgba(255,255,255,.35)'], 26, 0.1, 0.5);
        P.clouds(8, [70, 150], [1.1, 1.7], ['#86b0ea', '#bcdafa', '#e9f6ff', '#ffffff'], {});
        P.clouds(9, [26, 52], [0.6, 0.9], ['#86b0ea', '#bcdafa', '#e9f6ff', '#ffffff'], { up: [0.3, 0.66] });
      },
    },
    badlands: {
      name: 'Badlands Ink', ink: '#1a0f0d', inkFar: '#5b3226', line: 2.6, wobble: 2.6, boil: 7, fade: 420, farLine: 0.55, hatch: 1, grime: 1, spec: 0.8, rim: '#fff0c8', rimK: 0,
      lit: '#fff6dd', shade: '#7a6c8c', half: 0.68, sun: [-0.62, 0.62, 0.4],
      fog: '#f5cf92', fogHigh: '#b9d0b4', fogSteps: 7, back: 0.42, streak: '#fff3cf', glint: '#c9b89a', glass: '#2a2430',
      cabin: ['#e4c79a', '#b48d64', '#3b2a28', '#74503f', '#a87652', '#291a19', '#cf4a2c', '#94301f', '#d6c3a4', '#f2b32a', '#cbb79a'],
      ui: { ink: '#1a0f0d', paper: '#f6e8c8', text: '#241512', soft: '#8a6a52', a: '#d42a24', b: '#1f6f78', hi: '#f2b32a', hud: '#fff0c8' },
      sky(g, W, H, R, P) {
        P.grad(['#2f8f9e', '#58b0ad', '#a8cfae', '#f2d79a', '#f7cb84']);
        P.sun('#fff3cf', 66);
        P.strokes(['#d9e2bd', '#c4d8bb', '#f6e2ae'], 44, 0.16, 0.76);
        P.clouds(10, [80, 150], [0.9, 1.2], ['#c99a86', '#f0c79a', '#fbe6bd', '#fff6dc'], { ink: '#3a2220', lw: 5 });
      },
    },
    frost: {
      name: 'Woodblock Frost', ink: '#1b2a57', inkFar: '#7f96c4', line: 2.0, wobble: 1.8, fade: 220, farLine: 0.4, hatch: 0.85, grime: 0.35, spec: 0.9, rim: '#ffffff', rimK: 0.4,
      lit: '#ffffff', shade: '#8ea9dc', half: 0.8, sun: [0.55, 0.6, 0.45],
      fog: '#e6ecf5', fogHigh: '#ccd9ee', fogSteps: 6, back: 0.5, streak: '#ffffff', glint: '#dfeaff', glass: '#1f2f5e',
      cabin: ['#eef1f8', '#bfcce6', '#24386f', '#4666a8', '#8aa5d8', '#192650', '#dc5f44', '#a63d31', '#e8eef9', '#f0a63c', '#ccd9ee'],
      ui: { ink: '#1b2a57', paper: '#f4f1ea', text: '#1b2a57', soft: '#6b7ba6', a: '#d9483b', b: '#3560a8', hi: '#f0a63c', hud: '#ffffff' },
      sky(g, W, H, R, P) {
        // Flat bands like a woodblock print: deep at the top, paling to pink at the horizon.
        P.grad(['#33569c', '#5b80bd', '#93b1db', '#c9d8ec', '#f1e4e4', '#ece9ee'], 26);
        P.sun('#e4573f', 78);
        P.bars(['#f7f4ef', '#dfe6f1', '#b6c9e6'], 24, 0.42, 0.84, '#1b2a57');
      },
    },
    neon: {
      name: 'Ink & Neon', ink: '#06030f', inkFar: '#2a1050', line: 2.3, wobble: 1.6, boil: 8, fade: 340, farLine: 0.3, hatch: 0.8, grime: 0.3, spec: 1.1, rim: '#25e6ff', rimK: 0.9, bloom: 0.85, night: true,
      lit: '#d6a5f0', shade: '#4a46a6', half: 0.75, sun: [0.45, 0.5, 0.8],
      fog: '#5a1f7e', fogHigh: '#2c1364', fogSteps: 7, back: 0.45, streak: '#8ef4ff', glint: '#ff6ac0', glass: '#120c30',
      cabin: ['#3b2a7c', '#291b5c', '#1a0f42', '#36256f', '#6a4bc4', '#0f0829', '#d02f90', '#8d1c6c', '#9288e0', '#25e6ff', '#5a2f8e'],
      ui: { ink: '#06030f', paper: '#160c34', text: '#f6f2ff', soft: '#a99bdc', a: '#ff2f9e', b: '#21b8e0', hi: '#25e6ff', hud: '#ffffff' },
      sky(g, W, H, R, P) {
        P.grad(['#080424', '#180b4c', '#37157c', '#7a2a9a', '#e0569c']);
        P.stars(520, ['#cfd2ff', '#ffffff', '#ffc9ec']);
        P.moon('#ffe4c0', '#f7c9b4', 92, 0.44, 0.44);
        P.clouds(10, [90, 170], [0.6, 0.9], ['#2a1262', '#5a2190', '#a83ca0', '#ff7ab0'], { ink: '#0a0424', lw: 4, dir: -1 });
      },
    },
    manga: {
      name: 'Manga Splash', ink: '#0c0b0e', inkFar: '#0c0b0e', line: 2.7, wobble: 2.2, boil: 8, fade: 520, farLine: 0.5, hatch: 0.9, grime: 0, spec: 1, rim: '#ffffff', rimK: 0, mono: 1,
      lit: '#ffffff', shade: '#8c8c8c', half: 0.8, sun: [-0.62, 0.58, 0.42],
      fog: '#ffffff', fogHigh: '#ffffff', fogSteps: 6, back: 0.5, streak: '#0c0b0e', glint: '#ffffff', glass: '#0c0b0e',
      cabin: ['#ffffff', '#dcdcdc', '#26252a', '#9a9a9a', '#ffffff', '#3a393e', '#e5202b', '#a01019', '#f4f4f4', '#ffd21a', '#ffffff'],
      ui: { ink: '#0c0b0e', paper: '#f8f4ea', text: '#0c0b0e', soft: '#6c6963', a: '#e5202b', b: '#0c0b0e', hi: '#ffd21a', hud: '#ffffff' },
      sky(g, W, H, R, P) {
        P.grad(['#a8a8a8', '#cfcfcf', '#f4f4f4', '#ffffff', '#ffffff']);
        P.clouds(10, [110, 210], [1.2, 1.6], ['#b4b4b4', '#ffffff', '#ffffff'], { ink: '#0c0b0e', lw: 6 });
      },
    },
  };

  // Colours of each kind of scenery. Both games paint with these, so a desert is the same desert in
  // both. `look` is the drawing style each one gets unless a custom road asks for another.
  const SCENES = {
    forest: {
      look: 'storybook', road: '#8d8a83', line: '#fff8e2', edge: '#ffd35c', land: ['#94c24e', '#7aae45', '#b5d662'], bank: '#6b9a3e', leaf: ['#2f7a4a', '#3f9150', '#25654a', '#5aa552'], leafy: ['#8fbf45', '#d9b43c', '#a9c94a'], trunk: '#7a4a2e', rock: '#a59a80',
      range: ['#4f8f6a', '#6fae74', '#8fc27e'], rail: '#efe6cc', post: '#8a7a62', concrete: '#e8dfc6', gantry: '#7a6a52', sign: '#2f7a4a', kerb: ['#e8482f', '#fff8e2'], wall: ['#fff8e2', '#4f9150'], crowd: ['#e8482f', '#ffd35c', '#4f9150', '#fff8e2', '#3f7f9a', '#e08a4a'], stand: ['#d9cda8', '#b8a982'],
    },
    coast: {
      look: 'summer', road: '#8f95b4', line: '#ffffff', edge: '#ffd23a', land: ['#79cf5a', '#63bd55', '#97e06a'], bank: '#f4efe2', leaf: ['#3fa556', '#2f8f55', '#5cbf5a', '#48ad62'], leafy: ['#5cbf5a', '#ffd23a', '#48ad62'], trunk: '#7a5a58', rock: '#c9c4dc',
      range: ['#5f9fd6', '#86bfe8', '#ffffff'], sea: ['#2f9be6', '#58bdf2'], rail: '#eef4ff', post: '#7d86b4', concrete: '#e4e8fa', gantry: '#dfe6fa', sign: '#2459d8', kerb: ['#ff3b4e', '#ffffff'], wall: ['#ffffff', '#3f7df0'], crowd: ['#ff3b4e', '#ffd23a', '#3f7df0', '#ffffff', '#ff8fc0', '#41c78a'], stand: ['#dfe6fa', '#b9c6ee'],
    },
    desert: {
      look: 'badlands', road: '#9a8a80', line: '#f3e3bd', edge: '#f2b32a', land: ['#dd9550', '#cb7a3c', '#eab06a'], bank: '#c8783c', leaf: ['#6f8f3a', '#88a044', '#5d7d3a'], leafy: ['#d0a848', '#9c9440', '#b8863a'], trunk: '#6b4028', rock: '#c87844',
      range: ['#b4552f', '#dd8248', '#8c3a29'], rail: '#b9aea2', post: '#5b5550', concrete: '#e9dcc0', gantry: '#5b5550', sign: '#1f6f78', kerb: ['#d8322a', '#f4e7cb'], wall: ['#e9dcc0', '#2f8f96'], crowd: ['#e2a22b', '#c33b2b', '#2f8f96', '#f4e7cb', '#5a4a78', '#d98b4a'], stand: ['#8c7a6a', '#6f5f54'],
    },
    alpine: {
      look: 'frost', road: '#7d86a4', line: '#ffffff', edge: '#f0a63c', land: ['#f7f9fd', '#dde7f6', '#ffffff'], bank: '#9aa6c4', leaf: ['#2e5a78', '#3a6c86', '#27496e', '#467c8e'], leafy: ['#d9483b', '#f0a63c', '#e07a4a'], trunk: '#4a3a4e', rock: '#8794b8',
      range: ['#6f8fc4', '#9db6dc', '#ffffff'], rail: '#dfe6f4', post: '#4a5a8a', concrete: '#d3dcee', gantry: '#4a5a8a', sign: '#3560a8', kerb: ['#d9483b', '#ffffff'], wall: ['#ffffff', '#3560a8'], crowd: ['#d9483b', '#f0a63c', '#3560a8', '#f4f1ea', '#6b7ba6', '#7fa6b8'], stand: ['#c3cfe8', '#9fb0d4'],
    },
    city: {
      look: 'neon', road: '#5a5a92', line: '#fbf6ff', edge: '#ffd02e', land: ['#2c2660', '#241f52', '#372e74'], bank: '#4a4680', leaf: ['#3a7a86', '#2c4f86'], leafy: ['#8a4bff', '#ff2f9e'], trunk: '#2a1c40', rock: '#4a4488',
      range: ['#2a1a5c', '#3a2478', '#ff4fa8'], tower: ['#3a3488', '#4a3896', '#2e2870', '#5c3a98', '#2c3c86'], win: ['#ffd45a', '#29e6ff', '#ff5cc0'], neon: ['#ff2f9e', '#21e0ff', '#ffd02e', '#8a4bff', '#35ff9e'],
      rail: '#a29fe0', post: '#5a5698', concrete: '#8c88d0', gantry: '#5a5698', sign: '#1a1048', kerb: ['#ff2f7e', '#e9f6ff'], wall: ['#e9e6ff', '#21b8e0'], crowd: ['#ff5cc0', '#29e6ff', '#ffd45a', '#a78bff', '#ffffff'], stand: ['#4a4488', '#393472'],
    },
  };

  // ================================================================ shaders
  const VERT = `
    varying vec3 vP; varying vec3 vN; varying vec3 vL; varying vec3 vW; varying vec2 vT;
    #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
      varying vec3 vC;
    #endif
    void main() {
      vec3 p = position;
      vec3 n = normal;
      vec3 lp = position;
      #ifdef USE_INSTANCING
        mat3 im = mat3(instanceMatrix);
        vec3 s2 = vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
        lp = position * sqrt(s2);
        p = (instanceMatrix * vec4(position, 1.0)).xyz;
        n = im * (normal / s2);
      #endif
      vec4 w = modelMatrix * vec4(p, 1.0);
      vP = lp; vL = normal; vT = uv; vW = w.xyz;
      vN = mat3(modelMatrix) * n;
      #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
        vC = vec3(1.0);
        #ifdef USE_COLOR
          vC *= color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC *= instanceColor;
        #endif
      #endif
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;

  const HASH = `
    float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`;

  const FRAG = `
    varying vec3 vP; varying vec3 vN; varying vec3 vL; varying vec3 vW; varying vec2 vT;
    #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
      varying vec3 vC;
    #endif
    uniform vec3 uColor, uSun, uLit, uShade, uFogA, uFogB, uInk, uRim, uHeadPos, uHeadDir;
    uniform vec2 uFog;
    uniform float uHalf, uHatch, uGrime, uSpec, uRimK, uFogSteps, uBack, uMono, uDark, uHead, uTime, uFine;
    uniform float uGlow, uShine, uHatchK, uGrimeK, uIdBase, uIdSpan, uSpot, uUv, uFogMode;
    uniform vec3 uA, uB, uC;
    uniform sampler2D uPat;
    #ifdef HAS_MAP
      uniform sampler2D map;
    #endif
    ${HASH}
    void main() {
      vec3 base = uColor;
      float id = uIdBase;
      #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
        base *= vC;
        id += mod(dot(floor(vC * 24.0 + 0.5), vec3(5.0, 11.0, 23.0)), uIdSpan);
      #endif
      #ifdef HAS_MAP
        base *= texture2D(map, vT).rgb;
      #endif
      vec3 N = normalize(vN);
      if (!gl_FrontFacing) N = -N;
      vec3 al = abs(vL);
      vec2 flat2 = al.y > 0.7 ? vP.xz : al.x > al.z ? vP.zy : vP.xy;
      float glow = uGlow;
      float dist = length(vW - cameraPosition);
      float spot = uSpot;
      //PAINT
      if (uMono > 0.5) {
        float g = dot(base, vec3(0.3, 0.59, 0.11));
        base = mix(vec3(pow(g, 0.6)), base, spot);
      }
      // Two flat tones with a hard edge, plus an in-between tone for glancing faces.
      float nl = dot(N, uSun);
      float aa = fwidth(nl) + 0.003;
      float lit = smoothstep(0.24 - aa, 0.24 + aa, nl) * uHalf + smoothstep(0.5 - aa, 0.5 + aa, nl) * (1.0 - uHalf);
      lit *= 1.0 - uDark;
      vec3 c = base * mix(uShade, uLit, lit) * (1.0 - 0.45 * uDark);
      if (uHead > 0.0) {
        vec3 hd = vW - uHeadPos;
        float hl = length(hd);
        float a = dot(hd / max(hl, 0.01), uHeadDir);
        float b = step(0.90, a) * 0.5 + step(0.962, a) * 0.5;
        c += base * vec3(1.0, 0.92, 0.72) * b * uHead * (1.0 - smoothstep(18.0, 95.0, hl));
      }
      if (uShine * uFine > 0.0) {
        vec3 V = normalize(cameraPosition - vW);
        c += uSpec * uShine * step(0.955, dot(N, normalize(uSun + V))) * lit * 0.85;
        c += uRim * uRimK * uShine * step(0.66, 1.0 - max(dot(N, V), 0.0)) * step(-0.25, N.y);
      }
      c = mix(c, base * 1.08, clamp(glow, 0.0, 1.0));
      if (uGrime * uGrimeK * uFine > 0.0) {
        vec4 t = texture2D(uPat, flat2 * 0.17);
        float k = uGrime * uGrimeK * (1.0 - glow) * (1.0 - smoothstep(30.0, 110.0, dist));
        c = mix(c, c * 0.80, k * smoothstep(0.57, 0.60, t.r));
        c = mix(c, c * 1.18 + 0.03, k * smoothstep(0.55, 0.75, t.a) * step(t.r, 0.5));
      }
      if (uHatch * uHatchK > 0.0 && lit < 0.8 && dist < 90.0) {
        vec4 t = texture2D(uPat, flat2 * 0.42);
        float sh = 1.0 - lit;
        float hk = max(smoothstep(0.35, 0.65, t.g) * smoothstep(0.25, 0.6, sh), smoothstep(0.35, 0.65, t.b) * smoothstep(0.75, 1.0, sh) * 0.8);
        c = mix(c, uInk, hk * uHatch * uHatchK * 0.54 * (1.0 - glow) * (1.0 - smoothstep(25.0, 90.0, dist)));
      }
      float f = uFogMode > 1.5 ? 0.0 : uFogMode > 0.5 ? uBack : clamp((dist - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
      if (uFogMode < 0.5) f = min(1.0, floor(f * uFogSteps + 0.65) / uFogSteps);
      vec3 fc = mix(uFogA, uFogB, clamp((vW.y - cameraPosition.y) / (uFogMode > 0.5 ? 420.0 : 80.0), 0.0, 1.0));
      if (uMono > 0.5) fc = vec3(1.0);
      c = mix(c, fc, f * (1.0 - glow * 0.45 * step(f, 0.99)));
      gl_FragColor = vec4(c, (id + 0.25) / 255.0);
    }`;

  // Extra colour detail per kind of surface. Runs before lighting and may change base, glow, spot, id.
  const PAINT = {
    // uv in metres / uUv. Three flat tones in big brush patches, with small flecks to show speed.
    terrain: `
      vec2 m = vT * uUv;
      vec4 t = texture2D(uPat, m * 0.021);
      base = mix(base, base * 0.86, smoothstep(0.50, 0.515, t.r));
      base = mix(base, base * 1.13, smoothstep(0.60, 0.615, 1.0 - t.r));
      if (dist < 160.0) {
        vec4 t2 = texture2D(uPat, m * 0.13);
        base = mix(base, base * 0.80, smoothstep(0.60, 0.63, t2.r) * (1.0 - smoothstep(60.0, 160.0, dist)));
        base = mix(base, base * 1.16, smoothstep(0.5, 0.7, t2.a) * (1.0 - smoothstep(30.0, 80.0, dist)) * 0.7);
      }`,
    // A flat floor that follows the camera: the same patches, pinned to the world.
    floor: `
      vec4 t = texture2D(uPat, vW.xz * 0.0042);
      base = mix(base, base * 0.88, smoothstep(0.50, 0.515, t.r));
      base = mix(base, base * 1.10, smoothstep(0.60, 0.615, 1.0 - t.r));`,
    // The map holds the lane markings; b white makes them glow (night). long dry-brush streaks run along the road.
    road: `
      glow = max(glow, uB.r * smoothstep(0.72, 0.84, dot(base, vec3(0.3, 0.59, 0.11))));
      vec2 m = vT * uA.xy;
      vec4 s1 = texture2D(uPat, m * vec2(0.115, 0.0045));
      float near = 1.0 - smoothstep(60.0, 220.0, dist);
      base *= mix(1.0, 0.86, smoothstep(0.54, 0.56, s1.r));
      if (uFine > 0.5) {
        vec4 s2 = texture2D(uPat, m * vec2(0.33, 0.017) + 0.37);
        vec4 s3 = texture2D(uPat, m * 0.09);
        base *= mix(1.0, 1.10, smoothstep(0.60, 0.62, 1.0 - s2.r));
        base *= mix(1.0, 0.80, smoothstep(0.55, 0.70, s3.a) * near * 0.8);
        base *= mix(1.0, 0.88, smoothstep(0.62, 0.64, s3.r) * near);
      }`,
    sea: `
      vec2 q = vec2(vW.x * 0.006, vW.z * 0.024);
      vec4 t = texture2D(uPat, q + vec2(uTime * 0.004, 0.0));
      vec4 t2 = texture2D(uPat, q * 3.1 + vec2(0.0, uTime * 0.01));
      base = mix(uA, uB, smoothstep(0.50, 0.52, t.r));
      base = mix(base, vec3(1.0), smoothstep(0.66, 0.68, t2.r) * step(0.46, t.r));`,
    // Layered rock for mesas: bands by height.
    strata: `
      float y = vP.y * uUv + texture2D(uPat, flat2 * 0.0021).r * 0.9;
      base = mix(uA, uB, step(0.5, fract(y * 2.3)));
      base = mix(base, uC, step(0.80, fract(y)));`,
    // Far mountains: rock, a lighter band, then a cap.
    peak: `
      float y = vT.y + (texture2D(uPat, flat2 * 0.0035).r - 0.5) * 0.35;
      base = mix(uA, uB, step(0.50, y));
      base = mix(base, uC, step(0.74, y));`,
    // Lit windows on tower blocks. vT is in metres / uUv.
    windows: `
      if (al.y < 0.5) {
        vec2 g = vT * uUv / vec2(2.7, 3.5);
        vec2 cell = floor(g);
        vec2 f = fract(g);
        float seed = floor(base.b * 60.0);
        float on = step(0.56, h21(cell + seed));
        float w = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.78);
        float pick = h21(cell * 1.7 + seed);
        vec3 wc = pick < 0.34 ? uA : pick < 0.67 ? uB : uC;
        base = mix(base, base * 0.55, w * (1.0 - on));
        base = mix(base, wc, w * on);
        glow = max(glow, w * on);
      }`,
  };

  const FULL_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

  // Speed lines: wedges flung out from the vanishing point, redrawn about 14 times a second like the
  // hand-drawn ones. FINISH also turns the picture into printed dots for the manga look.
  const FINISH = `
    uniform float uSpeed, uClock, uAsp, uMono, uPx;
    uniform vec2 uCenter;
    uniform vec3 uStreak, uInk;
    ${HASH}
    float speedLines(vec2 v) {
      vec2 r = (v - uCenter) * vec2(uAsp, 1.0);
      float rr = length(r);
      float an = atan(r.y, r.x) / 6.28318 + 0.5;
      float s = 0.0;
      for (int k = 0; k < LAYERS; k++) {
        float N = 74.0 + float(k) * 59.0;
        float cell = floor(an * N);
        float tick = floor(uClock * 14.0 + h21(vec2(cell, 3.0 + float(k))) * 5.0);
        float h = h21(vec2(cell + tick * 0.37, tick * 0.13 + float(k) * 7.0));
        float on = step(1.0 - 0.46 * uSpeed, h);
        float head = mix(0.78, 0.30, uSpeed) + 0.42 * h21(vec2(cell, tick * 0.71 + 5.0));
        float f = abs(fract(an * N) - 0.5) * 2.0;
        float w = smoothstep(head, head + 0.5, rr) * mix(0.3, 1.0, h21(vec2(tick, cell)));
        s = max(s, on * step(f, w));
      }
      return s;
    }
    vec3 finish(vec3 c, vec2 v) {
      if (uMono < 0.5) return c;
      float l = dot(c, vec3(0.3, 0.59, 0.11));
      float mx = max(c.r, max(c.g, c.b));
      float mn = min(c.r, min(c.g, c.b));
      float sat = (mx - mn) / max(mx, 0.001);
      vec2 g = mat2(0.707, -0.707, 0.707, 0.707) * (gl_FragCoord.xy / uPx) / 4.6;
      float d = length(fract(g) - 0.5);
      vec3 paper = vec3(0.972, 0.955, 0.915);
      float r = sqrt(clamp((0.90 - l) / 0.90, 0.0, 1.0)) * 0.70;
      vec3 bw = mix(uInk, paper, smoothstep(r - 0.09, r + 0.09, d));
      if (l > 0.88) bw = paper;
      if (l < 0.20) bw = uInk;
      if (sat > 0.42) {
        vec3 k = c / max(mx, 0.001) * 0.95;
        float r2 = mx < 0.66 ? 0.42 : 0.0;
        bw = mix(k * 0.42, k, smoothstep(r2 - 0.09, r2 + 0.09, d));
        if (mx < 0.2) bw = uInk;
      }
      return bw;
    }`;

  const INK_FRAG = `
    varying vec2 vUv;
    uniform sampler2D tC, tD, uPat;
    uniform vec2 px;
    uniform float uNear, uFar, uLine, uWob, uBoil, uFade, uFarLine, uKpx;
    uniform vec3 uInkFar;
    ${FINISH}
    float invz(vec2 v) { return (uFar - texture2D(tD, v).x * (uFar - uNear)) / (uNear * uFar); }
    void main() {
      vec2 v = vUv;
      if (uWob > 0.0) {
        vec2 q = vec2(v.x * uAsp, v.y) * 1.1 + vec2(0.37, 0.61) * uBoil;
        v += (vec2(texture2D(uPat, q).r, texture2D(uPat, q.yx + 0.5).r) - 0.5) * uWob * 3.0 * px;
      }
      vec3 rgb = texture2D(tC, v).rgb;
      // Compare whole pixels only: between pixels, rounding on a sloping face looks like an edge.
      v = (floor(v / px) + 0.5) * px;
      vec4 c = texture2D(tC, v);
      float q0 = invz(v);
      float z0 = 1.0 / q0;
      float w = max(1.0, floor(uLine * mix(1.25, 0.5, smoothstep(5.0, 90.0, z0)) + 0.5));
      // Far off, only outlines are drawn: every seam as well would turn a distant lorry black.
      float seam = 1.0 - smoothstep(30.0, 100.0, z0);
      float soft = step(c.a, 0.06);           // sky, road and ground: outline only against other things
      float th = mix(uKpx * w * 1.05, 0.10, soft);
      float nq = q0;
      float hero = step(0.75, c.a);
      float e = 0.0;
      for (int i = 0; i < TAPS; i++) {
        vec2 o = (i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(0.0, 1.0) : vec2(1.0, i == 2 ? 1.0 : -1.0) * (w > 1.5 ? 0.7 : 1.0)) * w;
        o = floor(o + 0.5) * px;
        vec4 a = texture2D(tC, v + o);
        vec4 b = texture2D(tC, v - o);
        float qa = invz(v + o);
        float qb = invz(v - o);
        nq = max(nq, max(qa, qb));
        hero = max(hero, step(0.75, max(a.a, b.a)));
        float fold = step(th, abs(qa + qb - 2.0 * q0) * z0);
        float part = step(0.006, max(abs(a.a - c.a), abs(b.a - c.a))) * max(seam, step(min(q0, min(qa, qb)), max(q0, max(qa, qb)) * 0.94));
        e += max(fold * max(seam, 0.4), part);
      }
      float nd = 1.0 / nq;
      float line = smoothstep(0.0, 2.0, e) * max(1.0 - smoothstep(uFade * 0.3, uFade, nd), uFarLine * step(nd, 2700.0));
      vec3 col = mix(rgb, mix(uInk, uInkFar, smoothstep(12.0, uFade * 0.75, nd)), line);
      #ifdef LAST
        if (uSpeed > 0.01 && hero < 0.5) col = mix(col, uStreak, speedLines(vUv) * 0.8);
        gl_FragColor = vec4(finish(col, vUv), 1.0);
      #else
        gl_FragColor = vec4(col, hero);
      #endif
    }`;

  const PRESENT_FRAG = `
    varying vec2 vUv;
    uniform sampler2D tC, tB;
    uniform vec2 px;
    uniform float uBlur, uBloom;
    ${FINISH}
    float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
    // Smooths stair-steps along the ink lines (the usual FXAA idea, kept short).
    vec3 smoothLines(vec4 m) {
      vec3 a = texture2D(tC, vUv + vec2(-1.0, -1.0) * px).rgb, b = texture2D(tC, vUv + vec2(1.0, -1.0) * px).rgb;
      vec3 c = texture2D(tC, vUv + vec2(-1.0, 1.0) * px).rgb, d = texture2D(tC, vUv + vec2(1.0, 1.0) * px).rgb;
      float la = lum(a), lb = lum(b), lc = lum(c), ld = lum(d), lm = lum(m.rgb);
      float lo = min(lm, min(min(la, lb), min(lc, ld))), hi = max(lm, max(max(la, lb), max(lc, ld)));
      if (hi - lo < 0.06) return m.rgb;
      vec2 dir = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld));
      float red = max((la + lb + lc + ld) * 0.03, 0.008);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -6.0, 6.0) * px;
      vec3 A = 0.5 * (texture2D(tC, vUv - dir * 0.167).rgb + texture2D(tC, vUv + dir * 0.167).rgb);
      vec3 B = A * 0.5 + 0.25 * (texture2D(tC, vUv - dir * 0.5).rgb + texture2D(tC, vUv + dir * 0.5).rgb);
      float l = lum(B);
      return l < lo || l > hi ? A : B;
    }
    void main() {
      vec4 m = texture2D(tC, vUv);
      vec3 sharp = smoothLines(m);
      vec3 col = sharp;
      vec2 d = vUv - uCenter;
      float r = length(d * vec2(uAsp / 1.78, 0.8));
      float k = uBlur * smoothstep(0.07, 0.62, r);
      // Smear the world outwards from the vanishing point. The player's car (alpha 1) neither smears
      // nor leaves a trail, so it stays crisp against the rush.
      if (k > 0.004) {
        vec3 acc = sharp * (1.0 - m.a);
        float sum = 1.0 - m.a;
        for (int i = 1; i < 11; i++) {
          vec4 s = texture2D(tC, vUv - d * (k * float(i) / 10.0));
          acc += s.rgb * (1.0 - s.a);
          sum += 1.0 - s.a;
        }
        col = mix(sharp, acc / max(sum, 0.001), step(0.01, sum));
      }
      if (uBloom > 0.0) {
        vec3 g = texture2D(tB, vUv).rgb * uBloom;
        col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(g, 0.0, 1.0));
      }
      if (uSpeed > 0.01) col = mix(col, uStreak, speedLines(vUv) * 0.85);
      gl_FragColor = vec4(finish(mix(col, sharp, m.a), vUv), 1.0);
    }`;

  const BLOOM_FRAG = `
    varying vec2 vUv;
    uniform sampler2D tC;
    uniform vec2 dir;
    uniform float cut;
    void main() {
      vec3 acc = vec3(0.0);
      float sum = 0.0;
      for (int i = -5; i <= 5; i++) {
        float w = exp(-float(i * i) / 11.0);
        vec3 c = texture2D(tC, vUv + dir * float(i)).rgb;
        float mx = max(c.r, max(c.g, c.b));
        c *= mix(1.0, clamp((mx - 0.80) / 0.20, 0.0, 1.0), cut);
        acc += c * w;
        sum += w;
      }
      gl_FragColor = vec4(acc / sum, 1.0);
    }`;

  // ================================================================ helpers
  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The tiling pattern sheet: R blotches, G and B two directions of pen hatching, A dry-brush flecks. */
  function patternData(S) {
    const out = new Uint8Array(S * S * 4);
    const rnd = mulberry(7);
    // Tileable value noise.
    for (const [period, amp] of [[4, 0.5], [8, 0.25], [16, 0.14], [32, 0.11]]) {
      const lat = Array.from({ length: period * period }, () => rnd());
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const fx = (x / S) * period;
          const fy = (y / S) * period;
          const ix = Math.floor(fx);
          const iy = Math.floor(fy);
          let u = fx - ix;
          let v = fy - iy;
          u = u * u * (3 - 2 * u);
          v = v * v * (3 - 2 * v);
          const at = (a, b) => lat[(b % period) * period + (a % period)];
          const n = (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
          out[(y * S + x) * 4] += Math.round(n * amp * 255);
        }
      }
    }
    // Pen strokes, drawn with wrapped copies so the sheet tiles.
    const layer = (channel, draw) => {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      g.strokeStyle = g.fillStyle = '#fff';
      g.lineCap = 'round';
      draw((fn) => {
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
          g.save();
          g.translate(ox, oy);
          fn(g);
          g.restore();
        }
      });
      const d = g.getImageData(0, 0, S, S).data;
      for (let i = 0; i < S * S; i++) out[i * 4 + channel] = d[i * 4];
    };
    const hatch = (slope) => (stamp) => {
      const n = 12;
      for (let k = 0; k < n; k++) {
        let t = rnd() * 0.3;
        while (t < 1) {
          const len = 0.22 + rnd() * 0.4;
          const a = t;
          const b = Math.min(1.05, t + len);
          const off = ((k + (rnd() - 0.5) * 0.35) / n) * S;
          const bend = (rnd() - 0.5) * 14;
          const w = 5 + rnd() * 6;
          stamp((g) => {
            const x = (q) => q * S;
            const y = (q) => off + slope * q * S;
            g.lineWidth = w;
            g.beginPath();
            g.moveTo(x(a), y(a));
            g.quadraticCurveTo(x((a + b) / 2) + bend, y((a + b) / 2) + bend, x(b), y(b));
            g.stroke();
          });
          t = b + 0.06 + rnd() * 0.14;
        }
      }
    };
    layer(1, hatch(1));
    layer(2, hatch(-1));
    layer(3, (stamp) => {
      for (let k = 0; k < 90; k++) {
        const x = rnd() * S;
        const y = rnd() * S;
        const l = 10 + rnd() * 46;
        const w = 1.5 + rnd() * 3.5;
        stamp((g) => {
          g.beginPath();
          g.ellipse(x, y, w, l / 2, 0, 0, 7);
          g.fill();
        });
      }
    });
    return out;
  }

  /** Painting kit handed to each look's sky(). The canvas covers all round and from 80° up to 10° down. */
  function skyPainter(THREE, g, W, H, R, sunAz) {
    const HZ = H * (80 / 90); // horizon row
    const wrap = (x, half, fn) => {
      fn(x);
      if (x - half < 0) fn(x + W);
      if (x + half > W) fn(x - W);
    };
    const P = {
      grad(stops, n = 0) {
        if (n) {
          for (let i = 0; i < n; i++) {
            const f = (i / (n - 1)) * (stops.length - 1);
            const k = Math.min(stops.length - 2, Math.floor(f));
            g.fillStyle = `#${new THREE.Color(stops[k]).lerp(new THREE.Color(stops[k + 1]), f - k).getHexString()}`;
            g.fillRect(0, (HZ * 1.0 * i) / n, W, HZ / n + 2);
          }
        } else {
          const q = g.createLinearGradient(0, HZ * 0.18, 0, HZ);
          stops.forEach((c, i) => q.addColorStop(i / (stops.length - 1), c));
          g.fillStyle = q;
          g.fillRect(0, 0, W, HZ + 1);
        }
        g.fillStyle = stops[stops.length - 1];
        g.fillRect(0, HZ, W, H - HZ);
      },
      sun(color, r, halo) {
        const x = sunAz * W;
        const y = HZ * 0.66;
        const disc = (rad, col) => {
          g.fillStyle = col;
          wrap(x, rad, (q) => {
            g.beginPath();
            g.arc(q, y, rad, 0, 7);
            g.fill();
          });
        };
        if (halo) {
          disc(r * 2.1, halo);
          disc(r * 1.5, halo);
        }
        disc(r, color);
      },
      moon(color, crater, r, u, v) {
        const x = u * W;
        const y = HZ * v;
        g.fillStyle = color;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
        g.fillStyle = crater;
        for (const [a, b, q] of [[-0.28, -0.24, 0.2], [0.3, 0.18, 0.26], [-0.2, 0.42, 0.12]]) {
          g.beginPath();
          g.arc(x + a * r, y + b * r, q * r, 0, 7);
          g.fill();
        }
      },
      stars(n, colors) {
        for (let i = 0; i < n; i++) {
          g.fillStyle = colors[i % colors.length];
          const r = R(1.4, 4.2);
          g.fillRect(R(0, W), Math.pow(R(0, 1), 0.8) * HZ * 0.82, r, r);
        }
      },
      strokes(colors, n, v0, v1) {
        for (let i = 0; i < n; i++) {
          g.fillStyle = colors[i % colors.length];
          const w = R(180, 620);
          const h = R(3, 10);
          const y = R(v0, v1) * HZ;
          wrap(R(0, W), w, (x) => {
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + w * 0.5, y - h * 1.6, x + w, y);
            g.quadraticCurveTo(x + w * 0.5, y + h * 0.6, x, y);
            g.fill();
          });
        }
      },
      /** Rounded bars of cloud, the way woodblock prints draw mist. */
      bars(colors, n, v0, v1, line) {
        for (let i = 0; i < n; i++) {
          const w = R(160, 620);
          const h = R(14, 34);
          const y = R(v0, v1) * HZ;
          const c = colors[i % colors.length];
          const dx = R(-90, 90);
          wrap(R(0, W), w + 100, (x) => {
            g.beginPath();
            g.roundRect(x, y, w, h, h / 2);
            g.roundRect(x + w * 0.2 + dx, y + h * 0.9, w * 0.7, h * 0.8, h * 0.4);
            g.strokeStyle = line;
            g.lineWidth = 3;
            g.stroke();
            g.fillStyle = c;
            g.fill();
          });
        }
      },
      /** Piled-up cumulus with a hard-edged shaded side. */
      clouds(n, size, tall, c, o) {
        const dir = o.dir || 1;
        for (let k = 0; k < n; k++) {
          const s = R(size[0], size[1]);
          const t0 = R(tall[0], tall[1]);
          const cx = ((k + R(-0.3, 0.3)) / n) * W + W * 0.03;
          const base = o.up ? HZ * R(o.up[0], o.up[1]) : HZ - R(-12, 34);
          const cs = [];
          const m = 18;
          for (let i = 0; i < m; i++) {
            const t = (i / (m - 1)) * 2 - 1;
            const rows = 1 + Math.floor((1 - t * t) * t0 * 3.6 * R(0.8, 1.15));
            for (let j = 0; j < rows; j++) cs.push([t * s * 1.7 * (1 - 0.06 * j) + R(-0.2, 0.2) * s, -j * s * 0.33 - R(0, 0.22) * s, s * (0.36 + 0.2 * (1 - Math.abs(t))) * R(0.7, 1.25) * (1 - j * 0.05)]);
          }
          wrap(cx, s * 2.6, (x) => {
            g.save();
            g.beginPath();
            g.rect(x - s * 3, 0, s * 6, base + s * 0.1);
            g.clip();
            const pass = (dx, dy, q, col, grow = 0) => {
              g.fillStyle = col;
              g.beginPath();
              for (const [a, b, r] of cs) {
                const rr = Math.max(1, r * q + grow);
                g.moveTo(x + a + dx * r * dir + rr, base + b + dy * r);
                g.arc(x + a + dx * r * dir, base + b + dy * r, rr, 0, 7);
              }
              g.fill();
            };
            if (o.ink) pass(0, 0, 1, o.ink, o.lw);
            pass(0, 0, 1, c[0]);
            pass(-0.1, -0.12, 0.9, c[1]);
            pass(-0.22, -0.26, 0.74, c[2]);
            if (c[3]) pass(-0.34, -0.4, 0.46, c[3]);
            g.restore();
          });
        }
      },
    };
    return P;
  }

  // ================================================================ renderer
  function create(THREE, renderer) {
    const trash = [];
    const keep = (x) => (trash.push(x), x);
    const col = (c) => new THREE.Color(c);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const PS = 512;
    const pat = keep(new THREE.DataTexture(patternData(PS), PS, PS, THREE.RGBAFormat));
    pat.wrapS = pat.wrapT = THREE.RepeatWrapping;
    pat.minFilter = THREE.LinearMipmapLinearFilter;
    pat.magFilter = THREE.LinearFilter;
    pat.generateMipmaps = true;
    pat.anisotropy = Math.min(4, maxAniso);
    pat.needsUpdate = true;

    // Shared by every material: changing the look only touches these.
    const U = {
      uPat: { value: pat }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uLit: { value: col('#fff') }, uShade: { value: col('#888') }, uHalf: { value: 0.7 },
      uFogA: { value: col('#fff') }, uFogB: { value: col('#fff') }, uFog: { value: new THREE.Vector2(100, 600) }, uFogSteps: { value: 7 }, uBack: { value: 0.6 },
      uInk: { value: col('#000') }, uHatch: { value: 0 }, uGrime: { value: 0 }, uSpec: { value: 1 }, uRim: { value: col('#fff') }, uRimK: { value: 0 }, uMono: { value: 0 },
      uDark: { value: 0 }, uFine: { value: 1 }, uHead: { value: 0 }, uHeadPos: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, -1) }, uTime: { value: 0 },
    };
    let look = LOOKS.summer;
    let lookId = '';
    let low = false;

    /**
     * A cel-shaded material.
     *   kind     'solid' (default), 'ground' (outlined only against other things), 'hero' (the player:
     *            stays sharp in the motion blur) or 'glow' (lamps, signs: ignores the light)
     *   paint    one of PAINT, with its colours in a / b / c and its scale in uv
     *   fog      'world' (default), 'back' (distant scenery) or 'none'
     */
    function mat(o = {}) {
      const kind = o.kind || 'solid';
      const ids = { solid: [32, 110], ground: [o.id || 4, 1], hero: [196, 56], glow: [160, 28] }[kind];
      const defines = {};
      if (o.map) defines.HAS_MAP = 1;
      const m = new THREE.ShaderMaterial({
        defines,
        vertexColors: !!o.vertexColors,
        side: o.side == null ? THREE.FrontSide : o.side,
        uniforms: {
          ...U,
          uColor: { value: col(o.color == null ? '#fff' : o.color) },
          uGlow: { value: kind === 'glow' ? 1 : o.glow || 0 },
          uShine: { value: o.shine || 0 },
          uHatchK: { value: o.hatch == null ? 1 : o.hatch },
          uGrimeK: { value: o.grime == null ? 1 : o.grime },
          uIdBase: { value: ids[0] },
          uIdSpan: { value: ids[1] },
          uSpot: { value: o.spot || 0 },
          uUv: { value: o.uv || 1 },
          uFogMode: { value: o.fog === 'back' ? 1 : o.fog === 'none' ? 2 : 0 },
          uA: { value: o.a instanceof THREE.Vector3 ? o.a : col(o.a || '#fff') },
          uB: { value: col(o.b || '#fff') },
          uC: { value: col(o.c || '#fff') },
          ...(o.map ? { map: { value: o.map } } : {}),
        },
        vertexShader: VERT,
        fragmentShader: FRAG.replace('//PAINT', o.paint ? PAINT[o.paint] : ''),
        extensions: { derivatives: true },
        polygonOffset: !!o.offset,
        polygonOffsetFactor: -(o.offset || 0),
        polygonOffsetUnits: -(o.offset || 0),
      });
      return keep(m);
    }

    /** See-through flat colour (car shadows, pools of light). Leaves the part numbers alone. */
    function wash({ color = '#000', opacity = 0.5, add = false, map = null, vertexColors = false } = {}) {
      return keep(
        new THREE.MeshBasicMaterial({
          color, map, vertexColors, opacity, transparent: true, depthWrite: false, fog: false,
          blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: add ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
          blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        }),
      );
    }

    // ---------------------------------------------------------------- sky
    const SKY_W = 4096;
    const SKY_H = 1024;
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = SKY_W;
    skyCanvas.height = SKY_H;
    const skyTex = keep(new THREE.CanvasTexture(skyCanvas));
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.generateMipmaps = false;
    skyTex.minFilter = THREE.LinearFilter;
    const sky = (() => {
      const geo = keep(new THREE.SphereGeometry(1, 64, 45));
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const el = (Math.asin(Math.max(-1, Math.min(1, pos.getY(i)))) * 180) / Math.PI;
        uv.setXY(i, uv.getX(i), Math.max(0.002, Math.min(0.998, (el + 10) / 90)));
      }
      const m = new THREE.Mesh(
        geo,
        keep(
          new THREE.ShaderMaterial({
            side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: skyTex } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
            fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 0.0); }',
          }),
        ),
      );
      m.scale.setScalar(900);
      m.renderOrder = 100; // last, so it only fills the pixels nothing else covered
      m.frustumCulled = false;
      // Straight ahead (-z) is the middle of the painting.
      m.rotation.y = -Math.PI / 2;
      return m;
    })();
    /** Share of the way round the painted sky for a world direction (0.5 is straight ahead). */
    const azimuth = (x, z) => ((Math.atan2(x, -z) / (Math.PI * 2) + 0.5) % 1 + 1) % 1;

    function setLook(id, { fogNear, fogFar } = {}) {
      look = LOOKS[id] || LOOKS.summer;
      if (fogFar) U.uFog.value.set(fogNear, fogFar);
      if (lookId === id) return look;
      lookId = id;
      U.uSun.value.set(...look.sun).normalize();
      for (const [u, key] of [['uLit', 'lit'], ['uShade', 'shade'], ['uFogA', 'fog'], ['uFogB', 'fogHigh'], ['uInk', 'ink'], ['uRim', 'rim']]) U[u].value.set(look[key]);
      U.uHalf.value = look.half;
      U.uFogSteps.value = look.fogSteps;
      U.uBack.value = look.back;
      U.uHatch.value = look.hatch;
      U.uGrime.value = look.grime;
      U.uSpec.value = look.spec;
      U.uRimK.value = look.rimK;
      U.uMono.value = look.mono || 0;
      const g = skyCanvas.getContext('2d');
      const rnd = mulberry(41);
      const R = (a, b) => a + (b - a) * rnd();
      // The light comes from behind the driver, so faces ahead are lit; the painted sun sits ahead.
      const sunAz = azimuth(look.sun[0], -Math.abs(look.sun[2]) * 1.6);
      look.sky(g, SKY_W, SKY_H, R, skyPainter(THREE, g, SKY_W, SKY_H, R, sunAz));
      skyTex.needsUpdate = true;
      for (const m of [inkMat, lastMat, presentMat]) {
        m.uniforms.uStreak.value.set(look.streak);
        m.uniforms.uInk.value.set(look.ink);
        m.uniforms.uMono.value = look.mono || 0;
      }
      for (const m of [inkMat, lastMat]) {
        m.uniforms.uInkFar.value.set(look.inkFar);
        m.uniforms.uFade.value = look.fade;
        m.uniforms.uFarLine.value = look.farLine;
      }
      return look;
    }

    // ---------------------------------------------------------------- full-screen passes
    const quadGeo = keep(new THREE.PlaneGeometry(2, 2));
    const quad = new THREE.Mesh(quadGeo);
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const finishUniforms = () => ({
      uSpeed: { value: 0 }, uClock: { value: 0 }, uAsp: { value: 1.78 }, uMono: { value: 0 }, uPx: { value: 1 }, uCenter: { value: new THREE.Vector2(0.5, 0.52) },
      uStreak: { value: col('#fff') }, uInk: { value: col('#000') }, px: { value: new THREE.Vector2() }, tC: { value: null },
    });
    const pass = (fragmentShader, uniforms, defines = {}) => keep(new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false }));
    const inkUniforms = () => ({
      ...finishUniforms(), tD: { value: null }, uPat: { value: pat }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uLine: { value: 2 }, uWob: { value: 0 }, uBoil: { value: 0 },
      uFade: { value: 300 }, uFarLine: { value: 0.3 }, uKpx: { value: 0.002 }, uInkFar: { value: col('#444') },
    });
    const inkMat = pass(INK_FRAG, inkUniforms(), { TAPS: 4, LAYERS: 2 });
    const lastMat = pass(INK_FRAG, inkUniforms(), { TAPS: 2, LAYERS: 1, LAST: 1 });
    const presentMat = pass(PRESENT_FRAG, { ...finishUniforms(), tB: { value: null }, uBlur: { value: 0 }, uBloom: { value: 0 } }, { LAYERS: 2 });
    const bloomMat = pass(BLOOM_FRAG, { tC: { value: null }, dir: { value: new THREE.Vector2() }, cut: { value: 1 } });
    function draw(material, target) {
      quad.material = material;
      renderer.setRenderTarget(target);
      renderer.render(quadScene, ortho);
    }

    const size = new THREE.Vector2();
    let rt = null;
    let inked = null;
    let glowA = null;
    let glowB = null;
    function targets() {
      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, size.x);
      const hgt = Math.max(1, size.y);
      const samples = low ? 0 : 4;
      if (rt && rt.samples !== samples) dropTargets();
      if (!rt) {
        const depthTexture = new THREE.DepthTexture(w, hgt, THREE.UnsignedIntType);
        rt = new THREE.WebGLRenderTarget(w, hgt, { samples, depthTexture });
      } else if (rt.width !== w || rt.height !== hgt) rt.setSize(w, hgt);
      if (low) return;
      if (!inked) inked = new THREE.WebGLRenderTarget(w, hgt, { depthBuffer: false });
      else if (inked.width !== w || inked.height !== hgt) inked.setSize(w, hgt);
      if (look.bloom) {
        const bw = Math.max(1, w >> 2);
        const bh = Math.max(1, hgt >> 2);
        if (!glowA) {
          glowA = new THREE.WebGLRenderTarget(bw, bh, { depthBuffer: false });
          glowB = new THREE.WebGLRenderTarget(bw, bh, { depthBuffer: false });
        } else if (glowA.width !== bw || glowA.height !== bh) {
          glowA.setSize(bw, bh);
          glowB.setSize(bw, bh);
        }
      }
    }
    function dropTargets() {
      for (const t of [rt, inked, glowA, glowB]) if (t) t.dispose();
      if (rt && rt.depthTexture) rt.depthTexture.dispose();
      rt = inked = glowA = glowB = null;
    }

    /** Draw a frame. speed (0..1) drives the blur and the speed lines; center is the vanishing point. */
    function render(scene, camera, { speed = 0, blur = speed * 0.2, lines = speed, center = null } = {}) {
      targets();
      const time = performance.now() / 1000;
      U.uTime.value = time;
      sky.position.copy(camera.position);
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      const im = low ? lastMat : inkMat;
      const u = im.uniforms;
      const scale = size.y / 900;
      u.tC.value = rt.texture;
      u.tD.value = rt.depthTexture;
      u.px.value.set(1 / size.x, 1 / size.y);
      u.uNear.value = camera.near;
      u.uFar.value = camera.far;
      u.uLine.value = Math.max(0.8, look.line * scale);
      u.uWob.value = low ? 0 : look.wobble * scale;
      u.uBoil.value = look.boil ? Math.floor(time * look.boil) % 97 : 0;
      u.uKpx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / size.y;
      const shared = (q) => {
        q.uAsp.value = size.x / size.y;
        q.uPx.value = Math.max(0.6, scale);
        q.uClock.value = time % 1000;
        q.uSpeed.value = Math.max(0, Math.min(1, lines));
        if (center) q.uCenter.value.set(center[0], center[1]);
        else q.uCenter.value.set(0.5, 0.52);
      };
      shared(u);
      if (low) draw(lastMat, null);
      else {
        draw(inkMat, inked);
        const p = presentMat.uniforms;
        shared(p);
        if (look.bloom) {
          const b = bloomMat.uniforms;
          b.tC.value = inked.texture;
          b.cut.value = 1;
          b.dir.value.set(1.6 / glowA.width, 0);
          draw(bloomMat, glowA);
          b.tC.value = glowA.texture;
          b.cut.value = 0;
          b.dir.value.set(0, 1.6 / glowA.height);
          draw(bloomMat, glowB);
          p.tB.value = glowB.texture;
        }
        p.uBloom.value = look.bloom || 0;
        p.tC.value = inked.texture;
        p.px.value.set(1 / size.x, 1 / size.y);
        p.uBlur.value = blur;
        draw(presentMat, null);
      }
      renderer.setRenderTarget(null);
      renderer.autoClear = autoClear;
    }

    // ---------------------------------------------------------------- keeping up
    // On High, a PC that cannot keep up gets fewer pixels instead of a slideshow. The blur, lines and
    // flat colours hide most of the difference. It only ever steps down, so it cannot flicker.
    const STEPS = [1, 0.8, 0.65, 0.5];
    const pace = { step: 0, from: 0, frames: 0, last: 0 };
    /** Call once per frame while playing. True when `scale` has changed and the size must be reapplied. */
    function pacing() {
      const now = performance.now();
      const gap = now - pace.last;
      pace.last = now;
      if (gap > 700 || !pace.from) {
        // A pause, a hidden tab or the first frame: start counting again.
        pace.from = now;
        pace.frames = 0;
        return false;
      }
      pace.frames++;
      const t = now - pace.from;
      if (t < 2000) return false;
      const fps = (pace.frames * 1000) / t;
      pace.from = now;
      pace.frames = 0;
      if (low || fps > 42 || pace.step === STEPS.length - 1) return false;
      pace.step++;
      return true;
    }

    // ---------------------------------------------------------------- puffs and sparks
    /** Cartoon smoke: a pool of round puffs that swell, drift and shrink away. */
    function puffs(n, color = '#fff') {
      const geo = keep(new THREE.IcosahedronGeometry(1, 2));
      const m = mat({ color, glow: 0.35, grime: 0, hatch: 0.9 });
      const mesh = new THREE.InstancedMesh(geo, m, n);
      mesh.frustumCulled = false;
      const P = Array.from({ length: n }, () => ({ t: 1, life: 0 }));
      const M = new THREE.Matrix4();
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      let next = 0;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero);
      return {
        mesh,
        color: (c) => m.uniforms.uColor.value.set(c),
        emit(x, y, z, vx, vy, vz, life, r) {
          Object.assign(P[next], { x, y, z, vx, vy, vz, life, r, t: 0 });
          next = (next + 1) % n;
        },
        update(dt) {
          for (let i = 0; i < n; i++) {
            const p = P[i];
            if (p.t >= 1) continue;
            p.t = Math.min(1, p.t + dt / p.life);
            const damp = Math.exp(-1.6 * dt);
            p.vx *= damp;
            p.vz *= damp;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            const s = p.r * (p.t < 0.6 ? 0.25 + 0.75 * Math.sqrt(p.t / 0.6) : Math.max(0, 1 - (p.t - 0.6) / 0.4));
            mesh.setMatrixAt(i, p.t >= 1 ? zero : M.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
          }
          mesh.instanceMatrix.needsUpdate = true;
        },
        clear() {
          for (let i = 0; i < n; i++) {
            P[i].t = 1;
            mesh.setMatrixAt(i, zero);
          }
          mesh.instanceMatrix.needsUpdate = true;
        },
      };
    }
    /** Chunky sparks: little bars stretched along the way they fly. */
    function sparks(n, color = '#ffd84a') {
      const geo = keep(new THREE.BoxGeometry(1, 1, 1));
      const mesh = new THREE.InstancedMesh(geo, mat({ kind: 'glow', color, spot: 1, hatch: 0, grime: 0 }), n);
      mesh.frustumCulled = false;
      const P = Array.from({ length: n }, () => ({ t: 1, life: 1 }));
      const o = new THREE.Object3D();
      const at = new THREE.Vector3();
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      let next = 0;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero);
      return {
        mesh,
        emit(x, y, z, vx, vy, vz, life) {
          Object.assign(P[next], { x, y, z, vx, vy, vz, life, t: 0 });
          next = (next + 1) % n;
        },
        update(dt, drift = [0, 0, 0]) {
          for (let i = 0; i < n; i++) {
            const p = P[i];
            if (p.t >= 1) continue;
            p.t = Math.min(1, p.t + dt / p.life);
            const damp = Math.exp(-1.5 * dt);
            p.vx *= damp;
            p.vy = p.vy * damp - 14 * dt;
            p.vz *= damp;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            if (p.t >= 1) {
              mesh.setMatrixAt(i, zero);
              continue;
            }
            // Point along the motion as the camera sees it.
            o.position.set(p.x, p.y, p.z);
            at.set(p.x + p.vx - drift[0], p.y + p.vy - drift[1], p.z + p.vz - drift[2]);
            o.lookAt(at);
            const k = 1 - p.t;
            o.scale.set(0.035 * k + 0.01, 0.035 * k + 0.01, 0.16 + 0.3 * k);
            o.updateMatrix();
            mesh.setMatrixAt(i, o.matrix);
          }
          mesh.instanceMatrix.needsUpdate = true;
        },
        clear() {
          for (let i = 0; i < n; i++) {
            P[i].t = 1;
            mesh.setMatrixAt(i, zero);
          }
          mesh.instanceMatrix.needsUpdate = true;
        },
      };
    }

    return {
      U,
      mat,
      wash,
      sky,
      setLook,
      render,
      puffs,
      sparks,
      azimuth,
      pacing,
      /** Share of the full resolution to draw at (see pacing). */
      get scale() {
        return STEPS[pace.step];
      },
      get look() {
        return look;
      },
      get lookId() {
        return lookId;
      },
      /** Low skips the smoothing, blur and glow passes and uses fewer samples for the lines. */
      setLow(v) {
        if (low !== !!v) Object.assign(pace, { step: 0, from: 0 });
        low = !!v;
        U.uFine.value = low ? 0 : 1;
        if (low) dropTargets();
      },
      dispose() {
        dropTargets();
        for (const t of trash) t.dispose && t.dispose();
      },
    };
  }

  // ================================================================ menu theme
  // Names for each look's `cabin` colours: roof lining and its shade; dashboard top, face, highlight
  // and shadow; leather and its shade; metal; lit instruments; mirror glass.
  const CABIN = ['lin', 'lin2', 'top', 'mid', 'lite', 'sh', 'hide', 'hide2', 'met', 'lit', 'glass'];
  /** Put a look's colours on an element as CSS variables, for ink.css. */
  function theme(el, id) {
    const ui = (LOOKS[id] || LOOKS.summer).ui;
    const ch = (c, i) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
    const mix = (a, b, t) => `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
    const light = (c) => (ch(c, 0) * 0.3 + ch(c, 1) * 0.59 + ch(c, 2) * 0.11) / 255;
    const all = {
      ...ui,
      veil: `${mix(ui.ink, ui.b, 0.25)}8c`, // over the game behind a menu
      wash: `${ui.b}2e`,
      onhi: light(ui.hi) > 0.55 ? ui.ink : '#ffffff',
    };
    for (const [k, v] of Object.entries(all)) el.style.setProperty(`--ink-${k}`, v);
    // The car interior (cockpit.js).
    const cabin = (LOOKS[id] || LOOKS.summer).cabin;
    CABIN.forEach((k, i) => el.style.setProperty(`--ck-${k}`, cabin[i]));
    el.style.setProperty('--ck-screen', mix(ui.ink, ui.b, 0.12));
    el.dataset.look = id;
  }
  const FONT = "'Ink Display', Impact, 'Arial Black', sans-serif";
  /** The lettering for signs painted on canvas. Await it before drawing them. */
  const fontReady = () => (document.fonts && document.fonts.load ? document.fonts.load(`italic 900 40px 'Ink Display'`).catch(() => {}) : Promise.resolve());

  WG.ink = { LOOKS, SCENES, create, theme, FONT, fontReady, mulberry };
})();
