// Launch Lab: fire a crash-test dummy out of a cannon and see how far it goes. Boosters,
// trampolines and a jetpack help; mud and spikes don't. The sky has four altitude bands, each
// with its own boosts and hazards, and both get stronger (and nastier) the higher you fly.
// Spend the cash on upgrades: every level is a big jump, and priced to match.
WorkGames.registerGame('launch-lab', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/launch-lab/style.css');

    // ================================================================ tuning
    const W = 960;
    const H = 540;
    const GROUND = H - 70; // screen y of the ground when the camera is at ground level
    const PX_PER_M = 8;
    const GRAVITY = 980;
    const CANNON = { x: 60, y: 34 }; // muzzle pivot in world coords (y up)
    const STOP_SPEED = 18;
    // Every level is a big step up and costs several runs' earnings. `show` formats a value.
    const mps = (v) => `${Math.round(v / PX_PER_M)} m/s`;
    const UPGRADES = {
      cannon: { name: 'Cannon', info: 'Launch speed', price: 1, values: [900, 1150, 1450, 1800, 2250, 2800, 3500], show: mps },
      aero: { name: 'Aerodynamics', info: 'Air drag (lower is better)', price: 0.9, values: [0.11, 0.08, 0.057, 0.04, 0.028, 0.019, 0.012], show: (v) => `${Math.round((v / 0.11) * 100)}%` },
      boost: { name: 'Boosters', info: 'Mid-air boosts per launch × strength', price: 1.1, values: [1, 1, 2, 2, 3, 3, 4], show: (v, lv) => `${v} × ${mps(BOOST_POWER[lv])}` },
      bounce: { name: 'Springs', info: 'Energy kept on landing', price: 0.8, values: [0.42, 0.5, 0.57, 0.63, 0.68, 0.72, 0.76], show: (v) => `${Math.round(v * 100)}%` },
      jetpack: { name: 'Jetpack', info: 'Thrust time (hold Shift / ↑)', price: 1.2, values: [0, 0.8, 1.4, 2, 2.7, 3.4, 4.2], show: (v) => `${v} s` },
      shield: { name: 'Crash Cage', info: 'Hazard hits absorbed per launch', price: 0.9, values: [0, 1, 2, 3, 4, 5, 6], show: (v) => `${v}` },
      luck: { name: 'Lucky Charm', info: 'Share of helpful objects', price: 0.8, values: [0, 1, 2, 3, 4, 5, 6], show: (v) => `${60 + v * 5}%` },
    };
    const BOOST_POWER = [620, 760, 920, 1100, 1300, 1550, 1850]; // by Boosters level
    const MAX_LEVEL = 6;
    // Price of buying level n+1, before each upgrade's own price factor. Set from simulated
    // earnings so each purchase takes about three runs at that stage of the game.
    const LEVEL_COST = [700, 2600, 7500, 15000, 24000, 34000];
    const distanceOf = (x) => Math.max(0, Math.floor((x - CANNON.x) / PX_PER_M));
    const costOf = (id, level) => {
      const raw = LEVEL_COST[level] * UPGRADES[id].price;
      const unit = raw < 1000 ? 10 : raw < 10000 ? 50 : 500;
      return Math.round(raw / unit) * unit;
    };

    // Altitude bands (world px, y up). Higher bands have stronger boosts and nastier hazards.
    // density is the expected number of objects per 400 × 400 px of sky.
    const BANDS = [
      { name: 'Low air', lo: 70, hi: 480, density: 0.7, good: ['balloon', 'balloon', 'coins'], bad: ['bird'] },
      { name: 'Clouds', lo: 480, hi: 1440, density: 0.6, good: ['gust', 'gust', 'coins'], bad: ['storm'] },
      { name: 'Jet stream', lo: 1440, hi: 3200, density: 0.55, good: ['rocket', 'rocket', 'gems'], bad: ['drone'] },
      { name: 'Edge of space', lo: 3200, hi: 32000, density: 0.5, good: ['warp', 'warp', 'gems'], bad: ['junk', 'junk'] },
    ];
    // Air objects: radius, and for the risky rings how often they are unstable (red).
    const RING = { gust: { r: 40 }, rocket: { r: 44, period: 1.6, danger: 0.3 }, warp: { r: 50, period: 1.3, danger: 0.45 } };
    // Helpful ground objects count as soon as the dummy touches what's drawn: half-width and
    // height in px, matching drawObjects. The dummy's body is drawn about 14 px around a point
    // 14 px above dummy.y; its hitbox is that plus 4 px of slack. Hazards (mud, spikes) still need
    // a real landing, so grazing them is a lucky escape rather than an unfair hit.
    const GROUND_PADS = { trampoline: { hw: 36, h: 18 }, boostpad: { hw: 35, h: 6 }, mine: { hw: 13, h: 20 } };
    const DUMMY_MID = 14;
    const DUMMY_R = 18;

    // ================================================================ persistent progress
    let save = { cash: 0, best: 0, runs: 0, levels: {}, ...storage.get('save', {}) };
    const level = (id) => save.levels[id] || 0;
    const stat = (id) => UPGRADES[id].values[level(id)];
    const persist = () => storage.set('save', save);

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: W, height: H, background: '#0b1a2e' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'dist', label: 'Distance', value: '0 m' },
      { id: 'height', label: 'Height', value: '0 m' },
      { id: 'cash', label: 'Cash', value: '$0' },
      { id: 'best', label: 'Best', value: '0 m' },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ run state
    let state = 'menu'; // menu | aim | power | flying | done
    let aimAngle = 0.6;
    let aimT = 0;
    let power = 0.8;
    let powerT = 0;
    let dummy = null;
    let objects = [];
    let particles = [];
    let floaters = [];
    let nextSpawnX = 0;
    let camX = 0;
    let camY = 0;
    let boostsLeft = 0;
    let fuel = 0;
    let shields = 0;
    let coins = 0;
    let gems = 0;
    let botJet = false; // debug autoplay holds the jetpack
    let bandReached = -1;
    let maxHeight = 0;
    let bounces = 0;
    let endReason = '';
    let endTimer = 0;
    let time = 0;

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const rand = (a, b) => a + Math.random() * (b - a);
    const sx = (x) => x - camX;
    const sy = (y) => GROUND - (y - camY);

    // ---------------------------------------------------------------- objects
    let nextAirX = 0;
    function spawnObjects(untilX) {
      const luck = stat('luck');
      const goodShare = 0.6 + luck * 0.05;
      while (nextSpawnX < untilX) {
        const x = nextSpawnX;
        nextSpawnX += rand(260, 700) * (1 - luck * 0.04);
        if (Math.random() < goodShare + 0.02) {
          const kinds = ['trampoline', 'trampoline', 'boostpad', 'mine', 'coins'];
          const kind = kinds[Math.floor(Math.random() * kinds.length)];
          if (kind === 'coins') {
            const y0 = rand(40, 70);
            for (let i = 0; i < 5; i++) objects.push({ kind: 'coin', x: x + i * 34, y: y0 + Math.sin(i) * 14, r: 11 });
          } else objects.push({ kind, x, y: 0, w: kind === 'mine' ? 30 : 70 });
        } else {
          const kind = Math.random() < 0.55 ? 'mud' : 'spikes';
          objects.push({ kind, x, y: 0, w: kind === 'mud' ? 110 : 54 });
        }
      }
      // Air: every band gets boosts and hazards along the whole course.
      while (nextAirX < untilX) {
        const x0 = nextAirX;
        nextAirX += 400;
        if (x0 < 700) continue; // keep the launch area clear
        for (const band of BANDS) {
          const perSeg = (band.density * (band.hi - band.lo)) / 400;
          let n = Math.floor(perSeg) + (Math.random() < perSeg % 1 ? 1 : 0);
          while (n-- > 0) {
            const x = x0 + rand(0, 400);
            const y = rand(band.lo, band.hi);
            const kind = Math.random() < goodShare ? pick(band.good) : pick(band.bad);
            if (kind === 'coins' || kind === 'gems') {
              const gem = kind === 'gems';
              for (let i = 0; i < (gem ? 3 : 5); i++) objects.push({ kind: gem ? 'gem' : 'coin', x: x + i * 38, y: y + Math.sin(i) * 18, r: gem ? 13 : 11 });
            } else objects.push({ kind, x, y, r: RING[kind] ? RING[kind].r : kind === 'storm' ? 54 : kind === 'balloon' ? 26 : 24, phase: Math.random() });
          }
        }
      }
    }
    const pick = (list) => list[Math.floor(Math.random() * list.length)];

    /** Risky rings flip between stable (green) and unstable (red). */
    function ringHot(o) {
      const spec = RING[o.kind];
      return !!spec.danger && ((time / spec.period + o.phase) % 1) < spec.danger;
    }

    function resetRun() {
      dummy = { x: CANNON.x, y: CANNON.y, vx: 0, vy: 0, angle: 0, spin: 0, rolling: false };
      objects = [];
      particles = [];
      floaters = [];
      nextSpawnX = 520;
      nextAirX = 0;
      spawnObjects(2500);
      camX = 0;
      camY = 0;
      boostsLeft = stat('boost');
      fuel = stat('jetpack');
      shields = stat('shield');
      bandReached = -1;
      coins = 0;
      gems = 0;
      maxHeight = 0;
      bounces = 0;
      endReason = '';
      endTimer = 0;
      aimT = 0;
      powerT = 0;
      state = 'aim';
      overlay.hide();
      updateHud();
    }

    // ---------------------------------------------------------------- actions
    function primary() {
      if (state === 'aim') {
        state = 'power';
        powerT = 0;
      } else if (state === 'power') fire();
      else if (state === 'flying') useBooster();
    }

    function fire() {
      const speed = stat('cannon') * power;
      dummy.x = CANNON.x + Math.cos(aimAngle) * 48;
      dummy.y = CANNON.y + Math.sin(aimAngle) * 48;
      dummy.vx = Math.cos(aimAngle) * speed;
      dummy.vy = Math.sin(aimAngle) * speed;
      dummy.spin = 4 + power * 6;
      state = 'flying';
      save.runs += 1;
      burst(dummy.x, dummy.y, '#ffd166', 26, 260);
      burst(dummy.x, dummy.y, '#9a9a9a', 18, 120);
    }

    function useBooster() {
      if (boostsLeft <= 0 || dummy.rolling) return;
      boostsLeft -= 1;
      const p = BOOST_POWER[level('boost')];
      dummy.vy = Math.max(dummy.vy, 0) + p;
      dummy.vx += p * 0.42;
      dummy.spin += 6;
      burst(dummy.x, dummy.y, '#ff6b35', 22, 220);
      float('BOOST!', '#ff9f1c');
      updateHud();
    }

    function burst(x, y, color, count, speed) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = rand(0.3, 1) * speed;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.8), color });
      }
    }

    function float(text, color) {
      floaters.push({ text, color, x: dummy.x, y: dummy.y + 40, t: 0 });
    }

    // ---------------------------------------------------------------- physics
    function stepFlight(dt) {
      const d = dummy;
      const jet = fuel > 0 && (botJet || keys.isDown('ShiftLeft', 'ShiftRight', 'ArrowUp', 'KeyW') || pointerHeld) && !d.rolling;
      if (jet) {
        fuel = Math.max(0, fuel - dt);
        d.vx += 320 * dt;
        d.vy += 1250 * dt;
        if (Math.random() < 0.7) particles.push({ x: d.x - 8, y: d.y - 10, vx: rand(-60, 20) - d.vx * 0.1, vy: rand(-260, -160), life: 0.3, color: '#ffb703' });
      }
      d.vy -= GRAVITY * dt;
      const drag = Math.exp(-stat('aero') * dt);
      d.vx *= drag;
      d.vy *= d.vy > 0 ? drag : 1;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle += d.spin * dt;
      maxHeight = Math.max(maxHeight, d.y);
      const band = BANDS.findIndex((b) => d.y >= b.lo && d.y < b.hi);
      if (band > bandReached) {
        bandReached = band;
        float(BANDS[band].name.toUpperCase(), '#ffffff');
      }

      // Air objects.
      for (const o of objects) {
        if (o.used || o.y === 0) continue;
        if (Math.abs(o.x - d.x) > 70 || Math.hypot(o.x - d.x, o.y - d.y) > o.r + 16) continue;
        o.used = true;
        airHit(o, d);
        if (state !== 'flying') return;
      }

      // Helpful ground objects: any touch counts, including a low skim that never lands.
      if (d.y < DUMMY_R + 20) {
        for (const o of objects) {
          const pad = GROUND_PADS[o.kind];
          if (!pad || o.used || Math.abs(o.x - d.x) > pad.hw + DUMMY_R) continue;
          const cy = d.y + DUMMY_MID;
          const nx = clamp(d.x, o.x - pad.hw, o.x + pad.hw);
          const ny = clamp(cy, 0, pad.h);
          if ((d.x - nx) ** 2 + (cy - ny) ** 2 > DUMMY_R * DUMMY_R) continue;
          if (d.y < 0) d.y = 0;
          groundBoost(o, d);
          return;
        }
      }

      // Ground: landing in a hazard, or a normal bounce.
      if (d.y <= 0) {
        d.y = 0;
        const hit = objects.find((o) => !o.used && o.y === 0 && !GROUND_PADS[o.kind] && Math.abs(o.x - d.x) < o.w / 2 + 6);
        if (hit && hit.kind === 'mud') {
          hit.used = true;
          d.vx *= 0.2;
          d.vy = 0;
          d.rolling = true;
          burst(d.x, 6, '#6b4a2b', 20, 120);
          float('SPLAT', '#c9a27a');
          return;
        }
        if (hit && hit.kind === 'spikes') {
          d.vx = 0;
          d.vy = 0;
          d.spin = 0;
          endReason = 'Landed on spikes';
          burst(d.x, 10, '#fff', 14, 140);
          return finishRun();
        }
        if (d.vy < -140) {
          d.vy = -d.vy * stat('bounce');
          d.vx *= 0.84;
          d.spin = d.vx / 60;
          bounces += 1;
          burst(d.x, 0, '#8b6b47', 8, 90);
        } else {
          d.vy = 0;
          d.rolling = true;
        }
      }
      if (d.rolling && d.y <= 0) {
        d.vx = Math.max(0, d.vx - 520 * dt);
        d.spin = d.vx / 18;
        if (d.vx < STOP_SPEED) {
          endReason = 'Came to a stop';
          finishRun();
        }
      }
    }

    /** Trampoline, boost pad or mine: same effects as before, just easier to touch. */
    function groundBoost(o, d) {
      d.rolling = false;
      bounces += 1;
      if (o.kind === 'trampoline') {
        d.vy = Math.max(900, Math.abs(d.vy) * 1.1);
        d.vx *= 1.06;
        o.used = 0.3;
        float('BOING!', '#4cc9f0');
      } else if (o.kind === 'boostpad') {
        o.used = true;
        d.vx += 620;
        d.vy = Math.max(Math.abs(d.vy) * 0.6, 380);
        burst(d.x, 0, '#46d369', 18, 200);
        float('SPEED!', '#46d369');
      } else if (o.kind === 'mine') {
        o.used = true;
        d.vx += 420;
        d.vy = 1150;
        burst(d.x, 10, '#ff6b35', 40, 320);
        burst(d.x, 10, '#555', 20, 160);
        float('KABOOM!', '#ff6b35');
        shakeFor = 0.4;
      }
    }

    /** A hazard: the crash cage absorbs it if it has charges left. */
    function hazard(o, d, text, apply) {
      if (shields > 0) {
        shields -= 1;
        burst(d.x, d.y, '#74c0fc', 24, 220);
        float('CAGE SAVED YOU', '#74c0fc');
        return;
      }
      apply();
      d.spin = rand(-14, 14);
      shakeFor = 0.35;
      float(text, '#ff6b6b');
    }

    function airHit(o, d) {
      switch (o.kind) {
        case 'coin':
          coins += 1;
          burst(o.x, o.y, '#ffd166', 6, 90);
          break;
        case 'gem':
          gems += 1;
          burst(o.x, o.y, '#9b5de5', 10, 140);
          float('+$75', '#c77dff');
          break;
        case 'balloon':
          d.vy = Math.max(d.vy, 0) + 700;
          d.vx += 120;
          burst(o.x, o.y, '#f72585', 16, 160);
          float('POP!', '#f72585');
          break;
        case 'gust':
          d.vx += 650;
          d.vy = Math.max(d.vy, 0) + 260;
          burst(o.x, o.y, '#e9ecef', 18, 200);
          float('TAILWIND!', '#e9ecef');
          break;
        case 'rocket':
        case 'warp': {
          const big = o.kind === 'warp';
          if (ringHot(o)) {
            burst(o.x, o.y, '#ff4d4d', 40, 360);
            hazard(o, d, big ? 'WARP MELTDOWN!' : 'RING EXPLODED!', () => {
              d.vx *= big ? 0.2 : 0.35;
              d.vy = big ? -1400 : -900;
            });
          } else {
            d.vx += big ? 2600 : 1300;
            d.vy = Math.max(d.vy, 0) + (big ? 320 : 460);
            burst(o.x, o.y, big ? '#4cc9f0' : '#46d369', 34, 320);
            float(big ? 'WARP!' : 'ROCKET RING!', big ? '#4cc9f0' : '#46d369');
          }
          break;
        }
        case 'bird':
          burst(o.x, o.y, '#f8f9fa', 14, 140);
          hazard(o, d, 'BIRD STRIKE!', () => {
            d.vx *= 0.6;
            d.vy = Math.min(d.vy, -150);
          });
          break;
        case 'storm':
          burst(o.x, o.y, '#ffe066', 26, 260);
          hazard(o, d, 'ZAPPED!', () => {
            d.vx *= 0.45;
            d.vy = Math.min(d.vy, -450);
          });
          break;
        case 'drone':
          burst(o.x, o.y, '#adb5bd', 26, 260);
          hazard(o, d, 'DRONE CRASH!', () => {
            d.vx *= 0.3;
            d.vy = Math.min(d.vy, -700);
            boostsLeft = Math.max(0, boostsLeft - 1);
          });
          break;
        case 'junk':
          burst(o.x, o.y, '#ced4da', 40, 300);
          hazard(o, d, 'SPACE JUNK!', () => {
            d.vx *= 0.05;
            d.vy = -1200;
            boostsLeft = 0;
            fuel = 0;
          });
          break;
      }
    }

    const earningsOf = (distance, height) => Math.floor(distance * 0.5 + height * 0.3 + coins * 15 + gems * 75 + bounces * 2);

    function finishRun() {
      state = 'done';
      endTimer = 1.1;
    }

    function results() {
      const distance = distanceOf(dummy.x);
      const height = Math.floor(maxHeight / PX_PER_M);
      const earned = earningsOf(distance, height);
      const record = distance > save.best;
      if (record) save.best = distance;
      save.cash += earned;
      persist();
      updateHud();
      showShop({
        kicker: record ? 'New record!' : endReason || 'Run over',
        title: `${distance.toLocaleString('en-US')} m`,
        stats: [
          ['Max height', `${height} m`],
          ['Coins / gems', `${coins} / ${gems}`],
          ['Earned', `$${earned.toLocaleString('en-US')}`],
        ],
      });
    }

    // ---------------------------------------------------------------- shop
    function showShop(header = {}) {
      state = 'menu';
      const grid = h('div', { class: 'll-shop' });
      const cashEl = h('p', { class: 'll-cash' });
      const renderShop = () => {
        cashEl.textContent = `Cash: $${save.cash.toLocaleString('en-US')}`;
        grid.replaceChildren(
          ...Object.entries(UPGRADES).map(([id, u]) => {
            const lv = level(id);
            const maxed = lv >= MAX_LEVEL;
            const cost = costOf(id, lv);
            return h(
              'button',
              {
                class: `ll-item${maxed ? ' is-max' : save.cash < cost ? ' is-poor' : ''}`,
                type: 'button',
                disabled: maxed,
                onclick: () => {
                  if (maxed || save.cash < cost) return;
                  save.cash -= cost;
                  save.levels[id] = lv + 1;
                  persist();
                  updateHud();
                  renderShop();
                },
              },
              h('span', { class: 'll-item__name' }, u.name),
              h('span', { class: 'll-item__info' }, u.info),
              h('span', { class: 'll-item__value' }, maxed ? u.show(u.values[lv], lv) : `${u.show(u.values[lv], lv)} → ${u.show(u.values[lv + 1], lv + 1)}`),
              h('span', { class: 'll-dots' }, Array.from({ length: MAX_LEVEL }, (_, i) => h('span', { class: i < lv ? 'is-on' : '' }))),
              h('span', { class: 'll-item__cost' }, maxed ? 'Maxed' : `$${cost.toLocaleString('en-US')}`),
            );
          }),
        );
      };
      renderShop();
      const summary = header.stats
        ? h('dl', { class: 'kit-stats' }, header.stats.map(([label, value]) => h('div', { class: 'kit-stat' }, h('dt', {}, label), h('dd', {}, value))))
        : null;
      overlay.show({
        kicker: header.kicker,
        title: header.title || 'Launch Lab',
        text: header.text,
        content: h('div', {}, summary, cashEl, grid),
        buttons: [
          { label: save.runs ? 'Launch again' : 'Launch', primary: true, onClick: resetRun },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function updateHud() {
      const launched = dummy && state !== 'aim' && state !== 'power' && state !== 'menu';
      const d = launched ? distanceOf(dummy.x) : 0;
      hud.set('dist', `${d.toLocaleString('en-US')} m`);
      hud.set('height', `${launched ? Math.max(0, Math.floor(dummy.y / PX_PER_M)) : 0} m`);
      hud.set('cash', `$${save.cash.toLocaleString('en-US')}`);
      hud.set('best', `${save.best.toLocaleString('en-US')} m`);
    }

    // ================================================================ input
    let pointerHeld = false;
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (state === 'flying' || state === 'aim' || state === 'power') pause();
        return;
      }
      if ((event.code === 'Space' || event.code === 'Enter') && !event.repeat && !overlay.visible) primary();
    });
    view.canvas.addEventListener(
      'pointerdown',
      () => {
        pointerHeld = true;
        if (!overlay.visible) primary();
      },
      { signal },
    );
    window.addEventListener('pointerup', () => (pointerHeld = false), { signal });
    kit.onHide(signal, () => (state === 'flying' || state === 'aim' || state === 'power') && pause());

    let pausedFrom = null;
    function pause() {
      pausedFrom = state;
      state = 'paused';
      overlay.show({
        title: 'Paused',
        buttons: [
          { label: 'Resume', primary: true, onClick: () => { state = pausedFrom; overlay.hide(); } },
          { label: 'Give up this run', onClick: () => { state = 'done'; endReason = 'Gave up'; endTimer = 0.01; overlay.hide(); } },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ update
    let shakeFor = 0;
    function update(dt) {
      time += dt;
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy -= 600 * dt;
        p.life -= dt;
      }
      particles = particles.filter((p) => p.life > 0);
      for (const f of floaters) f.t += dt;
      floaters = floaters.filter((f) => f.t < 1);
      for (const o of objects) if (typeof o.used === 'number' && o.used > 0) o.used = Math.max(0, o.used - dt) || false;
      shakeFor = Math.max(0, shakeFor - dt);

      if (state === 'aim') {
        aimT += dt;
        aimAngle = 0.25 + (Math.sin(aimT * 1.7 - Math.PI / 2) + 1) * 0.5 * 1.05; // ~14° to ~74°
      } else if (state === 'power') {
        powerT += dt;
        power = 0.55 + (Math.sin(powerT * 3.2 - Math.PI / 2) + 1) * 0.5 * 0.45; // 55% to 100%
      } else if (state === 'flying') {
        const steps = Math.ceil(dt / (1 / 240));
        for (let i = 0; i < steps && state === 'flying'; i++) stepFlight(dt / steps);
        spawnObjects(dummy.x + W * 2);
        objects = objects.filter((o) => o.x > dummy.x - W);
        updateHud();
      } else if (state === 'done') {
        endTimer -= dt;
        if (endTimer <= 0) {
          state = 'menu';
          results();
        }
      }
      if (dummy) {
        const targetX = state === 'aim' || state === 'power' ? 0 : dummy.x - W * 0.35;
        camX += (Math.max(0, targetX) - camX) * Math.min(1, dt * 6);
        const targetY = Math.max(0, dummy.y - H * 0.45);
        camY += (targetY - camY) * Math.min(1, dt * 8);
        const minScreenY = 90; // keep the dummy at least this far below the top edge
        if (sy(dummy.y) < minScreenY) camY = dummy.y - (GROUND - minScreenY);
        const maxScreenX = W - 160;
        if (sx(dummy.x) > maxScreenX) camX = dummy.x - maxScreenX;
      }
    }

    // ================================================================ drawing
    const clouds = Array.from({ length: 14 }, () => ({ x: Math.random() * 3000, y: rand(60, 900), s: rand(0.6, 1.4) }));
    const stars = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() < 0.2 ? 2 : 1 }));

    function mix(a, b, t) {
      const pa = parseInt(a.slice(1), 16);
      const pb = parseInt(b.slice(1), 16);
      const c = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }

    function drawBackground() {
      const sky = g.createLinearGradient(0, 0, 0, H);
      const high = clamp(camY / 2500, 0, 1);
      const space = clamp((camY - 2500) / 3000, 0, 1);
      sky.addColorStop(0, space > 0 ? mix('#0b1a3e', '#02030a', space) : high > 0.5 ? '#0b1a3e' : '#3a7bd5');
      sky.addColorStop(1, mix('#bfe3ff', '#1b2a4e', space));
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      if (camY > 1800) {
        g.fillStyle = `rgba(255,255,255,${clamp((camY - 1800) / 2000, 0, 0.9)})`;
        for (const st of stars) g.fillRect((((st.x - camX * 0.05) % W) + W) % W, (st.y + camY * 0.02) % H, st.s, st.s);
      }
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (const c of clouds) {
        const x = (((c.x - camX * 0.3) % 3000) + 3000) % 3000 - 200;
        const y = c.y * 0.6 - 200 + camY * 0.5;
        if (y < -60 || y > H) continue;
        g.beginPath();
        g.ellipse(x, y, 60 * c.s, 22 * c.s, 0, 0, Math.PI * 2);
        g.ellipse(x + 40 * c.s, y - 12 * c.s, 40 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
        g.fill();
      }
      // Hills.
      for (const [factor, color, amp, base] of [[0.2, '#7fb3d5', 70, 150], [0.45, '#5f9e6e', 50, 90]]) {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 20) {
          const wx = x + camX * factor;
          g.lineTo(x, sy(base + Math.sin(wx / 230) * amp + Math.sin(wx / 97) * amp * 0.35) + camY * (1 - factor) * 0.2);
        }
        g.lineTo(W, H);
        g.closePath();
        g.fill();
      }
    }

    function drawGround() {
      const top = sy(0);
      if (top > H) return;
      g.fillStyle = '#4f8a3a';
      g.fillRect(0, top, W, 10);
      g.fillStyle = '#6b4f35';
      g.fillRect(0, top + 10, W, H - top);
      // Distance markers every 50 m.
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.font = '700 13px Arial, sans-serif';
      g.textAlign = 'center';
      const step = 50 * PX_PER_M;
      for (let x = CANNON.x + Math.floor(camX / step) * step; x < camX + W + step; x += step) {
        if (x <= CANNON.x) continue;
        g.fillRect(sx(x) - 1, top + 10, 2, 12);
        g.fillText(`${(x - CANNON.x) / PX_PER_M} m`, sx(x), top + 38);
      }
      // Best distance flag.
      if (save.best > 0) {
        const bx = sx(CANNON.x + save.best * PX_PER_M);
        if (bx > -40 && bx < W + 40) {
          g.strokeStyle = '#fff';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(bx, top);
          g.lineTo(bx, top - 60);
          g.stroke();
          g.fillStyle = '#e50914';
          g.fillRect(bx, top - 60, 34, 18);
          g.fillStyle = '#fff';
          g.font = '800 11px Arial, sans-serif';
          g.fillText('BEST', bx + 17, top - 47);
        }
      }
    }

    function drawObjects() {
      for (const o of objects) {
        const x = sx(o.x);
        if (x < -80 || x > W + 80) continue;
        const y = sy(o.y);
        if (y < -90 || y > H + 90) continue;
        if (o.y > 0 && !(o.kind === 'balloon' || o.kind === 'coin')) {
          drawAirObject(o, x, y);
          continue;
        }
        if (o.kind === 'trampoline') {
          const squash = typeof o.used === 'number' && o.used > 0 ? 8 : 0;
          g.strokeStyle = '#1d3557';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(x - 30, y);
          g.lineTo(x - 26, y - 18);
          g.moveTo(x + 30, y);
          g.lineTo(x + 26, y - 18);
          g.stroke();
          g.fillStyle = '#4cc9f0';
          g.beginPath();
          g.ellipse(x, y - 18 + squash / 2, 36, 6 + squash / 3, 0, 0, Math.PI * 2);
          g.fill();
        } else if (o.kind === 'boostpad') {
          g.fillStyle = o.used ? '#2d6a3e' : '#46d369';
          g.fillRect(x - 35, y - 6, 70, 6);
          g.fillStyle = '#fff';
          for (const k of [-18, 0, 18]) {
            g.beginPath();
            g.moveTo(x + k - 6, y - 5);
            g.lineTo(x + k + 6, y - 3);
            g.lineTo(x + k - 6, y - 1);
            g.fill();
          }
        } else if (o.kind === 'mine' && !o.used) {
          g.fillStyle = '#2b2b2b';
          g.beginPath();
          g.arc(x, y - 8, 12, Math.PI, 0);
          g.fill();
          g.fillStyle = Math.floor(time * 4) % 2 ? '#ff4d4d' : '#7a1f1f';
          g.beginPath();
          g.arc(x, y - 16, 3, 0, Math.PI * 2);
          g.fill();
        } else if (o.kind === 'mud') {
          g.fillStyle = '#5a3d22';
          g.beginPath();
          g.ellipse(x, y + 2, 56, 9, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#7a5532';
          g.beginPath();
          g.ellipse(x - 12, y, 18, 4, 0, 0, Math.PI * 2);
          g.fill();
        } else if (o.kind === 'spikes') {
          g.fillStyle = '#9aa3ad';
          for (let k = -24; k <= 18; k += 12) {
            g.beginPath();
            g.moveTo(x + k, y);
            g.lineTo(x + k + 6, y - 20);
            g.lineTo(x + k + 12, y);
            g.fill();
          }
        } else if (o.kind === 'balloon' && !o.used) {
          g.strokeStyle = 'rgba(255,255,255,0.7)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(x, y + o.r);
          g.lineTo(x + Math.sin(time * 2 + o.x) * 4, y + o.r + 30);
          g.stroke();
          g.fillStyle = '#f72585';
          g.beginPath();
          g.ellipse(x, y, o.r * 0.85, o.r, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.5)';
          g.beginPath();
          g.ellipse(x - 7, y - 8, 5, 8, -0.4, 0, Math.PI * 2);
          g.fill();
        } else if (o.kind === 'coin' && !o.used) {
          const squeeze = Math.abs(Math.sin(time * 4 + o.x));
          g.fillStyle = '#ffd166';
          g.beginPath();
          g.ellipse(x, y, o.r * (0.35 + 0.65 * squeeze), o.r, 0, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = '#c9a227';
          g.lineWidth = 2;
          g.stroke();
        }
      }
    }

    function drawRing(o, x, y, color, glow) {
      const r = o.r;
      g.save();
      g.globalAlpha = o.used ? 0.25 : 1;
      g.shadowColor = glow;
      g.shadowBlur = 12;
      g.lineWidth = 7;
      g.strokeStyle = color;
      g.beginPath();
      g.ellipse(x, y, r * 0.42, r, 0, 0, Math.PI * 2);
      g.stroke();
      g.shadowBlur = 0;
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.beginPath();
      g.ellipse(x, y, r * 0.42 - 5, r - 5, 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    function drawAirObject(o, x, y) {
      if (o.used && !RING[o.kind]) return;
      switch (o.kind) {
        case 'gem': {
          g.fillStyle = '#c77dff';
          g.beginPath();
          g.moveTo(x, y - 14);
          g.lineTo(x + 11, y - 3);
          g.lineTo(x, y + 14);
          g.lineTo(x - 11, y - 3);
          g.closePath();
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.55)';
          g.beginPath();
          g.moveTo(x, y - 14);
          g.lineTo(x + 4, y - 3);
          g.lineTo(x - 4, y - 3);
          g.closePath();
          g.fill();
          break;
        }
        case 'gust': {
          drawRing(o, x, y, '#e9ecef', '#ffffff');
          g.strokeStyle = 'rgba(255,255,255,0.6)';
          g.lineWidth = 2;
          for (const k of [-14, 0, 14]) {
            g.beginPath();
            g.moveTo(x - 46, y + k);
            g.quadraticCurveTo(x - 30, y + k - 6, x - 18, y + k);
            g.stroke();
          }
          break;
        }
        case 'rocket':
        case 'warp': {
          const hot = ringHot(o);
          const safe = o.kind === 'warp' ? '#4cc9f0' : '#46d369';
          const color = hot ? (Math.floor(time * 12) % 2 ? '#ff4d4d' : '#b3001b') : safe;
          drawRing(o, x, y, color, hot ? '#ff0000' : safe);
          if (!o.used) {
            g.fillStyle = hot ? '#ffb3b3' : '#ffffff';
            g.font = '900 13px Arial, sans-serif';
            g.textAlign = 'center';
            g.fillText(hot ? 'UNSTABLE' : o.kind === 'warp' ? 'WARP' : 'BOOST', x, y - o.r - 10);
          }
          break;
        }
        case 'bird': {
          const flap = Math.sin(time * 14 + o.phase * 6) * 8;
          g.strokeStyle = '#212529';
          g.lineWidth = 3;
          g.lineCap = 'round';
          for (const dx of [-18, 0, 16]) {
            const by = y + (dx === 0 ? -8 : 6);
            g.beginPath();
            g.moveTo(x + dx - 10, by - flap);
            g.quadraticCurveTo(x + dx - 4, by - 4, x + dx, by);
            g.quadraticCurveTo(x + dx + 4, by - 4, x + dx + 10, by - flap);
            g.stroke();
          }
          break;
        }
        case 'storm': {
          g.fillStyle = '#495057';
          for (const [dx, dy, rr] of [[-28, 4, 24], [0, -8, 30], [28, 4, 22], [0, 10, 26]]) {
            g.beginPath();
            g.arc(x + dx, y + dy, rr, 0, Math.PI * 2);
            g.fill();
          }
          if (Math.floor(time * 3 + o.phase * 7) % 3 === 0) {
            g.strokeStyle = '#ffe066';
            g.lineWidth = 3;
            g.beginPath();
            g.moveTo(x - 4, y + 22);
            g.lineTo(x + 6, y + 36);
            g.lineTo(x - 2, y + 38);
            g.lineTo(x + 8, y + 56);
            g.stroke();
          }
          break;
        }
        case 'drone': {
          g.fillStyle = '#343a40';
          g.fillRect(x - 16, y - 6, 32, 12);
          g.strokeStyle = '#adb5bd';
          g.lineWidth = 3;
          for (const dx of [-22, 22]) {
            g.beginPath();
            g.moveTo(x + dx - 12 * Math.cos(time * 30), y - 10);
            g.lineTo(x + dx + 12 * Math.cos(time * 30), y - 10);
            g.stroke();
          }
          g.fillStyle = Math.floor(time * 5) % 2 ? '#ff4d4d' : '#7a1f1f';
          g.beginPath();
          g.arc(x, y, 3, 0, Math.PI * 2);
          g.fill();
          break;
        }
        case 'junk': {
          g.save();
          g.translate(x, y);
          g.rotate(time * 0.8 + o.phase * 6);
          g.fillStyle = '#6c757d';
          g.fillRect(-10, -10, 20, 20);
          g.fillStyle = '#1c7ed6';
          g.fillRect(-30, -6, 18, 12);
          g.fillRect(12, -6, 18, 12);
          g.strokeStyle = '#dee2e6';
          g.lineWidth = 2;
          g.strokeRect(-10, -10, 20, 20);
          g.restore();
          break;
        }
      }
    }

    function drawCannon() {
      const x = sx(CANNON.x);
      const y = sy(CANNON.y);
      if (x < -120) return;
      g.fillStyle = '#5a6270';
      g.fillRect(x - 40, sy(0) - 18, 80, 18);
      g.save();
      g.translate(x, y);
      g.rotate(-aimAngle);
      g.fillStyle = '#2f3540';
      g.fillRect(-14, -14, 64, 28);
      g.fillStyle = '#e50914';
      g.fillRect(38, -16, 12, 32);
      g.restore();
      g.fillStyle = '#20242c';
      g.beginPath();
      g.arc(x, y, 18, 0, Math.PI * 2);
      g.fill();
      if (state === 'aim' || state === 'power') {
        // Aim arc and power meter.
        g.strokeStyle = 'rgba(255,255,255,0.5)';
        g.setLineDash([6, 8]);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(aimAngle) * 170, y - Math.sin(aimAngle) * 170);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#fff';
        g.font = '800 16px Arial, sans-serif';
        g.textAlign = 'left';
        g.fillText(`${Math.round((aimAngle * 180) / Math.PI)}°`, x + Math.cos(aimAngle) * 180, y - Math.sin(aimAngle) * 180);
        const mx = x + 70;
        const my = sy(0) - 150;
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.fillRect(mx, my, 22, 120);
        const fill = state === 'power' ? (power - 0.55) / 0.45 : 0;
        const grad = g.createLinearGradient(0, my + 120, 0, my);
        grad.addColorStop(0, '#46d369');
        grad.addColorStop(0.6, '#ffd166');
        grad.addColorStop(1, '#ff4d4d');
        g.fillStyle = grad;
        g.fillRect(mx + 3, my + 117 - fill * 114, 16, fill * 114);
        g.fillStyle = '#fff';
        g.font = '700 14px Arial, sans-serif';
        g.fillText(state === 'aim' ? 'Click / Space: set angle' : 'Click / Space: fire!', mx + 34, my + 64);
      }
    }

    function drawDummy() {
      if (!dummy || state === 'aim' || state === 'power') return;
      const x = sx(dummy.x);
      const y = sy(dummy.y) - 14;
      g.save();
      g.translate(x, y);
      g.rotate(-dummy.angle);
      g.strokeStyle = '#1b1b1b';
      g.lineWidth = 2;
      g.fillStyle = '#ffd23f';
      // Limbs.
      g.lineCap = 'round';
      g.lineWidth = 7;
      g.strokeStyle = '#e8b800';
      for (const [a, b, c, d] of [[-4, 8, -12, 20], [4, 8, 12, 20], [-6, -6, -16, 2], [6, -6, 16, -2]]) {
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(c, d);
        g.stroke();
      }
      // Body and head.
      g.lineWidth = 2;
      g.strokeStyle = '#1b1b1b';
      g.beginPath();
      g.ellipse(0, 0, 10, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(0, -21, 8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Test-target markings.
      g.fillStyle = '#1b1b1b';
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 6, 0, Math.PI / 2);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 6, Math.PI, Math.PI * 1.5);
      g.closePath();
      g.fill();
      g.restore();
    }

    function drawEffects() {
      for (const p of particles) {
        g.globalAlpha = Math.min(1, p.life * 2);
        g.fillStyle = p.color;
        g.fillRect(sx(p.x) - 2, sy(p.y) - 2, 4, 4);
      }
      g.globalAlpha = 1;
      for (const f of floaters) {
        g.globalAlpha = 1 - f.t;
        g.fillStyle = f.color;
        g.font = '900 22px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(f.text, sx(f.x), sy(f.y) - f.t * 40);
      }
      g.globalAlpha = 1;
    }

    function drawGauges() {
      if (state !== 'flying' && state !== 'done') return;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(14, H - 54, 250, 40);
      g.fillStyle = '#fff';
      g.font = '700 12px Arial, sans-serif';
      g.textAlign = 'left';
      g.fillText('BOOSTS', 24, H - 36);
      for (let i = 0; i < stat('boost'); i++) {
        g.fillStyle = i < boostsLeft ? '#ff9f1c' : 'rgba(255,255,255,0.2)';
        g.fillRect(24 + i * 14, H - 30, 10, 10);
      }
      if (stat('jetpack') > 0) {
        g.fillStyle = '#fff';
        g.fillText('JETPACK', 140, H - 36);
        g.fillStyle = 'rgba(255,255,255,0.2)';
        g.fillRect(140, H - 30, 110, 10);
        g.fillStyle = '#ffb703';
        g.fillRect(140, H - 30, 110 * (fuel / stat('jetpack')), 10);
      }
      if (stat('shield') > 0) {
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.fillRect(14, H - 92, 250, 32);
        g.fillStyle = '#fff';
        g.font = '700 12px Arial, sans-serif';
        g.textAlign = 'left';
        g.fillText('CAGE', 24, H - 71);
        for (let i = 0; i < stat('shield'); i++) {
          g.strokeStyle = '#74c0fc';
          g.lineWidth = 2;
          g.fillStyle = i < shields ? '#74c0fc' : 'transparent';
          g.beginPath();
          g.arc(78 + i * 18, H - 76, 6, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
      const speed = dummy ? Math.round(Math.hypot(dummy.vx, dummy.vy) / PX_PER_M) : 0;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(W - 134, H - 54, 120, 40);
      g.fillStyle = '#fff';
      g.font = '900 22px Arial, sans-serif';
      g.textAlign = 'right';
      g.fillText(`${speed} m/s`, W - 24, H - 25);
    }

    function draw() {
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      if (shakeFor > 0) g.translate((Math.random() - 0.5) * 16 * shakeFor, (Math.random() - 0.5) * 16 * shakeFor);
      drawBackground();
      drawGround();
      drawObjects();
      drawCannon();
      drawDummy();
      drawEffects();
      g.restore();
      drawGauges();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    resetRun();
    state = 'menu';
    updateHud();
    showShop({
      text: 'Fire the crash-test dummy as far as you can. Click or press Space to set the angle, again to set the power. In the air, click/Space fires a booster and Shift or ↑ burns jetpack fuel. Spend your cash on upgrades.',
    });

    if (/[?&]debug\b/.test(location.search)) {
      window.__launchLab = {
        get state() { return state; },
        get dummy() { return dummy; },
        get save() { return save; },
        get objects() { return objects; },
        get aimAngle() { return aimAngle; },
        get power() { return power; },
        UPGRADES,
        costOf,
        MAX_LEVEL,
        /**
         * Hitbox probe: fly the dummy from a given state over the given ground objects (no random
         * spawns) for `seconds`, then return what it hit and the callouts it got.
         */
        probe(start, ground, seconds = 1) {
          resetRun();
          objects = ground.map((o) => ({ y: 0, ...o }));
          nextSpawnX = Infinity;
          nextAirX = Infinity;
          Object.assign(dummy, start);
          state = 'flying';
          const dt = 1 / 240;
          for (let t = 0; t < seconds && state === 'flying'; t += dt) {
            stepFlight(dt);
            time += dt;
          }
          const out = { hits: objects.filter((o) => o.used).map((o) => o.kind), callouts: floaters.map((f) => f.text), endReason, x: Math.round(dummy.x), y: Math.round(dummy.y), vy: Math.round(dummy.vy) };
          resetRun();
          state = 'menu';
          return out;
        },
        /** Fly one launch headlessly with the given upgrade levels (balance testing). */
        simulate(levels, { angle = 0.82, pow = 1 } = {}) {
          const real = save;
          save = { ...save, levels: { ...levels } };
          resetRun();
          aimAngle = angle;
          power = pow;
          fire();
          botJet = true;
          let t = 0;
          const dt = 1 / 240;
          while (state === 'flying' && t < 400) {
            if (dummy.vy < 0 && boostsLeft > 0 && !dummy.rolling) useBooster();
            stepFlight(dt);
            t += dt;
            time += dt;
            if (Math.floor(t * 240) % 24 === 0) {
              spawnObjects(dummy.x + W * 2);
              objects = objects.filter((o) => o.x > dummy.x - W);
              particles.length = 0;
              floaters.length = 0;
            }
          }
          const distance = distanceOf(dummy.x);
          const height = Math.floor(maxHeight / PX_PER_M);
          const out = { distance, height, earned: earningsOf(distance, height), coins, gems, t: Math.round(t), shieldsLeft: shields };
          botJet = false;
          save = real;
          resetRun();
          state = 'menu';
          return out;
        },
      };
    }
    return () => {
      persist();
      if (window.__launchLab) delete window.__launchLab;
    };
  },
});
