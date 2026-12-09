// Brinkhold's second set of defences, headless in Node: the Decoy Beacon, the Sentry Gun and the Anti-Dig Mesh.
//   Decoy Beacon: guns that pick their own mark (auto-aim and the seekers) prefer it to any gun; the pull fades by 4 for every
//     beacon its owner has lost, down to an ordinary room's; a raider inside the hold does not climb to it; saved with the stats.
//   Sentry Gun: shoots the nearest raider it can WALK to within range (not through rock), once every 0.5 s for 8, with no crew;
//     stopped, switched off or unpowered it is quiet; the AI builds one after a raid and counts them as defenders.
//   Anti-Dig Mesh: a raider digging within 3 cells of a built, switched-on mesh does 30%; the AI's choice of landing column sees
//     the same slowdown; nothing else (crew, shells) is slowed; meshes do not stack.
// Each has a check that fails with its rule taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-defences2] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
const NEW = { beacon: 'decoys', sentry: 'sentries', mesh: 'antidig' };

/** Step the match for `secs`; `on(M)` runs after every step. */
function run(M, secs, on) {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) on(M);
    M.events.length = 0;
  }
}
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};

// ---- the three nodes: gating, legacy, and what the AI does with them
{
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  for (const [type, node] of Object.entries(NEW)) {
    const F = M.sides[0];
    check(!B.unlocked(F, type), `${type} should be locked at the start`);
    check(B.TECH[node].legacy === 4, `${node} should be legacy 4, so an old save never gets it free`);
    check(B.TECH[node].unlocks.includes(type) && B.TECH[node].branch === 'defence', `${node} should unlock the ${type} on the defence branch`);
  }
  check(B.TECH.decoys.needs.join() === 'flaktech', 'Decoy Beacons hang off Flak');
  check(B.TECH.sentries.needs.includes('drill') && B.TECH.sentries.needs.includes('bulkheads'), 'Sentry Guns need the Drill Yard and Bulkheads');
  check(B.TECH.antidig.needs.join() === 'bulkheads', 'the Anti-Dig Mesh hangs off Bulkheads');
  const F = B.createMatch({ seed: 3, diff: 'normal', ai: [] }).sides[0];
  B.grantTech(F, ['antidig']);
  check(B.unlocked(F, 'mesh'), 'the mesh should open with its node');
  // the AI: it researches the node of a room it builds (sentries), and not those of rooms it never builds
  check(B.AI_TECH.includes('sentries') && B.AI_TECH.indexOf('sentries') > B.AI_TECH.indexOf('arcs'), 'the AI should research Sentry Guns, after the aiming and flak nodes, so its rule can fire in a real match');
  check(!B.AI_TECH.includes('decoys') && !B.AI_TECH.includes('antidig'), 'but not Decoy Beacons or the Anti-Dig Mesh: it never builds them (player-only)');
  check(!Object.values(B.TECH).some((t) => (t.needs || []).some((n) => n === 'decoys' || n === 'antidig' || n === 'sentries')), 'nothing hangs off the three new nodes, so the AI loses no descendant by skipping two');
  const named = new Set([...B.AI_SCRIPT.map((e) => e[0]), ...B.AI_LATE]);
  check(!named.has('beacon') && !named.has('mesh'), 'the AI build lists should not name a beacon or a mesh');
  // palette: all three are defence rooms and in the palette order
  for (const type of Object.keys(NEW)) check(B.ROOMS[type].cat === 'defence' && B.ORDER.includes(type), `${type} should be a defence room in the palette`);
}

