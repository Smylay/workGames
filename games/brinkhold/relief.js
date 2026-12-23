// Brinkhold's cliffs with real depth and light (design proposal, ?look=relief). The section through the rock is a surface with
// height: bedded layers, cracks, seams of ore that glow, and tunnels cut back into it that their own lamps light from inside.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});
  const LEFT = 14; // cells of plain rock drawn past the hold's back edge
  const UNDER = 5; // and under its floor
  const PAD = 2; // cells of overlap a patch is worked out with, so its shade and light match its neighbours

  function create(F, B, hash) {
    const R = WG.relief;
    const { vn, fbm, plates, smooth, clamp, h2 } = R;
    const { C, GW, GH, SKY, STONE, OPEN, AIR, VOID, RUBBLE } = B;
    const COLS = GW + LEFT;
    const ROWS = GH - SKY + UNDER + 1; // from one row above the ground
    const R0 = SKY - 1;
    const make = (w, h) => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      return cv;
    };
    const cv = make(COLS * C, ROWS * C);
    const dirs = [0, 1, 2, 3].map(() => make((COLS * C) >> 1, (ROWS * C) >> 1));
    const view = { cv, dirs, scale: 1, ox: -LEFT * C, oy: R0 * C, w: COLS * C, h: ROWS * C, lamps: [] };
    const kindAt = (c, r) => (c < 0 || r >= GH ? (r >= GH && c >= F.face[B.ROCK - 1] ? VOID : r < SKY ? AIR : STONE) : r < 0 ? AIR : c >= GW ? (r < SKY ? AIR : VOID) : F.kind[r * GW + c]);
    const veinAt = (c, r) => (c < 0 || c >= GW || r < 0 || r >= GH ? 0 : F.kind[r * GW + c] === STONE ? F.vein[r * GW + c] : 0);
    const solid = (k) => k === STONE || k === B.BED;
    let was = null;

    /** Work out, light and paint the cells c0..c1, r0..r1. */
    function patch(c0, r0, c1, r1) {
      const pc0 = c0 - PAD;
      const pr0 = r0 - PAD;
      const w = (c1 - c0 + 1 + PAD * 2) * C;
      const h = (r1 - r0 + 1 + PAD * 2) * C;
      const X = pc0 * C;
      const Y = pr0 * C;
      const S = R.surface(w, h);
      const z = new Float32Array(w * h);
      const pl = [0, 0, 0, 0];
      const lights = [];
      for (let gy = 0; gy < h; gy++) {
        const y = Y + gy + 0.5;
        for (let gx = 0; gx < w; gx++) {
          const x = X + gx + 0.5;
          const i = gy * w + gx;
          const j = i * 3;
          const c = Math.floor(x / C);
          const r = Math.floor(y / C);
          let k = kindAt(c, r);
          const fx = x - c * C;
          const fy = y - r * C;
          // How far to the nearest side of this cell that is open (from rock) or rock (from a tunnel).
          const isRock = solid(k);
          let de = 99;
          let dv = 99;
          for (let a = -1; a <= 1; a++) {
            for (let b = -1; b <= 1; b++) {
              if (!a && !b) continue;
              const q = kindAt(c + a, r + b);
              if (solid(q) === isRock) continue;
              const dx = a < 0 ? fx : a > 0 ? C - fx : 0;
              const dy = b < 0 ? fy : b > 0 ? C - fy : 0;
              const d = Math.hypot(dx, dy);
              if (d < de) de = d;
              if ((q === VOID || q === AIR) && d < dv) dv = d;
            }
          }
          if (isRock && dv < 13) {
            // The cliff's own edge is ragged; the rock only ever wears back, so nothing sticks out where the rules say air.
            const bite = (vn(x / 11, y / 11) * 0.7 + vn(x / 4, y / 4) * 0.3) * (r === SKY ? 7 : 11) - 1.5;
            if (dv < bite) k = VOID;
            else de = Math.min(de, dv - bite);
          }
          if (k === AIR || k === VOID) {
            z[i] = -60;
            continue;
          }
          S.on[i] = 1;
          const fine = fbm(x / 8, y / 8, 3) - 0.5;
          const grit = vn(x / 1.8, y / 1.8) - 0.5;
          if (k === OPEN || k === RUBBLE) {
            // A tunnel: steel back wall in panels, a rib along it, a pipe under the roof, a grated floor.
            let zz = -30;
            const wear = fbm(x / 17, y / 17, 4);
            const rust = smooth(0.56, 0.8, fbm(x / 9 + 30, y / 26, 3)) * 0.75;
            let v = 0.075 + wear * 0.075;
            const seam = Math.min(fx, C - fx) < 1 || Math.abs(fy - 27) < 0.8;
            if (seam) {
              zz -= 2.2;
              v *= 0.5;
            } else if (Math.min(fx, C - fx) > 3 && Math.min(fx, C - fx) < 5.2 && (Math.abs(fy - 20) < 1.1 || Math.abs(fy - 34) < 1.1)) zz += 1.6;
            const roof = solid(kindAt(c, r - 1));
            const floor = solid(kindAt(c, r + 1));
            if (roof && fy > 6 && fy < 13) {
              const u = (fy - 9.5) / 3.5;
              zz = -24 + Math.sqrt(Math.max(0, 1 - u * u)) * 6 + (Math.abs(fx - 20) < 2.4 ? 1.6 : 0);
              v = 0.19;
            }
            if (floor && fy > C - 7) {
              zz = -12 - (Math.floor(fx / 4) % 2 ? 2.5 : 0);
              v = 0.2;
            }
            z[i] = zz;
            S.alb[j] = v * (1 + rust * 0.9);
            S.alb[j + 1] = v * (1.03 - rust * 0.25);
            S.alb[j + 2] = v * (1.14 - rust * 0.62);
            S.gloss[i] = 0.35 * (1 - rust);
            if (k === RUBBLE) {
              plates(x / 13, y / 13, pl);
              const up = smooth(0.1, 0.55, fy / C + (vn(x / 8, 3) - 0.5) * 0.5);
              if (up > 0.2) {
                z[i] = -26 + pl[1] * 14 * up + Math.min(1, pl[0] * 5) * 5;
                for (let q = 0; q < 3; q++) S.alb[j + q] = [0.4, 0.31, 0.25][q] * (0.7 + pl[1] * 0.5);
                S.gloss[i] = 0;
              }
            }
            continue;
          }
          // Rock in beds, each standing out or worn back by its own amount, broken into blocks.
          const b = y + Math.sin(x / 210 + 1) * 16 + (fbm(x / 90, y / 90, 3) - 0.5) * 54;
          const lay = b / 23 + (vn(b / 50, 7) - 0.5) * 0.9;
          const li = Math.floor(lay);
          const lf = lay - li;
          const hard = h2(li * 5 + 3, 17);
          const next = h2((li + 1) * 5 + 3, 17);
          const step = smooth(0.8, 1, lf);
          plates(x / 58 + li * 0.37 + (vn(x / 16, y / 16) - 0.5) * 0.4, b / 40, pl);
          const crack = 1 - smooth(0, 0.07, pl[0]);
          let zz = (hard + (next - hard) * step) * 8 + pl[1] * 4 - crack * 4 + fine * 5 + grit * 0.9 + (fbm(x / 50, y / 50, 3) - 0.5) * 8;
          const soft = 1 - smooth(0, 11, de);
          zz -= soft * soft * 9;
          const tone = 0.62 + hard * 0.55 + (pl[1] - 0.5) * 0.24 + fine * 0.5;
          const pale = smooth(0.8, 0.94, hard);
          let cr = (0.3 + pale * 0.09) * tone;
          let cg = (0.235 + pale * 0.09) * tone;
          let cb = (0.205 + pale * 0.08) * tone;
          const dark = 1 - crack * 0.55;
          cr *= dark;
          cg *= dark;
          cb *= dark;
          const iron = smooth(0.54, 0.7, fbm(x / 80 + 9, y / 80 + 60, 3));
          cr *= 1 + iron * 0.2;
          cb *= 1 - iron * 0.25;
          S.gloss[i] = 0.06;
          // Ore and crystal: seams along the beds, thickest at the middle of a rich cell.
          const vc = Math.floor(x / C - 0.5);
          const vr = Math.floor(y / C - 0.5);
          const ux = x / C - 0.5 - vc;
          const uy = y / C - 0.5 - vr;
          let m1 = 0;
          let m2 = 0;
          for (let q = 0; q < 4; q++) {
            const kv = veinAt(vc + (q & 1), vr + (q >> 1));
            if (!kv) continue;
            const wt = (q & 1 ? ux : 1 - ux) * (q >> 1 ? uy : 1 - uy);
            if (kv === 1) m1 += wt;
            else m2 += wt;
          }
          const m = m1 + m2;
          if (m > 0.12) {
            const ridge = 1 - Math.abs(fbm(x / 24 + 3, b / 12, 3) * 2 - 1) * 4.2;
            plates(x / 7.5, y / 7.5, pl);
            const lump = pl[1] > 0.52 ? smooth(0.02, 0.16, pl[0]) : 0;
            const g = smooth(0.15, 0.75, ridge * m * 1.7) * lump;
            if (g > 0.02) {
              zz += g * (3 + pl[1] * 4) + ((x / 7.5 - pl[2]) * (pl[1] - 0.7) + (y / 7.5 - pl[3]) * (pl[1] - 0.9)) * 9 * g;
              const cy = m2 > m1;
              const e = (0.25 + 0.75 * ((pl[1] * 7) % 1)) * g;
              cr += ((cy ? 0.3 : 0.85) - cr) * g;
              cg += ((cy ? 0.75 : 0.4) - cg) * g;
              cb += ((cy ? 0.85 : 0.14) - cb) * g;
              S.emi[j] = (cy ? 0.05 : 0.95) * e;
              S.emi[j + 1] = (cy ? 0.7 : 0.26) * e;
              S.emi[j + 2] = (cy ? 0.95 : 0.03) * e;
              S.gloss[i] = 0.8 * g;
            }
          }
          z[i] = zz;
          S.alb[j] = cr * 1.55;
          S.alb[j + 1] = cg * 1.55;
          S.alb[j + 2] = cb * 1.55;
          // The red sky reaches the clifftop and the face; the inside of the rock has only its lamps.
          const face = F.face[clamp(r - SKY, 0, B.ROCK - 1)] * C - x;
          const near = Math.min(Math.max(0, face), Math.max(0, y - SKY * C) * 1.1);
          S.sun[i] = 0.17 + 0.83 * Math.exp(-near / 70);
        }
      }
      // Facing and shade.
      const b1 = R.blur(z, w, h, 4);
      const b2 = R.blur(z, w, h, 13);
      for (let gy = 0; gy < h; gy++) {
        for (let gx = 0; gx < w; gx++) {
          const i = gy * w + gx;
          if (!S.on[i]) continue;
          const nx = clamp((z[gx ? i - 1 : i] - z[gx < w - 1 ? i + 1 : i]) * 0.5, -2.4, 2.4);
          const ny = clamp((z[gy ? i - w : i] - z[gy < h - 1 ? i + w : i]) * 0.5, -2.4, 2.4);
          const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
          const j = i * 3;
          S.nrm[j] = nx * l;
          S.nrm[j + 1] = ny * l;
          S.nrm[j + 2] = l;
          S.pos[j] = X + gx;
          S.pos[j + 1] = Y + gy;
          S.pos[j + 2] = z[i];
          S.ao[i] = clamp(1 - Math.max(0, b1[i] - z[i]) * 0.05 - Math.max(0, b2[i] - z[i]) * 0.034, 0.16, 1.1);
        }
      }
      // Lamps in the tunnels, the core, and what the seams give off.
      for (let r = pr0 - 1; r <= r1 + PAD + 1; r++) {
        for (let c = pc0 - 1; c <= c1 + PAD + 1; c++) {
          const k = kindAt(c, r);
          if (k === OPEN && solid(kindAt(c, r - 1)) && hash(c * 3, r * 5) < 0.4) lights.push({ x: (c + 0.5) * C, y: r * C + 12, z: -8, r: 104, col: [1, 0.62, 0.27], a: 2.1 });
          const v = veinAt(c, r);
          if (v) lights.push({ x: (c + 0.5) * C, y: (r + 0.5) * C, z: 20, r: 58, col: v === 1 ? [1, 0.4, 0.1] : [0.25, 0.85, 1], a: 0.7 });
        }
      }
      const core = F.rooms.find((q) => q.type === 'core');
      if (core) lights.push({ x: (core.c + core.w / 2) * C, y: (core.r + core.h / 2) * C, z: 34, r: 250, col: [0.2, 0.8, 1], a: 1.7 });
      const lit = R.light(S, { scale: 1, ox: X, oy: Y, ambient: [0.17, 0.165, 0.225], sunDir: [0.66, -0.52, 0.5], sunCol: [1.25, 0.5, 0.33], lights, expose: 0.74 });
      const sx = PAD * C;
      const sw = (c1 - c0 + 1) * C;
      const sh = (r1 - r0 + 1) * C;
      const dx = (c0 + LEFT) * C;
      const dy = (r0 - R0) * C;
      const t = cv.getContext('2d');
      t.clearRect(dx, dy, sw, sh);
      t.drawImage(lit.cv, sx, sx, sw, sh, dx, dy, sw, sh);
      dirs.forEach((d, k) => {
        const q = d.getContext('2d');
        q.drawImage(lit.dirs[k], sx / 2, sx / 2, sw / 2, sh / 2, dx / 2, dy / 2, sw / 2, sh / 2);
      });
    }

    function lampList() {
      view.lamps.length = 0;
      for (let r = 0; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          if (F.kind[r * GW + c] === OPEN && solid(kindAt(c, r - 1)) && hash(c * 3, r * 5) < 0.4) view.lamps.push({ x: c * C + C / 2, y: r * C + 9, f: hash(c, r * 9) });
        }
      }
    }

    /** Everything at first; after that only the cells that changed and the ones beside them. */
    view.update = () => {
      if (!was) {
        for (let r = R0; r < R0 + ROWS; r += 9) for (let c = -LEFT; c < GW; c += 11) patch(c, r, Math.min(GW - 1, c + 10), Math.min(R0 + ROWS - 1, r + 8));
      } else {
        let c0 = 99;
        let c1 = -99;
        let r0 = 99;
        let r1 = -99;
        for (let i = 0; i < was.length; i++) {
          if (was[i] === F.kind[i]) continue;
          const c = i % GW;
          const r = (i / GW) | 0;
          c0 = Math.min(c0, c);
          c1 = Math.max(c1, c);
          r0 = Math.min(r0, r);
          r1 = Math.max(r1, r);
        }
        if (c1 >= 0) patch(Math.max(-LEFT, c0 - 2), Math.max(R0, r0 - 2), Math.min(GW - 1, c1 + 2), Math.min(R0 + ROWS - 1, r1 + 2));
      }
      was = F.kind.slice();
      lampList();
      view.ver = F.ver;
      return view;
    };
    return view;
  }

  // ---------------------------------------------------------------- rooms
  let shade = null;
  /** Depth for a room: dark into its corners, light down from its lamps, and a lit steel edge. */
  function roomShade(g, x, y, w, h, lit) {
    if (!shade) {
      shade = document.createElement('canvas');
      shade.width = shade.height = 96;
      const c = shade.getContext('2d');
      const gr = c.createRadialGradient(48, 34, 14, 48, 44, 70);
      gr.addColorStop(0, 'rgba(6,3,8,0)');
      gr.addColorStop(0.6, 'rgba(6,3,8,0.22)');
      gr.addColorStop(1, 'rgba(6,3,8,0.78)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 96, 96);
    }
    g.drawImage(shade, x + 1, y + 1, w - 2, h - 2);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(x + 1, y + h - 1.5, w - 2, 1.5);
    g.fillStyle = `rgba(255,214,160,${0.1 + 0.3 * lit})`;
    g.fillRect(x + 2, y + 1, w - 4, 1.2);
  }

  // ---------------------------------------------------------------- the far rim, where Swarmbreak is being fought
  const TURRETS = [-1180, -930, -700, -480, 760, 960, 1230, 1480];
  const RISE = 118;
  let ridge = null;
  let rim = null;
  /** Behind the holds: a ridge with a rim road, its turrets, and the swarm coming along it. Coordinates are the far layer's own. */
  function farWar(g, L, mid, t, glow) {
    const y = L.top - RISE;
    if (!ridge) {
      ridge = new Path2D();
      rim = new Path2D();
      const { vn } = WG.relief;
      for (const dir of [-1, 1]) {
        const x0 = mid + dir * 5200;
        const x1 = mid + dir * 392;
        ridge.moveTo(x0, y + 1900);
        ridge.lineTo(x0, y);
        rim.moveTo(x0, y);
        for (let q = 0; q <= 1; q += 0.01) {
          const tx = x0 + (x1 - x0) * q;
          const ty = y + (vn(tx / 60, 5) - 0.5) * 9 + (vn(tx / 17, 9) - 0.5) * 5;
          ridge.lineTo(tx, ty);
          rim.lineTo(tx, ty);
        }
        for (let q = 0; q < 1900; q += 34) {
          const jut = (vn(q / 90, dir * 7 + 40) - 0.35) * 120 + (Math.floor(q / 136) % 2) * 26 + q * 0.09;
          ridge.lineTo(x1 + dir * Math.max(0, jut), y + q);
          if (q < 420) rim.lineTo(x1 + dir * Math.max(0, jut), y + q);
        }
        ridge.closePath();
      }
    }
    // The ridge: pale with distance and red from the sky at the top, gone into the smog below.
    const gr = g.createLinearGradient(0, y, 0, y + 900);
    gr.addColorStop(0, '#26120f');
    gr.addColorStop(0.1, '#1d0e0f');
    gr.addColorStop(0.5, '#150b0d');
    gr.addColorStop(1, '#090507');
    g.fillStyle = gr;
    g.fill(ridge);
    g.strokeStyle = 'rgba(255,120,76,0.3)';
    g.lineWidth = 3;
    g.stroke(rim);
    for (let k = 0; k < TURRETS.length; k++) {
      const x = mid + TURRETS[k];
      const side = TURRETS[k] < 0 ? -1 : 1;
      g.fillStyle = '#0c0608';
      g.fillRect(x - 21, y - 26, 42, 32);
      g.fillRect(x - 13, y - 41, 26, 17);
      g.fillRect(x - 28, y - 5, 56, 9);
      g.save();
      g.translate(x, y - 34);
      const aim = -0.22 + Math.sin(t * 0.7 + k * 2) * 0.14;
      g.scale(-side, 1);
      g.rotate(aim);
      g.fillRect(0, -7, 42, 4);
      g.fillRect(0, 2, 42, 4);
      const beat = (t * (1.6 + (k % 3) * 0.5) + k * 0.37) % 3.4;
      if (beat < 1.5) {
        const on = Math.sin(t * 46 + k) > 0;
        if (on) {
          g.globalCompositeOperation = 'lighter';
          glow(g, 48, 0, 48, '#ffb547', 1);
          g.strokeStyle = 'rgba(255,200,120,0.75)';
          g.lineWidth = 2.4;
          g.beginPath();
          g.moveTo(48, 0);
          g.lineTo(190 + (k % 4) * 40, 34 + (k % 3) * 12);
          g.stroke();
          g.globalCompositeOperation = 'source-over';
        }
      }
      g.restore();
      g.fillStyle = '#ffb547';
      g.fillRect(x - 5, y - 17, 10, 3);
      glow(g, x, y - 15, 34, '#ffb547', 0.55);
    }
    // The swarm: a low, seething line of backs and eyes along the ridge.
    for (const dir of [-1, 1]) {
      for (let k = 0; k < 90; k++) {
        const u = (k * 0.618 + t * 0.012 * (1 + (k % 5) * 0.12)) % 1;
        const x = mid + dir * (1720 - u * 1330);
        const s = 5 + ((k * 7) % 5) * 1.6 + (k % 23 === 0 ? 17 : 0);
        const hop = Math.abs(Math.sin(t * 7 + k * 1.7)) * 2.4;
        g.fillStyle = '#090609';
        g.beginPath();
        g.ellipse(x, y - s * 0.45 - hop, s, s * 0.62, 0, 0, 7);
        g.fill();
        if (k % 3 === 0) {
          g.fillStyle = '#b6f24a';
          g.fillRect(x - dir * s * 0.5 - 1.5, y - s * 0.6 - hop, 3, 2.4);
        }
      }
      glow(g, mid + dir * 1650, y - 4, 210, '#6fbf2a', 0.4 + 0.08 * Math.sin(t * 1.7));
    }
    // Shells landing among them.
    for (let k = 0; k < 4; k++) {
      const p = t * 0.5 + k * 0.29;
      const f = p % 1;
      const seed = Math.floor(p) * 13 + k * 31;
      const x = mid + (seed % 2 ? 1 : -1) * (620 + ((seed * 97) % 900));
      if (f < 0.35) {
        const a = 1 - f / 0.35;
        glow(g, x, y - 12, 110 * (1.1 - a * 0.4), '#ff8a3a', a);
        glow(g, x, y - 10, 34, '#fff0c8', a * a);
      }
    }
  }

  /** The sky over the chasm: a low, swollen sun behind bands of smog. */
  function sky(g, sx, sy, z, cw, ch, hy) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const R1 = 520 * z;
    let gr = g.createRadialGradient(sx, sy, 0, sx, sy, R1);
    gr.addColorStop(0, 'rgba(255,120,66,0.5)');
    gr.addColorStop(0.25, 'rgba(210,70,44,0.24)');
    gr.addColorStop(1, 'rgba(120,30,30,0)');
    g.fillStyle = gr;
    g.fillRect(sx - R1, sy - R1, R1 * 2, R1 * 2);
    g.restore();
    const r = 74 * z;
    gr = g.createLinearGradient(0, sy - r, 0, sy + r);
    gr.addColorStop(0, 'rgba(255,190,130,0.85)');
    gr.addColorStop(1, 'rgba(255,92,60,0.5)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(sx, sy, r, 0, 7);
    g.fill();
    const { fbm } = WG.relief;
    for (let k = 0; k < 9; k++) {
      const y = hy - (430 - k * 47) * z;
      const h = (16 + (k % 3) * 12) * z;
      g.fillStyle = `rgba(${44 - k * 2},${18 + k},${22 + k},${0.2 + k * 0.03})`;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= cw + 40; x += 40) g.lineTo(x, y + (fbm(x / (170 * z) + k * 9, k, 3) - 0.5) * 60 * z);
      for (let x = cw + 40; x >= 0; x -= 40) g.lineTo(x, y + h + (fbm(x / (120 * z) + k * 5, k + 30, 3) - 0.5) * 70 * z);
      g.fill();
    }
  }

  WG.holdRelief = { create, roomShade, farWar, sky };
})();
