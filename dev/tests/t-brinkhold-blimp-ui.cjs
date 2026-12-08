// Brinkhold's blimps in the browser: the Barracks panel launches a raid and says why it cannot, the blimp is drawn and
// announced, an enemy blimp is a warning in the orders, and raiders digging in on your clifftop leave a rope and a toast.
// Looks at the desktop and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Start a siege (no ceasefire), carve a propped hall, build a Barracks, drill four soldiers and stock the stores. */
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
    W.start({ seed: 7, diff: 'normal' });
    const B = W.B;
    const M = W.M;
    M.ceasefire = 0;
    const F = M.sides[0];
    const idx = (c, r) => r * B.GW + c;
    B.grantTech(F, 'all');
    const core = F.byId.get(F.coreId);
    core.inv = { water: 300, food: 300, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 0 };
    while (F.crew.length < 16) B.addCrew(F, core.c, core.r + 1);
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
    for (const cr of F.crew.slice(0, 4)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    W.fast(10);
    return { c: bar.c, r: bar.r, g, floor: g + 1 };
  });
}

(async () => {
await run(
  'brinkhold-blimp-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const rows = () => page.locator('.bh-row').allInnerTexts();
    const bar = await setup(page, T, false);
    await T(() => window.__brinkhold.setPaused(true));
    await T((b) => window.__brinkhold.look(window.__brinkhold.B.cellX(window.__brinkhold.M.sides[0], 3) + 20, (b.g + 1) * 40, 1.2), bar);
    await sleep(300);

    // ---- the panel: the raid party stepper, the reason or the price, and the button
    const p = await T((b) => window.__brinkhold.cellScreen(0, b.c + 1, b.r), bar);
    await page.mouse.click(p.x, p.y);
    await sleep(250);
    const panel = await rows();
    check(panel.some((t) => /^Raid party/.test(t) && /3/.test(t)), `the panel should show the raid party: ${JSON.stringify(panel)}`);
    check(panel.some((t) => /^Blimp/.test(t) && /Ready: 60 alloy/.test(t)), `the panel should say a blimp is ready and what it costs: ${JSON.stringify(panel)}`);
    const party = page.locator('.bh-row', { hasText: 'Raid party' });
    await party.locator('.bh-step button', { hasText: '+' }).click();
    await party.locator('.bh-step button', { hasText: '+' }).click();
    await sleep(150);
    check((await party.innerText()).replace(/\D/g, '') === '4', `the raid party should stop at the blimp's four: ${JSON.stringify(await party.innerText())}`);
    await party.locator('.bh-step button', { hasText: '−' }).click();
    await party.locator('.bh-step button', { hasText: '−' }).click();
    await party.locator('.bh-step button', { hasText: '−' }).click();
    await party.locator('.bh-step button', { hasText: '−' }).click();
    await sleep(200);
    check((await party.innerText()).replace(/\D/g, '') === '1', `and at one: ${JSON.stringify(await party.innerText())}`);
    await party.locator('.bh-step button', { hasText: '+' }).click();
    await party.locator('.bh-step button', { hasText: '+' }).click();
    // Refused while the ceasefire runs.
    await T(() => { window.__brinkhold.M.ceasefire = 60; });
    await sleep(250);
    check((await rows()).some((t) => /^Blimp/.test(t) && /Ceasefire/.test(t)), 'the panel should say the ceasefire stops a raid');
    await page.locator('button', { hasText: 'Launch raid' }).click();
    await sleep(200);
    check((await T(() => window.__brinkhold.M.blimps.length)) === 0, 'Launch raid during the ceasefire should do nothing');
    check((await page.locator('.kit-toast').allInnerTexts()).some((t) => /Ceasefire/.test(t)), 'and should say why');
    await T(() => { window.__brinkhold.M.ceasefire = 0; });
    await sleep(3800); // let the ceasefire banner the toggle raised go before the pictures

    // ---- launch: announced, in the orders, drawn in the air
    await page.locator('button', { hasText: 'Launch raid' }).click();
    await T(() => window.__brinkhold.setPaused(false));
    await sleep(400);
    const up = await T(() => ({ blimps: window.__brinkhold.M.blimps.length, soldiers: window.__brinkhold.B.soldierCount(window.__brinkhold.M.sides[0]) }));
    check(up.blimps === 1 && up.soldiers === 1, `three soldiers should be aboard a blimp (${JSON.stringify(up)})`);
    const toasts = await page.locator('.kit-toast').allInnerTexts();
    check(toasts.some((t) => /Blimp away with 3 soldiers/.test(t)), `the launch should be announced: ${JSON.stringify(toasts)}`);
    await page.keyboard.press('Escape');
    await sleep(300);
    const orders = await page.locator('.bh-advice li').allInnerTexts();
    check(orders.some((t) => /Your blimp lands in \d+ s/.test(t)), `the orders should give a landing time: ${JSON.stringify(orders)}`);
    // Watch it over the chasm, then hanging over their clifftop with the raiders roping down.
    await T(() => {
      const W = window.__brinkhold;
      W.setPaused(true);
      const b = W.M.blimps[0];
      W.fast(20);
      W.look(b.x, b.y + 60, 1.1);
      W.setPaused(true);
    });
    await sleep(400);
    await shot('blimp-flying');
    await T(() => {
      const W = window.__brinkhold;
      const b = W.M.blimps[0];
      while (b.phase === 'fly') W.fast(1);
      W.look(b.x, b.y + 140, 1.3);
      W.setPaused(true);
    });
    await sleep(400);
    await shot('blimp-hanging');
    const hang = await T(() => ({ phase: window.__brinkhold.M.blimps[0] && window.__brinkhold.M.blimps[0].phase }));
    check(hang.phase === 'hang', `the blimp should be hanging over its column (${JSON.stringify(hang)})`);

    // ---- their blimp: a warning in the orders, drawn the other way round
    await T(() => {
      const W = window.__brinkhold;
      const M = W.M;
      const B = W.B;
      M.blimps.length = 0;
      const site = B.raidSite(M.sides[0]);
      M.blimps.push({ id: 90, owner: 1, x: B.WORLD_W - 1500, y: 130, hp: 500, phase: 'fly', t: 0, col: site.c, cargo: [150, 150] });
      W.look(B.WORLD_W - 1500, 200, 1.1);
      W.setPaused(true);
    });
    await sleep(400);
    const warn = await page.locator('.bh-advice li').allInnerTexts();
    check(warn.some((t) => /Enemy blimp lands in \d+ s, 2 aboard/.test(t)), `an enemy blimp should be a warning in the orders: ${JSON.stringify(warn)}`);
    await shot('enemy-blimp');

    // ---- raiders landed on your clifftop and digging in: a toast, a rope, the dig dust
    await T(() => {
      const W = window.__brinkhold;
      const M = W.M;
      const b = M.blimps[0];
      b.phase = 'hang';
      b.x = W.B.cellX(M.sides[0], b.col) + 20;
      b.t = 0;
      b.unloadT = 0;
      W.setPaused(false);
    });
    await sleep(2500);
    const land = await T(() => ({ raid: window.__brinkhold.M.sides[0].raid.length, dig: window.__brinkhold.M.sides[0].raid.filter((r) => r.mode === 'dig').length }));
    check(land.raid === 2 && land.dig >= 1, `two raiders should have landed on your clifftop (${JSON.stringify(land)})`);
    const t2 = await page.locator('.kit-toast').allInnerTexts();
    check(t2.some((t) => /Raiders have roped down onto your clifftop/.test(t)), `the landing should be announced: ${JSON.stringify(t2)}`);
    await T(() => {
      const W = window.__brinkhold;
      const col = W.M.blimps.length ? W.M.blimps[0].col : W.M.sides[0].raid[0].at % W.B.GW;
      W.look(W.B.cellX(W.M.sides[0], col) + 20, 6 * 40 + 80, 1.6);
      W.fast(4);
      W.setPaused(true);
    });
    await sleep(400);
    const ropes = await T(() => window.__brinkhold.M.sides[0].ropes);
    check(ropes >= 1, `the raiders should have let a rope down their hole (${ropes} cells)`);
    await shot('raiders-digging');
    // (Three of the four soldiers left on the blimp: drill a few more and let them meet the raiders.)
    await T(() => {
      const W = window.__brinkhold;
      for (const cr of W.M.sides[0].crew.filter((c) => !c.sol).slice(0, 3)) {
        cr.sol = 1;
        cr.hp = W.B.SOLDIER_HP;
      }
      W.setPaused(false);
      W.fast(60);
      W.setPaused(true);
    });
    const end = await T(() => ({ raid: window.__brinkhold.M.sides[0].raid.length, ropes: window.__brinkhold.M.sides[0].ropes, died: window.__brinkhold.M.sides[0].stats.died }));
    check(end.raid === 0, `soldiers should have seen off two raiders (${JSON.stringify(end)})`);
  },
  { query: '?debug' },
);

// The phone layout: the Raid rows fit and nothing scrolls sideways.
await run(
  'brinkhold-blimp-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const bar = await setup(page, T, true);
    await T(() => window.__brinkhold.setPaused(true));
    await sleep(300);
    const p = await T((b) => window.__brinkhold.cellScreen(0, b.c + 1, b.r), bar);
    await page.touchscreen.tap(p.x, p.y);
    await sleep(300);
    const launch = page.locator('button', { hasText: 'Launch raid' });
    await launch.scrollIntoViewIfNeeded();
    await launch.tap();
    await sleep(200);
    check((await T(() => window.__brinkhold.M.blimps.length)) === 1, 'tapping Launch raid on a phone should send a blimp');
    const wide = await T(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!wide, 'the page should not scroll sideways');
    await shot('raid-panel');
  },
  { device: 'iPhone 13', query: '?debug' },
);
})();
