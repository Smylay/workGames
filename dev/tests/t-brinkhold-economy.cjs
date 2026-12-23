// Brinkhold's economy rooms (stage D1), headless in Node: the Battery Bank, Deep Well, Crystal Refinery, Mess Hall and
// Assembly Line.
//   Battery Bank: surplus power charges the pool (12 a second a bank, 400 a bank); a shortfall is made up from it at the same rate;
//     stopped, switched-off and unbuilt banks do nothing; a bank is never a demand; the charge is saved.
//   Deep Well: water from deep rock, 5% more for every row below the lip; crewed ahead of the works while water is short.
//   Crystal Refinery: ore in, crystal out (a twentieth of a crystal's worth of ore each), crewed after the foundries.
//   Mess Hall: new hands arrive half again as fast while it works; halls do not stack.
//   Assembly Line: every build goes up half again as fast while it works; lines do not stack.
// Each has a check that fails with its rule taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-economy] FAIL: ${msg}`);
    process.exit(1);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
const NEW = { battery: 'batteries', reclaimer: 'aquifers', refinery: 'refining', mess: 'messhalls', assembly: 'assembly' };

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
/** Run `fn` with the rooms of `types` crewed by the rules of the sim and not by walking: what is under test is the rule. */
function uncrewed(types, fn) {
  const keep = types.map((t) => B.ROOMS[t].crew);
  types.forEach((t) => (B.ROOMS[t].crew = 0));
  try {
    return fn();
  } finally {
    types.forEach((t, i) => (B.ROOMS[t].crew = keep[i]));
  }
}
/** A plain match for the power tests: no AI, no crew, everything researched, stocked. */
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
  const out = [];
  for (let k = 0; k < n; k++) out.push(built(B.addRoom(F, 'sentry', (k % 14) * 2, F.gal0 + 4 + Math.floor(k / 14))));
  return out;
}

// ---- the five nodes: gating, legacy, what hangs off what, and what the AI does with them
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const F = M.sides[0];
  for (const [type, node] of Object.entries(NEW)) {
    check(!B.unlocked(F, type), `${type} should be locked at the start`);
    check(B.TECH[node].legacy === 4, `${node} should be legacy 4, so a save from before the tree never gets it free`);
    check(B.TECH[node].unlocks.join() === type, `${node} should unlock just the ${type}`);
    const room = B.ROOMS[type];
    check(room.cost.alloy > 0 && Object.keys(room.cost).every((k) => k === 'alloy'), `${type} should cost alloy only`);
  }
  check(B.TECH.batteries.needs.join() === 'geoplants' && B.TECH.batteries.branch === 'power', 'Battery Banks hang off Geothermal Plants in the power branch');
  check(B.TECH.aquifers.needs.join() === 'fogcomb' && B.TECH.aquifers.branch === 'life', 'Deep Wells hang off Fog Combs');
  check(B.TECH.refining.needs.join() === 'smelting' && B.TECH.refining.branch === 'industry', 'Crystal Refining hangs off Smelter Halls');
  check(B.TECH.messhalls.needs.join() === 'drill' && B.TECH.messhalls.branch === 'life', 'Mess Halls hang off the Drill Yard');
  check(B.TECH.assembly.needs.includes('smelting') && B.TECH.assembly.needs.includes('bracing') && B.TECH.assembly.branch === 'industry', 'Assembly Lines need Smelter Halls and Rock Bolting');
  check(!B.TECH.refining.crystal, 'Crystal Refining must not burn crystal to research: a crystal-starved hold could never get it');
  for (const type of Object.keys(NEW)) {
    check(B.BUILDABLE.includes(type) && B.ORDER.includes(type), `${type} should be on the build palette`);
  }
  // The standard AI builds none of the five rooms, so it never researches their nodes: it would pay for rooms it never builds.
  for (const node of ['batteries', 'aquifers', 'messhalls', 'assembly']) {
    check(!B.AI_TECH.includes(node), `the AI should not research ${node}: it has no rule that builds it`);
  }
  // The refinery eats 1 ore a second, two and a half mines' worth, and the AI's mine rule only counts its foundries: a refinery
  // would drain the ore and starve its alloy. Until the crystal-economy pass changes that rule, the AI keeps out of Crystal Refining.
  check(!B.AI_TECH.includes('refining'), 'the AI should not research Crystal Refining: its mine rule would not feed a refinery');
  B.grantTech(F, ['batteries']);
  check(B.unlocked(F, 'battery'), 'a battery should open with its node');
  // Skipping the five costs the AI nothing as long as nothing it researches hangs off them. One node does: Repair Drones (D2a) needs
  // Battery Banks, and the AI skips it too.
  const kids = Object.keys(B.TECH).filter((k) => (B.TECH[k].needs || []).some((n) => Object.values(NEW).includes(n)));
  check(kids.join() === 'drones', `only Repair Drones should hang off the five new nodes (${kids.join()})`);
  check(kids.every((k) => !B.AI_TECH.includes(k)), 'the AI should not research a node that hangs off one it skips');
}