// ---- a hold with a hall and a ladder to the clifftop, no AI and no ceasefire: ours is side 0, theirs side 1
function hold(seed, noLadder) {
  const M = B.createMatch({ seed: seed || 3, diff: 'normal', ai: [], ceasefire: 0 });
  const F = M.sides[0];
  const A = M.sides[1];
  for (const S of M.sides) {
    B.grantTech(S, 'all');
    Object.assign(S.byId.get(S.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, missiles: 40, crystal: 80 });
  }
  const g = F.gal0;
  // the hall, carved west as the blimp tests do (two rows, beams at columns 3 and 8), and a ladder up to the clifftop
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  const cc = F.shaft + 1;
  if (!noLadder) {
    for (let r = SKY; r <= g; r++) {
      F.kind[idx(cc, r)] = B.OPEN;
      F.rockHp[idx(cc, r)] = 0;
      F.fix[idx(cc, r)] = B.LADDER;
      F.fixHp[idx(cc, r)] = B.FIX.ladder.hp;
    }
  }
  F.ver++;
  F.structDirty = true;
  F.walkDirty = true;
  F.crew = [];
  run(M, 2, () => (F.crew = []));
  return { M, F, A, g };
}
/** Keep a raider where it is: it stays aimed at the room it stands at. */
const pin = (rd, room) => {
  rd.think = 99;
  rd.target = { k: 'room', id: room.id };
};

// ---- Decoy Beacon: what an unmarked gun aims at
{
  /** Their rooms on the clifftop (left to right), then which room an unmarked gun of ours picks: an own-pick Fire Mortar, and an auto-aiming autocannon. */
  const picks = (types, tweak) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 0 });
    const F = M.sides[0];
    const A = M.sides[1];
    B.grantTech(F, 'all');
    types.forEach((type, i) => {
      const s = B.ROOMS[type];
      const r = B.addRoom(A, type, A.landEdge - s.w - i * 2, SKY - s.h);
      check(r, `setup: could not place a ${type} on the foe`);
      built(r);
    });
    if (tweak) tweak(A);
    const mortar = built(B.addRoom(F, 'incendiary', F.landEdge - 1, SKY - 1));
    B.resolveTarget(M, F, mortar);
    const seek = A.rooms.find((r) => r.id === mortar.seekTgt);
    const cannon = built(B.addRoom(F, 'autocannon', F.landEdge - 3, SKY - 1));
    B.resolveTarget(M, F, cannon);
    const auto = A.byId.get(F.autoTgt);
    return { seek: seek && seek.type, auto: auto && auto.type };
  };
  const both = picks(['railgun', 'beacon']);
  check(both.seek === 'beacon', `a gun that picks its own mark should prefer a beacon to a rail gun (picked ${both.seek})`);
  check(both.auto === 'beacon', `and so should an auto-aiming gun (picked ${both.auto})`);
  const faded = picks(['railgun', 'beacon'], (A) => (A.stats.beaconsLost = 1));
  check(faded.seek === 'railgun' && faded.auto === 'railgun', `one beacon lost should cut its pull below a rail gun's (${faded.seek}, ${faded.auto})`);
  const none = picks(['flak', 'beacon'], (A) => (A.stats.beaconsLost = 3));
  check(none.seek === 'flak' && none.auto === 'flak', `three lost should leave it no pull over a flak point (${none.seek}, ${none.auto})`);
  // the pull itself
  const A = B.createMatch({ seed: 7, diff: 'normal', ai: [] }).sides[1];
  const bc = { type: 'beacon' };
  const w = (n) => ((A.stats.beaconsLost = n), B.targetWeight(A, bc, 3));
  check(w(0) === 16 && w(1) === 12 && w(2) === 8 && w(3) === 4, `a beacon pulls 16, less 4 for each one lost (${[0, 1, 2, 3].map(w).join(', ')})`);
  check(w(4) === 3 && w(5) === 3 && w(9) === 3, `and no less than an ordinary room's 3 (${w(4)}, ${w(5)}, ${w(9)})`);
  check(B.targetWeight(A, { type: 'railgun' }, 3) === 15 && B.targetWeight(A, { type: 'depot' }, 4) === 4, 'other rooms keep their table weight or the default');

  // a beacon lost to fire counts against its owner; one pulled down by its owner does not
  {
    const { M, A } = hold(5);
    const s = B.ROOMS.beacon;
    const one = built(B.addRoom(A, 'beacon', A.landEdge - 1, SKY - s.h));
    const two = built(B.addRoom(A, 'beacon', A.landEdge - 3, SKY - s.h));
    B.hitCell(M, M.sides[0], A, one.c, one.r, 999, 1);
    check(!A.byId.has(one.id), 'setup: a heavy hit should destroy a beacon');
    check(A.stats.beaconsLost === 1, `a beacon shot down should count (${A.stats.beaconsLost})`);
    B.demolish(M, A, two);
    check(A.stats.beaconsLost === 1, `but one its owner pulls down should not (${A.stats.beaconsLost})`);
    const copy = B.restore(B.serialise(M));
    check(copy.sides[1].stats.beaconsLost === 1, 'the count should survive a save');
    check(B.targetWeight(copy.sides[1], { type: 'beacon' }, 3) === 12, 'and so should the fade');
  }

  // a raider already in the hold goes for rooms it can reach, not a bait mast up on the clifftop
  {
    const { M, F, g } = hold(5);
    const depot = built(B.addRoom(F, 'depot', 2, g + 1)); // far from the core, which a raider nearby would otherwise prefer
    const bc2 = built(B.addRoom(F, 'beacon', F.landEdge - 1, SKY - 1));
    run(M, 1, () => (F.crew = []));
    check(bc2.stands && bc2.stands.length, 'setup: the clifftop beacon should be somewhere a raider could walk to');
    const rd = B.spawnRaider(M, F, 1, idx(1, g + 1));
    check(rd, 'setup: a raider should spawn in the hall');
    const t = B.raiderTarget(F, rd);
    check(t && t.k === 'room' && t.id === depot.id, `a raider should go for the depot in the hall, not the beacon (${JSON.stringify(t)})`);
  }
  {
    // the same with the beacon right beside the raider, where its 16 would beat a depot a few steps further on
    const { M, F, g } = hold(5);
    const near = built(B.addRoom(F, 'beacon', 3, g + 1));
    const depot = built(B.addRoom(F, 'depot', 6, g + 1));
    run(M, 1, () => (F.crew = []));
    check(near.stands && near.stands.length, 'setup: a beacon in the hall should have somewhere to stand');
    const rd = B.spawnRaider(M, F, 1, idx(2, g + 1));
    const t = B.raiderTarget(F, rd);
    check(t && t.k === 'room' && t.id === depot.id, `a raider should pass a beacon at its elbow for a depot (${JSON.stringify(t)})`);
  }
}

