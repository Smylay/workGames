// Brinkhold's Magazine (stage D2b), headless in Node.
//   Crewless, powered, 3 power, 90 alloy, an ammunition store: 80 shells and 16 missiles, and nothing else. Haulers stock it (below the
//   guns' own requests). While it is working (built, switched on, powered, not stunned) it loads every gun within six cells (footprint
//   to footprint, the longer gap) a whole round at a time at 3 rounds a second scaled by power, the emptiest gun first (lowest id on a
//   tie). A gun with a stocked magazine in reach stops asking for hauling, and asks again when the shelf is empty or the magazine
//   stops. Haulers never take a round out of it, so it feeds nothing out of reach. Works touching it pass shells in.
// The standard AI does not research Ammunition Stores and none of its lists builds a magazine. Each rule has a check that fails with it taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-magazine] FAIL: ${msg}`);
    process.exit(1);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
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
  Object.assign(F.byId.get(F.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, missiles: 100, ore: 0, crystal: 10 });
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
  for (let k = 0; k < n; k++) built(B.addRoom(F, 'sentry', (k % 14) * 2, F.gal0 + 9 + Math.floor(k / 14)));
}
/** A hall with a magazine at column 4 (cols 4-5) on the walkable row g + 1, no crew, and a stocked shelf. Guns are added by the caller. */
function scene(opts = {}) {
  const { M, F, g } = hall(5);
  const mag = built(B.addRoom(F, 'magazine', 4, g + 1));
  if (opts.sentries) consumers(F, opts.sentries);
  mag.inv.shells = opts.shells == null ? 40 : opts.shells;
  mag.inv.missiles = opts.missiles || 0;
  return { M, F, g, mag };
}
const gun = (F, type, c, r) => built(B.addRoom(F, type, c, r));
const gunsFull = (g) => Object.keys(B.ROOMS[g.type].mag).every((k) => (g.inv[k] || 0) === B.ROOMS[g.type].mag[k]);

// ---- the node, the room and the lists
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const n = B.TECH.magazines;
  check(n.name === 'Ammunition Stores' && n.branch === 'industry' && n.needs.join() === 'armoury' && n.cost === 150 && n.legacy === 4 && n.unlocks.join() === 'magazine', 'Ammunition Stores should be a legacy-4 Industry node, 150 RP, needing Armoury Presses and unlocking just the magazine');
  check(!B.unlocked(F, 'magazine'), 'the magazine should be locked at the start');
  B.grantTech(F, ['magazines']);
  check(B.unlocked(F, 'magazine'), 'the magazine should open with its node');
  const r = B.ROOMS.magazine;
  check(r.name === 'Magazine' && r.cat === 'industry' && r.w === 2 && r.h === 1 && r.mount === 'inside' && r.crew === 0 && r.power === 3 && r.hp === 320 && r.armour === 4, 'the magazine should be a 2x1 inside, crewless, 3-power, 320 HP, armour 4 Industry room');
  check(Object.keys(r.cost).join() === 'alloy' && r.cost.alloy === 90, 'the magazine should cost 90 alloy');
  check(r.feed.range === 6 && r.feed.rate === 3 && r.feed.cap.shells === 80 && r.feed.cap.missiles === 16 && Object.keys(r.feed.cap).join() === 'shells,missiles', 'the magazine should feed 6 cells at 3 rounds a second and hold 80 shells and 16 missiles');
  check(B.BUILDABLE.includes('magazine') && B.ORDER.indexOf('magazine') === B.ORDER.indexOf('vault') + 1, 'the magazine should sit on the palette right after the vault');
  check(!B.AI_TECH.includes('magazines'), 'the AI should not research Ammunition Stores: it has no rule that builds a magazine');
  check(!B.AI_SCRIPT.includes('magazine') && !B.AI_LATE.includes('magazine'), 'no AI build list should hold the magazine');
  check(B.targetWeight(F, { type: 'magazine' }, 3) === 6, 'the magazine should weigh 6 for an enemy gun picking a mark');
}

