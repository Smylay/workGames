// Brick Breaker: bounce the ball off your paddle and clear every brick.
WorkGames.registerGame('brick-breaker', {
  mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;

    const W = 880;
    const H = 600;
    const WALL = 14;
    const COLS = 12;
    const BRICK_W = 64;
    const BRICK_H = 22;
    const GAP = 6;
    const TOP = 70;
    const LEFT = (W - (COLS * BRICK_W + (COLS - 1) * GAP)) / 2;
    const PADDLE_Y = 560;
    const PADDLE_H = 14;
    const PADDLE_W = 110;
    const WIDE_W = 170;
    const PADDLE_SPEED = 760;
    const BALL_R = 7;
    const BASE_SPEED = 400;
    const MAX_SPEED = 760;
    const MAX_ANGLE = (65 * Math.PI) / 180;
    const DROP_CHANCE = 0.13;
    const START_LIVES = 3;

    // Brick types: hit points, colour, points.
    const TYPES = {
      r: { hp: 1, color: '#ff4d6d', points: 50 },
      o: { hp: 1, color: '#ff9f43', points: 50 },
      y: { hp: 1, color: '#feca57', points: 50 },
      g: { hp: 1, color: '#1dd1a1', points: 50 },
      b: { hp: 1, color: '#48dbfb', points: 50 },
      p: { hp: 1, color: '#a29bfe', points: 50 },
      S: { hp: 2, color: '#c8d0da', points: 120 },
      G: { hp: 3, color: '#ffd166', points: 200 },
      X: { hp: Infinity, color: '#57606f', points: 0 },
    };
    const LEVELS = [
      ['rrrrrrrrrrrr', 'oooooooooooo', 'yyyyyyyyyyyy', 'gggggggggggg', 'bbbbbbbbbbbb'],
      ['.....pp.....', '....bbbb....', '...gggggg...', '..yyyyyyyy..', '.oooooooooo.', 'rrrrrrrrrrrr'],
      ['SSSSSSSSSSSS', 'r.r.r.r.r.r.', '.o.o.o.o.o.o', 'y.y.y.y.y.y.', '.g.g.g.g.g.g', 'bbbbbbbbbbbb'],
      ['GGGGGGGGGGGG', 'S..........S', 'S.pppppppp.S', 'S.bbbbbbbb.S', 'S..........S', 'XXXX....XXXX'],
      ['GrGrGrGrGrGr', 'oSoSoSoSoSoS', 'yGyGyGyGyGyG', 'gSgSgSgSgSgS', 'bbbbbbbbbbbb', 'pppppppppppp'],
      ['.....GG.....', '....SrrS....', '...SooooS...', '..SyyyyyyS..', '...SggggS...', '....SbbS....', '.....SS.....', 'X....XX....X'],
    ];
    const POWERS = {
      W: { color: '#4cc9f0', label: 'W', name: 'Wide paddle' },
      M: { color: '#f72585', label: 'M', name: 'Multi-ball' },
      S: { color: '#80ed99', label: 'S', name: 'Slow ball' },
      L: { color: '#ff4d4d', label: '♥', name: 'Extra life' },
    };

    // ---------------------------------------------------------------- state
    let state = 'menu'; // menu | ready | play | paused | over
    let pausedFrom = 'play';
    let level = 0;
    let loop = 0; // completed passes through all levels
    let score = 0;
    let lives = START_LIVES;
    let bricks = [];
    let balls = [];
    let drops = [];
    let particles = [];
    let paddleX = W / 2;
    let paddleW = PADDLE_W;
    let wideFor = 0;
    let slowFor = 0;
    let pointerX = null;
    let shake = 0;
    let bannerText = '';
    let bannerFor = 0;

    const view = kit.viewport(root, signal, { width: W, height: H, background: '#05030f' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score' },
      { id: 'lives', label: 'Lives', value: String(START_LIVES) },
      { id: 'level', label: 'Level', value: '1' },
      { id: 'best', label: 'Best' },
    ]);
    const overlay = kit.overlay(root);

    // ---------------------------------------------------------------- setup
    const baseSpeed = () => Math.min(MAX_SPEED - 80, BASE_SPEED + level * 12 + loop * 60);

    function buildLevel() {
      const layout = LEVELS[level % LEVELS.length];
      bricks = [];
      layout.forEach((row, r) => {
        [...row].forEach((ch, c) => {
          const type = TYPES[ch];
          if (!type) return;
          bricks.push({
            x: LEFT + c * (BRICK_W + GAP),
            y: TOP + r * (BRICK_H + GAP),
            w: BRICK_W,
            h: BRICK_H,
            type,
            hp: type.hp,
            hit: 0,
          });
        });
      });
    }

    function resetBall() {
      balls = [{ x: paddleX, y: PADDLE_Y - BALL_R - 1, vx: 0, vy: 0, stuck: true }];
      drops = [];
      wideFor = 0;
      slowFor = 0;
      paddleW = PADDLE_W;
      state = 'ready';
    }

    function startGame() {
      score = 0;
      lives = START_LIVES;
      level = 0;
      loop = 0;
      paddleX = W / 2;
      buildLevel();
      resetBall();
      overlay.hide();
      banner('Level 1');
      updateHud();
    }

    function launch() {
      if (state !== 'ready') return;
      const angle = (Math.random() - 0.5) * 0.6;
      const speed = baseSpeed();
      for (const b of balls) {
        b.stuck = false;
        b.vx = Math.sin(angle) * speed;
        b.vy = -Math.cos(angle) * speed;
      }
      state = 'play';
    }

    function banner(text, seconds = 1.6) {
      bannerText = text;
      bannerFor = seconds;
    }

    function updateHud() {
      hud.set('score', score);
      hud.set('lives', lives);
      hud.set('level', loop ? `${(level % LEVELS.length) + 1}+${loop}` : level + 1);
      hud.set('best', Math.max(score, storage.get('best', 0)));
    }

    // ---------------------------------------------------------------- input
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'play' || state === 'ready') pause();
        else if (state === 'paused') resume();
      } else if ((event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') && state === 'ready') launch();
    });
    view.canvas.addEventListener('pointermove', (e) => (pointerX = view.toWorld(e.clientX, e.clientY).x), { signal });
    view.canvas.addEventListener(
      'pointerdown',
      (e) => {
        pointerX = view.toWorld(e.clientX, e.clientY).x;
        launch();
      },
      { signal },
    );
    kit.onHide(signal, () => (state === 'play' || state === 'ready') && pause());

    // ---------------------------------------------------------------- simulation
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function movePaddle(dt) {
      const dir = (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      if (dir) {
        pointerX = null;
        paddleX += dir * PADDLE_SPEED * dt;
      } else if (pointerX != null) {
        paddleX += clamp(pointerX - paddleX, -PADDLE_SPEED * 2 * dt, PADDLE_SPEED * 2 * dt);
      }
      // Wide paddle grows and shrinks smoothly.
      const targetW = wideFor > 0 ? WIDE_W : PADDLE_W;
      paddleW += clamp(targetW - paddleW, -300 * dt, 300 * dt);
      paddleX = clamp(paddleX, WALL + paddleW / 2, W - WALL - paddleW / 2);
    }

    function setSpeed(b, speed) {
      const current = Math.hypot(b.vx, b.vy) || 1;
      b.vx *= speed / current;
      b.vy *= speed / current;
    }

    function hitBrick(brick, ball) {
      brick.hit = 0.15;
      if (brick.hp === Infinity) return;
      brick.hp -= 1;
      if (brick.hp > 0) return;
      brick.dead = true;
      score += brick.type.points * (1 + loop);
      shake = Math.min(0.25, shake + 0.06);
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 60 + Math.random() * 180;
        particles.push({ x: brick.x + brick.w / 2, y: brick.y + brick.h / 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, color: brick.type.color });
      }
      if (Math.random() < DROP_CHANCE) {
        const kinds = Object.keys(POWERS).filter((k) => k !== 'L' || Math.random() < 0.4);
        drops.push({ x: brick.x + brick.w / 2, y: brick.y + brick.h / 2, kind: kinds[kit.randInt(kinds.length)] });
      }
      const speed = Math.hypot(ball.vx, ball.vy);
      if (slowFor <= 0) setSpeed(ball, Math.min(MAX_SPEED, speed * 1.012));
    }

    function stepBall(b, dt) {
      if (b.stuck) {
        b.x = paddleX + (b.offset || 0);
        b.y = PADDLE_Y - BALL_R - 1;
        return;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      // Walls.
      if (b.x - BALL_R < WALL) {
        b.x = WALL + BALL_R;
        b.vx = Math.abs(b.vx);
      } else if (b.x + BALL_R > W - WALL) {
        b.x = W - WALL - BALL_R;
        b.vx = -Math.abs(b.vx);
      }
      if (b.y - BALL_R < WALL) {
        b.y = WALL + BALL_R;
        b.vy = Math.abs(b.vy);
      }
      // Paddle: angle depends on where it hits.
      const px = paddleX - paddleW / 2;
      if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H && b.x >= px - BALL_R && b.x <= px + paddleW + BALL_R) {
        const offset = clamp((b.x - paddleX) / (paddleW / 2), -1, 1);
        const speed = Math.hypot(b.vx, b.vy);
        const angle = offset * MAX_ANGLE;
        b.vx = Math.sin(angle) * speed;
        b.vy = -Math.cos(angle) * speed;
        b.y = PADDLE_Y - BALL_R;
      }
      // Bricks: resolve along the axis of least overlap.
      for (const brick of bricks) {
        if (brick.dead) continue;
        const nx = clamp(b.x, brick.x, brick.x + brick.w);
        const ny = clamp(b.y, brick.y, brick.y + brick.h);
        const dx = b.x - nx;
        const dy = b.y - ny;
        if (dx * dx + dy * dy > BALL_R * BALL_R) continue;
        const overlapX = Math.min(b.x + BALL_R - brick.x, brick.x + brick.w - (b.x - BALL_R));
        const overlapY = Math.min(b.y + BALL_R - brick.y, brick.y + brick.h - (b.y - BALL_R));
        if (overlapX < overlapY) {
          b.vx = b.x < brick.x + brick.w / 2 ? -Math.abs(b.vx) : Math.abs(b.vx);
          b.x += b.vx > 0 ? overlapX : -overlapX;
        } else {
          b.vy = b.y < brick.y + brick.h / 2 ? -Math.abs(b.vy) : Math.abs(b.vy);
          b.y += b.vy > 0 ? overlapY : -overlapY;
        }
        hitBrick(brick, b);
        break;
      }
      // Never let the ball settle into a near-horizontal path, or a perfectly vertical
      // one that can bounce up and down an empty column forever.
      const speed = Math.hypot(b.vx, b.vy);
      if (Math.abs(b.vy) < speed * 0.22) {
        b.vy = Math.sign(b.vy || -1) * speed * 0.22;
        setSpeed(b, speed);
      }
      if (Math.abs(b.vx) < speed * 0.06) {
        b.vx = (Math.random() < 0.5 ? -1 : 1) * speed * (0.06 + Math.random() * 0.08);
        setSpeed(b, speed);
      }
      if (b.y - BALL_R > H) b.lost = true;
    }

    function catchDrop(d) {
      const p = POWERS[d.kind];
      banner(p.name, 1);
      if (d.kind === 'W') wideFor = 15;
      else if (d.kind === 'S') {
        slowFor = 10;
        for (const b of balls) if (!b.stuck) setSpeed(b, baseSpeed() * 0.7);
      } else if (d.kind === 'L') {
        lives += 1;
      } else if (d.kind === 'M') {
        const source = balls.find((b) => !b.stuck) || balls[0];
        const speed = Math.hypot(source.vx, source.vy) || baseSpeed();
        for (const a of [-0.5, 0.5]) {
          balls.push({ x: source.x, y: source.y, vx: Math.sin(a) * speed, vy: -Math.cos(a) * speed, stuck: false });
        }
      }
      updateHud();
    }

    function update(dt) {
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 400 * dt;
        p.life -= dt;
      }
      particles = particles.filter((p) => p.life > 0);
      for (const b of bricks) b.hit = Math.max(0, b.hit - dt);
      shake = Math.max(0, shake - dt);
      if (bannerFor > 0) bannerFor -= dt;
      if (state !== 'play' && state !== 'ready') return;

      movePaddle(dt);
      if (wideFor > 0) wideFor -= dt;
      if (slowFor > 0) {
        slowFor -= dt;
        if (slowFor <= 0) for (const b of balls) if (!b.stuck) setSpeed(b, baseSpeed());
      }

      const steps = Math.ceil(dt / (1 / 240));
      for (let i = 0; i < steps; i++) for (const b of balls) stepBall(b, dt / steps);
      bricks = bricks.filter((b) => !b.dead);

      for (const d of drops) {
        d.y += 170 * dt;
        if (d.y + 10 >= PADDLE_Y && d.y - 10 <= PADDLE_Y + PADDLE_H && Math.abs(d.x - paddleX) <= paddleW / 2 + 14) {
          d.caught = true;
          catchDrop(d);
        }
      }
      drops = drops.filter((d) => !d.caught && d.y < H + 20);

      balls = balls.filter((b) => !b.lost);
      if (!balls.length) {
        lives -= 1;
        shake = 0.4;
        updateHud();
        if (lives <= 0) return gameOver();
        banner(lives === 1 ? 'Last ball!' : `${lives} balls left`);
        resetBall();
      }

      if (!bricks.some((b) => b.hp !== Infinity)) {
        level += 1;
        if (level % LEVELS.length === 0) loop += 1;
        score += 500 * (1 + loop);
        buildLevel();
        resetBall();
        banner(loop && level % LEVELS.length === 0 ? 'All levels cleared! Faster now…' : `Level ${(level % LEVELS.length) + 1}`, 2);
      }
      updateHud();
    }

    function gameOver() {
      state = 'over';
      const record = kit.best(storage, 'best', score);
      overlay.show({
        kicker: record.isNew && score > 0 ? 'New best!' : 'Game over',
        title: `${score} points`,
        stats: [
          ['Level', level + 1],
          ['Best', record.best],
        ],
        buttons: [
          { label: 'Play again', primary: true, onClick: startGame },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function pause() {
      pausedFrom = state;
      state = 'paused';
      overlay.show({
        title: 'Paused',
        stats: [['Score', score], ['Lives', lives]],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: startGame },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function resume() {
      state = pausedFrom;
      overlay.hide();
    }

    // ---------------------------------------------------------------- drawing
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
      if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);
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

      for (const brick of bricks) {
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

      for (const d of drops) {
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

      for (const p of particles) {
        g.globalAlpha = Math.max(0, p.life * 2);
        g.fillStyle = p.color;
        g.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
      g.globalAlpha = 1;

      g.save();
      g.shadowColor = '#4de1ff';
      g.shadowBlur = 18;
      g.fillStyle = wideFor > 0 && wideFor < 3 && Math.floor(wideFor * 6) % 2 ? '#a5f0ff' : '#4de1ff';
      roundRect(paddleX - paddleW / 2, PADDLE_Y, paddleW, PADDLE_H, 7);
      g.fill();
      g.restore();
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(paddleX - paddleW / 2 + 10, PADDLE_Y + 2, paddleW - 20, 3);

      for (const b of balls) {
        g.save();
        g.shadowColor = slowFor > 0 ? '#80ed99' : '#ffffff';
        g.shadowBlur = 16;
        g.fillStyle = slowFor > 0 ? '#c9ffd5' : '#ffffff';
        g.beginPath();
        g.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      if (state === 'ready') {
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.font = '700 16px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillText('Click or press Space to launch', W / 2, PADDLE_Y - 60);
      }
      if (bannerFor > 0) {
        g.globalAlpha = Math.min(1, bannerFor * 2);
        g.fillStyle = '#fff';
        g.font = '900 34px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillText(bannerText, W / 2, H * 0.62);
        g.globalAlpha = 1;
      }
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    buildLevel();
    resetBall();
    state = 'menu';
    updateHud();
    overlay.show({
      title: 'Brick Breaker',
      text: 'Move the paddle with the mouse or ← →, launch with a click or Space. Where the ball hits the paddle sets its angle. Catch falling capsules for power-ups.',
      buttons: [
        { label: 'Play', primary: true, onClick: startGame },
        { label: 'Menu', onClick: exit },
      ],
    });

    if (/[?&]debug\b/.test(location.search)) {
      window.__brickBreaker = {
        get state() { return state; },
        get balls() { return balls; },
        get bricks() { return bricks; },
        get drops() { return drops; },
        get paddleX() { return paddleX; },
        get lives() { return lives; },
        get level() { return level; },
        get score() { return score; },
        toScreen(x, y) {
          const r = view.canvas.getBoundingClientRect();
          return { x: r.left + view.offsetX + x * view.scale, y: r.top + view.offsetY + y * view.scale };
        },
      };
    }
    return () => {
      if (window.__brickBreaker) delete window.__brickBreaker;
    };
  },
});
