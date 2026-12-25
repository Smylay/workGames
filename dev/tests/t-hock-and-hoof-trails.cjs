// The trails of Hock and Hoof, in Node: each one can be ridden round by a poor rider and a good one on every horse, the
// ground under the hooves is sound, logs and water are where they can be met fairly, and nothing to see is hidden.
//   node dev/tests/t-hock-and-hoof-trails.cjs [trail]      one of them only
const assert = require('assert');
const { hack, H } = require('./hock-hacker.cjs');
const say = (...a) => console.log('[hock-trails]', ...a);
const only = process.argv[2];

for (const id of Object.keys(H.TRAILS)) {
  if (only && only !== id) continue;
  const T = H.makeTrail(id, 1);
  const { path } = T;
  const at = (s) => path.at(Math.max(0, Math.min(path.length, s)));
  assert(path.length > 380 && path.length < 800, `${id} is ${path.length} m long`);
  let steep = 0;
  for (let s = 0; s < path.length; s += 1) {
    const [p, q] = [at(s), at(s + 2)];
    steep = Math.max(steep, Math.abs(T.ground(q.x, q.z) - T.ground(p.x, p.z)) / 2);
    assert(Math.abs(p.k) < 1 / 9, `${id}: a bend of ${(1 / Math.abs(p.k)).toFixed(1)} m at ${s}`);
    assert(T.trees.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > 4.4), `${id}: a tree on the path at ${s}`);
  }
  assert(steep < 0.26, `${id}: a slope of ${(steep * 100).toFixed(0)}%`);
  for (const l of T.logs) {
    for (let d = -13; d < 7; d++) assert(Math.abs(at(l.s + d).k) < 0.045, `${id}: the log at ${l.s} is met on a bend`);
    assert(!T.ford || l.s < T.ford[0] - 14 || l.s > T.ford[1] + 14, `${id}: the log at ${l.s} is too near the water`);
    assert(l.s > 40 && l.s < path.length - 18, `${id}: the log at ${l.s} is too near the gate`);
  }
  T.logs.forEach((l, i) => assert(!i || l.s - T.logs[i - 1].s > 34, `${id}: logs too close together at ${l.s}`));
  assert(T.logs.every((l) => ['log', 'wall', 'bales', 'drift'].includes(l.look)));
  // the water can be forded: not too deep, not too wide
  if (T.ford) {
    let deep = 0;
    for (let s = T.ford[0]; s < T.ford[1]; s += 0.5) deep = Math.min(deep, T.ground(at(s).x, at(s).z));
    assert(deep > -0.45 && T.ford[1] - T.ford[0] < 11, `${id}: the ford is ${(-deep).toFixed(2)} m deep and ${(T.ford[1] - T.ford[0]).toFixed(1)} m wide`);
  }
  // everything there is to see can be seen from the path, and is not in the water, unless it belongs there
  assert(T.places.length >= 9 && new Set(T.places.map((p) => p.what)).size === T.places.length, `${id}: at least nine different things to see`);
  for (const q of T.places) {
    assert(H.SIGHTS[q.what], `${id}: what is a ${q.what}?`);
    const near = Math.min(...T.along.map((p) => Math.hypot(p.x - q.x, p.z - q.z)));
    assert(near > 4 && near < (H.SIGHTS[q.what].far ? 85 : 24), `${id}: the ${q.what} is ${near.toFixed(0)} m from the path`);
    assert(['heron', 'seal', 'sail'].includes(q.what) || T.ground(q.x, q.z) > 0.05, `${id}: the ${q.what} is in the water`);
  }
  // two rides are not the same, and one seed always is
  const about = (seed) => H.makeTrail(id, seed).sights.map((q) => q.what).join();
  assert(about(3) === about(3) && new Set([1, 2, 3, 4, 5, 6].map(about)).size > 3, `${id} is always the same`);

  const seen = { 0.1: 0, 0.9: 0 };
  const times = [];
  for (const horse of [...H.HORSES, { ...H.HORSES[0], schooling: 0, trust: 0, talent: { bold: 0, jump: 0.1, pace: 0.5 } }]) for (const skill of [0.1, 0.9]) for (const seed of [1, 2]) {
    let sunk = 0;
    const r = hack({ trail: id, seed, horse, skill, each: ({ horse: h, trail }) => {
      for (const e of h.events) if (e.type === 'hoof') sunk = Math.max(sunk, Math.abs(e.y - trail.ground(e.x, e.z)));
    } });
    assert(r.out.done, `${id}: ${horse.name} never came home (skill ${skill}, seed ${seed}): ${r.out.s.toFixed(0)} of ${path.length} m`);
    assert(r.most.off < H.makeTrail(id, 1).VERGE + 1.5, `${id}: ${r.most.off.toFixed(1)} m from the path`);
    assert(sunk < 0.02, `${id}: a hoof ${sunk.toFixed(2)} m off the ground`);
    assert(!T.ford || r.out.water, `${id}: the water was never noticed`);
    seen[skill] += r.out.seen.length;
    times.push(r.out.time);
  }
  assert(seen[0.9] > seen[0.1] * 1.6, `${id}: looking about is worth it: ${JSON.stringify(seen)}`);
  say(`${T.name}: ${path.length} m, ${Math.min(...times).toFixed(0)} to ${Math.max(...times).toFixed(0)} s, steepest ${(steep * 100).toFixed(0)}%; ${seen[0.1]} and ${seen[0.9]} things seen by a poor and a good rider`);
}

