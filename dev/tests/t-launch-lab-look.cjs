// Launch Lab's look: the game is drawn into a 480 × 270 picture from the sprite atlas (atlas.js) and
// enlarged. Checks that every kind of object the game can spawn has something drawn for it, that the
// sky darkens with height, that the dummy is drawn where it is and never sinks into the ground, that
// a mine's blast is big while the hit-stop holds, that reduced motion removes the full-screen impact
// frames, that callouts never print over each other, that every upgrade fits in the shop with its
// picture and without scrolling, and that a five-figure price fits on its card.
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

const coins = (x, y, n = 4) => Array.from({ length: n }, (_, i) => ({ kind: 'coin', x: x + i * 34, y }));
const SCENES = {
  ground: { dummy: { x: 2000, y: 220 }, at: 0.35, objects: [{ kind: 'wrecker', x: 1860 }, { kind: 'tesla', x: 2090 }, { kind: 'bumpers', x: 2260 }, { kind: 'fireworks', x: 2420 }, ...coins(1900, 60)] },
  rare: { dummy: { x: 2000, y: 220 }, objects: [{ kind: 'geyser', x: 1800, rare: true }, { kind: 'mud', x: 1930 }, { kind: 'spikes', x: 2040 }, { kind: 'ramp', x: 2180, rare: true }, { kind: 'relay', x: 2360, rare: true }, { kind: 'mine', x: 2480 }] },
  'low-air': { dummy: { x: 3000, y: 330 }, objects: [{ kind: 'balloon', x: 2850, y: 380 }, { kind: 'hotair', x: 3200, y: 300 }, { kind: 'bird', x: 3060, y: 450 }] },
  clouds: { dummy: { x: 5000, y: 900 }, objects: [{ kind: 'gust', x: 4860, y: 960 }, { kind: 'twister', x: 5170, y: 900 }, { kind: 'frost', x: 5380, y: 980 }, { kind: 'storm', x: 5330, y: 780 }] },
  'jet-stream': { dummy: { x: 8000, y: 2200 }, objects: [{ kind: 'slip', x: 8040, y: 2090 }, { kind: 'missile', x: 8200, y: 2340, lit: true }, { kind: 'rocket', x: 8330, y: 2230, phase: 0.6 }, { kind: 'drone', x: 8250, y: 1990 }] },
  space: { dummy: { x: 12000, y: 4200 }, objects: [{ kind: 'hole', x: 12220, y: 4210 }, { kind: 'comet', x: 11940, y: 4400 }, { kind: 'junk', x: 12400, y: 4060 }, { kind: 'warp', x: 12420, y: 4330, phase: 0.6 }] },
};

