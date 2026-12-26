// Rally's weather and its real picture, in the browser: all five kinds on all three roads, what rain does to the road and
// to a lap time, paints, the three pictures, a PC that is too old for the real one, and a recording made in the rain.
// ?fancy asks for the real picture where there is no graphics chip. Pictures: shots/rally-weather-*.png
const assert = require('assert');
const path = require('path');
const { run } = require('./harness.cjs');
const { readTape, replay } = require('./rally-tape.cjs');
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const O = { args: GL, query: '?debug&fancy', viewport: { width: 800, height: 450 } };

const open = async (page) => {
  await page.evaluate(() => (location.hash = '#/play/rally'));
  await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
  await page.evaluate(() => {
    const r = window.__rally;
    r.loop.stop();
    // A picture takes about a second without a graphics chip, so nothing here draws one more than it needs.
    /** Drive for so many seconds and draw only the last picture, or none. */
    window.go = (keys, seconds, seen = true) => {
      const { renderer } = r.view;
      const draw = renderer.render;
      renderer.render = () => {};
      r.pilot = () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false, ...keys });
      for (let t = 0; t < seconds - 1e-6; t += 1 / 60) r.frame(1 / 60);
      if (seen) renderer.render = draw;
      r.pilot = () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0 });
      r.frame(1 / 60);
      renderer.render = draw;
      r.readouts();
      return [r.car.x, r.car.z, r.car.speed];
    };
    window.begin = (s) => {
      r.start();
      r.loop.stop();
      r.run.count = 0;
      r.car.hold = false;
      window.go({}, 0.1, false);
      r.put(r.stage.at(s));
      r.view.cut = true;
    };
    /** Average colour of a part of the picture (shares of its width and height, from the bottom left), and how much it differs in it.
     *  Only of a picture that was drawn in the same call of evaluate. */
    window.look = (x0, y0, x1, y1) => {
      const gl = r.view.renderer.getContext();
      const [W, H] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const [w, h] = [Math.round((x1 - x0) * W), Math.round((y1 - y0) * H)];
      const px = new Uint8Array(4 * w * h);
      gl.readPixels(Math.round(x0 * W), Math.round(y0 * H), w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const rgb = [0, 0, 0];
      let two = 0;
      let grey = 0;
      for (let i = 0; i < px.length; i += 4) {
        const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
        two += l * l;
        grey += Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]);
        for (let c = 0; c < 3; c++) rgb[c] += px[i + c];
      }
      const n = px.length / 4;
      const light = (rgb[0] + rgb[1] + rgb[2]) / 3 / n;
      return { rgb: rgb.map((v) => v / n), light, spread: Math.sqrt(two / n - light * light), colour: grey / n };
    };
  });
};
const ALL = ['clear', 'evening', 'rain', 'night', 'fog'];
// node dev/tests/t-rally-weather.cjs [roads|menu|old]: one part. Without a name all three, side by side.
const part = process.argv[2];
const only = (name, ...test) => (!part || part === name ? run(...test) : 0);

