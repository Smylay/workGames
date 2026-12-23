// Brinkhold, getting back into a lost siege, headless in Node:
//  - a room no crew member can walk to from the core is cut off (a shell broke the floor of its walkway): its stock is
//    stranded, an event says so once, and a Ladder in the gap reconnects it;
//  - bridgeCells finds the ladders that join a cut-off room up again, under a beam that stands in the gap too;
//  - an AI lays them, water first, one bridge at a time, ahead of mending the core, and gives up on one nobody builds;
//  - an AI whose condensers are all cut off and whose water is running out plans a new source or rejoins one;
//  - Easy's AI no longer dies of thirst in its opening (it did in 6 of 8 seeds), on its lower income of 0.65;
//  - repairs leave REPAIR_KEEP alloy for building, except the core's, and rooms that make things are mended before guns;
//  - farBehind, and on Easy only an AI whose foe is far behind loads its guns at half speed;
//  - the alloy-made average survives a save;
//  - spending passes over a store that never held the item without making its count NaN.
// Fails with a non-zero exit code on the first broken rule.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-recover] FAIL: ${msg}`);
    process.exit(1);
  }
}
const stepFor = (M, secs, onEvent) => {
  for (let k = 0, n = Math.round(secs * 20); k < n; k++) {
    B.step(M, 0.05);
    if (onEvent) for (const e of M.events) onEvent(e);
    M.events.length = 0;
  }
};
const clone = (M) => B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
const GW = 30;
const WATER = new Set(['condenser', 'fogcol', 'reclaimer']);
const coreStand = (F) => {
  const f = B.homeField(F);
  for (let i = 0; i < f.dist.length; i++) if (f.dist[i] === 0) return i;
  return -1;
};
// Break the rock under the walk from the core to a room until the room is cut off (with `ladders`, shoot the ladders on the
// walk away instead, as a shell does). Returns the walk cells left floorless or without their ladder.
const cutRoom = (M, F, room, onEvent, beams, ladders) => {
  const g = [];
  const foe = M.sides[1 - F.side];
  const path = B.pathTo(F, coreStand(F), room.stands[0]);
  check(path && path.length > 2, `the ${room.type} should be reachable before the cut`);
  for (let k = path.length - 1; k >= 0 && g.length < 6 && !room.cut; k--) {
    const i = path[k];
    const below = i + GW;
    if (ladders) {
      if (F.fix[i] !== B.LADDER) continue;
      B.setFix(F, i, 0);
      g.push(i);
      stepFor(M, 0.6, onEvent);
      continue;
    }
    if (F.fix[i] || F.roomAt[i] || F.kind[below] !== B.STONE || F.roomAt[below]) continue;
    if (beams) B.setFix(F, i, B.BEAM);
    B.damageCell(M, foe, F, below % GW, Math.floor(below / GW), 1e6, 1, true);
    if (F.kind[below] === B.STONE) {
      if (beams) B.setFix(F, i, 0);
      continue;
    }
    g.push(i);
    stepFor(M, 0.6, onEvent);
  }
  return g;
};
// The AI's next wishes in order, as far as eight.
const wishes = (M, F) => {
  const not = new Set();
  const out = [];
  for (let k = 0; k < 8; k++) {
    const w = B.aiWant(M, F, not);
    if (!w) break;
    out.push(w);
    not.add(w);
  }
  return out;
};
// A room of this type put down wherever it fits, built.
const placeAnywhere = (F, type, near) => {
  for (const id in B.TECH) if ((B.TECH[id].unlocks || []).includes(type)) F.tech[id] = true; // researched, for the test
  let best = null;
  for (let r = 0; r < F.kind.length / GW; r++) {
    for (let c = 0; c < GW; c++) {
      if (!B.checkPlace(F, type, c, r).ok) continue;
      const d = near ? Math.abs(c - near.c) + Math.abs(r - near.r) : 0;
      if (!best || d < best.d) best = { c, r, d };
    }
  }
  return best ? B.addRoom(F, type, best.c, best.r, 1) : null;
};

