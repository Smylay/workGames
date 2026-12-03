const { run, sleep } = require('./harness.cjs');

run(
  'rr',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/ruin-runner'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ruin Runner');
    await sleep(300);
    await shot('start');

    // 1. Fairness: autopilot runs far without dying, several times.
    for (let i = 0; i < 6; i++) {
      const r = await page.evaluate(() => {
        window.__ruinRunner.start();
        return window.__ruinRunner.simulate(240);
      });
      console.log('autopilot run', i + 1, JSON.stringify(r));
      if (r.state !== 'running') throw new Error('autopilot died: ' + r.death);
    }

    // 2. Real-time play with keys: start, then look around.
    await page.evaluate(() => window.__ruinRunner.start());
    await sleep(1200);
    await shot('running');
    // Lane change and jump/slide in real time.
    const lane0 = await page.evaluate(() => window.__ruinRunner.run.lane);
    await page.keyboard.press('ArrowLeft');
    await sleep(250);
    const lane1 = await page.evaluate(() => window.__ruinRunner.run.lane);
    console.log('lane', lane0, '->', lane1);
    await page.keyboard.press('Space');
    await sleep(150);
    console.log('jumping y:', await page.evaluate(() => window.__ruinRunner.run.y.toFixed(2)));
    await shot('jump');
    await sleep(600);
    await page.keyboard.press('ArrowDown');
    await sleep(120);
    console.log('sliding:', await page.evaluate(() => window.__ruinRunner.run.slide > 0));
    await shot('slide');

    // 3. Use the autopilot in real time to reach a junction and screenshot the turn.
    // Fresh run: the key presses above are unsteered and may have crashed into the first obstacle.
    await page.evaluate(() => {
      const R = window.__ruinRunner;
      R.start();
      window.__auto = setInterval(() => R.simulate(1 / 60, { auto: true }), 1000 / 60);
    });
    await page.waitForFunction(() => {
      const R = window.__ruinRunner;
      const seg = R.segments.find((s) => s.index === R.run.seg);
      return seg.len - R.run.s < 12;
    }, null, { timeout: 30000 });
    await shot('junction');
    await sleep(700);
    await shot('after-turn');
    await page.evaluate(() => clearInterval(window.__auto));

    // 4. Death by not turning: stop autopilot, keep running past the junction.
    await page.evaluate(() => {
      const R = window.__ruinRunner;
      R.start();
      // Clear obstacles so only the junction can end the run.
      for (const s of R.segments) s.obstacles.length = 0;
    });
    await page.waitForSelector('.kit-overlay:not([hidden]) >> button:has-text("Run again")', { timeout: 30000 });
    await shot('over');
    console.log('game over:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));

    // 5. Stumble twice -> caught.
    await page.getByRole('button', { name: 'Run again' }).click();
    const caught = await page.evaluate(() => {
      const R = window.__ruinRunner;
      const seg = R.segments[0];
      seg.obstacles.length = 0;
      seg.obstacles.push({ kind: 'rubble', s: 20, lanes: [1], len: 1, hit: false }, { kind: 'rubble', s: 40, lanes: [1], len: 1, hit: false });
      return R.simulate(4, { auto: false });
    });
    console.log('double stumble:', JSON.stringify(caught));

    // 6. Power-ups: shield absorbs a wall.
    await page.waitForSelector('.kit-overlay:not([hidden]) >> button:has-text("Run again")', { timeout: 10000 });
    await page.getByRole('button', { name: 'Run again' }).click();
    const shield = await page.evaluate(() => {
      const R = window.__ruinRunner;
      const seg = R.segments[0];
      seg.obstacles.length = 0;
      seg.obstacles.push({ kind: 'wall', s: 25, lanes: [0, 1, 2], len: 1.6, hit: false });
      R.run.power.shield = 10;
      const res = R.simulate(3, { auto: false });
      return { ...res, shield: R.run.power.shield };
    });
    console.log('shield vs wall:', JSON.stringify(shield));

    // 7. Pause with Escape, resume.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    await page.getByRole('button', { name: 'Resume' }).click();
    await sleep(300);
    console.log('state after resume:', await page.evaluate(() => window.__ruinRunner.state));
    await page.mouse.move(40, 40);
    await page.getByRole('button', { name: 'Back to menu' }).click();
    await page.waitForSelector('.hero');
    await sleep(300);
  },
  { query: '?debug' },
);
