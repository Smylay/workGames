const { run, sleep } = require('./harness.cjs');

// Mirror of the game's mine placement when Math.random() always returns 0.
function minesFor(cols, rows, count, first) {
  const nb = (i) => { const r = Math.floor(i / cols), c = i % cols, out = []; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const nr = r + dr, nc = c + dc; if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push(nr * cols + nc); } return out; };
  const forbidden = new Set([first, ...nb(first)]);
  const a = [...Array(cols * rows).keys()].filter((i) => !forbidden.has(i));
  for (let i = a.length - 1; i > 0; i--) { const j = 0; [a[i], a[j]] = [a[j], a[i]]; }
  return new Set(a.slice(0, count));
}

run('mines', async (page, { shot }) => {
  const cell = (i) => page.locator(`.mf-cell[data-i="${i}"]`);
  await page.evaluate(() => (location.hash = '/play/mine-field'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: /Easy/ }).click();
  await page.keyboard.press('Enter');
  await page.evaluate(() => { Math.random = () => 0; });

  const first = 40; // centre of 9×9
  const mines = minesFor(9, 9, 10, first);
  await cell(first).click();
  await sleep(100);
  const openCount = await page.locator('.mf-cell.is-open').count();
  console.log('first click safe + flood fill opened:', openCount);

  // Flag a mine with right-click, check HUD.
  const aMine = [...mines][0];
  await cell(aMine).click({ button: 'right' });
  console.log('mines left after one flag:', await page.locator('.kit-hud__value').first().textContent());
  await shot('flag');

  // Clear every safe square (some via chording if possible, rest by clicking).
  for (let i = 0; i < 81; i++) {
    if (mines.has(i)) continue;
    if (await cell(i).evaluate((e) => e.classList.contains('is-open'))) continue;
    await cell(i).click();
    if (await page.locator('.kit-overlay:not([hidden])').count()) break;
  }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 3000 });
  console.log('win:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('won');

  // Lose: new game, then click a mine.
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.evaluate(() => { Math.random = () => 0; });
  await cell(first).click();
  await cell([...mines][3]).click();
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Try again', { timeout: 3000 });
  console.log('lose:', (await page.locator('.kit-panel').innerText()).split('\n').slice(0, 2).join(' | '));
  await page.getByRole('button', { name: 'Look at the board' }).click();
  await shot('lost');

  // Keyboard: new hard game, move with arrows, F flags, Enter digs.
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('radio', { name: /Hard/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await cell(0).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('KeyF');
  console.log('keyboard flag at cell 31:', await cell(31).evaluate((e) => e.classList.contains('is-flag')));
  await page.keyboard.press('KeyF');
  await page.keyboard.press('Enter');
  await sleep(100);
  console.log('keyboard dig opened cells:', await page.locator('.mf-cell.is-open').count());
  await shot('hard');
});
