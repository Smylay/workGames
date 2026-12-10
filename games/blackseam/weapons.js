// Blackseam art, part 4: the first-person weapons, the status-bar face and the status-bar plate.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.sprites3 = function sprites3(art) {
    const { R, c, Paint, M, hash, BAYER, drawText, textWidth } = art;
    const { limb, ball, sprite, OL } = BS.sprites;
    const TAU = Math.PI * 2;
    const W = 128;
    const H = 104;
    // ---------------------------------------------------------------- shared parts for the weapon art
    // Weapons are seen from behind and a little above, the way you hold them. Each part is painted on its own layer
    // so it gets a dark outline of its own; that is what keeps the pieces of a small sprite readable.
    const sh = (v) => Math.max(0, Math.min(15, Math.round(v)));
    const dith = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;
    const layer = (P, fn) => {
      const T = new Paint(W, H);
      fn(T);
      T.outline(OL);
      P.blit(T, 0, 0);
    };
    const half = (y0, y1, w0, w1, y) => (w0 + (w1 - w0) * ((y - y0) / Math.max(1, y1 - y0))) / 2;
    /**
     * A hard-surface body: a lit top face with two flanks that flare toward the viewer. (cx, y0, w0) is the far end
     * (the muzzle side), (y1, w1) the near end. `top` is the share of the width taken by the top face.
     */
    const slab = (P, cx, y0, y1, w0, w1, ramp, base, o = {}) => {
      const topF = o.top === undefined ? 0.58 : o.top;
      for (let y = Math.round(y0); y <= Math.round(y1); y++) {
        const t = (y - y0) / Math.max(1, y1 - y0);
        const hw = half(y0, y1, w0, w1, y);
        const th = hw * topF;
        for (let x = Math.round(cx - hw); x < Math.round(cx + hw); x++) {
          const dx = x + 0.5 - cx;
          const s = Math.abs(dx) <= th ? base + 2 + t * 1.6 - (Math.abs(dx) / Math.max(1, th)) * 0.9 : dx < 0 ? base - 0.6 + t * 1.2 : base - 3.6 + t * 1.2;
          P.px(x, y, c(ramp, sh(s + dith(x, y) * 0.9)));
        }
        P.px(Math.round(cx - th), y, c(ramp, sh(base + 6)));
        P.px(Math.round(cx + th), y, c(ramp, sh(base - 4.5)));
      }
    };
    /** A round tube with cylinder shading across its width. */
    const tube = (P, cx, y0, y1, w0, w1, ramp, base, gain = 10) => {
      for (let y = Math.round(y0); y <= Math.round(y1); y++) {
        const t = (y - y0) / Math.max(1, y1 - y0);
        const w = w0 + (w1 - w0) * t;
        for (let x = Math.round(cx - w / 2); x < Math.round(cx + w / 2); x++) {
          const u = (x + 0.5 - (cx - w / 2)) / w;
          const lit = 1 - Math.abs(u - 0.33) * 1.9;
          P.px(x, y, c(ramp, sh(base + (lit - 0.5) * gain + t + dith(x, y) * 0.8)));
        }
      }
    };
    /** A work-gloved fist seen from behind: knuckles, finger gaps and a buckled cuff. (x, y) is the top centre. */
    const fist = (P, x, y, o = {}) => {
      const w = o.w || 30;
      const h = o.h || 24;
      layer(P, (T) => {
        T.shape(M.poly([x - w / 2 + 5, y, x + w / 2 - 5, y, x + w / 2, y + 6, x + w / 2 - 1, y + h, x - w / 2 + 1, y + h, x - w / 2, y + 6]), R.rust, { bevel: 5, base: 8.5, gain: 11 });
        for (let k = 1; k <= 3; k++) {
          const fx = Math.round(x - w / 2 + (w * k) / 4);
          T.line(fx, y + 3, fx, y + 11, c(R.rust, 3), 1);
          T.px(fx + 1, y + 2, c(R.rust, 14));
        }
        T.line(x - w / 2 + 4, y + 12, x + w / 2 - 4, y + 12, c(R.rust, 4), 1);
        T.rect(x - w / 2 + 2, y + h - 8, w - 4, 6, c(R.earth, 5));
        T.rect(x - w / 2 + 2, y + h - 8, w - 4, 1, c(R.earth, 11));
        T.rect(x - 2, y + h - 8, 5, 6, c(R.gold, 8));
        T.rect(x - 2, y + h - 8, 5, 1, c(R.gold, 14));
      });
    };
    /** A teal coverall sleeve running off the bottom edge, with one reflective stripe. */
    const sleeve = (P, x0, y0, x1, y1, r) => {
      layer(P, (T) => {
        limb(T, x0, y0, x1, y1, r, r * 1.3, R.teal, 6.5, { bevel: r, gain: 12 });
        const mx = x0 + (x1 - x0) * 0.32;
        const my = y0 + (y1 - y0) * 0.32;
        const dx = y1 - y0;
        const dy = x0 - x1;
        const m = Math.hypot(dx, dy) || 1;
        T.line(mx - (dx / m) * r * 0.85, my - (dy / m) * r * 0.85, mx + (dx / m) * r * 0.85, my + (dy / m) * r * 0.85, c(R.bone, 13), 2);
      });
    };
    const arms = (P, dy, o) => {
      sleeve(P, o.rx + 2, o.ry + dy + 16, o.rx + 40, H + 36, 11);
      sleeve(P, o.lx - 2, o.ly + dy + 16, o.lx - 40, H + 36, 10);
      fist(P, o.lx, o.ly + dy, { w: o.lw || 28 });
      fist(P, o.rx, o.ry + dy, { w: o.rw || 30 });
    };
    const flash = (P, x, y, s, ramp = R.fire) => {
      const pts = [];
      const n = 9;
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * TAU - Math.PI / 2;
        const rr = i % 2 ? s * 0.45 : s * (0.85 + (hash(i, 1, 90) - 0.5) * 0.35);
        pts.push(x + Math.cos(a) * rr * 0.95, y + Math.sin(a) * rr);
      }
      P.shape(M.poly(pts), ramp, { bevel: s * 0.5, base: 13, gain: 3 });
      ball(P, x, y, s * 0.3, s * 0.3, R.white, 15, { flat: 15, bevel: 0 });
    };
    /** Draw a weapon frame onto a fresh canvas; `fn(P, dy)` paints it, shifted down by dy for recoil. */
    const frame = (fn, dy = 0) => {
      const P = new Paint(W, H);
      fn(P, dy);
      P.outline(OL);
      return sprite(P, { ax: W / 2, ay: H });
    };

    // ---------------------------------------------------------------- pick: a curved head on a long handle
    const pick = (hx, hy, tx, ty, span, tilt) => (P) => {
      const dx = tx - hx;
      const dy = ty - hy;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      layer(P, (T) => {
        limb(T, hx, hy, tx, ty, 5, 3.8, R.earth, 6.5, { bevel: 3.6, gain: 12 });
        for (let k = 0; k < 4; k++) {
          const t = 0.14 + k * 0.05;
          T.line(hx + dx * t - nx * 4.5, hy + dy * t - ny * 4.5, hx + dx * t + nx * 4.5, hy + dy * t + ny * 4.5, c(R.earth, 3), 1);
        }
      });
      layer(P, (T) => {
        const tip = (side) => [tx + nx * span * side - ux * span * 0.1 + tilt * side, ty + ny * span * side - uy * span * 0.1 + span * 0.12];
        const A = tip(1);
        const B = tip(-1);
        // two quadratic curves between the tips: the outer rim far out, the inner edge close to the handle
        const ctl = (d) => [2 * (tx + ux * span * d) - (A[0] + B[0]) / 2, 2 * (ty + uy * span * d) - (A[1] + B[1]) / 2];
        const bez = (k, t) => [(1 - t) * (1 - t) * A[0] + 2 * (1 - t) * t * k[0] + t * t * B[0], (1 - t) * (1 - t) * A[1] + 2 * (1 - t) * t * k[1] + t * t * B[1]];
        const outer = ctl(0.66);
        const inner = ctl(0.2);
        const pts = [];
        for (let i = 0; i <= 16; i++) pts.push(...bez(outer, i / 16));
        for (let i = 16; i >= 0; i--) pts.push(...bez(inner, i / 16));
        T.shape(M.poly(pts), R.steel, { bevel: 3.6, base: 8.5, gain: 11 });
        ball(T, tx, ty, 7, 7, R.stone, 6, { bevel: 4.5, gain: 11 });
        T.px(tx - 2, ty - 3, c(R.stone, 14));
      });
      const f1 = [hx + ux * 12, hy + uy * 12];
      const f2 = [hx + ux * 36, hy + uy * 36];
      sleeve(P, f1[0] + 2, f1[1] + 12, f1[0] + 22, H + 38, 10);
      fist(P, f1[0], f1[1] - 4, { w: 26 });
      fist(P, f2[0], f2[1] - 8, { w: 24 });
    };
    const pickFrames = [
      frame(pick(88, 112, 76, 48, 34, 4)),
      frame(pick(108, 112, 112, 34, 30, 3)),
      frame(pick(64, 124, 60, 62, 46, 0)),
      frame(pick(54, 116, 32, 58, 32, -3)),
    ];

    // ---------------------------------------------------------------- rivet pistol: brass nozzle, serrated slide, air hose
    const pistol = (flashSize) => (P, dy) => {
      layer(P, (T) => {
        let prev = [76, 74];
        for (const [x, y] of [[92, 72], [104, 82], [110, 98], [108, 122]]) {
          limb(T, prev[0], prev[1] + dy, x, y + dy, 2.8, 2.8, R.stone, 5, { bevel: 2.8, gain: 9 });
          prev = [x, y];
        }
        T.rect(100, 84 + dy, 9, 3, c(R.gold, 9));
      });
      layer(P, (T) => {
        slab(T, 64, 22 + dy, 46 + dy, 13, 18, R.gold, 8, { top: 0.66 });
        T.rect(63, 17 + dy, 3, 6, c(R.stone, 4));
        T.px(63, 17 + dy, c(R.stone, 13));
      });
      layer(P, (T) => {
        slab(T, 64, 44 + dy, 84 + dy, 20, 38, R.steel, 7.5, { top: 0.6 });
        T.line(64, 48 + dy, 64, 62 + dy, c(R.steel, 12), 1);
        for (let y = 66; y <= 80; y += 3) {
          const hw = half(44, 84, 20, 38, y);
          const th = hw * 0.6;
          T.line(Math.round(64 - hw) + 2, y + dy, Math.round(64 - th) - 2, y + dy, c(R.steel, 2), 1);
          T.line(Math.round(64 + th) + 2, y + dy, Math.round(64 + hw) - 2, y + dy, c(R.steel, 1), 1);
        }
        T.rect(54, 66 + dy, 5, 6, c(R.stone, 5));
        T.rect(54, 66 + dy, 5, 1, c(R.stone, 13));
        T.rect(69, 66 + dy, 5, 6, c(R.stone, 3));
        T.rect(69, 66 + dy, 5, 1, c(R.stone, 11));
      });
      arms(P, dy, { lx: 50, ly: 82, rx: 72, ry: 76, lw: 30, rw: 32 });
      if (flashSize) flash(P, 64, 16 + dy, flashSize);
    };
    const pistolFrames = [frame(pistol(0)), frame(pistol(18), 6), frame(pistol(0), 3), frame(pistol(0), 1)];

    // ---------------------------------------------------------------- scattergun: long vented barrel, ridged pump
    const scatter = (o) => (P, dy) => {
      const fy = o.pump || 0;
      layer(P, (T) => {
        slab(T, 64, 24 + dy, 76 + dy, 17, 32, R.steel, 7, { top: 0.62 });
        T.line(64, 28 + dy, 64, 72 + dy, c(R.steel, 13), 1);
        for (let y = 32; y < 70; y += 5) {
          T.px(62, y + dy, c(R.steel, 3));
          T.px(66, y + dy, c(R.steel, 3));
        }
        T.rect(63, 18 + dy, 3, 7, c(R.gold, 11));
        T.px(63, 18 + dy, c(R.gold, 15));
      });
      layer(P, (T) => {
        slab(T, 64, 52 + fy + dy, 76 + fy + dy, 40, 48, R.earth, 6.5, { top: 0.74 });
        for (let k = 0; k < 6; k++) {
          const yy = 56 + fy + dy + k * 3;
          T.line(46, yy, 82, yy, c(R.earth, 3), 1);
          T.line(46, yy + 1, 82, yy + 1, c(R.earth, 10), 1);
        }
      });
      layer(P, (T) => {
        slab(T, 64, 74 + dy, 96 + dy, 42, 52, R.stone, 5.5, { top: 0.7 });
        T.rect(78, 80 + dy, 10, 6, c(R.stone, 1));
        if (o.shell) {
          T.rect(80, 77 + dy, 6, 8, c(R.blood, 9));
          T.rect(80, 82 + dy, 6, 3, c(R.gold, 12));
        }
      });
      arms(P, dy, { lx: 33, ly: 56 + fy, rx: 72, ry: 86, lw: 30, rw: 32 });
      if (o.flash) flash(P, 64, 20 + dy, o.flash);
    };
    const scatterFrames = [
      frame(scatter({})),
      frame(scatter({ flash: 28 }), 9),
      frame(scatter({ pump: 12, shell: true }), 5),
      frame(scatter({ pump: 20 }), 3),
      frame(scatter({ pump: 8 }), 1),
    ];

    // ---------------------------------------------------------------- spinner: a ring of barrels that turns, belt-fed
    const spinner = (rot, flashSize) => (P, dy) => {
      const bs = [0, 1, 2, 3].map((i) => {
        const a = rot + (i / 4) * TAU;
        return { x: 64 + Math.cos(a) * 17, z: Math.sin(a) };
      });
      bs.sort((a, b) => a.z - b.z);
      for (const b of bs) layer(P, (T) => tube(T, b.x, 22 + dy - b.z * 3, 68 + dy - b.z * 3, 9, 13, R.steel, 6 + b.z * 1.6, 11));
      for (const yy of [36, 54]) {
        layer(P, (T) => {
          const hw = Math.round(26 + (yy - 22) * 0.1);
          T.rect(64 - hw, yy + dy, hw * 2, 5, c(R.gold, 6));
          T.rect(64 - hw, yy + dy, hw * 2, 1, c(R.gold, 12));
          T.rect(64 - hw, yy + dy + 4, hw * 2, 1, c(R.gold, 3));
          for (const bx of [-hw + 3, hw - 4]) T.px(64 + bx, yy + dy + 2, c(R.stone, 3));
        });
      }
      layer(P, (T) => {
        slab(T, 64, 64 + dy, 94 + dy, 54, 74, R.stone, 5.5, { top: 0.7 });
        T.rect(54, 72 + dy, 20, 5, c(R.gold, 7));
        T.rect(54, 72 + dy, 20, 1, c(R.gold, 13));
      });
      layer(P, (T) => {
        T.shape(M.rect(94, 54 + dy, 26, 40), R.rust, { bevel: 3, base: 6.5, gain: 11 });
        T.rect(97, 59 + dy, 20, 3, c(R.rust, 3));
        T.rect(97, 76 + dy, 20, 3, c(R.rust, 3));
        for (let k = 0; k < 6; k++) {
          const t = (k + (rot > 1 ? 0.5 : 0)) / 6;
          T.rect(92 - t * 22, 58 + dy + t * 26, 8, 3, c(R.gold, 10));
          T.rect(92 - t * 22, 58 + dy + t * 26, 8, 1, c(R.gold, 14));
        }
      });
      arms(P, dy, { lx: 34, ly: 86, rx: 70, ry: 90, lw: 30, rw: 32 });
      if (flashSize) flash(P, 64, 18 + dy, flashSize);
    };
    const spinnerFrames = [frame(spinner(0.2, 0)), frame(spinner(0.95, 17), 2), frame(spinner(1.7, 13), 1), frame(spinner(2.45, 17), 2)];

    // ---------------------------------------------------------------- thumper: a fat mortar tube loaded from the top with a red charge
    const thumper = (o) => (P, dy) => {
      layer(P, (T) => {
        slab(T, 64, 34 + dy, 92 + dy, 46, 66, R.rust, 6.5, { top: 0.6 });
        for (const [yy, hh] of [[40, 4], [70, 5], [84, 5]]) {
          const w = Math.round(half(34, 92, 46, 66, yy) * 2);
          T.rect(64 - (w >> 1), yy + dy, w, hh, c(R.gold, 6));
          T.rect(64 - (w >> 1), yy + dy, w, 1, c(R.gold, 12));
        }
        T.rect(55, 47 + dy, 18, 22, c(R.stone, 1));
        T.rect(55, 47 + dy, 18, 1, c(R.stone, 6));
        if (!o.fired) {
          T.shape(M.rect(58, 50 + dy, 12, 18), R.blood, { bevel: 3, base: 8, gain: 10 });
          T.rect(58, 56 + dy, 12, 2, c(R.bone, 12));
          T.line(64, 50 + dy, 69, 43 + dy, c(R.earth, 9), 1);
          T.px(70, 42 + dy, c(R.fire, 15));
          T.px(69, 42 + dy, c(R.fire, 12));
        }
      });
      layer(P, (T) => {
        slab(T, 64, 27 + dy, 37 + dy, 54, 56, R.steel, 6, { top: 0.8 });
        T.rect(60, 20 + dy, 8, 9, c(R.stone, 4));
        T.rect(60, 20 + dy, 8, 1, c(R.stone, 12));
        T.rect(63, 17 + dy, 2, 4, c(R.gold, 13));
      });
      arms(P, dy, { lx: 26, ly: 72, rx: 76, ry: 88, lw: 30, rw: 32 });
      if (o.smoke) {
        for (let k = 0; k < 9; k++) {
          const sx = 64 + (hash(k, 1, 95) - 0.5) * 46;
          const sy = 30 + dy - hash(k, 2, 95) * 14;
          const rr = 5 + hash(k, 3, 95) * 6;
          ball(P, sx, sy, rr, rr * 0.8, R.stone, 6 + hash(k, 4, 95) * 3, { bevel: rr, gain: 5 });
        }
      }
      if (o.flash) flash(P, 64, 26 + dy, o.flash);
    };
    const thumperFrames = [frame(thumper({})), frame(thumper({ fired: true, flash: 32 }), 10), frame(thumper({ fired: true, smoke: true }), 7), frame(thumper({ fired: true }), 14), frame(thumper({}), 4)];

    // ---------------------------------------------------------------- sunlamp: a big brass reflector on a grip, with a power cell
    const sunlamp = (power) => (P, dy) => {
      layer(P, (T) => {
        tube(T, 64, 62 + dy, 96 + dy, 14, 18, R.stone, 5.5, 11);
        T.rect(55, 62 + dy, 18, 2, c(R.stone, 11));
      });
      layer(P, (T) => {
        T.shape(M.rect(82, 66 + dy, 18, 30), R.steel, { bevel: 3, base: 5.5, gain: 11 });
        T.rect(86, 70 + dy, 10, 20, c(R.ice, 6 + power * 5));
        T.rect(87, 71 + dy, 8, 5, c(R.ice, 11 + power * 3));
      });
      layer(P, (T) => {
        ball(T, 64, 38 + dy, 36, 27, R.gold, 6, { bevel: 8, gain: 12 });
        ball(T, 64, 40 + dy, 29, 21, R.gold, 9, { bevel: 14, gain: 6 });
        ball(T, 64, 40 + dy, 18, 13, R.white, 10 + power * 4, { bevel: 12, gain: 5 });
        ball(T, 64, 40 + dy, 7, 5, R.white, 15, { flat: 15, bevel: 0 });
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU + 0.4;
          T.line(64 + Math.cos(a) * 13, 40 + dy + Math.sin(a) * 9, 64 + Math.cos(a) * 31, 40 + dy + Math.sin(a) * 23, c(R.gold, 4), 1);
        }
      });
      arms(P, dy, { lx: 38, ly: 84, rx: 70, ry: 88, lw: 28, rw: 30 });
      if (power > 0) {
        for (let k = 0; k < 50; k++) {
          const a = hash(k, 1, 97) * TAU;
          const rr = 38 + hash(k, 2, 97) * 14;
          const x = 64 + Math.cos(a) * rr;
          const y = 40 + dy + Math.sin(a) * rr * 0.75;
          if (!P.get(x, y)) P.px(x, y, c(hash(k, 3, 97) > 0.5 ? R.white : R.gold, 11 + (k % 4)));
        }
      }
    };
    const sunFrames = [frame(sunlamp(0)), frame(sunlamp(1), 3), frame(sunlamp(0.5), 1)];

    const weapons = { pick: pickFrames, pistol: pistolFrames, scattergun: scatterFrames, spinner: spinnerFrames, thumper: thumperFrames, sunlamp: sunFrames };

    // ---------------------------------------------------------------- the face in the status bar (24 x 28)
    // tier 0 is healthy (80+) .. tier 4 nearly dead. mode: 'calm' | 'left' | 'right' | 'pain' | 'grin' | 'dead' | 'rage'
    const LENS = [R.acid, R.moss, R.gold, R.fire, R.blood];
    function face(tier, mode) {
      const P = new Paint(24, 28);
      const dead = mode === 'dead';
      const lensRamp = mode === 'rage' ? R.white : dead ? R.stone : LENS[tier];
      ball(P, 12, 18, 9.5, 10, R.skin, 8, { bevel: 8, gain: 10, outline: OL });
      // hard hat and lamp
      ball(P, 12, 9, 11, 6.2, R.gold, 8, { bevel: 5, gain: 11, outline: OL });
      P.rect(1, 11, 22, 2, c(R.gold, 5));
      P.rect(1, 11, 22, 1, c(R.gold, 11));
      P.rect(9, 2, 6, 4, c(R.stone, 3));
      P.rect(10, 3, 4, 2, c(R.ice, dead ? 3 : 14));
      if (tier >= 3) for (const [x, y] of [[4, 8], [5, 9], [6, 10]]) P.px(x, y, c(R.gold, 2));
      // goggle strap and lenses
      P.rect(2, 15, 20, 2, c(R.stone, 2));
      const lx = mode === 'left' ? -1 : mode === 'right' ? 1 : 0;
      const lens = (cx) => {
        if (dead) {
          P.line(cx - 2, 14, cx + 2, 18, c(R.stone, 12), 1);
          P.line(cx + 2, 14, cx - 2, 18, c(R.stone, 12), 1);
          return;
        }
        const squint = mode === 'pain' ? 1.2 : 3.3;
        ball(P, cx, 16, 4.2, squint + 0.7, R.stone, 3, { flat: 3, bevel: 0 });
        if (mode === 'grin') {
          P.line(cx - 3, 17, cx, 14, c(lensRamp, 13), 1);
          P.line(cx, 14, cx + 3, 17, c(lensRamp, 13), 1);
          P.line(cx - 3, 18, cx, 15, c(lensRamp, 9), 1);
          P.line(cx, 15, cx + 3, 18, c(lensRamp, 9), 1);
        } else {
          ball(P, cx + lx, 16, 3.3, squint, lensRamp, 12, { bevel: 3, gain: 4 });
          P.px(cx + lx, 16, c(R.white, 15));
        }
      };
      lens(7.5);
      lens(16.5);
      if (tier >= 3 && !dead) {
        P.line(14, 13, 18, 19, OL, 1);
        P.px(15, 15, c(lensRamp, 14));
      }
      const brow = mode === 'pain' ? [[4, 12, 10, 14], [20, 12, 14, 14]] : mode === 'rage' ? [[4, 12, 10, 14], [20, 12, 14, 14]] : tier >= 2 ? [[4, 13, 10, 13], [20, 14, 14, 13]] : [[4, 13, 10, 13], [20, 13, 14, 13]];
      for (const [x0, y0, x1, y1] of brow) P.line(x0, y0, x1, y1, c(R.stone, 2), 1);
      // respirator with two filter canisters
      P.shape(M.poly([4, 20, 20, 20, 17, 27, 7, 27]), R.stone, { bevel: 4, base: 5, gain: 10, outline: OL });
      for (const cx of [6, 18]) {
        ball(P, cx, 23, 3.3, 3.3, R.steel, 7, { bevel: 3, outline: OL });
        P.px(cx - 1, 22, c(R.steel, 14));
      }
      P.rect(10, 22, 4, 1, c(R.stone, 10));
      P.rect(10, 24, 4, 1, c(R.stone, 10));
      if (tier >= 1) for (const [x, y] of [[6, 7], [19, 18], [3, 19]]) P.px(x, y, c(R.blood, 8));
      if (tier >= 2) {
        P.rect(14, 18, 2, 5, c(R.blood, 7));
        P.px(14, 22, c(R.blood, 11));
      }
      if (tier >= 3) {
        P.rect(3, 21, 3, 2, c(R.blood, 7));
        P.rect(18, 5, 2, 4, c(R.blood, 6));
      }
      P.outline(OL);
      return sprite(P);
    }
    const faces = {};
    for (let t = 0; t < 5; t++) for (const m of ['calm', 'left', 'right', 'pain', 'grin', 'rage']) faces[t + m] = face(t, m);
    faces.dead = face(4, 'dead');

    // ---------------------------------------------------------------- status bar plate (320 x 32)
    function hudBar() {
      const P = new Paint(320, 32);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 320; x++) {
          let t = 0.32 + art.fbm(x & 63, y * 2, 301, 16) * 0.12;
          if (y === 0) t = 0.1;
          else if (y === 1) t += 0.22;
          else if (y === 2) t += 0.08;
          if ((x % 64) === 0) t -= 0.12;
          P.d[y * 320 + x] = c(R.steel, art.shade(t - 0.1));
        }
      }
      const well = (x, y, w, h) => {
        P.rect(x - 1, y - 1, w + 2, h + 2, c(R.stone, 1));
        P.rect(x, y, w, h, c(R.stone, 2));
        P.rect(x, y + h - 1, w, 1, c(R.stone, 5));
        P.rect(x + w - 1, y, 1, h, c(R.stone, 4));
      };
      well(3, 3, 26, 28); // face
      well(33, 3, 52, 28); // health
      well(89, 3, 46, 28); // armour
      well(139, 3, 30, 28); // keys
      well(173, 3, 62, 28); // weapons
      well(239, 3, 78, 28); // ammo
      const lab = (t, x, y) => drawText(P, t, x, y, c(R.gold, 10), 1);
      lab('HEALTH', 36, 5);
      lab('ARMOR', 92, 5);
      lab('AMMO', 242, 5);
      lab('KEYS', 142, 5);
      for (const x of [1, 87, 137, 171, 237, 318]) for (const y of [2, 29]) {
        P.px(x, y, c(R.steel, 13));
        P.px(x + 1, y + 1, c(R.steel, 2));
      }
      return sprite(P);
    }

    // small key icons for the bar (8 x 10)
    const keyIcons = {};
    for (const [name, ramp] of [['crimson', R.blood], ['cobalt', R.ice], ['brass', R.gold]]) {
      const P = new Paint(8, 10);
      P.shape(M.not(M.ell(4, 2.6, 3.4, 2.6), M.ell(4, 2.6, 1.2, 1)), ramp, { bevel: 1.5, base: 10, gain: 6 });
      P.rect(3, 5, 2, 5, c(ramp, 9));
      P.rect(5, 7, 2, 1, c(ramp, 8));
      P.rect(5, 9, 2, 1, c(ramp, 8));
      keyIcons[name] = sprite(P);
    }

    return { weapons, faces, hudBar: hudBar(), keyIcons };
  };
})(window.WorkGames);
