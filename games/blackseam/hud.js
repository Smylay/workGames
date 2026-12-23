// Blackseam HUD: the numbers, face, messages, crosshair and automap, painted in big pixels on a canvas over the view.
// It is about 200 rows high whatever the window, and as wide as the window's shape makes it.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.makeHud = function makeHud(canvas) {
    const { R, c, PAL, FONT_5X7: FONT } = BS.art;
    const S = BS.sprites.build();
    const g = canvas.getContext('2d');
    const css = (p) => `rgb(${PAL[p * 3]},${PAL[p * 3 + 1]},${PAL[p * 3 + 2]})`;
    const SHADE = 'rgba(4,3,2,0.85)';
    let W = 320;
    let H = 200;

    function resize() {
      const box = canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(2, Math.round(box.clientWidth * dpr));
      const h = Math.max(2, Math.round(box.clientHeight * dpr));
      const k = Math.max(1, Math.min(Math.round(h / 210), Math.floor(w / 300))); // whole screen pixels per HUD pixel
      W = Math.ceil(w / k);
      H = Math.ceil(h / k);
      canvas.width = W;
      canvas.height = H;
      canvas.style.width = `${(W * k) / dpr}px`;
      canvas.style.height = `${(H * k) / dpr}px`;
    }
    const pictures = new Map();
    function picture(s) {
      if (pictures.has(s)) return pictures.get(s);
      const cv = document.createElement('canvas');
      cv.width = s.w;
      cv.height = s.h;
      const q = cv.getContext('2d');
      const im = q.createImageData(s.w, s.h);
      for (let i = 0; i < s.d.length; i++) {
        const p = s.d[i];
        if (p) im.data.set([PAL[p * 3], PAL[p * 3 + 1], PAL[p * 3 + 2], 255], i * 4);
      }
      q.putImageData(im, 0, 0);
      pictures.set(s, cv);
      return cv;
    }
    const blit = (s, x, y) => g.drawImage(picture(s), Math.round(x), Math.round(y));
    function fill(x, y, w, h, col) {
      g.fillStyle = typeof col === 'number' ? css(col) : col;
      g.fillRect(Math.round(x), Math.round(y), w, h);
    }
    const widthOf = (str, scale = 1) => str.length * 6 * scale - scale;
    /** 5 x 7 letters with a dark copy one pixel down and right. */
    function text(str, x, y, col, scale = 1) {
      for (const [o, paint] of [[scale, SHADE], [0, css(col)]]) {
        g.fillStyle = paint;
        for (let i = 0; i < str.length; i++) {
          const gl = FONT[str[i].toUpperCase()] || FONT['?'];
          for (let cx = 0; cx < 5; cx++) for (let cy = 0; cy < 7; cy++) if (gl[cx] & (1 << cy)) g.fillRect(x + o + (i * 6 + cx) * scale, y + o + cy * scale, scale, scale);
        }
      }
    }
    /** Lines that fit across the screen (at most five), so a message never runs off the edge. */
    function wrap(str) {
      const room = Math.floor((W - 12 + 1) / 6);
      const lines = [];
      let line = '';
      for (const word of str.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (next.length <= room || !line) line = next;
        else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
      return lines.slice(0, 5).map((l) => l.slice(0, room));
    }

    const AMMO_COL = { bullets: c(R.gold, 13), shells: c(R.bone, 14), charges: c(R.fire, 12), cells: c(R.ice, 13) };
    function status(p, face) {
      const y = H - 36;
      // left: face, health, armour, keys
      blit(S.faces[face] || S.faces['0calm'], 6, y + 1);
      const hp = Math.max(0, p.health);
      const hpCol = hp >= 50 ? c(R.gold, 13) : hp >= 25 ? c(R.fire, 11) : c(R.blood, 13);
      text(String(hp), 40, y + 5, hpCol, 2);
      if (p.armor > 0) {
        const col = p.armorType === 2 ? c(R.ice, 13) : c(R.moss, 13);
        // a little shield, then the number
        [7, 7, 7, 7, 5, 3, 1].forEach((w, k) => {
          fill(41 + (7 - w) / 2, y + 23 + k, w, 1, SHADE);
          fill(40 + (7 - w) / 2, y + 22 + k, w, 1, col);
        });
        text(String(p.armor), 51, y + 22, col, 1);
      }
      let kx = 6;
      for (const name of ['crimson', 'cobalt', 'brass']) {
        if (!p.keys[name]) continue;
        blit(S.keyIcons[name], kx, y - 14);
        kx += 11;
      }
      // right: ammunition for this weapon, and which weapons you have
      const wp = BS.WEAPONS[p.weapon];
      if (wp.ammo) {
        const n = p.ammo[wp.ammo];
        const str = String(n);
        text(str, W - 8 - widthOf(str, 2), y + 5, n <= 5 ? c(R.blood, 13) : AMMO_COL[wp.ammo], 2);
      }
      for (let i = 0; i < 6; i++) {
        const x = W - 8 - (6 - i) * 9;
        const w = BS.WEAPONS[i];
        const empty = w.ammo && p.ammo[w.ammo] < 1;
        if (i === p.weapon) fill(x - 1, y + 21, 8, 10, c(R.gold, 9));
        const col = !p.owned[i] ? c(R.stone, 4) : i === p.weapon ? c(R.white, 15) : empty ? c(R.stone, 8) : c(R.gold, 12);
        text(String(i + 1), x + 1, y + 23, col, 1);
      }
    }
    function crosshair(hot) {
      const x = W >> 1;
      const y = H >> 1;
      const d = hot ? 3 : 2;
      for (const [q, col] of [[1, SHADE], [0, css(c(hot ? R.fire : R.bone, 14))]]) {
        g.fillStyle = col;
        for (const [dx, dy] of [[-d - 1, 0], [-d, 0], [d, 0], [d + 1, 0], [0, -d], [0, d], [0, -d - 1], [0, d + 1]]) g.fillRect(x + dx + q, y + dy + q, 1, 1);
      }
    }
    function messages(lines, y) {
      lines.forEach((line, i) => text(line, 6, y + i * 9, c(R.gold, 13), 1));
    }
    /** The parts of the level you have seen, lighter where the floor is higher. note: the last notice you read, kept here. */
    function map(sim, note) {
      const L = sim.L;
      const p = sim.player;
      fill(0, 0, W, H, 'rgba(6,5,4,0.86)');
      const jotted = note ? wrap(note) : [];
      const top = 32 + jotted.length * 9;
      const room = H - 44 - top;
      const sc = Math.max(2, Math.min(Math.floor((W - 12) / L.w), Math.floor(room / L.h)));
      const ox = Math.round((W - L.w * sc) / 2);
      const oy = top + Math.round((room - L.h * sc) / 2);
      let lo = 99;
      let hi = -99;
      for (let i = 0; i < L.solid.length; i++) {
        if (L.solid[i]) continue;
        lo = Math.min(lo, L.flo[i]);
        hi = Math.max(hi, L.flo[i]);
      }
      for (let y = 0; y < L.h; y++) {
        for (let x = 0; x < L.w; x++) {
          const i = y * L.w + x;
          if (!sim.seen[i]) continue;
          let col;
          const s = L.solid[i];
          const q = L.panelAt[i] && L.panels[L.panelAt[i] - 1];
          if (q && q.id) col = q.locked ? c(R.violet, 6) : c(R.violet, 13);
          else if (s === 1) col = L.wall[i] === 14 || L.wall[i] === 15 ? c(R.acid, 13) : c(R.gold, 6);
          else if (s === 2) {
            const d = L.doors[L.doorAt[i] - 1];
            col = d.key === 'crimson' ? c(R.blood, 12) : d.key === 'cobalt' ? c(R.ice, 12) : d.key === 'brass' ? c(R.gold, 14) : d.secret && d.open < 0.5 ? c(R.gold, 6) : d.kind === 'gate' ? c(R.steel, d.open < 0.5 ? 14 : 7) : c(R.fire, 8);
          } else if (L.hazard[i]) col = L.hazard[i] === 1 ? c(R.fire, 7) : c(R.acid, 5);
          else col = c(R.stone, 3 + Math.round((5 * ((L.slab[i] ? L.sHi[i] : L.flo[i]) - lo)) / Math.max(0.5, hi - lo)));
          fill(ox + x * sc, oy + y * sc, sc, sc, col);
        }
      }
      const px = ox + p.x * sc;
      const py = oy + p.y * sc;
      for (let k = 0; k < sc * 2.2; k++) fill(px + Math.cos(p.angle) * k, py + Math.sin(p.angle) * k, 1, 1, c(R.white, 15));
      fill(px - 1, py - 1, 3, 3, c(R.white, 15));
      text(`${L.name} - automap`, 6, 20, c(R.gold, 13), 1);
      jotted.forEach((line, i) => text(line, 6, 30 + i * 9, c(R.bone, 13), 1));
    }
    return {
      resize, status, crosshair, messages, map, wrap, text, fill, widthOf,
      clear: () => g.clearRect(0, 0, W, H),
      get size() {
        return [W, H];
      },
    };
  };
})(window.WorkGames);
