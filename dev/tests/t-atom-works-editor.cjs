const { run, sleep } = require('./harness.cjs');
const SOL = require('./atom-works-solutions.cjs');

run('aw-ux', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForFunction(() => window.__atomWorks);
  await page.evaluate(() => window.__atomWorks.load('spark', { arms: [], glyphs: [], tracks: [] }));
  await sleep(200);
  let box, geo;
  const measure = async () => {
  box = await page.locator('canvas.aw-board').boundingBox();
  geo = await page.evaluate(() => {
    const c = document.querySelector('canvas.aw-board');
    const w = c.clientWidth;
    const h = c.clientHeight;
    const S = Math.sqrt(3);
    const size = Math.max(9, Math.min((w - 16) / (S * 13.5), (h - 16) / (1.5 * 8 + 2)));
    return { size, ox: (w - S * size * 13.5) / 2 + (S * size) / 2, oy: (h - size * 14) / 2 + size };
  });
  };
  await measure();
  const at = (q, r) => ({ x: box.x + geo.ox + Math.sqrt(3) * geo.size * (q + r / 2), y: box.y + geo.oy + 1.5 * geo.size * r });
  const design = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__atomWorks.design)));

  // 1. Place a charger turned with the wheel; the ghost shows both cells.
  await page.locator('.aw-part', { hasText: 'Upgrade Bay' }).click();
  let p = at(6, 5);
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel(0, 120);
  await sleep(50);
  await page.mouse.wheel(0, 120);
  await sleep(100);
  await shot('ghost-charger');
  await page.mouse.click(p.x, p.y);
  let d = await design();
  console.log('charger placed:', JSON.stringify(d.glyphs[0]));

  // 2. Place an arm: length 3 with ], turned once with Q.
  await page.locator('.aw-part', { hasText: 'Arm' }).first().click();
  p = at(3, 2);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('BracketRight');
  await page.keyboard.press('BracketRight');
  await page.keyboard.press('KeyQ');
  await sleep(100);
  await shot('ghost-arm');
  await page.mouse.click(p.x, p.y);
  d = await design();
  console.log('arm placed:', JSON.stringify({ q: d.arms[0].q, r: d.arms[0].r, dir: d.arms[0].dir, len: d.arms[0].len }));

  await sleep(100);
  await measure();
  // 3. Drag the charger and turn it mid-drag; the ghost shows the whole glyph.
  const c0 = at(6, 5);
  await page.mouse.move(c0.x, c0.y);
  await page.mouse.down();
  const c1 = at(8, 4);
  await page.mouse.move(c1.x, c1.y, { steps: 6 });
  await page.mouse.wheel(0, 120);
  await sleep(120);
  await shot('ghost-drag');
  await page.mouse.up();
  d = await design();
  console.log('charger after drag+turn:', JSON.stringify(d.glyphs[0]));

  // 4. Palette: groups for a plain arm (no Extend, no Track), open Pivot, hover hint.
  await page.locator('.aw-row:not(.aw-row--head) .aw-cell').first().click();
  const chips = await page.locator('.aw-group').allInnerTexts();
  console.log('groups for a plain arm:', chips.map((t) => t.split('\n')[0]).join(' | '));
  await page.locator('.aw-group', { hasText: 'Pivot' }).click();
  console.log('pivot open shows:', await page.locator('.aw-groupwrap.is-open .aw-ins').allInnerTexts());
  await page.locator('.aw-groupwrap.is-open .aw-ins', { hasText: 'R' }).first().hover();
  console.log('hint on hover R:', await page.locator('.aw-palette__hint').innerText());
  console.log('R button tooltip:', await page.locator('.aw-groupwrap.is-open .aw-ins', { hasText: 'R' }).first().getAttribute('title'));
  await shot('palette');
  // Piston selected: Extend appears.
  await page.locator('.aw-part', { hasText: 'Piston' }).click();
  p = at(9, 2);
  await page.mouse.click(p.x, p.y);
  console.log('groups for a piston:', (await page.locator('.aw-group').allInnerTexts()).map((t) => t.split('\n')[0]).join(' | '));
  // Nothing selected: every group.
  await page.keyboard.press('Escape');
  console.log('groups with nothing selected:', await page.locator('.aw-group').count());

  // 5. The new glyphs at work.
  for (const [id, wait] of [['spark', 1600], ['fusion', 4800], ['neutral', 2900], ['wire', 3600], ['standard', 3000]]) {
    await page.evaluate(([id, sol]) => window.__atomWorks.load(id, sol), [id, SOL[id]]);
    await sleep(150);
    await page.getByRole('button', { name: 'Run' }).click();
    await sleep(wait);
    await shot(`run-${id}`);
    await page.getByRole('button', { name: 'Reset' }).last().click();
  }
  // Puzzle list has 25 entries (plus the lab).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
  console.log('puzzle list entries:', await page.locator('.aw-list__item').count());
}, { query: '?debug' });
