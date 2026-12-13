// Brinkhold, getting back into a lost siege, headless in Node:
//  - a room no crew member can walk to from the core is cut off (a shell broke the floor of its walkway): its stock is
//    stranded, an event says so once, and a Ladder in the gap reconnects it;
//  - an AI whose condensers are all cut off and whose water is running out plans a new source and buys nothing else first;
//  - Easy's AI no longer dies of thirst in its opening (it did in 6 of 8 seeds);
//  - repairs leave REPAIR_KEEP alloy for building, except the core's, and rooms that make things are mended before guns;
//  - farBehind, and on Easy only an AI whose foe is far behind loads its guns at half speed;
//  - the alloy-made average survives a save.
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
  const events = [];
  const gaps = (() => {
    const g = [];
    const foe = M.sides[1];
    const path = B.pathTo(F, coreStand(F), cond.stands[0]);
    check(path && path.length > 2, 'the condenser should be reachable before the cut');
    for (let k = path.length - 1; k >= 0 && g.length < 6 && !cond.cut; k--) {
      const i = path[k];
      const below = i + GW;
      if (F.fix[i] || F.roomAt[i] || F.kind[below] !== B.STONE || F.roomAt[below]) continue;
      B.damageCell(M, foe, F, below % GW, Math.floor(below / GW), 1e6, 1, true);
      if (F.kind[below] === B.STONE) continue;
      g.push(i);
      stepFor(M, 0.6, (e) => events.push(e));
    }
    return g;
  })();
  check(cond.cut === true, `breaking the floor of its walkway (${gaps.length} cells) should cut the condenser off`);
  check(F.byId.get(F.coreId).cut === false, 'the core is never cut off');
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
  for (const room of conds) {
    const path = B.pathTo(F, coreStand(F), room.stands[0]);
    for (let k = path.length - 1; k >= 0 && !room.cut; k--) {
      const i = path[k];
      const below = i + GW;
      if (F.fix[i] || F.roomAt[i] || F.kind[below] !== B.STONE || F.roomAt[below]) continue;
      B.damageCell(M, M.sides[0], F, below % GW, Math.floor(below / GW), 1e6, 1, true);
      stepFor(M, 0.6);
    }
    check(room.cut, `AI ${room.type} ${room.id} should be cut off`);
  }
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

// ================================================================ Easy's AI survives its opening
for (const seed of [1, 4]) {
  const M = B.createMatch({ seed, diff: 'easy', ai: [0, 1], events: true });
  let thirst = 0;
  stepFor(M, 13 * 60, (e) => {
    if (e.t === 'crewDied' && e.why === 'thirst') thirst++;
  });
  check(thirst === 0, `Easy seed ${seed}: ${thirst} crew died of thirst in the first 13 minutes`);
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
  console.log(`[brinkhold-recover] repairs: core ${prio(core)} > works ${prio(works)} > gun ${prio(gun)} > other ${prio(other)}; at 30 alloy only the core is mended`);
}

// ================================================================ far behind, and Easy's AI easing off
{
  const M = B.createMatch({ seed: 3, diff: 'easy', ai: [0, 1], ceasefire: 300 });
  stepFor(M, 300 + 60);
  check(!B.farBehind(M, 0) && !B.farBehind(M, 1), 'nobody is far behind in the first two minutes of the war');
  stepFor(M, 13 * 60 - M.time); // Easy's AI has a gun firing by now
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
console.log('[brinkhold-recover] all passed');
