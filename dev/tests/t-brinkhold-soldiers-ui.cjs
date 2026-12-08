// Brinkhold's soldiers in the browser: the Barracks panel sets the garrison (clamped, with the reason), recruits show
// up as soldiers, and raiders in the hold are announced. Looks at both the desktop and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Start a siege, carve a propped hall, build a Barracks and stock the stores. Returns where the Barracks is. */
async function setup(page, T, tap) {
  const overlay = '.kit-overlay:not([hidden])';
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
  const click = tap ? (l) => l.tap() : (l) => l.click();
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector(`${overlay} .bh-help`);
  await click(page.locator(`${overlay} button`, { hasText: 'Dig in' }));
  return T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'easy' });
    const B = W.B;
    const F = W.M.sides[0];
    const idx = (c, r) => r * B.GW + c;
    B.grantTech(F, 'all');
    const core = F.byId.get(F.coreId);
    core.inv = { water: 120, food: 120, ore: 0, alloy: 300, shells: 60, missiles: 0, crystal: 0 };
    while (F.crew.length < 14) B.addCrew(F, core.c, core.r + 1);
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
    for (const c of [3, 8]) for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    W.fast(3);
    const bar = B.addRoom(F, 'barracks', 0, g);
    W.fast(3);
    return { c: bar.c, r: bar.r, g, floor: g + 1 };
  });
}

(async () => {
await run(
  'brinkhold-soldiers-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const cell = (c, r) => T(([c2, r2]) => window.__brinkhold.cellScreen(0, c2, r2), [c, r]);
    const rows = () => page.locator('.bh-row').allInnerTexts();
    const bar = await setup(page, T, false);
    await T(() => window.__brinkhold.setPaused(true));
    await T((b) => window.__brinkhold.look(window.__brinkhold.B.cellX(window.__brinkhold.M.sides[0], 3) + 20, (b.g + 1) * 40, 1.2), bar);
    await sleep(300);

    // ---- the Barracks panel: garrison stepper, soldier count, the drill line and the rule behind the limit
    const p = await cell(bar.c + 1, bar.r);
    await page.mouse.click(p.x, p.y);
    await sleep(250);
    const panel = await rows();
    check(panel.some((t) => /^Bunks/.test(t) && /12/.test(t)), `a Barracks should list its twelve bunks: ${JSON.stringify(panel)}`);
    check(panel.some((t) => /^Soldiers/.test(t) && /0 on strength/.test(t)), `the panel should count soldiers: ${JSON.stringify(panel)}`);
    check(panel.some((t) => /^Garrison/.test(t)), `the panel should have a garrison row: ${JSON.stringify(panel)}`);
    check(panel.some((t) => /^Drill/.test(t) && /No garrison wanted/.test(t)), `the drill line should say nothing is wanted: ${JSON.stringify(panel)}`);
    const plus = page.locator('.bh-row', { hasText: 'Garrison' }).locator('.bh-step button', { hasText: '+' });
    const minus = page.locator('.bh-row', { hasText: 'Garrison' }).locator('.bh-step button', { hasText: '−' });
    check((await plus.count()) === 1 && (await minus.count()) === 1, 'the garrison stepper should have a plus and a minus');
    await plus.click();
    await plus.click();
    await plus.click();
    await sleep(150);
    check((await T(() => window.__brinkhold.M.sides[0].garrison)) === 3, 'three clicks on + should want three soldiers');
    await minus.click();
    await sleep(100);
    check((await T(() => window.__brinkhold.M.sides[0].garrison)) === 2, 'a click on − should want one fewer');
    for (let k = 0; k < 20; k++) await plus.click();
    const max = await T(() => ({ g: window.__brinkhold.M.sides[0].garrison, max: window.__brinkhold.B.garrisonMax(window.__brinkhold.M.sides[0]) }));
    check(max.g === max.max && max.max >= 1, `+ should stop at the most the crew allow (${JSON.stringify(max)})`);
    for (let k = 0; k < 30; k++) await minus.click();
    check((await T(() => window.__brinkhold.M.sides[0].garrison)) === 0, '− should stop at none');
    await plus.click();
    await plus.click();
    await T(() => window.__brinkhold.setPaused(false));
    await sleep(600);
    const drilling = await rows();
    check(drilling.some((t) => /^Drill/.test(t) && /(Drilling|Calling a worker)/.test(t)), `the drill line should say drilling has begun: ${JSON.stringify(drilling)}`);
    await shot('drilling');

    // ---- recruits become soldiers: counted, announced and drawn
    await T(() => window.__brinkhold.fast(60));
    await T(() => window.__brinkhold.setPaused(true));
    await sleep(300);
    const sold = await T(() => ({ n: window.__brinkhold.B.soldierCount(window.__brinkhold.M.sides[0]), sol: window.__brinkhold.M.sides[0].crew.filter((c) => c.sol).length }));
    check(sold.n === 2 && sold.sol === 2, `two soldiers should be on strength after a minute (${JSON.stringify(sold)})`);
    const after = await rows();
    check(after.some((t) => /^Soldiers/.test(t) && /2 on strength/.test(t)), `the panel should count them: ${JSON.stringify(after)}`);
    check(after.some((t) => /^Drill/.test(t) && /Garrison full/.test(t)), `the drill line should say the garrison is full: ${JSON.stringify(after)}`);
    await shot('soldiers');

    // ---- raiders: announced, listed in the orders, fought, and gone
    await T((b) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      W.B.spawnRaider(W.M, F, 1, W.B.idx(9, b.floor));
      W.B.spawnRaider(W.M, F, 1, W.B.idx(9, b.floor));
      W.setPaused(false);
    }, bar);
    await sleep(500);
    const toast = await page.locator('.kit-toast').allInnerTexts();
    check(toast.some((t) => /Raiders in your hold/.test(t)), `a raid should be announced: ${JSON.stringify(toast)}`);
    await page.keyboard.press('Escape'); // the Orders list shows when nothing is selected
    await sleep(300);
    const orders = await page.locator('.bh-advice li').allInnerTexts();
    check(orders.some((t) => /2 raiders in your hold: 2 soldiers on the way/.test(t)), `the orders should list the raid: ${JSON.stringify(orders)}`);
    await shot('raid');
    const gone = await T(async () => {
      const W = window.__brinkhold;
      W.fast(40);
      return { raiders: W.M.sides[0].raid.length, soldiers: W.B.soldierCount(W.M.sides[0]) };
    });
    check(gone.raiders === 0 && gone.soldiers >= 1, `two soldiers should have seen off two raiders (${JSON.stringify(gone)})`);
    await shot('after-raid');
  },
  { query: '?debug' },
);

// The phone layout: the same panel, the same stepper, nothing sideways.
await run(
  'brinkhold-soldiers-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const bar = await setup(page, T, true);
    await T(() => window.__brinkhold.setPaused(true));
    await sleep(300);
    const p = await T((b) => window.__brinkhold.cellScreen(0, b.c + 1, b.r), bar);
    await page.touchscreen.tap(p.x, p.y);
    await sleep(300);
    const plus = page.locator('.bh-row', { hasText: 'Garrison' }).locator('.bh-step button', { hasText: '+' });
    await plus.scrollIntoViewIfNeeded();
    await plus.tap();
    await plus.tap();
    check((await T(() => window.__brinkhold.M.sides[0].garrison)) === 2, 'tapping + twice on a phone should want two soldiers');
    const wide = await T(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!wide, 'the page should not scroll sideways');
    await shot('stepper');
  },
  { device: 'iPhone 13', query: '?debug' },
);
})();
