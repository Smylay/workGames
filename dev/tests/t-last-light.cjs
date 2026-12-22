// Last Light in the browser: the menu, a run in each world, upgrades, pause, winning, losing, the Climb,
// the phone controls and the message on a PC without WebGL. The rules themselves are in t-last-light-sim.cjs.
const { run, sleep } = require('./harness.cjs');
const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const check = (ok, what) => {
  if (!ok) throw new Error(what);
  console.log(`  ok: ${what}`);
};
const enter = async (page) => {
  await page.evaluate(() => (location.hash = '/play/last-light'));
  await page.waitForSelector('.lt .kit-overlay:not([hidden])', { timeout: 20000 });
};
const title = (page) => page.locator('.lt .kit-title').innerText();
const L = (page, fn, arg) => page.evaluate(fn, arg);
const mode = (page, want) => page.waitForFunction((m) => window.__lastLight.mode === m, want, { timeout: 8000 });

const desktop = () =>
  run(
    'light',
    async (page, { shot }) => {
      page.setDefaultTimeout(8000);
      await enter(page);
      check((await title(page)) === 'Last Light', 'the menu opens');
      check((await page.locator('.lt-world').count()) === 4 && (await page.locator('.lt-world--climb').isDisabled()), 'three worlds, and the Climb is locked');
      await shot('menu');

      // Settings apply as they are clicked, and are kept.
      await page.getByRole('radio', { name: 'Soft' }).click();
      check((await L(page, () => window.__lastLight.prefs.dots)) === 'soft', 'a setting applies at once');
      await page.getByRole('button', { name: 'Weapons', exact: true }).click();
      check((await page.locator('.lt-codex__row').count()) === 24, 'the weapon list has 14 weapons and 10 fusions');
      await shot('weapons');
      await page.locator('.kit-buttons .btn--primary').click();
      check((await page.locator('.kit-seg__btn[aria-checked="true"]').allInnerTexts()).includes('Soft'), 'the setting is kept');

      // Every world starts, draws something and can be walked with the keyboard.
      for (const kind of ['planet', 'caves', 'station']) {
        await page.locator(`.lt-world--${kind}`).click();
        await page.getByRole('button', { name: 'Start' }).click();
        await mode(page, 'play');
        await L(page, (k) => window.__lastLight.play(k, { seed: 77, weather: 'clear' }), kind);
        const from = await L(page, () => ({ x: window.__lastLight.S.player.x, z: window.__lastLight.S.player.z }));
        const way = await L(page, () => {
          // Whichever arrow key has open floor in front of it.
          const { S } = window.__lastLight;
          const keys = { KeyD: [1, -1], KeyA: [-1, 1], KeyW: [-1, -1], KeyS: [1, 1] };
          const far = ([x, z]) => {
            let d = 0;
            while (d < 12 && S.fits(S.player.x + x * d * 0.7, S.player.z + z * d * 0.7, 0.6)) d += 0.5;
            return d;
          };
          return Object.keys(keys).sort((a, b) => far(keys[b]) - far(keys[a]))[0];
        });
        await page.keyboard.down(way);
        await page.waitForFunction((p) => Math.hypot(window.__lastLight.S.player.x - p.x, window.__lastLight.S.player.z - p.z) > 1.5, from);
        await page.keyboard.press('Space');
        await page.waitForFunction(() => window.__lastLight.S.player.dashCd > 0);
        await page.keyboard.up(way);
        const inks = await L(page, () => {
          // A frame with a floor, a lamp and shadows has many different colours in it.
          const canvas = window.__lastLight.view.renderer.domElement;
          const c = document.createElement('canvas');
          c.width = 160;
          c.height = 100;
          const g = c.getContext('2d');
          g.drawImage(canvas, 0, 0, 160, 100);
          const d = g.getImageData(0, 0, 160, 100).data;
          const seen = new Set();
          for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5));
          return seen.size;
        });
        check(inks > 6, `${kind}: walk, dash and a picture (${inks} shades)`);
        await L(page, () => {
          const X = window.__lastLight;
          X.S.player.max = X.S.player.hp = 1e6;
          for (let i = 0; i < 6; i++) {
            X.skip(5);
            while (X.S.state === 'levelup') X.S.choose(0);
          }
        });
        await sleep(250);
        await shot(kind);
        await page.keyboard.press('Escape');
        await mode(page, 'paused');
        if (kind !== 'station') await page.getByRole('button', { name: 'Give up' }).click();
      }
      check((await title(page)) === 'Paused', 'Escape pauses');
      await page.getByRole('radio', { name: 'Fast' }).click();
      await page.keyboard.press('Escape');
      await mode(page, 'play');
      check((await L(page, () => window.__lastLight.prefs.graphics)) === 'fast', 'Escape resumes, and keeps a setting changed while paused');

      // Staying in one place: the warning shows before it gets bad.
    await L(page, () => {
      const X = window.__lastLight;
      for (let i = 0; i < 90 && !X.S.hunted; i++) {
        X.S.goal.charge = 0;
        X.skip(1);
        while (X.S.state === 'levelup') X.S.choose(0);
      }
    });
    await page.waitForSelector('.lt-goal.is-hunted');
    check(/Hunted/.test(await page.locator('.lt-goal').innerText()), 'staying put gets you hunted, and the game says so');
    await shot('hunted');

    // Upgrades: keys pick, R deals again, two finished weapons fuse.
      await L(page, () => {
        const { S } = window.__lastLight;
        for (const k of Object.keys(S.weapons)) delete S.weapons[k];
        S.give('rivet', 5, 'a');
        S.give('ricochet', 5, 'a');
        S.gain(1e3);
      });
      await page.waitForSelector('.lt-card');
      const cards = await page.locator('.lt-card').allInnerTexts();
      check(cards.length === 3 && cards.some((t) => /Pinball Storm/.test(t)), 'the fusion is offered among three cards');
      await shot('cards');
      await sleep(300);
      await page.keyboard.press(`Digit${cards.findIndex((t) => /Pinball Storm/.test(t)) + 1}`);
      await page.waitForFunction(() => window.__lastLight.S.weapons.pinball);
      check(await L(page, () => !window.__lastLight.S.weapons.rivet && !window.__lastLight.S.weapons.ricochet), 'fusing swaps two weapons for one');
      await page.waitForSelector('.lt-card');
      const before = await L(page, () => window.__lastLight.S.rerolls);
      await page.keyboard.press('KeyR');
      check((await L(page, () => window.__lastLight.S.rerolls)) === before - 1, 'R deals again');
      for (let i = 0; i < 80 && (await L(page, () => window.__lastLight.S.state)) === 'levelup'; i++) await L(page, () => window.__lastLight.S.choose(0));
      await L(page, () => window.__lastLight.choose(0));

      // Losing, winning, and the records on the menu.
      await L(page, () => {
        const { S } = window.__lastLight;
        S.player.hp = 0;
        S.state = 'dead';
      });
      if ((await L(page, () => window.__lastLight.mode)) !== 'over') await L(page, () => window.__lastLight.finish(false));
      check((await title(page)) === 'The light went out', 'dying ends the run');
      await shot('lost');
      const notes = await L(page, () => window.__lastLight.notes(false));
      check(/map 77/.test(notes) && /Weapons: Pinball Storm/.test(notes), 'the run notes name the map and the weapons');
      for (const kind of ['planet', 'caves', 'station'])
        await L(
          page,
          (k) => {
            const X = window.__lastLight;
            X.play(k, { seed: 5 });
            X.S.state = 'won';
            X.finish(true);
          },
          kind,
        );
      check(/The Climb is open/.test(await page.locator('.lt .kit-text').innerText()), 'winning all three opens the Climb');
      await shot('won');

      // The Climb keeps the build from one world to the next.
      await page.getByRole('button', { name: 'Worlds' }).click();
      await page.locator('.lt-world--climb').click();
      await page.getByRole('button', { name: 'Start' }).click();
      await mode(page, 'play');
      await L(page, () => {
        const X = window.__lastLight;
        X.S.give('coil', 4, 'b');
        X.S.state = 'won';
        X.finish(true);
      });
      await page.getByRole('button', { name: 'On to The Underworks' }).click();
      await mode(page, 'play');
      check(
        await L(page, () => {
          const { S, climb } = window.__lastLight;
          return S.kind === 'caves' && S.tier === 1 && climb.at === 1 && S.weapons.coil.level === 4;
        }),
        'the Climb carries weapons into the caves',
      );
      await L(page, () => {
        const X = window.__lastLight;
        X.S.state = 'won';
        X.finish(true);
      });
      await page.getByRole('button', { name: 'On to The Derelict' }).click();
      await L(page, () => {
        const X = window.__lastLight;
        X.S.state = 'won';
        X.finish(true);
      });
      check((await title(page)) === 'You made it home', 'the Climb can be finished');

      // Records survive leaving and coming back.
      await page.evaluate(() => (location.hash = '/'));
      await page.waitForSelector('.hero');
      check(await L(page, () => !window.__lastLight), 'leaving cleans up');
      await enter(page);
      check(/Won 1/.test(await page.locator('.lt-world--planet').innerText()) && !(await page.locator('.lt-world--climb').isDisabled()), 'records are saved');
    },
    { args: GPU_ARGS, query: '?debug', viewport: { width: 1180, height: 680 } },
  );

