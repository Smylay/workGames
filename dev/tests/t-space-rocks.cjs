const { run, sleep } = require('./harness.cjs');
run('rocks', async (page, { shot }) => {
  const S = () => page.evaluate(() => { const R = window.__spaceRocks; return { state: R.state, ship: R.ship && { x: R.ship.x, y: R.ship.y, a: R.ship.angle, inv: R.ship.invulnerable }, rocks: R.rocks.map((r) => ({ x: r.x, y: r.y, size: r.size })), saucer: !!R.saucer, score: R.score, lives: R.lives, wave: R.wave }; });
  await page.evaluate(() => (location.hash = '/play/space-rocks'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(400);
  await shot('menu');
  await page.keyboard.press('Enter');
  await sleep(200);
  const s0 = await S();
  console.log('start: wave', s0.wave, 'rocks', s0.rocks.length, 'lives', s0.lives);
  // Thrust test.
  await page.keyboard.down('ArrowUp'); await sleep(400); await page.keyboard.up('ArrowUp');
  const moved = await S();
  console.log('thrust moved ship:', Math.round(Math.hypot(moved.ship.x - 480, moved.ship.y - 270)) > 5);
  // Turret autopilot: aim at the nearest rock and keep firing.
  const held = new Set();
  const set = async (k, on) => { if (on && !held.has(k)) { await page.keyboard.down(k); held.add(k); } if (!on && held.has(k)) { await page.keyboard.up(k); held.delete(k); } };
  await set('Space', true);
  const t0 = Date.now();
  let maxWave = 1, sawSaucer = false, sizes = new Set(), shots = 0;
  while (Date.now() - t0 < 120000) {
    const s = await S();
    if (s.state !== 'play') break;
    maxWave = Math.max(maxWave, s.wave);
    sawSaucer = sawSaucer || s.saucer;
    s.rocks.forEach((r) => sizes.add(r.size));
    if (s.ship && s.rocks.length) {
      const near = s.rocks.reduce((a, b) => (Math.hypot(a.x - s.ship.x, a.y - s.ship.y) < Math.hypot(b.x - s.ship.x, b.y - s.ship.y) ? a : b));
      const want = Math.atan2(near.y - s.ship.y, near.x - s.ship.x);
      const err = Math.atan2(Math.sin(want - s.ship.a), Math.cos(want - s.ship.a));
      await set('ArrowRight', err > 0.06);
      await set('ArrowLeft', err < -0.06);
    }
    if (shots === 0 && Date.now() - t0 > 6000) { await shot('play'); shots++; }
    await sleep(20);
  }
  for (const k of held) await page.keyboard.up(k);
  const s1 = await S();
  console.log(`after ${Math.round((Date.now() - t0) / 1000)}s: state ${s1.state}, score ${s1.score}, max wave ${maxWave}, rock sizes seen ${[...sizes].sort().join(',')}, saucer seen ${sawSaucer}, lives ${s1.lives}`);
  if (s1.state === 'play') {
    // Hyperspace check, then let the rocks win.
    const before = await S();
    await page.keyboard.press('h');
    const after = await S();
    console.log('hyperspace moved ship:', before.ship && after.ship ? Math.round(Math.hypot(after.ship.x - before.ship.x, after.ship.y - before.ship.y)) : 'n/a (ship destroyed)');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 120000 });
  }
  await sleep(300);
  console.log('game over:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('over');
}, { query: '?debug' });
