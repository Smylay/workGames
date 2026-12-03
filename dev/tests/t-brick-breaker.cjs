const { run, sleep } = require('./harness.cjs');
run('bricks', async (page, { shot }) => {
  const S = () => page.evaluate(() => { const B = window.__brickBreaker; return { state: B.state, balls: B.balls.map((b) => ({ x: b.x, y: b.y, vy: b.vy })), drops: B.drops.map((d) => ({ x: d.x, y: d.y, kind: d.kind })), bricks: B.bricks.length, lives: B.lives, level: B.level, score: B.score, px: B.paddleX }; });
  const toScreen = (x, y) => page.evaluate(([x, y]) => window.__brickBreaker.toScreen(x, y), [x, y]);
  await page.evaluate(() => (location.hash = '/play/brick-breaker'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.keyboard.press('Enter');
  await sleep(300);
  const s0 = await S();
  console.log('start: bricks', s0.bricks, 'lives', s0.lives, 'state', s0.state);
  await page.keyboard.press('Space');
  // Autopilot: keep the paddle under the lowest falling ball; grab capsules when safe.
  const t0 = Date.now();
  let aim = 0, caught = 0, seenDrops = 0, lastDrops = 0, levelsSeen = new Set([0]);
  while (Date.now() - t0 < 150000) {
    const s = await S();
    if (s.state === 'over') break;
    if (s.state === 'ready') await page.keyboard.press('Space');
    levelsSeen.add(s.level);
    const falling = s.balls.filter((b) => b.vy > 0).sort((a, b) => b.y - a.y)[0];
    // Hit off-centre (varies per bounce) so the ball sprays across the bricks like a player would.
    if (!falling) aim = (Math.random() - 0.5) * 70;
    let target = falling ? falling.x + aim : s.balls[0] ? s.balls[0].x : 440;
    const drop = s.drops.sort((a, b) => b.y - a.y)[0];
    if (drop && (!falling || falling.y < 300)) target = drop.x;
    if (s.drops.length > lastDrops) seenDrops += s.drops.length - lastDrops;
    lastDrops = s.drops.length;
    const p = await toScreen(target, 560);
    await page.mouse.move(p.x, p.y);
    if (Date.now() - t0 > 5000 && Date.now() - t0 < 5200) await shot('play');
    await sleep(15);
  }
  const s1 = await S();
  console.log(`after ${Math.round((Date.now() - t0) / 1000)}s autopilot: bricks ${s0.bricks} -> ${s1.bricks}, score ${s1.score}, lives ${s1.lives}, levels reached ${[...levelsSeen].map((l) => l + 1).join(',')}, capsules dropped ~${seenDrops}`);
  await shot('later');
  // Stop tracking: lose remaining balls → game over.
  await page.mouse.move(10, 10);
  const t1 = Date.now();
  while (Date.now() - t1 < 60000) {
    const s = await S();
    if (s.state === 'over') break;
    if (s.state === 'ready') await page.keyboard.press('Space');
    const p = await toScreen(s.balls[0] && s.balls[0].x < 440 ? 820 : 60, 560);
    await page.mouse.move(p.x, p.y);
    await sleep(100);
  }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 5000 });
  console.log('game over:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('over');
}, { query: '?debug' });
