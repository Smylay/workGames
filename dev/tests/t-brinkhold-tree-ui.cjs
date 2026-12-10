// Brinkhold's research screen, Tree tab, in the browser: the same nodes as the list drawn as a branching tree, a line
// from each node a node needs, every line running left to right, no cards on top of each other, the tree scrolls
// sideways (wheel, drag, or a finger), a click points the labs as in the list, a locked node lights the chain it still
// needs, R and Esc close it from this tab, and the tab chosen is kept for next time. Desktop and phone.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}
const overlay = '.kit-overlay:not([hidden])';

async function setup(page, T, tap) {
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  const click = tap ? (l) => l.tap() : (l) => l.click();
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector(`${overlay} .bh-help`);
  await click(page.locator(`${overlay} button`, { hasText: 'Dig in' }));
  await T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal' });
    W.setPaused(true);
    const F = W.M.sides[0];
    for (const id of ['bracing', 'smelting', 'missilery']) F.tech[id] = true;
  });
}
/** The tree as drawn: each card's box and state, each line's ends and state. */
const drawn = (T) =>
  T(() => {
    const field = document.querySelector('.bh-graph__field').getBoundingClientRect();
    const cards = {};
    for (const el of document.querySelectorAll('.bh-gnode')) {
      const r = el.getBoundingClientRect();
      cards[el.dataset.id] = { x: r.left - field.left, y: r.top - field.top, w: r.width, h: r.height, cls: el.className };
    }
    const lines = [...document.querySelectorAll('.bh-graph__lines path')].map((p) => ({ from: p.dataset.from, to: p.dataset.to, cls: p.getAttribute('class') || '' }));
    return { cards, lines };
  });

