// A scripted player for the yard in Hock and Hoof, in Node: goes to work, trains, and enters every show it can. For setting
// the numbers in yard.js. It does not ride: what a ride scores is taken from what the scripted riders get (hock-rider.cjs
// and hock-jumper.cjs), so thousands of days take a second.
//   node dev/tests/hock-yard.cjs [yards] [days]
const path = require('path');
const base = path.resolve(__dirname, '..', '..', 'games', 'hock-and-hoof');
for (const f of ['ring', 'ride', 'course', 'yard', 'family', 'groom']) require(path.join(base, `${f}.js`));
const H = (globalThis.window || globalThis).HockAndHoof; // hock-rider.cjs makes a window
const { Yard, Family } = H;
const lerp = (a, b, t) => a + (b - a) * t;

/** What a rider of this skill (0 poor, 0.5 fair, 1 good) gets on this horse. Read off the two scripted riders. */
function flat(h, grade, skill, rnd) {
  const best = lerp([0, 86, 74, 70][grade], [0, 97, 94, 93][grade], skill ** 0.7);
  return Math.min(99, best + (h.schooling - 0.5) * (grade - 1) * 7 + (h.trust - 0.5) * 3 + (rnd() - 0.5) * 7);
}
function music(h, grade, skill, rnd) {
  return Math.min(100, lerp([0, 80, 78, 73][grade], [0, 100, 100, 99][grade], skill ** 0.75) + (h.schooling - 0.5) * 6 + (rnd() - 0.5) * 7);
}
function round(h, level, skill, rnd) {
  const s = h.schooling;
  const spare = H.scope({ schooling: s, talent: h.talent }) - 0.12 * (1 - h.fitness) - H.LEVELS[level].to;
  const hope = [0, 4.5, 6, 9, 17][level] * (1.35 - skill) * lerp(1.7, 0.45, s) * lerp(1.25, 0.8, h.trust) * Math.exp(1.5 * (0.5 - h.talent.jump)) + Math.max(0, -spare) * 40;
  const faults = Math.max(0, Math.round((hope * (0.25 + rnd() * 1.5)) / 4)) * 4;
  return { faults, time: 60 * lerp(0.95, 0.8, skill) + faults * 0.6 };
}

