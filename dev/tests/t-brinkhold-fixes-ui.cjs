// Brinkhold fixes from play, in the browser:
//  - a click on a built ladder or beam selects it (it used to select nothing), and the panel pulls it out for half its
//    alloy; a ladder offers its whole run, a beam holding a ceiling asks twice and says how much ceiling it holds,
//    and the selection lasts (the panel's tick used to drop anything that was not a room or a blueprint);
//  - a room blueprint shows its place in the queue, says when the ones in front take the alloy, and "Build next"
//    moves it to the front.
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
    W.start({ seed: 7, diff: 'normal' });
    W.setPaused(true);
  });
}
/** Put cell (c, r) of our hold in the middle of the view and press on it. */
async function clickCell(page, T, c, r, tap) {
  await T(
    ([c, r]) => {
      const W = window.__brinkhold;
      W.look(W.B.cellX(W.M.sides[0], c) + W.B.C / 2, r * W.B.C + W.B.C / 2, 1.4);
    },
    [c, r],
  );
  await sleep(120);
  const p = await T(([c, r]) => window.__brinkhold.cellScreen(0, c, r), [c, r]);
  if (tap) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await sleep(150);
}
const title = (page) => page.locator('.bh-ctx .bh-ctx__title').innerText();
const ctxText = (page) => page.locator('.bh-ctx').innerText();
const alloy = (T) => T(() => {
  const F = window.__brinkhold.M.sides[0];
  return Math.round(F.byId.get(F.coreId).inv.alloy || 0);
});

