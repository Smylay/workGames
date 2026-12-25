// The horse viewer (dev/viewer/horse.html), which draws everything in games/_shared/horse: every movement, age,
// outfit, coat and view paints a horse without an error, the buttons do what they say, and it fits a phone.
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');
const { run } = require('./harness.cjs');
const PAGE = pathToFileURL(path.resolve(__dirname, '..', 'viewer', 'horse.html')).href;

const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const open = async (page) => {
  await page.goto(PAGE);
  await page.waitForFunction(() => document.getElementById('wait').hidden);
  await page.evaluate(() => {
    window.horseStop = true; // the test moves time on by itself
    window.horseViewer.scale = 0.3;
    window.press = (id, v) => document.querySelector(`#${id} [data-v="${v}"]`).click();
    /** Move on until `until` says so, or for some seconds, then paint. */
    window.on = (until, most = 30) => {
      const lead = () => window.horseCast()[0].moves;
      const seen = new Set();
      let t = 0;
      for (; t < most && !(until && until(lead())); t += 1 / 60) {
        window.horseFrameQuick(1 / 60);
        seen.add(lead().doing === 'go' ? lead().gait : lead().doing);
      }
      window.horseViewer.jumpCut = true;
      window.horseFrame(1 / 60);
      return { seen: [...seen], t, doing: document.getElementById('doing').textContent, facts: document.getElementById('facts').textContent };
    };
    /** Share of the picture that differs from the same picture with the horses hidden. */
    window.drawn = () => {
      const c = document.getElementById('live');
      const read = () => {
        const s = document.createElement('canvas');
        [s.width, s.height] = [160, 90];
        const g = s.getContext('2d');
        g.drawImage(c, 0, 0, 160, 90);
        return g.getImageData(0, 0, 160, 90).data;
      };
      window.horseFrame(0);
      const a = read();
      for (const h of window.horseCast()) h.rig.group.visible = false;
      window.horseFrame(0);
      const b = read();
      for (const h of window.horseCast()) h.rig.group.visible = true;
      window.horseFrame(0);
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
      return n / (a.length / 4);
    };
  });
};

const moves = run('horse-viewer', async (page, { shot }) => {
  await open(page);
  const doing = {};
  for (const [does, want] of [['walk', 'Walk'], ['trot', 'Trot'], ['canter', 'Canter'], ['gallop', 'Gallop'], ['halt', 'Standing'], ['graze', 'Grazing']]) {
    const r = await page.evaluate((v) => (press('gait', v), on(null, 7)), does);
    assert(r.doing.startsWith(want), `${does}: the page says ${r.doing}`);
    doing[does] = await page.evaluate(() => drawn());
    assert(doing[does] > 0.05, `${does}: only ${doing[does]} of the picture is horse`);
  }
  await shot('graze');
  for (const [does, want] of [['jump', 'Jumping'], ['refuse', 'Refusing']]) {
    const r = await page.evaluate((v) => (press('gait', v), on((m) => m.doing === v)), does);
    assert.strictEqual(r.doing, want);
    assert(await page.evaluate(() => horseCast()[0].rig.seat.rider), 'she should be riding');
    await page.evaluate(() => on(null, 0.45));
    await shot(does);
  }
  // after a refusal it turns round and tries again
  const again = await page.evaluate(() => (on((m) => m.doing === 'halt'), on((m) => m.doing === 'refuse')));
  assert.strictEqual(again.doing, 'Refusing', 'it should come round and refuse again');
  // the keys, for a focused picture
  await page.evaluate(() => (press('gait', 'halt'), on(null, 4)));
  await page.focus('#live');
  await page.keyboard.down('ArrowUp');
  const off = await page.evaluate(() => on(null, 2));
  await page.keyboard.up('ArrowUp');
  assert(/Walk|Trot|Canter/.test(off.doing), `the up key: ${off.doing}`);
}, { args, viewport: { width: 1000, height: 760 } });

