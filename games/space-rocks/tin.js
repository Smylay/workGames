// Space Rocks, Tin Toys look: a wind-up rocket, a tin saucer and printed tin rocks on a printed board. The
// rocks turn but the light on them does not, so they look round. It reads the game through G and changes
// nothing in it. The pictures are made by dev/art/space-rocks.py.
WorkGames.spaceRocks = WorkGames.spaceRocks || {};
(function (S) {
  'use strict';
  const TAU = Math.PI * 2;
  const at = (name) => `games/space-rocks/${name}.webp`;
  const VARIANTS = 5; // rocks in the picture
  const RIM = 13; // the rolled edge of the board, in world units
  const PAINT = ['#e2682c', '#40968e', '#dea830', '#a86c9c', '#cfd6da'];
  let ready = null;
  let pic = null;

  /** The toys, the board and the lettering, before the first frame. */
  S.loadTin = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ rocket: at('rocket'), key: at('key'), saucer: at('saucer'), rocks: at('rocks'), space: at('space') }).then((all) => (pic = all)),
      document.fonts.load('20px "Tin"').catch(() => {}),
    ]);
    return ready;
  };

  const sheet = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  S.tin = function tin(G) {
    const { view, W, H } = G;
    const g = view.ctx;
    let dice = 7; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 20; i++) random();
    const paint = new WeakMap(); // rock → which of the printed rocks it is
    let board = null; // the board and its edge, drawn once for each size of the window
    let boardFor = '';
    let wound = 0; // how far the key has turned
    let last = 0;

    /** Which print a rock has. The two halves of a rock keep its colour. */
    function print(rock) {
      if (!paint.has(rock)) paint.set(rock, rock.from && paint.has(rock.from) ? paint.get(rock.from) : Math.floor(random() * VARIANTS));
      return paint.get(rock);
    }

    // ---------------------------------------------------------------- the light on a round thing
    const LIT = 160;
    const light = sheet(LIT, LIT);
    {
      const c = light.getContext('2d');
      const r = LIT / 2;
      let f = c.createRadialGradient(r * 0.66, r * 0.60, r * 0.1, r * 0.92, r * 0.90, r * 1.12);
      f.addColorStop(0, 'rgba(255,250,235,0.30)');
      f.addColorStop(0.35, 'rgba(255,250,235,0.02)');
      f.addColorStop(0.62, 'rgba(8,4,30,0.18)');
      f.addColorStop(1, 'rgba(8,4,30,0.78)');
      c.fillStyle = f;
      c.fillRect(0, 0, LIT, LIT);
      f = c.createRadialGradient(r * 0.60, r * 0.50, 0, r * 0.60, r * 0.50, r * 0.24);
      f.addColorStop(0, 'rgba(255,255,255,0.95)');
      f.addColorStop(0.45, 'rgba(255,255,255,0.55)');
      f.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = f;
      c.save();
      c.translate(r * 0.6, r * 0.5);
      c.rotate(-0.7);
      c.scale(1.25, 0.62);
      c.translate(-r * 0.6, -r * 0.5);
      c.fillRect(0, 0, LIT, LIT);
      c.restore();
      c.strokeStyle = 'rgba(150,200,255,0.55)'; // light off the board, on the dark side
      c.lineWidth = r * 0.045;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(r, r, r * 0.83, 0.25, 1.3);
      c.stroke();
    }
    const shade = sheet(96, 96);
    {
      const c = shade.getContext('2d');
      const f = c.createRadialGradient(48, 48, 20, 48, 48, 48);
      f.addColorStop(0, 'rgba(2,3,18,0.62)');
      f.addColorStop(1, 'rgba(2,3,18,0)');
      c.fillStyle = f;
      c.fillRect(0, 0, 96, 96);
    }
    const bench = sheet(8, 8);

    function rock(o) {
      const px = view.ratio * view.scale;
      const size = Math.max(8, Math.ceil(o.r * 2.24 * px));
      if (bench.width < size) bench.width = bench.height = size;
      const c = bench.getContext('2d');
      const n = pic.rocks.height;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, size, size);
      c.translate(size / 2, size / 2);
      c.rotate(o.rot);
      c.drawImage(pic.rocks, print(o) * n, 0, n, n, -size / 2, -size / 2, size, size);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.drawImage(light, size * 0.03, size * 0.03, size * 0.94, size * 0.94);
      const w = size / px;
      G.wrapped(o.x, o.y, o.r * 1.1, (x, y) => {
        g.drawImage(shade, x - w * 0.5 + o.r * 0.16, y - w * 0.5 + o.r * 0.26, w, w);
        g.drawImage(bench, 0, 0, size, size, x - w / 2, y - w / 2, w, w);
      });
    }

    // ---------------------------------------------------------------- the board
    function buildBoard() {
      const s = view.ratio * view.scale;
      board = sheet(view.canvas.width, view.canvas.height);
      const c = board.getContext('2d');
      // What the board lies on: the toy box's red felt.
      const far = Math.max(board.width, board.height);
      const f = c.createRadialGradient(board.width / 2, board.height / 2, far * 0.1, board.width / 2, board.height / 2, far * 0.65);
      f.addColorStop(0, '#5c1712');
      f.addColorStop(1, '#240706');
      c.fillStyle = f;
      c.fillRect(0, 0, board.width, board.height);
      c.setTransform(s, 0, 0, s, view.ratio * view.offsetX, view.ratio * view.offsetY);
      const ring = (grow, r) => {
        c.beginPath();
        c.roundRect(-grow, -grow, W + grow * 2, H + grow * 2, r);
      };
      c.shadowColor = 'rgba(0,0,0,0.7)';
      c.shadowBlur = 26 * s;
      c.shadowOffsetY = 9 * s;
      ring(RIM, 12);
      const tinned = c.createLinearGradient(0, -RIM, 0, H + RIM);
      tinned.addColorStop(0, '#f8d675');
      tinned.addColorStop(0.5, '#dd9d2c');
      tinned.addColorStop(1, '#a96a14');
      c.fillStyle = tinned;
      c.fill();
      c.shadowColor = 'transparent';
      for (const [grow, wide, colour] of [[RIM - 1.6, 1.6, 'rgba(255,246,205,0.9)'], [RIM - 5, 3.4, '#b92317'], [RIM - 8.4, 1, 'rgba(80,30,4,0.7)'], [1.4, 2.8, '#6e4510']]) {
        ring(grow, Math.max(3, grow * 0.9));
        c.strokeStyle = colour;
        c.lineWidth = wide;
        c.stroke();
      }
      c.save();
      c.beginPath();
      c.rect(0, 0, W, H);
      c.clip();
      c.drawImage(pic.space, 0, 0, W, H);
      c.restore();
      const inner = c.createLinearGradient(0, 0, 0, 16);
      inner.addColorStop(0, 'rgba(0,0,10,0.6)');
      inner.addColorStop(1, 'rgba(0,0,10,0)');
      c.fillStyle = inner;
      c.fillRect(0, 0, W, 16);
    }

    // ---------------------------------------------------------------- toys
    function sparks(x, y, n, reach) {
      for (let i = 0; i < n; i++) {
        const q = random();
        const a = Math.PI + (random() - 0.5) * 0.7 * (1.2 - q);
        const d = 4 + q * reach;
        const r = 2.6 * (1 - q) + 0.7;
        g.fillStyle = q < 0.3 ? '#fff6cf' : q < 0.65 ? '#ffc83a' : '#ff6a1f';
        g.beginPath();
        g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r, 0, TAU);
        g.fill();
      }
    }

    function rocket(x, y, o) {
      const long = 50;
      const wide = long * (pic.rocket.height / pic.rocket.width);
      g.save();
      g.translate(x + 3.5, y + 6);
      g.rotate(o.angle);
      g.scale(1.5, 0.75);
      g.drawImage(shade, -17, -17, 34, 34);
      g.restore();
      g.save();
      g.translate(x, y);
      g.rotate(o.angle);
      if (o.thrusting) sparks(-17, 0, 16, 24);
      g.drawImage(pic.rocket, -long * 0.5, -wide / 2, long, wide);
      g.translate(-2, 0);
      g.rotate(wound);
      g.drawImage(pic.key, -7.5, -7.5, 15, 15);
      g.restore();
    }

    function saucer(o) {
      const size = o.r * 3.0;
      const h = size * (pic.saucer.height / pic.saucer.width);
      g.drawImage(shade, o.x - size * 0.45 + 4, o.y - size * 0.3 + 9, size * 0.95, size * 0.75);
      g.save();
      g.translate(o.x, o.y);
      g.rotate(Math.sin(G.time * 5) * 0.09 + Math.sign(o.vx) * 0.06);
      g.drawImage(pic.saucer, -size / 2, -h / 2, size, h);
      g.restore();
    }

    function star(x, y, r, points, inner, turn) {
      g.beginPath();
      for (let i = 0; i < points * 2; i++) {
        const q = i % 2 ? r * inner : r;
        g.lineTo(x + Math.cos(turn + (i * Math.PI) / points) * q, y + Math.sin(turn + (i * Math.PI) / points) * q);
      }
      g.closePath();
      g.fill();
    }

    /** What flies out of a broken toy: cogs, springs, screws and curls of painted tin. */
    function bit(p) {
      const n = Math.abs(Math.floor(p.vx * 13.7 + p.vy * 3.1)); // each has its own shape, and keeps it
      const fade = Math.min(1, p.life * 2.4);
      if (p.kind === 'fire') {
        g.globalAlpha = fade;
        g.fillStyle = n % 2 ? '#ffc83a' : '#ff6a1f';
        g.fillRect(p.x - 1.4, p.y - 1.4, 2.8, 2.8);
        return;
      }
      if (p.kind === 'jump') {
        g.globalAlpha = fade;
        g.fillStyle = n % 2 ? '#fff3c4' : '#7fe0d8';
        star(p.x, p.y, 6, 4, 0.25, p.life * 5);
        return;
      }
      g.save();
      g.globalAlpha = Math.min(1, p.life * 4);
      g.translate(p.x, p.y);
      g.rotate(p.life * (n % 2 ? 9 : -7) + n);
      const shape = n % 4;
      if (shape === 0) {
        const r = 3.4 + (n % 3);
        g.fillStyle = '#e2a63c';
        star(0, 0, r * 1.25, 8, 0.76, 0);
        g.fillStyle = '#6b430f';
        g.beginPath();
        g.arc(0, 0, r * 0.36, 0, TAU);
        g.fill();
      } else if (shape === 1) {
        g.strokeStyle = '#d9dee2';
        g.lineWidth = 1.1;
        g.beginPath();
        for (let i = 0; i <= 8; i++) g.lineTo(-6 + i * 1.5, i % 2 ? 2.6 : -2.6);
        g.stroke();
      } else if (shape === 2) {
        g.fillStyle = '#c3cace';
        g.fillRect(-4, -0.8, 7, 1.6);
        g.fillRect(2.4, -2.2, 1.8, 4.4);
      } else {
        g.fillStyle = PAINT[n % PAINT.length];
        g.beginPath();
        g.moveTo(-5, 2);
        g.quadraticCurveTo(0, -5, 5, 1);
        g.quadraticCurveTo(0, -1.5, -5, 2);
        g.fill();
      }
      g.restore();
    }

    function banner({ text, left }) {
      const pop = Math.min(1, (1.6 - Math.min(1.6, left)) * 6 + 0.35);
      g.save();
      g.globalAlpha = Math.min(1, left * 3);
      g.translate(W / 2, H * 0.28);
      g.rotate(-0.05);
      g.scale(pop, pop);
      g.font = '46px "Tin", "Arial Black", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const wide = g.measureText(text).width;
      g.fillStyle = '#b92317';
      g.save();
      g.scale(wide / 130, 1);
      star(0, 0, 118, 18, 0.80, 0.1);
      g.fillStyle = '#ffc83a';
      star(0, 0, 105, 18, 0.80, 0.1);
      g.restore();
      g.fillStyle = '#1a2a63';
      g.fillText(text, 3, 5);
      g.lineJoin = 'round';
      g.lineWidth = 7;
      g.strokeStyle = '#1a2a63';
      g.strokeText(text, 0, 1);
      g.fillStyle = '#fff3d2';
      g.fillText(text, 0, 1);
      g.restore();
    }

    // ---------------------------------------------------------------- the frame
    function draw(dt = 0) {
      const now = [view.canvas.width, view.canvas.height, view.scale, view.offsetX, view.offsetY].join();
      if (boardFor !== now) {
        boardFor = now;
        buildBoard();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(board, 0, 0);
      const s = view.ratio * view.scale;
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX, view.ratio * view.offsetY);
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      if (G.shake > 0) g.translate((random() - 0.5) * 14 * G.shake, (random() - 0.5) * 14 * G.shake);

      for (const p of G.particles) if (p.kind === 'fire') bit(p);
      g.globalAlpha = 1;
      for (const o of G.rocks) rock(o);
      if (G.saucer) saucer(G.saucer);

      for (const [list, core, tail] of [[G.bullets, '#fff6cf', '#ffb52e'], [G.enemyBullets, '#ffd9d0', '#ff3a24']]) {
        g.lineCap = 'round';
        for (const b of list) {
          const k = 13 / Math.hypot(b.vx, b.vy);
          g.strokeStyle = tail;
          g.lineWidth = 3.4;
          g.beginPath();
          g.moveTo(b.x, b.y);
          g.lineTo(b.x - b.vx * k, b.y - b.vy * k);
          g.stroke();
          g.fillStyle = core;
          star(b.x, b.y, 5.6, 4, 0.36, G.time * 14);
        }
      }

      const { ship } = G;
      if (ship) {
        wound += Math.max(0, Math.min(0.05, G.time - last)) * (ship.thrusting ? 16 : 2.2);
        g.globalAlpha = ship.invulnerable > 0 && Math.floor(ship.invulnerable * 8) % 2 ? 0.28 : 1;
        G.wrapped(ship.x, ship.y, 26, (x, y) => rocket(x, y, ship));
        g.globalAlpha = 1;
      }
      last = G.time;
      for (const p of G.particles) if (p.kind !== 'fire') bit(p);
      g.globalAlpha = 1;
      if (G.banner) banner(G.banner);
      g.restore();
    }

    return { margin: RIM + 3, draw };
  };
})(WorkGames.spaceRocks);
