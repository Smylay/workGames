// Daily Grind, Chalkboard look: the cup and the coffee empire round it are drawn in chalk, stroke by stroke,
// as they are bought. It reads the game through G and changes nothing in it. The doodles are in doodles.js;
// the slate, the frame and the chalk's grain are made by dev/art/daily-grind.py.
WorkGames.dailyGrind = WorkGames.dailyGrind || {};
(function (D) {
  'use strict';
  const TAU = Math.PI * 2;
  const CHALK = { w: [238, 238, 228], y: [255, 216, 112], o: [208, 148, 98], r: [246, 132, 122], b: [136, 200, 240], g: [156, 220, 150], p: [200, 166, 238] };
  const GOLD = 'y';
  // What is on the board once you own 1, 10, 25, 50 and 100 of something: where it stands on a board of
  // 1000 by 700, and how big. The middle is kept clear for the cup.
  const AT = [1, 10, 25, 50, 100];
  const PLACES = {
    intern: [[108, 322, 0.95], [178, 326, 0.85], [246, 320, 0.95], [48, 326, 0.75], [306, 328, 0.75]],
    drip: [[300, 452, 0.95], [238, 452, 0.95], [176, 452, 0.95], [114, 452, 0.95], [52, 452, 0.95]],
    barista: [[700, 322, 0.95], [772, 322, 0.95], [842, 322, 0.95], [908, 322, 0.95], [964, 322, 0.85]],
    espresso: [[272, 560, 0.85], [160, 560, 0.85], [60, 560, 0.75], [728, 560, 0.75], [930, 560, 0.7]],
    cafe: [[500, 680, 0.86], [372, 680, 0.86], [628, 680, 0.86], [248, 680, 0.8], [748, 680, 0.8]],
    roastery: [[905, 680, 0.86], [828, 680, 0.62], [975, 680, 0.5]],
    farm: [[92, 684, 0.95], [28, 640, 0.5], [170, 640, 0.5], [92, 610, 0.42], [152, 594, 0.36]],
    ship: [[826, 446, 0.95], [724, 464, 0.6], [936, 462, 0.62], [880, 482, 0.4], [760, 490, 0.36]],
    exchange: [[872, 172, 0.98], [744, 172, 0.72], [956, 120, 0.5], [680, 120, 0.45], [800, 82, 0.4]],
    lab: [[92, 176, 0.98], [200, 176, 0.78], [282, 112, 0.5], [40, 96, 0.45], [148, 82, 0.4]],
  };
  // On a narrow screen there is no room beside the cup: one of each below it, in two rows of five.
  const STREET = ['farm', 'lab', 'roastery', 'exchange', 'ship', 'intern', 'drip', 'barista', 'espresso', 'cafe'];

  let ready = null;
  let pic = null;
  D.loadChalkboard = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ chalk: 'games/daily-grind/chalk.webp', board: 'games/daily-grind/board.webp', tray: 'games/daily-grind/tray.webp' }).then((all) => (pic = all)),
      document.fonts.load('20px "Chalk"').catch(() => {}),
      document.fonts.load('20px "Menu"').catch(() => {}),
    ]);
    return ready;
  };

  // ------------------------------------------------------------------ chalk
  const sticks = {};
  /** Chalk of a colour, as a pattern with the slate showing through. */
  function stick(c, colour) {
    if (!sticks[colour]) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 256;
      const t = tile.getContext('2d');
      t.drawImage(pic.chalk, 0, 0, 256, 256);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = `rgb(${CHALK[colour]})`;
      t.fillRect(0, 0, 256, 256);
      sticks[colour] = tile;
    }
    return c.createPattern(sticks[colour], 'repeat');
  }

  function smooth(p) {
    const at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
    const out = [];
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let k = 0; k < 7; k++) {
        const t = k / 7;
        out.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)));
      }
    }
    out.push(p[p.length - 1]);
    return out;
  }

  function between(a, b) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
    return Array.from({ length: n }, (_, i) => [0, 1].map((k) => a[k] + ((b[k] - a[k]) * (i + 1)) / n));
  }

  const lines = new Map();
  /** A doodle's strokes as lists of points, with their lengths. */
  function strokes(name) {
    if (!lines.has(name)) {
      lines.set(name, D.doodles[name].map(([colour, kind, wide, ...n]) => {
        let p = [];
        if (kind === 'e') {
          const [x, y, rx, ry, a, b] = n;
          for (let i = 0; i <= 36; i++) {
            const t = (a + ((b - a) * i) / 36) * TAU - 1.6;
            p.push([x + rx * Math.cos(t), y + ry * Math.sin(t)]);
          }
        } else {
          for (let i = 0; i < n.length; i += 2) p.push([n[i], n[i + 1]]);
          if (kind === 's') p = smooth(p);
          else if (kind === 'l') p = p.flatMap((b, i) => between(p[i - 1] || b, b)); // short steps, so half of one can be drawn
        }
        let long = 0;
        for (let i = 1; i < p.length; i++) long += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        return { colour, kind, wide, p, long: kind === 'f' ? 60 : long + 6 };
      }));
    }
    return lines.get(name);
  }
  const length = (name) => strokes(name).reduce((sum, s) => sum + s.long, 0);

  /** Draw what a doodle has between two lengths of its line. shake moves the hand a little. */
  function chalk(c, name, x, y, size, { from = 0, to = Infinity, shake = 0, seed = 0, one = null, bold = 1 } = {}) {
    let done = 0;
    c.save();
    c.lineCap = c.lineJoin = 'round';
    for (const [n, s] of strokes(name).entries()) {
      const start = done;
      done += s.long;
      if (done <= from || start >= to) continue;
      const colour = one || s.colour;
      const hand = (i) => {
        const [a, b] = s.p[i];
        const q = n * 3.1 + seed * 7.7 + i * 0.35;
        return [x + (a + Math.sin(q * 1.7) * shake) * size, y + (b + Math.cos(q * 2.3) * shake) * size];
      };
      if (s.kind === 'f') {
        if (from > start) continue; // rubbed on once, when its turn comes
        c.beginPath();
        s.p.forEach((_, i) => c.lineTo(...hand(i)));
        c.closePath();
        c.globalAlpha = 0.24;
        c.fillStyle = stick(c, colour);
        c.fill();
        continue;
      }
      const a = Math.max(0, from - start - 2);
      const b = to - start;
      c.beginPath();
      let along = 0;
      let pen = false;
      for (let i = 0; i < s.p.length; i++) {
        if (i) along += Math.hypot(s.p[i][0] - s.p[i - 1][0], s.p[i][1] - s.p[i - 1][1]);
        if (along < a - 6 && i < s.p.length - 1) continue;
        if (along > b + 6 && pen) break;
        c[pen ? 'lineTo' : 'moveTo'](...hand(i));
        pen = true;
      }
      const wide = Math.max(1.2, s.wide * size * 1.22 * bold);
      c.globalAlpha = 0.10;
      c.strokeStyle = `rgb(${CHALK[colour]})`;
      c.lineWidth = wide * 2.6;
      c.stroke();
      c.globalAlpha = 1;
      c.strokeStyle = stick(c, colour);
      c.lineWidth = wide;
      c.stroke();
    }
    c.restore();
  }

  const canvas = (cls) => {
    const el = document.createElement('canvas');
    el.className = cls;
    el.setAttribute('aria-hidden', 'true');
    return el;
  };

  D.chalkboard = function chalkboard(G) {
    const { h, left, cup, fxLayer } = G;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dice = 9; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 20; i++) random();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);

    // ---------------------------------------------------------------- the drawing round the cup
    // Two drawings of the same thing, a shade apart, shown in turn: the lines seem alive.
    const murals = [canvas('ch-mural'), canvas('ch-mural')];
    const wall = h('div', { class: 'ch-wall', 'aria-hidden': 'true' }, murals);
    const tray = h('div', { class: 'ch-tray', 'aria-hidden': 'true' });
    left.prepend(wall);
    G.app.append(tray);
    let drawn = new Map(); // doodle id → true once it is on the board
    let queue = []; // being drawn now: { name, x, y, size, at, long }
    let running = 0;

    /** Everything that should be on the board now, in the order it was earned. */
    function wanted() {
      const w = wall.clientWidth;
      const tall = wall.clientHeight;
      if (!w || !tall) return [];
      const narrow = w < 640;
      const unit = Math.min(w / 1000, tall / 700);
      const out = [];
      const put = (id, name, x, y, size, seed) => out.push({ id, name, x: (x * w) / 1000, y: (y * tall) / 700, size: size * unit, seed });
      if (!narrow) {
        if (G.owned.drip) put('shelf-l', 'shelf', 176, 452, 1.16, 1);
        if (G.owned.barista) put('shelf-r', 'shelf', 836, 322, 1.05, 2);
        if (G.owned.cafe || G.owned.roastery || G.owned.farm) put('ground', 'ground', 500, 682, 1.02, 1);
      }
      for (const p of G.PRODUCERS) {
        const own = G.owned[p.id] || 0;
        if (narrow) {
          const at = STREET.indexOf(p.id);
          const step = w / 5;
          if (own) out.push({ id: p.id, name: p.id, x: step * ((at % 5) + 0.5), y: tall - 12 - (at < 5 ? step * 1.02 : 0), size: step / 142, seed: at });
          continue;
        }
        PLACES[p.id].forEach(([x, y, size], i) => {
          if (own >= AT[i]) put(`${p.id}${i}`, p.id, x, y, size, i);
        });
      }
      if (!narrow) {
        // A star over the cup for every upgrade.
        G.upgrades.forEach((id, i) => {
          const row = Math.floor(i / 11);
          const n = i % 11;
          put(`star ${id}`, 'star', 352 + n * 29.5 + (row % 2) * 13 + 5 * Math.sin(i * 2.4), 26 + row * 21 + 5 * Math.cos(i * 3.7), 0.62 + 0.2 * Math.sin(i * 5.1), i);
        });
      }
      return out;
    }

    const paint = (o, from, to) =>
      murals.forEach((el, k) => {
        const c = el.getContext('2d');
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        chalk(c, o.name, o.x, o.y, o.size, { from, to, shake: k ? 0.62 : 0.3, seed: o.seed + k * 5 });
      });

    /** Put new doodles in line to be drawn; wipe the board first if it has changed size. */
    function refresh(fresh) {
      if (fresh) {
        for (const el of murals) {
          el.width = Math.round(wall.clientWidth * ratio);
          el.height = Math.round(wall.clientHeight * ratio);
        }
        drawn = new Map();
        queue = [];
      }
      for (const o of wanted()) {
        if (drawn.has(o.id)) continue;
        drawn.set(o.id, true);
        if (fresh || calm) paint(o, 0, Infinity);
        else queue.push({ ...o, at: 0, long: length(o.name) });
      }
      if (queue.length && !running) running = requestAnimationFrame(draw);
    }

    let before = 0;
    function draw(now) {
      const dt = Math.min(0.05, before ? (now - before) / 1000 : 0.016);
      before = now;
      // The longer the line behind it, the faster the hand.
      let ink = dt * (520 + queue.reduce((sum, o) => sum + o.long - o.at, 0) * 0.9);
      while (ink > 0.01 && queue.length) { // not > 0: a rounding error is too short a line to ever use up
        const o = queue[0];
        const to = Math.min(o.long, o.at + ink);
        paint(o, o.at, to);
        ink -= to - o.at;
        o.at = to;
        if (o.at >= o.long) queue.shift();
      }
      running = queue.length ? requestAnimationFrame(draw) : 0;
      if (!running) before = 0;
    }

    // ---------------------------------------------------------------- the cup
    const frames = calm ? [canvas('ch-cup')] : [canvas('ch-cup'), canvas('ch-cup'), canvas('ch-cup')];
    const steam = canvas('ch-steam');
    cup.replaceChildren(...frames, steam);

    function drawCup() {
      const size = cup.clientWidth;
      if (!size) return;
      frames.forEach((el, k) => {
        el.width = el.height = Math.round(size * ratio);
        const c = el.getContext('2d');
        c.scale(ratio, ratio);
        chalk(c, 'cup', 0, size * 0.02, size / 200, { shake: 0.45, seed: k * 3 });
      });
      steam.width = Math.round(size * ratio);
      steam.height = Math.round(size * 0.5 * ratio);
    }

    let tick = 0;
    function boil() {
      if (document.hidden) return;
      tick += 1;
      frames.forEach((el, k) => (el.style.visibility = k === tick % frames.length ? 'visible' : 'hidden'));
      if (tick % 3 === 0) murals.forEach((el, k) => (el.style.visibility = k === (tick / 3) % 2 ? 'visible' : 'hidden'));
      // Steam: three lines that climb and curl.
      const c = steam.getContext('2d');
      const w = steam.width;
      const tall = steam.height;
      c.clearRect(0, 0, w, tall);
      c.lineCap = c.lineJoin = 'round';
      const hot = G.rush ? 1.6 : 1;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        for (let k = 0; k <= 16; k++) {
          const up = k / 16;
          const x = w * (0.40 + i * 0.10) + Math.sin(up * 7 + i * 1.9 - tick * 0.5 * hot) * w * (0.012 + 0.028 * up) * hot;
          c.lineTo(x, tall * (0.96 - up * (0.66 + 0.22 * (i % 2)) * Math.min(1.1, hot)));
        }
        c.globalAlpha = 0.72 + 0.2 * Math.sin(tick * 0.9 + i * 2);
        c.strokeStyle = stick(c, G.rush ? 'y' : 'w');
        c.lineWidth = w * 0.017;
        c.stroke();
      }
    }

    // ---------------------------------------------------------------- what happens
    function dust(x, y, n, colour) {
      if (calm) return;
      for (let i = 0; i < n && fxLayer.childElementCount < 60; i++) {
        const a = random() * TAU;
        const d = 30 + random() * 60;
        const el = h('i', { class: 'ch-dust', style: `left:${x}px;top:${y}px;--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d + 26}px;--s:${3 + random() * 5}px;--c:rgb(${CHALK[colour]})` });
        fxLayer.append(el);
        setTimeout(() => el.remove(), 700);
      }
    }

    function brew({ at, text }) {
      const rect = fxLayer.getBoundingClientRect();
      const x = at ? at.x : rect.width / 2 + (random() - 0.5) * rect.width * 0.4;
      const y = at ? at.y : rect.height * 0.42;
      const number = h('span', { class: 'dg-float', style: `left:${x}px;top:${y}px;--tilt:${(random() - 0.5) * 14}deg` }, text);
      fxLayer.append(number);
      setTimeout(() => number.remove(), 900);
      dust(x, y, 5, 'o');
    }

    refresh(true);
    drawCup();
    boil();
    const clock = calm ? 0 : setInterval(boil, 150);
    let seen = '';
    const watch = new ResizeObserver(() => {
      const now = `${wall.clientWidth} ${wall.clientHeight} ${cup.clientWidth}`;
      if (now === seen) return;
      seen = now;
      refresh(true);
      drawCup();
    });
    watch.observe(wall);
    watch.observe(cup);

    return {
      /** A small doodle for the menu. */
      icon(el, id) {
        const size = id === 'golden' ? 64 : 48;
        const c = canvas('ch-icon');
        c.width = c.height = size * 2;
        const p = c.getContext('2d');
        const name = { click: 'hand', bean: 'bean', golden: 'goldbean' }[id] || id;
        const box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
        for (const s of strokes(name)) for (const [x, y] of s.p) {
          box.x0 = Math.min(box.x0, x);
          box.x1 = Math.max(box.x1, x);
          box.y0 = Math.min(box.y0, y);
          box.y1 = Math.max(box.y1, y);
        }
        const k = (size * 2 - 10) / Math.max(box.x1 - box.x0, box.y1 - box.y0);
        chalk(p, name, size - (k * (box.x0 + box.x1)) / 2, size - (k * (box.y0 + box.y1)) / 2, k, { bold: Math.max(1, 2.6 / k), one: id === 'golden' ? GOLD : null });
        el.replaceChildren(c);
      },
      on(name, data) {
        if (name === 'brew') brew(data);
        else if (name === 'hire' || name === 'upgrade') refresh(false);
        else if (name === 'caught') dust(fxLayer.clientWidth / 2, fxLayer.clientHeight / 2, 24, 'y');
        else if (name === 'wiped') setTimeout(() => refresh(true), 0);
      },
      remove() {
        clearInterval(clock);
        cancelAnimationFrame(running);
        watch.disconnect();
        wall.remove();
        tray.remove();
        cup.replaceChildren();
        fxLayer.replaceChildren();
      },
    };
  };
})(WorkGames.dailyGrind);
