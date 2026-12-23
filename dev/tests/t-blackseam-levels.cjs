// Blackseam: every level can be finished, and is built sensibly. This one needs no browser: it loads the game's own rules
// in Node, works out where you can get to (blackseam-map.cjs) and plays each level with the scripted bot (blackseam-bot.cjs).
//
//   1. structure   each map parses; one exit switch (or the boss on the last level); every door has clear access cells;
//                  every thing stands on floor; everything that waits for a signal has something that gives it
//   2. reachable   on foot (walking, stairs, drops, lifts and fans, taking keys and working the machines as you find them)
//                  you reach the exit, every key, every ground monster, every button and every clue; every other pickup
//                  outside a secret room needs at most a jump and a pull-up; nobody can get stuck, at any stage of the
//                  level, and no setting of the pump valves is a dead end; secret rooms are shut until found
//   3. ammo        the ammunition on offer (start kit plus pickups) could kill everything, with a margin, on every skill
//   4. the bot     finishes every level from the level-select kit, on every skill, with god mode on (so it proves the
//                  route, the puzzles and the doors, not the fighting); without god mode it must still win often enough
//                  on Rookie to show a level is not out of reach; and the levels chain through carry()
//   5. movement    how far you jump, climb, fall and blast yourself, on the real maps, with the real rules
//   6. machines    each kind of puzzle machine does what its notice says
//
// The parts do not depend on each other, so they run side by side: each is this same file started with the part's name.
//   node dev/tests/t-blackseam-levels.cjs             everything
//   node dev/tests/t-blackseam-levels.cjs level 3     one part: level N, god N, rookie N, chain, same, moves or machines
const { spawn } = require('child_process');
const os = require('os');
const { load, playLevel } = require('./blackseam-bot.cjs');
const { makeMap, FOOT, JUMP } = require('./blackseam-map.cjs');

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
const PARTS = {};

