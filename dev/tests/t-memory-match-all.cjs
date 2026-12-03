const { run, sleep } = require('./harness.cjs');
run('memory-all', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/memory-match'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: /Large/ }).click();
  await page.keyboard.press('Enter');
  await sleep(200);
  // Flip every card face up visually (test only) to check all 12 icons are legible.
  await page.locator('.mm-card').evaluateAll((els) => els.forEach((e, i) => i % 2 === 0 && e.classList.add('is-up')));
  await sleep(500);
  await shot('icons');
});
