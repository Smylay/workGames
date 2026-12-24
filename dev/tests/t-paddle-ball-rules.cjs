// The rules of tennis in Paddle Ball's Centre Court (games/paddle-ball/tennis.js), in Node: the score, the
// serve, in and out, and how often a decent player beats each level of the computer.
//   node dev/tests/t-paddle-ball-rules.cjs          all of it
//   node dev/tests/t-paddle-ball-rules.cjs 200      more matches a level, for tuning
const PB = require('../../games/paddle-ball/tennis.js');
const { LEVELS, NET, COURT, W, H } = PB.tennis;
const MATCHES = Number(process.argv[2]) || 40;
let bad = 0;
const check = (ok, what) => {
  console.log(`${ok ? '  ok' : 'FAIL'}: ${what}`);
  if (!ok) bad += 1;
};
const dice = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const names = ['You', 'Computer'];
const DT = 1 / 60;

/** A person: sees the ball late, stands a little wrong, serves near the top of the toss. */
function person(m, rng, { react = 0.24, miss = 15, hard = 0.22, wit = 0.5, timing = 0.075 } = {}) {
  let seen = 0;
  let spot = null;
  let plan = null;
  let toss = 0;
  let hitAt = 0;
  return (side) => {
    const p = m.players[side];
    const act = { x: 0, y: 0, hard: false, soft: false };
    if (m.phase === 'ready' && m.server === side) {
      act.hard = (toss += DT) > 0.5;
      hitAt = 262 / 500 + (rng() + rng() - 1) * timing * 2;
      return act;
    }
    if (m.phase === 'toss' && m.server === side) {
      if (toss > 0.4) toss = 0;
      toss += DT / 1000;
      hitAt -= DT;
      act.hard = hitAt <= 0;
      act.y = rng() * 2 - 1;
      return act;
    }
    toss = 0;
    let to = { x: side === 0 ? 76 : W - 76, y: H / 2 };
    if (m.phase === 'rally' && m.ball.by !== side) {
      seen += DT;
      if (seen > react) {
        if (!plan) plan = { off: (rng() + rng() - 1) * miss * 2, hard: rng() < hard, aim: rng() < wit ? (m.players[1 - side].y > H / 2 ? -1 : 1) : rng() * 2 - 1 };
        spot = m.meet(side, 250);
        if (spot) to = { x: spot.x, y: spot.y + plan.off };
        act.hard = plan.hard;
        act.aim = plan.aim;
      } else to = { x: p.x, y: p.y };
    } else {
      seen = 0;
      plan = null;
    }
    act.to = to;
    return act;
  };
}

function match(opts, left, right) {
  const count = {};
  const log = [];
  const m = PB.tennis({
    ...opts,
    on(name, data) {
      count[name] = (count[name] || 0) + 1;
      if (name === 'point') {
        count[data.why] = (count[data.why] || 0) + 1;
        log.push({ ...data, points: m.points.slice(), games: m.games.slice() });
      }
    },
  });
  const a = left && left(m);
  const b = right && right(m);
  let t = 0;
  while (m.phase !== 'over' && t < 60 * 25) {
    m.step(DT, [a ? a(0) : {}, b ? b(1) : {}]);
    t += DT;
    if (![m.ball.x, m.ball.y, m.ball.z, m.players[0].x, m.players[1].y].every(Number.isFinite)) throw new Error('a number went wrong');
  }
  return { m, t, count, log };
}

