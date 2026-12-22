// Boomtown (id ace-high) played through the page: building, launching, the shop, saving, both endings.
const assert = require('assert');
const { run } = require('./harness.cjs');

const KEY = 'workgames:game:ace-high:';

run(
  'ace-high',
  async (page, { shot }) => {
    const put = (name, value) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY + name, value]);
    const get = (name) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY + name);
    const mode = () => page.evaluate(() => window.__boomtown.mode);
    const until = (want) => page.waitForFunction((m) => window.__boomtown && window.__boomtown.mode === m, want, { timeout: 25000, polling: 50 });
    const state = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__boomtown.run)));
    const button = (name) => page.locator('.kit-overlay').getByRole('button', { name, exact: true });
    const open = async () => {
      await page.evaluate(() => (location.hash = '/play/ace-high'));
      await page.waitForSelector('.kit-overlay.is-title:not([hidden])');
    };
    /** Start from a run set up by hand; the rocket is built from `stack`. */
    const load = (change, stack = []) =>
      page.evaluate(
        ([change, stack]) => {
          const D = window.__boomtown;
          const r = D.rules.newRun();
          const all = [...r.hand, ...r.deck];
          const mine = stack.map(([a, b]) => all.find((c) => c.r === a && c.s === b));
          r.hand = [...mine, ...all.filter((c) => !mine.includes(c)).slice(0, 8 - mine.length)];
          r.deck = all.filter((c) => !r.hand.includes(c));
          r.boss = { id: 'returns' };
          D.load(Object.assign(r, change));
          D.stackCards(stack);
        },
        [change, stack],
      );
    const fullHouse = [[6, 1], [13, 0], [13, 2], [13, 1], [6, 3]];
    const order = () => page.evaluate(() => window.__boomtown.stack.map((c) => `${c.r}.${c.s}`).join(' '));
    /** Launch and rush the rocket to the ground. */
    const fly = async () => {
      await page.keyboard.press('Enter');
      await until('fly');
      await page.evaluate(() => (window.__boomtown.world.fast = 14));
      await until('land');
    };

    // ---- 1. A player coming back from Ace High keeps their records, and only loses the old run.
    await put('run', { v: 1, phase: 'play', table: 3 });
    await put('bestRound', 5);
    await put('wins', 2);
    await open();
    const title = await page.locator('.kit-overlay').innerText();
    assert.match(title, /Ace High is now Boomtown/);
    assert.match(title, /Best round\s*5/);
    assert.match(title, /Runs won\s*2/);
    assert.equal(await button(/Continue/).count(), 0, 'an old run can’t be continued');
    await shot('title');

    // ---- 2. The first run opens with the rules, then cards stack by key and by click.
    await button('New run').click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=How to play');
    await button('Got it').click();
    assert.equal((await get('run')).v, 2, 'the new run is saved straight away');
    for (const key of ['1', '2', '3']) await page.keyboard.press(key);
    await page.locator('.bt-card').nth(4).click();
    assert.equal(await page.locator('.bt-card.is-used').count(), 4);
    assert.equal(await page.locator('.bt-stage:enabled').count(), 4);

    // ---- 3. Order: tap two stages, drag one, move one with the arrows.
    await load({}, fullHouse);
    assert.equal(await order(), '6.1 13.0 13.2 13.1 6.3');
    const stage = page.locator('.bt-stage');
    await stage.nth(0).click();
    await stage.nth(4).click();
    assert.equal(await order(), '6.3 13.0 13.2 13.1 6.1', 'tapping two stages swaps them');
    const [from, to] = [await stage.nth(0).boundingBox(), await stage.nth(2).boundingBox()];
    await page.mouse.move(from.x + 30, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y - 15, { steps: 3 });
    await page.mouse.move(from.x + 30, to.y + to.height / 2, { steps: 4 });
    await page.mouse.up();
    assert.equal(await order(), '13.0 13.2 6.3 13.1 6.1', 'dragging moves a stage');
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowUp'); // picks up the top stage
    await page.keyboard.press('ArrowDown');
    assert.equal(await order(), '13.0 13.2 6.3 6.1 13.1', 'arrows move a stage');
    await page.keyboard.press('Backspace');
    assert.equal(await order(), '');

    // Tabbing through everything must never scroll the game, or reach a panel that is off screen.
    const reached = new Set();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      reached.add(await page.evaluate(() => document.activeElement.className));
    }
    assert.ok(![...reached].some((name) => /bt-next|bt-faster/.test(name)), 'hidden buttons can’t be reached');
    const [top] = await page.evaluate(() => [[...document.querySelectorAll('.bt-root, .bt-root *')].reduce((most, el) => Math.max(most, el.scrollTop), 0)]);
    assert.equal(top, 0, 'nothing has scrolled');
    await page.evaluate(() => document.activeElement.blur());

    // ---- 4. Redraw swaps everything except what is on the rocket.
    await load({ redraws: 3 }, fullHouse.slice(0, 3));
    const before = (await state()).hand.map((c) => `${c.r}.${c.s}`);
    await page.keyboard.press('KeyD');
    const after = (await state()).hand.map((c) => `${c.r}.${c.s}`);
    assert.deepEqual(before.filter((c) => after.includes(c)).sort(), ['13.0', '13.2', '6.1']);
    assert.equal(await order(), '6.1 13.0 13.2');
    assert.equal(await page.locator('.bt-redraw').innerText(), 'Redraw 2');

    // ---- 5. A launch counts the moment it is lit: leave mid-flight and it still happened.
    await load({ target: 1e6 }, fullHouse);
    await page.keyboard.press('Enter');
    await until('fly');
    await page.waitForFunction(() => window.__boomtown.world.t > 1.3);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    const frozen = await page.evaluate(() => window.__boomtown.world.t);
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => window.__boomtown.world.t), frozen, 'the menu pauses the flight');
    await button('Save and quit').click();
    await page.waitForSelector('.hero');
    assert.equal(await page.evaluate(() => typeof window.__boomtown), 'undefined', 'the debug hook goes with the game');
    const saved = await get('run');
    assert.equal(saved.rockets, 3);
    assert.ok(saved.score > 0);
    await open();
    await button(/Continue/).click();
    await until('build');
    assert.equal((await state()).score, saved.score);

    // ---- 6. A miss, a near miss of the same place, then a clear.
    await load({ target: 1e6 }, fullHouse);
    await fly();
    const { last } = await state();
    assert.equal(last.tier, 0);
    assert.match(await page.locator('.bt-landing').innerText(), /to go[\s\S]*Build again/);
    await load({ target: last.end * 1.02 }, fullHouse);
    await fly();
    assert.match(await page.locator('.bt-seen').innerText(), /Not quite seen from/);
    await page.keyboard.press('Enter');
    assert.equal(await mode(), 'build');

    await load({ target: 300, money: 40 }, fullHouse);
    await fly();
    const cleared = await state();
    assert.equal(cleared.phase, 'shop');
    assert.match(await page.locator('.bt-landing').innerText(), /Sky cleared[\s\S]*Paid \$/);
    assert.ok((await get('bestReach')) >= cleared.last.end);
    await page.keyboard.press('Enter');
    await until('shop');

    // ---- 7. The shop: buy, sell, reroll, refuse, move on.
    const cash = async () => +(await page.locator('.bt-shop__cash b').innerText()).slice(1);
    const start = await cash();
    const price = +(await page.locator('.bt-pack .bt-buy').first().innerText()).replace(/\D/g, '');
    await page.locator('.bt-pack .bt-buy').first().click();
    assert.equal(await cash(), start - price);
    assert.equal(await page.locator('.bt-rack .bt-badge').count(), 1);
    await page.locator('.bt-blast .bt-buy').first().click();
    assert.equal(await cash(), start - price - 3);
    await shot('shop');
    const stock = await page.locator('.bt-packs').innerText();
    await page.locator('.bt-reroll').click();
    assert.equal(await cash(), start - price - 7);
    assert.notEqual(await page.locator('.bt-packs').innerText(), stock, 'reroll changes the stock');
    assert.match(await page.locator('.bt-reroll').innerText(), /\$5/);
    await page.locator('.bt-rack .bt-small').first().click();
    assert.equal(await page.locator('.bt-rack .bt-badge').count(), 0);
    await page.evaluate(() => (window.__boomtown.run.money = 0));
    await page.locator('.bt-reroll').click();
    await page.waitForSelector('.kit-toast >> text=Not enough cash');
    await page.keyboard.press('Enter');
    await until('build');
    assert.equal((await state()).sky, 1);

    // ---- 8. Out of rockets. The Enter that shows the result must not also press "New run".
    await load({ target: 1e6, rockets: 1 }, fullHouse);
    await fly();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=The town goes back to bed');
    assert.equal(await mode(), 'over');
    assert.equal(await get('run'), null, 'a lost run is gone');
    await shot('lost');

    // ---- 9. Winning, and going on past the end.
    await load({ sky: 23, target: 10 }, fullHouse);
    await fly();
    assert.equal(await get('wins'), 3);
    assert.equal(await get('bestRound'), 8);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=They saw that from the Sun');
    await shot('won');
    await button('Keep going').click();
    await until('shop');
    await page.keyboard.press('Enter');
    await until('build');
    assert.match(await page.locator('.bt-score').innerText(), /Round 9/);
    assert.equal((await get('run')).endless, true);

    // ---- 10. Options stick.
    await page.keyboard.press('Escape');
    await button('Options').click();
    await page.getByRole('radio', { name: 'Low' }).click();
    await page.getByRole('radio', { name: 'Light' }).click();
    await button('Done').click();
    await button('Carry on').click();
    const kept = await get('options');
    assert.equal(kept.shake, 0.4);
    assert.equal(kept.effects, 'light');
    assert.equal(await page.evaluate(() => window.__boomtown.world.light), true);
    console.log('ok  every step');
  },
  { query: '?debug' },
);
