// Paddle Ball: keep the ball in play and get it past your opponent.
WorkGames.registerGame('paddle-ball', {
  mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;

    const W = 960;
    const H = 540;
    const WALL = 14;
    const PADDLE_W = 14;
    const PADDLE_H = 92;
    const PADDLE_X = [44, W - 44 - PADDLE_W];
    const PADDLE_SPEED = 620;
    const BALL = 14;
    const START_SPEED = 430;
    const MAX_SPEED = 1150;
    const SPEED_UP = 1.06;
    const MAX_BOUNCE = (60 * Math.PI) / 180;
    const SERVE_DELAY = 1.1;
    // wakeAt: how far across (0..1) the ball must be before the computer starts to track it.
    const LEVELS = {
      easy: { speed: 300, error: 70, reaction: 0.22, wakeAt: 0.62, label: 'Easy' },
      normal: { speed: 420, error: 42, reaction: 0.12, wakeAt: 0.5, label: 'Normal' },
      hard: { speed: 540, error: 26, reaction: 0.06, wakeAt: 0.4, label: 'Hard' },
    };
    const COLORS = { bg1: '#0f3277', bg2: '#030a1c', line: 'rgba(255,255,255,0.35)', paddle: '#e8f1ff', ball: '#ffd166', glow: '#ffd166' };
    const DIGITS = {
      0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
      3: ['###', '..#', '###', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
      6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
      9: ['###', '#.#', '###', '..#', '###'],
    };

    let prefs = { mode: 'cpu', level: 'normal', target: '7', ...storage.get('prefs', {}) };
    let state = 'menu'; // menu | serve | play | paused | over
    let pausedFrom = 'play';
    let paddles = [H / 2, H / 2]; // centre y
    let score = [0, 0];
    let ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, speed: START_SPEED };
    let serveTimer = 0;
    let serveTo = 0; // side that receives the serve
    let trail = [];
    let sparks = [];
    let shake = 0;
    let flash = [0, 0];
    let ai = { target: H / 2, think: 0, locked: false };
    let rally = 0;
    let longestRally = 0;
    let mouseY = null;

    const view = kit.viewport(root, signal, { width: W, height: H, background: '#02060f' });
    const g = view.ctx;
    const overlay = kit.overlay(root);
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'play' || state === 'serve') pause();
        else if (state === 'paused') resume();
      }
    });
    kit.onHide(signal, () => (state === 'play' || state === 'serve') && pause());

    // Mouse / touch moves the left paddle when playing the computer.
    const track = (event) => {
      if (prefs.mode !== 'cpu') return;
      mouseY = view.toWorld(event.clientX, event.clientY).y;
    };
    view.canvas.addEventListener('pointermove', track, { signal });
    view.canvas.addEventListener('pointerdown', track, { signal });

    // ---------------------------------------------------------------- game flow
    function serve(toSide) {
      serveTo = toSide;
      ball = { x: W / 2 - BALL / 2, y: H / 2 - BALL / 2, vx: 0, vy: 0, speed: START_SPEED };
      trail = [];
      serveTimer = SERVE_DELAY;
      state = 'serve';
      rally = 0;
    }

    function launch() {
      const angle = (Math.random() * 0.8 - 0.4) * MAX_BOUNCE;
      const dir = serveTo === 0 ? -1 : 1;
      ball.vx = Math.cos(angle) * ball.speed * dir;
      ball.vy = Math.sin(angle) * ball.speed;
      state = 'play';
    }

    function start(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      score = [0, 0];
      paddles = [H / 2, H / 2];
      longestRally = 0;
      overlay.hide();
      serve(Math.random() < 0.5 ? 0 : 1);
    }

    function point(winner) {
      score[winner] += 1;
      flash[winner] = 0.6;
      shake = 0.35;
      longestRally = Math.max(longestRally, rally);
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 80 + Math.random() * 260;
        sparks.push({ x: ball.x + BALL / 2, y: ball.y + BALL / 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6 });
      }
      if (score[winner] >= Number(prefs.target)) return finish(winner);
      serve(1 - winner); // the side that conceded receives
    }

    function finish(winner) {
      state = 'over';
      const cpu = prefs.mode === 'cpu';
      let kicker = winner === 0 ? 'Left player wins' : 'Right player wins';
      if (cpu) {
        kicker = winner === 0 ? 'You win!' : 'The computer wins';
        if (winner === 0) storage.set(`wins:${prefs.level}`, storage.get(`wins:${prefs.level}`, 0) + 1);
      }
      const wins = cpu ? storage.get(`wins:${prefs.level}`, 0) : null;
      overlay.show({
        kicker,
        title: `${score[0]} – ${score[1]}`,
        stats: [['Longest rally', longestRally], ...(cpu ? [[`Wins vs ${LEVELS[prefs.level].label}`, wins]] : [])],
        options: menuOptions(),
        buttons: [
          { label: 'Play again', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function pause() {
      pausedFrom = state;
      state = 'paused';
      overlay.show({
        title: 'Paused',
        stats: [['Score', `${score[0]} – ${score[1]}`]],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => start() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function resume() {
      state = pausedFrom;
      overlay.hide();
    }

    function menuOptions() {
      return [
        { id: 'mode', label: 'Opponent', value: prefs.mode, choices: [{ value: 'cpu', label: 'Computer' }, { value: '2p', label: '2 Players' }] },
        { id: 'level', label: 'Computer', value: prefs.level, choices: Object.entries(LEVELS).map(([value, l]) => ({ value, label: l.label })) },
        { id: 'target', label: 'First to', value: prefs.target, choices: ['5', '7', '11'].map((v) => ({ value: v, label: v })) },
      ];
    }

    function showStart() {
      state = 'menu';
      overlay.show({
        title: 'Paddle Ball',
        text: 'Left paddle: W / S (or the mouse against the computer). Right paddle in 2-player: ↑ / ↓. Where the ball hits your paddle sets its angle.',
        options: menuOptions(),
        buttons: [
          { label: 'Play', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ---------------------------------------------------------------- simulation
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const clampPaddle = (y) => clamp(y, WALL + PADDLE_H / 2, H - WALL - PADDLE_H / 2);

    /** Where the ball will cross x = targetX, bouncing off the walls. */
    function predictY(targetX) {
      if (ball.vx === 0) return H / 2;
      let x = ball.x + BALL / 2;
      let y = ball.y + BALL / 2;
      let vx = ball.vx;
      let vy = ball.vy;
      const top = WALL + BALL / 2;
      const bottom = H - WALL - BALL / 2;
      for (let guard = 0; guard < 8; guard++) {
        const t = (targetX - x) / vx;
        if (t < 0) return H / 2;
        const yAt = y + vy * t;
        if (yAt >= top && yAt <= bottom) return yAt;
        const tw = vy > 0 ? (bottom - y) / vy : (top - y) / vy;
        x += vx * tw;
        y += vy * tw;
        vy = -vy;
      }
      return y;
    }

    function movePaddles(dt) {
      const up0 = keys.isDown('KeyW') || (prefs.mode === 'cpu' && keys.isDown('ArrowUp'));
      const down0 = keys.isDown('KeyS') || (prefs.mode === 'cpu' && keys.isDown('ArrowDown'));
      if (up0 || down0) {
        mouseY = null;
        paddles[0] += ((down0 ? 1 : 0) - (up0 ? 1 : 0)) * PADDLE_SPEED * dt;
      } else if (mouseY != null) {
        paddles[0] += clamp(mouseY - paddles[0], -PADDLE_SPEED * 1.6 * dt, PADDLE_SPEED * 1.6 * dt);
      }
      paddles[0] = clampPaddle(paddles[0]);

      if (prefs.mode === '2p') {
        const up1 = keys.isDown('ArrowUp');
        const down1 = keys.isDown('ArrowDown');
        paddles[1] = clampPaddle(paddles[1] + ((down1 ? 1 : 0) - (up1 ? 1 : 0)) * PADDLE_SPEED * dt);
      } else {
        // Computer: re-aim every so often with some error, drift to centre when the ball leaves.
        const level = LEVELS[prefs.level];
        ai.think -= dt;
        if (ai.think <= 0) {
          ai.think = level.reaction;
          if (ball.vx > 0 && state === 'play' && ball.x > W * level.wakeAt) {
            // Fast, steep shots are harder to read.
            const steep = Math.abs(ball.vy) / Math.max(1, ball.speed);
            const err = (Math.random() * 2 - 1) * level.error * (0.5 + ball.speed / MAX_SPEED) * (1 + steep);
            if (!ai.locked) {
              ai.locked = true;
              ai.target = predictY(PADDLE_X[1]) + err;
            }
          } else {
            ai.locked = false;
            if (ball.vx <= 0 || state !== 'play') ai.target = H / 2 + (ball.y - H / 2) * 0.25;
          }
        }
        paddles[1] = clampPaddle(paddles[1] + clamp(ai.target - paddles[1], -level.speed * dt, level.speed * dt));
      }
    }

    function hitPaddle(side) {
      const py = paddles[side];
      const offset = clamp((ball.y + BALL / 2 - py) / (PADDLE_H / 2), -1, 1);
      const angle = offset * MAX_BOUNCE;
      ball.speed = Math.min(MAX_SPEED, ball.speed * SPEED_UP);
      const dir = side === 0 ? 1 : -1;
      ball.vx = Math.cos(angle) * ball.speed * dir;
      ball.vy = Math.sin(angle) * ball.speed;
      ball.x = side === 0 ? PADDLE_X[0] + PADDLE_W : PADDLE_X[1] - BALL;
      flash[side] = 0.15;
      rally += 1;
      for (let i = 0; i < 8; i++) {
        const a = (Math.random() - 0.5) * 1.6 + (side === 0 ? 0 : Math.PI);
        sparks.push({ x: ball.x + BALL / 2, y: ball.y + BALL / 2, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, life: 0.3 });
      }
    }

    function stepBall(dt) {
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y < WALL) {
        ball.y = WALL;
        ball.vy = Math.abs(ball.vy);
      } else if (ball.y + BALL > H - WALL) {
        ball.y = H - WALL - BALL;
        ball.vy = -Math.abs(ball.vy);
      }
      for (const side of [0, 1]) {
        const px = PADDLE_X[side];
        const py = paddles[side] - PADDLE_H / 2;
        const moving = side === 0 ? ball.vx < 0 : ball.vx > 0;
        if (moving && ball.x < px + PADDLE_W && ball.x + BALL > px && ball.y + BALL > py && ball.y < py + PADDLE_H) hitPaddle(side);
      }
      if (ball.x + BALL < 0) point(1);
      else if (ball.x > W) point(0);
    }

    function update(dt) {
      for (const s of sparks) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
      }
      sparks = sparks.filter((s) => s.life > 0);
      flash = flash.map((f) => Math.max(0, f - dt));
      shake = Math.max(0, shake - dt);
      if (state === 'serve') {
        movePaddles(dt);
        serveTimer -= dt;
        if (serveTimer <= 0) launch();
        return;
      }
      if (state !== 'play') return;
      movePaddles(dt);
      // Small sub-steps so a fast ball can't pass through a paddle.
      const steps = Math.ceil(dt / (1 / 240));
      for (let i = 0; i < steps && state === 'play'; i++) stepBall(dt / steps);
      trail.push({ x: ball.x, y: ball.y });
      if (trail.length > 12) trail.shift();
    }

    // ---------------------------------------------------------------- drawing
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
      const ox = shake > 0 ? (Math.random() - 0.5) * 10 * shake : 0;
      const oy = shake > 0 ? (Math.random() - 0.5) * 10 * shake : 0;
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
      drawNumber(score[0], W / 2 - 60, 40, 12, 'right');
      drawNumber(score[1], W / 2 + 60, 40, 12, 'left');

      for (const side of [0, 1]) {
        g.save();
        g.shadowColor = '#bcd6ff';
        g.shadowBlur = 16 + flash[side] * 40;
        g.fillStyle = flash[side] > 0 ? '#ffffff' : COLORS.paddle;
        g.fillRect(PADDLE_X[side], paddles[side] - PADDLE_H / 2, PADDLE_W, PADDLE_H);
        g.restore();
      }

      if (state !== 'over' && state !== 'menu') {
        trail.forEach((p, i) => {
          g.fillStyle = `rgba(255, 209, 102, ${(i / trail.length) * 0.35})`;
          const s = BALL * (0.4 + (i / trail.length) * 0.6);
          g.fillRect(p.x + (BALL - s) / 2, p.y + (BALL - s) / 2, s, s);
        });
        const visible = state !== 'serve' || Math.floor(serveTimer * 6) % 2 === 0;
        if (visible) {
          g.save();
          g.shadowColor = COLORS.glow;
          g.shadowBlur = 22;
          g.fillStyle = COLORS.ball;
          g.fillRect(ball.x, ball.y, BALL, BALL);
          g.restore();
        }
      }
      for (const s of sparks) {
        g.fillStyle = `rgba(255, 220, 140, ${Math.min(1, s.life * 2)})`;
        g.fillRect(s.x - 2, s.y - 2, 4, 4);
      }
      if (prefs.mode === '2p' && state === 'serve' && score[0] + score[1] === 0) {
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.font = '700 16px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText('W / S', 120, H - 40);
        g.fillText('↑ / ↓', W - 120, H - 40);
      }
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    showStart();

    if (/[?&]debug\b/.test(location.search)) {
      window.__paddleBall = { get state() { return state; }, get score() { return score; }, get ball() { return ball; }, get paddles() { return paddles; } };
    }
    return () => {
      if (window.__paddleBall) delete window.__paddleBall;
    };
  },
});
