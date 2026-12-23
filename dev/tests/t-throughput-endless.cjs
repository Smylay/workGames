// Throughput: endless towns, roads from out of town, and cars that park. An endless town is started
// from the menu, earns more land, has it chosen by clicking, jams without ending, and comes back
// from its save the same. Then a road out of town opens in a normal game and gets joined up, and
// every car that comes or goes has to have somewhere to come from or go to.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run(
  'throughput-endless',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    page.setDefaultTimeout(12000);

    // ---- Start one from the menu.
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.waitForSelector(`${overlay} .tp-map`);
    await T(() => window.__throughput.perf.reset(1)); // low graphics: the test machine has no graphics card
    await page.locator(`${overlay} .tp-mode`, { hasText: 'Endless' }).click();
    await sleep(500);
    await shot('start');
    await page.locator(`${overlay} button`, { hasText: 'Start building' }).click();
    await sleep(400);
    check(await T(() => window.__throughput.city.endless && window.__throughput.city.cash() === Infinity), 'an endless town should have unlimited money');
    check(!/£/.test(await page.locator('.tp-cash').innerText()), 'an endless town should not show a budget');

    // ---- A fixed one, joined up by the plainest roads that will do.
    const helpers = () => {
      const G = window.__throughput;
      const TP = window.WorkGames.throughput;
      G.start = (o) => {
        const c = TP.createCity(o, G.hooks);
        c.granted = 2e6;
        G.open(c);
        G.enter(c);
        G.setSpeed(0);
        return c;
      };
      G.join = (id) => {
        const c = G.city;
        const J = c.plan.n[id];
        const spots = [];
        for (const k in c.plan.s) {
          const S = c.plan.s[k];
          if (S.free === 'drive' || S.a === id || S.b === id) continue;
          const pl = TP.curveOf(c.plan, S);
          for (let u = 0; u <= pl.len; u += 14) spots.push(TP.along(pl, u, {}));
        }
        spots.sort((a, b) => Math.hypot(a.x - J.x, a.y - J.y) - Math.hypot(b.x - J.x, b.y - J.y));
        for (const q of spots.slice(0, 160)) {
          const from = TP.snap(c.plan, J.x, J.y, 0);
          const to = TP.snap(c.plan, q.x, q.y, 0);
          const [c1, c2] = TP.autoCurve(c.plan, from, to);
          const r = TP.addRoad(c.plan, { from, to, c1, c2, lv: 0, f: 1, r: 1 }, c.env);
          if (!r.why && !c.edit(r)) return true;
        }
        return false;
      };
      G.connect = () => {
        for (const p of G.city.places) if (!p.linked) G.join(p.join);
      };
    };
    await T(helpers);
    await T(() => {
      const G = window.__throughput;
      G.start({ map: 'hills', seed: 4, endless: true });
      G.connect();
    });

    // ---- Enough people and a season of good traffic earn more land.
    const earned = await T(() => {
      const { city: c } = window.__throughput;
      const real = c.residents;
      for (let i = 0; i < 600; i++) c.step(0.05);
      const small = c.goal.good;
      c.residents = () => 999;
      let t = 0;
      while (!c.goal.ready && t++ < 4000) c.step(0.05);
      c.residents = real;
      return { small, seconds: Math.round(t / 20), need: window.WorkGames.throughput.ENDLESS.good, target: c.target() };
    });
    console.log('earned:', JSON.stringify(earned));
    check(earned.small === 0, 'a town that is too small should not be earning land');
    check(Math.abs(earned.seconds - earned.need) <= 3, 'a season of good traffic should earn land');

    // ---- Choose a side and a landscape by clicking.
    const before = await T(() => {
      const { city: c } = window.__throughput;
      const out = [];
      for (let x = -630; x <= 630; x += 70) for (let y = -430; y <= 430; y += 86) out.push(c.land.hill(x, y), c.land.water(x, y));
      return out;
    });
    await page.locator('.tp-btn--go').click();
    await sleep(1500);
    await shot('sides');
    const sides = await page.locator('.tp-pin--land').count();
    check(sides === 4, `the first area should have four free sides, not ${sides}`);
    await page.locator('.tp-pin--land').nth(1).click();
    await page.waitForSelector('.tp-map--tall:not([disabled]) >> nth=2');
    await sleep(900);
    await shot('landscapes');
    check((await page.locator('.tp-map--tall').count()) === 3, 'there should be three landscapes to choose from');
    await page.keyboard.press('Escape');
    check(await page.locator('.tp-chooser').isHidden(), 'Escape should put the choice off');
    await page.locator('.tp-btn--go').click();
    await sleep(900);
    await page.locator('.tp-pin--land').nth(1).click();
    await page.waitForSelector('.tp-map--tall:not([disabled])');
    await page.locator('.tp-map--tall').first().click();
    await T(() => window.__throughput.setSpeed(0));
    await sleep(1200);
    await shot('grown');
    const grown = await T((was) => {
      const TP = window.WorkGames.throughput;
      const { city: c } = window.__throughput;
      const a = c.land.areas[1];
      let k = 0;
      let moved = 0;
      let step = 0;
      for (let x = -630; x <= 630; x += 70) for (let y = -430; y <= 430; y += 86) moved = Math.max(moved, Math.abs(c.land.hill(x, y) - was[k++]), Math.abs(c.land.water(x, y) - was[k++]));
      for (let y = -430; y <= 430; y += 10) step = Math.max(step, Math.abs(c.land.hill(a.x0 - 3, y) - c.land.hill(a.x0 + 3, y)));
      const road = (x, y, x2, y2) => {
        const from = TP.snap(c.plan, x, y, 0);
        const to = TP.snap(c.plan, x2, y2, 0);
        const [c1, c2] = TP.autoCurve(c.plan, from, to);
        return TP.addRoad(c.plan, { from, to, c1, c2, lv: 0, f: 1, r: 1 }, c.env).why || 'ok';
      };
      let ok = 0;
      for (let y = -300; y <= 300; y += 60) if (road(a.x0 + 300, y, a.x0 + 500, y) === 'ok') ok++;
      return { areas: c.land.areas.length, at: [a.i, a.j], moved, step, ok, off: road(0, 380, 0, 600), exits: c.exits.map((e) => [e.x, e.y]), ready: c.goal.ready, box: c.box() };
    }, before);
    console.log('grown:', JSON.stringify(grown));
    check(grown.areas === 2 && grown.at[0] === 1 && grown.at[1] === 0, 'the new area should be on the side that was clicked');
    check(grown.moved === 0, 'adding land should not change the land already there');
    check(grown.step < 1.5, 'the new land should meet the old without a step');
    check(grown.ok >= 3 && grown.off !== 'ok', 'roads should be allowed on the new land, and not off the map');
    check(!grown.ready, 'the next piece of land has to be earned again');
    for (const [x, y] of grown.exits) check(Math.abs(x - grown.box.x0) < 1 || Math.abs(x - grown.box.x1) < 1 || Math.abs(y - grown.box.y0) < 1 || Math.abs(y - grown.box.y1) < 1, 'roads out of town should reach the new edge');

    // ---- Gridlock stops the growth, never the game.
    const jam = await T(() => {
      const { city: c, connect } = window.__throughput;
      connect();
      for (let i = 0; i < 400; i++) c.step(0.05);
      const was = { places: c.places.length, homes: c.homes.length };
      for (let i = 0; i < 1800; i++) {
        c.meter = 1.5; // as if the queues never cleared
        c.step(0.05);
      }
      const during = { places: c.places.length, homes: c.homes.length, over: c.over, stalled: c.stalled };
      c.meter = 0.1;
      for (let i = 0; i < 40; i++) c.step(0.05);
      return { was, during, after: c.stalled };
    });
    console.log('jam:', JSON.stringify(jam));
    check(!jam.during.over && jam.during.stalled, 'a jammed endless town should stall, not end');
    check(jam.during.places === jam.was.places && jam.during.homes <= jam.was.homes, 'nothing should open or move in while it is jammed');
    check(!jam.after, 'clearing the jam should start the growth again');

    // ---- Leave and come back.
    const state = () =>
      T(() => {
        const { city: c } = window.__throughput;
        return JSON.stringify({ areas: c.land.areas.map((a) => [a.i, a.j, a.kind]), roads: Object.keys(c.plan.s).length, homes: c.homes.length, hills: [700, 900, 1500].map((x) => c.land.hill(x, 40).toFixed(3)), endless: c.endless });
      });
    const saved = await state();
    await page.keyboard.press('Escape');
    await page.locator(`${overlay} button`, { hasText: 'Save and leave' }).click();
    await page.waitForFunction(() => !window.__throughput);
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.waitForSelector(`${overlay} >> text=/endless town/i`);
    await T(() => window.__throughput.perf.reset(1));
    await page.locator(`${overlay} button`, { hasText: 'Carry on' }).click();
    await sleep(300);
    const back = await state();
    check(back === saved, `the endless town should come back as it was:\n${saved}\n${back}`);

    // ---- The road out of town bridges a new river, instead of the river stopping for it.
    const ford = await T(() => {
      const TP = window.WorkGames.throughput;
      const c = TP.createCity({ map: 'hills', seed: 4, endless: true }, {});
      c.goal.ready = true;
      c.expand(1, 0, 'river');
      const pl = TP.curveOf(c.plan, c.plan.s[c.exits[0].node]);
      let wet = 0;
      for (let u = 0; u <= pl.len; u += 4) if (c.land.water(TP.along(pl, u, {}).x, TP.along(pl, u, {}).y) < 0) wet += 4;
      const end = TP.along(pl, 0, {});
      return { wet, end: c.land.water(end.x, end.y) };
    });
    console.log('river:', JSON.stringify(ford));
    check(ford.wet > 30 && ford.wet < 160 && ford.end > 10, 'a new river should run on under the road, and the road should end on dry land');

    // ---- A road from another town: announced, marked, and useful once it's joined.
    await T(helpers);
    const road = await T(() => {
      const G = window.__throughput;
      const c = G.start({ map: 'hills', seed: 4 });
      const odd = []; // cars that came from nowhere or went nowhere
      let all = 0;
      let seen = new Map();
      G.watch = () => {
        const t = c.sim.time;
        for (const v of c.sim.vehicles) {
          if (seen.has(v)) continue;
          all++;
          if (!v.park && !v.visit) odd.push(`${v.kind} from nowhere at ${t.toFixed(1)}`);
        }
        for (const [v, p] of seen) {
          if (c.sim.vehicles.has(v)) continue;
          const g = c.park.ghosts.filter((g) => g.id === v.id).map((g) => ({ off: Math.hypot(g.legs[0].pl.pts[0].x - p.x, g.legs[0].pl.pts[0].y - p.y), age: t - g.t0 }));
          if (!g.some((g) => g.off < 12 && g.age < 0.2)) odd.push(`${v.kind} to nowhere at ${t.toFixed(1)}, ${JSON.stringify({ g, v: v.v, to: v.dest, stuck: v.stuck, lost: v.lost })}`);
        }
        seen = new Map([...c.sim.vehicles].map((v) => [v, c.sim.posOf(v, {})]));
        return { odd, all };
      };
      for (let i = 0; i < 9000 && c.exits.length < 2; i++) {
        if (i % 200 === 0) G.connect();
        c.meter = 0;
        c.step(0.05);
        G.watch();
      }
      for (let i = 0; i < 900; i++) {
        c.step(0.05);
        G.watch();
      }
      const e = c.exits[1];
      return e && { name: e.name, linked: e.linked, wait: e.wait, trips: c.trips, cars: G.watch() };
    });
    console.log('road:', JSON.stringify(road));
    check(road && !road.linked && road.wait > 0, 'a second road should have opened, with cars waiting on it');
    check(road.cars.all > 100 && !road.cars.odd.length, 'cars should come from somewhere and go somewhere, not pop in and out');
    await sleep(700);
    if (await T(() => window.__throughput.tools.tool)) await page.keyboard.press('Escape'); // with a road in hand, a click there starts one
    await page.locator('.tp-pin--road').last().click();
    await sleep(900);
    check((await page.locator('.tp-panel').innerText()).includes(road.name), 'the pin on the road should say what it is');
    await shot('edge-road');
    const joined = await T(() => {
      const G = window.__throughput;
      const c = G.city;
      const was = c.granted;
      const cars = c.sim.vehicles.size;
      const ok = G.join(`x${c.exits[1].id}_e`);
      for (let i = 0; i < 40; i++) c.step(0.05);
      const let_in = c.sim.vehicles.size - cars;
      let through = 0;
      for (let i = 0; i < 6000; i++) {
        c.meter = 0;
        c.step(0.05);
        if (i % 20 === 0) for (const v of c.sim.vehicles) if (v.pass) through++;
      }
      return { ok, linked: c.exits[1].linked, wait: c.exits[1].wait, grant: c.granted - was, let_in, through };
    });
    console.log('joined:', JSON.stringify(joined));
    check(joined.ok && joined.linked && joined.wait === 0 && joined.let_in > 0, 'joining the road should let the waiting cars in');
    check(joined.grant >= 20000, 'joining it should pay the grant');
    check(joined.through > 0, 'some traffic should pass right through the town');
    // The next frame drawn takes the pin away; frames are slow on the test machine.
    const t0 = Date.now();
    const gone = await page.waitForFunction(() => !document.querySelector('.tp-pin--road'), null, { timeout: 8000 }).then(() => true, () => false); // prettier-ignore
    console.log(`pin gone: ${gone} after ${Date.now() - t0} ms, roads`, await T(() => JSON.stringify(window.__throughput.city.exits.map((e) => [e.name, e.linked]))));
    check(gone, 'the pin should go once the road is joined');
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
