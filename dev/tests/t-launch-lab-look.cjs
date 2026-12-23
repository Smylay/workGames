// Launch Lab's pixel-art look: the world is drawn into a 320 × 180 buffer in a fixed palette and
// scaled up. Stages every object at each altitude band and checks that the buffer only ever uses
// palette colours, that the sky darkens with height, that the dummy is drawn where it is, that a
// mine sets off the layered explosion and still launches the dummy, that the blast is visible during
// the hit-stop, that a tumbling dummy never sinks into the ground, that reduced motion removes the
// white flash, that every upgrade fits in the shop without scrolling, and that a five-figure price
// fits on its card beside the name.
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

const coins = (x, y, n = 4) => Array.from({ length: n }, (_, i) => ({ kind: 'coin', x: x + i * 34, y, r: 11 }));
const SCENES = {
  ground: { dummy: { x: 2000, y: 120 }, objects: [{ kind: 'trampoline', x: 1750 }, { kind: 'boostpad', x: 1850 }, { kind: 'mine', x: 1930 }, { kind: 'mud', x: 2050 }, { kind: 'spikes', x: 2170 }, { kind: 'geyser', x: 2280, rare: true }, { kind: 'ramp', x: 2450, rare: true }, { kind: 'relay', x: 2640, rare: true }, ...coins(1700, 60)] },
  'low-air': { dummy: { x: 3000, y: 300 }, objects: [{ kind: 'balloon', x: 2850, y: 330, r: 26 }, { kind: 'bird', x: 3120, y: 380, r: 24 }, ...coins(3050, 220)] },
  clouds: { dummy: { x: 5000, y: 900 }, objects: [{ kind: 'gust', x: 4900, y: 950, r: 40 }, { kind: 'storm', x: 5150, y: 1050, r: 54 }] },
  'jet-stream': { dummy: { x: 8000, y: 2200 }, objects: [{ kind: 'rocket', x: 7900, y: 2250, r: 44, phase: 0.5 }, { kind: 'rocket', x: 8250, y: 2150, r: 44, phase: 0.95 }, { kind: 'drone', x: 8400, y: 2300, r: 24 }, { kind: 'gem', x: 8100, y: 2050, r: 13 }] },
  space: { dummy: { x: 12000, y: 4200 }, objects: [{ kind: 'warp', x: 11900, y: 4250, r: 50, phase: 0.6 }, { kind: 'warp', x: 12300, y: 4100, r: 50, phase: 0.05 }, { kind: 'junk', x: 12150, y: 4350, r: 24 }, { kind: 'gem', x: 12100, y: 4000, r: 13 }] },
};

