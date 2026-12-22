// Boomtown: the rules. No drawing and no page here, so the tests can play thousands of runs in Node.
//
// You stack up to five cards into a rocket. They burn from the bottom up, each suit doing its own job,
// and the poker hand they make is the blast at the top:
//
//   height = lift, changed by every stage in turn × the blast × whatever the fittings add
//
// A run is 24 skies (8 rounds of three, the third being a boss sky). Each sky has a height to reach with
// four rockets. A run is one plain object, so saving it is JSON.stringify.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});

  const ROUNDS = 8;
  const SKIES = ROUNDS * 3;
  const MAX_STAGES = 5;
  const HAND_SIZE = 8;
  const MAX_FITTINGS = 5;
  const HUGE = 1e300; // numbers stop here, well short of what a double can hold
  const LAST_TARGET = 1e290; // endless play stops when the target gets this silly

  // Index = suit number. ♠ ♥ ♣ ♦
  const SUITS = [
    { name: 'Spades', job: 'Fuel', symbol: '♠' },
    { name: 'Hearts', job: 'Boost', symbol: '♥' },
    { name: 'Clubs', job: 'Chain', symbol: '♣' },
    { name: 'Diamonds', job: 'Echo', symbol: '♦' },
  ];
  const [FUEL, BOOST, CHAIN, ECHO] = [0, 1, 2, 3];

  // lift and blast at level 1, then what each upgrade adds. weight: how often the shop offers it.
  const HANDS = {
    high: { name: 'High card', lift: 5, blast: 1, upLift: 10, upBlast: 1, weight: 1 },
    pair: { name: 'Pair', lift: 10, blast: 2, upLift: 15, upBlast: 1, weight: 3 },
    twopair: { name: 'Two pair', lift: 18, blast: 2, upLift: 20, upBlast: 1, weight: 3 },
    trips: { name: 'Three of a kind', lift: 25, blast: 3, upLift: 20, upBlast: 2, weight: 3 },
    straight: { name: 'Straight', lift: 30, blast: 4, upLift: 30, upBlast: 2, weight: 3 },
    flush: { name: 'Flush', lift: 32, blast: 4, upLift: 25, upBlast: 2, weight: 3 },
    fullhouse: { name: 'Full house', lift: 40, blast: 5, upLift: 25, upBlast: 2, weight: 2 },
    quads: { name: 'Four of a kind', lift: 55, blast: 7, upLift: 30, upBlast: 3, weight: 1 },
    sflush: { name: 'Straight flush', lift: 90, blast: 9, upLift: 40, upBlast: 4, weight: 1 },
  };
  const HAND_TYPES = Object.keys(HANDS);
  const UPGRADE_PRICE = 3;

  // Fittings: bolted to the rocket for the rest of the run, up to five. The ones that change how stages
  // burn are read by fly() by name; `x` is a multiplier on the whole rocket when it applies.
  // x(hand, cards, run, fitting) returns the multiplier, or nothing.
  const FITTINGS = {
    powder: { name: 'Extra Powder', rarity: 1, price: 4, text: 'Every rocket goes ×1.5 higher', badge: '1.5', tags: ['Every rocket', '×1.5'], x: () => 1.5 },
    duo: { name: 'Double Act', rarity: 1, price: 5, text: '×2 if your hand holds a pair', badge: '×2', tags: ['Pair', '×2'], x: (e) => e.pair && 2 },
    cheers: { name: 'Three Cheers', rarity: 2, price: 6, text: '×3 if your hand holds three of a kind', badge: '×3', tags: ['Three of a kind', '×3'], x: (e) => e.trips && 3 },
    colour: { name: 'Full Colour', rarity: 2, price: 6, text: '×3 if your hand is a flush', badge: '×3', tags: ['Flush', '×3'], x: (e) => e.flush && 3 },
    ladder: { name: 'Step Ladder', rarity: 2, price: 6, text: '×4 if your hand is a straight', badge: '×4', tags: ['Straight', '×4'], x: (e) => e.straight && 4 },
    kick: { name: 'Kickstart', rarity: 1, price: 5, text: 'Bottom stage fires one more time', badge: '+1', tags: ['Bottom stage', 'Fires +1'] },
    last: { name: 'Last Word', rarity: 2, price: 6, text: 'Top stage fires one more time', badge: '+1', tags: ['Top stage', 'Fires +1'] },
    over: { name: 'Overpressure', rarity: 2, price: 6, text: 'Chains add two firings, not one', badge: '+2', tags: ['Chain', 'Fires +2'] },
    ringer: { name: 'Dead Ringer', rarity: 3, price: 8, text: 'Echoes copy twice as many times', badge: '×2', tags: ['Echo', 'Copies ×2'] },
    furnace: { name: 'Blast Furnace', rarity: 2, price: 6, text: 'Boosts gain +0.30', badge: '+.3', tags: ['Boost', '+0.30'] },
    coal: { name: 'Coal Scuttle', rarity: 1, price: 5, text: 'Fuel burns twice as hard', badge: '×2', tags: ['Fuel', '×2'] },
    match: { name: 'Slow Match', rarity: 2, price: 6, text: 'Boosts gain +0.10 for each fuel stage below', badge: '+.1', tags: ['Fuel, then boost', '+0.10'] },
    count: {
      name: 'Countdown', rarity: 2, price: 6, text: '×1.35 if ranks fall from bottom to top (4+ stages)', badge: '321', tags: ['Falling ranks', '×1.35'],
      x: (e, cs) => cs.length >= 4 && cs.every((c, i) => !i || cs[i - 1].r > c.r) && 1.35,
    },
    stripe: {
      name: 'Barber Stripe', rarity: 2, price: 6, text: '×1.3 if red and black take turns (4+ stages)', badge: '1.3', tags: ['Red, black, red', '×1.3'],
      x: (e, cs) => cs.length >= 4 && cs.every((c, i) => !i || cs[i - 1].s % 2 !== c.s % 2) && 1.3,
    },
    neighbours: {
      name: 'Good Neighbours', rarity: 1, price: 5, text: '×1.15 for each touching pair of equal ranks', badge: '1.15', tags: ['Equal ranks touch', '×1.15'],
      x: (e, cs) => Math.pow(1.15, cs.filter((c, i) => i && cs[i - 1].r === c.r).length),
    },
    seasons: { name: 'Four Seasons', rarity: 2, price: 6, text: '×1.8 if the rocket has all four suits', badge: '1.8', tags: ['All four suits', '×1.8'], x: (e, cs) => new Set(cs.map((c) => c.s)).size === 4 && 1.8 },
    short: { name: 'Short Fuse', rarity: 2, price: 6, text: '×2 for rockets of three stages or fewer', badge: '×2', tags: ['Up to 3 stages', '×2'], x: (e, cs) => cs.length <= 3 && 2 },
    opening: { name: 'Opening Night', rarity: 1, price: 5, text: '×2 for the first rocket in each sky', badge: '1st', tags: ['First rocket', '×2'], x: (e, cs, run) => run.launched === 0 && 2 },
    finale: { name: 'Grand Finale', rarity: 2, price: 7, text: '×2.5 for the last rocket in each sky', badge: '2.5', tags: ['Last rocket', '×2.5'], x: (e, cs, run) => run.rockets === 1 && 2.5 },
    gossip: { name: 'Word of Mouth', rarity: 2, price: 6, text: '+6% for every rocket launched since you bought it', badge: '6%', tags: ['Per rocket', '+6%'], x: (e, cs, run, f) => 1 + 0.06 * (f.n || 0) },
    encore: {
      name: 'Encore', rarity: 3, price: 7, text: '×0.25 more each time you repeat the same hand', badge: '¼', tags: ['Same hand again', '+×0.25'],
      x: (e, cs, run, f) => 1 + 0.25 * (e.type === run.lastHand ? (f.n || 0) + 1 : 0),
    },
    crescendo: { name: 'Crescendo', rarity: 3, price: 8, text: 'Each firing adds 1% more than the one before', badge: '1%', tags: ['Every firing', '+1%, +2%…'] },
    faces: { name: 'Face Paint', rarity: 1, price: 5, text: 'J, Q and K stages burn like a 15', badge: 'JQK', tags: ['J, Q, K', 'Burn as 15'] },
    small: { name: 'Small Print', rarity: 1, price: 5, text: '2, 3, 4 and 5 stages burn like a 12', badge: '2–5', tags: ['2 to 5', 'Burn as 12'] },
    hat: { name: 'Passing the Hat', rarity: 1, price: 5, text: 'Earn $3 more for each sky you clear', badge: '$3', tags: ['Sky cleared', '+$3'] },
    again: { name: 'Second Thoughts', rarity: 1, price: 5, text: 'One more redraw in each sky', badge: '+1', tags: ['Redraws', '+1'] },
    spare: { name: 'Spare Rocket', rarity: 2, price: 7, text: 'One more rocket in each sky', badge: '+1', tags: ['Rockets', '+1'] },
  };
  const RARITY = { 1: 'Common', 2: 'Uncommon', 3: 'Rare' };
  const RARITY_WEIGHT = { 1: 60, 2: 32, 3: 8 };

  // One of these waits at the end of every round. It is picked when the round starts, so you can plan for it.
  const BOSSES = {
    soldout: { name: 'Sold out', rule: (b) => `No ${SUITS[b.suit].name.toLowerCase()} in the deck.` },
    delivery: { name: 'Short delivery', rule: () => 'You get one rocket fewer.' },
    cloud: { name: 'High cloud', rule: () => 'The target is three times higher.' },
    returns: { name: 'No returns', rule: () => 'No redraws.' },
    damp: { name: 'Damp fuse', rule: (b) => (b.off ? `${FITTINGS[b.off].name} is switched off.` : 'One of your fittings is switched off.') },
  };

  // ------------------------------------------------------------------ dice (tests can seed them)
  let random = Math.random;
  const randInt = (n) => Math.floor(random() * n);
  const pick = (list) => list[randInt(list.length)];
  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = randInt(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
  function weighted(entries) {
    let left = random() * entries.reduce((sum, [, w]) => sum + w, 0);
    for (const [value, w] of entries) if ((left -= w) < 0) return value;
    return entries[0][0];
  }
  /** Repeatable dice for tests; seed(null) goes back to Math.random. */
  function seed(n) {
    if (n == null) {
      random = Math.random;
      return;
    }
    let s = n >>> 0;
    random = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ cards and hands
  const rankLabel = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r] || String(r);
  const pips = (r) => (r === 14 ? 11 : r > 10 ? 10 : r);
  const cardName = (c) => `${rankLabel(c.r)}${SUITS[c.s].symbol}`;

  /** What poker hand 1 to 5 cards make: { type, scoring, pair, trips, straight, flush }. */
  function evaluate(cards) {
    const byRank = new Map();
    for (const c of cards) {
      if (byRank.has(c.r)) byRank.get(c.r).push(c);
      else byRank.set(c.r, [c]);
    }
    const groups = [...byRank.values()].sort((a, b) => b.length - a.length || b[0].r - a[0].r);
    const [first, second = 0] = groups.map((g) => g.length);
    const five = cards.length === 5;
    const flush = five && cards.every((c) => c.s === cards[0].s);
    let straight = false;
    if (five && groups.length === 5) {
      const ranks = cards.map((c) => c.r).sort((a, b) => a - b);
      straight = ranks[4] - ranks[0] === 4 || ranks.join() === '2,3,4,5,14';
    }
    let type = 'high';
    if (straight && flush) type = 'sflush';
    else if (first === 4) type = 'quads';
    else if (first === 3 && second === 2) type = 'fullhouse';
    else if (flush) type = 'flush';
    else if (straight) type = 'straight';
    else if (first === 3) type = 'trips';
    else if (first === 2 && second === 2) type = 'twopair';
    else if (first === 2) type = 'pair';
    // Only these cards add to the lift. Every card still burns as a stage.
    let scoring = cards;
    if (type === 'quads' || type === 'trips' || type === 'pair') scoring = groups[0];
    else if (type === 'twopair') scoring = [...groups[0], ...groups[1]];
    else if (type === 'high') scoring = [groups[0][0]];
    return { type, scoring, pair: first >= 2, trips: first >= 3, straight, flush };
  }

  const blastOf = (run, type) => HANDS[type].blast + HANDS[type].upBlast * (run.levels[type] - 1);
  const liftOf = (run, type) => HANDS[type].lift + HANDS[type].upLift * (run.levels[type] - 1);
  const cap = (n) => Math.min(HUGE, n);

  /**
   * Fly a rocket. cards[0] is the bottom stage and burns first.
   * Returns { hand, lift, climb, blast, end, steps, bonuses }: height leaving the ground, height at the
   * top, the hand's multiplier, and the final height. steps[i] has the height after each firing of stage i.
   */
  function fly(run, cards) {
    const hand = evaluate(cards);
    const has = {};
    for (const f of run.fittings) if (f.id !== run.off) has[f.id] = f;

    // Fittings and stars that lift the whole rocket.
    let x = Math.pow(1.1, run.stars);
    const bonuses = [];
    for (const id in has) {
      const m = FITTINGS[id].x && FITTINGS[id].x(hand, cards, run, has[id]);
      if (m && m !== 1) {
        x *= m;
        bonuses.push(`${FITTINGS[id].name} ×${trim(m)}`);
      }
    }

    const blast = blastOf(run, hand.type);
    const base = liftOf(run, hand.type) + hand.scoring.reduce((sum, c) => sum + pips(c.r), 0) + run.depot * 0.02;
    const strength = (r) => (has.faces && r > 10 && r < 14 ? 15 : has.small && r < 6 ? 12 : pips(r));

    let h = base;
    let copy = null; // what an echo would repeat: the last stage below it that wasn't a chain
    let chained = 0; // extra firings handed up by a chain
    let fuelBelow = 0;
    let firings = 0;
    const steps = cards.map((c, i) => {
      const v = strength(c.r);
      let times = 1 + chained;
      chained = 0;
      if (i === 0 && has.kick) times++;
      if (i === cards.length - 1 && has.last) times++;

      let act; // { add, by, label }
      const copying = c.s === ECHO && copy !== null;
      const push = (percent) => ({ add: (base * percent) / 100, by: 1, label: `+${percent}%` });
      if (c.s === FUEL) act = push(v * (has.coal ? 6 : 3));
      else if (c.s === BOOST) {
        const by = 1 + v * 0.02 + (has.furnace ? 0.3 : 0) + (has.match ? 0.1 * fuelBelow : 0);
        act = { add: 0, by, label: `×${by.toFixed(2)}` };
      } else if (copying) {
        act = copy;
        if (has.ringer) times *= 2;
      } else act = push(v);

      const heights = [];
      for (let k = 0; k < times; k++) {
        h = cap((h + act.add) * act.by * (has.crescendo ? 1 + 0.01 * firings : 1));
        firings++;
        heights.push(cap(h * x));
      }
      if (c.s === CHAIN) chained = has.over ? 2 : 1;
      else copy = act;
      if (c.s === FUEL) fuelBelow++;
      return { heights, times, one: act.label, label: (copying ? 'Copies ' : '') + act.label };
    });
    return { hand, lift: cap(base * x), climb: cap(h * x), blast, end: cap(h * x * blast), steps, bonuses };
  }
  const trim = (n) => String(Math.round(n * 100) / 100);

  // ------------------------------------------------------------------ the ladder of targets
  const twoFigures = (n) => {
    const p = Math.pow(10, Math.floor(Math.log10(n)) - 1);
    return Math.round(n / p) * p;
  };
  // Tuned with dev/tests/boomtown-bot.cjs: 120 m in the first sky, seen from the Sun in the last.
  const LADDER = { first: 120, growth: 1.4, bend: 1.0255 };
  /** Height to reach in sky n (0 = the first). After the last round it runs away much faster. */
  function targetFor(n) {
    const k = Math.min(n, SKIES - 1);
    const past = n - k;
    return Math.min(HUGE, twoFigures(LADDER.first * Math.pow(LADDER.growth, k) * Math.pow(LADDER.bend, k * k) * Math.pow(10, past * 2 + past * past * 0.6)));
  }

  const roundOf = (run) => Math.floor(run.sky / 3) + 1;
  const isBoss = (run) => run.sky % 3 === 2;

  // ------------------------------------------------------------------ a run
  function newRun() {
    const run = {
      v: 2,
      phase: 'build', // build → (launch) → shop → build … → lost or won
      sky: 0,
      boss: null, // { id, suit?, off? } for this round's third sky
      money: 5,
      stars: 0,
      depot: 0, // the best rocket of the sky before: 2% of it is under every rocket in this one
      top: 0, // best rocket in this sky so far
      fittings: [], // { id, n? }
      off: null, // a fitting switched off by the boss
      levels: Object.fromEntries(HAND_TYPES.map((t) => [t, 1])),
      lastHand: null,
      deck: [],
      hand: [],
      rockets: 0,
      redraws: 0,
      launched: 0,
      score: 0,
      target: 0,
      last: null, // the last rocket: { cards, hand, climb, blast, end, tier, stars, cleared, pay }
      shop: null,
      endless: false,
      stats: { rockets: 0, best: 0, bestHand: null },
    };
    pickBoss(run);
    startSky(run);
    return run;
  }

  function pickBoss(run) {
    const id = pick(Object.keys(BOSSES).filter((b) => !run.boss || b !== run.boss.id));
    run.boss = { id };
    if (id === 'soldout') run.boss.suit = randInt(4);
  }

  const fitted = (run, id) => run.fittings.some((f) => f.id === id && f.id !== run.off);

  function startSky(run) {
    const boss = isBoss(run) ? run.boss : null;
    run.off = null;
    if (boss && boss.id === 'damp' && run.fittings.length) run.off = boss.off = pick(run.fittings).id;
    run.depot = run.top;
    run.top = 0;
    run.score = 0;
    run.launched = 0;
    run.target = Math.min(HUGE, targetFor(run.sky) * (boss && boss.id === 'cloud' ? 3 : 1));
    run.rockets = 4 + (fitted(run, 'spare') ? 1 : 0) - (boss && boss.id === 'delivery' ? 1 : 0);
    run.redraws = boss && boss.id === 'returns' ? 0 : 3 + (fitted(run, 'again') ? 1 : 0);
    run.deck = [];
    for (let s = 0; s < 4; s++) if (!boss || boss.suit !== s) for (let r = 2; r <= 14; r++) run.deck.push({ r, s });
    shuffle(run.deck);
    run.hand = [];
    drawUp(run);
    run.shop = null;
    run.phase = 'build';
  }

  function drawUp(run) {
    while (run.hand.length < HAND_SIZE && run.deck.length) run.hand.push(run.deck.pop());
  }

  /** Swap every card that isn't in `keep` (a list of places in the hand). New cards take the same places. */
  function redraw(run, keep) {
    if (run.phase !== 'build' || run.redraws <= 0 || !run.deck.length) return false;
    let swapped = 0;
    run.hand = run.hand.map((c, i) => {
      if (keep.includes(i) || !run.deck.length) return c;
      swapped++;
      return run.deck.pop();
    });
    if (!swapped) return false;
    run.redraws--;
    return true;
  }

  /** How big the show is: 0 fizzle, 1 solid, 2 cleared, 3 smashed it ×10, 4 wrecked it ×1,000. */
  const tierOf = (over) => (over < 0.3 ? 0 : over < 1 ? 1 : over < 10 ? 2 : over < 1000 ? 3 : 4);

  /** Launch the cards at these places in the hand, bottom stage first. Returns what fly() returns. */
  function launch(run, places) {
    if (run.phase !== 'build' || !places.length || places.length > MAX_STAGES) return null;
    const cards = places.map((i) => run.hand[i]);
    const flight = fly(run, cards);
    run.score = cap(run.score + flight.end);
    const over = run.score / run.target;
    const cleared = over >= 1;
    const stars = over >= 10 ? Math.floor(Math.log10(over) + 1e-9) : 0;
    run.last = {
      cards: cards.map(({ r, s }) => ({ r, s })),
      hand: flight.hand.type,
      climb: flight.climb,
      blast: flight.blast,
      end: flight.end,
      tier: tierOf(over),
      stars,
      cleared,
      pay: [],
    };
    for (const f of run.fittings) {
      if (f.id === 'gossip') f.n = (f.n || 0) + 1;
      if (f.id === 'encore') f.n = flight.hand.type === run.lastHand ? (f.n || 0) + 1 : 0;
    }
    run.lastHand = flight.hand.type;
    run.rockets--;
    run.launched++;
    run.top = Math.max(run.top, flight.end);
    run.stats.rockets++;
    if (flight.end > run.stats.best) Object.assign(run.stats, { best: flight.end, bestHand: flight.hand.type });
    run.hand = run.hand.filter((c, i) => !places.includes(i));
    drawUp(run);

    if (cleared) {
      run.stars += stars;
      pay(run);
      if (run.sky === SKIES - 1 || (run.endless && targetFor(run.sky + 1) >= LAST_TARGET)) run.phase = 'won';
      else openShop(run);
    } else if (run.rockets <= 0 || !run.hand.length) run.phase = 'lost';
    return flight;
  }

  function pay(run) {
    const lines = [['Sky cleared', 4 + (run.sky % 3)]];
    if (run.rockets > 0) lines.push([run.rockets === 1 ? '1 spare rocket' : `${run.rockets} spare rockets`, run.rockets]);
    if (fitted(run, 'hat')) lines.push([FITTINGS.hat.name, 3]);
    const interest = Math.min(5, Math.floor(run.money / 5));
    if (interest) lines.push(['Interest', interest]);
    run.last.pay = lines;
    run.money += lines.reduce((sum, [, n]) => sum + n, 0);
  }

  /** Carry on past round 8. */
  function goOn(run) {
    if (run.phase !== 'won' || run.endless || targetFor(run.sky + 1) >= LAST_TARGET) return false;
    run.endless = true;
    openShop(run);
    return true;
  }

  // ------------------------------------------------------------------ the corner shop
  function openShop(run) {
    run.off = null;
    run.phase = 'shop';
    run.shop = { reroll: 4, offers: [] };
    // The next round's boss is known before you spend anything.
    if (isBoss(run)) pickBoss(run);
    stock(run);
  }

  function stock(run) {
    const taken = new Set(run.fittings.map((f) => f.id));
    const offers = [];
    for (let i = 0; i < 3; i++) {
      const pool = Object.keys(FITTINGS).filter((id) => !taken.has(id));
      const rarities = [1, 2, 3].filter((r) => pool.some((id) => FITTINGS[id].rarity === r));
      if (!rarities.length) break;
      const rarity = weighted(rarities.map((r) => [r, RARITY_WEIGHT[r]]));
      const id = pick(pool.filter((f) => FITTINGS[f].rarity === rarity));
      taken.add(id);
      offers.push({ kind: 'fitting', id, price: FITTINGS[id].price });
    }
    const types = HAND_TYPES.slice();
    for (let i = 0; i < 2; i++) {
      const type = weighted(types.map((t) => [t, HANDS[t].weight]));
      types.splice(types.indexOf(type), 1);
      offers.push({ kind: 'blast', type, price: UPGRADE_PRICE });
    }
    run.shop.offers = offers;
  }

  /** Buy offer i. Returns null when it worked, or the reason it didn't. */
  function buy(run, i) {
    const offer = run.shop && run.shop.offers[i];
    if (!offer || offer.sold) return 'Already sold';
    if (run.money < offer.price) return 'Not enough cash';
    if (offer.kind === 'fitting') {
      if (run.fittings.length >= MAX_FITTINGS) return 'All five slots are full. Sell a fitting first';
      run.fittings.push({ id: offer.id });
    } else run.levels[offer.type]++;
    run.money -= offer.price;
    offer.sold = true;
    return null;
  }

  const sellPrice = (id) => Math.max(1, Math.floor(FITTINGS[id].price / 2));
  function sell(run, i) {
    const f = run.fittings[i];
    if (!f) return false;
    run.money += sellPrice(f.id);
    run.fittings.splice(i, 1);
    return true;
  }

  function reroll(run) {
    if (!run.shop || run.money < run.shop.reroll) return false;
    run.money -= run.shop.reroll;
    run.shop.reroll++;
    stock(run);
    return true;
  }

  function leaveShop(run) {
    if (run.phase !== 'shop') return false;
    run.sky++;
    startSky(run);
    return true;
  }

  // ------------------------------------------------------------------ words for heights
  const LIGHT_YEAR = 9.461e15;
  const UNIVERSE = 8.8e26;
  // Who can see a rocket this high, by powers of ten metres.
  const PLACES = [
    [0, 'the garden fence'],
    [1.7, 'the end of the road'],
    [2.25, 'the bus stop'],
    [2.5, 'the next street'],
    [2.75, 'the park'],
    [3, 'the gasworks'],
    [3.3, 'the ring road'],
    [3.6, 'across the river'],
    [3.9, 'the airfield'],
    [4.2, 'the next town'],
    [4.55, 'the coast'],
    [4.95, 'the edge of space'],
    [5.3, 'the northern lights'],
    [5.6, 'the space station'],
    [6.1, 'the spy satellites'],
    [6.5, 'high orbit'],
    [7, 'the other side of the world'],
    [7.5, 'the TV satellites'],
    [8, 'halfway to the Moon'],
    [8.5, 'the Moon'],
    [9, 'a passing asteroid'],
    [9.5, 'a passing comet'],
    [10.1, 'the space between planets'],
    [10.58, 'Venus'],
    [11.17, 'the Sun'],
    [11.8, 'Jupiter'],
    [12.1, 'Saturn'],
    [12.65, 'Neptune'],
    [13.3, 'the oldest space probes'],
    [14.4, 'the last comet'],
    [16.6, 'the nearest star'],
    [18.6, 'the Pleiades'],
    [19.1, 'the Orion nebula'],
    [20.4, 'the middle of the galaxy'],
    [20.9, 'across the galaxy'],
    [21.2, 'the next galaxy'],
    [22.38, 'Andromeda'],
    [23.7, 'the Virgo cluster'],
    [26.64, 'the end of the universe'],
    [30, 'the universe next door'],
    [40, 'a universe with no name'],
    [60, 'the other side of everything'],
    [100, 'somewhere numbers don’t go'],
  ];
  function place(h) {
    const power = Math.log10(Math.max(1, h)) + 1e-9;
    let name = PLACES[0][1];
    for (const [from, words] of PLACES) if (power >= from) name = words;
    return name;
  }

  const group = (n) => Math.round(n).toLocaleString('en-US');
  const short = (n) => (n >= 100 ? group(n) : (Math.round(n * 10) / 10).toLocaleString('en-US'));
  const raise = (n) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
  /** A height in metres as words: "26,779 m", "4,100 km", "17.2 light years", "3.1 × 10²⁰ universes". */
  function say(h) {
    if (h < 1e5) return `${group(h)}\u00a0m`;
    if (h < 1e9) return `${group(h / 1e3)}\u00a0km`;
    if (h < 1e12) return `${short(h / 1e9)}\u00a0million km`;
    if (h < LIGHT_YEAR) return `${short(h / 1e12)}\u00a0billion km`;
    if (h < LIGHT_YEAR * 1e6) return `${short(h / LIGHT_YEAR)}\u00a0light years`;
    if (h < LIGHT_YEAR * 1e9) return `${short(h / LIGHT_YEAR / 1e6)}\u00a0million light years`;
    if (h < UNIVERSE) return `${short(h / LIGHT_YEAR / 1e9)}\u00a0billion light years`;
    const u = h / UNIVERSE;
    if (u < 1e6) return `${short(u)}\u00a0universes`;
    const power = Math.floor(Math.log10(u) + 1e-9);
    return `${(u / Math.pow(10, power)).toFixed(1)} × 10${raise(power)}\u00a0universes`;
  }

  B.rules = {
    ROUNDS, SKIES, MAX_STAGES, HAND_SIZE, MAX_FITTINGS, SUITS, HANDS, HAND_TYPES, FITTINGS, RARITY, BOSSES, PLACES, LADDER, HUGE,
    FUEL, BOOST, CHAIN, ECHO,
    seed, rankLabel, cardName, pips, evaluate, fly, blastOf, liftOf, targetFor, roundOf, isBoss, fitted, tierOf,
    newRun, startSky, redraw, launch, goOn, buy, sell, sellPrice, reroll, leaveShop, place, say,
  };
})(typeof window === 'undefined' ? (globalThis.WorkGames = globalThis.WorkGames || {}) : (window.WorkGames = window.WorkGames || {}));
