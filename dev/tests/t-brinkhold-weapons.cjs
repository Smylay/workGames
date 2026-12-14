// Brinkhold's five newer weapons, headless in Node. Each has one rule the older guns lack, and a check that fails with it taken out:
//   Twin Cannon: two shells a burst (the salvo path), so it out-fires an Autocannon.
//   Lob Mortar: indirect fire. A gun with no exposed side is "blocked"; a mortar fires anyway.
//   Cluster Rack: bursts in the air into bomblets that land around the aim point.
//   Bunker Buster: burrows into rock and goes off at depth, so a room four cells in takes the blast.
//   Rail Gun: ignores rock reinforcement, so reinforced cover breaks under it.
// Plus: each one is behind its research node, the AI only builds what it has researched, and the older nodes do not unlock
// them for free in an old save.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-weapons] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
const NEW = { twincannon: 'twinguns', mortar: 'mortars', cluster: 'clusters', buster: 'bunkerbusters', railgun: 'railguns' };

/** Step the match, counting what happened. */
function run(M, secs, on) {
  const seen = { fire: new Map(), split: 0, hit: 0, flak: 0 };
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    for (const e of M.events) {
      if (e.t === 'fire') seen.fire.set(e.id, (seen.fire.get(e.id) || 0) + 1);
      else if (e.t === 'split') seen.split++;
      else if (e.t === 'hit' && e.side === 1) seen.hit++;
      else if (e.t === 'flak') seen.flak++;
      if (on) on(e);
    }
    M.events.length = 0;
  }
  return seen;
}

/** Two holds, no AI, no ceasefire; ours stocked, researched and crewed, with a ladder from its hall up to the clifftop. */
function arena(seed) {
  const M = B.createMatch({ seed: seed || 7, diff: 'normal', ai: [], ceasefire: 0 });
  const F = M.sides[0];
  const A = M.sides[1];
  for (const S of M.sides) {
    B.grantTech(S, 'all');
    const core = S.byId.get(S.coreId);
    core.inv = { water: 600, food: 600, ore: 0, alloy: 900, shells: 600, missiles: 40, crystal: 80 };
    while (S.crew.length < 16) B.addCrew(S, core.c, core.r + 1);
  }
  const cc = F.shaft + 1;
  for (let r = SKY; r <= F.gal0; r++) {
    F.kind[idx(cc, r)] = B.OPEN;
    F.rockHp[idx(cc, r)] = 0;
    F.fix[idx(cc, r)] = B.LADDER;
    F.fixHp[idx(cc, r)] = B.FIX.ladder.hp;
  }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  run(M, 1);
  return { M, F, A };
}
/** A gun on our clifftop, crewed and loaded, and a room of theirs for it to aim at. */
function gunAt(M, F, type, slot) {
  const s = B.ROOMS[type];
  const gun = B.addRoom(F, type, F.landEdge - s.w - (slot || 0) * 2, SKY - s.h);
  run(M, 25);
  return gun;
}
/** A foe room with `depth` rock cells between it and the chasm, on the first gallery's row (columns grow toward the face). */
function buried(A, type, depth) {
  const g = A.gal0;
  const s = B.ROOMS[type];
  const c = A.face[g - SKY] - s.w - depth;
  return { room: B.addRoom(A, type, c, g), c, g, w: s.w };
}

// ---- every one is behind a node, the node is only gate, and the old tiers do not hand it out
{
  for (const [type, node] of Object.entries(NEW)) {
    check(B.TECH_OF[type] === node, `${type} should be unlocked by ${node}`);
    check(B.TECH[node].legacy === 4, `${node} is newer than the tiers, so it should not come with an old save`);
    const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
    const F = M.sides[0];
    check(!B.unlocked(F, type), `${type} should be locked at the start`);
    B.grantTech(F, [node]);
    check(B.unlocked(F, type), `${type} should open with ${node}`);
  }
  check(B.TECH.mortars.needs.includes('howitzers') && B.TECH.bunkerbusters.needs.includes('siege') && B.TECH.clusters.needs.includes('guidance') && B.TECH.railguns.needs.includes('ionics'), 'the new nodes should hang off the guns they extend');
}

