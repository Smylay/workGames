// Blackseam vertical test room: a playable design mockup, not part of the game. It answers three questions the design
// proposal raises: does a grid map with heights and bridges hold up, what do the three candidate looks cost, and what
// happens to today's flat monster sprites once you can look down on them. Open the .html by double-clicking it.
// ?debug exposes window.__mock for screenshots and timings.
(function () {
  'use strict';
  const THREE = window.THREE;
  const BS = window.WorkGames.blackseam;
  const art = BS.art;
  const { R, c, PAL, EMISSIVE_FROM, hash } = art;
  const built = art.build();
  const S = BS.sprites.build();
  const $ = (q) => document.querySelector(q);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ================================================================ the map: a grid where every cell has a floor and a
  // ceiling height, plus an optional slab (a bridge or gallery) that splits it into two storeys
  const W = 22;
  const H = 21;
  const N = W * H;
  const solid = new Uint8Array(N).fill(1);
  const flo = new Float32Array(N);
  const cei = new Float32Array(N).fill(1);
  const slabLo = new Float32Array(N).fill(NaN);
  const slabHi = new Float32Array(N).fill(NaN);
  const flat = new Uint8Array(N).fill(2);
  const roof = new Uint8Array(N).fill(8);
  const slabTex = new Uint8Array(N).fill(4);
  const at = (x, y) => y * W + x;
  function room(x0, y0, x1, y1, o) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y);
        solid[i] = 0;
        if (o.f !== undefined) flo[i] = o.f;
        if (o.c !== undefined) cei[i] = o.c;
        if (o.flat) flat[i] = o.flat;
        if (o.roof) roof[i] = o.roof;
        if (o.slab) {
          slabLo[i] = o.slab[0];
          slabHi[i] = o.slab[1];
          slabTex[i] = o.slab[2] || 4;
        }
      }
    }
  }
  room(3, 3, 18, 16, { f: 0, c: 5.5, flat: 2, roof: 8 }); // winding hall
  room(7, 7, 14, 12, { f: -1.5, flat: 6 }); // slag pit
  room(9, 8, 12, 11, { c: 8.5, roof: 11 }); // shaft open to the sky
  room(10, 9, 10, 10, { f: 0.35, flat: 3 }); // island in the slag
  room(3, 3, 7, 7, { f: 1.5, flat: 4 }); // west landing
  [0.25, 0.5, 0.75, 1, 1.25].forEach((f, k) => room(3, 12 - k, 4, 12 - k, { f, flat: 4 })); // stairs up to it
  room(8, 3, 18, 5, { slab: [1.36, 1.5, 5] }); // north gallery, with a passage underneath
  room(12, 6, 12, 13, { slab: [1.38, 1.5, 4] }); // plank bridge over the pit
  room(11, 14, 14, 16, { f: 1.5, flat: 4 }); // south platform
  [1.25, 1, 0.75, 0.5, 0.25].forEach((f, k) => room(10 - k, 15, 10 - k, 16, { f, flat: 4 }));
  room(17, 8, 18, 12, { f: 2.9, flat: 5 }); // high ledge: only a blast jump gets you here
  room(4, 17, 5, 20, { f: 0, c: 1.3, flat: 4, roof: 9 }); // the low tunnel you arrive by
  solid[at(4, 20)] = solid[at(5, 20)] = 1;
  const spansOf = (i) => (solid[i] ? [] : slabLo[i] === slabLo[i] ? [[flo[i], slabLo[i]], [slabHi[i], cei[i]]] : [[flo[i], cei[i]]]);
  const spans = Array.from({ length: N }, (_, i) => spansOf(i));
  const spanAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? [] : spans[at(x, y)]);

  /** Distance along a unit ray to the first surface (or max). The same test serves shots, sight and light baking. */
  function cast(x, y, z, dx, dy, dz, max) {
    let mx = Math.floor(x);
    let my = Math.floor(y);
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
    const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
    let tx = dx === 0 ? 1e30 : (dx < 0 ? x - mx : mx + 1 - x) * ddx;
    let ty = dy === 0 ? 1e30 : (dy < 0 ? y - my : my + 1 - y) * ddy;
    let t = 0;
    for (let g = 0; g < 80; g++) {
      const next = Math.min(tx, ty, max);
      const za = z + dz * t;
      let open = null;
      for (const s of spanAt(mx, my)) if (za >= s[0] - 1e-4 && za <= s[1] + 1e-4) open = s;
      if (!open) return t;
      const zb = z + dz * next;
      if (zb < open[0]) return dz === 0 ? t : (open[0] - z) / dz;
      if (zb > open[1]) return dz === 0 ? t : (open[1] - z) / dz;
      if (next >= max) return max;
      t = next;
      if (tx < ty) {
        tx += ddx;
        mx += sx;
      } else {
        ty += ddy;
        my += sy;
      }
    }
    return max;
  }
  const clear = (x0, y0, z0, x1, y1, z1) => {
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    return d < 1e-3 || cast(x0, y0, z0, (x1 - x0) / d, (y1 - y0) / d, (z1 - z0) / d, d - 0.02) >= d - 0.03;
  };

  // ================================================================ textures: the game's own 64 x 64 art as one array texture
  const LAYERS = [];
  const layerOf = {};
  const addLayer = (name, px) => {
    layerOf[name] = LAYERS.length;
    LAYERS.push(px);
  };
  for (let i = 1; i <= 16; i++) addLayer(`w${i}`, built.walls[i]);
  for (let i = 1; i <= 10; i++) addLayer(`f${i}`, built.flats[i]);
  for (let i = 0; i < 4; i++) addLayer(`slag${i}`, built.flatFrames[6][i]);
  // plain painted skins for the monster models, one per palette ramp, lit from above and dithered like the sprites
  const skin = (ramp, base, amp, line) => art.tex((x, y) => {
    const n = art.fbm(x, y, ramp * 7 + 3, 16);
    const d = (art.BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 1.2;
    const crack = line === undefined ? 0 : art.ridge(x, y, 91, 32);
    if (crack > 0.955) return c(line, crack > 0.98 ? 12 : 8);
    return c(ramp, clamp(Math.round(base + (n - 0.5) * amp + d), 1, 15));
  });
  const SKINS = {
    steel: skin(R.steel, 7, 9), rust: skin(R.rust, 9, 8), stone: skin(R.stone, 5, 8), gold: skin(R.gold, 10, 7), bone: skin(R.bone, 12, 5), earth: skin(R.earth, 7, 8),
    violet: skin(R.violet, 8, 9), crack: skin(R.stone, 5, 7, R.fire), glowFire: skin(R.fire, 12, 4), glowIce: skin(R.ice, 13, 4), dark: skin(R.steel, 3, 5),
  };
  for (const k of Object.keys(SKINS)) addLayer(k, SKINS[k]);
  const texData = new Uint8Array(LAYERS.length * 64 * 64 * 4);
  LAYERS.forEach((px, l) => {
    for (let i = 0; i < 4096; i++) {
      const o = (l * 4096 + i) * 4;
      const p = px[i];
      texData[o] = PAL[p * 3];
      texData[o + 1] = PAL[p * 3 + 1];
      texData[o + 2] = PAL[p * 3 + 2];
      texData[o + 3] = p >= EMISSIVE_FROM ? 255 : 0;
    }
  });
  const texArray = new THREE.DataArrayTexture(texData, 64, 64, LAYERS.length);
  texArray.format = THREE.RGBAFormat;
  texArray.magFilter = THREE.NearestFilter;
  texArray.minFilter = THREE.NearestMipmapLinearFilter;
  texArray.wrapS = texArray.wrapT = THREE.RepeatWrapping;
  texArray.generateMipmaps = true;
  texArray.needsUpdate = true;

  // ================================================================ lights that never move, baked into a light map
  const LAMPS = [
    // x, y, z, colour, strength, radius
    [5, 16.2, 1.1, [1, 0.62, 0.28], 1.3, 6],
    [5.5, 3.3, 3.1, [1, 0.6, 0.25], 2.6, 8],
    [12.5, 3.3, 3.1, [1, 0.6, 0.25], 2.6, 8],
    [18.6, 4.5, 3.0, [1, 0.6, 0.25], 2.2, 7],
    [10, 4.5, 1.0, [0.35, 1, 0.75], 1.1, 5],
    [16, 4.5, 1.0, [0.35, 1, 0.75], 1.1, 5],
    [12.5, 16.6, 3.2, [1, 0.6, 0.25], 2.6, 8],
    [18.5, 10.5, 4.2, [0.55, 0.8, 1], 2.4, 7],
    [3.4, 13.8, 1.7, [1, 0.62, 0.28], 1.8, 7],
    [18.6, 15.5, 1.6, [1, 0.25, 0.18], 1.8, 6],
    [10.9, 9.9, 8.2, [0.42, 0.6, 1], 7, 14], // moonlight down the shaft
    [10.1, 9.1, 8.2, [0.42, 0.6, 1], 7, 14],
  ];
  const SLAG_LIGHTS = [];
  for (let y = 7; y <= 12; y += 1.6) for (let x = 7; x <= 14; x += 1.7) SLAG_LIGHTS.push([x + 0.55, y + 0.55, -1.2]);
  const bakeOut = [0, 0, 0, 0];
  /** Light arriving at a point with a normal: rgb from the lamps, a from the slag (which pulses, so it is kept apart). */
  function lightAt(x, y, z, nx, ny, nz, out) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    const isPoint = nx === 0 && ny === 0 && nz === 0;
    for (const L of LAMPS) {
      const dx = L[0] - x;
      const dy = L[1] - y;
      const dz = L[2] - z;
      const d = Math.hypot(dx, dy, dz) || 1e-3;
      if (d > L[5]) continue;
      const ndl = isPoint ? 0.6 : Math.max(0, ((dx * nx + dy * ny + dz * nz) / d) * 0.85 + 0.15);
      if (ndl <= 0 || !clear(x, y, z, L[0], L[1], L[2])) continue;
      const f = 1 - d / L[5];
      const k = (L[4] * ndl * f * f) / (0.35 + d * 0.35);
      r += L[3][0] * k;
      g += L[3][1] * k;
      b += L[3][2] * k;
    }
    for (const L of SLAG_LIGHTS) {
      const dx = L[0] - x;
      const dy = L[1] - y;
      const dz = L[2] - z;
      const d = Math.hypot(dx, dy, dz) || 1e-3;
      if (d > 6) continue;
      const ndl = isPoint ? 0.6 : Math.max(0, ((dx * nx + dy * ny + dz * nz) / d) * 0.8 + 0.2);
      if (ndl <= 0 || !clear(x, y, z, L[0], L[1], L[2])) continue;
      const f = 1 - d / 6;
      a += (0.3 * ndl * f * f) / (0.4 + d * 0.4);
    }
    // corners darken: a few short rays say how boxed-in this spot is
    let ao = 1;
    if (!isPoint) {
      let sum = 0;
      for (let k = 0; k < 9; k++) {
        const u = hash(k, 1, 5) * 2 - 1;
        const ph = hash(k, 2, 5) * 6.2832;
        const q = Math.sqrt(1 - u * u);
        let vx = q * Math.cos(ph) + nx * 1.05;
        let vy = q * Math.sin(ph) + ny * 1.05;
        let vz = u + nz * 1.05;
        const l = Math.hypot(vx, vy, vz) || 1;
        vx /= l;
        vy /= l;
        vz /= l;
        sum += Math.min(1, cast(x, y, z, vx, vy, vz, 0.9) / 0.9);
      }
      ao = 0.25 + 0.75 * (sum / 9);
    }
    out[0] = (r + 0.03) * ao;
    out[1] = (g + 0.034) * ao;
    out[2] = (b + 0.05) * ao;
    out[3] = a * ao;
    return out;
  }

  // ================================================================ mesh the map: every open face of every cell, one light-map tile each
  const faces = []; // { p: corner, u, v: edge vectors, n: normal, layer, uv: [u0, v0, u1, v1] } in map space (x, y, z up)
  function wallLayer(z, i) {
    if (z < 0) return layerOf.w1;
    if (cei[i] < 2) return layerOf.w3;
    if (z < 1) return layerOf.w2;
    if (z < 1.5) return layerOf.w4;
    if (z < 2.5) return layerOf.w3;
    return layerOf.w1;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = at(x, y);
      if (solid[i]) continue;
      const slab = slabLo[i] === slabLo[i];
      faces.push({ p: [x, y, flo[i]], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], layer: flat[i] === 6 ? -1 : layerOf[`f${flat[i]}`], uv: [0, 0, 1, 1] });
      if (roof[i] !== 11) faces.push({ p: [x, y, cei[i]], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, -1], layer: layerOf[`f${roof[i]}`], uv: [0, 0, 1, 1] });
      if (slab) {
        faces.push({ p: [x, y, slabHi[i]], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], layer: layerOf[`f${slabTex[i]}`], uv: [0, 0, 1, 1] });
        faces.push({ p: [x, y, slabLo[i]], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, -1], layer: layerOf.f9, uv: [0, 0, 1, 1] });
      }
      const mine = spans[i];
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const other = spanAt(x + ox, y + oy);
        for (const s of mine) {
          // what is left of this opening once the neighbour's openings are taken away is wall
          let bits = [[s[0], s[1]]];
          for (const o of other) bits = bits.flatMap(([a, b]) => [[a, Math.min(b, o[0])], [Math.max(a, o[1]), b]]).filter(([a, b]) => b - a > 1e-4);
          for (const [a, b] of bits) {
            let lo = a;
            while (lo < b - 1e-4) {
              const hi = Math.min(b, Math.floor(lo + 1e-4) + 1);
              const p = ox === 1 ? [x + 1, y, lo] : ox === -1 ? [x, y + 1, lo] : oy === 1 ? [x + 1, y + 1, lo] : [x, y, lo];
              const u = ox === 1 ? [0, 1, 0] : ox === -1 ? [0, -1, 0] : oy === 1 ? [-1, 0, 0] : [1, 0, 0];
              const base = Math.floor(lo + 1e-4);
              const thin = hi - lo < 0.2;
              const ni = x + ox < 0 || y + oy < 0 || x + ox >= W || y + oy >= H ? -1 : at(x + ox, y + oy);
              const step = ni >= 0 && !solid[ni] && lo >= 0;
              faces.push({ p, u, v: [0, 0, hi - lo], n: [-ox, -oy, 0], layer: thin ? layerOf.w9 : step && b - a <= 0.3 ? layerOf.w3 : wallLayer(lo + 1e-3, i), uv: [0, 1 - (lo - base), 1, 1 - (hi - base)] });
              lo = hi;
            }
          }
        }
      }
    }
  }
  const TILE = 5;
  const PER_ROW = 160;
  const LMW = PER_ROW * TILE;
  const LMH = Math.ceil(faces.length / PER_ROW) * TILE;
  const lm = new Uint16Array(LMW * LMH * 4);
  const bakeStart = performance.now();
  const half = THREE.DataUtils.toHalfFloat;
  const geo = { pos: [], nor: [], uv: [], lay: [], luv: [], idx: [] };
  faces.forEach((f, k) => {
    const tx = (k % PER_ROW) * TILE;
    const ty = Math.floor(k / PER_ROW) * TILE;
    for (let j = 0; j < TILE; j++) {
      for (let q = 0; q < TILE; q++) {
        const a = clamp(q / (TILE - 1), 0.012, 0.988);
        const b = clamp(j / (TILE - 1), 0.012, 0.988);
        lightAt(f.p[0] + f.u[0] * a + f.v[0] * b + f.n[0] * 0.012, f.p[1] + f.u[1] * a + f.v[1] * b + f.n[1] * 0.012, f.p[2] + f.u[2] * a + f.v[2] * b + f.n[2] * 0.012, f.n[0], f.n[1], f.n[2], bakeOut);
        const o = ((ty + j) * LMW + tx + q) * 4;
        for (let ch = 0; ch < 4; ch++) lm[o + ch] = half(bakeOut[ch]);
      }
    }
    const base = geo.pos.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      geo.pos.push(f.p[0] + f.u[0] * a + f.v[0] * b, f.p[2] + f.u[2] * a + f.v[2] * b, f.p[1] + f.u[1] * a + f.v[1] * b);
      geo.nor.push(f.n[0], f.n[2], f.n[1]);
      geo.uv.push(f.uv[0] + (f.uv[2] - f.uv[0]) * a, f.uv[1] + (f.uv[3] - f.uv[1]) * b);
      geo.lay.push(f.layer);
      geo.luv.push((tx + 0.5 + a * (TILE - 1)) / LMW, (ty + 0.5 + b * (TILE - 1)) / LMH);
    }
    geo.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const bakeMs = performance.now() - bakeStart;
  const lmTex = new THREE.DataTexture(lm, LMW, LMH, THREE.RGBAFormat, THREE.HalfFloatType);
  lmTex.magFilter = lmTex.minFilter = THREE.LinearFilter;
  lmTex.needsUpdate = true;

  // ================================================================ shaders
  const DL = 6;
  const G = {
    tex: { value: texArray }, lmap: { value: lmTex }, time: { value: 0 }, slagCol: { value: new THREE.Vector3(1, 0.36, 0.07) }, slagFrame: { value: layerOf.slag0 }, slagPulse: { value: 1 },
    dlPos: { value: Array.from({ length: DL }, () => new THREE.Vector4(0, -99, 0, 1)) }, dlCol: { value: Array.from({ length: DL }, () => new THREE.Vector3()) },
    lampOn: { value: 1 }, lampPos: { value: new THREE.Vector3() }, lampDir: { value: new THREE.Vector3(0, 0, 1) }, bump: { value: 1 }, fogCol: { value: new THREE.Vector3(0.006, 0.009, 0.018) }, fogK: { value: 0.045 },
    texels: { value: 0 },
  };
  const VS = /* glsl */ `
    in float lay; in vec2 luv;
    out vec2 vUv; out vec2 vLuv; out vec3 vPos; out vec3 vN; flat out float vLay;
    void main() {
      vUv = uv; vLuv = luv; vLay = lay;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const FS = /* glsl */ `
    precision highp float; precision highp sampler2DArray;
    uniform sampler2DArray tex; uniform sampler2D lmap; uniform float time, slagFrame, slagPulse, lampOn, bump, fogK;
    uniform vec3 slagCol, fogCol, lampPos, lampDir; uniform vec4 dlPos[${DL}]; uniform vec3 dlCol[${DL}];
    uniform vec4 objLight; uniform vec3 glow;
    in vec2 vUv; in vec2 vLuv; in vec3 vPos; in vec3 vN; flat in float vLay;
    out vec4 outCol;
    float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
    void main() {
      float lay = vLay; vec2 uv = vUv;
      if (lay < 0.0) { lay = slagFrame; uv = (vPos.xz) * 0.5 + floor(vec2(time * 3.0, sin(time * 0.35) * 14.0)) / 64.0; }
      vec4 t = texture(tex, vec3(uv, lay));
      vec3 alb = pow(t.rgb, vec3(2.2));
      vec3 n = normalize(vN);
      vec3 bn = n;
      if (bump > 0.0) {
        // read the painted shading as relief: one texel right, one texel down
        float h0 = lum(t.rgb), hx = lum(texture(tex, vec3(uv + vec2(1.0 / 64.0, 0.0), lay)).rgb), hy = lum(texture(tex, vec3(uv + vec2(0.0, 1.0 / 64.0), lay)).rgb);
        vec3 dpx = dFdx(vPos), dpy = dFdy(vPos); vec2 dux = dFdx(vUv), duy = dFdy(vUv);
        float det = dux.x * duy.y - dux.y * duy.x;
        if (abs(det) > 1e-9) {
          vec3 T = normalize((dpx * duy.y - dpy * dux.y) / det), B = normalize((dpy * dux.x - dpx * duy.x) / det);
          bn = normalize(n - (T * (hx - h0) + B * (hy - h0)) * 2.2 * bump);
        }
      }
      #ifdef LM
        vec4 L = texture(lmap, vLuv);
      #else
        vec4 L = objLight * (0.62 + 0.38 * n.y + 0.12 * n.x);
      #endif
      vec3 light = L.rgb + slagCol * L.a * slagPulse;
      for (int i = 0; i < ${DL}; i++) {
        vec3 d = dlPos[i].xyz - vPos; float r = length(d);
        float f = max(0.0, 1.0 - r / dlPos[i].w);
        light += dlCol[i] * max(0.0, dot(bn, d / max(r, 1e-3)) * 0.8 + 0.2) * f * f;
      }
      vec3 ld = lampPos - vPos; float lr = length(ld); ld /= max(lr, 1e-3);
      float cone = smoothstep(0.80, 0.97, dot(-ld, lampDir));
      light += lampOn * vec3(1.0, 0.86, 0.62) * cone * max(0.0, dot(bn, ld)) * 1.5 / (1.0 + lr * lr * 0.05);
      vec3 col = alb * light + alb * t.a * 2.2 + glow * alb;
      float far = length(cameraPosition - vPos);
      col = mix(fogCol + slagCol * 0.05 * exp(-max(0.0, vPos.y + 1.5) * 0.9), col, exp(-far * fogK));
      outCol = vec4(col, 1.0);
    }`;
  const worldMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, defines: { LM: 1 }, uniforms: { ...G, objLight: { value: new THREE.Vector4() }, glow: { value: new THREE.Vector3() } }, side: THREE.DoubleSide });
  const objMat = () => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: { ...G, objLight: { value: new THREE.Vector4(0.2, 0.2, 0.2, 0) }, glow: { value: new THREE.Vector3() } }, side: THREE.DoubleSide });
  function meshFrom(g, mat) {
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    b.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
    b.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    b.setAttribute('lay', new THREE.Float32BufferAttribute(g.lay, 1));
    b.setAttribute('luv', new THREE.Float32BufferAttribute(g.luv || new Array((g.pos.length / 3) * 2).fill(0), 2));
    b.setIndex(g.idx);
    return new THREE.Mesh(b, mat);
  }

  // ================================================================ scene
  const canvas = $('#view');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch (err) {
    $('#bar').innerHTML = '<h1>This mockup needs WebGL</h1><p>This browser or PC has it switched off.</p>';
    return;
  }
  renderer.autoClear = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(74, 16 / 9, 0.03, 60);
  camera.rotation.order = 'YXZ';
  const world = meshFrom(geo, worldMat);
  world.frustumCulled = false;
  scene.add(world);

  // sky seen up the shaft: the game's own night sky on a plane
  {
    const px = new Uint8Array(256 * 64 * 4);
    for (let i = 0; i < 256 * 64; i++) {
      const p = built.sky[i];
      for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = PAL[p * 3 + ch];
      px[i * 4 + 3] = 255;
    }
    const st = new THREE.DataTexture(px, 256, 64, THREE.RGBAFormat);
    st.magFilter = st.minFilter = THREE.NearestFilter;
    st.wrapS = st.wrapT = THREE.RepeatWrapping;
    st.needsUpdate = true;
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { t: { value: st } }, vertexShader: 'out vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'precision highp float; uniform sampler2D t; in vec2 v; out vec4 o; void main(){ vec3 c = pow(texture(t, vec2(v.x * 0.35, v.y * 0.7)).rgb, vec3(2.0)); o = vec4(c * 1.6 + vec3(0.02, 0.035, 0.09), 1.0); }' }));
    sky.rotation.x = Math.PI / 2;
    sky.position.set(11, 8.49, 10);
    scene.add(sky);
  }

  // ---------------------------------------------------------------- props and models are built from tapered boxes
  const newGeo = () => ({ pos: [], nor: [], uv: [], lay: [], idx: [] });
  /** A box with its base centre at (x, y, z), a bottom size and a top size: the one shape every prop and monster is made of. */
  function tbox(g, layer, x, y, z, w, h, d, tw = w, td = d) {
    const lay = layerOf[layer];
    const b = [[-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2]];
    const t = [[-tw / 2, h, -td / 2], [tw / 2, h, -td / 2], [tw / 2, h, td / 2], [-tw / 2, h, td / 2]];
    const quads = [[b[1], b[0], t[0], t[1], w, h], [b[2], b[1], t[1], t[2], d, h], [b[3], b[2], t[2], t[3], w, h], [b[0], b[3], t[3], t[0], d, h], [t[0], t[3], t[2], t[1], d, w], [b[0], b[1], b[2], b[3], w, d]];
    for (const [p0, p1, p2, p3, qu, qv] of quads) {
      const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...n) || 1;
      const mid = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2 - h / 2, (p0[2] + p2[2]) / 2];
      const s = (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0 ? -1 : 1) / l;
      n = n.map((v) => v * s);
      const base = g.pos.length / 3;
      const uo = hash(base, 3, 9);
      for (const [p, u, v] of [[p0, 0, qv], [p1, qu, qv], [p2, qu, 0], [p3, 0, 0]]) {
        g.pos.push(x + p[0], y + p[1], z + p[2]);
        g.nor.push(...n);
        g.uv.push(uo + u, uo + v);
        g.lay.push(lay);
      }
      g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const lightVec = [0, 0, 0, 0];
  function setObjLight(mat, x, y, z) {
    lightAt(x, y, z, 0, 0, 0, lightVec);
    mat.uniforms.objLight.value.set(lightVec[0] * 1.15 + 0.02, lightVec[1] * 1.15 + 0.02, lightVec[2] * 1.15 + 0.03, lightVec[3] * 1.15);
  }
  function prop(build, x, y, z) {
    const g = newGeo();
    build(g);
    const m = objMat();
    setObjLight(m, x, z, y);
    const mesh = meshFrom(g, m);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  }
  // bridge and gallery rails, roof trusses, props, the hanging cage, lamps
  for (const [x0, z0, x1, z1] of [[12.04, 6, 12.04, 14], [12.96, 6, 12.96, 14], [8, 5.96, 12, 5.96], [13, 5.96, 19, 5.96]]) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const alongX = z0 === z1;
    for (let k = 0; k < len; k++) {
      const x = x0 + (alongX ? k + 0.5 : 0);
      const z = z0 + (alongX ? 0 : k + 0.5);
      prop((g) => {
        tbox(g, 'earth', alongX ? -0.5 : 0, 0, alongX ? 0 : -0.5, 0.06, 0.46, 0.06);
        tbox(g, 'earth', 0, 0.38, 0, alongX ? 1 : 0.05, 0.05, alongX ? 0.05 : 1);
        tbox(g, 'steel', 0, 0.18, 0, alongX ? 1 : 0.025, 0.025, alongX ? 0.025 : 1);
      }, x, 1.5, z);
    }
  }
  for (const z of [4.5, 7, 13, 15.5]) for (let x = 3; x < 19; x++) prop((g) => tbox(g, 'earth', 0, 0, 0, 1, 0.26, 0.26), x + 0.5, 4.5, z);
  for (const [x, z] of [[8.1, 5.9], [15.9, 5.9], [12.1, 13.9], [6.2, 13], [16.2, 13]]) {
    prop((g) => {
      tbox(g, 'earth', 0, 0, 0, 0.24, 2.4, 0.24);
      tbox(g, 'steel', 0, 0.5, 0, 0.28, 0.08, 0.28);
      tbox(g, 'steel', 0, 1.9, 0, 0.28, 0.08, 0.28);
    }, x, 0, z);
    prop((g) => tbox(g, 'earth', 0, 0, 0, 0.24, 2.2, 0.24), x, 2.4, z);
  }
  for (const L of LAMPS.slice(0, 10)) {
    const warm = L[3][0] > 0.9;
    prop((g) => {
      tbox(g, 'steel', 0, 0.09, 0, 0.16, 0.05, 0.16, 0.08, 0.08);
      tbox(g, warm ? 'glowFire' : 'glowIce', 0, -0.07, 0, 0.09, 0.16, 0.09);
      tbox(g, 'steel', 0, -0.1, 0, 0.14, 0.03, 0.14);
    }, L[0], L[2], L[1]);
  }
  const cage = prop((g) => {
    tbox(g, 'steel', 0, 0, 0, 1.3, 0.1, 1.3);
    tbox(g, 'steel', 0, 1.25, 0, 1.3, 0.1, 1.3, 0.8, 0.8);
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) tbox(g, 'gold', x, 0.1, z, 0.08, 1.15, 0.08);
    for (let k = 1; k < 4; k++) for (const s of [-1, 1]) {
      tbox(g, 'steel', 0.62 * s, 0.1 + k * 0.28, 0, 0.03, 0.03, 1.2);
    }
    for (let k = 0; k < 40; k++) tbox(g, 'dark', 0, 1.35 + k * 0.15, 0, k & 1 ? 0.07 : 0.03, 0.12, k & 1 ? 0.03 : 0.07);
  }, 9.6, 2.7, 9.6);

  // ---------------------------------------------------------------- monsters: rigid parts on pivots, so a kill can come apart for free
  function part(parent, px, py, pz, build, mat) {
    const g = newGeo();
    build(g);
    const m = meshFrom(g, mat);
    m.position.set(px, py, pz);
    parent.add(m);
    return m;
  }
  const BUILD = {
    hollowed(mat) {
      const o = new THREE.Group();
      const P = {};
      for (const s of [-1, 1]) {
        P[s < 0 ? 'legL' : 'legR'] = part(o, 0.085 * s, 0.3, 0, (g) => {
          tbox(g, 'dark', 0, -0.26, 0, 0.1, 0.26, 0.11, 0.12, 0.13);
          tbox(g, 'stone', 0, -0.3, 0.03, 0.13, 0.08, 0.2);
        }, mat);
        P[s < 0 ? 'armL' : 'armR'] = part(o, 0.2 * s, 0.58, 0, (g) => {
          tbox(g, 'steel', 0.015 * s, -0.17, 0, 0.09, 0.19, 0.1, 0.11, 0.13);
          tbox(g, 'steel', 0.02 * s, -0.32, 0.02, 0.09, 0.16, 0.1, 0.08, 0.09);
          if (s > 0) {
            tbox(g, 'earth', 0.03, -0.36, 0.14, 0.035, 0.035, 0.5);
            tbox(g, 'steel', 0.03, -0.5, 0.38, 0.04, 0.32, 0.06, 0.04, 0.03);
          }
        }, mat);
      }
      P.body = part(o, 0, 0.28, 0, (g) => {
        tbox(g, 'rust', 0, 0, 0, 0.32, 0.33, 0.2, 0.36, 0.22);
        tbox(g, 'bone', 0, 0.05, 0, 0.335, 0.035, 0.215);
        tbox(g, 'bone', 0, 0.18, 0, 0.35, 0.035, 0.222);
        tbox(g, 'steel', 0, 0.02, -0.14, 0.2, 0.26, 0.1, 0.16, 0.06);
      }, mat);
      P.head = part(o, 0, 0.62, 0.01, (g) => {
        tbox(g, 'dark', 0, 0, 0, 0.14, 0.15, 0.15, 0.18, 0.17);
        for (const s of [-1, 1]) tbox(g, 'glowIce', 0.045 * s, 0.085, 0.082, 0.03, 0.025, 0.02);
        for (let k = -2; k < 3; k++) tbox(g, 'bone', k * 0.026, 0.02, 0.078, 0.016, 0.03, 0.016);
        tbox(g, 'gold', 0, 0.13, 0.015, 0.27, 0.025, 0.29);
        tbox(g, 'gold', 0, 0.15, 0, 0.23, 0.1, 0.24, 0.14, 0.14);
        tbox(g, 'glowIce', 0, 0.17, 0.115, 0.06, 0.05, 0.03);
      }, mat);
      return { o, P, sprite: S.monsters.hollowed, sw: 0.8, sh: 0.8 };
    },
    slagger(mat) {
      const o = new THREE.Group();
      const P = {};
      for (const s of [-1, 1]) {
        P[s < 0 ? 'legL' : 'legR'] = part(o, 0.08 * s, 0.34, 0, (g) => {
          tbox(g, 'crack', 0, -0.17, 0.01, 0.09, 0.17, 0.1, 0.13, 0.14);
          tbox(g, 'stone', 0, -0.34, -0.02, 0.07, 0.18, 0.08, 0.09, 0.09);
          tbox(g, 'glowFire', 0, -0.34, 0.07, 0.1, 0.03, 0.1);
        }, mat);
        P[s < 0 ? 'armL' : 'armR'] = part(o, 0.17 * s, 0.6, 0, (g) => {
          tbox(g, 'stone', 0.03 * s, -0.17, 0, 0.08, 0.2, 0.09, 0.12, 0.13);
          tbox(g, 'crack', 0.06 * s, -0.36, 0.03, 0.1, 0.2, 0.1, 0.07, 0.08);
          for (let k = -1; k < 2; k++) tbox(g, 'glowFire', 0.06 * s + k * 0.035, -0.44, 0.04, 0.012, 0.09, 0.02, 0.028, 0.03);
          tbox(g, 'stone', 0.07 * s, 0.0, -0.03, 0.09, 0.18, 0.09, 0.01, 0.01);
        }, mat);
      }
      P.body = part(o, 0, 0.32, 0, (g) => tbox(g, 'crack', 0, 0, 0, 0.18, 0.32, 0.15, 0.33, 0.22), mat);
      P.head = part(o, 0, 0.63, 0.03, (g) => {
        tbox(g, 'stone', 0, 0, 0, 0.13, 0.17, 0.15, 0.19, 0.18);
        for (const s of [-1, 1]) {
          tbox(g, 'glowFire', 0.05 * s, 0.09, 0.088, 0.045, 0.028, 0.02);
          tbox(g, 'stone', 0.11 * s, 0.12, -0.02, 0.07, 0.2, 0.07, 0.01, 0.01);
        }
        tbox(g, 'glowFire', 0, 0.03, 0.08, 0.1, 0.018, 0.02);
      }, mat);
      return { o, P, sprite: S.monsters.slagger, sw: 0.9, sh: 0.9 };
    },
    gloamer(mat) {
      const o = new THREE.Group();
      const P = {};
      P.body = part(o, 0, 0.45, 0, (g) => {
        tbox(g, 'violet', 0, 0, 0, 0.44, 0.17, 0.44, 0.62, 0.62);
        tbox(g, 'violet', 0, 0.17, 0, 0.62, 0.17, 0.62, 0.44, 0.44);
        tbox(g, 'violet', 0, 0.34, 0, 0.44, 0.1, 0.44, 0.14, 0.14);
        tbox(g, 'dark', 0, 0.06, 0.24, 0.26, 0.22, 0.12);
        tbox(g, 'glowIce', 0, 0.1, 0.29, 0.15, 0.14, 0.05);
        for (const s of [-1, 1]) tbox(g, 'violet', 0.24 * s, 0.24, 0, 0.08, 0.2, 0.08, 0.01, 0.01);
      }, mat);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        P[`t${k}`] = part(o, Math.cos(a) * 0.17, 0.47, Math.sin(a) * 0.17, (g) => {
          tbox(g, 'violet', 0, -0.22, 0, 0.045, 0.24, 0.045, 0.075, 0.075);
          tbox(g, 'violet', 0, -0.42, 0, 0.02, 0.21, 0.02, 0.045, 0.045);
          tbox(g, 'glowIce', 0, -0.44, 0, 0.022, 0.03, 0.022);
        }, mat);
      }
      return { o, P, sprite: S.monsters.gloamer, sw: 1, sh: 1 };
    },
  };
  const spriteTexCache = new Map();
  function spriteTex(s) {
    if (spriteTexCache.has(s)) return spriteTexCache.get(s);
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
    spriteTexCache.set(s, t);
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
  const monsters = [];
  function addMonster(kind, x, y, z, face, path) {
    const mat = objMat();
    const b = BUILD[kind](mat);
    b.o.scale.setScalar(kind === 'gloamer' ? 1 : 1.02);
    const bb = billboard(b.sprite.stand, b.sw, b.sh);
    scene.add(b.o, bb);
    const m = { kind, mat, ...b, bb, home: [x, y, z], x, y, z, face, path, t: hash(x, y, 4) * 9, dead: 0, bits: [] };
    monsters.push(m);
    return m;
  }
  addMonster('hollowed', 12.5, 9.2, 1.5, 0, { r: 2.4, sp: 0.5 });
  addMonster('hollowed', 9.4, 13.5, 0, 0.4, null);
  addMonster('hollowed', 14.6, 4.6, 0, 1.2, null);
  addMonster('slagger', 6.2, 5.6, 1.5, 0.7, null);
  addMonster('slagger', 17.4, 10.4, 2.9, -1.57, null);
  addMonster('slagger', 15.7, 14.2, 0, -2.2, null);
  addMonster('gloamer', 9.2, 11.2, 0.3, 2.4, { fly: true });

  // ---------------------------------------------------------------- pickups keep their pixel art, as slowly turning cards
  const pickups = [];
  for (const [s, x, y, z] of [[S.items.sunlamp, 17.5, 9, 2.95], [S.items.plate, 10.5, 9.5, 0.4], [S.items.medkit, 17.3, 4.5, 0.05], [S.items.thumper, 12.5, 15.5, 1.55]]) {
    const b = billboard(s, s.w > 40 ? 0.62 : 0.42, s.w > 40 ? 0.62 * (s.h / s.w) : 0.42);
    lightAt(x, y, z + 0.3, 0, 0, 0, lightVec);
    b.material.uniforms.L.value.set(lightVec[0] + 0.35, lightVec[1] + 0.35, lightVec[2] + 0.35);
    b.position.set(x, z, y);
    scene.add(b);
    pickups.push(b);
  }

  // ================================================================ eye candy: beams, haze over the slag, particles
  const addMat = (fs, uniforms = {}) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { time: G.time, pulse: G.slagPulse, fade: { value: 1 }, ...uniforms },
    vertexShader: 'out vec2 v; out vec3 p; out vec3 vn; void main(){ v = uv; vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; vn = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `precision highp float; uniform float time, pulse, fade; in vec2 v; in vec3 p; in vec3 vn; out vec4 o; float hsh(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); } float ns(vec2 q){ vec2 i = floor(q), f = fract(q); f = f*f*(3.0-2.0*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); } void main(){ ${fs} }`,
  });
  const candy = new THREE.Group();
  scene.add(candy);
  {
    const beam = addMat('float view = abs(dot(normalize(cameraPosition - p), vn)); float a = pow(view, 1.6) * smoothstep(0.0, 0.35, v.y) * (0.55 + 0.45 * ns(vec2(v.x * 14.0, p.y * 0.6 - time * 0.12))); o = vec4(vec3(0.16, 0.24, 0.42) * a * 0.17 * smoothstep(0.3, 2.0, length(cameraPosition - p)), 1.0);');
    for (const [r0, r1] of [[1.9, 2.3], [1.3, 1.7], [0.7, 1.0]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, 9.6, 20, 1, true), beam);
      m.position.set(11, 3.4, 10);
      candy.add(m);
    }
    const cone = (col) => addMat(`float view = abs(dot(normalize(cameraPosition - p), vn)); o = vec4(vec3(${col}) * pow(view, 2.0) * pow(v.y, 2.2) * 0.16 * smoothstep(0.2, 1.2, length(cameraPosition - p)), 1.0);`);
    for (const L of LAMPS.slice(0, 10)) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.5, 16, 1, true), cone(L[3].map((v) => v.toFixed(3)).join(',')));
      m.position.set(L[0], L[2] - 0.7, L[1]);
      candy.add(m);
    }
    const haze = addMat('float n = ns(vec2(p.x + p.z, p.y * 1.4 - time * 0.55) * 1.7) * 0.7 + ns(vec2(p.x - p.z, p.y * 2.0 - time * 0.9) * 3.1) * 0.3; o = vec4(vec3(1.0, 0.32, 0.06) * pow(1.0 - v.y, 2.4) * n * 0.22 * pulse * smoothstep(0.2, 1.6, length(cameraPosition - p)), 1.0);');
    for (let k = 0; k < 7; k++) {
      const a = new THREE.Mesh(new THREE.PlaneGeometry(8, 3.2), haze);
      a.position.set(11, 0.1, 7.3 + k * 0.9);
      candy.add(a);
    }
    for (let k = 0; k < 5; k++) {
      const a = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.2), haze);
      a.rotation.y = Math.PI / 2;
      a.position.set(7.5 + k * 1.7, 0.1, 10);
      candy.add(a);
    }
  }
  const PN = 900;
  const pPos = new Float32Array(PN * 3);
  const pCol = new Float32Array(PN * 3);
  const pSize = new Float32Array(PN);
  const parts = [];
  for (let i = 0; i < PN; i++) parts.push({ life: 0, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, r: 0, g: 0, b: 0, s: 0, max: 1, grav: 0, kind: 0 });
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('col', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('size', new THREE.BufferAttribute(pSize, 1));
  const pMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { px: { value: 400 } },
    vertexShader: 'in vec3 col; in float size; uniform float px; out vec3 c; void main(){ c = col; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(1.0, size * px / -m.z); gl_Position = projectionMatrix * m; }',
    fragmentShader: 'precision highp float; in vec3 c; out vec4 o; void main(){ o = vec4(c, 1.0); }',
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  scene.add(points);
  let pNext = 300;
  function spark(x, y, z, vx, vy, vz, r, g, b, s, max, grav) {
    const p = parts[pNext];
    pNext = pNext + 1 >= PN ? 300 : pNext + 1;
    Object.assign(p, { x, y, z, vx, vy, vz, r, g, b, s, max, life: max, grav, kind: 1 });
  }
  function ambientParticle(p, i, fresh) {
    if (i < 170) {
      // embers off the slag
      Object.assign(p, { x: 7.2 + Math.random() * 7.6, y: -1.4, z: 7.2 + Math.random() * 5.6, vx: (Math.random() - 0.5) * 0.3, vy: 0.5 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 0.3, r: 3.2, g: 1.0, b: 0.16, s: 0.012 + Math.random() * 0.016, max: 2 + Math.random() * 3, grav: 0, kind: 2 });
    } else {
      // dust in the air, brightest in the shaft of moonlight
      const inBeam = i % 2 === 0;
      const x = inBeam ? 11 + (Math.random() - 0.5) * 3.2 : 3.2 + Math.random() * 15.6;
      const z = inBeam ? 10 + (Math.random() - 0.5) * 3.2 : 3.2 + Math.random() * 13.6;
      const k = inBeam ? 0.34 : 0.1;
      Object.assign(p, { x, y: Math.random() * (inBeam ? 8 : 5), z, vx: (Math.random() - 0.5) * 0.08, vy: -0.03 - Math.random() * 0.05, vz: (Math.random() - 0.5) * 0.08, r: k * 0.8, g: k * 0.95, b: k * 1.25, s: 0.009 + Math.random() * 0.008, max: 6 + Math.random() * 6, grav: 0, kind: 3 });
    }
    p.life = fresh ? Math.random() * p.max : p.max;
    if (fresh) p.y += p.vy * (p.max - p.life);
  }
  for (let i = 0; i < 300; i++) ambientParticle(parts[i], i, true);
  function stepParticles(dt) {
    for (let i = 0; i < PN; i++) {
      const p = parts[i];
      if (p.life <= 0) {
        if (i < 300) ambientParticle(p, i, false);
        else {
          pPos[i * 3 + 1] = -99;
          pSize[i] = 0;
          continue;
        }
      }
      p.life -= dt;
      p.vy -= p.grav * dt;
      if (p.kind === 2) p.vx += Math.sin(p.life * 5 + i) * dt * 0.5;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === 1 && p.grav > 0) {
        const g = groundBelow(p.x, p.z, p.y + 0.1);
        if (p.y < g) {
          p.y = g + 0.01;
          p.vy *= -0.4;
          p.vx *= 0.6;
          p.vz *= 0.6;
        }
      }
      const f = clamp(p.life / p.max, 0, 1);
      const fade = p.kind === 3 ? Math.sin(f * Math.PI) : f;
      pPos[i * 3] = p.x;
      pPos[i * 3 + 1] = p.y;
      pPos[i * 3 + 2] = p.z;
      pCol[i * 3] = p.r * fade;
      pCol[i * 3 + 1] = p.g * fade;
      pCol[i * 3 + 2] = p.b * fade;
      pSize[i] = p.s;
    }
    pGeo.attributes.position.needsUpdate = pGeo.attributes.col.needsUpdate = pGeo.attributes.size.needsUpdate = true;
  }

  // ================================================================ the player: run, jump, step up, pull up onto ledges, blast jump
  const GRAV = 12.5;
  const JUMP = 4;
  const STEP = 0.3;
  const TALL = 0.62;
  const RAD = 0.25;
  const EYE = 0.52;
  const pl = { x: 5, y: 18.6, z: 0, vx: 0, vy: 0, vz: 0, yaw: -0.3, pitch: 0, ground: true, bob: 0, amp: 0, land: 0, kick: 0, flash: 0 };
  function groundBelow(x, y, z) {
    let g = -9;
    for (const s of spanAt(Math.floor(x), Math.floor(y))) if (s[0] <= z) g = Math.max(g, s[0]);
    return g;
  }
  /** Can a body stand at (x, y) with its feet at z? Returns the floor it would be on and the roof above, or null. */
  function fit(x, y, z, step) {
    let g = -9;
    let roofZ = 99;
    for (let cy = Math.floor(y - RAD); cy <= Math.floor(y + RAD); cy++) {
      for (let cx = Math.floor(x - RAD); cx <= Math.floor(x + RAD); cx++) {
        let best = null;
        for (const s of spanAt(cx, cy)) if (s[0] <= z + step + 1e-4 && s[1] > z) best = s;
        if (!best || best[1] < Math.max(z, best[0]) + TALL) return null;
        g = Math.max(g, best[0]);
        roofZ = Math.min(roofZ, best[1]);
      }
    }
    return roofZ - Math.max(g, z) < TALL ? null : { g, roof: roofZ };
  }
  const keys = new Set();
  let wantJump = 0;
  function stepPlayer(dt) {
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const run = !keys.has('ShiftLeft');
    const fx = -Math.sin(pl.yaw);
    const fy = -Math.cos(pl.yaw);
    let wx = fx * f - fy * s;
    let wy = fy * f + fx * s;
    const wl = Math.hypot(wx, wy);
    if (wl > 0) {
      wx /= wl;
      wy /= wl;
    }
    const top = run ? 5.6 : 3;
    if (pl.ground) {
      const sp = Math.hypot(pl.vx, pl.vy);
      const drop = Math.max(sp, 1.2) * 7 * dt;
      const k = sp > 0 ? Math.max(0, sp - drop) / sp : 0;
      pl.vx *= k;
      pl.vy *= k;
    }
    // push towards the wished direction, but only up to the wished speed along it: gentle steering in the air
    const cap = pl.ground ? top : 2.2;
    const add = cap - (pl.vx * wx + pl.vy * wy);
    if (wl > 0 && add > 0) {
      const acc = Math.min(add, (pl.ground ? 11 : 13) * top * dt);
      pl.vx += wx * acc;
      pl.vy += wy * acc;
    }
    wantJump = Math.max(0, wantJump - dt);
    if (wantJump > 0 && pl.ground) {
      pl.vz = JUMP;
      pl.ground = false;
      wantJump = 0;
    }
    for (const axis of ['x', 'y']) {
      const v = axis === 'x' ? pl.vx : pl.vy;
      const nx = pl.x + (axis === 'x' ? v * dt : 0);
      const ny = pl.y + (axis === 'y' ? v * dt : 0);
      const r = fit(nx, ny, pl.z, pl.ground ? STEP : 0.12);
      if (r) {
        pl.x = nx;
        pl.y = ny;
        if (r.g > pl.z) pl.z = r.g;
      } else {
        // a ledge within reach while jumping at it: haul yourself up
        const up = !pl.ground && f > 0 && pl.vz < 2 ? fit(nx + Math.sign(v) * 0.05, ny, pl.z, 0.62) || fit(nx, ny + Math.sign(v) * 0.05, pl.z, 0.62) : null;
        if (up && up.g > pl.z) pl.vz = Math.sqrt(2 * GRAV * (up.g - pl.z + 0.06));
        else if (axis === 'x') pl.vx = 0;
        else pl.vy = 0;
      }
    }
    const here = fit(pl.x, pl.y, pl.z, STEP) || { g: pl.z, roof: 99 };
    if (pl.ground && pl.z - here.g < STEP + 0.02) pl.z = here.g;
    else {
      pl.vz -= GRAV * dt;
      pl.z += pl.vz * dt;
      if (pl.z + TALL > here.roof) {
        pl.z = here.roof - TALL;
        pl.vz = Math.min(0, pl.vz);
      }
      if (pl.z <= here.g) {
        if (!pl.ground) pl.land = Math.min(0.14, -pl.vz * 0.022);
        pl.z = here.g;
        pl.vz = 0;
        pl.ground = true;
      } else pl.ground = false;
    }
    if (flat[at(Math.floor(pl.x), Math.floor(pl.y))] === 6 && pl.z < -1.4) {
      // the mock's slag just spits you back out
      pl.vz = 7;
      pl.ground = false;
      burst(pl.x, pl.z, pl.y, 24, 1);
    }
    const sp = Math.hypot(pl.vx, pl.vy);
    pl.amp += ((pl.ground ? Math.min(1, sp / 5) : 0) - pl.amp) * Math.min(1, dt * 9);
    pl.bob += sp * dt * 2.1;
    pl.land *= Math.exp(-dt * 9);
    pl.kick *= Math.exp(-dt * 10);
    pl.flash *= Math.exp(-dt * 16);
  }

  // ---------------------------------------------------------------- shots, blasts, monsters coming apart
  const flashes = []; // { x, y, z, r, g, b, rad, t, max }
  const charges = [];
  function burst(x, y, z, n, k) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const u = Math.random() * 2 - 0.6;
      const v = (1.5 + Math.random() * 4) * k;
      spark(x, y, z, Math.cos(a) * v, u * v, Math.sin(a) * v, 4, 1.5, 0.3, 0.014 + Math.random() * 0.02, 0.4 + Math.random() * 0.9, 9);
    }
  }
  function blast(x, y, z) {
    flashes.push({ x, y, z, r: 5, g: 2.4, b: 0.8, rad: 6, t: 0, max: 0.45 });
    burst(x, y, z, 110, 1.25);
    boom.push({ x, y, z, t: 0 });
    const dx = pl.x - x;
    const dy = pl.y - z;
    const dz = pl.z + 0.3 - y;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1.9) {
      const k = (1 - d / 1.9) * 5;
      pl.vx += (dx / (d || 1)) * k * 0.8;
      pl.vy += (dy / (d || 1)) * k * 0.8;
      pl.vz = Math.max(pl.vz, 0) + Math.max(0.35, dz / (d || 1)) * k;
      pl.ground = false;
    }
    for (const m of monsters) if (!m.dead && Math.hypot(m.x - x, m.z + 0.4 - y, m.y - z) < 1.7) breakUp(m, x, y, z);
  }
  const boom = [];
  const boomGeo = new THREE.IcosahedronGeometry(1, 1);
  function breakUp(m, x, y, z) {
    m.dead = 5;
    m.bb.visible = false;
    for (const k of Object.keys(m.P)) {
      const q = m.P[k];
      const w = q.getWorldPosition(new THREE.Vector3());
      const d = w.clone().sub(new THREE.Vector3(x, y, z)).normalize();
      m.bits.push({ q, rest: q.position.clone(), rot: q.rotation.clone(), v: new THREE.Vector3(d.x * 3 + Math.random() - 0.5, 2.5 + Math.random() * 3, d.z * 3 + Math.random() - 0.5), spin: new THREE.Vector3(Math.random() * 9 - 4, Math.random() * 9 - 4, Math.random() * 9 - 4), w });
    }
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * 6.283;
      spark(m.x, m.z + 0.4, m.y, Math.cos(a) * 2 * Math.random(), 1 + Math.random() * 3, Math.sin(a) * 2 * Math.random(), 0.5, 0.02, 0.03, 0.03, 0.9, 9);
    }
  }
  function aimDir() {
    const cp = Math.cos(pl.pitch);
    return [-Math.sin(pl.yaw) * cp, -Math.cos(pl.yaw) * cp, Math.sin(pl.pitch)];
  }
  function fireCharge() {
    const [dx, dy, dz] = aimDir();
    charges.push({ x: pl.x + dx * 0.3, y: pl.y + dy * 0.3, z: pl.z + EYE - 0.06 + dz * 0.3, vx: dx * 11 + pl.vx * 0.3, vy: dy * 11 + pl.vy * 0.3, vz: dz * 11 + 0.6, t: 0 });
    pl.kick = 1;
    pl.flash = 1;
  }
  function fireRivet() {
    const [dx, dy, dz] = aimDir();
    const ox = pl.x;
    const oy = pl.y;
    const oz = pl.z + EYE;
    let d = cast(ox, oy, oz, dx, dy, dz, 40);
    let hit = null;
    for (const m of monsters) {
      if (m.dead) continue;
      const cx = m.x - ox;
      const cy = m.y - oy;
      const cz = m.z + 0.42 - oz;
      const t = cx * dx + cy * dy + cz * dz;
      if (t > 0 && t < d && Math.hypot(cx - dx * t, cy - dy * t, (cz - dz * t) * 0.65) < 0.3) {
        d = t;
        hit = m;
      }
    }
    pl.kick = 0.5;
    pl.flash = 0.8;
    const x = ox + dx * (d - 0.05);
    const y = oz + dz * (d - 0.05);
    const z = oy + dy * (d - 0.05);
    burst(x, y, z, 12, 0.55);
    flashes.push({ x, y, z, r: 1.4, g: 0.8, b: 0.3, rad: 1.6, t: 0, max: 0.12 });
    if (hit) breakUp(hit, x - dx, y, z - dy);
  }
  function stepShots(dt) {
    for (let i = charges.length - 1; i >= 0; i--) {
      const q = charges[i];
      q.t += dt;
      q.vz -= 5 * dt;
      const v = Math.hypot(q.vx, q.vy, q.vz);
      const d = cast(q.x, q.y, q.z, q.vx / v, q.vy / v, q.vz / v, v * dt);
      q.x += (q.vx / v) * d;
      q.y += (q.vy / v) * d;
      q.z += (q.vz / v) * d;
      spark(q.x, q.z, q.y, (Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, 2.4, 1.1, 0.3, 0.02, 0.35, 0);
      let hit = d < v * dt - 1e-4 || q.t > 4;
      for (const m of monsters) if (!m.dead && Math.hypot(m.x - q.x, m.y - q.y, m.z + 0.4 - q.z) < 0.42) hit = true;
      if (hit) {
        blast(q.x - (q.vx / v) * 0.05, q.z - (q.vz / v) * 0.05, q.y - (q.vy / v) * 0.05);
        charges.splice(i, 1);
      }
    }
    for (let i = flashes.length - 1; i >= 0; i--) if ((flashes[i].t += dt) > flashes[i].max) flashes.splice(i, 1);
    for (let i = boom.length - 1; i >= 0; i--) {
      const b = boom[i];
      if (!b.mesh) {
        b.mesh = new THREE.Mesh(boomGeo, addMat('float k = ns(p.xz * 5.0 + p.y * 3.0 + time * 4.0); float rim = abs(dot(normalize(cameraPosition - p), vn)); o = vec4(mix(vec3(2.2, 0.55, 0.08), vec3(3.4, 2.3, 1.0), rim * k) * fade * k * (0.25 + rim), 1.0);', { fade: { value: 1 } }));
        candy.add(b.mesh);
      }
      b.t += dt;
      const f = b.t / 0.38;
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.scale.setScalar(0.25 + Math.sqrt(f) * 1.05);
      b.mesh.material.uniforms.fade.value = Math.max(0, 1 - f) ** 1.6;
      if (f >= 1) {
        candy.remove(b.mesh);
        b.mesh.material.dispose();
        boom.splice(i, 1);
      }
    }
  }
  function stepMonsters(dt) {
    for (const m of monsters) {
      m.t += dt;
      if (m.dead > 0) {
        m.dead -= dt;
        for (const b of m.bits) {
          b.v.y -= 11 * dt;
          b.w.addScaledVector(b.v, dt);
          const g = groundBelow(b.w.x, b.w.z, b.w.y + 0.15) + 0.06;
          if (b.w.y < g) {
            b.w.y = g;
            b.v.y *= -0.35;
            b.v.x *= 0.7;
            b.v.z *= 0.7;
            b.spin.multiplyScalar(0.6);
          }
          b.q.position.copy(m.o.worldToLocal(b.w.clone()));
          b.q.rotation.x += b.spin.x * dt;
          b.q.rotation.z += b.spin.z * dt;
        }
        if (m.dead <= 0) {
          for (const b of m.bits) {
            b.q.position.copy(b.rest);
            b.q.rotation.copy(b.rot);
          }
          m.bits = [];
          m.dead = 0;
        }
        continue;
      }
      let walk = 0;
      if (m.path && m.path.r) {
        const s = Math.sin(m.t * m.path.sp);
        m.y = m.home[1] + s * m.path.r;
        m.face = Math.cos(m.t * m.path.sp) > 0 ? 0 : Math.PI;
        walk = Math.abs(Math.cos(m.t * m.path.sp));
      }
      if (m.path && m.path.fly) {
        m.x = m.home[0] + Math.sin(m.t * 0.35) * 1.6;
        m.y = m.home[1] + Math.cos(m.t * 0.28) * 1.1;
        m.z = m.home[2] + Math.sin(m.t * 1.3) * 0.12;
      }
      if (!m.path || m.path.fly) {
        const want = Math.atan2(pl.x - m.x, pl.y - m.y);
        let da = want - m.face;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        m.face += da * Math.min(1, dt * 2.5);
      }
      const P = m.P;
      const ph = Math.sin(m.t * 6.5) * walk;
      if (P.legL) {
        P.legL.rotation.x = ph * 0.6;
        P.legR.rotation.x = -ph * 0.6;
        P.armL.rotation.x = -ph * 0.5 + Math.sin(m.t * 1.7) * 0.05;
        P.armR.rotation.x = (m.kind === 'hollowed' ? -0.55 : 0) + ph * 0.4;
        P.head.rotation.z = Math.sin(m.t * 1.1) * 0.07;
        P.head.rotation.x = Math.sin(m.t * 0.7) * 0.06;
        P.body.rotation.x = 0.06;
      } else for (let k = 0; k < 6; k++) {
        P[`t${k}`].rotation.x = Math.sin(m.t * 2 + k) * 0.28;
        P[`t${k}`].rotation.z = Math.cos(m.t * 1.7 + k * 1.3) * 0.28;
      }
    }
  }

  // ================================================================ the three looks, and the picture pipeline
  const LOOKS = {
    crunch: { rows: 200, bump: 0, bloom: 0.25, palette: true, samples: 0, candy: true },
    lamp: { rows: 400, bump: 1, bloom: 0.75, palette: false, samples: 0, candy: true },
    full: { rows: 0, bump: 1, bloom: 0.75, palette: false, samples: 4, candy: true },
  };
  const state = { look: 'lamp', mon: 'model', pitch: 'true', lamp: true, hud: true, freeze: false };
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
  // the palette look: a 32 x 32 x 32 table from any colour to the nearest of the game's 256
  const lut = new Uint8Array(32 * 32 * 32 * 4);
  for (let b = 0, o = 0; b < 32; b++) for (let g = 0; g < 32; g++) for (let r = 0; r < 32; r++, o += 4) {
    let best = 1e9;
    let bi = 1;
    const cr = r * 8.23;
    const cg = g * 8.23;
    const cb = b * 8.23;
    for (let i = 1; i < 256; i++) {
      const e = (PAL[i * 3] - cr) ** 2 * 0.3 + (PAL[i * 3 + 1] - cg) ** 2 * 0.55 + (PAL[i * 3 + 2] - cb) ** 2 * 0.15;
      if (e < best) {
        best = e;
        bi = i;
      }
    }
    lut[o] = PAL[bi * 3];
    lut[o + 1] = PAL[bi * 3 + 1];
    lut[o + 2] = PAL[bi * 3 + 2];
    lut[o + 3] = 255;
  }
  const lutTex = new THREE.Data3DTexture(lut, 32, 32, 32);
  lutTex.format = THREE.RGBAFormat;
  lutTex.magFilter = lutTex.minFilter = THREE.NearestFilter;
  lutTex.needsUpdate = true;
  const final = pass(`uniform sampler2D t, m0, m1, m2, m3; uniform sampler3D lut; uniform float bloom, pal; uniform vec2 res;
    const float B[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
    void main(){
      vec3 c = texture(t, v).rgb + (texture(m0, v).rgb * 0.5 + texture(m1, v).rgb * 0.6 + texture(m2, v).rgb * 0.7 + texture(m3, v).rgb * 0.8) * bloom;
      c = 1.0 - exp(-c * 1.55);
      c = pow(c, vec3(1.0 / 2.2));
      vec2 q = v - 0.5; c *= 1.0 - dot(q, q) * 0.55;
      if (pal > 0.5) { ivec2 p = ivec2(v * res) & 3; c += (B[p.y * 4 + p.x] / 16.0 - 0.47) * 0.055; c = texture(lut, clamp(c, 0.0, 1.0) * (31.0 / 32.0) + 0.5 / 32.0).rgb; }
      o = vec4(c, 1.0);
    }`, { t: { value: null }, m0: { value: null }, m1: { value: null }, m2: { value: null }, m3: { value: null }, lut: { value: lutTex }, bloom: { value: 0.6 }, pal: { value: 0 }, res: { value: new THREE.Vector2() } });
  const hud = $('#hud');
  const hctx = hud.getContext('2d');
  function setSize() {
    const L = LOOKS[state.look];
    const ww = innerWidth;
    const wh = innerHeight;
    vh = L.rows ? Math.min(L.rows, wh) : wh;
    vw = Math.round((vh * ww) / wh);
    renderer.setPixelRatio(1);
    renderer.setSize(vw, vh, false); // the browser scales the canvas up with hard pixel edges
    if (rt) rt.dispose();
    for (const m of mips) m.dispose();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    rt = new THREE.WebGLRenderTarget(vw, vh, { ...opt, depthBuffer: true, samples: L.samples });
    mips = [1, 2, 3, 4].map((k) => new THREE.WebGLRenderTarget(Math.max(2, vw >> k), Math.max(2, vh >> k), opt));
    camera.aspect = ww / wh;
    const hr = 200;
    hud.height = hr;
    hud.width = Math.round((hr * ww) / wh);
    pMat.uniforms.px.value = vh / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
  function setState(o) {
    const relook = o.look && o.look !== state.look;
    Object.assign(state, o);
    if (relook || !rt) setSize();
    for (const b of document.querySelectorAll('#bar button')) {
      const [k, v] = Object.entries(b.dataset)[0];
      b.setAttribute('aria-pressed', String(state[k] === v));
    }
  }
  const spriteCanvas = new Map();
  function toCanvas(s, bright) {
    const key = `${bright}`;
    let m = spriteCanvas.get(s);
    if (!m) spriteCanvas.set(s, (m = {}));
    if (m[key]) return m[key];
    const cv = document.createElement('canvas');
    cv.width = s.w;
    cv.height = s.h;
    const g = cv.getContext('2d');
    const im = g.createImageData(s.w, s.h);
    const u = new Uint32Array(im.data.buffer);
    const row = built.colormaps[0][bright];
    for (let i = 0; i < s.d.length; i++) if (s.d[i]) u[i] = row[s.d[i]];
    g.putImageData(im, 0, 0);
    return (m[key] = cv);
  }
  function hudText(str, x, y, idx, scale) {
    const css = (p) => `rgb(${PAL[p * 3]},${PAL[p * 3 + 1]},${PAL[p * 3 + 2]})`;
    for (const [o, col] of [[scale, 'rgba(0,0,0,.8)'], [0, css(idx)]]) {
      hctx.fillStyle = col;
      for (let i = 0; i < str.length; i++) {
        const gl = art.FONT_5X7[str[i].toUpperCase()] || art.FONT_5X7['?'];
        for (let cx = 0; cx < 5; cx++) for (let cy = 0; cy < 7; cy++) if (gl[cx] & (1 << cy)) hctx.fillRect(x + o + (i * 6 + cx) * scale, y + o + cy * scale, scale, scale);
      }
    }
  }
  function drawHud() {
    hctx.clearRect(0, 0, hud.width, hud.height);
    if (!state.hud) return;
    const w = hud.width;
    const f = S.weapons.thumper[pl.kick > 0.6 ? 1 : pl.kick > 0.3 ? 2 : 0];
    lightAt(pl.x, pl.y, pl.z + EYE, 0, 0, 0, lightVec);
    const lum = lightVec[0] * 0.4 + lightVec[1] * 0.4 + lightVec[2] * 0.2 + lightVec[3] * 0.4;
    const lv = clamp(Math.round(13 - lum * 22 - pl.flash * 12), 0, 13);
    const bx = Math.sin(pl.bob) * pl.amp * 5;
    const by = Math.abs(Math.cos(pl.bob)) * pl.amp * 4 + pl.land * 60 + pl.kick * 5 - clamp(pl.vz, -4, 4) * (pl.ground ? 0 : 1.2);
    hctx.drawImage(toCanvas(f, lv), Math.round(w / 2 - f.ax + bx), Math.round(214 - f.ay + Math.max(0, by)));
    hctx.drawImage(toCanvas(S.faces['0calm'], 0), 6, 169);
    hudText('86', 40, 180, c(R.gold, 13), 2);
    hudText('50', 78, 180, c(R.moss, 13), 2);
    hudText('12', w - 34, 180, c(R.gold, 13), 2);
    hctx.fillStyle = 'rgba(238,232,212,.85)';
    const cx = w >> 1;
    for (const [dx, dy] of [[-3, 0], [-2, 0], [2, 0], [3, 0], [0, -2], [0, 2], [0, -3], [0, 3]]) hctx.fillRect(cx + dx, 100 + dy, 1, 1);
  }
  function draw() {
    const L = LOOKS[state.look];
    const t = G.time.value;
    G.slagFrame.value = layerOf.slag0 + (Math.floor(t * 3) & 3);
    G.slagPulse.value = 1 + Math.sin(t * 2.3) * 0.1 + Math.sin(t * 5.1) * 0.05;
    G.bump.value = L.bump;
    G.lampOn.value = state.lamp ? 1 : 0;
    const eye = pl.z + EYE + Math.sin(pl.bob * 2) * 0.012 * pl.amp - pl.land;
    camera.position.set(pl.x, eye, pl.y);
    G.lampPos.value.set(pl.x, eye + 0.1, pl.y);
    const [ax, ay, az] = aimDir();
    G.lampDir.value.set(ax, az, ay).normalize();
    // true pitch turns the camera; the sheared version keeps it level and slides the picture, which is all a raycaster can do
    camera.rotation.set(state.pitch === 'true' ? pl.pitch + pl.kick * 0.02 : 0, pl.yaw, 0);
    camera.updateProjectionMatrix();
    if (state.pitch === 'shear') {
      camera.projectionMatrix.elements[9] = Math.tan(clamp(pl.pitch, -1.1, 1.1)) / Math.tan((camera.fov * Math.PI) / 360);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    // moving lights: muzzle flash, blasts, charges in flight, the gloamer's eye
    const dls = [];
    if (pl.flash > 0.04) dls.push([pl.x + ax * 0.5, eye + az * 0.5, pl.y + ay * 0.5, 4.5, 2.6 * pl.flash, 1.6 * pl.flash, 0.7 * pl.flash]);
    for (const f of flashes) {
      const k = 1 - f.t / f.max;
      dls.push([f.x, f.y, f.z, f.rad, f.r * k, f.g * k, f.b * k]);
    }
    for (const q of charges) dls.push([q.x, q.z, q.y, 3, 1.6, 0.8, 0.25]);
    for (const m of monsters) if (m.kind === 'gloamer' && !m.dead) dls.push([m.x + Math.sin(m.face) * 0.5, m.z + 0.6, m.y + Math.cos(m.face) * 0.5, 3.2, 0.25, 0.9, 1.3]);
    for (let i = 0; i < DL; i++) {
      const d = dls[i];
      G.dlPos.value[i].set(d ? d[0] : 0, d ? d[1] : -99, d ? d[2] : 0, d ? d[3] : 1);
      G.dlCol.value[i].set(d ? d[4] : 0, d ? d[5] : 0, d ? d[6] : 0);
    }
    for (const m of monsters) {
      const model = state.mon === 'model';
      m.o.visible = model;
      m.bb.visible = !model && !m.dead;
      m.o.position.set(m.x, m.z, m.y);
      m.o.rotation.y = m.face;
      m.bb.position.set(m.x, m.z - 0.03, m.y);
      m.bb.rotation.y = Math.atan2(pl.x - m.x, pl.y - m.y);
      setObjLight(m.mat, m.x, m.y, m.z + 0.45);
      const u = m.mat.uniforms.objLight.value;
      m.bb.material.uniforms.L.value.set(u.x + u.w * 1, u.y + u.w * 0.36, u.z + u.w * 0.07).addScalar(0.05);
    }
    for (const b of pickups) b.rotation.y = state.pitch === 'true' ? t * 1.6 : pl.yaw;
    cage.position.y = 2.7 + Math.sin(t * 0.4) * 0.35;
    cage.rotation.y = Math.sin(t * 0.5) * 0.08;
    candy.visible = L.candy;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    let src = rt;
    mips.forEach((m, k) => {
      down.uniforms.t.value = src.texture;
      down.uniforms.px.value.set(1 / src.width, 1 / src.height);
      down.uniforms.cut.value = k === 0 ? 0.55 : 0;
      fsQuad.material = down;
      renderer.setRenderTarget(m);
      renderer.render(fsScene, fsCam);
      src = m;
    });
    final.uniforms.t.value = rt.texture;
    mips.forEach((m, k) => (final.uniforms[`m${k}`].value = m.texture));
    final.uniforms.bloom.value = L.bloom;
    final.uniforms.pal.value = L.palette ? 1 : 0;
    final.uniforms.res.value.set(vw, vh);
    fsQuad.material = final;
    renderer.setRenderTarget(null);
    renderer.render(fsScene, fsCam);
    drawHud();
  }

  // ================================================================ input and loop
  const locked = () => document.pointerLockElement === canvas;
  canvas.addEventListener('pointerdown', (e) => {
    if (!locked()) {
      document.body.classList.add('playing');
      const r = canvas.requestPointerLock && canvas.requestPointerLock();
      if (r && r.catch) r.catch(() => {});
    } else if (e.button === 0) fireCharge();
  });
  document.addEventListener('pointerlockchange', () => {
    document.body.classList.toggle('playing', locked());
    keys.clear();
  });
  document.addEventListener('mousemove', (e) => {
    if (!locked()) return;
    pl.yaw -= clamp(e.movementX, -250, 250) * 0.0026;
    pl.pitch = clamp(pl.pitch - clamp(e.movementY, -250, 250) * 0.0026, -1.5, 1.5);
  });
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space' && locked()) {
      e.preventDefault();
      wantJump = 0.12;
    }
    if (e.code === 'KeyF' && locked()) fireRivet();
    if (e.code === 'KeyC') state.lamp = !state.lamp;
    if (e.code === 'Digit1') setState({ look: 'crunch' });
    if (e.code === 'Digit2') setState({ look: 'lamp' });
    if (e.code === 'Digit3') setState({ look: 'full' });
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', setSize);
  for (const b of document.querySelectorAll('#bar button')) b.addEventListener('click', () => setState({ ...b.dataset }));
  let last = performance.now();
  function advance(dt) {
    G.time.value += dt;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < n; i++) stepPlayer(dt / n);
    stepShots(dt);
    stepMonsters(dt);
    stepParticles(dt);
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.freeze) return;
    advance(dt);
    draw();
  }
  setState({});
  if (/[?&]debug\b/.test(location.search)) {
    window.__mock = { pl, state, setState, advance, draw, blast, fireCharge, fireRivet, monsters, keys, LOOKS, renderer, jump: () => (wantJump = 0.12), info: { faces: faces.length, bakeMs, lightmap: [LMW, LMH] }, size: () => [vw, vh] };
  }
  requestAnimationFrame(frame);
})();