// ------------------------------------------------------------------------------------------------ 1. structure
PARTS.level = (i) => {
  const name = `${i + 1}. ${BS.levels[i].name}`;
  const map = makeMap(BS, BS.levels[i]);
  const { L, w, h, N, xy, start, placeOf, inRect } = map;
  const bosses = L.things.filter((t) => t.type === 'motherlode');
  if (i < last) ok(L.switches.length === 1, `${name}: exactly one exit switch`);
  else ok(L.switches.length === 0 && bosses.length === 1, `${name}: ends with the boss (one Mother Lode, no exit switch)`);
  ok(L.par >= 60, `${name}: par time is a sensible ${L.par}s`);
  ok(L.secretZones.length >= 2, `${name}: has ${L.secretZones.length} secrets`);

  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && L.solid[y * w + x] === 0 && !map.solidDecor.has(y * w + x);
  // every door needs a free cell on each side, or the door cannot be used
  const badDoors = L.doors.filter((d) => {
    const sides = d.axis === 0 ? [[d.x, d.y - 1], [d.x, d.y + 1]] : [[d.x - 1, d.y], [d.x + 1, d.y]];
    // a wall is cracked where a barrel can be put against it, so scenery in front of one is the point
    return !sides.every(([x, y]) => (d.kind === 'crack' ? L.solid[y * w + x] === 0 : open(x, y)));
  });
  ok(badDoors.length === 0, `${name}: every door has clear cells on both sides${badDoors.length ? ` (blocked: ${badDoors.map((d) => `${d.x},${d.y}`).join(' ')})` : ''}`);

  // a gate that waits for a place to be clear must not wait for something behind a wall
  for (const q of L.puzzles.filter((z) => z.clear)) {
    const [x0, y0, x1, y1] = q.clear;
    const left = new Set();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (L.solid[y * w + x] !== 1) left.add(y * w + x);
    const todo = [[...left][0]];
    left.delete(todo[0]);
    while (todo.length) {
      const c = todo.pop();
      for (const n of [c - 1, c + 1, c - w, c + w]) if (left.delete(n)) todo.push(n);
    }
    const cut = [...left].filter((c) => L.solid[c] === 0);
    ok(!cut.length, `${name}: "${q.out}" only waits for one place to be clear${cut.length ? ` (cut off: ${xy(cut[0])})` : ''}`);
  }

  const stray = L.things.filter((t) => L.solid[t.cy * w + t.cx] !== 0);
  ok(stray.length === 0, `${name}: every pickup, monster and prop stands on floor${stray.length ? ` (inside walls: ${stray.map((t) => `${t.type}@${t.cx},${t.cy}`).join(' ')})` : ''}`);
  const keysIn = new Set(L.things.filter((t) => t.kind === 'item' && t.type.startsWith('key')).map((t) => t.type.slice(3).toLowerCase()));
  const keysNeeded = new Set(L.doors.filter((d) => d.key).map((d) => d.key));
  ok([...keysNeeded].every((k) => keysIn.has(k)), `${name}: every locked door has its key in the level`);

  // signals: what is waited for, against what can be given
  const gives = new Set([...L.panels.filter((p) => p.id).map((p) => p.id), ...L.plates.map((p) => p.id), ...L.puzzles.flatMap((q) => [q.out, ...(q.wires ? Object.values(q.wires).flat() : [])])]);
  const panelIds = new Set(L.panels.map((p) => p.id));
  const waits = [...L.gates, ...L.cracks, ...L.lifts, ...L.pools, ...L.vents, ...L.skips, ...L.powered].map((q) => q.on).concat([...L.crushers, ...L.belts].map((q) => q.stop), L.panels.map((p) => (typeof p.lit === 'string' ? p.lit : null)), L.puzzles.flatMap((q) => [q.after, ...(q.all || [])])).filter(Boolean);
  const orphans = waits.filter((s) => !gives.has(s)).concat(L.puzzles.flatMap((q) => [...(q.order || []), ...Object.keys(q.set || {}), ...Object.keys(q.wires || {})]).filter((id) => !panelIds.has(id)));
  ok(orphans.length === 0, `${name}: everything that waits for a signal can get it${orphans.length ? ` (nothing gives: ${orphans.join(' ')})` : ''}`);
  const used = new Set([...waits, ...L.puzzles.flatMap((q) => [...(q.order || []), ...Object.keys(q.set || {}), ...Object.keys(q.wires || {})])]);
  const idle = L.panels.filter((p) => p.id && !used.has(p.id));
  ok(idle.length === 0, `${name}: every button and lever does something${idle.length ? ` (idle: ${idle.map((p) => p.id).join(' ')})` : ''}`);

  // ------------------------------------------------------------------------------------------ 2. reachable
  const foot = map.explore(start, map.newState(), FOOT);
  const jump = map.explore(start, map.newState(), JUMP);
  const list = (things) => (things.length ? `; cut off: ${things.map((t) => `${t.type}@${t.cx},${t.cy}`).join(' ')}` : '');
  const inSecret = (t) => L.secretZones.some((z) => inRect(t.cy * w + t.cx, [z.x0, z.y0, z.x1, z.y1]));
  const isKey = (t) => t.kind === 'item' && t.type.startsWith('key');
  console.log(`  (${foot.steps.map((q) => q.got.join(' + ')).join(', then ') || 'straight through'})`);
  // monsters up on a gallery only have to be in reach of a jumper: they can be shot from below
  const offFoot = L.things.filter((t) => (isKey(t) || (t.kind === 'monster' && placeOf(t) < N)) && !inSecret(t) && !foot.all[placeOf(t)]);
  ok(offFoot.length === 0, `${name}: every key and every monster on the ground can be reached on foot${list(offFoot)}`);
  const offJump = L.things.filter((t) => t.kind !== 'decor' && !inSecret(t) && !jump.all[placeOf(t)]);
  ok(offJump.length === 0, `${name}: everything outside the secret rooms is at most a jump and a pull-up away${list(offJump)}`);
  const hiddenPanels = L.panels.filter((p) => !(p.kind === 'target' || (p.kind === 'sign' && p.z > L.bed[p.front] + 1) ? map.sightOf(p).some((c) => foot.all[c]) : foot.all[map.frontOf(p)]));
  ok(hiddenPanels.length === 0, `${name}: every button, clue and notice can be got to (or seen) on foot${hiddenPanels.length ? ` (not: ${hiddenPanels.map((p) => `${p.kind}@${p.x},${p.y}`).join(' ')})` : ''}`);

  // the way out: the cells beside the exit switch, or the boss
  const goals = L.switches.length ? [...map.beside(L.switches[0].cell)].filter((c) => c < N && L.solid[c] === 0) : bosses.map(placeOf);
  ok(goals.some((c) => foot.seen[c]), `${name}: the ${L.switches.length ? 'exit switch' : 'boss'} can be reached on foot`);

  // At every stage of the level, and with the valves at every setting: from anywhere you can have got to, the exit must
  // still be possible. Places with a way there and back to the start need no looking at again.
  const states = [...jump.steps.map((q) => q.before), jump.state];
  for (const q of L.puzzles) {
    if (!q.wires) continue;
    const lamps = [...new Set(Object.values(q.wires).flat())];
    for (const { before } of jump.steps) {
      if (before.sig.has(q.out)) continue;
      for (let bits = 0; bits < 1 << lamps.length; bits++) states.push(map.newState({ keys: before.keys, sig: [...before.sig].filter((s) => !lamps.includes(s)).concat(lamps.filter((_, k) => bits & (1 << k))) }));
      for (const climb of [FOOT, JUMP]) {
        const r = map.valves(q, before, climb);
        ok(r.solved && !r.dead.length, `${name}: the valves can be solved ${climb === FOOT ? 'on foot' : 'by a jumper'}, whatever has been pulled already${r.dead.length ? ` (dead ends: ${r.dead.join(' | ')})` : ''}`);
      }
      break;
    }
  }
  const stuck = new Set();
  for (const base of states) {
    // with the secrets found too: a secret room must not be a trap either
    for (const st of [base, map.newState({ keys: base.keys, sig: base.sig, secrets: true })]) {
      const seen = map.flood(start, st, JUMP);
      const back = map.flood(start, st, JUMP, true);
      const fine = new Uint8Array(N * 2);
      for (let c = 0; c < N * 2; c++) {
        if (!seen[c] || back[c] || fine[c]) continue;
        const from = map.explore(c, st, JUMP);
        if (!goals.some((g) => from.seen[g])) {
          stuck.add(xy(c));
          continue;
        }
        const there = map.flood(c, st, JUMP);
        const here = map.flood(c, st, JUMP, true);
        for (let d = 0; d < N * 2; d++) if (there[d] && here[d]) fine[d] = 1;
      }
    }
  }
  ok(stuck.size === 0, `${name}: there is a way on from every pit, ledge and secret, at every one of ${states.length} stages${stuck.size ? ` (stuck at ${[...stuck].slice(0, 8).join(' ')})` : ''}`);

  // and nobody walks into something that takes a jump to get out of
  const trap = [];
  for (let c = 0; c < N * 2; c++) {
    if (!foot.seen[c] || trap.length > 7) continue;
    const from = map.flood(c, foot.state, FOOT);
    if (!goals.some((g) => from[g])) trap.push(xy(c));
  }
  ok(!trap.length, `${name}: everywhere you can walk to, you can walk on from${trap.length ? ` (not from ${trap.join(' ')})` : ''}`);

  // secret rooms: shut to a jumper who has not found their door (or worked the switch that opens it), then open. One that
  // neither opens is up a ledge that takes a blast or a long jump, which the movement checks really do.
  const lit = new Set(jump.state.sig);
  for (const g of L.gates) if (g.hidden) lit.delete(g.on);
  const unfound = map.flood(start, map.newState({ keys: jump.state.keys, sig: lit }), JUMP);
  const found = map.explore(start, map.newState({ secrets: true }), JUMP);
  for (const z of L.secretZones) {
    let leaked = 0;
    let cells = 0;
    let shown = 0;
    for (let c = 0; c < N; c++) {
      if (!inRect(c, [z.x0, z.y0, z.x1, z.y1]) || L.solid[c] !== 0) continue;
      const place = L.slab[c] && z.z > L.sLo[c] ? c + N : c;
      cells++;
      leaked += unfound[place];
      shown += found.all[place];
    }
    const how = z.how === 'open' ? 'is only out of sight' : shown === cells ? 'is shut until you find how to open it' : 'takes a harder jump than a climb';
    ok(cells > 0 && (z.how === 'open' ? shown === cells : leaked === 0 && (shown === cells || shown === 0)), `${name}: the secret at ${z.x0},${z.y0} ${how}${leaked && z.how !== 'open' ? ` (${leaked} cells leak)` : ''}`);
  }

  // ------------------------------------------------------------------------------------------ 3. ammunition
  for (let k = 0; k < BS.SKILLS.length; k++) {
    const sk = BS.SKILLS[k];
    const spawned = L.things.filter((t) => t.kind === 'monster' && t.tier <= sk.tier);
    const hp = spawned.reduce((n, m) => n + BS.ai.MON[m.type].hp, 0);
    const sp = supply(i, k);
    const clips = spawned.filter((m) => m.type === 'foreman').length * 10 * sk.ammo; // foremen drop a clip
    let dmg = 0;
    for (const a of Object.keys(DAMAGE)) {
      if (!sp.owned[WEAPON_OF[a]]) continue;
      dmg += (sp.start[a] + sp.got[a] + (a === 'bullets' ? clips : 0)) * DAMAGE[a];
    }
    ok(dmg >= hp * 1.5, `${name} on ${SKILL_NAMES[k]}: ${Math.round(dmg)} damage on offer for ${hp} hit points (${(dmg / hp).toFixed(1)}x, needs 1.5x)`);
  }
};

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
    p.z = p.pz = it.z;
    p.vz = 0;
    sim.tic({});
    sim.events.length = 0;
  }
  const got = {};
  for (const k of Object.keys(before)) got[k] = p.ammo[k] - before[k];
  return { start: before, got, owned: p.owned.slice() };
}

