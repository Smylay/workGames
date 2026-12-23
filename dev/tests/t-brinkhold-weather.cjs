// Brinkhold's weather, headless in Node (sim.js, `weather: true`).
//   The opening ceasefire gets a cause (M.wx.open) and nothing else changes in it.
//   Lulls: from WX.FROM into the war a roll every WX.CHECK, far likelier and longer while either side is far behind. WX.WARN of
//   warning (blimps turn home, no raids), then both sides' guns and flak are silent, grapples reel in, gun crews leave their
//   posts and repairs cost no alloy. Gale: scrap after. Ion: sentries and shields down. Fog: condensers make triple.
//   Boons between lulls: rich seam (mines double), dew rain (water in, condensers double), relief column (crew to the side short).
// Each rule has a check that fails with it taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;
const WX = B.WX;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-weather] FAIL: ${msg}`);
    process.exit(1);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const idx = (c, r) => r * B.GW + c;
const SKY = B.SKY;
/** Step at 1/30 s for `secs`; `on(e, M)` sees every event. */
function run(M, secs, on) {
  for (let t = 0; t < secs - 1e-9; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) for (const e of M.events) on(e, M);
    M.events.length = 0;
  }
}
/** Step at 0.05 s, the AI-against-AI pace runs' step, to `min` minutes. */
function playTo(M, min, on) {
  while (!M.over && M.time < min * 60) {
    B.step(M, 0.05);
    if (on) for (const e of M.events) on(e, M);
    M.events.length = 0;
  }
}
const clone = (M) => B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};
const sidesJson = (M) => JSON.stringify(B.serialise(M).sides);
/** A plain hold: no AI, the hall carved west and a ladder up, everything researched. */
function hall(seed) {
  const M = B.createMatch({ seed: seed || 3, diff: 'normal', ai: [], ceasefire: 0, weather: true });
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
  return { M, F, g, core: F.byId.get(F.coreId) };
}

// ---- off unless asked for; on, the opening has a cause and is otherwise the same to the byte
{
  const off = B.createMatch({ seed: 4, diff: 'normal', ai: [0, 1], events: true });
  check(off.wx === null && !('wx' in B.serialise(off)), 'a match made without `weather` has none, and its save carries none');
  const on = B.createMatch({ seed: 4, diff: 'normal', ai: [0, 1], events: true, weather: true });
  check(on.wx && WX.KINDS.includes(on.wx.open) && on.wx.phase === '', `a match with weather has an opening cause (${on.wx && on.wx.open})`);
  check(near(on.wx.check, on.warAt + WX.FROM, 1e-6), 'the first roll for a lull comes WX.FROM into the war');
  check(on.wx.boonAt >= on.warAt + WX.BOON_FIRST[0] && on.wx.boonAt <= on.warAt + WX.BOON_FIRST[1], 'the first boon comes WX.BOON_FIRST into the war');
  const again = B.createMatch({ seed: 4, diff: 'normal', ai: [0, 1], events: true, weather: true });
  check(again.wx.open === on.wx.open && again.wx.boonAt === on.wx.boonAt, 'the same seed has the same weather');
  const kinds = new Set();
  for (let sd = 1; sd <= 24; sd++) kinds.add(B.createMatch({ seed: sd, diff: 'normal', ai: [1], weather: true }).wx.open);
  check(kinds.size === WX.KINDS.length, `every kind opens some siege (${[...kinds]})`);
  // The opening ceasefire plays out the same with and without weather.
  playTo(off, off.warAt / 60);
  playTo(on, on.warAt / 60);
  check(sidesJson(off) === sidesJson(on), 'both holds are the same to the byte when the opening ceasefire ends, with weather or without');
}

// ---- lulls: likelier and longer while a side is far behind; never in the first WX.FROM of the war
{
  /** A bare match with its war at 0, played for `mins` with side 0's core held at `coreFrac`. Returns the lulls' warnings. */
  const lulls = (seed, coreFrac, mins) => {
    const M = B.createMatch({ seed, diff: 'normal', ai: [], ceasefire: 0, weather: true });
    const core = M.sides[0].byId.get(M.sides[0].coreId);
    const out = [];
    for (let t = 0; t < mins * 60; t += 0.5) {
      core.hp = B.ROOMS.core.hp * coreFrac;
      B.step(M, 0.5);
      for (const e of M.events) if (e.t === 'lull' && e.phase === 'warn') out.push({ at: M.time, len: e.len, long: e.long, kind: e.kind });
      M.events.length = 0;
    }
    return out;
  };
  let even = [];
  let behind = [];
  let repeats = 0;
  for (let sd = 1; sd <= 8; sd++) {
    const e = lulls(sd, 1, 60);
    const b = lulls(sd, 0.5, 60);
    for (const l of [e, b]) for (let k = 1; k < l.length; k++) if (l[k].kind === l[k - 1].kind) repeats++;
    even = even.concat(e);
    behind = behind.concat(b);
  }
  check(repeats === 0, `no lull is the same kind as the one before it (${repeats} repeats)`);
  check(even.length > 0 && behind.length >= even.length * 1.6, `lulls should come far more often with a side far behind (${behind.length} against ${even.length} in 8 hours)`);
  check([...even, ...behind].every((l) => l.at >= WX.FROM - 1), 'no lull before WX.FROM into the war');
  check(even.every((l) => !l.long && l.len >= WX.LEN[0] && l.len <= WX.LEN[1]), `an even match's lulls are short (${even.map((l) => Math.round(l.len))})`);
  check(behind.every((l) => l.long && l.len >= WX.LEN_BEHIND[0] && l.len <= WX.LEN_BEHIND[1]), `a lull rolled with a side far behind is long (${behind.map((l) => Math.round(l.len))})`);
  const gaps = [];
  for (let sd = 1; sd <= 3; sd++) {
    const l = lulls(sd, 0.5, 60);
    for (let k = 1; k < l.length; k++) gaps.push(l[k].at - (l[k - 1].at + WX.WARN + l[k - 1].len));
  }
  check(gaps.length > 0 && gaps.every((g) => g >= WX.GAP - 1), `no lull within WX.GAP of the last (${gaps.map(Math.round)})`);
}

