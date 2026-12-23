// Brinkhold's defences: Heavy Flak and Point Defence (flak with its own reach, volley, odds and what it can hit), and the AI's counters.
//   Heavy Flak: a longer reach, two shots a volley, better odds on every kind of round, and it shoots blimps (so the AI's raid count sees it).
//   Point Defence: a short, fast gun that swats missiles, pulse rounds, fire shells, cluster rounds and their bomblets, and nothing heavier.
//   Reactive Plate: no single hit takes more than its cap, armour first, whatever the round; fire and arc chains ignore the layer.
//   Shield Projector: a pool that soaks shots over the rooms near it, breaks, comes back from empty; stopped, unmanned or
//     unpowered holds nothing; shot paths are shielded and raiders, fire already burning and cave-ins are not.
// Each has a check that fails with its rule taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-defences] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
const NEW = { heavyflak: 'flakbatteries', pointdef: 'pointguns', reactiveplate: 'reactivearmour', shieldproj: 'shields' };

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


/** Make a hostile shot of `kind` hang at (x, y) in hold `A`'s sky, belonging to side 0. */
const hostile = (M, kind, x, y, extra) => M.shots.push({ id: M.nextShot++, side: 0, kind, x, y, tx: x, ty: y + 400, dmg: 1, splash: 0, radius: 1, rockMul: 1, pen: 1, depth: 0, t: 0, vx: 0, vy: 0, life: 60, ...(extra || {}) });
/** A crewed (no walking needed) gun of `type` for hold `A`, with `on` called for each flak event over `secs`. */
function flakRun(type, secs, feed, opts) {
  const { M, A } = arena((opts && opts.seed) || 7);
  const crew = B.ROOMS[type].crew;
  B.ROOMS[type].crew = 0;
  const gun = gunAt(M, A, type, 0);
  const m = B.muzzle(A, gun);
  const seen = { events: 0, hits: 0, at: [], first: [] };
  for (let k = 0; k < Math.round(secs * 30); k++) {
    if (feed) feed(M, m, k, seen);
    B.step(M, 1 / 30);
    for (const e of M.events) {
      if (e.t !== 'flak') continue;
      seen.events++;
      if (e.hit) seen.hits++;
      seen.at.push([Math.round(e.x2), Math.round(e.y2)]);
      if (seen.first.length < 8) seen.first.push(k);
    }
    M.events.length = 0;
  }
  B.ROOMS[type].crew = crew;
  return { M, A, gun, m, seen };
}

// ---- both are behind a node, and the node is the only gate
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
  check(B.TECH.flakbatteries.needs.includes('flaktech') && B.TECH.pointguns.needs.includes('flaktech'), 'both flak nodes should hang off Flak');
  check(B.AI_TECH.includes('flakbatteries') && B.AI_TECH.indexOf('flakbatteries') > B.AI_TECH.indexOf('arcs'), 'the AI should research the new flak last, so its pace is unchanged');
  check(B.ROOMS.heavyflak.intercept.blimps === true && !B.ROOMS.pointdef.intercept.blimps, 'heavy flak shoots blimps and point defence does not');
}

// ---- Heavy Flak: two shots a volley where a Flak Point takes one, and a longer reach
{
  const feed3 = (M, m, k) => {
    if (k === 0) for (let i = 0; i < 3; i++) hostile(M, 'shell', m.x - 150 - i * 40, m.y - 60);
  };
  const hf = flakRun('heavyflak', 0.5, feed3);
  const fl = flakRun('flak', 0.5, feed3);
  check(fl.seen.events === 1, `a Flak Point should take one shot in its first cooldown (${fl.seen.events})`);
  check(hf.seen.events === 2, `Heavy Flak should take two shots in a volley (${hf.seen.events})`);
  const far = (M, m, k) => { if (k === 0) hostile(M, 'shell', m.x - 650, m.y - 60); };
  check(flakRun('flak', 0.5, far).seen.events === 0, 'setup: a shell 650 px out is beyond a Flak Point');
  check(flakRun('heavyflak', 0.5, far).seen.events >= 1, 'Heavy Flak should reach a shell 650 px out');
}

// ---- both shoot a blimp only if they are flak: Heavy Flak hits it harder than a Flak Point, Point Defence ignores it
{
  const firstHit = (type) => {
    let prev = null;
    let delta = null;
    flakRun(type, 20, (M, m) => {
      let b = M.blimps[0];
      if (!b) {
        b = { id: M.nextBlimp++, owner: 0, x: m.x - 150, y: m.y - 60, hp: 500, phase: 'fly', t: 0, col: 40, cargo: [150] };
        M.blimps.push(b);
        prev = b.hp;
      }
      b.x = m.x - 150; // held in reach: the point is the damage of one hit, not the flight
      b.y = m.y - 60;
      if (delta == null && b.hp < prev) delta = prev - b.hp;
      prev = b.hp;
    });
    return delta;
  };
  const fl = firstHit('flak');
  const hf = firstHit('heavyflak');
  check(fl === 45, `a Flak Point should take 45 off a blimp (${fl})`);
  check(hf === 70, `Heavy Flak should take 70 off a blimp (${hf})`);
  check(firstHit('pointdef') === null, 'Point Defence should not touch a blimp');
}