// ---- Battery Bank
{
  const mk = () => {
    const { M, F } = bare(3);
    return { M, F, p: F.power };
  };
  // no bank: nothing stored, and the ratio is plain supply over demand
  {
    const { M, F, p } = mk();
    consumers(F, 4);
    run(M, 1);
    check(p.cap === 0 && p.stored === 0 && p.flow === 0, `with no bank the pool should be empty (${p.cap}, ${p.stored}, ${p.flow})`);
    check(near(p.ratio, 8 / 12, 1e-9), `four 3-power rooms on 8 should run at two thirds (${p.ratio})`);
  }
  // charging: surplus power in, at the supply's pace (8 spare), to the cap
  {
    const { M, F, p } = mk();
    const bank = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    run(M, 10);
    check(near(bank.charge, 80, 1), `8 spare power for 10 s should store about 80 (${bank.charge})`);
    check(near(p.flow, 8, 0.05) && p.cap === 400 && near(p.stored, bank.charge, 1e-6), `the pool should report the charge (flow ${p.flow}, cap ${p.cap}, stored ${p.stored})`);
    bank.charge = 396;
    run(M, 2);
    check(near(bank.charge, 400, 1e-6), `a bank should stop at its cap of 400 (${bank.charge})`);
    check(near(p.flow, 0, 1e-6), `and the pool should show no flow once full (${p.flow})`);
    // the rate limit on the way in: a hold with 30 spare power still charges at 12 a second
    const spare = B.ROOMS.core.gen;
    B.ROOMS.core.gen = 40;
    bank.charge = 0;
    run(M, 5);
    B.ROOMS.core.gen = spare;
    check(near(bank.charge, 60, 1), `a bank should take in at most 12 a second (${bank.charge} after 5 s)`);
  }
  // discharging: a shortfall is made up from the pool, at the rate limit, until it is dry
  {
    const { M, F, p } = mk();
    const bank = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    bank.charge = 200;
    consumers(F, 4); // 12 wanted on 8 made
    run(M, 5);
    check(near(p.ratio, 1, 1e-9), `a bank with charge should hold four rooms at full power (${p.ratio})`);
    check(near(bank.charge, 180, 0.5), `4 a second for 5 s should leave 180 (${bank.charge})`);
    check(near(p.flow, -4, 0.05), `the pool should show it giving (${p.flow})`);
    check(near(p.demand, 12, 1e-9), `and the bank must not count as a demand (${p.demand})`);
    bank.charge = 0;
    run(M, 1);
    check(near(p.ratio, 8 / 12, 1e-9), `an empty bank should leave the ratio at supply over demand (${p.ratio})`);
  }
  // the rate limit on the way out, and two banks sharing a pool
  {
    const { M, F, p } = mk();
    const a = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    a.charge = 400;
    consumers(F, 13); // 39 wanted
    run(M, 1);
    check(near(p.ratio, (8 + 12) / 39, 0.002), `one bank gives at most 12 a second, so 13 rooms should run at 20/39 (${p.ratio})`);
    const b = built(B.addRoom(F, 'battery', 22, F.gal0 + 8));
    b.charge = 400;
    run(M, 1);
    check(near(p.ratio, (8 + 24) / 39, 0.002), `two banks should give 24 together (${p.ratio})`);
    check(p.cap === 800 && near(p.stored, a.charge + b.charge, 1e-6), `and share a pool of 800 (${p.cap}, ${p.stored})`);
    a.charge = 0;
    b.charge = 6;
    run(M, 0.5); // the second bank alone has 6 and gives it up
    check(b.charge < 1e-6 && a.charge === 0, 'a bank should give only what it holds');
  }
  // two banks cover only the shortfall, not 12 each: the pool moves exactly what is asked of it
  {
    const { M, F, p } = mk();
    const a1 = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    const b1 = built(B.addRoom(F, 'battery', 22, F.gal0 + 8));
    a1.charge = 400;
    b1.charge = 400;
    consumers(F, 7); // 21 wanted on 8 made: a shortfall of 13
    run(M, 2);
    check(near(800 - (a1.charge + b1.charge), 26, 0.6), `a shortfall of 13 should draw 26 from the pool in 2 s (${800 - (a1.charge + b1.charge)})`);
    check(near(p.ratio, 1, 1e-9) && near(p.flow, -13, 0.05), `and hold the ratio at 1 (${p.ratio}, flow ${p.flow})`);
  }
  {
    const { M, F, p } = mk();
    const a1 = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    const b1 = built(B.addRoom(F, 'battery', 22, F.gal0 + 8));
    const gen = B.ROOMS.core.gen;
    B.ROOMS.core.gen = 15; // a surplus of 15: less than two banks could take
    run(M, 2);
    B.ROOMS.core.gen = gen;
    check(near(a1.charge + b1.charge, 30, 0.6), `a surplus of 15 should store 30 in 2 s, not 12 a bank (${a1.charge + b1.charge})`);
    check(near(p.flow, 15, 0.05), `the pool should show +15 (${p.flow})`);
  }
  // a stopped, switched-off or unbuilt bank is out of it: neither charges nor gives
  for (const [name, off] of [['stopped', (b) => (b.stun = 60)], ['switched off', (b) => (b.enabled = false)], ['unbuilt', (b) => { b.built = false; b.build = 9; }]]) {
    const { M, F, p } = mk();
    const bank = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    off(bank);
    bank.charge = 100;
    run(M, 3);
    check(near(bank.charge, 100, 1e-6), `a ${name} bank should not charge (${bank.charge})`);
    const load = consumers(F, 4);
    run(M, 3);
    check(near(bank.charge, 100, 1e-6) && near(p.ratio, 8 / 12, 1e-9), `a ${name} bank should not give (${bank.charge}, ${p.ratio})`);
    for (const r of load) B.demolish(M, F, r);
  }
  // saved with the match, and only when there is a charge
  {
    const { M, F } = mk();
    const bank = built(B.addRoom(F, 'battery', 20, F.gal0 + 8));
    check(!JSON.stringify(B.serialise(M)).includes('"ch"'), 'an empty bank should add nothing to the save');
    bank.charge = 123.4;
    const copy = B.restore(B.serialise(M));
    const back = copy.sides[0].rooms.find((r) => r.type === 'battery');
    check(back && near(back.charge, 123.4, 0.05), `the charge should survive a save (${back && back.charge})`);
    run(copy, 0.1);
    check(near(copy.sides[0].power.stored, 123.4, 1.5), 'and the pool should read it straight away');
  }
}

