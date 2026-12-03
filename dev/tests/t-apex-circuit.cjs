const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const LONG = process.argv.includes('--race');
let resets = 0;

run(
  'apex',
  async (page, { shot }) => {
    await page.screenshot({ path: __dirname + '/shots/apex-home.png' });
    const t0 = Date.now();
    await page.evaluate(() => (location.hash = '/play/apex-circuit'));
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    console.log('load + build time ms:', Date.now() - t0);
    await sleep(500);
    await shot('menu');

    // FPS estimate in software rendering.
    const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const s = performance.now(); const f = () => { n++; if (performance.now() - s < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
    console.log('fps (software GL, headless):', fps);

    await page.getByRole('radio', { name: 'Easy' }).click();
    await page.getByRole('radio', { name: '1', exact: true }).click();
    await page.getByRole('radio', { name: 'Cockpit' }).click();
    await page.keyboard.press('Enter');
    await sleep(1500);
    await shot('countdown');
    await page.waitForFunction(() => window.__apexCircuit.state === 'racing', null, { timeout: 20000 });

    // Autopilot: steer at a point ~25 m ahead, brake for corners.
    const drive = async (seconds, label) => {
      const end = Date.now() + seconds * 1000;
      const held = new Set();
      const set = async (key, on) => {
        if (on && !held.has(key)) { await page.keyboard.down(key); held.add(key); }
        if (!on && held.has(key)) { await page.keyboard.up(key); held.delete(key); }
      };
      let stuck = 0;
      while (Date.now() < end) {
        const s = await page.evaluate(() => {
          const A = window.__apexCircuit; const c = A.car; const N = A.N; const T = A.T;
          const t = T[(c.hint + 24) % N];
          const want = Math.atan2(-(t.x - c.x), -(t.z - c.z));
          const err = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
          let curv = 0; for (let k = 0; k < 70; k++) curv = Math.max(curv, Math.abs(T[(c.hint + k) % N].curv));
          const speed = Math.hypot(c.vx, c.vz);
          return { err, speed, vmax: Math.sqrt(13 / Math.max(curv, 1e-4)), state: A.state, laps: c.laps, progress: c.progress };
        });
        if (s.state !== 'racing') break;
        if (s.speed < 1) { stuck = (stuck || 0) + 1; if (stuck > 60) { await page.keyboard.press('r'); stuck = 0; resets++; } } else stuck = 0;
        await set('ArrowLeft', s.err > 0.04);
        await set('ArrowRight', s.err < -0.04);
        await set('ArrowUp', s.speed < s.vmax);
        await set('ArrowDown', s.speed > s.vmax + 4);
        await sleep(40);
      }
      for (const k of [...held]) await page.keyboard.up(k);
    };

    await drive(6);
    await shot('cockpit');
    const info = await page.evaluate(() => ({ speed: Math.hypot(window.__apexCircuit.car.vx, window.__apexCircuit.car.vz), progress: window.__apexCircuit.car.progress }));
    console.log('after 6s: speed m/s', info.speed.toFixed(1), 'progress m', info.progress.toFixed(0));
    console.log('HUD:', (await page.locator('.kit-hud').innerText()).replace(/\n+/g, ' '), '| cluster:', (await page.locator('.ac-cluster').innerText()).replace(/\n+/g, ' '));

    await page.keyboard.press('c');
    await drive(2.5);
    await shot('hood');
    await page.keyboard.press('c');
    await drive(2.5);
    await shot('chase');
    await page.keyboard.press('c'); // back to cockpit

    // Wall test: steer hard left at speed and check we stay inside the walls.
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowLeft');
    await sleep(2500);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowUp');
    const lat = await page.evaluate(() => {
      const A = window.__apexCircuit; const c = A.car; const p = A.T[c.hint];
      return (c.x - p.x) * p.lx + (c.z - p.z) * p.lz;
    });
    console.log('lateral after wall test:', lat.toFixed(2), '(walls at ±17)');
    await shot('wall');

    // Pause and resume.
    await page.keyboard.press('Escape');
    await sleep(200);
    console.log('paused:', await page.locator('.kit-overlay:not([hidden]) .kit-title').textContent());
    await shot('paused');
    await page.getByRole('button', { name: 'Resume' }).click();

    if (LONG) {
      console.log('racing one full lap with the autopilot...');
      await drive(240);
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Race again', { timeout: 10000 });
      console.log('autopilot resets used:', resets);
      console.log('result:', (await page.locator('.kit-panel').innerText()).replace(/\n+/g, ' | '));
      await shot('results');
    }

    // Leave the game: must tear down cleanly.
    if (LONG) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    else {
      await page.mouse.move(200, 200);
      await page.getByRole('button', { name: 'Back to menu' }).first().click();
    }
    await page.waitForSelector('.hero');
    await sleep(500);
    console.log('debug hook removed:', await page.evaluate(() => window.__apexCircuit === undefined));
  },
  { args: GPU_ARGS, query: '?debug', viewport: LONG ? { width: 720, height: 450 } : { width: 1280, height: 800 } },
);
