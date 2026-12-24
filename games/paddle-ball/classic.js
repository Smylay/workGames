// Paddle Ball, Classic look: how the game looked before Centre Court. Kept as it was; see court.js for
// the look that is worked on. Reads the game through G and changes nothing in it.
WorkGames.paddleBall = WorkGames.paddleBall || {};
WorkGames.paddleBall.classic = function classic(G) {
  'use strict';
  const { view, W, H, WALL, PADDLE_W, PADDLE_H, PADDLE_X, BALL } = G;
  const g = view.ctx;
  const COLORS = { bg1: '#0f3277', bg2: '#030a1c', line: 'rgba(255,255,255,0.35)', paddle: '#e8f1ff', ball: '#ffd166', glow: '#ffd166' };
  const DIGITS = {
    0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
    3: ['###', '..#', '###', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
    6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
    9: ['###', '#.#', '###', '..#', '###'],
  };

  function drawDigit(d, x, y, size) {
    DIGITS[d].forEach((row, r) => {
      [...row].forEach((c, col) => {
        if (c === '#') g.fillRect(x + col * size, y + r * size, size + 0.6, size + 0.6); // overlap hides seams
      });
    });
  }

  function drawNumber(n, x, y, size, align) {
    const s = String(n);
    const w = s.length * size * 4 - size;
    let cx = align === 'right' ? x - w : x;
    for (const ch of s) {
      drawDigit(ch, cx, y, size);
      cx += size * 4;
    }
  }

  function draw() {
    view.begin();
    const ox = G.shake > 0 ? (Math.random() - 0.5) * 10 * G.shake : 0;
    const oy = G.shake > 0 ? (Math.random() - 0.5) * 10 * G.shake : 0;
    g.save();
    g.translate(ox, oy);
    const bg = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, COLORS.bg1);
    bg.addColorStop(1, COLORS.bg2);
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(0, 0, W, WALL);
    g.fillRect(0, H - WALL, W, WALL);
    g.fillStyle = COLORS.line;
    for (let y = WALL + 10; y < H - WALL; y += 30) g.fillRect(W / 2 - 3, y, 6, 16);

    g.fillStyle = 'rgba(255,255,255,0.5)';
    drawNumber(G.score[0], W / 2 - 60, 40, 12, 'right');
    drawNumber(G.score[1], W / 2 + 60, 40, 12, 'left');

    for (const side of [0, 1]) {
      g.save();
      g.shadowColor = '#bcd6ff';
      g.shadowBlur = 16 + G.flash[side] * 40;
      g.fillStyle = G.flash[side] > 0 ? '#ffffff' : COLORS.paddle;
      g.fillRect(PADDLE_X[side], G.paddles[side] - PADDLE_H / 2, PADDLE_W, PADDLE_H);
      g.restore();
    }

    if (G.state !== 'over' && G.state !== 'menu') {
      G.trail.forEach((p, i) => {
        g.fillStyle = `rgba(255, 209, 102, ${(i / G.trail.length) * 0.35})`;
        const s = BALL * (0.4 + (i / G.trail.length) * 0.6);
        g.fillRect(p.x + (BALL - s) / 2, p.y + (BALL - s) / 2, s, s);
      });
      const visible = G.state !== 'serve' || Math.floor(G.serveTimer * 6) % 2 === 0;
      if (visible) {
        g.save();
        g.shadowColor = COLORS.glow;
        g.shadowBlur = 22;
        g.fillStyle = COLORS.ball;
        g.fillRect(G.ball.x, G.ball.y, BALL, BALL);
        g.restore();
      }
    }
    for (const s of G.sparks) {
      g.fillStyle = `rgba(255, 220, 140, ${Math.min(1, s.life * 2)})`;
      g.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    if (G.prefs.mode === '2p' && G.state === 'serve' && G.score[0] + G.score[1] === 0) {
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.font = '700 16px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText('W / S', 120, H - 40);
      g.fillText('↑ / ↓', W - 120, H - 40);
    }
    g.restore();
  }

  return { margin: 0, draw, on() {} };
};
