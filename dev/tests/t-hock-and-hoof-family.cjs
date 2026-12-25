// Families in Hock and Hoof, in Node: who can have a foal, what it gets from its parents, the colours the odds promise,
// growing up, stalls and the field, strangers, and that nobody is ever left without a horse to ride.
const assert = require('assert');
const { play, H, Yard } = require('./hock-yard.cjs');
const Coats = require('../../games/_shared/horse/coats.js');
const { Family } = H;
const say = (...a) => console.log('[hock-family]', ...a);
const id = (yard, x) => yard.horses.find((h) => h.id === x);

// ---------------------------------------------------------------- the pages of the book
{
  const pages = Family.PAGES.map((p) => p.id);
  assert.deepStrictEqual([...pages].sort(), Object.keys(Coats.PAGES).sort(), 'every colour has a page and a line about it');
  assert(Family.PAGES.every((p) => p.name && p.how));
  // and every page can be reached: some pair of genes gives it
  const rnd = H.dice(4);
  const seen = new Set();
  for (let i = 0; i < 20000; i++) seen.add(Coats.page(Coats.make(Object.fromEntries(Coats.LOCI.map((l) => [l, [rnd() < 0.5 ? 1 : 0, rnd() < 0.5 ? 1 : 0].sort((a, b) => b - a)])))));
  assert.strictEqual(seen.size, pages.length, `pages nobody can fill: ${pages.filter((p) => !seen.has(p))}`);
}

// ---------------------------------------------------------------- pairs
{
  const yard = Yard.fresh(5);
  const [bracken, pewter, honey] = yard.horses;
  assert.strictEqual(Family.mares(yard).length, 2);
  assert.strictEqual(Family.whyNot(yard, bracken, pewter), '');
  assert(Family.whyNot(yard, pewter, bracken), 'a stallion has no foals');
  // the odds add up, know their page, and the foals come out as they say
  const odds = Family.odds(bracken, pewter);
  assert(Math.abs(odds.reduce((a, o) => a + o.chance, 0) - 1) < 1e-9 && odds.every((o) => Coats.PAGES[o.page]));
  const rnd = H.dice(9);
  const got = {};
  for (let i = 0; i < 6000; i++) {
    const p = Coats.page(Coats.breed(bracken.genes, pewter.genes, rnd));
    got[p] = (got[p] || 0) + 1 / 6000;
  }
  const want = {};
  for (const o of odds) want[o.page] = (want[o.page] || 0) + o.chance;
  for (const p in want) assert(Math.abs((got[p] || 0) - want[p]) < 0.03, `${p}: ${got[p]} against ${want[p]}`);
  assert(Object.keys(got).every((p) => want[p]), 'no foal of a colour that was not promised');

  // she is in foal, and it comes when it should
  Family.pair(yard, bracken, pewter);
  assert.strictEqual(bracken.foal.due, 1 + Family.CARRY);
  assert(Family.whyNot(yard, bracken, pewter), 'one at a time');
  assert(!Yard.cannotShow(yard, bracken), 'she works on for a while');
  const rested = [];
  let news = [];
  const hopes = Family.hopes(bracken, pewter);
  while (!news.some((n) => n.kind === 'born')) {
    news = Yard.endDay(yard);
    if (Yard.cannotShow(yard, bracken)) rested.push(yard.day);
    assert(yard.day < 9, 'the foal comes');
  }
  const { horse, dam, page } = news.find((n) => n.kind === 'born');
  const foal = id(yard, horse);
  assert(dam === 'bracken' && page && yard.book[page].id === horse && yard.newborn[0] === horse, 'the first of its colour goes in the book');
  assert.strictEqual(Yard.stageOf(foal, yard.day), 'foal');
  assert(foal.from.dam.name === 'Bracken' && foal.from.sire.name === 'Pewter' && !bracken.foal);
  for (const k of Family.TALENTS) assert(foal.talent[k] >= hopes[k][0] - 0.01 && foal.talent[k] <= hopes[k][1] + 0.01, `${k} is within what was promised`);
  assert(Yard.cannot(yard, foal, 'flat') && Yard.cannot(yard, foal, 'groom'), 'a foal does no work');
  // it can be saved half way
  assert.deepStrictEqual(JSON.parse(JSON.stringify(Yard.open(JSON.parse(JSON.stringify(yard)), 1))), JSON.parse(JSON.stringify(yard)));
  // mother and foal, then back to work
  assert(/with her foal/.test(Yard.cannotShow(yard, bracken)) && Family.whyNot(yard, bracken, pewter));
  assert(Family.whyStay(yard, foal));
  Yard.endDay(yard);
  Yard.endDay(yard);
  assert(!Yard.cannotShow(yard, bracken), 'she can work again after two days');
  Yard.endDay(yard);
  assert(!Family.whyNot(yard, bracken, pewter), 'and have another once it is weaned');
  // relations
  const sister = Yard.make(yard.day, { ...foal, id: 'x', name: 'X', sex: 'f', years: 5 });
  const brother = Yard.make(yard.day, { ...foal, id: 'y', name: 'Y', sex: 'm', years: 5 });
  assert(/closely related/.test(Family.whyNot(yard, sister, pewter)) && /closely related/.test(Family.whyNot(yard, sister, brother)) && !Family.whyNot(yard, honey, brother));
  // it grows up, and finds the stalls full
  const told = [];
  while (Yard.ageOf(foal, yard.day) < Yard.GROWN) told.push(...Yard.endDay(yard));
  assert(told.some((n) => n.kind === 'yearling' && n.horse === horse) && told.some((n) => n.kind === 'waiting' && n.horse === horse));
  assert.strictEqual(Yard.stageOf(foal, yard.day), 'out');
  assert(foal.schooling >= 0.05 && Yard.cannot(yard, foal, 'flat'));
  assert(!Family.bringIn(yard, foal), 'no stall is free');
  assert(Family.turnOut(yard, honey) && Family.bringIn(yard, foal), 'until one horse goes out');
  assert(Yard.stageOf(foal, yard.day) === 'working' && Yard.stageOf(honey, yard.day) === 'out');
  assert(Family.letGo(yard, honey) && !id(yard, 'honey') && !Family.letGo(yard, pewter), 'a new home, but not for one in a stall');
  Family.turnOut(yard, foal);
  Family.turnOut(yard, bracken);
  assert(Family.whyKeep(yard, pewter) && !Family.turnOut(yard, pewter), 'one horse always stays in');
}