// ---- Deep Well
{
  const { M, F } = bare(3);
  check(B.checkPlace(F, 'reclaimer', 20, SKY + 3, { dig: true }).ok, 'a reclaimer should go underground');
  const above = B.checkPlace(F, 'reclaimer', 20, SKY - 1, { dig: true });
  check(!above.ok && /underground/.test(above.why), `but not above the lip (${above.why})`);
  uncrewed(['reclaimer'], () => {
    const shallow = built(B.addRoom(F, 'reclaimer', 20, SKY + 3));
    const deep = built(B.addRoom(F, 'reclaimer', 20, SKY + 14));
    run(M, 20);
    const a = shallow.inv.water || 0;
    const b = deep.inv.water || 0;
    check(near(a, 0.34 * 20 * (1 + 0.05 * 3), 0.2), `a reclaimer three rows down should make 0.34 a second plus 15% (${a} in 20 s)`);
    check(near(b, 0.34 * 20 * (1 + 0.05 * 14), 0.2), `one fourteen rows down 70% more (${b} in 20 s)`);
    check(b > a * 1.4, 'a deeper reclaimer should out-make a shallower one');
    check(near(F.power.demand, 6, 1e-9), `each reclaimer should draw 3 power (${F.power.demand})`);
  });
  // the depth bonus never goes below the base: a reclaimer set (by a save or a rule change) above the lip makes the plain 0.34
  uncrewed(['reclaimer'], () => {
    const { M, F } = bare(3);
    const high = built(B.addRoom(F, 'reclaimer', 20, SKY - 2));
    run(M, 20);
    check(near(high.inv.water || 0, 0.34 * 20, 0.2), `a reclaimer above the lip should make the base 0.34 a second (${high.inv.water} in 20 s)`);
  });
}

