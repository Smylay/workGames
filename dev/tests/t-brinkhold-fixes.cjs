// Brinkhold fixes from play, headless in Node:
//  - built ladders, beams and reinforcement can be pulled out (half the alloy back), never from under someone on a ladder,
//    and a beam says how much ceiling it holds up before it goes;
//  - a grapple hand reeling a piece in sees it home before a break, and keeps the post while it does, so the piece
//    is not left hanging in the air;
//  - the player's room blueprints are supplied in the order they were laid (a cheap one laid later waits its turn),
//    "Build next" changes that, and the AI's own blueprints are untouched by it.
// Fails with a non-zero exit code on the first broken rule.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-fixes] FAIL: ${msg}`);
    process.exit(1);
  }
}
const stepFor = (M, secs) => {
  for (let k = 0, n = Math.round(secs * 10); k < n; k++) {
    B.step(M, 0.1);
    M.events.length = 0;
  }
};
const clone = (M) => B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
const openWeak = (F) => {
  let n = 0;
  for (let i = 0; i < B.N; i++) if (F.weak[i] && F.kind[i] === B.OPEN) n++;
  return n;
};

// ================================================================ structure pieces come out
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
  stepFor(M, 600); // an AI-built hold: ladders, beams and some reinforcement
  const F = M.sides[0];
  const of = { ladder: [], beam: [], reinforce: [] };
  for (let i = 0; i < B.N; i++) {
    const t = B.fixType(F, i);
    if (t) of[t].push(i);
  }
  check(of.ladder.length && of.beam.length && of.reinforce.length, `the hold should have all three pieces by 10 minutes: ${JSON.stringify(Object.fromEntries(Object.entries(of).map(([k, v]) => [k, v.length])))}`);
  check(B.fixType(F, F.kind.findIndex((k, i) => k === B.OPEN && !F.fix[i] && !F.reinf[i])) === '', 'an empty open cell has no piece');

  // How much ceiling a beam holds is what actually cracks once it is out; asking changes nothing.
  const before = JSON.stringify(B.serialise(M));
  const weak0 = Array.from(F.weak).join('');
  const ground0 = Array.from(F.ground).join('');
  const holds = of.beam.map((i) => {
    const n = B.fixHolds(F, i);
    // after every call, not just the last: a beam holding nothing would hide one that left the hold changed
    check(Array.from(F.weak).join('') === weak0 && Array.from(F.ground).join('') === ground0, `asking what beam ${i} holds must leave the weak and grounded cells as they were`);
    return n;
  });
  check(JSON.stringify(B.serialise(M)) === before, 'asking what a beam holds must leave the hold exactly as it was');
  check(holds.some((n) => n > 0) && holds.some((n) => n === 0), `some beams should hold ceiling up and some not: ${holds}`);
  for (const [k, i] of of.beam.entries()) {
    const W = clone(M).sides[0];
    const base = (B.structure(W), openWeak(W));
    const core = W.byId.get(W.coreId);
    const alloy = core.inv.alloy || 0;
    check(B.removeFix(M, W, i), `beam ${i} should come out`);
    check(W.fix[i] === 0 && B.fixType(W, i) === '', 'the beam should be gone');
    check((core.inv.alloy || 0) - alloy === Math.floor(B.FIX.beam.cost.alloy / 2), 'half a beam\'s alloy should come back');
    W.structDirty = true;
    B.structure(W);
    check(openWeak(W) - base === holds[k], `beam ${i}: said it held ${holds[k]} cells, ${openWeak(W) - base} went unheld`);
  }
  for (const i of of.reinforce) {
    const W = clone(M).sides[0];
    const base = (B.structure(W), openWeak(W));
    const n = B.fixHolds(W, i);
    check(B.removeFix(M, W, i) && W.reinf[i] === 0, 'reinforcement should strip off');
    W.structDirty = true;
    B.structure(W);
    check(openWeak(W) - base === n, `reinforcement ${i}: said it held ${n}, ${openWeak(W) - base} went unheld`);
  }
  check(of.ladder.every((i) => B.fixHolds(F, i) === 0), 'a ladder holds no ceiling');

  // Never a ladder with someone on it: they would fall. Off it, it comes out.
  const W = clone(M).sides[0];
  const i = of.ladder.find((j) => !W.crew.some((c) => c.at === j));
  check(i != null, 'some ladder should be free of crew');
  const cr = W.crew.find((c) => !c.sol);
  const home = cr.at;
  cr.at = i;
  check(B.crewOnLadder(W, i), 'a crew member standing on the ladder should count as on it');
  check(!B.removeFix(M, W, i) && W.fix[i] === B.LADDER, 'a ladder with someone on it must not come out');
  cr.at = home;
  check(!B.crewOnLadder(W, i), 'once they step off, nobody is on it');
  B.walkGraph(W);
  const ver = W.walkVer;
  check(B.removeFix(M, W, i) && W.fix[i] === 0, 'with nobody on it, the ladder should come out');
  B.walkGraph(W);
  check(W.walkVer !== ver, 'pulling a ladder out should make the crew find new paths');
  console.log(`[brinkhold-fixes] pieces: ${of.ladder.length} ladders, ${of.beam.length} beams (${holds.filter((n) => n).length} holding ceiling), ${of.reinforce.length} reinforced`);
}