// ================================================================ cut off, stranded, and back again
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
  stepFor(M, 660); // an AI-built hold with a condenser out on the cliff face
  const F = M.sides[0];
  F.ai = null; // the player's side from here: nobody re-plans around the hole
  for (const p of [...F.plans]) B.cancelPlan(F, p);
  stepFor(M, 0.6);
  check(F.rooms.every((r) => !r.built || r.cut === false), `nothing should be cut off in an untouched hold: ${F.rooms.filter((r) => r.cut).map((r) => r.type)}`);
  const cond = F.rooms.find((r) => r.type === 'condenser' && r.built);
  check(cond, 'the AI hold should have a condenser by 11 minutes');
  cond.inv.water = 12;
  const pre = clone(M); // before the cut: the beam case below starts from here
  pre.sides[0].ai = null;
  const events = [];
  const gaps = cutRoom(M, F, cond, (e) => events.push(e));
  check(cond.cut === true, `breaking the floor of its walkway (${gaps.length} cells) should cut the condenser off`);
  check(F.byId.get(F.coreId).cut === false, 'the core is not cut off while crew can walk to it');
  const cutEv = events.filter((e) => e.t === 'cutOff' && e.side === 0 && e.id === cond.id);
  check(cutEv.length === 1 && cutEv[0].type === 'condenser', `one cutOff event for the condenser: ${JSON.stringify(events.filter((e) => e.t === 'cutOff'))}`);
  check(Math.abs(F.stranded.water - (cond.inv.water || 0)) < 0.5 + (F.rooms.filter((r) => r.cut && r !== cond).reduce((a, r) => a + (r.inv.water || 0), 0)), `the condenser's water is stranded: ${F.stranded.water} vs ${cond.inv.water}`);
  check(F.stranded.water >= 1, 'stranded water is counted');
  // A hand left out at the condenser keeps it running, but none of that water reaches the rest of the crew.
  stepFor(M, 0.1);
  if (cond.eff > 0) check((F.prodOk.water || 0) < (F.prod.water || 0) - 0.01, `a cut-off condenser's output is not counted as reachable: ${F.prodOk.water} of ${F.prod.water}`);
  console.log(`[brinkhold-recover] cut-off condenser ${cond.eff > 0 ? 'still worked by a stranded hand: its output kept out of prodOk' : 'idle'}`);
  // While it stays cut off, no repeat event.
  const more = [];
  stepFor(M, 3, (e) => more.push(e));
  check(!more.some((e) => e.t === 'cutOff' && e.id === cond.id), 'the cutOff event fires once, not every scan');
  // A cut-off condenser makes nothing the crew can count on.
  check((F.prodOk.water || 0) <= (F.prod.water || 0) - (cond.eff > 0 ? 0 : 0) + 1e-9, 'prodOk never exceeds prod');
  // bridgeCells finds the ladders to lay: no more than the gaps, and laying them joins the condenser up again.
  {
    const C = clone(M);
    const CF = C.sides[0];
    CF.ai = null;
    stepFor(C, 0.6);
    const cc = CF.byId.get(cond.id);
    check(cc.cut, 'the clone is cut off too');
    const br = B.bridgeCells(CF, cc);
    check(Array.isArray(br) && br.length >= 1 && br.length <= gaps.length, `bridgeCells should find 1 to ${gaps.length} ladders: ${JSON.stringify(br)}`);
    for (const i of br) B.setFix(CF, i, B.LADDER);
    stepFor(C, 0.6);
    check(!cc.cut, `a ladder in each cell bridgeCells gives (${br}) should join the condenser up`);
    check(B.bridgeCells(CF, cc).length === 0, 'nothing left to lay once it is joined');
    console.log(`[brinkhold-recover] bridgeCells: ${br.length} ladder(s) for ${gaps.length} broken floor cell(s) join it up`);
  }
  // A beam standing in each gap: a ladder cannot share its cell, so the bridge goes in the cell under it, which gives the beam's cell a floor.
  {
    const PF = pre.sides[0];
    const pc = PF.byId.get(cond.id);
    const bg = cutRoom(pre, PF, pc, null, true);
    check(pc.cut, `breaking the rock under ${bg.length} beam(s) in the walk should cut the condenser off`);
    const beams = bg.filter((i) => PF.fix[i] === B.BEAM);
    check(beams.length >= 1, 'a beam should still stand in a gap');
    const br = B.bridgeCells(PF, pc);
    check(Array.isArray(br) && br.length >= 1, `bridgeCells should find a way past the beams: ${JSON.stringify(br)}`);
    check(!br.some((i) => PF.fix[i]), `no ladder goes in a beam's cell: ${br}`);
    check(beams.some((i) => br.includes(i + GW)), `a ladder goes under a beam: beams ${beams}, ladders ${br}`);
    for (const i of br) B.setFix(PF, i, B.LADDER);
    stepFor(pre, 0.6);
    check(!pc.cut, `ladders under the beams (${br}) should join the condenser up`);
    console.log(`[brinkhold-recover] a beam in the gap: the ladder goes in the cell under it (${br.length})`);
  }
  // The crew all out past the gap, none left on the core's side of it: the hold is where the crew are, so the core is the room
  // that is cut off, and a bridge to it is built from the crew's side. Before this, the hold was wherever the core could walk to:
  // every room counted as cut off, and no blueprint (the bridge included) had a spot anyone could stand on to build it.
  {
    const C = clone(M);
    const CF = C.sides[0];
    CF.ai = null;
    for (const p of [...CF.plans]) B.cancelPlan(CF, p);
    const cc = CF.byId.get(cond.id);
    const ccore = CF.byId.get(CF.coreId);
    const st = cc.stands[0];
    CF.crew = [];
    for (let k = 0; k < 5; k++) {
      const cr = B.addCrew(CF, st % GW, Math.floor(st / GW));
      cr.carry = { k: 'alloy', n: 10 }; // what they build the bridge with: nothing on their side of the gap holds any
    }
    stepFor(C, 0.6);
    check(ccore.cut === true && cc.cut === false, `with every hand out by the condenser, the core is the room cut off (core ${ccore.cut}, condenser ${cc.cut})`);
    const br = B.bridgeCells(CF, ccore);
    check(Array.isArray(br) && br.length >= 1, `bridgeCells finds ladders back to the core: ${JSON.stringify(br)}`);
    const plans = br.map((i) => B.placePlan(C, CF, 'ladder', i % GW, Math.floor(i / GW), { first: true, bridge: true }));
    check(plans.every((r) => r.ok), `the bridge can be planned: ${plans.map((r) => r.why || 'ok')}`);
    check(plans.every((r) => B.planStands(CF, r.plan).length > 0), 'and each ladder has a spot the crew can build it from');
    let t = 0;
    for (; t < 90 && ccore.cut; t++) stepFor(C, 1);
    check(!ccore.cut && !cc.cut, `the crew build the bridge and the core is joined up again (core cut ${ccore.cut} after ${t} s)`);
    console.log(`[brinkhold-recover] the crew all out past the gap: the core is cut off, and ${br.length} ladder(s) built from their side join it up in ${t} s`);
  }
  // A Ladder in each gap reconnects it.
  for (const i of gaps) B.setFix(F, i, B.LADDER);
  stepFor(M, 0.6);
  check(cond.cut === false, 'a Ladder laid in the gap should reconnect the condenser');
  check(F.stranded.water === 0 || F.rooms.some((r) => r.cut), `nothing is stranded once it is back: ${F.stranded.water}`);
  console.log(`[brinkhold-recover] cut off by ${gaps.length} broken floor cell(s), one event, back with a Ladder in each gap`);
}

