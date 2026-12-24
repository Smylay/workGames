// Brick Breaker, Classic look: neon bricks on a violet grid, the way the game looked before Cathedral.
// It reads the game through G and changes nothing in it.
WorkGames.brickBreaker = WorkGames.brickBreaker || {};
WorkGames.brickBreaker.classic = function classic(G) {
  'use strict';
  const { view, W, H, WALL, PADDLE_Y, PADDLE_H, BALL_R, POWERS } = G;
  const g = view.ctx;

  function roundRect(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function draw() {
    view.begin();
    g.save();
    if (G.shake > 0) g.translate((Math.random() - 0.5) * 12 * G.shake, (Math.random() - 0.5) * 12 * G.shake);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#22104d');
    bg.addColorStop(1, '#07031a');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(143,123,255,0.1)';
    g.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    g.fillStyle = '#3a2a6e';
    g.fillRect(0, 0, W, WALL);
    g.fillRect(0, 0, WALL, H);
    g.fillRect(W - WALL, 0, WALL, H);

    for (const brick of G.bricks) {
      const t = brick.type;
      g.save();
      if (t.hp !== Infinity) {
        g.shadowColor = t.color;
        g.shadowBlur = brick.hit > 0 ? 20 : 8;
      }
      g.fillStyle = brick.hit > 0 ? '#ffffff' : t.color;
      roundRect(brick.x, brick.y, brick.w, brick.h, 4);
      g.fill();
      g.restore();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(brick.x + 4, brick.y + 3, brick.w - 8, 4);
      if (t.hp === Infinity) {
        g.strokeStyle = 'rgba(0,0,0,0.35)';
        g.lineWidth = 2;
        for (const k of [0.25, 0.5, 0.75]) {
          g.beginPath();
          g.arc(brick.x + brick.w * k, brick.y + brick.h / 2, 2, 0, Math.PI * 2);
          g.stroke();
        }
      } else if (t.hp > 1 && brick.hp < t.hp) {
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(brick.x + brick.w * 0.3, brick.y + 2);
        g.lineTo(brick.x + brick.w * 0.42, brick.y + brick.h * 0.55);
        g.lineTo(brick.x + brick.w * 0.35, brick.y + brick.h - 2);
        if (brick.hp === 1) {
          g.moveTo(brick.x + brick.w * 0.68, brick.y + 2);
          g.lineTo(brick.x + brick.w * 0.6, brick.y + brick.h - 3);
        }
        g.stroke();
      }
    }

    for (const d of G.drops) {
      const p = POWERS[d.kind];
      g.save();
      g.shadowColor = p.color;
      g.shadowBlur = 14;
      g.fillStyle = p.color;
      roundRect(d.x - 18, d.y - 9, 36, 18, 9);
      g.fill();
      g.restore();
      g.fillStyle = '#0b0620';
      g.font = '900 13px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(p.label, d.x, d.y + 1);
    }

    for (const p of G.particles) {
      g.globalAlpha = Math.max(0, p.life * 2);
      g.fillStyle = p.color;
      g.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    g.globalAlpha = 1;

    g.save();
    g.shadowColor = '#4de1ff';
    g.shadowBlur = 18;
    g.fillStyle = G.wideFor > 0 && G.wideFor < 3 && Math.floor(G.wideFor * 6) % 2 ? '#a5f0ff' : '#4de1ff';
    roundRect(G.paddleX - G.paddleW / 2, PADDLE_Y, G.paddleW, PADDLE_H, 7);
    g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(G.paddleX - G.paddleW / 2 + 10, PADDLE_Y + 2, G.paddleW - 20, 3);

    for (const b of G.balls) {
      g.save();
      g.shadowColor = G.slowFor > 0 ? '#80ed99' : '#ffffff';
      g.shadowBlur = 16;
      g.fillStyle = G.slowFor > 0 ? '#c9ffd5' : '#ffffff';
      g.beginPath();
      g.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    if (G.state === 'ready') {
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.font = '700 16px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText('Click or press Space to launch', W / 2, PADDLE_Y - 60);
    }
    if (G.banner) {
      g.globalAlpha = Math.min(1, G.banner.left * 2);
      g.fillStyle = '#fff';
      g.font = '900 34px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText(G.banner.text, W / 2, H * 0.62);
      g.globalAlpha = 1;
    }
    g.restore();
  }

  return { margin: 0, draw, on() {} };
};
