// Blackseam world: turns a level into faces to draw and works out, once, how the lamps, the slag and the moon light every
// one of them (a "light map"). Plain JS with no DOM and no 3D library: render.js uploads the result.
//
//   const W = BS.buildWorld(sim)
//   W.faces       every face: { p: corner, u, v: edges, n: normal, tex, uv: [u0, v0, u1, v1], g: group } in map space (z up)
//   W.light       the light map, 5 x 5 samples a face: rgb from the lamps, a from the slag (kept apart because it pulses)
//   W.lightAt     the light at any point, for monsters, pickups and the gun in your hands
//
// Group 0 is the part of the level that never moves; W.groups lists the doors, lifts, pools, stamps and plates, which the
// renderer slides about. W.panels and W.belts say which faces are the buttons and the belts, so their pictures can change.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const TILE = 5;
  const PER_ROW = 160;
  // where the moon stands, and its colour
  const MOON = (() => {
    const d = [0.24, -0.3, 0.92];
    const l = Math.hypot(...d);
    return { d: d.map((v) => v / l), col: [0.5, 0.68, 1.1] };
  })();
  // nine fixed directions, spread evenly, for judging how boxed-in a spot is
  const FEELERS = Array.from({ length: 9 }, (_, k) => {
    const z = 1 - (2 * (k + 0.5)) / 9;
    const a = k * 2.39996;
    const q = Math.sqrt(1 - z * z);
    return [q * Math.cos(a), q * Math.sin(a), z];
  });

  /** baked: the light map from an earlier visit to the same level, which saves working it out again. */
  BS.buildWorld = function buildWorld(sim, baked) {
    const L = sim.L;
    const { w, h, solid, flo, cei, slab, sLo, sHi, hazard } = L;
    const cast = sim.cast;
    // floors that move are left out of the fixed part: it shows the shaft under a lift and the bed under a pool
    const moving = [...L.lifts.flatMap((q) => q.cells.map((i) => [i, q.lo])), ...L.pools.flatMap((q) => q.cells.map((i) => [i, L.bed[i]]))];
    const kept = moving.map(([i]) => [i, flo[i], hazard[i]]);
    for (const [i, z] of moving) {
      flo[i] = z;
      if (L.poolAt[i]) hazard[i] = 0;
    }
    const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;

    // ================================================================ lights
    const lamps = L.lamps.filter((q) => q.k > 0);
    const pools = []; // glowing points along the slag and the sludge
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!hazard[i] || solid[i]) continue;
        // every other cell is plenty, but never skip a pool of one
        const alone = !(hazard[i - 1] || hazard[i + 1] || hazard[i - w] || hazard[i + w]);
        if (alone || ((x & 1) === 0 && (y & 1) === 0)) pools.push({ x: x + 0.5, y: y + 0.5, z: flo[i] + 0.3, slag: hazard[i] === 1 });
      }
    }
    // the light that is everywhere, from the zone's darkness, blurred so that no seam shows where two zones meet
    const amb = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let n = 0;
        for (let b = -1; b <= 1; b++) {
          for (let a = -1; a <= 1; a++) {
            if (!inside(x + a, y + b)) continue;
            const i = (y + b) * w + x + a;
            if (solid[i] === 1) continue;
            sum += 0.045 + 0.13 * (1 - L.dark[i] / 31) ** 2;
            n++;
          }
        }
        amb[y * w + x] = n ? sum / n : 0.03;
      }
    }
    // lamps and pools within reach of each 4 x 4 patch of the map, so a light query only looks at a handful
    const BW = Math.ceil(w / 4);
    const near = Array.from({ length: BW * Math.ceil(h / 4) }, (_, b) => {
      const x0 = (b % BW) * 4;
      const y0 = ((b / BW) | 0) * 4;
      const far = (q, r) => Math.hypot(q.x - clamp(q.x, x0, x0 + 4), q.y - clamp(q.y, y0, y0 + 4)) < r;
      return { lamps: lamps.filter((q) => far(q, q.r)), pools: pools.filter((q) => far(q, 5.5)) };
    });
    const nearAt = (x, y) => near[clamp((y / 4) | 0, 0, Math.ceil(h / 4) - 1) * BW + clamp((x / 4) | 0, 0, BW - 1)];
    const hasSky = L.sky;
    const clear = (x, y, z, q, d) => cast(x, y, z, (q.x - x) / d, (q.y - y) / d, (q.z - z) / d, d) >= d - 0.05;
    const inSky = (cell) => cell >= 0 && L.ceil[cell] === 11;

    /**
     * Light arriving at (x, y, z) on a surface facing (nx, ny, nz); a normal of zero asks for the light on a small round
     * thing. out is [r, g, b, slag]. ao: also darken corners.
     */
    function lightAt(x, y, z, nx, ny, nz, out, ao) {
      const point = nx === 0 && ny === 0 && nz === 0;
      const set = nearAt(x, y);
      const cell = clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const q of set.lamps) {
        const dx = q.x - x;
        const dy = q.y - y;
        const dz = q.z - z;
        const d = Math.hypot(dx, dy, dz) || 1e-3;
        if (d > q.r) continue;
        const face = point ? 0.6 : ((dx * nx + dy * ny + dz * nz) / d) * 0.85 + 0.15;
        if (face <= 0 || !clear(x, y, z, q, d)) continue;
        const f = 1 - d / q.r;
        // a flickering lamp is mostly drawn live, so only part of it is baked
        const k = ((q.k * (q.flick ? 0.35 : 1)) * face * f * f) / (0.35 + d * 0.35);
        r += q.col[0] * k;
        g += q.col[1] * k;
        b += q.col[2] * k;
      }
      for (const q of set.pools) {
        const dx = q.x - x;
        const dy = q.y - y;
        const dz = q.z - z;
        const d = Math.hypot(dx, dy, dz) || 1e-3;
        if (d > 5.5) continue;
        const face = point ? 0.6 : ((dx * nx + dy * ny + dz * nz) / d) * 0.8 + 0.2;
        if (face <= 0 || !clear(x, y, z, q, d)) continue;
        const f = 1 - d / 5.5;
        const k = (0.42 * face * f * f) / (0.4 + d * 0.4);
        if (q.slag) a += k;
        else {
          r += k * 0.18;
          g += k * 0.55;
          b += k * 0.1;
        }
      }
      if (hasSky) {
        const [mx, my, mz] = MOON.d;
        const face = point ? 0.6 : mx * nx + my * ny + mz * nz;
        if (face > 0.02) {
          cast(x, y, z, mx, my, mz, 40);
          if (sim.ray.side === 3 && inSky(sim.ray.cell)) {
            r += MOON.col[0] * face;
            g += MOON.col[1] * face;
            b += MOON.col[2] * face;
          }
        }
      }
      let open = 1;
      if (ao && !point) {
        let sum = 0;
        for (const q of FEELERS) {
          let vx = q[0] + nx * 1.05;
          let vy = q[1] + ny * 1.05;
          let vz = q[2] + nz * 1.05;
          const l = Math.hypot(vx, vy, vz) || 1;
          vx /= l;
          vy /= l;
          vz /= l;
          sum += Math.min(1, cast(x, y, z, vx, vy, vz, 0.9) / 0.9);
        }
        open = 0.25 + 0.75 * (sum / FEELERS.length);
      }
      const m = amb[cell];
      const sky = inSky(cell);
      out[0] = (r + m * (sky ? 0.75 : 1)) * open;
      out[1] = (g + m * (sky ? 0.95 : 1.02)) * open;
      out[2] = (b + m * (sky ? 1.7 : 1.25)) * open;
      out[3] = a * open;
      return out;
    }

    // ================================================================ faces
    const faces = [];
    const switches = []; // { cell, face } so the exit switch can light up when pressed
    const FLOOR_EDGE = { 4: 'w3', 5: 'w9' };
    const flatTex = (id) => (id === 6 ? 'slag' : id === 7 ? 'sludge' : `f${id}`);
    const openings = (i) => (solid[i] === 1 ? [] : slab[i] ? [[flo[i], sLo[i]], [sHi[i], cei[i]]] : [[flo[i], cei[i]]]);
    const flatFace = (x, y, z, up, tex, g = 0) => faces.push({ p: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, up], tex, uv: [0, 0, 1, 1], g });
    /** An upright piece of wall on the (ox, oy) side of cell (x, y), from height lo to hi, facing into the cell. */
    function wallFace(x, y, ox, oy, lo, hi, tex, from, g = 0, inset = 0) {
      const p = ox === 1 ? [x + 1 - inset, y, lo] : ox === -1 ? [x + inset, y + 1, lo] : oy === 1 ? [x + 1, y + 1 - inset, lo] : [x, y + inset, lo];
      const u = ox === 1 ? [0, 1, 0] : ox === -1 ? [0, -1, 0] : oy === 1 ? [-1, 0, 0] : [1, 0, 0];
      return faces.push({ p, u, v: [0, 0, hi - lo], n: [-ox, -oy, 0], tex, uv: [0, 1 - (lo - from), 1, 1 - (hi - from)], g });
    }
    const floorOf = {}; // floors that are part of a machine
    const beltAt = {};
    for (const q of L.vents) for (const i of q.cells) floorOf[i] = 'vent';
    for (const q of L.belts) {
      for (const i of q.cells) {
        floorOf[i] = 'belt';
        beltAt[i] = q;
      }
    }
    const liftCell = new Uint8Array(w * h);
    for (const lf of L.lifts) for (const i of lf.cells) liftCell[i] = 1;
    /** What a piece of wall at height z is made of. i: the cell it faces, ni: the cell it belongs to. */
    function wallTex(i, ni, z) {
      const high = z >= L.upZ[i] - 1e-3;
      if (solid[i] === 2) return L.doors[L.doorAt[i] - 1].secret ? `w${L.doors[L.doorAt[i] - 1].tex}` : 'w4';
      if (ni < 0) return 'w1';
      if (solid[ni] === 1) return `w${high ? L.upT[i] : L.plain[ni] || L.wall[ni] > 9 ? L.base[i] || 1 : L.wall[ni]}`;
      if (solid[ni] === 0) {
        if (z < flo[ni]) return `w${L.side[ni] || 1}`;
        if (slab[ni] && z >= sLo[ni] - 1e-3 && z < sHi[ni]) return FLOOR_EDGE[slab[ni]] || 'w5';
      }
      return `w${high ? L.upT[i] : L.base[i] || 1}`;
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (solid[i] === 1) continue;
        if (!liftCell[i]) flatFace(x, y, flo[i], 1, floorOf[i] || flatTex(L.floor[i]));
        if (L.ceil[i] !== 11) flatFace(x, y, cei[i], -1, flatTex(L.ceil[i]));
        if (slab[i]) {
          flatFace(x, y, sHi[i], 1, flatTex(slab[i]));
          flatFace(x, y, sLo[i], -1, 'f9');
        }
        const mine = openings(i);
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = inside(x + ox, y + oy) ? (y + oy) * w + x + ox : -1;
          const other = ni < 0 ? [] : openings(ni);
          const special = ni >= 0 && solid[ni] === 1 && L.wall[ni] >= 14 && L.wall[ni] < 20 ? L.wall[ni] : 0; // a lamp panel or the switch
          for (const s of mine) {
            // what is left of this opening once the neighbour's openings are taken away is wall
            let bits = [[s[0], s[1]]];
            for (const o of other) bits = bits.flatMap(([a, b]) => [[a, Math.min(b, o[0])], [Math.max(a, o[1]), b]]).filter(([a, b]) => b - a > 1e-4);
            for (const [a, b] of bits) {
              let lo = a;
              while (lo < b - 1e-4) {
                let from = Math.floor(lo + 1e-4);
                let hi = Math.min(b, from + 1);
                let tex;
                if (special && s === mine[0] && lo < s[0] + 1 - 1e-4) {
                  from = s[0];
                  hi = Math.min(b, s[0] + 1);
                  tex = `w${special}`;
                } else {
                  if (L.upT[i] && lo < L.upZ[i] - 1e-4) hi = Math.min(hi, L.upZ[i]);
                  tex = wallTex(i, ni, lo + 1e-3);
                }
                const k = wallFace(x, y, ox, oy, lo, hi, tex, from) - 1;
                if (tex === 'w14') switches.push({ cell: ni, face: k });
                lo = hi;
              }
            }
          }
        }
      }
    }
    // belts run along the way they carry, so their picture is turned to match
    const belts = [];
    faces.forEach((f, k) => {
      if (f.tex !== 'belt') return;
      const q = beltAt[f.p[1] * w + f.p[0]];
      if (q.dy) f.uv = [0, 0, 1, 1, true];
      belts.push({ belt: q, face: k });
    });
    /** An upright box standing off a wall: a front, and a rim round it. */
    const panels = [];
    const SIZE = { button: 0.52, dial: 0.62, lever: 0.6, target: 0.74, sign: 0.56, note: 0.52, plunger: 0.62 };
    for (const q of L.panels) {
      const x = q.front % w;
      const y = (q.front / w) | 0;
      const ox = q.x - x;
      const oy = q.y - y;
      const s = q.size || SIZE[q.kind];
      const deep = q.kind === 'note' ? 0.02 : q.kind === 'target' ? 0.1 : 0.06;
      const u = ox ? [0, ox, 0] : [-oy, 0, 0]; // left to right, for someone looking at it
      const m = [x + 0.5 + ox * 0.5, y + 0.5 + oy * 0.5, q.z + (q.kind === 'target' || q.kind === 'sign' ? 0.5 : 0.52)];
      const at = (a, b, d) => [m[0] + (u[0] * a * s) / 2 - ox * d, m[1] + (u[1] * a * s) / 2 - oy * d, m[2] + (b * s) / 2];
      const along = u.map((v) => v * s);
      const out = [ox * deep, oy * deep, 0];
      panels.push({ panel: q, face: faces.length });
      faces.push({ p: at(-1, -1, deep), u: along, v: [0, 0, s], n: [-ox, -oy, 0], tex: `button00`, uv: [0, 1, 1, 0], g: 0 });
      const rim = q.kind === 'sign' || q.kind === 'note' ? 'w3' : 'w4';
      faces.push({ p: at(-1, 1, deep), u: along, v: out, n: [0, 0, 1], tex: rim, uv: [0.1, 0.1, 0.1 + s, 0.1 + deep], g: 0 }, { p: at(-1, -1, deep), u: along, v: out, n: [0, 0, -1], tex: rim, uv: [0.1, 0.1, 0.1 + s, 0.1 + deep], g: 0 });
      for (const e of [-1, 1]) faces.push({ p: at(e, -1, deep), u: out, v: [0, 0, s], n: [u[0] * e, u[1] * e, 0], tex: rim, uv: [0.1, 0.1 + s, 0.1 + deep, 0.1], g: 0 });
    }
    // doors and lifts and the rest, each its own group
    const groups = [];
    for (const d of L.doors) {
      const g = groups.length + 1;
      const f = flo[d.cell];
      groups.push({ kind: 'door', door: d, x: d.x + 0.5, y: d.y + 0.5, z: f + 0.5 });
      const dirs = d.axis === 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
      for (const [ox, oy] of dirs) {
        if (d.secret) {
          // a secret door is a whole block, drawn a hair inside the wall it pretends to be
          const from = Math.floor(f + 1e-4);
          const room = (d.y + oy) * w + d.x + ox;
          for (let lo = f; lo < f + 1 - 1e-4; ) {
            const turn = L.upT[room] && lo < L.upZ[room] - 1e-4 ? L.upZ[room] : 99; // where the wall beside it changes
            const hi = Math.min(f + 1, Math.floor(lo + 1e-4) + 1, turn);
            const tex = !d.plain ? d.tex : turn === 99 && L.upT[room] ? L.upT[room] : L.base[room] || 1;
            wallFace(d.x + ox, d.y + oy, -ox, -oy, lo, hi, `${d.kind === 'crack' ? 'crack' : 'w'}${tex}`, Math.max(from, Math.floor(lo + 1e-4)), g, -0.012);
            lo = hi;
          }
        } else {
          const p = d.axis === 0 ? [d.x, d.y + 0.5 + oy * 0.06, f] : [d.x + 0.5 + ox * 0.06, d.y, f];
          faces.push({ p, u: d.axis === 0 ? [1, 0, 0] : [0, 1, 0], v: [0, 0, 1], n: [ox, oy, 0], tex: d.kind === 'gate' ? 'gate' : `w${d.tex}`, uv: [0, 1, 1, 0], g });
        }
      }
      if (!d.secret) {
        const p = d.axis === 0 ? [d.x, d.y + 0.44, f + 0.002] : [d.x + 0.44, d.y, f + 0.002];
        faces.push({ p, u: d.axis === 0 ? [1, 0, 0] : [0.12, 0, 0], v: d.axis === 0 ? [0, 0.12, 0] : [0, 1, 0], n: [0, 0, -1], tex: 'w4', uv: [0, 0, d.axis === 0 ? 1 : 0.12, d.axis === 0 ? 0.12 : 1], g });
      }
    }
    for (const lf of L.lifts) {
      const g = groups.length + 1;
      groups.push({ kind: 'lift', lift: lf, x: (lf.x0 + lf.x1 + 1) / 2, y: (lf.y0 + lf.y1 + 1) / 2, z: lf.lo });
      for (const i of lf.cells) {
        const x = i % w;
        const y = (i / w) | 0;
        flatFace(x, y, lf.lo, 1, 'f5', g);
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (x + ox >= lf.x0 && x + ox <= lf.x1 && y + oy >= lf.y0 && y + oy <= lf.y1) continue;
          const depth = lf.hi - lf.lo;
          for (let lo = 0; lo < depth - 1e-4; lo++) wallFace(x + ox, y + oy, -ox, -oy, lf.lo - depth + lo, lf.lo - depth + Math.min(depth, lo + 1), 'w9', lf.lo - depth + lo, g, -0.012);
        }
      }
    }
    const rectGroup = (kind, q, z) => groups.push({ kind, [kind]: q, x: (q.x0 + q.x1 + 1) / 2, y: (q.y0 + q.y1 + 1) / 2, z });
    for (const q of L.pools) {
      rectGroup('pool', q, q.hi);
      for (const i of q.cells) flatFace(i % w, (i / w) | 0, q.hi, 1, q.kind, groups.length);
    }
    for (const q of L.crushers) {
      // a block as tall as its drop, waiting in the roof
      rectGroup('crusher', q, q.top);
      const g = groups.length;
      const deep = q.top - q.bottom;
      for (const i of q.cells) {
        const x = i % w;
        const y = (i / w) | 0;
        flatFace(x, y, q.top - 0.012, -1, 'press', g);
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (x + ox >= q.x0 && x + ox <= q.x1 && y + oy >= q.y0 && y + oy <= q.y1) continue;
          for (let lo = 0; lo < deep - 1e-4; lo++) wallFace(x + ox, y + oy, -ox, -oy, q.top - 0.012 + lo, q.top - 0.012 + Math.min(deep, lo + 1), lo ? 'w4' : 'w9', q.top - 0.012 + lo, g, -0.012);
        }
      }
    }
    for (const q of L.plates) {
      const [x, y] = q.at;
      const z = flo[q.cell] + 0.05;
      groups.push({ kind: 'plate', plate: q, x: x + 0.5, y: y + 0.5, z });
      const g = groups.length;
      faces.push({ p: [x + 0.06, y + 0.06, z], u: [0.88, 0, 0], v: [0, 0.88, 0], n: [0, 0, 1], tex: 'pad0', uv: [0, 0, 1, 1], g });
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) wallFace(x + ox, y + oy, -ox, -oy, z - 0.06, z, 'w4', z - 0.06, g, 0.06);
    }

    // ================================================================ the light map: a small tile of light for every face
    const LW = PER_ROW * TILE;
    const LH = Math.ceil(faces.length / PER_ROW) * TILE;
    const light = baked || new Float32Array(LW * LH * 4);
    const out = [0, 0, 0, 0];
    faces.forEach((f, k) => {
      const tx = (k % PER_ROW) * TILE;
      const ty = Math.floor(k / PER_ROW) * TILE;
      f.lm = [(tx + 0.5) / LW, (ty + 0.5) / LH, (tx + TILE - 0.5) / LW, (ty + TILE - 0.5) / LH];
      if (baked) return;
      const kind = f.g && groups[f.g - 1].kind;
      for (let j = 0; j < TILE; j++) {
        for (let q = 0; q < TILE; q++) {
          // sample right at the edges, so that two faces side by side agree about the light where they meet
          const a = clamp(q / (TILE - 1), 0.012, 0.988);
          const b = clamp(j / (TILE - 1), 0.012, 0.988);
          const x = f.p[0] + f.u[0] * a + f.v[0] * b + f.n[0] * 0.014;
          const y = f.p[1] + f.u[1] * a + f.v[1] * b + f.n[1] * 0.014;
          let z = f.p[2] + f.u[2] * a + f.v[2] * b + f.n[2] * 0.014;
          // light these where they are seen: a lift's sides when it is up, a stamp's when it is down
          if (kind === 'lift' && (f.n[2] === 0 || groups[f.g - 1].lift.on)) z += groups[f.g - 1].lift.hi - groups[f.g - 1].lift.lo;
          else if (kind === 'crusher') z -= (groups[f.g - 1].crusher.top - groups[f.g - 1].crusher.bottom) * (f.n[2] ? 0.5 : 1);
          lightAt(x, y, z, f.n[0], f.n[1], f.n[2], out, true);
          const o = ((ty + j) * LW + tx + q) * 4;
          light[o] = out[0];
          light[o + 1] = out[1];
          light[o + 2] = out[2];
          light[o + 3] = out[3];
        }
      }
    });

    // ================================================================ patches of slag and of sky, for haze and moonbeams
    function patches(test) {
      const seen = new Uint8Array(w * h);
      const list = [];
      for (let s = 0; s < w * h; s++) {
        if (seen[s] || solid[s] || !test(s)) continue;
        const cells = [s];
        seen[s] = 1;
        for (let k = 0; k < cells.length; k++) {
          const c = cells[k];
          for (const n of [c - 1, c + 1, c - w, c + w]) {
            if (n < 0 || n >= w * h || seen[n] || solid[n] || !test(n)) continue;
            seen[n] = 1;
            cells.push(n);
          }
        }
        const xs = cells.map((c) => c % w);
        const ys = cells.map((c) => (c / w) | 0);
        list.push({ cells, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1, z: flo[s], c: cei[s] });
      }
      return list;
    }
    const pits = patches((i) => hazard[i] > 0);
    const skies = patches((i) => L.ceil[i] === 11);
    for (const [i, z, hz] of kept) {
      flo[i] = z;
      hazard[i] = hz;
    }
    return { faces, groups, switches, panels, belts, light, LW, LH, lightAt, lamps, pools: pits, skies };
  };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
