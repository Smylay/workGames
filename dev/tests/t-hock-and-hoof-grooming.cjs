// Grooming in Hock and Hoof, in Node: mud comes off with the right brush, a well-kept horse takes less time, the places a
// horse loves can be found by its mood, and nothing is ever lost by it.
const assert = require('assert');
const { groom, H, DT } = require('./hock-groomer.cjs');
const { Yard } = require('./hock-yard.cjs');
const say = (...a) => console.log('[hock-groom]', ...a);
const { NX, NY, CELL, X0 } = H.COAT;
const at = (x, y, side = 0) => (side * NX * NY + Math.floor(y / CELL) * NX + Math.floor((x - X0) / CELL)) * 4;

// ---------------------------------------------------------------- the coat
{
  const total = (c, k) => c.reduce((s, v, i) => s + (i % 4 === k ? v : 0), 0);
  const coats = [0, 0.3, 0.7, 1].map((mud) => H.coatOf({ mud, shine: 0.5, seed: 4 }));
  const mud = coats.map((c) => total(c, 0));
  assert(mud[0] === 0 && mud[1] > 0 && mud[2] > mud[1] * 1.4 && mud[3] > mud[2], `more mud is more mud: ${mud}`);
  assert.deepStrictEqual([...coats[1].slice(0, 9000)], [...H.coatOf({ mud: 0.3, shine: 0.5, seed: 4 }).slice(0, 9000)], 'the same every time');
  assert(total(H.coatOf({ mud: 0.5, shine: 0.5, seed: 5 }), 0) !== total(H.coatOf({ mud: 0.5, shine: 0.5, seed: 6 }), 0), 'and different every day');
  assert(total(H.coatOf({ mud: 0, shine: 1, seed: 1 }), 1) < total(H.coatOf({ mud: 0, shine: 0, seed: 1 }), 1), 'a dull coat is dusty');
}

// ---------------------------------------------------------------- the brushes
/** Rub one place with one tool for this many seconds. */
function rub(g, x, y, tool, secs, { speed = 2, side = 0, r = 0.05 } = {}) {
  let was = [x, y];
  let a = 0;
  for (let t = 0; t < secs; t += DT) {
    a += (speed * DT) / r;
    const next = [x + Math.cos(a) * r, y + Math.sin(a) * r];
    g.stroke(side, was, next, tool, DT);
    was = next;
    g.step(DT);
  }
}
const dirty = (mud = 255, dust = 0, shine = 0) => {
  const c = H.coatOf({ mud: 0, shine: 0, seed: 1 });
  for (let i = 0; i < c.length; i += 4) if (c[i + 3]) [c[i], c[i + 1], c[i + 2]] = [mud, dust, shine];
  return c;
};
{
  const plain = { seed: 1, mud: 1, shine: 0 };
  const spot = [0.3, 1.32];
  const comb = H.grooming(plain, { coat: dirty() });
  rub(comb, ...spot, 'comb', 1);
  assert(comb.data[at(...spot)] < 60, 'the comb gets mud off');
  assert(comb.data[at(...spot) + 1] > 60, 'and leaves dust');
  const soft = H.grooming(plain, { coat: dirty() });
  rub(soft, ...spot, 'brush', 1);
  assert(soft.data[at(...spot)] > 120, 'the soft brush does little to mud');
  rub(comb, ...spot, 'brush', 1.5);
  assert(comb.data[at(...spot) + 1] < 30 && comb.data[at(...spot) + 2] > 150, 'the soft brush takes the dust and brings a shine');
  assert(comb.data[at(...spot, 1)] === 255, 'the other side is as it was');
  const leg = H.grooming(plain, { coat: dirty() });
  rub(leg, 0.5, 0.45, 'brush', 1, { r: 0.03 });
  assert(leg.data[at(0.5, 0.45)] < 110 && leg.mood > -0.2, 'on a leg the soft brush does it');
  rub(leg, 0.5, 0.45, 'comb', 1.5, { r: 0.03 });
  assert(leg.mood < -0.3, `and the comb is not welcome there: ${leg.mood}`);
}

// ---------------------------------------------------------------- what a horse thinks
{
  const loves = new Set();
  const hates = new Set();
  for (let seed = 1; seed < 40; seed++) {
    const taste = H.tasteOf({ seed });
    loves.add(taste.loves);
    hates.add(taste.hates);
    assert.deepStrictEqual(taste, H.tasteOf({ seed }));
    const g = H.grooming({ seed, mud: 0.4, shine: 0.4 }, { seed: seed * 3 });
    assert(g.loved.length === 2 && g.loved[0].place === taste.loves && g.loved[1].place !== taste.loves);
    for (const l of g.loved) assert(H.onBody(l.x, l.y), `${l.place} is on the horse`);
    // nearer is better, all the way in
    const [l] = g.loved;
    const feel = [0.5, 0.35, 0.2, 0.05].map((d) => {
      const one = H.grooming({ seed, mud: 0, shine: 1 }, { seed: seed * 3 });
      one.loved.splice(1);
      const y = l.y - d * 0.7;
      const x = l.x + (l.x > 0.5 ? -1 : 1) * d * 0.7;
      one.stroke(0, [x, y], [x + 0.02, y], 'brush', DT);
      return one.warm;
    });
    assert(feel.every((v, i) => !i || v >= feel[i - 1]) && feel[3] > 0.9, `warmer towards ${l.place}: ${feel.map((v) => v.toFixed(2))}`);
  }
  assert(loves.size >= 6 && hates.size === 3, 'horses differ');
  // rough handling: it says so, and forgives
  const g = H.grooming({ seed: 2, mud: 0.4, shine: 0.4 }, { seed: 2 });
  rub(g, 0.2, 1.42, 'comb', 4, { speed: 11, r: 0.2 });
  assert(g.upsets >= 1 && g.news.some((n) => n.kind === 'cross' && n.why === 'That is too rough'), JSON.stringify(g.news));
  const was = g.mood;
  for (let t = 0; t < 4; t += DT) g.step(DT);
  assert(was < -0.4 && g.mood > -0.2 && !g.away, `left alone it settles: ${was} to ${g.mood}`);
}