// ---- feeding: whole rounds, at the feed rate, scaled by power, until the gun is full
{
  const { M, F, g, mag } = scene();
  const how = gun(F, 'howitzer', 6, g);
  run(M, 0.1);
  let whole = true;
  run(M, 3, () => {
    if (!Number.isInteger(how.inv.shells || 0) || !Number.isInteger(mag.inv.shells)) whole = false;
  });
  check(whole, 'rounds should move whole: neither shelf should ever hold a fraction');
  check(how.inv.shells + mag.inv.shells === 40, `a round should leave the shelf as it reaches the gun (${how.inv.shells} + ${mag.inv.shells})`);
  check(how.inv.shells >= 9 && how.inv.shells <= 10, `a magazine at full power should load 3 rounds a second: about 9 in 3 seconds (${how.inv.shells})`);
  run(M, 6);
  check(how.inv.shells === 16 && mag.inv.shells === 24 && mag.feedWhy === 'full', `it should stop when the gun is full (the howitzer holds 16): ${how.inv.shells} on the gun, ${mag.inv.shells} left, ${mag.feedWhy}`);
  check(mag.feed === 0, 'and the belt should read as idle once nothing moves');
}
{
  // power scales the rate: three more rooms asking for power leave it on 8 of 12, so 2 rounds a second
  const { M, F, g, mag } = scene({ sentries: 3 });
  const how = gun(F, 'howitzer', 6, g);
  run(M, 0.2);
  check(near(mag.eff, 8 / 12, 0.001), `setup: the magazine should run on 8 of 12 power (${mag.eff})`);
  const before = how.inv.shells || 0;
  run(M, 3);
  const moved = how.inv.shells - before;
  check(moved >= 5 && moved <= 6, `a magazine on two thirds power should load 2 rounds a second (${moved} in 3 seconds)`);
}

// ---- who it feeds first, and with what
{
  // two equal guns: the lowest id first, then they take turns
  const { M, F, g, mag } = scene();
  const a = gun(F, 'howitzer', 6, g);
  const b = gun(F, 'howitzer', 10, g);
  run(M, 0.4);
  check(a.inv.shells === 1 && !b.inv.shells, `with two empty guns the lowest id should be loaded first (${a.inv.shells}, ${b.inv.shells})`);
  check(mag.feed > 0.3 && mag.feed <= 0.6, `the belt should read as moving for 0.6 s after a round (${mag.feed})`);
  run(M, 0.3);
  check(a.inv.shells === 1 && b.inv.shells === 1, `and then the other (${a.inv.shells}, ${b.inv.shells})`);
}
{
  // the emptiest gun by share of its shelf, not the lowest id
  const { M, F, g, mag } = scene();
  const a = gun(F, 'howitzer', 6, g);
  const b = gun(F, 'howitzer', 10, g);
  a.inv.shells = 10;
  b.inv.shells = 4;
  run(M, 0.4);
  check(a.inv.shells === 10 && b.inv.shells === 5, `the emptier gun should be loaded first (${a.inv.shells}, ${b.inv.shells})`);
}
{
  // a gun that eats missiles gets none from a shelf of shells, and is left to the haulers
  const { M, F, g, mag } = scene({ shells: 40, missiles: 0 });
  const rack = gun(F, 'missile', 6, g);
  run(M, 3);
  check(!rack.inv.missiles && mag.inv.shells === 40 && mag.feedWhy === 'empty', `a missile rack should get nothing from a shelf with no missiles, and the belt should say empty (${rack.inv.missiles}, ${mag.inv.shells}, ${mag.feedWhy})`);
  mag.inv.missiles = 8;
  run(M, 3);
  check(rack.inv.missiles === 4 && mag.inv.missiles === 4 && mag.feedWhy === 'full', `with missiles on the shelf it should fill the rack to 4 (${rack.inv.missiles}, ${mag.inv.missiles}, ${mag.feedWhy})`);
}

