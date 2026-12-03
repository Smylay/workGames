const { run, sleep } = require('./harness.cjs');
run('home', async (page, { shot }) => {
  await sleep(600);
  await shot('hero');
  await page.mouse.wheel(0, 900);
  await sleep(600);
  await shot('rows');
  await page.evaluate(() => (location.hash = '/play/siege-line'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(300);
  await shot('menu');
});
