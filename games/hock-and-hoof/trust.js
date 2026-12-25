// Hock and Hoof: winning a foal's trust. She walks up to it on foot, and it says with its ears, head and tail how it feels
// about that. No page code, so it also runs in Node. Needs ring.js, and a HorseMoves for the foal.
//
//   const t = HockAndHoof.trusting(horse, { trust, bold, seed, learnt }, { seed, tall, dam });
//   t.step(dt, { walk, side, hand });   // walk: 1 closer, -1 back. side: 1 or -1 round it. hand: held out to it
//   t.you, t.fear, t.signs              // where she stands; 0 to 1; how much each sign shows: { ears, head, tail }
//   t.news                              // what happened: near, sniff, touch, follow, off, jolt, called
//   t.over, t.quality(), t.reached      // finished; 0 to 1; how far it got, as a number of STAGES
//
// How it works. Round the foal is a distance it likes people to keep. Stand quietly at the edge of it and it shrinks; walk
// on in and the foal gets worried, shows it, and at last trots off, which makes the distance a little longer again. Nothing
// worse can happen. Every foal has one sign that comes before the others.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const STAGES = [
    { id: 'near', name: 'stand near it', done: 'You stood right beside it' },
    { id: 'sniff', name: 'let it sniff your hand', done: 'It sniffed your hand' },
    { id: 'touch', name: 'scratch its neck', done: 'It let you scratch its neck' },
    { id: 'follow', name: 'have it follow you', done: 'It followed you' },
  ];
  const SIGNS = ['ears', 'head', 'tail'];
  const SHOWS = [0.36, 0.54, 0.7]; // how worried it is when its first, second and third sign begin
  const OFF = 0.9; // and when it goes
  const TIME = 120; // seconds until its mother calls
  const PACE = 0.8; // metres a second, on foot
  // open grass by the ring, and the trees at its edge
  const FIELD = { x: 5, z: 31, r: 8.6, trees: [[-14, 37], [6, 42]] };

  /** The sign that comes first in this foal. */
  const tellOf = (foal) => SIGNS[(foal.seed * 5 + 1) % 3];
  /** What it can be asked for today: one thing more than it has done, from the hand on. */
  const aimOf = (foal) => Math.min(3, Math.max(1, foal.learnt || 0));

  H.trusting = function (horse, foal, { seed = 1, tall = 1, dam = null } = {}) {
    const rnd = H.dice(seed * 7 + 3);
    const bold = foal.bold === undefined ? 0.5 : foal.bold;
    const first = SIGNS.indexOf(tellOf(foal));
    const order = [SIGNS[first], SIGNS[(first + 1) % 3], SIGNS[(first + 2) % 3]];
    const nose = 0.98 * tall; // from the middle of it to its nose
    const rump = 0.62 * tall;
    const away0 = lerp(6.6, 2.6, clamp(foal.trust)) - (bold - 0.5) * 1.4;
    const far = away0 + 3.6;
    const from = horse.at.heading + (rnd() < 0.5 ? 1 : -1) * (0.7 + rnd() * 0.5);
    const me = {
      you: { x: horse.at.x + Math.cos(from) * far, z: horse.at.z - Math.sin(from) * far },
      fear: 0, bubble: away0, signs: { ears: 0, head: 0, tail: 0 }, news: [], time: 0, spooks: 0, strolls: 0, worry: 0, doing: 'graze',
      reached: 0, aim: aimOf(foal), need: foal.learnt >= 4 ? 9 : 5, over: false, hand: false, followed: 0, curious: 0, first: SIGNS[first],
    };
    const jolts = [16 + rnd() * 14, 48 + rnd() * 16, 82 + rnd() * 16];
    let jolt = 0;
    let still = 0;
    let hold = 0; // how long this stage has been going well
    let run = 0; // seconds of trotting off that are left
    let way = 0; // and which way
    let stroll = 0; // the same at a walk
    let strain = 0; // how long it has been uneasy with her standing there
    let wander = 3;
    let handFor = 0;
    let done = 0;

    /** How far she is from the foal: from the nearest part of it, and from its nose. */
    const gap = () => {
      const { x, z, heading } = horse.at;
      const [c, s] = [Math.cos(heading), -Math.sin(heading)];
      const [dx, dz] = [me.you.x - x, me.you.z - z];
      const along = clamp(dx * c + dz * s, -rump, nose * 0.8);
      return { body: Math.hypot(dx - c * along, dz - s * along), nose: Math.hypot(dx - c * nose, dz - s * nose), bearing: H.near(Math.atan2(-dz, dx) - heading) };
    };
    me.gap = gap;
    const inside = (x, z, r) => {
      if (Math.hypot(x - FIELD.x, z - FIELD.z) > r) return false;
      return FIELD.trees.every(([a, b]) => Math.hypot(x - a, z - b) > 1.6);
    };
    /** The way to go from her that stays in the field. */
    const clear = () => {
      const off = Math.atan2(-(horse.at.z - me.you.z), horse.at.x - me.you.x);
      for (let i = 0; i < 12; i++) {
        const w = off + (rnd() - 0.5) * (0.6 + i * 0.45);
        if (inside(horse.at.x + Math.cos(w) * 6, horse.at.z - Math.sin(w) * 6, FIELD.r)) return w;
      }
      return Math.atan2(-(FIELD.z - horse.at.z), FIELD.x - horse.at.x) + (rnd() - 0.5);
    };
    const tell = (kind, more) => me.news.push({ kind, ...more });
    const reach = (n) => {
      if (n <= me.reached) return;
      me.reached = n;
      tell(STAGES[n - 1].id);
      if (n > me.aim) done = 0.001;
    };

    me.step = (dt, { walk = 0, side = 0, hand = false } = {}) => {
      if (me.over) return;
      me.time += dt;
      if (done) {
        walk = side = 0;
        hand = true;
        if ((done += dt) > 1.6) me.over = true;
      } else if (me.time > TIME && me.doing !== 'called') {
        me.doing = 'called';
        tell('called');
        run = 2.4;
      }
      // ---------------------------------------------------------------- she walks
      const was = { ...me.you };
      const g = gap();
      const a = Math.atan2(horse.at.z - me.you.z, horse.at.x - me.you.x);
      const [ax, az] = [Math.cos(a), Math.sin(a)];
      if (walk || side) {
        const l = PACE * dt / Math.hypot(walk, side);
        // round it: to her right for 1, which is anticlockwise from above
        const [mx, mz] = [(ax * walk - az * side) * l, (az * walk + ax * side) * l];
        // a tree or the end of the field in the way: along it, not into it
        for (const w of [0, 0.7, -0.7, 1.3, -1.3, 1.9, -1.9]) {
          const [c, s] = [Math.cos(w), Math.sin(w)];
          me.you.x = was.x + mx * c - mz * s;
          me.you.z = was.z + mx * s + mz * c;
          if (inside(me.you.x, me.you.z, FIELD.r + 5.5)) break;
          Object.assign(me.you, was);
        }
        if (gap().body < 0.52 && gap().body < g.body) Object.assign(me.you, was); // no walking through it
      }
      const moved = Math.hypot(me.you.x - was.x, me.you.z - was.z) / dt;
      still = moved > 0.1 ? 0 : still + dt;
      handFor = hand ? handFor + dt : 0;
      me.hand = hand;

      // ---------------------------------------------------------------- what it makes of that
      if (jolts.length && me.time > jolts[0]) {
        jolts.shift();
        if (!run && !done) {
          jolt = 1;
          tell('jolt');
        }
      }
      jolt = Math.max(0, jolt - dt / 2);
      const { body, bearing } = g;
      const unseen = Math.abs(bearing) > 2.45; // right behind it
      const near = body < me.bubble + 2.4;
      const come = me.reached >= 3 && hand;
      let want = clamp((me.bubble - body) / 1.7) * 0.8;
      if (near && walk > 0) want += 0.3;
      if (near && side) want += 0.14;
      if (near && unseen && moved > 0.1) want += 0.4;
      want += Math.min(1, jolt * 1.6) * 0.42;
      if (walk < 0) want -= 0.25;
      if (come) want *= 0.3;
      want = clamp(want);
      if (done || me.doing === 'called') want = 0;
      me.fear += (want - me.fear) * (1 - Math.exp(-dt * (want > me.fear ? 1.15 : walk < 0 ? 1.1 : 0.6)));
      // quiet company: it minds her less and less
      if (still > 0.4 && body < me.bubble + 2) me.bubble = Math.max(0.2, me.bubble - dt * (0.19 + 0.08 * bold) * (jolt > 0.2 ? 0 : me.fear < 0.5 ? 1 : 0.3));
      // she stands too close and stays there: it goes and finds itself a little more room, at a walk
      strain = me.fear > 0.42 && still > 0.4 && !run ? strain + dt : Math.max(0, strain - dt * 0.5);
      if (strain > 3.5 && !stroll) {
        strain = 0;
        me.strolls++;
        stroll = 2.6;
        way = clear();
      }
      me.signs = { ears: 0, head: 0, tail: 0 };
      if (me.fear > SHOWS[0] + 0.06 && !jolt) me.worry += dt * (me.fear / 0.6); // seconds of being uneasy
      order.forEach((s, i) => (me.signs[s] = clamp((me.fear - SHOWS[i]) / 0.13)));
      if (me.fear > OFF && !run) {
        me.spooks++;
        me.bubble = Math.min(away0, me.bubble + 1.3);
        me.curious = 0;
        hold = 0;
        me.reached = Math.min(me.reached, 2); // it may have to be won over again to follow
        run = 2.1 + rnd() * 0.5;
        me.doing = 'off';
        tell('off');
        stroll = 0;
        way = clear();
      }

      // ---------------------------------------------------------------- what it does
      const ask = horse.ask;
      Object.assign(ask, { speed: 0, turn: 0, graze: false, rest: false, look: 0, gait: null });
      const glance = clamp(bearing * 57.3, -58, 58);
      const face = (rate) => (ask.turn = clamp(bearing * 1.6, -rate, rate));
      if (run > 0) {
        run -= dt;
        if (me.doing === 'called' && dam) way = Math.atan2(-(dam.z - horse.at.z), dam.x - horse.at.x);
        const q = H.near(way - horse.at.heading);
        ask.speed = run > 0.5 ? 3.5 : 1.2;
        ask.turn = clamp(q * 2.4, -2, 2);
        me.fear = Math.max(0.3, me.fear - dt * 0.35);
        if (run <= 0) {
          if (me.doing === 'called') me.over = true;
          me.doing = 'watch';
        }
      } else if (stroll > 0) {
        stroll = Math.max(0, stroll - dt);
        me.doing = 'stroll';
        ask.speed = 1.1;
        ask.turn = clamp(H.near(way - horse.at.heading) * 2, -1.3, 1.3);
      } else if (done || (come && walk <= 0 && body < 3)) {
        // hers now: it comes along
        me.doing = 'follow';
        face(1.4);
        if (!done && g.nose > 0.62 && Math.abs(bearing) < 0.9) ask.speed = clamp((g.nose - 0.5) * 1.6, 0.35, 1.1);
        me.followed += done ? 0 : horse.speed * dt * (walk < 0 ? 1 : 0.4);
        if (me.followed > me.need) reach(4);
      } else {
        me.curious = still > 1.6 && handFor > 1.6 && me.fear < 0.24 && me.bubble < 3.6 && body < 5 && !jolt ? me.curious + dt : 0;
        if (me.curious > 0.8 && g.nose > 0.55) {
          me.doing = 'come';
          face(1.1);
          // a few steps, a stop to think, a few steps more
          if (Math.abs(bearing) < 0.7 && Math.sin(me.time * 1.9 + foal.seed) > -0.45) ask.speed = 0.55 + 0.25 * bold;
        } else if (g.nose < 0.75 && hand && me.fear < 0.4) {
          me.doing = me.reached >= 2 ? 'touch' : 'sniff';
          face(0.7);
        } else if (jolt > 0.05) {
          me.doing = 'jolt';
          ask.look = Math.sin(foal.seed + me.spooks + jolts.length * 2) > 0 ? 50 : -50;
        } else if (me.fear > 0.2 || (near && me.time > 1)) {
          me.doing = 'watch';
          ask.look = glance;
          if (Math.abs(bearing) > 1 && me.fear < 0.6) face(0.6);
          else if (Math.abs(bearing) > 0.35 && still > 1) face(0.35);
        } else {
          // it has better things to do
          if ((wander -= dt) < 0) wander = 4 + rnd() * 5;
          me.doing = 'graze';
          ask.graze = wander > 1.3;
          if (!ask.graze) {
            ask.speed = 0.6;
            const home = Math.atan2(-(FIELD.z - horse.at.z), FIELD.x - horse.at.x);
            if (!inside(horse.at.x + Math.cos(horse.at.heading) * 2, horse.at.z - Math.sin(horse.at.heading) * 2, FIELD.r - 1)) ask.turn = clamp(H.near(home - horse.at.heading), -0.7, 0.7);
          }
        }
      }

      // ---------------------------------------------------------------- how far they have got
      if (run > 0 || done) hold = 0;
      else if (me.reached < 1) {
        hold = body < 2.5 && me.fear < 0.36 ? hold + dt : 0;
        if (hold > 1.2) hold = 0, reach(1);
      } else if (me.reached < 2) {
        hold = hand && g.nose < 0.75 && me.fear < 0.4 ? hold + dt : Math.max(0, hold - dt);
        if (hold > 1.3) hold = 0, reach(2);
      } else if (me.reached < 3) {
        hold = hand && body < 0.95 && still > 0.2 && me.fear < 0.4 ? hold + dt : Math.max(0, hold - dt);
        if (hold > 2) hold = 0, reach(3);
      }
      me.hold = hold;
    };
    /** How well it went: getting as far as today's aim is most of it, and not frightening it is the rest. */
    me.quality = () => {
      const upset = 0.13 * me.spooks + 0.06 * me.strolls + 0.016 * Math.max(0, me.worry - 2);
      return me.reached > me.aim ? clamp(1.02 - upset, 0.55, 1) : 0.12 + 0.5 * (me.reached / (me.aim + 1));
    };
    return me;
  };

  H.Trust = { STAGES, SIGNS, SHOWS, FIELD, TIME, OFF, tellOf, aimOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
