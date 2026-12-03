const { run, sleep } = require('./harness.cjs');
run('paddle', async (page, { shot }) => {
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
}, { query: '?debug' });
