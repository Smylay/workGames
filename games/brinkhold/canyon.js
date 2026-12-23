// The canyon behind the war: other holds on both of its walls, a blood moon filling the gap between them, and their own war going on
// in front of it, all in black shapes. look.js asks it to draw; it only reads the time and the siege. Pictures: dev/art/brink/canyon.js.
WorkGames.holdCanyon = ({ B, pen, glow, hash, clamp, lerp, war }) => {
  const { WORLD_W, GROUND_Y } = B;
  const mid = WORLD_W / 2;
  const mix = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const TONE = { haze: [134, 62, 46], low: [58, 34, 31] };
  const MIST = [168, 104, 84];
  const CUT = [38, 19, 23]; // what stands against the moon
  const MOON = { y: -25, r: 344, col: [204, 72, 52], halo: 0.3 };
  // The pairs of cliffs, far to near. p: how far a pair moves with the camera; zk: how much it grows with it; gap: half the width
  // between the cliffs; k: their size; fog: how black they are; war: shells a second between them; rods: the size of their rods.
  const PAIRS = [
    { p: 0.16, zk: 0.6, gap: 330, top: 40, k: 0.7, fog: 0.62, war: 0.7, rods: 1.7 },
    { p: 0.3, zk: 0.7, gap: 560, top: -40, k: 1.05, fog: 0.72, war: 0.4, rods: 2.5 },
  ];
  // What the difficulty changes. fire: shells a second, against the pairs' own; mist: how much of it lies at the foot of the cliffs;
  // burn: rooms on fire on each wall once the war is on; brood: eggs up the walls.
  const MOODS = {
    easy: { fire: 0.55, mist: 0.75, burn: 0, brood: false },
    normal: { fire: 1, mist: 0, burn: 0, brood: false },
    hard: { fire: 1.6, mist: 0, burn: 2, brood: true },
  };
  const moodOf = (M) => MOODS[M ? M.diff : 'normal'] || MOODS.normal;

  const cutOut = (id, res, paint) => {
    const cv = pen.cut(id, res);
    const q = cv.getContext('2d');
    q.globalCompositeOperation = 'source-atop';
    paint(q, cv);
    return cv;
  };
  let made = null;
  /** The pictures with this air's haze on them, and the brood's eggs if it is here: made once a siege. */
  function pictures(M) {
    const { brood } = moodOf(M);
    if (made && made.brood === brood) return made;
    const moon = cutOut('canyon.moon', 1, (q, cv) => {
      q.globalCompositeOperation = 'multiply';
      q.fillStyle = css(MOON.col);
      q.fillRect(0, 0, cv.width, cv.height);
      q.globalCompositeOperation = 'destination-in'; // multiply also fills the corners
      const f = pen.frame('canyon.moon');
      q.drawImage(f.lv[0], f.x, f.y, f.w, f.h, 0, 0, cv.width, cv.height);
      // its foot sinks into the smog
      q.globalCompositeOperation = 'destination-out';
      const gr = q.createLinearGradient(0, cv.height * 0.5, 0, cv.height * 0.96);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, 'rgba(0,0,0,1)');
      q.fillStyle = gr;
      q.fillRect(0, 0, cv.width, cv.height);
    });
    const pairs = PAIRS.map((L, n) => {
      const bits = {};
      const shape = (id) => bits[id] || (bits[id] = { f: pen.frame(id), cv: cutOut(id, 1, (q, c) => { q.fillStyle = css(CUT, 0.8); q.fillRect(0, 0, c.width, c.height); }) });
      const res = clamp(L.k * L.zk * 1.7, 0.2, 1);
      const walls = [0, 1].map((s) => {
        const id = `canyon.${(s + n) % 2}`;
        const cv = cutOut(id, res, (q, c) => {
          const gr = q.createLinearGradient(0, 0, 0, c.height);
          gr.addColorStop(0, css(CUT, L.fog));
          gr.addColorStop(0.4, css(mix(CUT, TONE.low, 0.4), lerp(L.fog, 1, 0.12)));
          gr.addColorStop(1, css(TONE.low, 1));
          q.fillStyle = gr;
          q.fillRect(0, 0, c.width, c.height);
          q.globalCompositeOperation = 'destination-out';
          const out = q.createLinearGradient(0, c.height * 0.5, 0, c.height);
          out.addColorStop(0, 'rgba(0,0,0,0)');
          out.addColorStop(1, 'rgba(0,0,0,1)');
          q.fillStyle = out;
          q.fillRect(0, 0, c.width, c.height);
        });
        const f = pen.frame(id);
        if (brood) {
          const q = cv.getContext('2d');
          q.setTransform(f.s * res, 0, 0, f.s * res, -f.dx * f.s * res, -f.dy * f.s * res);
          q.globalCompositeOperation = 'source-over';
          f.pins.filter((p) => p[2] === 'brood').forEach(([x, y], i) => {
            const egg = `brood.${(i + s * 2) % 4}`;
            const k = 1.05 + 0.5 * hash(i, s + 61);
            q.globalAlpha = 1 - 0.16 * i;
            stamp(q, { shape }, egg, x, y, k);
            for (const [ex, ey] of pen.frame(egg).pins) glow(q, x + ex * k, y + ey * k, 26 * k, '#a8c860', 0.3 - 0.05 * i);
          });
        }
        return { cv, f };
      });
      return { ...L, walls, shape };
    });
    made = { moon, pairs, brood };
    return made;
  }

  /** From the screen to a pair's own frame. ox, oy: how far the whole picture is moved, in screen units. */
  function into(t, L, { cam, cw, ch, dpr }, ox = 0, oy = 0) {
    const z = cam.z * L.zk;
    const lx = mid + (cam.x - mid) * L.p;
    const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
    t.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cw / 2 - lx * z + ox), dpr * (ch / 2 - ly * z + oy));
  }
  const out = (t, view) => t.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);

  /** One pair of cliffs, as far as the screen (or a picture w wide with its corner at -ox, -oy) shows it. */
  function cliffs(t, L, view, ox = 0, oy = 0, w = view.cw) {
    const z = view.cam.z * L.zk;
    const lx = mid + (view.cam.x - mid) * L.p;
    const x0 = lx - (view.cw / 2 + ox) / z;
    const x1 = x0 + w / z;
    into(t, L, view, ox, oy);
    for (const s of [0, 1]) {
      const { cv, f } = L.walls[s];
      const foot = mid + (s ? L.gap : -L.gap);
      const d = s ? -1 : 1;
      const wide = f.dw * L.k;
      const rim = foot + d * (f.dx + f.dw) * L.k; // its edge on the gap side
      for (const turned of [false, true]) {
        // the same wall turned round carries on outwards
        const a = rim - d * wide * (turned ? 2 : 1);
        if (Math.max(a, a + d * wide) < x0 || Math.min(a, a + d * wide) > x1) continue;
        t.save();
        t.translate(foot, GROUND_Y + L.top);
        t.scale(d * L.k, L.k);
        if (turned) {
          t.translate(f.dx * 2 + 2, 0);
          t.scale(-1, 1);
        }
        t.drawImage(cv, f.dx, f.dy, f.dw, f.dh);
        t.restore();
      }
    }
  }

  /** The moon, its light, the far cliffs and the haze at their feet. */
  function far(t, M, view, ox, oy, w, h) {
    const P = pictures(M);
    const { cam, cw, ch, dpr } = view;
    const L = P.pairs[0];
    const z = cam.z * L.zk;
    const px = cw / 2 - (cam.x - mid) * L.p * z + ox;
    const py = ch / 2 - (cam.y - GROUND_Y) * L.p * z + oy; // where the ground's middle stands
    const m = { x: px, y: py + MOON.y * cam.z, r: MOON.r * cam.z }; // it moves and grows with the far cliffs, so it always fills the gap
    t.setTransform(dpr, 0, 0, dpr, 0, 0);
    glow(t, m.x, m.y, m.r * 3.6, css2hex(MOON.col), MOON.halo * 0.55);
    glow(t, m.x, m.y, m.r * 1.7, css2hex(MOON.col), MOON.halo);
    const q = m.r * (360 / 340);
    t.drawImage(P.moon, m.x - q, m.y - q, q * 2, q * 2);
    cliffs(t, L, view, ox, oy, w);
    t.setTransform(dpr, 0, 0, dpr, 0, 0);
    haze(t, M, py + 120 * z, z, w, h, 0.2, 0.62);
  }
  /** Haze from y down: a at its thickest, end at the bottom. An easy siege has mist in it too. */
  function haze(t, M, y, z, w, h, a, end) {
    const { mist } = moodOf(M);
    const top = y - 160 * z;
    const gr = t.createLinearGradient(0, top, 0, y + 760 * z);
    const c = mix(TONE.haze, MIST, mist * 0.6);
    gr.addColorStop(0, css(c, 0));
    gr.addColorStop(0.4, css(c, lerp(a, 0.5, mist)));
    gr.addColorStop(1, css(mix(TONE.low, c, mist * 0.7), lerp(end, 0.9, mist)));
    t.fillStyle = gr;
    t.fillRect(0, top, w, Math.max(0, h - top));
  }

  // All of that moves as one, so it is a single picture, a little larger than the screen, that slides with the camera and stretches
  // with the zoom. It is made again when it no longer covers the screen, is stretched too far, or the zoom has settled.
  const EDGE = 210;
  let plate = null;
  let lastZ = 0;
  function farPlate(t, M, view) {
    const { cam, cw, ch, dpr } = view;
    const settled = cam.z === lastZ;
    lastZ = cam.z;
    const L = PAIRS[0];
    const x = (cw / 2 - (cam.x - mid) * L.p * L.zk * cam.z) * dpr; // where the ground's middle stands
    const y = (ch / 2 - (cam.y - GROUND_Y) * L.p * L.zk * cam.z) * dpr;
    const key = `${cw}|${ch}|${dpr}|${M ? M.diff : ''}`;
    const place = () => {
      const k = cam.z / plate.z;
      return { k, x: x - plate.x * k, y: y - plate.y * k };
    };
    const good = () => {
      if (!plate || plate.key !== key || (settled && plate.z !== cam.z)) return false;
      const at = place();
      return at.k < 1.7 && at.x <= 0 && at.y <= 0 && at.x + plate.cv.width * at.k >= cw * dpr && at.y + plate.cv.height * at.k >= ch * dpr;
    };
    if (!good()) {
      const cv = plate ? plate.cv : document.createElement('canvas');
      cv.width = Math.ceil((cw + EDGE * 2) * dpr); // also wipes it
      cv.height = Math.ceil((ch + EDGE * 2) * dpr);
      far(cv.getContext('2d'), M, view, EDGE, EDGE, cw + EDGE * 2, ch + EDGE * 2);
      plate = { cv, key, z: cam.z, x: x + EDGE * dpr, y: y + EDGE * dpr };
    }
    const at = place();
    t.setTransform(1, 0, 0, 1, 0, 0);
    if (at.k === 1) t.drawImage(plate.cv, Math.round(at.x), Math.round(at.y));
    else t.drawImage(plate.cv, at.x, at.y, plate.cv.width * at.k, plate.cv.height * at.k);
  }

  /** The still part, over the painted sky. */
  function still(t, M, view) {
    farPlate(t, M, view);
    const L = pictures(M).pairs[1];
    cliffs(t, L, view);
    out(t, view);
    const z = view.cam.z * L.zk;
    if (moodOf(M).mist) haze(t, M, view.ch / 2 + (330 - (view.cam.y - GROUND_Y) * L.p) * z, z, view.cw, view.ch, 0, 0);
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
    g.strokeStyle = css(CUT, 0.95);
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
    const mood = moodOf(M);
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
      const lx = mid + (view.cam.x - mid) * L.p;
      const half = view.cw / 2 / (view.cam.z * L.zk) + 260 * L.k;
      const seen = (x) => Math.abs(x - lx) < half;
      for (const s of [0, 1]) {
        for (const [i, p] of pins(L, s, 'red').entries()) if (seen(p[0]) && Math.sin(now * (1.4 + i * 0.5) + i * 2 + s + n) > 0.35) glow(g, p[0], p[1], 20 * L.k, '#ff4a3a', 0.75 * (1 - L.fog * 0.5));
        for (const [i, p] of pins(L, s, 'smoke').entries()) {
          if (!seen(p[0])) continue;
          for (let q = 0; q < 4; q++) {
            const u = (now * 0.09 + q / 4 + hash(i, s + n)) % 1;
            pen.puff(g, 'soot', q + i, p[0] + u * u * 70 * L.k, p[1] - u * 150 * L.k, (12 + u * 44) * L.k, 0.34 * (1 - u) * Math.min(1, u * 6) * (1 - L.fog * 0.4), u * 2 + i);
          }
        }
        if (mood.brood) pins(L, s, 'brood').forEach(([x, y], i) => {
          if (seen(x)) glow(g, x, y - 130 * L.k, 170 * L.k, '#a8c860', (0.1 + 0.1 * Math.sin(now * 1.1 + i * 2 + s)) * (1 - 0.16 * i)); // they breathe
        });
        for (let i = 0; i < mood.burn && fight; i++) {
          const at = pins(L, s, 'room');
          const [x, y] = at[Math.floor(hash(i, s + n * 3 + 71) * at.length)];
          if (!seen(x)) continue;
          const k = L.k * fight;
          glow(g, x, y, 110 * k, '#ff8a3a', 0.42 + 0.12 * Math.sin(now * 9 + i * 3) * Math.sin(now * 5.3));
          for (let q = 0; q < 5; q++) {
            const u = (now * 0.13 + q / 5 + hash(i, s + 81)) % 1;
            pen.puff(g, 'soot', q + i, x + u * u * 60 * k, y - 20 * k - u * 230 * k, (16 + u * 58) * k, 0.5 * (1 - u) * Math.min(1, u * 7), u * 2 + i);
          }
          pen.flames(g, x - 27 * k, y + 21 * k, 54 * k, 36 * k, now, i * 5 + s, 0.75);
        }
        pins(L, s, 'rod').forEach((p, i) => seen(p[0]) && rod(g, L, s, p, now, i + n * 3 + s * 5));
      }
      const kicks = {};
      const shots = [];
      const rate = L.war * mood.fire;
      const slots = Math.ceil(rate * 5);
      for (let c = 0; c < slots; c++) {
        const T = slots / rate;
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
      for (const s of [0, 1]) pins(L, s, 'gun').forEach((p, i) => seen(p[0]) && gun(g, L, s, p, i, kicks[`${s}${i}`] || 0));
      const bright = 1 - L.fog * 0.35;
      const ember = [255, 178, 140];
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
      if (fight > 0.3 && hash(bn, n + 40) < 0.6 && be < 0.7) {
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

  return { tone: TONE, sky: 'sky.blood', still, live };
};