// ---- Crystal Refinery
{
  const { M, F } = bare(3);
  uncrewed(['refinery'], () => {
    const ref = built(B.addRoom(F, 'refinery', 20, F.gal0 + 8));
    run(M, 5);
    check(!(ref.inv.crystal > 0), 'a refinery with no ore should make nothing');
    check(/ore/.test(ref.status), `and say it needs ore (${JSON.stringify(ref.status)})`);
    ref.inv.ore = 25;
    run(M, 20);
    check(near(ref.inv.crystal, 0.045 * 20, 0.05), `it should make 0.045 crystal a second (${ref.inv.crystal} in 20 s)`);
    check(near(25 - ref.inv.ore, 20, 0.3), `from a second's ore each (${25 - ref.inv.ore} used)`);
    // the output shelf holds 30 crystal, where most rooms hold 20: it should still run at 25 and stop at 30
    ref.inv.ore = 25;
    ref.inv.crystal = 25;
    run(M, 20);
    check(ref.inv.crystal > 25.5, `a refinery should keep making past 20 crystal on its shelf (${ref.inv.crystal})`);
    ref.inv.crystal = 29.99;
    ref.inv.ore = 25;
    run(M, 20);
    check(ref.inv.crystal <= 30.001 && near(ref.inv.ore, 25, 0.5), `and stop, uneaten, when the shelf holds 30 (${ref.inv.crystal} crystal, ${ref.inv.ore} ore)`);
    ref.inv.crystal = 0.9;
    ref.enabled = false;
    ref.inv.ore = 10;
    const before = ref.inv.crystal;
    run(M, 5);
    check(near(ref.inv.crystal, before, 1e-9) && near(ref.inv.ore, 10, 1e-9), 'a switched-off refinery should neither eat nor make');
    ref.enabled = true;
    ref.stun = 30;
    run(M, 5);
    check(near(ref.inv.crystal, before, 1e-9), 'nor a stopped one');
    ref.stun = 0;
    F.byId.get(F.coreId).enabled = false; // the core's own supply is the hold's only power
    run(M, 5);
    check(near(ref.inv.crystal, before, 1e-9), 'nor one with no power');
  });
  check(B.ROOMS.refinery.out.crystal * 1 / B.ROOMS.refinery.in.ore > 0.04 && B.ROOMS.refinery.out.crystal / B.ROOMS.refinery.in.ore < 0.05, 'about twenty-two ore to a crystal');
}

