// A scripted driver for Rally. It only has keys (down or up, never half) and reacts late, like a person.
//   node dev/tests/rally-driver.cjs [loop|mixed] [surface|built] [skill 0-1] [help full|some|off] [pedal help, if not the same] [brakes] [grip] [weather] [heed]
// With heed at the end it only brakes when the pace note is red.
// The game starts with steering and pedal help on full, strong brakes and more grip. Here brakes and grip are the
// real ones unless you name others; the driver knows them, and brakes later and corners faster with more of either.
// Without arguments: one flying lap of the test loop on every surface, then the mixed stage at three skills.
const { execFile } = require('child_process');
const os = require('os');
const { Rally, KMH, DEG } = require('./rally-bench.cjs');
const { SURFACES, IN_RAIN, PICK, DT } = Rally;
const stages = {};
const stageFor = (id) => (stages[id] ||= Rally.makeStage(Rally.STAGES[id]));

/** The speed to aim for at every metre: as fast as the corner allows, and slow enough before it to brake in time. */
function plan(stage, push, bite = 1, hold = 1) {
  const { n, k, closed, styles, crest } = stage;
  const v = new Float64Array(n);
  const grip = (i) => {
    const now = (id) => SURFACES[(Rally.WEATHER[stage.weather].wet && IN_RAIN[id]) || id];
    const s = now(stage.override || styles[i].surface);
    const patch = !stage.override && styles[i].patch ? now(styles[i].patch) : s;
    return Math.min(s.mu, (s.mu + patch.mu) / 2) * 9.81;
  };
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = -2; j <= 2; j++) c = Math.max(c, Math.abs(k[closed ? (i + j + n) % n : Math.min(n - 1, Math.max(0, i + j))]));
    const side = Math.min(grip(i) * hold, Math.max(grip(i), Rally.SPEC.tip * 9.81));
    v[i] = Math.min(48, Math.sqrt((side * 0.8 * push) / Math.max(c, 1e-4)));
    if (crest[i] > 0.3) v[i] = Math.min(v[i], 30 * push);
  }
  for (let round = 0; round < (closed ? 2 : 1); round++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * grip(i) * 0.62 * bite * push));
    }
  }
  return v;
}

// How much a driver minds the tail: the weight of where the nose points, seconds they look ahead of its swing, how long
// they wait before they do something, and how many times the best slip angle is sideways enough. A car that catches its
// own slides needs none of that last one. One that does not is only driven well by somebody who steers against it.
const TAIL = {
  full: { nose: 0.45, swing: 0.22, wait: 1, enough: Infinity },
  some: { nose: 0.45, swing: 0.22, wait: 1, enough: 1.3 },
  off: { nose: 0.45, swing: 0.22, wait: 1, enough: 1.3 },
};

/** Is the road bending here, or in a moment? */
const inCorner = (stage, s) => Math.max(Math.abs(stage.at(s).k), Math.abs(stage.at(s + 6).k)) > 1 / 200;

/**
 * Drive a stage. Returns the time and everything that went wrong.
 * skill: 0 careful and slow to react, 1 quick. laps: for the loop. trace(t, car, where, keys) is called every 0.1 s.
 * heed: never brake for a corner unless the pace note is red, and then until it is not. This is how the warning is tested.
 * kmh: never faster than this. watch(car) is called once at the start, and what it returns after every step.
 */
