const { run, sleep } = require('./harness.cjs');
// Mouse-driven play + Enter, leaving mid-animation, and small screens.
for (const [name, vp] of [['desk', { width: 1280, height: 800 }], ['small', { width: 1024, height: 600 }], ['phone', { width: 400, height: 820 }]]) {
  run(`ah-${name}`, async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/ace-high'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ace High');
    await page.getByRole('button', { name: 'New run' }).click();
    await page.getByRole('button', { name: 'Deal' }).click();
    await sleep(500);
    const geo = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.ah-hand .ah-card')].map((c) => c.getBoundingClientRect());
      const row = document.querySelector('.ah-hand').getBoundingClientRect();
      const act = document.querySelector('.ah-actions').getBoundingClientRect();
      return { n: cards.length, w: Math.round(cards[0].width), left: Math.round(cards[0].left), right: Math.round(cards[cards.length - 1].right), rowW: Math.round(row.width), actBottom: Math.round(act.bottom), winH: innerHeight, docW: document.documentElement.scrollWidth, winW: innerWidth };
    });
    console.log(name, JSON.stringify(geo));
    await shot('table');
    if (name !== 'desk') return;
    // Click two cards with the mouse, then press Enter: must play, not deselect.
    const cards = page.locator('.ah-hand .ah-card');
    await cards.nth(0).click();
    await cards.nth(1).click();
    await page.keyboard.press('Enter');
    await sleep(200);
    console.log('played via Enter after clicks:', await page.evaluate(() => window.__aceHigh.state.t.hands === 3));
    await sleep(300);
    // Leave during the animation.
    await page.mouse.move(40, 40);
    await page.getByRole('button', { name: 'Back to menu' }).click();
    await page.waitForSelector('.hero');
    await sleep(3000); // let pending animation timers fire
    // Come back: the run continues, hand state is consistent.
    await page.evaluate(() => (location.hash = '/play/ace-high'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ace High');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await sleep(400);
    console.log('resumed:', JSON.stringify(await page.evaluate(() => ({ phase: window.__aceHigh.state.phase, hands: window.__aceHigh.state.t.hands, hand: document.querySelectorAll('.ah-hand .ah-card').length, overlay: !document.querySelector('.kit-overlay').hidden }))));
  }, { viewport: vp, query: '?debug' });
}
