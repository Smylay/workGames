// Hock and Hoof: courses the player lays out. No page code, so it also runs in Node. Needs course.js first.
//
//   const d = HockAndHoof.Design.fresh();             // { name, items: [{ x, z, q, type, h, double }] }
//   HockAndHoof.Design.place(d, i, { x, z, q, h });   // move, turn or change one, kept to the grid and in the ring
//   const course = HockAndHoof.Design.build(d);       // as makeCourse gives it, with .wrong: [{ item, why }]; empty: it can be ridden
//   HockAndHoof.Design.add(d);                        // one more where there is room for it
//   HockAndHoof.Design.code(d), .read(text)           // to send to somebody, and back again; null if it is no such code
//
// An item is one fence, or two in a line with one stride between them (double). q: its heading in steps of 15 degrees.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const { RING, FENCES, DOUBLE, HALF_FENCE: HALF, LEVELS } = H;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const TYPES = Object.keys(FENCES);
  const STEPS = 24;
  const [LEAST, MOST] = [3, 10]; // items on a course
  const [FAR, WIDE] = [28, 13]; // how far out the middle of a fence can be
  const [LOW, HIGH, STEP] = [0.5, 1.3, 0.05];
  const half = (v) => Math.round(v * 2) / 2;
  const turnOf = (q) => H.near((q * Math.PI * 2) / STEPS);
  const tall = (type, h) => +clamp(Math.round(h / STEP) * STEP, LOW, FENCES[type].most).toFixed(2);

  /** Every fence of it, in the order they are jumped. item: which one it belongs to. */
  function fences(d) {
    const out = [];
    d.items.forEach((it, item) => {
      const turn = turnOf(it.q);
      const f = { x: it.x, z: it.z, turn, type: it.type, h: it.h, look: item % 4, item };
      out.push(f);
      if (!it.double) return;
      f.double = true;
      // the second part is an oxer unless the first is one
      const type = it.type === 'oxer' ? 'upright' : 'oxer';
      out.push({ x: +(it.x + Math.cos(turn) * DOUBLE).toFixed(2), z: +(it.z - Math.sin(turn) * DOUBLE).toFixed(2), turn, type, h: tall(type, it.h), look: item % 4, item });
    });
    return out;
  }
  /** Change an item, keeping it to the grid and the whole of it inside the ring. */
  function place(d, i, to) {
    const it = Object.assign(d.items[i], to);
    it.q = ((Math.round(it.q) % STEPS) + STEPS) % STEPS;
    if (!FENCES[it.type]) it.type = 'upright';
    it.h = tall(it.type, it.h);
    it.double = !!it.double;
    const [c, s] = [Math.cos(turnOf(it.q)), -Math.sin(turnOf(it.q))];
    // what sticks out: its stands, and the second part of a double
    const [bx, bz] = [Math.abs(s) * HALF, Math.abs(c) * HALF];
    const [dx, dz] = it.double ? [c * DOUBLE, s * DOUBLE] : [0, 0];
    const fit = (v, edge, by, more) => {
      const [a, b] = [-edge + by + Math.max(0, -more), edge - by - Math.max(0, more)];
      return a > b ? half((a + b) / 2) : clamp(half(v), Math.ceil(a * 2) / 2, Math.floor(b * 2) / 2);
    };
    // + 0: never minus nought
    it.x = clamp(fit(it.x, RING.long - 0.7, bx, dx), -FAR, FAR) + 0;
    it.z = clamp(fit(it.z, RING.wide - 0.7, bz, dz), -WIDE, WIDE) + 0;
    return it;
  }
  const levelOf = (list) => {
    const top = Math.max(0, ...list.map((f) => f.h));
    return +Object.keys(LEVELS).find((l) => top <= LEVELS[l].to + 0.001) || 4;
  };
  const STARTS = [{ x: -21, z: RING.wide - 1.8, h: 0 }, { x: -21, z: 1.8 - RING.wide, h: 0 }, { x: 21, z: RING.wide - 1.8, h: Math.PI }, { x: 21, z: 1.8 - RING.wide, h: Math.PI }];
  const EDGE = 1.65;
  const OWN = 7; // the tightest bend, whatever its height: what the biggest courses ask for
  const within = (f, d) => Math.abs(f.x + Math.cos(f.turn) * d) <= RING.long - EDGE && Math.abs(f.z - Math.sin(f.turn) * d) <= RING.wide - EDGE;

  const noting = (wrong) => (f, why) => wrong.some((w) => w.item === f.item) || wrong.push({ item: f.item, why });
  /** What is wrong with where the fences stand, whatever the way round them. */
  function stands(list) {
    const wrong = [];
    const say = noting(wrong);
    list.forEach((f, i) => {
      if (!(i && list[i - 1].double) && !within(f, -6.8)) say(f, 'It is too near the rail to come at it');
      else if (!f.double && !within(f, 5.7)) say(f, 'It is too near the rail to land after it');
      // straight before it and after it there must be nothing
      list.forEach((o, j) => {
        if (o.item === f.item) return;
        for (let d = i && list[i - 1].double ? 0 : -6.8; d <= (f.double ? 0 : 4.2); d += 0.6) {
          const [a, c] = H.seen(o, f.x + Math.cos(f.turn) * d, f.z - Math.sin(f.turn) * d);
          if (Math.hypot(a, Math.max(0, Math.abs(c) - HALF)) < 1.25) return void say(f, `Number ${j + 1} stands in the way ${d < 0 ? 'to it' : 'after it'}`);
        }
      });
      list.slice(0, i).forEach((o) => {
        if (o.item === f.item) return;
        // the stands of two fences must not touch, nor one stand where the other is jumped
        const ends = (e) => [-1, 0, 1].map((s) => [e.x + Math.sin(e.turn) * s * HALF, e.z + Math.cos(e.turn) * s * HALF]);
        const gap = Math.min(...ends(f).flatMap(([x, z]) => ends(o).map(([p, q]) => Math.hypot(p - x, q - z))));
        if (gap < 1.2 || Math.hypot(o.x - f.x, o.z - f.z) < 3.4) say(f, `It stands in number ${list.indexOf(o) + 1}`);
      });
    });
    return wrong;
  }

  /** The course as it is ridden. quick: only the plain ways between fences, which is enough while one is being moved. */
  function build(d, quick = false) {
    const list = fences(d);
    const level = levelOf(list);
    const wrong = stands(list);
    const say = noting(wrong);
    // the start with the shortest way to the first fence that leaves nothing in the way
    let best = null;
    if (list.length) for (const start of STARTS) {
      const r = H.route(list, start, { R: OWN });
      const cost = r.bad.length * 500 + r.at[0];
      if (!best || cost < best.cost) best = { cost, start };
    }
    const course = H.finishCourse({ name: d.name, level, seed: 0, own: true, R: OWN, detour: !quick, fences: list, start: (best || { start: STARTS[0] }).start });
    for (const b of course.bad) {
      const f = list[b.fence];
      const last = list[b.fence - 1];
      const line = last && Math.abs(H.near(last.turn - f.turn)) < 0.3 && Math.hypot(last.x - f.x, last.z - f.z) < 14;
      say(f, line ? 'It is too close behind the one before. Leave 12 metres, or make one double of them' : b.why === 'No room to turn to it' ? 'There is no room to turn to it from the one before' : 'Another fence is in the way to it');
    }
    course.wrong = wrong;
    course.few = Math.max(0, LEAST - d.items.length);
    course.ready = !wrong.length && !course.few;
    return course;
  }

  /** One more fence where it can be ridden to: after the last, or between two others. Its number, or -1 if no place was found. */
  function add(d, seed = 1) {
    if (d.items.length >= MOST) return -1;
    const rnd = H.dice(seed * 17 + d.items.length);
    const was = build(d);
    const like = d.items.length ? d.items.reduce((s, it) => s + it.h, 0) / d.items.length : 0.7;
    let slow = 16; // times it may look for a loop round to it, which takes a while
    for (let i = 0; i < 420; i++) {
      const n = i < 40 || d.items.length < 2 || rnd() < 0.3 ? d.items.length : 1 + Math.floor(rnd() * (d.items.length - 1));
      const loop = i >= 60;
      if (loop && slow <= 0) break;
      const q = rnd() < 0.55 ? (rnd() < 0.5 ? 0 : 12) : Math.floor(rnd() * STEPS);
      d.items.splice(n, 0, { x: (rnd() - 0.5) * 42, z: (rnd() - 0.5) * 21, q, type: TYPES[1 + Math.floor(rnd() * 5)], h: like, double: false });
      const it = place(d, n, {});
      const last = d.items[n - 1];
      const off = last ? Math.hypot(it.x - last.x, it.z - last.z) : 20;
      const list = off > 9 && off < 30 && fences(d);
      if (list && stands(list).length <= was.wrong.length) {
        const first = list.findIndex((f) => f.item === n);
        const r = H.route(list, was.start, { R: OWN, detour: loop && slow-- > 0, from: first, upto: first + 1 });
        const near = r.at[first] - (r.at[first - 1] || 0) < 60;
        if (near && !r.bad.some((b) => b.fence === first || b.fence === first + 1) && build(d).wrong.length <= was.wrong.length) return n;
      }
      d.items.splice(n, 1);
    }
    return -1;
  }

  // Where a new course begins: four fences that are easy to ride and easy to add to.
  const fresh = (name = 'My course') => ({
    name,
    items: [
      { x: 13, z: 4, q: 0, type: 'cross', h: 0.6, double: false }, { x: -12.5, z: 7.5, q: 14, type: 'upright', h: 0.7, double: false },
      { x: -7, z: -10.5, q: 0, type: 'planks', h: 0.7, double: false }, { x: 12.5, z: -4, q: 21, type: 'oxer', h: 0.7, double: false },
    ],
  });
  /** A made-up course as one to change: 'Surprise me'. */
  function surprise(level, seed, name) {
    for (let k = 0; k < 40; k++) {
      const made = H.makeCourse({ level, seed: seed + k, fences: 5 + (level > 2 ? 2 : level > 1 ? 1 : 0) });
      const d = { name, items: [] };
      made.fences.forEach((f, i) => {
        if (i && made.fences[i - 1].double) return;
        place(d, d.items.push({ x: f.x, z: f.z, q: Math.round((f.turn / (Math.PI * 2)) * STEPS), type: f.type, h: f.h, double: !!f.double }) - 1, {});
      });
      if (build(d, true).ready) return d;
    }
    return fresh(name);
  }

  // ================================================================ codes
  const MARK = 'HH1';
  const SIZE = [FAR * 4 + 1, WIDE * 4 + 1, STEPS, 8, 17, 2];
  const sum = (s) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1296, 7).toString(36).padStart(2, '0').toUpperCase();
  /** The whole course but its name, as letters and digits. */
  function code(d) {
    const parts = d.items.map((it) => {
      const n = [(it.x + FAR) * 2, (it.z + WIDE) * 2, it.q, TYPES.indexOf(it.type), Math.round((it.h - LOW) / STEP), +it.double].reduce((a, v, i) => a * SIZE[i] + Math.round(v), 0);
      return n.toString(36).padStart(5, '0').toUpperCase();
    });
    const body = parts.join('');
    return `${MARK}-${parts.join('-')}-${sum(body)}`;
  }
  function read(text, name = 'My course') {
    const s = String(text).toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (!s.startsWith(MARK)) return null;
    const body = s.slice(MARK.length, -2);
    if (!body.length || body.length % 5 || body.length / 5 > MOST || sum(body) !== s.slice(-2)) return null;
    const d = { name, items: [] };
    for (let i = 0; i < body.length; i += 5) {
      let n = parseInt(body.slice(i, i + 5), 36);
      const v = [...SIZE].reverse().map((k) => {
        const r = n % k;
        n = Math.floor(n / k);
        return r;
      }).reverse();
      if (n || !TYPES[v[3]]) return null;
      place(d, d.items.push({ x: v[0] / 2 - FAR, z: v[1] / 2 - WIDE, q: v[2], type: TYPES[v[3]], h: LOW + v[4] * STEP, double: !!v[5] }) - 1, {});
    }
    return d;
  }
  /** A saved one that is still a course, whatever happened to it. */
  const tidy = (d) => {
    if (!d || !Array.isArray(d.items)) return null;
    d.items = d.items.filter((it) => it && [it.x, it.z, it.q, it.h].every(Number.isFinite)).slice(0, MOST);
    d.items.forEach((_, i) => place(d, i, {}));
    d.name = String(d.name || 'My course').slice(0, 24);
    return d;
  };

  H.Design = { TYPES, STEPS, LEAST, MOST, LOW, HIGH, STEP, fresh, surprise, fences, place, build, add, code, read, tidy, turnOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