// ---- the odds: a gun's multiplier is on top of how hard the round is to hit
{
  const rate = (type, kind, secs) => {
    const feed = (M, m) => { if (!M.shots.some((p) => p.side === 0 && Math.hypot(p.x - m.x, p.y - m.y) < 250)) hostile(M, kind, m.x - 150, m.y - 60); };
    const r = flakRun(type, secs, feed).seen;
    return { rate: r.hits / Math.max(1, r.events), n: r.events };
  };
  const pd = rate('pointdef', 'missile', 130);
  const fl = rate('flak', 'missile', 130);
  check(pd.n > 300 && fl.n > 100, `setup: enough rounds to compare (${pd.n}, ${fl.n})`);
  check(pd.rate > fl.rate + 0.1, `Point Defence should hit a missile more often than a Flak Point (${pd.rate.toFixed(2)} against ${fl.rate.toFixed(2)})`);
  const hf = rate('heavyflak', 'heavy', 300);
  const fh = rate('flak', 'heavy', 300);
  check(hf.n > 150 && fh.n > 150, `setup: enough heavy rounds (${hf.n}, ${fh.n})`);
  check(hf.rate > fh.rate + 0.1, `Heavy Flak should hit a heavy shell more often than a Flak Point (${hf.rate.toFixed(2)} against ${fh.rate.toFixed(2)})`);
}

// ---- Point Defence swats the light rounds and nothing heavier
{
  const only = (kind, extra) => flakRun('pointdef', 1, (M, m, k) => { if (k === 0) hostile(M, kind, m.x - 150, m.y - 60, extra); }).seen.events;
  for (const kind of ['missile', 'emp', 'fire', 'cluster']) check(only(kind) >= 1, `Point Defence should fire at a ${kind} round`);
  check(only('shell', { bomblet: true }) >= 1, 'Point Defence should fire at a cluster bomblet');
  for (const kind of ['shell', 'heavy', 'buster', 'breaker']) check(only(kind) === 0, `Point Defence should not fire at a ${kind} round`);
  // Cluster rounds really do mark their bomblets: otherwise point defence could never tell them from a cannon's shell.
  const { M, F, A } = arena();
  const t = B.addRoom(A, 'depot', facing(A).ci - 1, A.gal0);
  gunAt(M, F, 'cluster', 0, { room: t.id });
  let marked = 0;
  let plain = 0;
  for (let n = 0; n < 30 * 120 && !marked; n++) {
    B.step(M, 1 / 30);
    M.events.length = 0;
    for (const p of M.shots) if (p.kind === 'shell') p.bomblet ? marked++ : plain++;
  }
  check(marked > 0 && plain === 0, `a cluster round's bomblets should be marked (${marked} marked, ${plain} not)`);
}

// ---- a stopped one fires nothing
{
  for (const type of ['heavyflak', 'pointdef']) {
    const { M, A } = arena();
    B.ROOMS[type].crew = 0;
    const gun = gunAt(M, A, type, 0);
    B.stunRoom(gun, 30);
    const m = B.muzzle(A, gun);
    hostile(M, 'missile', m.x - 100, m.y - 60);
    let n = 0;
    for (let k = 0; k < 45; k++) {
      B.step(M, 1 / 30);
      for (const e of M.events) if (e.t === 'flak') n++;
      M.events.length = 0;
    }
    check(n === 0 && gun.status === 'stunned', `a stopped ${type} should fire nothing (${n}, ${gun.status})`);
    B.ROOMS[type].crew = { heavyflak: 2, pointdef: 1 }[type];
  }
}

// ---- Reactive Plate: a hit takes at most 30, after armour, however hard or armour-piercing
{
  const { M, F, A } = arena();
  const { g, ci } = facing(A);
  const plate = B.addRoom(A, 'reactiveplate', ci - 2, g);
  const plain = B.addRoom(A, 'plate', ci - 2, g + 2);
  const hit = (room, dmg, pierce, bare) => {
    const h0 = room.hp;
    B.damageCell(M, F, A, room.c, room.r, dmg, 1, pierce, bare);
    return h0 - room.hp;
  };
  const cap = B.ROOMS.reactiveplate.cap;
  const arm = B.ROOMS.reactiveplate.armour;
  check(cap === 30 && arm === 4, `setup: the plate's numbers (${cap}, ${arm})`);
  check(hit(plate, 130, true) === cap, 'a rail slug should do no more than the cap');
  check(hit(plate, 110) === cap, 'and a direct hit from a heavy shell');
  check(hit(plate, 60, false, true) === cap, 'and an arc, which ignores armour');
  check(hit(plate, 20) === 20 - arm, 'a light hit is only reduced by armour');
  check(hit(plate, 34) === cap, 'armour first: 34 less 4 is exactly the cap');
  check(Math.abs(hit(plate, 2) - 0.3) < 1e-9, 'armour never takes more than 85% of a hit');
  check(hit(plain, 130, true) === 130, 'a plain plate has no cap (the control)');
  check(hit(plain, 110) === 104, 'and takes a heavy shell less its armour');
  check(B.RAIDER_HIT - arm < cap, 'raiders are not touched by the cap');
}
// ...and a real rail shot, through the sim
{
  const { M, F, A } = arena();
  const { g, ci } = facing(A);
  const plate = B.addRoom(A, 'reactiveplate', ci, g);
  const gun = gunAt(M, F, 'railgun', 0, { room: plate.id });
  const hp = plate.hp;
  fireOnce(M, F, gun, 0.3);
  check(F.stats.shots >= 1, 'setup: the rail gun fired');
  check(hp - plate.hp === B.ROOMS.reactiveplate.cap, `one rail slug should take ${B.ROOMS.reactiveplate.cap} off a reactive plate (${hp - plate.hp})`);
}
// ...but not off an arc's chain, which writes the damage straight to the room
{
  const { M, F, A } = arena();
  const g = A.gal0;
  const c0 = A.face[g - SKY] - 2;
  const hitRoom = B.addRoom(A, 'howitzer', c0, g);
  const plate = B.addRoom(A, 'reactiveplate', c0 - 2, g);
  const gun = gunAt(M, F, 'arc', 0, { room: hitRoom.id });
  const hp = plate.hp;
  fireOnce(M, F, gun, 0.3);
  const want = B.ROOMS.arc.dmg * B.ROOMS.arc.arc.mul;
  check(hp - plate.hp > B.ROOMS.reactiveplate.cap && Math.abs(hp - plate.hp - want) < 0.5, `an arc chain should take its full ${want} off a reactive plate (${(hp - plate.hp).toFixed(1)})`);
}

