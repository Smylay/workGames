// Brinkhold's three weapons that act on a room's state, headless in Node. Each has a check that fails with its rule taken out:
//   EMP Pod: stops every room within two cells of where it lands, through rock. A stopped room makes no power, does no work and
//     fires nothing; it recovers, and then shrugs off the next pulse for as long again, so pods cannot keep a room down for good.
//   Arc Projector: the first room it meets and the two nearest to it take armour-ignoring damage and stop. Rock grounds it, and it
//     does not pierce reinforcement.
//   Fire Mortar: sets the room it lands on and its neighbours alight. A burning room loses HP whatever its armour; anyone at it puts
//     it out twice as fast. Fires indirectly, like the Lob Mortar.
// Plus: the state survives a save, an old save without it restores as none, the guns pick their own marks, and the AI's rules.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-weapons2] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
const NEW = { incendiary: 'incendiaries', emp: 'emps', arc: 'arcs' };

/** Step the match, counting what happened. `on(e)` sees every event. */
function run(M, secs, on) {
  const seen = { fire: new Map(), hit: 0, pulse: 0, ignite: 0 };
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    for (const e of M.events) {
      if (e.t === 'fire') seen.fire.set(e.id, (seen.fire.get(e.id) || 0) + 1);
      else if (e.t === 'hit' && e.side === 1) seen.hit++;
      else if (e.t === 'pulse') seen.pulse++;
      else if (e.t === 'ignite') seen.ignite++;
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
/** A gun on our clifftop, crewed and loaded. Its mark is set at once: a gun that picks its own would otherwise fire while it warms up. */
function gunAt(M, F, type, slot, target) {
  const s = B.ROOMS[type];
  const gun = B.addRoom(F, type, F.landEdge - s.w - (slot || 0) * 2, SKY - s.h);
  if (target) gun.target = target;
  gun.timer = -1e4; // no shot while the crew walk to it
  run(M, 25);
  gun.timer = 0;
  if (s.mag) for (const k in s.mag) gun.inv[k] = s.mag[k];
  return gun;
}
/** The first gallery's row of hold `A` and the column of the outermost rock there (columns grow toward the face). */
function facing(A) {
  const g = A.gal0;
  return { g, ci: A.face[g - SKY] - 1 };
}
/** Fire until the gun has fired once, then let the effect land. */
function fireOnce(M, F, gun, after) {
  for (let n = 0; n < 30 * 120 && F.stats.shots < 1; n++) run(M, 1 / 30);
  return run(M, after == null ? 4 : after);
}

// ---- every one is behind a node, the node is the only gate, and the old tiers do not hand it out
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
  check(B.TECH.incendiaries.needs.includes('mortars') && B.TECH.emps.needs.includes('guidance') && B.TECH.arcs.needs.includes('reactors'), 'the new nodes should hang off the guns and power they extend');
}

// ---- EMP Pod: stops the rooms near it, through rock, and they recover
{
  const geoCrew = B.ROOMS.geo.crew;
  const spread = B.ROOMS.emp.spread;
  B.ROOMS.geo.crew = 0; // so its power counts without a hand to work it
  B.ROOMS.emp.spread = 0; // and the pod lands where it lands every time
  const { M, F, A } = arena();
  const { g, ci } = facing(A);
  const gun = gunAt(M, F, 'emp', 0, { c: ci, r: g });
  // The first pod shows where a shell really lands on this ragged face; the second is judged by it.
  let imp = null;
  for (let n = 0; n < 30 * 120 && !imp; n++) run(M, 1 / 30, (e) => (imp = imp || (e.t === 'pulse' ? B.cellAt(A, e.x, e.y) : null)));
  check(imp && imp.c > 0, 'the first pod should land');
  const near = B.addRoom(A, 'geo', imp.c - 3, imp.r + 1); // two columns and a row from the impact, behind rock
  const far = B.addRoom(A, 'depot', imp.c - 10, imp.r + 1); // nine away: outside the pulse
  check(!B.exposedRoom(A, near), 'setup: the Geotherm Tap should be buried');
  gun.inv.missiles = 2;
  run(M, 1);
  const supply0 = A.power.supply;
  check(supply0 >= B.ROOMS.geo.gen, `setup: the Geotherm Tap should be making power (${supply0})`);
  let peak = 0;
  let supplyStopped = Infinity;
  let effStopped = 1;
  let statusStopped = '';
  const before = F.stats.shots;
  for (let n = 0; n < 30 * 60 && F.stats.shots === before; n++) run(M, 1 / 30);
  for (let n = 0; n < 30 * 11; n++) {
    // the pod is about eight seconds in the air
    run(M, 1 / 30);
    peak = Math.max(peak, near.stun);
    if (near.stun > 1) {
      supplyStopped = Math.min(supplyStopped, A.power.supply);
      effStopped = Math.min(effStopped, near.eff);
      statusStopped = near.status;
    }
  }
  check(peak > 8 && peak <= 9, `a pulse should stop the Geotherm Tap for about 9 seconds (${peak.toFixed(1)})`);
  check(supplyStopped <= supply0 - B.ROOMS.geo.gen + 0.01, `a stopped generator should make no power (${supply0} before, ${supplyStopped} while stopped)`);
  check(effStopped === 0, `a stopped room should do no work (efficiency ${effStopped})`);
  check(statusStopped === 'stunned', `a stopped room should say so (${statusStopped})`);
  check(far.stun === 0 && far.stunImm === 0, `a room nine cells off should not be stopped (${far.stun})`);
  check(near.hp > B.ROOMS.geo.hp - 10, `an EMP should do almost no damage (${near.hp} of ${B.ROOMS.geo.hp})`);
  // It recovers.
  run(M, 10);
  check(near.stun === 0, `a stopped room should recover (${near.stun} s left)`);
  check(A.power.supply >= supply0 - 0.01, `the generator should be making power again (${A.power.supply} against ${supply0})`);
  B.ROOMS.geo.crew = geoCrew;
  B.ROOMS.emp.spread = spread;
}

// ---- a stopped room cannot be kept down: while it is stopped, and for as long after, only a longer stun takes hold
{
  const { M, A } = arena();
  const room = B.addRoom(A, 'depot', 3, A.gal0);
  check(B.stunRoom(room, 9) === true && room.stun === 9, 'a stun should take hold on a working room');
  check(B.stunRoom(room, 9) === false, 'another pulse while it is stopped should do nothing');
  check(B.stunRoom(room, 2.5) === false, 'a shorter stun while it is stopped should do nothing');
  run(M, 10);
  check(room.stun === 0 && room.stunImm > 0, `it should recover and then shrug off a stun (${room.stun}, ${room.stunImm})`);
  check(B.stunRoom(room, 9) === false, 'a second pulse just after it recovers should do nothing');
  check(B.stunRoom(room, 12) === true, 'a longer stun should still take hold in the shrug-off window');
  run(M, 24.5); // twelve seconds stopped, twelve shrugging it off
  check(room.stun === 0 && room.stunImm === 0 && room.stunLen === 0, `the shrug-off should end (${room.stun}, ${room.stunImm}, ${room.stunLen})`);
  check(B.stunRoom(room, 9) === true, 'a pulse should take hold again once it has ended');
  const core = A.byId.get(A.coreId);
  check(B.stunRoom(core, 9) === false, 'the core is shielded from a stun');
}

// ---- a stopped flak lets the shell through, and a stopped lab does no research: every room runs on its efficiency, and a stun zeroes it
{
  const flakEvents = (stun) => {
    const { M, A } = arena();
    const crew = B.ROOMS.flak.crew;
    B.ROOMS.flak.crew = 0; // nobody can walk to the foe's clifftop in this arena
    const flak = gunAt(M, A, 'flak');
    if (stun) B.stunRoom(flak, 30);
    const m = B.muzzle(A, flak);
    M.shots.push({ id: M.nextShot++, side: 0, kind: 'shell', x: m.x - 150, y: m.y - 60, tx: m.x - 150, ty: m.y + 500, dmg: 1, splash: 0, radius: 1, rockMul: 1, pen: 1, depth: 0, t: 0, vx: 0, vy: 0, life: 30 });
    let n = 0;
    run(M, 1.5, (e) => {
      if (e.t === 'flak') n++;
    });
    B.ROOMS.flak.crew = crew;
    return { n, status: flak.status };
  };
  const live = flakEvents(false);
  check(live.n >= 1, `setup: a working Flak Battery should fire at a shell in range (${live.n} shots, ${live.status})`);
  const stopped = flakEvents(true);
  check(stopped.n === 0 && stopped.status === 'stunned', `a stopped Flak Battery should let the shell through (${stopped.n} shots, ${stopped.status})`);
  const researched = (stun) => {
    const { M, A } = arena();
    A.tech = {};
    A.tprog = {};
    A.project = null;
    const crew = B.ROOMS.lab.crew;
    B.ROOMS.lab.crew = 0;
    B.addRoom(A, 'geo', 7, A.gal0);
    const lab = B.addRoom(A, 'lab', 3, A.gal0);
    if (stun) B.stunRoom(lab, 60);
    run(M, 12);
    B.ROOMS.lab.crew = crew;
    return Object.values(A.tprog).reduce((a, v) => a + v, 0) + Object.keys(A.tech).length * 1000;
  };
  check(researched(false) > 0, 'setup: a working Lab should make research progress');
  check(researched(true) === 0, 'a stopped Lab should make none');
  const core = B.createMatch({ seed: 3, diff: 'normal', ai: [] }).sides[1];
  const hall = B.addRoom(core, 'depot', 3, core.gal0);
  check(B.igniteRoom(hall, 14) === true && hall.burn === 14, 'a fire should take hold on a built room');
  check(B.igniteRoom(core.byId.get(core.coreId), 14) === false && core.byId.get(core.coreId).burn === 0, 'the core is shielded from fire as it is from a stun');
}

// ---- a stopped gun does not fire, and fires again when it recovers
{
  const { M, F, A } = arena();
  const t = B.addRoom(A, 'depot', facing(A).ci - 1, A.gal0);
  const gun = gunAt(M, F, 'autocannon', 0, { room: t.id });
  B.stunRoom(gun, 6);
  const quiet = run(M, 5.5);
  check(!(quiet.fire.get(gun.id) || 0) && gun.status === 'stunned', `a stopped gun should not fire (${quiet.fire.get(gun.id) || 0} shots, ${gun.status})`);
  const after = run(M, 20);
  check((after.fire.get(gun.id) || 0) >= 2, `a gun should fire again when it recovers (${after.fire.get(gun.id) || 0} shots, ${gun.status})`);
}
// ...and a twin gun stopped between its two shells does not fire the second until it recovers
{
  const { M, F, A } = arena();
  const t = B.addRoom(A, 'depot', facing(A).ci - 1, A.gal0);
  const gun = gunAt(M, F, 'twincannon', 0, { room: t.id });
  for (let n = 0; n < 30 * 60 && !(gun.salvo > 0); n++) run(M, 1 / 30);
  check(gun.salvo > 0, 'setup: the Twin Cannon should be between its two shells');
  B.stunRoom(gun, 3);
  const quiet = run(M, 2.5);
  check(!(quiet.fire.get(gun.id) || 0), `a stopped Twin Cannon should hold its second shell (${quiet.fire.get(gun.id) || 0} fired)`);
  const after = run(M, 3);
  check((after.fire.get(gun.id) || 0) >= 1, `and fire it when it recovers (${after.fire.get(gun.id) || 0})`);
}

// ---- Arc Projector: the struck room and its two nearest neighbours take armour-ignoring damage and stop
{
  const { M, F, A } = arena();
  const g = A.gal0;
  const c0 = A.face[g - SKY] - 2;
  const hit = B.addRoom(A, 'howitzer', c0, g); // 2x2, armour 4
  const n1 = B.addRoom(A, 'howitzer', c0 - 3, g);
  const n2 = B.addRoom(A, 'howitzer', c0, g + 2);
  const far = B.addRoom(A, 'howitzer', c0 - 7, g);
  const hp = B.ROOMS.howitzer.hp;
  const gun = gunAt(M, F, 'arc', 0, { room: hit.id });
  fireOnce(M, F, gun, 0.3);
  const dmg = B.ROOMS.arc.dmg;
  check(Math.abs(hp - hit.hp - dmg) < 0.5, `the struck room should lose the full ${dmg}, armour ignored (lost ${(hp - hit.hp).toFixed(1)})`);
  for (const o of [n1, n2]) check(Math.abs(hp - o.hp - dmg * B.ROOMS.arc.arc.mul) < 0.5, `a neighbour should lose ${dmg * B.ROOMS.arc.arc.mul}, armour ignored (lost ${(hp - o.hp).toFixed(1)})`);
  check(hit.stun > 2 && n1.stun > 2 && n2.stun > 2, `the struck room and both neighbours should stop (${hit.stun}, ${n1.stun}, ${n2.stun})`);
  check(far.stun === 0 && far.hp === hp, `a room seven cells off should be left alone (${far.stun}, ${far.hp})`);
}
// ...rock grounds it, and it does not pierce reinforcement
{
  const arcShot = (reinforce) => {
    const { M, F, A } = arena();
    const { g, ci } = facing(A);
    const deep = B.addRoom(A, 'howitzer', ci - 6, g);
    const cells = [];
    for (let r = g - 3; r <= g + 5; r++) cells.push(idx(ci, r));
    if (reinforce) for (const i of cells) A.reinf[i] = 240;
    const rock0 = cells.reduce((n, i) => n + A.rockHp[i], 0);
    const reinf0 = cells.reduce((n, i) => n + A.reinf[i], 0);
    const gun = gunAt(M, F, 'arc', 0, { room: deep.id });
    fireOnce(M, F, gun, 0.3);
    let stopped = 0;
    for (const o of A.rooms) if (o.stun > 0) stopped++;
    return { stopped, deepHp: deep.hp, rock: rock0 - cells.reduce((n, i) => n + A.rockHp[i], 0), reinf: reinf0 - cells.reduce((n, i) => n + A.reinf[i], 0), shots: F.stats.shots, deep };
  };
  const bare = arcShot(false);
  check(bare.shots === 1 && bare.stopped === 0 && bare.deepHp === B.ROOMS.howitzer.hp, `an arc that meets rock should ground out, stopping and hurting nothing (${bare.stopped} stopped, room hp ${bare.deepHp})`);
  const want = B.ROOMS.arc.dmg * B.ROOMS.arc.rockMul;
  check(bare.rock > 0 && bare.rock <= want + 0.5, `an arc should do little to rock (${bare.rock} lost, at most ${want})`);
  const armoured = arcShot(true);
  check(armoured.rock === 0 && armoured.reinf > 0, `an arc should be soaked by reinforcement, not pierce it (rock ${armoured.rock} lost, reinforcement ${armoured.reinf} lost)`);
}

// ---- Fire Mortar: sets rooms alight from under cover, and fire does its damage
{
  const spread = B.ROOMS.incendiary.spread;
  B.ROOMS.incendiary.spread = 0; // it lands where it lands every time
  const { M, F, A } = arena();
  const { g, ci } = facing(A);
  const gun = gunAt(M, F, 'incendiary', 0, { c: ci, r: g });
  // A plate over the muzzle: a gun could not see out, a mortar still fires.
  B.addRoom(F, 'plate', gun.c + gun.w, gun.r);
  check(!B.canSee(F, gun), 'the plate should leave the Fire Mortar with nothing open to the air');
  // The first shell shows where one really lands on this face; the second is judged by it.
  let imp = null;
  for (let n = 0; n < 30 * 120 && !imp; n++) run(M, 1 / 30, (e) => (imp = imp || (e.t === 'ignite' ? B.cellAt(A, e.x, e.y) : null)));
  check(imp && imp.c > 0, 'a Fire Mortar under cover should still fire and land');
  // 1x1 plates: one on the impact cell, one beside it, one well away.
  const hit = B.addRoom(A, 'plate', imp.c, imp.r);
  const next = B.addRoom(A, 'plate', imp.c - 1, imp.r);
  const far = B.addRoom(A, 'plate', imp.c - 5, imp.r + 1);
  gun.inv.shells = 8;
  const before = F.stats.shots;
  for (let n = 0; n < 30 * 60 && F.stats.shots === before; n++) run(M, 1 / 30);
  const seen = run(M, 11); // a lobbed shell is about eight seconds in the air
  check(seen.ignite >= 1, `the second shell should land too (${gun.status})`);
  check(hit.burn > 0 && next.burn > 0, `the room it landed on and its neighbour should burn (${hit.burn}, ${next.burn})`);
  check(far.burn === 0, `a room well away should not (${far.burn})`);
  // Damage over time, plate armour or not: about BURN dps while it burns.
  const hp1 = hit.hp;
  run(M, 5);
  const rate = (hp1 - hit.hp) / 5;
  check(rate > 4 && rate < 6, `a burning room should lose about 5 HP a second whatever its armour (${rate.toFixed(2)})`);
  B.ROOMS.incendiary.spread = spread;
}
// ...crew at a burning room put it out twice as fast, and a weak one is burned down
{
  const { M, A } = arena();
  const burnOut = (tended) => {
    const room = B.addRoom(A, 'depot', 3, A.gal0);
    room.burn = 14;
    const crew = A.crew[0];
    crew.at = tended ? idx(room.c, room.r) : idx(room.c + 1, room.r - 1); // in it, or in the cell above it
    let t = 0;
    while (room.burn > 0 && t < 40) {
      B.conditions(M, A, 1 / 30);
      t += 1 / 30;
    }
    B.step; // (conditions alone: nobody moves)
    return t;
  };
  const alone = burnOut(false);
  const tended = burnOut(true);
  check(alone > 13.5 && alone < 14.5, `an unattended fire should burn for its 14 seconds (${alone.toFixed(1)})`);
  check(tended > 6.5 && tended < 7.5, `crew at a fire should put it out in half the time (${tended.toFixed(1)})`);
  const weak = B.addRoom(A, 'depot', 6, A.gal0);
  weak.hp = 8;
  weak.burn = 14;
  const dealt0 = M.sides[0].stats.dealt;
  let why = '';
  for (let n = 0; n < 90 && A.byId.get(weak.id); n++) {
    B.conditions(M, A, 1 / 30);
    for (const e of M.events) if (e.t === 'destroyed' && e.id === weak.id) why = e.why;
    M.events.length = 0;
  }
  check(!A.byId.get(weak.id) && why === 'fire', `a weak room should burn down (${why})`);
  check(M.sides[0].stats.dealt > dealt0, 'fire damage should be credited to whoever lit it');
}

// ---- stun and fire survive a save, and a save from before them restores none
{
  const { M, A } = arena();
  const a = B.addRoom(A, 'depot', 3, A.gal0);
  const b = B.addRoom(A, 'depot', 6, A.gal0);
  const c = B.addRoom(A, 'depot', 9, A.gal0);
  B.stunRoom(a, 9);
  run(M, 3);
  B.stunRoom(b, 2.5);
  run(M, 3);
  b.burn = 11;
  c.burn = 5;
  const save = JSON.parse(JSON.stringify(B.serialise(M)));
  const back = B.restore(save);
  const A2 = back.sides[1];
  const [a2, b2, c2] = [a, b, c].map((o) => A2.byId.get(o.id));
  check(Math.abs(a2.stun - a.stun) < 0.15 && a2.stunLen === 9, `a stun should survive a save (${a2.stun} against ${a.stun}, length ${a2.stunLen})`);
  check(b2.stun === 0 && Math.abs(b2.stunImm - b.stunImm) < 0.15 && b2.stunLen === 2.5, `the shrug-off should survive a save (${b2.stunImm} against ${b.stunImm})`);
  check(Math.abs(b2.burn - 11) < 0.15 && Math.abs(c2.burn - 5) < 0.15, `fire should survive a save (${b2.burn}, ${c2.burn})`);
  for (const r of save.sides[1].rooms) for (const k of ['st', 'si', 'sl', 'bn']) delete r[k];
  const old = B.restore(JSON.parse(JSON.stringify(save)));
  const o = old.sides[1].byId.get(a.id);
  check(o.stun === 0 && o.stunImm === 0 && o.stunLen === 0 && o.burn === 0, 'a save from before stun and fire should restore none');
  run(old, 2);
}

// ---- guns that pick their own mark: an exposed room, not the breach cell a buried core draws the shared target to
{
  const { M, F, A } = arena();
  const { g, ci } = facing(A);
  const gen = B.addRoom(A, 'geo', ci - 1, g);
  const gun = B.addRoom(A, 'autocannon', ci - 1, g + 4); // the foe's own gun: another exposed room to choose between
  void gun;
  const arc = gunAt(M, F, 'arc');
  arc.target = null;
  let stopped = null;
  for (let n = 0; n < 30 * 40; n++) {
    run(M, 1 / 30);
    for (const o of A.rooms) if (o.stun > 0) stopped = o;
  }
  check(F.stats.shots >= 1 && stopped === gen && gen.hp < B.ROOMS.geo.hp, `an Arc Projector with no mark set should pick the exposed room it can see and strike it (${F.stats.shots} shots, stopped ${stopped && stopped.type})`);
  // An arc picks what it can see: a dearer room (a Rail Gun) behind a rib of rock the beam cannot cross is passed over for the generator in view.
  const m3 = arena();
  const A3 = m3.A;
  const geo3 = B.addRoom(A3, 'geo', A3.face[0] - 2, SKY);
  const rail = B.addRoom(A3, 'railgun', A3.face[10] - 3, SKY + 10);
  const arc3 = gunAt(m3.M, m3.F, 'arc');
  const hidden = B.firstSolid(A3, B.muzzle(m3.F, arc3), B.roomCentre(A3, rail));
  check(B.exposedRoom(A3, rail) && A3.roomAt[hidden] !== rail.id, 'setup: the Rail Gun should be exposed but out of the arc\'s line of sight');
  arc3.target = null;
  let got = null;
  for (let n = 0; n < 30 * 40; n++) {
    run(m3.M, 1 / 30);
    if (geo3.stun > 0) got = geo3;
  }
  check(got === geo3 && rail.hp === B.ROOMS.railgun.hp, `an arc should pass over a room it cannot see for one it can (generator ${got ? 'struck' : 'not struck'}, Rail Gun ${rail.hp} of ${B.ROOMS.railgun.hp})`);
  // An EMP goes for generators and guns, not a lab: the generator at the top of the cliff, the lab six rows below it.
  const m2 = arena();
  const A2 = m2.A;
  const gen2 = B.addRoom(A2, 'geo', A2.face[0] - 2, SKY);
  const depot = B.addRoom(A2, 'lab', A2.face[6] - 2, SKY + 6);
  check(B.exposedRoom(A2, gen2) && B.exposedRoom(A2, depot), 'setup: both rooms should be exposed');
  const emp = gunAt(m2.M, m2.F, 'emp');
  emp.target = null;
  // The pick itself, not where the shell ends up (the cliff's rock turns a shell aimed low into one that lands on the generator
  // anyway). Every other gun ranks a Lab above a generator, so choosing the generator can only come from the EMP's own rule.
  const mark = B.resolveTarget(m2.M, m2.F, emp);
  const genC = B.roomCentre(A2, gen2);
  check(mark && mark.x === genC.x && mark.y === genC.y, 'an EMP Pod with no mark set should choose the generator over the lab as its mark');
  let hit = null;
  let wrong = null;
  for (let n = 0; n < 30 * 70; n++) {
    run(m2.M, 1 / 30);
    if (gen2.stun > 0) hit = gen2;
    if (depot.stun > 0) wrong = depot;
  }
  check(hit === gen2, `an EMP Pod with no mark set should go for the generator (${gen2.stun}, ${gen2.stunImm})`);
  check(!wrong, 'and not for the lab beside it');
}

// ---- the AI's rules for them
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [0], ceasefire: 0 });
  const F = M.sides[0];
  B.grantTech(F, 'all');
  const counts = (o) => (t) => o[t] || 0;
  F.totals.crystal = 2;
  check(B.gunType(M, F, counts({ foundry: 3, howitzer: 2, mortar: 1 }), 3) === 'incendiary', 'a hold with a mortar and little crystal should add a Fire Mortar');
  check(B.gunType(M, F, counts({ foundry: 3, howitzer: 2 }), 2) === 'mortar', 'with no mortar yet it should build one first');
  F.totals.crystal = 5;
  check(B.gunType(M, F, counts({ foundry: 3, howitzer: 2, missilefab: 1 }), 3) === 'emp', 'a hold with a Missile Fab and crystal should field an EMP Pod');
  check(B.gunType(M, F, counts({ foundry: 3, howitzer: 2 }), 3) !== 'emp', 'an EMP Pod needs missiles, so a Missile Fab');
  check(B.gunType(M, F, counts({ foundry: 3, howitzer: 2, missilefab: 1, emp: 1 }), 3) !== 'emp', 'one EMP Pod is enough');
  F.totals.crystal = 12;
  check(B.gunType(M, F, counts({ autocannon: 3 }), 3) === 'arc', 'a hold with three guns and crystal should add an Arc Projector');
  check(B.gunType(M, F, counts({}), 0) !== 'arc' && B.gunType(M, F, counts({}), 1) !== 'arc', 'an Arc Projector is not a first gun');
  check(B.gunType(M, F, counts({ autocannon: 3, arc: 1 }), 3) !== 'arc', 'one Arc Projector per three guns');
}

console.log('[brinkhold-weapons2] ok');
