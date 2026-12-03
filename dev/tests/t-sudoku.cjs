const { run, sleep } = require('./harness.cjs');

function countSolutions(grid, limit = 2) {
  const g = grid.slice(); let count = 0; let first = null;
  const ok = (i, v) => { const r = Math.floor(i / 9), c = i % 9, br = r - r % 3, bc = c - c % 3;
    for (let k = 0; k < 9; k++) { if (g[r * 9 + k] === v || g[k * 9 + c] === v || g[(br + Math.floor(k / 3)) * 9 + bc + k % 3] === v) return false; } return true; };
  (function rec() { const i = g.indexOf(0); if (i < 0) { count++; if (!first) first = g.slice(); return count >= limit; }
    for (let v = 1; v <= 9; v++) if (ok(i, v)) { g[i] = v; if (rec()) return true; g[i] = 0; } return false; })();
  return { count, first };
}

run('sudoku', async (page, { shot }) => {
  const readGrid = () => page.locator('.sd-cell').evaluateAll((els) => els.map((e) => (e.classList.contains('is-given') ? Number(e.textContent) : 0)));
  await page.evaluate(() => localStorage.removeItem('workgames:game:sudoku:game'));
  await page.evaluate(() => (location.hash = '/play/sudoku'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: 'Easy' }).click();
  let t0 = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sd-cell.is-given');
  console.log('easy generated in ms:', Date.now() - t0);
  const puzzle = await readGrid();
  const givens = puzzle.filter(Boolean).length;
  const { count, first: solution } = countSolutions(puzzle);
  console.log('easy givens:', givens, '| solutions found by independent solver:', count);
  await shot('easy');

  const empty = puzzle.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  const cell = (i) => page.locator(`.sd-cell[data-i="${i}"]`);
  // Notes with Shift+digit.
  await cell(empty[0]).click();
  await page.keyboard.press('Shift+Digit3');
  await page.keyboard.press('Shift+Digit7');
  console.log('notes shown:', (await cell(empty[0]).innerText()).replace(/\s+/g, ''));
  // Conflict: put a digit that already exists in the same row.
  const r = Math.floor(empty[0] / 9);
  const rowGiven = puzzle.slice(r * 9, r * 9 + 9).find(Boolean);
  await page.keyboard.press(`Digit${rowGiven}`);
  console.log('conflict highlighted:', await page.locator('.sd-cell.is-conflict').count() >= 2, '| mistakes:', await page.locator('.kit-hud__value').nth(1).textContent());
  await shot('conflict');
  await page.keyboard.press('KeyZ');
  console.log('undo restored notes:', (await cell(empty[0]).innerText()).replace(/\s+/g, ''));

  // Leave and come back: should offer to continue.
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/sudoku'));
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Continue');
  console.log('resume offered:', (await page.locator('.kit-panel').innerText()).split('\n').slice(0, 2).join(' | '));
  await page.getByRole('button', { name: 'Continue' }).click();
  const resumed = await readGrid();
  console.log('same puzzle after resume:', resumed.join('') === puzzle.join(''));

  // Solve it through the keyboard.
  for (const i of empty) { await cell(i).click(); await page.keyboard.press(`Digit${solution[i]}`); }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=New puzzle', { timeout: 4000 });
  console.log('solved:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('solved');

  // Hard puzzle generation time and uniqueness.
  await page.getByRole('radio', { name: 'Hard' }).click();
  t0 = Date.now();
  await page.getByRole('button', { name: 'New puzzle' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.sd-cell.is-given').length > 0 && document.querySelector('.kit-overlay').hidden);
  console.log('hard generated in ms:', Date.now() - t0);
  const hard = await readGrid();
  console.log('hard givens:', hard.filter(Boolean).length, '| solutions:', countSolutions(hard).count);
  await shot('hard');
});
