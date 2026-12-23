// Brinkhold's random events and the Seismic Sensor in the browser. The sensor gets a Defence card with a picture of its own, a card
// line and a panel row that follow the room's own warning time, and a state line that says whether it is listening, how long to the
// tremor, or that the ground is shaking; its rings turn red while a tremor it has told you about is coming. A tremor, a supply crate
// and a wreck storm are each announced (a banner for the tremor, a toast for each), only for the player, and a crate is drawn as a crate.
// A started match has events on. The research tree has Seismology without crowding it. Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Read until `ok` holds (the page redraws on its own clock, which a loaded machine stretches), or fail with what it last saw. */
async function until(read, ok, what, ms = 6000) {
  const t0 = Date.now();
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

/** Start a match (no ceasefire), everything researched and stocked, with one Seismic Sensor placed. */
async function setup(page, T, tap, grant) {
  const overlay = '.kit-overlay:not([hidden])';
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
  const click = tap ? (l) => l.tap() : (l) => l.click();
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector(`${overlay} .bh-help`);
  await click(page.locator(`${overlay} button`, { hasText: 'Dig in' }));
  return T((all) => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal' });
    const B = W.B;
    const M = W.M;
    M.ceasefire = 0;
    const F = M.sides[0];
    if (all) B.grantTech(F, 'all');
    const core = F.byId.get(F.coreId);
    core.inv = { water: 300, food: 300, ore: 0, alloy: 1500, shells: 100, missiles: 20, crystal: 60 };
    while (F.crew.length < 12) B.addCrew(F, core.c, core.r + 1);
    if (!all) return null;
    const carve = (type, c, r) => {
      const s = B.ROOMS[type];
      for (let y = r; y < r + s.h; y++) {
        for (let x = c; x < c + s.w; x++) {
          F.kind[B.idx(x, y)] = B.OPEN;
          F.rockHp[B.idx(x, y)] = 0;
        }
      }
      F.ver++;
      F.structDirty = true;
      F.walkDirty = true;
      const room = B.addRoom(F, type, c, r);
      room.build = 0;
      room.built = true;
      return room;
    };
    const spot = (type) => {
      for (let d = 2; d < 30; d++) {
        for (let dr = -4; dr <= 8; dr++) {
          for (const dc of [d, -d]) {
            const c = core.c + dc;
            const r = core.r + dr;
            if (B.checkPlace(F, type, c, r, { dig: true }).ok) return carve(type, c, r);
          }
        }
      }
      return null;
    };
    const ids = { sensor: (spot('seismic') || {}).id };
    W.fast(1);
    return ids;
  }, grant);
}

