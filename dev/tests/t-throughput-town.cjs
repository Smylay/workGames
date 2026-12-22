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
    check(await T(() => Object.keys(localStorage).some((k) => /throughput/.test(k) && /best/i.test(k + localStorage[k]))), 'the score should be kept as a best');
    check(await T(() => window.__throughput.city.over), 'a gridlock bar that stays full should end the run');
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
