// Throughput: seeded town generator. Plain script: adds WorkGames.throughput.generate().
//
// The road network grows on a warped, jittered lattice: neighbouring lattice points may be
// joined by a road, so roads never cross except at junctions. Town cores get dense streets, the
// countryside sparse ones, a few arterials run edge to edge, and an optional river splits the map
// with one or two bridges (more can be bought later). Everything comes from the seed, so a save
// only needs the seed and options plus what the player changed.
(function (WG) {
  'use strict';
  const TP = (WG.throughput = WG.throughput || {});

  const S = 150; // lattice spacing (world px, about a metre each)
  const M = 110; // margin between the lattice and the world edge

  TP.SIZES = {
    small: { cols: 16, rows: 11, cores: 2, districts: 4, label: 'Small' },
    medium: { cols: 20, rows: 13, cores: 3, districts: 5, label: 'Medium' },
    large: { cols: 25, rows: 16, cores: 4, districts: 6, label: 'Large' },
  };

  // ------------------------------------------------------------------ goods and sites
  TP.GOODS = {
    logs: { name: 'Logs', color: '#8b5a3c', value: 30, tier: 0 },
    grain: { name: 'Grain', color: '#d9b43c', value: 25, tier: 0 },
    ore: { name: 'Ore', color: '#b0503f', value: 35, tier: 0 },
    sand: { name: 'Sand', color: '#d8c49a', value: 20, tier: 0 },
    planks: { name: 'Planks', color: '#e0a15e', value: 70, tier: 1 },
    flour: { name: 'Flour', color: '#f3ecd9', value: 60, tier: 1 },
    steel: { name: 'Steel', color: '#7d93ad', value: 90, tier: 1 },
    glass: { name: 'Glass', color: '#86dbe6', value: 65, tier: 1 },
    tools: { name: 'Tools', color: '#4a72b0', value: 170, tier: 2 },
    bread: { name: 'Bread', color: '#e5893a', value: 140, tier: 2 },
    furniture: { name: 'Furniture', color: '#a066c0', value: 280, tier: 2 },
    windows: { name: 'Windows', color: '#33b3a3', value: 260, tier: 2 },
  };

  // rate: units (sources) or batches (factories) per minute at level 0.
  TP.SITE_TYPES = {
    forest: { kind: 'source', name: 'Forest', out: 'logs', rate: 8, w: 78, d: 54 },
    farm: { kind: 'source', name: 'Farm', out: 'grain', rate: 8, w: 78, d: 54 },
    mine: { kind: 'source', name: 'Mine', out: 'ore', rate: 7, w: 74, d: 52 },
    pit: { kind: 'source', name: 'Sand Pit', out: 'sand', rate: 9, w: 74, d: 52 },
    sawmill: { kind: 'factory', name: 'Sawmill', in: { logs: 1 }, out: 'planks', rate: 7, w: 84, d: 56 },
    mill: { kind: 'factory', name: 'Flour Mill', in: { grain: 1 }, out: 'flour', rate: 7, w: 84, d: 56 },
    smelter: { kind: 'factory', name: 'Smelter', in: { ore: 1 }, out: 'steel', rate: 6, w: 84, d: 56 },
    glassworks: { kind: 'factory', name: 'Glassworks', in: { sand: 1 }, out: 'glass', rate: 7, w: 84, d: 56 },
    toolworks: { kind: 'factory', name: 'Toolworks', in: { steel: 1 }, out: 'tools', rate: 5, w: 84, d: 56 },
    bakery: { kind: 'factory', name: 'Bakery', in: { flour: 1 }, out: 'bread', rate: 6, w: 80, d: 52 },
    furniture: { kind: 'factory', name: 'Furniture Works', in: { planks: 1, steel: 1 }, out: 'furniture', rate: 4, w: 88, d: 58 },
    windows: { kind: 'factory', name: 'Window Works', in: { glass: 1, planks: 1 }, out: 'windows', rate: 4, w: 88, d: 58 },
    market: { kind: 'market', name: 'Market', w: 70, d: 46 },
    railyard: { kind: 'export', name: 'Rail Yard', w: 112, d: 48 },
  };

  // What each district brings, in unlock order. Smaller towns fold the late lists together.
  const PLAN = [
    ['forest', 'farm', 'sawmill', 'mill', 'market', 'railyard'],
    ['mine', 'smelter', 'market', 'forest'],
    ['pit', 'glassworks', 'toolworks', 'farm'],
    ['furniture', 'bakery', 'market', 'mine'],
    ['windows', 'pit', 'market', 'forest'],
    ['furniture', 'smelter', 'market', 'farm'],
  ];

  // ------------------------------------------------------------------ random and noise
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  TP.mulberry32 = mulberry32;

  function makeNoise(rand) {
    const perm = new Uint16Array(512);
    const vals = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      perm[i] = i;
      vals[i] = rand() * 2 - 1;
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = perm[i];
      perm[i] = perm[j];
      perm[j] = t;
    }
    for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
    const at = (x, y) => vals[perm[(perm[x & 255] + (y & 255)) & 511] & 255];
    const fade = (t) => t * t * (3 - 2 * t);
    const noise = (x, y) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const u = fade(x - xi);
      const w = fade(y - yi);
      const a = at(xi, yi);
      const b = at(xi + 1, yi);
      const c = at(xi, yi + 1);
      const d = at(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
    };
    noise.fbm = (x, y) => noise(x, y) * 0.6 + noise(x * 2.1 + 17, y * 2.1 + 3) * 0.3 + noise(x * 4.3 + 41, y * 4.3 + 29) * 0.1;
    return noise;
  }
  TP.makeNoise = makeNoise;

  // ------------------------------------------------------------------ geometry helpers
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  TP.segDist = segDist;
  function segsCross(a, b, c, d) {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = o(a, b, c);
    const d2 = o(a, b, d);
    const d3 = o(c, d, a);
    const d4 = o(c, d, b);
    return d1 * d2 < 0 && d3 * d4 < 0;
  }
  TP.segsCross = segsCross;

  /** Uniform Catmull-Rom through points, `steps` samples per span, ends kept exact. */
  function smooth(points, steps = 6) {
    if (points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
    const out = [];
    const P = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = P(i - 1);
      const p1 = P(i);
      const p2 = P(i + 1);
      const p3 = P(i + 2);
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        out.push({
          x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        });
      }
    }
    const last = points[points.length - 1];
    out.push({ x: last.x, y: last.y });
    return out;
  }
  TP.smooth = smooth;

  /**
   * Split a node/edge graph into chains between key nodes (degree ≠ 2, sites and exits): each
   * chain becomes one road. Returns [{ nodes: [ids], edges: [edge indices] }].
   */
  TP.chains = function (nodes, edges) {
    const adj = new Map();
    edges.forEach((e, idx) => {
      for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) {
        if (!adj.has(p)) adj.set(p, []);
        adj.get(p).push({ to: q, idx });
      }
    });
    const isKey = (id) => {
      const n = nodes[id];
      return n.kind !== 'lattice' || (adj.get(id) || []).length !== 2;
    };
    const used = new Set();
    const chains = [];
    for (const [start, list] of adj) {
      if (!isKey(start)) continue;
      for (const first of list) {
        if (used.has(first.idx)) continue;
        const chain = { nodes: [start], edges: [] };
        let cur = start;
        let step = first;
        for (;;) {
          used.add(step.idx);
          chain.edges.push(step.idx);
          chain.nodes.push(step.to);
          cur = step.to;
          if (isKey(cur)) break;
          const next = adj.get(cur).find((s) => !used.has(s.idx));
          if (!next) break;
          step = next;
        }
        chains.push(chain);
      }
    }
    return chains;
  };

  // ------------------------------------------------------------------ names
  const NAME_A = ['Ash', 'Brack', 'Cole', 'Dun', 'Elm', 'Fen', 'Gar', 'Holt', 'Ivel', 'Kirk', 'Lang', 'Mere', 'North', 'Oak', 'Pell', 'Red', 'Stan', 'Thorn', 'Wick', 'Yarrow', 'Bram', 'Clay', 'Hazel', 'Lynd'];
  const NAME_B = ['ford', 'ley', 'wick', 'ton', 'mouth', 'by', 'stead', 'field', 'brook', 'haven', 'combe', 'bury', 'hurst', 'wood', 'gate', 'moor'];
  function makeName(rand, used) {
    for (let k = 0; k < 40; k++) {
      const name = NAME_A[Math.floor(rand() * NAME_A.length)] + NAME_B[Math.floor(rand() * NAME_B.length)];
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    return `District ${used.size + 1}`;
  }

  // ------------------------------------------------------------------ generator
  /**
   * opts: { seed, size: 'small'|'medium'|'large', river: boolean }
   * Returns the world: nodes, edges, river, districts, sites, projects, houses, trees, ...
   */
  TP.generate = function (opts) {
    const seed = opts.seed >>> 0;
    const cfg = TP.SIZES[opts.size] || TP.SIZES.medium;
    const rand = mulberry32(seed * 2654435761 + 1013904223);
    const noise = makeNoise(rand);
    const noise2 = makeNoise(rand);
    const { cols, rows } = cfg;
    const W = (cols - 1) * S + 2 * M;
    const H = (rows - 1) * S + 2 * M;
    const range = (a, b) => a + rand() * (b - a);

    // ---- lattice points, warped and jittered (border points stay on the border line)
    const nodes = [];
    const warpL = 1600;
    const warpA = 0.34 * S;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        let x = M + i * S;
        let y = M + j * S;
        const onX = i === 0 || i === cols - 1;
        const onY = j === 0 || j === rows - 1;
        if (!onX) x += warpA * noise(x / warpL, y / warpL) + (rand() - 0.5) * 0.28 * S;
        if (!onY) y += warpA * noise2(x / warpL + 9, y / warpL + 9) + (rand() - 0.5) * 0.28 * S;
        nodes.push({ id: nodes.length, i, j, x, y, kind: 'lattice', removed: false });
      }
    }
    const at = (i, j) => (i >= 0 && j >= 0 && i < cols && j < rows ? nodes[j * cols + i] : null);

    // ---- town cores; the first, biggest one is near the middle and is where you start
    const cores = [];
    for (let k = 0; k < cfg.cores; k++) {
      for (let tries = 0; tries < 300; tries++) {
        const lo = k === 0 ? 0.32 : 0.12;
        const hi = k === 0 ? 0.68 : 0.88;
        const i = Math.round(range(cols * lo, cols * hi));
        const j = Math.round(range(rows * (k === 0 ? 0.35 : 0.18), rows * (k === 0 ? 0.65 : 0.82)));
        const p = at(Math.max(2, Math.min(cols - 3, i)), Math.max(2, Math.min(rows - 3, j)));
        const r = S * (k === 0 ? 3.3 : range(2.1, 2.9));
        if (cores.every((c) => dist(c, p) > (c.r + r) * 0.95)) {
          cores.push({ x: p.x, y: p.y, r, i: p.i, j: p.j });
          break;
        }
      }
    }
    const density = (x, y) => {
      let d = 0;
      for (const c of cores) d = Math.max(d, Math.exp(-((Math.hypot(x - c.x, y - c.y) / c.r) ** 2)));
      return d;
    };

    // ---- river: west to east with meanders, clear of the start core's centre
    let river = null;
    if (opts.river) {
      const amp = range(90, 170);
      const wave = range(900, 1500);
      const phase = range(0, Math.PI * 2);
      const slope = range(-0.18, 0.18);
      const width = range(62, 80);
      const start = cores[0];
      let best = null;
      for (let t = 0; t < 40; t++) {
        const y0 = range(H * 0.22, H * 0.78);
        const fy = (x) => y0 + slope * (x - W / 2) + amp * Math.sin((x / wave) * Math.PI * 2 + phase) + 50 * noise(x / 500, 77);
        const d = Math.abs(fy(start.x) - start.y);
        const score = d < 190 ? -1000 + d : -Math.abs(d - 320);
        if (!best || score > best.score) best = { score, fy };
      }
      const pts = [];
      for (let x = -60; x <= W + 60; x += 24) pts.push({ x, y: best.fy(x) });
      river = { pts, width, fy: best.fy };
    }
    const riverDist = (x, y) => {
      if (!river) return Infinity;
      let d = Infinity;
      const pts = river.pts;
      const i0 = Math.max(0, Math.floor((x + 60) / 24) - 12);
      const i1 = Math.min(pts.length - 1, i0 + 24);
      for (let i = i0; i < i1; i++) d = Math.min(d, segDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y));
      return d;
    };
    const side = (p) => (river ? (p.y < river.fy(p.x) ? -1 : 1) : 0);
    if (river) for (const n of nodes) if (riverDist(n.x, n.y) < river.width / 2 + 26) n.removed = true;

    // ---- candidate edges between lattice neighbours
    const cand = [];
    const candKey = new Map();
    const wet = (a, b) => {
      for (let k = 0; k <= 12; k++) if (riverDist(a.x + ((b.x - a.x) * k) / 12, a.y + ((b.y - a.y) * k) / 12) < river.width / 2 + 8) return true;
      return false;
    };
    for (const n of nodes) {
      if (n.removed) continue;
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        let m = at(n.i + di, n.j + dj);
        if (!m) continue;
        // Where the river swallowed the next point, a bridge may jump straight to the one beyond.
        if (m.removed) {
          m = river ? at(n.i + 2 * di, n.j + 2 * dj) : null;
          if (!m || m.removed || side(n) === side(m)) continue;
        }
        const cross = river ? side(n) !== side(m) : false;
        if (river && !cross && wet(n, m)) continue; // a meander cuts this link: no road here
        const e = { a: n.id, b: m.id, cross, on: false, arterial: false, bridge: false };
        candKey.set(`${n.id}-${m.id}`, cand.length);
        cand.push(e);
      }
    }
    const candOf = (a, b) => cand[candKey.get(a < b ? `${a}-${b}` : `${b}-${a}`)];

    // ---- arterials: a row through the start core, maybe another row, and a column or two
    const lines = [];
    lines.push({ row: true, k: cores[0].j });
    if (cores[1] && Math.abs(cores[1].j - cores[0].j) > 2) lines.push({ row: true, k: cores[1].j });
    lines.push({ row: false, k: cores[0].i });
    const otherCol = cores.slice(1).find((c) => Math.abs(c.i - cores[0].i) > 3);
    if (otherCol) lines.push({ row: false, k: otherCol.i });
    const bridgesFromArterials = [];
    for (const line of lines) {
      const len = line.row ? cols : rows;
      let a = null;
      for (let t = 0; t < len; t++) {
        const b = line.row ? at(t, line.k) : at(line.k, t);
        if (b.removed) continue;
        const e = a && candOf(a.id, b.id);
        a = b;
        if (!e) continue;
        if (e.cross) bridgesFromArterials.push(e);
        else {
          e.on = true;
          e.arterial = true;
        }
      }
    }

    // ---- streets: dense in town, sparse outside
    for (const e of cand) {
      if (e.on || e.cross) continue;
      const a = nodes[e.a];
      const b = nodes[e.b];
      const d = density((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (rand() < 0.08 + 0.84 * Math.pow(d, 0.7)) e.on = true;
    }

    // ---- bridges: arterial crossings first, else the crossing nearest the start
    if (river) {
      const byStart = (e) => dist(nodes[e.a], cores[0]) + dist(nodes[e.b], cores[0]);
      bridgesFromArterials.sort((p, q) => byStart(p) - byStart(q));
      const chosen = bridgesFromArterials.slice(0, 2);
      if (!chosen.length) {
        const crossing = cand.filter((e) => e.cross).sort((p, q) => byStart(p) - byStart(q));
        if (crossing[0]) chosen.push(crossing[0]);
      }
      for (const e of chosen) {
        e.on = true;
        e.bridge = true;
      }
    }

    // ---- connect everything to the start core's component (0-1 BFS over candidate edges)
    const nodeAdj = new Map();
    for (const e of cand) {
      if (e.cross && !e.bridge) continue;
      for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) {
        if (!nodeAdj.has(p)) nodeAdj.set(p, []);
        nodeAdj.get(p).push({ to: q, e });
      }
    }
    const startNode = nodes.filter((n) => !n.removed).sort((p, q) => dist(p, cores[0]) - dist(q, cores[0]))[0];
    function componentOf(root) {
      const seen = new Set([root]);
      const stack = [root];
      while (stack.length) {
        const id = stack.pop();
        for (const s of nodeAdj.get(id) || []) if (s.e.on && !seen.has(s.to)) {
          seen.add(s.to);
          stack.push(s.to);
        }
      }
      return seen;
    }
    for (let guard = 0; guard < 400; guard++) {
      const main = componentOf(startNode.id);
      const stray = nodes.find((n) => !n.removed && !main.has(n.id) && (nodeAdj.get(n.id) || []).some((s) => s.e.on));
      if (!stray) break;
      // Cheapest path from the stray component to the main one, preferring existing roads.
      const strayComp = componentOf(stray.id);
      const cost = new Map();
      const prev = new Map();
      const dq = [];
      for (const id of strayComp) {
        cost.set(id, 0);
        dq.push(id);
      }
      let hit = null;
      while (dq.length) {
        const id = dq.shift();
        if (main.has(id)) {
          hit = id;
          break;
        }
        for (const s of nodeAdj.get(id) || []) {
          const c = cost.get(id) + (s.e.on ? 0 : 1);
          if (c < (cost.has(s.to) ? cost.get(s.to) : Infinity)) {
            cost.set(s.to, c);
            prev.set(s.to, s.e);
            if (s.e.on) dq.unshift(s.to);
            else dq.push(s.to);
          }
        }
      }
      if (hit === null) {
        // Cut off (e.g. by the river with no bridge): drop it.
        for (const id of strayComp) for (const s of nodeAdj.get(id) || []) s.e.on = false;
        continue;
      }
      for (let id = hit; prev.has(id) && !strayComp.has(id); ) {
        const e = prev.get(id);
        e.on = true;
        id = e.a === id ? e.b : e.a;
      }
    }

    // ---- drop roads that cross after warping (rare), then prune dead ends
    let edges = cand.filter((e) => e.on);
    for (let p = 0; p < edges.length; p++) {
      for (let q = p + 1; q < edges.length; q++) {
        const e = edges[p];
        const f = edges[q];
        if (!e.on || !f.on || e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
        const A = nodes[e.a];
        const B = nodes[e.b];
        const C = nodes[f.a];
        const D = nodes[f.b];
        if (Math.max(A.x, B.x) < Math.min(C.x, D.x) || Math.max(C.x, D.x) < Math.min(A.x, B.x)) continue;
        if (segsCross(A, B, C, D)) (e.arterial || e.bridge ? f : e).on = false;
      }
    }
    edges = cand.filter((e) => e.on);

    // ---- exits where arterials meet the map edge
    const exitNodes = [];
    const degree = new Map();
    const bump = (id, k) => degree.set(id, (degree.get(id) || 0) + k);
    for (const e of edges) {
      bump(e.a, 1);
      bump(e.b, 1);
    }
    for (const e of edges.filter((x) => x.arterial)) {
      for (const id of [e.a, e.b]) {
        const n = nodes[id];
        const border = n.i === 0 ? [-1, 0] : n.i === cols - 1 ? [1, 0] : n.j === 0 ? [0, -1] : n.j === rows - 1 ? [0, 1] : null;
        if (!border || exitNodes.some((x) => x.from === id)) continue;
        const ex = { id: nodes.length, x: n.x + border[0] * M, y: n.y + border[1] * M, kind: 'exit', removed: false, from: id };
        if (river && wet(n, ex)) continue;
        nodes.push(ex);
        exitNodes.push(ex);
        edges.push({ a: id, b: ex.id, on: true, arterial: true, exit: true });
        bump(id, 1);
        bump(ex.id, 1);
      }
    }

    // Iteratively remove dead-end lattice nodes (sites add their own dead ends later).
    for (let changed = true; changed; ) {
      changed = false;
      for (const e of edges) {
        if (!e.on) continue;
        for (const id of [e.a, e.b]) {
          if (nodes[id].kind === 'lattice' && degree.get(id) === 1) {
            e.on = false;
            bump(e.a, -1);
            bump(e.b, -1);
            changed = true;
            break;
          }
        }
      }
    }
    edges = edges.filter((e) => e.on);
    const active = new Set();
    for (const e of edges) {
      active.add(e.a);
      active.add(e.b);
    }

    // ---- districts: the start core, then farthest-point seeds, ordered by distance from start
    const activeNodes = [...active].map((id) => nodes[id]).filter((n) => n.kind === 'lattice');
    const seeds = [{ x: cores[0].x, y: cores[0].y }];
    for (const c of cores.slice(1)) seeds.push({ x: c.x, y: c.y });
    while (seeds.length < cfg.districts) {
      const scored = activeNodes.map((n) => ({ n, d: Math.min(...seeds.map((s) => dist(s, n))) })).sort((p, q) => q.d - p.d);
      const pickN = scored[Math.floor(rand() * Math.min(4, scored.length))].n;
      seeds.push({ x: pickN.x, y: pickN.y });
    }
    seeds.length = cfg.districts;
    const order = [0, ...seeds.slice(1).map((s, k) => ({ k: k + 1, d: dist(s, seeds[0]) })).sort((p, q) => p.d - q.d).map((o) => o.k)];
    const usedNames = new Set();
    const townName = makeName(rand, usedNames);
    const districts = order.map((k, idx) => ({ id: idx, x: seeds[k].x, y: seeds[k].y, name: idx === 0 ? `${townName} Centre` : makeName(rand, usedNames) }));
    const districtOf = (p) => {
      let best = 0;
      let bd = Infinity;
      districts.forEach((d, idx) => {
        const dd = Math.hypot(p.x - d.x, p.y - d.y);
        if (dd < bd) {
          bd = dd;
          best = idx;
        }
      });
      return best;
    };
    for (const n of nodes) n.district = districtOf(n);

    // ---- sites: each district's list, placed beside a road with clear space behind the gate
    const plan = PLAN.slice(0, cfg.districts).map((list) => list.slice());
    if (cfg.districts < PLAN.length) {
      const last = plan[plan.length - 1];
      for (const list of PLAN.slice(cfg.districts)) for (const t of list) if (TP.SITE_TYPES[t].kind === 'factory' && !plan.some((l) => l.includes(t))) last.push(t);
      if (!plan.some((l) => l.includes('pit'))) last.push('pit');
    }
    const roadSegs = () => edges.map((e) => [nodes[e.a], nodes[e.b], e]);
    const sites = [];
    const typeCount = {};
    plan.forEach((list, d) => {
      for (const type of list) {
        const spec = TP.SITE_TYPES[type];
        const segs = roadSegs();
        const want = spec.kind === 'source' ? 0.05 : spec.kind === 'market' ? 0.75 : 0.3;
        const candidates = activeNodes
          .map((n) => {
            // Prefer this district, then later ones (still locked), then earlier ones.
            let score = -Math.abs(density(n.x, n.y) - want) * 2 + rand() * 0.5 - (n.district === d ? 0 : n.district > d ? 3 : 5);
            if (type === 'railyard') score += 1.5 * (1 - Math.min(n.x - M, W - M - n.x, n.y - M, H - M - n.y) / (3 * S));
            return { n, score };
          })
          .sort((p, q) => q.score - p.score);
        let placed = null;
        // Passes relax the rules: own district with roomy spacing, then tighter, then anywhere.
        for (const pass of [{ own: true, gap: 1.6 }, { own: true, gap: 1.1 }, { own: false, gap: 1.1 }, { own: false, gap: 0.8 }]) {
        for (const { n } of candidates) {
          if (pass.own && n.district !== d) continue;
          if (sites.some((s) => Math.hypot(s.anchorX - n.x, s.anchorY - n.y) < pass.gap * S)) continue;
          const deg = degree.get(n.id) || 0;
          if (deg < 1 || deg > 3) continue;
          const incident = edges.filter((e) => e.a === n.id || e.b === n.id).map((e) => {
            const o = nodes[e.a === n.id ? e.b : e.a];
            return Math.atan2(o.y - n.y, o.x - n.x);
          });
          let best = null;
          for (let k = 0; k < 16; k++) {
            const ang = (k / 16) * Math.PI * 2;
            if (incident.some((a) => Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))) < 0.9)) continue;
            const dx = Math.cos(ang);
            const dy = Math.sin(ang);
            const gate = { x: n.x + dx * 58, y: n.y + dy * 58 };
            const cx = gate.x + dx * (spec.d / 2 + 6);
            const cy = gate.y + dy * (spec.d / 2 + 6);
            const px = -dy;
            const py = dx;
            const pts = [gate, { x: cx, y: cy }];
            for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]) {
              pts.push({ x: cx + dx * (u * spec.d) / 2 + px * (v * spec.w) / 2, y: cy + dy * (u * spec.d) / 2 + py * (v * spec.w) / 2 });
            }
            let clear = Infinity;
            for (const p of pts) {
              if (p.x < 30 || p.y < 30 || p.x > W - 30 || p.y > H - 30) clear = -1;
              for (const [A, B] of segs) {
                if (p === gate && (A.id === n.id || B.id === n.id)) continue;
                clear = Math.min(clear, segDist(p.x, p.y, A.x, A.y, B.x, B.y));
              }
              if (river) clear = Math.min(clear, riverDist(p.x, p.y) - river.width / 2);
              for (const s of sites) clear = Math.min(clear, Math.hypot(p.x - s.x, p.y - s.y) - Math.max(s.w, s.d) * 0.6);
            }
            if (clear > 24 && (!best || clear > best.clear)) best = { clear, ang, gate, cx, cy };
          }
          if (best) {
            placed = { n, ...best };
            break;
          }
        }
        if (placed) break;
        }
        if (!placed) continue;
        typeCount[type] = (typeCount[type] || 0) + 1;
        const gateNode = { id: nodes.length, x: placed.gate.x, y: placed.gate.y, kind: 'site', removed: false, district: placed.n.district };
        nodes.push(gateNode);
        const access = { a: placed.n.id, b: gateNode.id, on: true, access: true };
        edges.push(access);
        bump(placed.n.id, 1);
        bump(gateNode.id, 1);
        sites.push({
          id: sites.length,
          type,
          district: d,
          node: gateNode.id,
          anchor: placed.n.id,
          anchorX: placed.n.x,
          anchorY: placed.n.y,
          x: placed.cx,
          y: placed.cy,
          angle: placed.ang,
          w: spec.w,
          d: spec.d,
          name: `${spec.name}${typeCount[type] > 1 ? ' ' + typeCount[type] : ''}`,
        });
      }
    });

    // ---- planned projects: more bridges, and bypasses where the network makes a long detour
    const projects = [];
    const graphDist = (from, to) => {
      const adjL = new Map();
      for (const e of edges) {
        const len = dist(nodes[e.a], nodes[e.b]);
        for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) {
          if (!adjL.has(p)) adjL.set(p, []);
          adjL.get(p).push([q, len]);
        }
      }
      const best = new Map([[from, 0]]);
      const open = [[0, from]];
      while (open.length) {
        open.sort((p, q) => p[0] - q[0]);
        const [c, id] = open.shift();
        if (id === to) return c;
        if (c > best.get(id)) continue;
        for (const [q, len] of adjL.get(id) || []) {
          const nc = c + len;
          if (nc < (best.has(q) ? best.get(q) : Infinity)) {
            best.set(q, nc);
            open.push([nc, q]);
          }
        }
      }
      return Infinity;
    };
    const nearSite = (A, B) => sites.some((s) => segDist(s.x, s.y, A.x, A.y, B.x, B.y) < Math.max(s.w, s.d) * 0.7 + 18);
    const spaced = (p, list, min) => list.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > min);
    const planned = []; // [A, B] segments of projects so far
    const fits = (pairs) =>
      pairs.every(([a, b]) => {
        const A = nodes[a];
        const B = nodes[b];
        if (nearSite(A, B)) return false;
        const clash = (C, D, ids) => !ids.includes(a) && !ids.includes(b) && segsCross(A, B, C, D);
        return !edges.some((e) => clash(nodes[e.a], nodes[e.b], [e.a, e.b])) && !planned.some(([C, D]) => clash(C, D, [C.id, D.id]));
      });
    // Unused lattice links (never across the river) that can carry approach roads to a new bridge.
    const spare = new Map();
    for (const e of cand) {
      if (e.on || e.cross) continue;
      for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) {
        if (!spare.has(p)) spare.set(p, []);
        spare.get(p).push(q);
      }
    }
    const approach = (from, maxSteps) => {
      if (active.has(from)) return [];
      const prev = new Map([[from, -1]]);
      let frontier = [from];
      for (let step = 0; step < maxSteps; step++) {
        const next = [];
        for (const id of frontier) {
          for (const q of spare.get(id) || []) {
            if (prev.has(q) || nodes[q].kind !== 'lattice') continue;
            prev.set(q, id);
            if (active.has(q)) {
              const path = [];
              for (let c = q; prev.get(c) !== -1; c = prev.get(c)) path.push([prev.get(c), c]);
              return path;
            }
            next.push(q);
          }
        }
        frontier = next;
      }
      return null;
    };
    const lenOf = (pairs) => pairs.reduce((t, [a, b]) => t + dist(nodes[a], nodes[b]), 0);
    const addProject = (kind, pairs, cost, extra) => {
      const mid = pairs.length === 1 ? pairs[0] : pairs.find((pr) => kind !== 'bridge' || side(nodes[pr[0]]) !== side(nodes[pr[1]]));
      const A = nodes[mid[0]];
      const B = nodes[mid[1]];
      projects.push({ id: `p${projects.length}`, kind, edges: pairs, cost, x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, ...extra });
      for (const [a, b] of pairs) planned.push([nodes[a], nodes[b]]);
    };
    if (river) {
      const taken = edges.filter((e) => e.bridge).map((e) => ({ x: (nodes[e.a].x + nodes[e.b].x) / 2, y: (nodes[e.a].y + nodes[e.b].y) / 2 }));
      const crossings = cand.filter((e) => e.cross && !e.bridge).map((e) => ({ e, mid: { x: (nodes[e.a].x + nodes[e.b].x) / 2, y: (nodes[e.a].y + nodes[e.b].y) / 2 } }));
      // Shuffle (seeded), then prefer crossings near town where traffic will want them.
      for (const c of crossings) c.score = rand() * 0.6 - Math.hypot(c.mid.x - cores[0].x, c.mid.y - cores[0].y) / (6 * S);
      crossings.sort((p, q) => q.score - p.score);
      for (const { e, mid } of crossings) {
        if (projects.length >= 3) break;
        if (!spaced(mid, taken, 3.2 * S)) continue;
        const ra = approach(e.a, 3);
        const rb = approach(e.b, 3);
        if (!ra || !rb) continue;
        const pairs = [...ra.reverse().map(([p, q]) => [q, p]), [e.a, e.b], ...rb];
        if (!fits(pairs)) continue;
        const span = dist(nodes[e.a], nodes[e.b]);
        const cost = Math.round((30000 + span * 60 + (lenOf(pairs) - span) * 25) / 1000) * 1000;
        addProject('bridge', pairs, cost);
        taken.push(mid);
      }
    }
    const bypass = cand
      .filter((e) => !e.on && !e.cross && active.has(e.a) && active.has(e.b) && nodes[e.a].kind === 'lattice' && nodes[e.b].kind === 'lattice')
      .map((e) => ({ e, A: nodes[e.a], B: nodes[e.b] }))
      .map((c) => ({ ...c, ratio: graphDist(c.e.a, c.e.b) / dist(c.A, c.B) }))
      .filter((c) => c.ratio > 3)
      .sort((p, q) => q.ratio - p.ratio);
    const bypassTaken = [];
    for (const c of bypass) {
      if (bypassTaken.length >= 4) break;
      const mid = { x: (c.A.x + c.B.x) / 2, y: (c.A.y + c.B.y) / 2 };
      if (!spaced(mid, bypassTaken, 2.5 * S) || !fits([[c.e.a, c.e.b]])) continue;
      const len = dist(c.A, c.B);
      addProject('bypass', [[c.e.a, c.e.b]], Math.round((9000 + len * 45) / 500) * 500, { ratio: Math.round(c.ratio * 10) / 10 });
      bypassTaken.push(mid);
    }

    // ---- road polylines (for houses and trees to keep clear of)
    const chains = TP.chains(nodes, edges);
    const polys = chains.map((c) => smooth(c.nodes.map((id) => nodes[id])));
    const CELL = 64;
    const segHash = new Map();
    const hashAdd = (k, v) => {
      if (!segHash.has(k)) segHash.set(k, []);
      segHash.get(k).push(v);
    };
    for (const poly of polys) {
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i];
        const b = poly[i + 1];
        const x0 = Math.floor((Math.min(a.x, b.x) - 40) / CELL);
        const x1 = Math.floor((Math.max(a.x, b.x) + 40) / CELL);
        const y0 = Math.floor((Math.min(a.y, b.y) - 40) / CELL);
        const y1 = Math.floor((Math.max(a.y, b.y) + 40) / CELL);
        for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) hashAdd(`${gx},${gy}`, [a, b]);
      }
    }
    for (const [A, B] of planned) {
      const steps = Math.ceil(dist(A, B) / 30);
      for (let k = 0; k <= steps; k++) {
        const x = A.x + ((B.x - A.x) * k) / steps;
        const y = A.y + ((B.y - A.y) * k) / steps;
        for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) hashAdd(`${Math.floor(x / CELL) + gx},${Math.floor(y / CELL) + gy}`, [A, B]);
      }
    }
    const roadDist = (x, y) => {
      const list = segHash.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
      if (!list) return Infinity;
      let d = Infinity;
      for (const [a, b] of list) d = Math.min(d, segDist(x, y, a.x, a.y, b.x, b.y));
      return d;
    };
    const siteClear = (x, y, pad) => sites.every((s) => Math.hypot(x - s.x, y - s.y) > Math.max(s.w, s.d) * 0.62 + pad);

    // ---- houses along town streets (flat roofs, one or two rows deep)
    const houses = [];
    const occ = new Map();
    const occFree = (x, y, r) => {
      for (let gx = Math.floor((x - r) / 12); gx <= Math.floor((x + r) / 12); gx++) for (let gy = Math.floor((y - r) / 12); gy <= Math.floor((y + r) / 12); gy++) if (occ.has(`${gx},${gy}`)) return false;
      return true;
    };
    const occMark = (x, y, r) => {
      for (let gx = Math.floor((x - r) / 12); gx <= Math.floor((x + r) / 12); gx++) for (let gy = Math.floor((y - r) / 12); gy <= Math.floor((y + r) / 12); gy++) occ.set(`${gx},${gy}`, 1);
    };
    for (const poly of polys) {
      let along = rand() * 10;
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i];
        const b = poly[i + 1];
        const seg = dist(a, b);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const nx = -Math.sin(ang);
        const ny = Math.cos(ang);
        while (along < seg) {
          const x = a.x + ((b.x - a.x) * along) / seg;
          const y = a.y + ((b.y - a.y) * along) / seg;
          const dens = density(x, y);
          const w = range(11, 19);
          along += w + range(3, 9);
          if (dens < 0.18) continue;
          for (const sgn of [-1, 1]) {
            for (let row = 0; row < (dens > 0.55 ? 2 : 1); row++) {
              if (rand() > 0.3 + 0.7 * dens) continue;
              const h = range(9, 15);
              const off = 15 + h / 2 + range(0, 5) + row * range(17, 24);
              const hx = x + nx * sgn * off;
              const hy = y + ny * sgn * off;
              const r = Math.max(w, h) / 2;
              if (roadDist(hx, hy) < off - 3 || roadDist(hx, hy) < 9 + r * 0.9) continue;
              if (river && riverDist(hx, hy) < river.width / 2 + 8 + r) continue;
              if (!siteClear(hx, hy, 8 + r) || !occFree(hx, hy, r * 0.8)) continue;
              occMark(hx, hy, r * 0.8);
              houses.push(hx, hy, w, h, ang, Math.floor(rand() * 4));
            }
          }
        }
        along -= seg;
      }
    }

    // ---- trees in the countryside, in noisy clumps
    const trees = [];
    for (let y = 14; y < H - 8; y += 24) {
      for (let x = 14; x < W - 8; x += 24) {
        const tx = x + (rand() - 0.5) * 20;
        const ty = y + (rand() - 0.5) * 20;
        const dens = density(tx, ty);
        const clump = noise.fbm(tx / 380 + 50, ty / 380 + 50);
        if (dens > 0.28 || clump < 0.08 + dens * 0.5 || rand() < 0.25) continue;
        if (roadDist(tx, ty) < 15 || !siteClear(tx, ty, 10)) continue;
        if (river && riverDist(tx, ty) < river.width / 2 + 6) continue;
        if (!occFree(tx, ty, 4)) continue;
        trees.push(tx, ty, range(5, 9), Math.floor(rand() * 3));
      }
    }

    const finalNodes = nodes;
    return {
      seed,
      opts: { seed, size: opts.size in TP.SIZES ? opts.size : 'medium', river: !!opts.river },
      W,
      H,
      nodes: finalNodes,
      edges: edges.map((e) => ({ a: e.a, b: e.b, arterial: !!e.arterial, bridge: !!e.bridge, access: !!e.access, exit: !!e.exit })),
      density,
      noise,
      river: river ? { pts: river.pts, width: river.width } : null,
      riverDist,
      cores,
      districts,
      sites,
      projects,
      houses: new Float32Array(houses),
      trees: new Float32Array(trees),
      townName,
    };
  };

  /** Short code that recreates a town: size letter, river flag and seed, e.g. "MR-48213". */
  TP.townCode = (o) => `${o.size[0].toUpperCase()}${o.river ? 'R' : 'N'}-${o.seed}`;
  TP.parseTownCode = (code) => {
    const m = /^\s*([SML])([RN])-(\d{1,10})\s*$/i.exec(code || '');
    if (!m) return null;
    const size = { S: 'small', M: 'medium', L: 'large' }[m[1].toUpperCase()];
    return { size, river: m[2].toUpperCase() === 'R', seed: Number(m[3]) >>> 0 };
  };
})(window.WorkGames);