{
  // by share of the shelf: a howitzer holds 16 and an autocannon 12, so 6 of 16 is emptier than 5 of 12 though it is the larger count
  const { M, F, g, mag } = scene();
  const a = gun(F, 'howitzer', 6, g);
  const b = gun(F, 'autocannon', 10, g);
  check(B.ROOMS.howitzer.mag.shells === 16 && B.ROOMS.autocannon.mag.shells === 12, 'setup: the howitzer should hold 16 and the autocannon 12');
  a.inv.shells = 6;
  b.inv.shells = 5;
  run(M, 0.4);
  check(a.inv.shells === 7 && b.inv.shells === 5, `the gun with the smaller share (6 of 16) should be loaded before the one with the smaller count (${a.inv.shells}, ${b.inv.shells})`);
}

// ---- reach: six cells, the longer gap, both ways
{
  const { M, F, g, mag } = scene();
  const inE = gun(F, 'autocannon', 11, g); // gap 11 - 5 = 6
  const outE = gun(F, 'autocannon', 12, g); // gap 7
  const inS = gun(F, 'autocannon', 4, g + 7); // gap 6 down
  const outS = gun(F, 'autocannon', 5, g + 8); // gap 7 down
  check(B.roomDist(mag, inE) === 6 && B.roomDist(mag, outE) === 7 && B.roomDist(mag, inS) === 6 && B.roomDist(mag, outS) === 7, 'setup: the four guns should sit 6, 7, 6 and 7 cells from the magazine');
  mag.inv.shells = 80;
  run(M, 20);
  check(inE.inv.shells === 12 && inS.inv.shells === 12, `guns six cells away, along or down, should be fed (${inE.inv.shells}, ${inS.inv.shells})`);
  check(!outE.inv.shells && !outS.inv.shells, `guns seven cells away should not (${outE.inv.shells}, ${outS.inv.shells})`);
  check(mag.inv.shells === 80 - 24, 'and the shelf should have paid for exactly the rounds fed');
}
{
  // and west of it, and above it: six cells in, seven out
  const { M, F, g } = hall(5);
  const mag = built(B.addRoom(F, 'magazine', 11, g + 1)); // cols 11-12
  const inW = gun(F, 'autocannon', 5, g + 1); // gap 11 - 5 = 6
  const outW = gun(F, 'autocannon', 4, g + 1); // gap 7
  const low = built(B.addRoom(F, 'magazine', 4, g + 9));
  const inN = gun(F, 'autocannon', 4, g + 3); // 6 rows above
  const outN = gun(F, 'autocannon', 0, g + 2); // 7 rows above (column 0, so the other magazine is 11 away)
  check(B.roomDist(mag, inW) === 6 && B.roomDist(mag, outW) === 7 && B.roomDist(low, inN) === 6 && B.roomDist(low, outN) === 7, 'setup: the four guns should sit 6, 7, 6 and 7 cells west and above');
  mag.inv.shells = 40;
  low.inv.shells = 40;
  run(M, 10);
  check(inW.inv.shells === 12 && inN.inv.shells === 12, `guns six cells away to the west or above should be fed (${inW.inv.shells}, ${inN.inv.shells})`);
  check(!outW.inv.shells && !outN.inv.shells, `guns seven cells away should not (${outW.inv.shells}, ${outN.inv.shells})`);
}
{
  // a gun beside it on the west side
  const { M, F, g, mag } = scene();
  const w = gun(F, 'autocannon', 0, g + 1);
  run(M, 6);
  check(w.inv.shells === 12, `a gun beside it on the west side should be fed (${w.inv.shells})`);
}

// ---- when it is not working it feeds nothing
for (const [what, stop] of [['switched off', (m) => (m.enabled = false)], ['stunned', (m) => (m.stun = 99)]]) {
  const { M, F, g, mag } = scene();
  const how = gun(F, 'howitzer', 6, g);
  run(M, 0.1);
  stop(mag);
  run(M, 5);
  check(!how.inv.shells && mag.feedWhy === 'off', `a ${what} magazine should feed nothing (${how.inv.shells}, ${mag.feedWhy})`);
}
{
  const { M, F, g } = hall(5);
  const mag = B.addRoom(F, 'magazine', 4, g + 1, 0); // on the plans
  mag.inv.shells = 40;
  const how = gun(F, 'howitzer', 6, g);
  run(M, 5);
  check(!how.inv.shells, 'a magazine on the plans should feed nothing');
}
{
  // an idle belt banks at most a round, so it cannot dump a gun full the moment one appears
  const { M, F, g, mag } = scene({ shells: 80 });
  run(M, 10);
  check(mag.feedWhy === 'none', `with no gun in reach the belt should say so (${mag.feedWhy})`);
  const how = gun(F, 'howitzer', 6, g);
  run(M, 1);
  check(how.inv.shells >= 3 && how.inv.shells <= 4, `a gun that appears after a long idle should be loaded at the feed rate, not all at once (${how.inv.shells} in a second)`);
}

