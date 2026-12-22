// Throughput: let a connected town grow for two and a half minutes of its own time. Homes, places
// and trips should appear and nobody should drive through anybody. Then the traffic view, leaving
// and coming back to the same town, and a run that ends in gridlock.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run(
  'throughput-town',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    page.setDefaultTimeout(12000);
    const state = () =>
      T(() => {
        const { city: c, tools } = window.__throughput;
        return { cash: c.cash(), roads: Object.keys(c.plan.s).length, linked: c.places.filter((p) => p.linked).length, time: Math.round(c.time), layer: tools.layer };
      });
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.waitForSelector(`${overlay} .tp-map`);
    await T(() => window.__throughput.perf.reset(1)); // low graphics: the test machine has no graphics card
    await page.locator(`${overlay} button`, { hasText: 'Start building' }).click();

    // ---- A fixed town, connected by the plainest roads that will do.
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

    // ---- Nine busy roundabouts in a grid: cars must keep clear of each other and still get through.
    const rings = await T(() => {
      const TP = window.WorkGames.throughput;
      const env = { ground: () => 'land' };
      const out = [];
      for (const lanes of [1, 2]) {
        let plan = TP.newPlan();
        const draw = (x1, y1, x2, y2) => {
          const S = { f: lanes, r: lanes, lv: 0 };
          const from = TP.snap(plan, x1, y1, 0);
          const to = TP.snap(plan, x2, y2, 0);
          const [c1, c2] = TP.autoCurve(plan, from, to, S);
          const road = TP.addRoad(plan, { from, to, c1, c2, ...S }, env);
          if (road.why) throw new Error(road.why);
          plan = road.plan;
        };
        for (const y of [100, 300, 500]) draw(60, y, 860, y);
        for (const x of [200, 450, 700]) draw(x, 20, x, 580);
        for (const id in plan.n) if (TP.segsAt(plan, id).length > 2) plan.n[id].ctl = { type: 'round' };
        const rand = TP.mulberry32(5);
        const sim = TP.createSim(plan, {}, rand);
        const ids = [...sim.net.roads.keys()];
        const spot = () => {
          const seg = ids[Math.floor(rand() * ids.length)];
          return { seg, d: sim.net.roads.get(seg).len * (0.3 + rand() * 0.4), side: rand() < 0.5 ? 1 : -1 };
        };
        let clashes = 0;
        for (let i = 0; i < 4800; i++) {
          if (i % 7 === 0) {
            const a = spot();
            const b = spot();
            if (a.seg !== b.seg) sim.send(rand() < 0.85 ? 'car' : 'hauler', a, b);
          }
          sim.step(0.05);
          if (i % 10) continue;
          const at = [...sim.vehicles].map((v) => sim.posOf(v, {}));
          for (let j = 0; j < at.length; j++) for (let k = j + 1; k < at.length; k++) if (Math.hypot(at[j].x - at[k].x, at[j].y - at[k].y) < 4) clashes++;
        }
        out.push({ lanes, clashes, arrived: sim.stats.arrived });
      }
      return out;
    });
    console.log('roundabouts:', JSON.stringify(rings));
    for (const r of rings) check(r.clashes <= 20 && r.arrived > 350, `roundabouts should flow without cars clipping: ${JSON.stringify(r)}`);

    // ---- Layouts nobody would build in real life are refused, with a reason.
    const rules = await T(() => {
      const TP = window.WorkGames.throughput;
      const env = { ground: () => 'land', blocked: () => null };
      const street = { f: 1, r: 1 };
      const out = {};
      let plan;
      const lay = (x1, y1, x2, y2, S = street, lv = 0) => {
        const from = TP.snap(plan, x1, y1, lv);
        const to = TP.snap(plan, x2, y2, lv);
        const [c1, c2] = TP.autoCurve(plan, from, to, S, true);
        const road = TP.addRoad(plan, { from, to, c1, c2, lv, ...S }, env);
        if (!road.why) plan = road.plan;
        return road.why || 'ok';
      };
      const fresh = () => {
        plan = TP.newPlan();
        lay(-300, 0, 300, 0);
        return lay(0, -200, 0, 200);
      };
      const round = () => TP.setControl(plan, TP.snap(plan, 0, 0, 0).node, 'round', env).why || 'ok';
      out.crossroads = fresh();
      out.roundabout = round();
      out.nextDoor = lay(60, -200, 60, 200); // a second crossroads right beside it
      out.sharp = lay(0, 0, 200, 60);
      out.beside = lay(120, 18, 280, 18); // a street with no gap to its neighbour
      fresh();
      out.near = lay(84, -200, 84, 200);
      out.squeezed = round(); // room for two crossroads, not for a roundabout as well
      return out;
    });
    console.log('rules:', JSON.stringify(rules));
    check(rules.crossroads === 'ok' && rules.roundabout === 'ok' && rules.near === 'ok', 'an ordinary crossroads and roundabout should be allowed');
    for (const k of ['nextDoor', 'sharp', 'beside', 'squeezed']) check(/^(Too (close|sharp)|Not enough room)/.test(rules[k]), `"${k}" should be refused, got "${rules[k]}"`);

    // ---- Dropping the quality mid-game must not stop the drawing.
    const drawn = await T(async () => {
      const { perf, view } = window.__throughput;
      const frames = async (n) => {
        for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
      };
      await frames(4);
      for (const level of [3, 1, 2, 1, 3]) {
        perf.reset(level);
        await frames(2);
      }
      const from = view.stats.frames;
      await frames(4);
      perf.reset(1);
      return view.stats.frames - from;
    });
    check(drawn >= 3, `the town should keep being drawn after a change of quality, got ${drawn} frames`);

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
      for (let i = 0; i < 4000 && !city.over; i++) {
        city.meter = 1; // as if the queues never cleared
        city.step(0.05);
      }
    });
    await page.waitForSelector(`${overlay} >> text=/trips/i`);
    await sleep(400);
    await shot('over');
    check(await page.evaluate(() => document.querySelector('.tp-banner').hidden), 'the gridlock warning should be gone once the run is over');
    check(await T(() => Object.keys(localStorage).some((k) => /throughput/.test(k) && /best/i.test(k + localStorage[k]))), 'the score should be kept as a best');
    check(await T(() => window.__throughput.city.over), 'a gridlock bar that stays full should end the run');
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
