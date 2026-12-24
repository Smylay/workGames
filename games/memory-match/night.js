// Memory Match, Night Garden look: which picture each face is, and the fireflies: a few drift about the
// garden, and a found pair sends up a swarm. The cards themselves are styled by night.css. It uses the
// page through G and changes nothing in the game.
WorkGames.memoryMatch = WorkGames.memoryMatch || {};
(function (M) {
  'use strict';
  const TAU = Math.PI * 2;
  // What the game calls a face, and what this deck shows for it.
  const NAMES = {
    star: 'jasmine', heart: 'bleeding heart', moon: 'moon', bolt: 'dragonfly', gem: 'beetle', drop: 'toadstool',
    leaf: 'snail', sun: 'owl', note: 'moth', crown: 'dahlia', cloud: 'bat', flame: 'lantern',
  };
  let ready = null;

  /** The deck and the lettering, before the cards are first shown. */
  M.loadNight = () => {
    const at = (name) => `games/memory-match/${name}.webp`;
    ready = ready || Promise.all([WorkGames.kit.images({ deck: at('deck'), back: at('back'), garden: at('garden') }), document.fonts.load('20px "Night Garden"').catch(() => {})]);
    return ready;
  };

  M.night = function night(G) {
    const { h } = WorkGames;
    const screen = G.board.closest('.kit-screen');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canvas = h('canvas', { class: 'mm-fx', 'aria-hidden': 'true' });
    screen.append(canvas);
    const c = canvas.getContext('2d');
    let dice = 7; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    let frame = 0;
    let last = 0;
    let time = 0;
    let flies = Array.from({ length: 22 }, () => ({ x: random(), y: random(), a: random() * TAU, phase: random() * TAU, beat: 0.6 + random(), r: 1.4 + random() * 1.6, home: true }));

    // One glow, drawn once and stamped for every firefly.
    const glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const g = glow.getContext('2d');
    const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    soft.addColorStop(0, 'rgba(255, 252, 220, 1)');
    soft.addColorStop(0.12, 'rgba(255, 226, 120, 0.95)');
    soft.addColorStop(0.35, 'rgba(255, 176, 50, 0.28)');
    soft.addColorStop(1, 'rgba(255, 150, 30, 0)');
    g.fillStyle = soft;
    g.fillRect(0, 0, 64, 64);

    function draw(now) {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      const w = screen.clientWidth;
      const hi = screen.clientHeight;
      if (canvas.width !== w || canvas.height !== hi) {
        canvas.width = w;
        canvas.height = hi;
      }
      c.clearRect(0, 0, w, hi);
      for (const f of flies) {
        if (f.home) {
          // Wandering: a slow, wavering walk that wraps round the edges.
          f.a += Math.sin(time * 0.7 + f.phase) * dt * 1.6;
          f.x = (f.x + (Math.cos(f.a) * 26 * dt) / w + 1) % 1;
          f.y = (f.y + (Math.sin(f.a) * 18 * dt) / hi + 1) % 1;
          const lit = Math.max(0, Math.sin(time * f.beat + f.phase)) ** 2;
          stamp(f.x * w, f.y * hi, f.r * 7, 0.15 + lit * 0.7);
        } else {
          f.age += dt;
          f.vx += Math.sin(time * 5 + f.phase) * 90 * dt;
          f.vy -= 40 * dt;
          f.vx *= 1 - 1.6 * dt;
          f.vy *= 1 - 1.6 * dt;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          stamp(f.x, f.y, f.r * 7, Math.min(1, (1 - f.age / f.life) * 1.6) * (0.7 + 0.3 * Math.sin(time * 14 + f.phase)));
        }
      }
      c.globalAlpha = 1;
      flies = flies.filter((f) => f.home || f.age < f.life);
    }

    function stamp(x, y, r, alpha) {
      c.globalAlpha = Math.max(0, alpha);
      c.drawImage(glow, x - r, y - r, r * 2, r * 2);
    }

    /** A swarm from round the edge of a card. */
    function swarm(card) {
      const from = card.el.getBoundingClientRect();
      const base = screen.getBoundingClientRect();
      for (let i = 0; i < 22; i++) {
        const a = random() * TAU;
        const v = 40 + random() * 130;
        flies.push({
          x: from.left - base.left + from.width * (0.5 + 0.5 * Math.cos(a)), y: from.top - base.top + from.height * (0.5 + 0.5 * Math.sin(a)),
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, r: 1.6 + random() * 2, phase: random() * TAU, age: -0.3 * random(), life: 1 + random() * 1.1,
        });
      }
    }

    if (!calm) {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }

    return {
      face: () => h('span', { class: 'mm-glint', 'aria-hidden': 'true' }),
      name: (id) => NAMES[id],
      on(name, cards) {
        if (name === 'match' && !calm) setTimeout(() => cards.forEach(swarm), 300);
      },
      remove() {
        cancelAnimationFrame(frame);
        canvas.remove();
      },
    };
  };
})(WorkGames.memoryMatch);
