// Blackseam art, part 2: monster, pickup, decoration and effect sprites. Each is a Paint (palette indices, 0 =
// see-through) drawn from shaded shapes: nothing is loaded from a file. Plain script, runs in Node too.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const { R, c, Paint, M, hash } = BS.art;
  const OL = c(R.stone, 1); // outline colour
  const TAU = Math.PI * 2;

  const limb = (P, x0, y0, x1, y1, r0, r1, ramp, base, o) => P.shape(M.cap(x0, y0, x1, y1, r0, r1), ramp, Object.assign({ bevel: Math.min(r0, r1) + 0.6, base, gain: 12 }, o));
  const ball = (P, x, y, rx, ry, ramp, base, o) => P.shape(M.ell(x, y, rx, ry), ramp, Object.assign({ bevel: Math.min(rx, ry), base, gain: 13 }, o));
  const sprite = (P, extra) => Object.assign({ w: P.w, h: P.h, d: P.d }, extra);

  /** Fall-over death frames from a standing frame: tips about the feet, flattens, and bleeds. */
  function deathFrames(P, o = {}) {
    const pool = o.pool || R.blood;
    const steps = o.squash
      ? [[0, 32, 61, 1.04, 0.82, 0, 0], [0, 32, 61, 1.12, 0.58, 0, 0], [0, 32, 61, 1.22, 0.36, 0, 0], [0, 32, 61, 1.3, 0.22, 0, 0]]
      : [[0.28, 32, 61, 1, 0.98, -3, 0], [0.8, 32, 61, 1, 0.92, -9, 0], [1.32, 32, 61, 1, 0.75, -16, 0], [1.5708, 32, 61, 1, 0.46, -21, 0]];
    return steps.map((s, i) => {
      const Q = new Paint(64, 64);
      const r = 6 + i * 5;
      Q.shape(M.ell(32 + (i > 0 ? 3 : 0), 61, r, 2 + i * 1.2), pool, { bevel: 2, base: 5, gain: 6 });
      Q.blit(P.transformed(...s), 0, 0);
      return Q;
    });
  }
  /** Generic gore burst for an "extreme death": three frames of flying then settled chunks. */
  function goreFrames(ramp, bone = R.bone) {
    const out = [];
    for (let f = 0; f < 3; f++) {
      const Q = new Paint(64, 64);
      const spread = [9, 17, 22][f];
      const fall = [-10, -2, 8][f];
      Q.shape(M.ell(32, 61, 8 + f * 8, 2 + f * 1.5), R.blood, { bevel: 2, base: 5, gain: 6 });
      for (let i = 0; i < 11; i++) {
        const a = hash(i, 1, 200) * TAU;
        const rr = spread * (0.35 + hash(i, 2, 200) * 0.65);
        const x = 32 + Math.cos(a) * rr * 1.15;
        const y = Math.min(60, 44 + Math.sin(a) * rr * 0.7 + fall + (f === 2 ? hash(i, 3, 200) * 6 : 0));
        const s = 1.5 + hash(i, 4, 200) * 3;
        ball(Q, x, y, s, s * 0.8, hash(i, 5, 200) > 0.72 ? bone : ramp, 8, { bevel: 1.5 });
      }
      Q.outline(OL);
      out.push(Q);
    }
    return out;
  }

  // ------------------------------------------------------------------ Foreman: hitscan gunman in a long coat
  function foreman(pose, ph) {
    const P = new Paint(64, 64);
    const sw = Math.sin(ph * TAU) * 5;
    const lean = pose === 'pain' ? -3 : 0;
    limb(P, 28, 41, 27 + sw, 58, 4.2, 3.4, R.stone, 3);
    limb(P, 36, 41, 37 - sw, 58, 4.2, 3.4, R.stone, 3);
    ball(P, 26.5 + sw, 60.5, 5.5, 3.2, R.earth, 4, { bevel: 2 });
    ball(P, 37.5 - sw, 60.5, 5.5, 3.2, R.earth, 4, { bevel: 2 });
    P.shape(M.poly([21 + lean, 21, 43 + lean, 21, 49, 54, 15, 54]), R.steel, { bevel: 8, base: 4.5, gain: 10, outline: OL });
    P.line(32 + lean, 22, 27, 44, c(R.stone, 2), 1);
    P.line(32 + lean, 22, 37, 44, c(R.stone, 2), 1);
    P.shape(M.poly([30 + lean, 22, 34 + lean, 22, 36, 44, 28, 44]), R.bone, { bevel: 2, base: 7, gain: 6 });
    P.rect(21, 43, 22, 2, c(R.earth, 3));
    P.rect(31, 43, 3, 2, c(R.gold, 10));
    P.line(18, 53, 46, 53, c(R.steel, 8), 1);
    const gun = (x0, y0, x1, y1) => {
      limb(P, x0, y0, x1, y1, 2.2, 1.9, R.stone, 3, { outline: OL });
      limb(P, x0 - 1, y0 + 1, x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3 + 1, 3.2, 3, R.earth, 4);
      P.line(x1, y1 - 1, x1 - (x1 - x0) * 0.35, y1 - (y1 - y0) * 0.35 - 1, c(R.stone, 12), 1);
    };
    if (pose === 'aim' || pose === 'fire') {
      limb(P, 21, 25, 29, 36, 3.6, 3, R.steel, 5, { outline: OL });
      limb(P, 43, 25, 36, 36, 3.6, 3, R.steel, 5, { outline: OL });
      ball(P, 33, 35, 5.5, 5.5, R.stone, 3, { bevel: 3 });
      ball(P, 33, 35, 3.4, 3.4, R.stone, 1, { flat: 1, bevel: 0 });
      P.px(31, 33, c(R.stone, 9));
      P.px(32, 33, c(R.stone, 7));
      if (pose === 'fire') {
        const flash = M.poly([33, 22, 36, 31, 45, 28, 38, 35, 46, 43, 36, 39, 33, 47, 30, 39, 20, 44, 28, 35, 20, 27, 30, 31]);
        P.shape(flash, R.fire, { bevel: 4, base: 13, gain: 4 });
      }
    } else {
      limb(P, 21, 25, 17, 40, 3.6, 3, R.steel, 5, { outline: OL });
      limb(P, 43, 25, 47, 38, 3.6, 3, R.steel, 5, { outline: OL });
      gun(16, 47, 46, 30);
      ball(P, 17, 41, 3, 3, R.stone, 9, { bevel: 2 });
      ball(P, 46, 36, 3, 3, R.stone, 9, { bevel: 2 });
    }
    ball(P, 32 + lean, 14, 7, 8.5, R.stone, 9.5, { bevel: 6, gain: 11, outline: OL });
    ball(P, 32 + lean, 10, 13, 3.6, R.earth, 4, { bevel: 3, outline: OL });
    ball(P, 32 + lean, 7, 7.5, 5.5, R.earth, 5, { bevel: 4, outline: OL });
    P.rect(25 + lean, 9, 15, 1, c(R.stone, 2));
    const eye = pose === 'pain' ? [3, 1] : [4, 3];
    P.rect(27 + lean, 13, eye[0], eye[1], OL);
    P.rect(34 + lean, 13, eye[0], eye[1], OL);
    P.px(28 + lean, 13 + (pose === 'pain' ? 0 : 1), c(R.fire, 13));
    P.px(35 + lean, 13 + (pose === 'pain' ? 0 : 1), c(R.fire, 13));
    P.line(29 + lean, 19, 35 + lean, 19, OL);
    P.outline(OL);
    return P;
  }

  // ------------------------------------------------------------------ Rockjaw: low armoured biter
  function rockjaw(pose, ph) {
    const P = new Paint(64, 64);
    const sw = Math.sin(ph * TAU) * 4;
    const open = pose === 'attack' ? 1 : pose === 'attack2' ? 0.55 : 0;
    const hurt = pose === 'pain';
    limb(P, 14, 44, 11 + sw, 60, 6, 4.6, R.earth, 4, { outline: OL });
    limb(P, 50, 44, 53 - sw, 60, 6, 4.6, R.earth, 4, { outline: OL });
    for (const [fx, d] of [[11 + sw, 1], [53 - sw, -1]]) {
      for (let k = -1; k <= 1; k++) P.line(fx + k * 3, 60, fx + k * 3 + d * 1, 63, c(R.bone, 12), 1);
    }
    ball(P, 32, 41, 25, 17, R.earth, 4.5, { bevel: 12, gain: 11, outline: OL });
    for (const [x, y, r] of [[16, 34, 6], [48, 34, 6], [24, 28, 5], [40, 28, 5], [32, 26, 5], [10, 42, 4.5], [54, 42, 4.5]]) ball(P, x, y, r, r * 0.8, R.stone, 5, { bevel: 3, outline: OL });
    const lift = open * -2;
    ball(P, 32, 33 + lift, 16, 14, R.rust, 6, { bevel: 9, gain: 12, outline: OL });
    ball(P, 32, 43 - lift * 0 + open * 3, 12.5, 6 + open * 2, R.rust, 4, { bevel: 4, outline: OL });
    ball(P, 32, 40 + open * 1.5, 11, 4.4 + open * 3.2, R.blood, 2, { flat: 2, bevel: 0 });
    if (open > 0) ball(P, 32, 44 + open * 3, 5, 2.4 + open * 1.4, R.blood, 6, { bevel: 2 });
    const topY = 36 + open * -1;
    const botY = 41 + open * 5;
    for (let i = 0; i < 7; i++) {
      const tx = 23 + i * 3;
      P.shape(M.poly([tx - 1.5, topY, tx + 1.5, topY, tx, topY + 4 + (i % 2)]), R.bone, { bevel: 1, base: 11, gain: 5 });
      P.shape(M.poly([tx - 1.5, botY, tx + 1.5, botY, tx, botY - 3.5 - (i % 2)]), R.bone, { bevel: 1, base: 10, gain: 5 });
    }
    const ey = 27 + lift;
    if (hurt) {
      P.line(21, ey, 27, ey + 1, OL, 2);
      P.line(37, ey + 1, 43, ey, OL, 2);
    } else {
      P.line(20, ey - 3, 28, ey, c(R.stone, 1), 2);
      P.line(44, ey - 3, 36, ey, c(R.stone, 1), 2);
      P.rect(23, ey, 4, 2, c(R.fire, 6));
      P.rect(37, ey, 4, 2, c(R.fire, 6));
      P.px(24, ey, c(R.fire, 14));
      P.px(38, ey, c(R.fire, 14));
      P.px(25, ey + 1, c(R.fire, 12));
      P.px(39, ey + 1, c(R.fire, 12));
    }
    P.px(29, 33 + lift, OL);
    P.px(35, 33 + lift, OL);
    P.outline(OL);
    return P;
  }

  // ------------------------------------------------------------------ Slagger: lean thrower made of cooled slag
  function slagger(pose, ph) {
    const P = new Paint(64, 64);
    const sw = Math.sin(ph * TAU) * 4.5;
    const hurt = pose === 'pain';
    const lean = hurt ? -3 : 0;
    limb(P, 28, 38, 26 + sw, 56, 4, 3, R.stone, 3.5, { outline: OL });
    limb(P, 36, 38, 38 - sw, 56, 4, 3, R.stone, 3.5, { outline: OL });
    limb(P, 26 + sw, 56, 24 + sw, 61, 2.6, 3, R.stone, 3.5);
    limb(P, 38 - sw, 56, 40 - sw, 61, 2.6, 3, R.stone, 3.5);
    for (const fx of [24 + sw, 40 - sw]) {
      P.line(fx - 2, 62, fx - 3, 63, c(R.fire, 9), 1);
      P.line(fx + 2, 62, fx + 3, 63, c(R.fire, 9), 1);
    }
    limb(P, 32, 40, 32 + lean, 21, 7, 8.6, R.stone, 3.8, { bevel: 6, outline: OL });
    // shoulder spikes
    for (const s of [-1, 1]) P.shape(M.poly([32 + lean + s * 8, 21, 32 + lean + s * 17, 11, 32 + lean + s * 12, 25]), R.stone, { bevel: 2, base: 5, outline: OL });
    // arms
    const throwing = pose === 'throw' || pose === 'throw2';
    limb(P, 24 + lean, 24, 15, 40, 3.4, 2.6, R.stone, 4, { outline: OL });
    if (throwing) {
      const up = pose === 'throw' ? 1 : 0;
      limb(P, 40 + lean, 24, up ? 47 : 42, up ? 8 : 34, 3.4, 2.6, R.stone, 4, { outline: OL });
      if (up) {
        ball(P, 48, 4, 6, 6, R.fire, 12, { bevel: 6, gain: 4 });
        ball(P, 48, 4, 3, 3, R.fire, 15, { flat: 15, bevel: 0 });
      } else {
        ball(P, 40, 36, 8, 8, R.fire, 12, { bevel: 8, gain: 4 });
        ball(P, 40, 36, 4, 4, R.fire, 15, { flat: 15, bevel: 0 });
      }
    } else {
      limb(P, 40 + lean, 24, 49, 40, 3.4, 2.6, R.stone, 4, { outline: OL });
    }
    for (const [hx, hy] of [[15, 41], [49, 41]]) {
      if (throwing && hx === 49) continue;
      for (let k = -1; k <= 1; k++) P.line(hx + k * 2, hy, hx + k * 2.5, hy + 4, c(R.fire, 8), 1);
    }
    // head with a crest of horns
    ball(P, 32 + lean, 13, 7.5, 8, R.stone, 5, { bevel: 6, gain: 11, outline: OL });
    for (const s of [-1, 1]) P.shape(M.poly([32 + lean + s * 5, 8, 32 + lean + s * 13, -1, 32 + lean + s * 9, 11]), R.stone, { bevel: 2, base: 6, outline: OL });
    if (hurt) {
      P.line(27 + lean, 12, 31 + lean, 12, OL, 1);
      P.line(34 + lean, 12, 38 + lean, 12, OL, 1);
    } else {
      P.rect(27 + lean, 11, 4, 3, c(R.fire, 7));
      P.rect(34 + lean, 11, 4, 3, c(R.fire, 7));
      P.rect(28 + lean, 12, 2, 1, c(R.fire, 15));
      P.rect(35 + lean, 12, 2, 1, c(R.fire, 15));
    }
    P.line(28 + lean, 18, 36 + lean, 18, c(R.fire, throwing ? 14 : 9), 1);
    // glowing cracks across the torso
    const cr = (pts) => {
      for (let i = 0; i + 3 < pts.length; i += 2) P.line(pts[i] + lean, pts[i + 1], pts[i + 2] + lean, pts[i + 3], c(R.fire, 10), 1);
    };
    cr([28, 24, 31, 28, 29, 33, 33, 37]);
    cr([37, 26, 35, 31, 38, 35]);
    cr([30, 40, 33, 44, 31, 48]);
    P.outline(OL);
    return P;
  }

  // ------------------------------------------------------------------ Hollowed: stooped miner with a pick
  function hollowed(pose, ph) {
    const P = new Paint(64, 64);
    const sw = Math.sin(ph * TAU) * 4;
    const hurt = pose === 'pain';
    const lean = hurt ? -3 : 0;
    limb(P, 28, 41, 27 + sw, 58, 4.2, 3.4, R.steel, 3);
    limb(P, 36, 41, 37 - sw, 58, 4.2, 3.4, R.steel, 3);
    ball(P, 26 + sw, 60.5, 5.5, 3.2, R.stone, 3, { bevel: 2 });
    ball(P, 38 - sw, 60.5, 5.5, 3.2, R.stone, 3, { bevel: 2 });
    // pick (behind the body in the walking poses)
    const pick = (x0, y0, x1, y1) => {
      limb(P, x0, y0, x1, y1, 1.8, 1.8, R.earth, 6, { outline: OL });
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      P.shape(M.poly([x1 + nx * 9, y1 + ny * 9 - dx * 0.05, x1 + dx / len * 3, y1 + dy / len * 3 - 2, x1 - nx * 9, y1 - ny * 9, x1 - nx * 9 + dx / len * 1, y1 - ny * 9 + dy / len * 1 + 1, x1 + dx / len * 2, y1 + dy / len * 2 + 2, x1 + nx * 9 + dx / len * 1, y1 + ny * 9 + dy / len * 1 + 1]), R.steel, { bevel: 1.6, base: 7, gain: 9, outline: OL });
    };
    if (pose === 'attack') pick(47, 34, 45, 4);
    // torso: orange vest over a pale hunched chest
    ball(P, 32 + lean, 33, 14, 14, R.steel, 6, { bevel: 9, gain: 11, outline: OL });
    P.shape(M.poly([22 + lean, 24, 42 + lean, 24, 44, 47, 40, 45, 36, 48, 32, 45, 27, 48, 20, 46]), R.rust, { bevel: 6, base: 8, gain: 10, outline: OL });
    P.rect(22 + lean, 31, 22, 2, c(R.bone, 13));
    P.rect(21 + lean, 39, 24, 2, c(R.bone, 12));
    P.line(32 + lean, 25, 32, 45, c(R.rust, 3), 1);
    // arms hang low; the right one holds the pick
    limb(P, 21 + lean, 25, 16, 45, 3.6, 3, R.steel, 6, { outline: OL });
    ball(P, 16, 46, 3.2, 3.2, R.steel, 8, { bevel: 2 });
    if (pose === 'attack') {
      limb(P, 43 + lean, 25, 47, 34, 3.6, 3, R.steel, 6, { outline: OL });
      ball(P, 47, 35, 3.2, 3.2, R.steel, 8, { bevel: 2 });
    } else if (pose === 'attack2') {
      limb(P, 43 + lean, 25, 38, 40, 4.4, 4, R.steel, 6, { outline: OL });
      pick(36, 41, 28, 58);
      ball(P, 36, 41, 3.6, 3.6, R.steel, 8, { bevel: 2 });
    } else {
      limb(P, 43 + lean, 25, 49, 44, 3.6, 3, R.steel, 6, { outline: OL });
      ball(P, 49, 46, 3.2, 3.2, R.steel, 8, { bevel: 2 });
      pick(49, 46, 55, 58);
    }
    // head, hard hat, dead lamp
    ball(P, 32 + lean, 17, 7, 7.6, R.steel, 8.5, { bevel: 6, gain: 10, outline: OL });
    ball(P, 32 + lean, 11, 9.4, 5, R.gold, 7, { bevel: 4, outline: OL });
    P.rect(22 + lean, 12, 21, 2, c(R.gold, 5));
    P.rect(35 + lean, 8, 4, 3, c(R.stone, 2));
    P.rect(36 + lean, 9, 2, 1, c(R.ice, hurt ? 12 : 7));
    P.rect(27 + lean, 16, 4, 3, OL);
    P.rect(34 + lean, 16, 4, 3, OL);
    if (!hurt) {
      P.px(28 + lean, 17, c(R.fire, 13));
      P.px(36 + lean, 17, c(R.fire, 13));
    }
    P.line(28 + lean, 22, 37 + lean, 22, OL, 1);
    for (let i = 0; i < 4; i++) P.px(29 + i * 2 + lean, 21 + (i & 1), c(R.bone, 11));
    P.outline(OL);
    return P;
  }

  // ------------------------------------------------------------------ Gloamer: floating lantern jelly
  function gloamer(pose, ph) {
    const P = new Paint(64, 64);
    const hurt = pose === 'pain';
    const hot = pose === 'attack' ? 1 : 0;
    const bob = Math.sin(ph * TAU) * 1.2;
    for (let i = 0; i < 6; i++) {
      const x0 = 15 + i * 6.8;
      const sway = Math.sin(ph * TAU + i * 1.2) * 3.2;
      limb(P, x0, 36, x0 + sway, 50, 2.6, 1.8, R.violet, 5 + (i % 2), { outline: OL });
      limb(P, x0 + sway, 50, x0 + sway * 1.6 + (i % 2 ? 2 : -2), 61, 1.8, 0.9, R.violet, 5);
      P.px(x0 + sway * 1.6 + (i % 2 ? 2 : -2), 61, c(R.ice, 12));
    }
    ball(P, 32, 24 + bob, 22, 17, R.violet, 7.5, { bevel: 15, gain: 12, outline: OL });
    ball(P, 32, 30 + bob, 20, 9, R.violet, 5, { bevel: 6, gain: 8 });
    for (const a of [-1, 0, 1]) P.shape(M.poly([32 + a * 13, 8 + bob + Math.abs(a) * 4, 32 + a * 15, 2 + bob + Math.abs(a) * 4, 32 + a * 10, 9 + bob + Math.abs(a) * 4]), R.violet, { bevel: 1.5, base: 8, outline: OL });
    const cr = hurt ? 6 : 7 + hot * 2.5;
    ball(P, 32, 26 + bob, cr + 3, cr + 2.4, R.violet, 4, { flat: 3, bevel: 0 });
    ball(P, 32, 26 + bob, cr, cr - 0.6, R.ice, 12, { bevel: cr, gain: 5, lift: hot * 1.5 });
    ball(P, 32, 26 + bob, Math.max(2, cr - 4), Math.max(2, cr - 4.6), R.white, 15, { flat: 15, bevel: 0 });
    if (!hurt) for (const x of [18, 26, 38, 46]) P.rect(x - 1, 36 + bob + (Math.abs(x - 32) > 10 ? -2 : 0), 3, 1, c(R.ice, 11));
    P.outline(OL);
    return P;
  }

  // ------------------------------------------------------------------ Mother Lode: the seam itself, a heap of ore with a furnace for a heart
  // Drawn on a 128 x 128 canvas (the other monsters use 64 x 64) because it stands 2.2 cells tall.
  function motherlode(pose, ph) {
    const P = new Paint(128, 128);
    const step = Math.sin(ph * TAU);
    const hurt = pose === 'pain';
    const wind = pose === 'wind';
    const rel = pose === 'release';
    const open = wind ? 0.5 : rel ? 1 : 0;
    const glow = hurt ? 0.5 : wind || rel ? 1.1 : 0.75 + 0.2 * Math.sin(ph * TAU * 2);
    const ore = (x, y, rx, ry, base, o) => ball(P, x, y, rx, ry, R.stone, base, Object.assign({ bevel: Math.min(rx, ry) * 0.85, gain: 11, outline: OL }, o));

    // legs: two stumps of ore that take turns lifting
    for (const [side, lift] of [[-1, Math.max(0, step)], [1, Math.max(0, -step)]]) {
      const lx = 64 + side * 22;
      const ly = 121 - lift * 5;
      limb(P, lx, 90, lx + side * 2, ly - 5, 14, 12, R.stone, 4.5, { bevel: 9, gain: 11, outline: OL });
      ore(lx + side * 2, ly - 4, 16, 7, 3.5);
    }
    // torso: a heap of lumps round a dark core
    ore(64, 70, 41, 34, 4.5, { bevel: 24 });
    for (let i = 0; i < 18; i++) {
      const a = hash(i, 1, 310) * TAU;
      const rr = 12 + hash(i, 2, 310) * 28;
      const r = 4 + hash(i, 3, 310) * 6;
      ore(64 + Math.cos(a) * rr * 1.05, 70 + Math.sin(a) * rr * 0.8, r, r * 0.85, 3 + hash(i, 4, 310) * 4);
    }
    // glowing seams of amber ore running through it
    for (let k = 0; k < 9; k++) {
      let x = 40 + hash(k, 1, 311) * 48;
      let y = 44 + hash(k, 2, 311) * 8;
      for (let s = 0; s < 6; s++) {
        const nx = x + (hash(k, s + 3, 311) - 0.5) * 12;
        const ny = y + 5 + hash(k, s + 9, 311) * 5;
        if (Math.hypot(nx - 64, ny - 72) < 40) P.line(x, y, nx, ny, c(R.fire, Math.round(7 + glow * 3 + (s % 2) * 2)), 1);
        x = nx;
        y = ny;
      }
    }
    // the furnace in its chest
    ball(P, 64, 74, 16, 13, R.stone, 1, { flat: 1, bevel: 0, outline: OL });
    ball(P, 64, 75, 13, 10, R.fire, 4 + glow * 5, { bevel: 9, gain: 5 });
    ball(P, 64, 76, 7, 5.5, R.white, 11 + glow * 3, { flat: Math.min(15, Math.round(11 + glow * 3)), bevel: 0 });
    for (const bx of [58, 64, 70]) P.line(bx, 63, bx, 87, OL, 1);
    // arms
    for (const side of [-1, 1]) {
      const sx = 64 + side * 38;
      let hx;
      let hy;
      if (wind) {
        hx = 64 + side * 24;
        hy = 22;
      } else if (rel) {
        hx = 64 + side * 30;
        hy = 88;
      } else {
        hx = 64 + side * 49 + side * step * 2;
        hy = 88 - side * step * 3;
      }
      limb(P, sx, 56, hx - side * 3, hy - 6, 12, 10, R.stone, 4, { bevel: 9, outline: OL });
      ore(hx, hy, 13, 12, 4.5, { bevel: 9, gain: 12 });
      for (const a of [-0.8, 0, 0.8]) {
        const bx = hx + Math.sin(a) * 9;
        const by = hy + 9 + Math.cos(a) * 3;
        P.shape(M.poly([bx - 2.4, by - 3, bx + 2.4, by - 3, bx + Math.sin(a) * 2, by + 6]), R.steel, { bevel: 1.5, base: 8, gain: 10, outline: OL });
      }
    }
    // a boulder held overhead while it winds up
    if (wind) {
      ball(P, 64, 14, 17, 14, R.rust, 6, { bevel: 12, gain: 12, outline: OL });
      for (let k = 0; k < 4; k++) P.line(52 + k * 6, 8 + (k % 2) * 4, 56 + k * 6, 20, c(R.fire, 12), 1);
    }
    // head with the hard hat and lamp fused into the rock
    const hy = wind ? 34 : 33;
    ore(64, hy, 17, 14, 5, { bevel: 11, gain: 12 });
    ball(P, 64, hy - 9, 15, 6.5, R.gold, 7.5, { bevel: 5, gain: 11, outline: OL });
    P.rect(46, hy - 5, 36, 3, c(R.gold, 6));
    P.rect(46, hy - 5, 36, 1, c(R.gold, 12));
    ball(P, 64, hy - 11, 5.5, 3.4, R.ice, 13, { flat: 13, bevel: 0 });
    ball(P, 64, hy - 11, 2.6, 1.7, R.white, 15, { flat: 15, bevel: 0 });
    const ey = hy + 1;
    if (hurt) {
      P.line(54, ey, 61, ey + 1, OL, 2);
      P.line(67, ey + 1, 74, ey, OL, 2);
    } else {
      P.line(53, ey - 3, 61, ey, OL, 2);
      P.line(75, ey - 3, 67, ey, OL, 2);
      P.rect(55, ey, 6, 3, c(R.fire, 7));
      P.rect(67, ey, 6, 3, c(R.fire, 7));
      P.px(56, ey, c(R.fire, 14));
      P.px(68, ey, c(R.fire, 14));
      P.rect(55, ey + 1, 6, 1, c(R.fire, 12));
      P.rect(67, ey + 1, 6, 1, c(R.fire, 12));
    }
    ball(P, 64, hy + 8 + open * 2, 11, 3 + open * 4.5, R.blood, 2, { flat: 2, bevel: 0 });
    for (let i = 0; i < 7; i++) {
      const tx = 55 + i * 3;
      P.shape(M.poly([tx - 1.5, hy + 5, tx + 1.5, hy + 5, tx, hy + 9 + (i % 2)]), R.bone, { bevel: 1, base: 11, gain: 5 });
      P.shape(M.poly([tx - 1.5, hy + 12 + open * 8, tx + 1.5, hy + 12 + open * 8, tx, hy + 8 + open * 7 - (i % 2)]), R.bone, { bevel: 1, base: 10, gain: 5 });
    }
    P.outline(OL);
    return P;
  }
  /** The boss collapses in a heap: it sinks into itself, the furnace flares and goes out in the rubble. */
  function motherlodeDeath(stand) {
    return [[1.02, 0.95], [1.08, 0.8], [1.18, 0.56], [1.32, 0.34]].map(([sx, sy], i) => {
      const Q = new Paint(128, 128);
      Q.shape(M.ell(64, 121, 26 + i * 13, 3 + i * 2.5), R.stone, { bevel: 3, base: 3.5, gain: 8 });
      Q.blit(stand.transformed(0, 64, 122, sx, sy), 0, 0);
      for (let k = 0; k < 14 + i * 10; k++) {
        const a = hash(k, i, 320) * TAU;
        const rr = (6 + hash(k, i + 4, 320) * 30) * (0.6 + i * 0.3);
        const x = 64 + Math.cos(a) * rr;
        const y = 120 - Math.abs(Math.sin(a)) * rr * (0.18 + 0.1 * (3 - i));
        const s = 1.5 + hash(k, i + 8, 320) * 3.5;
        if (k % 3 === 0) Q.px(x, y - 1, c(R.fire, 9 + ((k + i) % 5)));
        else ball(Q, x, y, s, s * 0.7, R.stone, 3 + hash(k, i + 12, 320) * 4, { bevel: 1.5 });
      }
      Q.outline(OL);
      return Q;
    });
  }
  function bossMonster() {
    const walk = [0, 0.25, 0.5, 0.75].map((ph) => motherlode('walk', ph));
    const stand = motherlode('walk', 0);
    const out = {
      walk: walk.map((p) => sprite(p)),
      attack: [sprite(motherlode('wind', 0)), sprite(motherlode('release', 0))],
      pain: [sprite(motherlode('pain', 0))],
      death: motherlodeDeath(stand).map((p) => sprite(p)),
      xdeath: motherlodeDeath(stand).slice(0, 3).map((p) => sprite(p)),
    };
    out.stand = out.walk[0];
    return out;
  }

  // ------------------------------------------------------------------ builders per monster
  function walkFrames(fn) {
    return [0, 0.25, 0.5, 0.75].map((ph) => fn('walk', ph));
  }
  function monster(name, spec) {
    const walk = walkFrames(spec.walk);
    const base = spec.rest ? spec.rest() : walk[0];
    const out = {
      walk: walk.map((p) => sprite(p)),
      attack: spec.attack.map((p) => sprite(p)),
      pain: [sprite(spec.pain)],
      death: deathFrames(base, spec.death).map((p) => sprite(p)),
      xdeath: goreFrames(spec.gore || R.blood).map((p) => sprite(p)),
    };
    out.stand = out.walk[0];
    return out;
  }

  /** Everything: returns { monsters, items, decor, fx }. */
  let cache = null;
  function build() {
    if (cache) return cache;
    const monsters = {
      foreman: monster('foreman', { walk: (p, ph) => foreman(p === 'walk' ? 'walk' : p, ph), attack: [foreman('aim', 0), foreman('fire', 0)], pain: foreman('pain', 0.1) }),
      rockjaw: monster('rockjaw', { walk: (p, ph) => rockjaw('walk', ph), attack: [rockjaw('attack', 0), rockjaw('attack2', 0)], pain: rockjaw('pain', 0), death: { squash: true } }),
      slagger: monster('slagger', { walk: (p, ph) => slagger('walk', ph), attack: [slagger('throw', 0), slagger('throw2', 0)], pain: slagger('pain', 0.1), gore: R.stone }),
      hollowed: monster('hollowed', { walk: (p, ph) => hollowed('walk', ph), attack: [hollowed('attack', 0), hollowed('attack2', 0)], pain: hollowed('pain', 0.1) }),
      gloamer: monster('gloamer', { walk: (p, ph) => gloamer('walk', ph), attack: [gloamer('attack', 0), gloamer('attack', 0.5)], pain: gloamer('pain', 0), death: { squash: true, pool: R.violet }, gore: R.violet }),
      motherlode: bossMonster(),
    };
    cache = { monsters };
    BS.sprites2 && Object.assign(cache, BS.sprites2(BS.art));
    BS.sprites3 && Object.assign(cache, BS.sprites3(BS.art));
    return cache;
  }

  BS.sprites = { build, Paint, limb, ball, sprite, deathFrames, goreFrames, OL };
})(window.WorkGames);
