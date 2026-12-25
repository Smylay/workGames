// A scripted player for the yard in Hock and Hoof, in Node: goes to work, trains, and enters every show it can. For setting
// the numbers in yard.js. It does not ride: what a ride scores is taken from what the scripted riders get (hock-rider.cjs
// and hock-jumper.cjs), so thousands of days take a second.
//   node dev/tests/hock-yard.cjs [yards] [days]
const path = require('path');
const base = path.resolve(__dirname, '..', '..', 'games', 'hock-and-hoof');
for (const f of ['ring', 'ride', 'course', 'yard', 'groom']) require(path.join(base, `${f}.js`));
const H = globalThis.HockAndHoof;
const { Yard } = H;
const lerp = (a, b, t) => a + (b - a) * t;

/** What a rider of this skill (0 poor, 0.5 fair, 1 good) gets on this horse. Read off the two scripted riders. */
function flat(h, grade, skill, rnd) {
  const best = lerp([0, 86, 74, 70][grade], [0, 97, 94, 93][grade], skill ** 0.7);
  return Math.min(99, best + (h.schooling - 0.5) * (grade - 1) * 7 + (h.trust - 0.5) * 3 + (rnd() - 0.5) * 7);
}
function round(h, level, skill, rnd) {
  const s = h.schooling;
  const spare = H.scope({ schooling: s, talent: h.talent }) - 0.12 * (1 - h.fitness) - H.LEVELS[level].to;
  const hope = [0, 4.5, 6, 9, 17][level] * (1.35 - skill) * lerp(1.7, 0.45, s) * lerp(1.25, 0.8, h.trust) + Math.max(0, -spare) * 40;
  const faults = Math.max(0, Math.round((hope * (0.25 + rnd() * 1.5)) / 4)) * 4;
  return { faults, time: 60 * lerp(0.95, 0.8, skill) + faults * 0.6 };
}

function play({ seed = 1, days = 60, skill = 0.5, attention = 1 } = {}) {
  const yard = Yard.fresh(seed);
  const rnd = H.dice(seed * 77);
  const log = { opened: { 1: 1 }, places: { 1: [], 2: [], 3: [], 4: [] }, day: [] };
  const work = (h, job) => {
    const q = { flat: () => Yard.quality(flat(h, Yard.gradeFor(h), skill, rnd)), jump: () => Math.max(0, 1 - round(h, Yard.levelFor(h), skill, rnd).faults / 24), groom: () => lerp(0.4, 1, skill ** 0.5) }[job];
    Yard.train(h, job, q ? q() : lerp(0.5, 1, skill), yard.day);
    yard.done.push({ horse: h.id, job });
  };
  while (yard.day <= days) {
    if (Yard.isShow(yard.day)) {
      const s = Yard.show(yard, yard.level);
      const able = Yard.inStalls(yard);
      const worth = (h) => h.schooling + h.trust * 0.5 + h.fitness * 0.4 + h.talent.jump * yard.level * 0.4;
      const h = able.sort((a, b) => worth(b) - worth(a))[0];
      s.horse = h.id;
      if (s.classes[0].kind === 'turnout') Yard.train(h, 'groom', lerp(0.4, 1, skill ** 0.5), yard.day);
      s.classes.forEach((c, i) => Yard.judged(s, i, c.kind === 'jump' ? round(h, s.level, skill, rnd) : c.kind === 'turnout' ? { score: Yard.turnout(h) } : { score: Math.round(flat(h, c.grade, skill, rnd)) }, 60));
      const r = Yard.settle(yard, s);
      log.places[s.level].push(r.place);
      if (r.opened) log.opened[yard.level] = yard.day;
    } else {
      // looks after its best three horses, and does what each lacks most
      while (Yard.left(yard) && rnd() < attention) {
        const jobs = [];
        for (const h of Yard.inStalls(yard)) for (const job of yard.offers) if (!Yard.cannot(yard, h, job)) jobs.push([({ flat: 1 - h.schooling, jump: 0.8 - h.fitness, groom: 0.75 - h.shine, hack: 0.9 - h.fitness, music: 0.8 - h.schooling }[job] || 0) + rnd() * 0.3, h, job]);
        if (!jobs.length) break;
        const [, h, job] = jobs.sort((a, b) => b[0] - a[0])[0];
        work(h, job);
      }
    }
    log.day.push(yard.horses.map((h) => [h.schooling, h.trust, h.fitness, h.shine]));
    Yard.endDay(yard);
  }
  log.yard = yard;
  return log;
}
module.exports = { play, H, Yard };

if (require.main === module) {
  const n = +process.argv[2] || 60;
  const days = +process.argv[3] || 60;
  const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : NaN);
  for (const [name, skill] of [['poor', 0.1], ['fair', 0.5], ['good', 0.95]]) {
    const logs = Array.from({ length: n }, (_, i) => play({ seed: i + 1, days, skill }));
    const top3 = [1, 2, 3, 4].map((l) => { const p = logs.flatMap((g) => g.places[l]); return p.length ? `${Math.round((p.filter((x) => x <= 3).length / p.length) * 100)}% (${Math.round((p.filter((x) => x === 1).length / p.length) * 100)}% won)` : '-'; });
    const opened = [2, 3, 4].map((l) => { const d = logs.map((g) => g.opened[l]).filter(Boolean); return `${d.length ? mean(d).toFixed(0) : '-'} (${Math.round((d.length / n) * 100)}%)`; });
    console.log(name.padEnd(5), 'top three at each level:', top3.join(', '), '| day levels 2, 3, 4 opened:', opened.join(', '), '| rosettes', mean(logs.map((g) => Yard.rosettes(g.yard))).toFixed(0), '| champion', mean(logs.map((g) => g.yard.champion || 0)).toFixed(1));
    const at = (d) => ['schooling', 'trust', 'fitness', 'shine'].map((w, k) => `${w} ${logs[0].day[d - 1].map((h) => Math.round(h[k] * 100)).join('/')}`).join(', ');
    console.log('      one yard:', [1, 20, days].map((d) => `day ${d}: ${at(d)}`).join(' | '));
  }
}
