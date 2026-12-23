// Blackseam: every level can be finished, and is built sensibly. This one needs no browser: it loads the game's own
// levels.js, sim.js and ai.js in Node and plays each level with the scripted bot (blackseam-bot.cjs).
//
//   1. structure   each map parses; one exit switch (or the boss on the last level); every door has clear access cells;
//                  every thing stands on floor
//   2. reachable   on foot (walking, stairs and drops only, collecting keys as you find them) you reach the exit and every
//                  monster and key; every other pickup outside a secret room needs at most a jump and a pull-up; nobody
//                  can get stuck: the exit can be reached from every place a jumper can get to; secret rooms are shut
//                  to jumpers unless their secret door is open
//   3. ammo        the ammunition on offer (start kit plus pickups) could kill everything, with a margin, on every skill
//   4. the bot     finishes every level from the level-select kit, on every skill, with god mode on (so it proves the
//                  route and the doors, not the fighting); without god mode it must still win often enough on Rookie
//                  to show a level is not out of reach; and the levels chain through carry()
//   5. movement    how far you jump, climb, fall and blast yourself, on the real maps, with the real rules
const { load, playLevel } = require('./blackseam-bot.cjs');

const BS = load();
let failures = 0;
function ok(cond, msg) {
  if (cond) console.log(`  ok: ${msg}`);
  else {
    failures++;
    console.log(`  FAIL: ${msg}`);
  }
}
const SKILL_NAMES = BS.SKILLS.map((s) => s.name);
const levelCount = BS.levels.length;
const last = levelCount - 1;

// ------------------------------------------------------------------------------------------------ 1. structure
console.log(`${levelCount} levels`);
ok(levelCount >= 4, 'there are at least four levels');
const parsed = BS.levels.map((def, i) => {
  let L = null;
  try {
    L = BS.parseLevel(def);
  } catch (e) {
    ok(false, `level ${i + 1} ${def.id} parses (${e.message})`);
  }
  return L;
});
if (parsed.some((L) => !L)) process.exit(1);

