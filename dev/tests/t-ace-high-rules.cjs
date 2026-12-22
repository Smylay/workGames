// Boomtown's rules, in Node with no page: what hands and rockets are worth, that a run holds together
// whatever a player does, and that planning is what wins (measured with the scripted players).
const assert = require('assert');
const { rules: R, sample } = require('./boomtown-bot.cjs');

const c = (text) => ({ r: { A: 14, K: 13, Q: 12, J: 11 }[text.slice(0, -1)] || +text.slice(0, -1), s: '♠♥♣♦'.indexOf(text.slice(-1)) });
const cards = (text) => text.split(' ').map(c);
const check = (name, fn) => {
  fn();
  console.log(`ok  ${name}`);
};
const rnd = Math.random;
const pick = (list) => list[Math.floor(rnd() * list.length)];

check('hands are recognised', () => {
  for (const [text, want] of [
    ['A♠ K♠ Q♠ J♠ 10♠', 'sflush'], ['A♥ 2♠ 3♣ 4♦ 5♥', 'straight'], ['10♥ J♠ Q♣ K♦ A♥', 'straight'], ['J♥ Q♠ K♣ A♦ 2♥', 'high'],
    ['2♥ 2♠ 2♣ 2♦ 9♥', 'quads'], ['3♥ 9♠ 3♣ 9♦ 3♠', 'fullhouse'], ['2♥ 7♥ 9♥ J♥ K♥', 'flush'], ['5♥ 5♠ 5♣ K♦', 'trips'],
    ['5♥ 9♠ 5♣ 9♦ A♥', 'twopair'], ['5♥ 5♠ 9♣ K♦', 'pair'], ['7♦', 'high'], ['2♥ 3♥ 4♥ 5♥', 'high'],
  ]) assert.equal(R.evaluate(cards(text)).type, want, text);
});

/** The late-game rocket from the design: same five cards, two orders. */
const lateRun = () => {
  const run = R.newRun();
  run.fittings = [{ id: 'kick' }, { id: 'over' }, { id: 'furnace' }];
  run.levels.fullhouse = 3;
  run.depot = 9000;
  return run;
};
check('stage order decides the height', () => {
  const near = (got, want) => assert.ok(Math.abs(got - want) < 0.001, `${got}, wanted ${want}`);
  near(R.fly(lateRun(), cards('K♥ K♠ K♣ 6♦ 6♥')).end, 14155.128);
  near(R.fly(lateRun(), cards('6♥ K♠ K♣ K♥ 6♦')).end, 34350.3342);
});

check('each suit does its own job', () => {
  const run = R.newRun();
  const lift = (text) => R.fly(run, cards(text));
  const fuel = lift('10♠');
  assert.ok(Math.abs(fuel.climb / fuel.lift - 1.3) < 1e-9, 'fuel adds 3% a pip');
  const boost = lift('10♥');
  assert.ok(Math.abs(boost.climb / boost.lift - 1.2) < 1e-9, 'boost multiplies by 2% a pip');
  assert.equal(lift('10♣ 9♠').steps[1].times, 2, 'a chain makes the next stage fire again');
  assert.equal(lift('10♥ 2♦').steps[1].one, lift('10♥ 2♦').steps[0].one, 'an echo copies the stage below');
});

check('a rocket never falls, whatever is on it', () => {
  const ids = Object.keys(R.FITTINGS);
  for (let i = 0; i < 6000; i++) {
    const run = R.newRun();
    run.fittings = Array.from({ length: Math.floor(rnd() * 6) }, () => ({ id: pick(ids), n: Math.floor(rnd() * 5) }));
    run.depot = rnd() < 0.5 ? 0 : 10 ** (rnd() * 200);
    run.stars = Math.floor(rnd() * 40);
    run.rockets = 1 + Math.floor(rnd() * 4);
    for (const type of R.HAND_TYPES) run.levels[type] = 1 + Math.floor(rnd() * 12);
    const flight = R.fly(run, run.hand.slice(0, 1 + Math.floor(rnd() * 5)));
    let last = flight.lift;
    for (const step of flight.steps) {
      assert.ok(step.label && step.heights.length === step.times && step.times >= 1, 'every stage says what it does');
      for (const height of step.heights) {
        assert.ok(height >= last && Number.isFinite(height), `${height} after ${last}`);
        last = height;
      }
    }
    assert.ok(flight.climb >= last * 0.999999 && flight.end >= flight.climb);
  }
});

