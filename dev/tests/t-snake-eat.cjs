const { run, sleep } = require('./harness.cjs');
run('snake-eat', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/snake'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  // Snake starts at x=4..6, y=8 heading right. Free cell (10,8) is the 231st free cell of 445.
  await page.evaluate(() => { Math.random = () => 231.5 / 445; });
  await page.getByRole('radio', { name: 'Solid walls' }).click();
  await page.getByRole('radio', { name: 'Normal' }).click();
  await page.keyboard.press('Enter');
  await sleep(1200);
  const score = await page.locator('.kit-hud__value').first().textContent();
  console.log('score after reaching apple:', score);
  await shot('eat');
  if (score !== '1') throw new Error('expected score 1');
});
