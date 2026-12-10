// Blackseam: every level can be finished, and is built sensibly. This one needs no browser: it loads the game's own
// levels.js, sim.js and ai.js in Node and plays each level with the scripted bot (blackseam-bot.cjs).
//
//   1. structure   each map parses; one exit switch (or the boss on the last level); every door has clear access cells;
//                  every thing stands on floor
//   2. reachable   walking from the start, collecting keys as you find them, you can reach the exit and every pickup
//                  and monster, and the secret closet is behind its secret door
//   3. ammo        the ammunition on offer (start kit plus pickups) could kill everything, with a margin, on every skill
//   4. the bot     finishes every level from the level-select kit, on every skill, with god mode on (so it proves the
//                  route and the doors, not the fighting); without god mode it must still win often enough on Rookie
//                  to show a level is not out of reach; and the levels chain through carry()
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
  const reach = (haveKeys, secretOpen) => {
    const seen = new Uint8Array(w * h);
    const q = [[Math.floor(L.start.x), Math.floor(L.start.y)]];
    seen[q[0][1] * w + q[0][0]] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx] || blocked.has(ny * w + nx)) continue;
        const s = L.solid[ny * w + nx];
        if (s === 1) continue;
        if (s === 2) {
          const d = L.doors[L.doorAt[ny * w + nx] - 1];
          if (d.kind === 'secret' ? !secretOpen : d.key && !haveKeys.has(d.key)) continue;
        }
        seen[ny * w + nx] = 1;
        q.push([nx, ny]);
      }
    }
    return seen;
  };
  const have = new Set();
  let seen = reach(have, false);
  for (let again = true; again; ) {
    again = false;
    for (const t of L.things) {
      if (t.kind === 'item' && t.type.startsWith('key') && seen[t.cy * w + t.cx] && !have.has(t.type.slice(3).toLowerCase())) {
        have.add(t.type.slice(3).toLowerCase());
        again = true;
      }
    }
    if (again) seen = reach(have, false);
  }
  const inSecret = (x, y) => L.secretZones.some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
  const unreachable = L.things.filter((t) => t.kind !== 'decor' && !seen[t.cy * w + t.cx] && !inSecret(t.cx, t.cy));
  ok(unreachable.length === 0, `${name}: every pickup and monster outside the secret room can be reached (keys found on the way: ${[...have].join(', ') || 'none'})${unreachable.length ? `; cut off: ${unreachable.map((t) => `${t.type}@${t.cx},${t.cy}`).join(' ')}` : ''}`);
  if (L.switches.length) {
    const sw = L.switches[0];
    ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(sw.y + dy) * w + sw.x + dx]), `${name}: the exit switch can be reached`);
  }
  const all = reach(have, true);
  let closetCells = 0;
  let closetReached = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (L.solid[y * w + x] === 0 && inSecret(x, y)) {
        closetCells++;
        if (all[y * w + x]) closetReached++;
      }
    }
  }
  ok(closetCells > 0 && closetReached === closetCells, `${name}: the secret room is reached only through its secret door (${closetReached}/${closetCells} cells)`);
  const closetOpen = reach(have, false);
  let leaked = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (L.solid[y * w + x] === 0 && inSecret(x, y) && closetOpen[y * w + x]) leaked++;
  ok(leaked === 0, `${name}: nothing in the secret room is reachable without opening the secret door`);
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

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall level checks passed');
