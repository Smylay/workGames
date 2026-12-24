// The five cameras and the menu that adjusts them: the roof camera is bolted to the car, the one from
// above shows the road with nothing over it, and the menu leaves the road in view while you change things.
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const KEY = 'workgames:game:fast-lane:prefs';
const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/fast-lane'));
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
};
const close = async (page) => {
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
};
const must = (ok, message) => {
  if (!ok) throw new Error(message);
};
const button = (page, name) => page.locator('.kit-overlay:not([hidden])').getByRole('button', { name });
const slider = (page, name) => page.getByRole('slider', { name, exact: true });
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
/** Where the player's car is on screen, from 0 to 1 across and up, and whether the menu covers it. */
const car = (page) =>
  page.evaluate(() => {
    const F = window.__fastLane;
    F.aim();
    F.camera.updateMatrixWorld();
    const p = F.player.group.position.clone().project(F.camera);
    const box = document.querySelector('.fl-canvas').getBoundingClientRect();
    const x = box.left + ((p.x + 1) / 2) * box.width;
    const y = box.top + ((1 - p.y) / 2) * box.height;
    const menu = document.querySelector('.kit-overlay:not([hidden]) .kit-panel');
    const m = menu && menu.getBoundingClientRect();
    return { across: (p.x + 1) / 2, up: (p.y + 1) / 2, covered: !!m && x > m.left && x < m.right && y > m.top && y < m.bottom };
  });
const drive = (page, view, id, seconds) =>
  page.evaluate(
    ([view, id, seconds]) => {
      const F = window.__fastLane;
      F.setView(view);
      F.start(id, { seed: 5, auto: true });
      F.simulate(seconds);
      F.aim();
    },
    [view, id, seconds],
  );

