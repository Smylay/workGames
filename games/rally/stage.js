// Rally: the ground. Roads, hills, what they are made of, trees and pace notes. No page code, so it also runs in Node.
//
//   const stage = Rally.makeStage(Rally.STAGES.loop);
//   stage.ground(x, z, out);      // height, slope and surface under a wheel (car.js asks this 4,000 times a second)
//   stage.ground.long(x, z, out), stage.ground.short(x, z, out)   // the bumps on top of that height, long and short ones
//   stage.fineAt(i, x, z);        // both together, for drawing
//   stage.locate(x, z);           // { s, d, i }: metres along the road, metres right of its middle
//   stage.at(s);                  // { x, y, z, heading, k, half } on the middle of the road
//   stage.override = 'ice';       // the whole road made of one surface; null is as built
//   stage.weather = 'rain';       // one of WEATHER. Only rain changes the grip
//
// A road is written as a list of pieces: go(80) is 80 m straight, left(90, 38) turns 90 degrees on a 38 m radius. Any
// piece can climb ({ up: 4 }) or hold a crest ({ crest: 0.9 }), and on('gravel', { half: 2.8 }) changes what follows.
// go(70, { rough: 'potholes' }) builds something from ROUGH into the road, whatever the surface.
// Corners, climbs and changes of surface are eased into each other. Heights and surfaces are worked out from the same
// functions for the wheels and for the drawing, so what you see is what you drive on.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const { SURFACES, IN_RAIN } = Rally;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  // Five kinds of day. All look different (real/looks.js), and rain also turns every dry surface into its wet one.
  const WEATHER = {
    clear: { name: 'Clear', about: 'Bright sun, high clouds' },
    evening: { name: 'Evening', about: 'The last hour of sun, low and in your eyes' },
    rain: { name: 'Rain', about: 'Wet road, less grip everywhere but on snow and ice', wet: true },
    night: { name: 'Night', about: 'Dusk, with only the lamps of the car' },
    fog: { name: 'Fog', about: 'You see about 100 metres of road' },
  };

  // ---------------------------------------------------------------- noise
  const GX = new Float64Array(256);
  const GZ = new Float64Array(256);
  const PERM = new Uint8Array(512);
  {
    let a = 90210;
    const rnd = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const t = rnd() * Math.PI * 2;
      GX[i] = Math.cos(t) * 3.2; // about 1 at its peaks, 0.7 on average (rms)
      GZ[i] = Math.sin(t) * 3.2;
    }
  }
  /** Smooth random hills: average 0, features about 1.7 units apart. */
  function noise(x, z) {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const fx = x - xi;
    const fz = z - zi;
    const a = PERM[xi & 255];
    const b = PERM[(xi + 1) & 255];
    const g00 = PERM[a + (zi & 255)];
    const g01 = PERM[a + ((zi + 1) & 255)];
    const g10 = PERM[b + (zi & 255)];
    const g11 = PERM[b + ((zi + 1) & 255)];
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const n00 = GX[g00] * fx + GZ[g00] * fz;
    const n10 = GX[g10] * (fx - 1) + GZ[g10] * fz;
    const n01 = GX[g01] * fx + GZ[g01] * (fz - 1);
    const n11 = GX[g11] * (fx - 1) + GZ[g11] * (fz - 1);
    const n0 = n00 + (n10 - n00) * u;
    const n1 = n01 + (n11 - n01) * u;
    return n0 + (n1 - n0) * v;
  }
  function dice(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Bumps for a surface's `rough`: four sizes of bump, as deep as ISO 8608 says they are. The two long ones hardly change
  // under one tyre, so car.js asks for them less often than for the two short ones.
  const BUMPS = [[5.2, 2.83], [2.2, 1.92], [0.95, 1.14], [0.42, 0.76]].map(([size, k]) => [1 / size, k * 0.1 * 1.4]);
  const long = (x, z, rough) => Math.sqrt(rough * 1e-6) * (noise(x * BUMPS[0][0], z * BUMPS[0][0]) * BUMPS[0][1] + noise(x * BUMPS[1][0] + 31.7, z * BUMPS[1][0]) * BUMPS[1][1]);
  const short = (x, z, rough) => Math.sqrt(rough * 1e-6) * (noise(x * BUMPS[2][0], z * BUMPS[2][0] + 11.3) * BUMPS[2][1] + noise(x * BUMPS[3][0] + 7.9, z * BUMPS[3][0]) * BUMPS[3][1]);
  const bumps = (x, z, rough) => long(x, z, rough) + short(x, z, rough);

  // ---------------------------------------------------------------- what can be built into a road
  // Each is made for one way of upsetting a car. make(len, half, rnd) gives (u, d) => metres, for u metres into the section
  // and d metres to the right of the middle. `mesh`: metres between the points it is drawn with, along and across.
  const spread = (len, half, rnd, count, gap, one) => {
    // Round things strewn about, none on top of another, and quick to find by the metre they are in.
    const list = [];
    for (let tries = 0; list.length < count && tries < count * 30; tries++) {
      const o = one(rnd);
      o.u = 3 + rnd() * (len - 6);
      if (Math.abs(o.d) + o.r > half - 0.2 || list.some((q) => Math.hypot(q.u - o.u, q.d - o.d) < q.r + o.r + gap)) continue;
      list.push(o);
    }
    const metres = Array.from({ length: Math.ceil(len) + 1 }, (_, m) => list.filter((o) => o.u + o.r > m - 0.5 && o.u - o.r < m + 1.5));
    return (u, d) => {
      let h = 0;
      for (const o of metres[clamp(Math.floor(u), 0, metres.length - 1)]) {
        const q = ((u - o.u) ** 2 + (d - o.d) ** 2) / (o.r * o.r);
        if (q < 1) h += o.h * o.shape(q);
      }
      return h;
    };
  };
  const track = (rnd) => (rnd() < 0.5 ? -0.8 : 0.8) + (rnd() - 0.5) * 0.9; // about where the wheels go
  const ROUGH = {
    washboard: {
      name: 'Washboard', about: 'Ripples 60 cm apart and 4 cm high: the wheels hop, the body stays still', mesh: [0.1, 0.4],
      make: () => (u, d) => 0.02 * Math.sin((u * Math.PI * 2) / 0.6 + noise(u / 9, d / 4) * 1.6) * (0.85 + 0.3 * noise(u / 5, d / 2 + 4)),
    },
    potholes: {
      name: 'Potholes', about: 'Holes 5 to 11 cm deep, mostly where the wheels go', mesh: [0.12, 0.12],
      make: (len, half, rnd) => spread(len, half, rnd, Math.round(len * 0.55), 0.15, (r) => ({ d: track(r), r: 0.3 + r() * 0.35, h: -0.05 - r() * 0.06, shape: (q) => 1 - smooth(0.25, 1, q) })),
    },
    ruts: {
      name: 'Ruts', about: 'Two grooves 9 cm deep that wander from side to side and lead the wheels', mesh: [0.5, 0.06],
      make: () => (u, d) => {
        const mid = 0.55 * Math.sin(u / 7.5);
        const l = (d - mid + 0.8) / 0.2;
        const r = (d - mid - 0.8) / 0.2;
        const groove = (q) => -0.09 * Math.exp(-(q ** 4)) + 0.025 * Math.exp(-((Math.abs(q) - 1.7) ** 2) * 3);
        return groove(l) + groove(r);
      },
    },
    twist: {
      name: 'Twist', about: 'Humps 10 cm high under one side, then the other: it wrings the car', mesh: [0.12, 0.2],
      make: () => (u, d) => {
        const n = Math.floor(u / 2.6);
        const q = (u - n * 2.6) / 1.5; // 1.5 m long, then 1.1 m flat
        return q >= 1 ? 0 : 0.1 * Math.sin(Math.PI * q) ** 2 * smooth(0.15, 0.4, n % 2 ? d : -d);
      },
    },
    stones: {
      name: 'Stones', about: 'Rocks 3 to 7 cm high, set fast in the road', mesh: [0.09, 0.09],
      make: (len, half, rnd) => spread(len, half, rnd, Math.round(len * 1.8), 0.1, (r) => ({ d: (r() - 0.5) * 2 * half, r: 0.12 + r() * 0.14, h: 0.03 + r() * 0.04, shape: (q) => (1 - q) ** 0.7 })),
    },
    whoops: {
      name: 'Whoops', about: 'Waves 14 m long and 30 cm high: the whole car goes up and down', mesh: [0.5, 1.2],
      make: () => (u) => 0.15 * (1 - Math.cos((u * Math.PI * 2) / 14)),
    },
    broken: {
      name: 'Broken bends', about: 'The surface has come apart, all sizes of bump, while the car is turning', mesh: [0.25, 0.3],
      make: () => (u, d) => bumps(u + 300, d + 60, 5200),
    },
    ripples: {
      name: 'Braking ripples', about: 'What braking cars dig before a corner: 80 cm apart, 5 cm high', mesh: [0.12, 0.4],
      make: (len) => (u, d) => 0.026 * Math.sin((u * Math.PI * 2) / 0.8 + noise(u / 6, d / 3) * 1.2) * smooth(0, 0.35, u / len),
    },
  };

  // ---------------------------------------------------------------- writing roads
  const go = (len, o = {}) => ({ len, turn: 0, ...o });
  const left = (deg, radius, o = {}) => ({ len: (deg * Math.PI * radius) / 180, turn: (deg * Math.PI) / 180, ...o });
  const right = (deg, radius, o = {}) => ({ len: (deg * Math.PI * radius) / 180, turn: (-deg * Math.PI) / 180, ...o });
  const on = (surface, o = {}) => ({ set: { surface, ...o } });

  const DEFAULTS = { surface: 'hardpack', half: 3.2, verge: 'grass', edge: 'ditch', trees: 0, patch: null, patchy: 0 };
  // What lies beside the road when the player changes the surface of the whole road.
  const BESIDE = { snow: 'drift', ice: 'drift' };

  const STAGES = {
    loop: {
      id: 'loop',
      name: 'Test loop',
      closed: true,
      seed: 4,
      hills: 5,
      forest: { from: 55, thick: 0.8 }, // open country round the test road
      pads: [{ s: 150, d: 78, r: 52 }], // a round pad beside the start straight
      road: [
        on('hardpack', { half: 3.8, edge: 'flat' }),
        go(230, { flex: 1 }),
        left(90, 38),
        go(55),
        right(48, 30),
        left(96, 27),
        right(48, 30),
        go(40),
        go(34, { crest: 1.0 }),
        go(50),
        left(178, 12),
        go(110, { flex: 2 }),
        right(78, 95),
        go(255),
        left(92, 21),
        left(78, 85),
        go(20),
      ],
    },
    mixed: {
      id: 'mixed',
      name: 'Mixed stage',
      seed: 11,
      hills: 26,
      road: [
        // Tarmac, out of the village
        on('tarmac', { half: 3.3, edge: 'flat', trees: 0.12 }),
        go(150),
        right(38, 90),
        go(60, { up: 1 }),
        left(70, 42, { up: 1 }),
        go(90, { up: 2 }),
        right(90, 24, { up: 1 }),
        go(110, { up: 3 }),
        left(34, 120, { up: 2 }),
        // Hard gravel through the forest: quick, with a crest and a jump
        on('hardpack', { half: 2.9, edge: 'ditch', trees: 0.75 }),
        go(70, { up: 2 }),
        right(46, 75, { up: 2 }),
        left(62, 58, { up: 1 }),
        go(60),
        go(44, { crest: 1.2 }),
        go(45, { up: -2 }),
        right(75, 46, { up: -1 }),
        go(80),
        left(28, 150),
        go(60),
        go(30, { crest: 1.0 }),
        go(75),
        left(82, 34, { up: 2 }),
        right(40, 60, { up: 2 }),
        // Loose gravel, climbing by hairpins
        on('gravel', { half: 2.9, trees: 0.55 }),
        go(120, { up: 9 }),
        left(172, 12.5, { up: 2 }),
        go(125, { up: 11 }),
        right(168, 12.5, { up: 2 }),
        go(110, { up: 9 }),
        left(60, 40, { up: 4 }),
        right(95, 30, { up: 3 }),
        go(85, { up: 6 }),
        right(35, 90, { up: 4 }),
        // Snow over the pass, with ice where the sun never comes
        on('snow', { half: 3.3, edge: 'snowbank', verge: 'drift', trees: 0.2 }),
        go(110, { up: 5 }),
        left(75, 65, { up: 2 }),
        go(90, { up: 1 }),
        right(110, 38),
        on('snow', { patch: 'ice', patchy: 0.45 }),
        go(80, { up: -2 }),
        left(45, 85, { up: -3 }),
        go(40),
        go(40, { crest: 0.9 }),
        go(50, { up: -3 }),
        on('ice', { patch: 'snow', patchy: 0.3 }),
        right(60, 60, { up: -4 }),
        go(60, { up: -3 }),
        left(88, 30, { up: -3 }),
        go(70, { up: -4 }),
        // Mud down through the farm
        on('mud', { half: 3, edge: 'ditch', verge: 'grass', patch: null, patchy: 0, trees: 0.35 }),
        left(30, 100, { up: -5 }),
        go(80, { up: -6 }),
        right(84, 36, { up: -4 }),
        go(60, { up: -4 }),
        left(50, 50, { up: -4 }),
        right(64, 44, { up: -4 }),
        go(90, { up: -6 }),
        // Wet tarmac to the finish
        on('wet', { half: 3.3, edge: 'flat', trees: 0.15 }),
        left(40, 110, { up: -4 }),
        go(130, { up: -6 }),
        right(86, 28, { up: -2 }),
        go(70, { up: -2 }),
        left(52, 70, { up: -1 }),
        go(170),
      ],
    },
    rough: {
      id: 'rough',
      name: 'Rough road',
      seed: 23,
      hills: 7,
      forest: { from: 30 },
      road: [
        on('hardpack', { half: 3.6, edge: 'flat', trees: 0.12 }),
        go(75),
        go(70, { rough: 'washboard' }),
        go(35),
        go(75, { rough: 'potholes' }),
        go(15),
        left(55, 75),
        go(20),
        go(75, { rough: 'ruts' }),
        go(35),
        go(68, { rough: 'twist' }),
        go(15),
        right(80, 60),
        go(20),
        go(70, { rough: 'stones' }),
        go(35),
        go(98, { rough: 'whoops' }),
        go(45),
        right(62, 52, { rough: 'broken' }),
        left(62, 52, { rough: 'broken' }),
        go(110),
        go(60, { rough: 'ripples' }),
        left(95, 24),
        go(120),
      ],
    },
  };

  // ---------------------------------------------------------------- laying it out
  const STEP = 1; // metres between points of the road
  const CELL = 16; // of the map that finds the nearest point
  const REACH = 20; // metres from the middle of the road inside which the road is found
  const GRID = 5; // metres between points of the land

  function smoothed(v, width, closed) {
    // Two passes of a moving average: a corner opens and closes the way a car can follow.
    const n = v.length;
    const half = Math.max(1, Math.round(width / 2 / STEP));
    let from = v;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = -half; j <= half; j++) sum += from[closed ? (i + j + n) % n : clamp(i + j, 0, n - 1)];
        out[i] = sum / (half * 2 + 1);
      }
      from = out;
    }
    return from;
  }

  function trace(def, extra) {
    const pieces = [];
    let style = { ...DEFAULTS };
    for (const p of def.road) {
      if (p.set) style = { ...style, ...p.set };
      else pieces.push({ ...p, len: p.len + (p.flex ? extra[p.flex - 1] : 0), style });
    }
    const total = pieces.reduce((sum, p) => sum + p.len, 0);
    const n = Math.round(total / STEP) + (def.closed ? 0 : 1);
    const k = new Float64Array(n);
    const grade = new Float64Array(n);
    const crest = new Float64Array(n);
    const styles = new Array(n);
    let s0 = 0;
    let p = 0;
    for (let i = 0; i < n; i++) {
      const s = i * STEP;
      while (p < pieces.length - 1 && s >= s0 + pieces[p].len) s0 += pieces[p++].len;
      const piece = pieces[p];
      k[i] = piece.turn / piece.len;
      grade[i] = (piece.up || 0) / piece.len;
      styles[i] = piece.style;
      if (piece.crest) crest[i] = piece.crest * 0.5 * (1 - Math.cos((2 * Math.PI * (s - s0)) / piece.len));
    }
    // Cutting a corner into whole metres loses a little of it: put that back, so that a closed road closes.
    const want = pieces.reduce((sum, q) => sum + q.turn, 0);
    const got = k.reduce((sum, v) => sum + v * STEP, 0);
    const lost = k.reduce((sum, v) => sum + Math.abs(v), 0);
    if (lost) for (let i = 0; i < n; i++) k[i] += (Math.abs(k[i]) / lost) * (want - got);
    const K = smoothed(k, 9, def.closed);
    const Gr = smoothed(grade, 26, def.closed);
    const px = new Float64Array(n);
    const py = new Float64Array(n);
    const pz = new Float64Array(n);
    const th = new Float64Array(n);
    let x = 0, y = 0, z = 0, t = 0;
    for (let i = 0; i < n; i++) {
      px[i] = x;
      py[i] = y + crest[i];
      pz[i] = z;
      th[i] = t;
      const mid = t + (K[i] * STEP) / 2;
      x += Math.cos(mid) * STEP;
      z -= Math.sin(mid) * STEP;
      y += Gr[i] * STEP;
      t += K[i] * STEP;
    }
    return { n, px, py, pz, th, K, styles, crest, end: { x, y, z, t }, pieces };
  }

  function makeStage(def) {
    let extra = [0, 0];
    let road = trace(def, extra);
    if (def.closed) {
      // Stretch the two straights marked `flex` until the end meets the start.
      for (let round = 0; round < 6; round++) {
        const dirs = [1, 2].map((id) => {
          let t = 0;
          for (const p of road.pieces) {
            if (p.flex === id) break;
            t += p.turn;
          }
          return [Math.cos(t), -Math.sin(t)];
        });
        const [[a, c], [b, d]] = dirs;
        const det = a * d - b * c;
        extra = [extra[0] - (road.end.x * d - road.end.z * b) / det, extra[1] - (road.end.z * a - road.end.x * c) / det];
        road = trace(def, extra);
      }
      const { n, px, pz, end } = road;
      for (let i = 0; i < n; i++) {
        px[i] -= (end.x * i) / n;
        pz[i] -= (end.z * i) / n;
      }
    }
    const { n, px, py, pz, K, styles, crest } = road;
    const closed = !!def.closed;
    const wrap = closed ? (i) => ((i % n) + n) % n : (i) => clamp(i, 0, n - 1);
    const tx = new Float64Array(n);
    const tz = new Float64Array(n);
    const slope = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = wrap(i - 1);
      const b = wrap(i + 1);
      const l = Math.hypot(px[b] - px[a], pz[b] - pz[a]) || 1;
      tx[i] = (px[b] - px[a]) / l;
      tz[i] = (pz[b] - pz[a]) / l;
      slope[i] = (py[b] - py[a]) / 2;
    }
    const half = smoothed(Float64Array.from(styles, (s) => s.half), 8, closed);
    const bank = smoothed(Float64Array.from(K, (k) => 0.045 * Math.tanh(k * 45)), 10, closed);
    const patchy = smoothed(Float64Array.from(styles, (s) => s.patchy || 0), 8, closed);
    // How much of each kind of roadside there is, eased from one to the next.
    const ditch = smoothed(Float64Array.from(styles, (s) => (s.edge === 'ditch' ? 1 : 0)), 10, closed);
    const heap = smoothed(Float64Array.from(styles, (s) => (s.edge === 'snowbank' ? 1 : 0)), 10, closed);
    // Where the surface changes, the two run into each other over a few metres.
    const from = new Array(n);
    const to = new Array(n);
    const mix = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      from[i] = to[i] = SURFACES[styles[i].surface];
    }
    const EASE = 5;
    for (let i = 1; i < n; i++) {
      if (styles[i].surface === styles[i - 1].surface) continue;
      const a = SURFACES[styles[i - 1].surface];
      const b = SURFACES[styles[i].surface];
      for (let j = -EASE; j < EASE; j++) {
        const q = i + j;
        if (q < 0 || q >= n) continue;
        from[q] = a;
        to[q] = b;
        mix[q] = (j + EASE + 0.5) / (EASE * 2);
      }
    }

    // ---- what is built into it
    const sections = []; // { id, name, about, mesh, from, to, height(u, d) }, in metres along the road
    const within = new Int16Array(n).fill(-1); // the section that each point of the road is in
    {
      const rnd = dice(def.seed + 77);
      let s = 0;
      for (const p of road.pieces) {
        const last = sections[sections.length - 1];
        if (p.rough && last && last.id === p.rough && last.to === s) last.to = s + p.len;
        else if (p.rough) sections.push({ id: p.rough, name: ROUGH[p.rough].name, about: ROUGH[p.rough].about, mesh: ROUGH[p.rough].mesh, from: s, to: s + p.len });
        s += p.len;
      }
      sections.forEach((q, j) => {
        q.from = 2 * Math.ceil(q.from / 2); // the road is drawn in rows 2 m apart
        q.to = 2 * Math.floor(q.to / 2);
        q.height = ROUGH[q.id].make(q.to - q.from, half[Math.round((q.from + q.to) / 2)], rnd);
        within.fill(j, q.from, q.to + 1);
      });
    }
    /** Height of what is built into the road at a point whose nearest point of the road is i. */
    function built(i, x, z) {
      if (i < 0 || within[i] < 0) return 0;
      const ex = x - px[i];
      const ez = z - pz[i];
      const d = -ex * tz[i] + ez * tx[i];
      const edge = 1 - smooth(half[i] - 0.4, half[i] + 0.2, Math.abs(d));
      if (edge <= 0) return 0;
      const q = sections[within[i]];
      const u = i - q.from + (ex * tx[i] + ez * tz[i]) / (1 + K[i] * d);
      const len = q.to - q.from;
      return q.height(clamp(u, 0, len), d) * edge * smooth(0, 3, u) * (1 - smooth(len - 3, len, u));
    }

    // ---- the map that finds the nearest point
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, px[i]);
      maxX = Math.max(maxX, px[i]);
      minZ = Math.min(minZ, pz[i]);
      maxZ = Math.max(maxZ, pz[i]);
    }
    const MARGIN = 260;
    minX -= MARGIN;
    minZ -= MARGIN;
    maxX += MARGIN;
    maxZ += MARGIN;
    const cols = Math.ceil((maxX - minX) / CELL);
    const rows = Math.ceil((maxZ - minZ) / CELL);
    const cells = new Array(cols * rows).fill(null);
    for (let i = 0; i < n; i += 2) {
      const c0 = Math.floor((px[i] - REACH - minX) / CELL), c1 = Math.floor((px[i] + REACH - minX) / CELL);
      const r0 = Math.floor((pz[i] - REACH - minZ) / CELL), r1 = Math.floor((pz[i] + REACH - minZ) / CELL);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) (cells[r * cols + c] ||= []).push(i);
    }
    const dist2 = (i, x, z) => (x - px[i]) * (x - px[i]) + (z - pz[i]) * (z - pz[i]);
    /** The nearest point of the road, or -1 when it is more than REACH away. */
    function nearest(x, z) {
      const c = Math.floor((x - minX) / CELL);
      const r = Math.floor((z - minZ) / CELL);
      if (c < 0 || r < 0 || c >= cols || r >= rows) return -1;
      const list = cells[r * cols + c];
      if (!list) return -1;
      let best = -1;
      let bd = REACH * REACH;
      for (let j = 0; j < list.length; j++) {
        const d = dist2(list[j], x, z);
        if (d < bd) {
          bd = d;
          best = list[j];
        }
      }
      return best < 0 ? -1 : settle(best, x, z);
    }
    function settle(i, x, z) {
      let d = dist2(i, x, z);
      for (let guard = 0; guard < 4; guard++) {
        const a = wrap(i + 1);
        const b = wrap(i - 1);
        const da = dist2(a, x, z);
        const db = dist2(b, x, z);
        if (da < d && da <= db) [i, d] = [a, da];
        else if (db < d) [i, d] = [b, db];
        else break;
      }
      return i;
    }

    // How far each side of the road reaches before another part of the road is nearer.
    const FADE = 8.5;
    const room = [new Float64Array(n), new Float64Array(n)];
    for (let i = 0; i < n; i++) {
      for (let side = 0; side < 2; side++) {
        const sign = side ? 1 : -1; // right is (-tz, tx)
        let o = half[i];
        const most = half[i] + 2.4 + FADE;
        while (o < most) {
          const j = nearest(px[i] - tz[i] * sign * o, pz[i] + tx[i] * sign * o);
          const gap = j < 0 ? 0 : Math.abs(j - i);
          if (j >= 0 && Math.min(gap, closed ? n - gap : gap) > 8) break;
          o += 0.5;
        }
        room[side][i] = Math.min(o, most);
      }
    }
    for (let side = 0; side < 2; side++) {
      const raw = room[side].slice();
      for (let i = 0; i < n; i++) for (let j = -5; j <= 5; j++) room[side][i] = Math.min(room[side][i], raw[wrap(i + j)]);
      room[side] = smoothed(room[side], 6, closed);
    }

    // ---- the land: a grid that follows the road and rolls away from it
    const gw = Math.ceil((maxX - minX) / GRID) + 1;
    const gh = Math.ceil((maxZ - minZ) / GRID) + 1;
    const land = new Float32Array(gw * gh);
    const away = new Float32Array(gw * gh); // metres to the road
    const owner = new Int32Array(gw * gh); // the nearest point of the road
    {
      const sum = new Float64Array(gw * gh);
      const all = new Float64Array(gw * gh);
      away.fill(1e9);
      const spread = (stride, radius, scale) => {
        for (let i = 0; i < n; i += stride) {
          const c0 = Math.max(0, Math.ceil((px[i] - radius - minX) / GRID)), c1 = Math.min(gw - 1, Math.floor((px[i] + radius - minX) / GRID));
          const r0 = Math.max(0, Math.ceil((pz[i] - radius - minZ) / GRID)), r1 = Math.min(gh - 1, Math.floor((pz[i] + radius - minZ) / GRID));
          for (let r = r0; r <= r1; r++) {
            const dz = minZ + r * GRID - pz[i];
            for (let c = c0; c <= c1; c++) {
              const dx = minX + c * GRID - px[i];
              const d2 = dx * dx + dz * dz;
              if (d2 > radius * radius) continue;
              const g = r * gw + c;
              const w = scale / ((d2 + 6) * (d2 + 6));
              sum[g] += w * (py[i] - crest[i]);
              all[g] += w;
              const d = Math.sqrt(d2);
              if (d < away[g]) {
                away[g] = d;
                owner[g] = i;
              }
            }
          }
        }
      };
      spread(4, 90, 1);
      spread(24, 1e5, 0.6);
      const amp = def.hills;
      for (let r = 0; r < gh; r++) {
        for (let c = 0; c < gw; c++) {
          const g = r * gw + c;
          const x = minX + c * GRID;
          const z = minZ + r * GRID;
          const d = away[g];
          const big = noise(x / 170 + 5.3, z / 170) * amp * smooth(8, 150, d);
          const small = noise(x / 48, z / 48 + 9.1) * amp * 0.17 * smooth(6, 45, d);
          land[g] = sum[g] / all[g] + big + small - 0.12;
        }
      }
    }
    const pads = (def.pads || []).map((p) => {
      const i = Math.round(p.s);
      return { x: px[i] - tz[i] * p.d, z: pz[i] + tx[i] * p.d, y: py[i], r: p.r };
    });
    for (const p of pads) {
      for (let r = 0; r < gh; r++) {
        for (let c = 0; c < gw; c++) {
          const d = Math.hypot(minX + c * GRID - p.x, minZ + r * GRID - p.z);
          const g = r * gw + c;
          land[g] = lerp(p.y, land[g], smooth(p.r + 10, p.r + 45, d));
        }
      }
    }

    /** Height of the land without the road, smooth between the points of the grid. */
    function landAt(x, z) {
      const gx = clamp((x - minX) / GRID, 1, gw - 3);
      const gz = clamp((z - minZ) / GRID, 1, gh - 3);
      const c = Math.floor(gx);
      const r = Math.floor(gz);
      const u = gx - c;
      const v = gz - r;
      const cubic = (a, b, d, e, t) => b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
      const row = (q) => {
        const o = q * gw + c;
        return cubic(land[o - 1], land[o], land[o + 1], land[o + 2], u);
      };
      return cubic(row(r - 1), row(r), row(r + 1), row(r + 2), v);
    }

    // ---- where a point is on the road
    const spot = { i: 0, s: 0, d: 0, over: 0 }; // over: metres past the end of a road that has one
    function project(i, x, z, out) {
      const along = (x - px[i]) * tx[i] + (z - pz[i]) * tz[i];
      const u = clamp(along, -1, 1);
      out.over = closed ? 0 : i === 0 ? Math.max(0, -along) : i === n - 1 ? Math.max(0, along) : 0;
      out.i = i;
      out.s = i + u;
      out.d = -(x - px[i]) * tz[i] + (z - pz[i]) * tx[i];
      return out;
    }
    const roadY = (s) => {
      const i = Math.floor(s);
      const t = s - i;
      const a = wrap(i);
      const b = wrap(i + 1);
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * py[a] + (t3 - 2 * t2 + t) * slope[a] + (3 * t2 - 2 * t3) * py[b] + (t3 - t2) * slope[b];
    };
    const mixAt = (arr, s) => {
      const i = Math.floor(s);
      const a = arr[wrap(i)];
      return a + (arr[wrap(i + 1)] - a) * (s - i);
    };
    /** Height without the small bumps. */
    function shapeAt(i, x, z) {
      if (i < 0) return landAt(x, z);
      const { s, d, over } = project(i, x, z, spot);
      if (over > 8) return landAt(x, z);
      const hw = mixAt(half, s);
      const e = Math.abs(d) - hw;
      const last = mixAt(room[d > 0 ? 1 : 0], s) - hw;
      if (e >= last) return landAt(x, z);
      const c = clamp(d, -hw - 1, hw + 1);
      let y = roadY(s) + mixAt(bank, s) * c - 0.03 * (Math.min(1, Math.abs(d) / hw) ** 2);
      if (e > 0) {
        const a = mixAt(ditch, s);
        const b = mixAt(heap, s);
        if (a > 0 && e < 3) y -= a * 0.38 * Math.sin((Math.PI * e) / 3) ** 2;
        if (b > 0) y += b * 0.62 * smooth(0, 1.5, e) * (1 - smooth(3, 7, e));
      }
      const w = Math.max(smooth(Math.min(2.4, last * 0.35), last, e), over > 0 ? smooth(0, 8, over) : 0);
      return w > 0 ? lerp(y, landAt(x, z), w) : y;
    }

    // ---- what a point is made of
    const stage = {
      id: def.id, name: def.name, def, closed, n, length: closed ? n : n - 1,
      px, py, pz, tx, tz, k: K, half, room, styles, pads,
      minX, minZ, maxX, maxZ, gw, gh, grid: GRID, land, away, owner,
      sections, within,
      override: null,
      weather: 'clear',
      trees: [], notes: [],
    };
    /** Two surfaces blended, as the weather has left them. */
    function blend(out, a, b, t) {
      if (WEATHER[stage.weather].wet) {
        a = SURFACES[IN_RAIN[a.id]] || a;
        b = SURFACES[IN_RAIN[b.id]] || b;
      }
      return Rally.blend(out, a, b, t);
    }
    const laid = (p) => (stage.override ? SURFACES[stage.override] : SURFACES[p]);
    function beside(i) {
      const o = stage.override;
      if (o) return SURFACES[BESIDE[o] || 'grass'];
      return SURFACES[i < 0 ? 'grass' : styles[i].verge];
    }
    /** What the road itself is made of at a point: two surfaces and how much of the second (0 to 1), as they were laid. */
    const made = { a: null, b: null, t: 0 };
    function madeOf(i, x, z) {
      made.t = 0;
      if (i < 0) i = owner[clamp(Math.round((z - minZ) / GRID), 0, gh - 1) * gw + clamp(Math.round((x - minX) / GRID), 0, gw - 1)];
      if (stage.override) made.a = made.b = SURFACES[stage.override];
      else if (pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 25)) made.a = made.b = SURFACES.hardpack;
      else {
        made.a = made.b = from[i];
        if (mix[i] > 0) {
          made.b = to[i];
          made.t = smooth(0.2, 0.8, mix[i] + noise(x / 2.3, z / 2.3) * 0.3);
        } else if (patchy[i] > 0.02 && styles[i].patch) {
          made.b = SURFACES[styles[i].patch];
          made.t = smooth(0.05, 0.3, noise(x / 6.5 + 40, z / 6.5) * 0.8 + patchy[i] - 0.42);
        }
      }
      return made;
    }
    /** Fill `out` with the surface at a point: a blend of two. */
    function surfaceAt(i, x, z, out) {
      for (const p of pads) {
        const d = p.r - Math.hypot(x - p.x, z - p.z);
        if (d > -0.4) return dress(laid('hardpack'), 9, 99, x, z, out, smooth(0.4, -0.4, d), beside(i));
      }
      if (i < 0) {
        const g = clamp(Math.round((z - minZ) / GRID), 0, gh - 1) * gw + clamp(Math.round((x - minX) / GRID), 0, gw - 1);
        const v = beside(owner[g]);
        return blend(out, v, v, 0);
      }
      const { s, d, over } = project(i, x, z, spot);
      const hw = mixAt(half, s);
      const ragged = noise(x / 1.6, z / 1.6) * 0.22;
      const verge = smooth(-0.25, 0.3, Math.max(over > 0 ? over - 1 : -9, Math.abs(d) - hw) + ragged);
      const o = stage.override;
      let main = from[i];
      if (o) main = SURFACES[o];
      else if (verge <= 0) {
        const { a, b, t } = madeOf(i, x, z);
        if (t > 0 && t < 1) return blend(out, a, b, t);
        if (t >= 1) main = b;
      } else if (mix[i] > 0.5) main = to[i];
      return dress(main, d, hw, x, z, out, verge, beside(i));
    }
    /** Gravel is not even: wheels sweep two hard tracks, and the loose stuff lies between them and along the edges. */
    function dress(main, d, hw, x, z, out, verge, side) {
      if (verge > 0) return blend(out, main, side, verge);
      const q = Math.abs(d);
      if (hw < 90 && main === SURFACES.gravel) {
        const off = (q - 0.82 + noise(x / 9, z / 9) * 0.12) / 0.4;
        return blend(out, main, SURFACES.hardpack, 0.5 * Math.exp(-off * off));
      }
      if (hw < 90 && main === SURFACES.hardpack) return blend(out, main, SURFACES.gravel, 0.8 * smooth(hw - 1, hw - 0.1, q));
      return blend(out, main, main, 0);
    }

    /** Everything a wheel needs to know about the ground under it. */
    function ground(x, z, out) {
      const i = nearest(x, z);
      const h = shapeAt(i, x, z);
      const e = 0.3;
      const hx = shapeAt(i < 0 ? -1 : settle(i, x + e, z), x + e, z);
      const hz = shapeAt(i < 0 ? -1 : settle(i, x, z + e), x, z + e);
      const l = Math.sqrt((h - hx) * (h - hx) + (h - hz) * (h - hz) + e * e);
      out.nx = (h - hx) / l;
      out.nz = (h - hz) / l;
      out.ny = e / l;
      surfaceAt(i, x, z, out.surface);
      out.h = h;
      out.i = i;
      return out;
    }
    ground.long = (x, z, out) => long(x, z, out.surface.rough);
    ground.short = sections.length ? (x, z, out) => short(x, z, out.surface.rough) + built(out.i, x, z) : (x, z, out) => short(x, z, out.surface.rough);
    const under = { surface: Rally.blankSurface() };
    function fineAt(i, x, z) {
      surfaceAt(i, x, z, under.surface);
      return bumps(x, z, under.surface.rough) + built(i, x, z);
    }

    function locate(x, z) {
      const i = nearest(x, z);
      if (i < 0) return { i: -1, s: -1, d: Infinity };
      return { ...project(i, x, z, spot) };
    }
    function at(s) {
      const q = closed ? ((s % n) + n) % n : clamp(s, 0, n - 1);
      const i = Math.floor(q);
      const j = wrap(i + 1);
      const t = q - i;
      return {
        s: q, x: lerp(px[i], px[j], t), y: roadY(q), z: lerp(pz[i], pz[j], t),
        heading: Math.atan2(-tz[i], tx[i]), k: mixAt(K, q), half: mixAt(half, q),
      };
    }

    // ---- trees, and finding the ones near the car
    {
      const rnd = dice(def.seed);
      for (let r = 1; r < gh - 1; r++) {
        for (let c = 1; c < gw - 1; c++) {
          const g = r * gw + c;
          const d = away[g];
          const roll = rnd();
          const [a, b, size] = [rnd(), rnd(), rnd()];
          if (d > 95) continue;
          const density = styles[owner[g]].trees * (d > 45 ? 0.45 : 1);
          if (roll > density * (0.55 + 0.6 * noise((c * GRID) / 40, (r * GRID) / 40))) continue;
          const x = minX + (c + a - 0.5) * GRID;
          const z = minZ + (r + b - 0.5) * GRID;
          const i = nearest(x, z);
          if (i >= 0 && Math.abs(project(i, x, z, spot).d) < half[i] + 3.6 + size * 2) continue;
          if (pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 12)) continue;
          stage.trees.push({ x, z, y: shapeAt(i, x, z), r: 0.2 + size * 0.16, h: 6 + size * 6 });
        }
      }
    }
    // The forest behind them, from where a road ends to the hills. It has its own dice, so the trees above stay where they
    // are. All of it is solid: a car that leaves the road far enough finds it. So it starts further away than a car that
    // runs wide usually gets (20 m from the middle).
    {
      const rnd = dice(def.seed + 500);
      const { from, thick } = { from: 23, thick: 1, ...def.forest };
      for (let r = 2; r < gh - 2; r++) {
        for (let c = 2; c < gw - 2; c++) {
          const d = away[r * gw + c];
          const [roll, a, b, size] = [rnd(), rnd(), rnd(), rnd()];
          if (d < from || d > 190) continue;
          const x = minX + (c + a - 0.5) * GRID;
          const z = minZ + (r + b - 0.5) * GRID;
          const cold = styles[owner[r * gw + c]].verge === 'drift' ? 0.12 : 0;
          if (roll > thick * 0.62 * (noise(x / 46, z / 46) * 0.5 + 0.5 + (d - 20) / 60 - cold)) continue;
          if (pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 25)) continue;
          const i = nearest(x, z);
          if (i >= 0 && Math.abs(project(i, x, z, spot).d) < 20) continue;
          stage.trees.push({ x, z, y: shapeAt(i, x, z), r: 0.2 + size * 0.16, h: 8 + size * 7.5, back: true });
        }
      }
    }
    const wood = new Map();
    const key = (c, r) => r * 4096 + c;
    for (const t of stage.trees) {
      const id = key(Math.floor((t.x - minX) / 12), Math.floor((t.z - minZ) / 12));
      if (!wood.has(id)) wood.set(id, []);
      wood.get(id).push(t);
    }
    const found = [];
    function obstacles(x, z) {
      found.length = 0;
      const c = Math.floor((x - minX) / 12);
      const r = Math.floor((z - minZ) / 12);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const t of wood.get(key(c + i, r + j)) || []) found.push(t);
      return found;
    }

    stage.notes = notes(stage, crest);
    const cornerAt = new Int16Array(n).fill(-1); // the note of the corner that each metre belongs to
    stage.notes.forEach((q, j) => {
      if (q.type === 'corner') for (let i = q.s; i <= Math.min(q.end, n - 1); i++) cornerAt[i] = j;
    });

    /**
     * How fast the car may go at metre s and still slow down for every corner ahead, with its own brakes and grip, on this
     * ground. Returns { speed, note }: metres a second (Infinity when nothing is near), and the corner that decides it.
     */
    const pace = { speed: Infinity, note: null };
    function paceAt(car, s) {
      Object.assign(pace, { speed: Infinity, note: null });
      const start = Math.floor(s);
      const late = car.speed * WARN.late;
      let room = 0; // speed² that the brakes take away between here and there
      for (let far = 0; far < WARN.sight; far++) {
        const i = closed ? wrap(start + far) : start + far;
        if (i >= n) break;
        const { a, b, t } = madeOf(i, px[i], pz[i]);
        const mu = Math.min(laidMu(a), t > 0 ? laidMu(b) : Infinity);
        if (cornerAt[i] >= 0) {
          const side = mu * Math.min(car.holds(mu, 0), car.holds(mu, 1)) * (far < late ? WARN.inside : WARN.corner) * 9.81;
          const most = side / Math.max(Math.abs(K[i]), 1e-4) + room;
          if (most < pace.speed) {
            pace.speed = most;
            pace.note = stage.notes[cornerAt[i]];
          }
        }
        if (far >= late) room += 2 * 9.81 * Math.max(0.02, mu * car.brakes.bite * WARN.brake + (py[wrap(i + 1)] - py[i]) * (closed || i < n - 1));
      }
      pace.speed = Math.sqrt(pace.speed);
      return pace;
    }
    const laidMu = (q) => (WEATHER[stage.weather].wet && SURFACES[IN_RAIN[q.id]] ? SURFACES[IN_RAIN[q.id]] : q).mu;
    return Object.assign(stage, { ground, locate, at, obstacles, nearest, shapeAt, fineAt, surfaceAt, madeOf, landAt, crest, paceAt });
  }

  // ---------------------------------------------------------------- pace notes
  // Corners are numbered the usual way: 1 is the tightest, 6 is nearly straight.
  const GRADES = [[17, 1], [29, 2], [44, 3], [68, 4], [115, 5], [230, 6]];
  function notes(stage, crest) {
    const { n, k, closed } = stage;
    const list = [];
    let i = 0;
    while (i < n) {
      if (Math.abs(k[i]) < 1 / 260) {
        i++;
        continue;
      }
      const sign = Math.sign(k[i]);
      const s = i;
      let turn = 0;
      let tight = 0;
      let quiet = 0;
      while (i < n && quiet < 8) {
        if (Math.sign(k[i]) !== sign && Math.abs(k[i]) > 1 / 260) break;
        quiet = Math.abs(k[i]) < 1 / 260 ? quiet + 1 : 0;
        turn += k[i];
        tight = Math.max(tight, Math.abs(k[i]));
        i++;
      }
      const angle = Math.abs((turn * 180) / Math.PI);
      const radius = 1 / tight;
      if (angle < 9) continue;
      const grade = (GRADES.find(([r]) => radius < r) || [0, 6])[1];
      list.push({ type: 'corner', s, end: i - quiet, dir: sign, grade, radius, angle, hairpin: grade === 1 && angle > 140, long: (i - quiet - s) > 85 });
    }
    for (const q of stage.sections) list.push({ type: 'rough', s: q.from, end: q.to, name: q.name });
    for (let j = 1; j < n - 1; j++) if (crest[j] > 0.3 && crest[j] >= crest[j - 1] && crest[j] > crest[j + 1]) list.push({ type: 'crest', s: j, end: j + 6, jump: crest[j] >= 0.95 });
    list.sort((a, b) => a.s - b.s);
    return closed ? list : list.filter((q) => q.s < n - 20);
  }

  // ---------------------------------------------------------------- the co-driver's warning
  // When the note of a corner turns red: brake now, or you will not make it.
  const WARN = {
    sight: 260, // metres ahead that count
    late: 0.5, // seconds between seeing it and having the brakes on
    brake: 0.85, // share of the grip that a driver gets out of the brakes on a real road
    corner: 0.85, // share of the grip that a corner ahead may ask for
    inside: 1.05, // the same once the car is as good as in it. Braking late is no help then, so only when it is really needed
    off: 0.97, // it stays red until the car goes this share of the speed that would be just right
  };
  /** look(stage, car, s) returns the note to brake for, or null. It remembers, so that it does not flicker. */
  function makeWarning() {
    let on = null;
    return {
      look(stage, car, s) {
        const i = Math.max(0, Math.floor(s));
        const forward = s >= 0 && car.vx * stage.tx[i] + car.vz * stage.tz[i] > 3;
        const { speed, note } = forward ? stage.paceAt(car, s) : { speed: Infinity, note: null };
        if (car.speed > speed) on = note;
        else if (on && (note !== on || car.speed < speed * WARN.off)) on = null;
        return on;
      },
    };
  }

  Object.assign(Rally, { STAGES, ROUGH, WEATHER, WARN, makeWarning, makeStage, noise, dice, bumps, longBumps: long, shortBumps: short });
})();
