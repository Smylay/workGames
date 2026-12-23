// Blackseam machine art: the faces of the buttons, dials, levers, signs and other machines, drawn in code like the rest of the
// textures (art.js has the painter). BS.paintMachines() returns { name: { px, glow } }, 64 x 64 each: palette indices, and how
// brightly each pixel shines by itself (0..255). The six symbols differ in shape as well as colour, because puzzles hang on
// telling them apart.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.paintMachines = function paintMachines() {
    const { R, c, hash, fbm, vnoise, ridge, shade, tex, M, Paint, build } = BS.art;
    const out = {};

    // ------------------------------------------------------------------ the symbols, on a square from -1 to 1
    const tri = (...pts) => M.poly(pts).f;
    const ell = (x, y, a, b) => M.ell(x, y, a, b).f;
    const cap = (...a) => M.cap(...a).f;
    const box = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const any = (...f) => (x, y) => f.some((q) => q(x, y));
    const SHAPES = [
      any(cap(-0.62, 0.8, 0.22, -0.4, 0.1, 0.1), cap(-0.6, -0.7, 0.24, -0.5, 0.04, 0.17), cap(0.24, -0.5, 0.72, 0.28, 0.17, 0.04)), // pick
      any((x, y) => box(-0.42, -0.2, 0.42, 0.55)(x, y) && !ell(0, 0.18, 0.24, 0.3)(x, y), ell(0, 0.24, 0.1, 0.2), box(-0.56, 0.55, 0.56, 0.75), tri(-0.42, -0.2, 0.42, -0.2, 0.22, -0.45, -0.22, -0.45), (x, y) => y < -0.42 && Math.abs(Math.hypot(x, y + 0.45) - 0.33) < 0.07), // lamp
      any(ell(0, 0.28, 0.52, 0.5), tri(0, -0.88, 0.48, 0.12, -0.48, 0.12)), // drop
      (x, y) => { // gear
        const r = Math.hypot(x, y);
        return r > 0.22 && (r < 0.56 || (r < 0.82 && Math.cos(Math.atan2(y, x) * 8) > 0.1));
      },
      any(ell(-0.05, 0.16, 0.46, 0.27), ell(0.42, -0.16, 0.2, 0.2), tri(0.56, -0.28, 0.92, -0.12, 0.56, 0), tri(-0.35, 0.06, -0.94, -0.12, -0.86, 0.3), tri(-0.36, 0.05, 0.2, 0.05, -0.42, -0.72), box(-0.12, 0.4, -0.04, 0.76), box(0.1, 0.4, 0.18, 0.76)), // bird
      any(tri(-0.16, -0.62, 0.16, -0.62, 0.36, -0.38, 0.42, 0.14, 0.68, 0.46, -0.68, 0.46, -0.42, 0.14, -0.36, -0.38), ell(0, 0.62, 0.16, 0.16), ell(0, -0.72, 0.1, 0.1)), // bell
    ];
    const RAMP = [R.fire, R.gold, R.ice, R.violet, R.acid, R.blood];

    // ------------------------------------------------------------------ a face to paint on
    class Face extends Paint {
      constructor() {
        super(64, 64);
        this.glow = new Uint8Array(4096);
      }
      /** Paint where inside(x, y) holds: index from col (a number or a function), and shining by k. */
      fill(inside, col, k = 0) {
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            if (!inside(x + 0.5, y + 0.5)) continue;
            this.d[y * 64 + x] = typeof col === 'function' ? col(x, y) : col;
            this.glow[y * 64 + x] = k;
          }
        }
      }
      symbol(n, x, y, r, sh, k) {
        this.fill((a, b) => SHAPES[n]((a - x) / r, (b - y) / r), c(RAMP[n], sh), k);
      }
      /** A steel plate with a bevelled rim and a screw in each corner. */
      plate(ramp = R.steel, base = 0.34) {
        this.fill(() => true, (x, y) => {
          const e = Math.min(x, y, 63 - x, 63 - y);
          const lit = Math.min(x, y) <= Math.min(63 - x, 63 - y);
          return c(ramp, shade(e === 0 ? 0.06 : e < 4 ? base + (lit ? 0.24 : -0.16) : e === 4 ? 0.1 : base + fbm(x, y, 3, 16) * 0.18));
        });
        for (const [x, y] of [[8, 8], [54, 8], [8, 54], [54, 54]]) {
          this.rect(x, y, 3, 3, c(R.stone, 9));
          this.px(x + 1, y + 1, c(R.stone, 2));
        }
      }
      lampAt(x, y, ramp, on) {
        this.fill(M.ell(x, y, 5, 5).f, c(R.stone, 1));
        this.fill(M.ell(x, y, 3.6, 3.6).f, c(ramp, on ? 13 : 3), on ? 255 : 0);
      }
    }
    const make = (name, draw) => {
      const f = new Face();
      draw(f);
      out[name] = { px: f.d, glow: f.glow };
    };

    SHAPES.forEach((_, n) => {
      for (const on of [0, 1]) {
        make(`button${n}${on}`, (f) => {
          f.plate();
          f.fill(M.ell(32, 32, 25, 25).f, c(R.stone, 1));
          f.fill(M.ell(32, 32, 23.5, 23.5).f, c(RAMP[n], on ? 12 : 4), on ? 220 : 26);
          f.shape(M.ell(32, on ? 32 : 31, on ? 19 : 21, on ? 19 : 21), R.stone, { bevel: on ? 3 : 7, base: on ? 3 : 5, gain: 12 });
          f.symbol(n, 32, on ? 32 : 31, 14, on ? 14 : 9, on ? 255 : 70);
        });
      }
      make(`dial${n}`, (f) => {
        f.plate();
        f.shape(M.ell(32, 32, 26, 26), R.gold, { bevel: 5, base: 7, gain: 13 });
        for (let k = 0; k < 24; k++) {
          const a = (k * Math.PI) / 12;
          const r = k % 4 ? 22.5 : 21;
          f.line(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, 32 + Math.cos(a) * 24, 32 + Math.sin(a) * 24, c(R.stone, 1));
        }
        f.fill(M.ell(32, 32, 18.5, 18.5).f, c(R.stone, 1));
        f.fill(M.ell(32, 32, 17, 17).f, (x, y) => c(R.steel, shade(0.12 + fbm(x, y, 5, 8) * 0.06)), 0);
        f.symbol(n, 32, 32, 14, 12, 170);
        f.fill(M.poly([28, 1, 36, 1, 32, 8]).f, c(R.fire, 12), 255); // the mark it is read at
      });
      for (let dots = 0; dots <= 4; dots++) {
        make(`sign${n}${dots}`, (f) => {
          // an enamel plaque; the dots say which place in a row it stands for
          f.fill(() => true, (x, y) => {
            const e = Math.min(x, y, 63 - x, 63 - y);
            return e < 1 ? c(R.stone, 1) : e < 4 ? c(R.earth, 8 - e) : c(R.bone, shade(0.72 + fbm(x, y, 8, 16) * 0.16 - (vnoise(x, y, 8, 16, 9) > 0.8 ? 0.2 : 0)));
          });
          const y = dots ? 26 : 32;
          f.fill((a, b) => SHAPES[n]((a - 33) / 19, (b - y - 1) / 19), c(R.stone, 3));
          f.fill((a, b) => SHAPES[n]((a - 32) / 19, (b - y) / 19), c(RAMP[n], RAMP[n] === R.ice || RAMP[n] === R.acid || RAMP[n] === R.fire ? 6 : 8), 40);
          for (let k = 0; k < dots; k++) f.fill(M.ell(32 + (k - (dots - 1) / 2) * 10, 54, 3.4, 3.4).f, c(R.stone, 1));
        });
      }
      for (const on of [0, 1]) {
        make(`light${n}${on}`, (f) => {
          // a signal lamp: a symbol in dark glass, with or without something burning behind it
          f.plate(R.stone, 0.2);
          f.fill(M.rect(9, 9, 46, 46).f, c(R.stone, 1));
          f.fill(M.rect(11, 11, 42, 42).f, (x, y) => (on ? c(RAMP[n], 5 + ((x + y) & 1)) : c(R.stone, 2)), on ? 90 : 0);
          f.symbol(n, 32, 32, 18, on ? 14 : 4, on ? 255 : 0);
        });
      }
    });
    for (const on of [0, 1]) {
      make(`lever${on}`, (f) => {
        f.plate();
        f.rect(26, 10, 12, 44, c(R.stone, 1));
        f.rect(28, 12, 8, 40, c(R.stone, 4));
        for (let y = 14; y < 52; y += 6) f.rect(29, y, 6, 1, c(R.stone, 7));
        const y = on ? 16 : 42;
        f.shape(M.cap(32, 32, 32, y, 3.4, 3), R.steel, { bevel: 3, base: 10 });
        f.shape(M.ell(32, y, 9, 7), R.blood, { bevel: 5, base: 9, gain: 13 });
        f.fill(M.poly([14, 22, 20, 22, 17, 15]).f, c(on ? R.gold : R.stone, on ? 14 : 6), on ? 220 : 0);
        f.fill(M.poly([14, 42, 20, 42, 17, 49]).f, c(on ? R.stone : R.gold, on ? 6 : 10), 0);
        f.lampAt(48, on ? 18 : 46, on ? R.gold : R.stone, on);
      });
      make(`plunger${on}`, (f) => {
        f.plate(R.earth, 0.36);
        f.rect(12, 34, 40, 20, c(R.blood, 6));
        f.rect(12, 34, 40, 1, c(R.blood, 10));
        f.rect(12, 53, 40, 1, c(R.blood, 2));
        BS.art.drawText(f, 'BLAST', 17, 41, c(R.bone, 14));
        const y = on ? 27 : 12;
        f.rect(29, y, 6, 34 - y, c(R.steel, 9));
        f.rect(29, y, 1, 34 - y, c(R.steel, 13));
        f.shape(M.cap(18, y, 46, y, 4, 4), R.stone, { bevel: 4, base: 7 });
        f.lampAt(52, 28, on ? R.acid : R.blood, true);
      });
      make(`target${on}`, (f) => {
        // a gong hung out of reach: ring it with a shot
        f.fill(() => true, c(R.stone, 1));
        const ring = (r, ramp, sh, k) => f.fill(M.ell(32, 32, r, r).f, (x, y) => c(ramp, sh + (x + y < 58 ? 1 : 0)), k);
        f.shape(M.ell(32, 32, 31, 31), R.gold, { bevel: 5, base: 7, gain: 12 });
        ring(25, on ? R.stone : R.blood, on ? 3 : 8, on ? 0 : 120);
        ring(18, R.bone, on ? 4 : 12, on ? 0 : 90);
        ring(11, on ? R.acid : R.blood, on ? 11 : 10, on ? 255 : 200);
        ring(4, on ? R.acid : R.white, 13, 255);
      });
      make(`pad${on}`, (f) => f.fill(() => true, (x, y) => {
        const e = Math.min(x, y, 63 - x, 63 - y);
        if (e < 8) return ((x + y) >> 3) & 1 ? c(R.gold, on ? 13 : 9) : c(R.stone, 1);
        return c(R.steel, shade(e === 8 ? 0.1 : 0.4 + fbm(x, y, 4, 16) * 0.2 + ((x & 7) === 0 || (y & 7) === 0 ? -0.1 : 0)));
      }, 0));
      if (on) for (let i = 0; i < 4096; i++) if (out.pad1.px[i] === c(R.gold, 13)) out.pad1.glow[i] = 150;
    }
    make('note', (f) => {
      f.fill(() => true, (x, y) => c(R.earth, shade(0.26 + vnoise(x, y, 4, 32, 61) * 0.2 - (Math.min(x, y, 63 - x, 63 - y) < 2 ? 0.16 : 0))));
      f.fill(M.poly([11, 7, 54, 9, 52, 57, 9, 55]).f, (x, y) => c(R.bone, shade(0.8 + fbm(x, y, 12, 16) * 0.18)), 36);
      f.rect(16, 13, 26, 3, c(R.blood, 6));
      for (let k = 0; k < 7; k++) {
        for (let x = 15; x < 48 - (hash(k, 3, 5) * 14); x++) if (hash(x >> 1, k, 6) > 0.22) f.rect(x, 21 + k * 5, 1, 2, c(R.stone, 4));
      }
      f.fill(M.ell(32, 9, 2.6, 2.6).f, c(R.blood, 10));
    });

    // ------------------------------------------------------------------ whole blocks and floors
    const block = (name, px, glow) => {
      out[name] = { px, glow: glow || new Uint8Array(4096) };
    };
    block('gate', tex((x, y) => {
      // a shutter of iron slats between two rails
      if (x < 5 || x > 58) return c(R.stone, shade(0.24 + (x === 0 || x === 59 ? 0.2 : 0) + ((y & 15) === 7 ? 0.2 : 0)));
      if (y > 55) return ((x + y) >> 3) & 1 ? c(R.gold, 9) : c(R.stone, 1);
      const k = y % 9;
      const rust = vnoise(x, y, 16, 8, 71);
      return c(rust > 0.72 ? R.rust : R.steel, shade((k === 0 ? 0.04 : k === 1 ? 0.62 : 0.46 - k * 0.032) + fbm(x, y, 72, 8) * 0.1 - (x === 5 || x === 58 ? 0.2 : 0)));
    }));
    block('belt', tex((x, y) => {
      // ribbed rubber: the ribs run across, the belt runs along x
      if (y < 4 || y > 59) return c(R.steel, shade((y === 0 || y === 60 ? 0.6 : 0.34) + ((x & 15) < 3 ? 0.2 : 0)));
      const k = x & 7;
      const v = Math.abs(y - 32) / 32;
      if (((x + Math.floor(v * 16)) & 31) < 4) return c(R.gold, 7);
      return c(R.stone, shade((k === 0 ? 0.36 : k === 7 ? 0.05 : 0.16) + hash(x, y, 81) * 0.05));
    }));
    block('vent', tex((x, y) => {
      // a round fan under bars
      const r = Math.hypot(x - 31.5, y - 31.5);
      if (r > 30) return c(R.steel, shade(0.34 + fbm(x, y, 91, 16) * 0.2 - (Math.min(x, y, 63 - x, 63 - y) < 1 ? 0.2 : 0)));
      if (r > 27) return ((Math.floor((Math.atan2(y - 31.5, x - 31.5) + Math.PI) * 5.1) & 1) ? c(R.gold, 10) : c(R.stone, 1));
      if ((x & 7) < 2 || r < 5) return c(R.steel, shade((x & 7) === 0 ? 0.66 : 0.4));
      const a = Math.atan2(y - 31.5, x - 31.5) + r * 0.05;
      return c(R.steel, Math.cos(a * 4) > 0.2 ? 4 : 1);
    }));
    block('press', tex((x, y) => {
      const e = Math.min(x, y, 63 - x, 63 - y);
      if (e < 7) return ((x + y) >> 3) & 1 ? c(R.gold, 9) : c(R.stone, 1);
      const sx = (x & 15) - 7.5;
      const sy = (y & 15) - 7.5;
      const stud = Math.max(Math.abs(sx), Math.abs(sy));
      return c(vnoise(x, y, 8, 8, 95) > 0.74 ? R.rust : R.steel, shade(stud > 6 ? 0.14 : 0.32 + (sx + sy < 0 ? 0.16 : -0.06)));
    }));
    /** The nine wall textures again, about to give way. */
    const { walls } = build();
    for (let n = 1; n <= 9; n++) {
      // jagged lines running out from where the rock is weakest, forking as they go
      const crack = new Uint8Array(4096);
      let seed = n * 7919;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const run = (x, y, a, len, wide) => {
        for (let k = 0; k < len; k++) {
          for (let q = 0; q < (k < len * wide ? 2 : 1); q++) crack[((y & 63) << 6) | ((x + q) & 63)] = 2;
          if (rnd() < 0.3) a += (rnd() - 0.5) * 1.7;
          x += Math.round(Math.cos(a) + (rnd() - 0.5) * 0.5);
          y += Math.round(Math.sin(a) + (rnd() - 0.5) * 0.5);
          if (x < 2 || x > 61 || y < 2 || y > 61) return;
          if (rnd() < 0.055) run(x, y, a + (rnd() < 0.5 ? -0.9 : 0.9), (len - k) * 0.6, 0);
        }
      };
      const turn = rnd() * 6.3;
      for (let k = 0; k < 6; k++) run(31, 35, turn + k * 1.05 + (rnd() - 0.5) * 0.5, 22 + rnd() * 16, 0.45);
      block(`crack${n}`, walls[n].map((p, i) => {
        if (crack[i]) return c(R.stone, 0) || 1;
        if (crack[(i + 4031) & 4095] || crack[(i + 4095) & 4095]) return (p & 0xf0) | Math.min(15, (p & 15) + 4); // a lit edge
        return p;
      }));
    }
    return out;
  };
})(window.WorkGames);