assert(Object.keys(H.TRAILS).length >= 3);
assert(Object.values(H.TRAILS).some((t) => t.at === 0), 'one trail is open from the start');
for (const what of Object.keys(H.SIGHTS)) assert(Object.values(H.TRAILS).some((t) => t.sights.some(([q]) => q === what)), `there is no ${what} anywhere`);

// ---------------------------------------------------------------- left to itself
for (const id of Object.keys(H.TRAILS)) {
  if (only && only !== id) continue;
  // turned off the path and ridden hard at the trees, or the sea: it turns back by itself
  const { Moves, bonesOf } = require('./hock-jumper.cjs');
  const trail = H.makeTrail(id, 1);
  for (const way of [-1, 1]) {
    const horse = Moves.create({ bones: bonesOf(), x: trail.start.x, z: trail.start.z, heading: trail.start.h, seed: 2, ground: trail.ground });
    const rider = H.rider(horse, { ...H.HORSES[1], ring: { long: 1e4, wide: 1e4 } });
    const out = H.outing(horse, rider, trail, H.HORSES[1]);
    let off = 0;
    for (let t = 0; t < 40; t += 1 / 60) {
      if (t > 0.5 && rider.gait < 3) rider.faster();
      rider.step(1 / 60, { steer: way });
      out.before(1 / 60);
      horse.step(1 / 60);
      out.after(1 / 60);
      off = Math.max(off, Math.min(...trail.along.map((p) => Math.hypot(p.x - horse.at.x, p.z - horse.at.z))));
    }
    assert(off < 15, `${id}: steering ${way} all the time ends ${off.toFixed(1)} m from the path`);
  }
}
if (!only || only === 'shore') {
  // along the beach: a horse kept to the left canters through the shallows, never deep, and does not mind
  const { Moves, bonesOf } = require('./hock-jumper.cjs');
  const trail = H.makeTrail('shore', 1);
  const at = trail.path.at(155);
  const horse = Moves.create({ bones: bonesOf(), x: at.x, z: at.z, heading: at.h, seed: 2, ground: trail.ground });
  const rider = H.rider(horse, { ...H.HORSES[0], ring: { long: 1e4, wide: 1e4 } });
  const out = H.outing(horse, rider, { ...trail, start: { ...at, s: 155 }, logs: [] }, H.HORSES[0]);
  const news = [];
  let deep = 0;
  for (let t = 0; t < 14; t += 1 / 60) {
    if (rider.gait < 3) rider.faster();
    const to = trail.path.at(out.s + 8);
    const [x, z] = [to.x - Math.sin(to.h) * 4.6, to.z - Math.cos(to.h) * 4.6];
    const a = H.near(Math.atan2(-(z - horse.at.z), x - horse.at.x) - horse.at.heading);
    rider.step(1 / 60, { steer: Math.max(-1, Math.min(1, a * 4)) });
    out.before(1 / 60);
    horse.step(1 / 60);
    out.after(1 / 60);
    news.push(...out.news.map((n) => n.kind));
    deep = Math.max(deep, -trail.ground(horse.at.x, horse.at.z));
  }
  assert(news.includes('splash') && !news.includes('balk'), `a canter through the shallows: ${news}`);
  assert(deep > 0.03 && deep < 0.35, `the water is ${deep.toFixed(2)} m deep`);
  assert(!news.includes('ford'), 'the sea is not a stream');
}
if (!only || only === 'brook') {
  // a horse that trusts nobody still gets over the water and past a log
  const r = hack({ seed: 5, horse: { ...H.HORSES[0], trust: 0, schooling: 0, talent: { bold: 0, jump: 0, pace: 0.5 } }, skill: 0, pace: 4 });
  assert(r.out.done && r.out.water === 'balk' && r.out.crossed, 'the least willing horse gets home too');
  say(`the least willing horse: ${r.out.time.toFixed(0)} s, ${r.out.jumped.size} logs jumped, ${r.out.stopped.size} walked round`);
}
