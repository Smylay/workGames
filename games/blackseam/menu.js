// Blackseam's menus: the pictures on them. The title is a cutaway of the whole mine with one working to each level, and
// the cage rides to the one you pick. Everything is painted with the game's own palette, painter and textures (art.js).
//
//   const menu = BS.makeMenu(h, LEVELS)
//   menu.dress(el)                 the mine's textures as CSS variables on el, for style.css
//   menu.logo()                    the name, hewn in rock with the seam running through it
//   menu.face('dead')              the face from the corner of the screen
//   menu.mine({ value, unlocked, still, onPick })   { el, value, tick(dt), fit(height) }
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.makeMenu = function makeMenu(h, LEVELS) {
    const art = BS.art;
    const { R, c, PAL, Paint, M, hash, fbm, ridge, FONT_5X7: FONT } = art;
    const css = (p, a = 1) => `rgba(${PAL[p * 3]},${PAL[p * 3 + 1]},${PAL[p * 3 + 2]},${a})`;

    /** Palette numbers (0 is see-through) as a canvas. dim: 1 is as painted. */
    function toCanvas(d, w, hgt, dim = 1, solid = false) {
      const cv = h('canvas', { width: w, height: hgt });
      const g = cv.getContext('2d');
      const im = g.createImageData(w, hgt);
      for (let i = 0; i < w * hgt; i++) {
        const p = d[i];
        if (p || solid) im.data.set([PAL[p * 3] * dim, PAL[p * 3 + 1] * dim, PAL[p * 3 + 2] * dim, 255], i * 4);
      }
      g.putImageData(im, 0, 0);
      return cv;
    }

    function dress(el) {
      const { walls } = art.build();
      const put = (name, px, dim) => el.style.setProperty(name, `url(${toCanvas(px, 64, 64, dim, true).toDataURL()})`);
      put('--bs-plate', walls[4], 0.4);
      put('--bs-plate-lit', walls[4], 0.72);
      put('--bs-hazard', walls[9], 0.85);
      put('--bs-rock', walls[1], 0.5);
    }

    // ================================================================ the name
    function logo() {
      const word = 'BLACKSEAM';
      const K = 4;
      const STEP = 27;
      const w = word.length * STEP + 3;
      const hgt = 36;
      const P = new Paint(w, hgt);
      const at = (i, x, y) => {
        // Inside the letter: within a pixel and a bit of one of the squares of its 5 x 7 drawing
        const cols = FONT[word[i]];
        for (let cx = 0; cx < 5; cx++) {
          for (let cy = 0; cy < 7; cy++) {
            if (!(cols[cx] & (1 << cy))) continue;
            const dx = Math.max(cx * K - x, 0, x - (cx + 1) * K);
            const dy = Math.max(cy * K - y, 0, y - (cy + 1) * K);
            if (dx + dy < 1.6) return true;
          }
        }
        return false;
      };
      for (let i = 0; i < word.length; i++) {
        const x0 = 3 + i * STEP;
        P.part((x, y) => at(i, x - x0, y - 4), [x0 - 2, 2, x0 + 22, 34], R.bone, { bevel: 3.2, base: 8, gain: 13 });
      }
      // weather it, then run the seam through all nine letters
      for (let x = 0; x < w; x++) {
        const mid = 19 + Math.sin(x * 0.07) * 2.6 + (fbm(x & 63, 7, 5, 16) - 0.5) * 9;
        const half = 1.1 + fbm((x * 3) & 63, 40, 9, 16) * 2.3;
        for (let y = 0; y < hgt; y++) {
          const k = y * w + x;
          if (!P.d[k]) continue;
          const off = Math.abs(y - mid);
          if (off < half) P.d[k] = c(R.fire, 14 - off * 3.4);
          else if (off < half + 1.6) P.d[k] = c(R.stone, 1);
          else {
            const n = fbm(x & 63, (y * 2) & 63, 31, 16) - 0.5;
            const chip = ridge((x * 2) & 63, (y * 2) & 63, 44, 32) > 0.965 ? -4 : 0;
            const ramp = P.d[k] >> 4;
            P.d[k] = c(ramp, (P.d[k] & 15) + n * 5 + chip + (y < 14 ? 1 : -1));
          }
        }
      }
      const cv = toCanvas(P.d, w, hgt);
      cv.className = 'bs-logo__art';
      cv.setAttribute('aria-hidden', 'true');
      return h('span', { class: 'bs-logo' }, cv, h('span', { class: 'bs-sr' }, 'Blackseam'));
    }

    function face(name) {
      const s = BS.sprites.build().faces[name];
      const cv = toCanvas(s.d, s.w, s.h);
      cv.className = 'bs-face';
      cv.setAttribute('aria-hidden', 'true');
      return cv;
    }

    // ================================================================ the mine, cut open
    const W = 240;
    const H = 274;
    const SHAFT = [113, 127];
    const GROUND = 46;
    // Where each level is: its picture, where its name goes, and the height of the floor the cage stops at
    const ROOMS = [
      { x: 0, y: 14, w: W, h: 32, tx: 8, ty: 6 },
      { x: 8, y: 63, w: 105, h: 26, tx: 9, ty: 54 },
      { x: 127, y: 91, w: 105, h: 26, tx: 134, ty: 82 },
      { x: 8, y: 119, w: 105, h: 26, tx: 9, ty: 110 },
      { x: 127, y: 147, w: 105, h: 26, tx: 134, ty: 138 },
      { x: 8, y: 175, w: 105, h: 26, tx: 9, ty: 166 },
      { x: 127, y: 203, w: 105, h: 26, tx: 134, ty: 194 },
      { x: 22, y: 234, w: 196, h: 34, tx: 9, ty: 225 },
    ];
    const floorOf = (i) => (i === 7 ? 233 : ROOMS[i].y + ROOMS[i].h - 2); // the last stop is above its roof

    let still = null;
    /** All that never moves, painted once. */
    function backdrop() {
      if (still) return still;
      const P = new Paint(W, H);
      const { walls } = art.build();
      // night over the pithead
      for (let y = 0; y < GROUND; y++) {
        for (let x = 0; x < W; x++) {
          const cloud = fbm((x >> 1) & 63, (y * 2) & 63, 12, 32);
          P.d[y * W + x] = c(R.steel, 1.2 + y / 26 + (cloud > 0.56 ? 1.3 : 0) + (hash(x & 3, y & 3, 2) - 0.5));
          if (hash(x, y, 77) > 0.9945 && y < 34 && cloud < 0.56) P.d[y * W + x] = c(R.bone, 9 + hash(x, y, 3) * 6);
        }
      }
      P.shape(M.ell(203, 13, 7, 7), R.bone, { bevel: 6, base: 12, gain: 5 });
      for (const [x, y] of [[200, 11], [205, 15], [202, 16]]) P.px(x, y, c(R.bone, 9));
      // spoil heaps
      for (let x = 0; x < W; x++) {
        const top = 40 - Math.max(0, 16 - Math.abs(x - 214) * 0.62) - Math.max(0, 9 - Math.abs(x - 176) * 0.5) + (fbm(x & 63, 3, 8, 8) - 0.5) * 3;
        if (x > 150) for (let y = Math.round(top); y < GROUND; y++) P.d[y * W + x] = c(R.stone, 2 + (y - top < 1.5 ? 2 : 0) + hash(x, y, 5) * 1.4);
      }
      // rock, getting hotter on the way down, with the seam in it
      for (let y = GROUND; y < H; y++) {
        const deep = (y - GROUND) / (H - GROUND);
        for (let x = 0; x < W; x++) {
          const n = fbm(x & 63, y & 63, 21, 32);
          const crack = ridge(x & 63, y & 63, 71, 32);
          const seam = Math.abs(y - (100 + x * 0.16 + Math.sin(x * 0.05) * 5)) < 3.4 || Math.abs(y - (206 - x * 0.1 + Math.sin(x * 0.04 + 2) * 5)) < 4.2;
          let col = deep > 0.62 + (n - 0.5) * 0.5 ? c(R.rust, 2 + n * 4) : c(R.earth, 2.4 + n * 4.4);
          if (n > 0.55) col = c(R.stone, 2 + n * 4.4);
          const named = ROOMS.some((q) => y > q.ty - 3 && y < q.ty + 10 && x > q.tx - 3 && x < q.tx + 106);
          if (seam) col = !named && hash(x, y, 9) > 0.965 ? c(R.gold, 9) : c(R.stone, 0.6 + n * 1.6);
          if (crack > 0.985 && deep > 0.7 && !named) col = c(R.fire, 3 + deep * 6);
          if (y === GROUND) col = c(R.earth, 9);
          else if (y === GROUND + 1) col = c(R.earth, 6);
          P.d[y * W + x] = col;
        }
      }
      const wall = (room, tex, dim) => {
        const { x, y, w, h: hh } = room;
        for (let j = 0; j < hh; j++) {
          for (let i = 0; i < w; i++) {
            const edge = hash((x + i) >> 1, y, 3) * 2.4;
            if (j < edge) continue;
            const p = tex[((j * 2) & 63) * 64 + ((i * 2) & 63)];
            P.d[(y + j) * W + x + i] = c(p >> 4, (p & 15) * dim);
          }
        }
        // floor, and timber sets
        P.rect(x, y + hh - 2, w, 2, c(R.earth, 7));
        P.rect(x, y + hh - 1, w, 1, c(R.earth, 3));
      };
      const prop = (x, y, hh) => {
        P.rect(x, y, 3, hh, c(R.earth, 8));
        P.rect(x + 2, y, 1, hh, c(R.earth, 4));
        P.rect(x - 2, y, 7, 2, c(R.earth, 9));
      };
      const lamp = (x, y) => {
        P.rect(x, y - 3, 1, 3, c(R.stone, 5));
        P.rect(x - 1, y, 3, 1, c(R.gold, 8));
        P.rect(x - 1, y + 1, 3, 2, c(R.fire, 13));
      };
      // 1: the yard, the winding tower and the shed
      P.rect(20, 28, 44, 18, c(R.earth, 4));
      for (let k = 0; k < 11; k++) P.rect(20 + k * 4, 28, 1, 18, c(R.earth, 2));
      P.shape(M.poly([16, 29, 42, 17, 68, 29]), R.rust, { bevel: 3, base: 5, gain: 8 });
      P.rect(28, 33, 7, 6, c(R.fire, 12));
      P.rect(31, 33, 1, 6, c(R.earth, 3));
      P.rect(48, 34, 9, 12, c(R.stone, 1));
      for (const s of [-1, 1]) {
        P.line(120 + s * 15, 45, 120 + s * 5, 15, c(R.earth, 9), 2);
        P.line(120 + s * 15 + 1, 45, 120 + s * 5 + 1, 15, c(R.earth, 5), 1);
      }
      for (const [y, r] of [[22, 7], [31, 10], [39, 12]]) P.rect(120 - r, y, r * 2 + 1, 1, c(R.earth, 10));
      P.line(110, 38, 128, 23, c(R.earth, 7), 1);
      P.line(130, 38, 112, 23, c(R.earth, 7), 1);
      P.rect(112, 13, 17, 2, c(R.earth, 11));
      P.shape(M.not(M.ell(120.5, 8.5, 6.6, 6.6), M.ell(120.5, 8.5, 4.8, 4.8)), R.bone, { bevel: 1, base: 9, gain: 6 });
      P.rect(83, 40, 9, 6, c(R.rust, 6));
      P.rect(82, 39, 11, 1, c(R.rust, 9));
      // the shaft
      for (let y = GROUND; y < 236; y++) {
        for (let x = SHAFT[0]; x < SHAFT[1]; x++) P.d[y * W + x] = c(R.stone, x === SHAFT[0] || x === SHAFT[1] - 1 ? 3 : 1);
        if (y % 9 === 0) P.rect(SHAFT[0], y, SHAFT[1] - SHAFT[0], 1, c(R.earth, 5));
      }
      // 2 to 7
      const tex = [null, walls[3], walls[1], walls[5], walls[4], walls[2], walls[6]];
      for (let i = 1; i < 7; i++) {
        const q = ROOMS[i];
        wall(q, tex[i], i === 6 ? 0.5 : 0.42);
        const left = q.x < 100;
        for (const x of left ? [q.x + 4, q.x + 66] : [q.x + 36, q.x + 98]) prop(x, q.y + 2, q.h - 4);
        lamp(left ? q.x + 90 : q.x + 14, q.y + 4);
      }
      let q = ROOMS[1]; // the shift bells on their beam
      P.rect(q.x + 16, q.y + 5, 44, 2, c(R.earth, 10));
      q = ROOMS[2]; // the mouth of the air shaft and the fan's housing
      P.rect(q.x + 48, q.y + 1, 40, 23, c(R.stone, 2));
      P.shape(M.not(M.ell(q.x + 68, q.y + 12.5, 11.5, 11.5), M.ell(q.x + 68, q.y + 12.5, 9.5, 9.5)), R.steel, { bevel: 1.5, base: 9, gain: 8 });
      q = ROOMS[3]; // the basins
      for (const x of [12, 40]) P.rect(q.x + x, q.y + 15, 24, 9, c(R.stone, 4));
      q = ROOMS[4]; // the stamps' frame, and the belt under it
      P.rect(q.x + 45, q.y + 2, 48, 3, c(R.steel, 8));
      for (const x of [45, 61, 77, 92]) P.rect(q.x + x, q.y + 2, 1, 20, c(R.steel, 6));
      P.rect(q.x + 43, q.y + 20, 52, 3, c(R.stone, 5));
      q = ROOMS[5]; // a desk, and the vault
      P.rect(q.x + 12, q.y + 16, 18, 2, c(R.earth, 11));
      P.rect(q.x + 13, q.y + 18, 2, 6, c(R.earth, 7));
      P.rect(q.x + 27, q.y + 18, 2, 6, c(R.earth, 7));
      P.rect(q.x + 17, q.y + 12, 1, 4, c(R.gold, 8));
      P.rect(q.x + 15, q.y + 10, 5, 2, c(R.moss, 11));
      P.shape(M.rect(q.x + 39, q.y + 3, 21, 21), R.steel, { bevel: 2.5, base: 7, gain: 9 });
      P.shape(M.ell(q.x + 49.5, q.y + 13.5, 6.4, 6.4), R.steel, { bevel: 3, base: 10, gain: 8 });
      q = ROOMS[6]; // rotten rock and a powder barrel
      for (let k = 0; k < 9; k++) P.shape(M.ell(q.x + 80 + (hash(k, 1, 4) - 0.5) * 24, q.y + 14 + (hash(k, 2, 4) - 0.5) * 16, 6, 5), R.stone, { bevel: 4, base: 5, gain: 9 });
      P.line(q.x + 72, q.y + 5, q.x + 80, q.y + 14, c(R.fire, 7), 1);
      P.line(q.x + 80, q.y + 14, q.x + 77, q.y + 22, c(R.fire, 6), 1);
      P.line(q.x + 80, q.y + 14, q.x + 90, q.y + 10, c(R.fire, 5), 1);
      P.shape(M.rect(q.x + 52, q.y + 14, 9, 10), R.rust, { bevel: 4, base: 8, gain: 10 });
      P.rect(q.x + 52, q.y + 17, 9, 1, c(R.stone, 3));
      // 8: the bottom, and what lives there
      q = ROOMS[7];
      for (let y = 0; y < q.h; y++) {
        for (let x = 0; x < q.w; x++) {
          const u = Math.abs(x / q.w - 0.5) * 2;
          const roof = 3 + u ** 3 * 14 + hash(x >> 2, 1, 6) * 3;
          if (y < roof) continue;
          P.d[(q.y + y) * W + q.x + x] = c(R.rust, 1.4 + fbm((x * 2) & 63, (y * 2) & 63, 55, 32) * 3.4 + (1 - u) * 1.6);
        }
      }
      P.rect(q.x + 6, q.y + q.h - 3, q.w - 12, 3, c(R.stone, 3));
      const m = 120;
      const y0 = q.y + 5;
      const dark = { bevel: 3, base: 4, gain: 8 };
      P.shape(M.rect(m - 9, y0 + 9, 18, 13), R.stone, dark);
      for (const s of [-1, 1]) {
        P.shape(M.rect(m + s * 6 - 3, y0 + 20, 6, 7), R.stone, dark);
        P.shape(M.cap(m + s * 10, y0 + 11, m + s * 17, y0 + 16, 3.2, 3), R.stone, dark);
        P.shape(M.cap(m + s * 17, y0 + 16, m + s * 16, y0 + 22, 3, 3.6), R.stone, dark);
      }
      P.shape(M.rect(m - 4, y0 + 2, 8, 8), R.stone, dark);
      P.rect(m - 6, y0 + 2, 12, 1, c(R.gold, 7));
      P.rect(m - 4, y0 - 1, 8, 3, c(R.gold, 9));
      P.rect(m - 1, y0, 2, 1, c(R.ice, 14));
      still = toCanvas(P.d, W, H, 1, true);
      return still;
    }

    function mine({ value = 0, unlocked = 1, still: quiet = false, onPick }) {
      const cv = h('canvas', { class: 'bs-mine__art', width: W, height: H, 'aria-hidden': 'true' });
      const g = cv.getContext('2d');
      const back = backdrop();
      let picked = value;
      let over = -1;
      let t = 0;
      let wait = 0;
      let cage = floorOf(picked);
      const rect = (x, y, w, hh, p, a) => {
        g.fillStyle = css(p, a);
        g.fillRect(Math.round(x), Math.round(y), w, hh);
      };
      const glow = (x, y, r, p, a) => {
        const s = g.createRadialGradient(x, y, 0, x, y, r);
        s.addColorStop(0, css(p, a));
        s.addColorStop(1, css(p, 0));
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = s;
        g.fillRect(x - r, y - r, r * 2, r * 2);
        g.globalCompositeOperation = 'source-over';
      };
      function write(str, x, y, p) {
        for (const [o, col] of [[1, 'rgba(4,3,2,0.9)'], [0, css(p)]]) {
          g.fillStyle = col;
          [...str].forEach((ch, i) => {
            const f = FONT[ch.toUpperCase()] || FONT['?'];
            for (let cx = 0; cx < 5; cx++) for (let cy = 0; cy < 7; cy++) if (f[cx] & (1 << cy)) g.fillRect(x + o + i * 6 + cx, y + o + cy, 1, 1);
          });
        }
      }
      /** What moves in each working: it says which machine the level is about. */
      const LIFE = [
        () => {
          const a = cage * 0.16;
          for (let k = 0; k < 6; k++) for (let n = 1; n < 5; n++) rect(120 + Math.cos(a + k * 1.047) * n, 8 + Math.sin(a + k * 1.047) * n, 1, 1, c(R.bone, 9));
          rect(120, 8, 1, 1, c(R.gold, 12));
          glow(31, 36, 16, c(R.fire, 11), 0.35 + Math.sin(t * 7) * 0.03);
        },
        (q) => [22, 36, 50].forEach((x, k) => {
          const rung = Math.max(0, Math.sin(t * 1.2 - k * 1.1)) ** 12;
          const dx = Math.round(Math.sin(t * 22) * 1.4 * rung);
          const X = q.x + x + dx;
          const Y = q.y + 8 + k * 2;
          rect(q.x + x + 2, q.y + 7, 1, k * 2 + 1, c(R.earth, 8));
          rect(X + 1, Y, 3, 1, c(R.gold, 12));
          rect(X, Y + 1, 5, 4, c(R.gold, 9 + rung * 5));
          rect(X - 1, Y + 5, 7, 1, c(R.gold, 11 + rung * 4));
          rect(X + 2, Y + 6, 1, 1, c(R.gold, 6));
        }),
        (q) => {
          for (let k = 0; k < 4; k++) for (let r = 1; r < 9; r++) {
            const a = t * 9 + k * 1.571 + r * 0.06;
            rect(q.x + 68 + Math.cos(a) * r - 0.5, q.y + 12.5 + Math.sin(a) * r - 0.5, r > 3 ? 2 : 1, r > 3 ? 2 : 1, c(R.steel, 12));
          }
          rect(q.x + 67, q.y + 12, 2, 2, c(R.gold, 11));
          for (let k = 0; k < 7; k++) rect(q.x + 22 + ((t * 46 + k * 23) % 42), q.y + 4 + ((k * 7) % 17), 4, 1, c(R.steel, 11), 0.35);
        },
        (q) => [12, 40].forEach((x, k) => {
          const top = Math.round(3 + Math.sin(t * 0.7 + k * 3) * 2.2);
          for (let i = 0; i < 24; i++) {
            const y = top + (Math.sin(t * 2 + i * 0.7 + k) > 0.4 ? 1 : 0);
            rect(q.x + x + i, q.y + 15 + y, 1, 9 - y, c(R.acid, 6 - y * 0.3));
            rect(q.x + x + i, q.y + 15 + y, 1, 1, c(R.acid, 11));
          }
          glow(q.x + x + 12, q.y + 17, 17, c(R.acid, 8), 0.3);
        }),
        (q) => [49, 65, 80].forEach((x, k) => {
          const u = (t * 0.7 + k * 0.33) % 1;
          const drop = Math.round(u < 0.75 ? 9 - (u / 0.75) * 9 : 9 * Math.min(1, (u - 0.75) * 9));
          rect(q.x + x + 3, q.y + 4, 3, drop, c(R.steel, 7));
          rect(q.x + x, q.y + 3 + drop, 9, 7, c(R.steel, 9));
          rect(q.x + x, q.y + 3 + drop, 9, 1, c(R.steel, 12));
          rect(q.x + x, q.y + 9 + drop, 9, 1, c(R.gold, 9));
          for (let i = 0; i < 4; i++) rect(q.x + 44 + ((t * 16 + i * 13 + k * 4) % 50), q.y + 20, 2, 1, c(R.stone, 10));
        }),
        (q) => {
          const a = Math.floor(t * 1.4) * 0.9;
          for (let r = 0; r < 5; r++) rect(q.x + 49.5 + Math.cos(a) * r - 0.5, q.y + 13.5 + Math.sin(a) * r - 0.5, 1, 1, c(R.gold, 13));
          rect(q.x + 48, q.y + 12, 3, 3, c(R.gold, 9));
          glow(q.x + 18, q.y + 13, 13, c(R.acid, 10), 0.26);
        },
        (q) => {
          const u = (t * 0.32) % 1.25;
          const x = q.x + 18 + Math.min(1, u) * 34;
          rect(x, q.y + 22, q.x + 52 - x, 1, c(R.earth, 11));
          if (u < 1) {
            rect(x - 1, q.y + 21, 2, 2, c(R.white, 15));
            for (let k = 0; k < 4; k++) rect(x + (hash(k, t * 30, 1) - 0.5) * 8, q.y + 21 - hash(k, t * 30, 2) * 6, 1, 1, c(R.fire, 13));
          }
          glow(x, q.y + 21, 14, c(R.fire, 12), u < 1 ? 0.6 : Math.max(0, 1.25 - u) * 4);
        },
        (q) => {
          const beat = 0.72 + 0.28 * Math.sin(t * 2.1);
          for (const [x, w] of [[q.x + 12, 50], [q.x + 134, 50]]) {
            for (let i = 0; i < w; i++) rect(x + i, q.y + q.h - 4 - (Math.sin(t * 1.3 + i * 0.5) > 0.5 ? 1 : 0), 1, 3, c(R.fire, 7 + Math.sin(i * 0.9 + t) * 2));
            glow(x + w / 2, q.y + q.h - 3, 34, c(R.fire, 7), 0.42);
          }
          const y = q.y + 5;
          rect(117, y + 12, 6, 7, c(R.fire, 9 + beat * 5));
          rect(118, y + 14, 4, 4, c(R.white, 9 + beat * 6));
          rect(119, y + 12, 1, 7, c(R.stone, 2));
          rect(117, y + 5, 2, 1, c(R.fire, 13));
          rect(121, y + 5, 2, 1, c(R.fire, 13));
          for (const [a, b] of [[112, 13], [113, 14], [113, 18], [126, 12], [125, 13], [126, 19], [105, 16], [135, 17]]) rect(a, y + b, 1, 2, c(R.fire, 8 + beat * 4));
          glow(120, y + 15, 40, c(R.fire, 9), 0.5 * beat);
        },
      ];

      function draw() {
        g.drawImage(back, 0, 0);
        ROOMS.forEach((q, i) => {
          if (i < unlocked) LIFE[i](q);
        });
        for (let i = 1; i < 7; i++) {
          const q = ROOMS[i];
          if (i < unlocked) glow(q.x < 100 ? q.x + 90 : q.x + 14, q.y + 6, 24, c(R.fire, 11), 0.5 + Math.sin(t * 8 + i * 9) * 0.03);
        }
        // those you are not looking at are darker; those you can't go to yet are dark, and not empty
        ROOMS.forEach((q, i) => {
          const a = i === picked ? 0 : i >= unlocked ? 0.78 : i === over ? 0.08 : 0.32;
          if (!a) return;
          g.fillStyle = `rgba(3,3,5,${i ? a : a * 0.6})`;
          if (i) g.fillRect(q.x, q.y, q.w, q.h);
          else g.fillRect(0, 0, W, GROUND);
          if (i < unlocked) return;
          for (let k = 0; k < 3; k++) {
            if (Math.sin(t * 0.6 + i * 2.3 + k * 1.9) < 0.2) continue;
            const ex = q.x + 14 + hash(i, k, 8) * (q.w - 34);
            const ey = q.y + 12 + hash(i, k, 9) * 6;
            rect(ex, ey, 1, 1, c(k ? R.ice : R.fire, 12));
            rect(ex + 3, ey, 1, 1, c(k ? R.ice : R.fire, 12));
          }
        });
        ROOMS.forEach((q, i) => {
          const open = i < unlocked;
          const name = `${i + 1} ${LEVELS[i].name}`;
          write(name, q.tx, q.ty, i === picked ? c(R.fire, 14) : open ? (i === over ? c(R.bone, 14) : c(R.bone, 10)) : c(R.stone, 6));
        });
        // the rope, the cage and you
        rect(120, 14, 1, cage - 14 - 13, c(R.stone, 9));
        const y = cage - 13;
        if (picked) glow(120, y + 6, 26, c(R.fire, 10), 0.45);
        rect(115, y, 11, 1, c(R.gold, 11));
        rect(115, y + 12, 11, 1, c(R.gold, 8));
        rect(115, y, 1, 13, c(R.gold, 9));
        rect(125, y, 1, 13, c(R.gold, 6));
        rect(118, y + 4, 5, 1, c(R.gold, 13));
        rect(119, y + 3, 3, 1, c(R.gold, 11));
        rect(120, y + 3, 1, 1, c(R.ice, 15));
        rect(119, y + 5, 3, 1, c(R.acid, 11));
        rect(118, y + 6, 5, 4, c(R.rust, 9));
        rect(118, y + 8, 5, 1, c(R.bone, 13));
        rect(118, y + 10, 2, 2, c(R.steel, 5));
        rect(121, y + 10, 2, 2, c(R.steel, 5));
      }

      const keys = ROOMS.map((q, i) => {
        const open = i < unlocked;
        const top = Math.min(q.y, q.ty) - 1;
        const b = h(
          'button',
          {
            type: 'button', role: 'radio', class: 'bs-mine__level', 'aria-checked': String(i === picked), disabled: !open,
            onclick: () => pick(i),
            style: `left:${(q.x / W) * 100}%;top:${(top / H) * 100}%;width:${(q.w / W) * 100}%;height:${((q.y + q.h - top) / H) * 100}%`,
          },
          `${i + 1}. ${LEVELS[i].name}${open ? '' : ', locked'}`,
        );
        b.addEventListener('pointerenter', () => (over = i));
        b.addEventListener('pointerleave', () => (over = -1));
        b.addEventListener('focus', () => (over = i));
        b.addEventListener('blur', () => (over = -1));
        return b;
      });
      function pick(i) {
        picked = i;
        keys.forEach((b, k) => {
          b.setAttribute('aria-checked', String(k === i));
          b.tabIndex = k === i ? 0 : -1;
        });
        if (quiet) {
          cage = floorOf(i);
          draw();
        }
        if (onPick) onPick(i);
      }
      const el = h('div', { class: 'bs-mine', role: 'radiogroup', 'aria-label': 'Level' }, cv, ...keys);
      el.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const i = Math.max(0, Math.min(unlocked - 1, picked + step));
        pick(i);
        keys[i].focus({ preventScroll: true });
      });
      pick(picked);
      draw();
      return {
        el,
        get value() {
          return picked;
        },
        /** Whole screen pixels to each painted one, as many as fit in this much room. */
        fit(width, height) {
          const dpr = window.devicePixelRatio || 1;
          const room = Math.min((width * dpr) / W, (height * dpr) / H);
          const k = Math.max(1, room < 2 ? Math.floor(room * 4) / 4 : Math.floor(room)) / dpr;
          el.style.width = `${W * k}px`;
          el.style.height = `${H * k}px`;
        },
        tick(dt) {
          if (quiet) return;
          t += dt;
          const to = floorOf(picked);
          const go = to - cage;
          cage += Math.sign(go) * Math.min(Math.abs(go), dt * (40 + Math.min(160, Math.abs(go) * 3)));
          if ((wait -= dt) > 0) return;
          wait = 1 / 24;
          draw();
        },
      };
    }

    return { dress, logo, face, mine };
  };
})(window.WorkGames);
