// Launch Lab: fire a crash-test dummy out of a cannon and see how far it goes. Boosters,
// trampolines and a jetpack help; mud, spikes and missiles don't, and some things (the wrecking
// ball, black holes) do either, depending on how you meet them. The sky has four altitude bands, each
// with its own boosts and hazards, and both get stronger (and nastier) the higher you fly.
// Spend the cash on upgrades: every level is a big jump, and priced to match.
WorkGames.registerGame('launch-lab', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/launch-lab/style.css');
    // Drawing lives in art.js, with its pictures packed in atlas.js. This file is the rules.
    await Promise.all(['pixels', 'atlas', 'art'].map((name) => kit.script(`games/launch-lab/${name}.js`)));
    const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const art = await WorkGames.launchLabArt.create({ reducedMotion });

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
      shield: { name: 'Crash Cage', info: 'Hits absorbed per launch', price: 0.9, values: [0, 1, 2, 3, 4, 5, 6], show: (v) => `${v}` },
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
    // density is the expected number of objects per 400 × 400 px of sky. Two thirds of each `good`
    // list are boosts and a third is money: keep that share when adding a kind, or runs get longer.
    const BANDS = [
      { name: 'Low air', lo: 70, hi: 480, density: 0.4, good: ['balloon', 'hotair', 'coins'], bad: ['bird'] },
      { name: 'Clouds', lo: 480, hi: 1440, density: 0.34, good: ['gust', 'twister', 'coins'], bad: ['storm', 'frost'] },
      { name: 'Jet stream', lo: 1440, hi: 3200, density: 0.31, good: ['rocket', 'slip', 'gems'], bad: ['drone', 'missile'] },
      { name: 'Edge of space', lo: 3200, hi: 32000, density: 0.28, good: ['warp', 'warp', 'warp', 'warp', 'warp', 'comet', 'gems', 'gems', 'gems'], bad: ['junk', 'junk', 'junk', 'junk', 'junk', 'hole'] },
    ];
    const GROUND_GOOD = ['trampoline', 'trampoline', 'boostpad', 'boostpad', 'mine', 'mine', 'coins', 'coins', 'bumpers', 'fireworks'];
    const GROUND_BAD = ['mud', 'mud', 'mud', 'mud', 'spikes', 'spikes', 'spikes', 'spikes', 'tesla'];
    const WRECKER_SHARE = 0.05; // of ground spawns; it can help or hurt, so it is in neither list
    const AIR_R = { storm: 54, frost: 46, balloon: 26, hotair: 44, twister: 46, comet: 30, hole: 30 }; // touch radius; 24 if not listed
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
      fireworks: { hw: 30, h: 30 },
    };
    // A wrecking ball on a crane: swinging forward it bats you on, swinging back it stops you.
    const WRECK = { pivot: 250, cable: 170, r: 24, swing: 0.9, period: 2.6 };
    // Two coils with a current between them for part of each cycle; `warn` is the crackle before it.
    const TESLA = { hw: 34, h: 110, period: 1.8, on: 0.5, warn: 0.2 };
    // Three pinball bumpers on posts: { dx, height } of each, and their radius.
    const BUMPERS = { caps: [[-46, 44], [0, 92], [46, 44]], r: 20 };
    const SLIP = { hw: 340, hh: 46, push: 1100 }; // a band of fast air: px/s² while you're in it
    // A black hole pulls from `reach`; its middle (AIR_R) stops you, and passing within `assist` slings you on.
    const HOLE = { reach: 300, pull: 90000, assist: 140 };
    // Things that move start once the dummy is this close (px), so they are met where they were meant to be.
    const MOVER = { wake: 1500, missile: -520, turn: 190, comet: { vx: 380, vy: -90 } };
    const TWISTER = { hold: 0.55, angle: 0.7, speed: 300 };
    const FREEZE_TIME = 1.6; // seconds in the ice
    const SOUND = 343 * PX_PER_M;
    const DUMMY_MID = 14;
    // How far the drawn dummy reaches from its chest, in buffer px (2 world px), v down. Its arms
    // and legs fold against the ground, so only the head and the hips have to clear it.
    const DOLL = { head: { v: -14.4, r: 7.6 }, hip: { v: 9, r: 4 } };
    const RAMP_ANGLE = 0.6; // radians, about 34°
    const RELAY_ANGLE = 0.85; // about 49°
    const DUMMY_R = 18;
    // Rare ground boosters: one every few hundred metres, marked by a light beam and an arrow at
    // the screen edge so there's time to steer for them. The numbers are shares of the rare spawns.
    const RARE = { geyser: 0.4, ramp: 0.35, relay: 0.25 };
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
    const view = kit.viewport(root, signal, { width: W, height: H, background: '#1c0c2a' });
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
    let captured = null; // { o, t, speed } while a relay cannon or a twister holds the dummy
    let frozen = 0; // seconds left in a block of ice: no steering, no jetpack
    let jetOn = false; // the jetpack is burning right now
    let recordAt = 0; // distance that sets a new record this run (0 once celebrated)
    let boomed = false; // broken the sound barrier this run
    let tally = {}; // how many of each kind the dummy has touched this run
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
          objects.push({ kind: pickRare(), x, y: 0, rare: true });
        } else if (Math.random() < WRECKER_SHARE) {
          objects.push({ kind: 'wrecker', x, y: 0, phase: Math.random() });
        } else if (Math.random() < goodShare + 0.02) {
          const kind = pick(GROUND_GOOD);
          if (kind === 'coins') {
            const y0 = rand(40, 70);
            for (let i = 0; i < 5; i++) objects.push({ kind: 'coin', x: x + i * 34, y: y0 + Math.sin(i) * 14, r: 11 });
          } else objects.push({ kind, x, y: 0 });
        } else {
          objects.push(groundHazard(pick(GROUND_BAD), x));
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
            } else objects.push(airObject(kind, x, kind === 'hotair' ? Math.max(y, 130) : y)); // its basket hangs 108 px down
          }
        }
      }
    }
    const HAZARD_W = { mud: 110, spikes: 54 }; // width of what's drawn; the coils go by TESLA.hw
    const groundHazard = (kind, x) => ({ kind, x, y: 0, w: HAZARD_W[kind], phase: Math.random() });
    const airObject = (kind, x, y) => ({ kind, x, y, r: RING[kind] ? RING[kind].r : AIR_R[kind] || 24, phase: Math.random(), ...(kind === 'slip' ? { hw: SLIP.hw } : null) });
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    function pickRare() {
      let r = Math.random();
      for (const [kind, weight] of Object.entries(RARE)) if ((r -= weight) < 0) return kind;
      return 'geyser';
    }

    /** Risky rings flip between stable (green) and unstable (red). */
    function ringHot(o) {
      const spec = RING[o.kind];
      return !!spec.danger && ((time / spec.period + o.phase) % 1) < spec.danger;
    }

    /** Where a wrecking ball is (or was, `ago` seconds back), which way it is moving and how fast (0 to 1). */
    function ballOf(o, ago = 0) {
      const a = ((time - ago) / WRECK.period + (o.phase || 0)) * Math.PI * 2;
      const th = Math.sin(a) * WRECK.swing;
      return { x: o.x + Math.sin(th) * WRECK.cable, y: WRECK.pivot - Math.cos(th) * WRECK.cable, dir: Math.cos(a) >= 0 ? 1 : -1, speed: Math.abs(Math.cos(a)) };
    }
    /** Coils: 0 off, 1 crackling up, 2 live. */
    function teslaLive(o) {
      const k = (time / TESLA.period + (o.phase || 0)) % 1;
      return k < TESLA.on ? 2 : k > 1 - TESLA.warn ? 1 : 0;
    }

    function resetRun() {
      dummy = { x: CANNON.x, y: CANNON.y, vx: 0, vy: 0, angle: 0, spin: 0, rolling: false };
      objects = [];
      floaters = [];
      pellets = [];
      captured = null;
      frozen = 0;
      jetOn = false;
      boomed = false;
      recordAt = save.best;
      tally = {};
      fx('reset');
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
      fx('fire', { x: dummy.x, y: dummy.y, a: aimAngle });
      shake(0.25);
    }

    /** Screen position of the dummy's chest (the printed target). */
    const chest = () => ({ x: sx(dummy.x), y: sy(dummy.y) - DUMMY_MID - groundLift(dummy) });

    /**
     * How far (world px) the picture is raised so no part of the dummy sinks into the ground. Its
     * head reaches further than DUMMY_MID, so near the ground it tumbles over it. Only the drawing
     * and the click target use this; physics doesn't.
     */
    function groundLift(d) {
      const below = ({ v, r }) => (v * Math.cos(d.angle) + r) * 2;
      const lowest = Math.max(16, below(DOLL.head), below(DOLL.hip));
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
      if (frozen > 0) thaw();
      fx('pellet', { x: dummy.x, y: dummy.y + DUMMY_MID, bullseye });
      if (bullseye) shake(0.2);
      float(bullseye ? 'BULLSEYE!' : 'BOOST!', bullseye ? '#ffe066' : '#ff9f1c');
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
              float('MISS', '#dee2e6');
            }
          }
        }
        pl.trail.push({ x: pl.x, y: pl.y });
        if (pl.trail.length > 6) pl.trail.shift();
      }
      pellets = pellets.filter((pl) => !pl.done || (!pl.hit && pl.t < pl.travel + 0.3));
    }

    // ---------------------------------------------------------------- feel
    let muted = false; // simulate() and probe() run flat out, without effects
    /** Tell the renderer something happened (see EVENTS in art.js). */
    const fx = (name, data) => muted || art.event(name, data);
    const shake = (s) => muted || (shakeFor = Math.max(shakeFor, s));
    /** Hold the action still for a moment on a big hit; the blast itself keeps growing. */
    const hitStop = (s) => muted || (freeze = Math.max(freeze, s));
    /** Callout above the dummy, in the first free row so two at once never print over each other. */
    function float(text, color) {
      let row = 0;
      while (floaters.some((f) => f.row === row && Math.abs(f.x - dummy.x) < 480)) row += 1;
      floaters.push({ text, color, x: dummy.x, y: dummy.y + 40, t: 0, row });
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
      jetOn = false;
      if (captured) return stepCaptured(dt, d);
      if (frozen > 0 && (frozen -= dt) <= 0) thaw();
      jetOn = fuel > 0 && !frozen && !d.rolling && (botJet || keys.isDown('ShiftLeft', 'ShiftRight'));
      if (jetOn) {
        fuel = Math.max(0, fuel - dt);
        d.vx += 320 * dt;
        d.vy += 1250 * dt;
      }
      const steer = steering();
      const free = !d.rolling && !frozen;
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
        floaters = floaters.filter((f) => !f.band); // on a fast climb the last one is still up, in the same place
        floaters.push({ text: BANDS[band].name.toUpperCase(), band: true, x: d.x, y: d.y, t: 0 }); // shown on the height gauge
      }
      if (!boomed && Math.hypot(d.vx, d.vy) > SOUND) {
        boomed = true;
        fx('mach', { x: d.x, y: d.y + DUMMY_MID });
        float('SONIC BOOM!', '#ffffff');
      }
      if (recordAt && distanceOf(d.x) > recordAt) {
        recordAt = 0;
        fx('record', { x: d.x, y: d.y });
        float('NEW RECORD!', '#ffe066');
      }
      stepObjects(dt, d);

      // Air objects.
      for (const o of objects) {
        if (o.used || o.y === 0 || o.kind === 'slip') continue;
        if (Math.abs(o.x - d.x) > 70 || Math.hypot(o.x - d.x, o.y - d.y) > o.r + 16) continue;
        o.used = true;
        airHit(o, d);
        if (state !== 'flying' || captured) return;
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
        if (frozen > 0) thaw();
        const hit = objects.find((o) => !o.used && HAZARD_W[o.kind] && Math.abs(o.x - d.x) < o.w / 2 + 6);
        if (hit) count(hit);
        if (hit && hit.kind === 'mud') {
          hit.used = true;
          d.vx *= 0.2;
          d.vy = 0;
          d.rolling = true;
          fx('mud', { o: { x: d.x } });
          float('SPLAT', '#c9a27a');
          return;
        }
        if (hit && hit.kind === 'spikes') {
          d.vx = 0;
          d.vy = 0;
          d.spin = 0;
          endReason = 'Landed on spikes';
          fx('spikes');
          hitStop(0.08);
          shake(0.35);
          return finishRun();
        }
        if (d.vy < -140) {
          d.vy = -d.vy * stat('bounce');
          d.vx *= 0.84;
          d.spin = d.vx / 60;
          bounces += 1;
          fx('bounce', { x: d.x });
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

    /** Held by a relay cannon while it swings round, or whirled up by a twister; then thrown out. */
    function stepCaptured(dt, d) {
      const { o, speed } = captured;
      captured.t -= dt;
      const out = captured.t <= 0;
      if (o.kind === 'relay') {
        d.x = o.x + 8;
        d.y = 30;
        if (!out) return;
        // Fires you again like the lab cannon at full power, or keeps your speed if that's more.
        throwOut(d, RELAY_ANGLE, Math.max(speed, stat('cannon')));
        d.x = o.x + Math.cos(RELAY_ANGLE) * 46;
        d.y = 30 + Math.sin(RELAY_ANGLE) * 46;
        fx('relayFire', { x: d.x, y: d.y, a: RELAY_ANGLE });
        hitStop(0.05);
        shake(0.3);
      } else {
        const k = 1 - captured.t / TWISTER.hold;
        const a = k * Math.PI * 5;
        d.x = o.x + Math.cos(a) * (14 + k * 32);
        d.y = o.y - 44 + k * 96;
        d.angle += 17 * dt;
        if (!out) return;
        throwOut(d, TWISTER.angle, Math.max(speed, 900) + TWISTER.speed);
        fx('fling', { x: d.x, y: d.y + DUMMY_MID });
        float('FLUNG!', '#ffd0e0');
        shake(0.2);
      }
    }
    function throwOut(d, angle, speed) {
      d.vx = Math.cos(angle) * speed;
      d.vy = Math.sin(angle) * speed;
      d.spin = 9;
      captured = null;
    }

    const count = (o) => (tally[o.kind] = (tally[o.kind] || 0) + 1);

    /** The ice breaks: a pellet, the ground, or it has simply melted enough. */
    function thaw() {
      frozen = 0;
      fx('thaw', { x: dummy.x, y: dummy.y });
    }

    /** Things that move, pull or swing, rather than waiting to be touched. */
    function stepObjects(dt, d) {
      const cy = d.y + DUMMY_MID;
      for (const o of objects) {
        const dx = o.x - d.x;
        switch (o.kind) {
          case 'missile':
          case 'comet': {
            if (o.used || (!o.lit && dx > MOVER.wake + d.vx * 0.5)) break;
            o.lit = true;
            if (o.kind === 'comet') {
              o.x += MOVER.comet.vx * dt;
              o.y += MOVER.comet.vy * dt;
            } else {
              // Steers a little towards you until it has gone by: move and it misses.
              o.tilt = dx > 0 ? clamp((cy - o.y) * 4, -MOVER.turn, MOVER.turn) : 0;
              o.x += MOVER.missile * dt;
              o.y = Math.max(40, o.y + o.tilt * dt);
            }
            break;
          }
          case 'slip':
            if (Math.abs(dx) > SLIP.hw || Math.abs(cy - o.y) > SLIP.hh + 10) break;
            // Carried along: no falling, just faster and faster.
            d.vx += SLIP.push * dt;
            d.vy += GRAVITY * dt;
            d.vy *= Math.exp(-3 * dt);
            if (!o.rode) {
              o.rode = true;
              count(o);
              fx('slip');
              float('SLIPSTREAM!', '#7cf0ff');
            }
            break;
          case 'hole': {
            if (o.used) break;
            const dy = o.y - cy;
            const r = Math.hypot(dx, dy);
            if (r < HOLE.reach) {
              const pull = (HOLE.pull / Math.max(r, 50)) * dt;
              d.vx += (dx / r) * pull;
              d.vy += (dy / r) * pull;
              o.near = Math.min(o.near ?? 1e9, r);
            }
            if (dx < -40 && o.near < HOLE.assist) {
              // Skimmed it and got away: that's a slingshot.
              o.used = true;
              count(o);
              d.vx += 500;
              d.vy = Math.max(d.vy, 0) + 100;
              fx('assist', { o });
              float('GRAVITY ASSIST!', '#ffb84c');
            }
            break;
          }
          case 'tesla':
            if (o.used || Math.abs(dx) > TESLA.hw + 8 || d.y > TESLA.h || teslaLive(o) !== 2) break;
            o.used = true;
            count(o);
            if (hazard(d, 'HIGH VOLTAGE!', () => {
              d.vx *= 0.45;
              d.vy = Math.max(d.vy, 320);
              d.rolling = false;
              fx('tesla', { o });
            })) hitStop(0.06);
            break;
          case 'wrecker': {
            if (o.used || Math.abs(dx) > 220 || d.y > 320) break;
            const ball = ballOf(o);
            if (Math.hypot(ball.x - d.x, ball.y - cy) > WRECK.r + DUMMY_R) break;
            o.used = true;
            count(o);
            const at = { x: (ball.x + d.x) / 2, y: (ball.y + cy) / 2 };
            if (ball.dir > 0) {
              d.vx += 900;
              d.vy = Math.max(d.vy, 0) + 420;
              d.spin = 14;
              fx('wrecker', { ...at, good: true });
              float('WRECKING BALL!', '#ffe066');
              hitStop(0.08);
              shake(0.35);
            } else if (hazard(d, 'SWATTED!', () => {
              d.vx *= 0.35;
              d.vy = Math.max(d.vy, 260);
              fx('wrecker', { ...at, good: false });
            })) hitStop(0.08);
            break;
          }
          case 'bumpers': {
            if (Math.abs(dx) > 100 || d.y > 150) break;
            BUMPERS.caps.forEach(([bx, by], i) => {
              const x = o.x + bx;
              if (Math.hypot(x - d.x, by - cy) > BUMPERS.r + DUMMY_R || time < (o.until || 0)) return;
              o.until = time + 0.25;
              o.lit = o.lit || [0, 0, 0];
              o.lit[i] = 0.25;
              count(o);
              // Off the cap like a pinball: always up and on, never back.
              d.vx = d.vx * 1.04 + 140;
              d.vy = Math.max(Math.abs(d.vy) * 0.9, 640);
              d.spin = 12;
              d.rolling = false;
              bounces += 1;
              fx('bumper', { x, y: by, i });
              float('PING!', '#ff7cc0');
              shake(0.12);
            });
            break;
          }
        }
      }
    }

    /** Trampoline, boost pad, mine, fireworks or one of the rare boosters. */
    function groundBoost(o, d) {
      d.rolling = false;
      bounces += 1;
      count(o);
      if (frozen > 0) thaw();
      const speed = Math.hypot(d.vx, d.vy);
      if (RARE[o.kind]) raresHit += 1;
      o.used = true;
      fx(o.kind, { o });
      switch (o.kind) {
        case 'geyser':
          d.vy = 1500;
          d.vx = Math.max(d.vx, 300);
          float('GEYSER!', '#4cc9f0');
          shake(0.3);
          break;
        case 'ramp': {
          const s = Math.max(speed, 800) + 500;
          d.vx = Math.cos(RAMP_ANGLE) * s;
          d.vy = Math.sin(RAMP_ANGLE) * s;
          d.y = Math.max(d.y, 0);
          float('RAMP JUMP!', '#ffe066');
          break;
        }
        case 'relay':
          captured = { o, t: 0.55, speed };
          d.vx = 0;
          d.vy = 0;
          d.spin = 0;
          float('RELAY CANNON!', '#ff7cc0');
          break;
        case 'trampoline':
          d.vy = Math.max(900, Math.abs(d.vy) * 1.1);
          d.vx *= 1.06;
          o.used = 0.3;
          float('BOING!', '#4cc9f0');
          break;
        case 'boostpad':
          d.vx += 620;
          d.vy = Math.max(Math.abs(d.vy) * 0.6, 380);
          float('SPEED!', '#46d369');
          break;
        case 'mine':
          d.vx += 420;
          d.vy = 1150;
          hitStop(0.09);
          float('KABOOM!', '#ff6b35');
          shake(0.4);
          break;
        case 'fireworks':
          d.vx += 260;
          d.vy = 1250;
          hitStop(0.06);
          float('FIREWORKS!', '#ff7cc0');
          shake(0.3);
          break;
      }
    }

    /** A hazard: the crash cage absorbs it if it has charges left. Returns whether it got through. */
    function hazard(d, text, apply) {
      if (shields > 0) {
        shields -= 1;
        fx('saved', { x: d.x, y: d.y + DUMMY_MID });
        float('CAGE SAVED YOU', '#4cc9f0');
        return false;
      }
      apply();
      d.spin = rand(-14, 14);
      shake(0.35);
      float(text, '#ff6b6b');
      return true;
    }

    function airHit(o, d) {
      count(o);
      switch (o.kind) {
        case 'coin':
          coins += 1;
          fx('coin', { o });
          break;
        case 'gem':
          gems += 1;
          fx('gem', { o });
          float('+$75', '#c77dff');
          break;
        case 'balloon':
          d.vy = Math.max(d.vy, 0) + 700;
          d.vx += 120;
          fx('balloon', { o });
          float('POP!', '#ff7cc0');
          break;
        case 'hotair':
          // Bounces you off its crown and is ready to do it again.
          o.used = 0.35;
          d.vy = Math.max(Math.abs(d.vy), 800);
          d.vx += 60;
          bounces += 1;
          fx('hotair', { o });
          float('UP YOU GO!', '#ffe066');
          break;
        case 'gust':
          d.vx += 650;
          d.vy = Math.max(d.vy, 0) + 260;
          fx('gust', { o });
          float('TAILWIND!', '#e9ecef');
          break;
        case 'twister':
          captured = { o, t: TWISTER.hold, speed: Math.hypot(d.vx, d.vy) };
          if (frozen > 0) thaw();
          fx('twister', { o });
          float('TWISTER!', '#ffd0e0');
          break;
        case 'comet':
          d.vx += 1100;
          d.vy = Math.max(d.vy, 0) + 200;
          fx('comet', { o });
          hitStop(0.05);
          shake(0.25);
          float('COMET RIDE!', '#7cf0ff');
          break;
        case 'rocket':
        case 'warp': {
          const big = o.kind === 'warp';
          const hot = ringHot(o);
          fx('ring', { o, hot });
          if (hot) {
            hitStop(0.06);
            hazard(d, big ? 'WARP MELTDOWN!' : 'RING EXPLODED!', () => {
              d.vx *= big ? 0.2 : 0.35;
              d.vy = big ? -1400 : -900;
            });
          } else {
            d.vx += big ? 2600 : 1300;
            d.vy = Math.max(d.vy, 0) + (big ? 320 : 460);
            hitStop(0.03);
            float(big ? 'WARP!' : 'ROCKET RING!', big ? '#4cc9f0' : '#46d369');
          }
          break;
        }
        case 'bird':
          fx('bird', { o });
          hazard(d, 'BIRD STRIKE!', () => {
            d.vx *= 0.6;
            d.vy = Math.min(d.vy, -150);
          });
          break;
        case 'storm':
          hazard(d, 'ZAPPED!', () => {
            d.vx *= 0.45;
            d.vy = Math.min(d.vy, -450);
            fx('storm');
          });
          break;
        case 'frost':
          hazard(d, 'FROZEN!', () => {
            d.vx *= 0.55;
            d.vy = Math.min(d.vy, -300);
            frozen = FREEZE_TIME;
            fx('frost');
          });
          break;
        case 'drone':
          fx('drone', { o });
          hazard(d, 'DRONE CRASH!', () => {
            d.vx *= 0.3;
            d.vy = Math.min(d.vy, -700);
            boostsLeft = Math.max(0, boostsLeft - 1);
          });
          break;
        case 'missile':
          fx('missile', { o });
          hitStop(0.08);
          hazard(d, 'MISSILE HIT!', () => {
            d.vx *= 0.4;
            d.vy = Math.min(d.vy, -600);
          });
          break;
        case 'junk':
          fx('junk', { o });
          hitStop(0.06);
          hazard(d, 'SPACE JUNK!', () => {
            d.vx *= 0.05;
            d.vy = -1200;
            boostsLeft = 0;
            fuel = 0;
          });
          break;
        case 'hole':
          hitStop(0.08);
          hazard(d, 'SPAGHETTIFIED!', () => {
            d.vx *= 0.15;
            d.vy = -900;
            fx('hole');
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
    const SUNSET = ['#fffbe0', '#ffe08a', '#ffb63a', '#ff7a3c', '#e8406c'];
    const GOLD = ['#fffbe0', '#ffd860', '#ffb02c'];
    const CREAM = ['#ffffff', '#fff4dc', '#ffd8a4'];
    /** Words for the page in the game's own lettering, with real text behind them for screen readers. */
    function pixelText(str, fill, scale = 1) {
      const pic = art.words(str, fill, scale);
      pic.style.setProperty('--w', pic.width);
      return h('span', { class: 'll-px' }, h('span', { class: 'll-px__text' }, str), pic);
    }
    function showShop(header = {}) {
      state = 'menu';
      const grid = h('div', { class: 'll-shop' });
      const renderShop = (bought) => {
        grid.replaceChildren(
          h('div', { class: 'll-cash' }, h('span', { class: 'll-cash__label' }, 'Cash'), pixelText(`$${save.cash.toLocaleString('en-US')}`, GOLD)),
          ...Object.entries(UPGRADES).map(([id, u]) => {
            const lv = level(id);
            const maxed = lv >= MAX_LEVEL;
            const cost = costOf(id, lv);
            return h(
              'button',
              {
                class: `ll-item${maxed ? ' is-max' : save.cash < cost ? ' is-poor' : ''}${id === bought ? ' is-bought' : ''}`,
                type: 'button',
                disabled: maxed,
                onclick: () => {
                  if (maxed || save.cash < cost) return;
                  save.cash -= cost;
                  save.levels[id] = lv + 1;
                  persist();
                  updateHud();
                  renderShop(id);
                },
              },
              h('span', { class: 'll-item__icon', 'aria-hidden': 'true' }, art.icon(id)),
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
        ? h('dl', { class: 'kit-stats' }, header.stats.map(([label, value]) => h('div', { class: 'kit-stat' }, h('dt', {}, label), h('dd', {}, pixelText(value, CREAM)))))
        : null;
      overlay.show({
        kicker: header.kicker,
        title: pixelText(header.title || 'Launch Lab', SUNSET, 2),
        text: header.text,
        content: h('div', {}, summary, grid),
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
        title: pixelText('Paused', SUNSET, 2),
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
    let freeze = 0; // hit-stop: seconds the action holds still on a big hit
    function update(dt) {
      if (freeze > 0) return void (freeze -= dt); // hit-stop
      time += dt;
      slingKick = Math.max(0, slingKick - dt);
      updatePellets(dt);
      view.canvas.style.cursor = state === 'flying' ? 'crosshair' : '';
      for (const f of floaters) f.t += dt;
      floaters = floaters.filter((f) => f.t < 1);
      for (const o of objects) {
        if (typeof o.used === 'number' && o.used > 0) o.used = Math.max(0, o.used - dt) || false; // springs back, ready again
        if (o.kind === 'bumpers' && o.lit) o.lit = o.lit.map((t) => Math.max(0, t - dt));
      }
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

    // ================================================================ drawing
    /** What the renderer needs to know about this moment. */
    function scene() {
      const shown = state === 'paused' ? pausedFrom : state;
      return {
        state: shown, time, camX, camY, dummy, objects, floaters, pellets, captured, frozen, aimAngle, power, aimPt, slingKick,
        launched: dummy.x > CANNON.x, // it stays out of sight in the barrel until then
        hidden: !!captured && captured.o.kind === 'relay',
        jet: jetOn && shown === 'flying',
        steer: shown === 'flying' && !dummy.rolling && !frozen ? steering() : null,
        boosts: boostsLeft, boostsMax: stat('boost'), fuel, fuelMax: stat('jetpack'), shields, shieldsMax: stat('shield'),
        best: save.best, chest: chest(), tip: save.runs <= 5, clean: debugClean,
        small: view.scale < 0.6, // a phone: print twice the size
        hot: ringHot, live: teslaLive, ball: ballOf, caps: BUMPERS.caps, wreck: WRECK, holeReach: HOLE.assist,
      };
    }

    function draw(dt) {
      art.frame(scene(), state === 'paused' ? 0 : dt);
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      art.blit(g, W, H, view.scale * view.ratio, state === 'paused' ? 0 : shakeFor);
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw(dt);
    }).start();

    resetRun();
    state = 'menu';
    updateHud();
    showShop({
      text: 'Fire the crash-test dummy as far as you can. Space or click sets the angle, then the power. In the air, WASD steers, Shift burns the jetpack, and clicking the dummy slings it a boost (hit its chest target for a bullseye).',
    });

    if (/[?&]debug\b/.test(location.search)) {
      // A test object the way the game would have spawned it, unless told otherwise.
      const placed = ({ kind, x, y = 0, ...o }) => ({ ...(y ? airObject(kind, x, y) : groundHazard(kind, x)), phase: 0, ...o });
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
        probe(start, ground, seconds = 1, { steer = null, clock = 0 } = {}) {
          const shop = overlay.visible;
          muted = true;
          resetRun();
          botSteer = steer;
          objects = ground.map(placed);
          nextSpawnX = Infinity;
          nextAirX = Infinity;
          Object.assign(dummy, start);
          state = 'flying';
          time = clock; // so swinging and pulsing things are at a known point in their cycle
          const dt = 1 / 240;
          for (let t = 0; t < seconds && state === 'flying'; t += dt) {
            stepFlight(dt);
            time += dt;
          }
          const out = { hits: objects.filter((o) => tally[o.kind]).map((o) => o.kind), callouts: floaters.map((f) => f.text), rows: floaters.filter((f) => !f.band).map((f) => f.row), at: objects.map((o) => [Math.round(o.x), Math.round(o.y)]), endReason, x: Math.round(dummy.x), y: Math.round(dummy.y), vx: Math.round(dummy.vx), vy: Math.round(dummy.vy) };
          botSteer = null;
          resetRun();
          muted = false;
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
          const { dummy: d = {}, objects: objs = [], boosts, fuel: f, ice = 0, at = time, clean = false, lead = 0.35 } = opts;
          debugClean = clean;
          camLead = lead;
          resetRun();
          objects = objs.map(placed);
          nextSpawnX = Infinity;
          nextAirX = Infinity;
          Object.assign(dummy, { vx: 600, vy: 0, angle: 0.4 }, d);
          if (boosts != null) boostsLeft = boosts;
          if (f != null) fuel = f;
          frozen = ice;
          time = at;
          state = 'flying';
          debugHold = true;
          camX = Math.max(0, dummy.x - W * camLead);
          camY = Math.max(0, dummy.y - H * 0.45);
        },
        /** The 480 × 270 picture the game is drawn into. */
        get buffer() { return art.buffer; },
        /** Buffer pixel of a world point (y up) as last drawn. */
        bufferPoint: art.point,
        /** True while a drawn impact frame fills the screen. */
        get impact() { return art.impact; },
        get frozen() { return frozen; },
        get captured() { return captured; },
        KINDS: { good: [...new Set([...GROUND_GOOD, ...BANDS.flatMap((b) => b.good), ...Object.keys(RARE)])], bad: [...new Set([...GROUND_BAD, ...BANDS.flatMap((b) => b.bad)])], both: ['wrecker'] },
        ballOf,
        teslaLive,
        /** Fly one launch headlessly with the given upgrade levels (balance testing). */
        simulate(levels, { angle = 0.82, pow = 1, steer = null, bullseyes = 0 } = {}) {
          const real = save;
          save = { ...save, levels: { ...levels } };
          muted = true;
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
              floaters.length = 0;
            }
          }
          const distance = distanceOf(dummy.x);
          const height = Math.floor(maxHeight / PX_PER_M);
          const out = { distance, height, earned: earningsOf(distance, height), coins, gems, t: Math.round(t), shieldsLeft: shields, rares: raresHit, hits: tally };
          botJet = false;
          botSteer = null;
          save = real;
          resetRun();
          muted = false;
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