// ================================================================ the AI rebuilds water it cannot reach
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
  stepFor(M, 660);
  const F = M.sides[1];
  const conds = F.rooms.filter((r) => WATER.has(r.type) && r.built);
  check(conds.length >= 1, 'the AI hold should have a water source by 11 minutes');
  for (const p of [...F.plans]) if (WATER.has(p.type)) B.cancelPlan(F, p);
  // With water to spare, a hold whose condensers all stand where the crew can walk wants no more of them.
  const core = F.byId.get(F.coreId);
  core.inv.water = (core.inv.water || 0) + 400;
  stepFor(M, 0.6);
  // The survival wishes come first (a foundry, then power, then water and food): is the condenser among them?
  const survival = (w) => {
    const k = w.indexOf('condenser');
    return k >= 0 && w.slice(0, k).every((t) => t === 'foundry' || t === 'geo' || t === 'geoplant');
  };
  const before = wishes(M, F);
  check(!survival(before), `a hold with its condensers in reach and water to spare has no survival wish for one: ${before}`);
  for (const room of conds) {
    cutRoom(M, F, room);
    check(room.cut, `AI ${room.type} ${room.id} should be cut off`);
  }
  // A cut-off condenser makes nothing anyone can drink: the AI wants one, water in the stores or not.
  const after = wishes(M, F);
  check(survival(after), `a hold whose condensers are cut off wants a condenser before anything but power: ${after}`);
  // The cut-off rooms keep their water, but nobody can reach it.
  for (const room of conds) room.inv.water = 400;
  core.inv.water = 0;
  // Two minutes of water left in the stores the crew can reach.
  let water = (F.crew.length * B.THIRST * 120) | 0;
  for (const room of F.rooms) if (!room.cut && room.inv.water) {
    const v = Math.min(room.inv.water, water);
    room.inv.water = v;
    water -= v;
  }
  stepFor(M, 0.6);
  check(B.waterLeft(F) < 300 && !B.waterSource(F), `short of water with no source in reach: ${B.waterLeft(F)} s, source ${B.waterSource(F)}`);
  let thirst = false;
  let planned = false;
  for (let t = 0; t < 240 && !planned; t += 1) {
    stepFor(M, 1);
    thirst = thirst || !!F.ai.thirst;
    planned = F.plans.some((p) => WATER.has(p.type)) || F.rooms.some((r) => WATER.has(r.type) && r.built && !r.cut);
  }
  check(thirst, 'the AI should see it is about to run dry');
  check(planned, 'an AI whose water sources are all cut off should plan a new one within four minutes');
  console.log('[brinkhold-recover] an AI with every condenser cut off and two minutes of water plans a new source');
}

