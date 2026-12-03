const { run, sleep } = require('./harness.cjs');

run('snake', async (page, { shot }) => {
  const overlayText = () => page.locator('.kit-overlay:not([hidden]) .kit-panel').innerText().catch(() => '(hidden)');
  await page.evaluate(() => (location.hash = '/play/snake'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(300);
  await shot('menu');

  // Normal speed, solid walls: heading right from x=6 hits the wall after 22 moves (~2.4s + 0.5s delay).
  await page.keyboard.press('Enter');
  await sleep(150);
  await page.keyboard.press('ArrowLeft'); // reversing must be ignored
  await sleep(900);
  await shot('playing');
  if (await page.locator('.kit-overlay:not([hidden])').count()) throw new Error('died from reverse key');
  await page.keyboard.press('Escape');
  await sleep(100);
  console.log('paused overlay:', (await overlayText()).split('\n')[0]);
  await sleep(600);
  await page.keyboard.press('Escape'); // resume with Esc
  await sleep(100);
  console.log('resumed:', (await page.locator('.kit-overlay[hidden]').count()) === 1);
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 6000 });
  console.log('game over:', (await overlayText()).replace(/\n+/g, ' | '));
  await shot('over');

  // Wrap mode: keep moving right for 4s without dying.
  await page.getByRole('radio', { name: 'Wrap around' }).click();
  await page.getByRole('radio', { name: 'Fast' }).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await sleep(1200);
  await page.keyboard.press('ArrowDown');
  await sleep(120);
  await page.keyboard.press('ArrowRight');
  await sleep(2500);
  await shot('wrap');
  console.log('alive in wrap mode:', (await page.locator('.kit-overlay[hidden]').count()) === 1);
  // Prefs remembered.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/snake'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  console.log('remembered:', await page.locator('[aria-checked="true"]').allInnerTexts());
});
