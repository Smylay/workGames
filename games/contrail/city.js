// Contrail: where towns and cities go, and what is in them. No page code, so it also runs in Node.
//
//   const spots = Contrail.findSites({ land, seed, want: ['metro', 'city', 'town'], clear });   // where the ground allows them
//   const city = Contrail.makeCity({ ...spots[0], seed, gates: [angle, ...], land, biome, style, sun });
//   Contrail.paintCity(city, makeCanvas, size);      // the ground from above: { ground, lamps }, two canvases
//
// A town grows the way real ones do, in this order:
//
//   Survey     from the middle outwards in 48 directions, until the ground gets wet, steep or too high. That outline is
//              the town: a round one on a plain, a long one in a valley, a half one on a shore. How much ground there is
//              decides what it can be (TIERS).
//   Gates      where the country roads arrive (game.js finds those first). Avenues run from the gates to the middle.
//   Districts  the avenues and one or two ring roads cut the town into convex pieces. Each gets a use: the core, courtyard
//              blocks, houses, works, a park, a harbour if there is a shore.
//   Blocks     every district is cut into blocks along its own longest side; the cuts are the streets.
//   Buildings  fill a rectangle that fits inside their block, so nothing can stand on a street. Heights follow one hill
//              over the core, which is what makes a skyline.
//
// Everything is in world metres. Points are [x, z]. A direction `a` points along (cos a, sin a). Polygons are convex and
// have their inside on the left, so their area is positive.
(() => {
  const Contrail = (globalThis.Contrail = globalThis.Contrail || {});
  const TAU = Math.PI * 2;
  const DIRS = 48; // directions a town is measured in
  const STEP = 24; // metres between two looks at the ground
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // reach: how far it may grow. least: the size (radius of a circle with the same ground) it needs. steep, climb: the
  // slope and the height above the middle where it stops. avenues: how many at least. core: radius of the middle, as a
  // share. mid: the second ring. plaza: half the width of the square in the middle. top: the tallest building.
  const TIERS = {
    metro: { reach: 660, least: 430, steep: 0.24, climb: 85, avenues: 8, core: 0.3, mid: 0.63, plaza: 50, top: 172, pixels: 1024 },
    city: { reach: 470, least: 300, steep: 0.26, climb: 75, avenues: 7, core: 0.36, mid: 0.68, plaza: 40, top: 104, pixels: 1024 },
    town: { reach: 300, least: 175, steep: 0.28, climb: 60, avenues: 5, core: 0.42, mid: 0, plaza: 26, top: 30, pixels: 512 },
    hamlet: { reach: 185, least: 85, steep: 0.34, climb: 60, avenues: 3, core: 0, mid: 0, plaza: 17, top: 12, pixels: 256 },
  };
  const ORDER = ['metro', 'city', 'town', 'hamlet'];
  // Widths of the streets, pavements included.
  const WIDE = { avenue: 22, ring: 18, street: 11, lane: 8 };

  // ---------------------------------------------------------------- convex polygons
  const area = (p) => {
    let s = 0;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[(i + 1) % p.length];
      s += ax * bz - bx * az;
    }
    return s / 2;
  };
  const centre = (p) => {
    let x = 0;
    let z = 0;
    let s = 0;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[(i + 1) % p.length];
      const c = ax * bz - bx * az;
      x += (ax + bx) * c;
      z += (az + bz) * c;
      s += c * 3;
    }
    return Math.abs(s) < 1e-6 ? p[0] : [x / s, z / s];
  };
  /** The part of p on the side of a line where nx·x + nz·z is at least d. */
  function cut(p, nx, nz, d) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      const da = nx * a[0] + nz * a[1] - d;
      const db = nx * b[0] + nz * b[1] - d;
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
      }
    }
    return out;
  }
  const inward = ([ax, az], [bx, bz]) => {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return [-(bz - az) / l, (bx - ax) / l];
  };
  /** p with every side moved in; `by` is metres, or a function of the number of the side. */
  function inset(p, by) {
    let out = p;
    for (let i = 0; i < p.length && out.length > 2; i++) {
      const m = typeof by === 'function' ? by(i) : by;
      if (!m) continue;
      const [nx, nz] = inward(p[i], p[(i + 1) % p.length]);
      out = cut(out, nx, nz, nx * p[i][0] + nz * p[i][1] + m);
    }
    return out.length > 2 ? out : [];
  }
  /** How far inside p a point is: below 0 is outside. */
  function depth(p, x, z) {
    let m = Infinity;
    for (let i = 0; i < p.length; i++) {
      const [nx, nz] = inward(p[i], p[(i + 1) % p.length]);
      m = Math.min(m, nx * (x - p[i][0]) + nz * (z - p[i][1]));
    }
    return m;
  }
  /** Reach of p along the direction a, and across it. */
  function extent(p, a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of p) {
      const u = x * c + z * s;
      const v = -x * s + z * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    return { u0, u1, v0, v1, c, s };
  }
  const longest = (p) => {
    let best = 0;
    let a = 0;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[(i + 1) % p.length];
      const l = Math.hypot(bx - ax, bz - az);
      if (l > best) [best, a] = [l, Math.atan2(bz - az, bx - ax)];
    }
    return a;
  };
  /** A rectangle is { x, z, hw, hd, a }: hw is half its length along a. This is the point (u, v) of it. */
  const at = (q, u, v) => [q.x + u * Math.cos(q.a) - v * Math.sin(q.a), q.z + u * Math.sin(q.a) + v * Math.cos(q.a)];
  const corners = (q) => [at(q, -q.hw, -q.hd), at(q, q.hw, -q.hd), at(q, q.hw, q.hd), at(q, -q.hw, q.hd)];
  const holds = (p, q, pad = 0) => corners(q).every(([x, z]) => depth(p, x, z) >= pad);
  /** The largest of a few rectangles along a that fit inside p. Or null. */
  function fit(p, a, pad = 0) {
    if (p.length < 3) return null;
    const [x, z] = centre(p);
    const e = extent(p, a);
    let best = null;
    for (let i = 10; i >= 3; i--) {
      for (let j = 10; j >= 3; j--) {
        const hw = ((e.u1 - e.u0) / 2) * (i / 10);
        const hd = ((e.v1 - e.v0) / 2) * (j / 10);
        if (best && hw * hd <= best.hw * best.hd) break;
        const q = { x, z, hw, hd, a };
        if (holds(p, q, pad)) best = q;
      }
    }
    return best;
  }
  /** The same, along a or along the longest side of p, whichever leaves more room. */
  function fitBest(p, a, pad = 0) {
    const q = fit(p, a, pad);
    const o = p.length > 2 ? fit(p, longest(p), pad) : null;
    return o && (!q || o.hw * o.hd > q.hw * q.hd * 1.15) ? o : q;
  }
  /** The smallest convex outline round some points. */
  function hull(pts) {
    const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
      const h = [];
      for (const q of list) {
        while (h.length > 1) {
          const [ax, az] = h[h.length - 2];
          const [bx, bz] = h[h.length - 1];
          if ((bx - ax) * (q[1] - az) - (bz - az) * (q[0] - ax) > 0) break;
          h.pop();
        }
        h.push(q);
      }
      h.pop();
      return h;
    };
    return [...half(s), ...half(s.reverse())];
  }

  // ---------------------------------------------------------------- the ground
  /** How much of a town fits here: its outline in 48 directions, why it stops in each, and its size. */
  function survey(land, x, z, tier) {
    const T = TIERS[tier];
    const h0 = land(x, z);
    const R = new Array(DIRS).fill(0);
    const why = new Array(DIRS).fill('full');
    for (let k = 0; k < DIRS; k++) {
      const c = Math.cos((k / DIRS) * TAU);
      const s = Math.sin((k / DIRS) * TAU);
      let last = h0;
      for (let d = STEP; d <= T.reach + STEP - 1; d += STEP) {
        const m = Math.min(d, T.reach);
        const h = land(x + c * m, z + s * m);
        if (h < 6) why[k] = 'water';
        else if (Math.abs(h - last) / STEP > T.steep || Math.abs(h - h0) > T.climb) why[k] = 'steep';
        if (why[k] !== 'full') break;
        last = h;
        R[k] = m;
      }
    }
    // No spikes: a direction reaches little further than the ones beside it.
    for (let pass = 0; pass < 8; pass++) {
      for (let k = 0; k < DIRS; k++) R[k] = Math.min(R[k], (R[(k + 1) % DIRS] + R[(k + DIRS - 1) % DIRS]) / 2 + T.reach * 0.035);
    }
    const ground = (R.reduce((sum, r) => sum + r * r, 0) * Math.PI) / DIRS;
    // With a cliff or the sea right beside the middle there is no room for a square: no town at all.
    return { R, why, size: Math.min(...R) < T.reach * 0.18 ? 0 : Math.sqrt(ground / Math.PI) };
  }
  const reachAt = (R, a) => {
    const k = ((((a / TAU) % 1) + 1) % 1) * DIRS;
    const i = Math.floor(k);
    return lerp(R[i % DIRS], R[(i + 1) % DIRS], k - i);
  };

  /**
   * Places for towns, best ground first. want: tiers in order of importance; a place too small for its tier gets the largest
   * that fits. clear(x, z, apart) says whether a place is far enough from everything else.
   */
  function findSites({ land, seed, want, clear = () => true, half = 8600, high = 1180, apart = [2100, 1600, 1150], tries = 900 }) {
    const r = rng(seed);
    const spots = [];
    for (let i = 0; i < tries; i++) {
      const x = (r() * 2 - 1) * half;
      const z = (r() * 2 - 1) * half;
      const h = land(x, z);
      if (h < 9 || h > high) continue;
      // A quick look round before the long one.
      let worst = 0;
      for (const [dx, dz] of [[90, 0], [-90, 0], [0, 90], [0, -90]]) {
        const g = land(x + dx, z + dz);
        worst = Math.max(worst, g < 6 ? 99 : Math.abs(g - h));
      }
      if (worst > 28) continue;
      spots.push({ x, z, h });
    }
    const out = [];
    const free = (s, d) => out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) >= d) && clear(s.x, s.z, d);
    for (const tier of want) {
      let found = null;
      for (const d of apart) {
        const list = spots.filter((s) => free(s, d));
        // Large towns look at every place, small ones take what comes: not every village is on the best ground.
        const look = tier === 'metro' || tier === 'city' ? list : list.slice(0, 40);
        const ranked = look
          .map((s) => {
            const shape = (s[tier] ||= survey(land, s.x, s.z, tier));
            const shore = shape.why.filter((w) => w === 'water').length;
            // Low ground and a bit of shore are where people settle.
            return { ...s, shape, score: shape.size * (1 - s.h / 3500) * (shore > 2 && shore < 24 ? 1.12 : 1) };
          })
          .sort((a, b) => b.score - a.score);
        found = ranked.find((s) => s.shape.size >= TIERS[tier].least);
        if (found) {
          // One of the good ones, not always the very best.
          const good = ranked.filter((s) => s.score > found.score * 0.93 && s.shape.size >= TIERS[tier].least);
          found = { ...good[Math.floor(r() * Math.min(5, good.length))], tier };
          break;
        }
        for (const less of ORDER.slice(ORDER.indexOf(tier) + 1)) {
          for (const s of ranked.slice(0, 60)) {
            const shape = (s[less] ||= survey(land, s.x, s.z, less));
            if (shape.size >= TIERS[less].least) {
              found = { ...s, shape, tier: less };
              break;
            }
          }
          if (found) break;
        }
        if (found) break;
      }
      if (found) out.push({ x: found.x, z: found.z, tier: found.tier, shape: found.shape });
    }
    return out;
  }

  // ---------------------------------------------------------------- what things look like
  // Roofs of the houses: shape, and colours to choose from. pools: how many gardens have one.
  const ROOFS = {
    temperate: { kind: 'gable', cols: [0x7c4a3a, 0x5b5f66, 0x8a5a44, 0x6d5548], pools: 0.05 },
    tropical: { kind: 'hip', cols: [0x3f7f7a, 0xc08050, 0x4f8f86, 0xd8d2c0], pools: 0.3 },
    arctic: { kind: 'vault', cols: [0x9c3f2c, 0x4c6076, 0x7d8a96, 0xb06a34], pools: 0 },
    autumn: { kind: 'gable', cols: [0x7d3f2c, 0x5c4a3e, 0x94562f, 0x4f4a48], pools: 0.03 },
    mediterranean: { kind: 'hip', cols: [0xb9654a, 0xc4785a, 0xa95840, 0xd8cbb0], pools: 0.28 },
    desert: { kind: 'flat', cols: [0xd8c39c, 0xc9ab7e, 0xe4d6b8], pools: 0.16 },
  };
  // The landmarks on the squares: radius and height at full size. game.js builds them.
  const LANDMARKS = { collector: { r: 28, h: 130 }, spire: { r: 24, h: 150 }, saucer: { r: 30, h: 104 }, dome: { r: 34, h: 32 }, dish: { r: 13, h: 30 } };
  // Walls that the game's shader knows how to draw (SKINS in game.js): windows by number.
  const SKIN = { plain: 0, punched: 1, ribbon: 2, curtain: 3, balcony: 4, shop: 5, works: 6, house: 7 };

  // ---------------------------------------------------------------- one town
  function makeCity({ seed, x, z, tier, shape, gates = [], land, biome = 'temperate', style, sun = { x: 0.4, y: 0.8, z: 0.3 }, low = false }) {
    const T = TIERS[tier];
    const r = rng(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const between = (a, b) => a + r() * (b - a);
    const roofs = ROOFS[biome] || ROOFS.temperate;
    const wob = [r() * TAU, r() * TAU];
    // Where nothing stops it, a town still does not end in a circle.
    const edge = (a) => reachAt(shape.R, a) * (1 - 0.09 * (1 + Math.sin(a * 3 + wob[0])) * 0.6 - 0.05 * (1 + Math.sin(a * 5 + wob[1])));
    const city = {
      x, z, tier, biome, style, sun, size: shape.size, reach: 0, top: 0,
      streets: [], // { ax, az, bx, bz, kind, w }
      districts: [], // { use, poly, blocks: [{ poly, use }] }
      buildings: [], // { x, z, hw, hd, a, y0, y1, use }: the ground each one stands on
      boxes: [], rounds: [], gables: [], hips: [], vaults: [], domes: [], glows: [], // what to draw, see `put`
      solids: [], // what a jet can hit: { x, z, hw, hd, a, y0, y1, label }
      trees: [], // { x, z, k }
      marks: [], // what else is painted on the ground, see paintCity
      features: [], // { kind, x, z, y, k, r, h, turn }: landmarks that game.js builds
      gates: [], // { a, x, z }: where a country road may arrive
      seed,
      ground: land,
    };

    // ---- helpers for buildings
    const level = (q) => {
      let lo = land(q.x, q.z);
      let hi = lo;
      for (const [cx, cz] of corners(q)) {
        const h = land(cx, cz);
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
      return { lo, hi };
    };
    const put = (list, q, y0, y1, color, skin = SKIN.plain) => city[list].push({ x: q.x, z: q.z, hw: q.hw, hd: q.hd, a: q.a, y0, y1, color, skin, s: r(), street: clamp(land(q.x, q.z) - y0, 0, 60) });
    const solid = (q, y0, y1, label = 'a building') => city.solids.push({ x: q.x, z: q.z, hw: q.hw, hd: q.hd, a: q.a, y0, y1, label });
    /** A part of a rectangle: its middle at (u, v), as shares of the half sizes, and its size as shares. */
    const part = (q, u, v, w, d) => {
      const [px, pz] = at(q, u * q.hw, v * q.hd);
      return { x: px, z: pz, hw: q.hw * w, hd: q.hd * d, a: q.a };
    };
    const stand = (q, h, use) => {
      const g = level(q);
      city.buildings.push({ x: q.x, z: q.z, hw: q.hw, hd: q.hd, a: q.a, y0: g.lo - 3, y1: g.hi + h, use });
      city.top = Math.max(city.top, h);
      return { foot: g.lo - 3, base: g.hi };
    };
    const tree = (tx, tz, k) => city.trees.push({ x: tx, z: tz, k });
    const wall = () => (r() < 0.05 ? style.accent : pick(style.walls));
    /** Plant and lift housings, so that a flat roof is not a bare lid. */
    const roofBits = (q, y) => {
      if (low) return;
      const n = q.hw * q.hd > 160 ? 2 : 1;
      for (let i = 0; i < n; i++) put('boxes', part(q, between(-0.5, 0.5), between(-0.45, 0.45), between(0.14, 0.3), between(0.16, 0.34)), y, y + between(2.4, 5), r() < 0.5 ? style.frame : style.walls[2]);
    };

    // ---- tall buildings
    function tower(q, h) {
      const { foot, base } = stand(q, h, 'tower');
      const podium = clamp(h * 0.1, 8, 15);
      const main = wall();
      const skin = r() < 0.42 ? SKIN.curtain : r() < 0.55 ? SKIN.ribbon : SKIN.punched;
      const col = skin === SKIN.curtain ? style.glass : main;
      put('boxes', q, foot, base + podium, pick(style.walls), SKIN.shop);
      solid(q, foot, base + podium);
      const y = base + podium;
      const top = base + h;
      const kind = r();
      const least = Math.min(q.hw, q.hd);
      const lamp = (p, ty) => h > 85 && city.glows.push({ x: p.x, z: p.z, hw: 1.1, hd: 1.1, a: q.a, y0: ty, y1: ty + 2.6, color: 0xff4530 });
      if (kind < 0.34) {
        // Set back in steps, with a mast.
        const steps = [[0.84, 0.58], [0.66, 0.84], [0.42, 1]];
        let from = y;
        for (const [w, to] of steps) {
          const p = part(q, 0, 0, w, w);
          put('boxes', p, from, base + h * to, col, skin);
          solid(p, from, base + h * to);
          from = base + h * to;
        }
        const mast = { x: q.x, z: q.z, hw: 0.9, hd: 0.9, a: q.a };
        put('boxes', mast, top, top + h * 0.16, style.frame);
        lamp(q, top + h * 0.16);
      } else if (kind < 0.58) {
        // A slab, and the lifts in a taller spine beside it.
        const p = part(q, 0, -0.12, 0.92, 0.5);
        put('boxes', p, y, base + h * 0.94, col, skin);
        solid(p, y, base + h * 0.94);
        const spine = part(q, between(-0.4, 0.4), 0.52, 0.2, 0.18);
        put('boxes', spine, y, top, r() < 0.4 ? style.accent : style.walls[2]);
        solid(spine, y, top);
        roofBits(p, base + h * 0.94);
        lamp(spine, top);
      } else if (kind < 0.76 && least > 9) {
        // Round, under a wider crown.
        const R = least * 0.8;
        const p = { x: q.x, z: q.z, hw: R, hd: R, a: q.a };
        put('rounds', p, y, base + h * 0.93, col, skin);
        solid({ ...p, hw: R * 0.88, hd: R * 0.88 }, y, top);
        put('rounds', { ...p, hw: R * 1.14, hd: R * 1.14 }, base + h * 0.93, base + h * 0.96, style.walls[0]);
        put('rounds', { ...p, hw: R * 0.6, hd: R * 0.6 }, base + h * 0.96, top, style.frame);
        lamp(p, top);
      } else if (kind < 0.88 && Math.max(q.hw, q.hd) > 15) {
        // Two, and a bridge between them.
        const long = q.hw >= q.hd;
        const place = (s) => (long ? part(q, s * 0.56, 0, 0.32, 0.72) : part(q, 0, s * 0.56, 0.72, 0.32));
        for (const [s, share] of [[-1, 1], [1, between(0.72, 0.92)]]) {
          const p = place(s);
          put('boxes', p, y, base + h * share, col, skin);
          solid(p, y, base + h * share);
          roofBits(p, base + h * share);
          if (share === 1) lamp(p, top);
        }
        const deck = long ? part(q, 0, 0, 0.3, 0.3) : part(q, 0, 0, 0.3, 0.3);
        put('boxes', deck, base + h * 0.5, base + h * 0.5 + 7, style.accent2, SKIN.ribbon);
        solid(deck, base + h * 0.5, base + h * 0.5 + 7);
      } else {
        const p = part(q, 0, 0, 0.78, 0.78);
        put('boxes', p, y, top - 6, col, skin);
        solid(p, y, top);
        put('boxes', part(q, 0, 0, 0.84, 0.84), top - 6, top - 3.5, style.walls[0]);
        put('boxes', part(q, 0, 0, 0.5, 0.5), top - 3.5, top, style.frame);
        lamp(p, top);
      }
    }
    /** An ordinary building with a flat roof. */
    function plain(q, h, use, skin = r() < 0.5 ? SKIN.punched : r() < 0.5 ? SKIN.ribbon : SKIN.balcony, color = wall()) {
      const { foot, base } = stand(q, h, use);
      put('boxes', q, foot, base + h, color, skin);
      solid(q, foot, base + h);
      roofBits(q, base + h);
      return base + h;
    }
    function house(q, h) {
      const { foot, base } = stand(q, h + 3, 'house');
      const color = pick(style.walls);
      const roof = pick(roofs.cols);
      put('boxes', q, foot, base + h, color, SKIN.house);
      solid(q, foot, base + h + 3, 'a house');
      const eaves = { ...q, hw: q.hw + 0.7, hd: q.hd + 0.7 };
      if (roofs.kind === 'gable') put('gables', eaves, base + h, base + h + q.hd * 0.85, roof);
      else if (roofs.kind === 'hip') put('hips', eaves, base + h, base + h + q.hd * 0.55, roof);
      else if (roofs.kind === 'vault') put('vaults', eaves, base + h, base + h + q.hd * 0.8, roof);
      else if (!low && r() < 0.5) put('boxes', part(q, between(-0.4, 0.4), 0, 0.45, 0.8), base + h, base + h + 2.6, roof, SKIN.house);
    }

    // ---- blocks
    const paint = (kind, o) => city.marks.push({ kind, ...o });
    /** Towers and offices. tall is 0 at the edge of the core and 1 at the square. */
    function officeBlock(b, a) {
      const q = fitBest(b.poly, a, 3.5);
      if (!q || Math.min(q.hw, q.hd) < 6) return pocket(b);
      const lots = [];
      const long = Math.max(q.hw, q.hd);
      const n = long > 34 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const s = n === 1 ? 0 : i ? 0.52 : -0.52;
        lots.push(q.hw >= q.hd ? part(q, s, 0, n === 1 ? 1 : 0.44, 1) : part(q, 0, s, 1, n === 1 ? 1 : 0.44));
      }
      for (const lot of lots) {
        // No tower fills a whole block: what is left is a forecourt.
        const most = 21;
        const l = { ...lot, hw: Math.min(lot.hw, most), hd: Math.min(lot.hd, most) };
        const d = Math.hypot(l.x - x, l.z - z) / core;
        const hill = Math.exp(-d * d * 1.25);
        const h = lerp(16, T.top, hill * between(0.3, 1));
        if (h > 34 && Math.min(l.hw, l.hd) > 8) tower(l, h);
        else plain(l, clamp(h, 11, 34), 'office');
      }
    }
    /** Whether two rectangles overlap by more than a sliver. */
    function clash(p, q) {
      if (Math.hypot(p.x - q.x, p.z - q.z) > Math.hypot(p.hw, p.hd) + Math.hypot(q.hw, q.hd)) return false;
      let left = corners(p);
      const c = corners(q);
      for (let i = 0; i < 4 && left.length > 2; i++) {
        const [nx, nz] = inward(c[i], c[(i + 1) % 4]);
        left = cut(left, nx, nz, nx * c[i][0] + nz * c[i][1]);
      }
      return left.length > 2 && area(left) > 0.5;
    }
    /** Houses wall to wall along every side of a block, whatever its shape, round a yard they share. */
    function terrace(b, h) {
      const lots = [];
      const t = between(5.2, 6.4); // half as deep as the houses are
      b.poly.forEach((A, i) => {
        const B = b.poly[(i + 1) % b.poly.length];
        const l = Math.hypot(B[0] - A[0], B[1] - A[1]);
        const side = { x: A[0], z: A[1], a: Math.atan2(B[1] - A[1], B[0] - A[0]) };
        for (let u = 2.6; u < l - 12; ) {
          const w = Math.min(between(13, 24), l - 2.6 - u);
          const [px, pz] = at(side, u + w / 2, t + 2.8);
          const q = { x: px, z: pz, hw: w / 2, hd: t, a: side.a };
          if (w > 8 && holds(b.poly, q, 2) && !lots.some((o) => clash(o, q))) {
            lots.push(q);
            u += w;
          } else u += 3;
        }
      });
      if (lots.length < 3) return false;
      paint('yard round', { poly: inset(b.poly, t * 2 + 3.4), green: r() < 0.7 });
      const color = wall();
      const skins = [SKIN.punched, SKIN.balcony, SKIN.punched, SKIN.shop];
      for (const q of lots) if (r() < 0.96) plain(q, Math.max(9, h * between(0.8, 1.15)), 'flats', pick(skins), r() < 0.45 ? color : wall());
      const yard = inset(b.poly, t * 2 + 6);
      if (yard.length > 2) {
        const [cx, cz] = centre(yard);
        for (const [px, pz] of yard) {
          const s = between(0.2, 0.85);
          if (r() < 0.8) tree(lerp(cx, px, s), lerp(cz, pz, s), between(0.3, 0.48));
        }
      }
      return true;
    }
    /** Houses round a yard, bars in a row, or one long hall. */
    function flatsBlock(b, a) {
      const q = fitBest(b.poly, a, 3);
      if (!q || Math.min(q.hw, q.hd) < 5) return pocket(b);
      const d = clamp((Math.hypot(q.x - x, q.z - z) - core) / Math.max(60, city.reach - core));
      const h = lerp(T.top > 60 ? 27 : 18, 10, d) * between(0.8, 1.2);
      const wide = Math.min(q.hw, q.hd);
      if (r() < 0.62 && terrace(b, h)) return;
      const what = r();
      if (wide > 21 && what < 0.6) {
        const t = 6.5; // half as deep as the houses are
        const color = wall();
        const skin = r() < 0.5 ? SKIN.punched : SKIN.balcony;
        const side = (u, v, hw, hd) => {
          const [px, pz] = at(q, u, v);
          if (r() < 0.94) plain({ x: px, z: pz, hw, hd, a: q.a }, h * between(0.86, 1.14), 'flats', skin, r() < 0.7 ? color : wall());
        };
        side(0, -(q.hd - t), q.hw, t);
        side(0, q.hd - t, q.hw, t);
        side(-(q.hw - t), 0, t, q.hd - 2 * t - 0.4);
        side(q.hw - t, 0, t, q.hd - 2 * t - 0.4);
        paint('lawn', { q: { ...q, hw: q.hw - 2 * t, hd: q.hd - 2 * t } });
        for (let i = 0; i < 4; i++) tree(...at(q, between(-0.7, 0.7) * (q.hw - 2 * t), between(-0.7, 0.7) * (q.hd - 2 * t)), between(0.3, 0.46));
      } else if (wide > 14 && what < 0.86) {
        const n = Math.max(1, Math.floor((q.hw * 2) / 27));
        paint('lawn', { q });
        for (let i = 0; i < n; i++) {
          const u = n === 1 ? 0 : lerp(-q.hw + 7, q.hw - 7, i / (n - 1));
          const [px, pz] = at(q, u, 0);
          plain({ x: px, z: pz, hw: Math.min(6.5, q.hw), hd: q.hd * 0.94, a: q.a }, h * 1.15, 'flats', SKIN.balcony);
          if (i) for (const v of [-0.6, 0, 0.6]) tree(...at(q, u - (q.hw - 7) / (n - 1), v * q.hd), between(0.3, 0.42));
        }
      } else {
        const lot = { ...q, hw: Math.min(q.hw, 26), hd: Math.min(q.hd, 17) };
        if (r() < 0.4 && lot.hw > 12) hallOf(lot, between(9, 13), 'market', pick(roofs.cols), SKIN.shop);
        else plain(lot, h, 'flats');
        paint('cars', { q, not: lot });
      }
    }
    function hallOf(q, h, use, roof, skin) {
      const { foot, base } = stand(q, h + 4, use);
      put('boxes', q, foot, base + h, pick(style.walls), skin);
      put('vaults', { ...q, hw: q.hw + 0.5, hd: q.hd + 0.5 }, base + h, base + h + Math.min(7, q.hd * 0.45), roof);
      solid(q, foot, base + h + 4, use === 'works' ? 'a factory' : 'a building');
    }
    /** Two rows of houses, back to back, each with a garden. */
    function homesBlock(b, a) {
      const e = extent(b.poly, a);
      const across = e.v1 - e.v0;
      const rows = across > 46 ? [-1, 1] : [0];
      const [mx, mz] = centre(b.poly);
      const mid = { x: mx, z: mz, a };
      const pitch = between(21, 27) * (low ? 1.3 : 1);
      const n = Math.floor((e.u1 - e.u0) / pitch);
      const cu = mx * e.c + mz * e.s;
      const cv = -mx * e.s + mz * e.c;
      for (const row of rows) {
        // The houses keep to the street side of their garden.
        const v = row ? row * (across / 2 - 13) + (e.v0 + e.v1) / 2 - cv : 0;
        for (let i = 0; i < n; i++) {
          const u = e.u0 - cu + (i + 0.5) * ((e.u1 - e.u0) / n);
          const [px, pz] = at(mid, u, v);
          const garden = { x: px, z: pz, hw: pitch / 2 - 0.8, hd: 11, a };
          if (depth(b.poly, px, pz) < 9) continue;
          if (r() < 0.07) {
            tree(px, pz, between(0.35, 0.6));
            continue;
          }
          const turn = r() < 0.3 ? Math.PI / 2 : 0;
          const q = { x: px, z: pz, hw: between(4.8, 6.8), hd: between(3.9, 5), a: a + turn };
          if (!holds(b.poly, q, 2)) continue;
          if (holds(b.poly, garden, 0.5)) paint('garden', { q: garden, tone: r(), row });
          house(q, r() < 0.45 ? between(3.4, 4.2) : between(5.8, 7.2));
          const back = row ? -row : 1;
          if (r() < roofs.pools) {
            const [wx, wz] = at(mid, u + between(-3, 3), v + back * 10.5);
            const pool = { x: wx, z: wz, hw: 3.4, hd: 2, a };
            if (holds(b.poly, pool, 1)) paint('pool', { q: pool });
          } else if (r() < 0.55) {
            const [tx, tz] = at(mid, u + between(-6, 6), v + back * 9);
            if (depth(b.poly, tx, tz) > 4) tree(tx, tz, between(0.28, 0.5));
          }
        }
      }
    }
    function worksBlock(b, a) {
      const q = fitBest(b.poly, a, 5);
      if (!q || Math.min(q.hw, q.hd) < 8) return pocket(b);
      paint('yard', { q });
      const what = r();
      if (what < 0.62) {
        const n = q.hw > 32 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const lot = part(q, n === 1 ? -0.1 : i ? 0.52 : -0.52, -0.2, n === 1 ? 0.8 : 0.42, 0.62);
          hallOf(lot, between(9, 15), 'works', pick([style.frame, style.walls[2], style.accent2]), SKIN.works);
        }
        paint('lorries', { q: part(q, 0, 0.76, 0.95, 0.16) });
        if (r() < 0.5 && q.hd > 13) {
          const c = part(q, 0.86, 0.62, 0, 0);
          const stack = { x: c.x, z: c.z, hw: 2.2, hd: 2.2, a };
          if (holds(b.poly, stack, 1)) {
            const { foot, base } = stand(stack, 46, 'chimney');
            put('rounds', stack, foot, base + 40, style.walls[0]);
            put('rounds', { ...stack, hw: 2.4, hd: 2.4 }, base + 40, base + 46, style.accent);
            solid(stack, foot, base + 46, 'a chimney');
          }
        }
      } else if (what < 0.82) {
        // Tanks in rows.
        const R = clamp(Math.min(q.hw, q.hd) * 0.3, 5, 11);
        for (let u = -q.hw + R; u <= q.hw - R + 0.1; u += R * 2.6) {
          for (let v = -q.hd + R; v <= q.hd - R + 0.1; v += R * 2.6) {
            const [px, pz] = at(q, u, v);
            const tank = { x: px, z: pz, hw: R, hd: R, a };
            const h = R * between(0.9, 1.5);
            const { foot, base } = stand(tank, h, 'tank');
            put('rounds', tank, foot, base + h, style.walls[0]);
            put('domes', tank, base + h, base + h + R * 0.3, style.walls[1]);
            solid({ ...tank, hw: R * 0.88, hd: R * 0.88 }, foot, base + h, 'a storage tank');
          }
        }
      } else {
        // Containers.
        const cols = [style.accent, style.accent2, style.walls[2], 0x4d6a8a, 0x8a4038];
        const rows = Math.floor((q.hd * 2) / 9);
        for (let i = 0; i < rows; i++) {
          for (let u = -q.hw + 7; u <= q.hw - 7; u += 14) {
            if (r() < 0.25) continue;
            const [px, pz] = at(q, u, -q.hd + 4.5 + i * 9);
            const c = { x: px, z: pz, hw: 6, hd: 1.6, a };
            const { foot, base } = stand(c, 9, 'containers');
            const h = 2.7 * (1 + Math.floor(r() * 3));
            put('boxes', c, foot, base + h, pick(cols), SKIN.works);
            solid(c, foot, base + h, 'a stack of containers');
          }
        }
      }
    }
    /** A scrap of green where nothing fits. */
    function pocket(b) {
      paint('green', { poly: b.poly });
      const [cx, cz] = centre(b.poly);
      const n = clamp(Math.floor(area(b.poly) / 420), 1, 6);
      for (let i = 0; i < n; i++) {
        const [px, pz] = b.poly[i % b.poly.length];
        const t = between(0.1, 0.6);
        tree(lerp(cx, px, t), lerp(cz, pz, t), between(0.32, 0.6));
      }
    }
    function park(d) {
      const p = inset(d.poly, 4);
      d.blocks.push({ poly: p, use: 'park' });
      if (p.length < 3) return;
      paint('green', { poly: p });
      const a = longest(p);
      const [cx, cz] = centre(p);
      let keep = 0;
      if (tier === 'metro' || tier === 'city') {
        // A ground for the big match, if there is room.
        const hw = tier === 'metro' ? 56 : 46;
        for (const turn of [0, Math.PI / 2]) {
          const q = { x: cx, z: cz, hw, hd: hw * 0.78, a: a + turn };
          if (!holds(p, q, 4)) continue;
          keep = hw * 1.25;
          stadium(q);
          break;
        }
      }
      const e = extent(p, a);
      if (!keep) paint('pond', { x: cx, z: cz, rx: (e.u1 - e.u0) * 0.17, rz: (e.v1 - e.v0) * 0.16, a });
      paint('paths', { poly: p, x: cx, z: cz });
      const n = Math.min(low ? 40 : 110, Math.floor(area(p) / 330));
      for (let i = 0; i < n * 3 && n; i++) {
        if (i > n * 3 - 1) break;
        const u = lerp(e.u0, e.u1, r());
        const v = lerp(e.v0, e.v1, r());
        const px = u * e.c - v * e.s;
        const pz = u * e.s + v * e.c;
        if (depth(p, px, pz) < 5 || r() > 0.4) continue;
        const du = (px - cx) * e.c + (pz - cz) * e.s;
        const dv = -(px - cx) * e.s + (pz - cz) * e.c;
        if (Math.hypot(du, dv) < keep || (!keep && Math.hypot(du / ((e.u1 - e.u0) * 0.2), dv / ((e.v1 - e.v0) * 0.2)) < 1)) continue;
        tree(px, pz, between(0.42, 0.85));
      }
    }
    function stadium(q) {
      const { foot, base } = stand(q, 24, 'stadium');
      paint('pitch', { q: { ...q, hw: q.hw * 0.56, hd: q.hd * 0.5 } });
      // Eight stands round the pitch, high at the back.
      const n = 14;
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * TAU;
        const [px, pz] = at(q, Math.cos(t) * q.hw * 0.84, Math.sin(t) * q.hd * 0.84);
        const out = Math.atan2(Math.sin(t) * q.hw * 0.84, Math.cos(t) * q.hd * 0.84) + q.a;
        const half = (Math.PI * (q.hw + q.hd) * 0.84) / n / 2 + 1.2;
        const s = { x: px, z: pz, hw: 7, hd: half, a: out };
        put('boxes', s, foot, base + 13, style.walls[1], SKIN.ribbon);
        const [bx, bz] = at(s, 4.6, 0);
        put('boxes', { x: bx, z: bz, hw: 5.4, hd: half + 0.6, a: out }, base + 17.5, base + 19.5, style.walls[0]);
        put('boxes', { ...spotOn(s, 8.4, 0), hw: 1, hd: half * 0.5, a: out }, foot, base + 21, i % 2 ? style.accent : style.frame);
        solid(s, foot, base + 20, 'the stadium');
      }
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const [px, pz] = at(q, u * q.hw * 0.95, v * q.hd * 0.95);
        city.glows.push({ x: px, z: pz, hw: 3, hd: 1.4, a: q.a, y0: base + 30, y1: base + 33, color: 0xfff4d8 });
        put('boxes', { x: px, z: pz, hw: 0.7, hd: 0.7, a: q.a }, foot, base + 30, style.frame);
      }
    }

    // ---- streets and blocks
    const street = (ax, az, bx, bz, kind) => city.streets.push({ ax, az, bx, bz, kind, w: WIDE[kind] });
    const nearLine = ([[ax, az], [bx, bz]], px, pz) => Math.abs((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / (Math.hypot(bx - ax, bz - az) || 1);
    /** Cut p into blocks of about w × d along a. Each cut is a street. rim is the side that faces the country. */
    function blocks(p, a, w, d, kind, out, rim = null, deep = 0) {
      const e = extent(p, a);
      const eu = e.u1 - e.u0;
      const ev = e.v1 - e.v0;
      if (area(p) < 320 || p.length < 3) return;
      const cu = eu / w;
      const cv = ev / d;
      if (deep > 9 || Math.max(cu, cv) < 1.42) {
        out.push(p);
        return;
      }
      const along = cu >= cv;
      const [nx, nz] = along ? [e.c, e.s] : [-e.s, e.c];
      const parts = Math.max(2, Math.round(along ? cu : cv));
      const t = (Math.floor(parts / 2) + (r() - 0.5) * 0.16) / parts;
      const m = along ? lerp(e.u0, e.u1, t) : lerp(e.v0, e.v1, t);
      // Where the new street meets the sides.
      const ends = [];
      for (let i = 0; i < p.length; i++) {
        const A = p[i];
        const B = p[(i + 1) % p.length];
        const da = nx * A[0] + nz * A[1] - m;
        const db = nx * B[0] + nz * B[1] - m;
        if (da >= 0 !== db >= 0) ends.push([lerp(A[0], B[0], da / (da - db)), lerp(A[1], B[1], da / (da - db))]);
      }
      if (ends.length === 2) {
        // A little further, to the middle of the road it joins.
        const [[ax, az], [bx, bz]] = ends;
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const more = (px, pz) => (rim && nearLine(rim, px, pz) < 2 ? -2 : 7) / l;
        const k0 = more(ax, az);
        const k1 = more(bx, bz);
        street(ax - (bx - ax) * k0, az - (bz - az) * k0, bx + (bx - ax) * k1, bz + (bz - az) * k1, kind);
      }
      const half = WIDE[kind] / 2;
      blocks(cut(p, nx, nz, m + half), a, w, d, kind, out, rim, deep + 1);
      blocks(cut(p, -nx, -nz, -(m - half)), a, w, d, kind, out, rim, deep + 1);
    }

    // ---- the plan: avenues first
    const spokes = [];
    const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (const g of gates) if (spokes.every((s) => gap(s, g) > 0.42)) spokes.push(((g % TAU) + TAU) % TAU);
    if (!spokes.length) spokes.push(r() * TAU);
    spokes.sort((a, b) => a - b);
    for (let guard = 0; guard < 24; guard++) {
      let wide = 0;
      let i = 0;
      for (let k = 0; k < spokes.length; k++) {
        const g = spokes.length === 1 ? TAU : (((spokes[(k + 1) % spokes.length] - spokes[k]) % TAU) + TAU) % TAU;
        if (g > wide) [wide, i] = [g, k];
      }
      if (spokes.length >= T.avenues && wide < 1.5) break;
      const into = wide > 2.6 ? 1 / 3 : 0.5;
      spokes.push((spokes[i] + wide * (into + (r() - 0.5) * 0.12)) % TAU);
      spokes.sort((a, b) => a - b);
    }
    const S = spokes.length;
    // A mission may want its city where there is little room: never less than this.
    const outer = spokes.map((a) => Math.max(edge(a), T.reach * 0.14));
    // The town ends in straight lines from spoke to spoke. Pull the spokes in until those lines keep to the good ground.
    const chord = (i, a) => {
      const j = (i + 1) % S;
      const w = (((spokes[j] - spokes[i]) % TAU) + TAU) % TAU || TAU;
      const t = (((a - spokes[i]) % TAU) + TAU) % TAU;
      return (outer[i] * outer[j] * Math.sin(w)) / (outer[i] * Math.sin(t) + outer[j] * Math.sin(w - t));
    };
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < S; i++) {
        const j = (i + 1) % S;
        const w = (((spokes[j] - spokes[i]) % TAU) + TAU) % TAU;
        let m = 1;
        for (let t = 0.1; t < 0.95; t += 0.1) m = Math.min(m, reachAt(shape.R, spokes[i] + w * t) / chord(i, spokes[i] + w * t));
        if (m >= 1) continue;
        m = Math.max(m, 0.8);
        outer[i] *= m;
        outer[j] *= m;
      }
    }
    city.reach = Math.max(...outer);
    const least = Math.min(...outer);
    const mean = outer.reduce((a, b) => a + b, 0) / S;
    const core = T.core ? Math.min(T.core * mean, least * 0.8) : 0;
    const main = spokes[0];
    const ringAt = (share) => spokes.map((_, i) => (share === 1 ? outer[i] : clamp(lerp(mean, outer[i], 0.6) * share * (1 + (r() - 0.5) * 0.3), core + 30, Math.max(core + 30, outer[i] - 40))));
    const spot = (i, d) => [x + Math.cos(spokes[i % S]) * d, z + Math.sin(spokes[i % S]) * d];
    // The road round the core is no circle either, as long as it bends one way only.
    let start = spokes.map(() => core * (1 + (r() - 0.5) * 0.34));
    const bends = (i) => {
      const [p, q, o] = [spot(i + S - 1, start[(i + S - 1) % S]), spot(i, start[i]), spot(i + 1, start[(i + 1) % S])];
      return (q[0] - p[0]) * (o[1] - q[1]) - (q[1] - p[1]) * (o[0] - q[0]) > 0;
    };
    if (!spokes.every((_, i) => bends(i))) start = spokes.map(() => core);
    city.outline = outer.map((d, i) => spot(i, d));
    /** Whether a point is in the town, or within pad metres of its edge. */
    city.holds = (px, pz, pad = 0) => {
      const d = Math.hypot(px - x, pz - z);
      if (d > city.reach + pad) return false;
      const a = Math.atan2(pz - z, px - x);
      const i = spokes.findIndex((sa, k) => ((((a - sa) % TAU) + TAU) % TAU) < ((((spokes[(k + 1) % S] - sa) % TAU) + TAU) % TAU));
      return d < chord(i < 0 ? 0 : i, a) + pad;
    };
    spokes.forEach((a, i) => city.gates.push({ a, x: spot(i, outer[i])[0], z: spot(i, outer[i])[1] }));

    if (tier === 'hamlet') hamlet();
    else town();

    function town() {
      // ---- the core: a grid of its own round a square
      const ring0 = spokes.map((_, i) => spot(i, start[i]));
      const inner = inset(ring0, WIDE.ring / 2);
      const a = main;
      const H = Math.min(T.plaza, core * 0.36);
      const D = { use: 'core', poly: ring0, a, blocks: [] };
      city.districts.push(D);
      const e = extent([[x, z]], a);
      const g = WIDE.street / 2;
      const n = [e.c, e.s];
      const m = [-e.s, e.c];
      const cu = x * n[0] + z * n[1];
      const cv = x * m[0] + z * m[1];
      const keep = (p, [nx, nz], c, side, by) => cut(p, nx * side, nz * side, c * side + by);
      const pieces = [];
      for (const side of [-1, 1]) {
        blocks(keep(inner, n, cu, side, H + 2 * g), a, tier === 'town' ? 50 : 62, tier === 'town' ? 42 : 54, 'street', pieces);
        let p = keep(inner, n, cu, 1, -H);
        p = keep(p, n, cu, -1, -H);
        blocks(keep(p, m, cv, side, H + 2 * g), a, tier === 'town' ? 50 : 62, tier === 'town' ? 42 : 54, 'street', pieces);
        // The four streets round the square run on to the ring.
        const line = (dir, off, across, c0, c1) => {
          const o = [dir[0] * (c0 + side * (H + g)) + across[0] * c1, dir[1] * (c0 + side * (H + g)) + across[1] * c1];
          const [q0, q1] = [-1, 1].map((s) => {
            let t = 0;
            while (t < off && depth(inner, o[0] + across[0] * s * (t + 4), o[1] + across[1] * s * (t + 4)) > -WIDE.ring / 2) t += 4;
            return [o[0] + across[0] * s * t, o[1] + across[1] * s * t];
          });
          street(q0[0], q0[1], q1[0], q1[1], 'street');
        };
        line(n, 999, m, cu, cv);
        line(m, H + g, n, cv, cu);
      }
      const square = [at({ x, z, a }, -H, -H), at({ x, z, a }, H, -H), at({ x, z, a }, H, H), at({ x, z, a }, -H, H)];
      D.blocks.push({ poly: square, use: 'square' });
      paint('square', { q: { x, z, hw: H, hd: H, a } });
      hero(H);
      for (const p of pieces) {
        const b = { poly: p, use: r() < 0.05 ? 'pocket' : 'office' };
        D.blocks.push(b);
        if (b.use === 'pocket') pocket(b);
        else if (tier === 'town') flatsBlock(b, a);
        else officeBlock(b, a);
      }
      for (let i = 0; i < S; i++) street(...ring0[i], ...ring0[(i + 1) % S], 'ring');

      // ---- the districts round it
      const bands = T.mid ? [ringAt(T.mid), ringAt(1)] : [ringAt(1)];
      let from = start;
      const slots = [];
      bands.forEach((to, band) => {
        const last = band === bands.length - 1;
        for (let i = 0; i < S; i++) {
          const j = (i + 1) % S;
          const poly = [spot(i, from[i]), spot(i, to[i]), spot(j, to[j]), spot(j, from[j])];
          if (!last) street(...spot(i, to[i]), ...spot(j, to[j]), 'ring');
          if (Math.min(to[i] - from[i], to[j] - from[j]) < 34) {
            // Too thin to build on: a strip of green between two roads.
            const strip = inset(poly, (k) => (k === 1 && last ? 0 : WIDE.avenue / 2));
            if (strip.length > 2 && area(strip) > 500) pocket({ poly: strip });
            continue;
          }
          slots.push({ band, last, i, j, poly, full: poly });
        }
        from = to;
      });
      spokes.forEach((_, i) => street(...spot(i, start[i]), ...spot(i, outer[i]), 'avenue'));
      if (tier === 'metro' && bands.length > 1) skyway(bands[0]);

      // Who gets what: a park near the middle, works on the outside, the rest to live in.
      const inside = slots.filter((s) => !s.last);
      const outside = slots.filter((s) => s.last);
      const big = (list) => list.filter((s) => area(s.poly) > 9000);
      const give = (list, use) => {
        const free = big(list).filter((s) => !s.use);
        if (free.length > 2) pick(free).use = use;
      };
      if (tier === 'town') give(outside, 'park');
      else {
        give(inside, 'park');
        give(outside, 'works');
        if (tier === 'metro') {
          give(outside, 'works');
          give(outside, 'park');
        }
      }
      for (const s of slots) {
        s.use ||= s.last ? 'homes' : 'flats';
        // The last ring has no road round it: gardens end in the fields.
        const p = inset(s.poly, (k) => (k === 1 ? (s.last ? 0 : WIDE.ring / 2) : k === 3 ? WIDE.ring / 2 : WIDE.avenue / 2));
        const d = { use: s.use, poly: p, blocks: [], a: p.length > 2 ? longest(p) : 0, edge: s.last };
        if (p.length < 3) continue;
        city.districts.push(d);
        if (s.use === 'park') {
          park(d);
          continue;
        }
        const out = [];
        const rim = s.last ? [s.poly[1], s.poly[2]] : null;
        if (s.use === 'homes') blocks(p, d.a, 118, 62, 'lane', out, rim);
        else if (s.use === 'works') blocks(p, d.a, 104, 78, 'street', out, rim);
        else blocks(p, d.a, 74, 62, 'street', out, rim);
        for (const q of out) {
          const b = { poly: q, use: s.use };
          d.blocks.push(b);
          if (s.use === 'homes') {
            // Some shops and flats among the houses, nearest the avenue.
            if (r() < 0.1) flatsBlock((b.use = 'flats', b), d.a);
            else if (r() < 0.06) sports(b, d.a);
            else homesBlock(b, d.a);
          } else if (s.use === 'works') worksBlock(b, d.a);
          else if (r() < 0.06) pocket((b.use = 'pocket', b));
          else flatsBlock(b, d.a);
        }
      }
      // Trees along the avenues, outside the core.
      spokes.forEach((sa, i) => {
        for (let d = start[i] + 26; d < outer[i] - 10; d += low ? 44 : 25) {
          for (const s of [-1, 1]) tree(x + Math.cos(sa) * d - Math.sin(sa) * 8.4 * s, z + Math.sin(sa) * d + Math.cos(sa) * 8.4 * s, between(0.24, 0.32));
        }
      });
      // A belt of trees where the gardens meet the fields, so that the town does not stop at a ruled line.
      for (let i = 0; i < S; i++) {
        const [ax, az] = spot(i, outer[i]);
        const [bx, bz] = spot(i + 1, outer[(i + 1) % S]);
        const l = Math.hypot(bx - ax, bz - az);
        for (let d = 24; d < l - 24; d += between(9, low ? 40 : 24)) {
          const m = 1 + between(-6, 34) / city.reach;
          tree(x + (lerp(ax, bx, d / l) - x) * m, z + (lerp(az, bz, d / l) - z) * m, between(0.36, 0.8));
        }
      }
      harbour();
    }
    function sports(b, a) {
      b.use = 'sports';
      paint('green', { poly: b.poly });
      const q = fit(b.poly, a, 5);
      if (q) paint('pitch', { q: { ...q, hw: Math.min(q.hw, 34), hd: Math.min(q.hd, 22) } });
    }
    /** What stands on the square. game.js builds the landmark itself. */
    function hero(H) {
      const kinds = tier === 'town' ? ['dome', 'saucer', 'spire'] : ['spire', 'collector', 'saucer', 'dome'];
      const kind = pick(kinds);
      const y = level({ x, z, hw: H * 0.6, hd: H * 0.6, a: main });
      landmark(kind, y, tier === 'metro' ? 1 : tier === 'city' ? 0.78 : 0.46, main + r() * TAU);
      for (let i = 0; i < 12; i++) {
        const t = (i / 12) * TAU + 0.26;
        const m = Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
        tree(...at({ x, z, a: main }, (Math.cos(t) / m) * H * 0.88, (Math.sin(t) / m) * H * 0.88), between(0.26, 0.36));
      }
    }
    function landmark(kind, y, k, turn) {
      const L = LANDMARKS[kind];
      const base = { x, z, hw: L.r * k * 1.25, hd: L.r * k * 1.25, a: main };
      put('rounds', base, y.lo - 3, y.hi + 1.2, style.walls[1]);
      city.features.push({ kind, x, z, y: y.hi + 1, k, r: L.r * k, h: L.h * k, turn });
      const body = L.r * k * (kind === 'dome' ? 0.85 : kind === 'saucer' ? 0.7 : 0.6);
      solid({ x, z, hw: body, hd: body, a: main }, y.lo - 3, y.hi + L.h * k, 'a landmark');
      city.top = Math.max(city.top, L.h * k);
    }
    /** A raised road over the second ring of a metropolis. */
    function skyway(ring) {
      const pts = ring.map((d, i) => spot(i, d));
      let hi = -Infinity;
      let lo = Infinity;
      for (let i = 0; i < S; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % S];
        for (let t = 0; t < 1; t += 0.2) {
          const h = land(lerp(ax, bx, t), lerp(az, bz, t));
          hi = Math.max(hi, h);
          lo = Math.min(lo, h);
        }
      }
      if (hi - lo > 34) return; // too hilly for a level deck
      const y = hi + 13;
      for (let i = 0; i < S; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % S];
        const l = Math.hypot(bx - ax, bz - az);
        const a = Math.atan2(bz - az, bx - ax);
        const deck = { x: (ax + bx) / 2, z: (az + bz) / 2, hw: l / 2 + 2.5, hd: 6.5, a };
        put('boxes', deck, y, y + 1.8, style.runway);
        solid(deck, y - 1, y + 3, 'the raised road');
        for (const s of [-1, 1]) {
          const [px, pz] = at(deck, 0, s * 6.5);
          put('boxes', { ...deck, x: px, z: pz, hd: 0.5 }, y, y + 3, style.walls[0]);
          city.glows.push({ x: px, z: pz, hw: deck.hw, hd: 0.28, a, y0: y + 3, y1: y + 3.4, color: style.glow, night: true });
        }
        const n = Math.max(1, Math.round(l / 46));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const px = lerp(ax, bx, t);
          const pz = lerp(az, bz, t);
          const pier = { x: px, z: pz, hw: 1.6, hd: 3.6, a };
          put('boxes', pier, land(px, pz) - 3, y, style.walls[2]);
          solid(pier, land(px, pz) - 3, y, 'the raised road');
        }
      }
      city.skyway = { y };
    }
    /** Piers, cranes and a ship, if there is deep water just off the town. */
    function harbour() {
      if (tier === 'town' && r() < 0.35) return;
      let best = null;
      for (let k = 0; k < DIRS; k++) {
        if (shape.why[k] !== 'water') continue;
        const a = (k / DIRS) * TAU;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const d0 = edge(a);
        let shore = null;
        for (let d = d0; d < d0 + 170; d += 10) {
          if (land(x + c * d, z + s * d) < 1) {
            shore = d;
            break;
          }
        }
        if (shore === null) continue;
        const deep = land(x + c * (shore + 110), z + s * (shore + 110));
        if (deep < -5 && (!best || shore < best.shore)) best = { a, shore, d0 };
      }
      if (!best) return;
      const n = tier === 'metro' ? 3 : tier === 'city' ? 2 : 1;
      const length = tier === 'town' ? 80 : 130;
      // A road from the town to a yard behind the piers.
      const by = (d, v) => [x + Math.cos(best.a) * d - Math.sin(best.a) * v, z + Math.sin(best.a) * d + Math.cos(best.a) * v];
      let rim = best.d0;
      while (rim > 0 && !city.holds(...by(rim, 0))) rim -= 4;
      const [qx, qz] = by(best.shore - 26, 0);
      const quay = { x: qx, z: qz, hw: 15, hd: tier === 'town' ? 16 : n * 37, a: best.a };
      if (best.shore - 40 > rim) street(...by(rim + 2, 0), ...by(best.shore - 40, 0), 'street');
      if (corners(quay).every(([cx, cz]) => land(cx, cz) > 0.5) && !city.buildings.some((o) => clash(quay, o))) {
        paint('yard', { q: quay });
        paint('lorries', { q: { ...quay, x: by(best.shore - 34, 0)[0], z: by(best.shore - 34, 0)[1], hw: 4, hd: quay.hd * 0.9, a: best.a } });
      }
      city.extent = Math.max(...corners(quay).map(([cx, cz]) => Math.max(Math.abs(cx - x), Math.abs(cz - z))));
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 74;
        const c = Math.cos(best.a);
        const s = Math.sin(best.a);
        const mid = best.shore + length / 2 - 34;
        const q = { x: x + c * mid - s * off, z: z + s * mid + c * off, hw: length / 2, hd: tier === 'town' ? 5 : 9, a: best.a };
        const [ex, ez] = at(q, q.hw, 0);
        if (land(ex, ez) > -4) continue;
        const [ix, iz] = at(q, -q.hw, 0);
        const deck = Math.max(4, Math.min(12, land(ix, iz) + 1));
        put('boxes', q, -14, deck, style.deck);
        solid(q, -14, deck, 'a pier');
        city.piers = (city.piers || 0) + 1;
        if (tier !== 'town') {
          for (const u of [0.1, 0.62]) crane({ ...part(q, u, 0, 0, 0), a: q.a }, deck, i % 2 ? 1 : -1);
          for (let u = -0.5; u < 0.9; u += 0.22) if (r() < 0.7) put('boxes', { ...part(q, u, -0.5, 0, 0), hw: 6, hd: 1.7, a: q.a }, deck, deck + 2.7 * (1 + Math.floor(r() * 2)), pick([style.accent, style.accent2, 0x4d6a8a]), SKIN.works);
        }
        if (r() < 0.75) ship(part(q, 0.35, 0, 0, 0), q.a, (i % 2 ? 1 : -1) * (q.hd + (tier === 'town' ? 6 : 11)));
      }
    }
    function crane(p, y, side) {
      const color = r() < 0.5 ? style.accent : style.accent2;
      for (const u of [-5, 5]) for (const v of [-5, 5]) put('boxes', { ...spotOn(p, u, v), hw: 0.7, hd: 0.7, a: p.a }, y, y + 24, color);
      put('boxes', { x: p.x, z: p.z, hw: 6, hd: 6, a: p.a }, y + 24, y + 27, color);
      put('boxes', { ...spotOn(p, 0, side * 12), hw: 1.2, hd: 24, a: p.a }, y + 27, y + 29, color);
      put('boxes', { x: p.x, z: p.z, hw: 0.8, hd: 0.8, a: p.a }, y + 29, y + 41, color);
      solid({ x: p.x, z: p.z, hw: 6, hd: 9, a: p.a }, y, y + 36, 'a harbour crane');
    }
    /** The point (u, v) of p, in metres, as { x, z }. */
    function spotOn(p, u, v) {
      const [px, pz] = at(p, u, v);
      return { x: px, z: pz };
    }
    function ship(p, a, off) {
      const big = tier !== 'town';
      const q = { ...spotOn({ x: p.x, z: p.z, a }, 0, off), hw: big ? 42 : 13, hd: big ? 7 : 3.4, a };
      if (corners(q).some(([cx, cz]) => land(cx, cz) > -2.5)) return;
      put('boxes', q, -3, big ? 7 : 2.4, pick([0x5a3030, 0x2f4a5e, style.frame]));
      put('boxes', part(q, -0.72, 0, 0.16, 0.8), big ? 7 : 2.4, big ? 19 : 6, style.walls[0], SKIN.ribbon);
      if (big) for (let u = -0.4; u < 0.85; u += 0.3) put('boxes', part(q, u, 0, 0.13, 0.84), 7, 7 + 2.7 * (1 + Math.floor(r() * 3)), pick([style.accent, style.accent2, 0x4d6a8a, 0x8a4038]), SKIN.works);
      solid(q, -3, big ? 18 : 5, 'a ship');
    }

    /** A handful of houses along the roads that meet there, round a green. The fields go on between them. */
    function hamlet() {
      city.districts.push({ use: 'village', poly: spokes.map((_, i) => spot(i, outer[i])), a: main, blocks: [] });
      const H = T.plaza;
      paint('commons', { x, z, r: H + 5 });
      const y = level({ x, z, hw: 7, hd: 7, a: main });
      landmark(pick(['dome', 'saucer', 'dish']), y, 0.3, main);
      for (let i = 0; i < 6; i++) tree(x + Math.cos(i * 1.05) * H * 0.95, z + Math.sin(i * 1.05) * H * 0.95, between(0.3, 0.42));
      const placed = [];
      const crowded = (q) => placed.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 21) || Math.hypot(q.x - x, q.z - z) < H + 13;
      const byRoad = (q, own) => spokes.some((a, i) => {
        if (i === own) return false;
        const along = (q.x - x) * Math.cos(a) + (q.z - z) * Math.sin(a);
        return along > 0 && along < outer[i] + 14 && Math.abs(-(q.x - x) * Math.sin(a) + (q.z - z) * Math.cos(a)) < 17;
      });
      spokes.forEach((a, i) => {
        street(x, z, ...spot(i, outer[i]), 'street');
        for (let d = H + 20; d < outer[i] - 8; d += between(22, 30)) {
          for (const s of [-1, 1]) {
            if (r() < 0.22) continue;
            const o = { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, a };
            const barn = d > outer[i] * 0.62 && r() < 0.24;
            const [px, pz] = at(o, 0, s * (barn ? 24 : 18));
            const q = { x: px, z: pz, hw: barn ? 11 : between(5, 7), hd: barn ? 6.5 : between(4, 5.2), a: a + (r() < 0.3 && !barn ? Math.PI / 2 : 0) };
            if (crowded(q) || byRoad(q, i) || corners(q).some(([cx, cz]) => land(cx, cz) < 5 || !city.holds(cx, cz, 10))) continue;
            placed.push(q);
            const [gx, gz] = at(o, 0, s * 21);
            paint('garden', { q: { x: gx, z: gz, hw: 10.5, hd: 14, a }, tone: r(), row: s });
            if (barn) hallOf(q, 6, 'barn', pick(roofs.cols), SKIN.works);
            else house(q, r() < 0.6 ? between(3.4, 4.2) : between(5.8, 6.8));
            const [tx, tz] = at(o, between(-8, 8), s * 32);
            if (r() < 0.7) tree(tx, tz, between(0.35, 0.6));
          }
        }
      });
    }
    return city;
  }

  // ---------------------------------------------------------------- the ground, painted from above
  const hex = (c, k = 1) => {
    const f = (v) => Math.round(clamp(v * k, 0, 255));
    return `rgb(${f((c >> 16) & 255)},${f((c >> 8) & 255)},${f(c & 255)})`;
  };
  /**
   * Paint a town. makeCanvas(size) gives an empty canvas. Where nothing is painted the land shows through. `span` metres
   * of ground, with the town in the middle, fill the picture: x to the right, z downwards.
   */
  function paintCity(city, makeCanvas, size = TIERS[city.tier].pixels) {
    const { style, x, z } = city;
    const r = rng(city.seed + 77);
    const span = (Math.max(city.reach, city.extent || 0) + 24) * 2;
    const k = size / span;
    const canvas = makeCanvas(size);
    const g = canvas.getContext('2d');
    const world = (c) => c.setTransform(k, 0, 0, k, -(x - span / 2) * k, -(z - span / 2) * k);
    world(g);
    const path = (c, p) => {
      c.beginPath();
      p.forEach(([px, pz], i) => (i ? c.lineTo(px, pz) : c.moveTo(px, pz)));
      c.closePath();
    };
    const fill = (p, color) => {
      if (p.length < 3) return;
      path(g, p);
      g.fillStyle = color;
      g.fill();
    };
    const line = (ax, az, bx, bz, w, color, dash) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.setLineDash(dash || []);
      g.beginPath();
      g.moveTo(ax, az);
      g.lineTo(bx, bz);
      g.stroke();
    };
    // Gardens in the desert are mostly sand.
    const green = city.biome === 'desert' ? 0x9c8c5c : style.lawn;
    const lawn = (t = 0.5) => hex(green, 0.9 + t * 0.22);
    const paving = hex(style.deck, 0.74);
    const kerb = hex(style.deck, 0.9);
    const asphalt = '#4c4c49';

    // Districts and blocks: what the ground between the streets is made of.
    const GROUND = { core: paving, flats: hex(style.deck, 0.66), homes: lawn(0.4), works: hex(style.deck, 0.54), park: lawn(0.6) };
    for (const d of city.districts) {
      if (d.use === 'village') continue;
      fill(d.poly, GROUND[d.use]);
      for (const b of d.blocks) {
        if (b.use === 'homes') fill(b.poly, lawn(r()));
        else if (b.use === 'office' || b.use === 'flats' || b.use === 'square') {
          fill(b.poly, kerb);
          fill(inset(b.poly, 2.2), b.use === 'flats' ? hex(style.deck, 0.68 + r() * 0.08) : paving);
        }
      }
    }
    // Streets, the small ones first, so that avenues run through.
    g.lineCap = 'butt';
    const rank = ['lane', 'street', 'ring', 'avenue'];
    const byRank = [...city.streets].sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
    for (const s of byRank) if (s.kind === 'ring' || s.kind === 'avenue') line(s.ax, s.az, s.bx, s.bz, s.w, kerb);
    g.lineCap = 'round';
    for (const s of byRank) line(s.ax, s.az, s.bx, s.bz, s.w - (s.kind === 'lane' ? 1.6 : 3.6), asphalt);
    g.lineCap = 'butt';
    for (const s of byRank) {
      if (s.kind === 'avenue' || s.kind === 'ring') line(s.ax, s.az, s.bx, s.bz, 1, '#a39a68', [9, 8]);
      else if (s.kind === 'street') line(s.ax, s.az, s.bx, s.bz, 0.9, '#8d8f90', [5, 9]);
    }
    g.setLineDash([]);
    // Cars, as dots along both sides of the middle.
    const paints = ['#d9dadb', '#2c2f35', '#a33b30', '#3c5f8d', '#c7a44a', '#7b8087'];
    for (const s of byRank) {
      const l = Math.hypot(s.bx - s.ax, s.bz - s.az);
      const q = { x: s.ax, z: s.az, a: Math.atan2(s.bz - s.az, s.bx - s.ax) };
      const every = s.kind === 'avenue' || s.kind === 'ring' ? 26 : s.kind === 'street' ? 40 : 75;
      for (let d = 10 + r() * every; d < l - 8; d += every * (0.5 + r())) {
        const [cx, cz] = at(q, d, (r() < 0.5 ? 1 : -1) * s.w * 0.17);
        fill(corners({ x: cx, z: cz, hw: 2.3, hd: 1.1, a: q.a }), paints[Math.floor(r() * paints.length)]);
      }
    }
    // Everything else that lies flat.
    const rect = (q, color) => fill(corners(q), color);
    const stripes = (q, step, color, w) => {
      for (let u = -q.hw + step; u < q.hw; u += step) line(...at(q, u, -q.hd), ...at(q, u, q.hd), w, color);
    };
    for (const m of city.marks) {
      if (m.kind === 'lawn') rect(m.q, lawn(0.7));
      else if (m.kind === 'yard round') fill(m.poly, m.green ? lawn(0.75) : hex(style.deck, 0.58));
      else if (m.kind === 'green') {
        fill(m.poly, lawn(0.55));
        fill(inset(m.poly, 5), lawn(0.8));
      } else if (m.kind === 'garden') {
        rect(m.q, hex(green, 0.74)); // the hedge
        rect({ ...m.q, hw: m.q.hw - 1, hd: m.q.hd - 1 }, hex(green, 0.92 + m.tone * 0.3));
        const [px, pz] = at(m.q, m.q.hw * 0.55, (m.row || 1) * m.q.hd * 0.6);
        rect({ x: px, z: pz, hw: 1.5, hd: m.q.hd * 0.42, a: m.q.a }, kerb);
      } else if (m.kind === 'pool') {
        rect({ ...m.q, hw: m.q.hw + 1.2, hd: m.q.hd + 1.2 }, kerb);
        rect(m.q, hex(style.pool, 1.25));
      } else if (m.kind === 'yard') {
        rect(m.q, hex(style.deck, 0.6));
        stripes(m.q, 16, hex(style.deck, 0.5), 0.8);
      } else if (m.kind === 'lorries' || m.kind === 'cars') {
        const q = m.q;
        const long = m.kind === 'lorries' ? 5.2 : 2.3;
        rect(q, '#5a5b5c');
        for (let u = -q.hw + 3; u < q.hw - 2; u += m.kind === 'lorries' ? 5 : 3.6) {
          for (const v of m.kind === 'lorries' ? [0] : [-0.84, 0.84]) {
            line(...at(q, u - 1.6, v * q.hd - long), ...at(q, u - 1.6, v * q.hd + long), 0.4, '#a9abac');
            if (r() < 0.6) rect({ ...Object.fromEntries(at(q, u, v * q.hd).map((c, i) => [i ? 'z' : 'x', c])), hw: 1, hd: long * 0.85, a: q.a }, paints[Math.floor(r() * paints.length)]);
          }
        }
      } else if (m.kind === 'pitch') {
        const q = m.q;
        rect({ ...q, hw: q.hw + 3, hd: q.hd + 3 }, hex(0xa85a3c));
        rect(q, '#4f8a3e');
        for (let i = 0; i < 8; i += 2) rect({ ...Object.fromEntries(at(q, (-1 + (i + 0.5) / 4) * q.hw, 0).map((c, j) => [j ? 'z' : 'x', c])), hw: q.hw / 8, hd: q.hd, a: q.a }, '#5b9a48');
        g.strokeStyle = '#e8ece4';
        g.lineWidth = 0.9;
        path(g, corners({ ...q, hw: q.hw * 0.93, hd: q.hd * 0.9 }));
        g.stroke();
        line(...at(q, 0, -q.hd * 0.9), ...at(q, 0, q.hd * 0.9), 0.9, '#e8ece4');
        g.beginPath();
        g.arc(q.x, q.z, Math.min(q.hw, q.hd) * 0.26, 0, TAU);
        g.stroke();
      } else if (m.kind === 'pond') {
        for (const [f, c] of [[1.12, hex(style.deck, 0.8)], [1, hex(style.pool, 0.85)], [0.7, hex(style.pool, 0.72)]]) {
          g.beginPath();
          g.ellipse(m.x, m.z, m.rx * f, m.rz * f, m.a, 0, TAU);
          g.fillStyle = c;
          g.fill();
        }
      } else if (m.kind === 'paths') {
        for (const [px, pz] of m.poly) line(lerp(m.x, px, 0.32), lerp(m.z, pz, 0.32), px, pz, 2.6, hex(style.deck, 0.86));
        path(g, inset(m.poly, 12));
        g.strokeStyle = hex(style.deck, 0.86);
        g.lineWidth = 2.6;
        g.stroke();
      } else if (m.kind === 'square') {
        const q = m.q;
        rect(q, kerb);
        for (let i = 1; i < 5; i++) rect({ ...q, hw: q.hw * (1 - i * 0.18), hd: q.hd * (1 - i * 0.18) }, i % 2 ? paving : hex(style.deck, 0.84));
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const [px, pz] = at(q, u * q.hw * 0.72, v * q.hd * 0.72);
          rect({ x: px, z: pz, hw: q.hw * 0.17, hd: q.hd * 0.17, a: q.a }, lawn(0.8));
        }
      } else if (m.kind === 'commons') {
        for (const [f, c] of [[1, asphalt], [0.74, lawn(0.8)]]) {
          g.beginPath();
          g.arc(m.x, m.z, m.r * f, 0, TAU);
          g.fillStyle = c;
          g.fill();
        }
      }
    }
    // Wear: a little darker here, a little lighter there.
    g.globalCompositeOperation = 'source-atop';
    const n = Math.round((size * size) / 420);
    for (let i = 0; i < n; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
      const w = (1 + Math.floor(r() * 4)) / k;
      g.fillRect(x + (r() - 0.5) * span, z + (r() - 0.5) * span, w, w);
    }
    // Shadows, all as one, so that two on top of each other are no darker.
    const dark = makeCanvas(size);
    const s = dark.getContext('2d');
    world(s);
    s.fillStyle = '#000';
    const up = Math.max(0.22, city.sun.y);
    const shade = (q, h) => {
      const l = Math.min(h / up, 190);
      const p = corners(q);
      const flat = Math.hypot(city.sun.x, city.sun.z) || 1;
      const reach = (Math.sqrt(Math.max(0, 1 - up * up)) * l) / flat;
      path(s, hull([...p, ...p.map(([px, pz]) => [px - city.sun.x * reach, pz - city.sun.z * reach])]));
      s.fill();
    };
    for (const b of city.solids) shade(b, b.y1 - city.ground(b.x, b.z));
    for (const t of city.trees) {
      s.beginPath();
      s.ellipse(t.x - city.sun.x * 9 * t.k, t.z - city.sun.z * 9 * t.k, 9 * t.k, 8 * t.k, 0, 0, TAU);
      s.fill();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 0.42;
    g.drawImage(dark, 0, 0);
    g.globalAlpha = 1;
    // A ragged edge: gardens run out into the fields.
    g.globalCompositeOperation = 'destination-out';
    world(g);
    g.fillStyle = '#000';
    for (const d of city.districts) {
      if (!d.edge) continue;
      for (let i = 0; i < d.poly.length; i++) {
        const A = d.poly[i];
        const B = d.poly[(i + 1) % d.poly.length];
        // Only the sides that face the country.
        const far = ([px, pz]) => Math.hypot(px - x, pz - z);
        const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        const [nx, nz] = inward(A, B);
        if (-(nx * (mid[0] - x) + nz * (mid[1] - z)) / far(mid) < 0.55) continue;
        const l = Math.hypot(B[0] - A[0], B[1] - A[1]);
        for (let t = 0; t < l; t += 2.2) {
          const deep = r() * r() * 13;
          const px = lerp(A[0], B[0], t / l);
          const pz = lerp(A[1], B[1], t / l);
          g.fillRect(px + (nx * deep) / 2 - 1.6 - Math.abs(nx * deep) / 2, pz + (nz * deep) / 2 - 1.6 - Math.abs(nz * deep) / 2, 3.2 + Math.abs(nx * deep), 3.2 + Math.abs(nz * deep));
        }
      }
    }
    g.globalCompositeOperation = 'source-over';

    // What glows after dark: lamps along the streets.
    const lampSize = size / 2;
    const lamps = makeCanvas(lampSize);
    const lit = lamps.getContext('2d');
    lit.fillStyle = '#000';
    lit.fillRect(0, 0, lampSize, lampSize);
    const lk = lampSize / span;
    lit.setTransform(lk, 0, 0, lk, -(x - span / 2) * lk, -(z - span / 2) * lk);
    const warm = [(style.glow >> 16) & 255, (style.glow >> 8) & 255, style.glow & 255].map((v) => Math.round(lerp(v, [255, 206, 138][0], 0.35)));
    for (const st of byRank) {
      const l = Math.hypot(st.bx - st.ax, st.bz - st.az);
      const every = st.kind === 'avenue' || st.kind === 'ring' ? 21 : st.kind === 'street' ? 30 : 40;
      lit.strokeStyle = `rgba(255,190,110,${st.kind === 'avenue' || st.kind === 'ring' ? 0.2 : 0.1})`;
      lit.lineWidth = st.w;
      lit.beginPath();
      lit.moveTo(st.ax, st.az);
      lit.lineTo(st.bx, st.bz);
      lit.stroke();
      for (let d = every / 2; d < l; d += every) {
        const px = lerp(st.ax, st.bx, d / l);
        const pz = lerp(st.az, st.bz, d / l);
        lit.fillStyle = 'rgba(255,180,95,0.3)';
        lit.fillRect(px - 4.5, pz - 4.5, 9, 9);
        lit.fillStyle = r() < 0.12 ? `rgb(${warm})` : '#ffd9a0';
        lit.fillRect(px - 1.5, pz - 1.5, 3, 3);
      }
    }
    return { ground: canvas, lamps, span };
  }

  Object.assign(Contrail, { findSites, survey, makeCity, paintCity, reachAt, TIERS, SKIN, LANDMARKS, shapes: { area, centre, cut, inset, depth, corners, holds, fit, hull, at, extent, longest } });
})();
