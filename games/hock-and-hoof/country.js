// Hock and Hoof: the country a trail runs through, as it is seen. Ground, trees, water, logs, fences, and the things there
// are to spot. Only draws: trail.js has the shape of it all.
//
//   const country = HockAndHoof.Country(THREE, paint, trail);
//   view.outside(country);
//   country.about(trail.sights);     // what is about today
//   country.flee(sight, from)        // it runs, away from this place
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

  H.Country = function (THREE, paint, trail) {
    const group = new THREE.Group();
    const land = window.HorseLand(THREE, { seed: 31 });
    const { rnd, span } = land;
    const S = H.Shapes(land);
    const P = H.PAINT;
    const { heap, box, tube, ball, SHADE } = S;
    const { ground, path, grid, trees, along } = trail;
    const make = (part, h, to = group, cull = true) => {
      const m = S.make(part, h, to);
      if (cull) {
        m.geometry.computeBoundingSphere();
        m.frustumCulled = true;
      }
      return m;
    };
    /** Set a mesh that was made on flat ground down on this one. */
    const drape = (m, taller = 1) => {
      const at = m.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) * taller + ground(at.getX(i), at.getZ(i)));
      m.geometry.computeBoundingSphere();
      m.frustumCulled = true;
      return m;
    };

    // ================================================================ the ground
    {
      const { x0, z0, nx, nz, CELL, Y, EDGE, beyond } = grid;
      const y = (i, j) => Y[clamp(i, 0, nx) * (nz + 1) + clamp(j, 0, nz)];
      // the shade of each tree, as rounds on the ground that the sun has pushed aside
      const rounds = trees.map((t) => {
        const up = (t.tall ? 2.9 : 2.4) * t.s;
        return [t.x + SHADE[0] * up, t.z + SHADE[1] * up, (t.tall ? 0.85 : 1.3) * t.s];
      });
      const [ux, uz] = [SHADE[0] / Math.hypot(...SHADE), SHADE[1] / Math.hypot(...SHADE)];
      const lit = (x, z) => {
        let out = 9;
        for (const [a, b, r] of rounds) {
          const [dx, dz] = [x - a, z - b];
          if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
          const [p, q] = [dx * ux + dz * uz, -dx * uz + dz * ux];
          out = Math.min(out, Math.hypot(p / 1.5, q) / r);
        }
        return clamp(0.5 + (out - 1) * 1.6);
      };
      const worn = (x, z) => {
        let best = 1e9;
        for (let i = 0; i < along.length; i++) {
          const d = (along[i].x - x) ** 2 + (along[i].z - z) ** 2;
          if (d < best) best = d;
        }
        // a beach is sand all over, with a ragged edge where the grass of the dunes begins
        const sand = clamp((trail.DUNES + 9 + 5 * Math.sin(x * 0.21) - trail.shore(x, z)) / 9);
        if (best > 80 || sand > 0.4) return sand * 2;
        // finer, near it
        best = 1e9;
        for (const p of along) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 100) for (let s = p.s - 3; s <= p.s + 3; s += 0.5) {
          const q = path.at((s + path.length) % path.length);
          best = Math.min(best, (q.x - x) ** 2 + (q.z - z) ** 2);
        }
        return Math.max(sand * 2, clamp(1 - Math.sqrt(best) / 4.2));
      };
      const SIZE = 24;
      for (let a = 0; a < nx; a += SIZE) for (let b = 0; b < nz; b += SIZE) {
        const h = heap();
        const [n, m] = [Math.min(SIZE, nx - a), Math.min(SIZE, nz - b)];
        for (let i = a; i <= a + n; i++) for (let j = b; j <= b + m; j++) {
          const [x, z] = [x0 + i * CELL, z0 + j * CELL];
          h.pos.push(x, y(i, j), z);
          const [gx, gz] = [(y(i - 1, j) - y(i + 1, j)) / (2 * CELL), (y(i, j - 1) - y(i, j + 1)) / (2 * CELL)];
          const l = Math.hypot(gx, 1, gz);
          h.nor.push(gx / l, 1 / l, gz / l);
          h.form.push(lit(x, z), worn(x, z));
          if (i < a + n && j < b + m) {
            const o = (i - a) * (m + 1) + (j - b);
            // cut the same way as trail.js cuts it
            h.idx.push(o, o + m + 2, o + m + 1, o, o + 1, o + m + 2);
          }
        }
        make('field', h);
      }
      // and on to the hills
      const far = heap();
      const [x1, z1] = [x0 + nx * CELL, z0 + nz * CELL];
      const R = 520;
      const flat = (a, b, c, d, up = EDGE, to = EDGE, worn = 0) => S.quad(far, [[a, up, b], [a, to, d], [c, to, d], [c, up, b]], [0, 1, 0], [1, worn]);
      flat(x0 - R, z0 - R, x1 + R, z0);
      if (!trail.sea) {
        flat(x0 - R, z1, x1 + R, z1 + R);
        flat(x0 - R, z0, x0, z1);
        flat(x1, z0, x1 + R, z1);
      } else for (const [a, c] of [[x0 - R, x0], [x1, x1 + R]]) {
        // the coast goes on to both sides
        const sand = trail.sea.z - 20;
        flat(a, z0, c, sand);
        for (let z = sand; z < z1; z += 4) flat(a, z, c, z + 4, beyond(z), beyond(z + 4), 2);
      }
      make('field', far, group, false);
      const hills = new THREE.Group();
      hills.position.set((x0 + x1) / 2, EDGE, (z0 + z1) / 2);
      hills.scale.set(2.9, 2.7, 2.9);
      group.add(hills);
      land.hills(hills);
      // and none of them stand in the sea: they come down to the coast as headlands
      if (trail.sea) for (const { geometry } of hills.children) {
        const at = geometry.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const k = clamp(0.5 - at.getZ(i) / 34);
          at.setY(i, at.getY(i) * k - (1 - k) * 8);
        }
      }
    }

    const lobe = new THREE.IcosahedronGeometry(1, 1).attributes.position;
    /** A lump of leaves, one of several round a middle: [x, y, z, size]. */
    const clump = (h, cx, cy, cz, q, mid, k) => {
      const o = h.pos.length / 3;
      for (let i = 0; i < lobe.count; i++) {
        const [u, v, w] = [lobe.getX(i), lobe.getY(i), lobe.getZ(i)];
        const r = q * (1 + 0.16 * Math.sin(u * 5 + k) * Math.sin(v * 6 + cx) + 0.1 * Math.sin(w * 9 + u * 7 + k));
        h.pos.push(cx + u * r, cy + v * r * 0.88, cz + w * r);
        h.nor.push(u * 0.6 + (cx - mid[0]) / mid[3] * 0.5, v * 0.6 + (cy - mid[1]) / mid[3] * 0.4, w * 0.6 + (cz - mid[2]) / mid[3] * 0.5);
        h.form.push(0.55 + 0.25 * v + clamp((cy - mid[1]) / mid[3], -1, 1) * 0.2, 0.5);
        h.idx.push(o + i);
      }
    };
    // ================================================================ trees, in clumps that can be left out when behind
    {
      const cells = new Map();
      const cell = (x, z) => {
        const k = `${Math.floor(x / 34)},${Math.floor(z / 34)}`;
        if (!cells.has(k)) cells.set(k, { leaf: heap(), trunk: heap() });
        return cells.get(k);
      };
      for (const t of trees) {
        const { leaf, trunk } = cell(t.x, t.z);
        const y = ground(t.x, t.z);
        const n = t.tall ? 9 : 11;
        const mid = [t.x, y + t.s * (t.tall ? 3 : 2.45), t.z, t.s];
        for (let b = 0; b < n; b++) {
          const up = 1 - (2 * (b + 0.5)) / n;
          const a = b * 2.4 + t.x;
          const ring = Math.sqrt(1 - up * up) * span(0.7, 1.05) * (t.tall ? 0.5 : 1.1);
          clump(leaf, t.x + Math.cos(a) * ring * t.s, mid[1] + up * t.s * (t.tall ? 1.95 : 1), t.z + Math.sin(a) * ring * t.s, t.s * span(0.55, 0.8) * (t.tall ? 0.85 : 1), mid, b);
        }
        tube(trunk, [t.x, y - 0.2, t.z], [t.x, y + t.s * 2.1, t.z], 0.11 * t.s, [[0.8, 0.5]], 6);
      }
      // bushes along the edges of the woods and here and there by the path
      for (let i = 0; i < 90; i++) {
        const near = trees[Math.floor(rnd() * trees.length)];
        const [a, d] = [rnd() * 6.28, span(1.5, 5)];
        const [x, z] = [near.x + Math.cos(a) * d, near.z + Math.sin(a) * d];
        if (along.some((p) => Math.hypot(p.x - x, p.z - z) < 4.6) || trail.wet(x, z) < 3.5 || trail.shore(x, z) < 34 || trail.places.some((q) => Math.hypot(q.x - x, q.z - z) < 3.5)) continue;
        const y = ground(x, z);
        const { leaf } = cell(x, z);
        const s = span(0.45, 0.95);
        for (let b = 0; b < 3; b++) clump(leaf, x + span(-0.6, 0.6) * s, y + s * span(0.35, 0.7), z + span(-0.6, 0.6) * s, s * span(0.55, 0.85), [x, y + s * 0.4, z, s], b + i);
      }
      for (const { leaf, trunk } of cells.values()) {
        make('leaf', leaf);
        if (trunk.idx.length) make('trunk', trunk);
      }
    }

    // ================================================================ grass and flowers beside the path, reeds by the water
    for (let from = 0; from < path.length; from += 42) {
      const dry = (s) => trail.shore(path.at(s).x, path.at(s).z) > trail.DUNES - 4;
      if (!dry(from) && !dry(from + 42)) continue;
      const some = land.grass(330, () => {
        for (let tries = 0; ; tries++) {
          const p = path.at(from + rnd() * 42);
          const side = (1.7 + 9 * rnd() ** 1.8) * (rnd() < 0.5 ? -1 : 1);
          const [x, z] = [p.x - Math.sin(p.h) * side, p.z - Math.cos(p.h) * side];
          if ((trail.wet(x, z) > 2.7 && trail.shore(x, z) > trail.DUNES) || tries > 60) return [x, z];
        }
      }, group);
      some.forEach((m) => drape(m));
    }
    if (trail.sea) {
      // long grass on the dunes, thickest along their tops
      const { x0, nx, CELL } = grid;
      for (let a = 0; a < 4; a++) {
        const wide = (nx * CELL) / 4;
        land.grass(330, () => {
          for (;;) {
            const [x, z] = [x0 + (a + rnd()) * wide, trail.sea.z - trail.DUNES - 4 - 30 * rnd()];
            if (rnd() < 0.25 + ground(x, z) * 0.22 && along.every((p) => Math.hypot(p.x - x, p.z - z) > 3)) return [x, z];
          }
        }, group).forEach((m) => drape(m, 3.4));
      }
    }
    {
      const banks = [];
      for (let i = 0; i < trail.stream.length; i++) banks.push([...trail.stream[i], 2.5]);
      if (trail.pond) for (let a = 0; a < 6.28; a += 0.22) banks.push([trail.pond[0] + Math.cos(a) * trail.pond[2], trail.pond[1] + Math.sin(a) * trail.pond[2], 0.6]);
      const spots = [];
      for (let i = 0; banks.length && i < 1500 && spots.length < 420; i++) {
        const [x, z, r] = banks[Math.floor(rnd() * banks.length)];
        const [a, b] = [x + span(-1, 1) * (r + 0.6), z + span(-1, 1) * (r + 0.6)];
        const d = trail.wet(a, b);
        if (d > 1.7 && d < 3.4 && trail.shore(a, b) > trail.DUNES && along.every((p) => Math.hypot(p.x - a, p.z - b) > 4)) spots.push([a, b]);
      }
      if (spots.length) land.grass(spots.length, (i) => spots[i], group).forEach((m) => drape(m, 4.2));
    }

    // ================================================================ water
    {
      const h = heap();
      const line = trail.stream;
      line.forEach(([x, z], i) => {
        const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        for (const s of [-3.1, 0, 3.1]) {
          h.pos.push(x + nx * s, 0, z + nz * s);
          h.nor.push(0, 1, 0);
          h.form.push(1, 0);
        }
        if (i < line.length - 1) for (let j = 0; j < 2; j++) {
          const o = i * 3 + j;
          h.idx.push(o, o + 1, o + 3, o + 1, o + 4, o + 3);
        }
      });
      if (trail.pond) {
        const [x, z, r] = trail.pond;
        S.flat(h, Array.from({ length: 28 }, (_, i) => [x + Math.cos((i / 28) * 6.283) * (r + 0.7), z + Math.sin((i / 28) * 6.283) * (r + 0.7)]), 0.001, [1, 0]);
      }
      if (h.idx.length) make('water', h);
    }
    let sea = null;
    if (trail.sea) {
      sea = new THREE.Group();
      group.add(sea);
      const { x0, z0, nx, nz, CELL } = grid;
      const [a, b, c, d] = [x0 - 520, trail.sea.z - 14, x0 + nx * CELL + 520, z0 + nz * CELL + 520];
      const h = heap();
      S.quad(h, [[a, 0, b], [a, 0, d], [c, 0, d], [c, 0, b]], [0, 1, 0], [1, 0]);
      make('water', h, sea, false);
      // white edges to the waves: one where the water ends, and two on their way in, broken here and there
      const foam = heap();
      const strip = (out, wide, gaps, k) => {
        for (let x = x0 + 26; x < x0 + nx * CELL - 26; x += 1.5) {
          const w = (u) => wide * clamp(0.55 + 0.6 * Math.sin(u * 0.19 + k) + 0.4 * Math.sin(u * 0.53 + k * 2) - gaps, 0, 1);
          const [p, q] = [w(x), w(x + 1.5)];
          if (p + q < 0.02) continue;
          const z = (u) => trail.sea.z + trail.sea.bay * Math.sin(u / 34) + out + 0.5 * Math.sin(u * 0.37 + k) + 0.25 * Math.sin(u * 0.9 + k);
          S.quad(foam, [[x, 0.012, z(x) - p / 2], [x, 0.012, z(x) + p / 2], [x + 1.5, 0.012, z(x + 1.5) + q / 2], [x + 1.5, 0.012, z(x + 1.5) - q / 2]], [0, 1, 0], [1, 0]);
        }
      };
      strip(0.4, 0.5, -0.3, 0);
      strip(5, 0.42, 0.15, 2.1);
      strip(10.5, 0.36, 0.35, 4.4);
      strip(18, 0.4, 0.45, 1.2);
      make('guide', foam, sea); // white, and without lines round it
    }

    // ================================================================ logs, the gate and its fences
    const shade = heap();
    /** Shade on the ground, following it: a strip from a to b, this wide. */
    const dark = (a, b, wide, to = shade) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(len / 0.5));
      const [nx, nz] = len > 0.01 ? [(-(b[1] - a[1]) / len) * wide, ((b[0] - a[0]) / len) * wide] : [wide, 0];
      const o = to.pos.length / 3;
      const across = wide > 0.45 ? [-1, -0.5, 0, 0.5, 1] : [-1, 1]; // a wide one has to follow the ground across as well
      const m = across.length;
      for (let i = 0; i <= n; i++) for (const s of across) {
        const t = i / n;
        const thin = Math.sqrt(Math.max(0.02, 1 - (2 * t - 1) ** 4));
        const [x, z] = [a[0] + (b[0] - a[0]) * t + nx * s * thin, a[1] + (b[1] - a[1]) * t + nz * s * thin];
        to.pos.push(x, ground(x, z) + (m > 2 ? 0.045 : 0.03), z);
        to.nor.push(0, 1, 0);
        to.form.push(0, trail.shore(x, z) < trail.DUNES + 3 ? 2 : 0); // shade on sand, or on grass
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) {
        const k = o + i * m + j;
        to.idx.push(k, k + 1, k + m, k + 1, k + m + 1, k + m);
      }
    };
    const wood = heap();
    const walls = {
      /** A wall of loose stones, with an upright row along the top. */
      wall(l, y, end, half) {
        const rows = Math.max(2, Math.round((l.h - 0.13) / 0.13));
        const high = (l.h - 0.13) / rows;
        for (let r = 0; r < rows; r++) for (let at = -half - 0.5 + (r % 2) * 0.17; at < half + 0.5; at += 0.34) {
          const [x, z] = end(at + span(-0.03, 0.03));
          ball(wood, [x, y + high * (r + 0.5), z], [0.2 - r * 0.012, high * 0.62, 0.2], [rnd() < 0.3 ? P.slate : P.stone, 0.9], span(-0.12, 0.12), 7);
        }
        for (let at = -half - 0.4; at < half + 0.4; at += 0.2) {
          const [x, z] = end(at);
          ball(wood, [x, y + l.h - 0.07, z], [0.15, 0.085, 0.09], [rnd() < 0.3 ? P.slate : P.stone, 1], span(-0.25, 0.25), 7);
        }
      },
      /** Straw bales end to end, and a second row if it has to be higher. */
      bales(l, y, end, half) {
        const rows = l.h > 0.5 ? 2 : 1;
        const high = l.h / rows;
        for (let r = 0; r < rows; r++) for (let i = 0; i < 4 - r; i++) {
          const long = (half * 2) / 4;
          const m = end(-half + long * (i + 0.5 + r * 0.5), span(-0.03, 0.03));
          box(wood, [m[0], y + high * (r + 0.5) - 0.01, m[1]], [0.5 - r * 0.06, high - 0.02, long - 0.05], [P.straw, 1 - r * 0.02], l.turn + span(-0.04, 0.04));
          for (const s of [-0.28, 0.28]) {
            const t = end(-half + long * (i + 0.5 + r * 0.5) + s * long);
            box(wood, [t[0], y + high * (r + 0.5) - 0.01, t[1]], [0.52 - r * 0.06, high, 0.025], [P.brick, 0.9], l.turn);
          }
        }
      },
    };
    walls.drift = null; // driftwood is logs, only paler
    for (const l of trail.logs) {
      // one trunk across the path, or two with one laid on top, so that its top is at the right height
      const y = ground(l.x, l.z);
      const end = (side, on = 0) => [l.x - Math.sin(l.turn) * side + Math.cos(l.turn) * on, l.z - Math.cos(l.turn) * side - Math.sin(l.turn) * on];
      const half = H.HALF_FENCE + 0.25;
      const bark = l.look === 'drift' ? P.stone : P.dark;
      const lay = (r, up, on, skew, long) => {
        const [a, b] = [end(-long, on - skew), end(long, on + skew)];
        tube(wood, [a[0], y + up, a[1]], [b[0], y + up, b[1]], r, [[bark, 1], [bark, 0.9], [bark, 1]], 12);
        for (const [p, q] of [[a, -1], [b, 1]]) {
          const e = end(long * q + 0.012 * q, on + skew * q);
          tube(wood, [p[0], y + up, p[1]], [e[0], y + up, e[1]], r * 0.86, [[P.straw, 1]], 12);
          const f = end(long * q + 0.02 * q, on + skew * q);
          tube(wood, [e[0], y + up, e[1]], [f[0], y + up, f[1]], r * 0.45, [[P.pale, 1]], 10);
        }
      };
      if (walls[l.look]) walls[l.look](l, y, end, half);
      else if (l.h < 0.52) lay(l.h / 2, l.h / 2 - 0.02, 0, 0.05, half);
      else {
        const r = l.h * 0.27;
        lay(r, r, -r * 0.98, 0.04, half);
        lay(r, r, r * 0.98, -0.05, half - 0.2);
        lay(r * 0.98, r * 2.68, 0, 0.09, half + 0.15);
      }
      if (!walls[l.look]) {
        // moss, or weed, and a broken branch
        const m = end(half * 0.45, 0);
        ball(wood, [m[0], y + l.h - 0.03, m[1]], [0.3, 0.05, 0.16], [P.green, 1], 0, 8);
        const [p, q] = [end(-half * 0.6), end(-half * 0.6 - 0.25, 0.3)];
        tube(wood, [p[0], y + l.h * 0.9, p[1]], [q[0], y + l.h + 0.28, q[1]], 0.035, [[bark, 1]], 6);
      }
      const [sx, sz] = [SHADE[0] * l.h * 0.55, SHADE[1] * l.h * 0.55];
      const [a, b] = [end(-half), end(half)];
      dark([a[0] + sx, a[1] + sz], [b[0] + sx, b[1] + sz], 0.18 + l.h * 0.62);
    }
    {
      // post and rail along the start and the end of the way, and a gate that stands open
      const post = (x, z, h = 1.25) => {
        const y = ground(x, z);
        tube(wood, [x, y - 0.1, z], [x, y + h, z], 0.06, [[P.pale, 1]], 6);
        dark([x, z], [x + SHADE[0] * h, z + SHADE[1] * h], 0.06);
        return y;
      };
      const rails = (from, to, side) => {
        let last = null;
        for (let s = from; s <= to + 0.01; s += 2.8) {
          const p = path.at((s + path.length) % path.length);
          const at = [p.x - Math.sin(p.h) * side, p.z - Math.cos(p.h) * side];
          const y = post(...at);
          if (last) for (const up of [0.5, 0.85, 1.14]) {
            tube(wood, [last[0], last[2] + up, last[1]], [at[0], y + up, at[1]], 0.036, [[P.pale, 1]], 5);
            dark([last[0] + SHADE[0] * up, last[1] + SHADE[1] * up], [at[0] + SHADE[0] * up, at[1] + SHADE[1] * up], 0.045);
          }
          last = [...at, y];
        }
      };
      rails(-23, 26, 3.6);
      rails(-23, 26, -3.6);
      const p = path.at(27);
      const at = (side, on) => [p.x - Math.sin(p.h) * side + Math.cos(p.h) * on, p.z - Math.cos(p.h) * side - Math.sin(p.h) * on];
      for (const side of [2.5, -2.5]) {
        const [x, z] = at(side, 0);
        const y = ground(x, z);
        box(wood, [x, y + 0.8, z], [0.22, 1.7, 0.22], [P.white, 1], p.h);
        box(wood, [x, y + 1.69, z], [0.3, 0.1, 0.3], [P.green, 1], p.h);
        dark([x, z], [x + SHADE[0] * 1.7, z + SHADE[1] * 1.7], 0.1);
      }
      // the gate itself, swung right back along the fence
      const [hx, hz] = at(2.6, -0.1);
      const [ex, ez] = at(3.2, -2.5);
      const y = ground(hx, hz);
      for (const up of [0.28, 0.6, 0.92, 1.24]) tube(wood, [hx, y + up, hz], [ex, y + up, ez], 0.035, [[P.white, 1]], 5);
      tube(wood, [hx, y + 0.28, hz], [ex, y + 1.24, ez], 0.03, [[P.white, 1]], 5);
      tube(wood, [ex, y + 0.2, ez], [ex, y + 1.3, ez], 0.045, [[P.white, 1]], 6);
    }
    make('wood', wood, group, false);
    make('field', shade, group, false);

    // ================================================================ things to see. x is forward, y up, z to the right
    /** Add one made on its own to a group of them, there and turned so. */
    const put = (h, q, x, z, turn = 0) => {
      const [c, n] = [Math.cos(turn), Math.sin(turn)];
      const o = h.pos.length / 3;
      for (let i = 0; i < q.pos.length; i += 3) {
        h.pos.push(x + q.pos[i] * c + q.pos[i + 2] * n, q.pos[i + 1], z - q.pos[i] * n + q.pos[i + 2] * c);
        h.nor.push(q.nor[i] * c + q.nor[i + 2] * n, q.nor[i + 1], -q.nor[i] * n + q.nor[i + 2] * c);
      }
      h.form.push(...q.form);
      h.idx.push(...q.idx.map((k) => k + o));
    };
    const leg = (h, x, z, top, r, c) => tube(h, [x, top, z], [x, 0, z], r, [[c, 1]], 5);
    const MODELS = {
      heron(h) {
        ball(h, [0, 0.66, 0], [0.3, 0.12, 0.11], [P.slate, 1], 0.25);
        ball(h, [-0.28, 0.62, 0], [0.16, 0.05, 0.05], [P.black, 1], 0.2);
        const N = [[0.22, 0.74], [0.36, 0.9], [0.28, 1.06], [0.36, 1.22]];
        for (let i = 1; i < 4; i++) tube(h, [N[i - 1][0], N[i - 1][1], 0], [N[i][0], N[i][1], 0], 0.036, [[P.white, 1]], 7);
        ball(h, [0.4, 1.25, 0], [0.085, 0.045, 0.045], [P.white, 1]);
        tube(h, [0.4, 1.28, 0], [0.2, 1.3, 0], 0.013, [[P.black, 1]], 5);
        tube(h, [0.46, 1.24, 0], [0.7, 1.19, 0], 0.016, [[P.orange, 1]], 5);
        leg(h, 0.02, 0.02, 0.58, 0.014, P.orange);
        tube(h, [0.06, 0.58, -0.04], [0.2, 0.42, -0.04], 0.013, [[P.orange, 1]], 5);
      },
      deer(h) {
        const one = (x, z, down) => {
          const q = heap();
          ball(q, [0, 0.84, 0], [0.44, 0.2, 0.155], [P.brick, 1], -0.05, 12);
          ball(q, [-0.41, 0.88, 0], [0.06, 0.13, 0.11], [P.white, 1]);
          ball(q, [0.3, 0.86, 0], [0.18, 0.2, 0.13], [P.brick, 1]);
          const head = down ? [0.72, 0.42] : [0.6, 1.33];
          tube(q, [0.33, 0.92, 0], [head[0] - 0.08, head[1] - 0.05, 0], 0.075, [[P.brick, 1]], 8);
          ball(q, [head[0], head[1], 0], [0.14, 0.07, 0.062], [P.brick, 1], down ? 0.9 : 0.25);
          ball(q, [head[0] + (down ? 0.09 : 0.13), head[1] - (down ? 0.1 : 0.035), 0], [0.035, 0.03, 0.032], [P.black, 1]);
          for (const s of [-1, 1]) {
            ball(q, [head[0] - 0.09, head[1] + 0.1, s * 0.095], [0.03, 0.095, 0.028], [P.pale, 1], -0.2, 7);
            if (!down) tube(q, [head[0] - 0.04, head[1] + 0.05, s * 0.03], [head[0] - 0.02, head[1] + 0.26, s * 0.07], 0.012, [[P.dark, 1]], 5);
            leg(q, 0.3, s * 0.08, 0.75, 0.026, P.dark);
            leg(q, -0.3, s * 0.08, 0.75, 0.028, P.dark);
          }
          put(h, q, x, z);
        };
        one(0, 0, false);
        one(-1.1, 1.3, true);
      },
      hare(h) {
        ball(h, [-0.04, 0.17, 0], [0.17, 0.16, 0.11], [P.pale, 1], -0.4);
        ball(h, [-0.1, 0.11, 0.08], [0.11, 0.09, 0.05], [P.pale, 1]);
        ball(h, [-0.1, 0.11, -0.08], [0.11, 0.09, 0.05], [P.pale, 1]);
        ball(h, [0.12, 0.36, 0], [0.085, 0.07, 0.06], [P.pale, 1]);
        ball(h, [0.2, 0.34, 0], [0.02, 0.018, 0.02], [P.black, 1], 0, 6);
        for (const s of [-1, 1]) {
          ball(h, [0.06, 0.52, s * 0.035], [0.024, 0.13, 0.026], [P.pale, 1], -0.15, 7);
          ball(h, [0.055, 0.63, s * 0.036], [0.018, 0.035, 0.02], [P.black, 1], -0.15, 6);
          ball(h, [0.15, 0.39, s * 0.05], [0.014, 0.016, 0.01], [P.black, 1], 0, 6);
          leg(h, 0.1, s * 0.05, 0.26, 0.022, P.pale);
        }
        ball(h, [-0.21, 0.12, 0], [0.05, 0.05, 0.04], [P.white, 1], 0, 7);
      },
      fox(h) {
        ball(h, [0, 0.38, 0], [0.32, 0.115, 0.095], [P.orange, 1], 0, 12);
        ball(h, [0.27, 0.36, 0], [0.09, 0.1, 0.075], [P.white, 1]);
        ball(h, [0.38, 0.5, 0], [0.1, 0.085, 0.085], [P.orange, 1]);
        tube(h, [0.43, 0.475, 0], [0.56, 0.45, 0], 0.034, [[P.white, 1]], 7);
        ball(h, [0.57, 0.455, 0], [0.02, 0.018, 0.02], [P.black, 1], 0, 6);
        for (const s of [-1, 1]) {
          ball(h, [0.35, 0.61, s * 0.055], [0.022, 0.06, 0.03], [P.black, 1], -0.1, 6);
          ball(h, [0.46, 0.525, s * 0.05], [0.014, 0.014, 0.01], [P.black, 1], 0, 6);
          leg(h, 0.23, s * 0.055, 0.32, 0.024, P.black);
          leg(h, -0.24, s * 0.055, 0.32, 0.026, P.black);
        }
        ball(h, [-0.47, 0.34, 0], [0.24, 0.075, 0.07], [P.orange, 1], -0.25);
        ball(h, [-0.68, 0.29, 0], [0.09, 0.055, 0.05], [P.white, 1], -0.25);
      },
      sheep(h) {
        const one = (x, z, turn, eats) => {
          const q = heap();
          ball(q, [0, 0.64, 0], [0.44, 0.3, 0.27], [P.white, 1], 0, 12);
          for (const [a, b, c] of [[0.2, 0.86, 0.06], [-0.18, 0.88, -0.05], [-0.36, 0.76, 0.05], [0, 0.9, 0.02]]) ball(q, [a, b, c], [0.17, 0.1, 0.17], [P.white, 1], 0, 8);
          const [hx, hy] = eats ? [0.56, 0.24] : [0.55, 0.78];
          ball(q, [hx, hy, 0], [0.15, 0.09, 0.08], [P.black, 1], eats ? 0.9 : 0.35);
          for (const s of [-1, 1]) {
            ball(q, [hx - 0.09, hy + 0.05, s * 0.11], [0.03, 0.025, 0.07], [P.black, 1], 0, 6);
            leg(q, 0.24, s * 0.12, 0.42, 0.032, P.black);
            leg(q, -0.24, s * 0.12, 0.42, 0.032, P.black);
          }
          put(h, q, x, z, turn);
        };
        one(0, 0, 0.3, false);
        one(-1.7, 1.1, 2.2, true);
        one(0.9, 2.2, -1.1, true);
        one(-2.4, -1.4, 0.9, true);
      },
      scarecrow(h) {
        tube(h, [0, -0.1, 0], [0, 1.75, 0], 0.045, [[P.dark, 1]], 7);
        tube(h, [0, 1.38, -0.75], [0, 1.44, 0.75], 0.04, [[P.dark, 1]], 7);
        ball(h, [0, 1.12, 0], [0.17, 0.36, 0.24], [P.blue, 1]);
        for (const s of [-1, 1]) {
          tube(h, [0, 1.36, s * 0.12], [0, 1.4 + s * 0.02, s * 0.6], 0.085, [[P.blue, 1]], 8);
          for (let i = -1; i < 2; i++) tube(h, [0, 1.42, s * 0.62], [i * 0.07, 1.36, s * 0.8], 0.012, [[P.straw, 1]], 4);
        }
        ball(h, [0, 0.78, 0], [0.19, 0.12, 0.25], [P.red, 1]);
        ball(h, [0, 1.68, 0], [0.13, 0.16, 0.13], [P.straw, 1]);
        for (const s of [-1, 1]) ball(h, [0.115, 1.71, s * 0.05], [0.02, 0.022, 0.018], [P.black, 1], 0, 6);
        tube(h, [0, 1.79, 0], [0, 1.815, 0], 0.27, [[P.plum, 1]], 14);
        tube(h, [0, 1.81, 0], [0, 2.0, 0], 0.14, [[P.yellow, 1], [P.plum, 1], [P.plum, 1]], 12);
      },
      hives(h) {
        [[0, -1, P.white], [0.15, 0, P.yellow], [-0.05, 1.05, P.teal]].forEach(([x, z, c], i) => {
          for (const s of [-1, 1]) box(h, [x, 0.14, z + s * 0.2], [0.42, 0.28, 0.06], [P.dark, 0.8]);
          for (let k = 0; k < 2 + (i % 2); k++) box(h, [x, 0.42 + k * 0.27, z], [0.5, 0.25, 0.5], [c, 1]);
          const top = 0.42 + (1 + (i % 2)) * 0.27 + 0.13;
          box(h, [x, top + 0.05, z], [0.6, 0.1, 0.6], [P.slate, 1]);
          box(h, [x + 0.26, 0.33, z], [0.04, 0.03, 0.24], [P.black, 0.7]);
        });
      },
      stone(h) {
        ball(h, [0, 0.95, 0], [0.34, 1.35, 0.62], [P.stone, 1], 0.06, 12);
        ball(h, [0.1, 0.15, 0.7], [0.3, 0.25, 0.35], [P.stone, 1]);
        // a horse in a few white strokes, on the side that faces the path
        const at = (y, z) => [0.02 + 0.36 * Math.sqrt(Math.max(0, 1 - ((y - 0.95) / 1.35) ** 2 - (z / 0.62) ** 2)) + (y - 0.95) * 0.06, y, z];
        for (const l of [[[1.3, 0.3], [1.36, 0.05], [1.3, -0.18], [1.52, -0.32], [1.46, -0.42]], [[1.3, 0.28], [1.02, 0.34]], [[1.33, 0.18], [1.05, 0.16]], [[1.31, -0.1], [1.04, -0.08]], [[1.3, -0.18], [1.08, -0.26]], [[1.33, 0.3], [1.22, 0.42]]]) for (let i = 1; i < l.length; i++) tube(h, at(...l[i - 1]), at(...l[i]), 0.026, [[P.white, 1]], 5);
      },
      swing(h, leaves) {
        tube(h, [0, 0, -1.9], [0, 3.6, -1.7], 0.2, [[P.dark, 1]], 9);
        tube(h, [0, 3.05, -1.75], [0, 3.3, 1.2], 0.1, [[P.dark, 1]], 8);
        for (const [x, y, z, r] of [[0, 4.4, -1.9, 1.3], [0.6, 4.1, -0.8, 1], [-0.7, 4, -1, 1.05], [0.1, 4.2, 0.4, 0.95], [0, 5.2, -1.4, 1]]) clump(leaves, x, y, z, r, [0, 4.4, z * 0.4, 1.7], r * 9);
        for (const s of [-1, 1]) tube(h, [0, 3.2, 0.35 + s * 0.24], [0.25, 0.62, 0.35 + s * 0.2], 0.014, [[P.straw, 1]], 5);
        box(h, [0.25, 0.6, 0.35], [0.2, 0.04, 0.6], [P.red, 1]);
      },
      owl(h) {
        tube(h, [0, -0.1, 0], [0, 1.3, 0], 0.07, [[P.dark, 1]], 7);
        ball(h, [0, 1.5, 0], [0.11, 0.2, 0.12], [P.straw, 1]);
        ball(h, [0.05, 1.48, 0], [0.09, 0.17, 0.09], [P.white, 1]);
        ball(h, [0.04, 1.71, 0], [0.1, 0.1, 0.12], [P.straw, 1]);
        for (const s of [-1, 1]) {
          ball(h, [0.1, 1.715, s * 0.045], [0.045, 0.075, 0.055], [P.white, 1], 0, 8);
          ball(h, [0.142, 1.725, s * 0.04], [0.012, 0.016, 0.016], [P.black, 1], 0, 6);
        }
        tube(h, [0.14, 1.7, 0], [0.16, 1.66, 0], 0.012, [[P.orange, 1]], 5);
      },
      boat(h) {
        ball(h, [0, 0.12, 0], [1.6, 0.52, 0.62], [P.blue, 1], 0, 16);
        tube(h, [-1.4, 0.42, 0], [1.4, 0.42, 0], 0.05, [[P.white, 1]], 6);
        ball(h, [0, 0.1, 0], [1.64, 0.07, 0.66], [P.white, 1], 0, 16);
        tube(h, [-0.6, 0.02, 0.95], [1.5, 0.06, 1.15], 0.025, [[P.pale, 1]], 6);
        box(h, [1.6, 0.07, 1.16], [0.5, 0.02, 0.16], [P.pale, 1], -0.09);
      },
      mill(h) {
        for (let i = 0; i < 6; i++) tube(h, [0, i * 1.6 - 0.4, 0], [0, i * 1.6 + 1.22, 0], 2.5 - i * 0.2, [[P.white, 1]], 16);
        ball(h, [0, 9.3, 0], [1.6, 1.5, 1.6], [P.slate, 1], 0, 14);
        tube(h, [1.2, 9.6, 0], [2.3, 9.7, 0], 0.16, [[P.dark, 1]], 7);
        tube(h, [2.15, 9.7, 0], [2.2, 11.8, 0.5], 0.09, [[P.dark, 1]], 5);
        tube(h, [2.15, 9.7, 0], [2.2, 8.9, -1.5], 0.09, [[P.dark, 1]], 5);
        for (const [y, z] of [[1.1, 0], [4.4, 0.4], [6.9, -0.2]]) box(h, [2.42 - y * 0.125, y, z], [0.2, y < 2 ? 2 : 0.9, y < 2 ? 1 : 0.65], [y < 2 ? P.green : P.gloom, 1]);
      },
      cairn(h) {
        const R = [[0, 0.16, 0, 0.5], [0.42, 0.14, 0.2, 0.36], [-0.35, 0.14, 0.32, 0.38], [0.1, 0.14, -0.45, 0.4], [0.1, 0.46, 0.08, 0.38], [-0.2, 0.44, -0.1, 0.32], [0.05, 0.72, 0, 0.28], [0, 0.94, 0.03, 0.2], [0.02, 1.1, 0, 0.13]];
        R.forEach(([x, y, z, r], i) => ball(h, [x, y, z], [r, r * 0.52, r * 0.85], [i % 3 === 1 ? P.slate : P.stone, 1], (i % 3) * 0.12 - 0.1, 9));
      },
      kite(h, leaves) {
        tube(h, [0, 0, 0], [0, 3.8, 0], 0.18, [[P.dark, 1]], 8);
        for (const [x, y, z, r] of [[0, 4.6, 0, 1.4], [0.7, 4, 0.8, 1], [-0.7, 4.1, -0.7, 1.1], [0.2, 4.2, -1, 1], [0, 5.5, 0.2, 1]]) clump(leaves, x, y, z, r, [0, 4.4, z * 0.4, 1.7], r * 9);
        const c = [1.45, 4.3, 0.1];
        S.quad(h, [[c[0], c[1] + 0.62, c[2]], [c[0] + 0.05, c[1] + 0.12, c[2] + 0.42], [c[0], c[1] - 0.6, c[2]], [c[0] + 0.05, c[1] + 0.12, c[2] - 0.42]], [1, 0.1, 0], [P.red, 1]);
        tube(h, [c[0] + 0.03, c[1] + 0.62, c[2]], [c[0] + 0.03, c[1] - 0.6, c[2]], 0.02, [[P.white, 1]], 5);
        for (let i = 0; i < 5; i++) ball(h, [c[0] + 0.05, c[1] - 0.8 - i * 0.24, c[2] + Math.sin(i * 1.4) * 0.12], [0.03, 0.05, 0.09], [i % 2 ? P.yellow : P.white, 1], 0, 6);
      },
    };
    Object.assign(MODELS, {
      buzzard(h) {
        tube(h, [0, -0.1, 0], [0, 1.25, 0], 0.06, [[P.pale, 1]], 6);
        ball(h, [0, 1.47, 0], [0.13, 0.25, 0.14], [P.dark, 1], -0.15, 10);
        ball(h, [0.07, 1.47, 0], [0.09, 0.19, 0.1], [P.straw, 1], -0.15);
        ball(h, [0.05, 1.75, 0], [0.095, 0.09, 0.085], [P.dark, 1]);
        tube(h, [0.12, 1.75, 0], [0.18, 1.7, 0], 0.018, [[P.yellow, 1]], 5);
        for (const s of [-1, 1]) {
          ball(h, [0.12, 1.78, s * 0.05], [0.014, 0.014, 0.012], [P.black, 1], 0, 6);
          ball(h, [-0.04, 1.42, s * 0.12], [0.1, 0.23, 0.05], [P.brick, 1], -0.2, 8);
          leg(h, 0.05, s * 0.05, 1.27, 0.02, P.yellow);
        }
        ball(h, [-0.11, 1.17, 0], [0.05, 0.14, 0.09], [P.dark, 1], -0.2, 8);
      },
      balloon(h) {
        const y = 26;
        const R = [[0.35, -4.4], [1.5, -3.2], [2.7, -1.6], [3.4, 0.2], [3.3, 1.8], [2.4, 3.1], [1.1, 3.8], [0.05, 4]];
        const n = 16;
        // in gores, each of one colour
        for (let i = 0; i < n; i++) for (let j = 1; j < R.length; j++) {
          const at = (k, a) => [Math.cos((a / n) * 6.283) * R[k][0], y + R[k][1], Math.sin((a / n) * 6.283) * R[k][0]];
          const m = ((i + 0.5) / n) * 6.283;
          const up = (R[j - 1][0] - R[j][0]) / Math.hypot(R[j][0] - R[j - 1][0], R[j][1] - R[j - 1][1]);
          S.quad(h, [at(j - 1, i), at(j, i), at(j, i + 1), at(j - 1, i + 1)], [Math.cos(m) * Math.sqrt(1 - up * up), up, Math.sin(m) * Math.sqrt(1 - up * up)], [[P.red, P.white, P.yellow, P.white][(i + (j > 3 && j < 6 ? 1 : 0)) % 4], 1]);
        }
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tube(h, [a * 0.3, y - 4.4, b * 0.3], [a * 0.42, y - 6, b * 0.42], 0.025, [[P.dark, 1]], 4);
        box(h, [0, y - 6.4, 0], [1, 0.85, 1], [P.straw, 1]);
        box(h, [0, y - 5.95, 0], [1.1, 0.1, 1.1], [P.dark, 1]);
        for (const [z, c] of [[-0.2, P.blue], [0.24, P.red]]) {
          ball(h, [0.1, y - 5.75, z], [0.15, 0.3, 0.17], [c, 1], 0, 8);
          ball(h, [0.1, y - 5.36, z], [0.1, 0.12, 0.1], [P.skin, 1], 0, 8);
        }
        tube(h, [0.1, y - 5.65, 0.35], [0.2, y - 5.1, 0.62], 0.05, [[P.red, 1]], 6);
      },
      hut(h) {
        box(h, [0, 1.55, 0], [2, 1.6, 3.6], [P.green, 1]);
        for (const z of [-1.4, 0, 1.4]) box(h, [1.01, 1.55, z], [0.04, 1.6, 0.05], [P.white, 0.95]);
        // a tin roof, bent over it
        for (let i = 0; i < 6; i++) {
          const at = (k) => [Math.cos(Math.PI * (k / 6)) * 1.14, 2.32 + Math.sin(Math.PI * (k / 6)) * 0.52];
          const [p, q] = [at(i), at(i + 1)];
          const m = Math.PI * ((i + 0.5) / 6);
          S.quad(h, [[p[0], p[1], -1.95], [p[0], p[1], 1.95], [q[0], q[1], 1.95], [q[0], q[1], -1.95]], [Math.cos(m), Math.sin(m), 0], [P.slate, 1]);
        }
        for (const s of [-1, 1]) {
          ball(h, [0, 2.33, s * 1.84], [1, 0.46, 0.03], [P.green, 0.95], 0, 14);
          for (const x of [-0.95, 0.95]) {
            const o = x + 0.12 * Math.sign(x);
            tube(h, [x, 0.42, s * 1.15], [o, 0.42, s * 1.15], 0.42, [[P.dark, 1]], 14);
            tube(h, [o, 0.42, s * 1.15], [o + 0.02 * Math.sign(x), 0.42, s * 1.15], 0.31, [[P.red, 1]], 12);
          }
        }
        box(h, [1.02, 1.45, -0.7], [0.06, 1.35, 0.75], [P.red, 1]);
        box(h, [1.02, 1.75, 0.75], [0.06, 0.6, 0.7], [P.white, 1]);
        box(h, [1.05, 1.75, 0.75], [0.04, 0.48, 0.58], [P.gloom, 1]);
        for (let i = 0; i < 3; i++) box(h, [1.25 + i * 0.22, 0.6 - i * 0.2, -0.7], [0.26, 0.06, 0.7], [P.pale, 1]);
        tube(h, [-0.3, 2.6, 1.2], [-0.3, 3.35, 1.2], 0.07, [[P.black, 1]], 7);
        tube(h, [-0.3, 3.35, 1.2], [-0.3, 3.42, 1.2], 0.12, [[P.black, 1]], 8);
      },
      beacon(h) {
        for (const a of [0.5, 2.6, 4.7]) tube(h, [Math.cos(a) * 0.75, -0.1, Math.sin(a) * 0.75], [0, 2.3, 0], 0.05, [[P.dark, 1]], 6);
        tube(h, [0, 0, 0], [0, 3.4, 0], 0.075, [[P.dark, 1]], 8);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 6.283;
          tube(h, [Math.cos(a) * 0.16, 3.35, Math.sin(a) * 0.16], [Math.cos(a) * 0.42, 4, Math.sin(a) * 0.42], 0.022, [[P.black, 1]], 5);
          const b = a + 6.283 / 8;
          for (const [r, y] of [[0.42, 4], [0.29, 3.68]]) tube(h, [Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(b) * r, y, Math.sin(b) * r], 0.02, [[P.black, 1]], 5);
          tube(h, [Math.cos(a * 3) * 0.2, 3.5, Math.sin(a * 3) * 0.2], [-Math.cos(a * 3 + 0.4) * 0.24, 4.2 + (i % 3) * 0.1, -Math.sin(a * 3 + 0.4) * 0.24], 0.04, [[P.straw, 1]], 5);
        }
      },
      picnic(h) {
        for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) box(h, [-0.75 + i * 0.3, 0.03, -0.75 + j * 0.3], [0.3, 0.03, 0.3], [(i + j) % 2 ? P.red : P.white, 1]);
        box(h, [-0.35, 0.21, 0.35], [0.34, 0.32, 0.55], [P.straw, 1], 0.3);
        box(h, [-0.52, 0.46, 0.3], [0.05, 0.3, 0.55], [P.straw, 0.95], 0.3);
        tube(h, [0.15, 0.04, 0.5], [0.15, 0.3, 0.5], 0.045, [[P.green, 1]], 8);
        tube(h, [0.15, 0.3, 0.5], [0.15, 0.4, 0.5], 0.018, [[P.green, 1]], 6);
        tube(h, [0.3, 0.05, -0.2], [0.3, 0.13, -0.2], 0.19, [[P.pale, 1]], 14);
        ball(h, [0.3, 0.15, -0.2], [0.15, 0.09, 0.15], [P.brick, 1], 0, 10);
        for (const z of [-0.6, 0.05]) tube(h, [0.62, 0.05, z], [0.62, 0.065, z], 0.12, [[P.white, 1]], 12);
        ball(h, [-0.1, 0.09, -0.5], [0.05, 0.05, 0.05], [P.red, 1], 0, 7);
        ball(h, [0.03, 0.09, -0.58], [0.05, 0.05, 0.05], [P.red, 1], 0, 7);
      },
      waders(h) {
        [[0, 0, 0.2], [-0.8, 0.7, 1.2], [0.4, 1.3, -0.5], [-1.3, -0.6, 0.4], [-0.3, -1.4, 2.4], [0.9, -0.8, 0]].forEach(([x, z, turn], i) => {
          const q = heap();
          ball(q, [0, 0.32, 0], [0.19, 0.1, 0.09], [P.white, 1], 0.05);
          ball(q, [-0.02, 0.365, 0], [0.2, 0.08, 0.085], [P.black, 1], 0.05);
          const low = i % 3 === 2;
          const [hx, hy] = low ? [0.24, 0.27] : [0.17, 0.5];
          tube(q, [0.12, 0.38, 0], [hx, hy, 0], 0.05, [[P.black, 1]], 7);
          ball(q, [hx, hy, 0], [0.065, 0.055, 0.05], [P.black, 1], 0, 8);
          tube(q, [hx + 0.05, hy, 0], [hx + 0.22, hy - (low ? 0.14 : 0.03), 0], 0.015, [[P.orange, 1]], 5);
          leg(q, 0.01, 0.03, 0.26, 0.012, P.orange);
          leg(q, -0.02, -0.03, 0.26, 0.012, P.orange);
          put(h, q, x, z, turn);
        });
      },
      seal(h) {
        // on a rock of its own
        ball(h, [0, 0.05, 0], [1.1, 0.62, 0.8], [P.slate, 1], 0.05, 12);
        ball(h, [-0.9, -0.1, 0.5], [0.7, 0.5, 0.6], [P.slate, 0.95], 0, 10);
        ball(h, [-0.1, 0.78, 0], [0.62, 0.23, 0.26], [P.stone, 1], 0.12, 12);
        ball(h, [0.36, 0.98, 0], [0.26, 0.26, 0.2], [P.stone, 1], 0.5, 10);
        ball(h, [0.54, 1.2, 0], [0.17, 0.14, 0.14], [P.stone, 1], 0, 10);
        ball(h, [0.69, 1.16, 0], [0.07, 0.06, 0.08], [P.white, 1], 0, 8);
        ball(h, [0.75, 1.185, 0], [0.022, 0.02, 0.03], [P.black, 1], 0, 6);
        for (const s of [-1, 1]) {
          ball(h, [0.64, 1.245, s * 0.07], [0.022, 0.026, 0.02], [P.black, 1], 0, 6);
          ball(h, [0.32, 0.72, s * 0.24], [0.16, 0.035, 0.09], [P.slate, 1], -0.2, 8);
          ball(h, [-0.72, 0.72, s * 0.09], [0.15, 0.03, 0.08], [P.slate, 1], -0.2, 8);
        }
      },
      castle(h) {
        const C = P.straw;
        ball(h, [0, 0, 0], [0.75, 0.16, 0.75], [C, 0.95], 0, 14);
        for (const [x, z] of [[-0.36, -0.36], [0.36, -0.36], [0.36, 0.36], [-0.36, 0.36]]) {
          tube(h, [x, 0.05, z], [x, 0.42, z], 0.13, [[C, 1]], 10);
          for (let i = 0; i < 4; i++) box(h, [x + Math.cos(i * 1.57) * 0.09, 0.45, z + Math.sin(i * 1.57) * 0.09], [0.06, 0.07, 0.06], [C, 1]);
        }
        for (const s of [-1, 1]) {
          box(h, [0, 0.2, s * 0.36], [0.6, 0.26, 0.09], [C, 1]);
          box(h, [s * 0.36, 0.2, 0], [0.09, 0.26, 0.6], [C, 1]);
        }
        tube(h, [0, 0.05, 0], [0, 0.66, 0], 0.19, [[C, 1]], 12);
        box(h, [0.41, 0.16, 0], [0.02, 0.17, 0.13], [P.dark, 1]);
        tube(h, [0, 0.66, 0], [0, 1.02, 0], 0.012, [[P.dark, 1]], 5);
        S.quad(h, [[0, 1.02, 0], [0, 0.84, 0], [0, 0.87, 0.24], [0, 0.97, 0.24]], [1, 0, 0], [P.red, 1]);
        S.quad(h, [[0, 1.02, 0], [0, 0.97, 0.24], [0, 0.87, 0.24], [0, 0.84, 0]], [-1, 0, 0], [P.red, 1]);
        // the crab, and a bucket
        ball(h, [0.95, 0.06, 0.3], [0.08, 0.045, 0.11], [P.orange, 1], 0, 8);
        for (const s of [-1, 1]) ball(h, [1.04, 0.07, 0.3 + s * 0.11], [0.045, 0.03, 0.03], [P.orange, 1], 0, 6);
        tube(h, [0.7, 0, -0.7], [0.7, 0.24, -0.7], 0.12, [[P.blue, 1]], 10);
      },
      huts(h) {
        [[P.red, -4.6], [P.white, -2.3], [P.teal, 0], [P.yellow, 2.3], [P.blue, 4.6]].forEach(([c, z], i) => {
          box(h, [0, 0.1, z], [2.5, 0.35, 1.9], [P.pale, 0.9]);
          box(h, [0, 1.2, z], [2.1, 1.9, 1.7], [c, 1]);
          // white stripes on every other one, a door, and a roof with a point
          if (i % 2 === 0) for (const s of [-0.62, -0.3, 0.3, 0.62]) box(h, [1.06, 1.2, z + s], [0.02, 1.9, 0.12], [P.white, 1]);
          box(h, [1.08, 1, z], [0.05, 1.45, 0.62], [i === 1 ? P.blue : P.white, 1]);
          box(h, [1.11, 1, z], [0.03, 1.3, 0.05], [P.dark, 0.8]);
          const top = 2.95;
          for (const x of [1.05, -1.05]) S.quad(h, x > 0 ? [[x, 2.1, z - 0.85], [x, top - 0.1, z], [x, top - 0.1, z], [x, 2.1, z + 0.85]] : [[x, 2.1, z + 0.85], [x, top - 0.1, z], [x, top - 0.1, z], [x, 2.1, z - 0.85]], [Math.sign(x), 0, 0], [c, 1]);
          for (const s of [-1, 1]) {
            const [e, f] = [[2.02, z + s * 1], [top, z]];
            const up = [0, 1 / 1.37, (s * 0.93) / 1.37];
            const q = [[1.3, e[0], e[1]], [1.3, f[0], f[1]], [-1.2, f[0], f[1]], [-1.2, e[0], e[1]]];
            S.quad(h, s > 0 ? q : q.reverse(), up, [P.slate, 1]);
            tube(h, [1.3, e[0], e[1]], [1.3, f[0], f[1]], 0.06, [[P.white, 1]], 5);
          }
        });
      },
      pots(h) {
        const pot = (x, y, z, turn) => {
          const q = heap();
          box(q, [0, 0.03, 0], [0.8, 0.05, 0.5], [P.dark, 1]);
          for (const a of [-0.36, 0, 0.36]) for (let i = 0; i < 5; i++) {
            const at = (k) => [a, 0.05 + Math.sin(Math.PI * (k / 5)) * 0.36, Math.cos(Math.PI * (k / 5)) * 0.24];
            tube(q, at(i), at(i + 1), 0.022, [[P.straw, 1]], 5);
          }
          for (let i = 0; i <= 5; i++) {
            const a = Math.PI * (i / 5);
            tube(q, [-0.38, 0.05 + Math.sin(a) * 0.36, Math.cos(a) * 0.24], [0.38, 0.05 + Math.sin(a) * 0.36, Math.cos(a) * 0.24], 0.014, [[P.teal, 1]], 4);
          }
          for (let i = 1; i < q.pos.length; i += 3) q.pos[i] += y;
          put(h, q, x, z, turn);
        };
        pot(0, 0, -0.35, 1.5);
        pot(0.05, 0, 0.35, 1.6);
        pot(0, 0, 1.05, 1.45);
        pot(0, 0.42, 0, 1.55);
        pot(0.02, 0.42, 0.7, 1.4);
        pot(0, 0.84, 0.35, 1.7);
        for (const [x, z, c] of [[0.5, -0.2, P.orange], [0.62, 0.15, P.orange], [0.45, 0.9, P.white]]) ball(h, [x, 0.13, z], [0.14, 0.14, 0.14], [c, 1], 0, 9);
        for (let i = 0; i < 12; i++) tube(h, [0.5 + Math.cos(i * 0.9) * 0.2, 0.03 + i * 0.006, 0.5 + Math.sin(i * 0.9) * 0.2], [0.5 + Math.cos(i * 0.9 + 0.9) * 0.2, 0.036 + i * 0.006, 0.5 + Math.sin(i * 0.9 + 0.9) * 0.2], 0.02, [[P.pale, 1]], 5);
      },
      wreck(h) {
        // a keel half sunk in the sand, with what is left of its ribs
        tube(h, [0.3, 0.1, -3.4], [0.1, 0.25, 3.3], 0.16, [[P.dark, 1]], 8);
        tube(h, [0.1, 0.2, 3.2], [0, 2.3, 4.2], 0.13, [[P.dark, 1]], 8);
        [[-2.9, 0.9, 0.4], [-2, 1.5, 0.9], [-1.1, 1.9, 1.7], [-0.2, 1.2, 2.1], [0.7, 2.1, 1.9], [1.6, 2, 1.4], [2.5, 1.7, 1.6]].forEach(([z, a, b]) => {
          for (const [s, high] of [[1, a], [-1, b]]) {
            const P0 = [0.2, 0.15, z];
            const P1 = [0.2 + s * 0.85, 0.35, z];
            const P2 = [0.2 + s * 1.15, 0.35 + high * 0.55, z + 0.03];
            const P3 = [0.2 + s * 1.05, 0.35 + high, z + 0.08];
            tube(h, P0, P1, 0.085, [[P.dark, 1]], 6);
            tube(h, P1, P2, 0.08, [[P.dark, 1]], 6);
            tube(h, P2, P3, 0.07, [[P.dark, 1]], 6);
          }
        });
        for (const y of [0.75, 1.1]) tube(h, [1.3, y, -0.3], [1.28, y + 0.05, 2.6], 0.05, [[P.pale, 1]], 5);
      },
      sail(h) {
        ball(h, [0, 0.25, 0], [3, 0.75, 0.95], [P.dark, 1], 0, 16);
        tube(h, [-2.7, 0.85, 0], [2.8, 0.95, 0], 0.09, [[P.white, 1]], 6);
        tube(h, [0.5, 0.5, 0], [0.5, 7.4, 0], 0.08, [[P.pale, 1]], 7);
        for (const s of [1, -1]) {
          const turn = (q) => (s > 0 ? q : q.reverse());
          S.quad(h, turn([[0.4, 1.4, s * 0.03], [-2.9, 1.7, s * 0.03], [-1.9, 6.4, s * 0.03], [0.4, 5.6, s * 0.03]]), [0, 0, s], [P.red, 1]);
          S.quad(h, turn([[0.62, 6.4, s * 0.03], [0.62, 1.6, s * 0.03], [3.3, 1.2, s * 0.03], [3.3, 1.2, s * 0.03]]), [0, 0, s], [P.brick, 1]);
        }
        tube(h, [0.5, 5.4, 0], [-1.95, 6.5, 0], 0.06, [[P.pale, 1]], 6);
        ball(h, [-1.7, 1.15, 0], [0.22, 0.4, 0.24], [P.yellow, 1], 0, 8);
        ball(h, [-1.7, 1.62, 0], [0.15, 0.17, 0.15], [P.skin, 1], 0, 8);
      },
      lighthouse(h) {
        ball(h, [0, 0, 0], [4.4, 1.1, 4.2], [P.stone, 1], 0, 14);
        for (let i = 0; i < 7; i++) tube(h, [0, 0.4 + i * 1.75, 0], [0, 2.15 + i * 1.75, 0], 1.9 - i * 0.13, [[i % 2 ? P.red : P.white, 1]], 18);
        const y = 12.65;
        tube(h, [0, y, 0], [0, y + 0.22, 0], 1.6, [[P.black, 1]], 18);
        for (let i = 0; i < 10; i++) {
          const [a, b] = [(i / 10) * 6.283, ((i + 1) / 10) * 6.283];
          tube(h, [Math.cos(a) * 1.5, y + 0.2, Math.sin(a) * 1.5], [Math.cos(a) * 1.5, y + 0.95, Math.sin(a) * 1.5], 0.04, [[P.black, 1]], 5);
          tube(h, [Math.cos(a) * 1.5, y + 0.95, Math.sin(a) * 1.5], [Math.cos(b) * 1.5, y + 0.95, Math.sin(b) * 1.5], 0.04, [[P.black, 1]], 5);
        }
        tube(h, [0, y + 0.2, 0], [0, y + 1.9, 0], 0.85, [[P.yellow, 1]], 14);
        for (let i = 0; i < 8; i++) tube(h, [Math.cos(i * 0.785) * 0.87, y + 0.2, Math.sin(i * 0.785) * 0.87], [Math.cos(i * 0.785) * 0.87, y + 1.9, Math.sin(i * 0.785) * 0.87], 0.05, [[P.black, 1]], 5);
        ball(h, [0, y + 1.9, 0], [1.05, 0.75, 1.05], [P.red, 1], 0, 14);
        tube(h, [0, y + 2.5, 0], [0, y + 3.4, 0], 0.05, [[P.black, 1]], 5);
        box(h, [1.88, 1.5, 0], [0.2, 2, 1], [P.green, 1]);
        for (const u of [4.6, 8.1]) box(h, [1.75 - u * 0.07, u, 0.3], [0.2, 0.8, 0.55], [P.gloom, 1]);
        // the keeper's house
        box(h, [-1, 1.5, 4.4], [3, 2.4, 3.4], [P.white, 1]);
        for (const s of [-1, 1]) {
          const q = [[-1 + s * 1.75, 2.6, 6.3], [-1 + s * 1.75, 2.6, 2.5], [-1, 3.9, 2.5], [-1, 3.9, 6.3]];
          S.quad(h, s > 0 ? q : q.reverse(), [s * 0.6, 0.8, 0], [P.slate, 1]);
        }
        for (const z of [3.7, 5.2]) box(h, [0.52, 1.6, z], [0.06, 0.8, 0.6], [P.gloom, 1]);
      },
    });
    // stood in the water: at its height, whatever the ground does
    const AFLOAT = new Set(['seal', 'sail']);
    const BIRDS = new Set(['heron', 'buzzard', 'waders']);
    const SHADOW = { buzzard: 0.14, balloon: 0, hut: 1.3, beacon: 0.25, picnic: 0.6, waders: 0.35, seal: 0, castle: 0.55, huts: 1.6, pots: 0.7, wreck: 0.9, sail: 0, lighthouse: 1.7, heron: 0.3, deer: 0.5, hare: 0.2, fox: 0.32, sheep: 0.5, scarecrow: 0.35, hives: 0.7, stone: 0.6, swing: 1.8, owl: 0.12, boat: 1.1, mill: 2.4, cairn: 0.6, kite: 1.8 };
    let shown = [];
    /** What is about today. */
    function about(sights) {
      for (const s of shown) {
        for (const m of [s.green, s.mesh, s.under]) if (m) S.drop(m);
      }
      shown = sights.map((q) => {
        const h = heap();
        const leaves = heap();
        MODELS[q.what](h, leaves);
        const mesh = make('wood', h);
        const green = leaves.idx.length ? make('leaf', leaves, mesh) : null;
        // most things face the path, animals stand side on to it
        const p = path.at(q.s);
        const to = Math.atan2(-(p.z - q.z), p.x - q.x);
        mesh.rotation.y = to + ({ deer: 1.1, fox: 1.4, heron: 1.2, hare: 0.5, boat: 1.2, sail: 1.7, seal: 0.4, waders: 0.9, wreck: 0.5 }[q.what] || 0);
        mesh.position.set(q.x, AFLOAT.has(q.what) ? 0 : ground(q.x, q.z) - (q.what === 'heron' ? 0.05 : 0.02), q.z);
        const d = heap();
        const r = SHADOW[q.what];
        const up = { swing: 4, kite: 4.4, mill: 5, scarecrow: 1.2, owl: 0.9, buzzard: 1.2, beacon: 2.6, hut: 2, huts: 1.8, wreck: 1, lighthouse: 5 }[q.what] || r;
        if (r) dark([q.x, q.z], [q.x + SHADE[0] * up * 1.4, q.z + SHADE[1] * up * 1.4], r, d);
        const under = r ? make('field', d) : null;
        return { q, mesh, under, green, run: 0 };
      });
      paint.scenery(shown.flatMap((s) => [s.mesh, s.under, s.green].filter(Boolean)));
    }
    /** It has heard the horse: off it goes, away from there. */
    function flee(q, from) {
      const s = shown.find((x) => x.q === q);
      if (!s) return;
      const a = Math.atan2(-(q.z - from.z), q.x - from.x);
      Object.assign(s, { run: 0.001, a });
      if (s.under) s.under.visible = false;
      s.mesh.rotation.y = a;
    }

    // ================================================================ hooves: dust on the path, splashes in the water
    const dust = S.spray('clod', 90, group, (i) => [1, (i % 5) / 5]);
    const drops = S.spray('wood', 120, group, (i) => [i % 3 ? P.white : P.blue, 1]);
    function hoof({ x, y, z, leg }, heading, speed) {
      const [c, s] = [Math.cos(heading), Math.sin(heading)];
      const wet = ground(x, z) < -0.02;
      const n = wet ? 5 + Math.round(speed * 2.2) : speed > 7 ? 4 : speed > 4 ? 2 : 0;
      for (let i = 0; i < n; i++) {
        const back = wet ? speed * span(-0.35, 0.3) : speed * span(0.05, 0.4);
        const wide = span(-1, 1) * (wet ? 1 + speed * 0.25 : 0.5);
        (wet ? drops : dust).throw([x, wet ? 0.02 : y + 0.03, z], [-c * back + s * wide, wet ? span(1, 2 + speed * 0.4) : span(0.8, 1.6 + speed * 0.1), s * back + c * wide], wet ? span(0.01, 0.026) : span(0.008, 0.02) * (leg[0] === 'H' ? 1.2 : 1));
      }
    }
    const floor = (x, z) => Math.max(0, ground(x, z));
    let tide = 0;
    function step(dt) {
      if (sea) {
        // the waves come up the beach and go again
        tide += dt;
        sea.position.y = 0.028 * Math.sin(tide * 0.8) + 0.012 * Math.sin(tide * 1.9);
        sea.position.z = -0.35 * Math.sin(tide * 0.8);
      }
      dust.step(dt, ground);
      drops.step(dt, floor);
      for (const s of shown) {
        if (!s.run) continue;
        s.run += dt;
        const bird = BIRDS.has(s.q.what);
        const v = s.q.what === 'waders' ? 8 : bird ? 5 : 8.5;
        const { mesh } = s;
        mesh.position.x += Math.cos(s.a) * v * dt;
        mesh.position.z -= Math.sin(s.a) * v * dt;
        mesh.position.y = bird ? mesh.position.y + dt * (1.2 + s.run * 1.4) : ground(mesh.position.x, mesh.position.z) + Math.abs(Math.sin(s.run * 7)) * 0.34;
        mesh.visible = s.run < (bird ? 5 : 3.2);
        if (!mesh.visible) s.run = 0;
      }
    }

    about(trail.sights);
    paint.scenery(land.meshes);
    return {
      group, meshes: land.meshes, ground, hoof, step, about, flee, id: trail.id,
      /** A place to look at something, at about the height of its middle. */
      eye: (q) => [q.x, Math.max(0, ground(q.x, q.z)) + ({ mill: 6, swing: 2, kite: 3.6, owl: 1.6, scarecrow: 1.4, balloon: 24, buzzard: 1.6, beacon: 3, hut: 1.6, huts: 1.6, seal: 1, sail: 3.4, lighthouse: 8, wreck: 1.2 }[q.what] || 0.6), q.z],
      dispose: () => land.meshes.forEach((m) => m.geometry.dispose()),
    };
  };
})();