// ---- Mess Hall
{
  /** Seconds until the first new hand arrives, with the halls given as `[enabled, stun]` states. */
  const wait = (halls, tweak) =>
    uncrewed(['mess'], () => {
      const { M, F } = bare(3);
      B.addCrew(F, 14, F.gal0);
      while (F.crew.length < 8) B.addCrew(F, 14, F.gal0);
      built(B.addRoom(F, 'quarters', 2, F.gal0 + 4));
      for (const [k, st] of halls.entries()) {
        const m = built(B.addRoom(F, 'mess', 8 + k * 4, F.gal0 + 6));
        if (st) st(m);
      }
      if (tweak) tweak(F);
      const n0 = F.crew.length;
      const t0 = M.time;
      let got = null;
      run(M, 40, () => {
        if (got == null && F.crew.length > n0) got = M.time - t0;
      });
      return got;
    });
  const base = wait([]);
  check(near(base, 24, 0.2), `a new hand should arrive every 24 s with no hall (${base})`);
  const one = wait([null]);
  check(near(one, 16, 0.2), `and every 16 s with one (${one})`);
  const two = wait([null, null]);
  check(near(two, 16, 0.2), `halls do not stack: two should still take 16 s (${two})`);
  check(near(wait([(m) => (m.enabled = false)]), 24, 0.2), 'a switched-off hall should do nothing');
  check(near(wait([(m) => (m.stun = 90)]), 24, 0.2), 'nor a stopped one');
  check(near(wait([(m) => { m.built = false; m.build = 9; }]), 24, 0.2), 'nor one still being built');
  check(near(wait([null], (F) => (F.byId.get(F.coreId).enabled = false)), 24, 0.2), 'nor one with no power');
  check(near(wait([null, (m) => (m.enabled = false)]), 16, 0.2), 'a second, switched-off hall should not cancel the first');
}

// ---- Assembly Line
{
  /** Build progress a second, for one hand building a Barracks in the hall, with the lines given as state functions. */
  const rate = (lines, tweak) =>
    uncrewed(['assembly'], () => {
      // two lines want 12 power and the core makes 8, which would starve both: give the hold power to spare, so the
      // only thing under test is the stacking rule
      const gen = B.ROOMS.core.gen;
      B.ROOMS.core.gen = 60;
      try {
        const { M, F, g } = hall(3);
        for (const [k, st] of lines.entries()) {
          const l = built(B.addRoom(F, 'assembly', 9, g + 4 + k * 3));
          if (st) st(l);
        }
        if (tweak) tweak(F);
        while (F.crew.length > 1) F.crew.pop();
        if (!F.crew.length) B.addCrew(F, F.shaft + 1, g);
        const placed = B.placePlan(M, F, 'barracks', 4, g);
        check(placed.ok, `setup: the plan should be placeable (${placed.why})`);
        const p = F.plans[0];
        p.have = { ...B.ROOMS.barracks.cost };
        let t = 0;
        for (; t < 30 && p.prog < 2; t += 1 / 30) {
          B.step(M, 1 / 30);
          M.events.length = 0;
        }
        check(p.prog >= 2, `setup: the builder should reach the plan and start work (${p.prog} after ${t.toFixed(1)} s)`);
        const p0 = p.prog;
        run(M, 6);
        return (p.prog - p0) / 6;
      } finally {
        B.ROOMS.core.gen = gen;
      }
    });
  const base = rate([]);
  check(near(base, 1, 0.04), `a lone builder should add one second of work a second (${base})`);
  const one = rate([null]);
  check(near(one, 1.5, 0.05), `with a line it should be half again as fast (${one})`);
  const two = rate([null, null]);
  check(near(two, 1.5, 0.05), `lines do not stack (${two})`);
  check(near(rate([(l) => (l.enabled = false)]), 1, 0.04), 'a switched-off line should do nothing');
  check(near(rate([(l) => (l.stun = 90)]), 1, 0.04), 'nor a stopped one');
  check(near(rate([(l) => { l.built = false; l.build = 9; }]), 1, 0.04), 'nor one still being built');
  check(near(rate([null], (F) => (F.byId.get(F.coreId).enabled = false)), 1, 0.04), 'nor one with no power');
}

