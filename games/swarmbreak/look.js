// Swarmbreak's look: the clifftop the roads are cut into, the chasm the swarm climbs out of, its bugs, the gantry guns and the
// goo. The pictures come ready-made from atlas.js (see dev/art/brink.cjs); this file only places, tints and lights them.
//   const look = WorkGames.swarmLook({ pen, W, H, … });
//   const ground = look.bake(map, 1.6);      one picture of the whole field, with rock past its edges
//   look.ground(g, ground);                  … laid down each frame
WorkGames.swarmLook = ({ pen, W, H, PATH_HALF, TILE, rng, hashStr, glow, clamp, lerp, hexA }) => {
  // Rock past the edges of the field, so the whole window is clifftop, in world px.
  const MX = 240;
  const MY = 180;
  const FW = W + MX * 2;
  const FH = H + MY * 2;
  const TAU = Math.PI * 2;

  // How each place colours the same rock: a colour laid over it, how strongly, and a lift (light) or drop (dark) after that.
  const PLACES = {
    dust: { col: '#6b5242', k: 0.3, lift: 0.22, road: '#8f7a62', haze: '122,92,70' },
    ash: { col: '#5a5552', k: 0.72, lift: 0.22, road: '#7d766d', haze: '92,82,78' },
    rust: { col: '#7a4630', k: 0.6, lift: 0.2, road: '#8d6a53', haze: '128,72,48' },
    basalt: { col: '#474752', k: 0.78, lift: 0.1, road: '#6d6862', haze: '92,58,50', magma: true },
    ice: { col: '#6f8592', k: 0.75, lift: 0.42, road: '#8b949a', haze: '96,112,128', frost: true },
    scrub: { col: '#5d5b3e', k: 0.66, lift: 0.2, road: '#7f7759', haze: '104,96,60', scrub: true },
    dusk: { col: '#594b52', k: 0.55, lift: 0.18, road: '#7f6f6c', haze: '104,66,78' },
    hive: { col: '#48403f', k: 0.6, lift: 0.04, road: '#5c5444', haze: '70,72,44', hive: true },
  };
  // What lies below, by how hard the map is: bare mist, the thing with the lure, the brood.
  const DEEP = {
    mist: { deep: '#7d8f89', near: '#4b4743', glow: '#a9bdb4' },
    lure: { deep: '#1a2a26', near: '#2c2a27', glow: '#8fae4e' },
    brood: { deep: '#2b3720', near: '#302d25', glow: '#a9c94a' },
  };
  const deepOf = (def) => (def.diff <= 1 ? 'mist' : def.diff < 1.7 ? 'lure' : 'brood');

  const canvas = (w, h) => {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w);
    cv.height = Math.ceil(h);
    return cv;
  };
  const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

  /** The road picture mirrored both ways, so it repeats without a seam. */
  let roadTile = null;
  function roadPattern(c) {
    if (!roadTile) {
      const f = pen.frame('road');
      roadTile = canvas(f.w * 2, f.h * 2);
      const t = roadTile.getContext('2d');
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        t.setTransform(sx, 0, 0, sy, sx < 0 ? f.w * 2 : 0, sy < 0 ? f.h * 2 : 0);
        t.drawImage(f.lv[0], f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
      }
    }
    const p = c.createPattern(roadTile, 'repeat');
    p.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, 0, 0]));
    return p;
  }

  // ---------------------------------------------------------------- the field
  /** The edge of the drop along one side of the field, seen from a breach: x is how far in, y along the side. */
  function rimPath(sp, d, seed) {
    const R = rng(seed);
    const p = new Path2D();
    // The side's own frame: the drop is behind (0, 0), the field ahead.
    const c = Math.cos(sp.side);
    const s = Math.sin(sp.side);
    const flat = Math.abs(c) > 0.5;
    const ox = flat ? (c > 0 ? 0 : W) : W / 2;
    const oy = flat ? H / 2 : s > 0 ? 0 : H;
    const L = (flat ? FH : FW) / 2 + 40;
    const at = (x, y) => [ox + c * x - s * y, oy + s * x + c * y];
    p.moveTo(...at(-400, -L));
    let x = d;
    for (let y = -L; y <= L; ) {
      // A block's face, then a step in or out to the next.
      const run = 10 + R() * R() * 62;
      const lean = (R() - 0.5) * 7;
      p.lineTo(...at(x, y));
      if (run > 34) p.lineTo(...at(x + lean * 0.2 - 2.5, y + run * 0.55));
      p.lineTo(...at(x + lean, y + run));
      y += run + 1 + R() * 4;
      x = d + (R() - 0.5) * 19;
    }
    p.lineTo(...at(-400, L));
    p.closePath();
    return p;
  }

  function strokeRoads(c, map, width, dy = 0) {
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const route of map.routes) {
      c.beginPath();
      route.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y + dy) : c.moveTo(x, y + dy)));
      c.stroke();
    }
  }
  /** Broken stone along both lips of the cut, so its edge is rock and not a ruled line. */
  function chips(c, map, half, R, size) {
    c.beginPath();
    for (const route of map.routes) {
      for (let i = 0; i < route.n; i += 2) {
        for (const side of [-1, 1]) {
          if (R() < 0.6) continue;
          const a = route.angs[i];
          const q = size * (0.35 + R() * R() * 1.7);
          const o = side * (half - q * 0.35);
          const x = route.xs[i] - Math.sin(a) * o;
          const y = route.ys[i] + Math.cos(a) * o;
          const t = R() * TAU;
          for (let k = 0; k < 5; k++) {
            const b = t + (k / 5) * TAU;
            const r = q * (0.7 + R() * 0.5);
            c[k ? 'lineTo' : 'moveTo'](x + Math.cos(b) * r, y + Math.sin(b) * r);
          }
          c.closePath();
        }
      }
    }
    c.fill();
  }

  /**
   * The whole field as one picture, `s` canvas px per world px. { cv, warm, s, pits, deep, place }
   * warm is the same ground as it looks in lamplight: a lamp or a blast shows it through a soft hole, so the rock's own cracks
   * catch the light.
   */
  function bake(map, s, bare = false) {
    const P = PLACES[map.def.theme];
    const seed = hashStr(map.def.id);
    const R = rng(seed + 5);
    const deep = deepOf(map.def);
    const D = DEEP[deep];
    const z = pen.z;
    pen.z = s;
    const layer = () => {
      const cv = canvas(FW * s, FH * s);
      const t = cv.getContext('2d');
      t.setTransform(s, 0, 0, s, MX * s, MY * s);
      return [cv, t];
    };
    const whole = (t, fill, op = 'source-over', a = 1) => {
      t.globalCompositeOperation = op;
      t.globalAlpha = a;
      t.fillStyle = fill;
      t.fillRect(-MX, -MY, FW, FH);
      t.globalCompositeOperation = 'source-over';
      t.globalAlpha = 1;
    };
    const [cv, c] = layer();

    // Bare rock, tinted for the place.
    const f = pen.frame('rock');
    const rk = FW / f.dw;
    const [stone, st] = layer();
    pen.put(st, 'rock', -MX, -MY - (seed % 1000) / 1000 * (f.dh * rk - FH), 1, rk);
    whole(st, P.col, 'color', P.k);
    // The sheet is painted for a cliff in shade; up here there is a sky.
    st.globalCompositeOperation = 'lighter';
    pen.put(st, 'rock', -MX, -MY - (seed % 1000) / 1000 * (f.dh * rk - FH), 0.28, rk);
    st.globalCompositeOperation = 'source-over';
    if (P.lift > 0) whole(st, '#d8cdbf', 'soft-light', P.lift * 2);
    else if (P.lift < 0) whole(st, '#000', 'source-over', -P.lift);
    c.drawImage(stone, -MX, -MY, FW, FH);

    // Broad light and dark over it, so it isn't one even wall of cracks.
    for (let i = 0; i < 26; i++) {
      const x = -MX + R() * FW;
      const y = -MY + R() * FH;
      const r = 70 + R() * 170;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      const dark = R() < 0.6;
      gr.addColorStop(0, dark ? 'rgba(8,5,5,0.34)' : 'rgba(226,200,170,0.09)');
      gr.addColorStop(1, dark ? 'rgba(8,5,5,0)' : 'rgba(226,200,170,0)');
      c.fillStyle = gr;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (P.frost) {
      for (let i = 0; i < 60; i++) pen.puff(c, 'steam', i, -MX + R() * FW, -MY + R() * FH, 14 + R() * 46, 0.12 + R() * 0.14, R() * TAU);
    }
    if (P.scrub) {
      // Dead grass in the cracks.
      for (let i = 0; i < 260; i++) {
        const x = -MX + R() * FW;
        const y = -MY + R() * FH;
        c.strokeStyle = R() < 0.5 ? 'rgba(150,140,92,0.5)' : 'rgba(84,80,48,0.6)';
        c.lineWidth = 0.7;
        c.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = -Math.PI / 2 + (R() - 0.5) * 2.4;
          const l = 2 + R() * 6;
          c.moveTo(x + (R() - 0.5) * 4, y);
          c.quadraticCurveTo(x + Math.cos(a) * l * 0.4, y - l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l);
        }
        c.stroke();
      }
    }
    if (P.hive) {
      // Brood silk grown over the rock.
      for (let i = 0; i < 46; i++) {
        let x = -MX + R() * FW;
        let y = -MY + R() * FH;
        let a = R() * TAU;
        c.strokeStyle = R() < 0.5 ? 'rgba(98,104,62,0.42)' : 'rgba(30,30,20,0.6)';
        c.lineWidth = 0.8 + R() * 2.2;
        c.beginPath();
        c.moveTo(x, y);
        for (let k = 0; k < 9; k++) {
          a += (R() - 0.5) * 0.7;
          c.lineTo((x += Math.cos(a) * 14), (y += Math.sin(a) * 14));
        }
        c.stroke();
      }
    }

    // Loose stone and the colony's stores, off the road.
    if (!bare) {
      for (const rock of map.rocks) pen.turn(c, 'stone.' + (rock.seed % 5), (rock.c + 0.5) * TILE, (rock.r + 0.5) * TILE, 0, 1, 0.92 + (rock.seed % 7) * 0.02, rock.seed % 2 > 0);
      const JUNK = ['junk.crates', 'junk.drums', 'junk.bags', 'junk.pipe', 'junk.scrap', 'junk.hut'];
      for (let i = 0, put = 0; i < 60 && put < 13; i++) {
        const x = -60 + R() * (W + 120);
        const y = -50 + R() * (H + 100);
        const off = x < 6 || y < 6 || x > W - 6 || y > H - 6;
        if (Math.hypot(x - map.base.x, y - map.base.y) < 78 || map.near(x, y) < PATH_HALF + 22) continue;
        if (map.spawns.some((sp) => Math.hypot(x - sp.mx, y - sp.my) < 100)) continue;
        put++;
        pen.turn(c, JUNK[Math.floor(R() * (off ? 6 : 5))], x, y, (R() - 0.5) * 0.7, off ? 0.95 : 0.85, off ? 0.95 : 0.6);
      }
    }

    // The road, cut down into the rock: a dark wall under its upper lip, the worn floor, the lower lip catching light.
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.65)';
    c.shadowBlur = 11 * s;
    c.strokeStyle = '#140d0b';
    strokeRoads(c, map, PATH_HALF * 2 + 9);
    c.restore();
    const [cut, ct] = layer();
    ct.strokeStyle = ct.fillStyle = '#000';
    strokeRoads(ct, map, PATH_HALF * 2 + 9);
    chips(ct, map, PATH_HALF + 4, rng(seed + 9), 5);
    ct.globalCompositeOperation = 'source-in';
    ct.drawImage(stone, -MX, -MY - 30, FW, FH);
    whole(ct, 'rgba(10,6,6,0.62)', 'source-atop');
    c.drawImage(cut, -MX, -MY, FW, FH);
    const [mask, mt] = layer();
    mt.strokeStyle = mt.fillStyle = '#000';
    strokeRoads(mt, map, PATH_HALF * 2 - 3, 3.4);
    mt.translate(0, 3.4);
    chips(mt, map, PATH_HALF - 2, rng(seed + 17), 3.4);
    const [floor, ft] = layer();
    ft.fillStyle = roadPattern(ft);
    ft.fillRect(-MX, -MY, FW, FH);
    whole(ft, P.road, 'color', 0.75);
    if (P.hive || P.magma) whole(ft, 'rgba(12,8,8,0.3)');
    for (const route of map.routes) {
      // Two ruts and the scuffing between them.
      const rut = (off, w, col) => {
        ft.strokeStyle = col;
        ft.lineWidth = w;
        ft.beginPath();
        for (let i = 0; i < route.n; i += 3) {
          const a = route.angs[i];
          const o = off + Math.sin(i * 0.05) * 2;
          ft[i ? 'lineTo' : 'moveTo'](route.xs[i] - Math.sin(a) * o, route.ys[i] + Math.cos(a) * o);
        }
        ft.stroke();
      };
      rut(0, 26, 'rgba(24,16,12,0.13)');
      for (const o of [-7.5, 7.5]) {
        rut(o + 0.8, 2.2, 'rgba(255,232,200,0.09)');
        rut(o, 2, 'rgba(22,14,10,0.42)');
      }
      // Claw marks: three short scores at a time.
      ft.strokeStyle = 'rgba(20,13,10,0.4)';
      ft.lineWidth = 0.7;
      ft.beginPath();
      for (let k = 0; k < route.n / 3; k++) {
        const i = Math.floor(R() * route.n);
        const o = (R() * 2 - 1) * PATH_HALF * 0.85;
        const a = route.angs[i] + (R() - 0.5) * 0.5;
        const x = route.xs[i] - Math.sin(route.angs[i]) * o;
        const y = route.ys[i] + Math.cos(route.angs[i]) * o;
        for (const q of [-1.7, 0, 1.7]) {
          ft.moveTo(x - Math.sin(a) * q, y + Math.cos(a) * q);
          ft.lineTo(x - Math.sin(a) * q + Math.cos(a) * 6, y + Math.cos(a) * q + Math.sin(a) * 6);
        }
      }
      ft.stroke();
    }
    // The wall's shadow falls on the floor under the upper lip; the lower edge is worn pale.
    const lip = (col, dy, blur) => {
      const [sh, sq] = layer();
      whole(sq, col);
      sq.globalCompositeOperation = 'destination-out';
      sq.drawImage(mask, -MX, -MY + dy, FW, FH);
      ft.save();
      ft.filter = `blur(${blur * s}px)`;
      ft.drawImage(sh, -MX, -MY, FW, FH);
      ft.restore();
    };
    lip('rgba(6,3,3,0.92)', 6, 4);
    lip('rgba(255,226,190,0.2)', -2, 0.8);
    ft.globalCompositeOperation = 'destination-in';
    ft.drawImage(mask, -MX, -MY, FW, FH);
    c.drawImage(floor, -MX, -MY, FW, FH);
    // Hazard boards along the last stretch before the hold.
    for (const route of map.routes) {
      for (let i = route.n - 12; i > route.n - 44; i -= 4) {
        const a = route.angs[i];
        for (const side of [-1, 1]) {
          const o = side * (PATH_HALF + 5);
          c.save();
          c.translate(route.xs[i] - Math.sin(a) * o, route.ys[i] + Math.cos(a) * o);
          c.rotate(a);
          c.fillStyle = 'rgba(0,0,0,0.5)';
          c.fillRect(-6, -0.6, 12.6, 3.6);
          c.fillStyle = i % 8 < 4 ? '#8c6d34' : '#2c2622';
          c.fillRect(-6, -1.6, 12, 3.2);
          c.fillStyle = 'rgba(255,236,200,0.18)';
          c.fillRect(-6, -1.6, 12, 0.7);
          c.restore();
        }
      }
    }

    // The drop the swarm climbs out of: ledge under ledge, each darker or mistier than the last.
    const [near, far] = [rgb(D.near), rgb(D.deep)];
    const steps = 4;
    for (let k = 0; k <= steps; k++) {
      const q = k / steps;
      const col = near.map((v, i) => Math.round(lerp(v, far[i], q)));
      for (const sp of map.sides) {
        const p = rimPath(sp, 5 - k * 15, seed + k * 31 + Math.round(sp.side * 7));
        c.save();
        c.shadowColor = 'rgba(0,0,0,0.75)';
        c.shadowBlur = (k ? 9 : 14) * s;
        c.shadowOffsetX = 3 * s * Math.cos(sp.side);
        c.shadowOffsetY = 3 * s * Math.sin(sp.side);
        c.fillStyle = `rgb(${col})`;
        c.fill(p);
        c.restore();
        c.save();
        c.clip(p);
        c.globalAlpha = 0.95 - 0.55 * q;
        c.drawImage(stone, -MX - 40 * k, -MY + 60 * k, FW, FH);
        c.globalAlpha = 1;
        c.fillStyle = `rgba(${col},${0.22 + 0.6 * q})`;
        c.fill(p);
        c.restore();
        c.strokeStyle = `rgba(236,214,184,${0.15 * (1 - q)})`;
        c.lineWidth = 1;
        c.stroke(p);
      }
    }
    // Each breach: a bite out of the rim, faded into the drop behind it.
    const pits = [];
    const pf = pen.frame('pit.' + deep);
    const bite = canvas(pf.w, pf.h);
    const bt = bite.getContext('2d');
    bt.drawImage(pf.lv[0], pf.x, pf.y, pf.w, pf.h, 0, 0, pf.w, pf.h);
    bt.globalCompositeOperation = 'destination-in';
    const edge = bt.createLinearGradient(0, 0, 16 * pf.s, 0);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, '#000');
    bt.fillStyle = edge;
    bt.fillRect(0, 0, pf.w, pf.h);
    for (const sp of map.spawns) {
      const x = sp.mx - Math.cos(sp.ma) * 18;
      const y = sp.my - Math.sin(sp.ma) * 18;
      pits.push({ x, y, a: sp.ma });
      c.save();
      c.translate(x, y);
      c.rotate(sp.ma);
      if (Math.abs(sp.ma) > 2) c.scale(1, -1);
      c.drawImage(bite, pf.dx, pf.dy, pf.dw, pf.dh);
      c.restore();
    }
    for (const l of map.lamps) pen.put(c, 'lamp', l.x, l.y, 1, 0.85);

    // Dark towards the edges of the window, so the light is where the fight is.
    const gx = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.78);
    gx.addColorStop(0, 'rgba(6,4,5,0)');
    gx.addColorStop(0.6, 'rgba(6,4,5,0.22)');
    gx.addColorStop(1, 'rgba(6,4,5,0.82)');
    c.fillStyle = gx;
    c.fillRect(-MX, -MY, FW, FH);
    const hz = c.createLinearGradient(0, -MY, 0, H);
    hz.addColorStop(0, `rgba(${P.haze},0.3)`);
    hz.addColorStop(0.5, `rgba(${P.haze},0.07)`);
    hz.addColorStop(1, `rgba(${P.haze},0)`);
    c.fillStyle = hz;
    c.fillRect(-MX, -MY, FW, FH);

    // The same ground by lamplight, at half size: it is only ever seen through a soft hole.
    const warm = canvas((FW * s) / 2, (FH * s) / 2);
    const w = warm.getContext('2d');
    w.drawImage(cv, 0, 0, warm.width, warm.height);
    w.globalCompositeOperation = 'lighter';
    w.globalAlpha = 0.85;
    w.drawImage(cv, 0, 0, warm.width, warm.height);
    w.globalAlpha = 1;
    w.globalCompositeOperation = 'multiply';
    w.fillStyle = '#ffd9a6';
    w.fillRect(0, 0, warm.width, warm.height);
    const out = { cv, warm, s, pits, deep, place: P, map };
    c.setTransform(s, 0, 0, s, MX * s, MY * s);
    for (const l of map.lamps) {
      if (l.f < 0.15) continue;
      pool(c, out, l.x + 2, l.y + 1, 74, 0.95);
      glow(c, l.x + 2.6, l.y - 2.4, 13, '#ffb866', 0.5);
    }
    pool(c, out, map.base.x, map.base.y + 8, 104, 0.8);
    if (deep !== 'mist') for (const p of pits) glow(c, p.x + Math.cos(p.a) * 26, p.y + Math.sin(p.a) * 26, 60, D.glow, 0.13);
    // A very wide or tall window shows past the painted ground: it falls off into the dark there, not to a cut edge.
    for (const [x0, y0, x1, y1] of [[-MX, 0, -MX + 110, 0], [W + MX, 0, W + MX - 110, 0], [0, -MY, 0, -MY + 110], [0, H + MY, 0, H + MY - 110]]) {
      const gr = c.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, 'rgba(5,4,7,1)');
      gr.addColorStop(0.5, 'rgba(5,4,7,0.5)');
      gr.addColorStop(1, 'rgba(5,4,7,0)');
      c.fillStyle = gr;
      c.fillRect(-MX, -MY, FW, FH);
    }
    pen.z = z;
    return out;
  }

  // ---------------------------------------------------------------- light on the ground
  const HOLE = 128;
  const hole = canvas(HOLE, HOLE);
  const ht = hole.getContext('2d');
  const soft = canvas(HOLE, HOLE);
  {
    const t = soft.getContext('2d');
    const gr = t.createRadialGradient(HOLE / 2, HOLE / 2, 2, HOLE / 2, HOLE / 2, HOLE / 2);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.3, 'rgba(0,0,0,0.62)');
    gr.addColorStop(0.65, 'rgba(0,0,0,0.2)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    t.fillStyle = gr;
    t.fillRect(0, 0, HOLE, HOLE);
  }
  /** Lamplight r wide on the ground at (x, y). */
  function pool(g, G, x, y, r, a) {
    const q = G.s / 2;
    ht.globalCompositeOperation = 'copy';
    ht.drawImage(G.warm, (x - r + MX) * q, (y - r + MY) * q, r * 2 * q, r * 2 * q, 0, 0, HOLE, HOLE);
    ht.globalCompositeOperation = 'destination-in';
    ht.drawImage(soft, 0, 0);
    const ga = g.globalAlpha;
    g.globalAlpha = ga * clamp(a, 0, 1);
    g.drawImage(hole, x - r, y - r, r * 2, r * 2);
    g.globalAlpha = ga;
  }

  /** The same light as a picture of its own, for something that stays put. */
  function spot(G, x, y, r) {
    const cv = canvas(HOLE, HOLE);
    const t = cv.getContext('2d');
    t.scale(HOLE / (r * 2), HOLE / (r * 2));
    t.translate(r - x, r - y);
    pool(t, G, x, y, r, 1);
    return cv;
  }

  function ground(g, G) {
    g.drawImage(G.cv, -MX, -MY, FW, FH);
  }
  /** What moves in the drop: mist rolling along the rim, and the brood's light under it. */
  function depths(g, G, t) {
    const D = DEEP[G.deep];
    G.pits.forEach((p, n) => {
      const c = Math.cos(p.a);
      const s = Math.sin(p.a);
      const long = Math.abs(c) > 0.5 ? H : W;
      if (G.deep !== 'mist') glow(g, p.x + c * 14, p.y + s * 14, 58, D.glow, 0.1 + 0.07 * Math.sin(t * 1.7 + n * 2));
      for (let i = 0; i < 7; i++) {
        const v = (((i * 0.37 + t * 0.006 * (1 + (i % 3) * 0.4)) % 1) - 0.5) * long * 1.3;
        const u = -46 - (i % 3) * 20 + Math.sin(t * 0.2 + i * 2) * 8;
        const cx = Math.abs(c) > 0.5 ? (c > 0 ? 0 : W) : W / 2;
        const cy = Math.abs(c) > 0.5 ? H / 2 : s > 0 ? 0 : H;
        pen.puff(g, 'steam', i, cx + c * u - s * v, cy + s * u + c * v, 46 + (i % 4) * 12, G.deep === 'mist' ? 0.2 : 0.07, i + t * 0.02);
      }
      // Breath coming up through the breach itself.
      for (let i = 0; i < 3; i++) {
        const q = (t * 0.11 + i / 3 + n * 0.21) % 1;
        pen.puff(g, 'steam', i + 1, p.x + c * (4 + q * 44), p.y + s * (4 + q * 44) - q * 6, 12 + q * 18, Math.sin(q * Math.PI) * (G.deep === 'mist' ? 0.24 : 0.1), i * 2 + q);
      }
    });
  }

  // ---------------------------------------------------------------- goo and scorch marks
  /**
   * A splat: a thin dark film thrown out in streaks and drops, in one flat colour with no rim or shading,
   * because hundreds of them pile up on the road and any edge would show through the next. The game lights the edge of the whole puddle.
   * kind 'scorch' gives a burnt patch with torn edges instead.
   */
  function splat(color, seed, kind) {
    const R = rng(seed);
    const N = 72;
    const cv = canvas(N, N);
    const c = cv.getContext('2d');
    const img = c.createImageData(N, N);
    const blobs = [];
    if (kind === 'scorch') blobs.push([N / 2, N / 2, 25, 1]);
    else {
      for (let i = 0; i < 5; i++) blobs.push([N / 2 + (R() - 0.5) * 13, N / 2 + (R() - 0.5) * 13, 6 + R() * 6, 1]);
      // Streaks thrown out from the middle, thinning as they go, each ending in a drop.
      for (let i = 0; i < 6; i++) {
        const a = ((i + R() * 0.9) / 6) * TAU;
        const far = 13 + R() * R() * 19;
        for (let d = 8; d < far; d += 1.6) blobs.push([N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, lerp(5.4, 1.5, d / far), 0.7]);
        blobs.push([N / 2 + Math.cos(a) * far, N / 2 + Math.sin(a) * far, 1.6 + R() * 2.2, 1]);
      }
    }
    const grid = Array.from({ length: 19 * 19 }, () => R());
    const noise = (x, y) => {
      const i = Math.floor(x);
      const j = Math.floor(y);
      const u = x - i;
      const v = y - j;
      const at = (a, b) => grid[(b % 19) * 19 + (a % 19)];
      return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
    };
    const hgt = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let v = 0;
        for (const [bx, by, r, k] of blobs) {
          const d = ((x - bx) ** 2 + (y - by) ** 2) / (r * r * 1.9);
          if (d < 1) v += k * (1 - d) ** 2;
        }
        const n = noise(x / 6, y / 6) * 0.65 + noise(x / 2.6 + 5, y / 2.6 + 3) * 0.35;
        hgt[y * N + x] = kind === 'scorch' ? v * (0.35 + n * 1.2) : Math.min(1.25, v) + (n - 0.5) * 0.1;
      }
    }
    const [cr, cg, cb] = rgb(color);
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        const i = y * N + x;
        const v = hgt[i];
        const o = i * 4;
        if (kind === 'scorch') {
          img.data[o] = 16;
          img.data[o + 1] = 11;
          img.data[o + 2] = 9;
          img.data[o + 3] = clamp(v * 1.5, 0, 0.86) * 255;
          continue;
        }
        const a = clamp((v - 0.12) / 0.34, 0, 1);
        if (!a) continue;
        img.data[o] = cr * 0.42;
        img.data[o + 1] = cg * 0.36;
        img.data[o + 2] = cb * 0.34;
        img.data[o + 3] = a * a * (3 - 2 * a) * 0.66 * 255;
      }
    }
    c.putImageData(img, 0, 0);
    if (kind !== 'scorch') {
      // One wet glint on the thick part.
      c.fillStyle = `rgba(${cr + 40},${Math.min(255, cg + 40)},${cb + 50},0.34)`;
      c.beginPath();
      c.ellipse(N / 2 - 3 + R() * 6, N / 2 - 3 + R() * 6, 1.7, 0.9, R() * TAU, 0, TAU);
      c.fill();
    }
    return cv;
  }

  // ---------------------------------------------------------------- guns
  /** How far from the pivot each gun's muzzle is, and how far it kicks. */
  const GUN = { gun: [21, 1.6], flame: [20, 0.3], mortar: [13, 3.4], rail: [27, 4] };
  /**
   * A gun slung from its gantry, at the origin. o: { ang, level, spec, flash (seconds of muzzle fire left), time, still }
   */
  function gun(c, type, o) {
    const { ang = 0, level = 1, spec = null, flash = 0, time = 0 } = o;
    if (!o.still) pen.put(c, 't.legs', 0, 0);
    const id = `t.${type}.${spec == null ? level : 's' + spec}`;
    const G = GUN[type];
    if (G) {
      const kick = flash > 0 ? G[1] * Math.min(1, flash * 14) : 0;
      pen.turn(c, id, 0, 0, ang, 1, 1, false, -kick, 0);
      if (type === 'rail' && !o.still) {
        // The coils glow brighter as the next slug charges.
        const k = clamp(o.charge == null ? 1 : o.charge, 0, 1);
        for (const d of [9, 15, 21]) glow(c, Math.cos(ang) * d, Math.sin(ang) * d, 6 + k * 3, '#8fd6dc', 0.16 + 0.4 * k);
      }
    } else if (type === 'cryo') {
      pen.put(c, id, 0, 0);
      pen.turn(c, 't.fan', 0, 0, time * (3 + flash * 30), 1, 1.02);
      if (!o.still) glow(c, 0, 0, 17, '#a9dbe0', 0.14 + clamp(flash * 2.4, 0, 0.5));
    } else {
      pen.turn(c, id, 0, 0, o.still ? 0 : Math.sin(time * 0.5) * 0.05);
      if (!o.still) glow(c, 0, 0, 15, spec === 1 ? '#ff9a72' : '#ffd9c4', 0.2 + 0.12 * Math.sin(time * 9) + clamp(flash * 2.5, 0, 0.6));
    }
    if (o.still) return;
    // Marks on the gantry's front foot: a stud for each level, a gold bar once it has a speciality.
    if (spec != null) {
      c.fillStyle = '#1a1412';
      c.fillRect(-6.4, 12.1, 12.8, 3.8);
      c.fillStyle = '#d3a548';
      c.fillRect(-5.8, 12.7, 11.6, 2.6);
      c.fillStyle = '#ffe3a0';
      c.fillRect(-5.8, 12.7, 11.6, 0.8);
    } else {
      for (let i = 0; i < level; i++) {
        const x = (i - (level - 1) / 2) * 4.6;
        c.fillStyle = '#1a1412';
        c.fillRect(x - 1.9, 12.1, 3.8, 3.8);
        c.fillStyle = '#eab765';
        c.fillRect(x - 1.2, 12.8, 2.4, 2.4);
      }
    }
  }
  /** Fire at the muzzle, over everything the gun stands on. */
  function muzzle(c, type, ang, flash, n, spec) {
    const G = GUN[type];
    if (!G || flash <= 0) return;
    const d = G[0] + (spec === 1 && type === 'gun' ? 9 : 0);
    const x = Math.cos(ang) * d;
    const y = Math.sin(ang) * d;
    if (type === 'flame') return glow(c, x, y, 15, '#ffb050', 0.6);
    const cold = type === 'rail';
    const r = type === 'mortar' ? 13 : cold ? 11 : 6.5 + (n % 3);
    glow(c, x, y, r * 2.6, cold ? '#a6e6ee' : '#ffc070', 0.75);
    if (!cold) pen.blast(c, n, 0.05 + (n % 3) * 0.06, x + Math.cos(ang) * r * 0.5, y + Math.sin(ang) * r * 0.5, r, ang + n);
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = cold ? 'rgba(190,240,245,0.8)' : 'rgba(255,224,160,0.75)';
    c.beginPath();
    c.moveTo(-1, -1.7);
    c.lineTo(r * 1.9, 0);
    c.lineTo(-1, 1.7);
    c.fill();
    c.restore();
  }

  // ---------------------------------------------------------------- the hold's shaft
  /** The way down into the hold the player is defending. frac: how much of its health is left. */
  function core(g, x, y, frac, t) {
    const flicker = frac < 0.35 ? (Math.sin(t * 23) > 0.2 ? 1 : 0.35) : 1;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    pen.put(g, 'core', x, y);
    glow(g, x, y, 40, '#7fd8d6', (0.16 + 0.16 * pulse) * flicker * (0.4 + 0.6 * frac));
    if (frac < 0.7) {
      g.save();
      g.translate(x, y);
      g.lineJoin = 'round';
      for (let i = 0; i < (frac < 0.35 ? 7 : 3); i++) {
        const a = i * 2.3 + 0.4;
        g.beginPath();
        g.moveTo(Math.cos(a) * 31, Math.sin(a) * 31);
        g.lineTo(Math.cos(a + 0.14) * 36, Math.sin(a + 0.14) * 36);
        g.lineTo(Math.cos(a - 0.05) * 41, Math.sin(a - 0.05) * 41);
        g.lineTo(Math.cos(a + 0.1) * 47, Math.sin(a + 0.1) * 47);
        g.strokeStyle = 'rgba(255,230,200,0.2)';
        g.lineWidth = 2.6;
        g.stroke();
        g.strokeStyle = '#0c0808';
        g.lineWidth = 1.7;
        g.stroke();
      }
      g.restore();
      if (frac < 0.5) pen.flames(g, x - 40, y - 24, 16, 15, t, 1, 0.9);
      if (frac < 0.3) pen.flames(g, x + 20, y + 40, 22, 20, t, 4, 0.95);
    }
  }

  return { bake, ground, depths, pool, spot, splat, gun, muzzle, core, MX, MY, FW, FH, deepOf, GUN };
};
