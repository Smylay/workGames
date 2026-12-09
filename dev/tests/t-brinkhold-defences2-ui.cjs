// Brinkhold's second set of defences in the browser: the Decoy Beacon, the Sentry Gun and the Anti-Dig Mesh each get a palette
// card with a picture of their own and a panel line that says what they do; the beacon says how much pull it has left, the sentry
// says when it is firing and swings its barrel onto the raider, a selected mesh draws the zone where raiders dig slowly; the
// three research nodes sit in the defence branch without crowding it. Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const DEFENCE = ['flak', 'heavyflak', 'pointdef', 'plate', 'reactiveplate', 'shieldproj', 'beacon', 'sentry', 'mesh'];
const NAMES = { flak: 'Flak Point', heavyflak: 'Heavy Flak', pointdef: 'Point Defence', plate: 'Armour Plate', reactiveplate: 'Reactive Plate', shieldproj: 'Shield Projector', beacon: 'Decoy Beacon', sentry: 'Sentry Gun', mesh: 'Anti-Dig Mesh' };

/** Start a match (no ceasefire) with everything researched and stocked, and the three new rooms placed. */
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
    B.ROOMS.sentry.power = 0; // the starting core makes 8: the panel would say "short of power" before it says anything about the gun
    // The beacon hangs just inside the rock's edge, at the top of the cliff.
    const beacon = B.addRoom(F, 'beacon', (F.face[0] || 99) - 1, B.SKY);
    // Rooms that go inside the rock: the first spot the rules accept near the core.
    const spot = (type) => {
      for (let d = 2; d < 30; d++) {
        for (let dr = -4; dr <= 8; dr++) {
          for (const dc of [d, -d]) {
            const c = core.c + dc;
            const r = core.r + dr;
            if (B.checkPlace(F, type, c, r).ok) return B.addRoom(F, type, c, r);
          }
        }
      }
      return null;
    };
    const sentry = spot('sentry');
    const mesh = spot('mesh');
    W.fast(3);
    return { beacon: beacon && beacon.id, sentry: sentry && sentry.id, mesh: mesh && mesh.id };
  }, grant);
}

