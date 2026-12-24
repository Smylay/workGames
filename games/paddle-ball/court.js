// Paddle Ball, Centre Court: a 1970s tennis poster that plays. Flat inks a hair out of register on
// cream paper, seen from straight above, with a striped ribbon behind the ball. How high the ball is
// shows in its shadow, which slides away from it and shrinks back under it as it comes down. All of it
// is drawn here, with no picture files. It reads the game through G and changes nothing in it.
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
    const { view, W, H } = G;
    const { NET, NET_H, REACH, COURT } = G.match;
    const MID = H / 2;
    const g = view.ctx;
    const M = 46; // paper round the court
    const calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    let time = 0;
    let layers = null; // the printed sheet and the paper grain, at screen size
    let ribbon = []; // where the ball has been
    let bursts = []; // { x, y, age, spin, size }
    let puffs = []; // bounces: { x, y, age, good }
    let marks = []; // what the ball leaves on the court: { x, y, a, age }
    let wipe = null; // the winner's colours spreading over the court: { x, y, team, age }
    let pop = [0, 0]; // a new figure on the scoreboard jumps
    let shown = ['0', '0'];
    let shudder = 0; // the net, after the ball has hit it
    const body = [0, 1].map(() => ({ swing: 1, off: 0, hand: 1, legs: 0, lean: 0, ready: 0, serve: 0, kind: '' }));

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

      // The run-off round the court, in a second ink.
      c.save();
      c.beginPath();
      c.rect(0, 0, W, H);
      c.rect(COURT.x0, COURT.y0, COURT.x1 - COURT.x0, COURT.y1 - COURT.y0);
      c.clip('evenodd');
      c.fillStyle = 'rgba(15, 66, 68, 0.62)';
      c.fillRect(0, 0, W, H);
      c.restore();

      // Court lines: baselines and sidelines, service lines, and the marks where servers stand.
      c.strokeStyle = INK.paper;
      c.lineWidth = 4;
      c.lineJoin = 'miter';
      c.globalAlpha = 0.95;
      c.strokeRect(COURT.x0, COURT.y0, COURT.x1 - COURT.x0, COURT.y1 - COURT.y0);
      c.lineWidth = 3.5;
      c.beginPath();
      for (const x of [NET - COURT.box, NET + COURT.box]) {
        c.moveTo(x, COURT.y0);
        c.lineTo(x, COURT.y1);
      }
      c.moveTo(NET - COURT.box, MID);
      c.lineTo(NET + COURT.box, MID);
      c.moveTo(COURT.x0, MID);
      c.lineTo(COURT.x0 + 12, MID);
      c.moveTo(COURT.x1, MID);
      c.lineTo(COURT.x1 - 12, MID);
      c.stroke();
      c.globalAlpha = 1;
      c.restore();

      // Stripes along the long sides.
      for (const [y, order] of [[0, [INK.rust, INK.orange, INK.mustard]], [H - 14, [INK.mustard, INK.orange, INK.rust]]]) {
        order.forEach((colour, i) => {
          c.fillStyle = colour;
          c.fillRect(-0.5, y + (14 / 3) * i - 0.3, W + 1, 14 / 3 + 0.6);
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

    /** The points, painted on the court itself, so the ball and the players go over them. */
    function drawScore() {
      const board = G.match.board();
      for (const side of [0, 1]) {
        if (board[side] !== shown[side]) {
          if (board[side] !== '0' && board[side]) pop[side] = 0.5;
          shown[side] = board[side];
        }
        const jump = pop[side] > 0 ? Math.sin(Math.min(1, pop[side] / 0.5) * Math.PI) : 0;
        g.save();
        g.translate(NET + (side ? 1 : -1) * (COURT.box + 82), 168);
        g.scale(1 + jump * 0.4, 1 + jump * 0.4);
        g.rotate((side ? 1 : -1) * jump * 0.1);
        g.globalAlpha = 0.62 + jump * 0.38;
        letters(board[side] || '–', 0, 0, 78, INK.paper, { shade: INK.tealDark, off: 0.06 });
        g.restore();
      }
    }

    function drawMargins() {
      const m = G.match;
      const y = H + 33;
      const label = (side) => `${G.names[side]}${G.prefs.mode === 'cpu' && side ? ` (${G.kit && WorkGames.paddleBall.tennis.LEVELS[G.prefs.level].label})` : ''}`;
      for (const side of [0, 1]) {
        const colour = side ? INK.mustard : INK.orange;
        const x = side ? W - 4 : 4;
        const align = side ? 'right' : 'left';
        letters(label(side), x, y, 25, colour, { align, off: 0.06 });
        const wide = g.measureText(label(side)).width;
        const at = (d) => (side ? x - wide - d : x + wide + d);
        // Games won, one stamp each, and a ball for the server.
        const games = G.prefs.length === 'tiebreak' ? 0 : m.games[side];
        g.fillStyle = INK.brown;
        if (games > 6) letters(String(games), at(26), y, 25, INK.brown, { shade: null });
        else {
          for (let k = 0; k < games; k++) {
            g.save();
            g.translate(at(24 + k * 19), y - 9);
            g.rotate(0.3 + k);
            g.fillStyle = k % 2 ? INK.orange : INK.rust;
            g.beginPath();
            for (let i = 0; i < 10; i++) g.lineTo(Math.cos((i / 10) * TAU) * (i % 2 ? 4 : 9), Math.sin((i / 10) * TAU) * (i % 2 ? 4 : 9));
            g.fill();
            g.restore();
          }
        }
        if (G.state !== 'menu' && m.server === side && m.phase !== 'over') tennisBall(at(24 + games * 19 + (games ? 8 : 0)), y - 9, 7.5, 0.4);
      }
      let text = WorkGames.paddleBall.tennis.LENGTHS[G.prefs.length].label;
      if (G.state !== 'menu' && m.phase === 'rally' && m.rally >= 4) text = `Rally ${m.rally}`;
      else if (G.human && m.phase === 'ready' && !G.call) text = G.prefs.mode === '2p' && m.server ? 'L: throw the ball up' : G.prefs.mode === '2p' ? 'F: throw the ball up' : 'Space or click: throw the ball up';
      else if (G.human && m.phase === 'toss') text = 'Hit it at the top!';
      letters(text, W / 2, y, 22, m.rally >= 15 && m.phase === 'rally' ? INK.rust : INK.brown, { shade: null });
    }

    /** What the umpire says, across the middle of the court. */
    function drawCall() {
      const call = G.call;
      if (!call || G.state !== 'play') return;
      const t = clamp(call.age / 0.16, 0, 1);
      const out = clamp((call.time - call.age) / 0.14, 0, 1);
      const size = call.text.length > 18 ? 52 : call.text.length > 9 ? 68 : 92;
      g.save();
      g.translate(W / 2, MID + (call.small ? 6 : 20));
      g.scale(calm ? 1 : 1.5 - 0.5 * t, calm ? 1 : 1.5 - 0.5 * t);
      g.rotate(-0.045);
      g.globalAlpha = Math.min(t, out);
      g.font = `${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.lineJoin = 'round';
      g.lineWidth = size * 0.26;
      g.strokeStyle = INK.brown;
      g.strokeText(call.text, 0, 0);
      letters(call.text, 0, 0, size, INK.mustard, { shade: INK.rust, off: 0.045 });
      if (call.small) {
        g.lineWidth = 11;
        g.strokeStyle = INK.brown;
        g.font = `34px ${FONT}`;
        g.strokeText(call.small, 0, 46);
        letters(call.small, 0, 46, 34, INK.paper, { shade: null });
      }
      g.restore();
    }

    /** Where the serve has to land, while someone is about to serve. */
    function drawBox() {
      const m = G.match;
      if (G.state !== 'play' || (m.phase !== 'ready' && m.phase !== 'toss')) return;
      const q = m.box();
      const beat = calm ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4);
      g.fillStyle = INK.mustard;
      g.globalAlpha = 0.16 + beat * 0.07;
      g.fillRect(q.x0 + 3, q.y0 + 3, q.x1 - q.x0 - 6, q.y1 - q.y0 - 6);
      g.globalAlpha = 0.9;
      g.strokeStyle = INK.mustard;
      g.lineWidth = 3;
      g.setLineDash([10, 8]);
      g.lineDashOffset = calm ? 0 : -time * 22;
      g.strokeRect(q.x0 + 7, q.y0 + 7, q.x1 - q.x0 - 14, q.y1 - q.y0 - 14);
      g.setLineDash([]);
      g.globalAlpha = 1;
    }

    /** The net stands NET_H high, so it throws a shadow of its own. */
    function drawNet() {
      const top = COURT.y0 - 24;
      const bottom = COURT.y1 + 24;
      const sway = calm ? 0 : Math.sin(shudder * 60) * shudder * 9;
      const [sx, sy] = fall(NET_H);
      g.fillStyle = 'rgba(12, 48, 48, 0.40)';
      g.beginPath();
      g.moveTo(NET, top);
      g.lineTo(NET + sx, top + sy);
      g.lineTo(NET + sx, bottom + sy);
      g.lineTo(NET, bottom);
      g.fill();
      g.strokeStyle = 'rgba(12, 48, 48, 0.35)';
      g.lineWidth = 1;
      g.beginPath();
      for (let y = top; y < bottom; y += 9) {
        g.moveTo(NET, y);
        g.lineTo(NET + sx, y + sy);
      }
      g.stroke();
      const line = (width, colour) => {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(NET, top);
        g.quadraticCurveTo(NET + sway * 2, MID, NET, bottom);
        g.stroke();
      };
      g.lineCap = 'butt';
      line(8, INK.brown);
      line(4.4, INK.paper);
      for (const y of [top, bottom]) {
        g.fillStyle = INK.brown;
        g.beginPath();
        g.arc(NET, y, 9, 0, TAU);
        g.fill();
        g.fillStyle = INK.mustard;
        g.beginPath();
        g.arc(NET, y, 5, 0, TAU);
        g.fill();
      }
    }

    /** The sun is up and to the left: something z high throws its shadow this far away. */
    const fall = (z) => [z * 0.42, z * 0.50];

    // ---------------------------------------------------------------- the players
    /** A player from above, facing +x. swing runs 0..1; off is how far to the side the ball is met. */
    function figure(side, shadow) {
      const team = TEAMS[side];
      const b = body[side];
      const fill = (colour) => (g.fillStyle = shadow || colour);
      const line = (colour) => (g.strokeStyle = shadow || colour);
      const dot = (x, y, rx, ry, colour, a = 0) => {
        fill(colour);
        g.beginPath();
        g.ellipse(x, y, rx, ry, a, 0, TAU);
        g.fill();
      };
      const ease = (t) => t * t * (3 - 2 * t);
      const hand = b.hand; // 1: the ball is on the +y side
      // The angle of arm and racket from straight ahead, and how far out the hand is.
      const wait = 0.55;
      const back = 2.15;
      const meet = 1.35;
      const through = -1.0;
      let angle;
      let reach;
      const far = clamp(Math.abs(b.off), 16, REACH);
      if (b.swing < 1) {
        const t = b.swing;
        angle = t < 0.22 ? back + (meet - back) * ease(t / 0.22) : t < 0.6 ? meet + (through - meet) * ease((t - 0.22) / 0.38) : through + (wait - through) * ease((t - 0.6) / 0.4);
        reach = t < 0.6 ? Math.max(17, far - 27) : 20;
      } else {
        angle = wait + (back - wait) * ease(b.ready);
        reach = 19 + b.ready * 5;
      }
      angle *= hand;
      const twist = b.swing < 1 ? angle * 0.22 : hand * b.ready * 0.42;
      const step = Math.sin(b.legs) * 11;
      const up = b.serve; // reaching up for a serve: 0..1
      dot(-3 + step * 0.4, -9, 8, 4.8, INK.paper, 0.1);
      dot(-3 - step * 0.4, 9, 8, 4.8, INK.paper, -0.1);
      dot(-5, 0, 9, 15, INK.paper);
      g.save();
      g.rotate(twist + b.lean * 0.12);
      dot(-1, 0, 12.5, 23, team.shirt);
      if (!shadow) {
        g.save();
        g.beginPath();
        g.ellipse(-1, 0, 12.5, 23, 0, 0, TAU);
        g.clip();
        g.fillStyle = team.trim;
        g.fillRect(-16, -17, 30, 3.2);
        g.fillRect(-16, 13.8, 30, 3.2);
        g.restore();
      }
      g.restore();

      // The free arm: out for balance, or up after the ball in a serve.
      const free = [Math.cos(twist) * 2 - Math.sin(twist) * -18 * hand, Math.sin(twist) * 2 + Math.cos(twist) * -18 * hand];
      g.lineCap = 'round';
      g.lineWidth = 6.2;
      line(team.skin);
      g.beginPath();
      g.moveTo(free[0], free[1]);
      if (up) g.lineTo(free[0] + 15, free[1] + 9 * hand);
      else g.quadraticCurveTo(free[0] + 16, free[1] - 6 * hand, free[0] + 20 + b.ready * 6, free[1] + (11 - b.ready * 12) * hand);
      g.stroke();
      // The racket arm.
      const grip = up ? [8 + up * 6, 15 * hand - up * 9 * hand] : [Math.cos(angle) * reach, Math.sin(angle) * reach];
      const from = [Math.cos(twist) * 2 - Math.sin(twist) * 18 * hand, Math.sin(twist) * 2 + Math.cos(twist) * 18 * hand];
      g.beginPath();
      g.moveTo(from[0], from[1]);
      g.quadraticCurveTo((from[0] + grip[0]) / 2 + 5, (from[1] + grip[1]) / 2 + 5 * hand, grip[0], grip[1]);
      g.stroke();
      racket(grip, up ? -0.5 * hand + up * 0.4 * hand : angle, 1 + up * 0.35, team, shadow);
      // Head: hair from above, sweatband, the tip of a nose.
      dot(12.5, twist * 8, 3.4, 2.8, team.skin);
      dot(2.5, 0, 11, 11, team.hair);
      if (side === 0) dot(-9, -twist * 6, 7, 5.5, team.hair); // a ponytail
      g.lineWidth = 3.6;
      line(team.band);
      g.beginPath();
      g.arc(2.5, 0, 9.6, -1.2 + twist * 0.4, 1.2 + twist * 0.4);
      g.stroke();
    }

    function racket([x, y], angle, size, team, shadow) {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.scale(size, size);
      g.lineCap = 'round';
      g.strokeStyle = shadow || INK.brown;
      g.lineWidth = 4.6;
      g.beginPath();
      g.moveTo(-5, 0);
      g.lineTo(14, 0);
      g.stroke();
      if (shadow) {
        g.lineWidth = 4;
        g.beginPath();
        g.ellipse(29, 0, 16, 12, 0, 0, TAU);
        g.stroke();
      } else {
        g.fillStyle = 'rgba(244, 230, 200, 0.45)';
        g.beginPath();
        g.ellipse(29, 0, 16, 12, 0, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(255, 250, 235, 0.9)';
        g.lineWidth = 0.7;
        g.beginPath();
        for (let k = -12; k <= 12; k += 4) {
          const h = 12 * Math.sqrt(1 - (k / 16) ** 2);
          g.moveTo(29 + k, -h);
          g.lineTo(29 + k, h);
          const w = 16 * Math.sqrt(Math.max(0, 1 - (k / 12.01) ** 2));
          g.moveTo(29 - w, k);
          g.lineTo(29 + w, k);
        }
        g.stroke();
        g.strokeStyle = INK.brown;
        g.lineWidth = 5.4;
        g.beginPath();
        g.ellipse(29, 0, 16, 12, 0, 0, TAU);
        g.stroke();
        g.strokeStyle = team.shirt;
        g.lineWidth = 2.6;
        g.beginPath();
        g.ellipse(29, 0, 16, 12, 0, 0, TAU);
        g.stroke();
      }
      g.restore();
    }

    function drawPlayer(side) {
      const p = G.match.players[side];
      for (const shadow of ['rgba(12, 48, 48, 0.42)', null]) {
        g.save();
        g.translate(p.x + (shadow ? 9 : 0), p.y + (shadow ? 11 : 0));
        g.scale(side === 0 ? 1.12 : -1.12, 1.12);
        figure(side, shadow);
        g.restore();
      }
    }

    // ---------------------------------------------------------------- the ball
    const radius = (z) => 7.6 * (1 + Math.min(260, z) / 150);

    function tennisBall(x, y, r, turn) {
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      g.fillStyle = INK.brown;
      g.beginPath();
      g.arc(0, 0, r + Math.max(1.4, r * 0.18), 0, TAU);
      g.fill();
      g.fillStyle = INK.ball;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.strokeStyle = '#fffdf0';
      g.lineWidth = Math.max(1, r * 0.18);
      g.beginPath();
      g.arc(-r * 1.15, 0, r * 0.95, -0.75, 0.75);
      g.moveTo(r * 1.15 + r * 0.95 * Math.cos(Math.PI - 0.75), r * 0.95 * Math.sin(Math.PI - 0.75));
      g.arc(r * 1.15, 0, r * 0.95, Math.PI - 0.75, Math.PI + 0.75);
      g.stroke();
      g.restore();
    }

    function drawShadow() {
      const b = G.match.ball;
      if (!seen()) return;
      const [dx, dy] = fall(b.z);
      const r = 8.4 * (1 + b.z / 420);
      g.fillStyle = `rgba(8, 32, 34, ${0.78 - Math.min(0.3, b.z / 700)})`;
      g.beginPath();
      g.ellipse(b.x + 2 + dx, b.y + 3 + dy, r * 1.05, r * 0.92, 0.6, 0, TAU);
      g.fill();
    }

    /** A ring that closes on the spot where the ball will come down. */
    function drawLanding() {
      const { landing, ball, phase } = G.match;
      if (!landing || phase !== 'rally' || ball.bounces > 0) return;
      const t = clamp(landing.t / 1.1, 0, 1);
      g.globalAlpha = 0.30 + 0.55 * (1 - t);
      g.strokeStyle = INK.paper;
      g.lineWidth = 2.6;
      g.beginPath();
      g.arc(landing.x, landing.y, 9 + t * 30, 0, TAU);
      g.stroke();
      g.fillStyle = INK.paper;
      g.beginPath();
      g.arc(landing.x, landing.y, 2.6, 0, TAU);
      g.fill();
      g.globalAlpha = 1;
    }

    const seen = () => G.state !== 'menu' && G.match.ball.live !== undefined && !(G.match.phase === 'ready' && G.match.timer > 0);

    function drawRibbon() {
      if (ribbon.length < 3) return;
      const { vx, vy } = G.match.ball;
      const heat = clamp((Math.hypot(vx, vy) - 420) / 700, 0, 1);
      const count = Math.min(ribbon.length, Math.round(9 + heat * 13));
      const pts = ribbon.slice(-count);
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
            const w = (3.6 + heat * 1.8) * (k / (pts.length - 1)) ** 0.8 * (0.8 + pts[k].z / 190);
            const o = (band - 1.5 + pass) * w;
            g.lineTo(pts[k].x + nx * o, pts[k].y + ny * o);
          }
        }
        g.closePath();
        g.fill();
      });
    }

    function drawBall() {
      if (!seen()) return;
      const m = G.match;
      const b = m.ball;
      if (m.phase === 'toss') {
        // A ring closes on the ball: they meet at the top of the toss, the moment to hit it.
        const good = m.timing();
        const early = b.vz === 0 && b.z < 110 ? 1 : 0;
        const r = radius(b.z);
        g.lineWidth = 4;
        g.strokeStyle = good > 0.8 ? INK.mustard : INK.paper;
        g.globalAlpha = 0.35 + good * 0.65;
        g.beginPath();
        g.arc(b.x, b.y, r + 5 + (1 - good) * 34 + early, 0, TAU);
        g.stroke();
        g.globalAlpha = 1;
      }
      tennisBall(b.x, b.y, radius(b.z), calm ? 0 : time * 9);
    }

    function drawEffects(dt) {
      for (const b of bursts) {
        b.age += dt;
        const t = b.age / 0.24;
        if (t >= 1) continue;
        const size = (14 + 34 * (1 - (1 - t) ** 3)) * b.size;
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
    }

    /** Marks on the court and the rings of a bounce: under the players. */
    function drawBounces(dt) {
      for (const k of marks) {
        k.age += dt;
        g.fillStyle = INK.paper;
        g.globalAlpha = 0.5 * (1 - k.age / 7);
        g.beginPath();
        g.ellipse(k.x, k.y, 8.5, 5, k.a, 0, TAU);
        g.fill();
      }
      g.globalAlpha = 1;
      marks = marks.filter((k) => k.age < 7);
      for (const p of puffs) {
        p.age += dt;
        const t = p.age / 0.34;
        if (t >= 1) continue;
        g.lineWidth = 4 * (1 - t);
        (p.good ? BANDS : [INK.rust, INK.rust, INK.rust]).forEach((colour, i) => {
          g.strokeStyle = colour;
          g.beginPath();
          g.ellipse(p.x, p.y, 7 + t * (12 + i * 11), 6 + t * (10 + i * 9), 0, 0, TAU);
          g.stroke();
        });
      }
      puffs = puffs.filter((p) => p.age < 0.34);
    }

    /** After a game, the winner's stripes roll out from where the ball was. */
    function drawWipe(dt) {
      if (!wipe) return;
      wipe.age += dt;
      const t = wipe.age / 1.05;
      if (t >= 1) {
        wipe = null;
        return;
      }
      const reach = W * 1.15 * (1 - (1 - t) ** 2.4);
      const inner = W * 1.2 * Math.max(0, (t - 0.32) / 0.68) ** 1.5;
      g.save();
      g.beginPath();
      g.rect(0, 14, W, H - 28);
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
      const m = G.match;
      shudder = Math.max(0, shudder - dt);
      for (const side of [0, 1]) {
        const p = m.players[side];
        const b = body[side];
        const speed = Math.hypot(p.vx, p.vy);
        b.lean += (clamp((p.vy * (side ? -1 : 1)) / 260, -1, 1) - b.lean) * Math.min(1, dt * 12);
        if (speed > 25 && !calm) b.legs += dt * (7 + speed / 26);
        else b.legs += -Math.sin(b.legs) * Math.cos(b.legs) * Math.min(1, dt * 12); // feet together
        b.swing = Math.min(1, b.swing + dt / (b.kind === 'hard' ? 0.36 : 0.46));
        const soon = m.coming(side);
        const coming = soon !== null && soon < 0.62;
        if (coming && b.swing >= 1) b.hand = m.ball.y >= p.y ? 1 : -1;
        b.ready += ((coming ? 1 : 0) - b.ready) * Math.min(1, dt * 13);
        const serving = m.phase === 'toss' && m.server === side;
        b.serve += ((serving ? 1 : 0) - b.serve) * Math.min(1, dt * (serving ? 7 : 16));
        if (b.serve < 0.02) b.serve = 0;
        if (serving) b.hand = 1;
        pop[side] = Math.max(0, pop[side] - dt);
      }
      if (dt > 0) {
        if (m.phase === 'rally' || (m.phase === 'dead' && m.ball.z > 0)) {
          ribbon.push({ x: m.ball.x, y: m.ball.y, z: m.ball.z });
          if (ribbon.length > 32) ribbon.shift();
        } else ribbon.splice(0, 3);
      }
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
      g.setTransform(s, 0, 0, s, view.ratio * view.offsetX, view.ratio * view.offsetY);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(-M + 7, -M + 9, W + 2 * M, H + 2 * M);
      g.drawImage(layers.sheet, -M, -M, W + 2 * M, H + 2 * M);

      g.globalAlpha = 1;
      drawMargins();
      drawWipe(dt);
      drawScore();
      g.save();
      g.beginPath();
      g.rect(-M, 0, W + 2 * M, H);
      g.clip();
      drawBox();
      drawBounces(dt);
      drawLanding();
      const low = G.match.ball.z < NET_H;
      drawShadow();
      if (low) drawRibbon();
      drawNet();
      drawPlayer(0);
      drawPlayer(1);
      if (!low) drawRibbon();
      drawEffects(dt);
      drawBall();
      drawCall();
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
      const b = G.match.ball;
      if (name === 'hit' || name === 'serve') {
        const p = G.match.players[data.side];
        const k = body[data.side];
        const at = name === 'hit' ? data : b;
        Object.assign(k, { swing: 0, off: at.y - p.y, hand: at.y >= p.y ? 1 : -1, kind: name === 'serve' ? 'hard' : data.kind });
        const size = data.smash || (name === 'serve' && data.q > 0.8) ? 1.35 : k.kind === 'hard' ? 1.1 : 0.72;
        bursts.push({ x: at.x, y: at.y, age: 0, spin: Math.random() * TAU, size });
        ribbon = [];
      } else if (name === 'bounce') {
        puffs.push({ x: data.x, y: data.y, age: 0, good: data.good });
        if (data.first) marks.push({ x: data.x, y: data.y, a: Math.atan2(b.vy, b.vx), age: 0 });
      } else if (name === 'net') shudder = 0.5;
      else if (name === 'cord') shudder = 0.25;
      else if (name === 'point' && data.game) wipe = calm ? null : { x: clamp(b.x, 0, W), y: clamp(b.y, 0, H), team: data.winner, age: 0 };
      else if (name === 'ready') ribbon = [];
      else if (name === 'start') {
        ribbon = [];
        marks = [];
        wipe = null;
        shown = ['0', '0'];
        pop = [0, 0];
      }
    }

    return { margin: M, draw, on };
  };
})(WorkGames.paddleBall);
