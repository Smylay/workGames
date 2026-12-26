// Rally's recordings: record a drive in the browser with keys, a gamepad's half presses, resets and changed settings, save
// it, and drive it again in Node from the file alone. It has to come out in the same place. Pictures: shots/rally-tape-*.png
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { run, sleep } = require('./harness.cjs');
const { readTape, replay, slides, fromFrames, speedOf } = require('./rally-tape.cjs');
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const FILES = path.join(__dirname, 'shots');

const open = async (page) => {
  await page.evaluate(() => (location.hash = '#/play/rally'));
  await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 30000 });
};
/** Frames of the real game, with the clock in our hands: `keys` for so many seconds. */
const drive = (page, keys, seconds) =>
  page.evaluate(async ([keys, seconds]) => {
    const r = window.__rally;
    r.loop.stop();
    r.pilot = () => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false, ...keys });
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) {
      r.frame(1 / 60);
      if (r.tape.pictures % 20 === 0) await new Promise((done) => setTimeout(done)); // let the sheets be written
    }
    r.pilot = null;
    return { kmh: r.car.speed * 3.6, slide: r.car.slide, mode: r.mode, s: r.run.s };
  }, [keys, seconds]);
const press = async (page, key) => {
  await page.evaluate(() => (window.__rally.loop.running ? 0 : (window.__rally.pilot = null)));
  await page.keyboard.press(key);
};
const save = async (page, name, words) => {
  if (words) await page.locator('.rl-words').fill(words);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Save file')]);
  const to = path.join(FILES, name);
  await download.saveAs(to);
  return { to, called: download.suggestedFilename() };
};