only('roads', 'rally-weather', async (page, { shot }) => {
  await open(page);
  const now = () => page.evaluate(() => { const r = window.__rally; return { weather: r.stage.weather, on: r.view.skin?.weather, broken: r.view.skin?.broken, picture: r.picture, tell: document.querySelector('.rl-tell').textContent, counts: r.run.counts, under: document.querySelector('.rl-under').textContent }; });
  assert.strictEqual((await now()).picture, 'full', 'the real picture, because the address asks for it');
  assert.strictEqual(await page.locator('.kit-option:has-text("Weather") .kit-seg__btn').count(), 5, 'five kinds of weather to choose from');

  // ---- N goes through them while driving. Rain is wet ground, and a lap cannot be half wet.
  await page.evaluate(() => window.begin(300));
  await page.evaluate(() => window.go({ throttle: 1 }, 2, false));
  const seen = {};
  for (const id of ['evening', 'rain', 'night', 'fog', 'clear']) {
    await page.evaluate(() => { const r = window.__rally; r.run.time = 5; r.run.counts = true; });
    await page.keyboard.press('KeyN');
    await page.evaluate(() => window.go({}, 0.05, false));
    const n = await now();
    assert(n.weather === id && n.on === id && !n.broken, `N should bring ${id}: ${JSON.stringify(n)}`);
    assert.strictEqual(n.under, id === 'rain' ? 'Wet hard gravel' : 'Hard gravel', `the ground in the ${id}`);
    assert.strictEqual(n.counts, !['rain', 'night'].includes(id), `a lap that ${id} came into ${n.counts ? 'counts' : 'does not count'}`);
    seen[id] = await page.evaluate(() => (window.__rally.put(window.__rally.stage.at(300)), window.go({ throttle: 0.4 }, 0.4), { sky: window.look(0, 0.75, 0.6, 1), road: window.look(0.1, 0.02, 0.3, 0.25), far: window.look(0, 0.5, 1, 0.7), car: window.look(0.45, 0.25, 0.55, 0.42) }));
  }
  const s = JSON.stringify(seen, (k, v) => (typeof v === 'number' ? Math.round(v) : v));
  console.log('[rally-weather]', s);
  assert(seen.rain.road.colour < 8 && seen.rain.sky.colour < 20 && seen.rain.car.colour > 25, `rain is grey and only the car has colour: ${s}`);
  assert(seen.night.road.light < seen.evening.road.light * 0.75 && seen.night.sky.light < seen.clear.sky.light * 0.8 && seen.night.sky.rgb[2] > seen.night.sky.rgb[0] + 30, `night is dark and blue: ${s}`);
  assert(seen.fog.far.spread < seen.clear.far.spread * 0.6, `fog hides what is far: ${s}`);
  assert(seen.evening.road.rgb[0] > seen.evening.road.rgb[2] * 1.3, `the evening is warm: ${s}`);
  for (const id of ALL) assert(seen[id].road.light > 22, `${id}: too dark to see the road: ${s}`);

  // ---- every road, and snow and mud laid over one
  for (const [i, [id, road, at, surface]] of [['clear', 'mixed', 2560], ['evening', 'mixed', 760], ['rain', 'mixed', 1900], ['night', 'rough', 240], ['fog', 'mixed', 1500], ['rain', 'loop', 300, 'mud'], ['clear', 'loop', 1000, 'snow'], ['evening', 'loop', 300, 'tarmac']].entries()) {
    const light = await page.evaluate(([id, road, at, surface]) => {
      const r = window.__rally;
      if (r.prefs.road !== road) {
        Object.assign(r.prefs, { road, surface: road === 'loop' ? 'hardpack' : 'built' });
        r.menu();
      }
      r.turn(id);
      window.begin(at);
      if (surface) r.lay(surface);
      window.go({ throttle: 1 }, 1.6);
      document.querySelector('.rl-tell').hidden = true;
      return { ...window.look(0.05, 0.02, 0.95, 0.98), broken: r.view.skin.broken, trees: r.view.skin.wood.counts.trees, all: r.stage.trees.length };
    }, [id, road, at, surface]);
    assert(light.light > 20 && light.light < 235 && light.spread > 12 && !light.broken, `${id} on ${road}: ${JSON.stringify(light)}`);
    assert.strictEqual(light.trees, light.all, 'every tree you can hit is drawn');
    // Snow on snow: the road still has to stand out from the land beside it.
    if (surface === 'snow') {
      const [road, land] = await page.evaluate(() => window.__rally.view.frame(0, window.__rally.car) || [window.look(0.33, 0.36, 0.38, 0.41), window.look(0.16, 0.36, 0.21, 0.41)]);
      assert(road.light < land.light - 12, `a road of snow looks like the snow beside it: ${road.light.toFixed(0)} and ${land.light.toFixed(0)}`);
      console.log(`[rally-weather] a road of snow is ${(land.light - road.light).toFixed(0)} darker than the land`);
    }
    await shot(`${i}-${id}-${road}${surface ? `-${surface}` : ''}`);
  }
}, O);