// ---- a real match at 30 minutes, cloned for the checks below
const base = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], events: true, weather: true });
playTo(base, 30);
check(!base.over && base.wx, 'setup: seed 1 should still be on at 30 minutes');
base.wx.check = 1e9; // no lull or boon of its own in the checks below
base.wx.boonAt = 1e9;
if (base.ev) base.ev.at = 1e9;

// ---- the guns: silent while a lull is on, not while it is only coming; the gun crews go to other work
{
  const M = clone(base);
  const shots = () => M.sides[0].stats.shots + M.sides[1].stats.shots;
  const manned = () => {
    let n = 0;
    for (const F of M.sides) for (const r of F.rooms) if (B.ROOMS[r.type].cat === 'weapons' || B.ROOMS[r.type].intercept) n += r.staff || 0;
    return n;
  };
  const s0 = shots();
  run(M, 30);
  check(shots() > s0, `setup: the guns should be firing at 30 minutes (${shots() - s0} shots in 30 s)`);
  const m0 = manned();
  B.startLull(M, 'eclipse', 120, 20);
  check(B.lullNear(M) && !B.lullOn(M) && !B.gunsSilent(M), 'a lull that is coming does not silence the guns yet');
  const s1 = shots();
  run(M, 19);
  check(shots() > s1, 'the guns fire through the warning');
  run(M, 2);
  check(B.lullOn(M) && B.gunsSilent(M) && near(B.quietLeft(M), 119, 1.5), `then the lull is on (${M.wx.phase}, ${B.quietLeft(M)} s left)`);
  const s2 = shots();
  let flak = 0;
  const i0 = M.sides[0].stats.intercepts + M.sides[1].stats.intercepts;
  run(M, 60);
  flak = M.sides[0].stats.intercepts + M.sides[1].stats.intercepts - i0;
  check(shots() === s2 && flak === 0, `no gun or flak fires while it is on (${shots() - s2} shots, ${flak} intercepts)`);
  check(m0 > 0 && manned() === 0, `the gun crews leave their posts while more than 45 s are left (${m0} before, ${manned()} now)`);
  const st = M.sides.flatMap((F) => F.rooms.filter((r) => B.ROOMS[r.type].cat === 'weapons' && r.built && r.enabled));
  check(st.length && st.every((r) => r.status === 'ceasefire'), `the guns say they are holding fire (${st.map((r) => r.status)})`);
  run(M, 58);
  check(B.lullOn(M), 'it lasts its full length');
  run(M, 2);
  check(!B.lullOn(M) && !B.gunsSilent(M), 'and ends on time');
  const s3 = shots();
  run(M, 60);
  check(shots() > s3, 'and the guns open again');
}

