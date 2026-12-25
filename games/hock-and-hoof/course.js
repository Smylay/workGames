// Hock and Hoof: show jumping. Fences, courses made of them, how a horse meets a fence, and the faults.
// No page code, so it also runs in Node. Needs ring.js first.
//
//   const course = HockAndHoof.makeCourse({ level: 1, seed: 7 });   // { name, fences, start, route, allowed }
//   const round = HockAndHoof.jumper(horse, rider, course, { schooling, trust, fitness, talent });
//   each step:  rider.step(…); round.before(dt); horse.step(dt); round.after(dt);
//   round.news        what just happened: { kind: 'clear' | 'knock' | 'refuse' | 'wrong' | 'done', fence, … }
//   round.sight       the strides to the fence ahead, while there is one: what the marks on the sand are drawn from
//
// A fence is { x, z, turn, type, h }. turn: the heading it is jumped in, in radians, as the horse kit counts them.
//
// How a jump goes is worked out from how the horse is brought to it: whether a whole number of strides fits, the pace,
// the angle, and what it is asked to jump. Schooling lets it change its strides to fit by itself. Trust and boldness
// keep it from stopping. Fitness keeps its jump from fading.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;
  const { RING, near } = H;

  // ================================================================ fences
  const POLE = 3.4; // metres between the stands
  const WING = 0.62; // each stand
  const HALF = POLE / 2 + WING;
  // spread: how deep it is for its height. light: how easily the top comes off. odd: how strange it looks to a horse
  const TYPES = {
    cross: { name: 'Cross poles', spread: () => 0, light: 0, odd: 0, most: 0.75 },
    upright: { name: 'Upright', spread: () => 0, light: 0.04, odd: 0, most: 1.3 },
    planks: { name: 'Planks', spread: () => 0, light: 0.1, odd: 0.04, most: 1.2 },
    gate: { name: 'Gate', spread: () => 0, light: 0.08, odd: 0.05, most: 1.2 },
    wall: { name: 'Wall', spread: () => 0.3, light: 0.02, odd: 0.12, most: 1.3 },
    oxer: { name: 'Oxer', spread: (h) => 0.35 + h * 0.55, light: 0.03, odd: 0.03, most: 1.3 },
    water: { name: 'Upright over water', spread: () => 0, light: 0.04, odd: 0.14, most: 1.2 },
  };
  const forward = (h) => [Math.cos(h), -Math.sin(h)];
  /** Where a point is as a fence sees it: metres past it, and metres to the left of its middle. */
  const seen = (f, x, z) => {
    const [c, s] = [Math.cos(f.turn), Math.sin(f.turn)];
    const [dx, dz] = [x - f.x, z - f.z];
    return [dx * c - dz * s, -dx * s - dz * c];
  };

  // ================================================================ the way round
  /** The shortest ways from one place and heading to another with bends of radius R: a bend, a straight, a bend. */
  function ways(a, b, R) {
    const [dx, dy] = [(b.x - a.x) / R, -(b.z - a.z) / R];
    const D = Math.hypot(dx, dy);
    const th = Math.atan2(dy, dx);
    const mod = (v) => v - Math.floor(v / TAU) * TAU;
    const [p, q] = [mod(a.h - th), mod(b.h - th)];
    const [sa, sb, ca, cb] = [Math.sin(p), Math.sin(q), Math.cos(p), Math.cos(q)];
    const all = [];
    const put = (t, m, u, one, two) => all.push({ length: (t + m + u) * R, bits: [[t * R, one / R], [m * R, 0], [u * R, two / R]] });
    let g = 2 + D * D - 2 * Math.cos(p - q) + 2 * D * (sa - sb);
    if (g >= 0) {
      const t = Math.atan2(cb - ca, D + sa - sb);
      put(mod(t - p), Math.sqrt(g), mod(q - t), 1, 1);
    }
    g = 2 + D * D - 2 * Math.cos(p - q) + 2 * D * (sb - sa);
    if (g >= 0) {
      const t = Math.atan2(ca - cb, D - sa + sb);
      put(mod(p - t), Math.sqrt(g), mod(t - q), -1, -1);
    }
    g = D * D - 2 + 2 * Math.cos(p - q) + 2 * D * (sa + sb);
    if (g >= 0) {
      const m = Math.sqrt(g);
      const t = Math.atan2(-ca - cb, D + sa + sb) - Math.atan2(-2, m);
      put(mod(t - p), m, mod(t - q), 1, -1);
    }
    g = D * D - 2 + 2 * Math.cos(p - q) - 2 * D * (sa + sb);
    if (g >= 0) {
      const m = Math.sqrt(g);
      const t = Math.atan2(ca + cb, D - sa - sb) - Math.atan2(2, m);
      put(mod(p - t), m, mod(q - t), -1, 1);
    }
    return all.sort((u, v) => u.length - v.length);
  }

  const RUN = 6.8; // straight before a fence
  const OUT = 4.2; // and after it
  const EDGE = 1.65; // the line keeps this far inside the fence round the ring
  const inside = (p) => Math.abs(p.x) <= RING.long - EDGE && Math.abs(p.z) <= RING.wide - EDGE;
  const ahead = (f, d) => ({ x: f.x + Math.cos(f.turn) * d, z: f.z - Math.sin(f.turn) * d, h: f.turn });
  /** How far a point is from the stands and poles of a fence. */
  const offFence = (f, p) => {
    const [a, c] = seen(f, p.x, p.z);
    return Math.hypot(a, Math.max(0, Math.abs(c) - HALF));
  };

  /**
   * The best way round a list of fences, as a line to follow, or what is wrong with it.
   * { path, at: metres along where each fence is, bad: [{ fence, why }] }
   * detour: go by some other place in the ring where there is no plain way (slow); from, upto: only to these fences
   */
  function route(fences, start, { R = 7.4, detour = false, from: first = 0, upto = 1e9 } = {}) {
    const path = H.line(start.x, start.z, start.h);
    const at = [];
    const bad = [];
    let from = start;
    const beside = fences.filter((o) => offFence(o, start) < 2);
    fences.forEach((f, i) => {
      const run = i && fences[i - 1].double ? 0 : RUN;
      const to = ahead(f, -run);
      if (i && fences[i - 1].double) path.add(Math.max(0.1, Math.hypot(f.x - from.x, f.z - from.z)));
      else {
        const others = fences.filter((o, j) => j !== i && j !== i - 1);
        const last = i ? fences[i - 1] : null;
        /** What is wrong with going from one place to another this way: '' if nothing is. */
        const fault = (a, w, leaving, coming) => {
          const probe = H.line(a.x, a.z, a.h);
          w.bits.forEach(([d, k]) => probe.add(d, k));
          let least = 9;
          for (let s = 0.01; s <= probe.length; s += 0.7) {
            const p = probe.at(s);
            if (!inside(p)) return 'edge';
            const early = leaving && !i && s < 3.6; // still coming away from a fence it stopped at
            for (const o of others) if (!early || !beside.includes(o)) least = Math.min(least, offFence(o, p));
            if ((!coming || s < probe.length - 1) && !(early && beside.includes(f))) least = Math.min(least, offFence(f, p) + 0.4);
            if (last && (!leaving || s > 1.5)) least = Math.min(least, offFence(last, p) + 0.4);
            if (least < 1.25) return 'blocked';
          }
          return '';
        };
        const all = ways(from, to, R).filter((w) => w.length > 0.4);
        const why = all.map((w) => fault(from, w, true, true));
        let use = all[why.indexOf('')];
        let via = null;
        if (!use && detour && i >= first && i <= upto) {
          // no plain way: by way of some other place in the ring
          let best = 1e9;
          // the nearest places first: once a way is found, those too far off to beat it need not be looked at
          const places = [];
          for (let x = -25; x <= 25; x += 6.25) for (const z of [-12.6, -8, -3, 3, 8, 12.6]) places.push([Math.hypot(x - from.x, z - from.z) + Math.hypot(x - to.x, z - to.z), x, z]);
          places.sort((a, b) => a[0] - b[0]);
          for (const [least, x, z] of places) for (let q = 0; q < 8 && least < best; q++) {
            const mid = { x, z, h: (q * Math.PI) / 4 };
            for (const one of ways(from, mid, R)) {
              if (one.length > best || one.length < 0.4) break;
              if (fault(from, one, true, false)) continue;
              const two = ways(mid, to, R).find((w) => w.length > 0.4 && !fault(mid, w, false, true));
              if (two && one.length + two.length < best) (best = one.length + two.length), (via = one), (use = two);
              break;
            }
          }
        }
        if (!use) bad.push({ fence: i, why: why.includes('blocked') ? 'Another fence is in the way' : 'No room to turn to it' });
        for (const w of [via, use || all[0]]) if (w) w.bits.forEach(([d, k]) => path.add(d, k));
        path.add(run);
      }
      at.push(path.length);
      from = fences[i].double ? ahead(f, 0) : ahead(f, OUT);
      if (!fences[i].double) path.add(OUT);
    });
    path.add(8);
    return { path, at, bad };
  }

  // Metres between the two fences of a double: land, one stride, and off again (measured from the horse kit).
  const DOUBLE = 10.1;

  const LEVELS = {
    1: { name: 'Novice', fences: 6, from: 0.55, to: 0.7, doubles: 0, types: ['cross', 'upright', 'upright', 'oxer', 'planks'], R: 7.8, slack: 1.3 },
    2: { name: 'Open', fences: 7, from: 0.75, to: 0.9, doubles: 1, types: ['upright', 'upright', 'oxer', 'planks', 'gate', 'wall'], R: 7.4, slack: 1.24 },
    3: { name: 'County', fences: 8, from: 0.95, to: 1.1, doubles: 1, types: ['upright', 'oxer', 'oxer', 'planks', 'gate', 'wall', 'water'], R: 7.3, slack: 1.2 },
    4: { name: 'Champion', fences: 9, from: 1.12, to: 1.3, doubles: 2, types: ['upright', 'oxer', 'oxer', 'wall', 'planks', 'water', 'gate'], R: 7, slack: 1.16 },
  };

  /** Everything a course needs besides its fences: the way round, and the time allowed. */
  function finishCourse(course) {
    const L = LEVELS[course.level || 1];
    course.start = course.start || { x: -21, z: RING.wide - 1.8, h: 0 };
    const r = route(course.fences, course.start, { R: course.R || L.R, detour: !!course.detour });
    course.path = r.path;
    course.at = r.at;
    course.bad = r.bad;
    const n = course.fences.length;
    course.metres = n > 1 ? r.at[n - 1] - r.at[0] : 0;
    course.allowed = Math.max(10, Math.ceil((course.metres / 5.3) * L.slack));
    // what arena.setTest and the plan need of a test
    course.halt = r.path.length;
    course.changes = [];
    course.pace = [{ s: 0, gait: 'canter', stride: 0 }];
    course.paceAt = () => course.pace[0];
    return course;
  }

  /** A course nobody has ridden before. The same level and seed always give the same one. */
  function makeCourse({ level = 1, seed = 1, name = '', fences: count = LEVELS[level].fences } = {}) {
    const L = LEVELS[level];
    const rnd = H.dice(seed * 7 + level);
    const pick = (list) => list[Math.floor(rnd() * list.length) % list.length];
    const half = (v) => Math.round(v * 2) / 2;
    /** The points of the first good way from one place to another, or null. */
    const leg = (from, to, fences, skip) => {
      for (const w of ways(from, to, L.R)) {
        if (w.length > 58 || w.length < 0.5) continue;
        const probe = H.line(from.x, from.z, from.h);
        w.bits.forEach(([d, k]) => probe.add(d, k));
        const pts = [];
        let fine = true;
        for (let s = 0; fine && s <= probe.length; s += 0.8) {
          const p = probe.at(s);
          pts.push(p);
          fine = inside(p) && fences.every((o) => o === skip ? s < 1.5 || offFence(o, p) > 1 : offFence(o, p) > 1.3);
        }
        if (fine) return { pts, length: probe.length };
      }
      return null;
    };
    let best = null;
    for (let go = 0; go < 80; go++) {
      const start = { x: -21, z: (rnd() < 0.5 ? 1 : -1) * (RING.wide - 1.8), h: 0 };
      const fences = [];
      const legs = []; // [fences added, points ridden]: no later fence may stand on those
      let pops = 14; // times it may take one back and try again
      let doubles = L.doubles;
      let turns = 0; // left turns less right turns: a course should ask for both
      while (fences.length < count) {
        let found = false;
        for (let i = 0; i < 160 && !found; i++) {
          // lines that courses are built on: along the ring, slantwise, and now and then across it
          const kind = rnd();
          const across = kind > 0.9;
          const slant = kind > 0.4 && !across;
          const back = rnd() < 0.5 ? Math.PI : 0;
          const turn = across ? (rnd() < 0.5 ? 1 : -1) * (Math.PI / 2) : back + (slant ? (rnd() < 0.5 ? 1 : -1) * lerp(0.35, 0.8, rnd()) : 0);
          const f = { x: half(lerp(-20, 20, rnd())), z: half(across ? lerp(-2.5, 2.5, rnd()) : lerp(-10.5, 10.5, rnd())), turn: +near(turn).toFixed(3), type: 'upright', h: 1 };
          const add = [f];
          if (doubles && fences.length > 1 && fences.length < count - 1 && i < 80) {
            const g = ahead(f, DOUBLE);
            f.double = true;
            add.push({ x: +g.x.toFixed(2), z: +g.z.toFixed(2), turn: f.turn, type: 'oxer', h: 1 });
          }
          const last = add[add.length - 1];
          const [into, off] = [ahead(f, -RUN), ahead(last, OUT + 1.5)];
          if (!inside(into) || !inside(off)) continue;
          if (add.some((n) => [-1, 1].some((side) => Math.abs(n.z - side * Math.cos(n.turn) * HALF) > RING.wide - 0.7 || Math.abs(n.x - side * Math.sin(n.turn) * HALF) > RING.long - 0.7))) continue;
          if (add.some((n) => fences.some((o) => Math.hypot(o.x - n.x, o.z - n.z) < 5.6))) continue;
          if (add.some((n) => legs.some(([, pts]) => pts.some((p) => offFence(n, p) < 1.3)))) continue;
          const before = fences[fences.length - 1];
          const bend = before ? near(f.turn - before.turn) : 0;
          if (Math.abs(turns + Math.sign(bend)) > 3) continue;
          // the straights in and out must be clear of the others too
          const straight = [];
          for (let d = -RUN; d <= OUT + (add.length > 1 ? DOUBLE : 0); d += 0.8) straight.push(ahead(f, d));
          if (straight.some((p) => fences.some((o) => offFence(o, p) < 1.3))) continue;
          const way = leg(before ? ahead(before, OUT) : start, into, fences.concat(add), before);
          if (!way || (before && way.length < 5) || (!before && way.length > 34)) continue;
          fences.push(...add);
          const lean = Math.abs(bend) > 0.3 ? Math.sign(bend) : 0;
          legs.push([add.length, way.pts.concat(straight), lean]);
          turns += lean;
          if (add.length > 1) doubles--;
          found = true;
        }
        if (!found) {
          if (!pops-- || !legs.length) break;
          for (let back = Math.min(legs.length, 1 + Math.floor(rnd() * 2)); back > 0; back--) {
            const [n, , lean] = legs.pop();
            if (n > 1) doubles++;
            turns -= lean;
            fences.splice(-n);
          }
        }
      }
      if (!best || fences.length > best.fences.length) best = { fences, start };
      if (fences.length === count && !route(fences, start, { R: L.R }).bad.length) break;
    }
    const { fences, start } = best;
    const n = fences.length;
    fences.forEach((f, i) => {
      let type = i === 0 ? L.types[0] : pick(L.types);
      if (i && type === fences[i - 1].type) type = pick(L.types);
      if (i && fences[i - 1].double) type = 'oxer';
      if (f.double) type = 'upright';
      f.type = type;
      // the first is the kindest, and the last two ask the most
      const t = clamp((i / Math.max(1, n - 1)) * 0.75 + rnd() * 0.35);
      f.h = Math.min(TYPES[type].most, Math.round(lerp(L.from, L.to, t) * 20) / 20);
      f.look = Math.floor(rnd() * 4);
    });
    return finishCourse({ name: name || `${L.name} course`, level, seed, fences, start });
  }

  // Six to come back to. Found by looking through seeds for courses with a good shape.
  const COURSES = [
    { name: 'Garden path', level: 1, seed: 3 },
    { name: 'Hare and tortoise', level: 1, seed: 11 },
    { name: 'The long way home', level: 2, seed: 5 },
    { name: 'Swallowtail', level: 2, seed: 14 },
    { name: 'Weathercock', level: 3, seed: 8 },
    { name: 'High summer', level: 4, seed: 6 },
  ];

  // ================================================================ following a line
  /** Keeps track of how far along a line the horse is, and how far off it. */
  function follow(path, { from = 0, reach = 5, wide = 4 } = {}) {
    const me = { s: from, off: 0, turned: 0, k: 0, lost: false, hold: false };
    me.step = ({ x, z, heading }) => {
      if (me.hold) {
        // being turned round on the spot: the line starts once it faces the right way
        me.turned = near(heading - path.at(0).h);
        if (Math.abs(me.turned) > 0.6) return me;
        me.hold = false;
      }
      let best = null;
      const far = me.lost ? 45 : reach;
      for (let s = Math.max(0, me.s - (me.lost ? 12 : 1.5)); s <= Math.min(path.length, me.s + far); s += 0.4) {
        const p = path.at(s);
        const d = Math.hypot(p.x - x, p.z - z);
        const t = Math.abs(near(p.h - heading));
        const cost = d + (t > 1.2 ? 7 : 0) + Math.abs(s - me.s) * 0.03;
        if (!best || cost < best.cost) best = { s, d, t, cost };
      }
      const p = path.at(best.s);
      const s = clamp(best.s + clamp((x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h), -0.4, 0.4), 0, path.length);
      const q = path.at(s);
      if (!me.lost || best.d < 2) me.s = s;
      me.off = -(x - q.x) * Math.sin(q.h) - (z - q.z) * Math.cos(q.h);
      me.turned = near(heading - q.h);
      me.k = q.k;
      me.lost = best.d > wide || best.t > 1.3;
      return me;
    };
    return me;
  }

  // ================================================================ meeting a fence
  /** How much of half a stride a horse can make up by itself. */
  const fits = (schooling) => lerp(0.22, 0.78, schooling);
  /** The highest this horse can jump, in metres. tired: 0 to 1. */
  const scope = ({ talent = {}, schooling = 0.5 }, tired = 0) => 0.98 + 0.5 * (talent.jump === undefined ? 0.5 : talent.jump) + 0.08 * schooling - 0.17 * tired;

  /**
   * What comes of it. misfit: how much of half a stride is over at the last moment to change it, 0 to 1. v: metres a
   * second. angle: radians off square. aside: metres from the middle. luck: -1 to 1.
   */
  function meet(me, f, { misfit = 0, v = 5.6, angle = 0, aside = 0, tired = 0, luck = 0, luck2 = 0 }) {
    const { schooling = 0.5, trust = 0.5, talent = {} } = me;
    const bold = talent.bold === undefined ? 0.5 : talent.bold;
    const T = TYPES[f.type];
    // an old hand shuffles or stretches to make it fit
    const allow = fits(schooling);
    const stride = clamp((Math.abs(misfit) - allow) / (1 - allow));
    const slow = 3.1 + f.h * 1.25 + T.spread(f.h) * 0.5;
    const fast = 8 - f.h * 0.55;
    const pace = clamp(Math.max(slow - v, v - fast) / 1.6);
    const crooked = clamp((Math.abs(angle) - 0.2) / 0.55);
    const side = clamp((Math.abs(aside) - 0.75) / 0.9);
    const trouble = 0.78 * stride + 0.75 * pace + 0.5 * crooked + 0.3 * side;
    const spare = scope(me, tired) - f.h - T.spread(f.h) * 0.06;
    const nerve = 0.42 + 0.42 * trust + 0.26 * bold - T.odd - Math.max(0, -spare) * 1.6;
    const why = [[0.78 * stride, misfit > 0 ? 'long' : 'deep'], [0.75 * pace, v < slow ? 'slow' : 'fast'], [0.5 * crooked, 'angle'], [0.3 * side, 'side'], [Math.max(0, -spare) * 2, 'high'], [tired * 0.25, 'tired']].sort((a, b) => b[0] - a[0])[0];
    const reason = why[0] > 0.12 ? why[1] : '';
    if (trouble > nerve + luck * 0.08) return { kind: 'refuse', trouble, why: reason };
    const gift = ((talent.jump === undefined ? 0.5 : talent.jump) - 0.5) * 0.36; // a natural jumper picks its feet up, whatever the rider did
    const margin = 0.33 + (spare < 0 ? spare * 1.5 : Math.min(spare, 0.2) * 0.9) + gift - trouble * 0.9 - T.light;
    if (margin + luck2 * 0.13 < 0) return { kind: 'knock', trouble, why: reason };
    return { kind: 'clear', trouble, why: reason, neat: trouble < 0.1 };
  }

  const WHY = {
    long: 'Took off too far away', deep: 'Got too close', slow: 'Too slow', fast: 'Too fast and flat', angle: 'Came at a slant', side: 'Not over the middle', high: 'A big ask for this horse', tired: 'Getting tired', '': '',
  };

  // ================================================================ riding round
  function jumper(horse, rider, course, { schooling = 0.5, trust = 0.5, fitness = 0.5, talent = {}, seed = 1, free = false } = {}) {
    const rnd = H.dice(seed * 13 + 1);
    const who = { schooling, trust, talent };
    const { fences } = course;
    const me = {
      next: 0, faults: 0, time: 0, running: false, done: false, news: [], sight: null, locked: null, tired: 0, marks: [], trail: [],
      left: course.allowed,
      get timeFaults() {
        return free ? 0 : Math.max(0, Math.ceil((me.time - course.allowed) / 4));
      },
      get total() {
        return me.faults + me.timeFaults;
      },
    };
    const stops = fences.map(() => 0);
    const said = (n) => me.news.push(n);
    let ran = 0;
    let since = 0;

    // The way round from here: the course's own line at first, and a new one whenever the horse has left it.
    const R = LEVELS[course.level || 1].R;
    let first = 0; // the fence the line begins with
    function wayFrom(at) {
      if (me.next && fences[me.next - 1].double && me.marks.length && me.marks[me.marks.length - 1].fence === me.next - 1) {
        // the two parts of a double are jumped together: back to the first
        me.next--;
        me.marks.pop();
        said({ kind: 'both', fence: me.next });
      }
      first = me.next;
      const w = fences.length > first ? route(fences.slice(first), at, { R: R * 0.9, detour: true }) : { path: course.path, at: [] };
      me.way = { path: w.path, at: w.at };
      me.line = follow(w.path);
      strayed = 0;
    }
    let strayed = 0;
    let stuck = 0; // seconds to go on turning before looking for another way
    me.way = { path: course.path, at: course.at };
    me.line = follow(course.path);
    /** After a stop: the way round begins where there is room to ride away, with as little turning as that takes. */
    function turnRound() {
      stuck = 3.5;
      const { x, z, heading } = horse.at;
      let best = null;
      for (let q = -8; q < 8; q++) {
        const h = near(heading + (q * Math.PI) / 8);
        let far = 0;
        for (let d = 0.5; d <= 7; d += 0.5) {
          const p = { x: x + Math.cos(h) * d, z: z - Math.sin(h) * d };
          if (!inside(p) || fences.some((f) => offFence(f, p) < Math.min(1.3, offFence(f, horse.at) + d * 0.3))) break;
          far = d;
        }
        const cost = Math.abs(q) * 0.35 - far;
        if (!best || cost < best.cost) best = { h, cost };
      }
      wayFrom({ x, z, h: best.h });
      me.line.hold = true;
    }
    /** Metres along the line to the next fence. */
    me.toNext = () => (me.next - first < me.way.at.length ? me.way.at[me.next - first] - me.line.s : 99);
    function keepLine(dt) {
      me.line.step(horse.at);
      if (free || me.locked || me.done || horse.doing !== 'go') return;
      strayed = me.line.lost ? strayed + dt : 0;
      if ((strayed > 1 && horse.speed > 1) || me.toNext() < -1.5) wayFrom({ x: horse.at.x, z: horse.at.z, h: horse.at.heading });
    }

    /**
     * The fence ahead that could be jumped from here, with how it would be met. The next one counts as soon as it lies
     * ahead. Any other only when the horse is ridden straight at it, so that nobody jumps a fence by turning past it.
     */
    function look(most) {
      const { x, z, heading } = horse.at;
      const bend = Math.abs(horse.turn) / Math.max(1, horse.speed);
      let best = null;
      fences.forEach((f, i) => {
        let turned = near(heading - f.turn);
        const way = Math.abs(turned) > Math.PI / 2 ? -1 : 1; // fences can be jumped from either side
        if (way < 0) turned = near(turned + Math.PI);
        const right = free || (i === me.next && way > 0);
        if (Math.abs(turned) > (right ? 0.8 : 0.4)) return;
        const [a, c] = seen(f, x, z);
        const d = (-a * way) / Math.cos(turned);
        if (d < 0.6 || d > most) return;
        const y = c + way * Math.sin(turned) * d; // where on the poles it will cross
        if (Math.abs(y) > (right ? POLE / 2 - 0.1 : 1) || (!right && (bend > 0.05 || d > 8))) return;
        if (!best || (right && !best.right) || (right === best.right && d < best.d)) best = { i, f, d, y, way, turned, right };
      });
      return best;
    }

    /** Where the horse will cross the line of a fence if it goes on turning as it is: { d, y }, or null. */
    function crossing(f, most) {
      let { x, z, heading } = horse.at;
      const k = horse.speed > 0.5 ? clamp(horse.turn / horse.speed, -0.2, 0.2) : 0;
      let [a0] = seen(f, x, z);
      for (let d = 0.3; d <= most; d += 0.3) {
        heading += k * 0.3;
        x += Math.cos(heading) * 0.3;
        z -= Math.sin(heading) * 0.3;
        const [a, c] = seen(f, x, z);
        // as thick as a horse is long
        if (Math.abs(a) < 0.75 && Math.abs(a) < Math.abs(a0) && Math.abs(c) < HALF + 0.55) return { d, y: c };
        a0 = a;
      }
      return null;
    }

    /** Steer round a fence that is in the way, or stop in front of it. */
    function keepOff(aimed) {
      const { x, z, heading } = horse.at;
      const v = horse.speed;
      for (const f of fences) {
        const [a, c] = seen(f, x, z);
        const s = Math.sign(a) || 1;
        const [c0, s0] = [Math.cos(f.turn), Math.sin(f.turn)];
        if (Math.abs(a) < 0.62 && Math.abs(c) < HALF + 0.35) {
          // never through it
          const push = (0.62 - Math.abs(a)) * s;
          horse.at.x += c0 * push;
          horse.at.z -= s0 * push;
        }
        if (f === aimed || Math.hypot(a, c) > 12) continue;
        const hit = crossing(f, 1.3 + v * 0.45 + v * v * 0.11);
        if (!hit) continue;
        const [fx, fz] = forward(heading);
        const square = Math.abs(fx * c0 - fz * s0); // how squarely it is heading for the poles
        const out = Math.sign(hit.y) || 1;
        const room = HALF + 0.6 - Math.abs(hit.y);
        const left = -s * out; // turning left takes it to that end
        if (v > 1 && (square < 0.6 || room < 0.28 * hit.d)) {
          horse.ask.turn = left * Math.min(1.7, v * 0.3 + 0.2);
          horse.ask.speed = Math.min(horse.ask.speed, Math.max(2.2, v - 0.6));
        } else {
          horse.ask.speed = Math.min(horse.ask.speed, Math.sqrt(Math.max(0, 2 * horse.brake * 0.8 * (hit.d - 0.7))));
          if (horse.ask.speed < 0.5) {
            horse.ask.speed = 0;
            horse.ask.turn = rider.steer * 0.9;
            if (rider.gait) rider.ask(0);
            if (v < 0.3 && stuck <= 0 && !free) turnRound();
          }
        }
      }
    }

    /** What the marks on the sand need: how many strides away the take-off is, and what is over. */
    function count(to) {
      const spread = TYPES[to.f.type].spread(to.f.h);
      const plan = horse.plan({ height: to.f.h, spread });
      const strides = (to.d - plan.off) / plan.stride;
      const part = 1 - horse.stride().phase; // the take-off comes as the outside hind lands
      const n = Math.max(0, Math.round(strides - part));
      const cantering = horse.gait === 'canter' || horse.gait === 'gallop';
      const over = cantering ? (strides - part - n) * 2 : 0; // under 0 it will get too close, over 0 take off too far away
      return { ...to, off: plan.off, stride: plan.stride, spread, strides, n: n + part, over, cantering, ok: Math.abs(over) < fits(schooling) };
    }

    me.before = (dt) => {
      me.news = [];
      if (me.locked) me.sight = null;
      if (horse.doing === 'jump' || horse.doing === 'refuse') return;
      if (me.locked) {
        // the last strides are ridden straight at it
        const { f, way } = me.locked;
        const [a, c] = seen(f, horse.at.x, horse.at.z);
        const d = Math.max(0.8, -a * way);
        const facing = near(horse.at.heading - f.turn - (way < 0 ? Math.PI : 0));
        const aim = clamp(c + way * Math.sin(facing) * d, -1.05, 1.05);
        const want = near(Math.atan2((aim - c) * way, d) - facing);
        horse.ask.turn = clamp(want * 2.4, -0.7, 0.7);
        return;
      }
      const v = horse.speed;
      me.sight = null;
      const ready = v > 2.5 && rider.gait >= 2;
      const to = ready ? look(17) : null;
      if (to) {
        me.sight = count(to);
        const { over, strides, cantering, spread } = me.sight;
        if (strides < (cantering ? 1.45 : 0.9)) {
          const luck = rnd() * 2 - 1;
          const luck2 = rnd() * 2 - 1;
          const out = meet(who, to.f, { misfit: cantering ? over : 0.1, v: cantering ? v : v + 1.2, angle: to.turned, aside: to.y, tired: me.tired, luck, luck2 });
          me.locked = { ...to, out };
          if (out.kind === 'refuse') {
            horse.refuse({ distance: to.d - spread / 2 });
            rider.ask(0);
          } else {
            // a bad stride is seen as well as marked: it leaves the ground a little early or late
            const miss = clamp(over, -1, 1) * clamp(out.trouble) * 0.35;
            horse.jump({ height: Math.max(0.3, to.f.h - (out.kind === 'knock' ? 0.1 : 0)), spread, distance: Math.max(1, to.d - miss) });
          }
          return;
        }
      } else if (!free && ready && !me.line.lost && Math.abs(me.line.off) < 1.8) {
        // still on the bend towards it: count the strides along the line
        const d = me.toNext();
        if (fences[me.next] && d > 3 && d < 24) me.sight = { ...count({ i: me.next, f: fences[me.next], d, y: 0, way: 1, turned: 0, right: true }), bend: true };
      }
      keepOff(me.sight && !(me.sight.bend && me.sight.d < 8) ? me.sight.f : null);
    };

    me.after = (dt) => {
      const v = horse.speed;
      keepLine(dt);
      stuck -= dt;
      if (me.running && !me.done) me.time += dt;
      ran += v > 4 ? v * dt : v * dt * 0.25;
      me.tired = clamp((ran - 180 - 260 * fitness) / 420);
      since += dt;
      if (since > 0.12) {
        since = 0;
        me.trail.push([horse.at.x, horse.at.z, horse.gait]);
      }
      const L = me.locked;
      if (L) {
        const { i, f, way, out } = L;
        const right = free || (i === me.next && way > 0);
        for (const e of horse.events) {
          if (e.type === 'take-off' && right && i === 0 && !free) me.running = true;
          if (e.type === 'take-off') L.up = true;
        }
        const [a] = seen(f, horse.at.x, horse.at.z);
        if (L.up && !L.over && a * way > -0.15) {
          L.over = true;
          const news = { ...out, fence: i, type: f.type, h: f.h, way, note: WHY[out.why] };
          if (out.kind === 'knock' && right) me.faults += 4;
          if (!right) {
            news.wrong = true;
            me.faults += 4;
            news.note = i === me.next ? 'Jumped the wrong way' : 'Not that one';
          }
          said(news);
          if (right) me.marks.push({ fence: i, kind: out.kind, note: news.note, stops: stops[i] });
          if (right) me.next = free ? i : i + 1;
        }
        if (horse.events.some((e) => e.type === 'land') || (L.up && horse.doing === 'go')) {
          me.locked = null;
          if (!free && me.next >= fences.length) {
            me.done = true;
            said({ kind: 'done' });
          }
        }
        if (horse.events.some((e) => e.type === 'stop')) {
          me.locked = null;
          rider.ask(0);
          const mine = i === me.next || free;
          if (mine) {
            me.faults += 4;
            stops[i]++;
          }
          const waved = mine && !free && stops[i] >= 3;
          said({ kind: 'refuse', fence: i, note: WHY[out.why], waved });
          if (waved) {
            // nobody is sent out of the ring: after three goes she is waved on to the next
            me.marks.push({ fence: i, kind: 'refuse', note: 'Waved on', stops: stops[i] });
            me.next = i + 1;
            if (me.next >= fences.length) {
              me.done = true;
              said({ kind: 'done' });
            }
          }
          // she turns it round, and comes again
          if (!me.done && !free) turnRound();
        }
        // called off: it lost its canter, or was turned away
        if (!L.up && !L.over && horse.doing === 'halt') me.locked = null;
        if (me.locked && (L.age = (L.age || 0) + dt) > 6) me.locked = null;
      }
      if (!free && !me.done && me.time > course.allowed * 2.6 && horse.doing === 'go' && !me.locked) {
        // long enough: the bell rings, and what is left counts as down
        while (me.next < fences.length) {
          me.marks.push({ fence: me.next, kind: 'missed', note: 'Out of time', stops: stops[me.next] });
          me.faults += 4;
          me.next++;
        }
        me.done = true;
        said({ kind: 'bell' });
      }
    };
    /** Out of 100, for the yard and the sheet. */
    me.score = () => Math.max(20, Math.round(100 - me.faults * 1.9 - me.timeFaults * 1.5));
    return me;
  }

  Object.assign(H, { FENCES: TYPES, POLE, HALF_FENCE: HALF, LEVELS, COURSES, ways, route, makeCourse, finishCourse, follow, jumper, meet, scope, seen, DOUBLE, WHY });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
