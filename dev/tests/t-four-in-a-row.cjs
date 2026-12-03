const { run, sleep } = require('./harness.cjs');
run('c4', async (page, { shot }) => {
  const status = () => page.locator('.c4-status').textContent();
  await page.evaluate(() => (location.hash = '/play/four-in-a-row'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(250);
  await shot('start');

  // 2 players: Red stacks column 1 while Yellow plays column 2.
  await page.getByRole('radio', { name: '2 Players' }).click();
  await page.keyboard.press('Enter');
  for (const k of ['1', '2', '1', '2', '1', '2', '1']) { await page.keyboard.press(k); await sleep(500); }
  await sleep(300);
  console.log('2p:', await status(), '| winning discs:', await page.locator('.c4-disc.is-win').count());
  await shot('2p-win');

  // vs Hard computer with a random human: measure think time, expect no human wins.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New match' }).click();
  await page.getByRole('radio', { name: 'Computer', exact: true }).click();
  await page.getByRole('radio', { name: 'Hard' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const results = [];
  let maxThink = 0;
  for (let round = 0; round < 3; round++) {
    for (let guard = 0; guard < 60; guard++) {
      const s = await status();
      if (/wins|Draw/.test(s)) break;
      if (s === 'Your turn') {
        const free = await page.locator('.c4-col:not(:disabled)').count();
        if (!free) { await sleep(100); continue; }
        const discsBefore = await page.locator('.c4-grid .c4-disc').count();
        await page.locator('.c4-col:not(:disabled)').nth(Math.floor(Math.random() * free)).click();
        const t0 = Date.now();
        // wait for the computer's reply (2 more discs) or end of round
        await page.waitForFunction((n) => document.querySelectorAll('.c4-grid .c4-disc').length >= n + 2 || /wins|Draw/.test(document.querySelector('.c4-status').textContent), discsBefore, { timeout: 15000 });
        maxThink = Math.max(maxThink, Date.now() - t0);
      }
      await sleep(80);
    }
    await sleep(500);
    results.push(await status());
    if (round === 0) await shot('cpu');
    await page.getByRole('button', { name: 'Next round' }).click();
    await sleep(900);
  }
  console.log('vs hard:', results.join(' / '), '| slowest reply incl. animation ms:', maxThink);
  if (results.includes('You win!')) throw new Error('random play beat Hard');
});
