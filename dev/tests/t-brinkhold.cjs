// Brinkhold: start a siege, build by clicking, blueprint a gun on the face, drag-dig, fight through the
// ceasefire, pick a target by hand, aim every gun at one room, save and come back, then win.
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
    const roomScreen = (side, type) =>
      T(
        ([s, t]) => {
          const W = window.__brinkhold;
          const F = W.M.sides[s];
          const room = F.rooms.find((x) => x.type === t);
          if (!room) return null;
          const p = W.B.roomCentre(F, room);
          return W.screenOf(p.x, p.y);
        },
        [side, type],
      );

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

    // ---- build by clicking: a foundry in the cave beside the core
    await page.locator('.bh-cat', { hasText: 'Industry' }).click();
    await page.locator('.bh-pal[data-type="foundry"]').click();
    let p = await cell(0, info.core[0] + 1, 8);
    await page.mouse.move(p.x, p.y);
    await sleep(150);
    const ghost = await T(() => window.__brinkhold.ghost);
    check(ghost && ghost.ok, `foundry ghost should fit beside the core: ${JSON.stringify(ghost)}`);
    await shot('ghost-foundry');
    await page.mouse.click(p.x, p.y);
    await sleep(100);

    // ---- an autocannon on the rock face: a blueprint that digs itself in
    await page.locator('.bh-cat', { hasText: 'Weapons' }).click();
    await page.locator('.bh-pal[data-type="autocannon"]').click();
    p = await cell(0, info.face[0], 6);
    await page.mouse.move(p.x, p.y);
    await sleep(150);
    await shot('ghost-gun');
    await page.mouse.click(p.x, p.y);
    await sleep(100);
    await page.keyboard.press('Escape');

    // ---- drag to dig
    await page.keyboard.press('KeyX');
    check((await T(() => window.__brinkhold.mode)) === 'dig', 'X should switch to dig');
    const a = await cell(0, 2, 8);
    const b = await cell(0, 2, 12);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await sleep(100);
    await shot('dig');
    await page.keyboard.press('Escape');
    const built = await T(() => {
      const F = window.__brinkhold.M.sides[0];
      return { rooms: F.rooms.map((r) => r.type), plans: F.plans.map((x) => x.type), marks: F.mark.filter(Boolean).length };
    });
    check(built.rooms.includes('foundry'), `the foundry was not placed: ${JSON.stringify(built)}`);
    check(built.plans.includes('autocannon'), `the autocannon blueprint was not placed: ${JSON.stringify(built)}`);
    check(built.marks >= 5, `drag-dig marked only ${built.marks} cells`);

    // ---- speed buttons and the menu
    await T(() => window.__brinkhold.setPaused(false));
    await page.locator('.bh-speed__btn', { hasText: '2×' }).click();
    check((await T(() => window.__brinkhold.speed)) === 2, 'the 2× button should set speed 2');
    await page.locator('.bh-speed__btn', { hasText: '1×' }).click();
    await page.locator('.bh-top button[aria-label="Menu"]').click();
    await page.waitForSelector(`${overlay} button:has-text("Resume")`);
    await page.locator(`${overlay} button`, { hasText: 'Resume' }).click();

    // ---- grow a working hold through the sim (blueprints dig themselves in), then fight
    const grown = await T(() => {
      const W = window.__brinkhold;
      const B = W.B;
      const M = W.M;
      const F = M.sides[0];
      // The cheapest valid spot for a room: fewest cells to dig, guns kept high on the face.
      const put = (type) => {
        const s = B.ROOMS[type];
        let best = null;
        for (let r = 0; r + s.h <= B.GH; r++) {
          for (let c = 0; c + s.w <= B.GW; c++) {
            const k = B.checkPlan(F, type, c, r);
            if (!k.ok) continue;
            const score = k.cells.length * 2 + (s.cat === 'weapons' ? Math.abs(r - 8) * 0.5 : r * 0.2);
            if (!best || score < best.score) best = { c, r, score };
          }
        }
        if (!best) return `${type}: no spot`;
        B.placePlan(M, F, type, best.c, best.r);
        return null;
      };
      const fails = [];
      const want = (...types) => types.forEach((t) => fails.push(put(t)));
      want('geo', 'mine', 'condenser');
      W.fast(60);
      F.stock.alloy = 400;
      want('shellworks', 'farm', 'geo');
      W.fast(90);
      F.stock.alloy = 500;
      F.stock.crystal = 20;
      want('howitzer', 'quarters', 'flak');
      W.fast(120);
      F.stock.alloy = 400;
      F.stock.shells = 150;
      want('repair', 'plate');
      W.fast(60);
      return { fails: fails.filter(Boolean), rooms: F.rooms.map((r) => r.type), plans: F.plans.map((x) => `${x.type}:${x.status}`) };
    });
    check(!grown.fails.length, `no room for: ${grown.fails.join(', ')}`);
    for (const t of ['autocannon', 'howitzer', 'flak', 'shellworks', 'geo']) check(grown.rooms.includes(t), `${t} never got built: ${JSON.stringify(grown)}`);
    await T(() => window.__brinkhold.frame('home'));
    await sleep(400);
    await shot('home-built');

    const fight = await T(() => {
      const W = window.__brinkhold;
      W.M.sides[0].stock.shells = 150;
      W.fast(240);
      return { cease: W.M.ceasefire, over: W.M.over, s0: { ...W.M.sides[0].stats }, s1: { ...W.M.sides[1].stats } };
    });
    check(fight.cease === 0, 'the ceasefire should be over');
    check(!fight.over, 'the match ended too early for the rest of the test');
    check(fight.s0.shots > 0 && fight.s1.shots > 0, `both sides should have fired: ${fight.s0.shots}/${fight.s1.shots}`);
    check(fight.s0.dealt > 0 && fight.s1.dealt > 0, `both sides should have done damage: ${fight.s0.dealt}/${fight.s1.dealt}`);
    await T(() => window.__brinkhold.look(1820, 420, 0.38));
    await sleep(1500);
    await shot('battle-wide');
    await T(() => window.__brinkhold.frame('home'));
    await sleep(1000);
    await shot('battle-home');

    // ---- select a gun by clicking it, then Choose target and click their core
    await T(() => window.__brinkhold.setPaused(true));
    const gun = await roomScreen(0, 'howitzer');
    await page.mouse.click(gun.x, gun.y);
    await sleep(150);
    const sel = await T(() => {
      const W = window.__brinkhold;
      const s = W.selected;
      const room = s && W.M.sides[s.side].byId.get(s.id);
      return room ? room.type : null;
    });
    check(sel === 'howitzer', `clicking the howitzer selected ${sel}`);
    await shot('gun-selected');
    await page.locator('.bh-ctx .bh-btn', { hasText: 'Choose target' }).click();
    check((await T(() => window.__brinkhold.mode)) === 'target', 'Choose target should enter target mode');
    await sleep(900); // the camera flies across the chasm
    await shot('targeting');
    const core1 = await roomScreen(1, 'core');
    await page.mouse.click(core1.x, core1.y);
    await sleep(200);
    const aimed = await T(() => {
      const W = window.__brinkhold;
      const A = W.M.sides[1];
      const how = W.M.sides[0].rooms.find((r) => r.type === 'howitzer');
      return { target: how.target, core: A.coreId, mode: W.mode };
    });
    check(aimed.target && aimed.target.room === aimed.core, `the howitzer should aim at their core: ${JSON.stringify(aimed)}`);
    check(aimed.mode === 'select', 'targeting should end after one click');

    // ---- click one of their rooms and aim every gun at it
    await T(() => window.__brinkhold.frame('enemy'));
    await sleep(100);
    const foeRoom = await T(() => {
      const W = window.__brinkhold;
      const A = W.M.sides[1];
      const room = A.rooms.find((r) => r.type !== 'core' && W.B.ROOMS[r.type].cat !== 'defence' && W.B.exposedRoom(A, r));
      if (!room) return null;
      const p = W.B.roomCentre(A, room);
      return { id: room.id, ...W.screenOf(p.x, p.y) };
    });
    if (foeRoom) {
      await page.mouse.click(foeRoom.x, foeRoom.y);
      await sleep(150);
      await page.locator('.bh-ctx .bh-btn', { hasText: 'Aim every gun here' }).click();
      const all = await T(() => window.__brinkhold.M.sides[0].rooms.filter((r) => window.__brinkhold.B.ROOMS[r.type].cat === 'weapons').map((r) => r.target && r.target.room));
      check(all.length && all.every((id) => id === foeRoom.id), `every gun should aim at room ${foeRoom.id}: ${JSON.stringify(all)}`);
      await shot('aim-all');
      await page.locator('.bh-ctx .bh-btn', { hasText: 'All guns on auto' }).click();
    } else console.log('[brinkhold] no exposed enemy room to aim at; skipped aim-all');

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
      // Hold their core at 30 HP (their repair drones would patch it) and keep our guns fed.
      for (let s = 0; s < 180 && !W.M.over; s++) {
        const core = A.byId.get(A.coreId);
        if (core) core.hp = Math.min(core.hp, 30);
        F.stock.shells = Math.max(F.stock.shells, 60);
        W.fast(1);
      }
      return { over: W.M.over, winner: W.M.winner, guns: F.rooms.filter((r) => W.B.ROOMS[r.type].cat === 'weapons').map((r) => `${r.type}:${r.status}`) };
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
