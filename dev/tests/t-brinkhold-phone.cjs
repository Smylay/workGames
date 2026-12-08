// Brinkhold on a phone: the panel becomes a bottom sheet that folds, nothing scrolls sideways,
// and a tap on the palette then a tap on the hold lays a room's blueprint.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

run(
  'brinkhold-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForSelector(`${overlay} .bh-newgame`);
    await shot('new');
    await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
    await page.locator(`${overlay} button`, { hasText: /^Start$/ }).tap();
    await page.waitForSelector(`${overlay} .bh-help`);
    await shot('help');
    await page.locator(`${overlay} button`, { hasText: 'Dig in' }).tap();
    await T(() => window.__brinkhold.setPaused(true));
    await sleep(300);

    const layout = await T(() => {
      const panel = document.querySelector('.bh-panel').getBoundingClientRect();
      const top = document.querySelector('.bh-top').getBoundingClientRect();
      return {
        vw: innerWidth,
        vh: innerHeight,
        scroll: document.documentElement.scrollWidth,
        bodyScroll: document.body.scrollWidth,
        panel: { top: panel.top, bottom: panel.bottom, left: panel.left, right: panel.right },
        top: { left: top.left, right: top.right },
      };
    });
    check(layout.scroll <= layout.vw && layout.bodyScroll <= layout.vw, `sideways scroll: ${JSON.stringify(layout)}`);
    check(layout.panel.bottom >= layout.vh - 2 && layout.panel.top > layout.vh * 0.45, `the panel should be a bottom sheet: ${JSON.stringify(layout.panel)}`);
    check(layout.panel.left >= 0 && layout.panel.right <= layout.vw + 0.5, `the panel spills off screen: ${JSON.stringify(layout.panel)}`);
    check(layout.top.left >= 0 && layout.top.right <= layout.vw + 0.5, `the top bar spills off screen: ${JSON.stringify(layout.top)}`);
    await shot('home');

    // Tap a palette room, then tap beside the core.
    await page.locator('.bh-cat', { hasText: 'Industry' }).tap();
    await page.locator('.bh-pal[data-type="foundry"]').tap();
    const spot = await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const core = F.byId.get(F.coreId);
      for (let r = W.B.SKY; r < W.B.SKY + 6; r++) {
        for (let c = 0; c < W.B.GW - 1; c++) {
          const chk = W.B.checkPlan(F, 'foundry', c, r);
          if (!chk.ok || chk.cells.length > 1) continue;
          const p = W.cellScreen(0, c, r);
          const panel = document.querySelector('.bh-panel').getBoundingClientRect();
          if (p.y > 60 && p.y < panel.top - 10 && p.x > 10 && p.x < innerWidth - 10) return { c, r, ...p, core: [core.c, core.r] };
        }
      }
      return null;
    });
    check(spot, 'no on-screen spot that fits a foundry');
    await page.touchscreen.tap(spot.x, spot.y);
    await sleep(200);
    const rooms = await T(() => window.__brinkhold.M.sides[0].plans.map((r) => r.type));
    check(rooms.includes('foundry'), `tapping should lay a foundry blueprint: ${JSON.stringify({ rooms, spot })}`);
    await shot('placed');

    // Fold the sheet away and back.
    const fold = page.locator('.bh-panel__min');
    await fold.tap();
    await sleep(250);
    const folded = await T(() => ({ h: document.querySelector('.bh-panel').getBoundingClientRect().height, exp: document.querySelector('.bh-panel__min').getAttribute('aria-expanded') }));
    check(folded.exp === 'false' && folded.h < 140, `the panel should fold: ${JSON.stringify(folded)}`);
    await shot('folded');
    await fold.tap();
    await sleep(250);
    const open = await T(() => document.querySelector('.bh-panel__min').getAttribute('aria-expanded'));
    check(open === 'true', 'the panel should unfold');

    // The research tree on a phone: no sideways scroll, cards inside the screen, the content scrolls and the way back stays on show.
    await page.locator('.bh-top button[aria-label="Research"]').tap();
    await page.waitForSelector(`${overlay} .bh-tree`);
    await sleep(400);
    const tree = await T(() => {
      const nodes = [...document.querySelectorAll('.kit-overlay:not([hidden]) .bh-node')];
      const box = document.querySelector('.kit-overlay:not([hidden]) .kit-content');
      const btn = [...document.querySelectorAll('.kit-overlay:not([hidden]) button')].find((b) => /Back to the siege/.test(b.textContent)).getBoundingClientRect();
      const right = Math.max(...nodes.map((n) => n.getBoundingClientRect().right));
      return { count: nodes.length, right, vw: innerWidth, vh: innerHeight, scrolls: box.scrollHeight > box.clientHeight, btnBottom: btn.bottom, scroll: document.documentElement.scrollWidth };
    });
    check(tree.count >= 18 && tree.right <= tree.vw + 0.5 && tree.scroll <= tree.vw, `the tree spills sideways on a phone: ${JSON.stringify(tree)}`);
    check(tree.scrolls && tree.btnBottom <= tree.vh, `the tree should scroll inside the panel and keep the Back button on screen: ${JSON.stringify(tree)}`);
    await shot('research');
    await page.locator('.kit-overlay:not([hidden]) .bh-node[data-id="bracing"]').tap();
    check((await T(() => window.__brinkhold.M.sides[0].project)) === 'bracing', 'a tap on an open node should choose it');
    await page.locator(`${overlay} button`, { hasText: 'Back to the siege' }).tap();
    await sleep(200);

    // Play a little at 3x so the canvas, the minimap and the stocks all update without errors.
    await T(() => window.__brinkhold.setPaused(false));
    await page.locator('.bh-speed__btn', { hasText: '3×' }).tap();
    await sleep(1500);
    const scroll2 = await T(() => document.documentElement.scrollWidth <= innerWidth);
    check(scroll2, 'sideways scroll after playing');
    await shot('playing');
  },
  { query: '?debug', device: 'iPhone 13' },
);
