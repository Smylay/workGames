// Throughput: the land. Plain script: adds WorkGames.throughput.makeLand() and makeWorld().
//
// makeLand() is the whole map of a normal town, laid out in one go. makeWorld() is the land of an
// endless town: rectangles added one at a time, each worked out so that it meets its neighbours.
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { mulberry32, makeNoise, clamp, ss, segDist, polyline, bezierPts, nearest, along } = TP;

  const FULL = { x: 1700, y: 1150 }; // half-size of a normal town's finished map
  const START = { x: 640, y: 440 }; // and of the part you start with, which is also one endless area
  TP.FULL = FULL;
  TP.START = START;

  // ------------------------------------------------------------------ the land
  /** water(x, y): distance from the shore, negative in water. hill(x, y): height, 0 near water. */
  const lands = new Map(); // the last few, because working one out takes a moment
  TP.makeLand = function (map, seed) {
    const key = map + seed;
    if (!lands.has(key)) {
      if (lands.size > 3) lands.delete(lands.keys().next().value);
      lands.set(key, layLand(map, seed));
    }
    return lands.get(key);
  };
  function layLand(map, seed) {
    const rand = mulberry32(seed);
    const noise = makeNoise(rand);
    const flip = rand() < 0.5 ? -1 : 1;
    const parts = []; // functions returning a signed distance
    if (map === 'river') {
      const off = (rand() - 0.5) * 240;
      const w = 33 + rand() * 9;
      const p1 = rand() * 6;
      const mid = (x) => flip * (off + 150 * Math.sin(x / 330 + p1) + 80 * Math.sin(x / 150 + p1 * 2)) + noise.at(x / 110, 3.3) * 32;
      const pts = [];
      for (let x = -2000; x <= 2000; x += 16) pts.push({ x, y: mid(x), w: w * (1 + 0.35 * noise.at(x / 130, 9.1)) });
      parts.push((x, y) => {
        let d = Infinity;
        const i0 = clamp(Math.floor((x + 2000) / 16) - 14, 0, pts.length - 2);
        for (let i = i0; i < Math.min(pts.length - 1, i0 + 29); i++) d = Math.min(d, segDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) - pts[i].w);
        return d;
      });
    } else if (map === 'coast') {
      const at = 250 + rand() * 80;
      const p1 = rand() * 6;
      parts.push((x, y) => at + 95 * Math.sin(x / 420 + p1) + 45 * Math.sin(x / 170 + p1 * 3) + noise.at(x / 80, y / 80) * 22 - y * flip);
      const ix = (rand() - 0.5) * 640;
      parts.push((x, y) => {
        const yy = y * flip;
        const t = clamp((at - yy) / 380, 0, 1);
        return yy < at - 380 ? Math.hypot(x - ix - 60 * Math.sin(3), yy - at + 380) - 8 : Math.abs(x - ix - 60 * Math.sin(t * 3)) - 36 * (1 - t) - 8;
      });
    }
    if (map === 'lakes' || map === 'hills') {
      const n = map === 'lakes' ? 13 : 6;
      const got = [];
      for (let tries = 0; got.length < n && tries < 700; tries++) {
        const near = got.length < 3 && map === 'lakes';
        const x = (rand() - 0.5) * (near ? 1080 : FULL.x * 1.85);
        const y = (rand() - 0.5) * (near ? 740 : FULL.y * 1.85);
        const r = map === 'lakes' ? 58 + rand() * 72 : 38 + rand() * 34;
        if (Math.hypot(x, y) < r + 105 || got.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + 150)) continue;
        got.push({ x, y, r, k: 0.6 + rand() * 0.5, a: rand() * 3 });
      }
      for (const q of got)
        parts.push((x, y) => {
          const c = Math.cos(q.a);
          const s = Math.sin(q.a);
          const u = (x - q.x) * c + (y - q.y) * s;
          const v = (-(x - q.x) * s + (y - q.y) * c) / q.k;
          return (Math.hypot(u, v) - q.r) * (0.5 + q.k / 2) + noise.at(x / 46, y / 46) * 15;
        });
    }
    const rawWater = (x, y) => {
      let d = Infinity;
      for (const f of parts) d = Math.min(d, f(x, y));
      return d;
    };
    const tall = map === 'hills' ? 46 : 24;
    const steep = map === 'hills' ? 0.1 : 0.06; // no slope is steeper than this, so any of it can take a road
    const cut = map === 'hills' ? -0.12 : 0.02;
    const rough = (x, y) => noise.at(x / 760 + 11, y / 760 + 5) * 0.75 + noise.at(x / 380 + 20, y / 380 + 8) * 0.25;
    const rawHill = (x, y, w, n) => {
      const mid = ss(120, 340, Math.hypot(x, y * 1.2)); // the start is flat
      return tall * ss(cut, 0.42, n) * ss(18, 110, w) * mid;
    };
    // Sample once on a grid; everything else reads the grid.
    const C = 10;
    const M = 260; // land drawn beyond the map
    const gw = Math.round((FULL.x + M) / C) * 2 + 1;
    const gh = Math.round((FULL.y + M) / C) * 2 + 1;
    const ox = (-(gw - 1) / 2) * C;
    const oy = (-(gh - 1) / 2) * C;
    const wat = new Float32Array(gw * gh);
    const hil = new Float32Array(gw * gh);
    // Working these out is slow, so do it on a loose grid first and only take care near a shore.
    const loose = (f, k) => {
      const w = Math.ceil(gw / k) + 1;
      const g = [];
      for (let j = 0; j * k < gh + k; j++) for (let i = 0; i < w; i++) g.push(f(ox + i * k * C, oy + j * k * C));
      return (i, j, sure) => {
        const p = Math.floor(i / k);
        const q = Math.floor(j / k) * w + p;
        const a = g[q];
        const b = g[q + 1];
        const c = g[q + w];
        const d = g[q + w + 1];
        if (sure && !(Math.min(a, b, c, d) > sure || Math.max(a, b, c, d) < -sure)) return null;
        const s = (i % k) / k;
        const t = (j % k) / k;
        return (a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t;
      };
    };
    const wideWater = loose((x, y) => Math.min(rawWater(x, y), 400), 4);
    const wideHill = loose(rough, 2);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const x = ox + i * C;
        const y = oy + j * C;
        const near = wideWater(i, j, 75);
        const w = near == null ? Math.min(rawWater(x, y), 400) : near;
        wat[j * gw + i] = w;
        hil[j * gw + i] = rawHill(x, y, w, wideHill(i, j));
      }
    }
    settleHills(hil, wat, gw, gh, steep * C);
    // The calm version of the land that bridges and tunnels follow.
    const over = calm(hil, gw, gh, 1);
    const under = calm(hil, gw, gh, -1);
    const read = (g) => (x, y) => {
      const u = clamp((x - ox) / C, 0, gw - 1.001);
      const v = clamp((y - oy) / C, 0, gh - 1.001);
      const i = Math.floor(u);
      const j = Math.floor(v);
      const s = u - i;
      const t = v - j;
      const k = j * gw + i;
      return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + gw] * (1 - s) + g[k + gw + 1] * s) * t;
    };
    return { map, seed, C, gw, gh, ox, oy, M, wat, hil, ovr: over, und: under, water: read(wat), hill: read(hil), over: read(over), under: read(under), noise };
  }
  /** Wear hills down until no two neighbouring points differ by more than `most`, then round them off. */
  function settleHills(h, wat, w, n, most) {
    const pull = (k, j, m) => {
      if (h[k] > h[j] + m) h[k] = h[j] + m;
    };
    const far = most * Math.SQRT2;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (x) pull(k, k - 1, most);
        if (y) pull(k, k - w, most);
        if (x && y) pull(k, k - w - 1, far);
        if (y && x < w - 1) pull(k, k - w + 1, far);
      }
    }
    for (let y = n - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const k = y * w + x;
        if (x < w - 1) pull(k, k + 1, most);
        if (y < n - 1) pull(k, k + w, most);
        if (x < w - 1 && y < n - 1) pull(k, k + w + 1, far);
        if (y < n - 1 && x) pull(k, k + w - 1, far);
      }
    }
    for (let i = 0; i < 2; i++) sweep(h, w, n, 5, 0);
    for (let k = 0; k < w * n; k++) h[k] *= ss(4, 40, wat[k]);
  }
  /** Replace each point with the mean of a square around it, or (up: 1 or -1) with its highest or lowest. */
  function sweep(g, w, n, r, up) {
    const line = new Float32Array(Math.max(w, n) + r * 2);
    const run = (from, step, len) => {
      const all = len + r * 2;
      for (let i = 0; i < all; i++) line[i] = g[from + clamp(i - r, 0, len - 1) * step];
      if (up) {
        // Doubling the stretch each time covers a wide window in a few passes.
        const size = r * 2 + 1;
        let have = 1;
        while (have < size) {
          const by = Math.min(have, size - have);
          for (let i = 0; i < all - have; i++) if ((line[i + by] - line[i]) * up > 0) line[i] = line[i + by];
          have += by;
        }
        for (let i = 0; i < len; i++) g[from + i * step] = line[i];
        return;
      }
      let sum = 0;
      for (let i = 0; i < r * 2; i++) sum += line[i];
      for (let i = 0; i < len; i++) {
        sum += line[i + r * 2];
        g[from + i * step] = sum / (r * 2 + 1);
        sum -= line[i];
      }
    };
    for (let y = 0; y < n; y++) run(y * w, 1, w);
    for (let x = 0; x < w; x++) run(x, w, n);
  }
  /** The land with its dips filled in (up: 1) or its bumps taken off (-1), smoothed: never past the real thing. */
  function calm(h, w, n, up) {
    const g = Float32Array.from(h);
    sweep(g, w, n, 8, up);
    sweep(g, w, n, 4, 0);
    sweep(g, w, n, 4, 0);
    return g;
  }


  // ------------------------------------------------------------------ the land of an endless town
  const SIZE = { x: START.x * 2, y: START.y * 2 };
  const CELL = 10;
  const PAD = 400; // each area is worked out this far past its own edges, so the next one has something to meet
  const SHORE = 220; // how far into a new area its neighbours' water and hills carry on
  const SLOPE = 0.11; // the steepest the ground gets where two areas meet
  const DEEP = 130; // distances from the shore beyond this make no difference to anything
  const PADDED = 260; // land kept beyond the edges of the whole map
  TP.AREA = SIZE;

  TP.LANDS = {
    meadow: { name: 'Open fields', note: 'Flat and dry. Easy to build on.', tall: 13, steep: 0.05, cut: 0.1 },
    woods: { name: 'Forest', note: 'Gentle slopes, thick with trees.', tall: 26, steep: 0.065, cut: 0 },
    hills: { name: 'High ground', note: 'Room to build, but up and down.', tall: 46, steep: 0.1, cut: -0.12 },
    river: { name: 'River', note: 'Runs right across. Bring bridges.', tall: 22, steep: 0.06, cut: 0.02 },
    lakes: { name: 'Lakes', note: 'Water to build around, or across.', tall: 22, steep: 0.06, cut: 0.02 },
    coast: { name: 'The sea', note: 'A long shore, and less land.', tall: 24, steep: 0.06, cut: 0.02 },
  };

  const rectOf = (i, j) => ({ i, j, x0: i * SIZE.x - START.x, y0: j * SIZE.y - START.y, x1: i * SIZE.x + START.x, y1: j * SIZE.y + START.y });
  const gapTo = (r, x, y) => {
    const a = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
    const b = y < r.y0 ? r.y0 - y : y > r.y1 ? y - r.y1 : 0;
    return a && b ? Math.sqrt(a * a + b * b) : a + b;
  };
  TP.rectOf = rectOf;
  // Sides, as for the roads out of town: west, east, north, south.
  const OUT = [[-1, 0], [1, 0], [0, -1], [0, 1]]; // prettier-ignore
  TP.OUT = OUT;
  /** A point on one side of an area: t runs along it from -1 to 1. */
  const onSide = (r, side, t) => (side < 2 ? { x: side ? r.x1 : r.x0, y: (r.y0 + r.y1) / 2 + t * START.y } : { x: (r.x0 + r.x1) / 2 + t * START.x, y: side === 3 ? r.y1 : r.y0 });

  const at = (a, g, x, y) => {
    // Every area's points fall on the same grid, so nothing needs blending.
    const u = clamp(Math.round((x - a.ox) / CELL), 0, a.gw - 1);
    const v = clamp(Math.round((y - a.oy) / CELL), 0, a.gh - 1);
    return g[v * a.gw + u];
  };

  /** Work out one new area so that it carries on from the ones already there. roads: [p0, c1, c2, p1] of any that cross it. */
  function layArea(olds, spec, noise) {
    const { i, j, kind, roads = [] } = spec;
    const K = TP.LANDS[kind];
    const r = rectOf(i, j);
    const rand = mulberry32(((spec.seed ^ 0x2f6e2b1) + i * 7919 + j * 104729 + kind.length * 31 + kind.charCodeAt(0) * 977) >>> 0);
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    const near = olds.filter((o) => Math.hypot(Math.max(o.x0 - r.x1, r.x0 - o.x1, 0), Math.max(o.y0 - r.y1, r.y0 - o.y1, 0)) < PAD * 2);
    const open = [0, 1, 2, 3].filter((s) => !olds.some((o) => o.i === i + OUT[s][0] && o.j === j + OUT[s][1]));
    const parts = [];
    const lines = roads.map((q) => polyline(bezierPts(...q, 40)));
    const wiggle = rand() * 100;

    // ---------------------------------------------- the lie of the land next door
    const gw = Math.round((SIZE.x + PAD * 2) / CELL) + 1;
    const gh = Math.round((SIZE.y + PAD * 2) / CELL) + 1;
    const ox = r.x0 - PAD;
    const oy = r.y0 - PAD;
    const n = gw * gh;
    const gap = new Float32Array(n).fill(1e6); // to the nearest older area: 0 is land that must not change
    const least = new Float32Array(n); // how low the land can be and still climb gently to what is there
    const dist = near.map((o) => {
      const d = new Float32Array(n);
      for (let v = 0, k = 0; v < gh; v++) {
        for (let u = 0; u < gw; u++, k++) {
          d[k] = gapTo(o, ox + u * CELL, oy + v * CELL);
          if (d[k] < gap[k]) gap[k] = d[k];
          if (!d[k]) least[k] = at(o, o.hil, ox + u * CELL, oy + v * CELL);
        }
      }
      return d;
    });
    limitSlopes(least, gap, gw, gh, SLOPE * CELL, -1);
    const lowAt = (x, y) => least[clamp(Math.round((y - oy) / CELL), 0, gh - 1) * gw + clamp(Math.round((x - ox) / CELL), 0, gw - 1)];

    // ---------------------------------------------- water coming in from next door
    const mouths = [];
    const seas = [];
    for (let side = 0; side < 4; side++) {
      const o = olds.find((q) => q.i === i + OUT[side][0] && q.j === j + OUT[side][1]);
      if (!o) continue;
      const half = side < 2 ? START.y : START.x;
      let from = null;
      let low = 0;
      for (let t = -half; t <= half + CELL; t += CELL) {
        const p = onSide(r, side, t / half);
        const w = t > half ? 1 : at(o, o.wat, p.x, p.y);
        if (w < 0) {
          if (from == null) from = t;
          low = Math.min(low, w);
        } else if (from != null) {
          const mid = (from + t - CELL) / 2;
          if (t - from < 200 && from > -half + 20 && t < half - 20) {
            if (low < -6) mouths.push(trace(o, side, mid / half));
          } else if (low < -20) seas.push({ side, from, to: t - CELL, half });
          from = null;
          low = 0;
        }
      }
    }
    /** Follow a neighbour's river a little way in, the way it was already going. */
    function trace(o, side, t0) {
      const [dx, dy] = OUT[side];
      const pts = [];
      const start = onSide(r, side, t0);
      let lat = 0;
      let w = 30;
      for (let d = 0; d <= 200; d += 40) {
        let best = null;
        for (let q = -56; q <= 56; q += 8) {
          const x = start.x - dx * d + dy * (lat + q);
          const y = start.y - dy * d + dx * (lat + q);
          const v = at(o, o.wat, x, y);
          if (!best || v < best.v) best = { v, q, x, y };
        }
        if (d && best.v > -6) break;
        lat += best.q;
        w = clamp(-best.v, 16, 48);
        pts.push({ x: best.x, y: best.y, w });
      }
      const a = pts[pts.length - 1];
      const b = pts[Math.max(0, pts.length - 3)];
      const l = Math.hypot(a.x - b.x, a.y - b.y);
      const dir = l > 20 ? { x: (a.x - b.x) / l, y: (a.y - b.y) / l } : { x: -dx, y: -dy };
      return { pts, end: a, dir, side };
    }

    const lake = (x, y, R, k = 0.6 + rand() * 0.5, a = rand() * 3) =>
      parts.push((X, Y) => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const u = (X - x) * c + (Y - y) * s;
        const v = (-(X - x) * s + (Y - y) * c) / k;
        return (Math.hypot(u, v) - R) * (0.5 + k / 2) + noise.at(X / 46, Y / 46) * 15;
      });
    const stream = (pts) => {
      const pl = polyline(pts);
      parts.push((x, y) => {
        const h = nearest(pl, x, y);
        const w = pts[clamp(Math.round((h.u / pl.len) * (pts.length - 1)), 0, pts.length - 1)].w;
        return h.d - w;
      });
    };
    /** A river from one place and heading to another, wandering on the way. */
    const river = (head, a, da, b, db, w1) => {
      const l = Math.hypot(b.x - a.x, b.y - a.y) * 0.42;
      const mid = bezierPts(a, { x: a.x + da.x * l, y: a.y + da.y * l }, { x: b.x - db.x * l, y: b.y - db.y * l }, b, 30);
      const w0 = head.length ? head[head.length - 1].w : w1;
      const pts = head.slice(0, -1);
      mid.forEach((p, k) => {
        const e = mid[Math.min(30, k + 1)];
        const f = mid[Math.max(0, k - 1)];
        const g = Math.hypot(e.x - f.x, e.y - f.y) || 1;
        const off = noise.at(k / 5.5 + wiggle, 2.7) * 95 * ss(0, 8, k) * ss(30, 24, k);
        pts.push({ x: p.x - ((e.y - f.y) / g) * off, y: p.y + ((e.x - f.x) / g) * off, w: (w0 + (w1 - w0) * (k / 30)) * (1 + 0.3 * noise.at(k / 4 + wiggle, 8.8)) });
      });
      for (let d = 60; d <= PAD + 60; d += 60) pts.push({ x: b.x + db.x * d, y: b.y + db.y * d, w: w1 });
      stream(pts);
    };
    const edgePoint = (side) => {
      const t = (rand() - 0.5) * 1.1;
      return { p: onSide(r, side, t), d: { x: OUT[side][0], y: OUT[side][1] } };
    };
    const rest = mouths.slice();
    if (kind === 'river') {
      const w = 30 + rand() * 9;
      const m = rest.shift();
      const m2 = rest.shift();
      if (m && m2) {
        const tail = m2.pts.slice().reverse();
        river(m.pts, m.end, m.dir, m2.end, { x: -m2.dir.x, y: -m2.dir.y }, tail[0].w);
        stream(tail);
      } else {
        const ends = open.slice().sort(() => rand() - 0.5);
        if (m && ends.length) {
          const e = edgePoint(ends.find((s) => s === (m.side ^ 1)) != null && rand() < 0.6 ? m.side ^ 1 : ends[0]);
          river(m.pts, m.end, m.dir, e.p, e.d, w);
        } else if (m) rest.unshift(m);
        else if (ends.length > 1) {
          // Across from side to side if there's a pair, else round a corner.
          const pair = ends.find((s) => ends.includes(s ^ 1));
          const [a, b] = pair != null ? [pair, pair ^ 1] : ends;
          const p = edgePoint(a);
          const q = edgePoint(b);
          const back = [];
          for (let d = PAD + 60; d >= 0; d -= 60) back.push({ x: p.p.x + p.d.x * d, y: p.p.y + p.d.y * d, w });
          river(back, p.p, { x: -p.d.x, y: -p.d.y }, q.p, q.d, w);
        } else lake(cx, cy, 120);
      }
    }
    if (kind === 'coast') {
      // The sea lies on the far side, or wherever next door's already is.
      const s0 = seas.find((s) => s.from <= -s.half + 20 || s.to >= s.half - 20);
      let out = s0 ? (s0.side < 2 ? (s0.from <= -s0.half + 20 ? 2 : 3) : s0.from <= -s0.half + 20 ? 0 : 1) : null;
      // Not on a side that a road leaves by, if there's a choice.
      const dry = open.filter((s) => !roads.some((q) => Math.abs(s < 2 ? q[3].x - (s ? r.x1 : r.x0) : q[3].y - (s === 3 ? r.y1 : r.y0)) < 1));
      const best = dry.length ? dry : open;
      if (out == null || !open.includes(out)) out = best.find((s) => !open.includes(s ^ 1)) ?? best[0] ?? 0;
      const flat = out < 2;
      const sgn = out % 2 ? 1 : -1;
      const deep = flat ? START.x : START.y;
      const p1 = rand() * 6;
      const wave = (u) => 0.13 * deep * Math.sin(u / 300 + p1) + 0.07 * deep * Math.sin(u / 140 + p1 * 3);
      const pins = [];
      for (const s of seas) {
        if (s.side < 2 === flat) continue;
        const edge = sgn > 0 ? s.from : s.to;
        const u = s.side < 2 ? (s.side ? START.x : -START.x) : s.side === 3 ? START.y : -START.y;
        pins.push({ u, v: sgn * edge });
      }
      const base = deep * (0.02 + rand() * 0.2);
      const shore = (u) => {
        if (!pins.length) return base + wave(u);
        const at0 = (p) => p.v - wave(p.u);
        if (pins.length > 1) return at0(pins[0]) + (at0(pins[1]) - at0(pins[0])) * clamp((u - pins[0].u) / (pins[1].u - pins[0].u), 0, 1) + wave(u);
        return at0(pins[0]) + (base - at0(pins[0])) * ss(0, 900, Math.abs(u - pins[0].u)) + wave(u);
      };
      parts.push((x, y) => {
        const u = flat ? y - cy : x - cx;
        const v = sgn * (flat ? x - cx : y - cy);
        return shore(u) + noise.at(x / 80, y / 80) * 22 - v;
      });
      for (const m of rest.splice(0)) {
        const u = (rand() - 0.5) * (flat ? START.y : START.x);
        const v = sgn * (shore(u) + 60);
        const b = flat ? { x: cx + v, y: cy + u } : { x: cx + u, y: cy + v };
        river(m.pts, m.end, m.dir, b, { x: OUT[out][0], y: OUT[out][1] }, 34);
      }
    }
    // Any other river that reaches this far ends in a pool.
    for (const m of rest) {
      stream(m.pts);
      const R = kind === 'lakes' ? 78 : 46;
      lake(m.end.x + m.dir.x * R * 0.7, m.end.y + m.dir.y * R * 0.7, R, 0.8);
    }
    const pools = { lakes: 4, woods: 2, meadow: 1, hills: 1 }[kind] || 0;
    const got = [];
    for (let k = 0; k < 90 && got.length < pools; k++) {
      const R = kind === 'lakes' ? 58 + rand() * 60 : 34 + rand() * 24;
      const x = cx + (rand() * 2 - 1) * (START.x - R - 40);
      const y = cy + (rand() * 2 - 1) * (START.y - R - 40);
      if (lines.some((l) => nearest(l, x, y).d < R + 70)) continue;
      if (got.some((q) => Math.hypot(q.x - x, q.y - y) < q.R + R + 130)) continue;
      if (near.some((o) => gapTo(o, x, y) < R + 60) || mouths.some((m) => Math.hypot(m.end.x - x, m.end.y - y) < R + 150)) continue;
      // A pool can't lie on ground that has to be high.
      if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => lowAt(x + a * (R + 20), y + b * (R + 20)) > 2)) continue;
      got.push({ x, y, R });
      lake(x, y, R);
    }

    // ---------------------------------------------- sample it, easing over from next door
    const own = (x, y) => {
      let d = 90;
      for (const f of parts) d = Math.min(d, f(x, y));
      return Math.max(d, -DEEP);
    };
    // Only take care near a shore; a loose grid does for the rest.
    const step = 4;
    const cw = Math.ceil(gw / step) + 1;
    const ch = Math.ceil(gh / step) + 1;
    const coarse = new Float32Array(cw * ch);
    for (let q = 0, k = 0; q < ch; q++) for (let p = 0; p < cw; p++) coarse[k++] = own(ox + p * step * CELL, oy + q * step * CELL);
    const wat = new Float32Array(n);
    const hil = new Float32Array(n);
    // Uneven, so that a shore closing off doesn't run straight along the join.
    const jag = new Float32Array(n);
    for (let v = 0, k = 0; v < gh; v++) {
      for (let u = 0; u < gw; u++, k++) {
        const x = ox + u * CELL;
        const y = oy + v * CELL;
        if (gap[k] < PAD) jag[k] = clamp(1.25 + noise.at(x / 260 + 3, y / 260 + 8) * 1.05 + noise.at(x / 70 + 9, y / 70 + 4) * 0.3, SHORE / PAD, 2.4);
      }
    }
    /** What the neighbours make of a point, each counting for less the further in it is. */
    const ease = (mine, key, reach) => {
      near.forEach((o, m) => {
        const d = dist[m];
        o.share = o.share || new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const s = d[k] >= PAD ? 1 : ss(0, reach, d[k] * (reach < PAD ? jag[k] : 1));
          o.share[k] = s >= 1 ? 0 : (1 - s) / Math.max(s, 1e-7);
        }
      });
      for (let v = 0, k = 0; v < gh; v++) {
        for (let u = 0; u < gw; u++, k++) {
          if (gap[k] >= PAD) continue;
          let sum = 1;
          let h = mine[k];
          for (const o of near) {
            const q = o.share[k];
            if (!q) continue;
            sum += q;
            h += q * o[key][clamp(v + (oy - o.oy) / CELL, 0, o.gh - 1) * o.gw + clamp(u + (ox - o.ox) / CELL, 0, o.gw - 1)];
          }
          mine[k] = h / sum;
        }
      }
      return mine;
    };
    for (let v = 0, k = 0; v < gh; v++) {
      for (let u = 0; u < gw; u++, k++) {
        const c = Math.floor(v / step) * cw + Math.floor(u / step);
        const lo = Math.min(coarse[c], coarse[c + 1], coarse[c + cw], coarse[c + cw + 1]);
        const hi = Math.max(coarse[c], coarse[c + 1], coarse[c + cw], coarse[c + cw + 1]);
        wat[k] = !gap[k] ? 0 : lo >= 80 ? 90 : hi <= -80 ? hi : own(ox + u * CELL, oy + v * CELL);
      }
    }
    ease(wat, 'wat', SHORE);
    // Where the roads carried on through here can cross on a low bridge. The land stays dry under the
    // rest of them: near their ends, where the next piece joins on, and where the water is too wide.
    const spans = lines.map((l) => {
      const out = [];
      let on = null;
      for (let d = 0; d <= l.len; d += 5) {
        const p = along(l, d, {});
        const wet = d < l.len - 4 && wat[clamp(Math.round((p.y - oy) / CELL), 0, gh - 1) * gw + clamp(Math.round((p.x - ox) / CELL), 0, gw - 1)] < 10;
        if (wet && on === null) on = d;
        if (wet || on === null) continue;
        if (on > 70 && d < l.len - 70 && d - on < 150) out.push([on - 30, d + 30]);
        on = null;
      }
      return out;
    });
    const loose = [];
    for (let v = 0; v < gh + 2; v += 2) for (let u = 0; u < gw + 2; u += 2) loose.push(noise.at((ox + u * CELL) / 760 + 11, (oy + v * CELL) / 760 + 5) * 0.75 + noise.at((ox + u * CELL) / 380 + 20, (oy + v * CELL) / 380 + 8) * 0.25);
    const lw = Math.ceil((gw + 2) / 2);
    for (let v = 0, k = 0; v < gh; v++) {
      for (let u = 0; u < gw; u++, k++) {
        if (gap[k] > 0) {
          let w = least[k] ? Math.max(wat[k], least[k] / (SLOPE * 0.9) - DEEP * (1 - ss(0, 5, least[k]))) : wat[k]; // the shore keeps clear of ground that has to be high
          lines.forEach((l, i) => {
            const at = nearest(l, ox + u * CELL, oy + v * CELL);
            if (at.d > 32 + DEEP) return;
            let near = 1; // 0 where there's a bridge
            for (const [a, b] of spans[i]) near = Math.min(near, ss(0, 40, Math.max(a - at.u, at.u - b)));
            w = Math.max(w, 32 - at.d - (1 - near) * (32 + DEEP));
          });
          wat[k] = clamp(w, -DEEP, DEEP);
        }
        const q = (v >> 1) * lw + (u >> 1);
        const [s, t] = [(u & 1) / 2, (v & 1) / 2];
        const rough = (loose[q] * (1 - s) + loose[q + 1] * s) * (1 - t) + (loose[q + lw] * (1 - s) + loose[q + lw + 1] * s) * t;
        hil[k] = K.tall * ss(K.cut, 0.42, rough) * ss(18, 110, wat[k]);
      }
    }
    settleHills(hil, wat, gw, gh, K.steep * CELL);
    ease(hil, 'hil', PAD);
    for (let k = 0; k < n; k++) if (gap[k] > 0) hil[k] = wat[k] < 6 ? least[k] : Math.max(hil[k], least[k]);
    limitSlopes(hil, gap, gw, gh, SLOPE * CELL, 1);
    const round = Float32Array.from(hil);
    sweep(round, gw, gh, 4, 0);
    for (let k = 0; k < n; k++) hil[k] += (round[k] - hil[k]) * ss(0, 90, gap[k]) * ss(2, 30, wat[k]);
    const ovr = ease(calm(hil, gw, gh, 1), 'ovr', PAD);
    const und = ease(calm(hil, gw, gh, -1), 'und', PAD);
    for (let k = 0; k < n; k++) {
      ovr[k] = Math.max(ovr[k], hil[k]);
      und[k] = Math.min(und[k], hil[k]);
    }
    for (const o of near) delete o.share;
    return { ...r, kind, roads, gw, gh, ox, oy, wat, hil, ovr, und };
  }
  /** Lower (sign 1) or raise (-1) land until no slope is steeper than `most`, leaving it alone where gap is 0. */
  function limitSlopes(g, gap, w, n, most, sign) {
    const far = most * Math.SQRT2;
    const pull = (k, j, m) => {
      if ((g[k] - g[j]) * sign > m) g[k] = g[j] + m * sign;
    };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (!gap[k]) continue;
        if (x) pull(k, k - 1, most);
        if (y) pull(k, k - w, most);
        if (x && y) pull(k, k - w - 1, far);
        if (y && x < w - 1) pull(k, k - w + 1, far);
      }
    }
    for (let y = n - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const k = y * w + x;
        if (!gap[k]) continue;
        if (x < w - 1) pull(k, k + 1, most);
        if (y < n - 1) pull(k, k + w, most);
        if (x < w - 1 && y < n - 1) pull(k, k + w + 1, far);
        if (y < n - 1 && x) pull(k, k + w - 1, far);
      }
    }
  }

  /**
   * The land of an endless town. list: the areas added so far, [{ i, j, kind, roads }], in order.
   * The object keeps its identity as it grows, so everything reading it sees the new land.
   */
  TP.makeWorld = function (map, seed, list = []) {
    const base = TP.makeLand(map, seed);
    // The first area is the middle of an ordinary map.
    const first = { ...rectOf(0, 0), kind: map, roads: [], gw: Math.round((SIZE.x + PAD * 2) / CELL) + 1, gh: Math.round((SIZE.y + PAD * 2) / CELL) + 1, ox: -START.x - PAD, oy: -START.y - PAD };
    for (const key of ['wat', 'hil', 'ovr', 'und']) {
      const g = (first[key] = new Float32Array(first.gw * first.gh));
      for (let v = 0, k = 0; v < first.gh; v++) {
        for (let u = 0; u < first.gw; u++, k++) {
          const q = base[key][Math.round((first.oy + v * CELL - base.oy) / CELL) * base.gw + Math.round((first.ox + u * CELL - base.ox) / CELL)];
          g[k] = key === 'wat' ? clamp(q, -DEEP, DEEP) : q;
        }
      }
    }
    const land = { map, seed, C: CELL, M: PADDED, noise: base.noise, areas: [first], endless: true };
    const tried = new Map(); // areas worked out for a preview
    const keyOf = (s) => [s.i, s.j, s.kind, land.areas.length].join();
    land.look = (spec) => {
      const key = keyOf(spec);
      if (!tried.has(key)) {
        if (tried.size > 11) tried.delete(tried.keys().next().value);
        tried.set(key, layArea(land.areas, { ...spec, seed }, base.noise));
      }
      return tried.get(key);
    };
    land.add = (spec) => {
      const a = land.look(spec);
      tried.clear();
      land.areas.push(a);
      stitch();
      return a;
    };
    /** Put the areas together into the one grid that everything reads. */
    function stitch() {
      const A = land.areas;
      const box = { x0: Math.min(...A.map((a) => a.x0)), y0: Math.min(...A.map((a) => a.y0)), x1: Math.max(...A.map((a) => a.x1)), y1: Math.max(...A.map((a) => a.y1)) };
      const gw = Math.round((box.x1 - box.x0 + PADDED * 2) / CELL) + 1;
      const gh = Math.round((box.y1 - box.y0 + PADDED * 2) / CELL) + 1;
      const ox = box.x0 - PADDED;
      const oy = box.y0 - PADDED;
      const g = { wat: new Float32Array(gw * gh), hil: new Float32Array(gw * gh), ovr: new Float32Array(gw * gh), und: new Float32Array(gw * gh) };
      for (let v = 0, k = 0; v < gh; v++) {
        for (let u = 0; u < gw; u++, k++) {
          const x = ox + u * CELL;
          const y = oy + v * CELL;
          let a = null;
          let d = Infinity;
          for (const q of A) {
            const e = gapTo(q, x, y);
            if (e < d) {
              d = e;
              a = q;
              if (!e) break;
            }
          }
          const cu = clamp(Math.round((x - a.ox) / CELL), 0, a.gw - 1);
          const cv = clamp(Math.round((y - a.oy) / CELL), 0, a.gh - 1);
          const q = cv * a.gw + cu;
          for (const key in g) g[key][k] = a[key][q];
        }
      }
      Object.assign(land, g, { box, gw, gh, ox, oy });
    }
    const read = (key) => (x, y) => {
      const { gw, gh, ox, oy } = land;
      const g = land[key];
      const u = clamp((x - ox) / CELL, 0, gw - 1.001);
      const v = clamp((y - oy) / CELL, 0, gh - 1.001);
      const i = Math.floor(u);
      const j = Math.floor(v);
      const s = u - i;
      const t = v - j;
      const k = j * gw + i;
      return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + gw] * (1 - s) + g[k + gw + 1] * s) * t;
    };
    Object.assign(land, { water: read('wat'), hill: read('hil'), over: read('ovr'), under: read('und') });
    for (const s of list) land.areas.push(layArea(land.areas, { ...s, seed }, base.noise));
    stitch();
    return land;
  };
})(window.WorkGames);
