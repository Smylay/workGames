// Hock and Hoof's show jumping in the browser: a course from the menu to the sheet with real keys, poles that fall, the
// marks on the sand, and what is saved.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, practice, horse } = require('./hock-page.cjs');

run('hock-jump', async (page, { shot }) => {
  await open(page);
  await practice(page, 'Honey');
  await page.click('.hh-tab:text-is("Show jumping")');
  assert.strictEqual(await page.locator('.hh-pick select[aria-label="Course"] option').count(), 6, 'six courses to pick from');
  await page.selectOption('.hh-pick select[aria-label="Course"]', '1');
  assert(/Not jumped yet/.test(await text(page, '.hh-horse')));
  await page.evaluate(() => look());
  await shot('menu');
  await button(page, 'Jump the course');
  assert.strictEqual(await text(page, '.kit-title'), 'How to jump', 'the first course starts with how to jump');
  await shot('how');
  await button(page, 'Ride');
  assert(/Fence 1 of 6/.test(await text(page, '.hh-now')));
  assert(/Start with.*canter/.test(await text(page, '.hh-hint')), await text(page, '.hh-hint'));
  // in sight of a fence: marks on the sand, a flag over it, advice with a key cap and no stray text
  const seen = await page.evaluate(() => {
    const hints = new Set();
    jumpOn(60, () => {
      hints.add(document.querySelector('.hh-hint').textContent);
      return G.round.next === 2 && G.round.sight && !G.round.sight.bend && G.round.sight.d < 14;
    });
    return { marks: G.jumps.group.children.some((m) => m.part === 'guide' && m.visible), flag: document.querySelector('.hh-flag b').textContent, faults: G.round.total, hints: [...hints] };
  });
  assert(seen.marks && seen.flag === '3' && seen.faults === 0, JSON.stringify(seen));
  assert(!seen.hints.some((t) => /\[object|undefined|NaN/.test(t)), `a hint is broken: ${seen.hints}`);
  assert(seen.hints.some((t) => /That fits|hold for/.test(t)), `no advice about strides: ${seen.hints}`);
  await page.evaluate(() => look());
  await shot('sight');
  await page.evaluate(() => (jumpOn(20, () => G.view.horse.doing === 'jump'), go(0.3), look()));
  await shot('air');
  // a pole comes down and lies on the ground
  const pole = await page.evaluate(() => {
    G.jumps.knock(5, 1);
    const n = G.jumps.fallen;
    go(2);
    return n;
  });
  assert.strictEqual(pole, 1);
  await page.evaluate(() => (jumpOn(200), go(0.1)));
  assert.strictEqual(await page.evaluate(() => G.mode), 'over', 'the course ends in the sheet');
  const end = await page.evaluate(() => ({ total: G.round.total, marks: G.round.marks.length }));
  assert(end.total <= 4, `a careful round on Honey gets ${end.total} faults`);
  assert.strictEqual(await page.locator('.hh-list tr').count(), end.marks);
  await page.evaluate(() => look());
  await shot('sheet');
  assert.strictEqual((await horse(page, 'honey')).best.c1, end.total);
  await button(page, 'Jump it again');
  assert.strictEqual(await page.evaluate(() => G.jumps.fallen), 0, 'the pole is back up');
  // badly ridden: faults, but it always goes on
  const rough = await page.evaluate(() => {
    G.prefs.horse = 'bracken';
    G.prefs.course = 4;
    G.begin('jump');
    jumpOn(75, null, true);
    return { faults: G.round.faults, mode: G.mode };
  });
  assert(rough.faults >= 8 && rough.mode === 'ride', JSON.stringify(rough));
  await page.keyboard.press('KeyP');
  await button(page, 'Start again');
  assert.strictEqual(await page.evaluate(() => G.round.faults), 0);
  await page.keyboard.press('KeyP');
  await button(page, 'Stop riding');
  assert.strictEqual(await page.evaluate(() => G.jumps.group.children.filter((m) => m.visible).length), 0, 'the ring is cleared');
}, { args, query: '?debug' });
