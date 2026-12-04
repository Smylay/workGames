// Brinkhold simulation: two fortresses dug into facing cliffs across a bottomless chasm.
// Plain script, no DOM: adds WorkGames.brinkhold.createMatch() and friends, so dev tests can
// run whole matches in Node.
//
// Each fortress is a grid of cells in local coordinates: column 0 is deepest into the land,
// column GW-1 faces the chasm, row 0 is the top of the sky and row SKY is the lip of the cliff.
// The player's grid sits on the left of the world, the AI's is mirrored on the right, so the
// rules below are the same for both sides. Cells are open air above the land (AIR), chasm (VOID),
// rock (STONE) or dug-out rock (OPEN). Rooms sit on top of AIR, VOID or OPEN cells.
(function (WG) {
  'use strict';

  // ================================================================ world
  const C = 40; // cell size in world px
  const GW = 18; // columns per fortress
  const SKY = 6; // rows of air above the lip
  const ROCK = 22; // rows of rock below it
  const GH = SKY + ROCK;
  const GAP = 2200; // world px between the two grids
  const WORLD_W = 2 * GW * C + GAP;
  const GROUND_Y = SKY * C;
  const BOTTOM_Y = GH * C;
  const GRAV = 260; // px/s² for shells

  const AIR = 0;
  const VOID = 1;
  const STONE = 2;
  const OPEN = 3;
  const BED = 4; // solid, outside the grid: the land behind and the wall below

  const DIG_TIME = 10; // seconds for one digger to clear a cell
  const ARRIVE = 16; // seconds between new crew while there is room for them
  const DRINK = 0.012; // water per crew per second
  const EAT = 0.01; // food per crew per second
  const STARVE_LOSS = 30; // seconds without food or water before a crew member walks out
  const ROCK_HP = 50;
  const VEIN_HP = 70;
  const SNAG_TIME = 5;

  const RES = ['water', 'food', 'ore', 'alloy', 'shells', 'missiles', 'crystal'];
  const BASE_CAP = { water: 200, food: 200, ore: 300, alloy: 400, shells: 200, missiles: 30, crystal: 40 };
  const DEPOT_CAP = { water: 100, food: 100, ore: 200, alloy: 250, shells: 150, missiles: 20, crystal: 20 };
  const START = { water: 40, food: 40, ore: 60, alloy: 300, shells: 20, missiles: 0, crystal: 0 };
  const START_CREW = 5;

  // mount: 'inside' needs dug-out rock (or air on solid ground), 'face' needs open air on the chasm
  // side, 'clad' bolts onto anything solid. deep: underground only.
  const ROOMS = {
    core: { name: 'Command Core', w: 2, h: 2, mount: 'core', hp: 2200, crew: 0, power: 0, gen: 6, house: 6, cost: {}, text: 'The heart of the hold. Lose it and the fight is over.' },
    geo: { name: 'Geotherm Tap', cat: 'life', w: 2, h: 1, mount: 'inside', deep: true, hp: 220, crew: 1, power: 0, gen: 6, genDepth: 0.4, cost: { alloy: 50 }, text: 'Power from the heat of the wall. The deeper it sits, the more it makes.' },
    condenser: { name: 'Mist Condenser', cat: 'life', w: 1, h: 1, mount: 'face', hp: 90, crew: 1, power: 1, out: { water: 0.25 }, cost: { alloy: 30 }, text: 'Combs water out of the fog that rises from the chasm.' },
    farm: { name: 'Fungus Vat', cat: 'life', w: 2, h: 1, mount: 'inside', hp: 160, crew: 1, power: 1, in: { water: 0.08 }, out: { food: 0.2 }, cost: { alloy: 40 }, text: 'Grows food in the dark. Drinks a little water.' },
    quarters: { name: 'Bunkhouse', cat: 'life', w: 2, h: 1, mount: 'inside', hp: 160, crew: 0, power: 1, house: 6, cost: { alloy: 40 }, text: 'Bunks for six more crew. New hands arrive while there is room, food and water.' },
    mine: { name: 'Mine Shaft', cat: 'industry', w: 1, h: 2, mount: 'inside', deep: true, hp: 180, crew: 1, power: 2, out: { ore: 0.5 }, vein: 0.12, cost: { alloy: 55 }, text: 'Bores for ore. Each ore vein touching it adds half again.' },
    grapple: { name: 'Grapple Arm', cat: 'industry', w: 1, h: 1, mount: 'face', hp: 100, crew: 1, power: 1, haul: 15, cost: { alloy: 40 }, text: 'Fishes scrap out of the void. Click a glint in the chasm to send it after salvage.' },
    foundry: { name: 'Foundry', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 200, crew: 2, power: 3, in: { ore: 0.5 }, out: { alloy: 0.5 }, cost: { alloy: 70 }, text: 'Smelts ore into alloy, which builds everything.' },
    shellworks: { name: 'Shell Works', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 180, crew: 1, power: 2, in: { alloy: 0.1 }, out: { shells: 0.35 }, cost: { alloy: 80 }, text: 'Turns alloy into shells for autocannons and howitzers.' },
    missilefab: { name: 'Missile Fab', cat: 'industry', w: 2, h: 2, mount: 'inside', hp: 240, crew: 2, power: 5, in: { alloy: 0.18 }, out: { missiles: 0.08 }, cost: { alloy: 140, crystal: 3 }, text: 'Builds guided missiles from alloy.' },
    depot: { name: 'Depot', cat: 'industry', w: 1, h: 1, mount: 'inside', hp: 150, crew: 0, power: 0, store: true, cost: { alloy: 40 }, text: 'Raises how much of everything you can hold.' },
    repair: { name: 'Repair Bay', cat: 'defence', w: 2, h: 1, mount: 'inside', hp: 180, crew: 1, power: 3, repair: 5, cost: { alloy: 90 }, text: 'Drones patch the most damaged room, using alloy.' },
    plate: { name: 'Armour Plate', cat: 'defence', w: 1, h: 1, mount: 'clad', hp: 320, crew: 0, power: 0, cost: { alloy: 20 }, text: 'A slab of armour. Bolt it above or beside what needs shelter. Guns can’t fire through it.' },
    flak: { name: 'Flak Point', cat: 'defence', w: 1, h: 1, mount: 'face', hp: 110, crew: 1, power: 3, range: 520, cool: 0.7, cost: { alloy: 70, crystal: 1 }, text: 'Shoots down incoming shells and missiles nearby.' },
    autocannon: { name: 'Autocannon', cat: 'weapons', w: 1, h: 1, mount: 'face', hp: 100, crew: 1, power: 1, reload: 2, ammo: { shells: 1 }, shot: 'shell', dmg: 14, splash: 0, spread: 0.028, speed: 560, cost: { alloy: 50 }, text: 'Quick, cheap and inaccurate. 1 shell a shot.' },
    howitzer: { name: 'Howitzer', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 220, crew: 2, power: 3, reload: 8, ammo: { shells: 4 }, shot: 'heavy', dmg: 75, splash: 0.45, spread: 0.022, speed: 470, cost: { alloy: 160 }, text: 'Heavy shells that smash a room and its neighbours. 4 shells a shot.' },
    missile: { name: 'Missile Rack', cat: 'weapons', w: 1, h: 2, mount: 'face', hp: 160, crew: 1, power: 2, reload: 18, salvo: 2, ammo: { missiles: 1 }, shot: 'missile', dmg: 55, pen: 2, spread: 0.006, speed: 430, cost: { alloy: 150, crystal: 3 }, text: 'Guided missiles that punch through two cells. Rarely miss.' },
    lance: { name: 'Ion Lance', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 240, crew: 2, power: 14, reload: 11, shot: 'beam', dmg: 170, pen: 4, spread: 0.004, cost: { alloy: 260, crystal: 10 }, text: 'A beam that burns through four cells. No ammo, but hungry for power.' },
  };
  const ORDER = ['core', 'geo', 'condenser', 'farm', 'quarters', 'depot', 'plate', 'foundry', 'mine', 'grapple', 'shellworks', 'missilefab', 'repair', 'flak', 'autocannon', 'howitzer', 'missile', 'lance'];
  const PRI = Object.fromEntries(ORDER.map((t, i) => [t, i]));
  const BUILDABLE = ORDER.filter((t) => t !== 'core');

  const DIFFS = {
    easy: { name: 'Easy', income: 0.7, aim: 1.7, think: 4, ceasefire: 360, snag: 0.35, jitter: 6 },
    normal: { name: 'Normal', income: 1, aim: 1.2, think: 2.5, ceasefire: 270, snag: 0.6, jitter: 3 },
    hard: { name: 'Hard', income: 1.35, aim: 0.85, think: 1.5, ceasefire: 180, snag: 0.9, jitter: 1 },
  };

  const buildTime = (s) => (s.mount === 'clad' ? 4 : 5 + 2 * s.w * s.h);
  const idx = (c, r) => r * GW + c;

  // ================================================================ random
  function rngFrom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** Match-level random numbers with their state in M.rs, so a saved match carries on the same way. */
  function rand(M) {
    M.rs = (M.rs + 0x6d2b79f5) >>> 0;
    let t = M.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function gauss(M) {
    return (rand(M) + rand(M) + rand(M) + rand(M) - 2) * 1.2;
  }

  // ================================================================ terrain
  /** The cliff and its veins. Both sides get the same wall, mirrored, so the fight is fair. */
  function makeTerrain(seed) {
    const rng = rngFrom(seed * 9301 + 49297);
    const face = new Int8Array(ROCK); // rock spans columns 0 .. face[r]-1 of rock row r
    let f = GW - 7 - (rng() < 0.5 ? 1 : 0);
    for (let r = 0; r < ROCK; r++) {
      if (r > 1) {
        const x = rng();
        if (x < 0.18) f -= 1;
        else if (x < 0.5) f += 1;
        f = Math.max(GW - 9, Math.min(GW - 1, f));
      }
      face[r] = f;
    }
    const land = face[0];
    const coreC = land - 5;
    const coreR = SKY - 2;
    const cave = [idx(coreC + 1, SKY)];
    for (let r = SKY + 1; r <= SKY + 2; r++) for (let c = coreC - 1; c <= coreC + 3; c++) cave.push(idx(c, r));
    const keep = new Set();
    for (const i of cave) {
      const c = i % GW;
      const r = (i / GW) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) keep.add(idx(c + dc, r + dr));
    }
    const vein = new Uint8Array(GW * GH);
    const isRock = (c, r) => r >= SKY && r < GH && c >= 0 && c < face[r - SKY];
    const blobs = (kind, n, rMin, size) => {
      for (let k = 0; k < n; k++) {
        let r = rMin + Math.floor(rng() * (GH - rMin));
        let c = Math.floor(rng() * Math.max(1, face[r - SKY] - 1));
        const len = size[0] + Math.floor(rng() * (size[1] - size[0] + 1));
        for (let j = 0; j < len; j++) {
          if (isRock(c, r) && !keep.has(idx(c, r))) vein[idx(c, r)] = kind;
          const d = Math.floor(rng() * 4);
          c += d === 0 ? 1 : d === 1 ? -1 : 0;
          r += d === 2 ? 1 : d === 3 ? -1 : 0;
          r = Math.max(SKY + 1, Math.min(GH - 1, r));
          c = Math.max(0, c);
        }
      }
    };
    blobs(1, 9, SKY + 2, [3, 5]);
    blobs(2, 4, SKY + 9, [2, 3]);
    return { face, land, coreC, coreR, cave, vein };
  }

  // ================================================================ fortress
  function makeFortress(side, T, opts) {
    const F = {
      side,
      face: T.face,
      landEdge: T.land,
      kind: new Uint8Array(GW * GH),
      rockHp: new Float32Array(GW * GH),
      vein: T.vein.slice(),
      mark: new Uint8Array(GW * GH),
      marks: [], // marked cells in the order they were marked
      plans: [], // the player's blueprints: { type, c, r, cells, status }
      digP: new Float32Array(GW * GH),
      roomAt: new Int32Array(GW * GH),
      rooms: [],
      byId: new Map(),
      nextId: 1,
      coreId: 0,
      stock: { ...START },
      cap: { ...BASE_CAP },
      crew: START_CREW,
      housing: 0,
      idle: 0,
      diggers: 1,
      power: { supply: 0, demand: 0, ratio: 1 },
      prod: {},
      use: {},
      starving: false,
      starveT: 0,
      arriveT: 0,
      net: new Uint8Array(GW * GH),
      netDirty: true,
      ver: 1, // bumped whenever cells or rooms change, so the renderer can rebake
      income: opts.income || 1,
      aimMul: opts.aim || 1,
      autoTgt: 0,
      autoT: 0,
      ai: null,
      stats: { built: 0, dug: 0, shots: 0, hits: 0, dealt: 0, lost: 0, intercepts: 0, hauls: 0 },
    };
    for (let r = 0; r < GH; r++) {
      for (let c = 0; c < GW; c++) {
        const i = idx(c, r);
        if (r < SKY) F.kind[i] = c < F.landEdge ? AIR : VOID;
        else F.kind[i] = c < F.face[r - SKY] ? STONE : VOID;
        if (F.kind[i] === STONE) F.rockHp[i] = F.vein[i] ? VEIN_HP : ROCK_HP;
        else F.vein[i] = 0;
      }
    }
    for (const i of T.cave) {
      F.kind[i] = OPEN;
      F.vein[i] = 0;
    }
    const core = addRoom(F, 'core', T.coreC, T.coreR, 0);
    F.coreId = core.id;
    return F;
  }

  function kAt(F, c, r) {
    if (r < 0) return c < F.landEdge ? AIR : VOID;
    if (c < 0) return r < SKY ? AIR : BED;
    if (c >= GW) return VOID;
    if (r >= GH) return c < F.face[ROCK - 1] ? BED : VOID;
    return F.kind[idx(c, r)];
  }
  const inGrid = (c, r) => c >= 0 && r >= 0 && c < GW && r < GH;
  const roomOn = (F, c, r) => (inGrid(c, r) ? F.roomAt[idx(c, r)] : 0);
  function solidAt(F, c, r) {
    const k = kAt(F, c, r);
    return k === STONE || k === BED || roomOn(F, c, r) > 0;
  }
  const isAir = (F, c, r) => {
    const k = kAt(F, c, r);
    return (k === AIR || k === VOID) && !roomOn(F, c, r);
  };

  function addRoom(F, type, c, r, buildT) {
    const s = ROOMS[type];
    const room = {
      id: F.nextId++,
      type,
      c,
      r,
      w: s.w,
      h: s.h,
      hp: s.hp,
      enabled: true,
      build: buildT,
      timer: 0,
      target: null,
      staffed: false,
      eff: 0,
      status: '',
      salvo: 0,
      snag: 0,
      snagT: 0,
      aimX: 0,
      aimY: 0,
      fired: -9,
    };
    F.rooms.push(room);
    F.byId.set(room.id, room);
    for (let y = r; y < r + s.h; y++) for (let x = c; x < c + s.w; x++) F.roomAt[idx(x, y)] = room.id;
    F.rooms.sort((a, b) => PRI[a.type] - PRI[b.type] || a.id - b.id);
    F.netDirty = true;
    F.ver++;
    return room;
  }

  function removeRoom(F, room) {
    const s = ROOMS[room.type];
    for (let y = room.r; y < room.r + s.h; y++) for (let x = room.c; x < room.c + s.w; x++) F.roomAt[idx(x, y)] = 0;
    F.rooms.splice(F.rooms.indexOf(room), 1);
    F.byId.delete(room.id);
    F.netDirty = true;
    F.ver++;
  }

  /** Cells joined to the core through dug-out rock and rooms. */
  function network(F) {
    if (!F.netDirty) return F.net;
    const net = F.net;
    net.fill(0);
    const core = F.byId.get(F.coreId);
    if (core) {
      const q = [];
      for (let y = core.r; y < core.r + 2; y++) for (let x = core.c; x < core.c + 2; x++) {
        net[idx(x, y)] = 1;
        q.push(idx(x, y));
      }
      while (q.length) {
        const i = q.pop();
        const c = i % GW;
        const r = (i / GW) | 0;
        for (const [dc, dr] of DIRS) {
          const x = c + dc;
          const y = r + dr;
          if (!inGrid(x, y)) continue;
          const j = idx(x, y);
          if (net[j] || !(F.kind[j] === OPEN || F.roomAt[j])) continue;
          net[j] = 1;
          q.push(j);
        }
      }
    }
    F.netDirty = false;
    return net;
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  /** Cells just outside a footprint, with which side they are on. */
  function around(c, r, w, h) {
    const out = [];
    for (let x = c; x < c + w; x++) {
      out.push([x, r - 1, 'top']);
      out.push([x, r + h, 'bottom']);
    }
    for (let y = r; y < r + h; y++) {
      out.push([c - 1, y, 'in']);
      out.push([c + w, y, 'out']);
    }
    return out;
  }

  /** Can a room of this type go here? { ok, why }. The cost is checked separately (canAfford). */
  function checkPlace(F, type, c, r) {
    const s = ROOMS[type];
    if (!s || type === 'core') return { ok: false, why: 'Can’t build that' };
    if (c < 0 || r < 0 || c + s.w > GW || r + s.h > GH) return { ok: false, why: 'Off the edge of the hold' };
    let airCells = 0;
    for (let y = r; y < r + s.h; y++) {
      for (let x = c; x < c + s.w; x++) {
        const i = idx(x, y);
        if (F.roomAt[i]) return { ok: false, why: 'Something is already there' };
        const k = F.kind[i];
        if (k === STONE) return { ok: false, why: 'Dig the rock out first' };
        if (s.mount === 'inside') {
          if (k === VOID) return { ok: false, why: 'Needs solid ground, not the chasm' };
          if (s.deep && y < SKY) return { ok: false, why: 'Must go underground' };
          if (k === AIR) airCells++;
        }
      }
    }
    if (s.mount === 'inside' && airCells) {
      for (let x = c; x < c + s.w; x++) {
        if (kAt(F, x, r + s.h - 1) === AIR && !solidAt(F, x, r + s.h)) return { ok: false, why: 'Needs solid ground underneath' };
      }
    }
    const ring = around(c, r, s.w, s.h);
    if (s.mount === 'face' && !ring.some(([x, y, side]) => side === 'out' && isAir(F, x, y))) return { ok: false, why: 'Needs open air on the chasm side' };
    // A tunnel mouth counts as an anchor too: guns sit at the end of the passage that serves them.
    if ((s.mount === 'face' || s.mount === 'clad') && !ring.some(([x, y]) => solidAt(F, x, y) || kAt(F, x, y) === OPEN)) return { ok: false, why: 'Must be fixed to rock or a room' };
    const net = network(F);
    if (!ring.some(([x, y]) => inGrid(x, y) && net[idx(x, y)])) return { ok: false, why: 'Must join your hold: dig a tunnel to it, or build next to a room' };
    if (s.mount === 'clad' || s.mount === 'inside') {
      // Don't wall in a gun, condenser or grapple that needs to see the chasm.
      for (const [x, y, side] of ring) {
        if (side !== 'in') continue;
        const other = F.byId.get(roomOn(F, x, y));
        if (other && ROOMS[other.type].mount === 'face' && other.c + other.w === c && exposedCount(F, other) <= countRowsBlocked(other, r, s.h)) return { ok: false, why: `That would block the ${ROOMS[other.type].name.toLowerCase()}` };
      }
    }
    return { ok: true, why: '' };
  }
  function exposedCount(F, room) {
    let n = 0;
    for (let y = room.r; y < room.r + room.h; y++) if (isAir(F, room.c + room.w, y)) n++;
    return n;
  }
  function countRowsBlocked(room, r, h) {
    let n = 0;
    for (let y = room.r; y < room.r + room.h; y++) if (y >= r && y < r + h) n++;
    return n;
  }
  /** A face room works only while it can see the chasm. */
  function canSee(F, room) {
    return exposedCount(F, room) > 0;
  }

  function canAfford(F, type) {
    const cost = ROOMS[type].cost;
    for (const k in cost) if ((F.stock[k] || 0) < cost[k]) return false;
    return true;
  }
  function pay(F, cost, mul = 1) {
    for (const k in cost) F.stock[k] -= cost[k] * mul;
  }

  function build(M, F, type, c, r) {
    const chk = checkPlace(F, type, c, r);
    if (!chk.ok) return chk;
    if (!canAfford(F, type)) return { ok: false, why: `Not enough ${missingRes(F, type)}` };
    pay(F, ROOMS[type].cost);
    const room = addRoom(F, type, c, r, buildTime(ROOMS[type]));
    F.stats.built++;
    clearMarksUnder(F, room);
    return { ok: true, room };
  }
  function missingRes(F, type) {
    const cost = ROOMS[type].cost;
    for (const k in cost) if ((F.stock[k] || 0) < cost[k]) return k;
    return '';
  }
  function clearMarksUnder(F, room) {
    for (let y = room.r; y < room.r + room.h; y++) for (let x = room.c; x < room.c + room.w; x++) F.mark[idx(x, y)] = 0;
  }

  /** Take a room down. Half the cost back, or all of it if it was still being built. */
  function demolish(M, F, room) {
    if (!room || room.type === 'core') return false;
    pay(F, ROOMS[room.type].cost, room.build > 0 ? -1 : -0.5);
    for (const k of RES) F.stock[k] = Math.min(F.stock[k], F.cap[k]);
    removeRoom(F, room);
    return true;
  }

  // ================================================================ digging
  function setMark(F, c, r, on) {
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    if (F.kind[i] !== STONE || F.roomAt[i]) return false;
    if (on && !F.mark[i]) {
      F.mark[i] = 1;
      F.marks.push(i);
      return true;
    }
    if (!on && F.mark[i]) {
      F.mark[i] = 0;
      F.digP[i] = 0;
      return true;
    }
    return false;
  }
  function diggable(F, i) {
    const c = i % GW;
    const r = (i / GW) | 0;
    const net = network(F);
    for (const [dc, dr] of DIRS) {
      const x = c + dc;
      const y = r + dr;
      if (inGrid(x, y) && net[idx(x, y)]) return true;
    }
    return false;
  }
  function dig(M, F, dt) {
    F.marks = F.marks.filter((i) => F.mark[i] && F.kind[i] === STONE);
    F.diggers = F.idle + 1; // the core's drone digs too
    let left = F.diggers;
    const done = [];
    for (const i of F.marks) {
      if (!left) break;
      if (!diggable(F, i)) continue;
      left--;
      F.digP[i] += (dt * F.income * (F.starving ? 0.5 : 1)) / DIG_TIME;
      if (F.digP[i] >= 1) done.push(i);
    }
    for (const i of done) {
      const v = F.vein[i];
      F.kind[i] = OPEN;
      F.mark[i] = 0;
      F.digP[i] = 0;
      F.vein[i] = 0;
      F.rockHp[i] = 0;
      F.netDirty = true;
      F.ver++;
      F.stats.dug++;
      const ore = (v === 1 ? 6 : 1) * F.income;
      F.stock.ore = Math.min(F.cap.ore, F.stock.ore + ore);
      if (v === 2) F.stock.crystal = Math.min(F.cap.crystal, F.stock.crystal + 2);
      M.events.push({ t: 'dug', side: F.side, c: i % GW, r: (i / GW) | 0, vein: v });
    }
  }

  // ================================================================ blueprints
  const PLAN_DIG = 14; // most rock a blueprint will dig for itself
  /** Rock to dig so a room fits at c,r and joins the hold: its own cells plus the shortest tunnel. null if out of reach. */
  function planCells(F, type, c, r, field) {
    const s = ROOMS[type];
    if (!s || c < 0 || r < 0 || c + s.w > GW || r + s.h > GH) return null;
    field = field || digField(F);
    const cells = [];
    const foot = [];
    for (let y = r; y < r + s.h; y++) for (let x = c; x < c + s.w; x++) {
      foot.push(idx(x, y));
      if (F.kind[idx(x, y)] === STONE) cells.push(idx(x, y));
    }
    const ring = around(c, r, s.w, s.h);
    if (ring.some(([x, y]) => inGrid(x, y) && field.net[idx(x, y)])) return cells;
    let best = -1;
    let bd = Infinity;
    for (const i of foot) {
      if (field.dist[i] < 0) continue;
      const v = field.dist[i] - (F.kind[i] === STONE ? 1 : 0);
      if (v < bd) {
        bd = v;
        best = i;
      }
    }
    for (const [x, y] of ring) {
      if (!inGrid(x, y)) continue;
      const i = idx(x, y);
      if (F.kind[i] === VOID || F.kind[i] === AIR || F.roomAt[i] || field.dist[i] < 0) continue;
      if (field.dist[i] < bd) {
        bd = field.dist[i];
        best = i;
      }
    }
    if (best < 0) return null;
    for (let i = best; i >= 0; i = field.par[i]) if (F.kind[i] === STONE && !cells.includes(i)) cells.push(i);
    return cells;
  }
  function planOverlaps(F, type, c, r) {
    const s = ROOMS[type];
    return F.plans.some((p) => {
      const o = ROOMS[p.type];
      return c < p.c + o.w && p.c < c + s.w && r < p.r + o.h && p.r < r + s.h;
    });
  }
  /**
   * Can a room go here once some rock is dug? { ok, why, cells }: cells is the rock to dig (empty
   * if it fits now). The cost is checked separately.
   */
  function checkPlan(F, type, c, r, field) {
    if (planOverlaps(F, type, c, r)) return { ok: false, why: 'Already planned there', cells: null };
    const now = checkPlace(F, type, c, r);
    if (now.ok) return { ok: true, why: '', cells: [] };
    if (now.why !== 'Dig the rock out first' && !now.why.startsWith('Must join')) return { ok: false, why: now.why, cells: null };
    const cells = planCells(F, type, c, r, field);
    if (!cells || !cells.length) return { ok: false, why: now.why, cells: null };
    if (cells.length > PLAN_DIG) return { ok: false, why: 'Too far from your hold: dig a tunnel closer first', cells: null };
    const was = cells.map((i) => F.kind[i]);
    for (const i of cells) F.kind[i] = OPEN;
    F.netDirty = true;
    const chk = checkPlace(F, type, c, r);
    cells.forEach((i, k) => (F.kind[i] = was[k]));
    F.netDirty = true;
    return chk.ok ? { ok: true, why: '', cells } : { ok: false, why: chk.why, cells: null };
  }
  /**
   * Build now if it fits and is paid for; otherwise leave a blueprint that digs its own way in and
   * builds once the rock is gone and the alloy is there. { ok, why, room?, plan? }
   */
  function placePlan(M, F, type, c, r) {
    const chk = checkPlan(F, type, c, r);
    if (!chk.ok) return chk;
    if (!chk.cells.length && canAfford(F, type)) return build(M, F, type, c, r);
    const plan = { type, c, r, cells: chk.cells, status: chk.cells.length ? 'digging' : 'waiting' };
    F.plans.push(plan);
    for (const i of plan.cells) setMark(F, i % GW, (i / GW) | 0, true);
    return { ok: true, plan };
  }
  function cancelPlan(F, plan) {
    const k = F.plans.indexOf(plan);
    if (k < 0) return false;
    F.plans.splice(k, 1);
    for (const i of plan.cells) if (!F.plans.some((p) => p.cells.includes(i))) setMark(F, i % GW, (i / GW) | 0, false);
    return true;
  }
  function plans(M, F) {
    for (let k = 0; k < F.plans.length; k++) {
      const p = F.plans[k];
      let left = 0;
      for (const i of p.cells) {
        if (F.kind[i] !== STONE) continue;
        left++;
        if (!F.mark[i]) setMark(F, i % GW, (i / GW) | 0, true);
      }
      if (left) {
        p.status = 'digging';
        continue;
      }
      const chk = checkPlace(F, p.type, p.c, p.r);
      if (!chk.ok) {
        F.plans.splice(k--, 1);
        M.events.push({ t: 'planFailed', side: F.side, type: p.type, why: chk.why });
        continue;
      }
      if (!canAfford(F, p.type)) {
        p.status = 'waiting';
        continue;
      }
      F.plans.splice(k--, 1);
      const res = build(M, F, p.type, p.c, p.r);
      if (res.ok) M.events.push({ t: 'planBuilt', side: F.side, id: res.room.id, type: p.type });
    }
  }

  // ================================================================ economy
  function econ(M, F, dt) {
    const inc = F.income;
    for (const k of RES) {
      F.prod[k] = 0;
      F.use[k] = 0;
    }
    // Construction, housing and storage
    let housing = 0;
    const cap = { ...BASE_CAP };
    for (const room of F.rooms) {
      if (room.build > 0) {
        room.build = Math.max(0, room.build - dt);
        if (room.build === 0) M.events.push({ t: 'built', side: F.side, id: room.id, type: room.type });
        continue;
      }
      const s = ROOMS[room.type];
      if (s.house) housing += s.house;
      if (s.store) for (const k of RES) cap[k] += DEPOT_CAP[k];
    }
    F.housing = housing;
    F.cap = cap;
    // Crew go to rooms in priority order; whoever is left over digs.
    let free = F.crew;
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      room.staffed = false;
      if (room.build > 0 || !room.enabled) continue;
      if (!s.crew) room.staffed = true;
      else if (free >= s.crew) {
        free -= s.crew;
        room.staffed = true;
      }
    }
    F.idle = free;
    // Power
    let supply = 0;
    let demand = 0;
    for (const room of F.rooms) {
      if (!room.staffed) continue;
      const s = ROOMS[room.type];
      if (s.gen) supply += s.gen + (s.genDepth ? s.genDepth * Math.max(0, room.r - SKY + 0.5) : 0);
      demand += s.power;
    }
    F.power.supply = supply;
    F.power.demand = demand;
    F.power.ratio = demand > 0 ? Math.min(1, supply / demand) : 1;
    const starve = F.starving ? 0.5 : 1;
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      room.eff = room.staffed ? (s.power ? F.power.ratio : 1) * starve : 0;
    }
    // Production
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (!s.out || room.eff <= 0) continue;
      if (s.mount === 'face' && !canSee(F, room)) continue;
      let frac = room.eff;
      if (s.in) for (const k in s.in) frac = Math.min(frac, F.stock[k] / (s.in[k] * dt));
      let mul = 1;
      if (s.vein) mul += s.vein / s.out.ore * veinsTouching(F, room);
      for (const k in s.out) {
        const room_ = F.cap[k] - F.stock[k];
        frac = Math.min(frac, room_ / (s.out[k] * mul * inc * dt));
      }
      frac = Math.max(0, frac);
      if (s.in) for (const k in s.in) {
        F.stock[k] -= s.in[k] * frac * dt;
        F.use[k] += s.in[k] * frac;
      }
      for (const k in s.out) {
        const v = s.out[k] * mul * inc * frac;
        F.stock[k] += v * dt;
        F.prod[k] += v;
      }
    }
    // Grapples
    for (const room of F.rooms) {
      if (room.type !== 'grapple') continue;
      if (room.eff <= 0 || !canSee(F, room)) continue;
      if (room.snag) {
        room.snagT += dt * room.eff;
        if (room.snagT >= SNAG_TIME) finishSnag(M, F, room);
        continue;
      }
      room.timer += dt * room.eff;
      if (room.timer >= ROOMS.grapple.haul) {
        room.timer = 0;
        const got = { ore: Math.round((3 + rand(M) * 4) * inc) };
        if (rand(M) < 0.18) got.alloy = Math.round((3 + rand(M) * 4) * inc);
        if (rand(M) < 0.05) got.crystal = 1;
        gain(F, got);
        F.stats.hauls++;
        M.events.push({ t: 'haul', side: F.side, id: room.id, got });
      }
    }
    // Repairs
    for (const room of F.rooms) {
      if (room.type !== 'repair' || room.eff <= 0) continue;
      let worst = null;
      for (const o of F.rooms) {
        if (o.build > 0) continue;
        const k = o.hp / ROOMS[o.type].hp;
        if (k < 0.999 && (!worst || k < worst.k)) worst = { o, k };
      }
      if (!worst) continue;
      const want = Math.min(ROOMS.repair.repair * room.eff * dt, ROOMS[worst.o.type].hp - worst.o.hp);
      const cost = want * 0.03;
      const k = F.stock.alloy >= cost ? 1 : F.stock.alloy / cost;
      worst.o.hp += want * k;
      F.stock.alloy -= cost * k;
      F.use.alloy += (cost * k) / dt;
      room.mending = worst.o.id;
    }
    // Crew upkeep
    F.stock.water -= F.crew * DRINK * dt;
    F.stock.food -= F.crew * EAT * dt;
    F.use.water += F.crew * DRINK;
    F.use.food += F.crew * EAT;
    if (F.stock.water <= 0 || F.stock.food <= 0) {
      F.stock.water = Math.max(0, F.stock.water);
      F.stock.food = Math.max(0, F.stock.food);
      if (!F.starving) M.events.push({ t: 'starving', side: F.side });
      F.starving = true;
      F.starveT += dt;
      if (F.starveT >= STARVE_LOSS && F.crew > 1) {
        F.starveT = 0;
        F.crew--;
        M.events.push({ t: 'crewLeft', side: F.side });
      }
    } else {
      F.starving = false;
      F.starveT = 0;
    }
    if (F.crew < F.housing && !F.starving && F.stock.water > 2 && F.stock.food > 2) {
      F.arriveT += dt * inc;
      if (F.arriveT >= ARRIVE) {
        F.arriveT = 0;
        F.crew++;
        M.events.push({ t: 'arrive', side: F.side });
      }
    }
    for (const k of RES) F.stock[k] = Math.max(0, Math.min(F.cap[k], F.stock[k]));
    dig(M, F, dt);
    if (F.plans.length) plans(M, F);
  }
  function gain(F, got) {
    for (const k in got) F.stock[k] = Math.min(F.cap[k], F.stock[k] + got[k]);
  }
  function veinsTouching(F, room) {
    let n = 0;
    for (const [x, y] of around(room.c, room.r, room.w, room.h)) if (inGrid(x, y) && F.kind[idx(x, y)] === STONE && F.vein[idx(x, y)] === 1) n++;
    return n;
  }

  // ================================================================ salvage glints in the chasm
  function spawnGlint(M, side) {
    const F = M.sides[side];
    const row = SKY + 3 + Math.floor(rand(M) * (ROCK - 6));
    const faceX = side === 0 ? F.face[row - SKY] * C : WORLD_W - F.face[row - SKY] * C;
    const off = 70 + rand(M) * 130;
    const g = { id: M.nextGlint++, side, x: faceX + (side === 0 ? off : -off), y: row * C + rand(M) * C, life: 30, snag: 0 };
    M.glints.push(g);
    M.events.push({ t: 'glint', side, id: g.id });
    if (F.ai) F.ai.glint = { id: g.id, at: M.time + 3 + rand(M) * 6 };
  }
  /** Send a grapple after a glint. Returns '' or why not. */
  function snagGlint(M, side, glintId) {
    const g = M.glints.find((x) => x.id === glintId && x.side === side);
    if (!g || g.snag) return 'Gone';
    const F = M.sides[side];
    let best = null;
    for (const room of F.rooms) {
      if (room.type !== 'grapple' || room.build > 0 || room.snag || room.eff <= 0 || !canSee(F, room)) continue;
      const p = roomCentre(F, room);
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (!best || d < best.d) best = { room, d };
    }
    if (!best) return F.rooms.some((r) => r.type === 'grapple') ? 'Every grapple is busy or idle for want of crew or power' : 'Build a Grapple Arm on the cliff face first';
    best.room.snag = g.id;
    best.room.snagT = 0;
    g.snag = best.room.id;
    return '';
  }
  function finishSnag(M, F, room) {
    const g = M.glints.find((x) => x.id === room.snag);
    room.snag = 0;
    room.snagT = 0;
    if (!g) return;
    M.glints.splice(M.glints.indexOf(g), 1);
    const got = { alloy: Math.round((25 + rand(M) * 15) * F.income), crystal: 2 + Math.floor(rand(M) * 3) };
    gain(F, got);
    M.events.push({ t: 'salvage', side: F.side, id: room.id, got });
  }
  function glints(M, dt) {
    for (let s = 0; s < 2; s++) {
      M.glintT[s] -= dt;
      if (M.glintT[s] <= 0) {
        M.glintT[s] = 60 + rand(M) * 50;
        spawnGlint(M, s);
      }
    }
    for (let i = M.glints.length - 1; i >= 0; i--) {
      const g = M.glints[i];
      g.y -= 8 * dt;
      if (g.snag) {
        const room = M.sides[g.side].byId.get(g.snag);
        if (!room || room.snag !== g.id) g.snag = 0;
        else continue;
      }
      g.life -= dt;
      if (g.life <= 0) M.glints.splice(i, 1);
    }
  }

  // ================================================================ geometry
  /** World x of the left edge of a cell. */
  function cellX(F, c) {
    return F.side === 0 ? c * C : WORLD_W - (c + 1) * C;
  }
  function roomRect(F, room) {
    const x = F.side === 0 ? room.c * C : WORLD_W - (room.c + room.w) * C;
    return { x, y: room.r * C, w: room.w * C, h: room.h * C };
  }
  function roomCentre(F, room) {
    const b = roomRect(F, room);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  function cellAt(F, x, y) {
    const r = Math.floor(y / C);
    const c = F.side === 0 ? Math.floor(x / C) : Math.floor((WORLD_W - x) / C);
    return { c, r };
  }
  function muzzle(F, room) {
    const x = F.side === 0 ? (room.c + room.w) * C : WORLD_W - (room.c + room.w) * C;
    return { x, y: (room.r + room.h / 2) * C };
  }

  // ================================================================ combat
  const TARGET_WEIGHT = { lance: 14, howitzer: 12, missile: 11, autocannon: 8, flak: 7, core: 6, condenser: 4, grapple: 3, plate: 1 };
  function exposedRoom(F, room) {
    for (const [x, y] of around(room.c, room.r, room.w, room.h)) if (isAir(F, x, y)) return true;
    return false;
  }
  function pickAuto(M, F) {
    const foe = M.sides[1 - F.side];
    const jitter = F.ai ? F.ai.jitter : 0;
    let best = null;
    for (const room of foe.rooms) {
      let w = TARGET_WEIGHT[room.type] || 3;
      if (room.type === 'core' && room.hp < ROOMS.core.hp * 0.4) w = 13;
      if (!exposedRoom(foe, room)) w *= 0.3;
      w += (1 - room.hp / ROOMS[room.type].hp) * 2 + rand(M) * jitter;
      if (!best || w > best.w) best = { room, w };
    }
    return best ? best.room.id : 0;
  }
  function resolveTarget(M, F, room) {
    const foe = M.sides[1 - F.side];
    const t = room.target;
    if (t) {
      if (t.room) {
        const o = foe.byId.get(t.room);
        if (o) return roomCentre(foe, o);
        room.target = null;
      } else if (inGrid(t.c, t.r) && solidAt(foe, t.c, t.r)) {
        return { x: cellX(foe, t.c) + C / 2, y: t.r * C + C / 2 };
      } else room.target = null;
    }
    if (!foe.byId.get(F.autoTgt) || M.time >= F.autoT) {
      F.autoTgt = pickAuto(M, F);
      F.autoT = M.time + 4;
    }
    const o = foe.byId.get(F.autoTgt);
    return o ? roomCentre(foe, o) : null;
  }

  function weapons(M, F, dt) {
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (s.cat !== 'weapons') continue;
      if (room.build > 0) {
        room.status = 'building';
        continue;
      }
      if (!room.enabled) {
        room.status = 'off';
        continue;
      }
      if (!room.staffed) {
        room.status = 'no crew';
        continue;
      }
      if (!canSee(F, room)) {
        room.status = 'blocked';
        continue;
      }
      const tgt = resolveTarget(M, F, room);
      if (!tgt) {
        room.status = 'no target';
        continue;
      }
      room.aimX = tgt.x;
      room.aimY = tgt.y;
      room.timer = Math.min(s.reload, room.timer + dt * room.eff);
      if (M.ceasefire > 0) {
        room.status = 'ceasefire';
        continue;
      }
      if (room.salvo > 0) {
        room.salvoT -= dt;
        if (room.salvoT <= 0) {
          if (!takeAmmo(F, s)) room.salvo = 0;
          else {
            fire(M, F, room, s, tgt);
            room.salvo--;
            room.salvoT = 0.3;
          }
        }
        room.status = 'firing';
        continue;
      }
      if (room.eff <= 0) {
        room.status = 'no power';
        continue;
      }
      if (room.timer < s.reload) {
        room.status = s.shot === 'beam' ? 'charging' : 'reloading';
        continue;
      }
      if (!takeAmmo(F, s)) {
        room.status = 'no ammo';
        continue;
      }
      room.timer = 0;
      room.status = 'firing';
      fire(M, F, room, s, tgt);
      if (s.salvo) {
        room.salvo = s.salvo - 1;
        room.salvoT = 0.3;
      }
    }
  }
  function takeAmmo(F, s) {
    if (!s.ammo) return true;
    for (const k in s.ammo) if (F.stock[k] < s.ammo[k]) return false;
    for (const k in s.ammo) F.stock[k] -= s.ammo[k];
    return true;
  }
  function fire(M, F, room, s, tgt) {
    const m = muzzle(F, room);
    const dist = Math.hypot(tgt.x - m.x, tgt.y - m.y);
    const sigma = s.spread * dist * F.aimMul;
    const tx = tgt.x + gauss(M) * sigma;
    const ty = tgt.y + gauss(M) * sigma * 0.7;
    room.fired = M.time;
    F.stats.shots++;
    M.events.push({ t: 'fire', side: F.side, id: room.id, kind: s.shot, x: m.x, y: m.y });
    const foe = M.sides[1 - F.side];
    if (s.shot === 'beam') {
      beam(M, F, foe, m, { x: tx, y: ty }, s);
      return;
    }
    const p = { id: M.nextShot++, side: F.side, kind: s.shot, x: m.x, y: m.y, tx, ty, dmg: s.dmg, splash: s.splash || 0, pen: s.pen || 1, t: 0 };
    if (s.shot === 'missile') {
      const dir = F.side === 0 ? 1 : -1;
      p.vx = dir * 160;
      p.vy = -300;
      p.speed = s.speed;
      p.life = dist / s.speed + 8;
    } else {
      const T = dist / s.speed;
      p.vx = (tx - m.x) / T;
      p.vy = (ty - m.y) / T - 0.5 * GRAV * T;
      p.life = T * 2 + 4;
    }
    M.shots.push(p);
  }
  function beam(M, F, foe, from, to, s) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    let hits = 0;
    let last = null;
    let end = { x: from.x + ux * (len + 400), y: from.y + uy * (len + 400) };
    for (let d = 0; d < len + 400; d += 8) {
      const x = from.x + ux * d;
      const y = from.y + uy * d;
      const { c, r } = cellAt(foe, x, y);
      if (!inGrid(c, r)) {
        if ((c < 0 && r >= SKY) || (r >= GH && c < foe.face[ROCK - 1])) {
          end = { x, y };
          break;
        }
        continue;
      }
      const key = idx(c, r);
      if (key === last || !solidAt(foe, c, r)) continue;
      last = key;
      damageCell(M, F, foe, c, r, s.dmg * Math.pow(0.7, hits));
      hits++;
      if (hits >= s.pen) {
        end = { x, y };
        break;
      }
    }
    M.beams.push({ side: F.side, x1: from.x, y1: from.y, x2: end.x, y2: end.y, t: 0.5 });
    if (hits) F.stats.hits++;
  }

  /** Damage one cell of fortress `foe`. Returns true if something was there. */
  function damageCell(M, F, foe, c, r, dmg) {
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    const rid = foe.roomAt[i];
    if (rid) {
      const room = foe.byId.get(rid);
      room.hp -= dmg;
      F.stats.dealt += dmg;
      room.hit = M.time;
      if (room.hp <= 0) destroyRoom(M, foe, room);
      return true;
    }
    if (foe.kind[i] === STONE) {
      foe.rockHp[i] -= dmg;
      if (foe.rockHp[i] <= 0) {
        foe.kind[i] = OPEN;
        foe.rockHp[i] = 0;
        foe.vein[i] = 0;
        foe.mark[i] = 0;
        foe.digP[i] = 0;
        foe.netDirty = true;
        foe.ver++;
        M.events.push({ t: 'rock', side: foe.side, c, r });
      }
      return true;
    }
    return false;
  }
  function destroyRoom(M, F, room) {
    const s = ROOMS[room.type];
    if (room.staffed && s.crew) F.crew = Math.max(0, F.crew - s.crew);
    removeRoom(F, room);
    F.stats.lost++;
    M.events.push({ t: 'destroyed', side: F.side, type: room.type, id: room.id, rect: roomRect(F, room) });
    if (room.type === 'core' && !M.over) {
      M.over = true;
      M.winner = 1 - F.side;
      M.events.push({ t: 'over', winner: M.winner });
    }
  }

  function hitTest(foe, x, y) {
    const { c, r } = cellAt(foe, x, y);
    if (r < 0) return null;
    if (c < 0) return r >= SKY ? { bed: true } : null;
    if (c >= GW) return null;
    if (r >= GH) return c < foe.face[ROCK - 1] ? { bed: true } : null;
    return solidAt(foe, c, r) ? { c, r } : null;
  }
  function shots(M, dt) {
    for (let i = M.shots.length - 1; i >= 0; i--) {
      const p = M.shots[i];
      const foe = M.sides[1 - p.side];
      p.t += dt;
      let gone = false;
      for (let k = 0; k < 2 && !gone; k++) {
        const h = dt / 2;
        if (p.kind === 'missile') steer(p, h);
        else p.vy += GRAV * h;
        p.x += p.vx * h;
        p.y += p.vy * h;
        const hit = hitTest(foe, p.x, p.y);
        if (hit) {
          impact(M, p, foe, hit);
          gone = true;
        }
      }
      if (!gone && (p.y > BOTTOM_Y + 900 || p.t > p.life)) {
        M.events.push({ t: 'lost', side: p.side, x: p.x, y: p.y });
        gone = true;
      }
      if (gone) M.shots.splice(i, 1);
    }
  }
  function steer(p, h) {
    if (p.t < 0.7) {
      p.vy -= 60 * h;
      return;
    }
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const want = Math.atan2(dy, dx);
    const cur = Math.atan2(p.vy, p.vx);
    let d = want - cur;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const turn = Math.max(-2.4 * h, Math.min(2.4 * h, d));
    const sp = Math.min(p.speed, Math.hypot(p.vx, p.vy) + 260 * h);
    p.vx = Math.cos(cur + turn) * sp;
    p.vy = Math.sin(cur + turn) * sp;
  }
  function impact(M, p, foe, hit) {
    const F = M.sides[p.side];
    M.events.push({ t: 'hit', side: foe.side, x: p.x, y: p.y, kind: p.kind, bed: !!hit.bed });
    if (hit.bed) return;
    F.stats.hits++;
    damageCell(M, F, foe, hit.c, hit.r, p.dmg);
    if (p.splash) {
      const seen = new Set([foe.roomAt[idx(hit.c, hit.r)]]);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const x = hit.c + dc;
          const y = hit.r + dr;
          const rid = roomOn(foe, x, y);
          if (rid && seen.has(rid)) continue;
          if (rid) seen.add(rid);
          damageCell(M, F, foe, x, y, p.dmg * p.splash * (dc && dr ? 0.6 : 1));
        }
      }
    }
    if (p.pen > 1) {
      // Punch on through the next cells along the line of flight.
      const sp = Math.hypot(p.vx, p.vy) || 1;
      let last = idx(hit.c, hit.r);
      let n = 1;
      for (let d = 8; d < C * 3 && n < p.pen; d += 8) {
        const x = p.x + (p.vx / sp) * d;
        const y = p.y + (p.vy / sp) * d;
        const { c, r } = cellAt(foe, x, y);
        if (!inGrid(c, r) || idx(c, r) === last) continue;
        last = idx(c, r);
        if (damageCell(M, F, foe, c, r, p.dmg * Math.pow(0.6, n))) n++;
      }
    }
  }

  function flak(M, F, dt) {
    for (const room of F.rooms) {
      if (room.type !== 'flak') continue;
      if (room.eff <= 0 || !canSee(F, room)) {
        room.status = room.build > 0 ? 'building' : room.staffed ? 'blocked' : 'no crew';
        continue;
      }
      room.status = 'watching';
      room.timer -= dt * room.eff;
      if (room.timer > 0) continue;
      const m = muzzle(F, room);
      let best = null;
      for (const p of M.shots) {
        if (p.side === F.side) continue;
        const d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d < ROOMS.flak.range && (!best || d < best.d)) best = { p, d };
      }
      if (!best) continue;
      room.timer = ROOMS.flak.cool;
      room.fired = M.time;
      const chance = best.p.kind === 'missile' ? 0.32 : best.p.kind === 'heavy' ? 0.38 : 0.45;
      const hit = rand(M) < chance;
      M.events.push({ t: 'flak', side: F.side, id: room.id, x1: m.x, y1: m.y, x2: best.p.x, y2: best.p.y, hit });
      if (hit) {
        M.shots.splice(M.shots.indexOf(best.p), 1);
        F.stats.intercepts++;
      }
    }
  }

  // ================================================================ AI
  /** Rock cells to dig, scored, for putting a room of this type somewhere. */
  function digField(F) {
    const net = network(F);
    const dist = new Int16Array(GW * GH).fill(-1);
    const par = new Int32Array(GW * GH).fill(-1);
    const passable = (i) => !F.roomAt[i] && (F.kind[i] === STONE || (F.kind[i] === OPEN && !net[i]));
    const dq = [];
    for (let i = 0; i < GW * GH; i++) {
      if (!passable(i)) continue;
      const c = i % GW;
      const r = (i / GW) | 0;
      if (DIRS.some(([dc, dr]) => inGrid(c + dc, r + dr) && net[idx(c + dc, r + dr)])) {
        dist[i] = F.kind[i] === STONE ? 1 : 0;
        dq.push(i);
      }
    }
    dq.sort((a, b) => dist[a] - dist[b]);
    // Small grid: a plain relaxation pass is quick enough.
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 60) {
      changed = false;
      for (let i = 0; i < GW * GH; i++) {
        if (dist[i] < 0) continue;
        const c = i % GW;
        const r = (i / GW) | 0;
        for (const [dc, dr] of DIRS) {
          const x = c + dc;
          const y = r + dr;
          if (!inGrid(x, y)) continue;
          const j = idx(x, y);
          if (!passable(j)) continue;
          const nd = dist[i] + (F.kind[j] === STONE ? 1 : 0);
          if (dist[j] < 0 || nd < dist[j]) {
            dist[j] = nd;
            par[j] = i;
            changed = true;
          }
        }
      }
    }
    return { dist, par, net };
  }

  function planSpot(F, type, field) {
    const s = ROOMS[type];
    const core = F.byId.get(F.coreId);
    let best = null;
    for (let r = 0; r + s.h <= GH; r++) {
      for (let c = 0; c + s.w <= GW; c++) {
        let rock = 0;
        let bad = false;
        let above = false;
        for (let y = r; y < r + s.h && !bad; y++) {
          for (let x = c; x < c + s.w; x++) {
            const i = idx(x, y);
            const k = F.kind[i];
            if (F.roomAt[i]) bad = true;
            else if (s.mount === 'inside' && (k === VOID || k === AIR || y < SKY)) bad = true;
            if (k === STONE) rock++;
            if (y < SKY) above = true;
          }
        }
        if (bad) continue;
        const ring = around(c, r, s.w, s.h);
        if (s.mount === 'face' && !ring.some(([x, y, side]) => side === 'out' && isAir(F, x, y))) continue;
        if (s.mount === 'face' && !ring.some(([x, y]) => solidAt(F, x, y))) continue;
        // Never box in a face room that is already there.
        if (ring.some(([x, y, side]) => side === 'in' && (() => {
          const o = F.byId.get(roomOn(F, x, y));
          return o && ROOMS[o.type].mount === 'face' && o.c + o.w === c;
        })())) continue;
        let conn = Infinity;
        let via = -1;
        for (let y = r; y < r + s.h; y++) {
          for (let x = c; x < c + s.w; x++) {
            const i = idx(x, y);
            if (field.dist[i] >= 0) {
              const v = field.dist[i] - (F.kind[i] === STONE ? 1 : 0);
              if (v < conn) {
                conn = v;
                via = i;
              }
            }
          }
        }
        for (const [x, y] of ring) {
          if (!inGrid(x, y)) continue;
          const i = idx(x, y);
          if (field.net[i]) {
            conn = 0;
            via = -1;
            break;
          }
          if (field.dist[i] >= 0 && field.dist[i] < conn && F.kind[i] !== VOID && F.kind[i] !== AIR) {
            conn = field.dist[i];
            via = i;
          }
        }
        if (conn === Infinity) continue;
        let score = rock + conn;
        if (s.mount === 'inside') {
          for (let y = r; y < r + s.h; y++) {
            const gap = F.face[y - SKY] - (c + s.w);
            if (gap < 1) score += 12;
            else if (gap < 2) score += 6;
          }
          if (type === 'geo') score -= 0.3 * (r - SKY);
          else score += 0.12 * Math.max(0, r - (SKY + 5));
          if (type === 'mine') score -= 2 * veinsAround(F, c, r, s.w, s.h);
        } else if (s.mount === 'face') {
          if (above) score += s.cat === 'weapons' ? 4 : 1.5;
          score += 0.25 * Math.abs(r - (SKY + 3));
          if (core && s.cat === 'weapons') score += 0.1 * Math.abs(c - core.c);
        }
        if (!best || score < best.score) best = { c, r, score, via };
      }
    }
    if (!best) return null;
    const cells = [];
    for (let y = best.r; y < best.r + s.h; y++) for (let x = best.c; x < best.c + s.w; x++) if (F.kind[idx(x, y)] === STONE) cells.push(idx(x, y));
    for (let i = best.via; i >= 0; i = field.par[i]) if (F.kind[i] === STONE && !cells.includes(i)) cells.push(i);
    return { c: best.c, r: best.r, cells };
  }
  function veinsAround(F, c, r, w, h) {
    let n = 0;
    for (const [x, y] of around(c, r, w, h)) if (inGrid(x, y) && F.vein[idx(x, y)] === 1 && F.kind[idx(x, y)] === STONE) n++;
    return n;
  }
  /** An armour plate beside the core or the guns, never in front of a gun. */
  function planPlate(F, near) {
    const spots = [];
    for (const room of F.rooms) {
      if (near === 'core' ? room.type !== 'core' : ROOMS[room.type].cat !== 'weapons') continue;
      for (const [x, y, side] of around(room.c, room.r, room.w, room.h)) {
        if (side === 'in' || (side === 'out' && near !== 'core') || side === 'bottom') continue;
        spots.push({ c: x, r: y, pref: side === 'top' ? 0 : 1 });
      }
      if (near === 'core') {
        for (let x = room.c; x < room.c + room.w; x++) spots.push({ c: x, r: room.r - 2, pref: 2 });
        spots.push({ c: room.c + room.w, r: room.r - 1, pref: 2 });
        spots.push({ c: room.c + room.w + 1, r: room.r, pref: 3 });
        spots.push({ c: room.c + room.w + 1, r: room.r + 1, pref: 3 });
      }
    }
    spots.sort((a, b) => a.pref - b.pref);
    for (const p of spots) if (checkPlace(F, 'plate', p.c, p.r).ok) return { c: p.c, r: p.r, cells: [] };
    return null;
  }
  function platesNear(F, near) {
    let n = 0;
    for (const room of F.rooms) {
      if (room.type !== 'plate') continue;
      for (const [x, y] of around(room.c, room.r, 1, 1)) {
        const o = F.byId.get(roomOn(F, x, y));
        if (o && (near === 'core' ? o.type === 'core' : ROOMS[o.type].cat === 'weapons')) {
          n++;
          break;
        }
      }
      if (near === 'core') {
        const core = F.byId.get(F.coreId);
        if (core && Math.abs(room.c - core.c - 0.5) <= 2.5 && room.r < core.r + 2 && room.r >= core.r - 2 && !around(room.c, room.r, 1, 1).some(([x, y]) => roomOn(F, x, y) === core.id)) n++;
      }
    }
    return n;
  }

  const AI_SCRIPT = [
    ['foundry', 1], ['mine', 1], ['condenser', 1], ['grapple', 1], ['foundry', 2], ['shellworks', 1], ['autocannon', 1], ['mine', 2],
    ['autocannon', 2], ['plateCore', 2], ['howitzer', 1], ['flak', 1], ['depot', 1], ['foundry', 3], ['autocannon', 3], ['repair', 1], ['plateCore', 4],
    ['howitzer', 2], ['grapple', 2], ['plateGuns', 2], ['missilefab', 1], ['missile', 1], ['shellworks', 2],
    ['howitzer', 3], ['flak', 2], ['plateCore', 6], ['missile', 2], ['lance', 1], ['mine', 3], ['howitzer', 4], ['plateGuns', 4],
    ['flak', 3], ['missile', 3], ['repair', 2], ['lance', 2], ['howitzer', 5], ['autocannon', 5],
  ];
  const CAPACITY = (F) => {
    const n = {};
    for (const room of F.rooms) n[room.type] = (n[room.type] || 0) + 1;
    return n;
  };

  function aiWant(M, F) {
    F.ai.threatNow = false;
    const n = CAPACITY(F);
    const cnt = (t) => n[t] || 0;
    const s = F.stock;
    const inc = F.income;
    if (!cnt('foundry')) return crewFor(F, 'foundry'); // alloy builds everything: never be without it
    if (!cnt('mine') && !cnt('grapple') && s.water > 25 && s.food > 25) return crewFor(F, 'mine');
    // Power, counting rooms still being built.
    let supply = 0;
    let demand = planPower(F);
    for (const room of F.rooms) {
      const sp = ROOMS[room.type];
      if (sp.gen) supply += sp.gen + (sp.genDepth ? sp.genDepth * Math.max(0, room.r - SKY + 0.5) : 0);
      demand += sp.power;
    }
    if (supply - demand < 1.5) return crewFor(F, 'geo');
    // Water and food. A crew that is about to go thirsty comes before everything, even a gunfight.
    const waterNet = cnt('condenser') * 0.25 * inc - (F.crew + 1) * DRINK - cnt('farm') * 0.08;
    const foodNet = cnt('farm') * 0.2 * inc - (F.crew + 1) * EAT;
    if (s.water + waterNet * 90 < 20) return crewFor(F, 'condenser');
    if (s.food + foodNet * 90 < 20) return crewFor(F, 'farm');
    // Their guns are up, or coming: armour the core and answer them before growing any further.
    const threat = aiThreat(M, F, cnt);
    F.ai.threatNow = !!threat;
    if (threat) return threat;
    // Otherwise top them up when the stock would run dry within four minutes.
    if (s.water < 25 || s.water + waterNet * 240 < 20) return crewFor(F, 'condenser');
    if (s.food < 25 || s.food + foodNet * 240 < 20) return crewFor(F, 'farm');
    if (!cnt('mine') && !cnt('grapple')) return crewFor(F, 'mine');
    const oreProd = (cnt('mine') * 0.6 + cnt('grapple') * 0.33) * inc;
    if (oreProd < cnt('foundry') * 0.4 && s.ore < 80) return crewFor(F, cnt('mine') <= cnt('grapple') ? 'mine' : 'grapple');
    if (s.ore > 120 && s.alloy < 150 && cnt('foundry') < 4 && F.rooms.every((r) => r.type !== 'foundry' || r.staffed)) return crewFor(F, 'foundry');
    const crewWanted = F.rooms.some((r) => !r.staffed && r.build === 0 && r.enabled && ROOMS[r.type].crew > F.idle);
    if ((crewWanted || (F.idle === 0 && F.housing - F.crew <= 1)) && F.crew >= F.housing - 1 && F.housing < 70 && !F.rooms.some((r) => r.type === 'quarters' && r.build > 0)) return 'quarters';
    let shellUse = 0;
    let missileUse = 0;
    for (const room of F.rooms) {
      const sp = ROOMS[room.type];
      if (sp.ammo && sp.ammo.shells) shellUse += sp.ammo.shells / sp.reload;
      if (sp.ammo && sp.ammo.missiles) missileUse += ((sp.salvo || 1) * sp.ammo.missiles) / sp.reload;
    }
    if (shellUse > cnt('shellworks') * 0.35 * inc * 1.1 && s.shells < 80 && cnt('shellworks') < 4) return 'shellworks';
    if (missileUse > cnt('missilefab') * 0.08 * inc * 1.3 && s.missiles < 10 && cnt('missilefab') < 3 && s.crystal >= 3) return 'missilefab';
    const skip = F.ai.skip;
    for (const [type, want] of AI_SCRIPT) {
      if (skip[type] && skip[type] > M.time) continue;
      if (type === 'plateCore' || type === 'plateGuns') {
        if (platesNear(F, type === 'plateCore' ? 'core' : 'guns') < want) return type;
        continue;
      }
      if (cnt(type) >= want) continue;
      const cost = ROOMS[type].cost;
      if (cost.crystal && s.crystal < cost.crystal) continue; // dig for crystal meanwhile
      return crewFor(F, type);
    }
    const late = ['howitzer', 'plateGuns', 'flak', 'missile', 'plateCore', 'autocannon'];
    for (let k = 0; k < late.length; k++) {
      const type = late[(F.ai.late + k) % late.length];
      if (skip[type] && skip[type] > M.time) continue;
      const real = type.startsWith('plate') ? 'plate' : type;
      if (ROOMS[real].cost.crystal && s.crystal < ROOMS[real].cost.crystal) continue;
      return crewFor(F, type);
    }
    return null;
  }
  function aiThreat(M, F, cnt) {
    if (M.ceasefire > 150) return null;
    const foe = M.sides[1 - F.side];
    let guns = 0;
    let heavy = 0;
    for (const r of foe.rooms) {
      if (ROOMS[r.type].cat !== 'weapons') continue;
      guns++;
      if (r.type !== 'autocannon') heavy++;
    }
    if (!guns) return null;
    const s = F.stock;
    const skip = (k) => F.ai.skip[k] > M.time;
    const ours = F.rooms.filter((r) => ROOMS[r.type].cat === 'weapons').length;
    const plates = platesNear(F, 'core');
    // Two plates first, then a gun to shoot back: re-plating alone is a treadmill the foe always wins.
    if (plates < 2 && !skip('plateCore')) return 'plateCore';
    if (!cnt('shellworks') && !skip('shellworks')) return crewFor(F, 'shellworks');
    if (s.ore > 150 && cnt('foundry') < 2 && !skip('foundry')) return crewFor(F, 'foundry'); // ore piling up is alloy wasted
    if (!ours) {
      // A lone autocannon loses a duel with a howitzer: answer heavy guns in kind when nearly affordable.
      const type = heavy && s.alloy >= 110 && !skip('howitzer') ? 'howitzer' : 'autocannon';
      if (!skip(type)) return crewFor(F, type);
    }
    if (heavy && platesNear(F, 'guns') < 1 && !skip('plateGuns')) return 'plateGuns';
    if (s.ore > 120 && cnt('foundry') < 3 && !skip('foundry')) return crewFor(F, 'foundry');
    if (plates < Math.min(6, 2 + guns + heavy) && !skip('plateCore')) return 'plateCore';
    if (ours < Math.min(3, guns + 1)) {
      const type = s.alloy >= 160 ? 'howitzer' : 'autocannon';
      if (!skip(type)) return crewFor(F, type);
    }
    if (heavy && cnt('flak') < Math.min(2, heavy) && s.crystal >= 1 && !skip('flak')) return crewFor(F, 'flak');
    const core = F.byId.get(F.coreId);
    if (core && core.hp < ROOMS.core.hp * 0.8 && !cnt('repair') && !skip('repair')) return crewFor(F, 'repair');
    return null;
  }
  /** Housing first if nobody would be free to run the room. */
  function crewFor(F, type) {
    const need = ROOMS[type.startsWith('plate') ? 'plate' : type].crew;
    if (need && F.idle + F.housing - F.crew < need && F.housing < 70 && !F.rooms.some((r) => r.type === 'quarters' && r.build > 0)) return 'quarters';
    return type;
  }
  function planPower(F) {
    const p = F.ai && F.ai.pending;
    return p ? ROOMS[p.type === 'plateCore' || p.type === 'plateGuns' ? 'plate' : p.type].power : 0;
  }

  function aiThink(M, F) {
    const ai = F.ai;
    if (ai.pending && !ai.pending.threat && ai.pending.cells.some((i) => F.kind[i] === STONE)) {
      // A threat jumps the queue: drop an order still being dug for (its marks stay) and answer it now.
      aiWant(M, F);
      if (ai.threatNow) ai.pending = null;
    }
    const p = ai.pending;
    // Idle crew always dig: it is the fallback source of ore, so the AI can never stall broke.
    prospect(M, F, p ? (p.type.startsWith('plate') ? 'plate' : p.type) : null);
    if (p) {
      const real = p.type.startsWith('plate') ? 'plate' : p.type;
      const left = p.cells.filter((i) => F.kind[i] === STONE);
      for (const i of left) if (!F.mark[i]) setMark(F, i % GW, (i / GW) | 0, true);
      if (left.length && M.time - p.at < 150) return;
      const chk = checkPlace(F, real, p.c, p.r);
      if (chk.ok) {
        if (canAfford(F, real)) {
          build(M, F, real, p.c, p.r);
          ai.pending = null;
          if (p.late) ai.late++;
        } else if (M.time - p.at > 60) {
          ai.pending = null;
          ai.skip[p.type] = M.time + 30;
        }
        return;
      }
      ai.pending = null;
      ai.skip[p.type] = M.time + 20;
      return;
    }
    const want = aiWant(M, F);
    if (want) {
      const real = want.startsWith('plate') ? 'plate' : want;
      // Wait for the money before digging for big things, so digging crew aren't tied up for nothing.
      const cost = ROOMS[real].cost;
      if ((cost.alloy || 0) * 0.6 > F.stock.alloy && real !== 'geo') return;
      const spot = real === 'plate' ? planPlate(F, want === 'plateCore' ? 'core' : 'guns') : planSpot(F, real, digField(F));
      if (spot) {
        ai.pending = { type: want, c: spot.c, r: spot.r, cells: spot.cells, at: M.time, late: !AI_SCRIPT.some(([t]) => t === want), threat: !!ai.threatNow };
        for (const i of spot.cells) setMark(F, i % GW, (i / GW) | 0, true);
      } else ai.skip[want] = M.time + 30;
    }
  }
  /** Keep idle crew busy: dig towards ore, and crystal when something needs it. */
  function prospect(M, F, wanting) {
    const open = F.marks.filter((i) => F.mark[i]).length;
    if (open >= Math.min(3, F.idle + 1)) return;
    const field = digField(F);
    const needCrystal = wanting && ROOMS[wanting].cost.crystal && F.stock.crystal < ROOMS[wanting].cost.crystal;
    let best = null;
    for (let i = 0; i < GW * GH; i++) {
      if (F.kind[i] !== STONE || F.mark[i] || field.dist[i] < 0) continue;
      const r = (i / GW) | 0;
      const c = i % GW;
      if (F.face[r - SKY] - c <= 2) continue; // leave the outer wall alone
      // Dig for nearby veins; plain rock only when ore has run dry.
      if (!F.vein[i] && (F.stock.ore > 20 || field.dist[i] > 1)) continue;
      if (field.dist[i] > (F.vein[i] === 2 && needCrystal ? 6 : 3)) continue;
      let v = field.dist[i] * 2 + Math.abs(r - (SKY + 6)) * 0.15;
      if (F.vein[i] === 2) v -= needCrystal ? 14 : 5;
      if (!best || v < best.v) best = { i, v };
    }
    if (!best) return;
    for (let i = best.i; i >= 0; i = field.par[i]) if (F.kind[i] === STONE) setMark(F, i % GW, (i / GW) | 0, true);
  }

  function aiStep(M, F, dt) {
    const ai = F.ai;
    ai.t -= dt;
    if (ai.glint && M.time >= ai.glint.at) {
      if (rand(M) < ai.snag) snagGlint(M, F.side, ai.glint.id);
      ai.glint = null;
    }
    if (ai.t > 0) return;
    ai.t = ai.think;
    aiThink(M, F);
    // If the foundries stand idle for want of crew, stand down food and water while stocks last.
    const starved = F.rooms.some((r) => r.type === 'foundry' && r.build === 0 && !r.staffed) && !F.rooms.some((r) => r.type === 'foundry' && r.staffed);
    for (const room of F.rooms) {
      if (room.type === 'farm') room.enabled = !(starved && F.stock.food > 50);
      else if (room.type === 'condenser') room.enabled = !(starved && F.stock.water > 50);
      else room.enabled = true;
    }
  }

  // ================================================================ match
  function createMatch(opts = {}) {
    const seed = (opts.seed >>> 0) || 1;
    const diff = DIFFS[opts.diff] ? opts.diff : 'normal';
    const D = DIFFS[diff];
    const T = makeTerrain(seed);
    const M = {
      seed,
      diff,
      time: 0,
      ceasefire: opts.ceasefire != null ? opts.ceasefire : D.ceasefire,
      rs: (seed * 2654435761) >>> 0,
      sides: [],
      shots: [],
      beams: [],
      glints: [],
      glintT: [40, 40],
      nextGlint: 1,
      nextShot: 1,
      events: [],
      over: false,
      winner: -1,
    };
    M.sides.push(makeFortress(0, T, { income: 1, aim: 1 }));
    M.sides.push(makeFortress(1, T, { income: D.income, aim: D.aim }));
    for (const s of opts.ai || [1]) {
      const F = M.sides[s];
      if (s === 0) {
        F.income = D.income;
        F.aimMul = D.aim;
      }
      F.ai = { t: 1, think: D.think, pending: null, skip: {}, late: 0, snag: D.snag, jitter: D.jitter, glint: null };
    }
    return M;
  }

  function step(M, dt) {
    if (M.over) return;
    M.time += dt;
    if (M.ceasefire > 0) {
      M.ceasefire = Math.max(0, M.ceasefire - dt);
      if (M.ceasefire === 0) M.events.push({ t: 'ceasefireOver' });
    }
    for (const F of M.sides) econ(M, F, dt);
    for (const F of M.sides) weapons(M, F, dt);
    shots(M, dt);
    for (const F of M.sides) flak(M, F, dt);
    for (let i = M.beams.length - 1; i >= 0; i--) {
      M.beams[i].t -= dt;
      if (M.beams[i].t <= 0) M.beams.splice(i, 1);
    }
    glints(M, dt);
    for (const F of M.sides) if (F.ai && !M.over) aiStep(M, F, dt);
  }

  // ================================================================ save
  function serialise(M) {
    return {
      v: 1,
      seed: M.seed,
      diff: M.diff,
      time: M.time,
      ceasefire: M.ceasefire,
      rs: M.rs,
      glintT: M.glintT,
      nextGlint: M.nextGlint,
      glints: M.glints.map((g) => ({ ...g })),
      ai: M.sides.map((F) => !!F.ai),
      sides: M.sides.map((F) => ({
        kind: Array.from(F.kind).join(''),
        rock: Array.from(F.rockHp, (v, i) => (F.kind[i] === STONE && v < (F.vein[i] ? VEIN_HP : ROCK_HP) ? [i, Math.round(v)] : null)).filter(Boolean),
        marks: F.marks.filter((i) => F.mark[i]),
        dig: Array.from(F.digP, (v, i) => (v > 0 ? [i, Math.round(v * 100) / 100] : null)).filter(Boolean),
        rooms: F.rooms.map((r) => ({ id: r.id, type: r.type, c: r.c, r: r.r, hp: Math.round(r.hp), en: r.enabled, b: Math.round(r.build * 10) / 10, t: Math.round(r.timer * 10) / 10, tg: r.target, sn: r.snag })),
        nextId: F.nextId,
        stock: Object.fromEntries(RES.map((k) => [k, Math.round(F.stock[k] * 10) / 10])),
        crew: F.crew,
        arriveT: F.arriveT,
        starveT: F.starveT,
        stats: F.stats,
        ai: F.ai ? { pending: F.ai.pending, skip: F.ai.skip, late: F.ai.late } : null,
        plans: F.plans.map((p) => ({ type: p.type, c: p.c, r: p.r, cells: p.cells })),
      })),
    };
  }
  function restore(save) {
    if (!save || save.v !== 1) return null;
    const M = createMatch({ seed: save.seed, diff: save.diff, ai: save.ai ? save.ai.map((a, i) => (a ? i : -1)).filter((i) => i >= 0) : [1] });
    M.time = save.time;
    M.ceasefire = save.ceasefire;
    M.rs = save.rs >>> 0;
    M.glintT = save.glintT;
    M.nextGlint = save.nextGlint;
    M.glints = save.glints || [];
    save.sides.forEach((s, side) => {
      const F = M.sides[side];
      for (const room of [...F.rooms]) removeRoom(F, room);
      for (let i = 0; i < GW * GH; i++) {
        F.kind[i] = Number(s.kind[i]);
        if (F.kind[i] !== STONE) F.vein[i] = 0;
        F.rockHp[i] = F.kind[i] === STONE ? (F.vein[i] ? VEIN_HP : ROCK_HP) : 0;
      }
      for (const [i, v] of s.rock) F.rockHp[i] = v;
      F.mark.fill(0);
      F.marks = [];
      for (const i of s.marks) setMark(F, i % GW, (i / GW) | 0, true);
      for (const [i, v] of s.dig) F.digP[i] = v;
      for (const r of s.rooms) {
        F.nextId = r.id;
        const room = addRoom(F, r.type, r.c, r.r, r.b);
        room.hp = r.hp;
        room.enabled = r.en;
        room.timer = r.t;
        room.target = r.tg;
        room.snag = r.sn || 0;
        if (r.type === 'core') F.coreId = room.id;
      }
      F.nextId = s.nextId;
      Object.assign(F.stock, s.stock);
      F.crew = s.crew;
      F.arriveT = s.arriveT;
      F.starveT = s.starveT;
      Object.assign(F.stats, s.stats);
      if (F.ai && s.ai) Object.assign(F.ai, s.ai);
      F.plans = (s.plans || []).filter((p) => ROOMS[p.type]).map((p) => ({ type: p.type, c: p.c, r: p.r, cells: p.cells || [], status: 'digging' }));
      F.netDirty = true;
      F.ver++;
    });
    return M;
  }

  // Exports
  WG.brinkhold = {
    C, GW, SKY, ROCK, GH, GAP, WORLD_W, GROUND_Y, BOTTOM_Y, GRAV,
    AIR, VOID, STONE, OPEN, BED,
    ROOMS, ORDER, BUILDABLE, DIFFS, RES, DIG_TIME, DRINK, EAT, SNAG_TIME, ARRIVE,
    idx, kAt, inGrid, solidAt, isAir, network, around,
    createMatch, step, checkPlace, canAfford, missingRes, build, demolish, setMark, diggable,
    snagGlint, cellX, cellAt, roomRect, roomCentre, muzzle, canSee, exposedRoom, resolveTarget,
    serialise, restore, buildTime, veinsTouching,
    checkPlan, placePlan, cancelPlan, digField,
  };
})(typeof window !== 'undefined' ? (window.WorkGames = window.WorkGames || {}) : (globalThis.WorkGames = globalThis.WorkGames || {}));
