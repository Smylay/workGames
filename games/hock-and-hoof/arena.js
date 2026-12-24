// Hock and Hoof: the ring as it is seen. Sand, a white fence, letters, the line to ride, hoofprints and the country round it.
// Only draws: the rules are in ring.js and ride.js.
//
//   const arena = HockAndHoof.Arena(THREE, paint);
//   arena.setTest(test); arena.showLine(metres);     // the line, from a little behind to some way ahead
//   arena.hoof(event, heading, speed);               // a hoof came down: leave a print, throw some sand
//   arena.step(dt)
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  const { RING, LETTERS, GAITS } = H;

  H.Arena = function (THREE, paint) {
    const group = new THREE.Group();
    const land = window.HorseLand(THREE, { seed: 77 });
    const { rnd, span } = land;
    const { long: L, wide: W } = RING;
    const EDGE = 0.35; // the sand goes on a little under the fence

    const S = window.HorsePaint.COLOURS.sun;
    const SHADE = [-S[0] / S[1], -S[2] / S[1]]; // how far a shadow falls for each metre of height

    // ================================================================ lists of points, joined into few meshes
    const heap = () => ({ pos: [], nor: [], idx: [], form: [] });
    const box = (h, [x, y, z], [a, b, c], form = [1, 0]) => {
      const P = [x, y, z];
      const R = [a / 2, b / 2, c / 2];
      for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
        const o = h.pos.length / 3;
        const [u, v] = [(ax + 1) % 3, (ax + 2) % 3];
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const q = [0, 0, 0];
          const n = [0, 0, 0];
          q[ax] = P[ax] + s * R[ax];
          q[u] = P[u] + i * R[u];
          q[v] = P[v] + j * R[v];
          n[ax] = s;
          h.pos.push(...q);
          h.nor.push(...n);
          h.form.push(...form);
        }
        h.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
    };
    /** A flat piece lying on the ground: a list of [x, z] round its edge. */
    const flat = (h, ring, y, form) => {
      const o = h.pos.length / 3;
      for (const [x, z] of ring) {
        h.pos.push(x, y, z);
        h.nor.push(0, 1, 0);
        h.form.push(...form);
      }
      for (let i = 2; i < ring.length; i++) h.idx.push(o, o + i - 1, o + i);
    };
    const make = (part, h, to = group) => land.mesh(part, h.pos, h.nor, h.idx, h.form, to);

    // ================================================================ country
    land.disc(group);
    land.hills(group);
    const TREES = [
      // a loose line behind the far long side, clumps at the ends, open towards the evening sun
      [-34, -27, 2.1], [-27, -31, 2.5], [-13, -29, 1.9], [-3, -34, 2.5], [9, -30, 2.2], [21, -28, 2.6], [30, -33, 2.2], [38, -25, 2.4],
      [46, -12, 2.5], [50, 3, 2.2], [47, 16, 2.6], [41, 27, 2.1], [-48, -14, 2.5], [-53, 5, 2.3], [-47, 21, 2.6], [-36, 33, 2.2],
      [-14, 37, 2.4], [6, 42, 2.6], [23, 35, 2.2], [-22, -48, 2.6], [15, -50, 2.6], [58, -30, 2.7], [-62, -28, 2.7], [62, 26, 2.7], [-60, 34, 2.7], [-4, 60, 2.7], [35, 55, 2.7],
    ];
    land.trees(TREES, group);
    // grass thins out away from the ring, and keeps clear of the sand
    land.grass(3400, () => {
      for (;;) {
        const out = 0.2 + 13 * rnd() ** 2.1;
        const [a, b] = [L + out, W + out];
        const t = rnd() * (a + b) * 2;
        const p = t < a * 2 ? [t - a, rnd() < 0.5 ? b : -b] : [rnd() < 0.5 ? a : -a, (t - a * 2) - b];
        p[0] += span(-0.3, 0.3);
        p[1] += span(-0.3, 0.3);
        if (Math.abs(p[0]) > L + EDGE || Math.abs(p[1]) > W + EDGE) return p;
      }
    }, group);

    // ================================================================ sand
    {
      const h = heap();
      const [X, Z] = [L + EDGE, W + EDGE];
      const [n, m] = [84, 48];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
        const x = -X + (2 * X * i) / n;
        const z = -Z + (2 * Z * j) / m;
        // the worn track: how far this is from the line round the ring
        const qx = Math.abs(x) - (L - RING.inset - RING.corner);
        const qz = Math.abs(z) - (W - RING.inset - RING.corner);
        const d = Math.abs(Math.hypot(Math.max(0, qx), Math.max(0, qz)) + Math.min(0, Math.max(qx, qz)) - RING.corner);
        h.pos.push(x, 0.006, z);
        h.nor.push(0, 1, 0);
        h.form.push(1, Math.max(0, 1 - (d / 1.15) ** 2) * 0.75);
        if (i < n && j < m) {
          const o = i * (m + 1) + j;
          h.idx.push(o, o + 1, o + m + 1, o + 1, o + m + 2, o + m + 1);
        }
      }
      make('sand', h);
    }

    // ================================================================ fence, letters and tubs of flowers
    const wood = heap();
    const shadeIn = heap(); // shade on the sand, and on the grass
    const shadeOut = heap();
    /** Shade of an upright thing on a stretch of ground from a to b, between two heights. */
    const shade = (a, b, low, high, thick = 0.05) => {
      const inside = ([x, z]) => Math.abs(x) < L + EDGE && Math.abs(z) < W + EDGE;
      const at = (p, y) => [p[0] + SHADE[0] * y, p[1] + SHADE[1] * y];
      const ring = [at(a, low), at(b, low), at(b, high), at(a, high)];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02) {
        // a post: a thin strip along its shadow
        const [nx, nz] = [SHADE[1], -SHADE[0]].map((v) => (v / Math.hypot(...SHADE)) * thick);
        ring.splice(0, 4, [ring[0][0] - nx, ring[0][1] - nz], [ring[0][0] + nx, ring[0][1] + nz], [ring[2][0] + nx, ring[2][1] + nz], [ring[2][0] - nx, ring[2][1] - nz]);
      }
      flat(inside(at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], (low + high) / 2)) ? shadeIn : shadeOut, ring, 0.011, [0, 0]);
    };
    const RAILS = [[0.5, 0.13], [0.84, 0.13], [1.18, 0.13]];
    const sides = [[[-L, -W], [L, -W], 20], [[-L, W], [L, W], 20], [[-L, -W], [-L, W], 10], [[L, -W], [L, W], 10]];
    for (const [a, b, n] of sides) {
      const along = a[0] !== b[0];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const size = along ? b[0] - a[0] : b[1] - a[1];
      for (const [y, t] of RAILS) {
        box(wood, [mid[0], y, mid[1]], along ? [size, t, 0.035] : [0.035, t, size]);
        shade(a, b, y - t / 2, y + t / 2);
      }
      for (let i = 0; i <= n; i++) {
        const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
        box(wood, [p[0], 0.66, p[1]], [0.11, 1.32, 0.11]);
        shade(p, p, 0, 1.32, 0.055);
      }
    }
    // the letters, one picture for all of them
    {
      const names = Object.keys(LETTERS);
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 512;
      const pen = c.getContext('2d');
      pen.fillStyle = '#f4eddd';
      pen.fillRect(0, 0, 1024, 512);
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      names.forEach((name, i) => {
        const [x, y] = [(i % 4) * 256, Math.floor(i / 4) * 256];
        pen.strokeStyle = '#2f5a52';
        pen.lineWidth = 12;
        pen.strokeRect(x + 14, y + 14, 228, 228);
        pen.fillStyle = '#2b2320';
        pen.font = '900 190px "Hoof Display", Georgia, serif';
        pen.fillText(name, x + 128, y + 138);
      });
      paint.signs(c);
      const h = heap();
      const tubs = heap();
      const leaves = [];
      names.forEach((name, i) => {
        const [x, z] = LETTERS[name];
        const end = Math.abs(x) === L;
        const n = end ? [-Math.sign(x), 0] : [0, -Math.sign(z)]; // into the ring
        const r = [n[1], -n[0]]; // to the right of someone who reads it
        const at = [x + n[0] * 0.09, z + n[1] * 0.09];
        const [u, v] = [(i % 4) / 4, 1 - Math.floor(i / 4) / 2];
        const half = 0.42;
        for (const back of [0, 1]) {
          // read from either side
          const o = h.pos.length / 3;
          const off = back ? -0.2 : 0;
          for (const [p, q] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
            const w = back ? -p : p;
            h.pos.push(at[0] + n[0] * off + r[0] * half * w, 0.98 + q * half * 2, at[1] + n[1] * off + r[1] * half * w);
            h.nor.push(back ? -n[0] : n[0], 0, back ? -n[1] : n[1]);
            h.form.push(u + ((p + 1) / 2) * 0.25, v - 0.5 + q * 0.5);
          }
          h.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        }
        box(wood, [x - n[0] * 0.01, 1.4, z - n[1] * 0.01], end ? [0.15, 0.9, 0.9] : [0.9, 0.9, 0.15]);
        shade([x + r[0] * half, z + r[1] * half], [x - r[0] * half, z - r[1] * half], 0.98, 1.84);
        // a trough of flowers outside the rail
        const out = [x - n[0] * 0.55, z - n[1] * 0.55];
        box(tubs, [out[0], 0.17, out[1]], end ? [0.36, 0.34, 1.5] : [1.5, 0.34, 0.36]);
        for (let j = 0; j < 90; j++) leaves.push([out[0] + r[0] * span(-0.7, 0.7) + n[0] * span(-0.15, 0.15), out[1] + r[1] * span(-0.7, 0.7) + n[1] * span(-0.15, 0.15)]);
      });
      make('sign', h);
      make('post', tubs);
      const blooms = land.grass(leaves.length, (i) => leaves[i], group);
      for (const m of blooms) {
        m.position.y = 0.3;
        m.scale.y = 1.5;
      }
    }
    make('board', wood);
    for (const [x, z, s] of TREES) {
      const at = 2.4 * s;
      const ring = [];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const r = s * (1.35 + 0.18 * Math.sin(i * 2.3 + x) + 0.12 * Math.sin(i * 4.1 + z));
        const [p, q] = [Math.cos(a) * r * 1.5, Math.sin(a) * r];
        const t = Math.atan2(SHADE[1], SHADE[0]);
        ring.push([x + SHADE[0] * at + p * Math.cos(t) - q * Math.sin(t), z + SHADE[1] * at + p * Math.sin(t) + q * Math.cos(t)]);
      }
      // none on the sand: it would hide the line
      if (ring.every(([p, q]) => Math.abs(p) > L + 1 || Math.abs(q) > W + 1)) flat(shadeOut, ring, 0.01, [0, 0]);
    }
    make('sand', shadeIn);
    make('ground', shadeOut);

    // ================================================================ the line to ride
    // Its colour is the gait and the length of its dashes the stride, so what comes next can be read off the ground.
    const line = new THREE.Group();
    group.add(line);
    const DASH = { walk: 0.5, trot: 1.15, canter: 2.1, gallop: 3.2, halt: 0.3 };
    let dashes = null; // { mesh, starts: metres where each dash begins, first index }
    function setTest(test) {
      if (dashes) {
        line.remove(dashes.mesh);
        dashes.mesh.geometry.dispose();
        land.meshes.splice(land.meshes.indexOf(dashes.mesh), 1);
        dashes = null;
      }
      if (!test) return;
      const h = heap();
      const starts = [];
      const strip = (from, to, wide, colour, y) => {
        const n = Math.max(1, Math.ceil((to - from) / 0.4));
        const o = h.pos.length / 3;
        starts.push([from, h.idx.length]);
        for (let i = 0; i <= n; i++) {
          const p = test.path.at(from + ((to - from) * i) / n);
          const [nx, nz] = [-Math.sin(p.h) * wide, -Math.cos(p.h) * wide];
          h.pos.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz);
          for (let j = 0; j < 2; j++) h.nor.push(0, 1, 0), h.form.push(colour, 0);
          if (i < n) h.idx.push(o + i * 2, o + i * 2 + 1, o + i * 2 + 2, o + i * 2 + 1, o + i * 2 + 3, o + i * 2 + 2);
        }
      };
      const colourOf = (gait) => ({ walk: 0, trot: 1, canter: 2, gallop: 3, halt: 4 })[gait];
      let s = 0;
      let bar = 0;
      while (s < test.halt - 0.4) {
        const p = test.paceAt(s);
        const len = DASH[p.gait] * (p.stride > 0 ? 1.7 : p.stride < 0 ? 0.55 : 1);
        const next = test.changes[bar];
        // a bar across the line where the pace changes
        if (next && next.kind === 'change' && next.s < s + len) {
          strip(next.s - 0.13, next.s + 0.13, 1.25, colourOf(next.to), 0.019);
          bar++;
        }
        strip(s, Math.min(s + len, test.halt - 0.2), 0.1, colourOf(p.gait), 0.016);
        s += len + 0.35 + len * 0.28;
      }
      // X: a square to stop in
      for (const [a, b] of [[-1.35, -1.2], [1.2, 1.35]]) strip(test.halt + a, test.halt + b, 0.8, 4, 0.019);
      const X = test.path.at(test.halt);
      for (const side of [-0.8, 0.8]) {
        const c = [X.x - Math.sin(X.h) * side, X.z - Math.cos(X.h) * side];
        const [fx, fz] = [Math.cos(X.h) * 1.35, -Math.sin(X.h) * 1.35];
        const [nx, nz] = [-Math.sin(X.h) * 0.07, -Math.cos(X.h) * 0.07];
        flat(h, [[c[0] - fx - nx, c[1] - fz - nz], [c[0] + fx - nx, c[1] + fz - nz], [c[0] + fx + nx, c[1] + fz + nz], [c[0] - fx + nx, c[1] - fz + nz]], 0.019, [4, 0]);
      }
      const mesh = make('guide', h, line);
      dashes = { mesh, starts, all: h.idx.length };
      paint.scenery([mesh]);
      showLine(0);
    }
    const AHEAD = 34;
    /** Show the line from just behind s to some way ahead. */
    function showLine(s) {
      if (!dashes) return;
      const { starts, all, mesh } = dashes;
      let a = 0;
      while (a < starts.length - 1 && starts[a + 1][0] < s - 1.5) a++;
      let b = a;
      while (b < starts.length && starts[b][0] < s + AHEAD) b++;
      const end = b < starts.length ? starts[b][1] : all;
      mesh.geometry.setDrawRange(starts[a][1], end - starts[a][1]);
      line.visible = end > starts[a][1];
    }

    // ================================================================ hoofprints and flying sand
    const PRINTS = 900;
    const quads = (part, n) => {
      const h = heap();
      for (let i = 0; i < n; i++) flat(h, [[0, 0], [0, 0], [0, 0], [0, 0]], -5, [0, 0]);
      const m = make(part, h);
      m.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
      return m;
    };
    const prints = quads('print', PRINTS);
    {
      const f = prints.geometry.attributes.form;
      for (let i = 0; i < PRINTS; i++) [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], j) => f.setXY(i * 4 + j, a, b));
    }
    let printed = 0;
    const CLODS = 140;
    const clods = quads('clod', CLODS);
    for (let i = 0; i < CLODS * 4; i++) clods.geometry.attributes.form.setXY(i, 1, ((i >> 2) % 5) / 5);
    const flying = Array.from({ length: CLODS }, () => null);
    let thrown = 0;
    const onSand = (x, z) => Math.abs(x) < L + EDGE && Math.abs(z) < W + EDGE;

    function hoof({ x, z, hard, leg }, heading, speed) {
      if (!onSand(x, z)) return;
      const at = prints.geometry.attributes.position;
      const [c, s] = [Math.cos(heading), Math.sin(heading)];
      const [a, b] = [0.078, 0.066];
      const y = 0.013 + (printed % 7) * 0.0003;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([p, q], j) => at.setXYZ(printed * 4 + j, x + c * p * a + s * q * b, y, z - s * p * a + c * q * b));
      printed = (printed + 1) % PRINTS;
      at.needsUpdate = true;
      const n = speed > 7 ? 5 : speed > 4 ? 3 : speed > 2.6 ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const back = speed * span(0.05, 0.4);
        const wide = span(-0.5, 0.5);
        flying[thrown] = { p: [x, 0.03, z], v: [-c * back + s * wide, span(0.8, 1.6 + speed * 0.12), s * back + c * wide], size: span(0.008, 0.02) * (leg[0] === 'H' ? 1.2 : 1), t: 0 };
        thrown = (thrown + 1) % CLODS;
      }
    }
    function step(dt) {
      const at = clods.geometry.attributes.position;
      let any = false;
      flying.forEach((f, i) => {
        if (!f) return;
        any = true;
        f.t += dt;
        f.v[1] -= 9.8 * dt;
        for (let k = 0; k < 3; k++) f.p[k] += f.v[k] * dt;
        const gone = f.p[1] < 0;
        const [x, y, z] = gone ? [0, -5, 0] : f.p;
        const [u, w] = [Math.cos(f.t * 9 + i) * f.size, Math.sin(f.t * 9 + i) * f.size];
        at.setXYZ(i * 4, x - u, y - w, z - w);
        at.setXYZ(i * 4 + 1, x + w, y - u, z + u);
        at.setXYZ(i * 4 + 2, x + u, y + w, z + w);
        at.setXYZ(i * 4 + 3, x - w, y + u, z - u);
        if (gone) flying[i] = null;
      });
      if (any) at.needsUpdate = true;
    }
    /** Rake the ring: no prints left. */
    function rake() {
      const at = prints.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) at.setY(i, -5);
      at.needsUpdate = true;
      printed = 0;
    }

    paint.scenery(land.meshes);
    return { group, meshes: land.meshes, setTest, showLine, hoof, step, rake };
  };
})();
