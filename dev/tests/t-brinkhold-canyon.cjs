// The canyon behind Brinkhold's war: a blood moon fills the gap from the first minute, the picture stays bright enough for an office
// monitor, the far holds hold their fire until the war starts, the far cliffs stay put however the camera moves, and each
// difficulty has its own.
const { run } = require('./harness.cjs');
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

/** The mean colour round a point of the screen, of all the canvas the panel leaves free, and of the foot of the cliffs; and how green the cliffs are. */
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
    const d = g.getImageData(0, 30, 100, 44).data;
    let green = 0; // spots where the brood's light beats the red
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] * 0.8 && d[i + 1] > 45) green++;
    return { green, at: mean(Math.round(x * 128) - 2, Math.round(y * 80) - 2, 4, 4), all: mean(0, 0, 100, 80), foot: mean(0, 52, 100, 22) };
  }, [x, y]);
const light = (c) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];

/** The brightest a spot gets from one look to the next over six seconds. Nothing of the siege moves while it is paused. */
const flashes = (page) =>
  page.evaluate(async () => {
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

async function canyon(page, { shot }, diff) {
  await page.evaluate(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold);
  await page.evaluate((diff) => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff, weather: false });
    W.qLive(false);
    W.setQuality(0);
    W.M.wx = null; // a siege opens under weather, which hides the canyon
    W.look(2400, 545, 0.8);
    W.setPaused(false);
  }, diff);
  await page.waitForTimeout(3500); // the veil goes
  await page.evaluate(() => window.__brinkhold.setPaused(true));
  const early = await look(page, 0.5, 0.35);
  // On a slow machine the opening weather may still be fading the first time; guns would flash every time.
  let quiet = 255;
  for (let n = 0; n < 3 && quiet > 140; n++) quiet = Math.min(quiet, await flashes(page));
  await page.evaluate(() => {
    const W = window.__brinkhold;
    W.M.time = 1500; // long into the war
    W.M.ceasefire = 0;
  });
  await page.waitForTimeout(500);
  const late = await look(page, 0.5, 0.35);
  for (const [when, l] of [['first', early], ['late', late]]) {
    const [r, g, b] = l.at;
    check(r > 110 && r > g * 1.8 && r > b * 1.8, `${diff}, ${when}: a blood red moon should fill the gap: ${l.at}`);
    check(light(l.at) > light(l.all) * 1.25, `${diff}, ${when}: the moon should stand out: ${l.at} against ${l.all}`);
    check(light(l.all) > 42, `${diff}, ${when}: too dark for an office monitor: ${l.all}`);
  }
  const loud = await flashes(page);
  console.log(`[canyon] ${diff}: moon ${early.at} then ${late.at}, whole picture ${late.all}, brightest flash ${quiet} then ${loud}`);
  check(loud > 170 && quiet <= 140, `${diff}: the far holds should fire once the war is on, and not before: ${quiet} then ${loud}`);
  await shot(`gap-${diff}`);

  // The far part is one picture that slides and stretches with the camera, and is made again once the camera rests. The frame that
  // still moves has to show the same as the rest does: how far apart are they, spot by spot?
  const slips = await page.evaluate(async () => {
    const W = window.__brinkhold;
    const src = document.querySelector('.bh-canvas');
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 80;
    const g = c.getContext('2d', { willReadFrequently: true });
    // a frame of the game has been drawn once a timer runs after it
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const grab = () => {
      g.drawImage(src, 0, 0, 128, 80);
      return g.getImageData(0, 0, 100, 80).data;
    };
    const out = {};
    for (const v of [[1500, 420, 0.8], [3300, 900, 0.8], [2400, 545, 1.15], [2400, 1300, 0.55], [860, 343, 0.89]]) {
      W.look(2400, 545, 0.8);
      for (let i = 0; i < 6; i++) await frame();
      for (let i = 1; i <= 5; i++) {
        W.look(2400 + ((v[0] - 2400) * i) / 5, 545 + ((v[1] - 545) * i) / 5, 0.8 + ((v[2] - 0.8) * i) / 5);
        await frame();
      }
      const moving = grab();
      for (let i = 0; i < 6; i++) await frame();
      const rest = grab();
      let far = 0;
      for (let i = 0; i < rest.length; i += 4) if (Math.abs(rest[i] - moving[i]) > 24) far++;
      out[v.join(' ')] = Math.round((far / (rest.length / 4)) * 1000) / 10;
    }
    return out;
  });
  console.log(`[canyon] ${diff}: % of the picture that jumps when the camera stops: ${JSON.stringify(slips)}`);
  for (const v in slips) check(slips[v] < 5, `${diff}: ${slips[v]}% of the picture jumps when the camera stops at ${v}`);
  await shot(`home-${diff}`);
  return late;
}

(async () => {
  const seen = {};
  await Promise.all(['easy', 'normal', 'hard'].map((d) => run(`brinkhold-canyon-${d}`, async (page, tools) => (seen[d] = await canyon(page, tools, d)), { query: '?debug' })));
  if (process.exitCode) return;
  // Each difficulty has something of its own at the foot of the cliffs: mist, nothing, or the brood's eggs.
  console.log(`[canyon] foot of the cliffs: ${['easy', 'normal', 'hard'].map((d) => `${d} ${seen[d].foot} (${seen[d].green} green)`).join(', ')}`);
  check(light(seen.easy.foot) > light(seen.normal.foot) * 1.1, 'easy: mist should lie at the foot of the cliffs');
  check(seen.hard.green > seen.normal.green + 15, 'hard: the brood should glow green on the cliffs');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
