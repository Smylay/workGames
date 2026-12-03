const { run, sleep } = require('./harness.cjs');
const KEY = 'workgames:game:launch-lab:save';
run('launch', async (page, { shot }) => {
  const L = (fn) => page.evaluate(fn);
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  await page.evaluate(() => (location.hash = '/play/launch-lab'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await sleep(300);
  await shot('shop-start');

  async function launch(label, boosts = 1) {
    await page.getByRole('button', { name: /^Launch/ }).click();
    await sleep(700);
    if (label) await shot(`${label}-aim`);
    await page.keyboard.press('Space'); // angle
    await sleep(500);
    await page.keyboard.press('Space'); // power → fire
    const fired = await L(() => ({ angle: window.__launchLab.aimAngle, power: window.__launchLab.power, v: Math.hypot(window.__launchLab.dummy.vx, window.__launchLab.dummy.vy) }));
    await sleep(900);
    for (let i = 0; i < boosts; i++) { await page.keyboard.press('Space'); await sleep(400); }
    if (label) await shot(`${label}-flight`);
    const t0 = Date.now();
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 120000 });
    const secs = (Date.now() - t0) / 1000;
    const text = (await page.locator('.kit-panel').innerText()).split('\n').filter(Boolean).slice(0, 9).join(' | ');
    return { fired, secs, text };
  }

  const r1 = await launch('first');
  console.log(`run 1: angle ${Math.round((r1.fired.angle * 180) / Math.PI)}° power ${Math.round(r1.fired.power * 100)}% speed ${Math.round(r1.fired.v)} | ${r1.text}`);
  await shot('result');
  const cash = await L(() => window.__launchLab.save.cash);
  console.log('cash after run 1:', cash);

  // Buy the cannon upgrade with test money, check it raises launch speed.
  await L(() => { window.__launchLab.save.cash = 5000; });
  await page.locator('.ll-item').first().click(); // shop re-renders on purchase; re-open to refresh
  const lv = await L(() => window.__launchLab.save.levels.cannon);
  console.log('cannon level after purchase:', lv, '| cash left', await L(() => window.__launchLab.save.cash));
  const r2 = await launch(null);
  console.log(`run 2 (cannon lv ${lv}): speed ${Math.round(r2.fired.v)} at power ${Math.round(r2.fired.power * 100)}% (lv0 max 900, lv1 max 1080) | ${r2.text.split(' | ').slice(0, 2).join(' | ')}`);

  // Max everything and make sure a run still ends.
  await L(() => { const s = window.__launchLab.save; for (const id of ['cannon', 'aero', 'boost', 'bounce', 'jetpack', 'luck']) s.levels[id] = 5; });
  const r3 = await launch('maxed', 6);
  console.log(`run 3 (all maxed): ended after ${Math.round(r3.secs)}s | ${r3.text.split(' | ').slice(0, 2).join(' | ')}`);
  console.log('best:', await L(() => window.__launchLab.save.best), 'm');
}, { query: '?debug' });