(async () => {
await run(
  'brinkhold-defences2-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && ids.beacon && ids.sentry && ids.mesh, `setup: all three rooms should have found a place (${JSON.stringify(ids)})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: nine defence cards, each with a picture of its own
    await page.locator('.bh-cat', { hasText: 'Defence' }).click();
    await sleep(200);
    const urls = new Set();
    for (const type of DEFENCE) {
      const card = page.locator(`.bh-pal[data-type="${type}"]`);
      check((await card.count()) === 1, `there should be a palette card for ${type}`);
      const name = await card.locator('.bh-pal__name').innerText();
      check(name === NAMES[type], `${type} card is named ${name}`);
      const pic = await card.locator('canvas').evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let lit = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 40) lit++;
        return { lit, url: c.toDataURL() };
      });
      check(pic.lit > 300, `the ${type} card should have a picture (${pic.lit} lit pixels)`);
      urls.add(pic.url);
    }
    check(urls.size === DEFENCE.length, `the defence cards should not share a picture (${urls.size} different of ${DEFENCE.length})`);
    await shot('palette');

    // ---- what the card says each does
    for (const [type, want] of [
      ['beacon', /draws guns that pick their own mark; aimed shots ignore it; fades as the enemy shoots some down/],
      ['sentry', /shoots a raider it can walk to within 6 cells: 8 every 0\.5 s, no crew or ammo/],
      ['mesh', /raiders digging within 3 cells work at 30% speed; meshes do not stack/],
    ]) {
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const facts = await page.locator('.bh-facts').first().innerText();
      check(want.test(facts), `the ${type} panel should say what it does: ${JSON.stringify(facts)}`);
      await page.keyboard.press('Escape');
      await sleep(100);
    }

    // ---- select a placed room: look at it, then click it
    const select = async (key) => {
      await T(([id, k]) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id[k]);
        const p = W.B.roomCentre(W.M.sides[0], room);
        W.look(p.x, p.y, 1.1);
        W.setPaused(true);
      }, [ids, key]);
      await sleep(250);
      const q = await T(([id, k]) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id[k]);
        return W.cellScreen(0, room.c, room.r);
      }, [ids, key]);
      await page.mouse.click(q.x + 8, q.y + 8);
      await sleep(250);
    };
    const lost = (n) => T(([k]) => {
      const W = window.__brinkhold;
      W.M.sides[0].stats.beaconsLost = k;
      W.fast(0);
    }, [n]);

    // ---- the beacon says how much pull it has left
    await select('beacon');
    await lost(0);
    await sleep(150);
    let st = await page.locator('.bh-state').first().innerText();
    check(/^Drawing own-pick fire: pull 16$/.test(st), `a fresh beacon should say its pull: ${JSON.stringify(st)}`);
    let panel = await page.locator('.bh-panel').first().innerText();
    check(/Enemy pull/.test(panel) && /16 \(a gun is 8 to 15; 0 shot down\)/.test(panel), `the panel should compare its pull with a gun's: ${JSON.stringify(panel)}`);
    await shot('beacon-fresh');
    await lost(2);
    await sleep(150);
    st = await page.locator('.bh-state').first().innerText();
    check(/^Drawing own-pick fire: pull 8 \(they have seen through 2\)$/.test(st), `a beacon whose fellows were shot down should say so: ${JSON.stringify(st)}`);
    await lost(5);
    await sleep(150);
    st = await page.locator('.bh-state').first().innerText();
    check(/^The enemy has seen through 5 of them: no pull left \(3\)$/.test(st), `a beacon that no longer fools them should say that: ${JSON.stringify(st)}`);
    await shot('beacon-spent');
    await lost(0);
    await page.keyboard.press('Escape');

    // ---- the sentry: on watch, then firing, and its barrel swings onto the raider
    await select('sentry');
    st = await page.locator('.bh-state').first().innerText();
    check(/^On watch: shoots any raider it can walk to$/.test(st), `an idle sentry should say it is on watch: ${JSON.stringify(st)}`);
    const aim = async (dx, dy) => {
      await T(([id, dx, dy]) => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        const room = F.byId.get(id);
        const C = W.B.C;
        const cx = (room.c + room.w / 2) * C;
        const cy = (room.r + room.h / 2) * C;
        W.M.events.push({ t: 'sentry', side: 0, id, x1: room.c + room.w / 2, y1: room.r + room.h / 2, x2: (cx + dx) / C, y2: (cy + dy) / C });
        W.fast(0);
      }, [ids.sentry, dx, dy]);
      await sleep(700); // the barrel eases round in real time even while the sim is paused
      return T((id) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        return { ft: room._ft, fx: room._fx, fy: room._fy, time: W.M.time, ang: room._ang };
      }, ids.sentry);
    };
    const left = await aim(-260, 40);
    st = await page.locator('.bh-state').first().innerText();
    check(/^Firing on a raider$/.test(st), `a sentry that just fired should say so: ${JSON.stringify(st)}`);
    check(left.ft === left.time && left.fx !== undefined, 'the shot should be noted on the room (when and where)');
    await shot('sentry-left');
    const right = await aim(260, 40);
    const up = await aim(30, -240);
    // the barrel turns onto each raider: the angle from the gun to the shot, in the hold's own frame
    for (const [name, got, dx, dy] of [['to the left', left, -260, 40], ['to the right', right, 260, 40], ['overhead', up, 30, -240]]) {
      const want = Math.atan2(dy, dx);
      check(Math.abs(got.ang - want) < 0.15, `the barrel should swing onto a raider ${name} (${got.ang.toFixed(2)} against ${want.toFixed(2)})`);
    }
    await shot('sentry-up');
    await page.keyboard.press('Escape');

    // ---- the mesh: a state line, and the zone it covers is drawn only while it is selected
    const view = () => T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      const p = W.B.roomCentre(W.M.sides[0], room);
      W.look(p.x, p.y, 0.9);
      W.setPaused(true);
    }, ids.mesh);
    // How far apart two screenshots are: the mean absolute difference per colour channel, so a drifting speck of backdrop does not count and a tint does
    const apart = (a, b) =>
      T(async ([x, y]) => {
        const load = (b64) =>
          new Promise((res) => {
            const im = new Image();
            im.onload = () => res(im);
            im.src = `data:image/png;base64,${b64}`;
          });
        const [i, j] = await Promise.all([load(x), load(y)]);
        const px = (im) => {
          const c = document.createElement('canvas');
          c.width = im.width;
          c.height = im.height;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          return g.getImageData(0, 0, im.width, im.height).data;
        };
        const p = px(i);
        const q = px(j);
        if (p.length !== q.length) return 255;
        let sum = 0;
        for (let k = 0; k < p.length; k += 4) sum += Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]);
        return sum / (p.length / 4) / 3;
      }, [a.toString('base64'), b.toString('base64')]);
    // `n` cells of the row the mesh is on, starting `from` cells west of it (the zone reaches 3 cells out); each is clear of the room and of the selection box round it
    const strip = async (from, n) => {
      const q = await T(([id, from]) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        const a = W.cellScreen(0, room.c - from, room.r);
        const b = W.cellScreen(0, room.c - from + 1, room.r);
        return { a, step: b.x - a.x };
      }, [ids.mesh, from]);
      return page.screenshot({ clip: { x: q.a.x - q.step / 2 + 3, y: q.a.y - q.step / 2 + 3, width: q.step * n - 6, height: q.step - 6 } });
    };
    await view();
    await sleep(300);
    const edge = [[3, 1], [2, 2]]; // inside the zone: its outermost cell, then the two beside the room
    const out = [4, 1]; // one past the zone
    const off = await Promise.all([...edge, out].map(([f, n]) => strip(f, n)));
    await sleep(300);
    const still = await Promise.all([...edge, out].map(([f, n]) => strip(f, n)));
    const noise = [];
    for (let k = 0; k < off.length; k++) noise.push(await apart(off[k], still[k]));
    await select('mesh');
    await view();
    await sleep(300);
    st = await page.locator('.bh-state').first().innerText();
    check(/^Laid: raiders dig at 30% speed within 3 cells$/.test(st), `a laid mesh should say what it does: ${JSON.stringify(st)}`);
    const on = await Promise.all([...edge, out].map(([f, n]) => strip(f, n)));
    const gap = [];
    for (let k = 0; k < on.length; k++) gap.push(await apart(off[k], on[k]));
    check(noise.every((x) => x < 2), `setup: the strips beside the mesh should be still when nothing changes (${noise.map((x) => x.toFixed(2)).join(', ')})`);
    check(gap[0] > 5, `a selected mesh should tint the cells it reaches, out to the third (${gap[0].toFixed(2)})`);
    check(gap[1] > 5, `including the ones beside it (${gap[1].toFixed(2)})`);
    check(gap[2] < 2, `but not the one past that (${gap[2].toFixed(2)})`);
    await shot('mesh-zone');
    await page.keyboard.press('Escape');
    await sleep(300);
    const gone = await Promise.all([...edge, out].map(([f, n]) => strip(f, n)));
    for (let k = 0; k < gone.length; k++) check((await apart(off[k], gone[k])) < 2, 'and put them back when the mesh is deselected');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: three new nodes in the defence branch, each saying what it unlocks, none on top of another