// ---------------------------------------------------------------- whole horses
{
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  const some = (mud, shine, skill, n = 2) => Array.from({ length: n }, (_, i) => i + 1).map((i) => groom({ horse: { seed: i * 3, mud, shine }, seed: i * 7, skill }));
  const kept = some(0.1, 0.85, 1);
  const filthy = some(1, 0, 1);
  const lazy = some(1, 0, 0, 5); // five, because a careless hand sometimes lands on a loved place by luck
  const careless = some(0.4, 0.5, 0, 5);
  assert(mean(kept.map((r) => r.time)) < mean(filthy.map((r) => r.time)) * 0.75, 'a well-kept horse takes less time');
  assert(filthy.every((r) => r.quality > 0.93 && r.g.finished() && r.time < 110), `a filthy horse can be made perfect: ${filthy.map((r) => r.quality)}`);
  assert(mean(lazy.map((r) => r.quality)) < mean(filthy.map((r) => r.quality)) - 0.12, `but not without trying: ${lazy.map((r) => r.quality.toFixed(2))}`);
  assert(careless.every((r) => r.quality < 0.6), `a quick wipe is worth little: ${careless.map((r) => r.quality.toFixed(2))}`);
  assert(filthy.every((r) => r.g.left() < 0.05) && lazy.every((r) => r.g.left() < 0.4));
  say(`kept ${mean(kept.map((r) => r.time)).toFixed(0)} s, filthy ${mean(filthy.map((r) => r.time)).toFixed(0)} s; quality ${mean(filthy.map((r) => r.quality)).toFixed(2)} with care, ${mean(lazy.map((r) => r.quality)).toFixed(2)} without`);
}

// ---------------------------------------------------------------- the yard
{
  const yard = Yard.fresh(3);
  const [h] = yard.horses;
  Object.assign(h, { mud: 0.8, shine: 0.1, trust: 0.4 });
  const before = Yard.turnout(h);
  const did = Yard.train(h, 'groom', 1, 1, { mud: 0 });
  assert(h.mud === 0 && h.shine > 0.8 && h.trust > 0.44 && did.length === 2 && !h.rides, JSON.stringify([h.mud, h.shine, h.trust, did]));
  assert(Yard.turnout(h) > before + 40, 'the judge sees it');
  const shine = h.shine;
  Yard.train(h, 'groom', 0, 1);
  assert(h.shine === shine, 'a poor job takes nothing away');
  // kept up for days it shines more than one day can make it
  for (let d = 0; d < 5; d++) (h.shine *= 0.72), Yard.train(h, 'groom', 1, 1);
  assert(h.shine > shine, 'day after day is better than once');
  Yard.train(h, 'hack', 1, 1);
  assert(h.mud > 0.1, 'and a ride out makes it muddy again');
  // anybody but a foal can be groomed
  yard.offers = ['groom', 'flat', 'jump', 'hack'];
  yard.horses.push(Yard.make(1, { id: 'young', name: 'Young', sex: 'f', years: 2, coat: 'bay', seed: 5, schooling: 0, trust: 0.2, fitness: 0.3, talent: { jump: 0.5, pace: 0.5, bold: 0.5 } }), Yard.make(1, { id: 'foal', name: 'Foal', sex: 'f', years: 0.3, coat: 'bay', seed: 6, schooling: 0, trust: 0.2, fitness: 0.3, talent: { jump: 0.5, pace: 0.5, bold: 0.5 } }));
  const [young, foal] = yard.horses.slice(-2);
  assert.strictEqual(Yard.cannot(yard, young, 'groom'), '');
  assert(Yard.cannot(yard, young, 'flat') && Yard.cannot(yard, foal, 'groom'));
  h.retired = true;
  assert.strictEqual(Yard.cannot(yard, h, 'groom'), '');
  // every show has a class for it, and a filthy horse loses it
  for (const level of Yard.LEVELS) {
    const s = Yard.show(yard, level);
    const i = s.classes.findIndex((c) => c.kind === 'turnout');
    assert(i === 0, `turnout comes first at level ${level}`);
    const place = (score) => Yard.judged(s, i, { score }).find((r) => r.id === 'me').place;
    assert(place(Yard.turnout({ mud: 1, shine: 0 })) === 6 && place(100) === 1);
  }
}
say('all well');
