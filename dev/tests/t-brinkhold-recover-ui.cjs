// Brinkhold, when the crew cannot reach what they need, in the browser:
//  - a Mist Condenser whose walkway floor a shell has broken is "cut off": its panel says so and that a Ladder in the gap
//    reconnects it, the advice list names it (and stays in the five lines), and a Ladder laid in the gap clears both;
//  - "Water runs dry in…" counts the crew's drinking and leaves out stranded water;
//  - Easy says when the enemy is easing off, and repairs say when they wait on the alloy reserve;
//  - a Drone Bay holding back for the reserve says so.
// Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

async function setup(page, T, tap) {
  const overlay = '.kit-overlay:not([hidden])';
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  const click = tap ? (l) => l.tap() : (l) => l.click();
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector(`${overlay} .bh-help`);
  await click(page.locator(`${overlay} button`, { hasText: 'Dig in' }));
  await T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'easy' });
    W.setPaused(true);
  });
}
/** A walkway from the core out to the cliff face with a Mist Condenser at the end of it. Returns the cells. */
function buildWalkway() {
  const { B, M } = window.__brinkhold;
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  const r = core.r + core.h - 1; // the walkway runs out from the core's floor row, floored by the rock under it
  const c0 = core.c + core.w;
  let end = c0;
  while (B.isRockK(B.kAt(F, end + 1, r))) end++;
  // Open the rock from the core to the face, as digging would, and put the condenser on the last cell.
  for (let c = c0; c <= end; c++) F.kind[B.idx(c, r)] = B.OPEN;
  const room = B.addRoom(F, 'condenser', end, r);
  F.structDirty = F.walkDirty = true;
  return { r, c0, end, id: room.id };
}
async function clickCell(page, T, c, r, tap) {
  await T(
    ([c, r]) => {
      const W = window.__brinkhold;
      W.look(W.B.cellX(W.M.sides[0], c) + W.B.C / 2, r * W.B.C + W.B.C / 2, 1.6);
    },
    [c, r],
  );
  await sleep(120);
  const p = await T(([c, r]) => window.__brinkhold.cellScreen(0, c, r), [c, r]);
  if (tap) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await sleep(150);
}
const adviceLines = (page) => page.locator('.bh-advice li').allInnerTexts();
const stateText = (page) => page.locator('.bh-ctx .bh-state').innerText();
/** Deselect and show the orders list. */
async function showOrders(T) {
  await T(() => {
    window.__brinkhold.selected = null;
  }).catch(() => {});
}

