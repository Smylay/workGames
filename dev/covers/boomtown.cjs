// Paints the menu cover for Boomtown with the game's own scene (games/ace-high/world.js): the rocket
// halfway up, with the town below and fireworks either side. Development only.
//
//   node dev/covers/boomtown.cjs                 writes games/ace-high/cover.webp (1600x900)
//   node dev/covers/boomtown.cjs out.webp 1280 720
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const GAME = path.join(ROOT, 'games/ace-high');
const [out = path.join(GAME, 'cover.webp'), W = 1600, H = 900] = process.argv.slice(2);

/** Runs in the page. Measured in 1920x1080 units and scaled to fit. */
async function paint({ W, H }) {
  const { art, town, labels, burst, drawBurst } = WorkGames.boomtown;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.scale(W / 1920, H / 1080);
  const cards = [[6, 1], [13, 0], [13, 2], [13, 1], [6, 3]].map(([r, s]) => ({ r, s }));

  g.drawImage(town.nightSky(), -40, -90, 2000, 1324);
  for (const [x, y, size, seed] of [[430, 330, 250, 5], [1500, 300, 262, 9], [1790, 720, 130, 33], [150, 720, 120, 41]]) drawBurst(g, burst(cards, x, y, size, seed), 1, 1);

  // The town, in the scene's own units: pad at x = 640, ground at y = 640.
  g.save();
  g.translate(960, 1080);
  g.scale(1.3, 1.3);
  g.translate(-640, -672);
  town.drawHills(g);
  town.drawTown(g, 8, false, 1.3);
  town.drawCrowd(g, town.neighbours(8, 1480), 'awe', 1.3, false, 0);
  g.restore();

  // The rocket, tilted, on a painted flame.
  g.save();
  g.translate(905, 905);
  g.rotate(0.1);
  g.scale(1.62, 1.62);
  for (const [width, length, color] of [[64, 250, art.P.red], [48, 200, art.P.orange], [33, 150, art.P.mustard], [18, 96, art.P.white]]) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-width * 0.62, 18);
    g.bezierCurveTo(-width * 1.25, 18 + length * 0.35, -width * 0.6, 18 + length * 0.7, 0, 18 + length);
    g.bezierCurveTo(width * 0.6, 18 + length * 0.7, width * 1.25, 18 + length * 0.35, width * 0.62, 18);
    g.fill();
  }
  art.rocket(g, { cards, time: 0.4, lit: null, hands: [[-128, 96, 3.5], [126, -60, 0.4]], face: { eye: 'pie', mouth: 'laugh', look: [0.3, -0.8] } });
  g.restore();

  // The same printed grain as the game.
  const grain = new Image();
  grain.src = await labels.paperTile();
  await grain.decode();
  g.globalCompositeOperation = 'hard-light';
  g.globalAlpha = 0.24;
  g.fillStyle = g.createPattern(grain, 'repeat');
  g.fillRect(0, 0, 1920, 1080);
  return canvas.toDataURL('image/webp', 0.72);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html`);
  await page.addStyleTag({ path: path.join(GAME, 'font.css') });
  for (const file of ['rules', 'art', 'town', 'world', 'labels']) await page.addScriptTag({ path: path.join(GAME, `${file}.js`) });
  await page.evaluate(() => Promise.all(['900 40px "Boomtown Display"', '800 40px "Boomtown Display"'].map((f) => document.fonts.load(f))));
  const url = await page.evaluate(paint, { W: +W, H: +H });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  console.log(out, `${Math.round(fs.statSync(out).size / 1024)} KB`);
  await browser.close();
})();
