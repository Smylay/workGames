const { run, sleep } = require('./harness.cjs');
const KEY = 'workgames:game:daily-grind:';
run('grind', async (page, { shot }) => {
  const D = (fn) => page.evaluate(fn);
  await page.evaluate((k) => { for (const x of Object.keys(localStorage)) if (x.startsWith(k)) localStorage.removeItem(x); }, KEY);
  await page.evaluate(() => (location.hash = '/play/daily-grind'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 15; i++) await page.locator('.dg-cup').click();
  console.log('after 15 clicks:', await page.locator('.dg-count').textContent());
  await page.locator('.dg-prod').first().click();
  console.log('intern bought:', await D(() => window.__dailyGrind.s.owned.intern), '| rate:', await page.locator('.dg-rate').textContent());
  await sleep(2100);
  console.log('passive after 2s:', await page.locator('.dg-count').textContent());

  // Bigger economy: buy ×10 drips, then an upgrade, check multipliers.
  await D(() => { window.__dailyGrind.s.cups = 5e4; window.__dailyGrind.s.total = 5e4; });
  await sleep(300);
  await page.getByRole('button', { name: '×10', exact: true }).click();
  const before = await D(() => window.__dailyGrind.s.cups);
  await page.locator('.dg-prod').nth(1).click();
  const after = await D(() => window.__dailyGrind.s.cups);
  const expected = Math.ceil(90 * (Math.pow(1.15, 10) - 1) / 0.15);
  console.log('×10 drips owned:', await D(() => window.__dailyGrind.s.owned.drip), '| cost paid', Math.round(before - after), 'expected ~', expected);
  const cps1 = await D(() => window.__dailyGrind.cps());
  await sleep(300);
  const upgrades = await page.locator('.dg-upgrade').evaluateAll((els) => els.map((e) => e.dataset.id));
  console.log('upgrades offered:', upgrades.join(', '));
  await page.locator('.dg-upgrade[data-id="drip-0"]').click();
  const cps2 = await D(() => window.__dailyGrind.cps());
  console.log(`cps before ${cps1.toFixed(2)} → after Paper Filters ${cps2.toFixed(2)} (drips doubled)`);
  await shot('store');

  // Golden bean.
  await D(() => window.__dailyGrind.spawnGolden());
  await sleep(200);
  await shot('golden');
  await page.locator('.dg-golden').click({ force: true });
  await sleep(200);
  console.log('golden toast:', await page.locator('.kit-toast').last().textContent(), '| buffs:', await page.locator('.dg-buff').allInnerTexts());

  // Large number formatting.
  await D(() => (window.__dailyGrind.s.cups = 1.5e9));
  await sleep(300);
  console.log('big number:', await page.locator('.dg-count').textContent());

  // Offline earnings: pretend we left an hour ago.
  await D(() => { window.__dailyGrind.save(); });
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k + 'save')); s.saved = Date.now() - 3600 * 1000; localStorage.setItem(k + 'save', JSON.stringify(s)); }, KEY);
  await page.evaluate(() => (location.hash = '/play/daily-grind'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  console.log('offline:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
  await shot('welcome');
  await page.keyboard.press('Enter');

  // Start over.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: 'Wipe and start over' }).click();
  console.log('after reset:', await page.locator('.dg-count').textContent(), '| interns', await D(() => window.__dailyGrind.s.owned.intern || 0));
}, { query: '?debug' });
