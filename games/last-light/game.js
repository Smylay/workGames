// Last Light: survive ten minutes of night. Weapons fire on their own; you choose where to
// stand and which upgrades to take as you level up.
WorkGames.registerGame('last-light', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/last-light/style.css');

    // ================================================================ tuning
    const H = 540;
    const MIN_W = 960;
    const WIN_TIME = 600; // seconds
    const BASE_SPEED = 150;
    const BASE_HP = 100;
    const PICKUP_RADIUS = 75;
    const MAX_WEAPONS = 6;
    const MAX_PASSIVES = 6;
    const MAX_LEVEL = 5;

    const ENEMIES = {
      wisp: { r: 10, hp: 9, speed: 72, dmg: 6, xp: 1, color: '#9be7ff' },
      ghoul: { r: 13, hp: 24, speed: 56, dmg: 10, xp: 2, color: '#b5e48c' },
      bat: { r: 8, hp: 7, speed: 120, dmg: 5, xp: 1, color: '#cdb4db' },
      brute: { r: 22, hp: 130, speed: 40, dmg: 18, xp: 6, color: '#f4a261' },
      spitter: { r: 12, hp: 32, speed: 50, dmg: 8, xp: 4, color: '#e9c46a', ranged: true },
      elite: { r: 28, hp: 900, speed: 52, dmg: 26, xp: 40, color: '#ff6b6b', elite: true },
      boss: { r: 46, hp: 6000, speed: 58, dmg: 40, xp: 200, color: '#c77dff', boss: true },
    };

    // Each weapon: per-level stats (index 0 = level 1).
    const WEAPONS = {
      bolt: { name: 'Spark Bolt', info: 'Fires at the nearest enemy.', cd: [0.9, 0.8, 0.7, 0.6, 0.5], dmg: [12, 15, 18, 22, 26], count: [1, 1, 2, 2, 3], pierce: [1, 1, 2, 2, 3] },
      orbit: { name: 'Orbit Shards', info: 'Blades circle around you.', dmg: [8, 10, 12, 15, 18], count: [2, 3, 3, 4, 5], radius: [70, 76, 84, 92, 100], speed: [2.6, 2.8, 3.0, 3.3, 3.6] },
      frost: { name: 'Frost Pulse', info: 'A ring of cold that hurts and slows.', cd: [3.2, 3.0, 2.7, 2.4, 2.2], dmg: [15, 19, 24, 29, 35], radius: [120, 135, 150, 170, 190] },
      chain: { name: 'Chain Arc', info: 'Lightning that jumps between enemies.', cd: [2.0, 1.8, 1.6, 1.4, 1.2], dmg: [18, 22, 27, 33, 40], jumps: [2, 3, 3, 4, 5] },
      bomb: { name: 'Ember Bomb', info: 'Lobbed bombs that leave fire behind.', cd: [2.5, 2.3, 2.0, 1.8, 1.6], dmg: [25, 31, 38, 46, 55], count: [1, 1, 2, 2, 3], radius: [60, 66, 72, 80, 90] },
      crescent: { name: 'Crescent', info: 'Slashes to either side of you.', cd: [1.2, 1.1, 1.0, 0.9, 0.8], dmg: [20, 25, 31, 38, 45], width: [110, 120, 130, 140, 150] },
    };
    const PASSIVES = {
      might: { name: 'Might', info: '+10% damage' },
      haste: { name: 'Haste', info: '−7% weapon cooldowns' },
      reach: { name: 'Reach', info: '+10% area' },
      swift: { name: 'Swift Boots', info: '+8% move speed' },
      vigor: { name: 'Vigor', info: '+20 max health' },
      renew: { name: 'Renewal', info: '+0.4 health per second' },
      magnet: { name: 'Magnet', info: '+35% pickup range' },
      armor: { name: 'Armor', info: '−1 damage from every hit' },
    };
    const ICON_COLORS = { bolt: '#7cf6ff', orbit: '#c3f0ca', frost: '#a5d8ff', chain: '#ffe066', bomb: '#ff922b', crescent: '#f8f9fa' };

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: MIN_W, height: H, insetTop: 52, padding: 0, background: '#04050a', fit: 'height' });
    const g = view.ctx;
    const xpBar = h('div', { class: 'lt-xp' }, h('span', { class: 'lt-xp__fill' }), h('span', { class: 'lt-xp__label' }));
    root.append(xpBar);
    const hud = kit.hud(root, [
      { id: 'time', label: 'Time', value: '0:00' },
      { id: 'kills', label: 'Defeated' },
      { id: 'level', label: 'Level', value: '1' },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ state
    let state = 'menu'; // menu | play | levelup | paused | over
    let W = MIN_W;
    let player;
    let enemies = [];
    let shots = [];
    let enemyShots = [];
    let gems = [];
    let pickups = [];
    let fx = [];
    let fires = [];
    let numbers = [];
    let weapons = {}; // id → { level, cd, angle? }
    let passives = {}; // id → level
    let time = 0;
    let kills = 0;
    let level = 1;
    let xp = 0;
    let spawnAcc = 0;
    let nextElite = 120;
    let nextSwarm = 75;
    let bossesDone = { 300: false, 540: false };
    let pendingLevels = 0;
    let camX = 0;
    let camY = 0;
    let flash = 0;

    const rand = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const pLevel = (id) => passives[id] || 0;
    const mult = {
      dmg: () => 1 + 0.1 * pLevel('might'),
      cd: () => Math.pow(0.93, pLevel('haste')),
      area: () => 1 + 0.1 * pLevel('reach'),
      speed: () => 1 + 0.08 * pLevel('swift'),
      magnet: () => 1 + 0.35 * pLevel('magnet'),
    };
    const xpNeeded = (l) => Math.floor(5 + (l - 1) * 7 + Math.pow(l - 1, 1.55));

    // ================================================================ setup
    function newGame() {
      player = { x: 0, y: 0, hp: BASE_HP, maxHp: BASE_HP, facing: 1, hurt: 0, iframes: 0, vx: 0, vy: 0 };
      enemies = [];
      shots = [];
      enemyShots = [];
      gems = [];
      pickups = [];
      fx = [];
      fires = [];
      numbers = [];
      weapons = { bolt: { level: 1, cd: 0.5 } };
      passives = {};
      time = 0;
      kills = 0;
      level = 1;
      xp = 0;
      spawnAcc = 0;
      nextElite = 120;
      nextSwarm = 75;
      bossesDone = { 300: false, 540: false };
      pendingLevels = 0;
      state = 'play';
      overlay.hide();
      updateHud();
    }

    // ================================================================ spawning
    function spawnEnemy(type, x, y) {
      const t = ENEMIES[type];
      const scale = 1 + time / 110; // enemies toughen over the night
      const hp = t.hp * (t.boss || t.elite ? 1 + time / 300 : scale);
      if (x === undefined) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.hypot(W, H) / 2 + 40 + Math.random() * 60;
        x = player.x + Math.cos(a) * d;
        y = player.y + Math.sin(a) * d;
      }
      enemies.push({ type, t, x, y, hp, maxHp: hp, slow: 0, hit: 0, kx: 0, ky: 0, shootCd: rand(1.5, 3), touchCd: 0, wobble: Math.random() * 6 });
    }

    function director(dt) {
      const minute = time / 60;
      const target = Math.min(320, 10 + minute * 20 + minute * minute * 2.2);
      const rate = 2.2 + minute * 4.2; // spawns per second while below target
      if (enemies.length < target) spawnAcc += rate * dt;
      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        const roll = Math.random();
        let type = 'wisp';
        if (minute >= 1) type = roll < 0.55 ? 'ghoul' : 'wisp';
        if (minute >= 3 && roll > 0.85) type = 'spitter';
        if (minute >= 4 && roll > 0.93) type = 'brute';
        if (minute >= 6 && roll < 0.2) type = 'brute';
        spawnEnemy(type);
      }
      if (time >= nextSwarm) {
        nextSwarm += rand(35, 55);
        const a = Math.random() * Math.PI * 2;
        const d = Math.hypot(W, H) / 2 + 60;
        const count = 10 + Math.floor(minute * 2);
        for (let i = 0; i < count; i++) spawnEnemy('bat', player.x + Math.cos(a) * d + rand(-60, 60), player.y + Math.sin(a) * d + rand(-60, 60));
      }
      if (time >= nextElite) {
        nextElite += 60;
        spawnEnemy('elite');
      }
      for (const at of [300, 540]) {
        if (!bossesDone[at] && time >= at) {
          bossesDone[at] = true;
          spawnEnemy('boss');
          banner(at === 300 ? 'Something big is coming…' : 'The final terror');
        }
      }
    }

    // ================================================================ combat helpers
    function damage(e, amount, knock = 0, fromX = player.x, fromY = player.y) {
      if (e.dead) return;
      const dealt = amount * mult.dmg();
      e.hp -= dealt;
      e.hit = 0.1;
      if (knock && !e.t.boss) {
        const a = Math.atan2(e.y - fromY, e.x - fromX);
        e.kx += Math.cos(a) * knock;
        e.ky += Math.sin(a) * knock;
      }
      if (numbers.length < 24) numbers.push({ x: e.x + rand(-6, 6), y: e.y - e.t.r, v: Math.round(dealt), t: 0 });
      if (e.hp <= 0) kill(e);
    }

    function kill(e) {
      e.dead = true;
      kills += 1;
      fx.push({ kind: 'pop', x: e.x, y: e.y, r: e.t.r, color: e.t.color, t: 0, life: 0.35 });
      gems.push({ x: e.x, y: e.y, v: e.t.xp, pull: false });
      if (e.t.elite || e.t.boss) pickups.push({ kind: 'chest', x: e.x, y: e.y });
      else if (Math.random() < 0.008) pickups.push({ kind: 'heart', x: e.x, y: e.y });
      else if (Math.random() < 0.003) pickups.push({ kind: 'magnet', x: e.x, y: e.y });
    }

    function nearest(x, y, maxD = Infinity, exclude) {
      let best = null;
      let bd = maxD * maxD;
      for (const e of enemies) {
        if (e.dead || (exclude && exclude.has(e))) continue;
        const d = (e.x - x) ** 2 + (e.y - y) ** 2;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      return best;
    }

    function hurtPlayer(amount) {
      if (player.iframes > 0) return;
      const taken = Math.max(1, amount - pLevel('armor'));
      player.hp -= taken;
      player.hurt = 0.25;
      player.iframes = 0.5;
      flash = 0.25;
      if (player.hp <= 0) {
        player.hp = 0;
        gameOver(false);
      }
    }

    // ================================================================ weapons
    function fireWeapons(dt) {
      for (const [id, w] of Object.entries(weapons)) {
        const L = w.level - 1;
        const def = WEAPONS[id];
        if (id === 'orbit') {
          w.angle = (w.angle || 0) + def.speed[L] * dt;
          continue;
        }
        w.cd -= dt;
        if (w.cd > 0) continue;
        w.cd = def.cd[L] * mult.cd();
        if (id === 'bolt') {
          const used = new Set();
          for (let i = 0; i < def.count[L]; i++) {
            const target = nearest(player.x, player.y, 520, used) || nearest(player.x, player.y, 520);
            if (!target) break;
            used.add(target);
            const a = Math.atan2(target.y - player.y, target.x - player.x);
            shots.push({ kind: 'bolt', x: player.x, y: player.y, vx: Math.cos(a) * 430, vy: Math.sin(a) * 430, dmg: def.dmg[L], pierce: def.pierce[L], life: 1.4, hitSet: new Set() });
          }
        } else if (id === 'frost') {
          const R = def.radius[L] * mult.area();
          fx.push({ kind: 'ring', x: player.x, y: player.y, r: R, t: 0, life: 0.45 });
          for (const e of enemies) {
            if (!e.dead && (e.x - player.x) ** 2 + (e.y - player.y) ** 2 < (R + e.t.r) ** 2) {
              e.slow = 2;
              damage(e, def.dmg[L], 40);
            }
          }
        } else if (id === 'chain') {
          let from = { x: player.x, y: player.y };
          const hitSet = new Set();
          let target = nearest(player.x, player.y, 340);
          const points = [from];
          for (let j = 0; target && j <= def.jumps[L]; j++) {
            hitSet.add(target);
            damage(target, def.dmg[L]);
            points.push({ x: target.x, y: target.y });
            from = target;
            target = nearest(from.x, from.y, 130 * mult.area(), hitSet);
          }
          if (points.length > 1) fx.push({ kind: 'bolt', points, t: 0, life: 0.18 });
        } else if (id === 'bomb') {
          for (let i = 0; i < def.count[L]; i++) {
            const pool = enemies.filter((e) => !e.dead && (e.x - player.x) ** 2 + (e.y - player.y) ** 2 < 420 * 420);
            const target = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
            const tx = target ? target.x : player.x + rand(-200, 200);
            const ty = target ? target.y : player.y + rand(-200, 200);
            shots.push({ kind: 'bomb', x: player.x, y: player.y, sx: player.x, sy: player.y, tx, ty, t: 0, dur: 0.7, dmg: def.dmg[L], r: def.radius[L] * mult.area() });
          }
        } else if (id === 'crescent') {
          w.side = -(w.side || -player.facing);
          const width = def.width[L] * mult.area();
          const cx = player.x + w.side * (width / 2 + 10);
          fx.push({ kind: 'slash', x: cx, y: player.y, w: width, side: w.side, t: 0, life: 0.22 });
          for (const e of enemies) {
            if (e.dead) continue;
            if (Math.abs(e.x - cx) < width / 2 + e.t.r && Math.abs(e.y - player.y) < 38 + e.t.r) damage(e, def.dmg[L], 70);
          }
        }
      }
    }

    function updateShots(dt) {
      for (const s of shots) {
        if (s.kind === 'bolt') {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.life -= dt;
          for (const e of enemies) {
            if (e.dead || s.hitSet.has(e)) continue;
            if ((e.x - s.x) ** 2 + (e.y - s.y) ** 2 < (e.t.r + 5) ** 2) {
              s.hitSet.add(e);
              damage(e, s.dmg, 30, s.x - s.vx, s.y - s.vy);
              s.pierce -= 1;
              if (s.pierce <= 0) {
                s.life = 0;
                break;
              }
            }
          }
        } else if (s.kind === 'bomb') {
          s.t += dt;
          const k = Math.min(1, s.t / s.dur);
          s.x = s.sx + (s.tx - s.sx) * k;
          s.y = s.sy + (s.ty - s.sy) * k - Math.sin(k * Math.PI) * 80;
          if (k >= 1) {
            s.life = 0;
            fx.push({ kind: 'boom', x: s.tx, y: s.ty, r: s.r, t: 0, life: 0.35 });
            fires.push({ x: s.tx, y: s.ty, r: s.r * 0.8, t: 2, tick: 0 });
            for (const e of enemies) if (!e.dead && (e.x - s.tx) ** 2 + (e.y - s.ty) ** 2 < (s.r + e.t.r) ** 2) damage(e, s.dmg, 60, s.tx, s.ty);
          } else s.life = 1;
        }
      }
      shots = shots.filter((s) => s.life > 0);

      // Burning ground.
      for (const f of fires) {
        f.t -= dt;
        f.tick -= dt;
        if (f.tick <= 0) {
          f.tick = 0.4;
          for (const e of enemies) if (!e.dead && (e.x - f.x) ** 2 + (e.y - f.y) ** 2 < (f.r + e.t.r) ** 2) damage(e, 5);
        }
      }
      fires = fires.filter((f) => f.t > 0);

      // Orbit shards hit what they touch.
      const orbit = weapons.orbit;
      if (orbit) {
        const L = orbit.level - 1;
        const def = WEAPONS.orbit;
        const R = def.radius[L] * mult.area();
        orbit.points = [];
        for (let i = 0; i < def.count[L]; i++) {
          const a = orbit.angle + (i / def.count[L]) * Math.PI * 2;
          const p = { x: player.x + Math.cos(a) * R, y: player.y + Math.sin(a) * R };
          orbit.points.push(p);
          for (const e of enemies) {
            if (e.dead || (e.orbitCd || 0) > 0) continue;
            if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (e.t.r + 12) ** 2) {
              e.orbitCd = 0.4;
              damage(e, def.dmg[L], 50, p.x, p.y);
            }
          }
        }
      }

      for (const s of enemyShots) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        if ((s.x - player.x) ** 2 + (s.y - player.y) ** 2 < 14 * 14) {
          hurtPlayer(s.dmg);
          s.life = 0;
        }
      }
      enemyShots = enemyShots.filter((s) => s.life > 0);
    }

    // ================================================================ enemies (with a spatial grid for crowding)
    const CELL = 48;
    function updateEnemies(dt) {
      const grid = new Map();
      for (const e of enemies) {
        if (e.dead) continue;
        const key = `${Math.floor(e.x / CELL)},${Math.floor(e.y / CELL)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(e);
      }
      const farLimit = Math.hypot(W, H) * 0.9;
      for (const e of enemies) {
        if (e.dead) continue;
        e.hit = Math.max(0, e.hit - dt);
        e.slow = Math.max(0, e.slow - dt);
        e.touchCd = Math.max(0, e.touchCd - dt);
        if (e.orbitCd) e.orbitCd = Math.max(0, e.orbitCd - dt);
        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const dist = Math.hypot(dx, dy) || 1;
        // Enemies left far behind reappear ahead of the player.
        if (dist > farLimit && !e.t.boss) {
          const a = Math.random() * Math.PI * 2;
          const d = Math.hypot(W, H) / 2 + 40;
          e.x = player.x + Math.cos(a) * d;
          e.y = player.y + Math.sin(a) * d;
          continue;
        }
        let speed = e.t.speed * (e.slow > 0 ? 0.55 : 1);
        let mx = dx / dist;
        let my = dy / dist;
        if (e.t.ranged) {
          if (dist < 210) {
            mx = -mx;
            my = -my;
          } else if (dist < 260) speed = 0;
          e.shootCd -= dt;
          if (e.shootCd <= 0 && dist < 420) {
            e.shootCd = rand(2.2, 3);
            enemyShots.push({ x: e.x, y: e.y, vx: (dx / dist) * 180, vy: (dy / dist) * 180, life: 3, dmg: e.t.dmg });
          }
        }
        // Separation from neighbours.
        let sepX = 0;
        let sepY = 0;
        const cx = Math.floor(e.x / CELL);
        const cy = Math.floor(e.y / CELL);
        for (let i = -1; i <= 1; i++) {
          for (let j = -1; j <= 1; j++) {
            const cell = grid.get(`${cx + i},${cy + j}`);
            if (!cell) continue;
            for (const o of cell) {
              if (o === e) continue;
              const ox = e.x - o.x;
              const oy = e.y - o.y;
              const min = e.t.r + o.t.r;
              const d2 = ox * ox + oy * oy;
              if (d2 > 0 && d2 < min * min) {
                const d = Math.sqrt(d2);
                sepX += (ox / d) * (min - d);
                sepY += (oy / d) * (min - d);
              }
            }
          }
        }
        e.x += (mx * speed + e.kx) * dt + sepX * 0.25;
        e.y += (my * speed + e.ky) * dt + sepY * 0.25;
        e.kx *= Math.pow(0.02, dt);
        e.ky *= Math.pow(0.02, dt);
        // Contact damage.
        if (dist < e.t.r + 12 && e.touchCd <= 0) {
          e.touchCd = 0.5;
          hurtPlayer(e.t.dmg * (1 + time / 600));
        }
      }
      enemies = enemies.filter((e) => !e.dead);
    }

    // ================================================================ pickups & levelling
    function updatePickups(dt) {
      const radius = PICKUP_RADIUS * mult.magnet();
      for (const gem of gems) {
        const dx = player.x - gem.x;
        const dy = player.y - gem.y;
        const d = Math.hypot(dx, dy);
        if (gem.pull || d < radius) {
          gem.pull = true;
          const sp = 380 + (gem.speedUp = (gem.speedUp || 0) + dt * 600);
          gem.x += (dx / (d || 1)) * sp * dt;
          gem.y += (dy / (d || 1)) * sp * dt;
        }
        if (d < 16) {
          gem.taken = true;
          gainXp(gem.v);
        }
      }
      gems = gems.filter((g2) => !g2.taken);
      // Merge far-away gems so the count stays manageable.
      if (gems.length > 400) {
        const keep = gems.slice(-300);
        const merged = gems.slice(0, -300).reduce((sum, g2) => sum + g2.v, 0);
        keep[0].v += merged;
        gems = keep;
      }
      for (const p of pickups) {
        if ((p.x - player.x) ** 2 + (p.y - player.y) ** 2 < 26 * 26) {
          p.taken = true;
          if (p.kind === 'heart') {
            player.hp = Math.min(player.maxHp, player.hp + 30);
            banner('+30 health', 0.9);
          } else if (p.kind === 'magnet') {
            for (const gem of gems) gem.pull = true;
            banner('Magnet!', 0.9);
          } else if (p.kind === 'chest') {
            pendingLevels += 1;
            banner('Treasure: free upgrade!', 1.2);
          }
        }
      }
      pickups = pickups.filter((p) => !p.taken);
    }

    function gainXp(v) {
      xp += v;
      while (xp >= xpNeeded(level)) {
        xp -= xpNeeded(level);
        level += 1;
        pendingLevels += 1;
      }
    }

    function choices() {
      const pool = [];
      const weaponCount = Object.keys(weapons).length;
      const passiveCount = Object.keys(passives).length;
      for (const [id, def] of Object.entries(WEAPONS)) {
        const lv = weapons[id] ? weapons[id].level : 0;
        if (lv === 0 && weaponCount >= MAX_WEAPONS) continue;
        if (lv < MAX_LEVEL) pool.push({ kind: 'weapon', id, name: def.name, level: lv + 1, info: lv === 0 ? def.info : nextWeaponInfo(id, lv) });
      }
      for (const [id, def] of Object.entries(PASSIVES)) {
        const lv = passives[id] || 0;
        if (lv === 0 && passiveCount >= MAX_PASSIVES) continue;
        if (lv < MAX_LEVEL) pool.push({ kind: 'passive', id, name: def.name, level: lv + 1, info: def.info });
      }
      // Random order, nudged towards upgrading what you already have.
      for (const c of pool) c.score = Math.random() + (weapons[c.id] || passives[c.id] ? 0.35 : 0);
      pool.sort((a, b) => b.score - a.score);
      const picks = pool.slice(0, 3);
      if (!picks.length) picks.push({ kind: 'heal', id: 'heal', name: 'Second Wind', level: 0, info: 'Restore 40% health.' });
      return picks;
    }

    function nextWeaponInfo(id, lv) {
      const def = WEAPONS[id];
      const parts = [];
      if (def.dmg) parts.push(`damage ${def.dmg[lv - 1]}→${def.dmg[lv]}`);
      if (def.count && def.count[lv] !== def.count[lv - 1]) parts.push(`+1 ${id === 'bomb' ? 'bomb' : id === 'orbit' ? 'shard' : 'bolt'}`);
      if (def.cd) parts.push('faster');
      if (def.radius && id !== 'orbit') parts.push('bigger');
      if (def.jumps && def.jumps[lv] !== def.jumps[lv - 1]) parts.push('+1 jump');
      if (def.pierce && def.pierce[lv] !== def.pierce[lv - 1]) parts.push('+1 pierce');
      return parts.join(', ');
    }

    function apply(choice) {
      if (choice.kind === 'weapon') {
        if (weapons[choice.id]) weapons[choice.id].level += 1;
        else weapons[choice.id] = { level: 1, cd: 0.2, angle: 0 };
      } else if (choice.kind === 'passive') {
        passives[choice.id] = (passives[choice.id] || 0) + 1;
        if (choice.id === 'vigor') {
          player.maxHp += 20;
          player.hp += 20;
        }
      } else player.hp = Math.min(player.maxHp, player.hp + player.maxHp * 0.4);
    }

    function showLevelUp() {
      state = 'levelup';
      const options = choices();
      const cards = h(
        'div',
        { class: 'lt-choices' },
        options.map((c, i) =>
          h(
            'button',
            {
              class: `lt-choice lt-choice--${c.kind}`,
              type: 'button',
              onclick: () => {
                apply(c);
                pendingLevels -= 1;
                overlay.hide();
                state = 'play';
                updateHud();
              },
            },
            h('span', { class: 'lt-choice__key' }, i + 1),
            h('span', { class: 'lt-choice__dot', style: `background:${ICON_COLORS[c.id] || (c.kind === 'passive' ? '#b197fc' : '#69db7c')}` }),
            h('span', { class: 'lt-choice__name' }, c.name, c.level > 1 ? h('em', {}, ` level ${c.level}`) : c.kind !== 'heal' ? h('em', {}, ' new!') : null),
            h('span', { class: 'lt-choice__info' }, c.info),
          ),
        ),
      );
      overlay.show({ kicker: `Level ${level}`, title: 'Choose an upgrade', content: cards });
      const first = cards.querySelector('button');
      if (first) first.focus({ preventScroll: true });
    }

    // ================================================================ flow
    let bannerText = '';
    let bannerFor = 0;
    function banner(text, seconds = 2) {
      bannerText = text;
      bannerFor = seconds;
    }

    function gameOver(won) {
      state = 'over';
      const survived = Math.floor(time);
      const best = kit.best(storage, 'bestTime', survived);
      const bestKills = kit.best(storage, 'bestKills', kills);
      if (won) storage.set('wins', storage.get('wins', 0) + 1);
      overlay.show({
        kicker: won ? 'Dawn breaks' : best.isNew && survived > 0 ? 'New best!' : 'The light goes out',
        title: won ? 'You survived the night!' : `Survived ${kit.formatTime(survived)}`,
        stats: [
          ['Level', level],
          ['Defeated', kills],
          ['Best time', kit.formatTime(best.best)],
          ['Most defeated', bestKills.best],
        ],
        content: buildSummary(),
        buttons: [
          { label: 'Play again', primary: true, onClick: newGame },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function buildSummary() {
      const items = [
        ...Object.entries(weapons).map(([id, w]) => [WEAPONS[id].name, w.level, ICON_COLORS[id]]),
        ...Object.entries(passives).map(([id, lv]) => [PASSIVES[id].name, lv, '#b197fc']),
      ];
      return h(
        'ul',
        { class: 'lt-build' },
        items.map(([name, lv, color]) => h('li', {}, h('span', { class: 'lt-choice__dot', style: `background:${color}` }), name, h('b', {}, ` ${lv}`))),
      );
    }

    function pause() {
      state = 'paused';
      overlay.show({
        title: 'Paused',
        stats: [
          ['Time', kit.formatTime(time)],
          ['Health', `${Math.ceil(player.hp)}/${player.maxHp}`],
        ],
        content: buildSummary(),
        buttons: [
          { label: 'Resume', primary: true, onClick: () => { state = 'play'; overlay.hide(); } },
          { label: 'Restart', onClick: newGame },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function updateHud() {
      hud.set('time', kit.formatTime(time));
      hud.set('kills', kills);
      hud.set('level', level);
      xpBar.firstChild.style.width = `${(xp / xpNeeded(level)) * 100}%`;
      xpBar.lastChild.textContent = `Level ${level}`;
    }

    // ================================================================ input
    let pointer = null;
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'play') pause();
        else if (state === 'paused') {
          state = 'play';
          overlay.hide();
        }
      } else if (state === 'levelup' && /^Digit[1-3]$/.test(event.code)) {
        const btn = overlay.el.querySelectorAll('.lt-choice')[Number(event.code.slice(5)) - 1];
        if (btn) btn.click();
      }
    });
    view.canvas.addEventListener('pointerdown', (e) => (pointer = view.toWorld(e.clientX, e.clientY)), { signal });
    view.canvas.addEventListener('pointermove', (e) => pointer && (pointer = view.toWorld(e.clientX, e.clientY)), { signal });
    window.addEventListener('pointerup', () => (pointer = null), { signal });
    kit.onHide(signal, () => state === 'play' && pause());

    // ================================================================ update
    function update(dt) {
      for (const f of fx) f.t += dt;
      fx = fx.filter((f) => f.t < f.life);
      for (const n of numbers) n.t += dt;
      numbers = numbers.filter((n) => n.t < 0.6);
      flash = Math.max(0, flash - dt);
      if (bannerFor > 0) bannerFor -= dt;
      if (state !== 'play') return;

      time += dt;
      if (time >= WIN_TIME) {
        for (const e of enemies) fx.push({ kind: 'pop', x: e.x, y: e.y, r: e.t.r, color: '#ffe8a3', t: 0, life: 0.6 });
        enemies = [];
        return gameOver(true);
      }

      // Movement: keys, or hold the mouse/finger to walk towards it.
      let mx = (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      let my = (keys.isDown('ArrowDown', 'KeyS') ? 1 : 0) - (keys.isDown('ArrowUp', 'KeyW') ? 1 : 0);
      if (!mx && !my && pointer) {
        const dx = pointer.x + camX - player.x;
        const dy = pointer.y + camY - player.y;
        const d = Math.hypot(dx, dy);
        if (d > 12) {
          mx = dx / d;
          my = dy / d;
        }
      }
      const len = Math.hypot(mx, my) || 1;
      const speed = BASE_SPEED * mult.speed();
      player.vx = (mx / len) * speed;
      player.vy = (my / len) * speed;
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      if (mx) player.facing = Math.sign(mx);
      player.hurt = Math.max(0, player.hurt - dt);
      player.iframes = Math.max(0, player.iframes - dt);
      player.hp = Math.min(player.maxHp, player.hp + 0.4 * pLevel('renew') * dt);

      director(dt);
      fireWeapons(dt);
      updateShots(dt);
      updateEnemies(dt);
      if (state !== 'play') return;
      updatePickups(dt);
      if (pendingLevels > 0) showLevelUp();
      updateHud();
    }

    // ================================================================ drawing
    function hash(x, y) {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return s - Math.floor(s);
    }

    function drawGround() {
      g.fillStyle = '#0f1a12';
      g.fillRect(0, 0, W, H);
      const T = 64;
      const x0 = Math.floor(camX / T) - 1;
      const y0 = Math.floor(camY / T) - 1;
      for (let i = x0; i <= x0 + Math.ceil(W / T) + 2; i++) {
        for (let j = y0; j <= y0 + Math.ceil(H / T) + 2; j++) {
          const v = hash(i, j);
          const px = i * T - camX;
          const py = j * T - camY;
          g.fillStyle = v < 0.5 ? '#122016' : '#13231a';
          g.fillRect(px, py, T, T);
          if (v > 0.86) {
            g.fillStyle = '#2b3a2f';
            g.beginPath();
            g.ellipse(px + 20 + v * 20, py + 30, 7, 4, 0, 0, Math.PI * 2);
            g.fill();
          } else if (v > 0.7) {
            g.strokeStyle = '#25472d';
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(px + 30, py + 40);
            g.lineTo(px + 26, py + 30);
            g.moveTo(px + 30, py + 40);
            g.lineTo(px + 34, py + 29);
            g.stroke();
          } else if (v < 0.04) {
            g.fillStyle = '#e7c6ff';
            g.beginPath();
            g.arc(px + 32, py + 32, 2.5, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    }

    let crowded = false;
    function drawEnemy(e) {
      const x = e.x - camX;
      const y = e.y - camY;
      const r = e.t.r;
      const bob = Math.sin(time * 6 + e.wobble) * 1.5;
      g.save();
      g.translate(x, y + bob);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath();
      g.ellipse(0, r * 0.9, r * 0.8, r * 0.3, 0, 0, Math.PI * 2);
      g.fill();
      // Real blur only for the big ones; a faint halo is far cheaper for the crowd.
      if (e.t.boss || e.t.elite) {
        g.shadowColor = e.t.color;
        g.shadowBlur = 22;
      } else if (crowded === false) {
        g.globalAlpha = 0.18;
        g.fillStyle = e.t.color;
        g.beginPath();
        g.arc(0, 0, r * 1.5, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
      g.fillStyle = e.hit > 0 ? '#ffffff' : e.slow > 0 ? '#a5d8ff' : e.t.color;
      g.beginPath();
      if (e.type === 'bat') {
        const flap = Math.sin(time * 18 + e.wobble) * 4;
        g.moveTo(-r * 1.6, -flap);
        g.quadraticCurveTo(-r * 0.6, -r, 0, -r * 0.2);
        g.quadraticCurveTo(r * 0.6, -r, r * 1.6, -flap);
        g.quadraticCurveTo(r * 0.6, r * 0.6, 0, r * 0.4);
        g.quadraticCurveTo(-r * 0.6, r * 0.6, -r * 1.6, -flap);
      } else {
        g.moveTo(-r, r * 0.8);
        g.quadraticCurveTo(-r * 1.05, -r, 0, -r);
        g.quadraticCurveTo(r * 1.05, -r, r, r * 0.8);
        for (let k = 3; k >= -3; k--) g.lineTo((k / 3) * r, r * (k % 2 ? 0.55 : 0.85));
      }
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = '#1a0010';
      g.beginPath();
      g.arc(-r * 0.35, -r * 0.2, Math.max(1.6, r * 0.14), 0, Math.PI * 2);
      g.arc(r * 0.35, -r * 0.2, Math.max(1.6, r * 0.14), 0, Math.PI * 2);
      g.fill();
      g.restore();
      if ((e.t.elite || e.t.boss) && e.hp < e.maxHp) {
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(x - r, y - r - 12, r * 2, 5);
        g.fillStyle = e.t.boss ? '#c77dff' : '#ff6b6b';
        g.fillRect(x - r, y - r - 12, r * 2 * (e.hp / e.maxHp), 5);
      }
    }

    function drawPlayer() {
      const x = player.x - camX;
      const y = player.y - camY;
      g.save();
      g.translate(x, y);
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.beginPath();
      g.ellipse(0, 14, 11, 4, 0, 0, Math.PI * 2);
      g.fill();
      const walk = Math.hypot(player.vx, player.vy) > 1 ? Math.sin(time * 14) * 2 : 0;
      g.fillStyle = player.hurt > 0 && Math.floor(player.hurt * 30) % 2 ? '#ff6b6b' : '#3d5a80';
      g.beginPath();
      g.moveTo(-9, 14);
      g.lineTo(-7, -4);
      g.quadraticCurveTo(0, -12, 7, -4);
      g.lineTo(9, 14);
      g.closePath();
      g.fill();
      g.fillStyle = '#f2e9e4';
      g.beginPath();
      g.arc(0, -10, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#22223b';
      g.beginPath();
      g.arc(0, -12, 7, Math.PI, 0);
      g.fill();
      // Lantern.
      const lx = player.facing * 11;
      g.strokeStyle = '#d4a373';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(player.facing * 6, -2);
      g.lineTo(lx, 2 + walk);
      g.stroke();
      g.shadowColor = '#ffd166';
      g.shadowBlur = 16;
      g.fillStyle = '#ffd166';
      g.fillRect(lx - 3, 2 + walk, 6, 8);
      g.restore();
      // Health bar.
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(x - 18, y + 20, 36, 5);
      g.fillStyle = player.hp / player.maxHp > 0.35 ? '#ff6b6b' : '#ffd166';
      g.fillRect(x - 18, y + 20, 36 * (player.hp / player.maxHp), 5);
    }

    function drawWorld() {
      // Fires and pickups under everything.
      for (const f of fires) {
        g.fillStyle = `rgba(255, 120, 40, ${0.18 + 0.1 * Math.sin(time * 20 + f.x)})`;
        g.beginPath();
        g.arc(f.x - camX, f.y - camY, f.r, 0, Math.PI * 2);
        g.fill();
      }
      for (const gem of gems) {
        const x = gem.x - camX;
        const y = gem.y - camY;
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
        g.fillStyle = gem.v >= 25 ? '#ff6b6b' : gem.v >= 5 ? '#69db7c' : '#74c0fc';
        g.beginPath();
        g.moveTo(x, y - 5);
        g.lineTo(x + 4, y);
        g.lineTo(x, y + 5);
        g.lineTo(x - 4, y);
        g.fill();
      }
      for (const p of pickups) {
        const x = p.x - camX;
        const y = p.y - camY + Math.sin(time * 4) * 2;
        g.save();
        g.shadowBlur = 14;
        if (p.kind === 'heart') {
          g.shadowColor = g.fillStyle = '#ff6b6b';
          g.beginPath();
          g.moveTo(x, y + 7);
          g.bezierCurveTo(x - 12, y - 2, x - 6, y - 11, x, y - 4);
          g.bezierCurveTo(x + 6, y - 11, x + 12, y - 2, x, y + 7);
          g.fill();
        } else if (p.kind === 'magnet') {
          g.shadowColor = g.strokeStyle = '#74c0fc';
          g.lineWidth = 4;
          g.beginPath();
          g.arc(x, y, 7, Math.PI, 0, true);
          g.stroke();
        } else {
          g.shadowColor = g.fillStyle = '#ffd166';
          g.fillRect(x - 10, y - 7, 20, 14);
          g.fillStyle = '#8a5a00';
          g.fillRect(x - 10, y - 2, 20, 3);
        }
        g.restore();
      }
      const visible = enemies.filter((e) => e.x - camX > -60 && e.x - camX < W + 60 && e.y - camY > -60 && e.y - camY < H + 60).sort((a, b) => a.y - b.y);
      crowded = visible.length > 150; // skip decorative halos when the screen is packed
      for (const e of visible) drawEnemy(e);
      drawPlayer();

      // Weapons and effects.
      const orbit = weapons.orbit;
      if (orbit && orbit.points) {
        g.save();
        g.shadowColor = '#c3f0ca';
        g.shadowBlur = 12;
        g.fillStyle = '#e6fcf5';
        for (const p of orbit.points) {
          g.save();
          g.translate(p.x - camX, p.y - camY);
          g.rotate(orbit.angle * 3);
          g.beginPath();
          g.moveTo(0, -9);
          g.lineTo(4, 0);
          g.lineTo(0, 9);
          g.lineTo(-4, 0);
          g.fill();
          g.restore();
        }
        g.restore();
      }
      g.save();
      g.shadowBlur = 12;
      for (const s of shots) {
        if (s.kind === 'bolt') {
          g.shadowColor = g.fillStyle = '#7cf6ff';
          g.beginPath();
          g.arc(s.x - camX, s.y - camY, 4, 0, Math.PI * 2);
          g.fill();
        } else {
          g.shadowColor = g.fillStyle = '#ff922b';
          g.beginPath();
          g.arc(s.x - camX, s.y - camY, 6, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.shadowColor = g.fillStyle = '#e9c46a';
      for (const s of enemyShots) {
        g.beginPath();
        g.arc(s.x - camX, s.y - camY, 5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      for (const f of fx) {
        const k = f.t / f.life;
        const x = (f.x || 0) - camX;
        const y = (f.y || 0) - camY;
        if (f.kind === 'ring') {
          g.strokeStyle = `rgba(165, 216, 255, ${1 - k})`;
          g.lineWidth = 6 * (1 - k) + 1;
          g.beginPath();
          g.arc(x, y, f.r * (0.3 + 0.7 * k), 0, Math.PI * 2);
          g.stroke();
        } else if (f.kind === 'boom') {
          g.fillStyle = `rgba(255, 146, 43, ${0.6 * (1 - k)})`;
          g.beginPath();
          g.arc(x, y, f.r * (0.5 + 0.5 * k), 0, Math.PI * 2);
          g.fill();
        } else if (f.kind === 'pop') {
          g.strokeStyle = f.color;
          g.globalAlpha = 1 - k;
          g.lineWidth = 2;
          g.beginPath();
          g.arc(x, y, f.r * (1 + k), 0, Math.PI * 2);
          g.stroke();
          g.globalAlpha = 1;
        } else if (f.kind === 'slash') {
          g.save();
          g.translate(x, y);
          g.scale(f.side, 1);
          g.globalAlpha = 1 - k;
          g.fillStyle = '#f8f9fa';
          g.beginPath();
          g.ellipse(0, 0, f.w / 2, 30, 0, Math.PI * 1.05, Math.PI * 1.95);
          g.ellipse(0, 4, f.w / 2 - 10, 20, 0, Math.PI * 1.95, Math.PI * 1.05, true);
          g.fill();
          g.restore();
          g.globalAlpha = 1;
        } else if (f.kind === 'bolt') {
          g.strokeStyle = `rgba(255, 224, 102, ${1 - k})`;
          g.lineWidth = 3;
          g.beginPath();
          f.points.forEach((p, i) => {
            const jx = i && i < f.points.length ? rand(-6, 6) : 0;
            if (i) g.lineTo(p.x - camX + jx, p.y - camY + jx);
            else g.moveTo(p.x - camX, p.y - camY);
          });
          g.stroke();
        }
      }
      g.font = '700 11px Arial, sans-serif';
      g.textAlign = 'center';
      for (const n of numbers) {
        g.globalAlpha = 1 - n.t / 0.6;
        g.fillStyle = '#fff';
        g.fillText(n.v, n.x - camX, n.y - camY - n.t * 30);
      }
      g.globalAlpha = 1;
    }

    function drawDarkness() {
      const px = player.x - camX;
      const py = player.y - camY;
      const night = Math.min(1, 0.55 + time / 900);
      const dawn = time > WIN_TIME - 30 ? (time - (WIN_TIME - 30)) / 30 : 0;
      const grad = g.createRadialGradient(px, py, 120, px, py, Math.max(W, H) * 0.65);
      grad.addColorStop(0, 'rgba(4, 4, 18, 0)');
      grad.addColorStop(1, `rgba(4, 4, 18, ${night * (1 - dawn * 0.8)})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      if (flash > 0) {
        g.fillStyle = `rgba(255, 60, 60, ${flash * 0.6})`;
        g.fillRect(0, 0, W, H);
      }
    }

    function draw() {
      W = Math.max(MIN_W, view.width);
      if (player) {
        camX = player.x - W / 2;
        camY = player.y - H / 2;
      }
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      drawGround();
      if (player) drawWorld();
      drawDarkness();
      if (bannerFor > 0) {
        g.globalAlpha = Math.min(1, bannerFor * 2);
        g.fillStyle = '#fff';
        g.font = '900 28px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(bannerText, W / 2, H * 0.22);
        g.globalAlpha = 1;
      }
      g.restore();
    }

    kit.loop(signal, (dt) => {
      update(dt);
      draw();
    }).start();

    newGame();
    state = 'menu';
    overlay.show({
      title: 'Last Light',
      text: 'Survive until dawn (10 minutes). Move with WASD / arrow keys, or hold the mouse where you want to go. Your weapons fire on their own. Collect the gems to level up and choose upgrades.',
      stats: storage.get('bestTime', null) != null ? [['Best time', kit.formatTime(storage.get('bestTime', 0))], ['Nights survived', storage.get('wins', 0)]] : undefined,
      buttons: [
        { label: 'Begin', primary: true, onClick: newGame },
        { label: 'Menu', onClick: exit },
      ],
    });

    if (/[?&]debug\b/.test(location.search)) {
      window.__lastLight = {
        get state() { return state; },
        get player() { return player; },
        get enemies() { return enemies; },
        get weapons() { return weapons; },
        get passives() { return passives; },
        get time() { return time; },
        set time(v) { time = v; },
        get level() { return level; },
        get kills() { return kills; },
        gainXp,
      };
    }
    return () => {
      if (window.__lastLight) delete window.__lastLight;
    };
  },
});
