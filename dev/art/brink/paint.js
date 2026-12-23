/*
 * Concept painter for the Swarmbreak / Brinkhold art proposal. Dev only: nothing in the app loads it.
 * Every shape is a "part": a path with a colour, a material and a bevel. Parts go into per-pixel surface buffers (colour, normal,
 * fog, glow), so rock, rooms, people and bugs are all lit by the same lights. A finish then turns the lit picture into paint, ink or pixels.
 */
(() => {
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const P = new Float32Array(65536); { const r = rng(77); for (let i = 0; i < 65536; i++) P[i] = r(); }
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const a = (xi & 255) | ((yi & 255) << 8), b = ((xi + 1) & 255) | ((yi & 255) << 8), c = (xi & 255) | (((yi + 1) & 255) << 8), d = ((xi + 1) & 255) | (((yi + 1) & 255) << 8);
    return P[a] * (1 - u) * (1 - v) + P[b] * u * (1 - v) + P[c] * (1 - u) * v + P[d] * u * v;
  };
  const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += vn(x, y) * a; n += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; } return s / n; };
  const rgb = (h) => { if (typeof h !== 'string') return h; const n = parseInt(h.slice(1), 16); return [Math.pow(((n >> 16) & 255) / 255, 2.2), Math.pow(((n >> 8) & 255) / 255, 2.2), Math.pow((n & 255) / 255, 2.2)]; };
  const mix = (a, b, t) => { a = rgb(a); b = rgb(b); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
  const mul = (a, k) => { a = rgb(a); return [a[0] * k, a[1] * k, a[2] * k]; };

  // ---- shapes: { d: Path2D-drawing function, box }
  const boxOf = (pts, pad = 0) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a - pad, b - pad, c + pad, d + pad]; };
  const poly = (pts) => ({ d: (g) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }, box: boxOf(pts) });
  /** A closed smooth shape through the points. */
  const blob = (pts, k = 1) => ({
    d: (g) => { const n = pts.length; g.beginPath(); g.moveTo(...pts[0]); for (let i = 0; i < n; i++) { const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], d = pts[(i + 2) % n]; const q = k / 6; g.bezierCurveTo(b[0] + (c[0] - a[0]) * q, b[1] + (c[1] - a[1]) * q, c[0] - (d[0] - b[0]) * q, c[1] - (d[1] - b[1]) * q, c[0], c[1]); } g.closePath(); g.fill(); },
    box: boxOf(pts, Math.max(...pts.map((p, i) => Math.hypot(p[0] - pts[(i + 1) % pts.length][0], p[1] - pts[(i + 1) % pts.length][1]))) * 0.2),
  });
  const rect = (x, y, w, h) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  const disc = (x, y, rx, ry = rx, a = 0) => ({ d: (g) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 7); g.fill(); }, box: [x - Math.max(rx, ry), y - Math.max(rx, ry), x + Math.max(rx, ry), y + Math.max(rx, ry)] });
  /** A limb: thick at one end, thinner at the other. */
  const limb = (x1, y1, r1, x2, y2, r2) => ({
    d: (g) => { const a = Math.atan2(y2 - y1, x2 - x1); g.beginPath(); g.arc(x1, y1, r1, a + Math.PI / 2, a - Math.PI / 2); g.arc(x2, y2, r2, a - Math.PI / 2, a + Math.PI / 2); g.closePath(); g.fill(); },
    box: boxOf([[x1 - r1, y1 - r1], [x1 + r1, y1 + r1], [x2 - r2, y2 - r2], [x2 + r2, y2 + r2]]),
  });
  /** An open line through the points; smooth unless told otherwise. */
  const line = (pts, w, o = {}) => ({
    d: (g) => { g.lineWidth = w; g.lineCap = o.cap || 'round'; g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(...pts[0]); if (o.straight || pts.length < 3) for (let i = 1; i < pts.length; i++) g.lineTo(...pts[i]); else for (let i = 0; i < pts.length - 1; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)]; g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); } g.stroke(); },
    box: boxOf(pts, w + 6),
  });
  const text = (s, x, y, px, o = {}) => ({ d: (g) => { g.save(); g.translate(x, y); g.rotate(o.rot || 0); g.scale(o.sx || 1, 1); g.font = `${o.weight || 800} ${px}px ${o.font || 'Inter'}, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore(); }, box: [x - s.length * px * 0.5, y - s.length * px * 0.5 * Math.abs(Math.sin(o.rot || 0)) - px, x + s.length * px * 0.5, y + s.length * px * 0.5 * Math.abs(Math.sin(o.rot || 0)) + px] });
  /** A sagging cable's points. */
  const sag = (x1, y1, x2, y2, s, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [lerp(x1, x2, t), lerp(y1, y2, t) + s * 4 * t * (1 - t)]; });
  /** Roughen a polygon's edges, as if cut by hand. */
  const rough = (pts, amp, step, r) => { const out = []; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let k = 0; k < n; k++) { const t = k / n; out.push([lerp(p[0], q[0], t) + (r() - 0.5) * amp, lerp(p[1], q[1], t) + (r() - 0.5) * amp]); } }); return out; };

  function blurBox(src, w, h, r, tmp) {
    r = Math.max(1, Math.round(r)); const k = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += x < 0 || x >= w ? 0 : src[o + x]; for (let x = 0; x < w; x++) { tmp[o + x] = s * k; s += (x + r + 1 < w ? src[o + x + r + 1] : 0) - (x - r >= 0 ? src[o + x - r] : 0); } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += y < 0 || y >= h ? 0 : tmp[y * w + x]; for (let y = 0; y < h; y++) { src[y * w + x] = s * k; s += (y + r + 1 < h ? tmp[(y + r + 1) * w + x] : 0) - (y - r >= 0 ? tmp[(y - r) * w + x] : 0); } }
  }

  // Nearest and second nearest point of a jittered grid: CE = [d1, d2, id, offset x, offset y]
  const CE = [0, 0, 0, 0, 0];
  const cell = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); let a = 9, b = 9, id = 0, ox = 0, oy = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = xi + i, Y = yi + j, h = ((X * 73 + Y * 179) & 255) | (((Y * 61 + X * 131) & 255) << 8); const dx = x - X - 0.12 - P[h] * 0.76, dy = y - Y - 0.12 - P[(h + 977) & 65535] * 0.76; const d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; id = h; ox = dx; oy = dy; } else if (d < b) b = d; } CE[0] = a; CE[1] = b; CE[2] = id; CE[3] = ox; CE[4] = oy; };

  // ---- materials: how the surface varies. m[0] brightness, m[1] height (px), m[2] rust, m[3] grime
  const M = [1, 0, 0, 0];
  const RUST = rgb('#6b4531'), GRIME = rgb('#1a1613');
  const mats = {
    plain: () => { M[0] = 1; M[1] = 0; M[2] = 0; M[3] = 0; },
    // Cut planes: each cell of a stretched mosaic is one flat facet with its own tilt and tone, split by dark joints.
    rock: (x, y) => {
      const wx = (fbm(x / 80, y / 80, 2) - 0.5) * 34, wy = (fbm(x / 90 + 7, y / 70, 2) - 0.5) * 40; cell((x + wx) / 44, (y + wy) / 92); const i1 = CE[2], jx = CE[3], jy = CE[4], e1 = CE[1] - CE[0]; const t1 = P[i1 & 65535], t2 = P[(i1 * 7 + 13) & 65535], t3 = P[(i1 * 3 + 5) & 65535];
      cell((x + wx * 0.5) / 15 + 40, (y + wy * 0.4) / 30); const i2 = CE[2], e2 = CE[1] - CE[0]; const g = fbm(x / 6, y / 11, 3); const bed = smooth(0.5, 0.62, vn(3, (y + wy) / 46));
      M[0] = 0.6 + t3 * 0.4 + (P[i2 & 65535] - 0.5) * 0.22 + (g - 0.5) * 0.35 - bed * 0.1 - (e1 < 0.05 ? 0.35 * (1 - e1 / 0.05) : 0);
      M[1] = jx * (t1 - 0.5) * 46 + jy * (t2 - 0.35) * 40 + CE[3] * (P[(i2 * 5) & 65535] - 0.5) * 11 + CE[4] * (P[(i2 * 11) & 65535] - 0.5) * 13 + g * 2.2 - (e1 < 0.06 ? 4 * (1 - e1 / 0.06) : 0) - (e2 < 0.06 ? 1.2 * (1 - e2 / 0.06) : 0);
      M[2] = smooth(0.5, 0.75, fbm(x / 130 + 40, y / 70, 3)) * 0.25; M[3] = smooth(0.48, 0.78, fbm(x / 46 + 9, y / 150 + 7, 3)) * 0.65;
    },
    sheet: (x, y, o) => { const p = o.pitch || 5; const st = fbm(x / 3.2, y / 60 + 3, 2); M[0] = 0.72 + 0.5 * fbm(x / 26, y / 22, 3); M[1] = Math.sin((o.across ? y : x) * 6.283 / p) * p * 0.17; M[2] = smooth(0.48, 0.72, st * 0.55 + fbm(x / 30 + 5, y / 24, 3) * 0.55) * 0.55; M[3] = smooth(0.5, 0.75, fbm(x / 5, y / 80 + 11, 2)) * 0.6; },
    metal: (x, y, o) => { const p = o.pitch || 26; const gx = Math.abs(((x / p) % 1 + 1) % 1 - 0.5) * p, gy = Math.abs(((y / (p * 0.8)) % 1 + 1) % 1 - 0.5) * p * 0.8; const e = Math.min(p / 2 - gx, p * 0.4 - gy); M[0] = 0.75 + 0.45 * fbm(x / 18, y / 18, 3); M[1] = e < 0.8 && !o.smooth ? -0.7 : fbm(x / 4, y / 4, 2) * 0.5; M[2] = smooth(0.52, 0.74, fbm(x / 22 + 31, y / 30, 4)) * 0.38; M[3] = smooth(0.5, 0.78, fbm(x / 4, y / 60, 2)) * 0.55; },
    plank: (x, y, o) => { const p = o.pitch || 9; const t = (o.across ? y : x) / p; const i = Math.floor(t), f = t - i; const g = fbm((o.across ? x : y) / 40 + i * 7, (o.across ? y : x) / 2.2, 2); M[0] = 0.62 + P[(i * 37) & 65535] * 0.42 + g * 0.35 - (f < 0.1 ? 0.45 : 0); M[1] = (f < 0.12 ? -1.6 : 0) + g * 1.6; M[2] = 0; M[3] = smooth(0.5, 0.8, fbm(x / 30, y / 30 + 5, 3)) * 0.6; },
    cloth: (x, y, o) => { const f = o.fold || 7; const w = fbm(x / (f * 5), y / (f * 5), 2); const n = Math.abs(vn(x / f + w * 5, y / (f * 5.5) + w * 2) - 0.5) * 2, m = fbm(x / (f * 0.5), y / (f * 1.6), 2); M[0] = 0.62 + 0.3 * n + 0.42 * fbm(x / 14, y / 14, 3); M[1] = Math.sqrt(n) * f * 0.55 + m * f * 0.16; M[2] = 0; M[3] = smooth(0.42, 0.75, fbm(x / 16 + 4, y / 16, 3)) * 0.7; },
    chitin: (x, y, o) => { const p = o.pitch || 10; const w = fbm(x / 30, y / 30, 2) * 6; const rg = Math.abs(((x * 0.35 + y + w) / (p * 0.55)) % 1 - 0.5) * 2; const n = fbm(x / p, y / p, 3); M[0] = 0.6 + 0.6 * n + rg * 0.03; M[1] = n * p * 0.16; M[2] = 0; M[3] = smooth(0.45, 0.75, fbm(x / 18, y / 18 + 8, 3)) * 0.75; },
    concrete: (x, y) => { M[0] = 0.66 + 0.6 * fbm(x / 40, y / 40, 4); M[1] = fbm(x / 8, y / 8, 3) * 2.4; M[2] = smooth(0.6, 0.85, fbm(x / 6, y / 90, 2)) * 0.6; M[3] = smooth(0.48, 0.75, fbm(x / 7 + 3, y / 90, 3)) * 0.65; },
  };

  class Surface {
    constructor(w, h, s) {
      this.w = w; this.h = h; this.s = s; const W = (this.W = Math.round(w * s)), H = (this.H = Math.round(h * s)), N = W * H;
      this.alb = new Float32Array(N * 3); this.em = new Float32Array(N * 3); this.nx = new Float32Array(N); this.ny = new Float32Array(N); this.ao = new Float32Array(N).fill(1); this.fog = new Float32Array(N).fill(1); this.gl = new Float32Array(N); this.cov = new Float32Array(N);
      this.lights = []; this.cv = document.createElement('canvas'); this.g = this.cv.getContext('2d', { willReadFrequently: true }); this.glows = [];
    }
    /** Add a shape. o: col, mat, bevel (world px), fog 0..1, em (glow strength), shade (contact shadow), gloss, round */
    part(sh, o = {}) {
      if (this.T) sh = this.turn(sh);
      const { s, W, H } = this; const bev = Math.max(0.6, (o.bevel ?? 2) * s), shR = Math.max(1, (o.shadeR ?? 5) * s), shade = o.shade ?? 0.45; const pad = Math.ceil((shade ? shR * 2.2 : 0) + bev + 2);
      const x0 = Math.max(0, Math.floor(sh.box[0] * s) - pad), y0 = Math.max(0, Math.floor(sh.box[1] * s) - pad), x1 = Math.min(W, Math.ceil(sh.box[2] * s) + pad), y1 = Math.min(H, Math.ceil(sh.box[3] * s) + pad);
      const w = x1 - x0, h = y1 - y0; if (w < 1 || h < 1) return this;
      if (this.cv.width < w || this.cv.height < h) { this.cv.width = Math.max(w, this.cv.width); this.cv.height = Math.max(h, this.cv.height); }
      const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(s, 0, 0, s, -x0, -y0); g.fillStyle = '#fff'; sh.d(g);
      const D = g.getImageData(0, 0, w, h).data, n = w * h; const a = new Float32Array(n), b = new Float32Array(n), t = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = D[i * 4 + 3] / 255;
      if (shade) { // contact shadow on what lies behind, thrown down and a little to the side
        b.set(a); blurBox(b, w, h, shR, t); blurBox(b, w, h, shR, t); const dx = Math.round(shR * (o.shx ?? 0.25)), dy = Math.round(shR * 0.7);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = x - dx, r = y - dy; if (q < 0 || r < 0 || q >= w || r >= h) continue; const v = b[r * w + q]; if (v > 0.004) this.ao[(y + y0) * W + x + x0] *= 1 - shade * v; }
      }
      b.set(a); blurBox(b, w, h, bev, t); if (!o.hard) blurBox(b, w, h, bev * 0.6, t);
      const hgt = t; const mat = mats[o.mat || 'plain'], mk = (o.rough ?? 1) * s; const col = rgb(o.col || '#888888'), em = o.em ? mul(o.emc || o.col, o.em) : null; const mm = new Float32Array(n * 3);
      const ca = Math.cos(o.rot || 0), sa = Math.sin(o.rot || 0), ox = o.ox ?? 0, oy = o.oy ?? 0;
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        if (a[i] < 0.004) { hgt[i] = 0; continue; }
        const wx = (x + x0) / s + ox, wy = (y + y0) / s + oy; mat(wx * ca + wy * sa, -wx * sa + wy * ca, o);
        const e = clamp((b[i] - 0.5) * 2 + 0.05); hgt[i] = Math.sqrt(1 - (1 - e) * (1 - e)) * bev * (o.round ?? 0.8) + M[1] * mk; mm[i * 3] = M[0]; mm[i * 3 + 1] = M[2] * (o.rust ?? 1); mm[i * 3 + 2] = M[3] * (o.grime ?? 1);
      }
      const fog = o.fog ?? this.F ?? 0;
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        const k = a[i]; if (k < 0.004) continue; const j = (y + y0) * W + x + x0;
        const l = x > 0 && a[i - 1] > 0.3 ? hgt[i - 1] : hgt[i] - bev * 0.4, r = x < w - 1 && a[i + 1] > 0.3 ? hgt[i + 1] : hgt[i] - bev * 0.4, u = y > 0 && a[i - w] > 0.3 ? hgt[i - w] : hgt[i] - bev * 0.4, d = y < h - 1 && a[i + w] > 0.3 ? hgt[i + w] : hgt[i] - bev * 0.4;
        let nx = (l - r) * 0.5, ny = (u - d) * 0.5; const L = 1 / Math.hypot(nx, ny, 1); nx *= L; ny *= L; const q = 1 - k;
        const br = mm[i * 3], ru = mm[i * 3 + 1], gr = mm[i * 3 + 2];
        for (let c = 0; c < 3; c++) { let v = col[c] * br * br; v = v + (RUST[c] * br - v) * ru; v = v + (GRIME[c] - v) * gr * 0.7; this.alb[j * 3 + c] = this.alb[j * 3 + c] * q + v * k; this.em[j * 3 + c] = this.em[j * 3 + c] * q + (em ? em[c] * (0.8 + 0.2 * br) : 0) * k; }
        this.nx[j] = this.nx[j] * q + nx * k; this.ny[j] = this.ny[j] * q + ny * k; this.ao[j] = this.ao[j] * q + (o.ao ?? 1) * k; this.fog[j] = this.fog[j] * q + fog * k; this.gl[j] = this.gl[j] * q + (o.gloss ?? 0.12) * k; this.cov[j] = Math.max(this.cov[j], k);
      }
      return this;
    }
    /** Draw whatever fn draws turned by angle a about (x, y), and / or pushed back into the haze. */
    at(x, y, a, fn, o = {}) { const T = this.T, F = this.F; this.T = a ? { x, y, a, c: Math.cos(a), s: Math.sin(a) } : T; this.F = o.fog ?? F; fn(this); this.T = T; this.F = F; return this; }
    spin(x, y) { const T = this.T; const u = x - T.x, v = y - T.y; return [T.x + u * T.c - v * T.s, T.y + u * T.s + v * T.c]; }
    turn(sh) { const T = this.T, b = sh.box; const p = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => this.spin(x, y)); const X = p.map((q) => q[0]), Y = p.map((q) => q[1]); return { d: (g) => { g.translate(T.x, T.y); g.rotate(T.a); g.translate(-T.x, -T.y); sh.d(g); }, box: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] }; }
    /** Knock a hole right through to the sky. */
    cut(sh) { const { s, W, H } = this; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.setTransform(s, 0, 0, s, 0, 0); g.fillStyle = '#fff'; sh.d(g); const D = g.getImageData(0, 0, W, H).data; for (let i = 0; i < W * H; i++) { const k = 1 - D[i * 4 + 3] / 255; if (k === 1) continue; this.cov[i] *= k; this.ao[i] = this.ao[i] * k + 1 - k; this.fog[i] = this.fog[i] * k + 1 - k; for (let q = 0; q < 3; q++) this.em[i * 3 + q] *= k; } return this; }
    /** A point light in front of the picture; fog says how far back it hangs. */
    light(x, y, r, col, k = 1, o = {}) { if (this.T) [x, y] = this.spin(x, y); if (o.fog === undefined && this.F) o = { ...o, fog: this.F }; this.lights.push({ x, y, r, col: rgb(col), k, z: o.z ?? r * 0.18, fog: o.fog ?? 0 }); if (o.glow !== 0) this.glows.push({ x, y, r: r * (o.glowR ?? 0.35), col: rgb(col), k: k * (o.glow ?? 0.25) * (1 - (o.fog ?? 0)) }); return this; }
    /** Darken an area (inside of a tunnel, under a roof). */
    dark(x, y, w, h, k, soft = 6) { const { s, W, H } = this; for (let j = Math.max(0, (y - soft) * s | 0); j < Math.min(H, (y + h + soft) * s); j++) for (let i = Math.max(0, (x - soft) * s | 0); i < Math.min(W, (x + w + soft) * s); i++) { const X = i / s, Y = j / s; const e = Math.min(X - x, x + w - X, Y - y, y + h - Y); this.ao[j * W + i] *= 1 - k * smooth(-soft, soft, e); } return this; }
    /**
     * Light it. o: sky(x, y) -> linear rgb behind everything; haze(x, y) -> the colour things fade to; key {dir, col}; up / down ambient; rim {dir, col};
     * mist(x, y, fog) -> 0..1 of haze in front.
     */
    render(o) {
      const { W, H, s, alb, em, nx, ny, ao, fog, gl, cov } = this; const out = new Float32Array(W * H * 3); const kd = o.key.dir, kl = 1 / Math.hypot(...kd), K = [kd[0] * kl, kd[1] * kl, kd[2] * kl], kc = rgb(o.key.col).map((v) => v * o.key.k), up = rgb(o.up).map((v) => v * (o.amb ?? 1)), dn = rgb(o.down).map((v) => v * (o.amb ?? 1)), rd = o.rim ? o.rim.dir : null, rc = o.rim ? rgb(o.rim.col).map((v) => v * o.rim.k) : null;
      const lit = new Float32Array(W * H * 3);
      for (let i = 0; i < W * H; i++) { if (!cov[i]) continue; const x = nx[i], y = ny[i], z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); const t = 0.5 - y * 0.5, A = ao[i]; const kk = Math.max(0, x * K[0] + y * K[1] + z * K[2]) * (0.35 + 0.65 * A); let R = 0; if (rd) { const q = Math.max(0, x * rd[0] + y * rd[1]); R = q * q * (0.4 + 0.6 * A); } const hx = K[0], hy = K[1], hz = K[2] + 1, hl = 1 / Math.hypot(hx, hy, hz); const sp = Math.pow(Math.max(0, (x * hx + y * hy + z * hz) * hl), 26) * gl[i] * A; for (let c = 0; c < 3; c++) lit[i * 3 + c] = (dn[c] + (up[c] - dn[c]) * t) * A + kc[c] * (kk + sp * 3) + (rc ? rc[c] * R : 0); }
      for (const L of this.lights) { const x0 = Math.max(0, (L.x - L.r) * s | 0), x1 = Math.min(W, (L.x + L.r) * s), y0 = Math.max(0, (L.y - L.r) * s | 0), y1 = Math.min(H, (L.y + L.r) * s); for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const q = j * W + i; if (!cov[q] && !o.base) continue; const dx = L.x - i / s, dy = L.y - j / s, d2 = (dx * dx + dy * dy) / (L.r * L.r); if (d2 >= 1) continue; const f = 1 - Math.min(1, Math.abs((cov[q] ? fog[q] : 0) - L.fog) * 4); if (f <= 0) continue; const l = 1 / Math.hypot(dx, dy, L.z); const X = nx[q], Y = ny[q], Z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y)); const nl = Math.max(0, (X * dx + Y * dy + Z * L.z) * l + 0.12) * (0.45 + 0.55 * ao[q]); const at = (1 - d2) * (1 - d2) * L.k * f * (nl + Math.pow(Math.max(0, nl), 14) * gl[q] * 2); lit[q * 3] += L.col[0] * at; lit[q * 3 + 1] += L.col[1] * at; lit[q * 3 + 2] += L.col[2] * at; } }
      for (let j = 0, i = 0; j < H; j++) for (let x = 0; x < W; x++, i++) {
        const X = x / s, Y = j / s, c0 = cov[i]; const sky = c0 < 1 ? (o.base ? [o.base[i * 3] * (ao[i] + lit[i * 3]), o.base[i * 3 + 1] * (ao[i] + lit[i * 3 + 1]), o.base[i * 3 + 2] * (ao[i] + lit[i * 3 + 2])] : o.sky(X, Y)) : null, hz = o.haze(X, Y); const F = clamp(fog[i]); const dm = o.dim && c0 ? o.dim(X, Y, F) : 1; const m = o.mist ? clamp(o.mist(X, Y, c0 ? F : 1)) : 0;
        for (let c = 0; c < 3; c++) { let v = c0 ? alb[i * 3 + c] * lit[i * 3 + c] * dm : 0; if (c0) { v = lerp(v, hz[c] * (0.58 + 0.42 * F * F), F) + em[i * 3 + c] * (1 - F * 0.75); } if (sky) v = lerp(sky[c], v, c0); out[i * 3 + c] = lerp(v, hz[c] * 1.08, m); }
      }
      for (const G of this.glows) { const R = G.r * s; const cx = G.x * s, cy = G.y * s; for (let j = Math.max(0, cy - R | 0); j < Math.min(H, cy + R); j++) for (let x = Math.max(0, cx - R | 0); x < Math.min(W, cx + R); x++) { const d = Math.hypot(x - cx, j - cy) / R; if (d >= 1) continue; const a = Math.pow(1 - d, 2.4) * G.k; const i = (j * W + x) * 3; out[i] += G.col[0] * a; out[i + 1] += G.col[1] * a; out[i + 2] += G.col[2] * a; } }
      return out;
    }
  }

  // ---- finishes
  /** Exposure, a gentle shoulder, muted colour, cool shadows and warm lights. Works in place, leaves 0..1 display values. */
  function grade(px, o = {}) { const ex = o.ex ?? 1, sat = o.sat ?? 0.82, sh = rgb(o.shadow || '#20302f'), hi = rgb(o.high || '#fff0dc'); for (let i = 0; i < px.length; i += 3) { let r = px[i] * ex, g = px[i + 1] * ex, b = px[i + 2] * ex; r = (r * (1 + r * 0.12)) / (1 + r); g = (g * (1 + g * 0.12)) / (1 + g); b = (b * (1 + b * 0.12)) / (1 + b); let l = 0.3 * r + 0.55 * g + 0.15 * b; const t = clamp(l * 2.4); r = lerp(l, r, sat); g = lerp(l, g, sat); b = lerp(l, b, sat); const k = (1 - t) * (o.split ?? 0.02); r += sh[0] * k; g += sh[1] * k; b += sh[2] * k; r *= lerp(1, hi[0], t); g *= lerp(1, hi[1], t); b *= lerp(1, hi[2], t); const cu = (v) => { v = Math.pow(clamp(v), 1 / 2.2); return lerp(v, v * v * (3 - 2 * v), o.contrast ?? 0.45); }; px[i] = cu(r); px[i + 1] = cu(g); px[i + 2] = cu(b); } return px; }
  /** Paint: every pixel takes the calmest of its four neighbourhoods, which pulls detail into flat dabs with clean edges. */
  function paint(px, W, H, r, keep = 0.2) {
    const w1 = W + 1; const S = [0, 1, 2, 3].map(() => new Float64Array(w1 * (H + 1)));
    for (let y = 0; y < H; y++) { const a = [0, 0, 0, 0]; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; const R = px[i], G = px[i + 1], B = px[i + 2], L = 0.3 * R + 0.55 * G + 0.15 * B; a[0] += R; a[1] += G; a[2] += B; a[3] += L * L; for (let c = 0; c < 4; c++) S[c][(y + 1) * w1 + x + 1] = S[c][y * w1 + x + 1] + a[c]; } }
    const out = new Float32Array(px.length); const sum = (T, x0, y0, x1, y1) => T[y1 * w1 + x1] - T[y0 * w1 + x1] - T[y1 * w1 + x0] + T[y0 * w1 + x0];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let wr = 0, wg = 0, wb = 0, ws = 0; const rr = r;
      for (let q = 0; q < 4; q++) { const x0 = Math.max(0, q & 1 ? x : x - rr), x1 = Math.min(W, (q & 1 ? x + rr : x) + 1), y0 = Math.max(0, q & 2 ? y : y - rr), y1 = Math.min(H, (q & 2 ? y + rr : y) + 1), n = (x1 - x0) * (y1 - y0); const R = sum(S[0], x0, y0, x1, y1) / n, G = sum(S[1], x0, y0, x1, y1) / n, B = sum(S[2], x0, y0, x1, y1) / n, L = 0.3 * R + 0.55 * G + 0.15 * B; const v = Math.max(0, sum(S[3], x0, y0, x1, y1) / n - L * L); const k = 1 / (1e-6 + Math.pow(v * 900 + 0.02, 4)); wr += R * k; wg += G * k; wb += B * k; ws += k; }
      const i = (y * W + x) * 3; out[i] = lerp(wr / ws, px[i], keep); out[i + 1] = lerp(wg / ws, px[i + 1], keep); out[i + 2] = lerp(wb / ws, px[i + 2], keep);
    }
    return out;
  }
  /** Brush grain: long soft strokes and a little canvas tooth, stronger in the light parts. */
  function tooth(px, W, H, s, k = 0.05, cov, fog) { for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 3) { const X = x / s, Y = y / s; const u = X * 0.93 + Y * 0.36 + fbm(X / 120, Y / 120, 2) * 40, v = Y * 0.93 - X * 0.36 + fbm(X / 210 + 5, Y / 160, 2) * 130; const a = vn(u / 26, v / 3.6) * 0.6 + vn(u / 11 + 9, v / 2 + 5) * 0.4 - 0.5, b = P[((x * 7 + y * 131) ^ (y * 17)) & 65535] - 0.5; const l = px[i + 1]; const d = (a * 0.8 + b * 0.6) * k * (0.3 + l) * (cov ? 0.25 + 0.75 * cov[i / 3] * (1 - Math.min(1, fog[i / 3] * 1.5)) : 1); px[i] += d; px[i + 1] += d; px[i + 2] += d; } return px; }
  /** Ink: flat washes in a few values, dark contour lines where light meets dark, hatching in the shade. */
  function ink(px, W, H, s) {
    const L = new Float32Array(W * H), a = new Float32Array(W * H), b = new Float32Array(W * H), t = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = 0.3 * px[i * 3] + 0.55 * px[i * 3 + 1] + 0.15 * px[i * 3 + 2]; a.set(L); b.set(L); blurBox(a, W, H, 1, t); blurBox(b, W, H, Math.round(2.2 * s), t); const flat = paint(px, W, H, Math.round(3.2 * s), 0); const out = new Float32Array(px.length);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const l0 = 0.3 * flat[i * 3] + 0.55 * flat[i * 3 + 1] + 0.15 * flat[i * 3 + 2]; const n = 6, q = l0 * n, f = Math.floor(q), e = smooth(0.35, 0.65, q - f); const l1 = (f + e) / n + 0.03; const k = l1 / Math.max(0.02, l0); const dg = a[i] - b[i]; let e1 = 1 - smooth(-0.03, -0.008, dg); const X = x / s, Y = y / s; const wob = vn(X / 30, Y / 30) * 6; const ha = Math.abs((((X + Y + wob) / 4.2) % 1) - 0.5) * 2; const hs = l0 < 0.2 ? smooth(0.62, 0.8, ha) * smooth(0.21, 0.09, l0) * 0.55 : 0; const v = (1 - e1 * 0.92) * (1 - hs); for (let c = 0; c < 3; c++) out[i * 3 + c] = clamp(lerp(l1, flat[i * 3 + c] * k, 0.85) * v + 0.045 * (1 - v)); }
    return out;
  }
  /** Pixels: averaged down, dithered to a short ramp per channel, blown up square; soft light stays on top. */
  function pixels(px, W, H, n) { const w = Math.floor(W / n), h = Math.floor(H / n); const out = new Float32Array(px.length); const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; const q = 17; for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) { let r = 0, g = 0, b = 0, c = 0, br = -1, bi = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = x * n + i, Y = y * n + j; if (X >= W || Y >= H) continue; const k = (Y * W + X) * 3; r += px[k]; g += px[k + 1]; b += px[k + 2]; c++; const l = px[k] + px[k + 1] + px[k + 2]; if (l > br) { br = l; bi = k; } } if (!c) continue; r /= c; g /= c; b /= c; r = lerp(r, px[bi], 0.25); g = lerp(g, px[bi + 1], 0.25); b = lerp(b, px[bi + 2], 0.25); const d = (B[(y & 3) * 4 + (x & 3)] / 16 - 0.47) / q; r = Math.round((r + d) * q) / q; g = Math.round((g + d) * q) / q; b = Math.round((b + d) * q) / q; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = x * n + i, Y = y * n + j; if (X >= W || Y >= H) continue; const k = (Y * W + X) * 3; out[k] = r; out[k + 1] = g; out[k + 2] = b; } } return out; }
  function bloom(px, W, H, r, k, th = 0.62) { for (let c = 0; c < 3; c++) { const a = new Float32Array(W * H), t = new Float32Array(W * H); for (let i = 0; i < W * H; i++) a[i] = Math.max(0, px[i * 3 + c] - th); blurBox(a, W, H, r, t); blurBox(a, W, H, r, t); for (let i = 0; i < W * H; i++) px[i * 3 + c] = 1 - (1 - clamp(px[i * 3 + c])) * (1 - clamp(a[i] * k)); } return px; }
  function vignette(px, W, H, k = 0.35) { for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 3) { const d = Math.hypot((x / W - 0.5) * 1.1, (y / H - 0.5) * 1.1); const v = 1 - k * smooth(0.32, 0.8, d); px[i] *= v; px[i + 1] *= v; px[i + 2] *= v; } return px; }
  function toCanvas(px, W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const I = g.createImageData(W, H); for (let i = 0, j = 0; i < W * H; i++, j += 3) { I.data[i * 4] = px[j] * 255; I.data[i * 4 + 1] = px[j + 1] * 255; I.data[i * 4 + 2] = px[j + 2] * 255; I.data[i * 4 + 3] = 255; } g.putImageData(I, 0, 0); return c; }
  /** The house finish, in one of the three hands. */
  function finish(px, S, o = {}) { const { W, H, s } = S; grade(px, o); let p = px; if (o.hand === 'ink') { p = ink(p, W, H, s); } else if (o.hand === 'pixel') { p = pixels(p, W, H, Math.round((o.n || 2.6) * s)); bloom(p, W, H, Math.round(9 * s), 1.3, 0.5); } else { p = paint(p, W, H, Math.max(2, Math.round((o.dab ?? 1.8) * s)), o.keep ?? 0.22); tooth(p, W, H, s, o.tooth ?? 0.04, S.cov, S.fog); bloom(p, W, H, Math.round(8 * s), 0.8, 0.62); } vignette(p, W, H, o.vig ?? 0.3); return toCanvas(p, W, H); }

  window.PAINT = { clamp, lerp, smooth, rng, vn, fbm, rgb, mix, mul, poly, blob, rect, disc, limb, line, text, sag, rough, Surface, finish, grade, paint, tooth, bloom, vignette, toCanvas };
})();
