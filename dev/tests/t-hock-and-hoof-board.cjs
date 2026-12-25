// The drawing board of Hock and Hoof, in the browser: fences dragged and turned with a real mouse, riding what was drawn,
// what is kept, codes, and a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, saved } = require('./hock-page.cjs');

const board = (page, js) => page.evaluate((s) => new Function('B', `return ${s}`)(G.G.board), js);
/** Where on the screen a place in the ring is. */
const spot = (page, x, z) => page.evaluate(([a, b]) => {
  const r = document.querySelector('.hh-board').getBoundingClientRect();
  const k = r.width / ((G.H.RING.long + G.H.PLAN_PAD) * 2);
  return { x: r.left + r.width / 2 + a * k, y: r.top + r.height / 2 + b * k };
}, [x, z]);
const settle = (page) => page.evaluate(() => (go(0.5), Promise.all(document.getAnimations().map((a) => a.finished))));
const drag = async (page, from, to) => {
  const [a, b] = [await spot(page, ...from), await spot(page, ...to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
};

const whole = run('hock-board', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => Object.assign(G.prefs, { what: 'jump', seenJump: true }));
  await button(page, 'Practice');
  await page.click('.hh-link:text-is("Design a course")');
  await settle(page);
  assert(await board(page, 'B.made.ready && B.design.items.length === 4'));
  await page.evaluate(() => look());
  await shot('new');

  // drag the first fence, and another: it is picked by touching it
  await drag(page, [13, 4], [16, 2]);
  assert.deepStrictEqual(await board(page, '[B.design.items[0].x, B.design.items[0].z, B.picked]'), [16, 2, 0]);
  await drag(page, [-7, -10.5], [-3, -10.5]);
  assert.deepStrictEqual(await board(page, '[B.design.items[2].x, B.design.items[2].z, B.picked]'), [-3, -10.5, 2]);
  // the knob turns it
  await drag(page, [-3 + 4.4, -10.5], [-3 + 4, -10.5 + 2.3]);
  assert.strictEqual(await board(page, 'B.design.items[2].q'), 22);
  // out of the ring it does not go
  await drag(page, [-3, -10.5], [-3, -40]);
  assert(await board(page, 'B.design.items[2].z >= -13'));
  // into another one: it says so, and cannot be ridden
  const other = await board(page, '[B.design.items[1].x + 1, B.design.items[1].z]');
  await drag(page, await board(page, '[B.design.items[2].x, B.design.items[2].z]'), other);
  assert(/^Fence \d: /.test(await text(page, '.hh-note')), await text(page, '.hh-note'));
  assert(await page.isDisabled('.kit-btn:text-is("Ride it")'));
  await settle(page);
  await page.evaluate(() => look());
  await shot('wrong');

  // the keys do the same
  await page.focus('.hh-board');
  await page.keyboard.press('Delete');
  assert.strictEqual(await board(page, 'B.design.items.length'), 3);
  const was = await board(page, 'B.design.items[B.picked].x');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Comma');
  assert.strictEqual(await board(page, 'B.design.items[B.picked].x'), was - 0.5);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Period');

  // the tools
  await page.selectOption('.hh-kit select', 'wall');
  await page.click('.hh-mini[aria-label="Higher"]');
  await page.click('.hh-mini[aria-label="Higher"]');
  assert.deepStrictEqual(await board(page, '[B.design.items[B.picked].type, B.design.items[B.picked].h]'), ['wall', 0.8]);
  await page.click('.hh-mini:text-is("Surprise me")').catch(() => 0);
  await button(page, 'Surprise me');
  assert(await board(page, 'B.made.ready'), 'a surprise can be ridden');
  await page.fill('.hh-name', 'Thistle Corner');
  const code = await board(page, 'HockAndHoof.Design.code(B.design)');
  const fences = await board(page, 'B.made.fences.length');
  await settle(page);
  await page.evaluate(() => look());
  await shot('surprise');

  // ride it
  await button(page, 'Ride it');
  assert(await page.evaluate((n) => G.round && G.play.course.name === 'Thistle Corner' && G.play.course.fences.length === n, fences));
  await page.evaluate(() => (go(4), look()));
  await shot('riding');
  await page.evaluate(() => jumpOn(200, () => G.round.done));
  await page.evaluate(() => go(3));
  assert(/on Thistle Corner/.test(await text(page, '.hh-total')), await text(page, '.hh-total'));
  await settle(page);
  await page.evaluate(() => look());
  await shot('sheet');
  await button(page, 'Other horses and courses');
  assert.strictEqual(await page.evaluate(() => document.querySelector('select[aria-label="Course"]').selectedOptions[0].textContent), 'Thistle Corner');
  assert(/Best so far/.test(await text(page, '.hh-horse')), await text(page, '.hh-horse'));
  assert.strictEqual((await saved(page, 'courses')).length, 1);

  // changing it is another course: the best on it goes
  await page.click('.hh-link:text-is("Change this one")');
  await button(page, 'Done');
  assert(/Best so far/.test(await text(page, '.hh-horse')), 'only looking changes nothing');
  await page.click('.hh-link:text-is("Change this one")');
  await page.click('.hh-mini[aria-label="Higher"]:not(:disabled), .hh-mini[aria-label="Lower"]:not(:disabled)');
  await button(page, 'Done');
  assert(/Not jumped yet/.test(await text(page, '.hh-horse')), await text(page, '.hh-horse'));

  // a code from somebody else, and one that is no code
  await page.click('.hh-link:text-is("Design a course")');
  await button(page, 'Codes');
  await page.fill('.hh-code', 'HH1-NOTIT');
  await button(page, 'Use this code');
  assert(/not a course/.test(await text(page, '.hh-note')));
  await page.fill('.hh-code', code.toLowerCase());
  await shot('codes');
  await button(page, 'Use this code');
  assert.strictEqual(await board(page, 'HockAndHoof.Design.code(B.design)'), code);
  await button(page, 'Done');
  assert.strictEqual((await saved(page, 'courses')).length, 2);
  // one that nobody touched is not kept
  await page.click('.hh-link:text-is("Design a course")');
  await button(page, 'Done');
  assert.strictEqual((await saved(page, 'courses')).length, 2);
  // thrown away
  await page.click('.hh-link:text-is("Change this one")');
  await button(page, 'Throw away');
  await button(page, 'Throw it away');
  assert.strictEqual((await saved(page, 'courses')).length, 1);
  assert.strictEqual(await page.evaluate(() => G.prefs.own), '');

  // from the yard, and back to it
  await button(page, 'Back');
  await button(page, 'Open the yard').catch(() => 0);
  await button(page, 'More');
  await page.click('.hh-job:has(strong:text-is("Design a course"))');
  await button(page, 'Done');
  assert(await page.$('.hh-stalls'), 'back in the yard');
}, { args, query: '?debug' });

const phone = run('hock-board-phone', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => Object.assign(G.prefs, { what: 'jump', seenJump: true }));
  await button(page, 'Practice');
  await page.click('.hh-link:text-is("Design a course")');
  await settle(page);
  // a finger on a fence, and drawn along
  const [a, b] = [await spot(page, 13, 4), await spot(page, 9, 0)];
  await page.evaluate(([p, q]) => {
    const el = document.querySelector('.hh-board');
    const send = (type, { x, y }) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 3, pointerType: 'touch', clientX: x, clientY: y }));
    send('pointerdown', p);
    send('pointermove', q);
    send('pointerup', q);
  }, [a, b]);
  assert.deepStrictEqual(await board(page, '[B.design.items[0].x, B.design.items[0].z]'), [9, 0]);
  await page.evaluate(() => look());
  await shot('up');
  const fits = await page.evaluate(() => {
    const p = document.querySelector('.kit-panel').getBoundingClientRect();
    return p.left >= 0 && p.right <= innerWidth && [...document.querySelectorAll('.hh-kit button, .hh-kit select')].every((q) => q.getBoundingClientRect().height >= 40 && q.getBoundingClientRect().right <= p.right);
  });
  assert(fits, 'the tools fit and can be hit');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, phone]);