// ================================================================ the grapple hand sees the piece home
// A save does not keep what each crew member is doing (they pick a job afresh), so each case replays the match
// to the same moment rather than restoring a copy: the sim is deterministic.
/** A free stretch of open floor for a room of this type: open, unbuilt, no ladder, rock or a room under it. */
function freeSpot(F, type) {
  const s = B.ROOMS[type];
  for (let r = B.SKY; r + s.h < B.GH; r++) {
    for (let c = 0; c + s.w <= B.GW; c++) {
      let ok = true;
      for (let y = r; y < r + s.h && ok; y++) for (let x = c; x < c + s.w && ok; x++) {
        const i = B.idx(x, y);
        if (F.kind[i] !== B.OPEN || F.roomAt[i] || F.fix[i] === B.LADDER) ok = false;
      }
      for (let x = c; x < c + s.w && ok; x++) if (F.kind[B.idx(x, r + s.h)] === B.OPEN && !F.roomAt[B.idx(x, r + s.h)]) ok = false;
      if (ok) return { c, r };
    }
  }
  return null;
}
const snagMatch = () => B.createMatch({ seed: 2, diff: 'hard', ai: [0, 1], ceasefire: 99999 });
/** The step at which one of side 0's arms has just started to reel a piece in, its hand at work. */
function midSnag() {
  const M = snagMatch();
  for (let k = 1; k <= 40 * 600; k++) {
    B.step(M, 0.1);
    M.events.length = 0;
    const F = M.sides[0];
    for (const room of F.rooms) {
      if (room.type !== 'grapple' || !room.snag || room.snagT > 0.5 || room.eff < 0.5) continue;
      const hand = F.crew.find((c) => c.post === room.id && c.job && c.job.k === 'op' && c.act === 'work');
      if (hand && (room.snagDur || B.SNAG_TIME) >= 4) return { k, room: room.id, hand: hand.id };
    }
  }
  return null;
}
const start = midSnag();
check(start, 'no arm of ours started reeling a staffed piece in within 40 minutes');
function replay() {
  const M = snagMatch();
  for (let k = 0; k < start.k; k++) {
    B.step(M, 0.1);
    M.events.length = 0;
  }
  return M;
}
/** Run a replay until the piece is in (or 30 s), noting whether the hand stayed on the arm while it was out. */
function reel(set, after) {
  const M = replay();
  const F = M.sides[0];
  const room = F.byId.get(start.room);
  const hand = F.crew.find((c) => c.id === start.hand);
  const ctx = set(M, F, room, hand);
  let stayed = true;
  let left = -1;
  let got = false;
  for (let k = 0; k < 300; k++) {
    const was = room.snag;
    B.step(M, 0.1);
    if (k === 0 && after) after(ctx);
    for (const e of M.events) if (e.t === 'salvage' && e.side === 0 && e.id === room.id) got = true;
    M.events.length = 0;
    const onIt = hand.post === room.id && hand.job && hand.job.k === 'op';
    if (was && room.snag && !onIt) stayed = false;
    if (!room.snag && left < 0 && !onIt) left = k / 10;
    if (got && left >= 0) break;
  }
  return { stayed, got, left, hand, room };
}
{
  // Thirsty, but not badly: they finish the haul, then go for a drink.
  const a = reel((M, F, room, hand) => (hand.water = 0.2));
  check(a.stayed, 'a thirsty grapple hand should stay until the piece is in');
  check(a.got, 'the piece should be hauled in');
  check(a.left >= 0, 'once the piece is in, the thirsty hand should go for a drink');
  // Badly thirsty: they go at once, mid-haul.
  const b = reel((M, F, room, hand) => (hand.water = 0.05));
  check(!b.stayed, 'a parched grapple hand should leave even mid-haul');
  // The control: the same thirst on an arm with nothing on its hook sends them off at once.
  const M = replay();
  const F = M.sides[0];
  const room = F.byId.get(start.room);
  const hand = F.crew.find((c) => c.id === start.hand);
  room.snag = 0;
  const piece = M.wreck.find((p) => p.snag === room.id);
  if (piece) piece.snag = 0;
  hand.water = 0.2;
  B.step(M, 0.1);
  check(!(hand.job && hand.job.k === 'op'), 'a thirsty hand on an idle arm should leave for a drink as before');
  // The post: with every other hand made a soldier, no post is open any more. The hand reeling still sees it home.
  const c = reel((M, F, room, hand) => {
    for (const o of F.crew) if (o !== hand) o.sol = 1;
  });
  check(c.stayed && c.got, `a hand reeling a piece in should keep the post until it is in (stayed ${c.stayed}, got ${c.got})`);
  check(c.left >= 0, 'and then give the post up');
  // Tired, but not worn out: they see it in, then sleep. Worn out: they go.
  const e = reel((M, F, room, hand) => (hand.rest = 0.15));
  check(e.stayed && e.got, 'a tired grapple hand should stay until the piece is in');
  const g = reel((M, F, room, hand) => (hand.rest = 0.03));
  check(!g.stayed, 'a worn-out grapple hand should leave even mid-haul');
  // ...and the drafting sergeant waits for it too: a barracks, a big garrison, and every other hand busy carrying for
  // the moment the draft looks, so the hand at the arm is the only one it could take.
  const d = reel(
    (M, F, room, hand) => {
      const at = freeSpot(F, 'barracks');
      check(at, 'the hold should have room for a barracks');
      B.addRoom(F, 'barracks', at.c, at.r);
      F.garrison = 99;
      F.taskT = 0;
      const lent = [];
      for (const o of F.crew) if (o !== hand && !o.sol && !o.carry) (o.carry = { k: 'ore', n: 1 }), lent.push(o);
      return lent;
    },
    (lent) => {
      for (const o of lent) if (o.carry && o.carry.k === 'ore' && o.carry.n === 1) o.carry = null;
    },
  );
  check(d.stayed && d.got, 'a hand reeling a piece in should not be drafted mid-haul');
  // A hurt hand with a sickbay to go to sees the piece in first, then goes.
  const w = reel((M, F, room, hand) => {
    const at = freeSpot(F, 'sickbay');
    check(at, 'the hold should have room for a sickbay');
    B.addRoom(F, 'sickbay', at.c, at.r);
    hand.hp = B.maxHp(hand) * 0.5;
  });
  check(w.stayed && w.got, 'a hurt grapple hand should see the piece in before going to the sickbay');
  check(w.left >= 0, 'and then go');
  // Switched off mid-haul, the arm lets its hand go (the piece drops after a while, as before).
  const o = reel((M, F, room, hand) => {
    room.enabled = false;
    hand.water = 0.2;
  });
  check(!o.stayed, 'a hand on an arm switched off mid-haul should be free to leave');
  console.log(`[brinkhold-fixes] grapple: a thirsty hand left ${a.left.toFixed(1)} s in, after the piece was home`);
}