// ---- Shield Projector
{
  const SP = B.ROOMS.shieldproj;
  const SH = SP.shield;
  check(SP.mount === 'inside' && SP.w === 2 && SP.h === 2 && SH.r === 4 && SH.cap === 700 && SH.regen === 25, 'setup: the projector numbers');
  const crew = SP.crew;
  const power = SP.power;
  SP.crew = 0; // the rooms here are crewed by the rules of the sim, not by walking: what is under test is the field
  SP.power = 0;
  const secs = (M, s) => {
    for (let k = 0; k < Math.round(s * 30); k++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
    }
  };
  /** Fire once and let the round land: step until nothing is left in the air. */
  const fireAndLand = (M, F, gun) => {
    const n0 = F.stats.shots;
    for (let k = 0; k < 30 * 120 && F.stats.shots <= n0; k++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
    }
    gun.timer = -1e4; // one round: it must not reload and fire again while this one is still in the air (the timer counts up to the reload)
    for (let k = 0; k < 30 * 30 && M.shots.length; k++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
    }
    secs(M, 0.3);
  };
  /** The arena, a projector at (c0-3, g), a howitzer it covers at (c0, g) and a depot too far from it at (c0-9, g). Field charged. */
  const covered = (charge) => {
    const { M, F, A } = arena();
    const g = A.gal0;
    const c0 = A.face[g - SKY] - 2;
    const P = B.addRoom(A, 'shieldproj', c0 - 3, g);
    const near = B.addRoom(A, 'howitzer', c0, g);
    const far = B.addRoom(A, 'depot', c0 - 9, g);
    for (const r of [P, near, far]) {
      r.build = 0;
      r.built = true;
    }
    secs(M, charge == null ? 40 : charge);
    return { M, F, A, P, near, far, g, c0 };
  };
  const hit = (M, F, A, room, dmg, pierce, bare) => {
    const h0 = room.hp;
    B.hitCell(M, F, A, room.c, room.r, dmg, 1, pierce, bare);
    return h0 - room.hp;
  };

  // it charges at its own pace from empty, to its cap
  {
    const { M, A } = arena();
    const g = A.gal0;
    const P = B.addRoom(A, 'shieldproj', A.face[g - SKY] - 5, g);
    P.build = 0;
    P.built = true;
    secs(M, 10);
    check(Math.abs(P.shield - 10 * SH.regen) < SH.regen * 0.5, `ten seconds should charge ${10 * SH.regen} (${P.shield.toFixed(1)})`);
    secs(M, 40);
    check(P.shield === SH.cap, `it should stop at its cap (${P.shield})`);
  }

  // a hit on a covered room is soaked first; what a spent field cannot take comes through, armour and all; a room too far is not covered
  {
    const { M, F, A, P, near, far } = covered();
    check(P.shield === SH.cap, 'setup: a full field');
    const lost = hit(M, F, A, near, 100);
    check(lost === 0 && Math.abs(P.shield - (SH.cap - 100)) < 1e-9, `a hit of 100 should be soaked whole (room lost ${lost}, field ${P.shield})`);
    check(hit(M, F, A, far, 40) === 40 - (B.ROOMS.depot.armour || 0) && P.shield === SH.cap - 100, 'a room five cells away is not covered: it takes the hit, less armour, and the field is untouched');
    const rest = P.shield;
    const wasted = hit(M, F, A, near, rest + 60);
    check(Math.abs(wasted - (60 - B.ROOMS.howitzer.armour)) < 1e-9, `a hit bigger than the field should pass the rest on, less armour (${wasted})`);
    check(P.shield === 0 && P.shDown === SH.down, `the field should break and stay down for ${SH.down} s (${P.shield}, ${P.shDown})`);
    check(hit(M, F, A, near, 50) === 50 - B.ROOMS.howitzer.armour, 'a broken field soaks nothing');
    secs(M, SH.down - 1);
    check(P.shield === 0, 'it should stay at nothing while it is down');
    secs(M, 4);
    check(P.shield > 0 && P.shield < 5 * SH.regen, `after the pause it should start again from nothing (${P.shield})`);
  }

  // rock is not soaked, and a field is not spent on it
  {
    const { M, F, A, P, near } = covered();
    const i = A.face[near.r - SKY] - 1 + near.r * B.GW; // the outermost rock beside the room
    const rock0 = A.rockHp[i];
    B.hitCell(M, F, A, A.face[near.r - SKY] - 1, near.r + 3, 50, 1);
    check(P.shield === SH.cap, 'a hit on rock should not draw on the field');
    void rock0;
    void i;
  }

  // overlap: the stronger field takes the hit, and a hit is soaked once
  {
    const { M, F, A, P, near, c0, g } = covered();
    const P2 = B.addRoom(A, 'shieldproj', c0 + 2, g + 3);
    P2.build = 0;
    P2.built = true;
    secs(M, 10);
    check(P2.shield > 0 && P2.shield < P.shield, 'setup: a second, weaker field covering the same room');
    const a0 = P.shield;
    const b0 = P2.shield;
    hit(M, F, A, near, 200);
    check(Math.abs(a0 - P.shield - 200) < 1e-9 && P2.shield === b0, 'the field with more charge should take the hit alone');
    // equal charge: the lower id
    P.shield = P2.shield = 300;
    P.shDelay = P2.shDelay = 0;
    hit(M, F, A, near, 100);
    check(Math.abs(P.shield + P2.shield - 500) < 1e-9, `one hit should be soaked once, not by each field (${P.shield}, ${P2.shield})`);
    check(P.id < P2.id && P.shield === 200 && P2.shield === 300, `on equal charge the older projector should take it (${P.shield}, ${P2.shield})`);
  }

  // a stopped projector, an unmanned one, an unpowered one: no field
  {
    const { M, F, A, P, near } = covered();
    B.stunRoom(P, 8);
    secs(M, 0.2);
    check(P.shield === 0, 'a stopped projector should hold no field');
    check(hit(M, F, A, near, 50) === 50 - B.ROOMS.howitzer.armour, 'and soak nothing');
    secs(M, 10);
    check(P.shield > 0 && P.shield < 3 * SH.regen, `when it wakes it starts again from nothing (${P.shield})`);
  }
  {
    SP.crew = 1; // a post, and nobody to fill it
    const { M, A, P } = covered(2);
    for (const c of A.crew) c.at = -1;
    A.crew.length = 0;
    secs(M, 12);
    check(P.shield === 0, `an unmanned projector should hold no field (${P.shield})`);
    SP.crew = 0;
  }
  {
    // short of power: what it can hold is cut to the share of power it gets
    SP.power = 12; // the core makes 8: the hold is short once the projector draws its share
    const { M, A, P } = covered(40);
    const ratio = A.power.ratio;
    check(ratio > 0.15 && ratio < 0.95, `setup: the hold should be short of power (${ratio.toFixed(3)})`);
    check(Math.abs(P.shield - SH.cap * ratio) < 0.02 * SH.cap, `a projector on ${Math.round(ratio * 100)}% power should hold ${Math.round(ratio * 100)}% of its charge (${P.shield.toFixed(0)} of ${SH.cap})`);
    SP.power = 0;
  }

  // a pulse, a fire shell and an arc are turned away at a cost, and spent fields let them through
  /** Where a round of `type` really lands in the arena (on this ragged face it is not where it is aimed): a first, unshielded shot shows it. */
  const impactOf = (type, evName) => {
    const spread = B.ROOMS[type].spread;
    B.ROOMS[type].spread = 0;
    const { M, F, A } = arena();
    const { g, ci } = facing(A);
    gunAt(M, F, type, 0, { c: ci, r: g });
    let imp = null;
    for (let n = 0; n < 30 * 120 && !imp; n++) {
      B.step(M, 1 / 30);
      for (const e of M.events) if (e.t === evName && !imp) imp = B.cellAt(A, e.x, e.y);
      M.events.length = 0;
    }
    B.ROOMS[type].spread = spread;
    check(imp && imp.c > 0, `setup: a first ${type} should land`);
    return { imp, g, ci };
  };
  /** The same arena, a projector charged beside a room at the impact, and the gun ready to fire at the same mark. */
  const shielded = (type, nearOffset, projOffset) => {
    const { imp, g, ci } = impactOf(type, type === 'emp' ? 'pulse' : 'ignite');
    const spread = B.ROOMS[type].spread;
    B.ROOMS[type].spread = 0;
    const { M, F, A } = arena();
    const near = B.addRoom(A, 'howitzer', imp.c + nearOffset[0], imp.r + nearOffset[1]);
    const P = B.addRoom(A, 'shieldproj', imp.c + projOffset[0], imp.r + projOffset[1]);
    for (const r of [near, P]) {
      r.build = 0;
      r.built = true;
    }
    secs(M, 40);
    const gun = gunAt(M, F, type, 0, { c: ci, r: g });
    check(Math.hypot(P.c + 1 - near.c - 1, P.r + 1 - near.r - 1) <= SH.r, 'setup: the room is under the field');
    return { M, F, A, P, near, gun, restore: () => (B.ROOMS[type].spread = spread) };
  };
  {
    const s = shielded('emp', [-3, 1], [-6, 1]);
    const before = s.P.shield;
    check(before === SH.cap, 'setup: a full field');
    fireAndLand(s.M, s.F, s.gun);
    check(s.F.stats.shots >= 1, 'setup: the EMP Pod fired');
    check(s.near.stun === 0 && s.P.stun === 0, `a pulse should not stop a room under a field (${s.near.stun}, ${s.P.stun})`);
    const pulses = B.ROOMS.emp.salvo || 1; // the pod fires a pair
    check(before - s.P.shield >= SH.pulse * pulses && before - s.P.shield < (SH.pulse + 40) * pulses, `and cost the field ${SH.pulse} a pulse (${pulses} of them: ${(before - s.P.shield).toFixed(1)})`);
    // a broken field lets the next one through
    s.P.shield = 0;
    s.P.shDown = 30;
    s.gun.inv.missiles = 2;
    s.gun.timer = 1e4; // charged: fires at once
    fireAndLand(s.M, s.F, s.gun);
    check(s.near.stun > 2, `a pulse should stop a room whose field is down (${s.near.stun})`);
    s.restore();
  }
  {
    const s = shielded('incendiary', [-2, 0], [-5, 1]);
    const before = s.P.shield;
    fireAndLand(s.M, s.F, s.gun);
    check(s.F.stats.shots >= 1, 'setup: the Fire Mortar fired');
    check(s.near.burn === 0 && s.P.burn === 0, `a fire shell should not light a room under a field (${s.near.burn})`);
    check(before - s.P.shield >= SH.fire, `and cost the field at least ${SH.fire} (${(before - s.P.shield).toFixed(1)})`);
    s.P.shield = 0;
    s.P.shDown = 30;
    s.gun.inv.shells = 10;
    s.gun.timer = 1e4; // charged: fires at once
    fireAndLand(s.M, s.F, s.gun);
    check(s.near.burn > 5, `a fire shell should light a room whose field is down (${s.near.burn})`);
    s.restore();
  }
  {
    const { M, F, A, P, near, c0, g } = covered();
    const n1 = B.addRoom(A, 'howitzer', c0, g + 2); // a covered neighbour of the one the arc strikes
    n1.build = 0;
    n1.built = true;
    secs(M, 1);
    const gun = gunAt(M, F, 'arc', 0, { room: near.id });
    const before = P.shield;
    const hp = [near.hp, n1.hp, P.hp];
    fireAndLand(M, F, gun);
    check(F.stats.shots >= 1, 'setup: the Arc Projector fired');
    check(near.stun === 0 && n1.stun === 0 && P.stun === 0, `an arc should not stop rooms under a field (${near.stun}, ${n1.stun}, ${P.stun})`);
    check(near.hp === hp[0] && n1.hp === hp[1] && P.hp === hp[2], 'or hurt them');
    const want = B.ROOMS.arc.dmg + B.ROOMS.arc.dmg * B.ROOMS.arc.arc.mul * B.ROOMS.arc.arc.chain;
    check(Math.abs(before - P.shield - want) < 40, `the field should take the strike and the chain (about ${want}: ${(before - P.shield).toFixed(1)})`);
  }

  // every sort of direct shot is soaked: a rocket, a bore-through shell, a rail slug, a beam (lobs are in the batteries below). None reaches the room while the field holds.
  for (const type of ['missile', 'buster', 'railgun', 'lance']) {
    const s = B.ROOMS[type];
    const saved = [s.crew, s.power, s.spread];
    s.crew = 0;
    s.power = 0;
    s.spread = 0;
    const { M, F, A, P, near } = covered();
    const hp = [near.hp, P.hp];
    const gun = gunAt(M, F, type, 0, { room: near.id });
    gun.timer = 1e4; // charged
    fireAndLand(M, F, gun);
    check(F.stats.shots >= 1, `setup: the ${type} fired`);
    check(P.soaked > 0, `a ${type} shot should be soaked (${P.soaked})`);
    check(near.hp === hp[0] && P.hp === hp[1], `and nothing should reach the rooms under the field (${hp[0] - near.hp}, ${hp[1] - P.hp})`);
    [s.crew, s.power, s.spread] = saved;
  }

  // what is not shielded: raiders, a fire that is already burning
  {
    const { M, A, P, near } = covered();
    near.burn = 10;
    const hp = near.hp;
    const before = P.shield;
    secs(M, 3);
    check(hp - near.hp > 5 * 2 && Math.abs(P.shield - before) < 1e-6 + SH.regen * 3, `a fire already burning should go on burning under a field (lost ${(hp - near.hp).toFixed(1)})`);
  }
  {
    const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
    const F = M.sides[0];
    const g = F.gal0;
    for (let r = g; r <= g + 2; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
    F.ver++;
    F.walkDirty = true;
    F.structDirty = true;
    secs(M, 1);
    const vault = B.addRoom(F, 'vault', 2, g);
    const P = B.addRoom(F, 'shieldproj', 2 + B.ROOMS.vault.w, g);
    for (const r of [vault, P]) {
      r.build = 0;
      r.built = true;
    }
    F.crew = [];
    F.beds = 0;
    F.byId.get(F.coreId).enabled = true;
    secs(M, 30);
    check(P.shield > 300, `setup: a charged projector beside the vault (${P.shield})`);
    const hp0 = vault.hp;
    const full = P.shield;
    const rd = B.spawnRaider(M, F, 1, vault.stands[0]);
    check(rd, 'setup: a raider spawned on the vault floor');
    for (let k = 0; k < 30 * 8; k++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
      F.crew = [];
      rd.think = 99;
      rd.target = { k: 'room', id: vault.id };
    }
    check(hp0 - vault.hp > (B.RAIDER_HIT - B.ROOMS.vault.armour) * 5, `a raider's blows should go straight through a field (lost ${(hp0 - vault.hp).toFixed(1)})`);
    check(P.shield >= full - 1e-6, `and not draw on it (${P.shield} of ${full})`);
  }

  // order: the field first, then armour, then a plate's cap
  {
    const { M, F, A, P, c0, g } = covered();
    const plate = B.addRoom(A, 'reactiveplate', c0 - 1, g + 2);
    plate.build = 0;
    plate.built = true;
    secs(M, 0.1);
    P.shield = 50;
    P.shDelay = 99;
    const lost = hit(M, F, A, plate, 130, true); // a rail slug: 50 soaked, 80 left, capped at 30
    check(lost === B.ROOMS.reactiveplate.cap, `field, then armour, then cap: 130 less a field of 50 is 80, which the plate caps (${lost})`);
    P.shield = 120;
    P.shDelay = 99;
    check(hit(M, F, A, plate, 130, true) === 10 && P.shield === 0, 'and 130 with a field of 120 leaves 10, under the cap, with no armour for a slug');
  }

  // it is saved, and only when there is something to save
  {
    const { M, A, P } = covered();
    secs(M, 1);
    P.shield = 321;
    P.shDelay = 2.5;
    P.soaked = 99;
    const copy = B.restore(B.serialise(M));
    const Q = copy.sides[1].byId.get(P.id);
    check(Math.abs(Q.shield - 321) < 0.1 && Math.abs(Q.shDelay - 2.5) < 0.1 && Math.abs(Q.soaked - 99) < 0.1, `a projector's charge, pause and tally should survive a save (${Q.shield}, ${Q.shDelay}, ${Q.soaked})`);
    P.shield = 0;
    P.shDown = 6;
    const copy2 = B.restore(B.serialise(M));
    check(Math.abs(copy2.sides[1].byId.get(P.id).shDown - 6) < 0.1, 'and how long it has left down');
    const plain = arena().M;
    check(!/"sdl"|"sdn"|"sk"|"sh"/.test(JSON.stringify(B.serialise(plain))), 'a match with no projector should save no shield fields');
  }

  // real batteries, through step: a small one cannot break the field, a large one does within the minute, and it comes back
  {
    const barrage = (types, secsRun, coolDownAfter) => {
      const { M, F, A, P, near } = covered();
      for (const ty of new Set(types)) {
        B.ROOMS[ty].crew = 0;
        B.ROOMS[ty].power = 0;
      }
      const core = F.byId.get(F.coreId);
      void core;
      const gunRooms = types.map((type, k) => {
        const s = B.ROOMS[type];
        let edge = 99;
        for (let r = SKY + 2 * k; r < SKY + 2 * k + s.h; r++) edge = Math.min(edge, F.face[r - SKY]);
        const gr = B.addRoom(F, type, edge - s.w, SKY + 2 * k);
        gr.target = { room: near.id };
        gr.timer = -1e4;
        return gr;
      });
      secs(M, 30);
      for (const gr of gunRooms) gr.timer = 0;
      P.shield = SH.cap;
      P.shDelay = 0;
      let broke = null;
      let upAgain = null;
      const t0 = M.time;
      for (let k = 0; k < 30 * secsRun; k++) {
        if (k % 30 === 0) for (const gr of gunRooms) { const s = B.ROOMS[gr.type]; if (s.mag) for (const kk in s.mag) gr.inv[kk] = s.mag[kk]; }
        if (broke != null && coolDownAfter) for (const gr of gunRooms) gr.timer = -1e4; // the guns fall silent once it breaks
        B.step(M, 1 / 30);
        for (const e of M.events) if (e.t === 'shieldDown' && broke == null) broke = M.time - t0;
        M.events.length = 0;
        if (broke != null && upAgain == null && P.shield > 0) upAgain = M.time - t0;
      }
      return { broke, upAgain, hp: near.hp, soaked: P.soaked };
    };
    const small = barrage(['howitzer', 'howitzer'], 60);
    check(small.broke === null && small.hp === B.ROOMS.howitzer.hp, `two howitzers should not break the field in a minute (broke ${small.broke}, room ${small.hp})`);
    const big = barrage(['howitzer', 'howitzer', 'howitzer', 'howitzer', 'howitzer', 'howitzer', 'buster', 'buster'], 80, true);
    check(big.broke !== null && big.broke > 8 && big.broke < 50, `eight heavy guns should break the field, but not at once (broke at ${big.broke})`);
    check(big.upAgain !== null && big.upAgain - big.broke >= SH.down && big.upAgain - big.broke < SH.down + 5, `the field should be back about ${SH.down} s after it breaks, once the guns stop (broke ${big.broke}, back ${big.upAgain})`);
  }
  SP.crew = crew;
  SP.power = power;
}

// ---- the AI's raid count and its counters
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const S = M.sides[1];
  B.addRoom(S, 'heavyflak', S.face[0] - 2, B.SKY);
  B.addRoom(S, 'pointdef', S.face[4] - 1, B.SKY + 4);
  B.addRoom(S, 'flak', S.face[6] - 1, B.SKY + 6);
  for (const r of S.rooms) r.build = 0, r.built = true;
  check(B.blimpFlak(S) === 2, `heavy flak and flak count against a blimp raid, point defence does not (${B.blimpFlak(S)})`);
  // The standard AI's build lists never name the plate or the projector (only the Turtle doctrine builds a projector, and nothing builds a plate).
  const named = new Set([...B.AI_SCRIPT.map((e) => e[0]), ...B.AI_LATE]);
  check(!named.has('reactiveplate') && !named.has('shieldproj'), 'the AI should not build a reactive plate or a projector');
  // And it never pays research for them: the two nodes are out of its list, while the two flak nodes it does use are in.
  check(!B.AI_TECH.includes('reactivearmour') && !B.AI_TECH.includes('shields'), 'the AI should not research the nodes of rooms it never builds (Reactive Armour, Ion Shields)');
  check(B.AI_TECH.includes('pointguns') && B.AI_TECH.includes('flakbatteries'), 'but it should still research Point Guns and Flak Batteries');
  check(!Object.values(B.TECH).some((t) => (t.needs || []).some((n) => n === 'reactivearmour' || n === 'shields')), 'and nothing hangs off those two nodes, so the AI loses no descendant by skipping them');
  // The AI cannot place a clad room at all (it armours rock with reinforcement), so a Reactive Plate is player-only, like the Armour Plate.
  {
    const MA = B.createMatch({ seed: 3, diff: 'normal', ai: [1] });
    const SA = MA.sides[1];
    const field = B.homeField(SA);
    check(B.aiSlot(MA, SA, 'depot', field), 'setup: the AI should find a slot for an ordinary room');
    check(B.aiSlot(MA, SA, 'plate', field) === null && B.aiSlot(MA, SA, 'reactiveplate', field) === null, 'the AI should find no slot for a clad plate');
  }
  // counterDefence: what the foe has built picks what the AI adds.
  const foe = (types) => ({ rooms: types.map((type) => ({ type, built: true })) });
  const none = () => 0;
  const yes = () => true;
  const cnt = (m) => (t) => m[t] || 0;
  check(B.counterDefence(foe(['missile', 'emp']), cnt({}), 5, yes) === 'pointdef', 'two rocket or pulse guns should draw point defence');
  check(B.counterDefence(foe(['missile']), cnt({}), 5, yes) === null, 'one is not enough');
  check(B.counterDefence(foe(['missile', 'cluster', 'incendiary']), cnt({ pointdef: 3 }), 5, yes) === null, 'but no more than three point defences, or the number of such guns');
  check(B.counterDefence(foe(['missile', 'emp']), cnt({ pointdef: 2 }), 5, yes) === null, 'and never more point defences than they have such guns');
  check(B.counterDefence(foe(['missile', 'emp']), cnt({}), 0, yes) === null, 'point defence needs its crystal');
  check(B.counterDefence(foe(['missile', 'emp']), cnt({}), 5, (t) => t !== 'pointdef') === null, 'and only once researched and not skipped');
  check(B.counterDefence(foe(['howitzer', 'mortar', 'buster']), cnt({ flak: 2 }), 5, yes) === 'heavyflak', 'a battery of three heavy guns should draw heavy flak once there are two flak points');
  check(B.counterDefence(foe(['howitzer', 'mortar', 'buster']), cnt({ flak: 1 }), 5, yes) === null, 'but not before the two flak points');
  check(B.counterDefence(foe(['howitzer', 'mortar', 'buster']), cnt({ flak: 2 }), 0, yes) === null, 'heavy flak needs its crystal');
  check(B.counterDefence(foe(['howitzer', 'mortar', 'buster']), cnt({ flak: 2 }), 5, (t) => t !== 'heavyflak') === null, 'and only once researched and not skipped');
  check(B.counterDefence(foe(['howitzer', 'mortar', 'buster']), cnt({ flak: 2, heavyflak: 2 }), 5, yes) === null, 'and not more than two');
  check(B.counterDefence(foe(['howitzer', 'mortar']), cnt({ flak: 2 }), 5, yes) === null, 'two heavy guns are not a battery');
  void none;
}
// ---- Point Defence only reaches 300 px
{
  const at = (dx) => flakRun('pointdef', 0.5, (M, m, k) => { if (k === 0) hostile(M, 'missile', m.x - dx, m.y - 60); }).seen.events;
  check(at(200) >= 1, 'Point Defence should reach a missile 200 px out');
  check(at(400) === 0, 'but not one 400 px out');
}

