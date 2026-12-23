// Swarmbreak's ground with real height (design proposal, ?look=relief). The field is a height map seen from the south at an
// angle: the roads are dug into it, boulders stand on it, and it ends at the bottom of the screen in the chasm's cliff, with
// the lit rooms of the hold you are defending dug into the face below the road.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});

  const K = 0.55; // how far a unit of height moves a point up the screen
  const TOP = 10; // height of the plateau; the road lies as far below zero, so the game's own coordinates stay true on it
  const DROP = -230;
  const rgb = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];

  function distTo(x, y, segs) {
    let best = 1e9;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (x < s[6] || x > s[7] || y < s[8] || y > s[9]) continue;
      let t = ((x - s[0]) * s[2] + (y - s[1]) * s[3]) * s[4];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - s[0] - s[2] * t;
      const dy = y - s[1] - s[3] * t;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  function segments(pts, reach) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const l2 = dx * dx + dy * dy;
      if (!l2) continue;
      out.push([x0, y0, dx, dy, 1 / l2, 0, Math.min(x0, x1) - reach, Math.max(x0, x1) + reach, Math.min(y0, y1) - reach, Math.max(y0, y1) + reach]);
    }
    return out;
  }

  /** Build and light one map. field = { W, H, TILE, PATH_HALF, ROCK, COLS, ROWS }, ext = the world rectangle to cover, s = pixels per world px. */
  function bake(map, field, ext, s, rng) {
    const R = WG.relief;
    const { vn, fbm, plates, smooth, clamp, h2 } = R;
    const { W, H, TILE, PATH_HALF } = field;
    const { X0, X1, Y0, Y1 } = ext;
    const th = map.theme;
    const gw = Math.round((X1 - X0) * s);
    const yEnd = H + 26;
    const gh = Math.round((yEnd - Y0) * s);
    const n = gw * gh;
    const hgt = new Float32Array(n);
    const alb = new Float32Array(n * 3);
    const emi = new Float32Array(n * 3);
    const gloss = new Float32Array(n);
    const steel = new Uint8Array(n);

    // Roads, carried on past the edge of the field, where they dive into the brood's burrows.
    const segs = [];
    for (const route of map.routes) {
      const pts = route.pts.map((p) => [p[0], p[1]]);
      const [a, b] = pts;
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      pts[0] = [a[0] + ((a[0] - b[0]) / l) * 260, a[1] + ((a[1] - b[1]) / l) * 260];
      segs.push(...segments(pts, PATH_HALF + 60));
    }
    const base = map.base;
    // Hazard curbs along the last stretch before the core.
    const last = [];
    for (const route of map.routes) {
      const from = Math.max(0, route.n - 46);
      const pts = [];
      for (let i = from; i < route.n; i += 3) pts.push([route.xs[i], route.ys[i]]);
      last.push(...segments(pts, 40));
    }

    const cLo = rgb(th.lo);
    const cMid = rgb(th.ground);
    const cHi = rgb(th.hi);
    const cPath = rgb(th.path);
    const cPathLo = rgb(th.pathLo);
    const pl = [0, 0, 0, 0];
    const magmaSpots = [];
    const PS = 1 / 74;

    for (let gy = 0; gy < gh; gy++) {
      const y = Y0 + (gy + 0.5) / s;
      for (let gx = 0; gx < gw; gx++) {
        const x = X0 + (gx + 0.5) / s;
        const i = gy * gw + gx;
        const j = i * 3;
        const d = distTo(x, y, segs);
        const wob = (vn(x / 9, y / 9) - 0.5) * 5 + (vn(x / 3.1, y / 3.1) - 0.5) * 2;
        const road = 1 - smooth(PATH_HALF - 0.5, PATH_HALF + 2.5, d + wob);
        const big = fbm(x / 150 + 3, y / 150 + 8, 3);
        const tt = big * 9;
        const ft = Math.floor(tt);
        const ledge = ft + smooth(0.42, 0.56, tt - ft);
        const wx = (vn(x / 21, y / 21) - 0.5) * 0.7;
        const wy = (vn(x / 21 + 40, y / 21 + 9) - 0.5) * 0.7;
        plates(x * PS + wx, y * PS + wy, pl);
        const dust = smooth(0.4, 0.62, fbm(x / 62 + 71, y / 62 + 3, 3));
        const bare = 1 - dust * 0.85;
        const groove = (1 - smooth(0.0, 0.06, pl[0])) * bare;
        const lip = (1 - smooth(0.04, 0.2, pl[0])) * bare;
        const tilt = ((x * PS + wx - pl[2]) * (pl[1] - 0.5) + (y * PS + wy - pl[3]) * (h2(pl[1] * 255, 3) - 0.5)) * 9 * bare;
        const fine = fbm(x / 7, y / 7, 3) - 0.5;
        const grit = vn(x / 1.7, y / 1.7) - 0.5;
        let hh = TOP + (ledge - 4.5) * 2.2 + (pl[1] - 0.5) * 3 * bare + tilt - lip * 1.1 - groove * 4.5 + fine * (3.6 - dust * 1.6) + grit * 0.9;

        // Outside the field the rock climbs into broken ridges, except to the south, where it falls away.
        const out = Math.max(-x, x - W, -y);
        if (out > 0 && d > PATH_HALF) {
          const up = smooth(2, 70, out) * smooth(PATH_HALF, PATH_HALF + 26, d);
          hh += up * (10 + fbm(x / 34, y / 34, 4) * 46 - groove * 6);
        }
        const rut = Math.exp(-((d - 9) ** 2) / 7) * (0.5 + vn(x / 40, y / 40));
        let floor = -TOP + (fbm(x / 26, y / 26, 3) - 0.5) * 3.6 + grit * 1.1 + fine * 1.6 - rut * 1.3;
        const off = Math.max(-x, x - W, -y, y - H);
        if (off > -4) floor -= smooth(-4, 74, off) * 130;
        hh = hh * (1 - road) + floor * road;

        // Colour: rock from dark to light by the slow noise, a shade per plate, dust in the hollows of the road.
        const v = clamp(big * 0.7 + (pl[1] - 0.5) * 0.3 * bare + fine * 0.45 + dust * 0.16, 0, 1);
        const m = v < 0.5 ? v * 2 : (v - 0.5) * 2;
        const A = v < 0.5 ? cLo : cMid;
        const Bc = v < 0.5 ? cMid : cHi;
        const dirt = 0.75 + fine * 0.9 + grit * 0.22;
        const iron = smooth(0.56, 0.72, fbm(x / 70 + 50, y / 70 + 21, 3)) * 0.5;
        for (let c = 0; c < 3; c++) {
          const rock = (A[c] + (Bc[c] - A[c]) * m) * 1.7 * (1 + grit * 0.18) * (1 - groove * 0.55);
          const pth = (cPathLo[c] + (cPath[c] - cPathLo[c]) * clamp(dirt, 0, 1)) * 1.45 * (1 - rut * 0.22);
          alb[j + c] = rock * (1 - road) + pth * road;
        }
        alb[j] *= 1 + iron * 0.35 * (1 - road);
        alb[j + 2] *= 1 - iron * 0.4 * (1 - road);
        gloss[i] = 0.05;

        if (th.frost) {
          const snow = smooth(0.44, 0.58, fbm(x / 46 + 5, y / 46, 4) + fine * 0.2) * (1 - road * 0.75);
          hh += snow * 2.2 * (1 - road);
          for (let c = 0; c < 3; c++) alb[j + c] += ([0.72, 0.8, 0.9][c] - alb[j + c]) * snow * 0.9;
          gloss[i] += (1 - snow) * 0.25 * (1 - road);
        }
        if (th.scrub) {
          const moss = smooth(0.5, 0.66, fbm(x / 30 + 9, y / 30, 4)) * (1 - road);
          hh += moss * (1 + grit * 2.4);
          alb[j] += (0.2 - alb[j]) * moss * 0.7;
          alb[j + 1] += (0.27 - alb[j + 1]) * moss * 0.7;
          alb[j + 2] += (0.1 - alb[j + 2]) * moss * 0.7;
        }
        if (th.magma || th.hive) {
          const mk = smooth(0.52, 0.62, fbm(x / 120 + 7, y / 120 + 31, 2));
          const hot = mk * smooth(0.25, 0.95, groove) * (1 - road) * (0.6 + 0.8 * vn(x / 14, y / 14));
          if (hot > 0.02) {
            const e = th.hive ? [0.25, 0.8, 0.12] : [1.9, 0.34, 0.03];
            for (let c = 0; c < 3; c++) emi[j + c] += e[c] * hot * hot;
            if (hot > 0.55 && x > 0 && x < W && y > 0 && y < H && !magmaSpots.some((q) => Math.hypot(q[0] - x, q[1] - y) < 34)) magmaSpots.push([x, y]);
          }
        }
        hgt[i] = hh;
      }
    }

    // ---------------------------------------------------------------- things standing on it
    const at = (x, y) => {
      const gx = clamp(Math.floor((x - X0) * s), 0, gw - 1);
      const gy = clamp(Math.floor((y - Y0) * s), 0, gh - 1);
      return gy * gw + gx;
    };
    const stamp = (x, y, r, fn) => {
      const x0 = Math.max(0, Math.floor((x - r - X0) * s));
      const x1 = Math.min(gw - 1, Math.ceil((x + r - X0) * s));
      const y0 = Math.max(0, Math.floor((y - r - Y0) * s));
      const y1 = Math.min(gh - 1, Math.ceil((y + r - Y0) * s));
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) fn(gy * gw + gx, X0 + (gx + 0.5) / s, Y0 + (gy + 0.5) / s);
    };
    const boulder = (x, y, r, tall, seed) => {
      const g0 = hgt[at(x, y)];
      const tone = 0.85 + seed * 0.4;
      // Cut flat by a few random planes, so it is a broken block and not a ball.
      const cuts = [];
      for (let k = 0; k < 6; k++) {
        const a = h2(seed * 255 + k * 7, k * 13) * 6.283;
        cuts.push([Math.cos(a), Math.sin(a), 0.42 + h2(k * 5, seed * 255) * 0.4]);
      }
      const lean = h2(seed * 200, 9) * 6.283;
      stamp(x, y, r * 1.2, (i, px, py) => {
        const u = (px - x) / r;
        const w = (py - y) / r;
        const q = u * u + w * w * 1.25;
        if (q > 1.2) return;
        let t = 1.1 - q * 0.9 + (vn(px / 3, py / 3) - 0.5) * 0.14;
        for (const c of cuts) t = Math.min(t, (c[2] + 0.42 - (u * c[0] + w * c[1])) * 1.25);
        t = Math.min(t, 0.86 + (u * Math.cos(lean) + w * Math.sin(lean)) * 0.28);
        if (t <= 0.02) return;
        const top = g0 - 2 + tall * Math.min(1, t * 1.25);
        if (top <= hgt[i]) return;
        hgt[i] = top;
        for (let c = 0; c < 3; c++) {
          alb[i * 3 + c] = rgb(th.rock)[c] * 1.75 * tone * (0.9 + 0.2 * vn(px / 5, py / 5));
          emi[i * 3 + c] = 0;
        }
        if (th.frost && t > 0.6) for (let c = 0; c < 3; c++) alb[i * 3 + c] += ([0.72, 0.8, 0.9][c] - alb[i * 3 + c]) * 0.8;
      });
    };
    const roadAt = (x, y) => distTo(x, y, segs);
    // Loose rubble everywhere, thickest under the lips of the road.
    for (let k = 0; k < 620; k++) {
      const x = X0 + rng() * (X1 - X0);
      const y = Y0 + rng() * (H - Y0);
      const d = roadAt(x, y);
      if (d < PATH_HALF - 7 && rng() < 0.85) continue;
      if (Math.hypot(x - base.x, y - base.y) < 56) continue;
      const r = 1.4 + rng() ** 3 * 5;
      boulder(x, y, r, r * 1.1, rng());
    }
    for (const q of map.rocks) {
      const x = (q.c + 0.5) * TILE;
      const y = (q.r + 0.5) * TILE;
      const f = (q.seed % 1000) / 1000;
      boulder(x - 5 + f * 4, y + 1, 11 + f * 3, 17 + f * 9, f);
      boulder(x + 7, y + 6 - f * 3, 7, 9, 1 - f);
      boulder(x - 8, y + 8, 4.5, 5, (f * 7) % 1);
    }

    // Two heavy pipes from the core down over the cliff to the hold.
    const metal = (i, r, g, b, gl) => {
      alb[i * 3] = r;
      alb[i * 3 + 1] = g;
      alb[i * 3 + 2] = b;
      emi[i * 3] = emi[i * 3 + 1] = emi[i * 3 + 2] = 0;
      gloss[i] = gl;
      steel[i] = 1;
    };
    for (const [ox, r] of [[-17, 5.5], [-3, 4]]) {
      for (let gy = Math.max(0, Math.floor((base.y - Y0) * s)); gy < gh; gy++) {
        const y = Y0 + (gy + 0.5) / s;
        if (y > H + 14) break;
        for (let gx = Math.floor((base.x + ox - r - 2 - X0) * s); gx <= (base.x + ox + r + 2 - X0) * s; gx++) {
          const i = gy * gw + gx;
          const x = X0 + (gx + 0.5) / s;
          if (roadAt(x, y) < PATH_HALF + 5) continue;
          const u = x - base.x - ox;
          const clampBand = ((y % 38) + 38) % 38 < 5 ? 1.6 : 0;
          const rr = r + clampBand;
          if (Math.abs(u) >= rr) continue;
          hgt[i] = TOP + 1 + Math.sqrt(rr * rr - u * u) * 1.5;
          const rust = smooth(0.42, 0.66, fbm(x / 6 + 3, y / 14, 3));
          metal(i, 0.36 + rust * 0.2, 0.38 - rust * 0.12, 0.42 - rust * 0.26, 0.5 * (1 - rust));
        }
      }
    }
    // The deck the core stands on, and the hazard curbs that lead to it.
    stamp(base.x, base.y, 50, (i, px, py) => {
      const dx = Math.abs(px - base.x);
      const dy = Math.abs(py - base.y);
      const oct = Math.max(dx, dy, (dx + dy) * 0.7071);
      if (oct > 45) return;
      const seam = Math.abs(((Math.atan2(py - base.y, px - base.x) / 0.7854 + 8.5) % 1) - 0.5) * oct * 0.7854 < 0.9 || Math.abs(oct - 34) < 0.8;
      hgt[i] = TOP + (oct > 41 ? 3.5 : 2) - (seam ? 1.6 : 0);
      const wear = fbm(px / 9, py / 9, 4);
      const stripe = oct > 41 && ((px + py) / 7) % 2 < 1;
      if (stripe && wear > 0.36) metal(i, 0.86, 0.55, 0.12, 0.2);
      else metal(i, 0.13 + wear * 0.16, 0.14 + wear * 0.16, 0.17 + wear * 0.17, 0.35);
    });
    {
      const r2 = 34;
      for (const q of last) {
        stamp(q[0], q[1], r2, (i, px, py) => {
          if (steel[i]) return;
          const d = distTo(px, py, last);
          const all = roadAt(px, py);
          if (Math.abs(d - PATH_HALF - 1) > 2.6 || all < PATH_HALF - 2) return;
          hgt[i] = TOP + 4;
          const wear = vn(px / 3, py / 3);
          if (((px + py) / 6.5) % 2 < 1 && wear > 0.2) metal(i, 0.92, 0.6, 0.12, 0.2);
          else metal(i, 0.14, 0.14, 0.16, 0.3);
        });
      }
    }

    // The rim itself: everything south of a ragged line falls into the chasm.
    const edgeAt = (x) => H + 4 + (fbm(x / 38, 4, 3) - 0.5) * 18;
    for (let gx = 0; gx < gw; gx++) {
      const x = X0 + (gx + 0.5) / s;
      const e = edgeAt(x);
      for (let gy = Math.floor((e - Y0) * s); gy < gh; gy++) hgt[gy * gw + gx] = DROP;
    }

    // ---------------------------------------------------------------- facing, shade, shadow
    const SUN = R.norm([-0.66, -0.44, 0.56]);
    const nrm = new Float32Array(n * 3);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        const l = hgt[gx ? i - 1 : i];
        const r = hgt[gx < gw - 1 ? i + 1 : i];
        const u = hgt[gy ? i - gw : i];
        const q = hgt[gy < gh - 1 ? i + gw : i];
        const nx = clamp((l - r) * 0.5 * s, -3, 3);
        const ny = clamp((u - q) * 0.5 * s, -3, 3);
        const ln = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        nrm[i * 3] = nx * ln;
        nrm[i * 3 + 1] = ny * ln;
        nrm[i * 3 + 2] = ln;
      }
    }
    // Shade and shadow at half size.
    const lw = gw >> 1;
    const lh = gh >> 1;
    const low = new Float32Array(lw * lh);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) low[y * lw + x] = Math.max(-60, hgt[y * 2 * gw + x * 2]);
    const b1 = R.blur(low, lw, lh, Math.round(2.5 * s));
    const b2 = R.blur(low, lw, lh, Math.round(9 * s));
    const aoL = new Float32Array(lw * lh);
    const suL = new Float32Array(lw * lh);
    const step = 1.6;
    const ls = s / 2;
    const run = Math.hypot(SUN[0], SUN[1]);
    const ux = (SUN[0] / run) * step * ls;
    const uy = (SUN[1] / run) * step * ls;
    const rise = (SUN[2] / run) * step;
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const i = y * lw + x;
        const v = low[i];
        aoL[i] = clamp(1 - Math.max(0, b1[i] - v) * 0.085 - Math.max(0, b2[i] - v) * 0.045, 0.12, 1.12);
        let lit = 1;
        for (let k = 1; k < 44; k++) {
          const px = (x + ux * k) | 0;
          const py = (y + uy * k) | 0;
          if (px < 0 || py < 0 || px >= lw || py >= lh) break;
          const over = low[py * lw + px] - v - rise * k;
          if (over > -0.8) {
            const t = 1 - clamp((over + 0.8) / (1.2 + k * 0.12), 0, 1);
            if (t < lit) lit = t;
            if (lit <= 0) break;
          }
        }
        suL[i] = lit;
      }
    }
    const lowAt = (arr, gx, gy) => {
      const fx = clamp(gx / 2 - 0.25, 0, lw - 1.001);
      const fy = clamp(gy / 2 - 0.25, 0, lh - 1.001);
      const xi = fx | 0;
      const yi = fy | 0;
      const a = fx - xi;
      const b = fy - yi;
      const k = yi * lw + xi;
      return (arr[k] * (1 - a) + arr[k + 1] * a) * (1 - b) + (arr[k + lw] * (1 - a) + arr[k + lw + 1] * a) * b;
    };

    // ---------------------------------------------------------------- onto the screen, nearest first
    const sh = Math.round((Y1 - Y0) * s);
    const S = R.surface(gw, sh);
    const rockC = rgb(th.rock);
    for (let gx = 0; gx < gw; gx++) {
      const x = X0 + (gx + 0.5) / s;
      let top = sh;
      for (let gy = gh - 1; gy >= 0; gy--) {
        const i = gy * gw + gx;
        const y = Y0 + (gy + 0.5) / s;
        const v = hgt[i];
        const sy = Math.max(0, Math.round((y - v * K - Y0) * s));
        if (sy >= top) continue;
        const wall = top - sy > 2;
        const ao = lowAt(aoL, gx, gy);
        const su = lowAt(suL, gx, gy);
        for (let p = top - 1; p >= sy; p--) {
          const o = p * gw + gx;
          const o3 = o * 3;
          const i3 = i * 3;
          S.on[o] = 1;
          if (!wall || p === sy) {
            for (let c = 0; c < 3; c++) {
              S.alb[o3 + c] = alb[i3 + c];
              S.nrm[o3 + c] = nrm[i3 + c];
              S.emi[o3 + c] = emi[i3 + c];
            }
            S.pos[o3] = x;
            S.pos[o3 + 1] = y;
            S.pos[o3 + 2] = v;
            S.ao[o] = ao;
            S.sun[o] = su;
            S.gloss[o] = gloss[i];
            continue;
          }
          // A face looking south: bedded rock, its layers running level, darker the further down it goes.
          const z = (y - Y0 - (p + 0.5) / s) / K;
          const nz = z + 2.4 * Math.sin(x / 37) + (vn(x / 13, z / 5) - 0.5) * 6;
          const bed = Math.floor(nz / 5.5);
          const inBed = nz / 5.5 - bed;
          const shade = 0.62 + h2(bed * 7, 5) * 0.62;
          const chip = vn(x / 4.2, z / 2.2) - 0.5;
          const chip2 = vn(x / 4.2 + 0.35, z / 2.2) - 0.5;
          const chip3 = vn(x / 4.2, z / 2.2 + 0.35) - 0.5;
          const lipIn = inBed < 0.16 ? 0.4 : 1;
          const deep = clamp(1 - (TOP - z) / 230, 0.08, 1);
          const isSteel = steel[i];
          for (let c = 0; c < 3; c++) S.alb[o3 + c] = isSteel ? [0.2, 0.21, 0.24][c] : rockC[c] * 1.9 * shade * lipIn * (1 + chip * 0.5);
          const vx = (chip - chip2) * 2.6;
          const vz = (chip3 - chip) * 1.6 + (inBed < 0.3 ? 0.55 : 0.1);
          const l = 1 / Math.sqrt(vx * vx + 1 + vz * vz);
          S.nrm[o3] = vx * l;
          S.nrm[o3 + 1] = l;
          S.nrm[o3 + 2] = vz * l;
          S.pos[o3] = x;
          S.pos[o3 + 1] = y;
          S.pos[o3 + 2] = z;
          S.ao[o] = deep * clamp(0.6 + (z + 14) / 40, 0.55, 1) * (y > H ? 1.5 : 1);
          S.sun[o] = 0;
          S.gloss[o] = 0.04;
        }
        top = sy;
      }
    }

    // ---------------------------------------------------------------- light
    const lights = [];
    const put = (x, y, z, r, col, a) => lights.push({ x, y, z, r, col, a, sy: y - Math.min(z, TOP) * K });
    for (const l of map.lamps) if (l.f >= 0.15) put(l.x, l.y, TOP + 18, 92, [1, 0.6, 0.24], 3);
    put(base.x, base.y, TOP + 30, 170, [0.2, 0.8, 1], 1.5);
    for (const sp of map.spawns) {
      const ox = Math.cos(sp.ma);
      const oy = Math.sin(sp.ma);
      put(sp.mx - ox * 26, sp.my - oy * 26, 2, 120, [0.45, 1, 0.16], 3);
      put(sp.mx - ox * 74, sp.my - oy * 74, -30, 130, [0.45, 1, 0.16], 3.4);
    }
    magmaSpots.slice(0, 90).forEach(([x, y]) => put(x, y, TOP + 8, 38, [1, 0.34, 0.07], 1.6));
    // The hold's rooms, dug into the cliff under the road: each throws its light out over the rock.
    const rooms = [];
    const mid = ext.rooms || [W * 0.34, W * 0.8];
    let rx = mid[0];
    const kinds = ['bunk', 'forge', 'core', 'store', 'farm', 'forge', 'bunk', 'store'];
    for (let k = 0; rx < mid[1]; k++) {
      const kind = kinds[k % kinds.length];
      const w = kind === 'core' ? 52 : 40 + Math.floor(rng() * 3) * 9;
      const e = edgeAt(rx + w / 2);
      const top = H + 27 + (k % 2) * 2; // screen y of its ceiling
      rooms.push({ x: rx, y: top, w, h: 30, kind, seed: rng() });
      const col = kind === 'core' ? [0.24, 0.86, 1] : kind === 'forge' ? [1, 0.42, 0.12] : kind === 'farm' ? [0.5, 1, 0.4] : [1, 0.7, 0.36];
      const cz = (e - (top + 14)) / K;
      lights.push({ x: rx + w / 2, y: e + 20, z: cz, r: 74, col, a: 3.2, sy: top + 14 });
      rx += w + (rng() < 0.3 ? 26 : 9);
    }
    const lit = R.light(S, {
      scale: s,
      ox: X0,
      oy: Y0,
      ambient: th.frost ? [0.24, 0.3, 0.42] : th.hive ? [0.3, 0.22, 0.42] : [0.23, 0.23, 0.34],
      sunDir: SUN,
      sunCol: th.frost ? [0.8, 0.62, 0.56] : [1.22, 0.66, 0.4],
      lights,
      expose: 0.72,
    });
    const B = { cv: lit.cv, dirs: lit.dirs, scale: s, ox: X0, oy: Y0, w: X1 - X0, h: Y1 - Y0, rooms, edgeAt, sun: SUN };

    finish(B, map, field, ext, s);
    return B;
  }

  /** What is drawn on the lit ground once: the hold's rooms in the cliff, the lamp posts, the smog and the dark at the edges. */
  function finish(B, map, field, ext, s) {
    const { W, H } = field;
    const { X0, X1, Y0, Y1 } = ext;
    const c = B.cv.getContext('2d');
    c.save();
    c.scale(s, s);
    c.translate(-X0, -Y0);
    // The drop: whatever is not rock is the chasm.
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = '#050307';
    c.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    c.globalCompositeOperation = 'source-over';
    for (const r of B.rooms) room(c, r);
    for (const l of map.lamps) {
      const y = l.y - 5;
      c.fillStyle = 'rgba(0,0,0,0.5)';
      c.beginPath();
      c.moveTo(l.x - 1, y);
      c.lineTo(l.x + 11, y + 8);
      c.lineTo(l.x + 13, y + 8);
      c.lineTo(l.x + 1.5, y);
      c.fill();
      c.fillStyle = '#0d0f13';
      c.fillRect(l.x - 2.6, y - 1.5, 5.2, 3);
      c.fillStyle = '#2b313a';
      c.fillRect(l.x - 1, y - 12, 2, 11);
      c.fillStyle = '#6a7482';
      c.fillRect(l.x - 1, y - 12, 0.7, 11);
      c.fillStyle = '#1b1f26';
      c.fillRect(l.x - 3.4, y - 14.5, 6.8, 2.6);
      c.fillStyle = l.f >= 0.15 ? '#ffe2a8' : '#5b3d18';
      c.fillRect(l.x - 2.6, y - 12, 5.2, 1.5);
      if (l.f >= 0.15) soft(c, l.x, y - 10, 15, '255,190,95', 0.75);
    }
    // Smog: red from the far side, dark at the corners.
    const top = c.createLinearGradient(0, Y0, 0, Y0 + 240);
    top.addColorStop(0, 'rgba(16,5,8,0.72)');
    top.addColorStop(0.45, `rgba(${map.theme.haze},0.16)`);
    top.addColorStop(1, `rgba(${map.theme.haze},0)`);
    c.fillStyle = top;
    c.fillRect(X0, Y0, X1 - X0, 240);
    const cx = (X0 + X1) / 2;
    const vg = c.createRadialGradient(cx, H * 0.5, H * 0.45, cx, H * 0.5, (X1 - X0) * 0.62);
    vg.addColorStop(0, 'rgba(6,3,8,0)');
    vg.addColorStop(1, 'rgba(6,3,8,0.72)');
    c.fillStyle = vg;
    c.fillRect(X0, Y0, X1 - X0, H + 4 - Y0);
    const dk = c.createLinearGradient(0, H + 62, 0, Y1);
    dk.addColorStop(0, 'rgba(4,2,6,0)');
    dk.addColorStop(1, 'rgba(4,2,6,0.92)');
    c.fillStyle = dk;
    c.fillRect(X0, H + 62, X1 - X0, Y1 - H - 62);
    c.restore();
  }

  function soft(c, x, y, r, col, a) {
    const gr = c.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(0.35, `rgba(${col},${a * 0.36})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = gr;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  /** One of the hold's rooms, cut open by the cliff: the same steel, lamps and crew as in Brinkhold. */
  function room(c, r) {
    const { x, y, w, h, kind } = r;
    c.save();
    c.fillStyle = '#050406';
    c.fillRect(x - 2.5, y - 2.5, w + 5, h + 5);
    c.fillStyle = '#39414d';
    c.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
    c.fillStyle = '#6c7786';
    c.fillRect(x - 1.5, y - 1.5, w + 3, 0.8);
    const warm = kind === 'core' ? ['#12333c', '#081418'] : kind === 'forge' ? ['#4a1f10', '#1a0c08'] : kind === 'farm' ? ['#1f3a1c', '#0c140c'] : ['#4b3520', '#191210'];
    const bg = c.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, warm[0]);
    bg.addColorStop(1, warm[1]);
    c.fillStyle = bg;
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    for (let k = 10; k < w; k += 10) c.fillRect(x + k, y, 0.7, h);
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(x, y + h - 2.5, w, 2.5);
    const man = (mx, hat) => {
      const f = y + h - 2.5;
      c.fillStyle = '#25303f';
      c.fillRect(mx - 1.6, f - 7, 3.2, 7);
      c.fillStyle = '#4d6f95';
      c.fillRect(mx - 2, f - 8.5, 4, 5);
      c.fillStyle = '#d9a577';
      c.fillRect(mx - 1.4, f - 11.2, 2.8, 2.8);
      c.fillStyle = hat;
      c.fillRect(mx - 1.8, f - 12.4, 3.6, 1.7);
    };
    const f = y + h - 2.5;
    if (kind === 'core') {
      const cx = x + w / 2;
      const cy = y + h / 2 - 1;
      c.fillStyle = '#2a323c';
      c.fillRect(cx - 13, y + 2, 26, h - 4);
      c.fillStyle = '#071419';
      c.beginPath();
      c.arc(cx, cy, 9.5, 0, 7);
      c.fill();
      c.strokeStyle = '#46e8ff';
      c.lineWidth = 1.8;
      c.stroke();
      c.fillStyle = '#9ff4ff';
      c.beginPath();
      c.arc(cx, cy, 4.6, 0, 7);
      c.fill();
      soft(c, cx, cy, 34, '70,232,255', 0.75);
      man(x + 6, '#ffb547');
      man(x + w - 6, '#e9eef5');
    } else if (kind === 'forge') {
      c.fillStyle = '#20242b';
      c.fillRect(x + 5, y + 7, 20, h - 9.5);
      c.fillStyle = '#ffb04a';
      c.fillRect(x + 9, y + 13, 12, 8);
      c.fillStyle = '#fff0c4';
      c.fillRect(x + 11, y + 16, 8, 4);
      soft(c, x + 15, y + 17, 26, '255,120,40', 0.9);
      man(x + w - 9, '#ffb547');
    } else if (kind === 'farm') {
      for (let k = 6; k < w - 6; k += 8) {
        c.fillStyle = '#27411f';
        c.fillRect(x + k - 2.5, f - 4, 5, 4);
        c.fillStyle = '#86d95c';
        c.beginPath();
        c.arc(x + k, f - 7, 3, 0, 7);
        c.fill();
      }
      soft(c, x + w / 2, f - 8, w * 0.55, '120,230,80', 0.4);
    } else if (kind === 'bunk') {
      for (let k = 0; k < 2; k++) {
        c.fillStyle = '#20262e';
        c.fillRect(x + 4, f - 7 - k * 9, 17, 1.6);
        c.fillStyle = '#7d5a3a';
        c.fillRect(x + 4, f - 9.5 - k * 9, 17, 2.6);
        c.fillStyle = '#cfd6de';
        c.fillRect(x + 4.5, f - 10.4 - k * 9, 4, 1.8);
      }
      man(x + w - 11, '#ffb547');
    } else {
      for (const [a, b, z] of [[5, 0, 8], [13.5, 0, 8], [9, 8, 7]]) {
        c.fillStyle = '#6d5232';
        c.fillRect(x + a, f - b - z, z, z);
        c.strokeStyle = '#33240f';
        c.lineWidth = 0.8;
        c.strokeRect(x + a + 0.4, f - b - z + 0.4, z - 0.8, z - 0.8);
      }
      man(x + w - 8, '#e9eef5');
    }
    for (let k = 9; k < w; k += 21) {
      c.fillStyle = '#ffe3ad';
      c.fillRect(x + k - 2.5, y + 0.6, 5, 1.2);
      if (kind !== 'core') soft(c, x + k, y + 2, 22, '255,186,92', 0.6);
    }
    c.restore();
  }

  // ---------------------------------------------------------------- while the game runs
  let wet = null;
  let edge = null;
  let wetAt = 0;
  const make = (w, h) => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    return cv;
  };
  /**
   * The ground with the goo on it, as one picture at the screen's own size, so a frame only copies it across. Goo gets a rounded,
   * wet edge: lit on the side the sun is on, dark on the other. The picture is remade in turns, a few times a second.
   */
  let comp = null;
  function ground(g, B, gooCanvas, W, H, view, sx, sy) {
    const cw = view.canvas.width;
    const ch = view.canvas.height;
    const fresh = !comp || comp.of !== B || comp.width !== cw || comp.height !== ch;
    if (!wet) {
      wet = make(W, H);
      edge = make(W, H);
    }
    if (fresh) {
      comp = make(cw, ch);
      comp.of = B;
      wetAt = 0;
    }
    const turn = wetAt++ % 12;
    if (turn === 0) {
      const c = wet.getContext('2d');
      const e = edge.getContext('2d');
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'copy';
      c.drawImage(gooCanvas, 0, 0, W, H);
      for (const [d, col, a] of [[2.2, '#e9ffc4', 0.62], [-2.4, '#0b1a04', 0.72]]) {
        e.globalCompositeOperation = 'copy';
        e.drawImage(gooCanvas, 0, 0, W, H);
        e.globalCompositeOperation = 'destination-out';
        e.drawImage(gooCanvas, d, d, W, H);
        e.globalCompositeOperation = 'source-in';
        e.fillStyle = col;
        e.fillRect(0, 0, W, H);
        c.globalCompositeOperation = 'source-atop';
        c.globalAlpha = a;
        c.drawImage(edge, 0, 0);
      }
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(16,26,4,0.24)';
      c.fillRect(0, 0, W, H);
      // Goo stops at the field's edge; fade it out there so it has no straight side.
      c.globalCompositeOperation = 'destination-out';
      for (const [x0, y0, x1, y1] of [[0, 0, 34, 0], [W, 0, W - 34, 0], [0, 0, 0, 34], [0, H, 0, H - 34]]) {
        const gr = c.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, '#000');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = gr;
        c.fillRect(0, 0, W, H);
      }
    }
    if (fresh || turn === 6) {
      const c = comp.getContext('2d');
      const k = view.scale * view.ratio;
      c.setTransform(k, 0, 0, k, view.offsetX * view.ratio, view.offsetY * view.ratio);
      c.drawImage(B.cv, B.ox, B.oy, B.w, B.h);
      c.drawImage(wet, 0, 0, W, H);
    }
    g.save();
    g.setTransform(1, 0, 0, 1, Math.round(sx), Math.round(sy));
    g.globalCompositeOperation = 'copy';
    g.drawImage(comp, 0, 0);
    g.restore();
  }

  /** Everything giving off light this frame, brightest first, lighting the rock round it. */
  function flashes(g, B, game) {
    const L = [];
    for (const p of game.particles) {
      if (p.kind === 'flash' && p.size > 7) L.push([p.x, p.y, Math.min(190, p.size * 3 + 24), p.color, (p.life / p.max) * (p.size > 30 ? 0.9 : 0.5)]);
    }
    for (const t of game.towers) {
      if (!(t.flash > 0)) continue;
      const a = t.ang || 0;
      const x = t.x + Math.cos(a) * 24;
      const y = t.y + Math.sin(a) * 24 - 6;
      if (t.type === 'gun') L.push([x, y, 78, '#ffb84a', 0.8]);
      else if (t.type === 'flame') L.push([x + Math.cos(a) * 26, y + Math.sin(a) * 26, 104, '#ff7a22', 0.75 + 0.2 * Math.random()]);
      else if (t.type === 'cryo') L.push([t.x, t.y, 120, '#7fe6ff', 0.6]);
      else L.push([x, y, 92, '#8fc8ff', 0.85]);
    }
    for (const b of game.bolts) L.push([b.pts[b.pts.length - 1][0], b.pts[b.pts.length - 1][1], 96, '#9fb6ff', b.life / b.max]);
    for (const b of game.beams) L.push([b.x1, b.y1, 110, '#8fc8ff', b.life / b.max]);
    for (const p of game.patches) L.push([p.x, p.y, p.r * 3.2, '#ff7a1a', 0.7 * Math.min(1, (p.life / p.max) * 2) * (0.8 + 0.2 * Math.random())]);
    L.sort((a, b) => b[4] * b[2] - a[4] * a[2]);
    for (let i = 0; i < L.length && i < 8; i++) WG.relief.flash(g, B, L[i][0], L[i][1], L[i][2], L[i][3], L[i][4]);
  }

  const LIFT = 14;
  let shade = null;
  /** A turret's shadow and the steel block it stands on. The turret itself is then drawn LIFT px up. */
  function plinth(g, t, lamp) {
    const x = t.x;
    const y = t.y - TOP * K;
    if (!shade) {
      shade = make(64, 1);
      const c = shade.getContext('2d');
      const q = c.createLinearGradient(0, 0, 64, 0);
      q.addColorStop(0, 'rgba(4,2,8,0.72)');
      q.addColorStop(0.55, 'rgba(4,2,8,0.5)');
      q.addColorStop(1, 'rgba(4,2,8,0)');
      c.fillStyle = q;
      c.fillRect(0, 0, 64, 1);
    }
    g.save();
    g.beginPath();
    g.moveTo(x - 14, y + 13);
    g.lineTo(x + 6, y + 25);
    g.lineTo(x + 33, y + 25);
    g.lineTo(x + 33, y + 4);
    g.lineTo(x + 13, y - 13);
    g.closePath();
    g.clip();
    g.drawImage(shade, x - 4, y - 14, 40, 40);
    g.restore();
    const gr = g.createLinearGradient(x - 14, 0, x + 14, 0);
    gr.addColorStop(0, '#59616d');
    gr.addColorStop(0.35, '#2f353e');
    gr.addColorStop(1, '#14171c');
    g.fillStyle = gr;
    g.fillRect(x - 14, y - 2, 28, 16);
    g.fillStyle = '#07080a';
    g.fillRect(x - 14, y + 13, 28, 1.6);
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(x - 14, y + 4, 28, 2.4);
    g.fillStyle = 'rgba(150,66,26,0.55)';
    g.fillRect(x - 9, y + 7, 1.6, 6);
    g.fillRect(x + 6, y + 6, 2.2, 7);
    for (const dx of [-11.5, 10]) {
      g.fillStyle = '#7d8796';
      g.fillRect(x + dx, y + 9, 1.6, 1.6);
    }
    g.fillStyle = lamp ? '#ffd28a' : '#4a351a';
    g.fillRect(x - 3.5, y + 8.5, 7, 1.8);
    if (lamp) soft(g, x, y + 10, 15, '255,181,71', 0.55);
  }
  /** Warm light down the turret's near edges, from the low sun. */
  function rimLight(g) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = 'rgba(255,170,110,0.5)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(-13, 10);
    g.lineTo(-13, -10);
    g.quadraticCurveTo(-13, -13, -10, -13);
    g.lineTo(11, -13);
    g.stroke();
    g.restore();
  }
  /** The core's drum: shadow and side wall. The core's top is then drawn LIFT px up. */
  function drum(g, b) {
    const x = b.x;
    const y = b.y - TOP * K;
    g.fillStyle = 'rgba(4,2,8,0.5)';
    g.beginPath();
    g.ellipse(x + 17, y + 11, 40, 30, 0.45, 0, 7);
    g.fill();
    const gr = g.createLinearGradient(x - 30, 0, x + 30, 0);
    gr.addColorStop(0, '#6a7381');
    gr.addColorStop(0.3, '#39414c');
    gr.addColorStop(1, '#12151a');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x - 29, y - LIFT + 10);
    g.lineTo(x - 28, y + 11);
    g.lineTo(x - 11.5, y + 28);
    g.lineTo(x + 11.5, y + 28);
    g.lineTo(x + 28, y + 11);
    g.lineTo(x + 29, y - LIFT + 10);
    g.closePath();
    g.fill();
    g.fillStyle = '#46e8ff';
    for (const dx of [-7, 0, 7]) g.fillRect(x + dx - 2, y + 20, 4, 1.6);
    soft(g, x, y + 21, 24, '70,232,255', 0.5);
  }
  let puffs = null;
  /** Low cloud in the chasm, lit from under by the brood and from above by the rooms; and the ragged light of the core. */
  function over(g, B, W, H, t, base) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (!puffs) {
      puffs = ['70,140,30', '96,50,48'].map((col) => {
        const cv = make(120, 46);
        const c = cv.getContext('2d');
        c.scale(1, 46 / 120);
        const gr = c.createRadialGradient(60, 60, 2, 60, 60, 60);
        gr.addColorStop(0, `rgba(${col},0.3)`);
        gr.addColorStop(1, `rgba(${col},0)`);
        c.fillStyle = gr;
        c.fillRect(0, 0, 120, 120);
        return cv;
      });
    }
    for (let k = 0; k < 7; k++) {
      const x = B.ox + ((k * 211 + t * (5 + k)) % (B.w + 260)) - 260;
      g.drawImage(puffs[k % 4 === 1 ? 0 : 1], x, H + 30 + (k % 3) * 12, 250, 92);
    }
    const y = base.y - TOP * K - LIFT;
    const gr = g.createLinearGradient(0, y - 90, 0, y);
    gr.addColorStop(0, 'rgba(70,232,255,0)');
    gr.addColorStop(1, `rgba(70,232,255,${0.2 + 0.05 * Math.sin(t * 2.2)})`);
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(base.x - 8, y);
    g.lineTo(base.x - 17, y - 90);
    g.lineTo(base.x + 17, y - 90);
    g.lineTo(base.x + 8, y);
    g.fill();
    g.restore();
  }

  WG.swarmRelief = { bake, K, TOP, LIFT, ground, flashes, plinth, rimLight, drum, over, soft };
})();
