const { run, sleep } = require('./harness.cjs');
const KEY = 'workgames:game:number-merge:game';

run('merge', async (page, { shot }) => {
  const readBoard = () =>
    page.locator('.nm-tile:not(.is-leaving)').evaluateAll((els) => {
      const n = Number(getComputedStyle(document.querySelector('.nm-board')).getPropertyValue('--n'));
      const b = Array.from({ length: n }, () => Array(n).fill(0));
      for (const e of els) b[Number(e.style.getPropertyValue('--r'))][Number(e.style.getPropertyValue('--c'))] = Number(e.textContent);
      return b.map((r) => r.join(' ')).join(' / ');
    });
  const score = () => page.locator('.kit-hud__value').first().textContent();
  const open = async (state) => {
    await page.evaluate(() => { location.hash = '/'; });
    await page.waitForSelector('.hero');
    await page.evaluate(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [KEY, state]);
    await page.evaluate(() => (location.hash = '/play/number-merge'));
    await page.waitForSelector('.nm-tile');
    await sleep(300);
  };

  // Fresh start.
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  await page.evaluate(() => (location.hash = '/play/number-merge'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.keyboard.press('Enter');
  await sleep(300);
  console.log('fresh tiles:', await page.locator('.nm-tile').count());

  // Merge rules: each tile merges once per move.
  await page.evaluate(() => { location.hash = '/'; });
  await open({ size: 4, score: 0, won: false, cells: [[2, 2, 4, 4], [0, 0, 0, 0], [2, 0, 2, 0], [4, 4, 4, 4]] });
  await page.evaluate(() => { Math.random = () => 0.999; }); // spawn 4s in the last free cell
  await page.keyboard.press('ArrowLeft');
  await sleep(400);
  console.log('after left:', await readBoard(), '| score', await score(), '(expect rows 4 8 / … / 4 / 8 8, score 32)');
  await shot('merged');
  await page.keyboard.press('u');
  await sleep(300);
  console.log('after undo:', await readBoard(), '| score', await score());

  // Reaching 2048.
  await open({ size: 4, score: 5000, won: false, cells: [[1024, 1024, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] });
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Keep going', { timeout: 3000 });
  console.log('win overlay:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('win');
  await page.getByRole('button', { name: 'Keep going' }).click();

  // Game over: the only move leaves a dead board (spawn forced to a 4 in the one free cell).
  await open({ size: 4, score: 100, won: true, cells: [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [16, 32, 64, 0]] });
  await page.evaluate(() => { Math.random = () => 0.95; });
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 3000 });
  console.log('game over:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  console.log('saved game cleared:', await page.evaluate((k) => localStorage.getItem(k) === null, KEY));

  // Persistence: play a move, leave, come back.
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.keyboard.press('ArrowUp');
  await sleep(250);
  const before = await readBoard();
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/number-merge'));
  await page.waitForSelector('.nm-tile');
  await sleep(400);
  console.log('restored same board:', (await readBoard()) === before, '|', await page.locator('.nm-status').textContent());
  await shot('restored');
});
