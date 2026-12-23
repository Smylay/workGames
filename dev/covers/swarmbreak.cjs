// Photographs the menu cover for Swarmbreak inside the real game: a line of upgraded guns on Spiral's top road, several late
// waves sent at once, the bar and HUD hidden, taken as the swarm comes through with the guns firing. Development only.
//
//   node dev/covers/swarmbreak.cjs out/        writes out/swarmbreak.png
//
// The PNG comes out at about 1980x1110; scale it to the 1920x1080 WebP file the menu uses, for example with Pillow (quality 84).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.'] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch();
  // The field is 1024x576 (16:9); a viewport that fits it exactly at 1920 wide once the bar and HUD are gone.
  const page = await browser.newPage({ viewport: { width: 1936, height: 1092 }, deviceScaleFactor: 4 });
  page.on('console', (m) => console.log(m.text()));
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/swarmbreak`);
  await page.waitForSelector('.sb-mode');
  await page.evaluate(() => {
    const S = window.__swarm;
    S.start('campaign', 3);
    const G = S.game;
    G.cash = 1e6;
    for (const t in S.TOWERS) G.unlocked.add(t);
    // a few fully upgraded guns along the top road
    for (const [type, c, r, spec] of [['gun', 10, 3, 0], ['flame', 12, 3, 0], ['gun', 14, 3, 1], ['mortar', 16, 4, 0], ['arc', 17, 3, 0], ['rail', 9, 1, 0], ['gun', 15, 1, 0]]) {
      const t = S.place(type, c, r);
      if (t) S.upgrade(t), S.upgrade(t), S.upgrade(t, spec);
    }
    // big late waves, one on top of the other
    for (const w of [14, 11, 16, 13]) {
      G.next = S.wave(w);
      S.send();
      S.simulate(2);
      for (const m of G.mobs) m.hp = m.maxHp *= m.M.r > 8 ? 12 : 2 + Math.random() * 3; // tough enough to get this far down the road
    }
  });
  await page.evaluate(() => {
    document.querySelectorAll('.sb-bar, .sb-info, .kit-hud, .shell-topbar, .play-topbar, .kit-toast').forEach((el) => (el.style.display = 'none'));
    window.dispatchEvent(new Event('resize'));
  });
  // Let it run live, and stop on a crowded moment with big bugs in the picture and guns firing.
  await page.evaluate(() => new Promise((done) => {
    const S = window.__swarm;
    const t0 = performance.now();
    const watch = () => {
      const G = S.game;
      G.hp = G.maxHp;
      const seen = G.mobs.filter((m) => m.x > 270 && m.x < 600 && m.y > 40 && m.y < 130);
      const big = seen.filter((m) => m.M.r > 8).length;
      const firing = G.towers.filter((t) => t.flash > 0 && t.x > 280 && t.x < 590).length;
      if ((seen.length > 22 && big > 1 && firing > 2 && performance.now() - t0 > 5000) || performance.now() - t0 > 25000) {
        console.log('mobs', seen.length, 'big', big, 'firing', firing);
        return done();
      }
      requestAnimationFrame(watch);
    };
    watch();
  }));
  const rect = await page.evaluate(() => {
    const S = window.__swarm;
    // Close on the swarm on the top road and a turret firing into it, so the bugs still read on a small menu card.
    const a = S.toClient(284, 20);
    const b = S.toClient(588, 191);
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  });
  const file = path.join(out, 'swarmbreak.png');
  await page.screenshot({ path: file, clip: rect });
  console.log('wrote', file, JSON.stringify(rect));
  await browser.close();
})();