(async () => {
await run(
  'brinkhold-events-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && ids.sensor, `setup: the sensor should have found a place (${JSON.stringify(ids)})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- a started match has events on, and the first one is still a way off
    const on = await T(() => {
      const M = window.__brinkhold.M;
      return { ev: !!M.ev, early: M.ev && M.ev.at > M.time + 60 };
    });
    check(on.ev, 'a match started from the game should have events on');
    check(on.early, 'the first event should not come in the first minute');

    // ---- the palette: the sensor has a card with a picture of its own, named, in the Defence tab
    await page.locator('.bh-cat', { hasText: 'Defence' }).click();
    await sleep(200);
    const types = await T(() => {
      const B = window.__brinkhold.B;
      return B.BUILDABLE.filter((t) => (B.ROOMS[t] || {}).cat === 'defence');
    });
    check(types.includes('seismic'), 'the Seismic Sensor should be in the Defence tab');
    const urls = new Set();
    for (const type of types) {
      const card = page.locator(`.bh-pal[data-type="${type}"]`);
      check((await card.count()) === 1, `there should be a palette card for ${type}`);
      if (type === 'seismic') check((await card.locator('.bh-pal__name').innerText()) === 'Seismic Sensor', 'the card should be named Seismic Sensor');
      const pic = await card.locator('canvas').evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let lit = 0;
        let bright = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 40) lit++;
          if (d[i + 3] > 40 && (d[i] + d[i + 1] + d[i + 2]) / 3 > 110) bright++;
        }
        return { lit, bright, url: c.toDataURL() };
      });
      check(pic.lit > 300, `the ${type} card should have a picture (${pic.lit} lit pixels)`);
      if (type === 'seismic') check(pic.bright > 80, `the sensor card should show art of its own, not a bare shell (${pic.bright} bright pixels)`);
      urls.add(pic.url);
    }
    check(urls.size === types.length, `the Defence cards should not share a picture (${urls.size} different of ${types.length})`);
    await shot('palette-defence');

    // ---- what the card says it does, read from the room's own number and the base warning
    const facts = async () => {
      await page.locator('.bh-cat', { hasText: 'Defence' }).click();
      await sleep(100);
      await page.locator('.bh-pal[data-type="seismic"]').click();
      await sleep(200);
      const text = await page.locator('.bh-facts').first().innerText();
      await page.keyboard.press('Escape');
      await sleep(100);
      return text;
    };
    let f = await facts();
    check(/no crew: a tremor is announced 35 s before it strikes instead of 5; sensors do not stack/.test(f), `the sensor card should say what it does: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.seismic.sensor.warn = 50;
      B.BASE_WARN = 8;
    });
    f = await facts();
    check(/a tremor is announced 50 s before it strikes instead of 8/.test(f), `the card should follow the room's own number and the base warning: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.seismic.sensor.warn = 35;
      B.BASE_WARN = 5;
    });

    // ---- select the placed sensor: look at it, then click it
    await T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      const p = W.B.roomCentre(W.M.sides[0], room);
      W.look(p.x, p.y, 1.4);
      W.setPaused(true);
    }, ids.sensor);
    await sleep(250);
    const q = await T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      return W.cellScreen(0, room.c, room.r);
    }, ids.sensor);
    await page.mouse.click(q.x + 8, q.y + 8);
    await sleep(250);
    const state = async () => (await page.locator('.bh-state').first().innerText()).trim();
    const panelText = async () => await page.locator('.bh-panel').first().innerText();

    // red over the sensor, in two zones: the rings (alarm red has green under 0.47 of its red; the idle orange has 0.54 or more) and the lamp in the top-left corner
    const redIn = async (zone) => {
      const box = await T((id) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        const a = W.cellScreen(0, room.c, room.r);
        const n = W.cellScreen(0, room.c + 1, room.r);
        return { x: a.x, y: a.y, step: n.x - a.x };
      }, ids.sensor);
      const buf = await page.screenshot({ clip: { x: box.x - box.step / 2, y: box.y - box.step / 2, width: box.step, height: box.step } });
      return T(async ([b64, zone]) => {
        const im = await new Promise((res) => {
          const i = new Image();
          i.onload = () => res(i);
          i.src = `data:image/png;base64,${b64}`;
        });
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        const g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, im.width, im.height).data;
        let n = 0;
        for (let k = 0; k < d.length; k += 4) {
          const px = (k / 4) % im.width;
          const py = Math.floor(k / 4 / im.width);
          const corner = px < im.width * 0.36 && py < im.height * 0.36;
          if (zone === 'lamp' ? !corner : corner) continue;
          if (d[k] > 115 && d[k + 1] < 0.47 * d[k] && d[k + 2] < 0.5 * d[k]) n++;
        }
        return n;
      }, [buf.toString('base64'), zone]);
    };
    const red = async () => ({ ring: await redIn('ring'), lamp: await redIn('lamp') });
    // freeze the schedule so the sim cannot change the phase under the check
    const set = (o) =>
      T((o) => {
        const W = window.__brinkhold;
        if (o.ev === null) {
          W.M.ev = null;
          return;
        }
        if (!W.M.ev) W.M.ev = W.__ev;
        Object.assign(W.M.ev, { at: 1e9 }, o.ev);
      }, o);
    await T(() => {
      const W = window.__brinkhold;
      W.__ev = W.M.ev;
      W.M.ev.at = 1e9;
    });

    // the page redraws its panel on its own clock, so every read waits for the line it expects
    const line = (re, what) => until(state, (v) => re.test(v), what);
    const panelHas = (re, what) => until(panelText, (v) => re.test(v), what);
    const quiet = (what) => until(red, (v) => v.ring <= idle.ring + 3 && v.lamp <= idle.lamp, what);
    await line(/^Listening: a tremor is announced 35 s ahead$/, 'an idle sensor should say it is listening');
    const idle = await red();
    check(idle.lamp === 0, `an idle sensor's lamp should not be red (${idle.lamp} red pixels)`);
    await panelHas(/Warning\s+35 s ahead of a tremor \(5 s without one\)/, 'the panel should give the warning time');
    await T(() => {
      window.__brinkhold.B.ROOMS.seismic.sensor.warn = 50;
      window.__brinkhold.B.BASE_WARN = 8;
    });
    await panelHas(/Warning\s+50 s ahead of a tremor \(8 s without one\)/, "and follow the room's own number and the base warning");
    await line(/^Listening: a tremor is announced 50 s ahead$/, 'and so should the state line');
    await T(() => {
      window.__brinkhold.B.ROOMS.seismic.sensor.warn = 35;
      window.__brinkhold.B.BASE_WARN = 5;
    });

    await set({ ev: null });
    await line(/^Listening: this siege has no tremors$/, 'with events off the sensor should say there are none');
    await T(() => {
      const W = window.__brinkhold;
      W.M.ev = W.__ev;
    });

    // a tremor announced to this side: the time left, and the rings and lamp go red
    await T(() => {
      const W = window.__brinkhold;
      Object.assign(W.M.ev, { phase: 'warn', told: [1, 0], strike: W.M.time + 12.3 });
    });
    await line(/^Tremor in 13 s$/, 'a coming tremor should say how long');
    const warnRed = await until(red, (v) => v.ring > idle.ring + 8 && v.lamp > 0, `the sensor's rings and lamp should go red while a tremor is coming (idle ${JSON.stringify(idle)})`);
    await shot('sensor-warn');
    // a tremor this side was not told about: still listening, still not red
    await T(() => {
      window.__brinkhold.M.ev.told = [0, 0];
    });
    await line(/^Listening: a tremor is announced 35 s ahead$/, 'a tremor this side has not been told about should not change the line');
    await quiet('and the sensor should not go red for it');
    // told again, but the sensor is switched off: it says nothing and shows nothing
    await T((id) => {
      const W = window.__brinkhold;
      W.M.ev.told = [1, 0];
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.1);
    }, ids.sensor);
    await until(state, (v) => !/^Tremor in/.test(v), 'a sensor that is switched off should not announce a tremor');
    await quiet('and should not go red');
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = true;
      W.fast(0.1);
    }, ids.sensor);
    await line(/^Tremor in \d+ s$/, 'switched back on it should announce the tremor again');
    // the ground shaking
    await T(() => {
      const W = window.__brinkhold;
      Object.assign(W.M.ev, { phase: 'quake', told: [1, 0], end: W.M.time + 10 });
    });
    await line(/^Tremor: the ground is shaking$/, 'a tremor in progress should say so');
    await until(red, (v) => v.ring > idle.ring + 8 && v.lamp > 0, 'and the sensor should be red');
    await T(() => {
      const W = window.__brinkhold;
      Object.assign(W.M.ev, { phase: '', told: [0, 0] });
    });
    await line(/^Listening: a tremor is announced 35 s ahead$/, 'after the tremor the sensor should listen again');
    await quiet('and stop being red');
    check(warnRed.ring > idle.ring, 'setup: the warned ring count should have been measured');

    // ---- the announcements: a banner and a toast for a tremor, a toast for a crate and a storm; nothing for the other side
    const clear = () =>
      T(() => {
        document.querySelectorAll('.kit-toast').forEach((e) => e.remove());
        const b = document.querySelector('.bh-banner');
        b.hidden = true;
        b.textContent = '';
      });
    const fire = async (e) => {
      await clear();
      await T((e) => {
        const W = window.__brinkhold;
        W.M.events.push(e);
        W.fast(0);
      }, e);
      await sleep(150);
      return T(() => {
        const b = document.querySelector('.bh-banner');
        return { toasts: [...document.querySelectorAll('.kit-toast')].map((e) => e.innerText), banner: b.hidden ? '' : b.textContent, kind: b.dataset.kind };
      });
    };
    let r = await fire({ t: 'tremor', phase: 'warn', side: 0, in: 35 });
    check(r.toasts.some((x) => x === 'Seismic Sensor: a tremor will strike in 35 s. Beam open ceilings and keep crew out of fresh digs.'), `a long warning should name the sensor: ${JSON.stringify(r.toasts)}`);
    check(r.banner === 'Tremor in 35 s' && r.kind === 'warn', `and show a warning banner: ${JSON.stringify(r)}`);
    r = await fire({ t: 'tremor', phase: 'warn', side: 0, in: 5 });
    check(r.toasts.some((x) => x === 'Tremor in 5 s! Beam any open ceiling now.'), `a short warning should say to beam now: ${JSON.stringify(r.toasts)}`);
    check(r.banner === 'Tremor in 5 s' && r.kind === 'warn', `and show a warning banner: ${JSON.stringify(r)}`);
    r = await fire({ t: 'tremor', phase: 'quake', side: 0 });
    check(r.banner === 'Tremor' && r.kind === 'war', `a tremor should show its own banner: ${JSON.stringify(r)}`);
    r = await fire({ t: 'tremor', phase: 'over', side: 0 });
    check(r.toasts.some((x) => x === 'The ground is still.'), `the end of a tremor should say so: ${JSON.stringify(r.toasts)}`);
    r = await fire({ t: 'supply', side: 0 });
    check(r.toasts.some((x) => x === 'A supply crate is rising out of the valley. A Grapple Arm on the cliff face could catch it.'), `a crate with no grapple should say what catches it: ${JSON.stringify(r.toasts)}`);
    await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const core = F.byId.get(F.coreId);
      W.B.addRoom(F, 'grapple', core.c, core.r + 6);
    });
    r = await fire({ t: 'supply', side: 0 });
    check(r.toasts.some((x) => x === 'A supply crate is rising out of the valley. Click it to send a grapple.'), `a crate with a grapple should say to click it: ${JSON.stringify(r.toasts)}`);
    r = await fire({ t: 'storm', side: 0 });
    check(r.toasts.some((x) => x === 'Wreck storm: scrap is rising on both cliffs. Grapple arms take what comes close.'), `a storm should be announced: ${JSON.stringify(r.toasts)}`);
    for (const e of [{ t: 'tremor', phase: 'warn', side: 1, in: 35 }, { t: 'tremor', phase: 'quake', side: 1 }, { t: 'tremor', phase: 'over', side: 1 }, { t: 'supply', side: 1 }, { t: 'storm', side: 1 }]) {
      r = await fire(e);
      check(r.toasts.length === 0 && r.banner === '', `${e.t} ${e.phase || ''} for the other side should be silent: ${JSON.stringify(r)}`);
    }

    // ---- a crate is drawn as a crate: its cream canopy shows over the valley
    const crate = async (put) => {
      const at = await T((put) => {
        const W = window.__brinkhold;
        const M = W.M;
        M.wreck = M.wreck.filter((p) => p.kind !== 'crate');
        M.wreckT = [1e9, 1e9];
        const x = 1400;
        const y = 700;
        if (put) M.wreck.push({ id: 9001, side: 0, kind: 'crate', rare: true, x, y, vy: 0, drift: 0, phase: 0, loot: { alloy: 50, shells: 20, ore: 8 }, snag: 0, by: -1, age: 0 });
        W.look(x, y, 1.6);
        W.setPaused(true);
        return { x, y };
      }, put);
      await sleep(300);
      const p = await T(([x, y]) => window.__brinkhold.screenOf(x, y), [at.x, at.y]);
      const buf = await page.screenshot({ clip: { x: Math.max(0, p.x - 50), y: Math.max(0, p.y - 70), width: 100, height: 100 } });
      return T(async (b64) => {
        const im = await new Promise((res) => {
          const i = new Image();
          i.onload = () => res(i);
          i.src = `data:image/png;base64,${b64}`;
        });
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        const g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, im.width, im.height).data;
        let n = 0;
        for (let k = 0; k < d.length; k += 4) if (d[k] > 125 && d[k + 1] > d[k] * 0.72 && d[k + 2] > d[k] * 0.55) n++; // pale cloth: the sky behind it is red
        return n;
      }, buf.toString('base64'));
    };
    const without = await crate(false);
    check(without < 40, `setup: the view should hold no cream before the crate is put in it (${without} pixels)`);
    await until(() => crate(true), (n) => n > 150, 'a crate should be drawn with a cream canopy');
    await shot('crate');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: Seismology in the defence branch, saying what it unlocks, without crowding the others
