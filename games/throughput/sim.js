// Throughput: road network and traffic simulation. Plain script: adds WorkGames.throughput.createSim().
//
// Roads are chains of lattice edges between junctions. Each road carries one lane each way (two
// when widened); an approach can have a short turn pocket. Vehicles follow the car in front with
// the Intelligent Driver Model and cross junctions on Bezier paths. A junction lets a vehicle in
// only when its control allows it, its exit has room ("don't block the box"), nothing conflicting
// is inside, and no conflicting vehicle with right of way is about to arrive.
//
// Right-hand traffic. Screen coordinates: y points down, so a positive change of heading is a
// right turn and the right-hand side of heading (cos a, sin a) is (-sin a, cos a).
(function (WG) {
  'use strict';
  const TP = WG.throughput;

  const LW = 7; // lane width
  const JR = 13; // junction radius (where roads stop and junction paths start)
  const JR_WIDE = 17;
  const RB_TRIM = 42; // roundabout: roads stop here
  const RB_RING = 27; // roundabout: lane centre radius
  const RB_IN = 0.42; // roundabout: angle from an arm to where its traffic joins / leaves the ring
  const POCKET = 54; // turn pocket length
  const GAP_T = 3.2; // seconds of gap a vehicle wants before pulling out in front of priority traffic
  const STOP_T = 0.6; // seconds a vehicle must stand still at a stop sign
  TP.LW = LW;
  TP.RB_RING = RB_RING;

  // Vehicle models: length, width, IDM acceleration, comfortable braking, gap, headway, speed factor.
  TP.VEHICLES = {
    car: { len: 9, wid: 5, a: 46, b: 72, s0: 3, T: 0.9, vmul: 1 },
    van: { len: 11, wid: 5.6, a: 36, b: 64, s0: 3.2, T: 1.0, vmul: 1 },
    hauler: { len: 14, wid: 6, a: 26, b: 56, s0: 3.5, T: 1.1, vmul: 0.92 },
    freighter: { len: 20, wid: 6.4, a: 18, b: 48, s0: 4, T: 1.25, vmul: 0.82 },
    express: { len: 13, wid: 5.8, a: 40, b: 70, s0: 3.2, T: 0.95, vmul: 1.3 },
  };

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const wrapPos = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  TP.edgeKey = edgeKey;

  // ------------------------------------------------------------------ polylines
  function polyline(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  /** Point, heading at distance u along a polyline (clamped). */
  function along(pl, u, out) {
    const { pts, cum } = pl;
    if (u <= 0) u = 0;
    if (u >= pl.len) u = pl.len;
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= u) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const seg = cum[hi] - cum[lo] || 1;
    const t = (u - cum[lo]) / seg;
    out = out || {};
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.ang = Math.atan2(b.y - a.y, b.x - a.x);
    return out;
  }
  TP.along = along;
  function bezier(p0, p1, p2, p3, n) {
    const out = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      out.push({
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
      });
    }
    return out;
  }
  function polyMinDist(a, b) {
    let d = Infinity;
    for (let i = 0; i < a.length - 1; i++) {
      for (let j = 0; j < b.length - 1; j++) {
        if (TP.segsCross(a[i], a[i + 1], b[j], b[j + 1])) return 0;
        d = Math.min(d, TP.segDist(a[i].x, a[i].y, b[j].x, b[j].y, b[j + 1].x, b[j + 1].y), TP.segDist(b[j].x, b[j].y, a[i].x, a[i].y, a[i + 1].x, a[i + 1].y));
      }
    }
    return d;
  }

  // ------------------------------------------------------------------ network
  /**
   * Build the road network from the world plus the player's changes:
   * mods = { extra: [[a, b, flags]], widened: Set(edgeKey), pockets: Set(approachKey), controls: Map(nodeId → control) }
   */
  function buildNetwork(world, mods) {
    const nodes = world.nodes;
    const edges = world.edges.map((e) => ({ ...e }));
    for (const [a, b, flags] of mods.extra || []) edges.push({ a, b, ...(flags || {}) });
    const deg = new Map();
    for (const e of edges) {
      deg.set(e.a, (deg.get(e.a) || 0) + 1);
      deg.set(e.b, (deg.get(e.b) || 0) + 1);
    }

    // Junctions and terminals first: their sizes decide where roads stop.
    const junctions = new Map();
    const terminals = new Map();
    const chains = TP.chains(nodes, edges);
    const keyNodes = new Set();
    for (const c of chains) {
      keyNodes.add(c.nodes[0]);
      keyNodes.add(c.nodes[c.nodes.length - 1]);
    }
    for (const id of keyNodes) {
      const n = nodes[id];
      if (deg.get(id) === 1) {
        terminals.set(id, { node: id, x: n.x, y: n.y, kind: n.kind === 'exit' ? 'exit' : 'site', inLink: null, outLink: null, isTerminal: true });
      } else {
        const ctl = mods.controls && mods.controls.get(id);
        junctions.set(id, { node: id, x: n.x, y: n.y, arms: [], movements: [], moveMap: new Map(), box: [], reserved: new Set(), control: ctl ? JSON.parse(JSON.stringify(ctl)) : null, R: JR, ph: 0, lt: 0, yellow: false, isJunction: true });
      }
    }

    // Roads
    const roads = [];
    const links = [];
    const widened = mods.widened || new Set();
    for (const c of chains) {
      let ids = c.nodes;
      const fwd = `${ids[0]}>${ids[1]}`;
      const back = `${ids[ids.length - 1]}>${ids[ids.length - 2]}`;
      if (back < fwd) ids = ids.slice().reverse();
      const keys = [];
      const flags = { arterial: false, access: false, bridge: false, exit: false };
      for (let i = 0; i < ids.length - 1; i++) {
        const k = edgeKey(ids[i], ids[i + 1]);
        keys.push(k);
      }
      for (const idx of c.edges) for (const f in flags) if (edges[idx][f]) flags[f] = true;
      const pts = TP.smooth(ids.map((id) => nodes[id]), 6);
      const pl = polyline(pts);
      let dens = 0;
      for (let k = 0; k <= 4; k++) {
        const p = along(pl, (pl.len * k) / 4);
        dens += world.density(p.x, p.y) / 5;
      }
      const town = dens > 0.3;
      const speed = flags.access ? 18 : flags.arterial ? (town ? 36 : 50) : town ? 30 : 44;
      const road = {
        id: `${ids[0]}>${ids[1]}`,
        nodes: ids,
        keys,
        a: ids[0],
        b: ids[ids.length - 1],
        pl,
        len: pl.len,
        town,
        speed,
        lanes: keys.every((k) => widened.has(k)) ? 2 : 1,
        ...flags,
        trimA: 0,
        trimB: 0,
        links: [],
      };
      roads.push(road);
    }
    // Junction radius: bigger when a widened road joins; roundabouts are big.
    for (const r of roads) {
      for (const end of [r.a, r.b]) {
        const J = junctions.get(end);
        if (J && r.lanes > 1) J.R = Math.max(J.R, JR_WIDE);
      }
    }
    for (const J of junctions.values()) if (J.control && J.control.type === 'roundabout') J.R = RB_TRIM;
    for (const r of roads) {
      const ja = junctions.get(r.a);
      const jb = junctions.get(r.b);
      r.trimA = ja ? ja.R : 0;
      r.trimB = jb ? jb.R : 0;
      // A road too short for its junctions (e.g. two roundabouts close together) keeps a stub.
      if (r.len - r.trimA - r.trimB < 8) {
        const k = Math.max(0, (r.len - 8) / (r.trimA + r.trimB || 1));
        r.trimA *= k;
        r.trimB *= k;
      }
      for (const dir of [1, -1]) {
        const link = {
          id: links.length,
          key: `${r.id}${dir > 0 ? '+' : '-'}`,
          road: r,
          dir,
          from: dir > 0 ? r.a : r.b,
          to: dir > 0 ? r.b : r.a,
          L: Math.max(4, r.len - r.trimA - r.trimB),
          speed: r.speed,
          lanes: r.lanes,
          pocket: 0,
          vehicles: [],
          outMoves: [],
          neighbour: dir > 0 ? r.nodes[r.nodes.length - 2] : r.nodes[1], // the node before `to`
        };
        link.approach = `${link.to}<${link.neighbour}`;
        if (r.lanes > 1) link.pocket = link.L;
        else if (mods.pockets && mods.pockets.has(link.approach) && junctions.has(link.to)) link.pocket = Math.min(POCKET, link.L * 0.7);
        links.push(link);
        r.links.push(link);
      }
    }

    // Arms
    const tmp = {};
    for (const r of roads) {
      const [fw, bw] = r.links;
      for (const [end, inLink, outLink, u] of [[r.a, bw, fw, Math.min(r.len, r.trimA + 6)], [r.b, fw, bw, Math.max(0, r.len - r.trimB - 6)]]) {
        const node = nodes[end];
        const J = junctions.get(end);
        if (J) {
          const p = along(r.pl, u, tmp);
          const angle = Math.atan2(p.y - node.y, p.x - node.x);
          const neighbour = end === r.a ? r.nodes[1] : r.nodes[r.nodes.length - 2];
          J.arms.push({ key: `${end}<${neighbour}`, road: r, inLink, outLink, angle, neighbour, J });
          inLink.toJ = J;
          outLink.fromJ = J;
        } else {
          const T = terminals.get(end);
          if (T) {
            T.inLink = inLink;
            T.outLink = outLink;
            inLink.toT = T;
            outLink.fromT = T;
          }
        }
      }
    }

    for (const J of junctions.values()) {
      J.arms.sort((p, q) => p.angle - q.angle);
      J.arms.forEach((arm, i) => (arm.idx = i));
      J.armByKey = new Map(J.arms.map((a) => [a.key, a]));
      J.control = normaliseControl(J, J.control);
      buildMovements(J);
    }
    return { roads, links, junctions, terminals, junctionList: [...junctions.values()], terminalList: [...terminals.values()] };
  }

  /** Position on a link: s from its start, lat = extra offset to the right of the base lane. */
  function linkPos(link, s, lat, out) {
    const r = link.road;
    out = out || {};
    if (link.dir > 0) {
      along(r.pl, r.trimA + s, out);
    } else {
      along(r.pl, r.len - r.trimB - s, out);
      out.ang += Math.PI;
    }
    const off = LW / 2 + (lat || 0);
    out.x += -Math.sin(out.ang) * off;
    out.y += Math.cos(out.ang) * off;
    return out;
  }
  TP.linkPos = linkPos;
  /** Lateral offset of a vehicle in a turn pocket (sub-lane 1 sits one lane further right). */
  const pocketLat = (link, s, sub) => {
    if (!sub || !link.pocket) return 0;
    const start = link.L - link.pocket;
    if (link.pocket >= link.L) return LW;
    const t = Math.max(0, Math.min(1, (s - start) / 14));
    return LW * t * t * (3 - 2 * t);
  };
  TP.pocketLat = pocketLat;

  function buildMovements(J) {
    J.movements = [];
    J.moveMap = new Map();
    const round = J.control.type === 'roundabout';
    const p0 = {};
    const p3 = {};
    for (const a of J.arms) {
      for (const b of J.arms) {
        if (a === b && !round) continue;
        const inL = a.inLink;
        const outL = b.outLink;
        linkPos(inL, inL.L, 0, p0);
        linkPos(outL, 0, 0, p3);
        const hIn = p0.ang;
        const hOut = p3.ang;
        const dAng = wrap(hOut - hIn);
        const turn = a === b ? 'U' : Math.abs(dAng) < 0.6 ? 'S' : dAng > 0 ? 'R' : 'L';
        let pts;
        let ring = null;
        if (!round) {
          const k = Math.max(4, Math.hypot(p3.x - p0.x, p3.y - p0.y) * 0.42);
          pts = bezier(p0, { x: p0.x + Math.cos(hIn) * k, y: p0.y + Math.sin(hIn) * k }, { x: p3.x - Math.cos(hOut) * k, y: p3.y - Math.sin(hOut) * k }, p3, 10);
        } else {
          // Anticlockwise on screen: the ring angle decreases as vehicles go round.
          const thIn = a.angle - RB_IN;
          let thOut = b.angle + RB_IN;
          let sweep = wrapPos(thIn - thOut);
          if (a === b) sweep = Math.PI * 2 - 2 * RB_IN;
          const ringPt = (th) => ({ x: J.x + Math.cos(th) * RB_RING, y: J.y + Math.sin(th) * RB_RING });
          const tan = (th) => ({ x: Math.sin(th), y: -Math.cos(th) });
          const e1 = ringPt(thIn);
          const t1 = tan(thIn);
          const entry = bezier(p0, { x: p0.x + Math.cos(hIn) * 9, y: p0.y + Math.sin(hIn) * 9 }, { x: e1.x - t1.x * 9, y: e1.y - t1.y * 9 }, e1, 6);
          const arc = [];
          const n = Math.max(2, Math.ceil(sweep / 0.16));
          for (let k = 1; k <= n; k++) arc.push(ringPt(thIn - (sweep * k) / n));
          const e2 = ringPt(thIn - sweep);
          const t2 = tan(thIn - sweep);
          const exit = bezier(e2, { x: e2.x + t2.x * 9, y: e2.y + t2.y * 9 }, { x: p3.x - Math.cos(hOut) * 9, y: p3.y - Math.sin(hOut) * 9 }, p3, 6);
          pts = [...entry, ...arc, ...exit.slice(1)];
          const entryLen = polyline(entry).len;
          ring = { thIn, thOut: thIn - sweep, sweep, arcStart: entryLen, arcEnd: entryLen + sweep * RB_RING };
        }
        const pl = polyline(pts);
        const speed = round ? 17 : turn === 'S' ? Math.min(inL.speed, outL.speed, 36) : turn === 'R' ? 13 : 16;
        const mv = { id: J.movements.length, J, inArm: a, outArm: b, inLink: inL, outLink: outL, turn, pl, len: pl.len, speed, ring, conflicts: new Set() };
        J.movements.push(mv);
        J.moveMap.set(inL.id * 100000 + outL.id, mv);
        inL.outMoves.push(mv);
      }
    }
    if (!round) {
      for (const m of J.movements) {
        for (const n of J.movements) {
          if (n.id <= m.id || m.inArm === n.inArm) continue;
          if (m.outArm === n.outArm || polyMinDist(m.pl.pts, n.pl.pts) < 5) {
            m.conflicts.add(n.id);
            n.conflicts.add(m.id);
          }
        }
      }
    }
  }
  TP.moveOf = (link, next) => (link.toJ ? link.toJ.moveMap.get(link.id * 100000 + next.id) : null);

  // ------------------------------------------------------------------ junction controls
  const CLASS = (road) => (road.arterial ? 2 : road.access ? -2 : 0);
  /** The two arms that make the straightest, most important through route. */
  function mainPair(J) {
    let best = null;
    for (let i = 0; i < J.arms.length; i++) {
      for (let j = i + 1; j < J.arms.length; j++) {
        const a = J.arms[i];
        const b = J.arms[j];
        const straight = Math.abs(wrap(a.angle - b.angle)); // π is perfectly straight
        const score = straight + 0.6 * (CLASS(a.road) + CLASS(b.road));
        if (!best || score > best.score) best = { score, a, b };
      }
    }
    return best;
  }
  TP.defaultSigns = function (J) {
    const signs = {};
    const pair = mainPair(J);
    for (const arm of J.arms) signs[arm.key] = J.arms.length <= 2 || (pair && (arm === pair.a || arm === pair.b)) ? 'major' : 'yield';
    return signs;
  };
  TP.defaultPhases = function (J) {
    const phases = [];
    const left = new Set(J.arms);
    // Pair opposite arms (each pair shares a green), then give each leftover arm its own phase.
    for (;;) {
      let best = null;
      const list = [...left];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const bend = Math.PI - Math.abs(wrap(list[i].angle - list[j].angle));
          if (bend < 0.75 && (!best || bend < best.bend)) best = { bend, a: list[i], b: list[j] };
        }
      }
      if (!best) break;
      left.delete(best.a);
      left.delete(best.b);
      phases.push({ dur: 16, moves: ['L', 'S', 'R'].flatMap((t) => [`${best.a.key}:${t}`, `${best.b.key}:${t}`]) });
    }
    for (const arm of left) phases.push({ dur: 12, moves: ['L', 'S', 'R'].map((t) => `${arm.key}:${t}`) });
    return phases;
  };
  function normaliseControl(J, ctl) {
    if (!ctl || !ctl.type) ctl = { type: 'signs' };
    if (ctl.type === 'roundabout' && J.arms.length < 3) ctl = { type: 'signs' };
    if (ctl.type === 'signs') {
      const def = TP.defaultSigns(J);
      const signs = {};
      for (const arm of J.arms) signs[arm.key] = (ctl.signs && ctl.signs[arm.key]) || (ctl.signs ? 'yield' : def[arm.key]);
      if (ctl.signs && !J.arms.some((a) => signs[a.key] === 'major')) Object.assign(signs, def);
      return { type: 'signs', signs };
    }
    if (ctl.type === 'lights') {
      let phases = (ctl.phases || []).map((p) => ({ dur: Math.max(4, Math.min(90, Number(p.dur) || 15)), moves: (p.moves || []).filter((m) => J.armByKey.has(m.split(':')[0])) })).filter((p) => p.moves.length);
      if (!phases.length) phases = TP.defaultPhases(J);
      // An arm that a new road added (or a broken save) left without any green gets its own phase.
      for (const arm of J.arms) if (!phases.some((p) => p.moves.some((m) => m.startsWith(arm.key + ':')))) phases.push({ dur: 12, moves: ['L', 'S', 'R'].map((t) => `${arm.key}:${t}`) });
      return { type: 'lights', phases, yellow: Math.max(1, Math.min(6, Number(ctl.yellow) || 2.5)) };
    }
    return { type: 'roundabout' };
  }
  TP.normaliseControl = normaliseControl;

  /** 'green' | 'yellow' | 'red' for a movement at a lit junction. */
  function lightState(J, mv) {
    const ctl = J.control;
    const key = `${mv.inArm.key}:${mv.turn}`;
    const cur = ctl.phases[J.ph % ctl.phases.length];
    if (!cur.moves.includes(key)) return 'red';
    if (!J.yellow) return 'green';
    const next = ctl.phases[(J.ph + 1) % ctl.phases.length];
    return next.moves.includes(key) ? 'green' : 'yellow';
  }
  TP.lightState = lightState;
  const signOf = (J, arm) => (J.control.type === 'signs' ? J.control.signs[arm.key] : J.control.type === 'roundabout' ? 'yield' : 'major');
  TP.signOf = signOf;
  function rank(J, mv) {
    const t = mv.turn === 'L' || mv.turn === 'U' ? 0 : 1;
    if (J.control.type === 'lights') return 4 + t;
    return (signOf(J, mv.inArm) === 'major' ? 4 : 2) + t;
  }

  // ------------------------------------------------------------------ routing
  function makeHeap() {
    const a = [];
    return {
      get size() {
        return a.length;
      },
      push(k, v) {
        a.push([k, v]);
        let i = a.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (a[p][0] <= a[i][0]) break;
          [a[p], a[i]] = [a[i], a[p]];
          i = p;
        }
      },
      pop() {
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
      },
    };
  }

  // ------------------------------------------------------------------ simulation
  TP.createSim = function (world, mods, hooks) {
    hooks = hooks || {};
    const sim = {
      world,
      mods,
      net: null,
      vehicles: new Set(),
      time: 0,
      nextId: 1,
      townTarget: 0,
      townCount: 0,
      townMax: { small: 55, medium: 85, large: 125 }[world.opts.size] || 85,
      stats: { despawnedStuck: 0, spawned: 0, arrived: 0, teleports: 0 },
      hooks,
    };
    const tmpA = {};
    const tmpB = {};

    function linkCost(link) {
      let used = 0;
      for (const v of link.vehicles) used += v.len + 4;
      const occ = used / (link.L * (link.pocket >= link.L ? 2 : 1) + 1);
      return (link.L / link.speed) * (1 + 2.5 * occ * occ) + occ * 4;
    }
    function moveCost(mv) {
      const J = mv.J;
      let c = mv.len / mv.speed + (mv.turn === 'L' ? 1 : 0) + (mv.turn === 'U' ? 4 : 0);
      if (J.control.type === 'lights') c += 6;
      else if (J.control.type === 'roundabout') c += 1.2 + J.box.length * 0.4;
      else {
        const s = signOf(J, mv.inArm);
        c += s === 'stop' ? 3 : s === 'yield' ? 1.8 : 0;
      }
      c += J.box.length * 0.3;
      return c;
    }
    /** Cheapest list of links from `from` to `to` (both included). */
    function route(from, to, mustLeave) {
      if (from === to && !mustLeave) return [from];
      const N = sim.net.links.length;
      const dist = new Float64Array(N).fill(Infinity);
      const prev = new Int32Array(N).fill(-1);
      const heap = makeHeap();
      for (const mv of from.outMoves) {
        const c = moveCost(mv) + linkCost(mv.outLink);
        const id = mv.outLink.id;
        if (c < dist[id]) {
          dist[id] = c;
          prev[id] = -2;
          heap.push(c, id);
        }
      }
      while (heap.size) {
        const [c, id] = heap.pop();
        if (c > dist[id]) continue;
        if (id === to.id) break;
        const link = sim.net.links[id];
        for (const mv of link.outMoves) {
          const nid = mv.outLink.id;
          const nc = c + moveCost(mv) + linkCost(mv.outLink);
          if (nc < dist[nid]) {
            dist[nid] = nc;
            prev[nid] = id;
            heap.push(nc, nid);
          }
        }
      }
      if (dist[to.id] === Infinity) return null;
      const path = [];
      for (let id = to.id; id >= 0; id = prev[id]) path.push(sim.net.links[id]);
      path.push(from);
      return path.reverse();
    }
    sim.route = route;
    /** Travel time estimate between two links along the best route (seconds), for the UI. */
    sim.estimate = function (from, to) {
      const r = route(from, to, from === to);
      if (!r) return Infinity;
      let t = 0;
      for (let i = 1; i < r.length; i++) t += r[i].L / r[i].speed + TP.moveOf(r[i - 1], r[i]).len / TP.moveOf(r[i - 1], r[i]).speed;
      return t;
    };

    function setRoute(v) {
      const dest = v.dest;
      const target = dest.T ? dest.T.inLink : dest.link;
      if (!target || !v.link) return false;
      const mustLeave = v.link === target && dest.link && dest.s <= v.s + 2;
      const r = route(v.link, target, mustLeave);
      if (!r) {
        v.route = [v.link];
        v.ri = 0;
        v.lost = true;
        return false;
      }
      v.route = r;
      v.ri = 0;
      v.lost = false;
      v.nextRoute = sim.time + 6 + Math.random() * 4;
      return true;
    }
    sim.setRoute = setRoute;
    const nextMove = (v) => (v.link && v.ri < v.route.length - 1 ? TP.moveOf(v.link, v.route[v.ri + 1]) : null);
    sim.nextMove = nextMove;

    function chooseSub(v) {
      const link = v.link;
      if (!link.pocket) return 0;
      const mv = nextMove(v);
      if (link.pocket >= link.L) {
        // Two full lanes: right turners keep right, left turners left, others take the emptier one.
        if (mv && mv.turn === 'R') return 1;
        if (mv && (mv.turn === 'L' || mv.turn === 'U')) return 0;
      } else {
        if (!mv || mv.turn === 'L' || mv.turn === 'U') return 0;
        if (mv.turn === 'R') return 1;
      }
      let n0 = 0;
      let n1 = 0;
      for (const o of link.vehicles) if (o !== v) o.sub ? n1++ : n0++;
      return n1 < n0 ? 1 : 0;
    }

    function insertSorted(link, v) {
      const vs = link.vehicles;
      let i = vs.length;
      while (i > 0 && vs[i - 1].s < v.s) i--;
      vs.splice(i, 0, v);
    }
    function removeFrom(arr, v) {
      const i = arr.indexOf(v);
      if (i >= 0) arr.splice(i, 1);
    }
    /** Is there room to put a vehicle of length len with its front at s on this link? */
    function roomAt(link, s, len, sub) {
      for (const o of link.vehicles) {
        // Side by side in a pocket is fine; the overlap must lie past the split.
        if (link.pocket && o.sub !== sub && Math.max(o.s - o.len, s - len) >= link.L - link.pocket - 1) continue;
        if (o.s > s - len - 4 && o.s - o.len < s + 4) return false;
      }
      return true;
    }
    sim.roomAt = roomAt;

    /**
     * Add a vehicle. opts: { kind: 'car'|model, link, s, dest: { T } | { link, s }, owner, color }
     * Returns the vehicle or null when there is no room.
     */
    sim.spawn = function (opts) {
      const spec = TP.VEHICLES[opts.kind] || TP.VEHICLES.car;
      const link = opts.link;
      const s = opts.s == null ? spec.len : opts.s;
      if (!roomAt(link, s, spec.len, 0) && !(link.pocket && roomAt(link, s, spec.len, 1))) return null;
      const v = {
        id: sim.nextId++,
        kind: opts.kind,
        truck: opts.kind !== 'car',
        p: spec,
        len: spec.len,
        wid: spec.wid,
        link,
        s,
        v: opts.v == null ? Math.min(link.speed * 0.5, 14) : opts.v,
        acc: 0,
        sub: 0,
        dest: opts.dest,
        owner: opts.owner || null,
        color: opts.color || null,
        route: [link],
        ri: 0,
        mv: null,
        bs: 0,
        committed: null,
        stopT: 0,
        waitSince: null,
        stuckT: 0,
        lat0: 0,
        born: sim.time,
      };
      setRoute(v);
      v.sub = chooseSub(v);
      if (!roomAt(link, s, spec.len, v.sub)) {
        v.sub = 1 - v.sub;
        if (!link.pocket || !roomAt(link, s, spec.len, v.sub)) return null;
      }
      insertSorted(link, v);
      sim.vehicles.add(v);
      sim.stats.spawned++;
      return v;
    };
    function despawn(v) {
      if (v.link) removeFrom(v.link.vehicles, v);
      if (v.mv) removeFrom(v.mv.J.box, v);
      if (v.committed) v.committed.J.reserved.delete(v);
      v.link = null;
      v.mv = null;
      v.committed = null;
      v.gone = true;
      sim.vehicles.delete(v);
      if (!v.truck) sim.townCount--;
    }
    sim.despawn = despawn;

    /** World position and heading of a vehicle's front, plus its centre. */
    sim.posOf = function (v, out) {
      out = out || {};
      if (v.link) {
        linkPos(v.link, v.s - v.len / 2, pocketLat(v.link, v.s - v.len / 2, v.sub), out);
      } else if (v.mv) {
        along(v.mv.pl, v.bs - v.len / 2, out);
        const lat = v.lat0 * Math.max(0, 1 - (v.bs - v.len / 2) / 12);
        if (lat) {
          out.x += -Math.sin(out.ang) * lat;
          out.y += Math.cos(out.ang) * lat;
        }
      }
      return out;
    };

    // ---- junction admission
    function exitRoom(mv, v) {
      const out = mv.outLink;
      let tail = out.L;
      if (out.vehicles.length) {
        const last = out.vehicles[out.vehicles.length - 1];
        tail = Math.min(tail, last.s - last.len);
      }
      const J = mv.J;
      for (const o of J.box) if (o !== v && o.mv.outLink === out) tail -= o.len + o.p.s0;
      for (const o of J.reserved) if (o !== v && o.committed.outLink === out) tail -= o.len + o.p.s0;
      return tail > v.len + v.p.s0 + 1;
    }
    function couldGo(o, omv, od) {
      const J = omv.J;
      if (J.control.type === 'lights') {
        const st = lightState(J, omv);
        if (st === 'red') return false;
        if (st === 'yellow' && od > (o.v * o.v) / (2 * o.p.b) + 2) return false;
      }
      return exitRoom(omv, o);
    }
    function ringClear(J, mv, v) {
      const cap = Math.floor((2 * Math.PI * RB_RING) / 15);
      if (J.box.length + J.reserved.size >= cap) return false;
      const thE = mv.ring.thIn;
      const check = (o, om, bs) => {
        const r = om.ring;
        let th;
        if (bs < r.arcStart) th = r.thIn;
        else if (bs <= r.arcEnd) th = r.thIn - (bs - r.arcStart) / RB_RING;
        else return true; // leaving the ring
        const toMe = wrapPos(th - thE) * RB_RING; // how far it must go round to reach my entry
        const left = wrapPos(th - r.thOut) * RB_RING; // how far it still goes round
        if (om === mv && bs < r.arcStart + o.len + 4) return false;
        if (toMe <= left + 2 && toMe < 46) return false; // coming round towards my entry
        const past = wrapPos(thE - th) * RB_RING; // just went past my entry
        if (past < o.len + 4 && bs >= r.arcStart) return false;
        return true;
      };
      for (const o of J.box) if (o !== v && !check(o, o.mv, o.bs)) return false;
      for (const o of J.reserved) if (o !== v && !check(o, o.committed, 0)) return false;
      return true;
    }
    function canEnter(v, mv, d) {
      const J = mv.J;
      const ctl = J.control;
      if (ctl.type === 'lights') {
        const st = lightState(J, mv);
        if (st === 'red') return false;
        if (st === 'yellow' && d > (v.v * v.v) / (2 * v.p.b) + 2) return false;
      } else if (ctl.type === 'signs' && ctl.signs[mv.inArm.key] === 'stop' && v.stopT < STOP_T) return false;
      if (!exitRoom(mv, v)) return false;
      if (ctl.type === 'roundabout') return ringClear(J, mv, v);
      for (const o of J.box) {
        if (o.mv === mv ? o.bs < o.len + v.p.s0 + 2 : mv.conflicts.has(o.mv.id)) return false;
      }
      for (const o of J.reserved) if (o !== v && (o.committed === mv || mv.conflicts.has(o.committed.id))) return false;
      // Conflicting traffic on its way in with right of way (higher rank, or same rank and first).
      const myRank = rank(J, mv);
      const myKey = v.waitSince != null ? v.waitSince : sim.time + d / Math.max(v.v, 1);
      for (const arm of J.arms) {
        if (arm === mv.inArm) continue;
        for (const o of arm.inLink.vehicles) {
          const od = arm.inLink.L - o.s;
          if (od > 110) break;
          if (o.committed) continue;
          const omv = nextMove(o);
          if (!omv || !mv.conflicts.has(omv.id)) continue;
          const ot = od / Math.max(o.v, 1);
          if (ot > GAP_T) continue;
          const orank = rank(J, omv);
          if (orank < myRank) continue;
          if (!couldGo(o, omv, od)) continue;
          if (orank > myRank) return false;
          if (ctl.type === 'signs' && ctl.signs[omv.inArm.key] === 'stop' && o.stopT < STOP_T && od > 1) continue;
          const oKey = o.waitSince != null ? o.waitSince : sim.time + ot;
          if (oKey < myKey || (oKey === myKey && o.id < v.id)) return false;
        }
      }
      return true;
    }
    sim.canEnter = canEnter;

    function idm(v, v0, gap, lv) {
      const p = v.p;
      const vv = v.v;
      const ss = p.s0 + Math.max(0, vv * p.T + (vv * (vv - lv)) / (2 * Math.sqrt(p.a * p.b)));
      const free = 1 - Math.pow(vv / Math.max(v0, 0.5), 4);
      const inter = gap < 1e6 ? Math.pow(ss / Math.max(gap, 0.05), 2) : 0;
      return Math.max(-p.b * 3, p.a * (free - inter));
    }

    // ---- per-step updates
    function updateLights(dt) {
      for (const J of sim.net.junctionList) {
        const ctl = J.control;
        if (ctl.type !== 'lights') continue;
        J.lt += dt;
        if (!J.yellow && J.lt >= ctl.phases[J.ph % ctl.phases.length].dur) {
          J.yellow = true;
          J.lt = 0;
        } else if (J.yellow && J.lt >= ctl.yellow) {
          J.yellow = false;
          J.lt = 0;
          J.ph = (J.ph + 1) % ctl.phases.length;
        }
      }
    }

    /** Distance from the stop line to the next thing ahead along a committed movement. */
    function aheadThrough(mv, v) {
      let best = Infinity;
      let lv = 0;
      for (const o of mv.J.box) {
        if (o.mv !== mv) continue;
        const g = o.bs - o.len;
        if (g < best) {
          best = g;
          lv = o.v;
        }
      }
      if (best === Infinity) {
        const out = mv.outLink;
        if (out.vehicles.length) {
          const last = out.vehicles[out.vehicles.length - 1];
          best = mv.len + last.s - last.len;
          lv = last.v;
        }
      }
      return [best, lv];
    }

    function stepLinks(dt) {
      for (const link of sim.net.links) {
        const vs = link.vehicles;
        if (!vs.length) continue;
        const pStart = link.L - link.pocket;
        const J = link.toJ;
        for (let i = 0; i < vs.length; i++) {
          const v = vs[i];
          let gap = Infinity;
          let lv = 0;
          let leader = null;
          for (let j = i - 1; j >= 0; j--) {
            const o = vs[j];
            // In a pocket, the other lane's vehicle only matters while it still fills the shared part
            // and we haven't reached the split ourselves.
            if (!link.pocket || o.sub === v.sub || (o.s - o.len < pStart && v.s < pStart + 3)) {
              leader = o;
              break;
            }
          }
          if (leader) {
            gap = leader.s - leader.len - v.s;
            lv = leader.v;
          }
          const d = link.L - v.s;
          let v0 = link.speed * v.p.vmul;
          v.maxS = leader ? leader.s - leader.len - 0.3 : Infinity;
          const atEnd = v.ri >= v.route.length - 1;
          if (atEnd) {
            const dest = v.dest;
            if (dest.link === link && !dest.T) {
              // Parks somewhere along this link: nothing to stop for.
            } else if (link.toT) {
              if (link.toT.kind !== 'exit' || dest.T !== link.toT) {
                if (!leader) {
                  gap = d + 1.5;
                  lv = 0;
                }
                v0 = Math.min(v0, 6 + d * 0.5);
              }
            } else if (!leader || gap > d) {
              // Lost (no route) or end of a broken route: wait at the line.
              gap = d - 0.5;
              lv = 0;
              v.maxS = link.L - 0.2;
            }
          } else if (!leader && J) {
            const mv = nextMove(v);
            if (v.committed === mv) {
              const [g, l] = aheadThrough(mv, v);
              gap = d + g;
              lv = l;
            } else if (d < 110) {
              if (v.v < 1 && d < 12) {
                if (v.waitSince == null) v.waitSince = sim.time;
                v.stopT += dt;
              }
              const ok = canEnter(v, mv, d);
              const brakeD = (v.v * v.v) / (2 * v.p.b);
              if (ok) {
                if (d < brakeD + 7) {
                  v.committed = mv;
                  J.reserved.add(v);
                }
                const [g, l] = aheadThrough(mv, v);
                gap = d + g;
                lv = l;
              } else if (d < (v.v * v.v) / (2 * 2.5 * v.p.b) && J.control.type !== 'lights') {
                // Too close to stop: go anyway (rare; following in the box keeps it safe).
                v.committed = mv;
                J.reserved.add(v);
                const [g, l] = aheadThrough(mv, v);
                gap = d + g;
                lv = l;
              } else {
                gap = d - 0.6;
                lv = 0;
                v.maxS = link.L - 0.3;
              }
            }
            if (mv && mv.turn !== 'S' && d < 40) v0 = Math.min(v0, mv.speed + (d / 40) * (v0 - mv.speed));
          }
          v.acc = idm(v, v0, gap, lv);
        }
      }
    }

    function stepBoxes() {
      for (const J of sim.net.junctionList) {
        if (!J.box.length) continue;
        for (const v of J.box) {
          const mv = v.mv;
          let gap = Infinity;
          let lv = 0;
          // Same path ahead
          for (const o of J.box) {
            if (o === v || o.mv !== mv || o.bs <= v.bs) continue;
            const g = o.bs - o.len - v.bs;
            if (g < gap) {
              gap = g;
              lv = o.v;
            }
          }
          if (gap === Infinity && mv.outLink.vehicles.length) {
            const last = mv.outLink.vehicles[mv.outLink.vehicles.length - 1];
            gap = mv.len - v.bs + last.s - last.len;
            lv = last.v;
          }
          // Anyone else in the box just ahead of the front bumper (merging, the ring)
          along(mv.pl, v.bs, tmpA);
          const hx = Math.cos(tmpA.ang);
          const hy = Math.sin(tmpA.ang);
          for (const o of J.box) {
            if (o === v || o.mv === mv) continue;
            along(o.mv.pl, o.bs - o.len / 2, tmpB);
            const dx = tmpB.x - tmpA.x;
            const dy = tmpB.y - tmpA.y;
            const ahead = dx * hx + dy * hy;
            const side = Math.abs(dx * hy - dy * hx);
            if (ahead < -o.len / 2 || ahead > 24 || side > 5.5) continue;
            // If we're also in its way, the older vehicle goes first.
            along(o.mv.pl, o.bs, tmpB);
            const ox = Math.cos(tmpB.ang);
            const oy = Math.sin(tmpB.ang);
            const bx = tmpA.x - tmpB.x;
            const by = tmpA.y - tmpB.y;
            const back = bx * ox + by * oy;
            const mutual = back > -v.len / 2 && back < 24 && Math.abs(bx * oy - by * ox) < 5.5;
            if (mutual && v.id < o.id) continue;
            const g = ahead - o.len / 2;
            if (g < gap) {
              gap = g;
              lv = 0;
            }
          }
          v.acc = idm(v, mv.speed * v.p.vmul, gap, lv);
        }
      }
    }

    function integrate(dt) {
      const toBox = [];
      const toLink = [];
      const arrivals = [];
      for (const v of sim.vehicles) {
        v.v = Math.max(0, v.v + v.acc * dt);
        const ds = v.v * dt;
        if (v.v < 0.5) v.stuckT += dt;
        else v.stuckT = 0;
        if (v.link) {
          let s = v.s + ds;
          if (s > v.maxS) {
            s = Math.max(v.s, v.maxS);
            v.v = Math.min(v.v, 2);
          }
          v.s = s;
          const link = v.link;
          if (v.ri >= v.route.length - 1) {
            const dest = v.dest;
            if (dest.link === link && !dest.T && v.s >= dest.s) arrivals.push(v);
            else if (link.toT && v.s >= link.L - 3.5) arrivals.push(v);
            else if (v.s > link.L) {
              v.s = link.L;
              v.v = 0;
            }
          } else if (v.s >= link.L) {
            if (v.committed) toBox.push(v);
            else {
              v.s = link.L;
              v.v = 0;
            }
          }
        } else if (v.mv) {
          v.bs += ds;
          if (v.bs >= v.mv.len) toLink.push(v);
        }
      }
      for (const v of toBox) {
        const link = v.link;
        const mv = v.committed;
        removeFrom(link.vehicles, v);
        mv.J.reserved.delete(v);
        v.committed = null;
        v.lat0 = pocketLat(link, link.L, v.sub);
        v.bs = v.s - link.L;
        v.link = null;
        v.mv = mv;
        v.ri++;
        v.stopT = 0;
        v.waitSince = null;
        mv.J.box.push(v);
      }
      for (const v of toLink) {
        const mv = v.mv;
        removeFrom(mv.J.box, v);
        v.mv = null;
        v.link = mv.outLink;
        v.s = Math.min(v.bs - mv.len, 4);
        if (v.truck && sim.time >= v.nextRoute) setRoute(v);
        v.sub = chooseSub(v);
        insertSorted(v.link, v);
      }
      for (const v of arrivals) {
        if (v.gone) continue;
        const link = v.link;
        const T = link.toT;
        if (v.dest.T && T === v.dest.T) {
          if (T.kind === 'exit') {
            sim.stats.arrived++;
            despawn(v);
          } else if (hooks.arrive ? hooks.arrive(v, T) : true) {
            removeFrom(link.vehicles, v);
            v.link = null;
            v.parked = true;
            sim.vehicles.delete(v);
            sim.stats.arrived++;
          } else {
            v.s = Math.min(v.s, link.L - 3.5);
            v.v = 0;
          }
        } else if (!v.dest.T && v.dest.link === link) {
          sim.stats.arrived++;
          despawn(v);
        } else if (T) {
          // Wrong turn into a dead end after the network changed: turn round in the gateway.
          if (T.kind === 'exit' && !v.truck) despawn(v);
          else if (roomAt(T.outLink, v.len, v.len, 0)) {
            removeFrom(link.vehicles, v);
            v.link = T.outLink;
            v.s = v.len;
            v.v = 3;
            setRoute(v);
            v.sub = chooseSub(v);
            insertSorted(v.link, v);
          } else {
            v.s = link.L - 3.5;
            v.v = 0;
          }
        }
      }
      for (const link of sim.net.links) {
        const vs = link.vehicles;
        for (let i = 1; i < vs.length; i++) {
          const v = vs[i];
          let j = i;
          while (j > 0 && vs[j - 1].s < v.s) {
            vs[j] = vs[j - 1];
            j--;
          }
          vs[j] = v;
        }
      }
    }

    /** Clear up the rare vehicle that has sat still far too long (gridlock, a lock in a box). */
    function unstick() {
      for (const v of sim.vehicles) {
        if (v.stuckT < 25) continue;
        if (v.mv && v.stuckT > 25) {
          // A lock inside a junction: hop to the exit if it has room.
          const out = v.mv.outLink;
          if (roomAt(out, v.len + 1, v.len, 0)) {
            removeFrom(v.mv.J.box, v);
            v.mv = null;
            v.link = out;
            v.s = v.len + 1;
            v.sub = 0;
            insertSorted(out, v);
            v.stuckT = 0;
            sim.stats.teleports++;
            continue;
          }
        }
        if (!v.truck && v.stuckT > 90) {
          despawn(v);
          sim.stats.despawnedStuck++;
        }
      }
    }

    // ---- town traffic
    let homeLinks = [];
    let homeTotal = 0;
    let exitTerminals = [];
    function indexTown() {
      homeLinks = [];
      homeTotal = 0;
      for (const link of sim.net.links) {
        const r = link.road;
        if (r.access || link.toT || link.fromT || link.L < 30) continue;
        const p = along(r.pl, r.len / 2, tmpA);
        const w = link.L * (0.04 + world.density(p.x, p.y));
        homeTotal += w;
        homeLinks.push([homeTotal, link]);
      }
      exitTerminals = sim.net.terminalList.filter((T) => T.kind === 'exit');
    }
    function pickHome(rand) {
      const x = rand() * homeTotal;
      let lo = 0;
      let hi = homeLinks.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (homeLinks[mid][0] < x) lo = mid + 1;
        else hi = mid;
      }
      return homeLinks[lo][1];
    }
    /** Town traffic level through the day: busy at the morning and evening rush, quiet at night. */
    TP.dayCurve = function (h) {
      const g = (c, w) => Math.exp(-(((h - c) / w) ** 2));
      const day = h > 6 && h < 21 ? 0.4 : 0.1;
      return Math.min(1, Math.max(day, g(8, 1.1), g(17.5, 1.3), 0.6 * g(12.8, 1.2)));
    };
    sim.clock = () => (6.5 + sim.time / 25) % 24; // 25 s per hour, starting 06:30
    function townTraffic(dt) {
      if (!homeLinks.length) return;
      const target = Math.round(sim.townMax * TP.dayCurve(sim.clock()) * (hooks.townScale ? hooks.townScale() : 1));
      sim.townTarget = target;
      // Cars join gradually (about one a second per 20 missing) rather than all at once.
      let budget = Math.random() < Math.max(0.6, (target - sim.townCount) * 0.08) * dt ? 1 : 0;
      if (sim.time < 1) budget = 3;
      while (sim.townCount < target && budget-- > 0) {
        const rand = Math.random;
        const fromExit = exitTerminals.length && rand() < 0.12;
        const link = fromExit ? exitTerminals[Math.floor(rand() * exitTerminals.length)].outLink : pickHome(rand);
        let dest;
        if (exitTerminals.length && rand() < (fromExit ? 0.15 : 0.22)) dest = { T: exitTerminals[Math.floor(rand() * exitTerminals.length)] };
        else {
          let to = null;
          const here = linkPos(link, link.L / 2, 0, tmpA);
          for (let k = 0; k < 8 && !to; k++) {
            const c = pickHome(rand);
            const there = linkPos(c, c.L / 2, 0, tmpB);
            if (c !== link && Math.hypot(there.x - here.x, there.y - here.y) > 380) to = c;
          }
          if (!to) continue;
          dest = { link: to, s: to.L * (0.25 + 0.5 * rand()) };
        }
        if (dest.T && dest.T.outLink === link) continue;
        const s = fromExit ? 10 : link.L * (0.2 + 0.6 * rand());
        const v = sim.spawn({ kind: 'car', link, s, dest, v: fromExit ? link.speed * 0.6 : 4 });
        if (!v) continue;
        sim.townCount++;
        if (v.lost) despawn(v);
      }
    }

    sim.step = function (dt) {
      sim.time += dt;
      updateLights(dt);
      stepLinks(dt);
      stepBoxes(dt);
      integrate(dt);
      if (Math.floor(sim.time) !== Math.floor(sim.time - dt)) {
        unstick();
        for (const v of sim.vehicles) if (v.lost && v.link && Math.random() < 0.3) setRoute(v);
      }
      townTraffic(dt);
      if (hooks.afterStep) hooks.afterStep(dt);
    };

    // ---- (re)building the network, keeping vehicles where they are
    sim.rebuild = function (newMods) {
      if (newMods) sim.mods = newMods;
      const old = [];
      if (sim.net) {
        for (const v of sim.vehicles) old.push([v, sim.posOf(v, {})]);
        // keep lights running where the program didn't change shape
        sim.prevLights = new Map(sim.net.junctionList.filter((J) => J.control.type === 'lights').map((J) => [J.node, { ph: J.ph, lt: J.lt, yellow: J.yellow }]));
      }
      sim.net = buildNetwork(world, sim.mods);
      if (sim.prevLights) {
        for (const J of sim.net.junctionList) {
          const p = sim.prevLights.get(J.node);
          if (p && J.control.type === 'lights' && p.ph < J.control.phases.length) Object.assign(J, p);
        }
      }
      indexTown();
      sim.index = buildIndex(sim.net);
      for (const [v, pos] of old) {
        v.mv = null;
        v.committed = null;
        v.link = null;
        const hit = sim.nearestLink(pos.x, pos.y, pos.ang, 14) || sim.nearestLink(pos.x, pos.y, pos.ang, 50);
        if (!hit) {
          if (v.truck) {
            sim.vehicles.delete(v);
            if (hooks.lost) hooks.lost(v);
          } else {
            sim.vehicles.delete(v);
            sim.townCount--;
          }
          continue;
        }
        v.link = hit.link;
        v.s = Math.max(v.len, Math.min(hit.link.L - 0.5, hit.s + v.len / 2));
        v.stopT = 0;
        v.waitSince = null;
        if (v.dest.link) {
          // Parked-at destinations are links: find the same place on the new network.
          const d = v.dest.pos;
          const dh = d && sim.nearestLink(d.x, d.y, d.ang, 20);
          if (dh) v.dest = { link: dh.link, s: dh.s, pos: d };
          else {
            sim.vehicles.delete(v);
            v.link = null;
            sim.townCount--;
            continue;
          }
        } else if (v.dest.T) {
          v.dest = { T: sim.net.terminals.get(v.dest.T.node) };
        }
        setRoute(v);
        v.sub = chooseSub(v);
        insertSorted(v.link, v);
      }
      // Snapping can leave two vehicles on top of each other: ease the one behind back.
      for (const link of sim.net.links) {
        const vs = link.vehicles;
        const pStart = link.L - link.pocket;
        for (let i = 1; i < vs.length; i++) {
          const v = vs[i];
          for (let j = i - 1; j >= 0; j--) {
            const o = vs[j];
            if (link.pocket && o.sub !== v.sub && Math.max(o.s - o.len, v.s - v.len) >= pStart - 1) continue;
            if (v.s > o.s - o.len - 1) v.s = o.s - o.len - 1;
          }
        }
        for (const v of vs.slice()) {
          if (v.s >= Math.min(v.len, link.L) * 0.5) continue;
          removeFrom(vs, v);
          sim.vehicles.delete(v);
          v.link = null;
          if (v.truck) {
            if (hooks.lost) hooks.lost(v);
          } else sim.townCount--;
        }
      }
      return sim.net;
    };
    function buildIndex(net) {
      const cell = 40;
      const grid = new Map();
      const add = (k, e) => {
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      };
      for (const link of net.links) {
        for (let s = 0; s <= link.L; s += 5) {
          const p = linkPos(link, s, 0, {});
          add(`${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`, { link, s, x: p.x, y: p.y, ang: p.ang });
        }
      }
      return { cell, grid };
    }
    /** Nearest point on a link whose direction matches (within ~50°). */
    sim.nearestLink = function (x, y, ang, maxD) {
      const { cell, grid } = sim.index;
      let best = null;
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const e of grid.get(`${gx},${gy}`) || []) {
            const d = Math.hypot(e.x - x, e.y - y);
            if (d > maxD) continue;
            if (ang != null && Math.abs(wrap(e.ang - ang)) > 0.9) continue;
            if (!best || d < best.d) best = { link: e.link, s: e.s, d, e };
          }
        }
      }
      if (best) {
        // Refine along the lane from the nearest sample.
        const { e } = best;
        best.s = Math.max(0, Math.min(best.link.L, e.s + (x - e.x) * Math.cos(e.ang) + (y - e.y) * Math.sin(e.ang)));
      }
      return best;
    };

    // Destinations for town cars carry their world position so a rebuild can find them again.
    const origSpawn = sim.spawn;
    sim.spawn = function (opts) {
      if (opts.dest && opts.dest.link && !opts.dest.pos) opts.dest.pos = linkPos(opts.dest.link, opts.dest.s, 0, {});
      return origSpawn(opts);
    };

    sim.rebuild(mods);
    return sim;
  };
})(window.WorkGames);
