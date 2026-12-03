const { run, sleep } = require('./harness.cjs');
run('tr-ui', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/trundlers'));
  await page.waitForSelector('.kit-overlay:not([hidden]) .tr-levels');
  await shot('levels');
  console.log('locked at start:', await page.locator('.tr-level:disabled').count());
  // Level 2 via debug unlock, then the real intro and mouse play.
  await page.evaluate(() => window.__trundlers.startLevel(1));
  await sleep(200);
  console.log('skills enabled:', await page.locator('.tr-skill:not(:disabled)').allInnerTexts());
  // Wait for trundler 0 to walk past x=400, then click it with the Digger selected (key 7).
  await page.keyboard.press('7');
  await page.waitForFunction(() => {
    const w = window.__trundlers.walkers.find((x) => x.id === 0);
    return w && w.state === 'walking' && w.x > 380;
  }, null, { timeout: 20000 });
  await shot('before-click');
  const p = await page.evaluate(() => {
    const w = window.__trundlers.walkers.find((x) => x.id === 0);
    return window.__trundlers.toScreen(w.x + w.dir * 2, w.y - 8);
  });
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
  await sleep(100);
  console.log('after click:', JSON.stringify(await page.evaluate(() => {
    const w = window.__trundlers.walkers.find((x) => x.id === 0);
    return { state: w.state, x: w.x };
  })), '| digger count:', await page.locator('.tr-skill', { hasText: 'Digger' }).locator('.tr-skill__count').innerText());
  await sleep(1500);
  await shot('digging');
  // Pause, fast forward, rate.
  await page.keyboard.press('KeyP');
  const t0 = await page.evaluate(() => window.__trundlers.walkers.map((w) => w.y).join());
  await sleep(400);
  const t1 = await page.evaluate(() => window.__trundlers.walkers.map((w) => w.y).join());
  console.log('paused freezes walkers:', t0 === t1);
  await shot('paused');
  await page.keyboard.press('KeyP');
  await page.keyboard.press('KeyF');
  await page.keyboard.press('Equal');
  console.log('rate shown:', await page.locator('.tr-rate__value').innerText(), '| fast on:', await page.locator('.tr-ctrl.is-on').count() > 0);
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=home', { timeout: 60000 });
  await shot('result');
  console.log('result:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));
  // Wide level: scroll with arrows and the minimap; pop-all ends it.
  await page.evaluate(() => window.__trundlers.startLevel(7));
  await sleep(300);
  const c0 = await page.evaluate(() => window.__trundlers.camX);
  await page.keyboard.down('ArrowRight');
  await sleep(500);
  await page.keyboard.up('ArrowRight');
  const c1 = await page.evaluate(() => window.__trundlers.camX);
  console.log('arrow scroll:', Math.round(c0), '->', Math.round(c1));
  await sleep(4000);
  await shot('grand-tour');
  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyN');
  await sleep(300);
  await shot('popping');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=home', { timeout: 30000 });
  console.log('after pop-all:', (await page.locator('.kit-overlay:not([hidden]) .kit-title').innerText()));
}, { query: '?debug' });
