// Rally's tyres on bumps, in Node: does each one stand on the ground the way a real tyre does, does the recorder count
// right, and does the car keep its wheels down on the rough road. About 15 seconds.
//   node dev/tests/rally-contact.cjs prints the numbers themselves.
const assert = require('assert');
const os = require('os');
const { execFile } = require('child_process');
const B = require('./rally-bench.cjs');
const { measure, lane, TYRES } = require('./rally-contact.cjs');
const { Rally } = B;
const say = (...a) => console.log('[rally-contact]', ...a);
const between = (v, a, b, what) => assert(v >= a && v <= b, `${what}: ${v.toFixed(3)}, wanted ${a} to ${b}`);
const world = (shape) => Object.assign(B.flat('hardpack'), { long: () => 0, short: shape });

// This file starts itself again for the drives at the end, to run them side by side.
if (process.argv[2] === 'drive') {
  const m = measure({ kmh: 60, skill: +process.argv[3] });
  console.log(`DRIVE ${JSON.stringify({ off: m.run.off, resets: m.run.resets, finished: m.run.finished, sections: m.sections })}`);
  return;
}
/** Over a row of jumps after one tap on the steering, at 13 speeds: how far sideways does the car get each time? */
if (process.argv[2] === 'jump') {
  const surface = process.argv[3];
  const { rough } = Rally.SURFACES[surface];
  const height = Rally.ROUGH.whoops.make(70, 3.6, Rally.dice(5));
  const ease = (t) => Math.max(0, Math.min(1, t));
  const ground = B.flat(surface);
  ground.long = (x, z) => Rally.longBumps(x, z, rough);
  ground.short = (x, z) => Rally.shortBumps(x, z, rough) + (x > 20 && x < 90 ? height(x - 20, z) * ease((x - 20) / 3) * ease((90 - x) / 3) : 0);
  const slides = [];
  for (let kmh = 50; kmh <= 98; kmh += 4) {
    const rig = B.setUp(surface, { kmh, ground });
    rig.car.z = 0;
    let most = 0;
    B.run(rig, 110 / (kmh / 3.6), (t, c) => ({ steer: t > 0.6 && t < 0.9 ? 1 : 0, throttle: ease((kmh / 3.6 - c.speed) * 0.4 + 0.18) }), (t, c) => void (t > 1.2 && c.speed > 5 && (most = Math.max(most, Math.abs(c.slide * B.DEG)))));
    slides.push(most);
  }
  console.log(`JUMP ${JSON.stringify(slides)}`);
  return;
}

// ---------------------------------------------------------------- one obstacle at walking pace, against a round wheel
// How high the middle of a hard round wheel has to be so that it just touches the ground.
const R = Rally.SPEC.wheel;
function round(shape, x) {
  let top = -Infinity;
  for (let a = -0.3; a <= 0.3; a += 0.004) top = Math.max(top, shape(x + a, 0) - (R - Math.sqrt(R * R - a * a)));
  return top;
}
const hub = (car, w) => car.y + car.f[1] * w.bx + car.u[1] * (car.hang[w.axle] + w.s) + car.r[1] * w.bz;
const THINGS = {
  'a plank 4 cm high': (x) => (Math.abs(x - 6) < 0.05 ? 0.04 : 0),
  'a hole 10 cm long': (x) => (Math.abs(x - 6) < 0.05 ? -0.1 : 0),
  'a hole 40 cm long': (x) => (Math.abs(x - 6) < 0.2 ? -0.1 : 0),
  'a hump 1 m long': (x) => (Math.abs(x - 6) < 0.5 ? 0.04 * (1 + Math.cos((x - 6) * Math.PI * 2)) : 0),
};
for (const [name, shape] of Object.entries(THINGS)) {
  const rig = { car: B.setUp('hardpack', { kmh: 4, ground: world(shape) }).car };
  let rest = null;
  const got = [0, 0];
  const want = [0, 0];
  B.run(rig, 14, () => ({ throttle: Math.max(0, Math.min(0.6, (0.8 - rig.car.forward) * 1.5 + 0.05)), brake: rig.car.forward > 1 ? 0.25 : 0 }), (t, c) => {
    const x = c.x + c.spec.front;
    if (x > 5 && rest === null) rest = hub(c, c.wheels[0]);
    if (x < 5.2) return false;
    const up = hub(c, c.wheels[0]) - rest;
    const hard = round(shape, x);
    got[0] = Math.min(got[0], up);
    got[1] = Math.max(got[1], up);
    want[0] = Math.min(want[0], hard);
    want[1] = Math.max(want[1], hard);
    return x > 6.8;
  });
  for (const i of [0, 1]) between(got[i], want[i] - 0.012, want[i] + 0.012, `${name}: ${i ? 'highest' : 'lowest'} point of the wheel`);
  say(`${name}: the wheel goes from ${(got[0] * 100).toFixed(1)} to ${(got[1] * 100).toFixed(1)} cm, a round one ${(want[0] * 100).toFixed(1)} to ${(want[1] * 100).toFixed(1)}`);
}

