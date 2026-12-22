// Last Light: draws a run in 3D and prints it like a three-colour screen print. Reads the rules engine, never
// changes it.
//
// How a frame is made:
//  1. The scene is drawn once into three "plates": red = lit by a lamp, green = ambient, blue = danger light.
//     The alpha channel says what kind of thing a pixel is (see KIND).
//  2. The print pass turns each plate into dots or lines and lays the inks over each other. It finds outlines from
//     the depth buffer, so nothing is drawn twice.
// The lamp's shadows come from casting rays through the map grid on the CPU into a one-line texture (castLamp), which
// is far cheaper than shadow maps: there is only ever one pass over the scene.
(function (G) {
  'use strict';

  const TAU = Math.PI * 2;
  const KIND = { ground: 1, paper: 2, ink: 3, creature: 4, chilled: 5, frozen: 6 };

  // screen: which halftone. amb: ambient light. fog and weather: see the print shader.
  const LOOKS = {
    station: {
      ink: '#0b1020',
      ink2: '#2f7f9e',
      paper: '#e9f0ea',
      hot: '#ffd23d',
      acc: '#ff4b2e',
      screen: 0,
      amb: 0.34,
      sun: 0.45,
      fog: 0,
      weather: 0,
      dist: 40,
    },
    caves: {
      ink: '#120c1d',
      ink2: '#6a4aa8',
      paper: '#f0e6da',
      hot: '#ffb84a',
      acc: '#19e3b1',
      screen: 2,
      amb: 0.33,
      sun: 0.45,
      fog: 0.1,
      weather: 0,
      dist: 44,
    },
    fog: { ink: '#14243a', ink2: '#4f8f8c', paper: '#f3efd9', hot: '#ffc94d', acc: '#ff5a36', amb: 0.62, fog: 1, weather: 0 },
    rain: { ink: '#141a3c', ink2: '#3f62b8', paper: '#dfe9f2', hot: '#ffd84a', acc: '#ff3f6c', amb: 0.5, fog: 0.35, weather: 1 },
    snow: { ink: '#1c2749', ink2: '#7597c9', paper: '#f7fafc', hot: '#ffcf57', acc: '#ff4a3a', amb: 0.62, fog: 0.4, weather: 2 },
    dust: { ink: '#3a1420', ink2: '#c8552f', paper: '#fbe3b4', hot: '#fff3a1', acc: '#12b8b0', amb: 0.62, fog: 0.75, weather: 3 },
    clear: { ink: '#0f1330', ink2: '#5b3fa0', paper: '#efe6f5', hot: '#ffd34d', acc: '#ff5b45', amb: 0.52, fog: 0, weather: 0 },
    spores: { ink: '#0f2a26', ink2: '#5f9e3f', paper: '#f4f2c8', hot: '#ffe35c', acc: '#ff3d8b', amb: 0.58, fog: 0.45, weather: 4 },
    acid: { ink: '#1d1b2f', ink2: '#8b9a1f', paper: '#f2f7c9', hot: '#ffe96b', acc: '#ff4f9a', amb: 0.52, fog: 0.4, weather: 1 },
    ash: { ink: '#1a1618', ink2: '#8a4a4a', paper: '#eadfd6', hot: '#ffb03a', acc: '#ff3a1f', amb: 0.5, fog: 0.55, weather: 2 },
  };
  const PLANET = { screen: 1, sun: 0.75, dist: 50 };

  // What each ink puts on the plates: how much lamp light it takes, then fixed green, blue and red.
  const INKS = {
    beast: [0.5, 1.2, 0, 0],
    pale: [0.5, 1.42, 0, 0],
    red: [0, 0, 1.6, 0],
    coat: [0.2, 1.8, 0, 0],
    suit: [0.2, 2.2, 0, 0],
    visor: [0, 3.4, 0, 0],
    glow: [0, 0, 0, 2.4],
  };
  // Effects are flat colours: [red, green, blue, kind].
  const FLAT = { hot: [2.4, 0, 0, KIND.ground], acc: [0, 0, 1.6, KIND.ground], white: [0, 0, 0, KIND.paper], ink: [0, 0, 0, KIND.ink] };

  // Lighting shared by the map and the creatures.
  const LIGHT = `
    uniform vec3 lampP; uniform vec4 lampS; uniform sampler2D shade; uniform vec4 beam; uniform vec4 spots[7]; uniform float warm[7];
    float fall(float d, float r, float k) { return pow(clamp(1. - d / r, 0., 1.), k); }
    // lampS: brightness, range, how far the shadow map reaches, ambient light
    float lamp(vec3 w, vec3 n) {
      vec3 l = lampP - w; float d = length(l), h = length(l.xz), a = atan(-l.x, -l.z);
      float wall = texture2D(shade, vec2(a / 6.2831853 + .5, .5)).r * lampS.z;
      float open = smoothstep(.2, 0., h - wall - (w.y > .25 ? 1.05 : .1));
      float lit = lampS.x * max(dot(n, l / d), 0.) * fall(d, lampS.y, 1.25);
      if (beam.y > 0.) { float off = abs(atan(sin(a - beam.x), cos(a - beam.x))); lit += smoothstep(beam.z + .05, beam.z - .03, off) * fall(h, beam.y * 1.08, .35) * (w.y > 3. ? 0. : .95); }
      return lit * open;
    }`;
  const GROUND_VS = `
    varying vec3 w; varying vec2 vUv;
    void main() { vec4 p = vec4(position, 1.);
      #ifdef USE_INSTANCING
      p = instanceMatrix * p;
      #endif
      w = (modelMatrix * p).xyz; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`;
  const GROUND_FS = `
    varying vec3 w; varying vec2 vUv; uniform vec3 tone; uniform vec4 amb; uniform vec3 cutP, cutD; uniform sampler2D map; ${LIGHT}
    void main() {
      #ifdef CUT
      vec3 q = w - cutP; float t = dot(q, cutD); if (t > 1.3 && w.y > .35 && length(q - cutD * t) < 2.3) discard; // never hide the player
      #endif
      vec3 c = tone;
      #ifdef MAP
      c *= texture2D(map, vUv).rgb;
      #endif
      #ifdef FLAT
      gl_FragColor = vec4(c, 1.);
      #else
      vec3 n = normalize(cross(dFdx(w), dFdy(w)));
      vec3 p = vec3(lamp(w, n), mix(amb.y, amb.x, n.y * .5 + .5) + max(dot(n, vec3(-.534, .801, .267)), 0.) * amb.z, 0.);
      for (int i = 0; i < 7; i++) { if (spots[i].w <= 0.) continue; vec3 l = spots[i].xyz - w; float d = length(l); float s = spots[i].w * max(dot(n, l / d), 0.) * fall(d, 10., 1.4); p.r += s * warm[i]; p.b += s * (1. - warm[i]); }
      gl_FragColor = vec4(p * c, 1.);
      #endif
    }`;
  const BEAST_VS = `
    attribute float ink; attribute vec2 leg; attribute vec4 state; uniform vec4 inks[7];
    varying vec3 w, vN; varying vec4 vInk, vState;
    void main() {
      vec3 p = position; float s = state.x + leg.x; p.z += sin(s) * leg.y; p.y += max(0., cos(s)) * leg.y * .5; // the walk
      mat4 m = instanceMatrix; vec4 q = m * vec4(p, 1.); w = q.xyz; vN = normalize(mat3(m) * normal); vInk = inks[int(ink + .5)]; vState = state;
      gl_Position = projectionMatrix * viewMatrix * q; }`;
  // state: walk phase, flash (hit), 0 normal / 1 chilled / 2 frozen, glow (winding up)
  const BEAST_FS = `
    varying vec3 w, vN; varying vec4 vInk, vState; uniform vec3 key, cutP, cutD; uniform float px; ${LIGHT}
    void main() {
      if (w.y < 0.) discard;
      // Whatever stands between the camera and you turns to dots, so a crowd can't hide you.
      vec3 q = w - cutP; float t = dot(q, cutD), off = length(q - cutD * t);
      if (t > .9 && vInk.y < 1.6 && off < 1.7) { vec2 g = fract(gl_FragCoord.xy / px / 4.) - .5; if (length(g) * 2. > smoothstep(.7, 1.9, off)) discard; }
      vec3 n = normalize(vN); float shadeK = clamp(dot(n, key) * .5 + .5, 0., .98);
      vec3 p = vec3(vInk.w + lamp(w, n) * vInk.x, vInk.y, vInk.z);
      float mark = vState.z; if (vState.y > 0.) { p = vec3(0., 1.42, vInk.z); mark = 2.; } else if (vState.w > .5 && vInk.z < 1.) p.b = 1.6;
      gl_FragColor = vec4(p, 4. + mark + shadeK); }`;
  // Effects. par: density (below 1 it prints as dots), half angle of a sector, hole in the middle, spare
  const FX_VS = `
    attribute vec4 tone; attribute vec4 par; varying vec4 vT, vP; varying vec3 l;
    void main() { vT = tone; vP = par; l = position; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }`;
  const FX_FS = `
    varying vec4 vT, vP; varying vec3 l; uniform float px;
    void main() {
      if (vP.y < 3.2 && abs(atan(l.x, l.z)) > vP.y) discard;
      if (vP.z > 0. && length(l.xz) < vP.z) discard;
      if (vP.x < 1.) { vec2 g = gl_FragCoord.xy / px; g = mat2(.707, -.707, .707, .707) * g / 5.; vec2 q = fract(g) - .5; if (1. - length(q) * 1.42 < 1. - vP.x) discard; }
      gl_FragColor = vT; }`;

  const PRINT_FS = `
    varying vec2 v; uniform sampler2D tP, tD; uniform vec2 res; uniform vec4 lens; uniform float px, screen, fog, weather, time, soft, pour, hurt; uniform vec3 ink, ink2, paper, hot, acc, me; uniform mat4 inv;
    float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.), f.x), f.y); }
    float dots(vec2 p, float a, float s) { float c = cos(a), n = sin(a); p = mat2(c, -n, n, c) * p / s; vec2 q = fract(p) - .5; return clamp(1. - length(q) * 1.42, 0., 1.); }
    float lines(vec2 p, float a, float s) { float t = (p.x * sin(a) + p.y * cos(a)) / s; return 1. - abs(fract(t) - .5) * 2.; }
    vec3 wp(vec2 u, float d) { vec4 q = inv * vec4(vec3(u, d) * 2. - 1., 1.); return q.xyz / q.w; }
    // Halftone: is this tone dark enough to print here? soft blends the pattern out towards flat tone.
    float ht(float val, float cell, float w) { return smoothstep(-w - soft * .3, w + soft * .3, val - 1. + mix(cell, .5, soft)); }
    void main() {
      vec2 p = v * res / px, o = px / res; vec4 S = texture2D(tP, v); vec3 P = S.rgb; float kind = S.a;
      float d0 = texture2D(tD, v).x, dl = texture2D(tD, v - vec2(o.x, 0.)).x, dr = texture2D(tD, v + vec2(o.x, 0.)).x, dd = texture2D(tD, v - vec2(0., o.y)).x, du = texture2D(tD, v + vec2(0., o.y)).x;
      vec3 w = wp(v, d0); float d = length(w.xz - me.xz);
      // Depth is a straight line across any flat surface, so a bend in it is a crease or an outline.
      float z = lens.x * lens.y / (lens.y - d0 * (lens.y - lens.x)), bend = max(abs(dl + dr - 2. * d0), abs(dd + du - 2. * d0)) * z / (lens.x * lens.z);
      float e = smoothstep(.5, 1.1, bend); bool top = abs(w.y - wp(v + vec2(0., o.y), du).y) < .012 && abs(w.y - wp(v + vec2(o.x, 0.), dr).y) < .012;
      vec2 g = p; float wob = ns(w.xz * 1.3) * .9, cR, cG, cB;
      if (screen < .5) { cR = lines(g, .0, 4.6); cG = lines(g, .785, 4.2); cB = dots(g, .3, 5.); }
      else if (screen < 1.5) { cR = dots(g, .785, 4.4); cG = dots(g, .26, 4.6); cB = lines(g, .785, 4.); }
      else { cR = 1. - abs(fract(d * 2.1 + wob * .5) - .5) * 2.; cG = lines(g + vec2(0., wob * 7.), .4, 4.4); cB = dots(g, .3, 5.); }
      float gr = (h2(floor(p)) - .5) * .12, R = pow(clamp(P.r, 0., 4.), .72), Gg = P.g, B = P.b, hatch = lines(g, .785, 3.4);
      bool isMe = P.g > 1.6, isBeast = kind > 3.9 && !isMe; float key = (fract(kind) - .5) * 2.;
      if (weather > 1.5 && weather < 2.5 && top && kind < 1.5) { float s = smoothstep(.25, .6, ns(w.xz * .55) + .18); R = max(R, s * .5 * smoothstep(34., 4., d) + s * .16); Gg = max(Gg, s * .75); }
      vec3 c = ink; c = mix(c, ink2, ht(Gg * 1.05 + gr, cG, .16)); c = mix(c, acc, ht(B * 1.1 + gr, cB, .16) * step(.03, B));
      vec3 lit = mix(hot, paper, smoothstep(4.6, 5.2, d + (ns(w.xz * 2.) - .5) * 1.2)); lit = mix(lit, hot, step(1.7, P.r));
      if (isMe) {
        c = mix(paper, ink2, ht(clamp(.62 - key, 0., 1.) * .95, hatch, .16));
        if (P.g < 2.) c = mix(mix(ink2, paper, .12), ink, ht(clamp(.95 - key, 0., 1.), hatch, .16));
        if (P.g > 3.) c = ink;
      } else if (isBeast && P.r < 1.7) {
        float pale = step(1.36, P.g), dark = clamp(.95 - key * .75, 0., 1.);
        if (kind > 6.) c = mix(paper, ink2, ht(dark * .55, hatch, .16)); // frozen solid
        else if (kind > 5.) c = mix(mix(ink2, paper, .55 + pale * .3), ink2, ht(dark * .8, hatch, .16)); // chilled
        else { c = mix(ink, mix(ink2, paper, .5), pale * ht(1.08 - dark, hatch, .16)); c = mix(c, lit, ht(R * 1.25 - .28 + gr, cR, .16)); }
      } else c = mix(c, lit, ht(R + gr, cR, .16) * step(.02, R));
      float far = max(0., d - 5.), vis = exp(-fog * far * .075);
      vec3 el = R > .3 ? ink : mix(ink, ink2, .95); float ea = R > .3 ? .95 : .7 * vis;
      if (isBeast) { el = mix(mix(ink2, paper, .35), paper, step(.04, P.r)); ea = .95 * vis + .05; } if (isMe) { el = ink; ea = 1.; }
      if (kind > 1.5 && kind < 3.5) { c = kind < 2.5 ? paper : ink; el = ink; ea = .9; }
      c = mix(c, el, e * ea);
      if (P.b > 1.) c = acc;
      if (fog > 0.) { float f = 1. - exp(-fog * max(0., d - 6.) * .055 * (.65 + .8 * ns(w.xz * .11 + time * .05))); f *= .92; float fc = ht(f + gr, dots(g, .785, 5.2), .14); if (P.b > 1.) fc *= smoothstep(.55, 1., f); c = mix(c, mix(ink2, paper, .42), fc); }
      if (weather > .5 && weather < 1.5) { vec2 q = p * vec2(1., .12) + vec2(p.y * .22, time * 60.); vec2 i = floor(q / vec2(5., 9.)); float s = step(.955 - pour * .05, h2(i)) * step(abs(fract(q.x / 5.) - .5), .13 + pour * .1); c = mix(c, mix(paper, acc, step(.5, pour)), s * .85); if (top) c = mix(c, paper, step(.9975, h2(floor(w.xz * 3.) + floor(time * 6.))) * step(d, 20.)); }
      if (weather > 1.5 && weather < 2.5) for (float k = 0.; k < 3.; k++) { float s = 15. + k * 11.; vec2 q = p / s + vec2(time * .25 * (k + 1.) + sin(time + k) * .1, time * (.5 + k * .2)); vec2 i = floor(q), f = fract(q) - .5; f -= (vec2(h2(i + k), h2(i + 7. + k)) - .5) * .6; c = mix(c, paper, step(length(f) * s, 1.1 + k * .75) * step(.45, h2(i + 3. * k))); }
      if (weather > 2.5 && weather < 3.5) { vec2 q = vec2(p.x * .06 - time * 9., p.y + p.x * .16); vec2 i = floor(q / vec2(4., 3.2)); c = mix(c, mix(paper, ink2, step(.5, h2(i + 3.)) * .7), step(.86, h2(i)) * step(abs(fract(q.y / 3.2) - .5), .24) * .9); }
      if (weather > 3.5) for (float k = 0.; k < 2.; k++) { float s = 34. + k * 26.; vec2 q = p / s + vec2(sin(time * .3 + k) * .3, -time * .12 * (k + 1.)); vec2 i = floor(q), f = fract(q) - .5; f -= (vec2(h2(i + k), h2(i + 7. + k)) - .5) * .6; float l = length(f) * s, on = step(.5, h2(i + 3. * k)); c = mix(c, acc, on * step(l, 2. + k * 1.6)); c = mix(c, acc, on * step(abs(l - 5. - k * 2.6), .45) * .8); }
      c = mix(c, ink, step(.985, h2(floor(p * .8) + 3.)) * .35 * (1. - soft)); // specks, as in a cheap print
      float edge = length((v - .5) * vec2(1., .86)) * 1.35; c = mix(c, ink, ht(smoothstep(.55, 1.05, edge) * .8 + gr, lines(g, .785, 4.6), .16));
      if (hurt > 0.) c = mix(c, acc, ht(smoothstep(.5, 1., edge) * hurt * 1.3, dots(g, .785, 6.), .16));
      gl_FragColor = vec4(c, 1.); }`;

  /** Textures are drawn in code, so there are no image files to load. White takes ink, black doesn't. */
  function paintTextures(T) {
    const rnd = (s) => () => ((s = (s * 16807 + 11) % 2147483647) & 0xffff) / 65536;
    const tex = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new T.CanvasTexture(c);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    const fill = (g, c, x, y, w, h) => {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    };
    return {
      wall: tex(128, 256, (g, w, h) => {
        fill(g, '#fff', 0, 0, w, h);
        for (const [x, y, a, b] of [
          [0, 0, 5, h],
          [0, 70, w, 5],
          [0, 196, w, 6],
        ])
          fill(g, '#6b6b6b', x, y, a, b);
        for (let i = 0; i < 5; i++) fill(g, '#888', 28, 212 + i * 8, 74, 3);
        fill(g, '#bbb', 18, 90, 92, 92);
        fill(g, '#fff', 23, 95, 82, 82);
        for (const [x, y] of [
          [29, 101],
          [95, 101],
          [29, 167],
          [95, 167],
        ])
          fill(g, '#555', x, y, 5, 5);
      }),
      deck: tex(512, 512, (g, w) => {
        const R = rnd(4);
        const c = w / 5;
        for (let y = 0; y < 5; y++) {
          for (let x = 0; x < 5; x++) {
            const k = R();
            fill(g, k < 0.25 ? '#cfcfcf' : k < 0.4 ? '#b4b4b4' : '#f4f4f4', x * c, y * c, c, c);
            if (k > 0.82) for (let i = 0; i < 7; i++) fill(g, '#777', x * c + 14, y * c + 14 + i * 11, c - 28, 5);
          }
        }
        for (let i = 0; i <= 5; i++) {
          fill(g, '#6a6a6a', i * c - 2, 0, 4, w);
          fill(g, '#6a6a6a', 0, i * c - 2, w, 4);
        }
      }),
      soil: tex(1024, 1024, (g, w) => {
        fill(g, '#efefef', 0, 0, w, w);
        const R = rnd(9);
        for (let i = 0; i < 90; i++) {
          const x = R() * w;
          const y = R() * w;
          const q = 30 + R() * 110;
          g.fillStyle = `rgba(150,150,150,${0.1 + R() * 0.14})`;
          for (const [a, b] of [
            [0, 0],
            [w, 0],
            [-w, 0],
            [0, w],
            [0, -w],
          ]) {
            g.beginPath();
            g.ellipse(x + a, y + b, q, q * 0.45, 0.4, 0, 7);
            g.fill();
          }
        }
        g.strokeStyle = '#9a9a9a';
        g.lineCap = 'round';
        for (let i = 0; i < 260; i++) {
          const x = 20 + R() * (w - 90);
          const y = 20 + R() * (w - 60);
          g.lineWidth = 2 + R() * 3;
          g.beginPath();
          g.moveTo(x, y);
          g.quadraticCurveTo(x + 22, y - 8 + R() * 6, x + 30 + R() * 34, y + R() * 8);
          g.stroke();
        }
        for (let i = 0; i < 420; i++) fill(g, '#777', R() * w, R() * w, 3 + R() * 5, 3 + R() * 3);
      }),
      stone: tex(256, 256, (g, w) => {
        fill(g, '#eee', 0, 0, w, w);
        const R = rnd(2);
        for (let y = 0; y < 4; y++) {
          fill(g, '#777', 0, y * 64 - 3, w, 6);
          for (let x = 0; x < 3; x++) fill(g, '#777', (y % 2 ? 64 : 0) + x * 128 - 3, y * 64, 6, 64);
        }
        for (let i = 0; i < 50; i++) fill(g, '#aaa', R() * w, R() * w, 5 + R() * 12, 3);
      }),
      glyph: tex(256, 512, (g, w, h) => {
        fill(g, '#e8e8e8', 0, 0, w, h);
        g.strokeStyle = '#6c6c6c';
        g.lineWidth = 8;
        g.strokeRect(18, 18, w - 36, h - 36);
        const R = rnd(31);
        for (let y = 0; y < 5; y++) {
          for (let x = 0; x < 2; x++) {
            const a = 70 + x * 116;
            const b = 80 + y * 88;
            g.beginPath();
            if (R() < 0.5) g.arc(a, b, 25, R() * 6, R() * 6 + 3.6);
            else {
              g.moveTo(a - 25, b - 25);
              g.lineTo(a + 25, b - 25);
              g.lineTo(a + 25, b + 25);
            }
            g.moveTo(a, b + (R() < 0.5 ? 0 : 26));
            g.lineTo(a + 28 * (R() < 0.5 ? 1 : -1), b);
            g.stroke();
          }
        }
      }),
      stars: tex(256, 256, (g, w) => {
        fill(g, '#000', 0, 0, w, w);
        const R = rnd(8);
        for (let i = 0; i < 26; i++) {
          const s = R() < 0.25 ? 16 : 8;
          fill(g, '#f00', R() * w, R() * w, s, s);
        }
      }),
      hazard: tex(64, 64, (g, w) => {
        fill(g, '#fff', 0, 0, w, w);
        g.fillStyle = '#2a2a2a';
        for (const o of [-64, 0, 64]) {
          g.beginPath();
          g.moveTo(o, 64);
          g.lineTo(o + 32, 64);
          g.lineTo(o + 96, 0);
          g.lineTo(o + 64, 0);
          g.fill();
        }
      }),
    };
  }

  function View(canvas) {
    const T = G.THREE;
    const shapes = G.LastLightShapes.Shapes(T);
    const r = new T.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: /[?&]debug/.test(location.search),
    });
    r.autoClear = true;
    r.info.autoReset = false;
    const scene = new T.Scene();
    scene.matrixWorldAutoUpdate = false;
    const cam = new T.PerspectiveCamera(30, 16 / 9, 6, 130);
    const plates = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    plates.depthTexture = new T.DepthTexture(4, 4);
    plates.depthTexture.type = T.UnsignedIntType;

    // ================================================================ lights and materials
    const RAYS = 1024;
    const REACH = 26; // metres the shadow map covers
    const shadeData = new Uint8Array(RAYS).fill(255);
    const shade = new T.DataTexture(shadeData, RAYS, 1, T.RedFormat);
    shade.wrapS = T.RepeatWrapping;
    shade.unpackAlignment = 1;
    const share = {
      lampP: { value: new T.Vector3() },
      lampS: { value: new T.Vector4(1.7, 17, REACH, 0) },
      shade: { value: shade },
      beam: { value: new T.Vector4() },
      spots: { value: Array.from({ length: 7 }, () => new T.Vector4()) },
      warm: { value: new Array(7).fill(0) },
      amb: { value: new T.Vector4() },
      cutP: { value: new T.Vector3() },
      cutD: { value: new T.Vector3(0, 1, 0) },
      key: { value: new T.Vector3() },
      px: { value: 1 },
    };
    const tex = paintTextures(T);
    /** tone: how much of each plate it takes up. */
    const ground = (a, b, c, map, defines = { CUT: 1 }) =>
      new T.ShaderMaterial({
        vertexShader: GROUND_VS,
        fragmentShader: GROUND_FS,
        defines: map ? { ...defines, MAP: 1 } : defines,
        uniforms: { ...share, tone: { value: new T.Vector3(a, b, c) }, map: { value: map || null } },
      });
    const mats = {
      wall: ground(1, 0.95, 1, tex.wall),
      cap: ground(0.1, 0.24, 0.25),
      metal: ground(0.8, 0.7, 0.9),
      dark: ground(0.35, 0.3, 0.6),
      crate: ground(0.95, 0.9, 0.9, tex.hazard),
      rock: ground(0.95, 0.85, 1),
      column: ground(0.9, 0.9, 1),
      stone: ground(1, 0.95, 1, tex.stone),
      alien: ground(0.85, 0.75, 1, tex.glyph),
      soil: ground(1, 0.62, 0.9, tex.soil, {}),
      deck: ground(1, 0.72, 0.9, tex.deck, {}),
      red: ground(0, 0, 1.6, null, { FLAT: 1 }),
      stars: ground(1, 1, 1, tex.stars, { FLAT: 1 }),
    };
    const beastMat = new T.ShaderMaterial({
      vertexShader: BEAST_VS,
      fragmentShader: BEAST_FS,
      uniforms: { ...share, inks: { value: Object.values(INKS).map((q) => new T.Vector4(...q)) } },
    });

    // ================================================================ the map
    let S = null;
    let world = null;
    let kind = '';
    let look = null;
    let U = 1.6;
    let P = 8; // size of one map piece in metres
    const still = new T.Group();
    scene.add(still);
    const floor = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mats.soil);
    floor.frustumCulled = false;
    scene.add(floor);
    const pieces = new Map(); // what stands on each map piece, worked out once
    const batches = new Map(); // one instanced mesh per shape and material
    let lamps = []; // glowing things nearby
    const M4 = new T.Matrix4();
    const Q = new T.Quaternion();
    const Eu = new T.Euler();
    const V = new T.Vector3();
    const Sc = new T.Vector3();

    /** List everything standing on piece (i, j) as { 'shape|material': [16 numbers per copy] }. */
    function furnish(i, j) {
      const rec = world.piece(i, j);
      const t = rec.tile;
      const n = t.name;
      const lists = {};
      const glows = [];
      const put = (g, m, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => {
        const key = `${g}|${m}`;
        M4.compose(V.set(x, y, z), Q.setFromEuler(Eu.set(rx, ry, rz)), Sc.set(sx, sy, sz));
        (lists[key] = lists[key] || []).push(...M4.elements);
      };
      const { hash: h, code, N } = world;
      const X = i * P;
      const Z = j * P;
      const cx = X + P / 2;
      const cz = Z + P / 2;
      const a = h(i, j, 1);
      const b = h(i, j, 2);
      const ry = (t.rot * -Math.PI) / 2;
      const co = Math.cos(ry);
      const si = Math.sin(ry);
      const tech = kind === 'caves' && /^(wall|wallProps|door|corner|cornerDoor|cornerDoor2|inner|lab)$/.test(n);
      const built = kind === 'station' || tech;
      const isLand = t.id === world.landId;
      if (isLand) landmark(n, cx, cz, put, glows, `${i},${j}`);

      for (let q = 0; q < N; q++) {
        for (let p = 0; p < N; p++) {
          const gx = i * N + p;
          const gz = j * N + q;
          const c = code(gx, gz);
          if (c === 0) continue;
          const x = X + (p + 0.5) * U;
          const z = Z + (q + 0.5) * U;
          const e = h(gx, gz, 3);
          const f = h(gx, gz, 4);
          const wall = (u, v) => code(gx + u, gz + v) === 1;
          if (c === 3) {
            // A hole in the hull, with torn edges.
            put('plane', 'stars', x, 0.03, z, U * 1.04, 1, U * 1.04);
            [
              [1, 0],
              [0, 1],
              [-1, 0],
              [0, -1],
            ].forEach(([u, v], k) => {
              if (code(gx + u, gz + v) === 3) return;
              for (let w = 0; w < 3; w++)
                put(
                  'box',
                  'metal',
                  x + u * 0.8 + v * (w - 1) * 0.55,
                  0,
                  z + v * 0.8 + u * (w - 1) * 0.55,
                  0.16 + h(p + w, q + k, 8) * 0.4,
                  0.15 + h(p, q + w, k) * 0.6,
                  0.5,
                  (k * Math.PI) / 2 + (h(p, w, 7) - 0.5),
                  0.5,
                );
            });
          } else if (c === 2) {
            if (n === 'racks') {
              put('box', 'dark', x, 0, z, 1.1, 2.3, 0.8, ry);
              put('box', e < 0.4 ? 'red' : 'metal', x, 1.4, z, 1.16, 0.09, 0.86, ry);
            } else if (built) {
              const s = 0.9 + e * 0.5;
              put('box', 'crate', x, 0, z, s, s * 0.85, s, (f - 0.5) * 0.9);
              if (f > 0.6) put('box', 'metal', x + 0.1, s * 0.85, z, 0.6, 0.5, 0.6, e * 3);
            } else if (kind === 'caves') {
              put('cone', 'column', x, 0, z, 1.3, 1.6 + e * 1.4, 1.3, e * 6);
              put('cone', 'column', x + 0.6, 0, z + 0.4, 0.7, 0.9 + f, 0.7, f * 6);
            } else put(`rock${(e * 3) | 0}`, 'rock', x, 0.1, z, 1.2 + f * 0.5, 1 + e * 0.4, 1.2 + e * 0.5, f * 6);
          } else if (isLand) continue;
          else if (built) put('box', 'wall', x, 0, z, U, 3.2, U);
          else if (n === 'pylon') {
            put('obelisk', 'alien', x, -0.3, z, 1.7, 4.8, 1.7, 0.78 + (e - 0.5), 0, 0.12);
            put('ring', 'red', x, 2.2, z, 1.9, 1.9, 1.9, 0, Math.PI / 2 + 0.12);
            glows.push({ x, y: 2.4, z: z + 0.9, k: 0.8 });
          } else if (kind === 'caves') {
            const s = 1.95 + e * 0.75;
            put('hex', 'column', x + (f - 0.5) * 0.5, -0.2, z + (e - 0.5) * 0.5, s, 3.4 + e * 1.7, s, f * 3, (e - 0.5) * 0.14, (f - 0.5) * 0.14);
          } else if (/^ruin/.test(n)) {
            const k = 1.1 + Math.floor(e * 4) * 0.75;
            put('box', 'stone', x, 0, z, wall(-1, 0) || wall(1, 0) ? U : 1.05, k, wall(0, -1) || wall(0, 1) ? U : 1.05);
            if (f > 0.55) put('box', 'stone', x + (f - 0.75), k, z, 0.75, 0.5, 0.9, f * 0.6);
            if (f < 0.2) put('rock1', 'stone', x + 1.1, 0.1, z + 0.7, 0.8, 0.6, 0.8, e * 5);
          } else if (n === 'ribs') {
            put('rock1', 'stone', x, 0, z, 0.9, 0.5, 0.9, e * 6);
            if (!wall(1, 0) && wall(-2, 0)) put('rib', 'stone', x - U, 0, z, 4.6, 9 + e * 2.4, 6, 0, (e - 0.5) * 0.3);
            else if (wall(0, -2) && !wall(0, 1)) put('rib', 'stone', x, 0, z - U, 4.6, 9 + e * 2.4, 6, Math.PI / 2);
          } else if (n === 'grove') {
            const k = 3.2 + e * 1.6;
            put('cyl', 'dark', x, 0, z, 0.55, k, 0.55, 0, (f - 0.5) * 0.2);
            put('dome', 'rock', x, k - 0.25, z, 4.4 + f, 2.2, 4.4 + f, e * 6);
            put('cyl', 'red', x, k - 0.4, z, 1.6, 0.16, 1.6);
          } else if (n === 'pillars') {
            put('box', 'stone', x, 0, z, 1.5, 0.35, 1.5);
            put('cyl', 'stone', x, 0.35, z, 1, 1.6 + e * 3.6, 1);
            if (e > 0.6) put('box', 'stone', x, 1.95 + e * 3.6, z, 1.5, 0.4, 1.5);
          } else if (/^mesa/.test(n)) {
            const s = 1.85 + e * 0.2;
            put('hex', 'column', x + (f - 0.5) * 0.2, 0, z + (e - 0.5) * 0.2, s, 2.6 + Math.floor(e * 5) * 0.62, s, 0.52);
          } else {
            const s = 2.1 + e * 0.9;
            put(`rock${(f * 3) | 0}`, 'rock', x, 0.4, z, s, s * (0.9 + f * 0.6), s, e * 6);
          }
        }
      }

      // Dressing: nothing here gets in anyone's way.
      const scatter = (count, m, lo, hi) => {
        for (let k = 0; k < count; k++) {
          const s = lo + h(i, j, 60 + k) * (hi - lo);
          put(`rock${k % 3}`, m, X + h(i, j, 40 + k) * P, 0, Z + h(i, j, 50 + k) * P, s, s * 0.7, s, k);
        }
      };
      if (kind === 'planet') scatter(5, 'rock', 0.16, 0.48);
      if (kind === 'caves' && /cave|stalag|bay|nook|edge|rubble/.test(n)) scatter(3, 'rock', 0.2, 0.6);
      if (kind === 'caves' && n === 'edgeTech') {
        const at = (u, y, v) => [cx + co * u + si * v, y, cz - si * u + co * v];
        put('box', 'alien', ...at(0, 0, -2.6), 3, 3.4, 1.5, ry);
        put('box', 'red', ...at(0, 1.5, -1.8), 2, 0.22, 0.12, ry);
        put('box', 'red', ...at(0, 0.7, -1.8), 0.24, 1.7, 0.12, ry);
        for (const u of [-2.3, 2.3]) put('cyl', 'metal', ...at(u, 0, -1.9), 0.6, 4.4, 0.6, 0, 0.12);
        const [x, y, z] = at(0, 2, -0.9);
        glows.push({ x, y, z, k: 1 });
      }
      if (kind === 'station') {
        const k0 = P / 8;
        if (a < 0.6 && /hall|bend|tee|cross|door|floor|column|breach|racks|crates|wall/.test(n)) {
          const o = (b - 0.5) * 4;
          const along = a < 0.3;
          for (let k = 0; k < (a < 0.2 ? 3 : 1); k++)
            put(
              'cyl',
              k ? 'metal' : 'dark',
              along ? X - 0.1 : cx + o + k * 0.5,
              3.35 + k * 0.1,
              along ? cz + o + k * 0.5 : Z - 0.1,
              0.34 - k * 0.1,
              P + 0.2,
              0.34 - k * 0.1,
              0,
              along ? 0 : Math.PI / 2,
              along ? -Math.PI / 2 : 0,
            );
        }
        if (/^door|cornerDoor$/.test(n)) {
          const ox = -si * 3.2 * k0;
          const oz = -co * 3.2 * k0;
          for (const k of [-1, 1]) put('box', 'crate', cx + ox + co * k * 2.15 * k0, 0, cz + oz - si * k * 2.15 * k0, 0.55, 3, 1.1, ry);
          put('box', 'metal', cx + ox, 3, cz + oz, 4.9 * k0, 0.5, 1.1, ry);
          put('box', 'red', cx + ox + si * 0.6, 2.75, cz + oz + co * 0.6, 1.3, 0.2, 0.14, ry);
          glows.push({ x: cx + ox + si * 1.3, y: 2.4, z: cz + oz + co * 1.3, k: 0.9 });
        }
        if (b < 0.3 && /hall|floor|wall/.test(n))
          for (let k = 0; k < 5; k++)
            put(
              'box',
              'metal',
              cx + (h(i, j, 20 + k) - 0.5) * 3.8,
              0,
              cz + (h(i, j, 30 + k) - 0.5) * 3.8,
              0.2 + h(i, k, 5) * 0.8,
              0.07,
              0.15 + h(k, j, 6) * 0.35,
              a * 9 + k,
              0.1,
            );
        if (n === 'solid' && !rec.cut) {
          // Machinery on the roof, so solid blocks aren't blank from above.
          for (let k = 0; k < 2 + ((a * 3) | 0); k++) {
            const q = h(i, j, 80 + k);
            const w = h(i, j, 90 + k);
            put('box', k % 2 ? 'dark' : 'metal', X + 1 + q * (P - 2), 3.2, Z + 1 + w * (P - 2), 0.8 + q * 2.4, 0.25 + w * 0.7, 0.8 + w * 2.2);
          }
          if (b > 0.7) {
            put('cyl', 'dark', cx, 3.2, cz, 3, 0.5, 3);
            put('ring', 'metal', cx, 3.75, cz, 2.6, 2.6, 2, 0, Math.PI / 2);
          }
        }
      }
      return { lists, glows };
    }
    function landmark(n, cx, cz, put, glows, key) {
      glows.push({ x: cx, y: 3.2, z: cz, k: 1.5, key });
      if (n === 'reactor') {
        put('cyl', 'metal', cx, 0, cz, 4.9, 0.7, 4.9);
        put('cyl', 'dark', cx, 0.7, cz, 2.8, 3.4, 2.8);
        for (const y of [1.2, 2.1, 3]) put('cyl', 'red', cx, y, cz, 2.94, 0.28, 2.94);
        put('cyl', 'metal', cx, 4.1, cz, 3.8, 0.5, 3.8);
        for (let k = 0; k < 6; k++) {
          const q = (k * Math.PI) / 3;
          put('box', 'metal', cx + Math.cos(q) * 2.1, 0.5, cz + Math.sin(q) * 2.1, 0.4, 3.9, 0.4, -q);
        }
      } else if (n === 'engine') {
        put('hex', 'column', cx, 0, cz, 4.6, 0.8, 4.6, 0.3);
        put('ring', 'metal', cx, 2.9, cz, 6.4, 6.4, 9, 0.7);
        put('ring', 'red', cx, 2.9, cz, 5.3, 5.3, 4, 0.7);
        put('ball', 'red', cx, 2.9, cz, 1.5, 1.5, 1.5);
        put('ring', 'metal', cx, 2.9, cz, 3.6, 3.6, 5, 2.2, 0.5);
      } else {
        put('box', 'stone', cx, 0, cz, 4.4, 0.45, 3.4, 0.25);
        put('box', 'alien', cx, 0.4, cz, 2.3, 8.6, 0.9, 0.25, 0, 0.05);
        put('box', 'red', cx + 0.12, 5.6, cz + 0.42, 0.9, 0.9, 0.2, 0.25, 0, 0.05);
      }
    }

    /** Gather the pieces the camera can see into the instanced meshes. Runs when you cross into a new piece. */
    let gathered = '';
    const eye = { x: 0, z: 0 };
    function gather(force) {
      const mx = Math.floor(eye.x / P);
      const mz = Math.floor(eye.z / P);
      const key = `${mx},${mz},${view.dist.toFixed(0)},${cam.aspect.toFixed(2)}`;
      if (!force && key === gathered) return;
      gathered = key;
      const half = Math.tan((cam.fov * Math.PI) / 360) * view.dist;
      const side = half * cam.aspect * 1.25 + P;
      const deep = half / Math.sin(view.tilt);
      const n = Math.min(9, Math.ceil(Math.hypot(side, deep * 1.6 + P) / P));
      const s = Math.sin(view.yaw);
      const c = Math.cos(view.yaw);
      const sums = new Map();
      lamps = [];
      for (let j = mz - n; j <= mz + n; j++) {
        for (let i = mx - n; i <= mx + n; i++) {
          const dx = (i + 0.5) * P - eye.x;
          const dz = (j + 0.5) * P - eye.z;
          const across = dx * c - dz * s;
          const away = -(dx * s + dz * c);
          if (Math.abs(across) > side + (away > 0 ? away * 0.3 : 0) || away > deep * 1.7 + P * 1.2 || away < -deep - P * 1.3) continue;
          const id = i * 65536 + j;
          let q = pieces.get(id);
          if (!q) pieces.set(id, (q = furnish(i, j)));
          for (const k in q.lists) {
            const list = sums.get(k);
            if (list) list.push(q.lists[k]);
            else sums.set(k, [q.lists[k]]);
          }
          lamps.push(...q.glows);
        }
      }
      if (pieces.size > 900)
        for (const id of pieces.keys()) {
          pieces.delete(id);
          if (pieces.size < 600) break;
        }
      for (const b of batches.values()) b.count = 0;
      for (const [k, lists] of sums) {
        const total = lists.reduce((a, l) => a + l.length, 0) / 16;
        let b = batches.get(k);
        if (!b || b.instanceMatrix.count < total) {
          if (b) {
            still.remove(b);
            b.dispose();
          }
          const [g, m] = k.split('|');
          const mat = g === 'box' && m === 'wall' ? [mats.wall, mats.wall, mats.cap, mats.cap, mats.wall, mats.wall] : mats[m];
          b = new T.InstancedMesh(shapes.geo[g], mat, Math.ceil(total * 1.4) + 8);
          b.instanceMatrix.setUsage(T.DynamicDrawUsage);
          b.frustumCulled = false;
          batches.set(k, b);
          still.add(b);
        }
        let o = 0;
        for (const l of lists) {
          b.instanceMatrix.array.set(l, o);
          o += l.length;
        }
        b.count = total;
        b.instanceMatrix.updateRange.count = o;
        b.instanceMatrix.needsUpdate = true;
      }
      // One big floor that slides along underfoot, its texture fixed to the ground.
      const size = (n * 2 + 1) * P;
      const x0 = (mx - n) * P;
      const z0 = (mz - n) * P;
      const per = kind === 'station' ? P : 24;
      const uv = floor.geometry.attributes.uv;
      const off = (q) => ((q % per) + per) % per;
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].forEach(([a, b], i) => uv.setXY(i, (off(x0) + a * size) / per, -(off(z0) + b * size) / per));
      uv.needsUpdate = true;
      floor.scale.set(size, 1, size);
      floor.position.set(x0 + size / 2, 0, z0 + size / 2);
      scene.updateMatrixWorld(true);
    }

    /** Cast rays from the lamp through the map and note how far each gets. */
    function castLamp(lx, lz) {
      const { code } = world;
      for (let i = 0; i < RAYS; i++) {
        const a = ((i + 0.5) / RAYS - 0.5) * TAU;
        const dx = Math.sin(a);
        const dz = Math.cos(a);
        let x = Math.floor(lx / U);
        let z = Math.floor(lz / U);
        const sx = dx > 0 ? 1 : -1;
        const sz = dz > 0 ? 1 : -1;
        const tx = Math.abs(U / dx);
        const tz = Math.abs(U / dz);
        let nx = Math.abs(((dx > 0 ? x + 1 : x) * U - lx) / dx);
        let nz = Math.abs(((dz > 0 ? z + 1 : z) * U - lz) / dz);
        let d = 0;
        while (d < REACH) {
          if (nx < nz) {
            d = nx;
            nx += tx;
            x += sx;
          } else {
            d = nz;
            nz += tz;
            z += sz;
          }
          if (code(x, z) === 1) break;
        }
        shadeData[i] = Math.min(255, (d / REACH) * 255);
      }
      shade.needsUpdate = true;
    }

    // ================================================================ creatures
    const herds = new Map();
    const HERD = 200;
    const names = Object.keys(INKS);
    function herd(k) {
      let m = herds.get(k);
      if (m) return m;
      const g = shapes.bake(k, names, k === 'keeper' ? 1.22 : 1.12);
      m = new T.InstancedMesh(g, beastMat, k === 'keeper' ? 4 : HERD);
      m.state = new T.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 4), 4);
      g.setAttribute('state', m.state);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.state.setUsage(T.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.matrixAutoUpdate = false;
      scene.add(m);
      herds.set(k, m);
      return m;
    }
    const UP = new T.Vector3(0, 1, 0);
    function pose(k, x, y, z, ry, scale, phase, flash, cold, glow, lean = 0) {
      const m = herd(k);
      if (m.count >= m.instanceMatrix.count) return;
      M4.compose(V.set(x, y, z), lean ? Q.setFromEuler(Eu.set(lean, ry, 0, 'YXZ')) : Q.setFromAxisAngle(UP, ry), Sc.setScalar(scale));
      m.setMatrixAt(m.count, M4);
      m.state.setXYZW(m.count, phase, flash, cold, glow);
      m.count += 1;
    }

    // ================================================================ effects
    const sawShape = new T.Shape();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * TAU;
      const q = i % 2 ? 0.34 : 0.5;
      sawShape[i ? 'lineTo' : 'moveTo'](Math.cos(a + (i % 2 ? 0.12 : 0)) * q, Math.sin(a + (i % 2 ? 0.12 : 0)) * q);
    }
    const fxGeo = {
      disc: new T.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
      quad: new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5),
      box: new T.BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
      ball: new T.IcosahedronGeometry(0.5, 1),
      gem: new T.OctahedronGeometry(0.5, 0),
      cone: new T.ConeGeometry(0.5, 1, 6),
      saw: new T.ExtrudeGeometry(sawShape, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2),
      ring: new T.TorusGeometry(0.5, 0.09, 4, 16),
    };
    const fxMesh = {};
    const fxLayer = (name, geo, cap, ground2, blend) => {
      const m = new T.InstancedMesh(
        geo.clone(),
        new T.ShaderMaterial({
          vertexShader: FX_VS,
          fragmentShader: FX_FS,
          uniforms: { px: share.px },
          side: T.DoubleSide,
          transparent: !!ground2,
          depthWrite: !ground2,
          ...blend,
        }),
        cap,
      );
      m.tone = new T.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      m.par = new T.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      m.geometry.setAttribute('tone', m.tone);
      m.geometry.setAttribute('par', m.par);
      for (const q of [m.tone, m.par, m.instanceMatrix]) q.setUsage(T.DynamicDrawUsage);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.renderOrder = ground2 || 0;
      m.count = 0;
      if (ground2) m.material.blending = T.CustomBlending;
      scene.add(m);
      fxMesh[name] = m;
    };
    // Flat things on the ground replace what is under them, but leave its depth alone.
    const over = { blendSrc: T.OneFactor, blendDst: T.ZeroFactor };
    fxLayer('dark', fxGeo.disc, 160, 1, { blendSrc: T.ZeroFactor, blendDst: T.SrcColorFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });
    fxLayer('disc', fxGeo.disc, 420, 2, over);
    fxLayer('quad', fxGeo.quad, 60, 2, over);
    for (const [k, cap] of [
      ['box', 420],
      ['ball', 260],
      ['gem', 420],
      ['cone', 120],
      ['saw', 60],
      ['ring', 60],
    ])
      fxLayer(k, fxGeo[k], cap);
    const A = new T.Vector3();
    const FWD = new T.Vector3(0, 0, 1);
    function stamp(name, q, sx, sy, sz, x, y, z, tone, dens = 1, arc = 9, hole = 0) {
      const m = fxMesh[name];
      if (m.count >= m.instanceMatrix.count) return;
      M4.compose(V.set(x, y, z), q, Sc.set(sx, sy, sz));
      m.setMatrixAt(m.count, M4);
      m.tone.setXYZW(m.count, tone[0], tone[1], tone[2], tone[3]);
      m.par.setXYZW(m.count, dens, arc, hole, 0);
      m.count += 1;
    }
    const spin = (ry, rx = 0, rz = 0) => Q.setFromEuler(Eu.set(rx, ry, rz, 'YXZ'));
    const disc = (x, z, rad, tone, { dens = 1, arc = 9, hole = 0, a = 0, y = 0.06 } = {}) =>
      stamp('disc', spin(a), rad, 1, rad, x, y, z, tone, dens, arc, hole);
    const rim = (x, z, rad, tone, width = 0.12, o = {}) => disc(x, z, rad, tone, { hole: Math.max(0.01, 1 - width / rad), ...o });
    /** A bar from one point to another. */
    function bar(x0, y0, z0, x1, y1, z1, w, tone, h = w) {
      A.set(x1 - x0, y1 - y0, z1 - z0);
      const l = A.length();
      if (l < 0.01) return;
      stamp('box', Q.setFromUnitVectors(FWD, A.divideScalar(l)), w, h, l, x0, y0, z0, tone);
    }
    const fxRand = (a, b) => {
      const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
      return q - Math.floor(q);
    };
    /** Bits thrown out from a point. k runs from 0 to 1 over their flight. */
    function chunks(x, z, k, n, far, size, tone, seed, name = 'ball') {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + fxRand(seed, i) * 1.2;
        const d = far * (0.4 + 0.6 * fxRand(i, seed)) * Math.sqrt(k);
        const s = size * (0.6 + 0.7 * fxRand(seed + 1, i)) * (1 - k);
        stamp(
          name,
          spin(a * 3 + k * 6, k * 7),
          s,
          s,
          s,
          x + Math.sin(a) * d,
          0.3 + Math.sin(Math.min(1, k * 1.1) * Math.PI) * far * 0.45,
          z + Math.cos(a) * d,
          tone,
        );
      }
    }

    function drawEffects(time) {
      const p = S.player;
      const { hot, acc, white, ink } = FLAT;
      const near = (q, m = 34) => Math.abs(q.x - p.x) < m && Math.abs(q.z - p.z) < m;
      const beat = 0.5 + 0.5 * Math.sin(time * 9);

      // ---------------- on the ground
      const g = S.goal;
      if (g && near(g, 50)) {
        rim(g.x, g.z, g.r, g.on ? hot : white, 0.16);
        rim(g.x, g.z, g.r - 0.35, hot, 0.5, { arc: Math.PI * Math.min(1, g.charge / g.full), a: Math.PI });
      }
      if (S.arena) rim(S.arena.x, S.arena.z, S.arena.r, acc, 0.35 + beat * 0.15);
      // Ground that will wake if you walk back onto it.
      if (!S.boss) {
        const px = Math.floor(p.x / P);
        const pz = Math.floor(p.z / P);
        for (let j = pz - 3; j <= pz + 3; j++) {
          for (let i = px - 3; i <= px + 3; i++) {
            const left = S.trail.get(`${i},${j}`);
            if (left === undefined || S.time - left < S.wakeAfter || (i === px && j === pz)) continue;
            for (let k = 0; k < 4; k++) {
              const x = (i + 0.15 + 0.7 * world.hash(i, j, 140 + k)) * P;
              const z = (j + 0.15 + 0.7 * world.hash(i, j, 150 + k)) * P;
              if (world.code(Math.floor(x / U), Math.floor(z / U)) !== 0) continue;
              disc(x, z, 0.62, ink);
              rim(x, z, 0.62, acc, 0.13, { y: 0.08, arc: 2.2, a: k + time * 0.6 });
            }
          }
        }
      }
      for (const [i, t] of tracks.entries())
        disc(t.x + Math.cos(t.a) * (i % 2 ? 0.2 : -0.2), t.z - Math.sin(t.a) * (i % 2 ? 0.2 : -0.2), 0.17, FLAT.ink, { dens: 0.75 });
      for (const w of S.warns) {
        const k = Math.min(1, w.t / w.life);
        if (w.k === 'circle') {
          const tone = w.soft ? white : acc;
          rim(w.x, w.z, w.r, tone, 0.14);
          disc(w.x, w.z, w.r * k, tone, { dens: 0.45, y: 0.05 });
          if (w.lob) {
            const y = 1.5 + Math.sin(k * Math.PI) * 5;
            const x = w.from.x + (w.x - w.from.x) * k;
            const z = w.from.z + (w.z - w.from.z) * k;
            stamp(w.lob === 'rock' ? 'gem' : 'ball', spin(time * 5, time * 7), 1.1, 1, 1.1, x, y, z, w.lob === 'rock' ? ink : white);
          }
        } else if (w.w < 0.3) bar(w.x, 1.4, w.z, w.x + Math.sin(w.a) * w.len, 0.5, w.z + Math.cos(w.a) * w.len, 0.05 + k * 0.07, acc);
        else {
          stamp('quad', spin(w.a), w.w * 2, 1, w.len, w.x, 0.05, w.z, acc, 0.3 + k * 0.25);
          for (const s of [-1, 1]) stamp('quad', spin(w.a), 0.13, 1, w.len, w.x + Math.cos(w.a) * s * w.w, 0.07, w.z - Math.sin(w.a) * s * w.w, acc);
        }
      }
      for (const q of S.zones) {
        const k = q.t / q.life;
        if (q.k === 'fire') {
          disc(q.x, q.z, q.r * Math.min(1, q.t * 6), hot, { dens: 0.62 - k * 0.25 + beat * 0.06 });
          for (let i = 0; i < 4; i++) {
            const a = i * 1.7 + q.x;
            const s = (0.5 + 0.4 * fxRand(Math.floor(time * 9), i + q.x)) * (1 - k * 0.6);
            stamp('cone', spin(0), s * 0.7, s * 1.7, s * 0.7, q.x + Math.sin(a) * q.r * 0.55, s * 0.8, q.z + Math.cos(a) * q.r * 0.55, i % 2 ? hot : acc);
          }
        } else if (q.k === 'web') {
          for (const s of [1, 0.66, 0.33]) rim(q.x, q.z, q.r * s, white, 0.09);
          for (let i = 0; i < 4; i++)
            stamp(
              'quad',
              spin((i * Math.PI) / 4),
              0.09,
              1,
              q.r * 2,
              q.x - Math.sin((i * Math.PI) / 4) * q.r,
              0.06,
              q.z - Math.cos((i * Math.PI) / 4) * q.r,
              white,
            );
        } else if (q.k === 'fence' || q.k === 'ice') {
          const x0 = q.x - q.nz * q.half;
          const z0 = q.z + q.nx * q.half;
          const x1 = q.x + q.nz * q.half;
          const z1 = q.z - q.nx * q.half;
          if (q.k === 'ice') {
            const n = Math.ceil(q.half * 1.6);
            for (let i = 0; i <= n; i++)
              stamp('gem', spin(i * 2, 0.1), 0.9, 2.2 + fxRand(i, 3) * 1.6, 0.7, x0 + ((x1 - x0) * i) / n, 1, z0 + ((z1 - z0) * i) / n, white);
          } else {
            for (const y of [0.45, 1, 1.55]) bar(x0, y, z0, x1, y, z1, 0.09 + beat * 0.05, y === 1 ? white : hot);
            for (const [x, z] of [
              [x0, z0],
              [x1, z1],
            ])
              bar(x, 0, z, x, 2, z, 0.3, ink);
          }
        } else if (q.k === 'cable')
          zigzag(
            [
              [q.x0, q.z0, 1.8],
              [q.x1, q.z1, 1.8],
            ],
            hot,
            time,
            0.2,
          );
        else if (q.k === 'mine') {
          const s = 0.5 + 0.35 * Math.sin(q.t * 14);
          rim(q.x, q.z, q.r * (1 - ((q.t * 1.3) % 1)), q.blades ? hot : white, 0.16);
          rim(q.x, q.z, q.r * (1 - ((q.t * 1.3 + 0.5) % 1)), q.blades ? hot : white, 0.16);
          stamp('ball', spin(time * 3), 1 + s, 1 + s, 1 + s, q.x, 1, q.z, ink);
          if (q.blades)
            for (let i = 0; i < 6; i++) {
              const a = time * 7 + (i / 6) * TAU;
              stamp('saw', spin(time * 20), 1.3, 1.3, 1.3, q.x + Math.sin(a) * 2, 0.9, q.z + Math.cos(a) * 2, white);
            }
        } else if (q.k === 'stuck') stamp('saw', spin(time * 22), 1.5, 1.5, 1.5, q.x, 1, q.z, white);
        else if (q.k === 'decoy') {
          pose('keeper', q.x, 0, q.z, p.face, 1, 0, 1, 0, 0);
          rim(q.x, q.z, 1.2 + beat * 0.4, hot, 0.12);
        }
      }

      // ---------------- things in the air
      for (const s of S.sweeps) {
        for (let i = 0; i < s.spokes; i++) {
          const a = s.a + (i / s.spokes) * TAU;
          const l = s.lens[i] || s.len;
          bar(s.x, 1.1, s.z, s.x + Math.sin(a) * l, 1.1, s.z + Math.cos(a) * l, s.live ? 0.42 + beat * 0.12 : 0.08, acc);
        }
      }
      if (S.orbit) {
        for (let i = 0; i < S.orbit.n; i++) {
          const a = S.orbit.a + (i / S.orbit.n) * TAU;
          const x = p.x + Math.sin(a) * S.orbit.r;
          const z = p.z + Math.cos(a) * S.orbit.r;
          if (S.orbit.mirror) stamp('gem', spin(a), 1, 1.8, 0.35, x, 1.2, z, white);
          else stamp('saw', spin(time * 24), 1.7, 1.7, 1.7, x, 1.2, z, white);
        }
      }
      for (const s of S.shots) {
        const a = Math.atan2(s.vx, s.vz);
        const v = Math.hypot(s.vx, s.vz) || 1;
        const x = s.vx / v;
        const z = s.vz / v;
        if (s.k === 'rivet' || s.k === 'turned')
          bar(s.x - x * 0.9, 1.2, s.z - z * 0.9, s.x + x * 0.2, 1.2, s.z + z * 0.2, s.k === 'turned' ? 0.3 : 0.2, s.k === 'turned' ? white : hot);
        else if (s.k === 'disc') stamp('saw', spin(time * 26), 1.7, 1.7, 1.7, s.x, 1.1, s.z, white);
        else if (s.k === 'seeker') {
          stamp('cone', spin(a, Math.PI / 2), 0.5, 1.1, 0.5, s.x, 2.1, s.z, s.src === 'mirrors' ? white : hot);
          bar(s.x - x * 1.3, 2.1, s.z - z * 1.3, s.x, 2.1, s.z, 0.1, white);
        } else if (s.k === 'front') disc(s.x, s.z, s.r, white, { arc: 1, hole: 0.72, a, y: 0.4, dens: 0.8 });
        else stamp('ball', spin(time * 8, time * 5), 0.7, 0.7, 0.7, s.x, s.y || 1, s.z, s.k === 'mine' ? white : hot);
      }
      for (const b of S.bolts) {
        const v = Math.hypot(b.vx, b.vz) || 1;
        stamp('ball', spin(time * 9), b.k === 'seed' ? 0.72 : 0.42, 0.5, b.k === 'seed' ? 0.72 : 0.42, b.x, 1.1, b.z, acc);
        bar(b.x - (b.vx / v) * 1.1, 1.1, b.z - (b.vz / v) * 1.1, b.x, 1.1, b.z, 0.16, acc);
      }
      for (const q of S.gems)
        if (near(q)) {
          const s = 0.32 + Math.min(0.4, Math.sqrt(q.v) * 0.09);
          stamp('gem', spin(time * 2 + q.x), s, s * 1.5, s, q.x, 0.55 + Math.sin(time * 4 + q.z) * 0.08, q.z, hot);
        }
      for (const q of S.drops) {
        const y = 0.85 + Math.sin(time * 3 + q.x) * 0.15;
        rim(q.x, q.z, 0.9 + ((time * 0.9) % 1) * 0.9, q.k === 'kit' ? acc : hot, 0.1);
        if (q.k === 'crate') {
          stamp('box', spin(time * 0.8), 1.1, 0.9, 1.1, q.x - Math.sin(time * 0.8) * 0.55, y, q.z - Math.cos(time * 0.8) * 0.55, white);
          stamp('box', spin(time * 0.8), 1.2, 0.2, 1.2, q.x - Math.sin(time * 0.8) * 0.6, y, q.z - Math.cos(time * 0.8) * 0.6, hot);
        } else if (q.k === 'kit') {
          bar(q.x - 0.45, y, q.z, q.x + 0.45, y, q.z, 0.3, acc);
          bar(q.x, y - 0.45, q.z, q.x, y + 0.45, q.z, 0.3, acc);
        } else if (q.k === 'cell') {
          bar(q.x, y - 0.5, q.z, q.x, y + 0.4, q.z, 0.55, hot);
          bar(q.x, y + 0.4, q.z, q.x, y + 0.6, q.z, 0.25, white);
        } else stamp('ring', spin(time * 2), 1, 1, 1.4, q.x, y, q.z, white);
      }

      // ---------------- flashes
      for (const e of S.fx) {
        const k = Math.min(1, e.t / e.life);
        const tone = FLAT[e.m] || white;
        const id = (e.x || 0) + (e.z || 0);
        if (e.k === 'boom') {
          disc(e.x, e.z, e.r * (0.5 + 0.5 * Math.sqrt(k)), tone, { dens: 0.95 - k * 0.8, y: 0.12 });
          rim(e.x, e.z, e.r * (0.55 + 0.5 * Math.sqrt(k)), white, 0.4 * (1 - k) + 0.05, { y: 0.14 });
          chunks(e.x, e.z, k, 6, e.r, 0.55, tone, id);
        } else if (e.k === 'pop') {
          rim(e.x, e.z, e.r * (0.8 + k * 1.3), white, 0.35 * (1 - k) + 0.03, { y: 0.3 });
          chunks(e.x, e.z, k, e.r > 1 ? 9 : 4, e.r * 2.4, 0.4 + e.r * 0.3, ink, id, 'gem');
        } else if (e.k === 'burst') {
          disc(e.x, e.z, e.r * 0.8, ink, { dens: 1 - k });
          chunks(e.x, e.z, k, 8, e.r * 1.2, 0.7, ink, id, 'gem');
        } else if (e.k === 'dust') disc(e.x, e.z, e.r * (0.6 + k * 0.5), ink, { dens: 0.7 * (1 - k) });
        else if (e.k === 'ring') {
          rim(e.x, e.z, e.r * Math.sqrt(k), tone, 0.55 * (1 - k) + 0.08, { y: 0.35 });
          rim(e.x, e.z, e.r * Math.sqrt(k) * 0.8, tone, 0.25 * (1 - k) + 0.04, { y: 0.35, dens: 0.6 });
        } else if (e.k === 'slash') {
          disc(p.x, p.z, e.r, tone, { arc: e.full ? 9 : 1.25 * (1 - k * 0.3), hole: 0.45 + k * 0.5, a: e.a, y: 0.95 });
        } else if (e.k === 'arc') zigzag(e.pts, tone, time, 0.24 * (1 - k) + 0.07);
        else if (e.k === 'line') bar(e.x0, e.y || 1.2, e.z0, e.x1, e.y || 1.2, e.z1, e.w * (1 - k) + 0.04, tone);
        else if (e.k === 'spark') chunks(e.x, e.z, k, 4, 1, 0.3, tone, id, 'gem');
        else if (e.k === 'dash') for (let i = 0; i < 4; i++) rim(e.x + Math.sin(e.a) * i, e.z + Math.cos(e.a) * i, 0.7 * (1 - k), white, 0.12, { y: 0.8 });
        else if (e.k === 'sucked') chunks(e.x + e.dx * k, e.z + e.dz * k, k, 4, 1, 0.6, ink, id, 'gem');
      }
    }
    function zigzag(pts, tone, time, w) {
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0, y0] = pts[i - 1];
        const [x1, z1, y1] = pts[i];
        const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0, y1 - y0) / 1.3));
        let last = [x0, y0, z0];
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          const j = k === n ? 0 : 0.7;
          const s = Math.floor(time * 24) + i * 7;
          const q = [
            x0 + (x1 - x0) * u + (fxRand(s, k) - 0.5) * j,
            y0 + (y1 - y0) * u + (fxRand(k, s) - 0.5) * j,
            z0 + (z1 - z0) * u + (fxRand(s + 2, k) - 0.5) * j,
          ];
          bar(...last, ...q, w, tone);
          last = q;
        }
      }
    }

    function drawCreatures(time) {
      const p = S.player;
      for (const m of herds.values()) m.count = 0;
      const lx = share.lampP.value.x;
      const lz = share.lampP.value.z;
      /** A shadow on the floor, pointing away from the lamp. */
      const cast = (x, z, rad, tall) => {
        const dx = x - lx;
        const dz = z - lz;
        const d = Math.hypot(dx, dz);
        if (d > share.lampS.value.y || d < 0.3) return;
        const l = Math.min(4, 0.5 + (tall * d) / Math.max(1.2, 3.4 - tall)) / 2;
        const a = Math.atan2(dx, dz);
        stamp('dark', spin(a), rad, 1, l + rad * 0.5, x + Math.sin(a) * l, 0.045, z + Math.cos(a) * l, [0.12, 0.8, 1, 1]);
      };
      const cx = Math.floor(p.x / U);
      const cz = Math.floor(p.z / U);
      for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) if (world.code(cx + i, cz + j) === 2) cast((cx + i + 0.5) * U, (cz + j + 0.5) * U, 0.6, 1.1);

      const lean = Math.min(0.16, Math.hypot(p.vx, p.vz) * 0.02) + (p.dashT > 0 ? 0.35 : 0);
      if (!view.hideHero) pose('keeper', p.x, Math.abs(Math.sin(p.walk * 1.5)) * 0.09, p.z, p.face, 1, p.walk * 1.5, p.hurt > 0.2 ? 1 : 0, 0, 0, lean);
      for (const f of S.foes) {
        if (f.under || Math.abs(f.x - p.x) > 44 || Math.abs(f.z - p.z) > 44) continue;
        const walk = Math.sin(f.phase * 2) * 0.05;
        const hover = f.t.fly === 1 || f.kind === 'ray' ? Math.sin(time * 3 + f.id) * 0.18 : 0;
        const big = f.scale * (f.kind === 'golem' || f.kind === 'loader' ? 0.92 : 1);
        const up = f.rise > 0 ? -Math.min(1, f.rise / 0.5) * f.t.r * 2.4 : 0;
        const swoop = f.kind === 'ray' && f.st === 'dive' ? -1.4 : 0;
        const cold = f.frozen > 0 ? 2 : f.chill > 0 ? 1 : 0;
        const windup = f.st === 'wind' || (f.st === 'aim' && f.t.ai !== 'burrow') ? (Math.sin(time * 34) > 0 ? 1 : 0) : 0;
        const daze = f.stun > 0 ? Math.sin(time * 30 + f.id) * 0.12 : 0;
        pose(
          f.kind,
          f.x,
          up + walk + hover + swoop,
          f.z,
          f.ry + daze,
          big,
          f.phase,
          f.flash > 0 ? 1 : 0,
          cold,
          windup,
          f.st === 'rush' || f.st === 'lunge' ? 0.14 : 0,
        );
        if (f.elite) rim(f.x, f.z, f.r + 0.5, FLAT.acc, 0.2, { arc: 2.6, a: time * 2 });
        if (f.stun > 0)
          for (let i = 0; i < 3; i++)
            stamp(
              'gem',
              spin(time * 5),
              0.24,
              0.24,
              0.24,
              f.x + Math.sin(time * 5 + i * 2.1) * f.r,
              f.r * 2.4 + 0.7,
              f.z + Math.cos(time * 5 + i * 2.1) * f.r,
              FLAT.hot,
            );
        if (f.t.fly === 2 && !f.t.boss) disc(f.x, f.z, f.r * 0.8, FLAT.ink, { dens: 0.5 });
        else if (up === 0) cast(f.x, f.z, f.r * 0.85, Math.min(2.2, f.r * 2));
      }
    }

    // ================================================================ the print pass
    const un = {
      tP: { value: plates.texture },
      tD: { value: plates.depthTexture },
      res: { value: new T.Vector2() },
      lens: { value: new T.Vector4() },
      px: share.px,
      ink: { value: new T.Color() },
      ink2: { value: new T.Color() },
      paper: { value: new T.Color() },
      hot: { value: new T.Color() },
      acc: { value: new T.Color() },
      inv: { value: new T.Matrix4() },
      me: share.lampP,
      screen: { value: 0 },
      fog: { value: 0 },
      weather: { value: 0 },
      time: { value: 0 },
      soft: { value: 0 },
      pour: { value: 0 },
      hurt: { value: 0 },
    };
    const flat = new T.Scene();
    const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const sheet = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: un,
        vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: PRINT_FS,
      }),
    );
    sheet.frustumCulled = false;
    flat.add(sheet);

    let tracks = [];
    let wide = 0;
    let high = 0;
    let shake = 0;
    let litAt = 0;
    const flashes = [new T.Vector4(), new T.Vector4()];
    const view = {
      dist: 44,
      tilt: 0.98,
      yaw: Math.PI / 4,
      look: null,
      hideHero: false,
      colours: null,
      renderer: r,
      scale: 1,
      shapes,
      herds,
      cam,
      /** Start drawing a run. */
      setRun(sim) {
        S = sim;
        world = S.world;
        kind = S.kind;
        U = world.U;
        P = U * world.N;
        S.wakeAfter = G.LastLightData.WORLDS[kind].wake.after;
        look = kind === 'planet' ? { ...LOOKS[S.weather], ...PLANET } : LOOKS[kind];
        // A planet's weather sets the mood; the seed turns the colours, so two foggy planets don't look the same.
        const turn = kind === 'planet' ? (world.hash(3, 1, 4) - 0.5) * (S.weather === 'dust' ? 0.06 : 0.2) : 0;
        view.colours = {};
        for (const c of ['ink', 'ink2', 'paper', 'hot', 'acc']) {
          un[c].value.set(look[c]);
          // Warnings only turn away from the lamp's yellow, so the two can never be mixed up.
          if (turn && c !== 'hot') un[c].value.offsetHSL(c === 'acc' && S.weather !== 'dust' ? -Math.abs(turn) * 0.7 : turn, 0, 0);
          view.colours[c] = `#${un[c].value.getHexString()}`;
        }
        un.screen.value = look.screen;
        un.fog.value = look.fog;
        un.weather.value = look.weather;
        share.amb.value.set(look.amb * 0.9, look.amb * 0.35, look.amb * look.sun, 0);
        floor.material = mats[kind === 'station' ? 'deck' : 'soil'];
        pieces.clear();
        tracks = [];
        gathered = '';
        shake = 0;
        return view.colours;
      },
      /** Fit a w by h box (CSS pixels). scale below 1 draws fewer pixels. */
      size(w, h, scale) {
        if (w < 2 || h < 2) return;
        wide = Math.max(2, Math.round(w * scale));
        high = Math.max(2, Math.round(h * scale));
        view.scale = scale;
        r.setPixelRatio(1);
        r.setSize(wide, high, false);
        plates.setSize(wide, high);
        un.res.value.set(wide, high);
        share.px.value = scale;
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
        gathered = '';
      },
      setDots(k) {
        un.soft.value = 1 - k;
      },
      bump(k) {
        shake = Math.max(shake, k);
      },
      forget(list) {
        for (const q of list) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) pieces.delete((q.x + i) * 65536 + q.y + j);
        gathered = '';
      },
      /** Where a point on the map lands on the screen, 0 to 1. */
      project(x, y, z) {
        V.set(x, y, z).project(cam);
        return [(V.x + 1) / 2, (1 - V.y) / 2];
      },
      render(time, dt) {
        if (!S || !wide) return;
        const p = S.player;
        if (S.changed.length) view.forget(S.changed.splice(0));
        const target = view.look || p;
        eye.x = target.x;
        eye.z = target.z;
        shake = Math.max(0, shake - dt * 2.2);
        const dist = view.dist * (cam.aspect < 1 ? 1.22 : 1);
        const jx = shake * Math.sin(time * 71) * 0.5;
        const jz = shake * Math.cos(time * 57) * 0.5;
        const out = Math.cos(view.tilt) * dist;
        cam.position.set(eye.x + Math.sin(view.yaw) * out + jx, Math.sin(view.tilt) * dist, eye.z + Math.cos(view.yaw) * out + jz);
        cam.lookAt(eye.x + jx, 0.8, eye.z + jz);
        cam.updateMatrixWorld();
        gather();

        const range = S.lampRange();
        const flick = p.power < 20 ? (Math.sin(time * 23) * Math.sin(time * 7.3) > 0.5 ? 0.6 : 1) : 1;
        const hand = Math.cos(p.face) * 0.75;
        const reach = Math.sin(p.face) * 1.45;
        let lx = p.x + reach + hand;
        let lz = p.z + Math.cos(p.face) * 1.45 - Math.sin(p.face) * 0.75;
        // Pressed against a wall, the lamp comes back to your body rather than going through it.
        if (world.code(Math.floor(lx / U), Math.floor(lz / U)) === 1) {
          lx = p.x;
          lz = p.z;
        }
        share.lampP.value.set(lx, 2.35, lz);
        share.lampS.value.set((1.7 + Math.sin(time * 9) * 0.03) * flick, range * 1.18, REACH, 0);
        castLamp(lx, lz);
        const b = S.beam;
        share.beam.value.set(b ? b.a : 0, b ? b.r : 0, b ? b.arc : 0, 0);

        if (time - litAt > 0.2 || time < litAt) {
          litAt = time;
          lamps.sort((a, c) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(c.x - eye.x, c.z - eye.z));
        }
        for (let i = 0; i < 5; i++) {
          const q = lamps[i];
          const done = q && q.key && S.used.has(q.key);
          if (q) share.spots.value[i].set(q.x, q.y, q.z, q.k * 1.5 * (kind === 'station' && !done ? 0.75 + 0.25 * Math.sin(time * 3 + i * 2) : 1));
          else share.spots.value[i].w = 0;
          share.warm.value[i] = done ? 1 : 0;
        }
        for (const q of flashes) q.w = Math.max(0, q.w - dt * 9);
        for (const e of S.fx)
          if (e.k === 'boom' && e.t < 0.03) {
            const q = flashes[0].w < flashes[1].w ? flashes[0] : flashes[1];
            q.set(e.x, 2, e.z, Math.min(2.4, e.r * 0.8));
          }
        flashes.forEach((q, i) => {
          share.spots.value[5 + i].copy(q);
          share.warm.value[5 + i] = 1;
        });

        if (S.weather === 'snow') {
          const last = tracks[tracks.length - 1];
          if (!last || Math.hypot(last.x - p.x, last.z - p.z) > 0.8) tracks.push({ x: p.x, z: p.z, a: p.face });
          if (tracks.length > 70) tracks.shift();
        }
        share.cutP.value.set(p.x, view.hideHero ? -999 : 1.1, p.z);
        share.cutD.value.copy(cam.position).sub(share.cutP.value).normalize();
        share.key.value.set(-0.35, 0.75, 0.5).normalize().transformDirection(cam.matrixWorld);
        for (const m of Object.values(fxMesh)) m.count = 0;
        drawCreatures(time);
        drawEffects(time);
        for (const m of herds.values()) {
          m.instanceMatrix.needsUpdate = m.state.needsUpdate = m.count > 0;
          m.instanceMatrix.updateRange.count = m.count * 16;
          m.state.updateRange.count = m.count * 4;
        }
        for (const m of Object.values(fxMesh))
          for (const [q, n] of [
            [m.instanceMatrix, 16],
            [m.tone, 4],
            [m.par, 4],
          ]) {
            q.updateRange.count = m.count * n;
            q.needsUpdate = m.count > 0;
          }

        un.inv.value.copy(cam.projectionMatrix).multiply(cam.matrixWorldInverse).invert();
        un.lens.value.set(cam.near, cam.far, (2 * Math.tan((cam.fov * Math.PI) / 360)) / (high / share.px.value), 0);
        un.time.value = time % 600;
        un.pour.value += ((S.acid === 2 ? 1 : 0) - un.pour.value) * Math.min(1, dt * 3);
        un.hurt.value = Math.max(p.hurt / 0.3, p.hp < p.max * 0.25 && S.state === 'play' ? 0.35 + 0.2 * Math.sin(time * 6) : 0);
        r.info.reset();
        r.setClearColor(0, 1);
        r.setRenderTarget(plates);
        r.render(scene, cam);
        r.setRenderTarget(null);
        r.render(flat, ortho);
      },
      dispose() {
        for (const b of batches.values()) b.dispose();
        for (const m of [...herds.values(), ...Object.values(fxMesh)]) {
          m.geometry.dispose();
          m.dispose();
        }
        for (const g of [...Object.values(shapes.geo), ...Object.values(fxGeo), floor.geometry, sheet.geometry]) g.dispose();
        for (const m of [...Object.values(mats), beastMat, sheet.material]) m.dispose();
        for (const t of [...Object.values(tex), shade, plates]) t.dispose();
        plates.depthTexture.dispose();
        r.dispose();
        r.forceContextLoss();
      },
    };
    return view;
  }

  G.LastLightView = { View, LOOKS };
})(window);
