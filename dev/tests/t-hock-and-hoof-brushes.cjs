// Grooming in Hock and Hoof, in the browser: with a real mouse, from the yard, at a show, and with a finger on a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, horse, offer } = require('./hock-page.cjs');

/** Rub over the horse with the brush in hand, row by row over its whole side, at the pace of a hand. */
const scrub = (page, times = 1) => page.evaluate((n) => {
  const p = G.play;
  const rows = [];
  let cells = 0;
  p.pointer('up', 0, 0);
  for (let y = -0.85; y < 0.8; y += 0.1) {
    const on = [];
    for (let x = -0.9; x < 0.9; x += 0.03) if ((p.pointer('move', x, y), G.step(1 / 60, false), p.hit)) on.push(x);
    cells += on.length;
    if (on.length) rows.push([y, on[0], on[on.length - 1]]);
  }
  const wide = 0.045 / (2.7 * Math.max(0.3, G.view.three.aspect / 1.78)); // about 4 cm of horse a frame
  for (let k = 0; k < n; k++) for (const [y, x0, x1] of rows) for (let x = x0; x <= x1 && G.mode === 'ride'; x += wide) {
    // the comb stays off its legs and its head
    const bony = p.tool === 'comb' && p.hit && (p.hit.on[1] < 0.84 || p.hit.on[0] > 0.86);
    p.pointer(bony ? 'up' : p.down ? 'move' : 'down', x, y);
    G.step(1 / 60, false);
  }
  p.pointer('up', 0, 0);
  return cells;
}, times);

const whole = run('hock-brushes', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => Object.assign(G.page.yard.horses[0], { mud: 0.8, shine: 0.15 }));
  await button(page, 'Open the yard');
  await page.click('.hh-stall:text-is("Bracken")');
  await offer(page, 'groom');
  await page.evaluate(() => (go(0.3), look()));
  await shot('muddy');
  await page.click('.hh-job:has(strong:text-is("Groom"))');
  assert.strictEqual(await text(page, '.kit-title'), 'Grooming', 'the first time explains itself');
  await button(page, 'Start');
  await page.evaluate(() => go(0.3));
  // the mouse itself: over the horse, down, and round and round
  const clean = () => page.evaluate(() => G.play.g.clean(0));
  await page.mouse.move(600, 300);
  await page.mouse.down();
  for (let i = 0; i < 90; i++) {
    await page.mouse.move(600 + Math.cos(i * 0.5) * 60, 300 + Math.sin(i * 0.5) * 34);
    await page.evaluate(() => G.step(1 / 60, false));
  }
  await page.mouse.up();
  const some = await clean();
  assert(some > 0.02, `the mouse rubs mud off: ${some}`);
  await page.evaluate(() => (go(0.2), look()));
  await shot('at-work');
  await page.evaluate(() => (G.play.pointer('move', 0.95, 0.9), go(0.1)));
  assert(await page.evaluate(() => G.play.hit === null), 'beside the horse there is no horse');
  // comb, then brush, both sides
  assert((await scrub(page)) > 60, 'most of the side can be reached');
  await page.click('.hh-tool:has-text("Soft brush")');
  await scrub(page, 2);
  assert((await clean()) > 0.7, `one side is clean: ${await clean()}`);
  await page.click('.hh-tool:has-text("Other side")');
  await page.keyboard.press('Digit1');
  await scrub(page);
  await page.keyboard.press('Digit2');
  await scrub(page, 2);
  await page.evaluate(() => look());
  await shot('clean');
  // ask it where it likes it best
  const found = await page.evaluate(() => {
    const { g } = G.play;
    const spot = g.loved.find((l) => l.always);
    if (!spot.found) {
      let [near, best] = [9, null];
      G.play.pointer('up', 0, 0);
      for (let y = -0.8; y < 0.9; y += 0.05) for (let x = -0.7; x < 0.7; x += 0.03) {
        G.play.pointer('move', x, y);
        G.step(1 / 60, false);
        const { hit } = G.play;
        const d = hit ? Math.hypot(hit.on[0] - spot.x, hit.on[1] - spot.y) : 9;
        if (d < near) (near = d), (best = [x, y]);
      }
      G.play.pointer('down', ...best);
      for (let i = 0; i < 200 && !spot.found; i++) (G.play.pointer('move', best[0] + Math.cos(i * 0.4) * 0.02, best[1] + Math.sin(i * 0.4) * 0.035), G.step(1 / 60, false));
    }
    return { found: spot.found, mood: g.mood, eyes: G.view.actors[0].eyes };
  });
  assert(found.found, 'the place it always loves can be found');
  await page.evaluate(() => G.mode === 'ride' && G.play.key('Digit4'));
  await page.evaluate(() => (go(1.6), look()));
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await shot('done');
  assert(/Shine/.test(await text(page, '.hh-gains')));
  await button(page, 'Back to the yard');
  const now = await horse(page, 'bracken');
  assert(now.mud < 0.25 && now.shine > 0.6 && now.likes, JSON.stringify(now));
  assert(/Loves having/.test(await text(page, '.hh-about')), 'the yard remembers what it loves');
  assert(await page.evaluate(() => G.page.yard.done.length === 1 && !document.querySelector('.hh-bench').children.length));
  await page.evaluate(() => (go(0.3), look()));
  await shot('back');
  // and riding is as it was: reins, gaits and no brushes
  await page.evaluate(() => ((G.prefs.seen = true), G.begin('ring', { free: true }), go(0.5)));
  assert(await page.evaluate(() => G.rider && !document.querySelector('.hh-hud').classList.contains('is-hands')));
}, { args, query: '?debug' });

const show = run('hock-turnout', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => ((G.prefs.seenGroom = true), (G.page.yard.day = 3), Object.assign(G.page.yard.horses[1], { mud: 0.5, shine: 0.3 })));
  await button(page, 'Open the yard');
  await page.click('.hh-stall:text-is("Pewter")');
  await button(page, 'Take Pewter');
  assert.strictEqual(await text(page, '.kit-title'), 'Best turned out');
  await shot('class');
  await button(page, 'Groom Pewter first');
  await scrub(page);
  await page.keyboard.press('Digit2');
  await scrub(page, 2);
  await page.keyboard.press('Digit3');
  await scrub(page, 2);
  await page.keyboard.press('Digit4');
  await page.evaluate(() => go(1.6));
  const x = await horse(page, 'pewter').catch(() => null);
  await button(page, 'Go before the judge');
  assert(/place/.test(await text(page, '.kit-title')));
  await page.evaluate(() => look());
  await shot('placed');
  assert(await page.evaluate(() => G.page.yard.horses[1].mud < 0.4), JSON.stringify(x));
  await button(page, 'Next: jumping');
}, { args, query: '?debug' });

const phone = run('hock-brushes-phone', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => ((G.prefs.seenGroom = true), Object.assign(G.page.yard.horses[2], { mud: 0.9, shine: 0.1 })));
  await button(page, 'Open the yard');
  await page.click('.hh-stall:text-is("Honey")');
  await offer(page, 'groom');
  await page.click('.hh-job:has(strong:text-is("Groom"))');
  await page.evaluate(() => (go(0.3), look()));
  await shot('up');
  assert(await page.evaluate(() => document.querySelector('.hh-touch').hidden), 'no reins in the way');
  assert((await scrub(page)) > 20);
  assert(await page.evaluate(() => G.play.g.clean(0) > 0.1));
  const wide = await page.evaluate(() => [...document.querySelectorAll('.hh-tool')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 44; }));
  assert(wide, 'the buttons fit');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => (go(0.1), look()));
  await shot('sideways');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, show, phone]);
