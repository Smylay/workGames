// Photographs the menu cover for Hock and Hoof inside the real game: Honey cantering through the edge of the sea at evening.
// Development only.
//
//   node dev/covers/hock-and-hoof.cjs out/              writes out/hock-and-hoof.png
//   node dev/covers/hock-and-hoof.cjs out/ 1920 1080
//
// Then save it as games/hock-and-hoof/cover.webp, for example with Pillow (quality 72).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', W = 1920, T = 1080, turn = 0.8, moment = 0.1] = process.argv.slice(2);
// turn: where the camera stands, 0 is straight ahead. moment: how far through a stride

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +W, height: +T } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/hock-and-hoof`);
  await page.waitForFunction(() => window.__hockAndHoof);
  await page.evaluate(([turn, moment]) => {
    const g = window.__hockAndHoof;
    const { loop, view, H } = g;
    loop.stop();
    g.prefs.seenHack = true;
    g.begin('hack', { trail: 'shore', seed: 4 });
    const { trail } = g.play;
    view.mount(window.HorseCoats.STOCK.palomino, 5);
    // a little out from the path, where the sea just covers the sand
    const at = (s) => {
      const p = trail.path.at(s);
      return { ...p, x: p.x - Math.sin(p.h) * 4.4, z: p.z - Math.cos(p.h) * 4.4 };
    };
    const from = at(280);
    const horse = view.place(from.x, from.z, from.h);
    const rider = H.rider(horse, { schooling: 1, ring: { long: 1e4, wide: 1e4 } });
    rider.ask(3);
    horse.speed = 5.6;
    let s = 280;
    const go = (until) => {
      while (until()) {
        const to = at(s + 6);
        rider.step(1 / 60, { steer: Math.max(-1, Math.min(1, 3 * H.near(Math.atan2(-(to.z - horse.at.z), to.x - horse.at.x) - horse.at.heading))) });
        horse.step(1 / 60);
        s += horse.speed / 60;
        view.frame(1 / 60, { draw: false });
      }
    };
    go(() => s < 318);
    // the moment in the stride when the horse is gathered in the air
    go(() => Math.abs(horse.stride().phase - moment) > 0.03 && s < 336);
    view.orbit = { far: 5.9, up: 1.15, turn: -horse.at.heading + turn, side: 0.1 };
    document.querySelector('.kit-overlay').style.display = 'none';
    for (const el of document.querySelectorAll('.player__bar, .hh-hud, .hh-touch')) el.style.display = 'none';
    view.size(innerWidth, innerHeight, 1.4);
    view.frame(1 / 600);
  }, [+turn, +moment]);
  await page.screenshot({ path: path.join(out, 'hock-and-hoof.png') });
  await browser.close();
})();
