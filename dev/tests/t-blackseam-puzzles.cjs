// Blackseam's puzzle machines on the screen: every level is drawn with every picture it asks for, buttons and dials change
// their picture when they are worked, pools, gates, stamps, tubs and cracked walls move where the rules say they are,
// notices fit and are kept with the map, every sound has a voice, and the title has room for all the levels. (Whether the
// puzzles can be solved is checked by t-blackseam-levels.cjs, which needs no browser.)
const fs = require('fs');
const path = require('path');
const { run, sleep, ROOT } = require('./harness.cjs');

const ok = (cond, what) => {
  if (!cond) throw new Error('FAILED: ' + what);
  console.log('  ok:', what);
};

run(
  'blackseam-puzzles',
  async (page, { shot }) => {
    await page.evaluate(() => {
      localStorage.setItem('workgames:game:blackseam:unlocked', '8');
      location.hash = '/play/blackseam';
    });
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Descend', { timeout: 20000 });

    // ---- the title, with everything unlocked, on a small and a normal window
    for (const [w, h] of [[1000, 620], [1280, 720]]) {
      await page.setViewportSize({ width: w, height: h });
      await sleep(200);
      const title = await page.evaluate(() => {
        const box = document.querySelector('.kit-panel').getBoundingClientRect();
        const shown = [...document.querySelectorAll('.kit-overlay button')].map((b) => ({ text: b.textContent, r: b.getBoundingClientRect() }));
        return { levels: shown.filter((b) => /^\d\. /.test(b.text)).length, fits: box.top >= 0 && box.bottom <= innerHeight && shown.every((b) => b.r.bottom <= innerHeight && b.r.right <= box.right) };
      });
      ok(title.levels === 8 && title.fits, `the title lists all 8 levels and fits in ${w} x ${h}`);
    }
    await shot('title-all');

    // ---- the mine on the title: click a level, or walk down it with the arrow keys; Settings and back keeps the choice
    const picked = () => page.evaluate(() => ({ on: document.querySelector('.bs-mine__level[aria-checked="true"]').textContent, about: document.querySelector('.bs-level h3').textContent }));
    await page.click('.bs-mine__level >> text=Upcast');
    ok((await picked()).about === '3 Upcast', 'clicking a level in the mine picks it and says what it is');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    ok((await picked()).on === '5. Stamp Mill', 'the arrow keys go down the mine level by level');
    await page.click('.kit-overlay >> text=Settings');
    await page.click('.kit-overlay >> text=Done');
    ok((await picked()).on === '5. Stamp Mill', 'the level picked is still picked after a visit to Settings');
    await page.click('.kit-overlay >> text=Descend');
    await page.waitForFunction(() => __blackseam.sim && __blackseam.sim.L.id === 'stamp-mill' && __blackseam.state !== 'menu', null, { timeout: 15000 });
    ok(true, 'Descend starts the level that was picked');
    await page.evaluate(() => {
      __blackseam.start(5, 1, 3); // as Next level does
      location.hash = '/';
    });
    await page.waitForSelector('.hero');
    await page.evaluate(() => (location.hash = '/play/blackseam'));
    await page.waitForSelector('.bs-mine');
    ok((await picked()).on === '6. Tally House', 'coming back, the cage waits at the level you were on');
    await page.evaluate(() => {
      localStorage.setItem('workgames:game:blackseam:unlocked', '2');
      location.hash = '/';
    });
    await page.waitForSelector('.hero');
    await page.evaluate(() => (location.hash = '/play/blackseam'));
    await page.waitForSelector('.bs-mine');
    const shut = await page.evaluate(() => [...document.querySelectorAll('.bs-mine__level')].map((b) => b.disabled));
    ok(shut.join() === 'false,false,true,true,true,true,true,true', 'levels not reached yet cannot be picked');
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await page.focus('.bs-mine__level[aria-checked="true"]');
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    ok((await picked()).on === '2. Galleries', 'nor walked to');
    await page.evaluate(() => localStorage.setItem('workgames:game:blackseam:unlocked', '8'));

    // ---- every level: nothing asks for a picture that is not there, and every notice fits
    const looks = {
      galleries: [12.8, 30.5, 268, 0], upcast: [24.5, 27.4, 97, 3], 'pump-rooms': [11.5, 34.4, -35, -8], 'stamp-mill': [11.5, 7.5, 0, 0],
      'tally-house': [24.5, 20.2, 270, -3], firedamp: [24.4, 28.4, 250, -28], 'deepest-shaft': [22.4, 17.4, 270, 6],
    };
    for (let i = 0; i < 8; i++) {
      const r = await page.evaluate(({ i, looks }) => {
        const B = __blackseam;
        B.start(i, 1, 3);
        B.hold(true);
        const { sim, view, hud } = B;
        sim.god = true;
        const at = looks[sim.L.id];
        if (at) {
          sim.monsters.length = 0;
          const p = sim.player;
          p.x = p.px = at[0];
          p.y = p.py = at[1];
          p.z = p.pz = sim.floorAt(at[0], at[1], 9);
          p.angle = p.pAngle = (at[2] * Math.PI) / 180;
          p.pitch = p.pPitch = (at[3] * Math.PI) / 180;
        }
        for (let k = 0; k < 24; k++) B.advance(1, {});
        const cur = view.level;
        const lays = [cur.solid, ...cur.groups.map((g) => g.mesh)].map((m) => m.geometry.attributes.lay.array);
        const holes = lays.reduce((n, a) => n + a.filter((v) => !Number.isFinite(v)).length, 0);
        const noPicture = cur.panels.filter((q) => view.layerOf[q.shows] === undefined).map((q) => q.shows);
        const notes = sim.L.panels.filter((q) => q.kind === 'note').map((q) => q.text);
        const long = notes.filter((text) => hud.wrap(text).join(' ') !== text);
        return { name: sim.L.name, holes, noPicture, panels: cur.panels.length, notes: notes.length, long, tracks: B.audio.tracks };
      }, { i, looks });
      ok(r.holes === 0 && !r.noPicture.length && !r.long.length, `${r.name}: drawn whole, with ${r.panels} things on the walls; ${r.notes} of them notices, which fit${r.noPicture.length ? ` (no picture: ${r.noPicture.join(' ')})` : ''}${r.long.length ? ` (too long: ${r.long[0].slice(0, 40)})` : ''}`);
      ok(r.tracks === 8, `${r.name}: has a tune`);
      if (i) await shot(`level-${i + 1}`);
    }

    // ---- every sound the rules ask for is there
    const rules = ['sim.js', 'ai.js', 'machines.js'].map((f) => fs.readFileSync(path.join(ROOT, 'games/blackseam', f), 'utf8')).join('\n');
    const names = [...new Set([...rules.matchAll(/\bsnd\(([^,)]*)/g)].flatMap((m) => [...m[1].replace(/[!=]== '[a-z-]+'/g, '').matchAll(/'([a-z-]+)'/g)].map((q) => q[1])))];
    const mute = await page.evaluate((names) => names.filter((n) => !__blackseam.audio.has(n)), names);
    ok(names.length > 30 && !mute.length, `all ${names.length} sounds have a voice${mute.length ? ` (mute: ${mute.join(' ')})` : ''}`);

    // ---- the machines, seen: what is on the screen follows the rules
    await page.evaluate(() => {
      window.stage = (id) => {
        const B = __blackseam;
        B.start(B.levels.findIndex((l) => l.id === id), 1, 3);
        B.hold(true);
        B.sim.monsters.length = 0;
        B.sim.god = true;
        B.draw();
        return B;
      };
      window.standAt = (id) => {
        const { sim } = __blackseam;
        const q = typeof id === 'string' ? sim.machines.byId[id] : id;
        const p = sim.player;
        p.x = p.px = (q.front % sim.L.w) + 0.5;
        p.y = p.py = Math.floor(q.front / sim.L.w) + 0.5;
        p.z = p.pz = q.z;
        p.vx = p.vy = p.vz = 0;
        p.angle = p.pAngle = Math.atan2(q.y + 0.5 - p.y, q.x + 0.5 - p.x);
        p.pitch = p.pPitch = 0;
        return q;
      };
      window.shows = (id) => __blackseam.view.level.panels.find((q) => q.panel.id === id).shows;
      window.group = (kind, test) => __blackseam.view.level.groups.find((g) => g.kind === kind && (!test || test(g[kind])));
    });

    // the E key on a bell, and on the notice beside the board
    await page.evaluate(() => {
      stage('galleries');
      standAt('bellLamp');
      __blackseam.advance(1, {});
      __blackseam.hold(false);
    });
    const before = await page.evaluate(() => shows('bellLamp'));
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => __blackseam.sim.machines.byId.bellLamp.state === 1, null, { timeout: 8000 });
    await sleep(120);
    const after = await page.evaluate(() => shows('bellLamp'));
    ok(before === 'button10' && after === 'button11', `E presses a bell, and it lights up (${before} to ${after})`);
    await page.evaluate(() => standAt(__blackseam.sim.L.panels.find((q) => q.kind === 'note')));
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => /SHIFT BELLS/i.test(__blackseam.message), null, { timeout: 8000 });
    await shot('notice');
    await page.evaluate(() => {
      __blackseam.sim.seen.fill(1);
      __blackseam.advance(300, {});
      __blackseam.hold(true);
      __blackseam.toggleMap();
      __blackseam.draw();
    });
    ok(await page.evaluate(() => __blackseam.message === '' && /SHIFT BELLS/i.test(__blackseam.note)), 'the notice goes away, but the map keeps it');
    await shot('map-with-notice');

    const seen = await page.evaluate(() => {
      const out = {};
      let B = stage('pump-rooms');
      const pool = group('pool');
      const y0 = pool.mesh.position.y;
      out.poolHeard = B.sim.L.pools[0].on;
      B.sim.machines.signals[out.poolHeard] = true;
      B.advance(35 * 12, {});
      out.pool = [y0, pool.mesh.position.y, pool.pool.lo - pool.pool.hi];

      B = stage('stamp-mill');
      const crusher = group('crusher');
      let low = 0;
      let high = -9;
      for (let i = 0; i < 35 * 6; i++) {
        B.advance(1, {});
        low = Math.min(low, crusher.mesh.position.y);
        high = Math.max(high, crusher.mesh.position.y);
      }
      out.crusher = [high, low, crusher.crusher.bottom - crusher.crusher.top];
      const tub = B.sim.decor.find((d) => d.rail);
      const model = B.view.level.decor.get(tub).o;
      const from = model.position.x;
      const p = B.sim.player;
      p.x = p.px = tub.x + 1;
      p.y = p.py = tub.y;
      p.z = p.pz = tub.z;
      p.angle = p.pAngle = Math.PI;
      for (let i = 0; i < 35 * 9; i++) B.advance(1, { fwd: 1, run: true });
      for (let i = 0; i < 30; i++) B.advance(1, {});
      out.tub = [from, model.position.x, tub.x];
      out.plate = group('plate', (q) => q.id === 'plateTub').mesh.position.y;
      standAt('halt');
      B.advance(2, { use: true });
      B.advance(2, {});
      out.halt = shows('halt');

      B = stage('tally-house');
      const dial = [shows('dialOne')];
      standAt('dialOne');
      B.advance(2, { use: true });
      B.advance(2, {});
      dial.push(shows('dialOne'));
      out.dial = dial;
      const gate = group('door', (d) => d.x === 24 && d.y === 17);
      B.sim.machines.signals.vault = true;
      B.advance(40, {});
      out.gate = gate.mesh.position.y;

      B = stage('firedamp');
      const crack = group('door', (d) => d.x === 14 && d.y === 39);
      const whole = crack.mesh.visible;
      Object.assign(B.sim.player, { x: 14.5, y: 34.4, px: 14.5, py: 34.4, angle: Math.PI / 2, pAngle: Math.PI / 2, weapon: 1 });
      B.advance(200, { fire: true });
      out.crack = [whole, crack.mesh.visible];
      const errors = B.view.gl.getContext().getError();
      out.gl = errors;
      return out;
    });
    const near = (a, b, by = 0.03) => Math.abs(a - b) < by;
    ok(near(seen.pool[0], 0) && near(seen.pool[1], seen.pool[2]) && seen.pool[2] < -0.5, `a drained basin is seen to go down (${seen.pool[1].toFixed(2)})`);
    ok(near(seen.crusher[0], 0) && near(seen.crusher[1], seen.crusher[2]), `a stamp is seen to fall all the way (${seen.crusher[1].toFixed(2)})`);
    ok(near(seen.tub[1], seen.tub[2]) && Math.abs(seen.tub[1] - seen.tub[0]) > 5, 'the tub is seen to roll to the end of its rails');
    ok(seen.plate < -0.03, 'and the plate sinks under it');
    ok(seen.halt === 'button51', 'the stop cord lights while it holds');
    ok(seen.dial.join() === 'dial3,dial4', `a dial turns (${seen.dial.join(' to ')})`);
    ok(seen.gate > 0.9, 'a gate slides up when it opens');
    ok(seen.crack[0] && !seen.crack[1], 'a cracked wall is gone once it has come down');
    ok(seen.gl === 0, 'without a complaint from WebGL');
  },
  { query: '?debug', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
);
