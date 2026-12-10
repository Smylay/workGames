// Blackseam renderer: a software raycaster into a 320 x 200 buffer of palette indices turned into colours through
// light tables (so far-away things fall into darker bands, like a 90s engine). The 3D view is 320 x 168 with the
// status bar below. Walls are drawn per column, floors and ceilings per row, sprites as z-tested billboards.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.makeRenderer = function makeRenderer() {
    const art = BS.art;
    const built = art.build();
    const W = 320;
    const H = 200;
    const VH = 168; // height of the 3D view; the status bar takes the other 32 rows
    const T = 1.0; // tan(half the horizontal field of view): 90 degrees
    const PIXEL_ASPECT = 1.2; // 320 x 200 is shown at 4:3, so a pixel is 1.2 times taller than wide
    const ROWS = W / (2 * T) / PIXEL_ASPECT; // rows a one-unit-tall thing spans at distance 1
    const FALL = 1.7; // light levels lost per cell of distance
    const BLACK = 0xff000000;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    const image = g.createImageData(W, H);
    const buf = new Uint32Array(image.data.buffer);
    const zbuf = new Float32Array(W);
    const colAng = new Float32Array(W);
    for (let x = 0; x < W; x++) colAng[x] = Math.atan(T * ((2 * (x + 0.5)) / W - 1));
    let cmSet = built.colormaps[0];
    const flatCur = [];
    const FONT = art.FONT_5X7;
    const clampL = (l) => (l < 0 ? 0 : l > 31 ? 31 : l | 0);

    /** Draw the 3D view. world: parsed level arrays + doors; cam: { x, y, angle, bob, tint, flash }; list: sprite drawables. */
    function render(world, cam, list) {
      cmSet = built.colormaps[cam.tint | 0];
      const { w: mw, h: mh, solid, wall, floor, ceil, dark, doorAt, doors } = world;
      const px = cam.x;
      const py = cam.y;
      const dirX = Math.cos(cam.angle);
      const dirY = Math.sin(cam.angle);
      const plX = -dirY * T;
      const plY = dirX * T;
      const horizon = (VH >> 1) + (cam.bob | 0);
      const flash = cam.flash || 0;
      const anim = ((world.time || 0) * 3) | 0;
      for (let i = 1; i < built.flats.length; i++) flatCur[i] = built.flatFrames[i] ? built.flatFrames[i][anim & 3] : built.flats[i];

      // ---- floor and ceiling, row by row (eye height decides how far away each row is)
      const eye = cam.eye == null ? 0.5 : cam.eye;
      const floorRows = eye * ROWS;
      const ceilRows = (1 - eye) * ROWS;
      const maxP = Math.max(VH - 1 - horizon, horizon);
      const skyBase = (cam.angle * 256) / (Math.PI / 2);
      const skyRow = cmSet[5];
      for (let p = 1; p <= maxP; p++) {
        const yF = horizon + p;
        const yC = horizon - p;
        if (yF < VH) {
          const rowDist = floorRows / p;
          const dd = rowDist * FALL - flash;
          let fx = px + rowDist * (dirX - plX);
          let fy = py + rowDist * (dirY - plY);
          const sx = (rowDist * 2 * plX) / W;
          const sy = (rowDist * 2 * plY) / W;
          const oF = yF * W;
          for (let x = 0; x < W; x++, fx += sx, fy += sy) {
            const cx = Math.floor(fx);
            const cy = Math.floor(fy);
            if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) {
              buf[oF + x] = BLACK;
              continue;
            }
            const ci = cy * mw + cx;
            const row = cmSet[clampL(dark[ci] + dd)];
            const ti = (((fy - cy) * 64) << 6) | ((fx - cx) * 64);
            buf[oF + x] = row[flatCur[floor[ci]][ti]];
          }
        }
        if (yC >= 0) {
          const rowDist = ceilRows / p;
          const dd = rowDist * FALL - flash;
          let fx = px + rowDist * (dirX - plX);
          let fy = py + rowDist * (dirY - plY);
          const sx = (rowDist * 2 * plX) / W;
          const sy = (rowDist * 2 * plY) / W;
          const oC = yC * W;
          const skyV = Math.min(63, ((yC * 64) / (VH * 0.5)) | 0) * 256;
          for (let x = 0; x < W; x++, fx += sx, fy += sy) {
            const cx = Math.floor(fx);
            const cy = Math.floor(fy);
            if (cx < 0 || cy < 0 || cx >= mw || cy >= mh) {
              buf[oC + x] = BLACK;
              continue;
            }
            const ci = cy * mw + cx;
            const ct = ceil[ci];
            if (ct === 11) buf[oC + x] = skyRow[built.sky[skyV + ((((skyBase + (colAng[x] * 256) / (Math.PI / 2)) | 0) & 255))]];
            else {
              const row = cmSet[clampL(dark[ci] + dd)];
              const ti = (((fy - cy) * 64) << 6) | ((fx - cx) * 64);
              buf[oC + x] = row[flatCur[ct][ti]];
            }
          }
        }
      }

      // ---- walls, column by column (DDA through the grid)
      for (let x = 0; x < W; x++) {
        const camX = (2 * x) / W - 1;
        const rdx = dirX + plX * camX;
        const rdy = dirY + plY * camX;
        let mx = Math.floor(px);
        let my = Math.floor(py);
        const ddx = rdx === 0 ? 1e30 : Math.abs(1 / rdx);
        const ddy = rdy === 0 ? 1e30 : Math.abs(1 / rdy);
        let stepX;
        let stepY;
        let sdx;
        let sdy;
        if (rdx < 0) {
          stepX = -1;
          sdx = (px - mx) * ddx;
        } else {
          stepX = 1;
          sdx = (mx + 1 - px) * ddx;
        }
        if (rdy < 0) {
          stepY = -1;
          sdy = (py - my) * ddy;
        } else {
          stepY = 1;
          sdy = (my + 1 - py) * ddy;
        }
        let side = 0;
        let hit = false;
        let perp = 0;
        let u = 0;
        let texId = 0;
        let prev = my * mw + mx;
        for (let guard = 0; guard < 96; guard++) {
          if (sdx < sdy) {
            sdx += ddx;
            mx += stepX;
            side = 0;
          } else {
            sdy += ddy;
            my += stepY;
            side = 1;
          }
          if (mx < 0 || my < 0 || mx >= mw || my >= mh) break;
          const ci = my * mw + mx;
          const s = solid[ci];
          if (s === 0) {
            prev = ci;
            continue;
          }
          if (s === 1) {
            perp = side === 0 ? sdx - ddx : sdy - ddy;
            const wx = side === 0 ? py + perp * rdy : px + perp * rdx;
            u = wx - Math.floor(wx);
            texId = wall[ci];
            hit = true;
            break;
          }
          // a door: either a thin slab mid-cell, or (secret doors) flush with the wall face
          const d = doors[doorAt[ci] - 1];
          if ((d.axis === 0) !== (side === 1)) {
            prev = ci;
            continue;
          }
          if (d.secret) {
            perp = side === 0 ? sdx - ddx : sdy - ddy;
            const wx = side === 0 ? py + perp * rdy : px + perp * rdx;
            const f = wx - Math.floor(wx);
            if (f < d.open) {
              prev = ci;
              continue;
            }
            u = f - d.open;
            texId = d.tex;
            hit = true;
            break;
          }
          if (d.axis === 0) {
            const t = (my + 0.5 - py) / rdy;
            const hx = px + t * rdx;
            if (hx < mx || hx >= mx + 1 || hx - mx < d.open) {
              prev = ci;
              continue;
            }
            perp = t;
            u = hx - mx - d.open;
          } else {
            const t = (mx + 0.5 - px) / rdx;
            const hy = py + t * rdy;
            if (hy < my || hy >= my + 1 || hy - my < d.open) {
              prev = ci;
              continue;
            }
            perp = t;
            u = hy - my - d.open;
          }
          texId = d.tex;
          hit = true;
          break;
        }
        if (!hit) {
          zbuf[x] = 1e9;
          continue;
        }
        zbuf[x] = perp;
        const tex = built.walls[texId];
        let texX = (u * 64) | 0;
        if ((side === 0 && rdx > 0) || (side === 1 && rdy < 0)) texX = 63 - texX;
        if (texX < 0) texX = 0;
        else if (texX > 63) texX = 63;
        const lineH = ROWS / perp;
        const top = horizon - lineH * (1 - eye);
        const y0 = Math.max(0, Math.floor(top + 0.5));
        const y1 = Math.min(VH - 1, Math.floor(top + lineH - 0.5));
        const step = 64 / lineH;
        let tp = (y0 - top) * step;
        const row = cmSet[clampL(dark[prev] + (side ? 2 : 0) + perp * FALL - flash)];
        for (let y = y0; y <= y1; y++) {
          buf[y * W + x] = row[tex[((tp | 0) & 63) * 64 + texX]];
          tp += step;
        }
      }

      // ---- sprites, far to near
      const invDet = -1 / T;
      for (const sp of list) sp.d2 = (sp.x - px) * (sp.x - px) + (sp.y - py) * (sp.y - py);
      list.sort((a, b) => b.d2 - a.d2);
      for (const sp of list) {
        const rx = sp.x - px;
        const ry = sp.y - py;
        const ty = invDet * (-plY * rx + plX * ry);
        if (ty < 0.1) continue;
        const tx = invDet * (dirY * rx - dirX * ry);
        const sxc = (W / 2) * (1 + tx / ty);
        const hRows = (ROWS * sp.sh) / ty;
        const wCols = ((W / (2 * T)) * sp.sw) / ty;
        const bottom = horizon + ((eye - sp.z) * ROWS) / ty;
        const top = bottom - hRows;
        const left = sxc - wCols / 2;
        const x0 = Math.max(0, Math.floor(left));
        const x1 = Math.min(W - 1, Math.floor(left + wCols));
        if (x1 < x0) continue;
        const y0 = Math.max(0, Math.floor(top));
        const y1 = Math.min(VH - 1, Math.floor(bottom));
        if (y1 < y0) continue;
        let l = 0;
        if (!sp.full) {
          const cx = Math.floor(sp.x);
          const cy = Math.floor(sp.y);
          l = clampL((cx >= 0 && cy >= 0 && cx < mw && cy < mh ? dark[cy * mw + cx] : 14) + ty * FALL - flash);
        }
        const row = cmSet[l];
        const s = sp.s;
        const sw = s.w;
        const sd = s.d;
        const uStep = sw / wCols;
        const vStep = s.h / hRows;
        for (let xx = x0; xx <= x1; xx++) {
          if (ty >= zbuf[xx]) continue;
          let su = ((xx + 0.5 - left) * uStep) | 0;
          if (su < 0 || su >= sw) continue;
          if (sp.flip) su = sw - 1 - su;
          let sv = (y0 + 0.5 - top) * vStep;
          for (let yy = y0; yy <= y1; yy++, sv += vStep) {
            const idx = sd[(sv | 0) * sw + su];
            if (idx) buf[yy * W + xx] = row[idx];
          }
        }
      }
    }

    // ---- 2D helpers for the weapon, status bar, menus and map (all in buffer pixels)
    function blit(s, x0, y0, lightRow = 0, flip = false) {
      const row = cmSet[lightRow];
      const sw = s.w;
      for (let j = 0; j < s.h; j++) {
        const y = y0 + j;
        if (y < 0 || y >= H) continue;
        for (let i = 0; i < sw; i++) {
          const x = x0 + i;
          if (x < 0 || x >= W) continue;
          const idx = s.d[j * sw + (flip ? sw - 1 - i : i)];
          if (idx) buf[y * W + x] = row[idx];
        }
      }
    }
    function fill(x0, y0, w, h, pal, lightRow = 0) {
      const col = cmSet[lightRow][pal];
      for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) buf[y * W + x] = col;
    }
    function plot(x, y, pal, lightRow = 0) {
      x |= 0;
      y |= 0;
      if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = cmSet[lightRow][pal];
    }
    function line(x0, y0, x1, y1, pal, lightRow = 0) {
      const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1;
      for (let i = 0; i <= n; i++) plot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, pal, lightRow);
    }
    /** 5x7 text; scale 2 for big numbers. shadow draws a dark copy one pixel down and right. */
    function text(str, x0, y0, pal, scale = 1, shadow = true) {
      const draw = (ox, oy, p) => {
        const col = cmSet[0][p];
        for (let i = 0; i < str.length; i++) {
          const gl = FONT[str[i].toUpperCase()] || FONT['?'];
          for (let cx = 0; cx < 5; cx++) {
            for (let cy = 0; cy < 7; cy++) {
              if (!(gl[cx] & (1 << cy))) continue;
              for (let sy = 0; sy < scale; sy++) {
                for (let sx = 0; sx < scale; sx++) {
                  const x = x0 + ox + (i * 6 + cx) * scale + sx;
                  const y = y0 + oy + cy * scale + sy;
                  if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = col;
                }
              }
            }
          }
        }
      };
      if (shadow) draw(scale, scale, art.c(art.R.stone, 1));
      draw(0, 0, pal);
    }
    function present(dst, dx, dy, dw, dh) {
      g.putImageData(image, 0, 0);
      dst.imageSmoothingEnabled = false;
      dst.drawImage(canvas, 0, 0, W, H, dx, dy, dw, dh);
    }
    /** Darken the whole view a notch (used behind menus-in-the-world such as the map). */
    function dim(y0, y1, amount) {
      for (let y = y0; y < y1; y++) {
        for (let x = 0; x < W; x++) {
          const v = buf[y * W + x];
          const r = ((v & 255) * amount) | 0;
          const gg = (((v >> 8) & 255) * amount) | 0;
          const b = (((v >> 16) & 255) * amount) | 0;
          buf[y * W + x] = 0xff000000 | (b << 16) | (gg << 8) | r;
        }
      }
    }
    return { W, H, VH, ROWS, T, render, blit, fill, plot, line, text, present, dim, buf, zbuf, canvas, built, setTint: (t) => (cmSet = built.colormaps[t | 0]) };
  };
})(window.WorkGames);
