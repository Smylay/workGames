// Paints the menu cover for The Shipyards with the game's own art (games/atom-works/art.js):
// a ship nearly finished over a coral planet, and an arm bringing in the last room.
// Development only.
//
//   node dev/covers/shipyards.cjs                 writes games/atom-works/cover.webp (1920x1080)
//   node dev/covers/shipyards.cjs out.webp 1280 720
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = path.join(ROOT, 'games/atom-works/cover.webp'), W = 1920, H = 1080] = process.argv.slice(2);

/** Runs in the page. Everything is measured in 1920x1080 units and scaled to fit. */
function paint({ W, H }) {
  const art = WorkGames.shipyardArt;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.scale(W / 1920, H / 1080);
  const TAU = Math.PI * 2;
  const disc = (x, y, r) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
  };

  // Night sky, with rays fanning out from behind the planet.
  const sky = g.createLinearGradient(0, 0, 0, 1080);
  sky.addColorStop(0, '#050a16');
  sky.addColorStop(1, '#122c55');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1920, 1080);
  const sun = [960, 1500];
  const RAYS = 44;
  for (let i = 0; i < RAYS; i += 2) {
    const a = Math.PI + (i / RAYS) * Math.PI;
    const b = Math.PI + ((i + 1) / RAYS) * Math.PI;
    const ray = g.createRadialGradient(...sun, 700, ...sun, 1750);
    ray.addColorStop(0, 'rgba(120, 175, 255, .2)');
    ray.addColorStop(1, 'rgba(120, 175, 255, .035)');
    g.fillStyle = ray;
    g.beginPath();
    g.moveTo(...sun);
    g.lineTo(sun[0] + Math.cos(a) * 2200, sun[1] + Math.sin(a) * 2200);
    g.lineTo(sun[0] + Math.cos(b) * 2200, sun[1] + Math.sin(b) * 2200);
    g.fill();
  }
  for (let i = 0; i < 150; i++) {
    const [x, y, k] = [art.noise(i * 3 + 1) * 1920, art.noise(i * 3 + 2) * 760, art.noise(i * 3 + 3)];
    g.fillStyle = `rgba(226, 236, 250, ${0.25 + k * 0.65})`;
    disc(x, y, 0.9 + k * k * 2.6);
    g.fill();
  }

  // A stepped moon, and a stepped planet along the bottom.
  [['#24406e', 104], ['#35588f', 82], ['#4f78b3', 58], ['#7ca0d2', 32]].forEach(([c, r], i) => {
    g.fillStyle = c;
    disc(1612 - i * 9, 214 - i * 7, r);
    g.fill();
  });
  [['#ffd9a8', 742], ['#ffb27a', 730], ['#f58a57', 702], ['#dd6442', 658], ['#b84539', 598], ['#8a2f33', 522]].forEach(([c, r]) => {
    g.fillStyle = c;
    disc(960, 1500, r);
    g.fill();
  });
  // Bands of cloud across it.
  g.save();
  disc(960, 1500, 702);
  g.clip();
  g.fillStyle = 'rgba(255, 217, 168, .3)';
  for (const [x, y, w, h] of [[640, 900, 330, 9], [700, 922, 420, 9], [1010, 946, 300, 9], [1120, 968, 360, 9], [420, 1008, 300, 10], [500, 1034, 380, 10]]) {
    g.beginPath();
    g.roundRect(x, y, w, h, h / 2);
    g.fill();
  }
  g.restore();

  // The ship: a lit core with a ring of rooms round it, a nose and a tail.
  const size = 116;
  const tilt = -0.27;
  const at = [985, 520]; // the middle of the core
  const step = Math.sqrt(3) * size;
  const spot = (q, r) => {
    const [x, y] = [step * (q + r / 2), 1.5 * size * r];
    return [at[0] + x * Math.cos(tilt) - y * Math.sin(tilt), at[1] + x * Math.sin(tilt) + y * Math.cos(tilt)];
  };
  const rooms = [[3, 0, 'H'], [2, 0, 'Cu'], [1, 0, 'C'], [0, 1, 'O'], [-1, 1, 'S'], [-1, 0, 'Fe'], [0, -1, 'N'], [1, -1, 'O'], [0, 0, 'Au'], [-2, 0, 'C'], [-3, 0, 'S']];
  const model = { cells: rooms.map(([q, r, el]) => [q - 3, r, el, 0]), bonds: [] };
  const near = ([a, b], [c, d]) => Math.max(Math.abs(a - c), Math.abs(b - d), Math.abs(a + b - c - d)) === 1;
  rooms.forEach((a, i) => rooms.forEach((b, j) => j > i && near(a, b) && model.bonds.push([i, j])));

  // Exhaust, in flat steps like everything else.
  const [ex, ey] = spot(-3, 0);
  g.save();
  g.translate(ex, ey);
  g.rotate(tilt);
  for (const [c, len, wide] of [['#8f3a35', 330, 52], ['#ee7b4d', 270, 41], ['#ffc27a', 200, 28], ['#fff3da', 120, 14]]) {
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(-size * 0.8, -wide);
    g.lineTo(-size * 0.8 - len, 0);
    g.lineTo(-size * 0.8, wide);
    g.fill();
  }
  g.restore();

  // The arm bringing the last room comes in from the top left. Dashes mark where the room will go.
  const [rx, ry] = spot(-1.12, -1.2);
  const base = [262, 118];
  g.save();
  g.translate(...spot(-1, -1));
  g.rotate(tilt);
  g.strokeStyle = '#f3e3b4';
  g.lineWidth = 5;
  g.setLineDash([17, 11]);
  art.hex(g, 0, 0, size * 0.93);
  g.stroke();
  g.restore();
  const reach = Math.hypot(rx - base[0], ry - base[1]);
  const angle = Math.atan2(ry - base[1], rx - base[0]);
  art.drawArm(g, size, 'arm', base, angle, reach, art.ARM_COLORS[0], 1, false);

  art.drawShip(g, model, ...spot(3, 0), size, { open: true, angle: tilt });
  art.drawShip(g, { cells: [[0, 0, 'Ag', 0]], bonds: [] }, rx, ry, size, { open: true, angle: tilt });
  art.drawClamp(g, size, rx, ry, angle, true, art.ARM_COLORS[0]);

  return canvas.toDataURL('image/webp', 0.9);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html`);
  await page.addScriptTag({ path: path.join(ROOT, 'games/atom-works/art.js') });
  await page.addStyleTag({ path: path.join(ROOT, 'games/atom-works/style.css') });
  await page.evaluate(() => document.fonts.load(`700 16px ${WorkGames.shipyardArt.FONT}`));
  const url = await page.evaluate(paint, { W: +W, H: +H });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  console.log(out, `${Math.round(fs.statSync(out).size / 1024)} KB`);
  await browser.close();
})();
