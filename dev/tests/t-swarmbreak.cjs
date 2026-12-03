// Swarmbreak: menus, building through the real UI, waves and goo, the autopilot winning every
// campaign map, Endless, a Swarm Run draft and the Lab, and a narrow-screen layout.
const { run, sleep } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

async function openGame(page) {
  await page.evaluate(() => (location.hash = '/play/swarmbreak'));
  await page.waitForSelector('.sb-mode');
}

(async () => {
  await run(
    'swarmbreak',
    async (page, { shot }) => {
      const S = (fn, arg) => page.evaluate(fn, arg);
      await openGame(page);
      await shot('home');

      // Campaign map select: only the first map is open on a fresh save.
      await page.getByRole('button', { name: /^Campaign/ }).click();
      await page.waitForSelector('.sb-map');
      const maps = await page.$$eval('.sb-map', (els) => els.map((el) => !el.disabled));
      console.log('map buttons enabled:', maps.join(' '));
      assert(maps.length === 8 && maps[0] && !maps.slice(1).some(Boolean), 'only Landfall should be open');
      await shot('maps');

      // Start Landfall and build a Chaingun through the real UI: key 1, then click a tile.
      await page.locator('.sb-map').first().click();
      await page.waitForSelector('.sb-bar:not([hidden])');
      const cash0 = await S(() => window.__swarm.game.cash);
      const spot = await S(() => window.__swarm.spot('gun'));
      await page.keyboard.press('Digit1');
      const at = await S(({ c, r }) => window.__swarm.toClient((c + 0.5) * 32, (r + 0.5) * 32), spot);
      await page.mouse.move(at.x, at.y);
      await sleep(100);
      await shot('build-ghost');
      await page.mouse.click(at.x, at.y);
      let g = await S(() => ({ towers: window.__swarm.game.towers.length, cash: window.__swarm.game.cash }));
      console.log('built a chaingun:', JSON.stringify(g), 'start cash', cash0);
      assert(g.towers === 1 && g.cash === cash0 - 90, 'clicking a tile in build mode should place a $90 Chaingun');

      // Still in build mode while you can afford another; clicking a road tile does nothing.
      assert((await S(() => window.__swarm.game.build)) === 'gun', 'build mode should stay on after placing');
      const road = await S(() => window.__swarm.toClient(3 * 32, 3.5 * 32));
      await page.mouse.click(road.x, road.y);
      assert((await S(() => window.__swarm.game.towers.length)) === 1, 'the road should not be buildable');
      await page.keyboard.press('Escape');

      // Select it, upgrade with U, and check the panel.
      await page.mouse.click(at.x, at.y);
      await page.waitForSelector('.sb-info:not([hidden])');
      await page.keyboard.press('KeyU');
      g = await S(() => ({ level: window.__swarm.game.towers[0].level, cash: window.__swarm.game.cash }));
      console.log('after U:', JSON.stringify(g));
      assert(g.level === 2, 'U should upgrade the selected tower');
      await page.keyboard.press('KeyT');
      const panel = await page.locator('.sb-info').innerText();
      assert(/Target: Strongest/.test(panel), 'T should switch targeting to Strongest');
      assert(/Upgrade to level 3/.test(panel) && !/object/.test(panel), 'the panel should offer the next upgrade');
      await shot('panel');

      // Send wave 1 with Space and let it play out: kills, and goo on the ground.
      await page.keyboard.press('Space');
      assert((await S(() => window.__swarm.game.wave)) === 1, 'Space should send wave 1');
      await sleep(1500);
      await shot('wave1-live');
      let s = await S(() => window.__swarm.simulate(40));
      const goo = await S(() => window.__swarm.gooPixels());
      console.log('wave 1 after 40 s:', JSON.stringify(s), 'goo pixels', goo);
      assert(s.kills > 20, 'the chaingun should kill mobs');
      assert(goo > 200, 'dead mobs should leave goo');

      // Sell with Delete: 70% back.
      const before = await S(() => ({ cash: window.__swarm.game.cash, spent: window.__swarm.game.towers[0].spent }));
      await page.mouse.click(at.x, at.y);
      await page.keyboard.press('Delete');
      const after = await S(() => ({ cash: window.__swarm.game.cash, towers: window.__swarm.game.towers.length }));
      assert(after.towers === 0 && Math.abs(after.cash - before.cash - Math.round(before.spent * 0.7)) < 0.01, 'Delete should sell for 70%');

      // Doing nothing loses.
      for (let i = 0; i < 12 && (await S(() => window.__swarm.state)) === 'play'; i++) {
        await S(() => {
          window.__swarm.send();
          window.__swarm.simulate(30);
        });
      }
      s = await S(() => window.__swarm.summary());
      console.log('no towers:', JSON.stringify(s));
      assert(s.state === 'over' && !s.won, 'an undefended base should fall');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Overrun');
      await shot('lost');

      // The autopilot wins every campaign map (one retry, since waves are random).
      const results = [];
      for (let i = 0; i < 8; i++) {
        let r;
        for (let attempt = 0; attempt < 2; attempt++) {
          await S((m) => {
            window.__swarm.start('campaign', m);
            window.__swarm.bot(true);
          }, i);
          for (let k = 0; k < 200; k++) {
            r = await S(() => window.__swarm.simulate(30));
            if (r.state !== 'play') break;
          }
          if (r.won) break;
        }
        results.push(`${r.map} ${r.won ? 'won' : 'LOST'} hp${r.hp} kills${r.kills}`);
        assert(r.won, `the autopilot should win ${r.map}`);
        if (i === 7) await shot('won');
      }
      console.log('campaign:', results.join(' | '));
      const stars = await S(() => window.__swarm.progress.stars);
      assert(stars.length === 8 && stars.every((n) => n >= 1), 'every map should have stars');

      // Endless keeps going past the campaign length and records a best.
      await S(() => {
        window.__swarm.start('endless', 1);
        window.__swarm.bot(true);
      });
      for (let k = 0; k < 40; k++) {
        s = await S(() => window.__swarm.simulate(30));
        if (s.state !== 'play' || s.cleared >= 13) break;
      }
      console.log('endless:', JSON.stringify(s));
      assert(s.state === 'play' && s.cleared >= 13, 'Endless should run past wave 12');
      await S(() => {
        window.__swarm.game.hp = 0.5;
        window.__swarm.game.losing = true;
        window.__swarm.simulate(1);
      });
      assert((await S(() => window.__swarm.progress.best[1])) >= 13, 'Endless should save the best wave');

      // Swarm Run: a draft after wave 2, then samples at the end.
      await S(() => window.__swarm.showMenu('run'));
      await page.waitForSelector('.sb-perk');
      await page.getByRole('button', { name: 'Start run' }).click();
      const unlocked = await S(() => [...window.__swarm.game.unlocked]);
      console.log('run starts with:', unlocked.join(', '));
      assert(unlocked.length === 2 && unlocked.includes('gun'), 'a run should start with the Chaingun and one other tower');
      await S(() => window.__swarm.bot(true));
      for (let k = 0; k < 40 && (await S(() => window.__swarm.state)) === 'play'; k++) await S(() => window.__swarm.simulate(10, { stopAtDraft: true }));
      assert((await S(() => window.__swarm.state)) === 'draft', 'a draft should open after wave 2');
      const cards = await page.locator('.sb-card').allInnerTexts();
      console.log('draft:', cards.map((c) => c.replace(/\n/g, ' ')).join(' || '));
      assert(cards.length === 3, 'a draft offers three cards');
      await shot('draft');
      await page.keyboard.press('Digit1');
      assert((await S(() => window.__swarm.state)) === 'play' && (await S(() => window.__swarm.game.run.picked.length)) === 1, 'key 1 should pick the first card');
      for (let k = 0; k < 40; k++) {
        s = await S(() => window.__swarm.simulate(30));
        if (s.state !== 'play' || s.cleared >= 10) break;
      }
      await S(() => {
        window.__swarm.game.losing = true;
        window.__swarm.simulate(1);
      });
      const samples = await S(() => window.__swarm.meta.samples);
      console.log('run before ending it:', JSON.stringify(s), 'samples', samples);
      assert(samples >= 20, 'a run should pay gene samples');
      await page.waitForSelector('.kit-overlay:not([hidden]) >> text=gene samples');
      await shot('run-over');

      // Spend them in the Lab.
      await page.getByRole('button', { name: 'Lab' }).click();
      await page.waitForSelector('.sb-perk');
      await page.locator('.sb-perk', { hasText: 'Forward depot' }).getByRole('button').click();
      assert((await S(() => window.__swarm.meta.perks.cash)) === 1, 'buying a perk should raise its level');
      await shot('lab');

      // A busy late wave, live, to eyeball the swarm and measure the frame rate.
      // Wave 12 on Three Mouths with a full set of towers and a base that can't fall.
      s = await S(() => {
        const X = window.__swarm;
        X.start('campaign', 5);
        const G = X.game;
        G.hp = G.maxHp = 1e6;
        G.cash = 1e5;
        for (const type of ['gun', 'flame', 'mortar']) {
          const at = X.spot(type);
          const t = X.place(type, at.c, at.r);
          X.upgrade(t);
        }
        G.wave = 11;
        G.next = X.wave(12);
        X.send();
        return X.simulate(25);
      });
      const fps = await S(
        () =>
          new Promise((resolve) => {
            let n = 0;
            const t0 = performance.now();
            const f = () => {
              n++;
              if (performance.now() - t0 < 2000) requestAnimationFrame(f);
              else resolve(n / 2);
            };
            requestAnimationFrame(f);
          }),
      );
      console.log(`late wave live: ${JSON.stringify(await S(() => window.__swarm.summary()))} fps ${fps} (headless, software rendering)`);
      await shot('swarm');
    },
    { query: '?debug' },
  );

  await run(
    'swarmbreak-narrow',
    async (page, { shot }) => {
      const S = (fn, arg) => page.evaluate(fn, arg);
      await openGame(page);
      await shot('home');
      await S(() => {
        window.__swarm.start('campaign', 0);
        window.__swarm.place('gun', 3, 5);
        window.__swarm.select(window.__swarm.game.towers[0]);
        window.__swarm.send();
        window.__swarm.simulate(8);
      });
      await sleep(300);
      const layout = await S(() => {
        const bar = document.querySelector('.sb-bar').getBoundingClientRect();
        const btns = [...document.querySelectorAll('.sb-tbtn')].map((b) => b.getBoundingClientRect());
        return { barRight: bar.right, width: innerWidth, lastBtnRight: Math.max(...btns.map((b) => b.right)), send: document.querySelector('.sb-send').getBoundingClientRect().right };
      });
      console.log('narrow layout:', JSON.stringify(layout));
      assert(layout.barRight <= layout.width && layout.send <= layout.width, 'the bar should fit a narrow window');
      await shot('battle');
    },
    { query: '?debug', viewport: { width: 760, height: 640 } },
  );
})();