// ---- crew posts and aim: the two priority tables each room is listed in
//   POST_PRI: with too few hands the works come first, so a refinery, assembly line or mess hall waits behind two foundries; a
//   reclaimer is a water room, so it takes the hands while water is short and waits while it is not.
//   TARGET_WEIGHT: a gun that picks its own mark prefers a refinery to a lesser room, and a battery or reclaimer too.
{
  /**
   * Our hold with two workers and `type`, with two foundries beside it that also want hands unless `alone`. Returns how many
   * hands each took. A one-row room goes on the hall floor, where crew can walk to it.
   */
  const posted = (type, water, alone, hands = 2) => {
    const { M, F, g } = hall(9);
    F.byId.get(F.coreId).inv.water = water;
    const room = built(B.addRoom(F, type, 9, B.ROOMS[type].h === 1 ? g + 1 : g));
    const works = alone ? [] : [built(B.addRoom(F, 'foundry', 13, g)), built(B.addRoom(F, 'foundry', 13, g + 1))];
    while (F.crew.length > hands) F.crew.pop();
    while (F.crew.length < hands) B.addCrew(F, F.shaft + 1, g);
    run(M, 25);
    const at = (r) => F.crew.filter((c) => c.post === r.id).length;
    return { own: at(room), works: works.reduce((n, r) => n + at(r), 0) };
  };
  for (const type of ['refinery', 'assembly', 'mess', 'reclaimer']) {
    // the control: with nothing else wanting hands, the crew do reach this room, so the waiting below means something
    const solo = posted(type, 600, true);
    check(solo.own >= 1, `setup: a ${type} on its own should get a hand (${solo.own} at it)`);
    // with hands to spare it takes a full crew: a refinery or assembly line two, a mess hall or reclaimer one
    const full = posted(type, 600, true, 6);
    const want = { refinery: 2, assembly: 2, mess: 1, reclaimer: 1 }[type]; // literal: the room's own crew number is what is under test
    check(full.own === want, `a ${type} should be crewed by ${want} (${full.own} at it)`);
  }
  /** One free hand and two rooms that want it: which room got it. */
  const contest = (a, b) => {
    const { M, F, g } = hall(9);
    const ra = built(B.addRoom(F, a, 9, g));
    const rb = built(B.addRoom(F, b, 13, g));
    while (F.crew.length > 2) F.crew.pop();
    while (F.crew.length < 2) B.addCrew(F, F.shaft + 1, g);
    run(M, 3);
    const at = (r) => F.crew.filter((c) => c.post === r.id).length;
    return [at(ra), at(rb)];
  };
  // the works wait for nothing but food and water, and a refinery or assembly line comes next, ahead of the small industries
  check(contest('refinery', 'shellworks').join() === '1,0', 'with one hand, a refinery should be crewed before a Shell Works');
  check(contest('assembly', 'shellworks').join() === '1,0', 'and an assembly line before a Shell Works');
  check(contest('mess', 'missilefab').join() === '1,0', 'and a mess hall before a Missile Fab');
  for (const type of ['refinery', 'assembly', 'mess']) {
    const r = posted(type, 600);
    check(r.works === 2 && r.own === 0, `with two hands and two foundries a ${type} should wait behind the foundries (${r.own} at it, ${r.works} at the works)`);
  }
  const dry = posted('reclaimer', 10);
  check(dry.own === 1, `with water short a reclaimer should be crewed first (${dry.own} at it)`);
  const wet = posted('reclaimer', 600);
  check(wet.own === 0 && wet.works === 2, `with water plentiful the foundries should have the hands (${wet.own} at it, ${wet.works} at the works)`);

  /** A Fire Mortar of ours picks its own mark among the foe's exposed rooms; the foe has only these, plus its buried core. */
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
  check(aimed(['grapple']) === 'grapple', 'setup: the mortar should pick the only exposed room');
  check(aimed(['grapple', 'refinery']) === 'refinery', 'an unmarked gun should prefer a Crystal Refinery to a Grapple Arm');
  check(aimed(['grapple', 'battery']) === 'battery', 'and a Battery Bank');
  check(aimed(['grapple', 'reclaimer']) === 'reclaimer', 'and a Deep Well');
  check(aimed(['battery', 'refinery']) === 'refinery', 'and a refinery to a battery');
  check(aimed(['reclaimer', 'lab']) === 'lab', 'but a Lab to a Deep Well');
  check(aimed(['battery', 'lab']) === 'lab', 'and a Lab to a Battery Bank');
}

