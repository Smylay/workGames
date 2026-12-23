// Throughput: the camera, picking things under the pointer, and the building tools.
// Plain script: adds WorkGames.throughput.createTools(G), where G is the running game (game.js).
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { LW, liftAt, along, nearest, polyline, clamp, curveOf, halfOf, heightOf, medianOf, nodeLevel } = TP;

  const ROAD_LV = { road: 0, bridge: 1, tunnel: -1 };
  const NODE_TOOL = { round: 'round', lights: 'lights', stop: 'stop' };
  TP.TOOLS = [
    { id: 'road', name: 'Road', key: 'R', tip: 'Drag from one place to another, or click each point in turn. Hold Shift for a straight line.' },
    { id: 'bridge', name: 'Bridge', key: 'B', tip: 'Like a road, but it climbs over whatever is in the way. It needs about 150 m to get up and down.' },
    { id: 'tunnel', name: 'Tunnel', key: 'T', tip: 'Like a road, but it dips under whatever is in the way. It needs about 180 m to get down and up.' },
    null,
    { id: 'lane', name: 'Lanes', key: 'L', tip: 'Click a road to widen it. Drag along several to do them all. Shift takes lanes away.' },
    { id: 'oneway', name: 'One-way', key: 'O', tip: 'Click a road to make it one-way. Click again to turn it round, and again for two-way.' },
    { id: 'turn', name: 'Turn lane', key: 'K', tip: 'Click a road just before a junction to add a lane for turning.' },
    null,
    { id: 'round', name: 'Roundabout', key: 'C', tip: 'Click a junction. Click it again to take the roundabout out.' },
    { id: 'lights', name: 'Lights', key: 'G', tip: 'Click a junction, then set the timings in its panel.' },
    { id: 'stop', name: 'Stop sign', key: 'V', tip: 'Click a junction. Everyone stops, then takes turns.' },
    null,
    { id: 'demolish', name: 'Demolish', key: 'X', tip: 'Click a road, or sweep across several. You get back every pound.' },
  ];
  // What the road, bridge and tunnel tools can lay.
  TP.LANES = [
    { f: 1, r: 1, name: 'Street, 2 lanes' },
    { f: 2, r: 2, name: 'Street, 4 lanes' },
    { f: 3, r: 3, name: 'Street, 6 lanes' },
    { f: 1, r: 0, name: 'One-way street, 1 lane' },
    { f: 2, r: 0, name: 'One-way street, 2 lanes' },
    { f: 2, r: 2, mw: 1, name: 'Motorway, 4 lanes', tip: 'Fast, with no homes along it. Cross it with a bridge and join it with slip roads.' },
    { f: 3, r: 3, mw: 1, name: 'Motorway, 6 lanes', tip: 'Fast, with no homes along it. Cross it with a bridge and join it with slip roads.' },
    { f: 1, r: 0, mw: 1, name: 'Slip road, 1 lane', tip: 'Start on a motorway to leave it, or end on one to join it. Traffic merges without stopping.' },
    { f: 2, r: 0, mw: 1, name: 'Slip road, 2 lanes', tip: 'Start on a motorway to leave it, or end on one to join it. Traffic merges without stopping.' },
  ];

  TP.createTools = function (G) {
    const { kit, stage, signal } = G;
    const T = { tool: null, lanes: 0, laneBoth: true, sel: null, from: null, layer: 'all' };
    let at = null; // pointer position in the stage, or null
    let shift = false;
    let fresh = true; // the preview needs working out again
    let plan = null; // plan the preview was made for
    let result = null; // what a click would do now
    const view = () => G.view;
    const env = () => G.city.env;
    const metres = (u) => Math.round(u / 2);
    const money = (n) => '£' + Math.abs(Math.round(n)).toLocaleString('en-GB');
    const free = () => G.city.endless; // money is no object, so prices aren't shown
    T.money = money;

    // ================================================================ what is under the pointer
    const reach = () => clamp((view().eye.span / stage.clientWidth) * 13, 5, 20);
    /** Road under a point: { id, S, u, side } (side: 1 right of its direction, -1 left). */
    const deckAt = (lv) => (x, y) => liftAt(lv, x, y);
    function roadAt(px, py) {
      const P = G.city.plan;
      const slack = Math.min(9, reach() * 0.6);
      const test = (lift, want, far) => {
        const p = view().pick(px, py, lift);
        let best = null;
        for (const id in P.s) {
          const S = P.s[id];
          if (S.free === 'drive' || !want(S)) continue;
          const pl = curveOf(P, S);
          const hit = nearest(pl, p.x, p.y);
          const d = hit.d - halfOf(S);
          if (d > slack || (best && d >= best.d)) continue;
          const q = along(pl, hit.u, {});
          if (Math.abs(heightOf(P, S, hit.u) - (typeof lift === 'number' ? lift : lift(q.x, q.y))) > far) continue;
          best = { d, id, S, u: hit.u, len: pl.len, side: (p.y - q.y) * Math.cos(q.ang) - (p.x - q.x) * Math.sin(q.ang) > 0 ? 1 : -1 };
        }
        return best;
      };
      if (T.layer !== 'ground') {
        for (const lift of [deckAt(1), 10, 5]) {
          const hit = test(lift, (S) => S.lv > 0, 3.5);
          if (hit) return hit;
        }
      }
      if (T.layer === 'below') {
        for (const lift of [deckAt(-1), -10]) {
          const hit = test(lift, (S) => S.lv < 0, 5);
          if (hit) return hit;
        }
      }
      return test(0, (S) => S.lv === 0, 1) || test(0, (S) => S.lv !== 0, 7);
    }
    /** Junction of three or more roads under a point. */
    function junctionAt(px, py, extra = 6) {
      let best = null;
      for (const N of G.city.sim.net.nodes.values()) {
        if (N.type !== 'cross' && N.type !== 'round') continue;
        if ((N.lv > 0 && T.layer === 'ground') || (N.lv < 0 && T.layer !== 'below')) continue;
        const p = view().pick(px, py, N.z);
        const d = Math.hypot(p.x - N.x, p.y - N.y) - (N.type === 'round' ? TP.RB[N.ringLanes].outer : N.R + extra);
        if (d < 0 && (!best || d < best.d || N.lv > best.N.lv)) best = { d, N };
      }
      return best ? best.N : null;
    }
    function placeAt(px, py) {
      for (const lift of [6, 18, 0]) {
        const p = view().pick(px, py, lift);
        for (const q of G.city.places) if (Math.hypot(q.x - p.x, q.y - p.y) < TP.PLACES[q.type].r * 0.9) return q;
      }
      return null;
    }
    /** Where a road of level lv would start or end for this pointer position. */
    function snapAt(px, py, lv) {
      const P = G.city.plan;
      if (lv) {
        const p = view().pick(px, py, deckAt(lv));
        const s = TP.snap(P, p.x, p.y, lv, reach());
        if ((s.node && nodeLevel(P, s.node) === lv) || (s.seg && P.s[s.seg].lv === lv)) return s;
      }
      const p = view().pick(px, py, 0);
      return TP.snap(P, p.x, p.y, 0, reach());
    }
    T.roadAt = roadAt;
    T.junctionAt = junctionAt;

    // ================================================================ ribbons and rings
    const shown = new Set();
    let pending = new Map();
    const ribbon = (name, o) => pending.set(name, o);
    function flush() {
      for (const [name, o] of pending) {
        view().strip(name, o);
        shown.add(name);
      }
      for (const name of [...shown]) {
        if (pending.has(name)) continue;
        view().strip(name, null);
        shown.delete(name);
      }
      pending = new Map();
    }
    function roadRibbon(name, P, id, tint, grow = 0.6, d0, d1) {
      const S = P.s[id];
      if (!S) return;
      let pl = curveOf(P, S);
      let z = S.lv ? (d) => heightOf(P, S, d) : null;
      if (d0 != null) {
        const pts = [];
        const n = Math.max(2, Math.ceil((d1 - d0) / 5));
        for (let i = 0; i <= n; i++) {
          const q = along(pl, d0 + ((d1 - d0) * i) / n, {});
          pts.push({ x: q.x, y: q.y });
        }
        pl = polyline(pts);
        if (z) z = (d) => heightOf(P, S, d0 + d);
      }
      ribbon(name, { pl, half: halfOf(S) + grow, z, tint, through: S.lv < 0 });
    }
    const ring = (name, N, tint, r) => ribbon(name, { pl: view().circle(N.x, N.y, r), half: 1.6, y: N.lv ? TP.levelAt(N.lv, N.x, N.y) : null, tint, through: N.lv < 0 });

    // ================================================================ drawing roads
    const isRoadTool = () => T.tool in ROAD_LV;
    function draft(a, b) {
      const lv = ROAD_LV[T.tool];
      const { f, r, mw } = TP.LANES[T.lanes];
      const S = { f, r, mw };
      const [c1, c2] = TP.autoCurve(G.city.plan, a, b, S, shift);
      const out = TP.addRoad(G.city.plan, { from: a, to: b, c1, c2, lv, ...S }, env());
      // Even a road that can't be built needs something to show.
      if (!out.shape) out.shape = { pl: polyline(TP.bezierPts(a.slip || a, c1, c2, b.slip || b, 24)), half: halfOf(S), z: lv ? () => liftAt(lv, a.x, a.y) : null };
      return Object.assign(out, { lv, name: TP.LANES[T.lanes].name });
    }
    function previewRoad() {
      const lv = ROAD_LV[T.tool];
      const b = snapAt(at.x, at.y, lv);
      if (!T.from) {
        ring('end', { x: b.x, y: b.y, lv: b.node ? nodeLevel(G.city.plan, b.node) : b.seg ? G.city.plan.s[b.seg].lv : 0 }, b.node || b.seg ? 'move' : 'good', b.node || b.seg ? 9 : 6);
        G.quote(null);
        return;
      }
      if (Math.hypot(b.x - T.from.x, b.y - T.from.y) < 12) {
        G.quote(null);
        return;
      }
      const d = draft(T.from, b);
      const cost = G.city.priceOf(d);
      const short = cost != null && cost > G.city.cash() ? cost - G.city.cash() : 0;
      const tint = d.why || short ? 'bad' : lv > 0 ? 'bridge' : lv < 0 ? 'tunnel' : 'good';
      const { pl, half, z } = d.shape;
      ribbon('draft', { pl, half: half + 0.5, z, tint, through: lv < 0 });
      if (d.plan) {
        // Ring the junctions this road would make, so crossing and passing over look different.
        let k = 0;
        for (const id in d.plan.n) {
          if (d.plan.n[id].fix || TP.segsAt(d.plan, id).length < 3 || (G.city.plan.n[id] && TP.segsAt(G.city.plan, id).length === TP.segsAt(d.plan, id).length)) continue;
          ring('x' + k++, { ...d.plan.n[id], lv: nodeLevel(d.plan, id) }, 'move', 15);
        }
      }
      G.quote(d.why || `${d.name}, ${metres(pl.len)} m${free() ? '' : ', ' + money(cost)}` + (short ? `. You need ${money(short)} more` : ''), !!(d.why || short));
      result = d;
    }
    function buildRoad(b) {
      const d = draft(T.from, b);
      const why = G.edit(d);
      if (why) return false;
      const P = G.city.plan;
      // Carry on from the new end, unless it has met another road.
      let end = null;
      for (const id of d.made) {
        const S = P.s[id];
        if (S) for (const n of [S.a, S.b]) if (Math.hypot(P.n[n].x - b.x, P.n[n].y - b.y) < 2) end = n;
      }
      const loose = end && TP.segsAt(P, end).length === 1;
      T.from = loose ? { node: end, x: P.n[end].x, y: P.n[end].y } : null;
      if (d.made.length === 1 && P.s[d.made[0]]) G.select({ kind: 'road', id: d.made[0] }, true);
      else G.select(null);
      G.built(d);
      return true;
    }

    // ================================================================ changing roads and junctions
    /** What the current tool would do to what's under the pointer: { key, edit(), draw(tint), text }. */
    function target(px, py, back) {
      const P = G.city.plan;
      if (T.tool in NODE_TOOL) {
        const N = junctionAt(px, py, 12);
        if (!N) return null;
        const type = NODE_TOOL[T.tool];
        const now = N.type === 'round' ? 'round' : N.ctl.type;
        const off = now === type;
        const names = { round: 'Roundabout', lights: 'Traffic lights', stop: 'Stop signs' };
        // A second click on lights is far more likely to be after their timings than their removal.
        if (off && type === 'lights') return { key: N.id + 'open', node: N.id, open: true, text: 'Set the timings', draw: () => ring('hover', N, 'hover', N.R + 4) };
        return {
          key: N.id + type + now,
          node: N.id,
          edit: () => TP.setControl(P, N.id, off ? 'none' : type, env()),
          text: off ? `Take out the ${names[type].toLowerCase()}` : names[type],
          draw: (tint) => ring('hover', N, tint, type === 'round' && !off ? TP.ringOf(P, N.id).outer : N.R + 4),
        };
      }
      const hit = roadAt(px, py);
      if (!hit) return null;
      const { S, id } = hit;
      const whole = (tint) => roadRibbon('hover', P, id, tint);
      if (T.tool === 'demolish') return { key: id, road: id, edit: () => TP.removeRoad(P, id), text: 'Demolish', draw: () => whole('bad') };
      if (T.tool === 'lane') {
        const mid = -halfOf(S) + S.f * LW + medianOf(S) / 2;
        const q = along(curveOf(P, S), hit.u, {});
        const p = view().pick(px, py, heightOf(P, S, hit.u));
        const lat = (p.y - q.y) * Math.cos(q.ang) - (p.x - q.x) * Math.sin(q.ang);
        const fwd = !S.r || (S.f > 0 && lat < mid);
        const step = back ? -1 : 1;
        const patch = {};
        if (T.laneBoth && S.f && S.r) Object.assign(patch, { f: clamp(S.f + step, 1, 3), r: clamp(S.r + step, 1, 3) });
        else if (fwd) patch.f = clamp(S.f + step, 1, 3);
        else patch.r = clamp(S.r + step, 1, 3);
        const f = patch.f || S.f;
        const r = patch.r || S.r;
        const same = f === S.f && r === S.r;
        const n = f + r;
        return {
          key: [id, f, r].join(),
          road: id,
          edit: () => (same ? { why: back ? "It can't get any narrower" : 'Three lanes each way is the widest' } : TP.changeRoad(P, id, patch, env())),
          text: `${n} lane${n > 1 ? 's' : ''}`,
          draw: whole,
        };
      }
      if (T.tool === 'oneway') {
        const n = S.f + S.r;
        const patch = S.f && S.r ? { f: Math.min(3, n), r: 0, pa: 0 } : S.f ? { f: 0, r: S.f, pb: 0 } : { f: Math.max(1, Math.ceil(n / 2)), r: Math.max(1, Math.floor(n / 2)) };
        return { key: [id, S.f, S.r].join(), road: id, edit: () => TP.changeRoad(P, id, patch, env()), text: S.f && S.r ? 'Make one-way' : S.f ? 'Turn it round' : 'Make two-way', draw: whole };
      }
      if (T.tool === 'turn') {
        const atB = hit.u > hit.len / 2;
        const N = G.city.sim.net.nodes.get(atB ? S.b : S.a);
        const has = atB ? S.pb : S.pa;
        const ok = N.arms.length > 2 && N.type === 'cross' && !N.flow && (atB ? S.f : S.r);
        return {
          key: [id, atB, has].join(),
          road: id,
          edit: () => (ok ? TP.changeRoad(P, id, { [atB ? 'pb' : 'pa']: has ? 0 : 1 }, env()) : { why: N.type === 'round' ? 'Roundabouts have no turn lanes' : 'Turn lanes go just before a junction' }),
          text: has ? 'Take out the turn lane' : 'Add a turn lane',
          draw: (tint) => roadRibbon('hover', P, id, tint, 0.6, atB ? Math.max(0, hit.len - 62) : 0, atB ? hit.len : Math.min(hit.len, 62)),
        };
      }
      return null;
    }
    function previewTarget() {
      const t = target(at.x, at.y, shift);
      if (!t) {
        G.quote(null);
        return;
      }
      if (t.open) {
        t.draw();
        G.quote(t.text);
        return;
      }
      const e = t.edit();
      const cost = G.city.priceOf(e);
      const short = cost != null && cost > 0 && cost > G.city.cash() ? cost - G.city.cash() : 0;
      t.draw(e.why || short ? 'bad' : 'hover');
      G.quote(e.why || t.text + (free() ? '' : cost > 0 ? `, ${money(cost)}` : cost < 0 ? `, ${money(cost)} back` : ', free') + (short ? `. You need ${money(short)} more` : ''), !!(e.why || short));
    }
    function apply(back) {
      const t = target(at.x, at.y, back);
      if (!t) return false;
      if (!t.open && G.edit(t.edit())) return false;
      if (t.node) G.select({ kind: 'node', id: t.node });
      else if (T.tool === 'demolish') G.select(null);
      return true;
    }

    // ================================================================ handles for bending a road
    let bend = null; // { id, c1, c2, k }
    function handles() {
      const S = T.sel && T.sel.kind === 'road' && G.city.plan.s[T.sel.id];
      if (!S || S.free || T.from) return null;
      const src = bend && bend.id === T.sel.id ? bend : S;
      const P = G.city.plan;
      const z = (n) => liftAt(nodeLevel(P, n), P.n[n].x, P.n[n].y);
      const [a, b] = TP.endsOf(P, S);
      return { a: { ...a, z: z(S.a) }, b: { ...b, z: z(S.b) }, c1: { ...src.c1, z: z(S.a) }, c2: { ...src.c2, z: z(S.b) } };
    }
    T.handles = handles;
    T.grab = (k) => {
      const S = G.city.plan.s[T.sel.id];
      bend = { id: T.sel.id, k, c1: { ...S.c1 }, c2: { ...S.c2 } };
    };
    T.pull = (px, py) => {
      if (!bend) return;
      const S = G.city.plan.s[bend.id];
      const n = bend.k === 'c1' ? S.a : S.b;
      const p = view().pick(px, py, liftAt(nodeLevel(G.city.plan, n), G.city.plan.n[n].x, G.city.plan.n[n].y));
      bend[bend.k] = p;
      fresh = true;
    };
    T.drop = () => {
      if (!bend) return;
      const b = bend;
      bend = null;
      fresh = true;
      G.edit(TP.bendRoad(G.city.plan, b.id, b.c1, b.c2, env()));
      G.quote(null);
    };
    function previewBend() {
      const S = G.city.plan.s[bend.id];
      const e = TP.bendRoad(G.city.plan, bend.id, bend.c1, bend.c2, env());
      const cost = G.city.priceOf(e);
      const short = cost != null && cost > G.city.cash() && cost > 0;
      const { pl, half, z } = e.shape;
      ribbon('draft', { pl, half: half + 0.5, z, tint: e.why || short ? 'bad' : 'good', through: S.lv < 0 });
      G.quote(e.why || `${metres(pl.len)} m${free() ? '' : ', '}${free() ? '' : cost > 0 ? money(cost) + ' more' : cost < 0 ? money(cost) + ' back' : 'same price'}`, !!(e.why || short));
    }

    // ================================================================ each frame
    T.update = function (dt) {
      steer(dt);
      const P = G.city.plan;
      if (P !== plan) {
        plan = P;
        fresh = true;
        if (T.sel && ((T.sel.kind === 'road' && !P.s[T.sel.id]) || (T.sel.kind === 'node' && (!P.n[T.sel.id] || TP.segsAt(P, T.sel.id).length < 3)))) G.select(null);
        if (T.from && T.from.node && !P.n[T.from.node]) T.from = null;
        if (T.from && T.from.seg && !P.s[T.from.seg]) T.from = null;
      }
      if (!fresh) return;
      fresh = false;
      result = null;
      if (T.sel && !bend) {
        if (T.sel.kind === 'road') roadRibbon('sel', P, T.sel.id, 'good', 0.9);
        if (T.sel.kind === 'node') {
          const N = G.city.sim.net.nodes.get(T.sel.id);
          if (N) ring('sel', N, 'good', N.type === 'round' ? TP.RB[N.ringLanes].outer + 3 : N.R + 5);
        }
        if (T.sel.kind === 'place') {
          const q = G.city.places.find((e) => e.id === T.sel.id);
          if (q) ring('sel', q, 'good', TP.PLACES[q.type].r + 4);
        }
      }
      if (T.layer === 'below' || T.tool === 'tunnel') for (const id in P.s) if (P.s[id].lv < 0) roadRibbon('tunnel' + id, P, id, 'tunnel', 0);
      if (bend) previewBend();
      else if (at && T.tool && !over) isRoadTool() ? previewRoad() : previewTarget();
      else G.quote(null);
      flush();
    };
    T.refresh = () => (fresh = true);
    T.clear = () => {
      pending = new Map();
      flush();
      T.from = null;
      bend = null;
      plan = null;
    };

    // ================================================================ choosing a tool
    T.pick = function (id) {
      T.tool = T.tool === id ? null : id;
      T.from = null;
      fresh = true;
      if (T.tool === 'tunnel' && T.layer !== 'below') T.setLayer('below');
      else if (T.tool && T.tool !== 'tunnel' && T.layer === 'below') T.setLayer('all');
      if (T.tool === 'bridge' && T.layer === 'ground') T.setLayer('all');
      if (T.tool && !(T.tool in NODE_TOOL && T.sel && T.sel.kind === 'node')) G.select(null);
      G.toolChanged();
    };
    /** The M key: a motorway, then a slip road, and back, with whichever road tool is out. */
    T.motorway = function () {
      T.lanes = T.lanes === 5 && isRoadTool() ? 7 : 5;
      if (isRoadTool()) {
        fresh = true;
        G.toolChanged();
      } else T.pick('road');
    };
    T.setLayer = function (layer) {
      T.layer = layer;
      view().layer = layer;
      fresh = true;
      G.toolChanged();
    };
    /** Step back out of whatever is going on. Returns false when there was nothing to leave. */
    T.cancel = function () {
      if (G.choosing) return G.stopChoosing(), true;
      if (bend) bend = null;
      else if (T.from) T.from = null;
      else if (T.sel) G.select(null);
      else if (T.tool) T.pick(T.tool);
      else return false;
      fresh = true;
      return true;
    };

    // ================================================================ camera
    const goal = { x: 0, y: 0, span: 620, yaw: -14, pitch: 40 };
    T.goal = goal;
    function limit() {
      const b = G.city.box();
      const m = G.choosing ? TP.AREA.x : 0; // when choosing new land the camera can go out over it
      goal.span = clamp(goal.span, 150, ((b.x1 - b.x0) / 2 + m) * 2.7);
      goal.x = clamp(goal.x, b.x0 - m, b.x1 + m);
      goal.y = clamp(goal.y, b.y0 - m, b.y1 + m);
      goal.pitch = clamp(goal.pitch, 26, 84);
    }
    /** Jump the camera there now (used when a town opens). */
    T.look = function (o) {
      Object.assign(goal, o);
      limit();
      Object.assign(view().eye, goal);
    };
    T.fly = function (x, y, span) {
      goal.x = x;
      goal.y = y;
      if (span) goal.span = span;
      limit();
    };
    let keys = null;
    function steer(dt) {
      const e = view().eye;
      if (keys && !G.menuOpen()) {
        const ax = (keys.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (keys.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
        const ay = (keys.isDown('KeyS', 'ArrowDown') ? 1 : 0) - (keys.isDown('KeyW', 'ArrowUp') ? 1 : 0);
        const turn = (keys.isDown('KeyE') ? 1 : 0) - (keys.isDown('KeyQ') ? 1 : 0);
        const zoom = (keys.isDown('Minus', 'NumpadSubtract') ? 1 : 0) - (keys.isDown('Equal', 'NumpadAdd') ? 1 : 0);
        if (ax || ay) pan(ax * goal.span * 0.75 * dt, ay * goal.span * 0.75 * dt);
        goal.yaw += turn * 75 * dt;
        goal.span *= Math.exp(zoom * 1.4 * dt);
        if (ax || ay || turn || zoom) fresh = true;
        limit();
      }
      const k = 1 - Math.exp(-dt * 13);
      for (const n of ['x', 'y', 'span', 'yaw', 'pitch']) {
        const gap = goal[n] - e[n];
        if (Math.abs(gap) < (n === 'yaw' || n === 'pitch' ? 0.02 : e.span * 0.0004)) e[n] = goal[n];
        else {
          e[n] += gap * k;
          fresh = true;
        }
      }
    }
    /** Move by a screen-aligned amount: right and towards the viewer. */
    function pan(right, near) {
      const a = (goal.yaw * Math.PI) / 180;
      goal.x += Math.cos(a) * right + Math.sin(a) * near;
      goal.y += -Math.sin(a) * right + Math.cos(a) * near;
    }

    // ================================================================ mouse and touch
    let over = false; // the pointer is over a panel, not the town
    const down = new Map();
    let mode = null; // 'pan' | 'turn' | 'draw' | 'sweep' | 'pinch' | 'tap'
    let origin = null;
    let moved = 0;
    let lastSweep = null;
    const local = (e) => {
      const r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const canvas = () => view().canvas;
    function press(e) {
      if (G.menuOpen()) return;
      const p = local(e);
      down.set(e.pointerId, p);
      try {
        e.target.setPointerCapture(e.pointerId);
      } catch {
        // a pointer that has already gone
      }
      at = p;
      over = false;
      shift = e.shiftKey;
      moved = 0;
      origin = p;
      fresh = true;
      if (down.size > 1) {
        // A second finger: whatever the first was doing becomes moving the view.
        if (mode === 'draw') T.from = null;
        mode = 'pinch';
        return;
      }
      if (e.button === 2) mode = 'turn';
      else if (e.button === 1) mode = 'pan';
      else if (isRoadTool()) {
        mode = 'draw';
        const s = snapAt(p.x, p.y, ROAD_LV[T.tool]);
        if (T.from) mode = 'place';
        else T.from = s;
      } else if (T.tool === 'demolish' || T.tool === 'lane') {
        mode = 'sweep';
        const t = target(p.x, p.y, shift);
        if (t) done.add(t.road);
        apply(shift);
        lastSweep = p;
      } else mode = T.tool ? 'tap' : 'pan';
    }
    const done = new Set(); // roads a sweep has already changed
    function move(e) {
      const p = local(e);
      shift = e.shiftKey;
      if (!down.has(e.pointerId)) {
        at = p;
        over = e.target !== canvas();
        fresh = true;
        return;
      }
      const was = down.get(e.pointerId);
      moved += Math.hypot(p.x - was.x, p.y - was.y);
      if (mode === 'pinch' && down.size > 1) {
        const [a, b] = [...down.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        const t0 = Math.atan2(b.y - a.y, b.x - a.x);
        const m0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        down.set(e.pointerId, p);
        const [c, d] = [...down.values()];
        const m1 = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
        const g0 = view().pick(m0.x, m0.y);
        const g1 = view().pick(m1.x, m1.y);
        goal.x += g0.x - g1.x;
        goal.y += g0.y - g1.y;
        goal.span *= d0 / Math.max(20, Math.hypot(c.x - d.x, c.y - d.y));
        goal.yaw += ((Math.atan2(d.y - c.y, d.x - c.x) - t0) * 180) / Math.PI;
        limit();
        Object.assign(view().eye, goal);
        return;
      }
      down.set(e.pointerId, p);
      at = p;
      fresh = true;
      if (mode === 'pan') {
        const a = view().pick(was.x, was.y);
        const b = view().pick(p.x, p.y);
        const far = goal.span * 0.2; // near the horizon a pixel is a long way
        goal.x += clamp(a.x - b.x, -far, far);
        goal.y += clamp(a.y - b.y, -far, far);
        limit();
        view().eye.x = goal.x;
        view().eye.y = goal.y;
      } else if (mode === 'turn') {
        goal.yaw -= (p.x - was.x) * 0.3;
        goal.pitch += (p.y - was.y) * 0.22;
        limit();
      } else if (mode === 'sweep' && Math.hypot(p.x - lastSweep.x, p.y - lastSweep.y) > 5) {
        lastSweep = p;
        const t = target(p.x, p.y, shift);
        if (t && !done.has(t.road)) {
          if (!t.edit().why) apply(shift);
          done.add(t.road);
        }
      }
    }
    function release(e) {
      if (!down.has(e.pointerId)) return;
      const p = local(e);
      down.delete(e.pointerId);
      const was = mode;
      fresh = true;
      if (down.size) return;
      mode = null;
      done.clear();
      if (e.type === 'pointercancel') return;
      const still = moved < 7;
      at = p;
      if (was === 'turn' && still) T.cancel();
      else if (was === 'pan' && still && e.button === 0) choose(p);
      else if (was === 'tap' && still) apply(shift);
      else if ((was === 'draw' && !still && Math.hypot(p.x - origin.x, p.y - origin.y) > 14) || was === 'place') {
        const s = snapAt(p.x, p.y, ROAD_LV[T.tool]);
        if (Math.hypot(s.x - T.from.x, s.y - T.from.y) < 12) {
          if (was === 'place') T.from = null; // clicking the start again ends the road
        } else if (!buildRoad(s) && was === 'draw') T.from = null;
        // A dragged road is finished when you let go; clicked ones carry on.
        if (was === 'draw') T.from = null;
      }
      if (e.pointerType !== 'mouse') at = T.from ? at : null;
    }
    /** A click with no tool in hand: open whatever is there. */
    function choose(p) {
      const N = junctionAt(p.x, p.y);
      if (N) return G.select({ kind: 'node', id: N.id });
      const r = roadAt(p.x, p.y);
      if (r && r.d < 1.5) return G.select({ kind: 'road', id: r.id });
      const q = placeAt(p.x, p.y);
      return G.select(q ? { kind: 'place', id: q.id } : null);
    }
    T.attach = function (el) {
      el.addEventListener('pointerdown', press, { signal });
      el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
      el.addEventListener('auxclick', (e) => e.preventDefault(), { signal });
      el.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          if (G.menuOpen()) return;
          const p = local(e);
          const step = clamp(e.deltaY * (e.deltaMode === 1 ? 30 : 1), -240, 240);
          const a = view().pick(p.x, p.y);
          const was = goal.span;
          goal.span *= Math.exp(step * 0.0014);
          limit();
          // Zoom about the pointer.
          const k = 1 - goal.span / was;
          goal.x += clamp((a.x - goal.x) * k, -was * 0.2, was * 0.2);
          goal.y += clamp((a.y - goal.y) * k, -was * 0.2, was * 0.2);
          limit();
        },
        { passive: false, signal },
      );
    };
    stage.addEventListener('pointermove', move, { signal });
    stage.addEventListener('pointerup', release, { signal });
    stage.addEventListener('pointercancel', release, { signal });
    stage.addEventListener(
      'pointerleave',
      () => {
        if (!down.size) at = null;
        fresh = true;
      },
      { signal },
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.key !== 'Shift') return;
        shift = false;
        fresh = true;
      },
      { signal },
    );

    keys = kit.keyboard(signal, (e) => {
      if (e.key === 'Shift') {
        shift = true;
        fresh = true;
        return;
      }
      if (e.repeat || G.menuOpen()) return;
      if (e.code === 'Space') return G.setSpeed(G.speed ? 0 : G.lastSpeed);
      if (/^Digit[1-3]$/.test(e.code)) return G.setSpeed(+e.code[5]);
      if (e.key === 'Escape') return T.cancel() || G.pauseMenu();
      if (e.code === 'Delete' || e.code === 'Backspace') {
        if (T.sel && T.sel.kind === 'road') return G.edit(TP.removeRoad(G.city.plan, T.sel.id));
        return T.pick('demolish');
      }
      if (e.code === 'KeyZ') return G.undo();
      if (e.code === 'KeyN') return G.worst();
      if (e.code === 'KeyU') return T.setLayer({ all: 'ground', ground: 'below', below: 'all', flow: 'all' }[T.layer]);
      if (e.code === 'KeyF') return T.setLayer(T.layer === 'flow' ? 'all' : 'flow');
      if (e.code === 'KeyM') return T.motorway();
      const t = TP.TOOLS.find((q) => q && 'Key' + q.key === e.code);
      if (t) T.pick(t.id);
    });
    // The shared helper leaves Ctrl combinations alone, so undo gets its own listener.
    window.addEventListener(
      'keydown',
      (e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !G.menuOpen()) {
          e.preventDefault();
          G.undo();
        }
      },
      { signal },
    );
    return T;
  };
})(window.WorkGames);