// ---------------------------------------------------------------- the score
{
  const m = PB.tennis({ length: 'set' });
  const win = (who) => {
    // Play a point out by hand: the other player lets a good ball bounce twice.
    m.phase = 'rally';
    Object.assign(m.ball, { x: who === 0 ? 700 : 260, y: H / 2, z: 1, vx: 0, vy: 0, vz: -10, by: who, bounces: 1, live: true, kind: 'normal' });
    m.players[1 - who].y = 40;
    for (let i = 0; i < 400 && m.phase === 'rally'; i++) m.step(DT, [{}, {}]);
    for (let i = 0; i < 400 && m.phase === 'dead'; i++) m.step(DT, [{}, {}]);
  };
  const said = [];
  for (const who of [0, 0, 1, 1, 0, 1]) {
    win(who);
    said.push(m.call(names));
  }
  check(said.join(' | ') === 'Fifteen – Love | Thirty – Love | Thirty – Fifteen | Thirty all | Forty – Thirty | Deuce', `the umpire says: ${said.join(', ')}`);
  win(1);
  check(m.call(names) === 'Advantage Computer' && m.board().join('/') === '/Ad', 'advantage after deuce');
  win(0);
  check(m.call(names) === 'Deuce', 'back to deuce');
  win(0);
  win(0);
  check(m.games.join('-') === '1-0' && m.server === 1, 'two clear points win the game, and the serve changes hands');
  const four = (who) => [0, 0, 0, 0].forEach(() => win(who));
  four(1);
  for (let i = 0; i < 4; i++) {
    four(0);
    four(1);
  }
  check(m.games.join('-') === '5-5' && m.winner === null, `five all is not over (${m.games.join('-')})`);
  four(0);
  check(m.winner === null, 'six-five is not enough');
  four(1);
  check(m.tiebreak && m.points.join('-') === '0-0', 'six all goes to a tiebreak');
  const first = m.server;
  const order = [];
  for (let i = 0; i < 12; i++) {
    order.push(m.server === first ? 'A' : 'B');
    win(i % 2);
  }
  check(order.join('') === 'ABBAABBAABBA', `the tiebreak serve goes round ABBA (${order.join('')})`);
  check(m.winner === null && m.call(names) === '6 all', 'six all in the tiebreak plays on');
  win(0);
  win(0);
  check(m.winner === 0 && m.phase === 'over' && m.games.join('-') === '7-6', 'two clear points win it');
}

// ---------------------------------------------------------------- the serve
{
  let last = null;
  const m = PB.tennis({ length: 'set', rng: dice(4), on: (name, data) => (last = { name, ...data }) });
  const idle = () => m.step(DT, [{}, {}]);
  const press = () => m.step(DT, [{ hard: true }, { hard: true }]);
  const serve = (wait) => {
    for (let i = 0; i < 200 && m.phase !== 'ready'; i++) idle();
    for (let i = 0; i < 45; i++) idle();
    press();
    if (m.phase !== 'toss') throw new Error(`no toss: ${m.phase}`);
    for (let i = 0; i < Math.round(wait * 60); i++) idle();
    press();
  };
  let fast = 0;
  let good = 0;
  for (let i = 0; i < 40; i++) {
    const from = m.serveHalf();
    const box = m.box();
    const y = m.players[m.server].y;
    serve(0.52);
    fast = Math.max(fast, last.speed || 0);
    if (Math.sign(m.players[m.server].y - H / 2) !== from) check(false, `served from the wrong side (${y})`);
    const spot = m.landing;
    if (spot && spot.x > box.x0 && spot.x < box.x1 && spot.y > box.y0 && spot.y < box.y1) good += 1;
    m.players[1 - m.server].y = 30; // nobody returns it
    for (let k = 0; k < 400 && m.phase === 'rally'; k++) idle();
    if (m.phase === 'over') break;
  }
  check(good >= 39, `serves hit at the top of the toss land in the right box (${good} of 40), up to ${Math.round(fast)} a second`);
  const n = PB.tennis({ length: 'set', rng: dice(9) });
  for (let i = 0; i < 30; i++) n.step(DT, [{}, {}]);
  n.step(DT, [{ hard: true }, {}]);
  for (let i = 0; i < 90; i++) n.step(DT, [{}, {}]);
  check(n.phase === 'ready' && !n.second && n.points.join('') === '00', 'a toss that is not hit is caught, and costs nothing');
  let faults = 0;
  let serves = 0;
  const q = PB.tennis({ length: 'set', rng: dice(2), on: (name, data) => { faults += name === 'fault' || data.why === 'double fault'; serves += name === 'serve'; } });
  for (let i = 0; i < 60 * 240 && q.phase !== 'over'; i++) q.step(DT, [{ hard: i % 14 < 2 }, { hard: i % 14 < 2 }]);
  check(faults > serves * 0.25, `badly timed serves often miss (${faults} of ${serves})`);
}

