// Winning a foal's trust in Hock and Hoof, in Node: somebody who watches its ears gets there sooner and with less fuss than
// somebody who walks straight at it, both get there in the end, and it never costs anything.
const assert = require('assert');
const { meet, H, DT } = require('./hock-friend.cjs');
const { Yard } = require('./hock-yard.cjs');
const { STAGES, SIGNS, SHOWS, FIELD, OFF, tellOf, aimOf } = H.Trust;
const say = (...a) => console.log('[hock-trust]', ...a);
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;

// ---------------------------------------------------------------- reading it
{
  const first = [0, 0, 0];
  for (let seed = 0; seed < 60; seed++) first[SIGNS.indexOf(tellOf({ seed }))]++;
  assert(first.every((n) => n > 10), `each sign comes first in some foals: ${first}`);
  // its own sign comes first, and there is time between that and it going
  for (let seed = 1; seed < 7; seed++) {
    const foal = { trust: 0.15, bold: 0.5, learnt: 0, seed };
    let warned = 0;
    let gone = 0;
    let wrong = false;
    let last = 0;
    meet({ foal, seed, skill: 0, each(t) {
      if (t.spooks || t.time > 40) return void (gone = gone || t.time);
      const { signs } = t;
      const mine = signs[t.first];
      for (const s of SIGNS) if (s !== t.first && signs[s] > 0.05 && mine < 0.5) wrong = true;
      if (mine > 0.3 && !warned) warned = t.time;
      assert(Math.abs(t.fear - last) < 0.03, 'nothing happens in an instant');
      last = t.fear;
    } });
    assert(!wrong, 'the first sign is the first');
    assert(warned && gone - warned > 0.8, `${gone - warned} s to see it coming`);
  }
  assert(SHOWS[0] < SHOWS[1] && SHOWS[1] < SHOWS[2] && SHOWS[2] < OFF);
}

// ---------------------------------------------------------------- how far people get
const stage = [['new and shy', { trust: 0.12, bold: 0.25, learnt: 0 }], ['new and bold', { trust: 0.15, bold: 0.8, learnt: 0 }], ['has sniffed', { trust: 0.4, bold: 0.5, learnt: 2 }], ['a friend', { trust: 0.7, bold: 0.5, learnt: 4 }]];
for (const [name, foal] of stage) {
  const by = [0, 0.5, 1].map((skill) => Array.from({ length: 8 }, (_, i) => meet({ foal: { ...foal, seed: i + 1 }, seed: i * 7 + 2, skill })));
  const q = by.map((r) => mean(r.map((t) => t.quality())));
  const secs = by.map((r) => mean(r.map((t) => t.time)));
  say(name, 'quality', q.map((v) => v.toFixed(2)).join(' '), 'seconds', secs.map((v) => v.toFixed(0)).join(' '));
  assert(q[0] < q[1] && q[1] < q[2] && q[2] > 0.9, `${name}: better reading, better work: ${q}`);
  assert(q[0] > 0.3, 'nobody comes away with nothing');
  assert(secs[2] > 18 && Math.max(...secs) < 124, `${name}: one to two minutes: ${secs}`);
  assert(mean(by[2].map((t) => t.reached)) > aimOf(foal) + 0.6, 'a good reader gets what was to be had');
  for (const t of by.flat()) assert(t.reached <= STAGES.length && t.quality() > 0 && t.quality() <= 1);
}
// one thing more each time, and not everything on the first day
assert.deepStrictEqual([0, 1, 2, 3, 4].map((learnt) => aimOf({ learnt })), [1, 1, 2, 3, 3]);
{
  const t = meet({ foal: { trust: 0.1, bold: 0.5, learnt: 0, seed: 4 }, seed: 9, skill: 1 });
  assert.strictEqual(t.reached, 2, 'the first day is over when it has sniffed her hand');
}

// ---------------------------------------------------------------- nobody walks through anybody
for (let seed = 1; seed < 9; seed++) {
  let close = 9;
  let far = 0;
  let tree = 9;
  let last = null;
  const age = [0.1, 0.5, 1.5, 3][seed % 4];
  const t = meet({ foal: { trust: 0.3 + (seed % 3) * 0.2, bold: 0.5, learnt: 3, seed }, seed: seed * 3, skill: (seed % 3) / 2, age, each(me, dt, horse) {
    const { body } = me.gap();
    close = Math.min(close, body);
    for (const p of [me.you, horse.at]) {
      far = Math.max(far, Math.hypot(p.x - FIELD.x, p.z - FIELD.z));
      for (const [x, z] of FIELD.trees) tree = Math.min(tree, Math.hypot(p.x - x, p.z - z));
      assert(p.z > 12.5, 'the ring is fenced');
    }
    if (last) assert(Math.hypot(me.you.x - last.x, me.you.z - last.z) < 1.2 * DT, 'she walks');
    last = { ...me.you };
  } });
  assert(t.over);
  assert(close > 0.3 && tree > 0.9 && far < 15.5, `seed ${seed}: ${close.toFixed(2)} from it, ${tree.toFixed(2)} from a tree, ${far.toFixed(1)} out`);
}

// ---------------------------------------------------------------- in the yard
{
  const yard = Yard.open(null, null, 5);
  assert(!yard.offers.includes('trust'), 'no foal, no such job');
  const foal = Yard.make(yard.day, { id: 'f', name: 'Fig', seed: 9, coat: 'bay', years: 0.2, schooling: 0, fitness: 0.2, talent: { jump: 0.5, pace: 0.5, bold: 0.5 } });
  Object.assign(foal, { trust: 0.1 });
  yard.horses.push(foal);
  yard.offers = Yard.offers(yard);
  assert(yard.offers.includes('trust') && yard.offers.filter((j) => j !== 'trust').length <= 4);
  // one visit a day is not taken from the three jobs
  for (const job of ['flat', 'jump', 'hack']) yard.done.push({ horse: 'pewter', job });
  assert(Yard.left(yard) === 0 && !Yard.cannot(yard, foal, 'trust') && Yard.cannot(yard, foal, 'groom'));
  yard.done.push({ horse: 'f', job: 'trust' });
  assert(Yard.left(yard) === 0 && Yard.cannot(yard, foal, 'trust'));
  yard.done.length = 0;
  yard.done.push({ horse: 'f', job: 'trust' });
  assert.strictEqual(Yard.left(yard), 3);
  yard.done.length = 0;
  assert.strictEqual(Yard.cannot(yard, foal, 'trust'), '');
  assert(Yard.cannot(yard, yard.horses[0], 'trust'), 'only with one that is still growing');
  const was = foal.trust;
  Yard.train(foal, 'trust', 1, yard.day);
  assert(foal.trust > was + 0.1 && foal.trust < 0.5, `${foal.trust}`);
  // over a season or two it comes to trust her, and knows more when it is grown
  for (let i = 0; i < 9; i++) Yard.train(foal, 'trust', 0.9, yard.day);
  assert(foal.trust > 0.75, `${foal.trust}`);
}
say('ok');
