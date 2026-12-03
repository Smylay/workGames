// Throughput: found a town through the dialog, make a route by clicking, meet the first goal,
// fit lights (and edit a phase), a roundabout, a turn lane, a widened road and a bought project,
// check traffic never overlaps, then leave and come back to the same saved town.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run('throughput', async (page, { shot }) => {
  const T = (fn, arg) => page.evaluate(fn, arg);
  const overlay = '.kit-overlay:not([hidden])';

  // ---- New-town dialog: seed, town code round trip, Start, first-run help.
  await page.evaluate(() => (location.hash = '/play/throughput'));
  await page.waitForSelector(`${overlay} .tp-new`);
  const seed = page.locator(`${overlay} input[aria-label="Seed"]`);
  await seed.fill('13102');
  await page.locator(`${overlay} .tp-seg button`, { hasText: 'Medium' }).click();
  await page.locator(`${overlay} .tp-seg button`, { hasText: /^River$/ }).click();
  await page.waitForFunction(() => /town code/.test(document.querySelector('.tp-new__code').textContent));
  const codeText = await page.locator('.tp-new__code').innerText();
  const code = codeText.split('town code ')[1].trim();
  console.log('preview:', codeText);
  await seed.fill('5');
  await page.locator(`${overlay} input[aria-label="Town code"]`).fill(code);
  check((await seed.inputValue()) === '13102', `town code ${code} should set the seed back to 13102, got ${await seed.inputValue()}`);
  await sleep(200);
  await shot('new-town');
  await page.locator(`${overlay} button`, { hasText: /^Start$/ }).click();
  await page.waitForSelector(`${overlay} >> text=How to play`);
  await sleep(300); // let the dialog finish fading in
  await shot('help');
  await page.locator(`${overlay} button`, { hasText: 'Start driving' }).click();
  const start = await T(() => ({ town: window.__throughput.world.townName, cash: window.__throughput.S.cash, seed: window.__throughput.S.opts.seed }));
  console.log('started:', JSON.stringify(start));
  check(start.seed === 13102 && start.cash === 2500, 'should start seed 13102 with $2,500');

  // ---- A route made with real clicks: Forest panel, "New logs route", then the Sawmill.
  const sites = await T(() => window.__throughput.sites.map((s) => ({ id: s.id, type: s.type, d: s.district, x: s.x, y: s.y })));
  const by = (type) => sites.find((s) => s.type === type && s.d === 0);
  const clickWorld = async (x, y, z) => {
    await T(([x, y, z]) => window.__throughput.flyTo(x, y, z), [x, y, z]);
    await sleep(80);
    const p = await T(([x, y]) => window.__throughput.screenOf(x, y), [x, y]);
    await page.mouse.click(p.x, p.y);
    await sleep(120);
  };
  await clickWorld(by('forest').x, by('forest').y, 1);
  await page.locator('.tp-panel .tp-btn--primary', { hasText: 'New logs route' }).click();
  await clickWorld(by('sawmill').x, by('sawmill').y, 1);
  await shot('route-made');
  const first = await T(() => window.__throughput.routes.map((r) => ({ good: r.good, trucks: r.trucks.length })));
  console.log('routes after clicking:', JSON.stringify(first));
  check(first.length === 1 && first[0].good === 'logs' && first[0].trucks === 1, 'clicking forest then sawmill should make one logs route with a van');
  const cashNow = await T(() => window.__throughput.S.cash);
  check(cashNow > 1990 && cashNow <= 2000, `the first van should cost $500 (cash ${cashNow}; upkeep runs while we click)`);

  // ---- The rest of the planks and flour chains via the (free) debug hook, then play until goal 1 is met.
  await T(([s, m, fa, mi]) => {
    const t = window.__throughput;
    t.route(s, m, 1);
    t.route(fa, mi, 2);
    t.route(mi, m, 1);
  }, [by('sawmill').id, by('market').id, by('farm').id, by('mill').id]);
  let minutes = 0;
  while (minutes < 10 && (await T(() => window.__throughput.S.contract)) < 1) {
    await T(() => window.__throughput.fast(60));
    minutes++;
  }
  const goal = await T(() => {
    const t = window.__throughput;
    return { contract: t.S.contract, unlocked: t.S.unlocked, cash: Math.round(t.S.cash), delivered: t.S.stats.delivered, planks: t.rate('planks'), flour: t.rate('flour') };
  });
  console.log(`after ${minutes} min:`, JSON.stringify(goal));
  check(goal.contract >= 1 && goal.unlocked >= 2, 'goal 1 should be met within 10 game-minutes');
  await T(() => window.__throughput.flyTo(window.__throughput.world.cores[0].x, window.__throughput.world.cores[0].y, 0.9));
  await sleep(300);
  await shot('goal-met');
  await T(() => window.__throughput.fast(1));
  await page.keyboard.press('Escape'); // close the route panel so the drawer gets full width
  await page.keyboard.press('KeyO');
  await sleep(300);
  await shot('overview');
  check(await page.locator('.tp-drawer tbody tr').count() === 4, 'the overview should list all four routes');
  await page.keyboard.press('KeyO');
  check(await page.locator('.tp-drawer').isHidden(), 'O should close the overview again');

  // ---- Junction and road tools, with plenty of cash.
  await T(() => (window.__throughput.S.cash = 200000));
  const J = await T(() => {
    const t = window.__throughput;
    const c = t.world.cores[0];
    const list = t.sim.net.junctionList
      .filter((J) => J.arms.length === 4 && J.control.type === 'signs')
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
    return { node: list[0].node, x: list[0].x, y: list[0].y };
  });
  await page.keyboard.press('Digit4');
  await clickWorld(J.x, J.y, 2.6);
  const lights = await T((n) => window.__throughput.sim.net.junctions.get(n).control, J.node);
  check(lights.type === 'lights' && lights.phases.length >= 2, `tool 4 should fit lights, got ${JSON.stringify(lights)}`);
  check(await page.locator('.tp-phase').count() === lights.phases.length, 'the junction panel should list each phase');
  await page.locator('.tp-phase').nth(0).locator('button', { hasText: '+2s' }).click();
  const edited = await T((n) => window.__throughput.sim.net.junctions.get(n).control, J.node);
  check(edited.phases[0].dur === lights.phases[0].dur + 2, `+2s should lengthen phase 1 (${lights.phases[0].dur} -> ${edited.phases[0].dur})`);
  await T(() => window.__throughput.fast(6));
  await sleep(200);
  await shot('lights');

  const J2 = await T((skip) => {
    const t = window.__throughput;
    const c = t.world.cores[0];
    const list = t.sim.net.junctionList
      .filter((J) => J.node !== skip && J.arms.length >= 3 && J.control.type === 'signs' && J.arms.every((a) => a.road.len > 110))
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
    return { node: list[0].node, x: list[0].x, y: list[0].y };
  }, J.node);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Digit5');
  await clickWorld(J2.x, J2.y, 2.6);
  const round = await T((n) => window.__throughput.sim.net.junctions.get(n).control.type, J2.node);
  check(round === 'roundabout', `tool 5 should build a roundabout, got ${round}`);
  await page.keyboard.press('Escape');
  await T(() => window.__throughput.fast(15));
  await sleep(200);
  await shot('roundabout');

  const along = (node, arm, frac) =>
    T(([n, a, f]) => {
      const J = window.__throughput.sim.net.junctions.get(n);
      const link = J.arms[a].inLink;
      const P = window.WorkGames.throughput.linkPos(link, f < 1 ? link.L * f : link.L - f, 0, {});
      return { x: P.x, y: P.y };
    }, [node, arm, frac]);
  const before = await T(() => ({ pockets: window.__throughput.mods.pockets.size, widened: window.__throughput.mods.widened.size }));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Digit6');
  let p = await along(J.node, 0, 20);
  await clickWorld(p.x, p.y, 2.2);
  await page.keyboard.press('Digit7');
  p = await along(J.node, 2, 0.5);
  await clickWorld(p.x, p.y, 2.2);
  await page.keyboard.press('Escape');
  const after = await T(() => ({ pockets: window.__throughput.mods.pockets.size, widened: window.__throughput.mods.widened.size }));
  console.log('turn lanes / widened:', JSON.stringify(before), '->', JSON.stringify(after));
  check(after.pockets === before.pockets + 1, 'tool 6 should add a turn lane');
  check(after.widened > before.widened, 'tool 7 should widen a road');
  await T(() => window.__throughput.fast(15));
  await sleep(200);
  await shot('lane-widen');

  await page.keyboard.press('KeyP');
  await page.waitForSelector('.tp-panel >> text=Road projects');
  await shot('projects');
  const projectCount = await page.locator('.tp-panel .tp-btn--primary').count();
  check(projectCount > 0, 'a medium river town should offer road projects');
  await page.locator('.tp-panel .tp-btn--primary').first().click();
  check((await T(() => window.__throughput.S.projects.length)) === 1, 'buying a project should record it');
  await page.keyboard.press('Escape');

  // ---- A minute of traffic after all those rebuilds: no two vehicles overlap in a lane.
  const traffic = await T(() => {
    const t = window.__throughput;
    let overlaps = 0;
    let most = 0;
    for (let k = 0; k < 120; k++) {
      t.fast(0.5);
      most = Math.max(most, t.sim.vehicles.size);
      for (const link of t.sim.net.links) {
        const vs = link.vehicles;
        for (let a = 0; a < vs.length; a++) {
          for (let b = a + 1; b < vs.length; b++) {
            if (vs[a].sub !== vs[b].sub && link.pocket && Math.max(vs[a].s - vs[a].len, vs[b].s - vs[b].len) >= link.L - link.pocket - 1) continue;
            if (vs[b].s > vs[a].s - vs[a].len + 0.5) overlaps++;
          }
        }
      }
    }
    return { overlaps, most, stats: t.sim.stats };
  });
  console.log('traffic minute:', JSON.stringify(traffic));
  check(traffic.overlaps === 0, `${traffic.overlaps} overlapping vehicle samples`);
  check(traffic.most > 20, 'town traffic should be running');

  await T(() => {
    const t = window.__throughput;
    t.flyTo(t.world.cores[0].x, t.world.cores[0].y, 0.45);
  });
  await page.locator('button', { hasText: 'Congestion' }).click();
  await page.locator('button', { hasText: 'Goods flow' }).click();
  await sleep(300);
  await shot('overlays');
  await page.locator('button', { hasText: 'Congestion' }).click();
  await page.locator('button', { hasText: 'Goods flow' }).click();

  // ---- Leave and come back: the same town, routes, controls and projects.
  await T(() => window.__throughput.setPaused(true));
  const snap = () =>
    T(() => {
      const t = window.__throughput;
      return {
        town: t.world.townName,
        cash: Math.round(t.S.cash),
        contract: t.S.contract,
        routes: t.routes.map((r) => `${r.good}:${r.trucks.length}`).join(','),
        controls: [...t.sim.net.junctionList].filter((J) => J.control.type !== 'signs').map((J) => `${J.node}:${J.control.type}`).sort().join(','),
        projects: t.S.projects.join(','),
        widened: [...t.mods.widened].sort().join(','),
        pockets: [...t.mods.pockets].sort().join(','),
      };
    });
  const saved = await snap();
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  await page.evaluate(() => (location.hash = '/play/throughput'));
  await page.waitForSelector('.kit-toast >> text=Welcome back');
  await T(() => window.__throughput.setPaused(true));
  const loaded = await snap();
  console.log('saved: ', JSON.stringify(saved));
  console.log('loaded:', JSON.stringify(loaded));
  for (const k of Object.keys(saved)) {
    if (k === 'cash') check(Math.abs(saved.cash - loaded.cash) < 100, `cash ${saved.cash} -> ${loaded.cash}`);
    else check(saved[k] === loaded[k], `${k} did not survive a reload: ${saved[k]} -> ${loaded[k]}`);
  }
  check((await T((n) => window.__throughput.sim.net.junctions.get(n).control.phases[0].dur, J.node)) === edited.phases[0].dur, 'the edited phase timing should survive a reload');
  await shot('reloaded');

  // ---- Phone width: the HUD and a panel still fit.
  await page.setViewportSize({ width: 390, height: 844 });
  await T(() => window.__throughput.setPaused(false));
  await page.keyboard.press('KeyF');
  await sleep(400);
  await shot('phone');
  const overflow = await T(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, `the page scrolls sideways by ${overflow}px at phone width`);
}, { query: '?debug' });
