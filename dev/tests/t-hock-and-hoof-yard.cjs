// The rules of the yard in Hock and Hoof, in Node: days and jobs, what a job does, growing older, retiring, shows, prizes,
// and how fast a poor, fair and good player gets on. Takes a few seconds.
const assert = require('assert');
const { play, H, Yard } = require('./hock-yard.cjs');
const say = (...a) => console.log('[hock-yard]', ...a);
const horse = (yard, id) => yard.horses.find((x) => x.id === id);

// ---------------------------------------------------------------- a day
{
  const yard = Yard.fresh(5);
  assert.strictEqual(yard.horses.length, 3);
  assert(yard.horses.every((h) => Yard.stageOf(h, 1) === 'working' && !Yard.cannot(yard, h, 'flat')));
  const b = horse(yard, 'bracken');
  const before = { ...b };
  const good = Yard.train(b, 'flat', 1, yard.day);
  assert(good[0].what === 'schooling' && b.schooling > before.schooling, 'a test raises schooling');
  const bad = Yard.train({ ...before, talent: before.talent }, 'flat', 0, yard.day);
  assert(bad.every((d) => d.to >= d.from), 'a bad ride never makes a horse worse');
  yard.done.push({ horse: 'bracken', job: 'flat' });
  assert(Yard.cannot(yard, b, 'flat') && !Yard.cannot(yard, b, 'jump'), 'each job once a day for each horse');
  yard.done.push({ horse: 'pewter', job: 'flat' }, { horse: 'pewter', job: 'jump' });
  assert.strictEqual(Yard.left(yard), 0);
  assert(Yard.cannot(yard, b, 'jump'), 'three jobs and the day is done');
  Yard.endDay(yard);
  assert.strictEqual(Yard.left(yard), 3);
  Yard.endDay(yard);
  assert(Yard.isShow(yard.day) && Yard.left(yard) === 0, 'every third day is a show');
  // it can be saved as it is
  const back = Yard.open(JSON.parse(JSON.stringify(yard)), 9);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(yard)));
}
// what was saved before there was a yard is brought along
{
  const yard = Yard.open(null, 3, { honey: { schooling: 0.95, rides: 4, best: { 2: 91 } } });
  assert(horse(yard, 'honey').schooling === 0.95 && horse(yard, 'honey').best[2] === 91 && horse(yard, 'pewter').schooling === 0.5);
}
// ---------------------------------------------------------------- left alone for ten years
{
  const yard = Yard.fresh(8);
  const told = [];
  for (let d = 0; d < 60; d++) told.push(...Yard.endDay(yard));
  for (const h of yard.horses) for (const k of ['trust', 'schooling', 'fitness', 'shine', 'mud']) assert(h[k] >= 0 && h[k] <= 1, `${h.name}: ${k} is ${h[k]}`);
  const [b, , honey] = yard.horses;
  assert(b.schooling >= 0.15 && b.trust >= 0.35 && b.fitness > 0.28, 'a horse left alone gets rusty, no more');
  assert(honey.retired && told.some((n) => n.kind === 'retired' && n.horse === 'honey'), 'an old horse retires by itself');
  assert.strictEqual(yard.horses.length, 3, 'and nobody ever dies');
  assert(Yard.cannot(Object.assign(yard, { day: 61 }), honey, 'flat'), 'a retired horse is not ridden');
}
// ---------------------------------------------------------------- shows
{
  const yard = Yard.fresh(2);
  yard.day = 3;
  const s = Yard.show(yard, 1);
  s.horse = 'pewter';
  s.classes.forEach((c, i) => {
    const t = Yard.judged(s, i, c.kind === 'jump' ? { faults: 0, time: 1 } : { score: 100 }, 60);
    assert(t.length === 6 && t[0].id === 'me' && t[0].place === 1, 'a perfect ride wins');
    assert.deepStrictEqual(t.map((r) => r.place), [...t.map((r) => r.place)].sort((a, b) => a - b));
  });
  const r = Yard.settle(yard, s);
  assert(r.place === 1 && r.opened && yard.level === 2 && Yard.rosettes(yard) === s.classes.length + 1, 'winning opens the next show');
  const again = Yard.show(yard, 1);
  again.horse = 'pewter';
  again.classes.forEach((c, i) => Yard.judged(again, i, c.kind === 'jump' ? { faults: 99, time: 0 } : { score: 0 }, 60));
  const was = { ...horse(yard, 'pewter') };
  const lost = Yard.settle(yard, again);
  assert(lost.place === 6 && !lost.won.length && !lost.opened && yard.level === 2, 'coming last costs nothing');
  assert(horse(yard, 'pewter').trust >= was.trust);
  // equal scores share the better place
  const t = Yard.rank('flat', { score: 80 }, [{ id: 'a', score: 80 }, { id: 'b', score: 90 }]);
  assert.deepStrictEqual(t.map((x) => [x.id, x.place]), [['b', 1], ['me', 2], ['a', 2]]);
  // the same show always has the same rivals
  assert.deepStrictEqual(Yard.rivalsIn('jump', 2, 77, 60), Yard.rivalsIn('jump', 2, 77, 60));
}
// ---------------------------------------------------------------- how fast it goes
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const at = {};
for (const [name, skill] of [['poor', 0.1], ['fair', 0.5], ['good', 0.95]]) {
  const logs = Array.from({ length: 60 }, (_, i) => play({ seed: i + 1, days: 75, skill }));
  const got = (l) => logs.filter((g) => g.opened[l]).length / logs.length;
  const day = (l) => mean(logs.filter((g) => g.opened[l]).map((g) => g.opened[l]));
  at[name] = { rosettes: mean(logs.map((g) => Yard.rosettes(g.yard))), champion: mean(logs.map((g) => g.yard.champion || 0)), all: got(4), last: day(4), first: day(2) };
  say(`${name}: ${at[name].rosettes.toFixed(0)} rosettes in 75 days, the last show opens on day ${day(4).toFixed(0)}, won it ${at[name].champion.toFixed(1)} times`);
}
assert(at.poor.all > 0.9, 'a poor rider sees every show in the end');
assert(at.poor.rosettes < at.fair.rosettes && at.fair.rosettes < at.good.rosettes && at.poor.champion < 0.5, 'better riding wins more');
assert(at.poor.first < 14, 'and nobody is stuck at the first one');
