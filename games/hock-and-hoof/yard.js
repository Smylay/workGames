// Hock and Hoof: the yard. Days, jobs, what they do for a horse, growing older, shows and rivals. No page code, so it also
// runs in Node. Needs ring.js, ride.js and course.js first (and coats.js for the horses).
//
//   const yard = HockAndHoof.Yard.open(saved, seed);    // a plain object: save it as it is
//   Yard.train(horse, 'flat', quality)                  // what a job did for a horse: [{ what, from, to }]
//   Yard.endDay(yard)                                   // the next morning: what happened in the night
//   Yard.show(yard, level)                              // a show: its classes and who rides in it
//
// It is gentle on purpose. Nothing here can go wrong for good: a horse that is left alone gets a little rusty, no more.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const Coats = () => root.HorseCoats || require('../_shared/horse/coats.js');
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const YEAR = 6; // days in a year: two shows
  const SHOW = 3; // every third day is a show
  const JOBS = 3; // jobs in a day
  const GROWN = 4; // years: old enough to ride
  const REST = 10; // may retire from this age
  const OLD = 20; // and does at this one
  const STALLS = [3, 4, 5, 6]; // and the rosettes each takes:
  const STALL_AT = [0, 4, 10, 18];

  // ================================================================ horses
  const NAMES = ['Bramble', 'Juniper', 'Tansy', 'Rook', 'Sorrel', 'Fennel', 'Clover', 'Marlow', 'Teasel', 'Thistle', 'Hazel', 'Barley', 'Linnet', 'Larkspur', 'Saffron', 'Ember', 'Pippin', 'Otter', 'Plover', 'Russet', 'Bilberry', 'Curlew', 'Damson', 'Flint', 'Gorse', 'Harebell', 'Merlin', 'Nettle', 'Quill', 'Sedge', 'Tawny', 'Umber', 'Vetch', 'Willow', 'Yarrow', 'Acorn', 'Bracket', 'Cobble', 'Dapple', 'Mallow'];
  // the three horses of ride.js, and what else there is to know about them
  const START = [
    { sex: 'f', years: 5, trust: 0.35, fitness: 0.5, talent: { jump: 0.72, pace: 0.79, bold: 0.6 } },
    { sex: 'm', years: 7, trust: 0.55, fitness: 0.5, talent: { jump: 0.5, pace: 0.43, bold: 0.5 } },
    { sex: 'f', years: 13, trust: 0.7, fitness: 0.4, talent: { jump: 0.42, pace: 0.14, bold: 0.55 } },
  ].map((more, i) => {
    const { pace, ...horse } = H.HORSES[i]; // its pace comes from its talent
    return { ...horse, ...more };
  });
  /** How fast it goes for the gait asked for: 1 is an ordinary horse. */
  const paceOf = (h) => 0.94 + 0.14 * h.talent.pace;
  const make = (day, { years, coat, genes, ...h }) => ({ mud: 0.3, shine: 0.4, best: {}, rides: 0, won: 0, retired: false, ...h, genes: genes || JSON.parse(JSON.stringify(Coats().STOCK[coat])), born: day - years * YEAR });

  const ageOf = (h, day) => Math.max(0, (day - h.born) / YEAR);
  /** What it can do today: a foal grows, a youngster watches, a grown horse works, an old one rests. out: it could work, but lives in the field. */
  const stageOf = (h, day) => {
    const age = ageOf(h, day);
    return h.retired ? 'retired' : age < 1 ? 'foal' : age < GROWN ? 'youngster' : h.out ? 'out' : 'working';
  };
  const sexOf = (h, day) => {
    const age = ageOf(h, day);
    return age < GROWN ? (h.sex === 'f' ? 'filly' : 'colt') : h.sex === 'f' ? 'mare' : 'stallion';
  };
  const ageText = (h, day) => {
    const age = ageOf(h, day);
    if (age < 0.1) return 'born last night';
    if (age < 1) return `${Math.floor(age * 12)} months old`;
    if (age >= 30) return 'over 30 years old';
    return `${Math.floor(age)} years old`.replace(/^1 years/, '1 year');
  };
  /** An old horse gets less fit, however much it does. */
  const fittest = (age) => (age < 15 ? 1 : lerp(1, 0.6, clamp((age - 15) / 5)));

  // ================================================================ jobs
  // what: the thing it raises most, as the player reads it
  const WORK = {
    flat: { name: 'Schooling test', what: 'Schooling', line: 'Circles, bends and changes of pace' },
    jump: { name: 'Jump a course', what: 'Fitness, trust', line: 'A new course every day' },
    hack: { name: 'Ride out', what: 'Fitness, trust', line: 'Things to jump, and things to spot' },
    music: { name: 'Ride to music', what: 'Schooling, trust', line: 'Every change on the beat of a tune' },
    groom: {
      name: 'Groom', what: 'Trust, shine', line: 'Get the mud off, and find where it loves to be brushed',
      who: (h, yard) => (ageOf(h, yard.day) < 1 ? `${h.name} is too shy of brushes yet` : ''),
    },
    // open: whether there is such a job today. free: see isFree. young: nothing for a grown horse
    trust: {
      name: 'Make friends', what: 'Trust', line: 'Walk up to it, and stop when it asks you to',
      who: (h, yard) => (ageOf(h, yard.day) >= GROWN ? `${h.name} knows you by now` : ''),
      open: (yard) => yard.horses.some((h) => ageOf(h, yard.day) < GROWN), free: true, young: true,
    },
  };
  const grow = (h, what, by, most = 1) => {
    const from = h[what];
    h[what] = clamp(from + by * Math.max(0, most * 1.05 - from), 0, Math.max(from, most));
    return { what, from, to: h[what] };
  };
  /** Do a job with a horse. quality: how well it went, 0 to 1. mud: how much is left on it. Returns what changed. */
  function train(h, job, quality, day = 0, { mud } = {}) {
    const q = clamp(quality);
    const fit = fittest(ageOf(h, day));
    const learn = lerp(0.75, 1.35, h.trust); // a horse that trusts her tries harder
    const did = {
      flat: () => [grow(h, 'schooling', 0.055 * q * learn), grow(h, 'trust', 0.02 * q), grow(h, 'fitness', 0.03, fit)],
      jump: () => [grow(h, 'fitness', 0.08, fit), grow(h, 'trust', 0.04 * q), grow(h, 'schooling', 0.022 * q * learn)],
      hack: () => [grow(h, 'fitness', 0.13, fit), grow(h, 'trust', 0.05 * q)],
      music: () => [grow(h, 'schooling', 0.045 * q * learn), grow(h, 'trust', 0.045 * q), grow(h, 'fitness', 0.03, fit)],
      groom: () => [grow(h, 'trust', 0.1 * q), groomed(h, q, mud)],
      trust: () => [grow(h, 'trust', 0.2 * q)],
    }[job]();
    if (!WORK[job].who) {
      // work leaves its mark on a coat
      h.rides++;
      h.mud = clamp(h.mud + { flat: 0.04, jump: 0.05, hack: 0.14, music: 0.04 }[job]);
      h.shine *= 0.94;
    }
    return did.filter((d) => Math.round(d.to * 100) !== Math.round(d.from * 100));
  }
  /** Brushed: the mud goes, and it shines. Every day of it helps a little more than one day can. */
  function groomed(h, q, mud = h.mud * clamp(1.1 - 1.3 * q)) {
    const from = h.shine;
    h.mud = mud;
    h.shine = Math.max(from, lerp(from, 1, 0.82 * q));
    return { what: 'shine', from, to: h.shine };
  }
  /** What the judge of a turnout class sees, 0 to 100. */
  const turnout = (h) => Math.round(clamp(52 + 48 * h.shine - 42 * h.mud, 20, 100));
  /** How the horse looks today: the same all day, but for what is brushed off. See coatOf in groom.js. */
  const coat = (h, day) => ({ mud: h.mud, shine: h.shine, seed: h.seed * 13 + day });
  /** The score of a schooling test, 0 to 100, as a quality. */
  const quality = (score) => clamp((score - 45) / 50);
  /** Which test and course suit a horse today: a little more than it can do. */
  const gradeFor = (h) => (h.schooling < 0.35 ? 1 : h.schooling < 0.7 ? 2 : 3);
  const levelFor = (h) => (h.schooling + h.trust < 0.8 ? 1 : h.schooling + h.trust < 1.25 ? 2 : h.schooling + h.trust < 1.65 ? 3 : 4);

  /** Which jobs are on offer today. Never more than four, and not the same four every day. */
  function offers(yard) {
    const all = Object.keys(WORK).filter((w) => !WORK[w].open || WORK[w].open(yard));
    const rest = all.filter((w) => !WORK[w].free);
    if (rest.length <= 4) return all;
    const rnd = H.dice(yard.seed * 31 + yard.day * 7);
    // yesterday's two that were left out come first
    const missed = rest.filter((w) => !(yard.offered || []).includes(w));
    const pool = rest.filter((w) => !missed.includes(w)).map((w) => [rnd(), w]).sort((a, b) => a[0] - b[0]).map(([, w]) => w);
    const pick = [...missed, ...pool].slice(0, 4);
    return all.filter((w) => WORK[w].free || pick.includes(w));
  }
  const isShow = (day) => day % SHOW === 0;
  /** The first job of this kind today is one more than the three: time spent with a foal is not taken from the others. */
  const isFree = (yard, job) => !!WORK[job].free && !yard.done.some((d) => d.job === job);
  const left = (yard) => (isShow(yard.day) ? 0 : JOBS - yard.done.length + new Set(yard.done.filter((d) => WORK[d.job].free).map((d) => d.job)).size);
  /** Why this horse cannot do this job now, or '' if it can. */
  function cannot(yard, h, job) {
    const s = stageOf(h, yard.day);
    const W = WORK[job];
    if (isShow(yard.day)) return 'It is a show day';
    if (!left(yard) && !isFree(yard, job)) return 'The day is done';
    if (!yard.offers.includes(job)) return 'Not today';
    if (yard.done.some((d) => d.horse === h.id && d.job === job)) return 'Done today';
    if (W.who) return W.who(h, yard) || '';
    if (s === 'foal' || s === 'youngster') return `${h.name} is too young to ride`;
    if (s === 'retired') return `${h.name} has retired`;
    if (s === 'out') return `${h.name} is living in the field`;
    return withFoal(yard, h);
  }
  /** A mare is not ridden in the last three days before her foal, or the first two after. */
  const withFoal = (yard, h) => (h.foal && h.foal.due - yard.day <= 3 ? `${h.name} is near her time` : h.foaled && yard.day - h.foaled < 2 ? `${h.name} is with her foal` : '');
  /** Why this horse cannot go to a show, or ''. */
  const cannotShow = (yard, h) => (stageOf(h, yard.day) === 'working' ? withFoal(yard, h) : `${h.name} is not in work`);

  // ================================================================ days
  const morning = (yard) => {
    yard.done = [];
    const was = yard.offers;
    yard.offers = offers({ ...yard, offered: was });
  };
  /** Night falls. Returns what there is to tell in the morning: [{ kind, horse, … }]. */
  function endDay(yard) {
    const news = [];
    yard.day++;
    const rnd = H.dice(yard.seed + yard.day * 101);
    for (const h of yard.horses) {
      const age = ageOf(h, yard.day);
      const was = ageOf(h, yard.day - 1);
      const field = stageOf(h, yard.day) !== 'working';
      h.shine *= 0.72;
      h.mud = clamp(h.mud + (field ? 0.45 : 0.24) * (0.5 + rnd()) * lerp(1.25, 0.8, h.shine));
      if (h.fitness > 0.3) h.fitness -= (h.fitness - 0.3) * 0.045;
      h.fitness = Math.min(h.fitness, fittest(age));
      if (h.trust > 0.4) h.trust -= (h.trust - 0.4) * 0.012;
      if (was < 1 && age >= 1) news.push({ kind: 'yearling', horse: h.id });
      if (was < GROWN && age >= GROWN) {
        // what it knows is what it learnt by trusting people
        h.schooling = Math.max(h.schooling, 0.05 + 0.5 * h.trust ** 1.5);
        // no stall for it: it waits in the field until there is one
        if (inStalls(yard).length > stalls(yard)) h.out = true;
        news.push({ kind: h.out ? 'waiting' : 'grown', horse: h.id });
      }
      if (was < OLD && age >= OLD && !h.retired) {
        h.retired = true;
        news.push({ kind: 'retired', horse: h.id });
      }
    }
    for (const f of NIGHT) f(yard, news);
    morning(yard);
    return news;
  }
  const NIGHT = []; // more that happens at night: breeding adds to it

  // ================================================================ stalls and rosettes
  const rosettes = (yard) => Object.values(yard.rosettes).reduce((a, b) => a + b, 0);
  const stalls = (yard) => STALLS[STALL_AT.filter((n) => rosettes(yard) >= n).length - 1];
  /** The trails that can be ridden from the yard. */
  const trails = (yard) => Object.keys(H.TRAILS || {}).filter((id) => H.TRAILS[id].at <= rosettes(yard));
  const inStalls = (yard) => yard.horses.filter((h) => stageOf(h, yard.day) === 'working');
  /** Tack to choose from, and the rosettes each takes. pad and trim: the cloth under the saddle and its edge. */
  const TACK = [
    { id: 'cream', name: 'Cream and tan', at: 0, pad: '#efe8dc', trim: '#8b5a34' },
    { id: 'green', name: 'Bottle green', at: 1, pad: '#2f5a4a', trim: '#e2c37a' },
    { id: 'red', name: 'Barn red', at: 3, pad: '#a63a28', trim: '#f0e2c8' },
    { id: 'navy', name: 'Navy and white', at: 6, pad: '#2c4568', trim: '#f0e8da' },
    { id: 'plum', name: 'Plum and gold', at: 10, pad: '#5e3a5c', trim: '#dcae4e' },
    { id: 'gold', name: 'Champion gold', at: 18, pad: '#dba63e', trim: '#7a2f22' },
  ];

  // ================================================================ shows
  const LEVEL = {
    1: { name: 'Marl Cross Summer Fair', short: 'Fair', classes: ['turnout', 'jump'], grade: 1, line: 'A field, a tea tent and fences up to 0.70 m.' },
    2: { name: 'Vale of Ashby Open', short: 'Open', classes: ['turnout', 'flat', 'jump'], grade: 2, line: 'Fences up to 0.90 m, and people who have come to win.' },
    3: { name: 'Three Rivers County Show', short: 'County', classes: ['turnout', 'flat', 'jump'], grade: 3, line: 'Fences up to 1.10 m, and nobody there by accident.' },
    4: { name: 'The Harvest Championship', short: 'Championship', classes: ['turnout', 'flat', 'jump'], grade: 3, line: 'The best there are, over fences up to 1.30 m.' },
  };
  const CLASS = { flat: 'Schooling test', music: 'Ride to music', jump: 'Jumping', turnout: 'Best turned out' };
  /** Every other show has a ride to music where the schooling test would be. */
  const classesOf = (level, day) => LEVEL[level].classes.map((kind) => (kind === 'flat' && Math.round(day / SHOW) % 2 === 0 ? 'music' : kind));
  // Five people who turn up everywhere. Each is good at something: above 0 is better than the rest.
  const RIVALS = [
    { id: 'tilda', name: 'Tilda Marsh', horse: 'Kestrel', flat: -0.6, jump: 1.1, turnout: -0.9, music: -0.2, line: 'Goes at everything flat out' },
    { id: 'oren', name: 'Oren Pike', horse: 'Old Sixpence', flat: 0.3, jump: 0.2, turnout: 0.1, music: 0.1, line: 'Never brilliant, never bad' },
    { id: 'fenella', name: 'Fenella Grout', horse: 'Marzipan', flat: 0.9, jump: -0.8, turnout: 1.2, music: 0.5, line: 'Not a hair out of place' },
    { id: 'jude', name: 'Jude Amari', horse: 'Loose Change', flat: 0.1, jump: 0.5, turnout: -0.3, music: 0.9, line: 'Rides better with an audience' },
    { id: 'wren', name: 'Wren Hollis', horse: 'Midnight Oil', flat: -0.4, jump: -0.5, turnout: -0.2, music: -0.9, line: 'New to this, and loving it' },
  ];
  // what an ordinary rival gets at each level, and how much that swings
  const PAR = { 1: { flat: 91, music: 88, faults: 4.2, turnout: 73 }, 2: { flat: 88, music: 90, faults: 3.6, turnout: 78 }, 3: { flat: 89, music: 88, faults: 3.4, turnout: 83 }, 4: { flat: 91, music: 93, faults: 4.2, turnout: 88 } };
  const bell = (rnd) => (rnd() + rnd() + rnd() - 1.5) * 1.15;
  /** How the rivals do in a class: [{ id, score }], with { faults, time } for jumping. */
  function rivalsIn(kind, level, seed, allowed = 60, ease = 0) {
    const rnd = H.dice(seed * 13 + level * 3 + kind.length);
    const par = PAR[level];
    return RIVALS.map((r) => {
      const form = r[kind] + bell(rnd) * 0.9 - ease;
      if (kind === 'jump') {
        const faults = Math.max(0, Math.round((par.faults - form * 4.6) / 4)) * 4;
        const time = allowed * (0.9 - form * 0.05 + rnd() * 0.12);
        const late = Math.max(0, Math.ceil((time - allowed) / 4));
        return { id: r.id, faults: faults + late, time: +time.toFixed(1), score: 0 };
      }
      return { id: r.id, score: Math.round(clamp(par[kind] + form * 5, 40, 98)) };
    });
  }
  /** Everyone in order. mine: { score } or { faults, time }. Equal scores share the better place. */
  function rank(kind, mine, rivals) {
    const all = [{ id: 'me', ...mine }, ...rivals];
    const key = kind === 'jump' ? (a) => a.faults * 1000 + a.time : (a) => -a.score;
    all.sort((a, b) => key(a) - key(b) || (a.id === 'me' ? -1 : 1));
    all.forEach((a, i) => (a.place = i && Math.abs(key(a) - key(all[i - 1])) < 1e-6 ? all[i - 1].place : i + 1));
    return all;
  }
  const POINTS = [0, 7, 5, 4, 3, 2, 1];

  /** A show at one level. Give it to the page to ride through; then settle(). */
  function show(yard, level) {
    const L = LEVEL[level];
    const seed = yard.seed * 5 + yard.day * 17 + level;
    // Rivals ride a little worse each time a level is too much for the player, and a little better after a championship.
    const ease = level === yard.level && !yard.champion ? Math.min(1, (yard.tries || 0) * 0.22) : level === 4 ? -Math.min(0.9, (yard.champion || 0) * 0.15) : 0;
    return { level, name: L.name, seed, ease, horse: null, at: 0, classes: classesOf(level, yard.day).map((kind, i) => ({ kind, name: CLASS[kind], grade: L.grade, level, seed: seed + i * 101, table: null })) };
  }
  /** One class is over: put everyone in order. */
  function judged(s, i, mine, allowed) {
    const c = s.classes[i];
    c.mine = mine;
    c.table = rank(c.kind, mine, rivalsIn(c.kind, s.level, c.seed, allowed, s.ease));
    return c.table;
  }
  /** The whole show: points for every class, and what that wins. Changes the yard. */
  function settle(yard, s) {
    const total = {};
    for (const c of s.classes) for (const r of c.table) total[r.id] = (total[r.id] || 0) + POINTS[Math.min(6, r.place)];
    const table = Object.entries(total).map(([id, score]) => ({ id, score }));
    table.sort((a, b) => b.score - a.score || (a.id === 'me' ? -1 : 1));
    table.forEach((a, i) => (a.place = i && a.score === table[i - 1].score ? table[i - 1].place : i + 1));
    const place = table.find((r) => r.id === 'me').place;
    const won = [...s.classes.map((c) => ({ name: c.name, place: c.table.find((r) => r.id === 'me').place })), { name: 'Overall', place }].filter((w) => w.place <= 3);
    const before = { stalls: stalls(yard), tack: TACK.filter((t) => rosettes(yard) >= t.at).length, trails: trails(yard).length };
    for (const w of won) yard.rosettes[w.place] = (yard.rosettes[w.place] || 0) + 1;
    const h = yard.horses.find((x) => x.id === s.horse);
    if (h) {
      h.won += won.length;
      grow(h, 'trust', 0.04);
      grow(h, 'fitness', 0.05, fittest(ageOf(h, yard.day)));
    }
    const opened = place <= 3 && s.level === yard.level && s.level < 4;
    if (s.level === yard.level) yard.tries = place <= 3 ? 0 : (yard.tries || 0) + 1;
    if (opened) yard.level++;
    yard.shown = yard.day;
    yard.shows = (yard.shows || 0) + 1;
    if (place === 1 && s.level === 4) yard.champion = (yard.champion || 0) + 1;
    return { table, place, won, opened, stall: stalls(yard) > before.stalls, tack: TACK.filter((t) => rosettes(yard) >= t.at).slice(before.tack), trails: trails(yard).slice(before.trails) };
  }

  // ================================================================ opening the yard
  function fresh(seed = 1) {
    const yard = { v: 1, seed, day: 1, level: 1, rosettes: {}, tack: 'cream', horses: START.map((h) => make(1, h)), done: [], offers: [], names: 0, book: {} };
    morning(yard);
    return yard;
  }
  /** The yard as it was saved, or a new one. old: the horses as they were kept before there was a yard. */
  function open(saved, seed, old = null) {
    if (saved && saved.v === 1 && Array.isArray(saved.horses) && saved.horses.length) {
      const yard = { rosettes: {}, tack: 'cream', done: [], names: 0, book: {}, ...saved };
      yard.horses = saved.horses.map((h) => ({ mud: 0.3, shine: 0.4, fitness: 0.5, trust: 0.5, best: {}, rides: 0, won: 0, ...h }));
      if (!yard.offers || !yard.offers.length || yard.offers.some((o) => !WORK[o])) yard.offers = offers(yard);
      return yard;
    }
    const yard = fresh(seed);
    if (old) for (const h of yard.horses) {
      const was = old[h.id];
      if (was) Object.assign(h, { schooling: Math.max(h.schooling, was.schooling || 0), rides: was.rides || 0, best: { ...was.best } });
    }
    return yard;
  }
  /** A name nobody in the yard has. */
  const nameFor = (yard, n = yard.names) => {
    const used = new Set(yard.horses.map((h) => h.name));
    const free = NAMES.filter((x) => !used.has(x));
    return free.length ? free[(n * 7 + yard.seed) % free.length] : `Number ${yard.horses.length + 1}`;
  };

  H.Yard = {
    YEAR, SHOW, JOBS, GROWN, REST, OLD, WORK, LEVEL, CLASS, classesOf, RIVALS, TACK, PAR, NIGHT, NAMES, STALL_AT,
    open, fresh, make, train, quality, turnout, coat, gradeFor, levelFor, offers, cannot, cannotShow, left, isFree, isShow, endDay, grow, ageOf, stageOf, sexOf, ageText, paceOf, rosettes, stalls, trails, inStalls,
    LEVELS: Object.keys(LEVEL).map(Number), START, show, judged, settle, rank, rivalsIn, nameFor, morning,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
