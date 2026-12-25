// Rally in the browser: menus, keys, a gamepad, every surface, the lap clock, a marked spot, the workshop, the finish.
// How it drives is tested in t-rally-physics.cjs. Pictures: shots/rally-*.png
const assert = require('assert');
const { run, sleep } = require('./harness.cjs');
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** Drive with the picture clock stopped: `keys` for so many seconds, drawing only the last frame. */
const drive = (page, keys, seconds) =>
  page.evaluate(([keys, seconds]) => {
    const r = window.__rally;
    r.loop.stop();
    r.pilot = () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false, ...keys });
    const { renderer } = r.view;
    const draw = renderer.render;
    renderer.render = () => {};
    for (let t = 0; t < seconds; t += 1 / 60) r.frame(1 / 60);
    renderer.render = draw;
    r.frame(1 / 60);
    r.readouts();
    r.pilot = null;
    const { car } = r;
    return { kmh: car.speed * 3.6, heading: car.heading, slide: car.slide, s: r.run.s, mode: r.mode, y: car.y };
  }, [keys, seconds]);

/** Carry the car along the road, from s to s, without driving. */
const carry = (page, from, to, step = 6) =>
  page.evaluate(([from, to, step]) => {
    const r = window.__rally;
    r.loop.stop();
    const draw = r.view.renderer.render;
    r.view.renderer.render = () => {};
    r.pilot = () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0 });
    for (let s = from; s <= to && r.mode === 'drive'; s += step) {
      const p = r.stage.at(s);
      r.car.place(p.x, p.z, p.heading);
      r.frame(1 / 30);
    }
    r.pilot = null;
    r.view.renderer.render = draw;
    return { mode: r.mode, last: r.run.last, started: r.run.started, counts: r.run.counts };
  }, [from, to, step]);

const open = async (page) => {
  await page.evaluate(() => (location.hash = '#/play/rally'));
  await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 30000 });
};
const text = (page, sel) => page.locator(sel).innerText();
const stored = (page, key) => page.evaluate((key) => Object.entries(localStorage).filter(([k]) => k.includes('rally') && k.includes(key)).map(([, v]) => v)[0] ?? null, key);

