// Copy That: the ten sectors. THEMES holds each one's colours; FLOORS paints a floor tile (1024
// units square, laid edge to edge); ROOMS builds the scenery.
//
// A room is given a kit k (made in look.js):
//   k.b                     a Build for everything that stands still
//   k.shade(x, z, w, d)     a soft shadow on the floor under something that size
//   k.pic(w, h, draw, at)   a painted panel: draw(ctx, W, H) in pixels; at: x y z ry rx rz, flat (lies
//                           on its back), glow (0 to 1), key (the same picture again costs nothing)
//   k.text(words, h, at)    the same for a line of lettering h tall; at.col is its colour
//   k.part(fn)              a separate mesh, for things that move: fn gets its own Build
//   k.anim(fn)              fn(time, dt) every frame
//   k.R()                   the room's own dice, so it looks the same every time
// The side columns reach x = 540 either side up to z = 1230: keep scenery outside that. Past 1260
// the lane alone needs room (x = 290).
(() => {
  const CT = globalThis.CopyThat;
  const { rng, mix, round, heart, TONE } = CT;
  const TAU = Math.PI * 2;
  const MONO = '"Azeret Mono", ui-monospace, Consolas, monospace';
  const SANS = '"Segoe UI", Arial, sans-serif';

  // floor: the ground; fog: what it fades into; far: the sky at the end; enemy: the light the bugs
  // give off; shell, shellDark, eye: the bugs; low, high, rim: the light from below, above, behind.
  const THEMES = [
    {
      floor: '#1d1424',
      fog: '#170f1d',
      far: '#3d2439',
      enemy: '#ff8fa3',
      shell: '#b8566d',
      shellDark: '#5c2a3c',
      eye: '#ffe3e8',
      low: [0.2, 0.17, 0.25],
      high: [0.5, 0.43, 0.52],
      rim: [0.36, 0.2, 0.3],
    },
    {
      floor: '#0c1626',
      fog: '#0a1220',
      far: '#1b3352',
      enemy: '#5fc3f5',
      shell: '#3f6186',
      shellDark: '#1d2e44',
      eye: '#ff6a55',
      low: [0.15, 0.2, 0.29],
      high: [0.4, 0.47, 0.56],
      rim: [0.16, 0.3, 0.42],
    },
    {
      floor: '#12211a',
      fog: '#0f1c16',
      far: '#2b4836',
      enemy: '#ecc75a',
      shell: '#a8873a',
      shellDark: '#57431c',
      eye: '#fff3c8',
      low: [0.17, 0.21, 0.17],
      high: [0.47, 0.49, 0.42],
      rim: [0.36, 0.32, 0.16],
    },
    {
      floor: '#171536',
      fog: '#121030',
      far: '#3a3274',
      enemy: '#ea86dc',
      shell: '#c060b4',
      shellDark: '#3c1f52',
      eye: '#ffe0ff',
      low: [0.2, 0.19, 0.32],
      high: [0.47, 0.45, 0.6],
      rim: [0.34, 0.22, 0.42],
    },
    {
      floor: '#10231f',
      fog: '#0e1d1f',
      far: '#1a3432',
      enemy: '#7ed3a2',
      shell: '#4aa67e',
      shellDark: '#225a4a',
      eye: '#dcffe9',
      low: [0.17, 0.23, 0.25],
      high: [0.42, 0.5, 0.5],
      rim: [0.2, 0.36, 0.32],
    },
    {
      floor: '#2a2119',
      fog: '#1e1610',
      far: '#54402d',
      enemy: '#f0605a',
      shell: '#a83c3c',
      shellDark: '#4d1a1d',
      eye: '#ffd9c9',
      low: [0.25, 0.2, 0.16],
      high: [0.56, 0.5, 0.43],
      rim: [0.4, 0.24, 0.16],
    },
    {
      floor: '#16394a',
      fog: '#12303f',
      far: '#4f8796',
      enemy: '#ffb057',
      shell: '#cd8132',
      shellDark: '#6b3f17',
      eye: '#fff0d0',
      low: [0.17, 0.25, 0.31],
      high: [0.48, 0.55, 0.57],
      rim: [0.36, 0.34, 0.26],
    },
    {
      floor: '#24232d',
      fog: '#1a1922',
      far: '#5a5466',
      enemy: '#b49cf2',
      shell: '#8b7cc0',
      shellDark: '#473c68',
      eye: '#f1eaff',
      low: [0.22, 0.21, 0.27],
      high: [0.52, 0.5, 0.55],
      rim: [0.3, 0.27, 0.4],
    },
    {
      floor: '#4b3d29',
      fog: '#2f2619',
      far: '#937a53',
      enemy: '#c5e85c',
      shell: '#7d9a35',
      shellDark: '#3f5218',
      eye: '#f7ffd0',
      low: [0.28, 0.23, 0.17],
      high: [0.6, 0.54, 0.42],
      rim: [0.34, 0.36, 0.16],
    },
    {
      floor: '#0c0a0e',
      fog: '#0a070b',
      far: '#431814',
      enemy: '#ff7d4d',
      shell: '#a8452b',
      shellDark: '#4a1a14',
      eye: '#ffe6c9',
      low: [0.17, 0.12, 0.15],
      high: [0.42, 0.36, 0.38],
      rim: [0.5, 0.2, 0.1],
    },
  ];

  // ============================================================ floors
  const N = 1024;
  /** Two canvases: the floor's colours, and where light runs along it (red: how much, green: how
   * far along). f gets { a, b, R, wrap }: wrap(ctx, fn) repeats a shape over the tile's edges. */
  function tile(size, seed, base, f) {
    const mk = (s) => {
      const c = document.createElement('canvas');
      c.width = c.height = s;
      return c;
    };
    const A = mk(size);
    const a = A.getContext('2d');
    a.scale(size / N, size / N);
    a.fillStyle = base;
    a.fillRect(0, 0, N, N);
    let B = null;
    const wrap = (g, fn) => {
      for (const x of [-N, 0, N]) {
        for (const y of [-N, 0, N]) {
          g.save();
          g.translate(x, y);
          fn(g);
          g.restore();
        }
      }
    };
    const R = rng(seed);
    f({
      a,
      get b() {
        if (!B) {
          B = mk(1024);
          B.getContext('2d').fillRect(0, 0, N, N);
        }
        return B.getContext('2d');
      },
      R,
      wrap,
    });
    // Fine wear, so nothing is flat.
    for (let i = 0; i < 2200; i++) {
      a.fillStyle = R() < 0.5 ? 'rgba(255,255,255,.016)' : 'rgba(0,0,0,.055)';
      const s = 2 + R() * 14;
      a.fillRect(R() * N, R() * N, s, s * (0.2 + R()));
    }
    return [A, B];
  }
  /** Writes a run of light into the second canvas. */
  function glowLine(b, wrap, pts, w) {
    let len = 0;
    const seg = pts.slice(1).map((p, i) => {
      const q = pts[i];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const s = [q, p, len, d];
      len += d;
      return s;
    });
    wrap(b, (g) => {
      g.lineWidth = w;
      for (const [q, p, s, d] of seg) {
        for (let e = 0; e < d; e += 6) {
          const at = (t) => [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t];
          g.strokeStyle = `rgb(255,${Math.round(((s + e) / len) * 255)},0)`;
          g.beginPath();
          g.moveTo(...at(e / d));
          g.lineTo(...at(Math.min(1, (e + 6.8) / d)));
          g.stroke();
        }
      }
    });
  }

  const LAW =
    'THE PARTY OF THE FIRST PART HEREINAFTER THE USER SHALL NOT WITHSTANDING ANY CLAUSE TO THE CONTRARY INDEMNIFY THE SUPPLIER ITS HEIRS AND ASSIGNS IN PERPETUITY AGAINST ALL LOSS ARISING FROM READING THIS SENTENCE SUBJECT TO SECTION NINE AS AMENDED BY SECTION NINE PROVIDED ALWAYS THAT NOTHING HEREIN MEANS ANYTHING'.split(
      ' ',
    );
  const FLOORS = [
    // Spam Folder: the sorting table. Airmail stripes, postmarks, outlines of envelopes.
    ({ a, R, wrap }) => {
      for (let i = 0; i < 26; i++) {
        const x = R() * N,
          y = R() * N,
          w = 110 + R() * 90,
          h = w * 0.62,
          r = (R() - 0.5) * 1.2;
        wrap(a, (g) => {
          g.translate(x, y);
          g.rotate(r);
          g.fillStyle = i % 3 ? '#241a2c' : '#2b1e31';
          g.fillRect(-w / 2, -h / 2, w, h);
          g.strokeStyle = 'rgba(214,176,196,.17)';
          g.lineWidth = 2;
          g.strokeRect(-w / 2, -h / 2, w, h);
          g.beginPath();
          g.moveTo(-w / 2, -h / 2);
          g.lineTo(0, h * 0.12);
          g.lineTo(w / 2, -h / 2);
          g.stroke();
        });
      }
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < N / 32; i++) {
          a.fillStyle = ['#7a3a4c', '#3c2b3a', '#3d4d78', '#3c2b3a'][i % 4];
          const y = 190 + k * 512;
          a.beginPath();
          a.moveTo(i * 32 + 12, y);
          a.lineTo(i * 32 + 44, y);
          a.lineTo(i * 32 + 32, y + 26);
          a.lineTo(i * 32, y + 26);
          a.fill();
        }
      }
      a.textAlign = 'center';
      for (let i = 0; i < 7; i++) {
        const x = R() * N,
          y = R() * N,
          r = 40 + R() * 22,
          q = R() * 6;
        wrap(a, (g) => {
          g.translate(x, y);
          g.rotate(q);
          g.strokeStyle = g.fillStyle = 'rgba(255,143,163,.26)';
          g.lineWidth = 3;
          for (const e of [r, r * 0.62]) {
            g.beginPath();
            g.arc(0, 0, e, 0, 7);
            g.stroke();
          }
          g.font = `700 ${r * 0.34}px ${MONO}`;
          g.fillText('JUNK', 0, r * 0.12);
          for (let e = -2; e < 3; e++) {
            g.beginPath();
            for (let t = 0; t < 90; t += 6) g[t ? 'lineTo' : 'moveTo'](r + 6 + t, e * 11 + Math.sin(t / 9) * 4);
            g.stroke();
          }
        });
      }
    },
    // Login: a keypad without its keys. Wells, contacts, and a few that still light up.
    ({ a, R, wrap, b }) => {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const X = x * 128 + 7,
            Y = y * 128 + 7,
            lit = R() < 0.12;
          a.fillStyle = lit ? '#15324d' : '#101d31';
          a.beginPath();
          a.roundRect(X, Y, 114, 114, 16);
          a.fill();
          a.strokeStyle = lit ? 'rgba(95,195,245,.7)' : 'rgba(120,160,200,.2)';
          a.lineWidth = 2.5;
          a.stroke();
          a.fillStyle = lit ? 'rgba(95,195,245,.55)' : 'rgba(140,170,205,.2)';
          a.beginPath();
          a.arc(X + 57, Y + 57, 15, 0, 7);
          a.fill();
          a.fillStyle = '#0a1322';
          for (const s of [-1, 1]) a.fillRect(X + 57 + s * 28 - 5, Y + 48, 10, 18);
        }
      }
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(R() * 8) * 128,
          y = Math.floor(R() * 8) * 128;
        glowLine(
          b,
          wrap,
          [
            [x, y],
            [x, y + 384],
            [x + 256, y + 384],
            [x + 256, y + 640],
          ],
          4,
        );
      }
    },
    // Spreadsheet: rows, columns and figures that do not add up.
    ({ a, R }) => {
      a.textAlign = 'right';
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 8; x++) {
          const X = x * 128,
            Y = y * 64,
            k = R();
          if (k < 0.1 || y % 8 === 0) {
            a.fillStyle = y % 8 === 0 ? '#1d3528' : k < 0.05 ? '#4a3f1e' : '#1a2f23';
            a.fillRect(X, Y, 128, 64);
          }
          a.strokeStyle = 'rgba(150,196,164,.23)';
          a.lineWidth = 2;
          a.strokeRect(X, Y, 128, 64);
          a.font = `500 26px ${MONO}`;
          a.fillStyle = k < 0.05 ? '#ecc75a' : k > 0.95 ? '#d8705c' : 'rgba(168,206,180,.42)';
          const v = k > 0.95 ? '#REF!' : k > 0.6 ? '' : k > 0.5 ? '-' : String(Math.round(R() * 9000) / (R() < 0.3 ? 100 : 1)).slice(0, 6);
          a.fillText(v, X + 116, Y + 42);
        }
      }
    },
    // Group Chat: the wallpaper nobody ever changes.
    ({ a, R, wrap }) => {
      a.lineJoin = a.lineCap = 'round';
      const S = [
        (g) => heart(17).forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], -p[1])),
        (g) => {
          g.roundRect(-20, -15, 40, 26, 8);
          g.moveTo(-9, 11);
          g.lineTo(-12, 20);
          g.lineTo(0, 11);
        },
        (g) => {
          for (let i = 0; i <= 10; i++) g[i ? 'lineTo' : 'moveTo'](Math.sin((i / 10) * TAU) * (i % 2 ? 8 : 18), -Math.cos((i / 10) * TAU) * (i % 2 ? 8 : 18));
        },
        (g) => {
          g.moveTo(-20, 4);
          g.lineTo(20, -14);
          g.lineTo(4, 16);
          g.lineTo(-2, 5);
          g.closePath();
        },
        (g) => {
          g.arc(0, 0, 16, 0, 7);
          g.moveTo(-6, 4);
          g.arc(0, 3, 7, 0.3, 2.8);
          g.moveTo(-5, -5);
          g.lineTo(-5, -3);
          g.moveTo(5, -5);
          g.lineTo(5, -3);
        },
        (g) => {
          g.moveTo(-6, 13);
          g.lineTo(-6, -14);
          g.lineTo(12, -18);
          g.lineTo(12, 8);
          g.moveTo(-6, 13);
          g.arc(-11, 13, 5, 0, 7);
          g.moveTo(12, 8);
          g.arc(7, 8, 5, 0, 7);
        },
        (g) => {
          g.roundRect(-11, -19, 22, 38, 5);
          g.moveTo(-3, 14);
          g.lineTo(3, 14);
        },
      ];
      for (let y = 0; y < 13; y++) {
        for (let x = 0; x < 13; x++) {
          const X = (x + 0.5 + (y % 2) * 0.5) * (N / 13),
            Y = (y + 0.5) * (N / 13),
            r = (R() - 0.5) * 1.3,
            f = S[Math.floor(R() * S.length)],
            hot = R() < 0.08;
          wrap(a, (g) => {
            g.translate(X, Y);
            g.rotate(r);
            g.strokeStyle = hot ? 'rgba(234,134,220,.6)' : 'rgba(150,140,226,.24)';
            g.lineWidth = 2.6;
            g.beginPath();
            f(g);
            g.stroke();
          });
        }
      }
    },
    // Motherboard: copper tracks, vias and soldered parts.
    ({ a, R, wrap, b }) => {
      for (let i = 0; i < 13; i++) {
        const x = R() * N,
          y = R() * N,
          w = 90 + R() * 260,
          h = 80 + R() * 240,
          c = 22;
        wrap(a, (g) => {
          g.fillStyle = i % 3 ? '#142b26' : '#0d1d1b';
          g.beginPath();
          for (const [p, q] of [
            [c, 0],
            [w, 0],
            [w, h - c],
            [w - c, h],
            [0, h],
            [0, c],
          ])
            g.lineTo(x + p, y + q);
          g.fill();
        });
      }
      const via = (x, y, r) =>
        wrap(a, (g) => {
          for (const [c, k] of [
            ['#6f6746', 1],
            ['#b3a374', 0.82],
            ['#081110', 0.45],
          ]) {
            g.fillStyle = c;
            g.beginPath();
            g.arc(x - (k === 0.82 ? 0.5 : 0), y - (k === 0.82 ? 0.5 : 0), r * k, 0, 7);
            g.fill();
          }
        });
      for (let i = 0; i < 26; i++) {
        const n = 2 + Math.floor(R() * 6);
        let x = Math.floor(R() * 128) * 8,
          y = Math.floor(R() * 128) * 8;
        const up = R() < 0.7,
          mid = [[x, y]];
        for (let e = 0; e < 4; e++) {
          const d = 60 + R() * 210,
            t = (16 + R() * 70) * (R() < 0.5 ? -1 : 1);
          if (up) {
            y += d;
            mid.push([x, y]);
            x += t;
            y += Math.abs(t);
          } else {
            x += d;
            mid.push([x, y]);
            x += Math.abs(t);
            y += t;
          }
          mid.push([x, y]);
        }
        for (let j = 0; j < n; j++) {
          const o = (j - (n - 1) / 2) * 9,
            pts = mid.map(([X, Y]) => (up ? [X + o, Y] : [X, Y + o])),
            lit = j === Math.floor(n / 2) && i % 2 === 0;
          wrap(a, (g) => {
            g.lineJoin = g.lineCap = 'round';
            for (const [c, w, d] of [
              ['#07100f', 4.8, 1],
              [lit ? '#2f5f52' : '#23463e', 3.2, 0],
              [lit ? '#3f7a69' : '#2c544a', 1.1, -0.6],
            ]) {
              g.strokeStyle = c;
              g.lineWidth = w;
              g.beginPath();
              for (const p of pts) g.lineTo(p[0] + d, p[1] + d);
              g.stroke();
            }
          });
          if (lit) glowLine(b, wrap, pts, 5.7);
          via(...pts[0], 5);
          via(...pts[pts.length - 1], 5);
        }
      }
      a.textBaseline = 'middle';
      for (let i = 0; i < 74; i++) {
        const x = R() * N,
          y = R() * N,
          v = R() < 0.5,
          l = 12 + R() * 9,
          t = 7 + R() * 4,
          col = ['#131b1b', '#8b8468', '#5d4c3c', '#1b2322'][Math.floor(R() * 4)],
          nm = 'RCLQ'[Math.floor(R() * 4)] + (1 + Math.floor(R() * 98));
        wrap(a, (g) => {
          g.save();
          g.translate(x, y);
          if (v) g.rotate(Math.PI / 2);
          g.strokeStyle = 'rgba(147,166,157,.35)';
          g.lineWidth = 1;
          g.strokeRect(-l / 2 - 6, -t / 2 - 3, l + 12, t + 6);
          g.fillStyle = '#a9b1aa';
          g.fillRect(-l / 2 - 3, -t / 2, l + 6, t);
          g.fillStyle = col;
          g.fillRect(-l / 2, -t / 2, l, t);
          g.restore();
          g.fillStyle = 'rgba(147,166,157,.42)';
          g.font = `700 9px ${MONO}`;
          g.fillText(nm, x + (v ? 9 : -l / 2), y + (v ? 0 : -t));
        });
      }
      for (let i = 0; i < 90; i++) via(R() * N, R() * N, 2.6 + R() * 2.4);
    },
    // Terms and Conditions: the page you scrolled past.
    ({ a, R }) => {
      a.fillStyle = '#2f261d';
      a.fillRect(70, 0, 400, N);
      a.fillRect(560, 0, 400, N);
      a.textBaseline = 'middle';
      for (const X of [94, 584]) {
        let y = 18,
          w = 0;
        while (y < N - 8) {
          const head = R() < 0.09;
          if (head) {
            a.font = `700 19px ${MONO}`;
            a.fillStyle = 'rgba(240,96,90,.72)';
            a.fillText(`§ ${1 + Math.floor(R() * 98)}.${1 + Math.floor(R() * 9)}  ${LAW[Math.floor(R() * LAW.length)]}`, X, y + 5);
            y += 34;
            continue;
          }
          a.font = `500 13px ${MONO}`;
          let line = '';
          while (line.length < 40) line += LAW[w++ % LAW.length] + ' ';
          a.fillStyle = 'rgba(214,190,158,.4)';
          a.fillText(line.slice(0, 44), X, y);
          if (R() < 0.14) {
            a.fillStyle = '#100c09';
            a.fillRect(X + R() * 170, y - 8, 60 + R() * 110, 16);
          }
          y += 21;
        }
      }
      a.fillStyle = 'rgba(240,96,90,.4)';
      a.fillRect(80, 0, 2, N);
      a.fillRect(570, 0, 2, N);
    },
    // Pop-Ups: a desktop, with everything saved on it.
    ({ a, R, wrap }) => {
      for (let i = 0; i < 12; i++) {
        const x = R() * N,
          y = R() * N,
          r = 150 + R() * 220;
        wrap(a, (g) => {
          const q = g.createRadialGradient(x, y, 0, x, y, r);
          q.addColorStop(0, i % 2 ? 'rgba(66,140,158,.32)' : 'rgba(12,38,56,.42)');
          q.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = q;
          g.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      a.textAlign = 'center';
      const names = [
        'New Folder',
        'New Folder (2)',
        'final.doc',
        'final2.doc',
        'setup.exe',
        'setup(1).exe',
        'untitled',
        'README',
        'dont_open',
        'pics',
        'Recycle Bin',
        'toolbar.exe',
      ];
      for (let y = 0; y < 6; y++) {
        for (let x = 0; x < 6; x++) {
          if (R() < 0.35) continue;
          const X = (x + 0.5) * (N / 6),
            Y = (y + 0.4) * (N / 6),
            k = R(),
            sel = R() < 0.12;
          if (sel) {
            a.fillStyle = 'rgba(255,176,87,.24)';
            a.fillRect(X - 62, Y - 44, 124, 118);
          }
          a.fillStyle = k < 0.55 ? '#c99a52' : '#b9ccd0';
          if (k < 0.55) {
            a.beginPath();
            a.roundRect(X - 32, Y - 26, 30, 14, 4);
            a.fill();
            a.beginPath();
            a.roundRect(X - 32, Y - 18, 64, 44, 4);
            a.fill();
            a.fillStyle = 'rgba(255,255,255,.2)';
            a.fillRect(X - 32, Y - 12, 64, 5);
          } else {
            a.fillRect(X - 22, Y - 30, 44, 56);
            a.fillStyle = '#16394a';
            for (let i = 0; i < 5; i++) a.fillRect(X - 15, Y - 20 + i * 9, 30 - (i % 2) * 9, 3);
          }
          a.font = `500 15px ${SANS}`;
          a.fillStyle = 'rgba(228,240,240,.66)';
          a.fillText(names[Math.floor(R() * names.length)], X, Y + 48);
        }
      }
    },
    // Backups: the raised floor of a machine room, some tiles with air holes.
    ({ a, R }) => {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const X = x * 128,
            Y = y * 128,
            k = R();
          a.fillStyle = ['#262530', '#2a2934', '#22212b'][Math.floor(R() * 3)];
          a.fillRect(X + 2, Y + 2, 124, 124);
          a.fillStyle = 'rgba(255,255,255,.05)';
          a.fillRect(X + 2, Y + 2, 124, 3);
          a.fillRect(X + 2, Y + 2, 3, 124);
          a.fillStyle = 'rgba(0,0,0,.4)';
          a.fillRect(X + 2, Y + 123, 124, 4);
          if (k < 0.2)
            for (let i = 0; i < 9; i++)
              for (let j = 0; j < 9; j++) {
                a.fillStyle = '#121119';
                a.beginPath();
                a.arc(X + 20 + i * 11, Y + 20 + j * 11, 3.4, 0, 7);
                a.fill();
              }
          else if (k > 0.93) {
            a.strokeStyle = 'rgba(180,156,242,.35)';
            a.lineWidth = 3;
            a.strokeRect(X + 16, Y + 16, 96, 96);
            a.font = `700 34px ${MONO}`;
            a.fillStyle = 'rgba(180,156,242,.4)';
            a.fillText(String(10 + Math.floor(R() * 89)), X + 42, Y + 76);
          }
          a.fillStyle = 'rgba(200,196,214,.3)';
          for (const [p, q] of [
            [12, 12],
            [116, 12],
            [12, 116],
            [116, 116],
          ])
            a.fillRect(X + p - 1.5, Y + q - 1.5, 3, 3);
        }
      }
    },
    // Sandbox: raked sand, with footprints.
    ({ a, R, wrap }) => {
      for (let i = 0; i < 9000; i++) {
        a.fillStyle = ['rgba(255,232,186,.1)', 'rgba(24,16,6,.16)', 'rgba(255,240,210,.16)'][Math.floor(R() * 3)];
        a.fillRect(R() * N, R() * N, 2, 2);
      }
      for (let y = 0; y < 32; y++) {
        for (const [c, d] of [
          ['rgba(28,19,8,.24)', 0],
          ['rgba(255,231,184,.14)', 5],
        ]) {
          a.strokeStyle = c;
          a.lineWidth = 5;
          a.beginPath();
          for (let x = 0; x <= N; x += 16) a.lineTo(x, y * 32 + d + 9 + Math.sin((x / N) * TAU * 2 + y * 0.35) * 9 + Math.sin((x / N) * TAU * 5 + y) * 3);
          a.stroke();
        }
      }
      for (let i = 0; i < 4; i++) {
        let x = R() * N,
          y = R() * N;
        const q = R() * 6;
        for (let e = 0; e < 9; e++) {
          x += Math.cos(q) * 34;
          y += Math.sin(q) * 34;
          const s = e % 2 ? 9 : -9,
            X = x - Math.sin(q) * s,
            Y = y + Math.cos(q) * s;
          wrap(a, (g) => {
            g.translate(X, Y);
            g.rotate(q);
            g.fillStyle = 'rgba(28,18,8,.36)';
            g.beginPath();
            g.ellipse(4, 0, 10, 6, 0, 0, 7);
            g.ellipse(-10, 0, 6, 5, 0, 0, 7);
            g.fill();
          });
        }
      }
    },
    // Kernel: black plates over something hot.
    ({ a, R, wrap, b }) => {
      const s = N / 8;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const X = x * s + (y % 2) * s * 0.5,
            Y = y * s,
            v = Math.floor(12 + R() * 9);
          wrap(a, (g) => {
            g.fillStyle = `rgb(${v + 5},${v},${v + 5})`;
            g.beginPath();
            for (const [p, q] of [
              [0.5, 0.02],
              [0.98, 0.3],
              [0.98, 0.72],
              [0.5, 1.0],
              [0.02, 0.72],
              [0.02, 0.3],
            ])
              g.lineTo(X + p * s, Y + q * s);
            g.fill();
            g.strokeStyle = R() < 0.14 ? 'rgba(255,125,77,.5)' : 'rgba(255,125,77,.1)';
            g.lineWidth = 2.5;
            g.stroke();
          });
        }
      }
      a.font = `500 15px ${MONO}`;
      for (let i = 0; i < 40; i++) {
        a.fillStyle = 'rgba(255,150,110,.24)';
        a.fillText(
          '0x' +
            Math.floor(R() * 65535)
              .toString(16)
              .padStart(4, '0')
              .toUpperCase(),
          R() * N,
          R() * N,
        );
      }
      for (let i = 0; i < 9; i++) {
        let x = R() * N,
          y = R() * N;
        const pts = [[x, y]];
        for (let e = 0; e < 5; e++) {
          x += (R() - 0.5) * 220;
          y += 60 + R() * 120;
          pts.push([x, y]);
        }
        wrap(a, (g) => {
          g.strokeStyle = 'rgba(255,110,60,.35)';
          g.lineWidth = 3;
          g.beginPath();
          for (const p of pts) g.lineTo(...p);
          g.stroke();
        });
        glowLine(b, wrap, pts, 6);
      }
    },
  ];

  // ============================================================ rooms
  /** A spot either side of the lane, clear of the side columns. */
  const spot = (k, near, far, deep = 900) => {
    const s = k.R() < 0.5 ? -1 : 1;
    const z = near + k.R() * (far - near);
    const in0 = z > 1330 ? 340 : 600;
    return [s * (in0 + k.R() * deep), z, s];
  };

  function spam(k) {
    const { b, R, T } = k;
    const COL = ['#d9c3c4', '#c9a9b2', '#b98d9c', '#e3d2c6', '#a7798c'];
    const face = (c, seal) => (g, W, H) => {
      g.fillStyle = c;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(60,24,44,.45)';
      g.lineWidth = W / 90;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(W / 2, H * 0.56);
      g.lineTo(W, 0);
      g.stroke();
      if (seal) {
        g.translate(W / 2, H * 0.54);
        g.scale(1, -1);
        g.fillStyle = '#c8465f';
        g.beginPath();
        for (const p of heart(H * 0.15)) g.lineTo(...p);
        g.fill();
      }
    };
    /** Heaps of envelopes that nobody will open. */
    const pile = (x, z, w, n) => {
      k.shade(x, z, w, w * 0.7);
      for (let i = 0; i < n; i++) {
        const r = (R() - 0.5) * 0.7,
          X = x + (R() - 0.5) * w * 0.2,
          Z = z + (R() - 0.5) * w * 0.16,
          c = COL[Math.floor(R() * COL.length)];
        b.at(X, i * 9, Z, r).box(0, 0, 0, w, 7.4, w * 0.64, c);
        b.box(0, 3, -w * 0.32, w * 0.96, 0.9, 0.4, '#6d4556', { no: 'blr' });
        if (i === n - 1) k.pic(w, w * 0.64, face(c, R() < 0.5), { x: X, y: i * 9 + 7.8, z: Z, ry: r, flat: true, key: 'env' + c });
      }
      b.at();
    };
    for (const [x, z, w, n] of [
      [-690, 150, 150, 9],
      [-900, 260, 180, 15],
      [-640, 430, 120, 6],
      [-1010, 520, 200, 22],
      [-700, 720, 170, 17],
      [680, 90, 150, 7],
      [870, 330, 190, 18],
      [650, 520, 130, 9],
      [980, 660, 210, 26],
      [700, 860, 170, 14],
      [-920, 960, 210, 30],
      [1000, 1080, 220, 34],
    ])
      pile(x, z, w, n);
    for (let i = 0; i < 30; i++) {
      const [x, z] = spot(k, 1300, 3000, 1100);
      pile(x, z, 150 + R() * 110, 12 + Math.floor(R() * 36));
    }
    /** Letterboxes on posts, flag up. */
    const box = (x, z, s, ry) => {
      k.shade(x, z, 80 * s, 80 * s);
      b.from(x, 0, z, ry, s);
      b.box(0, 0, 0, 12, 92, 12, '#4a3440');
      b.box(0, 92, 0, 62, 34, 92, '#8c3d52', { ch: 0 });
      const seg = 9;
      for (let i = 0; i < seg; i++) {
        const p = (e) => [Math.cos((e / seg) * Math.PI) * 31, 126 + Math.sin((e / seg) * Math.PI) * 31];
        const [q, w] = [p(i), p(i + 1)];
        b.quad([q[0], q[1], 46], [q[0], q[1], -46], [w[0], w[1], -46], [w[0], w[1], 46], '#a34a61');
        b.tri([q[0], q[1], 46], [w[0], w[1], 46], [0, 126, 46], '#6b2c3e');
      }
      b.box(0, 104, -46.4, 40, 30, 1, '#1c0f18');
      for (let i = 0; i < 4; i++) b.at(-9 + i * 6, 108, -50, 0, -0.5 - i * 0.12, (i - 1.5) * 0.1).box(0, 0, 0, 34, 24, 1, COL[i]);
      b.at().box(34, 118, 10, 3, 40, 4, T.enemy, { glow: 0.5 }).box(34, 146, 4, 3, 14, 18, T.enemy, { glow: 0.7 });
      b.from();
    };
    box(-610, 250, 1.1, 0.35);
    box(610, 280, 1.1, -0.35);
    box(-800, 580, 1.5, 0.3);
    box(810, 720, 1.4, -0.3);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) box(s * (380 + (i % 2) * 150), 1440 + i * 230, 1.3 + i * 0.12, s * -0.25);
    // Subject lines on boards.
    const SUBJ = ['YOU HAVE WON', 'RE: RE: RE: INVOICE', 'URGENT!!!', 'FINAL NOTICE (4)', 'HOT DEALS', 'LONG LOST UNCLE', '100% FREE*', 'ACT NOW'];
    [
      [-880, 60, 0.4],
      [880, 130, -0.4],
      [-840, 820, 0.3],
      [860, 940, -0.3],
      [-560, 1380, 0.2],
      [560, 1500, -0.2],
      [-760, 1760, 0.2],
      [760, 1960, -0.2],
    ].forEach(([x, z, ry], i) => {
      const w = 200 + (z > 1200 ? 130 : 0),
        h = w * 0.24;
      k.shade(x, z, w, 20);
      b.from(x, 0, z, ry);
      for (const s of [-1, 1]) b.box(s * w * 0.4, 0, 4, 7, 60 + h, 7, '#4a3440');
      b.box(0, 60, 0, w, h, 6, '#2a1523', { ch: 1 });
      b.from();
      k.text(SUBJ[i], h * 0.52, { x, y: 60 + h * 0.5, z: z - 4, ry, col: T.enemy, glow: 0.95, max: w * 0.92 });
    });
    // Chutes that never stop pouring.
    for (const s of [-1, 1]) {
      b.pole([s * 760, 520, 1330], [s * 700, 190, 1130], 74, 62, 14, '#5a3f50');
      b.pole([s * 703, 204, 1139], [s * 698, 180, 1124], 72, 74, 14, '#7a566a');
      for (let i = 0; i < 9; i++) k.part((q) => q.box(0, -2, 0, 56, 4, 36, COL[i % 5])).drift = [s, i / 9];
    }
    k.anim((t) => {
      for (const m of k.parts) {
        const [s, p] = m.drift,
          u = (t * 0.45 + p) % 1,
          r = p * 40;
        m.position.set(s * (698 - Math.sin(r) * 40 * u), 190 - u * u * 190, -(1124 - u * 60 + Math.cos(r) * 30 * u));
        m.rotation.set(u * 5 + r, r, u * 3);
      }
    });
    for (const s of [-1, 1]) pile(s * 690, 1090, 260, 5);
  }

  function login(k) {
    const { b, R, T } = k;
    const cap = (x, z, s, h, word, o = {}) => {
      k.shade(x, z, 84 * s * (o.w || 1), 84 * s);
      const w = 84 * s * (o.w || 1);
      b.at().box(x, 0, z, w, h, 84 * s, o.lit ? '#2f7fae' : o.col || '#33465f', { ch: 7, top: 0.94, glow: o.lit ? 0.3 : 0 });
      b.box(x, h, z, w * 0.72, 0.8, 84 * s * 0.68, o.lit ? '#5fc3f5' : mix('#33465f', '#ffffff', 0.12), { glow: o.lit ? 0.5 : 0, no: 'b' });
      k.text(word, (word.length > 2 ? 17 : 38) * s, { x, y: h + 1.4, z, flat: true, col: o.lit ? '#f2fbff' : '#a9c3dd', max: w * 0.66 });
    };
    // A keyboard big enough to get lost in.
    const rows = ['QWERT', 'ASDFG', 'ZXCVB', '12345', '67890', 'YUIOP', 'HJKLÑ', 'NM.@#'];
    rows.forEach((row, j) => {
      for (const s of [-1, 1]) {
        [...row].forEach((c, i) => {
          const x = s * (612 + i * 94 + (j % 2) * 30),
            z = -60 + j * 100 + (s > 0 ? 20 : 0);
          cap(x, z, 1, 26 + R() * 26 + i * 7, s > 0 ? rows[(j + 4) % 8][i] : c, { lit: R() < 0.09 });
        });
      }
    });
    cap(-700, 780, 1.15, 58, 'CTRL', { w: 1.9 });
    cap(700, 780, 1.15, 58, 'ENTER', { w: 1.9, col: '#5b4152' });
    cap(-930, 860, 1.15, 90, 'ESC', { w: 1.4 });
    cap(930, 880, 1.15, 90, 'SHIFT', { w: 1.9 });
    // Masts of cameras, all of them watching the lane.
    const mast = (x, z, h, n) => {
      const s = Math.sign(x);
      k.shade(x, z, 40, 40);
      b.at().drum(x, 0, z, 20, 14, 12, 10, '#26364c').drum(x, 12, z, 7, 6, h, 8, '#52667e');
      for (let i = 0; i < n; i++) {
        const y = h - i * 46,
          a = -s * (0.9 + R() * 0.5);
        b.from(x, y, z, a);
        b.box(0, 0, -16, 5, 5, 34, '#52667e');
        b.box(0, -6, -52, 24, 22, 44, '#8ba0b6', { ch: 3 });
        b.box(0, 17, -54, 29, 3, 54, '#a9bccf');
        b.at(0, 5, -74, 0, Math.PI / 2)
          .drum(0, 0, 0, 9, 10, 6, 12, '#16202e')
          .drum(0, 6, 0, 7, 6, 1, 12, T.eye, { glow: 1, limb: 20 + i + Math.abs(x) });
        b.from();
      }
    };
    mast(-575, 330, 210, 3);
    mast(575, 210, 190, 2);
    mast(-610, 960, 290, 4);
    mast(600, 1000, 300, 4);
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) mast(s * (330 + (i % 2) * 90), 1400 + i * 260, 280 + R() * 120, 4);
    // Login forms the size of buildings, all with the same password.
    const form = (x, z, w, ry, user, pass) => {
      const h = w * 0.62;
      k.shade(x, z, w, 30);
      b.from(x, 0, z, ry)
        .box(0, 0, 8, w, h + 12, 14, '#22344c', { ch: 3 })
        .from();
      k.pic(
        w * 0.94,
        h * 0.94,
        (g, W, H) => {
          g.fillStyle = '#0f1c2e';
          g.fillRect(0, 0, W, H);
          g.fillStyle = '#2f7fae';
          g.fillRect(0, 0, W, H * 0.16);
          g.fillStyle = '#eaf6ff';
          g.textBaseline = 'middle';
          g.font = `700 ${H * 0.09}px ${MONO}`;
          g.fillText('SIGN IN', W * 0.05, H * 0.085);
          for (const [i, t, v] of [
            [0, 'USER', user],
            [1, 'PASSWORD', pass],
          ]) {
            const y = H * (0.3 + i * 0.27);
            g.font = `500 ${H * 0.07}px ${MONO}`;
            g.fillStyle = '#8fb3d3';
            g.fillText(t, W * 0.07, y);
            g.fillStyle = '#1b3049';
            g.fillRect(W * 0.07, y + H * 0.055, W * 0.86, H * 0.14);
            g.fillStyle = '#d7ecfb';
            g.font = `700 ${H * 0.095}px ${MONO}`;
            g.fillText(v, W * 0.1, y + H * 0.13);
          }
          g.fillStyle = '#5fc3f5';
          g.fillRect(W * 0.62, H * 0.84, W * 0.31, H * 0.11);
        },
        { x, y: h * 0.5 + 6, z: z - 0.5, ry, glow: 0.75 },
      );
    };
    form(-840, 1130, 360, 0.35, 'admin', 'admin');
    form(840, 1180, 360, -0.35, 'admin', '1234');
    form(-820, 1750, 480, 0.25, 'root', 'root');
    form(820, 1850, 480, -0.25, 'guest', '●●●●●');
    form(-760, 2500, 560, 0.2, 'user', 'password');
    form(760, 2600, 560, -0.2, 'admin', '');
    // The door everyone is trying.
    b.at();
    for (let i = 0; i < 3; i++) b.hoop(0, 120, 3050 - i * 30, 460 - i * 90, 34, 0, Math.PI, 26, 8, ['#52667e', '#33465f', '#2f7fae'][i], { glow: i === 2 ? 0.4 : 0 });
    for (const s of [-1, 1]) b.box(s * 460, 0, 3050, 90, 130, 90, '#33465f');
  }

  function sheet(k) {
    const { b, R, T } = k;
    // Bar charts as a city, gold where the money is.
    const bars = (x, z, n, w, top, hot) => {
      for (let i = 0; i < n; i++) {
        const h = 24 + top * Math.pow(R(), 1.3),
          X = x + i * (w + 8),
          lit = i === hot;
        k.shade(X, z, w, w);
        b.at().box(X, 0, z, w, h, w, lit ? '#b0913f' : ['#3c6a50', '#2f5641', '#4b7d60'][i % 3], { ch: 2 });
        b.box(X, h, z, w * 0.84, 2, w * 0.84, lit ? T.enemy : '#8fc7a4', { glow: lit ? 0.9 : 0.35, no: 'b' });
      }
    };
    for (let j = 0; j < 9; j++) {
      bars(-1190 + (j % 2) * 24, -40 + j * 128, 9, 58, 70 + j * 26, Math.floor(R() * 9));
      bars(610 - (j % 2) * 24, -20 + j * 128, 9, 58, 70 + j * 26, Math.floor(R() * 9));
    }
    for (let j = 0; j < 9; j++) for (const s of [-1, 1]) bars(s > 0 ? 480 : -1160, 1420 + j * 190, 8, 78, 200 + j * 46, Math.floor(R() * 8));
    // Letters along the top of every column, numbers down the side.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) k.text('ABCDEFG'[i], 62, { x: s * (640 + i * 128), y: 1, z: -150, flat: true, col: '#8fc7a4' });
      for (let i = 0; i < 9; i++) k.text(String(i + 1), 34, { x: s * 562, y: 1, z: -40 + i * 128, flat: true, col: '#8fc7a4' });
    }
    // The temple that the profits built.
    const pillar = (x, z, s) => {
      k.shade(x, z, 80 * s, 80 * s);
      b.from(x, 0, z, 0, s);
      b.box(0, 0, 0, 84, 12, 84, '#c9bf9d', { ch: 2 }).drum(0, 12, 0, 34, 34, 8, 14, '#b3a985');
      for (let i = 0; i < 12; i++) b.drum(Math.sin((i / 12) * TAU) * 24, 20, Math.cos((i / 12) * TAU) * 24, 7.4, 6.4, 220, 6, i % 2 ? '#d8cfae' : '#c4ba96', { open: true });
      b.drum(0, 20, 0, 24, 21, 220, 10, '#a89e7c', { open: true }).drum(0, 240, 0, 28, 38, 14, 14, '#c9bf9d').box(0, 254, 0, 88, 14, 88, '#d8cfae', { ch: 2 });
      b.from();
    };
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) pillar(s * 345, 1360 + i * 230, 0.95 + i * 0.07);
    for (const s of [-1, 1]) b.at().box(s * 345, 258, 2060, 96, 40, 1520, '#c4ba96', { ch: 4 });
    // Pies, one slice missing.
    for (const [x, z, r] of [
      [-700, 1230, 90],
      [720, 1250, 100],
    ]) {
      k.shade(x, z, r * 2, r * 2);
      const n = 24,
        cut = 5;
      for (let i = 0; i < n - cut; i++) {
        const p = (e, y, q = r) => [x + Math.sin((e / n) * TAU + 2) * q, y, -z + Math.cos((e / n) * TAU + 2) * q],
          c = i < 9 ? '#4b7d60' : i < 14 ? '#b0913f' : '#8fc7a4';
        b.at()
          .tri(p(i, 46), p(i + 1, 46), [x, 46, -z], c, 0.1)
          .quad(p(i, 0), p(i + 1, 0), p(i + 1, 46), p(i, 46), mix(c, '#000000', 0.25));
      }
      for (const e of [0, n - cut]) {
        const q = [x + Math.sin((e / n) * TAU + 2) * r, 0, -z + Math.cos((e / n) * TAU + 2) * r];
        b.quad([x, 0, -z], q, [q[0], 46, q[2]], [x, 46, -z], '#33513f').quad(q, [x, 0, -z], [x, 46, -z], [q[0], 46, q[2]], '#33513f');
      }
    }
    // Coin stacks between the bars.
    for (let i = 0; i < 26; i++) {
      const s = i % 2 ? 1 : -1,
        x = s * (575 + R() * 30),
        z = -80 + i * 48,
        n = 3 + Math.floor(R() * 9);
      for (let e = 0; e < n; e++) b.at().drum(x + R() * 2, e * 6, z, 15, 15, 5, 12, e % 2 ? '#b0913f' : '#dcbc60', { open: e < n - 1 });
    }
  }

  function chat(k) {
    const { b, R, T } = k;
    /** A bubble standing on its tail: theirs on the left, yours on the right. */
    const bubble = (x, y, z, w, h, ry, words, mine, o = {}) => {
      const col = o.col || (mine ? '#6d5fe0' : '#4b4770');
      b.from(x, y, z, ry);
      b.cut(round(0, h / 2, w, h, Math.min(h / 2, 26), 5), 0, 26, col, { rim: mix(col, '#000000', 0.3), mid: [0, h / 2] });
      const s = mine ? 1 : -1;
      b.tri([s * (w / 2 - 34), 4, 12], [s * (w / 2 - 8), 14, 12], [s * (w / 2 + 6), -16, 6], col).tri(
        [s * (w / 2 - 8), 14, 12],
        [s * (w / 2 - 34), 4, 12],
        [s * (w / 2 + 6), -16, 6],
        col,
      );
      b.from();
      if (words)
        k.text(words, h * (o.size || 0.34), { x: x + Math.sin(ry) * 14, y: y + h / 2, z: z - Math.cos(ry) * 14, ry, col: mine ? '#ffffff' : '#e2dcff', max: w * 0.84, font: SANS });
      k.shade(x, z, w, 40);
    };
    const L = [
      'who is this',
      'new phone',
      'lol',
      'ok',
      'k',
      'is anyone else getting this',
      'STOP REPLYING ALL',
      'wrong chat sorry',
      'haha',
      'can someone remove me',
      'same',
      'did you open it',
      'what link',
      'brb',
      'hello??',
      'it was from you',
    ];
    let z = 0;
    for (let i = 0; i < 16; i++) {
      for (const s of [-1, 1]) {
        const w = 150 + R() * 190,
          h = 62 + R() * 26,
          zz = z + (s > 0 ? 40 : 0),
          x = s * ((zz > 1250 ? 330 : 590) + w / 2 + R() * 60);
        bubble(x, 26 + R() * 14, zz, w, h, -s * 0.28, L[(i * 2 + (s > 0 ? 1 : 0)) % L.length], s > 0, { col: i % 5 === 3 ? '#a8509c' : null });
        if (i % 2) bubble(x + s * 60, 128 + R() * 20, zz + 70, w * 0.8, 58, -s * 0.28, L[(i * 3 + 5) % L.length], s > 0);
      }
      z += z > 1000 ? 210 : 128;
    }
    // Phones the height of towers.
    const phone = (x, zz, h, ry) => {
      const w = h * 0.5;
      k.shade(x, zz, w, 40);
      b.from(x, 0, zz, ry)
        .cut(round(0, h / 2, w, h, w * 0.13, 4), 0, 26, '#1d1a38', { mid: [0, h / 2], rim: '#57519a' })
        .from();
      k.pic(
        w * 0.9,
        h * 0.92,
        (g, W, H) => {
          g.fillStyle = '#231f4c';
          g.fillRect(0, 0, W, H);
          g.fillStyle = '#4b3fae';
          g.fillRect(0, 0, W, H * 0.09);
          g.font = `700 ${W * 0.075}px ${SANS}`;
          g.fillStyle = '#fff';
          g.fillText('Everyone (214)', W * 0.06, H * 0.06);
          const r = rng(Math.abs(x) + h);
          for (let i = 0; i < 9; i++) {
            const mine = r() < 0.4,
              q = W * (0.3 + r() * 0.38);
            g.fillStyle = mine ? '#6d5fe0' : i % 4 === 2 ? '#a8509c' : '#47437a';
            g.beginPath();
            g.roundRect(mine ? W * 0.95 - q : W * 0.05, H * (0.13 + i * 0.095), q, H * 0.07, W * 0.04);
            g.fill();
            g.fillStyle = 'rgba(255,255,255,.55)';
            g.fillRect((mine ? W * 0.95 - q : W * 0.05) + W * 0.04, H * (0.158 + i * 0.095), q * 0.7, H * 0.011);
          }
        },
        { x: x + Math.sin(ry) * 14, y: h / 2, z: zz - Math.cos(ry) * 14, ry, glow: 0.7 },
      );
    };
    phone(-1060, 360, 420, 0.45);
    phone(1060, 460, 420, -0.45);
    phone(-1040, 1040, 520, 0.4);
    phone(1060, 1140, 520, -0.4);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) phone(s * (900 + R() * 260), 1560 + i * 330, 560 + R() * 260, -s * 0.3);
    // Someone is typing.
    for (const [x, zz, s] of [
      [-640, 1160, 1],
      [655, 60, 1],
    ]) {
      bubble(x, 24, zz, 170, 74, x < 0 ? 0.28 : -0.28, '', false);
      for (let i = 0; i < 3; i++) {
        const m = k.part((q) => q.dome(0, 0, 0, 12, 12, 8, 10, 3, '#d9ccff', { whole: true, glow: 0.7 }));
        m.dot = [x + (i - 1) * 40, 61, zz - 20 * s, i];
      }
    }
    // Reactions drifting up.
    for (let i = 0; i < 14; i++)
      k.part((q) => q.cut(heart(11 + (i % 3) * 4), 0, 5, T.enemy, { glow: 0.65, back: true })).up = [(i % 2 ? 1 : -1) * (590 + R() * 420), R() * 1500, R(), 0.6 + R()];
    k.anim((t) => {
      for (const m of k.parts) {
        if (m.dot) m.position.set(m.dot[0], m.dot[1] + Math.max(0, Math.sin(t * 5 - m.dot[3] * 0.9)) * 12, -m.dot[2]);
        else {
          const u = (t * 0.07 * m.up[3] + m.up[2]) % 1;
          m.position.set(m.up[0] + Math.sin(t + m.up[1]) * 14, 30 + u * 330, -m.up[1]);
          m.rotation.y = Math.sin(t * 1.4 + m.up[1]) * 0.7;
          m.scale.setScalar(Math.min(1, u * 6, (1 - u) * 4));
        }
      }
    });
  }

  function board(k) {
    const { b, R, T } = k;
    const { metal, gold } = TONE;
    const silk = '#c4d0c8';
    const chip = (x, z, w, d, h, name, sub, lid) => {
      k.shade(x, z, w, d);
      b.at();
      const n = Math.round(w / 22),
        m = Math.round(d / 22);
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          const X = x + (i - (n - 1) / 2) * 20,
            Z = z + s * (d / 2 + 6);
          b.box(X, 0, Z, 7, h * 0.55, 5, metal, { no: 'b' }).box(X, 0, Z + s * 6, 7, 2, 11, gold);
        }
      for (let i = 0; i < m; i++)
        for (const s of [-1, 1]) {
          const Z = z + (i - (m - 1) / 2) * 20,
            X = x + s * (w / 2 + 6);
          b.box(X, 0, Z, 5, h * 0.55, 7, metal, { no: 'b' }).box(X + s * 6, 0, Z, 11, 2, 7, gold);
        }
      b.box(x, 3, z, w, h, d, '#1a2423', { ch: 4 });
      if (lid) b.box(x, 3 + h, z, w * 0.72, 9, d * 0.72, metal, { ch: 4 });
      const y = h + 3.8 + (lid ? 9 : 0),
        W = w * (lid ? 0.6 : 0.8);
      k.text(name, Math.min(46, d * 0.3), { x, y, z: z + 8, flat: true, col: lid ? '#33403c' : silk, max: W });
      k.text(sub, 11, { x, y, z: z - d * 0.2, flat: true, col: lid ? '#4a5854' : '#8c9c94', max: W });
    };
    const can = (x, z, r, h) => {
      k.shade(x, z, r * 1.6, r * 1.6);
      b.at()
        .drum(x, 0, z, r * 1.08, r * 1.08, 3, 18, '#111a19')
        .drum(x, 2, z, r, r, h, 18, '#2b4a4c')
        .drum(x, h + 2, z, r * 0.93, r * 0.86, 2, 18, '#a7b2ad');
      b.box(x, h + 4, z, r * 1.1, 0.5, 1.6, '#5e6b66').box(x, h + 4, z, 1.6, 0.5, r * 1.1, '#5e6b66');
      b.at(x, 0, z, -0.5).box(0, 4, -r - 0.1, r * 0.7, h - 6, 1, '#b8c4bd');
    };
    const stick = (x, z, len, h, i) => {
      k.shade(x, z, 14, len);
      b.at()
        .box(x, 0, z, 18, 9, len + 26, '#1c2726', { ch: 2 })
        .box(x, 9, z, 4, h, len, '#1d463c')
        .box(x, 9, z, 4.6, 7, len - 14, gold);
      const n = Math.floor(len / 46);
      for (let e = 0; e < n; e++) for (const s of [-1, 1]) b.box(x + s * 4, 26, z + (e - (n - 1) / 2) * 45, 5, h - 28, 33, '#161f1e', { ch: 1 });
      for (let e = 0; e < 3; e++) b.box(x, 9 + h, z - len / 2 + 14 + e * 12, 3, 2.4, 6, e ? T.enemy : TONE.amber, { glow: 0.95, limb: 10 + i * 3 + e });
    };
    const coil = (x, z, r) => {
      k.shade(x, z, r * 2, r * 2);
      b.at().box(x, 0, z, r * 2.3, 6, r * 2.3, '#18211f', { ch: 2 });
      for (let i = 0; i < 4; i++) b.drum(x, 6 + i * 6, z, r, r, 5, 18, i % 2 ? '#8a5f3f' : '#9b6d49', { open: i < 3 });
    };
    const sink = (x, z, w, d, h, n) => {
      k.shade(x, z, w, d);
      b.at().box(x, 0, z, w, 10, d, '#59655f', { ch: 2 });
      for (let i = 0; i < n; i++) b.box(x + ((i - (n - 1) / 2) * w) / n, 10, z, (w / n) * 0.38, h, d - 8, '#75827c', { ch: 0.8 });
    };
    chip(-745, 330, 230, 210, 20, 'CPU', 'ONE CAREFUL OWNER', true);
    chip(-700, 60, 150, 110, 16, 'ROM', 'READ ONLY, PLEASE');
    chip(760, 40, 190, 104, 16, 'SOUND', 'TURN IT DOWN');
    chip(-1040, 90, 170, 100, 16, 'CLOCK', 'STILL 1970');
    chip(700, 700, 150, 130, 16, 'NIC', 'HAVE YOU TRIED');
    chip(735, 885, 130, 90, 14, 'USB', 'WRONG WAY UP');
    for (let i = 0; i < 4; i++) stick(-640 - i * 62, 790, 440, 104, i);
    k.text('RAM', 28, { x: -610, y: 1, z: 545, flat: true, col: silk });
    // The graphics card, with a fan.
    k.shade(780, 420, 300, 250);
    b.at().box(780, 0, 420, 300, 14, 250, '#1f2d2b', { ch: 4 }).box(780, 14, 420, 270, 22, 224, '#4d5a55', { ch: 6 });
    b.drum(742, 36, 420, 92, 92, 3, 36, '#111918').drum(742, 38, 420, 84, 84, 1.2, 36, '#0b1211').box(880, 36.4, 420, 34, 1, 170, '#2f3b38');
    for (let i = 0; i < 7; i++) b.box(880, 37.4, 350 + i * 23, 24, 0.8, 6, T.enemy, { glow: 0.6, limb: 40 + i });
    k.text('GPU', 28, { x: 742, y: 37, z: 308, flat: true, col: silk });
    const fan = k.part((q) => {
      q.drum(0, 0, 0, 22, 19, 12, 20, '#2f3b38');
      for (let i = 0; i < 9; i++) q.at(0, 4, 0, (i / 9) * TAU).quad([14, 0, 8], [78, 1, 21], [80, 9, -12], [16, 7, -8], '#43504c');
    });
    fan.position.set(742, 39, -420);
    k.anim((t, dt) => (fan.rotation.y += dt * 3.2));
    for (const a of [
      [-930, 420, 24, 66],
      [-985, 480, 24, 66],
      [-930, 520, 18, 44],
      [640, 200, 20, 52],
      [690, 215, 20, 52],
      [-600, 190, 17, 40],
      [980, 640, 26, 74],
      [1045, 640, 26, 74],
      [610, 830, 15, 36],
      [600, 40, 14, 34],
    ])
      can(...a);
    for (const a of [
      [-880, 215, 26],
      [-600, -40, 22],
      [985, 300, 30],
      [985, 380, 30],
      [905, 830, 26],
    ])
      coil(...a);
    sink(-930, 720, 150, 260, 84, 11);
    sink(980, 1010, 260, 230, 96, 15);
    for (let i = 0; i < 46; i++) {
      const s = i % 2 ? 1 : -1,
        z = 1130 + Math.floor(i / 2) * 78 + R() * 40,
        x = s * (330 + R() * 1150 + (z < 1300 ? 300 : 60));
      if (R() < 0.55) stick(x, z, 150 + R() * 260, 80 + R() * 190, 60 + i);
      else sink(x, z, 90 + R() * 140, 90 + R() * 120, 50 + R() * 150, 7);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) stick(s * (285 + (i % 3) * 110 + 40), 1420 + Math.floor(i / 3) * 420, 330, 74 + R() * 60, 120 + i * 2 + s);
  }

  function terms(k) {
    const { b, R, T } = k;
    const page = (seed) => (g, W, H) => {
      const r = rng(seed);
      g.fillStyle = '#c4b391';
      g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(70,46,28,.62)';
      for (let y = H * 0.07; y < H * 0.93; y += H * 0.032) {
        if (r() < 0.09) continue;
        g.fillRect(W * 0.08, y, W * (r() < 0.2 ? 0.4 + r() * 0.3 : 0.84), H * 0.011);
        if (r() < 0.08) {
          g.fillStyle = '#17100b';
          g.fillRect(W * (0.1 + r() * 0.3), y - H * 0.008, W * (0.2 + r() * 0.3), H * 0.026);
          g.fillStyle = 'rgba(70,46,28,.62)';
        }
      }
    };
    /** Contracts stacked into cliffs. */
    const stack = (x, z, w, d, n, h = 17) => {
      k.shade(x, z, w, d);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const r = (R() - 0.5) * 0.16,
          X = x + (R() - 0.5) * 18,
          Z = z + (R() - 0.5) * 18,
          t = h * (0.6 + R() * 0.8);
        b.at(X, y, Z, r).box(0, 0, 0, w, t, d, ['#b3a17e', '#bfae8c', '#a08d6b', '#ab9773'][Math.floor(R() * 4)]);
        for (let e = 1; e < 3; e++) b.box(0, (t * e) / 3, 0, w + 0.8, 0.9, d + 0.8, '#8a7452', { no: 'bt' });
        if (R() < 0.3) b.box((R() - 0.5) * w * 0.7, t * 0.3, -d / 2 - 7, 20, 2, 16, R() < 0.5 ? '#e6503f' : '#e8b84c', { glow: 0.2 });
        y += t;
        if (i === n - 1) k.pic(w * 0.96, d * 0.96, page(1 + Math.floor(R() * 5)), { x: X, y: y + 0.6, z: Z, ry: r, flat: true, key: 'page' + Math.floor(R() * 5) });
      }
    };
    for (const [x, z, w, d, n] of [
      [-690, 40, 200, 230, 4],
      [-930, 120, 210, 260, 9],
      [-700, 330, 190, 220, 8],
      [-950, 440, 230, 270, 17],
      [-690, 640, 200, 230, 13],
      [-960, 780, 240, 280, 24],
      [-700, 960, 220, 250, 19],
      [690, 20, 200, 230, 5],
      [940, 160, 220, 260, 11],
      [690, 310, 190, 220, 10],
      [960, 470, 230, 270, 20],
      [690, 640, 200, 230, 15],
      [970, 790, 240, 280, 26],
      [710, 980, 220, 250, 21],
    ])
      stack(x, z, w, d, n);
    for (let i = 0; i < 8; i++)
      for (const s of [-1, 1]) {
        stack(s * (400 + R() * 30), 1400 + i * 230, 190, 220, 14 + i * 2 + Math.floor(R() * 6));
        stack(s * (650 + R() * 60), 1360 + i * 230, 250, 230, 22 + i * 3 + Math.floor(R() * 9));
        stack(s * (980 + R() * 160), 1330 + i * 240, 300, 240, 30 + i * 3);
      }
    // Boxes to tick. Nobody has read a word.
    const tick = (x, z, w, ry, words) => {
      const h = w * 0.3;
      k.shade(x, z, w, 20);
      b.from(x, 0, z, ry);
      for (const s of [-1, 1]) b.box(s * w * 0.42, 0, 5, 7, 46, 7, '#4b3826');
      b.box(0, 40, 0, w, h, 8, '#3a2a1c', { ch: 1.5 });
      b.from();
      k.pic(
        w * 0.94,
        h * 0.84,
        (g, W, H) => {
          g.strokeStyle = '#f0ddbd';
          g.lineWidth = H * 0.07;
          g.strokeRect(H * 0.16, H * 0.18, H * 0.64, H * 0.64);
          g.strokeStyle = T.enemy;
          g.lineWidth = H * 0.13;
          g.beginPath();
          g.moveTo(H * 0.26, H * 0.48);
          g.lineTo(H * 0.44, H * 0.68);
          g.lineTo(H * 0.88, H * 0.08);
          g.stroke();
          g.fillStyle = '#f0ddbd';
          g.textBaseline = 'middle';
          let s = H * 0.42;
          do g.font = `700 ${(s *= 0.94)}px ${MONO}`;
          while (g.measureText(words).width > W - H * 1.15);
          g.fillText(words, H * 1.05, H * 0.52);
        },
        { x, y: 40 + h / 2, z: z - 5, ry, glow: 0.85 },
      );
    };
    tick(-600, 190, 190, 0.3, 'I AGREE');
    tick(610, 180, 190, -0.3, 'I AGREE');
    tick(-590, 820, 210, 0.25, 'I HAVE READ IT');
    tick(600, 830, 210, -0.25, 'SELL MY DATA');
    // Rubber stamps, and what they have already done.
    const stamp = (x, z, s) => {
      k.shade(x, z, 90 * s, 60 * s);
      b.from(x, 0, z, 0.3, s)
        .box(0, 0, 0, 92, 10, 56, '#8f2f2c')
        .box(0, 10, 0, 86, 16, 50, '#6b4a30', { ch: 3 })
        .drum(0, 26, 0, 14, 9, 34, 14, '#8a6240')
        .dome(0, 60, 0, 19, 17, 19, 14, 3, '#a5774f')
        .from();
    };
    stamp(-610, 470, 1.2);
    stamp(615, 460, 1.2);
    for (const [x, z, r, w] of [
      [-600, 590, 0.4, 'ACCEPTED'],
      [610, 590, -0.3, 'BINDING'],
      [600, -80, 0.2, 'ACCEPTED'],
      [-590, -100, -0.2, 'FOREVER'],
    ]) {
      k.pic(
        130,
        52,
        (g, W, H) => {
          g.strokeStyle = g.fillStyle = 'rgba(240,96,90,.85)';
          g.lineWidth = H * 0.07;
          g.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H * 0.88);
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.font = `700 ${Math.min(H * 0.5, (W / w.length) * 1.4)}px ${MONO}`;
          g.fillText(w, W / 2, H * 0.54);
        },
        { x, y: 1, z, ry: r, flat: true },
      );
    }
    // Pens on chains, and the ribbons that hold it all together.
    for (const [x, z, r] of [
      [-620, 1120, 0.5],
      [630, 1130, -0.5],
    ]) {
      b.from(x, 0, z, r, 1.3, -0.5).drum(0, 26, 0, 11, 12, 150, 12, '#5e1f22').drum(0, 60, 0, 13, 13, 6, 12, '#d6b061').drum(0, 0, 0, 1, 10, 26, 10, '#d6b061').from();
      k.shade(x, z, 60, 60);
    }
  }

  function popups(k) {
    const { b, R } = k;
    const BARS = ['#2f6fb5', '#b5562f', '#5b7f3a', '#8a4a9c', '#c2902e'];
    const ADS = [
      ['You are visitor', '1,000,000!', 'CLAIM'],
      ['Your PC may be', 'running slow', 'SPEED UP'],
      ['Download', 'more RAM', 'FREE'],
      ['Task failed', 'successfully', 'OK'],
      ['Error', 'No error found', 'RETRY'],
      ['Update now', 'or in 5 minutes', 'NOW'],
      ['We use cookies', 'all of them', 'ACCEPT'],
      ['Are you sure you', 'want to be sure?', 'YES'],
      ['Install 9', 'new toolbars?', 'YES'],
      ['Subscribe to our', 'newsletter', 'LATER'],
    ];
    const paint = (i) => (g, W, H) => {
      const [p, q, r] = ADS[i % ADS.length];
      const c = BARS[i % BARS.length];
      g.fillStyle = '#e9e6da';
      g.fillRect(0, 0, W, H);
      const gr = g.createLinearGradient(0, 0, W, 0);
      gr.addColorStop(0, c);
      gr.addColorStop(1, `rgb(${mix(c, '#ffffff', 0.35).map((v) => Math.round(v * 255))})`);
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H * 0.16);
      g.fillStyle = '#d8543c';
      g.fillRect(W - H * 0.15, H * 0.025, H * 0.125, H * 0.11);
      g.strokeStyle = '#fff';
      g.lineWidth = H * 0.02;
      g.beginPath();
      for (const s of [0, 1]) {
        g.moveTo(W - H * 0.12 + s * H * 0.065, H * 0.05);
        g.lineTo(W - H * 0.055 - s * H * 0.065, H * 0.11);
      }
      g.stroke();
      g.textAlign = 'center';
      g.fillStyle = '#26333a';
      const line = (t, y, s) => {
        do g.font = `700 ${(s *= 0.95)}px ${SANS}`;
        while (g.measureText(t).width > W * 0.9);
        g.fillText(t, W / 2, y);
      };
      line(p, H * 0.36, H * 0.14);
      line(q, H * 0.56, H * 0.17);
      g.fillStyle = c;
      g.beginPath();
      g.roundRect(W * 0.28, H * 0.69, W * 0.44, H * 0.2, H * 0.03);
      g.fill();
      g.fillStyle = '#fff';
      line(r, H * 0.835, H * 0.12);
    };
    const win = (x, y, z, w, ry, rz, i, rx = 0) => {
      const h = w * 0.68;
      b.from(x, y, z, ry, 1, rx, rz)
        .box(0, 0, 5, w + 6, h + 6, 9, '#a9b6b4', { ch: 0 })
        .from();
      k.pic(w, h, paint(i), { x, y, z, ry, rx, rz, up: h / 2 + 3, out: 0.8, key: 'ad' + (i % 10), glow: 0.35 });
      if (y < 50) k.shade(x, z, w, 24);
    };
    // Windows wherever there is room.
    let n = 0;
    for (const [x, y, z, w, ry, rz] of [
      [-690, 0, 60, 190, 0.4, 0],
      [-900, 0, 210, 260, 0.5, 0.05],
      [-660, 0, 300, 170, 0.35, -0.04],
      [-960, 60, 480, 300, 0.45, 0],
      [-680, 0, 560, 220, 0.4, 0.03],
      [-930, 0, 800, 330, 0.4, -0.03],
      [-690, 40, 900, 240, 0.35, 0.05],
      [680, 0, 10, 190, -0.4, 0],
      [900, 0, 190, 260, -0.5, -0.05],
      [660, 0, 290, 180, -0.35, 0.04],
      [950, 50, 470, 300, -0.45, 0],
      [690, 0, 560, 220, -0.4, -0.03],
      [940, 0, 810, 330, -0.4, 0.04],
      [690, 40, 920, 240, -0.35, -0.05],
    ])
      win(x, y, z, w, ry, rz, n++);
    // Windows dragged across a frozen screen.
    const trail = (x, z, w, dx, dz, dy, m, i) => {
      for (let e = 0; e < m; e++) win(x + dx * e, dy * e, z + dz * e, w, x < 0 ? 0.3 : -0.3, 0, i);
    };
    trail(-1180, 1050, 300, 44, 30, 16, 11, 3);
    trail(1180, 1070, 300, -44, 30, 16, 11, 5);
    trail(-420, 1500, 260, -52, 60, 22, 14, 0);
    trail(420, 1560, 260, 52, 60, 22, 14, 7);
    for (let i = 0; i < 24; i++) {
      const [x, z, s] = spot(k, 1500, 3000, 1100);
      win(x, R() * 260, z, 260 + R() * 220, -s * (0.1 + R() * 0.4), (R() - 0.5) * 0.3, i);
    }
    // Pointers the size of cars, and the glass that says wait.
    const ptr = [
      [0, 0],
      [0, -78],
      [18, -61],
      [31, -91],
      [44, -85],
      [31, -56],
      [54, -54],
    ].map(([x, y]) => [x - 18, y + 46]);
    const arrow = (x, y, z, s, rz) =>
      b
        .from(x, y, z, 0, s, -0.3, rz)
        .cut(ptr, 0, 12, '#f4f6f2', { rim: '#1b2a30', mid: [-6, -10] })
        .from();
    arrow(-600, 90, 440, 1.1, 0);
    arrow(600, 110, 760, 1.3, 0.2);
    arrow(-560, 150, 1330, 1.9, -0.2);
    arrow(610, 160, 1390, 2, 0.1);
    for (const [x, z, s] of [
      [-590, 730, 1.1],
      [600, 430, 1.1],
      [-420, 1330, 1.6],
      [430, 1370, 1.6],
    ]) {
      const m = k.part((q) => {
        for (const e of [-1, 1]) q.box(0, e * 42 - 4, 0, 52, 8, 52, '#d8a24c', { ch: 1.5 });
        q.drum(0, -38, 0, 22, 3, 38, 14, '#bfe3e6').drum(0, 0, 0, 3, 22, 38, 14, '#bfe3e6').drum(0, -37, 0, 18, 8, 14, 14, '#ffb057', { glow: 0.5 });
        for (const e of [-1, 1]) q.pole([e * 21, -38, 0], [e * 21, 38, 0], 2.4, 2.4, 6, '#a8783a');
      });
      m.scale.setScalar(s);
      m.hour = [x, 62 * s, z];
      k.shade(x, z, 60 * s, 60 * s);
    }
    k.anim((t) => {
      for (const m of k.parts) {
        const u = (t * 0.25 + m.hour[2] * 0.13) % 1;
        m.position.set(m.hour[0], m.hour[1], -m.hour[2]);
        m.rotation.z = u > 0.8 ? ((1 - Math.cos(((u - 0.8) / 0.2) * Math.PI)) / 2) * Math.PI : 0;
      }
    });
  }

  function backups(k) {
    const { b, R, T } = k;
    const reel = (q, x, y, z, r, ry, lit) => {
      q.at(x, y, z, ry, Math.PI / 2);
      q.drum(0, 0, 0, r, r, 3, 26, '#c9c4d2')
        .drum(0, 3, 0, r * 0.8, r * 0.8, 7, 24, '#4b3b34', { open: true })
        .drum(0, 10, 0, r, r, 3, 26, '#dcd8e2');
      for (let i = 0; i < 3; i++) q.drum(Math.sin((i / 3) * TAU) * r * 0.56, 13, Math.cos((i / 3) * TAU) * r * 0.56, r * 0.23, r * 0.23, 0.6, 12, '#4b3b34');
      q.drum(0, 13, 0, r * 0.17, r * 0.15, 3, 12, lit ? T.enemy : '#6d687a', { glow: lit ? 0.8 : 0 });
      q.at();
    };
    /** A tape drive: two reels behind glass. */
    const drive = (x, z, ry, s, live) => {
      k.shade(x, z, 130 * s, 90 * s);
      b.from(x, 0, z, ry, s);
      b.box(0, 0, 0, 128, 250, 80, '#6f6a7d', { ch: 4 }).box(0, 78, -40, 112, 158, 3, '#2a2833', { ch: 1 }).box(0, 12, -40, 112, 54, 2, '#8b8699');
      for (let i = 0; i < 8; i++) b.box(-42 + i * 12, 44, -41.6, 7, 7, 1.4, i % 3 ? T.enemy : TONE.amber, { glow: 0.95, limb: 30 + i + Math.abs(x) });
      b.box(0, 86, -42, 46, 22, 3, '#a39db2');
      if (!live) for (const e of [-1, 1]) reel(b, e * 29, 172 + e * 24, -43, 30, 0, false);
      b.from();
      if (live)
        for (const e of [-1, 1]) {
          const m = k.part((q) => reel(q, 0, 0, 0, 30 * s, 0, true));
          const c = Math.cos(ry),
            sn = Math.sin(ry),
            X = e * 29 * s,
            Z = -43 * s;
          m.position.set(x + X * c - Z * sn, (172 + e * 24) * s, -(z + X * sn + Z * c));
          m.rotation.y = ry;
          m.turn = e;
        }
    };
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) drive(s * (650 + (i % 2) * 40), 40 + i * 180, -s * 0.5, 1, i % 2 === 0);
    // Shelves, going back further than anyone remembers.
    const LAB = ['1991', 'OLD', 'OLD_FINAL', 'FINAL_v2', 'DO NOT DELETE', 'MISC', 'MISC 2', 'BACKUP OF BACKUP', 'TAPE 0417', '???'];
    const shelf = (x, z, w, h, n) => {
      k.shade(x, z, w, 90);
      for (const s of [-1, 1]) b.at().box(x + (s * w) / 2, 0, z, 8, h, 80, '#54505f');
      for (let j = 0; j <= n; j++) {
        const y = (j * (h - 8)) / n;
        b.box(x, y, z, w, 6, 80, '#615c6e');
        if (j === n) break;
        for (let X = -w / 2 + 22; X < w / 2 - 16; X += 34) {
          const q = R();
          if (q < 0.18) continue;
          const H = (h / n) * (0.55 + R() * 0.2);
          if (q < 0.62)
            b.box(x + X, y + 6, z - 8, 27, H, 60, ['#8f8a9c', '#a59a86', '#6a7284', '#8a6f6a'][Math.floor(R() * 4)], { ch: 1 }).box(
              x + X,
              y + 6 + H * 0.45,
              z - 38.6,
              17,
              H * 0.3,
              1,
              '#ddd8cc',
              { no: 'b' },
            );
          else b.drum(x + X, y + 6, z - 10, 15, 15, H * 0.8, 12, '#b9b3c4');
        }
      }
    };
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) shelf(s * 1010, 120 + i * 280, 380, 230 + i * 30, 4);
    for (let i = 0; i < 8; i++)
      for (const s of [-1, 1]) {
        const x = s * 640,
          z = 1390 + i * 210,
          h = 330 + i * 22;
        shelf(x, z, 540, h, 5);
        k.text(LAB[(i * 2 + (s > 0 ? 1 : 0)) % LAB.length], 34, { x: s * 480, y: h + 20, z: z - 30, col: T.enemy, glow: 0.8, max: 250 });
      }
    // Floppy disks, the big ones.
    const floppy = (x, y, z, s, ry, rx, c, word) => {
      b.from(x, y, z, ry, s, rx).box(0, 0, 0, 100, 100, 7, c, { ch: 0 }).box(8, 66, -3.6, 52, 34, 1, '#c5c2cf').box(20, 71, -4.4, 13, 24, 1, c).from();
      k.pic(
        78 * s,
        46 * s,
        (g, W, H) => {
          g.fillStyle = '#eee9dc';
          g.fillRect(0, 0, W, H);
          g.fillStyle = 'rgba(90,70,150,.5)';
          for (let i = 1; i < 4; i++) g.fillRect(W * 0.05, H * (0.26 * i), W * 0.9, H * 0.02);
          g.fillStyle = '#3a3450';
          g.font = `700 ${H * 0.23}px ${MONO}`;
          g.fillText(word, W * 0.07, H * 0.23);
        },
        { x, y, z, ry, rx, up: 30 * s, out: 4.6 * s, key: 'fl' + word },
      );
      k.shade(x, z, 100 * s, 30 * s);
    };
    floppy(-575, 0, 130, 1.1, 0.5, -0.18, '#2f3d63', 'taxes 91');
    floppy(585, 0, 300, 1.2, -0.45, -0.18, '#5d2f42', 'do not lose');
    floppy(-585, 0, 700, 1.3, 0.4, -0.18, '#34574c', 'disk 1 of 40');
    floppy(590, 0, 850, 1.3, -0.4, -0.18, '#2f3d63', 'copy of copy');
    for (const s of [-1, 1]) {
      floppy(s * 420, 0, 1290, 2.3, -s * 0.3, -0.14, s < 0 ? '#5d2f42' : '#34574c', s < 0 ? 'save' : 'also save');
      for (let i = 0; i < 7; i++) b.at(s * 590, i * 9, 1190, i * 0.4).box(0, 0, 0, 100, 7, 100, ['#2f3d63', '#5d2f42', '#34574c', '#4a4658'][i % 4]);
    }
    k.anim((t, dt) => {
      for (const m of k.parts) m.children.length || (m.rotation.z += dt * 1.7 * (Math.sin(t * 0.5 + m.position.x) > -0.4 ? 1 : -2.4));
    });
  }

  function sandbox(k) {
    const { b, R, T } = k;
    const SAND = '#a98d60',
      WET = '#8a7049',
      DARK = '#6d5738';
    const dune = (x, z, rx, ry, rz) => b.at().dome(x, -ry * 0.12, z, rx, ry, rz, 14, 4, SAND, { paint: (u, v) => (v < 1 ? WET : u % 3 ? SAND : '#b39668') });
    for (const a of [
      [-760, 40, 210, 40, 130],
      [-980, 330, 260, 74, 170],
      [-690, 560, 150, 32, 110],
      [-1010, 760, 260, 90, 190],
      [780, 80, 220, 44, 130],
      [1000, 390, 250, 80, 170],
      [690, 640, 150, 34, 110],
      [1010, 850, 260, 96, 190],
    ])
      dune(...a);
    for (let i = 0; i < 18; i++) {
      const [x, z] = spot(k, 1450, 3100, 1200);
      dune(x + Math.sign(x) * 180, z, 220 + R() * 240, 70 + R() * 150, 180 + R() * 120);
    }
    /** Castles, with the bucket's ribs still on them. */
    const tower = (x, z, r, h, roof) => {
      k.shade(x, z, r * 2, r * 2);
      b.at()
        .drum(x, 0, z, r * 1.12, r, h, 16, SAND, { open: true })
        .drum(x, h, z, r * 1.14, r * 1.14, r * 0.3, 16, WET);
      for (let i = 0; i < 8; i++) b.at(x, h + r * 0.3, z, (i / 8) * TAU).box(0, 0, -r * 0.95, r * 0.42, r * 0.36, r * 0.3, SAND);
      b.at().box(x, h * 0.4, z - r * 1.02, r * 0.3, h * 0.24, r * 0.2, DARK, { ch: r * 0.1 });
      if (roof) {
        b.drum(x, h + r * 0.3, z, r * 0.9, 1, r * 1.5, 14, WET, { open: true }).box(x, h + r * 1.7, z, 1.6, r * 1.1, 1.6, '#efe4cc');
        b.tri([x, h + r * 2.75, -z], [x + r * 0.95, h + r * 2.5, -z], [x, h + r * 2.2, -z], T.enemy, 0.55).tri(
          [x, h + r * 2.75, -z],
          [x, h + r * 2.2, -z],
          [x + r * 0.95, h + r * 2.5, -z],
          T.enemy,
          0.55,
        );
      }
    };
    const castle = (x, z, s) => {
      for (const p of [-1, 1]) for (const q of [-1, 1]) tower(x + p * 92 * s, z + q * 74 * s, 30 * s, 92 * s, q < 0);
      for (const p of [-1, 1]) b.at().box(x + p * 92 * s, 0, z, 26 * s, 58 * s, 120 * s, WET);
      for (const p of [-1, 1]) for (let i = 0; i < 5; i++) b.box(x + p * 92 * s, 58 * s, z + (i - 2) * 24 * s, 26 * s, 11 * s, 12 * s, SAND);
      for (const q of [-1, 1]) {
        b.box(x, 0, z + q * 74 * s, 140 * s, 58 * s, 24 * s, WET);
        for (let i = 0; i < 6; i++) b.box(x + (i - 2.5) * 23 * s, 58 * s, z + q * 74 * s, 12 * s, 11 * s, 24 * s, SAND);
      }
      b.box(x, 0, z - 87 * s, 38 * s, 38 * s, 3 * s, DARK, { ch: 6 * s });
      tower(x, z + 8 * s, 44 * s, 134 * s, true);
    };
    castle(-800, 330, 1);
    castle(810, 420, 1.05);
    castle(-800, 1230, 1.7);
    castle(830, 1330, 1.8);
    castle(-560, 2000, 2.2);
    castle(600, 2160, 2.3);
    // Toys left out overnight.
    const bucket = (x, z, s, c) => {
      k.shade(x, z, 70 * s, 70 * s);
      b.at()
        .drum(x, 0, z, 24 * s, 35 * s, 62 * s, 18, c, { open: true })
        .drum(x, 57 * s, z, 38 * s, 38 * s, 7 * s, 18, mix(c, '#ffffff', 0.2))
        .drum(x, 64 * s, z, 33 * s, 33 * s, 0.6, 18, WET);
      b.hoop(x, 60 * s, z, 36 * s, 2.4 * s, 0.3, Math.PI - 0.3, 12, 6, '#e9e2d0');
    };
    bucket(-610, 160, 1.05, '#c2503f');
    bucket(620, 250, 1.1, '#3f7fb0');
    bucket(-640, 860, 1.4, '#3f7fb0');
    bucket(650, 940, 1.4, '#c2503f');
    const block = (x, y, z, s, ry, c, L) => {
      b.from(x, y, z, ry, s).box(0, 0, 0, 60, 60, 60, c, { ch: 0 });
      for (const [w, h, X, Y] of [
        [60, 7, 0, 0],
        [60, 7, 0, 53],
        [7, 60, -26.5, 0],
        [7, 60, 26.5, 0],
      ])
        b.box(X, Y, -30.4, w, h, 2, mix(c, '#ffffff', 0.28));
      b.from();
      k.text(L, 38 * s, { x: x + Math.sin(ry) * 32 * s, y: y + 30 * s, z: z - Math.cos(ry) * 32 * s, ry, col: '#fff6e0' });
      if (!y) k.shade(x, z, 60 * s, 60 * s);
    };
    block(-600, 0, 420, 1.1, 0.4, '#c98a3a', 'T');
    block(-590, 66, 424, 1.1, 0.1, '#5c8f4d', 'E');
    block(-630, 0, 640, 1.2, 0.7, '#a94c44', 'S');
    block(600, 0, 520, 1.1, -0.5, '#4a78a8', 'T');
    block(620, 0, 690, 1.2, -0.2, '#c98a3a', '1');
    block(610, 72, 694, 1.1, -0.6, '#a94c44', '2');
    for (const s of [-1, 1]) {
      // spades, blade up
      b.from(s * 575, 0, 1010, -s * 0.3, 1.5, -0.24)
        .cut(
          [
            [-18, 60],
            [18, 60],
            [24, 104],
            [14, 132],
            [-14, 132],
            [-24, 104],
          ],
          0,
          5,
          s > 0 ? '#d8a83e' : '#5c8f4d',
          { mid: [0, 95], back: true },
        )
        .box(0, -10, 0, 7, 74, 7, '#e9dcc0')
        .from();
      k.shade(s * 575, 1010, 40, 20);
      // the edge of the box
      for (let i = 0; i < 6; i++) b.at().box(s * 1230, 0, -60 + i * 262, 46, 74, 256, i % 2 ? '#8f6a3f' : '#a47c4b', { ch: 4 });
      for (let i = 0; i < 9; i++)
        b.at(s * (330 + (i % 2) * 24), 0, 1330 + i * 130)
          .box(0, 0, 0, 9, 74, 9, '#3a3324')
          .box(0, 48, -5, 64, 19, 3, '#e4c83e')
          .box(-20, 48, -6.8, 12, 19, 1, '#2b2517')
          .box(8, 48, -6.8, 12, 19, 1, '#2b2517');
    }
    k.text('TEST AREA', 40, { x: -700, y: 96, z: 1130, ry: 0.3, col: '#ffe9a8', glow: 0.7 });
    k.text('NOTHING HERE IS REAL', 26, { x: 700, y: 90, z: 1150, ry: -0.3, col: '#ffe9a8', glow: 0.7 });
  }

  function kernel(k) {
    const { b, R, T } = k;
    const ROCK = '#2a2028',
      LIP = '#4b3038';
    // Ribs of the machine, arching up either side.
    const rib = (z, r, w) => {
      for (const s of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const a0 = 0.04 + i * 0.13,
            a1 = a0 + 0.115,
            p = (a, q) => [s * (z < 1300 ? 0 : -170) + s * Math.cos(a) * q, Math.sin(a) * q - 10];
          const [A, B, C, D] = [p(a0, r), p(a0, r + w), p(a1, r + w * (1 - i * 0.03)), p(a1, r)],
            F = -z + 24,
            G = -z - 24;
          const f = (e, zz) => [e[0], e[1], zz],
            q = s > 0 ? [A, B, C, D] : [D, C, B, A];
          b.at().quad(...q.map((e) => f(e, F)), i % 2 ? ROCK : '#332730');
          const [i0, i1] = s > 0 ? [D, A] : [A, D];
          b.quad(f(i0, F), f(i1, F), f(i1, G), f(i0, G), T.enemy, 0.42);
          const [o0, o1] = s > 0 ? [B, C] : [C, B];
          b.quad(f(o0, F), f(o0, G), f(o1, G), f(o1, F), LIP).quad(f(o1, F), f(o0, F), f(o0, G), f(o1, G), LIP);
        }
        k.shade(s * (r + w / 2 - (z < 1300 ? 0 : 170)), z, w, 60);
      }
    };
    for (let i = 0; i < 6; i++) rib(-40 + i * 236, 600, 74);
    for (let i = 0; i < 7; i++) rib(1430 + i * 230, 560, 100);
    // Pillars of memory, addresses running up them.
    const hex = (seed) => (g, W, H) => {
      const r = rng(seed);
      g.font = `500 ${W * 0.17}px ${MONO}`;
      for (let y = W * 0.2; y < H; y += W * 0.24) {
        g.fillStyle = r() < 0.12 ? '#ffe0c4' : `rgba(255,125,77,${0.25 + r() * 0.6})`;
        g.fillText(
          Math.floor(r() * 65535 * 255)
            .toString(16)
            .padStart(6, '0')
            .toUpperCase()
            .slice(0, 7),
          W * 0.1,
          y,
        );
      }
    };
    const pillar = (x, z, w, h, i) => {
      k.shade(x, z, w, w);
      b.at()
        .box(x, 0, z, w, h, w, '#191318', { ch: 5 })
        .box(x, h, z, w * 0.5, 3, w * 0.5, T.enemy, { glow: 0.9, limb: 50 + i });
      k.pic(w * 0.84, h * 0.92, hex(1 + (i % 6)), { x, y: h * 0.48, z: z - w / 2 - 0.8, glow: 0.9, key: `hex${i % 6}${h > w * 3.4 ? 't' : ''}` });
    };
    let n = 0;
    for (const [x, z, w, h] of [
      [-790, 90, 90, 190],
      [-960, 230, 110, 300],
      [-780, 430, 90, 240],
      [-1010, 610, 130, 400],
      [-800, 800, 100, 300],
      [-1020, 1000, 140, 460],
      [800, 60, 90, 200],
      [970, 260, 110, 310],
      [790, 450, 90, 230],
      [1000, 640, 130, 420],
      [800, 830, 100, 310],
      [1030, 1040, 140, 470],
    ])
      pillar(x, z, w, h, n++);
    for (let i = 0; i < 22; i++) {
      const [x, z] = spot(k, 1400, 3000, 1000);
      pillar(x + Math.sign(x) * 120, z, 110 + R() * 70, 380 + R() * 420, n++);
    }
    // Cracks, with light coming up.
    for (let i = 0; i < 16; i++) {
      const s = i % 2 ? 1 : -1;
      let x = s * (570 + R() * 60),
        z = -90 + i * 84;
      for (let e = 0; e < 5; e++) {
        const X = x + s * (36 + R() * 60),
          Z = z + (R() - 0.5) * 70,
          w = 5 - e * 0.9;
        b.at()
          .quad([x, 0.8, -z + w], [X, 0.8, -Z + w], [X, 0.8, -Z - w], [x, 0.8, -z - w], T.enemy, 0.95)
          .quad([x, 0.8, -z - w], [X, 0.8, -Z - w], [X, 0.8, -Z + w], [x, 0.8, -z + w], T.enemy, 0.95);
        x = X;
        z = Z;
      }
    }
    // The core.
    b.at().dome(0, 40, 3150, 330, 330, 330, 22, 7, '#ff9a63', { glow: 0.85, shine: (u, v) => ((u + v) % 3 ? 0.9 : 0.6), paint: (u, v) => ((u + v) % 3 ? '#ffb27d' : '#e0653a') });
    for (let i = 0; i < 3; i++) {
      const m = k.part((q) => {
        for (let e = 0; e < 5; e++) q.hoop(0, 0, 0, 400 + i * 70, 13 - i * 2, (e / 5) * TAU, (e / 5) * TAU + 0.95, 9, 6, i % 2 ? '#6b4048' : '#8d5a55', { glow: 0.12 });
      });
      m.position.set(0, 100, -3150);
      m.ring = i;
    }
    k.anim((t, dt) => {
      for (const m of k.parts) {
        m.rotation.z += dt * (m.ring % 2 ? -0.16 : 0.22);
        m.rotation.x = Math.sin(t * 0.13 + m.ring * 2) * 0.35;
        m.rotation.y = Math.cos(t * 0.11 + m.ring) * 0.35;
      }
    });
  }

  Object.assign(CT, {
    THEMES,
    MONO,
    SANS,
    /** The floor of a sector: [colours, light runs or null]. */
    floor: (i, size) => tile(size, 77 + i, THEMES[i].floor, FLOORS[i]),
    room: (i, k) => [spam, login, sheet, chat, board, terms, popups, backups, sandbox, kernel][i](k),
  });
})();
