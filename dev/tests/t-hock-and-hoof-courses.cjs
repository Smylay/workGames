// Hock and Hoof's show jumping in Node: courses that fit, jumps that go as they were ridden, and rounds that always end.
const assert = require('assert');
const { jump, H, Moves, bonesOf, DT } = require('./hock-jumper.cjs');
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const say = (...a) => console.log('[hock-courses]', ...a);
const { RING } = H;

// ---------------------------------------------------------------- courses
const all = H.COURSES.map((c) => H.makeCourse(c));
for (const level of [1, 2, 3, 4]) for (let seed = 1; seed <= 12; seed++) all.push(H.makeCourse({ level, seed }));
for (const c of all) {
  const L = H.LEVELS[c.level];
  const what = `${c.name} ${c.level}/${c.seed}`;
  assert.strictEqual(c.fences.length, L.fences, `${what} has ${c.fences.length} fences`);
  assert.deepStrictEqual(c.bad, [], `${what} cannot be ridden`);
  c.fences.forEach((f, i) => {
    assert(f.h >= L.from - 0.001 && f.h <= Math.min(L.to, H.FENCES[f.type].most) + 0.001, `${what}: fence ${i + 1} is ${f.h} m`);
    c.fences.slice(i + 1).forEach((o) => assert(Math.hypot(f.x - o.x, f.z - o.z) > 5.5, `${what}: two fences stand together`));
    for (const side of [-1, 1]) {
      const [x, z] = [f.x - Math.sin(f.turn) * side * H.HALF_FENCE, f.z - Math.cos(f.turn) * side * H.HALF_FENCE];
      assert(Math.abs(x) < RING.long - 0.6 && Math.abs(z) < RING.wide - 0.6, `${what}: fence ${i + 1} stands in the rail`);
    }
    // the way round goes over the middle of it, square
    const p = c.path.at(c.at[i]);
    assert(Math.hypot(p.x - f.x, p.z - f.z) < 0.05 && Math.abs(H.near(p.h - f.turn)) < 0.01, `${what}: the way misses fence ${i + 1}`);
  });
  for (let s = 0; s < c.at[c.at.length - 1]; s += 0.5) {
    const p = c.path.at(s);
    assert(Math.abs(p.x) < RING.long - 1.6 && Math.abs(p.z) < RING.wide - 1.6, `${what}: the way goes through the rail`);
    assert(Math.abs(p.k) < 1 / 6.9, `${what}: a bend too tight for a canter`);
  }
}
assert.deepStrictEqual(H.makeCourse({ level: 3, seed: 5 }).fences, H.makeCourse({ level: 3, seed: 5 }).fences, 'the same seed gives the same course');
say(`${all.length} courses fit`);

// ---------------------------------------------------------------- how a fence goes
const old = { schooling: 0.85, trust: 0.8, talent: {} };
const green = { schooling: 0.15, trust: 0.3, talent: {} };
const up = { type: 'upright', h: 0.9 };
assert.strictEqual(H.meet(old, up, {}).kind, 'clear');
assert.strictEqual(H.meet(old, up, { misfit: 0.6 }).kind, 'clear', 'an old hand makes up a poor stride');
assert.notStrictEqual(H.meet(green, up, { misfit: 0.8 }).kind, 'clear', 'a green one does not');
assert.strictEqual(H.meet(green, up, { misfit: 0.8 }).why, 'long');
assert.strictEqual(H.meet(green, up, { misfit: -0.8 }).why, 'deep');
const wall = { type: 'wall', h: 1.3 };
assert.strictEqual(H.meet(old, wall, { v: 4 }).why, 'slow');
assert.notStrictEqual(H.meet(old, wall, { v: 4 }).kind, 'clear', 'too slow for a big wall');
assert.strictEqual(H.meet(green, wall, { v: 3.5 }).kind, 'refuse', 'and a horse that does not trust her stops');
assert(H.meet(old, up, { angle: 0.7 }).trouble > H.meet(old, up, { angle: 0.3 }).trouble);
const high = { type: 'upright', h: 1.3 };
assert.notStrictEqual(H.meet({ ...old, talent: { jump: 0 } }, high, {}).kind, 'clear', '1.3 m is too much for a poor jumper');
assert.strictEqual(H.meet({ ...old, talent: { jump: 0.9 } }, high, {}).kind, 'clear');
assert(H.scope(old, 1) < H.scope(old, 0), 'a tired horse jumps lower');

