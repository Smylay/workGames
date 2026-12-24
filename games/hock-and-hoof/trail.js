// Hock and Hoof: riding out. The shape of the ground, the path over it, fallen logs, a stream to cross and things to spot.
// No page code, so it also runs in Node. Needs ring.js, ride.js and course.js first.
//
//   const trail = HockAndHoof.makeTrail('brook', seed);     // the same trail every time; the seed picks what is about today
//   trail.ground(x, z)                                      // the height of the ground, exactly as it is drawn
//   const out = HockAndHoof.outing(horse, rider, trail, me); // horse made with { ground: trail.ground }
//   rider.step(dt, …); out.before(dt); horse.step(dt); out.after(dt);
//   out.look()                                              // is there something to see? Returns it, or null
//
// A trail is a list of places the path runs through, and what lies along it by metres from the gate (s) and metres to the
// side (side: left is above 0). Add one to TRAILS and the rest follows. t-hock-and-hoof-trails.cjs checks that it can be ridden.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const near = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  // Everything there is to see, for the notebook. shy: it runs from a horse at more than a trot. far: seen from further off.
  const SIGHTS = {
    heron: { name: 'Heron', line: 'Fishing, on one leg', shy: true },
    deer: { name: 'Roe deer', line: 'Two, at the edge of the trees', shy: true },
    hare: { name: 'Hare', line: 'Sitting up to look at you', shy: true },
    fox: { name: 'Fox', line: 'On its way home', shy: true },
    sheep: { name: 'Sheep', line: 'Not at all interested' },
    scarecrow: { name: 'Scarecrow', line: 'Somebody has lent it a good hat' },
    hives: { name: 'Beehives', line: 'Best passed at a walk' },
    stone: { name: 'Standing stone', line: 'With a horse scratched into it' },
    swing: { name: 'Rope swing', line: 'Still in use' },
    owl: { name: 'Barn owl', line: 'Up early' },
    boat: { name: 'Rowing boat', line: 'A good way from any water' },
    mill: { name: 'Windmill', line: 'Its sails have gone', far: true },
    cairn: { name: 'Cairn', line: 'Everybody adds a stone' },
    kite: { name: 'Lost kite', line: 'Too high up to reach' },
  };

  const TRAILS = {
    brook: {
      name: 'Withy Brook', line: 'Through the wood, over the brook and home along the hill.', seed: 11,
      through: [[0, 0], [44, -5], [84, -22], [112, -56], [108, -98], [74, -122], [36, -108], [4, -112], [-32, -134], [-72, -116], [-88, -74], [-66, -36], [-34, -14]],
      hills: [[-80, -100, 46, 7], [40, 30, 50, 5], [130, -20, 40, 6], [20, -62, 26, 2.5]],
      stream: [[20, -190], [14, -150], [18, -110], [10, -84], [14, -60], [30, -46]],
      pond: [36, -44, 9],
      woods: [[104, -78, 34, 46], [70, -146, 26, 24], [60, -86, 20, 13], [-50, -152, 24, 16], [-112, -88, 22, 16]],
      logs: [[128, 0.45], [172, 0.6], [307, 0.5], [382, 0.65], [452, 0.55]],
      sights: [['sheep', 34, 17], ['scarecrow', 62, -14], ['deer', 108, -15], ['owl', 150, 8], ['fox', 190, 11], ['heron', 262, 13], ['swing', 240, -9], ['stone', 330, 11], ['hare', 352, -9], ['cairn', 402, -13], ['hives', 470, 12], ['mill', 425, -62]],
    },
  };

  const CELL = 1.6; // metres between the points of the ground
  const BED = 0.34; // how deep the stream is in the middle. Water lies at height 0
  const WIDE = 1.9; // how far the path's edge is from its middle
  const VERGE = 7.5; // how far from the path a horse may be ridden

  /** A closed line through places, with its length known: { length, at(s) } as the paths of ring.js have. */
  function loop(points) {
    const n = points.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]);
      const T = (p, q) => Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1])); // centripetal: no loops or cusps
      const [t1, t2, t3] = [T(a, b), T(a, b) + T(b, c), T(a, b) + T(b, c) + T(c, d)];
      for (let j = 0; j < 60; j++) {
        const t = t1 + ((t2 - t1) * j) / 60;
        const mix = (p, q, u, v) => [0, 1].map((k) => (p[k] * (v - t) + q[k] * (t - u)) / (v - u));
        const [A, B, C] = [mix(a, b, 0, t1), mix(b, c, t1, t2), mix(c, d, t2, t3)];
        raw.push(mix(mix(A, B, 0, t2), mix(B, C, t1, t3), t1, t2));
      }
    }
    raw.push(raw[0]);
    const STEP = 0.5;
    const pts = [raw[0]];
    let over = 0;
    for (let i = 1; i < raw.length; i++) {
      const [p, q] = [raw[i - 1], raw[i]];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      let t = STEP - over;
      for (; t <= d; t += STEP) pts.push([lerp(p[0], q[0], t / d), lerp(p[1], q[1], t / d)]);
      over = d - (t - STEP);
    }
    const m = pts.length;
    const length = (m - 1) * STEP;
    const h = pts.map((_, i) => {
      const [p, q] = [pts[Math.max(0, i - 2)], pts[Math.min(m - 1, i + 2)]];
      return Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
    });
    const at = (s) => {
      const u = clamp(s, 0, length) / STEP;
      const i = Math.min(m - 2, Math.floor(u));
      const f = u - i;
      const [a, b] = [Math.max(0, i - 3), Math.min(m - 1, i + 4)];
      return { x: lerp(pts[i][0], pts[i + 1][0], f), z: lerp(pts[i][1], pts[i + 1][1], f), h: h[i] + near(h[i + 1] - h[i]) * f, k: near(h[b] - h[a]) / ((b - a) * STEP) };
    };
    return { length, at };
  }
  /** How far a place is from an open line of points. */
  const offLine = (line, x, z) => {
    let best = 1e9;
    for (let i = 1; i < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };

  const made = {}; // trails are the same every time, so each is worked out once
  function shape(id) {
    if (made[id]) return made[id];
    const T = TRAILS[id];
    const rnd = H.dice(T.seed * 7 + 5);
    const path = loop(T.through);
    // a stream bends a little between its points
    const stream = [];
    for (let i = 0; i < T.stream.length - 1; i++) for (let j = 0; j < 6; j++) {
      const [a, b] = [T.stream[i], T.stream[i + 1]];
      const q = i * 6 + j;
      stream.push([lerp(a[0], b[0], j / 6) + Math.sin(q * 0.9) * 1.5, lerp(a[1], b[1], j / 6) + Math.cos(q * 0.7) * 0.8]);
    }
    stream.push(T.stream[T.stream.length - 1]);
    const wet = (x, z) => Math.min(offLine(stream, x, z), T.pond ? Math.max(0, Math.hypot(x - T.pond[0], z - T.pond[1]) - T.pond[2] + 2.4) : 1e9);

    const waves = Array.from({ length: 6 }, (_, i) => {
      const a = rnd() * Math.PI * 2;
      const w = (Math.PI * 2) / [150, 110, 84, 62, 47, 33][i];
      return { x: Math.cos(a) * w, z: Math.sin(a) * w, p: rnd() * 6.28, h: [1.5, 1.3, 0.9, 0.55, 0.32, 0.16][i] };
    });
    const valley = (d) => (d < 2.4 ? -BED * (1 - (d / 2.4) ** 2) : 0.13 * (d - 2.4));
    const wild = (x, z) => {
      let y = 2.7;
      for (const w of waves) y += w.h * Math.sin(x * w.x + z * w.z + w.p);
      for (const [hx, hz, r, h] of T.hills) y += h * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (r * r * 0.5));
      y = 0.55 + Math.log(1 + Math.exp((y - 0.55) * 1.4)) / 1.4; // never down to the water by itself
      const d = wet(x, z);
      return lerp(valley(d), y, smooth(3, 20, d));
    };
    // the path is smoother than the country it crosses
    const N = Math.round(path.length / 4);
    const along = Array.from({ length: N }, (_, i) => {
      const s = (i / N) * path.length;
      const { x, z } = path.at(s);
      return { s, x, z, y: wild(x, z), wet: wet(x, z) };
    });
    for (const p of along) if (p.wet < 6) p.y = Math.min(p.y, 0.12 + p.wet * 0.05);
    for (let pass = 0; pass < 3; pass++) {
      const was = along.map((p) => p.y);
      along.forEach((p, i) => {
        if (p.wet > 6) p.y = (was[(i + N - 1) % N] + was[i] * 1.2 + was[(i + 1) % N]) / 3.2;
      });
    }
    // and never steeper than this: too steep a step is shared out along the path, but the banks of the stream stay put
    const STEEP = 0.115 * (path.length / N);
    for (let pass = 0; pass < 400; pass++) for (let i = 0; i < N; i++) {
      const [p, q] = [along[i], along[(i + 1) % N]];
      const over = Math.abs(q.y - p.y) - STEEP;
      if (over <= 0) continue;
      const up = Math.sign(q.y - p.y) * over;
      const [a, b] = p.wet <= 6 ? [0, 1] : q.wet <= 6 ? [1, 0] : [0.5, 0.5];
      p.y += up * a;
      q.y -= up * b;
    }
    const height = (x, z) => {
      let [W, Y, best] = [0, 0, 1e9];
      for (const p of along) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) best = d;
        const w = 1 / (d + 2) ** 2;
        W += w;
        Y += w * p.y;
      }
      const d = wet(x, z);
      const y = lerp(Y / W, wild(x, z), smooth(3, 13, Math.sqrt(best)));
      return lerp(valley(d), y, smooth(2.6, 7, d));
    };

    // ---------------------------------------------------------------- the ground, as a grid of heights
    let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9];
    for (const p of along) [x0, x1, z0, z1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(z0, p.z), Math.max(z1, p.z)];
    const ROOM = 62;
    [x0, z0] = [x0 - ROOM, z0 - ROOM];
    const [nx, nz] = [Math.ceil((x1 + ROOM - x0) / CELL), Math.ceil((z1 + ROOM - z0) / CELL)];
    const EDGE = 1.4; // the country beyond the grid is flat, at this height
    const Y = new Float32Array((nx + 1) * (nz + 1));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const rim = Math.min(i, nx - i, j, nz - j) * CELL;
      Y[i * (nz + 1) + j] = lerp(EDGE, height(x0 + i * CELL, z0 + j * CELL), smooth(0, 26, rim));
    }
    /** The height of the ground: on the very triangles that are drawn. */
    const ground = (x, z) => {
      const u = clamp((x - x0) / CELL, 0, nx - 0.001);
      const v = clamp((z - z0) / CELL, 0, nz - 0.001);
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [f, g] = [u - i, v - j];
      const o = i * (nz + 1) + j;
      const [a, b, c, d] = [Y[o], Y[o + 1], Y[o + nz + 1], Y[o + nz + 2]]; // near, one on in z, one on in x, both
      return f > g ? a + (c - a) * f + (d - c) * g : a + (b - a) * g + (d - b) * f;
    };

    // ---------------------------------------------------------------- the ford: where the path meets the water
    let ford = null;
    for (let s = 0; s < path.length; s += 0.25) {
      const p = path.at(s);
      if (ground(p.x, p.z) > -0.02) continue;
      if (!ford) ford = [s, s];
      ford[1] = s;
    }
    const beside = (s, side) => {
      const p = path.at(s);
      return { x: p.x - Math.sin(p.h) * side, z: p.z - Math.cos(p.h) * side, h: p.h };
    };
    const logs = T.logs.map(([s, h], i) => {
      const p = path.at(s);
      return { type: 'log', h, x: p.x, z: p.z, turn: p.h, s, i };
    });
    const places = T.sights.map(([what, s, side]) => ({ what, s, side, ...beside(s, side) }));

    // ---------------------------------------------------------------- trees: woods, and a few on their own
    const trees = [];
    const clear = (x, z, r) =>
      along.every((p) => Math.hypot(p.x - x, p.z - z) > r + 2.6) && wet(x, z) > 4.5 && trees.every((t) => Math.hypot(t.x - x, t.z - z) > 3.7) &&
      // and never between the path and something to see
      places.every((q) => {
        if (Math.hypot(q.x - x, q.z - z) < (q.what === 'mill' ? 12 : 4.5)) return false;
        return [0, 8, 16].every((back) => {
          const p = path.at(Math.max(0, q.s - back));
          return offLine([[p.x, p.z], [q.x, q.z]], x, z) > 2.6;
        });
      });
    for (const [wx, wz, r, n] of T.woods) for (let i = 0, tries = 0; i < n && tries < n * 14; tries++) {
      const [a, d] = [rnd() * Math.PI * 2, Math.sqrt(rnd()) * r];
      const [x, z] = [wx + Math.cos(a) * d, wz + Math.sin(a) * d];
      if (!clear(x, z, 3.4)) continue;
      trees.push({ x, z, s: 1.5 + rnd() * 1, tall: rnd() < 0.25 });
      i++;
    }
    for (let i = 0; i < 46; i++) {
      const [x, z] = [x0 + 8 + rnd() * (nx * CELL - 16), z0 + 8 + rnd() * (nz * CELL - 16)];
      if (clear(x, z, 5)) trees.push({ x, z, s: 1.7 + rnd() * 0.9, tall: rnd() < 0.2 });
    }
    return (made[id] = { id, name: T.name, line: T.line, path, stream, pond: T.pond, ford, logs, places, trees, ground, wet, along, grid: { x0, z0, nx, nz, CELL, Y, EDGE }, woods: T.woods, start: { ...path.at(1), s: 1 }, WIDE, VERGE });
  }

  /** A trail as it is today. What is about changes: five things out of all there are, spread along the way. */
  function makeTrail(id, seed = 1, { count = 5, known = [] } = {}) {
    const T = shape(id);
    const rnd = H.dice(seed * 19 + 3);
    // things not in the notebook yet are a little more likely
    const rows = T.places.map((p) => [rnd() + (known.includes(p.what) ? 0 : 0.35), p]).sort((a, b) => b[0] - a[0]);
    const sights = [];
    for (const [, p] of rows) if (sights.length < count && sights.every((q) => Math.abs(q.s - p.s) > 34)) sights.push({ ...p, y: T.ground(p.x, p.z), seen: false, gone: false });
    sights.sort((a, b) => a.s - b.s);
    return { ...T, seed, sights };
  }

  /**
   * A ride out. It never goes wrong: a horse that stops at a log can be ridden round it, and one that stops at the water
   * has a look and walks in. news: [{ kind: 'clear' | 'refuse' | 'balk' | 'ford' | 'flown' | 'home', … }]
   */
  function outing(horse, rider, trail, { schooling = 0.5, trust = 0.5, fitness = 0.5, talent = {}, seed = 1 } = {}) {
    const bold = talent.bold === undefined ? 0.5 : talent.bold;
    const nerve = clamp(0.6 * trust + 0.4 * bold);
    const over = H.jumper(horse, rider, { fences: trail.logs, path: trail.path, at: [], allowed: 1e6, level: 1 }, { schooling, trust, fitness, talent, seed, free: true });
    const { path, ground, ford } = trail;
    const line = H.follow(path, { wide: 9, from: trail.start.s });
    const me = {
      time: 0, done: false, news: [], line, jumped: new Set(), stopped: new Set(), wet: 0, water: '', fast: 0, trail: [],
      get sight() { return over.sight; },
      get locked() { return over.locked; },
      get s() { return line.s; },
      get round() { return !!round; },
      get shy() { return shyFor > 0; },
      get seen() { return trail.sights.filter((q) => q.seen); },
    };
    let shyFor = 0; // seconds it still wants to stand and look at the water
    let used = false; // it has made up its mind about the water
    let since = 0;
    let round = null; // the log it is walking round, after a stop
    const depth = (x, z) => -ground(x, z);

    me.before = (dt) => {
      me.news = [];
      over.before(dt);
      const { x, z, heading } = horse.at;
      const v = horse.speed;
      if (horse.doing === 'jump' || horse.doing === 'refuse' || over.locked) return;
      if (round) {
        // it has said no once, and that is enough: round the end of it, and on
        const p = round.to[0];
        const a = near(Math.atan2(-(p.z - z), p.x - x) - heading);
        horse.ask.turn = clamp(a * 2, -1.1, 1.1);
        horse.ask.speed = Math.abs(a) > 0.7 ? 0 : 1.5;
        horse.ask.gait = null;
        if (Math.hypot(p.x - x, p.z - z) < 0.9) round.to.shift();
        if (!round.to.length || (round.time += dt) > 14) {
          round = null;
          rider.ask(1);
        }
        return;
      }
      // up a hill it goes a little slower, and down one a little steadier
      const [fx, fz] = [Math.cos(heading), -Math.sin(heading)];
      const climb = (ground(x + fx * 2.5, z + fz * 2.5) - ground(x - fx * 2.5, z - fz * 2.5)) / 5;
      if (rider.gait > 1) horse.ask.speed *= clamp(1 - Math.max(0, climb) * 0.75 - Math.max(0, -climb - 0.08) * 0.5, 0.72, 1);
      // the path is where the going is good. Further out it turns itself back
      const away = Math.abs(line.off) - (VERGE - 2.5);
      if (away > 0 && !line.lost) {
        const back = -Math.sign(line.off);
        const to = near(line.turned - back * 0.5);
        const firm = clamp(away / 2.2);
        if (to * back < 0) horse.ask.turn = lerp(horse.ask.turn, back * Math.min(1.2, Math.max(0.5, v * 0.3)), firm);
        if (away > 1.6) horse.ask.speed = Math.min(horse.ask.speed, 3);
      } else if (line.lost && v > 0.5) {
        // turned right round, or far out: it knows the way home
        const p = path.at(Math.min(path.length, line.s + 6));
        const to = near(Math.atan2(-(p.z - z), p.x - x) - heading);
        horse.ask.turn = clamp(to * 1.4, -1, 1);
        horse.ask.speed = Math.min(horse.ask.speed, 2.6);
      }
      // the water
      const ahead = 1.35 + v * 0.35 + (v * v) / 9;
      const soon = depth(x + fx * ahead, z + fz * ahead) > 0.03 || depth(x + fx * 1.4, z + fz * 1.4) > 0.03;
      const now = depth(x, z) > 0.03;
      if (now) horse.ask.speed = Math.min(horse.ask.speed, 2.9);
      if (soon && !now && !used) {
        const most = lerp(1.9, 5.2, nerve);
        if (v <= most) {
          used = true;
          me.water = 'straight';
        } else {
          used = true;
          me.water = 'balk';
          shyFor = lerp(3.4, 1.2, nerve);
          me.news.push({ kind: 'balk' });
        }
      }
      if (shyFor > 0) {
        horse.ask.speed = 0;
        horse.ask.turn = 0;
        if (rider.gait) rider.ask(0);
        if (v < 0.2) {
          shyFor -= dt;
          horse.ask.look = Math.sin(me.time * 1.7) * 12;
        }
      }
    };
    me.after = (dt) => {
      over.after(dt);
      const { x, z } = horse.at;
      const v = horse.speed;
      if (!me.done) me.time += dt;
      if (horse.gait === 'canter' || horse.gait === 'gallop') me.fast += v * dt;
      line.step(horse.at);
      if ((since += dt) > 0.4) {
        since = 0;
        me.trail.push([x, z, horse.gait]);
      }
      for (const n of over.news) {
        if (n.kind === 'refuse') {
          me.stopped.add(n.fence);
          const f = trail.logs[n.fence];
          const [past, left] = H.seen(f, x, z);
          const by = (left >= 0 ? 1 : -1) * (H.HALF_FENCE + 1.1);
          const at = (on, side) => ({ x: f.x + Math.cos(f.turn) * on - Math.sin(f.turn) * side, z: f.z - Math.sin(f.turn) * on - Math.cos(f.turn) * side });
          const way = past < 0 ? 1 : -1;
          round = { time: 0, to: [at(-1.6 * way, by), at(0.8 * way, by), at(4.5 * way, by * 0.2)] };
        }
        else if (n.kind !== 'done') me.jumped.add(n.fence);
        me.news.push({ ...n, log: true });
      }
      const wet = depth(x, z) > 0.03;
      if (wet) me.wet += dt;
      else if (me.wet > 0.4 && me.water && me.water !== 'done' && !me.crossed) {
        me.crossed = true;
        me.news.push({ kind: 'ford', straight: me.water === 'straight' });
      }
      for (const q of trail.sights) {
        if (q.gone || q.seen || !SIGHTS[q.what].shy) continue;
        const d = Math.hypot(q.x - x, q.z - z);
        if (d < 30 && v > 5) {
          q.gone = true;
          if (d < 26) me.news.push({ kind: 'flown', what: q.what });
        }
      }
      if (!me.done && line.s > path.length - 3 && Math.abs(line.off) < VERGE) {
        me.done = true;
        me.news.push({ kind: 'home' });
      }
    };
    /** How well a thing can be seen from the saddle now: 0 is not at all. */
    me.view = (q) => {
      if (q.gone || q.seen) return 0;
      const { x, z, heading } = horse.at;
      const d = Math.hypot(q.x - x, q.z - z);
      const reach = SIGHTS[q.what].far ? 95 : 30;
      if (d > reach) return 0;
      const a = Math.abs(near(Math.atan2(-(q.z - z), q.x - x) - heading));
      return a > 1.15 ? 0 : 1 - d / (reach * 1.4) + 0.2 * (1 - a);
    };
    me.look = () => {
      const [best] = trail.sights.filter((q) => me.view(q) > 0).sort((a, b) => me.view(b) - me.view(a));
      if (!best) return null;
      best.seen = true;
      return best;
    };
    /** 0 to 1, for the yard: what was seen, what was jumped, and the brook. */
    me.quality = () => {
      const seen = trail.sights.length ? me.seen.length / trail.sights.length : 1;
      const jumped = trail.logs.length ? me.jumped.size / trail.logs.length : 1;
      return clamp(0.25 + 0.35 * seen + 0.3 * jumped + (me.water === 'straight' || !ford ? 0.1 : 0));
    };
    return me;
  }

  H.FENCES.log = { name: 'Fallen log', spread: (h) => h * 0.7, light: -9, odd: 0.02, most: 0.7 }; // too heavy to knock down
  Object.assign(H, { TRAILS, SIGHTS, makeTrail, outing });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
