// Riding out in Hock and Hoof, in the browser: from practice and as a job of the yard, looking at things, the notebook, the
// way back to the ring, and a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, saved, practice, horse, offer } = require('./hock-page.cjs');

const whole = run('hock-hack', async (page, { shot }) => {
  await open(page);
  await practice(page, 'Honey');
  await page.click('.hh-tab:text-is("Trails")');
  await button(page, 'Ride out');
  assert.strictEqual(await text(page, '.kit-title'), 'Riding out', 'the first ride explains itself');
  await button(page, 'Ride');
  await page.evaluate(() => (G.begin('hack', { seed: 4 }), look()));
  assert(await page.evaluate(() => !G.view.arena.group.visible), 'the ring is put away');
  await page.evaluate(() => hackOn(8, 2));
  assert((await page.evaluate(() => colours())) > 25);
  // look at the first thing there is
  const what = await page.evaluate(() => {
    const [q] = G.play.trail.sights;
    for (let i = 0; i < 60 && !(G.play.out.view(q) > 0); i++) hackOn(G.play.out.s + 1, 2);
    go(0.1);
    return { what: q.what, hint: document.querySelector('.hh-hint').textContent };
  });
  assert(/Something to your/.test(what.hint), `she is told where to look: ${what.hint}`);
  await page.keyboard.press('Space');
  assert.strictEqual(await page.evaluate(() => G.play.out.seen.length), 1);
  assert.strictEqual(await page.evaluate(() => G.rider.stride), 0, 'Space does not shorten the stride here');
  await page.evaluate(() => (go(0.9), look()));
  await shot('seen');
  assert.strictEqual((await saved(page, 'notebook'))[what.what], 1, 'it is in the notebook');
  await page.evaluate(() => (go(1.5), tap('Space')));
  await page.evaluate(() => hackOn(136, 3));
  assert((await page.evaluate(() => G.play.out.jumped.size)) >= 1, 'a log is jumped');
  await page.evaluate(() => hackOn(G.play.trail.ford[0] - 12, 3));
  await page.evaluate(() => (hackOn(G.play.trail.ford[0] + 2.5, 1), look()));
  assert(await page.evaluate(() => G.play.out.wet > 0), 'through the water');
  await shot('brook');
  await page.keyboard.press('KeyC');
  await page.keyboard.press('KeyC');
  await page.evaluate(() => (hackOn(330, 3), look()));
  await shot('saddle');
  await page.evaluate(() => (hackOn(1e4, 3), go(3), look()));
  assert.strictEqual(await page.evaluate(() => G.mode), 'over', 'home again');
  await page.waitForTimeout(500); // the sheet fades in
  await shot('sheet');
  await button(page, 'Change horse or ride');
  assert(await page.evaluate(() => G.view.arena.group.visible && G.view.ground === undefined), 'back in the ring');
  assert((await page.evaluate(() => colours())) > 25);
}, { args, query: '?debug' });

const job = run('hock-hack-job', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => ((G.prefs.seenHack = true), G.G.savePrefs()));
  await button(page, 'Open the yard');
  await page.click('.hh-stall:text-is("Bracken")');
  const was = await horse(page, 'bracken');
  await offer(page, 'hack');
  await page.click('.hh-job:has(strong:text-is("Ride out"))');
  await page.evaluate(() => (hackOn(1e4, 3), go(3)));
  assert(/Fitness.*\+\d/.test(await text(page, '.hh-gains')));
  await button(page, 'Back to the yard');
  await page.evaluate(() => (go(0.3), look()));
  assert(await page.evaluate(() => G.view.arena.group.visible && G.view.actors.length === 3));
  const now = await horse(page, 'bracken');
  assert(now.fitness > 0.55 && now.trust > 0.35, `it is fitter: ${JSON.stringify([was, now])}`);
  await button(page, 'More');
  await page.click('.hh-job:has(strong:text-is("Notebook"))');
  assert.strictEqual(await page.locator('.hh-book tr').count(), await page.evaluate(() => Object.keys(G.H.SIGHTS).length));
  await page.evaluate(() => look());
  await shot('notebook');
}, { args, query: '?debug' });

