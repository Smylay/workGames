// The Look option: Comic is the default, Classic is how the game was drawn before it. Switching
// happens at once, from the start screen, and must not touch the rules, the run or the scores.
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/fast-lane'));
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
};
const close = async (page) => {
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
};
const wearing = (page, id) => page.waitForFunction((id) => window.__fastLane.wearing === id, id);
/** What is on the page right now, to catch anything of one look left behind in the other. */
const seen = (page) =>
  page.evaluate(() => {
    const root = document.querySelector('.fl').parentElement;
    const on = (file) => [...document.querySelectorAll('link[rel=stylesheet]')].some((l) => l.href.endsWith(file) && !l.sheet.disabled);
    return {
      wearing: window.__fastLane.wearing,
      canvases: document.querySelectorAll('.fl canvas.fl-canvas').length,
      interiors: document.querySelectorAll('.fl .ck, .fl .fl-cockpit').length,
      comicCss: on('fast-lane/style.css'),
      classicCss: on('fast-lane/classic.css'),
      themed: 'look' in root.dataset || [...root.style].some((n) => /^--(ink|ck)-/.test(n)),
      thumbs: document.querySelectorAll('.fl-map__swatch svg').length,
      cards: document.querySelectorAll('.fl-map').length,
      picked: document.querySelector('.kit-seg[aria-label="Look"] [aria-checked="true"]')?.textContent,
    };
  });
function check(s, id, where) {
  const comic = id === 'comic';
  const ok = s.wearing === id && s.canvases === 1 && s.interiors === 1 && s.comicCss === comic && s.classicCss === !comic && s.themed === comic && (comic ? s.thumbs === s.cards : s.thumbs === 0);
  if (!ok) throw new Error(`${where}: the page is not all in the ${id} look: ${JSON.stringify(s)}`);
}
/** The options sit side by side, each one's buttons on a single line. */
async function oneRow(page, where) {
  const rows = await page.evaluate(() => ['.kit-option', '.kit-seg__btn'].map((s) => new Set([...document.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().top))).size));
  if (rows.some((n) => n !== 1)) throw new Error(`${where}: the start screen's options are on more than one row`);
}
/** How many colours are in the picture. A blank canvas means a look that is not drawing. */
const drawn = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => {
          const src = document.querySelector('.fl-canvas');
          const c = document.createElement('canvas');
          c.width = c.height = 32;
          const g = c.getContext('2d');
          window.__fastLane.draw();
          g.drawImage(src, 0, 0, 32, 32);
          const d = g.getImageData(0, 0, 32, 32).data;
          resolve(new Set(Array.from({ length: 1024 }, (_, i) => `${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]}`)).size);
        }),
      ),
  );

const menu = () =>
  run(
    'fl-look',
    async (page, { shot }) => {
      // Count the WebGL contexts that are alive, so a switch cannot leave one behind.
      await page.evaluate(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        const made = (window.__gl = new Set());
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          const gl = get.call(this, type, ...rest);
          if (gl && /webgl/.test(type)) made.add(gl);
          return gl;
        };
      });
      const alive = () => page.evaluate(() => [...window.__gl].filter((gl) => !gl.isContextLost()).length);

      // 1. A new player gets the comic look, and none of the classic files are loaded.
      await open(page);
      check(await seen(page), 'comic', 'first visit');
      await oneRow(page, 'comic');
      if (await page.evaluate(() => !!document.querySelector('script[src*="classic.js"], link[href*="classic.css"]'))) throw new Error('the classic look is loaded before anyone asks for it');

      // 2. Picking Classic changes the menu behind the panel at once and leaves the panel's other choices alone.
      await page.getByRole('radio', { name: 'Low', exact: true }).click();
      await page.getByRole('radio', { name: 'Classic' }).click();
      await wearing(page, 'classic');
      check(await seen(page), 'classic', 'picked on the start screen');
      if (!(await page.getByRole('radio', { name: 'Low', exact: true }).isChecked())) throw new Error('changing the look forgot the graphics setting picked before it');
      await page.getByRole('radio', { name: 'High', exact: true }).click();
      await sleep(400);
      await oneRow(page, 'classic');
      await shot('menu-classic');

      // 3. Picked quickly back and forth, the last one wins and nothing is left over.
      for (const name of ['Comic', 'Classic', 'Comic', 'Classic', 'Comic']) await page.getByRole('radio', { name }).click();
      await sleep(600);
      check(await seen(page), 'comic', 'after quick switching');
      if ((await alive()) !== 1) throw new Error(`${await alive()} WebGL contexts are alive after switching`);
      await page.getByRole('radio', { name: 'Classic' }).click();
      await wearing(page, 'classic');

      // 4. It is remembered: driving, going back to the menu and opening the game again.
      await page.click('.kit-overlay button:has-text("Drive")');
      await sleep(900);
      const drive = await page.evaluate(() => ({ state: window.__fastLane.state, look: window.__fastLane.wearing, view: document.querySelector('.fl').dataset.view }));
      if (drive.state !== 'running' || drive.look !== 'classic' || drive.view !== 'cockpit') throw new Error(`driving in classic: ${JSON.stringify(drive)}`);
      await shot('drive-classic');
      await close(page);
      if ((await alive()) !== 0) throw new Error('closing the game left a WebGL context alive');
      await open(page);
      const again = await seen(page);
      check(again, 'classic', 'second visit');
      if (again.picked !== 'Classic') throw new Error(`the start screen shows ${again.picked} as picked`);

      // 5. A custom road keeps its art style through the classic look, where it cannot be seen or changed.
      await page.evaluate(() => {
        const F = window.__fastLane;
        const key = 'workgames:game:fast-lane:custom';
        localStorage.setItem(key, JSON.stringify(F.cleanCustom({ ...F.custom, art: 'manga' })));
      });
      await close(page);
      await open(page);
      await page.click('.fl-edit');
      await page.waitForSelector('.fl-editor');
      if (await page.getByRole('combobox', { name: 'Art style' }).count()) throw new Error('the road maker offers comic art styles in the classic look');
      await shot('editor-classic');
      await page.click('.kit-overlay button:has-text("Drive")');
      await sleep(500);
      if ((await page.evaluate(() => window.__fastLane.custom.art)) !== 'manga') throw new Error('the custom road lost its art style');

      // 6. A look that cannot start leaves the one in use alone, and the start screen says so.
      await close(page);
      await open(page);
      await page.evaluate(() => {
        window.__warn = console.warn;
        console.warn = () => {};
        window.__comic = window.WorkGames.fastLaneLooks.comic;
        window.WorkGames.fastLaneLooks.comic = () => {
          throw new Error('no');
        };
      });
      await page.getByRole('radio', { name: 'Comic' }).click();
      await sleep(400);
      const kept = await seen(page);
      check(kept, 'classic', 'after a look failed to start');
      if (kept.picked !== 'Classic') throw new Error('the start screen shows a look that is not in use');
    },
    { args: GPU_ARGS, query: '?debug', viewport: { width: 1280, height: 800 } },
  );

