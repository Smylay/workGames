// Boomtown's drawing kit: colours, brush strokes, cartoon faces, 1960s patterns and the rocket.
// Everything is drawn in code, so there are no image files. town.js draws the town and the sky with it,
// world.js animates a launch, and game.js uses the SVG helpers for cards, shop packets and the logo.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});
  const TAU = Math.PI * 2;

  const P = {
    navy: '#16254a', deep: '#0d1733', ink: '#0a0f20', cream: '#f8e9ca', white: '#fffaf0', red: '#e2392b', orange: '#f47b20', mustard: '#f6b435',
    teal: '#0f918d', pine: '#0a5c61', mint: '#7dcdb3', sky: '#4b93c6', maroon: '#6d2326', green: '#1f6b47', pink: '#f2938a',
  };
  // Per suit: main colour, a brighter one for text on dark, one for text on white, and the paints its fireworks use.
  const SUIT_ART = [
    { color: P.teal, bright: P.mint, onWhite: P.pine, paints: [P.teal, P.mint, P.sky, P.teal] },
    { color: P.red, bright: '#ff8672', onWhite: P.red, paints: [P.red, P.orange, P.red, P.pink] },
    { color: P.mustard, bright: P.mustard, onWhite: '#a8590a', paints: [P.mustard, P.orange, P.mustard, P.cream] },
    { color: P.cream, bright: P.cream, onWhite: P.navy, paints: [P.cream, P.sky, P.white, P.cream] },
  ];
  // Suit symbols in a 34 x 34 box around 0,0.
  const PIP_PATHS = [
    'M0 -15C5 -7 14 -3 14 5C14 12 6 13 3 9C3 12 5 14 7 16H-7C-5 14 -3 12 -3 9C-6 13 -14 12 -14 5C-14 -3 -5 -7 0 -15z',
    'M0 15C-7 7 -15 2 -15 -6C-15 -14 -4 -15 0 -7C4 -15 15 -14 15 -6C15 2 7 7 0 15z',
    'M0 -15A7 7 0 0 1 6 -4A7 7 0 1 1 3 8C3 12 5 14 7 16H-7C-5 14 -3 12 -3 8A7 7 0 1 1 -6 -4A7 7 0 0 1 0 -15z',
    'M0 -16L12 0L0 16L-12 0z',
  ];
  const DISPLAY = '"Boomtown Display", Impact, "Arial Narrow", sans-serif';
  const displayFont = (px) => `900 ${px}px ${DISPLAY}`;

  // ------------------------------------------------------------------ small helpers
  /** Repeatable random numbers, so a drawing comes out the same every time. */
  const seeded = (s) => () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const round1 = (n) => +n.toFixed(1);
  function newCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // Shapes are SVG path strings, so the canvas and the page's SVG can share them.
  const ellipse = (x, y, rx, ry = rx) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
  const roundRect = (x, y, w, h, r) =>
    `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;

  // Path2D objects are remembered. Eyes that follow something make new paths all the time, so the store is emptied now and then.
  const paths = new Map();
  function path(d) {
    let p = paths.get(d);
    if (!p) {
      if (paths.size > 4000) paths.clear();
      paths.set(d, (p = new Path2D(d)));
    }
    return p;
  }

  // A drawing is a list of [path, fill, stroke, strokeWidth]. paint() puts one on a canvas, svg() makes markup.
  function paint(g, shapes) {
    g.lineCap = g.lineJoin = 'round';
    for (const [d, fill, line, width] of shapes) {
      const p = path(d);
      if (fill) {
        g.fillStyle = fill;
        g.fill(p);
      }
      if (line) {
        g.strokeStyle = line;
        g.lineWidth = width;
        g.stroke(p);
      }
    }
  }
  const svg = (shapes) =>
    shapes
      .map(([d, fill, line, width]) => `<path d="${d}" fill="${fill || 'none'}"${line ? ` stroke="${line}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`)
      .join('');

  // ------------------------------------------------------------------ thick paint
  // One loaded brush stroke per colour and variant (0-3): 160 x 32, pointing right, with bristle marks.
  const strokes = {};
  function brushStroke(color, variant) {
    const key = color + variant;
    if (strokes[key]) return strokes[key];
    const c = newCanvas(160, 32);
    const g = c.getContext('2d');
    const R = seeded(key.split('').reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7));
    const top = 4 + R() * 4;
    const bottom = 28 - R() * 4;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(2, 15);
    g.bezierCurveTo(26, 13 - R() * 5, 70, top - 1, 126, top);
    g.bezierCurveTo(152, top, 159, 10, 158, 16 + R() * 3);
    g.bezierCurveTo(157, 27, 146, bottom, 122, bottom);
    g.bezierCurveTo(76, bottom + 2, 28, 20 + R() * 4, 2, 17);
    g.fill();
    g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 15; i++) {
      const y = 3 + R() * 26;
      const x = R() * 90;
      g.strokeStyle = R() < 0.5 ? `rgba(255,255,255,${0.1 + R() * 0.22})` : `rgba(10,12,34,${0.06 + R() * 0.16})`;
      g.lineWidth = 0.7 + R() * 2;
      g.beginPath();
      g.moveTo(x, 16 + (y - 16) * 0.5);
      g.quadraticCurveTo(x + 40, y, x + 50 + R() * 80, y + R() * 2 - 1);
      g.stroke();
    }
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 0.5;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.ellipse(R() * 50, 8 + R() * 16, 8 + R() * 14, 0.7 + R(), 0, 0, 7);
      g.fill();
    }
    return (strokes[key] = c);
  }
  /** A stroke starting at x, y and pointing along `angle`. */
  function stroke(g, color, variant, x, y, angle, length, width, alpha = 1) {
    g.save();
    if (alpha < 1) g.globalAlpha *= alpha;
    g.translate(x, y);
    g.rotate(angle);
    g.drawImage(brushStroke(color, variant), 0, -width / 2, length, width);
    g.restore();
  }
  /** A slightly crooked paper square; `flip` (-1 to 1) turns it over as it flutters. */
  function paperSquare(g, x, y, size, angle, flip, color) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(flip, 1);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-size, -size * 0.86);
    g.lineTo(size * 0.9, -size);
    g.lineTo(size, size * 0.88);
    g.lineTo(-size * 0.88, size);
    g.closePath();
    g.fill();
    g.restore();
  }
  function disc(g, x, y, r, color) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  }

  // ------------------------------------------------------------------ faces
  /**
   * A cartoon face, about 150 x 170 around 0,0, as a list of shapes.
   * eye: pie | half | mean | wide | joy | squeeze | dizzy | none
   * mouth: grin | laugh | scream | oh | grit | puff | flat | sad | smile | none
   * look: [x, y] from -1 to 1. brow: tilt, or leave it out for none. nose: a colour, or 0 for none.
   */
  function face({ eye = 'pie', mouth = 'grin', look = [0, 0], skin = P.cream, brow, lash, nose } = {}) {
    const out = [];
    const ink = P.ink;
    const add = (d, fill, line, width) => out.push([d, fill || null, line || null, width || 0]);

    for (const side of [-1, 1]) {
      const x = side * 28;
      const y = -30;
      if (eye === 'pie' || eye === 'half' || eye === 'mean') {
        add(ellipse(x, y, 24, 36), P.white, ink, 6);
        const px = round1(x + look[0] * 8);
        const py = round1(y + 5 + look[1] * 11);
        add(ellipse(px, py, 13, 21), ink);
        add(`M${px} ${py}L${px + 14} ${py - 15}L${px + 16} ${py + 1}z`, P.white); // the slice out of the pie
        if (eye === 'half') add(`M${x - 27} ${y - 2}Q${x - 27} ${y - 39} ${x} ${y - 39}Q${x + 27} ${y - 39} ${x + 27} ${y - 2}z`, skin, ink, 6);
        if (eye === 'mean') {
          add(`M${x - 28} ${y + (side < 0 ? -22 : 2)}L${x + 28} ${y + (side < 0 ? 2 : -22)}L${x + 28} ${y - 42}H${x - 28}z`, skin);
          add(`M${x - 25} ${y + (side < 0 ? -21 : 2)}L${x + 25} ${y + (side < 0 ? 2 : -21)}`, null, ink, 9);
        }
      } else if (eye === 'wide') {
        add(ellipse(x + side * 3, y - 3, 28, 42), P.white, ink, 6);
        add(ellipse(round1(x + side * 3 + look[0] * 9), round1(y + look[1] * 16), 8, 11), ink);
      } else if (eye === 'joy') add(`M${x - 21} ${y + 10}Q${x} ${y - 34} ${x + 21} ${y + 10}`, null, ink, 9);
      else if (eye === 'squeeze') add(`M${x - side * 20} ${y - 22}L${x + side * 16} ${y + 2}L${x - side * 20} ${y + 24}`, null, ink, 9);
      else if (eye === 'dizzy') {
        add(ellipse(x, y, 24, 34), P.white, ink, 6);
        let spiral = `M${x} ${y}`;
        for (let i = 1; i < 26; i++) spiral += `L${round1(x + Math.cos(i * 0.62) * i * 0.72)} ${round1(y + Math.sin(i * 0.62) * i * 1.02)}`;
        add(spiral, null, ink, 4);
      }
      if (brow != null) {
        const tilt = (side > 0 ? -brow : brow) * 9;
        const drop = Math.abs(brow) * 3;
        add(`M${x - 20} ${round1(y - 48 - tilt - drop)}Q${x} ${y - 60} ${x + 20} ${round1(y - 48 + tilt - drop)}`, null, ink, 7);
      }
      if (lash) for (const q of [-1, 0, 1]) add(`M${x + q * 13 + side * 4} ${y - 34 + Math.abs(q) * 4}l${q * 6 + side * 5} -13`, null, ink, 5);
    }

    if (mouth === 'grin' || mouth === 'laugh') {
      add('M-64 20Q0 40 64 20Q74 88 0 90Q-74 88 -64 20z', P.red, ink, 6);
      add('M-51 34Q0 50 51 34Q54 77 0 78Q-54 77 -51 34z', mouth === 'grin' ? P.white : P.maroon, ink, 4);
      if (mouth === 'grin') {
        for (let i = 1; i < 6; i++) {
          const x = -51 + (102 * i) / 6;
          const q = (x / 51) * (x / 51);
          add(`M${round1(x)} ${round1(35 + (1 - q) * 9)}V${round1(77 - q * 15)}`, null, ink, 3.5);
        }
      } else {
        add('M-49 36Q0 51 49 36L48 47Q0 61 -48 47z', P.white, ink, 3);
        add('M-30 70Q-14 55 0 64Q14 55 30 70Q14 77 0 76Q-14 77 -30 70z', P.pink);
      }
      add('M-72 24Q-64 12 -54 15M72 24Q64 12 54 15', null, ink, 5);
    } else if (mouth === 'scream') {
      add(ellipse(0, 54, 30, 36), P.maroon, ink, 6);
      add('M-20 32Q0 22 20 32L18 42Q0 35 -18 42z', P.white, ink, 3);
      add(ellipse(0, 77, 17, 10), P.pink);
      add(ellipse(0, 54, 30, 36), null, ink, 6);
    } else if (mouth === 'oh') {
      add(ellipse(0, 48, 14, 17), P.red, ink, 5);
      add(ellipse(0, 48, 7, 9), P.maroon);
    } else if (mouth === 'grit') {
      add(roundRect(-54, 26, 108, 44, 16), P.white, ink, 6);
      add('M-52 48H52M-32 27V69M-11 27V69M11 27V69M32 27V69', null, ink, 3.5);
    } else if (mouth === 'puff') {
      add(ellipse(-44, 40, 34, 31) + ellipse(44, 40, 34, 31), P.pink, ink, 5);
      add(ellipse(0, 46, 11, 9), P.red, ink, 5);
      add('M-5 46H5', null, ink, 3);
    } else if (mouth === 'flat') add('M-28 50Q0 44 30 53', null, ink, 7);
    else if (mouth === 'sad') add('M-32 62Q0 32 32 62', null, ink, 7);
    else if (mouth === 'smile') add('M-46 30Q0 78 46 30M-54 32Q-48 24 -40 26M54 32Q48 24 40 26', null, ink, 7);
    if (nose !== 0) add(ellipse(0, 9, 11, 9), nose || P.orange, ink, 5);
    return out;
  }

  // ------------------------------------------------------------------ 1960s patterns, one per suit
  function pattern(suit, w, h) {
    const out = [];
    const add = (d, fill) => out.push([d, fill, null, 0]);
    const box = `M0 0H${w}V${h}H0z`;
    const f = round1;
    if (suit === 0) {
      // fish scales
      add(box, P.pine);
      const r = h * 0.5;
      for (let row = 0; row < 3; row++) {
        for (let i = -1; i < w / (2 * r) + 1; i++) {
          const x = f(i * 2 * r + (row % 2 ? r : 0));
          const y = f(h * (0.5 + row * 0.5));
          for (const [k, c] of [[1, P.teal], [0.74, P.mint], [0.5, P.pine], [0.26, P.cream]]) add(`M${f(x - r * k)} ${y}A${f(r * k)} ${f(r * k)} 0 0 1 ${f(x + r * k)} ${y}z`, c);
        }
      }
    } else if (suit === 1) {
      // quarter circles
      add(box, P.red);
      const r = h / 2;
      for (let i = 0; i < w / r; i++) {
        for (let j = 0; j < 2; j++) {
          const x = f(i * r);
          const y = f(j * r);
          const q = (i + j * 3) % 4;
          if (q === 0) add(`M${x} ${y}h${r}a${r} ${r} 0 0 1 ${-r} ${r}z`, P.orange);
          if (q === 1) add(`M${x} ${y}h${r}v${r}a${r} ${r} 0 0 1 ${-r} ${-r}z`, P.maroon);
          if (q === 2) add(`M${x} ${f(y + r)}v${-r}a${r} ${r} 0 0 1 ${r} ${r}z`, P.cream);
          if (q === 3) add(`M${f(x + r)} ${y}v${r}h${-r}a${r} ${r} 0 0 1 ${r} ${-r}z`, P.mustard);
        }
      }
    } else if (suit === 2) {
      // waves
      add(box, P.mustard);
      const u = h * 0.52;
      const count = Math.ceil(w / u);
      const wave = (y, thick) => {
        let d = `M0 ${f(y)}`;
        for (let i = 0; i < count; i++) d += `q${f(u / 2)} ${f((i % 2 ? 1 : -1) * h * 0.42)} ${f(u)} 0`;
        d += `v${f(thick)}`;
        for (let i = count - 1; i >= 0; i--) d += `q${f(-u / 2)} ${f((i % 2 ? 1 : -1) * h * 0.42)} ${f(-u)} 0`;
        return d + 'z';
      };
      add(wave(h * 0.06, h * 0.16), P.maroon);
      add(wave(h * 0.3, h * 0.2), P.orange);
      add(wave(h * 0.58, h * 0.14), P.cream);
      add(wave(h * 0.8, h * 0.3), P.red);
    } else {
      // targets
      add(box, P.cream);
      const r = h / 2;
      for (let i = 0; i <= w / (2 * r) + 1; i++) {
        const x = f(i * 2 * r + (w % (2 * r)) / 2 - r);
        for (const [k, c] of [[1, P.sky], [0.72, P.cream], [0.5, P.navy], [0.24, P.mustard]]) add(ellipse(x, r, f(r * k)), c);
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ the rocket
  const STAGE_W = 150;
  const STAGE_H = 52;
  const HEAD_H = 112;
  const rankLabel = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r] || String(r);

  const stageImages = {};
  /** A playing card wrapped round the rocket. Drawn once at double size. */
  function stageImage(card) {
    const key = `${card.r}.${card.s}`;
    if (stageImages[key]) return stageImages[key];
    const c = newCanvas(STAGE_W * 2, STAGE_H * 2);
    const g = c.getContext('2d');
    g.scale(2, 2);
    paint(g, pattern(card.s, STAGE_W, STAGE_H));
    g.fillStyle = 'rgba(10,15,32,.2)';
    g.fillRect(STAGE_W - 20, 0, 20, STAGE_H);
    g.fillStyle = 'rgba(255,250,240,.2)';
    g.fillRect(0, 0, 8, STAGE_H);
    const plate = 78;
    g.fillStyle = P.ink;
    g.fill(path(roundRect(STAGE_W / 2 - plate / 2 - 4, 3, plate + 8, STAGE_H - 6, 12)));
    g.fillStyle = P.white;
    g.fill(path(roundRect(STAGE_W / 2 - plate / 2, 7, plate, STAGE_H - 14, 9)));
    g.fillStyle = SUIT_ART[card.s].onWhite;
    g.font = displayFont(42);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(rankLabel(card.r), STAGE_W / 2 - 15, STAGE_H / 2 + 2.5);
    g.translate(STAGE_W / 2 + 20, STAGE_H / 2);
    g.scale(0.8, 0.8);
    g.fill(path(PIP_PATHS[card.s]));
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.strokeStyle = P.ink;
    g.lineWidth = 5;
    g.strokeRect(0, 0, STAGE_W, STAGE_H);
    return (stageImages[key] = c);
  }

  function glove(g, x, y, angle, flip) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    if (flip) g.scale(-1, 1);
    g.lineCap = 'round';
    for (const [color, width, palm] of [[P.ink, 16, 15], [P.white, 9, 11.5]]) {
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = width;
      for (const [u, v] of [[-9, -21], [0, -25], [9, -20]]) {
        g.beginPath();
        g.moveTo(u * 0.5, -6);
        g.lineTo(u, v);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(-6, -2);
      g.lineTo(-18, -10);
      g.stroke();
      g.beginPath();
      g.arc(0, -4, palm, 0, 7);
      g.fill();
    }
    g.fillStyle = P.white;
    g.strokeStyle = P.ink;
    g.lineWidth = 4;
    const cuff = path(roundRect(-13, 6, 26, 10, 5));
    g.fill(cuff);
    g.stroke(cuff);
    g.restore();
  }

  const HAT_STRIPES = [P.red, P.cream, P.orange, P.teal, P.mustard, P.red, P.cream];
  const FIN = 'M73 -98C116 -84 140 -30 138 34C116 8 96 2 73 0z';

  function drawFins(g) {
    g.fillStyle = P.maroon;
    g.strokeStyle = P.ink;
    g.lineWidth = 5;
    const nozzle = path('M-34 2L34 2L48 26L-48 26z');
    g.fill(nozzle);
    g.stroke(nozzle);
    for (const side of [-1, 1]) {
      g.save();
      g.scale(side, 1);
      const fin = path(FIN);
      g.fillStyle = P.red;
      g.fill(fin);
      g.save();
      g.clip(fin);
      for (const [r, c] of [[52, P.orange], [34, P.cream], [17, P.teal]]) disc(g, STAGE_W / 2 - 4, 8, r, c);
      g.restore();
      g.stroke(fin);
      g.restore();
    }
  }

  function drawStage(g, card, { burning, now, selected, time }) {
    const [w, h] = [STAGE_W, STAGE_H];
    if (!card) {
      g.setLineDash([9, 8]);
      g.strokeStyle = 'rgba(248,233,202,.55)';
      g.lineWidth = 3;
      g.fillStyle = 'rgba(13,23,51,.6)';
      g.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
      g.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
      g.setLineDash([]);
    } else if (!burning) {
      g.drawImage(stageImage(card), -w / 2, -h / 2, w, h);
      if (selected) {
        g.strokeStyle = P.white;
        g.lineWidth = 6;
        g.strokeRect(-w / 2, -h / 2, w, h);
      }
    } else {
      // Its wrapper has gone, and the paint underneath is racing round.
      const paints = SUIT_ART[card.s].paints;
      const slide = (time * (now ? 260 : 90)) % 150;
      g.save();
      g.beginPath();
      g.rect(-w / 2 + 8, -h / 2, w - 16, h);
      g.clip();
      for (let q = -2; q < 9; q++) {
        const x = -w / 2 + q * 37.5 + slide - 40;
        g.fillStyle = paints[(q + 40) % 4];
        g.beginPath();
        g.moveTo(x, h / 2);
        g.lineTo(x + 26, -h / 2);
        g.lineTo(x + 64, -h / 2);
        g.lineTo(x + 38, h / 2);
        g.fill();
      }
      if (now) {
        g.fillStyle = `rgba(255,250,240,${0.3 + 0.3 * Math.sin(time * 40)})`;
        g.fillRect(-w / 2, -h / 2, w, h);
      }
      g.restore();
      g.strokeStyle = P.ink;
      g.lineWidth = 5;
      g.strokeRect(-w / 2 + 8, -h / 2, w - 16, h);
    }
  }

  /** The hat on its own: point at the top, brim along y = 0. */
  function drawHat(g, halfWidth, height) {
    const w = halfWidth;
    HAT_STRIPES.forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(0, -height);
      g.lineTo(-w + (w * 2 * i) / 7, 0);
      g.lineTo(-w + (w * 2 * (i + 1)) / 7, 0);
      g.fill();
    });
    g.strokeStyle = P.ink;
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, -height);
    g.lineTo(-w, 0);
    g.lineTo(w, 0);
    g.closePath();
    g.stroke();
    for (let i = 0; i < 7; i++) {
      g.fillStyle = i % 2 ? P.mustard : P.navy;
      g.beginPath();
      g.arc(-w + (w * 2 * (i + 0.5)) / 7, -1, w / 7, 0, Math.PI);
      g.fill();
      g.stroke();
    }
  }

  const WAVING = [[-126, 26, -2.4], [122, -64, 0.3]];
  /**
   * The rocket: wide striped hat, square cartoon head, your cards as stages, big fins. 0,0 is the middle of its base.
   *   cards     the stages from the bottom up (null = an empty slot)
   *   time      seconds, for everything that moves on its own
   *   lit       index of the stage that is burning; those below it are burnt too
   *   swell     0 → 0.36 as it is about to burst; shiver: pixels of trembling
   *   hands     [[x, y, angle], [x, y, angle]] measured from the middle of the head
   *   face, faceSize, selected, hatLift, hatTilt
   */
  function rocket(g, { cards, time = 0, lit = null, swell = 0, shiver = 0, hands = WAVING, face: mood, faceSize = 1, selected = null, hatLift = 0, hatTilt = 0 }) {
    const n = cards.length;
    const top = -n * STAGE_H; // where the head sits
    const wide = 1 + swell;
    const tremble = (seed) => (shiver ? Math.sin(time * 71 + seed * 9) * shiver : 0);
    g.save();
    g.lineJoin = g.lineCap = 'round';
    drawFins(g);

    cards.forEach((card, i) => {
      const bulge = 1 + swell * (1.05 + 0.35 * Math.sin(i * 2.1 + time * 26));
      g.save();
      g.translate(tremble(i), -STAGE_H * (i + 0.5));
      g.scale(bulge, 1 + swell * 0.3);
      drawStage(g, card, { burning: lit != null && i <= lit, now: i === lit, selected: selected === i, time });
      g.restore();
    });
    if (swell > 0.04) {
      // white-hot cracks where the stages meet
      g.strokeStyle = P.white;
      for (let i = 0; i <= n; i++) {
        const y = -STAGE_H * i;
        g.lineWidth = 3 + swell * 34;
        g.beginPath();
        g.moveTo(-STAGE_W * 0.5 * wide, y);
        for (let q = 1; q < 7; q++) g.lineTo(-STAGE_W * 0.5 * wide + (STAGE_W * wide * q) / 6, y + (q % 2 ? 9 : -9) * wide);
        g.stroke();
      }
    }

    // Arms go behind the head.
    const headY = top - HEAD_H / 2;
    hands.forEach(([x, y, angle], i) => {
      const side = i ? 1 : -1;
      g.beginPath();
      g.moveTo(side * (STAGE_W / 2 - 4) * wide, headY + 26);
      g.quadraticCurveTo(side * Math.max(Math.abs(x), 96) * 1.14, headY + 26 + (y > 0 ? -8 : 46), x, headY + y);
      g.strokeStyle = P.cream;
      g.lineWidth = 14;
      g.stroke();
      g.strokeStyle = P.ink;
      g.lineWidth = 9;
      g.stroke();
      glove(g, x, headY + y, angle, i === 1);
    });

    g.save();
    g.translate(tremble(8), headY);
    g.scale(wide, 1 + swell * 0.5);
    g.fillStyle = P.cream;
    g.fillRect(-STAGE_W / 2, -HEAD_H / 2, STAGE_W, HEAD_H);
    g.fillStyle = P.mustard;
    g.fillRect(-STAGE_W / 2, -HEAD_H / 2, 10, HEAD_H);
    g.fillRect(STAGE_W / 2 - 10, -HEAD_H / 2, 10, HEAD_H);
    g.strokeStyle = P.ink;
    g.lineWidth = 5;
    g.strokeRect(-STAGE_W / 2, -HEAD_H / 2, STAGE_W, HEAD_H);
    g.scale(0.66 * faceSize, 0.66 * faceSize);
    paint(g, face(mood));
    g.restore();

    g.save();
    g.translate(tremble(5), top - HEAD_H - swell * 30 - hatLift);
    g.rotate(hatTilt);
    drawHat(g, 106 * (1 + swell * 0.6), 98);
    g.translate(0, -100);
    g.rotate(time * 1.2);
    for (let i = 0; i < 12; i++) stroke(g, [P.red, P.mustard, P.cream, P.orange][i % 4], i % 3, 0, 0, i * 0.5236, i % 2 ? 24 : 32, 11);
    g.restore();
    g.restore();
  }

  B.art = {
    P, TAU, SUIT_ART, PIP_PATHS, DISPLAY, displayFont, STAGE_W, STAGE_H, HEAD_H,
    seeded, clamp, lerp, easeOut, rgb, newCanvas, ellipse, roundRect, path, paint, svg, brushStroke, stroke, paperSquare, disc,
    face, pattern, stageImage, glove, drawHat, rocket,
  };
})(window.WorkGames);
