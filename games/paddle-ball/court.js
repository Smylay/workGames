// Paddle Ball, Centre Court look: a 1970s tennis poster that plays. Flat inks a hair out of register
// on cream paper, seen from straight above, with a striped ribbon behind the ball. All of it is
// drawn here, with no picture files. It reads the game through G and changes nothing in it.
WorkGames.paddleBall = WorkGames.paddleBall || {};
(function (P) {
  'use strict';
  const INK = {
    paper: '#f4e6c8', brown: '#3b1d17', teal: '#1b6a66', tealDark: '#124c4c', tealLight: '#2b7d76',
    rust: '#a8321f', orange: '#e2602a', mustard: '#f0ae33', wall: '#26140f', ball: '#e9f23f',
  };
  const BANDS = [INK.rust, INK.orange, INK.mustard];
  const TEAMS = [
    { shirt: INK.orange, trim: INK.paper, hair: '#2a1410', band: INK.mustard, skin: '#8a4b2c' },
    { shirt: INK.mustard, trim: INK.brown, hair: '#7c3a17', band: INK.rust, skin: '#d99a67' },
  ];
  const FONT = '"Court Poster", Georgia, serif';
  const TAU = Math.PI * 2;

  P.loadCourt = () => document.fonts.load(`40px ${FONT}`).catch(() => {});

  P.court = function court(G) {
    const { view, W, H, WALL, PADDLE_W, PADDLE_H, PADDLE_X, BALL } = G;
    const g = view.ctx;
    const M = 46; // paper round the court
    const calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    let time = 0;
    let layers = null; // the printed sheet and the paper grain, at screen size
    let ribbon = []; // where the ball has been
    let bursts = []; // { x, y, age, side }
    let puffs = []; // bounces off the long sides
    let wipe = null; // the winner's colours spreading over the court: { x, y, team, age }
    let pop = [0, 0]; // a new figure on the scoreboard jumps
    let swing = [0, 0];
    let legs = [0, 0];
    let lean = [0, 0];
    let last = [G.paddles[0], G.paddles[1]];

    const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) });
    /** The same scatter every time, so the sheet doesn't change when the window does. */
    function random(seed) {
      let s = seed;
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
    }

    // ---------------------------------------------------------------- the printed sheet
    /** Three stripes along a path; `trace(c, offset)` draws the path moved sideways by offset. */
    function stripes(c, width, trace, colours = BANDS) {
      c.lineCap = 'butt';
      c.lineWidth = width + 0.8;
      colours.forEach((colour, i) => {
        c.strokeStyle = colour;
        c.beginPath();
        trace(c, (i - (colours.length - 1) / 2) * width);
        c.stroke();
      });
    }

    function printSheet(c) {
      const rand = random(11);
      // Paper, then the court in teal.
      c.fillStyle = INK.paper;
      c.fillRect(-M, -M, W + 2 * M, H + 2 * M);
      c.fillStyle = INK.teal;
      c.fillRect(0, 0, W, H);
      c.save();
      c.beginPath();
      c.rect(0, 0, W, H);
      c.clip();

      // The sun behind the net, in rings, and the stripes that roll out of it to both corners.
      c.save();
      c.translate(2, -1.5); // a hair out of register
      const cx = W / 2;
      const cy = H / 2;
      const roll = (cc, o) => {
        cc.moveTo(-40, H - 66 + o);
        cc.lineTo(cx - 150, H - 66 + o);
        cc.arc(cx - 150, cy, H / 2 - 66 + o, Math.PI / 2, 0, true);
      };
      c.globalAlpha = 0.9;
      c.save();
      c.beginPath();
      c.rect(-50, -10, cx + 50, H + 20);
      c.clip();
      stripes(c, 17, roll, ['#1f746e', '#237b74', '#28837b']);
      c.restore();
      c.save();
      c.translate(W, H);
      c.rotate(Math.PI);
      c.beginPath();
      c.rect(-50, -10, cx + 50, H + 20);
      c.clip();
      stripes(c, 17, roll, ['#1f746e', '#237b74', '#28837b']);
      c.restore();
      c.globalAlpha = 1;
      for (const [r, colour] of [[126, '#28837b'], [108, INK.rust], [88, INK.orange], [66, INK.mustard], [42, INK.paper]]) {
        c.fillStyle = colour;
        c.beginPath();
        c.arc(cx, cy, r, 0, TAU);
        c.fill();
      }
      c.restore();

      // Halftone shade into the corners.
      c.fillStyle = INK.tealDark;
      const gap = 7;
      for (let y = 0, row = 0; y <= H; y += gap * 0.866, row++) {
        for (let x = row % 2 ? gap / 2 : 0; x <= W; x += gap) {
          const d = Math.hypot((x - W / 2) / (W * 0.60), (y - H / 2) / (H * 0.62));
          const r = clamp((d - 0.72) * 6.2, 0, gap * 0.52);
          if (r > 0.35) {
            c.beginPath();
            c.arc(x, y, r, 0, TAU);
            c.fill();
          }
        }
      }

      // Court lines.
      c.strokeStyle = INK.paper;
      c.lineWidth = 3.5;
      c.globalAlpha = 0.92;
      const bx = PADDLE_X[0] + PADDLE_W + 6;
      c.strokeRect(bx, WALL + 34, W - bx * 2, H - (WALL + 34) * 2);
      c.beginPath();
      for (const x of [W * 0.27, W * 0.73]) {
        c.moveTo(x, WALL + 34);
        c.lineTo(x, H - WALL - 34);
      }
      c.moveTo(W * 0.27, H / 2);
      c.lineTo(W / 2 - 126, H / 2);
      c.moveTo(W / 2 + 126, H / 2);
      c.lineTo(W * 0.73, H / 2);
      c.stroke();
      c.globalAlpha = 1;
      c.restore();

      // The long sides the ball bounces off.
      for (const [y, order] of [[0, [INK.rust, INK.orange, INK.mustard]], [H - WALL, [INK.mustard, INK.orange, INK.rust]]]) {
        order.forEach((colour, i) => {
          c.fillStyle = colour;
          c.fillRect(-0.5, y + (WALL / 3) * i - 0.3, W + 1, WALL / 3 + 0.6);
        });
      }
      c.strokeStyle = INK.brown;
      c.lineWidth = 3;
      c.strokeRect(-1.5, -1.5, W + 3, H + 3);

      // Specks where the ink didn't take, folds where the sheet was once posted.
      for (let i = 0; i < 900; i++) {
        const x = rand() * W;
        const y = rand() * H;
        c.globalAlpha = 0.10 + rand() * 0.35;
        c.fillStyle = rand() < 0.75 ? INK.paper : INK.tealDark;
        c.beginPath();
        c.arc(x, y, 0.4 + rand() * rand() * 1.5, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
      const fold = (x0, y0, x1, y1) => {
        const across = x0 === x1;
        const grad = across ? c.createLinearGradient(x0 - 9, 0, x0 + 9, 0) : c.createLinearGradient(0, y0 - 9, 0, y0 + 9);
        grad.addColorStop(0, 'rgba(60,30,20,0)');
        grad.addColorStop(0.46, 'rgba(60,30,20,0.20)');
        grad.addColorStop(0.5, 'rgba(255,245,220,0.38)');
        grad.addColorStop(0.56, 'rgba(255,245,220,0.10)');
        grad.addColorStop(1, 'rgba(255,245,220,0)');
        c.fillStyle = grad;
        if (across) c.fillRect(x0 - 9, y0, 18, y1 - y0);
        else c.fillRect(x0, y0 - 9, x1 - x0, 18);
      };
      fold(W * 0.25, -M, W * 0.25, H + M);
      fold(W * 0.75, -M, W * 0.75, H + M);
      fold(-M, H * 0.5, W + M, H * 0.5);
      const age = c.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.66);
      age.addColorStop(0, 'rgba(110,60,20,0)');
      age.addColorStop(1, 'rgba(110,60,20,0.22)');
      c.fillStyle = age;
      c.fillRect(-M, -M, W + 2 * M, H + 2 * M);
    }

    function prepare() {
      const s = view.scale * view.ratio;
      const key = `${s.toFixed(3)}:${view.canvas.width}x${view.canvas.height}`;
      if (layers && layers.key === key) return;
      const now = performance.now();
      if (layers) {
        if (layers.next !== key) [layers.next, layers.since] = [key, now];
        if (now - layers.since < 140) return;
      }
      const sheet = canvasOf((W + 2 * M) * s, (H + 2 * M) * s);
      const c = sheet.getContext('2d');
      c.setTransform(s, 0, 0, s, M * s, M * s);
      printSheet(c);
      // Grain: specks that darken and lighten, laid over everything that moves as well.
      const grain = canvasOf(256, 256);
      const gc = grain.getContext('2d');
      const px = gc.createImageData(256, 256);
      const rand = random(5);
      for (let i = 0; i < px.data.length; i += 4) {
        const n = rand();
        const v = n < 0.5 ? 40 : 255;
        px.data[i] = v;
        px.data[i + 1] = v * 0.96;
        px.data[i + 2] = v * 0.86;
        px.data[i + 3] = Math.abs(n - 0.5) ** 2 * 112;
      }
      gc.putImageData(px, 0, 0);
      layers = { key, next: key, since: 0, sheet, grain: g.createPattern(grain, 'repeat') };
    }

    // ---------------------------------------------------------------- what moves
    /** Poster lettering: brown a little off behind the colour. */
    function letters(text, x, y, size, colour, { align = 'center', shade = INK.brown, off = 0.035 } = {}) {
      g.font = `${size}px ${FONT}`;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      if (shade) {
        g.fillStyle = shade;
        g.fillText(text, x + size * off, y + size * off);
      }
      g.fillStyle = colour;
      g.fillText(text, x, y);
    }

    function drawScore() {
      for (const side of [0, 1]) {
        const x = W / 2 + (side ? 1 : -1) * 196;
        const jump = pop[side] > 0 ? Math.sin(Math.min(1, pop[side] / 0.45) * Math.PI) : 0;
        g.save();
        g.translate(x, 150);
        g.scale(1 + jump * 0.45, 1 + jump * 0.45);
        g.rotate((side ? 1 : -1) * jump * 0.12);
        letters(String(G.score[side]), 0, 0, 104, INK.paper, { shade: INK.tealDark, off: 0.06 });
        g.restore();
      }
    }

    function drawMargins() {
      const cpu = G.prefs.mode === 'cpu';
      const names = cpu ? ['You', `Computer (${G.LEVELS[G.prefs.level].label})`] : ['Left', 'Right'];
      const y = H + 33;
      letters(names[0], 4, y, 25, INK.orange, { align: 'left', off: 0.06 });
      letters(names[1], W - 4, y, 25, INK.mustard, { align: 'right', off: 0.06 });
      const rally = G.rally;
      if (rally >= 3 && G.state !== 'menu') letters(`Rally ${rally}`, W / 2, y, 25 + Math.min(6, rally / 6), rally >= 15 ? INK.rust : INK.brown, { shade: null });
      else letters(`First to ${G.prefs.target}`, W / 2, y, 22, INK.brown, { shade: null });
      if (!cpu && G.state === 'serve' && G.score[0] + G.score[1] === 0) {
        letters('W / S', 120, H - 58, 24, INK.paper, { shade: INK.tealDark });
        letters('↑ / ↓', W - 120, H - 58, 24, INK.paper, { shade: INK.tealDark });
      }
    }

    function drawNet() {
      g.fillStyle = 'rgba(12, 48, 48, 0.42)';
      g.fillRect(W / 2 + 5, WALL + 8, 7, H - WALL * 2 - 8);
      g.fillStyle = INK.brown;
      g.fillRect(W / 2 - 3, WALL, 6, H - WALL * 2);
      g.fillStyle = INK.paper;
      for (let y = WALL + 4; y < H - WALL - 6; y += 13) g.fillRect(W / 2 - 1.8, y, 3.6, 8);
      for (const y of [WALL + 3, H - WALL - 3]) {
        g.fillStyle = INK.brown;
        g.beginPath();
        g.arc(W / 2, y, 8, 0, TAU);
        g.fill();
        g.fillStyle = INK.mustard;
        g.beginPath();
        g.arc(W / 2, y, 4.5, 0, TAU);
        g.fill();
      }
    }

    /** A player from above, facing right; the bat's face is at x = 0 with the player behind it. */
    function drawPlayer(side) {
      const team = TEAMS[side];
      const y = G.paddles[side];
      const face = side === 0 ? PADDLE_X[0] : PADDLE_X[1] + PADDLE_W;
      const out = side === 0 ? 1 : -1;
      const kick = swing[side] > 0 ? Math.sin((swing[side] / 0.2) * Math.PI) : 0;

      const figure = (shadow) => {
        const fill = (colour) => (g.fillStyle = shadow || colour);
        const line = (colour) => (g.strokeStyle = shadow || colour);
        const dot = (x, yy, rx, ry, colour, a = 0) => {
          fill(colour);
          g.beginPath();
          g.ellipse(x, yy, rx, ry, a, 0, TAU);
          g.fill();
        };
        const step = Math.sin(legs[side]) * 9;
        // Shoes, shorts, shirt.
        dot(-26 - 1, -9 + step, 7.5, 4.6, INK.paper, 0.1);
        dot(-26 - 1, 9 - step, 7.5, 4.6, INK.paper, -0.1);
        dot(-31, 0, 8.5, 15, INK.paper);
        g.save();
        g.translate(-27, 0);
        g.rotate(lean[side] * 0.30 * out);
        dot(-2, 0, 13, 26, team.shirt);
        if (!shadow) {
          g.save();
          g.beginPath();
          g.ellipse(-2, 0, 13, 26, 0, 0, TAU);
          g.clip();
          g.fillStyle = team.trim;
          g.fillRect(-16, -19, 30, 3.4);
          g.fillRect(-16, 15.6, 30, 3.4);
          g.restore();
        }
        // Both arms reach for the bat.
        g.lineCap = 'round';
        g.lineWidth = 6.5;
        line(team.skin);
        g.beginPath();
        g.moveTo(1, -20);
        g.quadraticCurveTo(18, -26, 27 + kick * 5, -11);
        g.moveTo(1, 20);
        g.quadraticCurveTo(18, 26, 27 + kick * 5, 11);
        g.stroke();
        // Head: hair from above, sweatband, the tip of a nose.
        dot(13, 0, 3.6, 3, team.skin);
        dot(3, 0, 11.5, 11.5, team.hair);
        g.lineWidth = 3.8;
        line(team.band);
        g.beginPath();
        g.arc(3, 0, 10, -1.2, 1.2);
        g.stroke();
        g.restore();
        // The bat, exactly the size of the paddle in the rules.
        const bat = (inset, colour) => {
          fill(colour);
          g.beginPath();
          g.roundRect(inset, -PADDLE_H / 2 + inset, PADDLE_W - inset * 2, PADDLE_H - inset * 2, 7 - inset);
          g.fill();
        };
        bat(0, INK.brown);
        if (!shadow) {
          bat(2.2, G.flash[side] > 0 ? '#ffffff' : INK.paper);
          g.fillStyle = team.shirt;
          g.fillRect(2.2, -13, PADDLE_W - 4.4, 26);
          g.fillStyle = INK.brown;
          for (let k = -9; k <= 9; k += 6) g.fillRect(2.2, k - 0.7, PADDLE_W - 4.4, 1.4);
          dot(PADDLE_W / 2 - 3, -9, 4.6, 4.2, team.skin);
          dot(PADDLE_W / 2 - 3, 9, 4.6, 4.2, team.skin);
        }
      };
      for (const shadow of ['rgba(12, 48, 48, 0.42)', null]) {
        g.save();
        g.translate(face + (shadow ? 9 : 0) + out * kick * -2, y + (shadow ? 11 : 0));
        g.scale(out, 1);
        figure(shadow);
        g.restore();
      }
    }

    /** How high the ball is, 0..1: it sails over the net and comes down on a bat. */
    function height() {
      if (G.state !== 'play' || calm) return 0;
      const x = G.ball.x + BALL / 2;
      const t = clamp((x - PADDLE_X[0] - PADDLE_W) / (PADDLE_X[1] - PADDLE_X[0] - PADDLE_W), 0, 1);
      return Math.sin(t * Math.PI);
    }

    function drawRibbon() {
      if (ribbon.length < 3) return;
      const heat = clamp((G.ball.speed - G.START_SPEED) / (G.MAX_SPEED - G.START_SPEED), 0, 1);
      const count = Math.min(ribbon.length, Math.round(12 + heat * 16));
      const pts = ribbon.slice(-count);
      const wide = 4.4 + heat * 1.8;
      BANDS.forEach((colour, band) => {
        const edge = (k) => {
          const a = pts[Math.max(0, k - 1)];
          const b = pts[Math.min(pts.length - 1, k + 1)];
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          return [-(b.y - a.y) / len, (b.x - a.x) / len];
        };
        g.fillStyle = colour;
        g.beginPath();
        for (let pass = 0; pass < 2; pass++) {
          for (let j = 0; j < pts.length; j++) {
            const k = pass ? pts.length - 1 - j : j;
            const [nx, ny] = edge(k);
            const w = wide * (k / (pts.length - 1)) ** 0.8;
            const o = (band - 1.5 + pass) * w;
            g.lineTo(pts[k].x + nx * o, pts[k].y + ny * o);
          }
        }
        g.closePath();
        g.fill();
      });
    }

    function drawBall() {
      if (G.state === 'over' || G.state === 'menu') return;
      const x = G.ball.x + BALL / 2;
      const y = G.ball.y + BALL / 2;
      const up = height();
      const r = (BALL / 2 + 1.5) * (1 + up * 0.28);
      if (G.state === 'serve' || (G.state === 'paused' && G.ball.vx === 0)) {
        // Rings close in on the ball until it goes; the arrow says to whom.
        const t = clamp(G.serveTimer / G.SERVE_DELAY, 0, 1);
        g.lineWidth = 4;
        BANDS.forEach((colour, i) => {
          const rr = 14 + t * (26 + i * 17);
          g.strokeStyle = i === 1 ? INK.brown : colour;
          g.globalAlpha = 0.9 * Math.min(1, t * 4);
          g.beginPath();
          g.arc(x, y, rr, 0, TAU);
          g.stroke();
        });
        g.globalAlpha = 1;
        const to = G.serveTo === 0 ? -1 : 1;
        const ax = x + to * (150 + (calm ? 0 : Math.sin(time * 9) * 6));
        g.fillStyle = INK.paper;
        for (const k of [0, 17]) {
          g.beginPath();
          g.moveTo(ax + to * k, y - 12);
          g.lineTo(ax + to * (k + 13), y);
          g.lineTo(ax + to * k, y + 12);
          g.fill();
        }
      }
      g.fillStyle = 'rgba(12, 48, 48, 0.45)';
      g.beginPath();
      g.ellipse(x + 5 + up * 13, y + 7 + up * 17, r * 0.95, r * 0.85, 0.5, 0, TAU);
      g.fill();
      g.save();
      g.translate(x, y);
      g.rotate(calm ? 0 : time * 9);
      g.fillStyle = INK.brown;
      g.beginPath();
      g.arc(0, 0, r + 2, 0, TAU);
      g.fill();
      g.fillStyle = INK.ball;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.strokeStyle = '#fffdf0';
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(-r * 1.15, 0, r * 0.95, -0.75, 0.75);
      g.moveTo(r * 1.15 + r * 0.95 * Math.cos(Math.PI - 0.75), r * 0.95 * Math.sin(Math.PI - 0.75));
      g.arc(r * 1.15, 0, r * 0.95, Math.PI - 0.75, Math.PI + 0.75);
      g.stroke();
      g.restore();
    }

    function drawEffects(dt) {
      for (const b of bursts) {
        b.age += dt;
        const t = b.age / 0.24;
        if (t >= 1) continue;
        const size = 14 + 34 * (1 - (1 - t) ** 3);
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.spin);
        for (const [k, colour] of [[1, INK.brown], [0.86, INK.paper], [0.5, INK.orange]]) {
          g.fillStyle = colour;
          g.beginPath();
          for (let i = 0; i < 20; i++) {
            const a = (i / 20) * TAU;
            const r = size * k * (i % 2 ? 0.45 + t * 0.4 : 1);
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          g.arc(0, 0, size * k * t * 0.8, 0, TAU, true); // it opens into a ring as it goes
          g.fill('evenodd');
        }
        g.restore();
      }
      bursts = bursts.filter((b) => b.age < 0.24);
      for (const p of puffs) {
        p.age += dt;
        const t = p.age / 0.3;
        if (t >= 1) continue;
        g.lineWidth = 4 * (1 - t);
        BANDS.forEach((colour, i) => {
          g.strokeStyle = colour;
          g.beginPath();
          g.arc(p.x, p.y, 6 + t * (14 + i * 11), p.top ? 0 : Math.PI, p.top ? Math.PI : TAU);
          g.stroke();
        });
      }
      puffs = puffs.filter((p) => p.age < 0.3);
    }

    /** After a point, the winner's stripes roll out from where the ball left. */
    function drawWipe(dt) {
      if (!wipe) return;
      wipe.age += dt;
      const t = wipe.age / 0.95;
      if (t >= 1) {
        wipe = null;
        return;
      }
      const reach = W * 1.15 * (1 - (1 - t) ** 2.4);
      const inner = W * 1.2 * Math.max(0, (t - 0.32) / 0.68) ** 1.5;
      g.save();
      g.beginPath();
      g.rect(0, WALL, W, H - WALL * 2);
      g.clip();
      const colours = wipe.team === 0 ? [INK.rust, INK.orange, INK.mustard, INK.paper] : [INK.brown, INK.mustard, INK.orange, INK.paper];
      const each = 46;
      for (let r = reach, i = 0; r > inner; r -= each, i++) {
        const lo = Math.max(inner, r - each);
        g.fillStyle = i < 4 ? colours[i] : wipe.team === 0 ? INK.orange : INK.mustard;
        g.beginPath();
        g.arc(wipe.x, wipe.y, r, 0, TAU);
        g.arc(wipe.x, wipe.y, i < 4 ? lo : inner, 0, TAU, true);
        g.fill('evenodd');
        if (i >= 4) break;
      }
      g.restore();
    }

    // ---------------------------------------------------------------- the frame
    function move(dt) {
      for (const side of [0, 1]) {
        const dy = G.paddles[side] - last[side];
        last[side] = G.paddles[side];
        const speed = dt > 0 ? dy / dt : 0;
        lean[side] += (clamp(speed / 500, -1, 1) - lean[side]) * Math.min(1, dt * 14);
        if (Math.abs(speed) > 30 && !calm) legs[side] += dt * 17;
        else legs[side] += -Math.sin(legs[side]) * Math.cos(legs[side]) * Math.min(1, dt * 12); // feet together
        swing[side] = Math.max(0, swing[side] - dt);
        pop[side] = Math.max(0, pop[side] - dt);
      }
      if (G.state === 'play') {
        ribbon.push({ x: G.ball.x + BALL / 2, y: G.ball.y + BALL / 2 });
        if (ribbon.length > 40) ribbon.shift();
      } else if (G.state !== 'paused') ribbon.splice(0, 3);
    }

    function draw(dt) {
      prepare();
      time += dt;
      move(dt);
      // The wall the poster hangs on, and the poster.
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = INK.wall;
      g.fillRect(0, 0, view.canvas.width, view.canvas.height);
      const s = view.ratio * view.scale;
      const jolt = calm ? 0 : G.shake * 12 * s;
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX + (Math.random() - 0.5) * jolt, view.ratio * view.offsetY + (Math.random() - 0.5) * jolt);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(-M + 7, -M + 9, W + 2 * M, H + 2 * M);
      g.drawImage(layers.sheet, -M, -M, W + 2 * M, H + 2 * M);

      drawMargins();
      drawWipe(dt);
      drawScore();
      drawNet();
      g.save();
      g.beginPath();
      g.rect(-M, 0, W + 2 * M, H);
      g.clip();
      drawPlayer(0);
      drawPlayer(1);
      drawRibbon();
      drawEffects(dt);
      drawBall();
      g.restore();

      // Grain over the lot, redrawn ten times a second like a hand-printed film.
      const beat = calm ? 0 : Math.floor(time * 10);
      const ox = (beat * 97) % 256;
      const oy = (beat * 61) % 256;
      g.setTransform(1, 0, 0, 1, -ox, -oy);
      g.fillStyle = layers.grain;
      g.fillRect(ox + view.ratio * (view.offsetX - M * view.scale), oy + view.ratio * (view.offsetY - M * view.scale), (W + 2 * M) * s, (H + 2 * M) * s);
    }

    function on(name, data) {
      const x = G.ball.x + BALL / 2;
      const y = G.ball.y + BALL / 2;
      if (name === 'hit') {
        swing[data.side] = 0.2;
        bursts.push({ x, y, age: 0, spin: Math.random() * TAU });
      } else if (name === 'wall') puffs.push({ x, y: data.top ? WALL : H - WALL, top: data.top, age: 0 });
      else if (name === 'point') {
        pop[data.winner] = 0.45;
        wipe = calm ? null : { x: clamp(x, 0, W), y, team: data.winner, age: 0 };
        ribbon = [];
      } else if (name === 'start') {
        ribbon = [];
        wipe = null;
      }
    }

    return { margin: M, draw, on };
  };
})(WorkGames.paddleBall);
