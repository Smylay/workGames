// Throughput: drawing anything. Heights (a road that climbs and stops in the air, one that goes
// underground, a junction in mid-air, raising and lowering what's there), the shapes (straight,
// arc, circle) and angle snapping, all with the real mouse and keyboard.
// t-throughput-junctions.cjs builds whole junctions from the same pieces and sends traffic through.
const { run, sleep } = require('./harness.cjs');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

run(
  'throughput-build',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    page.setDefaultTimeout(30000);
    await page.evaluate(() => (location.hash = '/play/throughput'));
    await page.locator('.kit-overlay:not([hidden]) button', { hasText: 'Start building' }).click();
    await page.waitForSelector('.tp-coach:not([hidden])');
    // Level, dry, empty land and plenty of money.
    const reset = () =>
      T(() => {
        const G = window.__throughput;
        const TP = window.WorkGames.throughput;
        const { land } = G.city;
        for (const k of ['hill', 'over', 'under']) land[k] = () => 0;
        land.water = () => 200;
        TP.useLand(land);
        G.city.granted = 5e6;
        G.city.places.length = 0;
        const why = G.city.edit({ plan: TP.newPlan() });
        G.setSpeed(0);
        G.tools.look({ x: 0, y: 40, span: 960, yaw: 0, pitch: 62 }); // clear of the panels
        return why;
      });
    await T(() => window.__throughput.perf.reset(1));
    await page.locator('.tp-coach button').click();
    await reset();
    await sleep(400);

    const at = (x, y, z = 0) => T(([a, b, c]) => window.__throughput.view.project(a, b, c), [x, y, z]);
    const move = async (x, y, z) => {
      const p = await at(x, y, z);
      await page.mouse.move(p.x, p.y);
      await sleep(150);
      return page.locator('.tp-quote').textContent();
    };
    const click = async (x, y, z) => {
      const said = await move(x, y, z);
      await page.mouse.down();
      await page.mouse.up();
      await sleep(150);
      return said;
    };
    const key = async (...keys) => {
      for (const k of keys) await page.keyboard.press(k);
      await sleep(60);
    };
    const pick = async (name) => {
      await page.locator('.tp-how .tp-btn', { hasText: name }).click();
      await sleep(60);
    };
    /** Take up the road tool. R would put it down again if it's already in hand. */
    const road = async () => {
      if ((await T(() => window.__throughput.tools.tool)) !== 'road') await key('r');
    };
    const drop = async () => {
      for (let i = 0; i < 4 && (await T(() => !!window.__throughput.tools.from)); i++) await key('Escape');
    };
    /** Every road and point, with the height it has. */
    const plan = () =>
      T(() => {
        const TP = window.WorkGames.throughput;
        const { plan: P, sim } = window.__throughput.city;
        const roads = Object.entries(P.s).map(([id, S]) => ({ id, ...S, len: TP.curveOf(P, S).len }));
        const nodes = [...sim.net.nodes.values()].map((N) => ({ id: N.id, x: N.x, y: N.y, lv: TP.nodeLevel(P, N.id), arms: N.arms.length, type: N.type }));
        return { roads, nodes };
      });
    const near = (list, x, y, lv) => list.filter((n) => Math.hypot(n.x - x, n.y - y) < 12 && (lv == null || Math.abs(n.lv - lv) < 0.05))[0];

    // ---- A road that climbs off the ground and simply stops.
    await road();
    await page.locator('.tp-lanebtn').nth(0).click();
    await click(-300, -80);
    await key('PageUp');
    check((await page.locator('.tp-height b').textContent()) === '+1', 'Page Up should set the height to +1');
    const steep = await move(-200, -80, 14);
    check(/^Too steep\. Make it \d+ m longer/.test(steep), `a ramp that short should be refused with how much longer to make it, got "${steep}"`);
    const ramp = await click(-120, -80, 14);
    console.log('ramp:', ramp);
    check(/90 m, \d+% slope/.test(ramp), `the label should give the length and slope, got "${ramp}"`);
    let P = await plan();
    check(P.roads.length === 1 && near(P.nodes, -300, -80, 0) && near(P.nodes, -120, -80, 1), 'one road should run from the ground to +1 and end there');
    // Higher still, then level.
    await key('PageUp');
    await click(70, -80, 28);
    await click(230, -80, 28);
    P = await plan();
    check(near(P.nodes, 70, -80, 2) && near(P.nodes, 230, -80, 2), 'the next stretch should climb to +2 and the last should stay there');
    await shot('ramp');

    // ---- Another road at +2 joins it in mid-air; one on the ground passes underneath.
    await drop();
    await key('PageUp', 'PageUp', 'PageDown', 'PageDown');
    await click(150, -190, 28);
    await click(150, -80, 28);
    await drop();
    P = await plan();
    const high = near(P.nodes, 150, -80, 2);
    check(high && high.arms === 3, 'a road at +2 should make a junction with the one it meets at +2');
    await key('PageDown', 'PageDown');
    check((await page.locator('.tp-height b').textContent()) === 'Ground', 'Page Down should come back to the ground');
    const under = P.roads.length;
    await click(-20, -190);
    await click(-20, 20);
    await drop();
    P = await plan();
    check(P.roads.length === under + 1, 'a road on the ground should pass under the raised one without joining it');

    // ---- Down into a tunnel, ending underground, with the layer switched to show it.
    await click(-300, 100);
    await key('PageDown');
    check((await T(() => window.__throughput.tools.layer)) === 'below', 'going below ground should show the tunnels');
    console.log('down:', await click(-80, 100, -17));
    console.log('along:', await click(60, 100, -17));
    await shot('underground');
    await drop();
    P = await plan();
    check(near(P.nodes, -80, 100, -1) && near(P.nodes, 60, 100, -1), 'a road should be able to go underground and end there');

    // ---- Raise the end of a road with the buttons beside it, and the height row of a junction.
    await key('r'); // puts the road tool down
    check((await T(() => window.__throughput.tools.tool)) == null, 'R again should put the road tool down');
    await T(() => window.__throughput.tools.setLayer('all'));
    await click(-210, -80, 6);
    await page.waitForSelector('.tp-lift:not([hidden])');
    await sleep(150);
    await shot('ends');
    const lifts = page.locator('.tp-lift:not([hidden])');
    check((await lifts.count()) === 2, 'both ends of a chosen road should have height buttons');
    check(/£[\d,]+ back/.test(await page.locator('.tp-panel').innerText()), 'the card should say what demolishing pays back');
    const clash = await T(() => {
      const box = (e) => e.getBoundingClientRect();
      const knobs = ['c1', 'c2'].map((k) => box(document.querySelector(`.tp-knob[data-k="${k}"]`)));
      return [...document.querySelectorAll('.tp-lift')].map(box).some((p) => knobs.some((q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom));
    });
    check(!clash, 'the height buttons should not cover the handles that bend the road');
    await lifts.filter({ hasText: '+1' }).locator('[aria-label="Lower this end"]').click();
    await sleep(150);
    P = await plan();
    check(near(P.nodes, -120, -80, 1), 'lowering an end should be refused if it makes the next road too steep');
    await lifts.filter({ hasText: 'Ground' }).locator('[aria-label="Raise this end"]').click();
    await sleep(150);
    P = await plan();
    check(near(P.nodes, -300, -80, 1), 'the raise button should lift that end of the road');
    await page.locator('.tp-tool', { hasText: /^Undo$/ }).click();
    await key('Escape');
    await click(150, -80, 28);
    await page.waitForSelector('.tp-heightrow');
    check((await page.locator('.tp-heightrow b').textContent()) === '+2', 'the junction card should say how high it is');
    await shot('junction');
    await key('Escape');

    // ---- Shapes. A straight line at a round angle and length.
    await reset();
    await road();
    await key('PageUp');
    check((await page.locator('.tp-height b').textContent()) === 'Ground', 'the height should be back at the ground');
    await pick('Straight');
    await click(-300, -100);
    await click(-203, -143);
    await drop();
    P = await plan();
    const line = P.roads[0];
    const [a, b] = [line.a, line.b].map((id) => P.nodes.find((n) => n.id === id));
    const turn = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    check(Math.abs(turn / 15 - Math.round(turn / 15)) < 0.01, `snapping should round the angle to 15 degrees, got ${turn}`);
    check(Math.abs(line.len / 10 - Math.round(line.len / 10)) < 0.01, `snapping should round the length to 5 m, got ${line.len / 2}`);
    await click(-300, 60);
    await click(-180, 60);
    const bend = await move(-60, 63);
    check(/ 180°/.test(bend), `carrying straight on should say 180 degrees, got "${bend}"`);
    await key('j');
    const loose = await move(-60, 63);
    check(!/°/.test(loose), 'J should switch snapping off');
    await key('j');
    await drop();

    // An arc: start, the way it sets off, then the end.
    await pick('Arc');
    await click(-60, -40);
    const set = await click(20, -40);
    check(/set off/.test(set), `an arc should first ask which way it sets off, got "${set}"`);
    const arc = await click(40, 60);
    console.log('arc:', arc);
    check(/90° at 50 m/.test(arc), `a quarter turn should say its angle and radius, got "${arc}"`);
    await drop();
    // Straight back from the end of a road there is no circle small enough. This used to hang the game.
    await click(-180, 60);
    const back = await move(-290, 60);
    check(/Too far round|Too sharp|Too close/.test(back), `an arc straight back should be refused, got "${back}"`);
    await drop();

    // A circle, joined by the road whose end it's drawn through.
    await pick('Straight');
    await click(80, 0);
    await click(160, 0);
    await drop();
    await pick('Circle');
    await click(260, 0);
    const ring = await click(163, 3);
    console.log('circle:', ring);
    check(/100 m across/.test(ring), `the label should give the size of the circle, got "${ring}"`);
    await drop();
    await shot('shapes');
    const round = await T(() => {
      const TP = window.WorkGames.throughput;
      const { plan: P2, sim } = window.__throughput.city;
      const N = [...sim.net.nodes.values()].find((n) => Math.hypot(n.x - 160, n.y) < 1);
      const far = [];
      for (const k in P2.s) {
        const { pts } = TP.curveOf(P2, P2.s[k]);
        const d = pts.map((p) => Math.hypot(p.x - 260, p.y));
        if (d.every((q) => Math.abs(q - 100) < 5)) far.push(...d.map((q) => Math.abs(q - 100)));
      }
      return { arms: N.arms.length, off: Math.max(...far), n: far.length };
    });
    check(round.arms === 3, 'the circle should join the road it was drawn through');
    check(round.n > 40 && round.off < 0.2, `the circle should be perfectly round, got ${round.off} off`);
  },
  { viewport: { width: 1100, height: 700 }, query: '?debug' },
);
