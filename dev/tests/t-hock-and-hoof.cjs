// Hock and Hoof in the browser, ridden with real keys and touches: a whole test from the menu to the judge's sheet, what is
// saved, riding free, pausing, the cameras, every horse and grade, and a phone both ways up.
const assert = require('assert');
const { run, sleep } = require('./harness.cjs');
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/hock-and-hoof'));
  await page.waitForFunction(() => window.__hockAndHoof, null, { timeout: 60000 });
  await page.evaluate(() => {
    const G = (window.G = window.__hockAndHoof);
    G.loop.stop(); // the software renderer is slow, so the test moves time on and paints only when it looks
    const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    window.tap = (code) => (send('keydown', code), send('keyup', code));
    window.go = (secs) => {
      for (let t = 0; t < secs; t += 1 / 60) G.step(1 / 60, false);
    };
    window.look = () => G.view.frame(1 / 60);
    /** Ride the test with the keys, as well as a careful person would. */
    window.rideOn = (secs) => {
      const { H } = G;
      const held = { steer: '', stride: '' };
      const hold = (what, code) => {
        if (held[what] === code) return;
        if (held[what]) send('keyup', held[what]);
        if (code) send('keydown', code);
        held[what] = code;
      };
      let wait = 0;
      let t = 0;
      for (; t < secs && G.mode === 'ride' && !G.judge.done; t += 1 / 60) {
        const { judge, test, rider } = G;
        const horse = G.view.horse;
        const q = test.path.at(judge.s + 1.8 + horse.speed * 0.7);
        const a = H.near(Math.atan2(-(q.z - horse.at.z), q.x - horse.at.x) - horse.at.heading);
        hold('steer', Math.abs(a) < 0.06 ? '' : a > 0 ? 'ArrowLeft' : 'ArrowRight');
        const next = test.changes.find((c) => c.s > judge.s - 0.5);
        const want = test.paceAt(judge.s);
        const gait = next && next.s - judge.s < (next.to === 'halt' ? horse.speed ** 2 / 5 + 1 : horse.speed * 0.5) ? next.to : want.gait;
        const by = H.GAITS.indexOf(gait) - rider.gait;
        if ((wait -= 1 / 60) <= 0 && by) tap(by > 0 ? 'ArrowUp' : 'ArrowDown'), (wait = 0.12);
        hold('stride', want.stride > 0 ? 'KeyE' : want.stride < 0 ? 'KeyQ' : '');
        G.step(1 / 60, false);
      }
      hold('steer', '');
      hold('stride', '');
      return t;
    };
    /** How many colours the picture has: 1 is an empty canvas. */
    window.colours = () => {
      look();
      const s = document.createElement('canvas');
      [s.width, s.height] = [64, 36];
      const g = s.getContext('2d');
      g.drawImage(document.querySelector('.hh-view'), 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return seen.size;
    };
  });
};
const button = (page, name) => page.click(`.kit-btn:text-is("${name}")`);
const pick = (page, name) => page.click(`.kit-seg__btn:text-is("${name}")`);
const text = (page, css) => page.textContent(css);
const saved = (page, key) => page.evaluate((k) => {
  const raw = Object.entries(localStorage).find(([n]) => n.includes('hock-and-hoof') && n.endsWith(k));
  return raw ? JSON.parse(raw[1]) : null;
}, key);

const whole = run('hock-ride', async (page, { shot }) => {
  await open(page);
  assert((await page.evaluate(() => colours())) > 25, 'the menu has a picture behind it');
  await shot('menu');
  await pick(page, 'Honey');
  await pick(page, 'Working');
  assert(/Knows her job/.test(await text(page, '.hh-horse')), 'the card tells about the horse picked');
  await button(page, 'Ride a test');
  assert.strictEqual(await text(page, '.kit-title'), 'How to ride', 'the first ride starts with how to ride');
  await button(page, 'Ride');
  assert.strictEqual(await page.evaluate(() => G.mode), 'ride');
  assert(/walk on/.test(await text(page, '.hh-hint')), 'she is told how to start');
  assert.strictEqual(await page.evaluate(() => (go(0.1), document.querySelector('.hh-now div').textContent)), 'Walk', 'the card starts with the walk up to the first letter');
  await page.evaluate(() => rideOn(25));
  await page.evaluate(() => look());
  await shot('riding');
  const seen = await page.evaluate(() => ({ marks: G.judge.marks.length, asked: document.querySelector('.hh-gaits .is-asked').textContent, s: G.judge.s }));
  assert(seen.s > 40 && seen.marks > 0, `the horse gets along: ${JSON.stringify(seen)}`);
  await page.evaluate(() => (rideOn(200), go(3)));
  const end = await page.evaluate(() => ({ mode: G.mode, score: G.judge && G.judge.score, marks: G.judge.marks.map((m) => `${m.mark} ${m.name}: ${m.note}`) }));
  assert.strictEqual(end.mode, 'over', `the test ends in the judge's sheet: ${JSON.stringify(end)}`);
  assert(end.score > 85, `a careful ride gets ${end.score}: ${end.marks.join(', ')}`);
  assert.strictEqual(await page.locator('.hh-list tr').count(), end.marks.length, 'every mark is on the sheet');
  assert((await text(page, '.hh-total')).includes(`${end.score}%`));
  await page.evaluate(() => look());
  await shot('sheet');
  const { honey } = await saved(page, 'horses');
  assert(honey.schooling > 0.85 && honey.best[2] === end.score && honey.rides === 1, `saved: ${JSON.stringify(honey)}`);
  // the buttons of the sheet are on the screen at a common laptop size
  await page.setViewportSize({ width: 1280, height: 640 });
  const low = await page.locator('.kit-btn').last().boundingBox();
  assert(low.y + low.height <= 640, 'the buttons of the sheet are on screen');
  await button(page, 'Same again');
  assert.strictEqual(await page.evaluate(() => G.mode), 'ride');
  await page.keyboard.press('KeyP');
  await button(page, 'Stop riding');
  assert(/Best so far/.test(await text(page, '.hh-horse')), 'the best is shown on the menu');
}, { args, query: '?debug' });

