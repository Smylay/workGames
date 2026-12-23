// Launch Lab pixel kit: the fixed palette, a 5-row bitmap font and raster helpers for drawing
// into the game's 320 × 180 buffer. Everything here writes whole pixels in palette colours only,
// so the picture stays crisp when the buffer is scaled up without smoothing.
(function () {
  const PAL = {
    // Sky, from the horizon up to space.
    peach: '#ffc977', coral: '#f2785c', mauve: '#9a4a74', purple: '#4a2f6b', blue: '#1c2550', navy2: '#121a3e', deep: '#0a0d26', night: '#05060f',
    // Backdrop layers.
    rose: '#b05f72', haze: '#e8a07a', sil: '#5b2b4c', dusk: '#3d1d3d', glow: '#ffd27a', cream: '#ffe9b0',
    // Clouds by height: warm, dusky, cold.
    cloudA: '#ffb38a', cloudB: '#c0607a', cloudC: '#e0a0b8', cloudD: '#7a4a7a', cloudE: '#8a8ab8', cloudF: '#3a3a6a',
    // Ground.
    light: '#fff0dc', concrete: '#cdb8a2', joint: '#a8927e', hazard: '#ffcc33', black: '#1e1a1a', dirt: '#6a3b2c', dirt2: '#4a2232', dirt3: '#2a1520', clay: '#8a5a3a', mud: '#7a4a2a', mudlight: '#b07a4a',
    // Objects and effects.
    ink: '#1e0f1f', plum: '#4a2240', snow: '#fff6dc', mist: '#c9ccd6', slate: '#6b6f80', navy: '#26344f', wine: '#c8323c', pink: '#ff6fa5', orange: '#ff9a3c', sand: '#ffd23f', amber: '#e0a018',
    lime: '#6dff96', leaf: '#2e9e5b', sky: '#38a8d8', ice: '#9ff0ff', violet: '#b07cff', grape: '#6a3fb0',
  };
  const COLORS = [...new Set(Object.values(PAL))];
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const nearCache = new Map();
  /** The palette colour closest to any #rrggbb colour (so old effect colours map into the palette). */
  function nearest(hex) {
    if (nearCache.has(hex)) return nearCache.get(hex);
    let best = PAL.snow;
    if (/^#[0-9a-f]{6}$/i.test(hex)) {
      const [r, g, b] = rgb(hex);
      let bestD = Infinity;
      for (const c of COLORS) {
        const [r2, g2, b2] = rgb(c);
        const d = (r - r2) ** 2 * 0.3 + (g - g2) ** 2 * 0.59 + (b - b2) ** 2 * 0.11;
        if (d < bestD) (bestD = d), (best = c);
      }
    }
    nearCache.set(hex, best);
    return best;
  }

  // 4 × 4 ordered dither: a pixel takes the next colour when its share passes the threshold.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const threshold = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

  // ------------------------------------------------------------------ font (caps only)
  // Each glyph is five rows; # is ink. Three cells wide, except M, N and W, which need more room to
  // read as capitals.
  const GLYPHS = {
    A: '.#.|#.#|###|#.#|#.#',
    B: '##.|#.#|##.|#.#|##.',
    C: '.##|#..|#..|#..|.##',
    D: '##.|#.#|#.#|#.#|##.',
    E: '###|#..|##.|#..|###',
    F: '###|#..|##.|#..|#..',
    G: '.##|#..|#.#|#.#|.##',
    H: '#.#|#.#|###|#.#|#.#',
    I: '###|.#.|.#.|.#.|###',
    J: '..#|..#|..#|#.#|.#.',
    K: '#.#|#.#|##.|#.#|#.#',
    L: '#..|#..|#..|#..|###',
    M: '#...#|##.##|#.#.#|#...#|#...#',
    N: '#..#|##.#|#.##|#..#|#..#',
    O: '.#.|#.#|#.#|#.#|.#.',
    P: '##.|#.#|##.|#..|#..',
    Q: '.#.|#.#|#.#|##.|.##',
    R: '##.|#.#|##.|#.#|#.#',
    S: '.##|#..|.#.|..#|##.',
    T: '###|.#.|.#.|.#.|.#.',
    U: '#.#|#.#|#.#|#.#|###',
    V: '#.#|#.#|#.#|#.#|.#.',
    W: '#...#|#...#|#.#.#|##.##|#...#',
    X: '#.#|#.#|.#.|#.#|#.#',
    Y: '#.#|#.#|.#.|.#.|.#.',
    Z: '###|..#|.#.|#..|###',
    0: '###|#.#|#.#|#.#|###',
    1: '.#.|##.|.#.|.#.|###',
    2: '##.|..#|.#.|#..|###',
    3: '##.|..#|.#.|..#|##.',
    4: '#.#|#.#|###|..#|..#',
    5: '###|#..|##.|..#|##.',
    6: '.##|#..|###|#.#|###',
    7: '###|..#|.#.|.#.|.#.',
    8: '###|#.#|###|#.#|###',
    9: '###|#.#|###|..#|##.',
    '!': '.#.|.#.|.#.|...|.#.',
    '.': '...|...|...|...|.#.',
    ',': '...|...|...|.#.|#..',
    ':': '...|.#.|...|.#.|...',
    '/': '..#|..#|.#.|#..|#..',
    '$': '.##|##.|.#.|.##|##.',
    '%': '#.#|..#|.#.|#..|#.#',
    '-': '...|...|###|...|...',
    '+': '...|.#.|###|.#.|...',
    '×': '...|#.#|.#.|#.#|...',
    '°': '##.|##.|...|...|...',
    '?': '##.|..#|.#.|...|.#.',
    '(': '.#.|#..|#..|#..|.#.',
    ')': '.#.|..#|..#|..#|.#.',
    "'": '.#.|.#.|...|...|...',
    '→': '...|..#|###|..#|...',
    '↑': '.#.|###|.#.|.#.|.#.',
  };
  for (const k of Object.keys(GLYPHS)) GLYPHS[k] = GLYPHS[k].split('|');
  const glyphWidth = (ch) => (GLYPHS[ch] ? GLYPHS[ch][0].length : 3);

  const textWidth = (str, scale = 1) => {
    let w = -1;
    for (const ch of String(str).toUpperCase()) w += glyphWidth(ch) + 1;
    return Math.max(0, w) * scale;
  };

  /** Draw text; returns its width. align: left | center | right. outline draws a 1-px ring first. */
  function text(b, str, x, y, color, { scale = 1, align = 'left', outline = null } = {}) {
    str = String(str).toUpperCase();
    const w = textWidth(str, scale);
    let x0 = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);
    const y0 = Math.round(y);
    const pass = (col, ox, oy) => {
      b.fillStyle = col;
      let gx = x0 + ox;
      for (const ch of str) {
        const rows = GLYPHS[ch];
        if (rows) for (let j = 0; j < 5; j++) for (let i = 0; i < rows[j].length; i++) if (rows[j][i] === '#') b.fillRect(gx + i * scale, y0 + j * scale + oy, scale, scale);
        gx += (glyphWidth(ch) + 1) * scale;
      }
    };
    if (outline) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) pass(outline, ox, oy);
    pass(color, 0, 0);
    return w;
  }

  // ------------------------------------------------------------------ shapes
  function rect(b, x, y, w, h, col) {
    b.fillStyle = col;
    b.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function ellipse(b, cx, cy, rx, ry, col) {
    b.fillStyle = col;
    cx = Math.round(cx);
    cy = Math.round(cy);
    if (rx < 0.5 || ry < 0.5) return b.fillRect(cx, cy, 1, 1);
    for (let y = -Math.floor(ry); y <= Math.floor(ry); y++) {
      const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
      b.fillRect(cx - w, cy + y, w * 2 + 1, 1);
    }
  }
  const disc = (b, cx, cy, r, col) => ellipse(b, cx, cy, r, r, col);
  /** Ellipse outline, one pixel thick. `skip(i)` can leave gaps for dashes. */
  function ring(b, cx, cy, rx, ry, col, skip = null) {
    b.fillStyle = col;
    const n = Math.max(12, Math.round((rx + ry) * 3));
    let lx = null;
    let ly = null;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * rx);
      const y = Math.round(cy + Math.sin(a) * ry);
      if ((x === lx && y === ly) || (skip && skip(i, n))) continue;
      b.fillRect(x, y, 1, 1);
      lx = x;
      ly = y;
    }
  }
  /** Straight line; with `every` > 1 only every n-th pixel is drawn (dotted). */
  function line(b, x0, y0, x1, y1, col, every = 1, phase = 0) {
    b.fillStyle = col;
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let i = 0; i < 2000; i++) {
      if ((i + phase) % every === 0) b.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) (err += dy), (x0 += sx);
      if (e2 <= dx) (err += dx), (y0 += sy);
    }
  }

  /**
   * Draw a shape turned by `angle` (radians, anticlockwise on screen) about (cx, cy). `shape(u, v)`
   * is asked for every pixel within `r` with u, v in the shape's own upright frame (v down) and
   * returns a colour or nothing. This keeps rotated pixel art clean at any angle.
   */
  function rasterRot(b, cx, cy, r, angle, shape) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    let last = null;
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const u = x * cos - y * sin;
      const v = x * sin + y * cos;
      const col = shape(u, v);
      if (!col) continue;
      if (col !== last) b.fillStyle = last = col;
      b.fillRect(x0 + x, y0 + y, 1, 1);
    }
  }
  /** Disc where only part of the pixels are set (ordered dither): `amount` 1 is solid, 0 is empty. */
  function ditherDisc(b, cx, cy, r, col, amount) {
    b.fillStyle = col;
    cx = Math.round(cx);
    cy = Math.round(cy);
    const rr = Math.max(0.5, r);
    for (let y = -Math.floor(rr); y <= Math.floor(rr); y++) {
      const w = Math.round(Math.sqrt(Math.max(0, rr * rr - y * y)));
      for (let x = -w; x <= w; x++) if (threshold(cx + x, cy + y) < amount) b.fillRect(cx + x, cy + y, 1, 1);
    }
  }
  /** Distance from point (px, py) to the segment (ax, ay)–(bx, by). */
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }

  WorkGames.launchLabPixels = { PAL, COLORS, nearest, threshold, text, textWidth, rect, ellipse, disc, ring, line, rasterRot, ditherDisc, segDist };
})();
