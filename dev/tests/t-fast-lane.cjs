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
      return { roads: document.querySelectorAll('.fl-map:not(.fl-map--custom)').length, driveBottom: Math.round(r.bottom), height: innerHeight };
    });
    console.log('start panel:', JSON.stringify(fits));
    if (fits.roads !== 5) throw new Error('expected 5 roads, got ' + fits.roads);
    if (fits.driveBottom > fits.height) throw new Error('Drive button is below the fold');

    // 2. Fairness: the autopilot gets down every road on several seeds. It is a weaker driver than
    // a person: measured over 300 runs it crashes in about 1 in 60, mostly by braking to a crawl for
    // no reason and being hit from behind. So up to 3 of these 60 may fail. More than that means
    // the traffic makes walls nobody can pass.
    const maps = await page.evaluate(() => window.__fastLane.maps);
    const bad = [];
    for (const id of maps) {
      const runs = await page.evaluate((id) => {
        const F = window.__fastLane;
        return Array.from({ length: 12 }, (_, i) => {
          F.start(id, { seed: i + 1, auto: true });
          const t0 = performance.now();
          return { seed: i + 1, ...F.simulate(120), ms: Math.round(performance.now() - t0), works: F.works.length };
        });
      }, id);
      for (const r of runs) {
        console.log('autopilot', id, JSON.stringify(r));
        // A fork can hold the autopilot behind traffic in a one-lane branch for over a kilometre,
        // so the bar is a little under what an open road gives.
        if (r.state !== 'running') bad.push(`${id} seed ${r.seed}: ${r.crash}`);
        else if (r.dist < 3500) bad.push(`${id} seed ${r.seed}: only ${r.dist} m in 120 s`);
      }
    }
    console.log(`autopilot: ${bad.length} of ${maps.length * 12} runs failed`, bad.join(' | '));
    if (bad.length > 3) throw new Error(`the autopilot failed ${bad.length} runs: ${bad.join(' | ')}`);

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

    // 4b. Forks: every road splits around an island now and then, and forks, tunnels and roadworks
    // never overlap.
    const layout = await page.evaluate(() => {
      const F = window.__fastLane;
      const out = {};
      for (const id of F.maps) {
        F.start(id, { seed: 3 });
        F.zonesUpTo(30000);
        const spans = [
          ...F.forks.map((f) => ['fork', f.s0, f.s1]),
          ...F.tunnels.map((t) => ['tunnel', t.s0, t.s1]),
          ...F.works.map((z) => ['works', z.s0, z.s1]),
        ].sort((a, b) => a[1] - b[1]);
        const clash = [];
        for (let i = 1; i < spans.length; i++) if (spans[i][1] < spans[i - 1][2]) clash.push(`${spans[i - 1][0]}/${spans[i][0]} at ${Math.round(spans[i][1])}`);
        const badK = F.forks.filter((f) => f.k < 1 || f.k > F.X.lanes - 1).length;
        out[id] = { forks: F.forks.length, tunnels: F.tunnels.length, works: F.works.length, clash, badK, widths: F.forks.map((f) => Math.round(f.W)).join('/') };
      }
      return out;
    });
    console.log('forks in 30 km:', JSON.stringify(layout));
    for (const [id, l] of Object.entries(layout)) {
      if (l.forks < 3) throw new Error(`${id}: only ${l.forks} forks in 30 km`);
      if (l.clash.length) throw new Error(`${id}: zones overlap: ${l.clash.join(', ')}`);
      if (l.badK) throw new Error(`${id}: a fork splits outside the carriageway`);
    }

    // Traffic keeps to its branch: nobody changes across the split inside a fork or ends up on
    // the island.
    const branches = await page.evaluate(() => {
      const F = window.__fastLane;
      const { EDGE } = F.sizes;
      const out = {};
      for (const id of ['saltmarsh', 'redmesa', 'neon']) {
        F.start(id, { seed: 4, auto: true });
        const side = new Map();
        let seen = 0;
        const bad = [];
        for (let i = 0; i < 900 && F.state === 'running'; i++) {
          F.simulate(0.1);
          for (const t of F.traffic) {
            if (t.static || t.touched || t.oncoming) continue;
            const f = F.forks.find((x) => t.s >= x.s0 && t.s <= x.s1);
            if (!f) continue;
            const sd = t.bu < f.uB ? -1 : 1;
            const key = `${t.id}@${f.s0}`;
            if (!side.has(key)) {
              side.set(key, sd);
              seen++;
            } else if (side.get(key) !== sd && bad.length < 5) bad.push(`vehicle ${t.id} crossed the split at ${Math.round(t.s)}`);
            if (t.s >= f.sN && t.s <= f.sT) {
              const edge = f.uB + sd * (EDGE - F.forkO(t.s));
              const intrude = sd < 0 ? t.u + t.hw - edge : edge - (t.u - t.hw);
              if (intrude > 0.05 && bad.length < 5) bad.push(`vehicle ${t.id} on the island by ${intrude.toFixed(2)} m at ${Math.round(t.s)}`);
            }
          }
        }
        out[id] = { dist: Math.round(F.run.s), forks: F.forks.filter((f) => f.s0 < F.run.s).length, vehiclesThroughForks: seen, bad };
      }
      return out;
    });
    console.log('traffic through forks:', JSON.stringify(branches));
    for (const [id, b] of Object.entries(branches)) {
      if (b.bad.length) throw new Error(`${id}: ${b.bad.join('; ')}`);
      if (b.vehiclesThroughForks < 10) throw new Error(`${id}: too little traffic went through a fork to tell`);
    }

    // The player: the island's barrier keeps you in your branch, the cushion at its nose ends the
    // run if you hit it square, and only scrapes you if you clip it.
    const nose = await page.evaluate(() => {
      const F = window.__fastLane;
      const { EDGE, PW, PL, FORK_NOSE } = F.sizes;
      const setup = (s, u) => {
        F.start('pinewood', { seed: 3 });
        F.zonesUpTo(20000);
        F.clearTraffic();
        F.run.s = s;
        F.run.u = u;
        F.run.head = 0;
        F.run.vu = 0;
      };
      F.start('pinewood', { seed: 3 });
      F.zonesUpTo(20000);
      const f = F.forks.find((x) => x.s0 > 1000);
      const out = { fork: { s0: Math.round(f.s0), W: Math.round(f.W), k: f.k } };
      setup(f.sN - 3 - PL - 15, f.uB);
      out.square = F.simulate(2).crash;
      setup(f.sN - 3 - PL - 15, f.uB + PW + FORK_NOSE - 0.3);
      const g = F.simulate(2);
      out.clip = { state: g.state, scrapes: g.scrapes, crash: g.crash };
      // In the left branch, hard against the island.
      const o = F.forkO(f.h0 + 20);
      setup(f.h0 + 20, f.uB - o - 2);
      out.left = { start: +(F.run.u - f.uB).toFixed(2), wall: +(EDGE - o - PW).toFixed(2) };
      return out;
    });
    await page.keyboard.down('ArrowRight');
    const pinned = await page.evaluate(() => {
      const F = window.__fastLane;
      const f = F.forks.find((x) => x.s0 > 1000);
      let most = -Infinity;
      for (let i = 0; i < 30; i++) {
        F.simulate(0.05);
        F.clearTraffic();
        most = Math.max(most, F.run.u - (f.uB + F.sizes.EDGE - F.forkO(F.run.s) - F.sizes.PW));
      }
      return { past: +most.toFixed(3), state: F.state, s: Math.round(F.run.s), sT: Math.round(f.sT) };
    });
    await page.keyboard.up('ArrowRight');
    console.log('fork nose and island:', JSON.stringify(nose), JSON.stringify(pinned));
    if (!nose.square || !nose.square.startsWith('cushion')) throw new Error('a square hit on the crash cushion should end the run');
    if (nose.clip.state !== 'running' || nose.clip.scrapes < 1) throw new Error('clipping the cushion should scrape, not crash');
    if (pinned.past > 0.01) throw new Error(`steered ${pinned.past} m through the island barrier`);
    if (pinned.state !== 'running') throw new Error('grinding along the island barrier ended the run');

    // Pictures: the approach to a split, and the inside of one.
    for (const [id, where] of [['pinewood', 'approach'], ['redmesa', 'inside'], ['neon', 'approach']]) {
      await page.evaluate(
        ([id, where]) => {
          const F = window.__fastLane;
          F.setView('chase');
          F.start(id, { seed: 4 });
          F.clearTraffic();
          const f = F.forks[0];
          const s = where === 'approach' ? f.sN - 70 : f.sN + 60;
          F.run.s = s;
          F.run.head = 0;
          F.run.u = F.laneU(f.k - 1) - F.forkO(s) + (where === 'approach' ? 1.4 : 0);
          F.run.auto = where !== 'approach';
        },
        [id, where],
      );
      await sleep(900);
      await shot(`fork-${id}-${where}`);
    }

    // 5. Steering is yours: let go and the car keeps drifting; on a bend it runs wide.
    await page.evaluate(() => {
      const F = window.__fastLane;
      F.start('pinewood', { seed: 21 });
      F.clearTraffic();
      F.simulate(0.3);
    });
    const u0 = await page.evaluate(() => window.__fastLane.run.u);
    await page.keyboard.down('ArrowRight');
    await page.evaluate(() => window.__fastLane.simulate(0.25));
    await page.keyboard.up('ArrowRight');
    const drift = await page.evaluate((u0) => {
      const F = window.__fastLane;
      F.simulate(0.15);
      const a = { u: F.run.u, vu: F.run.vu };
      F.simulate(0.6);
      return { pushed: +(a.u - u0).toFixed(2), vuAtRelease: +a.vu.toFixed(2), vuLater: +F.run.vu.toFixed(2), driftAfter: +(F.run.u - a.u).toFixed(2) };
    }, u0);
    console.log('steering drift:', JSON.stringify(drift));
    if (!(drift.vuLater > drift.vuAtRelease * 0.8 && drift.driftAfter > 0.5)) throw new Error('the car straightened itself after the key was released');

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

