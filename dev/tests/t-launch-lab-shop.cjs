const { run, sleep } = require('./harness.cjs');
run('ll2', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/launch-lab'));
  await page.waitForSelector('.kit-overlay:not([hidden]) .ll-shop');
  await shot('shop-fresh');
  console.log('shop items:', (await page.locator('.ll-item').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).join(' | '));
  // Give money and buy one cannon level through the UI.
  await page.evaluate(() => {
    window.__launchLab.save.cash = 1000;
  });
  await page.locator('.kit-btn', { hasText: 'Launch' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Give up this run' }).click();
  await page.waitForSelector('.kit-overlay:not([hidden]) .ll-shop');
  await page.locator('.ll-item', { hasText: 'Cannon' }).click();
  console.log('after buying cannon:', await page.evaluate(() => JSON.stringify({ cash: window.__launchLab.save.cash, levels: window.__launchLab.save.levels })));
  // Max everything and fly for real.
  await page.evaluate(() => {
    const s = window.__launchLab.save;
    s.levels = { cannon: 6, aero: 6, boost: 6, bounce: 6, jetpack: 6, shield: 3, luck: 3 };
  });
  await page.locator('.kit-btn', { hasText: 'Launch' }).click();
  await sleep(200);
  // Aim near 50 degrees and full power by timing presses.
  await page.waitForFunction(() => Math.abs(window.__launchLab.aimAngle - 0.87) < 0.05, null, { timeout: 8000, polling: 5 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__launchLab.power > 0.97, null, { timeout: 8000, polling: 5 });
  await page.keyboard.press('Space');
  await page.keyboard.down('ShiftLeft');
  const seen = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    const d = await page.evaluate(() => ({ y: window.__launchLab.dummy.y, state: window.__launchLab.state, vy: window.__launchLab.dummy.vy }));
    const band = d.y < 480 ? 'low' : d.y < 1440 ? 'clouds' : d.y < 3200 ? 'jet' : 'space';
    if (!seen.has(band) && d.y > 120) {
      seen.add(band);
      await shot(`band-${band}`);
    }
    if (d.vy < 0 && !seen.has('boosted')) {
      seen.add('boosted');
      await page.keyboard.press('Space');
    }
    if (d.state !== 'flying') break;
    await sleep(120);
  }
  await page.keyboard.up('ShiftLeft');
  console.log('bands seen:', [...seen].join(','));
  await page.waitForSelector('.kit-overlay:not([hidden]) .ll-shop', { timeout: 120000 });
  await shot('results');
  console.log('results:', (await page.locator('.kit-overlay:not([hidden]) .kit-stats').innerText()).replace(/\s+/g, ' '), '|', await page.locator('.kit-overlay:not([hidden]) .kit-title').innerText());
}, { query: '?debug' });
