// Brinkhold's Training Yard (stage D2b), headless in Node.
//   Crewless, powered, 3 power, 120 alloy. While it is working (built, switched on, powered, not stunned) recruits drill in it instead
//   of the barracks's own ground, at twice the speed (scaled by power: 1 + eff, so a half-powered yard is still faster than the
//   barracks), and those who finish there are veterans: 40 more health (190, not 150), kept in a save. It needs a working Barracks to
//   draft at all. Yards do not stack. A yard that stops mid-drill sends the recruit back to start again at the barracks.
// The standard AI does not research Veteran Drill and none of its lists builds a yard. Each rule has a check that fails with it taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-yard] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;

/** Step the match for `secs`; `on(M, t)` runs after every step. */
function run(M, secs, on) {
  for (let t = 0; t < secs - 1e-9; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) on(M, t);
    M.events.length = 0;
  }
}
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};
/** A plain match: no AI, everything researched, stocked, no crew. */
function bare(seed) {
  const M = B.createMatch({ seed: seed || 5, diff: 'normal', ai: [], ceasefire: 0 });
  const F = M.sides[0];
  B.grantTech(F, 'all');
  Object.assign(F.byId.get(F.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, ore: 0, crystal: 10 });
  F.crew = [];
  return { M, F };
}
/** The hall carved west (two rows, columns 0 to 14, beams at 3 and 8) and a ladder up to the clifftop. */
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
  for (let r = B.SKY; r <= g; r++) {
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
/**
 * A hall with the barracks at column 4, ten hands at the east end and a garrison of one. `yards` lists the columns of built yards
 * (the first at 0 and a second at 9 keep clear of the beams), `unbuilt` a yard still on the plans.
 */
function scene(opts = {}) {
  const { M, F, g } = hall(5);
  const barracks = opts.barracks === false ? null : built(B.addRoom(F, 'barracks', 4, g));
  const yards = (opts.yards || []).map((c) => built(B.addRoom(F, 'yard', c, g)));
  if (opts.unbuilt) B.addRoom(F, 'yard', 0, g, 0); // on the plans, never finished: the hands are busy elsewhere
  if (opts.sentries) consumers(F, opts.sentries);
  run(M, 1);
  for (let k = 0; k < 10; k++) B.addCrew(F, 12 + (k % 3), g + 1);
  B.setGarrison(F, 1);
  return { M, F, g, barracks, yards };
}
/** Run until the first soldier exists (or `limit` seconds): { t, cr } with t -1 when none appeared. */
function untilSoldier(sc, limit) {
  let t = -1;
  run(sc.M, limit, (M, at) => {
    if (t < 0 && sc.F.crew.some((c) => c.sol)) t = at;
  });
  return { t, cr: sc.F.crew.find((c) => c.sol) };
}
/** Seconds of drill, as the sim counts them: from the first step a recruit has drilled to the step they are a soldier. { took, cr }. */
function drillTime(sc, limit) {
  let from = -1;
  let to = -1;
  run(sc.M, limit, (M, at) => {
    if (from < 0 && drilling(sc.F).some((c) => c.job.t > 0)) from = at;
    if (to < 0 && sc.F.crew.some((c) => c.sol)) to = at;
  });
  return { took: to < 0 || from < 0 ? -1 : to - from, cr: sc.F.crew.find((c) => c.sol) };
}
const drilling = (F) => F.crew.filter((c) => c.job && c.job.k === 'drill');

// ---- the node, the room and the lists
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const n = B.TECH.veterans;
  check(n.name === 'Veteran Drill' && n.branch === 'life' && n.needs.join() === 'drill' && n.cost === 150 && n.legacy === 4 && n.unlocks.join() === 'yard', 'Veteran Drill should be a legacy-4 Life node, 150 RP, needing the Drill Yard and unlocking just the yard');
  check(!B.unlocked(F, 'yard'), 'the yard should be locked at the start');
  B.grantTech(F, ['veterans']);
  check(B.unlocked(F, 'yard'), 'the yard should open with its node');
  const r = B.ROOMS.yard;
  check(r.name === 'Training Yard' && r.cat === 'life' && r.w === 3 && r.h === 2 && r.mount === 'inside' && r.crew === 0 && r.power === 3 && r.hp === 240 && r.armour === 1, 'the yard should be a 3x2 inside, crewless, 3-power, 240 HP, armour 1 Life room');
  check(Object.keys(r.cost).join() === 'alloy' && r.cost.alloy === 120 && r.yard.rate === 2, 'the yard should cost 120 alloy and drill at twice the speed');
  check(B.BUILDABLE.includes('yard') && B.ORDER.indexOf('yard') === B.ORDER.indexOf('barracks') + 1, 'the yard should sit on the palette right after the barracks');
  check(B.VET_HP === 40 && B.SOLDIER_HP === 150, 'a veteran should have 40 more than a soldier of 150');
  check(!B.AI_TECH.includes('veterans'), 'the AI should not research Veteran Drill: it has no rule that builds a yard');
  check(!B.AI_SCRIPT.includes('yard') && !B.AI_LATE.includes('yard'), 'no AI build list should hold the yard');
  check(B.targetWeight(F, { type: 'yard' }, 3) === 2, 'the yard should weigh 2 for an enemy gun picking a mark');
  const cr = { sol: 0 };
  check(B.maxHp(cr) === 100, 'a worker has 100 health');
  cr.sol = 1;
  check(B.maxHp(cr) === 150, 'a soldier has 150');
  cr.vet = 1;
  check(B.maxHp(cr) === 190, 'a veteran has 190');
  cr.sol = 0;
  check(B.maxHp(cr) === 100, 'a veteran flag on a worker changes nothing');
}

