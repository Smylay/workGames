// Brinkhold's care rooms (stage D2a), headless in Node: the Sickbay and the Drone Bay.
//   Sickbay: crewless, powered. A hand or soldier hurt below three quarters of their health walks into a free cot (two a
//     sickbay) and mends 3 HP a second (2.5 from the ward at full power, scaled by power, on top of the usual half) until fully
//     well, a soldier to 150 and a worker to 100. Nobody goes during a raid, or ahead of a meal. A stopped, switched-off or
//     unpowered sickbay sends its patients back out. A soldier in a cot still answers a raider.
//   Drone Bay: crewless, powered. Mends the most damaged room (lowest share of its health, lowest id on a tie) within six cells
//     (Chebyshev, footprint to footprint) at 5 HP a second scaled by power, paying a 25th of an alloy an HP from the stores.
//     Leaves a room a crew member has claimed to mend. Idles with no alloy. Never touches rock, beams or ladders.
// The standard AI builds neither (the Turtle does: t-brinkhold-doctrines): no node is on its list and none of its build lists names them. Each has a check that fails with its rule taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-care] FAIL: ${msg}`);
    process.exit(1);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;

/** Step the match for `secs`; `on(M)` runs after every step. */
function run(M, secs, on) {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) on(M);
    M.events.length = 0;
  }
}
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};
/** A plain match: no AI, no crew, everything researched, stocked. */
function bare(seed) {
  const M = B.createMatch({ seed: seed || 3, diff: 'normal', ai: [], ceasefire: 0 });
  const F = M.sides[0];
  B.grantTech(F, 'all');
  Object.assign(F.byId.get(F.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, ore: 0, crystal: 10 });
  F.crew = [];
  return { M, F };
}
/** A hold with the hall carved west (two rows, beams at columns 3 and 8) and a ladder up to the clifftop. */
function hall(seed) {
  const { M, F } = bare(seed);
  const g = F.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  const cc = F.shaft + 1;
  for (let r = SKY; r <= g; r++) {
    F.kind[idx(cc, r)] = B.OPEN;
    F.rockHp[idx(cc, r)] = 0;
    F.fix[idx(cc, r)] = B.LADDER;
    F.fixHp[idx(cc, r)] = B.FIX.ladder.hp;
  }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  run(M, 2);
  return { M, F, g };
}
/** `n` unmanned 3-power rooms (sentry guns, no crew) in the rock below the hall: n * 3 of demand. */
function consumers(F, n) {
  for (let k = 0; k < n; k++) built(B.addRoom(F, 'sentry', (k % 14) * 2, F.gal0 + 4 + Math.floor(k / 14)));
}

// ---- the two nodes: gating, legacy, what hangs off what, and what the AI does with them
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const F = M.sides[0];
  for (const [type, node] of [['sickbay', 'medicine'], ['drone', 'drones']]) {
    check(!B.unlocked(F, type), `${type} should be locked at the start`);
    check(B.TECH[node].legacy === 4, `${node} should be legacy 4, so a save from before the tree never gets it free`);
    check(B.TECH[node].unlocks.join() === type, `${node} should unlock just the ${type}`);
    const room = B.ROOMS[type];
    check(Object.keys(room.cost).join() === 'alloy' && room.cost.alloy > 0, `${type} should cost alloy only`);
    check(room.crew === 0, `${type} should need no crew: a post would starve it of hands or park a hand beside empty cots`);
    check(B.BUILDABLE.includes(type) && B.ORDER.includes(type), `${type} should be on the build palette`);
    check(!B.AI_TECH.includes(node), `the AI should not research ${node}: it has no rule that builds it`);
    check(!B.AI_SCRIPT.includes(type) && !B.AI_LATE.includes(type), `no AI build list should hold the ${type}`);
  }
  check(B.TECH.medicine.branch === 'life' && B.TECH.medicine.needs.join() === 'hydroponics', 'Field Medicine hangs off Hydroponics in the life branch');
  check(B.TECH.drones.branch === 'engineering' && B.TECH.drones.needs.join() === 'batteries', 'Repair Drones hang off Battery Banks in the engineering branch');
  check(B.ROOMS.sickbay.power === 3 && B.ROOMS.drone.power === 4, 'the sickbay draws 3 power and the drone bay 4');
  check(B.ROOMS.sickbay.cat === 'life' && B.ROOMS.drone.cat === 'defence', 'sickbay in the life tab, drone bay in the defence tab');
}