run('rally-tape', async (page, { shot }) => {
  await open(page);
  const box = page.locator('.kit-panel button').filter({ hasText: /^Drive and record$/ });
  assert(await box.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight), 'the button to record is below the edge of the screen');
  await box.click();
  await page.setViewportSize({ width: 960, height: 600 }); // fewer pixels to draw without a graphics chip
  assert(await page.evaluate(() => window.__rally.tape.on), 'it records from the start');

  // ---- real keys and the real clock
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.__rally.car.speed > 4, null, { timeout: 30000 });
  await page.keyboard.down('KeyA');
  await sleep(700);
  await shot('recording');
  await page.keyboard.up('KeyA');
  await page.keyboard.up('ArrowUp');

  await page.setViewportSize({ width: 560, height: 350 });

  // ---- everything that breaks into a drive: a mark, a reset, other brakes, another road, a slider, gears by hand
  await drive(page, { throttle: 1 }, 2);
  await press(page, 'KeyF');
  await drive(page, { throttle: 0.713, steer: -0.381, analog: true }, 0.8);
  await drive(page, { throttle: 1, steer: 1, handbrake: 1 }, 1.2);
  await press(page, 'KeyX');
  await drive(page, { throttle: 1, steer: -1 }, 0.8);
  await press(page, 'KeyG');
  await press(page, 'KeyB');
  await drive(page, { brake: 1, steer: 1 }, 0.7);
  await press(page, 'Digit4');
  await drive(page, { throttle: 1 }, 1);
  await press(page, 'KeyR');
  await page.evaluate(() => {
    const r = window.__rally;
    r.panel.open = true;
    const input = [...document.querySelectorAll('.rl-slider input')].find((q) => q.getAttribute('aria-label') === 'Rear springs');
    input.value = 61000;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await drive(page, { throttle: 1, steer: 1 }, 1.4);
  await page.evaluate(() => {
    const r = window.__rally;
    r.panel.open = false;
    r.prefs.gears = r.driver.gears = 'manual';
  });
  await press(page, 'KeyE');
  await drive(page, { throttle: 1 }, 1.2);
  const end = await page.evaluate(() => ({ x: window.__rally.car.x, y: window.__rally.car.y, z: window.__rally.car.z, pictures: window.__rally.tape.pictures }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await press(page, 'KeyV');
  assert.strictEqual(await page.locator('.rl-words').inputValue(), '', 'the key that stops it is not typed into the box');
  await sleep(200);
  await shot('save');
  const { to, called } = await save(page, 'rally-tape.zip', 'It went “round” on me');
  assert(/^rally-\d{4}-\d\d-\d\d-\d{6}\.zip$/.test(called), `the file is called ${called}`);
  await page.waitForSelector('text=Recording saved');
  await shot('saved');
  await page.click('text=Go on');
  await page.setViewportSize({ width: 640, height: 400 });
  assert.strictEqual(await page.evaluate(() => window.__rally.mode), 'paused', 'and back to the drive');

  // ---- the file
  execFileSync('python3', ['-I', '-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None', to]); // somebody else's idea of a zip
  const tape = readTape(to);
  const { drive: d, frames, files } = tape;
  assert.strictEqual(d.words, 'It went “round” on me');
  assert.strictEqual(d.events.filter((e) => e.type === 'wrong').length, 1, 'the marked moment');
  assert(d.screen.gpu, 'which graphics chip');
  assert.strictEqual(frames.length, d.frames);
  const sheets = Object.keys(files).filter((k) => /^pictures\/\d+\.jpg$/.test(k));
  assert.strictEqual(sheets.length, Math.ceil(end.pictures / 20), 'a sheet for every 20 pictures');
  for (const k of sheets) assert(files[k][0] === 0xff && files[k][1] === 0xd8 && files[k].length > 8000, `${k} is not a picture`);
  const timed = frames.filter((f) => f.dt_ms > 16 && f.dt_ms < 17);
  const rate = timed.filter((f) => f.picture).length / (timed.length / 60);
  assert(rate > 18.5 && rate < 21.5, `${rate.toFixed(1)} pictures a second`);
  assert(Object.values(frames[40]).every((v) => v === null || typeof v === 'string' || Number.isFinite(v)), `every number is a number: ${JSON.stringify(frames[40])}`);
  // the pictures are of the game, not black: a black sheet of this size is under 30 KB
  fs.writeFileSync(path.join(FILES, 'rally-tape-sheet.jpg'), files['pictures/003.jpg']);
  assert(files['pictures/003.jpg'].length > 50000, 'the third sheet is empty');

  // ---- driven again from the file
  const off = replay(tape);
  assert(off < 0.001, `driven again it ends up ${(off * 1000).toFixed(1)} mm away`);
  const last = frames.at(-1);
  assert(Math.hypot(last.x - end.x, last.y - end.y, last.z - end.z) < 0.001, 'the last line is where the car was');
  assert(slides(fromFrames(frames)).length, 'it was sideways in there somewhere');
  assert(speedOf(frames).fps > 0);
  // Other settings must change something, or the replay is only playing back the recording.
  let far = 0;
  replay(tape, { change: { grip: 'lots' }, seen: (f, car) => (far = Math.max(far, Math.hypot(car.x - f.x, car.z - f.z))) });
  assert(far > 0.3, `with other grip it goes ${far.toFixed(2)} m elsewhere`);
  replay(tape, { change: { 'surfaces.gravel.mu': 0.9 } });
  assert.throws(() => replay(tape, { change: { 'spec.nothing': 1 } }), /no such number/);
  for (const args of [[], ['from', '2', 'to', '3'], ['what-if', 'steering=full']]) assert(execFileSync(process.execPath, [path.join(__dirname, 'rally-tape.cjs'), to, ...args]).length > 200, `the reader has nothing to say: ${args}`);

  // ---- over the finish while recording, and thrown away
  await page.click('text=Change road');
  await page.click('.kit-seg__btn:text-is("Mixed stage")').catch(() => page.locator('.kit-seg__btn').nth(1).click());
  await page.click('text=Drive and record');
  await drive(page, {}, 3.2);
  await page.evaluate(() => { const r = window.__rally; r.put(r.stage.at(r.stage.length - 40)); r.run.s = r.stage.length - 40; });
  for (let i = 0; i < 12 && (await drive(page, { throttle: 1 }, 1)).mode === 'drive'; i++);
  assert.strictEqual(await page.evaluate(() => window.__rally.mode), 'done');
  await page.click('text=Save the recording');
  await page.click('text=Throw it away');
  assert(await page.locator('.kit-panel >> text=In Progress Rally Game').count(), 'back on the start screen');
  assert(!(await page.evaluate(() => window.__rally.tape.full)));

  // ---- a full recording stops by itself and waits; leaving the game does not lose it
  await page.click('text=Drive and record');
  await drive(page, { throttle: 1 }, 3.5);
  await page.evaluate(() => window.__rally.tape.stop());
  await drive(page, { throttle: 1 }, 0.2);
  assert.match(await page.locator('.rl-tape').innerText(), /is full/);
  const [left] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => (location.hash = '#/'))]);
  await left.saveAs(path.join(FILES, 'rally-tape-left.zip'));
  assert(replay(readTape(path.join(FILES, 'rally-tape-left.zip'))) < 0.001);
}, { args: GL, query: '?debug' });