// ================================================================ blueprints in the order they were laid
/** The first place a room fits with no digging, clear of `taken`. */
function spot(F, type, taken) {
  for (let r = B.SKY; r < B.GH; r++) {
    for (let c = 0; c < B.GW; c++) {
      const chk = B.checkPlan(F, type, c, r);
      if (!chk.ok || chk.cells.length) continue;
      const cells = B.footprint(type, c, r);
      if (cells.some((i) => taken.has(i))) continue;
      cells.forEach((i) => taken.add(i));
      return { c, r };
    }
  }
  return null;
}
/** A human's hold two minutes in with no alloy anywhere, and blueprints of these types laid in this order (no digging). */
function settled(Bm, types) {
  const M = Bm.createMatch({ seed: 1, diff: 'normal', ai: [1], ceasefire: 99999 });
  const F = M.sides[0];
  for (let k = 0; k < 1200; k++) {
    Bm.step(M, 0.1);
    M.events.length = 0;
  }
  for (const r of F.rooms) if (r.inv) r.inv.alloy = 0;
  for (const cr of F.crew) if (cr.carry && cr.carry.k === 'alloy') cr.carry = null;
  const taken = new Set();
  const out = { M, F, core: F.byId.get(F.coreId) };
  for (const t of types) {
    const at = spot(F, t, taken);
    out[t] = Bm.placePlan(M, F, t, at.c, at.r).plan;
  }
  return out;
}
/** A human's hold with no alloy anywhere, a dear room laid before a cheap one, and 12 alloy every 10 s. */
function laid(Bm, opts = {}) {
  const M = Bm.createMatch({ seed: 1, diff: 'normal', ai: [1], ceasefire: 99999 });
  const F = M.sides[0];
  for (let k = 0; k < 1200; k++) {
    Bm.step(M, 0.1);
    M.events.length = 0;
  }
  const core = F.byId.get(F.coreId);
  for (const r of F.rooms) if (r.inv) r.inv.alloy = 0;
  for (const cr of F.crew) if (cr.carry && cr.carry.k === 'alloy') cr.carry = null;
  const taken = new Set();
  const a = spot(F, 'lab', taken);
  const b = spot(F, 'depot', taken);
  const lab = Bm.placePlan(M, F, 'lab', a.c, a.r).plan;
  const depot = Bm.placePlan(M, F, 'depot', b.c, b.r).plan;
  if (opts.front) Bm.movePlan(F, depot, true);
  const done = {};
  let depotFed = -1;
  let labCovered = -1; // when the lab's whole cost was on site or on its way
  let queuedSeen = false;
  for (let k = 0; k < 6000 && !(done.lab && done.depot); k++) {
    if (k % 100 === 0) core.inv.alloy = (core.inv.alloy || 0) + (opts.drip || 12);
    Bm.step(M, 0.1);
    for (const e of M.events) if (e.t === 'built' && e.side === 0) done[e.type] = done[e.type] || k / 10;
    M.events.length = 0;
    if (depot.status === 'queued') queuedSeen = true;
    if (labCovered < 0 && (lab.have.alloy || 0) + (lab.inc.alloy || 0) >= B.ROOMS.lab.cost.alloy - 1e-9) labCovered = k / 10;
    if (depotFed < 0 && (depot.have.alloy || 0) + (depot.inc.alloy || 0) > 0) depotFed = k / 10;
  }
  return { done, depotFed, labCovered, queuedSeen, lab, F, M };
}
{
  const r = laid(B);
  check(r.done.lab && r.done.depot, `both rooms should be built in 10 minutes: ${JSON.stringify(r.done)}`);
  check(r.done.lab < r.done.depot, `the Research Lab was laid first, so it should be built first: lab ${r.done.lab} s, depot ${r.done.depot} s`);
  check(r.queuedSeen, 'the depot should say it is queued while the lab takes the alloy');
  check(r.labCovered >= 0 && r.depotFed >= r.labCovered, `no alloy should set off for the depot before the lab's whole cost has (depot from ${r.depotFed} s, lab covered at ${r.labCovered} s)`);
  // A foundry's alloy comes in fractions: a hair over a whole unit must not let the depot take a unit the lab needs.
  const q = laid(B, { drip: 12 + 3e-7 });
  check(q.done.lab < q.done.depot, `with alloy in fractions the lab should still be built first: lab ${q.done.lab} s, depot ${q.done.depot} s`);
  check(q.labCovered >= 0 && q.depotFed >= q.labCovered, `with alloy in fractions, no alloy should set off for the depot before the lab's whole cost has (depot from ${q.depotFed} s, lab covered at ${q.labCovered} s)`);
  // What each blueprint asks the haulers for, read straight after one pass of the task list.
  // A hauler who takes a request in the same step draws it down, so the alloy already on its way counts too.
  const asks = (F, plan) =>
    F.tasks.requests.filter((t) => t.plan === plan.id && t.item === 'alloy').reduce((a, t) => a + t.need, 0) +
    F.crew.filter((c) => c.job && c.job.k === 'haul' && c.job.plan === plan.id && c.job.item === 'alloy').reduce((a, c) => a + c.job.n, 0);
  {
    // Fractions: the lab is 8 short and the stores hold a hair over 12. The depot behind it may ask for 4, not 5.
    const { M, F, core, lab, depot } = settled(B, ['lab', 'depot']);
    lab.have.alloy = B.ROOMS.lab.cost.alloy - 8;
    core.inv.alloy = 12 + 3e-7;
    F.taskT = 0;
    B.step(M, 0.1);
    check(asks(F, lab) === 8 && asks(F, depot) === 4, `with 12.0000003 alloy and the lab 8 short, the lab should ask for 8 and the depot for 4 (asked ${asks(F, lab)} and ${asks(F, depot)})`);
  }
  {
    // A ladder blueprint goes first: a room blueprint does not ask for the ladder's alloy.
    const { M, F, core, lab, ladder } = settled(B, ['lab', 'ladder']);
    core.inv.alloy = 20;
    F.taskT = 0;
    B.step(M, 0.1);
    const cost = B.FIX.ladder.cost.alloy;
    check(asks(F, ladder) === cost && asks(F, lab) === 20 - cost, `with 20 alloy, the ladder should ask for ${cost} and the lab for the other ${20 - cost} (asked ${asks(F, ladder)} and ${asks(F, lab)})`);
  }
  const f = laid(B, { front: true });
  check(f.done.depot < f.done.lab, `"Build next" on the depot should put it first: depot ${f.done.depot} s, lab ${f.done.lab} s`);
  check(!f.queuedSeen, 'a blueprint at the front is never queued');
  // Where a blueprint stands, for the panel.
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [1] });
  const F = M.sides[0];
  const taken = new Set();
  const at = (o) => [o.c, o.r];
  const p1 = B.placePlan(M, F, 'lab', ...at(spot(F, 'lab', taken))).plan;
  check(B.placePlan(M, F, 'ladder', ...at(spot(F, 'ladder', taken))).ok, 'a ladder blueprint should go down between the two');
  const p2 = B.placePlan(M, F, 'depot', ...at(spot(F, 'depot', taken))).plan;
  check(JSON.stringify(B.planQueue(F, p1)) === '{"ahead":0,"of":2}' && JSON.stringify(B.planQueue(F, p2)) === '{"ahead":1,"of":2}', 'the queue counts room blueprints only, in order');
  B.movePlan(F, p2, true);
  check(B.planQueue(F, p2).ahead === 0 && B.planQueue(F, p1).ahead === 1, 'Build next moves a blueprint to the front');
  B.movePlan(F, p2, false);
  check(B.planQueue(F, p2).ahead === 1, 'Move to back moves it behind the others');
  check(B.planQueue(F, F.plans.find((p) => p.type === 'ladder')).of === 2, 'a ladder is not in the room queue');
  console.log(`[brinkhold-fixes] order: lab ${r.done.lab} s then depot ${r.done.depot} s; with Build next, depot ${f.done.depot} s then lab ${f.done.lab} s`);
}
// The AI keeps its own way: AI against AI is identical to the byte with the queue switched off in the source.
{
  const src = fs.readFileSync(path.join(__dirname, '../../games/brinkhold/sim.js'), 'utf8');
  const anchor = '    if (!F.ai) {\n      pool = {};';
  check(src.split(anchor).length === 2, 'the queue should start where this test expects it');
  const ctx = { console };
  ctx.window = ctx;
  vm.runInNewContext(src.replace(anchor, '    if (false) {\n      pool = {};'), ctx);
  const Off = ctx.WorkGames.brinkhold;
  for (const seed of [1, 4]) {
    const a = B.createMatch({ seed, diff: 'normal', ai: [0, 1] });
    const b = Off.createMatch({ seed, diff: 'normal', ai: [0, 1] });
    for (let k = 0; k < 15 * 600; k++) {
      B.step(a, 0.1);
      Off.step(b, 0.1);
      a.events.length = 0;
      b.events.length = 0;
    }
    check(JSON.stringify(B.serialise(a)) === JSON.stringify(Off.serialise(b)), `seed ${seed}: AI against AI should not notice the player's queue`);
  }
  console.log('[brinkhold-fixes] AI against AI: identical with and without the queue');
}

console.log('[brinkhold-fixes] ok');
