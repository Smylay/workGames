// The canyon behind the war: other holds on both of its walls, the moon between them, and their own fight going on. A trial, in
// three versions and a mix, off unless the address says ?canyon=a, b, c or ab. look.js asks it to draw; it only reads the time and the siege.
// Pictures: dev/art/brink/canyon.js.
WorkGames.holdCanyon = ({ B, pen, glow, hash, clamp, lerp, war, version }) => {
  const { WORLD_W, GROUND_Y } = B;
  const mid = WORLD_W / 2;
  const mix = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const BLOOD = { top: [50, 24, 22], haze: [134, 62, 46], low: [58, 34, 31] };
  const PALE = { top: [122, 108, 98], haze: [173, 157, 138], low: [99, 116, 104] };

  /*
   * Each version: the air at the start and at the end of a war, the moon, and the pairs of cliffs from far to near.
   * p: how far a pair moves with the camera; zk: how much it grows with it; gap: half the width between the cliffs; k: their size;
   * fog: how much haze lies on them; war: shells a second between them; rods: the size of their rods, 0 for none.
   */
  const LOOKS = {
    // The old view, painted: two holds face each other across the gap, the moon hangs between them.
    a: {
      from: BLOOD, to: BLOOD, skies: ['sky.blood', 'sky.blood'],
      moon: { x: 0, y: -205, r: 92, sink: 0.35, col: [[246, 102, 72], [246, 102, 72]], halo: 0.55 },
      pairs: [
        { p: 0.2, zk: 0.6, gap: 350, top: -90, k: 0.95, fog: 0.52, war: 0.8, rods: 1.5 },
        { p: 0.45, zk: 0.8, gap: 800, top: 40, k: 1.1, fog: 0.4, war: 0, rods: 1.7 },
      ],
    },
    // Down the canyon: pair behind pair, all the way to the moon, from pale dust to blood red.
    b: {
      from: PALE, to: BLOOD, skies: ['sky.pale', 'sky.blood'],
      moon: { x: 0, y: -150, r: 78, sink: 0.4, col: [[240, 226, 204], [255, 104, 72]], halo: 0.55 },
      pairs: [
        { p: 0.1, zk: 0.56, gap: 74, top: -62, k: 0.2, fog: 0.86, war: 0, rods: 0 },
        { p: 0.14, zk: 0.58, gap: 142, top: -84, k: 0.36, fog: 0.74, war: 0.35, rods: 0 },
        { p: 0.2, zk: 0.62, gap: 262, top: -104, k: 0.6, fog: 0.58, war: 0.5, rods: 0.95 },
        { p: 0.3, zk: 0.7, gap: 470, top: -90, k: 0.9, fog: 0.4, war: 0.4, rods: 1.5 },
        { p: 0.45, zk: 0.8, gap: 860, top: 60, k: 1.15, fog: 0.34, war: 0, rods: 1.7 },
      ],
    },
    // Face of the moon: it fills the gap, and everything between is a black shape on it.
    c: {
      from: BLOOD, to: BLOOD, skies: ['sky.blood', 'sky.blood'], cut: [38, 19, 23],
      moon: { x: 0, y: -40, r: 330, sink: 1, col: [[204, 72, 52], [204, 72, 52]], halo: 0.3 },
      pairs: [
        { p: 0.16, zk: 0.6, gap: 330, top: 40, k: 0.7, fog: 0.62, war: 0.7, rods: 1.7 },
        { p: 0.3, zk: 0.7, gap: 560, top: -40, k: 1.05, fog: 0.72, war: 0.4, rods: 2.5 },
      ],
    },
  };
  // a's cliffs under b's changing sky
  LOOKS.ab = { ...LOOKS.a, from: PALE, skies: LOOKS.b.skies, moon: { ...LOOKS.a.moon, col: LOOKS.b.moon.col } };
  const V = LOOKS[version];

  const cutOut = (id, res, paint) => {
    const cv = pen.cut(id, res);
    const q = cv.getContext('2d');
    q.globalCompositeOperation = 'source-atop';
    paint(q, cv);
    return cv;
  };
  let made = null;
  let madeKey = '';
  /** The pictures with this moment's haze on them: made again only when the air changes. */
  function pictures(M) {
    const step = V.from === V.to ? 0 : M ? Math.round(war(M) * 12) : 0;
    if (madeKey === String(step)) return made;
    madeKey = String(step);
    const u = step / 12;
    const tone = { haze: mix(V.from.haze, V.to.haze, u), low: mix(V.from.low, V.to.low, u) };
    const moonCol = mix(V.moon.col[0], V.moon.col[1], u);
    const moon = cutOut('canyon.moon', 1, (q, cv) => {
      q.globalCompositeOperation = 'multiply';
      q.fillStyle = css(moonCol);
      q.fillRect(0, 0, cv.width, cv.height);
      q.globalCompositeOperation = 'destination-in'; // multiply also fills the corners
      const f = pen.frame('canyon.moon');
      q.drawImage(f.lv[0], f.x, f.y, f.w, f.h, 0, 0, cv.width, cv.height);
      // its foot sinks into the smog
      q.globalCompositeOperation = 'destination-out';
      const gr = q.createLinearGradient(0, cv.height * 0.5, 0, cv.height * 0.96);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, `rgba(0,0,0,${V.moon.sink})`);
      q.fillStyle = gr;
      q.fillRect(0, 0, cv.width, cv.height);
    });
    const pairs = V.pairs.map((L, n) => {
      const air = V.cut || tone.haze;
      const res = clamp(L.k * L.zk * 1.7, 0.2, 1);
      const walls = [0, 1].map((s) => {
        const id = `canyon.${(s + n) % 2}`;
        const cv = cutOut(id, res, (q, c) => {
          const gr = q.createLinearGradient(0, 0, 0, c.height);
          gr.addColorStop(0, css(air, L.fog));
          gr.addColorStop(0.4, css(mix(air, tone.low, 0.4), lerp(L.fog, 1, 0.12)));
          gr.addColorStop(1, css(tone.low, 1));
          q.fillStyle = gr;
          q.fillRect(0, 0, c.width, c.height);
          q.globalCompositeOperation = 'destination-out';
          const out = q.createLinearGradient(0, c.height * 0.5, 0, c.height);
          out.addColorStop(0, 'rgba(0,0,0,0)');
          out.addColorStop(1, 'rgba(0,0,0,1)');
          q.fillStyle = out;
          q.fillRect(0, 0, c.width, c.height);
        });
        return { cv, f: pen.frame(id) };
      });
      const dark = V.cut || mix(tone.haze, [30, 18, 20], 0.78 - L.fog * 0.55);
      const bits = {};
      const shape = (id) => bits[id] || (bits[id] = { f: pen.frame(id), cv: cutOut(id, 1, (q, c) => { q.fillStyle = css(dark, 0.8); q.fillRect(0, 0, c.width, c.height); }) });
      return { ...L, walls, shape, dark };
    });
    made = { tone, moon, moonCol, pairs, u };
    return made;
  }

  function into(t, L, { cam, cw, ch, dpr }) {
    const z = cam.z * L.zk;
    const lx = mid + (cam.x - mid) * L.p;
    const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
    t.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cw / 2 - lx * z), dpr * (ch / 2 - ly * z));
  }
  const out = (t, view) => t.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  /** Where the moon stands on the screen. It is so far off that it hardly moves, and grows less than the cliffs do. */
  function moonAt({ cam, cw, ch }) {
    const m = V.moon;
    const z = 0.35 + 0.65 * cam.z;
    return { x: cw / 2 + (m.x - (cam.x - mid) * 0.17) * cam.z * 0.6, y: ch / 2 + (m.y - (cam.y - GROUND_Y) * 0.1) * cam.z * 0.62, r: m.r * z };
  }

  /** The still part, over the painted sky. */
  function still(t, M, view) {
    const P = pictures(M);
    const { cw, ch } = view;
    const m = moonAt(view);
    glow(t, m.x, m.y, m.r * 3.6, css2hex(P.moonCol), V.moon.halo * 0.55);
    glow(t, m.x, m.y, m.r * 1.7, css2hex(P.moonCol), V.moon.halo);
    const w = m.r * (360 / 340);
    t.drawImage(P.moon, m.x - w, m.y - w, w * 2, w * 2);
    P.pairs.forEach((L, n) => {
      into(t, L, view);
      const y = GROUND_Y + L.top;
      for (const s of [0, 1]) {
        const { cv, f } = L.walls[s];
        t.save();
        t.translate(mid + (s ? L.gap : -L.gap), y);
        if (s) t.scale(-1, 1);
        t.scale(L.k, L.k);
        t.drawImage(cv, f.dx, f.dy, f.dw, f.dh);
        // the same wall turned round carries on outwards
        t.translate(f.dx * 2 + 2, 0);
        t.scale(-1, 1);
        t.drawImage(cv, f.dx, f.dy, f.dw, f.dh);
        t.restore();
      }
      // haze pools between one pair and the next
      if (n < P.pairs.length - 1) {
        out(t, view);
        const z = view.cam.z * L.zk;
        const hy = ch / 2 + (GROUND_Y + 120 - (GROUND_Y + (view.cam.y - GROUND_Y) * L.p)) * z;
        const gr = t.createLinearGradient(0, hy - 160 * z, 0, hy + 760 * z);
        const c = P.tone.haze;
        gr.addColorStop(0, css(c, 0));
        gr.addColorStop(0.4, css(c, 0.2));
        gr.addColorStop(1, css(P.tone.low, P.pairs.length > 3 ? 0.36 : 0.62));
        t.fillStyle = gr;
        t.fillRect(0, hy - 160 * z, cw, ch);
      }
    });
    out(t, view);
  }
  const css2hex = (c) => '#' + c.map((v) => clamp(v, 0, 255).toString(16).padStart(2, '0')).join('');

  /** A pin of a wall, in the pair's own frame: [x, y]. */
  const pins = (L, s, what) => {
    const key = `${s}${what}`;
    L.at = L.at || {};
    return L.at[key] || (L.at[key] = L.walls[s].f.pins.filter((p) => p[2] === what).map(([x, y]) => [mid + (s ? 1 : -1) * (L.gap - x * L.k), GROUND_Y + L.top + y * L.k]));
  };
  const RODS = ['whip', 'derrick', 'net'];
  const TIP = { whip: (b) => [124 - 2 * b, -30 + (40 * b) / 3], derrick: () => [124, -34], net: () => [100, -32] };
  const END = { whip: 'end.whip', derrick: 'end.derrick', net: 'end.net' };
  const CATCH = ['wreck.hulk', 'wreck.crate', 'wreck.crystal'];
  function stamp(g, L, id, x, y, k) {
    if (!pen.has(id)) return;
    const { cv, f } = L.shape(id);
    g.drawImage(cv, x + f.dx * k, y + f.dy * k, f.dw * k, f.dh * k);
  }
  /** A far rod fishing: the line runs out, hangs, and comes back up, now and then with something on it. */
  function rod(g, L, s, [x, y], now, seed) {
    const kind = RODS[(seed + s) % 3];
    const k = (L.rods * L.k) / 1.05;
    const T = 15 + hash(seed, s + 3) * 9;
    const q = now / T + hash(seed, s + 5);
    const n = Math.floor(q);
    const ph = q - n;
    const deep = 130 + hash(n, seed + 7) * 260;
    const ease = (v) => v * v * (3 - 2 * v);
    const len = 26 + deep * (ph < 0.3 ? ease(ph / 0.3) : ph < 0.55 ? 1 : ph < 0.92 ? 1 - ease((ph - 0.55) / 0.37) : 0);
    const got = ph > 0.55 && hash(n, seed + 9) < 0.65;
    const bend = got && ph < 0.92 ? 3 : ph > 0.3 && ph < 0.55 ? 1 : 0;
    g.save();
    g.translate(x, y);
    if (s) g.scale(-1, 1);
    g.scale(k, k);
    stamp(g, L, kind === 'whip' ? `rod.whip.${bend}` : `rod.${kind}`, -22, -40, 1);
    const [tx, ty] = TIP[kind](bend);
    const hx = tx - 22 + Math.sin(now * 0.8 + seed) * (3 + len * 0.05);
    const hy = ty - 40 + len;
    g.strokeStyle = css(L.dark, 0.95);
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(tx - 22, ty - 40);
    g.quadraticCurveTo(tx - 22 + (hx - tx + 22) * 0.2, (ty - 40 + hy) / 2, hx, hy);
    g.stroke();
    if (got) stamp(g, L, CATCH[(n + seed) % 3], hx, hy + 24, 1);
    stamp(g, L, END[kind] + (kind !== 'whip' && got ? '.on' : ''), hx, hy, 1.15);
    g.restore();
  }
  const GUNS = [['g.howitzer', 'b.howitzer', 36, 40], ['g.heavyflak', 'b.heavyflak', 40, 40], ['g.twincannon', 'b.twincannon', 19, 40]];
  const aim = (seed) => -0.5 - hash(seed, 3) * 0.35;
  function gun(g, L, s, [x, y], i, kick) {
    const [base, barrel, px, py] = GUNS[i % GUNS.length];
    const k = L.k * 1.25;
    g.save();
    g.translate(x, y);
    if (s) g.scale(-1, 1);
    g.scale(k, k);
    g.translate(-34, -78);
    g.save();
    g.translate(px, py);
    g.rotate(aim(i + s * 5));
    stamp(g, L, barrel, -kick * 9, 0, 1);
    g.restore();
    stamp(g, L, base, 0, 0, 1);
    g.restore();
  }
  const muzzle = (L, s, [x, y], i) => {
    const [, , px, py] = GUNS[i % GUNS.length];
    const a = aim(i + s * 5);
    const k = L.k * 1.25;
    return [x + (s ? -1 : 1) * (px - 34 + Math.cos(a) * 62) * k, y + (py - 78 + Math.sin(a) * 62) * k];
  };

  /** The holds' own war. Shells are worked out from the time alone, so nothing is kept and a paused picture is always the same. */
  function live(g, M, view, now) {
    const P = pictures(M);
    const fight = M ? clamp(war(M) * 4, 0, 1) : 0;
    P.pairs.forEach((L, n) => {
      g.save();
      const near = P.pairs[n + 1];
      if (near) {
        // the next pair stands in front of this one
        into(g, near, view);
        g.beginPath();
        g.rect(mid - near.gap - 40 * near.k, -1e5, (near.gap + 40 * near.k) * 2, 2e5);
        g.clip();
      }
      into(g, L, view);
      for (const s of [0, 1]) {
        for (const [i, p] of pins(L, s, 'red').entries()) if (Math.sin(now * (1.4 + i * 0.5) + i * 2 + s + n) > 0.35) glow(g, p[0], p[1], 20 * L.k, '#ff4a3a', 0.75 * (1 - L.fog * 0.5));
        for (const [i, p] of pins(L, s, 'smoke').entries()) {
          for (let q = 0; q < 4; q++) {
            const u = (now * 0.09 + q / 4 + hash(i, s + n)) % 1;
            pen.puff(g, 'soot', q + i, p[0] + u * u * 70 * L.k, p[1] - u * 150 * L.k, (12 + u * 44) * L.k, 0.34 * (1 - u) * Math.min(1, u * 6) * (1 - L.fog * 0.4), u * 2 + i);
          }
        }
        if (L.rods) pins(L, s, 'rod').forEach((p, i) => rod(g, L, s, p, now, i + n * 3 + s * 5));
      }
      const kicks = {};
      const shots = [];
      const slots = Math.ceil(L.war * 5);
      for (let c = 0; c < slots; c++) {
        const T = slots / L.war;
        const q = now / T + c / slots;
        const id = Math.floor(q);
        const t = (q - id) * T;
        if (hash(id, c + n * 9 + 1) > 0.35 + 0.65 * fight || fight <= 0) continue;
        const s = hash(id, c + n * 9 + 2) < 0.5 ? 0 : 1;
        const from = pins(L, s, 'gun');
        const to = pins(L, 1 - s, 'room');
        const gi = Math.floor(hash(id, c + 3) * from.length);
        const a = muzzle(L, s, from[gi], gi);
        const b = to[Math.floor(hash(id, c + 4) * to.length)];
        if (t < 0.3) kicks[`${s}${gi}`] = 1 - t / 0.3;
        shots.push({ a, b, t, s, id });
      }
      for (const s of [0, 1]) pins(L, s, 'gun').forEach((p, i) => gun(g, L, s, p, i, kicks[`${s}${i}`] || 0));
      const bright = 1 - L.fog * 0.35;
      const ember = V.cut ? [255, 178, 140] : [255, 142, 98];
      for (const { a, b, t, id } of shots) {
        const fly = 1.9;
        const up = (150 + 90 * hash(id, 8)) * L.k + 40;
        const at = (u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u) - up * 4 * u * (1 - u)];
        if (t < 0.22) {
          glow(g, a[0], a[1], 95 * L.k, '#ffb35a', bright * (1 - t / 0.22));
          glow(g, a[0], a[1], 34 * L.k, '#fff0c8', bright * (1 - t / 0.22));
        }
        if (t < 1.5) pen.puff(g, 'dust', id, a[0], a[1] - t * 14 * L.k, (14 + t * 26) * L.k, 0.4 * (1 - t / 1.5), t);
        if (t < fly) {
          const u = t / fly;
          g.lineCap = 'round';
          for (let e = 0; e < 5; e++) {
            const p = at(Math.max(0, u - e * 0.022));
            const q = at(Math.max(0, u - (e + 1) * 0.022));
            // ember red and thin, so nobody takes them for the shells that matter, which are yellow
            g.strokeStyle = `rgba(${ember[0]},${ember[1] - e * 14},${ember[2] - e * 10},${bright * (0.8 - e * 0.16)})`;
            g.lineWidth = (3.2 - e * 0.5) * Math.max(0.6, L.k);
            g.beginPath();
            g.moveTo(p[0], p[1]);
            g.lineTo(q[0], q[1]);
            g.stroke();
          }
          const p = at(u);
          glow(g, p[0], p[1], 15 * L.k, css2hex(ember), 0.6 * bright);
        } else {
          const e = t - fly;
          if (e < 0.55) {
            pen.blast(g, id, e / 0.55, b[0], b[1], 58 * L.k, 0, bright);
            glow(g, b[0], b[1], 150 * L.k, '#ff9a4a', 0.75 * bright * (1 - e / 0.55));
          }
          for (let q = 0; q < 3; q++) if (e < 4) pen.puff(g, 'soot', id + q, b[0] + (q - 1) * 16 * L.k + e * 6, b[1] - e * (16 + q * 7) * L.k, (22 + e * 15) * L.k, 0.5 * bright * Math.min(1, e * 5) * (1 - e / 4), e * 0.3 + q);
        }
      }
      // now and then a beam holds for a moment
      const bt = now / 9 + n * 0.4;
      const bn = Math.floor(bt);
      const be = (bt - bn) * 9;
      if (L.war && fight > 0.3 && hash(bn, n + 40) < 0.6 && be < 0.7) {
        const s = hash(bn, 41) < 0.5 ? 0 : 1;
        const from = pins(L, s, 'gun');
        const a = muzzle(L, s, from[2], 2);
        const to = pins(L, 1 - s, 'room');
        const b = to[Math.floor(hash(bn, 43) * to.length)];
        const k = Math.sin((be / 0.7) * Math.PI) * bright;
        for (const [w, col] of [[15, 'rgba(110,236,255,0.16)'], [6, 'rgba(130,240,255,0.5)'], [2, 'rgba(240,255,255,0.95)']]) {
          g.globalAlpha = k;
          g.strokeStyle = col;
          g.lineWidth = w * Math.max(0.6, L.k);
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
          g.stroke();
        }
        g.globalAlpha = 1;
        glow(g, b[0], b[1], 80 * L.k, '#7af0ff', 0.7 * k);
      }
      g.restore();
    });
    out(g, view);
  }

  return { tones: [V.from, V.to], skies: V.skies, still, live };
};