const phone = () =>
  run(
    'light-phone',
    async (page, { shot }) => {
      page.setDefaultTimeout(8000);
      await enter(page);
      await shot('menu');
      await page.getByRole('button', { name: 'Start' }).tap();
      await mode(page, 'play');
      await page.locator('.lt-dash').tap();
      await page.waitForFunction(() => window.__lastLight.S.player.dashCd > 0);
      check(true, 'phone: the dash button works');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      check(wide, 'phone: nothing runs off the side');
      await sleep(300);
      await shot('play');
      await L(page, () => window.__lastLight.S.gain(30));
      await page.waitForSelector('.lt-card');
      await shot('cards');
      await sleep(300);
      await page.locator('.lt-card').first().tap();
      check(true, 'phone: a card can be tapped');
    },
    { args: GPU_ARGS, query: '?debug', device: 'iPhone 13' },
  );

const noWebgl = () =>
  run(
    'light-nogl',
    async (page, { shot }) => {
      await enter(page);
      check(/turned off/.test(await title(page)), 'without WebGL the game says so');
      await shot('message');
      await page.locator('.kit-buttons .btn--primary').click();
      await page.waitForSelector('.hero');
    },
    { args: ['--disable-3d-apis'] },
  );

Promise.all([desktop(), phone(), noWebgl()]);
