// The asset library: particles for a 2D canvas. Sparks, smoke, dust, confetti, rain, snow and the rest, as presets that
// any option can change. They throw their own seeded dice and never Math.random, so the same calls give the same
// picture, and a look's sparks never change a game's rules. The stepping runs in Node too; drawing needs a canvas.
// Needs core.js.
//
//   const fx = L.particles({ seed: 1 });
//   fx.burst('sparks', x, y);                                       // a preset
//   fx.burst('confetti', x, y, { count: 80, colours: P.ramp });     // a preset with changes
//   const rain = fx.spout('rain', { x: 0, y: -20, w: 960, rate: 300 });  // keeps coming until rain.stop()
//   in the loop: fx.step(dt); fx.draw(ctx);
//
// Positions are pixels (or whatever units the canvas is drawn in), speeds pixels a second, angles radians with 0 to the
// right and π/2 straight down, as a canvas counts them.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;
  const { TAU } = L;
  const UP = -Math.PI / 2;
  const DOWN = Math.PI / 2;

  // count: how many a burst makes. life, speed, size, spin: [least, most]. angle and spread: where they go. gravity: pixels
  // a second each second (negative rises). drag: how fast they slow (per second). grow: size at the end over size at the
  // start. wobble: how far they sway sideways. alpha: at the start; they fade out. shape: dot | soft | spark | square |
  // star | ring | leaf. blend: 'lighter' adds light (fire, sparks), 'source-over' paints (smoke, confetti).
  const PRESETS = {
    sparks: { count: 24, life: [0.3, 0.7], speed: [180, 420], angle: 0, spread: TAU, gravity: 500, drag: 1.5, size: [1.5, 3], shape: 'spark', blend: 'lighter', colours: ['#fff6c8', '#ffc84a', '#ff7a1a'] },
    embers: { count: 14, life: [0.8, 1.8], speed: [20, 70], angle: UP, spread: 1.2, gravity: -60, drag: 0.8, size: [1.5, 3.5], wobble: 18, shape: 'dot', blend: 'lighter', colours: ['#ffd24a', '#ff7a1a', '#c2200a'] },
    smoke: { count: 10, life: [1, 2.2], speed: [15, 45], angle: UP, spread: 0.8, gravity: -25, drag: 1, size: [8, 14], grow: 3, wobble: 8, alpha: 0.35, shape: 'soft', blend: 'source-over', colours: ['#8a8a8a', '#5a5a5a'] },
    dust: { count: 12, life: [0.4, 0.9], speed: [30, 90], angle: UP, spread: Math.PI, gravity: 40, drag: 3, size: [3, 6], grow: 2.2, alpha: 0.45, shape: 'soft', blend: 'source-over', colours: ['#c8b090', '#a89070'] },
    confetti: { count: 40, life: [1.4, 2.4], speed: [220, 420], angle: UP, spread: 1.4, gravity: 420, drag: 2.2, size: [4, 7], spin: [-12, 12], wobble: 14, shape: 'square', blend: 'source-over', colours: ['#e8322a', '#f7c21a', '#3c7fe0', '#2a9a4a', '#ff3ea5'] },
    debris: { count: 16, life: [0.6, 1.2], speed: [120, 320], angle: 0, spread: TAU, gravity: 700, drag: 0.6, size: [2, 5], spin: [-10, 10], shape: 'square', blend: 'source-over', colours: ['#6a625a', '#8a7a6a', '#4a4440'] },
    splash: { count: 18, life: [0.35, 0.7], speed: [120, 260], angle: UP, spread: 1.6, gravity: 800, drag: 1, size: [2, 4], shape: 'dot', blend: 'source-over', alpha: 0.85, colours: ['#d8f4ff', '#8ac8f0', '#4a9ad0'] },
    bubbles: { count: 10, life: [1, 2], speed: [20, 50], angle: UP, spread: 0.8, gravity: -80, drag: 1, size: [3, 7], wobble: 22, shape: 'ring', blend: 'source-over', alpha: 0.8, colours: ['#d8f4ff', '#ffffff'] },
    stars: { count: 12, life: [0.5, 1], speed: [60, 180], angle: 0, spread: TAU, gravity: 0, drag: 2.5, size: [4, 8], spin: [-4, 4], shape: 'star', blend: 'lighter', colours: ['#fff4b0', '#ffd24a'] },
    glow: { count: 8, life: [0.3, 0.6], speed: [0, 30], angle: 0, spread: TAU, gravity: 0, drag: 2, size: [10, 20], grow: 1.8, alpha: 0.6, shape: 'soft', blend: 'lighter', colours: ['#ffe8a0'] },
    rain: { count: 1, life: [0.5, 0.8], speed: [700, 900], angle: DOWN + 0.15, spread: 0.03, gravity: 0, drag: 0, size: [1, 1.5], alpha: 0.5, shape: 'spark', blend: 'source-over', colours: ['#a8c8e8'] },
    snow: { count: 1, life: [3, 6], speed: [30, 60], angle: DOWN, spread: 0.4, gravity: 0, drag: 0, size: [1.5, 3.5], wobble: 25, alpha: 0.9, shape: 'dot', blend: 'source-over', colours: ['#ffffff'] },
    leaves: { count: 8, life: [3, 5], speed: [30, 60], angle: DOWN, spread: 0.6, gravity: 10, drag: 0.5, size: [4, 6], spin: [-3, 3], wobble: 40, shape: 'leaf', blend: 'source-over', colours: ['#c8702e', '#e8b05a', '#8a4320', '#a6c95a'] },
  };
  const SHAPES = ['dot', 'soft', 'spark', 'square', 'star', 'ring', 'leaf'];

  /** A pool of particles. o: { seed: 1, max: 3000 (when it is full, new ones take the place of live ones) } */
  function particles(o = {}) {
    const r = L.rng(o.seed === undefined ? 1 : o.seed);
    const max = o.max || 3000;
    const F = () => new Float32Array(max);
    const P = { x: F(), y: F(), vx: F(), vy: F(), age: F(), life: F(), s0: F(), s1: F(), rot: F(), spin: F(), alpha: F(), g: F(), drag: F(), wob: F(), phase: F() };
    const colour = new Array(max);
    const shape = new Uint8Array(max);
    const add = new Uint8Array(max);
    let count = 0;
    let next = 0;
    const spouts = new Set();

    const span = (v) => (Array.isArray(v) ? r.range(v[0], v[1]) : v || 0);
    const settings = (name, changes) => {
      const base = typeof name === 'string' ? PRESETS[name] : name;
      if (!base) throw new Error(`No particle preset called ${name}. There are: ${Object.keys(PRESETS).join(', ')}`);
      const s = { ...base, ...(changes || {}) };
      if (changes && changes.colour) s.colours = [changes.colour];
      return s;
    };

    function emit(s, x, y) {
      const i = count < max ? count++ : next;
      next = (next + 1) % max;
      const a = (s.angle || 0) + (r() - 0.5) * (s.spread === undefined ? TAU : s.spread);
      const v = span(s.speed);
      P.x[i] = x;
      P.y[i] = y;
      P.vx[i] = Math.cos(a) * v;
      P.vy[i] = Math.sin(a) * v;
      P.age[i] = 0;
      P.life[i] = Math.max(0.01, span(s.life));
      P.s0[i] = span(s.size);
      P.s1[i] = P.s0[i] * (s.grow === undefined ? 1 : s.grow);
      P.rot[i] = r() * TAU;
      P.spin[i] = span(s.spin);
      P.alpha[i] = s.alpha === undefined ? 1 : s.alpha;
      P.g[i] = s.gravity || 0;
      P.drag[i] = s.drag || 0;
      P.wob[i] = s.wobble || 0;
      P.phase[i] = r() * TAU;
      colour[i] = s.colours[Math.floor(r() * s.colours.length)];
      shape[i] = Math.max(0, SHAPES.indexOf(s.shape || 'dot'));
      add[i] = s.blend === 'lighter' ? 1 : 0;
    }

    /** Throw a preset's particles from x, y. changes: any preset field, plus colour (one colour) and area: [w, h] to start them anywhere in a box round x, y. */
    function burst(name, x, y, changes) {
      const s = settings(name, changes);
      const n = Math.round(s.count || 1);
      for (let k = 0; k < n; k++) {
        const [w, h] = s.area || [0, 0];
        emit(s, x + (r() - 0.5) * w, y + (r() - 0.5) * h);
      }
    }

    /** Keep making particles: rate a second, anywhere along x to x + w (and y to y + h). Returns { move(x, y), stop() }. */
    function spout(name, o2 = {}) {
      const s = settings(name, o2);
      const sp = { s, x: o2.x || 0, y: o2.y || 0, w: o2.w || 0, h: o2.h || 0, rate: o2.rate || 60, owed: 0 };
      sp.move = (x, y) => {
        sp.x = x;
        sp.y = y;
      };
      sp.stop = () => spouts.delete(sp);
      spouts.add(sp);
      return sp;
    }

    function step(dt) {
      for (const sp of spouts) {
        sp.owed += sp.rate * dt;
        while (sp.owed >= 1) {
          sp.owed -= 1;
          emit(sp.s, sp.x + r() * sp.w, sp.y + r() * sp.h);
        }
      }
      for (let i = 0; i < count; i++) {
        P.age[i] += dt;
        if (P.age[i] >= P.life[i]) {
          // move the last one into this slot, so the live ones stay packed at the front
          count--;
          if (i !== count) {
            for (const k in P) P[k][i] = P[k][count];
            colour[i] = colour[count];
            shape[i] = shape[count];
            add[i] = add[count];
            i--;
          }
          if (next > count) next = 0;
          continue;
        }
        const d = Math.exp(-P.drag[i] * dt);
        P.vx[i] *= d;
        P.vy[i] = P.vy[i] * d + P.g[i] * dt;
        P.x[i] += P.vx[i] * dt + (P.wob[i] ? Math.cos(P.phase[i] + P.age[i] * 3) * P.wob[i] * dt : 0);
        P.y[i] += P.vy[i] * dt;
        P.rot[i] += P.spin[i] * dt;
      }
    }

    const soft = new Map();
    function softSprite(c) {
      if (!soft.has(c)) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 64;
        const g = cv.getContext('2d');
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, L.colour.alpha(c, 1));
        grad.addColorStop(0.45, L.colour.alpha(c, 0.55));
        grad.addColorStop(1, L.colour.alpha(c, 0));
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        soft.set(c, cv);
      }
      return soft.get(c);
    }

    function draw(ctx) {
      ctx.save();
      let mode = -1;
      for (let i = 0; i < count; i++) {
        if (add[i] !== mode) {
          mode = add[i];
          ctx.globalCompositeOperation = mode ? 'lighter' : 'source-over';
        }
        const t = P.age[i] / P.life[i];
        const size = P.s0[i] + (P.s1[i] - P.s0[i]) * t;
        const kind = SHAPES[shape[i]];
        ctx.globalAlpha = P.alpha[i] * (1 - t) * Math.min(1, P.age[i] / 0.08 + (kind === 'soft' ? 0 : 1));
        const [x, y, c] = [P.x[i], P.y[i], colour[i]];
        if (kind === 'soft') {
          ctx.drawImage(softSprite(c), x - size, y - size, size * 2, size * 2);
          continue;
        }
        ctx.fillStyle = ctx.strokeStyle = c;
        if (kind === 'dot') {
          ctx.beginPath();
          ctx.arc(x, y, size / 2, 0, TAU);
          ctx.fill();
        } else if (kind === 'spark') {
          ctx.lineWidth = size;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - P.vx[i] * 0.03, y - P.vy[i] * 0.03);
          ctx.stroke();
        } else if (kind === 'ring') {
          ctx.lineWidth = Math.max(1, size / 5);
          ctx.beginPath();
          ctx.arc(x, y, size / 2, 0, TAU);
          ctx.stroke();
        } else {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(P.rot[i]);
          if (kind === 'square') {
            // a square of paper turning over: it narrows and widens as it spins
            ctx.scale(1, Math.abs(Math.cos(P.rot[i] * 1.7)) * 0.8 + 0.2);
            ctx.fillRect(-size / 2, -size / 2, size, size);
          } else if (kind === 'star') {
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
              const a = (k / 10) * TAU - Math.PI / 2;
              const rr = k % 2 ? size / 4.5 : size / 2;
              ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
            }
            ctx.closePath();
            ctx.fill();
          } else if (kind === 'leaf') {
            ctx.beginPath();
            ctx.ellipse(0, 0, size, size * 0.45, 0, 0, TAU);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }

    return {
      burst,
      spout,
      step,
      draw,
      clear() {
        count = 0;
        next = 0;
        spouts.clear();
      },
      get count() {
        return count;
      },
      /** Where the live particles are, for a test or a picture of your own: [{ x, y, colour, t (0 to 1 of its life), size }] */
      list() {
        const out = [];
        for (let i = 0; i < count; i++) out.push({ x: P.x[i], y: P.y[i], colour: colour[i], t: P.age[i] / P.life[i], size: P.s0[i] + (P.s1[i] - P.s0[i]) * (P.age[i] / P.life[i]) });
        return out;
      },
    };
  }

  particles.PRESETS = PRESETS;
  particles.SHAPES = SHAPES;
  L.particles = particles;
})();
