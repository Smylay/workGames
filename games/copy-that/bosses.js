// Copy That: the ten bosses, one model each. All of them are drawn from famous malware, and what
// they do on screen before a move lands is their warning.
//
// Each maker gets (T, k): T is the sector's colours; k.part(fn, parent) builds a mesh and hangs it
// on the boss (or on parent); k.group(parent) makes an empty joint; k.screen(w, h, W, H) makes a lit
// panel to paint on. It returns pose(b, s), called every frame: b is the boss in the rules, and s is
// { t, dt, hot (scripts are fighting it), cast (0 to 1 while a move is coming), walk (a phase for
// legs) }. Feet stand on y = 0, the face looks at the camera, and it is about 200 tall.
(() => {
  const CT = globalThis.CopyThat;
  const { TONE, mix, round, heart, MONO, SANS, clamp } = CT;
  const TAU = Math.PI * 2;
  const ease = (v) => v * v * (3 - 2 * v);

  /** Three pairs of jointed legs, walking. */
  function legs(k, col, dark, { x = 70, y = 58, z = -34, gap = 36, up = 78, down = 122, n = 3, w = 13 } = {}) {
    const all = [];
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const m = k.part((b) => {
          b.at(0, 0, 0, 0, 0, s * -0.95).box(0, 0, 0, w, up, w, dark, { ch: 2 });
          b.at(s * Math.sin(0.95) * up, Math.cos(0.95) * up, 0, 0, 0, s * -2.72)
            .box(0, -6, 0, w + 2, 12, w + 2, dark, { ch: 3 })
            .box(0, 0, 0, w - 2, down, w - 2, col, { top: 0.35 });
        });
        m.position.set(s * x, y, z + i * gap);
        m.rotation.y = s * (i - (n - 1) / 2) * -0.4;
        all.push([m, i, s]);
      }
    }
    return (walk) => {
      for (const [m, i, s] of all) {
        m.rotation.z = Math.max(0, Math.sin(walk + i * 2.1 + s)) * 0.16 * s;
        m.rotation.x = Math.cos(walk + i * 2.1 + s) * 0.12;
      }
    };
  }

  // ------------------------------------------------------------ ILOVEYOU: a love letter with teeth
  function iloveyou(T, k) {
    const PAPER = '#eac6cb',
      EDGE = '#b77d8b',
      G = T.enemy;
    const body = k.group();
    k.part((b) => {
      b.box(0, 40, 0, 210, 134, 40, PAPER, { ch: 0 });
      b.box(0, 40, 0, 214, 5, 44, EDGE).box(0, 169, 0, 214, 5, 44, EDGE);
      for (const s of [-1, 1]) {
        b.box(s * 105, 40, 0, 5, 134, 44, EDGE);
        b.quad(
          ...(s > 0
            ? [
                [104, 46, 20.6],
                [104, 168, 20.6],
                [16, 106, 20.6],
                [20, 100, 20.6],
              ]
            : [
                [-20, 100, 20.6],
                [-16, 106, 20.6],
                [-104, 168, 20.6],
                [-104, 46, 20.6],
              ]),
          mix(PAPER, '#7a3a4c', 0.14),
        );
      }
      b.tri([-104, 46, 21], [104, 46, 21], [0, 112, 21], mix(PAPER, '#ffffff', 0.25));
      // the mouth behind the flap, and its lower teeth
      b.tri([-88, 166, 21.6], [0, 98, 21.6], [88, 166, 21.6], '#3a0f1f');
      for (let i = 0; i < 6; i++)
        for (const s of [-1, 1]) {
          const x = s * (82 - i * 14),
            y = 161 - i * 11;
          b.tri([x - 6, y - 4, 22.4], [x + 6, y - 4, 22.4], [x - s * 3, y + 15, 24], '#fff6ee');
        }
      // stamps and a postmark
      b.box(76, 54, -20.4, 34, 40, 1, G, { glow: 0.25, no: 'b' }).box(76, 58, -21, 26, 32, 1, '#fff0ee', { no: 'b' });
    }, body);
    const letter = k.part((b) => {
      b.box(0, 0, 0, 104, 120, 3, '#fffaf0');
      for (let i = 0; i < 4; i++) b.box(-6 + (i % 2) * -8, 18 + i * 9, -2, 70 - (i % 2) * 16, 3, 1, '#b58d99', { no: 'b' });
      b.at(0, 84, -2.4).cut(heart(20), 0, 3, G, { glow: 0.7 });
    }, body);
    const flap = k.group(body);
    flap.position.set(0, 172, 20);
    k.part((b) => {
      b.tri([-105, 0, 2], [0, -96, 2], [105, 0, 2], mix(PAPER, '#ffffff', 0.1)).tri([-105, 0, -1], [105, 0, -1], [0, -96, -1], '#6d2338');
      for (const s of [-1, 1]) {
        b.pole([s * 104, 0, 0], [0, -96, 0], 3, 3, 5, EDGE);
        for (let i = 0; i < 6; i++)
          b.tri([s * (88 - i * 15) - 6, -15 - i * 13.5, 0], [s * (88 - i * 15) + 6, -15 - i * 13.5, 0], [s * (86 - i * 15), -34 - i * 13.5, 1], '#fff6ee');
        // eyes, and brows that mean it
        b.at(s * 34, -30, -4, 0, 0, s * 0.3)
          .box(0, -9, 0, 27, 17, 3, '#fff4f2', { glow: 0.95 })
          .box(s * -3, -7, -2, 9, 12, 2, '#5b1024')
          .box(0, 8, -2, 34, 7, 4, '#7a2338');
        b.at();
      }
      b.at(0, -88, -5).cut(heart(25), 0, 8, '#d84562', { glow: 0.35, rim: '#8e2239' });
      b.at(-6, -82, -10).cut(heart(6), 0, 1, '#ffd0d8', { glow: 0.8 });
    }, flap);
    const walk = legs(k, '#8e4358', T.shellDark);
    const small = Array.from({ length: 7 }, (_, i) => k.part((b) => b.cut(heart(9 + (i % 3) * 3), 0, 5, G, { glow: 0.8, back: true })));
    return (b, s) => {
      walk(s.walk);
      const open = s.cast ? ease(s.cast) : s.hot ? 0.45 + 0.45 * Math.sin(s.t * 13) : 0.1 + 0.08 * Math.sin(s.t * 2.4);
      flap.rotation.x = -open * 1.25;
      letter.position.set(0, 44 + (s.cast ? ease(s.cast) * 86 : open * 16), 6);
      letter.rotation.z = Math.sin(s.t * 3) * 0.04;
      body.rotation.z = Math.sin(s.walk) * 0.03;
      small.forEach((m, i) => {
        const a = s.t * 0.9 + (i / 7) * TAU,
          r = 150 + Math.sin(s.t * 1.7 + i) * 12 + s.cast * 30;
        m.position.set(Math.cos(a) * r, 130 + Math.sin(a * 2 + i) * 34, Math.sin(a) * 60);
        m.rotation.y = Math.sin(s.t * 2 + i) * 0.8;
      });
    };
  }

  // ------------------------------------------------------------ Mirai: a router full of hijacked cameras
  function mirai(T, k) {
    const C = '#7e93aa',
      D = '#2a3b52',
      G = T.enemy;
    k.part((b) => {
      b.box(0, 44, 0, 190, 34, 110, D, { ch: 8 }).box(0, 78, 0, 160, 5, 86, C, { ch: 2 }).box(0, 52, -56, 176, 16, 2, '#101a28', { no: 'b' });
      for (let i = 0; i < 12; i++) b.box(-77 + i * 14, 57, -57.4, 8, 6, 1.4, i % 4 ? G : TONE.amber, { glow: 0.95, limb: 200 + i, no: 'b' });
      for (const s of [-1, 1])
        for (const e of [-1, 1])
          b.pole([s * 84, 76, e * 40], [s * 104, 196, e * 54], 4.5, 3.4, 8, '#1c2838').dome(s * 104, 196, e * 54, 6, 6, 6, 8, 3, G, { whole: true, glow: 0.8 });
    });
    const heads = [];
    const spots = [
      [0, 178, 10, 1.55],
      [-58, 158, -6, 1.05],
      [58, 158, -6, 1.05],
      [-30, 214, 26, 1],
      [32, 218, 26, 1],
      [-92, 122, -26, 0.85],
      [92, 122, -26, 0.85],
      [-22, 118, -48, 0.8],
      [26, 116, -48, 0.8],
    ];
    spots.forEach(([x, y, z, q], i) => {
      k.part((b) =>
        b
          .pole([x * 0.3, 80, z * 0.4 + 8], [x * 0.75, 80 + (y - 80) * 0.6, z * 0.8 + 14], 7, 5.6, 8, '#1c2838')
          .pole([x * 0.75, 80 + (y - 80) * 0.6, z * 0.8 + 14], [x, y - 4, z + 10], 5.6, 5, 8, '#31445d'),
      );
      const h = k.group();
      h.position.set(x, y, -z);
      h.scale.setScalar(q);
      k.part((b) => {
        b.box(0, -14, 8, 34, 30, 52, i ? C : '#a9bccf', { ch: 4 }).box(0, 17, 6, 41, 4, 64, i ? '#a9bccf' : '#d5e0ea');
        b.at(0, 1, -17, 0, Math.PI / 2)
          .drum(0, 0, 0, 14, 16, 8, 16, '#121b29')
          .drum(0, 8, 0, 12, 9, 1, 16, T.eye, { glow: 1 })
          .drum(0, 9, 0, 5, 4, 1, 12, '#4b0f10');
        b.at(0, 1, -26.5).box(-5, 3, 0, 4, 4, 0.6, '#ffffff', { glow: 1 });
        for (let e = 0; e < 6; e++) b.at(Math.sin((e / 6) * TAU) * 13.6, 1 + Math.cos((e / 6) * TAU) * 13.6, -25.4).box(0, -1, 0, 2.4, 2.4, 1, '#7a2a24', { glow: 0.4 });
      }, h);
      const beam = k.part((b) => b.at(0, 1, -28, 0, Math.PI / 2 + 0.35).drum(0, 0, 0, 9, 46, 230, 14, T.eye, { glow: 1, open: true }), h, 'beam');
      heads.push([h, beam, i, (i * 1.7) % 1]);
    });
    const walk = legs(k, '#4c627c', '#1c2838', { y: 50, up: 66, down: 108 });
    return (b, s) => {
      walk(s.walk);
      for (const [h, beam, i, p] of heads) {
        // They look about on their own until they are all called at once.
        const c = s.cast ? ease(Math.min(1, s.cast * 1.6)) : 0;
        h.rotation.y = Math.sin(s.t * (0.7 + p) + i * 2) * 0.75 * (1 - c) + (s.hot ? Math.sin(s.t * 19 + i) * 0.08 : 0);
        h.rotation.x = 0.28 + Math.sin(s.t * 0.9 + i) * 0.14 * (1 - c);
        beam.visible = c > 0.4;
        beam.material.uniforms.uA.value = c * 0.06;
      }
    };
  }

  // ------------------------------------------------------------ Zeus: gold, a beard and a grudge
  function zeus(T, k) {
    const SKIN = '#d9b663',
      DEEP = '#9a7b36',
      WHITE = '#e9e2cb',
      G = T.enemy;
    // a storm cloud to stand on, full of coins
    k.part((b) => {
      for (const [x, y, z, r, c] of [
        [0, 34, 0, 62, 0],
        [-66, 28, -10, 44, 1],
        [66, 30, -6, 46, 1],
        [-34, 22, -46, 40, 0],
        [38, 20, -48, 42, 1],
        [-104, 18, 6, 28, 0],
        [106, 20, 4, 30, 0],
        [0, 14, -62, 34, 1],
        [-40, 26, 40, 44, 0],
        [44, 26, 40, 44, 1],
      ])
        b.dome(x, y, z, r, r * 0.72, r, 12, 4, c ? '#59665a' : '#6d7b6c', { whole: true, shine: (u, v) => (v < 0 ? 0.12 : 0) });
      for (let i = 0; i < 18; i++)
        b.at(Math.sin(i * 2.4) * 96, 46 + Math.cos(i * 1.7) * 14, -34 + Math.cos(i * 2.4) * 30, i, 0.5).drum(0, 0, 0, 10, 10, 3, 12, i % 3 ? '#c9a548' : '#f0d27a', { glow: 0.12 });
      b.at();
    });
    const top = k.group();
    k.part((b) => {
      b.drum(0, 52, 0, 56, 50, 44, 16, WHITE).drum(0, 96, 0, 50, 64, 34, 16, WHITE).drum(0, 130, 0, 64, 30, 16, 16, SKIN);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        b.pole([Math.sin(a) * 57, 54, -Math.cos(a) * 57], [Math.sin(a + 0.3) * 50, 98, -Math.cos(a + 0.3) * 50], 4, 3, 5, '#cfc6a8');
      }
      b.pole([-52, 134, -26], [44, 74, -46], 9, 10, 7, G, { glow: 0.12 }).pole([-52, 134, 26], [-56, 128, -26], 9, 9, 7, G, { glow: 0.12 });
      b.box(0, 94, 0, 104, 7, 104, DEEP, { ch: 3 });
    }, top);
    const head = k.group(top);
    head.position.set(0, 146, 0);
    k.part((b) => {
      b.dome(0, 34, 0, 29, 34, 30, 14, 5, SKIN, { whole: true });
      for (const s of [-1, 1]) {
        b.at(s * 12, 36, -27, 0, 0, s * 0.22)
          .box(0, -3, 0, 13, 7, 4, '#fffbe0', { glow: 1 })
          .box(0, 5, -1, 19, 6, 6, WHITE, { ch: 2 });
        b.at();
      }
      b.box(0, 24, -31, 8, 17, 8, SKIN, { top: 0.5 });
      // hair and beard in curls
      for (let i = 0; i < 11; i++) {
        const a = (i / 10 - 0.5) * 3.9 + Math.PI;
        b.dome(Math.sin(a) * 28, 46 + Math.cos(i * 2) * 5, Math.cos(a) * -26, 11, 11, 11, 8, 2, WHITE, { whole: true });
      }
      b.dome(0, 56, 4, 25, 17, 26, 12, 3, WHITE);
      for (const [y, n, w, z, r] of [
        [14, 5, 22, -22, 11],
        [2, 5, 20, -27, 11],
        [-10, 4, 15, -29, 10],
        [-21, 3, 9, -29, 9],
        [-31, 1, 0, -28, 8],
      ])
        for (let i = 0; i < n; i++)
          b.dome((n > 1 ? i / (n - 1) - 0.5 : 0) * w * 2, y, z + Math.abs(i - (n - 1) / 2) * 5, r, r * 1.05, r, 8, 2, i % 2 ? '#d8d0b4' : WHITE, { whole: true });
      b.box(0, 14, -34, 17, 4, 5, '#6a2f1c');
      // laurels
      for (let i = 0; i < 14; i++) {
        const a = (i / 13 - 0.5) * 4.4 + Math.PI;
        b.at(Math.sin(a) * 30, 60, Math.cos(a) * -30 - 0, -a, 0.3, i % 2 ? 0.5 : -0.2).box(0, 0, 0, 5, 14, 2.4, G, { glow: 0.45, top: 0.3 });
      }
      b.at();
    }, head);
    const arm = (s) => {
      const g = k.group(top);
      g.position.set(s * 60, 128, 0);
      k.part(
        (b) =>
          b
            .dome(0, 0, 0, 19, 18, 19, 10, 3, WHITE, { whole: true })
            .pole([0, 0, 0], [s * 34, 26, -8], 13, 11, 9, SKIN)
            .dome(s * 34, 26, -8, 12, 12, 12, 9, 3, SKIN, { whole: true })
            .pole([s * 34, 26, -8], [s * 38, 72, -24], 11, 8.5, 9, SKIN)
            .dome(s * 38, 80, -26, 11, 12, 11, 9, 3, SKIN, { whole: true }),
        g,
      );
      return g;
    };
    const right = arm(1),
      left = arm(-1);
    const Z = [
      [-9, 62],
      [15, 62],
      [2, 20],
      [21, 20],
      [-14, -62],
      [-2, -8],
      [-21, -8],
    ].reverse();
    const bolt = k.part((b) => b.cut(Z, 0, 9, '#fff0a8', { glow: 1, rim: G, back: true, mid: [0, 6] }), right);
    bolt.position.set(40, 84, 30);
    bolt.rotation.set(-0.3, 0, -0.35);
    const bag = k.part((b) => {
      b.dome(0, -34, 0, 27, 29, 25, 12, 4, '#8a6b38', { whole: true }).drum(0, -10, 0, 9, 15, 12, 10, '#8a6b38').drum(0, -9, 0, 10.5, 10.5, 4, 10, G, { glow: 0.3 });
      b.at(0, -36, -26).box(0, -12, 0, 5, 26, 2, G, { glow: 0.8 }).box(0, -9, 0, 17, 4.4, 2, G, { glow: 0.8 }).box(0, 4, 0, 17, 4.4, 2, G, { glow: 0.8 });
    }, left);
    bag.position.set(-38, 78, 26);
    return (b, s) => {
      top.position.y = 12 + Math.sin(s.t * 1.6) * 5;
      const c = s.cast ? ease(s.cast) : 0;
      right.rotation.z = -c * 0.35 + Math.sin(s.t * 1.3) * 0.05;
      right.rotation.x = s.hot && !c ? Math.sin(s.t * 9) * 0.5 + 0.3 : -c * 0.8;
      left.rotation.z = Math.sin(s.t * 1.1 + 1) * 0.06 + 0.2;
      head.rotation.set(0.12 + (s.hot ? Math.sin(s.t * 9) * 0.05 : 0), Math.sin(s.t * 0.7) * 0.25, 0);
      bolt.scale.setScalar(1 + c * 0.55 + (Math.sin(s.t * 40) > 0.6 ? 0.06 : 0));
    };
  }

  // ------------------------------------------------------------ Melissa: a queen bee with an address book
  function melissa(T, k) {
    const G = T.enemy,
      D = '#33194a',
      P = '#e9defa';
    const all = k.group();
    const tail = k.group(all);
    tail.position.set(0, 118, -34);
    k.part((b) => {
      b.dome(0, -6, 46, 47, 45, 68, 16, 6, T.shell, { whole: true, paint: (u, v) => ((v + 12) % 2 ? D : T.shell), shine: (u, v) => ((v + 12) % 2 ? 0 : 0.14) });
      for (let i = 0; i < 4; i++)
        b.dome(0, -6, 18 + i * 22, 49 - Math.abs(i - 1.4) * 5, 47 - Math.abs(i - 1.4) * 5, 7, 16, 2, i % 2 ? D : G, { whole: true, glow: i % 2 ? 0 : 0.14 });
      b.pole([0, -10, 110], [0, -26, 150], 9, 0.4, 8, G, { glow: 0.85 });
    }, tail);
    k.part((b) => {
      b.dome(0, 128, 0, 38, 36, 36, 14, 5, D, { whole: true });
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        b.at(Math.sin(a) * 30, 146 + Math.cos(i * 3) * 6, Math.cos(a) * 20 - 8, 0, 0.4, -Math.sin(a) * 0.9).box(0, 0, 0, 7, 17, 7, i % 2 ? '#cfa7e8' : G, { top: 0.2 });
      }
      b.at();
    }, all);
    const head = k.group(all);
    head.position.set(0, 132, 42);
    k.part((b) => {
      b.dome(0, 0, 0, 34, 32, 27, 14, 5, '#45245f', { whole: true });
      for (const s of [-1, 1]) {
        b.at(s * 21, 4, -14, s * -0.5, 0.05, s * 0.18).dome(0, 0, 0, 14, 20, 12, 10, 5, '#ffe6ff', {
          whole: true,
          shine: (u, v) => ((u + v) % 2 ? 1 : 0.62),
          paint: (u, v) => ((u + v) % 2 ? '#ffe6ff' : G),
        });
        b.at()
          .pole([s * 9, 27, -12], [s * 24, 60, -34], 2.6, 2, 6, D)
          .dome(s * 24, 61, -35, 5, 5, 5, 8, 3, G, { whole: true, glow: 0.9 });
        b.pole([s * 7, -24, -20], [s * 3, -39, -26], 4, 1, 6, G, { glow: 0.3 });
      }
      // the crown
      b.drum(0, 28, 0, 19, 21, 8, 12, '#e8c768', { glow: 0.2 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        b.at(Math.sin(a) * 19, 35, -Math.cos(a) * 19).box(0, 0, 0, 8, 16, 4, '#e8c768', { top: 0.15, glow: 0.3 });
      }
      b.at();
    }, head);
    // Four wings: pages torn out of a document.
    const wings = [];
    for (const s of [-1, 1])
      for (const e of [0, 1]) {
        const g = k.group(all);
        g.position.set(s * 26, 156, -6 - e * 22);
        const w = e ? 104 : 142,
          h = e ? 60 : 78;
        const lines = e ? 5 : 7;
        k.part((b) => {
          const X = (v) => s * v;
          const q = [
            [X(0), 0, h * 0.16],
            [X(w), 26, h * 0.5],
            [X(w), 26, -h * 0.5],
            [X(0), 0, -h * 0.26],
          ];
          const f = s > 0 ? q : [q[1], q[0], q[3], q[2]];
          b.quad(...f, P, 0.24).quad(f[1], f[0], f[3], f[2], P, 0.14);
          for (let i = 1; i < lines; i++) {
            const u = i / lines,
              l = 0.12,
              r = i % 3 ? 0.92 : 0.7;
            const at = (a, d) => {
              const z0 = h * (0.16 - 0.42 * u),
                z1 = h * (0.5 - u);
              return [X(w * a), 26 * a + 0.7, z0 + (z1 - z0) * a + d];
            };
            const L = s > 0 ? [at(l, 1.6), at(r, 1.6), at(r, -1.6), at(l, -1.6)] : [at(r, 1.6), at(l, 1.6), at(l, -1.6), at(r, -1.6)];
            b.quad(...L, i === 1 ? '#a03f97' : '#8d78b0', i === 1 ? 0.4 : 0);
          }
        }, g);
        wings.push([g, s, e]);
      }
    const feet = [];
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const m = k.part((b) => b.pole([0, 0, 0], [s * 30, -18, 0], 6, 5, 7, D).pole([s * 30, -18, 0], [s * 38, -64, 0], 5, 2, 7, '#5d3580'), all);
        m.position.set(s * 26, 112, 18 - i * 22);
        feet.push([m, i, s]);
      }
    const mail = Array.from({ length: 9 }, () => k.part((b) => b.box(0, -8, 0, 26, 17, 3, P, { glow: 0.12 }).tri([-13, 9, 1.8], [0, -1, 2.2], [13, 9, 1.8], G, 0.5)));
    return (b, s) => {
      all.position.y = 18 + Math.sin(s.t * 2.2) * 9;
      all.rotation.x = 0.14 + s.cast * -0.3;
      tail.rotation.x = Math.sin(s.t * 2.2 + 1) * 0.12 - (s.hot ? 0.5 + Math.sin(s.t * 14) * 0.3 : 0.12);
      head.rotation.set(Math.sin(s.t * 1.5) * 0.08, Math.sin(s.t * 0.8) * 0.3, 0);
      for (const [g, q, e] of wings) g.rotation.set(0.85 - e * 0.2, 0, q * (0.2 + Math.sin(s.t * 46 + e) * (0.3 + s.cast * 0.3)));
      for (const [m, i, q] of feet) m.rotation.z = q * Math.sin(s.t * 3 + i) * 0.12;
      mail.forEach((m, i) => {
        const a = (i / 9) * TAU + s.t * (0.7 + s.cast * 3),
          r = 128 + s.cast * 46;
        m.position.set(Math.cos(a) * r, 118 + Math.sin(a * 3 + s.t) * 26, Math.sin(a) * r * 0.55);
        m.rotation.set(0.2, Math.sin(s.t + i) * 0.7, Math.sin(s.t * 2 + i) * 0.3);
      });
    };
  }

  // ------------------------------------------------------------ Chernobyl: a dead PC with two saws
  function chernobyl(T, k) {
    const C = '#8d968c',
      D = '#5a645d',
      K = TONE.dark,
      G = T.enemy;
    k.part((b) => {
      b.box(0, 46, 0, 176, 122, 96, C, { ch: 9 }).box(0, 60, -47, 150, 98, 8, D, { ch: 3 }).box(0, 58, 40, 128, 88, 60, D, { ch: 14 }).box(0, 168, 6, 120, 8, 60, D, { ch: 3 });
      b.box(0, 26, -14, 188, 24, 92, K, { ch: 3 }).box(0, 30, -61, 170, 3, 2, G, { glow: 0.9 });
      for (let i = 0; i < 5; i++) b.box(50 + i * 8, 52, -51, 4.6, 4.6, 3, i % 2 ? G : TONE.amber, { glow: 0.95, limb: 200 + i });
      for (const s of [-1, 1]) {
        b.box(s * 98, 64, -8, 26, 30, 34, D, { ch: 3 });
        b.at(s * 112, 84, -10, 0, 0, s * -0.5)
          .box(0, 0, 0, 12, 46, 14, K, { ch: 2 })
          .at();
        // cooling towers on its back
        const x = s * 42;
        for (const [y, r0, r1, h] of [
          [174, 34, 25, 26],
          [200, 25, 22, 20],
          [220, 22, 25, 20],
        ])
          b.drum(x, y, 30, r0, r1, h, 16, '#a9aea4', { open: true });
        b.drum(x, 214, 30, 23.6, 24.6, 7, 16, '#b4584a', { open: true }).drum(x, 236, 30, 21, 21, 1, 16, G, { glow: 0.85 });
      }
    });
    const scr = k.screen(136, 82, 256, 160, 5);
    scr.mesh.position.set(0, 110, 52);
    const saws = [];
    for (const s of [-1, 1]) {
      const h = k.group();
      h.rotation.set(1.15, 0, s * 0.35);
      h.position.set(s * 134, 122, 18);
      saws.push([
        k.part((b) => {
          b.drum(0, -2, 0, 40, 40, 4, 28, '#a9b4ae').drum(0, 2, 0, 12, 10, 4, 14, K).drum(0, -5, 0, 26, 26, 1, 20, G, { glow: 0.5 });
          for (let i = 0; i < 18; i++)
            b.at(0, 0, 0, (i / 18) * TAU)
              .tri([38, 1.8, 4], [50, 0, -5], [38, 1.8, -6], '#d3dcd6')
              .tri([38, 1.8, -6], [50, 0, -5], [38, 1.8, 4], '#d3dcd6');
        }, h),
        s,
      ]);
    }
    const rolls = [26, 12].map((y, e) => {
      const m = k.part((b) => {
        for (let i = 0; i < 14; i++) for (let j = 0; j < 7; j++) b.at(-78 + i * 12, 0, 0, 0, ((j + (i % 2) * 0.5) / 7) * TAU).box(0, 6, 0, 7, 9, 6, '#b7c2bb', { top: 0.4 });
        b.at(0, 0, 0, 0, 0, Math.PI / 2).drum(0, -84, 0, 8, 8, 168, 12, '#3d4945');
      });
      m.position.set(0, y + 8, 48);
      return [m, e ? -5 : 5];
    });
    const puffs = Array.from({ length: 10 }, (_, i) => [k.part((b) => b.dome(0, 0, 0, 20, 17, 20, 9, 3, '#8fa79a', { whole: true, glow: 0.14 })), i]);
    const walk = legs(k, C, D);
    let last = -1;
    const face = (s) => {
      const t = Math.floor(s.t * 12);
      if (t === last) return;
      last = t;
      const q = scr.ctx,
        jx = s.hot ? Math.random() * 10 - 5 : 0;
      q.shadowBlur = 0;
      q.fillStyle = '#0c1f1a';
      q.fillRect(0, 0, 256, 160);
      const gr = q.createRadialGradient(128, 70, 10, 128, 80, 150);
      gr.addColorStop(0, 'rgba(134,217,168,.24)');
      gr.addColorStop(1, 'rgba(0,0,0,.35)');
      q.fillStyle = gr;
      q.fillRect(0, 0, 256, 160);
      q.fillStyle = '#a6f0c4';
      if (s.cast) {
        // the sign for what it is about to do
        q.save();
        q.translate(128, 80);
        q.rotate(s.cast * 2);
        q.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * TAU;
          q.moveTo(Math.cos(a) * 17, Math.sin(a) * 17);
          q.arc(0, 0, 62, a, a + 1.05);
          q.arc(0, 0, 17, a + 1.05, a, true);
        }
        q.moveTo(11, 0);
        q.arc(0, 0, 11, 0, 7);
        q.fill();
        q.restore();
      } else {
        for (const e of [-1, 1]) for (let i = -3; i <= 3; i++) for (const m of [-1, 1]) q.fillRect(128 + e * 52 + i * 8 - 5 + jx, 56 + i * 8 * m - 5, 10, 10);
        const op = s.hot ? 8 + (t % 2) * 12 : 5;
        for (let i = 0; i < 9; i++) {
          q.fillRect(38 + i * 20 + jx, 106 - op / 2, 15, 11);
          q.fillRect(38 + i * 20 + jx, 124 + op / 2, 15, 11);
        }
      }
      q.fillStyle = 'rgba(0,0,0,.24)';
      for (let y = t % 2; y < 160; y += 4) q.fillRect(0, y, 256, 1.6);
      if (t % 23 < 2) {
        q.fillStyle = 'rgba(166,240,196,.3)';
        q.fillRect(0, (t * 37) % 140, 256, 14);
      }
      scr.tex.needsUpdate = true;
    };
    return (b, s) => {
      walk(s.walk);
      face(s);
      for (const [m, q] of saws) m.rotation.y += s.dt * 13 * q * (1 + s.cast * 2);
      for (const [m, v] of rolls) m.rotation.x += s.dt * v;
      for (const [m, i] of puffs) {
        const u = (s.t * 0.28 + i / 10) % 1,
          x = i % 2 ? 42 : -42;
        m.position.set(x + Math.sin(i * 3 + u * 4) * 13 * u, 238 + u * 110, -30);
        m.scale.setScalar((0.5 + u * 1.1) * Math.min(1, (1 - u) * 3) + 0.001);
      }
    };
  }

  // ------------------------------------------------------------ WannaCry: a padlock in tears
  function wannacry(T, k) {
    const C = '#b23b38',
      D = '#5d1c1f',
      G = T.enemy;
    const body = k.group();
    k.part((b) => {
      b.box(0, 40, 0, 196, 142, 74, C, { ch: 13 }).box(0, 50, -36, 172, 118, 6, D, { ch: 3 });
      for (const s of [-1, 1]) {
        for (const y of [54, 160]) b.at(s * 80, y, -39, 0, Math.PI / 2).drum(0, 0, 0, 6, 5, 4, 10, '#d9a79a');
        b.at();
        // eyes, sorry for themselves
        b.at(s * 42, 122, -43, 0, 0, s * -0.32)
          .box(0, -10, 0, 44, 22, 4, '#ffe9dd', { glow: 0.95, ch: 2 })
          .box(s * -7, -9, -3, 13, 15, 2, '#3a0a0c')
          .box(0, 12, -2, 50, 8, 6, D)
          .at();
      }
      // the keyhole is a mouth
      b.at(0, 92, -41, 0, Math.PI / 2).drum(0, 0, 0, 17, 17, 2, 18, '#160506');
      b.at().box(0, 52, -41, 30, 36, 2, '#160506', { top: 0.6 });
      for (let i = 0; i < 5; i++) b.tri([-13 + i * 5.4, 100, 44.5], [-10.4 + i * 5.4, 91, 46], [-7.8 + i * 5.4, 100, 44.5], '#fff2e8');
      for (const s of [-1, 1]) b.box(s * 34, 171, 0, 34, 12, 42, '#8f9a98', { ch: 3 });
    }, body);
    const hoop = k.part(
      (b) => b.hoop(0, 0, 0, 58, 14, 0, Math.PI, 20, 10, '#b9c2be').pole([-58, -36, 0], [-58, 0, 0], 14, 14, 10, '#b9c2be').pole([58, -36, 0], [58, 0, 0], 14, 14, 10, '#b9c2be'),
      body,
    );
    const scr = k.screen(118, 27, 256, 60, 0, body);
    scr.mesh.position.set(0, 154, 41);
    const tears = Array.from({ length: 6 }, (_, i) => [
      k.part((b) => b.dome(0, 0, 0, 5.4, 6, 3, 8, 3, '#8fe0ff', { whole: true, glow: 0.85 }).pole([0, 3, 0], [0, 15, 0], 4.4, 0.3, 7, '#8fe0ff', { glow: 0.85 }), body),
      i,
    ]);
    // Chains for arms, a small lock on each.
    const chains = [-1, 1].map((s) => {
      const links = Array.from({ length: 7 }, (_, i) =>
        k.part((b) => {
          if (i < 6) b.at(0, 0, 0, i % 2 ? Math.PI / 2 : 0).hoop(0, 0, 0, 11, 4, 0, TAU, 12, 6, '#8f9a98');
          else b.box(0, -34, 0, 38, 30, 18, G, { ch: 4, glow: 0.12 }).hoop(0, -5, 0, 11, 4, 0, Math.PI, 10, 6, '#b9c2be').box(0, -26, -9.4, 6, 12, 1, '#2a0a0b');
        }),
      );
      return [s, links];
    });
    const walk = legs(k, '#8c2f2d', D, { y: 52, x: 76 });
    let last = -1;
    return (b, s) => {
      walk(s.walk);
      const lift = s.cast ? ease(Math.min(1, s.cast * 1.5)) * (s.cast > 0.92 ? 0 : 1) : 0;
      hoop.position.y = 182 + lift * 40;
      hoop.rotation.y = lift * 0.7;
      body.rotation.z = Math.sin(s.t * 2.2) * 0.03 + (s.hot ? Math.sin(s.t * 26) * 0.012 : 0);
      for (const [m, i] of tears) {
        const u = (s.t * 0.55 + i / 6) % 1,
          q = i % 2 ? 1 : -1;
        m.position.set(q * (50 + (i % 3) * 7), 108 - u * u * 100, 48);
        m.scale.setScalar(Math.min(1, u * 5, (1 - u) * 6) + 0.001);
      }
      for (const [q, links] of chains)
        links.forEach((m, i) => {
          const a = q * (0.75 + Math.sin(s.t * 1.8 + q) * 0.2 + s.cast * 0.9) + Math.sin(s.t * 2.6 - i * 0.6) * 0.07 * i;
          m.position.set(q * 104 + Math.sin(a) * i * 17, 132 - Math.cos(a) * i * 17, 14 + s.cast * i * 7);
          m.rotation.z = a;
        });
      const n = Math.floor(s.t * 4);
      if (n !== last) {
        last = n;
        const left = Math.max(0, 259199 - Math.floor(s.t * 61)),
          p = (v) => String(v).padStart(2, '0'),
          g = scr.ctx;
        g.fillStyle = '#1b0506';
        g.fillRect(0, 0, 256, 60);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `700 41px ${MONO}`;
        g.fillStyle = n % 4 ? '#ff7a6c' : '#ffd2c8';
        g.fillText(`${p(Math.floor(left / 3600))}:${p(Math.floor(left / 60) % 60)}:${p(left % 60)}`, 128, 33);
        scr.tex.needsUpdate = true;
      }
    };
  }

  // ------------------------------------------------------------ Blaster: a shutdown notice on tracks
  function blaster(T, k) {
    const C = '#7f9aa2',
      D = '#2d464f',
      G = T.enemy;
    const treads = [];
    k.part((b) => {
      for (const s of [-1, 1]) {
        b.box(s * 88, 8, 0, 44, 50, 176, D, { ch: 12 });
        for (let i = 0; i < 5; i++)
          b.at(s * 111, 32, -62 + i * 31, 0, 0, (s * -Math.PI) / 2)
            .drum(0, 0, 0, 14, 13, 4, 14, i % 2 ? C : '#5f7a83')
            .at();
        for (let i = 0; i < 6; i++) treads.push([s, i]);
      }
      b.box(0, 30, 6, 142, 40, 140, C, { ch: 8 }).box(0, 70, 14, 120, 12, 100, D, { ch: 4 });
      b.box(0, 34, -65, 120, 6, 2, G, { glow: 0.8, no: 'b' });
      // pods
      for (const s of [-1, 1]) {
        b.box(s * 96, 96, 16, 30, 44, 60, D, { ch: 4 });
        for (let i = 0; i < 6; i++)
          b.at(s * 96 + (i % 2 ? 7 : -7), 104 + Math.floor(i / 2) * 13, -15, 0, Math.PI / 2)
            .drum(0, 0, 0, 5, 5, 3, 10, G, { glow: 0.55 })
            .at();
      }
    });
    const plates = treads.map(([s, i]) => [k.part((b) => b.box(0, 0, 0, 48, 7, 13, '#4d6a74', { ch: 1.5 })), s, i]);
    // the window it hides behind
    const win = k.group();
    win.position.set(0, 144, 2);
    k.part((b) => b.box(0, -62, 8, 208, 130, 16, '#d9d7cb', { ch: 0 }).box(0, -66, 8, 214, 5, 20, '#93a09f').box(0, 67, 8, 214, 5, 20, '#93a09f'), win);
    const scr = k.screen(200, 124, 400, 248, 0, win);
    scr.mesh.position.set(0, 2, 1.2);
    const gun = k.group();
    gun.position.set(0, 74, 56);
    gun.rotation.x = 0.1;
    k.part((b) => {
      b.dome(0, 0, 10, 34, 30, 30, 14, 4, D, { whole: true });
      b.at(0, 0, 0, 0, Math.PI / 2)
        .drum(0, 0, 0, 21, 19, 64, 18, C)
        .drum(0, 58, 0, 27, 27, 18, 18, D)
        .drum(0, 20, 0, 23, 23, 7, 18, G, { glow: 0.4 })
        .drum(0, 76.4, 0, 17, 14, 0.6, 16, '#0c1619');
    }, gun);
    const hot = k.part((b) => b.at(0, 0, -78, 0, Math.PI / 2).drum(0, 0, 0, 16, 4, 3, 16, '#fff0cc', { glow: 1 }), gun);
    let last = -1;
    return (b, s) => {
      for (const [m, q, i] of plates) {
        const u = (i / 6 + s.walk * 0.04) % 1;
        m.position.set(q * 88, 56, 80 - u * 160);
      }
      const recoil = s.reboot > 0 ? Math.max(0, 1 - (s.rebootTime - s.reboot) * 3) : 0;
      gun.position.z = 56 - recoil * 34 - s.cast * 12 + (s.hot ? Math.sin(s.t * 22) * 3 : 0);
      hot.scale.setScalar(0.3 + s.cast * 0.8 + recoil);
      win.position.y = 144 + Math.sin(s.t * 1.7) * 3;
      win.rotation.z = Math.sin(s.t * 1.1) * 0.03 + (s.cast ? Math.sin(s.t * 50) * 0.02 : 0);
      const n = Math.floor(s.t * 5);
      if (n === last) return;
      last = n;
      const g = scr.ctx,
        left = Math.max(0, Math.ceil(s.count));
      g.fillStyle = '#e9e6da';
      g.fillRect(0, 0, 400, 248);
      const gr = g.createLinearGradient(0, 0, 400, 0);
      gr.addColorStop(0, '#b5562f');
      gr.addColorStop(1, '#ffb057');
      g.fillStyle = gr;
      g.fillRect(0, 0, 400, 40);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.font = `700 22px ${SANS}`;
      g.fillText(s.reboot > 0 ? 'Restarting' : 'System Shutdown', 14, 21);
      g.fillStyle = '#d8543c';
      g.fillRect(364, 6, 29, 28);
      // eyes over a clock
      g.fillStyle = '#22333a';
      for (const e of [-1, 1]) {
        g.beginPath();
        g.moveTo(200 + e * 108, 62 - (s.cast ? 6 : 0));
        g.lineTo(200 + e * 34, 82);
        g.lineTo(200 + e * 42, 118);
        g.lineTo(200 + e * 102, 118);
        g.fill();
      }
      g.fillStyle = '#ff8f2e';
      for (const e of [-1, 1]) g.fillRect(200 + e * 62 - 9, 94, 18, 18);
      g.textAlign = 'center';
      g.fillStyle = left <= 10 || s.reboot > 0 ? '#d23c22' : '#22333a';
      g.font = `700 80px ${MONO}`;
      g.fillText(s.reboot > 0 ? '00:00' : `00:${String(Math.min(60, left)).padStart(2, '0')}`, 200, 184);
      scr.tex.needsUpdate = true;
    };
  }

  // ------------------------------------------------------------ Michelangelo: a marble hand that wipes
  function michelangelo(T, k) {
    const M = '#d9d5df',
      S = '#b3adbf',
      V = '#8f87a6',
      G = T.enemy;
    const hand = k.group();
    k.part((b) => {
      // wrist, broken off, and the back of the hand
      b.pole([0, 150, 150], [0, 128, 78], 44, 38, 14, M);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * TAU;
        b.pole([Math.cos(a) * 32, 150 + Math.sin(a) * 32, 146], [Math.cos(a) * 34, 152 + Math.sin(a) * 34, 160 + ((i * 7) % 5) * 7], 13, 4, 5, i % 2 ? S : M);
      }
      b.dome(0, 124, 28, 68, 31, 68, 18, 5, M, { whole: true });
      for (let i = 0; i < 4; i++) b.dome(-48 + i * 32, 128 - Math.abs(i - 1.5) * 4, -26, 19, 18, 20, 10, 3, M, { whole: true });
      // tendons, and cracks that glow
      for (let i = 0; i < 4; i++) b.pole([-48 + i * 32, 141, -20], [-15 + i * 10, 149, 62], 5, 6, 6, M);
      for (const c of [
        [
          [-52, 138, 6],
          [-30, 151, 20],
          [-34, 154, 42],
          [-10, 155, 58],
        ],
        [
          [44, 142, 0],
          [36, 150, 22],
          [52, 141, 44],
        ],
        [
          [-6, 156, 20],
          [10, 155.6, 36],
        ],
      ])
        for (let i = 1; i < c.length; i++) b.pole(c[i - 1], c[i], 2.4, 1.6, 4, G, { glow: 0.95 });
      // the eye in the back of it
      b.at(4, 152, -4, 0, 0.85)
        .drum(0, 0, 0, 27, 22, 6, 18, V)
        .dome(0, 3, 0, 19, 13, 19, 14, 5, '#f8f4ff', { glow: 0.8, paint: (u, v) => (v > 2 ? (v > 3 ? '#241440' : G) : '#f8f4ff') });
      b.at();
    }, hand);
    // Four fingers and a thumb, each in three pieces, walking.
    const fingers = [];
    for (let i = 0; i < 5; i++) {
      const thumb = i === 4;
      const g = k.group(hand);
      if (thumb) g.position.set(72, 112, -34);
      else g.position.set(-48 + i * 32, 126 - Math.abs(i - 1.5) * 4, 28);
      if (thumb) g.rotation.y = 1.15;
      else g.rotation.y = (i - 1.5) * 0.24;
      const L = thumb
          ? [46, 42, 30]
          : [
              [48, 44, 30],
              [58, 52, 34],
              [60, 54, 34],
              [54, 48, 32],
            ][i],
        r = thumb ? 18 : 16;
      k.part((b) => {
        const p0 = [0, 0, 0],
          p1 = [0, L[0] * 0.34, -L[0] * 0.9],
          p2 = [0, p1[1] - L[1] * 0.72, p1[2] - L[1] * 0.62],
          p3 = [0, p2[1] - L[2] * 1.35, p2[2] - L[2] * 0.02];
        b.pole(p0, p1, r, r - 1.5, 10, M)
          .dome(p1[0], p1[1], p1[2], r - 0.5, r - 0.5, r - 0.5, 10, 3, S, { whole: true })
          .pole(p1, p2, r - 1.5, r - 3, 10, M)
          .dome(p2[0], p2[1], p2[2], r - 2.4, r - 2.4, r - 2.4, 10, 3, S, { whole: true })
          .pole(p2, p3, r - 3, r - 6, 10, M)
          .dome(p3[0], p3[1], p3[2], r - 6, r - 5, r - 6, 9, 3, M, { whole: true });
        b.at(0, (p2[1] + p3[1]) / 2 - 8, p2[2] - r + 4, 0, 0.05).box(0, -8, 0, 13, 20, 3, '#f0ecf6', { ch: 3 });
        if (i === 2) {
          // a ring, with a floppy for a stone
          b.at(0, p1[1] * 0.5, p1[2] * 0.5, 0, 1.2).drum(0, -5, 0, r + 2, r + 2, 9, 14, '#d8b65a', { glow: 0.15 });
          b.at(0, p1[1] * 0.5 + r + 1, p1[2] * 0.5, 0, 1.0)
            .box(0, 0, 0, 30, 30, 4, '#33415f')
            .box(0, 17, -2.4, 15, 12, 1, '#d5d1de')
            .box(0, 3, -2.4, 20, 11, 1, G, { glow: 0.6 });
        }
      }, g);
      fingers.push([g, i, thumb]);
    }
    return (b, s) => {
      const c = s.cast ? ease(s.cast) : 0,
        w = s.after ? Math.sin(s.after * Math.PI) : 0;
      // up, then one long sweep across the lane
      hand.position.set(c * -70 + (s.after ? (1 - s.after) * -70 + Math.sin(s.after * Math.PI * 1.5) * 120 : 0), c * 42 + w * 18, w * 60);
      hand.rotation.set(-c * 0.4 + w * 0.35 + Math.sin(s.walk) * 0.03, 0, c * 0.35 - w * 0.3 + Math.sin(s.walk * 0.5) * 0.03);
      for (const [g, i, thumb] of fingers) {
        const a = Math.sin(s.walk * 1.1 + i * 1.5);
        g.rotation.x = (s.hot ? Math.sin(s.t * 15 + i * 1.3) * 0.3 : a * 0.18) - c * 0.5;
        g.rotation.z = thumb ? a * 0.12 : 0;
      }
    };
  }

  // ------------------------------------------------------------ Stuxnet: centrifuges, all readings normal
  function stuxnet(T, k) {
    const C = '#a9ad9c',
      D = '#4c4a38',
      G = T.enemy;
    k.part((b) => {
      b.drum(0, 44, 0, 104, 92, 20, 26, D)
        .drum(0, 64, 0, 92, 88, 6, 26, G, { glow: 0.3 })
        .drum(0, 70, 0, 38, 34, 120, 18, C)
        .drum(0, 190, 0, 34, 14, 24, 18, D)
        .drum(0, 214, 0, 6, 5, 18, 8, C)
        .dome(0, 236, 0, 9, 9, 9, 10, 3, TONE.red, { whole: true, glow: 1, limb: 230 });
      for (let i = 0; i < 10; i++)
        b.at(0, 50, 0, (i / 10) * TAU + 0.16)
          .box(0, 0, -99, 30, 10, 3, i % 2 ? '#e4c83e' : '#26231a')
          .at();
    });
    const ring = k.group();
    const tubes = [];
    k.part((b) => {
      for (const y of [84, 206])
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU,
            c = ((i + 1) / 24) * TAU;
          b.pole([Math.sin(a) * 74, y, Math.cos(a) * 74], [Math.sin(c) * 74, y, Math.cos(c) * 74], 5, 5, 6, D);
        }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        b.pole([Math.sin(a) * 74, 206, Math.cos(a) * 74], [0, 196, 0], 4, 4, 6, '#77745f');
      }
    }, ring);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const m = k.part((b) => {
        b.drum(0, 0, 0, 17, 17, 10, 14, D)
          .drum(0, 10, 0, 19, 19, 96, 14, i % 2 ? '#c9ccbd' : C)
          .drum(0, 106, 0, 19, 8, 12, 14, D);
        for (let e = 0; e < 3; e++) b.box(0, 24 + e * 28, -18, 6, 14, 4, G, { glow: 0.85 }).box(0, 24 + e * 28, 18, 6, 14, 4, D);
      }, ring);
      m.position.set(Math.sin(a) * 74, 90, Math.cos(a) * 74);
      tubes.push([m, i]);
    }
    // A gauge that says what you want to hear.
    const dial = k.group();
    dial.position.set(0, 140, 104);
    k.part(
      (b) =>
        b
          .at(0, 0, 0, 0, Math.PI / 2)
          .drum(0, -10, 0, 50, 50, 12, 26, D)
          .drum(0, 2, 0, 52, 47, 5, 26, C)
          .at()
          .box(0, -50, 12, 16, 60, 20, D),
      dial,
    );
    const scr = k.screen(88, 88, 200, 200, 0, dial);
    scr.mesh.position.set(0, 0, 8);
    const feet = legs(k, '#77745f', D, { y: 50, x: 84, up: 62, down: 104 });
    let last = -1,
      speed = 1;
    return (b, s) => {
      feet(s.walk);
      const fast = s.cast || s.fake > 9;
      speed += ((fast ? 9 : s.hot ? 3 : 1) - speed) * Math.min(1, s.dt * 3);
      ring.rotation.y += s.dt * 0.55 * speed;
      for (const [m, i] of tubes) {
        m.rotation.y -= s.dt * 7 * speed;
        m.rotation.z = speed > 3 ? Math.sin(s.t * 40 + i) * 0.03 : 0;
      }
      const n = Math.floor(s.t * 10);
      if (n === last) return;
      last = n;
      const g = scr.ctx,
        a = Math.PI * (0.8 + 1.4 * clamp(speed / 9.5, 0.1, 1) + (Math.random() - 0.5) * 0.03);
      g.clearRect(0, 0, 200, 200);
      g.fillStyle = '#f2f3e4';
      g.beginPath();
      g.arc(100, 100, 99, 0, 7);
      g.fill();
      g.lineWidth = 17;
      for (const [p, q, c] of [
        [0.8, 1.7, '#7fae3a'],
        [1.7, 1.95, '#e0b23a'],
        [1.95, 2.2, '#d2432c'],
      ]) {
        g.strokeStyle = c;
        g.beginPath();
        g.arc(100, 100, 80, p * Math.PI, q * Math.PI);
        g.stroke();
      }
      g.strokeStyle = '#26231a';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(100, 100);
      g.lineTo(100 + Math.cos(a) * 74, 100 + Math.sin(a) * 74);
      g.stroke();
      g.fillStyle = '#26231a';
      g.beginPath();
      g.arc(100, 100, 11, 0, 7);
      g.fill();
      g.textAlign = 'center';
      g.font = `700 27px ${MONO}`;
      g.fillStyle = '#4d7a1a';
      g.fillText('NORMAL', 100, 158);
      scr.tex.needsUpdate = true;
    };
  }

  // ------------------------------------------------------------ the Morris Worm
  function morris(T, k) {
    const S = '#c05a3c',
      D = '#5a1f17',
      G = T.enemy,
      BONE = '#ffe9d2';
    const N = 15;
    const seg = Array.from({ length: N }, (_, i) =>
      k.part((b) => {
        const r = 52 - Math.max(0, i - 3) * 2.1;
        b.at(0, 0, 0, 0, Math.PI / 2)
          .drum(0, -13, 0, r * 0.9, r, 9, 18, S, { open: true })
          .drum(0, -4, 0, r, r, 9, 18, mix(S, D, 0.25), { open: true })
          .drum(0, 5, 0, r, r * 0.88, 9, 18, S, { open: true });
        b.drum(0, 13, 0, r * 0.88, r * 0.88, 4, 18, G, { open: true, glow: 0.55 });
        for (let e = 0; e < 9; e++) {
          const a = (e / 9) * TAU + i * 0.3;
          b.at(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96, 0, 0, 0, a - Math.PI / 2).box(0, -2, 0, 9, 15, 8, D, { top: 0.1 });
        }
        b.at();
      }),
    );
    const head = k.group();
    k.part((b) => {
      b.at(0, 0, 0, 0, Math.PI / 2)
        .drum(0, -20, 0, 50, 62, 26, 20, S, { open: true })
        .drum(0, 6, 0, 62, 60, 10, 20, mix(S, D, 0.3), { open: true });
      b.drum(0, 15, 0, 60, 34, -20, 20, D, { open: true }).drum(0, -4, 0, 36, 10, -14, 18, G, { glow: 0.9, open: true }).drum(0, -20, 0, 16, 2, 1, 14, '#fff0c8', { glow: 1 });
      // eight eyes round the rim, for eight ways in
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.39;
        b.at(Math.cos(a) * 60, Math.sin(a) * 60, -6)
          .dome(0, 0, 0, 9, 9, 7, 9, 3, T.eye, { whole: true, glow: 0.95 })
          .box(0, -3, -7, 4, 6, 1.4, '#3a0c08');
      }
      b.at();
    }, head);
    const jaws = [0, 1].map((ring) => {
      const g = k.group(head);
      k.part((b) => {
        const n = ring ? 10 : 14,
          r = ring ? 33 : 52,
          l = ring ? 22 : 33;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU,
            p = (q, e) => [Math.cos(a + e) * q, Math.sin(a + e) * q],
            w = 2.2 / n;
          const [A, B, C] = [p(r, -w * 0.5), p(r, w * 0.5), p(r - l, 0)],
            z = ring ? 4 : 15;
          b.tri([A[0], A[1], z], [B[0], B[1], z], [C[0], C[1], z + 9], BONE).tri([B[0], B[1], z - 5], [A[0], A[1], z - 5], [C[0], C[1], z + 9], '#cfae92');
        }
      }, g);
      return g;
    });
    const path = (u, t, out) => {
      // from under the floor behind, up and over, and down to the crowd
      const a = u * 1.22;
      out.set(Math.sin(t * 1.3 - u * 5.2) * (20 + u * 34), -70 + Math.sin(a * 1.75 + 0.18) * 232 + 14 * Math.sin(t * 1.9 - u * 3), 96 - u * 330 + Math.cos(u * 5) * 16);
      return out;
    };
    const P = new THREE.Vector3(),
      Q = new THREE.Vector3();
    const body = k.group();
    for (const m of [...seg, head]) body.add(m);
    return (b, s) => {
      // It loses a third of its length each time it splits.
      const len = [1, 0.8, 0.62][b.split || 0] || 1,
        live = Math.round(N * len);
      const lunge = s.hot ? Math.max(0, Math.sin(s.t * 7)) * 26 : 0;
      const at = (i, o) => path(0.1 + ((i + 1) / N) * 0.93, s.t, o);
      seg.forEach((m, i) => {
        m.visible = i < live;
        if (!m.visible) return;
        at(i, P);
        at(i - 1, Q);
        m.position.copy(P);
        m.position.z += lunge * (1 - i / N);
        m.lookAt(Q.x * 2 - P.x + body.parent.position.x * 0, Q.y, Q.z);
        m.quaternion.setFromUnitVectors(
          Q.clone().set(0, 0, 1),
          at(i - 1, new THREE.Vector3())
            .sub(P)
            .normalize(),
        );
        m.scale.setScalar(1 + Math.sin(s.t * 5 - i * 0.9) * 0.045);
      });
      at(-1, P);
      head.position.set(P.x, P.y + 2, P.z + 18 + lunge);
      head.rotation.set(0.22 + Math.sin(s.t * 1.7) * 0.1, Math.sin(s.t * 1.1) * 0.28, Math.sin(s.t * 0.8) * 0.2);
      jaws[0].rotation.z = s.t * (s.hot ? 5 : 0.8);
      jaws[1].rotation.z = -s.t * (s.hot ? 7 : 1.1);
      jaws[0].scale.setScalar(s.hot ? 0.9 + Math.sin(s.t * 17) * 0.1 : 1);
    };
  }

  CT.bosses = [iloveyou, mirai, zeus, melissa, chernobyl, wannacry, blaster, michelangelo, stuxnet, morris];
})();
