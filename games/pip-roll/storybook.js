// Pip Roll, Pop-Up Book look: every level is a spread of a paper pop-up book, and its trees, castles and
// tents fold up out of the page as Pip rolls towards them. It reads the game through G and changes nothing
// in it. The pop-ups are made by dev/art/pip-roll.py; the ground is cut from tinted paper here, a stretch at
// a time, and kept.
WorkGames.pipRoll = WorkGames.pipRoll || {};
(function (P) {
  'use strict';
  const TAU = Math.PI * 2;
  let ready = null;
  let pic = null;

  /** The pop-ups, the paper and the lettering, before the first frame. */
  P.loadStorybook = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ popups: 'games/pip-roll/popups.webp', paper: 'games/pip-roll/paper.webp' }).then((all) => (pic = all)),
      document.fonts.load('20px "Story"').catch(() => {}),
      document.fonts.load('800 20px "Story Title"').catch(() => {}),
    ]);
    return ready;
  };

  // One page for each level. props are [pop-up, how often]; above are in the sky: [pop-up, x, y, size, drift].
  // sky: top and bottom; hills: far to near; grass, under it, then the earth in layers from the top down.
  const PAGES = [
    { sky: ['#9fd3da', '#fbeccb'], hills: ['#a9d2c2', '#83ba9c', '#6aa57c'], grass: ['#7fb35c', '#4f8a55'], earth: ['#a5714a', '#8d5c3f', '#754a37', '#5e3a30'], props: ['oak', 'fence', 'flowers', 'poplar', 'cottage', 'bush', 'windmill', 'flowers'], far: 'poplar', above: [['sun', 0.82, 96, 0.9, 0], ['balloon', 0.55, 150, 0.8, 0.12]], shelf: '#d9b98a' },
    { sky: ['#f4cf9a', '#fdf0d2'], hills: ['#eec27e', '#dda257', '#c98645'], grass: ['#d5a53f', '#a87431'], earth: ['#a66343', '#8c4f39', '#733f33', '#5a312c'], props: ['autumn', 'pumpkin', 'haystack', 'sunflower', 'windmill', 'fence', 'pumpkin', 'cottage'], far: 'autumn', above: [['sun', 0.2, 100, 0.85, 0], ['birds', 0.62, 110, 1, 0.1]], shelf: '#c98f5a' },
    { sky: ['#8fbfae', '#e8efcf'], hills: ['#7fb3a0', '#5a9484', '#417869'], grass: ['#4f9170', '#2f6a57'], earth: ['#7a5a64', '#684a5a', '#553b4d', '#412d3f'], props: ['toadstool', 'mushrooms', 'pine', 'flowers', 'toadstool', 'bush', 'pine', 'mushrooms'], far: 'pine', above: [['sun', 0.72, 96, 0.7, 0], ['birds', 0.3, 120, 1, 0.1]], shelf: '#b08d78' },
    { sky: ['#d79aa0', '#fbdcb4'], hills: ['#c28aa0', '#9c6787', '#7a4d70'], grass: ['#8a8b52', '#5f5f45'], earth: ['#7d5068', '#69405a', '#54324b', '#40263a'], props: ['bramble', 'deadtree', 'stones', 'bramble', 'mushrooms', 'deadtree', 'stones'], far: 'deadtree', above: [['moon', 0.78, 104, 0.85, 0], ['birds', 0.4, 120, 1.1, 0.1]], shelf: '#a88590' },
    { sky: ['#93cbe0', '#f3f3df'], hills: ['#9fd0d6', '#74b2c0', '#5597ab'], grass: ['#8dbb78', '#5c936a'], earth: ['#e2c48c', '#d0a970', '#b98c5b', '#9b704c'], props: ['reeds', 'lighthouse', 'stones', 'boat', 'reeds', 'cottage', 'bush'], far: 'boat', above: [['sun', 0.84, 100, 0.85, 0], ['birds', 0.36, 120, 1.1, 0.1], ['birds', 0.55, 160, 0.8, 0.14]], shelf: '#d9b98a' },
    { sky: ['#a9c3de', '#f6f0ee'], hills: ['#c5d5e6', '#a3bbd4', '#829fbf'], grass: ['#f4f6f8', '#bfd0e0'], earth: ['#8f9dba', '#7886a6', '#626f90', '#4d5877'], props: ['snowpine', 'snowman', 'snowpine', 'cottage', 'stones', 'snowpine', 'fence'], far: 'snowpine', above: [['sun', 0.18, 92, 0.7, 0], ['balloon', 0.74, 140, 0.8, 0.12]], shelf: '#c3cfdf', snow: true },
    { sky: ['#2f4274', '#8c86b4'], hills: ['#5a659a', '#434f84', '#323c6b'], grass: ['#5d9186', '#3a665f'], earth: ['#6b6594', '#59537f', '#474169', '#363152'], props: ['pennant', 'castle', 'pine', 'pennant', 'oak', 'castle', 'stones'], far: 'pine', above: [['moon', 0.8, 104, 0.95, 0]], shelf: '#b9adc6', night: true },
    { sky: ['#f2a48c', '#fde6b6'], hills: ['#eab08e', '#d98673', '#b9646b'], grass: ['#8fb65a', '#5c8a50'], earth: ['#a8604f', '#904d49', '#773c43', '#5d2e3a'], props: ['tent', 'pennant', 'bigwheel', 'flowers', 'tent', 'pennant', 'oak', 'bigwheel'], far: 'tent', above: [['balloon', 0.7, 130, 0.95, 0.12], ['balloon', 0.3, 190, 0.6, 0.08]], shelf: '#e0b27a' },
  ];
  const BURIED = ['mole', 'fossil', 'bone', 'key', 'gem', 'carrot', 'bone', 'fossil'];

  const sheet = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  };

  P.storybook = function storybook(G) {
    const { view, H, R, clamp } = G;
    const g = view.ctx;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dice = 3; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    /** The same number for the same place, every time. */
    const fixed = (n) => {
      const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
      return v - Math.floor(v);
    };

    let page = PAGES[0];
    let madeFor = ''; // the window and level everything below was cut for
    let backdrop = null; // sky, before anything moves
    let ranges = []; // the hills behind, each a strip that repeats
    let waves = [];
    let chunks = new Map(); // stretches of ground
    let props = [];
    let bits = []; // confetti
    let turning = 0; // when the page turn ends
    let clock = 0;
    let blink = 0;
    let raised = { goal: 0, marks: [] };
    const papers = new Map();
    const CHUNK = 420;
    const px = () => view.ratio * view.scale;

    /** Paper of a colour, as a pattern that lies still in the world. */
    function paper(c, colour) {
      let tile = papers.get(colour);
      if (!tile) {
        tile = sheet(256, 256);
        const t = tile.getContext('2d');
        t.fillStyle = colour;
        t.fillRect(0, 0, 256, 256);
        t.globalCompositeOperation = 'multiply';
        t.drawImage(pic.paper, 0, 0, 256, 256);
        papers.set(colour, tile);
      }
      return c.createPattern(tile, 'repeat');
    }

    /** Glue down the current path: a soft shadow, the paper, and light on its cut edge. */
    function glue(c, colour, { shadow = 7, edge = 1.1, dx = 0.45, dy = 0.8 } = {}) {
      const s = c.getTransform().a;
      c.save();
      if (shadow) {
        c.shadowColor = 'rgba(34, 20, 34, 0.42)';
        c.shadowBlur = shadow * s;
        c.shadowOffsetX = shadow * dx * s;
        c.shadowOffsetY = shadow * dy * s;
      }
      c.fillStyle = paper(c, colour);
      c.fill();
      c.restore();
      if (edge) {
        c.strokeStyle = 'rgba(255, 252, 240, 0.72)';
        c.lineWidth = edge;
        c.stroke();
      }
    }

    /** Draw a pop-up with its foot at (x, y). tall below 1 is partly folded down. */
    function pop(c, name, x, y, size = 1, tall = 1, lean = 0) {
      const [sx, sy, sw, sh, w, h] = P.popups[name];
      if (tall <= 0.01) return;
      c.save();
      c.transform(1, 0, lean, 1, x, y);
      c.drawImage(pic.popups, sx, sy, sw, sh, (-w * size) / 2, -h * size * tall, w * size, h * size * tall);
      c.restore();
    }

    // Without a graphics card, copying a picture dot for dot is several times faster than scaling it. So
    // everything that stands still is cut to size once, and laid down on whole pixels.
    const cuts = new Map();
    let at0 = [0, 0]; // where the world's corner is on the canvas, in pixels

    function lay(c, x, y) {
      const s = px();
      const { a, b, c: cc, d, e, f } = g.getTransform();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(c, Math.round(at0[0] + x * s), Math.round(at0[1] + y * s));
      g.setTransform(a, b, cc, d, e, f);
    }

    /** pop() for something standing straight up on the page. */
    function stand(name, x, y, size = 1) {
      const id = `${name} ${size.toFixed(3)}`;
      const [, , , , w, h] = P.popups[name];
      if (!cuts.has(id)) {
        const s = px();
        const c = sheet(w * size * s, h * size * s);
        const p = c.getContext('2d');
        p.imageSmoothingQuality = 'high';
        const [sx, sy, sw, sh] = P.popups[name];
        p.drawImage(pic.popups, sx, sy, sw, sh, 0, 0, c.width, c.height);
        cuts.set(id, c);
      }
      lay(cuts.get(id), x - (w * size) / 2, y - h * size);
    }

    // ---------------------------------------------------------------- the page behind
    function buildBackdrop() {
      const vw = view.width;
      const s = px();
      backdrop = sheet(vw * s, H * s);
      const c = backdrop.getContext('2d', { alpha: false });
      c.scale(s, s);
      const sky = c.createLinearGradient(0, 0, 0, H * 0.85);
      sky.addColorStop(0, page.sky[0]);
      sky.addColorStop(1, page.sky[1]);
      c.fillStyle = sky;
      c.fillRect(0, 0, vw, H);
      const first = page.above[0];
      const cx = first[1] * vw;
      const cy = first[2];
      // Printed rays, or printed stars at night.
      if (page.night) {
        c.fillStyle = 'rgba(255, 240, 196, 0.85)';
        for (let i = 0; i < 90; i++) star(c, fixed(i) * vw, fixed(i + 200) * H * 0.62, 1.5 + fixed(i + 400) * 3.4, 4, 0.34, 0);
      } else {
        c.save();
        c.globalAlpha = 0.20;
        c.fillStyle = '#fff6d8';
        for (let i = 0; i < 16; i++) {
          c.beginPath();
          c.moveTo(cx, cy);
          c.arc(cx, cy, 1800, (i / 16) * TAU, ((i + 0.5) / 16) * TAU);
          c.fill();
        }
        c.restore();
      }
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = c.createPattern(pic.paper, 'repeat');
      c.fillRect(0, 0, vw, H);
      c.globalCompositeOperation = 'source-over';
    }

    function buildRanges() {
      const s = px();
      ranges = page.hills.map((colour, i) => {
        const wide = 1200;
        const base = [168, 128, 96][i];
        const amp = [46, 34, 24][i];
        const tall = base + amp + (i === 1 ? 110 : 26);
        const c = sheet(wide * s, (tall - [70, 34, 0][i]) * s); // the part the next range hides is left out
        const p = c.getContext('2d');
        p.scale(c.width / wide, s);
        const top = (x) => tall - base - amp * (0.62 * Math.sin((x / wide) * TAU * 2 + i * 2) + 0.38 * Math.sin((x / wide) * TAU * 5 + i));
        if (i === 1) {
          // A few small pop-ups on the middle hills.
          p.globalAlpha = 0.72;
          for (let k = 0; k < 7; k++) {
            const x = 90 + k * 158 + fixed(k + i * 9 + G.index * 31) * 70;
            pop(p, k % 5 === 3 ? page.props[k % page.props.length] : page.far, x, top(x) + 6, 0.40 + 0.14 * fixed(k * 3 + G.index));
          }
          p.globalAlpha = 1;
        }
        p.beginPath();
        p.moveTo(-20, tall + 20);
        for (let x = -20; x <= wide + 20; x += 6) p.lineTo(x, top(x) - (i === 2 ? 6 * Math.abs(Math.sin((x / wide) * TAU * 14)) : 0));
        p.lineTo(wide + 20, tall + 20);
        glue(p, colour, { shadow: 9, dy: -0.5, dx: 0.2, edge: 1.6 });
        return { c, wide, tall, along: [0.16, 0.32, 0.52][i] };
      });
    }

    // ---------------------------------------------------------------- the ground
    function buildChunk(n) {
      const s = px();
      const x0 = n * CHUNK;
      const near = (a, b) => b > x0 - 60 && a < x0 + CHUNK + 60;
      // Only from the highest thing in this stretch down.
      let top = G.world.height;
      for (const isl of G.level.islands) for (let k = 0; k < isl.length - 1; k++) if (near(isl[k][0], isl[k + 1][0])) top = Math.min(top, isl[k][1], isl[k + 1][1]);
      for (const [x, y, w] of G.level.blocks || []) if (near(x, x + w)) top = Math.min(top, y);
      top -= 24;
      const c = sheet(CHUNK * s + 1, (G.world.height + 10 - top) * s);
      const p = c.getContext('2d');
      p.setTransform(s, 0, 0, s, 0, 0);
      p.translate(-x0, -top);
      for (const isl of G.level.islands) {
        const first = isl[0][0];
        const last = isl[isl.length - 1][0];
        if (!near(first, last)) continue;
        const bottom = G.world.height + 80;
        const body = () => {
          p.beginPath();
          p.moveTo(first, bottom);
          for (const [x, y] of isl) p.lineTo(x, y);
          p.lineTo(last, bottom);
          p.closePath();
        };
        body();
        glue(p, page.earth[0], { shadow: 10 });
        p.save();
        body();
        p.clip();
        // Deeper layers of card, each with a torn wavy edge.
        [54, 112, 176].forEach((deep, k) => {
          p.beginPath();
          p.moveTo(x0 - 60, bottom + 50);
          for (let x = x0 - 60; x <= x0 + CHUNK + 60; x += 6) {
            const y = smoothTop(isl, clamp(x, first, last));
            p.lineTo(x, y + deep + 9 * Math.sin(x / (47 + k * 13) + k * 2) + 4 * Math.sin(x / 19 + k));
          }
          p.lineTo(x0 + CHUNK + 60, bottom + 50);
          p.closePath();
          glue(p, page.earth[k + 1], { shadow: 6, dy: -0.35, edge: 1 });
        });
        // Things buried there.
        for (let k = Math.floor((x0 - 80) / 170); k <= (x0 + CHUNK + 80) / 170; k++) {
          const x = k * 170 + 40 + fixed(k + G.index * 57) * 90;
          if (x < first + 60 || x > last - 60) continue;
          const what = BURIED[Math.floor(fixed(k * 3.7 + G.index * 13) * BURIED.length)];
          const y = smoothTop(isl, x) + (what === 'carrot' ? 74 : 92 + fixed(k * 5.1) * 46);
          pop(p, what, x, y, what === 'mole' ? 0.95 : 0.72);
          for (let q = 0; q < 3; q++) {
            p.beginPath();
            p.ellipse(x + 42 + q * 21, y - 14 + 34 * fixed(k * 7 + q), 3 + 4 * fixed(k + q * 9), 2.5 + 2.6 * fixed(k * 2 + q), fixed(q + k) * 3, 0, TAU);
            glue(p, page.earth[q % 2 ? 0 : 3], { shadow: 2, edge: 0.6 });
          }
        }
        p.restore();
        // Turf: a dark layer behind a light one, both cut in scallops along the bottom.
        for (const [colour, deep, up] of [[page.grass[1], 21, 0], [page.grass[0], 13, 1.5]]) {
          for (let k = 0; k < isl.length - 1; k++) {
            const [ax, ay] = isl[k];
            const [bx, by] = isl[k + 1];
            if (Math.abs(bx - ax) < 1 || !near(ax, bx)) continue;
            const slope = (by - ay) / (bx - ax);
            const lip = 3;
            p.beginPath();
            p.moveTo(ax - (k === 0 || cliff(isl, k) ? lip : 0), ay - up);
            p.lineTo(bx + (k === isl.length - 2 || cliff(isl, k + 1) ? lip : 0), by - up);
            for (let x = bx; x > ax; x -= 14) {
              const to = Math.max(ax, x - 14);
              const mid = (x + to) / 2;
              p.lineTo(x, ay + slope * (x - ax) + deep - 5);
              p.quadraticCurveTo(mid, ay + slope * (mid - ax) + deep + 6, to, ay + slope * (to - ax) + deep - 5);
            }
            p.closePath();
            glue(p, colour, { shadow: 4, edge: 0.9 });
          }
        }
      }
      for (const [x, y, w, h] of G.level.blocks || []) if (near(x, x + w)) shelf(p, x, y, w, h);
      return { c, x: x0, top };
    }

    const cliff = (isl, k) => k > 0 && k < isl.length - 1 && (Math.abs(isl[k][0] - isl[k - 1][0]) < 1 || Math.abs(isl[k + 1][0] - isl[k][0]) < 1);
    const smoothTop = (isl, x) => {
      const y = G.surfaceY(isl, x);
      return Number.isFinite(y) ? y : 440;
    };

    /** A ledge or a wall: printed bricks on card, with a strip of trim along the top. */
    function shelf(p, x, y, w, h) {
      p.beginPath();
      p.roundRect(x, y, w, h, 3);
      glue(p, page.shelf, { shadow: 8, edge: 1.6 });
      p.save();
      p.clip();
      p.strokeStyle = 'rgba(80, 46, 40, 0.26)';
      p.lineWidth = 1.6;
      for (let yy = y + 12, row = 0; yy < y + h; yy += 18, row++) {
        for (let xx = x - 14 + (row % 2) * 18; xx < x + w; xx += 36) {
          p.beginPath();
          p.roundRect(xx + 2, yy + 2, 32, 14, 3);
          p.stroke();
          if (fixed(xx * 0.13 + yy) > 0.72) {
            p.fillStyle = 'rgba(80, 46, 40, 0.12)';
            p.fill();
          }
        }
      }
      p.restore();
      p.beginPath();
      p.moveTo(x - 4, y - 1);
      p.lineTo(x + w + 4, y - 1);
      const n = Math.max(2, Math.round(w / 20));
      for (let i = n; i > 0; i--) {
        const a = x + (w * i) / n;
        const b = x + (w * (i - 1)) / n;
        p.lineTo(a + (i === n ? 4 : 0), y + 8);
        p.lineTo((a + b) / 2, y + 14);
        p.lineTo(b - (i === 1 ? 4 : 0), y + 8);
      }
      p.closePath();
      glue(p, page.snow ? '#f4f6f8' : '#d4553f', { shadow: 4, edge: 1 });
    }

    function buildWaves() {
      const s = px();
      waves = ['#8fcbd6', '#5aa6bd', '#3b80a3'].map((colour, i) => {
        const c = sheet(256 * s, (i < 2 ? 44 : 130) * s);
        const p = c.getContext('2d');
        p.scale(c.width / 256, s);
        p.beginPath();
        p.moveTo(-32, 160);
        p.lineTo(-32, 14);
        for (let x = -32; x < 288; x += 32) p.quadraticCurveTo(x + 5, 15, x + 16, 5), p.quadraticCurveTo(x + 27, 15, x + 32, 14);
        p.lineTo(288, 160);
        glue(p, colour, { shadow: 5, dy: -0.5, dx: 0.2, edge: 1.4 });
        return c;
      });
    }

    /** Where the pop-ups of this level stand: on level ground, clear of anything Pip has to see. */
    function plant() {
      const L = G.level;
      props = [];
      const busy = [...L.stars.map(([x]) => [x, 10]), ...(L.checkpoints || []).map(([x]) => [x, 60]), [L.goal[0], 260], ...(L.springs || []).map(([x]) => [x + 28, 70])];
      let i = 0;
      for (let x = 70; x < L.width - 60; ) {
        const name = page.props[i % page.props.length];
        const [, , , , w] = P.popups[name];
        const at = x + w / 2;
        const isl = L.islands.find((q) => at - w * 0.3 > q[0][0] && at + w * 0.3 < q[q.length - 1][0]);
        const [l, m, r] = isl ? [-0.3, 0, 0.3].map((k) => G.surfaceY(isl, at + k * w)) : [];
        const under = (L.blocks || []).some(([bx, , bw]) => at + w / 2 > bx - 20 && at - w / 2 < bx + bw + 20);
        const spiked = (L.spikes || []).some(([sx, , n]) => at + w / 2 > sx - 20 && at - w / 2 < sx + n * 28 + 20 && w > 70);
        if (isl && !under && !spiked && !(name === 'boat') && Math.max(l, m, r) - Math.min(l, m, r) < 34 && !busy.some(([bx, br]) => Math.abs(bx - at) < br + w * 0.2)) {
          props.push({ name, x: at, y: Math.max(l, m, r) + 5, size: 0.92 + fixed(i * 2.3 + G.index) * 0.2, up: 0, v: 0 });
          x += w + 26 + fixed(i + G.index * 7) * 120;
          i++;
        } else {
          x += 45;
          if (name === 'boat' || w > 180) i++;
        }
      }
      // A boat on every stretch of water.
      for (const [x, y, w] of L.water || []) props.push({ name: 'boat', x: x + w * 0.5, y: y + 22, size: 0.85, up: 0, v: 0, afloat: true });
    }

    // ---------------------------------------------------------------- small things
    function star(c, x, y, r, points, inner, turn) {
      c.beginPath();
      for (let i = 0; i < points * 2; i++) {
        const q = i % 2 ? r * inner : r;
        const a = turn - Math.PI / 2 + (i * Math.PI) / points;
        c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      c.closePath();
      c.fill();
    }

    function shadow(x, y, w, dark = 0.24) {
      g.fillStyle = `rgba(34, 20, 34, ${dark})`;
      g.beginPath();
      g.ellipse(x, y, w, w * 0.16, 0, 0, TAU);
      g.fill();
    }

    function confetti(x, y, n, colours, push = 260) {
      if (calm) n = Math.ceil(n / 3);
      for (let i = 0; i < n; i++) {
        const a = random() * TAU;
        const v = push * (0.35 + 0.65 * random());
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - push * 0.6, spin: random() * 9, turn: random() * 6, size: 3 + random() * 5, left: 0.9 + random() * 0.7, colour: colours[i % colours.length] });
      }
      if (bits.length > 160) bits.splice(0, bits.length - 160);
    }

    function on(name, data) {
      const { ball } = G;
      if (name === 'level') {
        madeFor = '';
        bits = [];
        turning = calm ? 0 : performance.now() + 700;
      } else if (name === 'star') confetti(data.x, data.y, 14, ['#ffe27a', '#eeb22c', '#fff6d8'], 200);
      else if (name === 'stomp') confetti(data.x + data.w / 2, data.y + 16, 14, ['#9a6ad0', '#6e42a4', '#c9a6ec'], 220);
      else if (name === 'spring') confetti(data.x + data.w / 2, data.y - 14, 6, ['#fff6d8', '#e2563f'], 150);
      else if (name === 'checkpoint') confetti(data.x + 20, data.y - 80, 18, ['#e2563f', '#ffd35c', '#4aa39a', '#fff6d8'], 230);
      else if (name === 'die' && data !== 'restart') confetti(ball.x, ball.y, 26, data === 'water' ? ['#8fcbd6', '#5aa6bd', '#fff6d8'] : ['#2cb28a', '#8ee0bd', '#fae9be'], 320);
      else if (name === 'win') for (const s of [-60, 60]) confetti(G.world.goal.x + s, G.world.goal.y - 120, 30, ['#e2563f', '#ffd35c', '#4aa39a', '#fff6d8', '#9a6ad0'], 340);
    }

    // ---------------------------------------------------------------- the frame
    /** Spring something up towards 1, with a little bounce. */
    function rise(o, dt, wanted) {
      if (calm) return void (o.up = wanted ? 1 : 0);
      if (!wanted && !o.up) return;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      for (let i = 0; i < steps; i++) {
        o.v += ((wanted ? 1 : 0) - o.up) * 95 * (dt / steps);
        o.v *= Math.exp(-7.5 * (dt / steps));
        o.up += o.v * (dt / steps);
      }
      o.up = clamp(o.up, 0, 1.25);
    }

    function setUp() {
      const now = [view.canvas.width, view.canvas.height, view.scale, G.index].join();
      if (madeFor === now) return;
      madeFor = now;
      page = PAGES[G.level ? G.index % PAGES.length : 0];
      chunks = new Map();
      cuts.clear();
      buildBackdrop();
      buildRanges();
      if (!G.level) return;
      buildWaves();
      plant();
      raised = { goal: { up: 0, v: 0 }, marks: G.world.checkpoints.map(() => ({ up: 0, v: 0 })) };
    }

    function book() {
      // The page's edges and the cloth cover, round the picture.
      g.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
      g.fillStyle = '#5a1f22';
      g.fillRect(0, 0, view.cssWidth, view.cssHeight);
      const w = view.width * view.scale;
      const h = H * view.scale;
      for (let i = 4; i >= 0; i--) {
        g.fillStyle = i % 2 ? '#cbb893' : '#f3e8cc';
        g.fillRect(view.offsetX - i * 1.8, view.offsetY - 1, w + i * 3.6, h + 1 + i * 1.8);
      }
      const s = px();
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX, view.ratio * view.offsetY);
    }

    function draw(dt = 0) {
      clock += dt;
      setUp();
      const { cam, world, ball } = G;
      const vw = view.width;
      book();
      g.save();
      g.beginPath();
      g.rect(0, 0, vw, H);
      g.clip();
      at0 = [view.ratio * view.offsetX, view.ratio * view.offsetY];
      lay(backdrop, 0, 0);
      const down = cam.y * 0.3;
      for (const [name, x, y, size, drift] of page.above) {
        const at = drift ? ((((x * vw - cam.x * drift) % (vw + 260)) + vw + 260) % (vw + 260)) - 130 : x * vw;
        const [, , , , , h] = P.popups[name];
        const bob = calm ? 0 : Math.sin(clock * 0.9 + x * 9) * (drift ? 5 : 2);
        g.strokeStyle = 'rgba(70, 50, 50, 0.35)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(at, 0);
        g.lineTo(at, y - (h * size) / 2 + 4 + bob);
        g.stroke();
        stand(name, at, y + (h * size) / 2 + bob, size);
      }
      if (!page.night) {
        for (let i = 0; i < 6; i++) {
          const wide = vw + 300;
          const x = ((((i * 0.19 * wide + 90 * fixed(i + G.index) - cam.x * 0.1 + clock * 3) % wide) + wide) % wide) - 150;
          stand(i % 2 ? 'cloud2' : 'cloud1', x, 130 + 90 * fixed(i * 3 + G.index) - down * 0.4, 0.65 + 0.3 * fixed(i * 5));
        }
      }
      for (const r of ranges) {
        const wide = r.c.width / px();
        const off = -((((cam.x * r.along) % wide) + wide) % wide);
        for (let x = off; x < vw; x += r.c.width / px()) lay(r.c, x, H - r.tall - (cam.y - 40) * r.along * 0.5 - 30);
      }
      // The folds between the pages.
      for (let x = 480 - ((cam.x * 0.52) % 1040); x < vw + 40; x += 1040) {
        const f = g.createLinearGradient(x - 26, 0, x + 26, 0);
        f.addColorStop(0, 'rgba(40, 20, 40, 0)');
        f.addColorStop(0.48, 'rgba(40, 20, 40, 0.20)');
        f.addColorStop(0.52, 'rgba(255, 250, 235, 0.28)');
        f.addColorStop(1, 'rgba(255, 250, 235, 0)');
        g.fillStyle = f;
        g.fillRect(x - 26, 0, 52, H);
      }

      if (G.level) {
        g.save();
        g.translate(-Math.round(cam.x), -Math.round(cam.y));
        at0 = [g.getTransform().e, g.getTransform().f];
        const seen = (x, w) => x + w > cam.x - 20 && x - w < cam.x + vw + 20;
        const reach = cam.x + vw * 0.9;
        for (const p of props) {
          rise(p, dt, p.x < reach || p.up > 0.5);
          if (!seen(p.x, 150)) continue;
          const bob = p.afloat && !calm ? Math.sin(clock * 1.6) * 3 : 0;
          if (Math.abs(p.up - 1) < 0.004 && Math.abs(p.v) < 0.03) stand(p.name, p.x, p.y + bob, p.size);
          else pop(g, p.name, p.x, p.y + bob, p.size, p.up, (1 - p.up) * 0.5);
        }
        rise(raised.goal, dt, ball.x > world.goal.x - 760);
        const gate = raised.goal;
        if (seen(world.goal.x + 40, 130)) {
          if (Math.abs(gate.up - 1) < 0.004 && Math.abs(gate.v) < 0.03) stand('home', world.goal.x + 40, world.goal.y + 5, 0.95);
          else pop(g, 'home', world.goal.x + 40, world.goal.y + 5, 0.95, gate.up, (1 - gate.up) * 0.4);
        }
        water();
        const last = Math.floor((cam.x + vw) / CHUNK);
        for (let n = Math.max(0, Math.floor(cam.x / CHUNK)); n <= last; n++) {
          if (!chunks.has(n)) chunks.set(n, buildChunk(n));
          const { c, x, top } = chunks.get(n);
          lay(c, x, top);
        }
        // Cut the next stretch before it is needed, so it never costs a frame twice.
        if (!chunks.has(last + 1) && (last + 1) * CHUNK < G.level.width) chunks.set(last + 1, buildChunk(last + 1));
        things(dt, seen);
        drawBall(dt);
        confettiStep(dt);
        g.restore();
        words();
      }
      if (turning) {
        const left = (turning - performance.now()) / 700;
        if (left > 0) pageTurn(Math.min(1, left));
        else turning = 0;
      }
      // A little shade along the top of the page.
      const v = g.createLinearGradient(0, 0, 0, 36);
      v.addColorStop(0, 'rgba(40, 20, 30, 0.18)');
      v.addColorStop(1, 'rgba(40, 20, 30, 0)');
      g.fillStyle = v;
      g.fillRect(0, 0, vw, 36);
      g.restore();
    }

    function water() {
      const { cam, world } = G;
      for (const w of world.water) {
        if (w.x + w.w < cam.x || w.x > cam.x + view.width) continue;
        g.save();
        g.beginPath();
        g.rect(w.x, w.y - 30, w.w, w.h + 260);
        g.clip();
        waves.forEach((c, i) => {
          const off = Math.sin(clock * (1.1 + i * 0.25) + i * 2) * 15 + i * 13;
          const y = w.y - 14 + i * 19 + (calm ? 0 : Math.sin(clock * 1.7 + i) * 2);
          const from = Math.max(w.x, cam.x) - 300;
          const wide = c.width / px();
          for (let x = from - (((from - w.x) % wide) + wide) % wide + off; x < Math.min(w.x + w.w, cam.x + view.width) + 20; x += wide) lay(c, x, y);
        });
        g.restore();
      }
    }

    function things(dt, seen) {
      const { world, ball } = G;
      for (const sp of world.spikes) {
        for (let k = 0; k < sp.n; k++) {
          const x = sp.x + 14 + k * 28;
          if (seen(x, 20)) stand('spike', x, sp.y + 3);
        }
      }
      for (const s of world.springs) if (seen(s.x, 80)) spring(s);
      for (const m of world.movers) if (seen(m.x + m.w / 2, m.w)) mover(m);
      for (const b of world.boxes) {
        if (!seen(b.x, 90)) continue;
        shadow(b.x + b.w / 2, b.y + b.h, b.w * 0.56);
        stand('crate', b.x + b.w / 2, b.y + b.h + 4);
      }
      for (const e of world.enemies) {
        if ((e.dead && e.squash > 0.6) || !seen(e.x, 60)) continue;
        square(e, ball);
      }
      for (const s of world.stars) {
        if (s.got || !seen(s.x, 40)) continue;
        // On a thread from the top of the page, turning.
        const y = s.y + Math.sin(world.t * 3 + s.x) * 4;
        g.strokeStyle = 'rgba(90, 70, 60, 0.45)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(s.x, G.cam.y - 10);
        g.lineTo(s.x, y - 18);
        g.stroke();
        const turn = calm ? 1 : Math.cos(world.t * 1.8 + s.x);
        g.save();
        g.translate(s.x, y);
        g.scale(Math.sign(turn || 1) * Math.max(0.16, Math.abs(turn)), 1);
        pop(g, 'star', 0, 25, 1.12);
        g.restore();
      }
      world.checkpoints.forEach((c, i) => {
        const o = raised.marks[i];
        rise(o, dt, c.on);
        if (seen(c.x, 60)) bookmark(c, o);
      });
      const gl = world.goal;
      if (!seen(gl.x, 120)) return;
      shadow(gl.x, gl.y, 16);
      g.beginPath();
      g.roundRect(gl.x - 3.5, gl.y - 152, 7, 154, 3);
      glueLive('#a06a45');
      const wave = calm ? 0 : Math.sin(world.t * 5) * 5;
      g.beginPath();
      g.moveTo(gl.x + 3, gl.y - 147);
      g.quadraticCurveTo(gl.x + 40, gl.y - 142 + wave, gl.x + 80, gl.y - 128);
      g.quadraticCurveTo(gl.x + 40, gl.y - 114 - wave, gl.x + 3, gl.y - 105);
      g.closePath();
      glueLive('#e2563f');
      g.fillStyle = '#fff6d8';
      star(g, gl.x + 25, gl.y - 127, 10, 5, 0.45, 0);
      g.fillStyle = '#eeb22c';
      g.beginPath();
      g.arc(gl.x, gl.y - 154, 7, 0, TAU);
      g.fill();
    }

    /** The current path as a piece of card, for things that change shape: cheap, no blur. */
    function glueLive(colour, edge = 1.8) {
      g.save();
      g.translate(1.6, 2.8);
      g.fillStyle = 'rgba(34, 20, 34, 0.24)';
      g.fill();
      g.restore();
      g.fillStyle = colour;
      g.fill();
      if (edge) {
        g.strokeStyle = '#fdf8ea';
        g.lineWidth = edge;
        g.lineJoin = 'round';
        g.stroke();
      }
    }

    /** A strip of paper folded back and forth, with a red pad on top. */
    function spring(s) {
      const squash = s.anim > 0 ? Math.sin((s.anim / 0.3) * Math.PI) : 0;
      const top = s.y - s.h - 1 - squash * 13;
      shadow(s.x + s.w / 2, s.y, s.w * 0.6);
      const n = 5;
      for (let k = 0; k < n; k++) {
        const a = s.y + ((top + 5 - s.y) * k) / n;
        const b = s.y + ((top + 5 - s.y) * (k + 1)) / n;
        g.beginPath();
        const l = s.x + 7;
        const r = s.x + s.w - 7;
        const d = k % 2 ? 5 : -5;
        g.moveTo(l - d, a);
        g.lineTo(r - d, a);
        g.lineTo(r + d, b);
        g.lineTo(l + d, b);
        g.closePath();
        g.fillStyle = k % 2 ? '#f4c04e' : '#c98d2a';
        g.fill();
        g.strokeStyle = 'rgba(255, 250, 230, 0.8)';
        g.lineWidth = 0.9;
        g.stroke();
      }
      g.beginPath();
      g.roundRect(s.x - 3, top - 2, s.w + 6, 9, 4);
      glueLive('#e2563f');
    }

    /** A strip of striped card on two threads, held by brass paper fasteners. */
    function mover(m) {
      g.strokeStyle = 'rgba(80, 60, 60, 0.55)';
      g.lineWidth = 1.3;
      for (const x of [m.x + 13, m.x + m.w - 13]) {
        g.beginPath();
        g.moveTo(x, G.cam.y - 10);
        g.lineTo(x, m.y + 11);
        g.stroke();
      }
      g.beginPath();
      g.roundRect(m.x, m.y, m.w, m.h, 5);
      glueLive('#fbeccb', 2);
      g.save();
      g.beginPath();
      g.roundRect(m.x + 1, m.y + 1, m.w - 2, m.h - 2, 4);
      g.clip();
      g.fillStyle = '#4aa39a';
      for (let x = m.x - 20; x < m.x + m.w; x += 26) {
        g.beginPath();
        g.moveTo(x, m.y + m.h);
        g.lineTo(x + 13, m.y + m.h);
        g.lineTo(x + 13 + m.h, m.y);
        g.lineTo(x + m.h, m.y);
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(m.x, m.y, m.w, 3);
      g.fillStyle = 'rgba(40,20,40,0.18)';
      g.fillRect(m.x, m.y + m.h - 5, m.w, 5);
      g.restore();
      for (const x of [m.x + 13, m.x + m.w - 13]) {
        g.fillStyle = '#8a5a14';
        g.beginPath();
        g.arc(x + 0.8, m.y + 12.8, 5.2, 0, TAU);
        g.fill();
        g.fillStyle = '#f0b93c';
        g.beginPath();
        g.arc(x, m.y + 12, 5, 0, TAU);
        g.fill();
        g.fillStyle = '#fff1c0';
        g.beginPath();
        g.arc(x - 1.6, m.y + 10.4, 1.5, 0, TAU);
        g.fill();
      }
    }

    function square(e, ball) {
      const flat = e.dead ? Math.min(1, e.squash * 6) : 0;
      const step = Math.sin(clock * 11 + e.x1);
      const tall = (1 - flat * 0.82) * (e.dead ? 1 : 1 + step * 0.03);
      const x = e.x + e.w / 2;
      const y = e.y + e.h;
      shadow(x, y, e.w * 0.6);
      if (e.dead && e.squash > 0.4) g.globalAlpha = Math.max(0, 1 - (e.squash - 0.4) * 5);
      g.save();
      g.translate(x, y);
      g.scale(1 + flat * 0.35, 1);
      pop(g, 'square', 0, 3, 1, tall, e.dead ? 0 : step * 0.05);
      g.restore();
      g.globalAlpha = 1;
      if (e.dead) return;
      const look = clamp((ball.x - x) / 200, -1, 1) * 3;
      const top = y - e.h * tall;
      for (const s of [-1, 1]) {
        g.fillStyle = 'rgba(34, 20, 34, 0.35)';
        g.beginPath();
        g.arc(x + s * 9 + 0.8, top + 17.4, 7, 0, TAU);
        g.fill();
        g.fillStyle = '#fdf8ea';
        g.beginPath();
        g.arc(x + s * 9, top + 16, 6.8, 0, TAU);
        g.fill();
        g.fillStyle = '#2b2038';
        g.beginPath();
        g.arc(x + s * 9 + look, top + 17, 3.3, 0, TAU);
        g.fill();
        // Cross paper eyebrows.
        g.beginPath();
        g.moveTo(x + s * 18, top + 3.5);
        g.lineTo(x + s * 3, top + 9.5);
        g.lineTo(x + s * 3.5, top + 14);
        g.lineTo(x + s * 18.5, top + 8.5);
        g.closePath();
        g.fillStyle = '#3a2158';
        g.fill();
      }
    }

    /** A checkpoint: a grey ribbon folded on its pole, which opens out red when Pip passes. */
    function bookmark(c, o) {
      shadow(c.x, c.y, 13);
      g.beginPath();
      g.roundRect(c.x - 3, c.y - 94, 6, 96, 3);
      glueLive('#a06a45', 1.4);
      const wide = 16 + 34 * o.up;
      const top = c.y - 90;
      g.beginPath();
      g.moveTo(c.x + 2, top);
      g.lineTo(c.x + wide, top + 2);
      g.lineTo(c.x + wide - 9 * o.up - 1, top + 15);
      g.lineTo(c.x + wide, top + 28);
      g.lineTo(c.x + 2, top + 30);
      g.closePath();
      glueLive(c.on ? '#e2563f' : '#b9b3ae');
      if (o.up > 0.6) {
        g.fillStyle = '#ffd35c';
        star(g, c.x + 19, top + 15, 9 * Math.min(1, o.up), 5, 0.45, 0);
      }
    }

    function drawBall(dt) {
      const b = G.ball;
      if (G.state === 'dead' && b.popped) return;
      if (b.grounded > 0) shadow(b.x, b.y + R - 1, R * 0.9, 0.3);
      g.save();
      g.translate(b.x, b.y);
      g.save();
      g.rotate(b.angle);
      pop(g, 'pip', 0, 25, 1.02);
      g.restore();
      // The light stays put while the ball turns.
      const f = g.createRadialGradient(-7, -9, 2, 0, 0, R + 1);
      f.addColorStop(0, 'rgba(255, 252, 235, 0.42)');
      f.addColorStop(0.5, 'rgba(255, 252, 235, 0)');
      f.addColorStop(1, 'rgba(10, 40, 50, 0.42)');
      g.fillStyle = f;
      g.beginPath();
      g.arc(0, 0, R + 0.4, 0, TAU);
      g.fill();
      blink = (blink + dt) % 4;
      const open = blink < 3.86 ? 1 : 0.14;
      const at = b.look * 5;
      for (const dx of [-7.5, 7.5]) {
        g.fillStyle = 'rgba(8, 40, 40, 0.4)';
        g.beginPath();
        g.ellipse(dx + at + 0.7, -3.6, 6.6, 7.6 * open, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#fffaf0';
        g.beginPath();
        g.ellipse(dx + at, -5, 6.4, 7.4 * open, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#231d33';
        g.beginPath();
        g.ellipse(dx + at + b.look * 1.8, -4.2, 3.4, 4.2 * open, 0, 0, TAU);
        g.fill();
        if (open === 1) {
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(dx + at + b.look * 1.8 - 1.1, -6, 1.2, 0, TAU);
          g.fill();
        }
      }
      g.restore();
    }

    function confettiStep(dt) {
      for (const p of bits) {
        p.left -= dt;
        p.vy += 520 * dt;
        p.vx *= Math.exp(-1.6 * dt);
        p.vy *= Math.exp(-1.6 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.turn += p.spin * dt;
        g.save();
        g.globalAlpha = clamp(p.left * 3, 0, 1);
        g.translate(p.x, p.y);
        g.rotate(p.turn);
        g.scale(1, Math.cos(p.turn * 1.7));
        g.fillStyle = p.colour;
        g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
        g.restore();
      }
      bits = bits.filter((p) => p.left > 0);
    }

    // ---------------------------------------------------------------- words
    function words() {
      const { toast, tip } = G;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (toast) {
        const in_ = clamp((1.4 - toast.left) * 7, 0, 1);
        const size = 0.6 + 0.4 * in_ + (calm ? 0 : 0.12 * Math.sin(in_ * Math.PI));
        g.save();
        g.globalAlpha = clamp(toast.left * 4, 0, 1);
        g.translate(view.width / 2, 104);
        g.rotate(-0.04);
        g.scale(size, size);
        g.font = '800 32px "Story Title", "Comic Sans MS", sans-serif';
        const w = g.measureText(toast.text).width / 2 + 26;
        g.beginPath();
        g.moveTo(-w, -25);
        g.lineTo(w - 6, -28);
        g.lineTo(w + 8, 0);
        g.lineTo(w - 4, 27);
        g.lineTo(-w + 5, 25);
        g.lineTo(-w - 9, -2);
        g.closePath();
        glueLive('#ffd35c', 4);
        g.fillStyle = '#6b1f2b';
        g.fillText(toast.text, 0, 3);
        g.restore();
      }
      if (tip) {
        g.save();
        g.globalAlpha = clamp(tip.left * 2, 0, 1);
        g.font = '19px "Story", Georgia, serif';
        const w = Math.min(view.width - 30, g.measureText(tip.text).width + 56);
        const x = (view.width - w) / 2;
        const y = H - 58;
        g.beginPath();
        g.moveTo(x, y + 3);
        g.lineTo(x + w, y);
        g.lineTo(x + w - 11, y + 21);
        g.lineTo(x + w, y + 41);
        g.lineTo(x, y + 43);
        g.lineTo(x + 11, y + 22);
        g.closePath();
        glueLive('#fdf3d9', 2);
        g.fillStyle = '#4a2b2f';
        g.fillText(tip.text, view.width / 2, y + 22, w - 40);
        g.restore();
      }
    }

    /** The page before this one, turning away to the left. */
    function pageTurn(left) {
      const vw = view.width;
      const e = left * left * (3 - 2 * left);
      const x = vw * e;
      const curl = Math.sin(left * Math.PI) * 60;
      const f = g.createLinearGradient(x, 0, x + 130, 0);
      f.addColorStop(0, 'rgba(34, 20, 34, 0.45)');
      f.addColorStop(1, 'rgba(34, 20, 34, 0)');
      g.fillStyle = f;
      g.fillRect(x, 0, 130, H);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(x + curl * 0.5, -4);
      g.quadraticCurveTo(x + curl, H / 2, x + curl * 0.5, H + 4);
      g.lineTo(0, H);
      g.closePath();
      g.fillStyle = paper(g, '#f3e6c8');
      g.fill();
      const q = g.createLinearGradient(Math.max(0, x - 240), 0, x + curl, 0);
      q.addColorStop(0, 'rgba(90, 60, 50, 0)');
      q.addColorStop(0.6, 'rgba(90, 60, 50, 0.22)');
      q.addColorStop(0.86, 'rgba(255, 252, 240, 0.55)');
      q.addColorStop(1, 'rgba(90, 60, 50, 0.30)');
      g.fillStyle = q;
      g.fill();
    }

    return { draw, on };
  };
})(WorkGames.pipRoll);