// ---- Twin Cannon: a pair of shells a burst, so it out-fires an Autocannon
{
  const rate = (type) => {
    const { M, F, A } = arena();
    const gun = gunAt(M, F, type);
    const core = buried(A, 'depot', 0);
    gun.target = { room: core.room.id };
    gun.inv.shells = B.ROOMS[type].mag.shells;
    const seen = run(M, 14);
    return seen.fire.get(gun.id) || 0;
  };
  const one = rate('autocannon');
  const two = rate('twincannon');
  check(one >= 4, `the Autocannon should be firing (${one} shots)`);
  check(two >= one * 1.5, `a Twin Cannon should fire about twice as many shells as an Autocannon (${two} against ${one})`);
}

// ---- Lob Mortar: indirect fire
{
  const { M, F, A } = arena();
  // A plate over each muzzle: no side of either gun is open to the air, so a gun cannot see out.
  const mortar = gunAt(M, F, 'mortar', 0);
  const cannon = gunAt(M, F, 'autocannon', 1);
  for (const gun of [mortar, cannon]) B.addRoom(F, 'plate', gun.c + gun.w, gun.r);
  check(!B.canSee(F, mortar) && !B.canSee(F, cannon), 'the plates should leave both guns with nothing open to the air');
  const target = buried(A, 'depot', 0);
  mortar.target = { room: target.room.id };
  cannon.target = { room: target.room.id };
  mortar.inv.shells = 10;
  cannon.inv.shells = 12;
  // The mortar is kept loaded and given a minute (about 12 shots): this is about firing through cover, not about feeding it or
  // where the first four shells happen to land (when a hand sets off with a refill shifts the sim's random draws, and with them the
  // spread: on this seed, four shells hit the depot or the rock around it depending on that).
  const seen = run(M, 60, () => {
    mortar.inv.shells = 10;
  });
  check(cannon.status === 'blocked' && !(seen.fire.get(cannon.id) || 0), `a covered Autocannon should be blocked, not firing (${cannon.status}, ${seen.fire.get(cannon.id) || 0} shots)`);
  check((seen.fire.get(mortar.id) || 0) >= 1, `a covered Lob Mortar should still fire (${mortar.status}, ${seen.fire.get(mortar.id) || 0} shots)`);
  check(seen.hit >= 1 && target.room.hp < B.ROOMS.depot.hp, `a covered Lob Mortar's shells should reach the target (${seen.hit} hits, depot ${Math.round(target.room.hp)} of ${B.ROOMS.depot.hp})`);
}

// ---- Cluster Rack: bursts over the target and lands most of its bomblets
{
  const { M, F, A } = arena();
  const gun = gunAt(M, F, 'cluster');
  const t = buried(A, 'depot', 0);
  gun.target = { room: t.room.id };
  gun.inv.missiles = 3;
  const seen = run(M, 40);
  check((seen.fire.get(gun.id) || 0) >= 1, `the Cluster Rack should have fired (${gun.status})`);
  check(seen.split >= 1, `a cluster round should burst in the air (${seen.split} bursts)`);
  check(seen.hit >= B.ROOMS.cluster.bomblets * 0.6, `a burst should land most of its ${B.ROOMS.cluster.bomblets} bomblets (${seen.hit} hits over ${seen.split} bursts)`);
}

// ---- Bunker Buster: burrows, then goes off at depth
{
  const damageAt = (type) => {
    const { M, F, A } = arena();
    const gun = gunAt(M, F, type);
    // A depot four rock cells in: only something that burrows reaches it.
    const t = buried(A, 'depot', 4);
    const hp0 = t.room.hp;
    gun.target = { room: t.room.id };
    gun.inv.shells = B.ROOMS[type].mag.shells;
    run(M, 40);
    return { lost: hp0 - Math.max(0, t.room.hp), gone: !A.byId.get(t.room.id), shots: F.stats.shots };
  };
  const buster = damageAt('buster');
  check(buster.shots >= 1, 'the Bunker Buster should have fired');
  check(buster.lost > 40 || buster.gone, `a Bunker Buster should reach a depot four cells into the rock (${Math.round(buster.lost)} lost)`);
  const breaker = damageAt('breaker');
  check(breaker.lost < buster.lost || breaker.gone === false && buster.gone, `a Rock Breaker should reach it less well (${Math.round(breaker.lost)} against ${Math.round(buster.lost)})`);
}