(async () => {
await run(
  'brinkhold-fixes-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, false);
    // The starting hold's structure: a run of ladders, and beams.
    const info = await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      const lad = [];
      const beams = [];
      for (let i = 0; i < B.N; i++) {
        if (F.roomAt[i]) continue;
        const t = B.fixType(F, i);
        if (t === 'ladder') lad.push([B.colOf(i), B.rowOf(i)]);
        if (t === 'beam') beams.push([B.colOf(i), B.rowOf(i), B.fixHolds(F, i)]);
      }
      // Nobody on the ladder while we look: move the crew to the core's floor.
      const core = F.byId.get(F.coreId);
      return { lad, beams, core: [core.c, core.r + core.h - 1] };
    });
    check(info.lad.length >= 2, `the starting hold should have a ladder run (${info.lad.length})`);
    check(info.beams.length >= 1, 'the starting hold should have a beam standing free of rooms');

    // ---- a ladder: select it, the selection lasts, pull out the whole run
    const [lc, lr] = info.lad[0];
    await clickCell(page, T, lc, lr);
    check((await title(page)) === 'Ladder', `a click on a ladder should select it (panel says ${await title(page)})`);
    const run = await T(([c, r]) => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      let n = 0;
      let i = r * B.GW + c;
      while (i - B.GW >= 0 && F.fix[i - B.GW] === B.LADDER) i -= B.GW;
      for (; i < B.N && F.fix[i] === B.LADDER; i += B.GW) n++;
      return n;
    }, [lc, lr]);
    const half = await T(() => Math.floor(window.__brinkhold.B.FIX.ladder.cost.alloy / 2));
    check((await page.locator('.bh-ctx button', { hasText: `Remove (+${half} alloy)` }).count()) === 1, 'the ladder panel should offer to pull it out for half its alloy');
    if (run > 1) check((await page.locator('.bh-ctx button', { hasText: `Remove all ${run}` }).count()) === 1, `the ladder panel should offer the whole run of ${run}`);
    // The panel's quarter-second tick used to drop any selection that was not a room or a blueprint.
    await T(() => window.__brinkhold.setPaused(false));
    await sleep(900);
    await T(() => window.__brinkhold.setPaused(true));
    check((await title(page)) === 'Ladder' && (await T(() => window.__brinkhold.selected && window.__brinkhold.selected.fix != null)), 'the ladder should stay selected while the game runs');
    await shot('ladder');
    // Someone on the ladder: it stays, and the panel says why.
    const someone = await T(([c, r]) => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      const cr = F.crew[0];
      const was = cr.at;
      cr.at = r * B.GW + c;
      return was;
    }, [lc, lr]);
    await page.locator('.bh-ctx button', { hasText: `Remove (+${half} alloy)` }).click();
    await sleep(150);
    check(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === window.__brinkhold.B.LADDER, [lc, lr]), 'a ladder with someone on it must stay');
    check((await page.locator('.kit-toast').allInnerTexts()).some((t) => /Someone is on that ladder/.test(t)), 'and the game should say why');
    await T((was) => (window.__brinkhold.M.sides[0].crew[0].at = was), someone);
    await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      for (const cr of F.crew) if (B.fixType(F, cr.at) === 'ladder') cr.at = F.crew.find((o) => B.fixType(F, o.at) !== 'ladder').at;
    });
    const before = await alloy(T);
    const all = page.locator('.bh-ctx button', { hasText: run > 1 ? `Remove all ${run}` : `Remove (+${half} alloy)` });
    await all.click();
    await sleep(150);
    const left = await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      let n = 0;
      for (let i = 0; i < B.N; i++) if (F.fix[i] === B.LADDER) n++;
      return n;
    });
    check(left === info.lad.length - run, `the run of ${run} should be gone (${left} ladders left of ${info.lad.length})`);
    check((await alloy(T)) - before === run * half, `pulling out ${run} ladders should give back ${run * half} alloy, not ${(await alloy(T)) - before}`);
    check(!(await T(() => window.__brinkhold.selected)), 'with the ladder gone, nothing is selected');

    // ---- beams: one holding a ceiling asks twice, one holding nothing goes at once
    const holding = info.beams.find((b) => b[2] > 0);
    // A beam holding nothing: put one up on open floor if the hold has none.
    const loose = info.beams.find((b) => b[2] === 0) || (await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      for (let i = B.N - B.GW - 1; i >= 0; i--) {
        if (F.kind[i] !== B.OPEN || F.roomAt[i] || F.fix[i] || F.kind[i + B.GW] === B.OPEN) continue;
        B.setFix(F, i, B.BEAM);
        if (B.fixHolds(F, i) === 0) return [B.colOf(i), B.rowOf(i), 0];
        B.setFix(F, i, 0);
      }
      return null;
    }));
    if (holding) {
      await clickCell(page, T, holding[0], holding[1]);
      check((await title(page)) === 'Support Beam', 'a click on a beam should select it');
      const text = await ctxText(page);
      check(text.includes(`${holding[2]} cell${holding[2] > 1 ? 's' : ''} of ceiling`), `the beam panel should say how much ceiling it holds (${holding[2]}): ${text}`);
      // The button by position, not by its label: the label changes on the first click (and back after 3 s).
      const rm = page.locator('.bh-ctx .bh-actions button').first();
      check(/^Remove \(\+\d+ alloy\)$/.test(await rm.innerText()), `the beam panel should offer to pull it out (${await rm.innerText()})`);
      await rm.click();
      await sleep(100);
      const asked = await rm.innerText();
      check(/^Confirm: \d+ cells? of ceiling will crack$/.test(asked), `the first click on a holding beam should ask again (${asked})`);
      check(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === window.__brinkhold.B.BEAM, holding), 'and leave the beam in');
      await shot('beam-confirm');
      await rm.click();
      await sleep(100);
      check(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === 0, holding), 'the second click should pull the beam out');
    }
    check(holding && loose, `there should be a beam holding ceiling and one holding nothing (${JSON.stringify(info.beams)})`);
    await clickCell(page, T, loose[0], loose[1]);
    check((await ctxText(page)).includes('Nothing: safe to remove'), `a beam holding nothing should say so: ${await ctxText(page)}`);
    await page.locator('.bh-ctx .bh-actions button').first().click();
    await sleep(100);
    check(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === 0, loose), 'a beam holding nothing should come out at the first click');
    // A selected piece lost another way (shot off, caved in) drops the selection and its panel.
    const gone = await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      for (let i = B.N - B.GW - 1; i >= 0; i--) {
        if (F.kind[i] !== B.OPEN || F.roomAt[i] || F.fix[i] || F.kind[i + B.GW] === B.OPEN) continue;
        B.setFix(F, i, B.BEAM);
        return [B.colOf(i), B.rowOf(i)];
      }
      return null;
    });
    check(gone, 'there should be open floor for another beam');
    await clickCell(page, T, gone[0], gone[1]);
    check((await title(page)) === 'Support Beam', 'the new beam should select');
    await T(([c, r]) => {
      const { B, M } = window.__brinkhold;
      M.sides[0].fix[B.idx(c, r)] = 0; // as if shot away: not through the panel
    }, gone);
    await sleep(500);
    check(!(await T(() => window.__brinkhold.selected)) && (await title(page)) !== 'Support Beam', 'a piece lost another way should drop out of the selection');

    // ---- the blueprint queue: a Research Lab laid first takes the alloy; the depot behind it says so
    const laid = await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      const taken = new Set();
      const spot = (type) => {
        for (let r = B.SKY; r < B.GH; r++) {
          for (let c = 0; c < B.GW; c++) {
            const chk = B.checkPlan(F, type, c, r);
            if (!chk.ok || chk.cells.length) continue;
            const cells = B.footprint(type, c, r);
            if (cells.some((i) => taken.has(i))) continue;
            cells.forEach((i) => taken.add(i));
            return { c, r };
          }
        }
        return null;
      };
      for (const room of F.rooms) if (room.inv) room.inv.alloy = 0;
      F.byId.get(F.coreId).inv.alloy = 50;
      const a = spot('lab');
      const b = spot('depot');
      B.placePlan(M, F, 'lab', a.c, a.r);
      B.placePlan(M, F, 'depot', b.c, b.r);
      window.__brinkhold.fast(0.5);
      return { depot: b, status: F.plans.find((p) => p.type === 'depot').status };
    });
    check(laid.status === 'queued', `the depot laid second should be queued behind the lab (${laid.status})`);
    await clickCell(page, T, laid.depot.c, laid.depot.r);
    check((await title(page)) === 'Depot', `a click on the depot blueprint should select it (${await title(page)})`);
    let text = await ctxText(page);
    check(/Queued: 1 blueprint ahead takes the alloy first/.test(text), `the status should say the lab takes the alloy first: ${text}`);
    check(/2nd of 2 room blueprints/.test(text), `the panel should give its place in the queue: ${text}`);
    await shot('queued');
    await page.locator('.bh-ctx button', { hasText: 'Build next' }).click();
    await T(() => window.__brinkhold.fast(0.5));
    await sleep(350);
    text = await ctxText(page);
    check(/1st of 2 room blueprints/.test(text), `Build next should put it first: ${text}`);
    check(await T(() => window.__brinkhold.M.sides[0].plans.find((p) => p.type === 'depot').status !== 'queued'), 'at the front, the depot is not queued');
    await page.locator('.bh-ctx button', { hasText: 'Move to back' }).click();
    await sleep(350);
    check(/2nd of 2 room blueprints/.test(await ctxText(page)), 'Move to back should put it behind the lab again');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone: tap a beam, read the panel
