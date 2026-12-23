// Throughput: the ways to draw a road. Smooth curves, straight lines, true arcs and perfect circles.
// Plain script, no page code: adds TP.layShape and TP.snapAngle to WorkGames.throughput.
(function (TP) {
  'use strict';
  const { wrap, wrapPos, clamp, along, nearest, polyline, bezierPts, curveOf, halfOf, MIN_GAP } = TP;
  const STEP = Math.PI / 12; // angle snapping goes in steps of 15 degrees
  const ROUND = 10; // and lengths in steps of 5 m
  const FULL = Math.PI * 2;
  const MOST = (320 / 360) * FULL; // an arc past this is nearly a circle, and grows without limit

  TP.SHAPES = [
    { id: 'smooth', name: 'Smooth', tip: 'Bends to carry on from what it joins.' },
    { id: 'straight', name: 'Straight', tip: 'A straight line from point to point.' },
    { id: 'arc', name: 'Arc', tip: 'Part of a true circle. Click its start, the way it sets off, then its end.' },
    { id: 'circle', name: 'Circle', tip: 'Click the centre, then the size. It joins roads it meets at its own height.' },
  ];

  const go = (p, ang, d) => ({ x: p.x + Math.cos(ang) * d, y: p.y + Math.sin(ang) * d });

  /** The arc that leaves P heading `h` and ends at Q: { r, sweep, len }, with sweep > 0 for right-hand bends. */
  function arcTo(P, h, Q) {
    const d = Math.hypot(Q.x - P.x, Q.y - P.y);
    const half = wrap(Math.atan2(Q.y - P.y, Q.x - P.x) - h);
    if (Math.abs(half) < 0.004) return { r: Infinity, sweep: 0, len: d };
    const r = d / (2 * Math.sin(Math.abs(half)));
    return { r, sweep: half * 2, len: r * Math.abs(half) * 2 };
  }
  /** Cut an arc into curves the plan can hold: [{ c1, c2, to }]. */
  function arcParts(P, h, Q) {
    const { r, sweep, len } = arcTo(P, h, Q);
    if (!sweep) return [{ c1: go(P, h, len / 3), c2: go(P, h, (len * 2) / 3), to: { x: Q.x, y: Q.y } }];
    const n = clamp(Math.ceil(Math.abs(sweep) / 1.75), 1, Math.max(1, Math.floor(len / (MIN_GAP + 4))));
    const side = Math.sign(sweep);
    const c = go(P, h + (side * Math.PI) / 2, r);
    const bit = sweep / n;
    const arm = (4 / 3) * Math.tan(Math.abs(bit) / 4) * r;
    const out = [];
    let from = P;
    for (let i = 1; i <= n; i++) {
      const a = h + bit * i;
      const to = i === n ? { x: Q.x, y: Q.y } : go(c, a - (side * Math.PI) / 2, r);
      out.push({ c1: go(from, h + bit * (i - 1), arm), c2: go(to, a, -arm), to });
      from = to;
    }
    return out;
  }
  /** Two arcs that leave P heading h and arrive at Q heading k, joined smoothly. */
  function twoArcs(P, h, Q, k) {
    const [vx, vy] = [Q.x - P.x, Q.y - P.y];
    const [ax, ay, bx, by] = [Math.cos(h), Math.sin(h), Math.cos(k), Math.sin(k)];
    const vv = vx * vx + vy * vy;
    const vt = vx * (ax + bx) + vy * (ay + by);
    const m = 2 * (1 - (ax * bx + ay * by));
    let d;
    if (m < 1e-4) {
      const w = vx * bx + vy * by;
      if (w < 1) return null;
      d = vv / (4 * w);
    } else d = (-vt + Math.sqrt(vt * vt + m * vv)) / m;
    if (!(d > 1) || d > 6 * Math.sqrt(vv)) return null;
    const J = { x: (P.x + ax * d + Q.x - bx * d) / 2, y: (P.y + ay * d + Q.y - by * d) / 2 };
    const one = arcTo(P, h, J);
    const two = arcTo(J, h + one.sweep, Q);
    // One arc that is hardly there is better left out.
    if (one.len < MIN_GAP || two.len < MIN_GAP) return null;
    if (Math.abs(one.sweep) > MOST || Math.abs(two.sweep) > MOST) return null;
    return [...arcParts(P, h, J), ...arcParts(J, h + one.sweep, Q)];
  }

  /** The way a road starting at snap E sets off by itself: from a loose end, or as a slip road. Null if there's a choice. */
  function headingOf(plan, E) {
    if (E.slip) return E.slip.h + (E.slip.out ? 0 : Math.PI) + (E.slip.e ? 0 : E.slip.d * (E.slip.out ? 0.13 : -0.13));
    if (!E.node || !plan.n[E.node]) return null;
    const at = TP.segsAt(plan, E.node);
    return at.length === 1 ? TP.leaving(plan, at[0], E.node) + Math.PI : null;
  }
  /** Does an arc from here need a click to say which way it goes? */
  TP.needsWay = function (plan, from, S, toward) {
    const E = { ...from };
    E.slip = TP.slipFor(plan, E, toward, S, 'a', !!S.mw);
    return headingOf(plan, E) == null;
  };

  /**
   * Work out a road drawn with one of TP.SHAPES and add it to the plan. o: { shape, from, to, via, S, lv,
   * straight, turn }. `via` is the point an arc sets off towards; for a circle `from` is the centre and
   * `to` a point on it. Returns the same as addRoad, with info: { len, r, sweep }.
   */
  TP.layShape = function (plan, o, env) {
    const { from, S } = o;
    const lv = o.lv || 0;
    const kind = { lv, f: S.f, r: S.r, mw: S.mw };
    if (o.shape === 'circle') return circle(plan, o, kind, env);
    const to = { ...o.to };
    const start = { ...from };
    if (o.shape === 'arc') {
      start.slip = TP.slipFor(plan, start, to, S, 'a', !!S.mw);
      to.slip = TP.slipFor(plan, to, start, S, 'b', !!S.mw);
      if (o.via && start.slip && Math.abs(wrap(Math.atan2(o.via.y - from.y, o.via.x - from.x) - headingOf(plan, start))) > 0.4) start.slip = null;
      const h = headingOf(plan, start) ?? (o.via ? Math.atan2(o.via.y - from.y, o.via.x - from.x) : null);
      if (h != null) {
        const P = start.slip || start;
        const Q = to.slip || to;
        const back = headingOf(plan, to);
        const pair = back == null ? null : twoArcs(P, h, Q, back + Math.PI);
        if (!pair && to.slip) to.slip = null;
        const one = arcTo(P, h, to);
        if (!pair && Math.abs(one.sweep) > MOST) return done({ why: 'Too far round. Aim further to the side, or use Circle' }, plan, start, [{ c1: P, c2: to, to }], to, kind); // prettier-ignore
        const parts = pair || arcParts(P, h, to);
        const out = TP.addChain(plan, parts.map((p, i) => ({ ...kind, c1: p.c1, c2: p.c2, from: i ? null : start, to: i === parts.length - 1 ? to : p.to })), env); // prettier-ignore
        out.info = pair ? {} : { r: one.r, sweep: one.sweep };
        return done(out, plan, start, parts, to, kind);
      }
    }
    const [c1, c2] = TP.autoCurve(plan, start, to, S, o.shape !== 'smooth' || o.straight);
    return done(TP.addRoad(plan, { from: start, to, c1, c2, ...kind }, env), plan, start, [{ c1, c2, to: to.slip || to }], to, kind);
  };
  /** Even a road that can't be built needs something to show. */
  function done(out, plan, start, parts, to, kind) {
    if (!out.shape) {
      const pts = [];
      let p = start.slip || start;
      for (const q of parts) {
        pts.push(...bezierPts(p, q.c1, q.c2, q.to, 20).slice(pts.length ? 1 : 0));
        p = q.to;
      }
      out.shape = { pl: polyline(pts), half: halfOf(kind), z: null };
      const l = kind.lv || start.lv || 0;
      if (l) out.shape.z = (d) => (({ x, y }) => TP.liftAt(l, x, y))(along(out.shape.pl, d, {}));
    }
    return out;
  }

  /**
   * A ring of road. It has a point wherever it crosses another road at its own height, and enough
   * others in between to be round. One-way rings run clockwise, the way traffic that keeps left goes round.
   */
  function circle(plan, o, kind, env) {
    const c = o.from;
    let r = Math.hypot(o.to.x - c.x, o.to.y - c.y);
    if (o.exact && !o.to.node) r = Math.max(ROUND, Math.round(r / ROUND) * ROUND);
    const lv = kind.lv || o.level || 0;
    const at = (a) => go(c, a, r);
    const rim = polyline(Array.from({ length: 73 }, (_, i) => at((i / 72) * FULL)));
    const info = { r, sweep: FULL };
    const bare = { pl: rim, half: halfOf(kind), z: lv ? (d) => TP.liftAt(lv, at((d / rim.len) * FULL).x, at((d / rim.len) * FULL).y) : null };
    const least = Math.max(halfOf(kind) + (kind.mw ? 34 : 12) + 1, ((MIN_GAP + 2) * 3) / FULL);
    if (r < least) return { why: `Too small. Make it ${Math.ceil(least / 2)} m or more from the middle`, shape: bare, info };
    // Where roads at this height cross it.
    let cuts = [];
    for (const id in plan.n) {
      // It can be drawn to go through a point that's already there, such as the end of a road.
      const N = plan.n[id];
      if (Math.abs(Math.hypot(N.x - c.x, N.y - c.y) - r) < 1 && Math.abs(TP.nodeLevel(plan, id) - lv) < 0.18) cuts.push({ a: wrapPos(Math.atan2(N.y - c.y, N.x - c.x)), node: id, x: N.x, y: N.y });
    }
    const ends = [...cuts];
    for (const k in plan.s) {
      const S = plan.s[k];
      const pl = curveOf(plan, S);
      if (TP.apart(pl, rim, 1)) continue;
      for (const x of TP.crossings(rim, pl)) {
        if (Math.abs(TP.levelOn(plan, S, x.v) - lv) > 0.18 || ends.some((e) => Math.hypot(e.x - x.x, e.y - x.y) < 6)) continue;
        cuts.push({ a: wrapPos(Math.atan2(x.y - c.y, x.x - c.x)), seg: k, u: x.v, x: x.x, y: x.y });
      }
    }
    cuts.sort((p, q) => p.a - q.a);
    const gap = (MIN_GAP + 1) / r; // the least angle between two points
    if (cuts.length > 1 && cuts.some((q, i) => (i ? q.a - cuts[i - 1].a : q.a + FULL - cuts[cuts.length - 1].a) < gap)) cuts = [];
    let marks = cuts;
    if (!cuts.length) {
      const n = r > 50 ? 4 : 3;
      marks = Array.from({ length: n }, (_, i) => ({ a: FULL * ((i + 0.5) / n) + (o.turn || 0) }));
    } else {
      marks = [];
      cuts.forEach((cut, i) => {
        const { a } = cut;
        const b = i < cuts.length - 1 ? cuts[i + 1].a : cuts[0].a + FULL;
        const n = clamp(Math.ceil((b - a) / 1.75), 1, Math.max(1, Math.floor((b - a) / gap)));
        for (let k = 0; k < n; k++) marks.push(k ? { a: a + ((b - a) * k) / n } : cut);
      });
    }
    const n = marks.length;
    const spot = (m) => (m.node ? { node: m.node, x: m.x, y: m.y } : m.seg ? { seg: m.seg, u: m.u, x: m.x, y: m.y } : { ...at(m.a), lv: lv || undefined });
    const parts = marks.map((m, i) => {
      const { a } = m;
      const b = i < n - 1 ? marks[i + 1].a : marks[0].a + FULL;
      const arm = (4 / 3) * Math.tan((b - a) / 4) * r;
      return { ...kind, lv: 0, c1: go(at(a), a + Math.PI / 2, arm), c2: go(at(b), b + Math.PI / 2, -arm), from: i ? null : spot(m), to: i === n - 1 ? 'first' : spot(marks[i + 1]) };
    });
    const out = TP.addChain(plan, parts, env);
    out.info = info;
    if (!out.shape) out.shape = bare;
    out.closed = true;
    return out;
  }

  /**
   * Nudge the pointer so that a road from `from` leaves at a round angle to what it starts on, and has a
   * round length. to: a snap from TP.snap. Returns { ...to, deg } where deg is the angle it settled on.
   */
  TP.snapAngle = function (plan, from, to, o = {}) {
    const refs = [];
    if (o.via) refs.push(Math.atan2(o.via.y - from.y, o.via.x - from.x));
    else if (from.node && plan.n[from.node]) for (const k of TP.segsAt(plan, from.node)) refs.push(TP.leaving(plan, k, from.node));
    else if (from.seg) refs.push(from.ang, from.ang + Math.PI);
    const free = !refs.length;
    if (free) refs.push(0);
    const step = o.arc ? STEP / 2 : STEP; // an arc turns through twice the angle to its far end
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d < 8) return to;
    const now = Math.atan2(to.y - from.y, to.x - from.x);
    const say = (a) => {
      const off = Math.min(...refs.map((q) => Math.abs(wrap(a - q))));
      return free && !o.via ? null : Math.round((off * 180) / Math.PI);
    };
    if (to.node) return { ...to, deg: say(now) };
    let best = null;
    for (const q of refs) {
      const a = q + Math.round(wrap(now - q) / step) * step;
      const off = Math.abs(wrap(now - a));
      if (!best || off < best.off - 1e-6) best = { a, off };
    }
    if (to.seg) {
      // On a road: slide along it to where it is met squarely, or at the round angle.
      const pl = curveOf(plan, plan.s[to.seg]);
      const p = {};
      let pick = null;
      for (let u = Math.max(MIN_GAP, to.u - 26); u <= Math.min(pl.len - MIN_GAP, to.u + 26); u += 1) {
        along(pl, u, p);
        const a = Math.atan2(p.y - from.y, p.x - from.x);
        const square = Math.abs(Math.abs(wrap(a - p.ang)) - Math.PI / 2);
        const round = Math.abs(wrap(a - best.a));
        for (const [off, extra] of [[square, 0], [round, 6]]) if (off < 0.6 / d + 0.004 && (!pick || Math.abs(u - to.u) + extra < pick.cost)) pick = { u, cost: Math.abs(u - to.u) + extra, x: p.x, y: p.y, ang: p.ang, a }; // prettier-ignore
      }
      if (!pick || o.arc) return { ...to, deg: say(now) };
      return { ...to, u: pick.u, x: pick.x, y: pick.y, ang: pick.ang, deg: say(pick.a) };
    }
    const len = Math.max(ROUND, Math.round((d * Math.cos(best.off)) / ROUND) * ROUND);
    const q = go(from, best.a, o.arc ? d : len);
    return { ...to, x: q.x, y: q.y, deg: say(best.a), ray: best.a };
  };
  Object.assign(TP, { arcTo, arcParts });
})(window.WorkGames.throughput);
