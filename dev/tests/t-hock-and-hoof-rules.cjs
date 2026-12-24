// Hock and Hoof's rules in Node: the figures join up and stay in the ring, tests differ, marks are fair, a better rider
// scores more, no horse goes through the fence, and schooling can be felt. The riding is done by hock-rider.cjs.
const assert = require('assert');
const { ride, H, Moves, bonesOf, DT } = require('./hock-rider.cjs');
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const { RING } = H;
const say = (...a) => console.log('[hock-rules]', ...a);

// ---------------------------------------------------------------- figures
const side = RING.wide - RING.inset;
for (const rein of [1, -1]) for (const figure of Object.keys(H.FIGURES).filter((f) => f !== 'finish')) {
  const test = H.build([[figure, 'trot']], { rein });
  const e = test.path.at(test.figures[0].to);
  assert(Math.abs(Math.abs(e.x) - H.GATE) < 0.01 && Math.abs(Math.abs(e.z) - side) < 0.01, `${figure} ends at ${e.x}, ${e.z}, not at a letter of a long side`);
  // facing along the side it is on, away from the letter behind it
  assert(Math.abs(Math.sin(e.h)) < 0.001 && Math.sign(Math.cos(e.h)) === -Math.sign(e.x), `${figure} ends facing ${e.h}`);
  let last = null;
  for (const p of test.dots) {
    assert(Math.abs(p.x) < RING.long - 1.45 && Math.abs(p.z) < RING.wide - 1.45, `${figure} goes too near the fence`);
    if (last) assert(Math.hypot(p.x - last.x, p.z - last.z) < 0.2501 && Math.abs(H.near(p.h - last.h)) < 0.06, `${figure} has a break in it`);
    last = p;
  }
  const X = test.path.at(test.halt);
  assert(Math.hypot(X.x, X.z) < 0.01, 'the test ends at X');
}
say('every figure joins the next, on both reins');

// ---------------------------------------------------------------- tests
for (const grade of [1, 2, 3]) {
  const keys = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const t = H.makeTest({ grade, seed });
    keys.add(t.key);
    const kinds = t.figures.map((f) => f.figure).filter((f) => f !== 'large');
    assert.strictEqual(new Set(kinds).size, kinds.length, `a figure comes twice: ${t.key}`);
    assert.notStrictEqual(H.makeTest({ grade, seed, not: t.key }).key, t.key, 'the same test twice in a row');
    if (grade === 1) assert(!t.pace.some((p) => p.gait === 'canter' || p.stride), 'canter or strides in the first grade');
    for (const p of t.pace) {
      if (p.gait !== 'canter' || p.stride < 0) continue;
      // no bend that a horse cannot make at the pace asked for
      const until = (t.pace.find((q) => q.s > p.s) || { s: t.halt }).s;
      for (let s = p.s; s < until; s += 0.5) {
        const { k } = t.path.at(s);
        const v = H.speedOf('canter', p.stride);
        assert(Math.abs(k) < 1e-6 || 1 / Math.abs(k) > (v * v) / 6, `${t.key}: too tight at ${s.toFixed(0)} m`);
      }
    }
  }
  assert(keys.size >= (grade === 1 ? 12 : 30), `only ${keys.size} different tests`);
  say(`${H.GRADES[grade].name}: ${keys.size} different tests in 60`);
}

// ---------------------------------------------------------------- marks, for a horse moved along by hand
function slide(test, { from = 0, stop = true, skip = null, wide = 0, gait = null } = {}) {
  const judge = H.judge(test);
  let still = 0;
  for (let s = from; !judge.done && still < 3; ) {
    const halt = stop && s >= test.halt;
    const p = test.path.at(s);
    const want = test.paceAt(Math.max(0.01, s));
    const g = halt ? 'halt' : gait && want.gait !== 'halt' ? gait : want.gait === 'halt' ? 'trot' : want.gait;
    judge.step(0.02, { x: p.x - Math.sin(p.h) * wide, z: p.z - Math.cos(p.h) * wide, heading: p.h, gait: g, speed: H.speedOf(g, want.stride), pace: 1 });
    if (halt || s >= test.path.length) still += 0.02;
    else s += Math.max(1, H.speedOf(g, want.stride)) * 0.02;
    if (skip && s > skip[0] && s < skip[1]) s = skip[1];
  }
  return judge;
}
for (const grade of [1, 2, 3]) for (const seed of [1, 2, 3, 4]) {
  const test = H.makeTest({ grade, seed });
  const best = slide(test);
  assert(best.done && best.score === 100, `a perfect ride gets ${best.score}: ${JSON.stringify(best.marks.filter((m) => m.mark < 10))}`);
  assert.strictEqual(best.marks.length, test.figures.length + test.changes.length, 'one mark for each figure and each change of pace');
  const off = slide(test, { wide: 0.9 });
  assert(off.score < 90 && off.score > 40, `0.9 m off the line all the way gets ${off.score}`);
  assert(slide(test, { gait: 'walk' }).score < 72, 'walking a trotting test costs marks');
}
{
  const test = H.build([['circle20', 'trot'], ['large', 'trot']]);
  Object.assign(test, { good: 0.25, bad: 2.4, late: 0.8 });
  // missing out the circle: straight on at B, where the line meets itself again
  const cut = slide(test, { skip: [6 + H.GATE + 0.5, 6 + H.GATE + 62.6] });
  const circle = cut.marks.find((m) => /circle/.test(m.name));
  assert(circle.mark < 7 && circle.note === 'Left the line', `leaving out the circle gets ${circle.mark}: ${circle.note}`);
  const past = slide(test, { stop: false });
  assert(past.done && past.marks[past.marks.length - 1].note === 'Went past', 'riding on past X ends the test');
}
say('marks: 100 for a perfect ride, less for wide, wrong pace, cutting out a circle and riding past X');

