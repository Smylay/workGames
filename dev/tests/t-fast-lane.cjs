const { run, sleep } = require('./harness.cjs');

// three.js needs WebGL; headless Chromium only offers it through SwiftShader.
const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

run(
  'fl',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
    await sleep(800);
    await shot('start');

    // 1. The start panel fits: every road and the Drive button are on screen without scrolling.
    const fits = await page.evaluate(() => {
      const drive = [...document.querySelectorAll('.kit-overlay button')].find((b) => b.textContent === 'Drive');
      const r = drive.getBoundingClientRect();
      return { roads: document.querySelectorAll('.fl-map').length, driveBottom: Math.round(r.bottom), height: innerHeight };
    });
    console.log('start panel:', JSON.stringify(fits));
    if (fits.roads !== 5) throw new Error('expected 5 roads, got ' + fits.roads);
    if (fits.driveBottom > fits.height) throw new Error('Drive button is below the fold');

    // 2. Fairness: the autopilot gets through every road on several seeds. It is a weaker
    // driver than a person, so a death here means the traffic made an impassable wall.
    const maps = await page.evaluate(() => window.__fastLane.maps);
    for (const id of maps) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const r = await page.evaluate(
          ([id, seed]) => {
            const F = window.__fastLane;
            F.start(id, { seed, auto: true });
            const t0 = performance.now();
            const res = F.simulate(120);
            res.ms = Math.round(performance.now() - t0);
            res.works = F.works.length;
            return res;
          },
          [id, seed],
        );
        console.log('autopilot', id, 'seed', seed, JSON.stringify(r));
        if (r.state !== 'running') throw new Error(`autopilot crashed on ${id} seed ${seed}: ${r.crash}`);
        if (r.dist < 4000) throw new Error(`${id}: only ${r.dist} m in 120 s`);
      }
    }

    // 3. Speed climbs with distance: a long run ends far faster than it started.
    const ramp = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 7, auto: true });
      const a = F.simulate(1).kmh;
      const b = F.simulate(240);
      return { start: a, end: b.kmh, dist: b.dist, state: b.state };
    });
    console.log('speed ramp:', JSON.stringify(ramp));
    if (!(ramp.end > ramp.start + 80)) throw new Error('speed did not ramp up');

    // 4. Collision rules, on an empty road with one vehicle placed by hand.
    const hit = (type, offsetFn, seconds, keys) =>
      page.evaluate(
        ([type, offsetSrc, seconds]) => {
          const F = window.__fastLane;
          F.start('pinewood', { seed: 11 });
          F.simulate(0.5);
          F.clearTraffic();
          const probe = { car: 0.9, lorry: 1.25 }[type];
          // eslint-disable-next-line no-new-func
          const offset = new Function('hw', 'pw', `return ${offsetSrc}`)(probe, 0.92);
          F.place(type, 30, offset, 50);
          return F.simulate(seconds);
        },
        [type, offsetFn, seconds],
      );

    // Square into the back of a lorry: run over.
    let r = await hit('lorry', '0', 4);
    console.log('square rear hit:', JSON.stringify(r));
    if (!r.crash) throw new Error('square hit did not crash');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> button:has-text("Drive again")', { timeout: 10000 });
    await shot('over');
    console.log('game over:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));
    await page.getByRole('button', { name: 'Drive again' }).click();
    await sleep(200);

    // Clip the corner with 0.35 m of overlap: costs speed, run goes on.
    r = await hit('lorry', 'hw + pw - 0.35', 4);
    console.log('corner clip:', JSON.stringify(r));
    if (r.crash || r.scrapes < 1) throw new Error('corner clip should scrape, not crash');

    // Pass with a 0.3 m gap: a near miss, no contact.
    r = await hit('car', 'hw + pw + 0.3', 4);
    console.log('near miss:', JSON.stringify(r));
    if (r.crash || r.scrapes !== 0 || r.near < 1) throw new Error('0.3 m pass should be a near miss');

    // Steer into a car alongside: a side bump, run goes on.
    const side = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 12 });
      F.simulate(0.5);
      F.clearTraffic();
      F.place('car', 0, 2.6, Math.round(F.run.speed * 3.6));
      return true;
    });
    await page.keyboard.down('ArrowRight');
    r = await page.evaluate(() => window.__fastLane.simulate(1.2));
    await page.keyboard.up('ArrowRight');
    console.log('side bump:', JSON.stringify(r), side);
    if (r.crash || r.scrapes < 1) throw new Error('side bump should scrape, not crash');

    // 5. Pause with Escape, resume.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await shot('paused');
    await page.getByRole('button', { name: 'Resume' }).click();
    await sleep(200);
    const st = await page.evaluate(() => window.__fastLane.state);
    console.log('state after resume:', st);
    if (st !== 'running') throw new Error('did not resume');

    // 6. Every road in every camera, driven by the autopilot in real time.
    for (const id of maps) {
      await page.evaluate((id) => {
        const F = window.__fastLane;
        F.setView('cockpit');
        F.start(id, { seed: 5, auto: true });
        F.simulate(25);
      }, id);
      await sleep(900);
      await shot(`${id}-cockpit`);
      for (const v of ['chase', 'bumper']) {
        await page.evaluate((v) => window.__fastLane.setView(v), v);
        await sleep(500);
        await shot(`${id}-${v}`);
      }
      const ok = await page.evaluate(() => window.__fastLane.state);
      if (ok !== 'running') throw new Error(`${id}: autopilot crashed while filming`);
    }
    await page.evaluate(() => window.__fastLane.setView('cockpit'));

    // 7. The C key cycles the camera.
    const before = await page.evaluate(() => document.querySelector('.fl').dataset.view);
    await page.keyboard.press('KeyC');
    await sleep(100);
    const after = await page.evaluate(() => document.querySelector('.fl').dataset.view);
    console.log('camera key:', before, '->', after);
    if (before === after) throw new Error('C did not change the camera');

    // 8. Back to the menu, which disposes the game.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await page.locator('.kit-overlay:not([hidden])').getByRole('button', { name: 'Menu', exact: true }).click();
    await page.waitForSelector('.hero');
    await sleep(300);
    const gone = await page.evaluate(() => !window.__fastLane);
    if (!gone) throw new Error('debug hook left behind after closing');
  },
  { args: GPU_ARGS, query: '?debug' },
);