const looks = run('horse-looks', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => (press('gait', 'trot'), on(null, 1)));
  for (const wear of ['saddle', 'collar', 'none', 'rider']) {
    const r = await page.evaluate((v) => (press('wear', v), on(null, 0.2), { rider: horseCast()[0].rig.seat.rider, horse: drawn() }), wear);
    assert.strictEqual(!!r.rider, wear === 'rider', `${wear}: rider ${r.rider}`);
    assert(r.horse > 0.05, wear);
  }
  for (const view of ['front', 'behind', 'above', 'her', 'head', 'side']) {
    const n = await page.evaluate((v) => (press('view', v), on(null, 0.2), drawn()), view);
    assert(n > 0.03, `${view}: ${n}`);
    if (view === 'her' || view === 'head') await shot(view);
  }
  const seen = new Set();
  for (const coat of await page.evaluate(() => [...document.querySelectorAll('#coat [data-v]')].map((b) => b.dataset.v))) {
    seen.add(await page.evaluate((v) => (press('coat', v), horseFrame(0), document.getElementById('live').toDataURL()), coat));
  }
  assert.strictEqual(seen.size, 13, 'each coat should look different');
  let tall = 0;
  for (const age of ['0', '0.5', '1', '2', '4']) {
    const r = await page.evaluate((v) => (press('age', v), on(null, 3), { high: horseCast()[0].rig.frame.height, rider: !!horseCast()[0].rig.seat.rider, horse: drawn() }), age);
    assert(r.high > tall && r.horse > 0.04, `${age} years: ${JSON.stringify(r)}`);
    assert.strictEqual(r.rider, age === '4', `${age} years: rider ${r.rider}`);
    tall = r.high;
  }
}, { args, viewport: { width: 1000, height: 760 } });

const family = run('horse-family', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => (press('mode', 'family'), on(null, 0.5)));
  assert.strictEqual(await page.evaluate(() => horseCast().length), 3);
  await shot('family');
  const text = () => page.evaluate(() => [document.getElementById('foalName').textContent, ...[...document.querySelectorAll('#odds tr')].map((r) => r.textContent)]);
  await page.selectOption('#mother', 'chestnut');
  await page.selectOption('#father', 'chestnut');
  const [foal, ...odds] = await text();
  assert.deepStrictEqual([foal, ...odds], ['Chestnut', 'Chestnut100%'], 'two chestnuts have only chestnuts');
  await page.selectOption('#father', 'cremello');
  assert.deepStrictEqual(await text(), ['Palomino', 'Palomino100%'], 'a cremello and a chestnut always have a palomino');
  // the foal runs a ring round its mother and touches neither parent
  const gap = await page.evaluate(() => {
    let least = 9;
    on((m) => {
      const [f, a, b] = horseCast().map((h) => h.moves.at);
      for (const p of [a, b]) {
        // the parent as a line from tail to nose
        const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
        const along = Math.max(-0.9, Math.min(1.3, (f.x - p.x) * c - (f.z - p.z) * s));
        least = Math.min(least, Math.hypot(f.x - p.x - along * c, f.z - p.z + along * s));
      }
      return m.at.heading > 6 && m.ask.speed === 0 && m.doing === 'halt';
    }, 60);
    return least;
  });
  assert(gap > 0.9, `the foal comes within ${gap.toFixed(2)} m of a parent`);
  for (const age of ['1', '4']) assert((await page.evaluate((v) => (press('years', v), on(null, 0.3), drawn()), age)) > 0.08);
}, { args, viewport: { width: 390, height: 844 } });

const fits = run('horse-widths', async (page) => {
  await open(page);
  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    for (const mode of ['family', 'ride']) {
      const over = await page.evaluate((m) => (press('mode', m), document.documentElement.scrollWidth - innerWidth), mode);
      assert(over <= 0, `${mode} at ${width}: ${over} px too wide`);
    }
  }
}, { args });
Promise.all([moves, looks, family, fits]);