function play({ seed = 1, days = 60, skill = 0.5, attention = 1, breeding = true } = {}) {
  const yard = Yard.fresh(seed);
  const rnd = H.dice(seed * 77);
  const log = { opened: { 1: 1 }, places: { 1: [], 2: [], 3: [], 4: [] }, day: [], foals: 0, bred: 0, homebred: 0, stuck: 0, news: [] };
  const work = (h, job) => {
    const q = { flat: () => Yard.quality(flat(h, Yard.gradeFor(h), skill, rnd)), music: () => Yard.quality(music(h, Yard.gradeFor(h), skill, rnd)), jump: () => Math.max(0, 1 - round(h, Yard.levelFor(h), skill, rnd).faults / 24), groom: () => lerp(0.4, 1, skill ** 0.5), trust: () => lerp(0.55, 1, skill) }[job];
    Yard.train(h, job, q ? q() : lerp(0.5, 1, skill), yard.day);
    yard.done.push({ horse: h.id, job });
  };
  /** Keep the stalls full of the best, and one or two foals on the way. */
  const family = () => {
    if (yard.looking) Family.takeIn(yard);
    const promise = (h) => h.talent.jump * 2 + h.talent.bold + h.talent.pace * 0.5;
    const inWork = Yard.inStalls(yard);
    const waits = yard.horses.filter((h) => Yard.stageOf(h, yard.day) === 'out').sort((a, b) => promise(b) - promise(a))[0];
    // a better one is waiting: the least use of those in the stalls makes room
    const use = (h) => promise(h) + h.schooling * 2.5;
    const least = [...inWork].sort((a, b) => use(a) - use(b))[0];
    if (waits && !Family.free(yard) && inWork.length > 3 && promise(waits) > promise(least) && !least.foal) Family.turnOut(yard, least);
    // the field is for foals and mares, not for everybody
    if (Family.inField(yard).length > 7) {
      const spare = Family.inField(yard).filter((h) => !Family.whyStay(yard, h)).sort((a, b) => promise(a) - promise(b))[0];
      if (spare) Family.letGo(yard, spare);
    }
    for (const h of yard.horses) if (Yard.stageOf(h, yard.day) === 'out') Family.bringIn(yard, h);
    if (!breeding || yard.horses.filter((h) => h.foal || Yard.ageOf(h, yard.day) < Yard.GROWN).length > 2) return;
    const best = (list) => [...list].sort((a, b) => promise(b) - promise(a));
    // not the only two horses there are to ride
    const mare = best(Family.mares(yard).filter((m) => !Family.whyNot(yard, m) && (Yard.stageOf(m, yard.day) !== 'working' || Yard.inStalls(yard).length > 2)))[0];
    const sire = mare && best([...Family.sires(yard), ...Family.visitors(yard)].filter((s) => !Family.whyNot(yard, mare, s)))[0];
    if (sire && Family.pair(yard, mare, sire)) log.bred++;
  };
  while (yard.day <= days) {
    family();
    if (!Yard.inStalls(yard).length) log.stuck++;
    if (Yard.isShow(yard.day)) {
      const s = Yard.show(yard, yard.level);
      const able = Yard.inStalls(yard).filter((h) => !Yard.cannotShow(yard, h));
      if (!able.length) {
        log.stuck++;
        Yard.endDay(yard);
        continue;
      }
      const worth = (h) => h.schooling + h.trust * 0.5 + h.fitness * 0.4 + h.talent.jump * yard.level * 0.4;
      const h = able.sort((a, b) => worth(b) - worth(a))[0];
      s.horse = h.id;
      if (h.from) log.homebred++;
      if (s.classes[0].kind === 'turnout') Yard.train(h, 'groom', lerp(0.4, 1, skill ** 0.5), yard.day);
      s.classes.forEach((c, i) => Yard.judged(s, i, c.kind === 'jump' ? round(h, s.level, skill, rnd) : c.kind === 'turnout' ? { score: Yard.turnout(h) } : { score: Math.round((c.kind === 'music' ? music : flat)(h, c.grade, skill, rnd)) }, 60));
      const r = Yard.settle(yard, s);
      log.places[s.level].push(r.place);
      if (r.opened) log.opened[yard.level] = yard.day;
    } else {
      // looks after its best three horses, and does what each lacks most
      while (Yard.left(yard) && rnd() < attention) {
        const jobs = [];
        const pick = Yard.inStalls(yard).sort((a, b) => b.schooling * 2 + b.talent.jump * 2 + b.trust - (a.schooling * 2 + a.talent.jump * 2 + a.trust)).slice(0, 3);
        // and one growing up, until it trusts people
        const young = yard.horses.filter((h) => Yard.ageOf(h, yard.day) < Yard.GROWN && h.trust < 0.85).sort((a, b) => b.talent.jump - a.talent.jump)[0];
        if (young && Yard.isFree(yard, 'trust') && !Yard.cannot(yard, young, 'trust')) work(young, 'trust');
        for (const h of pick) for (const job of yard.offers) if (!Yard.cannot(yard, h, job)) jobs.push([({ flat: 1 - h.schooling, jump: 0.8 - h.fitness, groom: 0.75 - h.shine, hack: 0.9 - h.fitness, music: 0.8 - h.schooling, trust: 0.8 - h.trust }[job] || 0) + rnd() * 0.3, h, job]);
        if (!jobs.length) break;
        const [, h, job] = jobs.sort((a, b) => b[0] - a[0])[0];
        work(h, job);
      }
    }
    log.day.push(yard.horses.map((h) => [h.schooling, h.trust, h.fitness, h.shine]));
    for (const n of Yard.endDay(yard)) {
      log.news.push({ day: yard.day, ...n });
      if (n.kind === 'born') log.foals++;
      if (yard.horses.length > 24) throw new Error('too many horses');
    }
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
    console.log(name.padEnd(5), 'top three at each level:', top3.join(', '), '| day levels 2, 3, 4 opened:', opened.join(', '), '| rosettes', mean(logs.map((g) => Yard.rosettes(g.yard))).toFixed(0), '| champion', mean(logs.map((g) => g.yard.champion || 0)).toFixed(1), '| foals', mean(logs.map((g) => g.foals)).toFixed(1), 'coats', mean(logs.map((g) => Object.keys(g.yard.book).length)).toFixed(1), 'shows on a home-bred', mean(logs.map((g) => g.homebred)).toFixed(1), 'horses', mean(logs.map((g) => g.yard.horses.length)).toFixed(1), 'days with nobody to ride', mean(logs.map((g) => g.stuck)).toFixed(2));
    const at = (d) => ['schooling', 'trust', 'fitness', 'shine'].map((w, k) => `${w} ${logs[0].day[d - 1].map((h) => Math.round(h[k] * 100)).join('/')}`).join(', ');
    console.log('      one yard:', [1, 20, days].map((d) => `day ${d}: ${at(d)}`).join(' | '));
  }
}
