// Brinkhold's new defences in the browser: Heavy Flak, Point Defence, Reactive Plate and the Shield Projector each get a palette
// card with a picture of their own and a panel line that says what they do, a projector says what state its field is in and
// draws the field over the rooms it covers, a broken field is announced, and the four research nodes sit in the tree.
// Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const DEFENCE = ['flak', 'heavyflak', 'pointdef', 'plate', 'reactiveplate', 'shieldproj'];
const NAMES = { flak: 'Flak Point', heavyflak: 'Heavy Flak', pointdef: 'Point Defence', plate: 'Armour Plate', reactiveplate: 'Reactive Plate', shieldproj: 'Shield Projector' };

/** Start a match (no ceasefire) with everything researched and stocked, and the new rooms placed. */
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
    B.ROOMS.shieldproj.power = 0; // the starting core makes 8: the panel would say "short of power" before it says anything about the field
    // Face rooms hang just inside the rock's edge: the outermost column of the rows they cover, less their width.
    const at = (type, row) => {
      const s = B.ROOMS[type];
      let edge = 99;
      for (let r = row; r < row + s.h; r++) edge = Math.min(edge, F.face[r - B.SKY] || 99);
      return B.addRoom(F, type, edge - s.w, row);
    };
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
    const out = {};
    out.flak = at('flak', B.SKY).id;
    out.heavyflak = at('heavyflak', B.SKY + 2).id;
    out.pointdef = at('pointdef', B.SKY + 5).id;
    const proj = spot('shieldproj');
    out.shieldproj = proj && proj.id;
    const plate = proj && B.addRoom(F, 'reactiveplate', proj.c + proj.w, proj.r);
    out.reactiveplate = plate && plate.id;
    W.fast(3);
    return out;
  }, grant);
}

