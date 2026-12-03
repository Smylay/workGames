const { run, sleep } = require('./harness.cjs');

run(
  'template',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/snake'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await shot('start');
    await page.keyboard.press('Enter'); // primary button focused
    await sleep(100);
    if (await page.locator('.kit-overlay:not([hidden])').count()) throw new Error('overlay still visible after Enter');
    // Move right for a bit.
    await page.keyboard.down('ArrowRight');
    await sleep(400);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await shot('paused');
    await page.getByRole('button', { name: 'Resume' }).click();
    await sleep(100);
    console.log('time hud:', await page.locator('.kit-hud__value').nth(1).textContent());
    // Space must not re-trigger the (hidden) Resume button.
    await page.keyboard.press('Space');
    await sleep(100);
    console.log('overlay hidden after space:', await page.locator('.kit-overlay[hidden]').count() === 1);
    await shot('playing');
    // Leave and make sure the loop stops (no errors after unmount).
    await page.getByRole('button', { name: 'Back to menu' }).first().click({ force: true });
    await page.waitForSelector('.hero');
    await sleep(300);
  },
  { substitute: { file: 'games/_template/game.js', as: 'snake' } },
);