check('targets climb from the end of the road to the Sun', () => {
  const targets = Array.from({ length: R.SKIES }, (_, sky) => R.targetFor(sky));
  assert.equal(targets[0], 120);
  assert.equal(R.place(targets[R.SKIES - 1]), 'the Sun');
  targets.forEach((t, i) => i && assert.ok(t > targets[i - 1] * 1.3, `target ${i}`));
});

check('runs hold together, saved and loaded at every step', () => {
  const seen = { bosses: new Set(), fittings: new Set(), phases: new Set(), endless: 0 };
  for (let i = 0; i < 700; i++) {
    let run = R.newRun();
    const rich = i % 3 === 0; // a third of runs get a cheat, so late skies and endless get played too
    if (rich) run.stars = 170;
    for (let step = 0; step < 900 && run.phase !== 'lost'; step++) {
      run = JSON.parse(JSON.stringify(run));
      seen.phases.add(run.phase);
      const all = [...run.hand, ...run.deck].map((k) => `${k.r}.${k.s}`);
      assert.equal(new Set(all).size, all.length, 'no card is ever in two places');
      assert.ok(run.money >= 0 && run.fittings.length <= R.MAX_FITTINGS && run.score >= 0);
      if (run.phase === 'won') {
        if (run.endless || !rich) break;
        R.goOn(run);
        seen.endless++;
        assert.equal(run.phase, 'shop');
      } else if (run.phase === 'shop') {
        const { money } = run;
        const slot = Math.floor(rnd() * run.shop.offers.length);
        const offer = run.shop.offers[slot];
        if (R.buy(run, slot) === null) {
          assert.equal(run.money, money - offer.price);
          assert.notEqual(R.buy(run, slot), null, 'nothing can be bought twice');
          if (offer.kind === 'fitting') seen.fittings.add(offer.id);
        } else assert.equal(run.money, money, 'a refused sale costs nothing');
        if (run.fittings.length && rnd() < 0.2) R.sell(run, 0);
        if (rnd() < 0.4) R.reroll(run);
        else R.leaveShop(run);
      } else {
        seen.bosses.add(R.isBoss(run) ? run.boss.id : '');
        const places = [...run.hand.keys()].sort(() => rnd() - 0.5).slice(0, 5);
        if (run.redraws && rnd() < 0.3) {
          const kept = places.slice(0, 3).map((p) => run.hand[p]);
          if (R.redraw(run, places.slice(0, 3))) kept.forEach((k) => assert.ok(run.hand.some((q) => q.r === k.r && q.s === k.s), 'cards on the rocket stay'));
        } else if (run.phase === 'build') {
          const { rockets } = run;
          assert.ok(R.launch(run, places));
          assert.ok(run.phase !== 'build' || run.rockets === rockets - 1);
          const { last } = run;
          assert.equal(last.cleared, run.phase === 'shop' || run.phase === 'won');
        }
      }
    }
  }
  assert.equal(seen.bosses.size, Object.keys(R.BOSSES).length + 1, `bosses met: ${[...seen.bosses]}`);
  assert.ok(seen.endless > 20, `endless played ${seen.endless} times`);
  assert.equal(seen.fittings.size, Object.keys(R.FITTINGS).length, `fittings bought: ${seen.fittings.size}`);
});

(async () => {
  const [random, careless, sensible] = [await sample('random', 1500), await sample('careless', 9000), await sample('sensible', 22000)];
  for (const [name, r] of Object.entries({ random, careless, sensible })) console.log(`${name}: won ${(r.wins * 100).toFixed(1)}% of ${r.runs} runs`);
  assert.ok(random.wins < 0.005, 'random cards should all but never win');
  assert.ok(careless.wins > 0.005 && careless.wins < 0.08, 'the biggest hand alone should win rarely');
  assert.ok(sensible.wins > 0.18 && sensible.wins < 0.6, 'planning should win a fair share');
  assert.ok(careless.diedIn[0] + careless.diedIn[1] < 0.35, 'the first two rounds should not be a wall');
  console.log('ok  planning is what wins');
})().catch((error) => {
  console.log(`FAILED: ${error.stack}`);
  process.exitCode = 1;
});