const free = run('hock-free', async (page, { shot }) => {
  await open(page);
  await button(page, 'Just ride');
  assert(await page.isHidden('.hh-now'), 'no test, no figure to read');
  // straight at the far end, at every gait, hands off: the horse turns away by itself
  for (const gait of [1, 2, 3, 4]) {
    const r = await page.evaluate((g) => {
      tap('ArrowUp');
      let least = 9;
      for (let i = 0; i < 24; i++) {
        go(0.5);
        const { x, z } = G.view.horse.at;
        least = Math.min(least, 30 - Math.abs(x), 15 - Math.abs(z));
      }
      return { least, gait: G.view.horse.gait, asked: G.rider.gait };
    }, gait);
    assert.strictEqual(r.asked, gait);
    assert(r.least > 0.55, `at a ${r.gait} it gets ${r.least.toFixed(2)} m from the rail`);
  }
  assert.strictEqual(await page.evaluate(() => G.view.horse.gait), 'gallop');
  for (const view of ['above', 'saddle', 'behind']) {
    await page.keyboard.press('KeyC');
    assert.strictEqual(await page.evaluate(() => G.view.camera), view);
    assert((await page.evaluate(() => (go(0.3), colours()))) > 25, `the ${view} camera shows something`);
    await shot(view);
  }
  // left is left
  const turned = await page.evaluate(() => {
    for (let i = 0; i < 3; i++) tap('ArrowDown');
    G.view.place(0, 0, 0);
    G.begin({ free: true });
    tap('ArrowUp');
    go(1.5);
    const from = G.view.horse.at.heading;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
    go(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft' }));
    return G.view.horse.at.heading - from;
  });
  assert(turned > 0.2, `the left key turns it ${turned.toFixed(2)} radians to the left`);
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => G.mode), 'paused');
  const was = await page.evaluate(() => (go(1), G.view.horse.at.x));
  assert.strictEqual(await page.evaluate(() => (go(1), G.view.horse.at.x)), was, 'nothing moves while paused');
  await pick(page, 'Above');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => `${G.mode} ${G.view.camera}`), 'ride above');
  // out to the menu and in again: nothing left running, the choices kept
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  assert.strictEqual(await page.evaluate(() => typeof window.__hockAndHoof), 'undefined');
  await open(page);
  assert.strictEqual((await saved(page, 'prefs')).camera, 'above');
  // the real loop, for a moment
  await page.evaluate(() => (G.begin({ free: true }), tap('ArrowUp'), G.loop.start()));
  await page.waitForFunction(() => G.view.horse.speed > 0.5, null, { timeout: 25000 }); // a few frames are enough
  await page.evaluate(() => G.loop.stop());
}, { args, query: '?debug' });

const phone = run('hock-phone', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => look());
  await shot('menu');
  await page.evaluate(() => ((G.prefs.seen = true), 0));
  await button(page, 'Ride a test');
  await page.evaluate(() => look());
  const fits = () => page.evaluate(() => {
    const boxes = ['.hh-now', '.hh-map', '.hh-pads', '.hh-tap', '.hh-gaits'].map((c) => [c, document.querySelector(c).getBoundingClientRect()]);
    const bad = [];
    for (const [c, b] of boxes) if (b.left < 0 || b.top < 0 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5) bad.push(`${c} is off the screen`);
    boxes.forEach(([c, a], i) => boxes.slice(i + 1).forEach(([d, b]) => {
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(`${c} covers ${d}`);
    }));
    return bad;
  });
  assert.deepStrictEqual(await fits(), []);
  for (let i = 0; i < 2; i++) await page.tap('.hh-pads button:text-is("Faster")');
  assert.strictEqual(await page.evaluate(() => (go(3), G.view.horse.gait)), 'trot');
  // drag to the left with a thumb, and let go
  const box = await page.locator('.hh-rein').boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height * 0.7 };
  const steer = await page.evaluate(({ x, y }) => {
    const rein = document.querySelector('.hh-rein');
    rein.setPointerCapture = () => {};
    const send = (type, dx) => rein.dispatchEvent(new PointerEvent(type, { pointerId: 5, clientX: x + dx, clientY: y, bubbles: true }));
    send('pointerdown', 0);
    send('pointermove', -40);
    go(0.6);
    const left = G.rider.steer;
    send('pointerup', -40);
    go(0.6);
    return [left, G.rider.steer];
  }, at);
  assert(steer[0] > 0.6 && Math.abs(steer[1]) < 0.05, `a drag steers, letting go stops: ${steer}`);
  await page.evaluate(() => look());
  await shot('riding');
  await page.setViewportSize({ width: 844, height: 390 });
  await sleep(300);
  assert.deepStrictEqual(await fits(), []);
  await page.evaluate(() => look());
  await shot('sideways');
  await page.tap('.hh-tap button:text-is("Pause")');
  assert.strictEqual(await page.evaluate(() => G.mode), 'paused');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, free, phone]);
