const { run, sleep } = require('./harness.cjs');
run('ttt', async (page, { shot }) => {
  const status = () => page.locator('.ttt-status').textContent();
  await page.evaluate(() => (location.hash = '/play/tic-tac-toe'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(250);
  await shot('start');

  // 2 players: X wins top row with keys 1,4,2,5,3.
  await page.getByRole('radio', { name: '2 Players' }).click();
  await page.keyboard.press('Enter');
  for (const k of ['1', '4', '2', '5', '3']) { await page.keyboard.press(k); await sleep(60); }
  await sleep(600);
  console.log('2p result:', await status());
  await shot('2p-win');
  await page.keyboard.press('Enter'); // next round, O starts
  await sleep(100);
  console.log('next round status:', await status());

  // vs unbeatable computer: human plays random legal moves for 6 rounds, must never win.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New match' }).click();
  await page.getByRole('radio', { name: 'Computer', exact: true }).click();
  await page.getByRole('radio', { name: 'Unbeatable' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const results = [];
  for (let round = 0; round < 6; round++) {
    for (let guard = 0; guard < 20; guard++) {
      const s = await status();
      if (/win|Draw/.test(s)) break;
      if (s === 'Your turn') {
        const free = await page.locator('.ttt-cell:not(:disabled)').count();
        if (free) await page.locator('.ttt-cell:not(:disabled)').nth(Math.floor(Math.random() * free)).click();
      }
      await sleep(250);
    }
    await sleep(600);
    results.push(await status());
    if (round === 0) await shot('cpu-end');
    await page.getByRole('button', { name: 'Next round' }).click();
    await sleep(700);
  }
  console.log('vs unbeatable:', results.join(' / '));
  console.log('scores:', (await page.locator('.ttt-score__value').allInnerTexts()).join(' '));
  if (results.some((r) => r === 'You win!')) throw new Error('human beat the unbeatable computer');
});
