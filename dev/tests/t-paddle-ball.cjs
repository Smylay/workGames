// Paddle Ball: Classic (pong) and Centre Court (tennis), each through its real keys and menus.
// The rules of the tennis are tested in t-paddle-ball-rules.cjs.
const { run, sleep } = require('./harness.cjs');
const check = (ok, what) => {
  if (!ok) throw new Error(what);
};

run('paddle', async (page, { shot }) => {
  await page.evaluate(() => localStorage.setItem('workgames:game:paddle-ball:look', '"classic"'));
  const S = () => page.evaluate(() => ({ state: window.__paddleBall.state, score: window.__paddleBall.score.slice(), by: window.__paddleBall.ball.y + 7, vx: window.__paddleBall.ball.vx, py: window.__paddleBall.paddles[0], ry: window.__paddleBall.paddles[1] }));
  await page.evaluate(() => (location.hash = '/play/paddle-ball'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(250);
  await shot('menu');

  // Tracking player vs Hard, first to 5.
  await page.getByRole('radio', { name: 'Computer', exact: true }).click();
  await page.getByRole('radio', { name: 'Hard' }).click();
  await page.getByRole('radio', { name: '5', exact: true }).click();
  await page.keyboard.press('Enter');
  await page.evaluate(() => __paddleBall.score.splice(0, 2, 4, 4)); // the last point: two good players can go on for minutes
  const held = new Set();
  const set = async (k, on) => { if (on && !held.has(k)) { await page.keyboard.down(k); held.add(k); } if (!on && held.has(k)) { await page.keyboard.up(k); held.delete(k); } };
  const t0 = Date.now();
  let shots = 0;
  while (Date.now() - t0 < 120000) {
    const s = await S();
    if (s.state === 'over') break;
    const target = s.vx < 0 ? s.by : 270;
    await set('KeyW', s.py > target + 14);
    await set('KeyS', s.py < target - 14);
    if (shots === 0 && Date.now() - t0 > 4000) { await shot('rally'); shots++; }
    await sleep(25);
  }
  for (const k of held) await page.keyboard.up(k);
  held.clear();
  console.log('tracking vs hard: state', (await S()).state, 'score', (await S()).score.join('-'), '|', (await page.locator('.kit-overlay:not([hidden]) .kit-panel').innerText().catch(() => '(no overlay)')).replace(/\n+/g, ' | ').slice(0, 120), `| ${Math.round((Date.now() - t0) / 1000)}s`);
  await shot('result');

  // Passive player vs Easy: the computer must score.
  if ((await S()).state !== 'over') throw new Error('match vs hard did not finish');
  await page.getByRole('radio', { name: 'Easy' }).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await sleep(9000);
  console.log('passive vs easy score after 9s:', (await S()).score.join('-'));

  // 2 players: arrow keys move the right paddle.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/paddle-ball'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: '2 Players' }).click();
  await page.keyboard.press('Enter');
  const before = (await S()).ry;
  await page.keyboard.down('ArrowUp');
  await sleep(300);
  await page.keyboard.up('ArrowUp');
  console.log('2p right paddle moved up:', Math.round(before), '->', Math.round((await S()).ry));
  await shot('2p');
}, { query: '?debug', viewport: { width: 760, height: 480 } }); // small: Classic is slow to draw without a graphics card

run('tennis', async (page, { shot }) => {
  const until = (f, what) => page.waitForFunction(f, null, { polling: 8, timeout: 15000 }).catch(() => { throw new Error(what); });
  const tap = async (key, ms = 60) => {
    await page.keyboard.down(key);
    await sleep(ms);
    await page.keyboard.up(key);
  };
  await page.evaluate(() => {
    const roll = Math.random;
    Math.random = () => 0.2; // the left side serves first
    window.__roll = () => (Math.random = roll);
    location.hash = '/play/paddle-ball';
  });
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: 'Tiebreak' }).click();
  await page.keyboard.press('Enter');
  await page.evaluate(() => __roll());
  check(await page.evaluate(() => __paddleBall.match.server === 0), 'the left side does not serve first');

  // Serving by hand: throw the ball up, hit it at the top.
  await until(() => __paddleBall.match.phase === 'ready' && __paddleBall.match.timer <= 0, 'never ready to serve');
  await sleep(150);
  await tap('Space');
  await until(() => __paddleBall.match.phase === 'toss' && __paddleBall.match.timing() > 0.7, 'Space does not throw the ball up');
  await tap('Space');
  await until(() => __paddleBall.match.phase === 'rally', 'Space at the top of the toss does not serve');
  await shot('serve');

  // Running: keys in two directions, then the mouse. Any key takes over from the mouse.
  const me = () => page.evaluate(() => ({ x: __paddleBall.match.players[0].x, y: __paddleBall.match.players[0].y }));
  const a = await me();
  await page.keyboard.down('KeyD');
  await page.keyboard.down('ArrowUp');
  await sleep(350);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('ArrowUp');
  const b = await me();
  check(b.x > a.x + 15 && b.y < a.y - 15, `the keys do not run: ${JSON.stringify([a, b])}`);
  const box = await page.locator('canvas').first().boundingBox();
  await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.8);
  await sleep(1400);
  const c = await me();
  check(c.y > b.y + 60, `the mouse does not run: ${JSON.stringify([b, c])}`);

  // The rest of the match plays itself, with a robot that sees what a person sees.
  await page.evaluate(() => {
    const m = __paddleBall.match;
    const step = m.step;
    let n = 0;
    m.step = (dt) => {
      const act = {};
      if (m.server === 0 && m.phase === 'ready') act.hard = ++n % 40 > 30;
      else if (m.phase === 'toss') act.hard = m.timing() > 0.93;
      else if (m.phase === 'rally' && m.ball.by === 1) {
        const at = m.meet(0, 250);
        if (at) act.to = { x: at.x, y: at.y + 10 };
        act.aim = m.players[1].y > 270 ? -0.9 : 0.9;
        act.hard = m.rally % 3 === 2;
      } else act.to = { x: 76, y: 270 };
      for (let i = 0; i < 4; i++) step(dt, [act, {}]); // four times as fast
    };
  });
  await page.waitForFunction(() => __paddleBall.state === 'over', null, { timeout: 90000 }).catch(() => { throw new Error('the match never ended'); });
  await sleep(300);
  const text = (await page.locator('.kit-overlay:not([hidden]) .kit-panel').innerText()).replace(/\n+/g, ' | ');
  console.log('tennis, tiebreak vs normal:', text.slice(0, 110));
  const [l, r] = await page.evaluate(() => __paddleBall.match.points);
  check(Math.max(l, r) >= 7 && Math.abs(l - r) >= 2 && text.includes(`${l} – ${r}`), `an odd result: ${l}-${r}`);
  await shot('result');

  // Two players: each side has its own keys, and the picture of the menu goes with the choice.
  await page.getByRole('radio', { name: '2 Players' }).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await sleep(700);
  const was = await page.evaluate(() => __paddleBall.match.players.map((p) => p.y));
  await page.evaluate(() => { __paddleBall.match.phase = 'rally'; Object.assign(__paddleBall.match.ball, { x: 480, y: 270, z: 200, vx: 0, vy: 0, vz: 100, by: 0, bounces: 0, live: true }); });
  await page.keyboard.down('KeyS');
  await page.keyboard.down('ArrowUp');
  await sleep(300);
  await page.keyboard.up('KeyS');
  await page.keyboard.up('ArrowUp');
  const now = await page.evaluate(() => __paddleBall.match.players.map((p) => p.y));
  check(now[0] > was[0] + 15 && now[1] < was[1] - 15, `two players do not have their own keys: ${JSON.stringify([was, now])}`);

  // Pause stops the clock, and the look can't be swapped in the middle of a match.
  await page.keyboard.press('Escape');
  const t = await page.evaluate(() => JSON.stringify(__paddleBall.match.ball));
  await sleep(200);
  check((await page.evaluate(() => JSON.stringify(__paddleBall.match.ball))) === t, 'the ball moves while paused');
  check((await page.getByRole('radiogroup', { name: 'Look' }).count()) === 0, 'the pause menu offers the other game');
  await page.getByRole('button', { name: 'Resume' }).click();
}, { query: '?debug' });
