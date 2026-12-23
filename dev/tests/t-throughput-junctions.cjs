// Throughput: whole junctions built from the same pieces the road tool lays: a roundabout over a
// motorway, a cloverleaf, a four-level stack, a ring of roundabouts and a corkscrew ramp. Nothing may
// be refused, every way through must be drivable, and a car sent each way must come out.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const STREET = { f: 1, r: 1 };
const RING = { f: 2, r: 0 };
const SLIP = { f: 1, r: 0, mw: 1 };
const MWAY = { f: 2, r: 2, mw: 1 };
const on = (r, deg, lv) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r, lv];
/** Slip roads one after another through some points. */
const through = (...pts) => pts.slice(1).map((p, i) => ['smooth', SLIP, pts[i], p]);
const spokes = [0, 1, 2, 3, 4].map((i) => -90 + i * 72);

// name, how many ways through, the pieces [shape, lanes, from, to] with points as [x, y, height], and where to look from.
const JUNCTIONS = [
  [
    'motorway-roundabout',
    12,
    [
      ['straight', MWAY, [-560, 0], [560, 0]],
      ['circle', RING, [0, 0, 1], [100, 0, 1]],
      ['straight', STREET, [0, -330], on(100, -90, 1)],
      ['straight', STREET, [0, 330], on(100, 90, 1)],
      ['smooth', SLIP, [-430, 0], on(100, -140, 1)],
      ['smooth', SLIP, on(100, -40, 1), [430, 0]],
      ['smooth', SLIP, [430, 0], on(100, 40, 1)],
      ['smooth', SLIP, on(100, 140, 1), [-430, 0]],
    ],
    { span: 760, yaw: -14, pitch: 45 },
  ],
  [
    'cloverleaf',
    12,
    [
      ['straight', MWAY, [-900, 0], [900, 0]],
      ['straight', MWAY, [0, -900, 1], [0, 900, 1]],
      ['arc', SLIP, [90, -14], [14, -90, 1]],
      ['arc', SLIP, [-14, -90, 1], [-90, -14]],
      ['arc', SLIP, [-90, 14], [-14, 90, 1]],
      ['arc', SLIP, [14, 90, 1], [90, 14]],
      ['smooth', SLIP, [-520, 0], [0, -520, 1]],
      ['smooth', SLIP, [0, -560, 1], [560, 0]],
      ['smooth', SLIP, [520, 0], [0, 520, 1]],
      ['smooth', SLIP, [0, 560, 1], [-560, 0]],
    ],
    { span: 1150, yaw: -14, pitch: 52 },
  ],
  [
    'stack',
    12,
    [
      ['straight', MWAY, [-1100, 0], [1100, 0]],
      ['straight', MWAY, [0, -1100, 1], [0, 1100, 1]],
      ...through([-520, 0], [0, -520, 1]),
      ...through([0, -700, 1], [700, 0]),
      ...through([520, 0], [0, 520, 1]),
      ...through([0, 700, 1], [-700, 0]),
      ...through([-880, 0], [-420, -70, 1.6], [-60, -20, 2], [90, 300, 2], [80, 560, 1.7], [0, 900, 1]),
      ...through([880, 0], [480, 70, 1.6], [60, 20, 3], [-90, -300, 3], [-80, -640, 2], [0, -960, 1]),
    ],
    { span: 1000, yaw: -20, pitch: 38 },
  ],
  [
    'ring-of-roundabouts',
    20,
    [['circle', STREET, [0, 0], [150, 0]], ...spokes.map((a) => ['straight', STREET, on(400, a), on(150, a)]), ...spokes.map((a) => ['round', on(150, a)])],
    { span: 760, yaw: 0, pitch: 60 },
  ],
  [
    'corkscrew',
    4, // up, down, and each way along the road underneath
    [
      ['straight', STREET, [-140, 80], [0, 80]],
      ['arc', STREET, [0, 80], [0, -80, 1]],
      ['arc', STREET, [0, -80, 1], [0, 80, 2]],
      ['arc', STREET, [0, 80, 2], [0, -80, 3]],
      ['straight', STREET, [0, -80, 3], [-300, -80, 3]],
      ['straight', STREET, [-200, -300], [-200, 300]],
    ],
    { x: -60, span: 520, yaw: 24, pitch: 38 },
  ],
];

