// Brick Breaker, Cathedral look: the bricks are the panes of a stained-glass window, lit from behind.
// Break one and daylight pours in through the hole. nave.webp is the stone wall round the window (made
// by dev/art/brick-breaker.py); the glass, the light and everything that moves are drawn here. It reads
// the game through G and changes nothing in it.
WorkGames.brickBreaker = WorkGames.brickBreaker || {};
(function (B) {
  'use strict';
  const FONT = '"Cathedral", Georgia, serif';
  const TAU = Math.PI * 2;
  const NAVE = { x: -400, y: -60, w: 1680, h: 720 }; // where nave.webp sits, in the game's units
  const PANE = { x: 23, y: 51, w: 834, h: 260 }; // the opening of the window in that picture
  const SUN = { x: 440, y: -210 };
  const DARK = '#0c0b10';
  const GLASS = {
    r: [214, 18, 38], o: [255, 104, 8], y: [255, 186, 22], g: [14, 158, 78], b: [24, 104, 236], p: [132, 44, 224],
    S: [196, 220, 238], G: [255, 184, 44],
  };
  const POWER = { W: [36, 150, 255], M: [240, 40, 130], S: [40, 200, 120], L: [230, 24, 40] };
  let pictures = null;

  B.loadCathedral = async () => {
    if (pictures) return;
    const [got] = await Promise.all([WorkGames.kit.images({ nave: 'games/brick-breaker/nave.webp' }), document.fonts.load(`40px ${FONT}`).catch(() => {})]);
    pictures = got;
  };

  const rgb = ([r, g, b], a = 1, k = 1) => `rgba(${Math.min(255, r * k) | 0}, ${Math.min(255, g * k) | 0}, ${Math.min(255, b * k) | 0}, ${a})`;
  // Sparks and dust throw dice of their own, so a round plays out the same in either look.
  let dice = 9;
  const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

  // Smooth noise that repeats every 256, for the streaks in the glass.
  const streaks = (() => {
    const N = 256;
    const out = new Float32Array(N * N);
    let seed = 5;
    const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (const [step, amp] of [[64, 0.5], [32, 0.3], [16, 0.16], [4, 0.10], [2, 0.08]]) {
      const n = N / step;
      const grid = Float32Array.from({ length: n * n }, () => rand() * 2 - 1);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const u = x / step;
          const v = y / step;
          const i = u | 0;
          const j = v | 0;
          const s = (u - i) ** 2 * (3 - 2 * (u - i));
          const t = (v - j) ** 2 * (3 - 2 * (v - j));
          const at = (a, b) => grid[(b % n) * n + (a % n)];
          out[y * N + x] += amp * ((at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t);
        }
      }
    }
    return out;
  })();
  const hash = (a, b) => {
    const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  B.cathedral = function cathedral(G) {
    const { view, W, H, WALL, TOP, LEFT, COLS, BRICK_W, BRICK_H, GAP, PADDLE_Y, PADDLE_H, BALL_R, TYPES } = G;
    const g = view.ctx;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const kindOf = (type) => Object.keys(TYPES).find((k) => TYPES[k] === type);

    let base = null; // the wall, at screen size
    let scene = null; // the wall with the glass and its light
    let panes = null; // the glass as it was before anything broke: { canvas, x, y, scale }
    let stale = true; // the scene needs composing again
    let broken = []; // holes: { x, y, tint, seed }
    let shards = [];
    let flares = []; // a burst of light where a pane went
    let motes = null;
    let trails = new Map(); // where each ball has been
    let dawn = 1; // the light coming up on a new window, 0..1
    let time = 0;
    let glint = 0; // the paddle, just after it was hit

    // ---------------------------------------------------------------- the window
    /** Paint this level's glass pixel by pixel: a piece of a huge rose window, in the bricks' colours. */
    function paintGlass() {
      const px = view.ratio * view.scale;
      const x0 = LEFT - 3;
      const y0 = TOP - 3;
      const rows = Math.max(1, ...G.bricks.map((b) => Math.round((b.y - TOP) / (BRICK_H + GAP)) + 1));
      const w = Math.round((COLS * (BRICK_W + GAP) - GAP + 6) * px);
      const h = Math.round((rows * (BRICK_H + GAP) - GAP + 6) * px);
      const canvas = canvasOf(w, h);
      const c = canvas.getContext('2d');
      const img = c.createImageData(w, h);
      const grid = [];
      for (const b of G.bricks) grid[Math.round((b.y - TOP) / (BRICK_H + GAP)) * COLS + Math.round((b.x - LEFT) / (BRICK_W + GAP))] = kindOf(b.type);
      const n = G.level;
      const cx = W / 2 + [0, 0, -150, 0, 170, 0][n % 6];
      const cy = [TOP + rows * 32, TOP + rows * 14, TOP - 90, TOP + rows * 14, TOP + rows * 30, TOP + rows * 14][n % 6];
      const ring = [46, 38, 52, 40, 44, 36][n % 6];
      for (let j = 0; j < h; j++) {
        const y = y0 + (j + 0.5) / px;
        const row = Math.floor((y - TOP + GAP / 2) / (BRICK_H + GAP));
        for (let i = 0; i < w; i++) {
          const x = x0 + (i + 0.5) / px;
          const col = Math.floor((x - LEFT + GAP / 2) / (BRICK_W + GAP));
          const kind = grid[row * COLS + col];
          if (!kind) continue;
          const u = x - (LEFT + col * (BRICK_W + GAP));
          const v = y - (TOP + row * (BRICK_H + GAP));
          const edge = Math.min(u, BRICK_W - u, v, BRICK_H - v); // how far inside the pane
          if (edge < -2.4) continue;
          const at = (j * w + i) * 4;
          const d = img.data;
          let r;
          let gg;
          let b;
          if (kind === 'X') {
            // Wrought iron: no light comes through.
            const rivet = Math.min(Math.hypot(u - 8, v - 11), Math.hypot(u - 32, v - 11), Math.hypot(u - 56, v - 11));
            const k = edge < 1.5 ? 0.5 : 1;
            const s = streaks[((y * 3) & 255) * 256 + ((x * 3) & 255)];
            let m = (84 + s * 30 + (BRICK_H - v) * 2.4) * k;
            if (v < 2) m = 168;
            if (rivet < 4.6) m = rivet > 3.6 ? 30 : 196 - v * 6;
            r = m * 0.96;
            gg = m;
            b = m * 1.12;
          } else if (edge < 0.6) {
            // The lead round every pane, with a line of light along its top.
            const m = v < 0 && v > -1.6 ? 74 : 20;
            r = m;
            gg = m;
            b = m + 5;
          } else {
            let line; // distance to the nearest thin lead line
            let cell;
            const wob = streaks[((y * 0.7) & 255) * 256 + ((x * 0.7) & 255)];
            if (kind === 'S' || kind === 'G') {
              const a = (u + v * 1.45) / 15.7;
              const e = (u - v * 1.45 + 32) / 15.7;
              line = Math.min(a - Math.floor(a), 1 - a + Math.floor(a), e - Math.floor(e), 1 - e + Math.floor(e)) * 11;
              cell = hash(Math.floor(a) + col * 7, Math.floor(e) + row * 13);
              if (kind === 'G') {
                const boss = Math.hypot(u - BRICK_W / 2, v - BRICK_H / 2);
                line = boss < 8.6 ? Math.min(Math.abs(boss - 8), Math.abs(boss - 3.4) + 0.3) : line;
                if (boss < 8) cell = boss < 3.4 ? 1.3 : 0.75;
              }
            } else {
              const dx = x - cx;
              const dy = y - cy;
              const rad = Math.hypot(dx, dy);
              const k = Math.floor(rad / ring);
              const many = Math.max(6, Math.round((TAU * (k + 0.5) * ring) / 44));
              const turn = (Math.atan2(dy, dx) / TAU + 1) * many + (k % 2) * 0.5;
              const f = turn - Math.floor(turn);
              const petal = (rad / ring - k) * ring - ring * 0.42 * Math.abs(f * 2 - 1) ** 2.2;
              line = Math.min(Math.abs(petal), (Math.min(f, 1 - f) * TAU * rad) / many, ring - (rad - k * ring) + 1.5);
              cell = hash(Math.floor(turn) % many, k + (petal < 0 ? 40 : 0) + n * 9);
            }
            const tint = GLASS[kind];
            const deep = 0.62 + cell * 0.62 + wob * 0.34;
            const lit = deep * (0.72 + 0.34 * Math.min(1, edge / 5)) * (line < 0.75 ? 0.10 : 0.82 + 0.18 * Math.min(1, line / 3.5));
            const hot = Math.max(0, deep - 0.98) * 110 * (line < 0.75 ? 0 : 1);
            const swing = (cell - 0.5) * 46; // neighbours differ a little in hue
            r = tint[0] * lit + hot;
            gg = (tint[1] + (kind === 'S' ? 0 : swing)) * lit + hot * 0.9;
            b = (tint[2] - (kind === 'S' ? swing * 0.4 : swing * 0.5)) * lit + hot * 0.7;
            if (v < 2.2 && edge > 0.8) r += 26, gg += 26, b += 26;
          }
          d[at] = r;
          d[at + 1] = gg;
          d[at + 2] = b;
          d[at + 3] = 255 * clamp(edge + 2.4, 0, 1);
        }
      }
      c.putImageData(img, 0, 0);
      panes = { canvas, x: x0, y: y0, px, key: G.bricks.length };
    }

    /** Cracks for a pane that has been hit but still holds. */
    function crack(c, brick) {
      const hits = brick.type.hp - brick.hp;
      if (!(hits > 0) || brick.type.hp === Infinity) return;
      const s = brick.x * 0.37 + brick.y;
      c.save();
      c.beginPath();
      c.rect(brick.x + 1, brick.y + 1, brick.w - 2, brick.h - 2);
      c.clip();
      for (let k = 0; k < hits; k++) {
        const x = brick.x + brick.w * (0.25 + 0.5 * hash(s, k));
        const y = brick.y + brick.h * (0.3 + 0.4 * hash(s, k + 9));
        for (const [style, width, shift] of [['rgba(10, 8, 14, 0.75)', 2.6, 0.8], ['rgba(255, 252, 240, 0.95)', 1.1, 0]]) {
          c.strokeStyle = style;
          c.lineWidth = width;
          c.beginPath();
          for (let i = 0; i < 7; i++) {
            const a = (i / 7) * TAU + hash(s, i + k * 11) * 0.8;
            const far = 14 + 26 * hash(i, s + k);
            c.moveTo(x + shift, y + shift);
            c.lineTo(x + shift + Math.cos(a + 0.2) * far * 0.5, y + shift + Math.sin(a + 0.2) * far * 0.5);
            c.lineTo(x + shift + Math.cos(a) * far, y + shift + Math.sin(a) * far);
          }
          c.stroke();
        }
      }
      c.restore();
    }

    // The light that comes through, at a quarter of the size, smeared away from the sun.
    const LOW = 0.25;
    const lightMap = canvasOf(NAVE.w * LOW, NAVE.h * LOW);
    const shafts = canvasOf(NAVE.w * LOW, NAVE.h * LOW);
    function shine() {
      const c = lightMap.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, lightMap.width, lightMap.height);
      c.setTransform(LOW, 0, 0, LOW, -NAVE.x * LOW, -NAVE.y * LOW);
      // Daylight through the holes, colours through the panes, and a little blue through the rest.
      c.fillStyle = 'rgb(10, 14, 34)';
      c.fillRect(PANE.x, PANE.y, PANE.w, PANE.h);
      c.fillStyle = 'rgb(255, 224, 168)';
      for (const b of broken) c.fillRect(b.x - GAP / 2, b.y - GAP / 2, BRICK_W + GAP, BRICK_H + GAP);
      for (const b of G.bricks) {
        const kind = kindOf(b.type);
        c.fillStyle = kind === 'X' ? '#000' : rgb(GLASS[kind], 1, kind === 'S' ? 0.35 : 0.6);
        c.fillRect(b.x - GAP / 2, b.y - GAP / 2, b.w + GAP, b.h + GAP);
      }
      const s = shafts.getContext('2d');
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalCompositeOperation = 'source-over';
      s.fillStyle = '#000';
      s.fillRect(0, 0, shafts.width, shafts.height);
      s.globalCompositeOperation = 'lighter';
      s.imageSmoothingEnabled = true;
      const cx = (SUN.x - NAVE.x) * LOW;
      const cy = (SUN.y - NAVE.y) * LOW;
      const STEPS = 26;
      for (let k = 0; k < STEPS; k++) {
        const f = 1 + (k / STEPS) * 1.15;
        s.globalAlpha = 0.072 * (1 - k / STEPS) ** 0.8;
        s.setTransform(f, 0, 0, f, cx - cx * f, cy - cy * f);
        s.drawImage(lightMap, 0, 0);
      }
      // On the glass itself the haze would only wash the colours out.
      s.setTransform(LOW, 0, 0, LOW, -NAVE.x * LOW, -NAVE.y * LOW);
      s.globalCompositeOperation = 'source-over';
      s.globalAlpha = 0.72;
      s.fillStyle = '#000';
      s.fillRect(PANE.x, PANE.y, PANE.w, PANE.h);
      s.globalAlpha = 1;
    }

    function prepare() {
      const w = view.canvas.width;
      const h = view.canvas.height;
      if (!base || base.width !== w || base.height !== h) {
        base = canvasOf(w, h);
        scene = canvasOf(w, h);
        const c = base.getContext('2d');
        c.fillStyle = DARK;
        c.fillRect(0, 0, w, h);
        place(c);
        c.imageSmoothingQuality = 'high';
        c.drawImage(pictures.nave, NAVE.x, NAVE.y, NAVE.w, NAVE.h);
        // Morning outside: deeper than the picture's sky, so the ball stands out against it.
        c.globalCompositeOperation = 'multiply';
        const sky = c.createLinearGradient(0, PANE.y, 0, PANE.y + PANE.h);
        sky.addColorStop(0, '#5f8fd8');
        sky.addColorStop(0.6, '#a9c0dc');
        sky.addColorStop(1, '#ffd9a0');
        c.fillStyle = sky;
        c.fillRect(PANE.x, PANE.y, PANE.w, PANE.h);
        c.globalCompositeOperation = 'source-over';
        // On a tall screen the wall fades into the dark above and below.
        for (const [y, end] of [[NAVE.y - 1, NAVE.y + 90], [NAVE.y + NAVE.h + 1, NAVE.y + NAVE.h - 90]]) {
          const fade = c.createLinearGradient(0, y, 0, end);
          fade.addColorStop(0, DARK);
          fade.addColorStop(1, 'rgba(12, 11, 16, 0)');
          c.fillStyle = fade;
          c.fillRect(NAVE.x, Math.min(y, end), NAVE.w, 91);
        }
        panes = null;
      }
      if (!panes || panes.px !== view.ratio * view.scale) {
        paintGlass();
        stale = true;
      }
      if (stale) compose();
    }

    /** Everything in the window that isn't a pane, or a hole where one was: small dark-blue lights. */
    function dusk(c) {
      c.save();
      c.beginPath();
      c.rect(PANE.x, PANE.y, PANE.w, PANE.h);
      for (const b of broken) c.rect(b.x - GAP / 2, b.y - GAP / 2, BRICK_W + GAP, BRICK_H + GAP);
      c.clip('evenodd');
      const deep = c.createLinearGradient(0, PANE.y, 0, PANE.y + PANE.h);
      deep.addColorStop(0, '#122a63');
      deep.addColorStop(0.55, '#16214f');
      deep.addColorStop(1, '#24204a');
      c.fillStyle = deep;
      c.fillRect(PANE.x, PANE.y, PANE.w, PANE.h);
      const A = 28;
      const D = 18.6;
      for (let j = -1; j * D < PANE.h + D; j++) {
        for (let i = -1; i * A < PANE.w + A; i++) {
          const k = hash(i * 3 + 1, j * 5 + 2);
          c.fillStyle = k > 0.5 ? `rgba(110, 150, 255, ${(k - 0.5) * 0.30})` : `rgba(4, 6, 26, ${(0.5 - k) * 0.7})`;
          const x = PANE.x + (i + (j % 2 ? 0.5 : 0)) * A;
          const y = PANE.y + j * (D / 2) * 2;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + A / 2, y + D);
          c.lineTo(x, y + 2 * D);
          c.lineTo(x - A / 2, y + D);
          c.fill();
        }
      }
      c.strokeStyle = 'rgba(8, 8, 18, 0.9)';
      c.lineWidth = 1.5;
      c.beginPath();
      for (let x = -PANE.h * 2; x < PANE.w + PANE.h * 2; x += A) {
        const run = (PANE.h * A) / 2 / D;
        c.moveTo(PANE.x + x, PANE.y);
        c.lineTo(PANE.x + x + run, PANE.y + PANE.h);
        c.moveTo(PANE.x + x, PANE.y);
        c.lineTo(PANE.x + x - run, PANE.y + PANE.h);
      }
      c.stroke();
      c.fillStyle = '#131118';
      for (const b of G.bricks) c.fillRect(b.x - GAP / 2, b.y - GAP / 2, b.w + GAP, b.h + GAP);
      c.restore();
    }

    function place(c) {
      const s = view.ratio * view.scale;
      c.setTransform(s, 0, 0, s, view.ratio * view.offsetX, view.ratio * view.offsetY);
    }

    function compose() {
      stale = false;
      const c = scene.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.drawImage(base, 0, 0);
      place(c);
      dusk(c);
      const { px } = panes;
      for (const b of G.bricks) {
        const sx = Math.round((b.x - 2.6 - panes.x) * px);
        const sy = Math.round((b.y - 2.6 - panes.y) * px);
        const sw = Math.round((b.w + 5.2) * px);
        const sh = Math.round((b.h + 5.2) * px);
        c.drawImage(panes.canvas, sx, sy, sw, sh, panes.x + sx / px, panes.y + sy / px, sw / px, sh / px);
        crack(c, b);
      }
      // The lead of a broken pane is still there, with slivers in it.
      for (const b of broken) {
        c.strokeStyle = 'rgba(18, 16, 22, 0.85)';
        c.lineWidth = 2;
        c.strokeRect(b.x - GAP / 2, b.y - GAP / 2, BRICK_W + GAP, BRICK_H + GAP);
        c.fillStyle = rgb(b.tint, 0.9);
        c.strokeStyle = 'rgba(16, 14, 20, 0.9)';
        c.lineWidth = 0.8;
        for (let k = 0; k < 5; k++) {
          const top = k % 2;
          const x = b.x + 3 + hash(b.seed, k) * (BRICK_W - 12);
          const y = top ? b.y - 2 : b.y + BRICK_H + 2;
          const tall = (top ? 1 : -1) * (3 + 5 * hash(k, b.seed));
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + 7, y);
          c.lineTo(x + 2 + 4 * hash(b.seed, k + 5), y + tall);
          c.closePath();
          c.fill();
          c.stroke();
        }
      }
      shine();
      c.globalCompositeOperation = 'screen';
      c.imageSmoothingQuality = 'high';
      c.drawImage(shafts, NAVE.x, NAVE.y, NAVE.w, NAVE.h);
      c.globalCompositeOperation = 'source-over';
    }

    // ---------------------------------------------------------------- things that move
    const sprite = (size, paint) => {
      const c = canvasOf(size, size);
      const k = c.getContext('2d');
      k.translate(size / 2, size / 2);
      paint(k, size / 2);
      return c;
    };
    const glowOf = (tint) =>
      sprite(128, (k, r) => {
        const f = k.createRadialGradient(0, 0, 0, 0, 0, r);
        f.addColorStop(0, rgb(tint, 0.95));
        f.addColorStop(0.25, rgb(tint, 0.42));
        f.addColorStop(0.6, rgb(tint, 0.10));
        f.addColorStop(1, rgb(tint, 0));
        k.fillStyle = f;
        k.fillRect(-r, -r, 2 * r, 2 * r);
      });
    const glows = { gold: glowOf([255, 176, 60]), calm: glowOf([70, 235, 190]), day: glowOf([255, 236, 190]) };
    const orbOf = (light, mid, deep) =>
      sprite(96, (k, r) => {
        const R = r * 0.86;
        k.fillStyle = '#1a0d05';
        k.beginPath();
        k.arc(0, 0, r * 0.99, 0, TAU);
        k.fill();
        const f = k.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.05, 0, 0, R);
        f.addColorStop(0, '#fffdf0');
        f.addColorStop(0.22, light);
        f.addColorStop(0.62, mid);
        f.addColorStop(1, deep);
        k.fillStyle = f;
        k.beginPath();
        k.arc(0, 0, R, 0, TAU);
        k.fill();
        k.strokeStyle = 'rgba(255, 240, 200, 0.55)';
        k.lineWidth = r * 0.07;
        k.beginPath();
        k.arc(0, 0, R * 0.86, 0.5, 1.9);
        k.stroke();
      });
    const orbs = { gold: orbOf('#ffe08a', '#f59a1c', '#8a3a06'), calm: orbOf('#d6fff0', '#2cc79a', '#0a5a4c') };

    function smash(brick, ball, count, strength) {
      const kind = kindOf(brick.type);
      const tint = kind === 'X' ? [255, 200, 120] : GLASS[kind];
      const speed = Math.hypot(ball.vx, ball.vy) || 1;
      for (let i = 0; i < count; i++) {
        const x = brick.x + brick.w * ((i + random()) / count);
        const y = brick.y + random() * brick.h;
        const a = Math.atan2(y - ball.y, x - ball.x) + (random() - 0.5) * 0.9;
        const v = strength * (70 + random() * 230);
        const size = kind === 'X' ? 2 : 4 + random() * 8;
        shards.push({
          x, y, tint, size,
          vx: Math.cos(a) * v - (ball.vx / speed) * 60,
          vy: Math.sin(a) * v * 0.8 - 60 - random() * 90,
          turn: random() * TAU,
          spin: (random() - 0.5) * 16,
          flip: random() * TAU,
          roll: 6 + random() * 16,
          points: [0, 1, 2, 3].map((k) => [(k / 4) * TAU + random() * 1.2, 0.55 + random() * 0.6]),
          shade: 0.75 + random() * 0.6,
          age: 0,
        });
      }
      if (shards.length > 260) shards.splice(0, shards.length - 260);
    }

    function drawShards(dt) {
      for (const s of shards) {
        s.age += dt;
        s.vy += 820 * dt;
        s.vx *= 1 - 0.5 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.turn += s.spin * dt;
        s.flip += s.roll * dt;
        const thin = Math.cos(s.flip);
        const flash = Math.max(0, 1 - Math.abs(Math.abs(thin) - 0.86) * 9); // it catches the sun as it tumbles
        g.save();
        g.translate(s.x, s.y);
        g.rotate(s.turn);
        g.scale(1, 0.12 + 0.88 * Math.abs(thin));
        g.beginPath();
        for (const [a, r] of s.points) g.lineTo(Math.cos(a) * r * s.size, Math.sin(a) * r * s.size);
        g.closePath();
        g.globalAlpha = clamp((1.5 - s.age) * 2, 0, 1);
        g.fillStyle = flash > 0.3 ? '#fffbe8' : rgb(s.tint, 0.88, s.shade);
        g.fill();
        g.restore();
      }
      g.globalAlpha = 1;
      shards = shards.filter((s) => s.age < 1.5 && s.y < H + 60);
    }

    function drawFlares(dt) {
      if (!flares.length) return;
      g.globalCompositeOperation = 'lighter';
      for (const f of flares) {
        f.age += dt;
        const t = f.age / 0.34;
        if (t >= 1) continue;
        g.globalAlpha = (1 - t) ** 1.6 * 0.9;
        const w = BRICK_W * (1.7 + t * 1.6);
        g.drawImage(glows.day, f.x - w / 2, f.y - w * 0.42, w, w * 0.84);
        // A shaft away from the sun.
        const dx = f.x - SUN.x;
        const dy = f.y - SUN.y;
        const far = 0.75;
        g.globalAlpha = (1 - t) * 0.42;
        const beam = g.createLinearGradient(f.x, f.y, f.x + dx * far, f.y + dy * far);
        beam.addColorStop(0, '#ffe9b8');
        beam.addColorStop(1, 'rgba(255, 200, 120, 0)');
        g.fillStyle = beam;
        g.beginPath();
        g.moveTo(f.x - BRICK_W / 2, f.y);
        g.lineTo(f.x + BRICK_W / 2, f.y);
        g.lineTo(f.x + BRICK_W * 0.9 + dx * far, f.y + dy * far);
        g.lineTo(f.x - BRICK_W * 0.9 + dx * far, f.y + dy * far);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      flares = flares.filter((f) => f.age < 0.34);
    }

    /** Dust drifting through the light. */
    function drawMotes(dt) {
      if (!motes) motes = Array.from({ length: 34 }, () => ({ x: random() * W, y: 300 + random() * 300, r: 0.5 + random() * 1.1, p: random() * TAU }));
      g.fillStyle = '#ffeccb';
      for (const m of motes) {
        m.p += dt * 0.6;
        if (!calm) {
          m.x += (Math.sin(m.p) * 7 + 3) * dt;
          m.y += (5 + Math.cos(m.p * 0.7) * 4) * dt;
        }
        if (m.y > H + 6) Object.assign(m, { x: random() * W, y: 300 });
        g.globalAlpha = 0.16 + 0.24 * (0.5 + 0.5 * Math.sin(m.p * 2));
        g.fillRect(m.x, m.y, m.r * 1.6, m.r * 1.6);
      }
      g.globalAlpha = 1;
    }

    function symbol(kind) {
      g.beginPath();
      if (kind === 'W') {
        g.moveTo(-9, 0);
        g.lineTo(9, 0);
        g.moveTo(-5, -4);
        g.lineTo(-9, 0);
        g.lineTo(-5, 4);
        g.moveTo(5, -4);
        g.lineTo(9, 0);
        g.lineTo(5, 4);
        g.stroke();
      } else if (kind === 'M') {
        for (const [x, y] of [[-5, 3.4], [5, 3.4], [0, -5]]) {
          g.moveTo(x + 3.2, y);
          g.arc(x, y, 3.2, 0, TAU);
        }
        g.fill();
      } else if (kind === 'S') {
        g.moveTo(-5.5, -7);
        g.lineTo(5.5, -7);
        g.lineTo(-5.5, 7);
        g.lineTo(5.5, 7);
        g.closePath();
        g.fill();
      } else {
        g.moveTo(0, 7.5);
        g.bezierCurveTo(-13, -1.5, -6, -9.5, 0, -3.6);
        g.bezierCurveTo(6, -9.5, 13, -1.5, 0, 7.5);
        g.fill();
      }
    }

    /** What falls out of a pane: a roundel of glass in a lead ring. */
    function drawDrop(d) {
      const tint = POWER[d.kind];
      const R = 16;
      g.save();
      g.translate(d.x, d.y);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.55;
      g.drawImage(glows.day, -36, -36, 72, 72);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      if (!calm) g.rotate(Math.sin(time * 3 + d.x) * 0.22);
      g.fillStyle = '#17141b';
      g.beginPath();
      g.arc(0, 0, R + 2.5, 0, TAU);
      g.fill();
      for (let k = 0; k < 8; k++) {
        g.fillStyle = rgb(tint, 1, k % 2 ? 0.62 : 0.95);
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, R, (k / 8) * TAU + 0.05, ((k + 1) / 8) * TAU - 0.05);
        g.fill();
      }
      g.fillStyle = '#17141b';
      g.beginPath();
      g.arc(0, 0, 12.2, 0, TAU);
      g.fill();
      g.fillStyle = '#fff3d2';
      g.beginPath();
      g.arc(0, 0, 11.2, 0, TAU);
      g.fill();
      g.fillStyle = g.strokeStyle = rgb(tint, 1, 0.62);
      g.lineWidth = 2.6;
      g.lineCap = g.lineJoin = 'round';
      g.scale(0.92, 0.92);
      symbol(d.kind);
      g.restore();
    }

    /** A gilded bar with a jewel, which stretches when it grows. */
    function drawPaddle() {
      const x = G.paddleX;
      const w = G.paddleW;
      const l = x - w / 2;
      const ending = G.wideFor > 0 && G.wideFor < 3 && Math.floor(G.wideFor * 6) % 2;
      const bar = (y0, y1, inset, r) => {
        g.beginPath();
        g.roundRect(l + inset, PADDLE_Y + y0, w - 2 * inset, y1 - y0, r);
      };
      g.fillStyle = 'rgba(0, 0, 0, 0.45)';
      g.beginPath();
      g.ellipse(x, PADDLE_Y + PADDLE_H + 7, w * 0.52, 5, 0, 0, TAU);
      g.fill();
      bar(-0.5, PADDLE_H + 1.5, -1.5, 8);
      g.fillStyle = '#1d1008';
      g.fill();
      const metal = g.createLinearGradient(0, PADDLE_Y, 0, PADDLE_Y + PADDLE_H);
      metal.addColorStop(0, '#fff2c0');
      metal.addColorStop(0.18, '#f6c65a');
      metal.addColorStop(0.55, '#b9762a');
      metal.addColorStop(0.8, '#6f3d12');
      metal.addColorStop(1, '#c98b3c');
      bar(0.6, PADDLE_H, 0, 7);
      g.fillStyle = metal;
      g.fill();
      // Panes of blue enamel let into it.
      for (const side of [-1, 1]) {
        const from = 15;
        const to = w / 2 - 11;
        const enamel = g.createLinearGradient(0, PADDLE_Y + 3, 0, PADDLE_Y + 11);
        enamel.addColorStop(0, ending ? '#ffd9a0' : '#5db4ff');
        enamel.addColorStop(1, ending ? '#b0561a' : '#123a9c');
        g.fillStyle = enamel;
        g.strokeStyle = '#2a1508';
        g.lineWidth = 1.2;
        g.beginPath();
        g.roundRect(side > 0 ? x + from : x - to, PADDLE_Y + 3.6, to - from, 6.8, 3.2);
        g.fill();
        g.stroke();
      }
      g.fillStyle = '#2a1508';
      g.beginPath();
      g.ellipse(x, PADDLE_Y + 7, 11.5, 7.6, 0, 0, TAU);
      g.fill();
      const gem = g.createRadialGradient(x - 3, PADDLE_Y + 4, 0.5, x, PADDLE_Y + 7, 10);
      gem.addColorStop(0, '#ffe3dc');
      gem.addColorStop(0.3, '#ff3b46');
      gem.addColorStop(1, '#6d0214');
      g.fillStyle = gem;
      g.beginPath();
      g.ellipse(x, PADDLE_Y + 7, 9.6, 5.9, 0, 0, TAU);
      g.fill();
      if (glint > 0) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = glint / 0.2;
        g.drawImage(glows.gold, x - w * 0.6, PADDLE_Y - 24, w * 1.2, 62);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    }

    function drawBalls() {
      const look = G.slowFor > 0 ? 'calm' : 'gold';
      const seen = new Map();
      for (const b of G.balls) {
        const trail = trails.get(b) || [];
        if (!calm) trail.push(b.x, b.y);
        if (trail.length > 28 || b.stuck) trail.splice(0, b.stuck ? trail.length : 2);
        seen.set(b, trail);
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < trail.length - 2; i += 2) {
          const k = i / trail.length;
          g.globalAlpha = 0.24 * k;
          const r = 5 + 12 * k;
          g.drawImage(glows[look], trail[i] - r, trail[i + 1] - r, 2 * r, 2 * r);
        }
        g.globalAlpha = 0.75;
        g.drawImage(glows[look], b.x - 27, b.y - 27, 54, 54);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        const r = BALL_R + 1.4;
        g.drawImage(orbs[look], b.x - r, b.y - r, 2 * r, 2 * r);
      }
      trails = seen;
    }

    function words(text, y, size, alpha) {
      g.save();
      g.globalAlpha = alpha;
      g.font = `${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.lineJoin = 'round';
      g.lineWidth = size * 0.2;
      g.strokeStyle = 'rgba(14, 9, 10, 0.88)';
      g.strokeText(text, W / 2, y);
      const gold = g.createLinearGradient(0, y - size * 0.75, 0, y);
      gold.addColorStop(0, '#fff6d8');
      gold.addColorStop(0.55, '#ffcf6b');
      gold.addColorStop(1, '#d98a2c');
      g.fillStyle = gold;
      g.fillText(text, W / 2, y);
      g.restore();
    }

    function draw(dt) {
      prepare();
      time += dt;
      glint = Math.max(0, glint - dt);
      if (dawn < 1) dawn = Math.min(1, dawn + dt / (calm ? 0.01 : 0.8));
      const knock = calm ? 0 : G.shake;
      const jx = (random() - 0.5) * 12 * knock;
      const jy = (random() - 0.5) * 12 * knock;
      const s = view.ratio * view.scale;
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (knock) {
        g.fillStyle = DARK;
        g.fillRect(0, 0, view.canvas.width, view.canvas.height);
      }
      g.drawImage(scene, Math.round(jx * s), Math.round(jy * s));
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX + jx * s, view.ratio * view.offsetY + jy * s);
      if (dawn < 1) {
        // A new window: night outside until the light comes up.
        g.globalAlpha = (1 - dawn) ** 1.5 * 0.92;
        g.fillStyle = '#070610';
        g.fillRect(NAVE.x, NAVE.y, NAVE.w, NAVE.h);
        g.globalAlpha = 1;
      }
      drawMotes(dt);
      // A pane that was just hit flashes.
      for (const b of G.bricks) {
        if (b.hit <= 0) continue;
        g.globalAlpha = (b.hit / 0.15) * (b.type.hp === Infinity ? 0.35 : 0.7);
        g.fillStyle = '#fffbe6';
        g.fillRect(b.x, b.y, b.w, b.h);
        g.globalAlpha = 1;
      }
      drawFlares(dt);
      for (const d of G.drops) drawDrop(d);
      drawPaddle();
      drawShards(dt);
      drawBalls();
      if (G.state === 'ready') words('Click or press Space to launch', PADDLE_Y - 60, 24, 0.95);
      const { banner } = G;
      if (banner) words(banner.text, H * 0.66, 52, Math.min(1, banner.left * 2));
    }

    function on(event, data) {
      if (event === 'hit') {
        if (data.brick.type.hp === Infinity) smash(data.brick, data.ball, 4, 0.7);
        else if (data.brick.hp > 1) {
          smash(data.brick, data.ball, 5, 0.6);
          stale = true;
        }
      } else if (event === 'break') {
        const { brick, ball } = data;
        smash(brick, ball, 15, 1);
        const kind = kindOf(brick.type);
        broken.push({ x: brick.x, y: brick.y, tint: GLASS[kind], seed: brick.x + brick.y * 3.1 });
        flares.push({ x: brick.x + brick.w / 2, y: brick.y + brick.h / 2, age: 0 });
        stale = true;
      } else if (event === 'paddle') glint = 0.2;
      else if (event === 'catch') glint = 0.4;
      else if (event === 'level') {
        broken = [];
        panes = null;
        dawn = 0;
      }
    }

    return { margin: 0, draw, on };
  };
})(WorkGames.brickBreaker);
