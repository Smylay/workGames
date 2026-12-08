// Brinkhold's research tree, headless in Node: the tree is well formed, every room behind a node says so until it is
// done, labs work on one project at a time and keep the rest banked, saves keep the tree (and an older save with only
// a tier gets the nodes that tier used to open), and the AI researches in its order and builds only what it has.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-tech] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const run = (M, secs, on) => {
  for (let t = 0; t < secs; t += 1 / 20) {
    B.step(M, 1 / 20);
    if (on) for (const e of M.events) on(e);
    M.events.length = 0;
  }
};
const ids = Object.keys(B.TECH);

// ---- the tree is well formed
{
  check(ids.length >= 18, `the tree should have its nodes (${ids.length})`);
  const seenType = {};
  for (const id of ids) {
    const n = B.TECH[id];
    check(n.name && n.text && n.cost > 0 && B.BRANCHES[n.branch] && [1, 2, 3, 4].includes(n.legacy), `${id} is missing its name, text, cost, branch or legacy tier`);
    check(Array.isArray(n.needs) && n.needs.every((d) => B.TECH[d] && d !== id), `${id} needs something that is not a node`);
    // A node opens something, or does something the game tests for: nothing in the tree is there for show.
    check(n.unlocks.length > 0 || ['bracing', 'airships'].includes(n.effect), `${id} unlocks nothing and has no effect`);
    for (const t of n.unlocks) {
      check(B.ROOMS[t] || B.FIX[t], `${id} unlocks ${t}, which is not a room or fixture`);
      check(!seenType[t], `${t} is unlocked by both ${seenType[t]} and ${id}`);
      seenType[t] = id;
    }
  }
  // No cycles: following needs always reaches a root, and depth is finite.
  for (const id of ids) {
    const walk = (x, seen) => {
      check(!seen.has(x), `research needs loop through ${x}`);
      seen.add(x);
      for (const d of B.TECH[x].needs) walk(d, new Set(seen));
    };
    walk(id, new Set());
    check(Number.isFinite(B.techDepth(id)), `${id} has no depth`);
  }
  check(ids.some((id) => !B.TECH[id].needs.length), 'the tree needs a root');
  check(ids.some((id) => B.TECH[id].needs.length > 1), 'the tree should have nodes that need two others, so it is a web, not a set of lists');
  check(ids.some((id) => B.TECH[id].needs.some((d) => B.TECH[d].branch !== B.TECH[id].branch)), 'the tree should link its branches');
  // Rooms and fixtures carry no tier any more: a missed old check cannot pass by default.
  for (const t of Object.keys(B.ROOMS).concat(Object.keys(B.FIX))) check(B.ROOMS[t] ? B.ROOMS[t].tier === undefined : B.FIX[t].tier === undefined, `${t} still carries a tier`);
  // Everything not behind a node is the basic set.
  const basic = B.BUILDABLE.filter((t) => !B.TECH_OF[t]);
  for (const t of ['geo', 'condenser', 'farm', 'quarters', 'depot', 'mine', 'grapple', 'foundry', 'shellworks', 'lab', 'plate', 'autocannon']) check(basic.includes(t), `${t} should be there from the start`);
  for (const t of ['howitzer', 'missile', 'flak', 'breaker', 'lance', 'reactor', 'barracks', 'vault']) check(B.TECH_OF[t], `${t} should sit behind a node`);
}

// ---- a room behind a node says which node, until it is done; then research is no longer what stops it
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const spot = { c: F.shaft - 5, r: F.gal0 };
  for (const t of Object.keys(B.TECH_OF)) {
    const why = B.checkPlan(F, t, spot.c, spot.r);
    check(!why.ok && why.why === `Needs research: ${B.TECH[B.TECH_OF[t]].name}`, `${t} before its research should name the node: ${JSON.stringify(why)}`);
    B.grantTech(F, B.TECH_OF[t]);
    const after = B.checkPlan(F, t, spot.c, spot.r);
    check(!/Needs research/.test(after.why || ''), `${t} after its research should not be refused for it: ${JSON.stringify(after)}`);
  }
  check(!B.unlocked(F, 'howitzer') === false, 'unlocked() should agree');
}