// ---- grapples reel in: a piece past halfway comes home, one short of it is let go; no new hooks while it is on
{
  /** The plain hall with a manned grapple arm on the clifftop (up the hall's ladder), sent after the first piece it can reach. */
  const hooked = () => {
    const { M, F } = hall(3);
    const arm = built(B.addRoom(F, 'grapple', F.landEdge - 1, SKY - 1));
    let p = null;
    for (let tries = 0; tries < 240 && !p; tries++) {
      run(M, 1);
      if (arm.snag) {
        arm.snag = 0; // taken a piece on its own: let it go, and send it after one by hand
        arm.snagT = 0;
        for (const w of M.wreck) if (w.by === 0) {
          w.snag = 0;
          w.by = -1;
        }
      }
      if (arm.eff <= 0) continue;
      for (const w of M.wreck) if (!p && !w.snag && B.snagWreck(M, 0, w.id) === '') p = w;
    }
    return { M, F, arm, p };
  };
  const { M, arm, p } = hooked();
  check(p && arm.snag === p.id, 'setup: a manned grapple arm should be sent after a piece');
  arm.snagT = arm.snagDur * 0.25;
  const inv0 = JSON.stringify(arm.inv);
  B.startLull(M, 'gale', 60, 0);
  check(arm.snag === 0 && p.snag === 0 && p.by === -1 && M.wreck.includes(p), 'a hook a quarter of the way out lets go of its piece, and the piece is free again');
  check(JSON.stringify(arm.inv) === inv0, 'and brings nothing home');
  check(B.snagWreck(M, 0, p.id) === 'The weather keeps the grapples in', 'no hook can be sent while the lull is on');
  run(M, 3);
  check(arm.snag === 0 && arm.status === 'ceasefire', `the arm holds (${arm.status})`);
  run(M, 60);
  let again = false;
  for (const w of M.wreck) if (!again && !w.snag && B.snagWreck(M, 0, w.id) === '') again = true;
  check(again || arm.snag, 'after the lull the arm goes out again');
  const h = hooked();
  check(h.p && h.arm.snag === h.p.id, 'setup: a second arm should be sent after a piece');
  h.arm.snagT = h.arm.snagDur * 0.6;
  const n0 = Object.values(h.arm.inv).reduce((a, v) => a + v, 0);
  B.startLull(h.M, 'gale', 60, 0);
  const n1 = Object.values(h.arm.inv).reduce((a, v) => a + v, 0);
  check(h.arm.snag === 0 && !h.M.wreck.includes(h.p) && n1 > n0, `a hook past halfway reels its piece in (${n0} to ${n1} on the shelf)`);
}