// ---------------------------------------------------------------- the recorder, against a car made up for it
{
  const wheel = () => ({ load: 0, down: false, deep: false, g: { i: 1 } });
  const car = { spec: Rally.SPEC, speed: 10, lift: 1, wheels: [wheel(), wheel(), wheel(), wheel()] };
  const rec = Rally.makeRecorder(car, (i) => (i ? 'here' : null));
  const rest = rec.strips.rest;
  between(rest.reduce((a, b) => a + b, 0), 13500, 13800, 'the four resting loads');
  // The front left tyre is in the air for a tenth of every second, twice 50 ms; the others stand still at rest.
  for (let k = 0; k < 2000; k++) {
    car.wheels.forEach((w, i) => {
      const up = i === 0 && k % 500 >= 200 && k % 500 < 250;
      Object.assign(w, { down: !up, load: up ? 0 : rest[i] });
    });
    rec.step();
  }
  const [a, b] = rec.report('here');
  between(a.down, 0.899, 0.901, 'time on the ground');
  between(a.hop, 0.0495, 0.0505, 'the longest hop');
  assert.strictEqual(a.hops, 4, 'hops');
  between(a.spread, 0.315, 0.318, 'load spread'); // the root of a tenth
  between(a.speed, 35.9, 36.1, 'speed');
  between(rec.lately(0), 0.89, 0.91, 'the last seconds');
  assert(b.down === 1 && b.spread < 1e-6 && b.hops === 0, 'a tyre that stands still is not counted as standing still');
  for (const w of car.wheels) w.g.i = 0;
  rec.step();
  for (const w of car.wheels) w.g.i = 1;
  rec.step();
  between(rec.report('here')[0].time, 0, 0.002, 'a section that is driven again starts again');
  say('the recorder counts right');
}

// ---------------------------------------------------------------- flat ground: every tyre stays down, bumps cost speed
{
  const flat = lane('washboard', 60, { height: () => 0 });
  for (const [i, q] of flat.tyres.entries()) assert(q.down === 1 && q.spread < 0.2, `flat road: the ${TYRES[i]} tyre is down ${q.down}, spread ${q.spread}`);
  const roll = (shape) => {
    const rig = { car: B.setUp('hardpack', { kmh: 60, ground: world(shape) }).car };
    B.run(rig, 3, () => ({}));
    return rig.car.speed * 3.6;
  };
  const smooth = roll(() => 0);
  const rough = roll((x) => 0.02 * Math.sin((x * Math.PI * 2) / 0.6));
  assert(rough < smooth - 1, `rolling out on washboard ends at ${rough} km/h, on a flat road at ${smooth}`);
  say(`rolling out for 3 s from 60 km/h: ${smooth.toFixed(1)} km/h on a flat road, ${rough.toFixed(1)} on washboard`);
}

