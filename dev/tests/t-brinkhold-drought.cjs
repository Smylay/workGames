// Brinkhold: an AI hold that loses its water gets a Mist Condenser back before its crew die, headless in Node.
//
// Two real stalls, found by knocking out a hold's condensers at 25 minutes and watching what the AI did:
//  - seed 2, side 1: the dig for a face room stopped on a rock cell it called unsafe, because the beam it planned to prop it
//    stood in a pocket nobody could walk to. The beam never got built, so the dig never finished, and the hold ran dry for
//    ten minutes with the crew dying (28 -> 3). That case is replayed below, with the beam rule checked directly as well.
//  - a condenser planned at the end of a gallery, then a 2x2 howitzer planned across the walkway leading to it, left the
//    condenser "unreachable" behind a blueprint nobody was building. That one is checked directly (in both orders): which seed
//    shows it in a long match moves with every change to the AI.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-drought] FAIL: ${msg}`);
    process.exit(1);
  }
}
const isCond = (r) => r.type === 'condenser' || r.type === 'fogcol';

function drought(seed, side) {
  const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1] });
  while (!M.over && M.time < 1500) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  const F = M.sides[side];
  for (const r of [...F.rooms]) if (isCond(r)) B.demolish(M, F, r);
  for (const r of F.rooms) if (r.inv && r.inv.water) r.inv.water = 0;
  F.byId.get(F.coreId).inv.water = 30;
  const t0 = M.time;
  const out = { crew0: F.crew.length, minCrew: F.crew.length, first: null, beamWait: 0, roomWait: 0 };
  while (!M.over && M.time < t0 + 600) {
    B.step(M, 0.05);
    M.events.length = 0;
    if (out.first == null && F.rooms.some((r) => isCond(r) && r.built)) out.first = M.time - t0;
    out.minCrew = Math.min(out.minCrew, F.crew.length);
    // How long a blueprint has been waiting with nobody able to stand where it is built.
    for (const p of F.plans) {
      if (p.unreach == null) continue;
      const w = M.time - p.unreach;
      if (p.type === 'beam') out.beamWait = Math.max(out.beamWait, w);
      else if (B.ROOMS[p.type]) out.roomWait = Math.max(out.roomWait, w);
    }
  }
  return out;
}

for (const [seed, side] of [[2, 1]]) {
  const r = drought(seed, side);
  const tag = `seed ${seed} side ${side}`;
  check(r.first != null && r.first < 330, `${tag}: a condenser should stand within about five minutes of the water running out (${r.first == null ? 'never' : Math.round(r.first) + ' s'})`);
  check(r.minCrew >= r.crew0 * 0.6, `${tag}: most of the crew should live through it (${r.crew0} -> min ${r.minCrew})`);
  check(r.beamWait <= 90, `${tag}: a prop beam should not sit unreachable for long (${Math.round(r.beamWait)} s)`);
  check(r.roomWait <= 150, `${tag}: a room should not sit unreachable behind another blueprint (${Math.round(r.roomWait)} s)`);
  console.log(`[brinkhold-drought] ${tag}: condenser after ${Math.round(r.first)} s, crew ${r.crew0} -> min ${r.minCrew}, longest unreachable beam ${Math.round(r.beamWait)} s, room ${Math.round(r.roomWait)} s`);
}

