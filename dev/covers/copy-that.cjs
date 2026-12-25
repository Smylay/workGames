// Photographs the menu cover for Copy That inside the real game: a crowd of scripts holding off the bugs of the
// Motherboard, with Chernobyl behind them. Development only.
//
//   node dev/covers/copy-that.cjs out/              writes out/copy-that.png
//   node dev/covers/copy-that.cjs out/ 1920 1080
//
// Then save it as games/copy-that/cover.webp, for example with Pillow (quality 80).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', W = 1920, T = 1080, ahead = 23] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +W, height: +T }, deviceScaleFactor: 1.5 });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  // the same battle every time
  await page.addInitScript(() => {
    let s = 7;
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
  });
  // fancy: the full look, though there is no graphics chip here
  await page.goto(`file://${ROOT}/index.html?debug&fancy#/play/copy-that`);
  await page.waitForFunction(() => window.__copyThat);
  await page.addStyleTag({ content: '.ct-signs, .ct-bar, .kit-overlay, .player__bar { display: none !important }' });
  const n = await page.evaluate((ahead) => {
    const c = window.__copyThat;
    c.setSave({ up: c.upgradesAt(74), unlocked: 10 });
    c.look.lock = true;
    c.look.pose = { at: [300, 215, -500], to: [-5, 122, -965], fov: 46 };
    c.start(4);
    c.drive('show');
    c.simulate(ahead, 'show');
    return [c.game.crowd, c.game.bugs];
  }, +ahead);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, 'copy-that.png') });
  console.log(`${n[0]} scripts, ${n[1]} bugs`);
  await browser.close();
})();
