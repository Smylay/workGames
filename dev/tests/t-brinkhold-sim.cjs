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
  // Only a ladder blocks a room, not a beam: a room over a beam must never be refused because of the beam,
  // and the rooms that fit the spot in every other way must be accepted.
  const accepted = Object.keys(B.ROOMS).filter((t) => B.checkPlace(F, t, c, r).ok);
  check(accepted.includes('plate') && accepted.includes('mine'), `a plate and a mine shaft should both be allowed over a beam; accepted: ${accepted.join(', ') || 'nothing'}`);
  for (const t of Object.keys(B.ROOMS)) {
    if (t === 'core') continue;
    const why = B.checkPlace(F, t, c, r).why || '';
    // A wide room can overlap the shaft's ladder, and "Take the ladder out first" is a fair refusal: only the beam must not be the reason.
    check(!/beam|take it out|remove it|pull it/i.test(why), `a ${t} over a beam was refused because of the beam: "${why}"`);
  }
  const depotOver = B.checkPlace(F, 'depot', c, r);
  check(depotOver.ok || depotOver.why === 'Needs a floor of rock under it', `a depot over a beam should only ever be refused for its floor: "${depotOver.why}"`);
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

// ---- the core is buried, and how deep depends on the side and the difficulty: your own core is buried
// Easy 5 cells of rock, Normal 3, Hard 2; the enemy's runs the other way (Easy 2, Normal 3, Hard 5), so Easy
// leaves them nearly in the open and Hard buries them. The rock is over the chasm side and on top.
{
  const cover = { easy: [5, 2], normal: [3, 3], hard: [2, 5] }; // [yours, theirs]
  for (const diff of Object.keys(cover)) {
    for (const seed of [1, 2, 3, 7, 11, 19, 42]) {
      const M = B.createMatch({ seed, diff, ai: [] });
      for (const F of M.sides) {
        const core = F.byId.get(F.coreId);
        const want = cover[diff][F.side];
        const tag = `${diff} seed ${seed} side ${F.side}`;
        check(F.cover === want, `${tag}: the hold says cover ${F.cover}, want ${want}`);
        for (let dr = 0; dr < 2; dr++) {
          let n = 0;
          for (let c = core.c + 2; c < B.GW && F.kind[idx(c, core.r + dr)] === B.STONE; c++) n++;
          check(n >= want, `${tag}: only ${n} cells of rock between the core and the chasm (want ${want})`);
          // "at least" would pass a hold buried far too deep: the first gallery must sit right behind that rock
          check(n <= want + 3, `${tag}: ${n} cells of rock between the core and the chasm is far more than ${want}`);
        }
        let up = 0;
        for (let r = core.r - 1; r >= 0 && F.kind[idx(core.c, r)] === B.STONE; r--) up++;
        check(up >= want, `${tag}: only ${up} cells of rock on top of the core`);
        check(core.r - B.SKY === want, `${tag}: the core sits ${core.r - B.SKY} rows below the sky, want ${want}`);
        check(!B.exposedRoom(F, core), `${tag}: the core starts exposed`);
        check(weakCount(F) === 0, `${tag}: the start has unheld ceiling`);
        check(F.crew.every((cr) => F.node[cr.at] || F.node[cr.at - B.GW]), `${tag}: crew start out of reach`);
      }
      // Fair wall: the two holds still face the same cliff, whatever the depth.
      check(M.sides[0].face.every((v, i) => v === M.sides[1].face[i]), `${diff} seed ${seed}: the two holds should share one cliff profile`);
    }
  }
  // Your own hold is the same as before on every difficulty; only theirs moved (Normal moved nothing).
  const same = (a, b) => a.kind.every((v, i) => v === b.kind[i]);
  for (const diff of ['easy', 'normal', 'hard']) {
    const M = B.createMatch({ seed: 7, diff, ai: [] });
    const own = B.createMatch({ seed: 7, diff, ai: [], cover: [B.DIFFS[diff].cover, B.DIFFS[diff].cover] });
    check(same(M.sides[0], own.sides[0]), `${diff}: your own hold should not change with the enemy's depth`);
    check(same(M.sides[1], own.sides[1]) === (diff === 'normal'), `${diff}: the enemy hold should differ from the shared-depth one exactly when the depths differ`);
  }
  // A save carries the depths. One written before that (no `cv`) comes back with the one shared depth it was made with.
  const M = B.createMatch({ seed: 7, diff: 'hard', ai: [] });
  const save = B.serialise(M);
  check(JSON.stringify(save.cv) === '[2,5]', `a save should carry both depths: ${JSON.stringify(save.cv)}`);
  const back = B.restore(JSON.parse(JSON.stringify(save)));
  check(back.sides[0].cover === 2 && back.sides[1].cover === 5, 'a restored hard siege should keep 2 and 5');
  check(back.sides[1].gal0 === M.sides[1].gal0 && back.sides[1].shaft === M.sides[1].shaft, 'a restored enemy hold should keep its own gallery rows');
  const old = JSON.parse(JSON.stringify(B.serialise(B.createMatch({ seed: 7, diff: 'easy', ai: [], cover: [5, 5] }))));
  delete old.cv;
  const oldBack = B.restore(old);
  check(oldBack && oldBack.sides[0].cover === 5 && oldBack.sides[1].cover === 5, 'an older Easy save should come back with cover 5 on both holds');
}

