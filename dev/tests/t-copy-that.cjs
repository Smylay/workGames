// Copy That: the floor picker, aiming with the mouse to buy a printer column (whose price then
// doubles), the copier charging and draining, pause, a fresh save losing floor 1 but earning
// coins, buying an upgrade in the shop, the whole campaign under the autopilot (10-20 upgrades a
// floor, about one upgrade a play), a stacking debuff column, Overtime, and touch drag with the
// camera panning on a phone.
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

(async () => {
  await run(
    'copy-that',
    async (page, { shot }) => {
      const S = (fn, arg) => page.evaluate(fn, arg);
      await openGame(page);
      await S(() => window.__copyThat.setSave({}));
      await page.evaluate(() => (location.hash = '/'));
      await openGame(page);
      await sleep(800);
      await shot('title');

      // Fresh save: ten floors, only the first open, Overtime, and an empty wallet.
      const floors = await page.$$eval('.ct-floor:not(.ct-floor--ot)', (els) => els.map((el) => !el.disabled));
      assert(floors.length === 10 && floors[0] && !floors.slice(1).some(Boolean), 'only the first floor should be open');
      assert((await page.locator('.ct-floor--ot').count()) === 1, 'there should be an Overtime button');
      assert(/0 coins · 0 upgrades/.test(await page.locator('.ct-wallet').innerText()), 'a fresh save has no coins or upgrades');
      assert((await S(() => window.__copyThat.state)) === 'demo', 'the title should run an attract demo');

      // Enter starts floor 1: one printer, a printer column on the left and a press column on the right.
      await page.keyboard.press('Enter');
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });
      let g = await S(() => {
        const G = window.__copyThat.game;
        return { state: window.__copyThat.state, floor: G.floorIndex, launchers: G.launchers.length, cols: G.cols.map((c) => c.type).join(' ') };
      });
      console.log('floor 1:', JSON.stringify(g));
      assert(g.state === 'play' && g.floor === 0 && g.launchers === 1, 'Enter should start floor 1 with one printer');
      assert(g.cols === 'printer coffee press cash', `floor 1 columns: ${g.cols}`);

      // Aim at the printer column with the mouse: a second printer, and the column's price doubles.
      const leftX = await S(() => window.__copyThat.game.left[0].x);
      let at = await S((x) => window.__copyThat.aimPoint(x), leftX);
      await page.mouse.move(at.x, at.y);
      const target = await S(() => window.__copyThat.game.targetX);
      assert(Math.abs(target - leftX) < 4, `the mouse should aim the printers at the printer column (targetX ${target})`);
      const bought = await waitFor(page, () => window.__copyThat.game.launchers.length >= 2, 12000);
      await shot('printer-column');
      const col = await S(() => ({ ...window.__copyThat.game.left[0] }));
      console.log('printer column after one buy:', JSON.stringify(col));
      assert(bought && col.bought === 1 && col.price === 8, 'feeding the printer column should add a printer and double its price (4 -> 8)');

      // Through the copier it charges up; away from it, it drains.
      at = await S(() => window.__copyThat.aimPoint(0));
      await page.mouse.move(at.x, at.y);
      const hot = await waitFor(page, () => window.__copyThat.game.charge > 0.25, 8000);
      const m1 = await S(() => window.__copyThat.mult());
      await shot('copier-charging');
      assert(hot && m1 > 1.5, `feeding the copier should charge it (mult ${m1})`);
      at = await S((x) => window.__copyThat.aimPoint(x), leftX);
      await page.mouse.move(at.x, at.y);
      // Sheets already in flight still feed it for a moment, so wait for the peak to pass.
      let peak = 0;
      const drained = await waitFor(
        page,
        () => {
          const c = window.__copyThat.game.charge;
          window.__ctPeak = Math.max(window.__ctPeak || 0, c);
          return c < window.__ctPeak - 0.1 ? { c, peak: window.__ctPeak } : null;
        },
        8000,
      );
      if (drained) peak = drained.peak;
      console.log(`copier ×${m1.toFixed(2)}, charge ${peak.toFixed(2)} -> ${drained && drained.c.toFixed(2)} once aimed away`);
      assert(drained, 'the copier should drain when nothing walks through it');

      // Escape pauses, Resume carries on.
      await page.keyboard.press('Escape');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
      const t0 = await S(() => window.__copyThat.game.t);
      await sleep(400);
      assert((await S(() => window.__copyThat.game.t)) === t0, 'time should stop while paused');
      await page.getByRole('button', { name: 'Resume' }).click();
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });

      // A fresh save stands no chance on floor 1, but the play still pays.
      await S(() => window.__copyThat.setSave({}));
      let r = await S(() => window.__copyThat.playOut(0, 'bot'));
      console.log('floor 1, no upgrades:', JSON.stringify(r));
      assert(r.over === 'lose', 'floor 1 should beat a fresh save');
      assert(r.earned > 10 && r.earned < 120, `a lost first play should earn a little (${r.earned})`);
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Overrun');
      await shot('lost-shop');
      assert((await page.locator('.ct-up').count()) === 8, 'the loss screen should show the eight upgrades');

      // Buy an upgrade in the shop: the level goes up and every price rises.
      await S(() => window.__copyThat.setSave({ coins: 200 }));
      await page.getByRole('button', { name: 'Floors' }).click();
      await page.getByRole('button', { name: 'Upgrades' }).click();
      await page.waitForSelector('.ct-up[data-up="paper"]:not([disabled])');
      const p0 = await S(() => window.__copyThat.priceOf('rate'));
      await page.locator('.ct-up[data-up="paper"]').click();
      const after = await S(() => ({ up: window.__copyThat.progress.up.paper, coins: window.__copyThat.progress.coins, price: window.__copyThat.priceOf('rate') }));
      console.log('bought Card stock:', JSON.stringify(after), 'Fast feed price was', p0);
      assert(after.up === 1 && after.coins === 200 - p0 && after.price > p0, 'buying should spend coins, add a level and raise prices');
      assert(/1\/40/.test(await page.locator('.ct-up[data-up="paper"]').innerText()), 'the shop should show the new level');
      await shot('shop');
      await page.getByRole('button', { name: 'Back', exact: true }).click();

      // The campaign under the autopilot, from a fresh save: play the newest floor, buy what the
      // coins allow, repeat. Every floor should take 10-20 upgrades and about one a play.
      const campaign = await S(() => {
        const C = window.__copyThat;
        C.setSave({});
        const rows = [];
        let floor = 0;
        let row = { plays: 0, ups: 0, most: 0 };
        for (let play = 0; play < 400 && floor < 10; play++) {
          const res = C.playOut(floor, 'bot');
          const n = C.autoBuy();
          row.plays++;
          row.ups += n;
          row.most = Math.max(row.most, n);
          if (res.over === 'win') {
            rows.push(row);
            row = { plays: 0, ups: 0, most: 0 };
            floor++;
          }
        }
        return { rows, floor, levels: C.levels() };
      });
      console.log('campaign:', campaign.rows.map((x, i) => `F${i + 1} ${x.ups} ups/${x.plays} plays (max ${x.most})`).join(' | '));
      assert(campaign.floor === 10, `the autopilot should clear all ten floors (reached floor ${campaign.floor + 1})`);
      campaign.rows.forEach((x, i) => {
        assert(x.ups >= 9 && x.ups <= 22, `floor ${i + 1} should take 10-20 upgrades (took ${x.ups})`);
        assert(x.ups / x.plays <= 2.2, `floor ${i + 1} should average no more than about two upgrades a play`);
      });
      const plays = campaign.rows.reduce((n, x) => n + x.plays, 0);
      const ups = campaign.rows.reduce((n, x) => n + x.ups, 0);
      assert(ups / plays > 0.7 && ups / plays < 1.6, `about one upgrade a play overall (${(ups / plays).toFixed(2)})`);

      // The win screen: floor 1 cleared opens floor 2.
      await S(() => window.__copyThat.setSave({ up: window.__copyThat.upgradesAt(16) }));
      r = await S(() => window.__copyThat.playOut(0, 'bot'));
      assert(r.over === 'win', `the autopilot's first 16 upgrades should clear floor 1: ${JSON.stringify(r)}`);
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Mailroom is clean');
      await shot('won');
      await page.getByRole('button', { name: 'Floors' }).click();
      const open = await page.$$eval('.ct-floor:not(.ct-floor--ot)', (els) => els.map((el) => !el.disabled));
      assert(open[0] && open[1] && !open[2], 'clearing floor 1 should open floor 2 only');

      // A stacking debuff: the desk fan column on Legal slows the ink 12% a level, and doubles in price.
      const fan = await S(() => {
        const C = window.__copyThat;
        C.setSave({ up: { paper: 20, rate: 14, peak: 14, base: 10, warm: 7, start: 4, bulk: 5 }, unlocked: 10 });
        C.start(5);
        const G = C.game;
        const c = G.cols.find((k) => k.type === 'fan');
        const price = c.price;
        G.targetX = c.x;
        G.quiet = true;
        let steps = 0;
        // Steer at the fan column by hand until it has filled twice.
        while (G.lv.fan < 2 && steps++ < 60 * 120 && !G.over) {
          C.simulate(1 / 60, 'hold');
        }
        return { lv: G.lv.fan, price, next: c.price, front: C.summary().front };
      });
      console.log('desk fan:', JSON.stringify(fan));
      assert(fan.lv === 2 && Math.abs(fan.next - fan.price * 4) <= 2, 'two fan levels, price ×2 each time');
      await sleep(600);
      await shot('legal-fan');

      // Overtime: waves keep coming with a decent set of upgrades.
      await S(() => window.__copyThat.overtime());
      r = await S(() => window.__copyThat.simulate(200, 'bot'));
      console.log('overtime after 200 s:', JSON.stringify(r));
      assert(r.wave >= 4, 'Overtime should move through waves');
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
      await S(() => window.__copyThat.setSave({ unlocked: 10, up: { paper: 10, rate: 8, start: 2 } }));
      await page.evaluate(() => (location.hash = '/'));
      await openGame(page);
      await shot('title');
      // Legal has three columns a side: wider than a phone screen, so the camera pans.
      await page.locator('.ct-floor').nth(5).click();
      await page.waitForSelector('.kit-overlay', { state: 'hidden' });

      // A real touch drag (through CDP, so the browser sends touch pointer events).
      const cdp = await page.context().newCDPSession(page);
      const farX = await S(() => window.__copyThat.colX(2));
      const a = await S(() => window.__copyThat.aimPoint(0));
      const b = await S((x) => window.__copyThat.aimPoint(x), farX);
      assert(b.x < (await S(() => innerWidth)), 'the far column should be reachable on screen');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
      for (let k = 1; k <= 8; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 8, y: a.y }] });
        await sleep(30);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(800);
      const v = await S(() => ({ target: window.__copyThat.game.targetX, bx: window.__copyThat.game.bx, cam: window.__copyThat.camX }));
      console.log('after drag:', JSON.stringify(v), 'far column at', farX);
      assert(Math.abs(v.target - farX) < 8, 'dragging should aim the printers at the far right column');
      assert(v.cam > 100, 'the camera should pan to follow the printers');
      await shot('panned');
      assert(await page.locator('.ct-help').isHidden(), 'the keyboard hint should stay hidden on a phone');
    },
    { query: '?debug', device: 'Pixel 7' },
  );
})();
