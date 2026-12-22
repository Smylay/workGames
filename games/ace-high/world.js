// Boomtown: the moving picture. One canvas shows the rocket on its pad, the flight, the explosion and the
// town watching, in a single shot with no cuts.
//
// The scene has its own units: about 640 of them from the ground up to the top of the free part of the
// screen, launch pad at x = 640. setView() fits that to any screen, so wide screens see more town and
// phones see less. Heights in metres only drive the number and which sky you are in; how fast the rocket
// moves on screen is separate, and only ever builds up until the engine cuts out.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});
  const { P, TAU, SUIT_ART, STAGE_W, STAGE_H, HEAD_H, seeded, clamp, lerp, easeOut, rgb, newCanvas, ellipse, paint, stroke, paperSquare, disc, face, stageImage, glove, drawHat, rocket } = B.art;
  const { PAD_X, GROUND, BRIGHT, THINGS, ZONES, DEEP_SPACE, zoneAt, neighbours, drawCrowd, drawTown, drawHills, drawCurtain, nightSky } = B.town;

  const MID_Y = 400; // the camera zooms and tilts about (PAD_X, MID_Y)
  const PAD_Y = 612; // where the rocket's base stands
  const TOP_SPEED = 4600;
  const PULL_IN = 2.15; // how close the camera is when the rocket bursts, before it pulls back
  const BURST_SIZE = [96, 158, 205, 205, 205]; // by tier, see rules.tierOf
  const log10 = (n) => Math.log10(Math.max(1, n));
  const rnd = Math.random;
  const pick = (list) => list[(rnd() * list.length) | 0];

  // ------------------------------------------------------------------ painted fireworks
  // A burst is a list of strokes { x, y, angle, length, width, color, variant, from, square }, measured from
  // its centre. `from` is when each one starts to grow, 0 to 1.

  /**
   * Each card adds its own kind of stroke: fuel droops, boost makes fat petals, chain ends in sparklets, echo
   * throws paper squares. thin: use fewer, wider strokes, for the small bursts at the sides.
   */
  function burst(cards, x, y, size, seed, thin = 1) {
    const R = seeded(seed);
    const strokes = [];
    const add = (sx, sy, angle, length, width, color, from = 0, square = false) => strokes.push({ x: sx, y: sy, angle, length, width: width / Math.sqrt(thin), color, variant: (R() * 4) | 0, from, square });
    const ray = (a, r0, r1, width, color, from) => add(Math.cos(a) * r0, Math.sin(a) * r0, a, r1 - r0, width, color, from);
    const one = (list) => list[(R() * list.length) | 0];
    const back = Math.round(44 * thin);
    for (let i = 0; i < back; i++) ray((i / back) * TAU + R() * 0.14, size * (0.3 + R() * 0.2), size * (0.9 + R() * 0.42), 5 + size * 0.02, one([P.sky, P.teal, '#2f5f9e', P.pine]), R() * 0.06);
    cards.forEach((card, q) => {
      const paints = SUIT_ART[card.s].paints;
      const count = Math.round((15 + card.r) * thin);
      const reach = size * (0.84 + q * 0.055);
      for (let i = 0; i < count; i++) {
        const a = ((i + q * 0.37) / count) * TAU + R() * 0.16;
        const color = one(paints);
        const from = 0.02 + q * 0.035 + R() * 0.05;
        if (card.s === 0) {
          let [px, py] = [Math.cos(a) * size * 0.34, Math.sin(a) * size * 0.34];
          for (let s = 1; s < 4; s++) {
            const r = reach * (0.34 + s * 0.24);
            const [nx, ny] = [Math.cos(a) * r, Math.sin(a) * r * 0.86 + s * s * size * 0.062];
            add(px, py, Math.atan2(ny - py, nx - px), Math.hypot(nx - px, ny - py) * 1.16, size * (0.082 - s * 0.012), color, from + s * 0.07);
            [px, py] = [nx, ny];
          }
        } else if (card.s === 1) ray(a, size * (0.2 + R() * 0.16), reach * (0.66 + R() * 0.4), size * (0.09 + R() * 0.05), color, from);
        else if (card.s === 2) {
          const r = reach * (0.84 + R() * 0.2);
          ray(a, size * 0.3, r, size * 0.05, color, from);
          if (i % 2) for (let s = 0; s < 6; s++) add(Math.cos(a) * r, Math.sin(a) * r, s * 1.047 + R(), size * (0.1 + R() * 0.06), size * 0.045, paints[s % 4], 0.3 + from);
        } else {
          ray(a, size * 0.24, reach * (0.6 + R() * 0.3), size * 0.06, color, from);
          const r = reach * (0.85 + R() * 0.4);
          add(Math.cos(a) * r, Math.sin(a) * r, R() * 3, size * (0.035 + R() * 0.03), 0, one([P.cream, P.sky, P.red, P.mustard, P.green, P.white]), from + 0.1, true);
        }
      }
    });
    // A pale, busy middle.
    const middle = Math.round(46 * thin);
    for (let i = 0; i < middle; i++) ray((i / middle) * TAU * 3.02 + R() * 0.2, size * R() * 0.1, size * (0.3 + R() * 0.34), size * (0.07 + R() * 0.045), one([P.cream, P.white, P.cream, P.mustard, P.pink]), R() * 0.05);
    for (let i = 0; i < 9; i++) add(-Math.cos(i * 0.7) * size * 0.1, -Math.sin(i * 0.7) * size * 0.1, i * 0.7, size * 0.2, size * 0.07, i % 2 ? P.white : P.cream);
    return { strokes, x, y };
  }

  /** The rocket's own face, painted across the sky: a small drawing of it, sampled and redone in brush strokes. */
  function faceBurst(x, y, size) {
    const n = 200;
    const g = newCanvas(n, n).getContext('2d', { willReadFrequently: true });
    g.translate(100, 96);
    disc(g, 0, 4, 97, P.mustard);
    paint(g, face({ skin: P.mustard, eye: 'pie', mouth: 'laugh', look: [0, 0.5], nose: P.red }));
    const pixels = g.getImageData(0, 0, n, n).data;
    const at = (u, v) => {
      const i = ((v | 0) * n + (u | 0)) * 4;
      return u < 0 || v < 0 || u >= n || v >= n || pixels[i + 3] < 128 ? null : [pixels[i], pixels[i + 1], pixels[i + 2]];
    };
    const light = (u, v) => {
      const c = at(u, v);
      return c ? c[0] * 0.5 + c[1] * 0.4 + c[2] * 0.1 : 0;
    };
    const palette = [P.mustard, P.white, P.ink, P.red, P.maroon, P.pink];
    const [SKIN, WHITE, INK] = [0, 1, 2];
    const nearest = (c) => {
      let best = 0;
      let least = Infinity;
      palette.forEach((p, i) => {
        const h = rgb(p);
        const d = (h[0] - c[0]) ** 2 + (h[1] - c[1]) ** 2 + (h[2] - c[2]) ** 2;
        if (d < least) [least, best] = [d, i];
      });
      return best;
    };
    const scale = size / 100;
    const strokes = [];
    const W = seeded(9);
    for (let i = 0; i < 74; i++) {
      const a = (i / 74) * TAU + W() * 0.08;
      const [r0, r1] = [size * 0.9, size * (1.22 + W() * 0.5)];
      strokes.push({ x: Math.cos(a) * r0, y: Math.sin(a) * r0, angle: a, length: r1 - r0, width: size * (0.09 + W() * 0.05), color: [P.red, P.orange, P.cream, P.red, P.teal, P.sky][(W() * 6) | 0], variant: i % 4, from: 0.3 + W() * 0.1 });
    }
    const R = seeded(12);
    // A broad pass first, then a finer one that leaves the plain skin alone.
    for (const [gap, long, wide, fine] of [[7.2, 21, 11, false], [4.6, 12, 6.4, true]]) {
      for (let v = 3; v < n; v += gap) {
        for (let u = 3; u < n; u += gap) {
          const [px, py] = [u + (R() - 0.5) * gap * 0.7, v + (R() - 0.5) * gap * 0.7];
          const c = at(px, py);
          if (!c) continue;
          const paintIndex = nearest(c);
          if (fine && paintIndex === SKIN) continue;
          const [dx, dy] = [px - 100, py - 100];
          let a = Math.atan2(dy, dx);
          if (paintIndex === INK || fine) {
            // Follow the edge of whatever is being painted.
            const [gx, gy] = [light(px + 4, py) - light(px - 4, py), light(px, py + 4) - light(px, py - 4)];
            if (Math.abs(gx) + Math.abs(gy) > 30) a = Math.atan2(gy, gx) + Math.PI / 2;
          }
          let color = palette[paintIndex];
          if (paintIndex === SKIN) color = [P.mustard, P.orange, P.mustard, '#ffcf6b', P.mustard][(R() * 5) | 0];
          else if (paintIndex === WHITE) color = [P.white, P.cream][(R() * 2) | 0];
          else if (paintIndex === INK) color = '#0c1330';
          const length = (paintIndex === INK ? long * 0.8 : long) * scale;
          strokes.push({ x: dx * scale - Math.cos(a) * length * 0.5, y: dy * scale - Math.sin(a) * length * 0.5, angle: a, length, width: wide * scale, color, variant: (R() * 4) | 0, from: (Math.hypot(dx, dy) / 100) * 0.3 + (fine ? 0.22 : 0) });
        }
      }
    }
    return { strokes, x, y, size, isFace: true };
  }

  /** grown: 0 to 1 over the burst's life. */
  function drawBurst(g, b, grown, alpha) {
    g.save();
    if (alpha < 1) g.globalAlpha *= alpha;
    g.translate(b.x, b.y);
    for (const s of b.strokes) {
      const e = easeOut((grown - s.from) / 0.55);
      if (e <= 0) continue;
      if (s.square) paperSquare(g, s.x * e, s.y * e, s.length, s.angle + (1 - e) * 5, 1, s.color);
      else stroke(g, s.color, s.variant, s.x * e, s.y * e, s.angle, s.length * Math.max(0.1, e), s.width * (0.4 + 0.6 * e));
    }
    g.restore();
  }

  // Smaller bursts either side of the big one, by tier: [x from the middle, y, size].
  const COMPANIONS = [
    [],
    [[-390, 210, 92], [390, 190, 96]],
    [[-378, 196, 128], [378, 178, 134]],
    [[-426, 176, 128], [430, 158, 134], [-310, 372, 86], [316, 380, 88]],
    [[-434, 170, 134], [438, 152, 140], [-318, 380, 92], [328, 386, 94], [-574, 330, 78], [576, 340, 80]],
  ];
  const REACTION = ['bored', ['look', 'bored', 'calm'], ['glad', 'happy'], ['awe', 'glad', 'happy'], ['awe', 'glad']];

  // ------------------------------------------------------------------ the world
  /**
   * on: { height(metres), caption(text), hit(text, color, repeat, stage), slam(text, color), sound(kind, volume, step), done() }
   *
   * phase: build  the rocket stands on its pad
   *        fly    lift-off to the last crack
   *        wide   the explosion, with the camera pulling back to the town
   *        rest   all over; the crowd is still at it
   *        title  the title screen
   */
  class World {
    constructor(canvas, { round = 1, calm = false, on = {} } = {}) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.on = on;
      this.calm = calm; // reduced motion: no shake, no flight, and nobody jumps
      this.light = false; // fewer moving bits, for slow machines
      this.shakeScale = 1;
      this.time = 0;
      this.shake = { size: 0, t: 0, angle: 0, zoom: 0 };
      this.shift = [0, 0]; // how far the shake has moved the picture, for the page to follow
      this.round = round;
      this.look = null;
      this.view = { w: 1280, h: 800, bottom: 160, inset: 0, res: 1, k: 1, ox: 0, oy: 0 };
      this.setView({});
      this.reset();
    }

    tell(event, ...args) {
      if (this.on[event]) this.on[event](...args);
    }

    /** w, h: the canvas on the page. bottom, inset: how much of it is covered below and above. res: canvas pixels per page pixel. */
    setView(change) {
      const v = Object.assign(this.view, change);
      const { canvas } = this;
      const [cw, ch] = [Math.max(1, Math.round(v.w * v.res)), Math.max(1, Math.round(v.h * v.res))];
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      v.k = Math.min((v.h - v.bottom) / (GROUND + 8), (v.h - v.bottom - v.inset) / (GROUND - 90), v.w / 350);
      v.ox = v.w / 2 - PAD_X * v.k;
      v.oy = v.h - v.bottom - (GROUND + 8) * v.k;
      v.left = -v.ox / v.k;
      v.right = (v.w - v.ox) / v.k;
      v.top = -v.oy / v.k;
      v.wide = v.right - v.left;
      this.raise = v.inset ? 40 : Math.min(0, v.top) * 0.55; // bursts go higher when there is spare sky, and lower when a panel covers the top
      this.center = [PAD_X, 236 + this.raise]; // where the big burst goes
      this.baked = null;
      this.gather();
    }
    /** A place in the scene, in page pixels. */
    toPage(x, y) {
      const { k, ox, oy } = this.view;
      return [ox + x * k, oy + y * k];
    }

    setRound(round) {
      if (round === this.round) return;
      this.round = round;
      this.gather();
    }
    gather() {
      this.crowd = neighbours(this.round, this.view.wide);
    }

    reset() {
      Object.assign(this, {
        phase: 'build', cards: [null, null, null, null, null], selected: null, show: null,
        t: 0, wideT: 0, fast: 1, hold: 0,
        // the rocket: height climbed on screen, speed, sideways place and speed, lean, engine
        climbed: 0, speed: 0, x: 0, vx: 0, lean: 0, thrust: 0, side: 1, lit: null, ignited: false, launched: false, swell: 0, stretch: 0, metres: 0,
        // the camera chasing it
        camera: 0, cameraSpeed: 0, cameraX: 0, zoom: 1,
        curve: [], cues: [], nextCue: 0, burnOut: 0, bangAt: 0, topSpeed: 0,
        zone: 0, sky: ZONES[0].color, far: [], near: [], air: [], spawnIn: 0,
        exhaust: [], smoke: [], casings: [], bits: [], confetti: [], trail: [], ribbons: [], rings: [], bursts: [],
        deep: false, freeze: 0, silhouette: null, baked: null, mood: 'calm', hop: 0, glow: 0, mascot: null, faceAt: Infinity, doneAt: 0,
      });
    }

    kick(size, zoom = 0, hold = 0) {
      if (this.calm) return;
      const s = this.shake;
      s.size = Math.min(46, s.size * 0.6 + size);
      s.t = 0;
      s.angle = rnd() * TAU;
      s.zoom = Math.min(0.14, s.zoom + zoom);
      this.hold = Math.max(this.hold, hold); // hit-stop: everything all but stops for a moment
    }
    /** A small bounce, for bolting a stage on. */
    bump(size = 3, stretch = 0.12) {
      this.kick(size);
      if (!this.calm) this.stretch = stretch;
    }

    // ---------------------------------------------------------------- planning a flight
    /**
     * show: { cards, name, lift, climb, end, blast, steps, bonuses, tier } (rules.fly plus the outcome).
     * The height is one curve that never dips, with everything else hung on it as timed cues.
     */
    launch(show) {
      this.reset();
      const { cards, steps, tier } = show;
      Object.assign(this, { show, tier, cards, phase: 'fly', mood: 'look' });
      const cue = (at, run) => this.cues.push({ at, run });
      const total = steps.reduce((sum, s) => sum + s.heights.length, 0);
      const pace = Math.min(1, 9 / total); // lots of firings come faster
      const liftOff = 1.05;
      let t = liftOff + 0.95 + Math.max(0, log10(show.lift) - 2.5) * 0.17;
      this.curve = [[0, 0], [liftOff, 0], [t, log10(show.lift)]];

      cue(0, () => {
        this.tell('sound', 'rush', 0.8);
        this.tell('caption', 'Stand well clear');
        this.kick(5);
        this.ignited = true;
      });
      cue(liftOff, () => {
        this.launched = true;
        this.thrust = 0.8;
        this.kick(24, 0.05, 0.05);
        this.tell('sound', 'boom', 0.4);
        this.tell('caption', show.bonuses.length ? show.bonuses.join(', ') : 'Lift-off');
        this.ribbons.push({ color: P.orange, from: 0 }, { color: P.cream, from: 0 });
      });
      let firing = 0;
      steps.forEach((step, i) => {
        const suit = cards[i].s;
        step.heights.forEach((metres, j) => {
          const m = firing++;
          cue(t, () => this.fire(i, j, m, suit, step));
          const last = j === step.heights.length - 1;
          t += Math.max(0.24, (last ? 0.62 : 0.4) * pace);
          this.curve.push([t, log10(metres)]);
        });
      });
      this.burnOut = t;
      this.bangAt = t + 0.95;
      const before = this.curve[this.curve.length - 2][1];
      this.curve[this.curve.length - 1][1] = Math.max(before, log10(show.climb) - 0.02);
      this.curve.push([this.bangAt, log10(show.climb)]);
      this.topSpeed = Math.min(TOP_SPEED, 1500 + total * 260);
      cue(this.burnOut, () => {
        this.thrust = 0;
        this.tell('sound', 'hiss', 0.5);
        this.tell('caption', show.name);
      });
      cue(this.bangAt, () => this.bang());
    }

    fire(stage, repeat, firing, suit, step) {
      if (repeat === 0) {
        this.lit = stage;
        this.dropCasing(stage);
        this.ribbons.push({ color: suit === 3 ? P.sky : SUIT_ART[suit].color, from: this.climbed });
        this.tell('caption', `Stage ${stage + 1} of ${this.cards.length}: ${B.rules.SUITS[suit].job}`);
      }
      this.thrust = Math.min(2.2, 0.9 + firing * 0.11 + stage * 0.1);
      this.stretch = 0.2;
      this.vx += this.side * (190 + Math.min(260, firing * 26));
      this.side = -this.side;
      this.kick(9 + Math.min(16, firing * 1.7), 0.02 + Math.min(0.03, firing * 0.003), 0.035 + Math.min(0.03, firing * 0.003));
      this.tell('sound', 'hit', Math.min(1, 0.45 + firing * 0.06), firing);
      this.tell('hit', step.one, SUIT_ART[suit].bright, repeat, stage);
      this.jet(suit, 14 + Math.min(14, firing));
    }

    /** The outcome with no movement, for people who ask for reduced motion. */
    still(show) {
      this.reset();
      const [cx, cy] = this.center;
      const { cards, tier } = show;
      Object.assign(this, { show, tier, cards, phase: 'rest', wideT: 99, deep: zoneAt(show.climb) >= DEEP_SPACE, mood: REACTION[tier] });
      this.bursts = [{ ...burst(cards, cx, cy, BURST_SIZE[tier], 9), at: 0, life: 1 }, ...this.companions(cards, tier, () => 0)];
      if (tier > 2) this.addFace(0);
    }

    /** The title screen: fireworks already up, and the rocket waving from its pad. */
    title(cards) {
      this.reset();
      const { left, right, wide, top } = this.view;
      const roomy = wide > 900;
      const spots = roomy ? [[left + wide * 0.56, 176, 150], [right - 130, 150, 128], [right - 80, 420, 76]] : [[left + 70, top + 90, 100], [right - 60, top + 170, 110]];
      Object.assign(this, { phase: 'title', cards, wideT: 99, mood: ['happy', 'glad', 'calm'], round: 8 });
      this.gather();
      this.bursts = spots.map(([x, y, size], i) => ({ ...burst(cards, x, y, size, [5, 9, 33][i]), at: 0.1 + i * 0.3, life: 1.1 }));
      this.mascot = { x: roomy ? right - 350 : PAD_X, y: 0, speed: 0, t: null, size: roomy ? 1.06 : 0.62 };
    }
    get leaving() {
      return Boolean(this.mascot && this.mascot.t != null);
    }
    /** Send the title's rocket up, then call done. */
    sendOff(done) {
      if (this.calm || !this.mascot) {
        done();
        return;
      }
      Object.assign(this.mascot, { t: 0, done });
      this.kick(8);
      this.tell('sound', 'rush', 1);
    }

    // ---------------------------------------------------------------- moving
    step(realDt) {
      const dt0 = Math.min(0.05, realDt);
      this.time += dt0;
      let dt = dt0;
      if (this.hold > 0) {
        this.hold -= dt0;
        dt *= 0.06;
      }
      if (this.phase === 'fly' || this.phase === 'wide') dt *= this.fast;
      const s = this.shake;
      s.size *= Math.exp(-dt0 * 5);
      s.zoom *= Math.exp(-dt0 * 6);
      s.t += dt0;
      this.stretch *= Math.exp(-dt * 7);
      this.glow *= Math.exp(-dt * 1.6);
      this.hop *= Math.exp(-dt * 0.55);
      if (this.phase === 'fly') this.stepFlight(dt);
      else if (this.phase === 'wide' || this.phase === 'rest') this.stepWide(dt);
      else if (this.phase === 'title') this.stepTitle(dt);
      this.bits = this.bits.filter((b) => {
        b.t += dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= Math.exp(-dt * (b.light ? 2.4 : 0.9));
        if (b.light) b.vy += (this.phase === 'fly' ? this.speed * 1.2 : 420) * dt;
        else b.vy += 330 * dt;
        b.r += b.spin * dt;
        return b.t < b.life;
      });
    }

    stepTitle(dt) {
      this.wideT += dt;
      const m = this.mascot;
      if (!this.leaving) return;
      m.t += dt;
      if (m.t > 0.55) {
        m.speed += 3000 * dt;
        m.y += m.speed * dt;
      }
      if (m.done && m.y > 1000) {
        const { done } = m;
        m.done = null;
        done();
      }
    }

    stepFlight(dt) {
      this.t += dt;
      while (this.nextCue < this.cues.length && this.cues[this.nextCue].at <= this.t) this.cues[this.nextCue++].run();
      if (this.phase !== 'fly') return; // that was the bang
      const liftOff = this.curve[1][0];
      const airborne = this.t > liftOff;
      const spent = this.t > this.burnOut;
      const along = clamp((this.t - liftOff) / (this.burnOut - liftOff));

      const wanted = !airborne ? 0 : spent ? 330 : 420 + (this.topSpeed - 420) * Math.pow(along, 0.8);
      this.speed += (wanted - this.speed) * (1 - Math.exp(-dt * (spent ? 4.5 : airborne ? 3.2 : 9)));
      this.climbed += this.speed * dt;
      this.chase(dt, airborne, spent, along);

      if (!this.calm) {
        if (!airborne) this.shake.size = Math.max(this.shake.size, 2 + this.t * 5);
        else if (!spent) this.shake.size = Math.max(this.shake.size, 1.5 + this.thrust * 1.7 + this.speed * 0.0007);
      }
      if (spent) {
        const near = (this.t - this.burnOut) / (this.bangAt - this.burnOut);
        this.swell = 0.36 * near * near;
        if (!this.calm) this.shake.size = Math.max(this.shake.size, near * 9);
      }
      this.metres = this.heightAt(this.t);
      this.tell('height', this.metres);
      this.passSkies(airborne);
      this.passThings(dt, spent);
      this.trailBehind(dt, airborne, spent);
    }

    /** The camera is always a little late, so every shove throws the rocket up the screen before it is caught. */
    chase(dt, airborne, spent, along) {
      this.cameraSpeed += (this.speed - this.cameraSpeed) * (1 - Math.exp(-dt / 0.34));
      this.camera += this.cameraSpeed * dt + (this.climbed - this.camera) * (1 - Math.exp(-dt * (spent ? 3 : 1.25)));
      const lag = 62 + (1 - this.zoom) * 520;
      this.camera = clamp(this.camera, this.climbed - lag, this.climbed + 60);
      const wobble = airborne && !spent ? Math.sin(this.t * 3.1) * 150 * along : 0;
      this.vx += (-this.x * (spent ? 30 : 17) - this.vx * (spent ? 8 : 3.1) + wobble) * dt;
      this.x += this.vx * dt;
      this.cameraX += (this.x * 0.45 - this.cameraX) * (1 - Math.exp(-dt * 2.4));
      const lean = spent ? 0 : clamp(this.vx / (520 + this.speed * 0.06), -1, 1) * 0.42;
      this.lean += (lean - this.lean) * (1 - Math.exp(-dt * 9));
      const zoom = spent ? 1.04 : 1 - 0.27 * Math.pow(this.speed / TOP_SPEED, 0.7);
      this.zoom += (zoom - this.zoom) * (1 - Math.exp(-dt * (spent ? 4 : 1.8)));
    }

    heightAt(t) {
      const c = this.curve;
      let i = 1;
      while (i < c.length - 1 && t > c[i][0]) i++;
      const [from, to] = [c[i - 1], c[i]];
      const power = lerp(from[1], to[1], clamp((t - from[0]) / (to[0] - from[0] || 1)));
      return power < 0.02 ? 0 : Math.pow(10, power);
    }

    /** Hang a paper curtain above the frame whenever the height reaches a new sky. */
    passSkies(airborne) {
      if (!airborne || zoneAt(this.metres) <= this.zone) return;
      this.zone++;
      const next = ZONES[this.zone];
      const ahead = -430 - this.speed * 0.06 + Math.min(0, this.view.top);
      this.far.push({ curtain: true, y: ahead, color: next.color, index: this.zone });
      if (next.hero) this.far.push({ name: next.hero, x: this.side > 0 ? 250 : 1030, y: ahead - 330, depth: 1, size: 1, r: 0, spin: 0, vary: {} });
    }

    passThings(dt, spent) {
      const { left, right } = this.view;
      this.spawnIn -= this.speed * dt;
      while (this.spawnIn < 0) {
        this.spawnIn += (230 + this.speed * 0.035) * (this.light ? 1.8 : 1);
        const list = ZONES[this.zone].things;
        let w = rnd() * list.reduce((sum, q) => sum + q[3], 0);
        const [name, depth, size] = list.find((q) => (w -= q[3]) <= 0) || list[0];
        const near = depth > 1.2; // passes between us and the rocket, so keep it off to the side
        const x = near ? PAD_X + (rnd() < 0.5 ? -1 : 1) * (480 + rnd() * 360) : left - 160 + rnd() * (right - left + 320);
        (near ? this.near : this.far).push({ name, x, y: -430 - rnd() * 120 + Math.min(0, this.view.top), depth, size: size * (0.85 + rnd() * 0.3), r: 0, spin: 0, vary: { flip: rnd() < 0.5, angle: rnd() * 6 } });
      }
      const move = (o) => {
        const depth = o.curtain ? 1 : o.depth;
        o.y += this.cameraSpeed * depth * dt;
        if (o.curtain) {
          if (!o.torn && o.y > 190) {
            o.torn = true;
            this.kick(14, 0.03);
            this.throwPaper(PAD_X + this.x - this.cameraX, 190, 34, 620);
            this.tell('sound', 'hit', 0.5, 0);
          }
          return true;
        }
        const away = o.x > PAD_X ? 1 : -1;
        if (spent && o.depth > 1.2) o.x += away * 1500 * dt;
        o.x -= this.vx * 0.225 * depth * dt;
        if (/bird|balloon|saucer|satellite/.test(o.name) && o.y > 300 && Math.abs(o.x - PAD_X) < 420) {
          // knocked aside by the blast
          o.spin += away * 9 * dt;
          o.x += away * 260 * dt;
        }
        o.r += o.spin * dt;
        return o.y < 1500;
      };
      this.far = this.far.filter(move);
      this.near = this.near.filter(move);
      const passed = this.far.findIndex((o) => o.curtain && o.y > 1500);
      if (passed >= 0) {
        this.sky = this.far[passed].color;
        this.far.splice(0, passed + 1);
      }
      const streaks = this.climbed > 0 ? Math.min(this.light ? 12 : 34, 4 + this.speed / 120) : 0;
      while (this.air.length < streaks) this.air.push({ x: left - 160 + rnd() * (right - left + 320), y: -300 - rnd() * 900, depth: 1.1 + rnd() * 1.3, color: (rnd() * 4) | 0, variant: (rnd() * 4) | 0 });
      this.air = this.air.filter((o) => (o.y += this.cameraSpeed * o.depth * dt) < 1400);
    }

    trailBehind(dt, airborne, spent) {
      if (this.ignited && !spent) {
        const [x, y] = this.onRocket(34);
        const count = this.light ? 2 : airborne ? 5 : 2;
        for (let i = 0; i < count; i++) {
          this.exhaust.push({ x: x + (rnd() - 0.5) * 46, y: y + rnd() * this.cameraSpeed * dt, vx: (rnd() - 0.5) * 210 - this.lean * 200, vy: 260 + rnd() * 300, t: 0, life: 0.4 + rnd() * 0.5, size: 20 + rnd() * 22, variant: i % 4 });
        }
        if (this.climbed < 700 && rnd() < 0.75) {
          const side = rnd() < 0.5 ? -1 : 1;
          this.smoke.push({ x: PAD_X + side * 30, vx: side * (240 + rnd() * 520), y: GROUND - 4 - rnd() * 14, r: 22, full: 46 + rnd() * 54, t: 0, tint: (rnd() * 3) | 0 });
        }
      }
      this.exhaust = this.exhaust.filter((o) => {
        o.t += dt;
        o.x += o.vx * dt;
        o.y += (o.vy + this.cameraSpeed) * dt;
        return o.t < o.life && o.y < 1400;
      });
      this.smoke = this.smoke.filter((o) => {
        o.t += dt;
        o.x += o.vx * dt;
        o.vx *= Math.exp(-dt * 1.9);
        o.r += (o.full - o.r) * dt * 3;
        return o.t < 2.6;
      });
      this.casings = this.casings.filter((o) => {
        o.t += dt;
        o.vy += (this.speed * 1.3 + 500) * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.r += o.spin * dt;
        return o.y < 1500;
      });
      if (!airborne) return;
      const last = this.trail[this.trail.length - 1];
      if (!last || this.climbed - last.at > 16) this.trail.push({ x: this.onRocket(20)[0] + this.cameraX, at: this.climbed });
      while (this.trail.length > 2 && this.trail[1].at < this.camera - 1300) this.trail.shift();
    }

    // ---------------------------------------------------------------- bits that fly off
    baseY() {
      return PAD_Y - (this.climbed - this.camera);
    }
    /** Where a point on the rocket is in the picture. y is measured from its base, negative upwards. */
    onRocket(y) {
      const [s, c] = [Math.sin(this.lean), Math.cos(this.lean)];
      return [PAD_X + this.x - this.cameraX - s * (y + 230), this.baseY() - 230 + c * (y + 230)];
    }
    dropCasing(stage) {
      const [x, y] = this.onRocket(-STAGE_H * (stage + 0.5));
      for (const side of [-1, 1]) {
        this.casings.push({ image: stageImage(this.cards[stage]), side, x, y, vx: side * (260 + rnd() * 160) + this.vx * 0.5, vy: -this.speed * 0.1 - 120, r: this.lean, spin: side * (3 + rnd() * 4), t: 0 });
      }
    }
    jet(suit, count) {
      const [x, y] = this.onRocket(10);
      for (let i = 0; i < (this.light ? count / 3 : count); i++) {
        const a = rnd() * TAU;
        this.bits.push({ kind: 'paint', light: true, x, y, vx: Math.cos(a) * (300 + rnd() * 420), vy: Math.sin(a) * 300 + this.speed * 0.3, life: 0.45 + rnd() * 0.25, t: 0, size: 26 + rnd() * 34, color: SUIT_ART[suit].paints[i % 4], r: 0, spin: 0 });
      }
    }
    throwPaper(x, y, count, speed) {
      for (let i = 0; i < (this.light ? count / 3 : count); i++) {
        const a = rnd() * TAU;
        const v = speed * (0.3 + rnd());
        this.bits.push({ kind: 'paper', light: true, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7, life: 0.9 + rnd() * 0.5, t: 0, size: 9 + rnd() * 12, r: rnd() * 6, spin: rnd() * 14 - 7, color: BRIGHT[i % 8] });
      }
    }
    rain(count) {
      if (this.calm) return;
      const { left, wide, top } = this.view;
      for (let i = 0; i < (this.light ? count / 3 : count); i++) this.confetti.push({ x: left + rnd() * wide, y: top - rnd() * 640 - 10, speed: 50 + rnd() * 80, size: 5 + rnd() * 8, phase: rnd() * 6, color: pick(BRIGHT), flutter: 2 + rnd() * 4 });
    }

    // ---------------------------------------------------------------- the explosion
    companions(cards, tier, startAt) {
      const { wide } = this.view;
      const spread = clamp(wide / 1280, 0.42, 1.35);
      const size = clamp(spread, 0.62, 1);
      return COMPANIONS[tier].map(([dx, y, z], i) => ({ ...burst(cards, PAD_X + dx * spread, y + this.raise + (spread < 0.7 ? (i % 2 ? 130 : -110) : 0), z * size, 40 + i * 13, this.light ? 0.4 : 0.55), at: startAt(i), life: 0.95, companion: true }));
    }
    addFace(at) {
      const size = Math.min(172, this.view.wide * 0.33);
      this.bursts.push({ ...faceBurst(this.center[0], this.center[1] + 14, size), at, life: at ? 1.25 : 1 });
    }

    /** The rocket itself goes off: its hat, eyes, gloves, fins and cards fly out of the paint. */
    bang() {
      const { tier, cards, show, zoom } = this;
      const [cx, cy] = this.center;
      const inView = ([x, y]) => [(x - PAD_X) * zoom + PAD_X, (y - MID_Y) * zoom + MID_Y];
      const from = inView(this.onRocket(-200)); // where it is on the screen as it blows
      // The wide shot starts pulled in on the burst, so pieces have to be placed as that camera sees them.
      const place = (y) => {
        const [px, py] = inView(this.onRocket(y));
        return [cx + (px - from[0]) / PULL_IN, cy + (py - from[1]) / PULL_IN];
      };
      const scale = zoom / PULL_IN;
      this.burstFrom = from;
      this.silhouette = this.drawSilhouette();
      this.bits = [];
      const throwBit = (o) => this.bits.push({ t: 0, life: 1.5 + rnd() * 0.7, r: rnd() * 6, spin: rnd() * 16 - 8, ...o });
      cards.forEach((c, i) => {
        const [x, y] = place(-STAGE_H * (i + 0.5));
        for (let q = 0; q < 7; q++) {
          const a = rnd() * TAU;
          const v = 120 + rnd() * 300;
          throwBit({ kind: 'shard', x: x + (q - 3) * 8 * scale, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70, size: (16 + rnd() * 20) * scale * 1.25, life: 0.8 + rnd() * 0.8, color: SUIT_ART[c.s].paints[q % 4], cut: rnd() });
        }
      });
      const head = -cards.length * STAGE_H;
      for (const kind of ['glove', 'eye', 'fin']) {
        for (const side of [-1, 1]) {
          const [x, y] = place(kind === 'fin' ? -40 : head - 60);
          throwBit({ kind, side, x: x + side * 20 * scale, y, vx: side * (110 + rnd() * 160), vy: (kind === 'fin' ? 40 : -150) - rnd() * 120, size: scale, life: 2.2 });
        }
      }
      const [hx, hy] = place(head - HEAD_H - 40);
      throwBit({ kind: 'hat', x: hx, y: hy, vx: 60, vy: -330, size: scale, life: 2.6, spin: 9, r: 0 });
      throwBit({ kind: 'mouth', x: hx, y: hy + 80 * scale, vx: -60, vy: -90, size: scale, life: 2, spin: 5, r: 0 });

      Object.assign(this, { phase: 'wide', wideT: 0, pull: PULL_IN, deep: zoneAt(show.climb) >= DEEP_SPACE, freeze: this.calm ? 0 : tier > 0 ? 0.11 : 0.05, glow: 1, mood: 'look' });
      this.kick([14, 28, 44, 46, 46][tier], [0.02, 0.05, 0.1, 0.12, 0.12][tier], [0, 0.04, 0.07, 0.08, 0.08][tier]);
      this.tell('sound', 'boom', [0.35, 0.65, 1, 1, 1][tier]);
      this.tell('slam', `×${show.blast}`, P.cream);
      this.tell('height', show.climb);
      this.tell('caption', 'This rocket');
      this.bursts = [{ ...burst(cards, cx, cy, BURST_SIZE[tier], 9), at: 0, life: 1.15 }, ...this.companions(cards, tier, (i) => 0.95 + i * 0.2)];
      this.rings = [P.cream, P.orange, P.teal].slice(0, [1, 2, 3, 3, 3][tier]).map((color, i) => ({ t: -i * 0.07, color }));
      this.faceAt = tier > 2 ? 2.35 : Infinity;
      this.doneAt = [2.3, 2.7, 3, 4.3, 5][tier];
    }

    stepWide(dt) {
      if (this.freeze > 0) {
        this.freeze -= dt;
        return;
      }
      const before = this.wideT;
      this.wideT += dt;
      const { tier, show, wideT } = this;
      const reached = (t) => before < t && wideT >= t;
      this.pull = 1 + (PULL_IN - 1) * Math.pow(1 - clamp(wideT / 1.55), 2.6);
      if (this.phase === 'wide' && wideT > 0.05 && wideT < 1.1) this.tell('height', Math.pow(10, lerp(log10(show.climb), log10(show.end), easeOut(wideT / 1.05))));
      for (const b of this.bursts) {
        if (!b.companion || !reached(b.at)) continue;
        this.kick(9, 0.012);
        this.tell('sound', 'boom', 0.3);
        this.glow = Math.max(this.glow, 0.5);
        this.hop = Math.max(this.hop, 8);
      }
      for (const r of this.rings) r.t += dt;
      if (reached(0.72)) {
        this.mood = REACTION[tier];
        if (tier > 0) {
          this.kick([0, 8, 16, 20, 22][tier]);
          this.hop = [0, 5, 20, 28, 34][tier];
        }
        if (tier > 1) this.rain(60);
      }
      if (reached(1.5)) {
        this.tell('height', show.end);
        if (tier > 1) {
          this.tell('slam', ['', '', 'Cleared', 'Smashed it', 'Town wrecker'][tier], P.mustard);
          this.kick(18, 0.03, 0.04);
          this.tell('sound', 'hit', 1, 0);
          this.hop = 28;
        }
      }
      if (reached(this.faceAt)) {
        this.addFace(this.faceAt);
        this.kick(46, 0.12, 0.07);
        this.tell('sound', 'boom', 1);
        this.glow = 1;
        this.hop = 40;
        this.rings = [P.red, P.cream, P.mustard].map((color, i) => ({ t: -i * 0.07, color }));
        this.rain(50);
      }
      if (tier > 3) {
        for (let i = 0; i < 3; i++) {
          if (!reached(3.5 + i * 0.34)) continue;
          this.kick(26, 0.05, 0.03);
          this.tell('sound', 'hit', 1, i * 3);
          this.hop = 40;
          this.throwPaper(PAD_X, 200, 30, 520);
          this.rings.push({ t: 0, color: BRIGHT[i] });
        }
      }
      if (this.phase === 'wide' && reached(this.doneAt)) {
        this.phase = 'rest';
        this.tell('done');
      }
      const { left, wide, top } = this.view;
      for (const c of this.confetti) {
        c.y += c.speed * dt;
        c.x += Math.sin(this.time * 1.7 + c.phase) * 26 * dt;
        if (c.y > GROUND + 20) {
          c.y = top - 20;
          c.x = left + rnd() * wide;
        }
      }
    }

    // ---------------------------------------------------------------- drawing
    /** Point the canvas at the scene, with the shake and (in flight) the camera's zoom and tilt. */
    aim(g, res, shaking = true) {
      const s = this.shake;
      const amount = shaking ? this.shakeScale : 0;
      const buzz = (q) => Math.sin(this.time * 61 * q + q * 9) * 0.6 + Math.sin(this.time * 97 * q + 2) * 0.4;
      const along = Math.cos(s.t * 52);
      const across = Math.sin(s.t * 71) * 0.45;
      const size = s.size * amount;
      const sx = size * (Math.cos(s.angle) * along - Math.sin(s.angle) * across) * 0.8 + buzz(1) * size * 0.25;
      const sy = size * (Math.sin(s.angle) * along + Math.cos(s.angle) * across) * 0.8 + buzz(1.3) * size * 0.25;
      this.shift = [sx * this.view.k, sy * this.view.k];
      const flying = this.phase === 'fly';
      const zoom = (flying ? this.zoom : 1) * (1 + s.zoom * amount);
      const k = this.view.k * res;
      g.setTransform(k, 0, 0, k, this.view.ox * res, this.view.oy * res);
      g.translate(PAD_X + sx, MID_Y + sy);
      g.rotate((flying ? -this.lean * 0.22 : 0) + buzz(0.7) * size * 0.0006);
      g.scale(zoom, zoom);
      g.translate(-PAD_X, -MID_Y);
    }

    draw() {
      const { g } = this;
      g.lineCap = 'butt';
      g.lineJoin = 'round';
      if (this.freeze > 0) this.drawFreeze(g);
      else if (this.phase === 'build' || this.phase === 'fly') this.drawClose(g);
      else this.drawWide(g);
    }

    /** What the rocket is doing with its hands and face. */
    pose() {
      const t = this.time;
      const [jitter, jitter2] = [Math.sin(t * 23) * 9, Math.cos(t * 19) * 9];
      if (this.phase === 'build') {
        const wave = this.calm ? 0 : Math.sin(t * 5);
        return { hands: [[-116, 34, -2.2], [120, -70 + wave * 5, 0.25 + wave * 0.35]], face: { eye: t % 4.1 < 0.13 && !this.calm ? 'joy' : 'pie', mouth: 'grin', look: this.look || [0.4, 0.5] } };
      }
      if (this.t > this.burnOut) {
        const out = 150 + this.swell * 90;
        return { hands: [[-out, -34 + jitter * 0.4, -1.1], [out, -34 + jitter2 * 0.4, 1.1]], face: { eye: 'squeeze', mouth: 'puff' }, faceSize: 1 + this.swell * 0.7 };
      }
      if (!this.launched) return { hands: [[-102, -52 + jitter * 0.3, 0.35], [102, -52 + jitter2 * 0.3, -0.35]], face: { eye: 'wide', mouth: 'grit', look: [Math.sin(t * 9) * 0.8, 0.9] } };
      const along = this.lit == null ? 0 : (this.lit + 1) / this.cards.length;
      const hands = along > 0.75 ? [[-104, -54 + jitter, 0.3], [128 + jitter2, 120 + jitter, 2.8]] : [[-128 - jitter2, 104 + jitter, 3.5], [128 + jitter, 108 + jitter2, 2.8]];
      if (along < 0.35) return { hands, face: { eye: 'joy', mouth: 'laugh' } };
      if (along < 0.75) return { hands, face: { eye: 'pie', mouth: 'grin', look: [this.lean * 3, -1] } };
      return { hands, face: { eye: 'wide', mouth: 'scream', look: [Math.sin(t * 14), -0.7], brow: 0 } };
    }

    drawRocket(g) {
      const standing = this.phase === 'build';
      const spent = this.t > this.burnOut;
      const breath = standing && !this.calm ? Math.sin(this.time * 2.6) * 0.008 : 0;
      g.save();
      g.translate(PAD_X + this.x - this.cameraX, this.baseY() - 230);
      g.rotate(this.lean);
      g.scale(1 - this.stretch * 0.5 - breath, 1 + this.stretch * 0.55 + breath);
      g.translate(0, 230);
      rocket(g, {
        cards: this.cards, time: this.calm ? 0 : this.time, lit: this.lit, swell: this.swell, selected: this.selected,
        shiver: standing ? 0 : spent ? 1 + this.swell * 16 : 0.8 + this.speed * 0.0005,
        hatLift: standing ? 0 : clamp(this.speed / TOP_SPEED) * 9 + (spent ? this.swell * 40 : 0),
        hatTilt: standing ? 0 : Math.sin(this.time * 31) * 0.02,
        ...this.pose(),
      });
      g.restore();
    }

    drawFlame(g, power, x, y, lean = 0) {
      g.save();
      g.translate(x, y);
      g.rotate(lean);
      [[1, 1, P.red], [0.76, 0.8, P.orange], [0.52, 0.6, P.mustard], [0.3, 0.4, P.white]].forEach(([w, l, color], i) => {
        const width = (34 + power * 20) * w;
        const length = (90 + power * 120) * l * (1 + Math.sin(this.time * (43 + i * 11)) * 0.09);
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(-32 * w, 0);
        g.bezierCurveTo(-width * 1.5, length * 0.35, -width * 0.7, length * 0.7, Math.sin(this.time * 31 + i) * 9, length);
        g.bezierCurveTo(width * 0.7, length * 0.7, width * 1.5, length * 0.35, 32 * w, 0);
        g.fill();
      });
      g.restore();
    }

    /** On the pad and in flight. */
    drawClose(g) {
      const { view, speed } = this;
      this.aim(g, view.res);
      g.fillStyle = this.sky;
      g.fillRect(-1600, -1600, 4480, 3600);
      if (this.sky === ZONES[0].color) {
        // The night slides down slowly behind everything.
        const k = Math.max(1.42, (view.wide * 1.45) / 1360);
        g.drawImage(nightSky(), PAD_X - 680 * k, MID_Y - 440 * k + Math.min(900, this.camera * 0.12) * 0.5 * k, 1360 * k, 900 * k);
      } else this.drawFarRings(g);
      if (this.camera < 1700) {
        g.save();
        g.translate(0, this.camera);
        drawHills(g);
        drawTown(g, this.round, false, view.k * view.res);
        this.drawSmoke(g);
        drawCrowd(g, this.crowd, this.mood, this.time, false, this.calm ? 0 : this.phase === 'fly' ? 7 : 3);
        g.restore();
      }
      this.far.forEach((o) => this.drawThing(g, o));
      const airColors = ZONES[this.zone].air;
      for (const o of this.air) stroke(g, airColors[o.color], o.variant, o.x, o.y, Math.PI / 2, 50 + speed * 0.085 * o.depth, 4 + o.depth * 3, 0.5);
      this.drawRibbons(g);
      for (const o of this.exhaust) {
        const q = o.t / o.life;
        const color = q < 0.16 ? P.white : q < 0.34 ? P.mustard : q < 0.58 ? P.orange : q < 0.8 ? P.red : P.maroon;
        stroke(g, color, o.variant, o.x, o.y, Math.atan2(o.vy + speed * 0.5, o.vx), o.size * (1.5 + speed * 0.0006), o.size * (1 - q * 0.6));
      }
      if (this.ignited && this.t <= this.burnOut) this.drawFlame(g, this.launched ? this.thrust : 0.25 + this.t * 0.3, ...this.onRocket(24), this.lean);
      this.drawRocket(g);
      for (const o of this.casings) {
        g.save();
        g.translate(o.x + o.side * 37, o.y);
        g.rotate(o.r);
        g.drawImage(o.image, o.side < 0 ? 0 : STAGE_W, 0, STAGE_W, STAGE_H * 2, -STAGE_W / 4, -STAGE_H / 2, STAGE_W / 2, STAGE_H);
        g.restore();
      }
      this.drawBits(g);
      this.near.forEach((o) => this.drawThing(g, o));
      if (this.swell > 0) {
        // The picture closes in on it.
        const [x, y] = this.onRocket(-230);
        const shade = g.createRadialGradient(x, y, 190, x, y, 760);
        shade.addColorStop(0, 'rgba(10,15,32,0)');
        shade.addColorStop(1, `rgba(10,15,32,${(0.82 * this.swell) / 0.36})`);
        g.fillStyle = shade;
        g.fillRect(-1600, -1600, 4480, 3600);
      }
    }

    drawThing(g, o) {
      if (o.curtain) {
        drawCurtain(g, o.y, o.color, o.index);
        return;
      }
      const [dx, dy] = [PAD_X - o.x, 380 - o.y];
      const far = Math.hypot(dx, dy) || 1;
      g.save();
      g.translate(o.x, o.y);
      g.rotate(o.r);
      g.scale(o.size, o.size * (1 + this.speed * 0.00002));
      THINGS[o.name](g, this.time, [dx / far, dy / far], o.vary);
      g.restore();
    }

    /** Huge faint rings a long way off, so even an empty sky slides past. */
    drawFarRings(g) {
      for (let i = 0; i < 3; i++) {
        const y = ((this.camera * 0.16 + i * 640) % 1920) - 460;
        for (let q = 0; q < 4; q++) disc(g, [260, 1050, 560][i], y, 300 - q * 70, q % 2 ? this.sky : 'rgba(255,255,255,.045)');
      }
    }

    drawSmoke(g) {
      for (const o of this.smoke) {
        const q = o.t / 2.6;
        const r = o.r * (1 - q * q * 0.5);
        g.globalAlpha = 1 - q * q;
        disc(g, o.x, o.y - r * 0.4, r, [P.cream, P.mustard, P.cream][o.tint]);
        disc(g, o.x, o.y - r * 0.4, r * 0.66, [P.orange, P.cream, P.teal][o.tint]);
        disc(g, o.x, o.y - r * 0.4, r * 0.34, [P.cream, P.red, P.cream][o.tint]);
      }
      g.globalAlpha = 1;
    }

    /** One ribbon per stage that has burnt, waving behind the rocket. */
    drawRibbons(g) {
      const { trail } = this;
      if (trail.length < 2) return;
      const lanes = [0, -1, 1, -2, 2, -3, 3];
      const width = 23;
      const [nozzle] = this.onRocket(20);
      g.save();
      g.lineCap = 'round';
      g.lineWidth = width + 1;
      this.ribbons.slice(0, 7).forEach((ribbon, i) => {
        g.strokeStyle = ribbon.color;
        g.beginPath();
        g.moveTo(nozzle + lanes[i] * width * 0.35, this.baseY() + 30);
        for (let k = trail.length - 1; k >= 0; k--) {
          const p = trail[k];
          if (p.at < ribbon.from) break;
          const behind = this.climbed - p.at;
          const wave = Math.sin(this.time * 4 + p.at * 0.006) * Math.min(46, behind * 0.06);
          const y = PAD_Y + 30 + (this.camera - p.at);
          g.lineTo(p.x - this.cameraX + wave + lanes[i] * width * Math.min(1, 0.35 + behind * 0.004), y);
          if (y > 1300) break;
        }
        g.stroke();
      });
      g.restore();
    }

    drawBits(g) {
      for (const b of this.bits) {
        const q = b.t / b.life;
        const fade = q > 0.75 ? 1 - (q - 0.75) * 4 : 1;
        if (b.kind === 'paint') {
          stroke(g, b.color, 1, b.x, b.y, Math.atan2(b.vy, b.vx), b.size * (1 - q * 0.5), 11 * (1 - q));
          continue;
        }
        if (b.kind === 'paper') {
          paperSquare(g, b.x, b.y, b.size * fade, b.r, Math.cos(b.t * 9 + b.r), b.color);
          continue;
        }
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.r);
        g.scale(b.size * fade, b.size * fade);
        g.lineJoin = 'round';
        if (b.kind === 'shard') {
          g.fillStyle = b.color;
          g.strokeStyle = P.ink;
          g.lineWidth = 0.16;
          g.beginPath();
          g.moveTo(-1, -0.6 - b.cut * 0.4);
          g.lineTo(0.9, -0.8);
          g.lineTo(1.1 - b.cut, 0.9);
          g.lineTo(-0.8, 0.5 + b.cut * 0.5);
          g.closePath();
          g.fill();
          g.stroke();
        } else if (b.kind === 'glove') glove(g, 0, 0, 0, b.side > 0);
        else if (b.kind === 'eye') paint(g, [[ellipse(0, 0, 31, 47), P.white, P.ink, 8], [ellipse(3, 5, 17, 27), P.ink]]);
        else if (b.kind === 'mouth') {
          g.scale(1.1, 1.1);
          g.translate(0, -55);
          paint(g, face({ eye: 'none', mouth: 'laugh', nose: 0 }));
        } else if (b.kind === 'fin') {
          g.scale(b.side, 1);
          paint(g, [['M-40 -60C10 -50 40 0 38 60C10 34 -10 30 -40 28z', P.red], ['M-40 -10C-10 -4 4 12 6 34C-10 30 -20 28 -40 28z', P.orange]]);
        } else if (b.kind === 'hat') {
          g.translate(0, 48);
          drawHat(g, 106, 98);
        }
        g.restore();
      }
    }

    drawSilhouette() {
      const res = this.view.res * 0.5;
      const c = newCanvas(this.view.w * res, this.view.h * res);
      const g = c.getContext('2d');
      this.aim(g, res, false);
      this.drawRocket(g);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = P.ink;
      g.fillRect(0, 0, c.width, c.height);
      return c;
    }

    /** The split second of the blast: a black rocket on red and cream rays. */
    drawFreeze(g) {
      const { view } = this;
      const k = view.k * view.res;
      const [x, y] = this.burstFrom;
      g.setTransform(k, 0, 0, k, view.ox * view.res, view.oy * view.res);
      g.fillStyle = P.cream;
      g.fillRect(-1600, -1600, 4480, 3600);
      g.fillStyle = P.red;
      for (let i = 1; i < 16; i += 2) {
        const a = (i * TAU) / 16;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * 2600, y + Math.sin(a) * 2600);
        g.lineTo(x + Math.cos(a + TAU / 16) * 2600, y + Math.sin(a + TAU / 16) * 2600);
        g.fill();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.silhouette, 0, 0, this.canvas.width, this.canvas.height);
    }

    /** After the bang: the burst, the town and everyone in it. Also the title screen. */
    drawWide(g) {
      const { view, wideT, rings, deep } = this;
      const [cx, cy] = this.center;
      const pull = this.phase === 'wide' ? this.pull : 1;
      const out = clamp(1 - (pull - 1) / (PULL_IN - 1));
      const from = this.burstFrom || this.center;
      this.aim(g, view.res);
      g.fillStyle = deep ? ZONES[DEEP_SPACE].color : P.navy;
      g.fillRect(-1600, -1600, 4480, 3600);
      g.save();
      g.translate(lerp(from[0], cx, out), lerp(from[1], cy, out));
      g.scale(pull, pull);
      g.translate(-cx, -cy);

      // Once nothing in the sky is growing any more, keep a picture of it: there can be 2,000 strokes up there.
      const faceDue = this.faceAt < Infinity && wideT <= this.faceAt;
      const finished = pull < 1.001 && !faceDue && this.bursts.every((b) => wideT > b.at + b.life);
      if (finished && !this.baked) {
        const margin = 50;
        const box = { x: view.left - margin, y: view.top - margin, w: view.wide + margin * 2, h: GROUND + 260 - view.top + margin * 2 };
        const k = view.k * view.res;
        const image = newCanvas(box.w * k, box.h * k);
        const b = image.getContext('2d');
        b.scale(k, k);
        b.translate(-box.x, -box.y);
        this.drawSky(b, 99);
        this.baked = { ...box, image };
      }
      if (this.baked) g.drawImage(this.baked.image, this.baked.x, this.baked.y, this.baked.w, this.baked.h);
      else this.drawSky(g, wideT);

      for (const r of rings) {
        const e = clamp(r.t);
        if (e <= 0 || e >= 1) continue;
        g.strokeStyle = r.color;
        g.lineWidth = 34 * (1 - e) * (1 - e) + 1;
        g.globalAlpha = 1 - e * e;
        g.beginPath();
        g.arc(cx, cy, 30 + easeOut(e) * 760, 0, 7);
        g.stroke();
        g.globalAlpha = 1;
      }
      if (!deep) drawHills(g);
      drawTown(g, this.round, deep, view.k * view.res);
      if (this.glow > 0.02 && !this.light) {
        // The flash lights the rooftops.
        g.save();
        g.globalCompositeOperation = 'overlay';
        g.globalAlpha = this.glow * 0.5;
        const light = g.createLinearGradient(0, 330, 0, 640);
        light.addColorStop(0, 'rgba(246,180,53,0)');
        light.addColorStop(1, 'rgba(246,180,53,1)');
        g.fillStyle = light;
        g.fillRect(view.left - 100, 330, view.wide + 200, 600);
        g.restore();
      }
      const idleHop = this.phase !== 'title' && this.tier > 1 ? 7 : this.phase === 'title' ? 3 : 0;
      drawCrowd(g, this.crowd, this.mood, this.time, deep, this.calm ? 0 : this.hop > 1 ? this.hop : idleHop);
      for (const c of this.confetti) paperSquare(g, c.x, c.y, c.size, c.phase + this.time * 0.8, Math.cos(this.time * c.flutter + c.phase), c.color);
      if (this.mascot) this.drawMascot(g);
      this.drawBits(g);
      g.restore();
    }

    drawSky(g, t) {
      const { left, wide, top } = this.view;
      const shown = clamp(t / 0.5);
      const k = Math.max(1, (wide + 100) / 1360, (GROUND + 100 - top) / 900);
      g.save();
      g.globalAlpha = shown;
      g.drawImage(nightSky(), left + wide / 2 - 680 * k, top - 40, 1360 * k, 900 * k);
      if (this.deep) {
        g.globalAlpha = shown * 0.4;
        g.fillStyle = '#5a1b6e';
        g.fillRect(left - 100, top - 100, wide + 200, 1200 - top);
        g.globalAlpha = shown;
        const edge = Math.min(580, wide / 2 - 60);
        for (const [name, side, y, size, flip, angle] of [['whip', -0.9, 470, 0.5, true, 0], ['wedge', 0.96, 520, 0.5, false, 0.5], ['halo', -1, 66, 0.5, true, 0], ['checks', 0.97, 66, 0.55, false, 0.5], ['lines', -0.38, 60, 0.5, false, 0.2], ['arcs', 0.41, 74, 0.42, false, -0.5]]) {
          g.save();
          g.translate(PAD_X + side * edge, y);
          g.scale(size, size);
          THINGS[name](g, 1, [0, 0], { flip, angle });
          g.restore();
        }
      }
      g.restore();
      const facing = this.bursts.find((b) => b.isFace);
      const dim = facing ? 1 - 0.45 * clamp((t - facing.at) / 0.5) : 1; // the rest fades back behind the face
      for (const b of this.bursts) {
        if (t <= b.at) continue;
        if (b.isFace) {
          g.save();
          g.globalAlpha = 0.55 * clamp((t - b.at) * 2);
          disc(g, b.x, b.y, b.size * 1.37, P.navy);
          g.restore();
        }
        const grown = (t - b.at) / b.life;
        if (grown > 1) this.drawFinished(g, b, b.isFace ? 1 : dim);
        else drawBurst(g, b, grown, b.isFace ? 1 : dim);
      }
    }

    /** A burst that has stopped growing is a picture from then on: painting its strokes again every frame is slow. */
    drawFinished(g, b, alpha) {
      const k = this.view.k * this.view.res;
      if (!b.image || b.imageScale !== k) {
        b.reach = b.strokes.reduce((far, s) => Math.max(far, Math.hypot(s.x, s.y) + s.length), 0) + 4;
        b.image = newCanvas(b.reach * 2 * k, b.reach * 2 * k);
        b.imageScale = k;
        const p = b.image.getContext('2d');
        p.scale(k, k);
        drawBurst(p, { strokes: b.strokes, x: b.reach, y: b.reach }, 9, 1);
      }
      const before = g.globalAlpha;
      g.globalAlpha = before * alpha;
      g.drawImage(b.image, b.x - b.reach, b.y - b.reach, b.reach * 2, b.reach * 2);
      g.globalAlpha = before;
    }

    drawMascot(g) {
      const m = this.mascot;
      const t = this.calm ? 0 : this.time;
      const off = this.leaving;
      const wave = Math.sin(t * 5);
      g.save();
      g.translate(m.x, GROUND + 14 - m.y);
      g.scale(m.size, m.size);
      if (off) this.drawFlame(g, m.t > 0.55 ? 1.2 : 0.2, 0, 24);
      rocket(g, {
        cards: this.cards, time: t, shiver: off ? 3 : 0,
        hands: off ? [[-102, -52, 0.35], [102, -52, -0.35]] : [[-116, 34, -2.2], [122, -74 + wave * 6, 0.25 + wave * 0.35]],
        face: off ? { eye: m.t > 0.55 ? 'joy' : 'wide', mouth: m.t > 0.55 ? 'laugh' : 'grit' } : { eye: t % 4.3 < 0.13 && t ? 'joy' : 'pie', mouth: 'grin', look: this.look || [-0.6, 0.2] },
      });
      g.restore();
    }
  }

  B.World = World;
  B.burst = burst;
  B.drawBurst = drawBurst;
})(window.WorkGames);
