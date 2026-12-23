// A scripted player for Blackseam, used by the tests to prove every level can be finished. It loads the game's own
// simulation (levels.js, sim.js, ai.js: plain scripts that run in Node), then walks the level the way a person would:
// plan a route to the exit switch, fetch any key a locked door needs, open doors, shoot what it can see, press the switch.
// Where a gate is shut, a pool is full or a lift is dead it finds out which signal is missing and goes and earns it: it
// presses buttons in order, sets dials, throws levers, shoots targets, rolls tubs onto plates and clears out ambushes.
// It walks, climbs stairs, drops off ledges and rides lifts and updraughts, but it never jumps: so if it can finish a level,
// no key or exit needs a jump.
const path = require('path');

const GAME = path.resolve(__dirname, '..', '..', 'games', 'blackseam');

function load() {
  global.window = global;
  global.WorkGames = global.WorkGames || {};
  for (const file of ['levels.js', 'maps.js', 'sim.js', 'machines.js', 'ai.js']) require(path.join(GAME, file));
  return global.WorkGames.blackseam;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Small binary heap keyed by cost. */
class Heap {
  constructor() {
    this.a = [];
  }
  push(cost, v) {
    const a = this.a;
    a.push([cost, v]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

/**
 * Play one level to its exit with the bot. Options: skill, seed, god (the bot cannot die), carry (loadout), maxSeconds.
 * Returns { done, dead, tics, seconds, stats, why }.
 */
function playLevel(BS, index, { skill = 1, seed = 1, god = true, carry = null, maxSeconds = 1200, log = null } = {}) {
  const sim = BS.makeSim(BS.levels[index], { skill, seed, carry });
  sim.god = god;
  const L = sim.L;
  const p = sim.player;
  const { w, h } = L;
  const N = w * h;
  // Places to stand: cell i, or i + N for the top of a slab (a bridge or gallery) over it.
  const xOf = (n) => (n % N) % w;
  const yOf = (n) => ((n % N) / w) | 0;
  const M = sim.machines;
  const at = (list) => {
    const m = new Map();
    for (const q of list) for (const c of q.cells) m.set(c, q);
    return m;
  };
  const liftAt = at(L.lifts);
  const ventAt = at(L.vents);
  const crushAt = at(L.crushers);
  const gateAt = new Map(L.gates.map((g) => [g.door.cell, g]));
  const crackAt = new Map(L.cracks.map((g) => [g.door.cell, g]));
  // Heights now, or (all) once every signal has been earned. A lift you ride counts at the bottom to get on.
  const lo = (n, all) => {
    if (n >= N) return L.sHi[n - N];
    const lift = liftAt.get(n);
    if (lift && !lift.on) return lift.lo;
    if (lift && all) return lift.down ? lift.lo : lift.hi;
    if (all && L.poolAt[n]) {
      const q = L.pools[L.poolAt[n] - 1];
      return Math.max(L.bed[n], q.on && !q.fills ? q.lo : q.z);
    }
    return L.flo[n];
  };
  /** The height you can step off at: the top of a lift's ride, or of an updraught's throw. */
  const leave = (n, all) => {
    const lift = liftAt.get(n);
    if (lift && !lift.on) return lift.hi;
    const vent = ventAt.get(n);
    if (vent && (all || !vent.on || M.on(vent.on))) return L.flo[n] + vent.up;
    return lo(n, all);
  };
  const hi = (n) => {
    const i = n % N;
    const top = crushAt.has(i) ? crushAt.get(i).top : L.cei[i];
    return n >= N ? top : L.slab[n] ? L.sLo[n] : top;
  };
  const decorBlock = new Uint8Array(N * 2);
  const tubs = sim.decor.filter((d) => d.rail);
  for (const d of sim.decor) if (d.solid && !d.rail) decorBlock[sim.nodeAt(d.x, d.y, d.z + 0.05)] = 1;
  const cellOf = (x, y) => Math.floor(y) * w + Math.floor(x);
  const nodeOf = (e) => sim.nodeAt(e.x, e.y, sim.floorAt(e.x, e.y, e.z + 0.05) + 0.01);

  const barred = new Set(); // signals that cannot be earned from here: the way must go round what waits for them
  const earning = new Set(); // and the ones being worked out right now, so that nothing waits for itself
  let openCell = -1; // the cell we are standing in always counts as open, even if a lamp or barrel shares it
  function passable(n, allowLocked) {
    const i = n % N;
    const s = L.solid[i];
    if (s === 1 || (decorBlock[n] && n !== openCell) || (n < N && n !== openCell && tubs.some((d) => cellOf(d.x, d.y) === n))) return false;
    if (s === 2) {
      const d = L.doors[L.doorAt[i] - 1];
      if (d.kind === 'secret') return false;
      if (d.kind === 'gate') return d.open >= 0.8 || (allowLocked && !barred.has(gateAt.get(i).on));
      if (d.kind === 'crack') return d.open >= 1 || (allowLocked && !!crackAt.get(i).on && !barred.has(crackAt.get(i).on));
      if (d.key && !p.keys[d.key] && !allowLocked) return false;
    }
    return true;
  }
  /** Can we go from place a to the place b beside it by walking (stairs included) or dropping? */
  const joins = (a, b, all) => lo(b, all) - leave(a, all) <= 0.3001 && Math.min(hi(a), hi(b)) - Math.max(leave(a, all), lo(b, all)) >= 0.62;
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  function* around(c) {
    for (const [ox, oy] of NB) {
      const nx = xOf(c) + ox;
      const ny = yOf(c) + oy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      yield [ni, ox, oy];
      if (L.slab[ni]) yield [ni + N, ox, oy];
    }
  }
  /** Cutting a corner is only on where both cells beside it are level with the way. */
  function cornerFree(c, n, ox, oy, allowLocked) {
    if (leave(c, allowLocked) !== lo(c, allowLocked) || ventAt.has(n % N)) return false;
    for (const i of [yOf(c) * w + xOf(c) + ox, (yOf(c) + oy) * w + xOf(c)]) {
      const level = L.slab[i] && lo(c) >= L.sLo[i] ? i + N : i;
      if (!passable(level, allowLocked) || ventAt.has(i) || Math.abs(lo(level, allowLocked) - lo(c, allowLocked)) > 0.3001 || Math.abs(lo(level, allowLocked) - lo(n, allowLocked)) > 0.3001) return false;
    }
    return true;
  }
  // The search below runs many times a second of play, so what does not change is worked out once: how high each place
  // reaches, and its neighbours as [place, across, down, diagonal?, the two cells beside a diagonal].
  const HI = Float64Array.from({ length: N * 2 }, (_, n) => (n < N || L.slab[n - N] ? hi(n) : 0));
  const nearTo = new Array(N * 2);
  const near = (c) => nearTo[c] || (nearTo[c] = [...around(c)].filter(([n]) => L.solid[n % N] !== 1).map(([n, ox, oy]) => [n, !!(ox && oy), yOf(c) * w + xOf(c) + ox, (yOf(c) + oy) * w + xOf(c)]));
  const flat = (a, b) => Math.abs(a - b) <= 0.3001;
  /** Cost to reach `goal` from every place (Infinity where it cannot be reached). Slag and drops cost extra. */
  function field(goal, allowLocked) {
    // heights and what is open, as they are for this search (and lo now, for the cost of a climb)
    const now = new Float64Array(N * 2);
    const low = allowLocked ? new Float64Array(N * 2) : now;
    const off = new Float64Array(N * 2);
    const free = new Uint8Array(N * 2);
    for (let n = 0; n < N * 2; n++) {
      if (L.solid[n % N] === 1 || (n >= N && !L.slab[n - N])) continue;
      now[n] = lo(n);
      if (allowLocked) low[n] = lo(n, true);
      off[n] = leave(n, allowLocked);
      free[n] = passable(n, allowLocked) ? 1 : 0;
    }
    /** cornerFree(), from those */
    const corner = (c, n, i, j) => {
      if (off[c] !== low[c] || ventAt.has(n % N)) return false;
      for (const k of [i, j]) {
        const level = L.slab[k] && now[c] >= L.sLo[k] ? k + N : k;
        if (!free[level] || ventAt.has(k) || !flat(low[level], low[c]) || !flat(low[level], low[n])) return false;
      }
      return true;
    };
    const D = new Float32Array(N * 2).fill(Infinity);
    const heap = new Heap();
    D[goal] = 0;
    heap.push(0, goal);
    while (heap.size) {
      const [cost, c] = heap.pop();
      if (cost > D[c]) continue;
      for (const [n, diagonal, i, j] of near(c)) {
        if (!free[n] || low[c] - off[n] > 0.3001 || Math.min(HI[n], HI[c]) - Math.max(off[n], low[c]) < 0.62) continue;
        if (diagonal && !corner(c, n, i, j)) continue;
        const step = (diagonal ? 1.42 : 1) + (n < N && L.hazard[n] && !(allowLocked && (L.poolAt[n] || liftAt.has(n))) ? 6 : 0) + (now[n] - now[c] > 0.3001 ? 2 : 0) + (crushAt.has(n) ? 4 : 0);
        if (cost + step < D[n]) {
          D[n] = cost + step;
          heap.push(D[n], n);
        }
      }
    }
    return D;
  }
  /** Greedy walk down a field from `from` to its goal. */
  function descend(D, from, all) {
    const out = [from];
    let c = from;
    for (let g = 0; g < 4000 && D[c] > 0; g++) {
      let best = c;
      for (const [n, ox, oy] of around(c)) {
        if (D[n] < D[best] && joins(c, n, all) && (!(ox && oy) || cornerFree(c, n, ox, oy, all))) best = n;
      }
      if (best === c) break;
      c = best;
      out.push(c);
    }
    return out;
  }
  /** Can we walk straight to (x, y) without stepping off anything or into a pool? node: and end up at that place, not above it. */
  function straight(x, y, node) {
    const d = Math.hypot(x - p.x, y - p.y);
    let z = sim.floorAt(p.x, p.y, p.z + 0.05);
    for (let t = 0; t <= d; t += 0.2) {
      const cx = p.x + ((x - p.x) * t) / (d || 1);
      const cy = p.y + ((y - p.y) * t) / (d || 1);
      const f = sim.floorAt(cx, cy, z + 0.31);
      for (const [ox, oy] of [[0.27, 0.27], [-0.27, 0.27], [0.27, -0.27], [-0.27, -0.27]]) {
        const i = cellOf(cx + ox, cy + oy);
        if (L.solid[i] === 1 || (L.hazard[i] && z < L.flo[i] + 0.3) || Math.abs(sim.floorAt(cx + ox, cy + oy, z + 0.31) - f) > 0.31) return false;
      }
      if (Math.abs(f - z) > 0.31) return false;
      z = f;
    }
    return node === undefined || Math.abs(z - lo(node)) < 0.31;
  }
  /** Where to go next to reach goalCell, fetching keys and earning signals on the way. act: what to do on arrival. */
  function resolve(goalCell, depth = 0) {
    const pc = nodeOf(p);
    const D = field(goalCell, false);
    if (Number.isFinite(D[pc])) return { goal: goalCell, D };
    if (depth > 12) return null;
    const added = [];
    let found = null;
    for (let tries = 0; tries < 6 && !found; tries++) {
      const D2 = field(goalCell, true);
      if (!Number.isFinite(D2[pc])) break;
      const need = {};
      found = wayPast(descend(D2, pc, true), pc, depth, need);
      if (found || !need.name || barred.has(need.name)) break;
      // that gate cannot be opened from this side: look for a way round it
      barred.add(need.name);
      added.push(need.name);
    }
    for (const s of added) barred.delete(s);
    return found;
  }
  /** What to do about the first thing in the way along a route. need.name: the signal that could not be earned. */
  function wayPast(route, pc, depth, needs) {
    for (let k = 1; k < route.length; k++) {
      const [a, b] = [route[k - 1], route[k]];
      if (passable(b, false) && joins(a, b, false)) continue;
      const i = b % N;
      const d = L.solid[i] === 2 && L.doors[L.doorAt[i] - 1];
      if (d && d.key && !p.keys[d.key]) return fetchKey(d.key, depth + 1);
      const need = d && d.kind === 'gate' ? gateAt.get(i).on : d && d.kind === 'crack' ? crackAt.get(i).on : missing(a) || missing(b);
      if (!need) return { goal: pc, D: field(pc, false), wait: true }; // something is still on the move
      needs.name = need;
      return earn(need, depth + 1);
    }
    return { goal: pc, D: field(pc, false), wait: true };
  }
  /** The signal that place n is waiting for, if any. */
  function missing(n) {
    for (const q of [liftAt.get(n), ventAt.get(n), n < N && L.poolAt[n] ? L.pools[L.poolAt[n] - 1] : null]) if (q && q.on && !M.on(q.on) && !q.fills) return q.on;
    return null;
  }
  function fetchKey(key, depth) {
    for (const it of sim.items) {
      if (it.def.key !== key) continue;
      const r = resolve(sim.nodeAt(it.x, it.y, it.z + 0.05), depth);
      if (r) return r;
    }
    return null;
  }
  const stand = (q) => (q.up ? q.front + N : q.front);
  /** Go to `place` and do `act` there; or, if the way is shut, do whatever opens it first. */
  function goAnd(place, act, depth) {
    const r = resolve(place, depth);
    return r && r.goal === place && !r.act && !r.wait ? { ...r, act } : r;
  }
  /** How to turn on a signal. */
  function earn(name, depth = 0) {
    if (M.on(name)) return { goal: nodeOf(p), D: field(nodeOf(p), false), wait: true };
    if (depth > 12 || earning.has(name)) return null;
    earning.add(name);
    const r = howTo(name, depth);
    earning.delete(name);
    return r;
  }
  function howTo(name, depth) {
    const q = M.puzzles.find((z) => z.out === name) || M.puzzles.find((z) => z.wires && z.lamps.includes(name));
    if (!q) {
      const plate = L.plates.find((z) => z.id === name);
      if (plate) {
        const tub = sim.decor.find((d) => d.rail && Math.floor(d.rail.x + d.rail.ux * d.rail.len) === plate.at[0] && Math.floor(d.rail.y + d.rail.uy * d.rail.len) === plate.at[1]);
        if (tub) return goAnd(cellOf(tub.x - tub.rail.ux, tub.y - tub.rail.uy), { push: tub, plate }, depth);
        return goAnd(plate.cell, { stay: true }, depth);
      }
      const panel = M.byId[name];
      if (!panel) return null;
      if (panel.kind === 'target') {
        // the nearest place that has a clear shot at it
        const tx = panel.x + 0.5 + ((panel.front % w) - panel.x) * 0.52;
        const ty = panel.y + 0.5 + (((panel.front / w) | 0) - panel.y) * 0.52;
        const spots = [];
        for (let c = 0; c < N * 2; c++) {
          if (!passable(c, false) || (c >= N && !L.slab[c - N]) || Math.hypot(xOf(c) + 0.5 - tx, yOf(c) + 0.5 - ty) > 16) continue;
          if (sim.sees(xOf(c) + 0.5, yOf(c) + 0.5, lo(c) + p.eye, tx, ty, panel.z + 0.5)) spots.push(c);
        }
        const far = (c) => Math.hypot(xOf(c) + 0.5 - p.x, yOf(c) + 0.5 - p.y);
        spots.sort((c, d) => far(c) - far(d));
        const act = { shoot: { x: tx, y: ty, z: panel.z + 0.5 } };
        for (const c of spots.slice(0, 40)) {
          const D = field(c, false);
          if (Number.isFinite(D[nodeOf(p)])) return { goal: c, D, act };
        }
        return spots.length ? goAnd(spots[0], act, depth) : null;
      }
      return goAnd(stand(panel), { press: panel }, depth);
    }
    if (q.order) return goAnd(stand(M.byId[q.order[q.step]]), { press: M.byId[q.order[q.step]] }, depth);
    if (q.set) {
      const [id] = Object.entries(q.set).find(([k, v]) => M.byId[k].state !== v) || [];
      return id ? goAnd(stand(M.byId[id]), { press: M.byId[id], until: q.set[id] }, depth) : null;
    }
    if (q.wires) {
      // try every set of levers for the one that lights the lot
      const ids = Object.keys(q.wires);
      let later = null; // a way that is still opening
      for (let bits = 1; bits < 1 << ids.length; bits++) {
        const lit = new Set(q.lamps.filter((l) => M.on(l)));
        ids.forEach((id, k) => bits & (1 << k) && q.wires[id].forEach((l) => (lit.has(l) ? lit.delete(l) : lit.add(l))));
        if (lit.size !== q.lamps.length) continue;
        // the first of them that can be got at: moving one may shut the way to another
        for (let k = 0; k < ids.length; k++) {
          if (!(bits & (1 << k))) continue;
          const r = goAnd(stand(M.byId[ids[k]]), { press: M.byId[ids[k]] }, depth);
          if (r && r.act) return r;
          if (r && r.wait) later = r;
        }
      }
      return later;
    }
    if (q.all) {
      // whatever does not hold itself down comes last
      const left = q.all.filter((s) => !M.on(s));
      const tubFirst = left.sort((a, b) => holds(b) - holds(a));
      return earn(tubFirst[0], depth + 1);
    }
    if (q.taken) return fetchKey(q.taken, depth);
    if (q.enter) {
      const [x0, y0, x1, y1] = q.enter;
      let best = null;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          for (const c of [y * w + x, y * w + x + N]) {
            if (!passable(c, false) || (c >= N && !L.slab[c - N]) || lo(c) < (q.z === undefined ? -99 : q.z)) continue;
            const mid = Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2);
            if (!best || mid < best.mid) best = { c, mid };
          }
        }
      }
      return best && resolve(best.c, depth);
    }
    if (q.clear) {
      if (q.after && !M.on(q.after)) return earn(q.after, depth + 1);
      const [x0, y0, x1, y1] = q.clear;
      const left = sim.monsters.filter((m) => !m.dead && m.x >= x0 && m.x < x1 + 1 && m.y >= y0 && m.y < y1 + 1).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
      for (const m of left) {
        ignore.delete(m.id);
        const c = nodeOf(m);
        if (Number.isFinite(field(c, false)[nodeOf(p)])) return { goal: c, D: field(c, false) };
      }
      return { goal: nodeOf(p), D: field(nodeOf(p), false), wait: true };
    }
    if (q.boss) return { goal: nodeOf(boss() || p), D: field(nodeOf(boss() || p), false) };
    return null;
  }
  const holds = (name) => {
    const plate = L.plates.find((z) => z.id === name);
    if (!plate) return 1;
    return L.tubs.some((t) => Math.floor(t.tx) === plate.at[0] && Math.floor(t.ty) === plate.at[1]) ? 1 : 0;
  };

  /** Is there a drop or a bend within the next two cells of the route? */
  function path1(plan, from) {
    const path = descend(plan.D, from, false);
    return path.length > 2 && !straight(xOf(path[2]) + 0.5, yOf(path[2]) + 0.5);
  }

  // only walk to what the player can actually take: a full pack refuses ammo, full health refuses a medkit
  const full = (a) => p.ammo[a] >= p.maxAmmo[a];
  function wants(it) {
    if (it.def.key) return !p.keys[it.def.key];
    if (it.def.weapon !== undefined) return !p.owned[it.def.weapon] || !full(BS.WEAPONS[it.def.weapon].ammo);
    switch (it.type) {
      case 'tonic':
      case 'medkit':
        return p.health < 100;
      case 'vest':
        return p.armor < 100 || p.armorType < 1;
      case 'plate':
        return p.armor < 200 || p.armorType < 2;
      case 'bullets':
      case 'clip':
        return !full('bullets');
      case 'shells':
        return !full('shells');
      case 'charges':
        return !full('charges');
      case 'cells':
        return !full('cells');
      default:
        return true;
    }
  }

  // the cell to stand on to press the exit switch, and the switch to face. A level with no switch (the boss level)
  // ends when the boss dies, so there the bot walks toward the boss instead.
  const sw = L.switches[0];
  const bossLevel = !sw;
  let exitCell = -1;
  if (sw) {
    const stand = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ox, oy]) => [sw.x + ox, sw.y + oy]).find(([x, y]) => x >= 0 && y >= 0 && x < w && y < h && L.solid[y * w + x] === 0);
    exitCell = stand[1] * w + stand[0];
  }
  const boss = () => sim.monsters.find((m) => m.def && m.def.boss && !m.dead);
  // a gun in plain sight is worth a walk, as it would be to anyone
  let prize = null;
  const refused = new Set();
  function spotPrize() {
    if (prize && (!sim.items.includes(prize.it) || sim.tics > prize.until)) {
      refused.add(prize.it);
      prize = null;
    }
    if (prize) return;
    for (const it of sim.items) {
      if (refused.has(it) || it.def.weapon === undefined || p.owned[it.def.weapon]) continue;
      if (Math.hypot(it.x - p.x, it.y - p.y) > 10 || !sim.sees(p.x, p.y, p.z + p.eye, it.x, it.y, it.z + 0.2)) continue;
      const node = sim.nodeAt(it.x, it.y, it.z + 0.05);
      if (Number.isFinite(field(node, false)[nodeOf(p)])) prize = { it, node, until: sim.tics + 25 * BS.TICRATE };
      else refused.add(it);
    }
  }
  const goalCell = () => {
    if (prize) return prize.node;
    if (!bossLevel) return exitCell;
    const b = boss();
    return nodeOf(b || p);
  };

  let plan = null;
  let lastPos = [p.x, p.y];
  let stuckFor = 0;
  let wiggle = 0;
  let wiggleDir = 1;
  let dodge = 1;
  let rs = (seed * 2654435761) >>> 0; // a tiny seeded generator, so a run is the same every time
  const rng = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  let foeTime = 0;
  let lastFoe = null;
  const ignore = new Set();
  const chased = new Map(); // tics spent walking to each pickup
  const maxTics = maxSeconds * BS.TICRATE;
  let why = '';

  if (log) globalThis.PLAN = () => plan && `${xOf(plan.goal)},${yOf(plan.goal)}${plan.goal >= N ? '^' : ''} ${Object.keys(plan.act || {})}${plan.wait ? ' wait' : ''}`;
  while (sim.state === 'play' && sim.tics < maxTics) {
    const t = sim.tics;
    const cmd = { run: true };
    const pc = nodeOf(p);
    if (!plan || t % 10 === 0 || (plan && plan.D[pc] === Infinity)) {
      openCell = pc;
      if (t % 10 === 0) spotPrize();
      const was = plan && plan.act;
      plan = resolve(goalCell());
      if (plan && plan.act && was && was.press === plan.act.press && was.pressed && t - was.at < 25) Object.assign(plan.act, { pressed: true, at: was.at });
      if (plan && plan.act && plan.act.at === undefined) plan.act.at = t;
    }
    if (!plan) {
      if (log) log(`t ${t}: no plan from ${xOf(pc)},${yOf(pc)} (height ${p.z.toFixed(2)}) to ${xOf(goalCell())},${yOf(goalCell())}`);
      why = bossLevel ? 'no route to the boss' : 'no route to the exit';
      break;
    }

    // who can we see?
    let foe = null;
    let fd = 1e9;
    for (const m of sim.monsters) {
      if (m.dead || ignore.has(m.id)) continue;
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d < 9 && d < fd && sim.canSee(p, m)) {
        foe = m;
        fd = d;
      }
    }
    if (foe !== lastFoe) {
      lastFoe = foe;
      foeTime = 0;
    } else if (foe && ++foeTime > 700) {
      ignore.add(foe.id);
      foe = null;
    }

    // weapon choice
    const have = (i, ammo, n) => p.owned[i] && p.ammo[ammo] >= n;
    let want = 0;
    if (foe && foe.def && foe.def.boss && have(4, 'charges', 1) && fd > 5) want = 4;
    else if (have(5, 'cells', 10)) want = 5;
    else if (have(3, 'bullets', 20)) want = 3;
    else if (have(2, 'shells', 2) && (!foe || fd < 6)) want = 2;
    else if (have(1, 'bullets', 1)) want = 1;
    if (want !== p.weapon && p.pending < 0 && t % 10 === 0) cmd.slot = want;

    // steering target
    let tx;
    let ty;
    let hold = false;
    let pitch = 0;
    const act = plan.act;
    const next = descend(plan.D, pc, false)[1];
    const riding = !foe && ((liftAt.has(pc) && !liftAt.get(pc).on && next !== undefined && lo(next) > p.z + 0.3) || plan.wait);
    let still = false; // stand where we are
    if (foe) {
      tx = foe.x;
      ty = foe.y;
      pitch = Math.atan2(foe.z + foe.tall * 0.55 - (p.z + p.eye), Math.max(0.3, fd));
      if (p.weapon !== 0 && fd < 3) hold = true;
      if (p.weapon !== 0 && fd >= 3) hold = fd < 7;
    } else {
      // pick up anything useful in plain sight (keys always)
      let item = null;
      let id = 1e9;
      for (const it of sim.items) {
        const d = Math.hypot(it.x - p.x, it.y - p.y);
        if (d > 5 || d >= id || chased.get(it) > 300 || Math.abs(it.z - p.z) > 1.3 || !sim.sees(p.x, p.y, p.z + p.eye, it.x, it.y, it.z + 0.2)) continue;
        const useful = wants(it);
        const hz = L.hazard[cellOf(it.x, it.y)];
        if (useful && !hz && !decorBlock[cellOf(it.x, it.y)] && straight(it.x, it.y)) {
          item = it;
          id = d;
        }
      }
      if (item) {
        // one we cannot get to after all is not worth walking up and down for
        chased.set(item, (chased.get(item) || 0) + 1);
        tx = item.x;
        ty = item.y;
      } else {
        const path = descend(plan.D, pc, false);
        // aim for the furthest cell on the route that we can walk to in a straight line
        let k = Math.min(path.length - 1, 4);
        for (; k > 1; k--) if (straight(xOf(path[k]) + 0.5, yOf(path[k]) + 0.5, path[k])) break;
        const c = path[Math.max(1, k)] === undefined ? pc : path[Math.max(1, k)];
        tx = xOf(c) + 0.5;
        ty = yOf(c) + 0.5;
        if (sw && pc === plan.goal && plan.goal === exitCell) {
          tx = sw.x + 0.5;
          ty = sw.y + 0.5;
        }
        const nx = path[1];
        if (riding) {
          // up we go: wait in the middle
          tx = xOf(pc) + 0.5;
          ty = yOf(pc) + 0.5;
          still = Math.hypot(tx - p.x, ty - p.y) < 0.2 || plan.wait;
        } else if (!p.ground && nx !== undefined && ventAt.has(pc)) {
          tx = xOf(nx) + 0.5;
          ty = yOf(nx) + 0.5;
          still = p.z < lo(nx) - 0.05; // blown upwards: drift over once we are high enough
        } else if (nx !== undefined) {
          const lift = [nx, path[2]].map((c) => c !== undefined && liftAt.get(c)).find((q) => q && !q.on);
          if (lift && !lift.cells.includes(pc) && lift.z > lift.lo + 0.25 && p.z < lift.z - 0.3) still = true; // let it come down
          const stamp = !crushAt.has(pc) && [nx, path[2]].map((c) => c !== undefined && crushAt.get(c)).find(Boolean);
          if (stamp && M.stayUp(stamp) < 0.9 && stamp.wait > 1) still = true;
          if (ventAt.has(pc) || ventAt.has(nx)) {
            tx = xOf(nx) + 0.5;
            ty = yOf(nx) + 0.5;
          }
        }
        if (act && pc === plan.goal) {
          if (act.press) {
            tx = act.press.x + 0.5;
            ty = act.press.y + 0.5;
            still = true;
            const facing = Math.abs(BS.normAngle(Math.atan2(ty - p.y, tx - p.x) - p.angle)) < 0.2;
            const done = act.until !== undefined ? act.press.state === act.until : act.pressed;
            if (facing && !done) {
              cmd.use = t % 8 < 4;
              if (cmd.use && !p.useHeld && act.until === undefined) act.pressed = true;
            }
          } else if (act.shoot) {
            tx = act.shoot.x;
            ty = act.shoot.y;
            still = true;
            pitch = Math.atan2(act.shoot.z - (p.z + p.eye), Math.hypot(tx - p.x, ty - p.y));
            cmd.fire = Math.abs(BS.normAngle(Math.atan2(ty - p.y, tx - p.x) - p.angle)) < 0.05 && Math.abs(pitch - p.pitch) < 0.05;
          } else if (act.stay) {
            tx = xOf(pc) + 0.5;
            ty = yOf(pc) + 0.5;
            still = Math.hypot(tx - p.x, ty - p.y) < 0.2;
          }
        }
        if (act && act.push && Math.hypot(act.push.x - p.x, act.push.y - p.y) < 1.7) {
          const { rail } = act.push;
          const off = rail.ux ? p.y - act.push.y : p.x - act.push.x;
          if (Math.abs(off) < 0.14 && (act.push.x - p.x) * rail.ux + (act.push.y - p.y) * rail.uy > 0) {
            tx = act.push.x + rail.ux * 3;
            ty = act.push.y + rail.uy * 3;
          } else {
            tx = act.push.x - rail.ux;
            ty = act.push.y - rail.uy;
          }
        }
        // a shut door right ahead: open it
        for (let s = 0.4; s <= 1.3; s += 0.3) {
          const dc = cellOf(p.x + Math.cos(p.angle) * s, p.y + Math.sin(p.angle) * s);
          if (L.solid[dc] === 2 && L.doors[L.doorAt[dc] - 1].open < 0.8 && passable(dc, false)) cmd.use = t % 8 < 4;
        }
        if (sw && pc === exitCell) cmd.use = t % 8 < 4;
      }
    }
    const ang = Math.atan2(ty - p.y, tx - p.x);
    const diff = BS.normAngle(ang - p.angle);
    cmd.turnRad = clamp(diff, -0.22, 0.22);
    cmd.lookRad = clamp(pitch - p.pitch, -0.15, 0.15);
    if (foe) cmd.fire = Math.abs(diff) < 0.09 && Math.abs(pitch - p.pitch) < 0.1 && (p.weapon !== 0 || fd < 1.1);
    // full speed only when roughly facing the way we are going: overshooting a corner on a bridge is a long way down
    cmd.run = Math.abs(diff) < 0.35 && (foe || !path1(plan, pc));
    if (!hold && !still && Math.abs(diff) < 0.7 && pc !== exitCell) cmd.fwd = 1;
    else if (foe && p.weapon === 0 && fd >= 1.1 && Math.abs(diff) < 0.7) cmd.fwd = 1;
    if (foe && fd < 2 && p.weapon !== 0 && !cmd.fwd) cmd.fwd = -1;

    // chasing a foe we cannot walk to (it is up on a gallery, or across a pit): shoot from here, or carry on with the route
    if (foe && cmd.fwd > 0 && !straight(foe.x, foe.y)) cmd.fwd = 0;

    // nobody stands toe to toe with the boss: keep off, and sidestep
    if (foe && foe.def.boss && fd < 11) {
      if (t % 45 === 0) dodge = rng() < 0.5 ? -1 : 1;
      cmd.fwd = fd < 7 ? -1 : 0;
      cmd.side = dodge;
      cmd.run = true;
    }

    // stuck? wiggle for a while
    if (t % 60 === 0) {
      const moved = Math.hypot(p.x - lastPos[0], p.y - lastPos[1]);
      lastPos = [p.x, p.y];
      stuckFor = !foe && p.ground && !still && moved < 0.2 && pc !== exitCell ? stuckFor + 1 : 0;
      if (stuckFor >= 2) {
        wiggle = 25;
        wiggleDir = rng() < 0.5 ? 1 : -1;
        stuckFor = 0;
        if (log) log(`stuck at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`);
      }
    }
    if (wiggle > 0) {
      wiggle--;
      cmd.side = wiggleDir;
      cmd.fwd = wiggle > 12 ? -1 : 1;
      cmd.fire = true;
    }
    // sidestep a slow hostile shot that is flying at us (people do; without it the bot just stands in the way)
    if (!wiggle && !still && straight(p.x - Math.sin(p.angle) * 0.7, p.y + Math.cos(p.angle) * 0.7) && straight(p.x + Math.sin(p.angle) * 0.7, p.y - Math.cos(p.angle) * 0.7)) {
      for (const pr of sim.projectiles) {
        if (pr.def.fromPlayer) continue;
        const sp = Math.hypot(pr.vx, pr.vy);
        const rx = pr.x - p.x;
        const ry = pr.y - p.y;
        if (sp === 0 || Math.hypot(rx, ry) > 6 || rx * pr.vx + ry * pr.vy >= 0) continue;
        const off = ((p.x - pr.x) * -pr.vy + (p.y - pr.y) * pr.vx) / sp; // how far we are from the shot's line, and on which side
        if (Math.abs(off) > 0.9) continue;
        const sgn = off >= 0 ? 1 : -1;
        cmd.side = clamp(((-pr.vy / sp) * sgn * -Math.sin(p.angle) + (pr.vx / sp) * sgn * Math.cos(p.angle)) * 2, -1, 1);
        break;
      }
    }
    sim.tic(cmd);
    sim.events.length = 0;
  }
  if (!why) why = sim.state === 'done' ? '' : p.dead ? 'died' : 'ran out of time';
  return { done: sim.state === 'done', dead: p.dead, tics: sim.tics, seconds: sim.tics / BS.TICRATE, stats: { ...sim.stats }, why, sim };
}

module.exports = { load, playLevel };