// ---- a face room is never planned across the walkway to another one, in either order
// Face rooms are reached along the gallery's floor out to the cliff. Where the cliff is ragged a 1x1 room (a condenser) sits
// further out on the floor row than a 2x2 (a howitzer), so the 2x2's footprint can land on the walkway to the 1x1.
{
  const SKY = B.SKY;
  // Play seeds until some gallery has a ragged face and a free slot for a condenser at the far end of it.
  let found = null;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1] });
    while (!M.over && M.time < 1800 && !found) {
      B.step(M, 0.05);
      M.events.length = 0;
      if (Math.round(M.time * 20) % 600 !== 0) continue;
      for (const F of M.sides) {
        const f = B.homeField(F);
        const spot = B.aiSlot(M, F, 'condenser', f);
        if (!spot) continue;
        for (let k = 1; k < F.gals; k++) {
          const g = B.galRow(F, k);
          const a = F.face[g - SKY];
          const b = F.face[g + 1 - SKY];
          if (b > a && spot.r === g + 1 && spot.c === b - 1 && B.checkPlan(F, 'howitzer', a - 2, g).ok) found = { M, F, k, g, a, b, f };
        }
      }
    }
    if (found) break;
  }
  check(found, 'a ragged-faced gallery with a free condenser slot should turn up in the first 30 minutes of seeds 1 to 6');
  const { M, F, g, a, b, f } = found;
  const E = B.galEnd(F, found.k);
  // What a blueprint planned now must stay off: the walkway out to a pending face room, and any room blueprint.
  const clash = (spot, type, pendingC) => {
    const cells = [...B.footprint(type, spot.c, spot.r), ...spot.extra.map(([x, y]) => B.idx(x, y))];
    const walkway = new Set();
    if (pendingC != null) for (let x = E + 1; x < pendingC; x++) walkway.add(B.idx(x, g + 1));
    return cells.some((i) => walkway.has(i) || (F.planAt[i] && !B.isFix(B.planById(F, F.planAt[i]).type)));
  };
  // Condenser first, then a howitzer.
  const first = B.placePlan(M, F, 'condenser', b - 1, g + 1);
  check(first.ok, `the condenser should be plannable at the end of the gallery (${first.why})`);
  const second = B.aiSlot(M, F, 'howitzer', f);
  check(!second || !clash(second, 'howitzer', b - 1), 'a howitzer must not be planned across the walkway to a condenser that is still a blueprint');
  const plan = F.plans.find((p) => p.type === 'condenser');
  B.cancelPlan(F, plan);
  // Howitzer first, then a condenser.
  const big = B.placePlan(M, F, 'howitzer', a - 2, g);
  check(big.ok, `the howitzer should be plannable on the ragged face (${big.why})`);
  const small = B.aiSlot(M, F, 'condenser', f);
  check(!small || !clash(small, 'condenser', null), 'a condenser must not be planned with its walkway under a howitzer blueprint');
}

// ---- the AI does not plan a prop where nobody can stand to build it
// A weak ceiling cell in a pocket sealed inside the rock: the AI's shoring must leave it alone (a beam planned there would
// never be built, and for a dig held up by it the AI would wait for ever).
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1] });
  while (!M.over && M.time < 300) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  const F = M.sides[0];
  let spot = -1;
  for (let r = B.SKY + 12; r < B.GH - 6 && spot < 0; r++) {
    for (let c = 6; c < B.GW - 6 && spot < 0; c++) {
      let solid = true;
      for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) if (F.kind[B.idx(c + dx, r + dy)] !== B.STONE) solid = false;
      if (solid) spot = B.idx(c, r);
    }
  }
  check(spot >= 0, 'there should be a block of solid rock to hollow a pocket out of');
  F.kind[spot] = B.OPEN;
  F.weak[spot] = 1;
  const before = F.plans.length;
  B.aiShore(M, F);
  const there = F.plans.filter((p) => p.type === 'beam' && p.r === B.rowOf(spot) && Math.abs(p.c - B.colOf(spot)) <= 2);
  check(there.length === 0, `no prop should be planned in a pocket nobody can reach (${there.length} of ${F.plans.length - before} new plans)`);
}

// ---- the AI drops a prop beam nobody can reach
// A pocket of open air sealed inside solid rock, with a beam planned in it: no crew can ever stand beside it. The AI
// should give the blueprint up (a minute and a bit) instead of keeping it for good, as the dig it was meant to secure waits on it.
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1] });
  while (!M.over && M.time < 300) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  const F = M.sides[0];
  let spot = -1;
  for (let r = B.SKY + 12; r < B.GH - 6 && spot < 0; r++) {
    for (let c = 6; c < B.GW - 6 && spot < 0; c++) {
      let solid = true;
      for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && F.kind[B.idx(c + dx, r + dy)] !== B.STONE) solid = false;
      if (solid && F.kind[B.idx(c, r)] === B.STONE) spot = B.idx(c, r);
    }
  }
  check(spot >= 0, 'there should be a block of solid rock to hollow a pocket out of');
  F.kind[spot] = B.OPEN;
  const made = B.placePlan(M, F, 'beam', B.colOf(spot), B.rowOf(spot), { first: true });
  check(made.ok, `the beam should be plannable in the pocket (${made.why})`);
  const plan = F.plans.find((p) => p.type === 'beam' && p.c === B.colOf(spot) && p.r === B.rowOf(spot));
  check(plan, 'the beam plan should exist');
  for (let t = 0; t < 5; t += 0.05) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  check(plan.status === 'unreachable', `a beam in a sealed pocket should read as unreachable, not "${plan.status}"`);
  for (let t = 0; t < 40; t += 0.05) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  check(F.plans.includes(plan), 'the AI should wait before giving a beam up: it may be reachable in a moment');
  for (let t = 0; t < 40; t += 0.05) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  check(!F.plans.includes(plan), 'the AI should cancel a prop beam that has stayed unreachable for over a minute');
}

console.log('[brinkhold-drought] ok');