// ---- blimps: turned home at the warning with whoever is aboard; no blimp can set out until the lull is over
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [], ceasefire: 0, weather: true });
  const A = M.sides[0];
  const core = A.byId.get(A.coreId);
  core.inv = { water: 400, food: 400, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 30 };
  B.grantTech(A, 'all');
  while (A.crew.length < 20) B.addCrew(A, core.c, core.r + 1);
  const g = A.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= A.shaft - 1; c++) A.kind[idx(c, r)] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      A.fix[idx(c, r)] = B.BEAM;
      A.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  A.ver++;
  A.structDirty = true;
  A.walkDirty = true;
  run(M, 2);
  B.addRoom(A, 'barracks', 0, g);
  run(M, 2);
  for (const cr of A.crew.slice(0, 5)) {
    cr.sol = 1;
    cr.hp = B.SOLDIER_HP;
  }
  run(M, 20);
  const sol0 = B.soldierCount(A);
  const crew0 = A.crew.length;
  const b = B.launchBlimp(M, A, 3);
  check(b && b.cargo.length === 3 && A.crew.length === crew0 - 3, 'setup: a blimp should lift off with three soldiers');
  run(M, 3);
  const hp = [...b.cargo];
  let turned = null;
  let home = null;
  B.startLull(M, 'fog', 90, 20);
  check(b.phase === 'leave', `the blimp turns for home at the warning (${b.phase})`);
  check(B.whyNoRaid(M, A, 1) === 'The weather keeps the blimps down' && B.launchBlimp(M, A, 1) === null, 'and no other can set out');
  run(M, 60, (e) => {
    if (e.t === 'blimpHome' && e.id === b.id) home = e;
    if (e.t === 'blimpTurned') turned = e;
  });
  check(home && home.n === 3 && !M.blimps.includes(b), `it lands its three soldiers at home again (${JSON.stringify(home)})`);
  check(A.crew.length === crew0 && B.soldierCount(A) === sol0, `back in the crew as soldiers (${A.crew.length} of ${crew0}, ${B.soldierCount(A)} soldiers of ${sol0})`);
  const back = A.crew.slice(-3).map((cr) => cr.hp);
  check(JSON.stringify(back) === JSON.stringify(hp), `with the health they left with (${back} against ${hp})`);
  check(M.sides[1].raid.length === 0, 'and nobody was dropped');
}

// ---- repairs cost no alloy while a lull is on, from the crew and from drone bays
{
  const { M, F, g, core } = hall(3);
  const lab = built(B.addRoom(F, 'lab', 4, g + 1));
  lab.hp = B.ROOMS.lab.hp * 0.3;
  for (const room of F.rooms) if (room.inv) room.inv.alloy = 0;
  F.crew = [];
  for (let k = 0; k < 4; k++) B.addCrew(F, core.c, core.r + 1);
  run(M, 20);
  const h0 = lab.hp;
  check(h0 < B.ROOMS.lab.hp * 0.31, `setup: with no alloy the lab is not mended (${lab.hp})`);
  B.startLull(M, 'eclipse', 60, 0);
  const alloyIn = () => F.rooms.reduce((n, room) => n + ((room.inv && room.inv.alloy) || 0), 0) + F.crew.reduce((n, cr) => n + (cr.carry && cr.carry.k === 'alloy' ? cr.carry.n : 0), 0);
  let drop = 0;
  for (let k = 0; k < 50 * 30; k++) {
    const a = alloyIn();
    run(M, 1 / 30);
    drop = Math.max(drop, a - alloyIn());
  }
  check(lab.hp >= B.ROOMS.lab.hp * 0.85 - 1, `during the lull the crew mend it bare-handed (${Math.round(h0)} to ${Math.round(lab.hp)})`);
  check(drop < 1e-6, `and the hold loses no alloy doing it (the most it lost in a step: ${drop})`);
  const onLab = () => F.crew.filter((cr) => cr.job && cr.job.k === 'repair' && cr.job.free && cr.job.room === lab.id).length;
  for (let k = 0; k < 30 * 30 && lab.hp < B.ROOMS.lab.hp - 0.01; k++) run(M, 1 / 30);
  check(B.lullOn(M) && lab.hp >= B.ROOMS.lab.hp - 0.01, `setup: the lab should be whole before the lull ends (${lab.hp})`);
  run(M, 1);
  check(onLab() === 0, `once it is whole nobody stays on a free repair of it (${onLab()})`);
  // A lull that ends with a free repair under way: the mender stops, as alloy is due again.
  lab.hp = B.ROOMS.lab.hp * 0.3;
  for (let k = 0; k < 20 * 30 && !(onLab() > 0 && lab.hp > B.ROOMS.lab.hp * 0.32); k++) run(M, 1 / 30);
  check(onLab() > 0 && B.lullOn(M), 'setup: a free repair should be under way');
  M.wx.end = M.time + 0.05; // the weather passes now
  run(M, 0.5);
  const h2 = lab.hp;
  run(M, 5);
  check(!B.lullOn(M) && onLab() === 0 && lab.hp === h2, `a free repair under way stops when the lull ends (${onLab()} still on it, ${Math.round(h2)} to ${Math.round(lab.hp)})`);
  run(M, 15);
  lab.hp = B.ROOMS.lab.hp * 0.3;
  const h1 = lab.hp;
  run(M, 20);
  check(lab.hp === h1, `after the lull repairs cost alloy again (${lab.hp} from ${h1})`);
  check(!F.crew.some((cr) => cr.job && cr.job.k === 'repair' && cr.job.free), 'and no free repair job outlives the lull');
  // a drone bay
  const h = hall(3);
  const dr = built(B.addRoom(h.F, 'drone', 12, h.g + 1));
  h.core.hp = B.ROOMS.core.hp; // only the lab to mend
  const lab2 = built(B.addRoom(h.F, 'lab', 9, h.g + 1));
  lab2.hp = B.ROOMS.lab.hp * 0.5;
  h.F.crew = [];
  for (const room of h.F.rooms) if (room.inv) room.inv.alloy = 0;
  run(h.M, 3);
  check(dr.mendWhy === 'keep' && lab2.hp === B.ROOMS.lab.hp * 0.5, `setup: on empty stores a drone bay leaves the lab (${dr.mendWhy})`);
  B.startLull(h.M, 'gale', 30, 0);
  const d0 = lab2.hp;
  const alloyH = () => h.F.rooms.reduce((n, room) => n + ((room.inv && room.inv.alloy) || 0), 0);
  let dropH = 0;
  for (let k = 0; k < 4 * 30; k++) {
    const a = alloyH();
    run(h.M, 1 / 30);
    dropH = Math.max(dropH, a - alloyH());
  }
  check(dropH < 1e-6, `and spends no alloy on it (the most it took in a step: ${dropH})`);
  check(near(lab2.hp - d0, 20, 1.5) && dr.mendWhy === '', `in a lull it mends at its full 5 HP a second, free (${lab2.hp - d0} in 4 s, ${dr.mendWhy})`);
}

