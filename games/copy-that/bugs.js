// Copy That: the ten kinds of bug, one a sector. Each is drawn hundreds of times, so every kind
// has a close version and a far one with few corners. They face the camera (down the lane), about
// 15 across. make(T, far) gets the sector's colours: shell, shellDark, eye and enemy (its glow).
(() => {
  const CT = globalThis.CopyThat;
  const { Build, mix } = CT;

  /** Three pairs of bent legs, or one pair of plain ones for the far version. */
  function legs(b, col, far, { y = 4.6, w = 5.5, out = 12.4, z0 = 4.4, gap = 5, n = 3 } = {}) {
    if (far) {
      for (const s of [-1, 1]) {
        b.quad([s * w, y * 0.8, 5], [s * (out - 1), 0, 7], [s * (out - 1), 0, 4], [s * w, y * 0.8, 1], col, 0, s);
        b.quad([s * (out - 1), 0, 7], [s * w, y * 0.8, 5], [s * w, y * 0.8, 1], [s * (out - 1), 0, 4], col, 0, s);
      }
      return;
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const z = z0 - i * gap;
        const lim = s * (i % 2 ? -1 : 1);
        const k = [s * w, y, -z];
        const m = [s * (w + (out - w) * 0.64), y + 1.5, -z + (i - 1) * 2];
        const f = [s * out, 0, -z + (i - 1) * 4];
        for (const [p, q] of [
          [k, m],
          [m, f],
        ]) {
          b.quad([p[0], p[1], p[2] + 0.8], [q[0], q[1], q[2] + 0.8], [q[0], q[1] + 0.9, q[2] - 0.8], [p[0], p[1] + 0.9, p[2] - 0.8], col, 0, lim);
          b.quad([q[0], q[1], q[2] + 0.8], [p[0], p[1], p[2] + 0.8], [p[0], p[1] + 0.9, p[2] - 0.8], [q[0], q[1] + 0.9, q[2] - 0.8], col, 0, lim);
        }
      }
    }
  }
  /** A quad that shows from both sides. */
  const both = (b, p, col, glow, limb) => b.quad(...p, col, glow, limb).quad(p[3], p[2], p[1], p[0], col, glow, limb);
  const eyes = (b, x, y, z, w, h, col, limb = 0) => {
    for (const s of [-1, 1]) b.box(s * x, y, z, w, h, 1.4, col, { glow: 1, limb, no: 'b' });
  };

  const KINDS = [
    // Spam Folder: junk mail with legs, and a heart for a seal
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.at(0, 5.4, 1, 0, -0.5);
      b.box(0, -4, 0, 17, 11, far ? 3 : 4, S, { no: 'b' });
      b.tri([-8.5, 7, 2.3], [0, 0.6, 2.9], [8.5, 7, 2.3], mix(S, '#ffffff', 0.3));
      b.tri([-3, 1.6, 3.1], [0, -1.8, 3.1], [3, 1.6, 3.1], G, 0.9);
      if (!far) for (const s of [-1, 1]) b.box(s * 1.5, 1.4, -2.6, 3, 2, 1, G, { glow: 0.9, no: 'b' });
      b.at();
      eyes(b, 4.7, 9.6, -1.4, 2.6, 2.8, E);
      legs(b, D, far, { y: 3.4, w: 6 });
    },
    // Login: hijacked cameras on four legs
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.box(0, 4, 2, 11, 9, 14, S, { ch: far ? 0 : 1.6, no: 'b' });
      b.box(0, 13, 1, 13, 1.4, 17, mix(S, '#ffffff', 0.25), { no: 'b' });
      if (far) b.box(0, 5, -6, 7.4, 7, 2, E, { glow: 1, no: 'b' });
      else {
        b.at(0, 8.4, -5, 0, Math.PI / 2);
        b.drum(0, 0, 0, 5, 5.4, 3, 10, D);
        b.drum(0, 3, 0, 3.6, 3, 0.8, 10, E, { glow: 1 });
        b.at();
        b.box(4.2, 14, 4, 1, 6, 1, D);
        b.box(4.2, 20, 4, 1.8, 1.8, 1.8, G, { glow: 1 });
      }
      legs(b, D, far, { n: 2, z0: 5, gap: 8, y: 5 });
    },
    // Spreadsheet: crabs that live in a cell
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.box(0, 3, 1, 15, 7, 13, S, { ch: far ? 0 : 1.4, no: 'b' });
      b.quad([-5, 10.2, 5], [5, 10.2, 5], [5, 10.2, -7], [-5, 10.2, -7], G, 0.42);
      if (!far) {
        b.box(0, 10.2, 1, 1, 0.8, 11, D, { no: 'b' });
        b.box(0, 10.2, 1, 9, 0.8, 1, D, { no: 'b' });
      }
      for (const s of [-1, 1]) {
        b.box(s * 3.2, 9, -6.4, 1, 3.6, 1, D);
        b.box(s * 3.2, 12, -6.4, 2.8, 2.6, 2, E, { glow: 1, no: 'b' });
        // claws up
        b.box(s * 10, 4, -6, 4.2, 4, 4, G, { glow: 0.18, limb: s, no: 'b' });
        if (!far) {
          b.box(s * 11.4, 8, -6, 1.6, 4.6, 2.6, G, { glow: 0.18, limb: s, top: 0.4 });
          b.box(s * 8.6, 8, -6, 1.6, 3.6, 2.6, G, { glow: 0.18, limb: s, top: 0.4 });
        }
      }
      legs(b, D, far, { y: 4, w: 7, out: 12 });
    },
    // Group Chat: bees. Melissa is Greek for honeybee.
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      const n = far ? 6 : 10;
      b.dome(0, 9.4, 3, 6.4, 6, 9, n, far ? 2 : 3, S, { whole: true, paint: (u, v) => ((v + 12) % 2 ? D : S), shine: (u, v) => ((v + 12) % 2 ? 0 : 0.16) });
      b.dome(0, 10, -6.4, 4.6, 4.6, 4, far ? 6 : 8, 2, D, { whole: !far });
      eyes(b, 2.4, 9.4, -10, 2.6, 2.8, E);
      for (const s of [-1, 1]) {
        both(
          b,
          [
            [s * 2, 14.6, 2],
            [s * 14, 17, 4.4],
            [s * 13, 17, -5],
            [s * 2, 14.6, -2.6],
          ],
          mix(G, '#ffffff', 0.55),
          0.4,
          s * 3,
        );
        if (far) continue;
        b.box(s * 1.6, 14, -8.4, 0.8, 4.4, 0.8, D);
        for (let i = 0; i < 2; i++) b.box(s * 2.6, 1.6, -2 + i * 5, 0.9, 5, 0.9, D, { limb: s });
      }
      b.pole([0, 9, 11], [0, 7.4, 16], 1.4, 0.2, 5, G, { glow: 0.7 });
    },
    // Motherboard: beetles with a lit seam between the wing cases
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      if (far) {
        b.dome(0, 2.4, 0, 7.4, 7.6, 8.4, 6, 2, S, { shine: (u, v) => (v ? 0.3 : 0.03) });
        eyes(b, 2.7, 3.4, -7.6, 2.4, 2.6, E);
        legs(b, D, true);
        return;
      }
      const seam = (u, v) => (u === 4 || u === 5) && v < 2;
      b.dome(0, 2.6, 0.8, 7.6, 8, 8.2, 10, 3, S, { paint: (u, v) => (seam(u, v) ? G : v === 0 ? D : S), shine: (u, v) => (seam(u, v) ? 0.5 : 0) });
      b.box(0, 9.3, 2, 1.1, 1.5, 9.5, G, { glow: 0.85, no: 'b' });
      for (const s of [-1, 1]) b.box(s * 4.1, 7.2, 2.4, 1.6, 1.5, 3.4, G, { glow: 0.55 });
      b.box(0, 2.2, -8.2, 8.4, 5.2, 4.6, D, { ch: 1.2 });
      for (const s of [-1, 1]) {
        b.box(s * 2.5, 4.2, -10.2, 3, 3.2, 1.6, E, { glow: 1 });
        b.box(s * 1.9, 1.2, -11, 1.1, 1.8, 3, mix(G, '#ffffff', 0.3));
      }
      legs(b, D, false);
    },
    // Terms and Conditions: silverfish, the ones that eat paper
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      const n = far ? 3 : 6;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const w = 11.4 - t * 6.4;
        b.box(0, 1.6 + (i % 2) * 0.3, -6 + t * 17, w, 6.4 - t * 3, 18 / n + 0.6, i % 2 ? mix(S, G, 0.4) : S, { ch: far ? 0 : 1.2, glow: i % 2 ? 0.16 : 0, no: 'b' });
      }
      eyes(b, 2.9, 4, -9.8, 2.6, 2.8, E);
      for (const s of [-1, 1]) {
        both(
          b,
          [
            [s * 2, 6, 9.6],
            [s * 2.8, 6, 9.6],
            [s * 9, 12, 14],
            [s * 8.4, 12, 14],
          ],
          G,
          0.6,
          s * 2,
        );
        both(
          b,
          [
            [s * 1, 2.4, -11],
            [s * 2, 2.4, -11],
            [s * 6, 3.4, -20],
            [s * 5.4, 3.4, -20],
          ],
          G,
          0.5,
          0,
        );
      }
      legs(b, D, far, { y: 3, w: 4.6, out: 10, z0: 7, gap: 5 });
    },
    // Pop-Ups: windows that walk
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.at(0, 4, 0, 0, -0.12);
      b.box(0, 0, 0, 17, 14, far ? 2 : 3, S, { no: 'b' });
      b.quad([-7.6, 1, 1.8], [7.6, 1, 1.8], [7.6, 9.6, 1.8], [-7.6, 9.6, 1.8], '#fff3df', 0.2);
      b.quad([-8.5, 10.4, 1.9], [8.5, 10.4, 1.9], [8.5, 14, 1.9], [-8.5, 14, 1.9], G, 0.55);
      b.box(6.6, 11, -1.8, 2.4, 2.4, 0.6, E, { glow: 1, no: 'b' });
      for (const s of [-1, 1]) b.box(s * 3.4, 5.4, -1.8, 2.6, 3, 0.6, D, { no: 'b' });
      if (!far) for (let i = -2; i < 3; i++) b.tri([i * 2.8 - 1.4, 4.2, 2], [i * 2.8, 1.8, 2], [i * 2.8 + 1.4, 4.2, 2], D);
      else b.quad([-6, 2.2, 1.95], [6, 2.2, 1.95], [6, 3.8, 1.95], [-6, 3.8, 1.95], D);
      b.at();
      for (const s of [-1, 1]) {
        b.box(s * 4, 0, 0, 2, 5, 2, D, { limb: s, no: 'tb' });
        if (!far)
          both(
            b,
            [
              [s * 8.4, 8, 0],
              [s * 13, 4.6, 3],
              [s * 13, 6.2, 3],
              [s * 8.4, 10, 0],
            ],
            D,
            0,
            s,
          );
      }
    },
    // Backups: moths. The first computer bug on record was a moth, taped into a logbook in 1947.
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.dome(0, 4, 2, 3.4, 4.4, 9, far ? 5 : 8, 2, D, { whole: !far });
      for (const s of [-1, 1]) {
        const w = [
          [s * 1.4, 9, 7.4],
          [s * 15, 7, 3],
          [s * 12, 7, -8],
          [s * 1.4, 9, -7],
        ];
        both(b, w, S, 0.06, s * 3);
        if (far)
          both(
            b,
            [
              [s * 6, 8.7, 4],
              [s * 10, 8.2, 3],
              [s * 9.4, 8.2, -1],
              [s * 6, 8.7, -1],
            ],
            G,
            0.8,
            s * 3,
          );
        else {
          both(
            b,
            [
              [s * 1.4, 7.4, -5],
              [s * 11, 5, -7],
              [s * 8.4, 4.6, -15],
              [s * 1.4, 7, -12],
            ],
            mix(S, D, 0.4),
            0.05,
            s * 3,
          );
          b.quad([s * 6, 8.9, 4], [s * 10, 8.3, 3], [s * 9.4, 8.3, -1], [s * 6, 8.9, -1], G, 0.85, s * 3);
          b.quad([s * 9.4, 8.3, -1], [s * 10, 8.3, 3], [s * 6, 8.9, 4], [s * 6, 8.9, -1], G, 0.85, s * 3);
          both(
            b,
            [
              [s * 1, 9, 8.6],
              [s * 1.8, 9, 8.6],
              [s * 7, 13.4, 13],
              [s * 5.8, 14, 13],
            ],
            G,
            0.35,
            0,
          );
        }
      }
      b.dome(0, 6, -6.8, 4, 4, 3.4, far ? 5 : 8, 2, mix(S, '#ffffff', 0.35));
      eyes(b, 2.2, 6.4, -10, 2.2, 2.6, E);
    },
    // Sandbox: scorpions
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      b.dome(0, 2.4, 0, 6.6, 5.2, 8, far ? 6 : 9, 2, S, { paint: (u, v) => (v ? mix(S, G, 0.3) : S) });
      eyes(b, 2, 4, -7.6, 2, 2.2, E);
      const tail = [
        [0, 4, 7],
        [0, 8, 13],
        [0, 15, 14],
        [0, 20, 9],
        [0, 21, 3],
      ];
      for (let i = 0; i < 4; i++) b.pole(tail[i], tail[i + 1], 2.5 - i * 0.3, 2.2 - i * 0.3, far ? 3 : 6, i % 2 ? D : S);
      b.pole([0, 21, 4], [0, 15.6, -1], 2.2, 0.2, far ? 4 : 6, G, { glow: 1 });
      for (const s of [-1, 1]) {
        if (!far) b.pole([s * 4, 4, -5], [s * 10, 5, -8], 1.2, 1.2, 4, D, { limb: s });
        b.box(s * 11, 3.4, -11, 4.6, 3.6, 5.4, S, { limb: s, no: 'b' });
        if (!far) for (const e of [-1, 1]) b.box(s * 11 + e * 1.5, 3.8, -15.4, 1.3, 2.4, 4.6, G, { glow: 0.4, limb: s });
      }
      legs(b, D, far, { y: 3.6, out: 12, z0: 4 });
    },
    // Kernel: young worms, half out of the floor
    (b, T, far) => {
      const { shell: S, shellDark: D, eye: E, enemy: G } = T;
      const n = far ? 6 : 9;
      const seg = far ? 2 : 4;
      for (let i = 0; i < seg; i++) {
        const t = i / seg;
        const h = 15 / seg;
        b.drum(0, t * 15, 3 - t * t * 5, 6.4 - t * 1.6, 6.2 - t * 1.2, h, n, i % 2 ? mix(S, G, 0.35) : S, { open: true, glow: i % 2 ? 0.14 : 0 });
        if (!far) b.drum(0, t * 15 + h - 0.6, 3 - t * t * 5, 6.7 - t * 1.4, 6.7 - t * 1.4, 0.9, n, D, { open: true });
      }
      b.at(0, 15, -1.4, 0, 0.75);
      b.drum(0, 0, 0, 5.6, 6.2, 3.4, n, S, { open: true });
      b.drum(0, 2.6, 0, 5.6, 2, 0.4, n, G, { glow: 1 });
      if (!far)
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          b.at(0, 15, -1.4, 0, 0.75).tri(
            [Math.sin(a - 0.25) * 5.8, 3.4, Math.cos(a - 0.25) * 5.8],
            [Math.sin(a + 0.25) * 5.8, 3.4, Math.cos(a + 0.25) * 5.8],
            [Math.sin(a) * 3, 6, Math.cos(a) * 3],
            E,
          );
        }
      b.at();
    },
  ];

  CT.bug = (kind, T, far) => {
    const b = new Build();
    KINDS[kind](b, T, far);
    return b.done();
  };
})();