// ---- power rooms get their crew: rooms that run without crew count as a draw, a sleeper is not given the post, and a tap
// nobody can walk to is not relied on
{
  /** The hall with two taps, a foundry, a mine and four bunkhouses, the bunkhouses on the upper row where they fit, and `n` crew fit for work. */
  const works = (n, bunks = 4) => {
    const { M, F, g } = hall(3);
    M.ceasefire = 600; // no fighting
    const put = (type) => {
      const floor = g + 2 - B.ROOMS[type].h;
      for (const r of type === 'quarters' ? [g, floor] : [floor]) for (let c = 0; c < F.shaft; c++) if (B.checkPlace(F, type, c, r).ok) return built(B.addRoom(F, type, c, r));
      return check(false, `setup: no place for the ${type}`);
    };
    const taps = [put('geo'), put('geo')];
    put('foundry');
    put('mine');
    for (let i = 0; i < bunks; i++) put('quarters');
    F.byId.get(F.coreId).inv.ore = 600;
    const mate = B.createMatch({ seed: 3, diff: 'normal', ai: [], ceasefire: 0 }).sides[0].crew[0];
    F.crew = Array.from({ length: n }, () => ({ ...mate, id: F.nextId++, at: idx(F.shaft - 1, g + 1), job: null, post: 0, path: null, carry: null, water: 1, food: 1, rest: 1 }));
    return { M, F, taps };
  };
  {
    // the core makes 8. A foundry and a mine want 5 and four bunkhouses 4 more: 9 in all
    const { M, F, taps } = works(16);
    run(M, 40);
    check(F.power.demand >= 9, `setup: the hold should want 9 power (${F.power.demand})`);
    check(F.power.supply >= F.power.demand, `bunkhouses draw power, so a tap should be crewed for them (${F.power.supply} made, ${F.power.demand} wanted)`);
    check(taps.filter((r) => r.staff > 0).length === 2, 'and with hands to spare, a second one to cover its breaks');
    // everyone the posts could go to is asleep but one: that one gets a tap, and no sleeper does
    F.crew.forEach((cr, i) => {
      cr.post = 0;
      cr.job = i ? { k: 'rest', room: 0 } : null;
      cr.act = i ? 'work' : 'idle';
      cr.rest = i ? 0.1 : 1;
    });
    F.taskT = 0;
    B.step(M, 1 / 30);
    check(!F.crew.some((cr) => cr.post && cr.job && cr.job.k === 'rest'), 'a sleeper should not be given a post, which would stand empty until they wake');
  }
  {
    // without the bunkhouses the core is enough, so the taps rest
    const { M, F, taps } = works(16, 0);
    run(M, 40);
    check(F.power.demand <= 8 && taps.every((r) => r.staff === 0 && r.postless === 'rest'), `a hold the core can power should leave its taps on standby (${F.power.demand} wanted)`);
  }
  {
    // the better tap is out of reach: the other must do the work
    const { M, taps } = works(16);
    const real = Object.getOwnPropertyDescriptor(taps[0], 'cut');
    Object.defineProperty(taps[0], 'cut', { configurable: true, get: () => true, set: () => {} });
    run(M, 40);
    check(taps[0].staff === 0 && taps[1].staff > 0, `a tap nobody can walk to should not count towards the power (${taps.map((r) => r.staff)})`);
    if (real) Object.defineProperty(taps[0], 'cut', real);
  }
}

console.log('[brinkhold-economy] ok');