run(
  'll-look',
  async (page, { shot }) => {
    await page.evaluate(() => localStorage.removeItem('workgames:game:launch-lab:save'));
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('shop');
    const list = await page.evaluate(() => {
      const c = document.querySelector('.kit-content');
      const drawn = [...document.querySelectorAll('.ll-item__icon canvas')].filter((el) => el.getContext('2d').getImageData(0, 0, el.width, el.height).data.some((v) => v > 0)).length;
      return { scroll: c.scrollHeight - c.clientHeight, items: document.querySelectorAll('.ll-item').length, icons: drawn };
    });
    assert(list.items === 7 && list.icons === 7 && list.scroll <= 1, `all 7 upgrades should show, with pictures and without scrolling, at 1280 × 800, got ${JSON.stringify(list)}`);
    const tight = await page.evaluate(() => [...document.querySelectorAll('.ll-item')].filter((el) => {
      const cost = el.querySelector('.ll-item__cost');
      const was = cost.textContent;
      cost.textContent = '$35,000';
      const box = cost.getBoundingClientRect();
      const out = box.right > el.getBoundingClientRect().right - 8 || box.left < el.querySelector('.ll-dots').lastChild.getBoundingClientRect().right;
      cost.textContent = was;
      return out;
    }).map((el) => el.querySelector('.ll-item__name').textContent));
    assert(!tight.length, `a five-figure price does not fit on its card: ${tight.join(', ')}`);
    await page.getByRole('button', { name: /^Launch/ }).click();
    await sleep(300);
    // Read the picture through a copy made for frequent reads, so the game's own canvas stays as it is.
    await page.evaluate(() => {
      const copy = Object.assign(document.createElement('canvas'), { width: 480, height: 270 });
      const cg = copy.getContext('2d', { willReadFrequently: true });
      window.__llRead = (x, y, w, h) => {
        cg.clearRect(0, 0, 480, 270);
        cg.drawImage(window.__launchLab.buffer, 0, 0);
        return cg.getImageData(x, y, w, h).data;
      };
      window.__llFrames = (n) => new Promise((done) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); });
    });

    // Every kind of object the game can spawn has a picture: compare the spot with and without it.
    const kinds = await page.evaluate(() => { const { good, bad, both } = window.__launchLab.KINDS; return [...good, ...bad, ...both].map((k) => ({ coins: 'coin', gems: 'gem' })[k] || k); });
    const GROUND = ['trampoline', 'boostpad', 'mine', 'bumpers', 'fireworks', 'mud', 'spikes', 'tesla', 'wrecker', 'geyser', 'ramp', 'relay'];
    const changed = await page.evaluate(
      async ([kinds, GROUND]) => {
        const L = window.__launchLab;
        const look = async (object, ground) => {
          const y = ground ? 200 : 900;
          L.stage({ clean: true, dummy: { x: 5000, y }, objects: object ? [object] : [] });
          await window.__llFrames(4);
          const p = L.bufferPoint(5300, ground ? 0 : 900);
          return window.__llRead(p.x - 30, ground ? p.y - 60 : p.y - 30, 60, 60);
        };
        // Lamps blink and sunlight glints, so a pixel only counts if no empty picture has it.
        const near = (a, b, i) => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) <= 24;
        const fresh = (a, empties) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (!empties.some((e) => near(a, e, i))) n++; return n; };
        const out = {};
        for (const ground of [true, false]) {
          const empties = [];
          for (let i = 0; i < 6; i++) empties.push(await look(null, ground));
          out[ground ? 'nothing (ground)' : 'nothing (air)'] = fresh(await look(null, ground), empties);
          for (const kind of kinds.filter((k) => GROUND.includes(k) === ground)) out[kind] = fresh(await look({ kind, x: 5300, ...(ground ? {} : { y: 900 }) }, ground), empties);
        }
        return out;
      },
      [kinds, GROUND],
    );
    console.log('pixels drawn per kind:', JSON.stringify(changed));
    for (const kind of kinds) {
      const noise = changed[GROUND.includes(kind) ? 'nothing (ground)' : 'nothing (air)'];
      assert(changed[kind] > noise + 40, `${kind} is not drawn (${changed[kind]} new pixels, ${noise} without any object)`);
    }

    /** Brightness of the top of the sky (the middle value, so clouds and stars don't count). */
    const skyTop = () =>
      page.evaluate(() => {
        const d = window.__llRead(0, 0, 480, 40);
        const v = [];
        for (let i = 0; i < d.length; i += 4) v.push((d[i] + d[i + 1] + d[i + 2]) / 3);
        return v.sort((a, b) => a - b)[v.length >> 1];
      });
    /** How many suit-yellow and outline-dark pixels there are around the dummy's chest. */
    const atDummy = () =>
      page.evaluate(() => {
        const L = window.__launchLab;
        const p = L.bufferPoint(L.dummy.x, L.dummy.y);
        const d = window.__llRead(p.x - 10, p.y - 20, 21, 26);
        const n = { suit: 0, ink: 0 };
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > 170 && d[i + 1] > 110 && d[i + 2] < d[i + 1] * 0.7) n.suit++;
          if (d[i] + d[i + 1] + d[i + 2] < 150) n.ink++;
        }
        return n;
      });

    let lastTop = Infinity;
    for (const [name, scene] of Object.entries(SCENES)) {
      await page.evaluate((sc) => window.__launchLab.stage(sc), scene);
      await sleep(400);
      await shot(name);
      const top = await skyTop();
      const near = await atDummy();
      console.log(`${name}: sky brightness ${Math.round(top)}, dummy ${JSON.stringify(near)}`);
      assert(top <= lastTop + 2, `${name}: the sky should get darker (or stay) with height, ${Math.round(top)} after ${Math.round(lastTop)}`);
      lastTop = top;
      assert(near.suit > 25 && near.ink > 15, `${name}: the dummy (yellow with a dark outline) should be drawn at its position, found ${JSON.stringify(near)}`);
    }
    assert(lastTop < 60, 'space should be dark');

    // Rolling along the ground at every angle: none of the dummy's colours (dark outline, yellow suit,
    // red gloves) show below the surface. Runway lamps glow pale there, which is fine.
    for (let i = 0; i < 16; i++) {
      const odd = await page.evaluate(async (angle) => {
        const L = window.__launchLab;
        L.stage({ clean: true, dummy: { x: 3000, y: 0, angle, rolling: true }, objects: [] });
        await window.__llFrames(3);
        const p = L.bufferPoint(3000, 0);
        const d = window.__llRead(0, p.y + 2, 480, 1);
        const out = [];
        for (let x = p.x - 20; x <= p.x + 20; x++) {
          const c = [d[x * 4], d[x * 4 + 1], d[x * 4 + 2]];
          if (c[0] + c[1] + c[2] < 150 || Math.max(...c) - Math.min(...c) > 100) out.push(c.join());
        }
        return out;
      }, (i * Math.PI) / 8);
      assert(!odd.length, `the dummy sinks into the ground at ${i * 22.5}°: ${odd.join(' ')}`);
    }

    // Three things at once: each callout gets a row of its own.
    const rows = await page.evaluate(async () => {
      const L = window.__launchLab;
      const r = L.probe({ x: 900, y: 900, vx: 700, vy: 0 }, ['balloon', 'hotair', 'gust'].map((kind) => ({ kind, x: 1000, y: 900 })), 0.3);
      return r.rows;
    });
    assert(rows.length === 3 && new Set(rows).size === rows.length, `callouts should each get their own row, got ${JSON.stringify(rows)}`);

    // A real mine hit, watched frame by frame: how many frames are a drawn impact frame, and how
    // much fire shows while the hit-stop still holds the dummy in place.
    const mine = () =>
      page.evaluate(
        () =>
          new Promise((done) => {
            const L = window.__launchLab;
            L.stage({ dummy: { x: 1480, y: 30, vx: 300, vy: -200 }, objects: [{ kind: 'mine', x: 1495 }] });
            L.stage(null);
            const out = { impactMs: 0, fireInStop: 0 };
            const start = performance.now();
            let last = start;
            let held = null;
            const tick = (now) => {
              if (L.impact) out.impactMs += now - last;
              last = now;
              if (L.floaters.includes('KABOOM!')) {
                if (held === null) held = L.dummy.x;
                if (L.dummy.x === held && !L.impact) {
                  const d = window.__llRead(0, 0, 480, 270);
                  let fire = 0;
                  const p = L.bufferPoint(L.dummy.x, 0);
                  for (let y = Math.max(0, p.y - 70); y < Math.min(270, p.y); y++) for (let x = Math.max(0, p.x - 60); x < p.x + 60; x++) { const i = (y * 480 + x) * 4; if (d[i] > 240 && d[i + 1] > 200 && d[i + 2] > 120) fire++; }
                  out.fireInStop = Math.max(out.fireInStop, fire);
                }
              }
              if (now - start < 700) return requestAnimationFrame(tick);
              done({ ...out, impactMs: Math.round(out.impactMs), callouts: L.floaters, y: Math.round(L.dummy.y), state: L.state });
            };
            requestAnimationFrame(tick);
          }),
      );
    const blast = await mine();
    await shot('mine-blast');
    console.log('mine:', JSON.stringify(blast));
    assert(blast.callouts.includes('KABOOM!'), 'the mine should go off');
    assert(blast.state === 'flying' && blast.y > 40, 'the dummy should be thrown up after the hit-stop');
    assert(blast.impactMs > 10 && blast.impactMs < 160, `the impact frame should last a few frames, not ${blast.impactMs} ms`);

    // Reduced motion: the same hit without the full-screen frames, but still a big blast.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForFunction(() => !window.__launchLab);
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    const calm = await mine();
    console.log('mine, reduced motion:', JSON.stringify(calm));
    assert(calm.callouts.includes('KABOOM!') && calm.impactMs === 0, `no impact frames with reduced motion, got ${JSON.stringify(calm)}`);
    assert(calm.fireInStop > 600, `the blast should be big while the hit-stop holds, only ${calm.fireInStop} bright pixels`);
  },
  { query: '?debug' },
);
