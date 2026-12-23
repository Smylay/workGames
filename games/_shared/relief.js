// Relief: rock and steel with real height, lit by real light, for Swarmbreak and Brinkhold (design proposal, ?look=relief).
//
// A surface is a set of per-pixel arrays: colour, the way each point faces (its normal), how open it is to the sky, and where
// it is. light() turns them into one lit picture, once, plus four "raking" pictures of the same surface lit from the left,
// right, above and below. While the game runs, flash() mixes those four round a muzzle flash or an explosion, so the rock
// near it lights up on the side that faces it. No WebGL and no per-pixel work per frame: it is all drawImage.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});

  // ---------------------------------------------------------------- noise
  const N = 256;
  const tile = new Float32Array(N * N);
  {
    let s = 987654321;
    for (let i = 0; i < tile.length; i++) {
      s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
      tile[i] = ((s ^ (s >>> 14)) >>> 0) / 4294967296;
    }
  }
  /** Smooth value noise, 0..1. */
  function vn(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255;
    const x1 = (xi + 1) & 255;
    const y0 = (yi & 255) << 8;
    const y1 = ((yi + 1) & 255) << 8;
    const a = tile[y0 + x0];
    const b = tile[y0 + x1];
    const c = tile[y1 + x0];
    const d = tile[y1 + x1];
    return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
  }
  function fbm(x, y, oct) {
    let a = 0.5;
    let v = 0;
    let t = 0;
    for (let i = 0; i < oct; i++) {
      v += a * vn(x, y);
      t += a;
      a *= 0.5;
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 9.7;
    }
    return v / t;
  }
  const h2 = (x, y) => tile[((y & 255) << 8) + (x & 255)];
  /** Cracked plates: [distance to the nearest crack, a random number for the plate, and its middle], written into out. */
  function plates(x, y, out) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let f1 = 9;
    let f2 = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = xi + i;
        const cy = yi + j;
        const px = cx + h2(cx * 3 + 11, cy * 5 + 7);
        const py = cy + h2(cx * 7 + 3, cy * 3 + 29);
        const d = Math.hypot(px - x, py - y);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          out[1] = h2(cx * 13 + 5, cy * 11 + 1);
          out[2] = px;
          out[3] = py;
        } else if (d < f2) f2 = d;
      }
    }
    out[0] = f2 - f1;
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // ---------------------------------------------------------------- surfaces
  function surface(w, h) {
    const n = w * h;
    return {
      w,
      h,
      alb: new Float32Array(n * 3), // colour, 0..1
      nrm: new Float32Array(n * 3), // facing
      pos: new Float32Array(n * 3), // where it is, world px, z towards the viewer / the sky
      emi: new Float32Array(n * 3), // light it gives off itself
      ao: new Float32Array(n).fill(1), // 1 open, 0 shut in
      sun: new Float32Array(n).fill(1), // 1 in the sun, 0 in shadow
      gloss: new Float32Array(n),
      on: new Uint8Array(n), // 0: nothing here (left transparent)
    };
  }

  /** Box blur of one float array, for ambient shade. */
  function blur(src, w, h, r) {
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    const k = 1 / (r * 2 + 1);
    for (let y = 0; y < h; y++) {
      let s = 0;
      const o = y * w;
      for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s * k;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s * k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }

  const norm = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  /**
   * Light a surface once. opts: ambient [r,g,b], sunDir (towards the sun), sunCol, lights [{x,y,z,r,col,a}], expose, scale (surface
   * px per world px), ox/oy (world px at the surface's corner). Returns { cv, dirs: [left, right, up, down] }.
   */
  function light(S, opts) {
    const { w, h, alb, nrm, pos, emi, ao, sun, gloss, on } = S;
    const n = w * h;
    const acc = new Float32Array(n * 3);
    const [ar, ag, ab] = opts.ambient;
    const sd = norm(opts.sunDir);
    const [sr, sg, sb] = opts.sunCol;
    const hv = norm([sd[0], sd[1], sd[2] + 1]);
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      if (!on[i]) continue;
      const nx = nrm[j];
      const ny = nrm[j + 1];
      const nz = nrm[j + 2];
      const amb = ao[i] * (0.55 + 0.45 * nz);
      const dl = Math.max(0, nx * sd[0] + ny * sd[1] + nz * sd[2]) * sun[i];
      let sp = 0;
      if (gloss[i] > 0.01 && dl > 0) {
        const nh = Math.max(0, nx * hv[0] + ny * hv[1] + nz * hv[2]);
        sp = Math.pow(nh, 26) * gloss[i] * sun[i];
      }
      acc[j] = alb[j] * (ar * amb + sr * dl) + sr * sp + emi[j];
      acc[j + 1] = alb[j + 1] * (ag * amb + sg * dl) + sg * sp + emi[j + 1];
      acc[j + 2] = alb[j + 2] * (ab * amb + sb * dl) + sb * sp + emi[j + 2];
    }
    const s = opts.scale;
    for (const L of opts.lights || []) {
      const px = (L.x - opts.ox) * s;
      const py = (L.sy != null ? L.sy - opts.oy : L.y - opts.oy) * s;
      const R = L.r * s * 1.15;
      const x0 = Math.max(0, Math.floor(px - R));
      const x1 = Math.min(w - 1, Math.ceil(px + R));
      const y0 = Math.max(0, Math.floor(py - R));
      const y1 = Math.min(h - 1, Math.ceil(py + R));
      const ir2 = 1 / (L.r * L.r);
      const [lr, lg, lb] = L.col;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * w + x;
          if (!on[i]) continue;
          const j = i * 3;
          const dx = L.x - pos[j];
          const dy = L.y - pos[j + 1];
          const dz = L.z - pos[j + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          const f = 1 - d2 * ir2;
          if (f <= 0) continue;
          const d = Math.sqrt(d2) + 0.001;
          const nl = (nrm[j] * dx + nrm[j + 1] * dy + nrm[j + 2] * dz) / d;
          const k = f * f * (Math.max(0, nl) * 0.9 + 0.1) * L.a * (0.45 + 0.55 * ao[i]);
          const gl = gloss[i] > 0.01 && nl > 0.8 ? (nl - 0.8) * 3 * gloss[i] * k : 0;
          acc[j] += (alb[j] * k + gl) * lr;
          acc[j + 1] += (alb[j + 1] * k + gl) * lg;
          acc[j + 2] += (alb[j + 2] * k + gl) * lb;
        }
      }
    }
    const ex = opts.expose || 1;
    const make = () => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      return cv;
    };
    const cv = make();
    let c = cv.getContext('2d');
    let img = c.createImageData(w, h);
    let D = img.data;
    const tone = (v) => {
      // A filmic curve: deep blacks keep their detail, highlights roll off instead of clipping.
      v *= ex;
      return 255 * clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1) ** 0.86;
    };
    for (let i = 0, j = 0, k = 0; i < n; i++, j += 3, k += 4) {
      if (!on[i]) continue;
      D[k] = tone(acc[j]);
      D[k + 1] = tone(acc[j + 1]);
      D[k + 2] = tone(acc[j + 2]);
      D[k + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    if (opts.dirs === false) return { cv, dirs: null };
    // The raking pictures, at half size: they are only ever seen for a tenth of a second, under a glow.
    const dw = w >> 1;
    const dh = h >> 1;
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([lx, ly]) => {
      const dcv = document.createElement('canvas');
      dcv.width = dw;
      dcv.height = dh;
      c = dcv.getContext('2d');
      img = c.createImageData(dw, dh);
      D = img.data;
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          const i = y * 2 * w + x * 2;
          const k = (y * dw + x) * 4;
          D[k + 3] = 255; // opaque black where there is nothing: adding black changes nothing
          if (!on[i]) continue;
          const j = i * 3;
          const nl = Math.max(0, nrm[j] * lx * 0.88 + nrm[j + 1] * ly * 0.88 + nrm[j + 2] * 0.47) * (0.4 + 0.6 * ao[i]);
          const sp = gloss[i] * nl * nl * 0.5;
          D[k] = 255 * Math.min(1, ((alb[j] * 1.9) / (1 + alb[j] * 2.6)) * nl + sp);
          D[k + 1] = 255 * Math.min(1, ((alb[j + 1] * 1.9) / (1 + alb[j + 1] * 2.6)) * nl + sp);
          D[k + 2] = 255 * Math.min(1, ((alb[j + 2] * 1.9) / (1 + alb[j + 2] * 2.6)) * nl + sp);
        }
      }
      c.putImageData(img, 0, 0);
      return dcv;
    });
    return { cv, dirs };
  }

  // ---------------------------------------------------------------- flashes
  const LOBE = 96;
  let lobes = null;
  function makeLobes() {
    // The wedge round a flash that faces it from each side: the ground right of a flash is lit from its left, and so on.
    lobes = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ax, ay]) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = LOBE;
      const c = cv.getContext('2d');
      const img = c.createImageData(LOBE, LOBE);
      for (let y = 0; y < LOBE; y++) {
        for (let x = 0; x < LOBE; x++) {
          const dx = (x + 0.5) / LOBE * 2 - 1;
          const dy = (y + 0.5) / LOBE * 2 - 1;
          const d = Math.hypot(dx, dy) + 1e-4;
          const co = Math.max(0, (dx * ax + dy * ay) / d);
          const fall = Math.max(0, 1 - d * d);
          // Close in, every side is lit a little, so there is no dark cross at the middle.
          const near = 0.25 * Math.max(0, 1 - d * 3);
          img.data[(y * LOBE + x) * 4 + 3] = 255 * Math.min(1, (co * co + near) * fall * fall);
        }
      }
      c.putImageData(img, 0, 0);
      return cv;
    });
  }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 80;
  const tc = tmp.getContext('2d');

  /** Light the baked surface round a point for this frame. g is in world coordinates; B is what light() gave, laid at ox, oy. */
  function flash(g, B, x, y, r, col, a) {
    if (!B || !B.dirs || a < 0.02) return;
    if (!lobes) makeLobes();
    const s = B.scale / 2;
    const T = 80;
    const sx = (x - r - B.ox) * s;
    const sy = (y - r - B.oy) * s;
    const sz = r * 2 * s;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.min(1, a);
    for (let k = 0; k < 4; k++) {
      tc.globalCompositeOperation = 'source-over';
      tc.fillStyle = '#000';
      tc.fillRect(0, 0, T, T);
      tc.drawImage(B.dirs[k], sx, sy, sz, sz, 0, 0, T, T);
      tc.globalCompositeOperation = 'multiply';
      tc.fillStyle = col;
      tc.fillRect(0, 0, T, T);
      tc.globalCompositeOperation = 'destination-in';
      tc.drawImage(lobes[k], 0, 0, T, T);
      g.drawImage(tmp, x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  }

  WG.relief = { vn, fbm, h2, plates, clamp, smooth, surface, blur, light, flash, norm };
})();