// ---- the Sickbay
/** A hall with a Sickbay at its west end and the hurt standing near it: `[hp, soldier]` each. */
function ward(hurts, opts) {
  const { M, F, g } = hall();
  const sb = built(B.addRoom(F, 'sickbay', 0, g));
  run(M, 1); // its power and the task lists catch up before anyone is hurt, so the first thing a hurt hand sees is a working sickbay
  const crew = hurts.map(([hp, sol], k) => {
    const cr = B.addCrew(F, k % 3, g + 1);
    cr.hp = hp;
    if (sol) cr.sol = 1;
    return cr;
  });
  if (opts && opts.setup) opts.setup(F, M, g);
  return { M, F, g, sb, crew };
}
const inWard = (sb, cr) => !!(cr.job && cr.job.k === 'rest' && cr.job.room === sb.id);

{
  // a hurt worker walks in and mends at 3 HP a second: the ward's 2.5 and the usual half
  const { M, sb, crew } = ward([[40]]);
  const cr = crew[0];
  run(M, 3);
  check(inWard(sb, cr), 'a worker at 40 HP should walk into the Sickbay');
  check(cr.act === 'work', 'setup: the patient should have arrived and be lying in a cot');
  const h0 = cr.hp;
  run(M, 3);
  check(near((cr.hp - h0) / 3, 3, 0.1), `a patient should mend 3 HP a second (${(cr.hp - h0) / 3})`);
  // the control: no sickbay, the same worker mends at the usual half a point a second
  const { M: M2, F: F2, g } = hall();
  const lone = B.addCrew(F2, 1, g + 1);
  lone.hp = 40;
  run(M2, 3);
  const l0 = lone.hp;
  run(M2, 3);
  check(near((lone.hp - l0) / 3, 0.5, 0.05), `without a sickbay a hand should mend half a point a second (${(lone.hp - l0) / 3})`);
}
{
  // below three quarters of full health, and only then: 75 for a worker, 112.5 for a soldier
  for (const [label, sol, hp, goes] of [['worker', 0, 76, false], ['worker', 0, 74, true], ['soldier', 1, 114, false], ['soldier', 1, 110, true]]) {
    const { M, sb, crew } = ward([[hp, sol]]);
    run(M, 4);
    check(inWard(sb, crew[0]) === goes, `a ${label} at ${hp} HP should ${goes ? '' : 'not '}go to the Sickbay`);
  }
}
{
  // two cots: a third patient waits outside, and everyone is mended in the end
  const { M, sb, crew } = ward([[40], [40], [40]]);
  run(M, 4);
  check(crew.filter((cr) => inWard(sb, cr)).length === 2, 'a Sickbay should take two patients at once');
  check(sb.sleepers === 2, 'and count two');
  run(M, 70);
  check(crew.every((cr) => cr.hp > 99.9), `the third patient should get a cot once one is free (${crew.map((c) => Math.round(c.hp))})`);
}
{
  // nobody goes during a raid
  const { M, F, g, sb, crew } = ward([[40]]);
  check(B.spawnRaider(M, F, 1, idx(13, g + 1)), 'setup: a raider should land in the hall');
  run(M, 3);
  check(!inWard(sb, crew[0]), 'a hurt worker should not go to the Sickbay while a raider is in the hold');
  const { M: M2, sb: sb2, crew: crew2 } = ward([[40]]);
  run(M2, 3);
  check(inWard(sb2, crew2[0]), 'setup: with no raid the same worker goes');
}
{
  // a hurt hand at their post leaves it for a cot, and another hand takes the post
  const { M, F, g, sb } = ward([]);
  const fd = built(B.addRoom(F, 'foundry', 9, g + 1));
  run(M, 1);
  for (let k = 0; k < 6; k++) B.addCrew(F, 5 + (k % 3), g + 1);
  run(M, 3);
  const mate = F.crew.find((c) => c.post === fd.id);
  check(mate && fd.staff === 1, 'setup: a hand should hold the foundry post');
  mate.hp = 40;
  run(M, 8);
  check(inWard(sb, mate), 'a hurt hand at their post should leave it for a cot');
  check(mate.post === 0 && F.crew.some((c) => c !== mate && c.post === fd.id) && fd.staff === 1, `and the post should go to another hand while they mend (post ${mate.post}, staff ${fd.staff})`);
}
{
  // with every cot taken, a hurt hand stays at their post rather than walking off to nothing
  const { M, F, g, sb } = ward([[40], [40]]);
  const fd = built(B.addRoom(F, 'foundry', 9, g + 1));
  for (let k = 0; k < 5; k++) B.addCrew(F, 5 + (k % 3), g + 1);
  run(M, 3);
  const mate = F.crew.find((c) => c.post === fd.id);
  check(mate && sb.sleepers === 2, `setup: both cots should be taken and a hand posted (${sb.sleepers})`);
  mate.hp = 40;
  let off = 0;
  run(M, 4, () => {
    if (!(mate.job && mate.job.k === 'op')) off++;
  });
  check(off === 0, `a hurt hand should stay at their post while no cot is free (${off} steps away from it)`);
}
{
  // a cot nobody can walk to does not pull a hand off their post
  const { M, F, g } = hall();
  for (let r = g + 4; r <= g + 5; r++) for (let c = 0; c <= 2; c++) F.kind[idx(c, r)] = B.OPEN; // an island in the rock below the hall
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  built(B.addRoom(F, 'sickbay', 0, g + 4));
  const fd = built(B.addRoom(F, 'foundry', 9, g + 1));
  run(M, 1);
  for (let k = 0; k < 6; k++) B.addCrew(F, 5 + (k % 3), g + 1);
  run(M, 3);
  const mate = F.crew.find((c) => c.post === fd.id);
  check(mate && F.tasks.wards.length === 1, `setup: a hand posted, and a working sickbay on the island (${F.tasks.wards.length})`);
  mate.hp = 40;
  let off = 0;
  run(M, 4, () => {
    if (!(mate.job && mate.job.k === 'op')) off++;
  });
  check(off === 0, `a hurt hand should stay at their post when the only free cot is out of reach (${off} steps away from it)`);
}
{
  // a patient is not drafted to drill, and cannot be taken aboard a blimp
  const scene = (hp, sol) => {
    const { M, F, g } = hall();
    const sb = built(B.addRoom(F, 'sickbay', 0, g));
    built(B.addRoom(F, 'barracks', 4, g));
    run(M, 1);
    const cr = B.addCrew(F, 1, g + 1); // beside the sickbay and nearer the barracks than the rest
    for (let k = 0; k < 5; k++) B.addCrew(F, 10, g + 1);
    cr.hp = hp;
    if (sol) cr.sol = 1;
    run(M, 3);
    return { M, F, cr, sb };
  };
  const inCot = (sc) => !!(sc.cr.job && sc.cr.job.k === 'rest' && sc.cr.job.room === sc.sb.id);
  const hurtSoldier = scene(100, true);
  check(inCot(hurtSoldier), 'setup: the hurt soldier should be in a cot');
  check(B.boarders(hurtSoldier.F).indexOf(hurtSoldier.cr) < 0, 'a soldier in a sickbay cot should not be offered to a blimp');
  const fitSoldier = scene(150, true);
  check(B.boarders(fitSoldier.F).indexOf(fitSoldier.cr) >= 0, 'setup: a fit soldier beside the barracks is offered');
  const drafting = (hp) => {
    const sc = scene(hp, false);
    check(inCot(sc) === (hp < 75), `setup: the hand should be in a cot only when hurt (hp ${hp})`);
    B.setGarrison(sc.F, 1);
    run(sc.M, 6);
    return sc;
  };
  const fit = drafting(100);
  check(fit.cr.job && fit.cr.job.k === 'drill', `setup: with the garrison short the nearest fit hand should be drafted (${fit.cr.job && fit.cr.job.k})`);
  const hurt = drafting(40);
  check(inCot(hurt) && !hurt.cr.sol, `a hand in a cot should not be drafted (${hurt.cr.job && hurt.cr.job.k})`);
  check(hurt.F.crew.some((c) => c.job && c.job.k === 'drill'), 'setup: somebody else should have been drafted in the patient\'s place');
}
{
  // the nearest working sickbay
  const { M, F, g } = hall();
  const west = built(B.addRoom(F, 'sickbay', 0, g));
  const east = built(B.addRoom(F, 'sickbay', 10, g));
  run(M, 1);
  const w = B.addCrew(F, 1, g + 1);
  const e = B.addCrew(F, 11, g + 1);
  w.hp = 40;
  e.hp = 40;
  run(M, 2);
  check(w.job && w.job.room === west.id && e.job && e.job.room === east.id, 'a hurt hand should go to the nearer of two sickbays');
}
{
  // a meal comes first: hungry or thirsty crew eat or drink before they lie down
  for (const [need, job] of [['food', 'eat'], ['water', 'drink']]) {
    const { M, sb, crew } = ward([[40]]);
    crew[0][need] = 0.2;
    run(M, 3);
    check(crew[0].job && crew[0].job.k === job, `a hurt ${need === 'food' ? 'hungry' : 'thirsty'} hand should go and ${job} first (${crew[0].job && crew[0].job.k})`);
    check(sb.sleepers === 0, `and not take a cot while ${need === 'food' ? 'hungry' : 'thirsty'}`);
  }
}
{
  // a sickbay that stops sends its patient out; when it works again they come back
  for (const how of ['switched off', 'stopped']) {
    const { M, F, sb, crew } = ward([[40]]);
    const cr = crew[0];
    run(M, 4);
    check(inWard(sb, cr), `setup (${how}): the patient should be in a cot`);
    if (how === 'switched off') sb.enabled = false;
    else sb.stun = 14;
    run(M, 1);
    check(!inWard(sb, cr), `a ${how} Sickbay should send its patient back out`);
    // (a hand who walks in and straight out again within a step is never seen in a cot, so look at the list they choose from)
    check(F.tasks.wards.length === 0, `and should not be offered to the next patient (${F.tasks.wards.length} listed)`);
    const h0 = cr.hp;
    let back = 0;
    run(M, 10, () => {
      if (inWard(sb, cr)) back++; // a hand left idle looks for work every few seconds: ten of them is a few looks
    });
    check(back === 0, `a ${how} Sickbay should not draw its patient back in (${back} steps in a cot)`);
    check(near((cr.hp - h0) / 10, 0.5, 0.05), `and the patient should mend at the usual half a point a second (${(cr.hp - h0) / 10})`);
    if (how === 'switched off') sb.enabled = true;
    run(M, 10);
    check(inWard(sb, cr), `once the Sickbay works again the patient should go back (${how})`);
  }
}
{
  // short of power, it works slower: 8 supply against 15 demand is 8/15 of the ward's 2.5, plus the usual half
  const { M, F, sb, crew } = ward([[40]], { setup: (F2) => consumers(F2, 4) });
  run(M, 3);
  check(near(F.power.supply, 8, 0.01) && near(F.power.demand, 15, 0.01), `setup: the hold should be short of power (${F.power.supply} against ${F.power.demand})`);
  check(inWard(sb, crew[0]), 'setup: the patient should be in a cot');
  const h0 = crew[0].hp;
  run(M, 3);
  const want = 2.5 * (8 / 15) + 0.5;
  check(near((crew[0].hp - h0) / 3, want, 0.1), `a half-powered Sickbay should mend ${Math.round(want * 100) / 100} HP a second (${(crew[0].hp - h0) / 3})`);
}
{
  // a soldier in a cot still answers a raider
  const { M, F, g, sb, crew } = ward([[100, 1]]);
  run(M, 3);
  check(inWard(sb, crew[0]), 'setup: the soldier should be in a cot');
  B.spawnRaider(M, F, 1, idx(10, g + 1));
  run(M, 3);
  check(!inWard(sb, crew[0]), 'a soldier should leave the Sickbay for a raider it can reach');
  const { M: M2, sb: sb2, crew: crew2 } = ward([[100, 1]]);
  run(M2, 6);
  check(inWard(sb2, crew2[0]), 'setup: without a raider the soldier stays in the cot');
  // and one at their elbow, at once
  const { M: M3, F: F3, sb: sb3, crew: crew3 } = ward([[100, 1]]);
  run(M3, 3);
  check(inWard(sb3, crew3[0]), 'setup: the soldier should be in a cot');
  check(B.spawnRaider(M3, F3, 1, crew3[0].at + 1) || B.spawnRaider(M3, F3, 1, crew3[0].at - 1), 'setup: a raider should land beside the cot');
  run(M3, 0.2);
  check(!inWard(sb3, crew3[0]), 'a soldier with a raider at their elbow should leave the cot at once');
}
{
  // they stay until fully well: a worker to 100, a soldier to 150
  for (const [label, sol, hp, full] of [['worker', 0, 40, 100], ['soldier', 1, 100, 150]]) {
    const { M, sb, crew } = ward([[hp, sol]]);
    run(M, 6);
    check(inWard(sb, crew[0]), `setup: the ${label} should be in a cot`);
    run(M, 60);
    check(!inWard(sb, crew[0]) && !crew[0].job, `a ${label} should leave the Sickbay once well`);
    check(near(crew[0].hp, full, 0.01), `a ${label} should be mended to ${full} (${crew[0].hp})`);
  }
  // and with no sickbay at all, the usual half a point caps at the same two numbers
  const { M, F, g } = hall();
  const w = B.addCrew(F, 1, g + 1);
  const s = B.addCrew(F, 2, g + 1);
  s.sol = 1;
  w.hp = 90;
  s.hp = 140;
  run(M, 30);
  check(near(w.hp, 100, 0.01) && near(s.hp, 150, 0.01), `unaided, a worker should mend to 100 and a soldier to 150 (${w.hp}, ${s.hp})`);
}
{
  // a save in the middle of a stay: the patient walks back in
  const { M, sb, crew } = ward([[40]]);
  run(M, 4);
  check(inWard(sb, crew[0]), 'setup: the patient should be in a cot');
  const M2 = B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
  const F2 = M2.sides[0];
  const sb2 = F2.rooms.find((r) => r.type === 'sickbay');
  const p2 = F2.crew.find((c) => c.id === crew[0].id);
  check(sb2 && p2, 'setup: the restored hold should have the Sickbay and the patient');
  run(M2, 6);
  check(inWard(sb2, p2), 'a patient in a saved game should go back to the Sickbay');
}