// ---- what each kind adds
{
  // fog: condensers make triple; dew doubles; fog wins when both
  const M = clone(base);
  check(B.wxMul(M, 'condenser') === 1 && B.wxMul(M, 'fogcol') === 1 && B.wxMul(M, 'mine') === 1, 'no weather, no change to output');
  const W = clone(base);
  B.startLull(W, 'fog', 60, 20);
  check(B.lullNear(W) && !B.lullOn(W) && B.wxMul(W, 'condenser') === 1, 'fog that is only coming does nothing yet');
  B.startLull(M, 'fog', 60, 0);
  check(B.wxMul(M, 'condenser') === WX.FOG_MUL && B.wxMul(M, 'fogcol') === WX.FOG_MUL && B.wxMul(M, 'foundry') === 1, 'in fog condensers and fog collectors make WX.FOG_MUL times');
  const F = M.sides.find((s) => s.rooms.some((r) => r.type === 'condenser' && r.built && r.eff > 0 && (r.inv.water || 0) < 10));
  if (F) {
    const c = F.rooms.find((r) => r.type === 'condenser' && r.built && r.eff > 0 && (r.inv.water || 0) < 10);
    c.inv.water = 0;
    const eff = c.eff;
    B.step(M, 1);
    check(near(c.inv.water, B.ROOMS.condenser.out.water * F.income * WX.FOG_MUL * eff, 0.05), `a condenser in fog fills three times as fast (${c.inv.water})`);
    M.events.length = 0;
  }
  B.startBoon(M, 'dew');
  check(B.wxMul(M, 'condenser') === WX.FOG_MUL, 'fog and dew together: the larger, not both');
  // ion: sentries and shields down while it is on, back after
  /** The plain hall with a sentry gun and a manned shield projector in it. */
  const guarded = () => {
    const h = hall(3);
    const sentry = built(B.addRoom(h.F, 'sentry', 0, h.g + 1));
    const proj = built(B.addRoom(h.F, 'shieldproj', 5, h.g)); // two by two: the hall's two rows
    run(h.M, 25); // a hand takes the projector's post
    return { M: h.M, sentry, proj };
  };
  const I = guarded();
  check(I.sentry.eff > 0 && I.proj.eff > 0 && I.proj.shield > 0, `setup: the sentry gun and the projector should be working (${I.sentry.eff}, ${I.proj.eff}, ${I.proj.shield})`);
  B.startLull(I.M, 'ion', 30, 0);
  run(I.M, 2);
  check(I.sentry.eff === 0 && I.proj.eff === 0 && !I.proj.shield, `an ion storm puts sentry guns and shield projectors out (${I.sentry.eff}, ${I.proj.eff})`);
  run(I.M, 30);
  check(I.sentry.eff > 0 && I.proj.eff > 0, 'and back on when it passes');
  // flak: a manned Flak Point on the clifftop by the ladder says it holds fire during a lull
  {
    const h = hall(3);
    let spot = null;
    for (let c = 0; c < B.GW; c++) if (B.checkPlace(h.F, 'flak', c, SKY - 1).ok && (!spot || Math.abs(c - h.F.shaft) < Math.abs(spot - h.F.shaft))) spot = c;
    check(spot != null, 'setup: a Flak Point should fit on the clifftop');
    const fl = built(B.addRoom(h.F, 'flak', spot, SKY - 1));
    run(h.M, 25);
    check(fl.eff > 0 && fl.status === 'watching', `setup: the Flak Point should be manned and watching (${fl.eff}, ${fl.status})`);
    B.startLull(h.M, 'eclipse', 30, 0);
    run(h.M, 1);
    check(fl.status === 'ceasefire', `a Flak Point holds fire during a lull (${fl.status})`);
    run(h.M, 31);
    check(fl.status === 'watching', `and watches again after (${fl.status})`);
  }
  const O = guarded();
  B.startLull(O.M, 'eclipse', 30, 0);
  run(O.M, 2);
  check(O.sentry.eff > 0 && O.proj.eff > 0 && O.proj.shield > 0, `an eclipse leaves them alone (${O.sentry.eff}, ${O.proj.eff})`);
  // gale: scrap when it blows over
  const G = clone(base);
  G.wreckT = [99, 99]; // no ordinary piece may drift up while it blows and be counted with the gale's own
  G.rareT = [99, 99];
  B.startLull(G, 'gale', 10, 0);
  const rose = [[], []];
  run(G, 11, (e) => {
    if (e.t === 'wreck') rose[e.side].push(e.rare ? 'rare' : 'scrap');
  });
  check(rose.every((r) => r.filter((k) => k === 'rare').length === 1 && r.filter((k) => k === 'scrap').length === WX.GALE_SCRAP), `a gale leaves a rare piece and ${WX.GALE_SCRAP} scrap near each cliff (${JSON.stringify(rose)})`);
  const E = clone(base);
  B.startLull(E, 'eclipse', 10, 0);
  let n = 0;
  run(E, 11, (e) => {
    if (e.t === 'wreck') n++;
  });
  check(n <= 2, `an eclipse leaves none of its own (${n} pieces in 11 s, the valley's own)`);
}

