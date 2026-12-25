// The yard of Hock and Hoof in the browser: opening it, a job from start to finish, the end of a day, a whole show, the
// prizes, retiring a horse, and what is still there after closing the game.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, saved, horse, offer } = require('./hock-page.cjs');
const job = (page, name) => page.click(`.hh-job:has(strong:text-is("${name}"))`);
const stall = (page, name) => page.click(`.hh-stall:text-is("${name}")`);
const seen = (page) => page.evaluate(() => ((G.prefs.seen = G.prefs.seenJump = true), G.G.savePrefs()));
const onScreen = async (page, what) => {
  const size = page.viewportSize();
  for (const b of await page.locator('.kit-btn').all()) {
    const r = await b.boundingBox();
    assert(r.x >= 0 && r.y >= 0 && r.x + r.width <= size.width + 1 && r.y + r.height <= size.height + 1, `${what}: a button is off the screen`);
  }
};

const days = run('hock-yard', async (page, { shot }) => {
  await open(page);
  await seen(page);
  await button(page, 'Open the yard');
  assert(/Day 1/.test(await text(page, '.hh-day')) && /3 jobs left/.test(await text(page, '.hh-day')));
  await stall(page, 'Bracken');
  await offer(page, 'flat');
  assert(/bay mare, 5 years old/i.test(await text(page, '.hh-about')));
  assert((await page.evaluate(() => (go(1), colours()))) > 25);
  assert.strictEqual(await page.evaluate(() => G.view.actors.length), 3, 'three horses in the yard');
  await shot('yard');
  await job(page, 'Schooling test');
  assert.strictEqual(await page.evaluate(() => `${G.mode} ${G.test.grade} ${G.G.job.horse.name}`), 'ride 1 Bracken', 'the test suits the horse');
  // stopping half way costs nothing
  await page.keyboard.press('KeyP');
  await button(page, 'Back to the yard');
  assert(/3 jobs left/.test(await text(page, '.hh-day')));
  await job(page, 'Schooling test');
  await page.evaluate(() => (rideOn(200), go(3)));
  assert.strictEqual(await page.evaluate(() => G.mode), 'over');
  assert(/Schooling.*\+\d/.test(await text(page, '.hh-gains')), 'the sheet says what it did');
  await page.evaluate(() => look());
  await shot('gains');
  await button(page, 'Back to the yard');
  assert((await horse(page, 'bracken')).schooling > 0.17, 'and it is kept');
  assert(/2 jobs left/.test(await text(page, '.hh-day')));
  assert(await page.locator('.hh-job:has(strong:text-is("Schooling test"))').isDisabled(), 'not twice a day');
  await button(page, 'End the day early');
  assert(/Day 2/.test(await text(page, '.hh-day')) && /Show tomorrow/.test(await text(page, '.hh-day')));
  // closing the game and opening it again: the same yard
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await open(page);
  assert(/Day 2 in the yard/.test(await text(page, '.kit-panel')));
  await button(page, 'Back to the yard');
  await stall(page, 'Honey');
  await page.click('.hh-link:text-is("Retire Honey to the field")');
  await button(page, 'Retire Honey');
  assert(/retired/.test(await text(page, '.hh-about')));
  assert.strictEqual(await page.locator('.hh-stall.is-empty').count(), 1);
  assert((await page.evaluate(() => (go(3), colours()))) > 25);
  await shot('field');
  // practice, and back
  await button(page, 'More');
  await job(page, 'Practice');
  assert.deepStrictEqual(await page.locator('.hh-pick select[aria-label="Horse"] option').allTextContents(), ['Bracken', 'Pewter'], 'a retired horse is not ridden');
  await button(page, 'Back');
  assert(/Day 2/.test(await text(page, '.hh-day')));
  await button(page, 'More');
  await job(page, 'Settings');
  await button(page, 'Start a new yard');
  await button(page, 'Start a new yard');
  assert(/Day 1/.test(await text(page, '.hh-day')) && (await saved(page, 'yard')).horses.length === 3, 'a new yard can be started');
}, { args, query: '?debug' });

const show = run('hock-show', async (page, { shot }) => {
  await open(page);
  // the same rivals and the same luck each time: now and then even a careful rider is only fourth
  await page.evaluate(() => {
    G.page.yard.seed = 7;
    Math.random = G.H.dice(7);
  });
  await seen(page);
  await button(page, 'Open the yard');
  await button(page, 'End the day early');
  await button(page, 'End the day early');
  assert(/Show day/.test(await text(page, '.hh-day')));
  await stall(page, 'Honey');
  await page.evaluate(() => (go(0.5), look()));
  await shot('day');
  await button(page, 'Take Honey');
  const classes = await page.evaluate(() => G.H.Yard.LEVEL[1].classes);
  for (const kind of classes) {
    assert(/To win: /.test(await text(page, '.hh-beat')));
    assert.strictEqual(await page.locator('.hh-places tr').count(), 5, 'five rivals have been');
    if (kind === 'flat') await page.evaluate(() => look()), await shot('class');
    await button(page, kind === 'turnout' ? 'Go as you are' : 'Ride');
    if (kind === 'flat') {
      await page.keyboard.press('KeyP');
      assert.strictEqual(await page.locator('.kit-btn:text-is("Start again")').count(), 0, 'no second try at a show');
      await button(page, 'Ride on');
      await page.evaluate(() => (rideOn(200), go(3)));
    } else if (kind === 'jump') await page.evaluate(() => (jumpOn(300), go(0.1)));
    if (kind !== 'turnout') await button(page, 'See the results');
    assert.strictEqual(await page.locator('.hh-places tr.is-me').count(), 1);
    await page.locator('.kit-btn').first().click();
  }
  await page.evaluate(() => look());
  await shot('prizes');
  const won = await page.locator('.hh-prizes .hh-rosette').count();
  assert(won > 0, 'a careful rider wins something at the first show');
  await button(page, 'Home to the yard');
  assert(/Day 4/.test(await text(page, '.hh-day')));
  const yard = await saved(page, 'yard');
  assert.strictEqual(Object.values(yard.rosettes).reduce((a, b) => a + b, 0), won);
  assert.strictEqual(yard.level, 2, 'the next show is open');
  // the rosettes, and the tack they opened
  await page.click('.hh-wins');
  await page.click('.hh-tack button:has-text("Bottle green")');
  assert.strictEqual((await saved(page, 'yard')).tack, 'green');
  await page.waitForSelector('.hh-night', { state: 'detached' });
  await shot('board');
}, { args, query: '?debug' });

const phone = run('hock-yard-phone', async (page, { shot }) => {
  await open(page);
  await button(page, 'Open the yard');
  await page.evaluate(() => (go(0.5), look()));
  await onScreen(page, 'the yard');
  await shot('yard');
  await page.evaluate(() => ((G.page.yard.day = 3), G.page.open('pewter'), go(0.3), look()));
  await onScreen(page, 'a show day');
  await shot('day');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([days, show, phone]);