// ---- the Drone Bay
/** A hall with a Drone Bay at its west end (columns 0 and 1, on the floor row). */
function bay(at) {
  const { M, F, g } = hall();
  const dr = built(B.addRoom(F, 'drone', at || 0, g + 1));
  const hurt = (type, c, r, frac) => {
    const o = built(B.addRoom(F, type, c, r));
    o.hp = B.ROOMS[type].hp * frac;
    return o;
  };
  return { M, F, g, dr, hurt, core: F.byId.get(F.coreId) };
}
{
  // 5 HP a second, 25 HP to the alloy, and it stops at full health
  const { M, dr, hurt, core } = bay();
  const lab = hurt('lab', 4, 10, 0.25);
  const h0 = lab.hp;
  const a0 = core.inv.alloy;
  run(M, 4);
  check(dr.mend === lab.id, 'the bay should say which room it is mending');
  check(near(lab.hp - h0, 20, 1), `a drone bay should mend 5 HP a second (${(lab.hp - h0) / 4})`);
  check(near((a0 - core.inv.alloy) * 25, lab.hp - h0, 0.5), `and pay a 25th of an alloy an HP (${(a0 - core.inv.alloy) * 25} HP for ${lab.hp - h0})`);
  run(M, 60);
  check(lab.hp === B.ROOMS.lab.hp, `it should stop at full health (${lab.hp})`);
  check(dr.mend === 0 && dr.mendWhy === 'nothing', 'and say it has nothing to mend');
  check(near((a0 - core.inv.alloy) * 25, B.ROOMS.lab.hp - h0, 0.5), 'having spent only what the repair needed');
}
{
  // alone and hurt, it mends itself (a fresh hold: after a minute a new hand has arrived and would claim the job)
  const { M, dr } = bay();
  dr.hp = 80;
  run(M, 5);
  check(near(dr.hp, 105, 2), `a hurt drone bay with nothing else to mend should mend itself (${dr.hp})`);
}
{
  // the most damaged room by share of its health: not the lowest HP, not the most missing
  const { M, dr, hurt } = bay();
  const lab = hurt('lab', 4, 10, 0.4); // 64 of 160: the lowest share
  const line = hurt('assembly', 0, 13, 0.45); // 135 of 300: the most missing, 165
  const mast = hurt('beacon', 6, 10, 0.9); // 54 of 60: the lowest HP
  const [l0, a0, m0] = [lab.hp, line.hp, mast.hp];
  run(M, 1);
  check(lab.hp > l0 + 4 && line.hp === a0 && mast.hp === m0, `the lowest share of health should be mended first (lab ${lab.hp - l0}, line ${line.hp - a0}, mast ${mast.hp - m0})`);
  check(dr.mend === lab.id, 'and named');
}
{
  // a tie goes to the lowest id
  const { M, hurt } = bay();
  const first = hurt('lab', 4, 10, 0.5);
  const second = hurt('lab', 6, 10, 0.5);
  run(M, 1 / 30); // one step: the first it touches leads, so after a longer wait the two share it
  check(first.hp > 80 && second.hp === 80, `on equal shares the older room should be mended first (${first.hp}, ${second.hp})`);
}
{
  // the range edge: six cells from footprint to footprint, every way round, corners as the longest side
  const reach = (c, r, at) => {
    const { M, hurt } = bay(at);
    const lab = hurt('lab', c, r, 0.5);
    run(M, 2);
    return lab.hp > 80.5;
  };
  const g = B.createMatch({ seed: 3, diff: 'normal', ai: [] }).sides[0].gal0;
  check(reach(7, g + 1), 'a room six cells east should be in reach');
  check(!reach(8, g + 1), 'a room seven cells east should not');
  check(reach(0, g + 7), 'a room six cells south should be in reach');
  check(!reach(0, g + 8), 'a room seven cells south should not');
  check(reach(4, g - 5), 'a room six cells north should be in reach');
  check(!reach(4, g - 6), 'a room seven cells north should not');
  check(reach(5, g + 7), 'a room four cells east and six south should be in reach: the longer side counts');
  check(!reach(5, g + 8), 'and four east and seven south should not');
  check(reach(3, g + 1, 10), 'a room six cells west should be in reach');
  check(!reach(2, g + 1, 10), 'a room seven cells west should not');
}
{
  // a room a crew member has claimed is left to them
  const { M, F, hurt, dr } = bay();
  const mine = hurt('lab', 4, 10, 0.3);
  const other = hurt('lab', 6, 10, 0.6);
  F.claims.set(`r${mine.id}`, 999);
  const [m0, o0] = [mine.hp, other.hp];
  run(M, 1);
  check(mine.hp === m0 && other.hp > o0 + 4 && dr.mend === other.id, 'a drone bay should leave a claimed room alone and mend the next');
  F.claims.delete(`r${mine.id}`);
  run(M, 1);
  check(mine.hp > m0 + 4, 'and take it up again when the claim is dropped');
}
{
  // with a crew member about: the two never work one room at once, and the room still comes right
  const run1 = (drone) => {
    const { M, F, g } = hall();
    const dr = drone ? built(B.addRoom(F, 'drone', 0, g + 1)) : null;
    const lab = built(B.addRoom(F, 'lab', 4, g + 1));
    lab.hp = 40;
    B.addCrew(F, 6, g + 1);
    let claimed = 0;
    let both = 0;
    let droned = 0;
    run(M, 30, () => {
      const c = F.claims.has(`r${lab.id}`);
      if (c) claimed++;
      if (dr && dr.mend === lab.id) droned++;
      if (c && dr && dr.mend === lab.id) both++;
    });
    return { hp: lab.hp, claimed, both, droned };
  };
  const solo = run1(false);
  const duo = run1(true);
  check(solo.hp === B.ROOMS.lab.hp && solo.claimed > 0, `setup: a crew member alone should mend the lab (${solo.hp}, claimed ${solo.claimed})`);
  check(duo.claimed > 0 && duo.droned > 0, `setup: both should get a turn (claimed ${duo.claimed}, drone ${duo.droned})`);
  check(duo.both === 0, `a drone must never mend a room a crew member has claimed (${duo.both} steps)`);
  check(duo.hp === B.ROOMS.lab.hp, 'and the lab should end up whole');
}
{
  // alloy limits it: below the repair reserve (REPAIR_KEEP in the stores) it leaves every room but the core alone,
  // and with a good stock it runs at its own speed again
  const { M, dr, hurt, core } = bay();
  const lab = hurt('lab', 4, 10, 0.25);
  core.inv.alloy = 0;
  run(M, 4);
  check(lab.hp === 40 && dr.mendWhy === 'keep', `with empty stores a drone bay should leave the lab alone and say it is keeping the reserve (${lab.hp}, ${dr.mendWhy})`);
  core.inv.alloy = 200;
  run(M, 1); // the stores' totals are counted on the next look
  const h0 = lab.hp;
  run(M, 4);
  check(near(lab.hp - h0, 20, 1) && dr.mendWhy === '', `and with alloy in the stores it should be back to 5 HP a second (${(lab.hp - h0) / 4}, ${dr.mendWhy})`);
}
{
  // the core is mended below the reserve too, but only as fast as the 0.15 a second the core scrapes together pays for (3.75 HP a second at most)
  const { M, dr, core } = bay(12); // within its 6 cells of the core
  core.hp = B.ROOMS.core.hp * 0.5;
  const h0 = core.hp;
  core.inv.alloy = 0;
  run(M, 4);
  check(core.hp > h0, `setup: the core\u2019s scrap should let the drone bay mend the core a little (${core.hp - h0} HP, ${dr.mendWhy})`);
  check(core.hp - h0 <= 4 * 0.15 * 25 + 1, `with empty stores a drone bay can mend the core no more than the scrap pays for (${core.hp - h0} HP in 4 s)`);
}
{
  // a bay that cannot pay for a step says it is short of alloy, not that it has nothing to do
  const { M, F, dr, core } = bay(12);
  core.hp = B.ROOMS.core.hp * 0.5;
  core.inv.alloy = 0;
  let short = 0;
  run(M, 4, () => {
    if (dr.mendWhy === 'alloy') short++;
    core.inv.alloy = Math.min(core.inv.alloy, 0.001); // keep it dry: the scrap only just covers a step
  });
  check(short > 0, 'a drone bay that cannot pay for a step should say it is short of alloy');
}
{
  // power: half of it, half the speed; none of it, none at all
  const { M, F, dr, hurt } = bay();
  consumers(F, 4);
  const lab = hurt('lab', 4, 10, 0.25);
  run(M, 1);
  check(near(F.power.supply, 8, 0.01) && near(F.power.demand, 16, 0.01), `setup: the hold should run at half power (${F.power.supply} against ${F.power.demand})`);
  const h0 = lab.hp;
  run(M, 4);
  check(near((lab.hp - h0) / 4, 2.5, 0.15), `at half power a drone bay should mend 2.5 HP a second (${(lab.hp - h0) / 4})`);
  for (const how of ['switched off', 'stopped']) {
    const t = bay();
    const target = t.hurt('lab', 4, 10, 0.25);
    if (how === 'switched off') t.dr.enabled = false;
    else t.dr.stun = 30;
    run(t.M, 3);
    check(target.hp === 40 && t.dr.mend === 0, `a ${how} drone bay should mend nothing (${target.hp}, mending ${t.dr.mend})`);
  }
}
{
  // nothing unbuilt either way: an unbuilt bay does no mending, and a room still going up is not mended
  const { M, F, g, hurt } = bay();
  const sitting = B.addRoom(F, 'drone', 4, g + 1, 0); // never finished
  const lab = hurt('lab', 8, 10, 0.25);
  F.rooms.find((r) => r.type === 'drone' && r.built).enabled = false; // the finished bay is off: only the unbuilt one could act
  run(M, 3);
  check(lab.hp === 40 && sitting.mend === 0, `a bay still being built should mend nothing (${lab.hp})`);
  const { M: M2, F: F2, g: g2 } = bay();
  const raw = B.addRoom(F2, 'lab', 4, g2 + 1, 0);
  raw.hp = 40;
  run(M2, 3);
  check(raw.hp === 40, `a room still being built should not be mended (${raw.hp})`);
}
{
  // it mends rooms only: a cracked beam in range is left for the crew
  const { M, F, g } = bay();
  F.fixHp[idx(3, g + 1)] = 10;
  run(M, 3);
  check(F.fixHp[idx(3, g + 1)] === 10, 'a drone bay should not mend a beam');
}

