// Boomtown itself: the buildings, the neighbours, and everything a rocket passes on the way up.
// Positions are in the scene's own units (see world.js): the launch pad is at x = 640 and the ground at y = 640.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});
  const { P, seeded, clamp, newCanvas, ellipse, roundRect, path, paint, stroke, disc, face, displayFont } = B.art;

  const PAD_X = 640;
  const GROUND = 640;
  const BRIGHT = [P.mustard, P.mint, P.pink, P.orange, P.cream, P.sky, P.red, P.teal];
  const DARK = [P.pine, P.maroon, P.navy, P.green, '#2f4a86', '#8c3a26'];
  const any = (R, list) => list[(R() * list.length) | 0];

  // ------------------------------------------------------------------ the neighbours
  const MOODS = {
    calm: { eye: 'pie', mouth: 'smile', look: [0, -0.4] },
    look: { eye: 'pie', mouth: 'oh', look: [0, -1] },
    bored: { eye: 'half', mouth: 'flat', look: [0.6, 0.1] },
    sad: { eye: 'half', mouth: 'sad', look: [0, 0.6] },
    glad: { eye: 'joy', mouth: 'laugh' },
    happy: { eye: 'pie', mouth: 'grin', look: [0, -1] },
    awe: { eye: 'wide', mouth: 'scream', look: [0, -1], brow: 0 },
  };
  const HEADS = [ellipse(0, 0, 46), roundRect(-42, -44, 84, 90, 16), ellipse(0, 2, 40, 50), 'M0 -52C34 -52 50 12 46 36C44 50 -44 50 -46 36C-50 12 -34 -52 0 -52z'];
  const BOW = 3;
  const HATS = [
    null,
    ['M-30 -38H30L0 -84z', P.red],
    ['M-46 -34H46V-42H26V-68H-26V-42H-46z', P.navy],
    ['M0 -48C-24 -68 -30 -44 -26 -36C-16 -34 -8 -40 0 -48C8 -40 16 -34 26 -36C30 -44 24 -68 0 -48z', P.mustard], // the bow
    ['M-8 -46Q-14 -62 -22 -62M0 -48V-68M8 -46Q14 -62 22 -62', null], // three hairs
  ];
  const portraits = {};
  /** One neighbour's head, 120 x 150, drawn once per look and mood. */
  function portrait(person, mood) {
    const key = `${person.color}${person.head}${person.hat}${mood}`;
    if (portraits[key]) return portraits[key];
    const c = newCanvas(120, 150);
    const g = c.getContext('2d');
    g.translate(60, 92);
    paint(g, [[HEADS[person.head], person.color, P.ink, 5]]);
    g.save();
    g.translate(0, 5);
    g.scale(0.55, 0.55);
    paint(g, face({ skin: person.color, nose: person.color === P.red ? P.cream : P.red, lash: person.hat === BOW, ...MOODS[mood] }));
    g.restore();
    if (HATS[person.hat]) paint(g, [[...HATS[person.hat], P.ink, 5]]);
    return (portraits[key] = c);
  }

  const NEIGHBOURS = [0, 5, 9, 13, 18, 23, 28, 34, 40]; // by round
  /** Who has turned out to watch in this round, spread over a view this wide. */
  function neighbours(round, viewWidth) {
    const R = seeded(77);
    const spread = clamp(viewWidth - 40, 420, 1800);
    const count = Math.round(NEIGHBOURS[clamp(round, 1, 8)] * clamp(viewWidth / 1280, 0.5, 1.4));
    const people = [];
    for (let i = 0; i < count; i++) {
      let x = PAD_X + (((i * 61.8) % 100) / 100 - 0.5) * spread;
      if (Math.abs(x - PAD_X) < 130) x += x < PAD_X ? -150 : 150; // keep the launch pad clear
      people.push({ x, y: R() * 9, color: any(R, BRIGHT), head: (R() * 4) | 0, hat: any(R, [0, 1, 2, 3, 4, 0]), size: 0.38 + R() * 0.12, phase: R() * 6.28, speed: 6 + R() * 5 });
    }
    return people.sort((a, b) => a.size - b.size);
  }

  /** mood: one mood, or a list shared out between them. hop: how high they are jumping. */
  function drawCrowd(g, people, mood, time, planet, hop) {
    people.forEach((p, i) => {
      const w = 120 * p.size;
      const h = 150 * p.size;
      const up = hop ? Math.abs(Math.sin(time * p.speed + p.phase)) * hop : 0;
      g.save();
      if (planet) {
        standOnPlanet(g, p.x, 0.5);
        g.translate(0, 6 - up * 0.7);
        g.scale(0.72, 0.72);
      } else g.translate(p.x, GROUND + 24 + p.y - up);
      if (hop > 6) {
        g.strokeStyle = P.ink;
        g.lineWidth = 4;
        g.lineCap = 'round';
        const hands = [-1, 1].map((s) => [s * w * 0.52, -h * 0.64 - Math.sin(time * p.speed + s) * 4, s]);
        g.beginPath();
        for (const [x, y, s] of hands) {
          g.moveTo(s * w * 0.3, -h * 0.2);
          g.lineTo(x, y);
        }
        g.stroke();
        for (const [x, y] of hands) {
          disc(g, x, y, 5, P.white);
          g.lineWidth = 2;
          g.stroke();
        }
      }
      g.drawImage(portrait(p, Array.isArray(mood) ? mood[i % mood.length] : mood), -w / 2, -h, w, h);
      g.restore();
    });
  }

  // ------------------------------------------------------------------ buildings
  // Each stands on 0,0. c and d are its two colours; lit is the share of windows with a light on.
  function windowRows(g, { w, from, to, cols, size: [ww, wh], gap, R, lit }) {
    for (let y = from; y < to - wh; y += gap) {
      for (let i = 0; i < cols; i++) {
        g.fillStyle = R() < lit ? P.mustard : P.ink;
        g.fillRect(-w / 2 + (w * (i + 0.5)) / cols - ww / 2, y, ww, wh);
      }
    }
  }
  const halfDisc = (g, x, y, r, color) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, Math.PI, 0);
    g.fill();
  };
  const poly = (g, d, color) => {
    g.fillStyle = color;
    g.fill(path(d));
  };
  const shadeSide = (g, w, h) => {
    g.fillStyle = 'rgba(10,15,32,.22)';
    g.fillRect(w * 0.22, -h, w * 0.28, h);
  };
  const BUILDINGS = {
    arch(g, w, h, c, d, R, lit) {
      const y = -h + w / 2;
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(-w / 2, 0);
      g.lineTo(-w / 2, y);
      g.arc(0, y, w / 2, Math.PI, 0);
      g.lineTo(w / 2, 0);
      g.fill();
      for (const [k, color] of [[0.38, d], [0.26, P.cream], [0.14, P.ink]]) halfDisc(g, 0, y, w * k, color);
      windowRows(g, { w, from: y + 14, to: -8, cols: Math.max(2, (w / 24) | 0), size: [10, 16], gap: 27, R, lit });
    },
    tower(g, w, h, c, d, R, lit) {
      g.fillStyle = c;
      g.fillRect(-w / 2, -h, w, h);
      g.fillStyle = d;
      for (let i = 0; i < 3; i++) g.fillRect(-w / 2 + (w * (i * 2 + 0.5)) / 6, -h, w / 9, h);
      shadeSide(g, w, h);
      halfDisc(g, 0, -h, w * 0.5, d);
      halfDisc(g, 0, -h, w * 0.3, P.cream);
      g.fillStyle = P.cream;
      g.fillRect(-1.5, -h - w * 0.5 - 34, 3, 34);
      disc(g, 0, -h - w * 0.5 - 36, 5, P.red);
      windowRows(g, { w, from: -h + 16, to: -10, cols: 1, size: [w * 0.36, 9], gap: 22, R, lit });
    },
    fans(g, w, h, c, d, R, lit) {
      g.fillStyle = c;
      g.fillRect(-w / 2, -h, w, h);
      const r = w / 4;
      let row = 0;
      for (let y = -h + r; y < -20; y += r, row++) {
        for (let i = 0; i < 2; i++) {
          const x = -w / 2 + r + i * 2 * r;
          halfDisc(g, x, y, r * 0.84, (i + row) % 2 ? d : P.cream);
          if (R() < lit) halfDisc(g, x, y, r * 0.5, P.mustard);
        }
      }
      shadeSide(g, w, h);
      g.fillStyle = d;
      g.fillRect(-w / 2 - 5, -h - 8, w + 10, 9);
    },
    house(g, w, h, c, d, R) {
      g.fillStyle = c;
      g.fillRect(-w / 2, -h * 0.64, w, h * 0.64);
      poly(g, `M${-w / 2 - 9} ${-h * 0.62}L0 ${-h}L${w / 2 + 9} ${-h * 0.62}z`, d);
      g.fillStyle = P.mustard;
      g.fillRect(-w * 0.34, -h * 0.44, w * 0.22, h * 0.16);
      g.fillStyle = R() < 0.6 ? P.mustard : P.ink;
      g.fillRect(w * 0.12, -h * 0.44, w * 0.22, h * 0.16);
      halfDisc(g, 0, -h * 0.17, w * 0.12, P.maroon);
      g.fillRect(-w * 0.12, -h * 0.175, w * 0.24, h * 0.175);
    },
    diner(g, w, h, c, d) {
      const x = -w / 2;
      g.fillStyle = c;
      g.fillRect(x, -h * 0.5, w, h * 0.5);
      poly(g, `M${x - 14} ${-h * 0.46}L${x + w * 0.3} ${-h * 0.72}L${14 - x} ${-h * 0.56}V${-h * 0.46}z`, d);
      g.fillStyle = P.mustard;
      g.fillRect(x + 8, -h * 0.38, w - 16, h * 0.2);
      g.fillStyle = P.ink;
      for (let i = 1; i < 5; i++) g.fillRect(x + (w * i) / 5 - 2, -h * 0.38, 4, h * 0.2);
      g.fillStyle = P.cream;
      g.fillRect(x + w * 0.72, -h, 5, h * 0.5);
      for (let i = 0; i < 10; i++) stroke(g, i % 2 ? P.red : P.cream, i % 3, x + w * 0.72 + 2, -h, i * 0.628, i % 2 ? 16 : 24, 8);
    },
    wheel(g, w, h, c, d) {
      const r = h * 0.42;
      const y = -h + r;
      g.strokeStyle = d;
      g.lineWidth = 6;
      g.stroke(path(`M${-r * 0.5} 0L0 ${y}L${r * 0.5} 0`));
      g.strokeStyle = P.cream;
      g.lineWidth = 5;
      g.stroke(path(ellipse(0, y, r)));
      g.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const [ax, ay] = [Math.cos(i * 0.628) * r, y + Math.sin(i * 0.628) * r];
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(ax, ay);
        g.stroke();
        disc(g, ax, ay + 5, 9, BRIGHT[i % 8]);
      }
    },
    tank(g, w, h, c, d) {
      g.strokeStyle = d;
      g.lineWidth = 5;
      g.stroke(path(`M${-w * 0.42} 0L${-w * 0.28} ${-h * 0.56}M${w * 0.42} 0L${w * 0.28} ${-h * 0.56}M${-w * 0.38} ${-h * 0.18}L${w * 0.32} ${-h * 0.4}`));
      g.fillStyle = c;
      g.fillRect(-w * 0.42, -h * 0.84, w * 0.84, h * 0.32);
      poly(g, `M${-w * 0.48} ${-h * 0.83}L0 ${-h}L${w * 0.48} ${-h * 0.83}z`, d);
      g.fillStyle = P.cream;
      g.fillRect(-w * 0.42, -h * 0.73, w * 0.84, 8);
    },
    block(g, w, h, c, d, R, lit) {
      g.fillStyle = c;
      g.fillRect(-w / 2, -h, w, h);
      shadeSide(g, w, h);
      g.fillStyle = d;
      g.fillRect(-w / 2, -h, w, 10);
      g.fillRect(-w * 0.2, -h - 14, w * 0.22, 14);
      windowRows(g, { w, from: -h + 22, to: -8, cols: Math.max(2, (w / 22) | 0), size: [9, 14], gap: 24, R, lit });
    },
    // a block with a sleepy face on it
    faced(g, w, h, c, d, R, lit) {
      BUILDINGS.block(g, w, h, c, d, R, lit);
      g.fillStyle = c;
      g.fillRect(-w / 2 + 4, -h + 14, w - 8, 78);
      g.save();
      g.translate(0, -h + 54);
      g.scale(w / 230, w / 230);
      paint(g, face({ skin: c, eye: 'half', mouth: 'smile', nose: d }));
      g.restore();
    },
  };
  const TALL = ['block', 'arch', 'fans', 'tower', 'faced', 'block', 'fans', 'arch'];

  /** Which buildings stand where. Round 1 is a few sheds and round 8 is packed. */
  function plan(round) {
    const full = round / 8;
    const out = [];
    const fill = (R, count, place, clear) => {
      for (let i = 0; i < count; i++) {
        const back = i % 2;
        const x = place(i);
        const [arrives, dark, bright] = [R(), any(R, DARK), any(R, BRIGHT)];
        const [w, k, tall] = [52 + R() * 52, R(), R()];
        if (arrives > 0.16 + full * 0.9 || clear(x, back)) continue;
        const small = full < 0.3 || k < 0.2;
        out.push({
          x, back, w: small ? w + 14 : w, h: small ? 58 + tall * 40 : (back ? 105 : 66) + tall * 40 + full * (back ? 62 : 44),
          kind: small ? (k < 0.12 ? 'diner' : 'house') : TALL[((k * 97) | 0) % 8], c: back ? dark : BRIGHT[((k * 53) | 0) % 8], d: bright, seed: i + 3,
        });
      }
    };
    fill(seeded(41), 26, (i) => 26 + ((i * 97.3) % 1230), (x, back) => Math.abs(x - PAD_X) < 118 + (back ? 0 : 60));
    // Past the edges of a normal screen, for wide ones.
    fill(seeded(58), 20, (i) => (i % 4 < 2 ? -30 - ((i * 47.7) % 430) : 1310 + ((i * 47.7) % 430)), () => false);
    if (round >= 3) out.push({ x: 1130, back: 0, w: 60, h: 120, kind: 'tank', c: P.red, d: P.cream, seed: 2 });
    if (round >= 5) out.push({ x: 168, back: 0, w: 160, h: 196, kind: 'wheel', c: P.red, d: P.maroon, seed: 4 });
    return out.sort((a, b) => b.back - a.back);
  }

  // On the planet the town is wrapped round a small globe, seen from deep space.
  const PLANET_R = 620;
  const PLANET_Y = GROUND + PLANET_R;
  function standOnPlanet(g, x, bend) {
    g.translate(PAD_X, PLANET_Y);
    g.rotate(((x - PAD_X) / 640) * bend);
    g.translate(0, -PLANET_R);
  }

  const IMAGE = { x: -500, y: 330, w: 2280, h: 330 }; // the part of the scene the buildings are painted in
  let townImage = null; // only the latest is kept: it is a big picture
  function buildingsImage(round, planet, detail) {
    const key = `${round}.${planet}.${detail}`;
    if (townImage && townImage.key === key) return townImage.canvas;
    const c = newCanvas(IMAGE.w * detail, IMAGE.h * detail);
    const g = c.getContext('2d');
    g.scale(detail, detail);
    g.translate(-IMAGE.x, -IMAGE.y);
    if (!planet) poly(g, 'M-500 660V628Q-260 604 -40 640Q180 590 420 640Q700 600 940 636Q1160 588 1320 640Q1560 606 1780 628V660z', P.green);
    for (const b of plan(round)) {
      if (planet && (b.x < 0 || b.x > 1280)) continue;
      g.save();
      if (planet) {
        standOnPlanet(g, b.x, 0.62);
        g.translate(0, 3);
        g.scale(0.62, 0.62);
      } else g.translate(b.x, GROUND + 12);
      BUILDINGS[b.kind](g, b.w, b.h, b.c, b.d, seeded(b.seed), 0.6);
      g.restore();
    }
    townImage = { key, canvas: c };
    return c;
  }

  /** detail: how many pixels to paint per scene unit. */
  function drawTown(g, round, planet, detail) {
    if (planet) for (const [k, c] of [[1, P.green], [0.93, P.pine], [0.84, P.teal], [0.72, P.sky]]) disc(g, PAD_X, PLANET_Y, PLANET_R * k, c);
    g.drawImage(buildingsImage(clamp(round, 1, 8), planet, Math.min(2, Math.max(1, detail))), IMAGE.x, IMAGE.y, IMAGE.w, IMAGE.h);
    if (planet) return;
    g.fillStyle = P.pine;
    g.fillRect(-1600, GROUND + 6, 4480, 1400);
    g.fillStyle = P.maroon;
    g.fillRect(PAD_X - 100, GROUND - 6, 200, 14);
    g.fillStyle = P.mustard;
    for (let i = 0; i < 10; i++) g.fillRect(PAD_X - 96 + i * 20, GROUND - 6, 10, 5);
  }

  /** Bare hills either side of the painted buildings, for when the camera pulls back. */
  function drawHills(g) {
    g.fillStyle = P.green;
    g.fillRect(-1600, GROUND - 12, 1110, 60);
    g.fillRect(1770, GROUND - 12, 1110, 60);
  }

  // ------------------------------------------------------------------ things in the sky
  // Each draws round 0,0. look = [x, y] points at the rocket. vary = { flip, angle } differs from one to the next.
  const smallFace = (g, x, y, scale, mood) => {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    paint(g, face(mood));
    g.restore();
  };
  const THINGS = {
    bird(g, t, look) {
      const flap = Math.sin(t * 17) * 26;
      poly(g, `M-14 0Q-46 ${-flap} -72 ${-flap * 0.5}Q-40 14 -8 12z`, P.cream);
      poly(g, `M14 0Q46 ${-flap} 72 ${-flap * 0.5}Q40 14 8 12z`, P.cream);
      disc(g, 0, 0, 25, P.red);
      smallFace(g, 0, 0, 0.3, { eye: 'wide', mouth: 'none', look, nose: 0 });
      poly(g, 'M-9 9L9 9L0 25z', P.mustard);
    },
    balloon(g, t, look) {
      g.save();
      g.beginPath();
      g.arc(0, -40, 74, 0, 7);
      g.clip();
      [P.red, P.cream, P.orange, P.cream, P.red].forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(-75 + i * 30, -120, 31, 170);
      });
      g.fillStyle = P.teal;
      g.fillRect(-80, -8, 160, 14);
      g.restore();
      g.strokeStyle = P.cream;
      g.lineWidth = 3;
      g.stroke(path('M-44 20L-20 62M44 20L20 62'));
      disc(g, 0, 66, 20, P.mint);
      smallFace(g, 0, 64, 0.24, { eye: 'wide', mouth: 'oh', look });
      poly(g, 'M-24 74H24L18 104H-18z', P.maroon);
    },
    cloud(g, t, look, vary) {
      const colors = vary.flip ? [P.cream, P.sky, P.navy] : [P.white, P.mint, P.teal];
      for (const [x, r] of [[-104, 62], [104, 70], [0, 104]]) [1, 0.72, 0.44].forEach((k, i) => halfDisc(g, x, 0, r * k, colors[i]));
    },
    blimp(g, t, look) {
      poly(g, 'M-190 -30L-236 -74V74L-190 30z', P.red);
      g.save();
      g.beginPath();
      g.ellipse(0, 0, 206, 76, 0, 0, 7);
      g.fillStyle = P.cream;
      g.fill();
      g.clip();
      g.fillStyle = P.teal;
      g.fillRect(-220, 34, 440, 60);
      g.fillStyle = P.orange;
      g.fillRect(-220, 24, 440, 10);
      g.restore();
      g.fillStyle = P.red;
      g.font = displayFont(66);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('BOOMTOWN', -20, -8);
      smallFace(g, 154, -4, 0.3, { eye: 'wide', mouth: 'oh', look });
      poly(g, 'M-50 72H50L38 98H-38z', P.maroon);
    },
    plane(g, t, look) {
      poly(g, 'M-150 -10L-196 -70H-160L-104 -14z', P.red);
      poly(g, roundRect(-170, -28, 330, 56, 28), P.cream);
      g.fillStyle = P.orange;
      g.fillRect(-150, 6, 280, 9);
      for (let i = 0; i < 9; i++) disc(g, -110 + i * 22, -8, 6, P.navy);
      poly(g, 'M-20 12L-86 92H-46L50 14z', P.teal);
      smallFace(g, 126, -4, 0.23, { eye: 'wide', mouth: 'scream', look });
    },
    star(g, t, look, vary) {
      for (let i = 0; i < 12; i++) stroke(g, vary.flip ? P.cream : P.mustard, i % 3, 0, 0, i * 0.5236 + 0.2, i % 2 ? 16 : 34, 7);
    },
    satellite(g, t) {
      g.rotate(t);
      g.strokeStyle = P.cream;
      g.lineWidth = 4;
      g.stroke(path('M0 0L-90 -34M0 0L-90 -12M0 0L-90 10M0 0L-90 32'));
      disc(g, 0, 0, 28, P.orange);
      disc(g, -8, -8, 11, P.cream);
    },
    saucer(g, t, look) {
      disc(g, 0, -14, 36, P.mint);
      smallFace(g, 0, -18, 0.3, { eye: 'pie', mouth: 'oh', look, skin: P.mint });
      poly(g, ellipse(0, 12, 92, 24), P.red);
      for (let i = -3; i < 4; i++) disc(g, i * 24, 14, 6, (i + ((t * 8) | 0)) % 2 ? P.mustard : P.cream);
    },
    moon(g, t, look) {
      disc(g, 0, 0, 190, P.cream);
      g.save();
      g.clip();
      for (const [x, y, r] of [[-120, 110, 60], [130, 120, 44], [124, -110, 34]]) disc(g, x, y, r, P.mustard);
      g.fillStyle = 'rgba(244,123,32,.35)';
      g.beginPath();
      g.arc(-70, -40, 230, 0, 7);
      g.rect(200, -200, -420, 420);
      g.fill('evenodd');
      g.restore();
      smallFace(g, 0, 0, 1.5, { eye: 'wide', mouth: 'oh', look, brow: 0 });
    },
    saturn(g, t, look) {
      const ring = (from, to) => {
        g.strokeStyle = P.mustard;
        g.lineWidth = 20;
        g.beginPath();
        g.ellipse(0, 0, 230, 52, 0, from, to);
        g.stroke();
      };
      g.rotate(-0.35);
      ring(Math.PI, 0);
      disc(g, 0, 0, 128, P.red);
      g.save();
      g.clip();
      g.fillStyle = P.orange;
      g.fillRect(-130, -92, 260, 26);
      g.fillRect(-130, 62, 260, 30);
      g.restore();
      smallFace(g, 0, -6, 0.9, { eye: 'half', mouth: 'flat', skin: P.red, look, nose: P.cream });
      ring(0, Math.PI);
    },
    sun(g, t) {
      for (let i = 0; i < 26; i++) stroke(g, [P.orange, P.mustard, P.red][i % 3], i % 3, 0, 0, i * 0.2417 + t * 0.3, i % 2 ? 330 : 280, 40);
      disc(g, 0, 0, 180, P.mustard);
      smallFace(g, 0, 0, 1.4, { eye: 'joy', mouth: 'laugh' });
    },
    // Deep space goes abstract.
    halo(g, t, look, vary) {
      const c = vary.flip ? [P.navy, P.red, P.ink] : [P.mustard, P.maroon, P.sky];
      disc(g, 0, 0, 96, c[0]);
      disc(g, 14, -8, 66, c[1]);
      disc(g, 20, -12, 34, c[2]);
      g.strokeStyle = P.cream;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, 118, 0.4, 4.4);
      g.stroke();
    },
    wedge(g, t, look, vary) {
      g.rotate(vary.angle);
      poly(g, 'M-20 -190L64 170L-70 150z', vary.flip ? P.red : P.mustard);
      poly(g, 'M-20 -190L10 160L-24 156z', vary.flip ? P.orange : P.cream);
      g.strokeStyle = P.ink;
      g.lineWidth = 9;
      g.stroke(path('M-120 120L130 -60'));
    },
    checks(g, t, look, vary) {
      const c = [P.cream, P.red, P.ink, P.mustard, P.sky];
      g.rotate(vary.angle);
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 4; j++) {
          g.fillStyle = c[(i * 3 + j * 2 + ((i * j) % 3)) % 5];
          g.fillRect(-80 + i * 32, -64 + j * 32, 32, 32);
        }
      }
    },
    whip(g, t, look, vary) {
      g.scale(vary.flip ? -1 : 1, 1);
      g.lineCap = 'round';
      for (const [c, w] of [[P.cream, 26], [P.ink, 18]]) {
        g.strokeStyle = c;
        g.lineWidth = w;
        g.stroke(path('M-190 -120C20 -220 160 -60 20 -20C-90 20 60 70 40 110C20 170 -80 120 -60 190'));
      }
    },
    lines(g, t, look, vary) {
      g.rotate(vary.angle);
      g.strokeStyle = P.cream;
      g.lineWidth = 4;
      for (let i = 0; i < 6; i++) g.stroke(path(`M${-100 + i * 6} ${-50 + i * 20}L${100 - i * 12} ${-50 + i * 20}`));
      g.strokeStyle = P.red;
      g.lineWidth = 7;
      g.stroke(path('M-40 -90L30 100'));
    },
    arcs(g, t, look, vary) {
      g.rotate(vary.angle);
      for (const [r, c] of [[130, P.sky], [100, P.cream], [72, P.red], [44, P.ink]]) halfDisc(g, 0, 0, r, c);
      disc(g, 60, 40, 22, P.mustard);
    },
  };

  // The skies, from the ground up. to: power of ten metres where each ends.
  // things: [name, how fast it goes by (1 = with the rocket's own sky, more = nearer), size, how often]
  const ABSTRACT = [['halo', 0.7, 1, 3], ['wedge', 0.8, 1, 3], ['checks', 0.9, 1, 2], ['whip', 1, 1, 2], ['lines', 0.7, 1, 3], ['arcs', 0.8, 1, 2], ['halo', 1.8, 2.2, 1], ['wedge', 1.7, 2, 1], ['star', 0.4, 1.2, 2]];
  const PALE_AIR = [P.cream, P.sky, P.mint, P.white];
  const ZONES = [
    { to: 2.62, color: P.navy, things: [['bird', 0.9, 1, 5], ['balloon', 0.75, 1, 3], ['cloud', 0.5, 0.6, 2], ['bird', 1.5, 1.9, 2]] },
    { to: 3.2, color: '#0e4a63', things: [['cloud', 0.8, 1.1, 4], ['cloud', 1.7, 2.3, 3], ['blimp', 0.7, 1, 2], ['bird', 1.1, 1.2, 2], ['cloud', 0.4, 0.5, 3]] },
    { to: 4.6, color: '#27306f', things: [['plane', 0.85, 1, 3], ['cloud', 0.5, 0.8, 3], ['cloud', 1.9, 2.6, 2], ['star', 0.3, 0.8, 4], ['balloon', 0.6, 0.6, 1]] },
    { to: 8.2, color: P.deep, things: [['star', 0.3, 0.8, 6], ['satellite', 1, 1.1, 3], ['saucer', 0.8, 1.1, 2], ['star', 1.4, 2, 3]], hero: 'moon' },
    { to: 12.6, color: '#431634', things: [['star', 0.3, 1, 5], ['saturn', 0.6, 0.9, 2], ['saucer', 1.1, 1.2, 1], ['star', 1.5, 2.4, 3], ['halo', 0.5, 0.5, 1]], hero: 'sun' },
    { to: 26.64, color: '#1d1547', things: ABSTRACT },
    // Past the end of the universe the paper itself shows.
    { to: Infinity, color: '#ead9b4', things: ABSTRACT, air: [P.red, P.navy, P.teal, P.orange] },
  ];
  for (const z of ZONES) z.air = z.air || PALE_AIR;
  const DEEP_SPACE = 5;
  function zoneAt(height) {
    const power = Math.log10(Math.max(1, height));
    return ZONES.findIndex((z) => power < z.to);
  }

  /** The paper curtain a rocket bursts through between two skies: hanging fans, with the new sky above them. */
  function drawCurtain(g, y, color, index) {
    const r = 180;
    const rings = [[1, [P.red, P.teal, P.orange, P.maroon, P.mustard][index % 5]], [0.82, P.cream], [0.62, P.orange], [0.44, P.teal], [0.24, color]];
    g.fillStyle = color;
    g.fillRect(-1600, y - 3000, 4480, 3002);
    for (let k = -5; k < 9; k++) {
      for (const [q, c] of rings) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(100 + k * 2 * r, y, r * q, 0, Math.PI);
        g.fill();
      }
    }
    g.fillStyle = P.cream;
    g.fillRect(-1600, y - 14, 4480, 15);
    g.fillStyle = P.ink;
    for (let k = -66; k < 120; k++) g.fillRect(k * 24, y - 10, 12, 6);
  }

  let night = null;
  /** The painted night: big loose strokes, close in tone. 1360 x 900. */
  function nightSky() {
    if (night) return night;
    night = newCanvas(1360, 900);
    const g = night.getContext('2d');
    const R = seeded(5);
    g.fillStyle = P.navy;
    g.fillRect(0, 0, 1360, 900);
    for (let i = 0; i < 330; i++) {
      stroke(g, any(R, ['#1b2f5e', '#132046', '#22386e', '#101a3a', '#1a3a63', '#251f55']), i % 4, R() * 1400 - 60, R() * 720, -0.6 + R() * 0.5, 120 + R() * 200, 26 + R() * 46, 0.5);
    }
    g.globalAlpha = 0.34;
    g.fillStyle = P.navy;
    g.fillRect(0, 0, 1360, 900);
    return night;
  }

  /** Let go of the big pictures when the game closes. */
  function release() {
    townImage = null;
    night = null;
  }

  B.town = { PAD_X, GROUND, BRIGHT, THINGS, ZONES, DEEP_SPACE, NEIGHBOURS, zoneAt, neighbours, drawCrowd, drawTown, drawHills, drawCurtain, nightSky, release };
})(window.WorkGames);