// ---- drilling in the barracks, then in a yard: the time, and who is a veteran
{
  const sc = scene();
  const got = drillTime(sc, 45);
  check(near(got.took, 30, 0.15), `the barracks should take 30 seconds to drill a recruit (${got.took})`);
  check(got.cr && !got.cr.vet && got.cr.hp === 150, `a barracks recruit should be an ordinary soldier of 150 (${got.cr && got.cr.hp})`);
}
{
  const sc = scene({ yards: [0] });
  check(sc.yards[0].stands && sc.yards[0].stands.length > 0, 'setup: the yard should have somewhere to stand');
  run(sc.M, 4);
  const d = drilling(sc.F);
  check(d.length === 1 && d[0].job.room === sc.yards[0].id, 'with a working yard the recruit should drill in it, not in the barracks');
  const got = drillTime(sc, 40);
  check(near(got.took, 15, 0.15), `a yard should drill a recruit in 15 seconds (${got.took})`);
  check(got.cr && got.cr.vet === 1 && got.cr.hp === 190 && B.maxHp(got.cr) === 190, `a yard recruit should be a veteran of 190 (${got.cr && got.cr.vet}, ${got.cr && got.cr.hp})`);
}
{
  // the speed is the room's own: a yard of rate 3 drills a recruit in 10 seconds, and on 57% power in 30 / (1 + 2 * 8/14) = 14 s
  const was = B.ROOMS.yard.yard.rate;
  B.ROOMS.yard.yard.rate = 3;
  try {
    const sc = scene({ yards: [0] });
    const got = drillTime(sc, 30);
    check(near(got.took, 10, 0.15), `a yard of rate 3 should drill a recruit in 10 seconds (${got.took})`);
    const sc2 = scene({ yards: [0], sentries: 3 });
    run(sc2.M, 1);
    const got2 = drillTime(sc2, 40);
    check(near(got2.took, 30 / (1 + (2 * 8) / 14), 0.2), `and on 8 of 14 power in 14 seconds (${got2.took})`);
  } finally {
    B.ROOMS.yard.yard.rate = was;
  }
}
{
  // two yards drill no faster than one
  const sc = scene({ yards: [0, 9] });
  const got = drillTime(sc, 40);
  check(near(got.took, 15, 0.15), `two yards should drill no faster than one (${got.took})`);
  check(got.cr && got.cr.vet === 1, 'and the recruit should be a veteran');
  check(sc.F.crew.filter((c) => c.sol).length === 1, 'the garrison quota of one should still hold');
}
{
  // power scales the speed: three more rooms asking for power leave the yard on 57%, so it drills 1.57 times as fast
  const sc = scene({ yards: [0], sentries: 3 });
  run(sc.M, 1);
  check(near(sc.yards[0].eff, 8 / 14, 0.001), `setup: the yard should run on 8 of 14 power (${sc.yards[0].eff})`);
  const got = drillTime(sc, 45);
  check(near(got.took, 30 / (1 + 8 / 14), 0.2), `a yard on 57% power should drill 1.57 times as fast: 19.1 seconds, not 15 or 30 (${got.took})`);
  check(got.cr && got.cr.vet === 1, 'and its recruit should still be a veteran');
}
function near(a, b, tol) {
  return Math.abs(a - b) <= tol;
}