// ---- what enemy guns make of them: a drone bay is a worthwhile mark, a sickbay a poor one
{
  const aimed = (foeRooms) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    const A = M.sides[1];
    B.grantTech(F, 'all');
    foeRooms.forEach((type) => {
      const s = B.ROOMS[type];
      const r = B.addRoom(A, type, A.face[A.gal0 - SKY] - s.w, A.gal0 + foeRooms.indexOf(type) * 3);
      check(r, `setup: could not place a ${type} on the foe`);
      built(r);
    });
    const mortar = built(B.addRoom(F, 'incendiary', F.landEdge - 1, SKY - 1));
    B.resolveTarget(M, F, mortar);
    const o = A.rooms.find((r) => r.id === mortar.seekTgt);
    return o ? o.type : null;
  };
  check(aimed(['grapple', 'drone']) === 'drone', 'an unmarked gun should prefer a Drone Bay to a Grapple Arm');
  check(aimed(['foundry', 'drone']) === 'drone', 'and to a Foundry');
  check(aimed(['drone', 'flak']) === 'flak', 'but a Flak point to a Drone Bay');
  check(aimed(['plate', 'sickbay']) === 'sickbay', 'a Sickbay is still a better mark than a plate');
  check(aimed(['quarters', 'sickbay']) === 'quarters' && aimed(['sickbay', 'quarters']) === 'quarters', 'but a poorer one than a room with no weight of its own, whichever is nearer');
}

console.log('[brinkhold-care] ok');