// ---- crew posts and aim: the two priority tables each defence is listed in (no rule test reaches them)
//   POST_PRI: with too few hands, a defence is crewed before the works. TARGET_WEIGHT: a gun that picks its own mark prefers it
//   to a lesser room. Both default to "last" and "3" when an entry is missing, which is why each room is pinned by what it changes.
{
  /** Our hold with three workers, two free posts, and `type` beside two foundries that also want hands. */
  const posted = (type, foundries) => {
    const M = B.createMatch({ seed: 9, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    B.grantTech(F, 'all');
    Object.assign(F.byId.get(F.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, crystal: 80 });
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
    const s = B.ROOMS[type];
    const room = type === 'shieldproj' ? B.addRoom(F, type, 10, F.gal0) : B.addRoom(F, type, F.landEdge - s.w, SKY - s.h);
    const works = foundries ? [B.addRoom(F, 'foundry', 13, F.gal0), B.addRoom(F, 'foundry', 13, F.gal0 + 1)] : [];
    for (const r of [room, ...works]) {
      check(r, `setup: could not place the ${type} or a foundry`);
      r.build = 0;
      r.built = true;
    }
    while (F.crew.length > 2) F.crew.pop();
    run(M, 25);
    const at = (r) => F.crew.filter((c) => c.post === r.id).length;
    return { own: at(room), works: works.reduce((n, r) => n + at(r), 0) };
  };
  for (const type of ['shieldproj', 'heavyflak', 'pointdef']) {
    const alone = posted(type, false);
    check(alone.own === B.ROOMS[type].crew, `setup: a ${type} on its own should be fully crewed (${alone.own} of ${B.ROOMS[type].crew})`);
    const crowded = posted(type, true);
    check(crowded.own === B.ROOMS[type].crew, `with two foundries wanting the same hands a ${type} should be crewed first (${crowded.own} of ${B.ROOMS[type].crew})`);
    check(crowded.works < 2, `and the works should be the ones short (${crowded.works} of 2 posts filled)`);
  }

  /** A Fire Mortar of ours picks its own mark among the foe's exposed rooms; the foe has only these, plus its buried core. */
  const aimed = (foeRooms) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    const A = M.sides[1];
    B.grantTech(F, 'all');
    foeRooms.forEach(([type, where], i) => {
      const s = B.ROOMS[type];
      const r = where === 'top' ? B.addRoom(A, type, A.landEdge - s.w - i * 2, SKY - s.h) : B.addRoom(A, type, A.face[A.gal0 - SKY] - s.w, A.gal0);
      check(r, `setup: could not place a ${type} on the foe`);
      r.build = 0;
      r.built = true;
    });
    const mortar = B.addRoom(F, 'incendiary', F.landEdge - 1, SKY - 1);
    mortar.build = 0;
    mortar.built = true;
    B.resolveTarget(M, F, mortar);
    const o = A.rooms.find((r) => r.id === mortar.seekTgt);
    return o ? o.type : null;
  };
  check(aimed([['flak', 'top']]) === 'flak', 'setup: the mortar should pick the only exposed room');
  check(aimed([['shieldproj', 'face']]) === 'shieldproj', 'setup: a projector at the cliff face is an exposed room');
  check(aimed([['grapple', 'top'], ['pointdef', 'top']]) === 'pointdef', 'an unmarked gun should prefer a Point Defence to a Grapple Arm');
  check(aimed([['flak', 'top'], ['heavyflak', 'top']]) === 'heavyflak', 'and a Heavy Flak to a Flak Point');
  check(aimed([['flak', 'top'], ['shieldproj', 'face']]) === 'shieldproj', 'and a Shield Projector to a Flak Point');
}

// ---- the AI builds them against what it faces (the whole of aiThreat, not just the picker)
//   The AI starts with three guns and two flak points. `M.warAt` is held at "now" so its target gun count stays at the floor;
//   otherwise it spends the half hour on guns and never reaches this rule. Its stores are topped up so it is never waiting for alloy.
{
  const hold = (seed, foeTypes, tweak) => {
    const M = B.createMatch({ seed, diff: 'normal', ai: [1], ceasefire: 0 });
    const H = M.sides[0];
    const S = M.sides[1];
    B.grantTech(S, 'all');
    if (tweak) tweak(S);
    const core = S.byId.get(S.coreId);
    const put = (side, type, slot) => {
      const s = B.ROOMS[type];
      const r = B.addRoom(side, type, side.landEdge - s.w - slot * 2, SKY - s.h);
      check(r, `setup: could not place a ${type}`);
      r.build = 0;
      r.built = true;
    };
    foeTypes.forEach((type, i) => put(H, type, i));
    for (let i = 0; i < 3; i++) put(S, 'autocannon', i);
    put(S, 'flak', 3);
    put(S, 'flak', 4);
    for (let n = 0; n < 30 * 60 * 30; n++) {
      M.warAt = M.time;
      B.step(M, 1 / 30);
      M.events.length = 0;
      if (n % 30 === 0) Object.assign(core.inv, { alloy: 2000, crystal: Math.max(core.inv.crystal || 0, 30), food: 600, water: 600, shells: 600 });
    }
    const c = {};
    for (const r of S.rooms) c[r.type] = (c[r.type] || 0) + 1;
    return c;
  };
  for (const seed of [7, 3]) {
    const air = hold(seed, ['missile', 'emp']);
    check((air.pointdef || 0) >= 1, `facing a rocket gun and a pulse gun the AI should build point defence (seed ${seed}: ${air.pointdef || 0})`);
    const one = hold(seed, ['missile']);
    check(!one.pointdef, `facing one rocket gun it should not (seed ${seed}: ${one.pointdef || 0})`);
    check(!air.heavyflak, 'and no heavy flak against rockets');
    check(!air.reactiveplate && !air.shieldproj, 'the AI armours rock, not plates or fields: the standard AI should never build a reactive plate or a projector');
  }
  const noTech = hold(7, ['missile', 'emp'], (S) => { delete S.tech.pointguns; });
  check(!noTech.pointdef, `without Point Guns researched the AI should not build point defence (${noTech.pointdef || 0})`);
  const big = hold(12, ['howitzer', 'mortar', 'buster']); // few holds find a slot for one in half an hour: this one does
  check((big.heavyflak || 0) >= 1, `facing a battery of three heavy guns the AI should build heavy flak (${big.heavyflak || 0})`);
  check(!big.pointdef, 'and no point defence against shells');
  check(!big.reactiveplate && !big.shieldproj, 'and no reactive plate or projector either');
}
console.log('[brinkhold-defences] ok');
