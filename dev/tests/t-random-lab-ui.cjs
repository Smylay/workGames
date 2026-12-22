const { run, sleep } = require('./harness.cjs');
run('lab', async (page, { shot }) => {
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
  await shot('list');
  await page.locator('.aw-list__item--lab').click();
  await page.waitForSelector('.kit-overlay:not([hidden]) .aw-lab');
  await sleep(200);
  await shot('lab-default');
  // Type a seed, move sliders, change input style.
  await page.locator('.aw-lab__seed').fill('copper-moth');
  await page.locator('.aw-lab input[type=range]').nth(0).fill('10');
  await page.locator('.aw-lab input[type=range]').nth(1).fill('4');
  await page.locator('.aw-lab .kit-seg__btn', { hasText: 'Sections' }).first().click();
  await sleep(100);
  console.log('code:', await page.locator('.aw-lab__code').inputValue(), '| info:', await page.locator('.aw-lab__info').innerText());
  await shot('lab-custom');
  // Supplies: the room types slider goes up to 9, or 4 on Basic, and Basic keeps the old six-field codes.
  const chem = async (name) => {
    await page.locator('.aw-lab .kit-seg__btn', { hasText: name }).click();
    await sleep(100);
    const code = await page.locator('.aw-lab__code').inputValue();
    const max = await page.locator('.aw-lab input[type=range]').nth(2).getAttribute('max');
    console.log(`${name}: ${code} | room types max ${max} | ${await page.locator('.aw-lab__info').innerText()}`);
    await shot(`lab-${name.split(' ')[0].toLowerCase()}`);
    return { fields: code.split('~').length, max };
  };
  for (const [name, fields, max] of [['Raw materials', 7, '9'], ['All rooms', 7, '9'], ['Basic', 6, '4']]) {
    const got = await chem(name);
    if (got.fields !== fields || got.max !== max) throw new Error(`${name}: ${JSON.stringify(got)}`);
  }
  // Space typed into the seed box must reach the box (kit keyboard must not eat it).
  await page.locator('.aw-lab__seed').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' x');
  console.log('seed after typing space:', await page.locator('.aw-lab__seed').inputValue(), '| code:', await page.locator('.aw-lab__code').inputValue());
  // Paste a code.
  await page.locator('.aw-lab__code').fill('demo~2~1~1~a~2');
  await sleep(100);
  console.log('after code paste seed:', await page.locator('.aw-lab__seed').inputValue(), 'info:', await page.locator('.aw-lab__info').innerText());
  await page.getByRole('button', { name: 'Build it' }).click();
  await sleep(300);
  await shot('built-small');
  const pz = await page.evaluate(() => {
    const p = window.__atomWorks.labPuzzle({ seed: 'demo', atoms: 2, complexity: 1, elements: 1, input: 'a', count: 2 });
    return { inputs: p.inputs, outputs: p.outputs, cols: p.cols, rows: p.rows };
  });
  console.log('demo puzzle:', JSON.stringify(pz));
  console.log('cam:', JSON.stringify(await page.evaluate(() => window.__atomWorks.cam)));
}, { query: '?debug' });
