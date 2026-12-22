// The Shipyards: hulls, earned extras, the ship log, zooming in, and saves from when the game was Atom Works.
const { run, sleep } = require('./harness.cjs');
const SOL = require('./atom-works-solutions.cjs');

const KEY = (k) => `workgames:game:atom-works:${k}`;
let failures = 0;
const check = (ok, what, detail) => {
  console.log(`${ok ? 'ok ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures++;
};

run('aw-ships', async (page, { shot }) => {
  // A save as Atom Works left it: designs with the old part ids, solved puzzles, no ship log.
  await page.evaluate(([KEYS, sol]) => {
    const slots = (design) => JSON.stringify({ active: 0, seq: 2, list: [{ id: 1, name: 'Old one', design }] });
    localStorage.setItem(KEYS.solved, JSON.stringify(['delivery', 'h2', 'water', 'spark']));
    localStorage.setItem(KEYS.version, '2');
    localStorage.setItem(KEYS.slots, slots(sol));
    localStorage.setItem(KEYS.last, JSON.stringify('spark'));
  }, [{ solved: KEY('solved'), version: KEY('version'), slots: KEY('slots:spark'), last: KEY('last') }, SOL.spark]);
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForFunction(() => window.__atomWorks);
  const A = (fn, arg) => page.evaluate(fn, arg);

  // ---- old saves
  check((await page.locator('.kit-overlay:not([hidden]) .kit-title').innerText()) === 'The Shipyards', 'new name on the menu');
  const log = await A((k) => JSON.parse(localStorage.getItem(k)), KEY('log'));
  check(log.length === 4 && new Set(log.map((e) => e.name)).size === 4, 'puzzles solved earlier fill the ship log', log);

  const old = await A(() => ({ title: document.querySelector('.aw-title').textContent, ...window.__atomWorks.run(500) }));
  check(old.title === '15. Power Up' && old.done, 'a design saved in Atom Works opens and still solves', old);

  // ---- shapes
  const ship = (cells, bonds) => ({ atoms: cells, bonds });
  const shapes = await A((list) => {
    const { art, shipKey, shipClass } = window.__atomWorks;
    return Object.fromEntries(Object.entries(list).map(([name, p]) => {
      const s = art.shape(art.modelOf(p));
      return [name, { domes: s.domes.length, hubs: s.hubs.length, engines: s.engines.length, key: shipKey(p), type: shipClass(p) }];
    }));
  }, {
    line: ship([[0, 0, 'O'], [1, 0, 'C'], [2, 0, 'H']], [[0, 1], [1, 2]]),
    lineTurned: ship([[4, 4, 'H'], [4, 3, 'C'], [4, 2, 'O']], [[1, 0], [2, 1]]),
    lineGap: ship([[0, 0, 'O'], [1, 0, 'C'], [2, 0, 'H']], [[0, 1]]),
    triangle: ship([[0, 0, 'O'], [1, 0, 'O'], [0, 1, 'O']], [[0, 1], [1, 2], [0, 2]]),
    vee: ship([[0, 0, 'O'], [1, 0, 'O'], [0, 1, 'O']], [[0, 1], [0, 2]]),
    ring: ship([[1, 0, 'C'], [0, 1, 'C'], [-1, 1, 'C'], [-1, 0, 'C'], [0, -1, 'C'], [1, -1, 'C']], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]),
    hook: ship([[0, 0, 'O'], [1, 0, 'C'], [1, 1, 'H']], [[0, 1], [1, 2]]),
    hookMirrored: ship([[0, 0, 'O'], [1, 0, 'C'], [2, -1, 'H']], [[0, 1], [1, 2]]),
  });
  check(shapes.line.engines === 1 && shapes.line.type === 'Courier', 'a straight run of three gets engines at one end', shapes.line);
  check(shapes.line.key === shapes.lineTurned.key, 'a turned ship is the same ship in the log');
  check(shapes.line.key !== shapes.lineGap.key, 'a missing join makes it another ship');
  check(shapes.hook.key !== shapes.hookMirrored.key, 'a mirror image is another ship');
  check(shapes.triangle.domes === 1 && shapes.vee.domes === 0, 'only a closed triangle gets a dome', [shapes.triangle, shapes.vee]);
  check(shapes.ring.hubs === 1 && shapes.ring.type === 'Ring station', 'a closed ring gets a hub', shapes.ring);

  // Two rooms side by side but not joined must keep a gap: look for a dark pixel between them.
  const gap = await A(() => {
    const { art } = window.__atomWorks;
    const lum = (bonds) => {
      const c = document.createElement('canvas');
      c.width = c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#000';
      g.fillRect(0, 0, 200, 200);
      art.drawShip(g, { cells: [[0, 0, 'H', 0], [1, 0, 'H', 0]], bonds }, 100 - 20 * Math.sqrt(3), 100, 40);
      return [...g.getImageData(100, 100, 1, 1).data].slice(0, 3).reduce((a, b) => a + b);
    };
    return { joined: lum([[0, 1]]), apart: lum([]) };
  });
  check(gap.joined > 400 && gap.apart < 200, 'unjoined neighbours show a gap', gap);

  // Tools that share a cell: each one's colour must show there, whichever was placed last.
  const badges = await A(() => {
    const { art } = window.__atomWorks;
    const size = 40;
    const at = (q, r) => [100 + Math.sqrt(3) * size * (q + r / 2), 100 + 1.5 * size * r];
    const tools = [{ type: 'charger', pts: [at(0, 0), at(0, 1)] }, { type: 'bonder', pts: [at(0, 0), at(1, 0)] }];
    return [tools, [...tools].reverse()].map((list) => {
      const c = document.createElement('canvas');
      c.width = c.height = 240;
      const g = c.getContext('2d');
      art.drawTools(g, size, list);
      const d = g.getImageData(74, 74, 52, 52).data; // inside the shared cell
      const near = (hex) => {
        const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (want.every((v, k) => Math.abs(v - d[i + k]) < 14)) n++;
        return n;
      };
      return [near(art.TOOLS.charger), near(art.TOOLS.bonder)];
    });
  });
  check(badges.flat().every((n) => n > 40), 'tools on one cell all show their symbols', badges);

  // ---- building a ship adds it to the log once
  await A((s) => window.__atomWorks.load('ring', s), SOL.ring);
  const finish = async () => {
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Puzzle solved');
    return page.locator('.aw-built').innerText();
  };
  const first = await finish();
  check(/Ring station · 6 rooms/.test(first) && /New in your ship log/.test(first), 'the solved screen shows the new ship', first);
  await shot('solved');
  await page.getByRole('button', { name: 'Keep improving' }).click();
  const again = await finish();
  check(/Already in your ship log/.test(again), 'building it again is not new', again);
  await page.getByRole('button', { name: 'All puzzles' }).click();
  await page.getByRole('button', { name: 'Ship log' }).last().click();
  await page.waitForSelector('.aw-log');
  const cards = await A(() => ({ all: document.querySelectorAll('.aw-ship').length, missing: document.querySelectorAll('.aw-ship.is-missing').length }));
  check(cards.all === 21 && cards.missing === 16, 'the log lists every puzzle ship, built or not', cards);
  await shot('log');
  await page.locator('.kit-overlay:not([hidden]) .btn--primary').click();

  // ---- zooming
  await A((s) => window.__atomWorks.load('water', s), SOL.water);
  const clear = await A(() => {
    // No zoom button may sit on a cell of the deck.
    const a = window.__atomWorks;
    const bar = document.querySelector('.aw-zoom').getBoundingClientRect();
    const deck = document.querySelector('canvas.aw-board').getBoundingClientRect();
    const right = deck.left + deck.width / 2 + (Math.sqrt(3) * a.size * 13.5) / 2;
    return { bar: bar.left, right };
  });
  check(clear.bar > clear.right, 'the zoom buttons stay off the deck', clear);
  const box = await page.locator('canvas.aw-board').boundingBox();
  const size0 = await A(() => window.__atomWorks.size);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -900);
  await sleep(150);
  const size1 = await A(() => window.__atomWorks.size);
  check(size1 >= 45 && size1 > size0, 'scrolling zooms a puzzle in far enough to see inside', [size0, size1]);
  await page.keyboard.press('Space');
  await sleep(1500);
  await shot('inside');
  await page.keyboard.press('Digit0');
  await sleep(100);
  check(Math.abs((await A(() => window.__atomWorks.size)) - size0) < 0.01, '0 fits the whole deck again');

  // ---- no words left over from the chemistry set
  const words = [];
  for (const id of Object.keys(SOL)) {
    await A((i) => window.__atomWorks.load(i), id);
    words.push(await page.locator('.aw-side').innerText());
    words.push(...(await A(() => [...document.querySelectorAll('.aw [title]')].map((el) => el.title))));
  }
  await page.locator('.aw-side').getByRole('button', { name: 'Help', exact: true }).click();
  words.push(await page.locator('.kit-overlay:not([hidden])').innerText());
  const left = words.join('\n').match(/\b(atoms?|molecules?|bond(s|ed|er)?|glyphs?|spark|copper|iron|carbon|hydrogen|oxygen|sulfur)\b/gi);
  check(!left, 'no chemistry words in the puzzles, parts or help', left);

  if (failures) throw new Error(`${failures} checks failed`);
}, { viewport: { width: 1440, height: 810 }, query: '?debug' });