// ---- labs: one project at a time, picked for you when there is none, progress banked, a crystal node burns crystal
/** A hold with a hall, a lab and a hand to work it. */
function labHold(opts = {}) {
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  core.inv = { water: 200, food: 200, ore: 0, alloy: 200, shells: 0, missiles: 0, crystal: opts.crystal == null ? 40 : opts.crystal };
  while (F.crew.length < 8) B.addCrew(F, core.c, core.r + 1);
  const g = F.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) for (let r = g; r <= g + 1; r++) { F.fix[idx(c, r)] = B.BEAM; F.fixHp[idx(c, r)] = B.FIX.beam.hp; }
  F.ver++; F.structDirty = true; F.walkDirty = true;
  run(M, 2);
  B.addRoom(F, opts.type || 'lab', 4, g + 2 - B.ROOMS[opts.type || 'lab'].h); // standing on the hall's floor, where the crew can reach it
  run(M, 2);
  return { M, F, events: [] };
}
{
  const h = labHold();
  const ev = [];
  const on = (e) => ev.push(e);
  check(h.F.project === null, 'a new hold has no project');
  run(h.M, 15, on); // a hand walks over and starts work
  check(h.F.project === 'bracing' || h.F.project === 'flaktech' || h.F.project === 'fogcomb', `labs with no project should pick the cheapest open node, not ${h.F.project}`);
  check(ev.some((e) => e.t === 'techPick' && e.side === 0), 'picking a project for the player should say so');
  const first = h.F.project;
  check(B.TECH[first].cost === Math.min(...ids.filter((id) => !B.TECH[id].needs.length).map((id) => B.TECH[id].cost)), 'the automatic pick should be the cheapest open node');
  // Choosing: only an open node, not one behind others, not a done one.
  check(B.setProject(h.F, 'howitzers') === true && h.F.project === 'howitzers', 'an open node can be chosen');
  check(B.setProject(h.F, 'ionics') === false && h.F.project === 'howitzers', 'a node whose needs are not done cannot be chosen');
  check(B.setProject(h.F, 'no-such-node') === false, 'an unknown node cannot be chosen');
  run(h.M, 30, on);
  const banked = h.F.tprog.howitzers;
  check(banked > 20 && banked < B.TECH.howitzers.cost, `a lab should put points into the chosen project (${banked})`);
  // Switch away: what was banked stays banked, and comes back.
  B.setProject(h.F, 'fogcomb');
  run(h.M, 5, on);
  check(Math.abs(h.F.tprog.howitzers - banked) < 1e-9, 'progress on a project that is not being worked on should stay');
  B.setProject(h.F, 'howitzers');
  run(h.M, 90, on);
  check(h.F.tech.howitzers && B.unlocked(h.F, 'howitzer'), 'the project should finish and unlock its room');
  const done = ev.filter((e) => e.t === 'tech' && e.side === 0).map((e) => e.id);
  check(done.includes('howitzers'), `finishing a node should send an event (${done})`);
  check(h.F.project && !h.F.tech[h.F.project], `labs should carry on with a new project when one finishes (${h.F.project})`);
  check(h.F.tprog.howitzers === undefined, 'a finished node keeps no banked points');
}
{
  // A crystal node stalls without crystal and burns it with.
  const dry = labHold({ crystal: 0 });
  B.grantTech(dry.F, ['bracing', 'howitzers']);
  B.setProject(dry.F, 'siege');
  run(dry.M, 40);
  check((dry.F.tprog.siege || 0) === 0, `a crystal node should make no progress with no crystal (${dry.F.tprog.siege})`);
  const lab = dry.F.rooms.find((r) => r.type === 'lab');
  check(lab.status === 'needs crystal', `the lab should say it needs crystal (${lab.status})`);
  const wet = labHold({ crystal: 40 });
  B.grantTech(wet.F, ['bracing', 'howitzers']);
  B.setProject(wet.F, 'siege');
  run(wet.M, 40);
  const held = (F) => F.rooms.reduce((n, r) => n + (r.inv.crystal || 0), 0);
  check(wet.F.tprog.siege > 20 && held(wet.F) < 40, `a crystal node should progress and burn crystal (${wet.F.tprog.siege}, ${held(wet.F)} left)`);
  // And a plain node burns none.
  const plain = labHold({ crystal: 40 });
  B.setProject(plain.F, 'howitzers');
  run(plain.M, 40);
  check(held(plain.F) === 40, 'a plain node should burn no crystal');
}
{
  // Rock Bolting: reinforcement toughens once, on what is already there, and grantTech does not do it twice.
  const h = labHold();
  const i = idx(2, B.SKY + 6);
  h.F.reinf[i] = 100;
  B.grantTech(h.F, 'bracing');
  check(h.F.reinf[i] === 100, 'granting a node outright should not rework existing reinforcement');
  // The step on which it finishes multiplies what was there (the crew mend reinforcement, so compare step to step).
  const j = labHold();
  j.F.reinf[i] = 100;
  B.setProject(j.F, 'bracing');
  let before = 0;
  let after = 0;
  for (let t = 0; t < 120 && !j.F.tech.bracing; t += 1 / 20) {
    before = j.F.reinf[i];
    B.step(j.M, 1 / 20);
    j.M.events.length = 0;
    after = j.F.reinf[i];
  }
  check(j.F.tech.bracing, 'Rock Bolting should finish');
  check(after > before * 1.45 && after < before * 1.55, `finishing Rock Bolting should toughen reinforcement already laid by half (${before} to ${after})`);
}

