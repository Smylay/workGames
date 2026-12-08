// Brinkhold's defences: Heavy Flak and Point Defence (flak with its own reach, volley, odds and what it can hit), and the AI's counters.
//   Heavy Flak: a longer reach, two shots a volley, better odds on every kind of round, and it shoots blimps (so the AI's raid count sees it).
//   Point Defence: a short, fast gun that swats missiles, pulse rounds, fire shells, cluster rounds and their bomblets, and nothing heavier.
//   Reactive Plate: no single hit takes more than its cap, armour first, whatever the round; fire and arc chains ignore the layer.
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
const NEW = { heavyflak: 'flakbatteries', pointdef: 'pointguns', reactiveplate: 'reactivearmour' };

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

// ---- the AI's raid count and its counters
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const S = M.sides[1];
  B.addRoom(S, 'heavyflak', S.face[0] - 2, B.SKY);
  B.addRoom(S, 'pointdef', S.face[4] - 1, B.SKY + 4);
  B.addRoom(S, 'flak', S.face[6] - 1, B.SKY + 6);
  for (const r of S.rooms) r.build = 0, r.built = true;
  check(B.blimpFlak(S) === 2, `heavy flak and flak count against a blimp raid, point defence does not (${B.blimpFlak(S)})`);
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
    check(!air.reactiveplate, 'the AI armours rock, not plates: it should never build a reactive plate (player only)');
  }
  const noTech = hold(7, ['missile', 'emp'], (S) => { delete S.tech.pointguns; });
  check(!noTech.pointdef, `without Point Guns researched the AI should not build point defence (${noTech.pointdef || 0})`);
  const big = hold(7, ['howitzer', 'mortar', 'buster']);
  check((big.heavyflak || 0) >= 1, `facing a battery of three heavy guns the AI should build heavy flak (${big.heavyflak || 0})`);
  check(!big.pointdef, 'and no point defence against shells');
  check(!big.reactiveplate, 'and no reactive plate either');
}
console.log('[brinkhold-defences] ok');