// The road maker: the custom road on the start screen, the editor, share codes, and roads built
// from the extremes of every setting.
run(
  'fl-maker',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
    await sleep(600);
    const row = await page.evaluate(() => ({
      custom: !!document.querySelector('.fl-map--custom'),
      edit: document.querySelector('.fl-edit')?.textContent,
    }));
    console.log('custom row:', JSON.stringify(row));
    if (!row.custom || row.edit !== 'Road maker') throw new Error('no custom road or Road maker button on the start screen');

    // 1. The editor shows every setting.
    await page.click('.fl-edit');
    await page.waitForSelector('.fl-editor');
    await sleep(400);
    await shot('editor');
    const fields = await page.evaluate(() => [...document.querySelectorAll('.fl-ed-row')].map((r) => r.dataset.field));
    console.log('editor fields:', fields.join(' '));
    for (const id of ['lanes', 'laneW', 'bends', 'hillHeight', 'startKmh', 'maxKmh', 'density', 'freeLanes', 'tunnelsKm', 'worksKm', 'forksKm', 'forkWidth', 'mix.lorry']) {
      if (!fields.includes(id)) throw new Error(`the editor has no ${id} field`);
    }
    const editorFits = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.kit-overlay button')].find((x) => x.textContent === 'Drive').getBoundingClientRect();
      return Math.round(b.bottom) <= innerHeight;
    });
    if (!editorFits) throw new Error('the editor pushes Drive below the fold');

    // 2. A silly road through the inputs: 82 lanes at up to 999 km/h.
    const setField = async (id, v) => {
      await page.fill(`.fl-ed-row[data-field="${id}"] input[type=number]`, String(v));
      await page.press(`.fl-ed-row[data-field="${id}"] input[type=number]`, 'Tab');
    };
    await page.fill('.fl-ed-name', 'Wide Load 🚚');
    for (const [id, v] of [['lanes', 82], ['startKmh', 300], ['maxKmh', 999], ['rampKm', 2], ['forksKm', 1]]) await setField(id, v);

    // 3. Share code round trip: copy the code, change something, load the code back.
    await page.click('.fl-ed-share button:has-text("Get code")');
    const code = await page.inputValue('.fl-ed-code');
    console.log('road code:', code.slice(0, 40) + '…', code.length, 'chars');
    if (!code.startsWith('FL1.')) throw new Error('Get code gave no code');
    await setField('lanes', 3);
    await page.fill('.fl-ed-code', 'not a code');
    await page.click('.fl-ed-share button:has-text("Load code")');
    if ((await page.inputValue('.fl-ed-row[data-field="lanes"] input[type=number]')) !== '3') throw new Error('a bad code changed the road');
    await page.fill('.fl-ed-code', code);
    await page.click('.fl-ed-share button:has-text("Load code")');
    const loaded = await page.evaluate(() => ({
      lanes: document.querySelector('.fl-ed-row[data-field="lanes"] input[type=number]').value,
      name: document.querySelector('.fl-ed-name').value,
    }));
    console.log('loaded code:', JSON.stringify(loaded));
    if (loaded.lanes !== '82' || loaded.name !== 'Wide Load 🚚') throw new Error('Load code did not restore the road');
    await shot('editor-82');

    // 4. Drive it.
    await page.click('.kit-overlay button:has-text("Drive")');
    await sleep(2500);
    await shot('drive-82');
    const drive = await page.evaluate(() => {
      const F = window.__fastLane;
      return { map: F.map, lanes: F.X.lanes, kmh: Math.round(F.run.speed * 3.6), state: F.state, dial: F.dialLabels, stored: F.custom.name };
    });
    console.log('driving the custom road:', JSON.stringify(drive));
    if (drive.map !== 'custom' || drive.lanes !== 82 || drive.state !== 'running') throw new Error('the custom road did not start');
    if (!(+drive.dial[drive.dial.length - 1] >= 999)) throw new Error('the speed dial does not reach the top speed');

    // 5. The settings survive a reload of the game.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await page.locator('.kit-overlay:not([hidden])').getByRole('button', { name: 'Menu', exact: true }).click();
    await page.waitForSelector('.hero');
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
    await sleep(500);
    const kept = await page.evaluate(() => ({ name: document.querySelector('.fl-map--custom strong, .fl-map--custom b, .fl-map--custom')?.textContent, picked: document.querySelector('.fl-map--custom')?.getAttribute('aria-checked') }));
    console.log('after reopening:', JSON.stringify(kept));
    if (!kept.name.includes('Wide Load')) throw new Error('the custom road was not kept');
    await shot('start');

    // 6. Settings are cleaned: out-of-range numbers clamp, junk falls back, and codes round-trip.
    const clean = await page.evaluate(() => {
      const F = window.__fastLane;
      const c = F.cleanCustom({ lanes: 1e9, maxKmh: -5, laneW: 'abc', name: 'a\u0000b\nc' + 'x'.repeat(40), scenery: 'nope', mix: 5, density: Infinity });
      const back = F.parseCode(F.customCode({ ...c, name: 'Straße — 夜' }));
      return { lanes: c.lanes, maxKmh: c.maxKmh, laneW: c.laneW, name: c.name, scenery: c.scenery, density: c.density, empty: F.cleanCustom({ name: '   ' }).name, junk: [F.parseCode('nonsense'), F.parseCode('FL1.@@@'), F.parseCode('FL1.' + btoa('[1,2]'))].map((x) => x && x.name), back: back && back.name };
    });
    console.log('cleaned:', JSON.stringify(clean));
    if (clean.lanes !== 100 || clean.maxKmh !== 30 || clean.laneW !== 3.8 || clean.scenery !== 'pinewood' || clean.density !== 7) throw new Error('bad numbers were not clamped');
    if (clean.name !== 'abc' + 'x'.repeat(25)) throw new Error('the name was not cleaned');
    if (clean.empty !== 'Custom road') throw new Error('a blank name was kept');
    if (clean.junk[0] !== null || clean.junk[1] !== null) throw new Error('junk codes were accepted');
    if (clean.back !== 'Straße — 夜') throw new Error('a road code lost its name');

    // 7. The extremes of every setting give a road that runs.
    const extremes = await page.evaluate(() => {
      const F = window.__fastLane;
      const none = Object.fromEntries(Object.keys(F.custom.mix).map((k) => [k, 0]));
      const cases = {
        oneLane: { lanes: 1, forksKm: 1, worksKm: 1 },
        hundredLanes: { lanes: 100, startKmh: 999, maxKmh: 999, density: 40, forksKm: 0.5, forkWidth: 120 },
        jammed: { lanes: 2, density: 40, freeLanes: 0, changes: 30, signal: 0.3, changeTime: 0.8, forksKm: 0.5 },
        empty: { density: 0 },
        rollercoaster: { bends: 10, sharpness: 0.9, hillHeight: 80, hillSpacing: 300, sight: 150 },
        crowded: { tunnelsKm: 0.5, worksKm: 0.5, forksKm: 0.5, forkWidth: 120, forkLength: 100 },
        backwards: { trafficMin: 400, trafficMax: 10, startKmh: 999, maxKmh: 30, mix: none, scenery: 'neon' },
        narrowFork: { lanes: 3, forksKm: 0.5, forkWidth: 4, laneW: 2.5, crashOverlap: 2 },
      };
      const out = {};
      for (const [name, raw] of Object.entries(cases)) {
        F.setCustom(raw);
        F.start('custom', { seed: 1, auto: true });
        const r = F.simulate(15);
        F.zonesUpTo(15000);
        const spans = [...F.forks, ...F.tunnels, ...F.works].map((z) => [z.s0, z.s1]).sort((a, b) => a[0] - b[0]);
        let clash = 0;
        for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) clash++;
        out[name] = { lanes: F.X.lanes, state: r.state, dist: r.dist, kmh: r.kmh, traffic: r.traffic, forks: F.forks.length, clash, crash: r.crash };
      }
      return out;
    });
    for (const [name, r] of Object.entries(extremes)) console.log('extreme', name, JSON.stringify(r));
    for (const [name, r] of Object.entries(extremes)) {
      if (!(r.dist > 50)) throw new Error(`${name}: the road did not move`);
      if (r.clash) throw new Error(`${name}: forks, tunnels or roadworks overlap`);
    }
    if (extremes.oneLane.forks !== 0) throw new Error('a one-lane road cannot fork');
    if (extremes.hundredLanes.lanes !== 100) throw new Error('100 lanes did not stick');
  },
  { args: GPU_ARGS, query: '?debug' },
);
