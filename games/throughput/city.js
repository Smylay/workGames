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
  const { mulberry32, clamp, ss, along, nearest, curveOf, halfOf, FULL, START } = TP;

  const DAY = 90; // seconds in a season at normal speed
  const STUB = 46; // the drive from a place's door to where your road joins
  const GROW_YEARS = 7;
  TP.DAY = DAY;

  // The knobs for difficulty live together here.
  const RULES = {
    grant0: 55000,
    grant: (year) => 70000 + 16000 * year, // paid at the start of each year after the first
    tax: 30, // per trip that gets there, paid each season
    grace: 75, // seconds before an unconnected place starts to count
    drives: 0.35, // share of days a worker takes the car
    errands: 0.42, // shoppers and lorries, against the figures in PLACES
    roads: [2, 4, 6], // the years in which another road out of town turns up
    welcome: 20000, // paid when one of those is joined to the town
    outside: (n) => 0.16 + 0.05 * n, // share of visitors who come from out of town, with n roads out
    through: (n, year) => (n > 1 ? (1 + 2 * n) * (1 + 0.1 * (year - 1)) : 0), // cars a day that just pass through
    firstPop: 42,
    popEvery: (t) => clamp(72 - (t - 1800) / 45, 26, 72), // steady for half an hour, then faster and faster
    places: (years) => 4.5 + 2.35 * years, // about how many there are by then
    jamBase: 5.5,
    jamPerCar: 0.055,
    fill: 85, // seconds for the meter to fill when queues are at twice the limit
    drain: 50,
    countdown: 45,
  };
  // Endless towns: money is no object and nothing ends the run. A jam stops the town growing instead,
  // and good traffic is what earns the next piece of land.
  const ENDLESS = {
    most: 25, // areas
    span: 5, // the most there can be across, or down
    target: (n) => 45 + 55 * (n - 1), // residents needed with n areas
    good: DAY, // then this many seconds of traffic that moves
    calm: 0.25, // the gridlock meter has to stay under this for them to count
    restart: 0.5, // once growth stops, the meter has to fall to here before it starts again
    popEvery: (n) => clamp(60 - n, 40, 60),
    places: (n) => 4 + 3 * n,
    roads: (n) => Math.min(8, 1 + Math.floor(n / 2)), // ways out of town
  };
  TP.ENDLESS = ENDLESS;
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

  /** Where the roads out of town lead. */
  const TOWNS = ['Elmswick', 'Barrowmere', 'Thistledon', 'Kingsferry', 'Merrowby', 'Stonebeck', 'Wrenford', 'Ashenby', 'Coldharbour', 'Larkmoor', 'Penhallow', 'Quarrington', 'Saltby', 'Underhill', 'Fenwater', 'Hobbleton', 'Graywick', 'Marlstone', 'Tidewell', 'Oxley Green', 'Brindle', 'Copperfield', 'Dunmarrow', 'Yarrowgate'];

  TP.MAPS = {
    river: { name: 'Willow Bend', note: 'One river, winding through the middle.' },
    lakes: { name: 'Three Meres', note: 'Lakes to build around, or across.' },
    coast: { name: 'Gull Bay', note: 'The sea on one side. No way round.' },
    hills: { name: 'High Fell', note: 'Dry land, but the hills cost more to build on.' },
  };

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
    const endless = !!(saved ? saved.endless : opts.endless);
    const land = endless ? TP.makeWorld(map, seed, saved ? saved.areas : []) : TP.makeLand(map, seed);
    TP.useLand(land);
    const rand = mulberry32((saved ? saved.rs : seed) ^ 0x5bd1e995);
    const say = (kind, data) => hooks.say && hooks.say(kind, data);

    const city = { map, seed, pace, land, endless, stalled: false, goal: { good: 0, ready: false }, time: 0, plan: null, sim: null, places: [], homes: [], workers: [], visits: [], exits: [], granted: RULES.grant0, tax: 0, trips: 0, loads: 0, meter: 0, flow: 1, jam: 0, limit: RULES.jamBase, alarm: 0, over: false, value: 0, peak: 0, nextId: 1, nextPop: RULES.firstPop, popNo: 0, undo: [], bounds: { ...START } };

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

    // ================================================================ how far the land goes
    /** The rectangles the town can use: just one, unless this is an endless town. */
    city.areas = () => {
      const { x, y } = city.bounds;
      return endless ? land.areas : [{ x0: -x, y0: -y, x1: x, y1: y }];
    };
    city.box = () => (endless ? land.box : city.areas()[0]);
    const owned = (x, y) => {
      const i = Math.floor((x + START.x) / TP.AREA.x);
      const j = Math.floor((y + START.y) / TP.AREA.y);
      return land.areas.some((a) => a.i === i && a.j === j);
    };
    /** Is there room for something of this size here, without going over the edge? */
    const inside = (city.inside = (x, y, r = 0) => {
      if (!endless) return Math.abs(x) <= city.bounds.x - r && Math.abs(y) <= city.bounds.y - r;
      return owned(x - r, y - r) && owned(x + r, y - r) && owned(x - r, y + r) && owned(x + r, y + r);
    });

    // ================================================================ what the road tools may do
    const env = {
      ground(x, y, r) {
        if (!inside(x, y, r + 2)) return 'out';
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
    const park = (city.park = TP.createParking(city));
    city.cash = () => (endless ? Infinity : city.granted - city.value);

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
      if (!endless && cost > city.value && cost > city.granted) return `You need £${(cost - city.granted).toLocaleString('en-GB')} more`;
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
        if (S.free) continue;
        const pl = curveOf(plan, S);
        for (const p of city.places) {
          const hit = nearest(pl, p.x, p.y);
          if (hit.d < TP.PLACES[p.type].r + halfOf(S) && TP.heightOf(plan, S, hit.u) > -13) return "Can't undo: something has been built there since";
        }
      }
      if (!endless && TP.planCost(plan, env) > city.granted) return "Can't undo: not enough money to put that back";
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
      const reach = flat ? (endless ? START : FULL).x : (endless ? START : FULL).y;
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
      startRoad({ ...e, i: 0, j: 0 }, out, end);
      return true;
    }
    function startRoad(e, out, end) {
      const k = e.id;
      city.exits.push({ ...e, node: `x${k}_0`, x: out.x, y: out.y, name: townName(), wait: 0, linked: false });
      addFree((plan) => {
        plan.n[`x${k}_0`] = { x: out.x, y: out.y, fix: 'exit' };
        plan.n[`x${k}_e`] = { x: end.x, y: end.y, fix: 'join' };
        plan.s[`x${k}_0`] = line(plan, `x${k}_0`, `x${k}_e`, { f: 1, r: 1, free: 'county' });
      });
    }
    function townName() {
      const left = TOWNS.filter((t) => !city.exits.some((e) => e.name === t));
      return left.length ? pick(left) : 'the next county';
    }
    function line(plan, a, b, extra) {
      const A = plan.n[a];
      const B = plan.n[b];
      return { a, b, c1: { x: A.x + (B.x - A.x) / 3, y: A.y + (B.y - A.y) / 3 }, c2: { x: A.x + ((B.x - A.x) * 2) / 3, y: A.y + ((B.y - A.y) * 2) / 3 }, lv: 0, ...extra };
    }
    /** Carry the roads out of town on to where the new edge is. ways: [{ e, pts: [p0, c1, c2, p1] }]. */
    function extend(ways) {
      const moves = ways.map(({ e, pts }) => {
        const from = e.node;
        const p = pts[3];
        e.stage++;
        Object.assign(e, { node: `x${e.id}_${e.stage}`, x: p.x, y: p.y });
        // Anyone on the way out carries on to the new edge.
        for (const v of city.sim.vehicles) if (v.dest.node === from) v.dest = { node: e.node };
        return { from, to: e.node, pts };
      });
      addFree((plan) => {
        for (const { from, to, pts } of moves) {
          const S = Object.values(plan.s).find((q) => q.a === from || q.b === from);
          const wide = S && S.a !== from; // which way round the old road runs
          plan.n[from].fix = 'join';
          plan.n[to] = { x: pts[3].x, y: pts[3].y, fix: 'exit' };
          plan.s[to] = { a: to, b: from, c1: { ...pts[2] }, c2: { ...pts[1] }, lv: 0, f: S ? (wide ? S.r : S.f) : 1, r: S ? (wide ? S.f : S.r) : 1, free: 'county' };
          if (S && S.mw) plan.s[to].mw = S.mw;
        }
      });
    }
    function growMap() {
      if (endless) return;
      const old = city.bounds;
      const b = boundsAt(yearOf(city.time));
      if (b.x === old.x) return;
      city.bounds = b;
      extend(
        city.exits.map((e) => {
          const p = exitAt(e, b);
          const at = (k) => ({ x: e.x + (p.x - e.x) * k, y: e.y + (p.y - e.y) * k });
          return { e, pts: [at(0), at(1 / 3), at(2 / 3), p] };
        }),
      );
    }

    // ================================================================ more land, in an endless town
    const OUT = TP.OUT;
    const areaAt = (i, j) => land.areas.find((a) => a.i === i && a.j === j);
    /**
     * How the roads out of town would cross a new area at (i, j): straight on if they can, else round
     * to one side. Null if there is no way through, so that area can't be had.
     */
    function crossings(i, j) {
      const r = TP.rectOf(i, j);
      const free = [0, 1, 2, 3].filter((s) => !areaAt(i + OUT[s][0], j + OUT[s][1]));
      const out = [];
      for (const e of city.exits) {
        const [dx, dy] = OUT[e.side];
        if (e.i + dx !== i || e.j + dy !== j) continue;
        const p0 = { x: e.x, y: e.y };
        const tries = [];
        if (free.includes(e.side)) {
          const p1 = dx ? { x: dx > 0 ? r.x1 : r.x0, y: e.y } : { x: e.x, y: dy > 0 ? r.y1 : r.y0 };
          const at = (k) => ({ x: p0.x + (p1.x - p0.x) * k, y: p0.y + (p1.y - p0.y) * k });
          tries.push({ side: e.side, pts: [p0, at(1 / 3), at(2 / 3), p1] });
        }
        for (const s of free) {
          if (s < 2 === e.side < 2) continue;
          for (const t of [0.1, 0.5, -0.4]) {
            const mid = dx ? (r.x0 + r.x1) / 2 + dx * t * START.x : (r.y0 + r.y1) / 2 + dy * t * START.y;
            const p1 = dx ? { x: mid, y: s === 3 ? r.y1 : r.y0 } : { x: s === 1 ? r.x1 : r.x0, y: mid };
            const [ex, ey] = OUT[s];
            const l = Math.min(Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y)) * 0.62;
            if (l < 90) continue;
            tries.push({ side: s, pts: [p0, { x: p0.x + dx * l, y: p0.y + dy * l }, { x: p1.x - ex * l, y: p1.y - ey * l }, p1] });
          }
        }
        const line = (t) => TP.bezierPts(...t.pts, 16);
        const fits = tries.find((t) => out.every((o) => line(t).every((p) => line(o).every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 80))));
        if (!fits) return null;
        out.push({ e, ...fits });
      }
      return out;
    }
    /** Every place the next area could go: [{ i, j, x0, y0, x1, y1 }]. */
    city.frontier = function () {
      const A = land.areas;
      if (!endless || A.length >= ENDLESS.most) return [];
      const out = [];
      for (const a of A) {
        for (const [dx, dy] of OUT) {
          const i = a.i + dx;
          const j = a.j + dy;
          if (areaAt(i, j) || out.some((q) => q.i === i && q.j === j)) continue;
          const is = A.map((q) => q.i).concat(i);
          const js = A.map((q) => q.j).concat(j);
          if (Math.max(...is) - Math.min(...is) >= ENDLESS.span || Math.max(...js) - Math.min(...js) >= ENDLESS.span) continue;
          if (crossings(i, j)) out.push(TP.rectOf(i, j));
        }
      }
      return out;
    };
    /** What could lie there: three kinds of land, always the same three for the same spot. */
    city.choices = function (i, j) {
      const r = mulberry32((seed ^ 0x51ed270b) + i * 613 + j * 5477);
      const any = (list) => list[Math.floor(r() * list.length)];
      const easy = any(['meadow', 'woods']);
      const wet = any(['river', 'lakes', 'coast', 'river']);
      return [easy, wet, any(['hills', 'hills', 'river', 'lakes', 'woods', 'meadow'].filter((k) => k !== easy && k !== wet))];
    };
    const specOf = (i, j, kind) => ({ i, j, kind, roads: (crossings(i, j) || []).map((q) => q.pts) });
    /** The land a choice would give, without taking it. */
    city.look = (i, j, kind) => land.look(specOf(i, j, kind));
    city.expand = function (i, j, kind) {
      if (!city.goal.ready || !city.frontier().some((q) => q.i === i && q.j === j)) return false;
      const ways = crossings(i, j);
      const area = land.add(specOf(i, j, kind));
      TP.useLand(land);
      for (const w of ways) Object.assign(w.e, { side: w.side, i, j });
      city.goal = { good: 0, ready: false };
      city.nextPop = Math.min(city.nextPop, city.time + 8);
      say('area', { area });
      extend(ways);
      if (city.exits.length < ENDLESS.roads(land.areas.length) && newRoad(area)) say('road', { exit: city.exits[city.exits.length - 1] });
      return true;
    };
    /** Another road out of town, on one of the outer sides of a new area. */
    function newRoad(a) {
      const id = Math.max(...city.exits.map((e) => e.id)) + 1;
      const sides = [0, 1, 2, 3].filter((s) => !areaAt(a.i + OUT[s][0], a.j + OUT[s][1]) && !city.exits.some((e) => e.i === a.i && e.j === a.j && e.side === s));
      for (let k = 0; k < 40 && sides.length; k++) {
        const side = pick(sides);
        const [dx, dy] = OUT[side];
        const t = (rand() * 2 - 1) * 0.62;
        const out = dx ? { x: dx > 0 ? a.x1 : a.x0, y: (a.y0 + a.y1) / 2 + t * START.y } : { x: (a.x0 + a.x1) / 2 + t * START.x, y: dy > 0 ? a.y1 : a.y0 };
        const end = { x: out.x - dx * 220, y: out.y - dy * 220 };
        let ok = true;
        for (let q = 0; q <= 1 && ok; q += 0.1) {
          const x = out.x + (end.x - out.x) * q;
          const y = out.y + (end.y - out.y) * q;
          ok = land.water(x, y) > 20 && !env.blocked(x, y, 24) && roadGap(x, y) > 70 && !city.homes.some((h) => Math.hypot(h.x - x, h.y - y) < 30);
        }
        if (!ok) continue;
        startRoad({ id, side, off: 0, stage: 0, i: a.i, j: a.j }, out, end);
        return true;
      }
      return false;
    }
    city.residents = () => city.homes.reduce((n, h) => n + (h.big ? 9 : h.cars + 1), 0);
    /** How far off the next piece of land is. */
    city.target = () => ENDLESS.target(land.areas.length);
    function towardsLand() {
      const g = city.goal;
      if (g.ready || land.areas.length >= ENDLESS.most) return;
      if (city.stalled || city.meter > 0.4) g.good = Math.max(0, g.good - 2);
      else if (city.meter < ENDLESS.calm && city.residents() >= city.target()) g.good++;
      if (g.good < ENDLESS.good || !city.frontier().length) return;
      g.ready = true;
      say('ready', {});
    }

    // ================================================================ where things can go
    let map1 = null;
    /** The roads and roundabouts of the plan in force, ready for asking what's near a point. */
    function layout() {
      const plan = city.plan;
      if (map1 && map1.plan === plan) return map1;
      map1 = { plan, roads: [], rings: [] };
      for (const id in plan.s) {
        const S = plan.s[id];
        const A = plan.n[S.a];
        const B = plan.n[S.b];
        // The curve lies inside the box round its control points.
        map1.roads.push({ S, pl: curveOf(plan, S), half: halfOf(S), x0: Math.min(A.x, B.x, S.c1.x, S.c2.x), y0: Math.min(A.y, B.y, S.c1.y, S.c2.y), x1: Math.max(A.x, B.x, S.c1.x, S.c2.x), y1: Math.max(A.y, B.y, S.c1.y, S.c2.y) });
      }
      for (const id in plan.n) {
        const N = plan.n[id];
        if (N.ctl && N.ctl.type === 'round') map1.rings.push({ x: N.x, y: N.y, r: Math.max(42, TP.ringOf(plan, id).outer) });
      }
      return map1;
    }
    /** Distance from (x, y) to the edge of the nearest road. Anything under `enough` will do. */
    function roadGap(x, y, enough = -Infinity) {
      let d = Infinity;
      const { roads, rings } = layout();
      for (const q of rings) d = Math.min(d, Math.hypot(q.x - x, q.y - y) - q.r);
      for (const R of roads) {
        const bx = x < R.x0 ? R.x0 - x : x > R.x1 ? x - R.x1 : 0;
        const by = y < R.y0 ? R.y0 - y : y > R.y1 ? y - R.y1 : 0;
        const far = d + 20;
        if (bx > far || by > far || bx * bx + by * by > far * far) continue;
        const hit = nearest(R.pl, x, y);
        if (TP.heightOf(city.plan, R.S, hit.u) < -13) continue; // deep enough to build over
        d = Math.min(d, hit.d - R.half);
        if (d < enough) return d;
      }
      return d;
    }
    function typeFor() {
      const has = {};
      for (const p of city.places) has[p.type] = (has[p.type] || 0) + 1;
      const c = city.clock();
      const soon = c.day; // seasons passed
      const wet = map !== 'hills';
      const room = endless ? 1 + land.areas.length / 4 : 1;
      if (soon >= 0 && c.phase > 0.55 && !has.lake && wet && c.season === 0) return 'lake';
      if (soon >= 1 && !has.farm) return 'farm';
      if (soon >= 3 && !has.green) return 'green';
      const w = { office: 3.2, shop: 2.4, school: has.school ? 0.7 : 1.6, factory: soon >= 1 ? 2.2 : 0.6, depot: soon >= 4 ? 1.3 : 0, farm: has.farm > 2 * room ? 0 : 0.5, lake: wet && (has.lake || 0) < 2 * room ? 0.4 : 0, green: (has.green || 0) < 2 * room ? 0.3 : 0 };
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
      // Empty areas are tried more often, so that new land fills up.
      const areas = city.areas();
      const crowds = areas.map((a) => 1 / (1 + city.places.filter((p) => p.x > a.x0 && p.x < a.x1 && p.y > a.y0 && p.y < a.y1).length));
      const total = crowds.reduce((n, c) => n + c, 0);
      let best = null;
      for (let i = 0; i < 420; i++) {
        let q = areas.length > 1 ? rand() * total : 0;
        let b = areas[0];
        for (let k = 0; k < areas.length; k++) if ((q -= crowds[k]) <= 0) {
          b = areas[k];
          break;
        }
        const x = (b.x0 + b.x1) / 2 + (rand() * 2 - 1) * ((b.x1 - b.x0) / 2 - r - 24);
        const y = (b.y0 + b.y1) / 2 + (rand() * 2 - 1) * ((b.y1 - b.y0) / 2 - r - 24);
        const w = land.water(x, y);
        if (w < r + 6 || (type === 'lake' && w > r + 34)) continue;
        const gap = roadGap(x, y, r + 26);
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
        if (!TP.grounded(city.plan, S)) continue;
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
          if (land.water(px, py) < 10 || !inside(px, py, 18)) ok = false;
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
    /** Which places the roads out of town can reach, both ways. */
    function relink() {
      const root = city.exits[0];
      if (!root || !city.sim) return;
      const both = (a, b) => city.sim.reachable(a, b) && city.sim.reachable(b, a);
      for (const p of city.places) {
        const me = { node: p.door };
        const was = p.linked;
        p.linked = city.exits.some((e) => both(me, { node: e.node }));
        if (p.linked && !was) {
          p.off = 0;
          say('linked', { place: p });
        }
      }
      for (const e of city.exits) {
        const me = { node: e.node };
        const was = e.linked;
        e.linked = city.places.some((p) => p.linked && both(me, { node: p.door })) || (e !== root && city.exits.some((o) => o !== e && both(me, { node: o.node })));
        if (!e.linked || was) continue;
        letIn(e);
        if (e === root || e.paid) continue;
        e.paid = true;
        city.granted += RULES.welcome;
        say('welcome', { exit: e, sum: endless ? 0 : RULES.welcome });
      }
    }

    // ================================================================ out of town
    const open = () => city.exits.filter((e) => e.linked);
    /** One of the roads out of town that has been joined up. */
    const wayOut = () => {
      const all = open();
      return all.length ? pick(all) : city.exits[0];
    };
    const GAP = 14; // between cars waiting on a road that goes nowhere yet
    /** The cars held up on a road out of town that hasn't been joined to anything: fn(address, how far from its loose end). */
    function waiting(e, fn) {
      const id = Object.keys(city.plan.s).find((k) => city.plan.s[k].free === 'county' && (city.plan.s[k].a === `x${e.id}_e` || city.plan.s[k].b === `x${e.id}_e`));
      const road = id && city.sim.net.roads.get(id);
      const link = road && road.fwd;
      if (!link) return;
      for (let i = 0; i < e.wait; i++) {
        const d = road.len - 12 - i * GAP;
        if (d < 30) return;
        fn({ seg: id, d, side: -1 }, link, d - road.trimA, i);
      }
    }
    city.waiting = waiting;
    /** Everyone who was waiting sets off at once. */
    function letIn(e) {
      const to = city.places.filter((p) => p.linked);
      if (e.wait && to.length)
        waiting(e, (at, link, s, i) => {
          const place = pick(to);
          city.sim.send('car', at, { node: place.door }, { visit: { home: e, place }, paint: e.id * 7 + i * 5 });
        });
      e.wait = 0;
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
      if (!inside(q.x, q.y, 12)) return false;
      if (land.water(q.x, q.y) < 11 || roadGap(q.x, q.y, HOME_BACK - 3) < HOME_BACK - 3) return false;
      for (const p of city.places) if (Math.hypot(p.x - q.x, p.y - q.y) < TP.PLACES[p.type].r + 13) return false;
      for (const h of city.homes) if (h !== skip && Math.hypot(h.x - q.x, h.y - q.y) < 21) return false;
      return true;
    }
    /** Room for the drive as well? h: the would-be home, which has everything but an id. */
    function driveOk(h) {
      const spot = (o) => {
        const k = TP.driveOf(o) * TP.homeFlip(o);
        return { x: o.x - Math.sin(o.ang) * k, y: o.y + Math.cos(o.ang) * k };
      };
      const mine = TP.driveOf(h) ? spot(h) : null;
      if (mine && roadGap(mine.x, mine.y, 9) < 9) return false;
      for (const o of city.homes) {
        if (Math.hypot(o.x - h.x, o.y - h.y) > 44) continue;
        const theirs = TP.driveOf(o) ? spot(o) : null;
        if (mine && Math.hypot(mine.x - o.x, mine.y - o.y) < 13.4) return false;
        if (theirs && Math.hypot(theirs.x - h.x, theirs.y - h.y) < 13.4) return false;
        if (mine && theirs && Math.hypot(mine.x - theirs.x, mine.y - theirs.y) < 6.6) return false;
      }
      return true;
    }
    function buildable() {
      const out = [];
      for (const id in city.plan.s) {
        const S = city.plan.s[id];
        if (!TP.grounded(city.plan, S) || S.mw || S.free === 'drive') continue;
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
      const year = city.clock().year;
      const big = year > 2 && rand() < 0.1 * (year - 2);
      const cars = big ? 4 : rand() < 0.35 ? 3 : 2;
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
        // The seed also says which side the drive is on: try the other one if it doesn't fit.
        const seed = Math.floor(rand() * 1e6);
        const h = { ...q, cars, big, seed };
        if (!driveOk(h) && ((h.seed ^= 8), !driveOk(h))) continue;
        // Close to work, but not too choosy: long commutes make the traffic.
        const far = Math.hypot(place.x - q.x, place.y - q.y);
        const next = city.homes.some((h) => Math.hypot(h.x - q.x, h.y - q.y) < 30) ? 0.25 : 0; // streets fill up neatly
        const score = rand() * 1.3 - far / 1000 + next - land.hill(q.x, q.y) / 40;
        if (!best || score > best.score) best = { score, q: h };
      }
      if (!best) return null;
      const { q } = best;
      if (!city.sim.reachable(q.at, { node: place.door }) || !city.sim.reachable({ node: place.door }, q.at)) return null;
      const h = { id: city.nextId++, ...q, born: city.time };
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
        if (!S || !TP.grounded(plan, S) || S.mw || S.free === 'drive') return null;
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
      park.free(w.place, w.bay);
      w.bay = -1;
    }

    // ================================================================ people
    const homeSpot = (w) => (w.home.node ? { node: w.home.node } : TP.driveSpot(w.home));
    /** Show a car that has just set off coming out of its drive, its parking space or the next county. */
    function setOff(v, from, bay) {
      if (from.node) park.overEdge(v);
      else if (from.at) park.outOfHome(v, from, park.atHome(from));
      else park.outOfPlace(v, from, bay == null ? -1 : bay);
    }
    /** And one that has just got there putting itself away. who: whoever needs to know which bay it's in. */
    function putAway(v, to, who) {
      if (to.node) park.offEdge(v);
      else if (to.at) {
        const T = park.intoHome(v, to, park.atHome(to));
        if (who) who.in = city.sim.time + T;
      } else park.intoPlace(v, to, who);
    }
    function hire(home, place) {
      const c = city.clock();
      const out = 0.1 + 0.36 * ((rand() + rand()) / 2); // leaves home at this time of day
      const w = { home, place, st: 'home', out, back: out + 0.36 + rand() * 0.12, due: 0, held: 0, in: 0, bay: -1, paint: home.seed == null ? Math.floor(rand() * 1e6) : home.seed };
      w.due = c.phase < out ? (c.day + out) * DAY : city.time + 1 + rand() * 6;
      if (c.phase > 0.72) w.due = (c.day + 1 + out) * DAY;
      city.workers.push(w);
      return w;
    }
    function staff() {
      if (city.stalled) return; // nobody moves to a town that's stuck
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
      // About one in six drives in from out of town.
      if (rand() < 0.16 && city.exits.length) {
        const e = wayOut();
        if (city.sim.reachable({ node: e.node }, { node: place.door })) return void hire(e, place);
      }
      const h = addHome(place);
      if (!h) {
        city.full = (city.full || 0) + 1;
        // No free plots: they commute from out of town instead.
        if (city.full > 6 && city.exits.length) {
          hire(wayOut(), place);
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
        const v = city.sim.send('car', from, to, { w, paint: w.paint });
        if (typeof v === 'object') {
          setOff(v, going ? w.home : w.place, w.bay);
          w.bay = -1;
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
      const ways = open();
      for (const p of city.places) {
        if (!p.linked) continue;
        const T = TP.PLACES[p.type];
        const ev = city.event();
        const boost = !ev.on ? 1 : (ev.id === 'fair' && p.type === 'green') || (ev.id === 'lake' && p.type === 'lake') ? 3.5 + ev.year * 0.9 : 1;
        const haul = ev.on && ev.id === 'harvest' && p.type === 'farm' ? 4 + ev.year : 1;
        const day = c.phase > 0.14 && c.phase < 0.86 ? 1.4 : 0.12;
        const early = p.type === 'school' ? (c.phase > 0.12 && c.phase < 0.42 ? 2.4 : 0.3) : 1;
        const vis = (T.visits * SIZE[p.size] * boost * day * early * push * RULES.errands * (city.stalled ? 0.5 : 1)) / DAY;
        const hol = (T.loads * SIZE[p.size] * haul * (c.phase > 0.1 && c.phase < 0.9 ? 1.15 : 0.5) * push * RULES.errands) / DAY;
        p.vis = Math.min(4, p.vis + vis);
        p.trucks = Math.min(3, p.trucks + hol);
        if (p.vis >= 1 && city.homes.length) {
          p.vis -= 1;
          const outside = rand() < RULES.outside(ways.length);
          const h = outside ? wayOut() : pick(city.homes);
          const v = city.sim.send(rand() < 0.12 ? 'van' : 'car', outside ? { node: h.node } : TP.driveSpot(h), { node: p.door }, { visit: { home: h, place: p }, paint: outside ? Math.floor(rand() * 1e6) : h.seed });
          if (v === 'wait') p.vis = Math.min(4, p.vis + 1);
          else if (typeof v === 'object') {
            setOff(v, h);
            if (!outside) h.errands = (h.errands || 0) + 1;
          }
        }
        if (p.trucks >= 1) {
          p.trucks -= 1;
          const shops = city.places.filter((q) => q !== p && q.linked && (q.type === 'shop' || q.type === 'depot'));
          const to = shops.length && rand() < 0.55 ? pick(shops) : wayOut();
          const kind = rand() < (p.type === 'farm' ? 0.75 : 0.5) ? 'hauler' : 'freighter';
          const v = city.sim.send(kind, { node: p.door }, { node: to.door || to.node }, { load: to });
          if (v === 'wait') p.trucks = Math.min(3, p.trucks + 1);
          else if (typeof v === 'object') setOff(v, p);
        }
      }
      for (const v of city.visits.slice()) {
        if (city.time < v.due || v.in > city.sim.time) continue;
        const to = !v.home ? null : v.home.node ? { node: v.home.node } : TP.driveSpot(v.home);
        const r = to ? city.sim.send(v.kind || 'car', { node: v.place.door }, to, { visit: { home: v.home, place: v.place, back: true }, paint: v.paint }) : 'noway';
        if (r === 'wait') v.due = city.time + 1;
        else {
          if (typeof r === 'object') setOff(r, v.place, v.bay);
          else {
            park.free(v.place, v.bay);
            homeAgain(v);
          }
          city.visits.splice(city.visits.indexOf(v), 1);
        }
      }
      // Some people are only passing through, from one road out of town to another.
      const busy = c.phase > 0.08 && c.phase < 0.92 ? 1.15 : 0.35;
      city.through = Math.min(4, (city.through || 0) + (RULES.through(ways.length, Math.min(c.year, 9)) * busy * push * (city.stalled ? 0 : 1)) / DAY);
      while (city.through >= 1) {
        city.through -= 1;
        const a = pick(ways);
        const b = pick(ways.filter((e) => e !== a));
        const q = rand();
        const v = b && city.sim.send(q < 0.7 ? 'car' : q < 0.8 ? 'van' : q < 0.92 ? 'hauler' : 'freighter', { node: a.node }, { node: b.node }, { pass: b, paint: Math.floor(rand() * 1e6) });
        if (typeof v === 'object') setOff(v, a);
      }
      // Nobody can get in along a road that isn't joined up, so they wait at the end of it.
      for (const e of city.exits) if (!e.linked && e !== city.exits[0] && e.wait < 6 && rand() < 0.12) e.wait++;
    }
    /** A shopper from the town is back, or isn't coming back. */
    function homeAgain(visit) {
      const h = visit && visit.home;
      if (h && h.errands) h.errands--;
    }
    function arrive(v) {
      city.trips++;
      city.tax += RULES.tax * (v.truck ? 2 : 1);
      const c = city.clock();
      if (v.w) {
        const w = v.w;
        if (w.gone) return void park.vanish(v);
        putAway(v, w.st === 'out' ? w.place : w.home, w);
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
      } else if (v.visit && !v.visit.back) {
        const visit = { ...v.visit, kind: v.kind, paint: v.paint, due: city.time + 5 + rand() * 10, bay: -1, in: 0 };
        putAway(v, v.visit.place, visit);
        city.visits.push(visit);
      } else if (v.visit) {
        if (!v.visit.home) return void park.vanish(v);
        if (v.visit.home.at) homeAgain(v.visit);
        const h = v.visit.home;
        if (h.at) park.intoHome(v, h, park.atHome(h) - 1);
        else putAway(v, h);
      } else {
        if (v.load) city.loads++;
        if (v.load || v.pass) putAway(v, v.load || v.pass);
        else park.vanish(v); // sent by a script, for a picture: it belongs to nobody
      }
    }
    function lost(v) {
      park.vanish(v);
      if (v.visit) homeAgain(v.visit);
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
      return { ...e, year: Math.min(year, 9), on: has && !(e.id === 'fair' && year === 1) };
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
      if (endless) {
        if (city.meter >= 1 && !city.stalled) {
          city.stalled = true;
          say('stall', {});
        } else if (city.stalled && city.meter < ENDLESS.restart) {
          city.stalled = false;
          say('unstall', {});
        }
        towardsLand();
      } else if (city.meter >= 1) {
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
      if (city.stalled) return;
      city.popNo++;
      const c = city.clock();
      const loose = city.places.filter((p) => !p.linked).length;
      const most = endless ? ENDLESS.places(land.areas.length) : RULES.places(city.time / (DAY * 4));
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
      const tax = endless ? 0 : Math.round((city.tax * (1 + 0.04 * c.year)) / 10) * 10;
      city.tax = 0;
      city.granted += tax;
      let grant = 0;
      let fresh = null;
      if (c.season === 0) {
        grant = endless ? 0 : RULES.grant(c.year - 1);
        city.granted += grant;
        growMap();
        if (!endless) RULES.roads.forEach((year, i) => {
          if (c.year < year || city.exits.some((e) => e.id === i + 1)) return;
          const sides = [1, 2, 3].filter((s) => !city.exits.some((e) => e.side === (city.exits[0].side + s) % 4));
          if (sides.some((s) => openExit(i + 1, (city.exits[0].side + s) % 4))) say('road', { exit: (fresh = city.exits[city.exits.length - 1]) });
        });
        // A few people change jobs each year, which stirs the traffic up.
        for (const w of city.workers) if (w.st === 'home' && rand() < 0.12) {
          const p = pick(city.places);
          if (p.linked && w.home.at && city.sim.reachable(w.home.at, { node: p.door })) w.place = p;
        }
      }
      say('season', { ...c, tax, grant, road: fresh, event: city.event() });
    }

    // ================================================================ time
    let tick = 0;
    city.step = function (dt) {
      if (city.over) return;
      const before = Math.floor(city.time / DAY);
      const sec = Math.floor(city.time);
      city.time += dt;
      city.sim.step(dt);
      park.tidy();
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
          city.nextPop = city.time + ((endless ? ENDLESS.popEvery(land.areas.length) : RULES.popEvery(city.time)) / push) * (0.8 + rand() * 0.4);
          grow();
        }
      }
    };
    city.score = () => ({ trips: city.trips, years: Math.floor(city.time / (DAY * 4)), seasons: Math.floor(city.time / DAY), people: city.workers.length, places: city.places.length, residents: city.residents(), areas: city.areas().length });

    // ================================================================ saving
    city.save = function () {
      const homes = new Map(city.homes.map((h, i) => [h, i]));
      const places = new Map(city.places.map((p, i) => [p, i]));
      const exits = new Map(city.exits.map((e, i) => [e, i]));
      return {
        v: 2, map, seed, pace, endless, areas: endless ? land.areas.slice(1).map((a) => ({ i: a.i, j: a.j, kind: a.kind, roads: a.roads })) : undefined, goal: city.goal, stalled: city.stalled, rs: Math.floor(rand() * 4294967296), time: city.time, plan: TP.copyPlan(city.plan), bounds: city.bounds, exits: city.exits, granted: city.granted, tax: city.tax, trips: city.trips, loads: city.loads, meter: city.meter, alarm: city.alarm, peak: city.peak, nextId: city.nextId, nextPop: city.nextPop, popNo: city.popNo,
        places: city.places, homes: city.homes,
        workers: city.workers.map((w) => [homes.has(w.home) ? homes.get(w.home) : -1 - (exits.get(w.home) || 0), places.get(w.place), w.st === 'work' || w.st === 'out' ? 1 : 0, +w.out.toFixed(3), +w.back.toFixed(3), +Math.max(0, w.due - city.time).toFixed(1)]),
      };
    };

    // ================================================================ start
    if (saved) {
      for (const k of ['time', 'plan', 'bounds', 'exits', 'granted', 'tax', 'trips', 'loads', 'meter', 'alarm', 'peak', 'nextId', 'nextPop', 'popNo', 'places', 'homes', 'goal', 'stalled']) if (saved[k] !== undefined) city[k] = saved[k];
      TP.modernise(city.plan);
      city.value = TP.planCost(city.plan, env);
      city.sim = TP.createSim(city.plan, { arrive, lost }, rand);
      for (const [h, p, at, out, back, due] of saved.workers) {
        const home = h >= 0 ? city.homes[h] : city.exits[-1 - h];
        const place = city.places[p];
        if (home && place) city.workers.push({ home, place, st: at ? 'work' : 'home', out, back, due: city.time + due + rand() * 3, held: 0, in: 0, bay: at ? park.take(place) : -1, paint: home.seed == null ? Math.floor(rand() * 1e6) : home.seed });
      }
      for (const h of city.homes) h.errands = 0;
      for (const e of city.exits) if (!e.name) Object.assign(e, { name: townName(), wait: 0, paid: true });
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
