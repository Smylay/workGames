// Riding to music in Hock and Hoof, in the browser: a tune ridden with real key events, the strip, the band, what is saved,
// a job of the yard, a class at a show, and a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, saved } = require('./hock-page.cjs');

/** Teach the page to press what the strip asks for. slip: seconds late. skip: leave out every nth. */
const teach = (page) => page.evaluate(() => {
  const CODE = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', long: 'KeyE', steady: 'KeyQ', change: 'Space' };
  const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  window.danceOn = (secs, { slip = 0, skip = 0 } = {}) => {
    for (let t = 0; t < secs && G.mode === 'ride' && !G.play.dance.done; t += 1 / 60) {
      const d = G.play.dance;
      d.cues.forEach((q, i) => {
        if (skip && i % skip === skip - 1) return;
        if (q.q === null && q.off === null && !q.pressed && d.t >= q.t + slip) {
          q.pressed = true;
          send('keydown', CODE[q.key]);
          if (!q.to) send('keyup', CODE[q.key]);
        }
        if (q.held && d.t >= q.t2 + slip) send('keyup', CODE[q.key]);
      });
      G.step(1 / 60, false);
    }
  };
});
const settle = (page) => page.evaluate(() => (go(0.3), Promise.all(document.getAnimations().map((a) => a.finished))));

const whole = run('hock-music', async (page, { shot }) => {
  await open(page);
  await teach(page);
  await button(page, 'Practice');
  await page.click('.hh-tab:text-is("Music")');
  await page.click('.kit-panel button:text-is("Country dance")');
  await settle(page);
  await page.evaluate(() => look());
  await shot('menu');
  await button(page, 'Strike up');
  // the first time it says how, and offers the sound
  assert(/reaches the ring/.test(await text(page, '.hh-keys')));
  await page.click('.kit-panel button:text-is("On")');
  await page.evaluate(() => {
    window.heard = [];
    const { sound } = G.G;
    const { play } = sound;
    sound.play = (voice, midi, at, ...rest) => (heard.push([voice, at - sound.now()]), play(voice, midi, at, ...rest));
  });
  await button(page, 'Ride');
  assert.strictEqual(await page.evaluate(() => G.play.song.level), 2);
  await page.waitForFunction(() => G.G.sound.now() !== null, null, { timeout: 5000 });
  await page.evaluate(() => danceOn(14));
  // counted in, then the bass and the chords, and always a little before they are due
  const heard = await page.evaluate(() => heard);
  assert(heard.some(([v]) => v === 'bass') && heard.some(([v]) => v === 'chord') && heard.some(([v]) => v === 'tune'), 'the band plays');
  assert(heard.every(([, early]) => early < 0.4), 'nothing is handed over long before it is due');
  assert(await page.evaluate(() => G.play.dance.full >= 3), 'more of the band joins in');
  await page.evaluate(() => (danceOn(1.2), look()));
  await shot('riding');
  // a pause stops the song where it is
  const at = await page.evaluate(() => G.play.dance.t);
  await page.keyboard.press('KeyP');
  await page.evaluate(() => go(2));
  assert.strictEqual(await page.evaluate(() => G.play.dance.t), at);
  await button(page, 'Ride on');
  // leaving out some, and pressing what nobody asked for
  await page.evaluate(() => danceOn(24, { skip: 3 }));
  const before = await page.evaluate(() => G.play.dance.strays);
  await page.evaluate(() => (tap('Space'), tap('Space'), look()));
  await shot('missed');
  assert(await page.evaluate((n) => G.play.dance.strays > n && G.play.dance.full < 4, before), 'and some leave again');
  await page.evaluate(() => danceOn(300));
  await settle(page);
  await page.evaluate(() => look());
  const score = parseInt(await text(page, '.hh-total b'), 10);
  assert(score > 60 && score < 97, `${score}%`);
  assert(await page.evaluate(() => { const { x, z } = G.view.horse.at; return Math.hypot(x, z) < 1.5 && G.view.horse.doing === 'halt'; }), 'it stands at X');
  await shot('sheet');
  // the same tune again, and better
  const title = await page.evaluate(() => G.play.song.title);
  await button(page, 'Same again');
  assert.strictEqual(await page.evaluate(() => G.play.song.title), title);
  await page.evaluate(() => danceOn(300, { slip: 0.03 }));
  const better = parseInt(await text(page, '.hh-total b'), 10);
  assert(better > 95 && /It was \d+%/.test(await text(page, '.hh-total')), `${better}%`);
  await button(page, 'Change horse or tune');
  assert((await text(page, '.hh-horse')).includes(`Best so far: ${better}%`));
}, { args, query: '?debug' });

