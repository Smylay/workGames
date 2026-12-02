// Siege Line: side-view tug-of-war strategy. Train miners to gather gold, spend it on an
// army, set the army to retreat, defend or attack, and knock down the enemy castle.
WorkGames.registerGame('siege-line', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/siege-line/style.css');

    // ================================================================ rules
    const W = 3400; // battlefield width
    const H = 540;
    const MIN_VIEW_W = 960; // the visible width grows on wider screens
    let VIEW_W = MIN_VIEW_W;
    const GROUND_TOP = 418;
    const LANE_MIN = 434;
    const LANE_MAX = 494;
    const BASE_Y = 478; // buildings and mines stand here
    const POP_CAP = 40;
    const QUEUE_MAX = 6;
    const START_GOLD = 400;
    const PASSIVE_INCOME = 2; // gold per second for each side
    const MINE_TIME = 3;
    const MINE_LOAD = 30;
    const CASTLE_HP = 4000;
    const GRAVITY = 900;
    const BAR_HEIGHT = 112; // bottom control bar, in CSS pixels
    const UNIT_SIZE = 1.15; // drawing scale for stick figures
    const TEAM = [
      { color: '#4cc9f0', dark: '#145a72', name: 'You' },
      { color: '#ff4d6d', dark: '#721427', name: 'Enemy' },
    ];
    const CASTLES = [
      { x: 130, front: 240 },
      { x: W - 130, front: W - 240 },
    ];
    const DEPOSITS = [
      [430, 590, 750],
      [W - 430, W - 590, W - 750],
    ];
    const TYPES = {
      miner: { name: 'Miner', cost: 150, pop: 1, build: 2.5, hp: 90, speed: 72, role: 'miner', key: '1', info: 'Gathers gold. Six can work the mines at once.' },
      sword: { name: 'Brawler', cost: 150, pop: 1, build: 2.5, hp: 150, speed: 78, dmg: 17, range: 24, cd: 0.85, anim: 0.4, role: 'melee', key: '2', info: 'Cheap, quick melee fighter.' },
      archer: { name: 'Archer', cost: 275, pop: 1, build: 3.5, hp: 90, speed: 66, dmg: 14, range: 320, cd: 1.5, anim: 0.55, role: 'ranged', key: '3', info: 'Fires arrows from long range. Fragile.' },
      guard: { name: 'Guard', cost: 400, pop: 2, build: 4.5, hp: 420, speed: 52, dmg: 22, range: 34, cd: 1.15, anim: 0.5, role: 'tank', arrowArmor: 0.5, key: '4', info: 'Spear and shield. Takes half damage from arrows.' },
      brute: { name: 'Brute', cost: 1100, pop: 4, build: 8, hp: 1500, speed: 40, dmg: 70, range: 46, cd: 2.1, anim: 0.85, role: 'heavy', splash: 48, scale: 1.85, key: '5', info: 'Giant club that hits everything nearby.' },
    };
    const UNIT_ORDER = ['miner', 'sword', 'archer', 'guard', 'brute'];
    const UPGRADES = {
      picks: { name: 'Better picks', cost: 500, info: 'Miners bring back 50% more gold.' },
      tower: { name: 'Tower archers', cost: 600, info: 'Your castle shoots twice as fast and further.' },
    };
    const AI = {
      easy: { mineMul: 0.7, think: 2.5, miners: 4, attackRatio: 1.7, minArmy: 7, upgrades: [], bruteAfter: 420 },
      normal: { mineMul: 1.0, think: 1.4, miners: 6, attackRatio: 1.3, minArmy: 6, upgrades: ['picks'], bruteAfter: 240 },
      hard: { mineMul: 1.25, think: 0.8, miners: 6, attackRatio: 1.05, minArmy: 5, upgrades: ['picks', 'tower'], bruteAfter: 150 },
    };

    let prefs = { difficulty: 'normal', speed: 1, ...storage.get('prefs', {}) };

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: MIN_VIEW_W, height: H, insetTop: 52, insetBottom: BAR_HEIGHT + 6, padding: 0, background: '#0b0d14', fit: 'height' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'gold', label: 'Gold', value: '0' },
      { id: 'army', label: 'Army', value: `0/${POP_CAP}` },
      { id: 'time', label: 'Time', value: '0:00' },
    ]);
    const minimap = h('canvas', { class: 'sl-minimap', width: 360, height: 40, title: 'Click to move the camera' });

    const ICONS = {
      miner: '<path d="M16 9v9M16 18l-4 7M16 18l4 7M16 12l-5 4M16 12l5-3"/><circle cx="16" cy="6" r="3"/><path d="M21 9l3-6M21.5 3.5l4 2"/>',
      sword: '<path d="M14 9v9M14 18l-4 7M14 18l4 7M14 12l-4 4M14 12l6-2"/><circle cx="14" cy="6" r="3"/><path d="M20 10l7-7"/>',
      archer: '<path d="M13 9v9M13 18l-4 7M13 18l4 7M13 12h9M13 12l4 1"/><circle cx="13" cy="6" r="3"/><path d="M22 4q5 8 0 16"/>',
      guard: '<path d="M12 9v9M12 18l-4 7M12 18l4 7M12 12l6 1"/><circle cx="12" cy="6" r="3"/><path d="M6 13h22"/><rect x="15" y="9" width="5" height="11" rx="2"/>',
      brute: '<path d="M14 11v8M14 19l-5 7M14 19l5 7M14 13l-5 4M14 13l7-4" stroke-width="3"/><circle cx="14" cy="6" r="4"/><path d="M21 9l4-7" stroke-width="4"/>',
    };
    const iconSvg = (type) =>
      `<svg viewBox="0 0 32 28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[type]}</svg>`;

    const cards = {};
    const unitButtons = UNIT_ORDER.map((type) => {
      const t = TYPES[type];
      const icon = h('span', { class: 'sl-card__icon' });
      icon.innerHTML = iconSvg(type);
      const progress = h('span', { class: 'sl-card__progress' });
      const count = h('span', { class: 'sl-card__count', hidden: true });
      const btn = h(
        'button',
        { class: 'sl-card', type: 'button', title: `${t.name} (${t.key}): ${t.info}`, onclick: () => train(0, type) },
        progress,
        icon,
        h('span', { class: 'sl-card__name' }, t.name),
        h('span', { class: 'sl-card__cost' }, `${t.cost}`),
        h('kbd', { class: 'sl-card__key' }, t.key),
        count,
      );
      cards[type] = { btn, progress, count };
      return btn;
    });
    const commandButtons = {};
    const commands = [
      ['retreat', 'Retreat', 'R', 'Pull everyone back inside the castle (they heal there)'],
      ['defend', 'Defend', 'D', 'Hold a line in front of the castle'],
      ['attack', 'Attack', 'A', 'Advance and attack the enemy castle'],
    ].map(([id, label, key, info]) => {
      const btn = h('button', { class: `sl-cmd sl-cmd--${id}`, type: 'button', title: `${label} (${key}): ${info}`, onclick: () => setCommand(0, id) }, label, h('kbd', {}, key));
      commandButtons[id] = btn;
      return btn;
    });
    const upgradeButtons = Object.entries(UPGRADES).map(([id, u]) => {
      const btn = h('button', { class: 'sl-upgrade', type: 'button', title: u.info, onclick: () => buyUpgrade(0, id) }, h('span', {}, u.name), h('span', { class: 'sl-upgrade__cost' }, u.cost));
      return [id, btn];
    });
    const speedBtn = h('button', { class: 'sl-upgrade sl-speed', type: 'button', title: 'Game speed (F)', onclick: () => setSpeed(prefs.speed === 1 ? 2 : 1) });
    const bar = h(
      'div',
      { class: 'sl-bar' },
      h('div', { class: 'sl-group sl-group--cmd' }, commands),
      h('div', { class: 'sl-group sl-group--units' }, unitButtons),
      h('div', { class: 'sl-group sl-group--upgrades' }, upgradeButtons.map(([, b]) => b), speedBtn),
    );
    const banner = h('div', { class: 'sl-banner', hidden: true });
    root.append(minimap, banner, bar);
    bar.addEventListener('mousedown', (event) => event.preventDefault());
    const overlay = kit.overlay(root);

    // ================================================================ state
    let state = 'menu'; // menu | playing | paused | over
    let time = 0;
    let camX = 0;
    let units = [];
    let projectiles = [];
    let effects = [];
    let sides = [];
    let mines = [];
    let nextId = 1;
    let aiTimer = 0;
    let bannerTimer = 0;
    let winner = null;
    let endTimer = 0;

    function newSide(team) {
      return {
        team,
        gold: START_GOLD,
        command: 'defend',
        queue: [],
        upgrades: { picks: false, tower: false },
        castleHp: CASTLE_HP,
        towerCd: 1,
        trained: 0,
        kills: 0,
        mined: 0,
        mineMul: team === 1 ? AI[prefs.difficulty].mineMul : 1,
      };
    }

    function setup() {
      time = 0;
      units = [];
      projectiles = [];
      effects = [];
      sides = [newSide(0), newSide(1)];
      mines = [0, 1].map((team) => DEPOSITS[team].map((x) => ({ x, slots: [null, null] })));
      winner = null;
      endTimer = 0;
      aiTimer = 0;
      camX = 0;
      for (const team of [0, 1]) {
        spawn(team, 'miner', true);
        spawn(team, 'miner', true);
      }
      updateUi();
    }

    // ================================================================ helpers
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const alive = (u) => u && !u.dead;
    const popOf = (team) =>
      units.reduce((n, u) => n + (u.team === team && !u.dead ? u.t.pop : 0), 0) + sides[team].queue.reduce((n, q) => n + TYPES[q.type].pop, 0);

    function flash(text, ms = 1800) {
      banner.textContent = text;
      banner.hidden = false;
      bannerTimer = ms / 1000;
    }

    function spawn(team, type, initial = false) {
      const t = TYPES[type];
      const c = CASTLES[team];
      const dir = team === 0 ? 1 : -1;
      const u = {
        id: nextId++,
        team,
        type,
        t,
        dir,
        face: dir,
        x: initial ? c.front + dir * (40 + Math.random() * 60) : c.front - dir * 20,
        y: LANE_MIN + Math.random() * (LANE_MAX - LANE_MIN),
        hp: t.hp,
        vx: 0,
        cd: Math.random() * 0.5,
        attackT: -1,
        hitDone: false,
        target: null,
        phase: Math.random() * 6,
        carry: 0,
        slot: null,
        mineT: 0,
        dead: false,
        deadT: 0,
        garrisoned: false,
        offset: (Math.random() - 0.5) * 36,
        hitFlash: 0,
        lastHit: -10,
      };
      units.push(u);
      if (!initial) sides[team].trained += 1;
      return u;
    }

    function train(team, type) {
      const side = sides[team];
      const t = TYPES[type];
      if (state !== 'playing' && team === 0) return false;
      if (side.gold < t.cost || side.queue.length >= QUEUE_MAX || popOf(team) + t.pop > POP_CAP) {
        if (team === 0) {
          const reason = side.gold < t.cost ? 'Not enough gold' : side.queue.length >= QUEUE_MAX ? 'Training queue is full' : 'Army is at the size limit';
          flash(reason, 1000);
        }
        return false;
      }
      side.gold -= t.cost;
      side.queue.push({ type, left: t.build });
      if (team === 0) updateUi();
      return true;
    }

    function buyUpgrade(team, id) {
      const side = sides[team];
      const up = UPGRADES[id];
      if (side.upgrades[id] || side.gold < up.cost) {
        if (team === 0 && !side.upgrades[id]) flash('Not enough gold', 1000);
        return false;
      }
      side.gold -= up.cost;
      side.upgrades[id] = true;
      if (team === 0) {
        flash(`${up.name} bought`, 1200);
        updateUi();
      }
      return true;
    }

    function setCommand(team, command) {
      sides[team].command = command;
      if (team === 0) updateUi();
    }

    function setSpeed(speed) {
      prefs.speed = speed;
      storage.set('prefs', prefs);
      updateUi();
    }

    // ================================================================ simulation
    function moveTo(u, tx, dt, speedMul = 1) {
      const dx = tx - u.x;
      if (Math.abs(dx) < 3) {
        u.vx = 0;
        return true;
      }
      const step = Math.sign(dx) * Math.min(Math.abs(dx), u.t.speed * speedMul * dt);
      u.x = clamp(u.x + step, 20, W - 20);
      u.vx = step / dt;
      u.face = Math.sign(dx);
      u.phase += Math.abs(step) * 0.13;
      return false;
    }

    function foeDistance(a, b) {
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 0.25;
    }

    function nearestFoe(u, maxDist, filter) {
      let best = null;
      let bestD = maxDist;
      for (const o of units) {
        if (o.team === u.team || o.dead || o.garrisoned) continue;
        if (filter && !filter(o)) continue;
        const d = foeDistance(u, o);
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      return best;
    }

    function startAttack(u, target) {
      u.target = target;
      u.face = target === 'castle' ? u.dir : Math.sign(target.x - u.x) || u.dir;
      u.vx = 0;
      if (u.cd > 0) return;
      u.attackT = 0;
      u.hitDone = false;
      u.cd = u.t.cd;
    }

    function damageUnit(target, amount, arrow = false, attacker = null) {
      if (target.dead) return;
      const armor = arrow && target.t.arrowArmor ? target.t.arrowArmor : 1;
      target.hp -= amount * armor;
      target.hitFlash = 0.12;
      target.lastHit = time;
      if (target.hp <= 0) {
        target.dead = true;
        target.deadT = 0;
        target.vx = 0;
        if (target.slot) {
          target.slot.deposit.slots[target.slot.index] = null;
          target.slot = null;
        }
        sides[1 - target.team].kills += 1;
        if (attacker) attacker.target = null;
      }
    }

    function damageCastle(team, amount) {
      const side = sides[team];
      if (winner !== null) return;
      side.castleHp = Math.max(0, side.castleHp - amount);
      side.castleHit = 0.2;
      if (side.castleHp <= 0) {
        winner = 1 - team;
        endTimer = 0;
      }
    }

    function strike(u) {
      const target = u.target;
      if (u.t.role === 'ranged') {
        if (target === 'castle' || alive(target)) fireArrow(u.team, u.x + u.face * 14, u.y - 42 * (u.t.scale || 1), target, u.t.dmg);
        return;
      }
      if (target === 'castle') {
        damageCastle(1 - u.team, u.t.dmg);
        spark(CASTLES[1 - u.team].front - u.dir * 6, u.y - 30, '#ffd6a5');
        return;
      }
      if (!alive(target) || Math.abs(target.x - u.x) > u.t.range + 24) return;
      if (u.t.splash) {
        for (const o of units) {
          if (o.team !== u.team && !o.dead && !o.garrisoned && Math.abs(o.x - target.x) <= u.t.splash) damageUnit(o, u.t.dmg, false, u);
        }
        effects.push({ kind: 'dust', x: target.x, y: target.y, t: 0, life: 0.5 });
      } else {
        damageUnit(target, u.t.dmg, false, u);
      }
      spark(target.x - u.face * 4, target.y - 32, '#fff');
    }

    function fireArrow(team, x, y, target, dmg) {
      const foe = 1 - team;
      let tx;
      let ty;
      if (target === 'castle') {
        tx = CASTLES[foe].front + (team === 0 ? 1 : -1) * 30;
        ty = BASE_Y - 70;
      } else {
        const dist = Math.abs(target.x - x);
        const flight = clamp(dist / 520, 0.35, 1.1);
        tx = target.x + target.vx * flight;
        ty = target.y - 30 * (target.t.scale || 1);
      }
      const flight = clamp(Math.abs(tx - x) / 520, 0.35, 1.1);
      projectiles.push({
        team,
        x,
        y,
        vx: (tx - x) / flight,
        vy: (ty - y - 0.5 * GRAVITY * flight * flight) / flight,
        left: flight,
        target,
        dmg,
        stuck: 0,
      });
    }

    function spark(x, y, color) {
      effects.push({ kind: 'spark', x, y, t: 0, life: 0.22, color });
    }

    function claimSlot(u) {
      let best = null;
      let bestD = Infinity;
      mines[u.team].forEach((deposit) => {
        deposit.slots.forEach((owner, index) => {
          if (owner) return;
          const d = Math.abs(deposit.x - u.x);
          if (d < bestD) {
            bestD = d;
            best = { deposit, index };
          }
        });
      });
      if (best) {
        best.deposit.slots[best.index] = u.id;
        best.x = best.deposit.x + (best.index === 0 ? -22 : 22);
      }
      return best;
    }

    function updateMiner(u, dt) {
      const side = sides[u.team];
      const castle = CASTLES[u.team];
      if (side.command === 'retreat') {
        u.garrisoned = moveTo(u, castle.x + u.offset * 0.4, dt) || Math.abs(u.x - castle.x) < 40;
        return;
      }
      u.garrisoned = false;
      if (u.carry > 0) {
        if (moveTo(u, castle.front - u.dir * 12, dt)) {
          side.gold += u.carry;
          side.mined += u.carry;
          if (u.team === 0) effects.push({ kind: 'text', x: u.x, y: u.y - 70, t: 0, life: 1.1, text: `+${u.carry}`, color: '#ffd166' });
          u.carry = 0;
        }
        return;
      }
      if (!u.slot) u.slot = claimSlot(u);
      if (!u.slot) {
        moveTo(u, castle.front + u.dir * (30 + Math.abs(u.offset)), dt);
        return;
      }
      if (moveTo(u, u.slot.x, dt)) {
        u.face = Math.sign(u.slot.deposit.x - u.x) || u.dir;
        u.mineT += dt;
        if (u.mineT >= MINE_TIME) {
          u.mineT = 0;
          u.carry = Math.round(MINE_LOAD * (side.upgrades.picks ? 1.5 : 1) * side.mineMul);
        }
      }
    }

    function defendSpot(u) {
      const castle = CASTLES[u.team];
      const role = { tank: 190, melee: 170, heavy: 150, ranged: 95 }[u.t.role];
      return castle.front + u.dir * (role + u.offset * 0.6);
    }

    function updateUnit(u, dt) {
      if (u.dead) {
        u.deadT += dt;
        return;
      }
      u.cd -= dt;
      u.hitFlash = Math.max(0, u.hitFlash - dt);
      if (u.garrisoned) u.hp = Math.min(u.t.hp, u.hp + u.t.hp * 0.04 * dt);

      if (u.attackT >= 0) {
        u.attackT += dt;
        if (!u.hitDone && u.attackT >= u.t.anim * 0.55) {
          u.hitDone = true;
          strike(u);
        }
        if (u.attackT >= u.t.anim) u.attackT = -1;
        u.vx = 0;
        return;
      }
      if (u.t.role === 'miner') {
        updateMiner(u, dt);
        return;
      }

      const side = sides[u.team];
      const castle = CASTLES[u.team];
      const foeCastle = CASTLES[1 - u.team];
      if (side.command === 'retreat') {
        u.garrisoned = moveTo(u, castle.x + u.offset * 0.5, dt) || Math.abs(u.x - castle.x) < 40;
        return;
      }
      u.garrisoned = false;

      let target = null;
      if (side.command === 'attack') {
        target = nearestFoe(u, u.t.role === 'ranged' ? u.t.range + 40 : 260);
      } else {
        // Defend: fight anything inside our half-zone in front of the castle.
        const zone = (o) => (o.x - castle.front) * u.dir < 560;
        target = nearestFoe(u, u.t.role === 'ranged' ? u.t.range + 40 : 360, zone);
      }

      if (target) {
        const dist = Math.abs(target.x - u.x);
        if (dist <= u.t.range) startAttack(u, target);
        else moveTo(u, target.x - Math.sign(target.x - u.x) * (u.t.range * 0.7 + Math.abs(u.offset) * 0.25), dt);
        return;
      }
      if (side.command === 'attack') {
        const reach = u.t.role === 'ranged' ? u.t.range * 0.8 : u.t.range;
        if (Math.abs(foeCastle.front - u.x) <= reach + 4 + Math.abs(u.offset) * 0.3) startAttack(u, 'castle');
        else moveTo(u, foeCastle.front - u.dir * (reach - 6), dt);
      } else if (moveTo(u, defendSpot(u), dt)) {
        u.face = u.dir;
      }
    }

    function updateProjectiles(dt) {
      for (const p of projectiles) {
        if (p.stuck) {
          p.stuck += dt;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += GRAVITY * dt;
        p.left -= dt;
        if (p.left > 0) continue;
        const foe = 1 - p.team;
        if (p.target === 'castle') {
          damageCastle(foe, p.dmg);
          p.stuck = 0.01;
        } else if (alive(p.target) && !p.target.garrisoned && Math.abs(p.target.x - p.x) < 26) {
          damageUnit(p.target, p.dmg, true);
          p.done = true;
        } else {
          // Missed: stick in the ground for a moment.
          p.y = Math.max(p.y, GROUND_TOP + 18);
          p.stuck = 0.01;
        }
      }
      projectiles = projectiles.filter((p) => !p.done && p.stuck < 1.2);
    }

    function updateCastles(dt) {
      for (const team of [0, 1]) {
        const side = sides[team];
        side.castleHit = Math.max(0, (side.castleHit || 0) - dt);
        side.towerCd -= dt;
        if (side.towerCd > 0) continue;
        const c = CASTLES[team];
        const range = side.upgrades.tower ? 460 : 380;
        const dir = team === 0 ? 1 : -1;
        const fake = { team, x: c.front, y: (LANE_MIN + LANE_MAX) / 2 };
        const foe = nearestFoe(fake, range, (o) => (o.x - c.front) * dir > -40);
        if (foe) {
          fireArrow(team, c.front - dir * 22, BASE_Y - 205, foe, 12);
          side.towerCd = side.upgrades.tower ? 0.8 : 1.6;
        } else side.towerCd = 0.2;
      }
    }

    function updateProduction(dt) {
      for (const side of sides) {
        side.gold += PASSIVE_INCOME * dt;
        const job = side.queue[0];
        if (!job) continue;
        job.left -= dt;
        if (job.left <= 0) {
          side.queue.shift();
          spawn(side.team, job.type);
        }
      }
    }

    // ---------------------------------------------------------------- computer opponent
    const power = (u) => (u.dead || u.t.role === 'miner' ? 0 : u.t.cost * (0.4 + (0.6 * u.hp) / u.t.hp));

    function aiThink() {
      const cfg = AI[prefs.difficulty];
      const me = sides[1];
      const mine = units.filter((u) => u.team === 1 && !u.dead);
      const theirs = units.filter((u) => u.team === 0 && !u.dead);
      const count = (list, type) => list.filter((u) => u.type === type).length;
      const queued = (type) => me.queue.filter((q) => q.type === type).length;

      // Economy first.
      const miners = count(mine, 'miner') + queued('miner');
      if (miners < cfg.miners && me.queue.length < 2) {
        if (me.gold >= TYPES.miner.cost) train(1, 'miner');
      } else {
        for (const up of cfg.upgrades) {
          if (!me.upgrades[up] && time > (up === 'picks' ? 80 : 160) && me.gold >= UPGRADES[up].cost + 150) buyUpgrade(1, up);
        }
        if (me.queue.length < 2) {
          // Weighted mix, nudged to counter the player's army.
          const weights = { sword: 4, archer: 3, guard: 2, brute: time > cfg.bruteAfter ? 1.4 : 0 };
          const theirArchers = count(theirs, 'archer');
          const theirMelee = count(theirs, 'sword') + count(theirs, 'brute');
          if (theirArchers > 3) weights.guard += 2;
          if (theirMelee > 5) weights.archer += 2;
          if (count(theirs, 'brute') > 0) weights.sword += 2;
          const total = Object.values(weights).reduce((a, b) => a + b, 0);
          let roll = Math.random() * total;
          let pick = 'sword';
          for (const [type, w] of Object.entries(weights)) {
            roll -= w;
            if (roll <= 0) {
              pick = type;
              break;
            }
          }
          if (me.gold >= TYPES[pick].cost) train(1, pick);
        }
      }

      // Orders.
      const myPower = mine.reduce((s, u) => s + power(u), 0);
      const theirPower = theirs.filter((u) => !u.garrisoned).reduce((s, u) => s + power(u), 0);
      const armySize = mine.filter((u) => u.t.role !== 'miner').length;
      const threatened = theirs.some((u) => u.t.role !== 'miner' && W - u.x < 1100);
      if (threatened && myPower < theirPower * 1.6) me.command = 'defend';
      else if (armySize >= cfg.minArmy && myPower >= Math.max(1, theirPower) * cfg.attackRatio) me.command = 'attack';
      else if (me.command === 'attack' && myPower < theirPower * 0.75) me.command = 'defend';
    }

    /** Nudge allies that stand on the same spot apart so fights don't become one blob. */
    function separate(dt) {
      const list = units.filter((u) => !u.dead && !u.garrisoned && u.t.role !== 'miner');
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (a.team !== b.team) continue;
          const dx = b.x - a.x;
          const reach = 9 * ((a.t.scale || 1) + (b.t.scale || 1)) / 2;
          if (Math.abs(dx) >= reach || Math.abs(b.y - a.y) > 14) continue;
          const push = Math.min(reach - Math.abs(dx), 40 * dt) / 2;
          const sign = dx === 0 ? (a.id < b.id ? 1 : -1) : Math.sign(dx);
          if (a.attackT < 0) a.x = clamp(a.x - sign * push, 20, W - 20);
          if (b.attackT < 0) b.x = clamp(b.x + sign * push, 20, W - 20);
        }
      }
    }

    function step(dt) {
      time += dt;
      updateProduction(dt);
      for (const u of units) updateUnit(u, dt);
      separate(dt);
      updateProjectiles(dt);
      updateCastles(dt);
      for (const e of effects) e.t += dt;
      effects = effects.filter((e) => e.t < e.life);
      units = units.filter((u) => !u.dead || u.deadT < 2.6);
      aiTimer -= dt;
      if (aiTimer <= 0) {
        aiTimer = AI[prefs.difficulty].think;
        aiThink();
      }
    }

    // ================================================================ camera & input
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'playing') pause();
        else if (state === 'paused') resume();
        return;
      }
      if (state !== 'playing' || event.repeat) return;
      const type = UNIT_ORDER.find((t) => TYPES[t].key === event.key);
      if (type) train(0, type);
      else if (event.code === 'KeyR') setCommand(0, 'retreat');
      else if (event.code === 'KeyD') setCommand(0, 'defend');
      else if (event.code === 'KeyA') setCommand(0, 'attack');
      else if (event.code === 'KeyF') setSpeed(prefs.speed === 1 ? 2 : 1);
      else if (event.code === 'Space') jumpToFront();
      else if (event.code === 'Home') camX = 0;
      else if (event.code === 'End') camX = W - VIEW_W;
    });
    kit.onHide(signal, () => state === 'playing' && pause());

    function jumpToFront() {
      const army = units.filter((u) => u.team === 0 && !u.dead && u.t.role !== 'miner' && !u.garrisoned);
      const x = army.length ? Math.max(...army.map((u) => u.x)) : CASTLES[0].front;
      camX = clamp(x - VIEW_W * 0.6, 0, W - VIEW_W);
    }

    let pointer = null; // last pointer position over the battlefield, in view coordinates
    let drag = null;
    view.canvas.addEventListener(
      'pointermove',
      (event) => {
        const p = view.toWorld(event.clientX, event.clientY);
        pointer = p.y >= 0 && p.y <= H ? p : null;
        if (drag) {
          camX = clamp(drag.camX - (event.clientX - drag.x) / view.scale, 0, W - VIEW_W);
        }
      },
      { signal },
    );
    view.canvas.addEventListener('pointerleave', () => (pointer = null), { signal });
    view.canvas.addEventListener(
      'pointerdown',
      (event) => {
        drag = { x: event.clientX, camX };
        view.canvas.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    const endDrag = () => (drag = null);
    view.canvas.addEventListener('pointerup', endDrag, { signal });
    view.canvas.addEventListener('pointercancel', endDrag, { signal });
    view.canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        camX = clamp(camX + (event.deltaY + event.deltaX) * 1.1, 0, W - VIEW_W);
      },
      { signal, passive: false },
    );
    function minimapJump(event) {
      const rect = minimap.getBoundingClientRect();
      const fx = (event.clientX - rect.left) / rect.width;
      camX = clamp(fx * W - VIEW_W / 2, 0, W - VIEW_W);
    }
    let mapDrag = false;
    minimap.addEventListener('pointerdown', (e) => { mapDrag = true; minimap.setPointerCapture(e.pointerId); minimapJump(e); }, { signal });
    minimap.addEventListener('pointermove', (e) => mapDrag && minimapJump(e), { signal });
    minimap.addEventListener('pointerup', () => (mapDrag = false), { signal });

    function updateCamera(dt) {
      let speed = 0;
      if (keys.isDown('ArrowLeft')) speed -= 1;
      if (keys.isDown('ArrowRight')) speed += 1;
      if (!drag && pointer && pointer.x < 36) speed -= 0.8;
      if (!drag && pointer && pointer.x > VIEW_W - 36) speed += 0.8;
      camX = clamp(camX + speed * 950 * dt, 0, W - VIEW_W);
    }

    // ================================================================ UI
    function updateUi() {
      const side = sides[0];
      if (!side) return;
      hud.set('gold', Math.floor(side.gold));
      hud.set('army', `${popOf(0)}/${POP_CAP}`);
      hud.set('time', kit.formatTime(time));
      const pop = popOf(0);
      for (const type of UNIT_ORDER) {
        const t = TYPES[type];
        const card = cards[type];
        const queued = side.queue.filter((q) => q.type === type).length;
        card.btn.classList.toggle('is-disabled', side.gold < t.cost || pop + t.pop > POP_CAP || side.queue.length >= QUEUE_MAX);
        card.count.hidden = queued === 0;
        card.count.textContent = queued;
        const job = side.queue[0];
        card.progress.style.width = job && job.type === type ? `${(1 - job.left / t.build) * 100}%` : '0%';
      }
      for (const [id, btn] of Object.entries(commandButtons)) btn.classList.toggle('is-active', side.command === id);
      for (const [id, btn] of upgradeButtons) {
        btn.disabled = side.upgrades[id];
        btn.classList.toggle('is-owned', side.upgrades[id]);
        btn.classList.toggle('is-disabled', !side.upgrades[id] && side.gold < UPGRADES[id].cost);
        btn.lastChild.textContent = side.upgrades[id] ? 'Owned' : UPGRADES[id].cost;
      }
      speedBtn.replaceChildren(h('span', {}, 'Speed'), h('span', { class: 'sl-upgrade__cost' }, `${prefs.speed}×`));
    }

    // ================================================================ drawing
    // Parallax hills, generated once.
    function ridge(seed, count, base, amp) {
      const pts = [];
      let s = seed;
      const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      for (let i = 0; i <= count; i++) pts.push(base - rnd() * amp - Math.sin(i * 0.7) * amp * 0.3);
      return pts;
    }
    const FAR = { factor: 0.25, pts: ridge(7, 40, 330, 120), color: '#3b2f5c' };
    const MID = { factor: 0.55, pts: ridge(13, 60, 380, 80), color: '#2d3f4f' };
    const decor = [];
    for (let x = 30; x < W; x += 34 + Math.random() * 40) {
      decor.push({ x, y: GROUND_TOP + 4 + Math.random() * 12, kind: Math.random() < 0.75 ? 'tuft' : 'stone', s: 0.7 + Math.random() * 0.6 });
    }
    for (let x = 60; x < W; x += 90 + Math.random() * 120) {
      decor.push({ x, y: LANE_MAX + 14 + Math.random() * 26, kind: Math.random() < 0.6 ? 'tuft' : 'stone', s: 0.8 + Math.random() * 0.8 });
    }

    function drawRidge(layer) {
      const span = W * Math.max(layer.factor, 0.6) + VIEW_W;
      const stepX = span / (layer.pts.length - 1);
      g.save();
      g.translate(-camX * layer.factor, 0);
      g.fillStyle = layer.color;
      g.beginPath();
      g.moveTo(0, H);
      layer.pts.forEach((y, i) => g.lineTo(i * stepX, y));
      g.lineTo(span, H);
      g.closePath();
      g.fill();
      g.restore();
    }

    function drawSky() {
      const sky = g.createLinearGradient(0, 0, 0, GROUND_TOP);
      sky.addColorStop(0, '#16203f');
      sky.addColorStop(0.55, '#5a3f78');
      sky.addColorStop(1, '#e08a5a');
      g.fillStyle = sky;
      g.fillRect(0, 0, VIEW_W, GROUND_TOP);
      const sunX = 620 - camX * 0.08;
      const glow = g.createRadialGradient(sunX, 300, 10, sunX, 300, 160);
      glow.addColorStop(0, 'rgba(255,220,160,0.9)');
      glow.addColorStop(0.25, 'rgba(255,170,110,0.45)');
      glow.addColorStop(1, 'rgba(255,140,90,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, VIEW_W, GROUND_TOP);
      g.fillStyle = '#ffe2b0';
      g.beginPath();
      g.arc(sunX, 300, 26, 0, Math.PI * 2);
      g.fill();
    }

    function drawGround() {
      const grd = g.createLinearGradient(0, GROUND_TOP, 0, H);
      grd.addColorStop(0, '#4f7a3a');
      grd.addColorStop(0.12, '#3d6230');
      grd.addColorStop(1, '#2a3f22');
      g.fillStyle = grd;
      g.fillRect(camX - 10, GROUND_TOP, VIEW_W + 20, H - GROUND_TOP);
      g.fillStyle = 'rgba(120, 92, 60, 0.35)';
      g.fillRect(camX - 10, LANE_MIN - 10, VIEW_W + 20, LANE_MAX - LANE_MIN + 22);
      for (const d of decor) {
        if (d.x < camX - 20 || d.x > camX + VIEW_W + 20) continue;
        if (d.kind === 'tuft') {
          g.strokeStyle = '#6c9a4c';
          g.lineWidth = 1.5;
          g.beginPath();
          for (const a of [-0.5, 0, 0.5]) {
            g.moveTo(d.x, d.y);
            g.lineTo(d.x + a * 6 * d.s, d.y - 7 * d.s);
          }
          g.stroke();
        } else {
          g.fillStyle = '#6f6a62';
          g.beginPath();
          g.ellipse(d.x, d.y, 4 * d.s, 2.6 * d.s, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    function drawMines() {
      for (const team of [0, 1]) {
        for (const deposit of mines[team]) {
          const x = deposit.x;
          if (x < camX - 80 || x > camX + VIEW_W + 80) continue;
          g.fillStyle = '#4a4e57';
          g.beginPath();
          g.moveTo(x - 30, BASE_Y - 6);
          g.lineTo(x - 22, BASE_Y - 30);
          g.lineTo(x - 6, BASE_Y - 40);
          g.lineTo(x + 12, BASE_Y - 34);
          g.lineTo(x + 28, BASE_Y - 14);
          g.lineTo(x + 30, BASE_Y - 4);
          g.closePath();
          g.fill();
          g.fillStyle = '#5d626d';
          g.beginPath();
          g.moveTo(x - 20, BASE_Y - 28);
          g.lineTo(x - 6, BASE_Y - 38);
          g.lineTo(x + 6, BASE_Y - 30);
          g.lineTo(x - 8, BASE_Y - 22);
          g.closePath();
          g.fill();
          for (const [nx, ny, r] of [[-12, -16, 4], [4, -22, 5], [16, -12, 3.5], [-2, -9, 3]]) {
            g.fillStyle = '#ffd166';
            g.beginPath();
            g.ellipse(x + nx, BASE_Y + ny, r, r * 0.75, 0.4, 0, Math.PI * 2);
            g.fill();
          }
          const tw = (Math.sin(time * 3 + x) + 1) / 2;
          g.fillStyle = `rgba(255,255,230,${tw})`;
          g.fillRect(x + 3, BASE_Y - 25, 2, 2);
        }
      }
    }

    function drawCastle(team) {
      const c = CASTLES[team];
      const side = sides[team];
      const dir = team === 0 ? 1 : -1;
      const shake = side.castleHit > 0 ? (Math.random() - 0.5) * 3 : 0;
      g.save();
      g.translate(c.x + shake, BASE_Y);
      g.scale(dir, 1);
      const stone = '#646a78';
      const edge = '#2b2f38';
      g.lineWidth = 2;
      g.strokeStyle = edge;
      g.fillStyle = stone;
      const block = (x, y, w, hgt) => {
        g.fillRect(x, y, w, hgt);
        g.strokeRect(x, y, w, hgt);
      };
      const crenels = (x, y, w) => {
        for (let k = x; k < x + w - 4; k += 14) block(k, y - 10, 9, 10);
      };
      block(-110, -150, 220, 150);
      crenels(-110, -150, 220);
      block(-132, -218, 72, 218);
      crenels(-132, -218, 72);
      block(58, -198, 62, 198);
      crenels(58, -198, 62);
      // Mortar lines.
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      for (let y = -140; y < 0; y += 18) {
        g.beginPath();
        g.moveTo(-108, y);
        g.lineTo(108, y);
        g.stroke();
      }
      // Gate.
      g.fillStyle = '#1b1d22';
      g.beginPath();
      g.moveTo(70, 0);
      g.lineTo(70, -48);
      g.arc(89, -48, 19, Math.PI, 0);
      g.lineTo(108, 0);
      g.closePath();
      g.fill();
      g.strokeStyle = '#5b4632';
      g.lineWidth = 2;
      for (let k = 74; k < 106; k += 7) {
        g.beginPath();
        g.moveTo(k, -2);
        g.lineTo(k, -56);
        g.stroke();
      }
      // Windows.
      g.fillStyle = '#1b1d22';
      for (const [wx, wy] of [[-104, -180], [-84, -180], [80, -160], [-30, -110], [10, -110]]) g.fillRect(wx, wy, 7, 16);
      // Banner.
      g.fillStyle = TEAM[team].color;
      g.beginPath();
      g.moveTo(-20, -138);
      g.lineTo(14, -138);
      g.lineTo(14, -70);
      g.lineTo(-3, -82);
      g.lineTo(-20, -70);
      g.closePath();
      g.fill();
      g.fillStyle = TEAM[team].dark;
      g.beginPath();
      g.arc(-3, -112, 8, 0, Math.PI * 2);
      g.fill();
      // Flag.
      g.strokeStyle = '#ddd';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-96, -228);
      g.lineTo(-96, -282);
      g.stroke();
      g.fillStyle = TEAM[team].color;
      g.beginPath();
      g.moveTo(-96, -282);
      for (let k = 0; k <= 34; k += 4) g.lineTo(-96 + k, -282 + Math.sin(time * 5 + k * 0.25) * 3);
      for (let k = 34; k >= 0; k -= 4) g.lineTo(-96 + k, -266 + Math.sin(time * 5 + k * 0.25) * 3);
      g.closePath();
      g.fill();
      // Tower archer.
      g.strokeStyle = TEAM[team].color;
      g.fillStyle = TEAM[team].color;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(90, -208);
      g.lineTo(90, -226);
      g.moveTo(90, -222);
      g.lineTo(100, -220);
      g.stroke();
      g.beginPath();
      g.arc(90, -231, 5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#a0723c';
      g.beginPath();
      g.arc(98, -220, 8, -1.1, 1.1);
      g.stroke();
      // Damage.
      const hp = side.castleHp / CASTLE_HP;
      if (hp < 0.6) {
        g.strokeStyle = 'rgba(0,0,0,0.55)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-60, -150);
        g.lineTo(-48, -120);
        g.lineTo(-56, -96);
        g.moveTo(40, -150);
        g.lineTo(30, -126);
        g.lineTo(44, -104);
        g.stroke();
      }
      if (hp < 0.3) {
        for (let k = 0; k < 3; k++) {
          const t = (time * 0.6 + k / 3) % 1;
          g.fillStyle = `rgba(60,60,60,${0.5 * (1 - t)})`;
          g.beginPath();
          g.arc(-20 + k * 30, -150 - t * 80, 10 + t * 18, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();

      // Health bar and garrison count (not mirrored).
      const barW = 200;
      const bx = c.x - barW / 2;
      const by = BASE_Y - 312;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(bx - 2, by - 2, barW + 4, 12);
      g.fillStyle = hp > 0.5 ? '#46d369' : hp > 0.25 ? '#ffd166' : '#ff4d4d';
      g.fillRect(bx, by, barW * hp, 8);
      const inside = units.filter((u) => u.team === team && u.garrisoned && !u.dead).length;
      if (inside) {
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(c.x - 40, by + 14, 80, 18);
        g.fillStyle = '#fff';
        g.font = '700 12px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(`${inside} inside`, c.x, by + 27);
      }
    }

    function line(x1, y1, x2, y2) {
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }

    /** Stick figure in local coordinates: feet at (0, 0), facing +x. */
    function drawUnit(u) {
      if (u.garrisoned && !u.dead) return;
      const s = (u.t.scale || 1) * UNIT_SIZE;
      const team = TEAM[u.team];
      g.save();
      g.translate(u.x, u.y);
      if (u.dead) {
        const fall = Math.min(1, u.deadT * 2.5);
        g.globalAlpha = u.deadT > 1.6 ? Math.max(0, 1 - (u.deadT - 1.6)) : 1;
        g.rotate(-u.face * fall * (Math.PI / 2));
      }
      g.scale(u.face * s, s);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const color = u.hitFlash > 0 && !u.dead ? '#ffffff' : team.color;
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = u.type === 'brute' ? 3.4 : 3;

      const moving = Math.abs(u.vx) > 1 && u.attackT < 0 && !u.dead;
      const swing = moving ? Math.sin(u.phase) * 0.55 : 0;
      const hipY = -24;
      const neckY = -46;
      const headY = -54;
      line(0, hipY, Math.sin(swing) * 12, 0);
      line(0, hipY, Math.sin(-swing) * 12, 0);
      line(0, hipY, 0, neckY);
      g.beginPath();
      g.arc(0, headY, u.type === 'brute' ? 8 : 7, 0, Math.PI * 2);
      g.fill();

      const shoulder = { x: 0, y: neckY + 4 };
      const armLen = 15;
      const hand = (phi, len = armLen) => ({ x: shoulder.x + Math.sin(phi) * len, y: shoulder.y + Math.cos(phi) * len });

      // Swing angle (radians from straight down, + is forwards) for melee-style actions.
      let p = u.attackT >= 0 ? u.attackT / u.t.anim : -1;
      if (u.type === 'miner' && u.mineT > 0 && Math.abs(u.vx) < 1) p = (u.mineT * 1.1) % 1;
      const swingArm = (pp) => {
        if (pp < 0) return 0.45 + swing * 0.8;
        if (pp < 0.45) return 0.45 - (pp / 0.45) * 3.1;
        if (pp < 0.65) return -2.65 + ((pp - 0.45) / 0.2) * 4.0;
        return 1.35 - ((pp - 0.65) / 0.35) * 0.9;
      };

      // Back arm.
      const backPhi = moving ? -swing * 0.8 - 0.2 : -0.35;
      let back = hand(backPhi);

      if (u.type === 'archer') {
        const draw = p >= 0 ? Math.min(1, p / 0.5) : 0;
        const front = hand(Math.PI / 2 - (moving ? 0.9 : 0));
        back = { x: front.x - 9 - draw * 9, y: front.y };
        line(shoulder.x, shoulder.y, front.x, front.y);
        line(shoulder.x, shoulder.y, back.x, back.y);
        g.strokeStyle = '#a0723c';
        g.lineWidth = 2.2;
        g.beginPath();
        g.arc(front.x - 5, front.y, 13, -1.1, 1.1);
        g.stroke();
        const top = { x: front.x - 5 + Math.cos(-1.1) * 13, y: front.y + Math.sin(-1.1) * 13 };
        const bottom = { x: top.x, y: front.y - (top.y - front.y) };
        g.strokeStyle = 'rgba(255,255,255,0.7)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(top.x, top.y);
        g.lineTo(back.x, back.y);
        g.lineTo(bottom.x, bottom.y);
        g.stroke();
        if (p >= 0 && p < 0.55) {
          g.strokeStyle = '#ddd';
          g.lineWidth = 1.5;
          line(back.x, back.y, front.x + 8, front.y);
        }
      } else if (u.type === 'guard') {
        const thrust = p >= 0 ? Math.sin(Math.min(1, p) * Math.PI) : 0;
        const front = hand(1.25 + thrust * 0.2, armLen + thrust * 6);
        line(shoulder.x, shoulder.y, front.x, front.y);
        line(shoulder.x, shoulder.y, back.x, back.y);
        g.strokeStyle = '#c9ced6';
        g.lineWidth = 2.2;
        line(front.x - 16, front.y + 2, front.x + 26 + thrust * 8, front.y - 3);
        g.fillStyle = '#e8ecf2';
        g.beginPath();
        g.moveTo(front.x + 26 + thrust * 8, front.y - 7);
        g.lineTo(front.x + 34 + thrust * 8, front.y - 4);
        g.lineTo(front.x + 26 + thrust * 8, front.y);
        g.fill();
        g.fillStyle = team.dark;
        g.strokeStyle = color;
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(9, -33, 6, 14, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else {
        const phi = swingArm(p);
        const front = hand(phi);
        line(shoulder.x, shoulder.y, front.x, front.y);
        line(shoulder.x, shoulder.y, back.x, back.y);
        const dx = Math.sin(phi);
        const dy = Math.cos(phi);
        if (u.type === 'sword') {
          g.strokeStyle = '#d9dde3';
          g.lineWidth = 2.4;
          line(front.x, front.y, front.x + dx * 17, front.y + dy * 17);
          g.strokeStyle = '#8a6a3a';
          line(front.x - dy * 4, front.y + dx * 4, front.x + dy * 4, front.y - dx * 4);
        } else if (u.type === 'miner') {
          g.strokeStyle = '#8b5a2b';
          g.lineWidth = 2.2;
          const tip = { x: front.x + dx * 14, y: front.y + dy * 14 };
          line(front.x - dx * 3, front.y - dy * 3, tip.x, tip.y);
          g.strokeStyle = '#b8bec6';
          g.lineWidth = 2.6;
          line(tip.x - dy * 7, tip.y + dx * 7, tip.x + dy * 6, tip.y - dx * 6);
          if (u.carry > 0) {
            g.fillStyle = '#c9a227';
            g.beginPath();
            g.arc(-8, -40, 6, 0, Math.PI * 2);
            g.fill();
          }
        } else if (u.type === 'brute') {
          g.strokeStyle = '#6b4423';
          g.lineWidth = 6;
          line(front.x, front.y, front.x + dx * 22, front.y + dy * 22);
          g.fillStyle = '#6b4423';
          g.beginPath();
          g.arc(front.x + dx * 24, front.y + dy * 24, 6, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();

      if (!u.dead && u.hp < u.t.hp && time - u.lastHit < 2.5) {
        const w = 26 * s;
        const y = u.y - 72 * s;
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(u.x - w / 2 - 1, y - 1, w + 2, 5);
        g.fillStyle = u.team === 0 ? '#46d369' : '#ff6b6b';
        g.fillRect(u.x - w / 2, y, w * Math.max(0, u.hp / u.t.hp), 3);
      }
    }

    function drawProjectiles() {
      for (const p of projectiles) {
        const angle = p.stuck ? Math.atan2(1, 0.5 * Math.sign(p.vx)) : Math.atan2(p.vy, p.vx);
        g.save();
        g.globalAlpha = p.stuck ? Math.max(0, 1 - p.stuck) : 1;
        g.translate(p.x, p.y);
        g.rotate(angle);
        g.strokeStyle = '#e8e2d0';
        g.lineWidth = 1.6;
        line(-12, 0, 2, 0);
        g.strokeStyle = TEAM[p.team].color;
        line(-12, 0, -9, -3);
        line(-12, 0, -9, 3);
        g.restore();
      }
    }

    function drawEffects() {
      for (const e of effects) {
        const k = e.t / e.life;
        if (e.kind === 'spark') {
          g.strokeStyle = e.color;
          g.globalAlpha = 1 - k;
          g.lineWidth = 1.5;
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            line(e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, e.x + Math.cos(a) * (5 + k * 9), e.y + Math.sin(a) * (5 + k * 9));
          }
          g.globalAlpha = 1;
        } else if (e.kind === 'dust') {
          g.fillStyle = `rgba(160,130,100,${0.5 * (1 - k)})`;
          g.beginPath();
          g.ellipse(e.x, e.y, 20 + k * 40, 6 + k * 8, 0, 0, Math.PI * 2);
          g.fill();
        } else if (e.kind === 'text') {
          g.globalAlpha = 1 - k;
          g.fillStyle = e.color;
          g.font = '800 14px Arial, sans-serif';
          g.textAlign = 'center';
          g.fillText(e.text, e.x, e.y - k * 24);
          g.globalAlpha = 1;
        }
      }
    }

    function drawMinimap() {
      const m = minimap.getContext('2d');
      const mw = minimap.width;
      const mh = minimap.height;
      m.clearRect(0, 0, mw, mh);
      m.fillStyle = 'rgba(10,12,20,0.75)';
      m.fillRect(0, 0, mw, mh);
      const sx = mw / W;
      for (const team of [0, 1]) {
        const c = CASTLES[team];
        m.fillStyle = TEAM[team].color;
        m.globalAlpha = 0.35 + 0.65 * (sides[team].castleHp / CASTLE_HP);
        m.fillRect((c.x - 110) * sx, 8, 220 * sx, mh - 16);
        m.globalAlpha = 1;
        for (const d of mines[team]) {
          m.fillStyle = '#ffd166';
          m.fillRect(d.x * sx - 1.5, mh - 10, 3, 3);
        }
      }
      for (const u of units) {
        if (u.dead || u.garrisoned) continue;
        m.fillStyle = TEAM[u.team].color;
        const size = u.type === 'brute' ? 4 : 2.5;
        m.fillRect(u.x * sx - size / 2, 12 + ((u.y - LANE_MIN) / (LANE_MAX - LANE_MIN)) * (mh - 26), size, size);
      }
      m.strokeStyle = '#fff';
      m.lineWidth = 1.5;
      m.strokeRect(camX * sx + 0.75, 0.75, VIEW_W * sx - 1.5, mh - 1.5);
    }

    function draw() {
      VIEW_W = Math.min(W, view.width);
      camX = clamp(camX, 0, W - VIEW_W);
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, VIEW_W, H);
      g.clip();
      drawSky();
      drawRidge(FAR);
      drawRidge(MID);
      g.translate(-camX, 0);
      drawGround();
      drawMines();
      drawCastle(0);
      drawCastle(1);
      const visible = units.filter((u) => u.x > camX - 80 && u.x < camX + VIEW_W + 80).sort((a, b) => a.y - b.y);
      for (const u of visible) drawUnit(u);
      drawProjectiles();
      drawEffects();
      g.restore();
      drawMinimap();
    }

    // ================================================================ flow
    function start(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      setup();
      state = 'playing';
      overlay.hide();
      flash('Train miners for gold, then build an army', 2600);
    }

    function pause() {
      state = 'paused';
      overlay.show({
        title: 'Paused',
        stats: [
          ['Time', kit.formatTime(time)],
          ['Your castle', `${Math.ceil((sides[0].castleHp / CASTLE_HP) * 100)}%`],
          ['Enemy castle', `${Math.ceil((sides[1].castleHp / CASTLE_HP) * 100)}%`],
        ],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => start() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function resume() {
      state = 'playing';
      overlay.hide();
    }

    function finish() {
      state = 'over';
      const won = winner === 0;
      let record = null;
      if (won) {
        storage.set(`wins:${prefs.difficulty}`, storage.get(`wins:${prefs.difficulty}`, 0) + 1);
        record = kit.best(storage, `fastest:${prefs.difficulty}`, Math.floor(time), { lowerIsBetter: true });
      }
      overlay.show({
        kicker: won ? (record && record.isNew ? 'Victory · new record' : 'Victory') : 'Defeat',
        title: won ? 'The enemy castle has fallen' : 'Your castle has fallen',
        stats: [
          ['Time', kit.formatTime(time)],
          ['Trained', sides[0].trained],
          ['Defeated', sides[0].kills],
          ['Gold mined', Math.round(sides[0].mined)],
        ],
        options: difficultyOption(),
        buttons: [
          { label: won ? 'Play again' : 'Try again', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function difficultyOption() {
      return [
        {
          id: 'difficulty',
          label: 'Enemy',
          value: prefs.difficulty,
          choices: [
            { value: 'easy', label: 'Easy' },
            { value: 'normal', label: 'Normal' },
            { value: 'hard', label: 'Hard' },
          ],
        },
      ];
    }

    function showStart() {
      state = 'menu';
      const wins = ['easy', 'normal', 'hard'].map((d) => storage.get(`wins:${d}`, 0));
      overlay.show({
        title: 'Siege Line',
        text: 'Train Miners to gather gold, spend it on Brawlers, Archers, Guards and Brutes, then order your army to Defend or Attack. Destroy the enemy castle before it destroys yours.',
        stats: wins.some(Boolean) ? [['Wins (E/N/H)', wins.join(' / ')]] : undefined,
        options: difficultyOption(),
        buttons: [
          { label: 'Battle', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ main loop
    let uiTimer = 0;
    kit.loop(signal, (dt) => {
      if (state === 'playing') {
        const total = dt * prefs.speed;
        const steps = Math.ceil(total / (1 / 60));
        for (let i = 0; i < steps && state === 'playing'; i++) step(total / steps);
        if (winner !== null) {
          endTimer += dt;
          if (endTimer > 1.5) finish();
        }
        updateCamera(dt);
        uiTimer -= dt;
        if (uiTimer <= 0) {
          uiTimer = 0.1;
          updateUi();
        }
      }
      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0) banner.hidden = true;
      }
      draw();
    }).start();

    setup();
    showStart();

    // Read-only hook for automated tests: open index.html?debug#/play/siege-line
    if (/[?&]debug\b/.test(location.search)) {
      window.__siegeLine = {
        get sides() { return sides; },
        get units() { return units; },
        get state() { return state; },
        get time() { return time; },
        setSpeed(n) { prefs.speed = n; },
      };
    }
    return () => {
      if (window.__siegeLine) delete window.__siegeLine;
    };
  },
});
