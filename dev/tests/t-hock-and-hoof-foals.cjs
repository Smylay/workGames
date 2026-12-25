// Families in Hock and Hoof, in the browser: choosing a pair, the birth and the name, growing up, who lives in a stall and
// who in the field, a horse looking for a home, the coat book, and all of it on a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, saved, horse, offer } = require('./hock-page.cjs');
const stall = (page, name) => page.click(`.hh-stall:text-is("${name}")`);
const link = (page, name) => page.click(`.hh-link:text-is("${name}")`);
const more = async (page, name) => (await button(page, 'More'), page.click(`.hh-job:has(strong:text-is("${name}"))`));
const settle = (page) => page.evaluate(() => (go(1), look(), document.querySelectorAll('.hh-night').forEach((v) => v.remove())));
const fits = async (page, what) => {
  const size = page.viewportSize();
  for (const b of await page.locator('.kit-btn').all()) {
    const r = await b.boundingBox();
    assert(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= size.width + 1 && r.y + r.height <= size.height + 1, `${what}: a button is off the screen`);
  }
};

const breeding = run('hock-foals', async (page, { shot }) => {
  await open(page);
  await button(page, 'Open the yard');
  await stall(page, 'Bracken');
  await link(page, 'Find Bracken a match');
  assert.strictEqual(await page.evaluate(() => G.view.actors.length), 2, 'the pair stand together');
  const names = await page.locator('.hh-breed .hh-stalls').nth(1).locator('.hh-stall').allTextContents();
  assert(names.length === 3 && names[0] === 'Pewter', `one of ours and two visitors: ${names}`);
  const before = await text(page, '.hh-odds');
  await stall(page, names[2]);
  assert.notStrictEqual(await text(page, '.hh-odds'), before, 'another stallion, other odds');
  await settle(page);
  await shot('pair');
  await fits(page, 'breeding');
  await stall(page, 'Pewter');
  await button(page, 'Breed Bracken');
  assert(/due in 5 days/.test(await text(page, '.kit-panel')));
  await button(page, 'Back to the yard');
  assert(/In foal to Pewter/.test(await text(page, '.hh-about')));
  assert((await horse(page, 'bracken')).foal.due === 6);
  // three days before, she is not ridden
  for (let d = 0; d < 2; d++) await button(page, 'End the day early');
  await button(page, 'Skip the show');
  await offer(page, 'flat');
  assert(await page.locator('.hh-job:has(strong:text-is("Schooling test"))').isDisabled());
  assert(/near her time/.test(await text(page, '.hh-jobs')));
  await button(page, 'End the day early');
  await button(page, 'End the day early');
  // the foal: closing the game before it has a name loses nothing
  assert(/A filly|A colt/.test(await text(page, '.kit-title')));
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await open(page);
  await button(page, 'Back to the yard');
  assert(/A filly|A colt/.test(await text(page, '.kit-title')), 'still to be named');
  await settle(page);
  await shot('born');
  await link(page, 'Think of another');
  await page.fill('.hh-name', 'Pip  Squeak ');
  await page.press('.hh-name', 'Enter');
  assert.strictEqual(await text(page, '.kit-title'), 'Pip Squeak');
  const yard = await saved(page, 'yard');
  assert(!yard.newborn && Object.values(yard.book)[0].name === 'Pip Squeak');
  assert(/born last night/.test(await text(page, '.hh-about')));
  assert(await page.evaluate(() => G.view.actors[0].age < 0.2 && G.view.actors[1].id === 'bracken'), 'a foal stands with its mother');
  await settle(page);
  await shot('foal');
  // the book
  await more(page, 'Coat book');
  assert(/1 of 22/.test(await text(page, '.kit-panel')));
  await page.click('.hh-coats button:not(.is-blank)');
  assert(/First bred here: Pip Squeak, day 6/.test(await text(page, '.hh-page')));
  await shot('book');
  await button(page, 'Back');
  // four years on
  await page.evaluate(() => {
    for (let i = 0; i < 25; i++) G.H.Yard.endDay(G.page.yard);
    G.page.open(G.page.yard.horses.find((x) => x.from).id);
  });
  assert(/Living in the field/.test(await text(page, '.hh-idle')), 'grown, and no stall');
  await stall(page, 'Pewter');
  await link(page, 'Turn Pewter out to the field');
  await stall(page, 'Pip Squeak');
  await link(page, 'Bring Pip Squeak in to a stall');
  await offer(page, 'flat');
  await page.click('.hh-job:has(strong:text-is("Schooling test"))');
  await page.evaluate(() => ((G.prefs.seen = true), go(0.1)));
  assert(await page.evaluate(() => G.G.job.horse.name === 'Pip Squeak' && !!G.view.rig.seat.rider), 'and is ridden');
  await page.evaluate(() => G.page.open('pewter'));
  await settle(page);
  await shot('field');
  await link(page, 'Find Pewter a new home');
  await button(page, 'Say goodbye to Pewter');
  assert(!(await horse(page, 'pewter')));
}, { args, query: '?debug' });

const stranger = run('hock-stranger', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => {
    const y = G.page.yard;
    y.horses[2].retired = true;
    while (!y.looking) G.H.Yard.endDay(y);
    G.page.open('bracken');
  });
  await button(page, 'Open the yard').catch(() => {});
  const name = await page.evaluate(() => G.page.yard.looking.name);
  await stall(page, `Meet ${name}`);
  await settle(page);
  await shot('meet');
  await button(page, `Take ${name} in`);
  assert.strictEqual(await text(page, '.kit-title'), name);
  assert(await page.evaluate((n) => G.view.actors[0].id === G.page.yard.horses.find((x) => x.name === n).id, name));
  assert.strictEqual(await page.locator('.hh-stall.is-new').count(), 0);
  assert((await page.evaluate(() => (go(0.5), colours()))) > 25);
}, { args, query: '?debug' });

const phone = run('hock-foals-phone', async (page, { shot }) => {
  await open(page);
  await button(page, 'Open the yard');
  await stall(page, 'Honey');
  await link(page, 'Find Honey a match');
  await settle(page);
  await shot('pair');
  await fits(page, 'breeding on a phone');
  await page.click('.kit-btn:text-is("Breed Honey")');
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) G.H.Yard.endDay(G.page.yard);
    G.page.open();
  });
  await settle(page);
  await shot('born');
  await fits(page, 'naming on a phone');
  await button(page, 'Welcome to the yard');
  await fits(page, 'the yard on a phone');
  await more(page, 'Coat book');
  await shot('book');
  await fits(page, 'the book on a phone');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([breeding, stranger, phone]);
