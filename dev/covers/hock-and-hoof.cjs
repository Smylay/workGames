// Photographs the menu cover for Hock and Hoof inside the real game: Honey cantering along the line at evening.
// Development only.
//
//   node dev/covers/hock-and-hoof.cjs out/              writes out/hock-and-hoof.png
//   node dev/covers/hock-and-hoof.cjs out/ 1920 1080
//
// Then save it as games/hock-and-hoof/cover.webp, for example with Pillow (quality 72).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', W = 1920, T = 1080] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +W, height: +T } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/hock-and-hoof`);
  await page.waitForFunction(() => window.__hockAndHoof);
  await page.evaluate(() => {
    const { loop, view, H } = window.__hockAndHoof;
    loop.stop();
    const test = H.build([['circle20', 'canter'], ['large', 'canter']], { rein: 1 });
    view.arena.setTest(test);
    view.mount(window.HorseCoats.STOCK.palomino, 5);
    const at = test.path.at(20);
    const horse = view.place(at.x, at.z, at.h);
    const rider = H.rider(horse, { schooling: 1 });
    rider.ask(3);
    horse.speed = 5.6;
    let s = 20;
    const go = (until) => {
      while (until()) {
        const p = test.path.at(s + horse.speed * 0.3);
        const q = test.path.at(s);
        const off = -(horse.at.x - q.x) * Math.sin(q.h) - (horse.at.z - q.z) * Math.cos(q.h);
        rider.step(1 / 60, {}, { k: p.k, off, turned: H.near(horse.at.heading - q.h), help: 1 });
        horse.step(1 / 60);
        s += horse.speed / 60;
        view.frame(1 / 60, { draw: false });
      }
    };
    go(() => s < 50);
    // the moment in the stride when she is gathered in the air
    go(() => {
      const { phase } = horse.stride();
      return Math.abs(phase - 0.62) > 0.03 && s < 66;
    });
    view.arena.showLine(s - 6);
    view.orbit = { far: 5.9, up: 1.15, turn: -horse.at.heading - 0.78, side: 0.1 };
    document.querySelector('.kit-overlay').style.display = 'none';
    document.querySelector('.player__bar').style.display = 'none';
    view.size(innerWidth, innerHeight, 1.4);
    view.frame(1 / 600);
  });
  await page.screenshot({ path: path.join(out, 'hock-and-hoof.png') });
  await browser.close();
})();