(async () => {
await run(
  'brinkhold-defences-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && ids.shieldproj, `setup: the projector should have found a place (${JSON.stringify(ids)})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: six cards, each with a picture of its own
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
      check(pic.lit > 400, `the ${type} card should have a picture (${pic.lit} lit pixels)`);
      urls.add(pic.url);
    }
    check(urls.size === DEFENCE.length, `the defence cards should not share a picture (${urls.size} different of ${DEFENCE.length})`);
    await shot('palette');

    // ---- what the card says each does
    for (const [type, want] of [
      ['heavyflak', /range 760 · shoots down any shell or missile and blimps · 2 shots every 1 s · ×1\.5 the usual odds · 70 damage to a blimp a hit/],
      ['pointdef', /range 300 · shoots down missiles, cluster rounds, pulse rounds, fire shells, bomblets only · one shot every 0\.25 s · ×1\.6 the usual odds/],
      ['flak', /shoots down any shell or missile and blimps · one shot every 0\.7 s/],
      ['reactiveplate', /no single hit takes more than 30: fire and arcs ignore it/],
      ['shieldproj', /field over rooms within 4 cells: 700 charge, \+25\/s once 5 s unhit, 12 s down when broken, a pulse costs 50 and a fire shell 40/],
    ]) {
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const facts = await page.locator('.bh-facts').first().innerText();
      check(want.test(facts), `the ${type} panel should say what it does: ${JSON.stringify(facts)}`);
      await page.keyboard.press('Escape');
      await sleep(100);
    }

    // ---- the flak on the clifftop: a hostile shell in range draws a tracer in the gun's own colour
    await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const room = F.byId.get(id.heavyflak);
      const p = W.B.roomCentre(F, room);
      W.look(p.x - 160, p.y + 10, 1.1);
      W.setPaused(true);
    }, ids);
    await sleep(350);
    await shot('flak-guns');

    // ---- the projector says what its field is doing, and the panel keeps a tally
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
    const field = (shield, delay, down, soaked) => T(([id, a, b, c, d]) => {
      const W = window.__brinkhold;
      const p = W.M.sides[0].byId.get(id.shieldproj);
      p.shield = a;
      p.shDelay = b;
      p.shDown = c;
      p.soaked = d;
      W.fast(0);
    }, [ids, shield, delay, down, soaked]);
    await select('shieldproj');
    await field(700, 0, 0, 0);
    await sleep(150);
    let st = await page.locator('.bh-state').first().innerText();
    check(/^Field full: 700/.test(st), `a full field should say so: ${JSON.stringify(st)}`);
    await shot('field-full');
    await field(300, 3, 0, 1234);
    await sleep(150);
    st = await page.locator('.bh-state').first().innerText();
    check(/^Field 300 of 700: holding, charging in 3 s/.test(st), `a field that was just hit should say it is holding: ${JSON.stringify(st)}`);
    check(/Soaked/.test(await page.locator('.bh-panel').first().innerText()) && /1234 so far/.test(await page.locator('.bh-panel').first().innerText()), 'the panel should keep a tally of what the field has soaked');
    await field(0, 0, 8, 1234);
    await sleep(150);
    st = await page.locator('.bh-state').first().innerText();
    check(/^Field broken, back in 8 s: it restarts from empty/.test(st), `a broken field should say how long: ${JSON.stringify(st)}`);
    await shot('field-broken');

    // ---- the field is drawn: the same view looks different with it up and down
    const view = () => T(([id]) => {
      const W = window.__brinkhold;
      const p = W.M.sides[0].byId.get(id.shieldproj);
      const c = W.B.roomCentre(W.M.sides[0], p);
      W.look(c.x, c.y, 0.9);
      W.setPaused(true);
    }, [ids]);
    await page.keyboard.press('Escape');
    await view();
    await sleep(300);
    await field(0, 0, 0, 0);
    await sleep(200);
    const down = await page.screenshot();
    await field(700, 0, 0, 0);
    await sleep(300);
    const up = await page.screenshot();
    check(!down.equals(up), 'the field should be drawn over the rooms it covers');
    await shot('field-up');

    // ---- a field breaking is announced, and a theirs is a different line
    await T((id) => {
      const W = window.__brinkhold;
      W.M.events.push({ t: 'shieldDown', side: 0, id: id.shieldproj });
      W.fast(0);
    }, ids);
    await sleep(150);
    let toasts = await page.locator('.kit-toast').allInnerTexts();
    check(toasts.some((x) => /A shield broke: it is down for 12 s, then restarts from empty\./.test(x)), `a broken field of yours should be announced: ${JSON.stringify(toasts)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.M.events.push({ t: 'shieldDown', side: 1, id: 999 });
      W.fast(0);
    });
    await sleep(150);
    toasts = await page.locator('.kit-toast').allInnerTexts();
    check(toasts.some((x) => /Their shield broke\./.test(x)), `a broken field of theirs should say so: ${JSON.stringify(toasts)}`);
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: four new nodes in the defence branch, each saying what it unlocks
await run(
  'brinkhold-defences-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    for (const [id, name, unlocks] of [
      ['flakbatteries', 'Flak Batteries', 'Heavy Flak'],
      ['pointguns', 'Point Guns', 'Point Defence'],
      ['reactivearmour', 'Reactive Armour', 'Reactive Plate'],
      ['shields', 'Ion Shields', 'Shield Projector'],
    ]) {
      const node = page.locator(`${overlay} .bh-node[data-id="${id}"]`);
      check((await node.count()) === 1, `the tree should have ${name}`);
      check((await node.locator('.bh-node__head b').innerText()) === name, `${id} should be named ${name}`);
      check((await node.locator('.bh-node__unlocks').innerText()) === `Unlocks ${unlocks}`, `${name} should say it unlocks ${unlocks}`);
    }
    await page.locator(`${overlay} .bh-node[data-id="shields"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Ion Shields needs .+ first\.$/.test(warn), `a locked click on Ion Shields should say why: ${JSON.stringify(warn)}`);
    await page.locator(`${overlay} .bh-node[data-id="shields"]`).scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the defence cards fit and read
await run(
  'brinkhold-defences-ui-phone',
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
