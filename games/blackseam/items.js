// Blackseam art, part 3: pickups, decorations and effects. Drawn in code like everything else.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.sprites2 = function sprites2(art) {
    const { R, c, Paint, M, hash, BAYER } = art;
    const { limb, ball, sprite, OL } = BS.sprites;
    const monsters = BS.sprites.build().monsters;
    const TAU = Math.PI * 2;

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

    // weapon pickups (48 x 24), lying on their side
    {
      let P = new Paint(48, 24);
      limb(P, 2, 11, 36, 11, 2.4, 2.4, R.stone, 6, { outline: OL });
      P.shape(M.poly([0, 7, 6, 9, 6, 13, 0, 15]), R.stone, { bevel: 1.5, base: 7, outline: OL });
      P.shape(M.poly([30, 8, 40, 8, 47, 18, 44, 21, 32, 14]), R.earth, { bevel: 3, base: 7, outline: OL });
      box(P, 14, 13, 12, 5, R.earth, 7, { bevel: 1.5 });
      P.rect(26, 10, 5, 4, c(R.stone, 3));
      P.outline(OL);
      items.scattergun = sprite(P);

      P = new Paint(48, 24);
      for (let k = 0; k < 4; k++) limb(P, 3, 6 + k * 3.2, 33, 6 + k * 3.2, 1.6, 1.6, R.stone, 5 + (k % 2) * 2, { bevel: 1.4 });
      ball(P, 34, 11, 4.5, 8, R.steel, 6, { bevel: 4, outline: OL });
      box(P, 36, 4, 9, 14, R.stone, 5, { bevel: 2 });
      P.shape(M.poly([38, 18, 44, 18, 44, 23, 38, 23]), R.earth, { bevel: 1.5, base: 6, outline: OL });
      P.line(36, 6, 30, 1, c(R.gold, 8), 1);
      P.line(30, 1, 22, 1, c(R.gold, 8), 1);
      P.outline(OL);
      items.spinner = sprite(P);

      P = new Paint(48, 24);
      P.shape(M.poly([0, 4, 8, 8, 8, 16, 0, 20]), R.stone, { bevel: 2, base: 6, outline: OL });
      box(P, 7, 7, 30, 10, R.rust, 7, { bevel: 4 });
      P.rect(12, 9, 2, 6, c(R.stone, 2));
      P.rect(22, 9, 2, 6, c(R.stone, 2));
      box(P, 30, 15, 6, 7, R.earth, 6, { bevel: 2 });
      box(P, 37, 9, 10, 8, R.steel, 5, { bevel: 2 });
      P.outline(OL);
      items.thumper = sprite(P);

      P = new Paint(48, 24);
      ball(P, 10, 12, 9, 10, R.steel, 6, { bevel: 7, outline: OL });
      ball(P, 10, 12, 6, 7, R.gold, 12, { bevel: 6, gain: 4 });
      ball(P, 10, 12, 3, 3.5, R.white, 15, { flat: 15, bevel: 0 });
      box(P, 18, 9, 18, 6, R.stone, 6, { bevel: 2 });
      P.shape(M.poly([34, 6, 44, 8, 47, 20, 40, 20, 34, 15]), R.earth, { bevel: 3, base: 7, outline: OL });
      P.outline(OL);
      items.sunlamp = sprite(P);
    }

    // ---------------------------------------------------------------- decorations
    const decor = {};
    {
      let P = new Paint(32, 48);
      cyl(P, 5, 9, 22, 36, R.rust, 6.5, 12);
      for (const y of [17, 34]) {
        P.rect(5, y, 22, 2, c(R.rust, 2));
        P.rect(5, y + 2, 22, 1, c(R.rust, 11));
      }
      ball(P, 16, 9, 11, 3.6, R.steel, 6, { bevel: 3, outline: OL });
      ball(P, 16, 44, 11, 3, R.rust, 3, { bevel: 2 });
      P.shape(M.poly([16, 21, 22, 31, 10, 31]), R.gold, { bevel: 2, base: 10, outline: OL });
      P.rect(15, 24, 2, 4, OL);
      P.px(16, 29, OL);
      P.outline(OL);
      decor.barrel = sprite(P);

      // a burning barrel: the same drum with two flame frames
      const flame = (k) => {
        const Q = new Paint(32, 64);
        Q.blit(P, 0, 16);
        const lick = (x, h, ph, ramp, base) => Q.shape(M.poly([x - 4, 24, x - 2 + Math.sin(ph) * 2, 24 - h * 0.6, x + Math.sin(ph + 1) * 3, 24 - h, x + 2 + Math.sin(ph) * 2, 24 - h * 0.55, x + 4, 24]), ramp, { bevel: 3, base, gain: 4 });
        lick(16, 20 + k * 3, k * 2, R.fire, 9);
        lick(11, 12 - k * 2, k * 2 + 2, R.fire, 11);
        lick(21, 13 + k * 3, k * 2 + 4, R.fire, 10);
        lick(16, 11 + k * 2, k * 2 + 1, R.fire, 14);
        Q.outline(OL);
        return sprite(Q);
      };
      decor.fireBarrel = [flame(0), flame(1)];

      P = new Paint(24, 64);
      const glowRing = (cx, cy, rad) => {
        for (let y = -rad; y <= rad; y++) {
          for (let x = -rad; x <= rad; x++) {
            const d = Math.hypot(x, y);
            if (d > rad || P.get(cx + x, cy + y)) continue;
            const t = 1 - d / rad;
            if (BAYER[((cy + y) & 3) * 4 + ((cx + x) & 3)] / 16 < t * 0.85) P.px(cx + x, cy + y, c(R.gold, 6 + Math.round(t * 5)));
          }
        }
      };
      cyl(P, 10, 16, 4, 44, R.steel, 6, 10);
      ball(P, 12, 60, 8, 3, R.steel, 5, { bevel: 2.5, outline: OL });
      P.rect(7, 14, 10, 3, c(R.stone, 4));
      ball(P, 12, 9, 6, 7, R.white, 14, { bevel: 6, gain: 3, outline: OL });
      P.rect(6, 5, 12, 1, c(R.stone, 3));
      P.rect(6, 13, 12, 1, c(R.stone, 3));
      glowRing(12, 9, 11);
      decor.lamp = sprite(P);

      P = new Paint(24, 64);
      cyl(P, 5, 4, 14, 58, R.earth, 6, 11);
      for (let k = 0; k < 40; k++) P.px(6 + hash(k, 1, 7) * 12, 5 + hash(k, 2, 7) * 54, c(R.earth, 2 + (k % 3)));
      for (const y of [18, 44]) {
        P.rect(4, y, 16, 4, c(R.steel, 5));
        P.rect(4, y, 16, 1, c(R.steel, 10));
        P.px(6, y + 2, c(R.stone, 11));
        P.px(17, y + 2, c(R.stone, 11));
      }
      box(P, 2, 1, 20, 4, R.earth, 5, { bevel: 1.5 });
      box(P, 2, 59, 20, 4, R.earth, 4, { bevel: 1.5 });
      P.outline(OL);
      decor.post = sprite(P);

      P = new Paint(48, 44);
      box(P, 2, 4, 44, 38, R.earth, 6.5, { bevel: 3 });
      for (const y of [13, 22, 31]) P.rect(3, y, 42, 1, c(R.earth, 2));
      P.line(3, 5, 45, 41, c(R.steel, 6), 2);
      P.line(45, 5, 3, 41, c(R.steel, 6), 2);
      art.drawText(P, 'NO.7', 12, 17, c(R.stone, 3), 1);
      for (const [x, y] of [[5, 7], [42, 7], [5, 38], [42, 38]]) {
        P.px(x, y, c(R.stone, 13));
        P.px(x + 1, y + 1, c(R.stone, 2));
      }
      P.outline(OL);
      decor.crate = sprite(P);
    }
    decor.corpse = monsters.hollowed.death[3];
    decor.gibs = monsters.foreman.xdeath[2];

    // ---------------------------------------------------------------- effects
    const fx = {};
    {
      const orb = (ramp, rim, a) => {
        const P = new Paint(16, 16);
        ball(P, 8, 8, 7, 7, ramp, 10, { bevel: 7, gain: 3 });
        ball(P, 8, 8, 3.2 + a, 3.2 + a, R.white, 15, { flat: 14 + a, bevel: 0 });
        for (let i = 0; i < 5; i++) {
          const ang = hash(i, a, 9) * TAU;
          P.px(8 + Math.cos(ang) * 7, 8 + Math.sin(ang) * 7, c(rim, 13));
        }
        return sprite(P);
      };
      fx.slag = [orb(R.fire, R.fire, 0), orb(R.fire, R.fire, 1)];
      fx.gloam = [orb(R.ice, R.violet, 0), orb(R.ice, R.violet, 1)];
      fx.sun = [orb(R.white, R.ice, 0), orb(R.white, R.gold, 1)];
      fx.charge = [0, 1].map((k) => {
        const P = new Paint(16, 16);
        const ang = k ? 0.9 : -0.7;
        limb(P, 8 - Math.cos(ang) * 5, 8 - Math.sin(ang) * 5, 8 + Math.cos(ang) * 5, 8 + Math.sin(ang) * 5, 2.4, 2.4, R.blood, 7, { bevel: 2 });
        P.px(8 - Math.cos(ang) * 6, 8 - Math.sin(ang) * 6, c(R.fire, 15));
        P.px(8 - Math.cos(ang) * 7, 8 - Math.sin(ang) * 7, c(R.fire, 12));
        P.outline(OL);
        return sprite(P);
      });
      fx.boom = [9, 17, 24, 27, 25].map((r, i) => {
        const P = new Paint(64, 64);
        const cy = 36;
        if (i >= 3) ball(P, 32, cy - 2, r + 3, r * 0.85 + 3, R.stone, 5 - (i - 3) * 2, { bevel: r, gain: 6 });
        ball(P, 32, cy, r, r * 0.9, R.fire, 8 - i * 0.6, { bevel: r * 0.9, gain: 8 });
        ball(P, 32, cy, r * 0.55, r * 0.5, R.fire, 13 - i * 1.4, { bevel: r * 0.5, gain: 4 });
        if (i < 3) ball(P, 32, cy, r * 0.3, r * 0.28, R.white, 15, { flat: 15, bevel: 0 });
        for (let k = 0; k < 8; k++) {
          const a = hash(k, i, 33) * TAU;
          const rr = r * (0.9 + hash(k, 2, 33) * 0.5);
          P.px(32 + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9, c(R.fire, 11 - i));
        }
        return sprite(P);
      });
      fx.puff = [3, 5, 6].map((r, i) => {
        const P = new Paint(16, 16);
        ball(P, 8, 9, r, r * 0.9, R.stone, 9 - i * 2, { bevel: r, gain: 6 });
        for (let k = 0; k < 5; k++) {
          const a = hash(k, i, 41) * TAU;
          P.px(8 + Math.cos(a) * (r + 1.5), 9 + Math.sin(a) * (r + 1.5), c(R.bone, 10 - i * 2));
        }
        return sprite(P);
      });
      fx.splat = [3, 5, 6].map((r, i) => {
        const P = new Paint(16, 16);
        ball(P, 8, 8, r * 0.8, r * 0.7, R.blood, 8 - i * 1.5, { bevel: r * 0.7, gain: 6 });
        for (let k = 0; k < 6; k++) {
          const a = hash(k, i, 51) * TAU;
          const rr = r + 1 + hash(k, 3, 51) * 2.5;
          P.px(8 + Math.cos(a) * rr, 8 + Math.sin(a) * rr + i, c(R.blood, 9 - i * 2));
        }
        return sprite(P);
      });
    }
    return { items, decor, fx };
  };
})(window.WorkGames);
