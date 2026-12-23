// Paints the menu cover for Launch Lab from the game itself: a real mine blast under the dummy
// over the test range at sunset, with the wrecking ball, the coils, coins and a balloon ahead. The
// game draws into a 480 × 270 buffer; this copies that buffer and scales it up with whole pixels.
// Development only; needs Python with Pillow for the scaling.
//
//   node dev/covers/launch-lab.cjs        writes games/launch-lab/cover.png (960 × 540)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'games/launch-lab/cover.png');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`file://${path.join(ROOT, 'index.html')}?debug#/play/launch-lab`);
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.getByRole('button', { name: /^Launch/ }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const L = window.__launchLab;
    // lead 0.5 keeps the dummy mid-screen: the Top 5 row crops covers to a portrait strip.
    L.stage({
      clean: true,
      lead: 0.5,
      dummy: { x: 1480, y: 30, vx: 300, vy: -200, angle: 0.7 },
      objects: [
        { kind: 'mine', x: 1495 }, { kind: 'trampoline', x: 1130 }, { kind: 'wrecker', x: 1240 }, { kind: 'tesla', x: 1720 }, { kind: 'fireworks', x: 1880 },
        { kind: 'balloon', x: 1330, y: 400 }, { kind: 'hotair', x: 1800, y: 330 },
        ...[0, 1, 2, 3].map((i) => ({ kind: 'coin', x: 1580 + i * 34, y: 190 + i * 22 })),
      ],
    });
    L.stage(null); // let it fly into the mine
  });
  // A quarter of a second on: the blast is at its biggest and the dummy has just left it.
  const url = await page.evaluate(async () => {
    const start = performance.now();
    while (performance.now() - start < 230) await new Promise((r) => requestAnimationFrame(r));
    return window.__launchLab.buffer.toDataURL('image/png');
  });
  await browser.close();
  const raw = path.join(os.tmpdir(), 'launch-lab-cover-raw.png');
  fs.writeFileSync(raw, Buffer.from(url.split(',')[1], 'base64'));
  execFileSync('python3', ['-c', `from PIL import Image\nImage.open(${JSON.stringify(raw)}).convert('RGB').resize((960, 540), Image.NEAREST).save(${JSON.stringify(OUT)}, optimize=True)`]);
  console.log('wrote', path.relative(ROOT, OUT));
})();
