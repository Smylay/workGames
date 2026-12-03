const { run, sleep } = require('./harness.cjs');
run('memory', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/memory-match'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: /Medium/ }).click();
  await page.keyboard.press('Enter');
  await sleep(200);
  const icons = await page.locator('.mm-card__front').evaluateAll((els) => els.map((e) => e.dataset.icon));
  console.log('cards:', icons.length);
  const cards = page.locator('.mm-card');

  // Keyboard: focus starts on card 0; ArrowRight then Enter flips card 1.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await sleep(100);
  console.log('card 1 up via keyboard:', await cards.nth(1).evaluate((e) => e.classList.contains('is-up')));
  // Mismatch with card 1.
  const other = icons.findIndex((ic, i) => i !== 1 && ic !== icons[1]);
  await cards.nth(other).click();
  await sleep(450);
  await shot('mismatch');
  await sleep(700);
  console.log('mismatch flipped back:', !(await cards.nth(1).evaluate((e) => e.classList.contains('is-up'))));

  // Solve everything.
  const done = new Set();
  for (let i = 0; i < icons.length; i++) {
    if (done.has(i)) continue;
    const j = icons.findIndex((ic, k) => k !== i && ic === icons[i]);
    await cards.nth(i).click();
    await cards.nth(j).click();
    done.add(i); done.add(j);
    await sleep(60);
    if (done.size === 8) await shot('half');
  }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 3000 });
  await sleep(300);
  console.log('result:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('done');
});
