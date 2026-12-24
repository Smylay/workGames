// Hock and Hoof: riding. Turns what the player asks for into what the horse does. No page code, so it also runs in Node.
//
//   const rider = HockAndHoof.rider(horse, { schooling: 0.5, pace: 1 });   // horse: HorseMoves.create(…)
//   rider.faster(); rider.slower();                 // one gait up or down
//   rider.step(dt, { steer: -1…1, stride: -1|0|1 }, guide);   // steer: 1 is left. Then horse.step(dt)
//
// Schooling runs from 0 to 1 and is felt everywhere: how soon the horse answers, how tight it can turn, and whether it
// drifts out of a bend or wanders on a straight.
//
// guide (optional) helps to hold a line: { k, off, turned, help }. k: how the line bends just ahead; off and turned as
// in the judge; help: 0 to 1.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  // speeds between which a gait may be kept, so a long trot stays a trot and a steady canter a canter
  const KEEP = { walk: [0, 2.35], trot: [1.95, 4.75], canter: [3.9, 8], gallop: [7, 14] };

  function rider(horse, { schooling = 0.5, pace = 1, seed = 3, ring = H.RING } = {}) {
    const rnd = H.dice(seed);
    const me = {
      gait: 0, // what the player has asked for: an index into GAITS
      stride: 0,
      steer: 0, // -1 to 1, smoothed
      schooling, pace,
      held: false, // the horse is turning itself away from the fence
      get asked() {
        return H.GAITS[me.gait];
      },
    };
    let answer = 0; // the gait the horse has understood: it lags behind what was asked
    let wait = 0;
    let drift = 0;
    let driftTo = 0;
    let driftFor = 0;

    /** The tightest turn at a speed, in metres. */
    const tightest = (v) => Math.max((1.5 + 0.12 * v * v) * lerp(1.2, 0.95, me.schooling), (v * v) / 5.9); // the kit turns no tighter than the last

    // No horse walks into a fence. While a turn one way or the other still fits, it is left alone; when the last chance
    // comes, it turns that way by itself, and slows down if that was too late.
    let side = 0;
    const WALLS = [[0, ring.long], [Math.PI, ring.long], [-Math.PI / 2, ring.wide], [Math.PI / 2, ring.wide]]; // which way each faces out, how far it is
    function keepIn({ x, z, heading }, v, tight) {
      const room = 0.78; // from the middle of the horse to the rail
      const r = tight + 0.13 * v; // it takes a moment to bend
      const short = (way) => {
        // the circle it would turn on, and how far that sticks out past each wall it comes round to
        const [cx, cz] = [x - way * Math.sin(heading) * r, z - way * Math.cos(heading) * r];
        let now = -9;
        let later = 0;
        for (const [out, far] of WALLS) {
          const [nx, nz] = [Math.cos(out), -Math.sin(out)];
          let on = (out - heading) * way + Math.PI / 2;
          on -= Math.floor((on + 0.05) / (Math.PI * 2)) * Math.PI * 2;
          const over = cx * nx + cz * nz + r + room - far;
          if (on < 1.8) now = Math.max(now, over);
          else if (on < 3.3) later += Math.max(0, over);
        }
        return { way, now, all: now + later * 0.3 };
      };
      const [L, R] = [short(1), short(-1)];
      if (!side) {
        if (Math.min(L.now, R.now) < -0.08 && Math.min(L.all, R.all) < -0.08) return null;
        const even = Math.abs(L.all - R.all) < 0.6;
        side = even && me.steer ? Math.sign(me.steer) : L.all <= R.all ? 1 : -1;
      }
      const S = (side > 0 ? L : R).now;
      if (S < -0.35) {
        side = 0;
        return null;
      }
      return { side, firm: clamp((S + 0.35) / 0.4), speed: S > 0.3 ? Math.max(S > 2 ? 0.4 : 1.1, v - 2.5) : 99 };
    }

    const ask = (g) => {
      g = clamp(g, 0, 4);
      if (g === me.gait) return false;
      me.gait = g;
      wait = lerp(0.36, 0.04, me.schooling);
      return true;
    };
    me.faster = () => ask(me.gait + 1);
    me.slower = () => ask(me.gait - 1);
    me.ask = ask;
    me.tightest = tightest;

    me.step = (dt, { steer = 0, stride = 0 } = {}, guide = null) => {
      const s = me.schooling;
      horse.quick = lerp(2.1, 3.5, s);
      horse.brake = lerp(2.3, 3.8, s);
      if ((wait -= dt) <= 0) answer = me.gait;
      me.stride = stride;
      // a tap gives a little at once, holding gives the rest
      const rate = steer === 0 || steer * me.steer < 0 ? 9 : lerp(2.2, 3.6, s);
      if (steer && me.steer * steer < 0.3 * steer * steer && Math.abs(steer) > 0.25) me.steer = lerp(me.steer, Math.sign(steer) * 0.3, 1 - Math.exp(-dt * 30));
      me.steer += clamp(steer - me.steer, -rate * dt, rate * dt);

      const gait = H.GAITS[answer];
      const v = horse.speed;
      let want = H.speedOf(gait, stride, me.pace);
      let k = me.steer / tightest(v); // 1 / the radius of the turn
      if (guide && guide.help > 0 && Math.abs(guide.off) < 2.6 && Math.abs(guide.turned) < 0.8) {
        k += guide.help * (guide.k - 0.014 * guide.off - 0.16 * guide.turned);
      }
      // a green horse falls out of its bends and wanders on a straight
      if ((driftFor -= dt) < 0) {
        driftFor = 0.8 + rnd() * 1.6;
        driftTo = (rnd() - 0.5) * 2;
      }
      drift += (driftTo - drift) * (1 - Math.exp(-dt * 2));
      const green = 1 - s;
      if (v > 0.5) k = k * (1 - 0.13 * green) + drift * 0.016 * green;
      const most = 1 / tightest(v);
      k = clamp(k, -most, most);

      const { x, z } = horse.at;
      const kept = keepIn(horse.at, v, 1 / most);
      me.held = !!kept;
      if (kept) {
        k = lerp(k, kept.side * most, kept.firm);
        want = Math.min(want, kept.speed);
      }

      horse.ask.speed = want;
      horse.ask.turn = v < 0.3 && want < 0.1 ? me.steer * 0.85 : v * k;
      if (want > 0.1 && v < 0.8) horse.ask.turn = (kept ? kept.side : me.steer) * 0.8;
      // and if all that was not enough, it stops at the rail
      const [lx, lz] = [ring.long - 0.75, ring.wide - 0.75];
      horse.at.x = clamp(x, -lx, lx);
      horse.at.z = clamp(z, -lz, lz);
      const keep = KEEP[gait];
      horse.ask.gait = keep && v >= keep[0] * me.pace && v <= keep[1] * me.pace ? gait : null;
      horse.ask.look = clamp(me.steer * 14, -14, 14);
    };
    return me;
  }

  /** What the judge and the readouts call the horse's gait. */
  const gaitOf = (horse) => (horse.doing === 'halt' ? 'halt' : horse.gait);

  /** How much of the line the horse holds by itself. */
  const HELP = { lots: 1, some: 0.55, none: 0 };

  // The three horses in the ring for now. The yard will have its own, with foals to follow.
  const HORSES = [
    { id: 'bracken', name: 'Bracken', coat: 'bay', schooling: 0.15, pace: 1.05, seed: 3, note: 'Young and green. Quick, but slow to answer, and drifts out of bends.' },
    { id: 'pewter', name: 'Pewter', coat: 'grey', schooling: 0.5, pace: 1, seed: 8, note: 'Steady and willing. Does what you ask, so long as you ask in good time.' },
    { id: 'honey', name: 'Honey', coat: 'palomino', schooling: 0.85, pace: 0.96, seed: 5, note: 'Knows her job. Answers at once and turns on a sixpence.' },
  ];
  /** How much a test teaches the horse: good marks teach more, and there is less left to learn as it goes on. */
  const learn = (schooling, score) => clamp(schooling + Math.max(0, score - 45) * 0.0011 * (1.05 - schooling), 0, 1);

  Object.assign(H, { rider, gaitOf, HELP, HORSES, learn });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
