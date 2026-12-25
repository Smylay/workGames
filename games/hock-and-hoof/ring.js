// Hock and Hoof: the ring. Its letters, the figures that can be ridden, a schooling test made of them, and the
// marks for how true they were. No page code, so it also runs in Node.
//
// The ring lies on x and z in metres, X in the middle. A is at the end where x is lowest, C at the other.
// Headings are the horse kit's: 0 faces +x and turning left adds to it, so forward is (cos h, -sin h).
//
//   const test = HockAndHoof.makeTest({ grade: 1, seed: 7 });
//   test.path.at(s)        { x, z, h, k }: where the line is after s metres, which way it goes, how it bends
//   test.paceAt(s)         { gait, stride }: how it should be ridden there
//   const judge = HockAndHoof.judge(test);
//   judge.step(dt, { x, z, heading, gait, speed, pace })   then read judge.s, .off, .news, .done, .marks
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const near = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

  /** Half the ring's length and width, how far the track runs inside the fence, and how round its corners are. */
  const RING = { long: 30, wide: 15, inset: 1.5, corner: 8 };
  const A = RING.long - RING.inset; // half the length of the track
  const B = RING.wide - RING.inset;
  const FLAT = A - RING.corner; // a long side is straight for this far each way from its middle
  const GATE = 18; // figures begin this far before the middle of a long side, at K, F, H or M
  const LETTERS = {
    A: [-RING.long, 0], K: [-GATE, -RING.wide], E: [0, -RING.wide], H: [GATE, -RING.wide],
    C: [RING.long, 0], M: [GATE, RING.wide], B: [0, RING.wide], F: [-GATE, RING.wide],
  };
  const letterAt = (x, z) => Object.keys(LETTERS).sort((p, q) => Math.hypot(LETTERS[p][0] - x, LETTERS[p][1] - z) - Math.hypot(LETTERS[q][0] - x, LETTERS[q][1] - z))[0];

  const GAITS = ['halt', 'walk', 'trot', 'canter', 'gallop'];
  /** Metres a second, as an ordinary horse goes. A stride can be steadied (-1) or lengthened (1). */
  const SPEED = { halt: 0, walk: 1.65, trot: 3.4, canter: 5.6, gallop: 9.4 };
  const STRIDE = { '-1': 0.8, 0: 1, 1: 1.27 };
  const speedOf = (gait, stride = 0, pace = 1) => SPEED[gait] * STRIDE[stride] * pace;

  function dice(seed) {
    let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
    for (let i = 0; i < 3; i++) s = (s * 16807) % 2147483647;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  }

  // ================================================================ a line made of straights and bends
  function line(x, z, h) {
    const bits = [];
    let len = 0;
    const along = (b, d) => {
      const h1 = b.h + b.k * d;
      if (Math.abs(b.k) < 1e-6) return { x: b.x + Math.cos(b.h) * d, z: b.z - Math.sin(b.h) * d, h: h1, k: 0 };
      return { x: b.x + (Math.sin(h1) - Math.sin(b.h)) / b.k, z: b.z + (Math.cos(h1) - Math.cos(b.h)) / b.k, h: h1, k: b.k };
    };
    const me = {
      end: { x, z, h, k: 0 },
      get length() {
        return len;
      },
      add(d, k = 0) {
        if (d < 1e-6) return;
        const b = { x: me.end.x, z: me.end.z, h: me.end.h, k, s: len, d };
        bits.push(b);
        len += d;
        me.end = along(b, d);
      },
      at(s) {
        s = clamp(s, 0, len);
        let lo = 0;
        let hi = bits.length - 1;
        while (lo < hi) {
          const m = (lo + hi + 1) >> 1;
          if (bits[m].s <= s) lo = m;
          else hi = m - 1;
        }
        return along(bits[lo], s - bits[lo].s);
      },
    };
    return me;
  }

  // ================================================================ the figures
  // Each starts on the track at the first letter of a long side and ends at the first letter of the next one, so any
  // can follow any other. u: metres past the middle of the side it starts on. b.turn's degrees are towards the inside.
  /** An S to a line `over` metres to the inside and `on` metres further along, with bends of radius r. */
  const slant = (b, on, over, r) => {
    const side = Math.sign(over);
    const v = Math.abs(over);
    let [lo, hi] = [0, Math.PI / 2];
    const rest = (t) => (on - 2 * r * Math.sin(t)) / Math.cos(t);
    for (let i = 0; i < 40; i++) {
      const t = (lo + hi) / 2;
      if (2 * r * (1 - Math.cos(t)) + rest(t) * Math.sin(t) > v) hi = t;
      else lo = t;
    }
    const deg = (lo * 180) / Math.PI;
    b.turn(side * deg, r);
    b.on(rest(lo));
    b.turn(-side * deg, r);
  };
  /** On round the end of the ring to the next long side, from u. */
  const round = (b, u) => {
    b.on(FLAT - u);
    b.turn(90, RING.corner);
    b.on(B - RING.corner);
    b.note('end');
    b.on(B - RING.corner);
    b.turn(90, RING.corner);
    b.on(FLAT - GATE);
  };
  const FIGURES = {
    large: {
      name: () => 'Large round the ring',
      ride(b) {
        b.on(GATE);
        b.note('middle');
        b.on(GATE);
        b.note('last');
        round(b, GATE);
      },
    },
    circle20: {
      name: (p) => `20 metre circle at ${p.middle}`,
      ride(b) {
        b.on(GATE);
        b.turn(360, 10);
        round(b, 0);
      },
    },
    circle12: {
      name: (p) => `12 metre circle at ${p.middle}`,
      ride(b) {
        b.on(GATE);
        b.turn(360, 6);
        round(b, 0);
      },
    },
    diagonal: {
      name: (p) => `Across the ring, ${p.first} to ${p.over}`,
      ride(b) {
        b.note('from');
        slant(b, GATE * 2, B * 2, 9);
        b.note('to');
        b.flip();
        round(b, GATE);
      },
    },
    loop: {
      name: (p) => `Shallow loop, ${p.first} to ${p.last}`,
      ride(b) {
        const [half, deep] = [GATE, 7];
        const t = 2 * Math.atan(deep / half);
        const r = (half * 2) / (4 * Math.sin(t));
        const deg = (t * 180) / Math.PI;
        b.turn(deg, r);
        b.turn(-2 * deg, r);
        b.turn(deg, r);
        round(b, GATE);
      },
    },
    serpentine: {
      name: () => 'Serpentine across the ring',
      ride(b) {
        const r = GATE / 2;
        b.turn(90, r);
        b.on(B * 2 - 2 * r);
        b.turn(-180, r);
        b.on(B * 2 - 2 * r);
        b.turn(90, r);
        round(b, GATE);
      },
    },
    back: {
      name: (p) => `Half circle at ${p.last}, and back to the track`,
      ride(b) {
        b.on(GATE + 9);
        b.turn(180, 6);
        // now facing the other way with the track still on the inside, so a slant towards it is a turn that way
        slant(b, 9 + 14, 12, 9);
        b.flip();
        round(b, 14);
      },
    },
    eight: {
      name: (p) => `Figure of eight at ${p.middle}`,
      ride(b) {
        const r = B / 2;
        b.on(GATE);
        b.turn(180, r);
        b.turn(-360, r);
        b.turn(180, r);
        round(b, 0);
      },
    },
    finish: {
      name: () => 'Up the centre line',
      ride(b) {
        b.on(GATE + FLAT);
        b.turn(90, RING.corner);
        b.turn(90, B - RING.corner);
        b.on(A - (B - RING.corner));
        b.note('X');
        b.on(8);
      },
    },
  };

  // ================================================================ tests
  // What each grade may ask for: [figure, gait, stride, how the figure is worded with that stride].
  const GRADES = {
    1: {
      name: 'First steps', line: 'Walk and trot. Big, easy shapes.', good: 0.25, bad: 2.4, late: 0.8,
      plan: [['trot'], ['trot', 'walkpart'], ['trot']],
      may: [['circle20', 'trot'], ['diagonal', 'trot'], ['loop', 'trot'], ['back', 'trot'], ['serpentine', 'trot']],
    },
    2: {
      name: 'Working', line: 'Canter, tighter turns and longer strides.', good: 0.2, bad: 2, late: 1,
      plan: [['trot'], ['canter'], ['canter'], ['trot']],
      may: [['circle20', 'canter'], ['large', 'canter', 1], ['large', 'canter'], ['loop', 'canter'], ['serpentine', 'trot'], ['diagonal', 'trot', 1], ['circle12', 'trot'], ['eight', 'trot'], ['back', 'trot']],
    },
    3: {
      name: 'Advanced', line: 'Everything, with steady and long canter.', good: 0.15, bad: 1.7, late: 1.25,
      plan: [['trot'], ['canter'], ['canter'], ['trot', 'walkpart'], ['canter']],
      may: [['circle12', 'canter', -1], ['large', 'canter', 1], ['loop', 'canter'], ['serpentine', 'canter', -1], ['diagonal', 'canter'], ['back', 'canter', -1], ['diagonal', 'trot', 1], ['eight', 'trot'], ['circle12', 'trot', -1], ['circle20', 'canter']],
    },
  };
  const WORD = { walk: 'walk', trot: 'trot', canter: 'canter', gallop: 'gallop' };
  const HOW = { '-1': 'steady', 0: '', 1: 'long' };
  const Cap = (t) => t[0].toUpperCase() + t.slice(1);
  const wayOf = (gait, stride) => `${HOW[stride || 0]} ${WORD[gait]}`.trim();

  /** Put a list of [figure, gait, stride, 'walkpart'?] (or 'walkbit', 'trotbit': along one side) together into one line, with its changes of pace. */
  function build(list, { rein = 1, end = 'trot' } = {}) {
    // standing at the first letter of a long side, facing along it with the inside of the ring on the rein's side
    const x0 = -GATE;
    const z0 = rein > 0 ? B : -B;
    const lead = 6; // walked before the first letter, and not marked
    const path = line(x0 - lead, z0, 0);
    let side = rein;
    const figures = [];
    const changes = [];
    const pace = [];
    const setPace = (s, gait, stride = 0) => {
      const last = pace[pace.length - 1];
      if (!last || last.gait !== gait || last.stride !== stride) pace.push({ s, gait, stride });
    };
    const gaitNow = () => pace[pace.length - 1].gait;
    const change = (s, gait, stride = 0) => {
      const p = path.at(s);
      const was = gaitNow();
      setPace(s, gait, stride);
      if (was !== gait) {
        const letter = letterAt(p.x, p.z);
        changes.push({ kind: 'change', s, from: was, to: gait, letter, name: `${Cap(WORD[gait])} at ${letter}` });
      }
    };
    setPace(0, 'walk');
    path.add(lead);
    for (const [figure, gait, stride = 0, extra] of list.concat([['finish', end]])) {
      const from = path.length;
      const at = {};
      const b = {
        on: (d) => path.add(d),
        turn: (deg, r) => path.add((Math.abs(deg) * Math.PI * r) / 180, (Math.sign(deg) * side) / r),
        flip: () => (side = -side),
        note: (what) => (at[what] = path.length),
      };
      const start = path.at(from);
      const [mx, lx] = [start.x + Math.cos(start.h) * GATE, start.x + Math.cos(start.h) * GATE * 2];
      const places = { first: letterAt(start.x, start.z), middle: letterAt(mx, start.z), last: letterAt(lx, start.z), over: letterAt(lx, -start.z) };
      FIGURES[figure].ride(b);
      const to = at.X !== undefined ? at.X : path.length;
      change(from, gait, figure === 'diagonal' || figure === 'large' ? 0 : stride);
      if (stride && figure === 'diagonal') {
        setPace(at.from + 5, gait, stride);
        setPace(at.to - 4, gait, 0);
      } else if (stride && figure === 'large') {
        setPace(from + 3, gait, stride);
        setPace(at.last - 8, gait, 0); // gathered again in time for the corner
      }
      const way = wayOf(gait, stride);
      figures.push({ kind: 'figure', figure, name: FIGURES[figure].name(places), way: Cap(way), from, to, gait, stride });
      if (extra === 'walkpart') {
        change(at.middle, 'walk');
        change(at.end, gait);
        figures[figures.length - 1].name = `Walk from ${places.middle} to ${letterAt(path.at(at.end).x * 2, 0)}`;
        figures[figures.length - 1].way = `${Cap(WORD[gait])}, walk, ${WORD[gait]}`;
      }
      if (extra === 'walkbit' || extra === 'trotbit') {
        const to2 = extra.slice(0, 4);
        change(at.middle, to2);
        change(at.last, gait);
        figures[figures.length - 1].name = `${Cap(to2)} from ${places.middle} to ${places.last}`;
        figures[figures.length - 1].way = `${Cap(WORD[gait])}, ${to2}, ${WORD[gait]}`;
      }
      if (at.X !== undefined) setPace(at.X, 'halt'), changes.push({ kind: 'halt', s: at.X, from: gait, to: 'halt', letter: 'X', name: 'Halt at X' });
    }
    changes.sort((p, q) => p.s - q.s);
    // samples, for finding the nearest place on the line
    const STEP = 0.25;
    const dots = [];
    for (let s = 0; s <= path.length; s += STEP) dots.push(path.at(s));
    const halt = changes[changes.length - 1].s;
    return {
      path, figures, changes, pace, dots, STEP, halt, start: path.at(0),
      paceAt(s) {
        let i = pace.length - 1;
        while (i > 0 && pace[i].s > s) i--;
        return pace[i];
      },
    };
  }

  /** A test: figures picked by the dice, none twice, and never the same as the last one if you say what that was. */
  function makeTest({ grade = 1, seed = 1, not = '' } = {}) {
    const G = GRADES[grade];
    for (let go = 0; ; go++) {
      const rnd = dice(seed + go * 977);
      const left = G.may.slice();
      const list = G.plan.map(([gait, extra]) => {
        if (extra) return ['large', gait, 0, extra];
        const fits = left.filter((f) => f[1] === gait);
        const f = fits[Math.floor(rnd() * fits.length)];
        for (let i = left.length - 1; i >= 0; i--) if (left[i][0] === f[0]) left.splice(i, 1);
        return [f[0], f[1], f[2] || 0];
      });
      const key = list.map((f) => f.join('-')).join('/');
      if (key === not && go < 20) continue;
      const test = build(list, { rein: rnd() < 0.5 ? 1 : -1 });
      return Object.assign(test, { grade, seed, key, good: G.good, bad: G.bad, late: G.late });
    }
  }

  // ================================================================ marks
  const SAYS = [[9.5, 'Excellent'], [8.5, 'Very good'], [7.5, 'Good'], [6.5, 'Fairly good'], [5.5, 'Satisfactory'], [4.5, 'Sufficient'], [0, 'Needs work']];
  const sayMark = (m) => SAYS.find(([least]) => m >= least)[1];
  const half = (m) => clamp(Math.round(m * 2) / 2, 1, 10);

  function judge(test) {
    const { dots, STEP, figures, changes } = test;
    const tally = figures.map(() => ({ line: 0, pace: 0, paced: 0, wide: 0, bent: 0, away: 0, missed: 0, over: 0 }));
    const seen = changes.map(() => null); // how far from its letter each change of pace came
    const ORDER = GAITS;
    const me = {
      s: 0, // metres along the line
      off: 0, // metres to the left of it
      turned: 0, // how far the horse points away from it
      lost: false, // too far from the line to be marked
      marks: [], news: [], done: false, trail: [],
    };
    let gaitWas = 'halt';
    let next = 0; // the next change of pace to be marked
    let figure = 0;
    let stood = 0;
    let since = 0;

    const zone = 4; // metres either side of a change of pace where the pace is not marked
    const settle = (s) => test.pace.some((p) => p.s > 0 && Math.abs(p.s - s) < zone) || s > test.halt - 6;

    /** The nearest place on the line, a little ahead at most; further ahead once the horse has left it. */
    function find(x, z, heading) {
      const from = Math.max(0, Math.floor((me.s - 2) / STEP));
      const far = me.lost ? 70 : 4;
      const to = Math.min(dots.length - 1, Math.ceil((me.s + far) / STEP));
      let best = null;
      for (let i = from; i <= to; i++) {
        const p = dots[i];
        const d = Math.hypot(p.x - x, p.z - z);
        const turn = Math.abs(near(p.h - heading));
        const jump = i * STEP - me.s;
        if (jump > 4 && (d > 1.4 || turn > 0.7)) continue;
        const cost = d + (turn > 1.3 ? 6 : 0) + Math.max(0, jump) * 0.02;
        if (!best || cost < best.cost) best = { i, d, cost };
      }
      if (!best) return;
      const p = dots[best.i];
      // the last bit, between two dots
      const on = clamp((x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h), -STEP, STEP);
      const s = best.i * STEP + on;
      const q = test.path.at(s);
      me.off = -(x - q.x) * Math.sin(q.h) - (z - q.z) * Math.cos(q.h);
      me.turned = near(heading - q.h);
      me.k = q.k;
      const gone = s - me.s;
      if (gone > 0) {
        credit(me.s, s, best.d, q);
        me.s = s;
      }
      me.lost = best.d > 3.2 || (me.lost && best.d > 1.6);
    }

    let now = null;
    /** Mark the metres just ridden. Metres skipped by cutting across earn nothing. */
    function credit(from, to, away, q) {
      const cut = to - from > 4.2;
      const mid = (from + to) / 2;
      figures.forEach((f, i) => {
        const d = Math.min(to, f.to) - Math.max(from, f.from);
        if (d <= 0) return;
        const t = tally[i];
        t.over += d;
        if (cut) {
          t.missed += d;
          return;
        }
        t.line += d * (1 - clamp((away - test.good) / (test.bad - test.good)));
        t.away += d * away;
        if (Math.abs(q.k) > 0.03) {
          t.bent += d;
          t.wide -= d * me.off * Math.sign(q.k);
        }
        if (settle(mid)) return;
        t.paced += d;
        const want = test.paceAt(mid);
        const [a, b] = [ORDER.indexOf(want.gait), ORDER.indexOf(now.gait)];
        let q1 = a === b ? 1 : Math.abs(a - b) === 1 ? 0.2 : 0;
        if (q1 === 1) {
          const rate = now.speed / speedOf(want.gait, 0, now.pace);
          const aim = STRIDE[want.stride];
          // the working stride is easy to hold; a steady or a long one has to be asked for
          q1 = 1 - clamp((Math.abs(rate - aim) - 0.09) / 0.17) * 0.7;
        }
        t.pace += d * q1;
      });
    }

    function markFigure(i) {
      const f = figures[i];
      const t = tally[i];
      const long = f.to - f.from;
      const got = Math.max(t.over, long);
      const lineQ = t.line / got;
      const paceQ = t.paced ? t.pace / t.paced : 1;
      const mark = half(10 * (0.62 * lineQ + 0.38 * paceQ * (1 - t.missed / got)));
      const wide = t.bent ? t.wide / t.bent : 0;
      let note = sayMark(mark);
      if (t.missed / got > 0.12) note = 'Left the line';
      else if (paceQ < 0.62) note = f.stride ? `Not enough ${HOW[f.stride]} ${WORD[f.gait]}` : 'Wrong pace for part of it';
      else if (lineQ > 0.93 && paceQ > 0.93) note = 'True all the way';
      else if (mark < 8.5 && wide > 0.35) note = 'Bends a little wide';
      else if (mark < 8.5 && wide < -0.35) note = 'Bends cut in';
      else if (lineQ < 0.75) note = 'Wandered off the line';
      put({ kind: 'figure', name: f.name, mark, note, weight: 2, from: f.from, to: f.to });
    }
    function markChange(i, late) {
      const c = changes[i];
      const miss = late === null ? 99 : Math.abs(late);
      const mark = late === null ? 1 : half(10 - Math.max(0, miss - 0.8) * test.late);
      const metres = miss.toFixed(1);
      const note = late === null ? 'Not ridden' : miss <= 0.8 ? 'Right on the letter' : `${metres} m ${late > 0 ? 'late' : 'early'}`;
      put({ kind: 'change', name: c.name, mark, note, weight: 1, s: c.s });
    }
    function put(m) {
      me.marks.push(m);
      me.news.push(m);
    }
    function finish() {
      if (me.done) return;
      while (figure < figures.length) markFigure(figure++);
      me.done = true;
      const sum = me.marks.reduce((a, m) => a + m.mark * m.weight, 0);
      const of = me.marks.reduce((a, m) => a + 10 * m.weight, 0);
      me.score = Math.round((1000 * sum) / of) / 10;
    }

    me.step = (dt, horse) => {
      me.news = [];
      if (me.done) return;
      now = { pace: 1, ...horse };
      find(horse.x, horse.z, horse.heading);
      since += dt;
      if (since > 0.12) {
        since = 0;
        me.trail.push([horse.x, horse.z, horse.gait]);
      }
      // changes of pace: when did the horse really change, and how far from the letter was that?
      if (horse.gait !== gaitWas) {
        for (let i = next; i < changes.length; i++) {
          const c = changes[i];
          const d = me.s - c.s;
          if (c.kind !== 'change' || c.to !== horse.gait || d < -12) continue;
          if (seen[i] === null || Math.abs(d) < Math.abs(seen[i])) seen[i] = d;
          break;
        }
        gaitWas = horse.gait;
      }
      while (next < changes.length && changes[next].kind === 'change') {
        const d = me.s - changes[next].s;
        if (d < 1 || (seen[next] === null && d < 14)) break;
        if (seen[next] !== null && d < Math.max(1, seen[next])) break;
        markChange(next, seen[next]);
        next++;
      }
      while (figure < figures.length - 1 && me.s >= figures[figure].to) markFigure(figure++);
      // the halt at X ends it
      const last = changes[changes.length - 1];
      stood = horse.gait === 'halt' ? stood + dt : 0;
      const from = me.s - last.s;
      if (from > -9 && (stood > 0.5 || from > 7.5)) {
        const X = test.path.at(last.s);
        const [dx, dz] = [horse.x - X.x, horse.z - X.z];
        const d = Math.hypot(dx, dz);
        const crooked = Math.abs((near(horse.heading - X.h) * 180) / Math.PI);
        const stopped = stood > 0.5;
        const mark = stopped ? half(10 - Math.max(0, d - 0.35) * 1.3 * test.late - Math.max(0, crooked - 4) * 0.12) : 1;
        const along = dx * Math.cos(X.h) - dz * Math.sin(X.h);
        const note = !stopped ? 'Went past' : mark >= 9.5 ? 'Square on X' : d <= 0.7 && crooked > 8 ? 'On X, but crooked' : `${d.toFixed(1)} m ${Math.abs(along) > d * 0.7 ? (along > 0 ? 'past it' : 'short') : 'to one side'}`;
        while (next < changes.length - 1) markChange(next, seen[next++]);
        while (figure < figures.length) markFigure(figure++);
        put({ kind: 'halt', name: last.name, mark, note, weight: 1, s: last.s });
        finish();
      }
    };
    return me;
  }

  Object.assign(H, { RING, LETTERS, GATE, GAITS, SPEED, STRIDE, GRADES, FIGURES, speedOf, wayOf, sayMark, letterAt, dice, line, build, makeTest, judge, near });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
