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
    const box = (P, x, y, w, h, ramp, base, o) => P.shape(M.rect(x, y, w, h), ramp, Object.assign({ bevel: 2.5, base, gain: 10, outline: OL }, o));
    const poly = (P, pts, ramp, base, o) => P.shape(M.poly(pts), ramp, Object.assign({ bevel: 3, base, gain: 11, outline: OL }, o));
    const glove = (P, x, y, r = 9, back = false) => {
      ball(P, x, y, r, r * 0.9, R.rust, 8, { bevel: r * 0.8, gain: 11, outline: OL });
      if (back) return;
      for (let k = -1; k <= 1; k++) P.line(x - r * 0.6, y - r * 0.5 + k * (r * 0.3), x + r * 0.5, y - r * 0.5 + k * (r * 0.3) - 1, c(R.rust, 3), 1);
      P.px(x - r * 0.55, y - r * 0.8, c(R.rust, 13));
    };
    /** A sleeve running from a glove off the bottom edge: plain overall cloth with one reflective stripe. */
    const sleeve = (P, x0, y0, x1, y1, r) => {
      limb(P, x0, y0, x1, y1, r, r * 1.25, R.steel, 5, { bevel: r, outline: OL });
      const t = 0.3;
      const mx = x0 + (x1 - x0) * t;
      const my = y0 + (y1 - y0) * t;
      const dx = y1 - y0;
      const dy = x0 - x1;
      const m = Math.hypot(dx, dy) || 1;
      P.line(mx - (dx / m) * r * 0.8, my - (dy / m) * r * 0.8, mx + (dx / m) * r * 0.8, my + (dy / m) * r * 0.8, c(R.bone, 12), 2);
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
    function cyl(P, x, y, w, h, ramp, base, gain) {
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w;
        const lit = 1 - Math.abs(u - 0.32) * 1.7;
        for (let j = 0; j < h; j++) {
          const dith = (BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] + 0.5) / 16;
          P.px(x + i, y + j, ramp * 16 + Math.max(0, Math.min(15, Math.floor(base + (lit - 0.5) * gain + dith))));
        }
      }
    }
    const hands = (P, dy, o) => {
      // left hand supports from the side, right hand on the grip; sleeves run off the bottom
      sleeve(P, o.lx - 6, o.ly + dy + 6, o.lx - 34, H + 26, 10);
      sleeve(P, o.rx + 6, o.ry + dy + 8, o.rx + 36, H + 26, 11);
      glove(P, o.lx, o.ly + dy, o.lr || 13);
      glove(P, o.rx, o.ry + dy, o.rr || 14);
    };

    // ---------------------------------------------------------------- pick: a curved head on a long handle
    const pick = (hx, hy, tx, ty, span, tilt) => (P) => {
      limb(P, hx, hy, tx, ty, 4, 3.2, R.earth, 6, { outline: OL });
      const dx = tx - hx;
      const dy = ty - hy;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const cx = tx + ux * span * 0.5;
      const cy = ty + uy * span * 0.5;
      const tip = (side) => [tx + nx * span * side - ux * span * 0.1 + tilt * side, ty + ny * span * side - uy * span * 0.1 + span * 0.1];
      const A = tip(1);
      const B = tip(-1);
      let prev = A;
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const px = (1 - t) * (1 - t) * A[0] + 2 * (1 - t) * t * cx + t * t * B[0];
        const py = (1 - t) * (1 - t) * A[1] + 2 * (1 - t) * t * cy + t * t * B[1];
        const r = 1 + 5 * Math.sin(t * Math.PI);
        limb(P, prev[0], prev[1], px, py, i === 1 ? 1 : Math.max(1, r), r, R.steel, 8, { bevel: Math.max(1.2, r * 0.7), gain: 10 });
        prev = [px, py];
      }
      ball(P, tx, ty, 6.5, 6.5, R.stone, 5, { bevel: 4, outline: OL });
      glove(P, hx + ux * 14, hy + uy * 14, 12);
      sleeve(P, hx + ux * 24, hy + uy * 24 + 6, hx + 20, H + 34, 10);
    };
    const pickFrames = [
      frame(pick(90, 118, 78, 54, 32, 4)),
      frame(pick(112, 118, 118, 40, 28, 3)),
      frame(pick(66, 130, 62, 66, 44, 0)),
      frame(pick(56, 122, 36, 62, 30, -3)),
    ];

    // ---------------------------------------------------------------- rivet pistol
    const pistol = (flashSize) => (P, dy) => {
      poly(P, [57, 36 + dy, 71, 36 + dy, 85, 86 + dy, 43, 86 + dy], R.steel, 7.5, { bevel: 7, gain: 12 });
      P.line(60, 40 + dy, 51, 84 + dy, c(R.steel, 13), 1);
      P.line(68, 40 + dy, 76, 84 + dy, c(R.steel, 4), 1);
      P.rect(62, 30 + dy, 4, 8, c(R.stone, 4));
      P.rect(62, 30 + dy, 1, 8, c(R.stone, 11));
      for (const x of [48, 75]) {
        P.rect(x, 78 + dy, 6, 7, c(R.stone, 3));
        P.rect(x, 78 + dy, 6, 1, c(R.stone, 11));
      }
      box(P, 38, 84 + dy, 52, 18, R.stone, 5, { bevel: 4 });
      P.rect(40, 91 + dy, 48, 4, c(R.rust, 9));
      P.rect(40, 91 + dy, 48, 1, c(R.rust, 13));
      poly(P, [47, 100 + dy, 81, 100 + dy, 90, H + 12 + dy, 38, H + 12 + dy], R.earth, 5, { bevel: 6 });
      hands(P, dy, { lx: 36, ly: 100, rx: 84, ry: 102 });
      if (flashSize) flash(P, 64, 28, flashSize);
    };
    const pistolFrames = [frame(pistol(0)), frame(pistol(18), 6), frame(pistol(0), 3), frame(pistol(0), 1)];

    // ---------------------------------------------------------------- scattergun
    const scatter = (o) => (P, dy) => {
      const fy = o.pump || 0;
      poly(P, [54, 30 + dy, 74, 30 + dy, 84, 74 + dy, 44, 74 + dy], R.steel, 7, { bevel: 8, gain: 12 });
      P.line(58, 34 + dy, 50, 72 + dy, c(R.steel, 13), 1);
      ball(P, 64, 28 + dy, 17, 6, R.stone, 8, { bevel: 4, gain: 12, outline: OL });
      ball(P, 64, 28 + dy, 12.5, 3.8, R.stone, 1, { flat: 1, bevel: 0 });
      box(P, 38, 60 + fy + dy, 52, 20, R.earth, 7, { bevel: 4 });
      for (let k = 0; k < 5; k++) P.rect(40, 64 + fy + k * 3 + dy, 48, 1, c(R.earth, 3));
      box(P, 34, 78 + dy, 60, 22, R.stone, 5, { bevel: 4 });
      P.rect(62, 84 + dy, 20, 6, c(R.gold, 6));
      P.rect(62, 84 + dy, 20, 1, c(R.gold, 11));
      poly(P, [44, 98 + dy, 84, 98 + dy, 92, H + 12 + dy, 36, H + 12 + dy], R.earth, 5, { bevel: 6 });
      hands(P, dy, { lx: 33, ly: 70 + fy, rx: 80, ry: 104, lr: 14 });
      if (o.flash) flash(P, 64, 20, o.flash);
      if (o.shell) {
        P.rect(94, 70 + dy, 5, 9, c(R.blood, 8));
        P.rect(94, 77 + dy, 5, 3, c(R.gold, 10));
      }
    };
    const scatterFrames = [
      frame(scatter({})),
      frame(scatter({ flash: 28 }), 9),
      frame(scatter({ pump: 12, shell: true }), 5),
      frame(scatter({ pump: 20 }), 3),
      frame(scatter({ pump: 8 }), 1),
    ];

    // ---------------------------------------------------------------- spinner (rotary gun)
    const spinner = (rot, flashSize) => (P, dy) => {
      poly(P, [48, 36 + dy, 80, 36 + dy, 92, 88 + dy, 36, 88 + dy], R.steel, 6.5, { bevel: 10, gain: 13 });
      for (let k = 0; k < 5; k++) P.line(40, 46 + k * 9 + dy, 88, 42 + k * 9 + dy, c(R.steel, 3), 1);
      ball(P, 64, 32 + dy, 19, 8.5, R.stone, 7, { bevel: 5, gain: 12, outline: OL });
      for (let i = 0; i < 4; i++) {
        const a = rot + (i / 4) * TAU;
        const bx = 64 + Math.cos(a) * 11;
        const by = 32 + dy + Math.sin(a) * 4.4;
        ball(P, bx, by, 4.8, 3.3, R.stone, 3, { bevel: 2, outline: OL });
        ball(P, bx, by, 2.6, 1.8, R.stone, 1, { flat: 1, bevel: 0 });
      }
      box(P, 92, 56 + dy, 24, 38, R.rust, 6, { bevel: 4 });
      for (let k = 0; k < 6; k++) {
        const t = (k + (rot > 1 ? 0.5 : 0)) / 6;
        const bx = 90 - t * 24;
        const by = 60 + dy + t * 26;
        P.rect(bx, by, 8, 3, c(R.gold, 10));
        P.rect(bx, by, 8, 1, c(R.gold, 14));
      }
      box(P, 34, 86 + dy, 60, 16, R.stone, 5, { bevel: 3 });
      poly(P, [44, 100 + dy, 84, 100 + dy, 92, H + 12 + dy, 36, H + 12 + dy], R.earth, 5, { bevel: 6 });
      hands(P, dy, { lx: 33, ly: 92, rx: 78, ry: 104 });
      if (flashSize) flash(P, 64, 24, flashSize);
    };
    const spinnerFrames = [frame(spinner(0.2, 0)), frame(spinner(0.95, 17), 2), frame(spinner(1.7, 13), 1), frame(spinner(2.45, 17), 2)];

    // ---------------------------------------------------------------- thumper (blasting launcher)
    const thumper = (o) => (P, dy) => {
      poly(P, [44, 38 + dy, 84, 38 + dy, 100, 90 + dy, 28, 90 + dy], R.rust, 6.5, { bevel: 12, gain: 13 });
      for (const y of [54, 72]) P.rect(36 - (y - 54) / 3, y + dy, 56 + (y - 54) * 0.7, 3, c(R.stone, 3));
      P.rect(38, 55 + dy, 52, 1, c(R.stone, 9));
      ball(P, 64, 36 + dy, 23, 9.5, R.rust, 9, { bevel: 6, gain: 12, outline: OL });
      ball(P, 64, 37 + dy, 17, 6.4, R.stone, 1, { flat: 1, bevel: 0 });
      if (!o.fired) {
        ball(P, 64, 39 + dy, 10, 3.8, R.blood, 6, { bevel: 3, gain: 8 });
        P.line(64, 37 + dy, 69, 30 + dy, c(R.earth, 8), 1);
        P.px(70, 29 + dy, c(R.fire, 15));
      }
      box(P, 58, 28 + dy, 12, 4, R.stone, 4, { bevel: 1 });
      box(P, 34, 88 + dy, 60, 14, R.stone, 5, { bevel: 3 });
      poly(P, [46, 100 + dy, 82, 100 + dy, 92, H + 12 + dy, 36, H + 12 + dy], R.earth, 5, { bevel: 6 });
      hands(P, dy, { lx: 30, ly: 78, rx: 82, ry: 104, lr: 14 });
      if (o.smoke) {
        for (let k = 0; k < 9; k++) {
          const sx = 64 + (hash(k, 1, 95) - 0.5) * 46;
          const sy = 26 + dy - hash(k, 2, 95) * 14;
          const rr = 5 + hash(k, 3, 95) * 6;
          ball(P, sx, sy, rr, rr * 0.8, R.stone, 6 + hash(k, 4, 95) * 3, { bevel: rr, gain: 5 });
        }
      }
      if (o.flash) flash(P, 64, 26, o.flash);
    };
    const thumperFrames = [frame(thumper({})), frame(thumper({ fired: true, flash: 32 }), 10), frame(thumper({ fired: true, smoke: true }), 7), frame(thumper({ fired: true }), 14), frame(thumper({}), 4)];

    // ---------------------------------------------------------------- sunlamp
    const sunlamp = (power) => (P, dy) => {
      cyl(P, 55, 58 + dy, 18, 36, R.stone, 5.5, 11);
      box(P, 82, 66 + dy, 16, 28, R.steel, 5, { bevel: 3 });
      P.rect(85, 70 + dy, 10, 18, c(R.ice, 6 + power * 5));
      P.rect(86, 71 + dy, 8, 5, c(R.ice, 11 + power * 3));
      ball(P, 64, 36 + dy, 36, 27, R.gold, 6, { bevel: 8, gain: 12, outline: OL });
      ball(P, 64, 38 + dy, 29, 21, R.gold, 9, { bevel: 14, gain: 6 });
      ball(P, 64, 38 + dy, 18, 13, R.white, 10 + power * 4, { bevel: 12, gain: 5 });
      ball(P, 64, 38 + dy, 7, 5, R.white, 15, { flat: 15, bevel: 0 });
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.4;
        P.line(64 + Math.cos(a) * 13, 38 + dy + Math.sin(a) * 9, 64 + Math.cos(a) * 31, 38 + dy + Math.sin(a) * 23, c(R.gold, 4), 1);
      }
      poly(P, [50, 92 + dy, 78, 92 + dy, 88, H + 12 + dy, 40, H + 12 + dy], R.earth, 5, { bevel: 6 });
      hands(P, dy, { lx: 42, ly: 86, rx: 78, ry: 104, lr: 12 });
      if (power > 0) {
        for (let k = 0; k < 50; k++) {
          const a = hash(k, 1, 97) * TAU;
          const rr = 38 + hash(k, 2, 97) * 14;
          const x = 64 + Math.cos(a) * rr;
          const y = 38 + dy + Math.sin(a) * rr * 0.75;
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
