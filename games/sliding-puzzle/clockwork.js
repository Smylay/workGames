// Sliding Puzzle, Clockwork look: which part of the dial each plate carries, and the train of gears
// underneath, which ticks along by itself and turns a little further with every move. The plates are
// styled by clockwork.css. It uses the page through G and changes nothing in the game.
WorkGames.slidingPuzzle = WorkGames.slidingPuzzle || {};
(function (S) {
  'use strict';
  const TAU = Math.PI * 2;
  const at = (name) => `games/sliding-puzzle/${name}.webp`;
  const TOOTH = 0.0068; // half a module, in board widths: a wheel with t teeth is t of these from its middle to its pitch circle
  let ready = null;
  let pictures = null; // teeth → the picture of that wheel, which reaches t / 2 + 1.4 modules from its middle

  /** The dial, the gears and the lettering, before the case is first shown. */
  S.loadClockwork = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ plate: at('plate'), 32: at('gear-32'), 20: at('gear-20'), 12: at('gear-12'), bench: at('bench') }).then((all) => (pictures = all)),
      document.fonts.load('20px "Clockwork"').catch(() => {}),
    ]);
    return ready;
  };

  /** Fill the case with wheels, each one meshed with an earlier one that drives it. */
  function train() {
    let dice = 9; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    const out = [{ x: 0.42, y: 0.44, teeth: 32, turn: 1, from: 0 }];
    for (let i = 0; i < 2600; i++) {
      const d = out[Math.floor(random() * out.length)];
      const teeth = [32, 20, 12][Math.min(2, Math.floor(random() * 3 + i / 1300))];
      const angle = random() * TAU;
      const reach = (d.teeth + teeth) * TOOTH;
      const x = d.x + Math.cos(angle) * reach;
      const y = d.y + Math.sin(angle) * reach;
      if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) continue;
      if (out.some((w) => w !== d && Math.hypot(w.x - x, w.y - y) < (w.teeth + teeth + 5) * TOOTH)) continue;
      // Where a tooth of the driver points along the line between them, the other wheel has a gap.
      const pitch = TAU / teeth;
      const lead = ((angle - d.from) / (TAU / d.teeth)) * pitch;
      out.push({ x, y, teeth, turn: (-d.turn * d.teeth) / teeth, from: (angle + Math.PI + pitch / 2 + lead) % TAU });
    }
    return out;
  }

  S.clockwork = function clockwork(G) {
    const { h } = WorkGames;
    const { board } = G;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wheels = train();
    const canvas = h('canvas', { class: 'sp-works', 'aria-hidden': 'true' });
    const c = canvas.getContext('2d');
    const last = h('div', { class: 'sp-last', 'aria-hidden': 'true' });
    let angle = 0; // of the first wheel
    let goal = 0; // where it is on its way to
    let clock = 0;
    let frame = 0;
    let before = 0;
    let open = []; // places on the board that no plate covers: { i, until }

    /** Draw the wheels, but only where they can be seen. */
    function draw(now) {
      const { n } = G;
      const size = board.clientWidth;
      const k = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(size * k);
      if (!w) return;
      if (canvas.width !== w) canvas.width = canvas.height = w;
      const gap = 3;
      const cell = (size - gap * (n + 1)) / n;
      open = open.filter((o) => o.until > now);
      c.setTransform(k, 0, 0, k, 0, 0);
      c.fillStyle = '#120a05';
      c.fillRect(0, 0, size, size);
      for (const i of new Set([G.tiles.indexOf(0), ...open.map((o) => o.i)])) {
        const x = gap + (i % n) * (cell + gap);
        const y = gap + Math.floor(i / n) * (cell + gap);
        c.save();
        c.beginPath();
        c.rect(x - gap, y - gap, cell + gap * 2, cell + gap * 2);
        c.clip();
        const floor = c.createRadialGradient(x + cell / 2, y + cell / 2, 0, x + cell / 2, y + cell / 2, cell * 0.8);
        floor.addColorStop(0, '#5a3317');
        floor.addColorStop(1, '#170b04');
        c.fillStyle = floor;
        c.fillRect(x - gap, y - gap, cell + gap * 2, cell + gap * 2);
        for (const o of wheels) {
          const r = (o.teeth + 2.8) * TOOTH * size;
          const px = o.x * size;
          const py = o.y * size;
          if (px + r < x - gap || px - r > x + cell + gap || py + r < y - gap || py - r > y + cell + gap) continue;
          c.save();
          c.translate(px, py);
          c.rotate(o.from + angle * o.turn);
          c.drawImage(pictures[o.teeth], -r, -r, r * 2, r * 2);
          c.restore();
        }
        // The plates stand above the works and throw their shade on them.
        for (const [x0, y0, x1, y1] of [[x, y - gap, x, y + cell * 0.2], [x - gap, y, x + cell * 0.14, y]]) {
          const shade = c.createLinearGradient(x0, y0, x1, y1);
          shade.addColorStop(0, 'rgba(8, 3, 0, 0.85)');
          shade.addColorStop(1, 'rgba(8, 3, 0, 0)');
          c.fillStyle = shade;
          c.fillRect(x - gap, y - gap, cell + gap * 2, cell + gap * 2);
        }
        c.restore();
      }
    }

    function step(now) {
      frame = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      clock += dt;
      if (clock > 0.5) {
        clock = 0;
        goal += 0.06; // tick
      }
      if (Math.abs(goal - angle) < 0.0004 && !open.length) return;
      angle += (goal - angle) * Math.min(1, dt * 11);
      draw(now);
    }

    function dress() {
      const { n, els } = G;
      const part = (el, i) => {
        el.style.setProperty('--px', (i % n) / (n - 1));
        el.style.setProperty('--py', Math.floor(i / n) / (n - 1));
      };
      els.forEach((el, value) => {
        part(el, value - 1);
        // Every plate's screws stopped somewhere else.
        el.style.setProperty('--slot-a', `${(value * 47) % 180}deg`);
        el.style.setProperty('--slot-b', `${(value * 83 + 20) % 180}deg`);
      });
      part(last, n * n - 1);
      board.prepend(canvas);
      board.append(last);
      draw(performance.now());
    }

    const resized = new ResizeObserver(() => draw(performance.now()));
    resized.observe(board);
    if (G.els.size) dress();
    if (!calm) {
      before = performance.now();
      frame = requestAnimationFrame(step);
    }

    return {
      on(name) {
        if (name === 'new') dress();
        else if (name === 'slide') {
          // While plates are moving, look under every place on the row and column of the gap.
          const { n } = G;
          const gap = G.tiles.indexOf(0);
          const until = performance.now() + 260;
          open = [];
          for (let i = 0; i < n * n; i++) if (i % n === gap % n || Math.floor(i / n) === Math.floor(gap / n)) open.push({ i, until });
          goal += 0.3;
          draw(performance.now());
        } else if (name === 'solved') goal += 9;
      },
      remove() {
        cancelAnimationFrame(frame);
        resized.disconnect();
        canvas.remove();
        last.remove();
        for (const el of G.els.values()) for (const name of ['--px', '--py', '--slot-a', '--slot-b']) el.style.removeProperty(name);
      },
    };
  };
})(WorkGames.slidingPuzzle);
