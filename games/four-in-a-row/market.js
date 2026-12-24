// Four in a Row, Night Market look: fireworks over the street when somebody wins. The rack and the
// lanterns are styled by market.css. It reads the game through G and changes nothing in it.
WorkGames.fourInARow = WorkGames.fourInARow || {};
(function (F) {
  'use strict';
  const TAU = Math.PI * 2;
  const at = (name) => `games/four-in-a-row/${name}.webp`;
  const FIRE = { 1: ['#ff5a3c', '#ff9d7a', '#ffd9c2'], 2: ['#ffc23d', '#ffe08a', '#fff4d0'] };
  let ready = null;

  /** The rack, the lanterns, the street and the lettering, before the board is first shown. */
  F.loadMarket = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ rack: at('rack'), red: at('lantern-1'), gold: at('lantern-2'), street: at('street') }),
      document.fonts.load('20px "Market"').catch(() => {}),
    ]);
    return ready;
  };

  F.market = function market(G) {
    const { h } = WorkGames;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sky = h('canvas', { class: 'nm-sky', 'aria-hidden': 'true' });
    const c = sky.getContext('2d');
    G.root.querySelector('.kit-screen').prepend(sky);
    let dice = 11; // its own, so the game's stay the same in both looks
    const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
    let sparks = [];
    let shells = [];
    let next = 0;
    let until = 0;
    let colours = FIRE[1];
    let frame = 0;
    let before = 0;

    function launch(w, hgt) {
      const x = w * (random() < 0.5 ? 0.06 + random() * 0.24 : 0.70 + random() * 0.24);
      shells.push({ x, y: hgt * 0.95, top: hgt * (0.12 + random() * 0.25), v: hgt * 0.85, colour: colours[Math.floor(random() * colours.length)] });
    }

    function burst(s, size) {
      const n = 46;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + random() * 0.1;
        const v = size * (i % 2 ? 0.52 : 0.92) * (0.9 + random() * 0.2);
        sparks.push({ x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.9 + random() * 0.7, colour: i % 5 ? s.colour : '#ffffff' });
      }
    }

    function tick(now) {
      const dt = Math.min(0.05, (now - before) / 1000 || 0);
      before = now;
      const w = sky.clientWidth;
      const hgt = sky.clientHeight;
      if (sky.width !== w || sky.height !== hgt) {
        sky.width = w;
        sky.height = hgt;
      }
      c.clearRect(0, 0, w, hgt);
      c.globalCompositeOperation = 'lighter';
      if (now < until && now > next) {
        launch(w, hgt);
        next = now + 320 + random() * 420;
      }
      shells = shells.filter((s) => {
        s.y -= s.v * dt;
        c.strokeStyle = s.colour;
        c.globalAlpha = 0.8;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(s.x, s.y);
        c.lineTo(s.x, s.y + hgt * 0.035);
        c.stroke();
        if (s.y > s.top) return true;
        burst(s, hgt * 0.42);
        return false;
      });
      c.lineWidth = Math.max(1.6, hgt / 360);
      sparks = sparks.filter((s) => {
        s.age += dt;
        if (s.age > s.life) return false;
        const drag = Math.exp(-2.6 * dt);
        s.vx *= drag;
        s.vy = s.vy * drag + hgt * 0.12 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        c.globalAlpha = Math.min(1, (1 - s.age / s.life) * 1.6);
        c.strokeStyle = s.colour;
        c.beginPath();
        c.moveTo(s.x, s.y);
        c.lineTo(s.x - s.vx * 0.11, s.y - s.vy * 0.11);
        c.stroke();
        return true;
      });
      c.globalAlpha = 1;
      frame = now < until || shells.length || sparks.length ? requestAnimationFrame(tick) : 0;
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      until = 0;
      sparks = [];
      shells = [];
      c.clearRect(0, 0, sky.width, sky.height);
    }

    return {
      on(name, data) {
        if (name === 'new') stop();
        else if (name === 'win' && !calm) {
          stop();
          colours = FIRE[data];
          before = performance.now();
          next = before + 250;
          until = before + 4200;
          frame = requestAnimationFrame(tick);
        }
      },
      remove() {
        stop();
        sky.remove();
      },
    };
  };
})(WorkGames.fourInARow);