run(
  'throughput-junctions',
  async (page, { shot }) => {
    page.setDefaultTimeout(30000);
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.locator('.kit-overlay:not([hidden]) button', { hasText: 'Start building' }).click();
    await page.waitForSelector('.tp-coach:not([hidden])');
    await page.locator('.tp-coach button').click();
    // Level, dry, empty land and plenty of money.
    await page.evaluate(() => {
      const G = window.__throughput;
      const TP = window.WorkGames.throughput;
      const { land } = G.city;
      G.perf.reset(1);
      G.setSpeed(0);
      for (const k of ['hill', 'over', 'under']) land[k] = () => 0;
      land.water = () => 200;
      TP.useLand(land);
      G.city.granted = 1e8;
      G.city.places.length = 0;
      G.city.bounds = { ...TP.FULL };
      G.city.edit({ plan: TP.newPlan() });
    });
    // A road that crosses the same old road three times makes three junctions. The second used to crash.
    const weave = await page.evaluate(() => {
      const TP = window.WorkGames.throughput;
      const { env } = window.__throughput.city;
      const S = { f: 1, r: 1 };
      const at = (x, y) => ({ x, y });
      const old = TP.layShape(TP.newPlan(), { shape: 'straight', S, from: at(-600, 0), to: at(600, 0) }, env).plan;
      const r = TP.addRoad(old, { from: at(-350, -250), to: at(350, 250), c1: at(0, 1200), c2: at(0, -1200), ...S }, env);
      return r.why || [...TP.buildNetwork(r.plan).nodes.values()].filter((n) => n.arms.length === 4).length;
    });
    check(weave === 3, `weaving across a road should make three junctions, got ${weave}`);
    for (const [name, want, steps, view] of JUNCTIONS) {
      const got = await page.evaluate(
        ([steps, view]) => {
          const G = window.__throughput;
          const TP = window.WorkGames.throughput;
          const { city } = G;
          let plan = TP.newPlan();
          const refused = [];
          for (const [shape, S, from, to] of steps) {
            const spot = ([x, y, l = 0]) => ({ ...TP.snap(plan, x, y, l, 12, 'none'), lv: l || undefined });
            const r = shape === 'round' ? TP.setControl(plan, spot(S).node, 'round', city.env) : TP.layShape(plan, { shape, S, from: shape === 'circle' ? { x: from[0], y: from[1] } : spot(from), to: spot(to), level: from[2] || 0 }, city.env);
            if (r.why) refused.push(`${shape} ${from} to ${to}: ${r.why}`);
            else plan = r.plan;
          }
          const why = city.edit({ plan });
          if (why) refused.push(why);
          const { sim } = city;
          const count = () => [...sim.vehicles].length;
          const ends = [...sim.net.nodes.values()].filter((n) => n.type === 'end');
          const ways = [];
          for (const p of ends) for (const q of ends) if (p !== q && sim.reachable({ node: p.id }, { node: q.id })) ways.push([p.id, q.id]);
          let sent = 0;
          const go = (kind, [p, q], n) => {
            for (let tries = 0; tries < 80; tries++) {
              const v = sim.send(kind, { node: p }, { node: q }, { paint: n * 991 });
              sim.step(0.1);
              if (typeof v === 'object') return (sent += 1);
            }
            return 0;
          };
          ways.forEach((w, n) => go('car', w, n));
          const drove = sent;
          for (let i = 0; i < 1500 && count(); i++) sim.step(0.1);
          const left = count();
          for (let i = 0; i < 36 && ways.length; i++) go(i % 6 ? 'car' : 'hauler', ways[(i * 7) % ways.length], i); // some traffic for the picture
          G.view.changed('roads');
          G.tools.look({ x: 0, y: 0, ...view });
          return { refused, roads: Object.keys(plan.s).length, ways: ways.length, drove, left };
        },
        [steps, view],
      );
      console.log(`${name}:`, JSON.stringify(got));
      check(!got.refused.length, `${name}: every piece should be allowed: ${got.refused.join('; ')}`);
      check(got.ways === want && got.drove === want, `${name}: there should be ${want} ways through, got ${got.ways}, and ${got.drove} driven`);
      check(got.left === 0, `${name}: every car should get through, ${got.left} left`);
      await sleep(900);
      await shot(name);
    }
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
