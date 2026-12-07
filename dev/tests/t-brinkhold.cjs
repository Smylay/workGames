// Brinkhold: start a siege, blueprint a room by clicking, drag a ladder run and a dig, watch the crew
// build it, hand the hold to the autopilot through the ceasefire into the war, save and come back, then win.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

run(
  'brinkhold',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    const cell = (side, c, r) => T(([s, c2, r2]) => window.__brinkhold.cellScreen(s, c2, r2), [side, c, r]);

    // ---- new siege dialog and the first-run help
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForSelector(`${overlay} .bh-newgame`);
    await shot('new');
    await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
    await page.locator(`${overlay} button`, { hasText: /^Start$/ }).click();
    await page.waitForSelector(`${overlay} .bh-help`);
    await shot('help');
    await page.locator(`${overlay} button`, { hasText: 'Dig in' }).click();
    await T(() => window.__brinkhold.setPaused(true));
    const info = await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const core = F.byId.get(F.coreId);
      return { seed: W.M.seed, diff: W.M.diff, core: [core.c, core.r], face: Array.from(F.face), sky: W.B.SKY };
    });
    check(info.seed === 7 && info.diff === 'normal', `match started with ${info.seed}/${info.diff}`);

    // ---- build by clicking: a foundry blueprint at the end of the starting hall
    await page.locator('.bh-cat', { hasText: 'Industry' }).click();
    await page.locator('.bh-pal[data-type="foundry"]').click();
    const spot = await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      for (let r = W.B.SKY; r < W.B.SKY + 6; r++) {
        for (let c = 0; c < W.B.GW - 1; c++) {
          const chk = W.B.checkPlan(F, 'foundry', c, r);
          if (chk.ok && chk.cells.length <= 1) return { c, r };
        }
      }
      return null;
    });
    check(spot, 'no free spot for a foundry in the starting hall');
    let p = await cell(0, spot.c, spot.r);
    await page.mouse.move(p.x, p.y);
    await sleep(150);
    const ghost = await T(() => window.__brinkhold.ghost);
    check(ghost && ghost.ok, `foundry ghost should fit: ${JSON.stringify(ghost)}`);
    await shot('ghost-foundry');
    await page.mouse.click(p.x, p.y);
    await sleep(100);

    // ---- drag a ladder run down from the shaft: rock in the way becomes digging
    await page.locator('.bh-cat', { hasText: 'Structure' }).click();
    await page.locator('.bh-pal[data-type="ladder"]').click();
    const shaft = await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      let r = F.gal0;
      while (F.fix[W.B.idx(F.shaft, r)] === W.B.LADDER) r++;
      return { c: F.shaft, r };
    });
    const a0 = await cell(0, shaft.c, shaft.r);
    const b0 = await cell(0, shaft.c, shaft.r + 3);
    await page.mouse.move(a0.x, a0.y);
    await page.mouse.down();
    await page.mouse.move(b0.x, b0.y, { steps: 8 });
    await page.mouse.up();
    await sleep(100);
    await shot('ladders');
    await page.keyboard.press('Escape');

    // ---- drag to dig
    await page.keyboard.press('KeyX');
    check((await T(() => window.__brinkhold.mode)) === 'dig', 'X should switch to dig');
    const a = await cell(0, 2, 9);
    const b = await cell(0, 2, 12);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await sleep(100);
    await shot('dig');
    await page.keyboard.press('Escape');
    const planned = await T(() => {
      const F = window.__brinkhold.M.sides[0];
      return { plans: F.plans.map((x) => x.type), marks: F.mark.filter(Boolean).length, shown: F.marks.length, paused: window.__brinkhold.paused };
    });
    check(planned.plans.includes('foundry'), `the foundry blueprint was not placed: ${JSON.stringify(planned)}`);
    check(planned.plans.filter((t) => t === 'ladder').length >= 2, `the ladder drag laid too few: ${JSON.stringify(planned)}`);
    check(planned.marks >= 3, `drag-dig marked only ${planned.marks} cells`);
    check(planned.paused && planned.shown === planned.marks, `marks laid while paused should show at once: ${JSON.stringify(planned)}`);

    // ---- speed buttons and the menu
    await T(() => window.__brinkhold.setPaused(false));
    await page.locator('.bh-speed__btn', { hasText: '2×' }).click();
    check((await T(() => window.__brinkhold.speed)) === 2, 'the 2× button should set speed 2');
    await page.locator('.bh-speed__btn', { hasText: '1×' }).click();
    await page.locator('.bh-top button[aria-label="Menu"]').click();
    await page.waitForSelector(`${overlay} button:has-text("Resume")`);
    await page.locator(`${overlay} button`, { hasText: 'Resume' }).click();

    // ---- the crew carry it out: the foundry gets dug, supplied and built
    const early = await T(() => {
      const W = window.__brinkhold;
      W.fast(150);
      const F = W.M.sides[0];
      return { rooms: F.rooms.map((r) => r.type), dug: F.stats.dug, carried: F.stats.carried, moved: F.crew.some((c) => Math.abs(c.x - (F.byId.get(F.coreId).c + 1)) > 2) };
    });
    check(early.rooms.includes('foundry'), `the crew never built the foundry: ${JSON.stringify(early)}`);
    check(early.dug > 0 && early.carried > 0 && early.moved, `the crew should dig, carry and walk about: ${JSON.stringify(early)}`);
    await T(() => window.__brinkhold.frame('home'));
    await sleep(300);
    await shot('crew-at-work');

    // ---- room panel: crew, stock and the beams standing behind it
    const fnd = await T(() => {
      const r = window.__brinkhold.M.sides[0].rooms.find((x) => x.type === 'foundry');
      return r && { c: r.c, r: r.r };
    });
    check(fnd, 'the foundry should be standing by now');
    const fp = await cell(0, fnd.c, fnd.r);
    await page.mouse.click(fp.x + 8, fp.y + 8);
    await sleep(250);
    const panel = await page.locator('.bh-row').allInnerTexts();
    check(panel.some((t) => /^Crew/.test(t) && /of 1 at work/.test(t)), `the room panel should list its crew: ${JSON.stringify(panel)}`);
    check(panel.some((t) => /^(Holding|Stored)/.test(t)), `the room panel should list what it holds: ${JSON.stringify(panel)}`);
    await shot('room-panel');
    await page.keyboard.press('Escape');

    // ---- structure view (G) and the research screen (R)
    await page.keyboard.press('KeyG');
    check((await page.locator('.bh-top button[aria-label="Structure view"]').getAttribute('aria-pressed')) === 'true', 'G should turn the structure view on');
    await sleep(200);
    await shot('structure-view');
    await page.keyboard.press('KeyG');
    check((await page.locator('.bh-top button[aria-label="Structure view"]').getAttribute('aria-pressed')) === 'false', 'G again should turn it off');
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tier`);
    check((await page.locator(`${overlay} .bh-tier`).count()) === 3, 'the research screen should list three tiers');
    check((await page.locator(`${overlay} .bh-tier.is-next`).count()) === 1, 'exactly one tier should be the next goal');
    await shot('research');
    await page.locator(`${overlay} button`, { hasText: 'Back to the siege' }).click();

    // ---- floaters pile up at high speed: they merge instead of overprinting
    const merged = await T(() => {
      const W = window.__brinkhold;
      W.floaters.length = 0;
      for (const n of ['Foundry', 'Depot', 'Bunkhouse']) W.floater(300, 300, `${n} ready`);
      for (let k = 0; k < 3; k++) W.floater(900, 300, '+4 ore');
      const t = W.floaters.map((f) => f.text);
      W.floaters.length = 0;
      return t;
    });
    check(merged.length === 2 && merged.includes('3 rooms ready') && merged.includes('+12 ore'), `floaters should merge: ${JSON.stringify(merged)}`);

    // ---- slow PC: the picture drops resolution, and the hook puts it back
    const q = await T(() => {
      const W = window.__brinkhold;
      const w0 = document.querySelector('canvas').width;
      W.setQuality(3);
      const w1 = document.querySelector('canvas').width;
      W.setQuality(0);
      return { w0, w1, w2: document.querySelector('canvas').width, level: W.quality };
    });
    check(q.w1 < q.w0 * 0.6 && q.w2 === q.w0 && q.level === 0, `the render scale should drop and restore: ${JSON.stringify(q)}`);

    // ---- wreckage: a rare crystal pod rides up beside our cliff; hovering names it, clicking with no grapple says what to build
    const pod = await T(() => {
      const W = window.__brinkhold;
      const p = { id: 9001, side: 0, kind: 'crystal', rare: true, x: (W.B.GW - 2) * W.B.C + 620, y: 560, vy: -20, drift: 0, phase: 0, loot: { crystal: 6, alloy: 12 }, snag: 0, by: -1, age: 0 };
      W.M.wreck.push(p);
      W.look(p.x - 240, p.y, 1);
      return { x: p.x, y: p.y };
    });
    await sleep(300);
    const podAt = await T((q) => window.__brinkhold.screenOf(q.x, q.y), pod);
    await page.mouse.move(podAt.x, podAt.y);
    await sleep(200);
    await shot('wreck-pod');
    await page.mouse.click(podAt.x, podAt.y);
    await sleep(200);
    check((await page.locator('.kit-toast', { hasText: 'Grapple Arm' }).count()) > 0, 'clicking wreckage with no grapple should say to build one');
    await T(() => {
      const W = window.__brinkhold;
      const k = W.M.wreck.findIndex((q) => q.id === 9001);
      if (k >= 0) W.M.wreck.splice(k, 1);
      W.frame('home');
    });

    // ---- hand our hold to the autopilot and play into the war
    const war = await T(() => {
      const W = window.__brinkhold;
      W.B.autopilot(W.M, 0);
      for (let k = 0; k < 22 && !W.M.over; k++) W.fast(60);
      const F = W.M.sides[0];
      const A = W.M.sides[1];
      const guns = (S) => S.rooms.filter((r) => W.B.ROOMS[r.type].cat === 'weapons').length;
      return { t: W.M.time, cease: W.M.ceasefire, over: W.M.over, crew: F.crew.length, foe: A.crew.length, guns: [guns(F), guns(A)], s0: { ...F.stats }, s1: { ...A.stats } };
    });
    check(war.cease === 0, `the ceasefire should be over: ${JSON.stringify(war)}`);
    check(!war.over, `the match ended too early for the rest of the test: ${JSON.stringify(war)}`);
    check(war.crew > 8 && war.foe > 8, `both holds should have grown their crew: ${JSON.stringify(war)}`);
    check(war.s0.shots + war.s1.shots > 0, `someone should have fired by now: ${JSON.stringify(war)}`);
    await T(() => window.__brinkhold.frame('home'));
    await sleep(300);
    await shot('war-home');
    await T(() => window.__brinkhold.frame('enemy'));
    await sleep(300);
    await shot('war-enemy');
    await T(() => window.__brinkhold.frame('home'));

    // ---- save, leave, come back
    const before = await T(() => {
      const W = window.__brinkhold;
      W.save();
      return { t: W.M.time, rooms: W.M.sides[0].rooms.length, foe: W.M.sides[1].rooms.length };
    });
    await T(() => (location.hash = '/'));
    await page.waitForFunction(() => !window.__brinkhold);
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForFunction(() => window.__brinkhold && window.__brinkhold.M);
    const after = await T(() => {
      const W = window.__brinkhold;
      return { t: W.M.time, rooms: W.M.sides[0].rooms.length, foe: W.M.sides[1].rooms.length };
    });
    check(Math.abs(after.t - before.t) < 1 && after.rooms === before.rooms && after.foe === before.foe, `the siege did not come back as saved: ${JSON.stringify({ before, after })}`);
    check((await page.locator(`${overlay}`).count()) === 0, 'a saved siege should resume straight into play');
    await sleep(300);
    await shot('resumed');

    // ---- finish it: their core nearly gone, every gun on it
    const end = await T(() => {
      const W = window.__brinkhold;
      const A = W.M.sides[1];
      const F = W.M.sides[0];
      for (const r of F.rooms) if (W.B.ROOMS[r.type].cat === 'weapons') r.target = { room: A.coreId };
      // Hold their core at 30 HP (their crew would mend it) until a gun finishes it.
      for (let s = 0; s < 1200 && !W.M.over; s++) {
        const core = A.byId.get(A.coreId);
        if (core) core.hp = Math.min(core.hp, 30);
        // Their armour plates would soak it all: wear them thin too, and keep our guns loaded.
        for (const r of A.rooms) if (r.type === 'plate') r.hp = Math.min(r.hp, 1);
        for (let i = 0; i < A.reinf.length; i++) if (A.reinf[i] > 1) A.reinf[i] = 1;
        for (const r of F.rooms) if (r.type === 'autocannon') r.inv.shells = Math.max(r.inv.shells || 0, 12);
        W.fast(1);
      }
      const core = A.byId.get(A.coreId);
      return { over: W.M.over, winner: W.M.winner, exposed: core ? W.B.exposedRoom(A, core) : null, coreHp: core && core.hp, autoCell: F.autoCell, guns: F.rooms.filter((r) => W.B.ROOMS[r.type].cat === 'weapons').map((r) => `${r.type}:${r.status}`) };
    });
    check(end.over && end.winner === 0, `we should have won: ${JSON.stringify(end)}`);
    await page.waitForSelector(`${overlay} .bh-results`, { timeout: 6000 });
    await shot('victory');
    const best = await T(() => Object.keys(localStorage).filter((k) => k.includes('brinkhold') && k.endsWith('best-normal')));
    check(best.length === 1, 'a win should record a best time');
    await page.locator(`${overlay} button`, { hasText: 'New siege' }).click();
    await page.waitForSelector(`${overlay} .bh-newgame`);
  },
  { query: '?debug' },
);
