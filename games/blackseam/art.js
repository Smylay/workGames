// Blackseam art, part 1: the palette, light tables, a tiny indexed "painter", noise, wall and floor
// textures and the 5x7 font. Everything is drawn in code at load time (no image files), as arrays of
// palette indices, the way a 90s shooter stores its art. Plain script, no DOM needed (so Node can run it).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  // ------------------------------------------------------------------ palette
  // 16 ramps of 16 shades (0 dark .. 15 light). Index = ramp * 16 + shade. Index 0 is "transparent" in sprites.
  // Ramps 12-15 are emissive: they stay bright in the dark (lamps, fire, eyes).
  const R = { stone: 0, earth: 1, rust: 2, blood: 3, flesh: 4, moss: 5, teal: 6, steel: 7, violet: 8, gold: 9, skin: 10, bone: 11, fire: 12, acid: 13, ice: 14, white: 15 };
  const RAMP_STOPS = [
    [[0, '#050507'], [0.35, '#2c2d36'], [0.7, '#7a7b86'], [1, '#e6e4e8']], // stone
    [[0, '#080503'], [0.35, '#33210f'], [0.7, '#8a5f33'], [1, '#e2bf8c']], // earth, wood
    [[0, '#0d0402'], [0.35, '#4a1c0c'], [0.7, '#b0561f'], [1, '#f4b070']], // rust
    [[0, '#0a0102'], [0.35, '#4a0810'], [0.7, '#b01a20'], [1, '#ff7a6e']], // blood
    [[0, '#0c0508'], [0.35, '#4a2530'], [0.7, '#a85c66'], [1, '#f0b8b0']], // flesh
    [[0, '#040703'], [0.35, '#1c3012'], [0.7, '#4f8a2c'], [1, '#b8e87a']], // moss
    [[0, '#020708'], [0.35, '#0c3a40'], [0.7, '#25908f'], [1, '#8af0e0']], // teal
    [[0, '#04060a'], [0.35, '#1a2638'], [0.7, '#4f6c92'], [1, '#c0d4ee']], // steel
    [[0, '#06030a'], [0.35, '#2a1646'], [0.7, '#7a4aa8'], [1, '#d6b0f6']], // violet
    [[0, '#0a0702'], [0.35, '#4a3a08'], [0.7, '#c99a1c'], [1, '#fff0a0']], // gold
    [[0, '#0a0504'], [0.35, '#4a2a22'], [0.7, '#b87a62'], [1, '#f6d0b4']], // skin
    [[0, '#080705'], [0.35, '#3a362c'], [0.7, '#9a9484'], [1, '#eee8d4']], // bone, concrete
    [[0, '#3a0804'], [0.35, '#c02808'], [0.7, '#ff8a1a'], [1, '#fff2a8']], // fire
    [[0, '#0a2a06'], [0.35, '#2a8a10'], [0.7, '#8aea2a'], [1, '#f2ffb0']], // acid
    [[0, '#04283a'], [0.35, '#1a88b8'], [0.7, '#6ae0f4'], [1, '#e8ffff']], // ice
    [[0, '#403830'], [0.35, '#a8a090'], [0.7, '#e8e2d0'], [1, '#ffffff']], // white-hot
  ];
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const PAL = new Uint8Array(256 * 3);
  RAMP_STOPS.forEach((stops, r) => {
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      let k = 0;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const [p0, c0] = stops[k];
      const [p1, c1] = stops[k + 1];
      const u = Math.min(1, Math.max(0, (t - p0) / (p1 - p0)));
      const a = hex(c0);
      const b = hex(c1);
      for (let ch = 0; ch < 3; ch++) PAL[(r * 16 + i) * 3 + ch] = Math.round(a[ch] + (b[ch] - a[ch]) * u);
    }
  });
  const c = (ramp, shade) => ramp * 16 + Math.max(0, Math.min(15, shade | 0));
  const EMISSIVE_FROM = 12 * 16;

  // Light tables: COLORMAPS[tint][light][paletteIndex] = 0xAABBGGRR. Light 0 is full bright, 31 is nearly black.
  // Tints are whole-screen palette shifts: 1-5 red (taking damage), 6-8 gold (picking something up).
  const LIGHTS = 32;
  const TINTS = 9;
  function buildColormaps() {
    const maps = [];
    for (let tint = 0; tint < TINTS; tint++) {
      const rows = [];
      for (let L = 0; L < LIGHTS; L++) {
        const row = new Uint32Array(256);
        const f = Math.max(0.035, Math.pow(1 - L / (LIGHTS - 1), 1.3));
        for (let i = 1; i < 256; i++) {
          const k = i >= EMISSIVE_FROM ? 0.6 + 0.4 * f : f;
          let r = PAL[i * 3] * k + (1 - k) * 3;
          let g = PAL[i * 3 + 1] * k + (1 - k) * 3;
          let b = PAL[i * 3 + 2] * k + (1 - k) * 8;
          if (tint >= 1 && tint <= 5) {
            const a = tint * 0.11;
            r += (255 - r) * a * 0.85;
            g *= 1 - a * 1.1;
            b *= 1 - a * 1.1;
          } else if (tint >= 6) {
            const a = (tint - 5) * 0.12;
            r += (255 - r) * a;
            g += (215 - g) * a * 0.9;
            b *= 1 - a * 0.7;
          }
          row[i] = 0xff000000 | (Math.min(255, b | 0) << 16) | (Math.min(255, g | 0) << 8) | Math.min(255, r | 0);
        }
        row[0] = 0xff000000;
        rows.push(row);
      }
      maps.push(rows);
    }
    return maps;
  }

  // ------------------------------------------------------------------ noise (periodic over a 64 px tile)
  function hash(x, y, s) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const mod = (a, n) => ((a % n) + n) % n;
  /** Smooth value noise, lattice cell cx by cy pixels (both divide 64 so it tiles). 0..1 */
  function vnoise(x, y, cx, cy, seed) {
    const nx = 64 / cx;
    const ny = 64 / cy;
    const gx = x / cx;
    const gy = y / cy;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(mod(x0, nx), mod(y0, ny), seed);
    const b = hash(mod(x0 + 1, nx), mod(y0, ny), seed);
    const cc = hash(mod(x0, nx), mod(y0 + 1, ny), seed);
    const d = hash(mod(x0 + 1, nx), mod(y0 + 1, ny), seed);
    return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
  }
  function fbm(x, y, seed, base = 16) {
    return vnoise(x, y, base, base, seed) * 0.5 + vnoise(x, y, base / 2, base / 2, seed + 1) * 0.3 + vnoise(x, y, base / 4, base / 4, seed + 2) * 0.2;
  }
  /** Thin bright lines where the noise crosses 0.5: cracks, veins. 0..1 (1 on the line). */
  function ridge(x, y, seed, base = 16) {
    return 1 - Math.abs(fbm(x, y, seed, base) - 0.5) * 2;
  }
  const shade = (t) => Math.max(0, Math.min(15, Math.round(t * 15)));

  // ------------------------------------------------------------------ the painter
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const LIGHT = (() => {
    const v = [-0.5, -0.7, 0.55];
    const m = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / m, v[1] / m, v[2] / m];
  })();

  class Paint {
    constructor(w, h) {
      this.w = w;
      this.h = h;
      this.d = new Uint8Array(w * h);
    }
    px(x, y, col) {
      x |= 0;
      y |= 0;
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = col;
    }
    get(x, y) {
      x |= 0;
      y |= 0;
      return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : 0;
    }
    rect(x, y, w, h, col) {
      for (let j = Math.max(0, y | 0); j < Math.min(this.h, (y + h) | 0); j++) for (let i = Math.max(0, x | 0); i < Math.min(this.w, (x + w) | 0); i++) this.d[j * this.w + i] = col;
    }
    line(x0, y0, x1, y1, col, thick = 1) {
      const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1;
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const y = y0 + ((y1 - y0) * i) / n;
        if (thick <= 1) this.px(x, y, col);
        else this.rect(x - thick / 2, y - thick / 2, thick, thick, col);
      }
    }
    /**
     * Paint a shape with 3D-looking shading. inside(x, y) says whether a pixel centre is in the shape; box is
     * [x0, y0, x1, y1]. The shape is "inflated": height rises over `bevel` pixels from its edge, then the
     * normal is lit from the top left and mapped onto `ramp` with ordered dithering.
     * o: bevel (default 4), base (mid shade, default 8), gain (contrast, default 14), outline (palette index
     * for an inner edge line), flat (skip lighting, use `flat` shade).
     */
    part(inside, box, ramp, o = {}) {
      const x0 = Math.max(0, Math.floor(box[0]));
      const y0 = Math.max(0, Math.floor(box[1]));
      const x1 = Math.min(this.w - 1, Math.ceil(box[2]));
      const y1 = Math.min(this.h - 1, Math.ceil(box[3]));
      const bw = x1 - x0 + 3;
      const bh = y1 - y0 + 3;
      if (bw < 3 || bh < 3) return;
      const dist = new Float32Array(bw * bh);
      const BIG = 1e3;
      let any = false;
      for (let y = 0; y < bh - 2; y++) {
        for (let x = 0; x < bw - 2; x++) {
          if (inside(x0 + x + 0.5, y0 + y + 0.5)) {
            dist[(y + 1) * bw + x + 1] = BIG;
            any = true;
          }
        }
      }
      if (!any) return;
      for (let y = 1; y < bh - 1; y++) {
        for (let x = 1; x < bw - 1; x++) {
          const i = y * bw + x;
          if (dist[i] === 0) continue;
          dist[i] = Math.min(dist[i], dist[i - 1] + 1, dist[i - bw] + 1, dist[i - bw - 1] + 1.41, dist[i - bw + 1] + 1.41);
        }
      }
      for (let y = bh - 2; y >= 1; y--) {
        for (let x = bw - 2; x >= 1; x--) {
          const i = y * bw + x;
          if (dist[i] === 0) continue;
          dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + bw] + 1, dist[i + bw + 1] + 1.41, dist[i + bw - 1] + 1.41);
        }
      }
      const bevel = o.bevel === undefined ? 4 : o.bevel;
      const base = o.base === undefined ? 8 : o.base;
      const gain = o.gain === undefined ? 14 : o.gain;
      const hgt = (i) => (dist[i] === 0 ? 0 : bevel <= 0 ? 1 : Math.sin((Math.min(dist[i], bevel) / bevel) * (Math.PI / 2)));
      for (let y = 1; y < bh - 1; y++) {
        for (let x = 1; x < bw - 1; x++) {
          const i = y * bw + x;
          if (dist[i] === 0) continue;
          const wx = x0 + x - 1;
          const wy = y0 + y - 1;
          let s;
          if (o.flat !== undefined) s = o.flat;
          else {
            const dx = (hgt(i + 1) - hgt(i - 1)) * 0.5;
            const dy = (hgt(i + bw) - hgt(i - bw)) * 0.5;
            const k = Math.max(1, bevel) * 1.1;
            const nx = -dx * k;
            const ny = -dy * k;
            const inv = 1 / Math.hypot(nx, ny, 1);
            const lum = (nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) * inv;
            s = base + (lum - LIGHT[2]) * gain + (o.lift || 0);
          }
          const dith = (BAYER[(wy & 3) * 4 + (wx & 3)] + 0.5) / 16 - 0.5;
          let sh = Math.round(s + dith * (o.dither === undefined ? 0.9 : o.dither));
          if (dist[i] <= 1.01 && o.outline !== undefined) {
            this.px(wx, wy, o.outline);
            continue;
          }
          sh = Math.max(0, Math.min(15, sh));
          this.px(wx, wy, ramp * 16 + sh);
        }
      }
    }
    /** Outer outline: every transparent pixel touching an opaque one becomes `col`. */
    outline(col) {
      const src = this.d.slice();
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          if (src[y * this.w + x] !== 0) continue;
          if ((x > 0 && src[y * this.w + x - 1]) || (x < this.w - 1 && src[y * this.w + x + 1]) || (y > 0 && src[(y - 1) * this.w + x]) || (y < this.h - 1 && src[(y + 1) * this.w + x])) this.d[y * this.w + x] = col;
        }
      }
    }
    /** Copy another painter on top (index 0 is see-through). */
    blit(src, x, y, flipX = false) {
      for (let j = 0; j < src.h; j++) {
        for (let i = 0; i < src.w; i++) {
          const v = src.d[j * src.w + (flipX ? src.w - 1 - i : i)];
          if (v) this.px(x + i, y + j, v);
        }
      }
    }
    /** Rotate by `ang` radians about (px, py), scale (sx, sy) about the same point: returns a new Paint. */
    transformed(ang, px, py, sx = 1, sy = 1, dx = 0, dy = 0) {
      const out = new Paint(this.w, this.h);
      const cs = Math.cos(-ang);
      const sn = Math.sin(-ang);
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const ux = (x - dx - px) / sx;
          const uy = (y - dy - py) / sy;
          const sxp = ux * cs - uy * sn + px;
          const syp = ux * sn + uy * cs + py;
          const v = this.get(Math.floor(sxp), Math.floor(syp));
          if (v) out.d[y * out.w + x] = v;
        }
      }
      return out;
    }
  }

  // Mask builders for Paint.part: each returns { f, box }
  const M = {
    ell: (cx, cy, rx, ry) => ({ f: (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, box: [cx - rx, cy - ry, cx + rx, cy + ry] }),
    rect: (x, y, w, h) => ({ f: (px, py) => px >= x && px <= x + w && py >= y && py <= y + h, box: [x, y, x + w, y + h] }),
    /** A tapered capsule from (x0,y0) radius r0 to (x1,y1) radius r1. */
    cap: (x0, y0, x1, y1, r0, r1) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len2 = dx * dx + dy * dy || 1;
      const m = Math.max(r0, r1);
      return {
        f: (x, y) => {
          const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
          const r = r0 + (r1 - r0) * t;
          return Math.hypot(x - (x0 + dx * t), y - (y0 + dy * t)) <= r;
        },
        box: [Math.min(x0, x1) - m, Math.min(y0, y1) - m, Math.max(x0, x1) + m, Math.max(y0, y1) + m],
      };
    },
    /** Polygon from a flat [x, y, x, y, ...] list. */
    poly: (pts) => {
      const n = pts.length / 2;
      let minx = 1e9;
      let miny = 1e9;
      let maxx = -1e9;
      let maxy = -1e9;
      for (let i = 0; i < n; i++) {
        minx = Math.min(minx, pts[i * 2]);
        maxx = Math.max(maxx, pts[i * 2]);
        miny = Math.min(miny, pts[i * 2 + 1]);
        maxy = Math.max(maxy, pts[i * 2 + 1]);
      }
      return {
        f: (x, y) => {
          let inside = false;
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = pts[i * 2];
            const yi = pts[i * 2 + 1];
            const xj = pts[j * 2];
            const yj = pts[j * 2 + 1];
            if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
          }
          return inside;
        },
        box: [minx, miny, maxx, maxy],
      };
    },
    /** Shape from two others: a OR b. */
    or: (a, b) => ({ f: (x, y) => a.f(x, y) || b.f(x, y), box: [Math.min(a.box[0], b.box[0]), Math.min(a.box[1], b.box[1]), Math.max(a.box[2], b.box[2]), Math.max(a.box[3], b.box[3])] }),
    /** a AND NOT b. */
    not: (a, b) => ({ f: (x, y) => a.f(x, y) && !b.f(x, y), box: a.box }),
  };
  Paint.prototype.shape = function (m, ramp, o) {
    this.part(m.f, m.box, ramp, o);
  };

  // ------------------------------------------------------------------ the 5x7 font (column bytes, bit 0 = top row)
  const FONT_5X7 = {
    ' ': [0, 0, 0, 0, 0], '!': [0, 0, 0x5f, 0, 0], '"': [0, 7, 0, 7, 0], '%': [0x23, 0x13, 8, 0x64, 0x62], "'": [0, 5, 3, 0, 0],
    '(': [0, 0x1c, 0x22, 0x41, 0], ')': [0, 0x41, 0x22, 0x1c, 0], '*': [0x14, 8, 0x3e, 8, 0x14], '+': [8, 8, 0x3e, 8, 8], ',': [0, 0x50, 0x30, 0, 0],
    '-': [8, 8, 8, 8, 8], '.': [0, 0x60, 0x60, 0, 0], '/': [0x20, 0x10, 8, 4, 2],
    0: [0x3e, 0x51, 0x49, 0x45, 0x3e], 1: [0, 0x42, 0x7f, 0x40, 0], 2: [0x42, 0x61, 0x51, 0x49, 0x46], 3: [0x21, 0x41, 0x45, 0x4b, 0x31], 4: [0x18, 0x14, 0x12, 0x7f, 0x10],
    5: [0x27, 0x45, 0x45, 0x45, 0x39], 6: [0x3c, 0x4a, 0x49, 0x49, 0x30], 7: [1, 0x71, 9, 5, 3], 8: [0x36, 0x49, 0x49, 0x49, 0x36], 9: [6, 0x49, 0x49, 0x29, 0x1e],
    ':': [0, 0x36, 0x36, 0, 0], '<': [8, 0x14, 0x22, 0x41, 0], '=': [0x14, 0x14, 0x14, 0x14, 0x14], '>': [0, 0x41, 0x22, 0x14, 8], '?': [2, 1, 0x51, 9, 6],
    A: [0x7e, 0x11, 0x11, 0x11, 0x7e], B: [0x7f, 0x49, 0x49, 0x49, 0x36], C: [0x3e, 0x41, 0x41, 0x41, 0x22], D: [0x7f, 0x41, 0x41, 0x22, 0x1c], E: [0x7f, 0x49, 0x49, 0x49, 0x41],
    F: [0x7f, 9, 9, 9, 1], G: [0x3e, 0x41, 0x49, 0x49, 0x7a], H: [0x7f, 8, 8, 8, 0x7f], I: [0, 0x41, 0x7f, 0x41, 0], J: [0x20, 0x40, 0x41, 0x3f, 1],
    K: [0x7f, 8, 0x14, 0x22, 0x41], L: [0x7f, 0x40, 0x40, 0x40, 0x40], M: [0x7f, 2, 0x0c, 2, 0x7f], N: [0x7f, 4, 8, 0x10, 0x7f], O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
    P: [0x7f, 9, 9, 9, 6], Q: [0x3e, 0x41, 0x51, 0x21, 0x5e], R: [0x7f, 9, 0x19, 0x29, 0x46], S: [0x46, 0x49, 0x49, 0x49, 0x31], T: [1, 1, 0x7f, 1, 1],
    U: [0x3f, 0x40, 0x40, 0x40, 0x3f], V: [0x1f, 0x20, 0x40, 0x20, 0x1f], W: [0x3f, 0x40, 0x38, 0x40, 0x3f], X: [0x63, 0x14, 8, 0x14, 0x63], Y: [7, 8, 0x70, 8, 7], Z: [0x61, 0x51, 0x49, 0x45, 0x43],
  };
  /** Width in pixels of `text` at the 5x7 font (6 px per glyph at scale 1, no trailing gap). */
  function textWidth(text, scale = 1) {
    return text.length ? (text.length * 6 - 1) * scale : 0;
  }
  /** Draw text into a Paint (or anything with px()), top-left at (x, y). */
  function drawText(p, text, x, y, col, scale = 1) {
    for (let i = 0; i < text.length; i++) {
      const g = FONT_5X7[text[i].toUpperCase()] || FONT_5X7['?'];
      for (let cx = 0; cx < 5; cx++) {
        for (let cy = 0; cy < 7; cy++) {
          if (g[cx] & (1 << cy)) {
            if (scale === 1) p.px(x + i * 6 + cx, y + cy, col);
            else p.rect(x + (i * 6 + cx) * scale, y + cy * scale, scale, scale, col);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ wall textures (64 x 64)
  function tex(fn) {
    const d = new Uint8Array(4096);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) d[y * 64 + x] = fn(x, y);
    return d;
  }
  const pt = (d, x, y, col) => {
    if (x >= 0 && y >= 0 && x < 64 && y < 64) d[y * 64 + x] = col;
  };
  const rect64 = (d, x, y, w, h, col) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pt(d, i, j, col);
  };
  /** A rounded rivet / bolt head with a highlight. */
  function rivet(d, x, y, ramp = R.steel) {
    pt(d, x, y, c(ramp, 9));
    pt(d, x + 1, y, c(ramp, 6));
    pt(d, x, y + 1, c(ramp, 6));
    pt(d, x + 1, y + 1, c(ramp, 3));
    pt(d, x - 1, y - 1, c(ramp, 2));
    pt(d, x + 2, y + 2, c(ramp, 1));
  }

  function wallRock() {
    return tex((x, y) => {
      const n = fbm(x, y, 1, 16);
      const bump = (fbm(x - 1, y - 1, 1, 16) - fbm(x + 1, y + 1, 1, 16)) * 6;
      let t = 0.26 + n * 0.5 + bump * 0.4;
      if (ridge(x, y, 7, 16) > 0.93) t -= 0.22;
      if (hash(x, y, 9) > 0.985) t += 0.14;
      return c(fbm(x, y, 21, 32) > 0.56 ? R.earth : R.stone, shade(t));
    });
  }
  function wallBrick() {
    return tex((x, y) => {
      const row = y >> 3;
      const off = row & 1 ? 8 : 0;
      const bx = (x + off) & 15;
      const by = y & 7;
      const id = (((x + off) >> 4) & 3) + row * 4;
      if (by === 0 || bx === 0) return c(R.stone, 3);
      let t = 0.3 + hash(id, 0, 3) * 0.28 + (fbm(x, y, 2, 8) - 0.5) * 0.3;
      if (by === 1 || bx === 1) t += 0.13;
      if (by === 7 || bx === 15) t -= 0.12;
      t -= (y / 64) * 0.04 + (fbm(x, y, 5, 32) > 0.62 ? 0.12 : 0);
      return c(R.rust, shade(t));
    });
  }
  function wallTimber() {
    const d = tex((x, y) => {
      const pl = (x >> 4) & 3;
      const px = x & 15;
      if (px === 0) return c(R.earth, 1);
      const grain = vnoise(x, y, 4, 32, 10 + pl) * 0.55 + vnoise(x, y, 2, 16, 20 + pl) * 0.2;
      let t = 0.25 + hash(pl, 1, 5) * 0.14 + grain * 0.5;
      if (px === 1) t += 0.1;
      if (px === 15) t -= 0.1;
      return c(R.earth, shade(t));
    });
    for (const by of [12, 44]) {
      for (let y = by; y < by + 9; y++) {
        for (let x = 0; x < 64; x++) {
          const e = y - by;
          const t = 0.18 + (e === 0 ? 0.2 : e === 8 ? -0.1 : 0.04) + vnoise(x, y, 16, 2, 31) * 0.14;
          d[y * 64 + x] = c(R.earth, shade(t));
        }
      }
      for (const nx of [4, 20, 36, 52]) {
        pt(d, nx, by + 4, c(R.stone, 11));
        pt(d, nx + 1, by + 4, c(R.stone, 6));
        pt(d, nx, by + 5, c(R.stone, 4));
      }
    }
    return d;
  }
  function wallPlate() {
    return tex((x, y) => {
      const ex = Math.min(x & 31, 31 - (x & 31));
      const ey = Math.min(y & 31, 31 - (y & 31));
      const e = Math.min(ex, ey);
      let t = 0.36 + fbm(x, y, 3, 16) * 0.2;
      if (e === 0) t = 0.08;
      else if (e === 1) t += (y & 31) < 16 || (x & 31) < 16 ? 0.16 : -0.1;
      const streak = vnoise(x, y, 8, 32, 5);
      if (streak > 0.64 && (y & 31) > 8) return c(R.rust, shade(0.28 + (streak - 0.64) * 1.3 + fbm(x, y, 6, 8) * 0.15));
      return c(R.steel, shade(t));
    });
    // rivets are added below
  }
  function wallPlateWithRivets() {
    const d = wallPlate();
    for (const px of [0, 32]) for (const py of [0, 32]) for (const [rx, ry] of [[4, 4], [26, 4], [4, 26], [26, 26]]) rivet(d, px + rx, py + ry);
    return d;
  }
  function wallConcrete() {
    const d = tex((x, y) => {
      let t = 0.46 + fbm(x, y, 8, 16) * 0.3 - 0.1;
      if ((x & 31) === 0 || (y & 31) === 0) t = 0.12;
      else if ((x & 31) === 1 || (y & 31) === 1) t += 0.1;
      const stain = vnoise(x, y, 16, 32, 9);
      if (stain > 0.6) t -= (stain - 0.6) * 0.9;
      if (hash(x, y, 4) > 0.99) t -= 0.18;
      return c(R.bone, shade(t));
    });
    for (const [x, y] of [[8, 8], [24, 8], [40, 40], [56, 40]]) rivet(d, x, y, R.stone);
    return d;
  }
  function wallOre() {
    return tex((x, y) => {
      const n = fbm(x, y, 11, 16);
      const bump = (fbm(x - 1, y - 1, 11, 16) - fbm(x + 1, y + 1, 11, 16)) * 6;
      let t = 0.2 + n * 0.45 + bump * 0.35;
      const v = ridge(x, y, 14, 16);
      const v2 = ridge(x, y, 17, 8);
      if (v > 0.93 || v2 > 0.955) return c(R.fire, shade(0.5 + (Math.max(v - 0.93, v2 - 0.955) * 8)));
      if (v > 0.9 || v2 > 0.93) t += 0.2;
      return c(R.stone, shade(t));
    });
  }
  function wallPipes() {
    const d = tex((x, y) => c(R.steel, shade(0.18 + fbm(x, y, 12, 16) * 0.16 + ((x & 15) === 0 ? 0.08 : 0))));
    const pipes = [[5, 11, R.rust], [25, 11, R.steel], [45, 11, R.gold]];
    for (const [y0, h, ramp] of pipes) {
      for (let y = y0; y < y0 + h; y++) {
        const t = Math.sin(((y - y0 + 0.5) / h) * Math.PI);
        for (let x = 0; x < 64; x++) {
          const ring = (x & 31) >= 13 && (x & 31) < 19;
          const tt = (0.16 + t * 0.62) * (ring ? 1.18 : 1) + vnoise(x, y, 8, 4, 41) * 0.06;
          d[y * 64 + x] = c(ramp, shade(tt));
        }
      }
      for (const bx of [13, 45]) {
        rect64(d, bx, y0 - 1, 1, h + 2, c(R.stone, 2));
        rect64(d, bx + 5, y0 - 1, 1, h + 2, c(R.stone, 2));
      }
    }
    for (const [x, y] of [[2, 2], [60, 2], [2, 60], [60, 60]]) rivet(d, x, y);
    return d;
  }
  function wallFlesh() {
    return tex((x, y) => {
      const n = fbm(x, y, 31, 16);
      let t = 0.3 + n * 0.45 + (fbm(x - 1, y - 1, 31, 16) - fbm(x + 1, y + 1, 31, 16)) * 3;
      const v = ridge(x, y, 33, 16);
      if (v > 0.9) t -= 0.28;
      const pit = vnoise(x, y, 8, 8, 35);
      if (pit > 0.82) return pit > 0.9 ? c(R.teal, shade(0.55 + (pit - 0.9) * 4)) : c(R.blood, shade(0.12));
      if (hash(x, y, 37) > 0.992) t += 0.3;
      return c(R.flesh, shade(t));
    });
  }
  function wallHazard() {
    return tex((x, y) => {
      const s = ((x + y) >> 3) & 1;
      let t = s ? 0.72 : 0.08;
      const ex = x & 7;
      if (s && (((x + y) & 7) === 0)) t -= 0.12;
      if (y < 2 || y > 61) t = 0.1;
      return c(s ? R.gold : R.stone, shade(t + fbm(x, y, 3, 8) * 0.08));
    });
  }
  /** A heavy steel door face. accent = the ramp of the lock plate and lamp (null for a plain door). */
  function doorFace(accent, lampRamp) {
    const d = tex((x, y) => {
      let t = 0.4 + fbm(x, y, 41, 16) * 0.16;
      if (x === 31 || x === 32) t = 0.06;
      else if (x === 30 || x === 33) t += x === 30 ? -0.1 : 0.12;
      if ((y & 15) === 0) t = 0.1;
      else if ((y & 15) === 1) t += 0.12;
      if (y >= 54) {
        const s = ((x + y) >> 3) & 1;
        return c(s ? R.gold : R.stone, shade(s ? 0.66 : 0.08));
      }
      if (vnoise(x, y, 8, 32, 43) > 0.8 && y > 30 && y < 53) return c(R.rust, shade(0.2 + (vnoise(x, y, 8, 32, 43) - 0.8) * 1.4 + fbm(x, y, 44, 8) * 0.12));
      return c(R.steel, shade(t));
    });
    for (const [x, y] of [[4, 4], [58, 4], [4, 47], [58, 47]]) rivet(d, x, y);
    if (accent !== null) {
      // lock plate on each leaf with an emissive lamp, and a coloured band across the top
      rect64(d, 6, 8, 52, 5, c(accent, 7));
      rect64(d, 6, 8, 52, 1, c(accent, 11));
      rect64(d, 6, 12, 52, 1, c(accent, 3));
      for (const px of [14, 42]) {
        rect64(d, px, 22, 9, 14, c(R.stone, 2));
        rect64(d, px + 1, 23, 7, 12, c(accent, 5));
        rect64(d, px + 2, 25, 5, 5, c(lampRamp, 12));
        rect64(d, px + 3, 26, 3, 3, c(lampRamp, 15));
        rect64(d, px + 3, 32, 3, 2, c(R.stone, 1));
      }
    } else {
      rect64(d, 10, 8, 10, 3, c(R.fire, 10));
      rect64(d, 44, 8, 10, 3, c(R.fire, 10));
      rect64(d, 10, 11, 10, 1, c(R.fire, 5));
      rect64(d, 44, 11, 10, 1, c(R.fire, 5));
      for (const hx of [24, 40]) {
        rect64(d, hx, 28, 1, 10, c(R.stone, 13));
        rect64(d, hx + 1, 28, 1, 10, c(R.stone, 5));
      }
    }
    return d;
  }
  function wallSwitch(on) {
    const d = tex((x, y) => {
      let t = 0.44 + fbm(x, y, 51, 16) * 0.2;
      if ((x & 63) === 0 || (y & 63) === 0) t = 0.1;
      return c(R.bone, shade(t - 0.08));
    });
    rect64(d, 8, 6, 48, 52, c(R.steel, 3));
    rect64(d, 9, 7, 46, 50, c(R.steel, 6));
    rect64(d, 11, 9, 42, 46, c(R.stone, 3));
    rect64(d, 11, 9, 42, 1, c(R.stone, 1));
    // sign
    rect64(d, 14, 12, 36, 11, c(R.stone, 1));
    rect64(d, 15, 13, 34, 9, c(R.gold, on ? 5 : 9));
    const p = { px: (x, y, col) => pt(d, x, y, col) };
    drawText(p, 'EXIT', 20, 14, c(R.stone, 1));
    // lever slot and handle
    rect64(d, 29, 28, 6, 22, c(R.stone, 1));
    rect64(d, 30, 29, 4, 20, c(R.stone, 5));
    const ly = on ? 40 : 28;
    rect64(d, 30, ly, 4, 9, c(R.rust, 8));
    rect64(d, 30, ly, 1, 9, c(R.rust, 12));
    rect64(d, 28, on ? ly + 7 : ly - 3, 8, 5, c(R.blood, on ? 9 : 11));
    rect64(d, 28, on ? ly + 7 : ly - 3, 8, 1, c(R.blood, 14));
    // lamps
    rect64(d, 17, 29, 7, 7, c(R.stone, 2));
    rect64(d, 18, 30, 5, 5, c(on ? R.stone : R.blood, on ? 3 : 8));
    if (!on) rect64(d, 19, 31, 3, 3, c(R.fire, 12));
    rect64(d, 40, 29, 7, 7, c(R.stone, 2));
    rect64(d, 41, 30, 5, 5, c(on ? R.acid : R.stone, on ? 11 : 3));
    if (on) rect64(d, 42, 31, 3, 3, c(R.acid, 15));
    for (const [x, y] of [[12, 52], [50, 52], [12, 10], [50, 10]]) rivet(d, x, y);
    return d;
  }
  function wallLamp() {
    const d = tex((x, y) => c(R.steel, shade(0.2 + fbm(x, y, 61, 16) * 0.2 + ((y & 31) === 0 ? 0.12 : 0))));
    rect64(d, 14, 8, 36, 48, c(R.stone, 2));
    rect64(d, 16, 10, 32, 44, c(R.white, 8));
    for (let y = 10; y < 54; y++) {
      for (let x = 16; x < 48; x++) {
        const dx = (x - 32) / 16;
        const dy = (y - 32) / 22;
        const t = 1 - Math.min(1, Math.hypot(dx, dy));
        d[y * 64 + x] = c((x + y) & 1 && t < 0.2 ? R.gold : R.white, shade(0.55 + t * 0.55));
      }
    }
    for (let x = 16; x < 48; x += 8) rect64(d, x, 10, 1, 44, c(R.stone, 4));
    for (const [x, y] of [[8, 6], [54, 6], [8, 55], [54, 55]]) rivet(d, x, y);
    return d;
  }

  // ------------------------------------------------------------------ floor and ceiling flats (64 x 64)
  function flatDirt() {
    return tex((x, y) => {
      const t = 0.18 + fbm(x, y, 71, 16) * 0.4 + (hash(x, y, 72) > 0.96 ? 0.12 : 0) - (hash(x, y, 73) > 0.97 ? 0.1 : 0);
      return c(fbm(x, y, 74, 32) > 0.6 ? R.stone : R.earth, shade(t));
    });
  }
  function flatGravel() {
    return tex((x, y) => {
      const cell = vnoise(x, y, 4, 4, 81);
      let t = 0.2 + cell * 0.36 + (fbm(x, y, 82, 16) - 0.5) * 0.2;
      if (hash(x, y, 83) > 0.93) t += 0.14;
      return c(R.stone, shade(t));
    });
  }
  function flatTile() {
    return tex((x, y) => {
      let t = 0.34 + fbm(x, y, 91, 16) * 0.2;
      if ((x & 31) === 0 || (y & 31) === 0) t = 0.08;
      else if ((x & 31) === 1 || (y & 31) === 1) t += 0.12;
      if (hash(x, y, 92) > 0.992) t -= 0.12;
      return c(R.bone, shade(t));
    });
  }
  function flatPlank() {
    return tex((x, y) => {
      const bd = (y >> 3) & 7;
      const by = y & 7;
      if (by === 0) return c(R.earth, 1);
      const joint = ((x + bd * 21) & 63) < 1;
      if (joint) return c(R.earth, 1);
      const grain = vnoise(x, y, 32, 4, 100 + bd);
      return c(R.earth, shade(0.2 + hash(bd, 0, 5) * 0.14 + grain * 0.4 + (by === 1 ? 0.08 : 0)));
    });
  }
  function flatGrate() {
    return tex((x, y) => {
      const gx = x & 7;
      const gy = y & 7;
      if (gx < 2 || gy < 2) return c(R.steel, shade(0.34 + (gx === 0 || gy === 0 ? 0.14 : 0) + fbm(x, y, 111, 8) * 0.12));
      return c(R.stone, shade(0.03 + (hash(x, y, 112) > 0.8 ? 0.05 : 0)));
    });
  }
  function flatSlag(phase) {
    return tex((x, y) => {
      const sx = x + phase * 16;
      const n = fbm(sx, y, 121, 16);
      const crust = vnoise(sx, y, 16, 16, 122);
      const crack = ridge(sx, y, 123, 16);
      let t = 0.35 + n * 0.5;
      if (crust > 0.55 && crack < 0.9) return c(R.stone, shade(0.1 + crust * 0.3));
      return c(R.fire, shade(t + (crack > 0.9 ? 0.2 : 0)));
    });
  }
  function flatSludge(phase) {
    return tex((x, y) => {
      const sx = x + phase * 12;
      const sy = y + phase * 8;
      const n = fbm(sx, sy, 131, 16);
      const bubble = vnoise(sx, sy, 8, 8, 132);
      let t = 0.28 + n * 0.5;
      if (bubble > 0.86) t += 0.3;
      return c(R.acid, shade(t));
    });
  }
  function ceilRock() {
    return tex((x, y) => {
      const n = fbm(x, y, 141, 16);
      const bump = (fbm(x - 1, y - 1, 141, 16) - fbm(x + 1, y + 1, 141, 16)) * 5;
      return c(R.stone, shade(0.1 + n * 0.3 + bump * 0.3));
    });
  }
  function ceilBeams() {
    return tex((x, y) => {
      const beam = (x & 31) < 5 || (y & 31) < 5;
      const edge = (x & 31) === 0 || (y & 31) === 0 || (x & 31) === 4 || (y & 31) === 4;
      if (beam) return c(R.earth, shade(0.14 + vnoise(x, y, 16, 4, 151) * 0.2 + (edge ? -0.06 : 0)));
      return c(R.stone, shade(0.06 + fbm(x, y, 152, 16) * 0.16));
    });
  }
  function ceilPanel() {
    return tex((x, y) => {
      let t = 0.26 + fbm(x, y, 161, 16) * 0.16;
      if ((x & 31) === 0 || (y & 31) === 0) t = 0.06;
      else if ((x & 31) === 1 || (y & 31) === 1) t += 0.1;
      if (x >= 12 && x < 20 && y >= 4 && y < 60 && (y & 31) !== 0) return c(R.white, shade(0.62 + hash(x, y, 162) * 0.1));
      return c(R.bone, shade(t - 0.1));
    });
  }

  // ------------------------------------------------------------------ the builder
  // Wall ids (used by levels): 1 rock, 2 brick, 3 timber, 4 plate, 5 concrete, 6 ore, 7 pipes, 8 flesh, 9 hazard,
  // 10 door, 11 crimson door, 12 cobalt door, 13 brass door, 14 exit switch (off), 15 exit switch (on), 16 lamp.
  const WALL_NAMES = ['', 'rock', 'brick', 'timber', 'plate', 'concrete', 'ore', 'pipes', 'flesh', 'hazard', 'door', 'doorCrimson', 'doorCobalt', 'doorBrass', 'switchOff', 'switchOn', 'lamp'];
  // Flat ids: 1 dirt, 2 gravel, 3 tile, 4 plank, 5 grate, 6 slag (animated), 7 sludge (animated); ceilings 8 rock, 9 beams, 10 panel; 11 = sky.
  const FLAT_NAMES = ['', 'dirt', 'gravel', 'tile', 'plank', 'grate', 'slag', 'sludge', 'ceilRock', 'ceilBeams', 'ceilPanel', 'sky'];

  let built = null;
  function build() {
    if (built) return built;
    const walls = [null, wallRock(), wallBrick(), wallTimber(), wallPlateWithRivets(), wallConcrete(), wallOre(), wallPipes(), wallFlesh(), wallHazard(), doorFace(null, R.fire), doorFace(R.blood, R.blood), doorFace(R.ice, R.ice), doorFace(R.gold, R.gold), wallSwitch(false), wallSwitch(true), wallLamp()];
    const flats = [null, flatDirt(), flatGravel(), flatTile(), flatPlank(), flatGrate(), flatSlag(0), flatSludge(0), ceilRock(), ceilBeams(), ceilPanel(), null];
    const flatFrames = { 6: [flatSlag(0), flatSlag(1), flatSlag(2), flatSlag(3)], 7: [flatSludge(0), flatSludge(1), flatSludge(2), flatSludge(3)] };
    built = { walls, flats, flatFrames, colormaps: buildColormaps(), pal: PAL, sky: null };
    built.sky = makeSky();
    return built;
  }

  /** A 256 x 64 night sky with stars, a few ragged clouds, and a mine headframe silhouette on the horizon. */
  function makeSky() {
    const w = 256;
    const h = 64;
    const p = new Paint(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = y / (h - 1);
        let v = 1 + Math.floor(t * 4) + (fbm(x * 0.25, y, 171, 32) > 0.55 ? 1 : 0);
        p.d[y * w + x] = c(R.violet, v);
      }
    }
    for (let i = 0; i < 90; i++) {
      const x = Math.floor(hash(i, 1, 181) * w);
      const y = Math.floor(hash(i, 2, 181) * h * 0.8);
      p.px(x, y, c(R.white, 9 + Math.floor(hash(i, 3, 181) * 6)));
    }
    // headframe silhouette (two wheels on a lattice tower) and a ridge of hills
    for (let x = 0; x < w; x++) {
      const hill = 52 + Math.round(Math.sin(x * 0.07) * 3 + Math.sin(x * 0.19) * 2);
      for (let y = hill; y < h; y++) p.d[y * w + x] = c(R.stone, 1);
    }
    const tx = 120;
    p.line(tx - 10, 54, tx - 2, 20, c(R.stone, 1), 2);
    p.line(tx + 14, 54, tx + 6, 20, c(R.stone, 1), 2);
    p.line(tx - 2, 20, tx + 6, 20, c(R.stone, 1), 2);
    p.line(tx - 8, 40, tx + 12, 40, c(R.stone, 1), 1);
    p.line(tx - 9, 48, tx + 13, 48, c(R.stone, 1), 1);
    p.line(tx - 8, 40, tx + 12, 48, c(R.stone, 1), 1);
    p.line(tx + 12, 40, tx - 8, 48, c(R.stone, 1), 1);
    p.shape(M.ell(tx + 2, 17, 6, 6), R.stone, { flat: 2, outline: c(R.stone, 1) });
    p.px(tx + 2, 17, c(R.fire, 12));
    return p.d;
  }

  BS.art = { R, c, PAL, LIGHTS, TINTS, EMISSIVE_FROM, Paint, M, hash, fbm, vnoise, ridge, shade, FONT_5X7, drawText, textWidth, build, WALL_NAMES, FLAT_NAMES, tex, rivet, BAYER };
})(window.WorkGames);