// ---- saves: the tree round-trips, and a save from before the tree gets what its tier opened
{
  const h = labHold();
  B.grantTech(h.F, ['bracing', 'geoplants']);
  B.setProject(h.F, 'howitzers');
  run(h.M, 20);
  const bank = h.F.tprog.howitzers;
  const save = JSON.parse(JSON.stringify(B.serialise(h.M)));
  const back = B.restore(save);
  check(back, 'a save with a tree should restore');
  const F = back.sides[0];
  check(F.tech.bracing && F.tech.geoplants && !F.tech.howitzers && F.project === 'howitzers' && Math.abs(F.tprog.howitzers - bank) < 0.2, `the tree should round-trip (project ${F.project}, banked ${F.tprog.howitzers} of ${bank})`);
  // The shape from before the tree: tier and research, no tech.
  const old = JSON.parse(JSON.stringify(B.serialise(h.M)));
  for (const s of old.sides) {
    delete s.tech;
    delete s.tprog;
    delete s.project;
    s.tier = 2;
    s.research = 300;
  }
  const upgraded = B.restore(old);
  check(upgraded, 'a save from before the tree should still resume');
  const G = upgraded.sides[0];
  for (const id of ids) check(!!G.tech[id] === (B.TECH[id].legacy <= 2), `an old tier 2 save should have ${id} exactly when it opened at tier 2 or below`);
  old.sides[1].tier = 3;
  const full = B.restore(old).sides[1];
  check(ids.every((id) => !!full.tech[id] === (B.TECH[id].legacy <= 3)), 'an old tier 3 save should have every node that existed under the tiers');
  // Nodes added after the tiers (legacy 4) never come with an old save: it has to research them.
  check(ids.some((id) => B.TECH[id].legacy === 4) && ids.filter((id) => B.TECH[id].legacy === 4).every((id) => !full.tech[id]), 'an old tier 3 save should not get the nodes added since for free');
  old.sides[1].tier = 1;
  const none = B.restore(old).sides[1];
  check(ids.every((id) => !!none.tech[id] === (B.TECH[id].legacy <= 1)), 'an old tier 1 save should have the tier 1 nodes only');
}

// ---- the AI researches in its order, goes for soldiers once raided, and builds only what it has
{
  const M = B.createMatch({ seed: 2, diff: 'normal', ai: [0, 1] });
  const order = [[], []];
  const types = [new Set(), new Set()];
  const wantedLocked = [];
  while (!M.over && M.time < 40 * 60) {
    B.step(M, 0.05);
    for (const e of M.events) if (e.t === 'tech') order[e.side].push(e.id);
    M.events.length = 0;
    if (Math.round(M.time * 20) % 400 === 0) for (const F of M.sides) for (const r of F.rooms) types[F.side].add(r.type);
    // What it WANTS, not just what got built: a placement check would refuse a locked type, hiding a picker that asks for one.
    if (Math.round(M.time * 20) % 100 === 0) for (const F of M.sides) {
      const w = F.ai.lastWant;
      if (w && (B.ROOMS[w] || B.FIX[w]) && !B.unlocked(F, w)) wantedLocked.push(`${w} at ${Math.round(M.time)}s`);
    }
  }
  check(wantedLocked.length === 0, `the AI asked for rooms it had not researched: ${wantedLocked.slice(0, 5).join(', ')}`);
  for (const side of [0, 1]) {
    check(order[side].length >= 8, `the AI should have researched most of the tree by 40 minutes (${order[side].length})`);
    check(order[side].slice(0, 5).join() === 'bracing,geoplants,drill,smelting,armoury', `the AI should research in its order: ${order[side].slice(0, 5)}`);
    for (const t of types[side]) check(B.unlocked(M.sides[side], t), `the AI built a ${t} it had not researched`);
  }
  // Raided: straight on to the Drill Yard.
  const N = B.createMatch({ seed: 2, diff: 'normal', ai: [0, 1] });
  run(N, 60);
  const F = N.sides[1];
  check(!F.tech.drill, 'setup: the AI should not have the Drill Yard in the first minute');
  F.stats.raided = 1;
  run(N, 30);
  check(F.project === 'drill' || F.tech.drill, `a raided AI should switch its labs to the Drill Yard (${F.project})`);
}
console.log('[brinkhold-tech] ok');