const rules = () =>
  run(
    'fl-look-run',
    async (page, { shot }) => {
      await open(page);
      // 1. The same seed gives the same run in either look, on every road.
      const both = await page.evaluate(async () => {
        const F = window.__fastLane;
        const out = {};
        for (const look of ['comic', 'classic']) {
          await F.setLook(look);
          out[look] = F.maps.map((id) => {
            // Crashes and cones draw on Math.random as well, so pin it.
            const real = Math.random;
            let a = 7;
            Math.random = () => (a = (a * 16807) % 2147483647) / 2147483647;
            F.start(id, { seed: 4, auto: true });
            const r = JSON.stringify(F.simulate(40));
            Math.random = real;
            return r;
          });
          out[`${look}Paints`] = JSON.stringify(F.lookPaints);
        }
        out.paints = JSON.stringify(F.paints);
        return out;
      });
      both.comic.forEach((r, i) => {
        if (r !== both.classic[i]) throw new Error(`road ${i + 1} plays differently: comic ${r}, classic ${both.classic[i]}`);
      });
      if (both.comicPaints !== both.paints || both.classicPaints !== both.paints) throw new Error('a look has a different number of paints from the rules');

      // 2. Classic draws every road from every camera.
      for (const id of ['pinewood', 'saltmarsh', 'redmesa', 'frostline', 'neon']) {
        for (const view of ['cockpit', 'roof', 'bumper', 'chase', 'top']) {
          await page.evaluate(([id, view]) => {
            const F = window.__fastLane;
            F.setView(view);
            F.start(id, { seed: 5, auto: true });
            F.simulate(12);
          }, [id, view]);
          const colours = await drawn(page);
          if (colours < 40) throw new Error(`classic ${id} ${view}: only ${colours} colours in the picture`);
        }
        await page.evaluate(() => window.__fastLane.setView('cockpit'));
        await sleep(250);
        await shot(`classic-${id}`);
      }

      // 3. Swapped in the middle of a run, the run carries on: same place, same traffic, all of it redrawn.
      const swap = await page.evaluate(async () => {
        const F = window.__fastLane;
        F.start('redmesa', { seed: 6, auto: true });
        F.simulate(20);
        const state = () => JSON.stringify({ s: F.run.s, u: F.run.u, score: F.run.score, traffic: F.traffic.map((t) => [t.type, t.lane, t.s, t.u]) });
        const same = [];
        for (const look of ['comic', 'classic', 'comic']) {
          const before = state();
          const old = new Set(F.traffic.map((t) => t.mesh));
          const swapping = F.setLook(look);
          await swapping;
          same.push({ look: F.wearing, kept: state() === before || F.run.s > JSON.parse(before).s, fresh: F.traffic.length > 0 && F.traffic.every((t) => t.mesh && !old.has(t.mesh)), chunks: F.chunks, state: F.state });
        }
        return same;
      });
      console.log('swapped mid-run:', JSON.stringify(swap));
      for (const s of swap) if (!s.kept || !s.fresh || !s.chunks || s.state !== 'running') throw new Error('changing the look broke the run');
      await sleep(400);
      await shot('swapped');
      if ((await drawn(page)) < 40) throw new Error('nothing is drawn after a swap in the middle of a run');
    },
    { args: GPU_ARGS, query: '?debug', viewport: { width: 1000, height: 625 } },
  );

// On a phone every one of them, and Drive, has to be reachable.
const phone = () =>
  run(
    'fl-look-phone',
    async (page, { shot }) => {
      await open(page);
      for (const name of ['Classic', 'Comic']) {
        await page.getByRole('radio', { name }).click();
        await wearing(page, name.toLowerCase());
        await sleep(300);
        await shot(name.toLowerCase());
        await oneRow(page, `phone, ${name}`);
        for (const el of [page.getByRole('radio', { name: 'Low', exact: true }), page.getByRole('radio', { name }), page.locator('.kit-overlay button:has-text("Drive")')]) {
          await el.scrollIntoViewIfNeeded();
          const box = await el.boundingBox();
          const size = page.viewportSize();
          if (!box || box.x < 0 || box.y < 0 || box.x + box.width > size.width + 1 || box.y + box.height > size.height + 1) throw new Error(`${name}: a control on the start screen cannot be reached`);
        }
      }
    },
    { args: GPU_ARGS, query: '?debug', device: 'iPhone 13 landscape' },
  );

Promise.all([menu(), rules(), phone()]);