only('menu', 'rally-weather-menu', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => window.__rally.loop.stop());
  // ---- the picture may not change how the car drives
  const drive = (picture) => page.evaluate(async (picture) => {
    const r = window.__rally;
    await r.setPicture(picture);
    window.begin(300);
    window.go({ throttle: 1 }, 3, false);
    return window.go({ throttle: 0.5, steer: 0.3 }, 1.5, picture !== 'plain');
  }, picture);
  const full = await drive('full');
  assert.deepStrictEqual(await drive('light'), full, 'the lighter picture drives the same');
  assert.deepStrictEqual(await drive('plain'), full, 'the plain picture drives the same');
  assert(full[2] > 12);

  // ---- the plain picture has weather too
  const plain = await page.evaluate(() => Object.fromEntries(['clear', 'evening', 'rain', 'night', 'fog'].map((id) => (window.__rally.turn(id), window.go({}, 0), [id, window.look(0, 0.8, 0.5, 1).rgb.map(Math.round).join()]))));
  assert.strictEqual(new Set(Object.values(plain)).size, 5, `five skies: ${JSON.stringify(plain)}`);
  await page.evaluate(() => window.__rally.turn('fog'));
  await shot('plain-fog');

  // ---- settings: the picture, and paint for the car (only where it shows)
  await page.evaluate(() => { window.__rally.turn('clear'); window.__rally.menu(); });
  await page.click('.kit-panel >> text=Settings');
  await page.click('.kit-option:has-text("Picture") .kit-seg__btn:text-is("Full")');
  await page.waitForFunction(() => window.__rally.picture === 'full');
  await page.click('text=Done');
  await page.click('.kit-panel >> text=Settings');
  const colours = [];
  for (const paint of await page.evaluate(() => Object.values(window.Rally.PAINTS).map((q) => q.name))) {
    await page.click(`.kit-option:has-text("Paint") .kit-seg__btn:text-is("${paint}")`);
    colours.push(await page.evaluate(() => window.__rally.view.frame(0, window.__rally.car) || window.look(0.45, 0.2, 0.55, 0.45).rgb.map(Math.round)));
  }
  assert.strictEqual(new Set(colours.map(String)).size, 5, `five paints: ${JSON.stringify(colours)}`);
  await page.setViewportSize({ width: 1024, height: 600 });
  await shot('settings');
  const inView = (label) => page.locator('.kit-panel .btn, .kit-panel button').filter({ hasText: new RegExp(`^${label}$`) }).last().evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight);
  assert(await inView('Done'), 'Done is below the edge of a small laptop');
  assert(await page.locator('.kit-panel h2').evaluate((el) => el.getBoundingClientRect().top >= 0), 'and the top of the settings is above it');
  await page.click('text=Done');
  assert(await inView('Drive'), 'Drive is below the edge of a small laptop');
  await page.setViewportSize({ width: 800, height: 450 });

  // ---- a recording made in the rain, driven again from the file
  await page.click('.kit-option:has-text("Weather") .kit-seg__btn:text-is("Rain")');
  await page.click('.kit-panel button:text-is("Drive and record")');
  await page.evaluate(async () => {
    const r = window.__rally;
    r.loop.stop();
    const { renderer } = r.view;
    const draw = renderer.render;
    r.pilot = () => ({ steer: r.run.time % 2 < 0.5 ? 1 : 0, throttle: 1, brake: 0, handbrake: 0, analog: false });
    for (let i = 0; i < 130; i++) {
      renderer.render = i % 26 ? () => {} : draw; // a few pictures are enough
      r.frame(1 / 30);
      if (i % 26 === 0) await new Promise((done) => setTimeout(done));
    }
    renderer.render = draw;
  });
  await page.keyboard.press('KeyV');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Save file')]);
  const to = path.join(__dirname, 'shots', 'rally-weather.zip');
  await download.saveAs(to);
  const tape = readTape(to);
  assert.strictEqual(tape.drive.starts[0].about.weather, 'rain', 'the recording says that it rained');
  const wet = replay(tape);
  let dry = 0;
  replay(tape, { change: { weather: 'clear' }, seen: (f, car) => (dry = Math.max(dry, Math.hypot(car.x - f.x, car.z - f.z))) });
  assert(wet < 0.002 && dry > 0.2, `driven again it is ${wet} m off in the rain and ${dry} m in the dry`);

  // ---- leave and come back: the choice is kept
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForSelector('.hero');
  await open(page);
  assert.deepStrictEqual(await page.evaluate(() => [window.__rally.stage.weather, window.__rally.picture, window.__rally.prefs.paint]), ['rain', 'full', 'pine']);
}, O);

// ---------------------------------------------------------------- a PC that cannot show it gets the plain picture, and is told so
only('old', 'rally-weather-old', async (page) => {
  await page.evaluate(() => {
    const ask = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      return name === 'EXT_color_buffer_float' ? null : ask.call(this, name);
    };
  });
  await open(page);
  const old = await page.evaluate(() => ({ picture: window.__rally.picture, tell: document.querySelector('.rl-tell').textContent, wait: document.querySelector('.rl-wait').hidden, sky: window.__rally.view.frame(0, window.__rally.car) || window.look(0, 0.8, 0.5, 1).light }));
  assert(old.picture === 'plain' && /plain one/.test(old.tell) && old.wait && old.sky > 100, `the plain picture instead: ${JSON.stringify(old)}`);
}, O);
