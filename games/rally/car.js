// Rally: the car. No page code, so it also runs in Node.
//
//   const car = Rally.makeCar(ground);        // ground(x, z, out): fills out.h, out.nx, out.ny, out.nz and out.surface
//                                             // ground.long(x, z, out), ground.short(x, z, out): metres of bump on top
//   car.place(x, z, heading);
//   car.step({ steer, throttle, brake, handbrake });   // one thousandth of a second
//   const then = car.save(); car.load(then);           // back to where it was, at the same speed
//
// A rigid body on four sprung wheels, 1000 steps a second. Nothing here is a "drift" or a "grip" switch: a slide, a
// flick, a car that tucks in when you lift or lands on its nose all come out of the same few forces.
//
//   Axes      x forward, y up, z right (body); y up (world). Heading 0 looks along +x, and turns left as it grows.
//   Wheels    0 front left, 1 front right, 2 rear left, 3 rear right. Each has its own mass, spring, damper and spin.
//   Tyres     grip against slip from surfaces.js, shared between turning and driving, with a short lag as the tyre winds up.
//   Contact   a tyre stands on six patches: left, middle and right, each front and back. A bump under one of them lifts,
//             tilts and holds back the wheel; a hole narrower than the wheel is only dipped into. See FOOT.
//   Drive     engine with a turbo that lags, clutch, five gears, four-wheel drive with the front and rear locked together,
//             a limited-slip differential at each end. The handbrake locks the rear wheels and lets go of their drive.
//
// The sizes and weights are those of a Rally2 car: 1,390 kg with its crew, 2.56 m wheelbase, 1.6 litre turbo, 420 Nm.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const G = 9.81;
  const DT = 1 / 1000;
  const RPM = 30 / Math.PI;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

  const SPEC = {
    mass: 1390,
    corner: 34, // kg that moves with each wheel
    roll: 520, // moments of inertia, kg m²
    yaw: 2050,
    pitch: 1900,
    front: 1.16, // the front axle is this far ahead of the centre of mass
    rear: 1.4,
    track: 1.6,
    cg: 0.5, // height of the centre of mass
    wheel: 0.32, // tyre radius
    wheelSpin: 1.15, // inertia of a wheel with its share of the shafts
    tyreSpring: 185000, // N/m. Tyre pressure, in effect: the best cure for a tyre that will not stay on the ground
    tyreDamp: 420,
    travel: 0.255, // suspension travel, from hanging to the end of the bump stop
    spring: [33000, 29000], // front, rear, at the wheel
    preload: 550,
    bump: [2700, 2450], // damping, slow part
    rebound: [4200, 3800],
    knee: 0.22, // m/s of damper speed after which it eases off
    ease: 0.42, // to this share, so that sharp bumps are swallowed
    deep: [0.1, 0.18], // from here to here in their travel the dampers get stiffer, as a rally car's do,
    catch: [3.5, 1.5], // by this much more going in and coming out: a jump is landed once, and small bumps stay soft
    bar: [3000, 18000], // anti-roll bars. The stiff end slides first: at the rear, so that the car turns in
    rollCentre: [0.05, 0.09],
    antiDive: [0.1, 0.12],
    lock: 0.6, // steering lock at the wheels, radians
    brakes: 6600, // Nm, all four together
    bias: 0.6, // share of that at the front
    handbrake: 3600,
    hold: 1, // extra grip in corners, on top of what the grip setting gives. 1 is none
    tip: 1.3, // grip that the extra never goes beyond
    bite: 1, // extra grip under braking, on top of what the brake setting gives. 1 is none
    engineSpin: 0.13,
    gears: [-12.8, 0, 13.4, 9.2, 6.85, 5.4, 4.35], // R, N, 1 to 5, final drive included
    drive: 0.9, // what is left after the gears
    // Preload Nm, lock on power, lock on the overrun. A locked axle wants to roll straight on: with 80 Nm and 0.42 at the
    // rear, the inner rear wheel pushed the car out of every slow corner. The lock on the overrun is what keeps the tail in
    // line when the driver lifts.
    lsd: { front: [10, 0.15, 0.12], rear: [20, 0.3, 0.34] },
    centre: 2400, // Nm the front-to-rear lock can hold
    drag: 0.78, // Cd × area
    lift: [0.32, 0.5], // downforce coefficient × area, front and rear
    power: 1, // share of the torque below
    idle: 1100,
    limit: 7400,
  };
  // Brake settings (B in the game). A car stops as hard as its tyres can hold the road, on tarmac as on snow, and the
  // brakes above can already lock every wheel. So stronger brakes alone change nothing: `bite` is grip that is made up.
  //   bite    grip along the road while the brake is down, times what the surface has. Cornering keeps the real grip
  //   power   the brakes themselves, times SPEC.brakes, so that they can use the bite
  //   front   added to SPEC.bias: the harder a car stops, the less its rear tyres can hold
  //   pedal   how fast a key puts the foot down, times the normal speed
  //   turn    how much of the brake pedal help takes away while the steering is held over (0 to 1). With less than 0.7
  //           the car stops harder in a corner and runs straight on
  //   slide   the same while the car is sideways
  //   tail    the brake lets go of the drive to the rear and drags those wheels, like a touch of handbrake
  //   locks   pedal help leaves locked wheels alone
  const BRAKES = {
    real: { name: 'Real', about: 'what the tyres can really hold', bite: 1, power: 1, front: 0, pedal: 1, turn: 0.72, slide: 0.6 },
    strong: { name: 'Strong', about: 'a third more than real', bite: 1.35, power: 1.4, front: 0.05, pedal: 1.6, turn: 0.72, slide: 0.6 },
    fierce: { name: 'Fierce', about: 'two thirds more than real', bite: 1.7, power: 1.8, front: 0.1, pedal: 2, turn: 0.72, slide: 0.6 },
    swing: { name: 'Swing', about: 'strong, and the tail comes round on hard ground', bite: 1.35, power: 1.4, front: 0.05, pedal: 1.6, turn: 0.72, slide: 0.6, tail: 0.1 },
    locking: { name: 'Locking', about: 'strong, but locked wheels do not steer', bite: 1.35, power: 1.4, front: 0.05, pedal: 1.6, turn: 0, slide: 0, locks: true },
  };
  // Cornering grip (H in the game). Real is what the surface has; the others are made up, like `bite` above. Only across
  // the wheels, front and rear: pulling away and braking stay as they are. The rear gets a little more than the front. The
  // other way round the car turns in no better, and spins when the driver lifts or brakes in a corner.
  const GRIPS = {
    real: { name: 'Real', about: 'what the tyres can really hold', hold: [1, 1] },
    more: { name: 'More', about: 'a third more than real', hold: [1.3, 1.42] },
    lots: { name: 'Lots', about: 'two thirds more than real, but on tarmac the same as more', hold: [1.6, 1.76] },
  };
  // Nm at full boost, by rpm. The air restrictor is what flattens it at the top.
  const TORQUE = [[0, 90], [1500, 170], [2000, 250], [2500, 335], [3000, 390], [3500, 415], [4000, 420], [4500, 416], [5000, 402], [5500, 370], [6000, 334], [6500, 298], [7000, 256], [7500, 205], [9000, 60]];
  function torqueAt(rpm) {
    for (let i = 1; i < TORQUE.length; i++) {
      if (rpm < TORQUE[i][0]) {
        const [r0, t0] = TORQUE[i - 1];
        const [r1, t1] = TORQUE[i];
        return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
      }
    }
    return 0;
  }

  // The tyre on bumpy ground, the way the enveloping model of MF-Swift does it (Schmeitz, Pacejka; the sizes below are not
  // theirs, they were checked against a round wheel, see t-rally-contact.cjs): the ground is felt through the
  // round front and back of the tyre, two cams that roll one behind the other. The height of each is the highest it is
  // pushed by anything under its curve. The difference between the two is the slope that the wheel climbs.
  const FOOT = {
    step: 0.05, // metres between the points looked at along the wheel
    reach: 6, // points looked at to the front and to the back of the hub
    apart: 1, // each cam is this many points from the middle: 0.1 m between the two
    across: 0.07, // the middle of the left and right thirds of the tread
    lean: 0.6, // a tyre that leans against a side slope takes back part of the push of that slope
  };
  /** How far the round of the tyre is above its lowest point, so many metres along: an ellipse with blunt ends. */
  const cam = (along, radius) => radius * (1 - (1 - Math.min(1, Math.abs(along) / radius) ** 1.8) ** (1 / 1.8));

  // Where the bodywork can touch the ground, in body axes from the centre of mass.
  const HULL = [];
  for (const side of [-1, 1]) {
    HULL.push([1.9, -0.22, 0.72 * side], [1.0, -0.29, 0.6 * side], [-0.2, -0.29, 0.7 * side], [-1.3, -0.26, 0.6 * side], [-1.95, -0.12, 0.72 * side]);
    HULL.push([1.75, 0.2, 0.86 * side], [0.6, 0.36, 0.9 * side], [-1.0, 0.36, 0.9 * side], [-1.95, 0.4, 0.82 * side]);
    HULL.push([0.25, 0.9, 0.58 * side], [-1.2, 0.92, 0.56 * side], [-1.85, 0.86, 0.5 * side]);
  }
  const HALF = { x: 1.98, z: 0.91 }; // the outline, for trees and posts

  function makeCar(ground, spec = {}) {
    const S = { ...SPEC, ...spec };
    const bumpy = !!ground.short;
    const sprung = S.mass - 4 * S.corner;
    const base = S.front + S.rear;
    const side = S.track / 2;
    // Spring squeeze at rest, so that the car sits at its design height on level ground.
    const share = [S.rear / base / 2, S.front / base / 2];
    const restLoad = share.map((k) => k * S.mass * G);
    const rest = [0, 0];
    const hang = [0, 0]; // hub height when hanging
    /** Call this after changing the springs: the car keeps its height. */
    function retune() {
      for (let a = 0; a < 2; a++) {
        rest[a] = (share[a] * sprung * G - S.preload) / S.spring[a];
        hang[a] = S.wheel - restLoad[a] / S.tyreSpring - S.cg - rest[a];
      }
    }
    retune();
    /** On a surface with this grip, front (0) or rear (1). Past about 1.3 g the car would lie on its side instead of turning,
     *  so grippy ground gets less of the extra. */
    function holds(mu, axle) {
      const extra = car.grip.hold[0] * S.hold - 1; // the front decides how much of it there is room for
      const share = extra > 0 ? clamp((S.tip / mu - 1) / extra) : 1;
      return 1 + (car.grip.hold[axle] * S.hold - 1) * share;
    }

    const car = {
      spec: S,
      brakes: BRAKES.real, // one of BRAKES
      grip: GRIPS.real, // one of GRIPS
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      qx: 0, qy: 0, qz: 0, qw: 1,
      wx: 0, wy: 0, wz: 0, // turning, in world axes
      f: [1, 0, 0], u: [0, 1, 0], r: [0, 0, 1],
      steer: 0,
      engine: S.idle / RPM, // rad/s
      gear: 1,
      gearTo: 1,
      shifting: 0, // seconds left of a gear change
      boost: 0,
      throttle: 0,
      brake: 0,
      handbrake: 0,
      cut: 0, // seconds left of the rev limiter's cut
      pull: 0, // how hard the driver is pulling away: works the clutch
      hold: false, // waiting on a start line: clutch down
      holds, // how many times harder the tyres of an axle hold in a corner than the surface says
      clutchSlip: 0,
      speed: 0, // m/s along the ground
      forward: 0, // m/s along the nose
      slide: 0, // radians between where the nose points and where the car goes; positive: the nose is to the left
      turning: 0, // rad/s, positive left
      gLong: 0, gLat: 0, gUp: 1, // smoothed, in g
      lift: 1, // the push up on the body this very moment, in g
      air: 0, // seconds since a wheel last touched
      time: 0,
      ticks: 0, // steps taken: not everything is looked at in every one
      events: [], // { type: 'shift' | 'land' | 'hit' | 'scrape' | 'limiter', force }, for whoever makes the noise
      obstacles: null, // (x, z) => [{ x, z, r }] close by
    };
    car.wheels = [0, 1, 2, 3].map((i) => ({
      i,
      axle: i < 2 ? 0 : 1,
      bx: i < 2 ? S.front : -S.rear,
      bz: i % 2 ? side : -side,
      s: rest[i < 2 ? 0 : 1], // spring squeeze, m
      sv: 0,
      spin: 0, // rad/s
      angle: 0, // how far it has turned, for drawing
      steer: 0,
      ux: 0, uy: 0, // how far the tyre is wound up, 1 is its best slip
      load: restLoad[i < 2 ? 0 : 1],
      down: true, // on the ground
      cells: new Float64Array(6), // N on each patch: front left, middle, right, then back left, middle, right
      climb: 0, tilt: 0, // slope of the bump it is on, along the wheel (up is positive) and across (up to the right)
      deep: false, // on the bump stop
      vx: 0, vy: 0, // speed of the tyre over the ground, along and across the wheel
      fx: 0, fy: 0,
      rho: 0, // slip, where 1 is the best grip
      rhoX: 0, // the part of it along the wheel: above 0 spinning, below 0 locking
      rub: 0, // m/s the rubber moves over the ground
      torque: 0,
      g: { h: 0, nx: 0, ny: 1, nz: 0, i: -1, surface: Rally.blankSurface() },
      // where it touches, for marks and dust
      px: 0, py: 0, pz: 0,
    }));
    const W = car.wheels;
    const hullG = { h: 0, nx: 0, ny: 1, nz: 0, i: -1, surface: Rally.blankSurface() };

    function place(x, z, heading = 0) {
      ground(x, z, hullG);
      Object.assign(car, {
        x, z, y: hullG.h + (bumpy ? ground.long(x, z, hullG) : 0) + S.cg,
        vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
        gear: 1, gearTo: 1, shifting: 0, boost: 0, throttle: 0, brake: 0, handbrake: 0, pull: 0, engine: S.idle / RPM, steer: 0,
        speed: 0, forward: 0, slide: 0, turning: 0, gLong: 0, gLat: 0, gUp: 1, air: 0,
      });
      // Lean with the slope, nose along the heading.
      const f = [Math.cos(heading), 0, -Math.sin(heading)];
      const n = [hullG.nx, hullG.ny, hullG.nz];
      const d = f[0] * n[0] + f[2] * n[2];
      const fl = Math.hypot(f[0] - n[0] * d, -n[1] * d, f[2] - n[2] * d);
      const F = [(f[0] - n[0] * d) / fl, (-n[1] * d) / fl, (f[2] - n[2] * d) / fl];
      const Rr = [F[1] * n[2] - F[2] * n[1], F[2] * n[0] - F[0] * n[2], F[0] * n[1] - F[1] * n[0]];
      quatFrom(F, n, Rr);
      for (const w of W) Object.assign(w, { s: rest[w.axle], sv: 0, spin: 0, ux: 0, uy: 0, load: restLoad[w.axle], down: true, rho: 0, rhoX: 0, rub: 0, steer: 0, torque: 0, fx: 0, fy: 0 });
      car.events.length = 0;
      basis();
    }

    function quatFrom(f, u, r) {
      const m00 = f[0], m10 = f[1], m20 = f[2], m01 = u[0], m11 = u[1], m21 = u[2], m02 = r[0], m12 = r[1], m22 = r[2];
      const tr = m00 + m11 + m22;
      let x, y, z, w, k;
      if (tr > 0) {
        k = Math.sqrt(tr + 1) * 2;
        [w, x, y, z] = [k / 4, (m21 - m12) / k, (m02 - m20) / k, (m10 - m01) / k];
      } else if (m00 > m11 && m00 > m22) {
        k = Math.sqrt(1 + m00 - m11 - m22) * 2;
        [w, x, y, z] = [(m21 - m12) / k, k / 4, (m01 + m10) / k, (m02 + m20) / k];
      } else if (m11 > m22) {
        k = Math.sqrt(1 + m11 - m00 - m22) * 2;
        [w, x, y, z] = [(m02 - m20) / k, (m01 + m10) / k, k / 4, (m12 + m21) / k];
      } else {
        k = Math.sqrt(1 + m22 - m00 - m11) * 2;
        [w, x, y, z] = [(m10 - m01) / k, (m02 + m20) / k, (m12 + m21) / k, k / 4];
      }
      Object.assign(car, { qx: x, qy: y, qz: z, qw: w });
    }

    function basis() {
      const { qx: x, qy: y, qz: z, qw: w, f, u, r } = car;
      f[0] = 1 - 2 * (y * y + z * z);
      f[1] = 2 * (x * y + w * z);
      f[2] = 2 * (x * z - w * y);
      u[0] = 2 * (x * y - w * z);
      u[1] = 1 - 2 * (x * x + z * z);
      u[2] = 2 * (y * z + w * x);
      r[0] = 2 * (x * z + w * y);
      r[1] = 2 * (y * z - w * x);
      r[2] = 1 - 2 * (x * x + y * y);
    }

    // ---------------------------------------------------------------- engine, gears, brakes
    /** Turn the wheels for one step. Clutch, locks and brakes are friction: each can only stop a difference, never overshoot. */
    function drive(dt, throttle, brake, handbrake) {
      const rpm = car.engine * RPM;
      if (car.shifting > 0) {
        car.shifting -= dt;
        if (car.shifting <= 0) {
          car.shifting = 0;
          car.gear = car.gearTo;
        }
      }
      const ratio = S.gears[car.gear + 1];
      const tail = (car.brakes.tail || 0) * clamp(brake * 12);
      const rearFree = handbrake > 0.1 || tail > 0;
      const wf = (W[0].spin + W[1].spin) / 2;
      const wr = (W[2].spin + W[3].spin) / 2;
      const shaft = rearFree ? wf : (wf + wr) / 2;

      // Engine. The turbo follows the throttle late; anti-lag keeps some of it when you lift.
      const breath = clamp((rpm - 1700) / 1700);
      const want = clamp(throttle * 1.15) * breath;
      const floor = 0.4 * breath * clamp((rpm - 2600) / 1200);
      const to = Math.max(want, floor);
      car.boost += ((to - car.boost) * dt) / (to > car.boost ? 0.28 - 0.12 * breath : 0.3);
      const friction = 24 + 0.0072 * rpm + 28 * (1 - throttle);
      let torque = -friction + throttle * (S.power * torqueAt(rpm) * (0.42 + 0.58 * car.boost) + friction);
      if (rpm < S.idle) torque += (S.idle - rpm) * 0.5;
      const top = car.hold ? 4600 : S.limit;
      if (car.cut > 0) car.cut -= dt;
      else if (rpm > top) {
        car.cut = 0.035;
        car.events.push({ type: 'limiter', force: 1 });
      }
      if (car.cut > 0) torque = -friction;

      let through = 0; // Nm at the gearbox output this step
      if (car.shifting > 0) {
        // The ignition cuts on the way up; on the way down the throttle is blipped to match.
        const match = shaft * S.gears[car.gearTo + 1];
        car.engine += (match - car.engine) * Math.min(1, dt * 45);
        torque = 0;
      }
      car.engine += (torque * dt) / S.engineSpin;
      // The clutch slips while pulling away, at revs that give the turbo something to work with, then locks.
      // The clutch foot goes by how hard the driver means to pull away, not by every twitch of the right foot: easing off
      // for wheelspin must not let the clutch drag the engine off its turbo.
      car.pull += (throttle - car.pull) * Math.min(1, dt / (throttle > car.pull ? 0.06 : 0.9));
      if (throttle < 0.05) car.pull = Math.min(car.pull, 0.3);
      const bite = 1250 + (Math.abs(car.gear) === 1 ? 2500 : 600) * car.pull;
      const road = Math.abs(shaft * ratio) * RPM;
      const grab = car.hold || car.shifting > 0 || !ratio ? 0 : 820 * clamp(Math.max((rpm - bite) / 1200, (road - Math.max(1150, bite - 900)) / 900));
      if (grab > 0) {
        const wheels = (rearFree ? 2 : 4) * S.wheelSpin;
        const rel = car.engine - ratio * shaft;
        const J = clamp(rel / (1 / S.engineSpin + (ratio * ratio) / wheels), -grab * dt, grab * dt);
        car.engine -= J / S.engineSpin;
        car.clutchSlip = rel;
        through = (J / dt) * ratio * (J * ratio * shaft > 0 ? S.drive : 1);
      }
      car.engine = Math.max(900 / RPM, car.engine); // the driver dips the clutch before it stalls

      const each = through / (rearFree ? 2 : 4);
      const Iw = S.wheelSpin;
      for (const w of W) {
        w.torque = rearFree && w.axle ? 0 : each;
        w.spin += (w.torque * dt) / Iw;
      }
      if (!rearFree) {
        // Front and rear shafts are locked together.
        const rel = (W[0].spin + W[1].spin - W[2].spin - W[3].spin) / 2;
        const J = clamp((rel * Iw) / 2, -(S.centre / 2) * dt, (S.centre / 2) * dt);
        for (const w of W) twist(w, w.axle ? J : -J, dt);
      }
      for (let a = 0; a < 2; a++) {
        const [pre, power, over] = a ? S.lsd.rear : S.lsd.front;
        const T = rearFree && a ? 0 : 2 * each;
        const hold = pre + Math.abs(T) * (T > 0 ? power : over);
        const L = W[a * 2];
        const R = W[a * 2 + 1];
        const J = clamp(((L.spin - R.spin) * Iw) / 2, -hold * dt, hold * dt);
        twist(L, -J, dt);
        twist(R, J, dt);
      }
      const front = Math.min(0.9, S.bias + car.brakes.front);
      for (const w of W) {
        let hold = brake * S.brakes * car.brakes.power * (w.axle ? 1 - front : front) * 0.5;
        if (w.axle) hold += Math.max(handbrake, tail) * S.handbrake * 0.5;
        if (hold > 0) twist(w, clamp(-w.spin * Iw, -hold * dt, hold * dt), dt);
      }
    }
    function twist(w, J, dt) {
      w.spin += J / S.wheelSpin;
      w.torque += J / dt;
    }

    // ---------------------------------------------------------------- tyre
    let bite = 1; // how much harder the tyres hold along the road just now
    /** Forces of one tyre along and across the wheel, into w.fx and w.fy. */
    function tyre(w, s, dt) {
      const load = w.load;
      const roll = S.wheel - Math.min(0.03, load / S.tyreSpring / 3);
      const sx = w.spin * roll - w.vx; // slip speeds: how fast the rubber moves over the ground
      const sy = -w.vy;
      const along = Math.abs(w.vx);
      const keep = 1 / (1 + (dt * along) / s.lag);
      w.ux = (w.ux + (dt * sx) / (s.lag * s.kx)) * keep;
      w.uy = (w.uy + (dt * sy) / (s.lag * s.ky)) * keep;
      let wound = Math.hypot(w.ux, w.uy);
      if (wound > 1) {
        w.ux /= wound;
        w.uy /= wound;
        wound = 1;
      }
      const rub = Math.hypot(sx, sy);
      const under = Math.max(along, 0.4);
      w.rhoX = sx / s.kx / under;
      const rho = Math.hypot(w.rhoX, sy / s.ky / under);
      w.rho = rho;
      w.rub = rub;
      const mu = s.mu * clamp(1 - s.load * (load / 3400 - 1), 0.6, 1.2);
      const F = mu * load * Rally.curve(s, wound) * (rho > 1 ? Rally.curve(s, rho) : 1);
      let dx = wound > 1e-6 ? w.ux / wound : 0;
      let dy = wound > 1e-6 ? w.uy / wound : 0;
      if (rho > 1 && rub > 0.05) {
        // A tyre that slides pulls straight against the way it slides.
        const k = clamp((rho - 1) / 3);
        dx += (sx / rub - dx) * k;
        dy += (sy / rub - dy) * k;
        const l = Math.hypot(dx, dy) || 1;
        dx /= l;
        dy /= l;
      }
      let fx = F * dx;
      let fy = F * dy;
      const pace = Math.hypot(w.vx, w.vy);
      if (pace < 2) {
        // Nearly still: stop the car rocking on its tyres.
        const c = 5200 * (1 - pace / 2);
        fx += c * sx;
        fy += c * sy;
        const most = mu * load;
        const f = Math.hypot(fx, fy);
        if (f > most) {
          fx *= most / f;
          fy *= most / f;
        }
      }
      if (s.plough > 0 && rub > 0.05) {
        const push = (load * s.plough * Math.min(1, rub / Math.max(pace, 3))) / rub;
        fx += push * sx * (w.spin * roll > w.vx === w.vx > 0 ? 0.35 : 1); // digging in with a spinning wheel helps less
        fy += push * sy;
      }
      if (bite !== 1 && fx * w.vx < 0) fx *= bite;
      fy *= car.holds(s.mu, w.axle);
      w.fx = fx;
      w.fy = fy;
      const drag = s.roll * load * S.wheel;
      w.spin -= (dt * (fx * roll + drag * clamp(w.spin * 2, -1, 1))) / S.wheelSpin;
    }

    // ---------------------------------------------------------------- the tyre on the ground
    const cams = Array.from({ length: FOOT.reach - FOOT.apart + 1 }, (_, j) => cam(j * FOOT.step, S.wheel));
    const line = new Float64Array(FOOT.reach * 2 + 1); // height of the bumps under the wheel, from back to front
    const rise = new Float64Array(6); // how far each patch is pushed up
    /** Load of a patch that is squeezed by c metres: the rubber, and below it the rim. */
    const patch = (c) => (c <= 0 ? 0 : (S.tyreSpring / 6) * c + (c > 0.055 ? 116667 * (c - 0.055) : 0));
    function flatFoot(w, bare) {
      w.load = patch(bare) * 6;
      w.cells.fill(w.load / 6);
      return Math.max(0, bare);
    }
    /** Stand the wheel on the bumps: sets w.load, w.cells, w.climb and w.tilt, and returns how far the tyre is squeezed. */
    function footprint(w, x, z, ax, az, lx, lz, bare) {
      const { step, reach, apart, across } = FOOT;
      const g = w.g;
      const end = reach * step;
      // The long bumps are nearly a plane under one tyre: three points give it.
      const mid = ground.long(x, z, g);
      const along = (ground.long(x + ax * end, z + az * end, g) - ground.long(x - ax * end, z - az * end, g)) / (2 * reach);
      const side = ground.long(x + lx * across, z + lz * across, g) - mid;
      for (let t = 0; t < 3; t++) {
        const bx = x + lx * across * (t - 1);
        const bz = z + lz * across * (t - 1);
        const base = mid + side * (t - 1);
        for (let j = -reach; j <= reach; j++) line[j + reach] = base + along * j + ground.short(bx + ax * step * j, bz + az * step * j, g);
        for (let c = 0; c < 2; c++) {
          const at = reach + (c ? -apart : apart);
          let top = line[at];
          for (let j = 1; j < cams.length; j++) top = Math.max(top, line[at + j] - cams[j], line[at - j] - cams[j]);
          rise[c * 3 + t] = top * g.ny;
        }
      }
      let load = 0;
      let squash = 0;
      for (let q = 0; q < 6; q++) {
        const c = bare + rise[q];
        load += w.cells[q] = patch(c);
        if (c > 0) squash += c / 6;
      }
      w.load = load;
      w.climb = clamp((rise[0] + rise[1] + rise[2] - rise[3] - rise[4] - rise[5]) / 3 / (2 * apart * step), -0.8, 0.8);
      w.tilt = clamp(((rise[2] + rise[5] - rise[0] - rise[3]) / 2 / (2 * across)) * FOOT.lean, -0.6, 0.6);
      return squash;
    }

    // ---------------------------------------------------------------- one step
    const F = [0, 0, 0]; // across the struts: carried by the whole car
    const T = [0, 0, 0];
    const E = [0, 0, 0]; // from outside: air and bodywork
    function push(out, fx, fy, fz, rx, ry, rz) {
      out[0] += fx;
      out[1] += fy;
      out[2] += fz;
      T[0] += ry * fz - rz * fy;
      T[1] += rz * fx - rx * fz;
      T[2] += rx * fy - ry * fx;
    }

    let near = [];
    function step(input) {
      const dt = DT;
      const { f, u, r } = car;
      basis();
      const throttle = (car.throttle = clamp(input.throttle || 0));
      const brake = (car.brake = clamp(input.brake || 0));
      const handbrake = (car.handbrake = clamp(input.handbrake || 0));
      const steer = (car.steer = clamp(input.steer || 0, -S.lock, S.lock));
      drive(dt, throttle, brake, handbrake);
      bite = 1 + (S.bite * car.brakes.bite - 1) * clamp(brake * 12); // whole even when pedal help has nearly let go
      F[0] = F[1] = F[2] = T[0] = T[1] = T[2] = E[0] = E[1] = E[2] = 0;
      let lift = 0; // along the struts: carried by the sprung part
      let touching = 0;

      for (let i = 0; i < 4; i++) {
        const w = W[i];
        const a = w.axle;
        const other = W[i ^ 1];
        const by = hang[a] + w.s;
        const rx = f[0] * w.bx + u[0] * by + r[0] * w.bz;
        const ry = f[1] * w.bx + u[1] * by + r[1] * w.bz;
        const rz = f[2] * w.bx + u[2] * by + r[2] * w.bz;
        const hx = car.x + rx;
        const hy = car.y + ry;
        const hz = car.z + rz;
        const g = w.g;
        ground(hx, hz, g);
        const nx = g.nx, ny = g.ny, nz = g.nz;
        // Steering: the inner wheel turns a little more than the outer.
        const d = a ? 0 : steer * (1 + 0.12 * steer * (i % 2 ? -1 : 1));
        w.steer = d;
        let up = 0;
        let fx = 0, fy = 0, fz = 0;
        const bare = S.wheel - (hy - g.h) * ny; // squeeze of the tyre if there were no bumps
        let load = 0;
        if (bare > -0.3) {
          // The way the wheel points, along the ground, and to its right.
          const cd = Math.cos(d), sd = Math.sin(d);
          let ax = f[0] * cd - r[0] * sd;
          let ay = f[1] * cd - r[1] * sd;
          let az = f[2] * cd - r[2] * sd;
          const an = ax * nx + ay * ny + az * nz;
          ax -= nx * an;
          ay -= ny * an;
          az -= nz * an;
          const al = Math.hypot(ax, ay, az) || 1;
          ax /= al;
          ay /= al;
          az /= al;
          const lx = ay * nz - az * ny;
          const ly = az * nx - ax * nz;
          const lz = ax * ny - ay * nx;

          const squash = bumpy ? footprint(w, hx, hz, ax, az, lx, lz, bare) : flatFoot(w, bare);
          load = w.load;
          if (load > 0) {
            // The slope of the bump turns the push of the ground: back when the wheel climbs, sideways in a rut.
            let ex = nx - ax * w.climb - lx * w.tilt;
            let ey = ny - ay * w.climb - ly * w.tilt;
            let ez = nz - az * w.climb - lz * w.tilt;
            const el = 1 / Math.sqrt(1 + w.climb * w.climb + w.tilt * w.tilt);
            ex *= el;
            ey *= el;
            ez *= el;
            const reach = S.wheel - squash;
            const cx = rx - ex * reach;
            const cy = ry - ey * reach;
            const cz = rz - ez * reach;
            const vx = car.vx + car.wy * cz - car.wz * cy + u[0] * w.sv;
            const vy = car.vy + car.wz * cx - car.wx * cz + u[1] * w.sv;
            const vz = car.vz + car.wx * cy - car.wy * cx + u[2] * w.sv;
            const vn = vx * nx + vy * ny + vz * nz;
            load -= S.tyreDamp * vn;
            if (squash > 0.055) load -= 5000 * vn; // down to the rim
            w.load = load = Math.max(0, load);
            w.vx = vx * ax + vy * ay + vz * az;
            w.vy = vx * lx + vy * ly + vz * lz;
            tyre(w, g.surface, dt);
            w.px = car.x + cx;
            w.py = car.y + cy;
            w.pz = car.z + cz;
            // Grip works along the face of the bump, the load straight out of it.
            const px = ax + ex * w.climb, py = ay + ey * w.climb, pz = az + ez * w.climb;
            const sx = lx + ex * w.tilt, sy = ly + ey * w.tilt, sz = lz + ez * w.tilt;
            fx = ex * load + px * w.fx + sx * w.fy;
            fy = ey * load + py * w.fx + sy * w.fy;
            fz = ez * load + pz * w.fx + sz * w.fy;
            up = fx * u[0] + fy * u[1] + fz * u[2];
            // What the strut cannot carry goes straight into the body: driving forces at the hub, side forces at the ground.
            const sideUp = (lx * u[0] + ly * u[1] + lz * u[2]) * w.fy;
            const sX = lx * w.fy - u[0] * sideUp;
            const sY = ly * w.fy - u[1] * sideUp;
            const sZ = lz * w.fy - u[2] * sideUp;
            push(F, sX, sY, sZ, cx, cy, cz);
            push(F, fx - u[0] * up - sX, fy - u[1] * up - sY, fz - u[2] * up - sZ, rx, ry, rz);
          }
        }
        if (load > 0) {
          touching++;
          w.down = true;
        } else {
          w.down = false;
          w.load = 0;
          w.cells.fill(0);
          w.climb = w.tilt = 0;
          w.fx = w.fy = 0;
          w.rho = w.rhoX = w.rub = 0;
          w.ux *= 0.99;
          w.uy *= 0.99;
          w.vx = car.forward;
          w.vy = 0;
          w.spin -= w.spin * 0.02 * dt;
        }
        // Spring, damper, stops, anti-roll bar.
        const v = w.sv;
        const c = v > 0 ? S.bump[a] : S.rebound[a];
        const av = Math.abs(v);
        let damp = av < S.knee ? c * v : c * Math.sign(v) * (S.knee + (av - S.knee) * S.ease);
        const far = clamp((w.s - S.deep[0]) / (S.deep[1] - S.deep[0]));
        damp *= 1 + (v > 0 ? S.catch[0] : S.catch[1]) * far;
        let strut = S.preload + S.spring[a] * w.s + damp + S.bar[a] * (w.s - other.s);
        const deep = w.s - (S.travel - 0.065);
        w.deep = deep > 0;
        // The bump stop is rubber in oil: it takes the blow, and gives little of it back.
        if (deep > 0) strut += (160000 * deep + 3600000 * deep * deep) * (v > 0 ? 1 : Math.max(0.25, 1 + 3 * v)) + (v > 0 ? 5000 * v : 0);
        if (w.s < 0.012) strut += 120000 * (w.s - 0.012) + 2500 * Math.min(0, v);
        // Suspension links: they pass on part of the cornering and braking forces without the springs.
        strut += (-w.fy * Math.sign(w.bz) * S.rollCentre[a]) / side - (a ? -1 : 1) * w.fx * S.antiDive[a];
        lift += strut;
        const sx = u[0] * strut, sy = u[1] * strut, sz = u[2] * strut;
        T[0] += ry * sz - rz * sy;
        T[1] += rz * sx - rx * sz;
        T[2] += rx * sy - ry * sx;
        // The other half of whatever turns the wheel turns the car: braking in the air drops the nose.
        T[0] += r[0] * w.torque;
        T[1] += r[1] * w.torque;
        T[2] += r[2] * w.torque;
        w.push = (up - strut) / S.corner;
        w.rx = rx;
        w.ry = ry;
        w.rz = rz;
      }

      air(E);
      bodywork(E, touching);
      if (car.ticks++ % 20 === 0) near = car.obstacles ? car.obstacles(car.x, car.z) : [];

      // The body. Along the struts only the sprung mass is moved, across them the whole car.
      const m = 1 / S.mass;
      const k = lift / sprung;
      const ax = F[0] * m + E[0] * m + u[0] * k;
      const ay = F[1] * m + E[1] * m + u[1] * k;
      const az = F[2] * m + E[2] * m + u[2] * k;
      let bx = car.wx * f[0] + car.wy * f[1] + car.wz * f[2];
      let by = car.wx * u[0] + car.wy * u[1] + car.wz * u[2];
      let bz = car.wx * r[0] + car.wy * r[1] + car.wz * r[2];
      const tx = T[0] * f[0] + T[1] * f[1] + T[2] * f[2];
      const ty = T[0] * u[0] + T[1] * u[1] + T[2] * u[2];
      const tz = T[0] * r[0] + T[1] * r[1] + T[2] * r[2];
      const gx = (tx - (S.pitch - S.yaw) * by * bz) / S.roll;
      const gy = (ty - (S.roll - S.pitch) * bz * bx) / S.yaw;
      const gz = (tz - (S.yaw - S.roll) * bx * by) / S.pitch;
      const ex = f[0] * gx + u[0] * gy + r[0] * gz;
      const ey = f[1] * gx + u[1] * gy + r[1] * gz;
      const ez = f[2] * gx + u[2] * gy + r[2] * gz;

      for (let i = 0; i < 4; i++) {
        const w = W[i];
        // speed-up of the strut's top, along the strut
        const wdot = car.wx * w.rx + car.wy * w.ry + car.wz * w.rz;
        const w2 = car.wx * car.wx + car.wy * car.wy + car.wz * car.wz;
        const qx = ax + ey * w.rz - ez * w.ry + car.wx * wdot - w.rx * w2;
        const qy = ay + ez * w.rx - ex * w.rz + car.wy * wdot - w.ry * w2;
        const qz = az + ex * w.ry - ey * w.rx + car.wz * wdot - w.rz * w2;
        w.sv += (w.push - (qx * u[0] + qy * u[1] + qz * u[2])) * dt;
        w.s += w.sv * dt;
        if (w.s < -0.02) {
          w.s = -0.02;
          w.sv = Math.max(0, w.sv);
        } else if (w.s > S.travel + 0.02) {
          w.s = S.travel + 0.02;
          w.sv = Math.min(0, w.sv);
        }
        w.angle += w.spin * dt;
      }

      car.vx += ax * dt;
      car.vy += (ay - G) * dt;
      car.vz += az * dt;
      car.wx += ex * dt;
      car.wy += ey * dt;
      car.wz += ez * dt;
      for (const o of near) bump(o);
      car.x += car.vx * dt;
      car.y += car.vy * dt;
      car.z += car.vz * dt;
      const h = dt / 2;
      const { qx: x, qy: y, qz: z, qw: q, wx, wy, wz } = car;
      car.qx = x + h * (wx * q + wy * z - wz * y);
      car.qy = y + h * (wy * q + wz * x - wx * z);
      car.qz = z + h * (wz * q + wx * y - wy * x);
      car.qw = q + h * (-wx * x - wy * y - wz * z);
      const l = 1 / Math.hypot(car.qx, car.qy, car.qz, car.qw);
      car.qx *= l;
      car.qy *= l;
      car.qz *= l;
      car.qw *= l;

      // Readings, for the driver, the camera and the sound.
      car.speed = Math.hypot(car.vx, car.vy, car.vz);
      const fwd = (car.forward = car.vx * f[0] + car.vy * f[1] + car.vz * f[2]);
      const across = car.vx * r[0] + car.vy * r[1] + car.vz * r[2];
      car.slide = car.speed > 1 ? Math.atan2(across, Math.abs(fwd)) : 0;
      car.turning = car.wx * u[0] + car.wy * u[1] + car.wz * u[2];
      const e = dt * 12;
      car.lift = (ax * u[0] + ay * u[1] + az * u[2]) / G;
      car.gLong += ((ax * f[0] + ay * f[1] + az * f[2]) / G - car.gLong) * e;
      car.gLat += ((ax * r[0] + ay * r[1] + az * r[2]) / G - car.gLat) * e;
      car.gUp += ((ax * u[0] + ay * u[1] + az * u[2]) / G - car.gUp) * e;
      if (touching) {
        if (car.air > 0.18) car.events.push({ type: 'land', force: clamp(-car.vy / 5, 0.1, 1.5) });
        car.air = 0;
      } else car.air += dt;
      car.time += dt;
    }

    /** Air resistance, and the little downforce that wings give. */
    function air(out) {
      const v = car.speed;
      if (v < 1) return;
      const { f, u } = car;
      const q = 0.5 * 1.2 * v;
      push(out, -q * S.drag * car.vx, -q * S.drag * car.vy, -q * S.drag * car.vz, u[0] * 0.05, u[1] * 0.05, u[2] * 0.05);
      const fwd = Math.max(0, car.forward);
      for (let a = 0; a < 2; a++) {
        const down = -0.5 * 1.2 * fwd * fwd * S.lift[a];
        const at = a ? -S.rear : S.front;
        push(out, u[0] * down, u[1] * down, u[2] * down, f[0] * at, f[1] * at, f[2] * at);
      }
    }

    /** Sills, bumpers and roof against the ground. */
    let scraped = 0;
    function bodywork(out, touching) {
      const { f, u, r } = car;
      if (scraped > 0) scraped--;
      // On its wheels with room underneath: nothing can touch.
      if (touching === 4 && u[1] > 0.96 && W[0].s < 0.19 && W[1].s < 0.19 && W[2].s < 0.19 && W[3].s < 0.19 && car.ticks % 4) return;
      for (let i = 0; i < HULL.length; i++) {
        const [bx, by, bz] = HULL[i];
        const rx = f[0] * bx + u[0] * by + r[0] * bz;
        const ry = f[1] * bx + u[1] * by + r[1] * bz;
        const rz = f[2] * bx + u[2] * by + r[2] * bz;
        ground(car.x + rx, car.z + rz, hullG);
        const bump = bumpy ? ground.long(car.x + rx, car.z + rz, hullG) + ground.short(car.x + rx, car.z + rz, hullG) : 0;
        const deep = (hullG.h + bump - car.y - ry) * hullG.ny;
        if (deep <= 0) continue;
        const { nx, ny, nz } = hullG;
        const vx = car.vx + car.wy * rz - car.wz * ry;
        const vy = car.vy + car.wz * rx - car.wx * rz;
        const vz = car.vz + car.wx * ry - car.wy * rx;
        const vn = vx * nx + vy * ny + vz * nz;
        const N = Math.max(0, 140000 * Math.min(deep, 0.3) - (vn < 0 ? 11000 : 2500) * vn);
        const tx = vx - nx * vn, ty = vy - ny * vn, tz = vz - nz * vn;
        const vt = Math.hypot(tx, ty, tz);
        const rub = vt > 1e-3 ? Math.min((0.3 + 0.3 * hullG.surface.mu + hullG.surface.plough) * N, 3500 * vt) / vt : 0;
        push(out, nx * N - tx * rub, ny * N - ty * rub, nz * N - tz * rub, rx, ry, rz);
        if (N > 9000 && !scraped) {
          scraped = 180;
          car.events.push({ type: 'scrape', force: clamp(N / 45000, 0.1, 1) });
        }
      }
    }

    /** A tree or a post: a hard knock at the point of the outline that meets it. */
    function bump(o) {
      const { f, r } = car;
      const dx = o.x - car.x;
      const dz = o.z - car.z;
      if (dx * dx + dz * dz > (2.3 + o.r) * (2.3 + o.r)) return;
      if (car.y - 0.6 > o.y + (o.h || 6)) return;
      const lx = dx * f[0] + dz * f[2];
      const lz = dx * r[0] + dz * r[2];
      const px = clamp(lx, -HALF.x, HALF.x);
      const pz = clamp(lz, -HALF.z, HALF.z);
      let nx = px - lx; // from the tree to the car
      let nz = pz - lz;
      let d = Math.hypot(nx, nz);
      if (d >= o.r) return;
      if (d < 1e-6) {
        // The tree is inside the outline: out by the nearest side.
        if (HALF.x - Math.abs(lx) < HALF.z - Math.abs(lz)) [nx, nz, d] = [-Math.sign(lx) || 1, 0, -(HALF.x - Math.abs(lx))];
        else [nx, nz, d] = [0, -Math.sign(lz) || 1, -(HALF.z - Math.abs(lz))];
      } else {
        nx /= d;
        nz /= d;
      }
      const wnx = f[0] * nx + r[0] * nz;
      const wnz = f[2] * nx + r[2] * nz;
      const rx = f[0] * px + r[0] * pz;
      const rz = f[2] * px + r[2] * pz;
      car.x += wnx * (o.r - d) * 0.5;
      car.z += wnz * (o.r - d) * 0.5;
      const vx = car.vx + car.wy * rz;
      const vz = car.vz - car.wy * rx;
      const vn = vx * wnx + vz * wnz;
      if (vn >= 0) return;
      const arm = rz * wnx - rx * wnz;
      const J = (-1.18 * vn) / (1 / S.mass + (arm * arm) / S.yaw);
      const tx = -wnz, tz = wnx;
      const vt = vx * tx + vz * tz;
      const armT = rz * tx - rx * tz;
      const Jt = clamp(-vt / (1 / S.mass + (armT * armT) / S.yaw), -0.3 * J, 0.3 * J);
      car.vx += (J * wnx + Jt * tx) / S.mass;
      car.vz += (J * wnz + Jt * tz) / S.mass;
      car.wy += (J * arm + Jt * armT) / S.yaw;
      if (-vn > 0.8) car.events.push({ type: 'hit', force: clamp(-vn / 12, 0.05, 1.5) });
    }

    /** Ask for a gear: -1 is reverse, 0 neutral, 1 to 5. */
    function shift(to) {
      const gear = clamp(Math.round(to), -1, S.gears.length - 2);
      if (gear === car.gearTo) return false;
      const shaft = W.reduce((sum, w) => sum + w.spin, 0) / 4;
      if (gear < car.gear && gear > 0 && shaft * S.gears[gear + 1] * RPM > S.limit + 350) return false; // it would over-rev
      car.shifting = gear > car.gear ? 0.07 : 0.1;
      car.gearTo = gear;
      car.events.push({ type: 'shift', force: gear > car.gear ? 1 : -1 });
      return true;
    }

    /** Everything that moves, to come back to later with load(): the same corner again, at the same speed. */
    const MOVING = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'qx', 'qy', 'qz', 'qw', 'wx', 'wy', 'wz', 'engine', 'gear', 'gearTo', 'shifting', 'boost', 'cut', 'pull', 'speed', 'forward', 'slide', 'turning', 'gLong', 'gLat', 'gUp', 'air'];
    const TURNING = ['s', 'sv', 'spin', 'ux', 'uy', 'load', 'down'];
    const pick = (o, names) => Object.fromEntries(names.map((k) => [k, o[k]]));
    const save = () => ({ ...pick(car, MOVING), wheels: W.map((w) => pick(w, TURNING)) });
    function load({ wheels = [], ...rest }) {
      Object.assign(car, rest);
      wheels.forEach((w, i) => Object.assign(W[i], w));
      car.events.length = 0;
      near = car.obstacles ? car.obstacles(car.x, car.z) : [];
      basis();
    }

    const rpmIn = (gear) => (Math.abs(car.forward) / S.wheel) * Math.abs(S.gears[gear + 1]) * RPM;

    Object.defineProperties(car, {
      rpm: { get: () => car.engine * RPM },
      heading: { get: () => Math.atan2(-car.f[2], car.f[0]) },
      onRoof: { get: () => car.u[1] < 0.35 },
    });
    return Object.assign(car, { place, step, shift, rpmIn, retune, save, load, hang, rest });
  }

  Object.assign(Rally, { makeCar, SPEC, BRAKES, GRIPS, HULL, DT, torqueAt, FOOT });
})();