const work = run('hock-music-yard', async (page, { shot }) => {
  await open(page);
  await teach(page);
  await page.evaluate(() => Object.assign(G.prefs, { seen: true, seenGroom: true, seenJump: true, seenMusic: true }));
  // a day with music on offer
  await page.evaluate(() => {
    G.page.yard.offers = ['flat', 'jump', 'music', 'groom'];
    G.page.open();
  });
  const was = await page.evaluate(() => G.page.yard.horses[0].schooling);
  await page.click('.hh-stalls button >> nth=0');
  await page.click('.hh-job:has(strong:text-is("Ride to music"))');
  assert.strictEqual(await page.evaluate(() => G.play.song.level), 1, 'a green horse gets a first tune');
  await page.evaluate(() => danceOn(300));
  await page.locator('.kit-btn').first().click();
  assert(await page.evaluate((n) => G.page.yard.horses[0].schooling > n, was), 'the horse learned from it');
  assert.strictEqual((await saved(page, 'yard')).done.length, 1);
  // every other show has it as a class
  await page.evaluate(() => {
    const { yard } = G.page;
    Object.assign(yard, { day: 6, level: 2, done: [], seed: 7 });
    G.page.open();
  });
  await page.click('.hh-stalls button:has-text("Honey")');
  await button(page, 'Take Honey');
  await button(page, 'Go as you are');
  await button(page, 'See the results').catch(() => 0);
  await page.locator('.kit-btn').first().click();
  assert(/Ride to music/i.test(await text(page, '.kit-panel')), await text(page, '.kit-panel'));
  await button(page, 'Ride');
  await page.evaluate(() => danceOn(300));
  await button(page, 'See the results');
  assert.strictEqual(await page.locator('.hh-places tr.is-me').count(), 1);
  await shot('class');
}, { args, query: '?debug' });

const phone = run('hock-music-phone', async (page, { shot }) => {
  await open(page);
  await teach(page);
  await page.evaluate(() => Object.assign(G.prefs, { what: 'music', seenMusic: true }));
  await button(page, 'Practice');
  await button(page, 'Strike up');
  // with fingers: the buttons for faster and slower, a long press for long strides, and the rein for turns
  const press = (label) => page.evaluate((l) => [...document.querySelectorAll('.hh-touch button')].find((b) => b.textContent === l).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), label);
  await page.evaluate(() => { while (G.play.dance.t < 0) G.step(1 / 60, false); });
  await press('Faster');
  assert(await page.evaluate(() => G.play.dance.cues[0].q === 1), 'the first key, by finger');
  await page.evaluate(() => { while (G.play.dance.t < G.play.dance.cues[1].t) G.step(1 / 60, false); });
  await press('Long');
  await page.evaluate(() => go(0.5));
  assert(await page.evaluate(() => G.play.dance.cues[1].held), 'held by finger');
  await page.evaluate(() => look());
  await shot('riding');
  const clear = await page.evaluate(() => {
    const a = document.querySelector('.hh-strip').getBoundingClientRect();
    return [...document.querySelectorAll('.hh-pads button, .hh-map, .hh-now')].every((el) => {
      const b = el.getBoundingClientRect();
      return b.right <= a.left || b.left >= a.right || b.bottom <= a.top || b.top >= a.bottom;
    }) && a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight;
  });
  assert(clear, 'nothing lies over the strip');
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.evaluate(() => (go(0.1), look()));
  await shot('wide');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, work, phone]);