// ---------------------------------------------------------------- shots
{
  const rng = dice(3);
  const tally = { normal: [0, 0], hard: [0, 0], soft: [0, 0] };
  let lowNet = 1e9;
  for (const how of Object.keys(tally)) {
    for (let i = 0; i < 400; i++) {
      let out = false;
      let hit = null;
      const m = PB.tennis({ length: 'set', rng, on(name, data) { if (name === 'hit' && !hit) hit = data; if (name === 'bounce' && hit && data.first && hit.done === undefined) hit.done = data.good; if (name === 'net') out = true; } });
      m.phase = 'rally';
      const x = 60 + rng() * 300;
      const y = 90 + rng() * 360;
      Object.assign(m.players[0], { x, y });
      Object.assign(m.ball, { x: x + 40, y: y + rng() * 100 - 50, z: 8 + rng() * 70, vx: -500, vy: 0, vz: 60, by: 1, bounces: 1, live: true, kind: 'normal' });
      m.players[1].y = m.ball.y > H / 2 ? 30 : H - 30;
      m.players[1].x = W - 20;
      for (let k = 0; k < 240 && (!hit || hit.done === undefined) && !out && m.phase === 'rally'; k++) {
        const was = m.ball.x;
        m.step(DT, [{ hard: how === 'hard', soft: how === 'soft', y: rng() * 2 - 1 }, {}]);
        if (hit && was < NET && m.ball.x >= NET) lowNet = Math.min(lowNet, m.ball.z);
      }
      if (!hit) continue;
      tally[how][1] += 1;
      if (hit.done && !out) tally[how][0] += 1;
    }
  }
  const rate = (k) => tally[k][0] / tally[k][1];
  const pct = (v) => `${Math.round(v * 100)}%`;
  check(rate('normal') > 0.985, `everyday shots go in: ${pct(rate('normal'))} of ${tally.normal[1]}`);
  check(rate('soft') > 0.93, `soft shots go in: ${pct(rate('soft'))}`);
  check(rate('hard') > 0.55 && rate('hard') < 0.95, `hard shots are a risk: ${pct(rate('hard'))} go in, from anywhere on the racket`);
}

// ---------------------------------------------------------------- balance
{
  const rate = {};
  for (const cpu of Object.keys(LEVELS)) {
    let won = 0;
    let points = [0, 0];
    let secs = 0;
    let rallies = 0;
    const why = {};
    for (let i = 0; i < MATCHES; i++) {
      const rng = dice(1000 + i * 77);
      const { m, t, count, log } = match({ length: 'short', cpu, server: i % 2, rng }, (g) => person(g, rng));
      if (m.phase !== 'over') check(false, `a match against ${cpu} never ended`);
      won += m.winner === 0;
      secs += t;
      for (const p of log) points[p.winner] += 1;
      rallies += count.hit || 0;
      for (const k of ['ace', 'winner', 'out', 'net', 'double fault']) why[k] = (why[k] || 0) + (count[k] || 0);
    }
    const all = points[0] + points[1];
    rate[cpu] = points[0] / all;
    console.log(`  ${cpu.padEnd(7)} matches won ${won}/${MATCHES}, points ${Math.round(rate[cpu] * 100)}%, ${(rallies / all).toFixed(1)} shots a point, ${Math.round(secs / MATCHES)} s a match; ${Object.entries(why).map(([k, v]) => `${k} ${Math.round((v / all) * 100)}%`).join(', ')}`);
  }
  check(rate.easy > rate.normal && rate.normal > rate.hard, 'the levels get harder');
  check(rate.easy > 0.55 && rate.easy < 0.8, 'Easy can be beaten');
  check(rate.normal > 0.42 && rate.normal < 0.62, 'Normal is a match');
  check(rate.hard > 0.25 && rate.hard < 0.48, 'Hard is hard, not hopeless');
  const { m } = match({ length: 'tiebreak', rng: dice(5) }, (g) => person(g, dice(6)), (g) => person(g, dice(7)));
  check(m.winner !== null && Math.max(...m.points) >= 7, `two people can play a tiebreak (${m.points.join('-')})`);
}
console.log(bad ? `${bad} failed` : 'all good');
process.exitCode = bad ? 1 : 0;
