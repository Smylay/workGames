const { run, sleep } = require('./harness.cjs');

// BFS solver for 3×3 returning arrow-key directions (tile moves into the gap).
function solve(start) {
  const goal = '123456780';
  const key = start.join('');
  const prev = new Map([[key, null]]);
  const queue = [key];
  while (queue.length) {
    const s = queue.shift();
    if (s === goal) break;
    const g = s.indexOf('0');
    const r = Math.floor(g / 3), c = g % 3;
    // [tile position, key that moves that tile into the gap]
    const opts = [];
    if (c < 2) opts.push([g + 1, 'ArrowLeft']);
    if (c > 0) opts.push([g - 1, 'ArrowRight']);
    if (r < 2) opts.push([g + 3, 'ArrowUp']);
    if (r > 0) opts.push([g - 3, 'ArrowDown']);
    for (const [p, k] of opts) {
      const a = s.split('');
      [a[g], a[p]] = [a[p], a[g]];
      const n = a.join('');
      if (!prev.has(n)) { prev.set(n, [s, k]); queue.push(n); }
    }
  }
  const path = [];
  let cur = goal;
  while (prev.get(cur)) { const [p, k] = prev.get(cur); path.unshift(k); cur = p; }
  return path;
}

run('sliding', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/sliding-puzzle'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: '3 × 3' }).click();
  await page.keyboard.press('Enter');
  await sleep(200);
  await shot('start');
  const readBoard = () =>
    page.locator('.sp-tile').evaluateAll((els) => {
      const b = Array(9).fill(0);
      for (const e of els) b[Number(e.style.getPropertyValue('--row')) * 3 + Number(e.style.getPropertyValue('--col'))] = Number(e.textContent);
      return b;
    });
  const board = await readBoard();
  console.log('board:', board.join(''));
  // Clicking a tile not in line with the gap must not move anything.
  const gap = board.indexOf(0);
  const offLine = board.findIndex((v, i) => v && Math.floor(i / 3) !== Math.floor(gap / 3) && i % 3 !== gap % 3);
  await page.locator('.sp-tile', { hasText: String(board[offLine]) }).first().click();
  console.log('off-line click ignored:', (await readBoard()).join('') === board.join(''));
  const path = solve(board);
  console.log('solution length:', path.length);
  for (const k of path) { await page.keyboard.press(k); await sleep(20); }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 4000 });
  console.log('result:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('solved');

  // 4×4: click a tile in the gap's row to slide multiple tiles at once.
  await page.getByRole('radio', { name: '4 × 4' }).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await sleep(200);
  const b4 = await page.locator('.sp-tile').evaluateAll((els) => {
    const b = Array(16).fill(0);
    for (const e of els) b[Number(e.style.getPropertyValue('--row')) * 4 + Number(e.style.getPropertyValue('--col'))] = Number(e.textContent);
    return b;
  });
  const g4 = b4.indexOf(0);
  const rowStart = Math.floor(g4 / 4) * 4;
  const far = g4 % 4 >= 2 ? rowStart : rowStart + 3; // the far end of the row
  await page.locator('.sp-tile').filter({ hasText: new RegExp(`^${b4[far]}$`) }).click();
  await sleep(200);
  console.log('multi-slide moves:', await page.locator('.kit-hud__value').first().textContent(), '(expected', Math.abs((far % 4) - (g4 % 4)) + ')');
  await shot('4x4');
});
