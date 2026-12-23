// Brinkhold's blimp raids, headless in Node: soldiers leave a Barracks on a blimp, cross the chasm, rope down onto the
// other clifftop and dig in; flak can stop them; the ones who get in fight the garrison; saves keep all of it.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-blimp] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
/** Step for `secs`; `on` sees every event. */
const run = (M, secs, on) => {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) for (const e of M.events) on(e);
    M.events.length = 0;
  }
};
const worldX = (F, c) => (F.side === 0 ? c * B.C : B.WORLD_W - c * B.C);

/** A hold with a hall, a Barracks, a crew, `n` soldiers and stocked stores, at tier 2. */
function garrisoned(M, side, n) {
  const F = M.sides[side];
  const core = F.byId.get(F.coreId);
  core.inv = { water: 400, food: 400, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 30 };
  B.grantTech(F, 'all');
  while (F.crew.length < 20) B.addCrew(F, core.c, core.r + 1);
  const g = F.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  run(M, 2);
  B.addRoom(F, 'barracks', 0, g);
  run(M, 2);
  for (const cr of F.crew.slice(0, n)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  return F;
}
/** Two holds, no ceasefire: side 0 raids with `a` soldiers, side 1 is raided and has `d`. */
function duel(opts = {}) {
  const M = B.createMatch({ seed: opts.seed || 7, diff: opts.diff || 'normal', ai: opts.ai || [], ceasefire: 0 });
  const A = garrisoned(M, 0, opts.a == null ? 5 : opts.a);
  const D = garrisoned(M, 1, opts.d || 0);
  run(M, 20);
  return { M, A, D };
}
/** Fly until a raider has stepped onto the clifftop; returns once they are all down. */
function untilLanded(M, D, n) {
  for (let t = 0; t < 150 * 30 && D.raid.length < n; t++) run(M, 1 / 30);
  return D.raid.length === n;
}
/** A ladder shaft from the hall to the clifftop and a second gallery, so flak can be crewed at three heights. */
function armed(M, F, n) {
  const g = F.gal0;
  const cc = F.shaft + 1;
  const ladder = (c, r) => {
    F.kind[idx(c, r)] = B.OPEN;
    F.rockHp[idx(c, r)] = 0;
    F.fix[idx(c, r)] = B.LADDER;
    F.fixHp[idx(c, r)] = B.FIX.ladder.hp;
  };
  const gallery = (row, from) => {
    const lip = Math.min(F.face[row - SKY], F.face[row + 1 - SKY]) - 1;
    for (let r = row; r <= row + 1; r++) for (let c = F.shaft - 3; c <= lip; c++) F.kind[idx(c, r)] = B.OPEN;
    for (let c = from; c < lip; c += 3) {
      for (let r = row; r <= row + 1; r++) {
        F.fix[idx(c, r)] = B.BEAM;
        F.fixHp[idx(c, r)] = B.FIX.beam.hp;
      }
    }
    return lip;
  };
  for (let r = SKY; r <= g; r++) ladder(cc, r);
  const core = F.byId.get(F.coreId);
  const lip0 = gallery(g, core.c + core.w + 1);
  for (let r = g + 1; r <= g + 4; r++) ladder(F.shaft, r);
  const lip1 = gallery(g + 3, F.shaft + 2);
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  run(M, 1);
  if (n >= 1) B.addRoom(F, 'flak', F.landEdge - 1, SKY - 1);
  if (n >= 2) B.addRoom(F, 'flak', lip0, g + 1);
  if (n >= 3) B.addRoom(F, 'flak', lip1, g + 4);
  run(M, 40);
  return F.rooms.filter((r) => r.type === 'flak');
}

// ---- who may launch, and what it costs
{
  const { M, A, D } = duel();
  check(B.whyNoRaid(M, A, 3) === '', `a garrisoned hold should be able to raid: ${B.whyNoRaid(M, A, 3)}`);
  check(B.boarders(A).length === 5, `five soldiers at the barracks should be able to board (${B.boarders(A).length})`);
  delete A.tech.airships;
  check(/Airships/.test(B.whyNoRaid(M, A, 3)), 'a hold without the Airships research should be told why it cannot');
  B.grantTech(A, 'airships');
  M.ceasefire = 30;
  check(/ceasefire/i.test(B.whyNoRaid(M, A, 3)), 'during the ceasefire there should be no raids');
  M.ceasefire = 0;
  check(/soldier/i.test(B.whyNoRaid(M, A, 6)), 'asking for more soldiers than are free should be refused');
  const core = A.byId.get(A.coreId);
  const alloy = core.inv.alloy;
  core.inv.alloy = 10;
  check(/alloy/i.test(B.whyNoRaid(M, A, 3)), 'a blimp without the alloy for it should be refused');
  core.inv.alloy = alloy;
  const busy = A.crew.find((c) => c.sol);
  busy.job = { k: 'haul' };
  check(B.boarders(A).length === 4, 'a soldier on a job should not be a boarder');
  busy.job = null;

  const crew0 = A.crew.length;
  const blimp = B.launchBlimp(M, A, 9);
  check(blimp && blimp.cargo.length === B.BLIMP.cap, `a blimp should take at most ${B.BLIMP.cap} (${blimp && blimp.cargo.length})`);
  check(Math.round(alloy - core.inv.alloy) === B.BLIMP.cost.alloy, `a blimp should cost ${B.BLIMP.cost.alloy} alloy (${alloy - core.inv.alloy})`);
  check(A.crew.length === crew0 - B.BLIMP.cap && B.soldierCount(A) === 5 - B.BLIMP.cap, 'the soldiers aboard should have left the crew');
  check(A.stats.raidsSent === 1 && D.stats.raided === 1, 'the raid should be counted on both sides');
  check(blimp.col >= 0 && blimp.col < D.landEdge, 'the blimp should be aimed at a column of their clifftop');
  check(B.whyNoRaid(M, A, 1) === '', 'the one soldier left can still go');
  check(B.launchBlimp(M, A, 1), 'so a second blimp should lift off');
  check(/both blimps/i.test(B.whyNoRaid(M, A, 1)), `a third blimp should be refused while two are out (${B.whyNoRaid(M, A, 1)})`);
  const bare = duel({ a: 0 });
  check(/soldier/i.test(B.whyNoRaid(bare.M, bare.A, 1)) && B.launchBlimp(bare.M, bare.A, 1) === null, 'a hold with no soldiers has nobody to send');
}

// ---- undefended: the blimp flies, the raiders land and dig, and nothing is hurt until they are through
{
  const { M, A, D } = duel();
  const core = D.byId.get(D.coreId);
  const blimp = B.launchBlimp(M, A, 3);
  const flight = Math.abs(worldX(D, blimp.col + 0.5) - blimp.x) / B.BLIMP.speed;
  const t0 = M.time;
  let landedAt = 0;
  let breachAt = 0;
  let ropes = 0;
  let hurtDigging = false;
  for (let t = 0; t < 150 * 30; t++) {
    run(M, 1 / 30, (e) => {
      if (e.t === 'raiders' && !landedAt) landedAt = M.time - t0;
    });
    ropes = Math.max(ropes, D.ropes);
    if (D.raid.length && D.raid.every((r) => r.mode === 'dig') && (core.hp < 5000 || D.crew.some((c) => c.hp < 100) || D.stats.died)) hurtDigging = true;
    if (!breachAt && D.raid.some((r) => r.mode === 'walk')) breachAt = M.time - t0;
    if (breachAt && M.time - t0 > breachAt + 30) break;
  }
  check(landedAt > 0 && Math.abs(landedAt - (flight + B.BLIMP.hang * 0.5)) < 2.5, `the first raider should land when the blimp arrives (${landedAt.toFixed(1)} s, flight ${flight.toFixed(1)} s)`);
  check(!M.blimps.length, 'the blimp should be gone after it has unloaded and left');
  check(breachAt > landedAt && breachAt - landedAt < 40, `three raiders should dig through ${D.cover} cells in under 40 s (${(breachAt - landedAt).toFixed(0)} s)`);
  check(ropes >= 2, `the raiders should leave a rope down their hole (${ropes} cells)`);
  check(!hurtDigging, 'nothing in the hold should be hurt while every raider is still digging');
  check(D.stats.died > 0 || core.hp < 5000, 'raiders in an undefended hold should do harm once they are in');
}

// ---- a veteran (D2b) goes aboard with the health they have and lands as a raider of that much: 190, where a plain soldier lands with 150
{
  const { M, A, D } = duel({ a: 2 });
  const [vet, plain] = A.crew.filter((c) => c.sol);
  vet.vet = 1;
  vet.hp = 190;
  const blimp = B.launchBlimp(M, A, 2);
  check(blimp && blimp.cargo.slice().sort((x, y) => x - y).join() === '150,190', `a veteran and a plain soldier should board with 190 and 150 (${blimp && blimp.cargo})`);
  check(plain.hp === 150, 'setup: the other soldier should be a plain 150');
  check(untilLanded(M, D, 2), 'setup: both should land');
  const landed = D.raid.map((r) => `${r.hp}/${r.mx}`).sort().join();
  check(landed === '150/150,190/190', `a veteran should land as a raider of 190 (hp/max: ${landed})`);
}

// ---- landing right over the core: the dig never strikes the room under it; the garrison meets them as they come down
{
  const { M, A, D } = duel({ d: 5 });
  const core = D.byId.get(D.coreId);
  const blimp = B.launchBlimp(M, A, 3);
  blimp.col = core.c; // aimed straight at the roof of the core
  check(untilLanded(M, D, 3), 'the raiders should land');
  let early = false;
  let t = 0;
  for (; t < 90 * 30 && D.raid.length; t++) {
    run(M, 1 / 30);
    if (D.raid.some((r) => r.mode === 'dig') && core.hp < 5000) early = true;
  }
  check(!early, 'the core must take no hits from raiders still in the shaft');
  check(D.raid.length === 0 && A.stats.raidersLost === 3, `five soldiers should clear three raiders (${D.raid.length} left, ${A.stats.raidersLost} lost)`);
  check(D.stats.died === 0, `no crew should be lost to a raid the garrison meets (${D.stats.died})`);
}

// ---- soldiers stand to under the hole, and do not starve while it is being dug; the rope comes down when they are done
{
  const { M, A, D } = duel({ d: 5 });
  const blimp = B.launchBlimp(M, A, 3);
  const col = blimp.col;
  check(untilLanded(M, D, 3), 'the raiders should land');
  // Reinforce the whole shaft so the dig takes for ever.
  for (let r = SKY; r < D.gal0; r++) if (B.isRockK(D.kind[idx(col, r)])) D.reinf[idx(col, r)] = 1e5;
  run(M, 45);
  check(D.raid.every((r) => r.mode === 'dig'), 'the reinforced dig should still be going');
  const sols = D.crew.filter((c) => c.sol);
  const near = sols.filter((c) => Math.abs(B.colOf(c.at) - col) <= 2 && B.rowOf(c.at) >= D.gal0);
  check(near.length >= 4, `soldiers should stand to under the hole (${near.length} of ${sols.length} within two cells)`);
  // Twenty minutes of it, the stores stocked: nobody goes hungry for want of a meal.
  const core = D.byId.get(D.coreId);
  let thirsty = 0;
  for (let k = 0; k < 20 * 6; k++) {
    run(M, 10);
    core.inv.water = Math.max(core.inv.water, 200);
    core.inv.food = Math.max(core.inv.food, 200);
    core.hp = Math.max(core.hp, 1);
    for (const cr of D.crew) if (cr.sol && (cr.water <= 0 || cr.food <= 0)) thirsty++;
  }
  check(B.soldierCount(D) === 5 && thirsty === 0, `soldiers should eat and drink through a long dig (${B.soldierCount(D)} of 5, ${thirsty} hungry samples)`);
  check(D.raid.every((r) => r.mode === 'dig'), 'the raiders should still be digging after twenty minutes');
}

// ---- the ropes come down only once nobody on them would be stranded
{
  const { M, A, D } = duel({ d: 2 });
  const blimp = B.launchBlimp(M, A, 3);
  const col = blimp.col;
  check(untilLanded(M, D, 3), 'the raiders should land');
  for (let t = 0; t < 120 * 30 && !D.raid.some((r) => r.mode === 'walk'); t++) run(M, 1 / 30);
  check(D.raid.some((r) => r.mode === 'walk'), 'the raiders should break in');
  // One soldier halfway up the shaft, one on the clifftop above it; then the last raider falls.
  const [s1, s2] = D.crew.filter((c) => c.sol);
  const put = (cr, c, r) => {
    B.walkGraph(D);
    cr.at = idx(c, r);
    cr.x = c + 0.5;
    cr.y = r + 1;
    cr.path = null;
    cr.job = null;
  };
  put(s1, col, SKY + 1);
  put(s2, col, SKY - 1);
  for (const rd of D.raid) rd.hp = 0;
  const crew0 = D.crew.length;
  run(M, 1);
  check(D.ropes > 0, 'the ropes should stay while someone is on them');
  run(M, 90);
  const hf = B.homeField(D);
  check(D.crew.length === crew0, `nobody should be lost when the ropes come down (${D.crew.length} of ${crew0})`);
  check(D.crew.every((c) => D.node[c.at] && hf.dist[c.at] >= 0), 'everyone should be able to get home once the ropes are down');
  check(D.ropes === 0, `the ropes should all come down in the end (${D.ropes})`);
  check(!D.rope.some((v) => v), 'no rope cell should be left behind');
}

// ---- flak: it can shoot a blimp down before the raiders are out, with them aboard
{
  const landed = (flak, hp) => {
    const { M, A, D } = duel();
    const guns = armed(M, D, flak);
    const staffed = guns.filter((g) => g.eff > 0.5).length;
    const blimp = B.launchBlimp(M, A, 3);
    blimp.hp = hp;
    let n = 0;
    let down = null;
    let hits = 0;
    run(M, 160, (e) => {
      if (e.t === 'raiders') n++;
      if (e.t === 'blimpDown') down = e;
      if (e.t === 'flak' && e.hit) hits++;
    });
    return { n, down, hits, staffed, A, D, hp: blimp.hp };
  };
  const none = landed(0, 40);
  check(none.n === 3 && !none.down, 'with no flak a blimp lands everyone even if it is nearly spent');
  const one = landed(1, 40);
  check(one.staffed === 1, `the flak should be crewed (${one.staffed})`);
  check(one.down && one.down.n === 3 && one.n === 0, `a staffed flak should bring down a blimp with 40 hp left before the raiders land (landed ${one.n}, down ${JSON.stringify(one.down)})`);
  check(one.A.stats.raidersLost === 3 && one.D.stats.blimpsDown === 1, 'the three aboard should be lost and the kill counted for the flak side');
  check(one.D.raid.length === 0, 'nobody should have landed');
  const full = landed(1, B.BLIMP.hp);
  check(full.hits > 0 && full.hp < B.BLIMP.hp, `flak should hurt a healthy blimp (${full.hits} hits, hp ${full.hp})`);
}

// ---- saves: a blimp in the air, raiders digging, a rope in a shaft
{
  const { M, A, D } = duel();
  const blimp = B.launchBlimp(M, A, 3);
  run(M, 20);
  const air = JSON.parse(JSON.stringify(B.serialise(M)));
  const back = B.restore(air);
  check(back && back.blimps.length === 1 && back.blimps[0].cargo.length === 3 && Math.abs(back.blimps[0].x - blimp.x) < 1 && back.blimps[0].col === blimp.col, 'a blimp in flight should survive a save');
  check(back.nextBlimp === M.nextBlimp, 'blimp ids should carry on');
  run(back, 120);
  check(back.sides[1].raid.length > 0 || back.sides[1].stats.died > 0, 'a restored blimp should still deliver its raiders');
  // Now mid-dig.
  check(untilLanded(M, D, 3), 'the raiders should land');
  run(M, 6);
  check(D.ropes > 0 && D.raid.every((r) => r.mode === 'dig'), 'setup: raiders should be mid-dig with a rope down');
  const dug = JSON.parse(JSON.stringify(B.serialise(M)));
  const mid = B.restore(dug);
  const G = mid.sides[1];
  check(G.ropes === D.ropes && G.raid.length === 3 && G.raid.every((r) => r.mode === 'dig' && r.col === blimp.col), `digging raiders and their rope should survive a save (${G.ropes} rope, ${G.raid.map((r) => r.mode)})`);
  run(mid, 60);
  check(G.raid.some((r) => r.mode === 'walk') || G.stats.died > 0, 'restored raiders should carry on and break in');
  // A save from before blimps restores with none.
  const old = JSON.parse(JSON.stringify(B.serialise(M)));
  delete old.blimps;
  delete old.nextBlimp;
  for (const s of old.sides) delete s.rope;
  const oldBack = B.restore(old);
  check(oldBack && oldBack.blimps.length === 0 && oldBack.sides[1].ropes === 0, 'a save from before blimps should restore with none');
  run(oldBack, 5);
}

// ---- the AI: it raids a hold that is thinly defended, and not one that is well defended or has flak
{
  const raids = (d, flak) => {
    const { M, D } = duel({ ai: [0], d });
    for (let k = 0; k < flak; k++) B.addRoom(D, 'flak', D.landEdge - 1 - 2 * k, SKY - 1);
    const core = M.sides[0].byId.get(M.sides[0].coreId);
    let up = 0;
    for (let k = 0; k < 60; k++) {
      run(M, 5, (e) => {
        if (e.t === 'blimpUp' && e.side === 0) up++;
      });
      core.inv.alloy = Math.max(core.inv.alloy, 400); // the AI spends as it goes: keep it able to afford a blimp
    }
    return up;
  };
  check(raids(0, 0) >= 1, 'the AI should raid a hold with no soldiers');
  check(raids(5, 0) === 0, 'the AI should not raid a hold with as many soldiers as it could send');
  check(raids(0, 2) === 0, 'the AI should not raid a hold with two flak guns');
}
// ---- a raided AI with no Barracks builds one, ahead of the rest of its growth
// Not every seed: on seed 2 the Barracks (its second wish, after a howitzer) has no slot, and the digs already under way do not
// open one within six minutes. Seed 3 failed this check before the cut-off-room changes.
for (const seed of [1, 4]) {
  const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1], ceasefire: 0 });
  run(M, 25 * 60);
  const F = M.sides[1];
  const has = () => F.rooms.some((r) => r.type === 'barracks') || F.plans.some((p) => p.type === 'barracks');
  check(!has(), `setup: seed ${seed} should have no Barracks at 25 minutes`);
  F.stats.raided = 1;
  const core = F.byId.get(F.coreId);
  for (let k = 0; k < 12; k++) {
    run(M, 30);
    core.inv.alloy = Math.max(core.inv.alloy, 400);
  }
  check(has(), `seed ${seed}: an AI that has been raided should start a Barracks within six minutes`);
}
// ---- a raided AI keeps a kit's shells back from its guns, so that it can still drill soldiers
{
  // The floor is a raid response only: a hold that has never been raided keeps none, and one that has keeps four
  // shells for every soldier it is short of.
  const M = B.createMatch({ seed: 2, diff: 'normal', ai: [0, 1], ceasefire: 0 });
  run(M, 20 * 60);
  check(M.sides[1].shellFloor === 0, `a hold that was never raided should keep no shell floor (${M.sides[1].shellFloor})`);
  M.sides[1].stats.raided = 1;
  run(M, 60);
  const F = M.sides[1];
  check(F.shellFloor > 0 && F.shellFloor % 4 === 0, `a raided hold short of soldiers should keep whole kits of shells back (${F.shellFloor})`);
}
// The guns leave the floor in the stores. (This was a replay of seed 1, where side 1 was raided at 39 minutes with no Barracks
// and its guns spent every shell before one was built, so it drilled nobody and lost its crew and then its core. Since the AI
// rejoins cut-off rooms that match goes another way: side 0 never raids by 52 minutes, and side 1 has its first soldier at 34.
// So the floor is checked directly, and the raid below is dropped in by hand.)
{
  const feed = (floor) => {
    const M = B.createMatch({ seed: 5, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    B.grantTech(F, 'all');
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
    for (const c of [3, 8]) {
      for (let r = g; r <= g + 1; r++) {
        F.fix[idx(c, r)] = B.BEAM;
        F.fixHp[idx(c, r)] = B.FIX.beam.hp;
      }
    }
    for (let r = SKY; r <= g; r++) {
      const i = idx(F.shaft + 1, r);
      F.kind[i] = B.OPEN;
      F.rockHp[i] = 0;
      F.fix[i] = B.LADDER;
      F.fixHp[i] = B.FIX.ladder.hp;
    }
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    run(M, 1);
    const home = B.homeField(F);
    let spot = null;
    for (let r = g; r <= g + 1 && !spot; r++) {
      for (let c = 0; c < B.GW && !spot; c++) {
        const i = idx(c, r);
        if (home.dist[i] >= 0 && !F.roomAt[i] && F.kind[i] === B.OPEN && !F.fix[i]) spot = [c, r];
      }
    }
    for (const room of F.rooms) if (room.inv) room.inv.shells = 0;
    F.byId.get(F.coreId).inv.shells = 20;
    const gun = B.addRoom(F, 'autocannon', spot[0], spot[1]);
    gun.build = 0;
    gun.built = true;
    gun.inv.shells = 0;
    let low = Infinity;
    for (let k = 0; k < 60 * 30; k++) {
      F.shellFloor = floor; // only an AI side sets its own floor
      run(M, 1 / 30);
      let n = 0;
      for (const room of F.rooms) if (B.ROOMS[room.type].store) n += room.inv.shells || 0;
      low = Math.min(low, n);
    }
    return { cut: !!gun.cut, got: gun.inv.shells || 0, low };
  };
  const free = feed(0);
  check(!free.cut && free.got === B.ROOMS.autocannon.mag.shells, `setup: with no floor the haulers should fill the gun (${JSON.stringify(free)})`);
  const kept = feed(16);
  check(kept.low >= 16 && kept.got === 4, `with a floor of 16 the guns should take only the 4 shells above it (${JSON.stringify(kept)})`);
}
// A raid dropped on seed 6's side 1 at 39 minutes, four raiders down the column a blimp would pick: its soldiers meet them,
// and the raiders kill no more than four. (Few AI holds have soldiers this early, 2 of the 20 in seeds 1-10, and which ones moves
// with any change to the economy or the war: it was seed 1's side 1 until a gun's refills stopped being one shell at a time, and
// seed 4's side 1 until guns fell with their rock.)
{
  const M = B.createMatch({ seed: 6, diff: 'normal', ai: [0, 1] });
  // A match is chaotic in the step size: this is the 0.05 s one the AI-vs-AI pace runs use.
  while (!M.over && M.time < 39 * 60) {
    B.step(M, 0.05);
    M.events.length = 0;
  }
  const F = M.sides[1];
  const site = B.raidSite(F);
  check(site && B.soldierCount(F) >= 1, `setup: seed 6's side 1 should have a way in from the top and a soldier at 39 minutes (${site && site.c}, ${B.soldierCount(F)})`);
  for (let k = 0; k < 4; k++) {
    const rd = B.spawnRaider(M, F, 0, idx(site.c, SKY - 1));
    rd.mode = 'dig';
    rd.col = site.c;
  }
  F.stats.raided++;
  const crew0 = F.crew.length;
  let left = 0;
  let killed = 0;
  while (!M.over && M.time < 52 * 60) {
    B.step(M, 0.05);
    for (const e of M.events) if (e.t === 'crewDied' && e.side === 1 && e.why === 'raid') killed++;
    M.events.length = 0;
    left = F.raid.length;
  }
  check(!M.over, 'the raided hold should still stand at 52 minutes');
  check(left === 0, `its soldiers should have cleared the raiders (${left} left)`);
  check(killed <= 4, `and the raiders should have killed no more than four (${killed}; crew ${crew0} before, ${F.crew.length} after)`);
}
console.log('[brinkhold-blimp] ok');
