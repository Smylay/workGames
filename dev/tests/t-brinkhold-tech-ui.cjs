// Brinkhold's research tree in the browser: the palette locks a room until its node is done and the tooltip says which,
// the tree screen shows every node in its state (done, researching with a rate, open, banked, locked), a click on an
// open node switches the labs and a click on a locked one says why, and a finished node is announced.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

run(
  'brinkhold-tech-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForSelector(`${overlay} .bh-newgame`);
    await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
    await page.locator(`${overlay} button`, { hasText: /^Start$/ }).click();
    await page.waitForSelector(`${overlay} .bh-help`);
    await page.locator(`${overlay} button`, { hasText: 'Dig in' }).click();
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: a room behind a node is locked and says which node, until the node is done
    const pal = (type) => page.locator(`.bh-pal[data-type="${type}"]`);
    check((await pal('geoplant').getAttribute('data-tech')) === 'geoplants', 'a locked room should name its node');
    check((await pal('geoplant').evaluate((el) => el.classList.contains('is-locked'))), 'Geothermal Plant should start locked');
    await page.locator('.bh-cat', { hasText: 'Industry' }).click();
    check((await pal('foundry').getAttribute('data-tech')) === null && !(await pal('foundry').evaluate((el) => el.classList.contains('is-locked'))), 'the Foundry needs no research');
    await page.locator('.bh-cat', { hasText: 'Life' }).click();
    // The tooltip (mouse hover) names the research it needs.
    const hoverType = await T(() => {
      const b = [...document.querySelectorAll('.bh-pal.is-locked')].find((x) => x.offsetParent);
      return b ? b.dataset.type : null;
    });
    check(hoverType, 'a locked room should be on show in some category');
    await pal(hoverType).hover();
    await page.waitForSelector('.bh-tip:not([hidden]) .bh-tip__lock');
    const tipText = await page.locator('.bh-tip .bh-tip__lock').innerText();
    check(/^Needs research: .+\. R opens the research tree\.$/.test(tipText), `tooltip said "${tipText}"`);
    await page.mouse.move(5, 400);

    // ---- unlocking: grant the node and the card opens up on the next frame
    await T(() => window.__brinkhold.B.grantTech(window.__brinkhold.M.sides[0], 'geoplants'));
    await T(() => window.__brinkhold.setPaused(false));
    await sleep(300);
    await T(() => window.__brinkhold.setPaused(true));
    check(!(await pal('geoplant').evaluate((el) => el.classList.contains('is-locked'))), 'Geothermal Plant should unlock once its node is done');
    check((await pal('geoplant').getAttribute('data-tech')) === 'geoplants', 'the node name stays on the card');

    // ---- a hold with a working lab: the tree shows the rate and a time
    await T(() => {
      const W = window.__brinkhold;
      const B = W.B;
      const M = W.M;
      const F = M.sides[0];
      const idx = (c, r) => r * B.GW + c;
      const core = F.byId.get(F.coreId);
      core.inv = { water: 200, food: 200, ore: 0, alloy: 200, shells: 0, missiles: 0, crystal: 40 };
      while (F.crew.length < 8) B.addCrew(F, core.c, core.r + 1);
      const g = F.gal0;
      for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
      for (const c of [3, 8]) for (let r = g; r <= g + 1; r++) { F.fix[idx(c, r)] = B.BEAM; F.fixHp[idx(c, r)] = B.FIX.beam.hp; }
      F.ver++; F.structDirty = true; F.walkDirty = true;
      for (let i = 0; i < 40; i++) B.step(M, 0.05);
      B.addRoom(F, 'lab', 4, g + 2 - B.ROOMS.lab.h);
      B.setProject(F, 'howitzers');
      for (let i = 0; i < 20 * 40; i++) B.step(M, 0.05); // a hand walks over and the lab works for a while
      M.events.length = 0;
    });
    const state = await T(() => {
      const F = window.__brinkhold.M.sides[0];
      return { project: F.project, prog: Math.round(F.tprog.howitzers || 0), labStatus: F.rooms.filter((r) => r.type === 'lab').map((r) => r.status) };
    });
    check(state.project === 'howitzers' && state.prog > 5, `the lab should have put points into Heavy Ordnance: ${JSON.stringify(state)}`);

    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    const howitzers = page.locator(`${overlay} .bh-node[data-id="howitzers"]`);
    check(await howitzers.evaluate((el) => el.classList.contains('is-active')), 'the node the labs work on should be marked');
    const st = await howitzers.locator('.bh-node__state').innerText();
    check(/^Researching · \d+ of 120 · about \d+ min at [\d.]+\/s$/.test(st), `working node said "${st}"`);
    check((await page.locator(`${overlay} .bh-node.is-done`).count()) === 1, 'Geothermal Plants was granted, and only that one');
    check((await page.locator(`${overlay} .bh-tree__now`).innerText()).startsWith('The labs are working on Heavy Ordnance.'), 'the summary line should name the project');
    check((await page.locator(`${overlay} .kit-title`).innerText()) === `1 of ${await T(() => Object.keys(window.__brinkhold.B.TECH).length)} researched`, 'the title counts the researched nodes');
    // Far nodes (two steps from anything open) are small: no blurb. Ones a step away keep theirs. Both still say what they unlock.
    const far = (id) => page.locator(`${overlay} .bh-node[data-id="${id}"]`);
    check(await far('ionics').evaluate((el) => el.classList.contains('is-far')) && !(await far('ionics').locator('.bh-node__text').isVisible()), 'Ionics is two steps from anything open, so it should be shown small');
    check(!(await far('siege').evaluate((el) => el.classList.contains('is-far'))) && (await far('siege').locator('.bh-node__text').isVisible()), 'Siege Mortars is one step away, so it keeps its blurb');
    check(/^Unlocks Ion Lance$/.test(await far('ionics').locator('.bh-node__unlocks').innerText()), 'a far node should still say what it unlocks');
    await howitzers.scrollIntoViewIfNeeded();
    await sleep(400); // the overlay fades in
    await shot('tech-working');

    // ---- switch: the old node keeps what it had and says so; the new one starts
    await page.locator(`${overlay} .bh-node[data-id="fogcomb"]`).click();
    check((await T(() => window.__brinkhold.M.sides[0].project)) === 'fogcomb', 'clicking an open node should switch the labs');
    const kept = await page.locator(`${overlay} .bh-node[data-id="howitzers"] .bh-node__state`).innerText();
    check(/^Click to resume · \d+ of 120 banked$/.test(kept), `a node left part-way should say it is banked, said "${kept}"`);
    check(await page.locator(`${overlay} .bh-node[data-id="fogcomb"]`).evaluate((el) => el.classList.contains('is-active')), 'the new node should be marked');
    check(!(await howitzers.evaluate((el) => el.classList.contains('is-active'))), 'the old node should no longer be marked');
    // A locked node says why, in the panel (not over the buttons), and changes nothing.
    await page.locator(`${overlay} .bh-node[data-id="ionics"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Ionics needs Missile Guidance and Deep Reactors first\.$/.test(warn), `locked click said "${warn}"`);
    check((await T(() => window.__brinkhold.M.sides[0].project)) === 'fogcomb', 'a locked node must not change the project');
    check((await page.locator('.kit-toast').count()) === 0, 'a refusal should not pop a toast over the buttons');
    await sleep(300);
    await shot('tech-switched');
    await page.keyboard.press('Escape');
    await sleep(150);
    check((await page.locator(overlay).count()) === 0, 'Esc should close the tree');

    // ---- the side panel's advice follows the project
    const advice = await T(() => [...document.querySelectorAll('.bh-advice li')].map((li) => li.textContent).join(' | '));
    check(/Researching Fog Combs: \d+%/.test(advice), `advice should name the project: ${advice}`);

    // ---- a finished node is announced, with what it unlocked and where the labs went next
    await T(() => {
      const W = window.__brinkhold;
      W.M.events.push({ t: 'tech', side: 0, id: 'fogcomb' }, { t: 'techPick', side: 0, id: 'hydroponics' });
      W.setPaused(false);
    });
    await sleep(120);
    const toast = await page.locator('.kit-toast').first().innerText();
    await T(() => window.__brinkhold.setPaused(true));
    check(/Research done: Fog Combs\. Fog Column unlocked\. Labs move on to Hydroponics\./.test(toast), `toast said "${toast}"`);
    // The AI's finished nodes are not announced to the player.
    await T(() => {
      const W = window.__brinkhold;
      W.M.events.push({ t: 'tech', side: 1, id: 'bracing' });
      W.setPaused(false);
    });
    await sleep(2800);
    check(!/Rock Bolting/.test(await page.locator('.kit-toast').allInnerTexts().then((a) => a.join(' '))), 'the other side finishing research should not be announced');
  },
  { query: '?debug' },
);
