// Reads a recording of a drive in Rally (V in the game, see games/rally/tape.js), drives it again, and says what happened.
//   node dev/tests/rally-tape.cjs <file.zip or unpacked folder>            speed of the PC, does it replay, every big slide, every marked moment
//   node dev/tests/rally-tape.cjs <file> from 12 to 15                     a line for every tenth of a second in between
//   node dev/tests/rally-tape.cjs <file> what-if steering=full grip=lots   the same keys with other settings, slide by slide
//        steering, feet, gears, brakes, grip, override (a surface), weather, or a number: hands.follow=0.3 spec.centre=600 surfaces.gravel.mu=0.6
//   node dev/tests/rally-tape.cjs <file> pictures <folder>                 only unpack the pictures
// A what-if starts each piece where the recording has a new start, and the driver does not react to what now goes otherwise:
// it says how the car answers the same keys, not how the lap would have gone.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Rally } = require('./rally-bench.cjs');
require(path.join(__dirname, '../../games/rally/tape.js'));
const DEG = 180 / Math.PI;

function unzip(file) {
  if (fs.statSync(file).isDirectory()) {
    const all = {};
    for (const name of fs.readdirSync(file, { recursive: true })) if (fs.statSync(path.join(file, name)).isFile()) all[name.split(path.sep).join('/')] = fs.readFileSync(path.join(file, name));
    return all;
  }
  const b = fs.readFileSync(file);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const out = {};
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const method = b.readUInt16LE(at + 10);
    const size = b.readUInt32LE(at + 20);
    const [n, m, k] = [b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32)];
    const local = b.readUInt32LE(at + 42);
    const name = b.toString('utf8', at + 46, at + 46 + n);
    const from = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const body = b.subarray(from, from + size);
    if (!name.endsWith('/')) out[name] = method === 8 ? zlib.inflateRawSync(body) : body;
    at += 46 + n + m + k;
  }
  return out;
}

function readTape(file) {
  const files = unzip(file);
  const find = (name) => files[Object.keys(files).find((k) => k.endsWith(name))];
  const drive = JSON.parse(find('drive.json').toString('utf8'));
  const [head, ...lines] = find('frames.csv').toString('utf8').split('\n');
  const names = head.split(',');
  const frames = lines.map((line) => Object.fromEntries(line.split(',').map((v, i) => [names[i], v === '' ? null : Number.isNaN(+v) ? v : +v])));
  return { drive, frames, files };
}

/** Drive it again. change: settings to have otherwise. seen(frame, car, driver) after every frame. Returns the largest distance from the recording, in metres. */
function replay({ drive, frames }, { change = {}, seen } = {}) {
  const stages = {};
  let stage = null;
  const under = (x, z, out) => stage.ground(x, z, out);
  under.long = (x, z, out) => stage.ground.long(x, z, out);
  under.short = (x, z, out) => stage.ground.short(x, z, out);
  const car = Rally.makeCar(under);
  car.obstacles = (x, z) => stage.obstacles(x, z);
  const driver = Rally.makeDriver(car);
  const starts = new Map(drive.starts.filter((s) => s.why === 'changed').map((s) => [s.frame, s]));
  const other = Object.keys(change).length > 0;
  const deep = Object.entries(change).filter(([k]) => k.includes('.'));
  let numbers = drive.numbers;
  let worst = 0;
  for (const f of frames) {
    const start = starts.get(f.frame);
    if (start) {
      numbers = start.numbers || numbers;
      const a = { ...start.about, ...change };
      stage = stages[a.road] ||= Rally.makeStage(Rally.STAGES[a.road]);
      stage.override = a.override === 'built' ? null : a.override;
      stage.weather = a.weather || 'clear'; // recordings from before there was weather don't say
      Rally.setNumbers(car, numbers);
      for (const [where, v] of deep) {
        const keys = where.split('.');
        const last = keys.pop();
        const homes = { hands: Rally.HANDS, spec: car.spec, surfaces: Rally.SURFACES, grips: Rally.GRIPS, brakes: Rally.BRAKES, help: Rally.HELP };
        const home = keys.reduce((o, k) => o[k], homes);
        if (!home || !(last in home)) throw new Error(`no such number: ${where}`);
        home[last] = v;
      }
      if (deep.length) {
        Object.values(Rally.SURFACES).forEach(Rally.shape);
        car.retune();
      }
      car.brakes = Rally.BRAKES[a.brakes];
      car.grip = Rally.GRIPS[a.grip];
      Object.assign(driver, { steering: a.steering, feet: a.feet, gears: a.gears });
      Rally.thaw(car, driver, start.state);
    }
    const raw = { steer: f.key_steer, throttle: f.key_gas, brake: f.key_brake, handbrake: f.key_handbrake, analog: !!f.pad };
    for (let i = 0; i < f.steps; i++) car.step(driver.step(raw));
    car.events.length = 0;
    if (!other) worst = Math.max(worst, Math.hypot(car.x - f.x, car.y - f.y, car.z - f.z));
    if (seen) seen(f, car, driver);
  }
  return worst;
}

