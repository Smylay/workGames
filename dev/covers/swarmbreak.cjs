// Photographs the menu cover for Swarmbreak inside the real game: the autopilot holds Spiral (the basalt crater) into a
// late wave, the bar and HUD are hidden, and the top road is taken mid-fight as the swarm comes in with the turrets firing. Development only.
//
//   node dev/covers/swarmbreak.cjs out/        writes out/swarmbreak.png
//
// The PNG comes out at about 2600x1460; scale it to the 1920x1080 WebP file the menu uses, for example with Pillow (quality 84).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.'] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch();
  // The field is 1024x576 (16:9); a viewport that fits it exactly at 1920 wide once the bar and HUD are gone.
  const page = await browser.newPage({ viewport: { width: 1936, height: 1092 }, deviceScaleFactor: 2.5 });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/swarmbreak`);
  await page.waitForSelector('.sb-mode');
  await page.evaluate(() => {
    const S = window.__swarm;
    S.start('campaign', 3);
    S.bot(true);
    S.game.cash = 2600; // a line of turrets, some upgraded
    S.simulate(150);
    // Three waves at once, so the road is full.
    for (let i = 0; i < 3; i++) S.send();
    for (let i = 0; i < 40 && S.game.mobs.length < 220; i++) S.simulate(0.5);
    S.bot(false);
    S.game.hp = S.game.maxHp; // no damage cracks on the cover
  });
  // Let it run live for a moment so muzzle flashes, tracers and smoke are on screen.
  await page.evaluate(() => {
    document.querySelectorAll('.sb-bar, .sb-info, .kit-hud, .shell-topbar, .play-topbar').forEach((el) => (el.style.display = 'none'));
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(1200);
  const rect = await page.evaluate(() => {
    const S = window.__swarm;
    // The swarm on the top road, the turret line and the core below it.
    const a = S.toClient(150, 20);
    const b = S.toClient(794, 382);
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  });
  const file = path.join(out, 'swarmbreak.png');
  await page.screenshot({ path: file, clip: rect });
  console.log('wrote', file, JSON.stringify(rect));
  await browser.close();
})();