// ---------------------------------------------------------------- better parents, better foals
{
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  const from = (jump) => mean(Array.from({ length: 60 }, (_, i) => {
    const yard = Yard.fresh(i + 1);
    const m = yard.horses[0];
    m.talent = { jump, pace: 0.5, bold: 0.5 };
    Family.pair(yard, m, { ...yard.horses[1], talent: { jump, pace: 0.5, bold: 0.5 } });
    for (let d = 0; d < Family.CARRY; d++) Yard.endDay(yard);
    return yard.horses.find((h) => h.from).talent.jump;
  }));
  const [low, high] = [from(0.3), from(0.85)];
  assert(low < 0.36 && high > 0.78, `foals take after their parents: ${low.toFixed(2)}, ${high.toFixed(2)}`);
}

// ---------------------------------------------------------------- visitors and strangers
{
  const yard = Yard.fresh(12);
  const names = new Set();
  let odd = 0;
  for (let t = 0; t < 14; t++) {
    const v = Family.visitors(yard);
    assert.deepStrictEqual(v, Family.visitors(yard), 'the same two all day');
    assert(v.length === 2 && v[0].name !== v[1].name && v.every((s) => s.sex === 'm' && Family.TALENTS.some((k) => s.talent[k] > 0.6)));
    assert(!Family.whyNot(yard, yard.horses[0], v[0]));
    v.forEach((s) => names.add(s.name));
    if (['cr', 'd', 'g', 'rn', 'to'].some((l) => v[1].genes[l][0])) odd++;
    yard.day += Yard.SHOW;
  }
  assert(names.size > 10 && odd === 14, `${names.size} visitors, ${odd} of them out of the ordinary`);
}
{
  // a stall comes free: after the next show somebody asks for it
  const yard = Yard.fresh(3);
  yard.horses = yard.horses.filter((h) => h.sex === 'm');
  while (!yard.looking) Yard.endDay(yard);
  assert(Yard.isShow(yard.day - 1) && yard.looking.sex === 'f', 'a mare, as there is none');
  assert(Family.takeIn(yard) && !yard.looking && yard.horses.length === 2 && !Yard.cannot(yard, yard.horses[1], 'flat'));
}
{
  // everybody retired: a horse arrives by itself. If one is living out, it comes in instead
  const yard = Yard.fresh(3);
  yard.horses.forEach((h) => (h.retired = true));
  assert(Yard.endDay(yard).some((n) => n.kind === 'arrived') && Yard.inStalls(yard).length === 1);
  const again = Yard.fresh(3);
  again.horses.forEach((h, i) => (i ? (h.retired = true) : (h.out = true)));
  assert(Yard.endDay(again).some((n) => n.kind === 'grown' && n.horse === 'bracken') && Yard.stageOf(again.horses[0], again.day) === 'working');
}

// ---------------------------------------------------------------- years of it
{
  const logs = Array.from({ length: 16 }, (_, i) => play({ seed: i + 1, days: 150, skill: 0.6 }));
  const mean = (f) => logs.reduce((a, g) => a + f(g), 0) / logs.length;
  assert(logs.every((g) => g.stuck === 0), 'there is always a horse to ride');
  assert(logs.every((g) => g.yard.horses.length <= 6 + Family.FIELD + 1), 'and never more than there is room for');
  assert(logs.every((g) => new Set(g.yard.horses.map((h) => h.id)).size === g.yard.horses.length), 'no two with the same id');
  assert(mean((g) => g.foals) > 8 && mean((g) => Object.keys(g.yard.book).length) > 5);
  assert(logs.some((g) => g.homebred > 0), 'horses bred here go to shows');
  say(`in 150 days: ${mean((g) => g.foals).toFixed(0)} foals, ${mean((g) => Object.keys(g.yard.book).length).toFixed(1)} colours, ${mean((g) => g.homebred).toFixed(0)} shows on a horse bred here`);
}
say('all well');
