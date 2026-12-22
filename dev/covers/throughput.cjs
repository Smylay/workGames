// Photographs the menu cover for Throughput inside the real game: builds a motorway junction with two
// raised roundabouts, lets a town grow round it, fills it with traffic and takes the picture at dusk.
// Development only.
//
//   node dev/covers/throughput.cjs out/        writes out/throughput.png
//   node dev/covers/throughput.cjs out/ 960 540
//
// Then turn it into the 1920x1080 WebP file the menu uses, for example with Pillow (quality 84).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', W = 1920, H = 1080] = process.argv.slice(2);
const SITE = { seed: 24, x: 0, y: -100 }; // a spot where the building rules allow all of this
const EYE = { x: SITE.x + 4, y: SITE.y - 18, span: 430, pitch: 31, yaw: -8 };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/throughput`);
  await page.waitForSelector('.kit-overlay:not([hidden]) .tp-map');
  const made = await page.evaluate(([EYE, SITE]) => {
    const G = window.__throughput;
    const TP = window.WorkGames.throughput;
    const rand = TP.mulberry32(3);
    G.perf.tick = () => {}; // no dropping the quality part way through
    G.perf.reset(0);
    // A town in a hurry.
    Object.assign(TP.RULES, { popEvery: () => 14, places: () => 26, drives: 0.9, errands: 1.6 });
    const city = TP.createCity({ map: 'hills', seed: SITE.seed }, G.hooks);
    G.open(city);
    G.enter(city);
    G.setSpeed(0);
    city.granted = 1e8;
    city.bounds = { x: 1100, y: 760 };
    const { x: X, y: Y } = SITE;
    const lay = (from, to, S, lv) => {
      const a = TP.snap(city.plan, X + from[0], Y + from[1], lv);
      const b = TP.snap(city.plan, X + to[0], Y + to[1], lv);
      const [c1, c2] = TP.autoCurve(city.plan, a, b, S);
      const road = TP.addRoad(city.plan, { from: a, to: b, c1, c2, lv, ...S }, city.env);
      const why = road.why || city.edit(road);
      if (why) throw new Error(`${why}: ${from} to ${to}`);
    };
    const run = (S, lv, ...pts) => pts.slice(1).forEach((p, i) => lay(pts[i], p, S, lv));
    run({ f: 2, r: 2, mw: 1 }, 0, [-680, 0], [0, 0], [680, 0]);
    run({ f: 2, r: 2 }, 1, [0, -390], [0, 390]);
    run({ f: 1, r: 0, mw: 1 }, 1, [-520, 0], [0, -112], [520, 0], [0, 112], [-520, 0]);
    for (const id in city.plan.n) {
      const n = city.plan.n[id];
      if (TP.segsAt(city.plan, id).length < 4 || Math.abs(n.x - X) > 20 || Math.abs(Math.abs(n.y - Y) - 112) > 12) continue;
      const why = city.edit(TP.setControl(city.plan, id, 'round', city.env));
      if (why) throw new Error(why);
    }
    const street = { f: 1, r: 1 };
    run(street, 0, [0, -390], [-250, -400], [-430, -340]);
    run(street, 0, [0, -390], [240, -410], [420, -330]);
    run(street, 0, [0, 390], [-250, 385], [-430, 325]);
    run(street, 0, [0, 390], [250, 375], [420, 315]);

    /** Join a new place to the nearest road that will take it. */
    const connect = (p) => {
      const J = city.plan.n[p.join];
      const spots = [];
      for (const id in city.plan.s) {
        const S = city.plan.s[id];
        if (S.free === 'drive' || S.lv || S.mw) continue;
        const pl = TP.curveOf(city.plan, S);
        for (let u = 0; u <= pl.len; u += 14) {
          const q = TP.along(pl, u, {});
          const edge = Math.min(u, pl.len - u);
          spots.push({ d: Math.hypot(q.x - J.x, q.y - J.y) + (edge < 95 && edge > 1 ? 110 : 0), x: q.x, y: q.y });
        }
      }
      spots.sort((a, b) => a.d - b.d);
      for (const lv of [0, 1]) {
        for (const c of spots.slice(0, 60)) {
          const a = TP.snap(city.plan, J.x, J.y, lv);
          const b = TP.snap(city.plan, c.x, c.y, lv);
          if (!a.node || (!b.node && !b.seg)) continue;
          const [c1, c2] = TP.autoCurve(city.plan, a, b);
          const road = TP.addRoad(city.plan, { from: a, to: b, c1, c2, lv, ...street }, city.env);
          if (!road.why && !city.edit(road)) return;
        }
      }
    };
    const calm = () => Object.assign(city, { meter: 0, alarm: 0 });
    let next = 0;
    while (city.clock().day < 2 || city.clock().phase < 0.73) {
      city.step(0.05);
      calm();
      if (city.time < next) continue;
      next = city.time + 3;
      for (const p of city.places) if (!p.linked) connect(p);
    }

    // Rush hour.
    const { sim } = city;
    const near = [...sim.net.roads.values()].filter((R) => {
      const m = R.pl.pts[R.pl.pts.length >> 1];
      return !R.drive && Math.hypot(m.x - EYE.x, m.y - EYE.y) < 620;
    });
    const any = () => near[Math.floor(rand() * near.length)];
    const at = (R) => ({ seg: R.id, d: R.len * (0.25 + rand() * 0.5), side: rand() < 0.5 ? 1 : -1 });
    for (let t = 0; t < 34; t += 0.05) {
      if (rand() < 0.24) {
        const [a, b] = [any(), any()];
        if (a !== b) sim.send(rand() < 0.8 ? 'car' : rand() < 0.5 ? 'van' : 'hauler', at(a), at(b));
      }
      sim.step(0.05);
    }
    // Wait for a moment when no two cars look as if they touch.
    const touching = () => {
      const at = [...sim.vehicles].map((v) => ({ ...sim.posOf(v, {}) })).filter((p) => Math.hypot(p.x - X, p.y - Y) < 330);
      return at.some((p, i) => at.some((q, j) => j > i && Math.hypot(p.x - q.x, p.y - q.y) < 8.5));
    };
    while (city.clock().phase < 0.88 || (touching() && city.clock().phase < 0.93)) (city.step(0.05), calm());
    city.queues = () => []; // no red markers on the picture
    G.select(null);
    Object.assign(G.tools.goal, EYE);
    Object.assign(G.view.eye, EYE);
    return { phase: +city.clock().phase.toFixed(3), clear: !touching(), places: city.places.length, homes: city.homes.length, cars: sim.vehicles.size };
  }, [EYE, SITE]);
  console.log(JSON.stringify(made));
  await page.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, 'throughput.png') });
  await browser.close();
})();
