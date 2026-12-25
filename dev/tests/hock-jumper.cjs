// A scripted rider for the jumping in Hock and Hoof, in Node. Rides a course as a person would: along the way round,
// looking for a stride with the long and steady keys. For tuning: node dev/tests/hock-jumper.cjs [courses per cell] [level]
//
// skill 0 keeps cantering and hopes, 1 sees a stride every time.
const path = require('path');
const { H, Moves, bonesOf, DT } = require('./hock-rider.cjs');
require(path.resolve(__dirname, '..', '..', 'games', 'hock-and-hoof', 'course.js'));

function jump({ level = 1, seed = 1, course = null, horse: which = H.HORSES[1], skill = 0.6, each } = {}) {
  const rnd = H.dice(seed * 17 + 3);
  course = course || H.makeCourse({ level, seed });
  const { start } = course;
  const horse = Moves.create({ bones: bonesOf(), x: start.x, z: start.z, heading: start.h, seed });
  const rider = H.rider(horse, which);
  const round = H.jumper(horse, rider, course, { ...which, seed });
  let t = 0;
  let pressed = 0;
  let stride = 0;
  let think = 0;
  for (; t < 240 && !round.done; t += DT) {
    const { line, way } = round;
    // look less far ahead in a bend, or it is cut
    const bend = Math.abs(way.path.at(Math.min(way.path.length, line.s + 2)).k);
    const q = way.path.at(Math.min(way.path.length, line.s + 1.5 + horse.speed * (bend > 0.05 ? 0.42 : 0.62)));
    const a = H.near(Math.atan2(-(q.z - horse.at.z), q.x - horse.at.x) - horse.at.heading);
    const dead = 0.09 - 0.05 * skill;
    const steer = Math.abs(a) > dead ? Math.sign(a) : 0;
    if ((pressed -= DT) <= 0 && rider.gait < 3 && horse.doing !== 'refuse') {
      // turn on the spot first if it has stopped in front of a fence
      if (horse.speed < 0.3 && Math.abs(a) > 0.6) pressed = 0.05;
      else rider.faster(), (pressed = 0.25);
    }
    if ((think -= DT) <= 0) {
      think = 0.35 - 0.2 * skill;
      const s = round.sight;
      stride = 0;
      if (s && s.d < 5 + 19 * skill && rnd() < 0.1 + 0.9 * skill) stride = s.over > 0.12 ? 1 : s.over < -0.12 ? -1 : 0;
    }
    const see = way.path.at(Math.min(way.path.length, line.s + horse.speed * 0.3));
    rider.step(DT, { steer, stride }, { k: see.k, off: line.off, turned: line.turned, help: line.lost ? 0 : 0.5 });
    round.before(DT);
    horse.step(DT);
    round.after(DT);
    if (each) each({ t, horse, rider, round, course, line });
  }
  round.seconds = t;
  round.course = course;
  return round;
}
module.exports = { jump, H, Moves, bonesOf, DT };

if (require.main === module) {
  const n = +process.argv[2] || 8;
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  for (const level of process.argv[3] ? [+process.argv[3]] : [1, 2, 3, 4]) {
    console.log(`\n${H.LEVELS[level].name}: faults (refusals a round), clear rounds, seconds against those allowed, for ${n} courses`);
    for (const which of H.HORSES) {
      const row = [0, 0.5, 1].map((skill) => {
        const got = Array.from({ length: n }, (_, i) => jump({ level, seed: i + 1, horse: which, skill }));
        const stops = mean(got.map((r) => r.marks.reduce((a, m) => a + m.stops, 0)));
        return `${mean(got.map((r) => r.total)).toFixed(1).padStart(5)} (${stops.toFixed(1)}) ${got.filter((r) => r.total === 0).length}/${n} ${mean(got.map((r) => r.time)).toFixed(0)}/${mean(got.map((r) => r.course.allowed)).toFixed(0)}${got.every((r) => r.done) ? '' : ' UNFINISHED ' + got.map((r, i) => (r.done ? '' : i + 1)).join(' ')}`;
      });
      console.log(which.name.padEnd(9), row.join('   |  '));
    }
  }
}