await run(
  'brinkhold-fixes-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true);
    const beam = await T(() => {
      const { B, M } = window.__brinkhold;
      const F = M.sides[0];
      for (let i = 0; i < B.N; i++) if (!F.roomAt[i] && B.fixType(F, i) === 'beam') return [B.colOf(i), B.rowOf(i)];
      return null;
    });
    check(beam, 'the starting hold should have a free beam');
    await clickCell(page, T, beam[0], beam[1], true);
    check((await title(page)) === 'Support Beam', `a tap on a beam should select it on a phone (${await title(page)})`);
    // On a phone the panel sits under the build palette in the scrolling sheet, as it does for a room.
    const rm = page.locator('.bh-ctx .bh-actions button').first();
    await rm.scrollIntoViewIfNeeded();
    const box = await rm.boundingBox();
    const vp = page.viewportSize();
    check(box && box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width, `the Remove button should scroll into view (${JSON.stringify(box)})`);
    check(!(await T(() => document.documentElement.scrollWidth > innerWidth + 1)), 'the page should not scroll sideways');
    await shot('beam');
    // Tap it until the beam is out (a beam holding a ceiling asks twice).
    for (let k = 0; k < 2; k++) {
      if (!(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === window.__brinkhold.B.BEAM, beam))) break;
      await rm.tap();
      await sleep(150);
    }
    check(await T(([c, r]) => window.__brinkhold.M.sides[0].fix[r * window.__brinkhold.B.GW + c] === 0, beam), 'tapping Remove on a phone should pull the beam out');
  },
  { query: '?debug', device: 'iPhone 13' },
);
})();