async function body(page, { shot: rawShot }, tap) {
  // The panel sits under the build palette: scroll it into view for the picture.
  const shot = async (label) => {
    await page.locator('.bh-ctx').scrollIntoViewIfNeeded();
    await sleep(100);
    await rawShot(label);
    await page.locator('.bh-ctx').screenshot({ path: require('path').join(__dirname, 'shots', `brinkhold-recover-ui${tap ? '-phone' : ''}-${label}-ctx.png`) });
  };
  const T = (fn, arg) => page.evaluate(fn, arg);
  await setup(page, T, tap);
  const w = await T(buildWalkway);
  await T(() => {
    const { M } = window.__brinkhold;
    M.ceasefire = 0;
    window.__brinkhold.fast(1);
  });
  const cutNow = () => T((id) => window.__brinkhold.M.sides[0].byId.get(id).cut, w.id);
  check(!(await cutNow()), 'a condenser at the end of an unbroken walkway must not be cut off');
  const cutLine = (ls) => ls.find((t) => /cut off/.test(t) && /Ladder/.test(t));

  // ---- a shell breaks the walkway floor (through the sim's own damage), well short of the condenser
  const gapC = w.c0 + 1;
  check(gapC < w.end, `the walkway should be longer than two cells (${JSON.stringify(w)})`);
  await T(
    ([c, r]) => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      const hit = M.sides[1];
      for (let k = 0; k < 40 && F.kind[B.idx(c, r + 1)] !== B.OPEN; k++) B.damageCell(M, hit, F, c, r + 1, 200, 1);
    },
    [gapC, w.r],
  );
  check((await T(([c, r]) => window.__brinkhold.M.sides[0].kind[window.__brinkhold.B.idx(c, r + 1)] === window.__brinkhold.B.OPEN, [gapC, w.r])), 'the shell should have broken the floor cell');
  // Some water in the condenser's tank, so it is stranded stock.
  await T((id) => {
    const F = window.__brinkhold.M.sides[0];
    F.byId.get(id).inv.water = 6;
    F.byId.get(F.coreId).inv.water = 2;
    window.__brinkhold.fast(1);
  }, w.id);
  check(await cutNow(), 'with the walkway floor broken the sim should mark the condenser cut off');
  check((await T(() => window.__brinkhold.M.sides[0].stranded.water)) >= 5, 'its water should be counted as stranded');

  // The panel of the condenser.
  await clickCell(page, T, w.end, w.r, tap);
  const st = await stateText(page);
  check(/Cut off/.test(st) && /Ladder/.test(st) && /walkway/.test(st), `the condenser panel should say it is cut off and to lay a Ladder: ${st}`);
  check(!/No crew at it yet/.test(st), 'a cut-off room must not say "No crew at it yet"');
  check((await page.locator('.bh-ctx .bh-state').getAttribute('data-lvl')) === 'bad', 'the cut-off state is a bad one');
  await shot('cut-panel');
  // The advice list, with nothing selected.
  await T(() => {
    const W = window.__brinkhold;
    W.M.ceasefire = 0;
  });
  await page.keyboard.press('Escape');
  await sleep(150);
  await T(() => window.__brinkhold.fast(0));
  let lines = await adviceLines(page);
  check(lines.length >= 1 && lines.length <= 5, `advice should show one to five lines: ${lines.length}`);
  check(cutLine(lines) && /Mist Condenser/.test(cutLine(lines)) && /water/.test(cutLine(lines)), `the advice should name the cut-off condenser and its stranded water: ${JSON.stringify(lines)}`);
  // The runs-dry line: crew drink, the stranded water does not count, and nothing reachable is made.
  check(lines.some((t) => /^Water runs dry in \d+:\d\d/.test(t)), `water should be running dry (2 reachable, crew drinking): ${JSON.stringify(lines)}`);
  check(await T(() => window.__brinkhold.M.sides[0].crew.length >= 2), 'there should be crew drinking');
  // That it stays even when the list is crowded: fill the rest of the list with trouble.
  await T(() => {
    const { M, B } = window.__brinkhold;
    const F = M.sides[0];
    M.ceasefire = 100;
    F.raid.push({ owner: 1, at: 0, hp: 5, id: 99 });
    M.sides[1].easing = true;
    window.__brinkhold.fast(0);
  });
  lines = await adviceLines(page);
  check(lines.length === 5 && cutLine(lines), `a full list must still carry the cut-off line: ${JSON.stringify(lines)}`);
  await T(() => {
    const { M } = window.__brinkhold;
    M.sides[0].raid.length = 0;
    M.sides[1].easing = false;
    M.ceasefire = 0;
  });
  await T(() => window.__brinkhold.fast(0));
  await shot('cut-advice');

  // ---- a Ladder in the gap joins it up again
  await T(
    ([c, r]) => {
      const { B, M } = window.__brinkhold;
      B.setFix(M.sides[0], B.idx(c, r), B.LADDER);
      window.__brinkhold.fast(1);
    },
    [gapC, w.r],
  );
  check(!(await cutNow()), 'a Ladder in the gap should reconnect the condenser');
  lines = await adviceLines(page);
  check(!cutLine(lines), `the cut-off line should go away: ${JSON.stringify(lines)}`);
  await clickCell(page, T, w.end, w.r, tap);
  check(!/Cut off/.test(await stateText(page)), `the panel should stop saying cut off: ${await stateText(page)}`);

  // ---- the toast when it happened
  const toasts = await page.locator('.kit-toast').allInnerTexts();
  check(toasts.some((t) => /Mist Condenser cut off/.test(t) && /Ladder/.test(t)), `a cut-off toast should have shown: ${JSON.stringify(toasts)}`);

  // ---- Easy easing off
  await T(() => {
    const { M } = window.__brinkhold;
    M.diff = 'easy';
    M.sides[1].easing = true;
    for (const rm of M.sides[0].rooms) if (rm.inv && rm.type !== 'core') rm.inv.water = 0;
    M.sides[0].byId.get(M.sides[0].coreId).inv.water = 400;
    window.__brinkhold.fast(0);
  });
  await page.keyboard.press('Escape');
  await sleep(150);
  lines = await adviceLines(page);
  check(lines.some((t) => /far behind/.test(t) && /Easy/.test(t) && /half speed/.test(t) && /blimps/.test(t)), `Easy should say the enemy is easing off: ${JSON.stringify(lines)}`);
  await T(() => (window.__brinkhold.M.sides[1].easing = false));
  await T(() => window.__brinkhold.fast(0));
  check(!(await adviceLines(page)).some((t) => /far behind/.test(t)), 'the easing line should go when the enemy stops');

  // ---- repairs waiting on the reserve
  await T(() => {
    const { B, M } = window.__brinkhold;
    const F = M.sides[0];
    for (const rm of F.rooms) if (rm.inv) rm.inv.alloy = 0;
    F.byId.get(F.coreId).inv.alloy = 10;
    F.byId.get(F.rooms.find((r) => r.type === 'condenser').id).hp = 10;
    window.__brinkhold.fast(0.5);
  });
  check(await T(() => window.__brinkhold.B.repairFree(window.__brinkhold.M.sides[0]) < 1), 'alloy below the reserve should leave nothing for repairs');
  lines = await adviceLines(page);
  check(lines.some((t) => /Repairs are waiting/.test(t) && /40 alloy/.test(t) && /core/.test(t)), `repairs waiting should show: ${JSON.stringify(lines)}`);
  await T(() => {
    const F = window.__brinkhold.M.sides[0];
    F.byId.get(F.coreId).inv.alloy = 300;
    window.__brinkhold.fast(0.5);
  });
  check(!(await adviceLines(page)).some((t) => /Repairs are waiting/.test(t)), 'with alloy to spare the repairs line should go');

  // ---- a Drone Bay holding back for the reserve (alloy low, a hurt room in reach)
  const bay = await T(() => {
    const { B, M } = window.__brinkhold;
    const F = M.sides[0];
    const core = F.byId.get(F.coreId);
    for (const rm of F.rooms) if (rm.inv) rm.inv.alloy = 0;
    core.inv.alloy = 10;
    F.byId.get(F.rooms.find((r) => r.type === 'condenser').id).hp = 10;
    for (let c = core.c - 3; c < core.c; c++) for (let r = core.r; r < core.r + core.h; r++) F.kind[B.idx(c, r)] = B.OPEN;
    const r = B.addRoom(F, 'drone', core.c - 2, core.r + 1);
    F.structDirty = F.walkDirty = true;
    return { id: r.id, c: r.c, r: r.r + r.h - 1 };
  });
  await T(() => window.__brinkhold.fast(1));
  const natural = await T((id) => window.__brinkhold.M.sides[0].byId.get(id).mendWhy, bay.id);
  await T((id) => {
    const room = window.__brinkhold.M.sides[0].byId.get(id);
    room.mendWhy = 'keep'; // a Drone Bay needs power and a hand to get this far in the sim: the text is what is checked here
    room.staffed = true;
    room.enabled = true;
    window.__brinkhold.fast(0);
  }, bay.id);
  await clickCell(page, T, bay.c, bay.r, tap);
  const bt = await stateText(page);
  check(/Holding back/.test(bt) && /40 alloy/.test(bt) && /building/.test(bt), `the Drone Bay should say it holds back for the reserve (the sim said ${natural}): ${bt}`);
  await shot('drone-keep');
  check(!(await T(() => document.documentElement.scrollWidth > innerWidth + 1)), 'the page should not scroll sideways');
  console.log(`the sim set the bay's mendWhy to "${natural}" by itself`);
}

(async () => {
  await run('brinkhold-recover-ui', (page, o) => body(page, o, false), { query: '?debug', viewport: { width: 1280, height: 760 } });
  await run('brinkhold-recover-ui-phone', (page, o) => body(page, o, true), { query: '?debug', device: 'iPhone 13' });
})();