// ---- guns dig toward a buried core
{
  const M = B.createMatch({ seed: 7, diff: 'hard', ai: [] });
  const foe = M.sides[1];
  const core = foe.byId.get(foe.coreId);
  let shots = 0;
  while (!B.exposedRoom(foe, core) && shots < 60) {
    const cell = B.breachCell(foe, core);
    check(cell >= 0, 'there should always be a cell to breach');
    check(B.colOf(cell) >= core.c - 1 && Math.abs(B.rowOf(cell) - core.r) <= 4, `the breach cell is nowhere near the core: ${B.colOf(cell)},${B.rowOf(cell)}`);
    foe.kind[cell] = B.OPEN; // as if shelled away
    foe.ver++;
    shots++;
  }
  check(B.exposedRoom(foe, core), 'blasting the cover should expose the core');
  check(shots >= 2 && shots <= 12, `the way in took ${shots} cells`);
}

// ---- a cave-in over the buried core brings down the rooms above it, but never the core.
// Easy, a hall 2 high and 6 wide dug straight over the core, propped by two columns of beams that stand
// on the core. Pull the beams and about a minute later the roof comes down. Playing it through is the only
// way to catch a fill that runs on through the core (the core's cells are open ground, like the hall).
for (const seed of [7, 3]) {
  const M = B.createMatch({ seed, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  const tag = `easy seed ${seed}`;
  const r0 = core.r - 2;
  const r1 = core.r - 1;
  const c0 = core.c - 2;
  const c1 = core.c + 3;
  // The hall needs rock above it and rock at both ends, or the setup below says nothing.
  for (let c = c0 - 1; c <= c1 + 1; c++) check(B.isRockK(F.kind[idx(c, r0 - 1)]), `${tag}: no rock over the hall at column ${c}`);
  check(B.isRockK(F.kind[idx(c0 - 1, r0)]) && B.isRockK(F.kind[idx(c1 + 1, r1)]), `${tag}: the hall is not walled in at its ends`);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) F.kind[idx(c, r)] = B.OPEN;
  const beams = [];
  for (let r = r0; r <= r1; r++) {
    for (const c of [core.c, core.c + 1]) {
      const i = idx(c, r);
      F.fix[i] = B.BEAM;
      F.fixHp[i] = B.FIX.beam.hp;
      beams.push(i);
    }
  }
  const depot = B.addRoom(F, 'depot', core.c, r1); // an ordinary room standing on the core, right in the fall zone
  F.ver++;
  F.structDirty = true;
  stepFor(M, 3);
  check(weakCount(F) === 0, `${tag}: the propped hall should hold (${weakCount(F)} weak cells)`);
  for (const i of beams) check(B.removeFix(M, F, i), `${tag}: could not pull a beam`);
  stepFor(M, 0.5);
  check(weakCount(F) > 0, `${tag}: with the beams out the hall should be unheld`);
  let destroyed = [];
  for (let t = 0; t < 150 && !F.stats.collapses && !M.over; t += 1 / 30) {
    B.step(M, 1 / 30);
    for (const e of M.events) if (e.t === 'destroyed' && e.side === 0) destroyed.push(e.type + ':' + e.why);
    M.events.length = 0;
  }
  check(F.stats.collapses > 0, `${tag}: the unheld hall never caved in, so the test shows nothing`);
  check(!M.over, `${tag}: the cave-in ended the match (${destroyed.join(', ')})`);
  check(F.byId.get(F.coreId) === core, `${tag}: the core is gone after the cave-in (${destroyed.join(', ')})`);
  for (let y = core.r; y < core.r + 2; y++) for (let x = core.c; x < core.c + 2; x++) {
    check(F.roomAt[idx(x, y)] === core.id && F.kind[idx(x, y)] === B.OPEN, `${tag}: the core's cell ${x},${y} was filled with rock`);
  }
  check(!F.byId.has(depot.id) && destroyed.includes('depot:crushed'), `${tag}: the room under the roof should have been crushed (${destroyed.join(', ')})`);
  for (let c = core.c; c <= core.c + 1; c++) check(F.kind[idx(c, r0)] === B.RUBBLE && F.kind[idx(c, r1)] === B.RUBBLE, `${tag}: the fall should have filled the hall above the core at column ${c}`);
  stepFor(M, 120); // and it stays up: the rubble does not roll on into the core
  check(!M.over && F.byId.get(F.coreId) === core, `${tag}: the core fell after the dust settled`);
}

// ---- both holds play on from the new start without anything caving in at once
for (const diff of ['easy', 'hard']) {
  const M = B.createMatch({ seed: 3, diff, ai: [0, 1], ceasefire: 99999 });
  stepFor(M, 360);
  for (const F of M.sides) {
    check(F.stats.collapses === 0, `${diff}: side ${F.side} had a cave-in in the first 6 minutes`);
    check(F.rooms.length > 3, `${diff}: side ${F.side} built only ${F.rooms.length} rooms in 6 minutes`);
  }
}

// ---- wreckage rises from the valley, drifts, and is caught by grapples
{
  const M = B.createMatch({ seed: 2, diff: 'hard', ai: [0, 1], ceasefire: 99999 });
  check(M.wreck.length >= 6 && M.wreck.length <= 12, `the match should start with some wreckage drifting, not ${M.wreck.length}`);
  const first = M.wreck[0];
  const y0 = first.y;
  const frozen = new Map();
  let caught = 0;
  let rareSeen = 0;
  let rareCaught = 0;
  let frozenChecks = 0;
  let dropped = 0;
  for (let t = 0; t < 30 * 60; t += 0.1) {
    B.step(M, 0.1);
    for (const e of M.events) {
      if (e.t === 'snagLost') dropped++;
      if (e.t === 'wreck' && e.rare) rareSeen++;
      if (e.t === 'salvage') (caught++, e.rare && rareCaught++);
    }
    M.events.length = 0;
    for (const p of M.wreck) {
      check(Number.isFinite(p.x) && Number.isFinite(p.y), 'a piece of wreckage has a broken position');
      if (p.snag) {
        const was = frozen.get(p.id);
        if (was) {
          check(was[0] === p.x && was[1] === p.y, 'a piece on a hook must stay where it is until it is reeled in');
          frozenChecks++;
        } else frozen.set(p.id, [p.x, p.y]);
      } else frozen.delete(p.id);
    }
    if (t > 9.9 && t < 10.05) check(M.wreck.includes(first) ? first.y < y0 : true, 'wreckage should rise up the chasm');
    check(M.wreck.length <= 30, 'wreckage is piling up');
  }
  check(rareSeen >= 15, `rare wreckage came only ${rareSeen} times in 30 minutes`);
  check(caught >= 5, `the grapples caught only ${caught} pieces in 30 minutes`);
  check(frozenChecks > 0, 'no piece was ever seen on a hook');
  // Operators step away to drink and sleep, and an enabled, powered arm waits for them (breaks run up to ~40 s in AI play):
  // normal play must never make a hook let go.
  check(dropped === 0, `${dropped} hooks let go of their piece in normal play: arms whose operator is on a break should wait`);
  console.log(`[brinkhold-sim] wreckage: ${caught} caught (${rareCaught} rare) of ~${rareSeen} rare`);
}
// ---- a clicked piece is reported as ordered (the game toasts those), an automatic catch is not
{
  const M = B.createMatch({ seed: 2, diff: 'hard', ai: [0, 1], ceasefire: 99999 });
  let order = null;
  let autoCatches = 0;
  let orderedSeen = 0;
  for (let t = 0; t < 40 * 60 && !(order && order.done && autoCatches > 0); t += 0.1) {
    if (!order) {
      // Click a common piece with a free arm of ours, from beyond what the arm takes on its own.
      for (const room of M.sides[0].rooms) {
        if (order || room.type !== 'grapple' || !room.built || room.snag || room.eff < 0.5 || !B.canSee(M.sides[0], room)) continue;
        const tip = B.muzzle(M.sides[0], room);
        const p = M.wreck.find((q) => !q.snag && !q.rare && Math.hypot(q.x - tip.x, q.y - tip.y) > B.AUTO_REACH + 40 && Math.hypot(q.x - tip.x, q.y - tip.y) < B.CLICK_REACH - 40);
        if (p && B.snagWreck(M, 0, p.id) === '') {
          check(room.snagOrdered === true, 'a clicked piece should mark its arm as sent for it');
          const back = B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
          check(back.sides[0].byId.get(room.id).snagOrdered === true, 'a save made mid-snag should remember the piece was clicked');
          order = { arm: room.id, id: p.id, done: false };
        }
      }
    }
    B.step(M, 0.1);
    for (const e of M.events) {
      if (e.t !== 'salvage') continue;
      check(typeof e.ordered === 'boolean', 'a salvage event should say whether it was ordered');
      if (e.rare) check(e.ordered, 'a rare piece is only ever caught on order');
      else if (!e.ordered) autoCatches++;
      if (e.ordered && order && e.id === order.arm && e.side === 0) order.done = true;
      if (e.ordered) orderedSeen++;
    }
    M.events.length = 0;
  }
  check(order, 'no free arm ever had a common piece in click range but out of automatic reach');
  check(order.done, 'the clicked piece was never hauled in as an ordered catch');
  check(autoCatches > 0, 'arms should take common pieces on their own, unordered');
  console.log(`[brinkhold-sim] salvage: ${orderedSeen} ordered, ${autoCatches} automatic`);
}

// ---- an arm left without crew or power mid-snag lets its piece go, so another arm can take it
{
  const M = B.createMatch({ seed: 2, diff: 'hard', ai: [0, 1], ceasefire: 99999 });
  let arm = null;
  for (let t = 0; t < 40 * 60 && !arm; t += 0.1) {
    B.step(M, 0.1);
    M.events.length = 0;
    for (const F of M.sides) for (const room of F.rooms) if (!arm && room.type === 'grapple' && room.snag && room.snagT < 0.3) arm = { room, F };
  }
  check(arm, 'no grapple ever started a snag in 40 minutes');
  const { room, F } = arm;
  const piece = M.wreck.find((p) => p.id === room.snag);
  check(piece && piece.snag === room.id, 'the hooked piece should know its arm');
  const lost = [];
  const advance = (secs, until) => {
    for (let t = 0; t < secs; t += 0.1) {
      B.step(M, 0.1);
      for (const e of M.events) if (e.t === 'snagLost') lost.push(e);
      M.events.length = 0;
      if (until && until()) return true;
    }
    return false;
  };
  // Only continuous idleness counts. Switch the arm off for 12 s, back on until its operator is back, then off for
  // another 12 s: a running total of 24 s would have dropped the piece, 12 s in a row must not.
  room.enabled = false; // the player switches the arm off: its operator walks away
  advance(12);
  check(room.eff < 0.05 && room.snag === piece.id, `the arm should be idle but still holding (eff ${room.eff})`);
  room.enabled = true;
  check(advance(60, () => room.eff >= 0.05 || !room.snag) && room.snag === piece.id, 'the operator should come back to a switched-on arm');
  check(room.snagStall === 0, `a working arm should clear its stall time (${room.snagStall})`);
  room.enabled = false;
  advance(5);
  const frozenAt = room.snagT;
  const mid = B.restore(JSON.parse(JSON.stringify(B.serialise(M)))).sides[F.side].byId.get(room.id);
  check(mid.snag === room.snag && mid.snagStall > 3 && mid.snagStall < 7, `a save should keep the stall time (${mid.snagStall})`);
  advance(7);
  check(room.snag === piece.id && piece.snag === room.id, 'two separate stalls must not add up to a release');
  check(Math.abs(room.snagT - frozenAt) < 1e-6, 'a stopped arm should not reel in');
  check(lost.length === 0, 'nothing should have been dropped yet');
  advance(B.SNAG_STALL + 6);
  check(room.snag === 0, `a switched-off arm should let go after ${B.SNAG_STALL} s without crew`);
  check(piece.snag !== room.id, 'the piece should be free of the idle arm');
  check(lost.length === 1 && lost[0].id === room.id && lost[0].piece === piece.id && typeof lost[0].ordered === 'boolean', `the release should say so once: ${JSON.stringify(lost)}`);
  // The release clears the AI's "done" mark. The AI's next tick may already have scheduled its reaction to the freed piece
  // (a time in the future), so what must not be there is the finished mark, Infinity.
  if (F.ai) check(F.ai.seen[piece.id] !== Infinity, `the AI should be able to order a released piece again (seen ${F.ai.seen[piece.id]})`);
}

{
  const M = B.createMatch({ seed: 5, diff: 'normal', ai: [] });
  const why = B.snagWreck(M, 0, M.wreck[0].id);
  check(/Grapple Arm/.test(why), `with no grapple, clicking wreckage should say so: "${why}"`);
  check(B.snagWreck(M, 0, 99999) === 'Gone', 'a missing piece should be reported gone');
}

// ---- placement hints only count spots the crew can walk to
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  // A spot right in the starting hall is reachable.
  let near = null;
  for (let r = core.r; r <= core.r + 1 && !near; r++) for (let c = 0; c < B.GW - 1 && !near; c++) if (B.checkPlace(F, 'depot', c, r).ok) near = { c, r };
  check(near, 'there should be a free spot for a depot in the starting hall');
  check(B.planStands(F, { type: 'depot', c: near.c, r: near.r }).length > 0, 'a spot in the starting hall should be reachable');
  // Deep in the rock, with no floor within reach, it is not.
  check(B.planStands(F, { type: 'depot', c: 1, r: B.GH - 3 }).length === 0, 'a spot buried far from any floor should not be reachable');
}