function drive(stage, { skill = 0.7, help = 'full', feet = help, laps = 1, limit = 600, trace, spec, brakes = 'real', grip = 'real', kmh = Infinity, heed = false, watch, tail = TAIL[help] || TAIL.full } = {}) {
  const push = 0.72 + 0.26 * skill;
  const late = Math.round((0.2 - 0.1 * skill) / DT); // reaction, in steps
  const target = plan(stage, push, Rally.BRAKES[brakes].bite, Math.min(...Rally.GRIPS[grip].hold)).map((v) => Math.min(v, kmh / KMH));
  const car = Rally.makeCar(stage.ground, spec);
  car.obstacles = stage.obstacles;
  car.brakes = Rally.BRAKES[brakes];
  car.grip = Rally.GRIPS[grip];
  const start = stage.at(stage.closed ? 0 : 6);
  car.place(start.x, start.z, start.heading);
  const driver = Rally.makeDriver(car, { steering: help, feet });
  const seen = watch ? watch(car) : null;
  const warning = Rally.makeWarning();
  const queue = [];
  let keys = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  let steer = 0;
  let pedal = 0;
  let last = 6;
  let done = 0;
  let stuck = 0;
  const out = { time: 0, finished: false, off: 0, wide: 0, hits: 0, resets: 0, slide: 0, sideways: 0, exits: [], top: 0, air: 0, rolled: 0, presses: 0, worst: 0 };
  let air = 0;
  let away = false;
  for (let i = 0; i < limit / DT; i++) {
    const t = i * DT;
    if (i % 20 === 0) {
      const here = stage.locate(car.x, car.z);
      const s = here.i < 0 ? last : here.s;
      if (stage.closed && s < last - stage.n / 2) done++;
      last = s;
      const v = Math.max(2, car.speed);
      const vx = car.vx / v;
      const vz = car.vz / v;
      const loose = car.wheels[0].g.surface.ky; // the car answers later on loose ground: look further
      const ahead = Math.max(7, v * (0.56 + 0.7 * loose));
      const to = stage.at(s + ahead);
      // Where the car goes against where the road goes: positive means "further left".
      const dx = to.x - car.x;
      const dz = to.z - car.z;
      // People aim with the nose as well as with the way they are going, and look a moment ahead of both.
      const rate = (-car.gLat * 9.81) / Math.max(v, 5);
      const dir = car.speed > 2 ? Math.atan2(-vz, vx) + tail.nose * (car.slide + (car.turning - rate) * tail.swing) + rate * (0.12 + late * DT) : car.heading;
      let err = Math.atan2(-dz, dx) - dir;
      err = Math.atan2(Math.sin(err), Math.cos(err));
      const mu = car.wheels[0].g.surface.mu;
      const want = ((2 * Math.sin(err)) / Math.hypot(dx, dz)) * v * v;
      const need = want / (mu * 9.81);
      if (steer === 0) steer = Math.abs(need) > tail.wait * (0.28 + 0.75 * loose) ? Math.sign(need) : 0; // calmer hands on loose ground, or the car weaves
      else if (need * steer < 0.16) steer = 0;
      // Sideways enough: let go of the key, and past that steer the other way.
      const over = car.slide / Math.atan(loose);
      if (over * steer > tail.enough) steer = 0;
      if (Math.abs(over) > tail.enough * 1.35 && v > 6) steer = -Math.sign(over);
      let aim = target[Math.min(stage.n - 1, Math.floor(stage.closed ? (s + v * 0.12) % stage.n : s + v * 0.12))];
      if (here.i >= 0 && Math.abs(here.d) > stage.half[here.i] - 0.9) aim *= 0.8; // running wide: lift, as anybody would
      if (pedal === 1 && v > aim + 0.6) pedal = 0;
      if (pedal === 0 && v < aim - 0.4) pedal = 1;
      if (pedal <= 0 && v > aim + 1.6) pedal = -1;
      if (pedal === -1 && v < aim + 0.4) pedal = 0;
      if (heed) pedal = warning.look(stage, car, s) ? -1 : inCorner(stage, s) && v > aim ? 0 : 1;
      const next = { steer, throttle: pedal === 1 ? 1 : 0, brake: pedal === -1 ? 1 : 0, handbrake: 0 };
      if (Math.abs(err) > 1.2 && v < 6) next.throttle = 1;
      queue.push([i + late, next]);
      const past = Math.abs(here.d) - stage.half[Math.max(0, here.i)];
      if (here.i >= 0) out.worst = Math.max(out.worst, past);
      if (here.i < 0 || past > 0.3) out.off += 0.02;
      if (past > 0.8 && !away) out.exits.push(`${Math.round(s)}@${Math.round(v * KMH)}`);
      away = past > 0.8 || (away && past > -0.5);
      if (here.i < 0 || past > 2) out.wide += 0.02;
      if (car.speed > 6) out.slide = Math.max(out.slide, Math.abs(car.slide) * DEG);
      if (car.speed > 6 && Math.abs(car.slide) > 0.17) out.sideways += 0.02;
      out.top = Math.max(out.top, car.speed * KMH);
      stuck = car.speed < 1.2 && t > 3 ? stuck + 0.02 : 0;
      if (stuck > 2.5 || car.onRoof || here.i < 0) {
        if (car.onRoof) out.rolled++;
        out.resets++;
        const back = stage.at(s);
        car.place(back.x, back.z, back.heading);
        driver.reset();
        stuck = 0;
      }
      if (trace && i % 100 === 0) trace(t, car, here, keys, aim);
      if (stage.closed ? done >= laps : s > stage.length - 8) {
        out.finished = true;
        out.time = t;
        break;
      }
    }
    while (queue.length && queue[0][0] <= i) {
      const next = queue.shift()[1];
      if (next.steer !== keys.steer && next.steer) out.presses++;
      keys = next;
    }
    car.step(driver.step(keys));
    if (seen) seen();
    if (car.air > 0) air = car.air;
    else if (air) {
      out.air = Math.max(out.air, air);
      air = 0;
    }
    for (const e of car.events) if (e.type === 'hit') out.hits++;
    car.events.length = 0;
    out.time = t;
  }
  return out;
}

