// Space Rocks: fly a small ship through a field of drifting rocks. Shoot big rocks into
// smaller ones, dodge the saucers, survive the waves.
WorkGames.registerGame('space-rocks', {
  mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;

    const W = 960;
    const H = 540;
    const SHIP_R = 13;
    const TURN = 4.6; // rad/s
    const THRUST = 330; // px/s²
    const DRAG = 0.55; // velocity kept per second (exponential)
    const MAX_SPEED = 430;
    const BULLET_SPEED = 620;
    const BULLET_LIFE = 0.95;
    const FIRE_DELAY = 0.17;
    const MAX_BULLETS = 6;
    const SIZES = {
      3: { r: 46, points: 20, speed: [30, 70] },
      2: { r: 25, points: 50, speed: [55, 110] },
      1: { r: 13, points: 100, speed: [80, 150] },
    };
    const START_LIVES = 3;
    const EXTRA_LIFE_EVERY = 10000;
    const RESPAWN_DELAY = 1.3;
    const INVULNERABLE = 2.6;
    const SAUCER_EVERY = [22, 34]; // seconds, random within range

    // ---------------------------------------------------------------- state
    let state = 'menu'; // menu | play | paused | over
    let ship = null;
    let rocks = [];
    let bullets = [];
    let enemyBullets = [];
    let particles = [];
    let saucer = null;
    let saucerTimer = 0;
    let score = 0;
    let lives = START_LIVES;
    let nextLifeAt = EXTRA_LIFE_EVERY;
    let wave = 0;
    let waveDelay = 0;
    let fireCd = 0;
    let respawnIn = 0;
    let shake = 0;
    let bannerText = '';
    let bannerFor = 0;
    let time = 0;
    let overIn = 0;

    const view = kit.viewport(root, signal, { width: W, height: H, background: '#020108' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score' },
      { id: 'wave', label: 'Wave', value: '1' },
      { id: 'lives', label: 'Ships', value: String(START_LIVES) },
      { id: 'best', label: 'Best' },
    ]);
    const overlay = kit.overlay(root);

    // Background stars, generated once.
    const stars = Array.from({ length: 140 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 0.4 + Math.random() * 1.3, a: 0.3 + Math.random() * 0.7, tw: Math.random() * 6 }));

    // ---------------------------------------------------------------- helpers
    const rand = (a, b) => a + Math.random() * (b - a);
    const wrap = (o) => {
      o.x = (o.x + W) % W;
      o.y = (o.y + H) % H;
    };
    const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

    function makeRock(size, x, y, speedBoost = 1) {
      const [lo, hi] = SIZES[size].speed;
      const a = Math.random() * Math.PI * 2;
      const s = rand(lo, hi) * speedBoost;
      const n = 9 + Math.floor(Math.random() * 4);
      const shape = Array.from({ length: n }, (_, i) => {
        const ang = (i / n) * Math.PI * 2;
        const rr = SIZES[size].r * rand(0.72, 1.1);
        return [Math.cos(ang) * rr, Math.sin(ang) * rr];
      });
      return { size, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: SIZES[size].r, rot: Math.random() * 6, spin: rand(-1, 1), shape };
    }

    function spawnShip() {
      ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, angle: -Math.PI / 2, invulnerable: INVULNERABLE, thrusting: false };
    }

    function nextWave() {
      wave += 1;
      const count = Math.min(11, 3 + wave);
      const boost = 1 + (wave - 1) * 0.07;
      rocks = [];
      for (let i = 0; i < count; i++) {
        // Spawn away from the ship.
        let x;
        let y;
        do {
          x = Math.random() * W;
          y = Math.random() * H;
        } while (ship && Math.hypot(x - ship.x, y - ship.y) < 180);
        rocks.push(makeRock(3, x, y, boost));
      }
      saucerTimer = rand(...SAUCER_EVERY);
      banner(`Wave ${wave}`);
      updateHud();
    }

    function banner(text, seconds = 1.6) {
      bannerText = text;
      bannerFor = seconds;
    }

    function explode(x, y, color, count = 16, speed = 160) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = rand(0.3, 1) * speed;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), color });
      }
    }

    function addScore(points) {
      score += points;
      if (score >= nextLifeAt) {
        lives += 1;
        nextLifeAt += EXTRA_LIFE_EVERY;
        banner('Extra ship!', 1.2);
      }
      updateHud();
    }

    function updateHud() {
      hud.set('score', score);
      hud.set('wave', Math.max(1, wave));
      hud.set('lives', lives);
      hud.set('best', Math.max(score, storage.get('best', 0)));
    }

    // ---------------------------------------------------------------- game flow
    function start() {
      overIn = 0;
      score = 0;
      lives = START_LIVES;
      nextLifeAt = EXTRA_LIFE_EVERY;
      wave = 0;
      bullets = [];
      enemyBullets = [];
      particles = [];
      saucer = null;
      spawnShip();
      nextWave();
      state = 'play';
      overlay.hide();
    }

    function shipHit() {
      if (!ship || ship.invulnerable > 0) return;
      explode(ship.x, ship.y, '#ffffff', 30, 220);
      explode(ship.x, ship.y, '#ff9f1c', 20, 140);
      shake = 0.5;
      ship = null;
      lives -= 1;
      updateHud();
      if (lives <= 0) {
        overIn = 1.2; // let the explosion play out first
        return;
      }
      respawnIn = RESPAWN_DELAY;
    }

    function gameOver() {
      state = 'over';
      const record = kit.best(storage, 'best', score);
      overlay.show({
        kicker: record.isNew && score > 0 ? 'New best!' : 'Game over',
        title: `${score} points`,
        stats: [
          ['Wave', wave],
          ['Best', record.best],
        ],
        buttons: [
          { label: 'Play again', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function pause() {
      state = 'paused';
      overlay.show({
        title: 'Paused',
        stats: [['Score', score], ['Wave', wave]],
        buttons: [
          { label: 'Resume', primary: true, onClick: () => { state = 'play'; overlay.hide(); } },
          { label: 'Restart', onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ---------------------------------------------------------------- input
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'play') pause();
        else if (state === 'paused') {
          state = 'play';
          overlay.hide();
        }
      } else if (event.code === 'KeyH' && !event.repeat && state === 'play') hyperspace();
    });
    kit.onHide(signal, () => state === 'play' && pause());

    function hyperspace() {
      if (!ship) return;
      explode(ship.x, ship.y, '#7cf6ff', 12, 90);
      ship.x = rand(40, W - 40);
      ship.y = rand(40, H - 40);
      ship.vx = ship.vy = 0;
      // Small risk: arriving inside a rock destroys the ship.
      if (rocks.some((r) => Math.hypot(r.x - ship.x, r.y - ship.y) < r.r + SHIP_R)) {
        ship.invulnerable = 0;
        shipHit();
      } else explode(ship.x, ship.y, '#7cf6ff', 12, 90);
    }

    // ---------------------------------------------------------------- update
    function updateShip(dt) {
      if (!ship) {
        if (lives > 0 && respawnIn > 0) {
          respawnIn -= dt;
          const clear = rocks.every((r) => Math.hypot(r.x - W / 2, r.y - H / 2) > r.r + 70);
          if (respawnIn <= 0 && clear) spawnShip();
          else if (respawnIn <= 0) respawnIn = 0.05;
        }
        return;
      }
      const turn = (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      ship.angle += turn * TURN * dt;
      ship.thrusting = keys.isDown('ArrowUp', 'KeyW');
      if (ship.thrusting) {
        ship.vx += Math.cos(ship.angle) * THRUST * dt;
        ship.vy += Math.sin(ship.angle) * THRUST * dt;
        if (Math.random() < 0.6) {
          const back = ship.angle + Math.PI + rand(-0.3, 0.3);
          particles.push({ x: ship.x - Math.cos(ship.angle) * 10, y: ship.y - Math.sin(ship.angle) * 10, vx: Math.cos(back) * 120 + ship.vx, vy: Math.sin(back) * 120 + ship.vy, life: 0.25, color: '#ff9f1c' });
        }
      }
      const keep = Math.pow(DRAG, dt);
      ship.vx *= keep;
      ship.vy *= keep;
      const speed = Math.hypot(ship.vx, ship.vy);
      if (speed > MAX_SPEED) {
        ship.vx *= MAX_SPEED / speed;
        ship.vy *= MAX_SPEED / speed;
      }
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;
      wrap(ship);
      ship.invulnerable = Math.max(0, ship.invulnerable - dt);

      fireCd -= dt;
      if (keys.isDown('Space') && fireCd <= 0 && bullets.length < MAX_BULLETS) {
        fireCd = FIRE_DELAY;
        bullets.push({
          x: ship.x + Math.cos(ship.angle) * SHIP_R,
          y: ship.y + Math.sin(ship.angle) * SHIP_R,
          vx: Math.cos(ship.angle) * BULLET_SPEED + ship.vx,
          vy: Math.sin(ship.angle) * BULLET_SPEED + ship.vy,
          life: BULLET_LIFE,
        });
      }
    }

    function updateSaucer(dt) {
      if (!saucer) {
        if (wave < 2 || !ship) return;
        saucerTimer -= dt;
        if (saucerTimer > 0) return;
        saucerTimer = rand(...SAUCER_EVERY);
        const small = score > 8000 && Math.random() < 0.5;
        const fromLeft = Math.random() < 0.5;
        saucer = {
          x: fromLeft ? -30 : W + 30,
          y: rand(60, H - 60),
          vx: (fromLeft ? 1 : -1) * (small ? 150 : 110),
          baseY: 0,
          t: 0,
          r: small ? 11 : 18,
          small,
          fireCd: 1.2,
        };
        saucer.baseY = saucer.y;
        return;
      }
      saucer.t += dt;
      saucer.x += saucer.vx * dt;
      saucer.y = (saucer.baseY + Math.sin(saucer.t * 1.6) * 60 + H) % H;
      if (saucer.x < -60 || saucer.x > W + 60) {
        saucer = null;
        return;
      }
      saucer.fireCd -= dt;
      if (saucer.fireCd <= 0 && ship) {
        saucer.fireCd = saucer.small ? 0.9 : 1.4;
        const spread = saucer.small ? 0.12 : 0.45;
        const a = Math.atan2(ship.y - saucer.y, ship.x - saucer.x) + rand(-spread, spread);
        enemyBullets.push({ x: saucer.x, y: saucer.y, vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, life: 1.6 });
      }
    }

    function splitRock(rock, index) {
      rocks.splice(index, 1);
      addScore(SIZES[rock.size].points);
      explode(rock.x, rock.y, '#d7dcff', 6 + rock.size * 5, 60 + rock.size * 40);
      shake = Math.max(shake, 0.05 * rock.size);
      if (rock.size > 1) {
        const boost = 1 + (wave - 1) * 0.07;
        for (let k = 0; k < 2; k++) rocks.push(makeRock(rock.size - 1, rock.x, rock.y, boost));
      }
    }

    function collisions() {
      // Player bullets vs rocks and saucer.
      for (let b = bullets.length - 1; b >= 0; b--) {
        const bullet = bullets[b];
        let hit = false;
        for (let i = rocks.length - 1; i >= 0; i--) {
          if (dist2(bullet, rocks[i]) < rocks[i].r * rocks[i].r) {
            splitRock(rocks[i], i);
            hit = true;
            break;
          }
        }
        if (!hit && saucer && dist2(bullet, saucer) < (saucer.r + 3) ** 2) {
          addScore(saucer.small ? 1000 : 200);
          explode(saucer.x, saucer.y, '#ff4d6d', 26, 200);
          saucer = null;
          hit = true;
        }
        if (hit) bullets.splice(b, 1);
      }
      // Saucer bullets and rocks can also destroy each other.
      for (let b = enemyBullets.length - 1; b >= 0; b--) {
        for (let i = rocks.length - 1; i >= 0; i--) {
          if (dist2(enemyBullets[b], rocks[i]) < rocks[i].r * rocks[i].r) {
            const rock = rocks[i];
            rocks.splice(i, 1);
            explode(rock.x, rock.y, '#d7dcff', 8, 80);
            if (rock.size > 1) for (let k = 0; k < 2; k++) rocks.push(makeRock(rock.size - 1, rock.x, rock.y));
            enemyBullets.splice(b, 1);
            break;
          }
        }
      }
      if (saucer) {
        for (let i = rocks.length - 1; i >= 0; i--) {
          if (dist2(saucer, rocks[i]) < (rocks[i].r + saucer.r) ** 2) {
            explode(saucer.x, saucer.y, '#ff4d6d', 20, 160);
            saucer = null;
            break;
          }
        }
      }
      if (!ship || ship.invulnerable > 0) return;
      for (const rock of rocks) {
        if (dist2(ship, rock) < (rock.r * 0.88 + SHIP_R * 0.8) ** 2) return shipHit();
      }
      if (saucer && dist2(ship, saucer) < (saucer.r + SHIP_R) ** 2) {
        explode(saucer.x, saucer.y, '#ff4d6d', 20, 160);
        saucer = null;
        return shipHit();
      }
      for (const b of enemyBullets) if (dist2(ship, b) < (SHIP_R * 0.8) ** 2) return shipHit();
    }

    function update(dt) {
      time += dt;
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.98;
        p.vy *= 0.98;
        p.life -= dt;
      }
      particles = particles.filter((p) => p.life > 0);
      shake = Math.max(0, shake - dt * 1.5);
      if (bannerFor > 0) bannerFor -= dt;
      if (state !== 'play') return;
      if (overIn > 0) {
        overIn -= dt;
        if (overIn <= 0) {
          gameOver();
          return;
        }
      }

      updateShip(dt);
      updateSaucer(dt);
      for (const r of rocks) {
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.rot += r.spin * dt;
        wrap(r);
      }
      for (const list of [bullets, enemyBullets]) {
        for (const b of list) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.life -= dt;
          wrap(b);
        }
      }
      bullets = bullets.filter((b) => b.life > 0);
      enemyBullets = enemyBullets.filter((b) => b.life > 0);
      collisions();

      if (!rocks.length) {
        if (waveDelay <= 0) waveDelay = 1.6;
        waveDelay -= dt;
        if (waveDelay <= 0) nextWave();
      }
    }

    // ---------------------------------------------------------------- drawing
    /** Draw `fn` at the position and, near edges, at the wrapped positions too. */
    function drawWrapped(x, y, r, fn) {
      for (const dx of [0, -W, W]) {
        for (const dy of [0, -H, H]) {
          if (dx && (x + dx < -r || x + dx > W + r)) continue;
          if (dy && (y + dy < -r || y + dy > H + r)) continue;
          if ((dx || dy) && !(x < r || x > W - r || y < r || y > H - r)) continue;
          fn(x + dx, y + dy);
        }
      }
    }

    function drawShip(x, y, angle, flame) {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      if (flame) {
        g.strokeStyle = '#ff9f1c';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(-8, -5);
        g.lineTo(-16 - Math.random() * 8, 0);
        g.lineTo(-8, 5);
        g.stroke();
      }
      g.strokeStyle = '#ffffff';
      g.fillStyle = '#0b0620';
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(16, 0);
      g.lineTo(-11, -10);
      g.lineTo(-6, 0);
      g.lineTo(-11, 10);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }

    function draw() {
      view.begin();
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);
      const bg = g.createRadialGradient(W * 0.6, H * 0.4, 20, W * 0.6, H * 0.4, W * 0.8);
      bg.addColorStop(0, '#1c0f45');
      bg.addColorStop(0.6, '#0b061f');
      bg.addColorStop(1, '#030109');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      for (const s of stars) {
        g.globalAlpha = s.a * (0.7 + 0.3 * Math.sin(time * 2 + s.tw));
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();

      g.save();
      g.shadowColor = '#b8c0ff';
      g.shadowBlur = 10;
      g.strokeStyle = '#d7dcff';
      g.lineWidth = 2.4;
      g.lineJoin = 'round';
      for (const r of rocks) {
        drawWrapped(r.x, r.y, r.r, (x, y) => {
          g.save();
          g.translate(x, y);
          g.rotate(r.rot);
          g.beginPath();
          r.shape.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
          g.closePath();
          g.fillStyle = 'rgba(255,255,255,0.04)';
          g.fill();
          g.stroke();
          g.restore();
        });
      }
      g.restore();

      if (saucer) {
        g.save();
        g.translate(saucer.x, saucer.y);
        const s = saucer.r / 18;
        g.scale(s, s);
        g.shadowColor = '#ff4d6d';
        g.shadowBlur = 14;
        g.strokeStyle = '#ff8fa3';
        g.lineWidth = 2.2 / s;
        g.beginPath();
        g.ellipse(0, 2, 20, 7, 0, 0, Math.PI * 2);
        g.moveTo(-9, -3);
        g.quadraticCurveTo(0, -16, 9, -3);
        g.stroke();
        g.restore();
      }

      g.save();
      g.shadowColor = '#7cf6ff';
      g.shadowBlur = 10;
      g.fillStyle = '#7cf6ff';
      for (const b of bullets) {
        g.beginPath();
        g.arc(b.x, b.y, 2.4, 0, Math.PI * 2);
        g.fill();
      }
      g.shadowColor = '#ff4d6d';
      g.fillStyle = '#ff8fa3';
      for (const b of enemyBullets) {
        g.beginPath();
        g.arc(b.x, b.y, 2.6, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      if (ship && (ship.invulnerable <= 0 || Math.floor(ship.invulnerable * 8) % 2 === 0)) {
        g.save();
        g.shadowColor = '#ffffff';
        g.shadowBlur = 10;
        drawWrapped(ship.x, ship.y, SHIP_R + 4, (x, y) => drawShip(x, y, ship.angle, ship.thrusting));
        g.restore();
      }

      for (const p of particles) {
        g.globalAlpha = Math.min(1, p.life * 1.8);
        g.fillStyle = p.color;
        g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      }
      g.globalAlpha = 1;

      if (bannerFor > 0) {
        g.globalAlpha = Math.min(1, bannerFor * 2);
        g.fillStyle = '#fff';
        g.font = '900 36px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(bannerText, W / 2, H * 0.3);
        g.globalAlpha = 1;
      }
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    // Idle rocks drift behind the start screen.
    for (let i = 0; i < 6; i++) rocks.push(makeRock(1 + (i % 3), Math.random() * W, Math.random() * H));
    updateHud();
    overlay.show({
      title: 'Space Rocks',
      text: '← → to turn, ↑ to thrust, Space to fire, H for hyperspace (risky). Big rocks split into smaller, faster ones. Watch out for saucers from wave 2.',
      buttons: [
        { label: 'Play', primary: true, onClick: start },
        { label: 'Menu', onClick: exit },
      ],
    });
    // Keep the idle rocks moving on the menu.
    state = 'menu';
    const idle = kit.loop(signal, (dt) => {
      if (state !== 'menu') return;
      for (const r of rocks) {
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.rot += r.spin * dt;
        wrap(r);
      }
    });
    idle.start();

    if (/[?&]debug\b/.test(location.search)) {
      window.__spaceRocks = {
        get state() { return state; },
        get ship() { return ship; },
        get rocks() { return rocks; },
        get saucer() { return saucer; },
        get score() { return score; },
        get lives() { return lives; },
        get wave() { return wave; },
      };
    }
    return () => {
      if (window.__spaceRocks) delete window.__spaceRocks;
    };
  },
});
