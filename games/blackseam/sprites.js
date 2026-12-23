// Blackseam art, part 2: the flat pictures. Pickups, the face in the corner of the screen and the key icons, each painted
// from shaded shapes into palette indices (0 = see-through). Nothing is loaded from a file. Everything else in the mine is
// a 3D model (models.js).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const { R, c, Paint, M, BAYER } = BS.art;
  const OL = c(R.stone, 1); // outline colour

  const limb = (P, x0, y0, x1, y1, r0, r1, ramp, base, o) => P.shape(M.cap(x0, y0, x1, y1, r0, r1), ramp, Object.assign({ bevel: Math.min(r0, r1) + 0.6, base, gain: 12 }, o));
  const ball = (P, x, y, rx, ry, ramp, base, o) => P.shape(M.ell(x, y, rx, ry), ramp, Object.assign({ bevel: Math.min(rx, ry), base, gain: 13 }, o));
  const sprite = (P) => ({ w: P.w, h: P.h, d: P.d });

  /** A cylinder lit from the left: shaded columns with ordered dithering. */
  function cyl(P, x, y, w, h, ramp, base, gain = 10) {
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      const lit = 1 - Math.abs(u - 0.32) * 1.7;
      for (let j = 0; j < h; j++) {
        const dith = (BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] + 0.5) / 16;
        P.px(x + i, y + j, ramp * 16 + Math.max(0, Math.min(15, Math.floor(base + (lit - 0.5) * gain + dith))));
      }
    }
  }
  const box = (P, x, y, w, h, ramp, base, o) => P.shape(M.rect(x, y, w, h), ramp, Object.assign({ bevel: 2.5, base, gain: 10, outline: OL }, o));

  let cache = null;
  /** Every picture, painted once: { items, faces, keyIcons }. */
  function build() {
    if (cache) return cache;
    // ---------------------------------------------------------------- pickups (32 x 32)
    const items = {};
    {
      let P = new Paint(32, 32);
      box(P, 13, 6, 6, 6, R.stone, 8, { bevel: 1.5 });
      P.rect(14, 4, 4, 3, c(R.earth, 8));
      ball(P, 16, 21, 8.5, 9, R.acid, 8, { bevel: 7, gain: 7, outline: OL });
      P.rect(11, 16, 1, 5, c(R.white, 14));
      P.px(12, 15, c(R.white, 15));
      P.outline(OL);
      items.tonic = sprite(P);

      P = new Paint(32, 32);
      box(P, 4, 11, 24, 17, R.bone, 9, { bevel: 3 });
      P.rect(5, 17, 22, 1, c(R.stone, 4));
      box(P, 11, 7, 10, 4, R.stone, 5, { bevel: 1 });
      P.rect(13, 15, 6, 11, c(R.moss, 7));
      P.rect(9, 18, 14, 5, c(R.moss, 7));
      P.rect(14, 16, 4, 9, c(R.moss, 11));
      P.rect(10, 19, 12, 3, c(R.moss, 11));
      P.outline(OL);
      items.medkit = sprite(P);

      P = new Paint(32, 32);
      P.shape(M.poly([7, 6, 12, 6, 16, 11, 20, 6, 25, 6, 27, 28, 5, 28]), R.rust, { bevel: 6, base: 8.5, gain: 11, outline: OL });
      P.rect(6, 15, 20, 2, c(R.bone, 13));
      P.rect(6, 21, 20, 2, c(R.bone, 12));
      P.line(16, 12, 16, 27, c(R.rust, 3), 1);
      P.outline(OL);
      items.vest = sprite(P);

      P = new Paint(32, 32);
      P.shape(M.poly([7, 5, 25, 5, 28, 14, 25, 28, 7, 28, 4, 14]), R.steel, { bevel: 6, base: 7.5, gain: 11, outline: OL });
      P.line(8, 14, 24, 14, c(R.stone, 2), 1);
      P.line(16, 6, 16, 27, c(R.stone, 2), 1);
      for (const [x, y] of [[9, 8], [21, 8], [9, 23], [21, 23]]) {
        P.px(x, y, c(R.steel, 13));
        P.px(x + 1, y + 1, c(R.steel, 3));
      }
      P.outline(OL);
      items.plate = sprite(P);

      P = new Paint(32, 32);
      for (let i = 0; i < 6; i++) {
        const x = 7 + i * 3.4;
        P.shape(M.rect(x, 7, 2.6, 8), R.gold, { bevel: 1.2, base: 9, gain: 8 });
        P.rect(x, 7, 3, 1, c(R.earth, 9));
      }
      box(P, 4, 14, 24, 14, R.earth, 6.5, { bevel: 3 });
      P.rect(6, 17, 20, 7, c(R.gold, 8));
      P.rect(6, 17, 20, 1, c(R.gold, 12));
      P.rect(8, 19, 3, 3, c(R.stone, 2));
      P.rect(13, 19, 11, 1, c(R.stone, 2));
      P.rect(13, 21, 8, 1, c(R.stone, 2));
      P.outline(OL);
      items.bullets = sprite(P);

      P = new Paint(32, 32);
      for (let i = 0; i < 4; i++) {
        const x = 3 + i * 7;
        const y = 9 + (i % 2);
        cyl(P, x, y, 6, 14, R.blood, 7, 9);
        P.rect(x, y + 12, 6, 6, c(R.gold, 9));
        P.rect(x, y + 12, 6, 1, c(R.gold, 13));
        P.rect(x, y, 6, 2, c(R.blood, 4));
        P.px(x + 2, y, c(R.stone, 3));
      }
      P.outline(OL);
      items.shells = sprite(P);

      P = new Paint(32, 32);
      for (let i = 0; i < 3; i++) {
        cyl(P, 5 + i * 7, 9, 7, 19, R.blood, 6, 11);
        P.rect(5 + i * 7, 9, 7, 2, c(R.blood, 3));
      }
      P.rect(4, 17, 24, 3, c(R.bone, 9));
      P.rect(4, 17, 24, 1, c(R.bone, 13));
      P.line(19, 9, 22, 4, c(R.earth, 8), 1);
      P.line(22, 4, 25, 3, c(R.earth, 8), 1);
      P.px(26, 2, c(R.fire, 15));
      P.px(25, 3, c(R.fire, 12));
      P.px(27, 3, c(R.fire, 11));
      P.px(26, 4, c(R.fire, 11));
      P.outline(OL);
      items.charges = sprite(P);

      P = new Paint(32, 32);
      box(P, 5, 8, 22, 21, R.steel, 6.5, { bevel: 4 });
      box(P, 10, 12, 12, 12, R.stone, 2, { bevel: 1, outline: undefined, flat: 2 });
      P.rect(11, 13, 10, 10, c(R.ice, 8));
      P.rect(12, 14, 8, 3, c(R.ice, 13));
      P.rect(12, 19, 8, 2, c(R.ice, 10));
      P.rect(10, 4, 4, 5, c(R.gold, 10));
      P.rect(18, 4, 4, 5, c(R.gold, 8));
      P.outline(OL);
      items.cells = sprite(P);

      P = new Paint(32, 32);
      ball(P, 16, 19, 11, 11, R.earth, 6, { bevel: 9, outline: OL });
      P.shape(M.poly([8, 12, 24, 12, 22, 17, 10, 17]), R.earth, { bevel: 2, base: 8, outline: OL });
      box(P, 13, 15, 6, 5, R.gold, 10, { bevel: 1 });
      P.line(6, 14, 4, 6, c(R.earth, 3), 2);
      P.line(26, 14, 28, 6, c(R.earth, 3), 2);
      P.outline(OL);
      items.satchel = sprite(P);
    }

    // keys (24 x 28): iron bow, shaft and two teeth, in the colour of the door they open
    const KEYC = { crimson: R.blood, cobalt: R.ice, brass: R.gold };
    for (const [name, ramp] of Object.entries(KEYC)) {
      const P = new Paint(24, 28);
      P.shape(M.not(M.ell(12, 7, 7, 7), M.ell(12, 7, 3, 3)), ramp, { bevel: 3, base: 10, gain: 10, outline: OL });
      limb(P, 12, 13, 12, 26, 2, 2, ramp, 9, { outline: OL });
      box(P, 12, 20, 6, 3, ramp, 9, { bevel: 1 });
      box(P, 12, 24, 5, 3, ramp, 8, { bevel: 1 });
      P.px(8, 4, c(R.white, 15));
      P.px(9, 3, c(R.white, 14));
      P.outline(OL);
      items['key' + name[0].toUpperCase() + name.slice(1)] = sprite(P);
    }

    // ---------------------------------------------------------------- the face in the corner (24 x 28)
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

    // small key icons for the HUD (8 x 10)
    const keyIcons = {};
    for (const [name, ramp] of [['crimson', R.blood], ['cobalt', R.ice], ['brass', R.gold]]) {
      const P = new Paint(8, 10);
      P.shape(M.not(M.ell(4, 2.6, 3.4, 2.6), M.ell(4, 2.6, 1.2, 1)), ramp, { bevel: 1.5, base: 10, gain: 6 });
      P.rect(3, 5, 2, 5, c(ramp, 9));
      P.rect(5, 7, 2, 1, c(ramp, 8));
      P.rect(5, 9, 2, 1, c(ramp, 8));
      keyIcons[name] = sprite(P);
    }

    cache = { items, faces, keyIcons };
    return cache;
  }

  BS.sprites = { build };
})(window.WorkGames);
