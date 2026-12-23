// Photographs the menu cover for Brinkhold inside the real game: two AIs play a Normal war for 26 minutes, the panels are hidden,
// a few grapple arms are hung over the drop, and the picture takes in the hold, its guns, the moon and the far cliffs. Development only.
//
//   node dev/covers/brinkhold.cjs out/ [x y zoom]        writes out/brinkhold.png
//
// The PNG comes out at 2880x1620; scale it to the 1920x1080 WebP file the menu uses, for example with Pillow (quality 84).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', x = '1040', y = '425', z = '1.18'] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/brinkhold`);
  await page.waitForFunction(() => window.__brinkhold);
  await page.evaluate(() => {
    const W = window.__brinkhold;
    W.start({ seed: 3, diff: 'normal', weather: false });
    W.B.autopilot(W.M, 0);
  });
  for (let i = 0; i < 26; i++) await page.evaluate(() => window.__brinkhold.fast(60));
  await page.addStyleTag({ content: '.bh-panel, .bh-hud, .bh-mini, .kit-toast, .shell-topbar, .play-topbar { display: none !important; } .bh-canvas { position: fixed !important; inset: 0; z-index: 99; }' });
  await page.evaluate(([x, y, z]) => {
    const W = window.__brinkhold;
    const { B, M } = W;
    const F = M.sides[0];
    M.wx = null; // clear weather
    W.photo = true; // no health bars or status icons
    F.byId.get(F.coreId).inv = { ...F.byId.get(F.coreId).inv, shells: 300, missiles: 60, alloy: 400, water: 300, food: 300 };
    // rods over the drop, spread down the cliff
    let last = -9;
    for (let r = B.SKY + 2, n = 0; r < B.GH && n < 3; r++) {
      if (r - last < 5) continue;
      for (let c = B.GW - 1; c >= 0; c--) if (B.checkPlace(F, 'grapple', c, r).ok) { B.addRoom(F, 'grapple', c, r); last = r; n++; break; }
    }
    window.dispatchEvent(new Event('resize'));
    W.setQuality(0);
    W.setPaused(false);
    W.look(x, y, z);
  }, [x, y, z].map(Number));
  await page.waitForTimeout(6000); // the weather clears, the guns load and open up
  await page.evaluate(([x, y, z]) => {
    const W = window.__brinkhold;
    W.look(x, y, z);
  }, [x, y, z].map(Number));
  // stop the war the moment one of the hold's howitzers fires, with no blueprints, dig marks or labels in the picture
  await page.evaluate(() => new Promise((done) => {
    const W = window.__brinkhold;
    const { M } = W;
    const F = M.sides[0];
    F.ai = null; // no new plans
    const t0 = performance.now();
    const watch = () => {
      F.plans.length = 0;
      F.planAt.fill(0);
      F.mark.fill(0);
      W.floaters.length = 0;
      const fired = F.rooms.some((r) => r.type === 'howitzer' && r.fired != null && M.time - r.fired < 0.09);
      if (!fired && performance.now() - t0 < 20000) return requestAnimationFrame(watch);
      W.setPaused(true);
      done();
    };
    watch();
  }));
  await page.waitForTimeout(150);
  await page.addStyleTag({ content: '.bh-paused, .bh-top, .bh-flag { display: none !important; }' });
  const file = path.join(out, 'brinkhold.png');
  await page.screenshot({ path: file });
  console.log('wrote', file);
  await browser.close();
})();
