// The rough horse and rider for the look proposals: loads mesh.js, makes the joints, poses them,
// and moves the loose parts (mane, tail, the rider's hair, reins, stirrup leathers).
// It knows nothing about how things are painted: every mesh carries a `part` name for that.
(function () {
  'use strict';
  const DEG = Math.PI / 180;

  window.HorseRig = function (THREE, { style = {} } = {}) {
    const V3 = THREE.Vector3;
    const data = window.HORSE_MESH;
    const warp = style.warp || ((x, y, z) => [x, y, z]);
    const RIDER = new Set(['face', 'hands', 'shirt', 'vest', 'breeches', 'boots', 'cap']);
    const group = new THREE.Group();
    const meshes = [];

    // ------------------------------------------------------------ joints, with left twins added
    const bones = [];
    const byName = {};
    const bind = {};
    const twin = data.bones.map((b, i) => i);
    const addBone = (name, parent, x, y, z) => {
      const b = new THREE.Bone();
      b.name = name;
      bind[name] = new V3(x, y, z);
      const p = parent ? bind[parent] : new V3();
      b.position.set(x - p.x, y - p.y, z - p.z);
      if (parent) byName[parent].add(b);
      byName[name] = b;
      bones.push(b);
      return bones.length - 1;
    };
    for (const [n, p, x, y, z] of data.bones) addBone(n, p, x, y, z);
    data.bones.forEach(([n, p, x, y, z], i) => {
      if (n.endsWith('R')) twin[i] = addBone(n.slice(0, -1) + 'L', p.endsWith('R') ? p.slice(0, -1) + 'L' : p, x, y, -z);
    });
    group.add(byName.hips);
    group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const index = Object.fromEntries(bones.map((b, i) => [b.name, i]));

    // ------------------------------------------------------------ meshes
    const raw = (b64) => {
      const s = atob(b64);
      const a = new Uint8Array(s.length);
      for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
      return a.buffer;
    };
    function geometry(part, name) {
      const n = part.n;
      const dv = new DataView(raw(part.v));
      const pos = new Float32Array(n * 6);
      const raw0 = new Float32Array(n * 6); // where the point was before the warp: markings are painted by this
      const nor = new Float32Array(n * 6);
      const form = new Float32Array(n * 4); // hollows, folds
      const si = new Uint8Array(n * 8);
      const sw = new Float32Array(n * 8);
      for (let i = 0; i < n; i++) {
        const o = i * 20;
        for (let m = 0; m < 2; m++) {
          const j = i + m * n;
          for (let k = 0; k < 3; k++) {
            const f = m && k === 2 ? -1 : 1;
            nor[j * 3 + k] = (dv.getInt8(o + 6 + k) / 127) * f;
          }
          const q = [0, 2, 4].map((k) => dv.getInt16(o + k, true) / 10000);
          const [x, y, z] = warp(q[0], q[1], q[2], RIDER.has(name));
          pos.set([x, y, m ? -z : z], j * 3);
          raw0.set([q[0], q[1], m ? -q[2] : q[2]], j * 3);
          form[j * 2] = dv.getUint8(o + 9) / 255;
          form[j * 2 + 1] = dv.getUint8(o + 10) / 255;
          for (let k = 0; k < 4; k++) {
            const b = dv.getUint8(o + 12 + k);
            si[j * 4 + k] = m ? twin[b] : b;
            sw[j * 4 + k] = dv.getUint8(o + 16 + k) / 255;
          }
        }
      }
      const t = new Uint16Array(raw(part.t));
      const mid = new Uint16Array(raw(part.m));
      const idx = [];
      for (let i = 0; i < t.length; i += 3) idx.push(t[i], t[i + 1], t[i + 2], t[i] + n, t[i + 2] + n, t[i + 1] + n);
      for (let i = 0; i < mid.length; i++) idx.push(mid[i]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('built', new THREE.BufferAttribute(raw0, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('form', new THREE.BufferAttribute(form, 2));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      g.setIndex(idx);
      return g;
    }
    for (const name in data.parts) {
      const m = new THREE.SkinnedMesh(geometry(data.parts[name], name));
      m.frustumCulled = false;
      m.part = name;
      m.bind(skeleton, new THREE.Matrix4());
      group.add(m);
      meshes.push(m);
    }

    // ------------------------------------------------------------ joints: everything is set in world terms
    const A = JSON.parse(JSON.stringify(data.anchors));
    if (style.warp) {
      for (const k of ['eye', 'nostril', 'bit', 'ear']) A[k] = warp(...A[k], false);
      for (const k of ['mane', 'tail']) for (const a of A[k]) a.p = warp(...a.p, false);
      for (const a of A.scalp) a.p = warp(...a.p, true);
    }
    const Z = new V3(0, 0, 1);
    const Y = new V3(0, 1, 0);
    const Wq = {};
    const Wp = {};
    for (const b of bones) {
      Wq[b.name] = new THREE.Quaternion();
      Wp[b.name] = bind[b.name].clone();
    }
    const tq = new THREE.Quaternion();
    const parentOf = (n) => byName[n].parent && byName[n].parent.isBone ? byName[n].parent.name : null;
    const rest = {};
    for (const b of bones) rest[b.name] = b.position.clone();
    /** Turn a joint to a world rotation (identity is the way it was built), then place it. */
    function put(name, q, shift) {
      const b = byName[name];
      const p = parentOf(name);
      Wq[name].copy(q);
      if (p) {
        b.position.copy(rest[name]);
        if (shift) b.position.add(shift);
        b.quaternion.copy(tq.copy(Wq[p]).invert()).multiply(q);
        Wp[name].copy(b.position).applyQuaternion(Wq[p]).add(Wp[p]);
      } else {
        b.position.copy(rest[name]).add(shift || new V3());
        b.quaternion.copy(q);
        Wp[name].copy(b.position);
      }
    }
    const pitch = (deg, yaw = 0) => {
      const q = new THREE.Quaternion().setFromAxisAngle(Z, deg * DEG);
      return yaw ? new THREE.Quaternion().setFromAxisAngle(Y, yaw * DEG).multiply(q) : q;
    };
    /** A point given in build space, carried by a joint. */
    const carry = (name, p, out = new V3()) => out.copy(p).sub(bind[name]).applyQuaternion(Wq[name]).add(Wp[name]);
    const angleOf = (a, b) => Math.atan2(bind[b].x - bind[a].x, bind[a].y - bind[b].y) / DEG;
    const FRONT = ['arm', 'fore', 'cannon', 'pastern', 'hoof'];
    const HIND = ['thigh', 'gaskin', 'hcannon', 'hpastern', 'hhoof'];
    const own = {};
    for (const L of [FRONT, HIND]) L.forEach((n, i) => (own[n] = L[i + 1] ? angleOf(n + 'R', L[i + 1] + 'R') : 17));

    const basis = (dir, pole) => {
      const x = dir.clone().normalize();
      const z = new V3().crossVectors(x, pole).normalize();
      const y = new V3().crossVectors(z, x);
      return new THREE.Matrix4().makeBasis(x, y, z);
    };
    /** Bend upper + lower so that `end` reaches the target; the joint between them points at `pole`. */
    function reach(upper, lower, end, target, pole) {
      put(upper, Wq[upper].clone()); // its parent has moved, so find where it is now
      const a = Wp[upper].clone();
      const l1 = bind[upper].distanceTo(bind[lower]);
      const l2 = bind[lower].distanceTo(bind[end]);
      const d = target.clone().sub(a);
      const len = Math.min(d.length(), (l1 + l2) * 0.998);
      d.normalize();
      const c = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len);
      const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
      const mid = d.clone().multiplyScalar(c * l1).addScaledVector(side, Math.sqrt(Math.max(0, 1 - c * c)) * l1);
      const low = d.clone().multiplyScalar(len).sub(mid);
      const bu = bind[lower].clone().sub(bind[upper]);
      const bl = bind[end].clone().sub(bind[lower]);
      const bn = bu.clone().normalize().sub(bl.clone().normalize()); // which way the joint points when built
      const turn = (dir, was) => new THREE.Quaternion().setFromRotationMatrix(basis(dir, side).multiply(basis(was, bn).transpose()));
      put(upper, turn(mid, bu));
      put(lower, turn(low, bl));
    }

    /**
     * pose: at [x, y], pitch, loin, back, chest (degrees added along the spine), neck1, neck2, head (world tilt,
     * up is positive), yaw [neck1, neck2, head], dock, FR FL HR HL (five world angles each, 0 hangs
     * straight down, forward is positive), and rider { rise, pelvis, waist, ribs, neck, head, look, hands, feet, toe }.
     */
    function pose(p) {
      const yaw = p.yaw || [0, 0, 0];
      put('hips', pitch(p.pitch || 0), new V3(p.at[0], p.at[1], 0));
      const s1 = (p.pitch || 0) + (p.loin || 0);
      const s2 = s1 + (p.back || 0);
      const s3 = s2 + (p.chest || 0);
      put('loin', pitch(s1));
      put('back', pitch(s2));
      put('chest', pitch(s3));
      put('neck1', pitch(p.neck1, yaw[0]));
      put('neck2', pitch(p.neck2, yaw[1]));
      put('head', pitch(p.head, yaw[2]));
      put('dock', pitch(p.dock || 0));
      for (const s of ['R', 'L']) {
        const f = p['F' + s];
        put('shoulder' + s, pitch(s3 + (f[0] - own.arm) * 0.22));
        FRONT.forEach((n, i) => put(n + s, pitch(f[i] - own[n])));
        const h = p['H' + s];
        HIND.forEach((n, i) => put(n + s, pitch(h[i] - own[n])));
      }
      const r = p.rider;
      if (r) {
        const rise = r.rise || [0, 0];
        put('pelvis', pitch(r.pelvis), new V3(rise[0], rise[1], 0));
        put('waist', pitch(r.waist, (r.twist || 0) * 0.5));
        put('ribs', pitch(r.ribs, r.twist || 0));
        put('rneck', pitch(r.neck, (r.look || 0) * 0.45));
        put('rhead', pitch(r.head, r.look || 0));
        for (const s of ['R', 'L']) {
          const m = s === 'R' ? 1 : -1;
          const foot = carry('back', new V3(bind.rfootR.x + r.feet[0], bind.rfootR.y + r.feet[1], bind.rfootR.z * m));
          reach('rthigh' + s, 'rshin' + s, 'rfoot' + s, foot, new V3(0.75, 0.35, 0.55 * m));
          put('rfoot' + s, pitch(r.toe || 0));
          const o = r.hand2 && s === 'L' ? r.hand2 : r.hands;
          const hand = carry(r.hold || 'chest', new V3(bind.rhandR.x + o[0], bind.rhandR.y + o[1], bind.rhandR.z * m * (o[2] || 1)));
          reach('rarm' + s, 'rfore' + s, 'rhand' + s, hand, new V3(-0.75, -0.6, 0.3 * m));
          put('rhand' + s, Wq['rfore' + s].clone().slerp(pitch(r.grip || 0), 0.5));
        }
      }
      group.updateMatrixWorld(true);
    }

    // ------------------------------------------------------------ small fixed parts
    function solid(part, pos, nor, idx, bone, form) {
      const n = pos.length / 3;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('built', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('form', new THREE.Float32BufferAttribute(form || new Float32Array(n * 2).map((_, i) => (i % 2 ? 0.5 : 1)), 2));
      const si = new Uint8Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = index[bone];
        sw[i * 4] = 1;
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      g.setIndex(idx);
      const m = new THREE.SkinnedMesh(g);
      m.frustumCulled = false;
      m.part = part;
      m.bind(skeleton, new THREE.Matrix4());
      group.add(m);
      meshes.push(m);
      return m;
    }
    // Ears: a leaf rolled into a cup that opens forward and a little outward.
    for (const m of [1, -1]) {
      const pos = [];
      const nor = [];
      const idx = [];
      const form = [];
      const [U, V] = [12, 10];
      const base = new V3(A.ear[0] - 0.012, A.ear[1] - 0.018, A.ear[2] * m);
      const up = new V3(0.2, 1, 0.2 * m).normalize();
      const front = new V3(0.8, -0.2, 0.6 * m);
      front.addScaledVector(up, -front.dot(up)).normalize();
      const side = new V3().crossVectors(up, front);
      const size = style.ear || 1;
      for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
        const u = i / U;
        const f = ((j / V) * 2 - 1) * (2.15 - u * 0.5);
        const w = 0.037 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.24 + u * 0.76)), 0.8) * size;
        const dir = front.clone().multiplyScalar(-Math.cos(f)).addScaledVector(side, Math.sin(f));
        const q = base.clone().addScaledVector(up, u * 0.17 * size).addScaledVector(front, 0.03 * u * u * size).addScaledVector(dir, w);
        q.z -= 0.022 * m * u * u;
        pos.push(q.x, q.y, q.z);
        nor.push(dir.x, dir.y, dir.z);
        form.push(1, 0.5 + 0.3 * Math.abs((j / V) * 2 - 1) ** 4);
        if (i < U && j < V) {
          const a = i * (V + 1) + j;
          idx.push(a, a + V + 1, a + 1, a + 1, a + V + 1, a + V + 2);
        }
      }
      solid('ear', pos, nor, idx, 'head', form);
    }
    const tubeMesh = (part, bone, pts, r) => {
      const c = new THREE.CatmullRomCurve3(pts);
      const g = new THREE.TubeGeometry(c, 20, r, 6);
      return solid(part, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array), Array.from(g.index.array), bone);
    };
    for (const m of [1, -1]) {
      const s = m > 0 ? 'R' : 'L';
      const at = (x, y, z) => new V3(x, y, z * m);
      tubeMesh('metal', 'rfoot' + s, [at(0.33, 0.9, 0.3), at(0.33, 0.95, 0.298), at(0.33, 1.01, 0.325), at(0.33, 1.035, 0.35), at(0.33, 1.01, 0.378), at(0.33, 0.95, 0.402), at(0.33, 0.9, 0.398)], 0.0065);
      tubeMesh('metal', 'rfoot' + s, [at(0.33, 0.895, 0.298), at(0.33, 0.893, 0.35), at(0.33, 0.895, 0.4)], 0.009);
      const b = new V3(A.bit[0], A.bit[1], (A.bit[2] + 0.008) * m);
      const ring = [];
      for (let i = 0; i <= 12; i++) ring.push(new V3(b.x + Math.cos((i / 6) * Math.PI) * 0.026, b.y - 0.012 + Math.sin((i / 6) * Math.PI) * 0.026, b.z));
      tubeMesh('metal', 'head', ring, 0.0045);
      // cheekpiece: bit ring up to the headpiece
      tubeMesh('bridle', 'head', [b.clone(), ...[[1.225, 1.79, 0.079], [1.15, 1.885, 0.0935], [1.075, 1.985, 0.088]].map((q) => { const w = warp(...q, false); return new V3(w[0], w[1], w[2] * m); })], 0.0065);
    }

    // ------------------------------------------------------------ hair
    // A guide is a short chain hung from the skin. Each guide carries a few ribbons, like a lock of hair.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const span = (a, b) => a + rnd() * (b - a);
    const systems = [];
    function hair(part, guides, { nodes = 7, steps = 12, stiff = 0.2, droop = 1, drag = 2.2, damp = 0.94, balls }) {
      const list = guides.map((g) => ({ ...g, x: [], o: [], root: new V3(), rest: new V3() }));
      const ribbons = [];
      for (const g of list) for (let i = 0; i < g.ribbons; i++) ribbons.push({ g, a: span(-1, 1), b: span(-0.6, 1), len: span(0.72, 1), w: g.width * span(0.6, 1.15), wave: span(0, 6.28), curl: g.curl * span(0.5, 1.4), seed: rnd() });
      const n = ribbons.length * (steps + 1) * 3;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const strand = new Float32Array(n * 4);
      const idx = [];
      ribbons.forEach((r, k) => {
        for (let i = 0; i <= steps; i++) for (let j = 0; j < 3; j++) {
          const v = (k * (steps + 1) + i) * 3 + j;
          strand.set([i / steps, j / 2, r.seed, r.g.tone || 0], v * 4);
          if (i < steps && j < 2) idx.push(v, v + 3, v + 1, v + 1, v + 3, v + 4);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('strand', new THREE.BufferAttribute(strand, 4));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g);
      mesh.frustumCulled = false;
      mesh.part = part;
      group.add(mesh);
      meshes.push(mesh);

      const v = new V3();
      const w = new V3();
      const place = (gd) => {
        gd.root.set(0, 0, 0);
        for (const [b, k] of gd.at.w) gd.root.addScaledVector(carry(b, w.fromArray(gd.at.p), v), k);
        gd.rest.copy(gd.dir).applyQuaternion(Wq[gd.at.w[0][0]]);
      };
      const reset = () => {
        for (const gd of list) {
          place(gd);
          gd.x = [];
          for (let i = 0; i < nodes; i++) gd.x.push(gd.root.clone().addScaledVector(gd.rest, (gd.len * i) / (nodes - 1)));
          gd.o = gd.x.map((q) => q.clone());
        }
      };
      const want = new V3();
      const down = new V3(0, -1, 0);
      function step(dt, wind, time) {
        const B = balls();
        for (const gd of list) {
          place(gd);
          const L = gd.len / (nodes - 1);
          gd.x[0].copy(gd.root);
          for (let i = 1; i < nodes; i++) {
            const x = gd.x[i];
            const o = gd.o[i];
            const f = i / (nodes - 1);
            const vx = (x.x - o.x) * damp;
            const vy = (x.y - o.y) * damp;
            const vz = (x.z - o.z) * damp;
            o.copy(x);
            const gust = 1 + 0.45 * Math.sin(time * 5.1 + gd.phase + f * 2.2) + 0.25 * Math.sin(time * 9.7 + gd.phase * 2.3);
            const k = drag * dt * dt;
            x.x += vx + wind.x * gust * k * (0.35 + f);
            x.y += vy + (wind.y * gust + wind.length() * 0.35 * Math.sin(time * 7 + gd.phase * 1.7 + f * 4)) * k * (0.35 + f) - 9.8 * dt * dt * 1.1;
            x.z += vz + (wind.z + wind.length() * 0.3 * Math.sin(time * 6.3 + gd.phase * 3.1 + f * 3)) * k * (0.35 + f);
            want.copy(gd.rest).lerp(down, Math.min(1, f * droop)).normalize().multiplyScalar(L).add(gd.x[i - 1]);
            x.lerp(want, stiff * (1 - f) * (1 - f) + 0.004);
            for (const b of B) {
              const ab = v.copy(b.b).sub(b.a);
              const t = Math.max(0, Math.min(1, w.copy(x).sub(b.a).dot(ab) / (ab.lengthSq() || 1)));
              const c = ab.multiplyScalar(t).add(b.a);
              const r = b.r0 + (b.r1 - b.r0) * t + gd.lift;
              const d = w.copy(x).sub(c);
              const l = d.length();
              if (l < r) x.copy(c).addScaledVector(d, r / (l || 1));
            }
            v.copy(x).sub(gd.x[i - 1]);
            x.copy(gd.x[i - 1]).addScaledVector(v, L / (v.length() || 1));
          }
        }
      }
      const c1 = new V3();
      const c2 = new V3();
      const T = new V3();
      const O = new V3();
      const S = new V3();
      function build(time) {
        let k = 0;
        const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
        const along = (gd, t, out) => {
          const u = Math.min(nodes - 1.0001, t * (nodes - 1));
          const i = u | 0;
          const [a, b, c, d] = [gd.x[Math.max(0, i - 1)], gd.x[i], gd.x[i + 1], gd.x[Math.min(nodes - 1, i + 2)]];
          return out.set(cr(a.x, b.x, c.x, d.x, u - i), cr(a.y, b.y, c.y, d.y, u - i), cr(a.z, b.z, c.z, d.z, u - i));
        };
        for (const r of ribbons) {
          const gd = r.g;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            along(gd, t * r.len, c1);
            along(gd, Math.min(1, t * r.len + 0.04), c2);
            T.copy(c2).sub(c1);
            if (T.lengthSq() < 1e-9) T.copy(gd.rest);
            T.normalize();
            O.copy(gd.out).applyQuaternion(Wq[gd.at.w[0][0]]);
            O.addScaledVector(T, -O.dot(T)).normalize();
            S.crossVectors(T, O);
            const open = gd.spread * (0.25 + 0.75 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.5));
            c1.addScaledVector(S, r.a * open + Math.sin(t * gd.waves + r.wave + time * 1.5) * r.curl * t);
            c1.addScaledVector(O, r.b * open * 0.5 + Math.cos(t * gd.waves * 0.9 + r.wave) * r.curl * 0.5 * t);
            const w1 = r.w * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * t)), 0.65) * (t > 0.999 ? 0 : 1);
            for (let j = 0; j < 3; j++) {
              const e = j - 1;
              const h = j === 1 ? w1 * 0.4 : 0;
              pos[k] = c1.x + S.x * e * w1 + O.x * h;
              pos[k + 1] = c1.y + S.y * e * w1 + O.y * h;
              pos[k + 2] = c1.z + S.z * e * w1 + O.z * h;
              nor[k] = O.x + S.x * e * 0.7;
              nor[k + 1] = O.y + S.y * e * 0.7;
              nor[k + 2] = O.z + S.z * e * 0.7;
              k += 3;
            }
          }
        }
        g.attributes.position.needsUpdate = true;
        g.attributes.normal.needsUpdate = true;
      }
      systems.push({ reset, step, build, part });
      return mesh;
    }
    const capsule = (a, pa, b, pb, r0, r1 = r0) => {
      const c = { a: new V3(), b: new V3(), r0, r1 };
      const A0 = new V3(...pa);
      const B0 = new V3(...pb);
      return () => {
        carry(a, A0, c.a);
        carry(b, B0, c.b);
        return c;
      };
    };
    const neckBalls = [
      capsule('chest', [0.44, 1.5, 0], 'neck2', [0.74, 1.76, 0], 0.1, 0.066),
      capsule('neck2', [0.74, 1.76, 0], 'head', [0.95, 1.98, 0], 0.066, 0.05),
      capsule('chest', [0.52, 1.36, 0], 'neck2', [0.77, 1.65, 0], 0.13, 0.08),
      capsule('neck2', [0.77, 1.65, 0], 'neck2', [0.9, 1.86, 0], 0.08, 0.064),
      capsule('head', [1.05, 1.96, 0], 'head', [1.25, 1.77, 0], 0.09, 0.07),
      capsule('chest', [0.5, 1.4, 0.1], 'chest', [0.5, 1.2, 0.13], 0.09, 0.1),
    ];
    const manes = [];
    const maneSize = style.mane || 1;
    A.mane.slice(1, 27).forEach((at, i, all) => {
      const f = i / (all.length - 1);
      for (const s of [0, 1]) manes.push({
        at, dir: new V3(-0.25, 0.75 - s * 0.5, 0.55 + s * 0.45 + span(-0.2, 0.2)).normalize(), out: new V3(0, 0.25, 1).normalize(),
        len: (0.3 + 0.1 * Math.sin(f * Math.PI)) * span(0.8, 1.1) * maneSize, width: 0.017 * maneSize, ribbons: 3, spread: 0.022, curl: 0.012, waves: 5, phase: span(0, 6.28), lift: 0.006 + s * 0.012,
      });
    });
    for (let i = 0; i < 7; i++) manes.push({
      at: { p: warp(0.965 + i * 0.006, 2.082, (i - 3) * 0.009, false), w: [['head', 1]] }, dir: new V3(0.85, 0.35, (i - 3) * 0.12 + 0.1).normalize(), out: new V3(0.75, 0.65, 0.1).normalize(),
      len: span(0.17, 0.26) * maneSize, width: 0.013 * maneSize, ribbons: 3, spread: 0.014, curl: 0.01, waves: 5, phase: span(0, 6.28), lift: 0.008,
    });
    hair('mane', manes, { nodes: 7, stiff: 0.22, droop: 1.4, drag: 2.8, balls: () => neckBalls.map((f) => f()) });

    const tailBalls = [
      capsule('hips', [-0.62, 1.32, 0.09], 'hips', [-0.62, 1.32, -0.09], 0.23),
      capsule('thighR', [-0.62, 1.2, 0.12], 'gaskinR', [-0.5, 0.85, 0.15], 0.19, 0.1),
      capsule('thighL', [-0.62, 1.2, -0.12], 'gaskinL', [-0.5, 0.85, -0.15], 0.19, 0.1),
    ];
    const tails = [];
    for (let i = 0; i < 26; i++) {
      const at = A.tail[Math.min(4, (i / 5.4) | 0)];
      const a = i * 2.4;
      tails.push({
        at: { p: [at.p[0], at.p[1], at.p[2] + Math.sin(a) * 0.018], w: at.w }, dir: new V3(-0.75, -0.3 + 0.2 * Math.cos(a), 0.3 * Math.sin(a)).normalize(), out: new V3(-0.5, 0.35 * Math.cos(a), Math.sin(a) + 0.4).normalize(),
        len: span(0.72, 0.98) * (style.tail || 1), width: 0.021 * maneSize, ribbons: 5, spread: 0.045, curl: 0.026, waves: 6, phase: a, lift: 0.01,
      });
    }
    hair('tail', tails, { nodes: 9, steps: 16, stiff: 0.3, droop: 1.5, drag: 1.7, balls: () => tailBalls.map((f) => f()) });

    const backBalls = [
      capsule('rhead', [0.03, 2.385, 0], 'rhead', [0.04, 2.36, 0], 0.094),
      capsule('rhead', [0.06, 2.33, 0], 'rneck', [0.03, 2.22, 0], 0.066, 0.05),
      capsule('ribs', [0.02, 2.1, 0.11], 'ribs', [0.02, 2.1, -0.11], 0.075),
      capsule('ribs', [0.03, 2.05, 0.03], 'waist', [0.03, 1.8, 0.02], 0.118, 0.105),
      capsule('ribs', [0.03, 2.05, -0.03], 'waist', [0.03, 1.8, -0.02], 0.118, 0.105),
    ];
    const locks = [];
    for (const a of A.scalp) for (const m of a.side === 0 || (a.side === 8 && a.ring < 5) ? [1] : [1, -1]) {
      const d = new V3(a.d[0], a.d[1], a.d[2] * m);
      if (a.ring > 0 && a.ring < 5 && a.side > 7) continue;
      const edge = a.ring === 5;
      const long = [0.4, 0.44, 0.46, 0.44, 0.4, 0.43][a.ring] * (style.hair || 1);
      locks.push({
        at: { p: [a.p[0], a.p[1], a.p[2] * m], w: a.w }, out: d.clone(),
        // combed back from a side parting
        dir: edge ? new V3(-1, 0.36 * d.y, 0.42 * d.z).normalize() : new V3(d.x - 1.1, d.y * 0.3 - 0.35, d.z * 0.55).addScaledVector(d, 0.12).normalize(),
        len: long * span(0.85, 1.1), width: edge ? 0.013 : 0.0165, ribbons: 4, spread: edge ? 0.014 : 0.02, curl: 0.017, waves: 9, phase: span(0, 6.28), lift: edge ? 0.013 : 0.008, tone: a.ring / 5,
      });
    }
    hair('hair', locks, { nodes: 9, steps: 16, stiff: 0.26, droop: 1.5, drag: 2.1, balls: () => backBalls.map((f) => f()) });

    // ------------------------------------------------------------ reins and stirrup leathers
    const lines = [];
    function strapLine(part, from, to, sag, r) {
      const N = 18;
      const pos = new Float32Array((N + 1) * 5 * 3);
      const nor = new Float32Array((N + 1) * 5 * 3);
      const strand = new Float32Array((N + 1) * 5 * 4);
      const idx = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < 4; j++) {
        const a = i * 5 + j;
        idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('strand', new THREE.BufferAttribute(strand, 4));
      g.setIndex(idx);
      const m = new THREE.Mesh(g);
      m.part = part;
      m.frustumCulled = false;
      group.add(m);
      meshes.push(m);
      const a = new V3();
      const b = new V3();
      const p = new V3();
      const t = new V3();
      const u = new V3();
      const v = new V3();
      lines.push(() => {
        from(a);
        to(b);
        for (let i = 0; i <= N; i++) {
          const f = i / N;
          p.copy(a).lerp(b, f);
          const drop = 4 * f * (1 - f) * sag;
          p.y -= drop;
          t.copy(b).sub(a);
          t.y -= 4 * (1 - 2 * f) * sag;
          t.normalize();
          u.crossVectors(t, Z).normalize();
          v.crossVectors(t, u);
          for (let j = 0; j < 5; j++) {
            const q = (j / 4) * Math.PI * 2;
            const k = (i * 5 + j) * 3;
            for (const [n, c] of [[0, 'x'], [1, 'y'], [2, 'z']]) {
              nor[k + n] = u[c] * Math.cos(q) + v[c] * Math.sin(q);
              pos[k + n] = p[c] + u[c] * Math.cos(q) * r[0] + v[c] * Math.sin(q) * r[1];
            }
          }
        }
        g.attributes.position.needsUpdate = true;
        g.attributes.normal.needsUpdate = true;
      });
    }
    for (const m of [1, -1]) {
      const s = m > 0 ? 'R' : 'L';
      const bit = new V3(A.bit[0], A.bit[1] - 0.03, (A.bit[2] + 0.01) * m);
      const palm = new V3(0.392, 1.735, 0.07 * m);
      strapLine('rein', (o) => carry('head', bit, o), (o) => carry('rhand' + s, palm, o), 0.035, [0.009, 0.004]);
      const bar = new V3(0.2, 1.44, 0.292 * m);
      const eye = new V3(0.33, 1.035, 0.35 * m);
      strapLine('leather', (o) => carry('back', bar, o), (o) => carry('rfoot' + s, eye, o), 0, [0.013, 0.003]);
    }

    const wind = new V3();
    let clock = 0;
    /** Move the loose parts on by dt. blow: wind in m/s; a canter to the right feels like wind to the left. */
    function flow(dt, blow) {
      wind.fromArray(blow);
      clock += dt;
      for (const s of systems) s.step(dt, wind, clock);
    }
    function finish() {
      for (const s of systems) s.build(clock);
      for (const l of lines) l();
    }
    function settle(blow, seconds = 2.5) {
      for (const s of systems) s.reset();
      for (let t = 0; t < seconds; t += 1 / 60) flow(1 / 60, blow);
      finish();
    }
    // How high the body has to ride through one canter stride so that no hoof goes through the ground.
    const soles = [];
    for (const s of ['R', 'L']) for (const [b, x0, x1] of [['hhoof', -0.655, -0.545], ['hoof', 0.535, 0.655]]) for (const x of [x0, x1]) soles.push([b + s, new V3(x, 0, s === 'R' ? 0.14 : -0.14)]);
    const N = 40;
    const need = [];
    for (let i = 0; i < N; i++) {
      const q = window.HorsePoses.canter(i / N);
      q.at[1] = 0;
      pose(q);
      need.push(Math.max(-Math.min(...soles.map(([b, p]) => carry(b, p).y)), 0.03 + 0.07 * Math.sin((i / N - 0.52) * Math.PI * 2)));
    }
    const lift = need.map((_, i) => [1, 3, 4, 3, 1].reduce((a, k, j) => a + k * need[(i + j - 2 + N) % N], 0) / 12);
    /** One canter stride, p from 0 to 1. */
    function canter(p) {
      const q = window.HorsePoses.canter(p);
      const f = (p - Math.floor(p)) * N;
      const i = Math.floor(f) % N;
      q.at[1] = lift[i] + (lift[(i + 1) % N] - lift[i]) * (f - Math.floor(f));
      return q;
    }
    const show = (rider) => {
      const mine = new Set(['face', 'hands', 'shirt', 'vest', 'breeches', 'boots', 'cap', 'hair']);
      for (const m of meshes) if (mine.has(m.part)) m.visible = rider;
    };
    return { group, meshes, bones: byName, skeleton, bind, pose, canter, lift, flow, finish, settle, show, carry, at: Wp, anchors: A };
  };

  // ================================================================ poses
  // Leg angles are world angles in degrees: shoulder-to-elbow (or hip-to-stifle) first, hoof last.
  const lerp = (a, b, t) => a + (b - a) * t;
  const cyc = (keys, p) => {
    p -= Math.floor(p);
    const n = keys.length;
    let i = n - 1;
    while (i > 0 && keys[i][0] > p) i--;
    const k = (j) => {
      const q = keys[((j % n) + n) % n];
      return [q[0] + Math.floor(j / n), q[1]];
    };
    const [a, b, c, d] = [k(i - 1), k(i), k(i + 1), k(i + 2)];
    const t = (p - b[0]) / (c[0] - b[0]);
    return b[1].map((v, j) => {
      const m0 = ((c[1][j] - a[1][j]) / (c[0] - a[0])) * (c[0] - b[0]);
      const m1 = ((d[1][j] - b[1][j]) / (d[0] - b[0])) * (c[0] - b[0]);
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c[1][j] + (t3 - t2) * m1;
    });
  };
  // One canter stride of one leg, from the moment its hoof lands.
  const FORE = [
    [0.0, [-26, 27, 25, 42, 20]],
    [0.13, [-41, 3, 1, 50, 18]],
    [0.28, [-57, -25, -27, 8, -8]],
    [0.4, [-60, -22, -62, -78, -88]],
    [0.55, [-50, 12, -84, -112, -118]],
    [0.7, [-33, 45, -44, -84, -90]],
    [0.86, [-22, 52, 28, 4, -4]],
  ];
  const BACK = [
    [0.0, [50, -10, 28, 48, 18]],
    [0.13, [29, -38, 3, 50, 16]],
    [0.29, [4, -54, -38, -8, -28]],
    [0.42, [6, -74, -50, -84, -94]],
    [0.56, [30, -74, -22, -70, -80]],
    [0.73, [55, -54, 6, -38, -44]],
    [0.88, [61, -22, 33, 24, 10]],
  ];
  const wave = (p, k, o = 0) => Math.sin((p * k + o) * Math.PI * 2);
  window.HorsePoses = {
    canter(p) {
      const up = wave(p, 1, -0.55);
      return {
        at: [0, 0.02 + 0.05 * wave(p, 1, -0.42)],
        pitch: 4 * wave(p, 1, 0.22), loin: 3 * up, back: 1.5 * up, chest: 0,
        neck1: 3 + 6 * wave(p, 1, 0.2), neck2: -2 + 7 * wave(p, 1, 0.18), head: 2 + 6 * wave(p, 1, 0.13),
        dock: 38 + 6 * wave(p, 1, 0.3),
        HL: cyc(BACK, p), HR: cyc(BACK, p - 0.17), FL: cyc(FORE, p - 0.2), FR: cyc(FORE, p - 0.38),
        rider: { rise: [0.0, -0.02 + 0.01 * wave(p, 1, 0.3)], pelvis: -4 + 4 * up, waist: -4 + 2 * up, ribs: -6, neck: -8, head: -4, hands: [0.05, -0.03 + 0.012 * up], feet: [-0.02, -0.045], toe: 8 },
      };
    },
    jump: () => ({
      at: [0, 0.74], pitch: 9, loin: -7, back: -6, chest: -4,
      neck1: -20, neck2: -22, head: 4, dock: 30,
      FR: [-10, 82, -62, -118, -128], FL: [-17, 72, -72, -126, -136],
      HR: [8, -84, -50, -104, -112], HL: [16, -77, -40, -96, -104],
      rider: { rise: [-0.1, 0.1], pelvis: -50, waist: -54, ribs: -50, neck: -22, head: -8, hands: [0.17, -0.03], feet: [-0.01, 0.0], toe: 4 },
    }),
    stand: () => ({
      at: [0, 0], pitch: 0, neck1: 2, neck2: 2, head: -4, yaw: [-6, -12, -18], dock: 4,
      FR: [-45, 3, -1, 26, 17], FL: [-42, 9, 5, 30, 17], HR: [22, -41, 2, 27, 17], HL: [28, -34, 8, 32, 17],
      rider: { pelvis: 0, waist: 0, ribs: -2, neck: -2, head: 0, look: -32, twist: -8, hands: [0.03, -0.05], feet: [-0.02, -0.03], toe: 6 },
    }),
  };
})();
