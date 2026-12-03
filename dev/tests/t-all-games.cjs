const { run, sleep } = require('./harness.cjs');
run('all', async (page, { shot }) => {
  const ids = await page.evaluate(() => WorkGames.games.map((g) => g.id));
  console.log('registered games:', ids.length);
  for (const id of ids) {
    await page.evaluate((id) => (location.hash = `/play/${id}`), id);
    const ok = await page.waitForSelector('.kit-overlay:not([hidden]), .player__error, .coming-soon', { timeout: 15000 }).then(() => true).catch(() => false);
    const err = await page.locator('.player__error').count();
    const soon = await page.locator('.coming-soon').count();
    console.log(`${id.padEnd(15)} ${ok && !err && !soon ? 'starts' : err ? 'ERROR' : soon ? 'placeholder' : 'no start screen'}`);
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
  }
  await sleep(300);
  await shot('home');
}, { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
