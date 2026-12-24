// Snake, Jade Temple look: a jade serpent on the floor of a torchlit temple. Every ruby apple lights
// another glyph on the great wheel. The pictures are rendered ahead of time by dev/art/snake.py;
// this file places them and adds the light, the fire and the movement. It reads the game through G
// and changes nothing in it.
WorkGames.snake = WorkGames.snake || {};
(function (S) {
  'use strict';
  const { kit } = WorkGames;
  const DIR = 'games/snake/';
  const MARGIN = 1.5; // squares of wall round the board, as in dev/art/snake.py
  const TURNS = 16; // directions each piece of the serpent was rendered in
  const PIECE = 96; // atlas pixels per square
  const STEP = 0.21; // squares between two rings of scales
  const RINGS = [[5.95, 6.95, 28], [4.75, 5.65, 20], [1.05, 1.85, 8]]; // glyphs on the wheel: radii, count
  const TAU = Math.PI * 2;
  let pictures = null;

  S.loadJade = async () => {
    if (pictures) return;
    pictures = await kit.images({
      walls: `${DIR}temple.webp`,
      wrap: `${DIR}temple-wrap.webp`,
      glyphs: `${DIR}glyphs.webp`,
      serpent: `${DIR}serpent.webp`,
      apple: `${DIR}apple.webp`,
    });
    await document.fonts.load('40px "Jade Temple"').catch(() => {});
  };

  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) });

  /** A soft round light, drawn with 'lighter'. */
  function glowSprite(stops) {
    const c = canvasOf(128, 128);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [at, colour] of stops) grad.addColorStop(at, colour);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return c;
  }

  S.jade = function jade(G) {
    const { view, COLS, ROWS, CELL, W, H } = G;
    const M = MARGIN * CELL;
    const calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const FIRES = [[-M / 2, -M / 2], [W + M / 2, -M / 2], [-M / 2, H + M / 2], [W + M / 2, H + M / 2]];
    const amber = glowSprite([[0, 'rgba(255,170,70,1)'], [0.25, 'rgba(255,110,25,0.55)'], [1, 'rgba(255,70,0,0)']]);
    const ruby = glowSprite([[0, 'rgba(255,60,60,0.9)'], [0.4, 'rgba(255,20,40,0.32)'], [1, 'rgba(255,0,30,0)']]);
    const flame = glowSprite([[0, 'rgba(255,246,190,1)'], [0.3, 'rgba(255,180,60,0.85)'], [0.65, 'rgba(255,80,10,0.3)'], [1, 'rgba(255,40,0,0)']]);

    let time = 0;
    let bits = []; // sparks, ruby splinters, dust: { x, y, vx, vy, life, full, size, colour, glow }
    let rings = []; // shock rings from a bite
    let bulges = []; // swallowed apples on their way down, as distances from the head
    let shake = 0;
    let lit = G.score; // glyphs alight, easing towards the score
    let flare = 0; // the newest glyph flares up
    let gape = 0;
    let apple = { x: -1, y: -1, age: 1 };
    let scaled = null; // the pictures at the size they are drawn at
    let settled = false; // false while a window is being dragged and `scaled` is a size behind

    function prepare() {
      const s = view.scale * view.ratio;
      const key = `${s.toFixed(3)}:${view.canvas.width}x${view.canvas.height}`;
      settled = !!scaled && scaled.key === key;
      if (settled) return;
      const now = performance.now();
      // While a window is being dragged, stretch what we have; redo it once the size settles.
      if (scaled) {
        if (scaled.next !== key) [scaled.next, scaled.since] = [key, now];
        if (now - scaled.since < 140) return;
      }
      const fit = (img, w, h) => {
        const c = canvasOf(w, h);
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        return c;
      };
      const full = (img) => fit(img, (W + 2 * M) * s, (H + 2 * M) * s);
      const k = (CELL * s) / PIECE;
      const live = fit(pictures.serpent, pictures.serpent.width * k, pictures.serpent.height * k);
      const stone = canvasOf(live.width, live.height);
      const g = stone.getContext('2d');
      g.filter = 'grayscale(1) brightness(0.72) contrast(1.15)';
      g.drawImage(live, 0, 0);
      // Beyond the temple: the same stones, out of focus in the dark.
      const { width: cw, height: ch } = view.canvas;
      const beyond = canvasOf(cw / 8, ch / 8);
      const b = beyond.getContext('2d');
      const cover = Math.max(beyond.width / (W + 2 * M), beyond.height / (H + 2 * M)) * 1.15;
      b.filter = 'blur(5px) brightness(0.32)';
      b.drawImage(pictures.walls, (beyond.width - (W + 2 * M) * cover) / 2, (beyond.height - (H + 2 * M) * cover) / 2, (W + 2 * M) * cover, (H + 2 * M) * cover);
      scaled = {
        key, since: 0, next: key, live, stone, beyond,
        walls: full(pictures.walls),
        wrap: full(pictures.wrap),
        glyphs: fit(pictures.glyphs, 15 * CELL * s, 15 * CELL * s),
        apple: fit(pictures.apple, 1.25 * CELL * s, 1.25 * CELL * s),
        back: {},
      };
      settled = true;
    }

    // ---------------------------------------------------------------- the floor and its light
    const flicker = (i) => (calm ? 0.8 : 0.72 + 0.16 * Math.sin(time * 7.3 + i * 2.1) + 0.12 * Math.sin(time * 13.7 + i * 4.7));

    function drawFloor(g) {
      const which = G.prefs.walls === 'on' ? 'walls' : 'wrap';
      const lay = (c) => {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(scaled.beyond, 0, 0, view.canvas.width, view.canvas.height);
        world(c);
        c.drawImage(scaled[which], -M, -M, W + 2 * M, H + 2 * M);
      };
      if (!settled || shake > 0) return lay(g);
      // At rest the whole background is one picture, pixel for pixel, which a PC without a graphics
      // card draws much faster than two stretched ones.
      if (!scaled.back[which]) {
        scaled.back = { [which]: canvasOf(view.canvas.width, view.canvas.height) };
        lay(scaled.back[which].getContext('2d'));
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(scaled.back[which], 0, 0);
      world(g);
    }

    function world(g) {
      const s = view.ratio * view.scale;
      const jolt = shake > 0 && !calm ? shake * 14 : 0;
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX + (Math.random() - 0.5) * jolt * s, view.ratio * view.offsetY + (Math.random() - 0.5) * jolt * s);
    }

    /** Light the first `lit` glyphs, clockwise from the top, ring by ring from the outside in. */
    function drawWheel(g, dt) {
      const target = G.score;
      if (target < lit) lit = Math.max(target, lit - dt * 40);
      else lit = Math.min(target, lit + dt * 2.2);
      flare = Math.max(0, flare - dt * 1.1);
      if (lit <= 0) return;
      const breath = calm ? 0.8 : 0.78 + 0.08 * Math.sin(time * 1.7);
      const side = 15 * CELL;
      let left = lit;
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (const [r0, r1, n] of RINGS) {
        const here = Math.min(n, left);
        left -= here;
        if (here <= 0) break;
        const wedge = (from, to, alpha) => {
          g.save();
          g.beginPath();
          g.arc(W / 2, H / 2, (r1 + 0.3) * CELL, from, to);
          g.arc(W / 2, H / 2, (r0 - 0.25) * CELL, to, from, true);
          g.closePath();
          g.clip();
          g.globalAlpha = alpha;
          g.drawImage(scaled.glyphs, W / 2 - side / 2, H / 2 - side / 2, side, side);
          g.restore();
        };
        const start = -Math.PI / 2;
        wedge(start, start + (here / n) * TAU, breath * 0.62);
        if (flare > 0 && left <= 0) wedge(start + (Math.max(0, Math.ceil(here) - 1) / n) * TAU, start + (here / n) * TAU, flare);
      }
      g.restore();
    }

    function drawFires(g) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      FIRES.forEach(([x, y], i) => {
        const f = flicker(i);
        const r = CELL * (6.2 + f);
        g.globalAlpha = 0.20 * f;
        g.drawImage(amber, x - r, y - r, r * 2, r * 2);
        for (let k = 0; k < 4; k++) {
          const a = time * (2.1 + k * 0.7) + k * 1.9 + i;
          const wob = calm ? 0 : 1;
          const fr = CELL * (0.72 - k * 0.12) * (0.85 + f * 0.25);
          g.globalAlpha = 0.55;
          g.drawImage(flame, x + Math.cos(a) * CELL * 0.13 * wob - fr, y + Math.sin(a * 1.3) * CELL * 0.11 * wob - k * CELL * 0.10 - fr, fr * 2, fr * 2);
        }
      });
      g.restore();
      if (!calm && Math.random() < 0.12) {
        const [x, y] = FIRES[Math.floor(Math.random() * 4)];
        const life = 1.4 + Math.random() * 1.6;
        bits.push({ x: x + (Math.random() - 0.5) * CELL * 0.7, y, vx: (x < W / 2 ? 14 : -14) * Math.random(), vy: -18 - Math.random() * 26, life, full: life, size: 1.2, colour: '#ffb050', glow: true, drift: true });
      }
    }

    // ---------------------------------------------------------------- the serpent
    const near = (d, n) => (d > n / 2 ? d - n : d < -n / 2 ? d + n : d); // the short way round when wrapping

    /** The body as a line from head to tail in squares. It runs on past an edge instead of jumping. */
    function spine() {
      const { snake, previousTail } = G;
      const moving = G.state === 'playing' && G.delay <= 0;
      const alpha = moving ? Math.min(1, G.acc / G.stepTime) : 1;
      const pts = [{ x: snake[0].x + 0.5, y: snake[0].y + 0.5 }];
      const follow = (p, before) => {
        const last = pts[pts.length - 1];
        pts.push({ x: last.x + near(p.x - before.x, COLS), y: last.y + near(p.y - before.y, ROWS) });
      };
      for (let i = 1; i < snake.length; i++) follow(snake[i], snake[i - 1]);
      if (previousTail) follow(previousTail, snake[snake.length - 1]);
      const slide = (from, to, t) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
      if (pts.length > 1) pts[0] = slide(pts[1], pts[0], alpha);
      if (previousTail && pts.length > 2) pts[pts.length - 1] = slide(pts[pts.length - 1], pts[pts.length - 2], alpha);
      return pts;
    }

    /** Round the corners and walk the line: calls visit(x, y, angle, s) every STEP squares from the head. */
    function walk(pts, visit) {
      const line = [];
      for (let i = 0; i < pts.length; i++) {
        const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
        if (!a || !c) {
          line.push(b);
          continue;
        }
        const la = Math.hypot(a.x - b.x, a.y - b.y);
        const lc = Math.hypot(c.x - b.x, c.y - b.y);
        const straight = Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 1e-6;
        const r = Math.min(0.5, la, lc);
        if (straight || r < 0.02) {
          line.push(b);
          continue;
        }
        const p = { x: b.x + ((a.x - b.x) / la) * r, y: b.y + ((a.y - b.y) / la) * r };
        const q = { x: b.x + ((c.x - b.x) / lc) * r, y: b.y + ((c.y - b.y) / lc) * r };
        for (let k = 0; k <= 6; k++) {
          const t = k / 6;
          const u = 1 - t;
          line.push({ x: u * u * p.x + 2 * u * t * b.x + t * t * q.x, y: u * u * p.y + 2 * u * t * b.y + t * t * q.y });
        }
      }
      let total = 0;
      const seg = line.slice(1).map((b, i) => {
        const a = line[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const out = { a, b, len, from: total };
        total += len;
        return out;
      });
      let k = 0;
      for (let s = 0; s <= total && seg.length; s += STEP) {
        while (k < seg.length - 1 && s > seg[k].from + seg[k].len) k++;
        const { a, b, len, from } = seg[k];
        const t = len ? Math.min(1, (s - from) / len) : 0;
        visit(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, len ? Math.atan2(a.y - b.y, a.x - b.x) : 0, s, total);
      }
      return total;
    }

    /** Draw at a spot in squares, and again on the far side when that spot is over an edge. */
    function eachSide(x, y, reach, paint) {
      if (G.prefs.walls === 'on') return paint(x, y, 1);
      const xs = [((x % COLS) + COLS) % COLS];
      const ys = [((y % ROWS) + ROWS) % ROWS];
      if (xs[0] < reach) xs.push(xs[0] + COLS);
      else if (xs[0] > COLS - reach) xs.push(xs[0] - COLS);
      if (ys[0] < reach) ys.push(ys[0] + ROWS);
      else if (ys[0] > ROWS - reach) ys.push(ys[0] - ROWS);
      for (const px of xs) {
        for (const py of ys) {
          const out = Math.max(-px, px - COLS, -py, py - ROWS); // squares past the edge: down into the water
          paint(px, py, out <= 0.1 ? 1 : Math.max(0, 1 - (out - 0.1) / 0.85));
        }
      }
    }

    const turnOf = (angle) => ((Math.round((angle / TAU) * TURNS) % TURNS) + TURNS) % TURNS;

    function drawPiece(g, sheet, col, row, size, x, y, k, alpha) {
      const px = (scaled.live.width / 16) * 1; // atlas pixels per square after scaling
      const d = size * CELL * k;
      g.globalAlpha = alpha;
      g.drawImage(sheet, col * px, row * px, size * px, size * px, x * CELL - d / 2, y * CELL - d / 2, d, d);
    }

    function drawSerpent(g, dt) {
      if (!G.snake.length) return;
      const pts = spine();
      const rowOf = [];
      const swim = G.state === 'playing' && !calm ? 1 : 0;
      const total = walk(pts, (x, y, angle, s, all) => {
        const wave = Math.sin(s * 1.9 - time * 9) * 0.05 * swim * Math.min(1, s) * Math.min(1, (all - s) / 2);
        rowOf.push([x - Math.sin(angle) * wave, y + Math.cos(angle) * wave, angle, s]);
      });
      if (!rowOf.length) return;
      const dead = G.state === 'over' ? Infinity : G.state === 'dying' ? (G.dyingFor / 0.55) * (total + 1) : -1;
      const girth = (s) => {
        const tail = Math.min(1, (total - s) / Math.min(2.6, total * 0.7));
        let k = 0.20 + 0.80 * Math.sin((Math.max(0, tail) * Math.PI) / 2);
        if (s < 0.7) k *= 0.88 + (s / 0.7) * 0.12;
        for (const b of bulges) k += 0.30 * Math.exp(-(((s - b) / 0.55) ** 2)) * Math.min(1, tail * 1.5);
        return k;
      };

      // Shadow on the stones.
      g.save();
      g.fillStyle = '#000';
      for (const [spread, alpha] of [[0.56, 0.10], [0.47, 0.17]]) {
        g.globalAlpha = alpha;
        g.beginPath();
        for (let i = rowOf.length - 1; i >= 0; i -= 2) {
          const [x, y, , s] = rowOf[i];
          eachSide(x, y, 0.5, (px, py, a) => {
            if (a < 0.7) return;
            const r = CELL * spread * girth(s);
            g.moveTo(px * CELL + 4 + r, py * CELL + 6);
            g.arc(px * CELL + 4, py * CELL + 6, r, 0, TAU);
          });
        }
        g.fill('nonzero');
      }
      g.restore();

      g.save();
      for (let i = rowOf.length - 1; i > 0; i--) {
        const [x, y, angle, s] = rowOf[i];
        const sheet = s < dead ? scaled.stone : scaled.live;
        const k = girth(s);
        eachSide(x, y, 0.95, (px, py, a) => a > 0 && drawPiece(g, sheet, turnOf(angle), i % 5 === 0 ? 1 : 0, 1, px, py, k, a));
      }
      g.restore();
      drawHead(g, rowOf[0], dead >= 0, dt);
    }

    function drawHead(g, [x, y, angle], dead, dt) {
      const [dx, dy] = G.dir;
      const { food, snake } = G;
      // Open wide when the next apple is close and straight ahead.
      let wide = false;
      if (food && G.state === 'playing') {
        const ax = near(food.x - snake[0].x, COLS);
        const ay = near(food.y - snake[0].y, ROWS);
        const ahead = ax * dx + ay * dy;
        wide = ahead > 0 && ahead <= 3 && Math.abs(ax * dy - ay * dx) < 0.5;
      }
      gape = wide ? 0.16 : Math.max(0, gape - dt);
      const open = gape > 0 && !dead;
      const beat = (time * 0.75) % 1;
      const flick = !dead && !open && beat < 0.2 ? Math.sin((beat / 0.2) * Math.PI) : 0;
      const fx = Math.cos(angle);
      const fy = Math.sin(angle);
      g.save();
      eachSide(x, y, 1, (px, py, a) => {
        if (a <= 0) return;
        g.globalAlpha = 0.25 * a;
        g.fillStyle = '#000';
        g.beginPath();
        g.ellipse(px * CELL + 5 + fx * 3, py * CELL + 8 + fy * 3, CELL * 0.78, CELL * 0.54, angle, 0, TAU);
        g.fill();
        if (flick > 0) {
          const len = CELL * 0.62 * flick;
          const wag = calm ? 0 : Math.sin(time * 40) * 1.6;
          g.globalAlpha = a;
          g.strokeStyle = '#d8203a';
          g.lineWidth = 2.6;
          g.lineCap = 'round';
          const bx = px * CELL + fx * CELL * 0.74;
          const by = py * CELL + fy * CELL * 0.74;
          const tx = bx + fx * len - fy * wag;
          const ty = by + fy * len + fx * wag;
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(tx, ty);
          for (const s of [-1, 1]) {
            g.moveTo(tx, ty);
            g.lineTo(tx + fx * 6 * flick - fy * 5 * s * flick, ty + fy * 6 * flick + fx * 5 * s * flick);
          }
          g.stroke();
        }
        const t = turnOf(angle);
        drawPiece(g, dead ? scaled.stone : scaled.live, (t % 8) * 2, 2 + (open ? 4 : 0) + Math.floor(t / 8) * 2, 2, px, py, 1.26, a);
      });
      g.restore();
    }

    // ---------------------------------------------------------------- the apple and the sparks
    function drawApple(g, dt) {
      const { food } = G;
      if (!food) return;
      if (food.x !== apple.x || food.y !== apple.y) apple = { x: food.x, y: food.y, age: 0 };
      apple.age += dt;
      const x = (food.x + 0.5) * CELL;
      const y = (food.y + 0.5) * CELL;
      const t = Math.min(1, apple.age / 0.35);
      const pop = t < 1 ? 1 - (1 - t) ** 3 + Math.sin(t * Math.PI) * 0.35 : 1;
      const pulse = calm ? 1 : 1 + Math.sin(time * 4) * 0.05;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.62 * pulse * Math.min(1, pop);
      const r = CELL * 1.9 * pulse;
      g.drawImage(ruby, x - r, y - r, r * 2, r * 2);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.4;
      g.fillStyle = '#000';
      g.beginPath();
      g.ellipse(x + 4, y + 8, CELL * 0.38 * pop, CELL * 0.26 * pop, 0, 0, TAU);
      g.fill();
      g.globalAlpha = 1;
      const d = CELL * 1.28 * pop * (0.97 + 0.03 * pulse);
      g.drawImage(scaled.apple, x - d / 2, y - d / 2 - 2, d, d);
      const wink = (time * 0.6) % 1;
      if (wink < 0.18) {
        const k = Math.sin((wink / 0.18) * Math.PI);
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = `rgba(255,240,220,${k})`;
        g.lineWidth = 1.4;
        g.beginPath();
        for (const [ax, ay] of [[1, 0], [0, 1]]) {
          g.moveTo(x - 6 - ax * 9 * k, y - 7 - ay * 9 * k);
          g.lineTo(x - 6 + ax * 9 * k, y - 7 + ay * 9 * k);
        }
        g.stroke();
      }
      g.restore();
    }

    function drawBits(g, dt) {
      g.save();
      for (const r of rings) {
        r.age += dt;
        const t = r.age / 0.45;
        if (t >= 1) continue;
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = (1 - t) ** 2 * 0.8;
        g.strokeStyle = r.colour;
        g.lineWidth = 5 * (1 - t) + 1;
        g.beginPath();
        g.arc(r.x, r.y, CELL * (0.4 + 1.7 * (1 - (1 - t) ** 3)), 0, TAU);
        g.stroke();
      }
      rings = rings.filter((r) => r.age < 0.45);
      for (const b of bits) {
        b.life -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.drift) b.vx += (Math.random() - 0.5) * 60 * dt;
        else {
          b.vx *= 1 - 3.2 * dt;
          b.vy *= 1 - 3.2 * dt;
        }
        if (b.life <= 0) continue;
        g.globalCompositeOperation = b.glow ? 'lighter' : 'source-over';
        g.globalAlpha = Math.min(1, (b.life / b.full) * 1.6);
        g.fillStyle = b.colour;
        g.beginPath();
        const size = b.size * (b.drift ? 1 : 0.4 + 0.6 * (b.life / b.full));
        g.arc(b.x, b.y, size, 0, TAU);
        g.fill();
      }
      bits = bits.filter((b) => b.life > 0);
      g.restore();
    }

    function burst(x, y, n, speed, colours, glow, size) {
      for (let i = 0; i < (calm ? n / 3 : n); i++) {
        const a = Math.random() * TAU;
        const v = speed * (0.3 + Math.random());
        const life = 0.35 + Math.random() * 0.5;
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, full: life, size: size * (0.5 + Math.random()), colour: colours[i % colours.length], glow });
      }
    }

    // ---------------------------------------------------------------- the frame
    function draw(dt) {
      const g = view.ctx;
      prepare();
      time += dt;
      shake = Math.max(0, shake - dt);
      bulges = bulges.map((b) => b + dt * 11).filter((b) => b < G.snake.length + 2);
      drawFloor(g);
      drawWheel(g, dt);
      g.save();
      const spill = G.prefs.walls === 'on' ? 0 : M * 0.62;
      g.beginPath();
      g.rect(-spill, -spill, W + spill * 2, H + spill * 2);
      if (G.prefs.walls === 'on') g.rect(-M, -M, W + 2 * M, H + 2 * M);
      g.clip();
      drawApple(g, dt);
      drawSerpent(g, dt);
      g.restore();
      drawBits(g, dt);
      drawFires(g);
    }

    function on(name, data) {
      if (name === 'eat') {
        const x = (data.x + 0.5) * CELL;
        const y = (data.y + 0.5) * CELL;
        burst(x, y, 22, 190, ['#ff3b4e', '#ffc14d', '#ff8a5c', '#ffe9b0'], true, 2.6);
        rings.push({ x, y, age: 0, colour: '#ffb84d' });
        bulges.push(0.3);
        flare = 1;
      } else if (name === 'die') {
        const p = { x: (G.snake[0].x + 0.5) * CELL, y: (G.snake[0].y + 0.5) * CELL };
        burst(p.x + G.dir[0] * CELL * 0.5, p.y + G.dir[1] * CELL * 0.5, 30, 170, ['#8d8a80', '#6b685f', '#b7b2a2'], false, 3.6);
        rings.push({ ...p, age: 0, colour: '#e8e2cc' });
        shake = 0.35;
      } else if (name === 'start') {
        bulges = [];
        rings = [];
        gape = 0;
      }
    }

    return { margin: M, draw, on };
  };
})(WorkGames.snake);
