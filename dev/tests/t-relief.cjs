// The proposed look (?look=relief) of Swarmbreak and Brinkhold: off by default, and when it is on both games start, fight and
// draw without errors, on ground that is really lit (it has highlights and shadows, and a flash brightens it).
const { run } = require('./harness.cjs');
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

const swarm = (page) =>
  page.evaluate(() => {
    const S = window.__swarm;
    S.start('campaign', 0);
    S.bot(true);
    S.simulate(45);
  });
const spread = (page, sel) =>
  page.evaluate((s) => {
    const cv = document.querySelector(s);
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const g = c.getContext('2d');
    g.drawImage(cv, 0, 0, 160, 90);
    const d = g.getImageData(0, 0, 160, 90).data;
    const v = [];
    for (let i = 0; i < d.length; i += 4) v.push(d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1);
    v.sort((a, b) => a - b);
    return { dark: v[(v.length * 0.1) | 0], light: v[(v.length * 0.95) | 0] };
  }, sel);

(async () => {
  await Promise.all([
    run('relief-off', async (page) => {
      await page.evaluate(() => (location.hash = '/play/swarmbreak'));
      await page.waitForSelector('.sb-mode');
      check(await page.evaluate(() => !WorkGames.relief && !WorkGames.swarmRelief), 'the proposed look should not load unless asked for');
    }, { query: '?debug' }),
    run('relief-swarmbreak', async (page, { shot }) => {
      await page.evaluate(() => (location.hash = '/play/swarmbreak'));
      await page.waitForSelector('.sb-mode');
      await swarm(page);
      await page.waitForTimeout(800);
      await shot('fight');
      const s = await spread(page, '.kit-canvas');
      check(s.light - s.dark > 60, `the ground should run from shadow to lamplight: ${JSON.stringify(s)}`);
      const gain = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = c.height = 40;
        const g = c.getContext('2d', { willReadFrequently: true });
        const B = WorkGames.swarmRelief.map;
        g.translate(-400, -250);
        const sum = () => g.getImageData(0, 0, 40, 40).data.reduce((a, b) => a + b, 0);
        g.drawImage(B.cv, B.ox, B.oy, B.w, B.h);
        const before = sum();
        WorkGames.relief.flash(g, B, 420, 270, 90, '#ffb84a', 1);
        return sum() / before;
      });
      check(gain > 1.05, `a flash should light the ground round it: ×${gain.toFixed(3)}`);
    }, { query: '?debug&look=relief' }),
    run('relief-brinkhold', async (page, { shot }) => {
      await page.evaluate(() => (location.hash = '/play/brinkhold'));
      await page.waitForSelector('.kit-overlay:not([hidden]) .bh-newgame');
      await page.evaluate(() => {
        const W = window.__brinkhold;
        W.start({ seed: 3, diff: 'normal' });
        W.B.autopilot(W.M, 0);
        W.fast(60);
        W.setPaused(false);
      });
      await page.waitForTimeout(1500);
      await shot('hold');
      // Digging goes on: the rock is remade round the new cell and nothing breaks.
      await page.evaluate(() => {
        const W = window.__brinkhold;
        for (let i = 0; i < 3; i++) W.fast(60);
        // Clear weather, or a dust storm hides the rock this looks at.
        W.wxNoClouds = true;
        W.M.wx = null;
      });
      await page.waitForTimeout(3000);
      await shot('hold-later');
      const s = await spread(page, '.bh-canvas');
      check(s.light - s.dark > 40, `the cliff should run from shadow to lamplight: ${JSON.stringify(s)}`);
    }, { query: '?debug&look=relief' }),
  ]);
})();