// Phone in landscape: the start panel and the cockpit at a small size.
run(
  'fl-phone',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
    await sleep(600);
    await shot('start');
    const fit = await page.evaluate(() => {
      const drive = [...document.querySelectorAll('.kit-overlay button')].find((b) => b.textContent === 'Drive');
      return { driveBottom: Math.round(drive.getBoundingClientRect().bottom), height: innerHeight };
    });
    console.log('phone start panel:', JSON.stringify(fit));
    if (fit.driveBottom > fit.height) throw new Error('Drive button is below the fold on a phone');
    await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('neon', { seed: 3, auto: true });
      F.simulate(15);
    });
    await sleep(800);
    await shot('neon');

    // Touch: hold the right half to steer right, add a finger on the left half to brake.
    const touch = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 4 });
      F.clearTraffic();
      const app = document.querySelector('.fl');
      const r = app.getBoundingClientRect();
      const press = (type, id, x) =>
        app.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: r.top + r.height / 2, bubbles: true }));
      const u0 = F.run.u;
      press('pointerdown', 1, r.left + r.width * 0.8);
      F.simulate(0.4);
      const u1 = F.run.u;
      const v1 = F.run.speed;
      press('pointerdown', 2, r.left + r.width * 0.2);
      F.simulate(1);
      const braking = F.run.brake;
      const v2 = F.run.speed;
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch' }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, pointerType: 'touch' }));
      F.simulate(0.1);
      return { steered: +(u1 - u0).toFixed(2), braking, slowed: Math.round((v1 - v2) * 3.6), released: !F.run.brake };
    });
    console.log('touch:', JSON.stringify(touch));
    if (!(touch.steered > 1) || !touch.braking || !(touch.slowed > 20) || !touch.released) throw new Error('touch controls failed');
  },
  { args: GPU_ARGS, query: '?debug', device: 'iPhone 13 landscape' },
);