/** Every time the car went more than `least` degrees sideways. rows: { t, kmh, slide, steer, gas, brake, wheel, ground, s } */
function slides(rows, least = 25) {
  const out = [];
  let now = null;
  for (const r of rows) {
    if (Math.abs(r.slide) > (now ? least * 0.5 : least) && r.kmh > 8) {
      if (!now) {
        now = { from: r.t, s: r.s, kmh: r.kmh, most: 0, ground: r.ground, against: 0, n: 0 };
        out.push(now);
      }
      now.to = r.t;
      now.out = r.kmh;
      now.n++;
      if (r.steer * r.slide < 0) now.against++;
      if (Math.abs(r.slide) > Math.abs(now.most)) now.most = r.slide;
    } else now = null;
  }
  return out;
}

const fromFrames = (frames) => {
  let t = 0;
  return frames.map((f) => ({ t: (t += f.dt_ms / 1000), kmh: f.kmh, slide: f.slide_deg, steer: f.key_steer, gas: f.key_gas, brake: f.key_brake, wheel: f.wheel_deg, ground: f.fl_ground, s: f.road_m, f }));
};

function speedOf(frames) {
  const gaps = frames.slice(1).map((f, i) => f.clock_ms - frames[i].clock_ms).filter((v) => v < 1000).sort((a, b) => a - b); // longer: a pause
  const work = frames.map((f) => f.work_ms).sort((a, b) => a - b);
  const at = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))] || 0;
  return { fps: 1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length), half: at(gaps, 0.5), slow: at(gaps, 0.95), worst: at(gaps, 1), work: at(work, 0.5), workSlow: at(work, 0.95), dragged: gaps.filter((v) => v > 50.5).length / gaps.length };
}

const line = (r) => `${r.t.toFixed(2).padStart(6)} s  pic ${String(r.f.picture ?? '').padStart(4)}  ${r.kmh.toFixed(0).padStart(3)} km/h  gear ${r.f.gear}  slide ${r.slide.toFixed(0).padStart(4)}°  turning ${r.f.turning_deg_s.toFixed(0).padStart(4)}°/s  key ${r.steer > 0 ? 'left ' : r.steer < 0 ? 'right' : '  -  '} ${r.gas ? 'gas' : '   '} ${r.brake ? 'brake' : '     '} ${r.f.key_handbrake ? 'hand' : '    '}  wheel ${r.wheel.toFixed(0).padStart(4)}°  slip ${['fl', 'fr', 'rl', 'rr'].map((w) => r.f[`${w}_slip`].toFixed(1)).join(' ')}  ${r.ground}`;
const tell = (list) => list.map((q) => `  ${q.from.toFixed(1).padStart(6)} to ${q.to.toFixed(1).padStart(5)} s  at ${Math.round(q.s)} m on ${q.ground}: ${Math.round(Math.abs(q.most))}° ${q.most > 0 ? 'nose left' : 'nose right'}, ${Math.round(q.kmh)} → ${Math.round(q.out)} km/h, steered against it ${Math.round((100 * q.against) / q.n)}% of the time`).join('\n') || '  none';

