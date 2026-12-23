// Where can you get to in a Blackseam level, and what can you set off on the way? Used by the level tests and handy while
// building a level. It works on the parsed map alone, without playing: a place is a cell (i) or the top of the slab over it
// (i + N), and a state is the keys you hold, the signals that are on and whether secret doors count as open.
//
//   const map = makeMap(BS, def)
//   map.explore(start, state, climb)   go everywhere, take every key and work every machine in reach, until nothing is new.
//                                      Returns { seen, state, steps }: steps is what was gained, in order
//   map.flood(start, state, climb)     only the walking part
//
// climb is how far up one move may go: FOOT (walking), or JUMP (a jump and a pull-up). Going down is always allowed.
const FOOT = 0.301;
const JUMP = 1.2;

function makeMap(BS, def) {
  const L = BS.parseLevel(def);
  const sim = BS.makeSim(def, { skill: 3, seed: 1 }); // for lines of sight
  const { w, h } = L;
  const N = w * h;
  const TALL = BS.MOVE.tall;
  const xy = (c) => `${(c % N) % w},${((c % N) / w) | 0}${c >= N ? '^' : ''}`;

  const liftAt = new Map();
  for (const q of L.lifts) for (const c of q.cells) liftAt.set(c, q);
  const poolOf = (c) => L.pools[L.poolAt[c] - 1];
  const ventAt = new Map();
  for (const q of L.vents) for (const c of q.cells) ventAt.set(c, q);
  const gateAt = new Map(L.gates.map((g) => [g.door.cell, g]));
  const crackAt = new Map(L.cracks.map((g) => [g.door.cell, g]));

  /** The floor of place c in this state. Lifts you ride count at the bottom; leave() is how high they take you. */
  function lo(c, st) {
    if (c >= N) return L.sHi[c - N];
    const lift = liftAt.get(c);
    if (lift) return lift.on ? (st.sig.has(lift.on) !== lift.down ? lift.hi : lift.lo) : lift.lo;
    const pool = poolOf(c);
    if (pool) return Math.max(L.bed[c], (pool.on ? st.sig.has(pool.on) === pool.fills : !pool.fills) ? pool.hi : pool.lo);
    return L.bed[c];
  }
  function leave(c, st) {
    const lift = liftAt.get(c);
    if (lift && !lift.on) return lift.hi;
    const vent = ventAt.get(c);
    if (vent && (!vent.on || st.sig.has(vent.on))) return lo(c, st) + vent.up;
    return lo(c, st);
  }
  const hi = (c) => (c >= N ? L.cei[c - N] : L.slab[c] ? L.sLo[c] : L.cei[c]);
  const solidDecor = new Set();
  const placeOf = (t) => {
    const c = t.cy * w + t.cx;
    return L.slab[c] && t.z >= L.sHi[c] - 0.01 ? c + N : c;
  };
  for (const t of L.things) if (t.kind === 'decor' && ['barrel', 'fireBarrel', 'lamp', 'post', 'crate'].includes(t.type)) solidDecor.add(placeOf(t));

  function shut(c, st) {
    const i = c % N;
    if (L.solid[i] === 1) return true;
    if (L.solid[i] !== 2) return false;
    const gate = gateAt.get(i);
    if (gate) return !(gate.open || st.sig.has(gate.on)); // a gate that starts open only shuts for a fight
    const crack = crackAt.get(i);
    if (crack) return !(crack.on ? st.sig.has(crack.on) : st.secrets);
    const d = L.doors[L.doorAt[i] - 1];
    return d.kind === 'secret' ? !st.secrets : !!d.key && !st.keys.has(d.key);
  }
  function joins(a, b, st, climb) {
    const from = leave(a, st);
    const top = Math.max(from, lo(b, st));
    return lo(b, st) - from <= climb && Math.min(hi(a), hi(b)) - top >= TALL;
  }
  function* beside(c) {
    const x = (c % N) % w;
    const y = ((c % N) / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      yield ny * w + nx;
      if (L.slab[ny * w + nx]) yield ny * w + nx + N;
    }
  }
  /** Everywhere you can get to from the places in `from`; back: everywhere you can get to them from. */
  function flood(from, st, climb, back = false) {
    const seen = new Uint8Array(N * 2);
    const q = [].concat(from);
    for (const c of q) seen[c] = 1;
    while (q.length) {
      const c = q.pop();
      for (const n of beside(c)) {
        // jumpers can use a barrel or a crate as a step, so scenery only blocks people on foot
        if (seen[n] || shut(n, st) || (climb < JUMP && solidDecor.has(n))) continue;
        if (!(back ? joins(n, c, st, climb) : joins(c, n, st, climb))) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
    return seen;
  }

  // the keys lying about, the walls you can press, and who sees which target
  const keys = L.things.filter((t) => t.kind === 'item' && t.type.startsWith('key')).map((t) => ({ key: t.type.slice(3).toLowerCase(), place: placeOf(t) }));
  const frontOf = (p) => (p.up ? p.front + N : p.front);
  function sightOf(p) {
    if (p.sight) return p.sight;
    p.sight = [];
    const tx = (p.front % w) + 0.5 + (p.x - (p.front % w)) * 0.48;
    const ty = ((p.front / w) | 0) + 0.5 + (p.y - ((p.front / w) | 0)) * 0.48;
    for (let c = 0; c < N * 2; c++) {
      const i = c % N;
      if (L.solid[i] !== 0 || (c >= N && !L.slab[i])) continue;
      const x = (i % w) + 0.5;
      const y = ((i / w) | 0) + 0.5;
      if (Math.hypot(x - tx, y - ty) < 22 && sim.sees(x, y, (c >= N ? L.sHi[i] : L.bed[i]) + BS.MOVE.eye, tx, ty, p.z + 0.5)) p.sight.push(c);
    }
    return p.sight;
  }
  const newState = (o = {}) => ({ keys: new Set(o.keys || []), sig: new Set(o.sig || L.puzzles.flatMap((q) => q.start || [])), secrets: !!o.secrets });
  const inRect = (c, [x0, y0, x1, y1]) => (c % N) % w >= x0 && (c % N) % w <= x1 && ((c % N) / w | 0) >= y0 && ((c % N) / w | 0) <= y1;

  const bosses = L.things.filter((t) => t.type === 'motherlode').map(placeOf);
  /**
   * Play out a set of levers that each flip several signals, from the state st: which ones can be got at changes as they
   * flip. solved: some way of pulling them turns everything on. dead: the settings you could get stuck in.
   */
  function valves(q, st, climb) {
    const lamps = [...new Set(Object.values(q.wires).flat())];
    const nameOf = (sig) => lamps.filter((l) => sig.has(l)).join(' ');
    const nodes = new Map();
    const todo = [new Set(st.sig)];
    nodes.set(nameOf(st.sig), []);
    while (todo.length) {
      const sig = todo.pop();
      const now = newState({ keys: st.keys, sig, secrets: st.secrets });
      if (lamps.every((l) => sig.has(l))) continue; // solved: they lock
      const seen = flood(start, now, climb);
      for (const [id, flips] of Object.entries(q.wires)) {
        const p = L.panels.find((z) => z.id === id);
        const c = frontOf(p);
        const hand = lo(c, now) + BS.MOVE.eye;
        if (!seen[c] || hand < p.z - 0.1 || hand > p.z + 1.1) continue;
        const next = new Set(sig);
        for (const l of flips) if (!next.delete(l)) next.add(l);
        nodes.get(nameOf(sig)).push(nameOf(next));
        if (nodes.has(nameOf(next))) continue;
        nodes.set(nameOf(next), []);
        todo.push(next);
      }
    }
    const good = new Set([lamps.join(' ')]);
    for (let more = true; more; ) {
      more = false;
      for (const [name, to] of nodes) if (!good.has(name) && to.some((t) => good.has(t))) more = !!good.add(name);
    }
    return { solved: nodes.has(lamps.join(' ')), dead: [...nodes.keys()].filter((n) => !good.has(n)) };
  }

  /** Everything new that can be gained from the places in `seen`: [name, how]. Changes st. */
  function gain(seen, st, climb) {
    const got = [];
    const turn = (s) => {
      if (st.sig.has(s)) return;
      st.sig.add(s);
      got.push(s);
    };
    for (const k of keys) {
      if (st.keys.has(k.key) || !seen[k.place]) continue;
      st.keys.add(k.key);
      got.push(`${k.key} key`);
    }
    const reach = {};
    for (const p of L.panels) reach[p.id] = p.kind === 'target' ? sightOf(p).some((c) => seen[c]) : !!seen[frontOf(p)];
    const held = (id) => L.puzzles.some((q) => (q.order && q.order.includes(id)) || (q.set && id in q.set) || (q.wires && id in q.wires));
    for (const p of L.panels) if (['button', 'lever', 'target', 'plunger'].includes(p.kind) && reach[p.id] && !held(p.id)) turn(p.id);
    // a plate can be stood on, or have a tub rolled onto it: from the end the tub starts at
    for (const q of L.plates) {
      const tub = L.tubs.find((t) => Math.floor(t.tx) === q.at[0] && Math.floor(t.ty) === q.at[1]);
      if (tub) {
        const ux = Math.sign(tub.tx - tub.x);
        const uy = Math.sign(tub.ty - tub.y);
        if (seen[Math.floor(tub.y - uy) * w + Math.floor(tub.x - ux)]) turn(q.id);
      } else if (seen[q.cell]) turn(q.id);
    }
    for (const q of L.puzzles) {
      if (st.sig.has(q.out)) continue;
      let ok = false;
      if (q.order) ok = q.order.every((id) => reach[id]);
      else if (q.set) ok = Object.keys(q.set).every((id) => reach[id]);
      else if (q.wires) {
        ok = valves(q, st, climb).solved;
        if (ok) Object.values(q.wires).flat().forEach((s) => st.sig.add(s));
      } else if (q.all) ok = q.all.every((s) => st.sig.has(s));
      else if (q.enter) {
        for (let c = 0; c < N * 2 && !ok; c++) ok = seen[c] && inRect(c, q.enter) && lo(c, st) >= (q.z === undefined ? -99 : q.z) - 0.01;
      } else if (q.clear) ok = !q.after || st.sig.has(q.after);
      else if (q.taken) ok = st.keys.has(q.taken);
      else if (q.boss) ok = bosses.some((c) => seen[c]);
      if (ok) turn(q.out);
    }
    return got;
  }
  function explore(start, st0, climb) {
    const st = newState({ keys: st0.keys, sig: st0.sig, secrets: st0.secrets });
    const steps = [];
    const all = new Uint8Array(N * 2); // places reached at any stage
    let seen;
    for (let g = 0; g < 60; g++) {
      seen = flood(start, st, climb);
      seen.forEach((v, c) => v && (all[c] = 1));
      const before = newState({ keys: st.keys, sig: st.sig, secrets: st.secrets });
      const got = gain(seen, st, climb);
      if (!got.length) break;
      steps.push({ got, seen, before });
    }
    return { seen, all, state: st, steps };
  }
  const start = Math.floor(L.start.y) * w + Math.floor(L.start.x);
  return { valves, L, sim, N, w, h, xy, lo, hi, leave, shut, joins, beside, flood, explore, newState, placeOf, frontOf, sightOf, start, liftAt, ventAt, gateAt, crackAt, solidDecor, inRect };
}
module.exports = { makeMap, FOOT, JUMP };
