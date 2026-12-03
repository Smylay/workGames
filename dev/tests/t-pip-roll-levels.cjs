const { run } = require('./harness.cjs');
const only = process.argv[2] != null ? Number(process.argv[2]) : null;
run('pr-bot', async (page) => {
  await page.evaluate(() => (location.hash = '/play/pip-roll'));
  await page.waitForFunction(() => window.__pipRoll);
  const n = await page.evaluate(() => window.__pipRoll.LEVELS.length);
  let fails = 0;
  for (let i = 0; i < n; i++) {
    if (only != null && i !== only) continue;
    const r = await page.evaluate((i) => window.__pipRoll.autoplay(i, 150), i);
    if (!r.won) fails++;
    console.log(`${r.won ? 'ok ' : 'BAD'} level ${i + 1}`, JSON.stringify(r));
  }
  if (fails) throw new Error(fails + ' levels not finished by the bot');
}, { query: '?debug' });
