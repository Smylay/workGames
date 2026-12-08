// Brinkhold's soldiers, headless in Node: a barracks drills workers into soldiers, soldiers stay out of the
// workers' jobs, they defend the hold against raiders, and saves keep all of it.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-soldiers] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const stepFor = (M, secs) => {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    M.events.length = 0;
  }
};

/** A two-row hall left of the shaft, propped, joined to the first hall, with the stores as given. */
function hold(opts = {}) {
  const M = B.createMatch({ seed: opts.seed || 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  core.inv = { water: 150, food: 150, ore: 0, alloy: 200, shells: 24, missiles: 0, crystal: 0, ...(opts.inv || {}) };
  B.grantTech(F, 'all');
  while (F.crew.length < (opts.crew || 14)) B.addCrew(F, core.c, core.r + 1);
  const g = F.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  stepFor(M, 2);
  const barracks = opts.barracks === false ? null : B.addRoom(F, 'barracks', 0, g);
  stepFor(M, 2);
  return { M, F, core, g, barracks, floor: g + 1 };
}
const soldiers = (F) => F.crew.filter((c) => c.sol);

// ---- drilling: the quota is met, the kit is spent, and it takes the set time
{
  const h = hold();
  B.setGarrison(h.F, 2);
  const alloy0 = h.core.inv.alloy;
  const shells0 = h.core.inv.shells;
  stepFor(h.M, B.DRILL_TIME - 5);
  check(B.soldierCount(h.F) === 0, `nobody should be a soldier before the drill time (${B.soldierCount(h.F)})`);
  stepFor(h.M, 40);
  check(B.soldierCount(h.F) === 2, `the barracks should have drilled two soldiers (${B.soldierCount(h.F)})`);
  check(Math.round(alloy0 - h.core.inv.alloy) === 2 * B.KIT.alloy && Math.round(shells0 - h.core.inv.shells) === 2 * B.KIT.shells, `two soldiers should cost two kits: alloy ${alloy0}->${h.core.inv.alloy}, shells ${shells0}->${h.core.inv.shells}`);
  stepFor(h.M, 60);
  check(B.soldierCount(h.F) === 2, 'the garrison should stop at its quota');
  check(soldiers(h.F).every((c) => c.hp === B.SOLDIER_HP), 'a soldier should be at full soldier health');
  // Lower the quota: nobody is un-drafted, and nobody new is drilled.
  B.setGarrison(h.F, 0);
  stepFor(h.M, 40);
  check(B.soldierCount(h.F) === 2, 'lowering the quota should not discharge anyone');
  // Raise it again with an empty armoury: the kit is the limit.
  h.core.inv.alloy = 10;
  B.setGarrison(h.F, 4);
  stepFor(h.M, 80);
  check(B.soldierCount(h.F) === 2, `with no alloy for kit nobody more should be drilled (${B.soldierCount(h.F)})`);
  h.core.inv.alloy = 100;
  stepFor(h.M, 80);
  check(B.soldierCount(h.F) === 4, `once the stores can issue kit the garrison should fill (${B.soldierCount(h.F)})`);
}

// ---- a switched-off or missing barracks drills nobody
{
  const h = hold();
  h.barracks.enabled = false;
  B.setGarrison(h.F, 2);
  stepFor(h.M, 80);
  check(B.soldierCount(h.F) === 0, 'a switched-off barracks should drill nobody');
  const h2 = hold({ barracks: false });
  B.setGarrison(h2.F, 2);
  stepFor(h2.M, 80);
  check(B.soldierCount(h2.F) === 0, 'with no barracks nobody should be drilled');
}

// ---- the floor under drafting: workers never fall under four, or half the crew
{
  const h = hold({ crew: 8 });
  check(B.garrisonMax(h.F) === 4, `8 crew should allow 4 soldiers (${B.garrisonMax(h.F)})`);
  B.setGarrison(h.F, 99);
  h.core.inv.alloy = 300;
  h.core.inv.shells = 100;
  // New hands arrive while there are bunks, so the crew grows: the floor must hold at every moment, not only at the end.
  let top = 0;
  for (let t = 0; t < 400; t += 5) {
    stepFor(h.M, 5);
    const total = h.F.crew.length;
    top = Math.max(top, B.soldierCount(h.F));
    check(B.workerCount(h.F) >= Math.max(B.DRAFT_MIN, Math.ceil(total / 2)), `at ${t} s: ${B.workerCount(h.F)} workers of ${total} crew is under the floor`);
  }
  check(top >= 4, `with a huge quota the garrison should still reach the floor's limit (${top})`);
  const h2 = hold({ crew: 20 });
  check(B.garrisonMax(h2.F) === 10, `20 crew should allow 10 soldiers (${B.garrisonMax(h2.F)})`);
  const h3 = hold({ crew: 8 });
  while (h3.F.crew.length > 5) h3.F.crew.pop();
  check(B.garrisonMax(h3.F) === 1, `5 crew should allow 1 soldier (${B.garrisonMax(h3.F)})`);
}

// ---- a soldier does no worker's job: no post, no digging, building or hauling, and the hands the allocator sees are workers
{
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  core.inv = { water: 150, food: 150, ore: 60, alloy: 200, shells: 24, missiles: 0, crystal: 0 };
  B.grantTech(F, 'all');
  while (F.crew.length < 14) B.addCrew(F, core.c, core.r + 1);
  const g = F.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) for (let r = g; r <= g + 1; r++) { F.fix[idx(c, r)] = B.BEAM; F.fixHp[idx(c, r)] = B.FIX.beam.hp; }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  stepFor(M, 2);
  B.addRoom(F, 'barracks', 0, g);
  B.addRoom(F, 'foundry', 4, g + 1);
  B.addRoom(F, 'depot', 6, g + 1);
  // Soldiers by fiat: the first six crew, so the test does not depend on drilling.
  for (const cr of F.crew.slice(0, 6)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  // Work for the workers: dig some rock, plan a room.
  for (const c of [16, 17]) B.setMark(F, c, g + 1, true); // rock past the end of the starting hall, level with its floor
  const plan = B.placePlan(M, F, 'quarters', 6, g);
  const bad = [];
  let workerJobs = 0;
  for (let t = 0; t < 300; t += 0.5) {
    stepFor(M, 0.5);
    for (const cr of F.crew) {
      if (!cr.sol) {
        if (cr.job && ['dig', 'build', 'haul', 'op'].includes(cr.job.k)) workerJobs++;
        continue;
      }
      if (cr.post) bad.push(`post ${cr.post}`);
      if (cr.job && ['dig', 'build', 'haul', 'repair', 'op', 'drill'].includes(cr.job.k)) bad.push(`job ${cr.job.k}`);
      if (cr.carry) bad.push('carry');
    }
  }
  check(bad.length === 0, `a soldier should hold no post, carry nothing and do no work: ${[...new Set(bad)].join(', ')}`);
  check(workerJobs > 20, `the workers should have been working (${workerJobs} samples)`);
  check(F.stats.dug > 0, 'the workers should have dug the marked rock');
  check(plan.ok, 'the quarters blueprint should have been accepted');
}

// ---- soldiers eat, drink and sleep like anyone: twenty minutes on, none starve
{
  const h = hold({ inv: { water: 200, food: 200, alloy: 160, shells: 24 } });
  for (const cr of h.F.crew.slice(0, 5)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  stepFor(h.M, 20 * 60);
  check(B.soldierCount(h.F) === 5, `no soldier should have died in twenty minutes (${B.soldierCount(h.F)} of 5)`);
  const starving = soldiers(h.F).filter((c) => c.water <= 0 || c.food <= 0);
  check(starving.length === 0, `no soldier should be starving (${starving.length})`);
  check(soldiers(h.F).some((c) => c.rest > 0.1) && soldiers(h.F).every((c) => c.rest > 0), 'soldiers should be getting their sleep');
}

// ---- a raider the soldiers cannot reach (sealed in rock, off the walk graph) must not keep them from eating or sleeping
{
  const h = hold({ inv: { water: 200, food: 200, alloy: 160, shells: 24 } });
  for (const cr of h.F.crew.slice(0, 5)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  // A one-cell pocket deep in the rock with a floor: a cell crew can stand in, joined to nothing.
  const pocket = idx(20, h.g + 8);
  h.F.kind[pocket] = B.OPEN;
  h.F.ver++;
  h.F.walkDirty = true;
  h.F.structDirty = true;
  stepFor(h.M, 1);
  const rd = B.spawnRaider(h.M, h.F, 1, pocket);
  check(rd, 'a raider should fit in the sealed pocket');
  let slept = 0;
  for (let t = 0; t < 20 * 60; t += 1) {
    stepFor(h.M, 1);
    for (const cr of h.F.crew) if (cr.sol && cr.job && cr.job.k === 'rest' && cr.act === 'work') slept++;
    h.F.byId.get(h.F.coreId).inv.water = Math.max(h.F.byId.get(h.F.coreId).inv.water, 100); // keep the larder topped up: only the soldiers' habits are on trial
    h.F.byId.get(h.F.coreId).inv.food = Math.max(h.F.byId.get(h.F.coreId).inv.food, 100);
  }
  const starving = soldiers(h.F).filter((c) => c.water <= 0 || c.food <= 0);
  check(B.soldierCount(h.F) === 5 && starving.length === 0, `soldiers with an unreachable raider about should live (${B.soldierCount(h.F)} of 5, ${starving.length} starving)`);
  check(slept > 0, 'soldiers should still go to bed while an unreachable raider is in the hold');
  check(h.F.raid.length === 1, 'the sealed raider should still be there');
}

// ---- a recruit the stores cannot equip goes back to work: shells on a works' shelf are not kit, and nobody waits in the drill for ever
{
  const h = hold({ inv: { water: 150, food: 150, alloy: 300, shells: 0 } }); // 600 in a 400 store: nothing can be hauled in, so the shells stay on the shelf
  const works = B.addRoom(h.F, 'shellworks', 4, h.floor);
  works.inv.shells = 50;
  B.setGarrison(h.F, 2);
  let stuck = 0;
  for (let t = 0; t < 200; t += 1) {
    stepFor(h.M, 1);
    for (const cr of h.F.crew) if (cr.job && cr.job.k === 'drill' && cr.job.t > B.DRILL_TIME + 5) stuck++;
  }
  check(stuck === 0, `nobody should wait in the drill for kit that is not there (${stuck} samples)`);
  check(B.soldierCount(h.F) === 0, 'with no kit in the stores nobody should be made a soldier');
  check(h.F.crew.every((c) => c.water > 0 && c.food > 0), 'nobody should starve at the drill ground');
  // Put the shells in the store: now they are issued.
  h.core.inv.shells = 20;
  h.core.inv.water = 60;
  h.core.inv.food = 60;
  stepFor(h.M, 100);
  check(B.soldierCount(h.F) === 2, `with kit in the stores the garrison should fill (${B.soldierCount(h.F)})`);
}

// ---- a hold that lost every worker still gets new hands, even if soldiers fill the bunks' headcount
{
  const h = hold({ crew: 8, inv: { water: 0, food: 0, alloy: 100, shells: 24 } });
  for (const cr of h.F.crew.slice(0, 4)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  h.F.crew = h.F.crew.filter((c) => c.sol); // the workers are gone, and the stores are dry
  check(h.F.crew.length >= 3 && B.workerCount(h.F) === 0, 'setup: only soldiers are left');
  stepFor(h.M, 80);
  check(B.workerCount(h.F) >= 2, `a skeleton crew should turn up while there are no workers (${B.workerCount(h.F)})`);
}

// ---- defence: the same raid on the same hold, with and without a garrison
function raid(garrison) {
  const h = hold({ crew: 16, inv: { water: 150, food: 150, alloy: 300, shells: 60 } });
  B.addRoom(h.F, 'foundry', 4, h.floor);
  B.addRoom(h.F, 'depot', 6, h.floor);
  if (garrison) {
    B.setGarrison(h.F, garrison);
    stepFor(h.M, 100);
    check(B.soldierCount(h.F) === garrison, `setup: ${garrison} soldiers expected (${B.soldierCount(h.F)})`);
  } else stepFor(h.M, 100);
  const hall = h.floor;
  const crew0 = h.F.crew.length;
  const hp0 = h.F.rooms.map((r) => r.hp);
  for (let k = 0; k < 3; k++) B.spawnRaider(h.M, h.F, 1, idx(7, hall));
  check(h.F.raid.length === 3, 'three raiders should be in the hold');
  let cleared = -1;
  for (let t = 0; t < 120; t += 1) {
    stepFor(h.M, 1);
    if (cleared < 0 && !h.F.raid.length) cleared = t + 1;
  }
  return { raiders: h.F.raid.length, cleared, lost: crew0 - h.F.crew.length, died: h.F.stats.died, rooms: h.F.rooms.filter((r, k) => r.hp < hp0[k] - 1).length, h, soldiers: B.soldierCount(h.F) };
}
{
  const defended = raid(5);
  const open = raid(0);
  console.log(`[brinkhold-soldiers] raid on a hold with 5 soldiers: cleared in ${defended.cleared} s, ${defended.lost} crew lost; with none: ${open.raiders} raiders left, ${open.lost} crew lost, ${open.rooms} rooms hurt`);
  check(defended.raiders === 0, `five soldiers should clear three raiders (${defended.raiders} left)`);
  check(defended.cleared > 0 && defended.cleared < 40, `the raiders should fall inside 40 s (${defended.cleared})`);
  check(defended.lost <= 2, `a defended hold should lose at most two crew (${defended.lost})`);
  check(open.raiders > 0 && open.lost >= 4, `an undefended hold should lose workers to the raiders (${open.lost} lost, ${open.raiders} raiders left)`);
  check(open.lost > defended.lost + 2, 'the garrison should be what saved the crew');
}

// ---- raiders wreck rooms through the armour rule: a hit does damage minus armour, not the 15% floor
{
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const g = F.gal0;
  for (let r = g; r <= g + 2; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  F.ver++;
  F.walkDirty = true;
  F.structDirty = true;
  stepFor(M, 1);
  const vault = B.addRoom(F, 'vault', 2, g);
  F.crew = [];
  F.beds = 0;
  F.byId.get(F.coreId).enabled = true;
  stepFor(M, 1);
  const hp0 = vault.hp;
  const rd = B.spawnRaider(M, F, 1, vault.stands[0]);
  check(rd, 'a raider should spawn on the vault floor');
  rd.target = { k: 'room', id: vault.id };
  rd.think = 99;
  for (let t = 0; t < 10; t += 1 / 30) {
    B.step(M, 1 / 30);
    M.events.length = 0;
    F.crew = [];
    rd.think = 99;
    rd.target = { k: 'room', id: vault.id };
  }
  const lost = hp0 - vault.hp;
  const per = B.RAIDER_HIT - B.ROOMS.vault.armour;
  check(lost >= per * 8 && lost <= per * 11, `ten seconds of raider blows on a vault should cost about ${per * 10} hp, not the 15% floor (lost ${lost.toFixed(1)})`);
  check(B.ROOMS.vault.armour > 0 && lost > B.RAIDER_HIT * 0.15 * 12, 'armour should count in the numbers above');
}

// ---- raiders may take the core, and that ends the match for the hold that owned it; a core hit goes through its armour too
{
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  F.crew = [];
  stepFor(M, 1);
  F.crew = [];
  const hp0 = core.hp;
  const rd = B.spawnRaider(M, F, 1, core.stands[0]);
  check(rd, 'a raider should spawn on the core floor');
  const pin = () => {
    F.crew = [];
    rd.target = { k: 'room', id: core.id };
    rd.think = 99;
  };
  pin();
  for (let t = 0; t < 10; t += 1 / 30) {
    B.step(M, 1 / 30);
    M.events.length = 0;
    pin();
  }
  const lost = hp0 - core.hp;
  const per = B.RAIDER_HIT - B.ROOMS.core.armour;
  check(lost >= per * 8 && lost <= per * 11, `ten seconds of blows on the core should cost about ${per * 10} hp (lost ${lost.toFixed(1)})`);
  core.hp = 3;
  for (let t = 0; t < 5 && !M.over; t += 1 / 30) {
    B.step(M, 1 / 30);
    pin();
  }
  check(M.over && M.winner === 1, `a raider that destroys the core should win it for its side (over ${M.over}, winner ${M.winner})`);
}

// ---- raiders can be shot, killed by soldiers, and the match is not ended by them unless the core goes
{
  const h = hold();
  B.setGarrison(h.F, 3);
  stepFor(h.M, 100);
  B.spawnRaider(h.M, h.F, 1, idx(8, h.floor));
  let events = 0;
  for (let t = 0; t < 60 && h.F.raid.length; t += 1 / 30) {
    B.step(h.M, 1 / 30);
    for (const e of h.M.events) if (e.t === 'raiderDied') events++;
    h.M.events.length = 0;
  }
  check(!h.F.raid.length && events === 1, `one raider should die, once (${events})`);
  check(h.M.sides[1].stats.raidersLost === 1, 'the attacker should be told it lost a raider');
  check(!h.M.over, 'a dead raider should not end the match');
}

// ---- saves: soldiers, the quota and live raiders come back, and a save from before them restores
{
  const h = hold();
  B.setGarrison(h.F, 3);
  stepFor(h.M, 50); // some drilled, some still drilling
  B.spawnRaider(h.M, h.F, 1, idx(9, h.floor));
  stepFor(h.M, 1);
  h.F.raid[0].hp = 61;
  const save = JSON.parse(JSON.stringify(B.serialise(h.M)));
  check(save.v === 3, 'saves stay at version 3, or every old siege is dropped');
  const back = B.restore(save);
  const G = back.sides[0];
  check(B.soldierCount(G) === B.soldierCount(h.F), `soldiers ${B.soldierCount(h.F)} -> ${B.soldierCount(G)}`);
  check(G.garrison === 3, `the quota should survive (${G.garrison})`);
  check(G.raid.length === h.F.raid.length && G.raid[0].hp === 61 && G.raid[0].id === h.F.raid[0].id && G.raid[0].owner === 1, 'the raider should come back with its health');
  check(G.nextRaid === h.F.nextRaid, 'raider ids should carry on');
  stepFor(back, 60);
  check(G.raid.length === 0 && B.soldierCount(G) >= 2, `a restored hold should still defend itself (${G.raid.length} raiders, ${B.soldierCount(G)} soldiers)`);
  const old = JSON.parse(JSON.stringify(B.serialise(h.M)));
  for (const s of old.sides) {
    delete s.garrison;
    delete s.raid;
    delete s.nextRaid;
    for (const c of s.crew) delete c.sol;
  }
  const oldBack = B.restore(old);
  check(oldBack && oldBack.sides[0].garrison === 0 && oldBack.sides[0].raid.length === 0 && B.soldierCount(oldBack.sides[0]) === 0, 'a save from before soldiers should restore with none');
  stepFor(oldBack, 10);
}

// ---- the AI drills a small garrison once it has a barracks, and its soldiers are never put to work
{
  let drilled = 0;
  let withBarracks = 0;
  for (const seed of [3, 4]) {
    const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
    stepFor(M, 55 * 60);
    for (const F of M.sides) {
      if (!F.rooms.some((r) => r.built && B.ROOMS[r.type].drill)) continue;
      withBarracks++;
      drilled += B.soldierCount(F);
      check(B.soldierCount(F) <= 6 && B.workerCount(F) >= B.DRAFT_MIN, 'the AI garrison should stay small and leave the workers');
      check(F.crew.every((c) => !c.sol || (!c.post && !c.carry)), 'AI soldiers should do no work');
    }
  }
  check(withBarracks > 0, 'no AI hold built a barracks in 55 minutes');
  check(drilled > 0, `an AI hold with a barracks should have drilled soldiers (${drilled})`);
  console.log(`[brinkhold-soldiers] AI holds with a barracks: ${withBarracks}, soldiers drilled: ${drilled}`);
}
// ---- the AI counts soldiers as mouths to bed: with the bunks exactly full of crew and four of them soldiers, it must still plan more
{
  for (const seed of [4, 2]) {
    const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
    stepFor(M, 22 * 60);
    const F = M.sides[1];
    const core = F.byId.get(F.coreId);
    for (const cr of F.crew.slice(0, 4)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    while (F.crew.length < F.beds) B.addCrew(F, core.c, core.r + 1);
    const beds = F.beds;
    let planned = 0;
    for (let t = 0; t < 300; t += 5) {
      stepFor(M, 5);
      planned = Math.max(planned, F.plans.filter((p) => p.type === 'quarters' || p.type === 'barracks').length);
    }
    check(planned > 0 || F.beds > beds, `seed ${seed}: with full bunks (${beds}, ${B.soldierCount(F)} soldiers) the AI should plan more quarters`);
  }
}
console.log('[brinkhold-soldiers] ok');
