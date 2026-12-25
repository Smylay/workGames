// A scripted rider to music for Hock and Hoof, in Node: presses each key near its beat, as well as a person would.
//   node dev/tests/hock-dancer.cjs [rides] [level]
// skill 0 is somebody's first go, 1 is somebody who knows the game well.
const { H, Moves, bonesOf, DT } = require('./hock-rider.cjs');
require('../../games/hock-and-hoof/music.js');

function dance({ level = 1, seed = 1, horse: which = H.HORSES[1], skill = 0.6, late = 0.03, song = null, each } = {}) {
  const rnd = H.dice(seed * 23 + 7);
  const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7; // about one either way
  song = song || H.makeSong({ level, seed, pace: which.pace });
  const { start } = song;
  const horse = Moves.create({ bones: bonesOf(), x: start.x, z: start.z, heading: start.h, seed });
  const rider = H.rider(horse, which);
  const me = H.dance(song, which);
  const lead = H.partner(me, horse, rider);
  // what it will press, and when: a slip of the hand each time, now and then the wrong key or none
  const wrong = 0.1 * (1 - skill) * (0.4 + 0.3 * level);
  const todo = [];
  for (const q of song.cues) {
    const miss = rnd();
    if (miss < wrong * 0.6) continue;
    const slip = late + bell() * (0.075 - 0.05 * skill);
    todo.push({ t: q.t + slip, key: miss < wrong ? H.Music.KEYS[Math.floor(rnd() * 6)] : q.key, to: q.to ? q.t2 + late + bell() * (0.1 - 0.06 * skill) : 0 });
  }
  let t = 0;
  for (; t < 400 && !me.done; t += DT) {
    me.step(DT);
    for (const d of todo) {
      if (!d.pressed && me.t >= d.t) me.press(d.key), (d.pressed = true);
      if (d.pressed && d.to && !d.let && me.t >= d.to) me.release(d.key), (d.let = true);
    }
    lead.step(DT);
    horse.step(DT);
    if (each) each({ t, dance: me, lead, horse, rider, song });
  }
  me.seconds = t;
  return me;
}
module.exports = { dance, H, Moves, DT };

if (require.main === module) {
  const n = +process.argv[2] || 6;
  const levels = process.argv[3] ? [+process.argv[3]] : [1, 2, 3];
  for (const level of levels) for (const which of H.HORSES) {
    const cells = [0, 0.5, 1].map((skill) => {
      const got = Array.from({ length: n }, (_, i) => dance({ level, seed: i * 7 + 1, horse: which, skill }));
      const mean = (f) => got.reduce((a, g) => a + f(g), 0) / n;
      return `${mean((g) => g.score).toFixed(0)}% (${mean((g) => g.hit).toFixed(0)} of ${mean((g) => g.cues.length).toFixed(0)}, ${mean((g) => g.seconds).toFixed(0)} s)`;
    });
    console.log(level, which.name.padEnd(8), 'first go, fair, good:', cells.join('   '));
  }
}
