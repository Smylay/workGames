// Hock and Hoof: the stables, at the C end of the ring. Six boxes in a row with a yard of stone setts in front. Only draws.
//
//   const barn = HockAndHoof.Barn(THREE, arena, paint);
//   barn.names(['Bracken', 'Pewter']);       // on the doors; '' or nothing for an empty box
//   barn.stall(i)                            // where the horse of box i stands outside, and with its head over the door
//   barn.bunting(true)                       // flags along the ring on a show day
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});

  H.Barn = function (THREE, arena, paint) {
    const { land, board } = arena;
    const S = H.Shapes(land);
    const P = H.PAINT;
    const group = new THREE.Group();
    arena.group.add(group);
    const FRONT = 46;
    const BACK = 51.2;
    const HALF = 10.9;
    const EAVE = 2.75;
    const RIDGE = 4.5;
    const MID = (FRONT + BACK) / 2;
    const door = (i) => -8.5 + i * 3.4;
    const WIDE = 1.34;

    const wood = S.heap();
    const box = (at, size, colour, sky = 1) => S.box(wood, at, size, [colour, sky]);
    // ---------------------------------------------------------------- walls: brick below, limewash above
    const wall = (z0, z1, y0, y1) => {
      const [m, w] = [(z0 + z1) / 2, z1 - z0];
      if (y0 < 1) box([FRONT, (y0 + Math.min(1, y1)) / 2, m], [0.22, Math.min(1, y1) - y0, w], P.brick);
      if (y1 > 1) box([FRONT + 0.02, (Math.max(1, y0) + y1) / 2, m], [0.18, y1 - Math.max(1, y0), w], P.white);
    };
    let z = -HALF;
    for (let i = 0; i < 6; i++) {
      wall(z, door(i) - WIDE / 2, 0, EAVE);
      wall(door(i) - WIDE / 2, door(i) + WIDE / 2, 2.32, EAVE);
      z = door(i) + WIDE / 2;
    }
    wall(z, HALF, 0, EAVE);
    box([FRONT - 0.03, 1.02, 0], [0.2, 0.07, HALF * 2], P.stone);
    for (let k = -HALF + 0.25; k < HALF; k += 0.42) if (![0, 1, 2, 3, 4, 5].some((i) => Math.abs(door(i) - k) < WIDE / 2 + 0.12)) box([FRONT - 0.085, 1.88, k], [0.02, 1.65, 0.05], P.pale, 0.9);
    for (const s of [-1, 1]) {
      box([MID, EAVE / 2, s * HALF], [BACK - FRONT, EAVE, 0.2], P.white);
      box([MID, 0.5, s * (HALF + 0.03)], [BACK - FRONT + 0.1, 1, 0.2], P.brick);
      const o = wood.pos.length / 3;
      wood.pos.push(FRONT, EAVE, s * HALF, BACK, EAVE, s * HALF, MID, RIDGE, s * HALF);
      for (let i = 0; i < 3; i++) wood.nor.push(0, 0, s), wood.form.push(P.white, 1);
      wood.idx.push(o, o + 1, o + 2);
      // a round window under the roof
      box([MID, EAVE + 0.62, s * (HALF + 0.02)], [0.8, 0.8, 0.05], P.gloom);
      for (const [a, b] of [[0.86, 0.07], [0.07, 0.86]]) box([MID, EAVE + 0.62, s * (HALF + 0.05)], [a, b, 0.05], P.white);
    }
    box([BACK, EAVE / 2, 0], [0.2, EAVE, HALF * 2], P.white);
    // inside: straw, and the dark
    box([MID, 0.03, 0], [BACK - FRONT - 0.3, 0.06, HALF * 2 - 0.3], P.straw, 0.35);
    box([FRONT + 3.1, EAVE / 2, 0], [0.05, EAVE, HALF * 2 - 0.3], P.gloom, 0.4);
    box([MID, EAVE - 0.03, 0], [BACK - FRONT, 0.05, HALF * 2 - 0.3], P.gloom, 0.4);
    for (let i = 0; i <= 6; i++) box([FRONT + 1.6, EAVE / 2, door(i) - 1.7], [3, EAVE, 0.08], P.gloom, 0.5);

    // ---------------------------------------------------------------- roof, in courses of slate
    for (const s of [-1, 1]) {
      const [x0, y0] = [MID + s * ((BACK - FRONT) / 2 + 0.75), EAVE - 0.42];
      const [dx, dy] = [MID - x0, RIDGE + 0.08 - y0];
      const len = Math.hypot(dx, dy);
      const n = [(-s * -dy) / len, Math.abs(dx) / len, 0];
      const ROWS = 9;
      for (let k = 0; k < ROWS; k++) {
        const [a, b] = [k / ROWS, (k + 1) / ROWS];
        const lift = 0.05;
        const at = (t, up) => [x0 + dx * t + n[0] * up, y0 + dy * t + n[1] * up];
        const [p, q, r] = [at(a, lift), at(b, 0), at(a, 0)];
        const e = HALF + 0.45;
        S.quad(wood, [[p[0], p[1], -e], [q[0], q[1], -e], [q[0], q[1], e], [p[0], p[1], e]], n, [k % 3 === 1 ? P.gloom : P.slate, 1]);
        S.quad(wood, [[r[0], r[1], -e], [p[0], p[1], -e], [p[0], p[1], e], [r[0], r[1], e]], [s, 0, 0], [P.black, 0.6]);
      }
    }
    box([MID, RIDGE + 0.1, 0], [0.34, 0.12, HALF * 2 + 0.95], P.brick);
    for (let k = -HALF; k <= HALF + 0.01; k += HALF / 4) box([FRONT - 0.42, EAVE - 0.24, k], [0.85, 0.09, 0.11], P.dark, 0.7);
    // a clock turret, with a horse for a weathervane
    box([MID, RIDGE + 0.62, 0], [1.05, 1.1, 1.05], P.white);
    box([MID, RIDGE + 1.22, 0], [1.3, 0.1, 1.3], P.slate);
    box([MID, RIDGE + 1.36, 0], [0.9, 0.2, 0.9], P.slate);
    box([MID, RIDGE + 1.55, 0], [0.46, 0.2, 0.46], P.slate);
    S.tube(wood, [MID - 0.53, RIDGE + 0.66, 0], [MID - 0.57, RIDGE + 0.66, 0], 0.36, [[P.yellow, 1]], 16);
    S.tube(wood, [MID - 0.56, RIDGE + 0.66, 0], [MID - 0.59, RIDGE + 0.66, 0], 0.3, [[P.white, 1]], 16);
    box([MID - 0.61, RIDGE + 0.74, 0], [0.02, 0.2, 0.04], P.black);
    box([MID - 0.61, RIDGE + 0.66, 0.07], [0.02, 0.04, 0.17], P.black);
    S.tube(wood, [MID, RIDGE + 1.6, 0], [MID, RIDGE + 2.35, 0], 0.025, [[P.black, 1]]);
    for (const [dy, dz, w, t] of [[2.45, 0, 0.56, 0.17], [2.6, -0.3, 0.13, 0.26], [2.72, -0.4, 0.24, 0.11], [2.27, -0.22, 0.05, 0.24], [2.27, 0.22, 0.05, 0.24], [2.5, 0.33, 0.12, 0.07]]) box([MID, RIDGE + dy - 0.05, dz], [0.03, t, w], P.black);

    // ---------------------------------------------------------------- doors
    const signs = S.heap();
    for (let i = 0; i < 6; i++) {
      const d = door(i);
      for (const s of [-1, 1]) box([FRONT - 0.06, 1.18, d + s * (WIDE / 2 + 0.05)], [0.26, 2.36, 0.11], P.dark);
      box([FRONT - 0.06, 2.38, d], [0.26, 0.13, WIDE + 0.22], P.dark);
      // the lower half is shut
      box([FRONT - 0.1, 0.62, d], [0.07, 1.1, WIDE - 0.06], P.green);
      for (const y of [0.16, 1.08]) box([FRONT - 0.15, y, d], [0.04, 0.12, WIDE - 0.08], P.white);
      box([FRONT - 0.15, 0.5, d], [0.035, 0.1, 1.15], P.white);
      box([FRONT - 0.1, 1.19, d], [0.1, 0.045, WIDE - 0.02], P.black);
      box([FRONT - 0.17, 0.92, d + WIDE / 2 - 0.12], [0.04, 0.05, 0.2], P.black);
      // the upper half is hooked back against the wall
      box([FRONT - 0.13, 1.76, d - WIDE - 0.14], [0.05, 1.05, WIDE - 0.1], P.green);
      for (const y of [1.32, 2.2]) box([FRONT - 0.17, y, d - WIDE - 0.14], [0.03, 0.1, WIDE - 0.14], P.white);
      // its board, for a name
      box([FRONT - 0.17, 0.83, d], [0.04, 0.3, 1.0], P.dark);
      const [u, v] = [(i % 4) / 4, 1 / 6 - Math.floor(i / 4) / 12];
      S.quad(signs, [[FRONT - 0.195, 0.71, d - 0.47], [FRONT - 0.195, 0.71, d + 0.47], [FRONT - 0.195, 0.95, d + 0.47], [FRONT - 0.195, 0.95, d - 0.47]], [-1, 0, 0], [[u, v - 1 / 12], [u + 0.25, v - 1 / 12], [u + 0.25, v], [u, v]]);
      if (i < 5) {
        // a lantern between two doors
        const l = d + 1.02;
        box([FRONT - 0.26, 2.1, l], [0.3, 0.03, 0.03], P.black);
        box([FRONT - 0.38, 1.93, l], [0.15, 0.24, 0.15], P.yellow);
        box([FRONT - 0.38, 2.07, l], [0.2, 0.05, 0.2], P.black);
        box([FRONT - 0.38, 1.79, l], [0.18, 0.04, 0.18], P.black);
      }
    }
    // ---------------------------------------------------------------- odds and ends
    const bale = (x, y, d, turn = 0) => {
      S.box(wood, [x, y + 0.21, d], [0.95, 0.42, 0.48], [P.straw, 1], turn);
      for (const s of [-0.22, 0.22]) S.box(wood, [x + Math.cos(turn) * s, y + 0.21, d - Math.sin(turn) * s], [0.02, 0.43, 0.49], [P.orange, 1], turn);
    };
    bale(45.1, 0, 9.9, 0.1);
    bale(45.15, 0, 10.45, -0.05);
    bale(45.1, 0.42, 10.15, 0.25);
    const bucket = (x, d, colour) => {
      S.tube(wood, [x, 0, d], [x, 0.3, d], 0.15, [[colour, 1]], 10);
      S.tube(wood, [x, 0.27, d], [x, 0.31, d], 0.165, [[P.black, 1]], 10);
    };
    bucket(45.3, door(1) + 1.05, P.blue);
    bucket(45.25, door(3) + 1.0, P.red);
    bucket(45.55, door(3) + 1.3, P.black);
    S.tube(wood, [45.75, 0.02, door(4) - 1.5], [45.86, 1.5, door(4) - 1.42], 0.016, [[P.pale, 1]], 6);
    box([45.73, 0.1, door(4) - 1.5], [0.12, 0.2, 0.4], P.straw);
    // a stone trough with water in it
    const trough = [39.4, 10.9];
    box([trough[0], 0.3, trough[1]], [2.1, 0.6, 0.8], P.stone);
    const pool = S.heap();
    S.flat(pool, [[trough[0] - 0.92, trough[1] - 0.28], [trough[0] + 0.92, trough[1] - 0.28], [trough[0] + 0.92, trough[1] + 0.28], [trough[0] - 0.92, trough[1] + 0.28]], 0.605, [1, 0]);
    // tubs of flowers by the end walls and the doors
    const spots = [[45.35, -10.6], [45.4, door(2) + 1.05], [45.4, door(0) + 1.05], [45.35, 8.95]];
    const leaves = [];
    for (const [x, d] of spots) {
      S.tube(wood, [x, 0, d], [x, 0.34, d], 0.25, [[P.dark, 1], [P.black, 1], [P.dark, 1]], 12);
      for (let j = 0; j < 46; j++) leaves.push([x + land.span(-0.2, 0.2), d + land.span(-0.2, 0.2)]);
    }
    const blooms = land.grass(leaves.length, (i) => leaves[i], group);
    for (const m of blooms) {
      m.position.y = 0.3;
      m.scale.y = 1.7;
    }

    // ---------------------------------------------------------------- the yard itself, and the shade on it
    const paving = S.heap();
    const [X0, X1, Z] = [31.2, FRONT + 0.1, 13.4];
    const n = 14;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n * 2; j++) {
      paving.pos.push(X0 + ((X1 - X0) * i) / n, 0.007, -Z + (Z * j) / n);
      paving.nor.push(0, 1, 0);
      paving.form.push(1, 0);
      if (i < n && j < n * 2) {
        const o = i * (n * 2 + 1) + j;
        paving.idx.push(o, o + 1, o + n * 2 + 1, o + 1, o + n * 2 + 2, o + n * 2 + 1);
      }
    }
    const shade = S.heap();
    const cast = (h, x0, x1, z0, z1, high) => {
      const [sx, sz] = [S.SHADE[0] * high, S.SHADE[1] * high];
      S.flat(h, [[x0, z1], [x0, z0], [x0 + sx, z0 + sz], [x1 + sx, z0 + sz], [x1 + sx, z1 + sz], [x1, z1]], 0.011, [0, 0]);
    };
    cast(shade, trough[0] - 1.05, trough[0] + 1.05, trough[1] - 0.4, trough[1] + 0.4, 0.6);
    for (const [x, d] of [...spots, [45.3, door(1) + 1.05], [45.25, door(3) + 1]]) cast(shade, x - 0.2, x + 0.2, d - 0.2, d + 0.2, 0.34);
    cast(shade, 44.6, 45.6, 9.6, 10.7, 0.7);
    const far = S.heap();
    S.flat(far, [[FRONT, -HALF], [FRONT + 4.2, -HALF - 3.4], [BACK + 6.2, -HALF - 3.4], [BACK + 6.2, HALF - 3.4], [BACK, HALF], [BACK, -HALF]], 0.012, [0, 0]);

    const meshes = [S.make('wood', wood, group), S.make('sign', signs, group)];
    for (const m of meshes) m.casts = true;
    S.make('setts', paving, group);
    S.make('setts', shade, group);
    S.make('ground', far, group);
    S.make('water', pool, group);

    // ---------------------------------------------------------------- flags for a show
    const flags = S.heap();
    const { long: L, wide: W } = H.RING;
    const COLOURS = [P.red, P.white, P.teal, P.yellow, P.white, P.blue];
    let flown = 0;
    for (const [ax, az, bx, bz, posts] of [[-L, -W, L, -W, 10], [-L, -W, -L, W, 5]]) {
      const len = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
      const gap = len / posts;
      for (let i = 0; i <= posts; i++) S.tube(flags, [ax + ux * gap * i, 1.3, az + uz * gap * i], [ax + ux * gap * i, 2.7, az + uz * gap * i], 0.03, [[P.white, 1]], 6);
      for (let i = 0; i < posts; i++) for (let k = 0; k < 11; k++) {
        const t = (k + 0.5) / 11;
        const at = gap * (i + t);
        const y = 2.66 - 4 * t * (1 - t) * 0.42;
        const o = flags.pos.length / 3;
        for (const [p, q] of [[-0.19, 0], [0.19, 0], [0, -0.42]]) {
          flags.pos.push(ax + ux * (at + p), y + q, az + uz * (at + p));
          flags.nor.push(-uz * 0.8 - 0.3, 0.2, ux * 0.8 + 0.3);
          flags.form.push(COLOURS[flown % COLOURS.length], 1);
        }
        flown++;
        flags.idx.push(o, o + 1, o + 2);
      }
    }
    const show = S.make('wood', flags, group);
    show.visible = false;

    let written = null;
    /** Write names on the doors. */
    function names(list) {
      if (list.join('|') === written) return;
      written = list.join('|');
      const { pen, picture } = board;
      for (let i = 0; i < 8; i++) {
        const [x, y] = [(i % 4) * 256, 1280 + Math.floor(i / 4) * 128];
        pen.fillStyle = '#f1e6cf';
        pen.fillRect(x, y, 256, 128);
        if (!list[i]) continue;
        pen.fillStyle = '#2b2320';
        let size = 64;
        do pen.font = `900 ${size}px "Hoof Display", Georgia, serif`;
        while (pen.measureText(list[i]).width > 232 && (size -= 4) > 20);
        pen.fillText(list[i], x + 128, y + 70);
      }
      picture.needsUpdate = true;
    }
    names([]);
    paint.scenery(land.meshes.filter((m) => !m.material || !m.material.uniforms));
    return {
      group, names,
      bunting: (on) => (show.visible = on),
      stall: (i) => ({ out: { x: 41.9, z: door(i) + 0.35, h: 2.05 }, in: { x: FRONT + 0.78, z: door(i), h: Math.PI } }),
    };
  };
})();
