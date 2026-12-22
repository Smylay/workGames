// Scripted players for Boomtown (games/ace-high), used by the tests to check the balance. They play the
// game's own rules in Node, with no page:
//
//   random    any cards in any order, buys whatever
//   careless  always the biggest hand, highest card first, and never thinks about the order or the shop
//   sensible  looks at its three biggest hands, tries a few stage orders, buys what helps
//   expert    tries far more hands, every stage order, and swaps fittings when something better turns up
//
//   node dev/tests/boomtown-bot.cjs [seconds per player] [ladder growth] [ladder bend]
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

require(path.resolve(__dirname, '..', '..', 'games', 'ace-high', 'rules.js'));
const R = globalThis.WorkGames.boomtown.rules;

const rnd = Math.random;
const randInt = (n) => Math.floor(rnd() * n);
const shuffled = (list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const SUBSETS = [];
(function grow(from, picked) {
  if (picked.length) SUBSETS.push(picked);
  if (picked.length < 5) for (let i = from; i < 8; i++) grow(i + 1, [...picked, i]);
})(0, []);
const ORDERS = [0, 1, 2, 3, 4, 5].map((n) => {
  const out = [];
  (function grow(done, left) {
    if (!left.length) out.push(done);
    left.forEach((x, i) => grow([...done, x], left.filter((_, j) => j !== i)));
  })([], [...Array(n).keys()]);
  return out;
});

/** The rocket this player would build: { places, end, type }. */
function choose(run, style) {
  const { hand } = run;
  if (style === 'random') {
    const places = shuffled([...hand.keys()]).slice(0, 1 + randInt(5));
    return { places, end: R.fly(run, places.map((i) => hand[i])).end };
  }
  let options = SUBSETS.filter((s) => s[s.length - 1] < hand.length).map((places) => {
    const cards = places.map((i) => hand[i]);
    const e = R.evaluate(cards);
    const size = (R.liftOf(run, e.type) + e.scoring.reduce((n, c) => n + R.pips(c.r), 0)) * R.blastOf(run, e.type);
    return { places, type: e.type, size: size + places.length * 0.01 };
  });
  if (style === 'expert') for (const o of options) o.size = R.fly(run, o.places.map((i) => hand[i])).end;
  options.sort((a, b) => b.size - a.size);
  if (style === 'careless') {
    const { type, places } = options[0];
    const order = places.slice().sort((a, b) => hand[b].r - hand[a].r);
    return { places: order, type, end: R.fly(run, order.map((i) => hand[i])).end };
  }
  options = options.slice(0, style === 'expert' ? 6 : 3);
  let best = null;
  for (const o of options) {
    const all = ORDERS[o.places.length];
    for (const order of style === 'expert' ? all : shuffled(all).slice(0, 8)) {
      const places = order.map((k) => o.places[k]);
      const { end } = R.fly(run, places.map((i) => hand[i]));
      if (!best || end > best.end) best = { places, end, type: o.type };
    }
  }
  return best;
}

/** Which cards to hold on to in a redraw. */
function holding(run, style, plan) {
  if (style === 'random') return shuffled([...run.hand.keys()]).slice(0, 3 + randInt(3));
  const scoring = new Set(R.evaluate(plan.places.map((i) => run.hand[i])).scoring);
  if (style === 'expert' && ['high', 'pair'].includes(plan.type)) {
    const suits = [0, 1, 2, 3].map((s) => [...run.hand.keys()].filter((i) => run.hand[i].s === s)).sort((a, b) => b.length - a.length);
    if (suits[0].length >= 4) return suits[0].slice(0, 5);
  }
  return [...run.hand.keys()].filter((i) => scoring.has(run.hand[i]));
}

const DECK = [];
for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) DECK.push({ r, s });
/** How well this set of fittings flies a few sample hands. */
function rate(run, samples) {
  let total = 0;
  for (const hand of samples) total += Math.log(1 + choose({ ...run, hand, rockets: 2, launched: 1 }, samples.length < 3 ? 'sensible' : 'expert').end);
  return total / samples.length;
}

