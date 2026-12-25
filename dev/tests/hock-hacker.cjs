// A scripted rider for the trails of Hock and Hoof, in Node: follows the path, canters where it can, sits still for the
// logs, walks into the water and looks for things. For checking a new trail.
//   node dev/tests/hock-hacker.cjs [trail] [rides]
const path = require('path');
const base = path.resolve(__dirname, '..', '..', 'games');
for (const f of ['ring', 'ride', 'course', 'trail', 'yard']) require(path.join(base, 'hock-and-hoof', `${f}.js`));
const H = globalThis.HockAndHoof;
const { bonesOf, Moves } = require('./hock-jumper.cjs');
const DT = 1 / 60;

function hack({ trail: id = 'brook', seed = 1, horse: which = H.HORSES[1], skill = 0.7, pace = 3, each } = {}) {
  const trail = H.makeTrail(id, seed);
  const { start } = trail;
  const horse = Moves.create({ bones: bonesOf(), x: start.x, z: start.z, heading: start.h, seed, ground: trail.ground });
  const rider = H.rider(horse, { ...which, ring: { long: 1e4, wide: 1e4 } });
  const out = H.outing(horse, rider, trail, { ...which, seed });
  const rnd = H.dice(seed * 3 + 1);
  const news = [];
  const most = { off: 0, slope: 0 };
  let steer = 0;
  let wait = 0;
  let eyes = 0;
  while (!out.done && out.time < 400) {
    const v = horse.speed;
    const ahead = trail.path.at(out.s + 2.5 + v * 0.75);
    const a = H.near(Math.atan2(-(ahead.z - horse.at.z), ahead.x - horse.at.x) - horse.at.heading);
    steer = Math.abs(a) < 0.05 ? 0 : Math.max(-1, Math.min(1, a * 4));
    if ((wait -= DT) < 0) {
      wait = 0.35;
      // slower for what can be seen, and for the water if it is worth it
      const shy = skill > 0.3 && trail.sights.some((q) => !q.seen && !q.gone && H.SIGHTS[q.what].shy && q.s > out.s - 4 && q.s - out.s < 34);
      const wet = trail.ford && !out.crossed && trail.ford[0] - out.s < 14 && trail.ford[1] > out.s;
      const want = wet && skill > 0.5 ? 1 : shy ? 2 : pace;
      if (rider.gait < want) rider.faster();
      else if (rider.gait > want) rider.slower();
    }
    if ((eyes -= DT) < 0) {
      eyes = 0.5;
      if (rnd() < skill * 0.6) out.look();
    }
    const s = out.sight;
    const stride = s && s.cantering && Math.abs(s.over) > 0.15 && skill > 0.4 ? Math.sign(s.over) : 0;
    rider.step(DT, { steer, stride });
    out.before(DT);
    horse.step(DT);
    out.after(DT);
    news.push(...out.news.map((n) => ({ ...n, t: out.time, s: out.s })));
    most.off = Math.max(most.off, Math.abs(out.line.off));
    if (each) each({ horse, rider, out, trail });
  }
  return { trail, out, news, most, horse };
}
module.exports = { hack, H, DT };

if (require.main === module) {
  const id = process.argv[2] || 'brook';
  const n = +process.argv[3] || 3;
  const T = H.makeTrail(id, 1);
  const slopes = [];
  for (let s = 0; s < T.path.length; s += 2) {
    const [p, q] = [T.path.at(s), T.path.at(s + 2)];
    slopes.push((T.ground(q.x, q.z) - T.ground(p.x, p.z)) / 2);
  }
  let k = 0;
  for (let s = 0; s < T.path.length; s++) k = Math.max(k, Math.abs(T.path.at(s).k));
  console.log(`${T.name}: ${T.path.length} m, steepest ${(Math.max(...slopes.map(Math.abs)) * 100).toFixed(0)}%, tightest bend ${(1 / k).toFixed(1)} m, ford ${T.ford}, ${T.trees.length} trees`);
  for (const l of T.logs) console.log(`  log at ${l.s}: bend before ${Math.max(...[-14, -10, -6, -3, 0, 4].map((d) => Math.abs(T.path.at(l.s + d).k))).toFixed(3)}, slope ${((T.ground(...Object.values(T.path.at(l.s + 4)).slice(0, 2)) - T.ground(...Object.values(T.path.at(l.s - 8)).slice(0, 2))) / 12 * 100).toFixed(0)}%${T.ford ? `, water ${T.wet(l.x, l.z).toFixed(0)} m off` : ''}`);
  for (const which of H.HORSES) for (const skill of [0.1, 0.9]) {
    const rides = Array.from({ length: n }, (_, i) => hack({ trail: id, seed: i + 1, horse: which, skill }));
    console.log(which.name.padEnd(8), skill, rides.map((r) => `${r.out.time.toFixed(0)} s, seen ${r.out.seen.length}/${r.trail.sights.length}, logs ${r.out.jumped.size}/${r.trail.logs.length} (${r.out.stopped.size} stops), brook ${r.out.water}, off ${r.most.off.toFixed(1)}${r.out.done ? '' : ' UNFINISHED'}`).join(' | '));
  }
}