if (require.main === module) {
  const [file, what, ...rest] = process.argv.slice(2);
  if (!file) {
    console.log('node dev/tests/rally-tape.cjs <file.zip or folder> [from 12 to 15 | what-if grip=lots | pictures folder]');
    process.exit(1);
  }
  const tape = readTape(file);
  const { drive, frames, files } = tape;
  const rows = fromFrames(frames);
  if (what === 'pictures') {
    fs.mkdirSync(rest[0], { recursive: true });
    for (const [name, body] of Object.entries(files)) if (/\.jpg$/.test(name)) fs.writeFileSync(path.join(rest[0], path.basename(name)), body);
    console.log(`${Object.keys(files).filter((k) => /\.jpg$/.test(k)).length} sheets in ${rest[0]}`);
  } else if (what === 'from') {
    let next = +rest[0];
    for (const r of rows) {
      if (r.t < next || r.t > +rest[2]) continue;
      console.log(line(r));
      next = r.t + 0.095;
    }
  } else if (what === 'what-if') {
    const change = Object.fromEntries(rest.map((q) => q.split('=')).map(([k, v]) => [k, Number.isNaN(+v) ? v : +v]));
    const now = [];
    let i = 0;
    replay(tape, { change, seen: (f, car, driver) => now.push({ ...rows[i++], kmh: car.speed * 3.6, slide: car.slide * DEG, wheel: driver.wheel * DEG }) });
    console.log(`As it was:\n${tell(slides(rows))}\n\nWith ${rest.join(' ')}:\n${tell(slides(now))}`);
  } else {
    const p = speedOf(frames);
    const { about } = drive.starts[0];
    console.log(`${drive.seconds} s, ${drive.frames} frames, ${drive.pictures.count} pictures. ${drive.when}`);
    console.log(`What the driver wrote: ${drive.words || '(nothing)'}`);
    console.log(`PC: ${drive.screen.gpu}. Window ${drive.screen.window.join(' × ')} at ${drive.screen.ratio}, drawn at ${drive.screen.canvas.join(' × ')}`);
    console.log(`Speed: ${p.fps.toFixed(0)} fps. A frame took ${p.half.toFixed(1)} ms, one in twenty more than ${p.slow.toFixed(1)}, the longest ${p.worst.toFixed(0)}. Of that the game itself: ${p.work.toFixed(1)} and ${p.workSlow.toFixed(1)}`);
    if (p.dragged > 0.01) console.log(`  ${Math.round(p.dragged * 100)}% of the frames took over 50 ms: there the game ran slower than real time`);
    console.log(`  the recording cost ${(drive.recording.ms / drive.seconds).toFixed(1)} ms a second, at most ${drive.recording.worst} ms at once`);
    console.log(`Settings: ${Object.entries(about).map(([k, v]) => `${k} ${v && typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ')}`);
    for (const s of drive.starts.slice(1)) if (s.why === 'changed') console.log(`  changed at frame ${s.frame}: ${Object.entries(s.about).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(about[k])).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ') || 'the car was moved'}`);
    console.log(`Driven again here: at most ${(replay(tape) * 1000).toFixed(1)} mm away from the recording`);
    console.log(`\nMore than 25° sideways:\n${tell(slides(rows))}`);
    const wrong = drive.events.filter((e) => e.type === 'wrong');
    const at = (frame) => rows[Math.min(rows.length - 1, frame)].t;
    console.log(`\nOther events: ${drive.events.filter((e) => e.type !== 'wrong').map((e) => `${at(e.frame).toFixed(1)} s ${e.type} ${e.what ?? ''}`).join(', ') || 'none'}`);
    console.log(`\nMarked as wrong: ${wrong.length || 'nothing'}`);
    for (const e of wrong) {
      const t = at(e.frame);
      console.log(`\n  number ${e.number}, at ${t.toFixed(1)} s. The three seconds before it:`);
      let next = t - 3;
      for (const r of rows) {
        if (r.t < next || r.t > t + 0.3) continue;
        console.log(`  ${line(r)}`);
        next = r.t + 0.145;
      }
    }
  }
}
module.exports = { readTape, replay, slides, fromFrames, speedOf, unzip };
