// Blackseam simulation: the rules of the game, stepped at a fixed 35 tics a second (like the 90s shooters it is
// inspired by). Plain JS with no DOM, so a Node test can drive it exactly the way the browser does.
//
//   const sim = BS.makeSim(levelDef, { skill: 1, seed: 7, carry })
//   sim.tic({ fwd, side, turn, look, run, jump, fire, use, slot, assist })   // one tic; fwd/side/turn/look are -1..1
//   sim.events                              // sounds, messages and hits ({ n: 'fx' }) for the game to show, then clear
//
// Distances are in cells (one cell is one wall block), speeds in cells per tic unless a name says "s". x and y are the
// map, z is up. A body is an upright cylinder: z is its feet, tall its height, r its radius.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const TICRATE = 35;
  const DEG = Math.PI / 180;
  const TAU = Math.PI * 2;

  // slot 1-6. seq is how many tics each step of a shot takes; the shot itself happens on step fireAt.
  const WEAPONS = [
    { id: 'pick', name: 'Pick', ammo: null, seq: [4, 3, 5], fireAt: 1 },
    { id: 'pistol', name: 'Rivet pistol', ammo: 'bullets', seq: [3, 4, 4, 3], fireAt: 0, flash: 2 },
    { id: 'scattergun', name: 'Scattergun', ammo: 'shells', seq: [5, 6, 7, 7, 12], fireAt: 0, flash: 3 },
    { id: 'spinner', name: 'Spinner', ammo: 'bullets', seq: [4], fireAt: 0, flash: 2 },
    { id: 'thumper', name: 'Thumper', ammo: 'charges', seq: [4, 5, 6, 5], fireAt: 0, flash: 3 },
    { id: 'sunlamp', name: 'Sunlamp', ammo: 'cells', seq: [3], fireAt: 0, flash: 2 },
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
    barrel: { r: 0.22, tall: 0.58, solid: true, hp: 20 },
    fireBarrel: { r: 0.22, tall: 0.7, solid: true },
    lamp: { r: 0.12, tall: 0.95, solid: true },
    post: { r: 0.16, tall: 3, solid: true },
    crate: { r: 0.3, tall: 0.52, solid: true },
    corpse: { r: 0, tall: 0, solid: false },
    gibs: { r: 0, tall: 0, solid: false },
  };
  // How the player moves. Speeds are per second here and turned into per-tic below.
  const MOVE = {
    run: 6.4, walk: 4.2, accel: 11, airAccel: 13, airCap: 2.2, friction: 7, gravity: 12.5, jump: 4,
    step: 0.3, pull: 0.62, tall: 0.62, eye: 0.52,
  };
  // grav (cells per second squared) makes a shot fly in an arc; the thrower allows for it
  const PROJ = {
    slag: { speed: 6.5, r: 0.12, dmg: (rnd) => 3 * rnd(1, 8), fx: 'slag', hit: 'puff', grav: 7 },
    gloam: { speed: 5.5, r: 0.14, dmg: (rnd) => 5 * rnd(1, 8), fx: 'gloam', hit: 'puff' },
    boulder: { speed: 7, r: 0.18, dmg: (rnd) => 6 * rnd(1, 8), fx: 'boulder', hit: 'boom', splash: 28, radius: 1.2, grav: 6 },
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
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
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
  BS.MOVE = MOVE;
  BS.TICRATE = TICRATE;
  BS.normAngle = normAngle;

  BS.makeSim = function makeSim(def, opts = {}) {
    const L = BS.parseLevel(def);
    const skillIndex = opts.skill == null ? 1 : opts.skill;
    const skill = SKILLS[skillIndex];
    const rand = rngFrom(opts.seed == null ? 1 : opts.seed);
    const rnd = (a, b) => a + Math.floor(rand() * (b - a + 1)); // inclusive integer
    const { w, h, solid, doorAt, doors, flo, cei, slab, sLo, sHi } = L;
    const N = w * h;

    const sim = {
      L, skill, skillIndex, rand, rnd, tics: 0, state: 'play', events: [], god: false,
      monsters: [], items: [], decor: [], projectiles: [],
      stats: { kills: 0, killsTotal: 0, items: 0, itemsTotal: 0, secrets: 0, secretsTotal: L.secretZones.length },
      seen: new Uint8Array(N), exitTimer: 0, bossDead: false,
      ray: { cell: -1, side: 0, nx: 0, ny: 0, nz: 0 },
    };
    sim.secretDone = L.secretZones.map(() => false);
    const events = sim.events;
    const snd = (n, x, y, v) => {
      if (events.length < 300) events.push({ n, x, y, v });
    };
    /** Something to see: { n: 'fx', k: kind, x, y, z, ...details }. */
    const fx = (k, x, y, z, o) => {
      if (events.length < 300) events.push({ n: 'fx', k, x, y, z, ...o });
    };
    /** A line of text for the player; tics is how long it stays, note marks something worth reading again on the map. */
    const msg = (text, tics, note) => {
      if (events.length < 300) events.push({ n: 'msg', text, tics, note });
    };
    sim.snd = snd;
    sim.fx = fx;
    sim.msg = msg;

    // ------------------------------------------------------------------ player
    const carry = opts.carry || null;
    const p = {
      x: L.start.x, y: L.start.y, z: L.start.z, px: L.start.x, py: L.start.y, pz: L.start.z, vx: 0, vy: 0, vz: 0, r: 0.25, tall: MOVE.tall,
      angle: L.start.angle, pAngle: L.start.angle, pitch: 0, pPitch: 0,
      ground: true, air: 0, jumpBuf: 0, jumpHeld: false, smooth: 0, pSmooth: 0, land: 0,
      health: carry ? carry.health : 100, armor: carry ? carry.armor : 0, armorType: carry ? carry.armorType : 0,
      ammo: carry ? { ...carry.ammo } : { bullets: 50, shells: 0, charges: 0, cells: 0 },
      maxAmmo: carry ? { ...carry.maxAmmo } : { ...MAX_AMMO },
      owned: carry ? carry.owned.slice() : [true, true, false, false, false, false],
      weapon: carry ? carry.weapon : 1, pending: -1,
      ws: { state: 'raise', step: 0, timer: 0, y: 1, py: 1, since: 999, shots: 0 },
      keys: { crimson: false, cobalt: false, brass: false },
      dead: false, deathT: 0, eye: MOVE.eye, bobPhase: 0, bobAmp: 0, turnHeld: 0, useHeld: false, refire: 0,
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
    const EPS = 1e-4;
    const info = sim.ray;
    let oLo = 0;
    let oHi = 0;
    /** The opening of cell i that holds height z: sets oLo..oHi, or returns false if z is inside rock or a slab. */
    function openAt(i, z) {
      const s = solid[i];
      if (s === 1) return false;
      let lo = flo[i];
      let hi = cei[i];
      if (s === 2) {
        const d = doors[doorAt[i] - 1];
        if (d.secret) hi = lo + (hi - lo) * d.open; // a secret door is a whole block that rises
      }
      if (slab[i]) {
        if (z >= sHi[i] - EPS) lo = sHi[i];
        else if (z <= sLo[i] + EPS) hi = sLo[i];
        else return false;
      }
      if (z < lo - EPS || z > hi + EPS) return false;
      oLo = lo;
      oHi = hi;
      return true;
    }
    function hitInfo(cell, side, nx, ny, nz) {
      info.cell = cell;
      info.side = side;
      info.nx = nx;
      info.ny = ny;
      info.nz = nz;
    }
    /**
     * Distance along the unit vector (dx, dy, dz) from (x, y, z) to the first surface or shut door, or max if the way is
     * clear. sim.ray then says what was hit: the cell, side (0/1 wall, 2 floor, 3 ceiling, 4 door) and the surface normal.
     */
    function cast(x, y, z, dx, dy, dz, max) {
      let mx = Math.floor(x);
      let my = Math.floor(y);
      const sx = dx < 0 ? -1 : 1;
      const sy = dy < 0 ? -1 : 1;
      const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
      const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
      let tx = dx === 0 ? 1e30 : (dx < 0 ? x - mx : mx + 1 - x) * ddx;
      let ty = dy === 0 ? 1e30 : (dy < 0 ? y - my : my + 1 - y) * ddy;
      let t = 0;
      let side = -1;
      info.cell = -1;
      for (let g = 0; g < 200; g++) {
        const next = tx < ty ? (tx < max ? tx : max) : ty < max ? ty : max;
        const inside = mx >= 0 && my >= 0 && mx < w && my < h;
        const i = inside ? my * w + mx : -1;
        if (!inside || !openAt(i, z + dz * t)) {
          hitInfo(i, side < 0 ? 0 : side, side === 1 ? 0 : -sx, side === 1 ? -sy : 0, 0);
          return t;
        }
        const zb = z + dz * next;
        if (solid[i] === 2) {
          const d = doors[doorAt[i] - 1];
          if (!d.secret && d.open < 1) {
            // the door itself: a sheet across the middle of the cell that slides up
            const td = d.axis === 0 ? (dy === 0 ? -1 : (my + 0.5 - y) / dy) : dx === 0 ? -1 : (mx + 0.5 - x) / dx;
            if (td >= t && td <= next && z + dz * td >= oLo + d.open - EPS) {
              hitInfo(i, 4, d.axis === 0 ? 0 : -sx, d.axis === 0 ? -sy : 0, 0);
              return td;
            }
          }
        }
        if (zb < oLo - EPS) {
          hitInfo(i, 2, 0, 0, 1);
          return Math.max(t, (oLo - z) / dz);
        }
        if (zb > oHi + EPS) {
          hitInfo(i, 3, 0, 0, -1);
          return Math.max(t, (oHi - z) / dz);
        }
        if (next >= max) return max;
        t = next;
        if (tx < ty) {
          tx += ddx;
          mx += sx;
          side = 0;
        } else {
          ty += ddy;
          my += sy;
          side = 1;
        }
      }
      return max;
    }
    /** Can (x0, y0, z0) see (x1, y1, z1)? */
    function sees(x0, y0, z0, x1, y1, z1) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const d = Math.hypot(dx, dy, dz);
      return d < 1e-6 || cast(x0, y0, z0, dx / d, dy / d, dz / d, d) >= d - 1e-3;
    }
    const eyeOf = (e) => (e === p ? e.z + p.eye : e.z + e.tall * 0.8);
    /** Can body a see the middle of body b? */
    const canSee = (a, b) => sees(a.x, a.y, eyeOf(a), b.x, b.y, b.z + b.tall * 0.6);
    sim.cast = cast;
    sim.sees = sees;
    sim.canSee = canSee;

    let fG = 0;
    let fR = 0;
    /**
     * Is there room for a body at (x, y) with its feet at z, if it may step up by `step`? Sets fG to the floor under it and
     * fR to the roof over it.
     */
    function fit(x, y, z, r, tall, step) {
      const x0 = Math.floor(x - r);
      const x1 = Math.floor(x + r);
      const y0 = Math.floor(y - r);
      const y1 = Math.floor(y + r);
      let g = -99;
      let roof = 99;
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
          const i = cy * w + cx;
          const s = solid[i];
          if (s === 1 || (s === 2 && doors[doorAt[i] - 1].open < 0.8)) return false;
          let lo = flo[i];
          let hi = cei[i];
          if (slab[i]) {
            if (sHi[i] <= z + step + EPS) lo = sHi[i];
            else hi = sLo[i];
          }
          if (lo > z + step + EPS || hi < Math.max(z, lo) + tall - EPS) return false;
          if (lo > g) g = lo;
          if (hi < roof) roof = hi;
        }
      }
      if (roof - Math.max(g, z) < tall - EPS) return false;
      fG = g;
      fR = roof;
      return true;
    }
    /** The floor under a point (the highest one at or below z). */
    function floorAt(x, y, z) {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) return z;
      const i = cy * w + cx;
      return slab[i] && sHi[i] <= z + 0.05 ? sHi[i] : flo[i];
    }
    sim.floorAt = floorAt;
    /** Is there rock, a slab or a shut door at this point? */
    sim.rockAt = (x, y, z) => {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      return cx < 0 || cy < 0 || cx >= w || cy >= h || !openAt(cy * w + cx, z);
    };

    /** Does body e at (x, y, z) run into another body? A pair that already overlap may still move apart. */
    function bumps(e, x, y, z) {
      const hits = (o) => {
        if (z >= o.z + o.tall - 0.03 || z + e.tall <= o.z + 0.03) return false;
        const rr = e.r + o.r;
        const d2 = (o.x - x) ** 2 + (o.y - y) ** 2;
        if (d2 >= rr * rr) return false;
        const now = (o.x - e.x) ** 2 + (o.y - e.y) ** 2;
        return !(now < rr * rr && d2 >= now);
      };
      if (e !== p && !p.dead && hits(p)) return true;
      for (const m of sim.monsters) if (m !== e && !m.dead && hits(m)) return true;
      for (const d of sim.decor) if (d.solid && !d.gone && hits(d)) return true;
      return false;
    }
    /** The highest floor under body e: the map's (g), or the top of a crate, a barrel or a head. */
    function standOn(e, g) {
      const test = (o) => {
        const top = o.z + o.tall;
        if (top <= g || top > e.z + 0.06) return;
        const rr = e.r + o.r - 0.04;
        if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 < rr * rr) g = top;
      };
      if (e !== p && !p.dead) test(p);
      for (const m of sim.monsters) if (m !== e && !m.dead) test(m);
      for (const d of sim.decor) if (d.solid && !d.gone) test(d);
      return g;
    }
    /**
     * Slide a body by (dx, dy), each axis on its own so it glides along walls, stepping up by `step` and refusing to walk
     * off a drop deeper than maxDrop. Returns true if it moved at all.
     */
    function moveEntity(e, dx, dy, step = MOVE.step, maxDrop = 99) {
      let moved = false;
      for (let k = 0; k < 2; k++) {
        const d = k === 0 ? dx : dy;
        if (d === 0) continue;
        const nx = k === 0 ? e.x + d : e.x;
        const ny = k === 0 ? e.y : e.y + d;
        if (!fit(nx, ny, e.z, e.r, e.tall, step) || fG < e.z - maxDrop - EPS) continue;
        const z = Math.max(e.z, fG);
        if (bumps(e, nx, ny, z)) continue;
        e.x = nx;
        e.y = ny;
        e.z = z;
        moved = true;
      }
      return moved;
    }
    sim.moveEntity = moveEntity;
    /** Fall, land, bump the roof. Returns the speed of the landing, or 0. */
    function fall(e, gravity) {
      if (!fit(e.x, e.y, e.z, e.r, e.tall, MOVE.step)) {
        fG = e.z; // wedged (a lift or a door moved): stay put
        fR = 99;
      }
      const g = standOn(e, fG);
      const roof = fR;
      if (e.ground && e.vz <= 0 && e.z - g < MOVE.step + 0.02) {
        e.z = g;
        e.vz = 0;
        return 0;
      }
      e.z += e.vz - gravity / 2;
      e.vz -= gravity;
      if (e.z + e.tall > roof) {
        e.z = Math.max(g, roof - e.tall);
        if (e.vz > 0) e.vz = 0;
      }
      if (e.z <= g) {
        const speed = e.ground ? 0 : -e.vz;
        e.z = g;
        e.vz = 0;
        e.ground = true;
        return speed;
      }
      e.ground = false;
      return 0;
    }
    sim.fall = fall;
    sim.fit = fit;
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
        if (d.kind === 'gate' || d.kind === 'crack') continue; // machines.js works those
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
        if (p.x >= z.x0 && p.x < z.x1 + 1 && p.y >= z.y0 && p.y < z.y1 + 1 && p.z >= z.z) {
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
        if (dx * dx + dy * dy > rr * rr || it.z > p.z + p.tall || it.z + 0.45 < p.z) continue;
        if (!giveItem(it.type)) continue;
        if (it.def.count) sim.stats.items++;
        sim.items.splice(i, 1);
      }
    }
    function tickHazards() {
      const ci = cellOf(p.x, p.y);
      p.cellIndex = ci;
      const hz = L.hazard[ci];
      const wet = hz > 0 && p.z < flo[ci] + 0.06;
      if (wet && !p.wet) fx('splash', p.x, p.y, flo[ci], { hz });
      p.wet = wet ? hz : 0;
      if (wet && !p.dead && sim.tics % 32 === 0) {
        hurtPlayer(hz === 1 ? 10 : 5, null, null, hz === 1 ? 'the slag' : 'the sludge');
        snd('burn');
      }
    }

    // ------------------------------------------------------------------ damage
    function hurtPlayer(dmg, sx, sy, by, thrown) {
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
        const k = thrown ? 0 : Math.min(0.06, dmg * 0.002);
        p.vx += ((p.x - sx) / d) * k;
        p.vy += ((p.y - sy) / d) * k;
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

    // ------------------------------------------------------------------ monsters hurt by anything but the player's own fire
    function damageThing(t, dmg, sx, sy, sz, blast) {
      if (t.isMonster) BS.ai.damage(sim, t, dmg, sx, sy, sz, blast);
      else if (t.isDecor && t.hp !== undefined && !t.gone) {
        t.hp -= dmg;
        if (t.hp <= 0 && t.fuse === undefined) t.fuse = 5;
      }
    }
    // Your own charges throw you further than they hurt you: that is what makes the blast jump worth its price.
    const OWN_BLAST = { share: 0.2, most: 24 };
    const PUSH = 5 / TICRATE;
    function explode(x, y, z, damage, radius, kind, own) {
      fx('boom', x, y, z, { r: radius });
      snd('boom', x, y);
      machines.blast(x, y, z, radius);
      const hit = (t) => {
        const dx = t.x - x;
        const dy = t.y - y;
        const dz = z < t.z ? t.z - z : z > t.z + t.tall ? z - t.z - t.tall : 0;
        const dist = Math.max(0, Math.hypot(dx, dy, dz) - t.r);
        if (dist >= radius || !sees(x, y, z, t.x, t.y, t.z + t.tall * 0.6)) return;
        const dmg = Math.round(damage * (1 - dist / radius));
        if (dmg <= 0) return;
        // thrown away from the blast, and always a little upwards
        const up = t.z + 0.3 - z;
        const d = Math.hypot(dx, dy, up) || 1;
        const k = Math.max(0, 1 - d / radius) * PUSH * (damage / 128);
        if (t === p) {
          hurtPlayer(own ? Math.min(OWN_BLAST.most, dmg * OWN_BLAST.share) : dmg, x, y, own ? 'your own charge' : kind || 'an explosion', true);
          p.vx += (dx / d) * k * 0.8;
          p.vy += (dy / d) * k * 0.8;
          p.vz = Math.max(p.vz, 0) + Math.max(0.35, up / d) * k;
          p.ground = false;
        } else {
          damageThing(t, dmg, x, y, z, true);
          if (t.isMonster && !t.dead && !t.def.boss) {
            t.kx += (dx / d) * k * 0.8;
            t.ky += (dy / d) * k * 0.8;
            t.vz = Math.max(t.vz, 0) + Math.max(0.35, up / d) * k * 0.7;
            t.ground = false;
          }
        }
      };
      hit(p);
      for (const m of sim.monsters) if (!m.dead) hit(m);
      for (const d of sim.decor) if (d.hp !== undefined && !d.gone && d.hp > 0) hit(d);
    }
    sim.explode = explode;
    function tickDecor() {
      for (const d of sim.decor) {
        if (d.fuse === undefined || d.gone) continue;
        if (--d.fuse <= 0) {
          d.gone = true;
          d.solid = false;
          fx('barrel', d.x, d.y, d.z);
          explode(d.x, d.y, d.z + 0.3, 128, 2, 'a barrel');
        }
      }
    }

    // ------------------------------------------------------------------ projectiles
    /** Launch from (x, y, z) at a heading and pitch. */
    function addProjectile(kind, x, y, z, ang, pitch, owner) {
      const def = PROJ[kind];
      const sp = (def.speed * (owner !== p && skill.fast ? 1.4 : 1)) / TICRATE;
      const cp = Math.cos(pitch) * sp;
      sim.projectiles.push({ kind, def, x, y, z, px: x, py: y, pz: z, vx: Math.cos(ang) * cp, vy: Math.sin(ang) * cp, vz: Math.sin(pitch) * sp, grav: (def.grav || 0) / TICRATE / TICRATE, owner, age: 0 });
    }
    /** Throw at a point, allowing for the drop of a shot that flies in an arc. off turns the throw sideways. */
    function throwAt(kind, x, y, z, tx, ty, tz, owner, off = 0) {
      const def = PROJ[kind];
      const sp = def.speed * (owner !== p && skill.fast ? 1.4 : 1);
      const flat = Math.max(0.1, Math.hypot(tx - x, ty - y));
      const time = flat / sp;
      const rise = (tz - z) / time + ((def.grav || 0) * time) / 2;
      addProjectile(kind, x, y, z, Math.atan2(ty - y, tx - x) + off, 0, owner);
      sim.projectiles[sim.projectiles.length - 1].vz = clamp(rise, -sp * 2, sp * 1.2) / TICRATE;
    }
    sim.addProjectile = addProjectile;
    sim.throwAt = throwAt;
    function projectileImpact(pr, thing) {
      const def = pr.def;
      const own = pr.owner === p;
      const wall = !thing && info.cell >= 0;
      const n = wall ? { nx: info.nx, ny: info.ny, nz: info.nz } : { nx: 0, ny: 0, nz: 0 };
      if (wall && own) machines.shot(info.cell, pr.z);
      if (wall) fx('mark', pr.x, pr.y, pr.z, { ...n, size: pr.kind === 'boulder' ? 0.6 : def.hit === 'boom' ? 0.9 : 0.24, what: 'scorch' });
      if (def.hit === 'boom') {
        // set it off just clear of the surface, so the blast is not shut inside it
        explode(pr.x + n.nx * 0.06, pr.y + n.ny * 0.06, pr.z + n.nz * 0.06, def.splash, def.radius, pr.kind === 'boulder' ? 'the Mother Lode' : 'a blast', own);
      } else {
        fx('burst', pr.x, pr.y, pr.z, { what: pr.def.fx });
        snd('proj-hit', pr.x, pr.y, pr.kind);
      }
      if (thing) {
        const dmg = def.dmg(rnd);
        if (thing === p) hurtPlayer(dmg, pr.x - pr.vx * 4, pr.y - pr.vy * 4, pr.kind === 'gloam' ? 'a Gloamer' : pr.kind === 'boulder' ? 'the Mother Lode' : 'a Slagger');
        else damageThing(thing, dmg, pr.x - pr.vx, pr.y - pr.vy, pr.z - pr.vz);
      }
    }
    function tickProjectiles() {
      for (let i = sim.projectiles.length - 1; i >= 0; i--) {
        const pr = sim.projectiles[i];
        pr.px = pr.x;
        pr.py = pr.y;
        pr.pz = pr.z;
        pr.age++;
        pr.vz -= pr.grav;
        const len = Math.hypot(pr.vx, pr.vy, pr.vz);
        const dx = pr.vx / len;
        const dy = pr.vy / len;
        const dz = pr.vz / len;
        let best = null;
        let bt = len;
        const test = (o) => {
          const t = rayBody(pr.x, pr.y, pr.z, dx, dy, dz, o, pr.def.r);
          if (t !== null && t < bt) {
            bt = t;
            best = o;
          }
        };
        if (pr.owner === p) {
          for (const m of sim.monsters) if (!m.dead) test(m);
          for (const d of sim.decor) if (!d.gone && d.solid) test(d);
        } else if (!p.dead) test(p);
        const wall = cast(pr.x, pr.y, pr.z, dx, dy, dz, bt);
        const atWall = info.cell >= 0;
        pr.x += dx * wall;
        pr.y += dy * wall;
        pr.z += dz * wall;
        if (atWall) projectileImpact(pr, null);
        else if (best) projectileImpact(pr, best.isDecor && best.hp === undefined ? null : best);
        if (atWall || best || pr.age > 35 * 12) sim.projectiles.splice(i, 1);
      }
    }

    // ------------------------------------------------------------------ hitscan and melee for the player
    /** Distance along a ray to a body (grown by `pad`), or null. */
    function rayBody(ox, oy, oz, dx, dy, dz, o, pad = 0) {
      const r = o.r + pad;
      const fx0 = ox - o.x;
      const fy0 = oy - o.y;
      const a = dx * dx + dy * dy;
      const c0 = fx0 * fx0 + fy0 * fy0 - r * r;
      let t0 = 0;
      let t1 = 1e9;
      if (a > 1e-9) {
        const b = fx0 * dx + fy0 * dy;
        const disc = b * b - a * c0;
        if (disc < 0) return null;
        const q = Math.sqrt(disc);
        t0 = (-b - q) / a;
        t1 = (-b + q) / a;
      } else if (c0 > 0) return null;
      const lo = o.z - pad;
      const hi = o.z + o.tall + pad;
      if (Math.abs(dz) > 1e-9) {
        const za = (lo - oz) / dz;
        const zb = (hi - oz) / dz;
        t0 = Math.max(t0, Math.min(za, zb));
        t1 = Math.min(t1, Math.max(za, zb));
      } else if (oz < lo || oz > hi) return null;
      if (t1 < 0 || t0 > t1) return null;
      return Math.max(0, t0);
    }
    sim.rayBody = rayBody;
    /** One bullet from the player's eye. Returns what was hit. what: how the mark on a wall looks. */
    function playerBullet(ang, pitch, range, dmg, what = 'hole') {
      const cp = Math.cos(pitch);
      const dx = Math.cos(ang) * cp;
      const dy = Math.sin(ang) * cp;
      const dz = Math.sin(pitch);
      const z = p.z + p.eye;
      let best = null;
      let bt = range;
      for (const list of [sim.monsters, sim.decor]) {
        for (const o of list) {
          if (o.dead || o.gone || (o.isDecor && !o.solid)) continue;
          const t = rayBody(p.x, p.y, z, dx, dy, dz, o);
          if (t !== null && t < bt) {
            bt = t;
            best = o;
          }
        }
      }
      const d = cast(p.x, p.y, z, dx, dy, dz, bt);
      const x1 = p.x + dx * d;
      const y1 = p.y + dy * d;
      const z1 = z + dz * d;
      if (info.cell >= 0) {
        machines.shot(info.cell, z1);
        fx('chip', x1, y1, z1, { nx: info.nx, ny: info.ny, nz: info.nz });
        fx('mark', x1, y1, z1, { nx: info.nx, ny: info.ny, nz: info.nz, size: what === 'gash' ? 0.2 : 0.1, what });
        return 'wall';
      }
      if (!best) return null;
      if (best.isMonster) fx('splat', x1, y1, z1, { type: best.type, dx, dy, dz, dmg });
      else fx('chip', x1, y1, z1, { nx: -dx, ny: -dy, nz: 0.2 });
      damageThing(best, dmg, p.x, p.y, z);
      return best.isMonster || best.hp !== undefined ? best : 'wall';
    }
    function spread(a) {
      return (rand() - rand()) * a;
    }
    /**
     * Where a shot really goes: { ang, pitch }. With the mouse it is where you look, give or take `cone` degrees for the
     * slow shots. Playing on the keyboard alone (p.assist) nobody can be expected to look up and down in a fight, so the
     * gun also finds the height of whatever stands in front of it.
     */
    const aimAt = { ang: 0, pitch: 0 };
    function aim(cone) {
      aimAt.ang = p.angle;
      aimAt.pitch = p.pitch;
      const wide = p.assist && Math.abs(p.pitch) < 0.5;
      if (!cone && !wide) return aimAt;
      let best = 1e9;
      const z = p.z + p.eye;
      for (const m of sim.monsters) {
        if (m.dead) continue;
        const dx = m.x - p.x;
        const dy = m.y - p.y;
        const flat = Math.hypot(dx, dy);
        if (flat < 0.3) continue;
        const pitch = Math.atan2(m.z + m.tall * 0.55 - z, flat);
        const a = Math.atan2(dy, dx);
        const ea = Math.abs(normAngle(a - p.angle));
        const ep = Math.abs(pitch - p.pitch);
        const inCone = Math.hypot(ea, ep) < cone * DEG;
        const inFront = wide && ea < Math.atan(m.r / flat) + 0.03 && Math.abs(pitch) < 0.75;
        if (!inCone && !inFront) continue;
        const score = flat * (1 + ea * 8);
        if (score >= best || !canSee(p, m)) continue;
        best = score;
        aimAt.pitch = pitch;
        aimAt.ang = inCone ? a : p.angle;
      }
      return aimAt;
    }
    function useAmmo(wp) {
      if (!wp.ammo) return true;
      if (p.ammo[wp.ammo] < 1) return false;
      p.ammo[wp.ammo]--;
      return true;
    }
    function launch(kind) {
      const { ang, pitch } = aim(3);
      const cp = Math.cos(pitch);
      const dx = Math.cos(ang) * cp;
      const dy = Math.sin(ang) * cp;
      const dz = Math.sin(pitch);
      const z = p.z + p.eye - 0.04;
      const d = Math.max(0, cast(p.x, p.y, z, dx, dy, dz, 0.3) - 0.02); // never start inside the wall you are leaning on
      addProjectile(kind, p.x + dx * d, p.y + dy * d, z + dz * d, ang, pitch, p);
    }
    function firePlayerWeapon() {
      const wp = WEAPONS[p.weapon];
      p.flash = wp.flash || 0;
      switch (wp.id) {
        case 'pick': {
          const { ang, pitch } = aim(9);
          const hit = playerBullet(ang + spread(0.03), pitch, 0.95, 2 * rnd(1, 10), 'gash');
          snd(hit && hit !== 'wall' ? 'pick-hit' : hit === 'wall' ? 'pick-wall' : 'pick-miss');
          break;
        }
        case 'pistol':
        case 'spinner': {
          const acc = p.refire === 0 && wp.id === 'pistol' ? 0 : 0.098;
          const { ang, pitch } = aim(0);
          playerBullet(ang + spread(acc), pitch + spread(acc * 0.5), 40, 5 * rnd(1, 3));
          snd(wp.id === 'pistol' ? 'pistol' : 'spinner');
          sim.noise(p.x, p.y);
          break;
        }
        case 'scattergun': {
          const { ang, pitch } = aim(0);
          for (let i = 0; i < 7; i++) playerBullet(ang + spread(0.098), pitch + spread(0.05), 40, 5 * rnd(1, 3));
          snd('scatter');
          sim.noise(p.x, p.y);
          break;
        }
        case 'thumper':
          launch('charge');
          snd('thump');
          sim.noise(p.x, p.y);
          break;
        case 'sunlamp':
          launch('sun');
          snd('sun');
          sim.noise(p.x, p.y);
          break;
        default:
      }
    }

    // ------------------------------------------------------------------ weapon state machine
    function tickWeapon(cmd) {
      const ws = p.ws;
      ws.py = ws.y;
      ws.since++; // tics since the trigger was pulled: the gun models animate from it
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
          ws.since = 999;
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
      if (first) ws.since = 0;
      ws.timer = wp.seq[ws.step];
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

    // ------------------------------------------------------------------ chase fields: how many cells a monster has to walk
    // to the player. A cell with a slab is two places (n and n + N), one under it and one on top. There is a field for
    // each way of getting about: 'walk' keeps off drops, 'drop' jumps down but cannot climb, 'fly' crosses anything.
    const nodeLo = (n) => (n >= N ? sHi[n - N] : flo[n]);
    const nodeHi = (n) => (n >= N ? cei[n - N] : slab[n] ? sLo[n] : cei[n]);
    const nodeAt = (x, y, z) => {
      const i = cellOf(x, y);
      return slab[i] && z >= sLo[i] ? i + N : i;
    };
    function walkableForMonsters(i) {
      const s = solid[i];
      if (s === 0) return true;
      if (s === 1) return false;
      const d = doors[doorAt[i] - 1];
      return d.kind === 'plain' || d.open >= 0.8;
    }
    sim.nodeAt = nodeAt;
    const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    /** Can something that gets about this way go from place a to the place b beside it? */
    function passes(a, b, how) {
      const la = nodeLo(a);
      const lb = nodeLo(b);
      if (Math.min(nodeHi(a), nodeHi(b)) - Math.max(la, lb) < 0.78) return false;
      if (how === 'fly') return true;
      return lb - la <= MOVE.step + EPS && la - lb <= (how === 'drop' ? 99 : 0.4);
    }
    const fields = {};
    function fieldFor(how) {
      const f = fields[how] || (fields[how] = { d: new Int16Array(N * 2), node: -1, tic: -99 });
      const start = nodeAt(p.x, p.y, floorAt(p.x, p.y, p.z));
      if (start === f.node && sim.tics - f.tic < 18) return f.d;
      f.node = start;
      f.tic = sim.tics;
      const D = f.d;
      D.fill(-1);
      D[start] = 0;
      const q = [start];
      for (let qi = 0; qi < q.length; qi++) {
        const c = q[qi];
        const ci = c % N;
        const cx = ci % w;
        const cy = (ci / w) | 0;
        for (let k = 0; k < 8; k++) {
          const [ox, oy] = NEAR[k];
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (!walkableForMonsters(ni)) continue;
          for (let n = ni; n < N * 2; n += N) {
            if (n >= N && !slab[ni]) break;
            if (D[n] >= 0 || !passes(n, c, how)) continue;
            // cutting a corner needs both cells beside it to be just as good to stand on
            if (k > 3 && !(cornerOk(cy * w + nx, n, c, how) && cornerOk(ny * w + cx, n, c, how))) continue;
            D[n] = D[c] + 1;
            q.push(n);
          }
        }
      }
      return D;
    }
    function cornerOk(i, from, to, how) {
      if (!walkableForMonsters(i)) return false;
      for (let n = i; n < N * 2; n += N) {
        if (n >= N && !slab[i]) break;
        if (passes(from, n, how) && passes(n, to, how)) return true;
      }
      return false;
    }
    const nextStep = { x: 0, y: 0, lo: 0, hi: 0, left: 0 };
    /** The next cell on the way to the player for a monster that gets about this way, or null if there is no way. */
    function stepTowards(e, how) {
      const D = fieldFor(how);
      const here = nodeAt(e.x, e.y, e.z + 0.05);
      if (D[here] < 0) return null;
      let best = -1;
      let bestD = D[here];
      const ci = here % N;
      const cx = ci % w;
      const cy = (ci / w) | 0;
      for (const [ox, oy] of NEAR) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        for (let n = ni; n < N * 2; n += N) {
          if (n >= N && !slab[ni]) break;
          if (D[n] < 0 || D[n] >= bestD || !passes(here, n, how)) continue;
          if (ox && oy && !(cornerOk(cy * w + nx, here, n, how) && cornerOk(ny * w + cx, here, n, how))) continue;
          bestD = D[n];
          best = n;
        }
      }
      nextStep.left = D[here];
      if (best < 0) {
        nextStep.x = p.x;
        nextStep.y = p.y;
        best = here;
      } else {
        nextStep.x = ((best % N) % w) + 0.5;
        nextStep.y = (((best % N) / w) | 0) + 0.5;
      }
      nextStep.lo = Math.max(nodeLo(here), nodeLo(best));
      nextStep.hi = Math.min(nodeHi(here), nodeHi(best));
      return nextStep;
    }
    sim.stepTowards = stepTowards;

    // ------------------------------------------------------------------ use key
    function usePlayer() {
      const dx = Math.cos(p.angle);
      const dy = Math.sin(p.angle);
      info.cell = -1;
      const reach = 1.25;
      const wd = cast(p.x, p.y, p.z + p.eye, dx, dy, 0, reach);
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
      else if (L.panelAt[ci]) machines.use(ci, p.z + p.eye);
      else if (L.wall[ci] === 14 && L.switches.some((s) => s.cell === ci)) {
        L.wall[ci] = 15;
        snd('switch', (ci % w) + 0.5, ((ci / w) | 0) + 0.5);
        sim.exitTimer = 45;
        msg('The lift is called. Hold on.');
      }
    }
    function useDoor(d) {
      if (d.kind === 'crack') {
        if (d.open < 1) msg('Cracked right through. A blast would bring it down.');
        return;
      }
      if (d.kind === 'gate') {
        if (d.secret || d.open > 0) return;
        msg(machines.stuckDoor(d));
        snd('locked');
        return;
      }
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
    const per = (v) => v / TICRATE;
    function playerMove(cmd) {
      const f = cmd.fwd || 0;
      const s = cmd.side || 0;
      const ca = Math.cos(p.angle);
      const sa = Math.sin(p.angle);
      let wx = ca * f - sa * s;
      let wy = sa * f + ca * s;
      const wl = Math.hypot(wx, wy);
      if (wl > 1) {
        wx /= wl;
        wy /= wl;
      }
      const top = per(cmd.run ? MOVE.run : MOVE.walk) * Math.min(1, wl);
      if (p.ground) {
        const sp = Math.hypot(p.vx, p.vy);
        const k = sp > 0 ? Math.max(0, sp - Math.max(sp, per(1.2)) * per(MOVE.friction)) / sp : 0;
        p.vx *= k;
        p.vy *= k;
      }
      // push towards the wished direction, but only up to the wished speed along it: in the air that is a gentle steer
      const ux = wl > 0 ? wx / Math.min(1, wl) : 0;
      const uy = wl > 0 ? wy / Math.min(1, wl) : 0;
      const add = (p.ground ? top : Math.min(top, per(MOVE.airCap))) - (p.vx * ux + p.vy * uy);
      if (wl > 0 && add > 0) {
        const acc = Math.min(add, per(p.ground ? MOVE.accel : MOVE.airAccel) * top);
        p.vx += ux * acc;
        p.vy += uy * acc;
      }
      // a jump pressed just before landing, or just after running off an edge, still counts
      if (cmd.jump && !p.jumpHeld) p.jumpBuf = 5;
      else if (p.jumpBuf > 0) p.jumpBuf--;
      p.jumpHeld = !!cmd.jump;
      p.air = p.ground ? 0 : p.air + 1;
      if (p.jumpBuf > 0 && (p.ground || (p.air <= 3 && p.vz <= 0))) {
        p.vz = per(MOVE.jump);
        p.ground = false;
        p.air = 9;
        p.jumpBuf = 0;
        snd('jump');
      }
      const z0 = p.z;
      const step = p.ground ? MOVE.step : 0.12;
      for (let k = 0; k < 2; k++) {
        let d = k === 0 ? p.vx : p.vy;
        if (d === 0) continue;
        const slow = machines.push(k === 0 ? d : 0, k === 0 ? 0 : d); // leaning on a tub: no faster than it rolls
        if (slow !== null) {
          d = slow;
          if (k === 0) p.vx = d;
          else p.vy = d;
        }
        if (moveEntity(p, k === 0 ? d : 0, k === 0 ? 0 : d, step)) continue;
        // jumping at a ledge within reach: haul yourself up
        const nx = k === 0 ? p.x + d + Math.sign(d) * 0.05 : p.x;
        const ny = k === 0 ? p.y : p.y + d + Math.sign(d) * 0.05;
        if (!p.ground && f > 0 && p.vz < per(2) && fit(nx, ny, p.z, p.r, p.tall, MOVE.pull) && fG > p.z) {
          if (p.vz < 0.06) snd('climb');
          p.vz = Math.max(p.vz, Math.sqrt(2 * MOVE.gravity * (fG - p.z + 0.08)) / TICRATE);
        } else if (k === 0) p.vx = 0;
        else p.vy = 0;
      }
      const hit = fall(p, MOVE.gravity / TICRATE / TICRATE);
      if (hit > per(2.5)) {
        p.land = Math.min(0.14, hit * TICRATE * 0.022);
        snd('land');
      }
      // walking up a stair the view glides instead of ticking up a step at a time
      if (p.ground && Math.abs(p.z - z0) <= MOVE.step + 0.02) p.smooth -= p.z - z0;
      p.smooth = clamp(p.smooth, -0.4, 0.4) * 0.72;
      p.land *= 0.78;
    }
    function playerThink(cmd) {
      p.pAngle = p.angle;
      p.pPitch = p.pitch;
      p.assist = !!cmd.assist;
      if (p.painSnd > 0) p.painSnd--;
      // turning: a slow start for the first six tics, so a tap is a small correction
      if (cmd.turn) {
        p.turnHeld++;
        const speed = p.turnHeld < 6 ? 0.0307 : cmd.run ? 0.1227 : 0.0614;
        p.angle += cmd.turn * speed;
      } else p.turnHeld = 0;
      if (cmd.turnRad) p.angle += cmd.turnRad;
      p.angle = normAngle(p.angle);
      if (cmd.look) p.pitch += cmd.look * 0.05;
      if (cmd.lookRad) p.pitch += cmd.lookRad;
      p.pitch = clamp(p.pitch, -1.5, 1.5);
      playerMove(cmd);
      const speed = Math.hypot(p.vx, p.vy);
      p.bobAmp += ((p.ground ? Math.min(1, speed / 0.12) : 0) - p.bobAmp) * 0.25;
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
        sim.items.push({ type: th.type, def: idef, x: th.x, y: th.y, z: th.z });
        if (idef.count) sim.stats.itemsTotal++;
      } else {
        const ddef = DECOR_DEFS[th.type];
        sim.decor.push({ type: th.type, isDecor: true, x: th.x, y: th.y, z: th.z, r: ddef.r, tall: ddef.tall, solid: ddef.solid, hp: ddef.hp, gone: false, seed: (th.cx * 31 + th.cy * 17) & 7 });
      }
    }

    for (const t of L.tubs) {
      const len = Math.hypot(t.tx - t.x, t.ty - t.y);
      const cell = cellOf(t.x, t.y);
      sim.decor.push({ type: 'tub', isDecor: true, x: t.x, y: t.y, z: flo[cell], r: 0.33, tall: 0.5, solid: true, gone: false, seed: 0, rail: { x: t.x, y: t.y, ux: (t.tx - t.x) / len, uy: (t.ty - t.y) / len, len, t: 0 } });
    }
    const machines = BS.makeMachines(sim, { hurtPlayer, moveEntity, thingInCell });
    sim.machines = machines;

    // ------------------------------------------------------------------ the tic
    sim.dropItem = (type, x, y, z) => sim.items.push({ type, def: ITEM_DEFS[type], x, y, z: floorAt(x, y, z) });
    sim.tic = function tic(cmd) {
      if (sim.state === 'done') return;
      cmd = cmd || {};
      sim.tics++;
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
      p.pSmooth = p.smooth;
      tickDoors();
      machines.before();
      if (!p.dead) {
        playerThink(cmd);
        tickItems();
        tickHazards();
        checkSecretZones();
        if (sim.tics % 4 === 0) markSeen();
      } else {
        p.pAngle = p.angle;
        p.pPitch = p.pitch;
        p.deathT++;
        moveEntity(p, p.vx, p.vy);
        p.vx *= 0.9;
        p.vy *= 0.9;
        fall(p, MOVE.gravity / TICRATE / TICRATE);
        if (p.eye > 0.16) p.eye -= 0.012;
        if (p.damageCount > 0) p.damageCount--;
        p.ws.py = p.ws.y;
        p.ws.y = Math.min(1, p.ws.y + 0.1);
      }
      machines.after();
      BS.ai.tick(sim);
      tickProjectiles();
      tickDecor();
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
      const tilt = [0, -0.25, 0.25][(sim.tics >> 2) % 3]; // look level, then down, then up
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * TAU;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const d = cast(px, py, p.z + p.eye, dx * Math.cos(tilt), dy * Math.cos(tilt), Math.sin(tilt), 16) * Math.cos(tilt);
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
    return sim;
  };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