// ---- a gun hangs off rock: when a shot takes the last of it, the gun goes down the chasm
{
  const fresh = () => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    B.grantTech(F, 'all');
    return { M, F, foe: M.sides[1] };
  };
  /** The first spot down the cliff where a room of this type may hang from the bare face. */
  const spot = (F, type, from = B.SKY + 6) => {
    for (let r = from; r < B.GH; r++) for (let c = B.GW - 1; c >= 0; c--) if (B.checkPlace(F, type, c, r).ok) return [c, r];
    return null;
  };
  const rock = (F, room) => B.around(room.c, room.r, room.w, room.h).filter(([x, y]) => B.rockAt(F, x, y));
  /** Shoot the rock round a room away, all but `leave` blocks of it. */
  const shootOut = (M, foe, F, room, leave = 0) => {
    for (const [x, y] of rock(F, room).slice(leave)) for (let k = 0; k < 40 && B.rockAt(F, x, y); k++) B.damageCell(M, foe, F, x, y, 60, 1);
  };
  const fell = (M, id) => M.events.some((e) => e.t === 'destroyed' && e.id === id && e.why === 'fell');

  for (const type of ['autocannon', 'howitzer', 'grapple', 'plate']) {
    const { M, F, foe } = fresh();
    const at = spot(F, type);
    check(at, `setup: a ${type} should fit on the cliff`);
    const room = B.addRoom(F, type, at[0], at[1]);
    check(B.hangs(type) && B.held(F, room), `a ${type} on the cliff should be held by it`);
    check(B.footing(F, room) === rock(F, room).length && B.footing(F, room) > 0, `its footing should be the rock it touches (${B.footing(F, room)})`);
    M.events.length = 0;
    shootOut(M, foe, F, room, 1);
    check(F.byId.get(room.id) && !fell(M, room.id), `a ${type} should hang on by its last block`);
    shootOut(M, foe, F, room);
    // The hole behind it may leave a ledge it can still stand on, like the end of a tunnel: that has to go as well.
    for (const [x, y, side] of B.around(at[0], at[1], room.w, room.h)) if (side === 'in' || side === 'out') for (let k = 0; k < 40 && B.rockAt(F, x, y + 1); k++) B.damageCell(M, foe, F, x, y + 1, 60, 1);
    check(!F.byId.get(room.id) && fell(M, room.id), `and fall when that goes (${JSON.stringify(M.events.map((e) => [e.t, e.why]))})`);
    check(!F.roomAt.includes(room.id), `a fallen ${type} should leave its cells empty`);
  }
  // Only guns, arms and plates fall: a room dug into the rock stays put.
  check(!B.hangs('depot') && !B.hangs('core') && !B.hangs('quarters'), 'a room inside the rock should not be the falling kind');
  // The player's own digging is a different path and drops nothing by itself; and nothing falls in a save and restore.
  {
    const { M, F, foe } = fresh();
    const at = spot(F, 'autocannon');
    const gun = B.addRoom(F, 'autocannon', at[0], at[1]);
    shootOut(M, foe, F, gun, 1);
    const R = B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
    const G = R.sides[0].byId.get(gun.id);
    check(G && B.held(R.sides[0], G) && B.footing(R.sides[0], G) === 1, 'a gun on its last block should come back from a save still on it');
    for (let k = 0; k < 20; k++) B.step(R, 0.05);
    check(R.sides[0].byId.get(gun.id), 'and still be there a second later');
    M.events.length = 0;
  }
}

console.log('[brinkhold-sim] ok');