await run(
  'brinkhold-defences2-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    for (const [id, name, unlocks] of [
      ['decoys', 'Decoy Beacons', 'Decoy Beacon'],
      ['sentries', 'Sentry Guns', 'Sentry Gun'],
      ['antidig', 'Anti-Dig Mesh', 'Anti-Dig Mesh'],
    ]) {
      const node = page.locator(`${overlay} .bh-node[data-id="${id}"]`);
      check((await node.count()) === 1, `the tree should have ${name}`);
      check((await node.locator('.bh-node__head b').innerText()) === name, `${id} should be named ${name}`);
      check((await node.locator('.bh-node__unlocks').innerText()) === `Unlocks ${unlocks}`, `${name} should say it unlocks ${unlocks}`);
    }
    await page.locator(`${overlay} .bh-node[data-id="sentries"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Sentry Guns needs .+ first\.$/.test(warn), `a locked click on Sentry Guns should say why: ${JSON.stringify(warn)}`);
    // nothing in the tree sits on top of anything else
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
        const b = boxes[j];
        const hit = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
        check(!hit, `tree nodes ${a.id} and ${b.id} should not overlap`);
      }
    }
    await page.locator(`${overlay} .bh-node[data-id="sentries"]`).scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the defence cards fit and read
await run(
  'brinkhold-defences2-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true, true);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-cat', { hasText: 'Defence' }).tap();
    await sleep(250);
    for (const type of DEFENCE) {
      const box = await page.locator(`.bh-pal[data-type="${type}"]`).boundingBox();
      check(box && box.width > 40 && box.height > 40, `the ${NAMES[type]} card should be on the phone screen (${JSON.stringify(box)})`);
    }
    await shot('palette');
  },
  { query: '?debug', device: 'iPhone 13' },
);
})();
