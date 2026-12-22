const { run, sleep } = require('./harness.cjs');
const SOLUTIONS = require('./atom-works-solutions.cjs');

run(
  'aw-ui',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/atom-works'));
    await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
    await shot('list');
    console.log('puzzles:', await page.locator('.aw-list__item').count(), 'locked:', await page.locator('.aw-list__item:disabled').count());
    await page.getByRole('button', { name: /First Delivery/ }).click();
    await sleep(200);

    const box = await page.locator('canvas.aw-board').boundingBox();
    const geo = await page.evaluate(() => {
      const c = document.querySelector('canvas.aw-board');
      const w = c.clientWidth;
      const h = c.clientHeight;
      const S = Math.sqrt(3);
      const size = Math.max(9, Math.min((w - 16) / (S * 13.5), (h - 16) / (1.5 * 8 + 2)));
      return { size, ox: (w - S * size * 13.5) / 2 + (S * size) / 2, oy: (h - size * 14) / 2 + size };
    });
    const at = (q, r) => ({ x: box.x + geo.ox + Math.sqrt(3) * geo.size * (q + r / 2), y: box.y + geo.oy + 1.5 * geo.size * r });
    const click = async (q, r, button = 'left') => {
      const p = at(q, r);
      await page.mouse.click(p.x, p.y, { button });
    };
    const design = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__atomWorks.design)));
    const status = () => page.locator('.aw-status').innerText();

    // Place an arm on (3,4), refused on the input (1,4).
    await page.locator('.aw-part', { hasText: 'Arm' }).click();
    await click(1, 4);
    console.log('on input:', (await status()).replace(/\s+/g, ' '));
    await click(3, 4);
    let d = await design();
    console.log('arm placed at', d.arms[0].q, d.arms[0].r);
    // Turn to W (3 x Q), length 2.
    for (let i = 0; i < 3; i++) await page.keyboard.press('KeyQ');
    await page.keyboard.press('BracketRight');
    d = await design();
    console.log('dir/len', d.arms[0].dir, d.arms[0].len);
    // Program with keys.
    await page.locator('.aw-row:not(.aw-row--head) .aw-cell').first().click();
    for (const k of 'GRRRDLLL') await page.keyboard.press(`Key${k}`);
    // Invalid instruction on a plain arm.
    await page.keyboard.press('KeyE');
    console.log('E on plain arm:', (await status()).replace(/\s+/g, ' '));
    // Insert/remove steps.
    await page.locator('.aw-row:not(.aw-row--head) .aw-cell').nth(1).click();
    await page.keyboard.press('Insert');
    console.log('after insert:', (await design()).arms[0].prog.slice(0, 10).join('|'));
    await page.keyboard.press('Shift+Delete');
    console.log('after remove:', (await design()).arms[0].prog.slice(0, 10).join('|'));
    // Undo twice brings back the inserted gap, redo removes it.
    await page.keyboard.press('Control+z');
    console.log('after undo:', (await design()).arms[0].prog.slice(0, 10).join('|'));
    await page.keyboard.press('Control+y');
    console.log('after redo:', (await design()).arms[0].prog.slice(0, 10).join('|'));
    await shot('delivery-edit');

    // Drag the arm to (3,5) and back with undo.
    await page.keyboard.press('Escape');
    let p = at(3, 4);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    const p2 = at(3, 5);
    await page.mouse.move(p2.x, p2.y, { steps: 6 });
    await page.mouse.up();
    d = await design();
    console.log('dragged to', d.arms[0].q, d.arms[0].r);
    await page.keyboard.press('Control+z');
    d = await design();
    console.log('undo drag ->', d.arms[0].q, d.arms[0].r);

    // Step, step back, finish.
    await page.getByRole('button', { name: 'Step ▶' }).click();
    await sleep(500);
    await page.getByRole('button', { name: 'Step ▶' }).click();
    await sleep(500);
    console.log('after 2 steps:', (await status()).replace(/\s+/g, ' '));
    await page.keyboard.press('Shift+KeyS');
    console.log('after step back:', (await status()).replace(/\s+/g, ' '));
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Puzzle solved');
    console.log('solved:', (await page.locator('.kit-overlay:not([hidden]) .kit-stats').innerText()).replace(/\s+/g, ' '));
    await page.getByRole('button', { name: /Next: Docking Practice/ }).click();
    await sleep(200);

    // Copy / paste a program between arms on puzzle 2.
    await page.locator('.aw-part', { hasText: 'Arm' }).click();
    await click(3, 2);
    await page.locator('.aw-part', { hasText: 'Arm' }).click();
    await click(6, 6);
    await page.locator('.aw-row:not(.aw-row--head)').nth(0).locator('.aw-cell').first().click();
    for (const k of 'GRLD') await page.keyboard.press(`Key${k}`);
    await page.keyboard.press('Control+c');
    await page.locator('.aw-row:not(.aw-row--head)').nth(1).locator('.aw-cell').first().click();
    await page.keyboard.press('Control+v');
    d = await design();
    console.log('pasted:', d.arms[1].prog.slice(0, 5).join('|'));

    // Coupler placement and turning.
    await page.locator('.aw-part', { hasText: 'Coupler' }).click();
    await click(5, 4);
    await page.keyboard.press('KeyQ');
    d = await design();
    console.log('bonder', JSON.stringify(d.glyphs[0]));
    await page.keyboard.press('Delete');
    console.log('glyphs after delete:', (await design()).glyphs.length);

    // Track drawing on Long Haul (via debug load to unlock).
    await page.evaluate(() => window.__atomWorks.load('relay', { arms: [], glyphs: [], tracks: [] }));
    await sleep(100);
    await page.locator('.aw-part', { hasText: 'Track' }).click();
    p = at(1, 4);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let q = 2; q <= 8; q++) {
      const pp = at(q, 4);
      await page.mouse.move(pp.x, pp.y, { steps: 3 });
    }
    await page.mouse.up();
    d = await design();
    console.log('track cells:', d.tracks.length && d.tracks[0].cells.map((c) => c.join(',')).join(' '));
    await page.keyboard.press('Escape');
    await page.locator('.aw-part', { hasText: 'Arm' }).click();
    await click(1, 4);
    for (let i = 0; i < 3; i++) await page.keyboard.press('KeyQ');
    await page.locator('.aw-row:not(.aw-row--head) .aw-cell').first().click();
    for (const k of 'GRRRFFFFFFFDX') await page.keyboard.press(`Key${k}`);
    await page.getByRole('button', { name: '1×' }).click(); // 4x
    await page.getByRole('button', { name: 'Run' }).click();
    await sleep(2200);
    await shot('relay-run');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Puzzle solved', { timeout: 30000 });
    console.log('relay solved by hand-built track');
    await page.getByRole('button', { name: 'Keep improving' }).click();

    // Screenshots of the advanced puzzles mid-run.
    for (const [id, wait] of [['ozone', 3000], ['electrolysis', 2200], ['copies', 3800], ['methane', 6500], ['ring', 6200]]) {
      await page.evaluate(([id, sol]) => window.__atomWorks.load(id, sol), [id, SOLUTIONS[id]]);
      await sleep(150);
      await shot(`${id}-edit`);
      await page.getByRole('button', { name: 'Run' }).click();
      await sleep(wait);
      await shot(`${id}-run`);
      await page.getByRole('button', { name: 'Reset' }).last().click();
    }
    // Help overlay.
    await page.keyboard.press('KeyH');
    await shot('help');
    await page.getByRole('button', { name: 'Close' }).click();
    // A crash: two arms pulling the same molecule.
    await page.evaluate(() => {
      const A = (type, q, r, dir, len, p) => ({ type, q, r, dir, len, prog: p.split('').map((c) => (c === '_' ? '' : c)) });
      window.__atomWorks.load('delivery', { arms: [A('arm', 3, 4, 3, 2, 'GR'), A('arm', 1, 3, 1, 1, 'G')] });
    });
    console.log('two-arm crash:', JSON.stringify(await page.evaluate(() => window.__atomWorks.run(10).crash)));
  },
  { query: '?debug' },
);
