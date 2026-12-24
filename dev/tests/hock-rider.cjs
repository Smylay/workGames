// A scripted rider for Hock and Hoof, in Node: arrow keys only, a person's reactions, and timing that is a little off.
// Used by the tests, and for tuning: node dev/tests/hock-rider.cjs [tests per cell] [grade]
//
// skill 0 is somebody's first go, 1 is somebody who knows the game well.
const path = require('path');
const AT = path.resolve(__dirname, '..', '..', 'games');
if (!global.window) global.window = {};
const THREE = require(path.join(AT, '_shared', 'vendor', 'three.min.js'));
require(path.join(AT, '_shared', 'horse', 'mesh.js'));
require(path.join(AT, '_shared', 'horse', 'rig.js'));
const Moves = require(path.join(AT, '_shared', 'horse', 'moves.js'));
require(path.join(AT, 'hock-and-hoof', 'ring.js'));
require(path.join(AT, 'hock-and-hoof', 'ride.js'));
const H = global.window.HockAndHoof;
const DT = 1 / 60;
let bones = null;
const bonesOf = () => (bones = bones || window.HorseRig(THREE, { age: 4, rider: true, tack: 'saddle' }).frame.bones);

/** Ride one test. Returns the judge, with .seconds and whatever `each` saw. */
function ride({ grade = 1, seed = 1, horse: which = H.HORSES[1], help = 'some', skill = 0.6, hands = true, each } = {}) {
  const rnd = H.dice(seed * 31 + 5);
  const test = H.makeTest({ grade, seed });
  const st = test.start;
  const horse = Moves.create({ bones: bonesOf(), x: st.x, z: st.z, heading: st.h, seed });
  const rider = H.rider(horse, which);
  const judge = H.judge(test);
  const late = [];
  const lag = Math.round((0.3 - 0.14 * skill) / DT); // frames before what is seen reaches the hands
  let keys = 0;
  let hold = 0;
  let pressAt = 0;
  let lapse = 3;
  let looked = 0;
  let t = 0;
  // how far off each change of pace is asked for, in seconds
  const slip = test.changes.map(() => (rnd() + rnd() - 1) * (0.9 - 0.65 * skill));
  for (; t < 400 && !judge.done; t += DT) {
    const p = test.path.at(judge.s);
    const { x, z, heading } = horse.at;
    // steer at a point on the line ahead, as a person does
    const see = 1.6 + horse.speed * (0.62 + 0.1 * skill);
    const q = test.path.at(judge.s + see);
    const want = H.near(Math.atan2(-(q.z - z), q.x - x) - heading);
    late.push({ want, k: p.k });
    // now and then a beginner looks somewhere else
    if ((lapse -= DT) < -0.9 * (1 - skill)) lapse = 2 + rnd() * 6;
    if (lapse > 0 || late.length < 2) looked = late.length - 1;
    const saw = late[Math.max(0, Math.min(looked, late.length - 1 - lag))];
    const dead = 0.1 - 0.055 * skill;
    hold -= DT;
    if (hold <= 0) {
      const old = keys;
      keys = Math.abs(saw.want) > dead ? Math.sign(saw.want) : 0;
      if (keys !== old) hold = 0.09;
    }
    // pace: one key at a time, asked for early by about as long as the horse takes to answer
    const target = test.paceAt(judge.s);
    let i = H.GAITS.indexOf(target.gait);
    let stride = target.stride;
    const v = Math.max(1, horse.speed);
    for (let c = 0; c < test.changes.length; c++) {
      const ch = test.changes[c];
      if (ch.s < judge.s - 0.5) continue;
      const to = H.GAITS.indexOf(ch.to);
      const from = H.GAITS.indexOf(ch.from);
      const lead = (ch.kind === 'halt' ? (v * v) / (2 * horse.brake) + 0.25 * v : to > from ? 1.2 : 0.6 * v) * (0.4 + 0.6 * skill);
      if (ch.s - judge.s < lead + slip[c] * v) (i = to), (stride = 0);
      break;
    }
    if (!pressAt && i !== rider.gait) pressAt = t + 0.12;
    if (pressAt && t >= pressAt) {
      if (i > rider.gait) rider.faster();
      else if (i < rider.gait) rider.slower();
      pressAt = 0;
    }
    const g = H.HELP[help];
    const ahead = test.path.at(judge.s + horse.speed * 0.3);
    rider.step(DT, { steer: hands ? keys : 0, stride }, { k: ahead.k, off: judge.off, turned: judge.turned, help: judge.lost ? 0 : g });
    horse.step(DT);
    judge.step(DT, { x: horse.at.x, z: horse.at.z, heading: horse.at.heading, gait: H.gaitOf(horse), speed: horse.speed, pace: rider.pace });
    if (each) each({ t, horse, rider, judge, test, keys });
  }
  judge.seconds = t;
  judge.test = test;
  return judge;
}
module.exports = { ride, H, Moves, bonesOf, DT };

if (require.main === module) {
  const n = +process.argv[2] || 12;
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  for (const grade of process.argv[3] ? [+process.argv[3]] : [1, 2, 3]) {
    console.log(`\n${H.GRADES[grade].name}: average mark out of 100 for ${n} tests, by how good the rider is`);
    for (const which of H.HORSES) for (const help of ['lots', 'some', 'none']) {
      const row = [0, 0.4, 0.7, 1].map((skill) => {
        const got = Array.from({ length: n }, (_, i) => ride({ grade, seed: i + 1, horse: which, help, skill }));
        return `${mean(got.map((j) => j.score)).toFixed(0).padStart(4)} (${mean(got.map((j) => j.seconds)).toFixed(0)} s)`;
      });
      console.log(which.name.padEnd(9), help.padEnd(5), row.join('  '));
    }
  }
}
