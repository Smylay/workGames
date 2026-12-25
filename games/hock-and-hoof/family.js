// Hock and Hoof: families. Which pairs can have a foal, what it gets from each, the visiting stallions, horses looking for
// a home, who lives in a stall and who in the field, and the book of coats bred here. No page code, so it also runs in
// Node. Needs yard.js first. It adds itself to what happens at night (Yard.NIGHT).
//
//   const F = HockAndHoof.Family;
//   F.visitors(yard)               // two stallions, different after every show
//   F.whyNot(yard, mare, sire)     // '' if they can have a foal, or the reason in words
//   F.odds(mare, sire)             // [{ name, chance, page }]: page is its page in the book
//   F.hopes(mare, sire)            // what it may be born with: { jump: [from, to], pace, bold }
//   F.pair(yard, mare, sire)       // she is in foal: it comes CARRY days later, at night
//   F.PAGES, yard.book             // the pages, and the first foal of each colour
//
// Nothing here can leave a player stuck: a stallion is always to be had, and when nobody is left to ride, a horse arrives.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const Coats = () => root.HorseCoats || require('../_shared/horse/coats.js');
  const { Yard } = H;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

  const CARRY = 5; // days until the foal comes: ten months
  const WEANED = 0.5; // years: until then she has no other
  const FIELD = 10; // the most horses the field takes
  const SPREAD = 0.2; // how far a foal may be from the middle of its parents, in what it is born with
  const TALENTS = ['jump', 'pace', 'bold'];
  const VISITORS = ['Harrier', 'Tollgate', 'Saltmarsh', 'Bellwether', 'Nightjar', 'Cinderpath', 'Lodestar', 'Windrush', 'Halyard', 'Marchwood', 'Kingfisher', 'Weathercock', 'Greywacke', 'Thornfield'];

  // ================================================================ the book
  // how each colour comes about, for its page
  const HOW = {
    bay: 'Red-brown, with black kept to the legs, mane and tail.',
    chestnut: 'Red all over. Both parents have to pass it on.',
    black: 'No red in it, and nothing to keep the black to the legs.',
    grey: 'Born dark and whiter every year. It takes a grey parent.',
    palomino: 'Chestnut, with cream from one parent.',
    buckskin: 'Bay, with cream from one parent.',
    smoky: 'Black, with cream from one parent. Easily missed.',
    cremello: 'Chestnut, with cream from both parents. Blue eyes.',
    perlino: 'Bay, with cream from both parents. Blue eyes.',
    smokyCream: 'Black, with cream from both parents. Blue eyes.',
    redDun: 'Chestnut and dun: paler, with a stripe down the back.',
    dun: 'Bay and dun: sandy, with a dark stripe down the back.',
    mouseDun: 'Black and dun: slate, with a dark stripe down the back.',
    palominoDun: 'Chestnut and dun, with cream from one parent.',
    buckskinDun: 'Bay and dun, with cream from one parent.',
    smokyDun: 'Black and dun, with cream from one parent.',
    strawberry: 'Chestnut with white hairs all through it.',
    bayRoan: 'Bay with white hairs all through it.',
    blueRoan: 'Black with white hairs all through it.',
    roan: 'Any other colour with white hairs all through it.',
    piebald: 'Black with large white patches.',
    skewbald: 'Any other colour with large white patches.',
  };
  const PAGES = Object.keys(HOW).map((id) => ({ id, name: Coats().PAGES[id], how: HOW[id] }));

  // ================================================================ who lives where
  const byId = (yard, id) => yard.horses.find((h) => h.id === id);
  const inField = (yard) => yard.horses.filter((h) => Yard.stageOf(h, yard.day) !== 'working');
  const free = (yard) => Math.max(0, Yard.stalls(yard) - Yard.inStalls(yard).length);
  /** Why this horse cannot be turned out to live in the field, or ''. */
  const whyKeep = (yard, h) => (Yard.inStalls(yard).length < 2 ? `${h.name} is the only horse you have to ride` : inField(yard).length >= FIELD ? 'The field is full' : '');
  function turnOut(yard, h) {
    if (whyKeep(yard, h)) return false;
    h.out = true;
    return true;
  }
  function bringIn(yard, h) {
    if (Yard.stageOf(h, yard.day) !== 'out' || !free(yard)) return false;
    delete h.out;
    return true;
  }
  /** Why this horse cannot go to a new home, or ''. Never one in a stall, one in foal, or a mare and her foal. */
  function whyStay(yard, h) {
    const s = Yard.stageOf(h, yard.day);
    if (s === 'working') return `${h.name} lives in a stall`;
    if (h.foal) return `${h.name} is in foal`;
    if (s === 'foal') return `${h.name} is too young to leave its mother`;
    if (atFoot(yard, h)) return `${h.name} has a foal with her`;
    return '';
  }
  function letGo(yard, h) {
    if (whyStay(yard, h)) return false;
    yard.horses.splice(yard.horses.indexOf(h), 1);
    return true;
  }

  // ================================================================ pairs
  /** The foal still with its mother, if she has one. */
  const atFoot = (yard, mare) => yard.horses.find((h) => h.from && h.from.dam.id === mare.id && Yard.ageOf(h, yard.day) < WEANED);
  const parents = (h) => (h.from ? [h.from.dam.id, h.from.sire.id] : []);
  const kin = (a, b) => parents(a).includes(b.id) || parents(b).includes(a.id) || parents(a).some((p) => parents(b).includes(p));
  const grown = (yard, h) => Yard.ageOf(h, yard.day) >= Yard.GROWN;
  const mares = (yard) => yard.horses.filter((h) => h.sex === 'f' && grown(yard, h));
  const sires = (yard) => yard.horses.filter((h) => h.sex === 'm' && grown(yard, h));

  const talents = (rnd, from, to) => Object.fromEntries(TALENTS.map((k) => [k, +(from + (to - from) * rnd()).toFixed(2)]));
  const shuffle = (list, rnd) => list.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  /** Two stallions to choose from until the next show. The second always has something out of the ordinary in his coat. */
  function visitors(yard) {
    const turn = Math.floor(yard.day / Yard.SHOW);
    const rnd = H.dice(yard.seed * 17 + turn * 53 + 5);
    const used = new Set(yard.horses.map((h) => h.name));
    const names = shuffle(VISITORS, H.dice(yard.seed + Math.floor(turn / 7))); // nobody twice in seven shows
    const special = (g) => ['cr', 'd', 'g', 'rn', 'to'].some((l) => g[l][0] + g[l][1]);
    return [0, 1].map((i) => {
      let genes = Coats().random(rnd);
      for (let n = 0; i && n < 40 && !special(genes); n++) genes = Coats().random(rnd);
      const talent = talents(rnd, 0.3, 0.6);
      // each is good at something, and the better the shows you go to, the better he is
      const best = TALENTS[Math.floor(rnd() * 3)];
      talent[best] = +clamp(0.62 + 0.07 * yard.level + rnd() * 0.12).toFixed(2);
      const name = names[(turn * 2 + i) % names.length];
      return { id: `v-${name}`, name: used.has(name) ? `${name} II` : name, sex: 'm', genes, talent, best, seed: 200 + turn * 2 + i, years: 6 + Math.floor(rnd() * 8), visiting: true };
    });
  }

  /** Why these two cannot have a foal now, or ''. */
  function whyNot(yard, mare, sire = null) {
    if (mare.sex !== 'f' || !grown(yard, mare)) return `${mare.name} is not old enough`;
    if (mare.foal) return `${mare.name} is already in foal`;
    if (atFoot(yard, mare)) return `${mare.name} is busy with ${atFoot(yard, mare).name}`;
    if (inField(yard).length + yard.horses.filter((h) => h.foal).length >= FIELD) return 'The field is full. Find somebody a new home first';
    if (sire && kin(mare, sire)) return `${mare.name} and ${sire.name} are too closely related`;
    return '';
  }
  const odds = (mare, sire) => Coats().odds(mare.genes, sire.genes);
  const hopes = (mare, sire) => Object.fromEntries(TALENTS.map((k) => {
    const mid = (mare.talent[k] + sire.talent[k]) / 2;
    return [k, [clamp(mid - SPREAD), clamp(mid + SPREAD)]];
  }));
  function pair(yard, mare, sire) {
    if (whyNot(yard, mare, sire)) return null;
    mare.foal = { due: yard.day + CARRY, sire: { id: sire.id, name: sire.name, genes: sire.genes, talent: sire.talent } };
    return mare.foal;
  }
  /** Night, and her time has come. */
  function born(yard, mare) {
    const { sire } = mare.foal;
    const n = ++yard.names;
    const rnd = H.dice(yard.seed * 7 + yard.day * 131 + n * 977);
    const genes = Coats().breed(mare.genes, sire.genes, rnd);
    const near = hopes(mare, sire);
    // most are near the middle of their parents
    const talent = Object.fromEntries(TALENTS.map((k) => [k, +clamp((near[k][0] + near[k][1]) / 2 + (rnd() + rnd() - 1) * SPREAD, 0.03, 1).toFixed(2)]));
    const foal = Yard.make(yard.day, {
      id: `h${n}`, name: Yard.nameFor(yard, n), sex: rnd() < 0.5 ? 'f' : 'm', years: 0, genes, seed: 1 + Math.floor(rnd() * 9999),
      schooling: 0, trust: 0.15, fitness: 0.3, talent, from: { dam: { id: mare.id, name: mare.name }, sire: { id: sire.id, name: sire.name } },
    });
    foal.mud = 0.05;
    delete mare.foal;
    mare.foaled = yard.day;
    yard.horses.push(foal);
    return foal;
  }

  // ================================================================ strangers
  /** A horse that needs a home. */
  function stranger(yard, n) {
    const rnd = H.dice(yard.seed * 11 + yard.day * 19 + n);
    const mare = !yard.horses.some((h) => h.sex === 'f') || rnd() < 0.5; // there is always a mare to be had
    return Yard.make(yard.day, {
      id: `h${n}`, name: Yard.nameFor(yard, n), sex: mare ? 'f' : 'm', years: 4 + Math.floor(rnd() * 5), genes: Coats().random(rnd), seed: 1 + Math.floor(rnd() * 9999),
      schooling: +(0.1 + rnd() * 0.2).toFixed(2), trust: 0.25, fitness: 0.4, talent: talents(rnd, 0.3, 0.75),
    });
  }
  /** Give the horse that is looking for a home a stall. */
  function takeIn(yard) {
    const h = yard.looking;
    if (!h || !free(yard)) return null;
    yard.looking = null;
    yard.horses.push(h);
    return h;
  }

  Yard.NIGHT.push((yard, news) => {
    yard.book = yard.book || {};
    for (const mare of yard.horses.filter((h) => h.foal && h.foal.due <= yard.day)) {
      const foal = born(yard, mare);
      const page = Coats().page(foal.genes);
      const first = !yard.book[page];
      if (first) yard.book[page] = { id: foal.id, name: foal.name, day: yard.day, genes: foal.genes };
      yard.newborn = [...(yard.newborn || []), foal.id];
      news.push({ kind: 'born', horse: foal.id, dam: mare.id, page: first ? page : null });
    }
    if (yard.looking && !free(yard)) yard.looking = null;
    if (Yard.isShow(yard.day - 1)) {
      // word gets round at shows: somebody knows a horse that would suit an empty stall
      yard.looking = free(yard) ? stranger(yard, ++yard.names) : null;
      if (yard.looking) news.push({ kind: 'looking', name: yard.looking.name });
    }
    if (!Yard.inStalls(yard).length) {
      // nobody left to ride: somebody comes in from the field, or a new horse arrives
      const waiting = yard.horses.find((h) => Yard.stageOf(h, yard.day) === 'out');
      if (waiting) delete waiting.out;
      else yard.horses.push(yard.looking || stranger(yard, ++yard.names));
      if (!waiting) yard.looking = null;
      news.push({ kind: waiting ? 'grown' : 'arrived', horse: (waiting || yard.horses[yard.horses.length - 1]).id });
    }
  });

  H.Family = { CARRY, FIELD, TALENTS, PAGES, visitors, whyNot, odds, hopes, pair, kin, mares, sires, inField, free, whyKeep, turnOut, bringIn, whyStay, letGo, takeIn, atFoot, byId, stranger };
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
