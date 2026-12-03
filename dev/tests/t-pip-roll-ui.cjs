const { run, sleep } = require('./harness.cjs');
run('pr-ui', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/pip-roll'));
  await page.waitForSelector('.kit-overlay:not([hidden]) .pr-levels');
  await shot('levels');
  console.log('locked at start:', await page.locator('.pr-level:disabled').count());
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await sleep(300);
  // Roll right with the keyboard and jump.
  await page.keyboard.down('ArrowRight');
  await sleep(1200);
  await shot('rolling');
  await page.keyboard.press('Space');
  await sleep(250);
  await shot('jump');
  const b1 = await page.evaluate(() => ({ x: Math.round(window.__pipRoll.ball.x), y: Math.round(window.__pipRoll.ball.y) }));
  console.log('after rolling + jump:', JSON.stringify(b1));
  await page.keyboard.up('ArrowRight');
  // Restart with R (instant respawn).
  await page.keyboard.press('KeyR');
  await sleep(200);
  console.log('after R:', JSON.stringify(await page.evaluate(() => ({ x: Math.round(window.__pipRoll.ball.x), state: window.__pipRoll.state }))));
  // Pause.
  await page.keyboard.press('Escape');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  // Finish level 1 with the bot, then check the win overlay and unlock.
  await page.evaluate(() => window.__pipRoll.autoplay(0, 60));
  await sleep(100);
  console.log('win overlay:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));
  await shot('win');
  await page.getByRole('button', { name: 'Levels' }).click();
  console.log('locked after win:', await page.locator('.pr-level:disabled').count(), '| stars level 1:', await page.locator('.pr-level').first().locator('i.is-on').count());
  // Screenshots of later levels mid-play (bot drives for a few seconds of real time).
  for (const [lv, secs] of [[1, 2.4], [2, 3], [3, 4.4], [4, 4.6], [6, 5.6], [7, 4.2]]) {
    await page.evaluate(([lv, secs]) => {
      const P = window.__pipRoll;
      P.autoplay(lv, secs);
    }, [lv, secs]);
    await sleep(500); // let the camera settle
    await shot(`level${lv + 1}`);
  }
  // A death: walk into the first spikes of level 4.
  await page.evaluate(() => window.__pipRoll.startLevel(3));
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.__pipRoll.state === 'dead', null, { timeout: 10000 });
  await page.keyboard.up('ArrowRight');
  await sleep(200);
  await shot('death');
  await sleep(1000);
  console.log('respawned:', await page.evaluate(() => window.__pipRoll.state));
}, { query: '?debug' });