// ---- the hauling: a stocked magazine in reach takes the gun off the haulers' list, an empty or stopped one does not
/** Hauls with a gun as their destination, counted over `secs`; ten hands and a stocked core. */
function haulsTo(opts) {
  const { M, F, g, mag } = scene({ shells: opts.shells });
  if (opts.sentries) consumers(F, opts.sentries);
  const how = gun(F, 'howitzer', opts.at == null ? 6 : opts.at, g);
  if (opts.setup) opts.setup(mag, how, F);
  if (opts.later) {
    run(M, 0.2); // a step as a working room, so it has staff and power when the change comes
    opts.later(mag, how, F);
  }
  F.byId.get(F.coreId).inv.shells = opts.core == null ? 600 : opts.core;
  for (let k = 0; k < 10; k++) B.addCrew(F, 12 + (k % 3), g + 1);
  let n = 0;
  run(M, opts.secs || 40, () => {
    for (const cr of F.crew) if (cr.job && cr.job.k === 'haul' && cr.job.room === how.id) n++;
  });
  return { n, mag, how, F, M };
}
{
  const bareGun = haulsTo({ shells: 0 });
  check(bareGun.n > 0, 'setup: a gun with an empty magazine in reach should still have shells hauled to it');
  const fed = haulsTo({ shells: 80 });
  check(fed.n === 0, `a gun with a stocked magazine in reach should have no hauler sent to it (${fed.n} haul steps)`);
  check(fed.how.inv.shells === 16, 'and the belt should have filled it');
  const off = haulsTo({ shells: 80, setup: (m) => (m.enabled = false) });
  check(off.n > 0, 'a switched-off magazine should not stop the haulers');
  const far = haulsTo({ shells: 80, at: 12 });
  check(far.n > 0, 'a magazine seven cells off should not stop the haulers');
  const stunned = haulsTo({ shells: 80, setup: (m) => (m.stun = 99) });
  check(stunned.n > 0, 'a stunned magazine should not stop the haulers');
  const plans = haulsTo({ shells: 80, setup: (m) => (m.built = false) });
  check(plans.n > 0, 'a magazine that is not built should not stop the haulers');
  const undone = haulsTo({ shells: 80, later: (m) => (m.built = false) });
  check(undone.n > 0, 'nor one that was working a moment ago and is on the plans again, though it still has staff and power');
  const dry = haulsTo({ shells: 3, secs: 60 });
  check(dry.how.inv.shells === 16, 'a gun the belt can only half fill should be topped up by the haulers once it runs dry');
  check(dry.n > 0, 'and they should be sent for it');
}
{
  // haulers never take a round out of a magazine, so a gun out of reach is not fed from it even when the core has none
  const h = haulsTo({ shells: 40, at: 12, core: 0 });
  check(h.mag.inv.shells === 40 && !h.how.inv.shells && h.n === 0, `nobody should carry a round out of the magazine (${h.mag.inv.shells} left, ${h.how.inv.shells} on the gun, ${h.n} hauls)`);
}

