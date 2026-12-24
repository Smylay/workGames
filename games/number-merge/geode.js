// Number Merge, Geode look: the shards that fly when two crystals become one, glints on the rare ones,
// and the name of each new mineral. The crystals themselves are pictures placed by geode.css. It uses
// the page through G and changes nothing in the game.
WorkGames.numberMerge = WorkGames.numberMerge || {};
(function (N) {
  'use strict';
  const MINERALS = {
    2: ['Quartz', '#cfd9e8'], 4: ['Rose quartz', '#ff9ab6'], 8: ['Citrine', '#ffb938'], 16: ['Fluorite', '#5ce69a'], 32: ['Aquamarine', '#4fdcf2'],
    64: ['Amethyst', '#b06cff'], 128: ['Emerald', '#25de80'], 256: ['Ruby', '#ff3d50'], 512: ['Sapphire', '#4a78ff'], 1024: ['Bismuth', '#ff86e0'],
    2048: ['Diamond', '#fff0b8'], 4096: ['Fire obsidian', '#ff7a2a'], big: ['Aurora quartz', '#d9f8ff'],
  };
  const TAU = Math.PI * 2;
  let ready = null;

  /** The pictures and the lettering, before the board is first shown. */
  N.loadGeode = () => {
    const at = (name) => `games/number-merge/${name}.webp`;
    ready = ready || Promise.all([WorkGames.kit.images({ crystals: at('crystals'), board4: at('board-4'), cave: at('cave') }), document.fonts.load('20px "Geode"').catch(() => {})]);
    return ready;
  };

  N.geode = function geode(G) {
    const { board, status } = G;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canvas = document.createElement('canvas');
    canvas.className = 'nm-fx';
    canvas.setAttribute('aria-hidden', 'true');
    board.append(canvas);
    const c = canvas.getContext('2d');
    let bits = []; // shards and glints in the air
    let frame = 0;
    let last = 0;
    let top = 0; // the best mineral found so far
    let hush = 0;
    let dice = 11; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    const kind = (value) => MINERALS[value] || MINERALS.big;
    const best = () => Math.max(0, ...[...G.tiles.values()].map((t) => t.value));

    /** The middle of a tile on the canvas, and how big it is. */
    function spot(tile) {
      const size = board.clientWidth;
      const gap = size * 0.02308;
      const cell = (size - gap * (G.n + 1)) / G.n;
      const from = size * 0.15 + gap;
      return { x: from + tile.c * (cell + gap) + cell / 2, y: from + tile.r * (cell + gap) + cell / 2, cell };
    }

    function burst(tile) {
      const { x, y, cell } = spot(tile);
      const [, colour] = kind(tile.value);
      const many = Math.min(26, 7 + Math.log2(tile.value) * 1.8);
      bits.push({ ring: true, x, y, r: cell * 0.55, colour, age: 0, life: 0.38 });
      for (let i = 0; i < many; i++) {
        const a = random() * TAU;
        const v = cell * (1.2 + random() * 2.6);
        bits.push({ x, y: y + cell * 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v - cell * 1.6, a: random() * TAU, spin: (random() - 0.5) * 18, r: cell * (0.035 + random() * 0.06), colour, age: 0, life: 0.5 + random() * 0.35, fall: cell * 11 });
      }
      wake();
    }

    function glint() {
      const rare = [...G.tiles.values()].filter((t) => t.value >= 64);
      if (!rare.length || document.hidden) return;
      const tile = rare[Math.floor(random() * rare.length)];
      const { x, y, cell } = spot(tile);
      bits.push({ star: true, x: x + (random() - 0.5) * cell * 0.5, y: y + (random() - 0.7) * cell * 0.5, r: cell * (0.10 + random() * 0.10), age: 0, life: 0.6 });
      wake();
    }

    function wake() {
      if (frame || calm) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }

    function draw(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * k);
      if (canvas.width !== w) canvas.width = canvas.height = w;
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, w, w);
      for (const b of bits) {
        b.age += dt;
        const t = b.age / b.life;
        if (t >= 1) continue;
        if (b.ring) {
          c.globalAlpha = (1 - t) * 0.9;
          c.strokeStyle = b.colour;
          c.lineWidth = b.r * 0.22 * (1 - t);
          c.beginPath();
          for (let i = 0; i <= 6; i++) c.lineTo(b.x + Math.cos((i / 6) * TAU) * b.r * (0.5 + t * 1.1), b.y + Math.sin((i / 6) * TAU) * b.r * (0.5 + t * 1.1));
          c.stroke();
        } else if (b.star) {
          const s = b.r * Math.sin(t * Math.PI);
          c.globalAlpha = 1;
          c.fillStyle = '#fff';
          c.beginPath();
          for (let i = 0; i < 8; i++) c.lineTo(b.x + Math.cos((i / 8) * TAU + t) * s * (i % 2 ? 0.16 : 1), b.y + Math.sin((i / 8) * TAU + t) * s * (i % 2 ? 0.16 : 1));
          c.fill();
        } else {
          b.vy += b.fall * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.a += b.spin * dt;
          c.save();
          c.translate(b.x, b.y);
          c.rotate(b.a);
          c.globalAlpha = Math.min(1, (1 - t) * 2.4);
          c.fillStyle = b.colour;
          c.beginPath();
          c.moveTo(0, -b.r * 1.7);
          c.lineTo(b.r * 0.6, -b.r * 0.4);
          c.lineTo(b.r * 0.5, b.r);
          c.lineTo(-b.r * 0.5, b.r);
          c.lineTo(-b.r * 0.6, -b.r * 0.4);
          c.fill();
          c.fillStyle = 'rgba(255, 255, 255, 0.65)';
          c.beginPath();
          c.moveTo(0, -b.r * 1.7);
          c.lineTo(b.r * 0.6, -b.r * 0.4);
          c.lineTo(0, b.r * 0.6);
          c.fill();
          c.restore();
        }
      }
      c.globalAlpha = 1;
      bits = bits.filter((b) => b.age < b.life);
      frame = bits.length ? requestAnimationFrame(draw) : 0;
      if (!frame) c.clearRect(0, 0, w, w);
    }

    const twinkle = calm ? 0 : setInterval(glint, 700);
    top = best();

    return {
      on(name, tile) {
        if (name === 'load') top = best();
        else if (name === 'merge') {
          burst(tile);
          if (tile.value > top) {
            top = tile.value;
            status.textContent = `New crystal: ${kind(tile.value)[0]}`;
            clearTimeout(hush);
            hush = setTimeout(() => (status.textContent = ''), 2600);
          }
        }
      },
      remove() {
        clearInterval(twinkle);
        clearTimeout(hush);
        cancelAnimationFrame(frame);
        canvas.remove();
      },
    };
  };
})(WorkGames.numberMerge);