parsed.forEach((L, i) => {
  const name = `${i + 1}. ${L.name}`;
  const { w, h } = L;
  const bosses = L.things.filter((t) => t.type === 'motherlode');
  if (i < last) ok(L.switches.length === 1, `${name}: exactly one exit switch`);
  else ok(L.switches.length === 0 && bosses.length === 1, `${name}: ends with the boss (one Mother Lode, no exit switch)`);
  ok(L.par >= 60, `${name}: par time is a sensible ${L.par}s`);
  ok(L.secretZones.length >= 1 && L.doors.some((d) => d.secret), `${name}: has a secret room behind a secret door`);

  const blocked = new Set();
  for (const t of L.things) if (t.kind === 'decor' && ['barrel', 'fireBarrel', 'lamp', 'post', 'crate'].includes(t.type)) blocked.add(t.cy * w + t.cx);
  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && L.solid[y * w + x] === 0 && !blocked.has(y * w + x);

  // every door needs a free cell on each side, or the door cannot be used
  const badDoors = L.doors.filter((d) => {
    const sides = d.axis === 0 ? [[d.x, d.y - 1], [d.x, d.y + 1]] : [[d.x - 1, d.y], [d.x + 1, d.y]];
    return !sides.every(([x, y]) => open(x, y));
  });
  ok(badDoors.length === 0, `${name}: every door has clear cells on both sides${badDoors.length ? ` (blocked: ${badDoors.map((d) => `${d.x},${d.y}`).join(' ')})` : ''}`);

  const stray = L.things.filter((t) => L.solid[t.cy * w + t.cx] !== 0);
  ok(stray.length === 0, `${name}: every pickup, monster and prop stands on floor${stray.length ? ` (inside walls: ${stray.map((t) => `${t.type}@${t.cx},${t.cy}`).join(' ')})` : ''}`);
  const keysIn = new Set(L.things.filter((t) => t.kind === 'item' && t.type.startsWith('key')).map((t) => t.type.slice(3).toLowerCase()));
  const keysNeeded = new Set(L.doors.filter((d) => d.key).map((d) => d.key));
  ok([...keysNeeded].every((k) => keysIn.has(k)), `${name}: every locked door has its key in the level`);

  // ------------------------------------------------------------------------------------------ 2. reachable
  // A place is a cell (i), or the top of the slab over it (i + N). `climb` is how far up one move may go: 0.3 on foot,
  // 1.2 with a jump and a pull-up. Going down is always allowed, because falling never hurts.
  const N = w * h;
  const FOOT = BS.MOVE.step + 1e-3;
  const CLIMB = 1.2;
  const lo = (c) => (c >= N ? L.sHi[c - N] : L.flo[c]);
  const hi = (c) => (c >= N ? L.cei[c - N] : L.slab[c] ? L.sLo[c] : L.cei[c]);
  const liftAt = new Map();
  for (const lf of L.lifts) for (const c of lf.cells) liftAt.set(c, lf);
  const placeOf = (t) => {
    const c = t.cy * w + t.cx;
    return L.slab[c] && t.z >= L.sHi[c] - 0.01 ? c + N : c;
  };
  const blockedAt = new Set();
  for (const t of L.things) if (t.kind === 'decor' && ['barrel', 'fireBarrel', 'lamp', 'post', 'crate'].includes(t.type)) blockedAt.add(placeOf(t));
  const shut = (c, haveKeys, secretOpen) => {
    if (L.solid[c % N] === 1) return true;
    if (L.solid[c % N] !== 2) return false;
    const d = L.doors[L.doorAt[c % N] - 1];
    return d.kind === 'secret' ? !secretOpen : !!d.key && !haveKeys.has(d.key);
  };
  /** Can a body go from place a to place b beside it? A lift counts at the bottom to get on and at the top to get off. */
  const joins = (a, b, climb) => {
    const from = liftAt.has(a) ? liftAt.get(a).hi : lo(a);
    const top = Math.max(from, lo(b));
    return lo(b) - from <= climb && Math.min(hi(a), hi(b)) - top >= BS.MOVE.tall;
  };
  const beside = function* (c) {
    const x = (c % N) % w;
    const y = ((c % N) / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      yield ny * w + nx;
      if (L.slab[ny * w + nx]) yield ny * w + nx + N;
    }
  };
  const flood = (from, haveKeys, secretOpen, climb) => {
    const seen = new Uint8Array(N * 2);
    const q = [from];
    seen[from] = 1;
    while (q.length) {
      const c = q.pop();
      for (const n of beside(c)) {
        // jumpers can use a barrel or a crate as a step, so scenery only blocks people on foot
        if (seen[n] || shut(n, haveKeys, secretOpen) || (climb < CLIMB && blockedAt.has(n)) || !joins(c, n, climb)) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
    return seen;
  };
  const start = Math.floor(L.start.y) * w + Math.floor(L.start.x);
  const have = new Set();
  let seen = flood(start, have, false, FOOT);
  for (let again = true; again; ) {
    again = false;
    for (const t of L.things) {
      const key = t.kind === 'item' && t.type.startsWith('key') && t.type.slice(3).toLowerCase();
      if (key && seen[placeOf(t)] && !have.has(key)) {
        have.add(key);
        again = true;
      }
    }
    if (again) seen = flood(start, have, false, FOOT);
  }
  const list = (things) => (things.length ? `; cut off: ${things.map((t) => `${t.type}@${t.cx},${t.cy}`).join(' ')}` : '');
  const inSecret = (x, y) => L.secretZones.some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
  const jumper = flood(start, have, false, CLIMB);
  // monsters up on a gallery only have to be in reach of a jumper: they can be shot from below
  const offFoot = L.things.filter((t) => ((t.kind === 'item' && t.type.startsWith('key')) || (t.kind === 'monster' && placeOf(t) < N)) && !inSecret(t.cx, t.cy) && !seen[placeOf(t)]);
  ok(offFoot.length === 0, `${name}: every key and every monster on the ground can be reached on foot (keys: ${[...have].join(', ') || 'none'})${list(offFoot)}`);
  const offJump = L.things.filter((t) => t.kind !== 'decor' && !inSecret(t.cx, t.cy) && !jumper[placeOf(t)]);
  ok(offJump.length === 0, `${name}: everything outside the secret rooms is at most a jump and a pull-up away${list(offJump)}`);

  // the way out: the cells beside the exit switch, or the boss
  const goals = L.switches.length ? [...beside(L.switches[0].cell)].filter((c) => c < N && L.solid[c] === 0) : bosses.map(placeOf);
  ok(goals.some((c) => seen[c]), `${name}: the ${L.switches.length ? 'exit switch' : 'boss'} can be reached on foot`);
  const stuck = [];
  for (let c = 0; c < N * 2; c++) {
    if (!jumper[c]) continue;
    const out = flood(c, have, false, CLIMB);
    if (!goals.some((g) => out[g])) stuck.push(`${(c % N) % w},${((c % N) / w) | 0}`);
  }
  ok(stuck.length === 0, `${name}: there is a way out of every pit and off every ledge${stuck.length ? ` (stuck at ${stuck.slice(0, 8).join(' ')})` : ''}`);

  // secret rooms: shut to a jumper; open once the secret door is, or up a ledge that needs a blast (which the movement
  // checks at the end really do)
  const opened = flood(start, have, true, CLIMB);
  for (const z of L.secretZones) {
    let leaked = 0;
    let cells = 0;
    let viaDoor = 0;
    for (let y = z.y0; y <= z.y1; y++) {
      for (let x = z.x0; x <= z.x1; x++) {
        const c = y * w + x;
        if (L.solid[c] !== 0) continue;
        cells++;
        leaked += jumper[c];
        viaDoor += opened[c];
      }
    }
    const byDoor = viaDoor === cells;
    ok(cells > 0 && leaked === 0 && (byDoor || viaDoor === 0), `${name}: the secret at ${z.x0},${z.y0} is shut until you ${byDoor ? 'find its secret door' : 'blast your way up'}${leaked ? ` (${leaked} cells leak)` : ''}`);
  }
});

// ------------------------------------------------------------------------------------------------ 3. ammunition
// Expected damage per unit of ammo, with misses allowed for (the scattergun mostly in close; the thumper's splash helps).
const DAMAGE = { bullets: 10 * 0.6, shells: 70 * 0.4, charges: 190 * 0.65, cells: 22.5 * 0.62 };
const WEAPON_OF = { bullets: 1, shells: 2, charges: 4, cells: 5 };
const HP = {};
for (const [k, v] of Object.entries(BS.ai.MON)) HP[k] = v.hp;

/** Take every pickup in a level on a fresh sim (the sim does the real arithmetic, skill multiplier included). */
function supply(index, skill) {
  const kit = BS.startKit(index);
  const sim = BS.makeSim(BS.levels[index], { skill, seed: 1, carry: kit });
  const p = sim.player;
  sim.god = true;
  const before = { ...p.ammo };
  for (const k of Object.keys(p.maxAmmo)) p.maxAmmo[k] = 9999;
  for (const it of sim.items.slice()) {
    p.x = p.px = it.x;
    p.y = p.py = it.y;
    sim.tic({});
    sim.events.length = 0;
  }
  const got = {};
  for (const k of Object.keys(before)) got[k] = p.ammo[k] - before[k];
  return { start: before, got, owned: p.owned.slice() };
}
console.log('ammunition budget (expected damage on offer / monster hit points, needs 1.5x)');
for (let i = 0; i < levelCount; i++) {
  const row = [];
  for (let s = 0; s < BS.SKILLS.length; s++) {
    const sk = BS.SKILLS[s];
    const L = parsed[i];
    const spawned = L.things.filter((t) => t.kind === 'monster' && t.tier <= sk.tier);
    const hp = spawned.reduce((n, m) => n + HP[m.type], 0);
    const sp = supply(i, s);
    const clips = spawned.filter((m) => m.type === 'foreman').length * 10 * sk.ammo; // foremen drop a clip
    let dmg = 0;
    for (const a of Object.keys(DAMAGE)) {
      if (!sp.owned[WEAPON_OF[a]]) continue;
      dmg += (sp.start[a] + sp.got[a] + (a === 'bullets' ? clips : 0)) * DAMAGE[a];
    }
    row.push({ s, hp, dmg, ratio: dmg / hp });
    ok(dmg >= hp * 1.5, `${i + 1}. ${L.name} on ${SKILL_NAMES[s]}: ${Math.round(dmg)} damage on offer for ${hp} hit points (${(dmg / hp).toFixed(1)}x)`);
  }
}

// ------------------------------------------------------------------------------------------------ 4. the bot
console.log('the bot (god mode: proves routes, keys and doors)');
for (let i = 0; i < levelCount; i++) {
  const bad = [];
  let runs = 0;
  for (let skill = 0; skill < BS.SKILLS.length; skill++) {
    for (const seed of [1, 2, 3]) {
      runs++;
      const r = playLevel(BS, i, { skill, seed, god: true, carry: BS.startKit(i), maxSeconds: 900 });
      if (!r.done) bad.push(`${SKILL_NAMES[skill]}/seed ${seed}: ${r.why}`);
    }
  }
  ok(bad.length === 0, `${i + 1}. ${parsed[i].name}: finished ${runs - bad.length}/${runs} runs from its level-select kit${bad.length ? ` (${bad.join('; ')})` : ''}`);
}

console.log('the bot on Rookie, no god mode (a careless player should still get through)');
const NEED = [5, 5, 5, 1]; // of 8 seeds; the boss is allowed to be much harder
for (let i = 0; i < levelCount; i++) {
  let wins = 0;
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const seed of seeds) {
    const r = playLevel(BS, i, { skill: 0, seed, god: false, carry: BS.startKit(i), maxSeconds: 400 });
    if (r.done) wins++;
  }
  const need = NEED[Math.min(i, NEED.length - 1)];
  ok(wins >= need, `${i + 1}. ${parsed[i].name}: the bot won ${wins}/${seeds.length} on Rookie (needs ${need})`);
}

console.log('carrying a loadout from level to level');
{
  let carry = null;
  let chained = true;
  for (let i = 0; i < levelCount; i++) {
    const r = playLevel(BS, i, { skill: 1, seed: 5, god: true, carry, maxSeconds: 900 });
    if (!r.done) {
      chained = false;
      console.log(`  level ${i + 1} stopped: ${r.why}`);
      break;
    }
    carry = r.sim.carry();
  }
  ok(chained, 'the bot walks through all levels in a row, carrying its weapons, ammo and armour');
}

console.log('a run depends on its seed and nothing else (not on what was played before it)');
{
  const again = () => playLevel(BS, last, { skill: 3, seed: 1, god: true, carry: BS.startKit(last), maxSeconds: 900 });
  const a = again();
  playLevel(BS, 1, { skill: 1, seed: 4, god: false, carry: BS.startKit(1), maxSeconds: 400 }); // other work in between
  const b = again();
  ok(a.tics === b.tics && a.done === b.done, `the boss level on Nightmare ends the same way twice (${a.tics} and ${b.tics} tics)`);
}

// ------------------------------------------------------------------------------------------------ 5. movement
console.log('movement');
{
  /** Pithead with nobody in it, the player at (x, y, z) facing `angle` with a loaded thumper. */
  const at = (x, y, z, angle, god = true) => {
    const sim = BS.makeSim(BS.levels[0], { skill: 1, seed: 1 });
    sim.monsters.length = 0;
    sim.god = god;
    const p = sim.player;
    Object.assign(p, { x, y, z, px: x, py: y, pz: z, angle, pAngle: angle, vx: 0, vy: 0, vz: 0, ground: true, weapon: 4 });
    p.owned[4] = true;
    p.ammo.charges = 9;
    Object.assign(p.ws, { state: 'ready', y: 0 });
    return { sim, p };
  };
  const tics = (sim, n, cmd) => {
    for (let i = 0; i < n; i++) {
      sim.tic(typeof cmd === 'function' ? cmd(i) : cmd);
      sim.events.length = 0;
    }
  };
  const fwd = { fwd: 1, run: true };
  const NORTH = -Math.PI / 2;
  const SOUTH = Math.PI / 2;

  let { sim, p } = at(5, 32, 0, 0);
  let top = 0;
  sim.tic({ jump: true });
  for (let i = 0; i < 45; i++) {
    sim.tic({});
    top = Math.max(top, p.z);
  }
  ok(top > 0.55 && top < 0.75 && p.ground && p.z === 0, `a jump rises ${top.toFixed(2)} blocks and lands back on the floor`);

  ({ sim, p } = at(20.9, 14.6, 0, NORTH));
  tics(sim, 60, fwd);
  ok(p.z > 1.4, `stairs are climbed by walking (up to ${p.z.toFixed(2)})`);

  ({ sim, p } = at(8.5, 26.5, 0, 0));
  tics(sim, 160, (i) => ({ ...fwd, jump: i % 25 < 3 }));
  ok(p.z >= 1.59, `the crates in the yard lead up to the shed roof by jumping (${p.z.toFixed(2)})`);

  ({ sim, p } = at(27.5, 10.5, -1.2, Math.PI, false));
  p.health = 100;
  tics(sim, 200, (i) => ({ ...fwd, jump: i % 20 < 3 }));
  ok(p.z >= -0.01, `the slag pit can be climbed out of (to ${p.z.toFixed(2)}, with ${p.health} health left)`);

  // falling: off the high gallery, all the way to the bottom of the pit's edge
  ({ sim, p } = at(5, 32, 5, 0, false));
  p.ground = false;
  tics(sim, 80, {});
  ok(p.z === 0 && p.health === 100, 'a fall of five blocks does no damage');

  ({ sim, p } = at(38, 28.3, -1.5, NORTH));
  tics(sim, 140, {});
  ok(Math.abs(p.z - 0.4) < 0.02, `the lift carries you up (to ${p.z.toFixed(2)})`);

  // the blast jump: run, look at your feet, jump, and fire within a tenth of a second
  let made = 0;
  let tries = 0;
  for (const x of [38.3, 38.7, 39.2]) {
    for (const delay of [0, 1, 2, 3]) {
      tries++;
      ({ sim, p } = at(x, 3.4, 1.5, SOUTH));
      p.pitch = -1.35;
      tics(sim, 3, fwd);
      tics(sim, 90, (i) => (p.ground && p.z >= 2.99 ? {} : { ...fwd, jump: i === 0, fire: i === delay }));
      if (p.z >= 2.99) made++;
    }
  }
  ok(made >= tries * 0.75, `a blast jump reaches the high secret ledge from the gallery (${made} of ${tries} timings)`);
  ({ sim, p } = at(22.5, 16.5, 0, 0, false));
  p.pitch = -1.5;
  p.health = 100;
  top = 0;
  for (let i = 0; i < 70; i++) {
    sim.tic({ jump: i === 0, fire: i === 1 });
    top = Math.max(top, p.z);
  }
  ok(top > 1.6 && p.health >= 60 && p.health < 100, `blasting yourself costs health but is capped (rose ${top.toFixed(2)}, ${100 - p.health} damage)`);
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall level checks passed');