// ---- Sentry Gun
{
  /** A sentry at (9, g+1), a raider at column `at` held on a depot there; `secs` of play. Returns what happened. */
  const fight = (opts) => {
    const { M, F, g } = hold(opts.seed || 3);
    const s = built(B.addRoom(F, 'sentry', 9, g + 1));
    if (opts.tweak) opts.tweak(s, F, M);
    const depotAt = opts.depotAt == null ? 12 : opts.depotAt;
    const depot = built(B.addRoom(F, 'depot', depotAt, g + 1));
    run(M, 1, () => (F.crew = []));
    const rd = B.spawnRaider(M, F, 1, opts.cell == null ? idx(depotAt + 1, g + 1) : opts.cell);
    check(rd, `setup: a raider should spawn (${opts.name})`);
    if (opts.mode) rd.mode = opts.mode;
    let shots = 0;
    let killedAt = null;
    let zombie = false; // a raider at 0 hp still on the books after a step
    const t0 = M.time;
    run(M, opts.secs || 8, (m) => {
      F.crew = [];
      for (const e of m.events) if (e.t === 'sentry') shots++;
      if (!F.raid.includes(rd) && killedAt == null) killedAt = m.time - t0;
      if (F.raid.includes(rd) && rd.hp <= 0) zombie = true;
      if (F.raid.includes(rd)) {
        if (opts.mode === 'dig') rd.cool = 1e6;
        else pin(rd, depot);
      }
    });
    return { M, F, s, rd, shots, alive: F.raid.includes(rd), hp: rd.hp, killedAt, zombie };
  };
  const near = fight({ name: 'near', secs: 8 });
  check(near.shots >= 12 && !near.alive, `a sentry should kill a raider in reach within the eight seconds (${near.shots} shots, alive ${near.alive})`);
  const brief = fight({ name: 'brief', secs: 3 });
  check(brief.alive && brief.hp > 100 - 8 * (brief.shots + 1) - 1 && brief.hp <= 100 - 8 * brief.shots + 1 && brief.shots >= 5 && brief.shots <= 7, `each shot should do 8, two a second (${brief.shots} shots, ${brief.hp} hp left)`);
  check(!near.zombie, 'the shot that kills a raider should remove it in the same step, not leave it fighting a tick');
  check(near.M.sides[1].stats.raidersLost === 1, `and count it once (${near.M.sides[1].stats.raidersLost})`);
  const unbuilt = fight({ name: 'unbuilt', secs: 4, tweak: (s) => ((s.built = false), (s.build = 8)) });
  check(unbuilt.shots === 0, `a sentry still being built should not fire (${unbuilt.shots})`);
  check(Number.isFinite(unbuilt.s.timer), `and its cooldown should stay a number while it waits (${unbuilt.s.timer})`);

  // reach is by walking, not through the rock
  const far = fight({ name: 'far', depotAt: 1, secs: 6 });
  check(far.alive && far.shots === 0 && far.hp === 100, `a raider more than six steps along the hall should be left alone (${far.shots} shots)`);
  const above = fight({ name: 'clifftop', cell: idx(11, SKY - 1), secs: 2 });
  check(above.shots === 0 && above.alive, `a raider on the clifftop is five cells off through rock but ten steps along the ladder: it should not be shot (${above.shots})`);
  // a raider still digging in is not one it can reach
  const digging = fight({ name: 'digging', mode: 'dig', secs: 6 });
  check(digging.shots === 0 && digging.alive, `a raider in dig mode should not be shot, even in the hall (${digging.shots})`);

  // it runs on `eff`: stopped, switched off, unpowered
  const stopped = fight({ name: 'stopped', secs: 6, tweak: (s) => (s.stun = 30) });
  check(stopped.shots === 0, `a stopped sentry should hold its fire (${stopped.shots})`);
  const off = fight({ name: 'off', secs: 6, tweak: (s) => (s.enabled = false) });
  check(off.shots === 0, `a switched-off sentry should hold its fire (${off.shots})`);
  const dark = fight({
    name: 'unpowered',
    secs: 6,
    tweak: (s, F) => {
      F.byId.get(F.coreId).enabled = false; // the core's own supply is the hold's only power
    },
  });
  check(dark.shots <= 1, `a sentry with no power should all but stop (${dark.shots})`);

  // short of power it fires at the power it has: four more sentries (stand-less, on the hall's top row) take the hold to 15 against 8
  const full = fight({ name: 'full power', secs: 16 });
  const weak = fight({
    name: 'short of power',
    secs: 16,
    tweak: (s, F, M) => {
      for (const c of [0, 2, 4, 6]) built(B.addRoom(F, 'sentry', c, F.gal0));
    },
  });
  check(full.killedAt != null && weak.killedAt != null, `setup: both should kill the raider inside sixteen seconds (${full.killedAt}, ${weak.killedAt})`);
  check(weak.killedAt > full.killedAt * 1.5, `a sentry at about half power should take about twice as long (${full.killedAt && full.killedAt.toFixed(1)} s against ${weak.killedAt && weak.killedAt.toFixed(1)} s)`);

  // which raider, what a shot looks like
  {
    const setup = () => {
      const h = hold(3);
      const s = built(B.addRoom(h.F, 'sentry', 9, h.g + 1));
      run(h.M, 1, () => (h.F.crew = []));
      return { ...h, s };
    };
    const hits = (...rds) => rds.map((r) => 100 - r.hp).join(', ');
    {
      const { M, F, g } = setup();
      const near = B.spawnRaider(M, F, 1, idx(13, g + 1));
      const far = B.spawnRaider(M, F, 1, idx(15, g + 1));
      B.step(M, 1 / 30);
      check(near.hp === 92 && far.hp === 100, `it should shoot the nearer of two raiders (damage ${hits(near, far)})`);
      const ev = M.events.filter((e) => e.t === 'sentry');
      check(ev.length === 1 && ev[0].side === 0 && ev[0].x1 === 10 && ev[0].y1 === 10.5, `the shot should leave the middle of the gun (${JSON.stringify(ev)})`);
      check(Math.abs(ev[0].x2 - near.x) < 1e-9 && Math.abs(ev[0].y2 - (near.y - 0.5)) < 1e-9, 'and land on the raider, at body height');
    }
    {
      // the cooldown runs with nobody about: a shot, the raider gone, a quiet second, and the next raider is shot on arrival
      const { M, F, g } = setup();
      const first = B.spawnRaider(M, F, 1, idx(13, g + 1));
      B.step(M, 1 / 30);
      check(first.hp === 92, 'setup: the first raider should be shot');
      F.raid.length = 0;
      run(M, 1, () => (F.crew = []));
      const next = B.spawnRaider(M, F, 1, idx(13, g + 1));
      B.step(M, 1 / 30);
      check(next.hp === 92, `a sentry whose cooldown ran out while nobody was there should fire at once (${next.hp})`);
    }
    {
      const { M, F, g } = setup();
      const a = B.spawnRaider(M, F, 1, idx(13, g + 1));
      const b = B.spawnRaider(M, F, 1, idx(13, g + 1));
      b.hp = 60;
      B.step(M, 1 / 30);
      check(a.hp === 100 && b.hp === 52, `at equal reach it should finish the weaker raider (${a.hp}, ${b.hp})`);
    }
    {
      const { M, F, g } = setup();
      const a = B.spawnRaider(M, F, 1, idx(13, g + 1));
      const b = B.spawnRaider(M, F, 1, idx(13, g + 1));
      B.step(M, 1 / 30);
      check(a.id < b.id && a.hp === 92 && b.hp === 100, `and with nothing between them the older one (${a.hp}, ${b.hp})`);
    }
  }

  // it counts as a defender for the AI
  const M = B.createMatch({ seed: 3, diff: 'normal', ai: [] });
  const F = M.sides[0];
  const s1 = built(B.addRoom(F, 'sentry', 9, F.gal0 + 1));
  const s2 = built(B.addRoom(F, 'sentry', 11, F.gal0 + 1));
  check(B.sentryCount(F) === 2, `two built sentries should count (${B.sentryCount(F)})`);
  s2.enabled = false;
  check(B.sentryCount(F) === 1, 'a switched-off one should not');
  s2.enabled = true;
  s1.built = false;
  check(B.sentryCount(F) === 1, 'nor one still being built');
}