run(
  'll-look',
  async (page, { shot }) => {
    await page.evaluate(() => localStorage.removeItem('workgames:game:launch-lab:save'));
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('shop');
    const list = await page.evaluate(() => { const c = document.querySelector('.kit-content'); return { scroll: c.scrollHeight - c.clientHeight, items: document.querySelectorAll('.ll-item').length }; });
    assert(list.items === 7 && list.scroll <= 1, `all 7 upgrades should show without scrolling at 1280 × 800, got ${JSON.stringify(list)}`);
    const tight = await page.evaluate(() => [...document.querySelectorAll('.ll-item')].filter((el) => {
      const cost = el.querySelector('.ll-item__cost');
      const was = cost.textContent;
      cost.textContent = '$35,000';
      const out = cost.getBoundingClientRect().right > el.getBoundingClientRect().right - 8;
      cost.textContent = was;
      return out;
    }).map((el) => el.querySelector('.ll-item__name').textContent));
    assert(!tight.length, `a five-figure price does not fit on its card: ${tight.join(', ')}`);
    await page.getByRole('button', { name: /^Launch/ }).click();
    await sleep(300);
    // Read the game's buffer through a copy made for frequent reads, so the game's own canvas stays as it is.
    await page.evaluate(() => {
      const copy = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const cg = copy.getContext('2d', { willReadFrequently: true });
      window.__llRead = (x, y, w, h) => {
        cg.clearRect(0, 0, 320, 180);
        cg.drawImage(window.__launchLab.buffer, 0, 0);
        return cg.getImageData(x, y, w, h).data;
      };
    });

    /** Colours in the buffer that are not in the palette, plus the average brightness of the top rows. */
    const inspect = () =>
      page.evaluate(() => {
        const L = window.__launchLab;
        const d = window.__llRead(0, 0, 320, 180);
        const off = new Set();
        let top = 0;
        for (let i = 0; i < d.length; i += 4) {
          const hex = '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
          if (!L.PALETTE.includes(hex)) off.add(hex);
          if (i < 320 * 40 * 4) top += d[i] + d[i + 1] + d[i + 2];
        }
        return { off: [...off], top: top / (320 * 40 * 3) };
      });
    /** Palette colours drawn around the dummy's chest. */
    const atDummy = () =>
      page.evaluate(() => {
        const L = window.__launchLab;
        const p = L.bufferPoint(L.dummy.x, L.dummy.y);
        const d = window.__llRead(p.x - 4, p.y - 9, 9, 9);
        const set = new Set();
        for (let i = 0; i < d.length; i += 4) set.add('#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
        return [...set];
      });

    let lastTop = Infinity;
    for (const [name, scene] of Object.entries(SCENES)) {
      await page.evaluate((sc) => window.__launchLab.stage(sc), scene);
      await sleep(400);
      await shot(name);
      const { off, top } = await inspect();
      console.log(`${name}: off-palette ${off.length}, sky brightness ${Math.round(top)}`);
      assert(off.length === 0, `${name}: buffer uses colours outside the palette: ${off.slice(0, 5).join(', ')}`);
      assert(top <= lastTop + 1, `${name}: the sky should get darker (or stay) with height, ${Math.round(top)} after ${Math.round(lastTop)}`);
      lastTop = top;
      const near = await atDummy();
      assert(near.includes('#ffd23f') && near.includes('#1e0f1f'), `${name}: the dummy (yellow with an ink outline) should be drawn at its position, found ${near.join(' ')}`);
    }
    assert(lastTop < 60, 'space should be dark');

    // Rolling along the ground at every angle: the concrete under it stays clear.
    for (let i = 0; i < 16; i++) {
      await page.evaluate((angle) => window.__launchLab.stage({ dummy: { x: 3000, y: 0, angle, rolling: true }, objects: [] }), (i * Math.PI) / 8);
      const under = await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const p = window.__launchLab.bufferPoint(3000, 0);
                const d = window.__llRead(p.x - 14, p.y + 2, 29, 2);
                const set = new Set();
                for (let k = 0; k < d.length; k += 4) set.add('#' + [d[k], d[k + 1], d[k + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
                done([...set]);
              }),
            ),
          ),
      );
      assert(under.every((c) => c === '#cdb8a2' || c === '#a8927e'), `the dummy sinks into the ground at ${i * 22.5}°: ${under.join(' ')}`);
    }

    // A real mine hit, watched frame by frame: how many frames are pure white, and how much fire
    // shows while the hit-stop still holds the dummy in place.
    const mine = () =>
      page.evaluate(
        () =>
          new Promise((done) => {
            const L = window.__launchLab;
            L.stage({ dummy: { x: 1480, y: 30, vx: 300, vy: -200 }, objects: [{ kind: 'mine', x: 1495 }] });
            L.stage(null);
            const out = { white: 0, fireInStop: 0, stopFrames: 0 };
            const start = performance.now();
            let held = null;
            const tick = () => {
              const d = window.__llRead(0, 0, 320, 180);
              let white = 0;
              let fire = 0;
              for (let i = 0; i < d.length; i += 4) {
                if (d[i] === 0xff && d[i + 1] === 0xf6 && d[i + 2] === 0xdc) white++;
                if (d[i] === 0xff && d[i + 1] === 0x9a && d[i + 2] === 0x3c) fire++;
              }
              if (white === 320 * 180) out.white++;
              if (L.floaters.includes('KABOOM!')) {
                if (held === null) held = L.dummy.x;
                if (L.dummy.x === held) (out.stopFrames += 1), (out.fireInStop = Math.max(out.fireInStop, fire));
              }
              if (performance.now() - start < 450) return requestAnimationFrame(tick);
              done({ ...out, callouts: L.floaters, y: L.dummy.y, state: L.state });
            };
            requestAnimationFrame(tick);
          }),
      );
    const blast = await mine();
    await shot('mine-blast');
    console.log('mine:', JSON.stringify(blast));
    assert(blast.callouts.includes('KABOOM!'), 'the mine should go off');
    assert(blast.state === 'flying' && blast.y > 40, 'the dummy should be thrown up after the hit-stop');
    assert(blast.fireInStop > 250, `the blast should be big while the hit-stop holds, only ${blast.fireInStop} orange pixels`);
    assert(blast.white >= 1 && blast.white <= 4, `the white flash should last a frame or two, not ${blast.white}`);
    const { off } = await inspect();
    assert(off.length === 0, `explosion uses colours outside the palette: ${off.slice(0, 5).join(', ')}`);

    // Reduced motion: the same hit without the flash.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForFunction(() => !window.__launchLab);
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    const calm = await mine();
    assert(calm.callouts.includes('KABOOM!') && calm.white === 0, `no white flash with reduced motion, got ${JSON.stringify(calm)}`);
  },
  { query: '?debug' },
);
