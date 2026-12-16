// Menu styles: the Style picker, every game reachable in every style, search, playing a game from
// each style and coming back to it, the choice surviving a reload, and the styles' own controls
// (Dyno Cells' drive-in and test request, Cover Sheet's keys, chart and Priority star).
const { run, sleep } = require('./harness.cjs');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

const STYLES = {
  classic: { root: '.hero', search: null, ids: null },
  launcher: { root: '.ln', search: '.ln-search', ids: () => [...document.querySelectorAll('.ln-row[data-id]')].map((el) => el.dataset.id) },
  stacks: { root: '.st', search: '.st-search', ids: () => [...document.querySelectorAll('.st-item[data-id]')].map((el) => el.dataset.id) },
  cells: { root: '.dy', search: '.dy-search', ids: () => [...document.querySelectorAll('.dy-car-btn[data-id], .dy-parked[data-id]')].map((el) => el.dataset.id) },
  sheet: { root: '.sh', search: '.sh-find', ids: () => [...document.querySelectorAll('.sh-row[data-id]')].map((el) => el.dataset.id) },
};

async function pick(page, id) {
  await page.selectOption('.skin-picker__select', id);
  await page.waitForSelector(STYLES[id].root);
  const state = await page.evaluate(() => ({
    skin: document.documentElement.dataset.skin,
    saved: localStorage.getItem('workgames:skin'),
    focused: document.activeElement && document.activeElement.classList.contains('skin-picker__select'),
    value: document.querySelector('.skin-picker__select').value,
  }));
  check(state.skin === id && state.saved === id && state.value === id, `picking ${id}: ${JSON.stringify(state)}`);
  check(state.focused, `the picker keeps focus after picking ${id}`);
}

/** Wait for a game to open, then go back to the menu the way the game's exit does. */
async function playAndReturn(page, style, id) {
  await page.waitForFunction((want) => location.hash === `#/play/${want}`, id, { timeout: 5000 });
  await sleep(500);
  await page.evaluate(() => WorkGames.router.goHome());
  await page.waitForSelector(STYLES[style].root);
  const skin = await page.evaluate(() => document.documentElement.dataset.skin);
  check(skin === style, `back from ${id}: expected the ${style} menu, got ${skin}`);
  const recent = await page.evaluate(() => WorkGames.store.recent.ids()[0]);
  check(recent === id, `${id} recorded as played (got ${recent})`);
}

