// Paddle Ball, Centre Court: the rules of tennis. The court is seen from above, x along it and y across
// it, and the ball also has a height, z, which the drawing shows with a shadow. No page code in here, so
// it runs in Node too: dev/tests/t-paddle-ball-rules.cjs plays it, and shows how the levels compare.
//
//   const m = PB.tennis({ length: 'short', cpu: 'normal', on(name, data) {} });
//   m.step(dt, [{ x: 0, y: -1, hard: false, soft: false }, {}])     what each player holds down
//
// Players swing by themselves when the ball comes within reach, and leave a ball that is going out.
// Where the ball meets the racket and the direction held decide where it goes; `hard` and `soft` how.
(function (PB) {
  'use strict';
  const W = 960;
  const H = 540;
  const NET = W / 2;
  const MID = H / 2;
  // The lines: baselines, sidelines, and how far the service lines are from the net.
  const COURT = { x0: 130, x1: 830, y0: 72, y1: 468, box: 190 };
  const NET_H = 28;
  const G = 500; // gravity
  const R = 6; // the ball
  const REACH = 52; // across, from the middle of the player to the end of the racket
  const RACKET = 16; // how far in front of the player the ball is met
  const HIGH = 100; // nobody can reach a ball above this...
  const SMASH = 128; // ...unless they are swinging hard
  const RUN = 250;
  const TOSS = { z: 46, v: 262 }; // the ball goes up from the hand; the best moment is the top
  // How much of its speed each kind of shot keeps when it bounces: upwards, and along.
  const SPIN = { normal: [0.72, 0.8], hard: [0.64, 0.88], serve: [0.62, 0.84], lob: [0.6, 0.72], drop: [0.5, 0.4] };
  const HOME = 62; // where a player waits: this far behind the baseline
  const BETWEEN = 1.7; // seconds between points

  const LEVELS = {
    easy: { label: 'Easy', run: 180, react: 0.32, miss: 36, loose: 138, wit: 0.25, hard: 0.1, serve: 0.4, soft: 0.04 },
    normal: { label: 'Normal', run: 200, react: 0.24, miss: 29, loose: 128, wit: 0.45, hard: 0.24, serve: 0.6, soft: 0.1 },
    hard: { label: 'Hard', run: 214, react: 0.19, miss: 20, loose: 112, wit: 0.62, hard: 0.36, serve: 0.85, soft: 0.16 },
  };
  // Games to win, whether two clear games are needed, and at how many games all a tiebreak decides it.
  const LENGTHS = {
    tiebreak: { label: 'Tiebreak', games: 0 },
    short: { label: '2 games', games: 2 },
    set: { label: 'Full set', games: 6, clear: true, breakAt: 6 },
  };
  const POINTS = ['Love', 'Fifteen', 'Thirty', 'Forty'];

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const ways = [1, -1]; // which way each side hits
  const half = (side, x) => (side === 0 ? x : W - x); // the same spot on either side

  PB.tennis = function tennis({ length = 'short', cpu = null, server = 0, rng = Math.random, on = () => {} }) {
    const format = LENGTHS[length];
    const level = cpu ? LEVELS[cpu] : null;
    const m = {
      W, H, NET, COURT, NET_H, REACH, R,
      phase: 'ready', // ready | toss | rally | dead | over
      players: [0, 1].map((side) => ({ side, x: half(side, COURT.x0 - HOME), y: MID, vx: 0, vy: 0 })),
      ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, bounces: 0, by: 0, kind: 'normal', live: false },
      points: [0, 0],
      games: [0, 0],
      tiebreak: length === 'tiebreak',
      server,
      second: false, // second serve
      timer: 0.6,
      rally: 0,
      longest: 0,
      aces: [0, 0],
      winner: null,
      landing: null, // where the ball in the air will bounce: { x, y, t }
      played: 0,
    };
    let served = false; // the ball in play is a serve nobody has returned yet
    let cord = false; // it touched the top of the net
    let released = [true, true]; // the hit key has been let go since it was last used
    let waited = 0;
    let tossed = 0;
    let brain = { think: 0, spot: null, plan: null, serveAt: 0 };
    let opener = server; // who served first in a tiebreak

    // ---------------------------------------------------------------- score
    const total = () => m.points[0] + m.points[1];
    /** Even points are served from the server's right. */
    const fromRight = () => total() % 2 === 0;
    /** Which half of the court the server stands in: 1 is the lower on the screen, -1 the upper. */
    const serveHalf = () => (fromRight() ? 1 : -1) * ways[m.server];
    m.serveHalf = serveHalf;
    /** The box the serve has to land in. */
    m.box = () => {
      const way = ways[m.server];
      const up = serveHalf() === 1; // it goes across, to the other half
      return { x0: way > 0 ? NET : NET - COURT.box, x1: way > 0 ? NET + COURT.box : NET, y0: up ? COURT.y0 : MID, y1: up ? MID : COURT.y1 };
    };

    /** The score as a board shows it: ['30', 'Ad'] */
    m.board = () => {
      const [a, b] = m.points;
      if (m.tiebreak) return [String(a), String(b)];
      if (a >= 3 && b >= 3) return a === b ? ['40', '40'] : a > b ? ['Ad', ''] : ['', 'Ad'];
      return m.points.map((p) => ['0', '15', '30', '40'][Math.min(3, p)]);
    };

    /** The score as an umpire says it, the server's first. */
    m.call = (names) => {
      const s = m.points[m.server];
      const r = m.points[1 - m.server];
      if (m.tiebreak) return s === r ? `${s} all` : `${Math.max(s, r)} – ${Math.min(s, r)}, ${names[m.points[0] > m.points[1] ? 0 : 1]}`;
      if (s >= 3 && r >= 3) return s === r ? 'Deuce' : `Advantage ${names[m.points[0] > m.points[1] ? 0 : 1]}`;
      return s === r ? `${POINTS[s]} all` : `${POINTS[s]} – ${POINTS[r]}`;
    };

    function point(winner, why) {
      m.phase = 'dead';
      m.timer = BETWEEN;
      m.points[winner] += 1;
      m.played += 1;
      m.longest = Math.max(m.longest, m.rally);
      m.second = false;
      m.landing = null;
      if (why === 'ace') m.aces[winner] += 1;
      const lead = m.points[winner] - m.points[1 - winner];
      const won = m.points[winner] >= (m.tiebreak ? 7 : 4) && lead >= 2;
      if (won) game(winner);
      else if (m.tiebreak && total() % 2 === 1) m.server = 1 - m.server; // it changes after the 1st, 3rd, 5th...
      on('point', { winner, why, game: won, over: m.winner !== null });
      if (m.winner !== null) {
        m.phase = 'over';
        on('over', { winner: m.winner });
      }
    }

    function game(winner) {
      m.lastGame = m.points.slice();
      const decided = m.tiebreak;
      m.games[winner] += 1;
      const [mine, theirs] = [m.games[winner], m.games[1 - winner]];
      if (decided || (mine >= format.games && (!format.clear || mine - theirs >= 2))) {
        m.winner = winner;
        return;
      }
      m.points = [0, 0];
      m.server = 1 - m.server;
      if (format.breakAt && mine === format.breakAt && theirs === format.breakAt) {
        m.tiebreak = true;
        opener = m.server;
      }
    }
    m.opener = () => opener;

    function fault(why) {
      m.landing = null;
      if (m.second) {
        point(1 - m.server, 'double fault');
        return;
      }
      m.second = true;
      m.phase = 'dead';
      m.timer = BETWEEN * 0.75;
      on('fault', { why });
    }

    function ready() {
      m.phase = 'ready';
      m.timer = 0;
      m.rally = 0;
      m.ball.live = false;
      m.ball.bounces = 0;
      waited = 0;
      released = [false, false];
      brain = { think: 0, spot: null, plan: null, serveAt: 0.7 + rng() * 0.6, stand: 0.25 + rng() * 0.6 };
      on('ready', {});
    }

    // ---------------------------------------------------------------- the ball
    /** Send the ball to land at (tx, ty) after flying at `speed` over the ground. */
    function strike(side, tx, ty, speed, { safe = true, lift = 0, kind = 'normal' } = {}) {
      const b = m.ball;
      let t = Math.max(0.2, Math.hypot(tx - b.x, ty - b.y) / speed);
      let vz = 0;
      for (let guard = 0; guard < 60; guard++) {
        vz = (0.5 * G * t * t - b.z) / t;
        const at = ((NET - b.x) / (tx - b.x)) * t;
        const over = b.z + vz * at - 0.5 * G * at * at;
        if (!safe || at < 0 || at > t || over > NET_H + 12) break;
        t *= 1.05; // slower and higher until it clears the net
      }
      Object.assign(b, { vx: (tx - b.x) / t, vy: (ty - b.y) / t, vz: vz + lift, bounces: 0, by: side, kind, live: true });
      cord = false;
      land();
    }

    /** Work out where the ball comes down next. */
    function land() {
      const b = m.ball;
      const t = (b.vz + Math.sqrt(b.vz * b.vz + 2 * G * Math.max(0, b.z))) / G;
      m.landing = { x: b.x + b.vx * t, y: b.y + b.vy * t, t, of: t };
    }

    const inCourt = (x, y, side) =>
      y >= COURT.y0 - R && y <= COURT.y1 + R && (side === 0 ? x >= COURT.x0 - R && x < NET : x <= COURT.x1 + R && x > NET);
    const inBox = (x, y) => {
      const q = m.box();
      return x >= q.x0 - R && x <= q.x1 + R && y >= q.y0 - R && y <= q.y1 + R;
    };

    function bounce() {
      const b = m.ball;
      b.z = 0;
      b.bounces += 1;
      const to = 1 - b.by;
      if (b.bounces === 1) {
        const good = served ? inBox(b.x, b.y) : inCourt(b.x, b.y, to);
        on('bounce', { x: b.x, y: b.y, good, first: true });
        if (m.phase !== 'rally') return settle(b);
        if (!good) {
          if (served) fault('Fault');
          else point(to, 'out');
        } else if (served && cord) {
          m.phase = 'dead';
          m.timer = BETWEEN * 0.7;
          m.landing = null;
          on('let', {});
        }
      } else {
        if (b.vz < -30) on('bounce', { x: b.x, y: b.y, good: true, first: false });
        if (m.phase === 'rally') point(b.by, served ? 'ace' : 'winner');
      }
      settle(b);
    }

    function settle(b) {
      // How it comes up depends on the shot: hard ones skid on, a drop shot dies.
      const [up, on_] = SPIN[b.kind];
      b.vz = Math.abs(b.vz) * up;
      if (b.vz < 40) b.vz = 0;
      b.vx *= on_;
      b.vy *= on_;
      if (m.phase === 'rally') land();
    }

    function stepBall(dt) {
      const b = m.ball;
      const before = b.x;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt - 0.5 * G * dt * dt;
      b.vz -= G * dt;
      if (m.landing) m.landing.t = Math.max(0, m.landing.t - dt);
      if ((before - NET) * (b.x - NET) <= 0 && before !== b.x && b.z < NET_H && b.y > COURT.y0 - 22 && b.y < COURT.y1 + 22) {
        const way = Math.sign(b.vx);
        if (b.z > NET_H - 5 && m.phase === 'rally') {
          // It clips the tape and drops over.
          cord = true;
          b.z = NET_H;
          b.vz = 70;
          b.vx *= 0.38;
          b.vy *= 0.5;
          land();
          on('cord', { x: b.x, y: b.y });
        } else {
          b.x = NET - way * 3;
          b.vx *= -0.08;
          b.vy *= 0.2;
          b.vz = Math.min(0, b.vz);
          on('net', { x: b.x, y: b.y });
          if (m.phase === 'rally') {
            if (served) fault('Net');
            else point(1 - b.by, 'net');
          }
        }
      }
      if (b.z <= 0 && b.vz <= 0) bounce();
      if (m.phase === 'rally' && (b.x < -70 || b.x > W + 70 || b.y < -90 || b.y > H + 90)) {
        // Gone past everyone: a winner if it bounced in first.
        if (b.bounces > 0) point(b.by, served ? 'ace' : 'winner');
        else if (served) fault('Fault');
        else point(1 - b.by, 'out');
      }
    }

    // ---------------------------------------------------------------- hitting
    /** Can this player play the ball now, and if so how well (1 in the middle of the racket)? */
    function chance(side, hard) {
      const b = m.ball;
      if (m.phase !== 'rally' || b.by === side || b.bounces > 1 || (served && b.bounces === 0)) return 0;
      const p = m.players[side];
      const off = Math.abs(b.y - p.y);
      if (off > REACH || b.z > (hard ? SMASH : HIGH)) return 0;
      if (b.bounces === 0 && m.landing && !inCourt(m.landing.x, m.landing.y, side)) return 0; // leave it, it's going out
      const rushed = Math.hypot(p.vx, p.vy) / RUN; // hitting on the run is harder
      return Math.max(0.05, (1 - (off / REACH) ** 2) * (1 - 0.4 * Math.min(1, rushed)));
    }

    /** aim: -1 up the screen to 1 down it. */
    function hit(side, aim, how, q, loose = 0) {
      const b = m.ball;
      const p = m.players[side];
      const way = ways[side];
      const deep = Math.abs(p.x - NET); // how far from the net the shot is played
      const wild = (n) => (rng() + rng() - 1) * n;
      const y = MID + clamp(aim, -1, 1) * 172 + wild(loose * 0.7);
      const long = wild(loose);
      const heat = 1 + clamp((m.rally - 5) / 18, 0, 1) * 0.55; // a long rally gets faster and faster
      const smash = how === 'hard' && b.z > 78 && deep < 260;
      let kind = 'normal';
      const from = { x: b.x, y: b.y, z: b.z };
      if (how === 'soft' && deep < 215) {
        kind = 'drop';
        strike(side, NET + way * (74 + wild(30) + long * 0.3), y * 0.8 + MID * 0.2, 330, { kind });
      } else if (how === 'soft') {
        kind = 'lob';
        strike(side, NET + way * (288 + wild(30 + 60 * (1 - q)) + long * 0.6), y, 330, { kind });
      } else if (how === 'hard') {
        // Fast and deep. Off the end of the racket, or scraped up off the floor, it may well miss.
        kind = 'hard';
        const risk = 12 + (1 - q) * 120 + (b.z < 16 ? 46 : 0);
        const speed = ((smash ? 1300 : 1060) - (1 - q) * 240) * (1 + (heat - 1) * 0.4);
        strike(side, NET + way * ((smash ? 250 : 298) + wild(16 + risk * 1.3) + long * 0.6), y + wild(risk), speed, { kind, lift: -rng() * risk * 0.9 });
      } else {
        // The everyday shot: always over the net and in, though at full stretch it only floats back.
        const speed = (720 - (1 - q) * 280) * heat;
        strike(side, NET + way * (262 - (1 - q) * 70 + wild(26) + long), MID + (y - MID) * (0.55 + 0.45 * q), speed, { kind });
      }
      served = false;
      m.rally += 1;
      on('hit', { side, kind, smash, q, ...from, speed: Math.hypot(b.vx, b.vy) });
    }

    function tossUp() {
      const p = m.players[m.server];
      Object.assign(m.ball, { x: p.x + ways[m.server] * 14, y: p.y - 8, z: TOSS.z, vx: 0, vy: 0, vz: TOSS.v, live: true, bounces: 0, by: m.server, kind: 'serve' });
      m.phase = 'toss';
      tossed = 0;
      on('toss', { side: m.server });
    }

    /** How good this moment is to hit the toss: 1 at the top, 0 a third of a second away from it. */
    m.timing = () => (m.phase === 'toss' ? clamp(1 - Math.abs(tossed - TOSS.v / G) / 0.34, 0, 1) : 0);

    function serve(aim) {
      const q = m.timing();
      const way = ways[m.server];
      const box = m.box();
      const wild = (n) => (rng() + rng() - 1) * n;
      // Near the top it goes in, and right at the top it goes in fast. Badly timed, it may not go in.
      const speed = q > 0.8 ? 800 + (q - 0.8) * 550 : 500 + q * 330;
      const poor = Math.max(0, 0.55 - q) / 0.55;
      const deep = COURT.box - 34 + wild(12) + poor * wild(230);
      const y = (box.y0 + box.y1) / 2 + clamp(aim, -1, 1) * 78 + wild(10 + poor * 160);
      strike(m.server, NET + way * deep, y, speed * (m.second ? 0.88 : 1), { kind: 'serve', safe: poor < 0.5 });
      served = true;
      m.phase = 'rally';
      m.rally = 1;
      on('serve', { side: m.server, q, speed: Math.hypot(m.ball.vx, m.ball.vy) });
    }

    // ---------------------------------------------------------------- the computer
    /** Follow the ball ahead of time and pick the first place where this player can get to it. */
    function meet(side, run) {
      const b = { ...m.ball };
      const p = m.players[side];
      const way = ways[side];
      const [up, on_] = SPIN[b.kind];
      let best = null;
      const dt = 1 / 60;
      for (let t = dt; t < 3; t += dt) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vz -= G * dt;
        if (b.z <= 0 && b.vz < 0) {
          b.bounces += 1;
          if (b.bounces > 1) break;
          b.z = 0;
          b.vz *= -up;
          b.vx *= on_;
          b.vy *= on_;
        }
        const mine = side === 0 ? b.x < NET - 26 : b.x > NET + 26;
        if (!mine || b.z > 86 || (b.bounces === 0 && (served || Math.abs(p.x - NET) > 200))) continue;
        const spot = { x: b.x - way * RACKET, y: b.y, z: b.z, t };
        const late = Math.hypot(spot.x - p.x, spot.y - p.y) / run - t;
        const cost = Math.max(0, late) * 10 + Math.abs(b.z - 40) / 160 + t * 0.15;
        if (!best || cost < best.cost) best = { ...spot, cost, late };
      }
      return best;
    }

    function think(side, dt) {
      const p = m.players[side];
      const you = m.players[1 - side];
      const b = m.ball;
      const act = { x: 0, y: 0, hard: false, soft: false };
      let to = { x: half(side, COURT.x0 - HOME + 14), y: MID };
      if (m.phase === 'ready' && m.server === side) {
        to = { x: p.x, y: MID + serveHalf() * (20 + brain.stand * 110) };
        waited += dt;
        if (waited > brain.serveAt) {
          act.hard = released[side];
          brain.hitAt = TOSS.v / G + (rng() + rng() - 1) * (1 - level.serve) * 0.42;
          brain.aim = rng() * 2 - 1;
        }
      } else if (m.phase === 'toss' && m.server === side) {
        act.hard = tossed >= brain.hitAt;
        act.y = brain.aim;
        act.still = true;
      } else if (m.phase === 'ready' || m.phase === 'toss') {
        to = { x: half(side, COURT.x0 - HOME - 6), y: MID - serveHalf() * 96 };
      } else if (m.phase === 'rally' && b.by !== side) {
        brain.think += dt;
        if (brain.think > level.react) {
          if (!brain.spot || brain.again <= 0) {
            const spot = meet(side, level.run);
            brain.off = brain.off ?? (rng() + rng() - 1) * level.miss * (b.kind === 'hard' || b.kind === 'serve' ? 1.7 : 1);
            brain.spot = spot ? { x: spot.x, y: spot.y + brain.off } : null;
            brain.again = 0.16;
          }
          brain.again -= dt;
        }
        if (brain.spot) to = brain.spot;
        else to = { x: p.x, y: p.y };
      } else if (m.phase === 'rally') {
        // Hit it: back to the middle, a little towards the side the answer is likely to come from.
        Object.assign(brain, { think: 0, spot: null, off: null });
        const forward = brain.rush ? 250 : 0;
        to = { x: half(side, COURT.x0 - HOME + 14 + forward), y: MID + (b.y - MID) * 0.12 + (m.landing ? (m.landing.y - MID) * 0.14 : 0) };
      }
      const dx = to.x - p.x;
      const dy = to.y - p.y;
      const d = Math.hypot(dx, dy);
      if (!act.still && d > 3) {
        const pace = Math.min(1, d / 22);
        act.x = (dx / d) * pace;
        act.y = (dy / d) * pace;
      }
      // How to play it if it comes now.
      const deep = Math.abs(p.x - NET);
      act.play = (q) => {
        const open = you.y > MID ? -1 : 1; // the side the other player has left open
        const aim = rng() < level.wit ? open * (0.55 + rng() * 0.4) : rng() * 1.7 - 0.85;
        const near = Math.abs(you.x - NET) < 200;
        let how = 'normal';
        if (near ? rng() < level.soft * 3 : deep < 215 && rng() < level.soft * 2) how = 'soft';
        else if (b.z > 80 && deep < 260) how = 'hard';
        else if (q > 0.55 && rng() < level.hard) how = 'hard';
        brain.rush = deep < 290 && rng() < 0.5;
        return [clamp(aim, -0.95, 0.95), how];
      };
      return act;
    }

    // ---------------------------------------------------------------- one step
    function move(side, act, dt) {
      const p = m.players[side];
      const run = level && side === 1 ? level.run : RUN;
      let { x = 0, y = 0 } = act;
      if (act.to) {
        // Run to a place (the mouse).
        const dx = act.to.x - p.x;
        const dy = act.to.y - p.y;
        const d = Math.hypot(dx, dy);
        const pace = Math.min(1, d / 26);
        [x, y] = d > 2 ? [(dx / d) * pace, (dy / d) * pace] : [0, 0];
      }
      const len = Math.hypot(x, y);
      if (len > 1) [x, y] = [x / len, y / len];
      const serving = m.server === side && (m.phase === 'ready' || m.phase === 'toss');
      if (m.phase === 'toss' && serving) [x, y] = [0, 0];
      const sharp = Math.min(1, dt * 13);
      p.vx += (x * run - p.vx) * sharp;
      p.vy += (y * run - p.vy) * sharp;
      const line = half(side, COURT.x0 - 12);
      if (m.phase === 'dead' || (serving && Math.abs(p.x - line) > 1)) {
        // Between points everyone walks to where the next one starts.
        const to = m.server === side ? { x: line, y: MID + serveHalf() * 46 } : { x: half(side, COURT.x0 - HOME - 6), y: MID - serveHalf() * 96 };
        const dx = to.x - p.x;
        const dy = to.y - p.y;
        const far = Math.hypot(dx, dy);
        const pace = far < 1 ? 0 : clamp(far / Math.max(0.25, m.timer), 70, 420) / far;
        p.vx = dx * pace;
        p.vy = dy * pace;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (serving) {
        const up = serveHalf() < 0;
        p.y = m.phase === 'ready' && Math.abs(p.x - line) <= 1.5 ? clamp(p.y, up ? COURT.y0 + 10 : MID + 12, up ? MID - 12 : COURT.y1 - 10) : p.y;
        if (Math.abs(p.x - line) <= 1.5) {
          p.x = line;
          p.vx = 0;
        }
      }
      p.x = side === 0 ? clamp(p.x, 14, NET - 34) : clamp(p.x, NET + 34, W - 14);
      p.y = clamp(p.y, 26, H - 26);
    }

    m.step = (dt, acts = [{}, {}]) => {
      if (m.phase === 'over') return;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      for (let i = 0; i < n && m.phase !== 'over'; i++) tick(dt / n, acts);
    };

    function tick(dt, given) {
      const acts = [given[0] || {}, level ? think(1, dt) : given[1] || {}];
      const b = m.ball;
      const gap = [0, 1].map((side) => (b.x - (m.players[side].x + ways[side] * RACKET)) * ways[side]);
      for (const side of [0, 1]) move(side, acts[side], dt);
      for (const side of [0, 1]) if (!acts[side].hard) released[side] = true;

      if (m.phase === 'dead') {
        m.timer -= dt;
        if (b.live) stepBall(dt);
        if (m.phase === 'dead' && m.timer <= 0) ready();
        return;
      }
      if (m.phase === 'ready') {
        const s = m.players[m.server];
        Object.assign(b, { x: s.x + ways[m.server] * 14, y: s.y - 8, z: 24, vx: 0, vy: 0, vz: 0 });
        if (acts[m.server].hard && released[m.server] && Math.abs(s.x - half(m.server, COURT.x0 - 12)) < 1.5) {
          released[m.server] = false;
          tossUp();
        }
        return;
      }
      if (m.phase === 'toss') {
        tossed += dt;
        b.z = TOSS.z + TOSS.v * tossed - 0.5 * G * tossed * tossed;
        if (acts[m.server].hard && released[m.server]) {
          released[m.server] = false;
          serve(acts[m.server].aim ?? acts[m.server].y ?? 0);
        } else if (b.z < TOSS.z) {
          // Not hit: catch it and start again. That is allowed, and costs nothing.
          m.phase = 'ready';
          released[m.server] = false;
          waited = 0;
          on('catch', {});
        }
        return;
      }
      stepBall(dt);
      if (m.phase !== 'rally') return;
      // The ball is played as it reaches the racket, whichever of the two is moving.
      for (const side of [0, 1]) {
        const now = (b.x - (m.players[side].x + ways[side] * RACKET)) * ways[side];
        if (!(gap[side] > 0 && now <= 0) || b.by === side) continue;
        const act = acts[side];
        const q = chance(side, act.play ? Math.abs(m.players[side].x - NET) < 260 : act.hard);
        if (!q) continue;
        if (act.play) hit(side, ...act.play(q), q, level.loose * (b.kind === 'hard' || b.kind === 'serve' ? 1.15 : 1));
        else {
          const off = (b.y - m.players[side].y) / REACH;
          const held = act.aim ?? act.y ?? 0;
          hit(side, off * 0.62 + held * 0.6, act.hard ? 'hard' : act.soft ? 'soft' : 'normal', q);
        }
        break;
      }
    }

    /** For drawing: will this player get to swing soon? Seconds until the ball reaches them, or null. */
    m.coming = (side) => {
      const b = m.ball;
      if (m.phase !== 'rally' || b.by === side) return null;
      const away = (b.x - (m.players[side].x + ways[side] * RACKET)) * ways[side];
      const speed = -(b.vx * ways[side]) + 1;
      return away > 0 && speed > 0 ? away / speed : null;
    };
    m.meet = meet;
    m.players[server].x = half(server, COURT.x0 - 12);
    m.players[server].y = MID + serveHalf() * 46;
    m.players[1 - server].y = MID - serveHalf() * 96;
    ready();
    return m;
  };
  Object.assign(PB.tennis, { LEVELS, LENGTHS, COURT, W, H, NET });

  if (typeof module !== 'undefined') module.exports = PB;
})(typeof WorkGames !== 'undefined' ? (WorkGames.paddleBall = WorkGames.paddleBall || {}) : {});
