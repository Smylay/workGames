// How the horse moves: which hoof is where and when, what the body does, and how she sits to it.
// No page code and no three.js, so it also runs in Node. rig.js turns the result into joints.
//
//   const h = HorseMoves.create({ bones: rig.frame.bones, ground: (x, z) => height });
//   h.ask.speed = 5.5;              // m/s. It picks the gait, and changes gait, by itself
//   h.ask.turn = 0.4;               // radians a second, positive to the left
//   h.step(dt); rig.pose(h.pose()); // once a frame
//   h.at                            // { x, y, z, heading }: put rig.group there
//
// Hooves are planted in the world. While one is on the ground it does not move, whatever the horse
// does; the legs are bent to reach it. So nothing slides on turns, slopes or changes of speed.
//
// In the horse's own space x is forward, y up, z to its right. A positive heading turns it to the left.
(function () {
  'use strict';
  const RAD = Math.PI / 180;
  const TAU = Math.PI * 2;
  const G = 9.81;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => ((t = clamp(t)), t * t * (3 - 2 * t));
  const ease5 = (t) => ((t = clamp(t)), t * t * t * (t * (t * 6 - 15) + 10));
  const wrap = (v) => v - Math.floor(v);
  const near0 = (v) => v - Math.round(v);
  const wave = (p) => Math.cos(p * TAU);
  /** Blend two poses, whatever they hold: numbers, lists and nested parts. */
  const mix = (a, b, t) => {
    if (typeof a === 'number') return typeof b === 'number' ? a + (b - a) * t : a;
    if (Array.isArray(a)) return a.map((v, i) => mix(v, b[i], t));
    if (a && typeof a === 'object') return Object.fromEntries(Object.keys(a).map((k) => [k, b[k] === undefined ? a[k] : mix(a[k], b[k], t)]));
    return t < 0.5 ? a : b;
  };
  /** A smooth line through [time, value] points. */
  const curve = (keys) => (t) => {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (keys[i + 1][0] < t) i++;
    const [a, b, c, d] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(n - 1, i + 2)]];
    const w = c[0] - b[0];
    const u = (t - b[0]) / w;
    const m0 = i ? ((c[1] - a[1]) / (c[0] - a[0])) * w : 0;
    const m1 = i < n - 2 ? ((d[1] - b[1]) / (d[0] - b[0])) * w : 0;
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * b[1] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[1] + (u3 - u2) * m1;
  };

  // ================================================================ gaits
  // land: when each hoof comes down, in parts of a stride. beat: seconds a stride takes at speed v.
  // step: how far the body travels over a hoof while it is down. lift: how high the fetlock is picked up.
  // tuck: how far the leg folds. roll: how far the heel has come up when the toe leaves. load: how far
  // the fetlock sinks under the weight. pull, reach: how far a hoof trails on behind and swings past.
  const GAITS = {
    walk: { easy: 1.6, land: { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 }, beat: (v) => 1.5 - 0.26 * v, step: 0.98, most: 0.63, lift: [0.075, 0.045], tuck: 0.55, roll: 42, load: 0.45, pull: 0.05, reach: 0.04 },
    trot: { easy: 3.5, land: { HL: 0, FR: 0, HR: 0.5, FL: 0.5 }, beat: (v) => 0.83 - 0.034 * v, step: 0.92, most: 0.46, lift: [0.17, 0.1], tuck: 0.85, roll: 46, load: 0.85, pull: 0.1, reach: 0.07 },
    canter: { easy: 5.8, land: { HL: 0, HR: 0.17, FL: 0.2, FR: 0.38 }, beat: (v) => 0.68 - 0.012 * v, step: 0.94, most: 0.38, lift: [0.24, 0.17], tuck: 1, roll: 50, load: 0.95, pull: 0.12, reach: 0.12 },
    gallop: { easy: 13, land: { HL: 0, HR: 0.13, FL: 0.33, FR: 0.5 }, beat: (v) => 0.56 - 0.0085 * v, step: 0.99, most: 0.3, lift: [0.3, 0.24], tuck: 1.1, roll: 55, load: 1.15, pull: 0.17, reach: 0.17 },
  };
  const ORDER = ['walk', 'trot', 'canter', 'gallop'];
  const UP = [2.3, 4.7, 8.8]; // speeds at which it changes up,
  const DOWN = [1.7, 3.9, 7.6]; // and down again
  const LEGS = ['FR', 'FL', 'HR', 'HL'];
  const MIRROR = { FR: 'FL', FL: 'FR', HR: 'HL', HL: 'HR' };

  // One leg through the air, from the toe leaving (0) to the hoof landing (1). Degrees from standing.
  const SWING = {
    F: {
      hoof: curve([[0, -52], [0.16, -88], [0.36, -112], [0.56, -98], [0.76, -42], [0.92, 3], [1, 3]]),
      pastern: curve([[0, -62], [0.16, -80], [0.36, -98], [0.56, -80], [0.76, -28], [0.92, 6], [1, 13]]),
      bend: curve([[0, 16], [0.14, 56], [0.33, 98], [0.52, 88], [0.72, 40], [0.88, 8], [1, 0]]), // knee
      rise: curve([[0, 0], [0.18, 0.62], [0.4, 1], [0.66, 0.62], [0.88, 0.1], [1, 0]]),
    },
    H: {
      hoof: curve([[0, -52], [0.16, -82], [0.36, -92], [0.56, -70], [0.76, -28], [0.92, 2], [1, 3]]),
      pastern: curve([[0, -60], [0.16, -72], [0.36, -80], [0.56, -58], [0.76, -18], [0.92, 6], [1, 12]]),
      bend: curve([[0, -15], [0.2, -2], [0.4, 7], [0.6, 6], [0.82, -2], [1, -5]]), // hock, on top of what the stifle does to it
      rise: curve([[0, 0], [0.16, 0.6], [0.36, 1], [0.6, 0.72], [0.85, 0.16], [1, 0]]),
    },
  };
  const PRESS = curve([[0, 12], [0.12, 17], [0.4, 27], [0.62, 18], [0.78, -2], [1, -62]]); // pastern while the hoof is down

  // ================================================================ the body in each gait
  // p: the phase, 0 when the left hind lands (right lead). v: speed.
  // y: height of the middle of the horse. Tilts are world degrees, head up is positive.
  const BODY = {
    halt: () => ({
      y: 0, pitch: 0, loin: 0, back: 0, chest: 0, neck1: 2, neck2: 2, head: 3, dock: 4, sway: 0, ears: 0.1,
      rider: { rise: [0, 0], pelvis: 0, waist: 0, ribs: -2, neck: -2, head: 0, look: 0, twist: 0, hands: [0.03, -0.05], feet: [-0.02, -0.03], toe: 6 },
    }),
    walk: (p) => {
      const nod = wave(2 * p - 0.72);
      return {
        y: -0.022 + 0.01 * wave(2 * p - 0.3), pitch: 0.8 * wave(2 * p - 0.55), loin: 0.7 * wave(2 * p - 0.1), back: 0, chest: 0,
        neck1: -7 + 3.2 * nod, neck2: -5 + 2.4 * nod, head: 0 + 2.4 * wave(2 * p - 0.62), dock: 9 + 2 * wave(2 * p), sway: 1.6 * wave(p - 0.2), ears: 0.25,
        rider: { rise: [0.008 * wave(2 * p - 0.2), 0], pelvis: -1 + 2.5 * wave(2 * p - 0.45), waist: -1 - 1.2 * wave(2 * p - 0.45), ribs: -2, neck: -3, head: -1, look: 0, twist: 1.5 * wave(p), hands: [0.045 - 0.012 * nod, -0.045], feet: [-0.02, -0.035], toe: 7 },
      };
    },
    trot: (p, v) => {
      const up = 0.5 - 0.5 * wave(p - 0.08); // rising: she sits as one pair lands and stands for the other
      const big = clamp((v - 2.2) / 2.6, 0, 1);
      return {
        y: -0.03 + (0.022 + 0.014 * big) * wave(2 * p - 0.9), pitch: 0.6 * wave(2 * p - 0.3), loin: 0.8 * wave(2 * p - 0.2), back: 0, chest: 0,
        neck1: 6 + 1.2 * wave(2 * p - 0.4), neck2: 4 + 1.2 * wave(2 * p - 0.42), head: 0 + 1.4 * wave(2 * p - 0.4), dock: 20 + 2 * wave(2 * p - 0.2), sway: 0, ears: 0.35,
        rider: { rise: [0.035 * up, 0.012 + 0.088 * up], pelvis: -7 - 9 * up, waist: -9 - 7 * up, ribs: -10 - 4 * up, neck: -8, head: -3, look: 0, twist: 0, hands: [0.05 - 0.03 * up, -0.03 - 0.03 * up], feet: [-0.02, -0.045], toe: 8 },
      };
    },
    canter: (p) => {
      const up = wave(p - 0.8);
      return {
        y: -0.02 + 0.045 * wave(p - 0.84), pitch: 4.6 * wave(p - 0.06), loin: 3 * up, back: 1.5 * up, chest: 0,
        neck1: 3 + 6 * wave(p - 0.05), neck2: -2 + 7 * wave(p - 0.07), head: 7 + 6 * wave(p - 0.12), dock: 34 + 6 * wave(p - 0.95), sway: 0, ears: 0.3,
        rider: { rise: [0, -0.02 + 0.01 * wave(p - 0.95)], pelvis: -4 + 4 * up, waist: -4 + 2 * up, ribs: -6, neck: -8, head: -4, look: 0, twist: 0, hands: [0.05, -0.03 + 0.012 * up], feet: [-0.02, -0.045], toe: 8 },
      };
    },
    gallop: (p, v) => {
      const up = wave(p - 0.86); // the back rounds as all four hooves gather under it
      const fast = clamp((v - 8) / 8, 0, 1);
      return {
        y: -0.05 + 0.035 * wave(p - 0.86), pitch: 3.6 * wave(p - 0.04), loin: 5 * up, back: 2 * up, chest: 0,
        neck1: -12 - 7 * fast + 6 * wave(p - 0.05), neck2: -12 - 6 * fast + 6 * wave(p - 0.08), head: 14 + 5 * wave(p - 0.12), dock: 44 + 5 * wave(p - 0.95), sway: 0, ears: -0.25 - 0.35 * fast,
        rider: { rise: [-0.05, 0.075 + 0.012 * wave(p - 0.3)], pelvis: -36 + 2 * up, waist: -41, ribs: -40, neck: -16, head: -5, look: 0, twist: 0, hands: [0.13, -0.035 + 0.01 * up], feet: [-0.02, -0.02], toe: 6 },
      };
    },
  };
  // Held shapes for the jump and the refusal. Leg lists are world angles, hip or shoulder down to hoof.
  const OVER = {
    y: 0, pitch: 0, loin: -7, back: -6, chest: -4, neck1: -24, neck2: -26, head: 7, dock: 30, sway: 0, ears: 0.6,
    rider: { rise: [-0.1, 0.1], pelvis: -50, waist: -54, ribs: -50, neck: -22, head: -8, look: 0, twist: 0, hands: [0.17, -0.03], feet: [-0.01, 0], toe: 4 },
  };
  const FOLD = { FR: [-10, 82, -62, -118, -128], FL: [-17, 72, -72, -126, -136], HR: [8, -84, -50, -104, -112], HL: [16, -77, -40, -96, -104] };
  const STOP = {
    y: -0.12, pitch: 9, loin: 9, back: 2, chest: -2, neck1: 24, neck2: 24, head: 17, dock: 12, sway: 0, ears: -1,
    rider: { rise: [0.1, 0.05], pelvis: -30, waist: -46, ribs: -58, neck: -18, head: 4, look: 0, twist: 0, hands: [0.2, -0.02], feet: [0.06, -0.02], toe: 16 },
  };
  const GRAZE = {
    y: -0.035, pitch: -3.2, loin: -1.5, back: -2, chest: -5, neck1: -82, neck2: -112, head: -33, dock: 2, sway: 0, ears: 0,
    rider: { rise: [0, 0], pelvis: 0, waist: -2, ribs: -6, neck: -10, head: -8, look: 0, twist: 0, hands: [0.14, -0.06], feet: [-0.02, -0.03], toe: 6 },
  };

  // ================================================================ the horse
  /** Lengths and standing places read off the joints, so a foal walks on its own legs. */
  function measure(bones) {
    const B = Object.fromEntries(bones.map(([n, , x, y, z]) => [n, [x, y, z]]));
    const leg = (hip, fet, hoof, sole) => ({ hip: B[hip], home: [sole[0], B[hoof][2]], fet: [B[fet][0] - B[hoof][0], B[fet][1] - B[hoof][1]], hoof: [B[hoof][0] - sole[0], B[hoof][1]], toe: sole[1] - sole[0] });
    const k = B.thighR[1] / 1.33; // how long the legs are, against the grown horse
    const w = B.hoofR[1] / 0.1;
    return {
      k,
      F: leg('armR', 'pasternR', 'hoofR', [B.hoofR[0] + 0.035 * w, B.hoofR[0] + 0.095 * w]),
      H: leg('thighR', 'hpasternR', 'hhoofR', [B.hhoofR[0] + 0.03 * w, B.hhoofR[0] + 0.088 * w]),
      mid: [(B.armR[0] + B.thighR[0]) / 2 + 0.1, B.hips[1]],
      hips: [B.hips[0], B.hips[1]],
    };
  }

  function create({ bones, ground = () => 0, x = 0, z = 0, heading = 0, seed = 1 } = {}) {
    const M = measure(bones);
    const k = M.k;
    const tempo = Math.sqrt(k); // short legs swing faster
    let rs = seed * 7919 + 13;
    const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);

    const me = {
      // tempo: 1.05 makes strides a twentieth quicker, and shorter; to keep it on the beat of a tune
      ask: { speed: 0, turn: 0, gait: null, lead: null, graze: false, look: 0, rest: true, tempo: 1 },
      at: { x, y: ground(x, z), z, heading }, speed: 0, turn: 0, gait: 'walk', lead: 'R', doing: 'halt', time: 0,
      quick: 2.6, // m/s² when speeding up
      brake: 2.6,
      events: [], // what happened in the last step: { type: 'hoof', leg, x, z, hard } and take-off, land, stop
    };
    let phase = 0;
    let slope = 0; // of the ground under it, degrees
    let bodyY = 0;
    let act = null; // a jump or a refusal in progress
    let waiting = null;
    let since = 9; // seconds since the last change of gait
    const legs = {};
    const params = { ...GAITS.walk, land: null };
    const halfWay = { u: 1 };
    let voices = { halt: { w: 1, ref: 0 } };

    // ---------------------------------------------------------------- between the horse's space and the world
    const out = (q) => {
      const c = Math.cos(me.at.heading);
      const s = Math.sin(me.at.heading);
      return [me.at.x + q[0] * c + q[1] * s, me.at.z - q[0] * s + q[1] * c];
    };
    const inn = (wx, wz) => {
      const c = Math.cos(me.at.heading);
      const s = Math.sin(me.at.heading);
      const [dx, dz] = [wx - me.at.x, wz - me.at.z];
      return [dx * c - dz * s, dx * s + dz * c];
    };
    const turned = (a, deg) => {
      const c = Math.cos(deg * RAD);
      const s = Math.sin(deg * RAD);
      return [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
    };
    /** Where the fetlock is when the hoof stands at (x, y), its heel raised and its pastern tilted. */
    const fetlockOver = (L, px, py, hoof, pastern) => {
      const tilt = L.slope;
      const h = turned([L.g.hoof[0] - L.g.toe, L.g.hoof[1]], hoof + tilt);
      const t = turned([L.g.toe, 0], tilt);
      const f = turned(L.g.fet, pastern + tilt);
      return [px + t[0] + h[0] + f[0], py + t[1] + h[1] + f[1]];
    };
    const lie = (wx, wz) => {
      const e = 0.12;
      const c = Math.cos(me.at.heading) * e;
      const s = -Math.sin(me.at.heading) * e;
      return Math.atan2(ground(wx + c, wz + s) - ground(wx - c, wz - s), 2 * e) / RAD;
    };

    for (const id of LEGS) {
      const kind = id[0];
      const g = M[kind];
      const side = id[1] === 'R' ? 1 : -1;
      const L = (legs[id] = { id, kind, side, g, home: [g.home[0], g.home[1] * side], extra: [0, 0], down: true, off: 0, f: 0, hoof: 0, pastern: 0, bend: 0, u: 0.4, s: 1, liftAt: 0.6, slope: 0, w: [0, 0, 0], fet: [0, 0, 0], tuck: 0.4, fold: 0, held: 0 });
      const [wx, wz] = out(L.home);
      L.w = [wx, ground(wx, wz), wz];
      L.slope = lie(wx, wz);
    }

    // ---------------------------------------------------------------- gaits and changing between them
    const landing = (name, lead) => Object.fromEntries(LEGS.map((id) => [id, GAITS[name].land[lead === 'L' ? MIRROR[id] : id]]));
    const voice = (name, lead) => (name === 'canter' || name === 'gallop' ? name + lead : name);
    function change(name, lead, fast) {
      const want = landing(name, lead);
      // the shift of the whole pattern that asks least of the legs
      let best = [Infinity, 0];
      for (let i = 0; i < 48; i++) {
        const g = i / 48;
        const cost = LEGS.reduce((a, id) => a + near0(want[id] + g - legs[id].off) ** 2, 0);
        if (cost < best[0]) best = [cost, g];
      }
      for (const id of LEGS) {
        const L = legs[id];
        L.offFrom = L.off;
        L.offTo = L.off + near0(want[id] + best[1] - L.off);
      }
      halfWay.u = fast ? 1 : 0;
      if (fast) for (const id of LEGS) legs[id].off = legs[id].offTo;
      const v = voice(name, lead);
      voices[v] = { w: fast ? 1 : (voices[v] && voices[v].w) || 0, ref: best[1], gait: name };
      me.gait = name;
      me.lead = lead;
      since = 0;
    }
    function choose() {
      const slowTo = me.ask.speed;
      let i = ORDER.indexOf(me.gait);
      if (me.ask.gait) i = ORDER.indexOf(me.ask.gait);
      else {
        const v = me.speed / tempo;
        while (i < 3 && v > UP[i] - (slowTo > me.speed ? 0.25 : 0)) i++;
        while (i > 0 && v < DOWN[i - 1]) i--;
      }
      // never skip more than one gait at a time, and give each a stride to settle
      const now = ORDER.indexOf(me.gait);
      if (i !== now) i = now + Math.sign(i - now);
      let lead = me.ask.lead || me.lead;
      const bend = me.turn / Math.max(1, me.speed);
      if (!me.ask.lead && Math.abs(bend) > 0.035) lead = bend > 0 ? 'L' : 'R';
      const leads = i > 1 && lead !== me.lead;
      if ((i !== now || leads) && halfWay.u >= 1 && since > 0.35) change(ORDER[i], lead);
    }
    const timing = () => {
      const v = me.speed / tempo;
      const of = (name) => {
        const g = GAITS[name];
        const t = (Math.max(0.36, g.beat(v)) * tempo) / clamp(me.ask.tempo, 0.85, 1.15);
        const stride = Math.max(0.05, me.speed * t);
        return { t, duty: Math.min(g.most, (g.step * k) / stride), lift: g.lift, tuck: g.tuck, roll: g.roll, load: g.load, pull: g.pull, reach: g.reach };
      };
      const to = of(me.gait);
      if (halfWay.u >= 1 || !params.from) return to;
      return mix(of(params.from), to, ease(halfWay.u));
    };

    // ---------------------------------------------------------------- one leg
    /** Where, in the horse's space now, a hoof should come down if it lands `ahead` seconds from mid-stance. */
    function place(L, ahead) {
      const narrow = 1 - 0.28 * ease(me.speed / 9);
      const bend = clamp(me.turn / Math.max(0.6, me.speed), -0.6, 0.6);
      const h = [L.home[0] + L.extra[0], L.home[1] * narrow + L.extra[1] - (bend * L.home[0] * L.home[0]) / 2];
      const a = me.turn * ahead;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const far = me.speed * ahead;
      return [h[0] * c + h[1] * s + far * Math.cos(a / 2), -h[0] * s + h[1] * c - far * Math.sin(a / 2)];
    }
    const fetNow = (L) => {
      // the fetlock in the horse's space, from a planted hoof
      const [px, pz] = inn(L.w[0], L.w[2]);
      const f = fetlockOver(L, px, L.w[1] - me.at.y, L.hoof, L.pastern);
      return [f[0], f[1], pz];
    };
    function raise(L, moving = [-me.speed, 0, 0]) {
      L.fet = L.down ? fetNow(L) : L.fet;
      L.from = [L.fet[0], L.fet[1] + me.at.y, L.fet[2]];
      L.was = { hoof: L.hoof, pastern: L.pastern, bend: L.bend };
      L.moving = moving;
      L.down = false;
      L.s = 0;
      L.liftAt = L.f;
    }
    function drop(L, spot) {
      const [wx, wz] = out(spot);
      L.w = [wx, ground(wx, wz), wz];
      L.slope = lie(wx, wz);
      L.down = true;
      L.held = 0; // seconds on the ground
      L.u = 0;
      L.s = 1;
      me.events.push({ type: 'hoof', leg: L.id, x: wx, y: L.w[1], z: wz, hard: clamp(me.speed / 12, 0.05, 1) });
    }
    /** How far the lowest part of a hoof is below the ground, for a leg in the air. */
    function dip(L) {
      const [fx, fy, fz] = L.fet;
      const tilt = L.slope;
      const f = turned(L.g.fet, L.pastern + tilt);
      const at = [fx - f[0], fy - f[1]]; // the joint inside the hoof
      let worst = 0;
      for (const e of [L.g.toe + 0.06 * k, L.g.toe - 0.058 * k]) {
        const q = turned([e - 0.06 * k - L.g.hoof[0], -L.g.hoof[1]], L.hoof + tilt);
        const [wx, wz] = out([at[0] + q[0], fz]);
        worst = Math.max(worst, ground(wx, wz) - me.at.y - at[1] - q[1]);
      }
      return worst;
    }
    /** A leg in the air: s goes from 0 to 1 over `span` seconds, to land at `spot`. */
    function swing(L, s, span, spot, P) {
      L.s = Math.max(L.s, clamp(s));
      s = L.s;
      const S = SWING[L.kind];
      const [wx, wz] = out(spot);
      const slopeTo = lie(wx, wz);
      L.slope = lerp(L.slope, slopeTo, ease(s));
      const gy = ground(wx, wz);
      const end = fetlockOver({ g: L.g, slope: slopeTo }, spot[0], gy, S.hoof(1) * P.tuck, S.pastern(1) * P.tuck);
      // leave and arrive at the speed of the ground, so there is no jerk at either end
      const go = (v, d) => (d < 1e-4 || Math.abs(v) < 1e-4 ? 0 : Math.sign(v) * d * (1 - Math.exp((-Math.abs(v) * span) / d)));
      const partA = (axis, d) => L.from[axis] + (s ? go(L.moving[axis] * s, d) : 0);
      const partB = (axis, v, d) => (s < 1 ? -go(v * (1 - s), d) : 0);
      const e = ease5(s);
      const scale = k * (L.kind === 'F' ? 1 : 0.9);
      const x = lerp(partA(0, P.pull * scale), end[0] + partB(0, -me.speed, P.reach * scale), e);
      const z = lerp(partA(2, 0.04), spot[1], e);
      const lift = P.lift[L.kind === 'F' ? 0 : 1] * k;
      const y = lerp(L.from[1], end[1], ease(s)) + lift * S.rise(s);
      L.fet = [x, y - me.at.y, z];
      const keep = 1 - ease(s / 0.4);
      const T = P.tuck;
      L.hoof = S.hoof(s) * T + (L.was.hoof - S.hoof(0) * T) * keep;
      L.pastern = S.pastern(s) * T + (L.was.pastern - S.pastern(0) * T) * keep;
      L.bend = S.bend(s) * (L.kind === 'F' ? T : 1) + (L.was.bend - S.bend(0) * (L.kind === 'F' ? T : 1)) * keep;
      L.fet[1] += dip(L);
    }
    /** A leg on the ground, u of the way through its turn there. */
    function stand(L, u, P, dt) {
      L.u = u;
      L.held += dt;
      const roll = ease((u - 0.72) / 0.28);
      const want = { hoof: -P.roll * roll * (0.6 + 0.4 * roll), pastern: u > 0.72 ? lerp(PRESS(u) * P.load, PRESS(u) * (P.roll / 50), roll) : PRESS(u) * P.load, bend: L.kind === 'F' ? 14 * roll * roll * P.tuck : lerp(lerp(-5, 0, ease(u / 0.3)), -15, ease((u - 0.45) / 0.55)) };
      const q = 1 - Math.exp(-dt * 60);
      for (const n in want) L[n] += (want[n] - L[n]) * q;
    }

    // ---------------------------------------------------------------- standing still
    const HALT = { lift: [0.05, 0.04], tuck: 0.42, pull: 0.02, reach: 0.02 };
    let fidget = 3;
    let resting = null;
    let grazing = 0;
    let bite = 0;
    function halt(dt) {
      const eat = me.ask.graze && me.speed < 0.05;
      grazing = clamp(grazing + (eat ? dt / 1.7 : -dt / 1.1));
      // grazing spreads the forelegs so the head can reach the grass
      const wide = 1 + 3.2 * (1 - k); // a foal's neck is short for its legs, so it has to straddle
      const want = { FL: [0.2, -0.02 * wide * wide], FR: [-0.13, 0.02 * wide * wide], HL: [0, 0], HR: [0, 0] };
      for (const id of LEGS) legs[id].extra = eat ? [want[id][0] * k * wide, want[id][1] * k] : [0, 0];
      fidget -= dt;
      if (fidget < 0) {
        fidget = 5 + rnd() * 6;
        resting = me.ask.rest && !eat && rnd() < 0.62 ? (rnd() < 0.5 ? 'HR' : 'HL') : null;
        if (eat && rnd() < 0.7) bite = 1;
      }
      if (me.speed > 0.05) resting = null;
      for (const id of LEGS) {
        const L = legs[id];
        if (L.down) {
          const rest = resting === id ? 1 : 0;
          const q = 1 - Math.exp(-dt * 3.2);
          L.hoof += (-34 * rest - L.hoof) * q;
          L.pastern += (-26 * rest - L.pastern) * q;
          L.bend += (0 - L.bend) * q;
          L.fold = 0;
          continue;
        }
        const hurry = clamp(Math.abs(me.turn) + me.speed * 2);
        const span = lerp(0.52, 0.34, hurry) * tempo;
        const spot = place(L, 0.24 * hurry);
        swing(L, L.s + dt / span, span, spot, HALT);
        if (L.s >= 1) drop(L, spot);
      }
      // square up: move whichever hoof is furthest from where it belongs. Never two on one side or end at once.
      const up = LEGS.filter((id) => !legs[id].down);
      if (up.length < 2) {
        let worst = [up.length ? 0.16 * k : 0.055 * k, null];
        for (const id of LEGS) {
          const L = legs[id];
          if (!L.down || (up[0] && (up[0][0] === id[0] || up[0][1] === id[1]) && legs[up[0]].s < 0.8)) continue;
          const [px, pz] = inn(L.w[0], L.w[2]);
          const q = place(L, 0);
          const d = Math.hypot(px - q[0], pz - q[1]);
          if (d > worst[0]) worst = [d, id];
        }
        if (worst[1]) raise(legs[worst[1]], [0, 0, 0]);
      }
    }

    // ---------------------------------------------------------------- moving
    function start() {
      // set off with whichever hind leg is further back
      const back = (id) => inn(legs[id].w[0], legs[id].w[2])[0] - legs[id].home[0];
      const first = back('HL') <= back('HR') ? 'HL' : 'HR';
      const want = landing('walk', 'R');
      for (const id of LEGS) legs[id].off = want[id];
      phase = Math.floor(phase) + want[first] + 0.56;
      voices = { halt: { w: 1, ref: 0 }, walk: { w: 0, ref: 0, gait: 'walk' } };
      me.gait = 'walk';
      halfWay.u = 1;
      params.from = null;
      for (const id of LEGS) {
        const L = legs[id];
        L.f = phase - L.off;
        L.turnNo = Math.floor(L.f);
        L.extra = [0, 0];
        if (!L.down) L.liftAt = wrap(L.f) * 0.999;
      }
      resting = null;
    }
    function go(dt) {
      const P = timing();
      since += dt;
      if (halfWay.u < 1) {
        halfWay.u = Math.min(1, halfWay.u + dt / (P.t * 1.05));
        for (const id of LEGS) legs[id].off = lerp(legs[id].offFrom, legs[id].offTo, ease(halfWay.u));
        if (halfWay.u >= 1) params.from = null;
      }
      phase += dt / P.t;
      const tDown = P.duty * P.t;
      for (const id of LEGS) {
        const L = legs[id];
        L.fold = 0;
        L.f = Math.max(L.f, phase - L.off);
        const f = wrap(L.f);
        const turnNo = Math.floor(L.f);
        const spot = place(L, tDown / 2);
        if (!L.down) {
          if (turnNo > L.turnNo) {
            drop(L, spot);
            L.turnNo = turnNo;
          } else {
            const from = Math.min(0.97, wrap(L.liftAt));
            swing(L, (f - from) / (1 - from), (1 - from) * P.t, spot, P);
          }
        }
        if (L.down) {
          L.turnNo = turnNo;
          const [px] = inn(L.w[0], L.w[2]);
          const behind = L.home[0] - px;
          stand(L, clamp(f / P.duty), P, dt);
          // toe off: its time is up, or the body has gone too far past it
          const late = me.speed > 2.5 * tempo ? behind > 0.47 * k : behind > 0.6 * k && LEGS.filter((id2) => !legs[id2].down).length < 3;
          if ((f >= P.duty && f < 0.96) || (late && L.held > 0.07 && f < 0.96)) raise(L);
        }
      }
    }

    // ---------------------------------------------------------------- jumping
    /**
     * What a fence takes at this speed. off: how far in front of it the middle of the horse is when the
     * take-off stride begins; far: how far it flies; stride: the length of a canter stride.
     */
    me.plan = ({ height = 1, spread = 0 } = {}, speed = me.speed) => {
      const push = Math.min(0.2, (1.14 * k) / Math.max(1, speed)); // no longer than its hind legs can reach
      const [rise, dropTo] = [0.1, 0.02];
      const top = Math.max(0.26, height * 0.56 + 0.07 + spread * 0.08);
      const v0 = Math.sqrt(2 * G * (top - rise));
      const up = v0 / G;
      const air = up + Math.sqrt((2 * (top - dropTo)) / G);
      const v = speed * 0.94;
      return { height, spread, push, rise, dropTo, top, v0, up, air, far: air * v, off: (push + up) * v + M.mid[0], stride: GAITS.canter.beat(speed / tempo) * tempo * speed };
    };
    /**
     * Jump. fence: { height, spread, distance }, distance being metres from h.at to the top rail, straight
     * ahead. The horse then lengthens or shortens its strides to meet it right, and takes off by itself.
     * Without a distance it jumps at its next stride, wherever that is. Returns false if it cannot.
     */
    me.jump = (fence = {}) => {
      if (act || waiting || me.speed < 2.2) return false;
      waiting = { kind: 'jump', fence, left: fence.distance === undefined ? null : fence.distance };
      return true;
    };
    /** Strides still to come before take-off, or null: for a game that counts them down. */
    me.strides = () => (waiting && waiting.left !== null ? waiting.strides || 0 : null);
    const SKID = 0.445; // seconds' worth of its speed that a refusal takes to stop in
    /** On the way to a fence: how fast to go so that a whole number of strides fits. True when this is the last. */
    function approach(dt) {
      if (waiting.left === null) return true;
      const plan = me.plan(waiting.fence);
      if (waiting.kind === 'stop') plan.off = me.speed * SKID + 1.5 * k; // room for its head and neck
      const d = waiting.left - plan.off;
      const outer = legs[me.lead === 'R' ? 'HL' : 'HR'];
      const part = 1 - wrap(outer.f);
      if (me.gait !== 'canter' && me.gait !== 'gallop') {
        waiting.strides = Math.max(0, d / plan.stride);
        return d < plan.stride * 0.5;
      }
      const n = Math.max(0, Math.round(d / plan.stride - part));
      waiting.strides = n + part;
      const ideal = clamp((me.speed * d) / Math.max(0.2, (n + part) * plan.stride), me.speed * 0.8, me.speed * 1.2);
      if (d > 0 && n + part > 0.3) me.speed += clamp(ideal - me.speed, -3.2 * dt, 3.2 * dt);
      return n === 0;
    }
    /** Stop dead. distance: metres to the fence it will not jump, or nothing to stop at the next stride. */
    me.refuse = ({ distance } = {}) => {
      if (act || me.speed < 2) return false;
      waiting = { kind: 'stop', left: distance === undefined ? null : distance };
      return true;
    };
    function begin() {
      act = waiting;
      waiting = null;
      if (act.kind === 'jump') Object.assign(act, me.plan(act.fence));
      act.t = 0;
      const right = me.lead === 'R';
      const [outer, inner, trail, front] = right ? ['HL', 'HR', 'FL', 'FR'] : ['HR', 'HL', 'FR', 'FL'];
      act.names = { outer, inner, trail, front };
      act.y0 = bodyY;
      act.speed = me.speed;
      act.fly = me.speed * 0.94;
      // meet the fence exactly: the top of the arc is over the rail
      if (act.kind === 'jump' && act.left !== null) act.fly = clamp((act.left - M.mid[0]) / (act.push + act.up), me.speed * 0.72, me.speed * 1.2);
      if (act.kind === 'jump') {
        const land = act.push + act.air;
        act.land = land;
        const brisk = act.push / 0.2; // a small horse, or a fast one, is off its forelegs sooner
        act.end = land + 0.29 * brisk;
        act.plan = {
          [outer]: { down: [0.0, act.push - 0.015], again: act.end, ahead: 0.3 },
          [inner]: { down: [0.045, act.push + 0.012], again: act.end + 0.17 * GAITS.canter.beat(me.speed), ahead: 0.36 },
          [trail]: { again: land, until: land + 0.165 * brisk, ahead: 0.3 },
          [front]: { again: land + 0.07 * brisk, until: land + 0.235 * brisk, ahead: 0.36 },
        };
        me.events.push({ type: 'take-off' });
        me.doing = 'jump';
      } else {
        act.end = 1.5;
        act.plan = { [outer]: { down: [0, 9], ahead: 0.36 }, [inner]: { down: [0.05, 9], ahead: 0.4 }, [trail]: { down: [0.17, 9], ahead: 0.34 }, [front]: { down: [0.25, 9], ahead: 0.42 } };
        me.doing = 'refuse';
      }
      for (const id of LEGS) {
        const L = legs[id];
        L.part = 0;
        if (!L.down) {
          const v = L.pace || [0, 0, 0];
          raise(L, v);
        }
      }
    }
    const AIR = { ...GAITS.canter, lift: [0.1, 0.06] };
    function perform(dt) {
      act.t += dt;
      const t = act.t;
      if (act.kind === 'stop') me.speed = act.speed * (1 - ease(t / 0.95)) ** 1.15;
      else me.speed = lerp(t < act.land ? act.speed : act.fly, t < act.land ? act.fly : act.speed, ease(t < act.land ? t / 0.08 : (t - act.land) / 0.3));
      for (const id of LEGS) {
        const L = legs[id];
        const p = act.plan[id];
        const spot = (gone) => {
          const q = place(L, 0);
          return [q[0] + p.ahead * k * gone, q[1]];
        };
        const first = p.down;
        if (act.kind === 'stop') {
          // braced and skidding: the hooves are pushed along in front of the horse until it stops
          if (!L.down) {
            swing(L, L.part ? 1 : t / Math.max(0.03, first[0]), Math.max(0.03, first[0]), spot(1), AIR);
            if (t >= first[0]) drop(L, spot(1)), (L.part = 1);
          }
          if (L.down) {
            if (L.part) {
              const [wx, wz] = out(spot(1 - 0.62 * ease((t - 0.3) / 0.75)));
              L.w = [wx, ground(wx, wz), wz];
            } else if (t > first[0] * 0.3) raise(L);
            stand(L, 0.3, { ...AIR, load: 1.1 }, dt);
          }
          continue;
        }
        if (first && L.part === 0) {
          // the last strides of the hind legs before take-off: both close together, well under the body
          if (!L.down) swing(L, first[0] ? t / first[0] : 1, Math.max(0.02, first[0]), spot(1), AIR);
          if (t >= first[0]) {
            if (!L.down) drop(L, spot(1));
            L.part = 1;
          }
        }
        if (first && L.part === 1) {
          stand(L, clamp((t - first[0]) / (first[1] - first[0])), { ...AIR, roll: 58 }, dt);
          if (t >= first[1]) {
            raise(L);
            L.part = 2;
            p.left = t;
          }
        }
        if (!first && L.part === 0) {
          if (L.down) {
            stand(L, 1, AIR, dt);
            raise(L);
          }
          L.part = 2;
          p.left = t;
        }
        if (L.part === 2) {
          const span = p.again - p.left;
          const s = (t - p.left) / span;
          swing(L, s, span, spot(id === act.names.outer || id === act.names.inner ? 0.9 : 1), AIR);
          const high = clamp(0.62 + act.top * 0.6, 0, 1);
          L.fold = high * (L.kind === 'F' ? ease((s - 0.12) / 0.3) * ease((0.9 - s) / 0.34) : ease((s - 0.1) / 0.26) * ease((0.94 - s) / 0.22));
          if (s >= 1) {
            L.fold = 0;
            drop(L, spot(id === act.names.outer || id === act.names.inner ? 0.9 : 1));
            L.part = 3;
            if (id === act.names.trail) me.events.push({ type: 'land' });
          }
        }
        if (L.part === 3 && p.until) {
          stand(L, clamp((t - p.again) / (p.until - p.again)), { ...AIR, load: 1.3 }, dt);
          if (t >= p.until) {
            raise(L);
            L.part = 4;
            p.left = t;
          }
        }
        if (L.part === 4) {
          // on the way to its first canter step after the jump
          const at = act.end + near0(GAITS.canter.land[me.lead === 'R' ? id : MIRROR[id]]) * GAITS.canter.beat(me.speed) - p.left;
          swing(L, (t - p.left) / at, at, place(L, 0.11), AIR);
        }
      }
      if (act.t >= act.end) finish();
    }
    function finish() {
      const was = act;
      act = null;
      me.doing = 'go';
      if (was.kind === 'stop') {
        me.speed = 0;
        me.ask.speed = 0;
        me.doing = 'halt';
        voices = { halt: { w: 1, ref: 0 } };
        me.events.push({ type: 'stop' });
        return;
      }
      // straight back into canter, with the outside hind just down
      const want = landing('canter', me.lead);
      phase = Math.ceil(phase);
      for (const id of LEGS) {
        const L = legs[id];
        L.off = want[id];
        L.f = phase - L.off;
        L.turnNo = Math.floor(L.f);
        if (!L.down) L.liftAt = wrap(L.f) - (L.s * (1 - wrap(L.f))) / Math.max(0.05, 1 - L.s);
        if (!L.down && L.liftAt < 0) L.liftAt = 0;
      }
      halfWay.u = 1;
      me.gait = 'canter';
      voices = { [voice('canter', me.lead)]: { w: 1, ref: 0, gait: 'canter' } };
      since = 0;
    }

    // ---------------------------------------------------------------- one step of time
    function tick(dt) {
      me.time += dt;
      const A = me.ask;
      if (!act && !(waiting && waiting.left !== null)) {
        const room = A.speed - me.speed;
        const rate = room > 0 ? me.quick * (me.speed < 1 ? 0.7 : 1) : me.brake;
        me.speed += clamp(room, -rate * dt, rate * dt);
      }
      const most = Math.min(1.7, 6 / Math.max(1, me.speed));
      const turnTo = clamp(A.turn, -most, most) * (act ? 0.25 : me.speed < 0.2 ? 0.8 : 1);
      me.turn += (turnTo - me.turn) * (1 - Math.exp(-dt * 5));
      const a = me.turn * dt;
      const c = me.at.heading + a / 2;
      me.at.heading += a;
      me.at.x += Math.cos(c) * me.speed * dt;
      me.at.z -= Math.sin(c) * me.speed * dt;

      // the lie of the land under the four hooves
      const g = (q) => {
        const [wx, wz] = out(q);
        return ground(wx, wz);
      };
      const reach = me.speed * 0.06;
      const fore = g([M.F.home[0] + reach, 0]);
      const hind = g([M.H.home[0] + reach, 0]);
      const span = M.F.home[0] - M.H.home[0];
      const q = 1 - Math.exp(-dt * 9);
      const flying = act && act.kind === 'jump';
      if (!flying || act.t < act.push || act.t > act.land) me.at.y += (hind + ((fore - hind) * -M.H.home[0]) / span - me.at.y) * q;
      slope += (Math.atan2(fore - hind, span) / RAD - slope) * q;

      const before = {};
      for (const id of LEGS) before[id] = legs[id].down ? null : legs[id].fet;
      if (act) perform(dt);
      else if (me.doing === 'halt') {
        halt(dt);
        if (A.speed > 0.15 && grazing < 0.35) {
          me.doing = 'go';
          start();
        }
      } else {
        // a jump or a stop begins as the outside hind would land
        const outer = legs[me.lead === 'R' ? 'HL' : 'HR'];
        const n = outer.turnNo;
        const old = me.gait;
        if (!waiting || waiting.left !== null) choose();
        if (me.gait !== old) params.from = old;
        const last = waiting && approach(dt);
        if (waiting && waiting.left !== null) waiting.left -= me.speed * dt;
        go(dt);
        if (last && outer.turnNo > n && legs[me.lead === 'R' ? 'HL' : 'HR'] === outer) begin();
        grazing = Math.max(0, grazing - dt / 0.8);
        if (me.speed < 0.28 && A.speed < 0.15 && me.gait === 'walk') {
          me.doing = 'halt';
          me.speed = Math.min(me.speed, 0.2);
        }
      }
      for (const id of LEGS) {
        const L = legs[id];
        const b = before[id];
        L.pace = b && !L.down ? L.fet.map((v, i) => (v - b[i]) / dt) : [-me.speed, 0, 0];
      }
      // fade the body from one way of going to the next
      const now = act ? null : me.doing === 'halt' ? 'halt' : voice(me.gait, me.lead);
      if (now && !voices[now]) voices[now] = { w: 0, ref: 0, gait: me.gait };
      if (now) {
        const step = dt / (now === 'halt' ? 0.55 : 0.42);
        for (const n in voices) {
          voices[n].w = clamp(voices[n].w + (n === now ? step : -step));
          if (!voices[n].w && n !== now) delete voices[n];
        }
      }
    }
    /** Move on by dt seconds, in small steps however long the frame was. */
    me.step = (dt) => {
      me.events = [];
      const n = Math.max(1, Math.ceil(dt / (1 / 90)));
      for (let i = 0; i < n; i++) tick(dt / n);
    };

    // ---------------------------------------------------------------- the pose
    const bodyIn = (name, v) => {
      if (name === 'halt') return BODY.halt();
      const b = BODY[v.gait](phase - v.ref, me.speed / tempo);
      if (name.endsWith('L')) b.rider.twist = -b.rider.twist;
      return b;
    };
    function shape() {
      let sum = 0;
      let b = null;
      for (const n in voices) {
        const v = voices[n];
        const w = ease(v.w);
        if (!w) continue;
        sum += w;
        const q = bodyIn(n, v);
        b = b ? mix(b, q, w / sum) : q;
      }
      return b || BODY.halt();
    }
    me.pose = () => {
      let b = shape();
      const t = me.time;
      let pitch = 0;
      if (act && act.kind === 'jump') {
        const J = act;
        const into = ease(J.t / (J.push * 0.95));
        const outOf = ease((J.t - J.land) / 0.34);
        const canter = BODY.canter(J.t < J.land ? 0 : (J.t - J.end) / GAITS.canter.beat(me.speed));
        b = mix(canter, OVER, into * (1 - outOf));
        // the middle of the horse: pushed up off the hind legs, thrown, caught on the forelegs
        const herm = (y0, m0, y1, m1, w, u) => {
          const u2 = u * u;
          const u3 = u2 * u;
          return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * m0 * w + (3 * u2 - 2 * u3) * y1 + (u3 - u2) * m1 * w;
        };
        const vLand = -Math.sqrt(2 * G * (J.top - J.dropTo));
        if (J.t < J.push) b.y = herm(J.y0, -0.7, J.rise, J.v0, J.push, J.t / J.push);
        else if (J.t < J.land) b.y = J.rise + J.v0 * (J.t - J.push) - (G / 2) * (J.t - J.push) ** 2;
        else b.y = herm(J.dropTo, vLand * 0.55, canter.y, 0, J.end - J.land, clamp((J.t - J.land) / (J.end - J.land)));
        const steep = 9 + J.top * 17;
        const apex = J.push + J.up;
        pitch = curve([[0, 4], [J.push * 0.55, steep * 0.62], [J.push, steep], [apex, steep * 0.12], [J.land, -steep * 0.86], [J.land + 0.13, -steep * 0.42], [J.end, 4]])(J.t);
        b.pitch = 0;
        b.neck1 += pitch * 0.55 + 10 * (1 - into);
        b.neck2 += pitch * 0.45;
        b.head += pitch * 0.35;
        // she folds as it rises, and sits up again to land
        const r = b.rider;
        const open = ease((J.t - apex) / (J.land - apex)) * (1 - outOf);
        r.pelvis += 26 * open;
        r.waist += 30 * open;
        r.ribs += 28 * open;
        r.neck += 8 * open;
        r.rise = [r.rise[0] + 0.02 * open, r.rise[1] - 0.02 * open];
        r.hands = [r.hands[0] - 0.03 * open, r.hands[1]];
        r.feet = [r.feet[0] + 0.05 * open, r.feet[1]];
      } else if (act) {
        const u = act.t;
        const hold = ease(u / 0.22) * (1 - ease((u - 0.95) / 0.55));
        const sit = BODY.halt();
        b = mix(mix(BODY.canter(u / 0.6), sit, ease((u - 0.2) / 0.5)), STOP, hold);
        // she goes up its neck, and sits back down
        const pitchOn = ease((u - 0.12) / 0.3) * (1 - ease((u - 0.72) / 0.6));
        const r = b.rider;
        const back = mix(sit.rider, STOP.rider, pitchOn);
        Object.assign(r, mix(r, back, ease(u / 0.2)));
        b.head += 5 * Math.sin(u * 13) * hold;
      } else if (me.doing === 'halt' || grazing > 0) {
        const still = voices.halt ? ease(voices.halt.w) : 0;
        b.neck1 += Math.sin(t * 1.3) * 1.2 * still;
        b.neck2 += Math.sin(t * 1.3 - 0.4) * 1.5 * still;
        b.head += Math.sin(t * 0.9) * 2 * still;
        b.pitch += Math.sin(t * 1.5) * 0.12 * still;
        if (grazing > 0) {
          const e = ease(grazing);
          b = mix(b, GRAZE, e);
          b.nose = { y: 0.035, share: e * e };
          b.head += (2.2 * Math.sin(t * 9) + 4 * Math.max(0, Math.sin(t * 1.1)) ** 6) * e;
          b.neck2 += 1.4 * Math.sin(t * 0.7) * e;
          b.neck1 += 1.2 * Math.sin(t * 0.7 - 0.5) * e;
        }
      }
      bodyY = b.y;
      // she and the horse look where they are going
      const bend = clamp((me.turn / Math.max(0.9, me.speed)) * 57.3, -34, 34);
      const body = bend * 0.95;
      const lean = -Math.atan((me.turn * me.speed) / G) / RAD;
      const drift = me.doing === 'halt' ? (Math.sin(t * 0.37 + seed) + 0.6 * Math.sin(t * 0.83 + seed * 2)) * 7 * (1 - 0.6 * grazing) : 0;
      const look = me.ask.look + drift;
      const rest = resting ? legs[resting].hoof / -34 : 0;
      b.lean = lean * 0.78 + (b.sway || 0) * 0.5;
      b.hang = rest * (resting === 'HR' ? 1 : -1) * 2.2; // the hip drops over a resting leg
      b.bow = [-body * 0.5, -body * 0.18, body * 0.18, body * 0.5];
      b.yaw = [body * 0.8 + look * 0.3, body * 1.15 + look * 0.65, body * 1.4 + look];
      b.rider.look += bend * 1.1 + look * 0.4;
      b.rider.twist += bend * 0.35;
      b.whisk = Math.sin(t * 2.1 + seed) * Math.max(0, Math.sin(t * 0.55 + seed)) ** 8 * 40 + bend * 0.2;
      // rider leans against a hill
      const tilt = (b.pitch || 0) + pitch + slope;
      const M0 = turned([M.hips[0] - M.mid[0], 0], tilt);
      b.at = [M.mid[0] + M0[0] - M.hips[0], b.y * k + M0[1]];
      b.pitch = tilt;
      for (const n of ['pelvis', 'waist', 'ribs']) b.rider[n] -= slope * 0.55;
      b.neck1 += slope * 0.5;
      b.legs = {};
      for (const id of LEGS) {
        const L = legs[id];
        const f = L.down ? fetNow(L) : L.fet;
        b.legs[id] = { fet: f, hoof: L.hoof + L.slope, pastern: L.pastern + L.slope, bend: L.bend, down: L.down ? 1 : 0, fold: L.fold, floor: L.fold ? ground(...out([f[0], f[2]])) - me.at.y : 0, shape: L.fold ? FOLD[id].map((v) => v + (pitch - 6) * 0.75) : null };
      }
      return b;
    };
    /** Where each hoof stands or swings: for dust, prints and tests. */
    me.hooves = () => Object.fromEntries(LEGS.map((id) => [id, { down: legs[id].down, at: [...legs[id].w] }]));
    me.stride = () => {
      const P = timing();
      const v = voices[voice(me.gait, me.lead)];
      // beat: how far through its stride, 0 when the first hind foot of this gait lands
      return { seconds: P.t, metres: P.t * me.speed, down: P.duty, phase: wrap(phase), beat: wrap(phase - (v ? v.ref : 0)) };
    };
    me.frame = M;
    /** Put it somewhere else, standing square. */
    me.place = (nx, nz, nh = 0) => {
      Object.assign(me.at, { x: nx, z: nz, heading: nh, y: ground(nx, nz) });
      me.speed = me.turn = 0;
      me.doing = 'halt';
      act = waiting = null;
      grazing = 0;
      voices = { halt: { w: 1, ref: 0 } };
      for (const id of LEGS) {
        const L = legs[id];
        const [wx, wz] = out(L.home);
        Object.assign(L, { down: true, w: [wx, ground(wx, wz), wz], hoof: 0, pastern: 0, bend: 0, fold: 0, extra: [0, 0], slope: lie(wx, wz) });
      }
    };
    return me;
  }

  const api = { create, measure, GAITS, LEGS };
  if (typeof window !== 'undefined') window.HorseMoves = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