const trails = run('hock-hack-trails', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => ((G.prefs.seenHack = true), G.G.savePrefs()));
  await practice(page, 'Honey');
  await page.click('.hh-tab:text-is("Trails")');
  await page.click('.kit-panel button:text-is("Strand")');
  assert(/Tern Strand/.test(await text(page, '.hh-horse')), 'the trail picked is told about');
  await button(page, 'Ride out');
  assert.strictEqual(await page.evaluate(() => G.play.trail.id), 'shore');
  await page.evaluate(() => G.begin('hack', { trail: 'shore', seed: 4 }));
  await page.evaluate(() => (hackOn(150, 3), look()));
  assert((await page.evaluate(() => colours())) > 25);
  await shot('beach');
  // down to the edge of the sea, in canter
  const sea = await page.evaluate(() => {
    const out = G.play.out;
    const line = G.play.trail.path.at;
    G.play.trail.path.at = (s) => {
      const p = line(s);
      return { ...p, x: p.x - Math.sin(p.h) * 4.6, z: p.z - Math.cos(p.h) * 4.6 };
    };
    hackOn(222, 3);
    G.play.trail.path.at = line;
    look();
    return { splash: out.splash, wet: out.wet, pops: document.querySelector('.hh-hud').textContent };
  });
  assert(sea.splash > 1.5 && sea.wet === 0, `through the waves, which are not the stream: ${JSON.stringify(sea)}`);
  await shot('sea');
  await page.evaluate(() => (hackOn(1e4, 3), go(3), look()));
  assert.strictEqual(await page.evaluate(() => G.mode), 'over');
  assert(/a canter in the sea/.test(await text(page, '.hh-total')));
  await page.waitForTimeout(500);
  await shot('beach-sheet');
  await page.evaluate(() => (G.begin('hack', { trail: 'down', seed: 4 }), hackOn(240, 4), look()));
  await shot('down');
  assert.strictEqual(await page.evaluate(() => G.play.trail.ford), null);
  await page.evaluate(() => (hackOn(1e4, 3), go(3)));
  assert(!/through|undefined|null/.test(await text(page, '.hh-total')), 'no water on the down');

  // from the yard, with enough rosettes for two of the three
  await page.evaluate(() => {
    const { yard } = G.page;
    yard.rosettes = { 1: 3 };
    G.page.open('honey');
  });
  await offer(page, 'hack');
  await page.click('.hh-job:has(strong:text-is("Ride out"))');
  assert.strictEqual(await text(page, '.kit-title'), 'Which way?');
  assert(await page.locator('.hh-job:has(strong:text-is("Tern Strand"))').isDisabled(), 'the beach takes more rosettes');
  await page.evaluate(() => look());
  await shot('which');
  await page.click('.hh-job:has(strong:text-is("Skylark Down"))');
  assert.strictEqual(await page.evaluate(() => [G.mode, G.play.trail.id].join()), 'ride,down');
}, { args, query: '?debug' });

const phone = run('hock-hack-phone', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => (G.prefs.seenHack = true));
  await practice(page);
  await page.click('.hh-tab:text-is("Trails")');
  await button(page, 'Ride out');
  await page.evaluate(() => (G.begin('hack', { seed: 4 }), hackOn(24, 2), look()));
  // a phone, a small one, a tablet, and a phone on its side: no button lies over the map
  for (const [width, height] of [[1024, 768], [820, 1180], [360, 560], [915, 412], [412, 839]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => (go(0.1), look()));
    const over = await page.evaluate(() => {
      const map = document.querySelector('.hh-map').getBoundingClientRect();
      return [...document.querySelectorAll('.hh-touch button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width && r.left < map.right && r.right > map.left && r.top < map.bottom && r.bottom > map.top;
      }).map((b) => b.textContent);
    });
    assert.deepStrictEqual(over, [], `${width} by ${height}: buttons over the map`);
  }
  await shot('riding');
  await page.tap('.hh-tap button:text-is("Look")');
  assert(/Nothing there|Sheep/.test(await text(page, '.hh-marks')), 'the Look button looks');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => look());
  await shot('sideways');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, job, trails, phone]);
