const { run, sleep } = require('./harness.cjs');
run('lab-near', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForFunction(() => window.__atomWorks);
  for (const code of ['indigo-tundra-635~7~3~4~a~7', 's220~16~1~4~m~4', 'copper-moth~10~4~3~f~4']) {
    await page.evaluate((c) => window.__atomWorks.loadLab(window.__atomWorks.parseLabCode(c)), code);
    await sleep(250);
    await shot(code.split('~')[0]);
  }
  await page.evaluate(() => window.__atomWorks.showLab(window.__atomWorks.parseLabCode('s220~16~1~4~m~4')));
  await sleep(250);
  await shot('lab-form');
}, { query: '?debug' });