// ------------------------------------------------------------------------------------------------ 4. the bot
PARTS.god = (i) => {
  const bad = [];
  let runs = 0;
  for (let skill = 0; skill < BS.SKILLS.length; skill++) {
    for (const seed of [1, 2, 3]) {
      runs++;
      const r = playLevel(BS, i, { skill, seed, god: true, carry: BS.startKit(i), maxSeconds: 900 });
      if (!r.done) bad.push(`${SKILL_NAMES[skill]}/seed ${seed}: ${r.why}`);
    }
  }
  ok(bad.length === 0, `${i + 1}. ${BS.levels[i].name}: the bot, unkillable, finished ${runs - bad.length}/${runs} runs from the level-select kit${bad.length ? ` (${bad.join('; ')})` : ''}`);
};
PARTS.rookie = (i) => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const runs = seeds.map((seed) => playLevel(BS, i, { skill: 0, seed, god: false, carry: BS.startKit(i), maxSeconds: 400 }));
  const wins = runs.filter((r) => r.done).length;
  const need = i === last ? 4 : 5; // the boss may be harder
  ok(wins >= need, `${i + 1}. ${BS.levels[i].name}: the bot, mortal, won ${wins}/${seeds.length} on Rookie (needs ${need})`);
};
PARTS.chain = () => {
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
};
PARTS.same = () => {
  const again = () => playLevel(BS, last, { skill: 3, seed: 1, god: true, carry: BS.startKit(last), maxSeconds: 900 });
  const a = again();
  playLevel(BS, 1, { skill: 1, seed: 4, god: false, carry: BS.startKit(1), maxSeconds: 400 }); // other work in between
  const b = again();
  ok(a.tics === b.tics && a.done === b.done, `a run depends on its seed, not on what was played before: the boss level on Nightmare ends the same way twice (${a.tics} and ${b.tics} tics)`);
};

