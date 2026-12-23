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
  const cutLine = (ls) => ls.find((t) => /cut off/.test(t) && /Ladder/i.test(t));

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
  // the toast, read at once: it is gone after a few seconds
  const toasts = await page.locator('.kit-toast').allInnerTexts();
  check(toasts.some((t) => /Mist Condenser cut off/.test(t) && /lay ladders/.test(t)), `a cut-off toast should show: ${JSON.stringify(toasts)}`);
  check(await cutNow(), 'with the walkway floor broken the sim should mark the condenser cut off');
  check((await T(() => window.__brinkhold.M.sides[0].stranded.water)) >= 5, 'its water should be counted as stranded');

  // The panel of the condenser.
  await clickCell(page, T, w.end, w.r, tap);
  const st = await stateText(page);
  check(/Cut off/.test(st) && /ladders/.test(st) && /walkway/.test(st), `the condenser panel should say it is cut off and to lay a Ladder: ${st}`);
  check(!/No crew free for it|crew are on their way/.test(st), 'a cut-off room must not say that its crew are busy or on their way');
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

  // ---- the "Lay ladders" button on a cut-off room's panel
  const ladderPlans = () => T(() => window.__brinkhold.M.sides[0].plans.filter((p) => p.type === 'ladder').map((p) => ({ i: p.r * 30 + p.c, bridge: p.bridge })));
  const bridgeBtn = page.locator('.bh-ctx .bh-bridge button');
  await T(() => window.__brinkhold.qLive(false)); // on a slow machine its "Frame rate is low" toast would take the place of the ones read here
  const clearToasts = () => T(() => document.querySelectorAll('.kit-toast').forEach((e) => e.remove()));
  // The ladder comes out again: the condenser is cut off again, and the panel offers to lay it.
  await T(
    ([c, r]) => {
      const { B, M } = window.__brinkhold;
      B.setFix(M.sides[0], B.idx(c, r), 0);
      window.__brinkhold.fast(1);
    },
    [gapC, w.r],
  );
  check(await cutNow(), 'with its ladder gone the condenser should be cut off again');
  await clickCell(page, T, w.end, w.r, tap);
  const want = await T((id) => {
    const { B, M } = window.__brinkhold;
    return B.bridgeCells(M.sides[0], M.sides[0].byId.get(id));
  }, w.id);
  check(want && want.length >= 1, `the sim should know a way across: ${JSON.stringify(want)}`);
  const lab = await bridgeBtn.innerText();
  const alloy = await T(() => window.__brinkhold.B.FIX.ladder.cost.alloy);
  check(lab === `Lay ${want.length} ${want.length === 1 ? 'ladder' : 'ladders'} to reach it (${want.length * alloy} alloy)`, `the button should show the count and cost from bridgeCells (${want.length}): "${lab}"`);
  check(!(await bridgeBtn.isDisabled()), 'the button should be enabled');
  await shot('bridge-button');
  if (!tap) {
    await bridgeBtn.hover();
    await sleep(200);
    await rawShot('bridge-hover'); // the cells it would lay are lit on the canvas
  }
  await clearToasts();
  await bridgeBtn.click();
  await sleep(150);
  let plans = await ladderPlans();
  check(plans.length === want.length && want.every((i) => plans.some((p) => p.i === i && p.bridge === true)), `ladder plans with bridge: true should sit at exactly ${JSON.stringify(want)}: ${JSON.stringify(plans)}`);
  let tx = await page.locator('.kit-toast').allInnerTexts();
  check(tx.some((t) => new RegExp(`^${want.length} ${want.length === 1 ? 'ladder' : 'ladders'} laid to reach the Mist Condenser`).test(t) && /first/.test(t)), `a toast should say the ladders were laid: ${JSON.stringify(tx)}`);
  check(/planned/.test(await bridgeBtn.innerText()) && (await bridgeBtn.isDisabled()), `with the ladders planned the button should say so and be disabled: "${await bridgeBtn.innerText()}"`);
  // Ordinary ladders the player planned in the gap wait their turn: the button offers to put them first.
  await T(() => {
    for (const p of window.__brinkhold.M.sides[0].plans) if (p.type === 'ladder') p.bridge = false;
  });
  await sleep(600);
  const slowLab = await bridgeBtn.innerText();
  check(/^Build the planned ladders? first$/.test(slowLab) && !(await bridgeBtn.isDisabled()), `with ordinary ladders planned in the gap the button should offer to put them first: "${slowLab}"`);
  await clearToasts();
  await bridgeBtn.click();
  await sleep(150);
  plans = await ladderPlans();
  check(plans.length === want.length && plans.every((p) => p.bridge === true), `the planned ladders should now go first: ${JSON.stringify(plans)}`);
  tx = await page.locator('.kit-toast').allInnerTexts();
  check(tx.some((t) => /go first now/.test(t)), `a toast should say so: ${JSON.stringify(tx)}`);
  check(/planned/.test(await bridgeBtn.innerText()) && (await bridgeBtn.isDisabled()), `then the button is done: "${await bridgeBtn.innerText()}"`);
  // The builders go there and the condenser rejoins.
  await T(() => {
    const F = window.__brinkhold.M.sides[0];
    F.byId.get(F.coreId).inv.alloy = 300;
  });
  let rejoined = false;
  for (let k = 0; k < 60 && !rejoined; k++) {
    await T(() => window.__brinkhold.fast(2));
    rejoined = !(await cutNow());
  }
  check(rejoined, 'the laid ladders should be built and the condenser rejoin the core');
  check((await ladderPlans()).length === 0, 'the ladder plans should be done');
  await sleep(100);
  check(!(await page.locator('.bh-ctx .bh-bridge').isVisible()), 'the button should go once the room is reachable');

  // ---- the core cut off: every hand out at the condenser when the walkway floor goes again
  const coreCut = () => T(() => window.__brinkhold.M.sides[0].byId.get(window.__brinkhold.M.sides[0].coreId).cut);
  const coreAt = await T(([c, r, id]) => {
    const { B, M } = window.__brinkhold;
    const F = M.sides[0];
    const st = F.byId.get(id).stands[0];
    for (const cr of F.crew) {
      cr.job = null;
      cr.path = null;
      cr.goal = -1;
      cr.at = st;
      cr.x = (st % B.GW) + 0.5;
      cr.y = Math.floor(st / B.GW) + 1;
    }
    B.setFix(F, B.idx(c, r), 0); // the gap's ladder shot away
    window.__brinkhold.fast(1);
    const core = F.byId.get(F.coreId);
    return { c: core.c, r: core.r + core.h - 1 };
  }, [gapC, w.r, w.id]);
  check(await coreCut(), 'with every hand out at the condenser and the gap open, the core should be the room cut off');
  check(!(await cutNow()), 'and the condenser, where the crew are, should not be');
  await clickCell(page, T, coreAt.c, coreAt.r, tap);
  const cst = await stateText(page);
  check(/Cut off/.test(cst) && /none of the crew can walk to the core/.test(cst) && /cannot be mended/.test(cst), `the core's panel should say it is cut off: ${cst}`);
  check((await page.locator('.bh-ctx .bh-state').getAttribute('data-lvl')) === 'bad', "the core's cut-off state is a bad one");
  check((await bridgeBtn.isVisible()) && /^Lay \d+ ladders? to reach it/.test(await bridgeBtn.innerText()), `the core's panel should offer the ladders back to it: "${(await bridgeBtn.isVisible()) ? await bridgeBtn.innerText() : 'hidden'}"`);
  await shot('core-cut');
  await page.keyboard.press('Escape');
  await sleep(150);
  await T(() => window.__brinkhold.fast(0));
  const coreAdvice = await adviceLines(page);
  check(coreAdvice.some((t) => /Command Core is cut off from the crew/.test(t)), `the orders should say the core is cut off: ${JSON.stringify(coreAdvice)}`);
  // Joined up again for the checks that follow.
  await T(([c, r]) => {
    const { B, M } = window.__brinkhold;
    B.setFix(M.sides[0], B.idx(c, r), B.LADDER);
    window.__brinkhold.fast(1);
  }, [gapC, w.r]);
  check(!(await coreCut()), 'a ladder back in the gap joins the core up again');

  // Two rooms cut by one shell: a second walkway out to the left, both floors broken in one step.
  const left = await T(() => {
    const { B, M } = window.__brinkhold;
    const F = M.sides[0];
    const core = F.byId.get(F.coreId);
    const r = core.r + core.h - 1;
    const end = core.c - 4;
    for (let c = end; c < core.c; c++) F.kind[B.idx(c, r)] = B.OPEN;
    const room = B.addRoom(F, 'condenser', end, r);
    F.structDirty = F.walkDirty = true;
    // a second room further out along the same walkway
    const far = end - 5;
    for (let c = far; c < end; c++) F.kind[B.idx(c, r)] = B.OPEN;
    const second = B.addRoom(F, 'condenser', far, r);
    F.structDirty = F.walkDirty = true;
    return { r, end, id: room.id, far, second: second.id };
  });
  await T(() => window.__brinkhold.fast(1));
  check(!(await T((id) => window.__brinkhold.M.sides[0].byId.get(id).cut, left.id)), 'the left condenser should be reachable at first');
  check(!(await T((id) => window.__brinkhold.M.sides[0].byId.get(id).cut, left.second)), 'the far left condenser should be reachable at first');
  await clearToasts();
  await T(
    ([c0, r]) => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      for (const c of [c0, c0 + 1]) for (let k = 0; k < 40 && F.kind[B.idx(c, r + 1)] !== B.OPEN; k++) B.damageCell(M, M.sides[1], F, c, r + 1, 200, 1);
    },
    [left.end + 1, left.r],
  );
  await T(() => window.__brinkhold.fast(1));
  tx = await page.locator('.kit-toast').allInnerTexts();
  check((await T((id) => window.__brinkhold.M.sides[0].byId.get(id).cut, left.id)) && (await T((id) => window.__brinkhold.M.sides[0].byId.get(id).cut, left.second)), 'both left condensers should now be cut off');
  const multi = tx.filter((t) => /cut off/.test(t));
  check(multi.length === 1 && /^\d+ rooms cut off from the rest of the hold/.test(multi[0]) && /lay ladders/.test(multi[0]), `two or more rooms cut off in one step should give one toast saying "rooms cut off": ${JSON.stringify(tx)}`);
  // Two broken floor cells: the button lays two ladders, at exactly the cells the sim names.
  await clickCell(page, T, left.end, left.r, tap);
  const want2 = await T((id) => {
    const { B, M } = window.__brinkhold;
    return B.bridgeCells(M.sides[0], M.sides[0].byId.get(id));
  }, left.id);
  check(want2 && want2.length >= 2, `two broken floor cells should need two ladders: ${JSON.stringify(want2)}`);
  const lab2 = await bridgeBtn.innerText();
  check(lab2 === `Lay ${want2.length} ladders to reach it (${want2.length * alloy} alloy)`, `the button should show ${want2.length} ladders: "${lab2}"`);
  await bridgeBtn.click();
  await sleep(150);
  plans = await ladderPlans();
  check(plans.length === want2.length && want2.every((i) => plans.some((p) => p.i === i && p.bridge === true)), `all ${want2.length} bridge ladders should be planned at ${JSON.stringify(want2)}: ${JSON.stringify(plans)}`);
  await T(() => {
    const F = window.__brinkhold.M.sides[0];
    for (const p of [...F.plans]) window.__brinkhold.B.cancelPlan(F, p);
  });
  // A pocket behind rock: no way across within the limit.
  const lone = await T(
    ([far, r]) => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      const c0 = far - 3;
      for (let c = c0 - 1; c <= c0; c++) F.kind[B.idx(c, r)] = B.OPEN;
      const room = B.addRoom(F, 'condenser', c0, r);
      F.structDirty = F.walkDirty = true;
      window.__brinkhold.fast(1);
      return { c: c0, id: room.id, cut: room.cut, bc: B.bridgeCells(F, room) };
    },
    [left.far, left.r],
  );
  check(lone.c > 0 && lone.cut && lone.bc === null, `the pocket should be cut off with no way across: ${JSON.stringify(lone)}`);
  await clickCell(page, T, lone.c, left.r, tap);
  check(/No way across within 6 ladders/.test(await bridgeBtn.innerText()) && (await bridgeBtn.isDisabled()), `a room behind rock should say there is no way across: "${await bridgeBtn.innerText()}"`);
  check(/dig a path yourself/.test(await page.locator('.bh-ctx .bh-bridge').innerText()), 'and say to dig a path');
  await shot('bridge-none');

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
  // The toast when the enemy starts easing off.
  await T(() => document.querySelectorAll('.kit-toast').forEach((e) => e.remove()));
  await T(() => {
    const { M } = window.__brinkhold;
    M.events.push({ t: 'easing', side: 1, on: true });
    window.__brinkhold.fast(0);
  });
  let easeToasts = await page.locator('.kit-toast').allInnerTexts();
  check(easeToasts.some((t) => /far behind/.test(t) && /Easy/.test(t) && /eases off/.test(t)), `a toast should say the enemy eases off: ${JSON.stringify(easeToasts)}`);
  // Starving: the advice line and the toast both say crew die without food or water.
  await T(() => document.querySelectorAll('.kit-toast').forEach((e) => e.remove()));
  await T(() => {
    const { M } = window.__brinkhold;
    M.sides[0].crew[0].water = 0; // the UI works out "starving" from the crew each frame
    M.events.push({ t: 'starving', side: 0 });
    window.__brinkhold.fast(0);
  });
  await sleep(200);
  lines = await adviceLines(page);
  check(lines.some((t) => /out of food or water/.test(t) && /lose health and die/.test(t)), `the starving line should say crew lose health and die: ${JSON.stringify(lines)}`);
  easeToasts = await page.locator('.kit-toast').allInnerTexts();
  check(easeToasts.some((t) => /out of food or water/.test(t) && /lose health and die/.test(t)), `the starving toast should say crew lose health and die: ${JSON.stringify(easeToasts)}`);
  await T(() => (window.__brinkhold.M.sides[0].crew[0].water = 100));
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
