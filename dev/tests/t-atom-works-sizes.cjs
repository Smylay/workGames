const { run, sleep } = require('./harness.cjs');
for (const [name, vp] of [['small', { width: 1024, height: 600 }], ['phone', { width: 400, height: 800 }]]) {
  run(`aw-${name}`, async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/atom-works'));
    await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
    await page.getByRole('button', { name: /First Delivery/ }).click();
    await sleep(300);
    const r = await page.evaluate(() => {
      const c = document.querySelector('canvas.aw-board').getBoundingClientRect();
      const t = document.querySelector('.aw-timeline').getBoundingClientRect();
      return { canvas: [Math.round(c.width), Math.round(c.height)], timelineBottom: Math.round(t.bottom), docH: document.documentElement.scrollHeight, winH: innerHeight, docW: document.documentElement.scrollWidth, winW: innerWidth };
    });
    console.log(name, JSON.stringify(r));
    await shot('layout');
  }, { viewport: vp });
}