run('rally', async (page, { shot }) => {
  await open(page);
  await sleep(400);
  await shot('menu');

  // ---- real keys, in real time
  await page.keyboard.press('Enter');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.__rally.car.forward > 2, null, { timeout: 15000 });
  await page.keyboard.down('KeyA');
  const h0 = await page.evaluate(() => window.__rally.car.heading);
  await page.waitForFunction((h) => window.__rally.car.heading > h + 0.05, h0, { timeout: 15000 });
  await page.keyboard.up('KeyA');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => window.__rally.mode), 'paused');
  await sleep(300);
  await shot('paused');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => window.__rally.mode), 'drive');
  await page.keyboard.press('Backspace');
  assert(await page.evaluate(() => window.__rally.car.speed) < 0.5, 'Backspace starts again');

  // ---- every surface: the ground changes under the wheels and in the picture
  const tones = {};
  for (const [i, id] of ['tarmac', 'wet', 'hardpack', 'gravel', 'mud', 'snow', 'ice', 'grass'].entries()) {
    await page.evaluate(() => window.__rally.loop.start());
    await page.keyboard.press(`Digit${i + 1}`);
    await page.evaluate(() => window.__rally.put(window.__rally.stage.at(60)));
    await drive(page, {}, 0.2);
    // Standing still: once it moves, dust and spray cover the road here.
    tones[id] = await page.evaluate(() => {
      const { view, car } = window.__rally;
      view.frame(0, car);
      const gl = view.renderer.getContext();
      const px = new Uint8Array(4 * 60);
      gl.readPixels(Math.round(gl.drawingBufferWidth * 0.3), Math.round(gl.drawingBufferHeight * 0.12), 60, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const sum = [0, 0, 0];
      for (let q = 0; q < px.length; q++) if (q % 4 < 3) sum[q % 4] += px[q] / 60;
      return { rgb: sum, under: view.stage.override, name: document.querySelector('.rl-under').textContent };
    });
    assert.strictEqual(tones[id].under, id);
    const now = await drive(page, { throttle: 1 }, 4);
    assert(now.kmh > 18, `${id}: only ${now.kmh.toFixed(0)} km/h after 4 seconds`);
    if (['tarmac', 'gravel', 'mud', 'snow', 'ice'].includes(id)) await shot(id);
  }
  const names = Object.values(tones).map((t) => t.name);
  assert.deepStrictEqual(names, ['Tarmac', 'Wet tarmac', 'Hard gravel', 'Loose gravel', 'Mud', 'Snow', 'Ice', 'Grass'], 'the readout names the ground');
  const light = (id) => tones[id].rgb.reduce((a, b) => a + b) / 3;
  assert(light('snow') > light('gravel') + 25 && light('gravel') > light('tarmac') + 25 && light('tarmac') > light('wet') + 15, `the surfaces look alike: ${JSON.stringify(tones)}`);
  assert(tones.ice.rgb[2] > tones.ice.rgb[0] + 20, 'ice is blue');

  // ---- the spot to come back to
  await page.evaluate(() => { const r = window.__rally; r.lay('hardpack'); r.put(r.stage.at(20)); });
  const at = await drive(page, { throttle: 1 }, 4);
  await page.evaluate(() => { const r = window.__rally; r.loop.start(); });
  await page.keyboard.press('KeyF');
  await drive(page, { throttle: 1, steer: 1 }, 2.5);
  await page.evaluate(() => window.__rally.loop.start());
  await page.keyboard.press('KeyG');
  const back = await drive(page, {}, 0);
  assert(Math.abs(back.kmh - at.kmh) < 25 && Math.abs(back.heading - at.heading) < 0.2, `G should bring back the spot: ${JSON.stringify([at, back])}`);

  // ---- cameras
  for (const camera of ['far', 'bonnet', 'chase']) {
    await page.evaluate(() => window.__rally.loop.start());
    await page.keyboard.press('KeyC');
    assert.strictEqual(await page.evaluate(() => window.__rally.view.camera), camera);
    await drive(page, { throttle: 1, steer: 0.4 }, 0.6);
    if (camera !== 'chase') await shot(`camera-${camera}`);
  }

  // ---- upside down, and back on the road
  await page.evaluate(() => {
    const { car } = window.__rally;
    Object.assign(car, { qx: 1, qy: 0, qz: 0, qw: 0, vx: 0, vz: 0, wx: 0, wy: 0, wz: 0, y: car.y + 1 });
  });
  await drive(page, {}, 3);
  assert(await page.evaluate(() => window.__rally.car.onRoof), 'on its roof');
  assert.match(await text(page, '.rl-hint'), /Press R/);
  await page.evaluate(() => window.__rally.loop.start());
  await page.keyboard.press('KeyR');
  assert(!(await page.evaluate(() => window.__rally.car.onRoof)), 'R puts it on its wheels');

  // ---- the lap clock
  await page.keyboard.press('Backspace');
  const L = await page.evaluate(() => window.__rally.stage.length);
  let lap = await carry(page, L - 12, L + 12);
  assert(lap.started && lap.counts, 'the clock starts at the line');
  lap = await carry(page, 12, L + 12);
  assert(lap.last > 3, 'a lap was timed');
  const best = await stored(page, 'best:loop:hardpack');
  assert(best, 'the best lap is kept');
  await carry(page, 12, 200);
  lap = await carry(page, 700, L + 12);
  assert.strictEqual(await stored(page, 'best:loop:hardpack'), best, 'a shortcut must not be kept');

  // ---- the workshop
  await page.evaluate(() => window.__rally.loop.start());
  await page.keyboard.press('KeyT');
  await page.evaluate(() => window.__rally.put(window.__rally.stage.at(60)));
  await drive(page, { throttle: 1, steer: 0.5 }, 2.5);
  await shot('workshop');
  const grip = page.locator('.rl-slider', { hasText: 'Grip' }).first().locator('input');
  await grip.evaluate((el) => {
    el.focus();
    el.value = '1';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(50);
  assert.strictEqual(await page.evaluate(() => Rally.SURFACES.hardpack.mu), 1);
  assert(await page.evaluate(() => window.__rally.panel.tuned && !document.querySelector('.rl-panel').contains(document.activeElement)), 'a slider must give the keys back');
  const quick = await page.evaluate(() => { const r = window.__rally; r.car.spec.power = 1; return Rally.curve(Rally.SURFACES.hardpack, 1); });
  assert(Math.abs(quick - 1) < 0.001);
  await page.click('text=Copy settings');
  await sleep(50);
  assert.deepStrictEqual(JSON.parse(await page.locator('.rl-text').inputValue()), { surfaces: { hardpack: { mu: 1 } } });
  await carry(page, L - 12, L + 12);
  await carry(page, 12, L + 12, 30);
  assert.strictEqual(await stored(page, 'best:loop:hardpack'), best, 'a lap with changed settings must not be kept');

  // ---- a gamepad: half a trigger is half the gas
  await page.evaluate(() => {
    const button = (value) => ({ value, pressed: value > 0.5 });
    const pad = { connected: true, mapping: 'standard', axes: [-0.6, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => button(i === 7 ? 0.5 : 0)) };
    navigator.getGamepads = () => [pad, null, null, null];
    const r = window.__rally;
    r.put(r.stage.at(60));
    r.loop.stop();
    for (let i = 0; i < 30; i++) r.frame(1 / 60);
    window.__padRaw = { ...r.raw };
    navigator.getGamepads = () => [];
  });
  const pad = await page.evaluate(() => window.__padRaw);
  assert(pad.analog && pad.throttle === 0.5 && pad.steer > 0.3 && pad.steer < 0.6, `gamepad: ${JSON.stringify(pad)}`);

  // ---- settings survive, and the workshop can be put back
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForSelector('.hero');
  await open(page);
  assert.strictEqual(await page.evaluate(() => Rally.SURFACES.hardpack.mu), 1, 'changed settings are kept');
  await page.click('.btn--primary');
  await page.click('text=Put all back');
  assert.strictEqual(await page.evaluate(() => Rally.SURFACES.hardpack.mu), 0.68);
  assert(!(await page.evaluate(() => window.__rally.panel.tuned)));
  await page.keyboard.press('KeyT');

  // ---- the stage: a countdown, notes, and a finish
  await page.evaluate(() => window.__rally.menu());
  await page.click('text=Mixed stage');
  await page.click('.kit-panel >> text=Settings');
  await page.click('.kit-seg__btn:text-is("mph")');
  await sleep(300);
  await shot('settings');
  await page.click('text=Done');
  await page.click('.btn--primary');
  assert.strictEqual(await page.evaluate(() => window.__rally.mode), 'count');
  const line = await drive(page, { throttle: 1 }, 2.5);
  assert(line.kmh < 1, 'the car waits for the countdown');
  const off = await drive(page, { throttle: 1 }, 4);
  assert(off.kmh > 60 && off.mode === 'drive', 'and then goes');
  assert.strictEqual(await text(page, '.rl-unit'), 'mph');
  assert(Math.abs(+(await text(page, '.rl-speed')) - off.kmh / 1.609) < 2, 'speed in mph');
  assert(await page.locator('.rl-note-card').count(), 'pace notes');
  const S = await page.evaluate(() => window.__rally.stage.length);
  for (const [name, s] of [['stage-forest', 780], ['stage-hairpin', 1520], ['stage-snow', 2560]]) {
    await page.evaluate((s) => window.__rally.put(window.__rally.stage.at(s)), s);
    await drive(page, { throttle: 1 }, 2.2);
    await shot(name);
  }
  await page.evaluate(() => window.__rally.start());
  await drive(page, {}, 3.2);
  const end = await carry(page, 14, S);
  assert.strictEqual(end.mode, 'done');
  await sleep(300);
  await shot('finish');
  assert(await stored(page, 'best:mixed:built'), 'the stage time is kept');

  await page.click('text=Change road');
  await page.click('.kit-panel >> text=Menu');
  await page.waitForSelector('.hero');
}, { args: GL, query: '?debug' });

// ---------------------------------------------------------------- sound: on, driving, sliding, off. Nothing may throw.
run('rally-sound', async (page) => {
  await open(page);
  await page.evaluate(() => {
    window.__rally.prefs.sound = 'on';
  });
  await page.click('.btn--primary');
  await drive(page, { throttle: 1 }, 3);
  await drive(page, { throttle: 0, steer: 1, handbrake: 1 }, 1.5);
  await page.evaluate(() => {
    const r = window.__rally;
    for (const type of ['shift', 'land', 'hit', 'scrape', 'limiter']) r.car.events.push({ type, force: 1 });
    r.sound.frame(r.car);
    r.loop.start();
  });
  await page.keyboard.press('KeyM');
  assert.strictEqual(await page.evaluate(() => window.__rally.sound.on), false);
}, { args: [...GL, '--autoplay-policy=no-user-gesture-required'], query: '?debug' });