// ------------------------------------------------------------------------------------------------ 5. movement
PARTS.moves = () => {
  /** Pithead (or another level) with nobody in it, the player at (x, y, z) facing `angle` with a loaded thumper. */
  const at = (x, y, z, angle, god = true, level = 0) => {
    const sim = BS.makeSim(BS.levels[level], { skill: 1, seed: 1 });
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

  // two ledges that no climb reaches: a crate for a step up, and a long jump down the downcast
  const galleries = BS.levels.findIndex((l) => l.id === 'galleries');
  const hop = (y0, x0, z0, angle) => {
    ({ sim, p } = at(x0, y0, z0, angle, true, galleries));
    let up = false;
    tics(sim, 140, (i) => ((up = up || (p.ground && p.z >= 1.79)) ? {} : { ...fwd, jump: i % 24 < 14 }));
    return up;
  };
  ok(hop(22.5, 41.2, 0.25, 0) && !hop(15, 44.5, 0.25, SOUTH), 'the ledge at the end of the hunting hall is reached from the crate beside it, and not without it');
  const upcast = BS.levels.findIndex((l) => l.id === 'upcast');
  made = 0;
  for (const j of [2, 6, 10, 14, 18]) {
    ({ sim, p } = at(35.5, 20.5, 3.6, NORTH, true, upcast));
    let landed = false;
    tics(sim, 90, (i) => {
      landed = landed || (p.ground && p.x >= 35 && p.y > 10 && p.y < 13 && p.z >= 1.59);
      return landed ? {} : { ...fwd, jump: i >= j && i < j + 20 };
    });
    if (landed) made++;
  }
  ok(made >= 4, `a running jump down the downcast lands on the hidden ledge (${made} of 5)`);
};

// ------------------------------------------------------------------------------------------------ 6. machines
PARTS.machines = () => {
  const levelOf = (id) => BS.levels.find((l) => l.id === id);
  const begin = (id, god = true) => {
    const sim = BS.makeSim(levelOf(id), { skill: 1, seed: 1 });
    sim.monsters.length = 0;
    sim.god = god;
    return { sim, p: sim.player, M: sim.machines, L: sim.L };
  };
  const put = (p, x, y, z, angle = 0) => Object.assign(p, { x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, angle, pAngle: angle, pitch: 0, pPitch: 0, ground: true });
  const heard = [];
  const tics = (sim, n, cmd = {}) => {
    for (let i = 0; i < n; i++) {
      sim.tic(typeof cmd === 'function' ? cmd(i) : cmd);
      for (const e of sim.events) heard.push(e);
      sim.events.length = 0;
    }
  };
  /** Stand in front of a panel and use it. */
  const press = ({ sim, p, M, L }, id) => {
    const q = M.byId[id];
    const x = (q.front % L.w) + 0.5;
    const y = Math.floor(q.front / L.w) + 0.5;
    put(p, x, y, q.z, Math.atan2(q.y + 0.5 - y, q.x + 0.5 - x));
    tics(sim, 2, { use: true });
    tics(sim, 2);
  };
  const said = (re) => heard.some((e) => e.n === 'msg' && re.test(e.text));
  const doorAt = (L, x, y) => L.doors[L.doorAt[y * L.w + x] - 1];

  let g = begin('galleries');
  press(g, 'bellLamp');
  press(g, 'bellPick');
  ok(!g.M.on('winder') && g.M.byId.bellLamp.state === 0 && said(/sour note/), 'bells: a wrong one starts them over, and says so');
  for (const id of ['bellLamp', 'bellDrop', 'bellPick']) press(g, id);
  tics(g.sim, 40);
  ok(g.M.on('winder') && doorAt(g.L, 34, 18).open === 1, 'bells: in the order on the board they start the winder, and the gate opens');
  press(g, 'bellLamp');
  ok(g.M.on('winder') && g.M.byId.bellLamp.locked, 'bells: once solved, nothing you press undoes it');

  // a target is out of reach of a hand, but not of a bullet
  const bull = g.M.byId.bull;
  put(g.p, 28.5, 9.5, 1.5, 0);
  g.p.ground = false;
  g.p.weapon = 1;
  Object.assign(g.p.ws, { state: 'ready', y: 0 });
  g.p.pitch = g.p.pPitch = Math.atan2(bull.z + 0.5 - 1.5 - BS.MOVE.eye, 34 - 28.5);
  tics(g.sim, 3, { fire: true });
  ok(g.M.on('bull') && heard.some((e) => e.n === 'gong'), 'a target rings when it is shot');

  g = begin('upcast');
  put(g.p, 16.5, 32.5, 0.0);
  let top = 0;
  tics(g.sim, 70, () => ((top = Math.max(top, g.p.z)), {}));
  ok(top > 2.4 && top < 3.6, `a running fan throws you ${top.toFixed(1)} blocks up, past the 2.2 of the first ledge`);
  put(g.p, 14.5, 28.5, g.L.flo[28 * g.L.w + 14]);
  const from = g.p.z;
  tics(g.sim, 30);
  ok(Math.abs(g.p.z - from) < 0.01, 'a fan that is switched off leaves you where you are');
  for (const id of ['dampA', 'dampC', 'dampD']) press(g, id);
  tics(g.sim, 3);
  ok(g.M.on('fanThree') && g.M.byId.dampB.locked, 'dampers: set like the lamps on the far wall, they start fan three');

  g = begin('pump-rooms', false);
  const pool = g.L.pools[0];
  const [px, py] = [pool.cells[0] % g.L.w, Math.floor(pool.cells[0] / g.L.w)];
  put(g.p, px + 0.5, py + 0.5, pool.hi);
  tics(g.sim, 70);
  ok(g.p.health < 100, `a full basin burns (${100 - g.p.health} in two seconds)`);
  g.M.signals[pool.on] = true;
  tics(g.sim, 35 * 12);
  const health = g.p.health;
  tics(g.sim, 70);
  ok(pool.z === pool.lo && g.p.health === health && g.p.z < pool.hi - 0.5, `drained, it does not, and you are standing on its floor, ${(pool.hi - g.p.z).toFixed(1)} blocks down`);

  g = begin('stamp-mill', false);
  const stamp = g.L.crushers[0];
  put(g.p, (stamp.x0 + stamp.x1 + 1) / 2, (stamp.y0 + stamp.y1 + 1) / 2, stamp.bottom < 0 ? -1.5 : 0);
  const hold = { x: g.p.x, y: g.p.y };
  let hits = 0;
  let hp = 100;
  g.p.armor = 0;
  tics(g.sim, 35 * 7, () => {
    Object.assign(g.p, hold); // the belt would carry us off
    if (g.p.health < hp) hits++;
    hp = g.p.health;
    return {};
  });
  ok(hits >= 1 && g.p.health > 0, `a stamp hurts badly but one blow does not kill (${100 - g.p.health} lost to ${hits})`);
  const row = g.L.crushers.filter((q) => q.stop === 'halt');
  press(g, 'halt');
  tics(g.sim, 80);
  ok(row.length >= 5 && row.every((q) => q.k === 0) && g.M.on('halt'), `the stop cord holds all ${row.length} stamps of the long row up`);
  tics(g.sim, 35 * 12);
  ok(!g.M.on('halt') && heard.some((e) => e.n === 'tick'), 'and lets go again after its twelve seconds, ticking first');
  ok(doorAt(g.L, 4, 20).open === 0, 'the gate it opened has shut again');
  press(g, 'halt');
  tics(g.sim, 40);
  put(g.p, 4.5, 20.5, -1.5);
  tics(g.sim, 35 * 13);
  ok(doorAt(g.L, 4, 20).open === 1, 'unless you got through it in time: then it stays open');

  g = begin('stamp-mill');
  const tub = g.sim.decor.find((d) => d.rail);
  put(g.p, tub.x + 1, tub.y, tub.z, Math.PI);
  tics(g.sim, 35 * 9, { fwd: 1, run: true });
  ok(g.M.on('plateTub') && !g.M.on('chute'), 'a tub can be pushed along its rails onto the weighbridge, which is half of it');
  const plate = g.L.plates.find((q) => q.id === 'plateYou');
  put(g.p, plate.at[0] + 0.5, plate.at[1] + 0.5, g.L.flo[plate.cell]);
  tics(g.sim, 5);
  ok(g.M.on('chute'), 'standing on the other plate is the other half');

  g = begin('tally-house');
  const want = g.M.puzzles.find((q) => q.out === 'vault').set;
  const signs = g.L.panels.filter((q) => q.kind === 'sign' && q.dots).sort((a, b) => a.dots - b.dots);
  ok(signs.length === 4 && signs.every((q, k) => q.glyph === Object.values(want)[k]), 'the four signs in the offices spell the combination, in the order of their dots');
  for (const [id, v] of Object.entries(want)) while (g.M.byId[id].state !== v) press(g, id);
  tics(g.sim, 40);
  ok(g.M.on('vault') && doorAt(g.L, 24, 17).open === 1, 'and the dials set that way open the vault');

  g = begin('firedamp');
  g.sim.decor.length = 0; // no barrels for this first one
  put(g.p, 6.5, 20.4, 1.2, -Math.PI / 2);
  g.p.weapon = 0;
  Object.assign(g.p.ws, { state: 'ready', y: 0 });
  tics(g.sim, 60, { fire: true });
  const whole = doorAt(g.L, 6, 19).open === 0 && heard.some((e) => e.n === 'pick-wall');
  g = begin('firedamp');
  const wall = doorAt(g.L, 14, 39);
  put(g.p, 14.5, 34.4, 0, Math.PI / 2);
  g.p.weapon = 1;
  tics(g.sim, 200, { fire: true });
  ok(whole && wall.open === 1, 'a cracked wall shrugs off a pick, and comes down when the barrels beside it go up');
  const pit = g.L.pools[0];
  g.p.keys.cobalt = true;
  tics(g.sim, 35 * 15);
  ok(pit.z === pit.hi && g.L.hazard[pit.cells[0]] === 1, 'taking the cobalt key floods the old pit with slag');

  g = begin('deepest-shaft');
  g = { ...g, sim: BS.makeSim(levelOf('deepest-shaft'), { skill: 1, seed: 1 }) };
  const boss = g.sim.monsters.find((m) => m.def.boss);
  g.sim.monsters.length = 0;
  g.sim.monsters.push(boss);
  g.sim.god = true;
  const skip = g.sim.L.skips[0];
  Object.assign(boss, { x: skip.x + 0.5, y: skip.y + 0.5, z: g.sim.L.flo[skip.y * g.sim.L.w + skip.x] });
  const was = boss.hp;
  put(g.sim.player, skip.x + 0.5, skip.y + 6, boss.z);
  g.sim.machines.signals[skip.on] = true;
  tics(g.sim, 60);
  ok(was - boss.hp >= was * 0.08, `a skip dropped on the Mother Lode costs it ${was - boss.hp} of ${was}`);
};

// ------------------------------------------------------------------------------------------------ run one part, or all
const [part, arg] = process.argv.slice(2);
if (part) {
  PARTS[part](Number(arg));
  process.exit(failures ? 1 : 0);
}
const each = [...Array(levelCount).keys()];
const jobs = [['moves'], ['machines'], ...each.map((i) => ['level', i]), ...each.map((i) => ['god', i]), ['chain'], ...each.map((i) => ['rookie', i]), ['same']].map((args) => ({ args, out: '', code: null }));
const TITLES = { moves: 'movement', machines: 'the machines', level: 'the levels', god: 'the bot (god mode: proves routes, puzzles and doors)', chain: 'carrying a loadout from level to level', rookie: 'the bot on Rookie, no god mode (a careless player should still get through)', same: 'the same again' };
let next = 0;
let shown = 0;
function print() {
  for (; shown < jobs.length && jobs[shown].code !== null; shown++) {
    const { args, out, code } = jobs[shown];
    if (!shown || jobs[shown - 1].args[0] !== args[0]) console.log(TITLES[args[0]]);
    process.stdout.write(out);
    if (code !== 0) failures += Math.max(1, (out.match(/^ {2}FAIL/gm) || []).length);
  }
  if (shown < jobs.length) return;
  console.log(failures ? `\n${failures} check(s) failed` : '\nall level checks passed');
  process.exit(failures ? 1 : 0);
}
function startNext() {
  const job = jobs[next++];
  if (!job) return;
  const child = spawn(process.execPath, [__filename, ...job.args.map(String)]);
  for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (d) => (job.out += d));
  child.on('close', (code) => {
    job.code = code === null ? 1 : code;
    print();
    startNext();
  });
}
console.log(`${levelCount} levels`);
ok(levelCount >= 8, 'there are at least eight levels');
for (let k = 0; k < Math.max(1, Math.min(4, os.cpus().length)); k++) startNext();
