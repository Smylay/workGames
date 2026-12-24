// Mine Field, Sounding look: the sweep that turns over the chart, the rings that run out from each
// sounding, and the blast. The squares themselves are styled by sonar.css. It uses the page through G and
// changes nothing in the game.
WorkGames.mineField = WorkGames.mineField || {};
(function (M) {
  'use strict';
  const TAU = Math.PI * 2;
  const at = (name) => `games/mine-field/${name}.webp`;
  const SWEEP_S = 7; // one turn of the beam
  let ready = null;

  /** The pictures and the lettering, before the chart is first shown. */
  M.loadSonar = () => {
    ready = ready || Promise.all([WorkGames.kit.images({ mine: at('mine'), buoy: at('buoy'), deep: at('deep') }), document.fonts.load('700 20px "Sounding"').catch(() => {})]);
    return ready;
  };

  M.sonar = function sonar(G) {
    const { board } = G;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canvas = document.createElement('canvas');
    canvas.className = 'mf-fx';
    canvas.setAttribute('aria-hidden', 'true');
    const c = canvas.getContext('2d');
    let rings = []; // { x, y, age, life, reach, colour, width }
    let bits = []; // bubbles and splinters of the blast
    let dice = 5; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    let frame = 0;
    let last = 0;
    let angle = 0;
    let stopped = false; // no beam once a mine has gone off
    let w = 1;
    let h = 1;

    function middle(i) {
      const el = G.cells[i].el;
      return { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2, cell: el.offsetWidth };
    }

    function ring(i, reach, colour, width, life) {
      const { x, y, cell } = middle(i);
      rings.push({ x, y, reach: reach * cell, colour, width, age: 0, life });
    }

    function fit() {
      const k = Math.min(2, window.devicePixelRatio || 1);
      w = board.clientWidth;
      h = board.clientHeight;
      const pw = Math.round(w * k);
      const ph = Math.round(h * k);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, w, h);
    }

    function draw(now) {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      fit();
      // The beam, with its tail fading out behind it. It keeps to the water inside the scale marks.
      if (!stopped) {
        angle = (angle + (dt * TAU) / SWEEP_S) % TAU;
        const r = Math.hypot(w, h) / 2;
        c.save();
        c.beginPath();
        c.rect(14, 14, w - 28, h - 28);
        c.clip();
        c.translate(w / 2, h / 2);
        c.rotate(angle);
        const tail = c.createConicGradient(-0.9, 0, 0);
        tail.addColorStop(0, 'rgba(67, 240, 196, 0)');
        tail.addColorStop(0.9 / TAU, 'rgba(120, 255, 220, 0.24)');
        tail.addColorStop(0.9 / TAU + 0.0001, 'rgba(67, 240, 196, 0)');
        c.fillStyle = tail;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, r, -0.9, 0);
        c.fill();
        c.strokeStyle = 'rgba(190, 255, 238, 0.55)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(r, 0);
        c.stroke();
        c.restore();
      }
      for (const o of rings) {
        o.age += dt;
        const t = Math.min(1, o.age / o.life);
        c.globalAlpha = (1 - t) ** 1.4;
        c.strokeStyle = o.colour;
        c.lineWidth = o.width * (1 - t * 0.6);
        c.beginPath();
        c.arc(o.x, o.y, o.reach * (1 - (1 - t) ** 2.2), 0, TAU);
        c.stroke();
      }
      for (const b of bits) {
        b.age += dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= 0.96;
        b.vy = b.vy * 0.96 + (b.fire ? 0 : -60 * dt);
        const t = Math.min(1, b.age / b.life);
        c.globalAlpha = 1 - t;
        c.beginPath();
        c.arc(b.x, b.y, b.r * (b.fire ? 1 + t * 1.6 : 1), 0, TAU);
        if (b.fire) {
          c.fillStyle = t < 0.25 ? '#fff3c4' : t < 0.55 ? '#ffab3d' : '#d8380f';
          c.fill();
        } else {
          c.strokeStyle = '#c9fff4';
          c.lineWidth = 1.2;
          c.stroke();
        }
      }
      c.globalAlpha = 1;
      rings = rings.filter((o) => o.age < o.life);
      bits = bits.filter((b) => b.age < b.life);
    }

    function boom(i) {
      stopped = true;
      ring(i, 9, '#ffe2a0', 7, 0.8);
      ring(i, 14, '#ff6a2a', 4, 1.1);
      const { x, y, cell } = middle(i);
      for (let n = 0; n < 60; n++) {
        const a = random() * TAU;
        const v = cell * (1 + random() * 7);
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: cell * (n % 2 ? 0.10 + random() * 0.18 : 0.04 + random() * 0.10), fire: n % 2 === 1, age: 0, life: n % 2 ? 0.4 + random() * 0.5 : 0.8 + random() * 1.2 });
      }
      board.classList.remove('is-shaken');
      void board.offsetWidth;
      board.classList.add('is-shaken');
    }

    if (!calm) {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }

    return {
      flag: `<img class="mf-buoy" src="${at('buoy')}" alt="" draggable="false">`,
      mine: `<img src="${at('mine')}" alt="" draggable="false">`,
      on(name, data) {
        if (name === 'build') {
          board.append(canvas);
          board.classList.remove('is-shaken');
          stopped = board.classList.contains('is-lost');
        } else if (calm) return;
        else if (name === 'dig') {
          const from = middle(data.from);
          ring(data.from, data.found.length > 1 ? 1.5 + Math.sqrt(data.found.length) : 0.9, '#8dffe0', 2.5, data.found.length > 1 ? 0.9 : 0.45);
          // Squares light up as the ring reaches them.
          for (const i of data.found) {
            const { el } = G.cells[i];
            const to = middle(i);
            el.style.setProperty('--late', `${Math.round(Math.hypot(to.x - from.x, to.y - from.y) / from.cell * 45)}ms`);
            el.classList.add('is-ping');
          }
        } else if (name === 'boom') boom(data.from);
        else if (name === 'won') {
          const mid = Math.floor(G.rows / 2) * G.cols + Math.floor(G.cols / 2);
          for (let n = 0; n < 3; n++) setTimeout(() => G.cells[mid] && ring(mid, 6 + G.cols / 2 + n * 2, '#8dffe0', 4, 1.2), n * 180);
        }
      },
      remove() {
        cancelAnimationFrame(frame);
        canvas.remove();
        board.classList.remove('is-shaken');
        for (const cell of G.cells) cell.el.classList.remove('is-ping');
      },
    };
  };
})(WorkGames.mineField);
