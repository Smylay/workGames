// Brinkhold's random events (stage E1), headless in Node: tremor, supply crates, wreck storm and the Seismic Sensor.
//   Events are off unless a match is made with `events: true`: then no event ever happens, nothing is drawn from the match's own random
//   numbers by the scheduler and nothing is saved. With them on, the first event comes 120 to 180 s after the war begins and then one
//   every 150 to 260 s after the last ends, never the same kind twice running, at moments that depend on the seed alone.
//   Tremor: announced (5 s ahead, or 35 s to a hold with a working Seismic Sensor, judged when the tremor is chosen), then 10 s of
//   shaking in which every unheld ceiling cracks 4 times as fast in both holds. Supply: a crate near each cliff. Storm: 20 s of scrap
//   every 2 s near each cliff, and a rare piece each to start. Each rule has a check that fails with it taken out.
// The standard AI neither researches Seismology nor builds a Sensor (the Turtle does both).
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-events] FAIL: ${msg}`);
    process.exit(1);
  }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const idx = (c, r) => r * B.GW + c;
const DT = 0.05;

/** A plain match: no AI, everything researched, no crew, no natural wreckage unless asked for. */
function mk(seed, opts = {}) {
  const M = B.createMatch({ seed, diff: 'normal', ai: [], ceasefire: opts.ceasefire || 0, events: opts.events !== false });
  for (const F of M.sides) {
    F.crew = [];
    B.grantTech(F, 'all');
    Object.assign(F.byId.get(F.coreId).inv, { water: 600, food: 600, alloy: 900, shells: 600, ore: 0, crystal: 10 });
  }
  if (opts.calm) {
    M.wreckT = [1e9, 1e9];
    M.rareT = [1e9, 1e9];
  }
  return M;
}
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};
/** Step for `secs` (or until `stop(M)` is true), recording the match's events with their times. */
function run(M, secs, log, stop) {
  for (let t = 0; t < secs - 1e-9; t += DT) {
    B.step(M, DT);
    for (const e of M.events) if (log && ['tremor', 'supply', 'storm'].includes(e.t)) log.push({ ...e, at: M.time });
    M.events.length = 0;
    if (stop && stop(M)) return true;
  }
  return false;
}
/** A match stopped at the step in which its first event of `kind` was chosen, and its log. Seeds are tried until one starts that way. */
function firstEvent(kind, opts = {}) {
  for (let seed = 1; seed <= 80; seed++) {
    const M = mk(seed, opts);
    if (opts.before) opts.before(M);
    const log = [];
    run(M, 400, log, (m) => m.ev.last !== '');
    if (M.ev.last === kind) return { M, log, seed };
  }
  return null;
}

// ---- the data
{
  const n = B.TECH.seismics;
  check(n && n.name === 'Seismology' && n.branch === 'defence' && n.needs.join() === 'bracing' && n.cost === 90 && n.legacy === 4 && n.unlocks.join() === 'seismic', 'Seismology should be a legacy-4 Defence node, 90 RP, needing Rock Bolting and unlocking just the Seismic Sensor');
  const r = B.ROOMS.seismic;
  check(r.name === 'Seismic Sensor' && r.cat === 'defence' && r.w === 1 && r.h === 1 && r.mount === 'inside' && r.crew === 0 && r.power === 1 && r.hp === 100 && r.armour === 1 && r.work === 10, 'the sensor should be a 1x1 inside, crewless, 1-power, 100 HP, armour 1 Defence room');
  check(Object.keys(r.cost).join() === 'alloy' && r.cost.alloy === 50 && r.sensor.warn === 35, 'it should cost 50 alloy and warn 35 seconds ahead');
  // it listens to the bedrock, so like the other rooms that use the ground itself it must go underground: never on the cliff top
  check(r.deep === true, 'the sensor should be a deep room');
  const F0 = mk(1).sides[0];
  const col = F0.byId.get(F0.coreId).c;
  let under = 0;
  let above = 0;
  for (let c = col - 12; c <= col + 12; c++) {
    const top = B.checkPlace(F0, 'seismic', c, B.SKY - 1, { dig: true });
    check(!top.ok, `a sensor above the ground should be refused (${JSON.stringify(top)})`);
    if (top.why === 'Must go underground') above++;
    if (B.checkPlace(F0, 'seismic', c, B.SKY + 4, { dig: true }).ok) under++;
  }
  check(above > 0, 'and the reason given should be that it must go underground');
  check(under > 0, 'but a sensor under the ground should be placeable somewhere');
  check(B.BUILDABLE.includes('seismic') && B.ORDER.indexOf('seismic') === B.ORDER.indexOf('drone') + 1, 'the sensor should sit on the palette right after the Drone Bay');
  check(B.targetWeight(B.createMatch({ seed: 1, ai: [] }).sides[0], { type: 'seismic' }, 3) === 2, 'the sensor should weigh 2 for an enemy gun picking a mark');
  check(!B.AI_TECH.includes('seismics'), 'the AI should not research Seismology: it has no rule that builds a sensor');
  check(!B.AI_SCRIPT.includes('seismic') && !B.AI_LATE.includes('seismic'), 'no AI build list should hold the sensor');
  check(B.EV_FIRST.join() === '120,180' && B.EV_EVERY.join() === '150,260' && B.BASE_WARN === 5 && B.QUAKE_TIME === 10 && B.QUAKE_MUL === 4 && B.STORM_TIME === 20 && B.STORM_EVERY === 2, 'the event numbers should be as documented');
  check(Object.entries(B.EV_KINDS).join('|') === 'tremor,3|supply,3|storm,2', 'tremors and supply drops should be 3 parts in 8 each, storms 2');
}

// ---- off unless asked for
{
  const M = B.createMatch({ seed: 4, diff: 'normal', ai: [1], ceasefire: 0 });
  check(M.ev === null, 'a match made without `events` should have none');
  const log = [];
  run(M, 700, log);
  check(log.length === 0, `and none should ever happen (${log.length})`);
  check(!('ev' in B.serialise(M)), 'and its save should have no `ev`');
  const on = mk(4);
  check(on.ev && !('ev' in B.serialise(mk(4, { events: false }))) && 'ev' in B.serialise(on), 'a match with events saves its event state, and one without does not');
}

// ---- the schedule: first moment, gaps, never the same kind twice, a function of the seed alone
{
  const a = mk(7);
  const b = mk(7);
  check(a.ev.at >= 120 && a.ev.at <= 180, `the first event should come 120 to 180 s into the war (${a.ev.at})`);
  check(a.ev.at === b.ev.at, 'the same seed should have the same first moment');
  check(mk(8).ev.at !== a.ev.at || mk(9).ev.at !== a.ev.at, 'different seeds should differ');
  const late = mk(7, { ceasefire: 60 });
  check(late.ev.at >= 180 && late.ev.at <= 240 && near(late.ev.at - a.ev.at, 60, 1e-9), `a ceasefire of 60 s should push it to 180 to 240 s (${late.ev.at})`);
  // another stream of match random numbers changes nothing of the events: moments and kinds depend on the seed alone
  b.rs = 123456;
  const kindsOf = (M) => {
    const out = [];
    let seen = 0;
    for (let k = 0; k < 40000 && out.length < 8; k++) {
      B.step(M, 0.5);
      M.events.length = 0;
      if (M.ev.n > seen) {
        seen = M.ev.n;
        out.push({ kind: M.ev.last, at: Math.round(M.time * 10) / 10, n: M.ev.n });
      }
    }
    return out;
  };
  const ka = kindsOf(a);
  const kb = kindsOf(b);
  check(ka.length === 8, `eight events should happen in an hour or so (${ka.length})`);
  check(JSON.stringify(ka) === JSON.stringify(kb), 'the events should be the same whatever the match random numbers do');
  // one seed's whole run of events, pinned: any change to the random stream, the seed mix, the kind weights or the gaps shows here
  check(JSON.stringify(ka.map((e) => [e.kind, e.at])) === '[["storm",142],["supply",366],["tremor",526.5],["supply",733.5],["tremor",885],["supply",1156.5],["storm",1384],["supply",1655]]', `seed 7 should always give the same eight events (${JSON.stringify(ka.map((e) => [e.kind, e.at]))})`);
  for (let k = 1; k < ka.length; k++) check(ka[k].kind !== ka[k - 1].kind, `no kind should come twice running (${ka.map((e) => e.kind).join(', ')})`);
  check(ka.every((e) => ['tremor', 'supply', 'storm'].includes(e.kind)) && new Set(ka.map((e) => e.kind)).size === 3, 'all three kinds should turn up');
  for (let k = 1; k < ka.length; k++) check(ka[k].at - ka[k - 1].at >= 150, `events should be at least 150 s apart (${ka[k].at - ka[k - 1].at})`);
}

// ---- a tremor with no sensor: five seconds' notice
{
  const f = firstEvent('tremor', { calm: true });
  check(f, 'setup: some seed should open with a tremor');
  const { M, log } = f;
  const e = M.ev;
  const chosen = M.time;
  check(e.phase === 'warn' && near(e.strike - chosen, 35, 0.06) && e.kind === 'tremor', `a tremor should be struck 35 s after it is chosen (${e.phase}, ${e.strike - chosen})`);
  check(log.length === 0 && e.sensed.join() === '0,0', 'with no sensor nobody is told yet');
  run(M, 40, log, (m) => m.ev.phase === 'quake');
  const warns = log.filter((x) => x.phase === 'warn');
  check(warns.length === 2 && warns.every((w) => w.in === 5), `each hold should be told 5 s before it strikes (${JSON.stringify(warns.map((w) => [w.side, w.in]))})`);
  check(near(warns[0].at, e.strike - 5, 0.06), `five seconds ahead (${warns[0].at} against ${e.strike})`);
  check(e.phase === 'quake' && near(M.time, e.strike, 0.06) && near(e.end - M.time, 10, 0.06), `then ten seconds of shaking (${e.phase}, ${e.end - M.time})`);
  check(log.filter((x) => x.phase === 'quake').length === 2, 'both holds should be told it has begun');
  run(M, 12, log, (m) => m.ev.phase === '');
  check(e.phase === '' && log.filter((x) => x.phase === 'over').length === 2, 'and that it is over');
  check(near(M.time, e.strike + 10, 0.1) && e.at - M.time >= 150 && e.at - M.time <= 260, `the next event should be 150 to 260 s after it ends (${e.at - M.time})`);
}

// ---- a hold told late (the strike is nearer than the base warning) hears the time that is really left
{
  const M = mk(7);
  Object.assign(M.ev, { phase: 'warn', kind: 'tremor', told: [0, 0], sensed: [0, 0], strike: M.time + 3.2, at: 1e9 });
  B.step(M, DT);
  const w = M.events.filter((x) => x.t === 'tremor' && x.phase === 'warn');
  check(w.length === 2 && w.every((x) => x.in === 3) && M.ev.told.join() === '1,1', `a tremor 3.2 s away should be announced as 3 s, not the usual 5 (${JSON.stringify(w)})`);
}

// ---- a sensor: thirty-five seconds' notice, for the hold that has one, if it is working when the tremor is chosen
const sensorCase = (what, make, told) => {
  const f = firstEvent('tremor', { calm: true, before: (M) => make(M.sides[0], M) });
  check(f, `setup: some seed should open with a tremor (${what})`);
  const { M, log } = f;
  const warns = log.filter((x) => x.phase === 'warn');
  if (told) {
    check(M.ev.sensed.join() === '1,0' && warns.length === 1 && warns[0].side === 0 && warns[0].in === 35 && near(warns[0].at, M.time, 0.06), `${what}: its hold should be told 35 s ahead, at once (${JSON.stringify(warns)})`);
    run(M, 40, log, (m) => m.ev.phase === 'quake');
    const all = log.filter((x) => x.phase === 'warn');
    check(all.length === 2 && all[1].side === 1 && all[1].in === 5, `${what}: the other hold gets its 5 s as usual, and nobody is told twice (${JSON.stringify(all.map((w) => [w.side, w.in]))})`);
  } else {
    check(M.ev.sensed.join() === '0,0' && warns.length === 0, `${what}: should give no early warning (${JSON.stringify(warns)})`);
  }
  return f;
};
const put = (F, c, r) => built(B.addRoom(F, 'seismic', c, r || F.gal0 + 6));
sensorCase('a working sensor', (F) => put(F, 2), true);
sensorCase('two sensors', (F) => (put(F, 2), put(F, 4)), true);
sensorCase('a sensor still on the plans', (F) => B.addRoom(F, 'seismic', 2, F.gal0 + 6, 0), false);
sensorCase('a sensor set back on the plans after it worked', (F, M) => {
  // a room set back to unbuilt keeps the eff it last had, so only its `built` flag says it is not working
  const s = put(F, 2);
  for (let i = 0; i < 40; i++) B.step(M, DT);
  check(s.built && s.eff > 0, 'setup: the sensor should be working before it is set back');
  s.built = false;
  for (let i = 0; i < 40; i++) B.step(M, DT);
  check(!s.built && s.eff > 0, 'setup: and keep its eff once set back');
  return s;
}, false);
sensorCase('a switched-off sensor', (F) => {
  const s = put(F, 2);
  s.enabled = false;
  return s;
}, false);
sensorCase('a stunned sensor', (F) => {
  const s = put(F, 2);
  s.stun = 9999;
  return s;
}, false);
{
  // the sensor is the other hold's: then that hold is the one told 35 s ahead
  const f = firstEvent('tremor', { calm: true, before: (M) => put(M.sides[1], 2) });
  check(f && f.M.ev.sensed.join() === '0,1', 'the other hold can have the sensor');
  check(f.log.length === 1 && f.log[0].side === 1 && f.log[0].in === 35, `(${JSON.stringify(f.log)})`);
}
{
  // a sensor that comes up after the tremor is chosen hears nothing early
  const f = firstEvent('tremor', { calm: true });
  const { M, log } = f;
  put(M.sides[0], 2);
  run(M, 40, log, (m) => m.ev.phase === 'quake');
  const warns = log.filter((x) => x.phase === 'warn' && x.side === 0);
  check(warns.length === 1 && warns[0].in === 5, `a sensor built after the tremor was chosen should not warn early (${JSON.stringify(warns)})`);
}
{
  // the warning time is the room's own number
  const was = B.ROOMS.seismic.sensor.warn;
  B.ROOMS.seismic.sensor.warn = 50;
  try {
    const f = firstEvent('tremor', { calm: true, before: (M) => put(M.sides[0], 2) });
    check(f && f.log[0].in === 50 && near(f.M.ev.strike - f.M.time, 50, 0.06), `a sensor that warns 50 s ahead should do so (${JSON.stringify(f && f.log[0])})`);
  } finally {
    B.ROOMS.seismic.sensor.warn = was;
  }
}

// ---- the shaking: unheld ceilings crack four times as fast, in both holds, and braced ones do not fall
/** A hall dug open and not braced, so its ceiling is weak, in both holds, with a quake begun now; `cracks` is what each weak cell starts at. */
function shaken(cracks, quake) {
  const M = mk(5, { calm: true });
  const out = [];
  for (const F of M.sides) {
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
  }
  run(M, 1);
  for (const F of M.sides) {
    const weak = [];
    for (let i = 0; i < B.GW * B.GH; i++) if (F.weak[i]) weak.push(i);
    check(weak.length > 3, `setup: an unbraced hall should have a weak ceiling (${weak.length})`);
    for (const i of weak) F.crack[i] = cracks;
    out.push(weak);
  }
  M.ev.at = 1e9; // nothing else happens
  if (quake) {
    M.ev.phase = 'quake';
    M.ev.end = M.time + 10;
  }
  return { M, weak: out };
}
{
  const { M, weak } = shaken(21, true);
  const open0 = M.sides.map((F, s) => weak[s].every((i) => F.kind[i] === B.OPEN));
  check(open0.every(Boolean), 'setup: the ceilings start open');
  run(M, 9);
  check(M.sides.every((F, s) => weak[s].every((i) => F.kind[i] === B.OPEN)), 'a ceiling at 21 s of cracking should still stand 9 s into a quake (21 + 36 = 57)');
  run(M, 2);
  check(M.sides.every((F, s) => weak[s].every((i) => F.kind[i] !== B.OPEN)), 'and fall by the end of the quake: 21 + 40 = 61 passes 60, in both holds');
  check(M.sides.every((F) => F.stats.collapses === 1), 'one collapse each');
}
{
  const { M, weak } = shaken(19, true);
  run(M, 10.2);
  check(M.sides.every((F, s) => weak[s].every((i) => F.kind[i] === B.OPEN)), 'a ceiling at 19 s should survive a whole quake: 19 + 40 = 59');
  check(M.sides.every((F, s) => weak[s].every((i) => F.crack[i] > 58 && F.crack[i] < 60)), `having cracked about 40 s in the ten (${M.sides[0].crack[weak[0][0]]})`);
}
{
  // no quake, no extra: 21 s and ten seconds is 31
  const { M, weak } = shaken(21, false);
  run(M, 10);
  check(M.sides.every((F, s) => weak[s].every((i) => F.kind[i] === B.OPEN && near(F.crack[i], 31, 0.2))), `without a quake a ceiling cracks one second a second (${M.sides[0].crack[weak[0][0]]})`);
}
{
  // the warning is not the shaking
  const { M, weak } = shaken(21, false);
  M.ev.phase = 'warn';
  M.ev.strike = M.time + 20;
  run(M, 10);
  check(M.sides.every((F, s) => weak[s].every((i) => near(F.crack[i], 31, 0.2))), 'ceilings crack at the usual rate while a tremor is only announced');
}
{
  // held rock is never hurt: a braced cell only loses its crack
  const { M } = shaken(0, true);
  const F = M.sides[0];
  const strong = [];
  for (let i = 0; i < B.GW * B.GH && strong.length < 3; i++) if (!F.weak[i] && F.kind[i] === B.OPEN) strong.push(i);
  check(strong.length === 3, 'setup: some open cells are not weak');
  for (const i of strong) F.crack[i] = 30;
  run(M, 10);
  check(strong.every((i) => F.crack[i] < 1 && F.kind[i] === B.OPEN), 'an open cell that is not an unheld ceiling should only lose its crack in a quake');
}

// ---- supply crates
{
  const f = firstEvent('supply', { calm: true });
  check(f, 'setup: some seed should open with a supply drop');
  const { M, log } = f;
  check(M.wreck.length === 2 && M.wreck.filter((p) => p.kind === 'crate').length === 2, `a crate should rise near each cliff, and nothing else is about (${M.wreck.length} pieces, ${M.wreck.filter((p) => p.kind === 'crate').length} crates)`);
  const crates = M.wreck.filter((p) => p.kind === 'crate');
  check(crates.map((p) => p.side).sort().join() === '0,1' && crates.every((p) => p.rare), 'one each, rare');
  for (const p of crates) {
    const k = Object.keys(p.loot).sort().join();
    check(k === 'alloy,ore,shells' && p.loot.alloy >= 45 && p.loot.alloy <= 65 && p.loot.shells >= 20 && p.loot.shells <= 30 && p.loot.ore >= 8 && p.loot.ore <= 12, `a crate should hold 45-65 alloy, 20-30 shells and 8-12 ore (${JSON.stringify(p.loot)})`);
  }
  check(crates[0].x < crates[1].x && crates[0].x > 0, 'the crates sit near their own cliffs');
  check(log.filter((x) => x.t === 'supply').map((x) => x.side).sort().join() === '0,1', 'both holds should be told');
  check(M.ev.phase === '' && M.ev.kind === '' && M.ev.at - M.time >= 150, 'a supply drop is over at once, and the next is 150 s or more away');
  // across many seeds: the loot stays in its ranges and uses them (a shifted or narrowed range shows in the lowest and highest seen), and a crate starts below the cliff
  const seen = { alloy: [], shells: [], ore: [], y: [] };
  for (let seed = 1; seed <= 80; seed++) {
    const g = mk(seed, { calm: true });
    run(g, 400, null, (m) => m.ev.last !== '');
    if (g.ev.last !== 'supply') continue;
    for (const p of g.wreck.filter((q) => q.kind === 'crate')) for (const k of Object.keys(seen)) seen[k].push(k === 'y' ? p.y : p.loot[k]);
  }
  check(seen.alloy.length >= 40, `setup: enough crates to judge by (${seen.alloy.length})`);
  const span = (k) => [Math.min(...seen[k]), Math.max(...seen[k])];
  check(span('alloy')[0] >= 45 && span('alloy')[0] <= 47 && span('alloy')[1] <= 65 && span('alloy')[1] >= 63, `crate alloy should run 45 to 65 (${span('alloy')})`);
  check(span('shells')[0] >= 20 && span('shells')[0] <= 22 && span('shells')[1] <= 30 && span('shells')[1] >= 28, `crate shells should run 20 to 30 (${span('shells')})`);
  check(span('ore')[0] >= 8 && span('ore')[0] <= 9 && span('ore')[1] <= 12 && span('ore')[1] >= 11, `crate ore should run 8 to 12 (${span('ore')})`);
  check(span('y')[0] >= B.BOTTOM_Y + 40 && span('y')[1] <= B.BOTTOM_Y + 200, `crates should start below the cliff, in the valley (${span('y')})`);
  // the loot does not depend on what the match's own random numbers are doing
  const g = mk(f.seed, { calm: true });
  g.rs = 99;
  run(g, 400, null, (m) => m.ev.last !== '');
  const crates2 = g.wreck.filter((p) => p.kind === 'crate');
  check(crates2.length === 2 && JSON.stringify(crates2.map((p) => p.loot)) === JSON.stringify(crates.map((p) => p.loot)), 'the crates should hold the same whatever the match random numbers did');
}

// ---- a wreck storm
{
  const f = firstEvent('storm', { calm: true });
  check(f, 'setup: some seed should open with a storm');
  const { M, log } = f;
  const e = M.ev;
  check(e.phase === 'storm' && near(e.end - M.time, 20, 0.06), `a storm should last 20 s (${e.phase}, ${e.end - M.time})`);
  const rare = M.wreck.filter((p) => p.rare);
  check(rare.length === 2 && rare.map((p) => p.side).sort().join() === '0,1' && rare.every((p) => p.kind === 'crystal' || p.kind === 'hulk'), `it should start with a rare piece at each cliff (${rare.length})`);
  const before = M.wreck.length;
  run(M, 21, log, (m) => m.ev.phase === '');
  const scrap = M.wreck.length - before;
  check(scrap === 20, `then a piece of scrap each 2 s at each cliff: ten each (${scrap})`);
  check(M.ev.phase === '' && M.ev.kind === '' && log.filter((x) => x.t === 'storm').length === 2, 'and it should end, having told both holds');
  const sc = M.wreck.slice(before);
  check(sc.every((p) => p.kind === 'scrap' && !p.rare) && sc.filter((p) => p.side === 0).length === 10, 'all common scrap, ten at each cliff');
}
{
  // a storm starts its clock at nought: with 1.9 s of an earlier storm's clock left over, nothing falls in its first 1.5 s
  const f = firstEvent('storm', { calm: true, before: (M) => (M.ev.pace = 1.9) });
  check(f, 'setup: a storm with a leftover clock');
  const before = f.M.wreck.length;
  run(f.M, 1.5);
  check(f.M.wreck.length === before, `a storm's first scrap should come 2 s in, whatever the last storm left on the clock (${f.M.wreck.length - before} pieces in 1.5 s)`);
}
{
  // one long step sends every piece that fell due in it: 4.5 s is two pieces a cliff, with half a second left over
  const f = firstEvent('storm', { calm: true });
  const before = f.M.wreck.length;
  B.step(f.M, 4.5);
  check(f.M.wreck.length - before === 4 && near(f.M.ev.pace, 0.5, 1e-9), `a 4.5 s step should send two pieces to each cliff (${f.M.wreck.length - before}, clock ${f.M.ev.pace})`);
}
{
  // the scrap comes from the events' own random numbers: the match's own make no difference to what falls
  const stormOver = (m) => m.ev.last === 'storm' && m.ev.phase === '';
  const f = firstEvent('storm', { calm: true });
  const g = mk(f.seed, { calm: true });
  g.rs = 99;
  const h = mk(f.seed, { calm: true });
  run(g, 500, null, stormOver);
  run(h, 500, null, stormOver);
  check(g.wreck.length > 20 && JSON.stringify(g.wreck) === JSON.stringify(h.wreck), 'a storm should drop the same pieces whatever the match random numbers did');
}

