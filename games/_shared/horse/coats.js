// Coat colours that are passed on from mother and father to foal, the way real ones are.
// No page code, so it also runs in Node. paint.js draws what look() returns.
//
//   const mare = HorseCoats.make({ e: 'Ee', a: 'Aa' });      // a bay that can have a chestnut foal
//   const foal = HorseCoats.breed(mare, stallion, rng);      // rng: () => 0..1, for repeatable foals
//   HorseCoats.name(foal, age);                              // 'Bay'
//   HorseCoats.describe(foal, age);                          // 'Bay with a star and one white sock'
//   HorseCoats.odds(mare, stallion);                         // [{ name: 'Bay', chance: 0.5625, page: 'bay' }, …]
//   HorseCoats.page(foal), HorseCoats.PAGES                  // which of 22 colours it counts as, whatever its age
//   paint.dress(rig, HorseCoats.look(foal, age));
//
// A coat is plain data, so a game can save it as it is.
//
//   e   extension   E black pigment is made      e  only red: chestnut
//   a   agouti      A black kept to the points   a  black all over
//   cr  cream       C one: palomino, buckskin    CC two: cremello, perlino, with blue eyes
//   d   dun         D paler body, dark stripe down the back
//   g   grey        G born coloured, whiter every year
//   rn  roan        R white hairs mixed through the body
//   to  tobiano     T large white patches
//
// Left out on purpose: frame overo, because two copies of it kill the foal.
(function () {
  'use strict';
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const LOCI = ['e', 'a', 'cr', 'd', 'g', 'rn', 'to'];
  const LETTER = { e: 'E', a: 'A', cr: 'C', d: 'D', g: 'G', rn: 'R', to: 'T' };

  // ================================================================ colours
  // base, deep (along the back) and light (belly) of the coat; points: legs, ear tips; k: how much darker those are
  const PAINT = {
    chestnut: { base: '#b8672f', deep: '#8a431c', light: '#dc9a5c', points: '#96502a', mane: '#c98646', k: 0.4 },
    bay: { base: '#9a5a30', deep: '#6e3a1e', light: '#c38a55', points: '#2b1c17', mane: '#241813', k: 1 },
    black: { base: '#352d2c', deep: '#231d1d', light: '#5c4c44', points: '#1f1919', mane: '#1c1717', k: 1 },
    palomino: { base: '#d9a65c', deep: '#b07a38', light: '#f0cf94', points: '#c69350', mane: '#f3e6cb', k: 0.3 },
    buckskin: { base: '#d0a567', deep: '#a67b43', light: '#e9ca96', points: '#2f221c', mane: '#291e19', k: 1 },
    smoky: { base: '#4f3f39', deep: '#352a28', light: '#806556', points: '#2c2321', mane: '#2e2422', k: 1 },
    cremello: { base: '#efdcbb', deep: '#dcc197', light: '#f9efdc', points: '#ead6b4', mane: '#f8efdf', k: 0.2, pale: 1 },
    perlino: { base: '#ecd5b0', deep: '#d6b688', light: '#f7ead3', points: '#cd9f78', mane: '#d9b48c', k: 0.6, pale: 1 },
    smokyCream: { base: '#e4ccab', deep: '#caa980', light: '#f2e2c9', points: '#cfab86', mane: '#d0b08d', k: 0.5, pale: 1 },
    redDun: { base: '#d09c6a', deep: '#a97341', light: '#e8c49a', points: '#9a5430', mane: '#a65f35', k: 0.8 },
    dun: { base: '#c9a474', deep: '#9c7848', light: '#e2c79c', points: '#2c1f1a', mane: '#2a1e19', k: 1 },
    mouseDun: { base: '#9d928b', deep: '#716862', light: '#c0b5a9', points: '#262022', mane: '#251f21', k: 1 },
    palominoDun: { base: '#e3bd84', deep: '#c1945a', light: '#f3dcb0', points: '#b98249', mane: '#ecd3a4', k: 0.7 },
    buckskinDun: { base: '#d9bc8c', deep: '#b0905e', light: '#ecd8b3', points: '#3a2b23', mane: '#33261f', k: 1 },
    smokyDun: { base: '#a99a8c', deep: '#7c6f64', light: '#cabdad', points: '#322827', mane: '#302726', k: 1 },
  };
  const NAMES = {
    chestnut: 'Chestnut', bay: 'Bay', black: 'Black', palomino: 'Palomino', buckskin: 'Buckskin', smoky: 'Smoky black',
    cremello: 'Cremello', perlino: 'Perlino', smokyCream: 'Smoky cream',
    redDun: 'Red dun', dun: 'Dun', mouseDun: 'Mouse dun', palominoDun: 'Palomino dun', buckskinDun: 'Buckskin dun', smokyDun: 'Smoky dun',
  };
  const ROANS = { chestnut: 'Strawberry roan', bay: 'Bay roan', black: 'Blue roan' };

  // ================================================================ genes
  const both = (g, l) => g[l][0] + g[l][1];
  const pair = (v, l) => {
    // 'Ee', 'EE', 'nC'… or [1, 0]
    if (Array.isArray(v)) return [v[0] ? 1 : 0, v[1] ? 1 : 0];
    return [...String(v)].slice(0, 2).map((c) => (c === LETTER[l] ? 1 : 0)).sort((x, y) => y - x);
  };
  const PLAIN = { e: [1, 0], a: [1, 0], cr: [0, 0], d: [0, 0], g: [0, 0], rn: [0, 0], to: [0, 0] };
  /** A coat from part of one. Anything left out is a plain bay's. */
  function make(some = {}) {
    const g = {};
    for (const l of LOCI) g[l] = some[l] === undefined ? [...PLAIN[l]] : pair(some[l], l);
    g.shade = some.shade === undefined ? 0 : clamp(some.shade, -1, 1); // -1 pale and bright, 1 sooty
    g.fade = some.fade === undefined ? 0.5 : clamp(some.fade); // how fast a grey goes white
    g.star = some.star === undefined ? 0 : clamp(some.star); // white on the forehead,
    g.blaze = some.blaze === undefined ? 0 : clamp(some.blaze); // down the face,
    g.snip = some.snip === undefined ? 0 : clamp(some.snip); // and between the nostrils
    g.legs = (some.legs || [0, 0, 0, 0]).map((v) => clamp(v)); // white on each leg: FR, FL, HR, HL
    g.seed = some.seed === undefined ? 0.37 : some.seed; // where patches and flecks fall
    return g;
  }
  const bell = (rng) => (rng() + rng() + rng() - 1.5) * 0.8;
  /** A foal: one gene of each pair from each parent. White markings and shade come out near the middle of the two. */
  function breed(mother, father, rng = Math.random) {
    const some = {};
    for (const l of LOCI) some[l] = [mother[l][rng() < 0.5 ? 0 : 1], father[l][rng() < 0.5 ? 0 : 1]].sort((x, y) => y - x);
    const near = (k, spread) => clamp((mother[k] + father[k]) / 2 + bell(rng) * spread, k === 'shade' ? -1 : 0, 1);
    some.shade = near('shade', 0.7);
    some.fade = near('fade', 0.4);
    // markings: mostly small, and now and then bigger than either parent's
    const white = (a, b) => {
      const v = (a + b) / 2 + bell(rng) * 0.62 + (rng() < 0.12 ? 0.3 : 0) - 0.03;
      return v < 0.12 ? 0 : clamp(v);
    };
    some.star = white(mother.star, father.star);
    some.blaze = white(mother.blaze, father.blaze);
    some.snip = white(mother.snip, father.snip);
    some.legs = [0, 1, 2, 3].map((i) => white(mother.legs[i], father.legs[i]));
    some.seed = Math.round(rng() * 1e6) / 1e6;
    return make(some);
  }
  /** A horse out of the blue: common colours come up more often than rare ones. */
  function random(rng = Math.random) {
    const often = { e: 0.6, a: 0.6, cr: 0.16, d: 0.08, g: 0.1, rn: 0.05, to: 0.1 };
    const some = {};
    for (const l of LOCI) some[l] = [rng() < often[l] ? 1 : 0, rng() < often[l] ? 1 : 0].sort((x, y) => y - x);
    const white = (often_, most) => (rng() < often_ ? 0.2 + rng() * most : 0);
    Object.assign(some, { shade: bell(rng), fade: 0.2 + rng() * 0.6, star: white(0.5, 0.7), blaze: white(0.25, 0.8), snip: white(0.15, 0.6), legs: [0, 1, 2, 3].map((i) => white(i < 2 ? 0.25 : 0.4, 0.75)), seed: Math.round(rng() * 1e6) / 1e6 });
    return make(some);
  }

  // ================================================================ what it looks like
  function kind(g) {
    const under = both(g, 'e') === 0 ? 'chestnut' : both(g, 'a') ? 'bay' : 'black';
    const cream = both(g, 'cr');
    if (cream === 2) return { chestnut: 'cremello', bay: 'perlino', black: 'smokyCream' }[under];
    const dun = both(g, 'd') > 0;
    if (cream) return { chestnut: dun ? 'palominoDun' : 'palomino', bay: dun ? 'buckskinDun' : 'buckskin', black: dun ? 'smokyDun' : 'smoky' }[under];
    if (dun) return { chestnut: 'redDun', bay: 'dun', black: 'mouseDun' }[under];
    return under;
  }
  /** How far a grey has turned at this age in years, 0 to 1. */
  const turned = (g, age) => (both(g, 'g') ? clamp((age - 0.4) / (18 - 11 * g.fade), 0.04, 1) : 0);
  /** The colour's name, as written in a passport. A grey foal is named by the colour it is turning from. */
  function name(g, age = 5) {
    const under = kind(g);
    const white = both(g, 'to');
    if (both(g, 'g')) {
      const t = turned(g, age);
      const grey = t < 0.1 ? `${NAMES[under]}, turning grey` : t < 0.3 ? (under === 'black' ? 'Iron grey' : 'Rose grey') : t < 0.72 ? 'Dapple grey' : t < 0.94 ? 'Light grey' : 'Flea-bitten grey';
      return white ? `${grey}, patched` : grey;
    }
    if (white) return under === 'black' ? 'Piebald' : `Skewbald (${NAMES[under].toLowerCase()})`;
    if (both(g, 'rn')) return ROANS[under] || `${NAMES[under]} roan`;
    return NAMES[under];
  }
  // colours to collect: every kind above, and the patterns over them
  const PAGES = { ...NAMES, strawberry: ROANS.chestnut, bayRoan: ROANS.bay, blueRoan: ROANS.black, roan: 'Roan of another colour', grey: 'Grey', piebald: 'Piebald', skewbald: 'Skewbald' };
  function page(g) {
    const under = kind(g);
    if (both(g, 'g')) return 'grey';
    if (both(g, 'to')) return under === 'black' ? 'piebald' : 'skewbald';
    if (both(g, 'rn')) return { chestnut: 'strawberry', bay: 'bayRoan', black: 'blueRoan' }[under] || 'roan';
    return under;
  }
  const legName = (v) => (v < 0.22 ? 'coronet' : v < 0.48 ? 'pastern' : v < 0.8 ? 'sock' : 'stocking');
  /** The white markings in words, or an empty string. */
  function markings(g) {
    const said = [];
    if (g.blaze > 0.55) said.push('a blaze');
    else if (g.star && g.blaze) said.push('a star and stripe');
    else if (g.star) said.push(g.star < 0.35 ? 'a small star' : 'a star');
    else if (g.blaze) said.push('a stripe');
    if (g.snip) said.push('a snip');
    if (!both(g, 'to')) {
      const legs = g.legs.filter((v) => v);
      const kinds = [...new Set(legs.map(legName))];
      const n = ['', 'one', 'two', 'three', 'four'][legs.length];
      if (legs.length) said.push(kinds.length === 1 ? `${n} white ${kinds[0]}${legs.length > 1 ? 's' : ''}` : `${n} white legs`);
    }
    return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0] || '';
  }
  const describe = (g, age = 5) => {
    const m = markings(g);
    return m ? `${name(g, age)} with ${m}` : name(g, age);
  };

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const blend = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
  /** Everything paint.js needs to draw this coat on a horse of this age in years. */
  function look(g, age = 5) {
    const c = { ...PAINT[kind(g)] };
    const foal = clamp(1 - age / 0.8); // foals are born paler and woollier, above all on the legs
    if (g.shade > 0) for (const k of ['base', 'deep']) c[k] = blend(c[k], '#1d1412', g.shade * (k === 'deep' ? 0.5 : 0.26) * (c.pale ? 0.3 : 1));
    else for (const k of ['base', 'deep', 'light']) c[k] = blend(c[k], '#f2d3a0', -g.shade * 0.2);
    if (foal && !c.pale) {
      c.base = blend(c.base, c.light, 0.35 * foal);
      c.deep = blend(c.deep, c.base, 0.5 * foal);
      c.points = blend(c.points, c.base, (c.k > 0.7 ? 0.55 : 0.2) * foal);
      c.mane = blend(c.mane, c.base, 0.25 * foal);
    }
    const t = turned(g, age);
    let dapple = 0;
    let fleck = 0;
    if (t) {
      // through iron grey and dapples to white, the head first, the legs and mane last
      const mid = clamp(t / 0.42);
      const end = clamp((t - 0.42) / 0.5);
      const to = (from, steel, white, a = 0.9) => blend(blend(from, steel, mid * a), white, end);
      c.base = to(c.base, '#a0a5ad', '#ebe9e6');
      c.deep = to(c.deep, '#6b7280', '#d9d7d4');
      c.light = to(c.light, '#dfe0df', '#f8f6f2');
      c.points = to(c.points, '#454a56', '#b7b4b1');
      c.mane = to(c.mane, '#b4b7bd', '#f1efeb', 0.8);
      c.k += (0.7 - c.k) * end;
      dapple = clamp(t / 0.3) * clamp((0.95 - t) / 0.35);
      fleck = clamp((t - 0.88) / 0.12);
    }
    const dun = both(g, 'd') && !t ? 1 : 0;
    const patched = both(g, 'to') ? 0.46 + 0.1 * (both(g, 'to') - 1) + 0.08 * Math.sin(g.seed * 40) : 0;
    return {
      ...c,
      dapple, fleck, dun: dun * (1 - 0.4 * foal), roan: both(g, 'rn') ? 1 - 0.75 * foal : 0,
      patch: patched, seed: g.seed,
      legs: g.legs, star: g.star, blaze: g.blaze, snip: g.snip,
      iris: c.pale ? '#8fb6cf' : '#5c3017',
      muzzle: c.pale ? '#e2b3a2' : blend(c.points, '#6b5452', 0.35),
      fluff: foal,
    };
  }

  /** The chance of each colour from this pair, commonest first. Greys are named as grown horses. */
  function odds(mother, father) {
    let list = [[1, {}]];
    for (const l of LOCI) {
      const n = [0, 0, 0];
      for (const a of mother[l]) for (const b of father[l]) n[a + b] += 0.25;
      list = list.flatMap(([p, g]) => n.map((q, i) => [p * q, { ...g, [l]: [i > 0 ? 1 : 0, i > 1 ? 1 : 0] }]).filter(([q]) => q));
    }
    const sum = new Map();
    for (const [p, g] of list) {
      const k = both(g, 'g') ? (both(g, 'to') ? 'Grey, patched' : 'Grey') : name(g, 5);
      const s = sum.get(k) || { name: k, chance: 0, page: page(g), genes: make(g) };
      s.chance += p;
      sum.set(k, s);
    }
    return [...sum.values()].sort((a, b) => b.chance - a.chance || (a.name < b.name ? -1 : 1));
  }

  /** Ready-made horses, one for each colour worth showing. */
  const STOCK = {
    bay: make({ e: 'Ee', a: 'Aa', star: 0.5, legs: [0, 0, 0.6, 0], seed: 0.11 }),
    chestnut: make({ e: 'ee', a: 'Aa', blaze: 0.7, star: 0.5, legs: [0.5, 0, 0.6, 0.7], seed: 0.2 }),
    black: make({ e: 'EE', a: 'aa', star: 0.4, seed: 0.3 }),
    palomino: make({ e: 'ee', a: 'Aa', cr: 'Cc', blaze: 0.6, legs: [0, 0.4, 0.6, 0], seed: 0.4 }),
    buckskin: make({ e: 'Ee', a: 'AA', cr: 'Cc', seed: 0.5 }),
    cremello: make({ e: 'ee', a: 'AA', cr: 'CC', seed: 0.6 }),
    dun: make({ e: 'Ee', a: 'Aa', d: 'Dd', seed: 0.71 }),
    mouseDun: make({ e: 'EE', a: 'aa', d: 'Dd', seed: 0.77 }),
    grey: make({ e: 'Ee', a: 'Aa', g: 'Gg', seed: 0.8 }),
    roan: make({ e: 'ee', a: 'Aa', rn: 'Rr', star: 0.6, seed: 0.83 }),
    blueRoan: make({ e: 'Ee', a: 'aa', rn: 'Rr', seed: 0.87 }),
    piebald: make({ e: 'EE', a: 'aa', to: 'Tt', star: 0.5, seed: 0.13 }),
    skewbald: make({ e: 'ee', a: 'Aa', to: 'Tt', blaze: 0.4, seed: 0.62 }),
  };

  const api = { PAGES, page, make, breed, random, name, describe, markings, look, odds, kind, turned, LOCI, STOCK };
  if (typeof window !== 'undefined') window.HorseCoats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