// ---------------------------------------------------------------- washboard: worst at a slow speed, smooth when fast
{
  const at = Object.fromEntries([12, 30, 90].map((kmh) => [kmh, lane('washboard', kmh)]));
  const mean = (o, k) => o.tyres.reduce((s, q) => s + q[k], 0) / 4;
  say(`washboard, load spread and body shake: ${Object.entries(at).map(([k, o]) => `${k} km/h ${mean(o, 'spread').toFixed(2)}, ${o.ride.toFixed(2)} g`).join('; ')}`);
  assert(at[30].ride > at[12].ride * 1.3 && at[30].ride > at[90].ride * 1.3, 'the body should shake most somewhere in the middle: slower and faster are both calmer');
}

// ---------------------------------------------------------------- the rough road, driven at 60 km/h
// Least share of the time on the ground, over the four tyres and all drives, and the least for the worst tyre.
const LEAST = {
  washboard: [0.92, 0.87],
  potholes: [0.88, 0.84],
  ruts: [0.98, 0.96],
  twist: [0.82, 0.77],
  stones: [0.92, 0.88],
  whoops: [0.52, 0.45], // these are jumps
  broken: [0.9, 0.85],
  ripples: [0.78, 0.73],
};
const jobs = [...['hardpack', 'gravel', 'snow', 'tarmac'].map((id) => ['jump', id]), ...[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((skill) => ['drive', skill])];
const got = { JUMP: [], DRIVE: [] };
let next = 0;
let left = jobs.length;
function work() {
  const job = jobs[next++];
  if (!job) return;
  execFile(process.execPath, [__filename, ...job], (error, stdout, stderr) => {
    const line = /^(JUMP|DRIVE) (.*)$/m.exec(stdout);
    if (error || !line) {
      console.log(`[rally-contact] FAILED: ${job.join(' ')}: ${stderr || stdout}`);
      process.exitCode = 1;
    } else got[line[1]].push(JSON.parse(line[2]));
    if (!--left && !process.exitCode) check();
    work();
  });
}
function check() {
  // Steering into the small slide of a car in the air is what used to throw it about when it came down: 14° and 67° then.
  const slides = got.JUMP.flat();
  const mean = slides.reduce((a, b) => a + b, 0) / slides.length;
  say(`a tap on the steering and then a row of jumps, ${slides.length} runs: ${mean.toFixed(1)}° sideways on average, ${Math.max(...slides).toFixed(0)}° at most`);
  assert(mean < 10 && slides.filter((v) => v > 25).length < 2, 'jumps throw the car round');

  const runs = got.DRIVE;
  assert(runs.every((r) => r.finished), 'every drive reaches the finish');
  for (const [id, [all, worst]] of Object.entries(LEAST)) {
    const tyres = [0, 1, 2, 3].map((i) => runs.reduce((s, r) => s + r.sections[id][i].down, 0) / runs.length);
    const share = tyres.reduce((a, b) => a + b) / 4;
    say(`${id.padEnd(10)} on the ground ${(share * 100).toFixed(1)}%  (${tyres.map((v, i) => `${TYRES[i]} ${(v * 100).toFixed(0)}`).join(', ')})`);
    assert(share >= all, `${id}: the tyres are on the ground ${(share * 100).toFixed(1)}% of the time, wanted ${all * 100}%`);
    assert(Math.min(...tyres) >= worst, `${id}: one tyre is down only ${(Math.min(...tyres) * 100).toFixed(1)}% of the time`);
  }
  const off = runs.reduce((s, r) => s + r.off, 0) / runs.length;
  say(`${runs.length} drives over the rough road at 60 km/h: off the road ${off.toFixed(1)} s each, ${runs.reduce((s, r) => s + r.resets, 0)} resets`);
  assert(off < 4, 'the rough road cannot be driven');
}
for (let i = 0; i < Math.max(2, os.cpus().length - 1); i++) work();