// ---------------------------------------------------------------- rounds
const N = 6;
const round = (level, horse, skill) => Array.from({ length: N }, (_, i) => jump({ level, seed: i + 1, horse: H.HORSES[horse], skill }));
const easy = [0, 1].map((k) => round(1, 0, k));
const hard = [0, 0.5, 1].map((k) => round(3, 1, k));
for (const r of [...easy, ...hard].flat()) {
  assert(r.done, `a round on ${r.course.name} ${r.course.seed} never ended`);
  assert.strictEqual(r.marks.length, r.course.fences.length, 'every fence has its line on the sheet');
  assert.strictEqual(r.faults % 4, 0);
}
const faults = (rs) => mean(rs.map((r) => r.total));
say(`Novice on a green horse: ${easy.map((r) => faults(r).toFixed(1)).join(', ')} faults; County on a steady one: ${hard.map((r) => faults(r).toFixed(1)).join(', ')}`);
assert(easy[1].every((r) => r.total === 0), 'a good rider goes clear round the smallest courses');
assert(faults(easy[0]) < 12, 'and a poor one gets round');
assert(faults(hard[0]) > faults(hard[2]) + 2 && faults(hard[1]) >= faults(hard[2]) - 1, 'seeing a stride is worth something');
const green3 = faults(round(3, 0, 0.5));
assert(green3 > faults(hard[1]), `a green horse gets more faults than a steady one: ${green3}`);

// ---------------------------------------------------------------- what the player can do wrong
const course = H.makeCourse(H.COURSES[0]);
const ride = (from, { gait = 3, steer = () => 0, secs = 12, on = course } = {}) => {
  const horse = Moves.create({ bones: bonesOf(), x: from.x, z: from.z, heading: from.h, seed: 4 });
  const rider = H.rider(horse, H.HORSES[1]);
  const r = H.jumper(horse, rider, on, { ...H.HORSES[1], seed: 3 });
  const news = [];
  let least = 9;
  rider.ask(gait);
  for (let t = 0; t < secs; t += DT) {
    rider.step(DT, { steer: steer(horse, t) });
    r.before(DT);
    horse.step(DT);
    r.after(DT);
    news.push(...r.news);
    if (horse.doing !== 'jump') for (const f of on.fences) {
      const [a, c] = H.seen(f, horse.at.x, horse.at.z);
      if (Math.abs(c) < H.HALF_FENCE) least = Math.min(least, Math.abs(a));
    }
  }
  return { news, least, horse, round: r };
};
const [first, second] = course.fences;
const before = (f, d, way = 1, aside = 0) => ({ x: f.x - Math.cos(f.turn) * d * way - Math.sin(f.turn) * aside, z: f.z + Math.sin(f.turn) * d * way - Math.cos(f.turn) * aside, h: H.near(f.turn + (way < 0 ? Math.PI : 0)) });
// a fence in canter is jumped, in walk it is not
assert.strictEqual(ride(before(first, 14)).news[0].kind, 'clear');
const slow = ride(before(first, 8), { gait: 1 });
assert(!slow.news.length && slow.least > 0.55 && slow.horse.speed < 0.2, `a walk ends in front of it, ${slow.least.toFixed(2)} m away`);
// straight at the wrong one: jumped, and 4 faults
const wrong = ride(before(second, 14));
assert(wrong.news[0].wrong && wrong.round.faults === 4 && wrong.round.next === 0, 'the wrong fence is 4 faults');
const back = ride(before(first, 14, -1));
assert(back.news[0].wrong && /wrong way/.test(back.news[0].note), 'so is the right one from the wrong side');
// turning past a fence never jumps it, and nothing goes through a fence
let past = 0;
for (let i = 0; i < 24; i++) {
  const f = course.fences[1 + (i % 5)];
  const from = before(f, 9, i % 2 ? 1 : -1, ((i % 7) - 3) * 0.8);
  const way = i % 3 ? 1 : -1;
  const got = ride(from, { gait: 3, steer: (h, t) => (t > 1.1 ? way : 0), secs: 4 });
  past += got.news.length;
  assert(got.least > 0.4, `through fence ${1 + (i % 5) + 1}: ${got.least}`);
}
assert(past <= 4, `${past} of 24 fences jumped by turning past them`);
say('stops, wrong fences and turning past all behave');
// a hopeless round on a hopeless horse still ends
const lost = jump({ level: 4, seed: 1, horse: { ...H.HORSES[0], schooling: 0, trust: 0 }, skill: 0 });
assert(lost.done && lost.time < lost.course.allowed * 2.7, `it went on for ${lost.time.toFixed(0)} s`);
console.log('PASS hock-courses');
