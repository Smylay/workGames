// A scripted person making friends with a foal in Hock and Hoof, in Node: walks up to it, and stops when it sees that the
// foal is worried. Used by the tests, and for tuning: node dev/tests/hock-friend.cjs [goes per cell]
//
// skill 0 walks straight at it and sees only what cannot be missed, 1 sees the first twitch of an ear.
const path = require('path');
const { H, Moves } = require('./hock-rider.cjs');
require(path.resolve(__dirname, '..', '..', 'games', 'hock-and-hoof', 'trust.js'));
const DT = 1 / 60;
const rigs = {};
const bonesOf = (age) => (rigs[age] = rigs[age] || window.HorseRig(window.THREE || require(path.resolve(__dirname, '../../games/_shared/vendor/three.min.js')), { age, rider: false, tack: 'none' }).frame);

/** One go. Returns the rules at the end of it. each(t, dt) sees every step. */
function meet({ foal = { trust: 0.15, bold: 0.5, seed: 3, learnt: 0 }, seed = 1, skill = 0.6, age = 0.25, each } = {}) {
  const rnd = H.dice(seed * 41 + 9);
  const frame = bonesOf(age);
  const { FIELD } = H.Trust;
  const horse = Moves.create({ bones: frame.bones, x: FIELD.x, z: FIELD.z, heading: rnd() * 6, seed });
  const t = H.trusting(horse, foal, { seed, tall: frame.height / 1.6 });
  const lag = Math.round((0.75 - 0.45 * skill) / DT);
  const seen = [];
  let wait = 0;
  let back = 0;
  while (!t.over && t.time < 200) {
    seen.push(Math.max(t.signs.ears, t.signs.head, t.signs.tail));
    const sign = seen[Math.max(0, seen.length - 1 - lag)];
    if (sign > 0.75 - 0.6 * skill) {
      wait = 0.6 + 1.6 * skill;
      if (skill > 0.7) back = 0.5;
    }
    const gone = t.doing === 'off';
    wait -= DT;
    back -= DT;
    const g = t.gap();
    const patient = 0.25 + 0.75 * skill; // how much of the time is spent just standing there
    const pause = Math.sin(t.time * 1.1 + seed) < patient * 1.7 - 1;
    const hand = g.body < 1.8 + 2.4 * skill && (t.reached > 0 || skill > 0.3 || g.body < 1.6);
    let walk = 0;
    if (t.reached >= 3) walk = g.nose < 1.5 ? -1 : 0;
    else if (back > 0) walk = -1;
    else if (wait <= 0 && !gone && !(pause && g.body < 9) && !(t.doing === 'come' && skill > 0.4) && g.body > 0.62) walk = 1;
    t.step(DT, { walk, side: 0, hand });
    horse.step(DT);
    if (each) each(t, DT, horse);
  }
  return t;
}
module.exports = { meet, H, DT, bonesOf };

if (require.main === module) {
  const n = +process.argv[2] || 12;
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  for (const [name, foal] of [['new, timid', { trust: 0.12, bold: 0.25, learnt: 0 }], ['new, bold', { trust: 0.15, bold: 0.8, learnt: 0 }], ['knows her', { trust: 0.4, bold: 0.5, learnt: 2 }], ['an old friend', { trust: 0.7, bold: 0.5, learnt: 4 }]]) for (const skill of [0, 0.5, 1]) {
    const r = Array.from({ length: n }, (_, i) => meet({ foal: { ...foal, seed: i + 1 }, seed: i * 5 + 1, skill }));
    console.log(`${name.padEnd(14)} skill ${skill}: ${mean(r.map((t) => t.time)).toFixed(0)} s, quality ${mean(r.map((t) => t.quality())).toFixed(2)}, got to ${mean(r.map((t) => t.reached)).toFixed(1)} of ${r[0].aim + 1}, trotted off ${mean(r.map((t) => t.spooks)).toFixed(1)}`);
  }
}
