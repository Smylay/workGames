const { run, sleep } = require('./harness.cjs');
run('scramble', async (page, { shot }) => {
  const type = async (w) => { for (const c of w) await page.keyboard.press(`Key${c.toUpperCase()}`); await page.keyboard.press('Enter'); await sleep(80); };
  const hudv = (i) => page.locator('.kit-hud__value').nth(i).textContent();
  await page.evaluate(() => (location.hash = '/play/word-scramble'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('radio', { name: 'Relaxed' }).click();
  await page.keyboard.press('Enter');
  await sleep(200);
  const letters = await page.locator('.ws-tile').allInnerTexts();
  const words = await page.evaluate((ls) => {
    const pool = ls.map((l) => l.toLowerCase());
    const can = (w) => { const p = pool.slice(); for (const c of w) { const i = p.indexOf(c); if (i < 0) return false; p.splice(i, 1); } return true; };
    return WorkGames.wordScrambleWords.dictionary.split(' ').filter((w) => w.length >= 3 && can(w));
  }, letters);
  console.log('rack:', letters.join('').toLowerCase(), '| valid words:', words.length, '| HUD words:', await hudv(1));
  const seven = words.find((w) => w.length === 7);
  const short = words.filter((w) => w.length < 7).slice(0, 5);
  for (const w of short) await type(w);
  console.log('after 5 words score:', await hudv(0), '| words:', await hudv(1));
  await type(short[0]);
  console.log('repeat toast:', await page.locator('.kit-toast').last().textContent());
  // A non-word made from the rack letters (first 3 letters reversed is unlikely to be a word; skip if it is).
  const bogus = letters.slice(0, 4).join('').toLowerCase();
  if (!words.includes(bogus)) { await type(bogus); console.log('non-word toast:', await page.locator('.kit-toast').last().textContent()); }
  await page.keyboard.press('Escape'); // clears any leftover letters
  await type(seven);
  console.log('seven-letter:', seven, '→', await page.locator('.kit-toast').last().textContent(), '| score', await hudv(0));
  await page.keyboard.press('Space');
  await shot('playing');
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again');
  console.log('finish:', (await page.locator('.kit-panel').innerText()).split('\n').slice(0, 6).join(' | '));
  await shot('finish');
  // Timed mode counts down.
  await page.getByRole('radio', { name: '2 minutes' }).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await sleep(2200);
  console.log('timer after ~2s:', await hudv(2), '| finish button hidden:', await page.locator('.ws-finish').isHidden());
});