const views = (look) => () =>
  run(
    `fl-cam-${look}`,
    async (page, { shot }) => {
      await page.evaluate(([k, look]) => localStorage.setItem(k, JSON.stringify({ look })), [KEY, look]);
      await open(page);
      const roads = await page.evaluate(() => window.__fastLane.maps.filter((m) => m !== 'custom'));
      let bridges = 0;
      for (const id of roads) {
        // 1. The roof camera keeps its place on the car, whichever way the car pitches, turns and leans.
        await drive(page, 'roof', id, 20);
        const roof = await page.evaluate(() => {
          const F = window.__fastLane;
          let off = 0;
          let turned = 0;
          for (let i = 0; i < 60; i++) {
            F.simulate(0.1);
            F.aim();
            const { group, body } = F.player;
            const q = group.quaternion.clone().multiply(body.quaternion);
            const p = F.camera.position.clone().sub(group.position).applyQuaternion(q.clone().invert());
            off = Math.max(off, Math.hypot(p.x, p.y - F.cams.roof.height, p.z + F.cams.roof.ahead));
            turned = Math.max(turned, Math.abs(F.run.head));
          }
          return { off, turned, car: F.player.group.visible };
        });
        // Shake and road buzz are the only things that may move it: a couple of centimetres.
        must(roof.off < 0.15 && roof.turned > 0.01 && roof.car, `${look} ${id}: the roof camera is not fixed to the car: ${JSON.stringify(roof)}`);
        await sleep(200);
        await shot(`${id}-roof`);

        // 2. From above, the car sits where the setting says at any tilt, with nothing over the road.
        await drive(page, 'top', id, 20);
        for (const tilt of [0, 25, 50]) {
          await page.evaluate((tilt) => (window.__fastLane.cams.top.tilt = tilt), tilt);
          const c = await car(page);
          const want = await page.evaluate(() => window.__fastLane.cams.top.place / 100);
          must(Math.abs(c.up - want) < 0.03 && Math.abs(c.across - 0.5) < 0.12, `${look} ${id}: from above at ${tilt}°, the car is at ${c.across.toFixed(2)}, ${c.up.toFixed(2)}`);
        }
        await page.evaluate(() => (window.__fastLane.cams.top.tilt = 0));
        await sleep(200);
        await shot(`${id}-top`);
        const over = await page.evaluate(() => {
          const F = window.__fastLane;
          const above = F.overheads;
          F.setView('chase');
          F.aim();
          return { above, behind: F.overheads, near: F.camera.near };
        });
        must(over.above.shown === 0, `${look} ${id}: ${over.above.shown} bridges, signs or roofs hide the road from above`);
        must(over.behind.shown === over.behind.built, `${look} ${id}: something over the road is still missing from the chase camera`);
        must(over.near < 0.2, `${look}: the chase camera kept the clipping distance of the one above`);
        bridges += over.behind.built;
      }
      // 3. The two settings that only show in a bend: how late the chase camera swings round, and
      // whether the view from above turns with the road.
      const bend = await page.evaluate(() => {
        const F = window.__fastLane;
        F.setView('chase');
        F.start('frostline', { seed: 5, auto: true });
        const swing = (lag) => {
          F.cams.chase.lag = lag;
          F.run.head = 0;
          F.aim(20);
          const from = F.camera.position.clone();
          F.run.head = 0.3;
          F.aim(0.1);
          return F.camera.position.distanceTo(from);
        };
        const out = { fixed: swing(0), late: swing(0.6), most: 0, still: 0, seconds: 0 };
        F.setView('top');
        F.start('frostline', { seed: 5, auto: true });
        const way = (turn) => {
          F.cams.top.turn = turn;
          F.aim();
          return Math.abs(Math.atan2(F.camera.up.x, -F.camera.up.z));
        };
        // Up to a crash, if there is one: that has a camera of its own.
        for (; out.seconds < 60; out.seconds++) {
          F.simulate(1);
          if (F.state !== 'running') break;
          out.most = Math.max(out.most, way(100));
          out.still = Math.max(out.still, way(0));
        }
        return out;
      });
      console.log(`${look} in a bend:`, JSON.stringify(bend));
      must(bend.fixed > 1.2 && bend.late < bend.fixed * 0.5, `${look}: Swing does not change how late the chase camera follows`);
      must(bend.seconds > 20 && bend.most > 0.1 && bend.still < 1e-6, `${look}: Turn with the road does nothing from above`);
      must(bridges > 0, `${look}: no road had anything over it, so hiding it was not tested`);
    },
    { args: GPU_ARGS, query: '?debug', viewport: { width: 1000, height: 625 } },
  );

