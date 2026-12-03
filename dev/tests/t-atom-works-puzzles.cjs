const { run } = require('./harness.cjs');
const SOLUTIONS = require('./atom-works-solutions.cjs');
const only = process.argv[2];

run(
  'aw-hex',
  async (page) => {
    await page.evaluate(() => (location.hash = '/play/atom-works'));
    await page.waitForFunction(() => window.__atomWorks);
    let failed = 0;
    for (const [id, sol] of Object.entries(SOLUTIONS)) {
      if (only && id !== only) continue;
      const r = await page.evaluate(
        ([id, sol]) => {
          window.__atomWorks.load(id, sol);
          const kept = window.__atomWorks.design;
          const res = window.__atomWorks.run(800);
          return { res, kept: `${kept.arms.length}a/${kept.glyphs.length}g/${kept.tracks.length}t` };
        },
        [id, sol],
      );
      const ok = r.res.done;
      if (!ok) failed++;
      console.log(`${ok ? 'ok ' : 'BAD'} ${id.padEnd(13)} ${JSON.stringify(r.res)} parts ${r.kept}`);
      if (!ok || only) {
        const tr = await page.evaluate(([id, sol]) => (window.__atomWorks.load(id, sol), window.__atomWorks.trace(40)), [id, sol]);
        for (const line of tr) console.log('    ', line);
      }
    }
    if (failed) throw new Error(`${failed} puzzles not solved`);
  },
  { query: '?debug' },
);
