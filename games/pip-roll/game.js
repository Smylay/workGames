// Pip Roll: a physics platformer. Roll Pip through eight hand-made levels: climb on crates,
// stomp patrolling squares, ride moving platforms, bounce on springs and dodge spikes.
WorkGames.registerGame('pip-roll', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/pip-roll/style.css');

    // ================================================================ tuning
    const W = 960;
    const H = 540;
    const R = 22; // Pip's radius
    const GRAV = 1800;
    const JUMP_V = 820;
    const MAX_V = 430;
    const ACC_GROUND = 1500;
    const ACC_AIR = 900;
    const ROLL_DRAG = 2.2;
    const SPRING_V = 1250;
    const STOMP_V = 650;
    const COYOTE = 0.1;
    const JUMP_BUFFER = 0.12;
    const BOX = 70;
    const CRATE_V = 220; // fastest a crate can be pushed
    const DT = 1 / 120;

    // ================================================================ levels
    // islands: ground polylines (solid below); blocks/boxes/water: [x, y, w, h] (y = top);
    // enemies: [x1, x2, floorY]; spikes: [x, floorY, count]; movers: [x, y, w, h, dx, dy, seconds];
    // springs/checkpoints/goal: [x, floorY]; stars: [x, y].
    const LEVELS = [
      {
        name: 'Rolling Start',
        width: 3400,
        start: [120, 410],
        islands: [
          [[0, 440], [520, 440], [700, 390], [860, 390], [1040, 440], [1300, 440], [1300, 350], [1650, 350], [1650, 440], [2050, 440]],
          [[2230, 440], [2550, 440], [2750, 340], [2900, 340], [3100, 440], [3400, 440]],
        ],
        stars: [[780, 330], [1480, 270], [2140, 330]],
        checkpoints: [[1800, 440]],
        goal: [3290, 440],
        tip: 'Arrow keys or A/D to roll, Space / W / ↑ to jump. Hold jump for a higher jump.',
      },
      {
        name: 'Crate Climb',
        width: 3700,
        start: [120, 410],
        islands: [[[0, 440], [1500, 440], [1500, 220], [1760, 220], [1760, 440], [2600, 440], [2600, 210], [2900, 210], [2900, 440], [3700, 440]]],
        boxes: [[1150, 370], [2300, 370]],
        stars: [[1630, 150], [2050, 380], [3300, 330]],
        checkpoints: [[2100, 440]],
        goal: [3560, 440],
        tip: 'Walls too tall to jump? Push a crate up against them and climb.',
      },
      {
        name: 'Square Patrol',
        width: 3800,
        start: [120, 410],
        islands: [[[0, 440], [2500, 440]], [[2650, 440], [3800, 440]]],
        blocks: [[2000, 320, 360, 30]],
        enemies: [[600, 1000, 440], [1400, 1750, 440], [2000, 2360, 320], [2900, 3150, 440], [3200, 3450, 440]],
        stars: [[800, 300], [2180, 250], [2575, 330]],
        checkpoints: [[1900, 440]],
        goal: [3680, 440],
        tip: 'Land on the squares to squash them. Touch one from the side and you pop.',
      },
      {
        name: 'Spike Valley',
        width: 4000,
        start: [120, 410],
        islands: [[[0, 440], [2700, 440]], [[2900, 440], [4000, 440]]],
        blocks: [[1700, 240, 640, 30]],
        spikes: [[700, 440, 3], [1150, 440, 4], [1700, 440, 22], [3250, 440, 5]],
        springs: [[1580, 440]],
        stars: [[1215, 310], [1960, 170], [3320, 300]],
        checkpoints: [[2450, 440]],
        goal: [3860, 440],
        tip: 'Springs launch you high. Spikes are deadly from every side.',
      },
      {
        name: 'Floating Platforms',
        width: 3900,
        start: [120, 410],
        islands: [[[0, 440], [800, 440]], [[2240, 440], [2600, 440], [2800, 360], [3200, 360], [3400, 440], [3900, 440]]],
        water: [[800, 470, 1440, 130]],
        movers: [
          [880, 410, 180, 24, 300, 0, 4],
          [1420, 400, 180, 24, 280, 0, 3.6],
          [1960, 410, 170, 24, 110, 0, 3],
        ],
        stars: [[1060, 320], [1790, 300], [2500, 330]],
        checkpoints: [[2340, 440]],
        goal: [3760, 440],
        tip: 'Wait at the edge for a platform, then hop on. Platforms carry you with them.',
      },
      {
        name: 'Hill Country',
        width: 4000,
        start: [120, 410],
        islands: [
          [[0, 440], [400, 440], [700, 300], [900, 300], [1100, 440], [1400, 440], [1700, 250], [1820, 250], [2100, 400], [2170, 400]],
          [[2350, 440], [2550, 440], [2750, 330], [3000, 330], [3000, 440], [4000, 440]],
        ],
        boxes: [[3080, 370]],
        enemies: [[3250, 3650, 440]],
        stars: [[800, 230], [2260, 300], [2850, 250]],
        checkpoints: [[2450, 440]],
        goal: [3860, 440],
        tip: 'Roll down the hills to build speed for the big jump.',
      },
      {
        name: 'Fortress',
        width: 4100,
        start: [120, 410],
        islands: [[[0, 440], [4100, 440]]],
        blocks: [[700, 300, 200, 140], [1100, 250, 300, 190], [1800, 120, 120, 320], [3200, 330, 250, 110]],
        springs: [[1690, 440]],
        enemies: [[1110, 1390, 250], [2300, 2700, 440], [3210, 3440, 330]],
        spikes: [[2900, 440, 4]],
        stars: [[1250, 180], [1860, 80], [3330, 260]],
        checkpoints: [[2100, 440]],
        goal: [3950, 440],
        tip: 'Climb the battlements. Use the spring to reach the tower.',
      },
      {
        name: 'Home Run',
        width: 4700,
        start: [120, 410],
        islands: [
          [[0, 440], [1200, 440], [1200, 230], [1450, 230], [1450, 440], [1900, 440]],
          [[2400, 440], [3420, 440]],
          [[3420, 440], [4700, 440]],
        ],
        boxes: [[900, 370]],
        water: [[1900, 470, 500, 130]],
        movers: [[1960, 410, 160, 24, 220, 0, 3.5]],
        enemies: [[2500, 2850, 440]],
        spikes: [[2950, 440, 4], [3440, 440, 20]],
        springs: [[3300, 440]],
        blocks: [[3450, 200, 560, 30]],
        stars: [[1320, 150], [2150, 330], [3700, 130]],
        checkpoints: [[1700, 440], [3150, 440]],
        goal: [4500, 440],
        tip: 'Everything you’ve learned, all at once. Good luck!',
      },
    ];

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: W, height: H, background: '#7ec8ff', fit: 'height' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'level', label: 'Level', value: '1' },
      { id: 'stars', label: 'Stars', value: '0/3' },
      { id: 'time', label: 'Time', value: '0:00' },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ world
    let levelIndex = 0;
    let L = null; // current level data
    let world = null;
    let ball = null;
    let state = 'menu'; // menu | playing | paused | dead | won
    let time = 0;
    let deaths = 0;
    let respawn = null;
    let deadTimer = 0;
    let cam = { x: 0, y: 0 };
    let tipTimer = 0;
    let progress = storage.get('progress', { unlocked: 1, stars: {} });

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function rectEdges([x, y, w, hh]) {
      return [
        [x, y, x + w, y],
        [x + w, y, x + w, y + hh],
        [x + w, y + hh, x, y + hh],
        [x, y + hh, x, y],
      ];
    }

    function loadLevel(i) {
      levelIndex = i;
      L = LEVELS[i];
      const height = L.height || 600;
      const statics = [];
      for (const isl of L.islands) {
        const bottom = height + 400;
        statics.push([isl[0][0], bottom, isl[0][0], isl[0][1]]);
        for (let k = 0; k < isl.length - 1; k++) statics.push([isl[k][0], isl[k][1], isl[k + 1][0], isl[k + 1][1]]);
        const last = isl[isl.length - 1];
        statics.push([last[0], last[1], last[0], bottom]);
      }
      for (const b of L.blocks || []) statics.push(...rectEdges(b));
      world = {
        height,
        statics,
        boxes: [],
        enemies: [],
        movers: (L.movers || []).map(([x, y, w, hh, dx, dy, period]) => ({ x0: x, y0: y, x, y, w, h: hh, dx, dy, period, mx: 0, my: 0 })),
        springs: (L.springs || []).map(([x, y]) => ({ x, y, w: 56, h: 18, anim: 0 })),
        spikes: (L.spikes || []).map(([x, y, n]) => ({ x, y, w: n * 28, n })),
        water: (L.water || []).map(([x, y, w, hh]) => ({ x, y, w, h: hh })),
        stars: L.stars.map(([x, y]) => ({ x, y, got: false })),
        checkpoints: (L.checkpoints || []).map(([x, y]) => ({ x, y, on: false })),
        goal: { x: L.goal[0], y: L.goal[1] },
        t: 0,
      };
      resetDynamic();
      respawn = { x: L.start[0], y: L.start[1] };
      spawnBall();
      time = 0;
      deaths = 0;
      tipTimer = L.tip ? 6 : 0;
      cam.x = clamp(ball.x - view.width * 0.35, 0, Math.max(0, L.width - view.width));
      cam.y = clamp(ball.y - H * 0.6, 0, world.height - H);
      updateHud();
    }

    /** Crates and enemies go back to their starting places after a death. */
    function resetDynamic() {
      world.boxes = (L.boxes || []).map(([x, y]) => ({ x, y, w: BOX, h: BOX, vx: 0, vy: 0, push: 0 }));
      world.enemies = (L.enemies || []).map(([x1, x2, fy]) => ({ x: x1, y: fy - 40, w: 44, h: 40, x1, x2, dir: 1, speed: 70, dead: false, squash: 0 }));
    }

    function spawnBall() {
      ball = { x: respawn.x, y: respawn.y, vx: 0, vy: 0, angle: 0, grounded: 0, onMover: null, jumpBuffer: 0, jumpHeld: false, cut: false, look: 1, blink: 0, popped: 0 };
    }

    // ================================================================ input
    const keys = kit.keyboard(signal, (event) => {
      const k = event.code;
      if (k === 'Escape' || k === 'KeyP') {
        if (state === 'playing') pause();
        return;
      }
      if (overlay.visible) return;
      if (k === 'KeyR' && state === 'playing') return die('restart');
      if ((k === 'Space' || k === 'ArrowUp' || k === 'KeyW') && !event.repeat && ball) ball.jumpBuffer = JUMP_BUFFER;
    });
    kit.onHide(signal, () => state === 'playing' && pause());
    let bot = null; // debug autoplay sets { dir, jump }

    function controls() {
      if (bot) return { dir: bot.dir, jumpHeld: bot.jump };
      const dir = (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      return { dir, jumpHeld: keys.isDown('Space', 'ArrowUp', 'KeyW') };
    }

    // ================================================================ physics
    /** Push the ball out of segment a→b. Returns the contact normal or null. */
    function collideSeg(ax, ay, bx, by) {
      const ex = bx - ax;
      const ey = by - ay;
      const len2 = ex * ex + ey * ey || 1;
      const t = clamp(((ball.x - ax) * ex + (ball.y - ay) * ey) / len2, 0, 1);
      const dx = ball.x - (ax + ex * t);
      const dy = ball.y - (ay + ey * t);
      const d2 = dx * dx + dy * dy;
      if (d2 >= R * R || d2 === 0) return null;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      ball.x += nx * (R - d);
      ball.y += ny * (R - d);
      const vn = ball.vx * nx + ball.vy * ny;
      if (vn < 0) {
        ball.vx -= vn * nx * 1.05;
        ball.vy -= vn * ny * 1.05;
      }
      return [nx, ny];
    }

    function overlapsRect(x, y, r, rect) {
      const cx = clamp(x, rect.x, rect.x + rect.w);
      const cy = clamp(y, rect.y, rect.y + rect.h);
      return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
    }

    function surfaceY(isl, x) {
      let best = Infinity;
      for (let k = 0; k < isl.length - 1; k++) {
        const [ax, ay] = isl[k];
        const [bx, by] = isl[k + 1];
        if (Math.abs(bx - ax) < 0.5) {
          if (Math.abs(x - ax) < 0.5) best = Math.min(best, ay, by);
        } else if (x >= Math.min(ax, bx) && x <= Math.max(ax, bx)) best = Math.min(best, ay + ((by - ay) * (x - ax)) / (bx - ax));
      }
      return best;
    }
    const groundAt = (x) => Math.min(...L.islands.map((isl) => surfaceY(isl, x)));

    /** Solid rectangles (blocks, crates, movers, springs) other than `skip`. */
    function solidRects(skip) {
      const out = [];
      for (const [x, y, w, hh] of L.blocks || []) out.push({ x, y, w, h: hh });
      for (const b of world.boxes) if (b !== skip) out.push(b);
      for (const m of world.movers) if (m !== skip) out.push(m);
      return out;
    }
    const rectsOverlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

    function stepBoxes(dt) {
      for (const b of world.boxes) {
        b.vy = Math.min(b.vy + GRAV * dt, 1400);
        b.vx = b.push ? b.push * 0.92 : b.vx * Math.exp(-12 * dt);
        b.push = 0;
        // Horizontal.
        const ox = b.x;
        b.x += b.vx * dt;
        const blockedByGround = [b.x + 3, b.x + b.w - 3].some((x) => groundAt(x) < b.y + b.h - 8);
        if (blockedByGround || solidRects(b).some((r) => rectsOverlap(b, r)) || b.x < 0 || b.x + b.w > L.width) {
          b.x = ox;
          b.vx = 0;
        }
        // Vertical.
        const oy = b.y;
        b.y += b.vy * dt;
        const ground = Math.min(...[b.x + 3, b.x + b.w / 2, b.x + b.w - 3].map(groundAt));
        if (b.y + b.h > ground && oy + b.h <= ground + 10) {
          b.y = ground - b.h;
          b.vy = 0;
        }
        for (const r of solidRects(b)) {
          if (!rectsOverlap(b, r)) continue;
          if (oy + b.h <= r.y + 10) {
            b.y = r.y - b.h;
            b.vy = 0;
          } else if (oy >= r.y + r.h - 10) {
            b.y = r.y + r.h;
            b.vy = Math.max(0, b.vy);
          }
        }
      }
      world.boxes = world.boxes.filter((b) => b.y < world.height + 300);
    }

    function stepMovers() {
      for (const m of world.movers) {
        const f = (1 - Math.cos((2 * Math.PI * world.t) / m.period)) / 2;
        const nx = m.x0 + m.dx * f;
        const ny = m.y0 + m.dy * f;
        m.mx = nx - m.x;
        m.my = ny - m.y;
        m.x = nx;
        m.y = ny;
      }
    }

    function stepEnemies(dt) {
      for (const e of world.enemies) {
        if (e.dead) {
          e.squash += dt;
          continue;
        }
        e.x += e.dir * e.speed * dt;
        if (e.x < e.x1) (e.x = e.x1), (e.dir = 1);
        if (e.x + e.w > e.x2) (e.x = e.x2 - e.w), (e.dir = -1);
      }
    }

    function stepBall(dt) {
      const b = ball;
      const { dir, jumpHeld } = controls();
      // Ride a moving platform.
      if (b.onMover) {
        b.x += b.onMover.mx;
        b.y += b.onMover.my;
      }
      // Rolling and steering.
      const acc = b.grounded > 0 ? ACC_GROUND : ACC_AIR;
      if (dir && b.vx * dir < MAX_V) b.vx += dir * acc * dt;
      if (!dir && b.grounded > 0) b.vx *= Math.exp(-ROLL_DRAG * dt);
      if (dir) b.look = dir;
      b.vy += GRAV * dt;
      // Jumping (with coyote time, a buffer, and a shorter hop if you let go early).
      b.jumpBuffer = Math.max(0, b.jumpBuffer - dt);
      if (b.jumpBuffer > 0 && b.grounded > 0) {
        b.vy = -JUMP_V;
        b.grounded = 0;
        b.jumpBuffer = 0;
        b.cut = false;
        b.onMover = null;
      }
      if (!jumpHeld && b.vy < -200 && !b.cut) {
        b.vy *= 0.55;
        b.cut = true;
      }
      b.vy = Math.min(b.vy, 1500);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.x = clamp(b.x, R, L.width - R);

      // Collisions.
      let grounded = false;
      let onMover = null;
      const pushV = b.vx; // before collisions zero it
      const contact = (n, owner) => {
        if (!n) return;
        if (n[1] < -0.55) {
          grounded = true;
          if (owner && owner.period) onMover = owner;
        }
        // Pushing a crate: it moves with Pip, at most at a heavy-crate pace.
        if (owner && owner.push !== undefined && Math.abs(n[0]) > 0.6 && pushV * -n[0] > 0) {
          owner.push = clamp(pushV, -CRATE_V, CRATE_V);
          b.vx = owner.push;
        }
      };
      for (const [ax, ay, bx, by] of world.statics) contact(collideSeg(ax, ay, bx, by));
      for (const r of [...world.boxes, ...world.movers]) for (const [ax, ay, bx, by] of rectEdges([r.x, r.y, r.w, r.h])) contact(collideSeg(ax, ay, bx, by), r);
      b.grounded = grounded ? COYOTE : Math.max(0, b.grounded - dt);
      b.onMover = grounded ? onMover : null;
      b.angle += (b.vx * dt) / R;

      // Springs.
      for (const s of world.springs) {
        if (b.vy >= -50 && overlapsRect(b.x, b.y, R, { x: s.x + 6, y: s.y - s.h, w: s.w - 12, h: s.h })) {
          b.vy = -SPRING_V;
          b.grounded = 0;
          b.cut = true;
          s.anim = 0.3;
        }
      }

      // Hazards.
      for (const sp of world.spikes) if (overlapsRect(b.x, b.y, R - 4, { x: sp.x + 4, y: sp.y - 22, w: sp.w - 8, h: 22 })) return die('spikes');
      for (const wtr of world.water) if (b.x > wtr.x && b.x < wtr.x + wtr.w && b.y > wtr.y + 6) return die('water');
      if (b.y > world.height + 120) return die('fall');
      for (const e of world.enemies) {
        if (e.dead || !overlapsRect(b.x, b.y, R, e)) continue;
        if (b.vy > 40 && b.y < e.y + 6) {
          e.dead = true;
          b.vy = -STOMP_V;
          b.cut = !jumpHeld;
        } else return die('enemy');
      }

      // Pick-ups and progress.
      for (const s of world.stars) {
        if (!s.got && (b.x - s.x) ** 2 + (b.y - s.y) ** 2 < (R + 16) ** 2) {
          s.got = true;
          updateHud();
        }
      }
      for (const c of world.checkpoints) {
        if (!c.on && b.x > c.x - 10) {
          c.on = true;
          respawn = { x: c.x, y: c.y - R - 4 };
          toast('Checkpoint!');
        }
      }
      if (b.x > world.goal.x - 10 && Math.abs(b.y - (world.goal.y - 60)) < 120) win();
    }

    function step(dt) {
      if (state === 'dead') {
        deadTimer -= dt;
        if (deadTimer <= 0) {
          resetDynamic();
          spawnBall();
          state = 'playing';
        }
        return;
      }
      if (state !== 'playing') return;
      world.t += dt;
      time += dt;
      for (const s of world.springs) s.anim = Math.max(0, s.anim - dt);
      stepMovers();
      stepEnemies(dt);
      stepBoxes(dt);
      stepBall(dt);
    }

    function die(cause) {
      if (state !== 'playing') return;
      state = 'dead';
      deadTimer = cause === 'restart' ? 0.05 : 0.9;
      if (cause !== 'restart') deaths += 1;
      ball.popped = 0.001;
      if (cause !== 'restart') toast({ spikes: 'Ouch! Spikes.', water: 'Splash!', fall: 'Whoops!', enemy: 'Squashed!' }[cause]);
    }

    function win() {
      if (state !== 'playing') return;
      state = 'won';
      const got = world.stars.filter((s) => s.got).length;
      const prevStars = progress.stars[levelIndex] || 0;
      progress.stars[levelIndex] = Math.max(prevStars, got);
      progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, levelIndex + 2));
      storage.set('progress', progress);
      const bestKey = `time:${levelIndex}`;
      const { best, isNew } = kit.best(storage, bestKey, Math.round(time * 10) / 10, { lowerIsBetter: true });
      const last = levelIndex === LEVELS.length - 1;
      overlay.show({
        kicker: last ? 'You finished every level!' : 'Level complete',
        title: L.name,
        content: h('div', { class: 'pr-stars' }, [0, 1, 2].map((i) => h('span', { class: i < got ? 'is-on' : '' }, '★'))),
        stats: [
          ['Time', `${time.toFixed(1)} s${isNew ? ' ★' : ''}`],
          ['Best', `${best.toFixed(1)} s`],
          ['Deaths', String(deaths)],
        ],
        buttons: [
          ...(last ? [] : [{ label: 'Next level', primary: true, onClick: () => startLevel(levelIndex + 1) }]),
          { label: 'Replay', primary: last, onClick: () => startLevel(levelIndex) },
          { label: 'Levels', onClick: showLevels },
        ],
      });
    }

    // ================================================================ HUD & overlays
    let toastText = '';
    let toastTimer = 0;
    function toast(text) {
      toastText = text;
      toastTimer = 1.4;
    }

    function updateHud() {
      hud.set('level', `${levelIndex + 1}`);
      hud.set('stars', `${world ? world.stars.filter((s) => s.got).length : 0}/3`);
      hud.set('time', kit.formatTime(time));
    }

    function startLevel(i) {
      loadLevel(i);
      overlay.hide();
      state = 'playing';
    }

    function showLevels() {
      state = 'menu';
      const grid = h(
        'div',
        { class: 'pr-levels' },
        LEVELS.map((lv, i) => {
          const open = i < progress.unlocked;
          const stars = progress.stars[i] || 0;
          return h(
            'button',
            { class: 'pr-level', type: 'button', disabled: !open, onclick: () => startLevel(i) },
            h('span', { class: 'pr-level__num' }, i + 1),
            h('span', { class: 'pr-level__name' }, lv.name),
            h('span', { class: 'pr-level__stars' }, open ? [0, 1, 2].map((k) => h('i', { class: k < stars ? 'is-on' : '' }, '★')) : 'Locked'),
          );
        }),
      );
      overlay.show({
        title: 'Pip Roll',
        text: 'Roll Pip to the flag. Grab the three stars on the way if you can.',
        content: grid,
        buttons: [
          { label: progress.unlocked > 1 ? `Play level ${Math.min(progress.unlocked, LEVELS.length)}` : 'Play', primary: true, onClick: () => startLevel(Math.min(progress.unlocked, LEVELS.length) - 1) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function pause() {
      state = 'paused';
      overlay.show({
        title: 'Paused',
        text: 'R restarts from the last checkpoint.',
        buttons: [
          { label: 'Resume', primary: true, onClick: () => ((state = 'playing'), overlay.hide()) },
          { label: 'Restart level', onClick: () => startLevel(levelIndex) },
          { label: 'Levels', onClick: showLevels },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ drawing
    const clouds = Array.from({ length: 10 }, (_, i) => ({ x: i * 420 + Math.random() * 200, y: 40 + Math.random() * 140, s: 0.6 + Math.random() * 0.8 }));

    function drawBackground() {
      const vw = view.width;
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#5bb6ff');
      sky.addColorStop(1, '#d7f0ff');
      g.fillStyle = sky;
      g.fillRect(0, 0, vw, H);
      g.fillStyle = 'rgba(255, 240, 180, 0.9)';
      g.beginPath();
      g.arc(vw - 140, 90, 46, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.9)';
      for (const c of clouds) {
        const x = ((((c.x - cam.x * 0.2) % 4200) + 4200) % 4200) - 200;
        if (x > vw + 200) continue;
        const y = c.y - cam.y * 0.1;
        for (const [dx, dy, rx, ry] of [[0, 0, 60, 22], [40, -14, 42, 22], [-36, -6, 34, 18]]) {
          g.beginPath();
          g.ellipse(x + dx * c.s, y + dy * c.s, rx * c.s, ry * c.s, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      for (const [factor, color, amp, base] of [[0.25, '#9fd4a8', 60, 330], [0.5, '#7cc48b', 45, 380]]) {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= vw + 20; x += 20) {
          const wx = x + cam.x * factor;
          g.lineTo(x, base - cam.y * factor * 0.5 - Math.sin(wx / 180) * amp - Math.sin(wx / 71) * amp * 0.3);
        }
        g.lineTo(vw, H);
        g.closePath();
        g.fill();
      }
    }

    function drawIslands() {
      for (const isl of L.islands) {
        g.beginPath();
        g.moveTo(isl[0][0], world.height + 400);
        for (const [x, y] of isl) g.lineTo(x, y);
        g.lineTo(isl[isl.length - 1][0], world.height + 400);
        g.closePath();
        g.fillStyle = '#8b5a33';
        g.fill();
        // Dirt speckles via a clipped pattern of dots.
        g.save();
        g.clip();
        g.fillStyle = 'rgba(0,0,0,0.12)';
        const x0 = Math.max(isl[0][0], cam.x - 20);
        const x1 = Math.min(isl[isl.length - 1][0], cam.x + view.width + 20);
        for (let x = Math.floor(x0 / 40) * 40; x < x1; x += 40) {
          for (let y = 220; y < world.height + 40; y += 36) {
            g.beginPath();
            g.arc(x + ((y * 7) % 30), y + ((x * 3) % 17), 4, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.restore();
        // Grass on top (not on vertical walls).
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = '#3fae49';
        g.lineWidth = 14;
        g.beginPath();
        for (let k = 0; k < isl.length - 1; k++) {
          const [ax, ay] = isl[k];
          const [bx, by] = isl[k + 1];
          if (Math.abs(bx - ax) < 1) continue;
          g.moveTo(ax, ay + 4);
          g.lineTo(bx, by + 4);
        }
        g.stroke();
        g.strokeStyle = '#6fd46f';
        g.lineWidth = 5;
        g.stroke();
      }
    }

    function drawRectStone(x, y, w, hh) {
      g.fillStyle = '#9aa1ab';
      g.fillRect(x, y, w, hh);
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 2;
      for (let yy = y + 24; yy < y + hh; yy += 24) {
        g.beginPath();
        g.moveTo(x, yy);
        g.lineTo(x + w, yy);
        g.stroke();
      }
      for (let yy = y, row = 0; yy < y + hh; yy += 24, row++) {
        for (let xx = x + (row % 2 ? 20 : 40); xx < x + w; xx += 40) {
          g.beginPath();
          g.moveTo(xx, yy);
          g.lineTo(xx, Math.min(y + hh, yy + 24));
          g.stroke();
        }
      }
      g.fillStyle = '#c3c9d1';
      g.fillRect(x, y, w, 5);
      g.strokeStyle = '#5c636d';
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, w - 2, hh - 2);
    }

    function drawThings() {
      for (const b of L.blocks || []) drawRectStone(b[0], b[1], b[2], b[3]);
      for (const w2 of world.water) {
        g.fillStyle = 'rgba(40, 140, 230, 0.75)';
        g.beginPath();
        g.moveTo(w2.x, w2.y + w2.h + 200);
        for (let x = w2.x; x <= w2.x + w2.w; x += 16) g.lineTo(x, w2.y + Math.sin(x / 30 + world.t * 3) * 4);
        g.lineTo(w2.x + w2.w, w2.y + w2.h + 200);
        g.closePath();
        g.fill();
      }
      for (const sp of world.spikes) {
        g.fillStyle = '#cfd4da';
        g.strokeStyle = '#6c757d';
        g.lineWidth = 2;
        for (let k = 0; k < sp.n; k++) {
          const x = sp.x + k * 28;
          g.beginPath();
          g.moveTo(x, sp.y);
          g.lineTo(x + 14, sp.y - 26);
          g.lineTo(x + 28, sp.y);
          g.closePath();
          g.fill();
          g.stroke();
        }
      }
      for (const s of world.springs) {
        const squash = s.anim > 0 ? 6 : 0;
        g.fillStyle = '#495057';
        g.fillRect(s.x, s.y - 6, s.w, 6);
        g.strokeStyle = '#adb5bd';
        g.lineWidth = 3;
        g.beginPath();
        for (let k = 0; k <= 4; k++) g.lineTo(s.x + 10 + (k % 2) * 36, s.y - 6 - k * (2.5 - squash / 10));
        g.stroke();
        g.fillStyle = '#e03131';
        g.fillRect(s.x - 2, s.y - s.h - 2 + squash, s.w + 4, 8);
      }
      for (const m of world.movers) {
        g.fillStyle = '#6c757d';
        g.fillRect(m.x, m.y, m.w, m.h);
        g.fillStyle = '#ced4da';
        g.fillRect(m.x, m.y, m.w, 5);
        g.fillStyle = '#343a40';
        for (let x = m.x + 12; x < m.x + m.w; x += 30) {
          g.beginPath();
          g.arc(x, m.y + m.h / 2 + 2, 3, 0, Math.PI * 2);
          g.fill();
        }
      }
      for (const b of world.boxes) {
        g.fillStyle = '#c7873f';
        g.fillRect(b.x, b.y, b.w, b.h);
        g.strokeStyle = '#7a4b1c';
        g.lineWidth = 4;
        g.strokeRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
        g.beginPath();
        g.moveTo(b.x + 6, b.y + 6);
        g.lineTo(b.x + b.w - 6, b.y + b.h - 6);
        g.moveTo(b.x + b.w - 6, b.y + 6);
        g.lineTo(b.x + 6, b.y + b.h - 6);
        g.stroke();
      }
      for (const e of world.enemies) {
        if (e.dead && e.squash > 0.6) continue;
        const sq = e.dead ? Math.min(1, e.squash * 5) : 0;
        const hh = e.h * (1 - sq * 0.75);
        const y = e.y + e.h - hh;
        g.fillStyle = '#7048e8';
        g.fillRect(e.x, y, e.w, hh);
        g.fillStyle = '#5f3dc4';
        g.fillRect(e.x, y + hh - 6, e.w, 6);
        if (!e.dead) {
          const look = clamp((ball.x - (e.x + e.w / 2)) / 200, -1, 1) * 3;
          for (const ex of [e.x + 13, e.x + 31]) {
            g.fillStyle = '#fff';
            g.beginPath();
            g.arc(ex, y + 15, 6, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#000';
            g.beginPath();
            g.arc(ex + look, y + 16, 3, 0, Math.PI * 2);
            g.fill();
          }
          g.strokeStyle = '#000';
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(e.x + 6, y + 6);
          g.lineTo(e.x + 19, y + 10);
          g.moveTo(e.x + e.w - 6, y + 6);
          g.lineTo(e.x + e.w - 19, y + 10);
          g.stroke();
        }
      }
      for (const s of world.stars) {
        if (s.got) continue;
        drawStar(s.x, s.y + Math.sin(world.t * 3 + s.x) * 4, 16, world.t * 1.5);
      }
      for (const c of world.checkpoints) {
        g.fillStyle = '#495057';
        g.fillRect(c.x - 2, c.y - 90, 4, 90);
        g.fillStyle = c.on ? '#40c057' : '#adb5bd';
        g.beginPath();
        g.moveTo(c.x + 2, c.y - 90);
        g.lineTo(c.x + 40, c.y - 78);
        g.lineTo(c.x + 2, c.y - 66);
        g.closePath();
        g.fill();
      }
      const gl = world.goal;
      g.fillStyle = '#343a40';
      g.fillRect(gl.x - 3, gl.y - 150, 6, 150);
      g.fillStyle = '#ffd43b';
      g.beginPath();
      g.arc(gl.x, gl.y - 152, 7, 0, Math.PI * 2);
      g.fill();
      const wave = Math.sin(world.t * 5) * 5;
      g.fillStyle = '#e03131';
      g.beginPath();
      g.moveTo(gl.x + 3, gl.y - 145);
      g.quadraticCurveTo(gl.x + 40, gl.y - 140 + wave, gl.x + 75, gl.y - 128);
      g.quadraticCurveTo(gl.x + 40, gl.y - 116 - wave, gl.x + 3, gl.y - 105);
      g.closePath();
      g.fill();
    }

    function drawStar(x, y, r, rot) {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = '#ffd43b';
      g.strokeStyle = '#f08c00';
      g.lineWidth = 2;
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? r * 0.45 : r;
        const a = (k * Math.PI) / 5 - Math.PI / 2;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }

    function drawBall() {
      const b = ball;
      if (state === 'dead' && b.popped) {
        // A little burst of bits.
        const t = 0.9 - deadTimer;
        g.fillStyle = '#20c997';
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          g.beginPath();
          g.arc(b.x + Math.cos(a) * t * 160, b.y + Math.sin(a) * t * 160 + t * t * 300, 5 * (1 - t), 0, Math.PI * 2);
          g.fill();
        }
        return;
      }
      g.save();
      g.translate(b.x, b.y);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      g.ellipse(0, R - 2, R * 0.9, 5, 0, 0, Math.PI * 2);
      g.fill();
      const grad = g.createRadialGradient(-7, -9, 3, 0, 0, R);
      grad.addColorStop(0, '#9ff5d8');
      grad.addColorStop(0.5, '#20c997');
      grad.addColorStop(1, '#0c8a68');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, R, 0, Math.PI * 2);
      g.fill();
      // Rolling stripe.
      g.save();
      g.rotate(b.angle);
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, R * 0.68, -0.5, 0.5);
      g.stroke();
      g.restore();
      // Eyes look where Pip is going.
      b.blink = (b.blink + 1 / 60) % 4;
      const open = b.blink < 3.85 ? 1 : 0.15;
      const ex = b.look * 5;
      for (const dx of [-6, 6]) {
        g.fillStyle = '#fff';
        g.beginPath();
        g.ellipse(dx + ex, -5, 5, 6 * open, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#212529';
        g.beginPath();
        g.ellipse(dx + ex + b.look * 1.5, -4, 2.6, 3.2 * open, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    function draw() {
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, view.width, H);
      g.clip();
      drawBackground();
      if (L) {
        g.save();
        g.translate(-Math.round(cam.x), -Math.round(cam.y));
        drawIslands();
        drawThings();
        drawBall();
        g.restore();
        if (toastTimer > 0) {
          g.globalAlpha = Math.min(1, toastTimer * 3);
          g.fillStyle = 'rgba(0,0,0,0.45)';
          g.font = '900 26px Arial, sans-serif';
          const tw = g.measureText(toastText).width;
          g.fillRect(view.width / 2 - tw / 2 - 16, 70, tw + 32, 44);
          g.fillStyle = '#fff';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(toastText, view.width / 2, 93);
          g.globalAlpha = 1;
        }
        if (tipTimer > 0 && state === 'playing') {
          g.globalAlpha = Math.min(1, tipTimer);
          g.font = '700 17px Arial, sans-serif';
          const tw = g.measureText(L.tip).width;
          g.fillStyle = 'rgba(0,0,0,0.5)';
          g.fillRect(view.width / 2 - tw / 2 - 14, H - 54, tw + 28, 36);
          g.fillStyle = '#fff';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(L.tip, view.width / 2, H - 36);
          g.globalAlpha = 1;
        }
      }
      g.restore();
    }

    function updateCamera(dt) {
      if (!L || !ball) return;
      const tx = clamp(ball.x - view.width * 0.38 + ball.vx * 0.25, 0, Math.max(0, L.width - view.width));
      const ty = clamp(ball.y - H * 0.58, -200, world.height - H);
      cam.x += (tx - cam.x) * Math.min(1, dt * 5);
      cam.y += (ty - cam.y) * Math.min(1, dt * 4);
    }

    let acc = 0;
    let hudTimer = 0;
    kit.loop(signal, (dt) => {
      acc = Math.min(acc + dt, 0.1);
      while (acc >= DT) {
        step(DT);
        acc -= DT;
      }
      if (toastTimer > 0) toastTimer -= dt;
      if (tipTimer > 0 && state === 'playing') tipTimer -= dt;
      hudTimer -= dt;
      if (hudTimer <= 0 && state === 'playing') {
        hudTimer = 0.25;
        updateHud();
      }
      updateCamera(dt);
      draw();
    }).start();

    showLevels();

    // ================================================================ debug
    if (/[?&]debug\b/.test(location.search)) {
      /** Is this world point inside anything solid? */
      function solidAt(x, y) {
        if (y > groundAt(x) + 2) return true;
        return solidRects(null).some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
      }
      /** A simple player: run right, jump over trouble, wait for platforms. */
      function botThink() {
        const b = ball;
        const out = { dir: 1, jump: false };
        const grounded = b.grounded > 0;
        const feet = b.y + R;
        const ahead = b.x + R + 14;
        const wallAhead = solidAt(ahead, b.y - 4) || solidAt(ahead, b.y + 10);
        const groundAhead = [6, 40, 90].some((dy) => solidAt(b.x + R + 16, feet + dy));
        const enemyAhead = world.enemies.some((e) => !e.dead && e.x - b.x > -10 && e.x - b.x < 150 && Math.abs(e.y + e.h - feet) < 50);
        const spikesAhead = world.spikes.some((s) => s.x - b.x > -R && s.x - b.x < 75 && Math.abs(s.y - feet) < 40);
        // Crates: push them until they stop moving, then climb.
        const crate = world.boxes.find((c) => c.x > b.x && c.x - (b.x + R) < 18 && c.y < feet - 4 && c.y + c.h > b.y - R);
        const crateStuck = crate && (solidAt(crate.x + crate.w + 6, crate.y + crate.h - 10) || groundAt(crate.x + crate.w + 6) < crate.y + crate.h - 8);
        let jump = (wallAhead && (!crate || crateStuck)) || enemyAhead || spikesAhead;
        if (!groundAhead && grounded) {
          // A gap: is there something to land on within reach?
          const target = (x0, x1, top) => x1 > b.x + 50 && x0 < b.x + 330 && top > feet - 150 && top < feet + 160;
          const landing =
            L.islands.some((isl) => target(isl[0][0], isl[isl.length - 1][0], surfaceY(isl, Math.max(isl[0][0] + 5, b.x + 120)))) ||
            solidRects(null).some((r) => target(r.x, r.x + r.w, r.y));
          if (landing) jump = true;
          else {
            out.dir = b.vx > 20 ? -1 : 0; // wait at the edge
          }
        }
        if (jump && grounded) b.jumpBuffer = JUMP_BUFFER;
        out.jump = b.vy < 0; // hold jump while rising for full height
        return out;
      }
      window.__pipRoll = {
        LEVELS,
        get state() {
          return state;
        },
        get ball() {
          return ball;
        },
        get world() {
          return world;
        },
        startLevel,
        trace(i, seconds, every = 0.25) {
          startLevel(i);
          const out = [];
          let t = 0;
          let next = 0;
          while (t < seconds && state !== 'won') {
            bot = state === 'playing' ? botThink() : { dir: 0, jump: false };
            step(DT);
            t += DT;
            if (t >= next) {
              next += every;
              out.push(`${t.toFixed(2)} ${state} x${Math.round(ball.x)} y${Math.round(ball.y)} vx${Math.round(ball.vx)} vy${Math.round(ball.vy)} g${ball.grounded > 0 ? 1 : 0} boxes ${world.boxes.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`).join(' ')}`);
            }
          }
          bot = null;
          return out;
        },
        /** Play a level with the bot for up to `seconds` of game time. */
        autoplay(i, seconds = 120) {
          startLevel(i);
          let t = 0;
          let maxX = 0;
          while (t < seconds && state !== 'won') {
            bot = state === 'playing' ? botThink() : { dir: 0, jump: false };
            step(DT);
            t += DT;
            maxX = Math.max(maxX, ball.x);
          }
          bot = null;
          return { level: i, won: state === 'won', time: Math.round(time * 10) / 10, deaths, maxX: Math.round(maxX), stars: world.stars.filter((s) => s.got).length, at: [Math.round(ball.x), Math.round(ball.y)] };
        },
      };
    }

    return () => {
      if (window.__pipRoll) delete window.__pipRoll;
      storage.set('progress', progress);
    };
  },
});
