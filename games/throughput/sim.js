// Throughput: the traffic. Plain script: adds WorkGames.throughput.createSim().
//
// Vehicles follow the one in front (the Intelligent Driver Model), change lanes to reach the arrow
// they need, and cross junctions on curved paths. A junction lets a vehicle in only when its
// control allows it, its way out has room ("don't block the box"), nothing in conflict is inside,
// and nobody with right of way is about to arrive. Where a slip road joins or a lane ends nobody
// stops: two streams zip together. Roads can change under moving traffic.
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { LW, clamp, wrap, wrapPos, along, laneLat, linkPos, roadD, RB } = TP;

  const GAP_T = 1.6; // seconds of gap a driver wants before pulling out, plus time to get across
  const STOP_T = 0.7; // seconds a driver must stand still at a stop line
  const LOOK_T = 0.7; // and how long they take to make up their mind once the way is clear
  const LOOK = 110; // how far ahead of a junction drivers start to deal with it
  const GREEN_MIN = 3; // shortest green
  const ZIP = 90; // how far before a merge the two streams start to sort themselves out

  // Length, width, acceleration, comfortable braking, standing gap, headway (s), speed factor.
  TP.VEHICLES = {
    car: { len: 9, wid: 4.9, a: 40, b: 64, s0: 2.6, T: 0.8, vmul: 1 },
    van: { len: 11, wid: 5.4, a: 32, b: 56, s0: 3, T: 0.9, vmul: 0.98 },
    hauler: { len: 14, wid: 5.8, a: 20, b: 48, s0: 3.4, T: 1.05, vmul: 0.9 },
    freighter: { len: 20, wid: 6.1, a: 15, b: 42, s0: 4, T: 1.2, vmul: 0.82 },
  };

  /** 'green' | 'yellow' | 'red' for a movement at a lit junction. */
  function lightState(N, mv) {
    const key = `${mv.inArm.key}:${mv.turn}`;
    const list = N.ctl.phases;
    if (!list[N.ph % list.length].moves.includes(key)) return 'red';
    if (!N.yellow) return 'green';
    return list[N.nx % list.length].moves.includes(key) ? 'green' : 'yellow';
  }
  TP.lightState = lightState;
  const signAt = (N, arm) => (N.ctl.signs ? N.ctl.signs[arm.key] : N.type === 'round' ? 'yield' : 'major');
  TP.signAt = signAt;
  function rank(N, mv) {
    // Turning across the oncoming lane gives way to going straight on or turning off.
    const t = mv.turn === 'R' || mv.turn === 'U' ? 0 : 1;
    return (N.ctl.type === 'lights' || signAt(N, mv.inArm) === 'major' ? 4 : 2) + t;
  }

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

  /** hooks: arrive(v), lost(v). rand: random source (seeded, so tests repeat). */
  TP.createSim = function (plan, hooks = {}, rand = Math.random) {
    const sim = { plan, net: TP.buildNetwork(plan), vehicles: new Set(), time: 0, nextId: 1, env: { speed: 1, grip: 1 }, stats: { spawned: 0, arrived: 0, hops: 0, lost: 0 } };
    const A = {};
    const B = {};

    // ================================================================ finding a way
    function linkCost(link) {
      let used = 0;
      for (const v of link.vehicles) used += v.len + 4;
      const occ = Math.min(1.5, used / (link.L * link.n + 1));
      return (link.L / link.speed) * (1 + 2.5 * occ * occ) + occ * 5;
    }
    function wayCost(link, way) {
      const N = link.to;
      if (N.flow) return way.moves[0].len / way.moves[0].speed + N.box.length * 0.15 + (way.moves.length < link.n ? 0.4 : 0);
      let c = way.moves[0].len / way.moves[0].speed + (way.turn === 'R' ? 1.2 : way.turn === 'U' ? 5 : 0);
      if (N.type === 'round') c += 1.2 + N.box.length * 0.4;
      else if (N.ctl.type === 'lights') c += 6;
      else {
        const s = signAt(N, way.moves[0].inArm);
        c += s === 'stop' ? 3.5 : s === 'yield' ? 1.8 : 0;
      }
      return c + N.box.length * 0.3;
    }
    /**
     * Cheapest list of links from `from` to any target. targets: Map(link → s). s0: where on `from`
     * we are. only: restrict the first step to these ways. Returns { path, cost } or null.
     */
    function route(from, s0, targets, only) {
      const here = targets.get(from);
      if (here != null && here > s0 + 1 && !only) return { path: [from], cost: (here - s0) / from.speed };
      const N = sim.net.links.length;
      const dist = new Float64Array(N).fill(Infinity);
      const prev = new Int32Array(N).fill(-1);
      const heap = makeHeap();
      const relax = (link, c0, src, ways) => {
        for (const way of ways) {
          const c = c0 + wayCost(link, way) + linkCost(way.out);
          if (c < dist[way.out.id]) {
            dist[way.out.id] = c;
            prev[way.out.id] = src;
            heap.push(c, way.out.id);
          }
        }
      };
      relax(from, (from.L - s0) / from.speed, -2, only || from.next);
      while (heap.size) {
        const [c, id] = heap.pop();
        if (c > dist[id]) continue;
        const link = sim.net.links[id];
        if (targets.has(link)) {
          const path = [];
          for (let k = id; k >= 0; k = prev[k]) path.push(sim.net.links[k]);
          path.push(from);
          return { path: path.reverse(), cost: c };
        }
        relax(link, c, id, link.next);
      }
      return null;
    }
    /** Links (and the distance along each) where a destination can be reached from. */
    function targetsOf(dest, loose) {
      const out = new Map();
      if (dest.node) {
        const N = sim.net.nodes.get(dest.node);
        if (N && N.arms.length && N.arms[0].inLink) out.set(N.arms[0].inLink, N.arms[0].inLink.L);
        return out;
      }
      const road = sim.net.roads.get(dest.seg);
      if (!road) return out;
      for (const link of [road.fwd, road.back]) {
        if (!link) continue;
        // Nobody turns into a drive across a wide road unless there is no other way.
        if (!loose && road.fwd && road.back && link.road.S.f + link.road.S.r > 2 && (link.dir > 0 ? -1 : 1) !== dest.side) continue;
        const s = (link.dir > 0 ? dest.d - road.trimA : road.len - road.trimB - dest.d) + (dest.pull || 0);
        out.set(link, Math.max(6, Math.min(link.L - 1, s)));
      }
      return out;
    }
    /** Route to a destination, at the right kerb if possible. */
    function goto(link, s, dest, only) {
      return route(link, s, targetsOf(dest), only) || (dest.seg ? route(link, s, targetsOf(dest, true), only) : null);
    }
    sim.targetsOf = targetsOf;
    sim.route = route;

    const wayTo = (link, out) => {
      for (const w of link.next) if (w.out === out) return w;
      return null;
    };
    function setRoute(v, only) {
      if (!v.link) return false;
      const r = goto(v.link, v.s, v.dest, only);
      v.nextLook = sim.time + 9 + rand() * 8;
      if (!r) {
        if (only) return false;
        v.path = [v.link];
        v.pi = 0;
        v.way = null;
        if (!v.lost) v.lostAt = sim.time;
        v.lost = true;
        return false;
      }
      v.path = r.path;
      v.pi = 0;
      v.lost = false;
      setWay(v);
      return true;
    }
    function setWay(v) {
      v.way = v.pi < v.path.length - 1 ? wayTo(v.link, v.path[v.pi + 1]) : null;
      v.stopS = v.pi >= v.path.length - 1 ? targetsOf(v.dest, true).get(v.link) : null;
      if (v.stopS === undefined) v.stopS = null;
    }
    const moveOf = (v) => {
      if (!v.way) return null;
      for (const m of v.way.moves) if (m.lane === v.lane) return m;
      return null;
    };
    sim.moveOf = moveOf;

    // ================================================================ putting vehicles on the road
    function insert(link, v) {
      const vs = link.vehicles;
      let i = vs.length;
      while (i > 0 && vs[i - 1].s < v.s) i--;
      vs.splice(i, 0, v);
    }
    function drop(arr, v) {
      const i = arr.indexOf(v);
      if (i >= 0) arr.splice(i, 1);
    }
    const inLane = (o, k) => o.lane === k || (o.old === k && Math.abs(o.lo) > 3);
    /** Space ahead of and behind a vehicle of length len with its front at s in lane k. */
    function space(link, s, len, k, self) {
      const out = { ahead: Infinity, av: 0, behind: Infinity, bv: 0 };
      for (const o of link.vehicles) {
        if (o === self || !inLane(o, k)) continue;
        if (o.s >= s) {
          out.ahead = o.s - o.len - s;
          out.av = o.v;
        } else {
          out.behind = s - len - o.s;
          out.bv = o.v;
          break;
        }
      }
      return out;
    }
    /**
     * Send a vehicle on a trip. from / dest: { node } or { seg, d, side, pull }.
     * pull: how far past that point (in the direction of travel) its nose goes.
     * Returns the vehicle, 'wait' (no room to pull out yet) or 'noway' (no road leads there).
     */
    sim.send = function (kind, from, dest, extra) {
      const p = TP.VEHICLES[kind];
      let best = null;
      let any = false;
      if (!targetsOf(dest, true).size) return 'noway';
      let starts = startsOf(from);
      if (from.seg && ![...starts].some(([l, at]) => goto(l, Math.min(l.L, Math.max(p.len, at)), dest))) starts = targetsOf(from, true);
      for (const [link, at] of starts) {
        const s = from.node ? p.len + 0.5 : Math.min(link.L, Math.max(p.len, at));
        const r = goto(link, s, dest);
        if (!r) continue;
        any = true;
        const k = link.n - 1;
        const sp = space(link, s, p.len, k, null);
        if (sp.ahead < 3 || sp.behind < 3 + sp.bv * 1.3) continue;
        if (!best || r.cost < best.r.cost) best = { r, link, s, k };
      }
      if (!best) return any ? 'wait' : 'noway';
      const v = Object.assign({ id: sim.nextId++, kind, p, len: p.len, wid: p.wid, truck: kind !== 'car', link: best.link, lane: best.k, old: best.k, lo: 0, s: best.s, v: 4, acc: 0, mv: null, bs: 0, committed: null, path: best.r.path, pi: 0, way: null, stopS: null, dest, from, lost: false, lostAt: 0, stopT: 0, since: null, stuck: 0, wait: 0, maxB: Infinity, detours: 0, look: 0, think: rand() * 0.4, nextLook: sim.time + 9 + rand() * 8, born: sim.time, hold: 0, maxS: Infinity }, extra);
      setWay(v);
      insert(best.link, v);
      sim.vehicles.add(v);
      sim.stats.spawned++;
      return v;
    };
    function startsOf(from) {
      if (from.node) {
        const N = sim.net.nodes.get(from.node);
        const l = N && N.arms.length && N.arms[0].outLink;
        return l ? new Map([[l, 0]]) : new Map();
      }
      return targetsOf(from);
    }
    /** Can anyone drive between these two places at all? */
    sim.reachable = function (from, dest) {
      for (const [link, at] of from.seg ? targetsOf(from, true) : startsOf(from)) if (goto(link, from.node ? 0 : at, dest)) return true;
      return false;
    };
    function remove(v) {
      if (v.link) drop(v.link.vehicles, v);
      if (v.mv) drop(v.mv.N.box, v);
      if (v.committed) v.committed.N.reserved.delete(v);
      v.link = v.mv = v.committed = null;
      v.gone = true;
      sim.vehicles.delete(v);
    }
    sim.remove = remove;
    function lose(v) {
      v.at = sim.posOf(v, {});
      remove(v);
      sim.stats.lost++;
      if (hooks.lost) hooks.lost(v);
    }

    /** Centre and heading of a vehicle, its height (h, and z above the ground) and the slope it is on. */
    sim.posOf = function (v, out) {
      out = out || {};
      out.z = 0;
      if (v.link) {
        linkPos(v.link, v.s - v.len / 2, laneLat(v.link, v.lane) + v.lo, out);
        const road = v.link.road;
        const cx = (Math.cos(out.ang) * v.len) / 2;
        const cy = (Math.sin(out.ang) * v.len) / 2;
        lean(out, v, TP.surface(road, roadD(v.link, v.s), out.x + cx, out.y + cy), TP.surface(road, roadD(v.link, v.s - v.len), out.x - cx, out.y - cy));
        if (!road.flat) out.z = road.z(roadD(v.link, v.s - v.len / 2));
      } else if (v.mv) {
        along(v.mv.pl, v.bs - v.len / 2, out);
        if (v.bs < v.len / 2) {
          // The back half is still on the road behind.
          const back = v.len / 2 - v.bs;
          out.x -= Math.cos(out.ang) * back;
          out.y -= Math.sin(out.ang) * back;
        }
        const lat = v.lo * Math.max(0, 1 - v.bs / 14);
        out.x += -Math.sin(out.ang) * lat;
        out.y += Math.cos(out.ang) * lat;
        out.z = v.mv.N.z;
        const cx = (Math.cos(out.ang) * v.len) / 2;
        const cy = (Math.sin(out.ang) * v.len) / 2;
        lean(out, v, TP.passing(v.mv, v.bs, out.x + cx, out.y + cy), TP.passing(v.mv, v.bs - v.len, out.x - cx, out.y - cy));
        if (v.mv.N.tilt) out.z = out.h - TP.levelAt(0, out.x, out.y);
      }
      return out;
    };
    /** Sit a vehicle on the heights under its nose and its tail. */
    function lean(out, v, nose, tail) {
      out.h = (nose + tail) / 2;
      out.slope = (nose - tail) / v.len;
    }

    // ================================================================ who goes first at a junction
    function exitRoom(mv, v) {
      const out = mv.outLink;
      // Traffic that is moving will have made room by the time we get there.
      const home = out.to.type === 'door' || out.to.type === 'exit'; // they vanish at the end of this one
      const flows = home ? 60 : mv.ring ? 48 : 26;
      let tail = 0;
      let seen = false;
      let link = out;
      let lane = mv.outLane;
      // A bend where two roads meet is no obstacle: look on past it.
      for (let hop = 0; hop < 4 && !seen; hop++) {
        for (let i = link.vehicles.length - 1; i >= 0; i--) {
          const o = link.vehicles[i];
          if (!inLane(o, lane)) continue;
          tail += o.s - o.len + (o.v > 5 ? Math.min(o.v * (home ? 6 : mv.ring ? 2 : 1.1), flows) : 0);
          seen = true;
          break;
        }
        if (seen) break;
        tail += link.L;
        const way = link.to.flow && link.next.length === 1 && link.next[0];
        if (!way || tail > 90) break;
        const m = way.moves.find((q) => q.lane === lane) || way.moves[0];
        tail += m.len;
        link = m.outLink;
        lane = m.outLane;
      }
      if (!seen && (home || tail > 20)) tail += flows;
      const N = mv.N;
      const same = (m) => m.outLink === out && m.outLane === mv.outLane;
      for (const o of N.box) if (o !== v && same(o.mv)) tail -= o.len + o.p.s0 - Math.min(o.v * 0.4, 6);
      for (const o of N.reserved) if (o !== v && same(o.committed)) tail -= o.len + o.p.s0 - Math.min(o.v * 0.4, 6);
      return tail > Math.min(v.len + v.p.s0 * 0.5, out.L - 1);
    }
    function couldGo(o, mv, d) {
      if (mv.N.ctl.type === 'lights') {
        const st = lightState(mv.N, mv);
        if (st === 'red') return false;
        if (st === 'yellow' && d > (o.v * o.v) / (2 * o.p.b) + 2) return false;
      }
      return exitRoom(mv, o);
    }
    function ringClear(N, mv, v) {
      const me = mv.ring;
      const cap = Math.floor((2 * Math.PI * RB[N.ringLanes].ring) / 14) * N.ringLanes;
      if (N.box.length + N.reserved.size >= cap) return false;
      const ok = (o, om, bs) => {
        const r = om.ring;
        if (bs > r.end) return true; // leaving
        const th = bs < r.start ? r.thIn : r.thIn + (bs - r.start) / r.r;
        const toMe = wrapPos(me.thIn - th) * r.r; // how far it has to come round to my way in
        const left = wrapPos(r.thOut - th) * r.r; // how far it still goes round
        if (om === mv || (om.inLink === mv.inLink && om.lane === mv.lane)) return bs > o.len + 4;
        // Joining the outside lane: someone on the inside only matters if they cut across me on
        // their way out, and not if they'll be gone before I get that far.
        if (me.r > r.r + 1) return left - toMe > (me.end - me.start) * (r.r / me.r) - 6 || left < 22 || !(toMe <= left + 2 && toMe < 15 + o.v * 0.95);
        if (toMe <= left + 2 && toMe < 15 + o.v * 0.95) return false;
        const past = wrapPos(th - me.thIn) * r.r;
        return !(past < o.len + 4 && bs >= r.start);
      };
      for (const o of N.box) if (o !== v && !ok(o, o.mv, o.bs)) return false;
      for (const o of N.reserved) if (o !== v && !ok(o, o.committed, 0)) return false;
      return true;
    }
    /** May v start this move now? If not, v.why says what it is waiting for. */
    function canEnter(v, mv, d) {
      const why = blockedBy(v, mv, d);
      v.why = why;
      return !why;
    }
    function blockedBy(v, mv, d) {
      const N = mv.N;
      const lights = N.ctl.type === 'lights';
      if (lights) {
        const st = lightState(N, mv);
        if (st === 'red') return 'red';
        if (st === 'yellow' && d > (v.v * v.v) / (2 * v.p.b) + 2) return 'red';
      } else if (N.type !== 'round' && signAt(N, mv.inArm) === 'stop' && v.stopT < STOP_T) return 'stop';
      if (!exitRoom(mv, v)) return 'full';
      if (N.type === 'round') return ringClear(N, mv, v) ? null : 'gap';
      for (const o of N.box) {
        const clear = mv.conflicts.get(o.mv);
        if (clear != null && o.bs - o.len < clear) return 'box';
      }
      for (const o of N.reserved) if (o !== v && o.committed !== mv && mv.conflicts.has(o.committed)) return 'box';
      const mine = rank(N, mv);
      const key = v.since != null ? v.since : sim.time + d / Math.max(v.v, 1);
      // A driver who has waited a long time takes a smaller gap.
      const gapT = ((lights ? 1 : GAP_T) + mv.len / 32) * (1 - Math.min(0.5, v.stuck / 50));
      for (const arm of N.arms) {
        const L = arm.inLink;
        if (!L) continue;
        for (const o of L.vehicles) {
          const od = L.L - o.s;
          if (od > LOOK) break;
          if (o === v || o.committed) continue;
          if (arm === mv.inArm && o.lane === v.lane) continue;
          const om = moveOf(o);
          if (!om || !mv.conflicts.has(om)) continue;
          const or = rank(N, om);
          // At lights, someone at the line with right of way is about to go, even from a standstill.
          const ot = lights && od < 9 && or > mine ? 0 : od / Math.max(o.v, 1);
          if (ot > gapT || or < mine || !couldGo(o, om, od)) continue;
          if (or > mine) return 'gap';
          if (!lights && signAt(N, om.inArm) === 'stop' && o.stopT < STOP_T && od > 1) continue;
          const ok = o.since != null ? o.since : sim.time + ot;
          if (ok < key || (ok === key && o.id < v.id)) return 'gap';
        }
      }
      return null;
    }

    // ================================================================ zipping together
    /**
     * Where traffic flows through a node: the nearest thing ahead of v on path mv, counting vehicles
     * on other paths that will end up in the same lane. rem: how far v still is from the end of mv.
     * Whoever is nearer the end goes first, so two streams take turns. Fills Z: gap and speed of what
     * is truly in front, and of what will be (which only needs easing off for).
     */
    const Z = { gap: 0, lv: 0, soft: 0, sv: 0 };
    function zip(v, mv, rem) {
      const N = mv.N;
      Z.gap = Z.soft = Infinity;
      Z.lv = Z.sv = 0;
      const seen = (o, left, om) => {
        if (left > rem || (left === rem && o.id >= v.id)) return;
        const gap = rem - left - o.len;
        // Side by side until the last part of the merge: that's soon, not now.
        if (om !== mv && Math.max(rem, left) > mv.len * 0.62) {
          if (gap < Z.soft) {
            Z.soft = gap;
            Z.sv = o.v;
          }
        } else if (gap < Z.gap) {
          Z.gap = gap;
          Z.lv = o.v;
        }
      };
      for (const o of N.box) {
        if (o === v) continue;
        if (o.mv === mv || mv.merges.includes(o.mv)) seen(o, o.mv.len - o.bs, o.mv);
        else if (mv.parts.includes(o.mv) && o.bs - o.len < o.mv.len * 0.8) {
          // Peeling off from my lane, but its tail is still in the way.
          const gap = o.bs - o.len - (mv.len - rem);
          if (gap > -o.len && gap < Z.gap) {
            Z.gap = gap;
            Z.lv = o.v;
          }
        }
      }
      for (const om of mv.merges) {
        const L = om.inLink;
        for (const o of L.vehicles) {
          const od = L.L - o.s;
          if (od > ZIP) break;
          if (o !== v && o.lane === om.lane && moveOf(o) === om) seen(o, om.len + od, om);
        }
      }
      const vs = mv.outLink.vehicles;
      for (let i = vs.length - 1; i >= 0; i--) {
        if (!inLane(vs[i], mv.outLane)) continue;
        const gap = rem + vs[i].s - vs[i].len;
        if (gap < Z.gap) {
          Z.gap = gap;
          Z.lv = vs[i].v;
        }
        break;
      }
      return Z;
    }

    // ================================================================ driving
    function idm(v, v0, gap, lv) {
      const p = v.p;
      const g = sim.env.grip;
      const a = p.a * g;
      const b = p.b * g;
      const want = p.s0 + Math.max(0, (v.v * p.T) / Math.sqrt(g) + (v.v * (v.v - lv)) / (2 * Math.sqrt(a * b)));
      const free = 1 - Math.pow(v.v / Math.max(v0, 0.5), 4);
      const near = gap < 1e6 ? Math.pow(want / Math.max(gap, 0.05), 2) : 0;
      return Math.max(-p.b * 3, a * (free - near));
    }
    /** Is anybody near the line who needs this phase and can't use phase `but`? */
    function wanted(N, phase, but, reach) {
      for (const a of N.arms) {
        const L = a.inLink;
        if (!L) continue;
        for (const v of L.vehicles) {
          if (L.L - v.s > reach) break;
          if (!v.way) continue;
          const key = `${a.key}:${v.way.turn}`;
          // Someone stuck waiting for a gap wants a green arrow, even though their light is green now.
          if (phase.moves.includes(key) && (!but.moves.includes(key) || (v.wait > 4 && v.v < 3 && v.way.turn === 'R'))) return true;
        }
      }
      return false;
    }
    /** Is traffic still coming through on this phase? Someone waiting for a gap doesn't count. */
    function busy(N, phase) {
      for (const a of N.arms) {
        const L = a.inLink;
        if (!L) continue;
        for (const v of L.vehicles) {
          if (L.L - v.s > 40) break;
          if (v.way && phase.moves.includes(`${a.key}:${v.way.turn}`) && (v.v > 3 || N.lt < 5)) return true;
        }
      }
      return false;
    }
    /**
     * Lights watch the road: a phase nobody is waiting for is skipped, and green ends early once its
     * queue has gone. The time a player sets is the longest a phase stays green while others wait.
     */
    function updateLights(dt) {
      for (const N of sim.net.nodes.values()) {
        const c = N.ctl;
        if (!c || c.type !== 'lights') continue;
        const was = N.lt;
        N.lt += dt;
        const n = c.phases.length;
        N.ph %= n;
        if (N.yellow) {
          if (N.lt < c.yellow) continue;
          N.yellow = false;
          N.lt = 0;
          N.ph = N.nx % n;
        } else if (n > 1 && N.lt >= GREEN_MIN && Math.floor(was * 4) !== Math.floor(N.lt * 4)) {
          const now = c.phases[N.ph];
          let next = -1;
          for (let k = 1; k < n && next < 0; k++) if (wanted(N, c.phases[(N.ph + k) % n], now, LOOK)) next = (N.ph + k) % n;
          if (next < 0 || (N.lt < now.dur && busy(N, now))) continue;
          N.nx = next;
          N.yellow = true;
          N.lt = 0;
        }
      }
    }
    /** The next thing ahead beyond the stop line on a path we have committed to. */
    function through(mv) {
      let gap = Infinity;
      let lv = 0;
      for (const o of mv.N.box) {
        // Someone from our lane who turned off another way is still in front until they're clear of it.
        if (o.mv !== mv && (o.mv.inLink !== mv.inLink || o.mv.lane !== mv.lane || (!mv.ring && o.bs - o.len > 10))) continue;
        if (o.bs - o.len < gap) {
          gap = o.bs - o.len;
          lv = o.v;
        }
      }
      if (gap === Infinity) {
        const vs = mv.outLink.vehicles;
        for (let i = vs.length - 1; i >= 0; i--) {
          if (!inLane(vs[i], mv.outLane)) continue;
          gap = mv.len + vs[i].s - vs[i].len;
          lv = vs[i].v;
          break;
        }
      }
      return [gap, lv];
    }

    /** Lane changes: get to a lane with the right arrow, or to a clearer one. */
    function consider(v) {
      const link = v.link;
      const m = link.n + (link.pocket ? 1 : 0);
      v.want = null;
      if (m < 2 || Math.abs(v.lo) > 2 || v.committed) return;
      const d = link.L - v.s;
      const open = (k) => k < link.n || d < link.pocket - 3;
      let good = v.way ? v.way.lanes : null;
      if (!v.way && v.stopS != null) good = [link.n - 1]; // pull over for a drive
      if (good && good.length && !good.includes(v.lane)) {
        let to = null;
        for (const k of good) if (to === null || Math.abs(k - v.lane) < Math.abs(to - v.lane)) to = k;
        const k = v.lane + Math.sign(to - v.lane);
        if (!open(k)) return;
        v.want = k;
        tryLane(v, k, d < 60 || v.v < 4);
        return;
      }
      // Fancy a clearer lane? Only when it also leads where we're going, and not too close to the line.
      if (d < 26 && v.v > 3) return;
      const now = space(link, v.s, v.len, v.lane, v);
      if (now.ahead > 26 && now.av > v.v - 3) return;
      for (const k of [v.lane - 1, v.lane + 1]) {
        if (k < 0 || k >= m || !open(k) || (good && good.length && !good.includes(k))) continue;
        const there = space(link, v.s, v.len, k, v);
        if (there.ahead > now.ahead + 14 && tryLane(v, k, false)) return;
      }
    }
    function tryLane(v, k, urgent) {
      const link = v.link;
      const sp = space(link, v.s, v.len, k, v);
      const back = Math.max(0, sp.bv - v.v);
      const front = Math.max(0, v.v - sp.av);
      if (urgent ? sp.ahead < 1.2 + front * 0.3 || sp.behind < 1 + back * 0.6 : sp.ahead < 3 + v.v * 0.25 + front * 0.6 || sp.behind < 3 + back * 1.4) return false;
      v.lo = laneLat(link, v.lane) + v.lo - laneLat(link, k);
      v.old = v.lane;
      v.lane = k;
      v.want = null;
      return true;
    }
    /** In the wrong lane with no time left: go where this lane leads and find another way round. */
    function wrongLane(v) {
      const ways = v.link.next.filter((w) => w.lanes.includes(v.lane));
      if (ways.length && v.detours < 2 && setRoute(v, ways)) {
        v.detours++;
        return moveOf(v);
      }
      // No other way round: cut across.
      let best = null;
      for (const m of v.way.moves) if (!best || Math.abs(m.lane - v.lane) < Math.abs(best.lane - v.lane)) best = m;
      return best;
    }

    function stepLinks(dt) {
      for (const link of sim.net.links) {
        const vs = link.vehicles;
        if (!vs.length) continue;
        const N = link.to;
        const top = link.speed * sim.env.speed;
        for (let i = 0; i < vs.length; i++) {
          const v = vs[i];
          v.think -= dt;
          if (v.think < 0) {
            v.think = 0.3 + (v.id % 7) * 0.03;
            consider(v);
          }
          let gap = Infinity;
          let lv = 0;
          let soft = Infinity;
          let sv = 0;
          let lead = null;
          for (let j = i - 1; j >= 0; j--) {
            const o = vs[j];
            if (inLane(o, v.lane) || (Math.abs(v.lo) > 3.5 && o.lane === v.old)) {
              lead = o;
              gap = o.s - o.len - v.s;
              lv = o.v;
              break;
            }
            // Let someone in who is signalling into this lane.
            if (o.want === v.lane && o.s - o.len > v.s && o.s - o.len - v.s < 14 && (o.id + v.id) % 2) {
              const g = o.s - o.len - v.s;
              if (g < gap) {
                gap = Math.max(g, 4);
                lv = o.v;
              }
            }
          }
          const d = link.L - v.s;
          let v0 = top * v.p.vmul;
          v.maxS = lead ? lead.s - lead.len - 0.3 : Infinity;
          if (!v.way) {
            // Last road of the trip.
            if (v.stopS != null) {
              const left = v.stopS - v.s;
              if (left < 26) v0 = Math.min(v0, 10 + Math.max(0, left) * 0.8);
              if (link.to.type === 'door') v0 = Math.min(v0, 8 + d * 0.5);
            } else if (d < gap) {
              gap = d - 0.5;
              lv = 0;
              v.maxS = Math.min(v.maxS, link.L - 0.2);
            }
          } else if (N.flow) {
            // Runs straight through: watch who is ahead on every path into my lane.
            let mv = moveOf(v);
            if (!mv && d < 13) mv = v.forced && v.forced.inLink === link ? v.forced : (v.forced = wrongLane(v));
            if (!mv) v0 = Math.min(v0, 8 + d * 0.35);
            else {
              if (d < 16 && (!lead || lead.s - lead.len > link.L - 1) && !v.committed) {
                v.committed = mv;
                N.reserved.add(v);
              }
              if (d < ZIP) {
                zip(v, v.committed || mv, d + mv.len);
                if (Z.gap < gap) {
                  gap = Z.gap;
                  lv = Z.lv;
                }
                soft = Z.soft;
                sv = Z.sv;
              }
              if (mv.speed < v0 && d < 60) v0 = Math.min(v0, mv.speed + (d / 60) * (v0 - mv.speed));
            }
          } else if (!lead || lead.s - lead.len > link.L - 1) {
            let mv = moveOf(v);
            if (!mv && d < 13) mv = v.forced && v.forced.inLink === link ? v.forced : (v.forced = wrongLane(v));
            if (!mv) {
              // Still hoping to change lane: slow down for it.
              v0 = Math.min(v0, 5 + d * 0.35);
            } else if (v.committed) {
              const [g, l] = through(v.committed);
              if (d + g < gap) {
                gap = d + g;
                lv = l;
              }
            } else if (d < LOOK) {
              if (v.v < 1 && d < 12) {
                if (v.since == null) v.since = sim.time;
                v.stopT += dt;
              }
              let ok = canEnter(v, mv, d);
              // With no lights to go by, drivers creep up, look both ways, and take a moment to pull out.
              if (N.type === 'cross' && N.ctl.type !== 'lights' && (mv.turn === 'R' || signAt(N, mv.inArm) !== 'major')) {
                v0 = Math.min(v0, 9 + d * 0.5);
                if (!ok) v.look = v.why === 'gap' || v.why === 'box' ? (N.ctl.type === 'stop' ? 0.25 : LOOK_T) : 0;
                else if (v.look > 0 && v.v < 5) {
                  v.look -= dt;
                  ok = false;
                }
              }
              const brake = (v.v * v.v) / (2 * v.p.b * sim.env.grip);
              const go = ok ? d < brake + 7 : d < brake * 0.42 && N.ctl.type !== 'lights' && N.type !== 'round';
              if (go) {
                v.committed = mv;
                N.reserved.add(v);
              }
              if (ok || go) {
                const [g, l] = through(mv);
                if (d + g < gap) {
                  gap = d + g;
                  lv = l;
                }
              } else {
                gap = d - 0.6;
                lv = 0;
                v.maxS = link.L - 0.3;
              }
            }
            if (mv && (mv.turn !== 'S' || N.type === 'round') && d < 44) v0 = Math.min(v0, mv.speed + (d / 44) * Math.max(0, v0 - mv.speed));
          } else if (v.v < 1 && v.since == null && d < 12) v.since = sim.time;
          v.acc = idm(v, v0, gap, lv);
          if (soft < Infinity) v.acc = Math.min(v.acc, ease(v, v0, soft, sv));
        }
      }
    }
    /**
     * Distance from v's nose to o's tail round the same lane of a roundabout, or Infinity if o isn't
     * in the way. Someone still driving in counts as being on it already: they checked for a gap
     * before they set off, so now everyone behind lets them in.
     */
    function roundGap(v, o) {
      const a = v.mv.ring;
      const b = o.mv.ring;
      const onA = clamp(v.bs - a.start, 0, a.end - a.start);
      const onB = clamp(o.bs - b.start, 0, b.end - b.start);
      const outB = Math.max(0, o.bs - b.end);
      const arc = wrapPos(b.thIn + onB / b.r - a.thIn - onA / a.r) * a.r;
      const full = Math.PI * 2 * a.r;
      const shift = o.mv.inArm === v.mv.inArm ? Math.min(0, o.bs - b.start) - Math.min(0, v.bs - a.start) : 0;
      // Just behind me round the ring reads as nearly a full circle ahead.
      const d = (arc > full - 40 ? arc - full : arc) + shift + outB;
      if (v.bs > a.end) return o.mv.outArm === v.mv.outArm && o.mv.outLane === v.mv.outLane && outB > v.bs - a.end ? outB - (v.bs - a.end) - o.len : Infinity;
      if (d < 0 || (d === 0 && o.id > v.id)) return Infinity;
      if (arc <= full - 40 && arc > a.end - a.start - onA + 1) return Infinity; // I'm off before I get there
      if (o.mv.outArm !== v.mv.outArm && outB > o.len + 5) return Infinity; // gone
      return d - o.len;
    }
    /** Braking for someone who will be in front soon: gentle, and never right down to a stop. */
    const ease = (v, v0, gap, lv) => Math.max(idm(v, v0, gap, lv), v.v > 9 ? -v.p.b * 0.55 : 0);

    function stepBoxes() {
      for (const N of sim.net.nodes.values()) {
        if (!N.box.length) continue;
        for (const v of N.box) {
          const mv = v.mv;
          if (N.flow) {
            const top = mv.speed * sim.env.speed * v.p.vmul;
            zip(v, mv, mv.len - v.bs);
            v.acc = idm(v, top, Z.gap, Z.lv);
            if (Z.soft < Infinity) v.acc = Math.min(v.acc, ease(v, top, Z.soft, Z.sv));
            v.maxB = v.bs + Math.max(0, Z.gap - 0.4);
            continue;
          }
          v.maxB = Infinity;
          let gap = Infinity;
          let lv = 0;
          const me = mv.ring;
          for (const o of N.box) {
            if (o === v) continue;
            let g = Infinity;
            if (o.mv === mv) g = o.bs > v.bs ? o.bs - v.bs - o.len : Infinity;
            else if (me && Math.abs(o.mv.ring.r - me.r) < 1) g = roundGap(v, o);
            if (g < gap) {
              gap = g;
              lv = o.v;
            }
          }
          if (gap === Infinity || me) {
            const vs = mv.outLink.vehicles;
            for (let i = vs.length - 1; i >= 0; i--) {
              if (!inLane(vs[i], mv.outLane)) continue;
              const g = mv.len - v.bs + vs[i].s - vs[i].len;
              if (g < gap) {
                gap = g;
                lv = vs[i].v;
              }
              break;
            }
          }
          // Anyone else just ahead of the bumper: merging, or on the ring.
          if (N.type !== 'end') {
            along(mv.pl, v.bs, A);
            const hx = Math.cos(A.ang);
            const hy = Math.sin(A.ang);
            for (const o of N.box) {
              if (o === v || o.mv === mv || (me && Math.abs(o.mv.ring.r - me.r) < 1)) continue;
              along(o.mv.pl, o.bs - o.len / 2, B);
              const dx = B.x - A.x;
              const dy = B.y - A.y;
              const ahead = dx * hx + dy * hy;
              const side = Math.abs(dx * hy - dy * hx);
              if (ahead < -o.len / 2 || ahead > 24 || side > 4.9) continue;
              // Each in the other's way: the older one goes first.
              along(o.mv.pl, o.bs, B);
              const ox = Math.cos(B.ang);
              const oy = Math.sin(B.ang);
              const back = (A.x - B.x) * ox + (A.y - B.y) * oy;
              const both = back > -v.len / 2 && back < 24 && Math.abs((A.x - B.x) * oy - (A.y - B.y) * ox) < 4.9;
              if (both && v.id < o.id) continue;
              if (ahead - o.len / 2 < gap) {
                gap = ahead - o.len / 2;
                lv = o.v * Math.max(0, hx * ox + hy * oy);
              }
            }
          }
          v.acc = idm(v, mv.speed * Math.sqrt(sim.env.speed), gap, lv);
        }
      }
    }

    function integrate(dt) {
      const enter = [];
      const leave = [];
      const there = [];
      for (const v of sim.vehicles) {
        // Still backing out of a drive: it blocks the road, but isn't going anywhere yet.
        if (v.hold > sim.time) v.v = v.acc = v.wait = 0;
        v.v = Math.max(0, v.v + v.acc * dt);
        const ds = v.v * dt;
        if (v.v < 0.5) v.stuck += dt;
        else if (v.v > 3) v.stuck = 0;
        if (v.v < 2) v.wait += dt;
        else if (v.v > 9) v.wait = Math.max(0, v.wait - dt * 3);
        if (v.link) {
          let s = v.s + ds;
          if (s > v.maxS) {
            s = Math.max(v.s, v.maxS);
            v.v = Math.min(v.v, 2);
          }
          v.s = s;
          if (v.lo) {
            const step = Math.min(9, 1.5 + v.v * 0.5) * dt;
            v.lo = Math.abs(v.lo) <= step ? 0 : v.lo - Math.sign(v.lo) * step;
          }
          if (!v.way) {
            if (v.stopS != null && v.s >= v.stopS - 1.5) there.push(v);
            else if (v.s > v.link.L) {
              v.s = v.link.L;
              v.v = 0;
            }
          } else if (v.s >= v.link.L) {
            if (v.committed) enter.push(v);
            else {
              v.s = v.link.L;
              v.v = 0;
            }
          }
        } else if (v.mv) {
          v.bs = v.bs + ds > v.maxB ? Math.max(v.bs, v.maxB) : v.bs + ds;
          if (v.bs >= v.mv.len) leave.push(v);
        }
      }
      for (const v of enter) {
        const mv = v.committed;
        drop(v.link.vehicles, v);
        mv.N.reserved.delete(v);
        v.lo += laneLat(v.link, v.lane) - laneLat(v.link, mv.lane);
        v.bs = v.s - v.link.L;
        v.committed = null;
        v.forced = null;
        v.want = null;
        v.link = null;
        v.mv = mv;
        // A forced move may not be the one the route named.
        v.pi++;
        v.stopT = 0;
        v.since = null;
        mv.N.box.push(v);
      }
      for (const v of leave) {
        const mv = v.mv;
        drop(mv.N.box, v);
        v.mv = null;
        v.link = mv.outLink;
        v.lane = v.old = mv.outLane;
        v.lo = 0;
        v.s = v.bs - mv.len;
        insert(v.link, v);
        if (v.path[v.pi] !== v.link || sim.time > v.nextLook) setRoute(v);
        else setWay(v);
      }
      for (const v of there) {
        if (v.gone) continue;
        v.at = sim.posOf(v, {}); // whoever parks it needs to know where it was
        remove(v);
        sim.stats.arrived++;
        if (hooks.arrive) hooks.arrive(v);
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

    /** Once a second: retry lost drivers and undo the rare lock inside a junction. */
    function tidy() {
      for (const v of [...sim.vehicles]) {
        if (v.lost && v.link) {
          setRoute(v);
          if (v.lost && sim.time - v.lostAt > 6) lose(v);
        } else if (v.mv && v.mv.N.flow) continue;
        else if (v.mv && v.stuck > 9) {
          const mv = v.mv;
          const sp = space(mv.outLink, v.len, v.len, mv.outLane, v);
          if (sp.ahead > 1 && mv.outLink.L > v.len) {
            drop(mv.N.box, v);
            v.mv = null;
            v.link = mv.outLink;
            v.lane = v.old = mv.outLane;
            v.lo = 0;
            v.s = v.len;
            v.stuck = 0;
            insert(v.link, v);
            setRoute(v);
            sim.stats.hops++;
          } else if (v.stuck > 45) lose(v);
        } else if (v.link && !v.committed && v.way && v.stuck > 12 && sim.time > v.nextLook) setRoute(v);
      }
    }

    sim.step = function (dt) {
      const sec = Math.floor(sim.time);
      sim.time += dt;
      updateLights(dt);
      stepLinks(dt);
      stepBoxes();
      integrate(dt);
      if (Math.floor(sim.time) !== sec) tidy();
    };

    // ================================================================ changing the roads under them
    /** Switch to a new plan. Everyone keeps their place where the road still exists. */
    sim.rebuild = function (next) {
      const old = sim.net;
      const was = sim.plan;
      const spots = new Map();
      for (const v of sim.vehicles) spots.set(v, sim.posOf(v, {}));
      const net = TP.buildNetwork(next);
      for (const [id, N] of old.nodes) {
        const M = net.nodes.get(id);
        if (M && M.ctl && M.ctl.type === 'lights' && N.ctl && N.ctl.type === 'lights') Object.assign(M, { ph: N.ph % M.ctl.phases.length, nx: N.nx % M.ctl.phases.length, lt: N.lt, yellow: N.yellow });
      }
      sim.plan = next;
      sim.net = net;
      for (const v of [...sim.vehicles]) {
        const p = spots.get(v);
        const { link, mv } = v;
        v.link = v.mv = v.committed = v.forced = null;
        v.way = null;
        // Where they're heading may be on a road that was cut or bent.
        if (v.dest.seg) {
          const f = TP.follow(was, next, v.dest.seg, v.dest.d);
          if (f) v.dest = Object.assign({}, v.dest, f);
        }
        if (mv) {
          const N = net.nodes.get(mv.N.id);
          const now = N && N.moves.find((m) => m.inLink.key === mv.inLink.key && m.outLink.key === mv.outLink.key && m.lane === mv.lane);
          if (now) {
            v.mv = now;
            v.bs = (v.bs * now.len) / mv.len;
            N.box.push(v);
            v.path = [now.inLink, now.outLink];
            v.pi = 1;
            v.nextLook = 0;
            continue;
          }
        }
        let place = null;
        if (link) {
          const d = roadD(link, v.s);
          const f = TP.follow(was, next, link.road.id, d);
          const road = f && net.roads.get(f.seg);
          if (road) {
            for (const l of [road.fwd, road.back]) {
              if (!l) continue;
              const s = l.dir > 0 ? f.d - road.trimA : road.len - road.trimB - f.d;
              const q = linkPos(l, s, 0, {});
              if (Math.abs(wrap(q.ang - p.ang)) < 1.2) place = { link: l, s };
            }
          }
        }
        if (!place) place = nearestLink(p, 34);
        if (!place) {
          v.at = p;
          v.gone = true;
          sim.vehicles.delete(v);
          sim.stats.lost++;
          if (hooks.lost) hooks.lost(v);
          continue;
        }
        v.link = place.link;
        v.s = Math.max(Math.min(v.len, v.link.L), Math.min(v.link.L - 0.5, place.s));
        v.lane = Math.min(v.lane, v.link.n - 1 + (v.link.pocket && v.link.L - v.s < v.link.pocket ? 1 : 0));
        v.old = v.lane;
        // Slide to the lane's new place rather than jump there.
        const q = linkPos(v.link, v.s - v.len / 2, laneLat(v.link, v.lane), {});
        v.lo = Math.max(-LW * 1.5, Math.min(LW * 1.5, -Math.sin(q.ang) * (p.x - q.x) + Math.cos(q.ang) * (p.y - q.y)));
        v.stopT = 0;
        v.since = null;
        insert(v.link, v);
      }
      // Two vehicles can land on the same spot: ease the one behind back.
      for (const l of net.links) {
        for (let k = 0; k < l.n + 1; k++) {
          let front = null;
          for (const v of l.vehicles.slice()) {
            if (v.lane !== k) continue;
            if (front && v.s > front.s - front.len - 0.5) v.s = front.s - front.len - 0.5;
            if (v.s < 1) lose(v);
            else front = v;
          }
        }
        l.vehicles.sort((a, b) => b.s - a.s);
      }
      for (const v of sim.vehicles) if (v.link) setRoute(v);
      return net;
    };
    function nearestLink(p, reach) {
      let best = null;
      const q = {};
      for (const l of sim.net.links) {
        const hit = TP.nearest(l.road.pl, p.x, p.y);
        if (hit.d > reach || (best && hit.d >= best.d)) continue;
        if (Math.abs(l.road.z(hit.u) - p.z) > 9) continue;
        const s = Math.max(0, Math.min(l.L, l.dir > 0 ? hit.u - l.road.trimA : l.road.len - l.road.trimB - hit.u));
        linkPos(l, s, 0, q);
        if (Math.abs(wrap(q.ang - p.ang)) > 1) continue;
        best = { link: l, s, d: hit.d };
      }
      return best;
    }
    return sim;
  };
})(window.WorkGames);