// ---- Anti-Dig Mesh
{
  const meshAt = (F, c, r, opts) => {
    const m = built(B.addRoom(F, 'mesh', c, r));
    if (opts && opts.off) m.enabled = false;
    return m;
  };
  // the multiplier: zone edges, switched off, unbuilt, no stacking
  {
    const { F, g } = hold(3);
    const cell = (c, r) => idx(c, r);
    check(B.digMul(F, cell(10, 8)) === 1, 'with no mesh a raider digs at full speed');
    const m = meshAt(F, 10, g + 1);
    check(B.digMul(F, cell(10, 7)) === 0.3, `three cells above the mesh a raider should dig at 30% (${B.digMul(F, cell(10, 7))})`);
    check(B.digMul(F, cell(10, 6)) === 1, 'four cells above it, full speed');
    check(B.digMul(F, cell(14, 8)) === 0.3 && B.digMul(F, cell(15, 8)) === 1, 'three cells past its east edge is in, four is out (the room is columns 10 and 11)');
    check(B.digMul(F, cell(7, 9)) === 0.3 && B.digMul(F, cell(6, 9)) === 1, 'and the same past its west edge');
    check(B.digMul(F, cell(10, g + 4)) === 0.3 && B.digMul(F, cell(10, g + 5)) === 1, 'and below it: three rows is in, four is out');
    const m2 = meshAt(F, 12, g + 1);
    check(B.digMul(F, cell(11, 8)) === 0.3, `two meshes should not stack (${B.digMul(F, cell(11, 8))})`);
    m.enabled = false;
    m2.enabled = false;
    check(B.digMul(F, cell(11, 8)) === 1, 'a switched-off mesh does nothing');
    m.enabled = true;
    m.built = false;
    check(B.digMul(F, cell(11, 8)) === 1, 'nor one still being built');
  }

  // the dig itself: the same column, with and without
  {
    const dig = (withMesh) => {
      const { M, F, g } = hold(3);
      if (withMesh) meshAt(F, 10, g + 1);
      const rd = B.spawnRaider(M, F, 1, idx(11, SKY - 1));
      check(rd, 'setup: a raider should spawn on the clifftop');
      rd.mode = 'dig';
      let t = 0;
      for (; t < 300 && rd.mode === 'dig' && F.raid.includes(rd); t += 1 / 30) {
        B.step(M, 1 / 30);
        M.events.length = 0;
        F.crew = [];
      }
      return t;
    };
    const plain = dig(false);
    const meshed = dig(true);
    check(plain > 12 && plain < 26, `setup: a lone digger takes about 19 s over three cells (${plain.toFixed(1)})`);
    check(meshed > plain * 2 && meshed < plain * 3.6, `the same dig under a mesh should take two to three and a half times as long (${plain.toFixed(1)} s, ${meshed.toFixed(1)} s)`);
  }

  // only a raider's dig: shells and crew do full damage in the zone
  {
    const dmgAt = (withMesh) => {
      const { M, F, A, g } = hold(3);
      if (withMesh) meshAt(F, 10, g + 1);
      const i = idx(11, 8);
      const before = F.rockHp[i];
      B.damageCell(M, A, F, 11, 8, 10, 1);
      return before - F.rockHp[i];
    };
    const a = dmgAt(false);
    const b = dmgAt(true);
    check(a > 0 && Math.abs(a - b) < 1e-9, `a shell on the rock in the zone should do the same damage with or without a mesh (${a} against ${b})`);
  }

  // the AI's choice of where to land sees the slowdown: it picks another column
  {
    const { F, g } = hold(3, true);
    const plain = B.raidSite(F);
    check(plain && plain.c >= 11 && plain.cost > 10, `setup: the best landing column should be on the east side of the hall, over rock to dig (${JSON.stringify(plain)})`);
    meshAt(F, plain.c - 2, g + 1);
    const meshed = B.raidSite(F);
    check(meshed && meshed.c !== plain.c, `a mesh over the best column should send the raid to another (${JSON.stringify(plain)} then ${JSON.stringify(meshed)}; mesh at ${plain.c - 2},${g + 1}, mul ${B.digMul(F, idx(plain.c, SKY + 1))}/${B.digMul(F, idx(plain.c, SKY + 2))})`);
    check(B.digMul(F, idx(meshed.c, SKY + 2)) === 1, 'and the new column should be one the mesh does not reach');
    check(meshed.cost <= plain.cost * 1.5 + 1e-9 || meshed.c !== plain.c, 'at a price in dig time or distance');
  }

  // raiders: a sentry that is shooting them draws them over a depot nearer than it; a mesh under their feet does not draw them from a depot as near
  //   (far from the core, which a raider nearby would prefer to anything)
  {
    const target = (build) => {
      const { M, F, g } = hold(3);
      const rooms = build(F, g);
      run(M, 1, () => (F.crew = []));
      const rd = B.spawnRaider(M, F, 1, idx(1, g + 1));
      check(rd, 'setup: a raider should spawn at the west end of the hall');
      return { t: B.raiderTarget(F, rd), rooms };
    };
    const a = target((F, g) => ({ depot: built(B.addRoom(F, 'depot', 1, g + 1)), sentry: built(B.addRoom(F, 'sentry', 4, g + 1)) }));
    check(a.t && a.t.k === 'room' && a.t.id === a.rooms.sentry.id, `a raider should make for a sentry three steps off over a depot at its feet (${JSON.stringify(a.t)})`);
    const b = target((F, g) => ({ mesh: built(B.addRoom(F, 'mesh', 1, g + 1)), depot: built(B.addRoom(F, 'depot', 4, g + 1)) }));
    check(b.t && b.t.k === 'room' && b.t.id === b.rooms.depot.id, `but should pass a mesh at its feet for a depot three steps off (${JSON.stringify(b.t)})`);
  }
}