const report = (name, r) => console.log(name.padEnd(22), r.finished ? `${r.time.toFixed(1)} s`.padStart(8) : ' DNF    ', `top ${r.top.toFixed(0).padStart(3)}  off road ${r.off.toFixed(1).padStart(5)} s  worst ${r.worst.toFixed(1).padStart(5)} m  sideways ${r.sideways.toFixed(1).padStart(5)} s  most ${r.slide.toFixed(0).padStart(3)}°  hits ${r.hits}  resets ${r.resets}  air ${r.air.toFixed(2)} s  left at ${r.exits.slice(0, 9).join(' ') || '-'}`);
if (require.main === module) {
  const [id, surface, skill, help, feet, brakes, grip, weather, heed] = process.argv.slice(2);
  if (id) {
    const quiet = skill && help;
    const stage = stageFor(id);
    stage.override = surface && surface !== 'built' ? surface : null;
    stage.weather = weather || 'clear';
    report(`${id} ${surface || ''} ${skill || ''} ${weather || ''}`, drive(stage, { skill: +(skill ?? 0.7), laps: quiet ? 2 : 1, help: help || 'full', feet: feet || help || 'full', brakes, grip, heed: heed === 'heed', trace: quiet ? null : (t, c, w, k, aim) => (Math.round(t * 10) % 5 ? 0 : console.log(t.toFixed(1), 's', w.s.toFixed(0), 'd', w.d.toFixed(1), 'kmh', (c.speed * KMH).toFixed(0), 'aim', (aim * KMH).toFixed(0), 'slide', (c.slide * DEG).toFixed(0), 'keys', k.steer, k.throttle - k.brake, 'g', c.gear, c.rpm.toFixed(0), c.wheels[0].g.surface.a.id)) }));
  } else {
    // Every drive is on its own, so let each processor take some.
    const jobs = [...PICK.map((s) => ['loop', s, '0.7', 'full']), ...['0.3', '0.6', '0.9'].map((k) => ['mixed', 'built', k, 'full'])];
    const lines = new Array(jobs.length);
    let next = 0;
    let finished = 0;
    const work = () => {
      const i = next++;
      if (i >= jobs.length) return;
      execFile(process.execPath, [__filename, ...jobs[i]], (error, stdout, stderr) => {
        lines[i] = (stdout || stderr).trimEnd();
        if (++finished === jobs.length) console.log(lines.join('\n'));
        work();
      });
    };
    for (let i = 0; i < Math.max(2, os.cpus().length - 1); i++) work();
  }
}
module.exports = { drive, stageFor, report };
