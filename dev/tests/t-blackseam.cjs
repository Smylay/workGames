// Blackseam in the browser: the title, settings and menus, the real keyboard path (walking, jumping, looking up and down),
// weapons, doors, pause, the map, monsters breaking apart, both looks, death and retry, finishing a level, and leaving and
// re-entering the game, plus what you see when 3D graphics are turned off. (The level layouts and the movement rules are
// checked by t-blackseam-levels.cjs, which needs no browser, and the look of the puzzle machines by t-blackseam-puzzles.cjs.)
const { run, sleep } = require('./harness.cjs');

/** Wait for fn to return something true, and pass that back. */
const until = async (page, fn, arg, ms = 12000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const got = await page.evaluate(fn, arg);
    if (got) return got;
    await sleep(100);
  }
  throw new Error('timed out waiting for: ' + fn.toString().slice(0, 90));
};
const ok = (cond, what) => {
  if (!cond) throw new Error('FAILED: ' + what);
  console.log('  ok:', what);
};

const game = run(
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
    ok(title.options.join() === 'Skill', 'the title asks only for the skill');

    // ---- settings: they stick, and they are kept
    await page.click('.kit-overlay >> text=Settings');
    await page.waitForSelector('.kit-overlay >> text=Invert mouse');
    const options = await page.evaluate(() => [...document.querySelectorAll('.kit-option__label')].map((b) => b.textContent));
    ok(options.join() === 'Look,Mouse,Invert mouse,Always run,Crosshair', 'settings are Look, Mouse, Invert mouse, Always run, Crosshair');
    await shot('settings');
    await page.click('.kit-seg__btn >> text=Crunch');
    await page.click('.kit-overlay >> text=Done');
    await page.waitForSelector('.kit-overlay >> text=Descend');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('workgames:game:blackseam:settings')));
    ok(saved.look === 'crunch', 'the chosen look is saved');
    await page.click('.kit-overlay >> text=Settings');
    await page.click('.kit-seg__btn >> text=Lamplight');
    await page.click('.kit-overlay >> text=Done');

    await page.click('text=Controls');
    await page.waitForSelector('.bs-keys');
    const keysText = await page.textContent('.bs-keys');
    ok(/Tab/.test(keysText) && /Fire/.test(keysText) && /Jump/.test(keysText) && /Page Up/.test(keysText), 'controls list shows Tab, Fire, Jump and Page Up');
    ok(await page.evaluate(() => { const c = document.querySelector('.kit-content'); return c.scrollHeight <= c.clientHeight + 1; }), 'the whole controls list fits without scrolling');
    await shot('controls');
    await page.click('.kit-overlay >> text=Back');
    await page.waitForSelector('.kit-overlay >> text=Descend');

    // This headless browser stalls while the mouse is captured (even a bare page with one WebGL canvas does), so capturing is
    // refused except in the short part that tests it.
    const letCapture = (yes) =>
      page.evaluate((yes) => {
        const proto = HTMLCanvasElement.prototype;
        window.__lock = window.__lock || proto.requestPointerLock;
        proto.requestPointerLock = yes ? window.__lock : () => Promise.reject(new Error('refused by the test'));
      }, yes);
    await letCapture(false);

    // ---- the real start path (clicks, so the audio context starts inside a user gesture)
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
      __blackseam.sim.god = true; // these are key checks: on a slow machine the monsters would win meanwhile
    });

    // ---- keyboard movement
    const x0 = await page.evaluate(() => [__blackseam.sim.player.x, __blackseam.sim.player.y]);
    await page.keyboard.down('KeyW');
    await until(page, (x0) => Math.hypot(__blackseam.sim.player.x - x0[0], __blackseam.sim.player.y - x0[1]) > 1.5, x0);
    await page.keyboard.up('KeyW');
    ok(true, 'W walks forward');
    /** How far the player has turned since angle a, once it is more than `least` (positive: to the right). */
    const turned = (a, least) => until(page, ([a, least]) => { const d = __blackseam.BS.normAngle(__blackseam.sim.player.angle - a); return Math.abs(d) > least && d; }, [a, least]);
    const a0 = await page.evaluate(() => __blackseam.sim.player.angle);
    await page.keyboard.down('ArrowRight');
    const right = await turned(a0, 0.2);
    await page.keyboard.up('ArrowRight');
    ok(right > 0, 'the right arrow turns right (angle increases)');

    // ---- jumping, and looking up and down without a mouse
    const fromFloor = await page.evaluate(() => __blackseam.sim.player.z);
    await page.keyboard.down('Space');
    await until(page, (z) => __blackseam.sim.player.z > z + 0.2, fromFloor);
    await page.keyboard.up('Space');
    await until(page, (z) => __blackseam.sim.player.ground && __blackseam.sim.player.z <= z + 0.31, fromFloor);
    ok(true, 'Space jumps, and you land again');
    await page.keyboard.down('PageUp');
    await until(page, () => __blackseam.sim.player.pitch > 0.3);
    await page.keyboard.up('PageUp');
    await page.keyboard.down('PageDown');
    await until(page, () => __blackseam.sim.player.pitch < -0.1);
    await page.keyboard.up('PageDown');
    ok(true, 'Page Up looks up and Page Down looks down');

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

    // ---- the wheel: one notch is one weapon step, and a trackpad burst is not a blur
    await page.keyboard.press('Digit2');
    await until(page, () => __blackseam.sim.player.weapon === 1 && __blackseam.sim.player.ws.state === 'ready');
    await page.evaluate(() => __blackseam.canvasWheel(100));
    await until(page, () => __blackseam.sim.player.weapon === 2 && __blackseam.sim.player.ws.state === 'ready');
    ok(true, 'one wheel notch (100 px) steps from the pistol to the scattergun');
    await sleep(300);
    await page.evaluate(() => {
      for (let i = 0; i < 40; i++) __blackseam.canvasWheel(8); // a trackpad swipe: 40 small events, 320 px in all
    });
    await until(page, () => __blackseam.sim.player.weapon !== 2 && __blackseam.sim.player.ws.state === 'ready');
    await sleep(300);
    const swiped = await page.evaluate(() => __blackseam.sim.player.weapon);
    ok(swiped === 3, `a 40-event trackpad swipe moves one step, not a blur (scattergun to ${swiped === 3 ? 'spinner' : 'slot ' + (swiped + 1)})`);
    await page.keyboard.press('Digit2');
    await until(page, () => __blackseam.sim.player.weapon === 1 && __blackseam.sim.player.ws.state === 'ready');

    // ---- the automap and the message line
    await page.keyboard.press('Tab');
    await until(page, () => __blackseam.showMap === true);
    await shot('map');
    await page.keyboard.press('Tab');
    await until(page, () => __blackseam.showMap === false);
    ok(true, 'Tab opens and closes the automap');

    // ---- the mouse: a click fires and captures it, and moving it looks round
    const cv = await page.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, bullets: __blackseam.sim.player.ammo.bullets }; });
    await page.mouse.click(cv.x, cv.y);
    ok(await until(page, (b) => __blackseam.sim.player.ammo.bullets < b, cv.bullets), 'a left click fires');
    await letCapture(true);
    await page.mouse.click(cv.x, cv.y);
    await until(page, () => document.pointerLockElement === document.querySelector('canvas'));
    await letCapture(false);
    ok(true, 'a click on the view captures the mouse');
    const view0 = await page.evaluate(() => {
      const p = __blackseam.sim.player;
      const from = { angle: p.angle, pitch: p.pitch };
      document.querySelector('canvas').dispatchEvent(new MouseEvent('mousemove', { movementX: 100, movementY: -120, bubbles: true }));
      return from;
    });
    ok((await turned(view0.angle, 0.2)) > 0, 'moving the mouse right turns right');
    ok(await until(page, (a) => __blackseam.sim.player.pitch > a + 0.1, view0.pitch), 'moving the mouse forward looks up');

    // ---- pause
    await page.keyboard.press('KeyP');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Paused');
    const paused = await page.evaluate(() => ({ state: __blackseam.state, tics: __blackseam.sim.tics }));
    ok(await until(page, () => !document.pointerLockElement), 'pausing lets the mouse go');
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

    // ---- the 3D view: both looks draw, a killed monster leaves the scene as pieces, and a blast draws
    const seen3d = await page.evaluate(() => {
      const B = __blackseam;
      B.start(0, 1, 1);
      B.hold(true); // no clock: only what advance() and draw() do
      const sim = B.sim;
      const p = sim.player;
      sim.god = true;
      sim.monsters.length = 0;
      /** How many different colours a small copy of the picture has, and how bright it is. */
      const look = () => {
        B.draw(0.02);
        const src = document.querySelector('.bs-view');
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 36;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(src, 0, 0, 64, 36);
        const d = g.getImageData(0, 0, 64, 36).data;
        const seen = new Set();
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) {
          seen.add((d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3));
          sum += d[i] + d[i + 1] + d[i + 2];
        }
        return { colours: seen.size, bright: sum / (64 * 36 * 3), rows: src.height };
      };
      Object.assign(p, { x: 5, px: 5, y: 32, py: 32, angle: 0, pAngle: 0, pitch: 0, pPitch: 0 });
      B.advance(2, {});
      const lamp = look();
      B.setLook('crunch');
      const crunch = look();
      B.setLook('lamp');
      const kinds = ['hollowed', 'foreman', 'slagger', 'rockjaw', 'gloamer'];
      const died = kinds.map((type, i) => {
        const m = B.BS.ai.spawn(sim, { type, x: p.x + 2, y: p.y - 1.5 + i * 0.75, z: 0 });
        sim.monsters.push(m);
        B.advance(1, {});
        const before = B.view.level.debris.length;
        B.BS.ai.damage(sim, m, m.hp + 5, p.x, p.y, 0.5);
        B.advance(2, {});
        return { type, dead: m.dead, pieces: B.view.level.debris.length - before };
      });
      sim.explode(p.x + 3, p.y, 0.3, 100, 2, 'a test', false);
      B.advance(2, {});
      const blast = look();
      return { lamp, crunch, blast, died };
    });
    console.log('3D view:', JSON.stringify(seen3d));
    await shot('pieces');
    await page.evaluate(() => __blackseam.hold(false));
    ok(seen3d.lamp.colours > 60 && seen3d.lamp.bright > 8, `Lamplight draws the yard (${seen3d.lamp.colours} colours)`);
    ok(seen3d.crunch.colours > 30 && seen3d.crunch.rows <= seen3d.lamp.rows * 0.75, `Crunch draws it in fewer rows (${seen3d.crunch.rows} against ${seen3d.lamp.rows})`);
    ok(seen3d.died.every((d) => d.dead && d.pieces >= 2), `every kind of monster breaks into pieces (${seen3d.died.map((d) => `${d.type} ${d.pieces}`).join(', ')})`);
    ok(seen3d.blast.bright > seen3d.lamp.bright, 'a blast lights the yard up');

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
    for (let i = 0; i < 8; i++) {
      const fit = await page.evaluate((i) => {
        const B = __blackseam;
        B.start(i, 1, 1);
        return { name: B.levels[i].name, lines: B.messageLines.slice(), widths: B.messageLines.map((l) => B.hud.widthOf(l)), room: B.hud.size[0] };
      }, i);
      ok(fit.lines.length >= 1 && fit.lines.length <= 3 && fit.widths.every((w) => w + 4 <= fit.room), `${fit.name}: the opening line fits (${fit.lines.length} line${fit.lines.length > 1 ? 's' : ''}, widest ${Math.max(...fit.widths)} px)`);
    }

    // ---- the last level: the Mother Lode is there, it throws boulders, it dies to gunfire, and the game ends on "Out alive"
    await page.evaluate(() => {
      const B = __blackseam;
      const last = B.levels.length - 1;
      B.start(last, 1, 1, B.BS.startKit(last));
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
      p.z = p.pz = m.z; // it lives at the bottom of the lift
      p.angle = p.pAngle = Math.PI;
      m.alerted = true;
      m.state = 'chase';
      m.reaction = 0;
      return { hp: m.hp, boss: !!m.def.boss, tall: m.tall, bosses: sim.monsters.filter((q) => q.def.boss).length };
    });
    ok(boss.bosses === 1 && boss.hp === 2600 && boss.boss, 'Deepest Shaft has one Mother Lode with 2600 hit points');
    ok(boss.tall > 1.3, `the Mother Lode towers over you (${boss.tall} blocks tall)`);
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
      m.hp = 12; // two pistol hits; the 2600 are not what is being tested here
      for (let i = 0; i < 400 && !m.dead; i++) {
        const p = sim.player;
        p.angle = p.pAngle = Math.atan2(m.y - p.y, m.x - p.x);
        p.pitch = Math.atan2(m.z + m.tall / 2 - p.z - p.eye, Math.hypot(m.y - p.y, m.x - p.x));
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
  { query: '?debug', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
);

// ---- a PC with 3D graphics turned off gets told so, and nothing breaks
const noWebgl = run(
  'blackseam-no-webgl',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/blackseam'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=3D graphics are turned off', { timeout: 20000 });
    await shot('message');
    await page.click('.kit-overlay >> text=Back to menu');
    await page.waitForSelector('.hero');
    ok(true, 'without WebGL the game says why it cannot run and goes back to the menu');
  },
  { args: ['--disable-gpu', '--disable-software-rasterizer', '--disable-3d-apis'] },
);

Promise.all([game, noWebgl]);
