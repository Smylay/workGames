// Ace High: a poker roguelike. Play poker hands to beat each table's target score, earn money,
// and buy charms and playbooks that bend the scoring rules. Eight rounds of three tables.
WorkGames.registerGame('ace-high', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/ace-high/style.css');

    // ================================================================ rules & content
    const SUITS = ['♠', '♥', '♣', '♦'];
    const SUIT_NAMES = ['Spades', 'Hearts', 'Clubs', 'Diamonds'];
    const isRed = (s) => s === 1 || s === 3;
    const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
    const rankLabel = (r) => RANK_LABEL[r] || String(r);
    const cardPoints = (r) => (r === 14 ? 11 : r >= 11 ? 10 : r);
    const isFace = (r) => r >= 11 && r <= 13;

    const HANDS = {
      high: { name: 'High Card', points: 5, mult: 1, up: [10, 1] },
      pair: { name: 'Pair', points: 10, mult: 2, up: [15, 1] },
      twopair: { name: 'Two Pair', points: 18, mult: 2, up: [20, 1] },
      trips: { name: 'Three of a Kind', points: 25, mult: 3, up: [20, 2] },
      straight: { name: 'Straight', points: 30, mult: 4, up: [30, 2] },
      flush: { name: 'Flush', points: 32, mult: 4, up: [25, 2] },
      fullhouse: { name: 'Full House', points: 40, mult: 5, up: [25, 2] },
      quads: { name: 'Four of a Kind', points: 55, mult: 7, up: [30, 3] },
      sflush: { name: 'Straight Flush', points: 90, mult: 9, up: [40, 4] },
    };
    const HAND_TYPES = Object.keys(HANDS);
    const BOOK_WEIGHT = { high: 1, pair: 3, twopair: 3, trips: 3, straight: 3, flush: 3, fullhouse: 2, quads: 1, sflush: 1 };

    const ROUNDS = 8;
    const BASE_TARGET = [250, 650, 1600, 4000, 9000, 17000, 30000, 48000];
    const TABLES = [
      { name: 'Small Table', factor: 1, reward: 3 },
      { name: 'Big Table', factor: 1.5, reward: 4 },
      { name: 'Boss Table', factor: 2, reward: 5 },
    ];
    const BOSSES = {
      dry: { name: 'Dry Spell', text: 'No discards at this table.' },
      eclipse: { name: 'Eclipse', text: 'One suit scores nothing.' },
      squeeze: { name: 'The Squeeze', text: 'You hold one card fewer.' },
      toll: { name: 'Toll Booth', text: 'Every hand you play costs $1.' },
      tower: { name: 'The Tower', text: 'The target is 50% higher.' },
      mask: { name: 'Masquerade', text: 'Face cards score nothing.' },
      short: { name: 'Short Shift', text: 'Only 3 hands at this table.' },
    };
    const HAND_SIZE = 8;
    const HANDS_PER_TABLE = 4;
    const DISCARDS_PER_TABLE = 3;
    const MAX_CHARMS = 5;
    const MAX_SELECT = 5;
    const BOOK_PRICE = 3;
    const START_MONEY = 4;

    // Charms. Hooks: card(ctx, card, charm) for each scored card (+points / +mult only),
    // hand(ctx, charm) once per hand (+points, +mult, ×mult), after(ctx, charm) once the hand
    // is scored, discard(state, cards, charm), payout(state) at the end of a table, and
    // passive { hands, discards, handSize }. info(charm) shows a live value.
    const CHARMS = {
      penny: { name: 'Lucky Penny', glyph: '¢', rarity: 1, price: 4, text: '+4 Mult.', hand: () => ({ mult: 4 }) },
      stack: { name: 'Tall Stack', glyph: '≡', rarity: 1, price: 4, text: '+40 Points.', hand: () => ({ points: 40 }) },
      matchmaker: { name: 'Matchmaker', glyph: '∞', rarity: 1, price: 5, text: '+8 Mult if the hand contains a Pair.', hand: (c) => c.has.pair && { mult: 8 } },
      twins: { name: 'Twin Engines', glyph: '‖', rarity: 1, price: 5, text: '+60 Points if the hand contains Two Pair.', hand: (c) => c.has.twopair && { points: 60 } },
      triple: { name: 'Triple Threat', glyph: '∴', rarity: 2, price: 6, text: '×2 Mult if the hand contains Three of a Kind.', hand: (c) => c.has.trips && { xmult: 2 } },
      edge: { name: 'Straight Edge', glyph: '/', rarity: 2, price: 6, text: '+12 Mult if the hand is a Straight.', hand: (c) => c.has.straight && { mult: 12 } },
      tide: { name: 'Tide Pool', glyph: '≈', rarity: 2, price: 6, text: '+80 Points if the hand is a Flush.', hand: (c) => c.has.flush && { points: 80 } },
      court: { name: 'Royal Court', glyph: '♛', rarity: 1, price: 5, text: 'Scored J, Q and K give +20 Points.', card: (c, card) => isFace(card.r) && { points: 20 } },
      lowrider: { name: 'Low Rider', glyph: '↓', rarity: 1, price: 5, text: 'Scored 2, 3, 4 and 5 give +4 Mult.', card: (c, card) => card.r <= 5 && { mult: 4 } },
      sleeve: { name: 'Ace Up the Sleeve', glyph: 'A', rarity: 2, price: 6, text: 'Scored Aces give +20 Points and +4 Mult.', card: (c, card) => card.r === 14 && { points: 20, mult: 4 } },
      compass: {
        name: 'Compass',
        glyph: '✦',
        rarity: 1,
        price: 5,
        text: 'Scored cards of the compass suit give +5 Mult. The suit changes every table.',
        info: (ch, st) => `Suit now: ${SUITS[st.compass]} ${SUIT_NAMES[st.compass]}`,
        card: (c, card) => card.s === c.state.compass && { mult: 5 },
      },
      snowball: {
        name: 'Snowball',
        glyph: '*',
        rarity: 2,
        price: 6,
        text: 'Gains +1 Mult every hand you play.',
        info: (ch) => `Now +${ch.n || 0} Mult`,
        hand: (c, ch) => (ch.n || 0) > 0 && { mult: ch.n },
        after: (c, ch) => (ch.n = (ch.n || 0) + 1),
      },
      allowance: { name: 'Allowance', glyph: '$', rarity: 1, price: 5, text: 'Earn $3 at the end of every table.', payout: () => 3 },
      recycler: {
        name: 'Recycler',
        glyph: '↻',
        rarity: 1,
        price: 5,
        text: '+3 Points for every card you have discarded this run.',
        info: (ch) => `Now +${3 * (ch.n || 0)} Points`,
        hand: (c, ch) => (ch.n || 0) > 0 && { points: 3 * ch.n },
        discard: (st, cards, ch) => (ch.n = (ch.n || 0) + cards.length),
      },
      feather: { name: 'Featherweight', glyph: '°', rarity: 2, price: 6, text: '×2 Mult when you play 3 or fewer cards.', hand: (c) => c.played.length <= 3 && { xmult: 2 } },
      closer: { name: 'The Closer', glyph: 'Ω', rarity: 2, price: 7, text: '×2.5 Mult on the last hand of a table.', hand: (c) => c.isLast && { xmult: 2.5 } },
      glass: { name: 'Glass Cannon', glyph: '◇', rarity: 3, price: 8, text: '×3 Mult, but one hand fewer at every table.', hand: () => ({ xmult: 3 }), passive: { hands: -1 } },
      pockets: { name: 'Deep Pockets', glyph: '+', rarity: 2, price: 6, text: 'Hold one more card.', passive: { handSize: 1 } },
      second: { name: 'Second Thoughts', glyph: '↺', rarity: 1, price: 5, text: 'One more discard at every table.', passive: { discards: 1 } },
      streak: {
        name: 'Hot Streak',
        glyph: '»',
        rarity: 3,
        price: 7,
        text: 'Gains ×0.25 Mult each time you play the same hand type as last time. Switching resets it.',
        info: (ch) => `Now ×${fmt(1 + 0.25 * (ch.n || 0))} Mult`,
        hand: (c, ch) => {
          const n = c.type === c.state.lastType ? (ch.n || 0) + 1 : 0;
          return n > 0 && { xmult: 1 + 0.25 * n };
        },
        after: (c, ch) => (ch.n = c.type === c.state.lastType ? (ch.n || 0) + 1 : 0),
      },
      collector: { name: 'Collector', glyph: 'Σ', rarity: 2, price: 6, text: '+3 Mult for each charm you have.', hand: (c) => ({ mult: 3 * c.state.charms.length }) },
      prism: { name: 'Prism', glyph: '◈', rarity: 2, price: 6, text: '×2 Mult if the played cards include all four suits.', hand: (c) => new Set(c.played.map((x) => x.s)).size === 4 && { xmult: 2 } },
      roller: {
        name: 'High Roller',
        glyph: '◎',
        rarity: 2,
        price: 6,
        text: '+1 Mult for every $4 you have.',
        info: (ch, st) => `Now +${Math.floor(st.money / 4)} Mult`,
        hand: (c) => c.state.money >= 4 && { mult: Math.floor(c.state.money / 4) },
      },
      dice: { name: 'Loaded Dice', glyph: '⁙', rarity: 2, price: 5, text: '1 in 4 chance of ×4 Mult.', hand: (c) => c.roll() < 0.25 && { xmult: 4 } },
    };
    const RARITY = { 1: 'Common', 2: 'Uncommon', 3: 'Rare' };
    const RARITY_WEIGHT = { 1: 60, 2: 32, 3: 8 };

    // ================================================================ helpers
    const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 100) / 100));
    const randInt = kit.randInt;
    const shuffle = kit.shuffle;
    const pick = (list) => list[randInt(list.length)];
    function weighted(entries) {
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let r = Math.random() * total;
      for (const [v, w] of entries) if ((r -= w) < 0) return v;
      return entries[entries.length - 1][0];
    }

    // ================================================================ hand evaluation
    /** Best poker hand formed by 1-5 played cards, and the cards that score in it. */
    function evaluate(cards) {
      const byRank = new Map();
      for (const c of cards) byRank.set(c.r, [...(byRank.get(c.r) || []), c]);
      const groups = [...byRank.values()].sort((a, b) => b.length - a.length || b[0].r - a[0].r);
      const counts = groups.map((g) => g.length);
      const five = cards.length === 5;
      const flush = five && cards.every((c) => c.s === cards[0].s);
      let straight = false;
      if (five && byRank.size === 5) {
        const ranks = [...byRank.keys()].sort((a, b) => a - b);
        straight = ranks[4] - ranks[0] === 4 || ranks.join() === '2,3,4,5,14';
      }
      let type;
      let scoring;
      if (straight && flush) [type, scoring] = ['sflush', cards];
      else if (counts[0] === 4) [type, scoring] = ['quads', groups[0]];
      else if (counts[0] === 3 && counts[1] === 2) [type, scoring] = ['fullhouse', cards];
      else if (flush) [type, scoring] = ['flush', cards];
      else if (straight) [type, scoring] = ['straight', cards];
      else if (counts[0] === 3) [type, scoring] = ['trips', groups[0]];
      else if (counts[0] === 2 && counts[1] === 2) [type, scoring] = ['twopair', [...groups[0], ...groups[1]]];
      else if (counts[0] === 2) [type, scoring] = ['pair', groups[0]];
      else [type, scoring] = ['high', [groups[0][0]]];
      const inHand = new Set(scoring);
      return {
        type,
        scoring: cards.filter((c) => inHand.has(c)),
        has: { pair: counts[0] >= 2, twopair: counts[0] >= 2 && counts[1] >= 2, trips: counts[0] >= 3, straight, flush },
      };
    }

    const handBase = (st, type) => {
      const lvl = st.levels[type];
      const b = HANDS[type];
      return { points: b.points + b.up[0] * (lvl - 1), mult: b.mult + b.up[1] * (lvl - 1), level: lvl };
    };

    function debuffed(st, card) {
      const boss = st.t && st.t.boss;
      return (boss === 'eclipse' && card.s === st.t.eclipse) || (boss === 'mask' && isFace(card.r));
    }

    /**
     * Score a hand. Returns the events the UI animates and the total. With dry=true nothing is
     * changed (used by the autoplay bot to compare options).
     */
    function scoreHand(st, cards, dry = false) {
      const ev = evaluate(cards);
      const base = handBase(st, ev.type);
      let points = base.points;
      let mult = base.mult;
      const events = [{ kind: 'base', type: ev.type, level: base.level, points, mult }];
      const ctx = {
        state: st,
        type: ev.type,
        played: cards,
        scoring: ev.scoring,
        has: ev.has,
        isLast: st.t.hands === 1,
        roll: dry ? () => 1 : Math.random,
      };
      const round2 = (v) => Math.round(v * 100) / 100;
      for (const card of ev.scoring) {
        if (debuffed(st, card)) {
          events.push({ kind: 'card', id: card.id, debuffed: true, points, mult });
          continue;
        }
        points += cardPoints(card.r);
        events.push({ kind: 'card', id: card.id, add: { points: cardPoints(card.r) }, points, mult });
        st.charms.forEach((ch, i) => {
          const def = CHARMS[ch.id];
          const fx = def.card && def.card(ctx, card, ch);
          if (!fx) return;
          points += fx.points || 0;
          mult += fx.mult || 0;
          events.push({ kind: 'card', id: card.id, charm: i, add: fx, points, mult });
        });
      }
      // Charms: every + first, then every ×, so the order you bought them in never matters.
      const times = [];
      st.charms.forEach((ch, i) => {
        const def = CHARMS[ch.id];
        const fx = def.hand && def.hand(ctx, ch);
        if (!fx) return;
        if (fx.points || fx.mult) {
          points += fx.points || 0;
          mult += fx.mult || 0;
          events.push({ kind: 'charm', charm: i, add: { points: fx.points, mult: fx.mult }, points, mult });
        }
        if (fx.xmult) times.push([i, fx.xmult]);
      });
      for (const [i, x] of times) {
        mult = round2(mult * x);
        events.push({ kind: 'charm', charm: i, add: { xmult: x }, points, mult });
      }
      const total = Math.floor(points * mult);
      if (!dry) for (const ch of st.charms) CHARMS[ch.id].after && CHARMS[ch.id].after(ctx, ch);
      return { type: ev.type, scoring: ev.scoring, events, points, mult, total };
    }

    // ================================================================ run state
    // Everything lives in one plain object so a run can be saved and restored as JSON.
    function newRun() {
      const deck = [];
      for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) deck.push({ id: deck.length, r, s });
      const st = {
        v: 1,
        round: 1,
        table: 0,
        boss: null,
        lastBoss: null,
        money: START_MONEY,
        deck,
        draw: [],
        hand: [],
        charms: [],
        levels: Object.fromEntries(HAND_TYPES.map((t) => [t, 1])),
        played: Object.fromEntries(HAND_TYPES.map((t) => [t, 0])),
        lastType: null,
        compass: randInt(4),
        phase: 'intro',
        t: null,
        shop: null,
        cashout: null,
        stats: { bestHand: 0, hands: 0 },
      };
      pickBoss(st);
      return st;
    }

    function pickBoss(st) {
      const options = Object.keys(BOSSES).filter((b) => b !== st.lastBoss);
      st.boss = pick(options);
      st.lastBoss = st.boss;
    }

    const passive = (st, key) => st.charms.reduce((s, ch) => s + ((CHARMS[ch.id].passive && CHARMS[ch.id].passive[key]) || 0), 0);

    function tableTarget(st) {
      const boss = st.table === 2 ? st.boss : null;
      return Math.round(BASE_TARGET[st.round - 1] * TABLES[st.table].factor * (boss === 'tower' ? 1.5 : 1));
    }

    function startTable(st) {
      const boss = st.table === 2 ? st.boss : null;
      st.t = {
        target: tableTarget(st),
        score: 0,
        hands: Math.max(1, (boss === 'short' ? 3 : HANDS_PER_TABLE) + passive(st, 'hands')),
        discards: boss === 'dry' ? 0 : DISCARDS_PER_TABLE + passive(st, 'discards'),
        handSize: HAND_SIZE + passive(st, 'handSize') - (boss === 'squeeze' ? 1 : 0),
        boss,
        eclipse: boss === 'eclipse' ? randInt(4) : -1,
      };
      st.compass = randInt(4);
      st.draw = shuffle(st.deck.map((c) => c.id));
      st.hand = [];
      drawUp(st);
      st.phase = 'play';
    }

    function drawUp(st) {
      while (st.hand.length < st.t.handSize && st.draw.length) st.hand.push(st.draw.pop());
    }

    const card = (st, id) => st.deck[id];

    function playHand(st, ids) {
      const cards = ids.map((id) => card(st, id));
      const res = scoreHand(st, cards);
      st.t.score += res.total;
      st.t.hands -= 1;
      if (st.t.boss === 'toll') st.money = Math.max(0, st.money - 1);
      st.hand = st.hand.filter((id) => !ids.includes(id));
      st.played[res.type] += 1;
      st.lastType = res.type;
      st.stats.hands += 1;
      st.stats.bestHand = Math.max(st.stats.bestHand, res.total);
      drawUp(st);
      if (st.t.score >= st.t.target) winTable(st);
      else if (st.t.hands <= 0 || !st.hand.length) st.phase = 'lost';
      return res;
    }

    function discardCards(st, ids) {
      if (st.t.discards <= 0) return;
      st.t.discards -= 1;
      const cards = ids.map((id) => card(st, id));
      for (const ch of st.charms) CHARMS[ch.id].discard && CHARMS[ch.id].discard(st, cards, ch);
      st.hand = st.hand.filter((id) => !ids.includes(id));
      drawUp(st);
      if (!st.hand.length) st.phase = 'lost';
    }

    function winTable(st) {
      const lines = [[`${TABLES[st.table].name} beaten`, TABLES[st.table].reward]];
      if (st.t.hands > 0) lines.push([`Unused hands (${st.t.hands})`, st.t.hands]);
      const interest = Math.min(5, Math.floor(st.money / 5));
      if (interest > 0) lines.push(['Interest ($1 per $5, up to $5)', interest]);
      for (const ch of st.charms) {
        const pay = CHARMS[ch.id].payout && CHARMS[ch.id].payout(st);
        if (pay) lines.push([CHARMS[ch.id].name, pay]);
      }
      const total = lines.reduce((s, [, v]) => s + v, 0);
      st.money += total;
      st.cashout = { lines, total, score: st.t.score, target: st.t.target };
      if (st.round === ROUNDS && st.table === 2) st.phase = 'won';
      else {
        st.phase = 'cashout';
        makeShop(st);
      }
    }

    function nextTable(st) {
      if (st.table === 2) {
        st.round += 1;
        st.table = 0;
        pickBoss(st);
      } else st.table += 1;
      st.t = null;
      st.shop = null;
      st.cashout = null;
      st.phase = 'intro';
    }

    // ---------------------------------------------------------------- shop
    function charmOffer(st, taken) {
      const owned = new Set([...st.charms.map((c) => c.id), ...taken]);
      const pool = Object.keys(CHARMS).filter((id) => !owned.has(id));
      if (!pool.length) return null;
      const rarities = [1, 2, 3].filter((r) => pool.some((id) => CHARMS[id].rarity === r));
      const rarity = weighted(rarities.map((r) => [r, RARITY_WEIGHT[r]]));
      const id = pick(pool.filter((cid) => CHARMS[cid].rarity === rarity));
      return { kind: 'charm', id, price: CHARMS[id].price };
    }

    function bookOffer() {
      return { kind: 'book', type: weighted(HAND_TYPES.map((t) => [t, BOOK_WEIGHT[t]])), price: BOOK_PRICE };
    }

    function stockShop(st) {
      const a = charmOffer(st, []);
      const b = charmOffer(st, a ? [a.id] : []);
      let b1 = bookOffer();
      let b2 = bookOffer();
      for (let i = 0; i < 5 && b2.type === b1.type; i++) b2 = bookOffer();
      st.shop.offers = [a, b, b1, b2].filter(Boolean);
    }

    function makeShop(st) {
      st.shop = { offers: [], reroll: 4 };
      stockShop(st);
    }

    function buy(st, index) {
      const offer = st.shop.offers[index];
      if (!offer || offer.sold || st.money < offer.price) return false;
      if (offer.kind === 'charm') {
        if (st.charms.length >= MAX_CHARMS) return false;
        st.charms.push({ id: offer.id });
      } else st.levels[offer.type] += 1;
      st.money -= offer.price;
      offer.sold = true;
      return true;
    }

    const sellPrice = (ch) => Math.max(1, Math.floor(CHARMS[ch.id].price / 2));
    function sell(st, index) {
      const ch = st.charms[index];
      if (!ch) return;
      st.money += sellPrice(ch);
      st.charms.splice(index, 1);
    }

    function reroll(st) {
      if (st.money < st.shop.reroll) return false;
      st.money -= st.shop.reroll;
      st.shop.reroll += 1;
      stockShop(st);
      return true;
    }

    // ================================================================ persistence
    let S = null; // the current run
    const save = () => {
      if (S && S.phase !== 'lost' && S.phase !== 'won') storage.set('run', S);
      else storage.remove('run');
    };
    function loadRun() {
      const saved = storage.get('run', null);
      if (!saved || saved.v !== 1 || !Array.isArray(saved.deck) || saved.deck.length !== 52) return null;
      if (saved.charms.some((c) => !CHARMS[c.id])) saved.charms = saved.charms.filter((c) => CHARMS[c.id]);
      return saved;
    }
    let speed = storage.get('speed', 1);

    // ================================================================ DOM
    const blindName = h('h2', { class: 'ah-blind__name' });
    const blindRule = h('p', { class: 'ah-blind__rule' });
    const targetEl = h('span', { class: 'ah-target__value' });
    const scoreEl = h('span', { class: 'ah-score__value' });
    const handName = h('div', { class: 'ah-handname' });
    const pointsEl = h('span', { class: 'ah-box ah-box--points' }, '0');
    const multEl = h('span', { class: 'ah-box ah-box--mult' }, '0');
    const handsEl = h('span', { class: 'ah-count__value' });
    const discardsEl = h('span', { class: 'ah-count__value' });
    const moneyEl = h('span', { class: 'ah-money' });
    const roundEl = h('span', { class: 'ah-count__value' });
    const speedBtn = h('button', { class: 'ah-small', type: 'button', onclick: () => cycleSpeed(), title: 'Scoring animation speed' });
    const side = h(
      'aside',
      { class: 'ah-side' },
      h('div', { class: 'ah-blind' }, blindName, blindRule),
      h('div', { class: 'ah-target' }, h('span', { class: 'ah-label' }, 'Target'), targetEl),
      h('div', { class: 'ah-score' }, h('span', { class: 'ah-label' }, 'Score'), scoreEl),
      h('div', { class: 'ah-calc' }, handName, h('div', { class: 'ah-boxes' }, pointsEl, h('span', { class: 'ah-times' }, '×'), multEl)),
      h(
        'div',
        { class: 'ah-counts' },
        h('div', { class: 'ah-count ah-count--hands' }, h('span', { class: 'ah-label' }, 'Hands'), handsEl),
        h('div', { class: 'ah-count ah-count--discards' }, h('span', { class: 'ah-label' }, 'Discards'), discardsEl),
        h('div', { class: 'ah-count' }, h('span', { class: 'ah-label' }, 'Money'), moneyEl),
        h('div', { class: 'ah-count' }, h('span', { class: 'ah-label' }, 'Round'), roundEl),
      ),
      h(
        'div',
        { class: 'ah-sidebtns' },
        h('button', { class: 'ah-small', type: 'button', onclick: () => showHands() }, 'Hands'),
        h('button', { class: 'ah-small', type: 'button', onclick: () => showDeck() }, 'Deck'),
        speedBtn,
        h('button', { class: 'ah-small', type: 'button', onclick: () => showMenu() }, 'Menu'),
      ),
    );
    const charmRow = h('div', { class: 'ah-charms' });
    const charmCount = h('span', { class: 'ah-charms__count' });
    const stage = h('div', { class: 'ah-stage' });
    const handRow = h('div', { class: 'ah-hand' });
    const playBtn = h('button', { class: 'btn btn--primary ah-act ah-act--play', type: 'button', onclick: () => doPlay(), title: 'Play the selected cards (Enter)' }, 'Play hand');
    const discardBtn = h('button', { class: 'btn ah-act ah-act--discard', type: 'button', onclick: () => doDiscard(), title: 'Discard the selected cards (D)' }, 'Discard');
    const sortBtn = h('button', { class: 'ah-small', type: 'button', onclick: () => toggleSort(), title: 'Sort by rank or suit (S)' });
    const actions = h('div', { class: 'ah-actions' }, playBtn, sortBtn, discardBtn);
    const main = h(
      'section',
      { class: 'ah-main' },
      h('div', { class: 'ah-charmbar' }, h('span', { class: 'ah-label' }, 'Charms'), charmCount, charmRow),
      stage,
      handRow,
      actions,
    );
    const app = h('div', { class: 'ah' }, side, main);
    root.append(app);
    // Keep focus where it was when clicking, so Enter still plays the hand afterwards.
    app.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, .ah-hand .ah-card')) e.preventDefault();
    });
    const overlay = kit.overlay(root);

    let selected = new Set();
    let sortBy = storage.get('sort', 'rank');
    let busy = false;
    let shownIds = new Set(); // hand cards already on screen (new ones get a deal-in animation)

    // ---------------------------------------------------------------- card elements
    function cardEl(c, { small = false, extra = '' } = {}) {
      const label = rankLabel(c.r);
      const suit = SUITS[c.s];
      return h(
        'div',
        { class: `ah-card${isRed(c.s) ? ' is-red' : ''}${small ? ' ah-card--small' : ''}${extra}`, 'data-id': c.id },
        h('span', { class: 'ah-card__corner' }, label, h('br'), suit),
        h('span', { class: `ah-card__pip${isFace(c.r) || c.r === 14 ? ' ah-card__pip--face' : ''}` }, isFace(c.r) ? label : suit),
        h('span', { class: 'ah-card__corner ah-card__corner--br' }, label, h('br'), suit),
      );
    }

    function sortedHand() {
      const cards = S.hand.map((id) => card(S, id));
      return sortBy === 'suit' ? cards.sort((a, b) => a.s - b.s || b.r - a.r) : cards.sort((a, b) => b.r - a.r || a.s - b.s);
    }

    function charmTile(ch, i, { shop = false } = {}) {
      const def = CHARMS[ch.id];
      const info = def.info ? def.info(ch, S) : '';
      return h(
        'div',
        { class: `ah-charm ah-charm--r${def.rarity}`, 'data-charm': i, tabindex: '0' },
        h('span', { class: 'ah-charm__glyph' }, def.glyph),
        h('span', { class: 'ah-charm__name' }, def.name),
        h('span', { class: 'ah-tip' }, h('strong', {}, def.name), h('span', {}, def.text), info && h('em', {}, info), h('small', {}, RARITY[def.rarity])),
        shop &&
          h(
            'button',
            {
              class: 'ah-charm__sell',
              type: 'button',
              onclick: () => {
                sell(S, i);
                save();
                render();
              },
            },
            `Sell $${sellPrice(ch)}`,
          ),
      );
    }

    // ================================================================ render
    function render() {
      if (!S) return;
      const t = S.t;
      const tableInfo = TABLES[S.table];
      const boss = S.table === 2 ? BOSSES[S.boss] : null;
      blindName.textContent = tableInfo.name;
      blindRule.textContent = boss ? `${boss.name}: ${bossText(S)}` : `Reward $${tableInfo.reward}`;
      blindRule.classList.toggle('is-boss', !!boss);
      targetEl.textContent = fmt(t ? t.target : tableTarget(S));
      scoreEl.textContent = fmt(t ? t.score : 0);
      handsEl.textContent = t ? t.hands : '–';
      discardsEl.textContent = t ? t.discards : '–';
      moneyEl.textContent = `$${S.money}`;
      roundEl.textContent = `${S.round}/${ROUNDS}`;
      speedBtn.textContent = `Speed ${speed}×`;
      sortBtn.textContent = `Sort: ${sortBy === 'rank' ? 'Rank' : 'Suit'}`;

      const inShop = S.phase === 'shop';
      charmCount.textContent = `${S.charms.length}/${MAX_CHARMS}`;
      charmRow.replaceChildren(
        ...S.charms.map((ch, i) => charmTile(ch, i, { shop: inShop })),
        ...Array.from({ length: MAX_CHARMS - S.charms.length }, () => h('div', { class: 'ah-charm ah-charm--empty' })),
      );

      app.classList.toggle('is-shop', inShop);
      if (inShop) {
        renderShop();
        handRow.replaceChildren();
        actions.hidden = true;
        showPreview(null);
        return;
      }
      actions.hidden = S.phase !== 'play';
      if (S.phase !== 'play') {
        stage.replaceChildren();
        handRow.replaceChildren();
        showPreview(null);
        return;
      }
      if (!stage.querySelector('.ah-played')) stage.replaceChildren(h('p', { class: 'ah-stage__hint' }, 'Pick up to 5 cards, then play them as a poker hand or discard them for new ones.'));
      renderHand();
      updateSelection();
    }

    function bossText(st) {
      if (st.boss === 'eclipse' && st.t && st.t.eclipse >= 0) return `${SUIT_NAMES[st.t.eclipse]} (${SUITS[st.t.eclipse]}) score nothing.`;
      return BOSSES[st.boss].text;
    }

    function renderHand() {
      const cards = sortedHand();
      fitHand(cards.length);
      const next = new Set();
      handRow.replaceChildren(
        ...cards.map((c, i) => {
          next.add(c.id);
          const el = cardEl(c, { extra: `${selected.has(c.id) ? ' is-selected' : ''}${shownIds.has(c.id) ? '' : ' is-dealt'}${debuffed(S, c) ? ' is-debuffed' : ''}` });
          el.style.setProperty('--i', String(i));
          el.setAttribute('role', 'button');
          el.setAttribute('tabindex', '0');
          el.setAttribute('aria-pressed', String(selected.has(c.id)));
          el.setAttribute('aria-label', `${rankLabel(c.r)} of ${SUIT_NAMES[c.s]}`);
          el.addEventListener('click', () => toggleCard(c.id));
          el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleCard(c.id);
            }
          });
          return el;
        }),
      );
      shownIds = next;
    }

    function fitHand(n) {
      const slots = Math.max(n, 8);
      const w = Math.floor(Math.min(88, (handRow.clientWidth - (slots - 1) * 8) / slots));
      if (w > 20) handRow.style.setProperty('--w', `${w}px`);
    }
    const handObserver = new ResizeObserver(() => S && fitHand(S.hand.length));
    handObserver.observe(handRow);
    signal.addEventListener('abort', () => handObserver.disconnect());

    function toggleCard(id) {
      if (busy || S.phase !== 'play') return;
      if (selected.has(id)) selected.delete(id);
      else if (selected.size < MAX_SELECT) selected.add(id);
      else return kit.toast(root, 'You can pick up to 5 cards.');
      for (const el of handRow.children) {
        const on = selected.has(Number(el.dataset.id));
        el.classList.toggle('is-selected', on);
        el.setAttribute('aria-pressed', String(on));
      }
      updateSelection();
    }

    function updateSelection() {
      const cards = [...selected].map((id) => card(S, id));
      playBtn.disabled = busy || !cards.length;
      discardBtn.disabled = busy || !cards.length || S.t.discards <= 0;
      sortBtn.disabled = busy;
      if (!busy) showPreview(cards.length ? evaluate(cards) : null);
    }

    function showPreview(ev) {
      if (!ev) {
        handName.textContent = S && S.phase === 'play' ? 'Select cards' : '';
        pointsEl.textContent = '0';
        multEl.textContent = '0';
        return;
      }
      const b = handBase(S, ev.type);
      handName.replaceChildren(HANDS[ev.type].name, h('small', {}, ` lvl ${b.level}`));
      pointsEl.textContent = fmt(b.points);
      multEl.textContent = fmt(b.mult);
    }

    function renderShop() {
      const shop = S.shop;
      const next = S.table === 2 ? { round: S.round + 1, table: 0 } : { round: S.round, table: S.table + 1 };
      const nextBoss = next.table === 2 ? BOSSES[S.boss] : null;
      const offers = shop.offers.map((o, i) => {
        const affordable = S.money >= o.price;
        const full = o.kind === 'charm' && S.charms.length >= MAX_CHARMS;
        let body;
        if (o.kind === 'charm') {
          const def = CHARMS[o.id];
          body = [
            h('div', { class: `ah-offer__art ah-charm--r${def.rarity}` }, h('span', { class: 'ah-charm__glyph' }, def.glyph)),
            h('strong', { class: 'ah-offer__name' }, def.name),
            h('span', { class: 'ah-offer__kind' }, `${RARITY[def.rarity]} charm`),
            h('p', { class: 'ah-offer__text' }, def.text),
          ];
        } else {
          const b = handBase(S, o.type);
          const up = HANDS[o.type].up;
          body = [
            h('div', { class: 'ah-offer__art ah-offer__art--book' }, h('span', {}, 'lvl'), h('b', {}, b.level + 1)),
            h('strong', { class: 'ah-offer__name' }, `${HANDS[o.type].name} Playbook`),
            h('span', { class: 'ah-offer__kind' }, 'Level up a hand'),
            h('p', { class: 'ah-offer__text' }, `${HANDS[o.type].name}: ${fmt(b.points)} × ${fmt(b.mult)} → ${fmt(b.points + up[0])} × ${fmt(b.mult + up[1])}`),
          ];
        }
        return h(
          'div',
          { class: `ah-offer${o.sold ? ' is-sold' : ''}` },
          ...body,
          h(
            'button',
            {
              class: 'btn btn--primary ah-offer__buy',
              type: 'button',
              disabled: o.sold || !affordable || full,
              onclick: () => {
                if (buy(S, i)) {
                  save();
                  render();
                }
              },
            },
            o.sold ? 'Bought' : full ? 'Charms full' : `Buy $${o.price}`,
          ),
        );
      });
      stage.replaceChildren(
        h(
          'div',
          { class: 'ah-shop' },
          h('div', { class: 'ah-shop__head' }, h('h3', {}, 'Shop'), h('span', { class: 'ah-shop__money' }, `You have $${S.money}`)),
          h('div', { class: 'ah-shop__offers' }, offers),
          h(
            'div',
            { class: 'ah-shop__foot' },
            h(
              'button',
              {
                class: 'btn btn--secondary',
                type: 'button',
                disabled: S.money < shop.reroll,
                onclick: () => {
                  if (reroll(S)) {
                    save();
                    render();
                  }
                },
              },
              `Reroll $${shop.reroll}`,
            ),
            h('span', { class: 'ah-shop__next' }, `Next: Round ${next.round}, ${TABLES[next.table].name}${nextBoss ? ` (${nextBoss.name})` : ''}`),
            h(
              'button',
              {
                class: 'btn btn--primary',
                type: 'button',
                onclick: () => {
                  nextTable(S);
                  save();
                  showIntro();
                },
              },
              'Next table →',
            ),
          ),
          h('p', { class: 'ah-shop__tip' }, 'Interest: you earn $1 for every $5 you hold at the end of a table (up to $5). Sell charms for half their price.'),
        ),
      );
    }

    // ================================================================ actions
    async function doPlay() {
      if (busy || S.phase !== 'play' || !selected.size) return;
      const ids = sortedHand().filter((c) => selected.has(c.id)).map((c) => c.id);
      const before = S.t.score;
      const res = playHand(S, ids);
      selected = new Set();
      save();
      busy = true;
      updateButtons();
      try {
        await animateScore(res, ids, before);
      } catch (error) {
        if (!signal.aborted) throw error;
        return;
      }
      busy = false;
      stage.replaceChildren();
      render();
      afterHand();
    }

    function doDiscard() {
      if (busy || S.phase !== 'play' || !selected.size || S.t.discards <= 0) return;
      discardCards(S, [...selected]);
      selected = new Set();
      save();
      render();
      afterHand();
    }

    function afterHand() {
      if (S.phase === 'cashout') showCashout();
      else if (S.phase === 'won') showVictory();
      else if (S.phase === 'lost') showGameOver();
    }

    function updateButtons() {
      playBtn.disabled = true;
      discardBtn.disabled = true;
      sortBtn.disabled = true;
    }

    function toggleSort() {
      if (busy) return;
      sortBy = sortBy === 'rank' ? 'suit' : 'rank';
      storage.set('sort', sortBy);
      render();
    }

    function cycleSpeed() {
      speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
      storage.set('speed', speed);
      render();
    }

    // ---------------------------------------------------------------- scoring animation
    const pause = (ms) =>
      new Promise((resolve, reject) => {
        setTimeout(() => (signal.aborted ? reject(new Error('aborted')) : resolve()), ms / speed);
      });

    function floatText(target, text, cls) {
      const r = target.getBoundingClientRect();
      const base = root.getBoundingClientRect();
      const el = h('span', { class: `ah-float ${cls}` }, text);
      el.style.left = `${r.left - base.left + r.width / 2}px`;
      el.style.top = `${r.top - base.top + r.height * 0.45}px`;
      root.append(el);
      setTimeout(() => el.remove(), 900);
    }

    function pulse(el) {
      el.classList.remove('is-pulse');
      void el.offsetWidth;
      el.classList.add('is-pulse');
    }

    function describe(add) {
      const parts = [];
      if (add.points) parts.push([`+${fmt(add.points)}`, 'is-points']);
      if (add.mult) parts.push([`+${fmt(add.mult)} Mult`, 'is-mult']);
      if (add.xmult) parts.push([`×${fmt(add.xmult)} Mult`, 'is-xmult']);
      return parts;
    }

    async function animateScore(res, ids, before) {
      // Move the played cards from the hand to the table.
      for (const el of [...handRow.children]) if (ids.includes(Number(el.dataset.id))) el.classList.add('is-leaving');
      const scoringIds = new Set(res.scoring.map((c) => c.id));
      const played = h(
        'div',
        { class: 'ah-played' },
        ids.map((id) => cardEl(card(S, id), { extra: `${scoringIds.has(id) ? ' is-scoring' : ' is-idle'}${debuffed(S, card(S, id)) ? ' is-debuffed' : ''}` })),
      );
      const total = h('div', { class: 'ah-total' });
      stage.replaceChildren(played, total);
      await pause(260);
      for (const el of [...handRow.children]) if (el.classList.contains('is-leaving')) el.remove();

      for (const e of res.events) {
        if (e.kind === 'base') {
          handName.replaceChildren(HANDS[e.type].name, h('small', {}, ` lvl ${e.level}`));
          pointsEl.textContent = fmt(e.points);
          multEl.textContent = fmt(e.mult);
          pulse(handName);
          await pause(420);
          continue;
        }
        const target = e.kind === 'card' && e.charm == null ? played.querySelector(`[data-id="${e.id}"]`) : charmRow.querySelector(`[data-charm="${e.charm}"]`);
        if (e.kind === 'card' && e.charm != null) {
          const cardTarget = played.querySelector(`[data-id="${e.id}"]`);
          if (cardTarget) pulse(cardTarget);
        }
        if (target) pulse(target);
        if (e.debuffed) {
          if (target) floatText(target, 'Nothing', 'is-debuff');
          await pause(300);
          continue;
        }
        for (const [text, cls] of describe(e.add)) if (target) floatText(target, text, cls);
        pointsEl.textContent = fmt(e.points);
        multEl.textContent = fmt(e.mult);
        if (e.add.points) pulse(pointsEl);
        if (e.add.mult || e.add.xmult) pulse(multEl);
        await pause(e.kind === 'card' ? 300 : 380);
      }
      total.textContent = fmt(res.total);
      total.classList.add('is-shown');
      await pause(500);
      // Count the table score up.
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        scoreEl.textContent = fmt(Math.round(before + (res.total * i) / steps));
        await pause(32);
      }
      pulse(scoreEl);
      await pause(360);
    }

    // ================================================================ overlays
    function showStart() {
      const saved = loadRun();
      const bestRound = storage.get('bestRound', 0);
      const wins = storage.get('wins', 0);
      overlay.show({
        title: 'Ace High',
        text: 'Play poker hands to beat each table’s target. Score = Points × Mult. Spend your winnings on charms that bend the rules. Survive 8 rounds of 3 tables to beat the house.',
        stats: [
          ['Best round', bestRound ? `${bestRound}/${ROUNDS}` : '–'],
          ['Wins', String(wins)],
        ],
        buttons: [
          ...(saved ? [{ label: `Continue (Round ${saved.round})`, primary: true, onClick: () => resume(saved) }] : []),
          { label: 'New run', primary: !saved, onClick: () => beginRun() },
          { label: 'How to play', onClick: () => showHelp(showStart) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showHelp(back) {
      const rows = HAND_TYPES.slice()
        .reverse()
        .map((t) => h('tr', {}, h('td', {}, HANDS[t].name), h('td', {}, `${HANDS[t].points} × ${HANDS[t].mult}`)));
      overlay.show({
        title: 'How to play',
        content: h(
          'div',
          { class: 'ah-help' },
          h('p', {}, 'Each table gives you a few hands and discards. Pick up to 5 cards and play them: the best poker hand they form gives base Points × Mult, and every card that is part of that hand adds its own points (2–10 face value, J/Q/K 10, A 11).'),
          h('p', {}, 'Reach the target before you run out of hands. You get money for each win, $1 for each unused hand, and $1 interest per $5 you hold (up to $5).'),
          h('p', {}, 'In the shop, charms add Points or Mult when their condition is met (up to 5 at once), and playbooks level up a hand type for good. Every third table is a boss with a nasty rule.'),
          h('p', {}, 'Keys: 1–9 pick cards, Enter plays, D discards, S sorts, Esc clears the selection.'),
          h('table', { class: 'ah-table' }, h('tbody', {}, rows)),
        ),
        buttons: [{ label: 'Back', primary: true, onClick: back }],
      });
    }

    function beginRun() {
      S = newRun();
      save();
      showIntro();
    }

    function resume(saved) {
      S = saved;
      selected = new Set();
      shownIds = new Set();
      render();
      if (S.phase === 'intro') showIntro();
      else if (S.phase === 'cashout') showCashout();
      else overlay.hide();
    }

    function showIntro() {
      render();
      const table = TABLES[S.table];
      const boss = S.table === 2 ? BOSSES[S.boss] : null;
      overlay.show({
        kicker: `Round ${S.round} of ${ROUNDS}`,
        title: boss ? `Boss: ${boss.name}` : table.name,
        text: boss ? boss.text : `Score at least ${fmt(tableTarget(S))} to win $${table.reward}.`,
        stats: [
          ['Target', fmt(tableTarget(S))],
          ['Reward', `$${table.reward}`],
          ['Money', `$${S.money}`],
        ],
        buttons: [
          {
            label: 'Deal',
            primary: true,
            onClick: () => {
              startTable(S);
              selected = new Set();
              shownIds = new Set();
              save();
              overlay.hide();
              render();
              if (S.t.boss === 'eclipse') kit.toast(root, `${SUIT_NAMES[S.t.eclipse]} score nothing at this table.`, 2200);
            },
          },
          { label: 'Hands', onClick: () => showHands(showIntro) },
        ],
      });
    }

    function showCashout() {
      const c = S.cashout;
      overlay.show({
        kicker: `Scored ${fmt(c.score)} of ${fmt(c.target)}`,
        title: 'Table beaten!',
        content: h(
          'table',
          { class: 'ah-table ah-table--cash' },
          h(
            'tbody',
            {},
            c.lines.map(([label, v]) => h('tr', {}, h('td', {}, label), h('td', {}, `+$${v}`))),
            h('tr', { class: 'is-total' }, h('td', {}, 'Total'), h('td', {}, `+$${c.total}`)),
          ),
        ),
        buttons: [
          {
            label: 'To the shop',
            primary: true,
            onClick: () => {
              S.phase = 'shop';
              save();
              overlay.hide();
              render();
            },
          },
        ],
      });
    }

    function recordBest() {
      const reached = S.phase === 'won' ? ROUNDS : S.round;
      kit.best(storage, 'bestRound', reached);
      kit.best(storage, 'bestHand', S.stats.bestHand);
    }

    function showGameOver() {
      recordBest();
      save();
      const t = S.t;
      overlay.show({
        kicker: `Round ${S.round}, ${TABLES[S.table].name}`,
        title: 'Busted',
        text: `You scored ${fmt(t.score)} of the ${fmt(t.target)} needed.`,
        stats: [
          ['Round', `${S.round}/${ROUNDS}`],
          ['Best hand', fmt(S.stats.bestHand)],
          ['Hands played', String(S.stats.hands)],
        ],
        buttons: [
          { label: 'New run', primary: true, onClick: () => beginRun() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showVictory() {
      recordBest();
      storage.set('wins', storage.get('wins', 0) + 1);
      save();
      overlay.show({
        kicker: 'All 8 rounds cleared',
        title: 'You beat the house!',
        text: `Final boss beaten with ${fmt(S.cashout.score)} points.`,
        stats: [
          ['Best hand', fmt(S.stats.bestHand)],
          ['Hands played', String(S.stats.hands)],
          ['Money', `$${S.money}`],
        ],
        buttons: [
          { label: 'New run', primary: true, onClick: () => beginRun() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showHands(back) {
      const rows = HAND_TYPES.slice()
        .reverse()
        .map((t) => {
          const b = handBase(S, t);
          return h('tr', {}, h('td', {}, HANDS[t].name), h('td', {}, `lvl ${b.level}`), h('td', {}, `${fmt(b.points)} × ${fmt(b.mult)}`), h('td', {}, `played ${S.played[t]}`));
        });
      overlay.show({
        title: 'Hand levels',
        content: h('table', { class: 'ah-table' }, h('tbody', {}, rows)),
        buttons: [{ label: 'Close', primary: true, onClick: back || (() => overlay.hide()) }],
      });
    }

    function showDeck() {
      if (busy) return;
      const left = new Set(S.t && S.phase === 'play' ? S.draw : S.deck.map((c) => c.id));
      const grid = h(
        'div',
        { class: 'ah-deck' },
        [0, 1, 2, 3].map((s) =>
          h(
            'div',
            { class: 'ah-deck__row' },
            S.deck
              .filter((c) => c.s === s)
              .sort((a, b) => b.r - a.r)
              .map((c) => cardEl(c, { small: true, extra: left.has(c.id) ? '' : ' is-gone' })),
          ),
        ),
      );
      overlay.show({
        title: 'Deck',
        text: S.t && S.phase === 'play' ? `${S.draw.length} cards left to draw. Faded cards are in your hand or already used.` : 'Your full deck.',
        content: grid,
        buttons: [{ label: 'Close', primary: true, onClick: () => overlay.hide() }],
      });
    }

    function showMenu() {
      if (busy) return;
      overlay.show({
        title: 'Paused',
        text: 'Your run is saved automatically, so you can leave and continue later.',
        buttons: [
          { label: 'Resume', primary: true, onClick: () => overlay.hide() },
          { label: 'How to play', onClick: () => showHelp(showMenu) },
          { label: 'Abandon run', onClick: confirmAbandon },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function confirmAbandon() {
      overlay.show({
        title: 'Abandon this run?',
        text: 'It counts as a loss and can’t be continued.',
        buttons: [
          {
            label: 'Abandon',
            primary: true,
            onClick: () => {
              S.phase = 'lost';
              recordBest();
              save();
              showStart();
            },
          },
          { label: 'Keep playing', onClick: showMenu },
        ],
      });
    }

    // ================================================================ input
    kit.keyboard(signal, (event) => {
      if (overlay.visible || !S || busy) return;
      const k = event.key;
      if (S.phase !== 'play') {
        if (k === 'Escape') showMenu();
        return;
      }
      if (/^[1-9]$/.test(k)) {
        const cards = sortedHand();
        const c = cards[Number(k) - 1];
        if (c) toggleCard(c.id);
      } else if (k === 'Enter') {
        if (document.activeElement && document.activeElement.closest('.ah-card, .ah-small, .btn')) return;
        doPlay();
      } else if (k === 'd' || k === 'D') doDiscard();
      else if (k === 's' || k === 'S') toggleSort();
      else if (k === 'Escape') {
        if (selected.size) {
          selected = new Set();
          render();
        } else showMenu();
      }
    });

    // ================================================================ start
    showStart();

    if (/[?&]debug\b/.test(location.search)) {
      const mk = (spec) =>
        spec.split(' ').map((t, i) => {
          const r = { J: 11, Q: 12, K: 13, A: 14 }[t.slice(0, -1)] || Number(t.slice(0, -1));
          return { id: 100 + i, r, s: '♠♥♣♦'.indexOf(t.slice(-1)) };
        });
      window.__aceHigh = {
        CHARMS,
        HANDS,
        get state() {
          return S;
        },
        set state(v) {
          S = v;
          render();
        },
        evaluate: (spec) => {
          const ev = evaluate(mk(spec));
          return { type: ev.type, scoring: ev.scoring.map((c) => rankLabel(c.r) + SUITS[c.s]) };
        },
        score(spec, charms = [], extra = {}) {
          const st = newRun();
          st.charms = charms.map((id) => ({ id }));
          st.t = { hands: 4, boss: null, eclipse: -1, ...extra };
          return scoreHand(st, mk(spec), true);
        },
        newRun,
        startTable,
        playHand,
        discardCards,
        nextTable,
        buy,
        reroll,
        render,
        /** Play whole runs with a simple greedy bot (balance check). */
        autoplay(runs = 50) {
          const results = [];
          for (let n = 0; n < runs; n++) results.push(botRun());
          return results;
        },
      };
    }

    // ---------------------------------------------------------------- bot (debug only)
    function subsets(ids, max) {
      const out = [];
      const rec = (start, acc) => {
        if (acc.length) out.push(acc.slice());
        if (acc.length === max) return;
        for (let i = start; i < ids.length; i++) {
          acc.push(ids[i]);
          rec(i + 1, acc);
          acc.pop();
        }
      };
      rec(0, []);
      return out;
    }

    function botRun() {
      const st = newRun();
      for (let guard = 0; guard < 200; guard++) {
        startTable(st);
        while (st.phase === 'play') {
          let best = null;
          for (const ids of subsets(st.hand, 5)) {
            const r = scoreHand(st, ids.map((id) => card(st, id)), true);
            if (!best || r.total > best.total) best = { ids, total: r.total, scoring: r.scoring };
          }
          const need = st.t.target - st.t.score;
          if (best.total < need && st.t.hands > 1 && st.t.discards > 0 && best.total * st.t.hands < need) {
            // Keep the scoring cards, throw away the rest (up to 5).
            const keep = new Set(best.scoring.map((c) => c.id));
            const toss = st.hand
              .filter((id) => !keep.has(id))
              .map((id) => card(st, id))
              .sort((a, b) => a.r - b.r)
              .slice(0, 5)
              .map((c) => c.id);
            if (toss.length) {
              discardCards(st, toss);
              continue;
            }
          }
          playHand(st, best.ids);
        }
        if (st.phase === 'lost') return { round: st.round, table: st.table, charms: st.charms.map((c) => c.id) };
        if (st.phase === 'won') return { round: 9, table: 0, charms: st.charms.map((c) => c.id) };
        // Shop: buy the priciest affordable charm while keeping a small reserve, then books.
        for (let pass = 0; pass < 3; pass++) {
          const order = st.shop.offers.map((o, i) => [o, i]).filter(([o]) => !o.sold).sort((a, b) => b[0].price - a[0].price);
          for (const [o, i] of order) if (o.kind === 'charm' && st.money - o.price >= 0) buy(st, i);
          for (const [o, i] of order) if (o.kind === 'book' && st.money - o.price >= 5) buy(st, i);
          if (st.money >= 15 && st.charms.length < MAX_CHARMS) reroll(st);
        }
        nextTable(st);
      }
      return { round: -1 };
    }

    return () => {
      if (window.__aceHigh) delete window.__aceHigh;
    };
  },
});
