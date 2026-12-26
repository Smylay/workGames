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
  assert.strictEqual(await page.evaluate(() => window.__rally.driver.steering), 'full', 'the car catches its slides unless you ask for less help');

  // Every button of the start screen and the settings is in view on a small laptop.
  const inView = (label) => page.locator('.kit-panel .btn, .kit-panel button').filter({ hasText: new RegExp(`^${label}$`) }).last().evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight);
  assert(await inView('Drive'), 'Drive is below the edge of the screen');
  await page.click('.kit-panel >> text=Settings');
  assert(await inView('Done'), 'Done is below the edge of the screen');
  await page.click('text=Done');
  await page.click('.kit-seg__btn:text-is("Fierce")');
  assert.strictEqual(await page.evaluate(() => window.__rally.car.brakes.name), 'Fierce', 'brakes from the start screen');
  await page.click('.kit-seg__btn:text-is("Strong")');
  const gripNow = () => page.evaluate(() => { const r = window.__rally; return { on: r.car.grip.name, pref: r.prefs.grip, tell: document.querySelector('.rl-tell').textContent, counts: r.run.counts }; });
  assert.strictEqual((await gripNow()).on, 'More', 'the game starts with more grip than a real car has');
  await page.click('.kit-seg__btn:text-is("Lots")');
  assert.strictEqual((await gripNow()).on, 'Lots', 'grip from the start screen');
  await page.click('.kit-seg__btn:text-is("More")');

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

  // ---- brakes: B goes through them while driving, and a time belongs to the brakes it was driven with
  const brakes = () => page.evaluate(() => { const r = window.__rally; return { on: r.car.brakes.name, pref: r.prefs.brakes, tell: document.querySelector('.rl-tell').textContent, counts: r.run.counts }; });
  assert.strictEqual((await brakes()).on, 'Strong', 'the game starts with strong brakes');
  const stops = {};
  for (const name of ['Fierce', 'Swing', 'Locking', 'Real', 'Strong']) {
    await page.evaluate(() => { const r = window.__rally; r.run.time = 5; r.run.counts = true; r.loop.start(); });
    await page.keyboard.press('KeyB');
    const now = await brakes();
    assert(now.on === name && now.tell.startsWith(`${name} brakes`), `B should bring ${name}: ${JSON.stringify(now)}`);
    assert(!now.counts, 'a lap with two kinds of brakes must not be kept');
    // from the marked spot, so that every setting brakes at the same place and speed
    await page.keyboard.press('KeyG');
    const from = (await drive(page, {}, 0)).s;
    stops[name] = (await drive(page, { brake: 1 }, 1)).kmh;
    assert(from > 0);
    if (name === 'Fierce') await shot('brakes');
  }
  assert(stops.Fierce < stops.Strong - 3 && stops.Strong < stops.Real - 3, `after a second of braking: ${JSON.stringify(stops)} km/h`);

  // ---- grip: H goes through it in the same way, and more of it turns the car further from the same spot
  const turned = {};
  for (const name of ['Lots', 'Real', 'More']) {
    await page.evaluate(() => { const r = window.__rally; r.run.time = 5; r.run.counts = true; r.loop.start(); });
    await page.keyboard.press('KeyH');
    const now = await gripNow();
    assert(now.on === name && now.tell.startsWith(`Grip: ${name.toLowerCase()}, `), `H should bring ${name}: ${JSON.stringify(now)}`);
    assert(!now.counts, 'a lap with two kinds of grip must not be kept');
    await page.keyboard.press('KeyG');
    const from = await drive(page, {}, 0);
    const to = await drive(page, { steer: 1, throttle: 0.3 }, 2); // the spot is at 80 km/h: for the first second it only swings in
    turned[name] = Math.round(Math.atan2(Math.sin(to.heading - from.heading), Math.cos(to.heading - from.heading)) * 573) / 10;
    if (name === 'Lots') await shot('grip');
  }
  assert(turned.Lots > turned.More + 2 && turned.More > turned.Real + 2, `turned after 2 s: ${JSON.stringify(turned)} degrees`);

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
  assert(await stored(page, 'best:loop:hardpack:strong:more'), 'under the brakes and the grip it was driven with');
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.kit-hud__item, .kit-hud > *')].map((e) => e.textContent).find((t) => t.startsWith('Best')));
  const strong = await shown();
  await page.evaluate(() => window.__rally.loop.start());
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyB'); // from strong round to real
  assert((await shown()).includes('–') && !strong.includes('–'), `real brakes have a best of their own: ${strong}, ${await shown()}`);
  await page.keyboard.press('KeyB');
  assert.strictEqual(await shown(), strong, 'and strong ones still have theirs');
  await page.keyboard.press('KeyH');
  assert((await shown()).includes('–'), 'another grip has a best of its own');
  for (let i = 0; i < 2; i++) await page.keyboard.press('KeyH');
  assert.strictEqual(await shown(), strong, 'and more grip still has its own');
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

  // ---- whoever chose another steering help keeps it
  const home = async () => {
    await page.evaluate(() => (location.hash = '#/'));
    await page.waitForSelector('.hero');
  };
  const hands = () => page.evaluate(() => window.__rally.driver.steering);
  await home();
  await open(page);
  for (const [label, id] of [['Off', 'off'], ['Some', 'some'], ['Full', 'full']]) {
    await page.click('.kit-panel >> text=Settings');
await page.click(`.kit-seg[aria-label="Steering help"] .kit-seg__btn:text-is("${label}")`);
    await page.click('text=Done');
    assert.strictEqual(await hands(), id);
    await home();
    await open(page);
    assert.strictEqual(await hands(), id, `${label} stays when it was chosen`);
  }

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
  assert.strictEqual(await page.locator('.rl-unit').textContent(), 'mph');
  assert(Math.abs(+(await text(page, '.rl-speed')) - off.kmh / 1.609) < 2, 'speed in mph');
  assert(await page.locator('.rl-note-card').count(), 'pace notes');
  // Too fast for the corner ahead: its note turns red and says so, and goes back when the car is slow enough.
  const before = (metres, kmh) => page.evaluate(([metres, kmh]) => {
    const r = window.__rally;
    const { car, stage } = r;
    const p = stage.at(stage.notes.find((q) => q.type === 'corner' && q.grade <= 2 && q.s > 150).s - metres);
    r.put(p);
    const v = kmh / 3.6;
    Object.assign(car, { vx: Math.cos(p.heading) * v, vz: -Math.sin(p.heading) * v, gear: 3, gearTo: 3 });
    for (const w of car.wheels) w.spin = v / car.spec.wheel;
  }, [metres, kmh]);
  const red = () => page.locator('.rl-note-card.is-brake').allInnerTexts();
  await before(25, 105);
  await drive(page, {}, 0.1);
  assert.strictEqual((await red()).length, 1, 'one note is red');
  assert(/brake/i.test((await red())[0]) && !/\d m/i.test((await red())[0]), `the red note says what to do: ${await red()}`);
  await shot('brake');
  await before(25, 40);
  await drive(page, {}, 0.1);
  assert.deepStrictEqual(await red(), [], 'slow enough: no red note');
  assert(/\d m/i.test(await text(page, '.rl-notes')), 'and the metres are back');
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

  // ---- the rough road: drawn as it is driven, each tyre on show, and a table at the end
  await page.click('text=Change road');
  await page.click('.kit-seg__btn:text-is("Rough road")');
  await sleep(300);
  await shot('rough-menu');
  await page.click('.btn--primary');
  assert.strictEqual(await page.evaluate(() => window.__rally.stage.override), null, 'the rough road starts as it was built');
  const gaps = await page.evaluate(() => {
    // Look straight down at the road in every section: the picture must be where the tyres find the ground.
    const { stage, view } = window.__rally;
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const out = { road: Infinity };
    for (const q of stage.sections) {
      let worst = 0;
      let deep = 0;
      for (let k = 0; k < 60; k++) {
        const p = stage.at(q.from + 4 + ((q.to - q.from - 8) * (k + 0.37)) / 60);
        const d = -2.6 + ((k * 7) % 53) / 10;
        const x = p.x + Math.sin(p.heading) * d;
        const z = p.z + Math.cos(p.heading) * d;
        const i = stage.nearest(x, z);
        const want = stage.shapeAt(i, x, z) + stage.fineAt(i, x, z);
        ray.set(new THREE.Vector3(x, want + 3, z), down);
        ray.far = 3.5;
        view.detail(x, z); // far away the bumps are drawn coarser
        const hit = ray.intersectObjects(view.scene.children, true).find((h) => h.object.visible && h.object.geometry.attributes.color && h.object.geometry.index);
        worst = Math.max(worst, hit ? Math.abs(hit.point.y - want) : 9);
        deep = Math.max(deep, Math.abs(stage.fineAt(i, x, z)));
      }
      out[q.id] = { worst, deep };
    }
    delete out.road;
    return out;
  });
  assert.strictEqual(Object.keys(gaps).length, 8, 'eight kinds of bumps');
  for (const [id, { worst, deep }] of Object.entries(gaps)) assert(worst < Math.max(0.015, deep * 0.3), `${id}: the picture is ${(worst * 100).toFixed(1)} cm away from where the tyres find the ground`);
  await drive(page, {}, 3.2);
  await page.evaluate(() => { const r = window.__rally; r.panel.open = true; r.put(r.stage.at(60)); });
  await drive(page, { throttle: 0.6 }, 5);
  await shot('rough-washboard');
  const contact = await page.evaluate(() => {
    const { record, stage, car } = window.__rally;
    const i = stage.sections.findIndex((q) => q.id === 'washboard');
    return { tyres: record.report('washboard'), lately: [0, 1, 2, 3].map((q) => record.lately(q)), i, at: stage.within[stage.nearest(car.x, car.z)] };
  });
  assert(contact.tyres && contact.tyres.length === 4 && contact.tyres.every((t) => t.time > 0.5 && t.down > 0.5 && t.down < 1), `washboard should make every tyre skip a little: ${JSON.stringify(contact)}`);
  assert.strictEqual(contact.i, 0);
  const strips = () => page.evaluate(() => {
    const c = document.querySelectorAll('.rl-scope')[1];
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let load = 0, air = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) { if (px[i + 2] > 200 && px[i] < 90) load++; else if (px[i] > 190 && px[i + 1] < 90) air++; }
    return { load, air };
  });
  const inked = await strips();
  assert(inked.load > 800 && inked.air > 30, `the strips should show load and air: ${JSON.stringify(inked)}`);
  await page.evaluate(() => (window.__rally.panel.open = false));

  // twice to the finish, so that the second table shows what changed
  const ends = [];
  for (const kmh of [50, 60]) {
    ends.push(await page.evaluate((kmh) => {
      const r = window.__rally;
      r.start();
      r.loop.stop();
      const draw = r.view.renderer.render;
      r.view.renderer.render = () => {};
      r.pilot = () => {
        const { car, stage } = r;
        const p = stage.at(stage.locate(car.x, car.z).s + 6 + car.speed * 0.45);
        let e = Math.atan2(-(p.z - car.z), p.x - car.x) - car.heading;
        e = Math.atan2(Math.sin(e), Math.cos(e));
        return { steer: Math.max(-1, Math.min(1, e * 5)), throttle: car.speed * 3.6 < kmh ? 0.7 : 0.05, brake: car.speed * 3.6 > kmh + 6 ? 0.4 : 0, handbrake: 0, analog: true };
      };
      let t = 0;
      for (; t < 200 && r.mode !== 'done'; t += 1 / 30) r.frame(1 / 30);
      r.pilot = null;
      r.view.renderer.render = draw;
      return { t, mode: r.mode };
    }, kmh));
    assert.strictEqual(ends.at(-1).mode, 'done', `at ${kmh} km/h it did not reach the finish`);
  }
  await sleep(300);
  await shot('rough-finish');
  const rows = await page.locator('.rl-contact tbody tr').allInnerTexts();
  assert.strictEqual(rows.length, 8, 'a line for every section');
  assert(rows.every((r) => (r.match(/%/g) || []).length === 4), `four tyres in every line: ${JSON.stringify(rows)}`);
  assert(await page.locator('.rl-contact small').filter({ hasText: /[+−]\d/ }).count(), 'the change since the last run');
  await page.click('text=Copy these numbers');
  await sleep(100);
  const copied = await page.locator('.kit-overlay .rl-text').inputValue();
  assert(/Washboard, \d+, \d+ \d+ \d+ \d+/.test(copied) && /settings: normal/.test(copied), `the copied numbers: ${copied}`);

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