// ---- the random events wait for a lull to pass
{
  const M = clone(base);
  B.startLull(M, 'eclipse', 60, 0);
  M.ev.at = M.time + 5;
  let fired = -1;
  run(M, 100, (e, m) => {
    if (fired < 0 && (e.t === 'supply' || e.t === 'storm' || (e.t === 'tremor' && e.phase === 'warn'))) fired = m.time;
  });
  check(fired < 0 || fired >= M.wx.end + 29, `nothing comes up the chasm or shakes the holds during a lull (${fired})`);
  check(M.ev.at >= M.wx.end + 29, 'the next event is put after it');
}

// ---- boons
{
  const M = clone(base);
  B.startBoon(M, 'rich');
  check(M.wx.boon === 'rich' && B.wxMul(M, 'mine') === WX.RICH_MUL && B.wxMul(M, 'condenser') === 1, 'a rich seam doubles the mines');
  run(M, WX.RICH_TIME + 1);
  check(M.wx.boon === '' && B.wxMul(M, 'mine') === 1, 'for WX.RICH_TIME seconds');
  const D = clone(base);
  const water = (F) => F.rooms.filter((r) => B.ROOMS[r.type].store && r.built && !r.cut).reduce((n, r) => n + (r.inv.water || 0), 0);
  const w0 = D.sides.map(water);
  let ev = null;
  B.startBoon(D, 'dew');
  for (const e of D.events) if (e.t === 'boon') ev = e;
  const w1 = D.sides.map(water);
  check(ev && ev.water.every((n, s) => near(w1[s] - w0[s], n, 0.01)) && ev.water.some((n) => n > 0) && ev.water.every((n) => n <= WX.DEW_WATER), `dew rain puts up to WX.DEW_WATER water in each hold's stores (${ev && ev.water})`);
  check(B.wxMul(D, 'condenser') === WX.DEW_MUL && B.wxMul(D, 'mine') === 1, 'and condensers make double');
  D.events.length = 0;
  run(D, WX.DEW_TIME + 1);
  check(B.wxMul(D, 'condenser') === 1, 'for WX.DEW_TIME seconds');
  // relief: only to a side well short of crew, and then the likelier boon
  const picks = (cut) => {
    const out = [];
    const R = clone(base);
    if (cut) R.sides[0].crew.splice(0, Math.ceil(R.sides[0].crew.length - R.sides[1].crew.length * 0.6));
    else while (R.sides[0].crew.length !== R.sides[1].crew.length) (R.sides[0].crew.length > R.sides[1].crew.length ? R.sides[0] : R.sides[1]).crew.pop();
    for (let k = 0; k < 60; k++) {
      R.wx.boon = '';
      R.wx.boonAt = R.time;
      const before = R.sides.map((F) => F.crew.length);
      B.step(R, 1 / 30);
      for (const e of R.events) {
        if (e.t !== 'boon' || e.phase === 'over') continue;
        out.push(e);
        if (e.kind === 'relief') {
          check(R.sides[e.side].crew.length === before[e.side] + e.n && e.n >= WX.RELIEF[0] && e.n <= WX.RELIEF[1], `a relief column brings ${e.n} hands (${before[e.side]} to ${R.sides[e.side].crew.length})`);
          R.sides[e.side].crew.splice(-e.n, e.n);
        }
      }
      R.events.length = 0;
    }
    return out;
  };
  const evenPicks = picks(false);
  const shortPicks = picks(true);
  check(evenPicks.length === 60 && !evenPicks.some((e) => e.kind === 'relief'), 'no relief column while the crews are close');
  const relief = shortPicks.filter((e) => e.kind === 'relief');
  check(relief.length > 20 && relief.every((e) => e.side === 0), `a side well short of crew gets relief columns, and only it (${relief.length} of 60)`);
  const R2 = clone(base);
  B.startLull(R2, 'gale', 60, 0);
  R2.wx.boonAt = R2.time;
  let during = 0;
  run(R2, 30, (e) => {
    if (e.t === 'boon') during++;
  });
  check(during === 0 && R2.wx.boonAt >= R2.wx.end + 29, 'no boon starts during a lull');
}