await run(
  'brinkhold-events-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    await page.keyboard.press('r');
    await sleep(400);
    const overlay = '.kit-overlay:not([hidden])';
    const node = page.locator(`${overlay} .bh-node[data-id="seismics"]`);
    check((await node.count()) === 1, 'the tree should have Seismology');
    check((await node.locator('.bh-node__head b').innerText()) === 'Seismology', 'the node should be named Seismology');
    check((await node.locator('.bh-node__unlocks').innerText()) === 'Unlocks Seismic Sensor', 'and say it unlocks the Seismic Sensor');
    await node.click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Seismology needs .+ first\.$/.test(warn), `a locked click on Seismology should say why: ${JSON.stringify(warn)}`);
    const boxes = await page.locator(`${overlay} .bh-node`).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { id: e.dataset.id, x: r.left, y: r.top, w: r.width, h: r.height };
      }),
    );
    const total = await T(() => Object.keys(window.__brinkhold.B.TECH).length);
    check(boxes.length === total, `setup: the tree should draw every node (${boxes.length} of ${total})`);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const c = boxes[j];
        const hit = a.x < c.x + c.w - 1 && c.x < a.x + a.w - 1 && a.y < c.y + c.h - 1 && c.y < a.y + a.h - 1;
        check(!hit, `tree nodes ${a.id} and ${c.id} should not overlap`);
      }
    }
    await node.scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the sensor's card fits and reads
await run(
  'brinkhold-events-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true, true);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-cat', { hasText: 'Defence' }).tap();
    await sleep(250);
    // the card is in the third row, below the fold of the panel: bring it into view before judging it
    const card = page.locator('.bh-pal[data-type="seismic"]');
    await card.scrollIntoViewIfNeeded();
    await sleep(300);
    const seen = await card.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const name = el.querySelector('.bh-pal__name');
      return { x: r.left, y: r.top, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight, cut: name.scrollWidth > name.clientWidth + 1, text: name.textContent };
    });
    check(seen.w > 40 && seen.h > 40 && seen.x >= 0 && seen.y >= 0 && seen.x + seen.w <= seen.vw && seen.y + seen.h <= seen.vh, `the Seismic Sensor card should be wholly on the phone screen once scrolled to (${JSON.stringify(seen)})`);
    check(seen.text === 'Seismic Sensor' && !seen.cut, `and its name should not be cut off (${JSON.stringify(seen)})`);
    await shot('palette-defence');
  },
  { query: '?debug', device: 'iPhone 13' },
);
})();
