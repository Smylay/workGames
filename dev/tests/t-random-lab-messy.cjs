const { run, sleep } = require('./harness.cjs');
run('lab3', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
  await page.locator('.aw-list__item--lab').click();
  await page.locator('.aw-lab__code').fill('copper-moth~14~5~4~m~6');
  await sleep(150);
  await shot('settings-messy');
  await page.getByRole('button', { name: 'Build it' }).click();
  await sleep(300);
  await shot('built-messy');
  console.log('title:', await page.locator('.aw-title').innerText(), '|', await page.locator('.aw-text').innerText());
  // Old campaign still fine at a small window.
  await page.setViewportSize({ width: 1024, height: 640 });
  await sleep(300);
  await shot('built-messy-small');
}, { query: '?debug' });
