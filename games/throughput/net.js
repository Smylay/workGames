// Throughput: the road plan the player draws, and the lane network built from it.
// Plain script: adds geometry helpers, plan editing and buildNetwork() to WorkGames.throughput.
//
// The plan is plain data, so undo and saving are just JSON:
//   plan.n[id] = { x, y, lv?, ctl?, fix? }  a node: where roads meet or end
//                lv is its height: 0 the ground, 1 a bridge's height, 2 one above that, -1 a
//                tunnel's depth. Parts of a level are fine: that's a point part way up a ramp.
//   plan.s[id] = { a, b, c1, c2, lv, f, r, mw?, pa?, pb?, ta?, tb?, sa?, sb?, free? }
//                a cubic Bezier from node a to node b. f lanes run a to b, r lanes run back.
//                lv is 0 for a road that slopes evenly from one end to the other. Otherwise it's
//                the level the road climbs (or dips) to and keeps to in between: a bridge or tunnel.
//                pa / pb: an extra turn lane where traffic reaches a / b.
//                ta / tb: lane arrows there, innermost lane first, e.g. ['R', 'LS'].
//                mw: a motorway: fast, no homes along it, a central reservation when two-way.
//                sa / sb: that end is a slip road, running alongside the road it joins:
//                { d: -1 left or 1 right of the traffic, h: which way that traffic heads }, or
//                { e: 1, ... } where the end of a two-way road splits into two one-way roads.
//                seat() works out oa / ob (how far that end sits from the node, so it starts in
//                the kerb lane) and ha / hb (how far along it has pulled clear of the other road).
//
// Traffic keeps left. Screen coordinates (y down): a positive change of heading is a right turn,
// and the right-hand side of heading (cos a, sin a) is (-sin a, cos a).
(function (WG) {
  'use strict';
  const TP = (WG.throughput = WG.throughput || {});

  const LW = 7; // lane width (a car is 9 long; one unit is about half a metre)
  const POCKET = 50; // turn lane length
  const RISE = { up: 14, down: 17 }; // from one level to the next, above ground and below it
  const LEVELS = { min: -3, max: 5 };
  const GRADE = 0.135; // the steepest a ramp gets, about 1 in 7
  const EASE = 30; // how long a ramp takes to reach its slope, and to level out again
  const LANDING = 8; // level road between a ramp and the junction it leads to
  const MEDIAN = 9; // central reservation of a two-way motorway
  const FAST = 58; // motorway speed; an ordinary street is 28 to 36
  const CLEAR = 10.5; // height needed where roads cross at different levels: a lorry and the deck over it
  const MIN_GAP = 46; // shortest road between two junctions: room for a couple of cars to queue
  Object.assign(TP, { LW, POCKET, MIN_GAP, GRADE, MEDIAN, LEVELS, RISE });

  // ------------------------------------------------------------------ random numbers and noise
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  TP.mulberry32 = mulberry32;
  TP.makeNoise = function (rand) {
    const p = new Uint8Array(512);
    const perm = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const g = (h, x, y) => ((h & 1 ? -x : x) + (h & 2 ? -y : y)) * (h & 4 ? 1 : 0.7);
    const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    function at(x, y) {
      const X = Math.floor(x);
      const Y = Math.floor(y);
      const xf = x - X;
      const yf = y - Y;
      const a = p[(X & 255) + p[Y & 255]];
      const b = p[((X + 1) & 255) + p[Y & 255]];
      const c = p[(X & 255) + p[(Y + 1) & 255]];
      const d = p[((X + 1) & 255) + p[(Y + 1) & 255]];
      const u = f(xf);
      const v = f(yf);
      const top = g(a, xf, yf) * (1 - u) + g(b, xf - 1, yf) * u;
      const bot = g(c, xf, yf - 1) * (1 - u) + g(d, xf - 1, yf - 1) * u;
      return top * (1 - v) + bot * v;
    }
    /** Layered noise, roughly -1..1. */
    const fbm = (x, y) => at(x, y) * 0.6 + at(x * 2.1 + 9, y * 2.1 + 3) * 0.3 + at(x * 4.3 + 5, y * 4.3 + 7) * 0.15;
    return { at, fbm };
  };

  // ------------------------------------------------------------------ geometry
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const wrapPos = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const ss = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }
  /** Where two straight pieces cross: [t on ab, u on cd] or null. */
  function cross(a, b, c, d) {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
  }
  function polyline(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  /** Point and heading at distance u along a polyline (clamped). */
  function along(pl, u, out) {
    const { pts, cum } = pl;
    u = clamp(u, 0, pl.len);
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= u) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const t = (u - cum[lo]) / (cum[hi] - cum[lo] || 1);
    out = out || {};
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.ang = Math.atan2(b.y - a.y, b.x - a.x);
    return out;
  }
  const bez = (p0, p1, p2, p3, t) => {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
  };
  function bezierPts(p0, p1, p2, p3, n) {
    const out = [];
    for (let k = 0; k <= n; k++) out.push(bez(p0, p1, p2, p3, k / n));
    return out;
  }
  /** Do two polylines come within `gap` of each other's bounding boxes? A quick no saves a lot of work. */
  function boxOf(pl) {
    if (!pl.box) {
      const b = (pl.box = [Infinity, Infinity, -Infinity, -Infinity]);
      for (const p of pl.pts) {
        if (p.x < b[0]) b[0] = p.x;
        if (p.y < b[1]) b[1] = p.y;
        if (p.x > b[2]) b[2] = p.x;
        if (p.y > b[3]) b[3] = p.y;
      }
    }
    return pl.box;
  }
  function apart(p, q, gap) {
    const a = boxOf(p);
    const b = boxOf(q);
    return a[0] > b[2] + gap || b[0] > a[2] + gap || a[1] > b[3] + gap || b[1] > a[3] + gap;
  }
  /** Nearest point of a polyline to (x, y): { d, u } (distance to it, distance along it). */
  function nearest(pl, x, y) {
    let best = { d: Infinity, u: 0 };
    for (let i = 0; i < pl.pts.length - 1; i++) {
      const a = pl.pts[i];
      const b = pl.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const d = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
      if (d < best.d) best = { d, u: pl.cum[i] + (pl.cum[i + 1] - pl.cum[i]) * t };
    }
    return best;
  }
  /** Do two polylines pass within `gap` of each other? */
  function closer(p, q, gap) {
    if (apart(p, q, gap)) return false;
    const a = p.pts;
    const b = q.pts;
    for (let i = 0; i < a.length - 1; i++) {
      for (let j = 0; j < b.length - 1; j++) {
        if (cross(a[i], a[i + 1], b[j], b[j + 1])) return true;
        if (segDist(a[i].x, a[i].y, b[j].x, b[j].y, b[j + 1].x, b[j + 1].y) < gap || segDist(b[j].x, b[j].y, a[i].x, a[i].y, a[i + 1].x, a[i + 1].y) < gap) return true;
      }
    }
    return false;
  }
  Object.assign(TP, { wrap, wrapPos, clamp, ss, segDist, polyline, along, bez, bezierPts, nearest });

  // ------------------------------------------------------------------ the plan
  TP.newPlan = () => ({ n: {}, s: {}, next: 1, h: 1 }); // h: nodes have heights of their own
  const lanesOf = (S) => S.f + S.r;
  const medianOf = (S) => (S.mw && S.f && S.r ? MEDIAN : 0);
  const halfOf = (S) => (lanesOf(S) * LW + medianOf(S)) / 2;
  TP.medianOf = medianOf;
  TP.halfOf = halfOf;
  TP.segsAt = (plan, id) => {
    const out = [];
    for (const k in plan.s) if (plan.s[k].a === id || plan.s[k].b === id) out.push(k);
    return out;
  };
  /** Where a road's two ends are: at its nodes, or in the kerb lane beside one for a slip road. */
  function endsOf(plan, S) {
    const a = plan.n[S.a];
    const b = plan.n[S.b];
    return [S.oa ? { x: a.x + S.oa.x, y: a.y + S.oa.y } : a, S.ob ? { x: b.x + S.ob.x, y: b.y + S.ob.y } : b];
  }
  TP.endsOf = endsOf;
  /** Curve of a road as a polyline; cached on the road until its shape changes. */
  const curves = new WeakMap();
  function curveOf(plan, S) {
    const [a, b] = endsOf(plan, S);
    const key = `${a.x},${a.y},${S.c1.x},${S.c1.y},${S.c2.x},${S.c2.y},${b.x},${b.y}`;
    const hit = curves.get(S);
    if (hit && hit.key === key) return hit.pl;
    const rough = Math.hypot(S.c1.x - a.x, S.c1.y - a.y) + Math.hypot(S.c2.x - S.c1.x, S.c2.y - S.c1.y) + Math.hypot(b.x - S.c2.x, b.y - S.c2.y);
    const pl = polyline(bezierPts(a, S.c1, S.c2, b, clamp(Math.ceil(rough / 8), 6, 60)));
    curves.set(S, { key, pl });
    return pl;
  }
  TP.curveOf = curveOf;
  // ------------------------------------------------------------------ heights
  // The land slopes; what people build on it doesn't. Decks and tunnels follow a calm version of the
  // land (land.over never dips below it, land.under never rises above it), so they run nearly level.
  let land = null;
  TP.useLand = (l) => {
    land = l;
    lifts.clear();
  };
  const hillAt = (x, y) => (land ? land.hill(x, y) : 0);
  // Two ways of saying how high: a level, and the rise it stands for in plain units.
  const riseOf = (l) => l * (l > 0 ? RISE.up : RISE.down);
  const levelOf = (z) => z / (z > 0 ? RISE.up : RISE.down);
  /** Height of level l (parts of a level too) at a point. */
  function levelAt(l, x, y) {
    const g = hillAt(x, y);
    if (!l) return g;
    const calm = land ? (l > 0 ? land.over(x, y) : land.under(x, y)) : 0;
    return g + (calm - g) * Math.min(1, Math.abs(l)) + riseOf(l);
  }
  TP.levelAt = levelAt;
  /** The same, measured from the ground there. */
  TP.liftAt = (l, x, y) => (l ? levelAt(l, x, y) - hillAt(x, y) : 0);
  /** How high a node is. Drives and roads out of town are always on the ground. */
  const nodeLevel = (plan, id) => (plan.n[id].fix ? 0 : plan.n[id].lv || 0);
  TP.nodeLevel = nodeLevel;
  /** Is a road on the ground from end to end? */
  const grounded = (plan, S) => !S.lv && !nodeLevel(plan, S.a) && !nodeLevel(plan, S.b);
  TP.grounded = grounded;
  /** Lowest and highest level a road reaches. */
  TP.reachOf = (plan, S) => {
    const l = [nodeLevel(plan, S.a), nodeLevel(plan, S.b), S.lv || nodeLevel(plan, S.a)];
    return { lo: Math.min(...l), hi: Math.max(...l) };
  };
  /** Plans from before nodes had heights: a node was in the air only when every road there was. */
  TP.modernise = function (plan) {
    if (plan.h) return plan;
    const at = {};
    for (const k in plan.s) for (const n of [plan.s[k].a, plan.s[k].b]) (at[n] = at[n] || []).push(plan.s[k]);
    for (const id in plan.n) {
      const list = at[id] || [];
      const lv = list.length && !plan.n[id].fix && list.every((S) => S.lv === list[0].lv) ? list[0].lv : 0;
      if (!lv) continue;
      if (list.length === 1) {
        // A loose end came down, unless its road was too short for that.
        const S = list[0];
        const far = at[S.a === id ? S.b : S.a];
        if (curveOf(plan, S).len >= (S.a !== S.b && far.length > 1 && far.every((O) => O.lv === S.lv) ? 150 : 300)) continue;
      }
      plan.n[id].lv = lv;
    }
    plan.h = 1;
    return plan;
  };

  /**
   * Height gained after s of a slope of length L that rises by `rise` in all: it eases from slope g0
   * to a steady slope, then to slope g1, the way real roads are laid out.
   */
  function climb(s, L, rise, g0, g1) {
    if (s <= 0) return 0;
    if (s >= L) return rise;
    const e = Math.min(EASE, L / 2);
    const g = (rise - (e * (g0 + g1)) / 2) / (L - e);
    if (s < e) return g0 * s + ((g - g0) * s * s) / (2 * e);
    const t = L - s;
    if (t < e) return rise - g1 * t - ((g - g1) * t * t) / (2 * e);
    return ((g0 + g) / 2) * e + g * (s - e);
  }
  /** How long a slope has to be to rise that much without getting too steep. */
  const runFor = (rise, g0) => (Math.abs(rise) < 0.01 ? 0 : EASE + Math.max(0, Math.abs(rise) - (EASE * g0 * Math.sign(rise)) / 2) / GRADE);
  const STEEP = GRADE + 0.012; // the land underneath may add a little

  /**
   * Height profile of a road that keeps to level `lv` between its ends, or slopes evenly from one to
   * the other when lv is 0. A and B describe the ends: { z, flat, g, follow }: how high, for how far
   * from the node the road carries on at slope g (outwards), and, for a slip road, the height of the
   * road it runs beside. Returns { n(d), y(d), z(d), short }: height above the calm land, real height,
   * height above the ground, and how much longer the road would have to be to stay within GRADE.
   */
  function liftOf(pl, lv, A, B) {
    const p = {};
    const free = Math.max(20, pl.len - A.flat - B.flat);
    const from = A.follow ? A.follow(A.flat) : A.z + A.g * A.flat;
    const to = B.follow ? B.follow(B.flat) : B.z + B.g * B.flat;
    const yAt = (n, d) => {
      along(pl, d, p);
      return levelAt(levelOf(n), p.x, p.y);
    };
    let n; // height along the part between the two flats
    let short = 0;
    if (lv) {
      const top = riseOf(lv);
      /** Length of the ramp at one end that never gets too steep, counting the slope of the land. */
      const ramp = (z, g, at, dir) => {
        let L = runFor(top - z, g);
        if (!L || !land) return L;
        for (; L < 460 * Math.abs(lv); L += 12) {
          let last = null;
          let ok = true;
          for (let s = 0; ok && s <= L; s += 8) {
            const y = yAt(z + climb(s, L, top - z, g, 0), clamp(at + dir * s, 0, pl.len));
            if (last !== null && Math.abs(y - last) > 8 * STEEP) ok = false;
            last = y;
          }
          if (ok) break;
        }
        return L;
      };
      let la = ramp(from, A.g, A.flat, 1);
      let lb = ramp(to, B.g, pl.len - B.flat, -1);
      short = Math.max(0, la + lb - free);
      if (short) {
        la *= free / (la + lb);
        lb = free - la;
      }
      n = (s) => (s < la ? from + climb(s, la, top - from, A.g, 0) : free - s < lb ? to + climb(free - s, lb, top - to, B.g, 0) : top);
    } else {
      const rise = to - from;
      n = (s) => from + climb(s, free, rise, A.g, -B.g);
      if (Math.abs(rise) > 0.01) {
        short = Math.max(0, runFor(rise, A.g - B.g) - free);
        let worst = 0;
        let last = null;
        for (let s = 0; !short && s <= free; s += 8) {
          const y = yAt(n(s), A.flat + s);
          if (last !== null) worst = Math.max(worst, Math.abs(y - last) / 8);
          last = y;
        }
        if (worst > STEEP) short = 10 + free * (worst / STEEP - 1);
      }
    }
    const high = (d) => {
      const s = d - A.flat;
      if (s < 0) return A.follow ? A.follow(d) : A.z + A.g * d;
      if (d > pl.len - B.flat) return B.follow ? B.follow(pl.len - d) : B.z + B.g * (pl.len - d);
      return n(s);
    };
    // Drawing a road asks about the same few points over and over.
    const memo = [];
    let slot = 0;
    const at = (d) => {
      for (const m of memo) if (m.d === d) return m;
      const h = high(d);
      let y = yAt(h, d);
      const g = hillAt(p.x, p.y);
      // Meet a raised junction, which is level all over, at its own height.
      if (A.y != null) y = A.y + (y - A.y) * ss(A.flat, A.flat + 60, d);
      if (B.y != null) y = B.y + (y - B.y) * ss(B.flat, B.flat + 60, pl.len - d);
      const m = { d, n: h, y, z: y - g };
      memo[slot] = m;
      slot = (slot + 1) % 4;
      return m;
    };
    return { n: (d) => at(d).n, y: (d) => at(d).y, z: (d) => at(d).z, short };
  }
  const onLand = (pl) => {
    const p = {};
    return { n: () => 0, z: () => 0, short: 0, y: (d) => (along(pl, d, p), hillAt(p.x, p.y)) };
  };

  /** Which way, and how steeply, a road wants to leave node N along one of its arms. */
  function pullOf(plan, N, arm, look = true) {
    const S = plan.s[arm.key];
    const z = riseOf(N.lv);
    if (S.lv && Math.abs(riseOf(S.lv) - z) > 0.01) return Math.sign(riseOf(S.lv) - z) * GRADE;
    const far = arm.atA ? S.b : S.a;
    const rise = riseOf(nodeLevel(plan, far)) - z;
    const { len } = curveOf(plan, S);
    if (Math.abs(rise) < 0.01) return 0;
    let run = len;
    if (look) {
      // If it levels out at the far end, it has less than its whole length to climb in.
      const F = bareNode(plan, far);
      const back = F.arms.find((q) => q.key === arm.key && q.atA !== arm.atA);
      const on = through(F, back);
      if (!on || pullOf(plan, F, on, false) * rise <= 0) run = len - EASE / 2 - (F.type === 'cross' || F.type === 'round' ? back.trim + LANDING : 0);
    }
    return rise / Math.max(20, run);
  }
  /** The arm that carries on from another where a slope can run straight through the node. */
  function through(N, arm) {
    if (N.type !== 'joint' && N.type !== 'slip') return null;
    return N.arms.find((q) => q !== arm && !q.slip) || null;
  }
  /** What a road's height profile needs to know about the node at one end of it. */
  function endFor(plan, N, arm, depth) {
    const z = riseOf(N.lv);
    const end = { z, flat: 0, g: 0, y: null, follow: null };
    if (N.type === 'cross' || N.type === 'round') {
      end.flat = arm.trim + LANDING;
      if (N.lv) end.y = levelAt(N.lv, N.x, N.y);
    } else if (arm.slip && N.type === 'slip') {
      end.flat = arm.trim;
      const host = alongside(N, arm);
      const O = host && plan.s[host.key];
      if (O && depth < 5 && !grounded(plan, O)) {
        // Side by side with the road it joins, so at the same height as that.
        const H = lift(plan, O, depth + 1);
        const S = plan.s[arm.key];
        const pl = curveOf(plan, S);
        const opl = curveOf(plan, O);
        const p = {};
        end.follow = (d) => {
          along(pl, arm.atA ? d : pl.len - d, p);
          return H.n(nearest(opl, p.x, p.y).u);
        };
        end.g = clamp((end.follow(end.flat) - end.follow(end.flat - 6)) / 6, -GRADE, GRADE);
      }
    } else {
      const on = N.arms.some((q) => !grounded(plan, plan.s[q.key])) && through(N, arm);
      if (on) {
        const [g, h] = [pullOf(plan, N, arm), pullOf(plan, N, on)];
        if (g * h < 0) end.g = Math.sign(g) * Math.min(GRADE, (2 * Math.abs(g * h)) / (Math.abs(g) + Math.abs(h)));
      }
      if (N.type === 'joint' || (!N.lv && N.type !== 'slip')) end.flat = Math.min(arm.trim, curveOf(plan, plan.s[arm.key]).len / 4);
    }
    return end;
  }
  /** A junction of a plan, with just enough worked out to know its shape and size. */
  function bareNode(plan, id) {
    const P = plan.n[id];
    const N = { id, x: P.x, y: P.y, fix: P.fix || null, lv: nodeLevel(plan, id), arms: [] };
    for (const k in plan.s) {
      const S = plan.s[k];
      if (S.a !== id && S.b !== id) continue;
      for (const e of ['a', 'b']) if (S[e] === id) N.arms.push({ key: k, atA: e === 'a', half: halfOf(S), ang: 0, slip: S['s' + e] || null, hold: S['h' + e] || 0, road: { S } });
    }
    shapeNode(plan, N);
    return N;
  }
  TP.bareNode = bareNode;
  const lifts = new Map(); // by shape, because every edit works on a fresh copy of the plan
  /** Height profile of a road in a plan. */
  function lift(plan, S, depth = 0) {
    const pl = curveOf(plan, S);
    if (grounded(plan, S)) return onLand(pl);
    const ends = ['a', 'b'].map((e) => {
      const N = bareNode(plan, S[e]);
      return endFor(plan, N, N.arms.find((q) => plan.s[q.key] === S && q.atA === (e === 'a')), depth);
    });
    const sign = (E) => [E.z, E.flat, E.g, E.y, ...(E.follow ? [0, 0.3, 0.6, 1].map((t) => E.follow(E.flat * t)) : [])].map((v) => (v == null ? '' : v.toFixed(3)));
    const key = [curves.get(S).key, S.lv || 0, sign(ends[0]), sign(ends[1])].join();
    let H = lifts.get(key);
    if (!H) {
      if (lifts.size > 1500) lifts.clear();
      lifts.set(key, (H = liftOf(pl, S.lv || 0, ends[0], ends[1])));
      H.key = key;
    }
    return H;
  }
  TP.lift = lift;
  /** Level of a road at distance d along it. */
  const levelOn = (plan, S, d) => (grounded(plan, S) ? 0 : levelOf(lift(plan, S).n(d)));
  TP.levelOn = levelOn;
  /** Height of a road's surface at (x, y), beside distance d along it. Decks are level across; the ground isn't. */
  TP.surface = function (R, d, x, y) {
    if (R.flat) return hillAt(x, y);
    const h = R.y(d);
    const z = R.z(d);
    const m = ss(0, 5, Math.abs(z));
    return m < 1 ? h + (hillAt(x, y) - h + z) * (1 - m) : h;
  };
  /** Height of the surface at (x, y) inside junction N. */
  TP.floorOf = function (N, x, y) {
    if (!N.flow) return N.lv ? N.y0 : hillAt(x, y);
    let h = levelAt(N.lv, x, y);
    // Where a slope runs through, the junction tilts with it.
    for (const t of N.tilt || []) h += Math.max(0, (x - N.x) * t.c + (y - N.y) * t.s) * t.k;
    return h;
  };
  /** Height of the surface at (x, y), b along a move through a junction. */
  TP.passing = function (mv, b, x, y) {
    const N = mv.N;
    if (!N.flow || !N.tilt) return TP.floorOf(N, x, y);
    // Traffic runs straight through on the roads themselves.
    const [I, O] = [mv.inLink, mv.outLink];
    const [i, o] = [I.dir > 0 ? I.road.trimB : I.road.trimA, O.dir > 0 ? O.road.trimA : O.road.trimB];
    const u = (b / mv.len) * (i + o) - i; // how far past the node
    const R = u < 0 ? I.road : O.road;
    const d = Math.min(Math.abs(u), R.len);
    return TP.surface(R, (u < 0 ? I.dir > 0 : O.dir < 0) ? R.len - d : d, x, y);
  };
  const heightOf = (plan, S, d) => (grounded(plan, S) ? 0 : lift(plan, S).z(d));
  TP.heightOf = heightOf;

  /** Cut a road at distance u: returns the two halves' control points. */
  function splitCurve(plan, S, u) {
    const pl = curveOf(plan, S);
    const n = pl.pts.length - 1;
    let i = 0;
    while (i < n - 1 && pl.cum[i + 1] < u) i++;
    const t = (i + (u - pl.cum[i]) / (pl.cum[i + 1] - pl.cum[i] || 1)) / n;
    const mix = (p, q) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    const [p0, p3] = endsOf(plan, S);
    const a = mix(p0, S.c1);
    const b = mix(S.c1, S.c2);
    const c = mix(S.c2, p3);
    const d = mix(a, b);
    const e = mix(b, c);
    return { at: mix(d, e), first: [a, d], second: [e, c] };
  }
  /** Round a level that is as good as whole. */
  const tidy = (l) => (Math.abs(l - Math.round(l)) < 0.04 ? Math.round(l) : Math.round(l * 1000) / 1000);
  // While a plan is being edited, a road notes which stretches of the old roads it is made of:
  // bits = [{ id, d0, d1, s, flip }], stretch d0 to d1 of road id, starting s along this one.
  const bitsOf = (plan, k) => plan.s[k].bits || [{ id: k, d0: 0, d1: curveOf(plan, plan.s[k]).len, s: 0, flip: false }];
  function cutBits(bits, u, len) {
    const [one, two] = [[], []];
    for (const b of bits) {
      const e = b.s + b.d1 - b.d0;
      const at = (s) => (b.flip ? b.d1 - (s - b.s) : b.d0 + (s - b.s));
      const part = (s0, s1, off) => {
        const [p, q] = [at(s0), at(s1)];
        return { id: b.id, d0: Math.min(p, q), d1: Math.max(p, q), s: s0 - off, flip: b.flip };
      };
      if (b.s < u) one.push(part(b.s, Math.min(e, u), 0));
      if (e > u) two.push(part(Math.max(b.s, u), Math.min(e, Math.max(len, e)), u));
    }
    return [one, two];
  }
  const END = ['p', 't', 's', 'o', 'h']; // things a road holds once for each end, e.g. pa and pb
  /** Put a node in the middle of a road. Returns the node id; plan.s gets two roads for one. */
  function splitSeg(plan, id, u) {
    const S = plan.s[id];
    const len = curveOf(plan, S).len;
    const cut = splitCurve(plan, S, u);
    const node = 'n' + plan.next++;
    const one = 's' + plan.next++;
    const two = 's' + plan.next++;
    plan.n[node] = { x: cut.at.x, y: cut.at.y };
    const at = tidy(levelOn(plan, S, u));
    if (at) plan.n[node].lv = at;
    // Cut on its ramp, a bridge or tunnel leaves a plain slope on one side of the cut.
    const ramp = S.lv && Math.abs(at - S.lv) > 0.04 ? (lift(plan, S).n(Math.min(len, u + 5)) - lift(plan, S).n(u)) * S.lv > 0 : null;
    const base = { f: S.f, r: S.r };
    if (S.free) base.free = S.free;
    if (S.mw) base.mw = 1;
    const [b1, b2] = cutBits(bitsOf(plan, id), u, len);
    plan.s[one] = { a: S.a, b: node, c1: cut.first[0], c2: cut.first[1], lv: ramp === true ? 0 : S.lv || 0, ...base, bits: b1 };
    plan.s[two] = { a: node, b: S.b, c1: cut.second[0], c2: cut.second[1], lv: ramp === false ? 0 : S.lv || 0, ...base, bits: b2 };
    for (const k of END) {
      if (S[k + 'a']) plan.s[one][k + 'a'] = S[k + 'a'];
      if (S[k + 'b']) plan.s[two][k + 'b'] = S[k + 'b'];
    }
    delete plan.s[id];
    // Lights and signs name the arm they belong to.
    for (const [end, now] of [[S.a, one], [S.b, two]]) renameArm(plan.n[end], id, now);
    return node;
  }
  function renameArm(N, from, to) {
    const c = N.ctl;
    if (!c) return;
    if (c.signs && c.signs[from]) {
      c.signs[to] = c.signs[from];
      delete c.signs[from];
    }
    if (c.phases) for (const p of c.phases) p.moves = p.moves.map((m) => (m.startsWith(from + ':') ? to + m.slice(from.length) : m));
  }

  /**
   * What the pointer would connect to: { node } | { seg, u, x, y } | { x, y }, each with its level lv.
   * It looks for roads at level `lv` first. Then, going by `also`: 'ground' tries the ground, 'any'
   * tries everything from the top down, and 'none' stops there and gives a free point at that level.
   */
  TP.snap = function (plan, x, y, lv, reach = 16, also = 'ground') {
    let best = null;
    /** Take this one if it beats the best so far: right level, then higher up, then a node, then nearer. */
    const offer = (l, d, hit) => {
      const right = Math.abs(l - lv) < 0.35;
      if (!right && (also === 'none' || (also === 'ground' ? l !== 0 : l < 0 && lv >= 0))) return;
      const score = (right ? 0 : 1e6 - l * 1e5) + (hit.node ? 0 : 1e3) + d;
      if (!best || score < best.score) best = Object.assign(hit, { score, d, lv: l });
    };
    for (const id in plan.n) {
      const N = plan.n[id];
      if (N.fix === 'door' || N.fix === 'exit') continue;
      const d = Math.hypot(N.x - x, N.y - y);
      if (d <= reach + 4 && !(d > 3 && smooth(plan, id))) offer(nodeLevel(plan, id), d, { node: id, x: N.x, y: N.y });
    }
    for (const id in plan.s) {
      const S = plan.s[id];
      if (S.free === 'drive') continue;
      const pl = curveOf(plan, S);
      if (apart(pl, { pts: [{ x, y }] }, halfOf(S) + reach * 0.6)) continue;
      const hit = nearest(pl, x, y);
      if (hit.d > halfOf(S) + reach * 0.6) continue;
      const l = tidy(levelOn(plan, S, hit.u));
      const ends = [hit.u < MIN_GAP && S.a, pl.len - hit.u < MIN_GAP && S.b].filter(Boolean);
      if (ends.length && !(ends.every((n) => plain(plan, n)) && cutAt(copyPlan(plan), id, hit.u))) {
        const end = hit.u < pl.len / 2 ? S.a : S.b;
        if (plan.n[end].fix !== 'door' && plan.n[end].fix !== 'exit') offer(nodeLevel(plan, end), hit.d + reach + 4, { node: end, x: plan.n[end].x, y: plan.n[end].y });
        continue;
      }
      const p = along(pl, hit.u);
      offer(l, hit.d, { seg: id, u: hit.u, x: p.x, y: p.y, ang: p.ang });
    }
    return best || { x, y, lv: also === 'ground' ? 0 : lv };
  };
  /** Heading of a road as it leaves node id. */
  TP.leaving = function (plan, segId, id) {
    const S = plan.s[segId];
    const N = endsOf(plan, S)[S.a === id ? 0 : 1];
    const c = S.a === id ? S.c1 : S.c2;
    const far = S.a === id ? S.c2 : S.c1;
    const q = Math.hypot(c.x - N.x, c.y - N.y) > 1 ? c : far;
    return Math.atan2(q.y - N.y, q.x - N.x);
  };

  // ------------------------------------------------------------------ slip roads
  const slipAt = (S, n) => (S.a === n ? S.sa : S.sb) || null;
  const holdAt = (S, n) => (S.a === n ? S.ha : S.hb) || 0;
  TP.slipAt = slipAt;
  /** The road running straight through node n, leaving slip roads (and road `skip`) out of it. */
  function hostAt(plan, n, skip) {
    const at = TP.segsAt(plan, n).filter((k) => k !== skip && !slipAt(plan.s[k], n));
    if (at.length !== 2) return null;
    const [p, q] = at.map((k) => ({ S: plan.s[k], k, ang: TP.leaving(plan, k, n), in: (plan.s[k].a === n ? plan.s[k].r : plan.s[k].f) > 0, out: (plan.s[k].a === n ? plan.s[k].f : plan.s[k].r) > 0 }));
    if (Math.abs(wrap(p.ang - q.ang)) < Math.PI - 0.6) return null;
    const half = Math.max(halfOf(p.S), halfOf(q.S));
    const ways = [];
    for (const [x, y] of [[p, q], [q, p]]) if (x.in && y.out) ways.push({ x: x.k, y: y.k, h: y.ang + wrap(x.ang + Math.PI - y.ang) / 2 });
    return { half, ways, mw: p.S.mw && q.S.mw };
  }
  /** A two-way road that stops at node n: its end can split into a one-way road out and one in. */
  function stubAt(plan, n, skip) {
    const at = TP.segsAt(plan, n).filter((k) => k !== skip && !slipAt(plan.s[k], n));
    if (at.length !== 1 || plan.n[n].fix) return null;
    const S = plan.s[at[0]];
    if (!S.f || !S.r) return null;
    const [to, away] = S.b === n ? [S.f, S.r] : [S.r, S.f]; // lanes towards the end, and back from it
    return { h: wrap(TP.leaving(plan, at[0], n) + Math.PI), out: -halfOf(S) + (to * LW) / 2, in: halfOf(S) - (away * LW) / 2 };
  }
  /**
   * If a one-way road from or to snap P should be a slip road, how: { d, h, x, y } (which side of the
   * traffic, which way that heads, and where in the kerb lane the slip road starts). Q is its far end.
   * `loose` is for a road that may turn right round on its way there.
   */
  function slipFor(plan, P, Q, S, end, loose) {
    const out = end === 'a' ? S.f > 0 : S.r > 0; // traffic leaves P along the new road
    if (S.f > 0 === S.r > 0 || (!P.seg && !P.node)) return null;
    const stub = P.node && stubAt(plan, P.node, null);
    if (stub) {
      const taken = TP.segsAt(plan, P.node).some((k) => {
        const slip = slipAt(plan.s[k], P.node);
        return slip && slip.d === (out ? -1 : 1);
      });
      if (taken || (!loose && Math.abs(wrap(Math.atan2(Q.y - P.y, Q.x - P.x) - stub.h)) > 1.9)) return null;
      const o = out ? stub.out : stub.in;
      return { e: 1, d: out ? -1 : 1, h: stub.h, out: true, x: P.x - Math.sin(stub.h) * o, y: P.y + Math.cos(stub.h) * o };
    }
    let host;
    if (P.seg) {
      const H = plan.s[P.seg];
      if (!H) return null;
      host = { half: halfOf(H), mw: H.mw, ways: [] };
      if (H.f) host.ways.push({ h: P.ang });
      if (H.r) host.ways.push({ h: P.ang + Math.PI });
    } else host = hostAt(plan, P.node, null);
    if (!host || !host.ways.length) return null;
    const dx = Q.x - P.x;
    const dy = Q.y - P.y;
    const lat = (h) => -Math.sin(h) * dx + Math.cos(h) * dy;
    // Traffic keeps left, so on a two-way road you can only leave or join on the left.
    const way = host.ways.length > 1 ? host.ways.find((w) => lat(w.h) < 0) || host.ways[0] : host.ways[0];
    const d = host.ways.length > 1 || lat(way.h) < 0 ? -1 : 1;
    const bend = Math.abs(wrap(Math.atan2(dy, dx) - way.h - (out ? 0 : Math.PI)));
    if (!loose && bend > (!host.mw ? 0.55 : P.node ? 1.2 : 2)) return null; // an ordinary junction does better
    const o = d * (host.half - halfOf(S));
    return { d, h: way.h, out, x: P.x - Math.sin(way.h) * o, y: P.y + Math.cos(way.h) * o };
  }
  TP.slipFor = slipFor;
  /**
   * Put a slip road's end in the kerb lane of the road it joins, turning it with that road, and find
   * where it pulls clear. Clears the mark and returns false if there is nothing to run beside.
   */
  function seat(plan, k, end) {
    const S = plan.s[k];
    const slip = S['s' + end];
    if (!slip) return true;
    const n = S[end];
    const N = plan.n[n];
    const out = (end === 'a' ? S.f : S.r) > 0;
    const back = (end === 'a' ? S.r : S.f) > 0;
    const stub = slip.e && out !== back ? stubAt(plan, n, k) : null;
    const host = !slip.e && out !== back && hostAt(plan, n, k);
    const way = stub ? stub : host && host.ways.filter((w) => Math.abs(wrap(w.h - slip.h)) < 1).sort((p, q) => Math.abs(wrap(p.h - slip.h)) - Math.abs(wrap(q.h - slip.h)))[0];
    if (!way || (host && host.ways.length > 1 && slip.d > 0)) {
      delete S['s' + end];
      delete S['o' + end];
      delete S['h' + end];
      return false;
    }
    const lat = stub ? (out ? stub.out : stub.in) : slip.d * (host.half - halfOf(S));
    const now = { x: -Math.sin(way.h) * lat, y: Math.cos(way.h) * lat };
    const was = S['o' + end];
    const turn = wrap(way.h - slip.h);
    const c = S[end === 'a' ? 'c1' : 'c2'];
    if (was && (Math.abs(turn) > 1e-6 || Math.hypot(was.x - now.x, was.y - now.y) > 1e-6)) {
      const x = c.x - N.x - was.x;
      const y = c.y - N.y - was.y;
      c.x = N.x + now.x + x * Math.cos(turn) - y * Math.sin(turn);
      c.y = N.y + now.y + x * Math.sin(turn) + y * Math.cos(turn);
    }
    S['s' + end] = { d: slip.d, h: way.h };
    S['o' + end] = now;
    if (stub) {
      S['s' + end].e = 1;
      return true;
    }
    // Walk along it until the two roads no longer overlap.
    const pl = curveOf(plan, S);
    const H = plan.s[out ? way.y : way.x];
    const hpl = curveOf(plan, H);
    const need = halfOf(H) + halfOf(S) + 0.4;
    const most = Math.min(170, pl.len * 0.75);
    const p = {};
    let d = 6;
    for (; d < most; d += 3) {
      along(pl, end === 'a' ? d : pl.len - d, p);
      if (nearest(hpl, p.x, p.y).d >= need) break;
    }
    S['h' + end] = Math.round(d);
    return true;
  }
  /** Seat every slip road again after a change. Returns a reason if one has lost its road. */
  function settle(plan, id) {
    let lost = null;
    for (const k in plan.s) for (const e of ['a', 'b']) if (!seat(plan, k, e)) lost = k;
    return !lost ? null : lost === id ? 'A slip road has to run the same way as the traffic it joins' : 'That would cut off a slip road';
  }
  /** Is there enough road between one slip road and the next? */
  function crowded(plan, old) {
    const why = squeezed(plan, old);
    if (why) return why;
    for (const k in plan.s) {
      const S = plan.s[k];
      let need = 0;
      for (const n of [S.a, S.b]) {
        const mine = slipAt(S, n);
        if (mine) need += holdAt(S, n);
        else
          for (const o of TP.segsAt(plan, n)) {
            const O = plan.s[o];
            const slip = o !== k && slipAt(O, n);
            if (slip && Math.abs(wrap(TP.leaving(plan, o, n) - TP.leaving(plan, k, n))) < 1) need += holdAt(O, n);
          }
      }
      if (need && curveOf(plan, S).len < need + 14) return slipAt(S, S.a) || slipAt(S, S.b) ? 'Too short for a slip road: it needs room to pull clear' : 'Too close to another junction';
    }
    return null;
  }

  const QUEUE = 40; // clear road between two junctions: room for a few cars to wait. One-way needs less
  /** How much road is missing between the junctions at the ends of k (0 or less when it's fine). */
  function squeeze(plan, k) {
    const S = plan.s[k];
    if (S.free === 'drive' || slipAt(S, S.a) || slipAt(S, S.b)) return 0;
    let need = 0;
    let busy = 0;
    for (const e of ['a', 'b']) {
      const N = bareNode(plan, S[e]);
      if (N.type === 'cross' || N.type === 'round') {
        busy++;
        need += N.arms.find((q) => q.key === k && q.atA === (e === 'a')).trim;
      } else need += 6;
    }
    return busy ? need + (busy > 1 ? (S.f && S.r ? QUEUE : 24) : 8) - curveOf(plan, S).len : 0;
  }
  /** Junctions so close that they would lock each other up. Only what this change makes worse counts. */
  function squeezed(plan, old) {
    for (const k in plan.s) {
      const q = squeeze(plan, k);
      if (q > 0.5 && !(old && old.s[k] && squeeze(old, k) >= q - 0.5)) return 'Too close to the next junction';
    }
    return null;
  }

  /**
   * Natural control points for a road between two snaps: carry on smoothly from a loose end, run
   * alongside a motorway where a slip road joins it. S: { f, r } of the road. Notes A.slip and B.slip.
   */
  TP.autoCurve = function (plan, A, B, S = { f: 1, r: 1 }, straight = false) {
    A.slip = slipFor(plan, A, B, S, 'a');
    B.slip = slipFor(plan, B, A, S, 'b');
    const P = A.slip || A;
    const Q = B.slip || B;
    const d = Math.hypot(Q.x - P.x, Q.y - P.y) || 1;
    const dir = Math.atan2(Q.y - P.y, Q.x - P.x);
    const third = (k) => ({ x: P.x + (Q.x - P.x) * k, y: P.y + (Q.y - P.y) * k });
    if (straight) return [third(1 / 3), third(2 / 3)];
    const tangent = (E, toward) => {
      if (E.slip) return E.slip.out ? E.slip.h + E.slip.d * 0.13 : E.slip.h + Math.PI - E.slip.d * 0.13;
      if (E.node) {
        const at = TP.segsAt(plan, E.node);
        if (at.length === 1) {
          E.runs = true; // carries on from a loose end
          const out = TP.leaving(plan, at[0], E.node) + Math.PI;
          return Math.abs(wrap(out - toward)) < 1.9 ? out : null;
        }
        // At a junction: line up with the road opposite if it is nearly straight on.
        for (const s of at) {
          const out = TP.leaving(plan, s, E.node) + Math.PI;
          if (Math.abs(wrap(out - toward)) < 0.35) return out;
        }
      } else if (E.seg) {
        // Meet a road squarely.
        const side = wrap(toward - E.ang) > 0 ? 1 : -1;
        return E.ang + (side * Math.PI) / 2;
      }
      return null;
    };
    let ta = tangent(A, dir);
    let tb = tangent(B, dir + Math.PI);
    // Going from a set direction to open ground: follow part of a circle.
    const flows = (E) => E.slip || E.runs;
    if (ta != null && tb == null && flows(A)) tb = dir + Math.PI - wrap(ta - dir);
    else if (tb != null && ta == null && flows(B)) ta = dir - wrap(tb - dir - Math.PI);
    // The more a road has to turn, the longer its handles need to be to keep the bend even.
    const reach = (t, toward) => {
      const c = Math.cos(Math.min(1.9, Math.abs(wrap(t - toward))) / 2);
      return Math.min(0.85, 1 / (3 * c * c)) * d;
    };
    let c1 = ta != null ? { x: P.x + Math.cos(ta) * reach(ta, dir), y: P.y + Math.sin(ta) * reach(ta, dir) } : null;
    let c2 = tb != null ? { x: Q.x + Math.cos(tb) * reach(tb, dir + Math.PI), y: Q.y + Math.sin(tb) * reach(tb, dir + Math.PI) } : null;
    if (!c1 && !c2) {
      c1 = third(1 / 3);
      c2 = third(2 / 3);
    } else if (!c1) c1 = { x: P.x + (c2.x - P.x) * 0.5, y: P.y + (c2.y - P.y) * 0.5 };
    else if (!c2) c2 = { x: Q.x + (c1.x - Q.x) * 0.5, y: Q.y + (c1.y - Q.y) * 0.5 };
    // Where that would leave too close to a road already there, swing out to a legal angle.
    const swing = (E, c) => {
      if (!E.node || E.slip) return c;
      const at = TP.segsAt(plan, E.node).map((s) => TP.leaving(plan, s, E.node));
      const room = at.length === 1 ? 1.25 : SHARP + 0.05;
      const fits = (a) => at.every((o) => Math.abs(wrap(o - a)) >= room - 1e-6);
      const now = Math.atan2(c.y - E.y, c.x - E.x);
      if (fits(now)) return c;
      let best = null;
      for (const o of at) {
        for (const a of [o + room, o - room]) if (fits(a) && (best == null || Math.abs(wrap(a - now)) < Math.abs(wrap(best - now)))) best = a;
      }
      if (best == null) return c;
      const r = Math.max(Math.hypot(c.x - E.x, c.y - E.y), d * 0.4);
      return { x: E.x + Math.cos(best) * r, y: E.y + Math.sin(best) * r };
    };
    return [swing(A, c1), swing(B, c2)];
  };

  /** A copy to edit, without the notes the last edit left on where its roads came from. */
  function copyPlan(old) {
    const plan = JSON.parse(JSON.stringify(old));
    for (const k in plan.s) delete plan.s[k].bits;
    return plan;
  }
  TP.copyPlan = copyPlan;
  /** Where distance u of road `id` is now: { id, u, flip }, after the road was cut up or joined to others. */
  function pieceAt(plan, id, u) {
    if (plan.s[id] && !plan.s[id].bits) return { id, u, flip: false };
    for (const k in plan.s)
      for (const b of plan.s[k].bits || []) {
        if (b.id !== id || u < b.d0 - 0.01 || u > b.d1 + 0.01) continue;
        const all = plan.s[k].bits[plan.s[k].bits.length - 1];
        // A joined-up road can be a touch longer or shorter than its parts were.
        const at = (b.s + (b.flip ? b.d1 - u : u - b.d0)) * (curveOf(plan, plan.s[k]).len / (all.s + all.d1 - all.d0));
        return { id: k, u: at, flip: b.flip };
      }
    return null;
  }
  /** Follow a place on a road (distance d along it) through an edit: { seg, d } or null if it's gone. */
  TP.follow = function (from, to, seg, d) {
    if (to.s[seg] && !to.s[seg].bits) {
      const a = from.s[seg] ? curveOf(from, from.s[seg]).len : 0;
      const b = curveOf(to, to.s[seg]).len;
      return { seg, d: a ? (d * b) / a : d };
    }
    const p = pieceAt(to, seg, d);
    return p && { seg: p.id, d: p.u };
  };

  /**
   * Try to add a road. opts: { from, to (snaps), c1, c2, lv, f, r, mw, free }. env: { ground(x, y) }.
   * A snap that isn't on a road can have a height: { x, y, lv }. The lv of the road itself is for
   * bridges and tunnels, which climb to that level and come back down. Returns { plan, made: [ids], why } with why set (and no plan) when it can't be built, and
   * shape: { pl, z(d), half } for drawing it either way.
   * The old plan is never touched.
   */
  TP.addRoad = (old, opts, env) => TP.addChain(old, [opts], env);
  /**
   * Add one road drawn in several parts, end to end. Each part is as for addRoad, but `from` can be left
   * out (it starts where the last one ended) and the last `to` can be 'first' (it closes the loop).
   * Points between the parts get their height from the slope of the whole road.
   */
  TP.addChain = function (old, parts, env) {
    const plan = copyPlan(old);
    let shape = null;
    const fail = (why) => ({ why, shape });
    const lv = parts[0].lv || 0;
    const point = (P) => {
      if (P.node) return plan.n[P.node] ? P.node : null;
      // The other end may already have cut this road.
      if (P.seg) return cutAt(plan, P.seg, P.u);
      const id = 'n' + plan.next++;
      plan.n[id] = { x: P.x, y: P.y };
      if (P.lv) plan.n[id].lv = P.lv;
      return id;
    };
    const ids = [];
    const stops = []; // the nodes along the chain
    for (const o of parts) {
      const { from, to } = o;
      if (from && to !== 'first' && Math.hypot(from.x - to.x, from.y - to.y) < MIN_GAP && parts.length === 1) return fail('Too short');
      const a = from ? point(from) : stops[stops.length - 1];
      const b = to === 'first' ? stops[0] : point(to);
      if (!a || !b) return fail('Too close to another junction');
      if (a === b) return fail('Too short');
      if (!stops.length) stops.push(a);
      stops.push(b);
      const road = { a, b, c1: o.c1, c2: o.c2, lv, f: o.f, r: o.r };
      if (o.free) road.free = o.free;
      if (o.mw) road.mw = 1;
      const mark = ({ d, h, e }) => (e ? { d, h, e } : { d, h });
      if (from && from.slip) road.sa = mark(from.slip);
      if (to.slip) road.sb = mark(to.slip);
      const id = 's' + plan.next++;
      plan.s[id] = road;
      ids.push(id);
    }
    const lost = settle(plan);
    if (parts.length > 1 && !lost) spread(plan, ids, stops, lv);
    shape = shapeOf(plan, ids, !lost);
    if (lost) return fail(lost);
    const own = ids.length > 1 ? steepBy(plan, ids) : 0;
    for (const id of ids) {
      const why = shapeProblem(plan, id, env, own > 0);
      if (why) return fail(why);
    }
    if (own > 0) return fail(steepText(plan.s[ids[0]], own));

    // Every crossing with a road at the same height becomes a junction.
    const mine = new Set(ids);
    const isMine = (k) => mine.has(k) || (plan.s[k].bits || []).some((b) => mine.has(b.id));
    for (const id0 of ids) {
      const cuts = [];
      for (const k of Object.keys(plan.s).filter((q) => q === id0 || (plan.s[q].bits || []).some((b) => b.id === id0))) {
        const road = plan.s[k];
        const pl = curveOf(plan, road);
        const H = lift(plan, road);
        for (const q in plan.s) {
          if (q === k) continue;
          const S = plan.s[q];
          const opl = curveOf(plan, S);
          const met = crossings(pl, opl);
          if (!met.length) continue;
          const shared = [S.a, S.b].filter((n) => n === road.a || n === road.b);
          const O = lift(plan, S);
          for (const c of met) {
            if (shared.some((n) => Math.hypot(plan.n[n].x - c.x, plan.n[n].y - c.y) < 14)) continue;
            if (clears(H, c.u, O, c.v)) continue;
            if (Math.abs(H.n(c.u) - O.n(c.v)) > JOIN) return fail(NO_ROOM);
            if (S.free === 'drive') return fail("That crosses a building's drive");
            if (Math.abs(Math.sin(c.ang)) < 0.4) return fail('Crosses at too sharp an angle');
            cuts.push({ k, u: c.u, seg: q, v: c.v, x: c.x, y: c.y, flat: grounded(plan, road) || grounded(plan, S) });
          }
        }
      }
      // Cutting one road moves the others' distances, so go by the point where they cross.
      for (const c of cuts) {
        const find = (own) => {
          let best = null;
          for (const k in plan.s) {
            if (isMine(k) !== own) continue;
            const pl = curveOf(plan, plan.s[k]);
            if (apart(pl, { pts: [c] }, 3)) continue;
            const hit = nearest(pl, c.x, c.y);
            if (hit.d < 3 && (!best || hit.d < best.d)) best = { d: hit.d, k, u: hit.u };
          }
          return best;
        };
        const self = isMine(c.seg);
        const m = find(true);
        const mid = m && cutAt(plan, m.k, m.u, true);
        const o = mid && (self ? otherAt(plan, c, mid, isMine) : find(false));
        const at = o && cutAt(plan, o.k, o.u, true);
        if (!at) return fail('Too close to another junction');
        // Make one node of the two.
        for (const k in plan.s) {
          const S = plan.s[k];
          if (S.a === mid) S.a = at;
          if (S.b === mid) S.b = at;
        }
        delete plan.n[mid];
        if (c.flat) delete plan.n[at].lv; // a street crossing the foot of a ramp stays on the ground
      }
    }
    const made = Object.keys(plan.s).filter(isMine);
    for (const id of made) delete plan.s[id].bits;
    const tight = settle(plan) || crowded(plan, old) || tooSteep(plan, old, made);
    if (tight) return fail(tight);
    for (const id of made) {
      const bad = placeProblem(plan, id, made, env);
      if (bad) return fail(bad);
    }
    return { plan, made, shape, end: stops[stops.length - 1] };
  };
  /** A road crossing itself: the other strand at point c, now that this one has been cut at node `mid`. */
  function otherAt(plan, c, mid, isMine) {
    for (const k in plan.s) {
      const S = plan.s[k];
      if (S.a === mid || S.b === mid || !isMine(k)) continue;
      const hit = nearest(curveOf(plan, S), c.x, c.y);
      if (hit.d < 3) return { k, u: hit.u };
    }
    return null;
  }
  /** The whole chain as one line, for drawing: { pl, half, z(d) or null }. */
  function shapeOf(plan, ids, ok) {
    const all = ids.map((k) => plan.s[k]);
    const pls = all.map((S) => curveOf(plan, S));
    const half = halfOf(all[0]);
    const high = ok && all.some((S) => !grounded(plan, S));
    const Hs = high && all.map((S) => lift(plan, S));
    if (pls.length === 1) return { pl: pls[0], half, z: high ? Hs[0].z : null, y: high ? Hs[0].y : null };
    const pl = polyline(pls.flatMap((q, i) => (i ? q.pts.slice(1) : q.pts)));
    const of = (what) => (d) => {
      let i = 0;
      while (i < pls.length - 1 && d > pls[i].len) d -= pls[i++].len;
      return Hs[i][what](Math.min(d, pls[i].len));
    };
    return { pl, half, z: high ? of('z') : null, y: high ? of('y') : null };
  }
  /** Give the points between the parts of a new road their heights: one steady slope, or up to lv and back. */
  function spread(plan, ids, stops, lv) {
    if (stops[0] === stops[stops.length - 1]) return;
    const all = ids.map((k) => plan.s[k]);
    const lens = all.map((S) => curveOf(plan, S).len);
    const len = lens.reduce((p, q) => p + q, 0);
    const [z0, z1] = [stops[0], stops[stops.length - 1]].map((n) => riseOf(nodeLevel(plan, n)));
    if (!lv && Math.abs(z0) < 0.01 && Math.abs(z1) < 0.01) return;
    const set = (fn) => {
      let d = 0;
      for (let i = 1; i < stops.length - 1; i++) {
        d += lens[i - 1];
        const l = tidy(levelOf(fn(d)));
        if (l) plan.n[stops[i]].lv = l;
        else delete plan.n[stops[i]].lv;
      }
    };
    set((d) => z0 + ((z1 - z0) * d) / len);
    const end = (k, n) => {
      const N = bareNode(plan, n);
      return endFor(plan, N, N.arms.find((q) => q.key === k && (plan.s[k].a === n) === q.atA), 0);
    };
    const [A, B] = [end(ids[0], stops[0]), end(ids[ids.length - 1], stops[stops.length - 1])];
    const from = A.follow ? A.follow(A.flat) : z0 + A.g * A.flat;
    const to = B.follow ? B.follow(B.flat) : z1 + B.g * B.flat;
    const free = Math.max(20, len - A.flat - B.flat);
    if (!lv) set((d) => (d < A.flat ? z0 + A.g * d : d > len - B.flat ? z1 + B.g * (len - d) : from + climb(d - A.flat, free, to - from, A.g, -B.g)));
    else {
      const top = riseOf(lv);
      const ramp = (z, g, s) => z + climb(s, runFor(top - z, g) || 1, top - z, g, 0);
      set((d) => {
        const [p, q] = [ramp(from, A.g, d - A.flat), ramp(to, B.g, len - B.flat - d)];
        return lv > 0 ? Math.min(p, q) : Math.max(p, q);
      });
      // A part that is all ramp just slopes from end to end.
      all.forEach((S) => {
        const [p, q] = [nodeLevel(plan, S.a), nodeLevel(plan, S.b)];
        const [lo, hi] = [Math.min(Math.abs(p), Math.abs(q)), Math.max(Math.abs(p), Math.abs(q))];
        if (lo > 0.04 ? hi < Math.abs(lv) - 0.04 || lo === hi : hi > 0.04 && hi < Math.abs(lv) - 0.04) S.lv = 0;
      });
    }
  }
  /** How much longer a road drawn in several parts would have to be for its slopes, all told. */
  function steepBy(plan, ids) {
    const sum = ids.reduce((t, k) => t + (grounded(plan, plan.s[k]) ? 0 : lift(plan, plan.s[k]).short), 0);
    return sum > 1 ? sum : 0;
  }
  /**
   * Make a node at distance u of road `id` (as it was before this edit, or `now`). A plain bend that
   * would be too close by, with nothing joining it, moves along to here. Returns null if there's no room.
   */
  function cutAt(plan, id, u, now) {
    const at = now ? { id, u } : pieceAt(plan, id, u);
    if (!at) return null;
    const S = plan.s[at.id];
    const len = curveOf(plan, S).len;
    const near = [at.u < MIN_GAP - 0.5 && S.a, len - at.u < MIN_GAP - 0.5 && S.b];
    for (const [k, n] of near.entries()) if (n && (k ? len - at.u : at.u) < 1) return plain(plan, n) ? n : null;
    if (near.some((n) => n && !plain(plan, n))) return null;
    const node = splitSeg(plan, at.id, at.u);
    for (const n of near) {
      const f = n && fused(plan, n);
      if (n && !f) return null;
      if (f) fuse(plan, f);
    }
    return TP.segsAt(plan, node).every((k) => curveOf(plan, plan.s[k]).len > MIN_GAP - 1) ? node : null;
  }
  /** A node where one road simply carries on as another. */
  const plain = (plan, n) => !plan.n[n].fix && TP.segsAt(plan, n).length === 2;
  /** The same, with no corner to see: anything joining near here can join right where it meets the road. */
  function smooth(plan, n) {
    if (!plain(plan, n)) return false;
    const [p, q] = TP.segsAt(plan, n);
    return halfOf(plan.s[p]) === halfOf(plan.s[q]) && Math.abs(wrap(TP.leaving(plan, p, n) - TP.leaving(plan, q, n))) > Math.PI - 0.03;
  }
  Object.assign(TP, { crossings, apart });
  function crossings(p, q) {
    const out = [];
    if (apart(p, q, 0)) return out;
    for (let i = 0; i < p.pts.length - 1; i++) {
      const a = p.pts[i];
      const b = p.pts[i + 1];
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y);
      const y1 = Math.max(a.y, b.y);
      for (let j = 0; j < q.pts.length - 1; j++) {
        const c = q.pts[j];
        const d = q.pts[j + 1];
        if (Math.max(c.x, d.x) < x0 || Math.min(c.x, d.x) > x1 || Math.max(c.y, d.y) < y0 || Math.min(c.y, d.y) > y1) continue;
        const h = cross(a, b, c, d);
        if (!h) continue;
        const u = p.cum[i] + (p.cum[i + 1] - p.cum[i]) * h[0];
        if (out.some((o) => Math.abs(o.u - u) < 0.5)) continue; // right on a corner of the polyline
        out.push({ u, v: q.cum[j] + (q.cum[j + 1] - q.cum[j]) * h[1], x: a.x + (b.x - a.x) * h[0], y: a.y + (b.y - a.y) * h[0], ang: Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(d.y - c.y, d.x - c.x) });
      }
    }
    return out;
  }

  const NO_ROOM = 'Not enough height to cross here';
  const JOIN = 2.5; // roads this close in height where they cross make a junction
  const ROOF = 13.4; // how deep a road has to be to have ground, or a road, on top of it
  /** Does one road pass over the other here with enough height to spare? */
  function clears(H, u, O, v) {
    const [y, w] = [H.y(u), O.y(v)];
    if (Math.abs(y - w) < CLEAR) return false;
    // A road on the ground needs a tunnel with a roof under it, not an open cutting.
    const [top, low] = y > w ? [H.z(u), O.z(v)] : [O.z(v), H.z(u)];
    return low > -1 || low < -ROOF || top > 6 || top < -ROOF;
  }
  const SHARP = 0.8; // the sharpest corner between two roads at a junction, about 45 degrees
  const VERGE = 6; // the least grass between two roads side by side
  const BEND = { street: 12, fast: 34 }; // tightest curve allowed, past half the road's width
  const nameOf = (S) => (S.lv > 0 ? 'the bridge' : S.lv < 0 ? 'the tunnel' : 'it');
  const steepText = (S, short) => `Too steep. Make ${nameOf(S)} ${Math.ceil(short / 10) * 5} m longer`;
  /** Has a change left any ramp without the room to climb gently? */
  function tooSteep(plan, old, made) {
    for (const k in plan.s) {
      const S = plan.s[k];
      if (grounded(plan, S)) continue;
      const { short } = lift(plan, S);
      if (short <= 1) continue;
      const was = old && old.s[k];
      if (was && !grounded(old, was) && lift(old, was).short >= short - 1) continue;
      return made.includes(k) && made.length === 1 ? steepText(S, short) : 'Too steep here. The ramp needs more room beside the junction';
    }
    return null;
  }

  /** Problems with a road's own shape: too tight, too short for its ramps, off the map, in water. */
  function shapeProblem(plan, id, env, steep) {
    const S = plan.s[id];
    const pl = curveOf(plan, S);
    if (pl.len < MIN_GAP) return 'Too short';
    const H = lift(plan, S);
    if (H.short > 1 && !steep) return steepText(S, H.short);
    if (tightest(pl) < halfOf(S) + (S.mw ? BEND.fast : BEND.street)) return 'That bend is too tight';
    if (env && env.ground) {
      const p = {};
      let wet = 0;
      let run = 0;
      for (let d = 0; d <= pl.len; d += 6) {
        along(pl, d, p);
        const g = env.ground(p.x, p.y, halfOf(S));
        if (g === 'out' && !S.free) return 'Outside the city limits';
        if (g === 'water' && H.z(d) < -1 && H.z(d) > -ROOF) return 'A tunnel has to start on dry land';
        if (g === 'water' && Math.abs(H.z(d)) < 1) {
          run += 6;
          wet = Math.max(wet, run);
        } else run = 0;
      }
      if (wet > 190) return 'Too much water to cross in one go';
      for (const n of [S.a, S.b]) if (env.ground(plan.n[n].x, plan.n[n].y, 4) === 'water' && nodeLevel(plan, n) === 0) return "A road can't end in the water";
    }
    return null;
  }
  TP.shapeProblem = shapeProblem;

  const NO_SIDE = 'A motorway only takes slip roads. Use a bridge or tunnel to cross it';
  /** Does this junction put an ordinary side road or crossroads part way along a motorway? */
  function onMotorway(plan, n) {
    const at = TP.segsAt(plan, n).map((k) => plan.s[k]);
    if (at.length < 3 || at.some((S) => slipAt(S, n))) return false;
    const c = plan.n[n].ctl;
    return !(c && c.type === 'round') && at.filter((S) => S.mw && S.f && S.r).length > 1;
  }
  /** Problems with a road's surroundings: angles at its ends, other roads alongside, big buildings. */
  function placeProblem(plan, id, skip, env) {
    const S = plan.s[id];
    const pl = curveOf(plan, S);
    for (const n of [S.a, S.b]) {
      const at = TP.segsAt(plan, n);
      if (at.length > 5) return 'Five roads is the most one junction can take';
      if (onMotorway(plan, n)) return NO_SIDE;
      const mine = TP.leaving(plan, id, n);
      for (const o of at) {
        if (o === id || slipAt(plan.s[o], n) || slipAt(S, n)) continue;
        const gap = Math.abs(wrap(TP.leaving(plan, o, n) - mine));
        if (gap < (at.length === 2 ? 1.2 : SHARP)) return 'Too sharp an angle between roads';
      }
      if (plan.n[n].fix === 'exit' && at.length > 1) return "The road out of town can't branch at the map edge";
      const z = at.length > 2 ? TP.liftAt(nodeLevel(plan, n), plan.n[n].x, plan.n[n].y) : 0;
      if (z < -1 && z > -ROOF && !at.some((o) => slipAt(plan.s[o], n))) return "A junction can't be on the way into a tunnel. Go a full level down";
      const slip = slipAt(S, n);
      if (slip) {
        const out = slip.e || (S.a === n ? S.f : S.r) > 0;
        if (Math.abs(wrap(mine - slip.h - (out ? 0 : Math.PI))) > 0.7) return slip.e ? 'Start straight on from the end of the road' : 'A slip road has to join at a gentle angle';
      }
    }
    for (const n of [S.a, S.b]) {
      const c = plan.n[n].ctl;
      const bad = c && c.type === 'round' && ringProblem(plan, n);
      if (bad) return bad;
    }
    const p = {};
    const H = lift(plan, S);
    for (const k in plan.s) {
      if (k === id || skip.includes(k)) continue;
      const O = plan.s[k];
      const opl = curveOf(plan, O);
      const shared = [O.a, O.b].filter((n) => n === S.a || n === S.b);
      const slips = shared.filter((n) => slipAt(S, n) || slipAt(O, n));
      const need = halfOf(S) + halfOf(O) + (slips.length ? 0.4 : S.free === 'drive' || O.free === 'drive' ? 1.5 : VERGE);
      if (apart(pl, opl, need)) continue;
      // A second short road between the same two junctions leaves only a sliver of grass.
      if (shared.length === 2 && !slips.length && pl.len < 180 && (S.lv || 0) === (O.lv || 0) && nearest(opl, along(pl, pl.len / 2, p).x, p.y).d < need + 16) return 'There is already a road between these junctions';
      let OH = null;
      for (let d = 3; d < pl.len; d += 7) {
        along(pl, d, p);
        const free = shared.some((n) => Math.hypot(plan.n[n].x - p.x, plan.n[n].y - p.y) < need * 1.7 + 12);
        if (free) continue;
        const hit = nearest(opl, p.x, p.y);
        if (hit.d >= need) continue;
        // A slip road and the road it joins share the start of it.
        if (slips.some((n) => (slipAt(S, n) && (S.a === n ? d : pl.len - d) < holdAt(S, n) + 9) || (slipAt(O, n) && (O.a === n ? hit.u : opl.len - hit.u) < holdAt(O, n) + 9))) continue;
        if (!OH) OH = lift(plan, O);
        // One well above the other needs only room for its walls, not grass between them.
        if (hit.d >= halfOf(S) + halfOf(O) + 3 && Math.abs(H.y(d) - OH.y(hit.u)) > 4) continue;
        if (!clears(H, d, OH, hit.u)) return Math.abs(H.n(d) - OH.n(hit.u)) > JOIN ? NO_ROOM : 'Too close to another road';
      }
    }
    if (env && env.blocked) {
      for (let d = 0; d <= pl.len; d += 6) {
        along(pl, d, p);
        if (H.z(d) > -13) {
          const b = env.blocked(p.x, p.y, halfOf(S) + (S.free ? -2 : 2), S);
          if (b) return b;
        }
      }
    }
    return null;
  }

  /** Bend a road by moving its control points. Same return as addRoad. */
  TP.bendRoad = function (old, id, c1, c2, env) {
    const plan = copyPlan(old);
    const S = plan.s[id];
    S.c1 = { x: c1.x, y: c1.y };
    S.c2 = { x: c2.x, y: c2.y };
    const lost = settle(plan);
    const pl = curveOf(plan, S);
    const shape = { pl, half: halfOf(S), z: !lost && !grounded(plan, S) ? lift(plan, S).z : null };
    const why = lost || crowded(plan, old) || tooSteep(plan, old, [id]) || shapeProblem(plan, id, env) || crossProblem(plan, id) || placeProblem(plan, id, [], env);
    return why ? { why, shape } : { plan, made: [id], len: pl.len, shape };
  };
  /** A changed road may pass over or under others, but not make new junctions. */
  function crossProblem(plan, id) {
    const S = plan.s[id];
    const pl = curveOf(plan, S);
    const H = lift(plan, S);
    for (const k in plan.s) {
      if (k === id) continue;
      const O = plan.s[k];
      const shared = [O.a, O.b].filter((n) => n === S.a || n === S.b);
      for (const c of crossings(pl, curveOf(plan, O))) {
        if (shared.some((n) => Math.hypot(plan.n[n].x - c.x, plan.n[n].y - c.y) < 14)) continue;
        if (!clears(H, c.u, lift(plan, O), c.v)) return 'That would run into another road';
      }
    }
    return null;
  }
  /** Change lanes, one-way or turn lanes. patch is merged into the road. */
  TP.changeRoad = function (old, id, patch, env) {
    const plan = copyPlan(old);
    const S = Object.assign(plan.s[id], patch);
    for (const k in S) if (S[k] == null) delete S[k];
    if (S.ta && S.ta.length !== S.r + (S.pa ? 1 : 0)) delete S.ta;
    if (S.tb && S.tb.length !== S.f + (S.pb ? 1 : 0)) delete S.tb;
    const why = settle(plan, id) || crowded(plan, old) || tooSteep(plan, old, [id]) || shapeProblem(plan, id, env) || placeProblem(plan, id, [], env);
    return why ? { why } : { plan, made: [id] };
  };
  /**
   * Raise or lower points already built: to = { nodeId: level }. The roads there slope to meet them.
   * Same return as addRoad.
   */
  TP.setHeight = function (old, to, env) {
    const plan = copyPlan(old);
    const moved = new Set();
    for (const n in to) {
      const N = plan.n[n];
      if (N.fix) return { why: 'That end stays on the ground' };
      const l = clamp(tidy(to[n]), LEVELS.min, LEVELS.max);
      if (l) N.lv = l;
      else delete N.lv;
      for (const k of TP.segsAt(plan, n)) moved.add(k);
    }
    // A bridge between two points that are now as high as it is has become a plain level road.
    for (const k of moved) {
      const S = plan.s[k];
      if (S.free && !grounded(plan, S)) return { why: S.free === 'drive' ? 'A drive has to stay on the ground' : "That's the county's road" };
      if (S.lv && nodeLevel(plan, S.a) === S.lv && nodeLevel(plan, S.b) === S.lv) S.lv = 0;
    }
    const made = [...moved];
    for (const k of made) {
      const S = plan.s[k];
      const { short } = lift(plan, S);
      if (short > 1) return { why: made.length === 1 ? steepText(S, short) : 'Too steep. The roads here are too short to slope that much' };
    }
    const why = tooSteep(plan, old, []);
    if (why) return { why };
    for (const k of made) {
      const bad = shapeProblem(plan, k, env) || crossProblem(plan, k) || placeProblem(plan, k, [], env);
      if (bad) return { why: bad };
    }
    for (const n in to) {
      const c = plan.n[n].ctl;
      const bad = c && c.type === 'round' && ringProblem(plan, n);
      if (bad) return { why: bad };
    }
    return { plan, made };
  };
  TP.removeRoad = function (old, id) {
    if (old.s[id].free) return { why: old.s[id].free === 'drive' ? 'That drive comes with the building' : "That's the county's road" };
    const plan = copyPlan(old);
    const S = plan.s[id];
    delete plan.s[id];
    for (const n of [S.a, S.b]) {
      const N = plan.n[n];
      const at = TP.segsAt(plan, n);
      if (!at.length && !N.fix) delete plan.n[n];
      else if (at.length < 3 && N.ctl) delete N.ctl;
      else if (N.ctl && N.ctl.phases) for (const p of N.ctl.phases) p.moves = p.moves.filter((m) => !m.startsWith(id + ':'));
      // The arrows painted for the old layout may no longer lead anywhere.
      for (const k of at) {
        const O = plan.s[k];
        if (O.a === n) delete O.ta;
        if (O.b === n) delete O.tb;
      }
      // A node left in the middle of one plain road: join the halves up again.
      const f = at.length === 2 && fused(plan, n);
      if (f) fuse(plan, f);
    }
    settle(plan);
    return { plan, made: [] };
  };
  /**
   * The one road that two roads meeting at node n would make, if nothing else joins there and they run
   * smoothly on from one to the other: { id, S, ids, ... }, or null. Changes nothing.
   */
  function fused(plan, n) {
    const at = TP.segsAt(plan, n);
    if (at.length !== 2 || plan.n[n].fix) return null;
    let [p, q] = at;
    if (plan.s[p].b !== n && plan.s[q].b === n) [p, q] = [q, p];
    let [A, B] = [plan.s[p], plan.s[q]];
    if (A.free !== B.free || A.mw !== B.mw || slipAt(A, n) || slipAt(B, n)) return null;
    const flip = (S) => {
      const F = { ...S, a: S.b, b: S.a, c1: S.c2, c2: S.c1, f: S.r, r: S.f };
      for (const k of END) {
        delete F[k + 'a'];
        delete F[k + 'b'];
        if (S[k + 'b'] !== undefined) F[k + 'a'] = S[k + 'b'];
        if (S[k + 'a'] !== undefined) F[k + 'b'] = S[k + 'a'];
      }
      return F;
    };
    const [flipA, flipB] = [A.b !== n, B.a !== n];
    if (flipA) A = flip(A);
    if (flipB) B = flip(B);
    if (A.f !== B.f || A.r !== B.r || A.a === B.b) return null;
    const N = plan.n[n];
    const u = Math.hypot(N.x - A.c2.x, N.y - A.c2.y);
    const v = Math.hypot(B.c1.x - N.x, B.c1.y - N.y);
    if (u < 0.5 || v < 0.5) return null;
    if (Math.abs(wrap(Math.atan2(N.y - A.c2.y, N.x - A.c2.x) - Math.atan2(B.c1.y - N.y, B.c1.x - N.x))) > 0.03) return null;
    const pa = endsOf(plan, A)[0];
    const pb = endsOf(plan, B)[1];
    const [pla, plb] = [curveOf(plan, A), curveOf(plan, B)];
    const [la, lb] = [pla.len, plb.len];
    // Two halves of one curve fit back together exactly.
    const t = u / (u + v);
    let c1 = { x: pa.x + (A.c1.x - pa.x) / t, y: pa.y + (A.c1.y - pa.y) / t };
    let c2 = { x: pb.x + (B.c2.x - pb.x) / (1 - t), y: pb.y + (B.c2.y - pb.y) / (1 - t) };
    const marks = [0.25, 0.5, 0.75].flatMap((k) => [along(pla, la * k), along(plb, lb * k)]).concat(N);
    const miss = (g, h) => {
      const pl = polyline(bezierPts(pa, g, h, pb, 40));
      return Math.max(...marks.map((m) => nearest(pl, m.x, m.y).d));
    };
    let off = miss(c1, c2);
    if (off > 1) {
      // Otherwise find the curve that comes closest, starting from an arc of a circle.
      const [h0, h1] = [Math.atan2(A.c1.y - pa.y, A.c1.x - pa.x), Math.atan2(pb.y - B.c2.y, pb.x - B.c2.x)];
      let turn = 0;
      for (const pl of [pla, plb]) for (let i = 1; i < pl.pts.length - 1; i++) turn += wrap(Math.atan2(pl.pts[i + 1].y - pl.pts[i].y, pl.pts[i + 1].x - pl.pts[i].x) - Math.atan2(pl.pts[i].y - pl.pts[i - 1].y, pl.pts[i].x - pl.pts[i - 1].x));
      if (Math.abs(turn) > 3) return null;
      const arm = Math.abs(turn) < 0.02 ? (la + lb) / 3 : ((4 / 3) * Math.tan(Math.abs(turn) / 4) * (la + lb)) / Math.abs(turn);
      const make = (g, h) => [{ x: pa.x + Math.cos(h0) * g, y: pa.y + Math.sin(h0) * g }, { x: pb.x - Math.cos(h1) * h, y: pb.y - Math.sin(h1) * h }];
      let best = [arm, arm];
      off = miss(...make(...best));
      for (let step = arm * 0.25; step > arm * 0.01 && off > 0.4; step /= 2)
        for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) {
          const now = [best[0] + i * step, best[1] + j * step];
          const d = now[0] > 2 && now[1] > 2 ? miss(...make(...now)) : Infinity;
          if (d < off) [best, off] = [now, d];
        }
      if (off > 1.2) return null;
      [c1, c2] = make(...best);
    }
    const S = { a: A.a, b: B.b, c1, c2, lv: 0, f: A.f, r: A.r };
    if (A.free) S.free = A.free;
    if (A.mw) S.mw = 1;
    for (const k of END) {
      if (A[k + 'a']) S[k + 'a'] = A[k + 'a'];
      if (B[k + 'b']) S[k + 'b'] = B[k + 'b'];
    }
    if (!grounded(plan, A) || !grounded(plan, B)) {
      // It has to have the same heights too.
      const [ha, hb] = [lift(plan, plan.s[p]), lift(plan, plan.s[q])];
      const heights = [0.2, 0.5, 0.8, 1].flatMap((k) => [[la * k, ha.n(flipA ? la * (1 - k) : la * k)], [la + lb * (1 - k), hb.n(flipB ? lb * k : lb * (1 - k))]]);
      const near = { n: plan.n, s: { ...plan.s, fused: S } };
      delete near.s[p];
      delete near.s[q];
      const fits = [A.lv || 0, B.lv || 0, 0, tidy(nodeLevel(plan, n))].some((l) => {
        S.lv = l;
        const H = lift(near, S);
        return H.short <= 1 && heights.every(([d, z]) => Math.abs(H.n(d) - z) < 2.5);
      });
      if (!fits) return null;
    }
    const turned = (bits, len, off0) => bits.map((b) => ({ ...b, s: off0 + len - b.s - (b.d1 - b.d0), flip: !b.flip })).reverse();
    const kept = (bits, off0) => bits.map((b) => ({ ...b, s: off0 + b.s }));
    S.bits = [...(flipA ? turned(bitsOf(plan, p), la, 0) : kept(bitsOf(plan, p), 0)), ...(flipB ? turned(bitsOf(plan, q), lb, la) : kept(bitsOf(plan, q), la))];
    return { n, p, q, S };
  }
  function fuse(plan, { n, p, q, S }) {
    const id = 's' + plan.next++;
    delete plan.s[p];
    delete plan.s[q];
    delete plan.n[n];
    plan.s[id] = S;
    renameArm(plan.n[S.a], p, id);
    renameArm(plan.n[S.b], q, id);
    return id;
  }

  /** Size of the roundabout a junction has, or would have. */
  TP.ringOf = (plan, id) => RB[TP.segsAt(plan, id).some((k) => Math.max(plan.s[k].f, plan.s[k].r) > 1) ? 2 : 1];
  /** Why a junction can't be a roundabout: it needs flat land, straight ways in, and space between them. */
  function ringProblem(plan, id) {
    const N = bareNode(plan, id);
    const { outer, trim } = TP.ringOf(plan, id);
    const wide = (a) => Math.asin(Math.min(1, (a.half + 1) / outer));
    for (let i = 0; i < N.arms.length; i++) {
      const a = N.arms[i];
      const b = N.arms[(i + 1) % N.arms.length];
      if (wrapPos(b.ang - a.ang) < wide(a) + wide(b) + 0.12) return 'These roads are too close together for a roundabout';
      const S = plan.s[a.key];
      const pl = curveOf(plan, S);
      if (pl.len < trim + 8) return 'Not enough room for a roundabout here';
      const p = along(pl, a.atA ? trim : pl.len - trim);
      if (Math.abs(wrap(Math.atan2(p.y - N.y, p.x - N.x) - a.ang)) > 0.22 || Math.abs(wrap(p.ang + (a.atA ? 0 : Math.PI) - a.ang)) > 0.5) return 'Roads have to run straight into a roundabout';
    }
    if (!N.lv) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 12; i++) {
        const h = hillAt(N.x + Math.cos(i * 0.5236) * outer, N.y + Math.sin(i * 0.5236) * outer);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo > outer * 2 * 0.065) return 'The ground is too steep here for a roundabout';
    }
    for (const k in plan.s) {
      const S = plan.s[k];
      if (S.a === id || S.b === id) continue;
      const pl = curveOf(plan, S);
      if (apart(pl, { pts: [N] }, outer + halfOf(S) + 2)) continue;
      const hit = nearest(pl, N.x, N.y);
      if (hit.d < outer + halfOf(S) + 2 && Math.abs(lift(plan, S).y(hit.u) - levelAt(N.lv, N.x, N.y)) < (N.lv ? CLEAR : ROOF)) return 'Another road is too close for a roundabout';
    }
    return null;
  }
  /** Set how a junction is run: 'none' (give way), 'stop', 'lights' or 'round'. Same return as addRoad. */
  TP.setControl = function (old, id, type, env) {
    const plan = copyPlan(old);
    const N = plan.n[id];
    if (TP.segsAt(plan, id).length < 3) return { why: 'That needs a junction of three roads or more' };
    if (TP.segsAt(plan, id).some((k) => slipAt(plan.s[k], id))) return { why: 'Traffic runs straight through here' };
    if (type === 'round') {
      const { outer } = TP.ringOf(plan, id);
      plan.n[id].ctl = { type };
      if (squeezed(plan, old)) return { why: 'Too close to the next junction for a roundabout' };
      const bad = ringProblem(plan, id) || tooSteep(plan, old, []);
      if (bad) return { why: bad };
      if (env) {
        for (let i = 0; i < 16; i++) {
          const x = N.x + Math.cos(i * 0.3927) * outer;
          const y = N.y + Math.sin(i * 0.3927) * outer;
          if (env.ground(x, y, 2) === 'out') return { why: 'Not enough room for a roundabout here' };
          const b = env.blocked(x, y, 0);
          if (b) return { why: b };
        }
      }
    }
    const was = N.ctl && old.n[id].ctl && old.n[id].ctl.type;
    if (type === 'none') delete N.ctl;
    else N.ctl = { type };
    if (was === 'round' && onMotorway(plan, id)) return { why: 'A motorway needs the roundabout here' };
    return { plan, made: [] };
  };

  // ------------------------------------------------------------------ money: what a plan is worth
  const PRICE = { lane: 10, water: 3, hill: 1.8, above: 2, below: 2.6, fast: 1.2, lights: 1200, round: 2400, pocket: 600 };
  TP.PRICE = PRICE;
  /** Price of one road. env.ground says 'water' / 'hill' / anything else. */
  TP.roadCost = function (plan, S, env) {
    if (S.free) {
      // The county pays for its own two lanes; extra ones are yours.
      if (S.free === 'drive' || (lanesOf(S) <= 2 && !S.mw)) return 0;
      const mine = Object.assign({}, S, { free: null });
      return TP.roadCost(plan, mine, env) - TP.roadCost(plan, Object.assign(mine, { f: 1, r: 1, pa: 0, pb: 0, mw: 0 }), env);
    }
    const pl = curveOf(plan, S);
    const p = {};
    let sum = 0;
    const n = Math.max(1, Math.round(pl.len / 10));
    const H = grounded(plan, S) ? null : lift(plan, S);
    for (let i = 0; i < n; i++) {
      const d = (pl.len * (i + 0.5)) / n;
      const z = H ? H.z(d) : 0;
      let k = 1;
      // Going higher, or deeper, costs more again.
      if (z > 1) k = PRICE.above + Math.max(0, z / RISE.up - 1) * 0.5;
      else if (z < -1) k = PRICE.below + Math.max(0, -z / RISE.down - 1) * 0.5;
      else if (env && env.ground) {
        along(pl, d, p);
        const g = env.ground(p.x, p.y, 2);
        k = g === 'water' ? PRICE.water : g === 'hill' ? PRICE.hill : 1;
      }
      sum += k;
    }
    const lanes = (0.6 + 0.7 * lanesOf(S)) * (S.mw ? PRICE.fast : 1); // a second lane costs less than a second road
    return Math.round((sum / n) * pl.len * lanes * PRICE.lane * 0.1) * 10 + (S.pa ? PRICE.pocket : 0) + (S.pb ? PRICE.pocket : 0);
  };
  TP.planCost = function (plan, env) {
    let c = 0;
    for (const k in plan.s) c += TP.roadCost(plan, plan.s[k], env);
    for (const k in plan.n) {
      const t = plan.n[k].ctl;
      if (t) c += t.type === 'lights' ? PRICE.lights : t.type === 'round' ? PRICE.round : 0;
    }
    return c;
  };

  // ------------------------------------------------------------------ lane network
  const RB = { 1: { ring: 25, trim: 41, outer: 33, island: 18 }, 2: { ring: 27, trim: 49, outer: 41, island: 20 } };
  TP.RB = RB;
  const RB_IN = 0.45; // angle from an arm to where its traffic joins or leaves the ring
  const signOfDir = (dir) => (dir > 0 ? '+' : '-');

  function buildNetwork(plan) {
    const links = [];
    const byKey = new Map();
    const roads = new Map();
    const nodes = new Map();
    for (const id in plan.n) {
      const N = plan.n[id];
      nodes.set(id, { id, x: N.x, y: N.y, fix: N.fix || null, site: N.site, arms: [], box: [], reserved: new Set(), moves: [], ctl: null, R: 0, ph: 0, nx: 0, lt: 0, yellow: false, lv: nodeLevel(plan, id), z: 0 });
    }
    for (const id in plan.s) {
      const S = plan.s[id];
      const pl = curveOf(plan, S);
      const A = nodes.get(S.a);
      const B = nodes.get(S.b);
      const minR = tightest(pl);
      const wide = Math.max(S.f, S.r);
      const speed = Math.min(S.free === 'drive' ? 16 : S.mw ? FAST : wide >= 3 ? 36 : wide === 2 ? 33 : 28, Math.sqrt(24 * minR));
      const road = { id, S, pl, len: pl.len, half: halfOf(S), la: A.lv, lb: B.lv, lv: S.lv || 0, flat: grounded(plan, S), speed, trimA: 0, trimB: 0, fwd: null, back: null, drive: S.free === 'drive' };
      roads.set(id, road);
      A.arms.push({ key: id, road, node: A, atA: true, half: road.half, ang: 0, inLink: null, outLink: null, slip: S.sa || null, hold: S.ha || 0 });
      B.arms.push({ key: id, road, node: B, atA: false, half: road.half, ang: 0, inLink: null, outLink: null, slip: S.sb || null, hold: S.hb || 0 });
    }
    for (const N of nodes.values()) {
      shapeNode(plan, N);
      N.arms.forEach((a, i) => (a.idx = i));
      N.flow = N.type === 'slip' || N.type === 'split' || N.type === 'joint'; // traffic runs through without stopping
      N.y0 = levelAt(N.lv, N.x, N.y);
      N.z = N.y0 - hillAt(N.x, N.y);
    }
    for (const road of roads.values()) {
      const S = road.S;
      const A = nodes.get(S.a);
      const B = nodes.get(S.b);
      const a = A.arms.find((q) => q.key === road.id);
      const b = B.arms.find((q) => q.key === road.id);
      road.trimA = a.trim;
      road.trimB = b.trim;
      Object.assign(road, lift(plan, S));
      if (road.len - road.trimA - road.trimB < 8) {
        const k = Math.max(0, (road.len - 8) / (road.trimA + road.trimB || 1));
        road.trimA *= k;
        road.trimB *= k;
      }
      for (const dir of [1, -1]) {
        const n = dir > 0 ? S.f : S.r;
        if (!n) continue;
        const from = dir > 0 ? A : B;
        const to = dir > 0 ? B : A;
        const L = Math.max(4, road.len - road.trimA - road.trimB);
        const pocket = (dir > 0 ? S.pb : S.pa) && to.arms.length > 2 && to.type === 'cross' ? Math.min(POCKET, L * 0.6) : 0;
        const link = { id: links.length, key: road.id + signOfDir(dir), road, dir, from, to, n, pocket, L, speed: road.speed, base: -road.half + n * LW - LW / 2, vehicles: [], next: [], arrows: null };
        links.push(link);
        byKey.set(link.key, link);
        if (dir > 0) road.fwd = link;
        else road.back = link;
        const ia = dir > 0 ? b : a;
        const oa = dir > 0 ? a : b;
        ia.inLink = link;
        oa.outLink = link;
      }
    }
    for (const N of nodes.values()) {
      if (!N.flow) continue;
      const tilt = N.arms.filter((a) => !a.slip && !a.road.flat).map((a) => ({ c: Math.cos(a.ang), s: Math.sin(a.ang), k: (a.road.n(a.atA ? 3 : a.road.len - 3) - riseOf(N.lv)) / 3 }));
      if (tilt.some((t) => Math.abs(t.k) > 0.002)) N.tilt = tilt;
    }
    const net = { nodes, roads, links, byKey };
    for (const N of nodes.values()) {
      N.ctl = TP.control(plan, N);
      buildMoves(N);
    }
    return net;
  }
  TP.buildNetwork = buildNetwork;

  /** The arm a slip road runs beside. */
  function alongside(N, a) {
    let best = null;
    for (const b of N.arms) {
      const d = Math.abs(wrap(b.ang - a.ang));
      if (!b.slip && (!best || d < best.d)) best = { d, b };
    }
    return best && best.b;
  }
  /** How far back from the node each road stops. */
  /** What kind of junction N is, its arms in order round it, and how far back each one stops. */
  function shapeNode(plan, N) {
    for (const a of N.arms) a.ang = TP.leaving(plan, a.key, N.id);
    N.arms.sort((p, q) => p.ang - q.ang);
    const ctl = plan.n[N.id] && plan.n[N.id].ctl;
    N.ringLanes = N.arms.some((a) => Math.max(a.road.S.f, a.road.S.r) > 1) ? 2 : 1;
    N.type = N.arms.length <= 1 ? (N.fix === 'exit' ? 'exit' : N.fix === 'door' ? 'door' : 'end') : N.arms.some((a) => a.slip && a.slip.e) ? 'split' : N.arms.length === 2 ? 'joint' : N.arms.some((a) => a.slip) ? 'slip' : ctl && ctl.type === 'round' ? 'round' : 'cross';
    if (N.arms.length) sizeNode(N);
  }
  function sizeNode(N) {
    const arms = N.arms;
    if (N.type === 'end') arms[0].trim = 11;
    else if (N.type === 'exit' || N.type === 'door') arms[0].trim = 0;
    else if (N.type === 'round') for (const a of arms) a.trim = RB[N.ringLanes].trim;
    else if (N.type === 'split') for (const a of arms) a.trim = 5;
    else if (N.type === 'slip') {
      for (const a of arms) a.trim = 4;
      for (const a of arms) {
        if (!a.slip) continue;
        a.trim = Math.max(8, a.hold);
        const side = alongside(N, a);
        if (side) side.trim = Math.max(side.trim, a.trim);
      }
    } else if (N.type === 'joint') {
      const bend = Math.PI - Math.abs(wrap(arms[0].ang - arms[1].ang));
      const h = Math.max(arms[0].half, arms[1].half);
      const t = clamp(2.5 + Math.tan(Math.min(bend, 2.2) / 2) * (h + 6), 2.5, 34) + (arms[0].half !== arms[1].half ? 8 : 0);
      for (const a of arms) a.trim = t;
    } else {
      for (const a of arms) a.trim = 11;
      for (let i = 0; i < arms.length; i++) {
        const a = arms[i];
        const b = arms[(i + 1) % arms.length];
        const th = wrapPos(b.ang - a.ang);
        if (th < 2.9) {
          const s = Math.sin(th);
          const c = Math.cos(th);
          a.trim = Math.max(a.trim, (b.half + a.half * c) / s + 5);
          b.trim = Math.max(b.trim, (a.half + b.half * c) / s + 5);
        }
      }
      for (const a of arms) a.trim = Math.min(a.trim, 46);
    }
    N.R = Math.max(...arms.map((a) => a.trim), 0);
  }

  /** Sideways position of lane k (0 is next to the centre line), right of the road's own centre line. */
  const laneLat = (link, k) => link.base - k * LW;
  /** Position on a link: s from its start, lat to the right of the road's centre line. */
  function linkPos(link, s, lat, out) {
    const r = link.road;
    out = out || {};
    if (link.dir > 0) along(r.pl, r.trimA + s, out);
    else {
      along(r.pl, r.len - r.trimB - s, out);
      out.ang += Math.PI;
    }
    out.x += -Math.sin(out.ang) * lat;
    out.y += Math.cos(out.ang) * lat;
    return out;
  }
  /** Distance along the road (from its a end) of a point on a link. */
  const roadD = (link, s) => (link.dir > 0 ? link.road.trimA + s : link.road.len - link.road.trimB - s);
  Object.assign(TP, { laneLat, linkPos, roadD });

  // ------------------------------------------------------------------ who may do what at a junction
  /** The two arms that make the straightest, most important through route. */
  function mainPair(N) {
    let best = null;
    const rank = (a) => (a.road.drive ? -3 : Math.max(a.road.S.f, a.road.S.r));
    for (let i = 0; i < N.arms.length; i++) {
      for (let j = i + 1; j < N.arms.length; j++) {
        const a = N.arms[i];
        const b = N.arms[j];
        const score = Math.abs(wrap(a.ang - b.ang)) + 0.6 * (rank(a) + rank(b));
        if (!best || score > best.score) best = { score, a, b };
      }
    }
    return best;
  }
  TP.defaultSigns = function (N, minor = 'yield') {
    const pair = mainPair(N);
    const signs = {};
    for (const a of N.arms) signs[a.key] = N.arms.length <= 2 || a === pair.a || a === pair.b ? 'major' : minor;
    return signs;
  };
  TP.defaultPhases = function (N) {
    const phases = [];
    const left = new Set(N.arms.filter((a) => a.inLink));
    for (;;) {
      let best = null;
      const list = [...left];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const bend = Math.PI - Math.abs(wrap(list[i].ang - list[j].ang));
          if (bend < 0.75 && (!best || bend < best.bend)) best = { bend, a: list[i], b: list[j] };
        }
      }
      if (!best) break;
      left.delete(best.a);
      left.delete(best.b);
      phases.push({ dur: 14, moves: ['L', 'S', 'R'].flatMap((t) => [`${best.a.key}:${t}`, `${best.b.key}:${t}`]) });
      // With a lane of their own, traffic turning across the junction gets a green arrow too.
      if ([best.a, best.b].some((a) => a.inLink.pocket || a.inLink.n > 2)) phases.push({ dur: 10, moves: [`${best.a.key}:R`, `${best.b.key}:R`] });
    }
    for (const a of left) phases.push({ dur: 10, moves: ['L', 'S', 'R'].map((t) => `${a.key}:${t}`) });
    return phases;
  };
  /** The control in force at a junction, tidied to fit the arms it has now. */
  TP.control = function (plan, N) {
    const c = plan.n[N.id] && plan.n[N.id].ctl;
    if (N.type === 'round') return { type: 'round' };
    if (N.type !== 'cross') return { type: 'none', signs: TP.defaultSigns(N) };
    const has = new Set(N.arms.map((a) => a.key));
    if (c && c.type === 'lights') {
      const phases = (c.phases || []).map((p) => ({ dur: clamp(Number(p.dur) || 12, 3, 60), moves: (p.moves || []).filter((m) => has.has(m.split(':')[0])) })).filter((p) => p.moves.length);
      if (!phases.length) phases.push(...TP.defaultPhases(N));
      for (const a of N.arms) if (a.inLink && !phases.some((p) => p.moves.some((m) => m.startsWith(a.key + ':')))) phases.push({ dur: 10, moves: ['L', 'S', 'R'].map((t) => `${a.key}:${t}`) });
      return { type: 'lights', phases, yellow: 1.6 };
    }
    const signs = TP.defaultSigns(N, 'yield');
    // Stop signs start out on every road, so everyone takes turns.
    if (c && c.type === 'stop') for (const a of N.arms) signs[a.key] = 'stop';
    if (c && c.signs) for (const a of N.arms) if (['major', 'yield', 'stop'].includes(c.signs[a.key])) signs[a.key] = c.signs[a.key];
    return { type: c && c.type === 'stop' ? 'stop' : 'none', signs };
  };

  /** Which turns each lane is painted for, innermost lane first. */
  function autoArrows(have, m, pocket) {
    const L = have.includes('L');
    const S = have.includes('S');
    const R = have.includes('R');
    const all = have;
    if (m === 1 || have.length === 1) return Array(m).fill(all);
    if (L && S && R) return m === 2 ? (pocket ? ['R', 'LS'] : ['SR', 'LS']) : ['R', ...Array(m - 2).fill('S'), 'LS'];
    if (S && R) return m === 2 && !pocket ? ['SR', 'S'] : ['R', ...Array(m - 1).fill('S')];
    if (L && S) return m === 2 && !pocket ? ['S', 'LS'] : [...Array(m - 1).fill('S'), 'L'];
    return m === 2 ? ['R', 'L'] : ['R', ...Array(m - 2).fill('LR'), 'L'];
  }

  function buildMoves(N) {
    N.moves = [];
    if (N.type === 'exit' || N.type === 'door') return;
    if (N.type === 'slip') return slipMoves(N);
    if (N.type === 'split') return splitMoves(N);
    const round = N.type === 'round';
    for (const a of N.arms) {
      const inL = a.inLink;
      if (!inL) continue;
      const m = inL.n + (inL.pocket ? 1 : 0);
      const outs = [];
      for (const b of N.arms) {
        if (!b.outLink || (a === b && !(round || N.type === 'end'))) continue;
        if (b.road.drive && a.road.drive) continue;
        const d = wrap(b.ang - (a.ang + Math.PI));
        outs.push({ b, turn: a === b ? 'U' : N.type === 'joint' ? 'S' : Math.abs(d) < 0.55 ? 'S' : d > 0 ? 'R' : 'L' });
      }
      const have = ['L', 'S', 'R'].filter((t) => outs.some((o) => o.turn === t)).join('');
      let arrows = autoArrows(have || 'S', m, inL.pocket > 0);
      const own = a.atA ? a.road.S.ta : a.road.S.tb;
      if (own && own.length === m && !round) {
        const mine = own.map((t, i) => [...t].filter((q) => have.includes(q)).join('') || arrows[i]);
        // Every way out must stay open from some lane.
        if ([...have].every((t) => mine.some((q) => q.includes(t)))) arrows = mine;
      }
      if (round) arrows = m === 1 ? [have] : [have.replace('L', '') || have, ...Array(m - 1).fill(have.replace('R', '') || have)];
      inL.arrows = arrows;
      inL.have = have;
      for (const o of outs) {
        const outL = o.b.outLink;
        const lanes = [];
        const want = o.turn === 'U' ? null : o.turn;
        for (let k = 0; k < m; k++) if (want ? arrows[k].includes(want) : k === 0) lanes.push(k);
        const way = { out: outL, turn: o.turn, lanes, moves: [] };
        // Two roads out on the same side share an arrow, so any lane with that arrow serves both.
        lanes.forEach((k, j) => {
          let to;
          if (o.turn === 'L') to = Math.max(0, outL.n - (lanes.length - j));
          else if (o.turn === 'S') to = Math.min(outL.n - 1, Math.max(0, m > outL.n && lanes.length <= outL.n ? j : k));
          else to = Math.min(outL.n - 1, j);
          const mv = makeMove(N, a, o.b, inL, outL, k, to, o.turn, round);
          way.moves.push(mv);
          N.moves.push(mv);
        });
        inL.next.push(way);
      }
    }
    N.moves.forEach((mv, i) => (mv.id = i));
    if (!round) {
      for (const p of N.moves) {
        for (const q of N.moves) {
          if (q.id <= p.id || (p.inLink === q.inLink && p.lane === q.lane)) continue;
          const merge = p.outLink === q.outLink && p.outLane === q.outLane;
          if (merge || closer(p.pl, q.pl, 5.2)) {
            p.conflicts.set(q, clearOf(q, p, merge));
            q.conflicts.set(p, clearOf(p, q, merge));
          }
        }
      }
    }
    // A fork or a join where no two paths ever cross runs freely too, unless the player signed it.
    if (N.type === 'cross' && N.ctl.type === 'none' && N.moves.length && !N.moves.some((p) => p.conflicts.size) && N.arms.some((a) => a.road.S.mw || !a.inLink || !a.outLink)) {
      N.flow = true;
      for (const p of N.moves) p.speed = Math.min(p.inLink.speed, p.outLink.speed, Math.sqrt(24 * tightest(p.pl)));
    }
    if (N.flow) zips(N);
  }
  /** How far along path q somebody's tail has to be before a car on path p can set off. */
  function clearOf(q, p, merge) {
    // Both end up in the same lane: far enough in front to follow is enough.
    if (merge) return clamp(q.len - p.len + 12, 6, q.len);
    let last = 0;
    q.pl.pts.forEach((c, i) => {
      if (nearest(p.pl, c.x, c.y).d < 5.6) last = q.pl.cum[Math.min(i + 1, q.pl.pts.length - 1)];
    });
    return last || q.len;
  }
  /** The tightest bend on a path. */
  function tightest(pl) {
    let r = 400;
    for (let i = 1; i < pl.pts.length - 1; i++) {
      const [a, b, c] = [pl.pts[i - 1], pl.pts[i], pl.pts[i + 1]];
      const t = Math.abs(wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)));
      if (t > 1e-4) r = Math.min(r, (pl.cum[i + 1] - pl.cum[i - 1]) / 2 / t);
    }
    return r;
  }
  /** Where traffic flows through, note which paths come together and which come apart. */
  function zips(N) {
    for (const p of N.moves) {
      p.merges = N.moves.filter((q) => q !== p && q.outLink === p.outLink && q.outLane === p.outLane);
      p.parts = N.moves.filter((q) => q !== p && q.inLink === p.inLink && q.lane === p.lane);
    }
  }
  function addWay(N, a, b, turn, pairs) {
    const way = { out: b.outLink, turn, lanes: pairs.map((p) => p[0]), moves: [] };
    for (const [k, to] of pairs) {
      const mv = makeMove(N, a, b, a.inLink, b.outLink, k, to, turn, false);
      way.moves.push(mv);
      N.moves.push(mv);
    }
    a.inLink.next.push(way);
  }
  /** The end of a two-way road, split into one-way roads: each side runs straight on into its own. */
  function splitMoves(N) {
    const main = N.arms.find((a) => !a.slip);
    for (const b of N.arms) {
      if (b === main || !main) continue;
      for (const [x, y] of [[main, b], [b, main]]) {
        if (!x.inLink || !y.outLink) continue;
        const m = x.inLink.n;
        const n = y.outLink.n;
        addWay(N, x, y, 'S', Array.from({ length: m }, (_, k) => [k, Math.max(0, Math.min(n - 1, k + (n > m ? n - m : 0)))]));
        x.inLink.arrows = Array(m).fill('S');
        x.inLink.have = 'S';
      }
    }
    N.moves.forEach((mv, i) => (mv.id = i));
    zips(N);
  }
  /** Slip roads: the main road runs straight on, and lanes peel off or join at the side. */
  function slipMoves(N) {
    const main = N.arms.filter((a) => !a.slip);
    for (const [x, y] of [main, [main[1], main[0]]]) {
      const inL = x.inLink;
      const outL = y.outLink;
      const slips = N.arms.filter((a) => a.slip && a !== x && a !== y);
      const exit = slips.find((a) => a.outLink && alongside(N, a) === y);
      const entry = slips.find((a) => a.inLink && alongside(N, a) === x);
      if (!inL || !outL) continue;
      const m = inL.n;
      const spare = Math.max(0, m - outL.n);
      let on = Array.from({ length: m }, (_, k) => [k, Math.min(k, outL.n - 1)]);
      const paint = Array(m).fill('S');
      if (exit) {
        const left = exit.slip.d < 0;
        const e = Math.min(exit.outLink.n, m);
        const lost = Math.min(spare, e); // lanes that go nowhere but the slip road
        // Lane 0 is next to the middle, so a left-hand slip road takes the highest numbers.
        const off = Array.from({ length: e }, (_, j) => (left ? [m - e + j, j] : [j, j]));
        on = left ? on.slice(0, m - lost) : on.slice(lost).map(([k]) => [k, Math.min(k - lost, outL.n - 1)]);
        for (const [k] of off) paint[k] = on.some((p) => p[0] === k) ? (left ? 'LS' : 'SR') : left ? 'L' : 'R';
        addWay(N, x, exit, left ? 'L' : 'R', off);
      }
      const shift = entry && entry.slip.d > 0 ? Math.min(entry.inLink.n, Math.max(0, outL.n - m)) : 0;
      addWay(N, x, y, 'S', on.map(([k, to]) => [k, Math.min(outL.n - 1, to + shift)]));
      if (entry) {
        const c = entry.inLink;
        const left = entry.slip.d < 0;
        addWay(N, entry, y, 'S', Array.from({ length: c.n }, (_, j) => [j, left ? Math.max(0, outL.n - c.n + j) : Math.min(j, outL.n - 1)]));
        c.arrows = Array(c.n).fill('S');
        c.have = 'S';
      }
      inL.arrows = paint;
      inL.have = [...new Set(paint.join(''))].join('');
    }
    N.moves.forEach((mv, i) => (mv.id = i));
    zips(N);
  }

  function makeMove(N, a, b, inL, outL, lane, outLane, turn, round) {
    const p0 = linkPos(inL, inL.L, laneLat(inL, lane), {});
    const p3 = linkPos(outL, 0, laneLat(outL, outLane), {});
    const go = (p, k) => ({ x: p.x + Math.cos(p.ang) * k, y: p.y + Math.sin(p.ang) * k });
    let pts;
    let ring = null;
    if (round) {
      const g = RB[N.ringLanes];
      // The kerb lane keeps to the outside of a two-lane ring.
      const rr = N.ringLanes > 1 ? g.ring + (inL.n > 1 && lane > 0 ? LW : 0) : g.ring;
      const thIn = a.ang + RB_IN;
      let sweep = wrapPos(b.ang - RB_IN - thIn);
      if (a === b) sweep = Math.PI * 2 - 2 * RB_IN;
      const at = (th) => ({ x: N.x + Math.cos(th) * rr, y: N.y + Math.sin(th) * rr, ang: th + Math.PI / 2 });
      const e1 = at(thIn);
      const e2 = at(thIn + sweep);
      const entry = bezierPts(p0, go(p0, 10), go(e1, -10), e1, 6);
      const arc = [];
      const n = Math.max(2, Math.ceil(sweep / 0.16));
      for (let k = 1; k <= n; k++) arc.push(at(thIn + (sweep * k) / n));
      const exit = bezierPts(e2, go(e2, 10), go(p3, -10), p3, 6);
      pts = [...entry, ...arc, ...exit.slice(1)];
      const start = polyline(entry).len;
      ring = { r: rr, thIn, thOut: thIn + sweep, start, end: start + sweep * rr };
    } else if (turn === 'U') {
      // Round the turning circle at the end of the road.
      const w = Math.hypot(p3.x - p0.x, p3.y - p0.y);
      pts = bezierPts(p0, go(p0, 19), go(p3, -19), p3, 12);
      if (w < 1) pts = [p0, go(p0, 8), p3];
    } else {
      const k = Math.max(2, Math.hypot(p3.x - p0.x, p3.y - p0.y) * 0.4);
      pts = bezierPts(p0, go(p0, k), go(p3, -k), p3, 10);
    }
    const pl = polyline(pts);
    const speed = round ? 23 : turn === 'U' ? 11 : turn === 'S' ? Math.min(inL.speed, outL.speed) : turn === 'L' ? 17 : 20;
    return { id: 0, N, inArm: a, outArm: b, inLink: inL, outLink: outL, lane, outLane, turn, pl, len: Math.max(1, pl.len), speed, ring, conflicts: new Map() }; // move → how far along it its tail must be to be out of the way
  }
})((window.WorkGames = window.WorkGames || {}));
