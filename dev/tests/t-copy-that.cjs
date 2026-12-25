// Copy That on the page: an old save carries over, the sector picker, aiming with the mouse to buy a terminal, the fork
// heating and cooling, both cameras, pause, a loss that pays, the shop, a win that opens the next sector and tells about
// the boss, false readings, every sector drawn with its boss, the Infinite Loop, no WebGL, and a touch drag on a phone.
// The rules themselves are tested in t-copy-that-rules.cjs.
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const only = process.argv[2]; // game, sectors, nogl or phone runs just that part

async function openGame(page) {
  await page.evaluate(() => (location.hash = '/play/copy-that'));
  await page.waitForFunction(() => window.__copyThat, null, { timeout: 30000 });
  await page.waitForSelector('.ct-tile');
}
async function reopen(page) {
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForFunction(() => !window.__copyThat);
  await openGame(page);
}
/** Wait up to `ms` of real time for check() to return something truthy. */
const waitFor = (page, check, ms, arg) =>
  page
    .waitForFunction(check, arg, { timeout: ms, polling: 100 })
    .then((v) => v.jsonValue())
    .catch(() => null);

async function game(page, { shot }) {
  const S = (fn, arg) => page.evaluate(fn, arg);
  await openGame(page);

  // A save from when the game was set in an office: bits, upgrades, sectors and best loop stay, best times start afresh.
  await S(() => {
    const key = Object.keys(localStorage).find((k) => k.includes('copy-that') && k.includes('progress'));
    if (!key) window.__copyThat.setSave({});
    const k2 = Object.keys(localStorage).find((k) => k.includes('copy-that') && k.includes('progress'));
    localStorage.setItem(k2, JSON.stringify({ unlocked: 4, best: { 0: 61.2, 1: 70 }, overtime: 9, coins: 321, up: { paper: 5, rate: 3 } }));
  });
  await reopen(page);
  const old = await S(() => window.__copyThat.progress);
  assert(old.unlocked === 4 && old.overtime === 9 && old.coins === 321 && old.up.paper === 5, `an old save should carry over: ${JSON.stringify(old)}`);
  assert(Object.keys(old.best).length === 0, 'best times against the old bosses should not count');
  assert(/loop 9/i.test(await page.locator('.ct-tile--loop').innerText()), 'the best loop should show');

  // A fresh save: one sector open, its boss a secret, a battle behind the title.
  await S(() => window.__copyThat.setSave({}));
  await reopen(page);
  await sleep(500);
  await shot('title');
  const open = await page.$$eval('[data-sector]', (els) => els.map((el) => !el.disabled));
  assert(open.length === 10 && open[0] && !open.slice(1).some(Boolean), 'only the first sector should be open');
  assert(/unknown malware/i.test(await page.locator('.ct-card').innerText()), 'a boss nobody has met should have no name yet');
  assert((await S(() => window.__copyThat.state)) === 'demo', 'the title should show a battle');

  // Enter runs the first sector.
  await page.keyboard.press('Enter');
  await page.waitForSelector('.kit-overlay', { state: 'hidden' });
  const g = await S(() => ({
    state: window.__copyThat.state,
    sector: window.__copyThat.game.sector,
    terms: window.__copyThat.game.terms.length,
    cols: window.__copyThat.game.cols.map((c) => c.type).join(' '),
  }));
  assert(g.state === 'play' && g.sector === 0 && g.terms === 1, `Enter should run the first sector with one terminal: ${JSON.stringify(g)}`);
  assert(g.cols === 'terminal overclock tricore miner', `columns of the first sector: ${g.cols}`);

  // Point at the terminal column: a second terminal, and the price doubles.
  const leftX = await S(() => window.__copyThat.game.left[0].x);
  const point = async (x) => {
    const at = await S((x) => window.__copyThat.aimPoint(x), x);
    await page.mouse.move(at.x, at.y);
  };
  await point(leftX);
  await sleep(150);
  const target = await S(() => window.__copyThat.game.targetX);
  assert(Math.abs(target - leftX) < 6, `the mouse should aim at the terminal column (${target}, wanted ${leftX})`);
  const bought = await waitFor(page, () => window.__copyThat.game.terms.length >= 2, 15000);
  const col = await S(() => ({ bought: window.__copyThat.game.left[0].bought, price: window.__copyThat.game.left[0].price }));
  assert(bought && col.bought === 1 && col.price === 8, `feeding the column should add a terminal and double its price: ${JSON.stringify(col)}`);

  // The fork heats up while scripts run through it, and cools when they stop.
  await point(0);
  assert(await waitFor(page, () => window.__copyThat.game.heat > 0.2 && window.__copyThat.game.crowd > 0, 15000), 'feeding the fork should heat it and make copies');
  await shot('fork');
  await point(leftX);
  const cooled = await waitFor(
    page,
    () => {
      const c = window.__copyThat.game.heat;
      window.__peak = Math.max(window.__peak || 0, c);
      return c < window.__peak - 0.1;
    },
    15000,
  );
  assert(cooled, 'the fork should cool when nothing runs through it');

  // The camera: a key and a button, and it is remembered.
  assert(!(await S(() => window.__copyThat.look.low)), 'the high camera comes first');
  await page.keyboard.press('c');
  assert(await S(() => window.__copyThat.look.low), 'C should switch to the low camera');
  await sleep(900);
  await shot('low-camera');
  // Aiming has to stay true in the low camera.
  await point(leftX);
  await sleep(150);
  assert(Math.abs((await S(() => window.__copyThat.game.targetX)) - leftX) < 6, 'the mouse should aim true in the low camera');
  await page.getByRole('button', { name: 'Low camera' }).click();
  assert(!(await S(() => window.__copyThat.look.low)), 'the button should switch back');
  await page.keyboard.press('c');

  // Escape pauses, Resume carries on.
  await page.keyboard.press('Escape');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
  const t0 = await S(() => window.__copyThat.game.t);
  await sleep(400);
  assert((await S(() => window.__copyThat.game.t)) === t0, 'time should stop while paused');
  assert(/low/.test(await page.locator('[data-pref="camera"]').innerText()), 'the pause screen should show the camera');
  await page.locator('[data-pref="camera"]').click();
  assert(/high/.test(await page.locator('[data-pref="camera"]').innerText()), 'and switch it');
  await page.locator('[data-pref="camera"]').click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForSelector('.kit-overlay', { state: 'hidden' });

  // Leaving early pays for what was deleted.
  await S(() => window.__copyThat.simulate(12, 'bot'));
  const owed = await S(() => Math.floor(window.__copyThat.game.bits));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sectors' }).click();
  const paid = await S(() => window.__copyThat.progress.coins);
  assert(owed > 0 && paid >= owed && paid <= owed + 3, `leaving early should pay (${owed} owed, ${paid} paid)`);
  await reopen(page);
  assert(await S(() => window.__copyThat.look.low), 'the camera should be remembered');
  await page.keyboard.press('c');

  // A fresh save loses, and is paid.
  await S(() => window.__copyThat.setSave({}));
  let r = await S(() => window.__copyThat.playOut(0));
  assert(r.over === 'lose', 'the first sector should beat a fresh save');
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=The bugs got root');
  r = await S(() => window.__copyThat.summary());
  assert(r.earned > 10 && r.earned < 120, `a lost first run should earn a little (${r.earned})`);
  assert((await page.locator('.ct-up').count()) === 8, 'the loss should show the eight upgrades');
  await sleep(300);
  await shot('lost');

  // The shop: a level goes up, and so does every price.
  await S(() => window.__copyThat.setSave({ coins: 200 }));
  await page.getByRole('button', { name: 'Sectors' }).click();
  await page.getByRole('button', { name: /^Upgrades/ }).click();
  const p0 = await S(() => window.__copyThat.priceOf('rate'));
  await page.locator('.ct-up[data-up="paper"]').click();
  const after = await S(() => ({ up: window.__copyThat.progress.up.paper, bits: window.__copyThat.progress.coins, price: window.__copyThat.priceOf('rate') }));
  assert(after.up === 1 && after.bits === 200 - p0 && after.price > p0, `buying should spend bits, add a level and raise prices: ${JSON.stringify(after)}`);
  await shot('shop');
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // A win: what the real one did, the bonus, and the next sector.
  await S(() => window.__copyThat.setSave({ up: window.__copyThat.upgradesAt(24) }));
  r = await S(() => window.__copyThat.playOut(0));
  assert(r.over === 'win', `24 upgrades should clear the first sector: ${JSON.stringify(r)}`);
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=ILOVEYOU deleted');
  assert(/The real one, 2000/.test(await page.locator('.kit-text').innerText()), 'the win should tell about the real one');
  await sleep(300);
  await shot('won');
  await page.getByRole('button', { name: 'Sectors' }).click();
  const now = await page.$$eval('[data-sector]', (els) => els.map((el) => !el.disabled));
  assert(now[0] && now[1] && !now[2], 'clearing the first sector should open the second only');

  // The loop.
  await S(() => window.__copyThat.setSave({ up: window.__copyThat.upgradesAt(60), unlocked: 5 }));
  await page.locator('.ct-tile--loop').click();
  r = await S(() => window.__copyThat.simulate(120, 'bot'));
  assert(r.wave >= 4, `the loop should move through waves: ${JSON.stringify(r)}`);
  await sleep(500);
  await shot('loop');
  assert(/Loop \d/.test(await page.locator('.ct-track').innerText()), 'the bar should say which loop');
}

