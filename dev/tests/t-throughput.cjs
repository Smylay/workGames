// Throughput: start a town and draw the first road, then use every building tool with the real
// mouse on a fixed town (motorway, bridge, slip roads, tunnel, lanes, one-way, turn lane,
// roundabout, lights, stop signs, bending, demolishing, undo) and edit a junction in its panel.
// t-throughput-town.cjs lets a town grow.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run(
  'throughput',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    page.setDefaultTimeout(12000);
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
    check((await page.locator(`${overlay} .tp-map:not(.tp-mode)`).count()) === 4, 'there should be four maps to choose from');
    check((await page.locator(`${overlay} .tp-mode`).count()) === 2, 'there should be two ways to play');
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
    const clash = await page.evaluate(() => {
      const [a, b] = ['.tp-coach', '.tp-options'].map((q) => document.querySelector(q).getBoundingClientRect());
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
    check(!clash, 'the tips should not cover the road options');
    await page.mouse.up();
    await sleep(900);
    const begun = await state();
    console.log('first road:', JSON.stringify(begun));
    check(begun.linked === 1 && begun.cash < first.cash, 'dragging from the county road to the office should connect it and cost money');

    // ---- A fixed town with money to spend, for the tools.
    await T(() => {
      const G = window.__throughput;
      G.open(window.WorkGames.throughput.createCity({ map: 'coast', seed: 4 }, G.hooks));
      G.enter(G.city);
      G.city.granted = 900000;
      G.setSpeed(0);
    });
    const skip = page.locator('.tp-coach button');
    if (await skip.isVisible().catch(() => false)) await skip.click();
    const Y = 100;
    await look(0, Y, 1350);
    const rich = await state();

    // Motorway with M, a four-lane bridge over it, and four slip roads.
    await page.keyboard.press('m');
    let quote = await draw([-520, Y], [520, Y]);
    console.log('motorway:', quote);
    check(/^Motorway, 4 lanes/.test(quote), `the label should name the road and its price, got "${quote}"`);
    check((await roadAt(100, Y)).mw === 1, 'M should pick the motorway');
    await page.locator('.tp-lanebtn').nth(0).click();
    const side = await draw([-250, Y - 170], [-250, Y]);
    check(/only takes slip roads/.test(side), `a side street should not open onto a motorway, got "${side}"`);
    check((await state()).roads === rich.roads + 1, 'the refused street should not be built');
    await page.keyboard.press('b');
    await page.locator('.tp-lanebtn').nth(1).click();
    // Too short to climb over the motorway: the game has to say how much longer it must be.
    const steep = await draw([0, Y - 120], [0, Y + 120]);
    console.log('short bridge:', steep);
    check(/Too steep\. Make the bridge \d+ m longer/.test(steep), `a short bridge should be refused with how much longer it must be, got "${steep}"`);
    check((await roadAt(0, Y - 100)).lv !== 1, 'a refused bridge should not be built');
    await draw([0, Y - 300], [0, Y + 300]);
    check((await roadAt(0, Y - 100)).lv === 1, 'the bridge tool should build one level up');
    await page.locator('.tp-lanebtn').nth(7).click();
    await draw([-400, Y - 12], [0, Y - 80, 14]);
    await draw([0, Y - 80, 14], [400, Y - 12]);
    await draw([400, Y + 12], [0, Y + 80, 14]);
    await draw([0, Y + 80, 14], [-400, Y + 12]);
    await page.keyboard.press('Escape');
    await sleep(300);
    await shot('interchange');
    await T(() => window.__throughput.setSpeed(0)); // the first road starts the clock
    const slips = await T(() => Object.values(window.__throughput.city.plan.s).filter((S) => S.sa || S.sb).length);
    check(slips === 4, `four slip roads should join the motorway, got ${slips}`);
    const forks = await T(() => [...window.__throughput.city.sim.net.nodes.values()].filter((N) => N.type === 'slip').length);
    check(forks === 2, `traffic should leave and join at both ends without stopping, got ${forks}`);

    // Every ramp has to be one a lorry could climb.
    const steepest = await T(() => {
      const TP = window.WorkGames.throughput;
      const { plan } = window.__throughput.city;
      let top = 0;
      for (const id in plan.s) {
        const S = plan.s[id];
        const { len } = TP.curveOf(plan, S);
        const { y } = TP.lift(plan, S);
        for (let d = 0; d + 4 <= len; d += 4) top = Math.max(top, Math.abs(y(d + 4) - y(d)) / 4);
      }
      return top;
    });
    console.log('steepest road:', `${(steepest * 100).toFixed(1)}%`);
    check(steepest > 0.05 && steepest < 0.17, `ramps should climb, but never steeper than about 1 in 6, got ${steepest}`);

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

    // The panel edits the phases. Clicking the lights again must open it, not take them out.
    await page.locator('.tp-panel [aria-label="Close"]').click();
    await click(N.x, N.y);
    check((await nodeAt(0, Y)).ctl.type === 'lights', 'a second click with the lights tool should keep the lights');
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
    await page.keyboard.press('Escape'); // closes the panel
    await page.keyboard.press('Escape'); // puts the tool down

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
    quote = await draw([120, Y - 195], [120, Y + 195]);
    console.log('tunnel:', quote);
    check((await roadAt(120, Y - 90)).lv === -1, 'the tunnel tool should build one level down');
    const seen = new Set();
    for (let i = 0; i < 6 && !(seen.size === 3 && (await state()).layer === 'below'); i++) {
      await page.keyboard.press('u');
      await sleep(60);
      seen.add((await state()).layer);
    }
    check(seen.size === 3 && (await state()).layer === 'below', `U should step through all, ground and tunnels, got ${[...seen]}`);
    await sleep(300);
    await shot('tunnels');
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
