// Boomtown's looks: the flight never stalls or jumps, and every screen fits every window size.
// Look at the screenshots in dev/tests/shots after changing anything here.
const assert = require('assert');
const { run } = require('./harness.cjs');

const load = (page, { stack, ...change }) =>
  page.evaluate(
    ([change, stack]) => {
      const D = window.__boomtown;
      const r = D.rules.newRun();
      const all = [...r.hand, ...r.deck];
      const mine = stack.map(([a, b]) => all.find((c) => c.r === a && c.s === b));
      r.hand = [...mine, ...all.filter((c) => !mine.includes(c)).slice(0, 8 - mine.length)];
      r.deck = all.filter((c) => !r.hand.includes(c));
      r.boss = { id: 'cloud' };
      D.load(Object.assign(r, change));
      D.stackCards(stack);
    },
    [change, stack],
  );
const FULL = [[6, 1], [13, 0], [13, 2], [13, 1], [6, 3]];
const LATE = { fittings: [{ id: 'kick' }, { id: 'over' }, { id: 'furnace' }, { id: 'neighbours' }, { id: 'crescendo' }], sky: 11, money: 14, stack: FULL };
const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/ace-high'));
  await page.waitForSelector('.kit-overlay.is-title:not([hidden])');
};

/** Nothing the player needs may hang off the screen or sit under something else. */
async function checkFit(page, selectors, label) {
  const bad = await page.evaluate((selectors) => {
    const out = [];
    const [W, H] = [innerWidth, innerHeight];
    for (const selector of selectors) {
      const all = [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      if (!all.length) out.push(`${selector} is missing`);
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`${selector} runs off the screen: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
        else if (el.tagName === 'BUTTON') {
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (top !== el && !el.contains(top)) out.push(`${selector} "${el.textContent.slice(0, 20)}" is covered by ${top && top.className}`);
        }
        const words = document.createRange();
        words.selectNodeContents(el);
        const w = words.getBoundingClientRect();
        const letters = Math.max(...[el, ...el.querySelectorAll('*')].map((q) => parseFloat(getComputedStyle(q).fontSize) || 0));
        if (w.width && (w.left < r.left - 2 || w.right > r.right + 2 || w.bottom > r.bottom + Math.max(6, letters * 0.35))) out.push(`${selector} "${el.textContent.slice(0, 24)}" spills out of its box`);
      }
    }
    return out;
  }, selectors);
  assert.ok(!bad.length, `${label}\n  ${bad.join('\n  ')}`);
}

async function flight(page) {
  // Step one launch by hand, a sixtieth of a second at a time, and write down what the player would see.
  for (const [name, change] of [['early', { target: 120, stack: [[9, 0], [9, 1]] }], ['late', { ...LATE, depot: 9000, target: 35000 }], ['deep', { ...LATE, stars: 300, target: 1e12 }]]) {
    await load(page, change);
    const track = await page.evaluate(() => {
      const D = window.__boomtown;
      const { world } = D;
      const real = world.step.bind(world);
      world.step = () => {}; // the page's own loop only draws
      D.go();
      const frames = [];
      while (world.phase === 'fly' && frames.length < 3000) {
        real(1 / 60);
        const [x, y] = world.toPage(...world.onRocket(-200));
        frames.push({ t: world.t, climbed: world.climbed, speed: world.speed, metres: world.metres, x, y, hold: world.hold > 0, out: world.t > world.burnOut });
      }
      const wide = [];
      while (world.phase === 'wide' && wide.length < 1200) {
        real(1 / 60);
        wide.push(world.pull);
      }
      delete world.step;
      return { frames, wide, lift: world.curve[1][0], mode: D.mode };
    });
    const { frames, wide, lift } = track;
    const up = frames.filter((f) => f.t > lift + 0.35 && !f.out);
    for (let i = 1; i < frames.length; i++) {
      assert.ok(frames[i].metres >= frames[i - 1].metres * 0.999999, `${name}: the height drops at ${frames[i].t}`);
      assert.ok(frames[i].climbed >= frames[i - 1].climbed, `${name}: the rocket falls at ${frames[i].t}`);
      assert.ok(Math.hypot(frames[i].x - frames[i - 1].x, frames[i].y - frames[i - 1].y) < 60, `${name}: the rocket jumps across the screen at ${frames[i].t}`);
    }
    for (let i = 1; i < up.length; i++) assert.ok(up[i].speed >= up[i - 1].speed * 0.995, `${name}: the rocket slows down before the engine cuts out, at ${up[i].t}`);
    assert.ok(up[up.length - 1].speed > up[0].speed * 2, `${name}: it should get much faster`);
    const spread = (key) => Math.max(...frames.map((f) => f[key])) - Math.min(...frames.map((f) => f[key]));
    assert.ok(spread('x') > 25 && spread('y') > 60, `${name}: the rocket should move about the frame (${Math.round(spread('x'))} x ${Math.round(spread('y'))})`);
    assert.ok(frames.length / 60 < 16, `${name}: ${(frames.length / 60).toFixed(1)} s is too long`);
    assert.ok(wide.every((p, i) => !i || p <= wide[i - 1] + 1e-9), `${name}: the camera pulls back in one move`);
    assert.equal(track.mode, 'land');
    console.log(`ok  ${name}: ${(frames.length / 60).toFixed(1)} s of flight, speed ${Math.round(up[0].speed)} to ${Math.round(up[up.length - 1].speed)}`);
  }
}

const TABLE = ['.bt-score', '.bt-card', '.bt-redraw', '.bt-ignite', '.bt-smalls button', '.bt-sort', '.bt-stage', '.bt-fitting', '.bt-tag', '.bt-hand', '.bt-boss'];
const SHOP = ['.bt-reroll', '.bt-leave', '.bt-shop__next'];

/** Title, table, result and shop at one window size. */
async function screens(page, shot, name) {
  await open(page);
  await page.waitForTimeout(900);
  await checkFit(page, ['.is-title .kit-btn', '.is-title .kit-stats', '.bt-logo'], `${name}: title`);
  await shot('title');
  // Long numbers, long names and five fittings: the worst case for space.
  await load(page, { ...LATE, sky: 14, score: 2.2e24, target: 3.3e25, stars: 6 });
  await page.waitForTimeout(400);
  await checkFit(page, TABLE, `${name}: table`);
  await shot('table');
  await load(page, { ...LATE, target: 300 });
  await page.keyboard.press('Enter');
  await page.evaluate(() => (window.__boomtown.world.fast = 14));
  await page.waitForFunction(() => window.__boomtown.mode === 'land', null, { timeout: 25000 });
  await page.waitForTimeout(1300);
  await checkFit(page, ['.bt-next', '.bt-seen', '.bt-height', '.bt-score'], `${name}: result`);
  await shot('result');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await checkFit(page, SHOP, `${name}: shop`);
  await shot('shop');
  for (const buy of await page.locator('.bt-shop .bt-buy').all()) await buy.scrollIntoViewIfNeeded(); // all can be reached
  await page.keyboard.press('Escape');
  await checkFit(page, ['.kit-overlay .kit-btn'], `${name}: menu`);
}

(async () => {
  await run('ace-high-flight', async (page) => {
    await open(page);
    await flight(page);
  }, { query: '?debug' });

  const sizes = [['laptop', 1280, 800], ['small', 1024, 600], ['wide', 1920, 800], ['phone', 400, 820], ['landscape', 820, 400]];
  const checks = sizes.map(([name, width, height]) => () => run(`ace-high-${name}`, (page, { shot }) => screens(page, shot, name), { query: '?debug', viewport: { width, height } }));
  checks.push(() =>
    run('ace-high-calm', async (page, { shot }) => {
      // Reduced motion: no flight at all, straight to the result.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page);
      await load(page, { ...LATE, target: 300 });
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => window.__boomtown.mode), 'land');
      const shake = await page.evaluate(() => window.__boomtown.world.shake.size);
      assert.equal(shake, 0);
      await page.waitForTimeout(300);
      await shot('result');
    }, { query: '?debug' }),
  );
  // Three at a time: each one keeps a processor busy drawing.
  const next = async () => {
    for (let check = checks.shift(); check; check = checks.shift()) await check();
  };
  await Promise.all([next(), next(), next()]);
})();
