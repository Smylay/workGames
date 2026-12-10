// Blackseam simulation: the rules of the game, stepped at a fixed 35 tics a second (like the 90s shooters it is
// inspired by). Plain JS with no DOM, so a Node test can drive it exactly the way the browser does.
//
//   const sim = BS.makeSim(levelDef, { skill: 1, seed: 7, carry })
//   sim.tic({ fwd, side, turn, run, fire, use, slot })      // one tic; fwd/side/turn are -1..1
//   sim.events                                              // sounds and messages for the game to play, then clear
//
// Distances are in cells (one cell is one wall block), speeds in cells per tic unless a name says "s".
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const TICRATE = 35;
  const DEG = Math.PI / 180;
  const TAU = Math.PI * 2;

  // slot 1-6. seq is [sprite frame, tics] steps; fireAt is the step on which the shot happens.
  const WEAPONS = [
    { id: 'pick', name: 'Pick', ammo: null, seq: [[1, 4], [2, 3], [3, 5]], fireAt: 1 },
    { id: 'pistol', name: 'Rivet pistol', ammo: 'bullets', seq: [[1, 3], [2, 4], [3, 4], [0, 3]], fireAt: 0, flash: 2 },
    { id: 'scattergun', name: 'Scattergun', ammo: 'shells', seq: [[1, 5], [2, 6], [3, 7], [4, 7], [0, 12]], fireAt: 0, flash: 3 },
    { id: 'spinner', name: 'Spinner', ammo: 'bullets', seq: [[1, 4]], cycle: [1, 2, 3], fireAt: 0, flash: 2 },
    { id: 'thumper', name: 'Thumper', ammo: 'charges', seq: [[1, 4], [2, 5], [3, 6], [4, 5]], fireAt: 0, flash: 3 },
    { id: 'sunlamp', name: 'Sunlamp', ammo: 'cells', seq: [[1, 3]], cycle: [1, 2], fireAt: 0, flash: 2 },
  ];
  const AMMO_TYPES = ['bullets', 'shells', 'charges', 'cells'];
  const MAX_AMMO = { bullets: 200, shells: 50, charges: 50, cells: 300 };
  // skill: tier is the highest monster tier placed, ammo multiplies pickups, dmg multiplies damage taken
  const SKILLS = [
    { name: 'Rookie', tier: 0, ammo: 2, dmg: 0.5, fast: false },
    { name: 'Regular', tier: 0, ammo: 1, dmg: 1, fast: false },
    { name: 'Veteran', tier: 2, ammo: 1, dmg: 1, fast: false },
    { name: 'Nightmare', tier: 2, ammo: 2, dmg: 1, fast: true },
  ];
  // what each pickup is and what it does; give() returns false to refuse (already full)
  const ITEM_DEFS = {
    tonic: { r: 0.3, count: true },
    medkit: { r: 0.3, count: true },
    vest: { r: 0.3, count: true },
    plate: { r: 0.3, count: true },
    bullets: { r: 0.3 }, clip: { r: 0.25 }, shells: { r: 0.3 }, charges: { r: 0.3 }, cells: { r: 0.3 },
    satchel: { r: 0.3, count: true },
    scattergun: { r: 0.35, count: true, weapon: 2 }, spinner: { r: 0.35, count: true, weapon: 3 },
    thumper: { r: 0.35, count: true, weapon: 4 }, sunlamp: { r: 0.35, count: true, weapon: 5 },
    keyCrimson: { r: 0.3, key: 'crimson' }, keyCobalt: { r: 0.3, key: 'cobalt' }, keyBrass: { r: 0.3, key: 'brass' },
  };
  const DECOR_DEFS = {
    barrel: { r: 0.22, solid: true, hp: 20 },
    fireBarrel: { r: 0.22, solid: true },
    lamp: { r: 0.12, solid: true },
    post: { r: 0.16, solid: true },
    crate: { r: 0.3, solid: true },
    corpse: { r: 0, solid: false },
    gibs: { r: 0, solid: false },
  };
  const PROJ = {
    slag: { speed: 5.5, r: 0.12, dmg: (rnd) => 3 * rnd(1, 8), fx: 'slag', hit: 'puff' },
    gloam: { speed: 5.5, r: 0.14, dmg: (rnd) => 5 * rnd(1, 8), fx: 'gloam', hit: 'puff' },
    boulder: { speed: 6.5, r: 0.18, dmg: (rnd) => 6 * rnd(1, 8), fx: 'slag', hit: 'boom', splash: 56, radius: 1.2 },
    charge: { speed: 11, r: 0.1, dmg: (rnd) => 20 * rnd(1, 8), fx: 'charge', hit: 'boom', splash: 128, radius: 2, fromPlayer: true },
    sun: { speed: 13.7, r: 0.1, dmg: (rnd) => 5 * rnd(1, 8), fx: 'sun', hit: 'puff', fromPlayer: true },
  };

  function rngFrom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const normAngle = (a) => {
    a %= TAU;
    if (a > Math.PI) a -= TAU;
    else if (a < -Math.PI) a += TAU;
    return a;
  };

  BS.WEAPONS = WEAPONS;
  BS.AMMO_TYPES = AMMO_TYPES;
  BS.MAX_AMMO = MAX_AMMO;
  BS.SKILLS = SKILLS;
  BS.PROJ = PROJ;
  BS.TICRATE = TICRATE;
  BS.normAngle = normAngle;

  BS.makeSim = function makeSim(def, opts = {}) {
    const L = BS.parseLevel(def);
    const skillIndex = opts.skill == null ? 1 : opts.skill;
    const skill = SKILLS[skillIndex];
    const rand = rngFrom(opts.seed == null ? 1 : opts.seed);
    const rnd = (a, b) => a + Math.floor(rand() * (b - a + 1)); // inclusive integer
    const { w, h, solid, doorAt, doors } = L;

    const sim = {
      L, skill, skillIndex, rand, rnd, tics: 0, state: 'play', events: [], god: false,
      monsters: [], items: [], decor: [], projectiles: [], fx: [],
      stats: { kills: 0, killsTotal: 0, items: 0, itemsTotal: 0, secrets: 0, secretsTotal: L.secretZones.length },
      seen: new Uint8Array(w * h), field: new Int16Array(w * h).fill(-1), fieldCell: -1, fieldTic: -99,
      exitTimer: 0, bossDead: false, ray: { cell: -1, side: 0 },
    };
    sim.secretDone = L.secretZones.map(() => false);
    const events = sim.events;
    const snd = (n, x, y, v) => {
      if (events.length < 300) events.push({ n, x, y, v });
    };
    const msg = (text) => {
      if (events.length < 300) events.push({ n: 'msg', text });
    };
    sim.snd = snd;
    sim.msg = msg;

    // ------------------------------------------------------------------ player
    const carry = opts.carry || null;
    const p = {
      x: L.start.x, y: L.start.y, px: L.start.x, py: L.start.y, vx: 0, vy: 0, r: 0.25,
      angle: L.start.angle, pAngle: L.start.angle,
      health: carry ? carry.health : 100, armor: carry ? carry.armor : 0, armorType: carry ? carry.armorType : 0,
      ammo: carry ? { ...carry.ammo } : { bullets: 50, shells: 0, charges: 0, cells: 0 },
      maxAmmo: carry ? { ...carry.maxAmmo } : { ...MAX_AMMO },
      owned: carry ? carry.owned.slice() : [true, true, false, false, false, false],
      weapon: carry ? carry.weapon : 1, pending: -1,
      ws: { state: 'raise', step: 0, timer: 0, y: 1, frame: 0, shots: 0 },
      keys: { crimson: false, cobalt: false, brass: false },
      dead: false, deathT: 0, eye: 0.5, bobPhase: 0, bobAmp: 0, turnHeld: 0, useHeld: false, refire: 0,
      damageCount: 0, bonusCount: 0, flash: 0, hurtAngle: 0, hurtT: 0, grinT: 0, rageT: 0, painSnd: 0,
      cellIndex: -1, lastDamageFrom: 0, killedBy: '',
    };
    if (!p.owned[p.weapon] || (WEAPONS[p.weapon].ammo && p.ammo[WEAPONS[p.weapon].ammo] <= 0)) p.weapon = bestWeapon();
    sim.player = p;

    function bestWeapon() {
      for (const i of [5, 3, 2, 4, 1]) if (p.owned[i] && p.ammo[WEAPONS[i].ammo] >= 1 && i !== 4) return i;
      if (p.owned[4] && p.ammo.charges >= 1) return 4;
      return 0;
    }

    // ------------------------------------------------------------------ grid queries
    const info = sim.ray;
    /** Distance along the unit vector (dx,dy) from (x,y) to the first wall or shut door, or maxDist if the way is clear. */
    function castWall(x, y, dx, dy, maxDist) {
      let mx = Math.floor(x);
      let my = Math.floor(y);
      const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
      const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
      let sx;
      let sy;
      let sdx;
      let sdy;
      if (dx < 0) {
        sx = -1;
        sdx = (x - mx) * ddx;
      } else {
        sx = 1;
        sdx = (mx + 1 - x) * ddx;
      }
      if (dy < 0) {
        sy = -1;
        sdy = (y - my) * ddy;
      } else {
        sy = 1;
        sdy = (my + 1 - y) * ddy;
      }
      for (let g = 0; g < 160; g++) {
        let d;
        let side;
        if (sdx < sdy) {
          d = sdx;
          sdx += ddx;
          mx += sx;
          side = 0;
        } else {
          d = sdy;
          sdy += ddy;
          my += sy;
          side = 1;
        }
        if (d > maxDist) return maxDist;
        if (mx < 0 || my < 0 || mx >= w || my >= h) {
          info.cell = -1;
          return d;
        }
        const i = my * w + mx;
        const s = solid[i];
        if (s === 0) continue;
        if (s === 2) {
          const dr = doors[doorAt[i] - 1];
          if (dr.open >= 0.5) continue;
          d += 0.5 * (side ? ddy : ddx); // the slab sits mid-cell
        }
        if (d > maxDist) return maxDist;
        info.cell = i;
        info.side = side;
        return d;
      }
      return maxDist;
    }
    function sees(x0, y0, x1, y1) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const d = Math.hypot(dx, dy);
      if (d < 1e-6) return true;
      return castWall(x0, y0, dx / d, dy / d, d) >= d - 1e-4;
    }
    sim.castWall = castWall;
    sim.sees = sees;

    function wallBlocked(x, y, r) {
      const x0 = Math.floor(x - r);
      const x1 = Math.floor(x + r);
      const y0 = Math.floor(y - r);
      const y1 = Math.floor(y + r);
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (cx < 0 || cy < 0 || cx >= w || cy >= h) return true;
          const i = cy * w + cx;
          const s = solid[i];
          if (s === 1) return true;
          if (s === 2 && doors[doorAt[i] - 1].open < 0.8) return true;
        }
      }
      return false;
    }
    /** Is the circle at (x,y) stopped by a wall, a shut door, a solid thing or (unless self is the player) the player? */
    function blockedAt(x, y, r, self) {
      if (wallBlocked(x, y, r)) return true;
      if (self !== p) {
        const dx = p.x - x;
        const dy = p.y - y;
        const rr = r + p.r;
        if (!p.dead && dx * dx + dy * dy < rr * rr) return true;
      }
      for (const m of sim.monsters) {
        if (m === self || m.dead) continue;
        const dx = m.x - x;
        const dy = m.y - y;
        const rr = r + m.r;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      for (const d of sim.decor) {
        if (!d.solid || d.gone) continue;
        const dx = d.x - x;
        const dy = d.y - y;
        const rr = r + d.r;
        if (dx * dx + dy * dy < rr * rr) return true;
      }
      return false;
    }
    /** Slide an entity by (dx,dy); each axis on its own so it glides along walls. Returns true if it moved at all. */
    function moveEntity(e, dx, dy) {
      let moved = false;
      if (dx !== 0 && !blockedAt(e.x + dx, e.y, e.r, e)) {
        e.x += dx;
        moved = true;
      } else if (dx !== 0 && e === p) p.vx = 0;
      if (dy !== 0 && !blockedAt(e.x, e.y + dy, e.r, e)) {
        e.y += dy;
        moved = true;
      } else if (dy !== 0 && e === p) p.vy = 0;
      return moved;
    }
    sim.blockedAt = blockedAt;
    sim.moveEntity = moveEntity;
    const cellOf = (x, y) => Math.floor(y) * w + Math.floor(x);
    sim.cellOf = cellOf;

    // ------------------------------------------------------------------ doors
    function openDoor(d) {
      if (d.dir === 1 || d.open >= 1) {
        if (d.open >= 1) d.timer = 140;
        return;
      }
      d.dir = 1;
      snd('door', d.x + 0.5, d.y + 0.5, d.kind === 'secret' ? 1 : 0);
    }
    sim.openDoor = openDoor;
    function thingInCell(cx, cy) {
      const inside = (e) => Math.abs(e.x - (cx + 0.5)) < 0.5 + e.r && Math.abs(e.y - (cy + 0.5)) < 0.5 + e.r;
      if (!p.dead && inside(p)) return true;
      for (const m of sim.monsters) if (!m.dead && inside(m)) return true;
      return false;
    }
    function tickDoors() {
      for (const d of doors) {
        if (d.dir === 1) {
          d.open += 1 / 30;
          if (d.open >= 1) {
            d.open = 1;
            d.dir = 0;
            d.timer = 140;
          }
        } else if (d.dir === -1) {
          if (thingInCell(d.x, d.y)) {
            d.dir = 1;
            continue;
          }
          d.open -= 1 / 30;
          if (d.open <= 0) {
            d.open = 0;
            d.dir = 0;
            snd('doorshut', d.x + 0.5, d.y + 0.5);
          }
        } else if (d.open >= 1 && d.timer > 0 && --d.timer === 0) {
          if (thingInCell(d.x, d.y)) d.timer = 35;
          else {
            d.dir = -1;
            snd('door', d.x + 0.5, d.y + 0.5, 2);
          }
        }
      }
    }

    // ------------------------------------------------------------------ secrets, hazards, pickups
    function secretFound() {
      sim.stats.secrets++;
      msg('A secret is revealed!');
      snd('secret');
    }
    function checkSecretZones() {
      for (let i = 0; i < L.secretZones.length; i++) {
        if (sim.secretDone[i]) continue;
        const z = L.secretZones[i];
        if (p.x >= z.x0 && p.x < z.x1 + 1 && p.y >= z.y0 && p.y < z.y1 + 1) {
          sim.secretDone[i] = true;
          secretFound();
        }
      }
    }
    function addAmmo(type, n) {
      const had = p.ammo[type];
      p.ammo[type] = Math.min(p.maxAmmo[type], had + Math.round(n * skill.ammo));
      return p.ammo[type] > had;
    }
    function giveItem(type) {
      const d = ITEM_DEFS[type];
      let ok = true;
      let text = '';
      let sound = 'pickup';
      switch (type) {
        case 'tonic':
          if (p.health >= 100) return false;
          p.health = Math.min(100, p.health + 10);
          text = 'Picked up a tonic. (+10)';
          sound = 'pickup-health';
          break;
        case 'medkit':
          if (p.health >= 100) return false;
          p.health = Math.min(100, p.health + 25);
          text = 'Picked up a medkit. (+25)';
          sound = 'pickup-health';
          break;
        case 'vest':
          if (p.armor >= 100 && p.armorType >= 1) return false;
          if (p.armorType > 1 && p.armor > 100) return false;
          p.armor = Math.max(p.armor, 100);
          p.armorType = Math.max(p.armorType, 1);
          text = 'Picked up a padded vest.';
          sound = 'pickup-armor';
          break;
        case 'plate':
          if (p.armor >= 200 && p.armorType >= 2) return false;
          p.armor = 200;
          p.armorType = 2;
          text = 'Picked up a steel plate rig!';
          sound = 'pickup-armor';
          break;
        case 'bullets':
          ok = addAmmo('bullets', 25);
          text = 'Picked up a box of bullets.';
          break;
        case 'clip':
          ok = addAmmo('bullets', 10);
          text = 'Picked up a clip.';
          break;
        case 'shells':
          ok = addAmmo('shells', 8);
          text = 'Picked up some shells.';
          break;
        case 'charges':
          ok = addAmmo('charges', 3);
          text = 'Picked up blasting charges.';
          break;
        case 'cells':
          ok = addAmmo('cells', 25);
          text = 'Picked up a lamp cell.';
          break;
        case 'satchel':
          for (const a of AMMO_TYPES) p.maxAmmo[a] = MAX_AMMO[a] * 2;
          for (const [a, n] of [['bullets', 10], ['shells', 4], ['charges', 1], ['cells', 20]]) addAmmo(a, n);
          text = 'Picked up a supply satchel! Capacity doubled.';
          sound = 'pickup-armor';
          break;
        default:
          if (d.key) {
            if (p.keys[d.key]) return false;
            p.keys[d.key] = true;
            text = `Picked up the ${d.key} key.`;
            sound = 'pickup-key';
          } else if (d.weapon !== undefined) {
            const had = p.owned[d.weapon];
            const wp = WEAPONS[d.weapon];
            const amount = { scattergun: 8, spinner: 20, thumper: 2, sunlamp: 40 }[type];
            if (had && p.ammo[wp.ammo] >= p.maxAmmo[wp.ammo]) return false;
            addAmmo(wp.ammo, amount);
            if (!had) {
              p.owned[d.weapon] = true;
              p.pending = d.weapon;
              p.grinT = 70;
            }
            text = `You got the ${wp.name}!`;
            sound = 'pickup-weapon';
          }
      }
      if (!ok) return false;
      p.bonusCount = Math.min(30, p.bonusCount + 6);
      msg(text);
      snd(sound);
      return true;
    }
    function tickItems() {
      for (let i = sim.items.length - 1; i >= 0; i--) {
        const it = sim.items[i];
        const dx = it.x - p.x;
        const dy = it.y - p.y;
        const rr = p.r + it.def.r;
        if (dx * dx + dy * dy > rr * rr) continue;
        if (!giveItem(it.type)) continue;
        if (it.def.count) sim.stats.items++;
        sim.items.splice(i, 1);
      }
    }
    function tickHazards() {
      const ci = cellOf(p.x, p.y);
      p.cellIndex = ci;
      const hz = L.hazard[ci];
      if (hz && !p.dead && sim.tics % 32 === 0) {
        hurtPlayer(hz === 1 ? 10 : 5, null, null, 'the slag');
        snd('burn');
      }
    }

    // ------------------------------------------------------------------ damage
    function hurtPlayer(dmg, sx, sy, by) {
      if (p.dead || sim.god || sim.state === 'done') return;
      dmg = Math.max(1, Math.round(dmg * skill.dmg));
      if (p.armorType) {
        let saved = Math.floor(dmg * (p.armorType === 1 ? 1 / 3 : 1 / 2));
        if (p.armor <= saved) {
          saved = p.armor;
          p.armorType = 0;
        }
        p.armor -= saved;
        dmg -= saved;
      }
      p.health -= dmg;
      p.damageCount = Math.min(100, p.damageCount + dmg);
      p.hurtT = 35;
      if (sx != null) {
        p.hurtAngle = normAngle(Math.atan2(sy - p.y, sx - p.x) - p.angle);
        const d = Math.hypot(p.x - sx, p.y - sy) || 1;
        p.vx += ((p.x - sx) / d) * dmg * 0.002;
        p.vy += ((p.y - sy) / d) * dmg * 0.002;
      }
      if (p.painSnd <= 0) {
        snd('player-pain');
        p.painSnd = 8;
      }
      if (p.health <= 0) {
        p.health = 0;
        p.dead = true;
        p.killedBy = by || '';
        p.deathT = 0;
        snd('player-die');
        sim.state = 'dead';
      }
    }
    sim.hurtPlayer = hurtPlayer;

    // ------------------------------------------------------------------ effects
    function addFx(kind, x, y, o = {}) {
      sim.fx.push({ kind, x, y, z: o.z == null ? 0.25 : o.z, size: o.size || 0.3, t: 0, tpf: o.tpf || 3, frames: o.frames || 3, px: x, py: y, vz: o.vz || 0 });
    }
    sim.addFx = addFx;
    function tickFx() {
      for (let i = sim.fx.length - 1; i >= 0; i--) {
        const f = sim.fx[i];
        f.px = f.x;
        f.py = f.y;
        f.t++;
        f.z += f.vz;
        if (f.t >= f.tpf * f.frames) sim.fx.splice(i, 1);
      }
    }

    // ------------------------------------------------------------------ monsters hurt by anything but the player's own fire
    function damageThing(t, dmg, sx, sy, fromPlayer) {
      if (t.isMonster) BS.ai.damage(sim, t, dmg, sx, sy, fromPlayer);
      else if (t.isDecor && t.hp !== undefined && !t.gone) {
        t.hp -= dmg;
        if (t.hp <= 0 && t.fuse === undefined) t.fuse = 5;
      }
    }
    function explode(x, y, damage, radius, fromPlayer, kind) {
      addFx('boom', x, y, { z: 0.3, size: radius * 0.8, tpf: 3, frames: 5 });
      snd('boom', x, y);
      const hit = (t, r) => {
        const dx = t.x - x;
        const dy = t.y - y;
        const dist = Math.max(0, Math.hypot(dx, dy) - r);
        if (dist >= radius) return;
        if (!sees(x, y, t.x, t.y)) return;
        const dmg = Math.round(damage * (1 - dist / radius));
        if (dmg <= 0) return;
        if (t === p) {
          hurtPlayer(dmg, x, y, kind || 'an explosion');
          const d = Math.hypot(dx, dy) || 1;
          p.vx += (dx / d) * dmg * 0.0012;
          p.vy += (dy / d) * dmg * 0.0012;
        } else damageThing(t, dmg, x, y, fromPlayer);
      };
      hit(p, p.r);
      for (const m of sim.monsters) if (!m.dead) hit(m, m.r);
      for (const d of sim.decor) if (d.hp !== undefined && !d.gone && d.hp > 0) hit(d, d.r);
    }
    sim.explode = explode;
    function tickDecor() {
      for (const d of sim.decor) {
        if (d.fuse === undefined || d.gone) continue;
        if (--d.fuse <= 0) {
          d.gone = true;
          d.solid = false;
          explode(d.x, d.y, 128, 2, true, 'a barrel');
        }
      }
    }

    // ------------------------------------------------------------------ projectiles
    function addProjectile(kind, x, y, ang, owner, o = {}) {
      const def = PROJ[kind];
      const sp = ((o.speed || def.speed) * (owner !== p && skill.fast ? 1.4 : 1)) / TICRATE;
      sim.projectiles.push({ kind, def, x, y, px: x, py: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, owner, age: 0, z: 0.4 });
    }
    sim.addProjectile = addProjectile;
    function projectileImpact(pr, thing) {
      const def = pr.def;
      if (def.hit === 'boom') explode(pr.x, pr.y, def.splash, def.radius, def.fromPlayer, pr.kind === 'boulder' ? 'the Mother Lode' : 'a blast');
      else {
        addFx('puff', pr.x, pr.y, { z: 0.35, size: 0.35, tpf: 4, frames: 3 });
        snd('proj-hit', pr.x, pr.y, pr.kind);
      }
      if (thing) {
        const dmg = def.dmg(rnd);
        if (thing === p) hurtPlayer(dmg, pr.x - pr.vx * 4, pr.y - pr.vy * 4, pr.kind === 'gloam' ? 'a gloamer' : pr.kind === 'boulder' ? 'the Mother Lode' : 'a slagger');
        else damageThing(thing, dmg, pr.x - pr.vx, pr.y - pr.vy, pr.owner === p);
      }
    }
    function tickProjectiles() {
      for (let i = sim.projectiles.length - 1; i >= 0; i--) {
        const pr = sim.projectiles[i];
        pr.px = pr.x;
        pr.py = pr.y;
        pr.age++;
        const n = Math.max(1, Math.ceil(Math.hypot(pr.vx, pr.vy) / 0.12));
        let dead = false;
        for (let s = 0; s < n && !dead; s++) {
          pr.x += pr.vx / n;
          pr.y += pr.vy / n;
          if (wallBlocked(pr.x, pr.y, 0.02)) {
            projectileImpact(pr, null);
            dead = true;
            break;
          }
          if (pr.owner === p) {
            for (const m of sim.monsters) {
              if (m.dead) continue;
              const rr = m.r + pr.def.r;
              if ((m.x - pr.x) ** 2 + (m.y - pr.y) ** 2 < rr * rr) {
                projectileImpact(pr, m);
                dead = true;
                break;
              }
            }
            if (!dead) {
              for (const d of sim.decor) {
                if (d.gone || !d.solid) continue;
                const rr = d.r + pr.def.r;
                if ((d.x - pr.x) ** 2 + (d.y - pr.y) ** 2 < rr * rr) {
                  projectileImpact(pr, d.hp !== undefined ? d : null);
                  dead = true;
                  break;
                }
              }
            }
          } else if (!p.dead) {
            const rr = p.r + pr.def.r;
            if ((p.x - pr.x) ** 2 + (p.y - pr.y) ** 2 < rr * rr) {
              projectileImpact(pr, p);
              dead = true;
            }
          }
        }
        if (!dead && pr.age > 35 * 12) dead = true;
        if (dead) sim.projectiles.splice(i, 1);
      }
    }

    // ------------------------------------------------------------------ hitscan and melee for the player
    function rayCircle(ox, oy, dx, dy, cx, cy, r) {
      const fx = cx - ox;
      const fy = cy - oy;
      const t = fx * dx + fy * dy;
      if (t < 0) return null;
      const qx = fx - t * dx;
      const qy = fy - t * dy;
      const d2 = qx * qx + qy * qy;
      if (d2 > r * r) return null;
      return Math.max(0, t - Math.sqrt(r * r - d2));
    }
    /** One bullet from the player. Returns what was hit. */
    function playerBullet(ang, range, dmg) {
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      info.cell = -1;
      const wd = castWall(p.x, p.y, dx, dy, range);
      let best = null;
      let bt = wd;
      for (const m of sim.monsters) {
        if (m.dead) continue;
        const t = rayCircle(p.x, p.y, dx, dy, m.x, m.y, m.r);
        if (t !== null && t < bt) {
          bt = t;
          best = m;
        }
      }
      for (const d of sim.decor) {
        if (d.hp === undefined || d.gone) continue;
        const t = rayCircle(p.x, p.y, dx, dy, d.x, d.y, d.r);
        if (t !== null && t < bt) {
          bt = t;
          best = d;
        }
      }
      if (best) {
        if (best.isMonster) addFx('splat', p.x + dx * bt, p.y + dy * bt, { z: 0.3, size: 0.28, tpf: 3, frames: 3 });
        else addFx('puff', p.x + dx * bt, p.y + dy * bt, { z: 0.3, size: 0.28, tpf: 3, frames: 3 });
        damageThing(best, dmg, p.x, p.y, true);
        return best;
      }
      if (wd < range) {
        addFx('puff', p.x + dx * (wd - 0.04), p.y + dy * (wd - 0.04), { z: 0.5 + (rand() - 0.5) * 0.06, size: 0.22, tpf: 3, frames: 3 });
        return 'wall';
      }
      return null;
    }
    function spread(a) {
      return (rand() - rand()) * a;
    }
    function aimAssist(ang) {
      let best = null;
      let bestErr = 4.5 * DEG;
      for (const m of sim.monsters) {
        if (m.dead) continue;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        const a = Math.atan2(m.y - p.y, m.x - p.x);
        const err = Math.abs(normAngle(a - ang));
        if (err < bestErr && d > 0.4 && sees(p.x, p.y, m.x, m.y)) {
          bestErr = err;
          best = a;
        }
      }
      return best === null ? ang : best;
    }
    function useAmmo(wp) {
      if (!wp.ammo) return true;
      if (p.ammo[wp.ammo] < 1) return false;
      p.ammo[wp.ammo]--;
      return true;
    }
    function firePlayerWeapon() {
      const wp = WEAPONS[p.weapon];
      const ang = p.angle;
      p.flash = wp.flash || 0;
      switch (wp.id) {
        case 'pick': {
          const ang2 = aimAssist(ang);
          const hit = playerBullet(ang2 + spread(0.03), 0.95, 2 * rnd(1, 10));
          snd(hit && hit !== 'wall' ? 'pick-hit' : hit === 'wall' ? 'pick-wall' : 'pick-miss');
          break;
        }
        case 'pistol':
        case 'spinner': {
          const acc = p.refire === 0 && wp.id === 'pistol' ? 0 : 0.098;
          playerBullet(ang + spread(acc), 40, 5 * rnd(1, 3));
          snd(wp.id === 'pistol' ? 'pistol' : 'spinner');
          sim.noise(p.x, p.y);
          break;
        }
        case 'scattergun':
          for (let i = 0; i < 7; i++) playerBullet(ang + spread(0.098), 40, 5 * rnd(1, 3));
          snd('scatter');
          sim.noise(p.x, p.y);
          break;
        case 'thumper':
          addProjectile('charge', p.x + Math.cos(ang) * 0.3, p.y + Math.sin(ang) * 0.3, aimAssist(ang), p);
          snd('thump');
          sim.noise(p.x, p.y);
          break;
        case 'sunlamp':
          addProjectile('sun', p.x + Math.cos(ang) * 0.3, p.y + Math.sin(ang) * 0.3, aimAssist(ang), p);
          snd('sun');
          sim.noise(p.x, p.y);
          break;
        default:
      }
    }

    // ------------------------------------------------------------------ weapon state machine
    function tickWeapon(cmd) {
      const ws = p.ws;
      const wp = WEAPONS[p.weapon];
      if (cmd.slot !== undefined && cmd.slot >= 0 && cmd.slot !== p.weapon && p.owned[cmd.slot]) {
        const nw = WEAPONS[cmd.slot];
        if (!nw.ammo || p.ammo[nw.ammo] >= 1) p.pending = cmd.slot;
      }
      if (ws.state === 'ready') {
        if (p.pending >= 0 && p.pending !== p.weapon) ws.state = 'lower';
        else if (cmd.fire && !p.dead) {
          if (wp.ammo && p.ammo[wp.ammo] < 1) {
            p.pending = bestWeapon();
            if (p.pending === p.weapon) p.pending = -1;
          } else {
            ws.state = 'fire';
            ws.step = 0;
            ws.timer = 0;
            beginStep(wp, ws, true);
          }
        } else p.refire = 0;
      } else if (ws.state === 'fire') {
        if (--ws.timer <= 0) {
          ws.step++;
          if (ws.step >= wp.seq.length) {
            ws.state = 'ready';
            ws.frame = 0;
            if (cmd.fire && !p.dead && (!wp.ammo || p.ammo[wp.ammo] >= 1)) {
              p.refire++;
              ws.state = 'fire';
              ws.step = 0;
              beginStep(wp, ws, true);
            } else if (wp.ammo && p.ammo[wp.ammo] < 1) {
              p.pending = bestWeapon();
              if (p.pending === p.weapon) p.pending = -1;
            } else if (!cmd.fire) p.refire = 0;
          } else beginStep(wp, ws, false);
        }
      } else if (ws.state === 'lower') {
        ws.y += 0.14;
        if (ws.y >= 1) {
          ws.y = 1;
          p.weapon = p.pending >= 0 ? p.pending : p.weapon;
          p.pending = -1;
          ws.state = 'raise';
          ws.frame = 0;
        }
      } else if (ws.state === 'raise') {
        ws.y -= 0.14;
        if (ws.y <= 0) {
          ws.y = 0;
          ws.state = 'ready';
        }
      }
    }
    function beginStep(wp, ws, first) {
      const step = wp.seq[ws.step];
      ws.frame = wp.cycle ? wp.cycle[ws.shots % wp.cycle.length] : step[0];
      ws.timer = step[1];
      if (ws.step === wp.fireAt) {
        if (!useAmmo(wp)) {
          ws.state = 'ready';
          return;
        }
        firePlayerWeapon();
        ws.shots++;
      }
    }

    // ------------------------------------------------------------------ noise: wakes monsters by flood fill through open space
    let noiseTic = -1;
    function noise(x, y) {
      if (noiseTic === sim.tics) return;
      noiseTic = sim.tics;
      const f = sim.noiseField || (sim.noiseField = new Int16Array(w * h));
      f.fill(-1);
      const start = cellOf(x, y);
      const q = [start];
      f[start] = 0;
      for (let qi = 0; qi < q.length; qi++) {
        const ci = q[qi];
        const d = f[ci];
        if (d >= 26) continue;
        const cx = ci % w;
        const cy = (ci / w) | 0;
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (f[ni] >= 0) continue;
          const s = solid[ni];
          if (s === 1) continue;
          if (s === 2 && doors[doorAt[ni] - 1].open < 0.3) continue;
          f[ni] = d + 1;
          q.push(ni);
        }
      }
      for (const m of sim.monsters) {
        if (m.dead || m.state !== 'idle') continue;
        if (f[cellOf(m.x, m.y)] >= 0) m.alerted = true;
      }
    }
    sim.noise = noise;

    // ------------------------------------------------------------------ chase field: distance (in cells) to the player over ground monsters can walk
    function walkableForMonsters(i) {
      const s = solid[i];
      if (s === 0) return true;
      if (s === 1) return false;
      const d = doors[doorAt[i] - 1];
      return d.kind === 'plain' || d.open >= 0.8;
    }
    sim.walkable = walkableForMonsters;
    function updateField() {
      const ci = cellOf(p.x, p.y);
      if (ci === sim.fieldCell && sim.tics - sim.fieldTic < 18) return;
      sim.fieldCell = ci;
      sim.fieldTic = sim.tics;
      const f = sim.field;
      f.fill(-1);
      const q = [ci];
      f[ci] = 0;
      for (let qi = 0; qi < q.length; qi++) {
        const c = q[qi];
        const cx = c % w;
        const cy = (c / w) | 0;
        for (let k = 0; k < 8; k++) {
          const ox = [1, -1, 0, 0, 1, 1, -1, -1][k];
          const oy = [0, 0, 1, -1, 1, -1, 1, -1][k];
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (f[ni] >= 0 || !walkableForMonsters(ni)) continue;
          if (ox !== 0 && oy !== 0 && (!walkableForMonsters(cy * w + nx) || !walkableForMonsters(ny * w + cx))) continue;
          f[ni] = f[c] + 1;
          q.push(ni);
        }
      }
    }

    // ------------------------------------------------------------------ use key
    function usePlayer() {
      const dx = Math.cos(p.angle);
      const dy = Math.sin(p.angle);
      info.cell = -1;
      const reach = 1.25;
      const wd = castWall(p.x, p.y, dx, dy, reach);
      const ci = info.cell;
      if (wd >= reach || ci < 0) {
        // maybe a door that is partly open in front of us: look for any door cell within reach
        for (let t = 0.2; t <= reach; t += 0.2) {
          const c = cellOf(p.x + dx * t, p.y + dy * t);
          if (solid[c] === 2) {
            useDoor(doors[doorAt[c] - 1]);
            return;
          }
        }
        return;
      }
      if (solid[ci] === 2) useDoor(doors[doorAt[ci] - 1]);
      else if (L.wall[ci] === 14 && L.switches.some((s) => s.cell === ci)) {
        L.wall[ci] = 15;
        snd('switch', (ci % w) + 0.5, ((ci / w) | 0) + 0.5);
        sim.exitTimer = 45;
        msg('The lift is called. Hold on.');
      }
    }
    function useDoor(d) {
      if (d.key && !p.keys[d.key]) {
        msg(`You need the ${d.key} key.`);
        snd('locked');
        return;
      }
      if (d.open >= 1 || d.dir === 1) {
        if (d.open >= 1) d.timer = 1; // close now
        return;
      }
      if (d.dir === -1 || d.open <= 0) openDoor(d);
    }

    // ------------------------------------------------------------------ the player's tic
    function playerThink(cmd) {
      p.pAngle = p.angle;
      p.px = p.x;
      p.py = p.y;
      if (p.painSnd > 0) p.painSnd--;
      // turning: Doom's slow start for the first six tics
      if (cmd.turn) {
        p.turnHeld++;
        const speed = p.turnHeld < 6 ? 0.0307 : cmd.run ? 0.1227 : 0.0614;
        p.angle += cmd.turn * speed;
      } else p.turnHeld = 0;
      if (cmd.turnRad) p.angle += cmd.turnRad;
      p.angle = normAngle(p.angle);
      // moving: thrust then friction, so there is a little slide
      const ft = cmd.run ? 0.01934 : 0.01209;
      const st = cmd.run ? 0.01547 : 0.01161;
      const ca = Math.cos(p.angle);
      const sa = Math.sin(p.angle);
      const f = cmd.fwd || 0;
      const s = cmd.side || 0;
      p.vx += ca * f * ft - sa * s * st;
      p.vy += sa * f * ft + ca * s * st;
      moveEntity(p, p.vx, p.vy);
      p.vx *= 0.90625;
      p.vy *= 0.90625;
      if (Math.abs(p.vx) < 0.0004) p.vx = 0;
      if (Math.abs(p.vy) < 0.0004) p.vy = 0;
      const speed = Math.hypot(p.vx, p.vy);
      p.bobAmp += (Math.min(1, speed / 0.12) - p.bobAmp) * 0.25;
      p.bobPhase += speed * 2.2;
      if (p.flash > 0) p.flash--;
      if (p.damageCount > 0) p.damageCount--;
      if (p.bonusCount > 0) p.bonusCount--;
      if (p.hurtT > 0) p.hurtT--;
      if (p.grinT > 0) p.grinT--;
      if (cmd.use) {
        if (!p.useHeld) usePlayer();
        p.useHeld = true;
      } else p.useHeld = false;
      tickWeapon(cmd);
      if (cmd.fire) p.rageT = Math.min(120, p.rageT + 1);
      else p.rageT = 0;
    }

    // ------------------------------------------------------------------ spawn level things
    for (const th of L.things) {
      if (th.tier > skill.tier) continue;
      if (th.kind === 'monster') {
        const m = BS.ai.spawn(sim, th);
        sim.monsters.push(m);
        sim.stats.killsTotal++;
      } else if (th.kind === 'item') {
        const idef = ITEM_DEFS[th.type];
        sim.items.push({ type: th.type, def: idef, x: th.x, y: th.y });
        if (idef.count) sim.stats.itemsTotal++;
      } else {
        const ddef = DECOR_DEFS[th.type];
        sim.decor.push({ type: th.type, isDecor: true, x: th.x, y: th.y, r: ddef.r, solid: ddef.solid, hp: ddef.hp, gone: false, seed: (th.cx * 31 + th.cy * 17) & 7 });
      }
    }

    // ------------------------------------------------------------------ the tic
    sim.dropItem = (type, x, y) => sim.items.push({ type, def: ITEM_DEFS[type], x, y });
    sim.tic = function tic(cmd) {
      if (sim.state === 'done') return;
      cmd = cmd || {};
      sim.tics++;
      for (const e of sim.items) {
        e.px = e.x;
        e.py = e.y;
      }
      tickDoors();
      if (!p.dead) {
        playerThink(cmd);
        tickItems();
        tickHazards();
        checkSecretZones();
        if (sim.tics % 4 === 0) markSeen();
      } else {
        p.px = p.x;
        p.py = p.y;
        p.pAngle = p.angle;
        p.deathT++;
        if (p.eye > 0.16) p.eye -= 0.012;
        if (p.damageCount > 0) p.damageCount--;
        p.ws.y = Math.min(1, p.ws.y + 0.1);
      }
      updateField();
      BS.ai.tick(sim);
      tickProjectiles();
      tickDecor();
      tickFx();
      if (sim.exitTimer > 0 && --sim.exitTimer === 0 && !p.dead) sim.state = 'done';
      if (sim.bossDead && sim.state === 'play') {
        if (!sim.bossT) sim.bossT = 0;
        if (++sim.bossT > 105) sim.state = 'done';
      }
    };

    // ------------------------------------------------------------------ automap: which cells has the player looked at
    function markSeen() {
      const px = p.x;
      const py = p.y;
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * TAU;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const d = castWall(px, py, dx, dy, 14);
        for (let t = 0; t <= d + 0.5; t += 0.5) {
          const x = px + dx * t;
          const y = py + dy * t;
          if (x < 0 || y < 0 || x >= w || y >= h) break;
          sim.seen[cellOf(x, y)] = 1;
        }
      }
    }
    markSeen();

    /** What the next level starts with. */
    sim.carry = () => ({
      health: Math.max(1, p.health), armor: p.armor, armorType: p.armorType, ammo: { ...p.ammo }, maxAmmo: { ...p.maxAmmo }, owned: p.owned.slice(), weapon: p.weapon,
    });
    sim.timeSeconds = () => sim.tics / TICRATE;
    sim.bestWeapon = bestWeapon;
    sim.rayCircle = rayCircle;
    return sim;
  };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
