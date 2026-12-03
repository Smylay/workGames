// Launch Lab flight controls: WASD steering, the jetpack on Shift, and the slingshot drone
// (click the dummy to fling it a boost; its chest target is a bullseye; clicking off it misses).
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

run(
  'll-controls',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForFunction(() => window.__launchLab);
    const L = (fn, arg) => page.evaluate(fn, arg);

    // ---- Steering physics, from the same start with each key held for half a second.
    const start = { x: 900, y: 300, vx: 600, vy: 0 };
    const fly = (steer) => L(([s, st]) => window.__launchLab.probe(s, [], 0.5, { steer: st }), [start, steer]);
    const none = await fly(null);
    const up = await fly({ x: 0, y: 1 });
    const down = await fly({ x: 0, y: -1 });
    const fwd = await fly({ x: 1, y: 0 });
    const back = await fly({ x: -1, y: 0 });
    console.log(`after 0.5 s with no key: x ${none.x} y ${none.y} | W y ${up.y} | S y ${down.y} | D x ${fwd.x} | A x ${back.x}`);
    assert(up.y > none.y + 25 && down.y < none.y - 60, 'W should lift and S should dive');
    assert(fwd.x > none.x + 20 && back.x < none.x - 35, 'D should push ahead and A should hold back');
    // Steering is a drift on top of the flight: it never adds speed, so it can't become an engine.
    for (const r of [up, down, fwd, back]) assert(r.vx === none.vx && r.vy === none.vy, 'steering should not change the dummy\'s momentum');
    // W and D are a bounded lean: holding them for 2 s still only shifts the dummy ~90 / ~110 px.
    const high = { x: 900, y: 3000, vx: 600, vy: 900 };
    const long = (steer) => L(([s, st]) => window.__launchLab.probe(s, [], 2, { steer: st }), [high, steer]);
    const [still, upLong, fwdLong] = [await long(null), await long({ x: 0, y: 1 }), await long({ x: 1, y: 0 })];
    console.log(`holding W for 2 s: +${upLong.y - still.y} px | holding D for 2 s: +${fwdLong.x - still.x} px`);
    assert(upLong.y - still.y <= 92 && fwdLong.x - still.x <= 112, 'holding W or D should not keep adding height or distance');

    // ---- A real launch: keys and mouse through the page.
    await L(() => {
      const s = window.__launchLab.save;
      s.levels = { cannon: 4, aero: 3, boost: 6, bounce: 2, jetpack: 2, shield: 6, luck: 0 }; // the cage stops hazards eating pellets
      s.runs = 0; // first runs show the controls tip
    });
    await page.locator('.kit-btn', { hasText: 'Launch' }).click();
    await sleep(300);
    await page.waitForFunction(() => Math.abs(window.__launchLab.aimAngle - 0.8) < 0.06, null, { timeout: 8000, polling: 5 });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__launchLab.power > 0.95, null, { timeout: 8000, polling: 5 });
    await page.keyboard.press('Space');
    await sleep(500);
    assert((await L(() => window.__launchLab.state)) === 'flying', 'the dummy should be flying');

    // W steers now; the jetpack is on Shift only.
    const fuel0 = await L(() => window.__launchLab.fuel);
    await page.keyboard.down('KeyW');
    await sleep(300);
    await page.keyboard.up('KeyW');
    const fuel1 = await L(() => window.__launchLab.fuel);
    await page.keyboard.down('ShiftLeft');
    await sleep(300);
    await page.keyboard.up('ShiftLeft');
    const fuel2 = await L(() => window.__launchLab.fuel);
    console.log(`jetpack fuel: ${fuel0.toFixed(2)} → after W ${fuel1.toFixed(2)} → after Shift ${fuel2.toFixed(2)}`);
    assert(fuel1 === fuel0 && fuel2 < fuel1 - 0.15, 'W should not burn fuel; Shift should');

    // Aim at the chest: the crosshair turns red over the target.
    const chest = await L(() => window.__launchLab.clientAtDummy(0, 0));
    await page.mouse.move(chest.x, chest.y);
    await sleep(30);
    await shot('aim-on-dummy');

    // Bullseye, clicked exactly on the target (dispatched in the page so the dummy can't move first).
    const click = (dx, dy) =>
      L(([x, y]) => {
        const L = window.__launchLab;
        const p = L.clientAtDummy(x, y);
        document.querySelector('.kit-canvas').dispatchEvent(new PointerEvent('pointerdown', { clientX: p.x, clientY: p.y, bubbles: true }));
        return { left: L.boostsLeft, pellets: L.pellets.map((pl) => ({ hit: pl.hit, bullseye: pl.bullseye })) };
      }, [dx, dy]);
    const shots = [];
    const fire = async (label, dx, dy) => {
      const before = await L(() => ({ vy: window.__launchLab.dummy.vy, left: window.__launchLab.boostsLeft }));
      const after = await click(dx, dy);
      const pellet = after.pellets[after.pellets.length - 1];
      await sleep(70);
      if (label === 'bullseye') await shot('pellet-in-flight');
      await page.waitForFunction(() => !window.__launchLab.pellets.some((p) => !p.done), null, { timeout: 3000 });
      await sleep(60);
      const callouts = await L(() => window.__launchLab.floaters);
      const vy = await L(() => window.__launchLab.dummy.vy);
      shots.push(label);
      console.log(`${label}: pellets ${before.left} → ${after.left} | hit ${pellet.hit} bullseye ${pellet.bullseye} | vy ${Math.round(before.vy)} → ${Math.round(vy)} | callouts ${callouts.join(', ')}`);
      return { pellet, callouts, used: before.left - after.left, dvy: vy - before.vy };
    };
    const bull = await fire('bullseye', 0, 0);
    assert(bull.used === 1 && bull.pellet.bullseye && bull.callouts.includes('BULLSEYE!'), 'a click on the chest target should be a bullseye');
    await sleep(400);
    const body = await fire('hit on the head', 2, -20);
    assert(body.pellet.hit && !body.pellet.bullseye && body.callouts.includes('BOOST!'), 'a click on the head should be a plain hit');
    await sleep(400);
    const miss = await fire('miss', 70, 40);
    assert(miss.used === 1 && !miss.pellet.hit && miss.callouts.includes('MISS'), 'a click well off the dummy should miss and still use a pellet');

    // A real mouse click (with Playwright's own timing) near the middle of the body still hits.
    await sleep(300);
    const before = await L(() => window.__launchLab.boostsLeft);
    const near = await L(() => window.__launchLab.clientAtDummy(4, 6));
    await page.mouse.click(near.x, near.y);
    await sleep(350);
    const real = await L(() => ({ left: window.__launchLab.boostsLeft, callouts: window.__launchLab.floaters }));
    console.log(`real click: pellets ${before} → ${real.left} | callouts ${real.callouts.join(', ')}`);
    assert(real.left === before - 1 && real.callouts.some((c) => c === 'BOOST!' || c === 'BULLSEYE!'), 'a real click on the dummy should boost it');

    // Out of pellets: clicks do nothing.
    await L(() => {
      const c = document.querySelector('.kit-canvas');
      const p = window.__launchLab.clientAtDummy(0, 0);
      for (let i = 0; i < 3; i++) c.dispatchEvent(new PointerEvent('pointerdown', { clientX: p.x, clientY: p.y, bubbles: true }));
    });
    assert((await L(() => window.__launchLab.boostsLeft)) === 0, 'pellets should not go below zero');

    // Rare boosters ahead: beams on screen and an arrow for the one past the right edge.
    await L(() => {
      const L = window.__launchLab;
      const d = L.dummy;
      // Bring it down near the ground, with time for the camera to follow before the boosters.
      Object.assign(d, { y: 260, vy: 380, vx: 800, rolling: false });
      L.objects.push({ kind: 'geyser', x: d.x + 700, y: 0, w: 80, rare: true }, { kind: 'ramp', x: d.x + 950, y: 0, w: 80, rare: true }, { kind: 'relay', x: d.x + 2000, y: 0, w: 80, rare: true });
    });
    await page.keyboard.down('KeyS');
    await sleep(650);
    await shot('rare-boosters-and-dive');
    await page.keyboard.up('KeyS');
    await sleep(500);
    await shot('rare-boosters-after');
    await page.waitForSelector('.kit-overlay:not([hidden]) .ll-shop', { timeout: 120000 });
    console.log('run ended:', await page.locator('.kit-overlay:not([hidden]) .kit-title').innerText());
  },
  { query: '?debug' },
);
