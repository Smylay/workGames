// The trial backgrounds of Brinkhold (?canyon=a, b, c or ab): the moon stands in the gap from both views, it is blood red late in a
// war, the picture stays bright enough for an office monitor, the far holds hold their fire until the war starts, and without the
// option none of it is loaded.
const { run } = require('./harness.cjs');
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

/** The mean colour round a point of the screen, and of the whole canvas. */
const look = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const src = document.querySelector('.bh-canvas');
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 80;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0, 128, 80);
    const mean = (x0, y0, w, h) => {
      const d = g.getImageData(x0, y0, w, h).data;
      const s = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k];
      return s.map((v) => Math.round((v * 4) / d.length));
    };
    return { at: mean(Math.round(x * 128) - 2, Math.round(y * 80) - 2, 4, 4), all: mean(0, 0, 100, 80) };
  }, [x, y]);
const light = (c) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];

async function trial(page, { shot }, version) {
  await page.evaluate(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold);
  check(await page.evaluate((v) => !!WorkGames.holdCanyon === !!v && !!WorkGames.brinkArt.canyon === !!v, version), `the canyon should load only when asked for (${version || 'plain'})`);
  if (!version) return;
  await page.evaluate(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal', weather: false });
    W.qLive(false);
    W.setQuality(0);
    W.M.wx = null; // a siege opens under weather, which hides the canyon
    W.look(2400, 545, 0.8);
    W.setPaused(false);
  });
  await page.waitForTimeout(3500); // the veil goes
  await page.evaluate(() => window.__brinkhold.setPaused(true));
  const early = await look(page, 0.5, 0.3);
  // nothing of the siege moves while it is paused, so whatever flashes is theirs
  const flashes = () => page.evaluate(async () => {
    const src = document.querySelector('.bh-canvas');
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 100;
    const g = c.getContext('2d', { willReadFrequently: true });
    let last = null;
    let most = 0;
    for (let n = 0; n < 24; n++) {
      await new Promise((r) => setTimeout(r, 250));
      g.drawImage(src, 0, 0, 160, 100);
      const d = g.getImageData(0, 0, 160, 100).data;
      if (last) for (let i = 0; i < d.length; i += 4) most = Math.max(most, d[i + 1] - last[i + 1]);
      last = d;
    }
    return most;
  });
  // A hook swinging off a pale sky changes a spot by up to about 120, a gun or a hit by 200. On a slow machine the opening weather may
  // still be fading the first time; guns would flash every time.
  let quiet = 255;
  for (let n = 0; n < 3 && quiet > 140; n++) quiet = Math.min(quiet, await flashes());
  await page.evaluate(() => {
    const W = window.__brinkhold;
    W.M.time = 1500; // long into the war
    W.M.ceasefire = 0;
  });
  await page.waitForTimeout(500);
  const late = await look(page, 0.5, 0.3);
  const [r, g, b] = late.at;
  check(r > 110 && r > g * 1.8 && r > b * 1.8, `${version}: a blood red moon should stand in the gap late in a war: ${late.at}`);
  check(light(late.at) > light(late.all) * 1.25, `${version}: the moon should stand out: ${late.at} against ${late.all}`);
  check(light(late.all) > 42, `${version}: too dark for an office monitor: ${late.all}`);
  if (version === 'b' || version === 'ab') check(early.at[1] > early.at[0] * 0.8, `${version}: the moon should start out pale: ${early.at}`);
  else check(early.at[0] > early.at[1] * 1.8, `${version}: the moon should be red from the start: ${early.at}`);
  const loud = await flashes();
  console.log(`[canyon] ${version}: moon ${early.at} then ${late.at}, whole picture ${late.all}, brightest flash ${quiet} then ${loud}`);
  check(loud > 170 && quiet <= 140, `${version}: the far holds should fire once the war is on, and not before: ${quiet} then ${loud}`);
  await shot(`gap-${version}`);
  await page.evaluate(() => window.__brinkhold.look(860, 343, 0.89));
  await page.waitForTimeout(400);
  await shot(`home-${version}`);
}

(async () => {
  await Promise.all(['', 'a', 'b', 'c', 'ab'].map((v) => run(`brinkhold-canyon${v && '-' + v}`, (page, tools) => trial(page, tools, v), { query: v ? `?debug&canyon=${v}` : '?debug' })));
})();
