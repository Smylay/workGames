// Photographs the menu cover for Last Light inside the real game: a cavern of the Underworks, with everything
// that lives there closing in on your lamp. Development only.
//
//   node dev/covers/last-light.cjs out/              writes out/last-light.png
//   node dev/covers/last-light.cjs out/ 1600 900
//
// Then shrink it to the 1920x1080 WebP file the menu uses, for example with Pillow (LANCZOS, quality 40). It is drawn
// larger than needed and saved at a low quality because fine print lines make very big files: 350 KB instead of 1 MB.
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', W = 2880, H = 1620] = process.argv.slice(2);

// You stand in the middle, because the menu also crops this picture to a tall poster.
// Foes: kind, how far away, and the direction in degrees on the screen (0 is up, clockwise).
const SHOT = {
  seed: 33,
  dist: 25,
  tilt: 0.66,
  look: [-1.5, -1.5],
  face: 1.8,
  dots: 0.8,
  foes: [
    ['golem', 8.8, -68],
    ['golem', 9.6, 44],
    ['spider', 6.4, 84],
    ['spider', 6.6, 128],
    ['spider', 6.4, -116],
    ['shard', 4.7, -154],
    ['hatchling', 3.5, 100],
    ['hatchling', 4.2, 152],
    ['hatchling', 3.6, -78],
    ['hatchling', 6.8, 14],
    ['hatchling', 8.6, -168],
  ],
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/last-light`);
  await page.waitForFunction(() => window.__lastLight);
  const url = await page.evaluate(
    ([shot, w, h]) => {
      const { play, view, loop } = window.__lastLight;
      loop.stop();
      play('caves', { seed: shot.seed });
      const { S } = window.__lastLight;
      const p = S.player;
      const { U, N } = S.world;
      // Stand in the widest open ground near a landmark, with it behind you.
      let best = null;
      for (const l of S.world.landmarks(0, 0, 0, 40).slice(0, 12)) {
        const m = { x: (l.x * N + 2.5) * U, z: (l.y * N + 2.5) * U };
        for (let k = 0; k < 16; k++) {
          for (let d = 7; d < 12; d += 1) {
            const x = m.x + Math.sin((k / 16) * 6.283) * d;
            const z = m.z + Math.cos((k / 16) * 6.283) * d;
            let free = 0;
            for (let a = 0; a < 24; a++) for (let q = 1; q < 11; q++) if (S.fits(x + Math.sin(a * 0.2618) * q, z + Math.cos(a * 0.2618) * q, 0.6)) free += 1;
            // Prefer the landmark up the screen from you.
            free += 40 * Math.cos(Math.atan2(m.x - x, m.z - z) - (Math.PI * 5) / 4);
            if (S.fits(x, z, 0.8) && (!best || free > best.free)) best = { x, z, free };
          }
        }
      }
      Object.assign(p, { x: best.x, z: best.z, vx: 0, vz: 0, face: shot.face, walk: 0.35, power: 100 });
      S.foes.length = 0;
      for (const [kind, d, deg] of shot.foes) {
        const a = (Math.PI * 5) / 4 - (deg * Math.PI) / 180;
        const x = p.x + Math.sin(a) * d;
        const z = p.z + Math.cos(a) * d;
        const f = S.spawn(kind, x, z, { rise: 0 });
        f.ry = Math.atan2(p.x - x, p.z - z);
        f.phase = d * 3;
        f.calm = false;
      }
      while (S.world.scout(Math.floor(p.x / (U * N)), Math.floor(p.z / (U * N))));
      view.dist = shot.dist;
      view.tilt = shot.tilt;
      view.yaw = Math.PI / 4;
      view.look = { x: p.x + shot.look[0], z: p.z + shot.look[1] };
      view.setDots(shot.dots);
      view.size(w, h, 1);
      for (let i = 0; i < 4; i++) view.render(3 + i / 60, 1 / 60);
      return view.renderer.domElement.toDataURL('image/png');
    },
    [SHOT, +W, +H],
  );
  require('fs').writeFileSync(path.join(out, 'last-light.png'), Buffer.from(url.split(',')[1], 'base64'));
  await browser.close();
})();