// ================================================================ the AI lays ladders to rejoin a cut-off room
{
  const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
  stepFor(M, 660);
  const F = M.sides[1];
  const core = F.byId.get(F.coreId);
  core.inv.water = (core.inv.water || 0) + 600; // water to spare: this is the bridge, not the thirst emergency
  const cond = F.rooms.find((r) => WATER.has(r.type) && r.built);
  check(cond, 'the AI hold should have a condenser by 11 minutes');
  F.ai.t = 999; // no thinking while the floor goes
  const shaft = clone(M); // the main shaft's ladders shot away later, from here
  cutRoom(M, F, cond);
  check(cond.cut, 'the condenser is cut off');
  const want = B.bridgeCells(F, cond);
  check(want && want.length >= 1, `there is a bridge to the condenser: ${JSON.stringify(want)}`);
  core.hp = B.ROOMS.core.hp * 0.6; // a core to mend, competing for the same hands
  F.ai.t = 0;
  let ids = [];
  for (let t = 0; t < 30 && !ids.length; t += 0.5) {
    stepFor(M, 0.5);
    ids = F.plans.filter((p) => p.bridge).map((p) => p.id);
  }
  check(ids.length >= 1, 'the AI should lay a bridge within 30 s of a room being cut off');
  const cells = F.plans.filter((p) => ids.includes(p.id)).map((p) => p.r * GW + p.c).sort((a, b) => a - b);
  check(JSON.stringify(cells) === JSON.stringify([...want].sort((a, b) => a - b)), `the bridge is the one bridgeCells gives (${want}): ${cells}`);
  check(F.plans.filter((p) => ids.includes(p.id)).every((p) => p.type === 'ladder'), 'a bridge is ladders');
  stepFor(M, 0.6);
  const corePrio = (F.tasks.repairs.find((t) => t.room === F.coreId) || {}).prio || 0;
  const bridgePrio = Math.max(0, ...F.tasks.requests.filter((r) => ids.includes(r.plan)).map((r) => r.prio + 30), ...F.tasks.builds.filter((b) => ids.includes(b.plan.id)).map((b) => b.prio));
  check(corePrio > 0 && bridgePrio > corePrio, `a bridge comes before mending the core: bridge ${bridgePrio}, core ${corePrio}`);
  check(clone(M).sides[1].plans.filter((p) => p.bridge).length === F.plans.filter((p) => p.bridge).length, 'the bridge flag survives a save');
  // Give up on a bridge nobody can pay for: every scrap of alloy taken away twice a second, so none reaches it.
  {
    const G = clone(M);
    const GF = G.sides[1];
    const starve = () => {
      for (const r of GF.rooms) if (r.inv.alloy) r.inv.alloy = 0;
      for (const cr of GF.crew) if (cr.carry && cr.carry.k === 'alloy') cr.carry = null;
      for (const p of GF.plans) if (ids.includes(p.id)) (p.have = {}), (p.inc = {});
    };
    const open = () => GF.plans.filter((p) => ids.includes(p.id) && p.prog === 0).length;
    check(open() >= 1, 'the unpaid bridge is still open');
    let at100 = 0;
    for (let t = 0; t < 140; t += 0.5) {
      starve();
      stepFor(G, 0.5);
      if (Math.abs(t - 99.5) < 0.01) at100 = open();
    }
    check(at100 >= 1 && open() === 0, `a bridge nobody builds is dropped after two minutes: ${at100} open at 100 s, ${open()} at 140 s`);
  }
  // One bridge at a time: nothing more is laid while this one is open.
  let extra = 0;
  for (let t = 0; t < 20; t += 0.5) {
    stepFor(M, 0.5);
    const open = F.plans.filter((p) => ids.includes(p.id));
    if (open.length && F.plans.some((p) => p.bridge && !ids.includes(p.id))) extra++;
  }
  check(extra === 0, `no second bridge while the first is open (${extra} half-seconds with one)`);
  let back = false;
  for (let t = 0; t < 240 && !back; t += 1) {
    stepFor(M, 1);
    back = !cond.cut;
  }
  check(back, 'the AI should have the condenser joined up again within four minutes');
  console.log(`[brinkhold-recover] the AI bridges a cut-off condenser (${ids.length} ladder(s)) ahead of mending the core, one bridge at a time, and drops one nobody builds`);
  // The ladders of the main shaft shot away: the hold is split in two at once, as in a real siege. Whichever side has more of
  // the crew is the hold; the other side's rooms are cut off (the core among them, when most hands are down the shaft).
  {
    const S = shaft.sides[1];
    S.ai.t = 999;
    const sc = S.byId.get(cond.id);
    const lost = cutRoom(shaft, S, sc, null, false, true);
    const score = S.byId.get(S.coreId);
    const cutN = S.rooms.filter((r) => r.cut).length;
    check(sc.cut !== score.cut && cutN >= 1, `shooting ${lost.length} shaft ladder(s) away should split the hold, the condenser on one side and the core on the other: ${S.rooms.filter((r) => r.cut).map((r) => r.type)}`);
    // Exactly the ladders bridgeCells gives are enough: a climb needs a ladder at one end.
    {
      const L = clone(shaft);
      const LF = L.sides[1];
      LF.ai = null;
      stepFor(L, 0.6);
      const far = LF.byId.get(sc.cut ? cond.id : LF.coreId); // the room on the side that is not the hold
      const br = B.bridgeCells(LF, far);
      check(Array.isArray(br) && br.length >= 1, `bridgeCells should find the shaft: ${JSON.stringify(br)}`);
      for (const i of br) B.setFix(LF, i, B.LADDER);
      stepFor(L, 0.6);
      check(!LF.byId.get(cond.id).cut && !LF.byId.get(LF.coreId).cut, `a ladder in each cell bridgeCells gives for the shaft (${br}) should join the condenser and the core up`);
    }
    S.ai.t = 0;
    let t = 0;
    for (; t < 300 && S.rooms.some((r) => r.cut); t += 1) stepFor(shaft, 1);
    check(!S.rooms.some((r) => r.cut), `the AI should re-lay the shaft within five minutes: still cut ${S.rooms.filter((r) => r.cut).map((r) => r.type)}`);
    console.log(`[brinkhold-recover] ${lost.length} shaft ladder(s) shot away cut off ${cutN} rooms (${score.cut ? 'the core with them: most hands were down the shaft' : 'the core kept most hands'}); the AI joined them all up in ${t} s`);
  }
}