/** Every sector with its boss, high for the odd ones and low for the even ones. */
async function sectors(page, { shot }) {
  const S = (fn, arg) => page.evaluate(fn, arg);
  await openGame(page);
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    const r = await S((i) => {
      const C = window.__copyThat;
      C.setSave({ up: C.upgradesAt([22, 36, 50, 64, 76, 86, 104, 118, 134, 156][i]), unlocked: 10 });
      if (C.look.low !== (i % 2 === 1)) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' }));
      C.start(i);
      C.look.lock = true;
      C.simulate(20, 'show');
      // It comes into view later in the later sectors. The Kernel's takes over a minute, which is too long here.
      for (let k = 0; k < 15 && !C.game.boss.seen && i < 9; k++) C.simulate(2, 'show');
      // then, let it do its thing
      const G = C.game;
      if (G.boss && G.boss.every) G.boss.cast = 0.5;
      C.drive('show');
      return { room: C.look.room, boss: G.boss && G.boss.name, alive: G.boss && G.boss.alive };
    }, i);
    await waitFor(page, () => window.__copyThat.game.boss.cast <= 0 && window.__copyThat.look.counts[0] > 50, 12000);
    await sleep(300);
    const n = await S(() => window.__copyThat.look.counts);
    console.log(`sector ${i + 1}: ${r.boss}, drawn ${n[0]} scripts and ${n[1]} bugs of ${n[2]} and ${n[3]}`);
    assert(r.room === i && r.boss && r.alive, `sector ${i + 1} should show its own room and boss: ${JSON.stringify(r)}`);
    assert(n[0] > 50 && n[1] > 50, `sector ${i + 1} should show two crowds (${n})`);
    // A row past the 60th stands for more, but every bug has to be there.
    if (n[1] < 1300) assert(Math.abs(n[1] - n[3]) <= 60, `sector ${i + 1}: ${n[1]} bugs drawn, ${n[3]} counted`);
    seen.add(r.boss);
    if (i === 8) assert(/normal/i.test(await page.locator('.ct-track').innerText()), 'Stuxnet should fake the readings');
    await shot(`sector-${i + 1}`);
  }
  assert(seen.size === 10, 'ten bosses');
}