// ---- the AI: sentries after a raid, and as defenders when it weighs a raid of its own
{
  const built5 = (seed, raided, mins, tweak) => {
    const M = B.createMatch({ seed, diff: 'normal', ai: [1], ceasefire: 0 });
    const F = M.sides[1];
    B.grantTech(F, 'all');
    if (tweak) tweak(F);
    F.stats.raided = raided;
    const core = F.byId.get(F.coreId);
    for (let n = 0; n < 30 * 60 * mins; n++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
      if (n % 30 === 0) Object.assign(core.inv, { alloy: 2000, crystal: Math.max(core.inv.crystal || 0, 30), food: 600, water: 600, shells: 600 });
    }
    return F.rooms.filter((r) => r.type === 'sentry').length + F.plans.filter((p) => p.type === 'sentry').length;
  };
  for (const seed of [7, 3]) {
    check(built5(seed, 0, 5) === 0, `an AI that has not been raided should not build a sentry (seed ${seed})`);
    check(built5(seed, 1, 5) === 1, `after one raid it should build one (seed ${seed})`);
    check(built5(seed, 2, 5) === 2, `after two, two (seed ${seed})`);
    check(built5(seed, 5, 5) === 2, `and never more than two (seed ${seed})`);
  }
  check(built5(7, 1, 5, (F) => delete F.tech.sentries) === 0, 'it should not build one before it has researched Sentry Guns');
  // ...and its rule must step aside rather than ask for what it cannot build: walk the whole want list
  {
    const wants = (tech, raided) => {
      const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1], ceasefire: 0 });
      const F = M.sides[1];
      B.grantTech(F, 'all');
      if (!tech) delete F.tech.sentries;
      F.stats.raided = raided;
      const not = new Set();
      const out = [];
      for (let k = 0; k < 40; k++) {
        const w = B.aiWant(M, F, not);
        if (!w) break;
        out.push(w);
        not.add(w);
      }
      return out;
    };
    check(wants(true, 2).includes('sentry'), `setup: an AI with the tech and two raids behind it should want a sentry (${wants(true, 2).join()})`);
    check(!wants(false, 2).includes('sentry'), `an AI without the tech should never want one (${wants(false, 2).join()})`);
    check(!wants(true, 0).includes('sentry'), 'and one that has not been raided should not either');
  }

  // raids: a hold with as many sentries as it has soldiers' worth is not worth a blimp
  const idxs = (c, r) => r * B.GW + c;
  const raids = (sentries) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [0], ceasefire: 0 });
    for (const side of [0, 1]) {
      const F = M.sides[side];
      const core = F.byId.get(F.coreId);
      core.inv = { water: 400, food: 400, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 30 };
      B.grantTech(F, 'all');
      while (F.crew.length < 20) B.addCrew(F, core.c, core.r + 1);
      const g = F.gal0;
      for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idxs(c, r)] = B.OPEN;
      for (const c of [3, 8]) {
        for (let r = g; r <= g + 1; r++) {
          F.fix[idxs(c, r)] = B.BEAM;
          F.fixHp[idxs(c, r)] = B.FIX.beam.hp;
        }
      }
      F.ver++;
      F.structDirty = true;
      F.walkDirty = true;
    }
    run(M, 2);
    const A = M.sides[0];
    const D = M.sides[1];
    B.addRoom(A, 'barracks', 0, A.gal0);
    B.addRoom(D, 'barracks', 0, D.gal0);
    run(M, 2);
    for (const cr of A.crew.slice(0, 4)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    const spots = [[4, D.gal0], [6, D.gal0], [9, D.gal0], [4, D.gal0 + 1]];
    for (let k = 0; k < sentries; k++) built(B.addRoom(D, 'sentry', spots[k][0], spots[k][1]));
    run(M, 20);
    let up = 0;
    const core = A.byId.get(A.coreId);
    for (let k = 0; k < 60; k++) {
      run(M, 5, (m) => {
        for (const e of m.events) if (e.t === 'blimpUp' && e.side === 0) up++;
      });
      core.inv.alloy = Math.max(core.inv.alloy, 400);
    }
    return up;
  };
  check(raids(0) >= 1, 'the AI should raid a hold with no soldiers and no sentries');
  check(raids(3) >= 1, 'three sentries are not yet enough to put it off a raid of two');
  check(raids(4) === 0, 'four sentries should count as defenders, as four soldiers would, and put it off');
}

console.log('[brinkhold-defences2] ok');