const menu = () =>
  run(
    'fl-cam-menu',
    async (page, { shot }) => {
      const t0 = Date.now();
      const lap = (what) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s: ${what}`);
      // 1. Whatever is in storage, the cameras come out usable.
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ view: 'sideways', cams: { chase: { back: 900, fov: 'wide', bogus: 3 }, top: null, moon: { fov: 1 } } })), KEY);
      await open(page);
      const junk = await page.evaluate(() => ({ back: window.__fastLane.cams.chase.back, fov: window.__fastLane.cams.chase.fov, bogus: window.__fastLane.cams.chase.bogus, reach: window.__fastLane.cams.top.reach }));
      must(junk.back === 16 && junk.fov === 72 && junk.bogus === undefined && junk.reach > 0, `bad saved camera settings got through: ${JSON.stringify(junk)}`);
      const last = await button(page, 'Menu').boundingBox();
      must(last.y + last.height <= 650, 'the buttons on the start screen run off the bottom of a laptop window');
      await close(page);
      // Low graphics from here on: this is about the menu, and software rendering is slow.
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ quality: 'low' })), KEY);
      await open(page);

      lap('saved settings checked');
      // 2. From the start screen: the menu sits at the side, clear of the road, over the demo drive.
      await page.getByRole('radio', { name: 'On', exact: true }).click();
      await button(page, 'Camera: Cockpit').click();
      await page.waitForSelector('.fl-cams');
      await sleep(300);
      const at = await page.evaluate(() => {
        const r = document.querySelector('.kit-panel').getBoundingClientRect();
        const o = getComputedStyle(document.querySelector('.kit-overlay:not([hidden])'));
        const c = document.querySelector('.kit-content');
        return { right: r.right / innerWidth, bottom: r.bottom, clear: o.backgroundImage === 'none' && /, 0\)$/.test(o.backgroundColor) && o.backdropFilter === 'none', scroll: c.scrollHeight - c.clientHeight, view: document.querySelector('.fl').dataset.view, state: window.__fastLane.state };
      });
      console.log('camera menu:', JSON.stringify(at));
      must(at.right < 0.3 && at.bottom <= 650 && at.clear && at.scroll <= 1, 'the camera menu covers or dims the road');
      must(at.view === 'cockpit' && at.state === 'menu', 'the demo drive is not shown through the camera being changed');
      await shot('cockpit');

      lap('menu open');
      // 3. Every slider of every camera changes the picture's camera, at once.
      const names = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.fl-cams [role=radio]')].map((b, i) => [window.__fastLane.views[i], b.textContent])));
      for (const [view, name] of Object.entries(names)) {
        await page.getByRole('radio', { name, exact: true }).click();
        const dead = await page.evaluate((view) => {
          const F = window.__fastLane;
          const real = Math.random;
          Math.random = () => 0.9; // so shake is a fixed push, and shows
          F.run.steer = 0.8;
          F.run.head = 0.2;
          const state = () => {
            F.aim();
            return [...F.camera.position.toArray(), ...F.camera.quaternion.toArray(), F.camera.fov];
          };
          const out = [];
          for (const row of document.querySelectorAll('.fl-cam-rows [data-field]')) {
            const range = row.querySelector('input[type=range]');
            const was = range.value;
            const go = (v) => {
              range.value = v;
              range.dispatchEvent(new Event('input', { bubbles: true }));
              return state();
            };
            const a = go(range.min);
            const b = go(range.max);
            if (!a.some((x, i) => Math.abs(x - b[i]) > 1e-3)) out.push(row.dataset.field);
            go(was);
          }
          Math.random = real;
          return out;
        }, view);
        // The swing shows only while the car turns, and a straight road has no way to turn with.
        const idle = { chase: ['lag'], top: ['turn'] }[view] || [];
        must(dead.every((d) => idle.includes(d)), `${name}: moving ${dead.join(', ')} changes nothing`);
        await shot(`menu-${view}`);
        await button(page, `Reset ${name}`).click();
      }
      must(Object.values((await saved(page)).cams).every((c) => !Object.keys(c).length), 'Reset left changes behind');

      lap('every slider tried');
      // 4. Keys, typed numbers and limits; only what was changed is saved.
      await page.getByRole('radio', { name: 'Chase', exact: true }).click();
      must(await button(page, 'Reset Chase').isDisabled(), 'Reset is offered with nothing to reset');
      await slider(page, 'Distance').focus();
      await page.keyboard.press('ArrowRight');
      must(Math.abs((await page.evaluate(() => window.__fastLane.cams.chase.back)) - 5.8) < 1e-6, 'the arrow keys do not move a slider');
      await page.getByRole('spinbutton', { name: 'Height value' }).fill('99');
      await page.keyboard.press('Tab');
      const high = await page.evaluate(() => ({ cam: window.__fastLane.cams.chase.height, box: document.querySelector('[data-field=height] input[type=number]').value }));
      must(high.cam === 8 && high.box === '8', `a height over the limit gave ${JSON.stringify(high)}`);
      const kept = await saved(page);
      must(JSON.stringify(kept.cams.chase) === '{"back":5.8,"height":8}' && kept.view === 'chase', `saved: ${JSON.stringify(kept)}`);

      lap('keys and limits');
      // 5. Esc goes back to the start screen, from a slider too, with its choices as they were.
      await slider(page, 'Tilt').focus();
      await page.keyboard.press('Escape');
      await page.waitForSelector('.fl-maps');
      await button(page, 'Camera: Chase').waitFor();
      must(await page.getByRole('radio', { name: 'On', exact: true }).isChecked(), 'the camera menu lost the sound setting picked before it');
      await sleep(100);
      must((await page.evaluate(() => document.querySelector('.fl').dataset.view)) === 'attract', 'the start screen kept the driving camera');

      lap('back on the start screen');
      // 6. It is all there next time, in either look, and in a drive.
      await close(page);
      await open(page);
      await page.getByRole('radio', { name: 'Classic' }).click();
      await page.waitForFunction(() => window.__fastLane.wearing === 'classic');
      must((await page.evaluate(() => window.__fastLane.cams.chase.height)) === 8, 'the camera settings were not remembered');
      await page.getByRole('radio', { name: 'Comic' }).click();
      await page.waitForFunction(() => window.__fastLane.wearing === 'comic');
      await button(page, 'Drive').click();
      await sleep(500);

      lap('remembered');
      // 7. From the pause screen: the run stands still behind the menu and goes on afterwards.
      await page.keyboard.press('Escape');
      await button(page, 'Camera: Chase').click();
      const before = await page.evaluate(() => window.__fastLane.run.s);
      await page.getByRole('radio', { name: 'Top-down', exact: true }).click();
      await sleep(300);
      await shot('paused');
      const there = await page.evaluate(() => ({ s: window.__fastLane.run.s, state: window.__fastLane.state, view: document.querySelector('.fl').dataset.view }));
      must(there.s === before && there.state === 'paused' && there.view === 'top', `paused behind the menu: ${JSON.stringify(there)}`);
      await button(page, 'Done').click();
      await button(page, 'Camera: Top-down').waitFor();
      await button(page, 'Resume').click();
      await sleep(300);
      must((await page.evaluate(() => window.__fastLane.state)) === 'running' && (await page.evaluate(() => window.__fastLane.run.s)) > before, 'the run did not go on');

      lap('paused and resumed');
      // 8. C goes through all five and comes back round.
      const round = [];
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('KeyC');
        await sleep(80);
        round.push(await page.evaluate(() => document.querySelector('.fl').dataset.view));
      }
      must(round.join() === 'cockpit,roof,bumper,chase,top', `C went ${round.join(', ')}`);
    },
    { args: GPU_ARGS, query: '?debug', viewport: { width: 1280, height: 650 } },
  );

// On a phone the menu may not cover the car, and Done must be in reach.
const phone = (name, viewport) => () =>
  run(
    `fl-cam-${name}`,
    async (page, { shot }) => {
      for (const look of ['comic', 'classic']) {
        await page.evaluate(([k, look]) => localStorage.setItem(k, JSON.stringify({ look })), [KEY, look]);
        await open(page);
        await button(page, 'Camera: Cockpit').click();
        for (const view of ['Chase', 'Top-down']) {
          await page.getByRole('radio', { name: view, exact: true }).click();
          await sleep(250);
          await shot(`${look}-${view}`);
          const c = await car(page);
          must(!c.covered && c.up > 0 && c.up < 1, `${name} ${look} ${view}: the menu covers the car`);
          const done = await button(page, 'Done').boundingBox();
          must(done.y + done.height <= viewport.height && done.x >= 0 && done.x + done.width <= viewport.width, `${name} ${look}: Done is off the screen`);
        }
        await close(page);
      }
    },
    { args: GPU_ARGS, query: '?debug', viewport },
  );

(async () => {
  const jobs = { comic: views('comic'), classic: views('classic'), menu, wide: phone('wide', { width: 750, height: 342 }), tall: phone('tall', { width: 390, height: 664 }) };
  const only = process.argv[2];
  for (const [name, job] of Object.entries(jobs)) if (!only || only === name) await job();
})();