async function phone(page, { shot }) {
  const S = (fn, arg) => page.evaluate(fn, arg);
  await openGame(page);
  await S(() => window.__copyThat.setSave({ unlocked: 10, up: { paper: 10, rate: 8, start: 2 } }));
  await reopen(page);
  await sleep(400);
  await shot('title');
  // The button to start has to be on the screen, though the menu is longer than that.
  const box = await page.locator('.kit-buttons .btn--primary').boundingBox();
  const size = page.viewportSize();
  assert(box.y + box.height <= size.height && box.y > 0, `the start button should be in reach (${JSON.stringify(box)})`);
  // Terms and Conditions has three columns a side: wider than a phone, so the camera pans.
  await page.locator('[data-sector="5"]').tap();
  await page.locator('.kit-buttons .btn--primary').tap();
  await page.waitForSelector('.kit-overlay', { state: 'hidden' });
  const cdp = await page.context().newCDPSession(page);
  await sleep(300);
  const farX = await S(() => window.CopyThat.colX(2));
  const a = await S(() => window.__copyThat.aimPoint(0));
  const b = await S((x) => window.__copyThat.aimPoint(x), farX);
  assert(b.x < size.width, `the far column should be in reach (${b.x} of ${size.width})`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
  for (let k = 1; k <= 8; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 8, y: a.y }] });
    await sleep(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(900);
  const v = await S(() => ({ target: window.__copyThat.game.targetX, bx: window.__copyThat.game.bx, cam: window.__copyThat.look.guts.cam.position.x }));
  assert(Math.abs(v.target - farX) < 8, `dragging should aim at the far right column: ${JSON.stringify(v)}`);
  assert(v.cam > 60, `the camera should follow the terminals: ${JSON.stringify(v)}`);
  await shot('panned');
}

(async () => {
  const jobs = {
    game: () => run('copy-that', game, { query: '?debug' }),
    sectors: () => run('copy-that-sectors', sectors, { query: '?debug', viewport: { width: 1100, height: 640 } }),
    phone: () => run('copy-that-phone', phone, { query: '?debug', device: 'Pixel 7' }),
    nogl: () =>
      run(
        'copy-that-nogl',
        async (page, { shot }) => {
          await page.evaluate(() => (location.hash = '/play/copy-that'));
          await page.waitForSelector('.kit-overlay:not([hidden]) >> text=No 3D graphics');
          await shot('sorry');
          await page.getByRole('button', { name: 'Menu', exact: true }).click();
          await page.waitForSelector('.hero');
        },
        { args: ['--disable-gpu', '--disable-software-rasterizer', '--disable-webgl', '--disable-3d-apis'] },
      ),
  };
  for (const name of only ? [only] : Object.keys(jobs)) await jobs[name]();
})();