(async () => {
  await run(
    'brinkhold-tree-ui',
    async (page, { shot }) => {
      const T = (fn, arg) => page.evaluate(fn, arg);
      await setup(page, T, false);
      const tech = await T(() => {
        const B = window.__brinkhold.B;
        return Object.fromEntries(Object.entries(B.TECH).map(([id, n]) => [id, { needs: n.needs, name: n.name }]));
      });
      const ids = Object.keys(tech);

      // ---- the list is the first tab, as before
      await page.keyboard.press('KeyR');
      await page.waitForSelector(`${overlay} .bh-tree`);
      const tab = (name) => page.locator(`${overlay} .bh-tab`, { hasText: name });
      check((await tab('By branch').getAttribute('aria-selected')) === 'true', 'the research screen should open on the list the first time');
      check(await page.locator(`${overlay} .bh-tree__list`).isVisible(), 'the list should show');
      check(!(await page.locator(`${overlay} .bh-tree__graph`).isVisible()), 'the tree should be hidden on the list tab');

      // ---- the Tree tab: every node once, a line per need, lines left to right, no overlaps
      await tab('Tree').click();
      await sleep(100);
      check((await tab('Tree').getAttribute('aria-selected')) === 'true', 'the Tree tab should be selected');
      check(!(await page.locator(`${overlay} .bh-tree__list`).isVisible()) && (await page.locator(`${overlay} .bh-graph`).isVisible()), 'the tree should replace the list');
      const d = await drawn(T);
      check(Object.keys(d.cards).length === ids.length && ids.every((id) => d.cards[id]), `the tree should have a card for each of the ${ids.length} nodes (has ${Object.keys(d.cards).length})`);
      const needs = ids.reduce((a, id) => a + tech[id].needs.length, 0);
      check(d.lines.length === needs, `the tree should have a line for each of the ${needs} needs (has ${d.lines.length})`);
      for (const id of ids) for (const m of tech[id].needs) check(d.lines.some((l) => l.from === m && l.to === id), `a line should run from ${m} to ${id}`);
      for (const l of d.lines) {
        const a = d.cards[l.from];
        const b = d.cards[l.to];
        check(a.x + a.w < b.x, `${tech[l.to].name} should stand right of ${tech[l.from].name}, which it needs`);
      }
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = d.cards[ids[i]];
          const b = d.cards[ids[j]];
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          check(apart, `${tech[ids[i]].name} and ${tech[ids[j]].name} should not overlap`);
        }
      }
      // Done nodes and the lines out of them say so.
      check(/is-done/.test(d.cards.smelting.cls) && /is-open/.test(d.cards.geoplants.cls) && /is-locked/.test(d.cards.ionics.cls), 'cards should show done, open and locked');
      check(d.lines.filter((l) => l.from === 'smelting').every((l) => /is-met/.test(l.cls)) && d.lines.filter((l) => l.from === 'geoplants').every((l) => !/is-met/.test(l.cls)), 'lines out of a done node should be marked met, and only those');

      // ---- it fits the screen top to bottom and scrolls sideways
      const fit = await T(() => {
        const s = document.querySelector('.bh-graph');
        const c = document.querySelector('.kit-content');
        return { wide: s.scrollWidth > s.clientWidth + 1, tall: c.scrollHeight > c.clientHeight + 1, pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      check(fit.wide, 'the tree should be wider than the screen and scroll sideways');
      check(!fit.tall, 'on a 1280x760 screen the tree tab should fit top to bottom');
      check(!fit.pageWide, 'the page itself should not scroll sideways');
      const left = () => T(() => document.querySelector('.bh-graph').scrollLeft);
      await T(() => (document.querySelector('.bh-graph').scrollLeft = 0));
      const box = await page.locator(`${overlay} .bh-graph`).boundingBox();
      await page.mouse.move(box.x + 30, box.y + box.height - 6); // a gap under the last row of cards
      await page.mouse.wheel(0, 300);
      await sleep(150);
      check((await left()) > 100, `the mouse wheel should scroll the tree sideways (scrollLeft ${await left()})`);
      // Drag on the background to pan.
      const before = await left();
      const empty = await T(() => {
        // a point on the field between two columns, clear of every card
        const s = document.querySelector('.bh-graph');
        const r = s.getBoundingClientRect();
        const cards = [...document.querySelectorAll('.bh-gnode')].map((el) => el.getBoundingClientRect());
        for (let x = r.left + 200; x < r.right - 20; x += 4) {
          const y = r.top + 40;
          if (!cards.some((c) => x >= c.left - 2 && x <= c.right + 2 && y >= c.top - 2 && y <= c.bottom + 2)) return { x, y };
        }
        return null;
      });
      check(empty, 'there should be a gap between two columns to drag on');
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down();
      await page.mouse.move(empty.x - 160, empty.y, { steps: 6 });
      await page.mouse.up();
      check((await left()) - before > 120, `dragging the tree left should scroll it right (${before} to ${await left()})`);

      // ---- pointing at a locked node lights what it still needs, and says so
      await page.locator(`${overlay} .bh-gnode[data-id="ionics"]`).hover();
      await sleep(100);
      const detail = await page.locator(`${overlay} .bh-graph__detail`).innerText();
      check(/^Ionics \(Guided\): 350 RP \+ crystal · unlocks Ion Lance · Needs Missile Guidance and Deep Reactors\./.test(detail), `the line over the tree should describe Ionics: ${detail}`);
      const lit = await drawn(T);
      const litCards = Object.keys(lit.cards).filter((id) => /is-path/.test(lit.cards[id].cls)).sort();
      // Ionics needs Missile Guidance (needs Missile Fabrication: done) and Deep Reactors (needs Geothermal Plants, which
      // needs Rock Bolting: done). The done ones stay dark.
      check(JSON.stringify(litCards) === JSON.stringify(['geoplants', 'guidance', 'reactors']), `the chain to Ionics should light Missile Guidance, Deep Reactors and Geothermal Plants: ${litCards}`);
      const litLines = lit.lines.filter((l) => /is-path/.test(l.cls)).map((l) => `${l.from}>${l.to}`).sort();
      check(JSON.stringify(litLines) === JSON.stringify(['geoplants>reactors', 'guidance>ionics', 'reactors>ionics']), `the lines on the chain should light: ${litLines}`);
      await shot('tree-chain');

      // ---- a click: an open node points the labs at it, a locked one says why and keeps its chain lit
      await page.locator(`${overlay} .bh-gnode[data-id="geoplants"]`).click();
      check((await T(() => window.__brinkhold.M.sides[0].project)) === 'geoplants', 'clicking an open node in the tree should point the labs at it');
      check(await page.locator(`${overlay} .bh-gnode[data-id="geoplants"]`).evaluate((el) => el.classList.contains('is-active')), 'the chosen node should be marked in the tree');
      check(await page.locator(`${overlay} .bh-node[data-id="geoplants"]`).evaluate((el) => el.classList.contains('is-active')), 'and in the list');
      await page.locator(`${overlay} .bh-gnode[data-id="ionics"]`).click({ force: true }); // aria-disabled: Playwright would wait
      check((await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText()) === 'Ionics needs Missile Guidance and Deep Reactors first.', 'a locked node should say what it needs');
      check((await T(() => window.__brinkhold.M.sides[0].project)) === 'geoplants', 'a locked node must not change the project');
      await page.mouse.move(5, 5); // off the tree: the clicked node's chain stays lit
      await sleep(100);
      check(await page.locator(`${overlay} .bh-gnode[data-id="reactors"]`).evaluate((el) => el.classList.contains('is-path')), 'the chain to a clicked locked node should stay lit');
      await shot('tree');

      // ---- R and Esc close it from this tab; the tab is kept
      await page.keyboard.press('KeyR');
      await sleep(150);
      check((await page.locator(`${overlay} .bh-tree`).count()) === 0, 'R should close the research screen from the Tree tab');
      await page.keyboard.press('KeyR');
      await page.waitForSelector(`${overlay} .bh-tree`);
      check((await tab('Tree').getAttribute('aria-selected')) === 'true' && (await page.locator(`${overlay} .bh-graph`).isVisible()), 'the research screen should open on the tab last chosen');
      await page.keyboard.press('Escape');
      await sleep(150);
      check((await page.locator(`${overlay} .bh-tree`).count()) === 0, 'Esc should close it too');
    },
    { query: '?debug', viewport: { width: 1280, height: 760 } },
  );

  await run(
    'brinkhold-tree-ui-phone',
    async (page, { shot }) => {
      const T = (fn, arg) => page.evaluate(fn, arg);
      await setup(page, T, true);
      await page.locator('.bh-top button[aria-label="Research"]').tap();
      await page.waitForSelector(`${overlay} .bh-tree`);
      await page.locator(`${overlay} .bh-tab`, { hasText: 'Tree' }).tap();
      await sleep(150);
      const fit = await T(() => {
        const s = document.querySelector('.bh-graph');
        return { wide: s.scrollWidth > s.clientWidth + 1, pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      check(fit.wide, 'on a phone the tree should scroll sideways');
      check(!fit.pageWide, 'the page itself should not scroll sideways');
      const node = page.locator(`${overlay} .bh-gnode[data-id="geoplants"]`);
      await node.scrollIntoViewIfNeeded();
      await node.tap();
      check((await T(() => window.__brinkhold.M.sides[0].project)) === 'geoplants', 'tapping an open node on a phone should point the labs at it');
      check(/^Geothermal Plants \(Power\)/.test(await page.locator(`${overlay} .bh-graph__detail`).innerText()), 'and the line over the tree should describe it');
      await sleep(300);
      await shot('tree');
    },
    { query: '?debug', device: 'iPhone 13' },
  );
})();
