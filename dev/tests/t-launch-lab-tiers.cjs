const { run } = require('./harness.cjs');
run('ll-tiers', async (page) => {
  await page.evaluate(() => (location.hash = '/play/launch-lab'));
  await page.waitForFunction(() => window.__launchLab);
  const out = await page.evaluate(() => {
    const L = window.__launchLab;
    const ids = Object.keys(L.UPGRADES);
    const rows = [];
    for (let lv = 0; lv <= 6; lv++) {
      const levels = Object.fromEntries(ids.map((id) => [id, lv]));
      const samples = Array.from({ length: 12 }, () => L.simulate(levels));
      const avg = (k) => Math.round(samples.reduce((a, r) => a + r[k], 0) / samples.length);
      rows.push({ lv, earned: avg('earned'), distance: avg('distance'), height: avg('height'), t: avg('t') });
    }
    return rows;
  });
  for (const r of out) console.log(JSON.stringify(r));
}, { query: '?debug' });
