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

    // 3. Speed climbs with distance: a long run reaches far more than it started at.
    const ramp = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 7, auto: true });
      const a = F.simulate(1).kmh;
      const b = F.simulate(240);
      return { start: a, top: Math.round(F.run.top * 3.6), dist: b.dist, state: b.state };
    });
    console.log('speed ramp:', JSON.stringify(ramp));
    if (!(ramp.top > ramp.start + 80)) throw new Error('speed did not ramp up');

    // 4. Road shape: harder roads curve more of the time and climb steeper.
    const shape = await page.evaluate(() => {
      const F = window.__fastLane;
      const out = {};
      for (const id of F.maps) {
        F.start(id, { seed: 3 });
        out[id] = F.roadStats(20000);
      }
      return out;
    });
    console.log('road shape:', JSON.stringify(shape));
    if (!(shape.frostline.curvedShare > shape.pinewood.curvedShare * 1.8 && shape.neon.curvedShare > shape.pinewood.curvedShare * 1.8)) {
      throw new Error('hard roads should curve more than Pinewood');
    }
    if (!(shape.frostline.maxGrade > shape.pinewood.maxGrade)) throw new Error('Frostline should be hillier than Pinewood');

    // The flat floor that fills in past the terrain must stay under every bit of road in sight.
    // It used to follow the car's height, so on a downhill the road ahead sank beneath it and
    // the floor showed as a flat wall of haze.
    const floor = await page.evaluate(() => {
      const F = window.__fastLane;
      const out = {};
      for (const id of ['redmesa', 'neon']) {
        F.start(id, { seed: 1 });
        const far = F.fogFar;
        let worst = Infinity;
        for (let s = 200; s < 15000; s += 25) {
          let lo = Infinity;
          for (let k = s; k <= s + far; k += 5) lo = Math.min(lo, F.roadY(k));
          worst = Math.min(worst, lo - F.floorY(s));
        }
        out[id] = +worst.toFixed(2);
      }
      return out;
    });
    console.log('lowest road in sight minus floor height:', JSON.stringify(floor));
    for (const [id, gap] of Object.entries(floor)) if (!(gap > 1)) throw new Error(`${id}: the floor plane rises above the road ahead`);

    // 5. Steering is yours: let go and the car keeps drifting; on a bend it runs wide.
    await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 21 });
      F.clearTraffic();
      F.run.u = F.laneU(0);
      F.simulate(0.3);
    });
    const u0 = await page.evaluate(() => window.__fastLane.run.u);
    await page.keyboard.down('ArrowRight');
    await page.evaluate(() => window.__fastLane.simulate(0.1));
    await page.keyboard.up('ArrowRight');
    const drift = await page.evaluate((u0) => {
      const F = window.__fastLane;
      F.simulate(0.1);
      const a = { u: F.run.u, vu: F.run.vu };
      F.simulate(0.4);
      return { pushed: +(a.u - u0).toFixed(2), vuAtRelease: +a.vu.toFixed(2), vuLater: +F.run.vu.toFixed(2), driftAfter: +(F.run.u - a.u).toFixed(2) };
    }, u0);
    console.log('steering drift:', JSON.stringify(drift));
    if (!(drift.vuLater > drift.vuAtRelease * 0.8 && drift.driftAfter > 0.5)) throw new Error('the car straightened itself after the key was released');

    // Nimble: a clean lane change (steer until halfway, countersteer until the slide stops) at
    // cruising speed is quick and lands in the next lane. It runs in one evaluate so the live
    // frame loop cannot move the car between steps.
    const laneChange = await page.evaluate(() => {
      const F = window.__fastLane;
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
      F.start('pinewood', { seed: 21 });
      F.clearTraffic();
      F.run.u = F.laneU(0);
      F.simulate(0.3);
      const u0 = F.run.u;
      const laneW = F.X.laneW;
      let t = 0;
      const tick = 1 / 120;
      key('keydown', 'ArrowRight');
      while (t < 3 && F.run.u - u0 < laneW / 2) {
        F.simulate(tick);
        t += tick;
      }
      key('keyup', 'ArrowRight');
      key('keydown', 'ArrowLeft');
      while (t < 3 && F.run.vu > 0) {
        F.simulate(tick);
        t += tick;
      }
      key('keyup', 'ArrowLeft');
      return { seconds: +t.toFixed(2), moved: +(F.run.u - u0).toFixed(2), laneW, kmh: Math.round(F.run.speed * 3.6) };
    });
    console.log('lane change:', JSON.stringify(laneChange));
    if (!(laneChange.seconds < 0.8)) throw new Error('a lane change takes too long: the car is sluggish');
    if (!(laneChange.moved > laneChange.laneW * 0.9 && laneChange.moved < laneChange.laneW * 1.4)) throw new Error('a clean lane change overshoots or falls short');

    const wide = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('frostline', { seed: 2 });
      F.clearTraffic();
      const b = F.bends.find((x) => x.s0 > 300 && Math.abs(x.dh) >= 0.12);
      F.run.s = b.s0 - 20;
      F.run.u = 0;
      F.run.head = 0;
      let most = 0;
      while (F.run.s < b.s0 + b.L && F.state === 'running') {
        F.clearTraffic();
        F.simulate(0.25);
        if (Math.abs(F.run.u) > Math.abs(most)) most = F.run.u;
      }
      return { bendTurns: b.dh > 0 ? 'right' : 'left', length: Math.round(b.L), drift: +most.toFixed(2), edge: +(F.X.uR - 0.92).toFixed(2) };
    });
    console.log('hands off through a bend:', JSON.stringify(wide));
    const outside = wide.bendTurns === 'right' ? -1 : 1;
    if (!(Math.sign(wide.drift) === outside && Math.abs(wide.drift) > 2)) throw new Error('the car did not run wide on a bend without steering');

    // 6. Collision rules, on an empty road with one vehicle placed by hand.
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

    // 7. Traffic behind. Brake hard with a car closing at 140 km/h: spun out.
    await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 13 });
      F.simulate(0.5);
      F.clearTraffic();
      F.place('car', -45, 0, 140);
    });
    await page.keyboard.down('ArrowDown');
    const warn = await page.evaluate(() => {
      const F = window.__fastLane;
      F.simulate(1);
      return { state: F.state, ttc: +F.run.rearTTC.toFixed(2) };
    });
    await sleep(60);
    await shot('rear-warning');
    const warnShown = await page.evaluate(() => document.querySelector('.fl-rear').classList.contains('is-on'));
    console.log('rear warning:', JSON.stringify(warn), 'shown:', warnShown);
    if (!warnShown) throw new Error('no warning for traffic closing from behind');
    r = await page.evaluate(() => window.__fastLane.simulate(5));
    await page.keyboard.up('ArrowDown');
    console.log('rear-ended:', JSON.stringify(r));
    if (!r.crash || !r.crash.startsWith('rear-ended')) throw new Error('a fast hit from behind should spin you out');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> button:has-text("Drive again")', { timeout: 10000 });
    console.log('game over:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));

    // A slow nudge from behind only shunts you along.
    r = await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 14 });
      F.simulate(0.5);
      F.clearTraffic();
      F.place('car', -12, 0, Math.round(F.run.speed * 3.6) + 20);
      return F.simulate(4);
    });
    console.log('shunt:', JSON.stringify(r));
    if (r.crash || r.scrapes < 1) throw new Error('a slow hit from behind should shunt, not crash');

    // Parking on the brakes no longer empties the road: traffic fills in from behind and hits you.
    let spun = 0;
    for (const seed of [1, 2, 3]) {
      await page.evaluate((seed) => {
        window.__fastLane.start('pinewood', { seed });
        window.__fastLane.simulate(3);
      }, seed);
      await page.keyboard.down('ArrowDown');
      r = await page.evaluate(() => window.__fastLane.simulate(20));
      await page.keyboard.up('ArrowDown');
      console.log('brake and wait, seed', seed, JSON.stringify(r));
      if (r.crash && r.crash.startsWith('rear-ended')) spun++;
      else if (r.passedBy < 3) throw new Error('braking emptied the road: nothing came past from behind');
    }
    if (spun === 0) throw new Error('waiting on the brakes was never punished');

    // 8. Pause with Escape, resume.
    await page.evaluate(() => window.__fastLane.start('pinewood', { seed: 5 }));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await shot('paused');
    await page.getByRole('button', { name: 'Resume' }).click();
    await sleep(200);
    const st = await page.evaluate(() => window.__fastLane.state);
    console.log('state after resume:', st);
    if (st !== 'running') throw new Error('did not resume');

    // 9. Every road in every camera, driven by the autopilot in real time.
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

    // 10. The C key cycles the camera.
    const before = await page.evaluate(() => document.querySelector('.fl').dataset.view);
    await page.keyboard.press('KeyC');
    await sleep(100);
    const after = await page.evaluate(() => document.querySelector('.fl').dataset.view);
    console.log('camera key:', before, '->', after);
    if (before === after) throw new Error('C did not change the camera');

    // 11. Back to the menu, which disposes the game.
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
    if (!(touch.steered > 0.5) || !touch.braking || !(touch.slowed > 20) || !touch.released) throw new Error('touch controls failed');
  },
  { args: GPU_ARGS, query: '?debug', device: 'iPhone 13 landscape' },
);