// ================================================================ Easy's AI survives its opening
for (const seed of [1, 4]) {
  // Against a stand-in for the player: an AI on side 0 with the player's income, as in a real siege.
  const M = B.createMatch({ seed, diff: 'easy', ai: [1], events: true });
  B.autopilot(M, 0);
  const thirst = [0, 0];
  stepFor(M, 13 * 60, (e) => {
    if (e.t === 'crewDied' && e.why === 'thirst') thirst[e.side]++;
  });
  check(thirst[1] === 0, `Easy seed ${seed}: ${thirst[1]} of the Easy AI's crew died of thirst in the first 13 minutes`);
  check(M.sides[1].rooms.some((r) => WATER.has(r.type) && r.built), `Easy seed ${seed}: the AI should have a water source by 13 minutes`);
}
console.log('[brinkhold-recover] Easy seeds 1 and 4: no thirst deaths in the opening');

// ================================================================ repairs keep alloy for building, and mend the works first
{
  const M = B.createMatch({ seed: 2, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
  const F = M.sides[0];
  // An AI hold with a gun up, before any shot: the first guns come in the ceasefire's last seven minutes.
  stepFor(M, 600);
  M.warAt = M.time + 300;
  for (let t = 0; t < 600 && !F.rooms.some((r) => r.built && B.ROOMS[r.type].cat === 'weapons'); t += 10) stepFor(M, 10);
  F.ai = null;
  for (const p of [...F.plans]) B.cancelPlan(F, p);
  const ROOMS = B.ROOMS;
  const byKind = (pred) => F.rooms.find((r) => r.built && pred(ROOMS[r.type], r));
  const works = byKind((s, r) => s.out && r.type !== 'core' && r.stands && r.stands.length);
  const gun = byKind((s, r) => s.cat === 'weapons' && r.stands && r.stands.length);
  const other = byKind((s, r) => !s.out && !s.gen && s.cat !== 'weapons' && r.type !== 'core' && r.stands && r.stands.length);
  const core = F.byId.get(F.coreId);
  check(works && gun && other, `the hold should have a works room, a gun and another room: ${!!works} ${!!gun} ${!!other}`);
  for (const r of [works, gun, other, core]) r.hp = ROOMS[r.type].hp * 0.5;
  stepFor(M, 0.6);
  const prio = (r) => (F.tasks.repairs.find((t) => t.room === r.id) || {}).prio;
  check(prio(core) > prio(works) && prio(works) > prio(gun) && prio(gun) > prio(other), `repair order core > works > gun > other: ${prio(core)} ${prio(works)} ${prio(gun)} ${prio(other)}`);

  // 30 alloy in the stores and nothing making more: the core is mended, nothing else is.
  for (const r of F.rooms) {
    if (r.inv.alloy) r.inv.alloy = 0;
    if (ROOMS[r.type].out && ROOMS[r.type].out.alloy) r.enabled = false;
  }
  const store = F.byId.get(F.coreId);
  store.inv.alloy = 30;
  const low = clone(M);
  const L = low.sides[0];
  L.ai = null;
  const hp0 = (M2, r) => M2.sides[0].byId.get(r.id).hp;
  stepFor(low, 40);
  check(B.repairFree(L) < 1, `repairs may take nothing at 30 alloy: ${B.repairFree(L)}`);
  check(hp0(low, other) === ROOMS[other.type].hp * 0.5 && hp0(low, works) === ROOMS[works.type].hp * 0.5 && hp0(low, gun) === ROOMS[gun.type].hp * 0.5, `no room but the core is mended below the reserve: ${hp0(low, works)} ${hp0(low, gun)} ${hp0(low, other)}`);
  check(hp0(low, core) > ROOMS.core.hp * 0.5, 'the core is mended even below the reserve');
  check((L.totals.alloy || 0) > 0, 'the core mends but does not eat the stores to nothing in 40 s');
  // Plenty of alloy: everything is mended.
  const rich = clone(M);
  rich.sides[0].ai = null;
  rich.sides[0].byId.get(F.coreId).inv.alloy = 300;
  stepFor(rich, 60);
  check(hp0(rich, works) > ROOMS[works.type].hp * 0.5 && hp0(rich, other) > ROOMS[other.type].hp * 0.5, 'with alloy to spare the other rooms are mended');
  // One alloy over the reserve: a mender takes that one, not a full load.
  {
    const K = clone(M);
    const KF = K.sides[0];
    KF.ai = null;
    KF.byId.get(F.coreId).hp = ROOMS.core.hp; // the core needs nothing
    for (const r of KF.rooms) if (ROOMS[r.type].in && ROOMS[r.type].in.alloy) r.enabled = false; // nothing else eats alloy
    KF.byId.get(F.coreId).inv.alloy = B.REPAIR_KEEP + 1;
    let low = Infinity;
    for (let t = 0; t < 40; t += 0.5) {
      stepFor(K, 0.5);
      low = Math.min(low, KF.totals.alloy || 0);
    }
    check(low >= B.REPAIR_KEEP - 0.01, `repairs never take the stores below ${B.REPAIR_KEEP}: they fell to ${low}`);
  }
  // Alloy promised to blueprints is not free for repairs.
  {
    const U = clone(M);
    const UF = U.sides[0];
    UF.ai = null;
    UF.byId.get(F.coreId).inv.alloy = 200;
    stepFor(U, 0.6);
    const promised = () => UF.rooms.reduce((a, r) => a + ((r.res && r.res.alloy) || 0), 0);
    const store = UF.byId.get(F.coreId);
    store.res = store.res || {};
    store.res.alloy = (store.res.alloy || 0) + 30;
    const want = Math.floor((UF.totals.alloy || 0) - promised() - B.REPAIR_KEEP);
    check(B.repairFree(UF) === want, `repairFree leaves out alloy promised to blueprints: ${B.repairFree(UF)}, want ${want}`);
  }
  // Drone bays keep the reserve too: at 30 alloy they mend the core alone.
  {
    const D = clone(M);
    const DF = D.sides[0];
    DF.ai = null;
    const drone = placeAnywhere(DF, 'drone', DF.byId.get(other.id));
    check(drone, 'a drone bay should fit somewhere in the hold');
    stepFor(D, 0.6);
    const range = ROOMS.drone.drone.range;
    const near = DF.rooms.filter((o) => o.built && o !== drone && o.type !== 'core' && o.type !== 'drone' && Math.max(Math.max(drone.c - (o.c + o.w - 1), 0, o.c - (drone.c + drone.w - 1)), Math.max(drone.r - (o.r + o.h - 1), 0, o.r - (drone.r + drone.h - 1))) <= range);
    check(near.length >= 1, 'a room within the drone bay\'s reach');
    for (const o of near) o.hp = ROOMS[o.type].hp * 0.5;
    DF.byId.get(F.coreId).hp = ROOMS.core.hp;
    for (const r of DF.rooms) if (r.inv.alloy) r.inv.alloy = 0;
    for (const r of DF.rooms) if (ROOMS[r.type].out && ROOMS[r.type].out.alloy) r.enabled = false; // no new alloy to lift the stores over the reserve
    for (const cr of DF.crew) if (cr.carry && cr.carry.k === 'alloy') cr.carry.n = 0; // nor a load already on its way
    DF.byId.get(F.coreId).inv.alloy = 30;
    stepFor(D, 20);
    check(drone.eff > 0, `the drone bay should be working: eff ${drone.eff}`);
    check(near.every((o) => o.hp === ROOMS[o.type].hp * 0.5) && drone.mendWhy === 'keep', `a drone bay holds back below the reserve: ${near.map((o) => Math.round(o.hp))} ${drone.mendWhy}`);
    DF.byId.get(F.coreId).inv.alloy = 300;
    stepFor(D, 20);
    check(near.some((o) => o.hp > ROOMS[o.type].hp * 0.5), 'with alloy to spare the drone bay mends');
  }
  console.log(`[brinkhold-recover] repairs: core ${prio(core)} > works ${prio(works)} > gun ${prio(gun)} > other ${prio(other)}; at 30 alloy only the core is mended`);
}

// ================================================================ far behind, and Easy's AI easing off
{
  const M = B.createMatch({ seed: 3, diff: 'easy', ai: [0, 1], ceasefire: 300 });
  stepFor(M, 300 + 60);
  check(!B.farBehind(M, 0) && !B.farBehind(M, 1), 'nobody is far behind in the first two minutes of the war');
  {
    const c0 = M.sides[0].byId.get(M.sides[0].coreId);
    const hp = c0.hp;
    c0.hp = B.ROOMS.core.hp * 0.3;
    check(!B.farBehind(M, 0), 'not far behind in the first two minutes of the war, however hard the first shots hit');
    c0.hp = hp;
  }
  stepFor(M, 17 * 60 - M.time); // on its income of 0.65, Easy's AI has a gun firing from minute 16 here
  const [A, Z] = M.sides;
  const core = A.byId.get(A.coreId);
  const keep = { hp: core.hp, made: A.made };
  const level = Z.byId.get(Z.coreId).hp / B.ROOMS.core.hp;
  // Level on everything, then one measure at a time.
  const even = () => {
    core.hp = Z.byId.get(Z.coreId).hp;
    A.made = Z.made;
  };
  check(Z.made > 0.1, `the foe should be making alloy: ${Z.made}`);
  even();
  const crewGap = A.crew.length < Z.crew.length * 0.6;
  check(B.farBehind(M, 0) === crewGap, `level on core and alloy: far behind only by crew (${A.crew.length} against ${Z.crew.length})`);
  console.log(`[brinkhold-recover] farBehind measures checked one at a time: ${crewGap ? 'crew only (already short of crew)' : 'core, alloy made and crew'}`);
  if (!crewGap) {
    core.hp = B.ROOMS.core.hp * (level - 0.31);
    check(B.farBehind(M, 0) && !B.farBehind(M, 1), 'a core 31 points weaker is far behind; the stronger side is not');
    core.hp = B.ROOMS.core.hp * (level - 0.25);
    check(!B.farBehind(M, 0), 'a core only 25 points weaker is not far behind');
    even();
    A.made = Z.made * 0.55;
    check(B.farBehind(M, 0), 'making 55% of the alloy the foe makes is far behind');
    A.made = Z.made * 0.65;
    check(!B.farBehind(M, 0), 'making 65% of it is not');
    even();
    const extra = [];
    while (A.crew.length >= Z.crew.length * 0.6) extra.push(A.crew.pop());
    check(B.farBehind(M, 0), `under 60% of the foe crew is far behind (${A.crew.length} against ${Z.crew.length})`);
    A.crew.push(...extra.reverse());
  }
  core.hp = keep.hp;
  A.made = keep.made;

  // Easing: Easy only, the AI side whose foe is far behind, once a scan has seen it.
  core.hp = B.ROOMS.core.hp * Math.max(0, level - 0.5);
  const evs = [];
  stepFor(M, 0.6, (e) => evs.push(e));
  check(Z.easing === true && !A.easing, `side 1 eases off while side 0 is far behind: ${Z.easing} ${A.easing}`);
  check(evs.some((e) => e.t === 'easing' && e.side === 1 && e.on === true), 'an easing event says so');
  // An easing AI sends no blimps: everything else ready for a raid, it holds off only while easing.
  {
    const R = clone(M);
    const RZ = R.sides[1];
    RZ.tech[B.BLIMP.tech] = true;
    const bar = placeAnywhere(RZ, 'barracks', RZ.byId.get(RZ.coreId));
    check(bar, 'a barracks should fit in the AI hold');
    stepFor(R, 0.6);
    check(bar.stands && bar.stands.length, 'the barracks has somewhere to stand');
    for (const cr of RZ.crew.slice(0, 8)) Object.assign(cr, { sol: 1, at: bar.stands[0], job: null, path: null, goal: -1 });
    check(B.boarders(RZ).length >= 4, `soldiers at the barracks: ${B.boarders(RZ).length}`);
    for (const r of RZ.rooms) if (r.type === 'core') r.inv.alloy = 9999;
    RZ.totals.alloy = 9999;
    RZ.ai.raidAt = 0;
    const blimps = () => R.blimps.filter((b) => b.side === 1).length;
    RZ.easing = true;
    B.aiRaid(R, RZ);
    const eased = { at: RZ.ai.raidAt, n: blimps() };
    RZ.easing = false;
    B.aiRaid(R, RZ);
    check(eased.at === 0 && eased.n === 0, `an easing AI does not even look at a raid: raidAt ${eased.at}, blimps ${eased.n}`);
    check(RZ.ai.raidAt > 0 || blimps() > 0, 'the same AI not easing does look at one');
  }
  // The player's own side never eases off, however far behind the AI falls.
  {
    const P = clone(M);
    const [pa, pz] = P.sides;
    pa.ai = null;
    pa.byId.get(pa.coreId).hp = B.ROOMS.core.hp;
    pz.byId.get(pz.coreId).hp = B.ROOMS.core.hp * 0.2;
    stepFor(P, 0.6);
    check(B.farBehind(P, 1) && !pa.easing, `a player's side never eases off: farBehind(1) ${B.farBehind(P, 1)}, easing ${pa.easing}`);
  }
  const normal = clone(M);
  normal.diff = 'normal';
  const easy = clone(M);
  const shots = (M2) => {
    const s0 = M2.sides[1].stats.shots;
    // keep side 0 far behind: its guns and repairs could close the gap within the minute
    for (let k = 0; k < 60; k++) {
      const c = M2.sides[0].byId.get(M2.sides[0].coreId);
      if (c) c.hp = Math.min(c.hp, B.ROOMS.core.hp * Math.max(0, level - 0.5));
      stepFor(M2, 1);
    }
    return M2.sides[1].stats.shots - s0;
  };
  const sE = shots(easy);
  const sN = shots(normal);
  check(easy.sides[1].easing === true && !normal.sides[1].easing, 'only Easy eases off');
  check(sN >= 6 && sE <= sN * 0.7, `an easing AI fires about half as often: ${sE} shots against ${sN}`);
  console.log(`[brinkhold-recover] farBehind by core, crew and alloy made; Easy's AI eases off (${sE} shots a minute against ${sN})`);

  // The alloy-made average survives a save.
  const R = clone(M);
  check(Math.abs(R.sides[0].made - Math.round(A.made * 10) / 10) < 0.11 && R.sides[1].made > 0, `made survives a save: ${A.made} -> ${R.sides[0].made}`);
}
// ================================================================ spending from the stores never makes a NaN count
// A store that never held an item has no count for it. spend() once took 0 from it anyway (undefined - 0 is NaN), when a draft's kit
// or a blimp passed over it to a store further on; the NaN made the room's capacity NaN, every haul into it left its hauler
// holding NaN for good, and those crew never stopped to drink (2 of 18 AI matches on main, ending in mass thirst).
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [], ceasefire: 0 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  const empty = placeAnywhere(F, 'depot');
  const full = placeAnywhere(F, 'depot');
  check(empty && full && F.rooms.indexOf(empty) < F.rooms.indexOf(full), 'two depots, the empty one first');
  check(!('shells' in empty.inv), 'the new depot has no shells count');
  core.inv.shells = 2;
  full.inv.shells = 10;
  check(B.spend(F, { shells: 4 }) === true, 'four shells can be spent');
  check(!('shells' in empty.inv) || Number.isFinite(empty.inv.shells), `the empty depot's shells stay a number: ${empty.inv.shells}`);
  check(Number.isFinite(B.invTotal(empty)), 'its stock total stays a number');
  check(core.inv.shells === 0 && full.inv.shells === 8, `two from the core, two from the full depot: ${core.inv.shells}, ${full.inv.shells}`);
  console.log('[brinkhold-recover] spending passes over a store that never held the item without making a NaN');
}
console.log('[brinkhold-recover] all passed');
