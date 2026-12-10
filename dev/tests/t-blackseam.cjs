// Blackseam in the browser: the title and menus, the real keyboard path, weapons, doors, pause, the map, death and retry,
// finishing a level, and leaving and re-entering the game. (The level layouts themselves are checked by
// t-blackseam-levels.cjs, which needs no browser.)
const { run, sleep } = require('./harness.cjs');

const until = async (page, fn, arg, ms = 12000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(100);
  }
  throw new Error('timed out waiting for: ' + fn.toString().slice(0, 90));
};
const ok = (cond, what) => {
  if (!cond) throw new Error('FAILED: ' + what);
  console.log('  ok:', what);
};

run(
  'blackseam',
  async (page, { shot }) => {
    // ---- title and controls
    await page.evaluate(() => (location.hash = '/play/blackseam'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Blackseam', { timeout: 20000 });
    await sleep(500);
    await shot('title');
    const title = await page.evaluate(() => ({
      buttons: [...document.querySelectorAll('.kit-overlay button')].map((b) => b.textContent),
      options: [...document.querySelectorAll('.kit-option__label')].map((b) => b.textContent),
      state: __blackseam.state,
    }));
    console.log('title:', JSON.stringify(title));
    ok(title.state === 'menu', 'starts on the title');
    ok(title.buttons.includes('Descend') && title.buttons.includes('Controls') && title.buttons.includes('Menu'), 'title has Descend, Controls and Menu');
    ok(title.options.join() === 'Skill,Crosshair,Always run,Mouse', 'options are Skill, Crosshair, Always run, Mouse');
    await page.click('text=Controls');
    await page.waitForSelector('.bs-keys');
    const keysText = await page.textContent('.bs-keys');
    ok(/Tab/.test(keysText) && /Fire/.test(keysText) && /Run/.test(keysText), 'controls list shows Tab, Fire and Run');
    await shot('controls');
    await page.click('.kit-overlay >> text=Back');
    await page.waitForSelector('.kit-overlay >> text=Descend');

    // ---- the real start path (clicks, so the audio context and mouse capture happen inside a user gesture)
    await page.click('.kit-seg__btn >> text=Rookie');
    await page.click('text=Descend');
    await until(page, () => __blackseam.state === 'playing' && __blackseam.sim.tics > 5);
    const s0 = await page.evaluate(() => ({ skill: __blackseam.sim.skillIndex, hp: __blackseam.sim.player.health, ammo: __blackseam.sim.player.ammo.bullets, monsters: __blackseam.sim.monsters.length, audio: !!__blackseam.audio.context }));
    ok(s0.skill === 0 && s0.hp === 100 && s0.ammo === 50, 'Rookie start: 100 health, 50 bullets');
    ok(s0.audio, 'the audio context was created by the click');
    await page.evaluate(() => {
      const p = __blackseam.sim.player;
      p.owned.fill(true);
      p.ammo.shells = 20;
    });

    // ---- keyboard movement (poll: this headless browser can run slowly while the mouse is captured)
    const x0 = await page.evaluate(() => [__blackseam.sim.player.x, __blackseam.sim.player.y]);
    await page.keyboard.down('KeyW');
    await until(page, (x0) => Math.hypot(__blackseam.sim.player.x - x0[0], __blackseam.sim.player.y - x0[1]) > 1.5, x0);
    await page.keyboard.up('KeyW');
    ok(true, 'W walks forward');
    const a0 = await page.evaluate(() => __blackseam.sim.player.angle);
    await page.keyboard.down('ArrowRight');
    await until(page, (a0) => Math.abs(__blackseam.BS.normAngle(__blackseam.sim.player.angle - a0)) > 0.4, a0);
    await page.keyboard.up('ArrowRight');
    const a1 = await page.evaluate(() => __blackseam.sim.player.angle);
    ok(__blackseam_turnedRight(a0, a1), 'the right arrow turns right (angle increases)');
    function __blackseam_turnedRight(a, b) {
      let d = b - a;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return d > 0;
    }

    // ---- weapons: digit keys pick owned weapons, F fires and uses ammo
    await page.keyboard.press('Digit3');
    await until(page, () => __blackseam.sim.player.weapon === 2 && __blackseam.sim.player.ws.state === 'ready');
    ok(true, '3 selects the scattergun');
    await page.keyboard.down('KeyF');
    await until(page, () => __blackseam.sim.player.ammo.shells < 20);
    await page.keyboard.up('KeyF');
    ok(true, 'F fires and uses a shell');
    await page.keyboard.press('Digit1');
    await until(page, () => __blackseam.sim.player.weapon === 0 && __blackseam.sim.player.ws.state === 'ready');
    ok(true, '1 selects the pick');

    // ---- the mouse: look (movementX), one wheel notch is one weapon step, a trackpad burst is not a blur, a click fires
    await until(page, () => document.pointerLockElement === document.querySelector('canvas'));
    ok(true, 'the click on Descend captured the mouse');
    const turn0 = await page.evaluate(() => __blackseam.sim.player.angle);
    await page.evaluate(() => document.querySelector('canvas').dispatchEvent(new MouseEvent('mousemove', { movementX: 100, bubbles: true })));
    await until(page, (a) => Math.abs(__blackseam.BS.normAngle(__blackseam.sim.player.angle - a)) > 0.2, turn0);
    ok(__blackseam_turnedRight(turn0, await page.evaluate(() => __blackseam.sim.player.angle)), 'moving the mouse right turns right');
    await page.keyboard.press('Digit2');
    await until(page, () => __blackseam.sim.player.weapon === 1 && __blackseam.sim.player.ws.state === 'ready');
    await page.evaluate(() => __blackseam.canvasWheel(100));
    await until(page, () => __blackseam.sim.player.weapon === 2 && __blackseam.sim.player.ws.state === 'ready');
    ok(true, 'one wheel notch (100 px) steps from the pistol to the scattergun');
    await sleep(300);
    await page.evaluate(() => {
      for (let i = 0; i < 40; i++) __blackseam.canvasWheel(8); // a trackpad swipe: 40 small events, 320 px in all
    });
    await sleep(400);
    const swiped = await page.evaluate(() => __blackseam.sim.player.weapon);
    ok(swiped === 3, `a 40-event trackpad swipe moves one step, not a blur (scattergun to ${swiped === 3 ? 'spinner' : 'slot ' + (swiped + 1)})`);
    await page.keyboard.press('Digit2');
    await until(page, () => __blackseam.sim.player.weapon === 1 && __blackseam.sim.player.ws.state === 'ready');
    const bullets0 = await page.evaluate(() => __blackseam.sim.player.ammo.bullets);
    const cv = await page.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(cv.x, cv.y);
    await until(page, (b) => __blackseam.sim.player.ammo.bullets < b, bullets0);
    ok(true, 'a left click fires');
    await page.keyboard.press('Digit1');
    await until(page, () => __blackseam.sim.player.weapon === 0 && __blackseam.sim.player.ws.state === 'ready');

    // ---- the automap and the message line
    await page.keyboard.press('Tab');
    await until(page, () => __blackseam.showMap === true);
    await shot('map');
    await page.keyboard.press('Tab');
    await until(page, () => __blackseam.showMap === false);
    ok(true, 'Tab opens and closes the automap');

    // ---- pause
    await page.keyboard.press('KeyP');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    const paused = await page.evaluate(() => ({ state: __blackseam.state, tics: __blackseam.sim.tics }));
    await sleep(600);
    ok(paused.state === 'paused' && (await page.evaluate(() => __blackseam.sim.tics)) === paused.tics, 'P pauses and the simulation stops');
    await shot('paused');
    await page.click('.kit-overlay >> text=Resume');
    await until(page, (t) => __blackseam.state === 'playing' && __blackseam.sim.tics > t, paused.tics);
    ok(true, 'Resume carries on');

    // ---- doors, using the debug hook so the test does not depend on walking speed
    const door = await page.evaluate(() => {
      const B = __blackseam;
      const d = B.sim.L.doors.find((d) => d.kind === 'plain');
      const p = B.sim.player;
      B.sim.god = true;
      p.x = p.px = d.axis === 0 ? d.x + 0.5 : d.x - 0.35;
      p.y = p.py = d.axis === 0 ? d.y - 0.35 : d.y + 0.5;
      p.angle = p.pAngle = d.axis === 0 ? Math.PI / 2 : 0;
      return { x: d.x, y: d.y };
    });
    await page.keyboard.press('KeyE');
    await until(page, (d) => __blackseam.sim.L.doors.find((q) => q.x === d.x && q.y === d.y).open > 0.5, door);
    ok(true, 'E opens a door');
    // a locked door says what it needs
    const locked = await page.evaluate(() => {
      const B = __blackseam;
      const d = B.sim.L.doors.find((d) => d.key);
      const p = B.sim.player;
      p.x = p.px = d.axis === 0 ? d.x + 0.5 : d.x - 0.35;
      p.y = p.py = d.axis === 0 ? d.y + 1.4 : d.y + 0.5;
      p.angle = p.pAngle = d.axis === 0 ? -Math.PI / 2 : 0;
      B.advance(2, { use: true });
      return { open: d.open, msg: B.message, key: d.key };
    });
    ok(locked.open === 0 && /key/.test(locked.msg), `a ${locked.key} door stays shut and says "${locked.msg}"`);

    // ---- death and retry
    await page.evaluate(() => {
      const B = __blackseam;
      B.sim.god = false;
      const p = B.sim.player;
      p.health = 1;
      const m = B.BS.ai.spawn(B.sim, { type: 'rockjaw', x: p.x + 0.6, y: p.y });
      m.state = 'chase';
      m.reaction = 0;
      B.sim.monsters.push(m);
    });
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=You died', { timeout: 20000 });
    await shot('died');
    ok((await page.evaluate(() => __blackseam.state)) === 'over', 'dying shows the death panel');
    await page.click('text=Try again');
    await until(page, () => __blackseam.state === 'playing' && __blackseam.sim.player.health === 100 && !__blackseam.sim.player.dead);
    ok(true, 'Try again restarts with full health');

    // ---- finishing the level: press the exit switch
    await page.evaluate(() => {
      const B = __blackseam;
      B.sim.god = true;
      const sw = B.sim.L.switches[0];
      const p = B.sim.player;
      // stand on the open side of the switch and face it
      const open = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([ox, oy]) => B.sim.L.solid[(sw.y + oy) * B.sim.L.w + sw.x + ox] === 0);
      p.x = p.px = sw.x + 0.5 + open[0] * 0.55;
      p.y = p.py = sw.y + 0.5 + open[1] * 0.55;
      p.angle = p.pAngle = Math.atan2(-open[1], -open[0]);
    });
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=/Kills|Time/', { timeout: 20000 });
    const outro = await page.evaluate(() => ({ state: __blackseam.state, text: document.querySelector('.kit-panel').textContent, saved: JSON.stringify(Object.keys(localStorage).filter((k) => /blackseam/.test(k))) }));
    console.log('end panel:', JSON.stringify(outro.text.slice(0, 160)), outro.saved);
    ok(outro.state === 'done' && /Kills/.test(outro.text) && /Secrets/.test(outro.text) && /Par/.test(outro.text), 'the end panel lists kills, items, secrets, time and par');
    await sleep(700);
    await shot('end');

    // ---- every level's opening line fits on the screen (it wraps instead of running off the edge)
    for (let i = 0; i < 4; i++) {
      const fit = await page.evaluate((i) => {
        const B = __blackseam;
        B.start(i, 1, 1);
        return { name: B.levels[i].name, lines: B.messageLines.slice(), widths: B.messageLines.map((l) => B.BS.art.textWidth(l)) };
      }, i);
      ok(fit.lines.length >= 1 && fit.lines.length <= 3 && fit.widths.every((w) => w + 4 <= 320), `${fit.name}: the opening line fits (${fit.lines.length} line${fit.lines.length > 1 ? 's' : ''}, widest ${Math.max(...fit.widths)} px)`);
    }

    // ---- the last level: the Mother Lode is there, it throws boulders, it dies to gunfire, and the game ends on "Out alive"
    await page.evaluate(() => {
      const B = __blackseam;
      B.start(3, 1, 1, B.BS.startKit(3));
    });
    await until(page, () => __blackseam.state === 'playing' && __blackseam.sim.L.id === 'deepest-shaft');
    const boss = await page.evaluate(() => {
      const B = __blackseam;
      const sim = B.sim;
      const m = sim.monsters.find((m) => m.type === 'motherlode');
      sim.god = true;
      const p = sim.player;
      p.x = p.px = m.x + 5;
      p.y = p.py = m.y;
      p.angle = p.pAngle = Math.PI;
      m.alerted = true;
      m.state = 'chase';
      m.reaction = 0;
      const sheet = B.BS.sprites.build().monsters.motherlode;
      return { hp: m.hp, boss: !!m.def.boss, size: sheet.walk[0].w, bosses: sim.monsters.filter((q) => q.def.boss).length };
    });
    ok(boss.bosses === 1 && boss.hp === 1800 && boss.boss, 'Deepest Shaft has one Mother Lode with 1800 hit points');
    ok(boss.size === 128, 'the Mother Lode has its own 128 px sprite (not the rockjaw one)');
    await page.evaluate(() => {
      const B = __blackseam;
      let thrown = false;
      for (let i = 0; i < 160 && !thrown; i++) {
        B.advance(1, {});
        thrown = B.sim.projectiles.some((q) => q.kind === 'boulder');
      }
      window.__bossThrew = thrown;
    });
    ok(await page.evaluate(() => window.__bossThrew), 'the awake Mother Lode throws a boulder at the player');
    await page.keyboard.press('Digit2');
    await until(page, () => __blackseam.sim.player.weapon === 1 && __blackseam.sim.player.ws.state === 'ready');
    await shot('boss');
    const killed = await page.evaluate(() => {
      const B = __blackseam;
      const sim = B.sim;
      const m = sim.monsters.find((m) => m.type === 'motherlode');
      m.hp = 12; // two pistol hits; the 1800 are not what is being tested here
      for (let i = 0; i < 400 && !m.dead; i++) {
        const p = sim.player;
        p.angle = p.pAngle = Math.atan2(m.y - p.y, m.x - p.x);
        p.ammo.bullets = Math.max(p.ammo.bullets, 10);
        B.advance(1, { fire: true });
      }
      return { dead: m.dead, bossDead: sim.bossDead, state: sim.state };
    });
    ok(killed.dead && killed.bossDead, 'gunfire kills the Mother Lode');
    await page.evaluate(() => __blackseam.advance(160, {}));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Out alive', { timeout: 20000 });
    const finale = await page.evaluate(() => ({ state: __blackseam.state, text: document.querySelector('.kit-panel').textContent, buttons: [...document.querySelectorAll('.kit-overlay button')].map((b) => b.textContent), cleared: localStorage.getItem('workgames:game:blackseam:cleared') }));
    ok(finale.state === 'done' && /Out alive/.test(finale.text), 'killing the boss ends the game on "Out alive"');
    ok(finale.buttons.includes('Play again') && !finale.buttons.includes('Next level'), 'the last panel offers Play again, not Next level');
    ok(finale.cleared !== null, 'finishing the game is remembered');
    await sleep(700);
    await shot('out-alive');

    // ---- leave and come back: nothing leaks and the game mounts again
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    ok(await page.evaluate(() => typeof window.__blackseam === 'undefined'), 'leaving the game removes the debug hook');
    await page.evaluate(() => (location.hash = '/play/blackseam'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Descend', { timeout: 20000 });
    ok(true, 'the game mounts again after leaving');

    // ---- a small window and a big one both render
    for (const [w, h] of [[640, 420], [1600, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      await sleep(300);
    }
    await shot('resized');
  },
  { query: '?debug' },
);
