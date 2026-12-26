// The asset library: props. Low-poly things to put in a 3D scene, built from shapes.js, with plain colours that a game
// changes to fit its own look. No page code, so it also runs in Node. Needs core.js and shapes.js.
//
//   const pine = L.props.pine({ height: 7, seed: 3, colours: { leaf: '#2f5e3a' } });
//   scene.add(L.three.object(THREE, pine, material));
//   const wood = L.props.scatter((r) => L.props.pine({ seed: r.int(1, 1e6) }), { count: 40, area: [60, 60], seed: 9 });
//
// Every prop is a mesh (shapes.js) that stands on y = 0, centred on x and z, faces +z if it has a front, and is in metres.
// o.seed changes the details (same seed, same prop); o.colours changes any of the colours named in INDEX.md. Some props have
// moving parts (mesh.parts: a car's wheels, a figure's arms, a chest's lid) and named points (mesh.anchors: where a lamp's
// light is). Props are faceted (flat shading) unless their name says otherwise.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;
  const S = L.shapes;
  const { TAU } = L;
  const PI = Math.PI;

  const colours = (o, defaults) => ({ ...defaults, ...((o && o.colours) || {}) });
  const vary = (hex, r, amount) => L.colour.shade(hex, (r() - 0.5) * 2 * amount);
  const dice = (o) => L.rng(o.seed === undefined ? 1 : o.seed);

  /** The same triangles facing the other way too, for things as thin as paper: leaves, sails, blades. */
  function twoSided(m) {
    const n = m.vertices;
    for (let i = 0; i < n; i++) m.vert(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2], -m.nor[i * 3], -m.nor[i * 3 + 1], -m.nor[i * 3 + 2], m.uv[i * 2], m.uv[i * 2 + 1], m.col.slice(i * 3, i * 3 + 3));
    const tris = m.idx.length;
    for (let i = 0; i < tris; i += 3) m.idx.push(m.idx[i] + n, m.idx[i + 2] + n, m.idx[i + 1] + n);
    return m;
  }

  /** A flat strip along a path of [x, y, z] points, w(t) wide (t from 0 to 1), lying across `side` ([x, y, z]). */
  function strip(path, width, side, colour) {
    const m = S.mesh();
    m.colour = colour;
    const ids = [];
    path.forEach((p, i) => {
      const t = i / (path.length - 1);
      const w = typeof width === 'function' ? width(t) : width;
      ids.push(m.vert(p[0] - side[0] * w, p[1] - side[1] * w, p[2] - side[2] * w, 0, 1, 0, 0, t), m.vert(p[0] + side[0] * w, p[1] + side[1] * w, p[2] + side[2] * w, 0, 1, 0, 1, t));
    });
    for (let i = 0; i < path.length - 1; i++) m.quad(ids[i * 2], ids[i * 2 + 1], ids[i * 2 + 3], ids[i * 2 + 2]);
    return twoSided(m.flat());
  }

  /** A blob of leaves (or cloud) of radius r with its middle at [x, y, z]. */
  const blob = (r, at, colour, seed, rough = 0.25) => S.rock(r, { seed, rough, squash: 0.9, cut: -1, colour }).transform({ at: [at[0], at[1] - r * 0.9, at[2]] });

  // ================================================================ nature
  /** A round tree. o: { height: 4, seed, colours: { trunk, leaf } } */
  function tree(o = {}) {
    const r = dice(o);
    const h = o.height || 4;
    const k = colours(o, { trunk: '#7a5236', leaf: '#5f9a3c' });
    const m = S.cylinder(0.035 * h, 0.022 * h, 0.6 * h, { sides: 6, colour: k.trunk }).flat();
    const blobs = r.int(3, 5);
    for (let i = 0; i < blobs; i++) {
      const a = r() * TAU;
      const d = i === 0 ? 0 : r.range(0.1, 0.2) * h;
      const size = (i === 0 ? 0.28 : r.range(0.16, 0.22)) * h;
      m.add(blob(size, [Math.cos(a) * d, r.range(0.64, 0.72) * h, Math.sin(a) * d], vary(k.leaf, r, 0.1), r.int(1, 1e6)));
    }
    return m.stand();
  }

  /** A pine or fir: tiers of cones. o: { height: 6, tiers: 4, seed, colours: { trunk, leaf } } */
  function pine(o = {}) {
    const r = dice(o);
    const h = o.height || 6;
    const tiers = o.tiers || 4;
    const k = colours(o, { trunk: '#6a4a30', leaf: '#2f6b42' });
    const m = S.cylinder(0.03 * h, 0.02 * h, 0.3 * h, { sides: 6, colour: k.trunk });
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const radius = (0.24 - t * 0.14) * h * r.range(0.92, 1.08);
      const y = (0.16 + t * 0.62) * h;
      m.add(S.cone(radius, (0.36 - t * 0.08) * h, { sides: r.int(6, 8), colour: L.colour.shade(vary(k.leaf, r, 0.06), (t - 0.5) * 0.2) }), { at: [0, y, 0], turn: r() * TAU });
    }
    return m.flat().stand();
  }

  /** A palm: a bent trunk and drooping fronds. o: { height: 6, fronds: 7, seed, colours: { trunk, leaf, nut } } */
  function palm(o = {}) {
    const r = dice(o);
    const h = o.height || 6;
    const k = colours(o, { trunk: '#9a7a52', leaf: '#4f9a3a', nut: '#6a4a2a' });
    const bend = r.range(0.08, 0.16) * h;
    const lean = r() * TAU;
    const path = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const off = bend * t * t;
      path.push([Math.cos(lean) * off, t * h, Math.sin(lean) * off]);
    }
    const m = S.tube(path, (t) => (0.05 - t * 0.018) * h, { sides: 6, colour: k.trunk });
    m.paint((x, y) => L.colour.shade(k.trunk, L.fract((y / h) * 9) < 0.5 ? -0.08 : 0.05));
    m.flat();
    const top = path[path.length - 1];
    const fronds = o.fronds || 7;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * TAU + r.range(-0.2, 0.2);
      const len = r.range(0.38, 0.48) * h;
      const dir = [Math.cos(a), 0, Math.sin(a)];
      const pts = [];
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        pts.push([top[0] + dir[0] * len * t, top[1] + len * (0.25 * t - 0.55 * t * t), top[2] + dir[2] * len * t]);
      }
      m.add(strip(pts, (t) => Math.sin(PI * Math.min(1, t * 1.15 + 0.05)) * 0.07 * h, [-dir[2], 0, dir[0]], vary(k.leaf, r, 0.1)));
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      m.add(S.sphere(0.022 * h, { segments: 6, rings: 4, colour: k.nut }).flat(), { at: [top[0] + Math.cos(a) * 0.04 * h, top[1] - 0.06 * h, top[2] + Math.sin(a) * 0.04 * h] });
    }
    return m.stand();
  }

  /** A bare tree: branches that fork. o: { height: 4, seed, colours: { bark } } */
  function deadTree(o = {}) {
    const r = dice(o);
    const h = o.height || 4;
    const k = colours(o, { bark: '#5a4a3e' });
    const m = S.mesh();
    const grow = (from, dir, len, radius, depth) => {
      const pts = [from];
      let p = from;
      let d = dir;
      for (let i = 1; i <= 4; i++) {
        d = [d[0] + r.range(-0.25, 0.25), d[1] + 0.04, d[2] + r.range(-0.25, 0.25)];
        const l = Math.hypot(...d);
        d = d.map((v) => v / l);
        p = [p[0] + d[0] * len * 0.25, p[1] + d[1] * len * 0.25, p[2] + d[2] * len * 0.25];
        pts.push(p);
      }
      m.add(S.tube(pts, (t) => radius * (1 - t * 0.7), { sides: 5, colour: k.bark }).flat());
      if (depth <= 0) return;
      const forks = r.int(2, 3);
      const start = r() * TAU;
      for (let i = 0; i < forks; i++) {
        const at = pts[depth === 2 ? r.int(2, 3) + (i === 0 ? 1 : 0) : r.int(2, 4)];
        const a = start + (i / forks) * TAU + r.range(-0.4, 0.4);
        grow(at, [Math.cos(a), r.range(0.35, 0.7), Math.sin(a)], len * r.range(0.45, 0.6), radius * 0.5, depth - 1);
      }
    };
    grow([0, 0, 0], [0, 1, 0], h * 0.75, h * 0.045, 2);
    return m.stand();
  }

  /** A bush. o: { size: 1, berries: false, seed, colours: { leaf, berry } } */
  function bush(o = {}) {
    const r = dice(o);
    const s = o.size || 1;
    const k = colours(o, { leaf: '#4f8a3a', berry: '#c43a4a' });
    const m = S.mesh();
    const n = r.int(3, 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r();
      const size = r.range(0.3, 0.45) * s;
      m.add(blob(size, [Math.cos(a) * 0.28 * s, size * 0.75, Math.sin(a) * 0.28 * s], vary(k.leaf, r, 0.1), r.int(1, 1e6), 0.3));
    }
    if (o.berries) {
      for (let i = 0; i < 9; i++) {
        const a = r() * TAU;
        const y = r.range(0.25, 0.7) * s;
        m.add(S.sphere(0.04 * s, { segments: 5, rings: 3, colour: k.berry }).flat(), { at: [Math.cos(a) * 0.5 * s, y, Math.sin(a) * 0.5 * s] });
      }
    }
    return m.stand();
  }

  /** A rock or boulder. o: { size: 1, rough: 0.35, seed, colours: { stone } } */
  function rockProp(o = {}) {
    const k = colours(o, { stone: '#8a8680' });
    const n = L.noise(o.seed === undefined ? 1 : o.seed);
    const m = S.rock((o.size || 1) * 0.5, { seed: o.seed, rough: o.rough, colour: k.stone, detail: 1 });
    return m.paint((x, y, z) => L.colour.shade(k.stone, (n.value3(x * 3, y * 3, z * 3) - 0.5) * 0.3));
  }

  /** A cactus with arms. o: { height: 2.5, arms: 2, seed, colours: { skin } } */
  function cactus(o = {}) {
    const r = dice(o);
    const h = o.height || 2.5;
    const k = colours(o, { skin: '#4f8a4a' });
    const R = 0.09 * h;
    const m = S.lathe([[0, 0], [R, 0], [R, h * 0.85], [R * 0.7, h * 0.97], [0, h]], { sides: 8, colour: k.skin });
    const arms = o.arms === undefined ? 2 : o.arms;
    for (let i = 0; i < arms; i++) {
      const side = i % 2 ? -1 : 1;
      const y = r.range(0.3, 0.5) * h;
      const out = R + 0.16 * h;
      const up = r.range(0.2, 0.32) * h;
      const a = r.range(-0.4, 0.4) + (side < 0 ? PI : 0);
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const pts = [[0, y, 0], [cx * out * 0.7, y, cz * out * 0.7], [cx * out, y + 0.05 * h, cz * out], [cx * out, y + up, cz * out]];
      m.add(S.tube(pts, R * 0.6, { sides: 7, colour: k.skin }));
    }
    return m.flat().stand();
  }

  /** A tuft of grass. o: { size: 0.4, blades: 9, seed, colours: { blade } } */
  function grass(o = {}) {
    const r = dice(o);
    const s = o.size || 0.4;
    const k = colours(o, { blade: '#6aa84a' });
    const m = S.mesh();
    for (let i = 0; i < (o.blades || 9); i++) {
      const a = r() * TAU;
      const lean = r.range(0.1, 0.4);
      const h = r.range(0.6, 1) * s;
      const base = [Math.cos(a) * 0.08 * s, 0, Math.sin(a) * 0.08 * s];
      const pts = [base, [base[0] + Math.cos(a) * lean * h * 0.3, h * 0.55, base[2] + Math.sin(a) * lean * h * 0.3], [base[0] + Math.cos(a) * lean * h, h, base[2] + Math.sin(a) * lean * h]];
      m.add(strip(pts, (t) => (1 - t) * 0.03 * s + 0.002, [-Math.sin(a), 0, Math.cos(a)], vary(k.blade, r, 0.12)));
    }
    return m.stand();
  }

  /** A flower. o: { height: 0.4, petals: 6, seed, colours: { stem, petal, centre } } */
  function flower(o = {}) {
    const r = dice(o);
    const h = o.height || 0.4;
    const k = colours(o, { stem: '#4f8a3a', petal: '#f2c14e', centre: '#7a4a1a' });
    const m = S.tube([[0, 0, 0], [0.02 * h, h * 0.5, 0], [0, h, 0]], 0.025 * h, { sides: 4, colour: k.stem }).flat();
    const petals = o.petals || 6;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * TAU + r() * 0.2;
      m.add(S.sphere(0.12 * h, { segments: 6, rings: 4, colour: vary(k.petal, r, 0.06) }).flat(), { at: [Math.cos(a) * 0.12 * h, h - 0.02 * h, Math.sin(a) * 0.12 * h], scale: [1, 0.25, 0.55], turn: -a });
    }
    m.add(S.sphere(0.07 * h, { segments: 6, rings: 4, colour: k.centre }).flat(), { at: [0, h - 0.05 * h, 0] });
    return m.stand();
  }

  /** A mushroom. o: { height: 0.5, seed, colours: { cap, stalk, spots } } with spots: false for a plain cap. */
  function mushroom(o = {}) {
    const r = dice(o);
    const h = o.height || 0.5;
    const k = colours(o, { cap: '#c8402e', stalk: '#efe6d2', spots: '#fff6e8' });
    const m = S.lathe([[0, 0], [0.13 * h, 0], [0.1 * h, 0.35 * h], [0.11 * h, 0.62 * h], [0, 0.62 * h]], { sides: 8, colour: k.stalk, flat: true });
    const R = 0.42 * h;
    const prof = [[0, 0.55 * h], [R, 0.55 * h]];
    for (let i = 1; i <= 5; i++) {
      const a = (i / 5) * (PI / 2);
      prof.push([Math.cos(a) * R, 0.55 * h + Math.sin(a) * R * 0.85]);
    }
    prof[prof.length - 1][0] = 0;
    m.add(S.lathe(prof, { sides: 10, colour: k.cap, flat: true }));
    if (o.spots !== false) {
      for (let i = 0; i < 7; i++) {
        const a = r() * TAU;
        const el = r.range(0.35, 1.2);
        m.add(S.sphere(0.045 * h, { segments: 5, rings: 3, colour: k.spots }).flat(), { at: [Math.cos(a) * Math.cos(el) * R, 0.55 * h + Math.sin(el) * R * 0.85 - 0.04 * h, Math.sin(a) * Math.cos(el) * R], scale: [1, 0.4, 1] });
      }
    }
    return m.stand();
  }

  /** A cloud: soft lumps with a flat, shaded underside. o: { size: 4, seed, colours: { cloud, shade } } */
  function cloud(o = {}) {
    const r = dice(o);
    const s = o.size || 4;
    const k = colours(o, { cloud: '#ffffff', shade: '#c8d4e4' });
    const m = S.mesh();
    const n = r.int(5, 7);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5;
      const size = (0.22 - Math.abs(t) * 0.18) * s * r.range(0.85, 1.15);
      m.add(S.ico(size, { detail: 1, colour: k.cloud }), { at: [t * s * 0.8, r.range(-0.05, 0.05) * s - size * 0.6, r.range(-0.12, 0.12) * s] });
    }
    const b = m.bounds();
    for (let i = 0; i < m.vertices; i++) m.pos[i * 3 + 1] = Math.max(m.pos[i * 3 + 1], b.min[1] + 0.25 * (b.max[1] - b.min[1]));
    m.flat();
    const lo = m.bounds();
    m.paint((x, y) => L.colour.mix(k.shade, k.cloud, L.smoothstep(lo.min[1], lo.max[1] * 0.6 + lo.min[1] * 0.4, y)));
    return m.stand();
  }

  /** A mountain with a snowy top. o: { size: 30 (across), height: 16, snow: 0.7 (where snow starts, 0 to 1), seed, colours: { grass, rock, snow } } */
  function mountain(o = {}) {
    const size = o.size || 30;
    const H = o.height || 16;
    const n = L.noise(o.seed === undefined ? 1 : o.seed);
    const k = colours(o, { grass: '#6a8a4a', rock: '#7a7068', snow: '#f4f6f8' });
    const R = size / 2;
    const snow = o.snow === undefined ? 0.7 : o.snow;
    const height = (x, z) => {
      const d = Math.hypot(x, z) / R;
      if (d >= 1) return 0;
      const fall = Math.pow(1 - d, 1.4);
      return H * fall * (0.72 + 0.5 * n.ridge(x / R * 2 + 3, z / R * 2, { octaves: 4 }) - 0.2 * d);
    };
    const m = S.plane(size, size, { segments: 22, height: (x, z) => Math.max(0, height(x, z)) });
    // keep only what stands above the ground, so the base is a round foot and not a square
    const keep = [];
    for (let i = 0; i < m.idx.length; i += 3) {
      const tri = [m.idx[i], m.idx[i + 1], m.idx[i + 2]];
      if (tri.some((v) => m.pos[v * 3 + 1] > 1e-3)) keep.push(...tri);
    }
    m.idx = keep;
    m.flat();
    m.paint((x, y, z, nx, ny) => {
      const t = y / H;
      if (t > snow + (1 - ny) * 0.25) return k.snow;
      if (t < 0.18 && ny > 0.7) return k.grass;
      return L.colour.shade(k.rock, (ny - 0.7) * 0.3);
    });
    return m.stand();
  }

  // ================================================================ built
  /** A wooden crate. o: { size: 1, colours: { wood, edge } } */
  function crate(o = {}) {
    const s = o.size || 1;
    const k = colours(o, { wood: '#b07a46', edge: '#7a4e2a' });
    const e = 0.12 * s;
    const m = S.box([s * 0.96, s * 0.96, s * 0.96], { colour: k.wood }).transform({ at: [0, s * 0.02, 0] });
    for (const x of [-1, 1]) for (const z of [-1, 1]) m.add(S.box([e, s, e], { colour: k.edge }), { at: [x * (s - e) / 2, 0, z * (s - e) / 2] });
    for (const y of [0, s - e]) {
      for (const z of [-1, 1]) m.add(S.box([s, e, e], { colour: k.edge }), { at: [0, y, z * (s - e) / 2] });
      for (const x of [-1, 1]) m.add(S.box([e, e, s], { colour: k.edge }), { at: [x * (s - e) / 2, y, 0] });
    }
    // a brace across each side
    const diag = Math.hypot(s - e, s - e) * 0.92;
    for (let i = 0; i < 4; i++) {
      const turn = (i * PI) / 2;
      const out = s / 2 + 0.005 * s;
      m.add(S.box([diag, e * 0.8, e * 0.35], { colour: k.edge }).transform({ at: [0, -e * 0.4, 0] }), { at: [Math.sin(turn) * out, s / 2, Math.cos(turn) * out], rot: [0, turn, PI / 4] });
    }
    return m.stand();
  }

  /** A barrel. o: { height: 1.1, colours: { wood, hoop } } */
  function barrel(o = {}) {
    const h = o.height || 1.1;
    const k = colours(o, { wood: '#9a6a3e', hoop: '#4a4a50' });
    const R = 0.34 * h;
    const prof = [[0, 0]];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      prof.push([R * (0.84 + 0.16 * Math.sin(PI * t)), t * h]);
    }
    prof.push([0, h]);
    const m = S.lathe(prof, { sides: 14, colour: k.wood, flat: true });
    for (const t of [0.1, 0.32, 0.68, 0.9]) {
      const rr = R * (0.84 + 0.16 * Math.sin(PI * t)) + 0.006 * h;
      m.add(S.torus(rr, 0.018 * h, { sides: 4, rings: 14, colour: k.hoop }).flat(), { at: [0, t * h - 0.018 * h, 0] });
    }
    return m.stand();
  }

  /** A fence along x. o: { length: 4, height: 1, spacing: 1.4, colours: { wood } } */
  function fence(o = {}) {
    const len = o.length || 4;
    const h = o.height || 1;
    const k = colours(o, { wood: '#b08a5a' });
    const posts = Math.max(2, Math.round(len / (o.spacing || 1.4)) + 1);
    const m = S.mesh();
    for (let i = 0; i < posts; i++) {
      const x = -len / 2 + (i / (posts - 1)) * len;
      m.add(S.box([0.1, h, 0.1], { colour: L.colour.shade(k.wood, -0.08) }), { at: [x, 0, 0] });
      m.add(S.cone(0.075, 0.08, { sides: 4, colour: L.colour.shade(k.wood, -0.08) }), { at: [x, h, 0], turn: PI / 4 });
    }
    for (const y of [0.35, 0.75]) m.add(S.box([len, 0.09, 0.04], { colour: k.wood }), { at: [0, y * h, 0.07] });
    return m.flat().stand();
  }

  /** A stretch of wall along x. o: { length: 4, height: 2, thick: 0.5, battlements: false, colours: { stone } } */
  function wall(o = {}) {
    const len = o.length || 4;
    const h = o.height || 2;
    const t = o.thick || 0.5;
    const k = colours(o, { stone: '#a89c88' });
    const m = S.box([len, h, t], { colour: k.stone });
    if (o.battlements) {
      const n = Math.max(2, Math.round(len / 0.8));
      const w = len / (n * 2 - 1);
      for (let i = 0; i < n; i++) m.add(S.box([w, 0.35 * h, t], { colour: L.colour.shade(k.stone, -0.05) }), { at: [-len / 2 + w / 2 + i * w * 2, h, 0] });
    }
    return m.stand();
  }

  /**
   * A house. o: { width: 4, depth: 5, storeys: 1, roof: 'gable' | 'hip' | 'flat', chimney: true, seed,
   *   colours: { wall, roof, trim, glass, door } }. Its door is on the +z side: mesh.anchors.door.
   */
  function house(o = {}) {
    const r = dice(o);
    const w = o.width || 4;
    const d = o.depth || 5;
    const storeys = o.storeys || 1;
    const k = colours(o, { wall: '#e8dcc4', roof: '#a8442e', trim: '#f8f4ec', glass: '#3a5468', door: '#6a3e24' });
    const H = storeys * 2.7;
    const m = S.box([w, H, d], { colour: k.wall });
    const kind = o.roof || 'gable';
    const over = 0.3;
    if (kind === 'gable') {
      const rh = w * 0.42;
      m.add(S.extrude([[-w / 2 - over, -0.1], [w / 2 + over, -0.1], [0, rh]], d + over * 2, { colour: k.wall, side: k.roof }), { at: [0, H, 0] });
    } else if (kind === 'hip') {
      const R = Math.SQRT1_2;
      m.add(S.cylinder(R, 0, w * 0.38, { sides: 4, colour: k.roof }).transform({ turn: PI / 4 }), { at: [0, H, 0], scale: [w + over * 2, 1, d + over * 2] });
    } else {
      m.add(S.box([w + 0.2, 0.25, d + 0.2], { colour: k.roof }), { at: [0, H, 0] });
    }
    // door and windows on the front, windows on the sides
    m.add(S.box([1, 2.05, 0.12], { colour: k.trim }), { at: [0, 0, d / 2] });
    m.add(S.box([0.8, 1.95, 0.16], { colour: k.door }), { at: [0, 0, d / 2] });
    const win = (at, turn) => {
      m.add(S.box([0.95, 1.15, 0.1], { colour: k.trim }), { at, turn });
      m.add(S.box([0.75, 0.95, 0.14], { colour: k.glass }), { at: [at[0], at[1] + 0.1, at[2]], turn });
    };
    for (let s = 0; s < storeys; s++) {
      const y = s * 2.7 + 0.95;
      for (const x of s === 0 ? [-w * 0.3, w * 0.3] : [-w * 0.3, 0, w * 0.3]) win([x, y, d / 2], 0);
      for (const side of [-1, 1]) for (const z of d > 4 ? [-d * 0.22, d * 0.22] : [0]) win([side * w / 2, y, z], PI / 2);
    }
    if (o.chimney !== false && kind !== 'flat') m.add(S.box([0.5, 1.6, 0.5], { colour: L.colour.shade(k.roof, -0.15) }), { at: [w * r.range(-0.25, 0.25), H + 0.5, -d * 0.2] });
    m.anchor('door', [0, 0, d / 2 + 0.08]);
    return m.flat();
  }

  /** A round tower. o: { radius: 2, height: 8, roof: 'cone' | 'battlements', colours: { wall, roof, glass } } */
  function tower(o = {}) {
    const R = o.radius || 2;
    const h = o.height || 8;
    const k = colours(o, { wall: '#bcae96', roof: '#4a5a78', glass: '#2a2a34' });
    const m = S.cylinder(R, R * 0.92, h, { sides: 12, colour: k.wall });
    if ((o.roof || 'cone') === 'cone') m.add(S.cone(R * 1.15, R * 1.6, { sides: 12, colour: k.roof }), { at: [0, h, 0] });
    else {
      m.add(S.cylinder(R * 1.05, R * 1.05, 0.4, { sides: 12, colour: k.wall }), { at: [0, h, 0] });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        m.add(S.box([0.6, 0.6, 0.4], { colour: k.wall }), { at: [Math.sin(a) * R * 0.98, h + 0.4, Math.cos(a) * R * 0.98], turn: a });
      }
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const y = h * (0.35 + i * 0.18);
      m.add(S.box([0.3, 0.9, 0.3], { colour: k.glass }), { at: [Math.sin(a) * R * 0.95, y, Math.cos(a) * R * 0.95], turn: a });
    }
    return m.flat().stand();
  }

  /** A street lamp. o: { height: 4, colours: { post, glass } }. mesh.anchors.light is where the light is. */
  function lamp(o = {}) {
    const h = o.height || 4;
    const k = colours(o, { post: '#2e3236', glass: '#ffe9a8' });
    const m = S.cylinder(0.16, 0.12, 0.35, { sides: 8, colour: k.post });
    m.add(S.cylinder(0.06, 0.045, h, { sides: 8, colour: k.post }));
    m.add(S.box([0.7, 0.06, 0.06], { colour: k.post }), { at: [0.3, h - 0.1, 0] });
    m.add(S.cylinder(0.22, 0.06, 0.18, { sides: 8, colour: k.post }), { at: [0.6, h - 0.32, 0] });
    m.add(S.sphere(0.1, { segments: 8, rings: 5, colour: k.glass }), { at: [0.6, h - 0.38, 0] });
    m.flat();
    m.anchor('light', [0.6, h - 0.3, 0]);
    return m;
  }

  /** A signpost. o: { width: 1.2, height: 1.8, colours: { post, board } }. mesh.anchors.face is the middle of the board's front. */
  function sign(o = {}) {
    const w = o.width || 1.2;
    const h = o.height || 1.8;
    const k = colours(o, { post: '#7a5a3a', board: '#d8c8a0' });
    const bh = w * 0.5;
    const m = S.box([0.1, h, 0.1], { colour: k.post });
    m.add(S.box([w, bh, 0.06], { colour: k.board }), { at: [0, h - bh - 0.05, 0.08] });
    m.anchor('face', [0, h - bh / 2 - 0.05, 0.111]);
    return m.flat();
  }

  /** A park bench along x. o: { length: 1.6, colours: { wood, metal } } */
  function bench(o = {}) {
    const len = o.length || 1.6;
    const k = colours(o, { wood: '#a8743e', metal: '#3a3e44' });
    const m = S.mesh();
    for (const x of [-0.42, 0.42]) {
      const at = x * len;
      m.add(S.box([0.06, 0.45, 0.45], { colour: k.metal }), { at: [at, 0, 0] });
      m.add(S.box([0.06, 0.5, 0.06], { colour: k.metal }), { at: [at, 0.45, -0.2], rot: [-0.18, 0, 0] });
    }
    for (let i = 0; i < 3; i++) m.add(S.box([len, 0.05, 0.13], { colour: k.wood }), { at: [0, 0.45, -0.15 + i * 0.15] });
    for (let i = 0; i < 2; i++) m.add(S.box([len, 0.12, 0.04], { colour: k.wood }), { at: [0, 0.62 + i * 0.18, -0.24 - i * 0.035], rot: [-0.18, 0, 0] });
    return m.flat().stand();
  }

  /** A ridge tent, door to +z. o: { size: 2.4, colours: { cloth, door, pole } } */
  function tent(o = {}) {
    const s = o.size || 2.4;
    const k = colours(o, { cloth: '#d87a3a', door: '#5a2e1a', pole: '#5a4a3a' });
    const w = s * 0.8;
    const h = s * 0.55;
    const m = S.extrude([[-w / 2, 0], [w / 2, 0], [0, h]], s, { colour: L.colour.shade(k.cloth, -0.1), side: k.cloth });
    m.add(S.extrude([[-w * 0.18, 0], [w * 0.18, 0], [0, h * 0.62]], 0.02, { colour: k.door }), { at: [0, 0, s / 2 + 0.01] });
    for (const z of [-1, 1]) m.add(S.cylinder(0.025, 0.025, h + 0.15, { sides: 5, colour: k.pole }), { at: [0, 0, z * (s / 2 + 0.03)] });
    return m.flat().stand();
  }

  /** A column. o: { height: 3, radius: 0.3, flutes: 12, colours: { stone } } */
  function column(o = {}) {
    const h = o.height || 3;
    const R = o.radius || 0.3;
    const k = colours(o, { stone: '#e0d8c8' });
    const m = S.box([R * 2.8, R * 0.5, R * 2.8], { colour: k.stone });
    m.add(S.cylinder(R, R * 0.88, h - R * 1.0, { sides: o.flutes || 12, colour: k.stone }), { at: [0, R * 0.5, 0] });
    m.add(S.cylinder(R * 0.95, R * 1.3, R * 0.25, { sides: o.flutes || 12, colour: k.stone }), { at: [0, h - R * 0.5 - R * 0.25, 0] });
    m.add(S.box([R * 2.8, R * 0.5, R * 2.8], { colour: k.stone }), { at: [0, h - R * 0.5, 0] });
    return m.flat().stand();
  }

  /** A stone arch to walk through, along x. o: { width: 3, height: 3.5, opening: 0.6 (share of the width), thick: 0.8, colours: { stone } } */
  function arch(o = {}) {
    const W = o.width || 3;
    const H = o.height || 3.5;
    const t = o.thick || 0.8;
    const ow = W * (o.opening || 0.6);
    const k = colours(o, { stone: '#a89c88' });
    const spring = Math.max(0.2, H - ow / 2 - 0.45);
    const shape = [[-W / 2, 0], [-ow / 2, 0], [-ow / 2, spring]];
    for (let i = 1; i < 12; i++) {
      const a = PI - (i / 12) * PI;
      shape.push([Math.cos(a) * ow / 2, spring + Math.sin(a) * ow / 2]);
    }
    shape.push([ow / 2, spring], [ow / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]);
    return S.extrude(shape, t, { colour: k.stone }).flat();
  }

  /** A chest whose lid opens: mesh.parts.lid turns about x (negative opens it). o: { size: 1, colours: { wood, metal } } */
  function chest(o = {}) {
    const s = o.size || 1;
    const k = colours(o, { wood: '#8a5a32', metal: '#c8a040' });
    const [w, h, d] = [s, s * 0.5, s * 0.62];
    const m = S.box([w, h, d], { colour: k.wood });
    for (const x of [-0.35, 0.35]) m.add(S.box([0.08 * s, h + 0.005, d + 0.02], { colour: k.metal }), { at: [x * w, 0, 0] });
    m.add(S.box([0.12 * s, 0.14 * s, 0.04 * s], { colour: k.metal }), { at: [0, h - 0.16 * s, d / 2] });
    const half = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * PI;
      half.push([Math.cos(a) * d / 2, Math.sin(a) * d * 0.4]);
    }
    const lid = S.extrude(half, w, { colour: k.wood }).transform({ turn: PI / 2, at: [0, h, 0] });
    for (const x of [-0.35, 0.35]) lid.add(S.extrude(half.map(([p, q]) => [p * 1.03, q * 1.03 + 0.004]), 0.08 * s, { colour: k.metal }), { turn: PI / 2, at: [x * w, h, 0] });
    m.flat();
    m.part('lid', lid.flat(), [0, h, -d / 2]);
    return m;
  }

  // ================================================================ vehicles
  /**
   * A car, nose to +z. o: { length: 4.2, seed, colours: { body, glass, tyre, hub, light, tail } }.
   * mesh.parts: wheelFL, wheelFR, wheelRL, wheelRR (spin about x). mesh.anchors: seat.
   */
  function car(o = {}) {
    const len = o.length || 4.2;
    const s = len / 4.2;
    const k = colours(o, { body: '#c8402e', glass: '#2c3e50', tyre: '#222226', hub: '#c8ccd0', light: '#fff2c0', tail: '#d02020' });
    const W = 1.75 * s;
    const L2 = len / 2;
    const body = S.extrude([[-L2, 0.28 * s], [L2, 0.28 * s], [L2, 0.72 * s], [L2 * 0.55, 0.86 * s], [-L2, 0.9 * s]], W, { colour: k.body });
    const m = body.transform({ turn: -PI / 2 });
    const cabin = S.extrude([[-L2 * 0.62, 0.86 * s], [L2 * 0.32, 0.86 * s], [L2 * 0.02, 1.36 * s], [-L2 * 0.52, 1.36 * s]], W * 0.86, { colour: k.glass });
    m.add(cabin, { turn: -PI / 2 });
    m.add(S.box([W * 0.82, 0.05 * s, L2 * 0.56], { colour: k.body }), { at: [0, 1.36 * s, -L2 * 0.25] });
    for (const x of [-1, 1]) {
      m.add(S.box([0.32 * s, 0.14 * s, 0.05 * s], { colour: k.light }), { at: [x * W * 0.34, 0.56 * s, L2] });
      m.add(S.box([0.3 * s, 0.12 * s, 0.05 * s], { colour: k.tail }), { at: [x * W * 0.36, 0.68 * s, -L2 - 0.02 * s] });
    }
    m.flat();
    const r = 0.34 * s;
    const tw = 0.24 * s;
    const wheel = () => {
      const w = S.cylinder(r, r, tw, { sides: 12, colour: k.tyre }).transform({ at: [0, -tw / 2, 0] });
      w.add(S.cylinder(r * 0.55, r * 0.55, tw + 0.02 * s, { sides: 8, colour: k.hub }).transform({ at: [0, -tw / 2 - 0.01 * s, 0] }));
      return w.transform({ rot: [0, 0, PI / 2] }).flat();
    };
    const axle = L2 * 0.66;
    for (const [name, x, z] of [['wheelFL', 1, 1], ['wheelFR', -1, 1], ['wheelRL', 1, -1], ['wheelRR', -1, -1]]) {
      const at = [x * (W / 2 - tw * 0.4), r, z * axle];
      m.part(name, wheel().transform({ at }), at);
    }
    m.anchor('seat', [W * 0.22, 0.7 * s, -L2 * 0.15]);
    return m;
  }

  /** A boat, bow to +z. o: { length: 5, mast: false, colours: { hull, deck, cabin, glass, sail } } */
  function boat(o = {}) {
    const len = o.length || 5;
    const s = len / 5;
    const k = colours(o, { hull: '#f0ece2', deck: '#b8864e', cabin: '#ffffff', glass: '#2c3e50', sail: '#f8f4ea', stripe: '#2a5a8a' });
    const W = 1.9 * s;
    const D = 0.8 * s;
    const N = 9;
    const sections = [];
    const steps = 8;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const z = -len / 2 + t * len;
      const half = (W / 2) * (t < 0.55 ? 0.82 + 0.18 * Math.sin((t / 0.55) * (PI / 2)) : Math.cos(((t - 0.55) / 0.45) * (PI / 2)) * 0.98 + 0.02);
      const depth = D * (t < 0.8 ? 1 : 1 - (t - 0.8) * 2.5);
      const sheer = D + 0.25 * s * t * t;
      const ring = [];
      // counter-clockwise seen from beyond the bow looking back (x to the right): left, down round the keel, right
      for (let i = 0; i < N; i++) {
        const a = PI + (i / (N - 1)) * PI;
        ring.push([Math.cos(a) * half, sheer + Math.sin(a) * depth, z]);
      }
      sections.push(ring);
    }
    const m = S.loft(sections, { colour: k.hull, flat: true });
    m.paint((x, y, z, nx, ny) => (ny > 0.85 ? k.deck : y > D * 0.82 && y < D * 0.98 ? k.stripe : k.hull));
    m.add(S.box([W * 0.55, 0.7 * s, len * 0.28], { colour: k.cabin }).flat(), { at: [0, D, -len * 0.08] });
    m.add(S.box([W * 0.56, 0.22 * s, len * 0.22], { colour: k.glass }).flat(), { at: [0, D + 0.38 * s, -len * 0.05] });
    if (o.mast) {
      const mh = len * 1.1;
      m.add(S.cylinder(0.05 * s, 0.04 * s, mh, { sides: 6, colour: '#6a5a4a' }).flat(), { at: [0, D, len * 0.12] });
      m.add(strip([[0, D + 0.9 * s, len * 0.12 - 0.05], [0, D + mh - 0.2, len * 0.12 - 0.05]], (t) => (1 - t) * len * 0.19 + 0.02, [0, 0, -1], k.sail), { at: [0, 0, -len * 0.19 + 0.05] });
    }
    return m.stand();
  }

  /** A rocket, standing up. o: { height: 4, fins: 3, colours: { body, nose, fin, window } }. mesh.anchors.flame is under the nozzle. */
  function rocket(o = {}) {
    const h = o.height || 4;
    const k = colours(o, { body: '#e8e4dc', nose: '#d23a2a', fin: '#d23a2a', window: '#3a6ea8', nozzle: '#4a4a52' });
    const R = 0.17 * h;
    const prof = [[0, 0.12 * h], [R * 0.72, 0.12 * h], [R * 0.95, 0.25 * h], [R, 0.45 * h], [R * 0.92, 0.6 * h], [R * 0.68, 0.74 * h], [R * 0.36, 0.88 * h], [0, h]];
    const m = S.lathe(prof, { sides: 14, colour: k.body, flat: true });
    m.paint((x, y) => (y > 0.7 * h ? k.nose : k.body));
    m.add(S.cylinder(R * 0.45, R * 0.6, 0.12 * h, { sides: 10, colour: k.nozzle }).flat());
    const fins = o.fins || 3;
    for (let i = 0; i < fins; i++) {
      const a = (i / fins) * TAU;
      m.add(S.extrude([[0, 0], [R * 0.9, -0.08 * h], [R * 0.9, 0.08 * h], [0, 0.3 * h]], 0.04 * h, { colour: k.fin }).flat(), { at: [Math.sin(a) * R * 0.85, 0.1 * h, Math.cos(a) * R * 0.85], turn: a - PI / 2 });
    }
    m.add(S.torus(R * 0.32, R * 0.06, { sides: 6, rings: 14, colour: k.nose }).flat(), { at: [0, 0.55 * h, R * 0.96], rot: [PI / 2, 0, 0] });
    m.add(S.sphere(R * 0.28, { segments: 10, rings: 6, colour: k.window }).flat(), { at: [0, 0.55 * h - R * 0.28, R * 0.92], scale: [1, 1, 0.35] });
    m.anchor('flame', [0, 0, 0]);
    return m.stand();
  }

  // ================================================================ figures
  /**
   * A person, facing +z, standing with arms down. o: { height: 1.75, colours: { skin, hair, shirt, trousers, shoes } }.
   * mesh.parts: head (nods about x), armL, armR, legL, legR (swing about x, from shoulder and hip). Left is +x.
   */
  function figure(o = {}) {
    const s = (o.height || 1.75) / 1.75;
    const k = colours(o, { skin: '#e8b894', hair: '#3a2a1e', shirt: '#3c6ea8', trousers: '#3a3a48', shoes: '#2a2420' });
    const torso = S.lathe([[0, 0.86], [0.16, 0.88], [0.17, 1.0], [0.15, 1.12], [0.2, 1.36], [0.13, 1.45], [0, 1.47]].map(([r, y]) => [r * s, y * s]), { sides: 10, colour: k.shirt, flat: true });
    torso.paint((x, y) => (y < 1.0 * s ? k.trousers : k.shirt));
    const m = torso.transform({ scale: [1, 1, 0.7] });
    const leg = (side) => {
      const g = S.cylinder(0.075 * s, 0.09 * s, 0.84 * s, { sides: 7, colour: k.trousers }).transform({ at: [0, 0.06 * s, 0] });
      g.add(S.box([0.11 * s, 0.07 * s, 0.24 * s], { colour: k.shoes }), { at: [0, 0, 0.04 * s] });
      return g.flat().transform({ at: [side * 0.09 * s, 0, 0] });
    };
    const arm = (side) => {
      const sh = [side * 0.21 * s, 1.38 * s, 0];
      const g = S.tube([sh, [sh[0] + side * 0.03 * s, 1.12 * s, 0], [sh[0] + side * 0.035 * s, 0.86 * s, 0.02 * s]], (t) => (0.058 - t * 0.015) * s, { sides: 6, colour: k.shirt });
      g.paint((x, y) => (y < 1.0 * s ? k.skin : k.shirt));
      g.add(S.sphere(0.05 * s, { segments: 6, rings: 4, colour: k.skin }), { at: [sh[0] + side * 0.035 * s, 0.8 * s, 0.02 * s] });
      return { g: g.flat(), sh };
    };
    const head = S.cylinder(0.05 * s, 0.05 * s, 0.08 * s, { sides: 6, colour: k.skin }).transform({ at: [0, 1.44 * s, 0] });
    head.add(S.sphere(0.115 * s, { segments: 10, rings: 7, colour: k.skin }), { at: [0, 1.5 * s, 0], scale: [0.92, 1, 1] });
    const hairCap = [];
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * (PI * 0.58);
      hairCap.push([Math.sin(a) * 0.122 * s, 1.615 * s + Math.cos(a) * 0.122 * s]);
    }
    head.add(S.lathe(hairCap.reverse(), { sides: 10, colour: k.hair }), { at: [0, 0, -0.012 * s] });
    for (const x of [-1, 1]) head.add(S.sphere(0.014 * s, { segments: 5, rings: 3, colour: '#1a1414' }), { at: [x * 0.04 * s, 1.6 * s, 0.1 * s] });
    m.part('head', head.flat(), [0, 1.46 * s, 0]);
    for (const [name, side] of [['armL', 1], ['armR', -1]]) {
      const { g, sh } = arm(side);
      m.part(name, g, sh);
    }
    m.part('legL', leg(1), [0.09 * s, 0.9 * s, 0]);
    m.part('legR', leg(-1), [-0.09 * s, 0.9 * s, 0]);
    return m;
  }

  /**
   * A four-legged animal, nose to +z: dog, sheep, fox or pig depending on its colours and o.ears. o: { size: 0.8 (body
   * length), ears: 'up' | 'down', tail: true, colours: { coat, belly, nose, eye } }.
   * mesh.parts: head, legFL, legFR, legRL, legRR (swing about x), tail.
   */
  function critter(o = {}) {
    const s = o.size || 0.8;
    const k = colours(o, { coat: '#c8a070', belly: '#f0e0c8', nose: '#2a2020', eye: '#1a1414' });
    const legH = 0.42 * s;
    const body = S.sphere(0.5 * s, { segments: 10, rings: 7, colour: k.coat }).transform({ scale: [0.62, 0.55, 1], at: [0, legH - 0.12 * s, 0] });
    body.paint((x, y) => (y < legH + 0.02 * s ? k.belly : k.coat));
    const m = body.flat();
    const neck = [0, legH + 0.32 * s, 0.4 * s];
    const head = S.sphere(0.17 * s, { segments: 8, rings: 6, colour: k.coat }).transform({ at: [0, neck[1] - 0.06 * s, neck[2] + 0.08 * s] });
    head.add(S.box([0.13 * s, 0.11 * s, 0.16 * s], { colour: k.belly }), { at: [0, neck[1] + 0.02 * s, neck[2] + 0.28 * s] });
    head.add(S.box([0.06 * s, 0.05 * s, 0.04 * s], { colour: k.nose }), { at: [0, neck[1] + 0.09 * s, neck[2] + 0.36 * s] });
    for (const x of [-1, 1]) {
      head.add(S.sphere(0.022 * s, { segments: 5, rings: 3, colour: k.eye }), { at: [x * 0.075 * s, neck[1] + 0.13 * s, neck[2] + 0.22 * s] });
      const ear = S.cone(0.06 * s, 0.14 * s, { sides: 4, colour: k.coat });
      if ((o.ears || 'up') === 'up') head.add(ear, { at: [x * 0.09 * s, neck[1] + 0.22 * s, neck[2] + 0.06 * s], rot: [0, 0, -x * 0.25] });
      else head.add(ear, { at: [x * 0.15 * s, neck[1] + 0.2 * s, neck[2] + 0.08 * s], rot: [0, 0, -x * 2.3] });
    }
    m.part('head', head.flat(), neck);
    for (const [name, x, z] of [['legFL', 1, 1], ['legFR', -1, 1], ['legRL', 1, -1], ['legRR', -1, -1]]) {
      const hip = [x * 0.15 * s, legH + 0.05 * s, z * 0.3 * s];
      const g = S.cylinder(0.045 * s, 0.06 * s, legH + 0.05 * s, { sides: 6, colour: k.coat }).transform({ at: [hip[0], 0, hip[2]] });
      g.add(S.box([0.09 * s, 0.05 * s, 0.11 * s], { colour: L.colour.shade(k.coat, -0.25) }), { at: [hip[0], 0, hip[2] + 0.015 * s] });
      m.part(name, g.flat(), hip);
    }
    if (o.tail !== false) {
      const root = [0, legH + 0.22 * s, -0.48 * s];
      const tail = S.tube([root, [0, root[1] + 0.08 * s, root[2] - 0.12 * s], [0, root[1] + 0.2 * s, root[2] - 0.18 * s]], (t) => (0.04 - t * 0.025) * s, { sides: 5, colour: k.coat });
      m.part('tail', tail.flat(), root);
    }
    return m;
  }

  // ================================================================ placing many
  /**
   * Spots to put things on: [{ at: [x, 0, z], turn, scale }], no two closer than gap. o: { count, area: [w, d] (centred) or
   * a radius, gap: 1, scale: [0.8, 1.2], seed, keep: (x, z) => true to refuse a spot (a road, a lake) }.
   */
  function spots(o = {}) {
    const r = dice(o);
    const n = o.count || 20;
    const gap = o.gap === undefined ? 1 : o.gap;
    const [lo, hi] = o.scale || [0.8, 1.2];
    const round = typeof o.area === 'number';
    const [w, d] = round ? [o.area * 2, o.area * 2] : o.area || [20, 20];
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 60; tries++) {
      const x = (r() - 0.5) * w;
      const z = (r() - 0.5) * d;
      if (round && Math.hypot(x, z) > o.area) continue;
      if (o.keep && !o.keep(x, z)) continue;
      if (out.some((p) => Math.hypot(p.at[0] - x, p.at[2] - z) < gap)) continue;
      out.push({ at: [x, 0, z], turn: r() * TAU, scale: r.range(lo, hi) });
    }
    return out;
  }

  /** Many props as one mesh: make(r, i) builds one (r: its own dice). o: as for spots(). Many copies of one mesh draw faster with L.three.instanced. */
  function scatter(make, o = {}) {
    const r = dice(o).fork('scatter');
    const m = S.mesh();
    spots(o).forEach((p, i) => m.add(make(r.fork(i), i), p));
    return m;
  }

  L.props = { tree, pine, palm, deadTree, bush, rock: rockProp, cactus, grass, flower, mushroom, cloud, mountain, crate, barrel, fence, wall, house, tower, lamp, sign, bench, tent, column, arch, chest, car, boat, rocket, figure, critter, spots, scatter, twoSided, strip };
})();