run('skins', async (page, { shot }) => {
  const all = await page.evaluate(() => WorkGames.catalog.allGames.map((g) => g.id));
  await page.evaluate(() => {
    WorkGames.store.recent.add('atom-works');
    WorkGames.store.recent.add('contrail');
  });

  // ---- the picker in the Classic nav lists every style
  const options = await page.$$eval('.skin-picker__select option', (els) => els.map((el) => el.value));
  check(JSON.stringify(options) === JSON.stringify(['classic', 'launcher', 'stacks', 'cells', 'sheet']), `picker options: ${options}`);

  for (const style of ['launcher', 'stacks', 'cells', 'sheet']) {
    await pick(page, style);
    await sleep(400);
    await shot(style);

    // every game can be reached
    const ids = new Set(await page.evaluate(STYLES[style].ids));
    const missing = all.filter((id) => !ids.has(id));
    check(!missing.length, `${style}: games missing: ${missing.join(', ')}`);

    // search finds Sudoku and narrows the rest
    await page.fill(STYLES[style].search, 'sudoku');
    await sleep(400);
    const found = await page.evaluate((s) => {
      const has = (sel) => !!document.querySelector(sel);
      if (s === 'launcher') return { hit: has('.ln-row[data-id="sudoku"]'), shown: document.querySelectorAll('.ln-row').length };
      if (s === 'stacks') return { hit: has('.st-item[data-id="sudoku"]:not(.is-dim)'), shown: document.querySelectorAll('.st-item:not(.is-dim)').length };
      if (s === 'cells') return { hit: has('.dy-car-btn[data-id="sudoku"]'), shown: document.querySelectorAll('.dy-cell:not(.is-dim)').length };
      return { hit: has('.sh-row[data-id="sudoku"]'), shown: document.querySelectorAll('.sh-row').length };
    }, style);
    check(found.hit, `${style}: search for sudoku shows it`);
    check(found.shown >= 1 && found.shown < all.length, `${style}: search narrows the menu (${found.shown} shown)`);
    await page.fill(STYLES[style].search, '');
    await sleep(400);
  }

  // ---- Launcher: select a game, then play it from the Play bar
  await pick(page, 'launcher');
  await page.click('.ln-row[data-id="sudoku"]');
  check((await page.textContent('.ln-hero h1')) === 'Sudoku', 'launcher: clicking a row shows that game');
  await page.click('.ln-play');
  await playAndReturn(page, 'launcher', 'sudoku');
  check(await page.$('.ln-row.is-on[data-id="sudoku"]'), 'launcher: the played game is still selected');

  // ---- The Stacks: take a game off the shelf, reserve it, play it
  await pick(page, 'stacks');
  await page.click('.st-shelf:not(#st-staff) .st-item[data-id="mine-field"]');
  await page.waitForSelector('.st-open');
  await sleep(700);
  await shot('stacks-open');
  await page.click('.st-open button[aria-pressed]');
  check(await page.evaluate(() => WorkGames.store.myList.has('mine-field')), 'stacks: Reserve adds to My List');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.st-veil', { state: 'hidden' });
  await page.click('.st-shelf:not(#st-staff) .st-item[data-id="mine-field"]');
  await page.click('.st-btn--play');
  await playAndReturn(page, 'stacks', 'mine-field');

  // ---- Dyno Cells: drive a parked vehicle in, open and abort the test request, then run it
  await pick(page, 'cells');
  const cells = await page.evaluate(() => [...document.querySelectorAll('.dy-cell')].map((el) => el.id));
  check(JSON.stringify(cells) === JSON.stringify(['dy-cdc1', 'dy-cdc2', 'dy-cdc3', 'dy-cdc4', 'dy-cdc5', 'dy-cdc6', 'dy-cdc7']), `cells: ${cells}`);
  const b12 = await page.evaluate(() => [...document.querySelectorAll('#dy-b12 .dy-cell')].map((el) => el.id));
  check(JSON.stringify(b12) === JSON.stringify(['dy-cdc1', 'dy-cdc2', 'dy-cdc3']), `Building 12 holds CDC1–3: ${b12}`);
  const parked = await page.$eval('.dy-parked', (el) => ({ id: el.dataset.id, cell: el.closest('.dy-cell').id }));
  await page.click(`.dy-parked[data-id="${parked.id}"]`);
  await page.waitForSelector(`#${parked.cell} .dy-car-btn[data-id="${parked.id}"]`);
  check(!(await page.$(`#${parked.cell} .dy-parked[data-id="${parked.id}"]`)), 'cells: the vehicle left the queue');
  await page.click(`#${parked.cell} .dy-start`);
  await page.waitForSelector('.dy-req');
  await sleep(1000);
  await shot('cells-request');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.dy-veil', { state: 'hidden' });
  check(await page.evaluate(() => location.hash) === '#/', 'cells: Escape aborts without playing');
  await page.click(`#${parked.cell} .dy-car-btn`);
  await page.waitForSelector('.dy-req');
  await page.click('.dy-begin');
  await page.waitForSelector(`#${parked.cell}.is-running`);
  await playAndReturn(page, 'cells', parked.id);
  check(await page.$(`#${parked.cell} .dy-car-btn[data-id="${parked.id}"]`), 'cells: the vehicle stays on the rollers');

  // ---- Cover Sheet: keys, the chart swap, Priority, sorting, then open a project link
  await pick(page, 'sheet');
  check((await page.title()) === 'Q4 Capacity Review v3 FINAL', 'sheet: document title');
  await page.focus('.sh-grid');
  const before = await page.textContent('.sh-formula');
  await page.keyboard.press('ArrowDown');
  const after = await page.textContent('.sh-formula');
  check(before !== after && /^=OPEN\(".+"\)$/.test(after), `sheet: ArrowDown moves the selection (${before} → ${after})`);
  await page.keyboard.press('Escape');
  check(await page.$('.sh-chart svg'), 'sheet: Escape swaps in the bar chart');
  await shot('sheet-chart');
  await page.keyboard.press('Escape');
  check(await page.$('.sh-chart img'), 'sheet: Escape again brings the cover back');
  await page.click('.sh-row[data-id="word-guess"] .sh-star');
  check(await page.evaluate(() => WorkGames.store.myList.has('word-guess')), 'sheet: the star adds to My List');
  await page.click('.sh-tab:has-text("Priority")');
  const priority = await page.evaluate(() => [...document.querySelectorAll('.sh-row')].map((el) => el.dataset.id).sort());
  check(JSON.stringify(priority) === JSON.stringify(['mine-field', 'word-guess']), `sheet: Priority tab = My List (${priority})`);
  await page.click('.sh-tab:has-text("All projects")');
  await page.click('.sh-sort:has-text("Last activity")');
  const first = await page.$eval('.sh-row', (el) => el.dataset.id);
  check(first === parked.id, `sheet: sorting by Last activity puts the last game played first (${first})`);
  await page.focus('.sh-grid');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await playAndReturn(page, 'sheet', first);
  await page.click('.sh-row[data-id="snake"] .sh-link');
  await playAndReturn(page, 'sheet', 'snake');

  // ---- the choice survives a reload; Classic comes back from the picker
  await page.reload();
  await page.waitForSelector('.sh');
  await pick(page, 'classic');

  // ---- phone width: nothing spills sideways
  await page.setViewportSize({ width: 390, height: 844 });
  for (const style of ['classic', 'launcher', 'stacks', 'cells', 'sheet']) {
    await page.evaluate((s) => localStorage.setItem('workgames:skin', s), style);
    await page.reload();
    await page.waitForSelector(STYLES[style].root);
    await sleep(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(overflow <= 0, `${style} at 390 px: page is ${overflow}px too wide`);
    await shot(`${style}-phone`);
  }
});
