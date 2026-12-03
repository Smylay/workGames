// Contrail: menus, the base screen, flight controls, every contract type and boss on the
// debug autopilot, death and reputation, and the mid-sortie quit rule.
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const C = (page, fn, arg) => page.evaluate(fn, arg);

run(
  'contrail',
  async (page, { shot }) => {
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(() => (location.hash = '/play/contrail'));
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    await sleep(600);
    await shot('title');
    assert((await page.locator('.kit-title').innerText()) === 'Contrail', 'title screen');

    // How to fly, then back.
    await page.getByRole('button', { name: 'How to fly' }).click();
    assert(await page.getByText('Fire missile or special').isVisible() && (await page.getByText('Rudder: yaw left / right').isVisible()), 'controls list');
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    // New run: only the Wren is unlocked at first.
    await page.getByRole('button', { name: 'New run' }).click();
    assert(await page.locator('[data-airframe="wren"]').isEnabled(), 'wren available');
    assert(await page.locator('[data-airframe="nightjar"]').isDisabled(), 'nightjar locked');
    await shot('airframes');
    await page.locator('[data-airframe="wren"]').click();
    await page.waitForSelector('.ct-base:not([hidden])');
    await sleep(400);
    await shot('base');
    assert((await page.locator('.ct-card').count()) === 3, 'three contracts on the board');
    assert(await page.getByRole('button', { name: /Hire/ }).isDisabled(), 'cannot afford a wingman with 500 cr');

    // Buy a part: credits go down and the part shows as owned.
    const before = await C(page, () => window.__contrail.run.credits);
    const buy = page.locator('.ct-hangar .ct-row button:not([disabled])', { hasText: 'cr' }).first();
    await buy.click();
    const after = await C(page, () => ({ credits: window.__contrail.run.credits, mods: Object.keys(window.__contrail.run.mods).length }));
    assert(after.credits < before && after.mods === 1, `bought a part (${before} → ${after.credits})`);

    // Brief and launch a contract.
    await page.locator('.ct-card').first().click();
    await page.getByRole('button', { name: 'Launch' }).click();
    await page.waitForFunction(() => window.__contrail.state === 'flying');
    await sleep(1200);
    await shot('flight');
    const saved = await C(page, () => JSON.parse(localStorage.getItem('workgames:game:contrail:run')).inSortie);
    assert(saved === true, 'the run is marked as mid-sortie while flying');

    // Controls: S pulls up by default, Q/E and the mouse roll (and stay rolled), A/D yaw,
    // Shift/B move a throttle that holds.
    const level = () =>
      C(page, () => {
        const P = window.__contrail.player;
        P.quat.set(0, 0, 0, 1);
        P.pitchRate = P.rollRate = P.yawRate = 0;
        P.pos.y = Math.max(P.pos.y, 1500);
      });
    const rightWingY = () => C(page, () => { const P = window.__contrail.player; return P.fwd.clone().cross(P.up).y; });
    const y0 = await C(page, () => window.__contrail.player.pos.y);
    await page.keyboard.down('KeyS');
    await sleep(1200);
    await page.keyboard.up('KeyS');
    const y1 = await C(page, () => window.__contrail.player.pos.y);
    assert(y1 > y0 + 20, `S climbs (${y0.toFixed(0)} → ${y1.toFixed(0)})`);
    await level();
    // (Headless software rendering runs slower than real time, so check direction, not angle.)
    await page.keyboard.down('KeyE');
    await sleep(900);
    await page.keyboard.up('KeyE');
    const bank1 = await rightWingY();
    assert(bank1 < -0.2, `E rolls right (right wing y ${bank1.toFixed(2)})`);
    await sleep(1000);
    const bank2 = await rightWingY();
    assert(bank2 < bank1 + 0.05, `nothing levels the wings (right wing y ${bank1.toFixed(2)} → ${bank2.toFixed(2)})`);
    await level();
    // D is the rudder: the nose swings right (towards -x) and the wings stay level.
    await page.keyboard.down('KeyD');
    await sleep(900);
    await page.keyboard.up('KeyD');
    const yawed = await C(page, () => { const P = window.__contrail.player; return { x: P.fwd.x, wing: P.fwd.clone().cross(P.up).y }; });
    assert(yawed.x < -0.05 && Math.abs(yawed.wing) < 0.1, `D yaws right with level wings (${JSON.stringify(yawed)})`);
    await level();
    // Mouse: clicking the view captures the pointer, and moving it right rolls right.
    // (Headless Chromium's own mouse moves arrive as cancelling pairs, so send the movement directly.)
    const view = await page.locator('.ct-canvas').boundingBox();
    await page.mouse.click(view.x + view.width / 2, view.y + view.height / 2);
    await page.waitForFunction(() => document.pointerLockElement === document.querySelector('.ct-canvas'));
    await level();
    await C(page, async () => {
      const c = document.querySelector('.ct-canvas');
      for (let i = 0; i < 45; i++) {
        c.dispatchEvent(new MouseEvent('mousemove', { movementX: 12, bubbles: true }));
        await new Promise((r) => setTimeout(r, 16));
      }
    });
    const bank3 = await rightWingY();
    assert(bank3 < -0.2, `moving the mouse right rolls right (right wing y ${bank3.toFixed(2)})`);
    await level();
    const t0 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed }));
    // Hold the real key but step the simulation a fixed time, so a slow headless frame rate can't matter.
    const hold = async (code, seconds) => {
      await page.keyboard.down(code);
      await C(page, (s) => window.__contrail.simulate(s, { auto: false, god: true }), seconds);
      await page.keyboard.up(code);
    };
    await hold('ShiftLeft', 1.5);
    await C(page, () => window.__contrail.simulate(0.5, { auto: false, god: true }));
    const t1 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed, boosting: window.__contrail.player.boosting }));
    assert(t1.throttle > t0.throttle + 0.2, `Shift opens the throttle (${t0.throttle.toFixed(2)} → ${t1.throttle.toFixed(2)})`);
    assert(t1.speed > t0.speed + 20 && t1.boosting, `afterburner holds after letting go (${t0.speed.toFixed(0)} → ${t1.speed.toFixed(0)}, boosting ${t1.boosting})`);
    await shot('afterburner');
    await hold('KeyB', 1.2);
    const t2 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed }));
    assert(t2.throttle < t1.throttle - 0.4 && t2.speed < t1.speed - 30, `B closes the throttle and brakes (${t1.throttle.toFixed(2)} → ${t2.throttle.toFixed(2)}, ${t1.speed.toFixed(0)} → ${t2.speed.toFixed(0)})`);
    await level();
    await page.keyboard.press('KeyR');
    assert((await C(page, () => window.__contrail.player.weapon)) === 'sp', 'R selects the special');
    await page.keyboard.press('KeyR');
    const flares = await C(page, () => window.__contrail.player.flares);
    await page.keyboard.press('KeyF');
    assert((await C(page, () => window.__contrail.player.flares)) === flares - 1, 'F drops flares');
    const m0 = await C(page, () => window.__contrail.player.missiles);
    await page.keyboard.press('Space');
    await sleep(200);
    assert((await C(page, () => window.__contrail.player.missiles)) === m0 - 1, 'Space fires a missile');
    // (Escort contracts start with an empty sky, so give the first wave time to arrive.)
    await C(page, () => window.__contrail.simulate(12, { auto: false, god: true }));
    await page.keyboard.press('KeyT');
    assert(await C(page, () => !!window.__contrail.player.target), 'T picks a target');
    // Right click changes target and doesn't fire.
    const rc = await C(page, () => {
      const A = window.__contrail;
      A.player.target = null;
      return A.player.missiles;
    });
    const box = await page.locator('.ct-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await sleep(100);
    const rc2 = await C(page, () => ({ target: !!window.__contrail.player.target, missiles: window.__contrail.player.missiles }));
    assert(rc2.target && rc2.missiles === rc, `right click picks a target without firing (${JSON.stringify(rc2)})`);
    await page.keyboard.press('KeyP');
    assert((await C(page, () => window.__contrail.state)) === 'paused', 'P pauses');
    assert(await C(page, () => !document.pointerLockElement), 'pausing released the mouse');
    await shot('paused');
    await page.keyboard.press('Escape');
    assert((await C(page, () => window.__contrail.state)) === 'flying', 'Esc resumes');

    // Hard turns bleed speed; afterburner about holds it. (A 4 s level turn at full pull.)
    const bleed = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const turn = (throttle) => {
        P.quat.setFromAxisAngle(P.fwd.clone().set(0, 0, 1), Math.PI / 2);
        P.pos.y = 2500;
        P.speed = 255;
        P.throttle = throttle;
        P.boost = 1;
        P.pitchRate = P.rollRate = P.yawRate = 0;
        A.stick = { pitch: 1 };
        A.simulate(4, { auto: false, god: true });
        A.stick = null;
        return P.speed / 255;
      };
      return { cruise: turn(0.7), burner: turn(1) };
    });
    assert(bleed.cruise < 0.85 && bleed.cruise > 0.6, `a hard turn at cruise bleeds speed (${bleed.cruise.toFixed(2)})`);
    assert(bleed.burner > 0.95, `afterburner holds speed in a hard turn (${bleed.burner.toFixed(2)})`);

    // A missile from the side: a hard 1.8 s break at 500 m beats it, but only because missiles
    // turn worse against a hard-turning player (the same break with that switched off is hit).
    const breakVs = (evade) =>
      C(
        page,
        (evade) => {
          const A = window.__contrail;
          const P = A.player;
          P.pos.set(0, 2000, 0);
          P.quat.set(0, 0, 0, 1);
          P.speed = 255;
          P.throttle = 0.7;
          P.pitchRate = P.rollRate = P.yawRate = 0;
          for (const m of A.missiles) m.life = 0;
          A.simulate(2 / 60, { auto: false, god: true });
          const m = A.missiles[A.shootAtPlayer([1800, 1960, 0], 'enemy', evade === null ? {} : { evade }) - 1];
          let t = null;
          let L = null;
          for (let i = 0; i < 700 && !m.dead && A.state === 'flying'; i++) {
            const rel = m.pos.clone().sub(P.pos);
            if (t === null && rel.length() < 500) {
              t = 0;
              L = rel.addScaledVector(P.fwd, -rel.dot(P.fwd)).negate().normalize(); // away from it
            }
            let stick = {};
            if (t !== null && t < 1.8) {
              const want = L.clone().addScaledVector(P.fwd, -L.dot(P.fwd)).normalize();
              const ang = Math.acos(Math.max(-1, Math.min(1, P.up.dot(want))));
              const sgn = Math.sign(P.fwd.dot(P.up.clone().cross(want))) || 1;
              stick = { roll: Math.max(-1, Math.min(1, sgn * ang * 2.5)), pitch: ang < 0.6 ? 1 : 0 };
            }
            if (t !== null) t += 1 / 60;
            A.stick = stick;
            A.simulate(1 / 60, { auto: false, god: true });
          }
          A.stick = null;
          return m.pos.distanceTo(P.pos) < P.radius + 25;
        },
        evade,
      );
    assert((await breakVs(0)) === true, 'without the hard-turn rule, the break is hit');
    assert((await breakVs(null)) === false, 'with it, the same break makes the missile miss');

    // Fly it out on autopilot, then take the reward and land back at base.
    const result = await C(page, () => window.__contrail.simulate(240, { auto: true, god: true }));
    assert(result.status === 'won', `contract won on autopilot (${JSON.stringify(result)})`);
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('results');
    await page.getByRole('button', { name: 'Choose a reward' }).click();
    await shot('reward');
    await page.locator('[data-mod]').first().click();
    await page.waitForSelector('.ct-base:not([hidden])');
    const step = await C(page, () => ({ step: window.__contrail.run.step, saved: JSON.parse(localStorage.getItem('workgames:game:contrail:run')).step }));
    assert(step.step === 1 && step.saved === 1, `on to contract 2 (${JSON.stringify(step)})`);

    // Every contract type and boss, on autopilot with god mode.
    const types = [
      ['sweep', 3],
      ['intercept', 3],
      ['strike', 3],
      ['escort', 2],
      ['shipping', 3],
      ['bounty', 3],
      ['leviathan', 3],
      ['bastion', 3],
      ['wraith', 3],
    ];
    for (const [type, threat] of types) {
      const out = await C(
        page,
        ({ type, threat }) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('wren');
          A.run.act = type === 'bastion' ? 1 : type === 'wraith' ? 2 : 0;
          A.run.hp = 100;
          A.fly(type, threat);
          const start = { units: A.units.length, targets: A.units.filter((u) => u.isTarget).length };
          const r = A.simulate(300, { auto: true, god: true });
          return { ...r, ...start, objective: A.sortie.objective().join(' | ') };
        },
        { type, threat },
      );
      console.log(`  ${type} ${threat}: ${out.status} in ${Math.round(out.time)}s, ${out.kills} kills · ${out.objective}`);
      assert(out.targets > 0 || type === 'escort', `${type} has objectives`);
      assert(out.status === 'won', `${type} won on autopilot`);
      if (type === 'leviathan' || type === 'bastion') {
        // Show the boss mid-fight in a fresh sortie.
        await C(page, (type) => {
          const A = window.__contrail;
          A.fly(type, 3);
          A.simulate(type === 'leviathan' ? 14 : 30, { auto: true, god: true });
        }, type);
        await sleep(600);
        await shot(type);
        await C(page, () => window.__contrail.press('Escape'));
        await page.getByRole('button', { name: 'Abort contract' }).click();
      }
    }

    // Death ends the run and pays reputation.
    const rep0 = await C(page, () => window.__contrail.meta.rep);
    await C(page, () => {
      const A = window.__contrail;
      if (!A.run) A.newRun('wren');
      A.run.earned = 5000;
      A.fly('sweep', 3);
      A.player.hp = 1;
    });
    for (let i = 0; i < 30 && (await C(page, () => window.__contrail.state)) === 'flying'; i++) {
      await C(page, () => window.__contrail.simulate(5, { auto: false }));
    }
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('run-over');
    const dead = await C(page, () => ({ run: window.__contrail.run, rep: window.__contrail.meta.rep, stored: localStorage.getItem('workgames:game:contrail:run') }));
    assert(dead.run === null && dead.stored === null, 'the run is gone after being shot down');
    assert(dead.rep >= rep0 + 50, `reputation earned (${rep0} → ${dead.rep})`);

    // Quitting mid-sortie counts as a failed contract next time.
    await page.getByRole('button', { name: 'New run' }).click();
    await page.locator('[data-airframe="wren"]').click();
    await page.waitForSelector('.ct-base:not([hidden])');
    await page.locator('.ct-card').first().click();
    await page.getByRole('button', { name: 'Launch' }).click();
    await page.waitForFunction(() => window.__contrail.state === 'flying');
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    assert(await C(page, () => !window.__contrail), 'debug hook removed on exit');
    await page.evaluate(() => (location.hash = '/play/contrail'));
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    await page.waitForSelector('.kit-toast');
    const back = await C(page, () => window.__contrail.run);
    assert(back.step === 1 && back.inSortie === false, `abandoned contract counted (${back.step})`);
    await page.getByRole('button', { name: /Continue/ }).click();
    await page.waitForSelector('.ct-base:not([hidden])');

    // Narrow window: the base screen stacks into one column.
    await page.setViewportSize({ width: 760, height: 620 });
    await sleep(400);
    await shot('base-narrow');
    const overflow = await C(page, () => document.querySelector('.ct-base').scrollWidth > document.querySelector('.ct-base').clientWidth + 1);
    assert(!overflow, 'no sideways scrolling on the base screen');
  },
  { query: '?debug', args: GPU_ARGS },
);
