// Hock and Hoof: the fences as they are seen, poles that come down, and the marks on the sand that show the strides left.
// Only draws: the rules are in course.js.
//
//   const jumps = HockAndHoof.Jumps(THREE, arena, paint);
//   jumps.set(course);             // or null: an empty ring
//   jumps.knock(i, way);           // the top of fence i comes down, pushed the way the horse was going
//   jumps.sight(sight, at);        // the strides to the next fence (see course.js), or null
//   jumps.step(dt);
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});

  H.Jumps = function (THREE, arena, paint) {
    const { land } = arena;
    const S = H.Shapes(land);
    const P = H.PAINT;
    const group = new THREE.Group();
    arena.group.add(group);
    const half = H.POLE / 2;
    const R = 0.055;
    const LOOKS = [[P.red, P.white], [P.blue, P.white], [P.green, P.white], [P.yellow, P.blue]];
    let made = [];
    let tops = []; // what can fall: { fence, mesh, home, shade: first vertex, … }
    let shades = null;

    /** A place by a fence: metres past it, metres to its left, height. */
    const at = (f, a, c, y = 0) => [f.x + Math.cos(f.turn) * a - Math.sin(f.turn) * c, y, f.z - Math.sin(f.turn) * a - Math.cos(f.turn) * c];
    const ground = (f, a, c) => {
      const p = at(f, a, c);
      return [p[0], p[2]];
    };
    const bands = ([one, two], n = 7) => Array.from({ length: n }, (_, i) => [i % 2 ? two : one, 1]);

    function set(course) {
      for (const m of made) S.drop(m);
      for (const t of tops) S.drop(t.mesh);
      if (shades) S.drop(shades.mesh);
      made = [];
      tops = [];
      shades = null;
      marks.visible = false;
      if (!course) return;
      const wood = S.heap();
      const signs = S.heap();
      const leaf = S.heap();
      const still = S.heap(); // shade of what cannot fall
      const loose = S.heap(); // and of what can: moved when it does
      const cast = (h, f, a, c0, c1, low, high) => S.flat(h, S.shadeRing(ground(f, a, c0), ground(f, a, c1), low, high), 0.0125, [0, 0]);
      const top = (i, f, h, a, y, tilt = 0) => {
        const mesh = S.make('wood', h, group);
        mesh.position.set(...at(f, a, 0, y));
        mesh.rotation.set(tilt, f.turn, 0, 'YXZ');
        const shade = loose.pos.length / 3;
        cast(loose, f, a, -half, half, y - 0.05, y + 0.05);
        if (tilt) {
          // a pole on a slant: its two ends are at two heights
          const d = Math.tan(tilt) * half;
          const [p, q] = [ground(f, a, half), ground(f, a, -half)];
          [[p, y - d], [q, y + d], [q, y + d + 0.1], [p, y - d + 0.1]].forEach(([g, e], k) => {
            loose.pos[(shade + k) * 3] = g[0] + S.SHADE[0] * e;
            loose.pos[(shade + k) * 3 + 2] = g[1] + S.SHADE[1] * e;
          });
        }
        tops.push({ fence: i, f, mesh, a, y, tilt, shade, home: [mesh.position.clone(), mesh.rotation.clone()], keep: loose.pos.slice(shade * 3, shade * 3 + 12), fall: null });
      };
      /** A pole that cannot fall. */
      const fixed = (f, a, y, look) => {
        S.tube(wood, at(f, a, half, y), at(f, a, -half, y), R, bands(look));
        cast(still, f, a, -half, half, y - R, y + R);
      };
      const pole = (look) => {
        const h = S.heap();
        S.tube(h, [0, 0, -half], [0, 0, half], R, bands(look));
        return h;
      };
      const stands = (f, a, tall, look) => {
        for (const s of [-1, 1]) {
          const c = s * (half + 0.06);
          const out = s * (half + H.HALF_FENCE - half - 0.06);
          S.box(wood, at(f, a, c, tall / 2), [0.1, tall, 0.1], [look[1], 1], f.turn);
          S.box(wood, at(f, a, out, tall * 0.41), [0.08, tall * 0.82, 0.08], [look[1], 1], f.turn);
          for (const y of [0.18, 0.42, 0.66].map((k) => k * tall)) S.box(wood, at(f, a, (c + out) / 2, y), [0.05, 0.1, Math.abs(out - c)], [look[0], 1], f.turn);
          for (const p of [c, out]) S.box(wood, at(f, a, p, 0.05), [0.5, 0.08, 0.09], [look[1], 1], f.turn);
          cast(still, f, a, c, c, 0, tall);
          cast(still, f, a, out, out, 0, tall * 0.82);
          for (const y of [0.18, 0.42, 0.66].map((k) => k * tall)) cast(still, f, a, c, out, y - 0.05, y + 0.05);
          // a red flag on the right, a white one on the left, for someone coming the right way
          S.box(wood, at(f, a + 0.02, c - s * 0.02, tall + 0.16), [0.02, 0.32, 0.03], [P.dark, 1], f.turn);
          S.box(wood, at(f, a, c + s * 0.13, tall + 0.24), [0.02, 0.17, 0.26], [s > 0 ? P.white : P.red, 1], f.turn);
        }
      };
      const bush = (f, a, c, r) => {
        S.box(wood, at(f, a, c, 0.11), [0.24, 0.22, 0.24], [P.orange, 1], f.turn);
        const [x, , z] = at(f, a, c);
        const o = leaf.pos.length / 3;
        const [n, m] = [9, 6];
        for (let i = 0; i <= m; i++) for (let j = 0; j < n; j++) {
          const [u, v] = [(i / m) * Math.PI, (j / n) * Math.PI * 2 + i];
          const q = [Math.sin(u) * Math.cos(v), Math.cos(u), Math.sin(u) * Math.sin(v)];
          const k = r * (0.86 + 0.28 * land.rnd());
          leaf.pos.push(x + q[0] * k, 0.24 + r * 0.8 + q[1] * k, z + q[2] * k);
          leaf.nor.push(...q);
          leaf.form.push(1, 0);
          if (i < m) leaf.idx.push(o + i * n + j, o + i * n + ((j + 1) % n), o + (i + 1) * n + j, o + i * n + ((j + 1) % n), o + (i + 1) * n + ((j + 1) % n), o + (i + 1) * n + j);
        }
        cast(still, f, a, c - r * 0.6, c + r * 0.6, 0, 0.3 + r * 1.6);
      };
      const number = (f, i) => {
        // on a stake by the right-hand stand, turned to the horse
        const [a, c] = [-0.75, -(half + 0.5)];
        S.box(wood, at(f, a + 0.03, c, 0.45), [0.05, 0.9, 0.05], [P.dark, 1], f.turn);
        const cell = 8 + i;
        const [u, v] = [(cell % 4) / 4, 1 - Math.floor(cell / 4) / 6];
        const o = signs.pos.length / 3;
        for (const [p, q] of [[1, 0], [-1, 0], [-1, 1], [1, 1]]) {
          signs.pos.push(...at(f, a, c + p * 0.27, 0.62 + q * 0.54));
          signs.nor.push(-Math.cos(f.turn), 0, Math.sin(f.turn));
          signs.form.push(u + (1 - p) / 8, v - 1 / 6 + q / 6);
        }
        signs.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        S.box(wood, at(f, a + 0.03, c, 0.89), [0.04, 0.62, 0.62], [P.dark, 1], f.turn);
        cast(still, f, a, c - 0.27, c + 0.27, 0.62, 1.16);
      };

      course.fences.forEach((f, i) => {
        const look = LOOKS[(f.look || 0) % LOOKS.length];
        const spread = H.FENCES[f.type].spread(f.h);
        const tall = Math.max(1.05, f.h + 0.32);
        const [front, back] = [-spread / 2, spread / 2];
        if (f.type !== 'wall') stands(f, front, tall, look);
        else stands(f, 0, tall, look);
        if (f.type === 'cross') {
          const tilt = Math.atan((f.h - 0.12) / half);
          top(i, f, pole(look), -0.07, f.h, tilt);
          top(i, f, pole(look), 0.07, f.h, -tilt);
        } else if (f.type === 'upright' || f.type === 'water') {
          for (let y = f.h - 0.27; y > 0.12; y -= 0.27) fixed(f, 0, y, look);
          top(i, f, pole(look), 0, f.h);
          if (f.type === 'water') {
            const c = [[-0.75, -1.55], [0.75, -1.55], [0.75, 1.55], [-0.75, 1.55]].map(([a, b]) => ground(f, a, b));
            S.flat(wood, c, 0.05, [P.blue, 1]);
            for (const [a, b, l, w] of [[-0.78, 0, 0.1, 3.2], [0.78, 0, 0.1, 3.2], [0, -1.58, 1.6, 0.1], [0, 1.58, 1.6, 0.1]]) S.box(wood, at(f, a, b, 0.05), [l, 0.1, w], [P.white, 1], f.turn);
          }
        } else if (f.type === 'planks') {
          const plank = () => {
            const h = S.heap();
            for (let k = 0; k < 5; k++) S.box(h, [0, 0, (k - 2) * (H.POLE / 5)], [0.035, 0.2, H.POLE / 5], [look[k % 2], 1]);
            return h;
          };
          for (let y = f.h - 0.1 - 0.29; y > 0.1; y -= 0.29) {
            for (let k = 0; k < 5; k++) S.box(wood, at(f, 0, (k - 2) * (H.POLE / 5), y), [0.035, 0.2, H.POLE / 5], [look[(k + 1) % 2], 1], f.turn);
            cast(still, f, 0, -half, half, y - 0.1, y + 0.1);
          }
          top(i, f, plank(), 0, f.h - 0.1);
        } else if (f.type === 'gate') {
          const h = S.heap();
          const deep = Math.min(0.62, f.h - 0.2);
          for (const y of [-0.04, -deep]) S.box(h, [0, y, 0], [0.05, 0.08, H.POLE], [P.white, 1]);
          for (let k = 0; k <= 12; k++) S.box(h, [0, -deep / 2, (k / 12 - 0.5) * (H.POLE - 0.08)], [0.035, deep, 0.07], [k % 6 ? P.white : look[0], 1]);
          top(i, f, h, 0, f.h);
          fixed(f, 0, 0.16, look);
        } else if (f.type === 'wall') {
          const body = f.h - 0.16;
          S.box(wood, at(f, 0, 0, body / 2), [0.36, body, H.POLE - 0.1], [P.brick, 1], f.turn);
          for (let y = 0.16; y < body; y += 0.16) for (const s of [-1, 1]) S.box(wood, at(f, s * 0.181, 0, y), [0.006, 0.014, H.POLE - 0.1], [P.stone, 1], f.turn);
          for (const a of [-0.18, 0.18]) cast(still, f, a, -half, half, 0, body);
          const h = S.heap();
          for (let k = 0; k < 6; k++) S.box(h, [0, 0, (k - 2.5) * (H.POLE / 6)], [0.42, 0.15, H.POLE / 6 - 0.02], [k % 2 ? P.white : P.brick, 1]);
          top(i, f, h, 0, f.h - 0.08);
        } else {
          stands(f, back, tall, look);
          for (let y = f.h - 0.32; y > 0.12; y -= 0.27) fixed(f, front, y, look);
          fixed(f, front, f.h - 0.05, look);
          top(i, f, pole(look), back, f.h);
        }
        bush(f, -0.25, half + 0.95, 0.24);
        bush(f, 0.3, -half - 0.95, 0.2);
        number(f, i);
      });
      for (const [part, h] of [['wood', wood], ['sign', signs], ['leaf', leaf], ['sand', still]]) if (h.idx.length) made.push(S.make(part, h, group));
      shades = { mesh: S.make('sand', loose, group) };
      paint.scenery([...made, shades.mesh, ...tops.map((t) => t.mesh)]);
    }

    /** Put back everything that fell. */
    function mend() {
      for (const t of tops) {
        t.mesh.position.copy(t.home[0]);
        t.mesh.rotation.copy(t.home[1]);
        t.fall = null;
        shades.mesh.geometry.attributes.position.array.set(t.keep, t.shade * 3);
      }
      if (shades) shades.mesh.geometry.attributes.position.needsUpdate = true;
    }

    function knock(i, way = 1) {
      const t = tops.filter((q) => q.fence === i).pop();
      if (!t || t.fall) return;
      t.fall = { v: [way * 1.7, 0.5], tilt: 0.5 + land.rnd() * 0.8, side: land.rnd() < 0.5 ? 1 : -1, yaw: (land.rnd() - 0.5) * 0.9, bounced: 0, t: 0 };
    }

    // ---------------------------------------------------------------- marks on the sand
    const MARKS = 9;
    const heap = S.heap();
    for (let i = 0; i < MARKS; i++) S.flat(heap, [[0, 0], [0, 0], [0, 0], [0, 0]], 0.021, [7, 0]);
    const marks = S.make('guide', heap, group);
    marks.visible = false;
    /**
     * Where the next strides will fall, and a bar where the horse should leave the ground. The last stride falls short of
     * the bar when the horse will take off too far away, and past it when it will get too close.
     */
    function sight(s, where) {
      marks.visible = !!s;
      if (!s) return;
      const pos = marks.geometry.attributes.position;
      const form = marks.geometry.attributes.form;
      let n = 0;
      const bar = (back, long, wide, colour) => {
        // back: metres before the fence
        if (n >= MARKS) return;
        const p = where(back);
        const [c, q] = [Math.cos(p.h), Math.sin(p.h)];
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => {
          pos.setXYZ(n * 4 + k, p.x + c * a * long - q * b * wide, 0.021 + n * 0.0004, p.z - q * a * long - c * b * wide);
          form.setXY(n * 4 + k, colour, 0);
        });
        n++;
      };
      const good = !s.cantering || s.ok;
      bar(s.off, 0.11, 1.15, good ? 5 : 6);
      if (s.cantering) {
        const first = s.d - (s.n % 1 || 1) * s.stride;
        for (let d = first, k = 0; k < 6 && d > s.off - s.stride * 0.75; d -= s.stride, k++) bar(d, 0.07, 0.62, 7);
      }
      for (; n < MARKS; n++) for (let k = 0; k < 4; k++) pos.setXYZ(n * 4 + k, 0, -5, 0);
      pos.needsUpdate = form.needsUpdate = true;
    }

    function step(dt) {
      for (const t of tops) {
        const F = t.fall;
        if (!F || F.still) continue;
        F.t += dt;
        F.v[1] -= 9.8 * dt;
        const m = t.mesh;
        const low = t.f.type === 'gate' ? 0.03 : 0.055;
        m.position.x += Math.cos(t.f.turn) * F.v[0] * dt;
        m.position.z -= Math.sin(t.f.turn) * F.v[0] * dt;
        m.position.y += F.v[1] * dt;
        // one end drops first, then the other follows
        const lean = Math.min(1, F.t / 0.25) * F.tilt * F.side * Math.max(0, Math.min(1, (m.position.y - low) / 0.5));
        m.rotation.x = lean * 0.35;
        m.rotation.y = t.f.turn + F.yaw * Math.min(1, F.t / 0.7);
        if (t.f.type === 'gate' || t.f.type === 'planks') m.rotation.z = -Math.min(1, F.t / 0.5) * 1.5 * Math.sign(F.v[0] || 1);
        if (m.position.y < low) {
          m.position.y = low;
          if (F.bounced++ < 2 && F.v[1] < -0.8) (F.v[1] *= -0.28), (F.v[0] *= 0.45);
          else {
            F.still = true;
            m.rotation.x = 0;
          }
        }
        const pos = shades.mesh.geometry.attributes.position;
        const y = m.position.y;
        const [c, s] = [Math.cos(m.rotation.y), Math.sin(m.rotation.y)];
        [[1, -0.06], [-1, -0.06], [-1, 0.06], [1, 0.06]].forEach(([e, w], k) => pos.setXYZ(t.shade + k, m.position.x - s * e * half + c * w + S.SHADE[0] * y, 0.0125, m.position.z - c * e * half - s * w + S.SHADE[1] * y));
        pos.needsUpdate = true;
      }
    }
    paint.scenery([marks]);
    return { group, set, mend, knock, sight, step, get fallen() { return tops.filter((t) => t.fall).length; } };
  };
})();
