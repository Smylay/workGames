// Launch Lab: fire a crash-test dummy out of a cannon and see how far it goes. Boosters,
// trampolines and a jetpack help; mud and spikes don't. The sky has four altitude bands, each
// with its own boosts and hazards, and both get stronger (and nastier) the higher you fly.
// Spend the cash on upgrades: every level is a big jump, and priced to match.
WorkGames.registerGame('launch-lab', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/launch-lab/style.css');
    await kit.script('games/launch-lab/pixels.js');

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
      boost: { name: 'Slingshot', info: 'Boost pellets per launch × strength', price: 1.1, values: [1, 1, 2, 2, 3, 3, 4], show: (v, lv) => `${v} × ${mps(BOOST_POWER[lv])}` },
      bounce: { name: 'Springs', info: 'Energy kept on landing', price: 0.8, values: [0.42, 0.5, 0.57, 0.63, 0.68, 0.72, 0.76], show: (v) => `${Math.round(v * 100)}%` },
      jetpack: { name: 'Jetpack', info: 'Thrust time (hold Shift)', price: 1.2, values: [0, 0.8, 1.4, 2, 2.7, 3.4, 4.2], show: (v) => `${v} s` },
      shield: { name: 'Crash Cage', info: 'Hazard hits absorbed per launch', price: 0.9, values: [0, 1, 2, 3, 4, 5, 6], show: (v) => `${v}` },
      luck: { name: 'Lucky Charm', info: 'Share of helpful objects', price: 0.8, values: [0, 1, 2, 3, 4, 5, 6], show: (v) => `${60 + v * 5}%` },
    };
    const BOOST_POWER = [620, 760, 920, 1100, 1300, 1550, 1850]; // by Boosters level
    const MAX_LEVEL = 6;
    // Price of buying level n+1, before each upgrade's own price factor. Set from simulated
    // earnings so each purchase takes about three runs at that stage of the game. Raised 15% when
    // the sky got less crowded (fewer hazards means longer runs) to keep the same pace.
    const LEVEL_COST = [800, 3000, 8600, 17200, 27600, 39000];
    const distanceOf = (x) => Math.max(0, Math.floor((x - CANNON.x) / PX_PER_M));
    const costOf = (id, level) => {
      const raw = LEVEL_COST[level] * UPGRADES[id].price;
      const unit = raw < 1000 ? 10 : raw < 10000 ? 50 : 500;
      return Math.round(raw / unit) * unit;
    };

    // Altitude bands (world px, y up). Higher bands have stronger boosts and nastier hazards.
    // density is the expected number of objects per 400 × 400 px of sky.
    const BANDS = [
      { name: 'Low air', lo: 70, hi: 480, density: 0.4, good: ['balloon', 'balloon', 'coins'], bad: ['bird'] },
      { name: 'Clouds', lo: 480, hi: 1440, density: 0.34, good: ['gust', 'gust', 'coins'], bad: ['storm'] },
      { name: 'Jet stream', lo: 1440, hi: 3200, density: 0.31, good: ['rocket', 'rocket', 'gems'], bad: ['drone'] },
      { name: 'Edge of space', lo: 3200, hi: 32000, density: 0.28, good: ['warp', 'warp', 'gems'], bad: ['junk', 'junk'] },
    ];
    // Air objects: radius, and for the risky rings how often they are unstable (red).
    const RING = { gust: { r: 40 }, rocket: { r: 44, period: 1.6, danger: 0.3 }, warp: { r: 50, period: 1.3, danger: 0.45 } };
    // Helpful ground objects count as soon as the dummy touches what's drawn: half-width and
    // height in px, matching drawObjects. The dummy's body is drawn about 14 px around a point
    // 14 px above dummy.y; its hitbox is that plus 4 px of slack. Hazards (mud, spikes) still need
    // a real landing, so grazing them is a lucky escape rather than an unfair hit.
    const GROUND_PADS = {
      trampoline: { hw: 36, h: 18 },
      boostpad: { hw: 35, h: 6 },
      mine: { hw: 13, h: 20 },
      // Rare ones (see RARE). The geyser's box is its steam column.
      geyser: { hw: 24, h: 130 },
      ramp: { hw: 62, h: 38 },
      relay: { hw: 34, h: 48 },
    };
    const DUMMY_MID = 14;
    // Where the dummy's head, hands and feet are drawn, in buffer px (3 world px) from its chest, v down.
    const DOLL = { head: -7.6, hand: { u: 7.4, v: -4.6 }, foot: { u: 3.2, v: 8.6 } };
    const RAMP_ANGLE = 0.6; // radians, about 34°
    const RELAY_ANGLE = 0.85; // about 49°
    const DUMMY_R = 18;
    // Rare ground boosters: one every few hundred metres, marked by a light beam and an arrow at
    // the screen edge so there's time to steer for them. weight = share of rare spawns.
    const RARE = {
      geyser: { label: 'GEYSER', color: '#8ce0ff', weight: 0.4 },
      ramp: { label: 'STUNT RAMP', color: '#ffd166', weight: 0.35 },
      relay: { label: 'RELAY CANNON', color: '#ff8fab', weight: 0.25 },
    };
    // In-air steering (WASD / arrows). It moves the dummy but never touches its momentum.
    // W and D lean up to `up` / `ahead` px off the natural flight path and settle back when
    // released, so holding them can't stretch a run. S and A drift down / back (px/s) for as
    // long as they're held: they only ever cost height or distance, to line up with a booster.
    const DRIFT = { up: 90, ahead: 110, down: 260, back: 160, ease: 6 };
    // The slingshot drone hovers at a fixed spot on screen and flings boosts at the dummy.
    // A shot hits if you click within hitR px of the dummy's chest, and is a bullseye (stronger
    // boost) within bullseyeR, which is the size of the target printed on it. The pellet flies to
    // the point you clicked, measured from the dummy, so what you click is what you hit.
    const SLING = { x: 66, y: H - 150, speed: 2400, hitR: 28, bullseyeR: 8, bullseye: 1.45 };

    // ================================================================ persistent progress
    let save = { cash: 0, best: 0, runs: 0, levels: {}, ...storage.get('save', {}) };
    const level = (id) => save.levels[id] || 0;
    const stat = (id) => UPGRADES[id].values[level(id)];
    const persist = () => storage.set('save', save);

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: W, height: H, background: '#1e0f1f' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'dist', label: 'Distance', value: '0 m' },
      { id: 'height', label: 'Height', value: '0 m' },
      { id: 'cash', label: 'Cash', value: '$0' },
      { id: 'best', label: 'Best', value: '0 m' },
    ]);
    const overlay = kit.overlay(root);
    root.classList.add('ll-root'); // style.css themes the shared panels for this game only
    signal.addEventListener('abort', () => root.classList.remove('ll-root'));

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
    let botSteer = null; // debug: { x, y } steering held by tests and the balance bot
    let debugClean = false; // debug: hide the HUD, drone, tips, callouts and labels (stage({ clean: true }), for the cover)
    let debugHold = false; // debug: freeze the dummy in place (stage()) while everything else animates
    let camLead = 0.35; // where the camera keeps the dummy across the screen (debug: stage({ lead }))
    let pellets = []; // slingshot shots in flight
    let aimPt = null; // pointer position in canvas coords, once the mouse has moved over it
    let captured = null; // { o, t, speed } while a relay cannon holds the dummy
    let drift = { x: 0, y: 0 }; // S / A drift, px/s
    let lean = { x: 0, y: 0 }; // W / D offset from the flight path, px
    let raresHit = 0;
    let nextRareX = 0;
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
        nextSpawnX += rand(420, 1000) * (1 - luck * 0.04);
        if (x >= nextRareX) {
          // A few hundred metres apart at first, spreading out on long runs so they stay rare.
          nextRareX = x + rand(350, 750) * PX_PER_M * (1 + distanceOf(x) / 2000);
          objects.push({ kind: pickRare(), x, y: 0, w: 80, rare: true });
        } else if (Math.random() < goodShare + 0.02) {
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
    function pickRare() {
      let r = Math.random();
      for (const [kind, spec] of Object.entries(RARE)) if ((r -= spec.weight) < 0) return kind;
      return 'geyser';
    }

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
      pellets = [];
      trail = [];
      captured = null;
      drift = { x: 0, y: 0 };
      lean = { x: 0, y: 0 };
      raresHit = 0;
      nextSpawnX = 520;
      nextAirX = 0;
      nextRareX = CANNON.x + rand(150, 300) * PX_PER_M;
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
      else if (state === 'flying') sling(aimPt);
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
      firedAt = time;
      fxBoom(dummy.x, dummy.y, 7);
      fxPuffs(dummy.x, dummy.y, 6, '#c9ccd6', 16, 4);
      shakeFor = Math.max(shakeFor, 0.2);
    }

    /** Screen position of the dummy's chest (the printed target). */
    const chest = () => ({ x: sx(dummy.x), y: sy(dummy.y) - DUMMY_MID - groundLift(dummy) });

    /**
     * How far (world px) the picture is raised so no part of the dummy sinks into the ground. Its
     * head and limbs reach further than DUMMY_MID, so near the ground it tumbles over them. Only
     * the drawing and the click target use this; physics doesn't.
     */
    function groundLift(d) {
      const c = Math.cos(d.angle);
      const s = Math.sin(d.angle);
      const below = (u, v, r) => (v * c - u * s) * 3 + r * 3;
      let lowest = Math.max(16, below(0, DOLL.head, 4.3));
      for (const { u, v } of [DOLL.hand, DOLL.foot]) lowest = Math.max(lowest, below(-u, v, 2), below(u, v, 2));
      return Math.max(0, lowest - DUMMY_MID - d.y);
    }

    /**
     * Fling a boost pellet from the drone at a point on screen (canvas coords). Whether it hits
     * is decided by where that point is relative to the dummy right now; the pellet then flies to
     * that same spot on the dummy, so the shot lands where you clicked even if the dummy moves.
     * With no pointer yet (keyboard only), it aims at the middle of the dummy.
     */
    function sling(at) {
      if (state !== 'flying' || boostsLeft <= 0 || captured) return;
      boostsLeft -= 1;
      const c = chest();
      const target = at || { x: c.x + 3, y: c.y + 12 };
      const off = { x: target.x - c.x, y: target.y - c.y };
      const miss = Math.hypot(off.x, off.y);
      const from = { x: SLING.x + 22, y: SLING.y - 18 };
      const travel = Math.max(0.06, Math.hypot(target.x - from.x, target.y - from.y) / SLING.speed);
      pellets.push({ from, off, t: 0, travel, hit: miss <= SLING.hitR, bullseye: miss <= SLING.bullseyeR, trail: [] });
      slingKick = 0.15;
      updateHud();
    }

    /** A pellet reached the dummy. */
    function applyBoost(bullseye) {
      const p = BOOST_POWER[level('boost')] * (bullseye ? SLING.bullseye : 1);
      dummy.rolling = false;
      dummy.vy = Math.max(dummy.vy, 0) + p;
      dummy.vx += p * 0.42;
      dummy.spin += 6;
      burst(dummy.x, dummy.y + DUMMY_MID, '#ff6b35', bullseye ? 40 : 22, bullseye ? 320 : 220);
      if (bullseye) {
        burst(dummy.x, dummy.y + DUMMY_MID, '#ffe066', 24, 260);
        float('BULLSEYE!', '#ffe066');
        fxShock(dummy.x, dummy.y + DUMMY_MID, 14, '#ffd23f');
        shakeFor = Math.max(shakeFor, 0.2);
      } else float('BOOST!', '#ff9f1c');
    }

    function updatePellets(dt) {
      for (const pl of pellets) {
        pl.t += dt;
        if (pl.done) {
          // A miss carries on past the dummy in a straight line and fades.
          pl.x += pl.vx * dt;
          pl.y += pl.vy * dt;
        } else {
          const k = Math.min(1, pl.t / pl.travel);
          const c = chest();
          // From the drone (fixed on screen) to the aimed spot on the dummy (moves with it).
          pl.x = pl.from.x + (c.x + pl.off.x - pl.from.x) * k;
          pl.y = pl.from.y + (c.y + pl.off.y - pl.from.y) * k;
          if (k >= 1) {
            pl.done = true;
            if (pl.hit) {
              if (state === 'flying' && !captured) applyBoost(pl.bullseye);
            } else {
              pl.vx = (pl.x - pl.from.x) / pl.travel;
              pl.vy = (pl.y - pl.from.y) / pl.travel;
              floaters.push({ text: 'MISS', color: '#dee2e6', x: dummy.x, y: dummy.y + 40, t: 0 });
            }
          }
        }
        pl.trail.push({ x: pl.x, y: pl.y });
        if (pl.trail.length > 6) pl.trail.shift();
      }
      pellets = pellets.filter((pl) => !pl.done || (!pl.hit && pl.t < pl.travel + 0.3));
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
    /** Held steering keys as { x, y } in -1..1 (y up). */
    function steering() {
      if (botSteer) return botSteer;
      return {
        x: (keys.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (keys.isDown('KeyA', 'ArrowLeft') ? 1 : 0),
        y: (keys.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (keys.isDown('KeyS', 'ArrowDown') ? 1 : 0),
      };
    }

    function stepFlight(dt) {
      const d = dummy;
      if (captured) {
        // Inside a relay cannon: hold still while it swings round, then fire.
        captured.t -= dt;
        d.x = captured.o.x + 8;
        d.y = 30;
        if (captured.t <= 0) {
          const o = captured.o;
          // Fires you again like the lab cannon at full power, or keeps your speed if that's more.
          const speed = Math.max(captured.speed, stat('cannon'));
          d.x = o.x + Math.cos(RELAY_ANGLE) * 46;
          d.y = 30 + Math.sin(RELAY_ANGLE) * 46;
          d.vx = Math.cos(RELAY_ANGLE) * speed;
          d.vy = Math.sin(RELAY_ANGLE) * speed;
          d.spin = 9;
          captured = null;
          burst(d.x, d.y, '#ffd166', 30, 300);
          burst(d.x, d.y, '#9a9a9a', 16, 140);
          fxBoom(d.x, d.y, 10);
          fxPuffs(d.x, d.y, 6, '#c9ccd6', 18, 5);
          hitStop(0.05);
          flash();
          shakeFor = 0.3;
        }
        return;
      }
      const jet = fuel > 0 && (botJet || keys.isDown('ShiftLeft', 'ShiftRight')) && !d.rolling;
      if (jet) {
        fuel = Math.max(0, fuel - dt);
        d.vx += 320 * dt;
        d.vy += 1250 * dt;
        if (Math.random() < 0.7) particles.push({ x: d.x - 8, y: d.y - 10, vx: rand(-60, 20) - d.vx * 0.1, vy: rand(-260, -160), life: 0.3, color: '#ffb703' });
      }
      const steer = steering();
      const free = !d.rolling;
      const ease = Math.min(1, DRIFT.ease * dt);
      const leanTo = { x: free && steer.x > 0 ? DRIFT.ahead : 0, y: free && steer.y > 0 ? DRIFT.up : 0 };
      const driftTo = { x: free && steer.x < 0 ? -Math.min(DRIFT.back, Math.max(0, d.vx - 60)) : 0, y: free && steer.y < 0 ? -DRIFT.down : 0 };
      for (const k of ['x', 'y']) {
        const next = lean[k] + (leanTo[k] - lean[k]) * ease;
        d[k] += next - lean[k];
        lean[k] = next;
        drift[k] += (driftTo[k] - drift[k]) * ease;
        d[k] += drift[k] * dt;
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
      if (d.y < GROUND_PADS.geyser.h + DUMMY_R) {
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
          fxPuffs(d.x, 4, 5, '#7a4a2a', 20, 3);
          float('SPLAT', '#c9a27a');
          return;
        }
        if (hit && hit.kind === 'spikes') {
          d.vx = 0;
          d.vy = 0;
          d.spin = 0;
          endReason = 'Landed on spikes';
          burst(d.x, 10, '#fff', 14, 140);
          fxShock(d.x, 6, 16, '#c8323c', true);
          hitStop(0.08);
          shakeFor = 0.35;
          return finishRun();
        }
        if (d.vy < -140) {
          d.vy = -d.vy * stat('bounce');
          d.vx *= 0.84;
          d.spin = d.vx / 60;
          bounces += 1;
          burst(d.x, 0, '#8b6b47', 8, 90);
          fxPuffs(d.x, 2, 3, '#cdb8a2', 14, 3);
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

    /** Trampoline, boost pad, mine or one of the rare boosters. */
    function groundBoost(o, d) {
      d.rolling = false;
      bounces += 1;
      const speed = Math.hypot(d.vx, d.vy);
      if (RARE[o.kind]) raresHit += 1;
      if (o.kind === 'geyser') {
        o.used = true;
        d.vy = 1500;
        d.vx = Math.max(d.vx, 300);
        burst(o.x, 30, '#e7f8ff', 50, 420);
        fxShock(o.x, 10, 26, '#9ff0ff', true);
        fxPuffs(o.x, 20, 8, '#fff6dc', 24, 6);
        float('GEYSER!', RARE.geyser.color);
        shakeFor = 0.3;
      } else if (o.kind === 'ramp') {
        o.used = true;
        const s = Math.max(speed, 800) + 500;
        d.vx = Math.cos(RAMP_ANGLE) * s;
        d.vy = Math.sin(RAMP_ANGLE) * s;
        d.y = Math.max(d.y, 0);
        burst(o.x + 50, 40, '#ffd166', 34, 300);
        fxPuffs(o.x + 40, 10, 5, '#cdb8a2', 30, 4);
        float('RAMP JUMP!', RARE.ramp.color);
      } else if (o.kind === 'relay') {
        o.used = true;
        captured = { o, t: 0.55, speed };
        d.vx = 0;
        d.vy = 0;
        d.spin = 0;
        float('RELAY CANNON!', RARE.relay.color);
      } else if (o.kind === 'trampoline') {
        d.vy = Math.max(900, Math.abs(d.vy) * 1.1);
        d.vx *= 1.06;
        o.used = 0.3;
        float('BOING!', '#4cc9f0');
        fxShock(o.x, 8, 18, '#9ff0ff', true);
        fxPuffs(o.x, 2, 3, '#cdb8a2', 24, 3);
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
        fxBoom(d.x, 12, 22);
        fxBoom(d.x - 24, 30, 12, 0.08);
        fxBoom(d.x + 36, 2, 9, 0.14); // well below the other one: level, the pair looked like eyes
        fxShock(d.x, 10, 40, '#ffe9b0');
        hitStop(0.09);
        flash();
        float('KABOOM!', '#ff6b35');
        shakeFor = 0.4;
      }
    }

    /** A hazard: the crash cage absorbs it if it has charges left. */
    function hazard(o, d, text, apply) {
      if (shields > 0) {
        shields -= 1;
        burst(d.x, d.y, '#74c0fc', 24, 220);
        fxShock(d.x, d.y + DUMMY_MID, 16, '#9ff0ff');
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
          fxShock(o.x, o.y, 14, '#ff6fa5');
          float('POP!', '#f72585');
          break;
        case 'gust':
          d.vx += 650;
          d.vy = Math.max(d.vy, 0) + 260;
          burst(o.x, o.y, '#e9ecef', 18, 200);
          fxPuffs(o.x, o.y, 5, '#fff6dc', 20, 4);
          float('TAILWIND!', '#e9ecef');
          break;
        case 'rocket':
        case 'warp': {
          const big = o.kind === 'warp';
          if (ringHot(o)) {
            burst(o.x, o.y, '#ff4d4d', 40, 360);
            fxBoom(o.x, o.y, big ? 16 : 12);
            hitStop(0.06);
            flash();
            hazard(o, d, big ? 'WARP MELTDOWN!' : 'RING EXPLODED!', () => {
              d.vx *= big ? 0.2 : 0.35;
              d.vy = big ? -1400 : -900;
            });
          } else {
            d.vx += big ? 2600 : 1300;
            d.vy = Math.max(d.vy, 0) + (big ? 320 : 460);
            burst(o.x, o.y, big ? '#4cc9f0' : '#46d369', 34, 320);
            fxShock(o.x, o.y, big ? 30 : 24, big ? '#9ff0ff' : '#6dff96');
            hitStop(0.03);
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
          if (!shields) flash();
          hazard(o, d, 'ZAPPED!', () => {
            d.vx *= 0.45;
            d.vy = Math.min(d.vy, -450);
          });
          break;
        case 'drone':
          burst(o.x, o.y, '#adb5bd', 26, 260);
          fxBoom(o.x, o.y, 8);
          hazard(o, d, 'DRONE CRASH!', () => {
            d.vx *= 0.3;
            d.vy = Math.min(d.vy, -700);
            boostsLeft = Math.max(0, boostsLeft - 1);
          });
          break;
        case 'junk':
          burst(o.x, o.y, '#ced4da', 40, 300);
          fxBoom(o.x, o.y, 11);
          hitStop(0.06);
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
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (state === 'flying' || state === 'aim' || state === 'power') pause();
        return;
      }
      // Space / Enter: set the angle, then the power; in flight, sling a boost at the pointer.
      if ((event.code === 'Space' || event.code === 'Enter') && !event.repeat && !overlay.visible) primary();
    });
    view.canvas.addEventListener('pointermove', (event) => (aimPt = view.toWorld(event.clientX, event.clientY)), { signal });
    view.canvas.addEventListener(
      'pointerdown',
      (event) => {
        aimPt = view.toWorld(event.clientX, event.clientY);
        if (!overlay.visible) primary();
      },
      { signal },
    );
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
    let slingKick = 0; // the drone's recoil after a shot
    function update(dt) {
      clock += dt;
      flashFor = Math.max(0, flashFor - dt);
      if (freeze > 0) {
        // Hit-stop: the action holds still while the blast itself keeps growing.
        freeze -= dt;
        for (const p of particles) if (p.k === 'boom' || p.k === 'shock') p.life -= dt;
        particles = particles.filter((p) => p.life > 0);
        return;
      }
      time += dt;
      slingKick = Math.max(0, slingKick - dt);
      updatePellets(dt);
      view.canvas.style.cursor = state === 'flying' ? 'crosshair' : '';
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy -= (p.g ?? 600) * dt;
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
        const steps = debugHold ? 0 : Math.ceil(dt / (1 / 240));
        for (let i = 0; i < steps && state === 'flying'; i++) stepFlight(dt / steps);
        if (!captured) trail.push({ x: dummy.x, y: dummy.y });
        if (trail.length > 16 || captured) trail.shift();
        // Little puffs of air from the side you're steering away from.
        const steer = steering();
        if ((steer.x || steer.y) && !dummy.rolling && !captured && Math.random() < 0.6) {
          particles.push({ x: dummy.x - steer.x * 16, y: dummy.y + DUMMY_MID - steer.y * 16, vx: dummy.vx * 0.9 - steer.x * 160 + rand(-30, 30), vy: dummy.vy * 0.9 - steer.y * 160 + rand(-30, 30), life: 0.22, color: '#e9f5ff' });
        }
        if (!debugHold) {
          spawnObjects(dummy.x + W * 2);
          objects = objects.filter((o) => o.x > dummy.x - W);
        }
        updateHud();
      } else if (state === 'done') {
        endTimer -= dt;
        if (endTimer <= 0) {
          state = 'menu';
          results();
        }
      }
      if (dummy) {
        const targetX = state === 'aim' || state === 'power' ? 0 : dummy.x - W * camLead;
        camX += (Math.max(0, targetX) - camX) * Math.min(1, dt * 6);
        const targetY = Math.max(0, dummy.y - H * 0.45);
        camY += (targetY - camY) * Math.min(1, dt * 8);
        const minScreenY = 90; // keep the dummy at least this far below the top edge
        if (sy(dummy.y) < minScreenY) camY = dummy.y - (GROUND - minScreenY);
        const maxScreenX = W - 160;
        if (sx(dummy.x) > maxScreenX) camX = dummy.x - maxScreenX;
      }
    }

    // ================================================================ drawing (pixel art)
    // The world is drawn into a 320 × 180 buffer, one buffer pixel to 3 × 3 world px, using only
    // the palette in pixels.js, then scaled up without smoothing. Game logic stays in world px:
    // nothing below changes what happens, only how it looks.
    const PX = WorkGames.launchLabPixels;
    const { PAL } = PX;
    const BW = W / 3;
    const BH = H / 3;
    const GYB = Math.round(GROUND / 3); // buffer row of the ground when the camera is at ground level
    const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const buf = canvasOf(BW, BH);
    const b = buf.getContext('2d');
    const glowBuf = canvasOf(BW / 4, BH / 4); // a tiny copy added back on top, so bright pixels glow
    const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let ccx = 0; // camera in buffer px, snapped each frame so everything moves in whole pixels together
    let ccy = 0;
    const bx = (x) => Math.round(x / 3) - ccx;
    const by = (y) => GYB - Math.round(y / 3) + ccy;
    const mod = (a, n) => ((a % n) + n) % n;
    const seeded = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    let clock = 0; // seconds, running even through a hit-stop
    let frame = 0; // the clock in 60ths of a second, so blinking looks the same on any monitor
    let flashFor = 0; // seconds of whole-screen white flash left
    let flashedAt = -9;
    let freeze = 0; // hit-stop: seconds the action holds still on a big hit
    let firedAt = -9;
    let trail = []; // recent dummy positions (world px) for the pixel trail

    // ---------------------------------------------------------------- one-off art
    // Sky: one tall strip from the sunset horizon up to space, scrolled slowly as the camera climbs.
    const STRIP_H = 1700;
    const SKY_PARALLAX = 0.15;
    const SKY_STOPS = [[0, PAL.peach], [34, PAL.coral], [80, PAL.mauve], [128, PAL.purple], [190, PAL.blue], [300, PAL.navy2], [460, PAL.deep], [680, PAL.night]];
    const sky = canvasOf(BW, STRIP_H);
    {
      const g2 = sky.getContext('2d');
      const img = g2.createImageData(BW, STRIP_H);
      const d = img.data;
      const rgbs = new Map();
      const put = (x, y, hex) => {
        if (x < 0 || y < 0 || x >= BW || y >= STRIP_H) return;
        if (!rgbs.has(hex)) rgbs.set(hex, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
        const c = rgbs.get(hex);
        const i = (y * BW + x) * 4;
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = 255;
      };
      for (let y = 0; y < STRIP_H; y++) {
        const hgt = STRIP_H - 1 - y;
        let s = 0;
        while (s < SKY_STOPS.length - 2 && hgt >= SKY_STOPS[s + 1][0]) s++;
        const [h0, c0] = SKY_STOPS[s];
        const [h1, c1] = SKY_STOPS[s + 1];
        const f = clamp((hgt - h0) / (h1 - h0), 0, 1);
        for (let x = 0; x < BW; x++) put(x, y, f > PX.threshold(x, y) ? c1 : c0);
      }
      const r = seeded(7);
      for (let i = 0; i < 1600; i++) {
        const hgt = 140 + r() * (STRIP_H - 150);
        const x = Math.floor(r() * BW);
        if (r() < (hgt - 140) / 520) put(x, STRIP_H - 1 - Math.round(hgt), r() < 0.25 ? PAL.mist : PAL.snow);
      }
      // The sun with a stepped halo, sitting just above the horizon.
      const sunY = STRIP_H - 1 - 69;
      for (let y = -26; y <= 26; y++) for (let x = -26; x <= 26; x++) {
        const dd = Math.hypot(x, y);
        if (dd < 15) put(240 + x, sunY + y, PAL.snow);
        else if (dd < 20 && (x + y) % 2 === 0) put(240 + x, sunY + y, PAL.cream);
        else if (dd < 26 && x % 2 === 0 && y % 2 === 0) put(240 + x, sunY + y, PAL.glow);
      }
      // A moon, then a ringed planet up in the dark.
      const moonY = STRIP_H - 1 - 520;
      for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
        if (Math.hypot(x, y) > 6) continue;
        const crater = Math.hypot(x + 2, y - 1) < 1.6 || Math.hypot(x - 2, y + 3) < 1.2 || Math.hypot(x - 3, y - 2) < 1;
        put(60 + x, moonY + y, crater ? PAL.mist : PAL.snow);
      }
      const plY = STRIP_H - 1 - 980;
      const ringPx = (front) => {
        for (let i = 0; i < 160; i++) {
          const a = (i / 160) * Math.PI * 2;
          const y = Math.round(Math.sin(a) * 4);
          if (front !== y >= 0) continue;
          put(250 + Math.round(Math.cos(a) * 22), plY + y, PAL.cream);
        }
      };
      ringPx(false);
      for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
        const dd = Math.hypot(x, y);
        if (dd > 12) continue;
        put(250 + x, plY + y, x + y * 0.4 > 4 ? PAL.grape : y % 5 === 0 ? PAL.pink : PAL.violet);
      }
      ringPx(true);
      g2.putImageData(img, 0, 0);
    }

    // Backdrop layers: 640-px tiles that repeat sideways, each with its own parallax.
    const LAYER_W = 640;
    function layer(height, paint) {
      const c = canvasOf(LAYER_W, height);
      paint(c.getContext('2d'), height);
      return c;
    }
    const mesas = layer(44, (g2, hh) => {
      const r = seeded(3);
      g2.fillStyle = PAL.rose;
      for (let x0 = 30; x0 < LAYER_W - 140;) {
        const w = 40 + Math.floor(r() * 70);
        const tall = 12 + Math.floor(r() * 20);
        for (let y = 0; y < tall; y++) {
          const grow = Math.round(y * 0.45);
          g2.fillRect(x0 - grow, hh - 4 - tall + y, w + grow * 2, 1);
        }
        x0 += w + 40 + Math.floor(r() * 60);
      }
      g2.fillRect(0, hh - 4, LAYER_W, 4);
      g2.fillStyle = PAL.haze;
      for (let y = hh - 16; y < hh; y++) for (let x = 0; x < LAYER_W; x++) if ((x + y) % 2 === 0 && (y > hh - 9 || x % 4 === 0)) g2.fillRect(x, y, 1, 1);
    });
    const plant = layer(54, (g2, hh) => {
      g2.fillStyle = PAL.sil;
      const base = hh - 3;
      // Test tower with a widening base.
      g2.fillRect(49, base - 41, 3, 41);
      g2.fillRect(45, base - 45, 11, 4);
      for (let y = 0; y < 41; y++) {
        const w = Math.round(y * 0.12);
        g2.fillRect(50 - w, base - 41 + y, 1 + w * 2, 1);
      }
      // Hangar.
      for (let y = 0; y < 14; y++) {
        const w = Math.round(Math.sqrt(1 - ((14 - y) / 14) ** 2) * 30);
        g2.fillRect(213 - w, base - 14 + y, w * 2, 1);
      }
      // Water tower.
      g2.fillRect(253, base - 20, 2, 20);
      g2.fillRect(248, base - 20, 1, 20);
      g2.fillRect(260, base - 20, 1, 20);
      g2.fillRect(247, base - 27, 15, 6);
      g2.fillRect(249, base - 29, 11, 2);
      // Radar dish on a mast, and a long low bunker.
      g2.fillRect(430, base - 22, 2, 22);
      for (let i = -6; i <= 6; i++) g2.fillRect(431 + i, base - 26 + Math.round((i * i) / 8), 1, 2);
      g2.fillRect(500, base - 6, 70, 6);
      g2.fillRect(506, base - 8, 58, 2);
      for (let i = 0; i < 4; i++) g2.fillRect(590 + i * 10, base - 10 - i * 3, 2, 10 + i * 3);
      g2.fillRect(0, base, LAYER_W, 3);
    });
    const dunes = layer(10, (g2, hh) => {
      const r = seeded(9);
      let h = 4;
      g2.fillStyle = PAL.dusk;
      for (let x = 0; x < LAYER_W; x++) {
        h = clamp(h + (r() - 0.5) * 1.2, 1, 7);
        // Ease back to the start height near the seam so the tile repeats without a step.
        const k = x > LAYER_W - 40 ? (x - (LAYER_W - 40)) / 40 : 0;
        const hgt = Math.round(h * (1 - k) + 4 * k);
        g2.fillRect(x, hh - hgt, 1, hgt);
      }
    });

    // Ground: a 368-px tile (both the concrete joints and the hazard stripes repeat inside it).
    const GT_W = 368;
    const GT_H = 24;
    const groundTile = canvasOf(GT_W, GT_H);
    {
      const g2 = groundTile.getContext('2d');
      const r = seeded(5);
      g2.fillStyle = PAL.light;
      g2.fillRect(0, 0, GT_W, 1);
      g2.fillStyle = PAL.concrete;
      g2.fillRect(0, 1, GT_W, 3);
      g2.fillStyle = PAL.joint;
      for (let x = 0; x < GT_W; x += 23) g2.fillRect(x, 1, 1, 3);
      for (let y = 4; y < 7; y++) for (let x = 0; x < GT_W; x++) {
        g2.fillStyle = (x + y) % 8 < 4 ? PAL.hazard : PAL.black;
        g2.fillRect(x, y, 1, 1);
      }
      const dirt = [PAL.dirt, PAL.dirt2, PAL.dirt3];
      for (let y = 7; y < GT_H; y++) for (let x = 0; x < GT_W; x++) {
        const f = ((y - 7) / (GT_H - 7)) * 2;
        const i = Math.min(1, Math.floor(f));
        g2.fillStyle = f - i > PX.threshold(x, y) ? dirt[i + 1] : dirt[i];
        g2.fillRect(x, y, 1, 1);
      }
      for (let i = 0; i < 90; i++) {
        g2.fillStyle = r() < 0.5 ? PAL.dirt3 : PAL.clay;
        g2.fillRect(Math.floor(r() * GT_W), 9 + Math.floor(r() * 14), r() < 0.3 ? 2 : 1, 1);
      }
    }

    const clouds = Array.from({ length: 36 }, (_, i) => {
      const r = seeded(100 + i * 7);
      return { x: r() * 1400, alt: 420 + r() * 2100, s: r() < 0.35 ? 2 : 1, w: 14 + Math.floor(r() * 14) };
    });

    // ---------------------------------------------------------------- effects
    // Extra particle kinds on top of burst(): boom (layered explosion), shock (expanding ring) and
    // puff (dithered smoke). R and sizes are in buffer px; positions in world px.
    function fxBoom(x, y, R, delay = 0) {
      const life = 0.5 + R / 50;
      particles.push({ k: 'boom', x, y, vx: 0, vy: 0, g: 0, R, delay, life: life + delay, max: life + delay });
    }
    function fxShock(x, y, R, color, flat = false) {
      particles.push({ k: 'shock', x, y, vx: 0, vy: 0, g: 0, R, c: PX.nearest(color), flat, life: 0.4, max: 0.4 });
    }
    function fxPuffs(x, y, n, color, spread = 20, size = 4) {
      for (let i = 0; i < n; i++) {
        const life = rand(0.5, 0.95);
        particles.push({ k: 'puff', x: x + rand(-spread, spread), y: y + rand(0, spread * 0.4), vx: rand(-60, 60), vy: rand(10, 80), g: -30, r0: size * 0.5, r1: size * rand(1.1, 1.6), c: PX.nearest(color), life, max: life });
      }
    }
    const hitStop = (s) => (freeze = Math.max(freeze, s));
    /** A blink of white (a frame or two). Never more than two a second, and none with reduced motion. */
    function flash() {
      if (reducedMotion || clock - flashedAt < 0.5) return;
      flashedAt = clock;
      flashFor = 1 / 60;
    }

    function drawParticles() {
      for (const p of particles) {
        const x = bx(p.x);
        const y = by(p.y);
        if (x < -40 || x > BW + 40 || y < -40 || y > BH + 40) continue;
        if (!p.k) {
          if (!p.c) (p.c = PX.nearest(p.color)), (p.s = Math.random() < 0.3 ? 2 : 1);
          PX.rect(b, x, y, p.s, p.s, p.c);
        } else if (p.k === 'boom') {
          const age = p.max - p.life - p.delay;
          if (age < 0) continue;
          const k = age / (p.max - p.delay);
          const steps = [PAL.snow, PAL.sand, PAL.orange, PAL.wine, PAL.plum, PAL.dusk];
          const R = p.R * Math.min(1, 0.4 + k * 4) * (1 + k * 0.3); // starts big, so the hit-stop has something to show
          const st = Math.min(3, Math.floor(k * 4));
          const cy = y - Math.round(k * p.R * 0.4);
          const lumps = (rr, col) => {
            PX.disc(b, x, cy, Math.round(rr * 0.7), col);
            for (let i = 0; i < 7; i++) {
              const an = (i / 7) * Math.PI * 2 + p.R;
              PX.disc(b, x + Math.cos(an) * rr * 0.5, cy + Math.sin(an) * rr * 0.45, Math.round(rr * 0.42), col);
            }
          };
          lumps(R, steps[st + 2]);
          lumps(R * 0.75, steps[st + 1]);
          if (k < 0.6) lumps(R * 0.45, steps[st]);
        } else if (p.k === 'shock') {
          const k = 1 - p.life / p.max;
          const r = p.R * (1 - (1 - k) ** 3);
          PX.ring(b, x, y, r, p.flat ? r * 0.3 : r, k < 0.6 ? p.c : PAL.mist, k > 0.5 ? (i) => i % 2 === 1 : null);
        } else if (p.k === 'puff') {
          const k = 1 - p.life / p.max;
          PX.ditherDisc(b, x, y, p.r0 + (p.r1 - p.r0) * k, p.c, 1.05 - k);
        }
      }
    }

    function drawFloaters() {
      for (const f of floaters) {
        if (f.t > 0.75 && frame % 4 < 2) continue; // blink out
        const y = by(f.y) - 6 - Math.round(f.t * 13) - (f.t < 0.06 ? 2 : 0);
        PX.text(b, f.text, bx(f.x), y, PX.nearest(f.color), { scale: 2, align: 'center', outline: PAL.ink });
      }
    }

    // ---------------------------------------------------------------- backdrop
    function drawLayer(img, fx, fy, base) {
      const top = GYB + Math.round(ccy * fy) - img.height;
      if (top >= BH) return;
      const ox = -mod(Math.round(ccx * fx), LAYER_W);
      b.drawImage(img, ox, top);
      b.drawImage(img, ox + LAYER_W, top);
      const bottom = top + img.height;
      if (bottom < BH) PX.rect(b, 0, bottom, BW, BH - bottom, base);
    }

    function drawCloud(x, y, w, s, top, under) {
      PX.rect(b, x, y, w * s, 3 * s, top);
      PX.rect(b, x + 3 * s, y - 3 * s, Math.floor(w * 0.45) * s, 3 * s, top);
      PX.rect(b, x + Math.floor(w * 0.5) * s, y - 5 * s, Math.floor(w * 0.3) * s, 5 * s, top);
      PX.rect(b, x + 2 * s, y + 3 * s, (w - 4) * s, s, under);
    }

    function drawBackground() {
      const skyTop = clamp(STRIP_H - BH - Math.round(ccy * SKY_PARALLAX), 0, STRIP_H - BH);
      b.drawImage(sky, 0, skyTop, BW, BH, 0, 0, BW, BH);
      drawLayer(mesas, 0.08, 0.35, PAL.rose);
      drawLayer(plant, 0.22, 0.55, PAL.sil);
      if (Math.sin(time * 5) > 0) {
        // Beacon on the test tower.
        const top = GYB + Math.round(ccy * 0.55) - plant.height;
        const ox = -mod(Math.round(ccx * 0.22), LAYER_W);
        for (const o of [ox, ox + LAYER_W]) {
          PX.rect(b, o + 50, top + 4, 1, 2, PAL.wine);
          PX.rect(b, o + 49, top + 3, 3, 1, PAL.pink);
        }
      }
      for (const c of clouds) {
        const x = mod(Math.round(c.x - ccx * 0.5), 1400) - 60;
        if (x > BW) continue;
        const y = GYB - Math.round((c.alt / 3) * 0.7) + Math.round(ccy * 0.7);
        if (y < -20 || y > BH + 10) continue;
        const [top, under] = c.alt < 800 ? [PAL.cloudA, PAL.cloudB] : c.alt < 1800 ? [PAL.cloudC, PAL.cloudD] : [PAL.cloudE, PAL.cloudF];
        drawCloud(x, y, c.w, c.s, top, under);
      }
      drawLayer(dunes, 0.45, 0.85, PAL.dusk);
    }

    function drawGround() {
      const gr = by(0);
      if (gr >= BH) return;
      const ox = -mod(ccx, GT_W);
      b.drawImage(groundTile, ox, gr);
      b.drawImage(groundTile, ox + GT_W, gr);
      if (gr + GT_H < BH) PX.rect(b, 0, gr + GT_H, BW, BH - gr - GT_H, PAL.dirt3);
      // Distance markers every 50 m.
      const step = 50 * PX_PER_M;
      for (let x = CANNON.x + Math.floor(camX / step) * step; x < camX + W + step; x += step) {
        if (x <= CANNON.x) continue;
        const px = bx(x);
        PX.rect(b, px, gr + 7, 1, 3, PAL.light);
        if (!debugClean) PX.text(b, `${(x - CANNON.x) / PX_PER_M}M`, px, gr + 12, PAL.concrete, { align: 'center' });
      }
      if (save.best > 0) {
        const px = bx(CANNON.x + save.best * PX_PER_M);
        if (px > -20 && px < BW + 4) {
          PX.rect(b, px, gr - 20, 1, 20, PAL.snow);
          PX.rect(b, px + 1, gr - 20, 18, 8, PAL.wine);
          PX.text(b, 'BEST', px + 3, gr - 19, PAL.snow);
        }
      }
    }

    // ---------------------------------------------------------------- objects
    function drawBeam(o) {
      const x = bx(o.x);
      const gr = by(0);
      if (x < -10 || x > BW + 10 || gr < -10) return;
      const col = PX.nearest(RARE[o.kind].color);
      const pulse = 0.4 + Math.sin(time * 4 + o.x) * 0.12;
      b.fillStyle = col;
      for (let y = 0; y < 150; y++) {
        const amount = pulse * (1 - y / 150) * (1 - y / 150);
        for (let dx = -6; dx <= 6; dx++) {
          const edge = 1 - Math.abs(dx) / 7;
          if (PX.threshold(x + dx, gr - y + (frame >> 2)) < amount * edge) b.fillRect(x + dx, gr - 1 - y, 1, 1);
        }
      }
    }

    function drawObjects() {
      for (const o of objects) if (o.rare && !o.used) drawBeam(o);
      const gr = by(0);
      for (const o of objects) {
        const x = bx(o.x);
        if (x < -30 || x > BW + 30) continue;
        const y = by(o.y);
        if (y < -40 || y > BH + 60) continue;
        if (o.rare) drawRare(o, x, gr);
        else if (o.y > 0) drawAirObject(o, x, y);
        else drawGroundObject(o, x, gr);
      }
    }

    function drawGroundObject(o, x, gr) {
      if (o.kind === 'trampoline') {
        const sq = typeof o.used === 'number' && o.used > 0 ? 2 : 0;
        PX.rect(b, x - 11, gr - 4, 2, 4, PAL.navy);
        PX.rect(b, x + 9, gr - 4, 2, 4, PAL.navy);
        for (let i = -9; i <= 9; i += 3) PX.rect(b, x + i, gr - 4 + (i % 2 ? 0 : 1), 1, 1, PAL.mist);
        PX.rect(b, x - 12, gr - 6, 1, 3, PAL.ink);
        PX.rect(b, x + 12, gr - 6, 1, 3, PAL.ink);
        PX.rect(b, x - 11, gr - 6 + sq, 23, 1, PAL.ice);
        PX.rect(b, x - 11, gr - 5 + sq, 23, 1, PAL.sky);
      } else if (o.kind === 'boostpad') {
        PX.rect(b, x - 12, gr - 2, 24, 1, o.used ? PAL.leaf : PAL.lime);
        PX.rect(b, x - 12, gr - 1, 24, 1, o.used ? PAL.dusk : PAL.leaf);
        if (!o.used) for (let i = 0; i < 3; i++) {
          const cx = x - 10 + mod(Math.floor(time * 14) + i * 8, 22);
          PX.rect(b, cx, gr - 2, 1, 1, PAL.snow);
          PX.rect(b, cx + 1, gr - 1, 1, 1, PAL.snow);
        }
      } else if (o.kind === 'mine' && !o.used) {
        PX.ellipse(b, x, gr - 2, 4, 3, PAL.ink);
        PX.rect(b, x - 4, gr - 1, 9, 1, PAL.hazard);
        PX.rect(b, x - 2, gr - 4, 2, 1, PAL.slate);
        const on = Math.floor(time * 4) % 2;
        PX.rect(b, x, gr - 6, 1, 1, on ? PAL.wine : PAL.plum);
        if (on) {
          PX.rect(b, x - 1, gr - 6, 1, 1, PAL.orange);
          PX.rect(b, x + 1, gr - 6, 1, 1, PAL.orange);
        }
      } else if (o.kind === 'mud') {
        PX.rect(b, x - 18, gr - 1, 36, 2, PAL.ink);
        PX.rect(b, x - 16, gr - 2, 32, 2, PAL.mud);
        PX.rect(b, x - 12, gr - 3, 22, 1, PAL.mud);
        PX.rect(b, x - 9, gr - 2, 8, 1, PAL.mudlight);
        const k = (time * 0.8 + o.x) % 1;
        const bxp = x - 8 + Math.floor(mod(o.x, 16));
        if (k < 0.6) PX.rect(b, bxp, gr - 3 - Math.floor(k * 4), 1, 1, PAL.mudlight);
        else PX.ring(b, bxp, gr - 5, 1.5, 1, PAL.mudlight);
      } else if (o.kind === 'spikes') {
        for (let k = -8; k <= 8; k += 4) {
          for (let j = 0; j < 7; j++) {
            const half = j < 3 ? 1 : 0;
            PX.rect(b, x + k - half, gr - 1 - j, half * 2 + 1, 1, j >= 5 ? PAL.snow : PAL.mist);
            if (j < 4) PX.rect(b, x + k + half, gr - 1 - j, 1, 1, PAL.slate);
          }
        }
        PX.rect(b, x - 10, gr - 1, 21, 1, PAL.slate);
      }
    }

    function drawRare(o, x, gr) {
      const color = PX.nearest(RARE[o.kind].color);
      if (o.kind === 'geyser') {
        const live = !o.used;
        for (let i = 0; i < (live ? 9 : 3); i++) {
          const k = mod(time * (live ? 1.6 : 0.6) + i / 9, 1);
          const py = gr - 4 - k * (live ? 40 : 16);
          PX.ditherDisc(b, x + Math.sin(i * 2.3 + time * 3) * 2 * k, py, 3 + k * 4, i % 2 ? PAL.mist : PAL.snow, (1 - k) * (live ? 1.1 : 0.5));
        }
        for (let j = 0; j < 4; j++) PX.rect(b, x - 9 + j * 1.5, gr - 1 - j, 19 - j * 3, 1, PAL.slate);
        PX.rect(b, x - 4, gr - 5, 9, 1, live ? color : PAL.ink);
      } else if (o.kind === 'ramp') {
        PX.rect(b, x + 17, gr - 12, 2, 12, PAL.clay);
        PX.rect(b, x, gr - 6, 2, 6, PAL.clay);
        for (let dx = -21; dx <= 21; dx++) {
          const top = gr - 1 - Math.round(((dx + 21) / 42) * 12);
          const stripe = !o.used && mod(dx, 6) < 2;
          PX.rect(b, x + dx, top, 1, 2, o.used ? PAL.joint : stripe ? PAL.ink : color);
        }
      } else if (o.kind === 'relay') {
        const holding = captured && captured.o === o;
        const shake = holding ? ((frame >> 1) % 2 ? 1 : -1) : 0;
        const body = o.used && !holding ? PAL.slate : color;
        PX.rasterRot(b, x + shake, gr - 10, 15, RELAY_ANGLE, (u, v) => {
          if (u < -4 || u > 16 || Math.abs(v) > 5) return null;
          if (Math.abs(v) > 4 || u < -3 || u > 15) return PAL.ink;
          if (u > 12) return PAL.navy;
          if ((u > 2 && u < 4) || (u > 7 && u < 9)) return PAL.snow;
          return v < -2 ? PAL.snow : body;
        });
        for (let j = 0; j < 10; j++) PX.rect(b, x - 10 + Math.round(j * 0.4), gr - 1 - j, 21 - Math.round(j * 0.8), 1, j === 9 ? PAL.ink : PAL.navy);
        PX.disc(b, x, gr - 10, 3, PAL.ink);
      }
      if (!o.used && !debugClean) PX.text(b, RARE[o.kind].label, x, gr - (o.kind === 'geyser' ? 52 : 26), color, { align: 'center', outline: PAL.ink });
    }

    function drawRing(o, x, y, rx, ry, col, inner) {
      const dim = !!o.used;
      PX.ring(b, x, y, rx + 1, ry + 1, dim ? PAL.dusk : PAL.ink);
      PX.ring(b, x, y, rx, ry, dim ? PAL.slate : col);
      PX.ring(b, x, y, rx - 1, ry - 1, dim ? PAL.dusk : inner);
    }

    function drawAirObject(o, x, y) {
      if (o.used && !RING[o.kind]) return;
      switch (o.kind) {
        case 'coin': {
          const w = [3, 2, 0, 2][Math.floor(time * 8 + o.x) % 4]; // half-width as it spins
          PX.ellipse(b, x, y, w + 1, 4, PAL.ink);
          if (w) {
            PX.ellipse(b, x, y, w, 3, PAL.sand);
            PX.rect(b, x + (w > 2 ? 1 : 0), y - 1, 1, 3, PAL.amber);
            PX.rect(b, x - w + 1, y - 1, 1, 2, PAL.snow);
          } else PX.rect(b, x, y - 3, 1, 7, PAL.amber);
          break;
        }
        case 'gem': {
          for (let j = -4; j <= 4; j++) {
            const half = 4 - Math.abs(j);
            PX.rect(b, x - half, y + j, half * 2 + 1, 1, j < -1 ? PAL.violet : PAL.grape);
          }
          PX.rect(b, x - 1, y - 3, 1, 2, PAL.snow);
          if (frame % 40 < 4) PX.rect(b, x + 2, y - 4, 1, 1, PAL.snow);
          break;
        }
        case 'balloon': {
          const wob = Math.round(Math.sin(time * 3 + o.x));
          PX.line(b, x, y + 9, x + wob, y + 17, PAL.mist);
          PX.ellipse(b, x, y, 6, 8, PAL.wine);
          PX.ellipse(b, x, y - 1, 5, 7, PAL.pink);
          PX.rect(b, x - 3, y - 5, 1, 3, PAL.snow);
          PX.rect(b, x - 1, y + 8, 3, 1, PAL.wine);
          break;
        }
        case 'gust': {
          const phase = Math.floor(time * 10);
          PX.ring(b, x, y, 5, 13, PAL.snow, (i, n) => (i + phase) % 6 < 2);
          PX.ring(b, x, y, 4, 12, PAL.mist, (i) => (i + phase) % 6 >= 2);
          for (const k of [-5, 0, 5]) {
            const s = mod(Math.floor(time * 30) + k * 3, 14);
            PX.rect(b, x - 18 + s, y + k, 5, 1, PAL.snow);
          }
          break;
        }
        case 'rocket':
        case 'warp': {
          const hot = ringHot(o);
          const big = o.kind === 'warp';
          const safe = big ? PAL.ice : PAL.lime;
          const col = hot ? (Math.floor(time * 12) % 2 ? PAL.wine : PAL.orange) : safe;
          drawRing(o, x, y, big ? 6 : 5, big ? 17 : 15, col, hot ? PAL.plum : big ? PAL.sky : PAL.leaf);
          if (!o.used) {
            for (let i = 0; i < 2; i++) {
              const cx = x - 3 + mod(Math.floor(time * 12) + i * 3, 6);
              PX.line(b, cx - 1, y - 2, cx + 1, y, hot ? PAL.orange : PAL.snow);
              PX.line(b, cx + 1, y, cx - 1, y + 2, hot ? PAL.orange : PAL.snow);
            }
            if (big) for (let i = 0; i < 3; i++) {
              const a = time * 3 + (i * Math.PI * 2) / 3;
              PX.rect(b, x + Math.cos(a) * 9, y + Math.sin(a) * 19, 1, 1, hot ? PAL.orange : PAL.snow);
            }
            if (!debugClean) PX.text(b, hot ? 'UNSTABLE' : big ? 'WARP' : 'BOOST', x, y - (big ? 25 : 23), hot ? PAL.orange : PAL.snow, { align: 'center', outline: PAL.ink });
          }
          break;
        }
        case 'bird': {
          const up = Math.sin(time * 14 + o.phase * 6) > 0;
          // White gulls with an ink edge, so the flock shows against any part of the sky.
          const gull = up ? [[-4, -3], [-3, -2], [-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1], [3, -2], [4, -3]] : [[-4, 1], [-3, 0], [-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1], [3, 0], [4, 1]];
          for (const [dx, dy] of [[-7, 3], [1, -4], [7, 4]]) {
            for (const [ox, oy] of gull) PX.rect(b, x + dx + ox - 1, y + dy + oy - 1, 3, 3, PAL.ink);
            for (const [ox, oy] of gull) PX.rect(b, x + dx + ox, y + dy + oy, 1, 1, Math.abs(ox) === 4 ? PAL.mist : PAL.snow);
            PX.rect(b, x + dx + 1, y + dy, 1, 1, PAL.orange);
          }
          break;
        }
        case 'storm': {
          const flashOn = Math.floor(time * 3 + o.phase * 7) % 3 === 0;
          if (flashOn) {
            let lx = x;
            const r = seeded(Math.floor(time * 8) + 1);
            for (let i = 0; i < 18; i++) {
              PX.rect(b, lx, y + 6 + i, 1, 1, i % 6 < 3 ? PAL.snow : PAL.sand);
              if (i % 4 === 3) lx += r() < 0.5 ? -2 : 2;
            }
          }
          for (const [dx, dy, rr] of [[-10, 2, 8], [0, -3, 10], [10, 1, 7], [0, 4, 9]]) PX.disc(b, x + dx, y + dy, rr, PAL.cloudF);
          for (const [dx, dy, rr] of [[-10, 0, 6], [0, -5, 8], [10, -1, 5]]) PX.disc(b, x + dx, y + dy, rr, flashOn ? PAL.cloudE : PAL.slate);
          break;
        }
        case 'drone': {
          PX.rect(b, x - 5, y - 2, 11, 4, PAL.ink);
          PX.rect(b, x - 4, y - 1, 9, 2, PAL.slate);
          for (const dx of [-7, 7]) {
            const w = (frame >> 1) % 2 ? 4 : 2;
            PX.rect(b, x + dx - w, y - 4, w * 2 + 1, 1, PAL.mist);
            PX.rect(b, x + dx, y - 3, 1, 2, PAL.ink);
          }
          PX.rect(b, x, y, 1, 1, Math.floor(time * 5) % 2 ? PAL.wine : PAL.plum);
          break;
        }
        case 'junk': {
          PX.rasterRot(b, x, y, 12, time * 0.8 + o.phase * 6, (u, v) => {
            if (Math.abs(u) <= 3.5 && Math.abs(v) <= 3.5) return Math.abs(u) > 2.5 || Math.abs(v) > 2.5 ? PAL.mist : PAL.slate;
            if (Math.abs(u) > 4.5 && Math.abs(u) <= 10.5 && Math.abs(v) <= 2) return Math.round(Math.abs(u)) % 2 ? PAL.sky : PAL.navy;
            if (Math.abs(u) > 3.5 && Math.abs(u) <= 4.5 && Math.abs(v) < 0.6) return PAL.mist;
            return null;
          });
          break;
        }
      }
    }

    // ---------------------------------------------------------------- cannon, dummy, sling
    function drawCannon() {
      const x = bx(CANNON.x);
      const y = by(CANNON.y);
      const gr = by(0);
      if (x < -40) return;
      const since = time - firedAt;
      const rec = since < 0.6 ? -4 * Math.exp(-since * 9) : 0;
      for (let j = 0; j < gr - y; j++) {
        const half = 6 + Math.round(j * 0.5);
        PX.rect(b, x - half, y + j, half * 2 + 1, 1, j === gr - y - 1 ? PAL.ink : PAL.slate);
        PX.rect(b, x - half, y + j, 1, 1, PAL.ink);
        PX.rect(b, x + half, y + j, 1, 1, PAL.ink);
      }
      PX.rasterRot(b, x, y, 21, aimAngle, (u, v) => {
        u -= rec;
        if (u < -6 || u > 18 || Math.abs(v) > 5.2) return null;
        if (Math.abs(v) > 4.2 || u < -5 || u > 17) return PAL.ink;
        if (u > 13) return u < 14 ? PAL.ink : PAL.wine;
        if (v < -2.4) return PAL.mist;
        if (v > 2) return PAL.navy;
        if (Math.abs(v + 1) < 0.6 && mod(Math.round(u), 5) === 0) return PAL.snow;
        return PAL.slate;
      });
      PX.disc(b, x, y, 6, PAL.ink);
      PX.disc(b, x, y, 4, PAL.slate);
      const spin = rec * 0.6;
      for (let i = 0; i < 3; i++) {
        const a = spin + (i * Math.PI) / 3;
        PX.line(b, x - Math.cos(a) * 3, y - Math.sin(a) * 3, x + Math.cos(a) * 3, y + Math.sin(a) * 3, PAL.ink);
      }
      PX.rect(b, x, y, 1, 1, PAL.snow);
      if (state === 'aim' || state === 'power') {
        PX.line(b, x + Math.cos(aimAngle) * 8, y - Math.sin(aimAngle) * 8, x + Math.cos(aimAngle) * 57, y - Math.sin(aimAngle) * 57, PAL.snow, 3, frame >> 2);
        PX.text(b, `${Math.round((aimAngle * 180) / Math.PI)}°`, x + Math.cos(aimAngle) * 61, y - Math.sin(aimAngle) * 61 - 2, PAL.snow, { scale: 2, outline: PAL.ink });
        const mx = x + 23;
        const my = gr - 50;
        PX.rect(b, mx, my, 8, 41, PAL.ink);
        PX.rect(b, mx + 1, my + 1, 6, 39, PAL.dusk);
        const fill = state === 'power' ? Math.round(((power - 0.55) / 0.45) * 39) : 0;
        for (let j = 0; j < fill; j++) {
          const k = j / 39;
          PX.rect(b, mx + 1, my + 39 - j, 6, 1, k < 0.5 ? PAL.lime : k < 0.8 ? PAL.sand : PAL.wine);
        }
        PX.text(b, state === 'aim' ? 'CLICK / SPACE: SET ANGLE' : 'CLICK / SPACE: FIRE!', mx + 12, my + 18, PAL.snow, { outline: PAL.ink });
      }
    }

    /** The dummy, upright frame: v down, origin at its chest target, in buffer px. */
    function dummyPixel(u, v, flail) {
      // The printed target is exactly the bullseye zone.
      const mid = Math.hypot(u, v);
      if (mid <= SLING.bullseyeR / 3) return (u < 0) === (v < 0) ? PAL.ink : PAL.snow;
      const head = Math.hypot(u, v - DOLL.head);
      if (head <= 3.4) return u > -0.6 && Math.abs(v - DOLL.head) < 1 ? PAL.navy : PAL.sand; // visor
      if ((u / 4) ** 2 + (v / 5) ** 2 <= 1) return PAL.sand;
      // Limbs: arms from the shoulders, legs from the hips.
      let limb = 9;
      const { hand, foot } = DOLL;
      for (const [ax, ay, ex, ey] of [
        [-3, -2.6, -hand.u, hand.v + flail * 5], [3, -2.6, hand.u, hand.v - flail * 5],
        [-1.8, 3.8, -foot.u - flail * 2, foot.v], [1.8, 3.8, foot.u - flail * 2, foot.v],
      ]) limb = Math.min(limb, PX.segDist(u, v, ax, ay, ex, ey));
      if (limb < 1.15) return PAL.amber;
      // One ink edge round the whole figure.
      return limb < 2 || head <= 4.3 || (u / 4.9) ** 2 + (v / 5.9) ** 2 <= 1 ? PAL.ink : null;
    }

    function drawDummy() {
      if (!dummy || state === 'aim' || state === 'power' || captured) return;
      // Trail of fading pixels behind it.
      const cols = [PAL.snow, PAL.sand, PAL.orange, PAL.wine];
      for (let i = trail.length - 1; i >= 0; i -= 2) {
        const age = trail.length - 1 - i;
        const p = trail[i];
        const s = age < 4 ? 2 : 1;
        PX.rect(b, bx(p.x), by(p.y) - 5, s, s, cols[Math.min(3, age >> 2)]);
      }
      const flail = dummy.rolling ? 0 : Math.sin(time * 22) * 0.5;
      const y = by(dummy.y + DUMMY_MID + groundLift(dummy));
      PX.rasterRot(b, bx(dummy.x), y, 13, dummy.angle, (u, v) => dummyPixel(u, v, flail));
    }

    function drawSling() {
      if (state !== 'flying' && state !== 'done') return;
      const x = Math.round((SLING.x - slingKick * 50) / 3);
      const y = Math.round((SLING.y + Math.sin(time * 3) * 4) / 3);
      const fork = { x: x + 7, y: y - 6 };
      const c = chest();
      const aim = aimPt ? { x: aimPt.x / 3, y: aimPt.y / 3 } : { x: c.x / 3, y: c.y / 3 };
      const loaded = boostsLeft > 0 && state === 'flying';
      if (loaded && aimPt) {
        const onTarget = Math.hypot(aimPt.x - c.x, aimPt.y - c.y);
        const tint = onTarget <= SLING.bullseyeR ? PAL.wine : onTarget <= SLING.hitR ? PAL.sand : PAL.snow;
        PX.line(b, fork.x, fork.y, aim.x, aim.y, PAL.mist, 3, frame >> 1);
        PX.ring(b, aim.x, aim.y, 3, 3, tint);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) PX.line(b, aim.x + dx * 5, aim.y + dy * 5, aim.x + dx * 7, aim.y + dy * 7, tint);
        PX.rect(b, aim.x, aim.y, 1, 1, tint);
      }
      // Drone.
      for (const dx of [-5, 5]) {
        const w = (frame >> 1) % 2 ? 4 : 2;
        PX.rect(b, x + dx - w, y - 5, w * 2 + 1, 1, PAL.slate);
        PX.rect(b, x + dx, y - 4, 1, 2, PAL.ink);
      }
      PX.rect(b, x - 8, y - 3, 17, 6, PAL.ink);
      PX.rect(b, x - 7, y - 2, 15, 4, PAL.mist);
      PX.rect(b, x - 7, y - 2, 15, 1, PAL.snow);
      PX.rect(b, x - 7, y, 15, 1, PAL.wine);
      PX.rect(b, x - 4, y + 1, 2, 1, PAL.ink);
      // Slingshot turned towards the aim.
      const a = Math.atan2(aim.y - fork.y, aim.x - fork.x);
      const pull = loaded && slingKick <= 0 ? -3 : 1;
      PX.rasterRot(b, fork.x, fork.y, 6, -a, (u, v) => {
        if (u >= -4 && u <= 0 && Math.abs(v) < 0.7) return PAL.clay;
        if (u > 0 && u <= 3.2 && Math.abs(Math.abs(v) - u) < 0.7) return PAL.clay;
        if (loaded && slingKick <= 0 && Math.hypot(u - pull, v) < 1.3) return PAL.orange;
        if (u >= pull && u <= 3 && Math.abs(Math.abs(v) - (u - pull) * (3 / (3 - pull))) < 0.5) return PAL.ink;
        return null;
      });
      for (const pl of pellets) {
        pl.trail.forEach((p, i) => PX.rect(b, p.x / 3, p.y / 3, 1, 1, i > 3 ? PAL.orange : PAL.wine));
        if (pl.done && Math.floor((pl.t - pl.travel) * 20) % 2) continue;
        PX.rect(b, pl.x / 3 - 1, pl.y / 3 - 1, 2, 2, PAL.orange);
        PX.rect(b, pl.x / 3, pl.y / 3 - 1, 1, 1, PAL.sand);
      }
    }

    // ---------------------------------------------------------------- HUD in the buffer
    function panel(x, y, w, h) {
      PX.rect(b, x, y, w, h, PAL.ink);
      PX.rect(b, x, y, w, 1, PAL.dusk);
    }

    function drawRareArrow() {
      if (state !== 'flying' || dummy.y > 1000) return;
      let next = null;
      for (const o of objects) if (o.rare && !o.used && sx(o.x) > W - 30 && (!next || o.x < next.x)) next = o;
      if (!next) return;
      const m = Math.round((next.x - dummy.x) / PX_PER_M);
      if (m > 220) return;
      const label = `${RARE[next.kind].label} ${m}M`;
      const y = clamp(by(0) - 12, 24, BH - 28);
      const w = PX.textWidth(label) + 12;
      panel(BW - w - 4, y - 4, w, 11);
      const col = PX.nearest(RARE[next.kind].color);
      PX.text(b, label, BW - 11, y - 1, col, { align: 'right' });
      for (let i = 0; i < 4; i++) PX.rect(b, BW - 9 + i, y - 2 + i, 1, 7 - i * 2, col);
    }

    function drawGauges() {
      if (state !== 'flying' && state !== 'done') return;
      panel(4, BH - 18, 86, 14);
      PX.text(b, 'BOOSTS', 7, BH - 15, PAL.concrete);
      for (let i = 0; i < stat('boost'); i++) PX.rect(b, 7 + i * 5, BH - 9, 3, 3, i < boostsLeft ? PAL.orange : PAL.dusk);
      if (stat('jetpack') > 0) {
        PX.text(b, 'JETPACK', 50, BH - 15, PAL.concrete);
        PX.rect(b, 50, BH - 9, 36, 3, PAL.dusk);
        PX.rect(b, 50, BH - 9, Math.round(36 * (fuel / stat('jetpack'))), 3, PAL.orange);
      }
      if (stat('shield') > 0) {
        panel(4, BH - 30, 86, 11);
        PX.text(b, 'CAGE', 7, BH - 27, PAL.concrete);
        for (let i = 0; i < stat('shield'); i++) {
          PX.ring(b, 27 + i * 6, BH - 25, 2, 2, PAL.ice);
          if (i < shields) PX.rect(b, 26 + i * 6, BH - 26, 3, 3, PAL.ice);
        }
      }
      if (save.runs <= 5 && state === 'flying') {
        const tip = 'WASD: STEER   SHIFT: JETPACK   CLICK THE DUMMY: SLING A BOOST';
        const w = PX.textWidth(tip) + 8;
        panel(BW / 2 - w / 2, 3, w, 11);
        PX.text(b, tip, BW / 2, 6, PAL.snow, { align: 'center' });
      }
      const speed = dummy ? Math.round(Math.hypot(dummy.vx, dummy.vy) / PX_PER_M) : 0;
      panel(BW - 76, BH - 18, 72, 14);
      PX.text(b, `${speed} M/S`, BW - 8, BH - 15, PAL.snow, { scale: 2, align: 'right' });
    }

    function draw() {
      frame = Math.floor(clock * 60);
      ccx = Math.round(camX / 3);
      ccy = Math.round(camY / 3);
      drawBackground();
      drawGround();
      drawObjects();
      drawCannon();
      drawParticles();
      if (!debugClean) drawFloaters();
      drawDummy(); // on top, so blasts and callouts never hide it
      if (!debugClean) {
        drawSling();
        drawRareArrow();
        drawGauges();
      }
      if (flashFor > 0) PX.rect(b, 0, 0, BW, BH, PAL.snow);
      // Scale up: whole buffer pixels, shaken in whole buffer pixels too.
      const amp = reducedMotion ? 0 : shakeFor * 16;
      const ox = amp ? Math.round(((Math.random() - 0.5) * amp) / 3) * 3 : 0;
      const oy = amp ? Math.round(((Math.random() - 0.5) * amp) / 3) * 3 : 0;
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      g.imageSmoothingEnabled = false;
      if (ox || oy) g.drawImage(buf, 0, 0, W, H); // fill the edge the shake uncovers
      g.drawImage(buf, ox, oy, W, H);
      const gl = glowBuf.getContext('2d');
      gl.clearRect(0, 0, glowBuf.width, glowBuf.height);
      gl.drawImage(buf, 0, 0, glowBuf.width, glowBuf.height);
      g.imageSmoothingEnabled = true;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.16;
      g.drawImage(glowBuf, ox - 6, oy - 6, W + 12, H + 12);
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    resetRun();
    state = 'menu';
    updateHud();
    showShop({
      text: 'Fire the crash-test dummy as far as you can. Space or click sets the angle, then the power. In the air, WASD steers, Shift burns the jetpack, and clicking the dummy slings it a boost (hit its chest target for a bullseye).',
    });

    if (/[?&]debug\b/.test(location.search) || WorkGames.debug) {
      window.__launchLab = {
        get state() { return state; },
        get dummy() { return dummy; },
        get save() { return save; },
        get objects() { return objects; },
        get aimAngle() { return aimAngle; },
        get power() { return power; },
        get pellets() { return pellets; },
        get boostsLeft() { return boostsLeft; },
        get fuel() { return fuel; },
        get floaters() { return floaters.map((f) => f.text); },
        UPGRADES,
        costOf,
        MAX_LEVEL,
        SLING,
        /** Page (client) coordinates of a point given relative to the dummy's chest, for clicks. */
        clientAtDummy(dx = 0, dy = 0) {
          const rect = view.canvas.getBoundingClientRect();
          const c = chest();
          return { x: rect.left + view.offsetX + (c.x + dx) * view.scale, y: rect.top + view.offsetY + (c.y + dy) * view.scale };
        },
        /**
         * Hitbox probe: fly the dummy from a given state over the given ground objects (no random
         * spawns) for `seconds`, then return what it hit and the callouts it got.
         */
        probe(start, ground, seconds = 1, { steer = null } = {}) {
          const shop = overlay.visible;
          resetRun();
          botSteer = steer;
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
          const out = { hits: objects.filter((o) => o.used).map((o) => o.kind), callouts: floaters.map((f) => f.text), endReason, x: Math.round(dummy.x), y: Math.round(dummy.y), vx: Math.round(dummy.vx), vy: Math.round(dummy.vy) };
          botSteer = null;
          resetRun();
          state = 'menu';
          if (shop) showShop();
          return out;
        },
        /**
         * Screenshot helper: put the dummy at a fixed spot with the given objects (world px, y up)
         * and hold it there while everything else animates. stage(null) lets it fly on.
         */
        stage(opts) {
          if (!opts) return void (debugHold = false); // keeps `clean` until the next stage()
          const { dummy: d = {}, objects: objs = [], boosts, fuel: f, clean = false, lead = 0.35 } = opts;
          debugClean = clean;
          camLead = lead;
          resetRun();
          objects = objs.map((o) => ({ y: 0, phase: 0, ...o }));
          nextSpawnX = Infinity;
          nextAirX = Infinity;
          Object.assign(dummy, { vx: 600, vy: 0, angle: 0.4 }, d);
          if (boosts != null) boostsLeft = boosts;
          if (f != null) fuel = f;
          state = 'flying';
          debugHold = true;
          camX = Math.max(0, dummy.x - W * camLead);
          camY = Math.max(0, dummy.y - H * 0.45);
        },
        /** The 320 × 180 buffer the world is drawn into (to check it only uses palette colours). */
        get buffer() { return buf; },
        /** Buffer pixel of a world point (y up) as last drawn. */
        bufferPoint(x, y) { return { x: bx(x), y: by(y) }; },
        PALETTE: PX.COLORS,
        /** Everything a second renderer needs to draw the same moment (dev/mockups/launch-lab-golden.html). */
        get scene() {
          return {
            view, state, time, camX, camY, dummy, objects, floaters, pellets, captured, aimAngle, power, aimPt, slingKick,
            boosts: boostsLeft, boostsMax: stat('boost'), fuel, fuelMax: stat('jetpack'), shields, shieldsMax: stat('shield'),
            best: save.best, shake: shakeFor, chest: dummy ? chest() : null, hot: ringHot, tip: save.runs <= 5,
          };
        },
        /** Fly one launch headlessly with the given upgrade levels (balance testing). */
        simulate(levels, { angle = 0.82, pow = 1, steer = null, bullseyes = 0 } = {}) {
          const real = save;
          save = { ...save, levels: { ...levels } };
          resetRun();
          aimAngle = angle;
          power = pow;
          fire();
          botJet = true;
          botSteer = steer;
          let t = 0;
          const dt = 1 / 240;
          while (state === 'flying' && t < 400) {
            // A slingshot hit as soon as it starts falling; `bullseyes` is the share that are bullseyes.
            if (dummy.vy < 0 && boostsLeft > 0 && !dummy.rolling && !captured) {
              boostsLeft -= 1;
              applyBoost(Math.random() < bullseyes);
            }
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
          const out = { distance, height, earned: earningsOf(distance, height), coins, gems, t: Math.round(t), shieldsLeft: shields, rares: raresHit };
          botJet = false;
          botSteer = null;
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
