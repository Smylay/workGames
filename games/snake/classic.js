// Snake, Classic look: how the game looked before Jade Temple. Kept as it was; see jade.js for the
// look that is worked on. Reads the game through G and changes nothing in it.
WorkGames.snake = WorkGames.snake || {};
WorkGames.snake.classic = function classic(G) {
  'use strict';
  const { view, COLS, ROWS, CELL, W, H } = G;
  const centre = (p) => ({ x: p.x * CELL + CELL / 2, y: p.y * CELL + CELL / 2 });

  /** Points along the body for this frame: head and tail slide between cells for smooth motion. */
  function bodyPoints(alpha) {
    const points = G.snake.map(centre);
    const neck = points[1];
    const head = points[0];
    if (neck && Math.abs(head.x - neck.x) + Math.abs(head.y - neck.y) <= CELL) {
      points[0] = { x: neck.x + (head.x - neck.x) * alpha, y: neck.y + (head.y - neck.y) * alpha };
    } else if (neck) {
      // Wrapped through an edge: slide out past the edge instead of across the board.
      points[0] = { x: neck.x + G.dir[0] * CELL * alpha, y: neck.y + G.dir[1] * CELL * alpha };
    }
    if (G.previousTail) {
      const tail = points[points.length - 1];
      const from = centre(G.previousTail);
      if (Math.abs(tail.x - from.x) + Math.abs(tail.y - from.y) <= CELL) {
        points.push({ x: from.x + (tail.x - from.x) * alpha, y: from.y + (tail.y - from.y) * alpha });
      }
    }
    return points;
  }

  function drawBoard(g) {
    const bg = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, W * 0.7);
    bg.addColorStop(0, '#0f3b22');
    bg.addColorStop(1, '#03110a');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(63, 191, 116, 0.12)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 1; x < COLS; x++) {
      g.moveTo(x * CELL + 0.5, 0);
      g.lineTo(x * CELL + 0.5, H);
    }
    for (let y = 1; y < ROWS; y++) {
      g.moveTo(0, y * CELL + 0.5);
      g.lineTo(W, y * CELL + 0.5);
    }
    g.stroke();
    if (G.prefs.walls === 'on') {
      g.strokeStyle = 'rgba(61, 255, 143, 0.55)';
      g.lineWidth = 3;
      g.strokeRect(1.5, 1.5, W - 3, H - 3);
    }
  }

  function drawFood(g) {
    if (!G.food) return;
    const { x, y } = centre(G.food);
    const pulse = 1 + Math.sin(G.time * 6) * 0.06;
    g.save();
    g.shadowColor = '#ff3b5c';
    g.shadowBlur = 18;
    g.fillStyle = '#ff3b5c';
    g.beginPath();
    g.arc(x, y + 1, CELL * 0.36 * pulse, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.arc(x - 4, y - 3, 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3dff8f';
    g.beginPath();
    g.ellipse(x + 5, y - 11, 6, 3, -0.5, 0, Math.PI * 2);
    g.fill();
  }

  function tracePath(g, points) {
    g.beginPath();
    g.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > CELL * 1.5) g.moveTo(b.x, b.y);
      else g.lineTo(b.x, b.y);
    }
  }

  function drawSnake(g) {
    if (!G.snake.length) return;
    const moving = G.state === 'playing' && G.delay <= 0;
    const alpha = moving ? Math.min(1, G.acc / G.stepTime) : 1;
    const points = bodyPoints(alpha);
    const dead = G.state === 'dying' || G.state === 'over';
    const flash = G.state === 'dying' && Math.floor(G.dyingFor * 10) % 2 === 0;
    const color = dead ? (flash ? '#ffffff' : '#ff4d6d') : '#2ee87d';

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = color;
    g.shadowBlur = 16;
    g.strokeStyle = color;
    g.lineWidth = CELL * 0.78;
    tracePath(g, points);
    g.stroke();
    g.restore();

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = CELL * 0.18;
    g.translate(-3, -3);
    tracePath(g, points);
    g.stroke();
    g.restore();

    // Head with eyes looking where we're going.
    const head = points[0];
    g.fillStyle = dead ? color : '#7dffb3';
    g.beginPath();
    g.arc(head.x, head.y, CELL * 0.46, 0, Math.PI * 2);
    g.fill();
    const [dx, dy] = G.dir;
    const side = { x: -dy, y: dx };
    g.fillStyle = '#04130b';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(head.x + dx * 5 + side.x * 6 * s, head.y + dy * 5 + side.y * 6 * s, 3.6, 0, Math.PI * 2);
      g.fill();
    }
  }

  function draw() {
    const g = view.ctx;
    view.begin();
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    drawBoard(g);
    drawFood(g);
    drawSnake(g);
    g.restore();
  }

  return { margin: 0, draw, on() {} };
};