// ---- saves: every phase resumes
for (const [what, kind, stopAt] of [['a tremor being announced', 'tremor', (m) => m.ev.phase === 'warn' && m.time > m.ev.strike - 12], ['a tremor in progress', 'tremor', (m) => m.ev.phase === 'quake' && m.time > m.ev.strike + 4], ['a storm', 'storm', (m) => m.ev.phase === 'storm' && m.time > m.ev.end - 11]]) {
  const f = firstEvent(kind, { calm: true });
  check(f, `setup: a seed that opens with ${kind}`);
  const { M } = f;
  check(run(M, 60, null, stopAt), `setup: reach ${what}`);
  const saved = JSON.parse(JSON.stringify(B.serialise(M)));
  check(saved.ev && saved.ev.phase === M.ev.phase, `the save should carry the event state (${what})`);
  const had = saved.wreck.length; // (restore keeps the save's own list, so read it before running)
  {
    // a save is a snapshot, not a view of the live state, and a restore does not hang on to the save's lists
    const raw = B.serialise(M);
    check(raw.ev !== M.ev && raw.ev.told !== M.ev.told && raw.ev.sensed !== M.ev.sensed, `${what}: the save should hold copies of the event state`);
    const back = B.restore(raw);
    check(back.ev !== raw.ev && back.ev.told !== raw.ev.told && back.ev.sensed !== raw.ev.sensed && JSON.stringify(back.ev) === JSON.stringify(raw.ev), `${what}: a restored match should hold copies of the save's event state`);
  }
  const M2 = B.restore(saved);
  const la = [];
  const lb = [];
  run(M, 40, la);
  run(M2, 40, lb);
  check((kind === 'storm' || la.length > 0) && JSON.stringify(la) === JSON.stringify(lb), `a restored match should tell the same events from ${what} (${la.length}, ${lb.length})`);
  if (kind === 'storm') check(M2.wreck.length > had, 'and a restored storm should go on sending scrap for the rest of its twenty seconds');
  // (the whole state is not compared: crew needs are saved to two places, so a restored hand differs in the third)
  const part = (m) => {
    const o = B.serialise(m);
    return JSON.stringify([o.ev, o.wreck, o.nextWreck, o.rs, o.sides.map((x) => x.stats)]);
  };
  check(part(M) === part(M2), `and end with the same event state, wreckage and tallies (${what})`);
}
{
  // a save from before events resumes without them
  const M = mk(6, { events: false });
  run(M, 20);
  const saved = JSON.parse(JSON.stringify(B.serialise(M)));
  const M2 = B.restore(saved);
  check(M2.ev === null, 'a save with no event state should come back with none');
  const log = [];
  run(M2, 500, log);
  check(log.length === 0, 'and no event should ever fire in it');
}

console.log('[brinkhold-events] ok');
