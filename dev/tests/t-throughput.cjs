// Throughput: start a town and draw the first road, then use every building tool with the real
// mouse on a fixed town (motorway, bridge, slip roads, tunnel, lanes, one-way, turn lane,
// roundabout, lights, stop signs, bending, demolishing, undo), edit a junction, look at the traffic
// view, let the town grow, check nobody drives through anybody, save, come back, and lose.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run(
  'throughput',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    const state = () =>
      T(() => {
        const { city: c, tools, speed } = window.__throughput;
        return { cash: c.cash(), roads: Object.keys(c.plan.s).length, linked: c.places.filter((p) => p.linked).length, time: Math.round(c.time), layer: tools.layer, tool: tools.tool, speed };
      });
    const at = (x, y, z = 0) => T(([a, b, c]) => window.__throughput.view.project(a, b, c), [x, y, z]);
    const look = async (x, y, span) => {
      await T(([a, b, s]) => window.__throughput.tools.look({ x: a, y: b, span: s, yaw: 0, pitch: 60 }), [x, y, span]);
      await sleep(350);
    };
    const click = async (x, y, z) => {
      const p = await at(x, y, z);
      await page.mouse.move(p.x, p.y);
      await sleep(80);
      await page.mouse.click(p.x, p.y);
      await sleep(120);
    };
    /** Draw with the tool in hand. Returns what the price label said just before letting go. */
    const draw = async ([x0, y0, z0], [x1, y1, z1]) => {
      const a = await at(x0, y0, z0);
      const b = await at(x1, y1, z1);
      await page.mouse.move(a.x, a.y);
      await sleep(80);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
      await page.mouse.move(b.x, b.y, { steps: 3 });
      await sleep(200);
      const quote = await page.locator('.tp-quote').innerText();
      await page.mouse.up();
      await sleep(200);
      return quote;
    };
    /** The road whose middle is nearest a point. */
    const roadAt = (x, y) =>
      T(
        ([a, b]) => {
          const TP = window.WorkGames.throughput;
          const { plan } = window.__throughput.city;
          let best = null;
          for (const id in plan.s) {
            const hit = TP.nearest(TP.curveOf(plan, plan.s[id]), a, b);
            if (!best || hit.d < best.d) best = { id, d: hit.d, ...plan.s[id] };
          }
          return best;
        },
        [x, y],
      );
    const nodeAt = (x, y) =>
      T(
        ([a, b]) => {
          const list = [...window.__throughput.city.sim.net.nodes.values()].filter((N) => N.arms.length > 2);
          const N = list.sort((p, q) => Math.hypot(p.x - a, p.y - b) - Math.hypot(q.x - a, q.y - b))[0];
          return { id: N.id, x: N.x, y: N.y, type: N.type, ctl: N.ctl, arms: N.arms.length };
        },
        [x, y],
      );

    // ---- Start screen: four maps to choose from, then the first road with the tips up.
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.waitForSelector(`${overlay} .tp-map`);
    check((await page.locator(`${overlay} .tp-map`).count()) === 4, 'there should be four maps to choose from');
    await sleep(500);
    await shot('start');
    await page.locator(`${overlay} button`, { hasText: 'Start building' }).click();
    await page.waitForSelector('.tp-coach:not([hidden])');
    await T(() => window.__throughput.perf.reset(1)); // low graphics: the test machine has no graphics card
    await sleep(600);
    const first = await T(() => {
      const { city, view } = window.__throughput;
      const s = (id) => view.project(city.plan.n[id].x, city.plan.n[id].y, 0);
      return { from: s('x0_e'), to: s(city.places[0].join), cash: city.cash() };
    });
    await page.mouse.move(first.from.x, first.from.y);
    await page.mouse.down();
    await page.mouse.move((first.from.x + first.to.x) / 2, (first.from.y + first.to.y) / 2, { steps: 4 });
    await page.mouse.move(first.to.x, first.to.y, { steps: 4 });
    await sleep(300);
    await shot('first-road');
    await page.mouse.up();
    await sleep(900);
    const begun = await state();
    console.log('first road:', JSON.stringify(begun));
    check(begun.linked === 1 && begun.cash < first.cash, 'dragging from the county road to the office should connect it and cost money');

    // ---- A fixed town with money to spend, for the tools.
    await T(() => {
      const G = window.__throughput;
      G.open(window.WorkGames.throughput.createCity({ map: 'hills', seed: 4 }, G.hooks));
      G.enter(G.city);
      G.city.granted = 900000;
      G.setSpeed(0);
    });
    const skip = page.locator('.tp-coach button');
    if (await skip.isVisible().catch(() => false)) await skip.click();
    const Y = 205;
    await look(0, Y, 1250);
    const rich = await state();

    // Motorway with M, a four-lane bridge over it, and four slip roads.
    await page.keyboard.press('m');
    let quote = await draw([-480, Y], [480, Y]);
    console.log('motorway:', quote);
    check(/^Motorway, 4 lanes/.test(quote), `the label should name the road and its price, got "${quote}"`);
    check((await roadAt(100, Y)).mw === 1, 'M should pick the motorway');
    await page.keyboard.press('b');
    await page.locator('.tp-lanebtn').nth(1).click();
    await draw([0, Y - 200], [0, Y + 200]);
    check((await roadAt(0, Y - 100)).lv === 1, 'the bridge tool should build one level up');
    await page.locator('.tp-lanebtn').nth(7).click();
    await draw([-300, Y - 12], [0, Y - 80, 24]);
    await draw([0, Y - 80, 24], [300, Y - 12]);
    await draw([300, Y + 12], [0, Y + 80, 24]);
    await draw([0, Y + 80, 24], [-300, Y + 12]);
    await page.keyboard.press('Escape');
    await sleep(300);
    await shot('interchange');
    const slips = await T(() => Object.values(window.__throughput.city.plan.s).filter((S) => S.sa || S.sb).length);
    check(slips === 4, `four slip roads should join the motorway, got ${slips}`);
    const forks = await T(() => [...window.__throughput.city.sim.net.nodes.values()].filter((N) => N.type === 'slip').length);
    check(forks === 2, `traffic should leave and join at both ends without stopping, got ${forks}`);

    // Demolishing refunds all of it.
    await page.keyboard.press('x');
    check((await state()).tool === 'demolish', 'X should pick the demolish tool');
    const before = await state();
    const slip = await roadAt(-170, Y - 55);
    await click(-170, Y - 55, 12);
    const after = await state();
    check(after.roads < before.roads && after.cash > before.cash, `clicking a road with the demolish tool should remove it and pay it back (${slip.id})`);
    await page.keyboard.press('z');
    await sleep(150);
    check((await state()).cash === before.cash, 'undo should put the road back at the same price');
    while ((await state()).cash < rich.cash) {
      const was = (await state()).cash;
      await page.keyboard.press('z');
      await sleep(120);
      check((await state()).cash > was, 'undoing everything should give back every pound');
    }
    check((await state()).roads === rich.roads, 'undoing everything should leave the roads as they were');

    // ---- A plain crossroads for the junction tools.
    await look(0, Y, 620);
    await page.keyboard.press('r');
    await page.locator('.tp-lanebtn').nth(0).click();
    await draw([-220, Y], [220, Y]);
    await draw([0, Y - 130], [0, Y + 130]);
    await page.keyboard.press('Escape');
    let N = await nodeAt(0, Y);
    check(N.arms === 4 && N.ctl.type === 'none', 'drawing across a road should make a crossroads');
    const tool = async (name) => {
      await page.locator('.tp-tool', { hasText: new RegExp(`^${name}$`) }).click();
      await sleep(100);
    };
    await tool('Lanes');
    await click(-120, Y);
    let R = await roadAt(-120, Y);
    check(R.f + R.r > 2, `the lanes tool should add a lane, got ${R.f}+${R.r}`);
    await tool('One-way');
    await click(0, Y + 90);
    R = await roadAt(0, Y + 90);
    check(!R.f || !R.r, 'the one-way tool should close one direction');
    await tool('Turn lane');
    await click(28, Y + 2);
    R = await roadAt(120, Y);
    check(R.pa || R.pb, 'the turn-lane tool should add a lane before the junction');
    await tool('Stop sign');
    await click(N.x, N.y);
    N = await nodeAt(0, Y);
    check(N.ctl.type === 'stop' && Object.values(N.ctl.signs).every((s) => s === 'stop'), 'stop signs should go on every road into the junction');
    await tool('Roundabout');
    await click(N.x, N.y);
    N = await nodeAt(0, Y);
    check(N.type === 'round', 'the roundabout tool should build a roundabout');
    await tool('Lights');
    await click(N.x, N.y);
    N = await nodeAt(0, Y);
    check(N.ctl.type === 'lights' && N.ctl.phases.length > 1, 'the lights tool should fit traffic lights');

    // Click it with no tool: the panel edits the phases.
    await page.keyboard.press('Escape');
    await click(N.x, N.y);
    await page.waitForSelector('.tp-panel .tp-phase');
    check((await page.locator('.tp-phase').count()) === N.ctl.phases.length, 'the panel should list each phase');
    await page.locator('[aria-label="Lengthen phase 1"]').click();
    await page.locator('.tp-move__hit').first().click({ force: true });
    await sleep(150);
    const edited = (await nodeAt(0, Y)).ctl.phases;
    check(edited[0].dur === N.ctl.phases[0].dur + 2, 'plus should lengthen the phase');
    check(JSON.stringify(edited.map((p) => p.moves)) !== JSON.stringify(N.ctl.phases.map((p) => p.moves)), 'clicking an arrow should change what is green');
    await shot('lights');
    await page.locator('.tp-lane:not([disabled])').first().click();
    await sleep(150);
    check(await T(() => Object.values(window.__throughput.city.plan.s).some((S) => S.ta || S.tb)), 'clicking a lane arrow should repaint the lane');
    await page.keyboard.press('Escape');

    // Bend a road by its handle, and dig a tunnel under it.
    await click(0, Y - 80);
    await page.waitForSelector('.tp-knob[data-k="c1"]');
    const straight = await roadAt(0, Y - 80);
    const knob = await page.locator('.tp-knob[data-k="c1"]').boundingBox();
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move(knob.x + 60, knob.y + 10, { steps: 5 });
    await sleep(150);
    await shot('bend');
    await page.mouse.up();
    await sleep(200);
    const bent = await T((id) => window.__throughput.city.plan.s[id], straight.id);
    check(bent && JSON.stringify([bent.c1, bent.c2]) !== JSON.stringify([straight.c1, straight.c2]), 'dragging a round handle should bend the road');
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.locator('.tp-lanebtn').nth(0).click();
    quote = await draw([120, Y - 150], [120, Y + 150]);
    console.log('tunnel:', quote);
    check((await roadAt(120, Y - 90)).lv === -1, 'the tunnel tool should build one level down');
    await page.keyboard.press('u');
    await page.keyboard.press('u');
    check((await state()).layer === 'below', 'U should step through to the tunnels view');
    await sleep(300);
    await shot('tunnels');

    // ---- Let a connected town run for two and a half minutes of its time.
    await T(() => {
      const G = window.__throughput;
      const TP = window.WorkGames.throughput;
      const c = TP.createCity({ map: 'hills', seed: 4 }, G.hooks);
      c.granted = 900000;
      G.open(c);
      G.enter(c);
      G.setSpeed(0);
      // Connect whatever opens to the nearest road that will take it.
      G.connect = () => {
        for (const p of c.places) {
          if (p.linked) continue;
          const J = c.plan.n[p.join];
          const spots = [];
          for (const id in c.plan.s) {
            if (c.plan.s[id].free === 'drive') continue;
            const pl = TP.curveOf(c.plan, c.plan.s[id]);
            for (let u = 0; u <= pl.len; u += 14) spots.push(TP.along(pl, u, {}));
          }
          spots.sort((a, b) => Math.hypot(a.x - J.x, a.y - J.y) - Math.hypot(b.x - J.x, b.y - J.y));
          for (const q of spots.slice(0, 40)) {
            const from = TP.snap(c.plan, J.x, J.y, 0);
            const to = TP.snap(c.plan, q.x, q.y, 0);
            const [c1, c2] = TP.autoCurve(c.plan, from, to);
            const r = TP.addRoad(c.plan, { from, to, c1, c2, lv: 0, f: 1, r: 1 }, c.env);
            if (!r.why && !c.edit(r)) break;
          }
        }
      };
    });
    let hits = 0;
    for (let i = 0; i < 15; i++) {
      hits += await T(() => {
        const { city, connect } = window.__throughput;
        let n = 0;
        connect();
        for (let k = 0; k < 200; k++) {
          city.step(0.05);
          if (k % 20) continue;
          const all = [...city.sim.vehicles].map((v) => ({ ...city.sim.posOf(v, {}) }));
          for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (Math.hypot(all[a].x - all[b].x, all[a].y - all[b].y) < 3.5 && Math.abs(all[a].z - all[b].z) < 8) n++;
        }
        return n;
      });
    }
    const grown = await T(() => {
      const { city: c } = window.__throughput;
      return { time: Math.round(c.time), places: c.places.length, homes: c.homes.length, people: c.workers.length, trips: c.trips, cars: c.sim.vehicles.size, lost: c.sim.stats.lost, season: c.clock().season };
    });
    console.log('after 150 s:', JSON.stringify(grown), 'overlaps', hits);
    check(grown.places >= 4 && grown.homes >= 5 && grown.trips >= 30, 'homes and places should appear, and people should be driving between them');
    check(hits <= 3 && grown.lost <= 1, 'cars should not drive through each other or vanish');
    check(grown.season === 1, 'it should be summer by now');
    await T(() => window.__throughput.tools.look({ x: 0, y: 0, span: 900, yaw: -14, pitch: 42 }));
    await page.keyboard.press('f');
    await sleep(500);
    check((await state()).layer === 'flow' && (await page.locator('.tp-flowkey').isVisible()), 'F should show the traffic view and its key');
    check(/^\d+% flowing$/.test(await page.locator('.tp-flowkey b').innerText()), 'the traffic view should say how much is flowing');
    await shot('traffic-view');
    await page.keyboard.press('f');
    await sleep(400);
    await shot('town');

    // ---- Leave, come back, carry on.
    const kept = await state();
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.waitForSelector(`${overlay} >> text=Carry on`);
    await page.locator(`${overlay} button`, { hasText: 'Carry on' }).click();
    await sleep(300);
    await page.keyboard.press('Space');
    const back = await state();
    console.log('saved:', JSON.stringify(kept), 'back:', JSON.stringify(back));
    check(back.roads === kept.roads && back.linked === kept.linked && Math.abs(back.time - kept.time) < 6, 'the town should be as we left it');

    // ---- Gridlock ends the run and clears the save.
    await T(() => {
      const { city } = window.__throughput;
      Object.defineProperty(city, 'jam', { get: () => 999, set() {} });
      for (let i = 0; i < 4000 && !city.over; i++) city.step(0.05);
    });
    await page.waitForSelector(`${overlay} >> text=/trips/i`);
    await sleep(400);
    await shot('over');
    check(await T(() => window.__throughput.city.over), 'a gridlock bar that stays full should end the run');
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
