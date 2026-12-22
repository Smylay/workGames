// Throughput: the town and the rules. Plain script: adds WorkGames.throughput.createCity().
//
// Places (offices, shops, factories...) pop up on their own and want a road to the county road.
// Homes fill in along the player's roads to staff them. Everyone drives. Wasted time in queues
// fills the gridlock meter; a full meter that isn't relieved ends the run.
//
// One season is one day on the clock: a morning rush out, an evening rush back. Four make a year.
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { mulberry32, makeNoise, clamp, ss, along, nearest, segDist, curveOf, halfOf } = TP;

  const FULL = { x: 1700, y: 1150 }; // half-size of the finished map
  const START = { x: 640, y: 440 };
  const DAY = 90; // seconds in a season at normal speed
  const STUB = 46; // the drive from a place's door to where your road joins
  const GROW_YEARS = 7;
  TP.DAY = DAY;
  TP.FULL = FULL;

  // The knobs for difficulty live together here.
  const RULES = {
    grant0: 55000,
    grant: (year) => 70000 + 16000 * year, // paid at the start of each year after the first
    tax: 30, // per trip that gets there, paid each season
    grace: 75, // seconds before an unconnected place starts to count
    drives: 0.38, // share of days a worker takes the car
    errands: 0.5, // shoppers and lorries, against the figures in PLACES
    firstPop: 42,
    popEvery: (t) => clamp(72 - (t - 1800) / 45, 26, 72), // steady for half an hour, then faster and faster
    places: (years) => 4.5 + 2.35 * years, // about how many there are by then
    jamBase: 5,
    jamPerCar: 0.045,
    fill: 75, // seconds for the meter to fill when queues are at twice the limit
    drain: 50,
    countdown: 45,
  };
  TP.RULES = RULES;
  TP.PACE = { gentle: 0.72, standard: 1, rush: 1.35 };

  // r: footprint radius. jobs / visits / loads: per day at size 1. More with each size.
  TP.PLACES = {
    office: { name: 'Office', r: 27, jobs: 9, visits: 0, loads: 0 },
    shop: { name: 'Shops', r: 24, jobs: 5, visits: 7, loads: 0 },
    school: { name: 'School', r: 31, jobs: 5, visits: 11, loads: 0 },
    factory: { name: 'Factory', r: 34, jobs: 10, visits: 0, loads: 5 },
    depot: { name: 'Depot', r: 31, jobs: 5, visits: 0, loads: 8 },
    farm: { name: 'Farm', r: 31, jobs: 3, visits: 0, loads: 2 },
    lake: { name: 'Lakeside inn', r: 25, jobs: 4, visits: 5, loads: 0 },
    green: { name: 'Village green', r: 30, jobs: 2, visits: 5, loads: 0 },
  };
  const SIZE = [0, 0.75, 1.5, 2.5];

  TP.SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
  TP.EVENTS = [
    { id: 'fair', name: 'Spring fair', note: 'Everyone heads for the village green.', needs: 'green' },
    { id: 'lake', name: 'Lakeside summer', note: 'Crowds drive out to the lakeside inn.', needs: 'lake' },
    { id: 'harvest', name: 'Harvest', note: 'Slow lorries pour out of the farms.', needs: 'farm' },
    { id: 'snow', name: 'Snow', note: 'Everyone drives slower and brakes earlier.', needs: null },
  ];

  TP.MAPS = {
    river: { name: 'Willow Bend', note: 'One river, winding through the middle.' },
    lakes: { name: 'Three Meres', note: 'Lakes to build around, or across.' },
    coast: { name: 'Gull Bay', note: 'The sea on one side. No way round.' },
    hills: { name: 'High Fell', note: 'Dry land, but the hills cost more to build on.' },
  };

  // ------------------------------------------------------------------ the land
  /** water(x, y): distance from the shore, negative in water. hill(x, y): height, 0 near water. */
  const lands = new Map(); // the last few, because working one out takes a moment
  TP.makeLand = function (map, seed) {
    const key = map + seed;
    if (!lands.has(key)) {
      if (lands.size > 3) lands.delete(lands.keys().next().value);
      lands.set(key, layLand(map, seed));
    }
    return lands.get(key);
  };
  function layLand(map, seed) {
    const rand = mulberry32(seed);
    const noise = makeNoise(rand);
    const flip = rand() < 0.5 ? -1 : 1;
    const parts = []; // functions returning a signed distance
    if (map === 'river') {
      const off = (rand() - 0.5) * 240;
      const w = 33 + rand() * 9;
      const p1 = rand() * 6;
      const mid = (x) => flip * (off + 150 * Math.sin(x / 330 + p1) + 80 * Math.sin(x / 150 + p1 * 2)) + noise.at(x / 110, 3.3) * 32;
      const pts = [];
      for (let x = -2000; x <= 2000; x += 16) pts.push({ x, y: mid(x), w: w * (1 + 0.35 * noise.at(x / 130, 9.1)) });
      parts.push((x, y) => {
        let d = Infinity;
        const i0 = clamp(Math.floor((x + 2000) / 16) - 14, 0, pts.length - 2);
        for (let i = i0; i < Math.min(pts.length - 1, i0 + 29); i++) d = Math.min(d, segDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) - pts[i].w);
        return d;
      });
    } else if (map === 'coast') {
      const at = 250 + rand() * 80;
      const p1 = rand() * 6;
      parts.push((x, y) => at + 95 * Math.sin(x / 420 + p1) + 45 * Math.sin(x / 170 + p1 * 3) + noise.at(x / 80, y / 80) * 22 - y * flip);
      const ix = (rand() - 0.5) * 640;
      parts.push((x, y) => {
        const yy = y * flip;
        const t = clamp((at - yy) / 380, 0, 1);
        return yy < at - 380 ? Math.hypot(x - ix - 60 * Math.sin(3), yy - at + 380) - 8 : Math.abs(x - ix - 60 * Math.sin(t * 3)) - 36 * (1 - t) - 8;
      });
    }
    if (map === 'lakes' || map === 'hills') {
      const n = map === 'lakes' ? 13 : 6;
      const got = [];
      for (let tries = 0; got.length < n && tries < 700; tries++) {
        const near = got.length < 3 && map === 'lakes';
        const x = (rand() - 0.5) * (near ? 1080 : FULL.x * 1.85);
        const y = (rand() - 0.5) * (near ? 740 : FULL.y * 1.85);
        const r = map === 'lakes' ? 58 + rand() * 72 : 38 + rand() * 34;
        if (Math.hypot(x, y) < r + 105 || got.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + 150)) continue;
        got.push({ x, y, r, k: 0.6 + rand() * 0.5, a: rand() * 3 });
      }
      for (const q of got)
        parts.push((x, y) => {
          const c = Math.cos(q.a);
          const s = Math.sin(q.a);
          const u = (x - q.x) * c + (y - q.y) * s;
          const v = (-(x - q.x) * s + (y - q.y) * c) / q.k;
          return (Math.hypot(u, v) - q.r) * (0.5 + q.k / 2) + noise.at(x / 46, y / 46) * 15;
        });
    }
    const rawWater = (x, y) => {
      let d = Infinity;
      for (const f of parts) d = Math.min(d, f(x, y));
      return d;
    };
    const tall = map === 'hills' ? 46 : 24;
    const steep = map === 'hills' ? 0.1 : 0.06; // no slope is steeper than this, so any of it can take a road
    const cut = map === 'hills' ? -0.12 : 0.02;
    const rough = (x, y) => noise.at(x / 760 + 11, y / 760 + 5) * 0.75 + noise.at(x / 380 + 20, y / 380 + 8) * 0.25;
    const rawHill = (x, y, w, n) => {
      const mid = ss(120, 340, Math.hypot(x, y * 1.2)); // the start is flat
      return tall * ss(cut, 0.42, n) * ss(18, 110, w) * mid;
    };
    // Sample once on a grid; everything else reads the grid.
    const C = 10;
    const M = 260; // land drawn beyond the map
    const gw = Math.round((FULL.x + M) / C) * 2 + 1;
    const gh = Math.round((FULL.y + M) / C) * 2 + 1;
    const ox = (-(gw - 1) / 2) * C;
    const oy = (-(gh - 1) / 2) * C;
    const wat = new Float32Array(gw * gh);
    const hil = new Float32Array(gw * gh);
    // Working these out is slow, so do it on a loose grid first and only take care near a shore.
    const loose = (f, k) => {
      const w = Math.ceil(gw / k) + 1;
      const g = [];
      for (let j = 0; j * k < gh + k; j++) for (let i = 0; i < w; i++) g.push(f(ox + i * k * C, oy + j * k * C));
      return (i, j, sure) => {
        const p = Math.floor(i / k);
        const q = Math.floor(j / k) * w + p;
        const a = g[q];
        const b = g[q + 1];
        const c = g[q + w];
        const d = g[q + w + 1];
        if (sure && !(Math.min(a, b, c, d) > sure || Math.max(a, b, c, d) < -sure)) return null;
        const s = (i % k) / k;
        const t = (j % k) / k;
        return (a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t;
      };
    };
    const wideWater = loose((x, y) => Math.min(rawWater(x, y), 400), 4);
    const wideHill = loose(rough, 2);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const x = ox + i * C;
        const y = oy + j * C;
        const near = wideWater(i, j, 75);
        const w = near == null ? Math.min(rawWater(x, y), 400) : near;
        wat[j * gw + i] = w;
        hil[j * gw + i] = rawHill(x, y, w, wideHill(i, j));
      }
    }
    settleHills(hil, wat, gw, gh, steep * C);
    // The calm version of the land that bridges and tunnels follow.
    const over = calm(hil, gw, gh, 1);
    const under = calm(hil, gw, gh, -1);
    const read = (g) => (x, y) => {
      const u = clamp((x - ox) / C, 0, gw - 1.001);
      const v = clamp((y - oy) / C, 0, gh - 1.001);
      const i = Math.floor(u);
      const j = Math.floor(v);
      const s = u - i;
      const t = v - j;
      const k = j * gw + i;
      return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + gw] * (1 - s) + g[k + gw + 1] * s) * t;
    };
    return { map, seed, C, gw, gh, ox, oy, M, wat, hil, water: read(wat), hill: read(hil), over: read(over), under: read(under), noise };
  }
  /** Wear hills down until no two neighbouring points differ by more than `most`, then round them off. */
  function settleHills(h, wat, w, n, most) {
    const pull = (k, j, m) => {
      if (h[k] > h[j] + m) h[k] = h[j] + m;
    };
    const far = most * Math.SQRT2;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (x) pull(k, k - 1, most);
        if (y) pull(k, k - w, most);
        if (x && y) pull(k, k - w - 1, far);
        if (y && x < w - 1) pull(k, k - w + 1, far);
      }
    }
    for (let y = n - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const k = y * w + x;
        if (x < w - 1) pull(k, k + 1, most);
        if (y < n - 1) pull(k, k + w, most);
        if (x < w - 1 && y < n - 1) pull(k, k + w + 1, far);
        if (y < n - 1 && x) pull(k, k + w - 1, far);
      }
    }
    for (let i = 0; i < 2; i++) sweep(h, w, n, 5, 0);
    for (let k = 0; k < w * n; k++) h[k] *= ss(4, 40, wat[k]);
  }
  /** Replace each point with the mean of a square around it, or (up: 1 or -1) with its highest or lowest. */
  function sweep(g, w, n, r, up) {
    const line = new Float32Array(Math.max(w, n) + r * 2);
    const run = (from, step, len) => {
      const all = len + r * 2;
      for (let i = 0; i < all; i++) line[i] = g[from + clamp(i - r, 0, len - 1) * step];
      if (up) {
        // Doubling the stretch each time covers a wide window in a few passes.
        const size = r * 2 + 1;
        let have = 1;
        while (have < size) {
          const by = Math.min(have, size - have);
          for (let i = 0; i < all - have; i++) if ((line[i + by] - line[i]) * up > 0) line[i] = line[i + by];
          have += by;
        }
        for (let i = 0; i < len; i++) g[from + i * step] = line[i];
        return;
      }
      let sum = 0;
      for (let i = 0; i < r * 2; i++) sum += line[i];
      for (let i = 0; i < len; i++) {
        sum += line[i + r * 2];
        g[from + i * step] = sum / (r * 2 + 1);
        sum -= line[i];
      }
    };
    for (let y = 0; y < n; y++) run(y * w, 1, w);
    for (let x = 0; x < w; x++) run(x, w, n);
  }
  /** The land with its dips filled in (up: 1) or its bumps taken off (-1), smoothed: never past the real thing. */
  function calm(h, w, n, up) {
    const g = Float32Array.from(h);
    sweep(g, w, n, 8, up);
    sweep(g, w, n, 4, 0);
    sweep(g, w, n, 4, 0);
    return g;
  }

  // ------------------------------------------------------------------ the city
  /**
   * opts: { map, seed, pace } for a new town or { save } to carry on.
   * hooks: say(kind, data) for things the screen should show; changed() after any road change.
   */
  TP.createCity = function (opts, hooks = {}) {
    const saved = opts.save || null;
    const map = saved ? saved.map : opts.map;
    const seed = saved ? saved.seed : opts.seed >>> 0;
    const pace = saved ? saved.pace : opts.pace || 'standard';
    const push = TP.PACE[pace];
    const land = TP.makeLand(map, seed);
    TP.useLand(land);
    const rand = mulberry32((saved ? saved.rs : seed) ^ 0x5bd1e995);
    const say = (kind, data) => hooks.say && hooks.say(kind, data);

    const city = { map, seed, pace, land, time: 0, plan: null, sim: null, places: [], homes: [], workers: [], visits: [], exits: [], granted: RULES.grant0, tax: 0, trips: 0, loads: 0, meter: 0, flow: 1, jam: 0, limit: RULES.jamBase, alarm: 0, over: false, value: 0, peak: 0, nextId: 1, nextPop: RULES.firstPop, popNo: 0, undo: [], bounds: { ...START } };

    const pick = (list) => list[Math.floor(rand() * list.length)];
    const yearOf = (t) => Math.floor(t / (DAY * 4));
    city.clock = () => {
      const day = Math.floor(city.time / DAY);
      return { day, season: day % 4, year: Math.floor(day / 4) + 1, phase: city.time / DAY - day };
    };
    const boundsAt = (year) => {
      const k = clamp(year / GROW_YEARS, 0, 1);
      return { x: Math.round((START.x + (FULL.x - START.x) * k) / 40) * 40, y: Math.round((START.y + (FULL.y - START.y) * k) / 40) * 40 };
    };

    // ================================================================ what the road tools may do
    const env = {
      ground(x, y, r) {
        if (Math.abs(x) > city.bounds.x - r - 2 || Math.abs(y) > city.bounds.y - r - 2) return 'out';
        if (land.water(x, y) < 1) return 'water';
        return land.hill(x, y) > 7 ? 'hill' : 'land';
      },
      blocked(x, y, r, S) {
        for (const p of city.places) {
          if (S && S.a === p.join) continue;
          if (Math.hypot(p.x - x, p.y - y) < TP.PLACES[p.type].r + r) return `${TP.PLACES[p.type].name} in the way`;
        }
        return null;
      },
    };
    city.env = env;
    city.cash = () => city.granted - city.value;

    // ================================================================ roads change
    /** Put a new plan in force: price it, move traffic over, and rehouse anyone in the way. */
    function setPlan(plan) {
      const was = city.plan;
      city.plan = plan;
      city.value = TP.planCost(plan, env);
      if (city.sim) city.sim.rebuild(plan);
      if (was) {
        let gone = 0;
        for (const h of city.homes.slice()) if (!reseat(h, was)) gone++;
        if (gone) say('moved', { n: gone });
      }
      relink();
      if (hooks.changed) hooks.changed();
    }
    /** Try an edit made by a TP function. Returns null when done, or the reason it can't be. */
    city.edit = function (result) {
      if (result.why) return result.why;
      const cost = TP.planCost(result.plan, env);
      if (cost > city.value && cost > city.granted) return `You need £${(cost - city.granted).toLocaleString('en-GB')} more`;
      city.undo.push(city.plan);
      if (city.undo.length > 40) city.undo.shift();
      setPlan(result.plan);
      return null;
    };
    city.priceOf = (result) => (result.why ? null : TP.planCost(result.plan, env) - city.value);
    city.undoLast = function () {
      const plan = city.undo[city.undo.length - 1];
      if (!plan) return 'Nothing to undo';
      for (const id in plan.s) {
        const S = plan.s[id];
        if (S.free || S.lv < 0) continue;
        const pl = curveOf(plan, S);
        for (const p of city.places) if (nearest(pl, p.x, p.y).d < TP.PLACES[p.type].r + halfOf(S)) return "Can't undo: something has been built there since";
      }
      if (TP.planCost(plan, env) > city.granted) return "Can't undo: not enough money to put that back";
      city.undo.pop();
      setPlan(plan);
      return null;
    };
    /** Roads the town adds itself. They go into the undo steps too, so undo can't lose them. */
    function addFree(change) {
      const plan = TP.copyPlan(city.plan);
      change(plan);
      for (const p of city.undo) change(p);
      setPlan(plan);
    }

    // ================================================================ the county road
    function countyRoad(k, side) {
      // side: 0 west, 1 east, 2 north, 3 south. It runs in from the edge at a dry spot.
      const flat = side < 2;
      const sgn = side % 2 ? 1 : -1;
      const reach = flat ? FULL.x : FULL.y;
      const span = flat ? 220 : 400;
      let best = null;
      for (let i = 0; i < 60; i++) {
        const off = (rand() * 2 - 1) * span;
        // The first road's loose end is where the whole town starts, so it has to be well clear of water.
        const inner = k === 0 ? (flat ? START.x : START.y) * 0.38 / reach : 0.62;
        let wet = k === 0 && land.water(flat ? sgn * reach * inner : off, flat ? off : sgn * reach * inner) < 45 ? 30 : 0;
        for (let q = inner; q <= 1.0; q += 0.03) {
          const x = flat ? sgn * reach * q : off;
          const y = flat ? off : sgn * reach * q;
          if (land.water(x, y) < 16) wet += q < 0.6 ? 5 : 1;
          wet += land.hill(x, y) > 9 ? 0.3 : 0;
        }
        const score = wet + Math.abs(off) / 900;
        if (!best || score < best.score) best = { score, off };
      }
      return { id: k, side, off: best.off, stage: 0 };
    }
    const exitAt = (e, b) => {
      const flat = e.side < 2;
      const sgn = e.side % 2 ? 1 : -1;
      return { x: flat ? sgn * b.x : e.off, y: flat ? e.off : sgn * b.y };
    };
    function openExit(k, side) {
      const e = countyRoad(k, side);
      const b = city.bounds;
      const out = exitAt(e, b);
      const len = k === 0 ? Math.max(b.x * 0.62, 200) : 220;
      const flat = side < 2;
      const sgn = side % 2 ? 1 : -1;
      const end = { x: flat ? out.x - sgn * len : out.x, y: flat ? out.y : out.y - sgn * len };
      // Later exits only open where nothing is in the way.
      if (k) {
        for (let q = 0; q <= 1; q += 0.1) {
          const x = out.x + (end.x - out.x) * q;
          const y = out.y + (end.y - out.y) * q;
          if (land.water(x, y) < 14 || env.blocked(x, y, 20) || roadGap(x, y) < 40) return false;
        }
      }
      city.exits.push({ ...e, node: `x${k}_0`, x: out.x, y: out.y });
      addFree((plan) => {
        plan.n[`x${k}_0`] = { x: out.x, y: out.y, fix: 'exit' };
        plan.n[`x${k}_e`] = { x: end.x, y: end.y, fix: 'join' };
        plan.s[`x${k}_0`] = line(plan, `x${k}_0`, `x${k}_e`, { f: 1, r: 1, free: 'county' });
      });
      return true;
    }
    function line(plan, a, b, extra) {
      const A = plan.n[a];
      const B = plan.n[b];
      return { a, b, c1: { x: A.x + (B.x - A.x) / 3, y: A.y + (B.y - A.y) / 3 }, c2: { x: A.x + ((B.x - A.x) * 2) / 3, y: A.y + ((B.y - A.y) * 2) / 3 }, lv: 0, ...extra };
    }
    function growMap() {
      const old = city.bounds;
      const b = boundsAt(yearOf(city.time));
      if (b.x === old.x) return;
      city.bounds = b;
      const moves = [];
      for (const e of city.exits) {
        const p = exitAt(e, b);
        e.stage++;
        moves.push({ from: e.node, to: `x${e.id}_${e.stage}`, ...p });
        Object.assign(e, { node: `x${e.id}_${e.stage}`, x: p.x, y: p.y });
      }
      addFree((plan) => {
        for (const m of moves) {
          delete plan.n[m.from].fix;
          plan.n[m.from].fix = 'join';
          plan.n[m.to] = { x: m.x, y: m.y, fix: 'exit' };
          plan.s[m.to] = line(plan, m.to, m.from, { f: 1, r: 1, free: 'county' });
        }
      });
    }

    // ================================================================ where things can go
    /** Distance from (x, y) to the edge of the nearest road. */
    function roadGap(x, y, skip) {
      let d = Infinity;
      for (const id in city.plan.s) {
        if (skip && skip === id) continue;
        const S = city.plan.s[id];
        const A = city.plan.n[S.a];
        const B = city.plan.n[S.b];
        // The curve lies inside the box round its control points.
        const bx = Math.max(Math.min(A.x, B.x, S.c1.x, S.c2.x) - x, x - Math.max(A.x, B.x, S.c1.x, S.c2.x), 0);
        const by = Math.max(Math.min(A.y, B.y, S.c1.y, S.c2.y) - y, y - Math.max(A.y, B.y, S.c1.y, S.c2.y), 0);
        if (Math.hypot(bx, by) > d + 20) continue;
        const hit = nearest(curveOf(city.plan, S), x, y);
        const h = S.lv < 0 ? TP.heightOf(city.plan, S, hit.u) : 0;
        if (h < -13) continue; // deep enough to build over
        d = Math.min(d, hit.d - halfOf(S));
      }
      for (const id in city.plan.n) {
        const N = city.plan.n[id];
        const at = N.ctl && N.ctl.type === 'round' ? 42 : 0;
        if (at) d = Math.min(d, Math.hypot(N.x - x, N.y - y) - at);
      }
      for (const id in city.plan.n) {
        const N = city.plan.n[id];
        if (N.ctl && N.ctl.type === 'round') d = Math.min(d, Math.hypot(N.x - x, N.y - y) - TP.ringOf(city.plan, id).outer);
      }
      return d;
    }
    function typeFor() {
      const has = {};
      for (const p of city.places) has[p.type] = (has[p.type] || 0) + 1;
      const c = city.clock();
      const soon = c.day; // seasons passed
      const wet = map !== 'hills';
      if (soon >= 0 && c.phase > 0.55 && !has.lake && wet && c.season === 0) return 'lake';
      if (soon >= 1 && !has.farm) return 'farm';
      if (soon >= 3 && !has.green) return 'green';
      const w = { office: 3.2, shop: 2.4, school: has.school ? 0.7 : 1.6, factory: soon >= 1 ? 2.2 : 0.6, depot: soon >= 4 ? 1.3 : 0, farm: has.farm > 2 ? 0 : 0.5, lake: wet && (has.lake || 0) < 2 ? 0.4 : 0, green: (has.green || 0) < 2 ? 0.3 : 0 };
      const last = city.places.length ? city.places[city.places.length - 1].type : '';
      if (w[last]) w[last] *= 0.35;
      let sum = 0;
      for (const k in w) sum += w[k];
      let q = rand() * sum;
      for (const k in w) if ((q -= w[k]) <= 0) return k;
      return 'office';
    }
    /** Find a spot for a new place: near enough to reach, far enough to need a road. */
    function siteFor(type, near = 0) {
      const r = TP.PLACES[type].r;
      const b = city.bounds;
      let best = null;
      for (let i = 0; i < 420; i++) {
        const x = (rand() * 2 - 1) * (b.x - r - 24);
        const y = (rand() * 2 - 1) * (b.y - r - 24);
        const w = land.water(x, y);
        if (w < r + 6 || (type === 'lake' && w > r + 34)) continue;
        const gap = roadGap(x, y);
        if (gap < r + 26) continue;
        let crowd = Infinity;
        for (const p of city.places) crowd = Math.min(crowd, Math.hypot(p.x - x, p.y - y) - TP.PLACES[p.type].r - r);
        if (crowd < 60) continue;
        if (city.homes.some((h) => Math.hypot(h.x - x, h.y - y) < r + 16)) continue;
        const want = near || 180 + Math.min(170, city.time / 9);
        const score = Math.abs(gap - want) / 130 + Math.max(0, 1 - crowd / 260) + land.hill(x, y) / 16 + rand() * 1.1;
        if (best && score >= best.score) continue;
        // The drive points roughly at the nearest road, on dry flat-ish land.
        const face = facing(x, y, r);
        if (face == null) continue;
        best = { score, x, y, ang: face };
      }
      return best;
    }
    function facing(x, y, r) {
      let to = null;
      let d = Infinity;
      const p = {};
      for (const id in city.plan.s) {
        const S = city.plan.s[id];
        if (S.lv) continue;
        const pl = curveOf(city.plan, S);
        const hit = nearest(pl, x, y);
        if (hit.d < d) {
          d = hit.d;
          along(pl, hit.u, p);
          to = Math.atan2(p.y - y, p.x - x);
        }
      }
      if (to == null) to = rand() * Math.PI * 2;
      // Neat angles look better and leave the player predictable room.
      const base = Math.round(to / (Math.PI / 8)) * (Math.PI / 8);
      for (const off of [0, 1, -1, 2, -2, 3, -3]) {
        const a = base + (off * Math.PI) / 8;
        let ok = true;
        for (let q = r - 6; q <= r + STUB + 30 && ok; q += 9) {
          const px = x + Math.cos(a) * q;
          const py = y + Math.sin(a) * q;
          if (land.water(px, py) < 10 || Math.abs(px) > city.bounds.x - 18 || Math.abs(py) > city.bounds.y - 18) ok = false;
          for (const o of city.places) if (Math.hypot(o.x - px, o.y - py) < TP.PLACES[o.type].r + 12) ok = false;
          if (city.homes.some((h) => Math.hypot(h.x - px, h.y - py) < 17)) ok = false;
        }
        // Leave room for a road to join on: never right beside one that's there already.
        const jx = x + Math.cos(a) * (r + STUB - 8);
        const jy = y + Math.sin(a) * (r + STUB - 8);
        if (ok && roadGap(jx, jy) > TP.MIN_GAP + 6) return a;
      }
      return null;
    }
    /** One of the first two places. The road the tips ask for, from one of the nodes `from`, has to be possible. */
    function firstPlace(type, near, from, base) {
      for (let i = 0; i < 40; i++) {
        const { plan, nextId } = city;
        const p = addPlace(type, near, true);
        if (!p) return null;
        const P = TP.copyPlan(city.plan);
        if (base) Object.assign(P, { n: { ...P.n, ...base.n }, s: { ...P.s, ...base.s }, next: Math.max(P.next, base.next) });
        for (const id of from) {
          const A = { node: id, x: P.n[id].x, y: P.n[id].y };
          const B = { node: p.join, x: P.n[p.join].x, y: P.n[p.join].y };
          const [c1, c2] = TP.autoCurve(P, A, B);
          const road = TP.addRoad(P, { from: A, to: B, c1, c2, lv: 0, f: 1, r: 1 }, env);
          if (road.why || TP.planCost(road.plan, env) - (base ? TP.planCost(base, env) : 0) >= RULES.grant0 * 0.4) continue;
          say('place', { place: p });
          return { p, plan: road.plan };
        }
        city.places.pop();
        city.nextId = nextId;
        setPlan(plan);
      }
      return null;
    }
    function addPlace(type, near, quiet) {
      const at = siteFor(type, near);
      if (!at) return null;
      const id = city.nextId++;
      const T = TP.PLACES[type];
      const ang = at.ang;
      const p = { id, type, x: at.x, y: at.y, ang, size: 1, door: `d${id}`, join: `e${id}`, born: city.time, linked: false, off: 0, due: 0, vis: 0, trucks: 0, seed: Math.floor(rand() * 1e6), parked: 0 };
      city.places.push(p);
      const door = { x: at.x + Math.cos(ang) * (T.r - 8), y: at.y + Math.sin(ang) * (T.r - 8) };
      const join = { x: at.x + Math.cos(ang) * (T.r + STUB - 8), y: at.y + Math.sin(ang) * (T.r + STUB - 8) };
      addFree((plan) => {
        plan.n[p.door] = { ...door, fix: 'door' };
        plan.n[p.join] = { ...join, fix: 'join' };
        plan.s[`v${id}`] = line(plan, p.join, p.door, { f: 1, r: 1, free: 'drive' });
      });
      if (!quiet) say('place', { place: p });
      return p;
    }
    /** Which places the county road can reach, both ways. */
    function relink() {
      const root = city.exits[0];
      if (!root || !city.sim) return;
      for (const p of city.places) {
        const me = { node: p.door };
        const was = p.linked;
        p.linked = city.exits.some((e) => city.sim.reachable(me, { node: e.node }) && city.sim.reachable({ node: e.node }, me));
        if (p.linked && !was) {
          p.off = 0;
          say('linked', { place: p });
        }
      }
    }
    const jobsOf = (p) => Math.round(TP.PLACES[p.type].jobs * SIZE[p.size]);
    city.jobsOf = jobsOf;

    // ================================================================ homes
    const HOME_BACK = 13; // from the kerb to the middle of the house
    function plotAt(seg, d, side) {
      const S = city.plan.s[seg];
      const pl = curveOf(city.plan, S);
      const p = along(pl, d, {});
      const off = halfOf(S) + HOME_BACK;
      return { x: p.x - Math.sin(p.ang) * off * side, y: p.y + Math.cos(p.ang) * off * side, ang: p.ang - (side * Math.PI) / 2, at: { seg, d, side } };
    }
    function plotOk(q, skip) {
      if (Math.abs(q.x) > city.bounds.x - 12 || Math.abs(q.y) > city.bounds.y - 12) return false;
      if (land.water(q.x, q.y) < 11 || roadGap(q.x, q.y) < HOME_BACK - 3) return false;
      for (const p of city.places) if (Math.hypot(p.x - q.x, p.y - q.y) < TP.PLACES[p.type].r + 13) return false;
      for (const h of city.homes) if (h !== skip && Math.hypot(h.x - q.x, h.y - q.y) < 21) return false;
      return true;
    }
    function buildable() {
      const out = [];
      for (const id in city.plan.s) {
        const S = city.plan.s[id];
        if (S.lv || S.mw || S.free === 'drive') continue;
        const len = curveOf(city.plan, S).len;
        if (len > 70) out.push({ id, len });
      }
      return out;
    }
    /** A new home for someone who wants to work at `place`. */
    function addHome(place) {
      const roads = buildable();
      if (!roads.length) return null;
      let sum = 0;
      for (const r of roads) sum += r.len;
      let best = null;
      for (let i = 0; i < 26; i++) {
        let k = rand() * sum;
        let road = roads[0];
        for (const r of roads) {
          road = r;
          if ((k -= r.len) <= 0) break;
        }
        const d = 30 + Math.round((rand() * (road.len - 60)) / 4) * 4;
        const q = plotAt(road.id, d, rand() < 0.5 ? 1 : -1);
        if (!plotOk(q)) continue;
        // Close to work, but not too choosy: long commutes make the traffic.
        const far = Math.hypot(place.x - q.x, place.y - q.y);
        const next = city.homes.some((h) => Math.hypot(h.x - q.x, h.y - q.y) < 30) ? 0.25 : 0; // streets fill up neatly
        const score = rand() * 1.3 - far / 1000 + next - land.hill(q.x, q.y) / 40;
        if (!best || score > best.score) best = { score, q };
      }
      if (!best) return null;
      const { q } = best;
      if (!city.sim.reachable(q.at, { node: place.door }) || !city.sim.reachable({ node: place.door }, q.at)) return null;
      const year = city.clock().year;
      const big = year > 2 && rand() < 0.1 * (year - 2);
      const h = { id: city.nextId++, x: q.x, y: q.y, ang: q.ang, at: q.at, cars: big ? 4 : rand() < 0.35 ? 3 : 2, big, seed: Math.floor(rand() * 1e6), born: city.time };
      city.homes.push(h);
      say('home', { home: h });
      return h;
    }
    /** After a road change: is this home still beside a road? Move its address, or clear it away. */
    function reseat(h, was) {
      const plan = city.plan;
      let at = null;
      const f = TP.follow(was, plan, h.at.seg, h.at.d);
      const tryRoad = (seg) => {
        const S = plan.s[seg];
        if (!S || S.lv || S.mw || S.free === 'drive') return null;
        const pl = curveOf(plan, S);
        const hit = nearest(pl, h.x, h.y);
        const gap = hit.d - halfOf(S);
        if (gap < 7 || gap > 27 || hit.u < 14 || hit.u > pl.len - 14) return null;
        const p = along(pl, hit.u, {});
        const side = (h.x - p.x) * -Math.sin(p.ang) + (h.y - p.y) * Math.cos(p.ang) > 0 ? 1 : -1;
        return { seg, d: hit.u, side, gap };
      };
      if (f) at = tryRoad(f.seg);
      if (!at) for (const id in plan.s) {
        const q = tryRoad(id);
        if (q && (!at || q.gap < at.gap)) at = q;
      }
      if (at && roadGap(h.x, h.y) >= 6) {
        h.at = { seg: at.seg, d: at.d, side: at.side };
        return true;
      }
      dropHome(h);
      return false;
    }
    function dropHome(h) {
      city.homes.splice(city.homes.indexOf(h), 1);
      for (const w of city.workers.slice()) if (w.home === h) quit(w);
      for (const v of city.visits) if (v.home === h) v.home = null;
      say('homegone', { home: h });
    }
    function quit(w) {
      const i = city.workers.indexOf(w);
      if (i >= 0) city.workers.splice(i, 1);
      w.gone = true;
    }

    // ================================================================ people
    const homeSpot = (w) => (w.home.node ? { node: w.home.node } : w.home.at);
    function hire(home, place) {
      const c = city.clock();
      const out = 0.1 + 0.36 * ((rand() + rand()) / 2); // leaves home at this time of day
      const w = { home, place, st: 'home', out, back: out + 0.36 + rand() * 0.12, due: 0, held: 0 };
      w.due = c.phase < out ? (c.day + out) * DAY : city.time + 1 + rand() * 6;
      if (c.phase > 0.72) w.due = (c.day + 1 + out) * DAY;
      city.workers.push(w);
      return w;
    }
    function staff() {
      const open = [];
      const used = new Map();
      for (const w of city.workers) used.set(w.place, (used.get(w.place) || 0) + 1);
      for (const p of city.places) {
        const n = p.linked ? jobsOf(p) - (used.get(p) || 0) : 0;
        for (let i = 0; i < n; i++) open.push(p);
      }
      city.open = open.length;
      if (!open.length) return;
      const place = pick(open);
      // One in seven drives in from out of town.
      if (rand() < 0.14 && city.exits.length) {
        const e = pick(city.exits);
        if (city.sim.reachable({ node: e.node }, { node: place.door })) return void hire(e, place);
      }
      const h = addHome(place);
      if (!h) {
        city.full = (city.full || 0) + 1;
        // No free plots: they commute from out of town instead.
        if (city.full > 6 && city.exits.length) {
          hire(pick(city.exits), place);
          city.full = 0;
        }
        return;
      }
      city.full = 0;
      hire(h, place);
      open.splice(open.indexOf(place), 1);
      // The rest of the household works all over town.
      for (let i = 1; i < h.cars && open.length; i++) {
        const p = pick(open);
        open.splice(open.indexOf(p), 1);
        if (city.sim.reachable(h.at, { node: p.door })) hire(h, p);
      }
    }
    function people() {
      const c = city.clock();
      let held = 0;
      for (const w of city.workers.slice()) {
        if (w.gone || (w.st !== 'home' && w.st !== 'work') || city.time < w.due) continue;
        const going = w.st === 'home';
        const from = going ? homeSpot(w) : { node: w.place.door };
        const to = going ? { node: w.place.door } : homeSpot(w);
        const v = city.sim.send('car', from, to, { w });
        if (typeof v === 'object') {
          w.st = going ? 'out' : 'back';
          w.held = 0;
        } else {
          w.due = city.time + (v === 'wait' ? 0.6 + rand() * 0.8 : 4 + rand() * 4);
          w.held += v === 'wait' ? 1 : 0.5;
          if (v === 'noway' && w.held > 12) quit(w); // gives up and finds another job
          else if (w.held > 9) held++;
        }
      }
      city.held = held;
      // Shoppers, pupils, day trippers and lorries.
      for (const p of city.places) {
        if (!p.linked) continue;
        const T = TP.PLACES[p.type];
        const ev = city.event();
        const boost = !ev.on ? 1 : (ev.id === 'fair' && p.type === 'green') || (ev.id === 'lake' && p.type === 'lake') ? 3.5 + ev.year * 0.9 : 1;
        const haul = ev.on && ev.id === 'harvest' && p.type === 'farm' ? 4 + ev.year : 1;
        const day = c.phase > 0.14 && c.phase < 0.86 ? 1.4 : 0.12;
        const early = p.type === 'school' ? (c.phase > 0.12 && c.phase < 0.42 ? 2.4 : 0.3) : 1;
        const vis = (T.visits * SIZE[p.size] * boost * day * early * push * RULES.errands) / DAY;
        const hol = (T.loads * SIZE[p.size] * haul * (c.phase > 0.1 && c.phase < 0.9 ? 1.15 : 0.5) * push * RULES.errands) / DAY;
        p.vis = Math.min(4, p.vis + vis);
        p.trucks = Math.min(3, p.trucks + hol);
        if (p.vis >= 1 && city.homes.length) {
          p.vis -= 1;
          const h = pick(city.homes);
          const v = city.sim.send(rand() < 0.12 ? 'van' : 'car', h.at, { node: p.door }, { visit: { home: h, place: p } });
          if (v === 'wait') p.vis = Math.min(4, p.vis + 1);
        }
        if (p.trucks >= 1) {
          p.trucks -= 1;
          const shops = city.places.filter((q) => q !== p && q.linked && (q.type === 'shop' || q.type === 'depot'));
          const to = shops.length && rand() < 0.55 ? { node: pick(shops).door } : { node: pick(city.exits).node };
          const kind = rand() < (p.type === 'farm' ? 0.75 : 0.5) ? 'hauler' : 'freighter';
          const v = city.sim.send(kind, { node: p.door }, to, { load: p });
          if (v === 'wait') p.trucks = Math.min(3, p.trucks + 1);
        }
      }
      for (const v of city.visits.slice()) {
        if (city.time < v.due) continue;
        const to = v.home ? v.home.at : null;
        const r = to ? city.sim.send('car', { node: v.place.door }, to, { visit: { home: v.home, place: v.place, back: true } }) : 'noway';
        if (r === 'wait') v.due = city.time + 1;
        else city.visits.splice(city.visits.indexOf(v), 1);
      }
    }
    function arrive(v) {
      city.trips++;
      city.tax += RULES.tax * (v.truck ? 2 : 1);
      const c = city.clock();
      if (v.w) {
        const w = v.w;
        if (w.gone) return;
        if (w.st === 'out') {
          w.st = 'work';
          w.due = Math.max((c.day + w.back) * DAY, city.time + 7);
          if (w.due > city.time + DAY * 0.6) w.due = city.time + 14;
        } else {
          w.st = 'home';
          // Not everybody drives in every day.
          w.due = (c.day + (rand() < RULES.drives ? 1 : 2) + w.out) * DAY;
          if (c.phase < 0.08) w.due = Math.max((c.day + w.out) * DAY, city.time + 4);
        }
      } else if (v.visit && !v.visit.back) city.visits.push({ ...v.visit, due: city.time + 5 + rand() * 10 });
      else if (v.load) city.loads++;
    }
    function lost(v) {
      if (!v.w || v.w.gone) return;
      v.w.st = v.w.st === 'out' ? 'home' : 'work';
      v.w.due = city.time + 4 + rand() * 4;
    }

    // ================================================================ seasons
    /** What this season brings, and whether it is under way. */
    city.event = function (ahead = 0) {
      const day = city.clock().day + ahead;
      const e = TP.EVENTS[day % 4];
      const year = Math.floor(day / 4) + 1;
      const has = !e.needs || city.places.some((p) => p.type === e.needs && p.linked);
      return { ...e, year, on: has && !(e.id === 'fair' && year === 1) };
    };
    function weather() {
      const c = city.clock();
      const snow = c.season === 3 ? Math.min(ss(0, 0.12, c.phase), 1) : c.season === 0 && city.time > DAY ? 1 - ss(0, 0.1, c.phase) : 0;
      city.snow = snow;
      const deep = Math.min(1, 0.55 + c.year * 0.09);
      city.sim.env.speed = 1 - 0.32 * deep * snow;
      city.sim.env.grip = 1 - 0.5 * deep * snow;
    }

    // ================================================================ the gridlock meter
    function measure() {
      let jam = 0;
      let queued = 0;
      let pace = 0;
      for (const v of city.sim.vehicles) {
        pace += Math.min(1, v.v / ((v.link || v.mv).speed * city.sim.env.speed * v.p.vmul * 0.8));
        if (v.wait > 12) jam += clamp((v.wait - 12) / 12, 0, 2.6); // one red light is nothing to complain about
        if (v.wait > 5) queued++;
      }
      jam += city.held * 0.4;
      for (const p of city.places) {
        if (p.linked) p.off = 0;
        else {
          p.off += 1;
          const over = p.off - RULES.grace;
          if (over > 0) jam += Math.min(11, 1.5 + over / 9);
        }
      }
      city.queued = queued;
      // How freely traffic moves, averaged over the last few seconds.
      const n = city.sim.vehicles.size;
      city.flow += ((n ? pace / n : 1) - city.flow) * 0.12;
      city.jam = jam;
      city.limit = RULES.jamBase + RULES.jamPerCar * city.sim.vehicles.size;
      const k = jam / city.limit;
      const rate = k > 1 ? Math.min(k - 1, 1.6) / RULES.fill : (k - 1) / RULES.drain;
      const was = city.meter;
      city.meter = clamp(city.meter + rate, 0, 1);
      city.trend = city.meter - was;
      city.peak = Math.max(city.peak, city.meter);
      if (city.meter >= 1) {
        if (!city.alarm) say('alarm', {});
        city.alarm++;
        if (city.alarm >= RULES.countdown) {
          city.over = true;
          say('over', {});
        }
      } else if (city.meter < 0.92 && city.alarm) {
        city.alarm = 0;
        say('calm', {});
      }
    }
    /** The worst queues, longest first: [{ link, n, wait, x, y }]. */
    city.queues = function () {
      const out = [];
      for (const l of city.sim.net.links) {
        let n = 0;
        let wait = 0;
        let back = l.L;
        for (const v of l.vehicles) {
          if (v.wait < 5) continue;
          n++;
          wait += v.wait;
          back = Math.min(back, v.s - v.len);
        }
        if (n) out.push({ link: l, n, wait, back, x: l.to.x, y: l.to.y });
      }
      return out.sort((a, b) => b.wait - a.wait);
    };

    // ================================================================ growth
    function grow() {
      city.popNo++;
      const c = city.clock();
      const loose = city.places.filter((p) => !p.linked).length;
      const most = RULES.places(city.time / (DAY * 4));
      const must = (c.season === 0 && c.phase > 0.5 && map !== 'hills' && !city.places.some((p) => p.type === 'lake')) || (c.day >= 1 && !city.places.some((p) => p.type === 'farm'));
      if (loose < 3 && (city.places.length < most || must || rand() < 0.25)) {
        if (addPlace(typeFor())) return;
      }
      const list = city.places.filter((p) => p.linked && p.size < 3 && city.time - p.born > 70 && p.type !== 'green');
      if (list.length) {
        const p = pick(list);
        p.size++;
        say('bigger', { place: p });
      }
    }
    function newDay() {
      const c = city.clock();
      const tax = Math.round((city.tax * (1 + 0.04 * c.year)) / 10) * 10;
      city.tax = 0;
      city.granted += tax;
      let grant = 0;
      if (c.season === 0) {
        grant = RULES.grant(c.year - 1);
        city.granted += grant;
        growMap();
        for (const [year, k] of [[3, 1], [5, 2], [7, 3]]) {
          if (c.year < year || city.exits.some((e) => e.id === k)) continue;
          const sides = [1, 2, 3].filter((s) => !city.exits.some((e) => e.side === (city.exits[0].side + s) % 4));
          for (const s of sides) if (openExit(k, (city.exits[0].side + s) % 4)) break;
        }
        // A few people change jobs each year, which stirs the traffic up.
        for (const w of city.workers) if (w.st === 'home' && rand() < 0.12) {
          const p = pick(city.places);
          if (p.linked && w.home.at && city.sim.reachable(w.home.at, { node: p.door })) w.place = p;
        }
      }
      say('season', { ...c, tax, grant, event: city.event() });
    }

    // ================================================================ time
    let tick = 0;
    city.step = function (dt) {
      if (city.over) return;
      const before = Math.floor(city.time / DAY);
      const sec = Math.floor(city.time);
      city.time += dt;
      city.sim.step(dt);
      tick += dt;
      if (Math.floor(city.time) !== sec) {
        tick = 0;
        if (Math.floor(city.time / DAY) !== before) newDay();
        weather();
        people();
        const hurry = city.open > 25 ? 3 : city.open > 8 ? 2 : 1;
        for (let i = 0; i < hurry; i++) staff();
        measure();
        if (city.time >= city.nextPop) {
          city.nextPop = city.time + (RULES.popEvery(city.time) / push) * (0.8 + rand() * 0.4);
          grow();
        }
      }
    };
    city.score = () => ({ trips: city.trips, years: Math.floor(city.time / (DAY * 4)), seasons: Math.floor(city.time / DAY), people: city.workers.length, places: city.places.length });

    // ================================================================ saving
    city.save = function () {
      const homes = new Map(city.homes.map((h, i) => [h, i]));
      const places = new Map(city.places.map((p, i) => [p, i]));
      const exits = new Map(city.exits.map((e, i) => [e, i]));
      return {
        v: 2, map, seed, pace, rs: Math.floor(rand() * 4294967296), time: city.time, plan: TP.copyPlan(city.plan), bounds: city.bounds, exits: city.exits, granted: city.granted, tax: city.tax, trips: city.trips, loads: city.loads, meter: city.meter, alarm: city.alarm, peak: city.peak, nextId: city.nextId, nextPop: city.nextPop, popNo: city.popNo,
        places: city.places, homes: city.homes,
        workers: city.workers.map((w) => [homes.has(w.home) ? homes.get(w.home) : -1 - (exits.get(w.home) || 0), places.get(w.place), w.st === 'work' || w.st === 'out' ? 1 : 0, +w.out.toFixed(3), +w.back.toFixed(3), +Math.max(0, w.due - city.time).toFixed(1)]),
      };
    };

    // ================================================================ start
    if (saved) {
      for (const k of ['time', 'plan', 'bounds', 'exits', 'granted', 'tax', 'trips', 'loads', 'meter', 'alarm', 'peak', 'nextId', 'nextPop', 'popNo', 'places', 'homes']) city[k] = saved[k];
      city.value = TP.planCost(city.plan, env);
      city.sim = TP.createSim(city.plan, { arrive, lost }, rand);
      for (const [h, p, at, out, back, due] of saved.workers) {
        const home = h >= 0 ? city.homes[h] : city.exits[-1 - h];
        if (home && city.places[p]) city.workers.push({ home, place: city.places[p], st: at ? 'work' : 'home', out, back, due: city.time + due + rand() * 3, held: 0 });
      }
      relink();
    } else {
      city.time = DAY * 0.2; // mid-morning
      city.nextPop += city.time;
      city.plan = TP.newPlan();
      city.sim = TP.createSim(city.plan, { arrive, lost }, rand);
      // The coast map's sea is north or south, so its first road comes in from the side.
      for (let i = 0; ; i++) {
        openExit(0, rand() < 0.5 ? 0 : 1);
        const office = firstPlace('office', 180, ['x0_e']);
        const shop = office && firstPlace('shop', 200, [office.p.join, 'x0_e'], office.plan);
        if (shop) break;
        if (i === 9) {
          while (city.places.length < 2) addPlace(city.places.length ? 'shop' : 'office', 200);
          break;
        }
        city.exits.length = 0;
        city.places.length = 0;
        city.nextId = 1;
        setPlan(TP.newPlan());
      }
    }
    city.held = 0;
    city.open = 0;
    city.snow = 0;
    weather();
    return city;
  };
})(window.WorkGames);