// ---------------------------------------------------------------- a better rider scores more, with every horse
const seeds = [1, 2, 3, 4];
for (const [grade, which] of [[1, 0], [2, 1], [3, 2]]) {
  const horse = H.HORSES[which];
  const at = (skill, help) => seeds.map((seed) => ride({ grade, seed, horse, skill, help }));
  const [poor, fair, good] = [at(0, 'none'), at(0.5, 'some'), at(1, 'some')];
  for (const j of [...poor, ...fair, ...good]) {
    assert(j.done, `${horse.name}: a test never ended`);
    assert(j.seconds > 60 && j.seconds < 230, `${horse.name}: a test took ${j.seconds.toFixed(0)} s`);
  }
  const m = [poor, fair, good].map((a) => mean(a.map((j) => j.score)));
  say(`${H.GRADES[grade].name} on ${horse.name}: ${m.map((v) => v.toFixed(0)).join(', ')} for a poor, a fair and a good rider`);
  assert(m[0] + 3 < m[1] && m[1] + 1.5 < m[2], 'a better rider scores more');
  assert(m[0] > 50 && m[2] > 86, 'kind to a beginner, and a good rider can do well');
}

// ---------------------------------------------------------------- the fence
let least = 9;
let steered = 0;
let total = 0;
for (let i = 0; i < 24; i++) {
  const rnd = H.dice(i + 3);
  const horse = Moves.create({ bones: bonesOf(), x: (rnd() - 0.5) * 40, z: (rnd() - 0.5) * 20, heading: rnd() * 6.28, seed: i + 1 });
  const rider = H.rider(horse, H.HORSES[i % 3]);
  rider.ask(1 + (i % 4));
  let steer = 0;
  let hold = 0;
  let stuck = 0;
  for (let t = 0; t < 25; t += DT) {
    if ((hold -= DT) < 0) {
      hold = 0.3 + rnd() * 2;
      steer = i % 2 ? 0 : [-1, 0, 1][Math.floor(rnd() * 3)];
    }
    rider.step(DT, { steer });
    horse.step(DT);
    least = Math.min(least, RING.long - Math.abs(horse.at.x), RING.wide - Math.abs(horse.at.z));
    stuck = horse.speed < 0.9 && t > 3 ? stuck + DT : 0;
    assert(stuck < 2.5, `ride ${i}: stuck at the fence`);
  }
}
assert(least > 0.55, `a horse came within ${least.toFixed(2)} m of the rail`);
for (const seed of [1, 2]) {
  ride({ grade: 3, seed, horse: H.HORSES[1], skill: 0.8, each: ({ rider }) => (total++, (steered += rider.held ? 1 : 0)) });
}
assert(steered / total < 0.04, `the game steers ${((100 * steered) / total).toFixed(1)}% of the time in a decent ride`);
say(`the fence holds: ${least.toFixed(2)} m at the nearest`);

// ---------------------------------------------------------------- schooling can be felt
const answer = (schooling) => {
  const horse = Moves.create({ bones: bonesOf(), x: -20, z: 0 });
  const rider = H.rider(horse, { schooling, pace: 1 });
  rider.ask(2);
  for (let t = 0; t < 3; t += DT) rider.step(DT, {}), horse.step(DT);
  rider.faster();
  let took = 0;
  while (horse.gait !== 'canter' && took < 5) rider.step(DT, {}), horse.step(DT), (took += DT);
  return { took, tight: rider.tightest(3.4) };
};
const [green, old] = [answer(0.1), answer(0.9)];
assert(green.took > old.took + 0.3 && green.tight > old.tight * 1.15, `schooling is not felt: ${JSON.stringify([green, old])}`);
assert(H.learn(0.5, 90) > H.learn(0.5, 60) && H.learn(0.5, 20) === 0.5 && H.learn(0.99, 100) <= 1, 'good tests teach more, bad ones do no harm');
say(`trot to canter takes ${green.took.toFixed(2)} s on a green horse, ${old.took.toFixed(2)} s on a schooled one`);
