// Copy That: the floor picker, aiming with the mouse to unbox a printer and to make copies,
// pause and resume, a win that unlocks the next floor, a loss, the autopilot clearing every
// floor while copy-only play fails late, Overtime waves, and touch dragging on a phone.
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

async function openGame(page) {
  await page.evaluate(() => (location.hash = '/play/copy-that'));
  await page.waitForSelector('.ct-floor');
}

/** Wait up to `ms` of real time for check() to return something truthy. */
async function waitFor(page, check, ms, arg) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await page.evaluate(check, arg);
    if (value || Date.now() > end) return value;
    await sleep(100);
  }
}

/** Play floor `i` headless under an autopilot policy until it ends. */
const playOut = (page, i, policy) =>
  page.evaluate(
    ({ i, policy }) => {
      const C = window.__copyThat;
      C.start(i);
      let r;
      for (let k = 0; k < 400; k++) {
        r = C.simulate(1, policy);
        if (r.over) break;
      }
      return r;
    },
    { i, policy },
  );

(async () => {
  await run(
    'copy-that',
    async (page, { shot }) => {
      const S = (fn, arg) => page.evaluate(fn, arg);
      await openGame(page);
      await sleep(800);
      await shot('title');

      // Fresh save: ten floors, only the first open, plus Overtime.
      const floors = await page.$$eval('.ct-floor:not(.ct-floor--ot)', (els) => els.map((el) => !el.disabled));
      console.log('floor buttons enabled:', floors.join(' '));
      assert(floors.length === 10 && floors[0] && !floors.slice(1).some(Boolean), 'only the first floor should be open');
      assert((await page.locator('.ct-floor--ot').count()) === 1, 'there should be an Overtime button');
      assert((await S(() => window.__copyThat.state)) === 'demo', 'the title should run an attract demo');

      // Enter starts the first floor (the primary button has focus).
      await page.keyboard.press('Enter');
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });
      let g = await S(() => ({ state: window.__copyThat.state, floor: window.__copyThat.game.floorIndex, launchers: window.__copyThat.game.launchers.length }));
      assert(g.state === 'play' && g.floor === 0 && g.launchers === 1, 'Enter should start floor 1 with one printer');

      // Aim at the left bay with the mouse: sheets unbox a second printer.
      const C = await S(() => ({ PAD_X: window.__copyThat.PAD_X, GATE_Z: window.__copyThat.GATE_Z }));
      let at = await S(({ x, z }) => window.__copyThat.toClient(x, z), { x: -C.PAD_X, z: 0 });
      await page.mouse.move(at.x, at.y);
      const target = await S(() => window.__copyThat.game.targetX);
      assert(Math.abs(target + C.PAD_X) < 4, `the mouse should aim the printers at the left bay (targetX ${target})`);
      const bought = await waitFor(page, () => window.__copyThat.game.launchers.length >= 2, 12000);
      await shot('left-bay');
      assert(bought, 'feeding the left bay should add a printer');

      // Aim through the copier: copies appear and the ink shrinks.
      at = await S(({ z }) => window.__copyThat.toClient(0, z), { z: 0 });
      await page.mouse.move(at.x, at.y);
      const copied = await waitFor(page, () => window.__copyThat.game.stats.copies > 20 && window.__copyThat.game.ink < window.__copyThat.game.inkMax, 15000);
      g = await S(() => window.__copyThat.summary());
      console.log('after copying:', JSON.stringify(g));
      await shot('copies');
      assert(copied, 'sheets through the copier should multiply and mop up ink');

      // Escape pauses, Resume carries on.
      await page.keyboard.press('Escape');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
      const t0 = await S(() => window.__copyThat.game.t);
      await sleep(400);
      assert((await S(() => window.__copyThat.game.t)) === t0, 'time should stop while paused');
      await shot('paused');
      await page.getByRole('button', { name: 'Resume' }).click();
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });
      assert((await S(() => window.__copyThat.state)) === 'play', 'Resume should go back to play');

      // The autopilot clears floor 1: win screen, then floor 2 opens on the picker.
      let r = await playOut(page, 0, 'bot');
      console.log('floor 1 bot:', JSON.stringify(r));
      assert(r.over === 'win' && r.boss && !r.boss.alive, 'the autopilot should jam the shredder on floor 1');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Mailroom is clean');
      await shot('won');
      await page.getByRole('button', { name: 'Floors' }).click();
      await page.waitForSelector('.ct-floor');
      const open = await page.$$eval('.ct-floor:not(.ct-floor--ot)', (els) => els.map((el) => !el.disabled));
      assert(open[0] && open[1] && !open[2], 'clearing floor 1 should open floor 2 only');
      assert((await page.locator('.ct-floor__best').first().innerText()) !== 'New', 'floor 1 should show a best time');

      // Feeding only the printer bay never fights the ink: it reaches the desk.
      r = await playOut(page, 0, 'left');
      console.log('floor 1 left-only:', JSON.stringify(r));
      assert(r.over === 'lose', 'never copying should lose');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Overrun');
      await shot('lost');

      // Every floor: the autopilot wins; copy-only play does not make it to the end.
      const results = [];
      for (let i = 0; i < 10; i++) {
        r = await playOut(page, i, 'bot');
        results.push(`F${i + 1} ${r.over} ${Math.round(r.t)}s L${r.launchers}/P${r.presses}`);
        assert(r.over === 'win', `the autopilot should clear floor ${i + 1}: ${JSON.stringify(r)}`);
      }
      console.log('bot:', results.join(' | '));
      r = await playOut(page, 9, 'center');
      console.log('floor 10 copy-only:', JSON.stringify(r));
      assert(r.over === 'lose', 'only ever copying should lose the last floor');
      await S(() => window.__copyThat.start(9));
      await S(() => window.__copyThat.simulate(70, 'bot'));
      await sleep(300);
      await shot('floor10');

      // Overtime: waves keep coming and the printers carry over.
      await S(() => window.__copyThat.overtime());
      r = await S(() => window.__copyThat.simulate(150, 'bot'));
      console.log('overtime after 150 s:', JSON.stringify(r));
      assert(r.state === 'play' && r.wave >= 3 && r.launchers > 3, 'Overtime should move through waves');
      await sleep(300);
      await shot('overtime');
    },
    { query: '?debug' },
  );

  await run(
    'copy-that-phone',
    async (page, { shot }) => {
      const S = (fn, arg) => page.evaluate(fn, arg);
      await openGame(page);
      await shot('title');
      await page.locator('.ct-floor').first().click();
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });

      // A real touch drag (through CDP, so the browser sends touch pointer events).
      const cdp = await page.context().newCDPSession(page);
      const PAD_X = await S(() => window.__copyThat.PAD_X);
      const a = await S(() => window.__copyThat.toClient(0, 0));
      const b = await S(({ x }) => window.__copyThat.toClient(x, 0), { x: PAD_X });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
      for (let k = 1; k <= 8; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 8, y: a.y }] });
        await sleep(30);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const target = await S(() => window.__copyThat.game.targetX);
      console.log('targetX after drag:', target);
      assert(Math.abs(target - PAD_X) < 6, 'dragging should aim the printers at the right bay');
      await S(() => window.__copyThat.simulate(45, 'bot'));
      await sleep(300);
      await shot('play');
      assert(await page.locator('.ct-help').isHidden(), 'the keyboard hint should stay hidden on a phone');
    },
    { query: '?debug', device: 'Pixel 7' },
  );
})();
