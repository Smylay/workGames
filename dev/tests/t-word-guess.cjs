const { run, sleep } = require('./harness.cjs');
const P = 'workgames:game:word-guess:';
run('wordguess', async (page, { shot }) => {
  const type = async (w) => { for (const c of w) await page.keyboard.press(`Key${c.toUpperCase()}`); await page.keyboard.press('Enter'); };
  const rowStatus = (r) => page.locator('.wg-row').nth(r).locator('.wg-tile').evaluateAll((ts) => ts.map((t) => (t.className.match(/is-(correct|present|absent)/) || [, '?'])[1]).join(' '));
  await page.evaluate((p) => { for (const k of Object.keys(localStorage)) if (k.startsWith(p)) localStorage.removeItem(k); }, P);
  await page.evaluate(() => (location.hash = '/play/word-guess'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(300);
  await shot('menu');

  // Daily: invalid word, then the real answer.
  await page.getByRole('button', { name: 'Daily word' }).click();
  await type('qzxjk');
  await sleep(200);
  console.log('invalid word toast:', await page.locator('.kit-toast').first().textContent());
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
  const answer = await page.evaluate(() => {
    const A = WorkGames.wordGuessWords.answers.split(' ');
    const d = new Date();
    const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    return A[(day * 7919 + 13) % A.length];
  });
  await type('crane');
  await sleep(1700);
  console.log('crane vs', answer, '→', await rowStatus(0));
  await shot('daily-row1');
  await type(answer);
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Copy result', { timeout: 8000 });
  console.log('daily win:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | ').slice(0, 160));
  await shot('daily-win');
  await page.getByRole('button', { name: 'Copy result' }).click();
  await sleep(200);
  console.log('copy toast:', await page.locator('.kit-toast').last().textContent());

  // Practice with a planted answer to check duplicate-letter scoring.
  await page.evaluate((p) => localStorage.setItem(p + 'practice', JSON.stringify({ answer: 'speed', guesses: [], done: false, won: false })), P);
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/word-guess'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('button', { name: 'Practice' }).click();
  await type('erase');
  await sleep(1700);
  await type('geese');
  await sleep(1700);
  console.log('erase vs speed:', await rowStatus(0), '(expect present absent absent present present)');
  console.log('geese vs speed:', await rowStatus(1), '(expect absent present correct present absent)');
  console.log('key colours e/s/r:', await page.evaluate(() => ['e', 's', 'r'].map((c) => document.querySelector(`.wg-key[aria-label="${c}"]`).className.split(' ')[1]).join(' ')));

  // Leave mid-game and come back: progress kept.
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/word-guess'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('button', { name: 'Practice' }).click();
  await sleep(200);
  console.log('resumed rows:', await page.locator('.wg-row').nth(1).innerText().then((t) => t.replace(/\s+/g, '')));
  await shot('practice');

  // Lose: four more wrong words.
  for (const w of ['plant', 'mouth', 'brick', 'fuzzy']) { await type(w); await sleep(1700); }
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=New word', { timeout: 8000 });
  console.log('loss:', (await page.locator('.kit-panel').innerText()).split('\n').slice(0, 2).join(' | '));
  await shot('loss');
});
