// A scripted player for Blackseam, used by the tests to prove every level can be finished. It loads the game's own
// simulation (levels.js, sim.js, ai.js: plain scripts that run in Node), then walks the level the way a person would:
// plan a route to the exit switch, fetch any key a locked door needs, open doors, shoot what it can see, press the switch.
// It walks, climbs stairs and drops off ledges, but it never jumps: so if it can finish a level, no key or exit needs a jump.
const path = require('path');

const GAME = path.resolve(__dirname, '..', '..', 'games', 'blackseam');

function load() {
  global.window = global;
  global.WorkGames = global.WorkGames || {};
  for (const file of ['levels.js', 'sim.js', 'ai.js']) require(path.join(GAME, file));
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
  const lo = (n) => (n >= N ? L.sHi[n - N] : L.flo[n]);
  const hi = (n) => (n >= N ? L.cei[n - N] : L.slab[n] ? L.sLo[n] : L.cei[n]);
  const decorBlock = new Uint8Array(N * 2);
  for (const d of sim.decor) if (d.solid) decorBlock[sim.nodeAt(d.x, d.y, d.z + 0.05)] = 1;
  const cellOf = (x, y) => Math.floor(y) * w + Math.floor(x);
  const nodeOf = (e) => sim.nodeAt(e.x, e.y, sim.floorAt(e.x, e.y, e.z + 0.05) + 0.01);

  let openCell = -1; // the cell we are standing in always counts as open, even if a lamp or barrel shares it
  function passable(n, allowLocked) {
    const i = n % N;
    const s = L.solid[i];
    if (s === 1 || (decorBlock[n] && n !== openCell)) return false;
    if (s === 2) {
      const d = L.doors[L.doorAt[i] - 1];
      if (d.kind === 'secret') return false;
      if (d.key && !p.keys[d.key] && !allowLocked) return false;
    }
    return true;
  }
  /** Can we go from place a to the place b beside it by walking (stairs included) or dropping? */
  const joins = (a, b) => lo(b) - lo(a) <= 0.3001 && Math.min(hi(a), hi(b)) - Math.max(lo(a), lo(b)) >= 0.64;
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
    for (const i of [yOf(c) * w + xOf(c) + ox, (yOf(c) + oy) * w + xOf(c)]) {
      const level = L.slab[i] && lo(c) >= L.sLo[i] ? i + N : i;
      if (!passable(level, allowLocked) || Math.abs(lo(level) - lo(c)) > 0.3001 || Math.abs(lo(level) - lo(n)) > 0.3001) return false;
    }
    return true;
  }
  /** Cost to reach `goal` from every place (Infinity where it cannot be reached). Slag and drops cost extra. */
  function field(goal, allowLocked) {
    const D = new Float32Array(N * 2).fill(Infinity);
    const heap = new Heap();
    D[goal] = 0;
    heap.push(0, goal);
    while (heap.size) {
      const [cost, c] = heap.pop();
      if (cost > D[c]) continue;
      for (const [n, ox, oy] of around(c)) {
        if (!passable(n, allowLocked) || !joins(n, c)) continue;
        if (ox && oy && !cornerFree(c, n, ox, oy, allowLocked)) continue;
        const step = (ox && oy ? 1.42 : 1) + (n < N && L.hazard[n] ? 6 : 0) + (lo(n) - lo(c) > 0.3001 ? 2 : 0);
        if (cost + step < D[n]) {
          D[n] = cost + step;
          heap.push(D[n], n);
        }
      }
    }
    return D;
  }
  /** Greedy walk down a field from `from` to its goal. */
  function descend(D, from) {
    const out = [from];
    let c = from;
    for (let g = 0; g < 4000 && D[c] > 0; g++) {
      let best = c;
      for (const [n, ox, oy] of around(c)) {
        if (D[n] < D[best] && joins(c, n) && (!(ox && oy) || cornerFree(c, n, ox, oy, true))) best = n;
      }
      if (best === c) break;
      c = best;
      out.push(c);
    }
    return out;
  }
  /** Can we walk straight to (x, y) without stepping off anything or into a pool? */
  function straight(x, y) {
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
    return true;
  }
  /** Where to go next to reach goalCell, fetching keys for locked doors on the way. */
  function resolve(goalCell, depth = 0) {
    const pc = nodeOf(p);
    const D = field(goalCell, false);
    if (Number.isFinite(D[pc])) return { goal: goalCell, D };
    if (depth > 4) return null;
    const D2 = field(goalCell, true);
    if (!Number.isFinite(D2[pc])) return null;
    const lock = descend(D2, pc)
      .map((n) => L.solid[n % N] === 2 && L.doors[L.doorAt[n % N] - 1])
      .find((d) => d && d.key && !p.keys[d.key]);
    if (!lock) return null;
    for (const it of sim.items) {
      if (it.def.key !== lock.key) continue;
      const r = resolve(sim.nodeAt(it.x, it.y, it.z + 0.05), depth + 1);
      if (r) return r;
    }
    return null;
  }

  /** Is there a drop or a bend within the next two cells of the route? */
  function path1(plan, from) {
    const path = descend(plan.D, from);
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
  let rs = (seed * 2654435761) >>> 0; // a tiny seeded generator, so a run is the same every time
  const rng = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  let foeTime = 0;
  let lastFoe = null;
  const ignore = new Set();
  const maxTics = maxSeconds * BS.TICRATE;
  let why = '';

  while (sim.state === 'play' && sim.tics < maxTics) {
    const t = sim.tics;
    const cmd = { run: true };
    const pc = nodeOf(p);
    if (!plan || t % 10 === 0 || (plan && plan.D[pc] === Infinity)) {
      openCell = pc;
      if (t % 10 === 0) spotPrize();
      plan = resolve(goalCell());
    }
    if (!plan) {
      if (log) log(`no plan from ${xOf(pc)},${yOf(pc)} (height ${p.z.toFixed(2)}) to ${xOf(goalCell())},${yOf(goalCell())}`);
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
        if (d > 5 || d >= id || Math.abs(it.z - p.z) > 1.3 || !sim.sees(p.x, p.y, p.z + p.eye, it.x, it.y, it.z + 0.2)) continue;
        const useful = wants(it);
        const hz = L.hazard[cellOf(it.x, it.y)];
        if (useful && !hz && !decorBlock[cellOf(it.x, it.y)] && straight(it.x, it.y)) {
          item = it;
          id = d;
        }
      }
      if (item) {
        tx = item.x;
        ty = item.y;
      } else {
        const path = descend(plan.D, pc);
        // aim for the furthest cell on the route that we can walk to in a straight line
        let k = Math.min(path.length - 1, 4);
        for (; k > 1; k--) if (straight(xOf(path[k]) + 0.5, yOf(path[k]) + 0.5)) break;
        const c = path[Math.max(1, k)] === undefined ? pc : path[Math.max(1, k)];
        tx = xOf(c) + 0.5;
        ty = yOf(c) + 0.5;
        if (sw && pc === plan.goal && plan.goal === exitCell) {
          tx = sw.x + 0.5;
          ty = sw.y + 0.5;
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
    if (!hold && Math.abs(diff) < 0.7 && pc !== exitCell) cmd.fwd = 1;
    else if (foe && p.weapon === 0 && fd >= 1.1 && Math.abs(diff) < 0.7) cmd.fwd = 1;
    if (foe && fd < 2 && p.weapon !== 0 && !cmd.fwd) cmd.fwd = -1;

    // chasing a foe we cannot walk to (it is up on a gallery, or across a pit): shoot from here, or carry on with the route
    if (foe && cmd.fwd > 0 && !straight(foe.x, foe.y)) cmd.fwd = 0;

    // stuck? wiggle for a while
    if (t % 60 === 0) {
      const moved = Math.hypot(p.x - lastPos[0], p.y - lastPos[1]);
      lastPos = [p.x, p.y];
      stuckFor = !foe && p.ground && moved < 0.2 && pc !== exitCell ? stuckFor + 1 : 0;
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
    if (!wiggle && straight(p.x - Math.sin(p.angle) * 0.7, p.y + Math.cos(p.angle) * 0.7) && straight(p.x + Math.sin(p.angle) * 0.7, p.y - Math.cos(p.angle) * 0.7)) {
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