// ---- stocking it: haulers fill it to its shelf limits, a gun's own request comes first, and never past 80 or 16
{
  // the magazine asks at 400, a gun at 700 once the war is near (under 90 seconds of ceasefire left) and at 430 while it is far off
  const { M, F, g, mag } = scene({ shells: 0 });
  const how = gun(F, 'howitzer', 6, g);
  run(M, 1); // no hands, so nobody takes the jobs and the requests stand as they were made
  const ask = (room) => F.tasks.requests.find((r) => r.room === room.id && r.item === 'shells');
  check(ask(mag) && ask(mag).prio === 400 && ask(mag).need === 80, `the magazine should ask for its 80 shells at 400 (${JSON.stringify(ask(mag))})`);
  check(ask(how) && ask(how).prio === 700, `a gun should ask at 700 with no ceasefire left, above the magazine (${JSON.stringify(ask(how))})`);
  M.ceasefire = 200;
  run(M, 1);
  check(ask(how) && ask(how).prio === 430 && ask(mag).prio === 400, `and at 430 with a long ceasefire ahead, still above the magazine (${JSON.stringify(ask(how))})`);
}
{
  const { M, F, g, mag } = scene({ shells: 0 });
  F.byId.get(F.coreId).inv.shells = 600;
  F.byId.get(F.coreId).inv.missiles = 100;
  for (let k = 0; k < 10; k++) B.addCrew(F, 12 + (k % 3), g + 1);
  let most = 0;
  let mostM = 0;
  run(M, 150, () => {
    most = Math.max(most, mag.inv.shells || 0);
    mostM = Math.max(mostM, mag.inv.missiles || 0);
  });
  check(mag.inv.shells === 80 && most === 80, `haulers should fill the magazine to 80 shells and no further (${mag.inv.shells}, most ${most})`);
  check(mag.inv.missiles === 16 && mostM === 16, `and to 16 missiles and no further (${mag.inv.missiles}, most ${mostM})`);
  check(!mag.inv.alloy && !mag.inv.water && !mag.inv.food && !mag.inv.ore, 'and nothing else');
}
{
  // it is topped up in loads: nothing is carried for less than a quarter of the shelf (20 shells, 4 missiles), and a load is carried
  // when that much is gone
  const run1 = (shells, missiles) => {
    const { M, F, g, mag } = scene({ shells });
    mag.inv.missiles = missiles;
    F.byId.get(F.coreId).inv.shells = 600;
    F.byId.get(F.coreId).inv.missiles = 100;
    for (let k = 0; k < 6; k++) B.addCrew(F, 12 + (k % 3), g + 1);
    run(M, 30);
    return mag;
  };
  const topped = run1(61, 13);
  check(topped.inv.shells === 61 && topped.inv.missiles === 13, `a magazine 19 shells and 3 missiles short should not be topped up (${topped.inv.shells}, ${topped.inv.missiles})`);
  const low = run1(60, 12);
  check(low.inv.shells === 80 && low.inv.missiles === 16, `one 20 shells and 4 missiles short should be filled (${low.inv.shells}, ${low.inv.missiles})`);
  // a load is the most that is ever carried, so on a bigger shelf (200, a quarter of it 50) 25 short is still worth a trip
  B.ROOMS.magazine.feed.cap.shells = 200;
  try {
    const big = run1(175, 13);
    check(big.inv.shells === 200, `a shelf of 200 that is 25 short should be topped up: nothing waits for a quarter of the shelf past one load (${big.inv.shells})`);
    const near = run1(185, 13);
    check(near.inv.shells === 185, `and one 15 short should not (${near.inv.shells})`);
  } finally {
    B.ROOMS.magazine.feed.cap.shells = 80;
  }
}
{
  // works touching it pass shells straight in
  const { M, F, g, mag } = scene({ shells: 0 });
  const works = built(B.addRoom(F, 'shellworks', 6, g + 1)); // a 2x1 on the same row, touching
  works.inv.shells = 10;
  run(M, 1);
  check(mag.inv.shells > 0, `a shell works touching the magazine should pass shells into it (${mag.inv.shells})`);
}
{
  // a save keeps the shelf
  const { M, F, g, mag } = scene();
  const how = gun(F, 'howitzer', 6, g);
  run(M, 2);
  const M2 = B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
  const mag2 = M2.sides[0].rooms.find((r) => r.type === 'magazine');
  const how2 = M2.sides[0].rooms.find((r) => r.type === 'howitzer');
  check(mag2 && how2 && mag2.inv.shells === mag.inv.shells && how2.inv.shells === how.inv.shells, 'a saved game should keep the magazine\'s shelf and the gun\'s');
  run(M2, 4);
  check(how2.inv.shells === 16, 'and the belt should carry on feeding after a restore');
}

console.log('[brinkhold-magazine] ok');