function shop(run, style) {
  const samples = Array.from({ length: style === 'expert' ? 3 : 1 }, () => shuffled(DECK).slice(0, 8));
  for (let visit = 0; visit < 3; visit++) {
    const offers = run.shop.offers;
    if (style === 'random' || style === 'careless') {
      offers.forEach((o, i) => {
        const wanted = style === 'random' ? rnd() < 0.5 : o.kind === 'fitting' || run.money >= 8;
        if (wanted) R.buy(run, i);
      });
    } else {
      const now = rate(run, samples);
      let top = null;
      offers.forEach((o, i) => {
        if (o.kind !== 'fitting' || o.sold || run.money < o.price) return;
        const full = run.fittings.length >= R.MAX_FITTINGS;
        for (let slot = full ? 0 : run.fittings.length; slot < (full ? R.MAX_FITTINGS : run.fittings.length + 1); slot++) {
          const fittings = run.fittings.slice();
          fittings[slot] = { id: o.id };
          const gain = rate({ ...run, fittings }, samples) - now;
          if (gain > 0.08 && (!top || gain > top.gain)) top = { gain, i, slot, full };
        }
      });
      if (top) {
        if (top.full) R.sell(run, top.slot);
        R.buy(run, top.i);
      }
      const has = (id) => run.fittings.some((f) => f.id === id);
      const wanted = has('colour') ? ['flush', 'fullhouse'] : has('ladder') ? ['straight'] : ['fullhouse', 'flush', 'twopair', 'trips'];
      offers.forEach((o, i) => o.kind === 'blast' && wanted.includes(o.type) && run.money >= 8 && R.buy(run, i));
    }
    const spare = style === 'expert' ? 12 : 15;
    if (run.money < spare || (run.fittings.length >= R.MAX_FITTINGS && (style !== 'expert' || visit))) break;
    R.reroll(run);
  }
}

/** One whole run. Returns { sky, won, best, run }: sky = how many skies were cleared. */
function play(style) {
  const run = R.newRun();
  for (let guard = 0; guard < 2000; guard++) {
    if (run.phase === 'won') return { sky: R.SKIES, won: true, best: run.stats.best, run };
    if (run.phase === 'lost') return { sky: run.sky, won: false, best: run.stats.best, run };
    if (run.phase === 'shop') {
      shop(run, style);
      R.leaveShop(run);
      continue;
    }
    const plan = choose(run, style);
    const need = run.target - run.score;
    const weak = plan.end * run.rockets < need || (style === 'expert' && plan.end < need && ['high', 'pair'].includes(plan.type));
    if (run.redraws > 0 && (style === 'random' ? rnd() < 0.3 : weak) && R.redraw(run, holding(run, style, plan))) continue;
    R.launch(run, plan.places);
  }
  throw new Error('a run never ended');
}

/** Play runs for `ms`, in `threads` workers. Returns { runs, wins, best: [...], diedIn: [...] }. */
async function sample(style, ms, { threads = 2, ladder = {} } = {}) {
  const parts = await Promise.all(
    Array.from({ length: threads }, () => new Promise((resolve, reject) => new Worker(__filename, { workerData: { style, ms, ladder } }).on('message', resolve).on('error', reject))),
  );
  const runs = parts.flat();
  const diedIn = Array(R.ROUNDS).fill(0);
  for (const r of runs) if (!r.won) diedIn[Math.floor(r.sky / 3)]++;
  return { runs: runs.length, wins: runs.filter((r) => r.won).length / runs.length, best: runs.map((r) => r.best).sort((a, b) => a - b), diedIn: diedIn.map((n) => n / runs.length) };
}

if (!isMainThread && workerData && workerData.style) {
  Object.assign(R.LADDER, workerData.ladder);
  const out = [];
  const start = Date.now();
  while (Date.now() - start < workerData.ms) {
    const { sky, won, best } = play(workerData.style);
    out.push({ sky, won, best });
  }
  parentPort.postMessage(out);
} else if (require.main === module) {
  (async () => {
    const [seconds = 8, growth, bend] = process.argv.slice(2).map(Number);
    const ladder = { ...(growth && { growth }), ...(bend && { bend }) };
    for (const style of process.env.ONLY ? process.env.ONLY.split(',') : ['random', 'careless', 'sensible', 'expert']) {
      const r = await sample(style, seconds * 1000 * (style === 'random' ? 0.2 : 1), { threads: 4, ladder });
      const at = (q) => r.best[Math.floor(q * (r.best.length - 1))].toExponential(1);
      console.log(
        style.padEnd(9), `runs ${String(r.runs).padStart(5)}  won ${(100 * r.wins).toFixed(1).padStart(5)}%  best rocket: median ${at(0.5)}, top 10% ${at(0.9)}, top 1% ${at(0.99)}`,
        ` lost in round ${r.diedIn.map((n) => Math.round(100 * n)).join('/')}`,
      );
    }
  })();
}

module.exports = { rules: R, play, sample, choose };
