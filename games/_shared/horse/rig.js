// The horse and its rider as joints and meshes. Loads the shapes in mesh.js, bends them to a pose from
// moves.js, and moves the loose parts: mane, tail, her hair, reins, stirrup leathers.
// It knows nothing about how things are painted: every mesh carries a `part` name for paint.js.
//
//   const rig = HorseRig(THREE, { age: 0.2, rider: false, tack: 'none' });
//   age    in years: 0 is newborn, 4 and over is grown. Only a grown horse can carry the rider or a saddle.
//   rider  true to seat her
//   tack   'saddle' (saddle and bridle), 'collar' (a headcollar) or 'none'
//
//   rig.pose(horse.pose()); rig.flow(dt, wind); rig.finish();   // each frame
(function () {
  'use strict';
  const DEG = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const RIDER = new Set(['face', 'hands', 'arms', 'top', 'breeches', 'boots', 'cap', 'hair', 'glasses', 'gold', 'bead']);
  const SADDLERY = new Set(['saddle', 'pad', 'flap', 'bridle', 'metal', 'rein', 'leather']);

  // ================================================================ growing up
  // How big each part is at birth, against a grown horse: along the bone, and across it. A foal is
  // nearly all leg: its cannon bones have little growing left to do, its body has most of it.
  const NEWBORN = {
    hips: [0.47, 0.53], loin: [0.46, 0.53], back: [0.46, 0.53], chest: [0.49, 0.53], neck1: [0.55, 0.45], neck2: [0.55, 0.47], head: [0.6, 0.6], dock: [0.5, 0.55],
    shoulder: [0.64, 0.5], arm: [0.64, 0.52], fore: [0.71, 0.54], cannon: [0.85, 0.62], pastern: [0.74, 0.62], hoof: [0.62, 0.62],
    thigh: [0.64, 0.5], gaskin: [0.71, 0.52], hcannon: [0.84, 0.6], hpastern: [0.74, 0.62], hhoof: [0.62, 0.62],
  };
  const AXIS = { arm: 'fore', fore: 'cannon', cannon: 'pastern', pastern: 'hoof', shoulder: 'arm', thigh: 'gaskin', gaskin: 'hcannon', hcannon: 'hpastern', hpastern: 'hhoof', neck1: 'neck2', neck2: 'head' };
  const YEARS = [[0, 0], [0.5, 0.42], [1, 0.64], [2, 0.86], [3, 0.96], [4, 1]];
  /** How far grown it is at this age in years, 0 to 1. */
  const grown = (years) => {
    for (let i = 1; i < YEARS.length; i++) if (years < YEARS[i][0]) {
      const [a, b] = [YEARS[i - 1], YEARS[i]];
      return a[1] + ((b[1] - a[1]) * (years - a[0])) / (b[0] - a[0]);
    }
    return 1;
  };
  /** The joints at this age, and how to move any point on the grown horse to where it is on the young one. */
  function growth(bones, t) {
    const was = {};
    const now = {};
    const par = {};
    for (const [n, p, x, y, z] of bones) (was[n] = [x, y, z]), (par[n] = p);
    const plain = (n) => n.replace(/[RL]$/, '');
    const S = {};
    const size = (n, more = 1) => {
      const q = NEWBORN[plain(n)] || NEWBORN.back;
      const [along, across] = [(q[0] + (1 - q[0]) * t) * more, q[1] + (1 - q[1]) * t];
      const kid = AXIS[plain(n)] && was[AXIS[plain(n)] + (n === plain(n) ? '' : 'R')];
      let d = kid ? [kid[0] - was[n][0], kid[1] - was[n][1]] : [1, 0];
      const l = Math.hypot(...d);
      d = d.map((v) => v / l);
      S[n] = { d, along, across };
    };
    const stretch = (n, v) => {
      const { d, along, across } = S[n];
      const e = (v[0] * d[0] + v[1] * d[1]) * (along - across);
      return [v[0] * across + d[0] * e, v[1] * across + d[1] * e, v[2] * across];
    };
    const build = () => {
      for (const [n, p] of bones) {
        if (!p) now[n] = [was[n][0] * S[n].along, was[n][1], 0];
        else {
          const o = stretch(p, was[n].map((v, i) => v - was[p][i]));
          now[n] = now[p].map((v, i) => v + o[i]);
        }
      }
    };
    for (const [n] of bones) size(n);
    build();
    // set it on the ground, and make the hind legs as long as the forelegs need
    const foot = (n) => S[n].across * was[n][1];
    const up = foot('hoofR') - now.hoofR[1];
    const tall = now.thighR[1] + up - (now.hpasternR[1] - now.hhoofR[1]) - foot('hhoofR');
    const more = tall / (now.thighR[1] - now.hpasternR[1]);
    for (const n of ['thighR', 'gaskinR', 'hcannonR']) size(n, more);
    build();
    const across = (now.hoofR[0] + now.hhoofR[0]) / 2 - (was.hoofR[0] + was.hhoofR[0]) / 2;
    for (const n in now) (now[n][1] += up), (now[n][0] -= across);
    const move = (n, v) => {
      const m = n.endsWith('L') ? n.slice(0, -1) + 'R' : n;
      const f = m === n ? 1 : -1;
      const o = stretch(m, [v[0] - was[m][0], v[1] - was[m][1], v[2] * f - was[m][2]]);
      return [now[m][0] + o[0], now[m][1] + o[1], (now[m][2] + o[2]) * f];
    };
    const facing = (n, v) => {
      const { d, along, across: w } = S[n];
      const e = (v[0] * d[0] + v[1] * d[1]) * (1 / along - 1 / w);
      return [v[0] / w + d[0] * e, v[1] / w + d[1] * e, v[2] / w];
    };
    return { t, bones: bones.map(([n, p]) => [n, p, ...now[n]]), move, facing, size: (n) => S[n.endsWith('L') ? n.slice(0, -1) + 'R' : n].across };
  }

  // The drawing's proportions: a slightly bigger head and eye, finer legs, broader hooves. young: 1 at birth.
  function drawn(x, y, z, rider, young) {
    if (rider) {
      const k = 1 + 0.12 * smooth(2.24, 2.32, y);
      return [0.034 + (x - 0.034) * k, y > 2.27 ? 2.27 + (y - 2.27) * k : y, z * k];
    }
    const { x: px, y: py, c, s } = window.HORSE_MESH.anchors.face;
    if (x > 0.75 && y > 1.4) {
      const down = (x - px) * c + (y - py) * s; // distance down the face, and out from it
      const front = -(x - px) * s + (y - py) * c;
      const e = smooth(-0.12, 0.08, down) * smooth(-0.32, -0.2, front);
      const k = 0.1 * smooth(0.45, 0.15, down) + 0.05;
      let [u, v, w] = [px + (x - px) * (1 + 0.08 * e), py + (y - py) * (1 + 0.05 * e), z * (1 + k * e)];
      if (young) {
        // a foal's face: short, fine in the muzzle, round in the forehead
        const short = -0.2 * young * Math.max(0, down - 0.2) * e;
        const slim = -0.16 * young * smooth(0.28, 0.5, down) * e;
        const dome = 0.02 * young * Math.exp(-(((down - 0.12) / 0.09) ** 2)) * smooth(0.0, 0.06, front);
        const mid = -0.01;
        const n = (front - mid) * slim + dome;
        u += c * short - s * n;
        v += s * short + c * n;
        w *= 1 + slim + 0.06 * young * smooth(0.36, 0.2, down);
      }
      return [u, v, w];
    }
    if (y < 0.86 && (x > 0.3 || x < -0.35)) {
      const low = Math.max(0, 0.2 - y) * 0.45;
      const mid = x > 0 ? 0.5 + low : x + (-0.793 + low - x) * smooth(0.74, 0.56, y);
      const zc = Math.sign(z) * 0.142;
      const hoof = smooth(0.13, 0.08, y);
      const k = 1 - 0.08 * smooth(0.86, 0.56, y) * (1 - hoof) + 0.17 * hoof;
      return [mid + (x - mid) * k, y, zc + (z - zc) * k];
    }
    return [x, y, z];
  }
  const kept = new Map(); // geometry is the same for every horse of an age

  window.HorseRig = function (THREE, { age = 4, rider = true, tack = 'saddle' } = {}) {
    const V3 = THREE.Vector3;
    const data = window.HORSE_MESH;
    const T = Math.round(grown(age) * 200) / 200;
    const young = 1 - T;
    const grow = young ? growth(data.bones, T) : null;
    const BONES = grow ? grow.bones : data.bones;
    if (young) rider = false;
    if (young && tack !== 'collar') tack = 'none';
    // where a point of the grown horse, as built, is on this one. on: the joint it goes with, or [joint, share] pairs
    const spot = (p, on, isRider) => {
      const q = drawn(p[0], p[1], p[2], isRider, young);
      if (!grow || isRider) return q;
      if (typeof on === 'string') return grow.move(on, q);
      return on.reduce((a, [n, w]) => grow.move(n, q).map((v, i) => a[i] + v * w), [0, 0, 0]);
    };
    const wide = (n) => (grow ? grow.size(n) : 1);
    const RY = data.anchors.rise; // how far the rider sits above the heights written in this file
    const group = new THREE.Group();
    const meshes = [];

    // ------------------------------------------------------------ joints, with left twins added
    const bones = [];
    const byName = {};
    const bind = {};
    const twin = BONES.map((b, i) => i);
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
    for (const [n, p, x, y, z] of BONES) addBone(n, p, x, y, z);
    BONES.forEach(([n, p, x, y, z], i) => {
      if (n.endsWith('R')) twin[i] = addBone(n.slice(0, -1) + 'L', p.endsWith('R') ? p.slice(0, -1) + 'L' : p, x, y, -z);
    });
    const earAt = spot([data.anchors.ear[0] - 0.004, data.anchors.ear[1] - 0.02, data.anchors.ear[2]], 'head');
    addBone('earR', 'head', ...earAt);
    addBone('earL', 'head', earAt[0], earAt[1], -earAt[2]);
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
      const key = `${name} ${T}`;
      if (kept.has(key)) return kept.get(key);
      const isRider = RIDER.has(name);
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
          if (!m) for (let k = 0; k < 3; k++) nor[i * 3 + k] = dv.getInt8(o + 6 + k) / 127;
          const q = [0, 2, 4].map((k) => dv.getInt16(o + k, true) / 10000);
          if (!m) {
            const on = [0, 1, 2, 3].filter((k) => dv.getUint8(o + 16 + k)).map((k) => [data.bones[dv.getUint8(o + 12 + k)][0], dv.getUint8(o + 16 + k) / 255]);
            const [x, y, z] = spot(q, on, isRider);
            pos.set([x, y, z], i * 3);
            pos.set([x, y, -z], (i + n) * 3);
            if (grow && !isRider) {
              const was = [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]];
              const f = on.reduce((a, [b, w]) => grow.facing(b, was).map((v, k) => a[k] + v * w), [0, 0, 0]);
              const l = Math.hypot(...f) || 1;
              nor.set(f.map((v) => v / l), i * 3);
            }
          } else for (let k = 0; k < 3; k++) nor[j * 3 + k] = nor[i * 3 + k] * (k === 2 ? -1 : 1);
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
      const mid = new Uint32Array(raw(part.m));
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
      kept.set(key, g);
      return g;
    }
    // only what this horse will ever wear is built; show() picks from that
    const built = (part) => (RIDER.has(part) ? rider : SADDLERY.has(part) ? tack === 'saddle' || tack === 'all' : (part !== 'collar' && part !== 'buckle') || tack === 'collar' || tack === 'all');
    for (const name in data.parts) {
      if (!built(name)) continue;
      const m = new THREE.SkinnedMesh(geometry(data.parts[name], name));
      m.frustumCulled = false;
      m.part = name;
      m.bind(skeleton, new THREE.Matrix4());
      group.add(m);
      meshes.push(m);
    }

    // ------------------------------------------------------------ joints: everything is set in world terms
    const A = JSON.parse(JSON.stringify(data.anchors));
    for (const k of ['eye', 'nostril', 'bit', 'ear']) A[k] = spot(A[k], 'head');
    A.muzzle = spot([...A.muzzle, 0], 'head');
    for (const k of ['cheek', 'forelock']) A[k] = A[k].map((p) => spot(p, 'head'));
    for (const k of ['mane', 'tail']) for (const a of A[k]) a.p = spot(a.p, a.w);
    for (const l of A.locks) l.path = l.path.map((p) => spot(p, 'rhead', true));
    A.braid = A.braid.map((p) => spot(p, 'rhead', true));
    const X = new V3(1, 0, 0);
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
    const tilt = new THREE.Quaternion(); // the whole horse leaning into a turn
    const pitch = (deg, yaw = 0) => {
      const q = new THREE.Quaternion().setFromAxisAngle(Z, deg * DEG);
      return yaw ? new THREE.Quaternion().setFromAxisAngle(Y, yaw * DEG).multiply(q) : q;
    };
    const lean = (deg, yaw) => pitch(deg, yaw).premultiply(tilt);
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

    // ---------------------------------------------------------------- legs that reach for a planted hoof
    const flat = (a, b) => Math.hypot(bind[b].x - bind[a].x, bind[b].y - bind[a].y);
    const [F1, F2, F3] = [flat('armR', 'foreR'), flat('foreR', 'cannonR'), flat('cannonR', 'pasternR')];
    const [H1, H2, H3] = [flat('thighR', 'gaskinR'), flat('gaskinR', 'hcannonR'), flat('hcannonR', 'hpasternR')];
    const KNEE = own.fore - own.cannon; // angles between bones as the horse stands
    const STIFLE = own.thigh - own.gaskin;
    const HOCK = own.hcannon - own.gaskin;
    const lower = (bend) => {
      const b = (KNEE + bend) * DEG;
      const u = F2 + F3 * Math.cos(b);
      const v = F3 * Math.sin(b);
      return [Math.hypot(u, v), Math.atan2(v, u) / DEG];
    };
    const acos = (v) => Math.acos(clamp(v, -1, 1)) / DEG;
    /** Shoulder to fetlock: d away, in the direction dir (0 is straight down, forward is positive). */
    function foreleg(d, dir, knee) {
      let [l, turn] = lower(knee);
      const far = (F1 + l) * 0.992;
      if (d > far && knee > 0) {
        let [lo, hi] = [0, knee];
        for (let i = 0; i < 12; i++) {
          const m = (lo + hi) / 2;
          if ((F1 + lower(m)[0]) * 0.992 > d) lo = m;
          else hi = m;
        }
        [l, turn] = lower((knee = lo));
      } else if (d < Math.abs(l - F1) + 0.03) {
        let [lo, hi] = [knee, 150];
        for (let i = 0; i < 12; i++) {
          const m = (lo + hi) / 2;
          if (Math.abs(lower(m)[0] - F1) + 0.03 > d) lo = m;
          else hi = m;
        }
        [l, turn] = lower((knee = hi));
      }
      const e = Math.min(d, (F1 + l) * 0.9995);
      const a = dir - acos((F1 * F1 + e * e - l * l) / (2 * F1 * e));
      const b = dir + acos((l * l + e * e - F1 * F1) / (2 * l * e)) + turn;
      return [a, b, b - KNEE - knee, d - e];
    }
    // A horse cannot bend its stifle without its hock, so one angle folds the whole hind leg.
    const crouch = (s, hock) => {
      const h = Math.max(9, HOCK + (s - STIFLE) * 0.95 + hock) * DEG;
      const a = s * DEG;
      const x = H1 * Math.sin(a) + H3 * Math.sin(h);
      const y = H1 * Math.cos(a) + H2 + H3 * Math.cos(h);
      return [Math.hypot(x, y), Math.atan2(x, y) / DEG, h / DEG];
    };
    function hindleg(d, dir, hock) {
      let [lo, hi] = [26, 150];
      for (let i = 0; i < 16; i++) {
        const m = (lo + hi) / 2;
        if (crouch(m, hock)[0] > d) lo = m;
        else hi = m;
      }
      const s = (lo + hi) / 2;
      const [e, turn, h] = crouch(s, hock);
      const g = dir - turn;
      return [g + s, g, g + h, Math.max(0, d - e)];
    }
    const REST = { F: Math.atan2(bind.pasternR.x - bind.armR.x, bind.armR.y - bind.pasternR.y) / DEG };
    const LONGEST = { F: (F1 + lower(0)[0]) * 0.99, H: crouch(30, -12)[0] * 0.998 };
    const roll = new THREE.Quaternion();
    const gap = new V3();
    /** Turn the top of a leg so that its plane holds the target; give the distance and direction in that plane. */
    function aim(id, target) {
      const s = id[1];
      const fore = id[0] === 'F';
      const top = (fore ? 'arm' : 'thigh') + s;
      const end = (fore ? 'pastern' : 'hpastern') + s;
      let dir = 0;
      let d = 0;
      let r = 0;
      for (let i = 0; i < (fore ? 3 : 1); i++) {
        // the shoulder blade swings with the leg
        if (fore) put('shoulder' + s, Wq.chest.clone().multiply(pitch(clamp((dir ? dir - REST.F : 0) * 0.3, -12, 12))));
        put(top, Wq[top].clone());
        gap.copy(target).sub(Wp[top]);
        const zo = bind[end].z - bind[top].z;
        r = Math.sqrt(Math.max(0.01, gap.y * gap.y + gap.z * gap.z - zo * zo));
        dir = Math.atan2(gap.x, r) / DEG;
        d = Math.hypot(gap.x, r);
        roll.setFromAxisAngle(X, Math.atan2(gap.z, gap.y) - Math.atan2(zo, -r));
      }
      return { d, dir, r, x: gap.x };
    }
    const want = new V3();
    const nose = new V3(...A.muzzle);
    /** How far the horse must sink for this planted hoof to be within reach. */
    const excess = (id, leg) => {
      const q = aim(id, want.fromArray(leg.fet));
      const far = LONGEST[id[0]];
      return q.r - Math.sqrt(Math.max(0.01, far * far - q.x * q.x));
    };
    function setLeg(id, leg) {
      const miss = bendLeg(id, leg, leg.fet);
      if (leg.fold && leg.fold < 0.98) {
        // coming out of a fold over a fence: keep the toe out of the ground while the leg straightens
        const fet = [...leg.fet];
        for (let i = 0; i < 4; i++) {
          const low = leg.floor + 0.003 - Math.min(...sole(id).map((v) => v.y));
          if (low <= 0) break;
          fet[1] += low / (1 - leg.fold);
          bendLeg(id, leg, fet);
        }
      }
      return miss;
    }
    function bendLeg(id, leg, fet) {
      const s = id[1];
      const fore = id[0] === 'F';
      const q = aim(id, want.fromArray(fet));
      const a = fore ? foreleg(q.d, q.dir, Math.max(0, leg.bend)) : hindleg(q.d, q.dir, leg.bend);
      const names = fore ? FRONT : HIND;
      const all = [a[0], a[1], a[2], leg.pastern + own[names[3]], leg.hoof + 17];
      if (leg.fold) {
        for (let i = 0; i < 5; i++) all[i] += (leg.shape[i] - all[i]) * leg.fold;
        if (fore) put('shoulder' + s, Wq.chest.clone().multiply(pitch(clamp((all[0] - own.arm) * 0.22, -12, 12))));
      }
      names.forEach((n, i) => {
        const w = pitch(all[i] - own[n]);
        put(n + s, i < 3 ? w.premultiply(roll) : w);
      });
      return a[3];
    }

    function trunk(p, down) {
      const bow = p.bow || [0, 0, 0, 0];
      const yaw = p.yaw || [0, 0, 0];
      tilt.setFromAxisAngle(X, (p.lean || 0) * DEG);
      const root = new V3(bind.hips.x + p.at[0], bind.hips.y + p.at[1], 0).applyQuaternion(tilt);
      root.y -= down;
      const s0 = p.pitch || 0;
      const s1 = s0 + (p.loin || 0);
      const s2 = s1 + (p.back || 0);
      const s3 = s2 + (p.chest || 0);
      put('hips', lean(s0, bow[0]).multiply(new THREE.Quaternion().setFromAxisAngle(X, (p.hang || 0) * DEG)), root.sub(rest.hips));
      put('loin', lean(s1, bow[1]));
      put('back', lean(s2, bow[2]));
      put('chest', lean(s3, bow[3]));
      put('neck1', lean(p.neck1, yaw[0]));
      put('neck2', lean(p.neck2, yaw[1]));
      put('head', lean(p.head, yaw[2]));
      put('dock', lean(p.dock || 0, bow[0] + (p.whisk || 0)));
    }
    /**
     * Take up a pose from moves.js: at [x, y] of the hips; tilts in degrees along the spine; neck1, neck2
     * and head as world tilts; bow and yaw, the bend to the side; lean; ears; legs { FR, FL, HR, HL }, each
     * with the place of its fetlock, the tilt of its pastern and hoof and how far it folds; and rider.
     */
    function pose(p) {
      trunk(p, 0);
      if (p.nose) {
        // grazing: stretch the neck and dip the shoulders until the muzzle is in the grass. A foal has to dip further.
        const was = p;
        const bent = (a) => {
          const n = Math.min(a, 0.8);
          return { ...was, pitch: was.pitch - 7 * a - 6 * Math.max(0, a - 1), chest: was.chest - 4 * n, neck1: was.neck1 - 24 * n, neck2: was.neck2 - 17 * n, head: was.head - 8 * n };
        };
        let [lo, hi] = [0, 1.9];
        for (let i = 0; i < 9; i++) {
          const m = (lo + hi) / 2;
          trunk(bent(m), 0);
          if (carry('head', nose, want).y > p.nose.y) lo = m;
          else hi = m;
        }
        p = bent(lo * p.nose.share);
        trunk(p, 0);
      }
      // sink a little rather than let a planted hoof come off the ground
      let sink = 0;
      let short = 0;
      if (p.legs) {
        let sum = 0;
        for (const id in p.legs) if (p.legs[id].down) sum += Math.exp(Math.min(60, excess(id, p.legs[id]) / 0.006));
        sink = Math.log(1 + sum) * 0.006;
        if (sink > 0.0005) trunk(p, sink);
        for (const id in p.legs) {
          const miss = setLeg(id, p.legs[id]);
          if (p.legs[id].down) short = Math.max(short, miss);
        }
      }
      const e = p.ears || 0;
      for (const m of [1, -1]) {
        // 1 pricked, 0 easy, -1 laid back
        const back = e < 0 ? -e : 0;
        const flick = ears[m];
        const q = pitch(back * 76 - 7 * Math.max(0, e) + flick * 10, -m * (back * 26 - e * 8 + flick * 34));
        put(m > 0 ? 'earR' : 'earL', Wq.head.clone().multiply(q));
      }
      const r = p.rider;
      if (r && !young) {
        const rise = r.rise || [0, 0];
        const bow = p.bow ? p.bow[2] : 0;
        put('pelvis', lean(r.pelvis, bow), new V3(rise[0], rise[1], 0));
        put('waist', lean(r.waist, bow + (r.twist || 0) * 0.5));
        put('ribs', lean(r.ribs, bow + (r.twist || 0)));
        put('rneck', lean(r.neck, bow + (r.look || 0) * 0.45));
        put('rhead', lean(r.head, bow + (r.look || 0)));
        const slack = !seat.rider; // no rider: the reins lie on its neck and the stirrups hang
        for (const s of ['R', 'L']) {
          const m = s === 'R' ? 1 : -1;
          const f = slack ? [-0.03, -0.02] : r.feet;
          const foot = carry('back', new V3(bind.rfootR.x + f[0], bind.rfootR.y + f[1], bind.rfootR.z * m));
          reach('rthigh' + s, 'rshin' + s, 'rfoot' + s, foot, new V3(0.75, 0.35, 0.55 * m));
          put('rfoot' + s, lean(slack ? 0 : r.toe || 0, bow));
          if (slack) {
            put('rhand' + s, Wq.chest.clone(), carry('chest', new V3(0.44, 1.7, 0.075 * m)).sub(restWorld('rhand' + s)).applyQuaternion(Wq['rfore' + s].clone().invert()));
            continue;
          }
          const hand = carry('chest', new V3(bind.rhandR.x + r.hands[0], bind.rhandR.y + r.hands[1], bind.rhandR.z * m));
          reach('rarm' + s, 'rfore' + s, 'rhand' + s, hand, new V3(-0.75, -0.6, 0.3 * m).applyQuaternion(tilt));
          put('rhand' + s, Wq['rfore' + s].clone().slerp(lean(0, bow), 0.5));
        }
      }
      group.updateMatrixWorld(true);
      return { sink, short };
    }
    /** Where a joint would be if it were not moved from its place on its parent. */
    const restWorld = (n) => {
      const q = parentOf(n);
      return rest[n].clone().applyQuaternion(Wq[q]).add(Wp[q]);
    };
    const ears = { 1: 0, '-1': 0 }; // the odd flick
    const seat = { rider, tack: tack === 'all' ? 'saddle' : tack };

    // ------------------------------------------------------------ small fixed parts
    function solid(part, pos, nor, idx, bone, form, was = pos) {
      if (!built(part)) return null;
      const n = pos.length / 3;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('built', new THREE.Float32BufferAttribute(was, 3));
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
      const was = []; // height on the grown horse, for the dark tips
      const [U, V] = [14, 12];
      const base = new V3(earAt[0], earAt[1], earAt[2] * m);
      const up = new V3(0.3, 1, 0.16 * m).normalize();
      const front = new V3(0.8, -0.2, 0.62 * m);
      front.addScaledVector(up, -front.dot(up)).normalize();
      const side = new V3().crossVectors(up, front);
      const size = 1.08 * wide('head') * (1 + 0.16 * young);
      for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
        const u = i / U;
        const f = ((j / V) * 2 - 1) * (2.3 - u * 0.75);
        const w = 0.0325 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.27 + u * 0.73)), 0.72) * size;
        const dir = front.clone().multiplyScalar(-Math.cos(f)).addScaledVector(side, Math.sin(f));
        const q = base.clone().addScaledVector(up, u * 0.162 * size).addScaledVector(front, (0.034 * u * u - 0.01 * Math.sin(u * Math.PI)) * size).addScaledVector(dir, w);
        q.z -= 0.024 * m * u * u;
        pos.push(q.x, q.y, q.z);
        was.push(1, 2.012 + u * 0.175, 0);
        nor.push(dir.x, dir.y, dir.z);
        form.push(1, 0.5 + 0.3 * Math.abs((j / V) * 2 - 1) ** 4);
        if (i < U && j < V) {
          const a = i * (V + 1) + j;
          idx.push(a, a + V + 1, a + 1, a + 1, a + V + 1, a + V + 2);
        }
      }
      solid('ear', pos, nor, idx, m > 0 ? 'earR' : 'earL', form, was);
    }
    const tubeMesh = (part, bone, pts, r, { closed = false, steps = 20, tone = 0.5 } = {}) => {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), steps, r, 6, closed);
      const n = g.attributes.position.count;
      return solid(part, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array), Array.from(g.index.array), bone, new Float32Array(n * 2).map((_, i) => (i % 2 ? tone : 1)));
    };
    const ball = (part, bone, p, r, tone = 0.5, long = 1, along) => {
      const g = new THREE.SphereGeometry(r, 10, 8);
      if (long !== 1) g.scale(1, long, 1);
      if (along) g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, along.clone().normalize()));
      g.translate(p.x, p.y, p.z);
      const n = g.attributes.position.count;
      return solid(part, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array), Array.from(g.index.array), bone, new Float32Array(n * 2).map((_, i) => (i % 2 ? tone : 1)));
    };
    for (const m of [1, -1]) {
      const s = m > 0 ? 'R' : 'L';
      const at = (x, y, z) => new V3(x, y + RY, z * m);
      tubeMesh('metal', 'rfoot' + s, [at(0.33, 0.9, 0.3), at(0.33, 0.95, 0.298), at(0.33, 1.01, 0.325), at(0.33, 1.035, 0.35), at(0.33, 1.01, 0.378), at(0.33, 0.95, 0.402), at(0.33, 0.9, 0.398)], 0.0065);
      tubeMesh('metal', 'rfoot' + s, [at(0.33, 0.895, 0.298), at(0.33, 0.893, 0.35), at(0.33, 0.895, 0.4)], 0.009);
      const b = new V3(A.bit[0], A.bit[1], (A.bit[2] + 0.008) * m);
      const ring = [];
      for (let i = 0; i < 12; i++) ring.push(new V3(b.x + Math.cos((i / 6) * Math.PI) * 0.026, b.y - 0.012 + Math.sin((i / 6) * Math.PI) * 0.026, b.z));
      tubeMesh('metal', 'head', ring, 0.0045, { closed: true });
      // cheekpiece: bit ring up to the headpiece
      tubeMesh('bridle', 'head', [b.clone(), ...A.cheek.map((q) => new V3(q[0], q[1], (q[2] + 0.005) * m))], 0.006, { steps: 30 });
      // the headcollar: a wider strap from the noseband up, with a ring where they meet
      const up = A.cheek.slice(1).map((q) => new V3(q[0], q[1], (q[2] + 0.006) * m));
      tubeMesh('collar', 'head', up, 0.0085 * wide('head'), { steps: 26 });
      const ringAt = [];
      for (let i = 0; i < 12; i++) ringAt.push(new V3(up[0].x + Math.cos((i / 6) * Math.PI) * 0.019 * wide('head'), up[0].y + Math.sin((i / 6) * Math.PI) * 0.019 * wide('head'), up[0].z + 0.004 * m));
      tubeMesh('buckle', 'head', ringAt, 0.0036 * wide('head'), { closed: true });
    }

    // ------------------------------------------------------------ what the rider wears: glasses, rings, beads
    const [EX, EY] = A.eyes;
    const onHead = (u, v, z) => new V3(...spot([EX + u, EY + v, z], 'rhead', true));
    if (rider) {
      const lens = [0.0342, -0.0035, 0.0248]; // middle (sideways, up) and radius of a lens
      const curve = (z) => 0.0865 - 5.2 * z * z; // the frame bends round the face
      for (const m of [1, -1]) {
        const s = m > 0 ? 'R' : 'L';
        const rim = [];
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const z = lens[0] + Math.cos(a) * lens[2];
          rim.push(onHead(curve(z), lens[1] + Math.sin(a) * lens[2] * 0.97, z * m));
        }
        tubeMesh('glasses', 'rhead', rim, 0.00135, { closed: true, steps: 48, tone: 0 });
        tubeMesh('glasses', 'rhead', [onHead(curve(0.058), 0.006, 0.0582 * m), onHead(0.066, 0.0065, 0.0655 * m), onHead(0.04, 0.006, 0.0715 * m), onHead(0.005, 0.004, 0.0745 * m), onHead(-0.012, -0.004, 0.0745 * m)], 0.0014, { tone: 1 });
        // small hoops, seen when the wind lifts her hair
        const hoop = [];
        for (let i = 0; i < 10; i++) hoop.push(onHead(0.0 + Math.cos((i / 5) * Math.PI) * 0.0085, -0.049 + Math.sin((i / 5) * Math.PI) * 0.0085, (0.0705 + 0.002 * Math.sin((i / 5) * Math.PI)) * m));
        tubeMesh('gold', 'rhead', hoop, 0.0011, { closed: true });
      }
      tubeMesh('glasses', 'rhead', [onHead(curve(0.01), 0.002, -0.0098), onHead(0.0895, 0.0068, -0.005), onHead(0.09, 0.0076, 0), onHead(0.0895, 0.0068, 0.005), onHead(curve(0.01), 0.002, 0.0098)], 0.0013, { tone: 1 });
      ball('gold', 'rhead', onHead(0.084, -0.0375, -0.0155), 0.0012); // nose stud
      {
        const ring = [];
        for (let i = 0; i < 10; i++) ring.push(onHead(0.0885 + 0.0012 * Math.cos((i / 5) * Math.PI), -0.0475 + Math.sin((i / 5) * Math.PI) * 0.0038, Math.cos((i / 5) * Math.PI) * 0.0042));
        tubeMesh('gold', 'rhead', ring, 0.00075, { closed: true });
        // a string of beads close round the neck
        const both = (half) => [...half.map((p) => new V3(...p)), ...half.slice(1, -1).reverse().map(([x, y, z]) => new V3(x, y, -z))];
        const round = both(data.anchors.beads);
        round.forEach((p, i) => {
          const dir = round[(i + 1) % round.length].clone().sub(round[(i + round.length - 1) % round.length]).normalize();
          if (i % 3 === 0) ball('bead', 'rneck', p, 0.0052, 0);
          else ball('bead', 'rneck', p, 0.0032, i % 6 < 3 ? 0.5 : 0.62, 1.7, dir);
        });
        // and a cord with a small charm
        const cord = data.anchors.cord;
        tubeMesh('bead', 'ribs', [...cord.map((p) => new V3(...p)), ...cord.slice(0, -1).reverse().map(([x, y, z]) => new V3(x, y, -z))], 0.0017, { steps: 48, tone: 0 });
        const [cx, cy] = cord[cord.length - 1];
        ball('bead', 'ribs', new V3(cx + 0.004, cy - 0.01, 0), 0.0052, 1, 1.5);
      }
    }

    // ------------------------------------------------------------ hair
    // A guide is a short chain hung from the skin. Each guide carries a few ribbons, like a lock of hair.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const span = (a, b) => a + rnd() * (b - a);
    const systems = [];
    const lines = []; // things redrawn every frame: braids, reins, stirrup leathers
    function hair(part, guides, { nodes = 7, steps = 12, stiff = 0.2, droop = 1, drag = 2.2, damp = 0.94, balls }) {
      const list = guides.map((g) => ({ ...g, x: [], o: [], root: new V3(), rest: new V3(), lead: (g.path || []).slice(0, -1).map(() => new V3()), line: [] }));
      const ribbons = [];
      for (const g of list) for (let i = 0; i < g.ribbons; i++) ribbons.push({ g, a: span(-1, 1), b: span(-0.6, 1), len: span(0.72, 1), w: g.width * span(0.6, 1.15), wave: span(0, 6.28), curl: g.curl * span(0.5, 1.4), seed: rnd(), up: g.path ? span(0, 0.0045) : 0 });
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
        // the part of a lock that lies on the head just goes where the head goes
        gd.lead.forEach((q, i) => carry(gd.at.w[0][0], w.fromArray(gd.path[i]), q));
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
        if (!list[0].x.length) reset(); // the first time, if nobody has called settle()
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
      // Everything about a ribbon that is the same in every frame is worked out once: which points of its lock
      // each step lies between, and in what shares (four for the place, four for the direction).
      const at4 = new Uint8Array(ribbons.length * (steps + 1) * 4);
      const share = new Float32Array(ribbons.length * (steps + 1) * 8);
      const form = new Float32Array(ribbons.length * (steps + 1) * 6); // turn out, side, sway, wave, up, width
      ribbons.forEach((r, k) => {
        const gd = r.g;
        const count = gd.lead.length + nodes;
        const held = gd.lead.length / count;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const q = (k * (steps + 1) + i) * 2;
          const u = Math.min(count - 1.0001, t * r.len * (count - 1));
          const j = u | 0;
          const f = u - j;
          at4.set([Math.max(0, j - 1), j, j + 1, Math.min(count - 1, j + 2)], q * 2);
          share.set([
            0.5 * (-f + 2 * f * f - f * f * f), 0.5 * (2 - 5 * f * f + 3 * f * f * f), 0.5 * (f + 4 * f * f - 3 * f * f * f), 0.5 * (f * f * f - f * f),
            0.5 * (-1 + 4 * f - 3 * f * f), 0.5 * (-10 * f + 9 * f * f), 0.5 * (1 + 8 * f - 9 * f * f), 0.5 * (3 * f * f - 2 * f),
          ], q * 4);
          // a lock that starts on the head lies flat against it, then turns to the way its free end faces
          const free = held ? clamp((t * r.len - held * 0.6) / 0.45, 0, 1) : 1;
          const open = gd.spread * (0.25 + 0.75 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.5)) * (held ? 0.55 + 0.45 * free : 1);
          form.set([
            held ? 1 - clamp((t * r.len - held * 0.5) / 0.6, 0, 1) : 0,
            r.a * open,
            r.curl * t * free,
            t * gd.waves + r.wave,
            r.up + r.b * open * (held ? 0.12 + 0.38 * free : 0.5) + Math.cos(t * gd.waves * 0.9 + r.wave) * r.curl * 0.5 * t * free,
            i === steps ? 0 : r.w * Math.pow(Math.sin(Math.PI * (gd.blunt ? 0.3 + 0.7 * Math.pow(t, 1.6) : 0.16 + 0.84 * t)), 0.65),
          ], q * 3);
        }
      });
      const hub = new V3();
      const face = new V3();
      const line = new Float32Array(64 * 3);
      function build(time) {
        carry('rhead', w.set(EX - 0.018, EY + 0.02, 0), hub);
        for (const gd of list) gd.line = [...gd.lead, ...gd.x]; // the braids are drawn along these
        let k = 0;
        let q = 0;
        let was = null;
        for (const r of ribbons) {
          const gd = r.g;
          if (gd !== was) {
            was = gd;
            face.copy(gd.out).applyQuaternion(Wq[gd.at.w[0][0]]);
            let i = 0;
            for (const p of gd.line) (line[i++] = p.x), (line[i++] = p.y), (line[i++] = p.z);
          }
          for (let i = 0; i <= steps; i++, q++) {
            let cx = 0, cy = 0, cz = 0, tx = 0, ty = 0, tz = 0;
            for (let j = 0; j < 4; j++) {
              const n = at4[q * 4 + j] * 3;
              const a = share[q * 8 + j];
              const b = share[q * 8 + 4 + j];
              cx += line[n] * a;
              cy += line[n + 1] * a;
              cz += line[n + 2] * a;
              tx += line[n] * b;
              ty += line[n + 1] * b;
              tz += line[n + 2] * b;
            }
            let l = Math.sqrt(tx * tx + ty * ty + tz * tz);
            if (l < 1e-5) [tx, ty, tz, l] = [gd.rest.x, gd.rest.y, gd.rest.z, 1];
            tx /= l;
            ty /= l;
            tz /= l;
            let ox = face.x, oy = face.y, oz = face.z;
            const flat = form[q * 6];
            if (flat) {
              const hx = cx - hub.x, hy = cy - hub.y, hz = cz - hub.z;
              const h = flat / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
              ox += hx * h - ox * flat;
              oy += hy * h - oy * flat;
              oz += hz * h - oz * flat;
            }
            const d = ox * tx + oy * ty + oz * tz;
            ox -= tx * d;
            oy -= ty * d;
            oz -= tz * d;
            l = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
            ox /= l;
            oy /= l;
            oz /= l;
            const sx = ty * oz - tz * oy, sy = tz * ox - tx * oz, sz = tx * oy - ty * ox;
            const side = form[q * 6 + 1] + Math.sin(form[q * 6 + 3] + time * 1.5) * form[q * 6 + 2];
            const up = form[q * 6 + 4];
            cx += sx * side + ox * up;
            cy += sy * side + oy * up;
            cz += sz * side + oz * up;
            const wide = form[q * 6 + 5];
            for (let e = -1; e < 2; e++, k += 3) {
              const a = e * wide;
              const h = e ? 0 : wide * 0.4;
              pos[k] = cx + sx * a + ox * h;
              pos[k + 1] = cy + sy * a + oy * h;
              pos[k + 2] = cz + sz * a + oz * h;
              nor[k] = ox + sx * e * 0.7;
              nor[k + 1] = oy + sy * e * 0.7;
              nor[k + 2] = oz + sz * e * 0.7;
            }
          }
        }
        g.attributes.position.needsUpdate = true;
        g.attributes.normal.needsUpdate = true;
      }
      systems.push({ reset, step, build, part, list });
      return { mesh, list };
    }
    const capsule = (a, pa, b, pb, r0, r1 = r0) => {
      const c = { a: new V3(), b: new V3(), r0: r0 * wide(a), r1: r1 * wide(b) };
      const A0 = new V3(...(grow ? grow.move(a, pa) : pa));
      const B0 = new V3(...(grow ? grow.move(b, pb) : pb));
      return () => {
        carry(a, A0, c.a);
        carry(b, B0, c.b);
        return c;
      };
    };
    const neckBalls = [
      capsule('chest', [0.42, 1.5, 0], 'neck2', [0.68, 1.725, 0], 0.115, 0.078),
      capsule('neck2', [0.68, 1.725, 0], 'neck2', [0.8, 1.875, 0], 0.078, 0.066),
      capsule('neck2', [0.8, 1.875, 0], 'head', [0.93, 1.98, 0], 0.066, 0.056),
      capsule('chest', [0.55, 1.45, 0], 'neck2', [0.755, 1.675, 0], 0.14, 0.098),
      capsule('neck2', [0.755, 1.675, 0], 'neck2', [0.9, 1.84, 0], 0.098, 0.08),
      capsule('head', [1.01, 1.95, 0], 'head', [1.16, 1.76, 0], 0.1, 0.08),
      capsule('chest', [0.45, 1.46, 0.08], 'chest', [0.58, 1.2, 0.13], 0.12, 0.11),
    ];
    const manes = [];
    // a foal's mane is a short brush that stands up, its tail a curly wisp
    const maneSize = 1.28 * (0.24 + 0.76 * T ** 1.4);
    const maneWide = 1.28 * (0.62 + 0.38 * T);
    A.mane.slice(1, 27).forEach((at, i, all) => {
      const f = i / (all.length - 1);
      for (const s of [0, 1]) manes.push({
        at, dir: new V3(-0.2, 0.55 - s * 0.45 + 0.9 * young, (0.7 + s * 0.35 + span(-0.12, 0.12)) * (1 - 0.75 * young) * (young > 0.4 && i % 2 ? -0.6 : 1)).normalize(), out: new V3(0, 0.25, 1).normalize(),
        len: (0.3 + 0.1 * Math.sin(f * Math.PI)) * span(0.8, 1.1) * maneSize, width: 0.017 * maneWide, ribbons: 3, spread: 0.022, curl: 0.012, waves: 5, phase: span(0, 6.28), lift: 0.006 + s * 0.012,
      });
    });
    for (let i = 0; i < 7; i++) manes.push({
      at: { p: A.forelock[i], w: [['head', 1]] }, dir: new V3(0.85, 0.3, (i - 3) * 0.12 + 0.1).normalize(), out: new V3(0.75, 0.65, 0.1).normalize(),
      len: span(0.17, 0.26) * maneSize, width: 0.013 * maneWide, ribbons: 3, spread: 0.014, curl: 0.01, waves: 5, phase: span(0, 6.28), lift: 0.008,
    });
    hair('mane', manes, { nodes: 7, stiff: 0.22 + 0.5 * young, droop: 1.4 - 1.1 * young, drag: 2.8, balls: () => neckBalls.map((f) => f()) });

    const tailBalls = [
      capsule('hips', [-0.64, 1.35, 0.09], 'hips', [-0.64, 1.35, -0.09], 0.215),
      capsule('thighR', [-0.67, 1.22, 0.12], 'gaskinR', [-0.67, 0.92, 0.15], 0.175, 0.1),
      capsule('thighL', [-0.67, 1.22, -0.12], 'gaskinL', [-0.67, 0.92, -0.15], 0.175, 0.1),
    ];
    const tails = [];
    for (let i = 0; i < 26; i++) {
      const at = A.tail[Math.min(4, (i / 5.4) | 0)];
      const a = i * 2.4;
      tails.push({
        at: { p: [at.p[0], at.p[1], at.p[2] + Math.sin(a) * 0.018 * wide('dock')], w: at.w }, dir: new V3(-0.75, -0.3 + 0.2 * Math.cos(a), 0.3 * Math.sin(a)).normalize(), out: new V3(-0.5, 0.35 * Math.cos(a), Math.sin(a) + 0.4).normalize(),
        len: span(0.76, 1.0) * 1.08 * (0.3 + 0.7 * T), width: 0.021 * maneWide, ribbons: 5, spread: 0.045 * wide('dock'), curl: 0.026, waves: 6 + 5 * young, phase: a, lift: 0.01,
      });
    }
    hair('tail', tails, { nodes: 9, steps: 16, stiff: 0.3, droop: 1.5, drag: 1.7, balls: () => tailBalls.map((f) => f()) });

    if (rider) {
      const y = RY;
      const backBalls = [
        capsule('rhead', [EX - 0.012, EY + 0.03, 0], 'rhead', [EX - 0.02, EY - 0.01, 0], 0.079, 0.074),
        capsule('rhead', [EX + 0.018, EY - 0.03, 0], 'rneck', [EX - 0.01, EY - 0.12, 0], 0.062, 0.05),
        capsule('ribs', [0.02, 2.108 + y, 0.13], 'ribs', [0.02, 2.108 + y, -0.13], 0.056),
        capsule('ribs', [0.022, 2.16 + y, 0.05], 'ribs', [0.022, 2.16 + y, -0.05], 0.05),
        capsule('ribs', [0.022, 2.07 + y, 0.045], 'waist', [0.026, 1.8 + y, 0.025], 0.114, 0.104),
        capsule('ribs', [0.022, 2.07 + y, -0.045], 'waist', [0.026, 1.8 + y, -0.025], 0.114, 0.104),
        capsule('rarmR', [0.027, 2.088 + y, 0.156], 'rarmR', [0.062, 1.905 + y, 0.202], 0.045, 0.036),
        capsule('rarmL', [0.027, 2.088 + y, -0.156], 'rarmL', [0.062, 1.905 + y, -0.202], 0.045, 0.036),
      ];
      const hairSize = 1.12;
      const locks = [];
      const flip = (p, m) => [p[0], p[1], p[2] * m];
      for (const l of A.locks) for (const m of [1, -1]) {
        const path = l.path.map((p) => flip(p, m));
        const end = path[path.length - 1];
        const out = new V3(end[0] - EX + 0.02, 0.05, end[2]).normalize();
        locks.push({
          path, at: { p: end, w: [['rhead', 1]] }, out, dir: new V3(out.x * 0.12, -1, out.z * 0.12).normalize(),
          len: (l.fringe ? 0.15 : 0.27 + 0.07 * l.f) * span(0.84, 1.1) * hairSize, width: l.fringe ? 0.0062 : 0.0098, ribbons: l.fringe ? 5 : l.layer ? 7 : 6, spread: l.fringe ? 0.007 : 0.0155, curl: 0.009, waves: 5, phase: span(0, 6.28), lift: 0.006 + l.layer * 0.006, tone: l.layer, blunt: true,
        });
      }
      hair('hair', locks, { nodes: 8, steps: 20, stiff: 0.05, droop: 1.2, drag: 2.0, balls: () => backBalls.map((f) => f()) });

      // A thin braid each side, over the loose hair: three strands wound round a hanging line, with two gold cuffs.
      {
        const guides = [1, -1].map((m) => {
          const path = A.braid.map((p) => flip(p, m));
          return { path, at: { p: path[path.length - 1], w: [['rhead', 1]] }, out: new V3(0.2, 0, m).normalize(), dir: new V3(0.05, -1, 0.1 * m).normalize(), len: 0.23 * hairSize, width: 0, ribbons: 1, spread: 0, curl: 0, waves: 0, phase: m, lift: 0.021, tone: 0 };
        });
        const { mesh: ghost, list } = hair('hair', guides, { nodes: 8, steps: 2, stiff: 0.05, droop: 1.2, drag: 1.5, balls: () => backBalls.map((f) => f()) });
        ghost.visible = false;
        ghost.ghost = true;
        const [K, J] = [84, 5];
        const n = list.length * 3 * (K + 1) * (J + 1);
        const pos = new Float32Array(n * 3);
        const nor = new Float32Array(n * 3);
        const strand = new Float32Array(n * 4);
        const idx = [];
        const cuffs = [0.5, 0.78];
        const goldPos = [];
        let v = 0;
        list.forEach((g, gi) => { for (let q = 0; q < 3; q++) for (let i = 0; i <= K; i++) for (let j = 0; j <= J; j++, v++) {
          strand.set([(i / K) * 0.6, j / J, 0.2 + q * 0.25 + gi * 0.07, 2], v * 4);
          if (i < K && j < J) idx.push(v, v + J + 1, v + 1, v + 1, v + J + 1, v + J + 2);
        } });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('strand', new THREE.BufferAttribute(strand, 4));
        g.setIndex(idx);
        const mesh = new THREE.Mesh(g);
        mesh.frustumCulled = false;
        mesh.part = 'hair';
        group.add(mesh);
        meshes.push(mesh);
        for (const gd of list) for (const at of cuffs) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.011, 10, 1, true));
          c.frustumCulled = false;
          c.part = 'gold';
          c.geometry.setAttribute('form', new THREE.Float32BufferAttribute(new Float32Array(c.geometry.attributes.position.count * 2).map((_, i) => (i % 2 ? 0.5 : 1)), 2));
          group.add(c);
          meshes.push(c);
          goldPos.push([c, gd, at]);
        }
        const [c, d, t, o, sd, hub, w] = [0, 0, 0, 0, 0, 0, 0].map(() => new V3());
        const spine = (gd, u, into) => {
          const X = gd.line;
          const f = Math.min(X.length - 1.0001, u * (X.length - 1));
          const i = f | 0;
          const k = f - i;
          const [p0, p1, p2, p3] = [X[Math.max(0, i - 1)], X[i], X[i + 1], X[Math.min(X.length - 1, i + 2)]];
          for (const a of ['x', 'y', 'z']) into[a] = 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * k + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * k * k + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * k * k * k);
          return into;
        };
        const frameAt = (gd, u) => {
          spine(gd, u, c);
          spine(gd, Math.min(1, u + 0.02), d);
          t.copy(d).sub(c);
          if (t.lengthSq() < 1e-10) t.copy(c).sub(spine(gd, u - 0.02, d));
          t.normalize();
          o.copy(gd.out).applyQuaternion(Wq.rhead).lerp(w.copy(c).sub(hub).normalize(), Math.max(0, 1 - u * 1.6));
          o.addScaledVector(t, -o.dot(t)).normalize();
          sd.crossVectors(t, o);
        };
        lines.push(() => {
          carry('rhead', w.set(EX - 0.018, EY + 0.02, 0), hub);
          let k = 0;
          for (const gd of list) for (let q = 0; q < 3; q++) for (let i = 0; i <= K; i++) {
            const u = i / K;
            frameAt(gd, u);
            const a = u * 62 + (q * Math.PI * 2) / 3;
            const size = 0.0042 * (1 - 0.35 * u) * hairSize;
            const [ox, oy] = [Math.sin(a) * size, Math.sin(2 * a) * size * 0.42];
            for (let j = 0; j <= J; j++) {
              const e = (j / J) * Math.PI * 2;
              const [cs, sn] = [Math.cos(e), Math.sin(e)];
              const thick = size * 0.78 * (i === K ? 0.2 : 1);
              for (const [n, ax] of [[0, 'x'], [1, 'y'], [2, 'z']]) {
                nor[k + n] = sd[ax] * cs + o[ax] * sn;
                pos[k + n] = c[ax] + sd[ax] * (ox + cs * thick) + o[ax] * (oy + sn * thick);
              }
              k += 3;
            }
          }
          g.attributes.position.needsUpdate = true;
          g.attributes.normal.needsUpdate = true;
          for (const [m, gd, u] of goldPos) {
            frameAt(gd, u);
            m.position.copy(c);
            m.quaternion.setFromUnitVectors(Y, t);
            m.updateMatrixWorld(true);
          }
        });
      }
    }

    // ------------------------------------------------------------ reins and stirrup leathers
    // over: capsules the line is pulled tight round, on the side m (1 right, -1 left).
    function strapLine(part, from, to, sag, r, over, m_) {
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
      const run = Array.from({ length: N + 1 }, () => new V3());
      const least = new Float32Array(N + 1);
      lines.push(() => {
        from(a);
        to(b);
        run.forEach((q, i) => {
          const f = i / N;
          q.copy(a).lerp(b, f);
          q.y -= 4 * f * (1 - f) * sag;
          least[i] = -1;
        });
        if (over) {
          // how far out each point has to be to clear the neck, then a tight line through those
          for (const c of over()) {
            u.copy(c.b).sub(c.a);
            const ll = u.lengthSq();
            run.forEach((q, i) => {
              if (!i || i === N) return;
              const e = Math.max(0, Math.min(1, v.copy(q).sub(c.a).dot(u) / ll));
              v.copy(c.a).addScaledVector(u, e);
              const R = c.r0 + (c.r1 - c.r0) * e + 0.014;
              const d = R * R - (q.x - v.x) ** 2 - (q.y - v.y) ** 2;
              if (d > 0) least[i] = Math.max(least[i], v.z * m_ + Math.sqrt(d));
            });
          }
          for (let k = 0; k < 80; k++) for (let i = 1; i < N; i++) run[i].z = m_ * Math.max(least[i], ((run[i - 1].z + run[i + 1].z) / 2) * m_);
        }
        for (let i = 0; i <= N; i++) {
          p.copy(run[i]);
          t.copy(run[Math.min(N, i + 1)]).sub(run[Math.max(0, i - 1)]).normalize();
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
    if (built('rein')) for (const m of [1, -1]) {
      const s = m > 0 ? 'R' : 'L';
      const bit = new V3(A.bit[0], A.bit[1] - 0.03, (A.bit[2] + 0.01) * m);
      const palm = new V3(0.385, 1.745 + RY, 0.066 * m);
      strapLine('rein', (o) => carry('head', bit, o), (o) => carry('rhand' + s, palm, o), 0.035, [0.009, 0.004], () => neckBalls.slice(0, 5).map((f) => f()), m);
      const bar = new V3(0.2, 1.44 + RY, 0.3 * m);
      const eye = new V3(0.33, 1.035 + RY, 0.35 * m);
      strapLine('leather', (o) => carry('back', bar, o), (o) => carry('rfoot' + s, eye, o), 0, [0.013, 0.003]);
    }

    const wind = new V3();
    let clock = 0;
    /** Move the loose parts on by dt. blow: wind in m/s; a canter to the right feels like wind to the left. */
    let flow = (dt, blow) => {
      wind.fromArray(blow);
      clock += dt;
      for (const s of systems) s.step(dt, wind, clock);
    };
    function finish() {
      for (const s of systems) s.build(clock);
      for (const l of lines) l();
    }
    function settle(blow, seconds = 2.5) {
      for (const s of systems) s.reset();
      for (let t = 0; t < seconds; t += 1 / 60) flow(1 / 60, blow);
      lids.set(0, 0);
      life.horse = Math.max(life.horse, 1);
      life.rider = Math.max(life.rider, 1);
      finish();
    }
    /** Dress it: { rider, tack: 'saddle' | 'collar' | 'none' }, from what it was built with. */
    function show(what = {}) {
      Object.assign(seat, what);
      for (const m of meshes) if (!m.ghost) {
        const p = m.part;
        m.visible = RIDER.has(p) ? seat.rider && seat.tack === 'saddle' : SADDLERY.has(p) ? seat.tack === 'saddle' : p === 'collar' || p === 'buckle' ? seat.tack === 'collar' : true;
      }
      seat.rider = seat.rider && seat.tack === 'saddle' && rider;
    }
    show();

    // ------------------------------------------------------------ small signs of life
    // Blinks and flicks of the ear. lids: how far shut the horse's eyes and hers are, 0 to 1; paint.js reads it.
    const lids = new THREE.Vector2();
    const life = { horse: span(1, 4), rider: span(1, 3), ear: span(1, 3), side: 1, flick: 0 };
    const shut = (t) => (t < 0 && t > -0.2 ? Math.sin((-t / 0.2) * Math.PI) ** 0.6 : 0);
    function live(dt) {
      life.horse -= dt;
      life.rider -= dt;
      life.ear -= dt;
      lids.set(shut(life.horse), shut(life.rider * 1.2));
      if (life.horse < -0.2) life.horse = span(2.5, 7);
      if (life.rider < -0.2) life.rider = span(2, 5.5);
      if (life.ear < 0) (life.ear = span(1.2, 5)), (life.side = rnd() < 0.5 ? 1 : -1), (life.flick = 1);
      life.flick = Math.max(0, life.flick - dt * 2.6);
      ears[life.side] = Math.sin(life.flick * Math.PI) * 0.8;
      ears[-life.side] *= 0.9;
    }
    const step = flow;
    flow = (dt, blow) => {
      live(dt);
      step(dt, blow);
    };
    /** Where the sole of a hoof is: its toe and its heel, in the rig's own space. */
    const soles = {};
    for (const [id, bone, x0, x1] of [['F', 'hoof', 0.532, 0.65], ['H', 'hhoof', -0.753, -0.64]]) for (const s of ['R', 'L']) {
      soles[id + s] = [x1, x0].map((x) => new V3(...(grow ? grow.move(bone + s, [x, 0, bind[bone + s].z]) : [x, 0, bind[bone + s].z])));
      soles[id + s].forEach((v) => (v.z = bind[bone + s].z));
      soles[id + s].bone = bone + s;
    }
    const sole = (id) => soles[id].map((v) => carry(soles[id].bone, v));
    /** Free what this horse alone holds. Shapes shared with others of its age are kept. */
    function dispose() {
      const shared = new Set(kept.values());
      for (const m of meshes) {
        if (!shared.has(m.geometry)) m.geometry.dispose();
        for (const q of [m.material].flat()) if (q && q.dispose) q.dispose();
      }
      skeleton.dispose();
      if (me.mud) me.mud.dispose(); // paint.js keeps a picture of its mud here
      group.removeFromParent();
    }
    const me = { group, meshes, bones: byName, skeleton, bind, pose, flow: (dt, blow) => flow(dt, blow), finish, settle, show, seat, lids, carry, sole, dispose, at: Wp, anchors: A, age, grown: T, frame: { bones: BONES, height: 1.6 * (grow ? (bind.chest.y + 0.25 * wide('chest')) / 1.6 : 1) } };
    return me;
  };
  window.HorseRig.grown = grown;
})();
