const { run } = require('./harness.cjs');
const only = process.argv[2] != null ? Number(process.argv[2]) : null;

// One scripted solution per level: [{ id, skill, when: { x, dir, tick } }].
const climbGlide = [0, 1, 2, 3, 4, 5].flatMap((id) => [{ id, skill: 'climber' }, { id, skill: 'glider' }]);
const SCRIPTS = [
  [],
  [{ id: 0, skill: 'digger', when: { x: 400 } }],
  [{ id: 0, skill: 'bridger', when: { x: 512, dir: 1 } }],
  [{ id: 0, skill: 'tunneler', when: { x: 548, dir: 1 } }],
  climbGlide,
  [{ id: 0, skill: 'stopper', when: { x: 600, dir: 1 } }, { id: 1, skill: 'digger', when: { x: 420, dir: -1 } }],
  [{ id: 0, skill: 'popper', when: { x: 300 } }],
  [
    { id: 0, skill: 'bridger', when: { x: 492, dir: 1 } },
    { id: 0, skill: 'tunneler', when: { x: 768, dir: 1 } },
    { id: 0, skill: 'digger', when: { x: 950, dir: 1 } },
  ],
];

run('tr', async (page) => {
  await page.evaluate(() => (location.hash = '/play/trundlers'));
  await page.waitForFunction(() => window.__trundlers);
  let fails = 0;
  for (let i = 0; i < SCRIPTS.length; i++) {
    if (only != null && i !== only) continue;
    const r = await page.evaluate(([i, s]) => window.__trundlers.runScript(i, s), [i, SCRIPTS[i]]);
    if (!r.won) fails++;
    console.log(`${r.won ? 'ok ' : 'BAD'} level ${i + 1}`, JSON.stringify(r));
  }
  // Doing nothing must fail every level that needs jobs.
  for (let i = 1; i < SCRIPTS.length; i++) {
    if (only != null && i !== only) continue;
    const r = await page.evaluate((i) => window.__trundlers.runScript(i, []), i);
    if (r.won) {
      fails++;
      console.log(`BAD level ${i + 1} can be won with no jobs:`, JSON.stringify(r));
    }
  }
  if (fails) throw new Error(fails + ' problems');
}, { query: '?debug' });