// ---- a yard that is not working is not used, and one that stops mid-drill starts the recruit again at the barracks
{
  const sc = scene({ unbuilt: true });
  run(sc.M, 3);
  check(drilling(sc.F).length === 1 && drilling(sc.F)[0].job.room === sc.barracks.id, 'a yard still on the plans should not take recruits');
}
{
  const sc = scene({ yards: [0] });
  sc.yards[0].enabled = false;
  run(sc.M, 3);
  check(drilling(sc.F).length === 1 && drilling(sc.F)[0].job.room === sc.barracks.id, 'a switched-off yard should not take recruits');
}
{
  // the barracks's own drill stops when the barracks is switched off (the yard path is covered by the loop below)
  const sc = scene();
  run(sc.M, 10);
  check(drilling(sc.F).length === 1 && drilling(sc.F)[0].job.t > 5, `setup: the recruit should be well into the barracks drill (${drilling(sc.F).length && drilling(sc.F)[0].job.t})`);
  sc.barracks.enabled = false;
  run(sc.M, 1);
  check(drilling(sc.F).length === 0, 'a barracks switched off mid-drill should send the recruit back to work');
  const none = untilSoldier(sc, 40);
  check(none.t < 0, 'and nobody should finish drilling at a barracks that is off');
}
for (const [what, stop] of [['switched off', (y) => (y.enabled = false)], ['stunned', (y) => (y.stun = 99)]]) {
  const sc = scene({ yards: [0] });
  run(sc.M, 14);
  check(drilling(sc.F).length === 1 && drilling(sc.F)[0].job.room === sc.yards[0].id && drilling(sc.F)[0].job.t > 12, `setup: the recruit should be well into the yard drill (${drilling(sc.F).length && drilling(sc.F)[0].job.t})`);
  stop(sc.yards[0]);
  run(sc.M, 3);
  const d = drilling(sc.F);
  check(d.length === 1 && d[0].job.room === sc.barracks.id && d[0].job.t < 3, `a ${what} yard should send the recruit to the barracks to start again (${d.length && d[0].job.room}, t ${d.length && d[0].job.t})`);
  const early = untilSoldier(sc, 25);
  check(early.t < 0, `nothing drilled in a ${what} yard should carry over to the barracks`);
  const got = untilSoldier(sc, 12);
  check(got.cr && !got.cr.vet && got.cr.hp === 150, `a recruit finished at the barracks after a ${what} yard should be an ordinary soldier`);
}
{
  // the recruit is the hand nearest the yard, not the hand nearest the barracks: the lower id stands 2 cells from the barracks's first
  // stand (column 9) and 9 from the yard's (column 2), the other 4 from the barracks and 3 from the yard
  const { M, F, g } = hall(5);
  const bar = built(B.addRoom(F, 'barracks', 9, g)); // cols 9-12
  const yd = built(B.addRoom(F, 'yard', 0, g)); // cols 0-2
  run(M, 1);
  const far = B.addCrew(F, 11, g + 1);
  const near = B.addCrew(F, 5, g + 1);
  check(far.id < near.id, 'setup: the hand by the barracks should have the lower id');
  for (let k = 0; k < 3; k++) B.addCrew(F, 14, g + 1); // five hands, so a garrison of one is allowed
  B.setGarrison(F, 1);
  run(M, 6);
  const d = drilling(F);
  check(d.length === 1 && d[0] === near && d[0].job.room === yd.id, `the recruit should be the hand nearest the yard (${d.length && d[0].id}, near ${near.id}, far ${far.id})`);
}
{
  // the yard drills nobody without a barracks to muster at
  const sc = scene({ barracks: false, yards: [0] });
  run(sc.M, 40);
  check(drilling(sc.F).length === 0 && !sc.F.crew.some((c) => c.sol), 'a yard alone should not draft anyone');
}

// ---- a veteran in a save, and mending to 190
{
  const sc = scene({ yards: [0] });
  untilSoldier(sc, 25);
  check(JSON.stringify(B.serialise(sc.M)).includes('"vet":1'), 'a saved veteran should carry vet: 1');
  const M2 = B.restore(JSON.parse(JSON.stringify(B.serialise(sc.M))));
  const v = M2.sides[0].crew.find((c) => c.sol);
  check(v && v.vet === 1 && B.maxHp(v) === 190, 'a restored veteran should still have 190');
  const plain = scene();
  untilSoldier(plain, 33);
  check(!JSON.stringify(B.serialise(plain.M)).includes('"vet"'), 'a save with no veteran should not mention vet at all');
  check(B.restore(JSON.parse(JSON.stringify(B.serialise(plain.M)))).sides[0].crew.every((c) => !c.vet), 'and restore with none');
}
{
  // a veteran hurt below three quarters of 190 (142) walks to a cot and mends to 190, where a plain soldier at 130 is well enough to stay
  // out (112 is the line); unaided a veteran mends to 190 too, no more
  const { M, F, g } = hall(5);
  const sb = built(B.addRoom(F, 'sickbay', 0, g));
  run(M, 1);
  const a = B.addCrew(F, 1, g + 1);
  a.sol = 1;
  a.vet = 1;
  a.hp = 130;
  const plain = B.addCrew(F, 2, g + 1);
  plain.sol = 1;
  plain.hp = 130;
  run(M, 4);
  check(a.job && a.job.k === 'rest' && a.job.room === sb.id, 'a veteran at 130 is under three quarters of 190 and should be in a cot');
  check(!(plain.job && plain.job.k === 'rest' && plain.job.room === sb.id), 'a plain soldier at 130 is over three quarters of 150 and should stay out');
  run(M, 50);
  check(a.hp === 190, `a veteran in a cot should mend to 190 (${a.hp})`);
  const b = hall(5);
  const w = B.addCrew(b.F, 5, b.g + 1);
  w.sol = 1;
  w.vet = 1;
  w.hp = 150;
  run(b.M, 82);
  check(w.hp === 190, `a veteran with no sickbay should mend by half a point a second to exactly 190 (${w.hp})`);
}

console.log('[brinkhold-yard] ok');
