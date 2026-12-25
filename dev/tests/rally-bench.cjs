// Rally on the test bench: put the car on endless flat ground of one surface, do what a road tester does, measure it.
//   node dev/tests/rally-bench.cjs            the table for every surface
//   node dev/tests/rally-bench.cjs gravel     one surface, with more detail
// t-rally-physics.cjs checks the same numbers against ranges for a real car.
const path = require('path');
for (const f of ['surfaces', 'car', 'contact', 'stage', 'driver']) require(path.join(__dirname, '../../games/rally', `${f}.js`));
const Rally = globalThis.Rally;
const { SURFACES, PICK, DT } = Rally;
const KMH = 3.6;
const DEG = 180 / Math.PI;

/** Endless ground: one surface (or one on each side of z = 0), flat or sloping, smooth or bumpy. */
function flat(id, { bumpy = false, slope = 0, right = id } = {}) {
  const ny = 1 / Math.hypot(1, slope);
  const ground = (x, z, out) => {
    Rally.blend(out.surface, SURFACES[z > 0 ? right : id], SURFACES[id], 0);
    out.h = x * slope;
    out.nx = -slope * ny;
    out.ny = ny;
    out.nz = 0;
    return out;
  };
  if (bumpy) {
    ground.long = (x, z, out) => Rally.longBumps(x, z, out.surface.rough);
    ground.short = (x, z, out) => Rally.shortBumps(x, z, out.surface.rough);
  }
  return ground;
}

/** A car on a surface with a driver, already rolling at `kmh`. */
function setUp(id, { kmh = 0, bumpy = false, slope = 0, right, steering = 'full', feet = 'full', gears = 'auto', spec, ground } = {}) {
  const car = Rally.makeCar(ground || flat(id, { bumpy, slope, right }), spec);
  car.place(0, right ? 0 : 0.5, 0);
  const driver = Rally.makeDriver(car, { steering, feet, gears });
  const v = kmh / KMH;
  car.vx = v;
  car.forward = car.speed = v;
  for (const w of car.wheels) w.spin = v / 0.315;
  if (v > 3) {
    let g = 5;
    while (g > 1 && car.rpmIn(g) < 4300) g--;
    car.gear = car.gearTo = g;
    car.engine = car.wheels[0].spin * car.spec.gears[g + 1];
    car.boost = 0.4;
  }
  return { car, driver };
}

/** Drive for `seconds`. keys(t, car) returns what is pressed; watch(t, car) can return true to stop. */
function run({ car, driver }, seconds, keys, watch) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    car.step(driver ? driver.step(keys(t, car)) : keys(t, car));
    if (watch && watch(t, car) === true) return t;
  }
  return seconds;
}

function sprint(id, to = 100, o = {}) {
  const rig = setUp(id, o);
  run(rig, 0.6, () => ({})); // settle
  const from = rig.car.x;
  const t = run(rig, 60, () => ({ throttle: 1 }), (_, c) => c.forward * KMH >= to);
  return { t, d: rig.car.x - from, reached: rig.car.forward * KMH >= to - 0.1 };
}

function stop(id, from = 100, o = {}) {
  const rig = setUp(id, { kmh: from, ...o });
  run(rig, 0.4, () => ({}));
  rig.car.vx = from / KMH;
  const x = rig.car.x;
  const t = run(rig, 40, () => ({ brake: 1 }), (_, c) => c.speed < 0.3);
  return { t, d: rig.car.x - x, yaw: rig.car.heading * DEG };
}

/** The most the car can pull round a circle: wind the steering on slowly at a steady speed and take the best second. */
function corner(id, kmh = 60, o = {}) {
  const rig = setUp(id, { kmh, ...o });
  const v = kmh / KMH;
  const { car } = rig;
  let best = 0;
  let sum = 0;
  let count = 0;
  let slideAt = 0;
  run({ car }, 9, (t) => ({ steer: Math.min(car.spec.lock, t * 0.035), throttle: Math.max(0, Math.min(1, (v - car.speed) * 0.5 + 0.12)) }), (t, c) => {
    sum += Math.abs(c.turning * c.speed) / 9.81;
    if (++count === 1000) {
      if (sum / 1000 > best && c.speed > v * 0.8) {
        best = sum / 1000;
        slideAt = c.slide * DEG;
      }
      sum = count = 0;
    }
  });
  return { g: best, slide: slideAt };
}

const f = (v, d = 1, w = 7) => v.toFixed(d).padStart(w);
if (require.main === module) {
  const one = process.argv[2];
  console.log('surface       0-60  0-100   (m)  100-0  locked   corner g   at slide');
  for (const id of one ? [one] : PICK) {
    const a = sprint(id, 60);
    const b = sprint(id, 100);
    const c = stop(id);
    const l = stop(id, 100, { feet: 'off' });
    const k = corner(id, id === 'ice' ? 45 : 60);
    console.log(id.padEnd(11), f(a.t, 2), f(b.t, 2), f(b.d, 0, 5), f(c.d, 0, 6), f(l.d, 0, 6), f(k.g, 2, 9), f(k.slide, 1, 9));
  }
}
module.exports = { Rally, flat, setUp, run, sprint, stop, corner, KMH, DEG };
