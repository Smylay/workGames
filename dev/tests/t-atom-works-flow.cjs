const { run, sleep } = require('./harness.cjs');
const SOL = require('./atom-works-solutions.cjs');
const P = (s) => s.split('').map((c) => (c === '_' ? '' : c));
const arm = (type, q, r, dir, len, prog) => ({ type, q, r, dir, len, prog: P(prog) });

run('aw-flow', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForFunction(() => window.__atomWorks);

  // 1. Expansion rules.
  const cases = [
    ['GRRRDLLLY', 'GRRRDLLLGRRRDLLL', null],
    ['__GRY', '__GRGR', null],
    ['GRXDY', 'GRXDD', null],
    ['GRY_Y', 'GRGRGR', null],
    ['GRYY', 'GRGRGR', null],
    ['GLDRYYY', 'GLDRGLDRGLDRGLDR', null],
    ['GRYYL', null, 'underneath'],
    ['GRYL', null, 'underneath'],
    ['Y', null, 'Nothing to repeat'],
  ];
  const exp = await page.evaluate((cases) => cases.map(([p]) => {
    const r = window.__atomWorks.expandProgram(p.split('').map((c) => (c === '_' ? '' : c)));
    return { ops: r.ops.map((c) => c || '_').join('').replace(/_+$/, ''), problem: r.problem && r.problem.text };
  }), cases);
  let bad = 0;
  cases.forEach(([p, want, problem], i) => {
    const got = exp[i];
    const ok = problem ? got.problem && got.problem.includes(problem) : got.ops === want.replace(/_/g, '_') && !got.problem;
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} expand ${p.padEnd(10)} -> ${got.ops}${got.problem ? `  (${got.problem})` : ''}`);
  });

  // 2. Repeat in a real solution: Hydrogen Pair with arm 1 written as GRRRDLLL + Y.
  const h2 = JSON.parse(JSON.stringify(SOL.h2));
  h2.arms[0].prog = P('GRRRDLLLY');
  const r1 = await page.evaluate((s) => (window.__atomWorks.load('h2', s), window.__atomWorks.run(400)), h2);
  console.log('h2 with repeat:', JSON.stringify({ done: r1.done, cycle: r1.cycle }), '(reference: 73 cycles)');

  // 3. Waits: a hand-off between two arms on First Delivery, synced by W and V instead of timing.
  const relay = (aProg) => ({ arms: [arm('arm', 2, 4, 3, 1, aProg), arm('arm', 4, 4, 3, 1, 'WGRRRDLLL')] });
  for (const aProg of ['GRRRDVLLL', '__GRRRDVLLL', '_____GRRRDVLLL']) {
    const r = await page.evaluate((s) => (window.__atomWorks.load('delivery', s), window.__atomWorks.run(600)), relay(aProg));
    console.log(`hand-off, feeder ${aProg.padEnd(15)} ->`, JSON.stringify({ done: r.done, cycle: r.cycle, crash: r.crash && r.crash.text }));
  }
  // Same machine without the waits breaks as soon as the feeder's timing changes.
  const noWait = { arms: [arm('arm', 2, 4, 3, 1, '__GRRRDLLL'), arm('arm', 4, 4, 3, 1, '____GRRRDLLL')] };
  const r2 = await page.evaluate((s) => (window.__atomWorks.load('delivery', s), window.__atomWorks.run(600)), noWait);
  console.log('hand-off without waits, shifted timing ->', JSON.stringify({ done: r2.done, crash: r2.crash && r2.crash.text, produced: r2.produced }));
  // Deadlock: an arm waiting for an atom that never comes.
  const r3 = await page.evaluate(() => {
    window.__atomWorks.load('delivery', { arms: [{ type: 'arm', q: 6, r: 6, dir: 0, len: 1, prog: ['W', 'G'] }] });
    return window.__atomWorks.run(50);
  });
  console.log('lone waiter ->', JSON.stringify({ cycle: r3.cycle, crash: r3.crash && r3.crash.text }));
  // Conflicting repeat is refused with a message.
  const r4 = await page.evaluate(() => {
    window.__atomWorks.load('delivery', { arms: [{ type: 'arm', q: 3, r: 4, dir: 3, len: 2, prog: ['G', 'R', 'Y', 'L'] }] });
    return window.__atomWorks.run(50);
  });
  console.log('conflict run ->', JSON.stringify(r4));

  // 4. UI: type a repeat, see ghost cells, conflicts, waiting highlight.
  await page.evaluate(() => window.__atomWorks.load('delivery', { arms: [] }));
  await page.waitForSelector('.kit-overlay:not([hidden])', { state: 'detached' }).catch(() => {});
  await page.evaluate((s) => window.__atomWorks.load('delivery', s), relay('GRRRDVLLL'));
  await sleep(150);
  // Arm 1: add a repeat after its program by typing.
  await page.locator('.aw-row:not(.aw-row--head)').nth(0).locator('.aw-cell').nth(9).click();
  await page.keyboard.press('KeyY');
  console.log('ghost cells shown:', await page.locator('.aw-row:not(.aw-row--head)').nth(0).locator('.aw-cell.is-ghost').count());
  await shot('repeat-ghosts');
  // Put a real instruction under the repeat: conflict highlighted and Run refused.
  await page.locator('.aw-row:not(.aw-row--head)').nth(0).locator('.aw-cell').nth(12).click();
  await page.keyboard.press('KeyR');
  console.log('conflict cells:', await page.locator('.aw-cell.is-conflict').count());
  await page.getByRole('button', { name: 'Run' }).click();
  console.log('status after Run:', (await page.locator('.aw-status').innerText()).replace(/\s+/g, ' '));
  await shot('repeat-conflict');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  // Run the hand-off and catch arm 2 waiting.
  await page.getByRole('button', { name: 'Step ▶' }).click();
  await sleep(500);
  await page.getByRole('button', { name: 'Step ▶' }).click();
  await sleep(500);
  console.log('waiting cells while arm 2 waits:', await page.locator('.aw-cell.is-waiting').count());
  await shot('waiting');
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Puzzle solved');
  console.log('UI hand-off solved:', (await page.locator('.kit-overlay:not([hidden]) .kit-stats').innerText()).replace(/\s+/g, ' '));
  if (bad) throw new Error(bad + ' expansion cases wrong');
}, { query: '?debug' });
