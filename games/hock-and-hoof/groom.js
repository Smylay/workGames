// Hock and Hoof: a dirty horse, and getting it clean. No page code, so it also runs in Node. Needs ring.js first (for dice).
//
//   const data = HockAndHoof.coatOf({ mud, shine, seed });          // how dirty it is where: see COAT
//   const g = HockAndHoof.grooming(horse, { seed, coat, reach });   // horse needs seed, mud, shine
//   g.stroke(side, [x, y], [x, y], tool, dt)                        // the brush moved from here to there
//   g.step(dt)                                                      // time passes: its mood follows what was done
//   g.news, g.mood, g.clean(side), g.spots(), g.finished(), g.quality()
//
// Places on the horse are x (forward) and y (up) on the horse as it was modelled, and a side: 0 left, 1 right.
// A horse says what it thinks with its ears, its eyes and its head, never with a meter: mood is -1 (ears flat back) to
// 1 (half asleep). Somewhere on it are two places it loves to have brushed: one it always loves, and one for today. The
// nearer the brush is to one, the softer it looks, which is how to find them. There is also a place it cannot stand.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // The coat is two sheets of small squares, left side then right: mud, dust, and how well brushed, 0 to 255 each.
  const COAT = { NX: 128, NY: 104, CELL: 0.02, X0: -1.02 };
  const { NX, NY, CELL, X0 } = COAT;
  const SHEET = NX * NY;
  /** Roughly where there is horse: rounded bars, each from here to there and this thick. */
  const BODY = [
    [-0.58, 1.28, 0.45, 1.26, 0.27], [-0.62, 1.32, -0.62, 1.05, 0.25], [-0.6, 1.05, -0.62, 0.8, 0.13], [-0.74, 0.7, -0.78, 0.1, 0.055],
    [0.48, 1.3, 0.5, 1.05, 0.2], [0.5, 1, 0.5, 0.7, 0.085], [0.5, 0.7, 0.5, 0.1, 0.05], [0.55, 1.42, 1, 1.86, 0.15], [1.05, 1.9, 1.3, 1.64, 0.09],
  ];
  const onBody = (x, y) => BODY.some(([a, b, c, d, r]) => {
    const [ux, uy] = [c - a, d - b];
    const t = clamp(((x - a) * ux + (y - b) * uy) / (ux * ux + uy * uy || 1));
    return Math.hypot(x - a - ux * t, y - b - uy * t) < r;
  });
  const cellAt = (x, y) => [Math.floor((x - X0) / CELL), Math.floor(y / CELL)];
  const BONY = (x, y) => y < 0.74 || x > 0.94; // legs and head: no place for a hard comb

  // Smooth noise on the horse's side, so a patch of mud has a broken edge.
  const speck = (i, j, s) => {
    const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const cloud = (x, y, s) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
    return lerp(lerp(speck(i, j, s), speck(i + 1, j, s), u), lerp(speck(i, j + 1, s), speck(i + 1, j + 1, s), u), v);
  };

  // Where horses lie down and where the ring throws it: belly, quarters, shoulder, and all four legs
  const MUDDY = [[-0.62, 1.15], [0.42, 1.18], [-0.05, 1.06], [0.2, 1.3], [-0.35, 1.32], [0.78, 1.6], [0.5, 0.45], [-0.77, 0.45], [-0.25, 1.05], [-0.68, 0.9], [0.5, 0.95], [1.1, 1.8]];
  /** The coat of a horse this muddy: the same every time for one seed. */
  function coatOf({ mud = 0, shine = 0.5, seed = 1 }) {
    const out = new Uint8Array(SHEET * 2 * 4);
    const rnd = H.dice(seed * 7 + 3);
    const spots = [];
    const n = 16;
    for (let i = 0; i < n; i++) {
      const [x, y] = MUDDY[Math.floor(rnd() * MUDDY.length)];
      const spot = { side: rnd() < 0.5 ? 0 : 1, x: x + (rnd() - 0.5) * 0.24, y: y + (rnd() - 0.5) * 0.2, r: (y < 0.6 ? 0.1 : 0.12 + rnd() * 0.13) * lerp(0.6, 1.15, mud), tall: y < 0.6 ? 2.4 : 0.6 + rnd() * 0.5 };
      if (i < mud * n * 1.05 - 0.2) spots.push(spot);
    }
    for (let side = 0; side < 2; side++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const [x, y] = [X0 + (i + 0.5) * CELL, (j + 0.5) * CELL];
      if (!onBody(x, y)) continue;
      const k = (side * SHEET + j * NX + i) * 4;
      const rough = cloud(x * 11, y * 11, seed + side * 9) * 0.65 + cloud(x * 27, y * 27, seed + side * 5) * 0.35;
      let m = 0;
      for (const s of spots) {
        if (s.side !== side) continue;
        const d = Math.hypot((x - s.x) / s.r, (y - s.y) / (s.r * s.tall));
        if (d < 1.7) m = Math.max(m, clamp((1.12 - d + (rough - 0.5) * 1.3) * 2.2));
      }
      // and up the legs, after rain
      if (y < 0.66) m = Math.max(m, clamp((mud * 0.72 - y + (rough - 0.5) * 0.3) * 6) * clamp(mud * 1.8));
      const dust = clamp((1 - shine) * 0.6 + mud * 0.35) * clamp(0.35 + rough * 0.95);
      out[k] = m * 255;
      out[k + 1] = dust * (1 - m) * 255;
      out[k + 2] = shine * (1 - m) * (0.8 + rough * 0.2) * 255;
      out[k + 3] = 255;
    }
    return out;
  }

  // The places a horse may have opinions about. love: may be one it loves; touchy: may be one it cannot stand.
  const PLACES = {
    withers: { name: 'its withers', x: 0.28, y: 1.5, love: true },
    crest: { name: 'the top of its neck', x: 0.82, y: 1.72, love: true },
    breast: { name: 'its breast', x: 0.62, y: 1.18, love: true },
    shoulder: { name: 'its shoulder', x: 0.42, y: 1.24, love: true },
    back: { name: 'its back', x: -0.12, y: 1.47, love: true },
    rump: { name: 'the top of its tail', x: -0.72, y: 1.42, love: true },
    quarter: { name: 'its quarters', x: -0.66, y: 1.12, love: true },
    cheek: { name: 'its cheek', x: 1.12, y: 1.8, love: true },
    girth: { name: 'its girth', x: 0.3, y: 1.02, touchy: true },
    belly: { name: 'its belly', x: -0.06, y: 1.0, touchy: true },
    flank: { name: 'its flank', x: -0.36, y: 1.16, touchy: true },
  };
  const LOVED = Object.keys(PLACES).filter((p) => PLACES[p].love);
  const TOUCHY = Object.keys(PLACES).filter((p) => PLACES[p].touchy);
  /** What this horse always feels about being brushed. */
  const tasteOf = (horse) => ({ loves: LOVED[(horse.seed * 5 + 2) % LOVED.length], hates: TOUCHY[(horse.seed * 2 + 1) % TOUCHY.length] });

  const TOOLS = {
    comb: { name: 'Curry comb', line: 'Rubs mud loose. Not for legs or the head', r: 0.072 },
    brush: { name: 'Soft brush', line: 'Takes the dust off and makes it shine', r: 0.088 },
  };
  const FAST = 4.6; // metres a second along the horse: faster than this and it minds
  const HOLD = 1.5; // seconds of brushing a loved place before it sighs

  function grooming(horse, { seed = 1, coat, reach = null } = {}) {
    const rnd = H.dice(seed * 11 + 5);
    const data = coat || coatOf({ ...horse, seed });
    // what a brush can get at. Mud where it cannot is not counted, and not shown
    const can = new Uint8Array(SHEET * 2);
    for (let s = 0; s < 2; s++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = s * SHEET + j * NX + i;
      can[k] = reach ? reach[k] : onBody(X0 + (i + 0.5) * CELL, (j + 0.5) * CELL) ? 1 : 0;
      if (!can[k]) data[k * 4] = 0;
    }
    const taste = tasteOf(horse);
    const others = LOVED.filter((p) => p !== taste.loves);
    const today = others[Math.floor(rnd() * others.length)];
    const loved = [{ place: taste.loves, always: true }, { place: today, always: false }].map((l) => ({ ...l, ...PLACES[l.place], held: 0, found: false }));
    const hated = PLACES[taste.hates];
    const count = (side) => {
      let [m, d, g, n] = [0, 0, 0, 0];
      for (let k = side * SHEET; k < (side + 1) * SHEET; k++) if (can[k]) {
        m += data[k * 4];
        d += data[k * 4 + 1];
        g += data[k * 4 + 2];
        n++;
      }
      return { mud: m / 255 / n, dust: d / 255 / n, gloss: g / 255 / n };
    };
    const was = [count(0), count(1)];
    const dirt = (c) => c.mud + c.dust * 0.4;

    const me = { data, loved, taste, changed: true, mood: 0, warm: 0, cross: 0, upsets: 0, away: 0, time: 0, news: [], touching: false };
    let want = 0;
    let last = null; // the last stroke it felt: [tool, place, speed]
    let since = 9; // seconds since the brush last moved on the horse
    /** The brush went from a to b on this side, in dt seconds. Returns how fast. */
    me.stroke = (side, a, b, tool, dt) => {
      const T = TOOLS[tool];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const speed = len / Math.max(dt, 1 / 240);
      if (me.away > 0) return speed;
      const strength = speed < FAST ? 1 : clamp(1.6 - speed / FAST, 0.25, 1);
      const n = Math.max(1, Math.ceil(len / 0.02));
      const each = (len / n) * strength;
      for (let q = 1; q <= n; q++) {
        const [x, y] = [lerp(a[0], b[0], q / n), lerp(a[1], b[1], q / n)];
        const [i0, j0] = cellAt(x - T.r, y - T.r);
        const [i1, j1] = cellAt(x + T.r, y + T.r);
        const bony = BONY(x, y);
        for (let j = Math.max(0, j0); j <= Math.min(NY - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NX - 1, i1); i++) {
          const k = side * SHEET + j * NX + i;
          if (!can[k]) continue;
          const d = Math.hypot(X0 + (i + 0.5) * CELL - x, (j + 0.5) * CELL - y) / T.r;
          if (d > 1) continue;
          const w = each * (1 - d * d * 0.6);
          const c = k * 4;
          let [m, u, g] = [data[c] / 255, data[c + 1] / 255, data[c + 2] / 255];
          if (tool === 'comb') {
            const off = Math.min(m, w * 7);
            m -= off;
            u = Math.min(1, u + off * 0.75);
            if (m < 0.05 && g > 0.35) g -= w * 0.4;
          } else {
            const off = Math.min(m, w * (bony ? 4.4 : 0.28));
            m -= off;
            u = Math.max(0, u + off * 0.3 - w * 6.2);
            if (m < 0.25 && u < 0.35) g = Math.min(1, g + w * 4.2);
          }
          data[c] = Math.round(m * 255);
          data[c + 1] = Math.round(u * 255);
          data[c + 2] = Math.round(g * 255);
        }
      }
      me.changed = true;
      // ---------------------------------------------------- what it thinks of that
      const [x, y] = b;
      let warm = 0;
      for (const l of loved) {
        const d = Math.hypot(l.x - x, l.y - y);
        if (l.found) {
          warm = Math.max(warm, 0.45 * clamp(1 - d / 0.3));
          continue;
        }
        warm = Math.max(warm, clamp(1.12 - d / 0.62));
        if (d < 0.15 && speed < FAST && !(tool === 'comb' && BONY(x, y))) {
          l.held += dt;
          if (l.held > HOLD) {
            l.found = true;
            me.news.push({ kind: 'found', place: l.place, always: l.always });
          }
        }
      }
      const near = clamp(1.25 - Math.hypot(hated.x - x, hated.y - y) / 0.2);
      const cross = near * (tool === 'comb' ? 1.1 : 0.55) + (tool === 'comb' && BONY(x, y) ? 0.75 : 0) + clamp((speed - FAST) / 3.5) * 0.9;
      last = [tool, b, speed];
      me.warm = warm;
      me.cross = cross;
      want = clamp(warm - cross * 1.5, -1, 1);
      since = 0;
      return speed;
    };
    let sulked = false; // it has said so: it must calm down before it says so again
    me.step = (dt) => {
      me.time += dt;
      since += dt;
      me.away = Math.max(0, me.away - dt);
      me.touching = since < 0.25;
      if (me.mood > -0.3) sulked = false;
      if (me.away > 0) want = -0.75; // it keeps its ears back until it is over it
      else if (since > 0.35) want *= Math.exp(-dt * 1.2);
      me.mood += (want - me.mood) * (1 - Math.exp(-dt * (want < me.mood ? 1.5 : 2.6)));
      if (me.mood < -0.6 && !me.away && !sulked) {
        // it has had enough, for a moment. Nothing worse than that ever happens
        me.away = 1.4;
        sulked = true;
        me.upsets++;
        me.news.push({ kind: 'cross', why: last ? reason(...last) : '' });
      }
    };
    /** Why it minds, in words, or ''. */
    const reason = (tool, [x, y], speed) => (tool === 'comb' && BONY(x, y) ? 'The comb is too hard for legs and heads' : Math.hypot(hated.x - x, hated.y - y) < 0.24 ? `It does not like ${hated.name} touched` : speed > FAST ? 'That is too rough' : '');
    /** How clean a side is, 0 to 1. A side that was clean to begin with counts by how much it shines. */
    me.clean = (side) => {
      const now = count(side);
      return clamp(1 - dirt(now) / Math.max(0.04, dirt(was[side])));
    };
    me.gloss = (side) => count(side).gloss;
    /** Mud left on the whole horse, on the scale of horse.mud. */
    me.left = () => {
      const [a, b] = [count(0), count(1)];
      const from = was[0].mud + was[1].mud;
      return from < 0.002 ? 0 : clamp(((a.mud + b.mud) / from) * (horse.mud || 0));
    };
    me.spots = () => loved.filter((l) => l.found).length;
    /** 0 to 1: how clean, how shiny, and how good it was for the horse. */
    me.quality = () => {
      const clean = (me.clean(0) + me.clean(1)) / 2;
      const gloss = clamp(((me.gloss(0) + me.gloss(1)) / 2) * 1.12);
      return clamp(0.4 * clean + 0.25 * gloss + 0.17 * me.spots() + 0.05 - 0.05 * Math.min(4, me.upsets));
    };
    /** Nothing more to do. */
    me.finished = () => me.spots() === 2 && [0, 1].every((s) => me.clean(s) > 0.95 && me.gloss(s) > 0.82);
    return me;
  }

  Object.assign(H, { COAT, coatOf, grooming, tasteOf, PLACES, TOOLS, onBody });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