// ---- Rail Gun: reinforced cover does not stop it
{
  const broken = (type) => {
    const { M, F, A } = arena();
    const gun = gunAt(M, F, type);
    const t = buried(A, 'depot', 3);
    const cells = [];
    for (let r = t.g - 1; r <= t.g + 2; r++) for (let c = t.c + t.w; c < A.face[r - SKY]; c++) if (B.isRockK(A.kind[idx(c, r)]) && !A.roomAt[idx(c, r)]) cells.push(idx(c, r));
    for (const i of cells) A.reinf[i] = 240;
    gun.target = { room: t.room.id };
    // One shot, then look: a second would break the lance's cells too, once the reinforcement is worn through.
    for (let n = 0; n < 30 * 120 && F.stats.shots < 1; n++) run(M, 1 / 30);
    run(M, 1 / 30);
    return { n: cells.filter((i) => !B.isRockK(A.kind[i])).length, of: cells.length, shots: F.stats.shots };
  };
  const rail = broken('railgun');
  check(rail.shots === 1, `the Rail Gun should have fired once (${rail.shots})`);
  const lance = broken('lance');
  check(lance.shots === 1, `the Ion Lance should have fired once (${lance.shots})`);
  console.log(`[brinkhold-weapons] reinforced cells broken by one shot: rail gun ${rail.n} of ${rail.of}, ion lance ${lance.n}`);
  check(rail.n >= 3, `a Rail Gun shot should break through reinforced rock (${rail.n} of ${rail.of} cells broken)`);
  check(lance.n === 0, `one Ion Lance shot should leave reinforced rock standing (${lance.n} broken)`);
}

// ---- the AI builds only what it has researched (and researches them)
{
  const M = B.createMatch({ seed: 2, diff: 'normal', ai: [0, 1] });
  while (!M.over && M.time < 40 * 60) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  for (const F of M.sides) for (const r of F.rooms) check(B.unlocked(F, r.type), `the AI built a ${r.type} without researching it`);
  const types = new Set();
  for (const F of M.sides) for (const r of F.rooms) types.add(r.type);
  console.log(`[brinkhold-weapons] the AI had these guns standing at 40 minutes: ${[...types].filter((t) => B.ROOMS[t].cat === 'weapons').join(', ')}`);
}

// ---- the AI's gun choice: the dear guns are not its first two, and a gun it may not try gives way to the next
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [0], ceasefire: 0 });
  const F = M.sides[0];
  B.grantTech(F, 'all');
  F.totals.crystal = 30;
  const none = () => 0;
  check(B.gunType(M, F, none, 0) === 'breaker', `the first gun should be a Breaker, not a dearer one (${B.gunType(M, F, none, 0)})`);
  check(B.gunType(M, F, none, 1) === 'breaker', `the second gun should be a Breaker too (${B.gunType(M, F, none, 1)})`);
  check(B.gunType(M, F, none, 3) === 'railgun', `with crystal to spare the AI should reach a Rail Gun later (${B.gunType(M, F, none, 3)})`);
  const refuse = new Set(['breaker', 'railgun', 'lance', 'buster']);
  const g = B.gunType(M, F, none, 3, (type) => !refuse.has(type));
  check(!refuse.has(g) && B.ROOMS[g].cat === 'weapons', `with the dear guns refused it should still pick a gun (${g})`);
  check(B.gunType(M, F, none, 0, (type) => type !== 'breaker') !== 'breaker', 'a Breaker the AI may not try should give way to another gun');
}
// ...and through the whole AI: a hold that cannot afford a Rail Gun still builds a gun, rather than saving for one for ever.
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [0], ceasefire: 0 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  core.inv = { water: 400, food: 400, ore: 0, alloy: 200, shells: 60, missiles: 0, crystal: 30 };
  B.grantTech(F, 'all');
  let guns = 0;
  for (let s = 0; s < 660 && !guns; s++) {
    core.inv.alloy = 200; // enough for a Breaker, not for a Rail Gun
    run(M, 1);
    guns = F.rooms.concat(F.plans).filter((x) => B.ROOMS[x.type] && B.ROOMS[x.type].cat === 'weapons').length;
  }
  check(guns > 0, 'a hold with 200 alloy should plan a gun inside eleven minutes, not save for a Rail Gun for ever');
  const first = F.rooms.concat(F.plans).find((x) => B.ROOMS[x.type] && B.ROOMS[x.type].cat === 'weapons');
  check(first.type !== 'railgun' && first.type !== 'buster', `the first gun should not be one of the dear ones (${first.type})`);
}

console.log('[brinkhold-weapons] ok');