// ---- a save keeps the weather where it was, and plays on the same
{
  const M = clone(base);
  B.startLull(M, 'fog', 100, 0);
  run(M, 10);
  const C = clone(M);
  check(C.wx.phase === 'on' && C.wx.kind === 'fog' && JSON.stringify(C.wx) === JSON.stringify(M.wx), 'a save keeps the weather as it was: the lull, its kind, its end and the weather dice');
  // A save does not keep crew jobs, so a copy does not play on exactly as the match it came from; two copies of one save do.
  const D = clone(M);
  playTo(C, C.time / 60 + 3);
  playTo(D, D.time / 60 + 3);
  check(sidesJson(C) === sidesJson(D) && JSON.stringify(C.wx) === JSON.stringify(D.wx), 'and two copies of one save play on the same');
  const old = B.serialise(M);
  delete old.wx;
  const R = B.restore(old);
  check(R.wx === null && !B.lullOn(R), 'a save from before the weather has none');
  run(R, 2);
}

// ---- two matches with weather, the same seed: the same match
{
  const a = B.createMatch({ seed: 5, diff: 'hard', ai: [0, 1], events: true, weather: true });
  const b = B.createMatch({ seed: 5, diff: 'hard', ai: [0, 1], events: true, weather: true });
  playTo(a, 40);
  playTo(b, 40);
  check(JSON.stringify(B.serialise(a)) === JSON.stringify(B.serialise(b)), 'the same seed with weather plays the same to the byte');
}
console.log('[brinkhold-weather] ok');
