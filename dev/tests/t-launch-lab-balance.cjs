const { run } = require('./harness.cjs');
run('ll-balance', async (page) => {
  await page.evaluate(() => (location.hash = '/play/launch-lab'));
  await page.waitForFunction(() => window.__launchLab);
  const out = await page.evaluate(() => {
    const L = window.__launchLab;
    const ids = Object.keys(L.UPGRADES);
    const progressions = [];
    for (let p = 0; p < 3; p++) {
      const levels = Object.fromEntries(ids.map((id) => [id, 0]));
      let cash = 0;
      let runs = 0;
      let since = 0;
      const gaps = [];
      const log = [];
      while (runs < 400) {
        const r = L.simulate(levels);
        runs++;
        since++;
        cash += r.earned;
        if (runs % 10 === 1) log.push('run ' + runs + ': ' + r.distance + 'm h' + r.height + ' earned ' + r.earned + ' total-levels ' + Object.values(levels).reduce((a, b) => a + b, 0));
        // Buy the cheapest affordable upgrade (at most one per run, like a cautious player).
        const options = ids.filter((id) => levels[id] < L.MAX_LEVEL).map((id) => [id, L.costOf(id, levels[id])]).sort((a, b) => a[1] - b[1]);
        if (!options.length) break;
        if (cash >= options[0][1]) {
          cash -= options[0][1];
          levels[options[0][0]] += 1;
          gaps.push(since);
          since = 0;
        }
      }
      progressions.push({ runs, upgrades: gaps.length, gaps: gaps.join(' '), log });
    }
    return progressions;
  });
  for (const p of out) {
    console.log('runs ' + p.runs + ', upgrades bought ' + p.upgrades);
    console.log('  runs per upgrade:', p.gaps);
    for (const l of p.log) console.log('   ', l);
  }
}, { query: '?debug' });
