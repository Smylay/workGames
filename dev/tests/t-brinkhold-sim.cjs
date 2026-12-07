// Brinkhold rules, headless in Node (no browser): beams behind rooms, the start layout, and more
// as the sim grows. Fails with a non-zero exit code on the first broken rule.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-sim] FAIL: ${msg}`);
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
const weakCount = (F) => Array.from(F.weak).reduce((a, b) => a + b, 0);

// ---- beams stand behind rooms
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const beamCell = F.fix.findIndex((v, i) => v === B.BEAM && !F.roomAt[i] && B.rowOf(i) >= B.SKY);
  check(beamCell >= 0, 'the starting hold should have a beam to build over');
  const c = B.colOf(beamCell);
  const r = B.rowOf(beamCell);
  check(B.checkFix(F, 'beam', c, r).why === 'There is a beam there', 'a second beam in the same cell should be refused');
  // A 1x1 room over the beam: only ladders block a room.
  const spot = ['plate', 'condenser', 'autocannon'].find((t) => B.checkPlace(F, t, c, r).ok);
  const depotOver = B.checkPlace(F, 'depot', c, r);
  check(depotOver.ok || /floor|Something|chasm|ground/.test(depotOver.why), `a depot over a beam should not say "take the beam out": ${depotOver.why}`);
  void spot;
  // A ladder in a room's cell is still refused; a beam is not.
  const ladderCell = F.fix.findIndex((v) => v === B.LADDER);
  check(ladderCell >= 0, 'the starting hold should have a ladder');
  check(!B.checkPlace(F, 'depot', B.colOf(ladderCell), B.rowOf(ladderCell)).ok, 'a room may not go over a ladder');
}

// ---- a room built over a beam leaves it standing and holding the roof
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [] });
  const F = M.sides[0];
  // Find two free floor cells in a row next to an existing beam, in the opening gallery.
  let found = null;
  for (let i = 0; i < B.N && !found; i++) {
    if (F.fix[i] !== B.BEAM || F.roomAt[i]) continue;
    const c = B.colOf(i);
    const r = B.rowOf(i);
    for (const c0 of [c, c - 1]) {
      const chk = B.checkPlan(F, 'depot', c0, r);
      if (chk.ok && !chk.cells.length) found = { c0, r, beam: i };
    }
  }
  check(found, 'no spot for a depot over a beam');
  const before = weakCount(F);
  const pl = B.placePlan(M, F, 'depot', found.c0, found.r);
  check(pl.ok, `could not plan the depot: ${pl.why}`);
  const bp = B.placePlan(M, F, 'beam', found.c0 === B.colOf(found.beam) ? found.c0 + 1 : found.c0, found.r);
  check(bp.ok, `a beam behind a planned room should be allowed: ${bp.why}`);
  stepFor(M, 900);
  const depot = F.rooms.find((x) => x.type === 'depot');
  check(depot, 'the crew should have built the depot');
  check(F.fix[found.beam] === B.BEAM, 'the beam should stay behind the room');
  check(F.ground[found.beam] === 1, 'a beam behind a room still stands on the floor');
  check(weakCount(F) <= before, 'building over the beam should not weaken the roof');
  // Taking the room down leaves the beam.
  B.demolish(M, F, depot);
  check(F.fix[found.beam] === B.BEAM, 'demolishing the room should leave its beam');
}

console.log('[brinkhold-sim] ok');
