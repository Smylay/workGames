// Throughput: the road plan the player draws, and the lane network built from it.
// Plain script: adds geometry helpers, plan editing and buildNetwork() to WorkGames.throughput.
//
// The plan is plain data, so undo and saving are just JSON:
//   plan.n[id] = { x, y, ctl?, fix? }      a node: where roads meet or end
//   plan.s[id] = { a, b, c1, c2, lv, f, r, mw?, pa?, pb?, ta?, tb?, sa?, sb?, free? }
//                a cubic Bezier from node a to node b. f lanes run a to b, r lanes run back.
//                lv is 0 on the ground, 1 above (flyover), -1 below (tunnel).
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
  const RISE = { 1: 14, '-1': -17, 0: 0 };
  const GRADE = 0.135; // the steepest a ramp gets, about 1 in 7
  const EASE = 30; // how long a ramp takes to reach its slope, and to level out again
  const LANDING = 8; // level road between a ramp and the junction it leads to
  const MEDIAN = 9; // central reservation of a two-way motorway
  const FAST = 58; // motorway speed; an ordinary street is 28 to 36
  const CLEAR = 10.5; // height needed where roads cross at different levels: a lorry and the deck over it
  const MIN_GAP = 46; // shortest road between two junctions: room for a couple of cars to queue
  Object.assign(TP, { LW, POCKET, MIN_GAP, GRADE, MEDIAN });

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
  TP.newPlan = () => ({ n: {}, s: {}, next: 1 });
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
  /** Height of a full bridge deck (lv 1), a tunnel (-1) or the ground (0) at a point. */
  const levelAt = (lv, x, y) => (lv > 0 ? (land ? land.over(x, y) : 0) + RISE[1] : lv < 0 ? (land ? land.under(x, y) : 0) + RISE[-1] : hillAt(x, y));
  TP.levelAt = levelAt;
  /** The same, measured from the ground there. */
  TP.liftAt = (lv, x, y) => (lv ? levelAt(lv, x, y) - hillAt(x, y) : 0);

  /**
   * A node is in the air (or underground) only when every road there is. A loose end comes down, or
   * is left hanging when what's left of its road is too short to come down (`hung` says so).
   */
  function nodeLevel(plan, id) {
    let lv = null;
    let last = null;
    let n = 0;
    for (const k in plan.s) {
      const S = plan.s[k];
      if (S.a !== id && S.b !== id) continue;
      n++;
      last = S;
      if (lv === null) lv = S.lv;
      else if (lv !== S.lv) lv = 0;
    }
    if (!lv || plan.n[id].fix) return 0;
    return n > 1 || hung(plan, last, id) ? lv : 0;
  }
  TP.nodeLevel = nodeLevel;
  function hung(plan, S, id) {
    const far = S.a === id ? S.b : S.a;
    let up = far !== id;
    let n = 0;
    for (const k in plan.s) {
      const O = plan.s[k];
      if (O.a !== far && O.b !== far) continue;
      n++;
      if (O.lv !== S.lv) up = false;
    }
    return curveOf(plan, S).len < (up && n > 1 ? 150 : 300);
  }

  /** How far up a ramp of length L you are after s: a steady slope, eased in and out. 0 to 1. */
  function climb(s, L) {
    if (s <= 0) return 0;
    if (s >= L) return 1;
    const e = Math.min(EASE, L / 2);
    if (s < e) return (s * s) / (2 * e * (L - e));
    if (s > L - e) return 1 - ((L - s) * (L - s)) / (2 * e * (L - e));
    return (s - e / 2) / (L - e);
  }
  /**
   * Height profile of a road. A and B describe its ends: { lv, flat, y }: the junction's level, how
   * far from it the road has to stay level, and the height of a raised junction (null: just carry on).
   * Returns { y(d), z(d), k(d), short }: height, height above the ground, how far up the ramp (0 to
   * 1), and how much longer the road would have to be for its ramps to stay within GRADE.
   */
  function liftOf(pl, lv, A, B) {
    const p = {};
    const ground = (d) => {
      along(pl, d, p);
      return hillAt(p.x, p.y);
    };
    if (!lv) return { y: ground, z: () => 0, k: () => 0, short: 0 };
    const free = Math.max(20, pl.len - A.flat - B.flat);
    /** Length of the ramp at one end that never gets too steep, counting the slope of the land. */
    const ramp = (E, from, dir) => {
      if (E.lv) return 0;
      let L = Math.abs(RISE[lv]) / GRADE + EASE;
      if (!land) return L;
      for (; L < 460; L += 12) {
        let last = null;
        let ok = true;
        for (let s = 0; ok && s <= L; s += 8) {
          along(pl, from + dir * (E.flat + s), p);
          const k = climb(s, L);
          const y = hillAt(p.x, p.y) * (1 - k) + levelAt(lv, p.x, p.y) * k;
          if (last !== null && Math.abs(y - last) > 8 * (GRADE + 0.012)) ok = false;
          last = y;
        }
        if (ok) break;
      }
      return L;
    };
    let la = ramp(A, 0, 1);
    let lb = ramp(B, pl.len, -1);
    const short = Math.max(0, la + lb - free);
    if (short) {
      const q = free / (la + lb);
      la *= q;
      lb *= q;
    }
    const k = (d) => Math.min(A.lv ? 1 : climb(d - A.flat, la), B.lv ? 1 : climb(pl.len - d - B.flat, lb));
    // Drawing a road asks about the same few points over and over.
    const memo = [];
    let slot = 0;
    const at = (d) => {
      for (const m of memo) if (m.d === d) return m;
      along(pl, d, p);
      const up = k(d);
      const g = hillAt(p.x, p.y);
      let h = g * (1 - up) + levelAt(lv, p.x, p.y) * up;
      if (A.lv && A.y != null) h = A.y + (h - A.y) * ss(A.flat, A.flat + 60, d);
      if (B.lv && B.y != null) h = B.y + (h - B.y) * ss(B.flat, B.flat + 60, pl.len - d);
      const m = { d, y: h, z: h - g };
      memo[slot] = m;
      slot = (slot + 1) % 4;
      return m;
    };
    return { y: (d) => at(d).y, z: (d) => at(d).z, k, short };
  }
  /** What a road's height profile needs to know about the junction at one end of it. */
  function endFor(N, arm) {
    const stop = N.type === 'cross' || N.type === 'round';
    const flat = stop ? arm.trim + LANDING : N.type === 'slip' ? arm.trim : N.lv ? 0 : arm.trim;
    return { lv: N.lv, flat, y: N.lv && stop ? levelAt(N.lv, N.x, N.y) : null };
  }
  /** A junction of a plan, with just enough worked out to know its shape and size. */
  function bareNode(plan, id) {
    const P = plan.n[id];
    const N = { id, x: P.x, y: P.y, fix: P.fix || null, lv: nodeLevel(plan, id), arms: [] };
    for (const k in plan.s) {
      const S = plan.s[k];
      for (const e of ['a', 'b']) if (S[e] === id) N.arms.push({ key: k, atA: e === 'a', half: halfOf(S), ang: 0, slip: S['s' + e] || null, hold: S['h' + e] || 0, road: { S } });
    }
    shapeNode(plan, N);
    return N;
  }
  TP.bareNode = bareNode;
  const lifts = new Map(); // by shape, because every edit works on a fresh copy of the plan
  function liftFor(plan, S, A, B) {
    const pl = curveOf(plan, S);
    if (!S.lv) return liftOf(pl, 0);
    const key = [curves.get(S).key, S.lv, A.lv, A.flat, A.y, B.lv, B.flat, B.y].join();
    let H = lifts.get(key);
    if (!H) {
      if (lifts.size > 1500) lifts.clear();
      lifts.set(key, (H = liftOf(pl, S.lv, A, B)));
    }
    return H;
  }
  /** Height profile of a road in a plan. */
  function lift(plan, S) {
    if (!S.lv) return liftFor(plan, S);
    const [A, B] = ['a', 'b'].map((e) => {
      const N = bareNode(plan, S[e]);
      return endFor(N, N.arms.find((q) => plan.s[q.key] === S && q.atA === (e === 'a')));
    });
    return liftFor(plan, S, A, B);
  }
  TP.lift = lift;
  /** Height of a road's surface at (x, y), beside distance d along it. Decks are level across; the ground isn't. */
  TP.surface = function (R, d, x, y) {
    if (!R.lv) return hillAt(x, y);
    const h = R.y(d);
    const z = R.z(d);
    const m = ss(0, 5, Math.abs(z));
    return m < 1 ? h + (hillAt(x, y) - h + z) * (1 - m) : h;
  };
  /** Height of the surface at (x, y) inside junction N. */
  TP.floorOf = (N, x, y) => (!N.lv ? hillAt(x, y) : N.flow ? levelAt(N.lv, x, y) : N.y0);
  const heightOf = (plan, S, d) => (S.lv ? lift(plan, S).z(d) : 0);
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
    const base = { lv: S.lv, f: S.f, r: S.r };
    if (S.free) base.free = S.free;
    if (S.mw) base.mw = 1;
    const o = S.was || { id, d0: 0 };
    plan.s[one] = { a: S.a, b: node, c1: cut.first[0], c2: cut.first[1], ...base, was: { id: o.id, d0: o.d0, d1: o.d0 + u } };
    plan.s[two] = { a: node, b: S.b, c1: cut.second[0], c2: cut.second[1], ...base, was: { id: o.id, d0: o.d0 + u, d1: o.d0 + len } };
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

  /** What the pointer would connect to: { node } | { seg, u, x, y } | { x, y }. */
  TP.snap = function (plan, x, y, lv, reach = 16) {
    let best = null;
    for (const id in plan.n) {
      const N = plan.n[id];
      if (N.fix === 'door' || N.fix === 'exit') continue;
      const d = Math.hypot(N.x - x, N.y - y);
      if (d > reach + 4 || (best && d >= best.d)) continue;
      const at = nodeLevel(plan, id);
      if (at !== 0 && at !== lv) continue;
      best = { d, node: id, x: N.x, y: N.y };
    }
    if (best) return best;
    for (const id in plan.s) {
      const S = plan.s[id];
      if (S.free === 'drive' || (S.lv !== 0 && S.lv !== lv)) continue;
      const pl = curveOf(plan, S);
      if (apart(pl, { pts: [{ x, y }] }, halfOf(S) + reach * 0.6)) continue;
      const hit = nearest(pl, x, y);
      if (hit.d > halfOf(S) + reach * 0.6 || (best && hit.d >= best.d)) continue;
      if (S.lv) {
        const k = lift(plan, S).k(hit.u);
        if (k > 0.04 && k < 0.96) continue; // halfway up a ramp
      }
      if (hit.u < MIN_GAP || pl.len - hit.u < MIN_GAP) {
        const id2 = hit.u < pl.len / 2 ? S.a : S.b;
        const at = nodeLevel(plan, id2);
        if (at === 0 || at === lv) best = { d: hit.d, node: id2, x: plan.n[id2].x, y: plan.n[id2].y };
        continue;
      }
      const p = along(pl, hit.u);
      best = { d: hit.d, seg: id, u: hit.u, x: p.x, y: p.y, ang: p.ang };
    }
    return best || { x, y };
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
   */
  function slipFor(plan, P, Q, S, end) {
    const out = end === 'a' ? S.f > 0 : S.r > 0; // traffic leaves P along the new road
    if (S.f > 0 === S.r > 0 || (!P.seg && !P.node)) return null;
    const stub = P.node && stubAt(plan, P.node, null);
    if (stub) {
      const taken = TP.segsAt(plan, P.node).some((k) => {
        const slip = slipAt(plan.s[k], P.node);
        return slip && slip.d === (out ? -1 : 1);
      });
      if (taken || Math.abs(wrap(Math.atan2(Q.y - P.y, Q.x - P.x) - stub.h)) > 1.9) return null;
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
    if (bend > (!host.mw ? 0.55 : P.node ? 1.2 : 2)) return null; // an ordinary junction does better
    const o = d * (host.half - halfOf(S));
    return { d, h: way.h, out, x: P.x - Math.sin(way.h) * o, y: P.y + Math.cos(way.h) * o };
  }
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

  const QUEUE = 40; // clear road between two junctions: room for a few cars to wait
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
    return busy ? need + (busy > 1 ? QUEUE : 8) - curveOf(plan, S).len : 0;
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
    for (const k in plan.s) {
      delete plan.s[k].was;
      delete plan.s[k].from;
    }
    return plan;
  }
  TP.copyPlan = copyPlan;
  /** The piece of a road that now holds distance u of the road it was cut from. */
  function pieceAt(plan, id, u) {
    if (plan.s[id]) return { id, u };
    for (const k in plan.s) {
      const w = plan.s[k].was;
      if (w && w.id === id && u >= w.d0 && u <= w.d1) return { id: k, u: u - w.d0 };
    }
    return null;
  }
  /** Follow a place on a road (distance d along it) through an edit: { seg, d } or null if it's gone. */
  TP.follow = function (from, to, seg, d) {
    if (to.s[seg]) {
      const a = from.s[seg] ? curveOf(from, from.s[seg]).len : 0;
      const b = curveOf(to, to.s[seg]).len;
      return { seg, d: a ? (d * b) / a : d };
    }
    const p = pieceAt(to, seg, d);
    if (p) return { seg: p.id, d: p.u };
    for (const k in to.s) for (const f of to.s[k].from || []) if (f.id === seg) return { seg: k, d: f.flip ? f.d1 - d : f.d0 + d };
    return null;
  };

  /**
   * Try to add a road. opts: { from, to (snaps), c1, c2, lv, f, r, mw, free }. env: { ground(x, y) }.
   * Returns { plan, made: [ids], why } with why set (and no plan) when it can't be built, and
   * shape: { pl, z(d), half } for drawing it either way.
   * The old plan is never touched.
   */
  TP.addRoad = function (old, opts, env) {
    const plan = copyPlan(old);
    let shape = null;
    const fail = (why) => ({ why, shape });
    const { from, to, lv } = opts;
    if (Math.hypot(from.x - to.x, from.y - to.y) < MIN_GAP) return fail('Too short');
    const point = (P) => {
      if (P.node) return P.node;
      if (P.seg) {
        // The other end may already have cut this road.
        const at = pieceAt(plan, P.seg, P.u);
        if (!at) return null;
        const { id, u } = at;
        const len = curveOf(plan, plan.s[id]).len;
        if (u < MIN_GAP || len - u < MIN_GAP) return null;
        return splitSeg(plan, id, u);
      }
      const id = 'n' + plan.next++;
      plan.n[id] = { x: P.x, y: P.y };
      return id;
    };
    const a = point(from);
    const b = point(to);
    if (!a || !b) return fail('Too close to another junction');
    if (a === b) return fail('Too short');
    const road = { a, b, c1: opts.c1, c2: opts.c2, lv, f: opts.f, r: opts.r };
    if (opts.free) road.free = opts.free;
    if (opts.mw) road.mw = 1;
    const mark = ({ d, h, e }) => (e ? { d, h, e } : { d, h });
    if (from.slip) road.sa = mark(from.slip);
    if (to.slip) road.sb = mark(to.slip);

    // Find every crossing with roads on the same level: each becomes a junction.
    const id0 = 's' + plan.next++;
    plan.s[id0] = road;
    const lost = settle(plan);
    const mine = curveOf(plan, road);
    const H = lost ? null : lift(plan, road);
    shape = { pl: mine, half: halfOf(road), z: lv && H ? H.z : null };
    if (lost) return fail(lost);
    const why = shapeProblem(plan, id0, env);
    if (why) return fail(why);
    const cuts = [];
    for (const k in plan.s) {
      if (k === id0) continue;
      const S = plan.s[k];
      const pl = curveOf(plan, S);
      const shared = [S.a, S.b].filter((n) => n === a || n === b);
      const met = crossings(mine, pl);
      const O = met.length && lift(plan, S);
      for (const c of met) {
        const near = shared.some((n) => Math.hypot(plan.n[n].x - c.x, plan.n[n].y - c.y) < 14);
        if (near) continue;
        if (Math.abs(H.y(c.u) - O.y(c.v)) >= CLEAR) continue;
        if (S.lv !== lv || (lv && (H.k(c.u) < 0.96 || O.k(c.v) < 0.96))) return fail(S.lv || lv ? NO_ROOM : 'Those roads clash');
        if (S.free === 'drive') return fail("That crosses a building's drive");
        if (Math.abs(Math.sin(c.ang)) < 0.4) return fail('Crosses at too sharp an angle');
        if (c.v < MIN_GAP || pl.len - c.v < MIN_GAP) return fail('Too close to another junction');
        cuts.push({ u: c.u, seg: k, v: c.v });
      }
    }
    cuts.sort((p, q) => p.u - q.u);
    let last = 0;
    for (const c of cuts) {
      if (c.u - last < MIN_GAP) return fail('Too close to another junction');
      last = c.u;
    }
    if (cuts.length && mine.len - last < MIN_GAP) return fail('Too close to another junction');

    // Cut the roads that are crossed, then the new one, joining both at shared nodes.
    const made = [];
    let rest = id0;
    let done = 0;
    for (const c of cuts) {
      // A road crossed twice has already been cut once: find the piece that holds this crossing.
      const piece = pieceAt(plan, c.seg, c.v);
      if (!piece) return fail('Those roads clash');
      if (piece.u < MIN_GAP || curveOf(plan, plan.s[piece.id]).len - piece.u < MIN_GAP) return fail('Too close to another junction');
      const { id, u: v } = piece;
      const at = splitSeg(plan, id, v);
      const mid = splitSeg(plan, rest, c.u - done);
      done = c.u;
      // Merge the two new nodes.
      let next = null;
      for (const k in plan.s) {
        const S = plan.s[k];
        if (S.b === mid) {
          S.b = at;
          made.push(k);
        } else if (S.a === mid) {
          S.a = at;
          next = k;
        }
      }
      delete plan.n[mid];
      rest = next;
    }
    made.push(rest);
    for (const id of made) delete plan.s[id].was;
    const tight = settle(plan) || crowded(plan, old) || tooSteep(plan, old, made);
    if (tight) return fail(tight);
    for (const id of made) {
      const bad = placeProblem(plan, id, made, env);
      if (bad) return fail(bad);
    }
    return { plan, made, shape };
  };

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
  const SHARP = 0.8; // the sharpest corner between two roads at a junction, about 45 degrees
  const VERGE = 6; // the least grass between two roads side by side
  const BEND = { street: 12, fast: 34 }; // tightest curve allowed, past half the road's width
  const steepText = (S, short) => `Too steep. Make the ${S.lv > 0 ? 'bridge' : 'tunnel'} ${Math.ceil(short / 10) * 5} m longer`;
  /** Has a change left any ramp without the room to climb gently? */
  function tooSteep(plan, old, made) {
    for (const k in plan.s) {
      const S = plan.s[k];
      if (!S.lv) continue;
      const { short } = lift(plan, S);
      if (short <= 1) continue;
      const was = old && old.s[k];
      if (was && lift(old, was).short >= short - 1) continue;
      return made.includes(k) && made.length === 1 ? steepText(S, short) : `Too close to a ${S.lv > 0 ? 'bridge' : 'tunnel'} ramp`;
    }
    return null;
  }

  /** Problems with a road's own shape: too tight, too short for its ramps, off the map, in water. */
  function shapeProblem(plan, id, env) {
    const S = plan.s[id];
    const pl = curveOf(plan, S);
    if (pl.len < MIN_GAP) return 'Too short';
    const H = lift(plan, S);
    if (S.lv && [S.a, S.b].some((n) => nodeLevel(plan, n) && TP.segsAt(plan, n).length === 1)) return steepText(S, Math.max(H.short, 60)); // would be left hanging
    if (H.short > 1) return steepText(S, H.short);
    if (tightest(pl) < halfOf(S) + (S.mw ? BEND.fast : BEND.street)) return 'That bend is too tight';
    if (env && env.ground) {
      const p = {};
      let wet = 0;
      let run = 0;
      for (let d = 0; d <= pl.len; d += 6) {
        along(pl, d, p);
        const g = env.ground(p.x, p.y, halfOf(S));
        if (g === 'out' && !S.free) return 'Outside the city limits';
        if (g === 'water' && S.lv < 0 && H.z(d) > -13) return 'A tunnel has to start on dry land';
        if (g === 'water' && !S.lv) {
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
      if (shared.length === 2 && !slips.length && pl.len < 180 && S.lv === O.lv && nearest(opl, along(pl, pl.len / 2, p).x, p.y).d < need + 16) return 'There is already a road between these junctions';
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
        if (Math.abs(H.y(d) - OH.y(hit.u)) < CLEAR) return O.lv !== S.lv ? NO_ROOM : 'Too close to another road';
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
    const shape = { pl, half: halfOf(S), z: S.lv && !lost ? lift(plan, S).z : null };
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
        if (Math.abs(H.y(c.u) - lift(plan, O).y(c.v)) < CLEAR) return 'That would run into another road';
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
      if (at.length === 2 && !N.fix) mergeAt(plan, n, at);
    }
    settle(plan);
    return { plan, made: [] };
  };
  /** Undo a split when the two halves still make one smooth curve. */
  function mergeAt(plan, n, [p, q]) {
    const A = plan.s[p];
    const B = plan.s[q];
    if (A.lv !== B.lv || A.free !== B.free || A.mw !== B.mw || slipAt(A, n) || slipAt(B, n)) return;
    const flipA = A.a === n;
    const flipB = B.b === n;
    const flip = (S) => {
      [S.a, S.b, S.c1, S.c2, S.f, S.r] = [S.b, S.a, S.c2, S.c1, S.r, S.f];
      for (const k of END) {
        [S[k + 'a'], S[k + 'b']] = [S[k + 'b'], S[k + 'a']];
        for (const e of ['a', 'b']) if (S[k + e] === undefined) delete S[k + e];
      }
    };
    if (flipA) flip(A);
    if (flipB) flip(B);
    if (A.f !== B.f || A.r !== B.r || A.a === B.b) return;
    const N = plan.n[n];
    const u = Math.hypot(N.x - A.c2.x, N.y - A.c2.y);
    const v = Math.hypot(B.c1.x - N.x, B.c1.y - N.y);
    if (u < 0.5 || v < 0.5) return;
    const t = u / (u + v);
    if (Math.abs(wrap(Math.atan2(N.y - A.c2.y, N.x - A.c2.x) - Math.atan2(B.c1.y - N.y, B.c1.x - N.x))) > 0.03) return;
    const pa = endsOf(plan, A)[0];
    const pb = endsOf(plan, B)[1];
    const c1 = { x: pa.x + (A.c1.x - pa.x) / t, y: pa.y + (A.c1.y - pa.y) / t };
    const c2 = { x: pb.x + (B.c2.x - pb.x) / (1 - t), y: pb.y + (B.c2.y - pb.y) / (1 - t) };
    // Only when the joined curve really is the old one.
    const mid = bez(pa, c1, c2, pb, t);
    if (Math.hypot(mid.x - N.x, mid.y - N.y) > 1.5) return;
    const la = curveOf(plan, A).len;
    const lb = curveOf(plan, B).len;
    const id = 's' + plan.next++;
    const S = { a: A.a, b: B.b, c1, c2, lv: A.lv, f: A.f, r: A.r };
    if (A.free) S.free = A.free;
    if (A.mw) S.mw = 1;
    for (const k of END) {
      if (A[k + 'a']) S[k + 'a'] = A[k + 'a'];
      if (B[k + 'b']) S[k + 'b'] = B[k + 'b'];
    }
    S.from = [{ id: p, d0: 0, d1: la, flip: flipA }, { id: q, d0: la, d1: la + lb, flip: flipB }];
    renameArm(plan.n[A.a], p, id);
    renameArm(plan.n[B.b], q, id);
    delete plan.s[p];
    delete plan.s[q];
    delete plan.n[n];
    plan.s[id] = S;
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
      if (hit.d < outer + halfOf(S) + 2 && Math.abs(lift(plan, S).y(hit.u) - levelAt(N.lv, N.x, N.y)) < CLEAR) return 'Another road is too close for a roundabout';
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
    for (let i = 0; i < n; i++) {
      let k = S.lv > 0 ? PRICE.above : S.lv < 0 ? PRICE.below : 1;
      if (!S.lv && env && env.ground) {
        along(pl, (pl.len * (i + 0.5)) / n, p);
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
      const road = { id, S, pl, len: pl.len, half: halfOf(S), la: A.lv, lb: B.lv, lv: S.lv, speed, trimA: 0, trimB: 0, fwd: null, back: null, drive: S.free === 'drive' };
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
      Object.assign(road, liftFor(plan, S, endFor(A, a), endFor(B, b)));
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
