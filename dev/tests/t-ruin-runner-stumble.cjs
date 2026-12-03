const { run, sleep } = require('./harness.cjs');
run('rr2', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/ruin-runner'));
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ruin Runner');
  await page.evaluate(() => {
    const R = window.__ruinRunner;
    R.start();
    for (const s of R.segments) s.obstacles = s.obstacles.filter((o) => o.kind === 'rubble' || o.kind === 'beam');
    const seg = R.segments[0];
    seg.obstacles = [{ kind: 'rubble', s: 14, lanes: [1], len: 1, hit: false }];
  });
  await page.waitForFunction(() => window.__ruinRunner.run.chase < 0.1 && window.__ruinRunner.run.lastStumble > 0, null, { timeout: 10000 });
  await sleep(250);
  await shot('stumble');
  // Sprint power-up look and HUD badge.
  await page.evaluate(() => (window.__ruinRunner.run.power.boost = 5));
  await sleep(600);
  await shot('sprint');
  console.log('powers shown:', await page.locator('.rr-power').allInnerTexts());
  // Phone-size viewport layout check happens implicitly via resize.
  await page.setViewportSize({ width: 900, height: 600 });
  await sleep(400);
  await shot('small');
}, { query: '?debug' });
