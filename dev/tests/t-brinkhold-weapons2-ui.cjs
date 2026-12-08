// Brinkhold's Arc Projector, EMP Pod and Fire Mortar in the browser: three palette cards with their own art, a panel that says
// what the gun does, a room that is stopped or on fire says so (and shows it), a pulse or a blaze on your side is announced
// without a toast every few seconds, and the shots, lightning and rings are drawn. Looks at the desktop and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Start a siege (no ceasefire) with everything researched, stocked, and the three guns hung on the clifftop. */
async function setup(page, T, tap) {
  const overlay = '.kit-overlay:not([hidden])';
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
  const click = tap ? (l) => l.tap() : (l) => l.click();
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector(`${overlay} .bh-help`);
  await click(page.locator(`${overlay} button`, { hasText: 'Dig in' }));
  return T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal' });
    const B = W.B;
    const M = W.M;
    M.ceasefire = 0;
    const F = M.sides[0];
    B.grantTech(F, 'all');
    const core = F.byId.get(F.coreId);
    core.inv = { water: 300, food: 300, ore: 0, alloy: 900, shells: 100, missiles: 20, crystal: 60 };
    while (F.crew.length < 12) B.addCrew(F, core.c, core.r + 1);
    // Face rooms hang just inside the rock's edge: the outermost column of the rows they cover, less their width.
    const at = (type, row) => {
      const s = B.ROOMS[type];
      let edge = 99;
      for (let r = row; r < row + s.h; r++) edge = Math.min(edge, F.face[r - B.SKY]);
      return B.addRoom(F, type, edge - s.w, row);
    };
    const arc = at('arc', B.SKY);
    const emp = at('emp', B.SKY + 3);
    const fire = at('incendiary', B.SKY + 6);
    W.fast(3);
    return { arc: arc.id, emp: emp.id, fire: fire.id };
  });
}

(async () => {
await run(
  'brinkhold-weapons2-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: three cards, each with a picture of its own
    await page.locator('.bh-cat', { hasText: 'Weapons' }).click();
    await sleep(200);
    const pics = {};
    for (const type of ['arc', 'emp', 'incendiary']) {
      const card = page.locator(`.bh-pal[data-type="${type}"]`);
      check((await card.count()) === 1, `there should be a palette card for ${type}`);
      const name = await card.locator('.bh-pal__name').innerText();
      check(name === { arc: 'Arc Projector', emp: 'EMP Pod', incendiary: 'Fire Mortar' }[type], `${type} card is named ${name}`);
      pics[type] = await card.locator('canvas').evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let lit = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 40) lit++;
        return { lit, url: c.toDataURL() };
      });
      check(pics[type].lit > 400, `the ${type} card should have a picture (${pics[type].lit} lit pixels)`);
    }
    check(new Set(Object.values(pics).map((p) => p.url)).size === 3, 'the three cards should not share a picture');
    await shot('palette');

    // ---- the guns on the clifftop, and what the panel says about each
    const look = (key) => T(([id, k]) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id[k]);
      const p = W.B.roomCentre(W.M.sides[0], room);
      W.look(p.x - 140, p.y + 20, 1.15);
      W.setPaused(true);
    }, [ids, key]);
    await look('emp');
    await sleep(350);
    await shot('guns');
    // What the card says it does: pick it from the palette and read the facts line.
    for (const [type, want] of [['arc', /ignores armour, then arcs to the 2 nearest rooms and stops them for 2\.5 s/], ['emp', /stops every room within 2 cells for 9 s, through rock/], ['incendiary', /sets rooms alight for 14 s: burns through armour/]]) {
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const facts = await page.locator('.bh-facts').first().innerText();
      check(want.test(facts), `the ${type} panel should say what it does: ${JSON.stringify(facts)}`);
      await page.keyboard.press('Escape');
      await sleep(100);
    }

    // ---- a stopped room says so, in the panel and in the picture
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id.arc).stun = 6;
      W.M.sides[0].byId.get(id.emp).burn = 10;
      W.M.sides[0].byId.get(id.fire).burn = 10;
      W.M.sides[0].byId.get(id.fire).stun = 5;
      W.fast(0);
    }, ids);
    for (const [key, want] of [['arc', /Stopped by a pulse, back in 6 s/], ['emp', /On fire, 10 s left/], ['fire', /On fire/]]) {
      await look(key);
      await sleep(200);
      const q = await T(([id, k]) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id[k]);
        return W.cellScreen(0, room.c, room.r);
      }, [ids, key]);
      await page.mouse.click(q.x + 8, q.y + 8);
      await sleep(250);
      const st = await page.locator('.bh-state').first().innerText();
      check(want.test(st), `the ${key} should say what is wrong with it: ${JSON.stringify(st)}`);
    }
    // Fire outranks a stop when a room is both, and a stopped room that is not burning says so.
    await T((id) => { window.__brinkhold.M.sides[0].byId.get(id.fire).burn = 0; window.__brinkhold.fast(0); }, ids);
    await sleep(250);
    check(/Stopped by a pulse, back in 5 s/.test(await page.locator('.bh-state').first().innerText()), 'a stopped room that is not burning should say it is stopped');
    await T((id) => { window.__brinkhold.M.sides[0].byId.get(id.fire).burn = 10; window.__brinkhold.fast(0); }, ids);
    await look('emp');
    await sleep(500);
    await shot('stopped-and-burning');

    // ---- shots, lightning and rings in the air
    await T((id) => {
      const W = window.__brinkhold;
      const M = W.M;
      const room = M.sides[0].byId.get(id.arc);
      const m = W.B.muzzle(M.sides[0], room);
      M.shots.length = 0;
      M.beams.length = 0;
      const base = { side: 0, tx: 0, ty: 0, dmg: 0, t: 0, life: 9 };
      M.shots.push({ ...base, id: 901, kind: 'emp', x: m.x + 260, y: m.y - 20, vx: 380, vy: -20 });
      M.shots.push({ ...base, id: 902, kind: 'fire', x: m.x + 420, y: m.y - 60, vx: 300, vy: 40 });
      M.beams.push({ side: 0, x1: m.x, y1: m.y, x2: m.x + 380, y2: m.y + 120, t: 0.5, arc: true });
      M.beams.push({ side: 0, x1: m.x + 380, y1: m.y + 120, x2: m.x + 330, y2: m.y + 230, t: 0.35, arc: true });
      W.look(m.x + 200, m.y + 40, 1.1);
      W.setPaused(true);
    }, ids);
    await sleep(350);
    await shot('shots');

    // ---- announced, but not every few seconds
    await T(() => {
      const W = window.__brinkhold;
      const p = W.B.roomCentre(W.M.sides[0], W.M.sides[0].byId.get(W.M.sides[0].coreId));
      W.M.events.push({ t: 'pulse', side: 0, x: p.x, y: p.y, r: 80, n: 3 });
      W.fast(0);
      W.look(p.x, p.y, 1.1);
    });
    await sleep(120);
    await shot('pulse');
    let toasts = await page.locator('.kit-toast').allInnerTexts();
    check(toasts.some((t) => /A pulse stopped 3 of your rooms/.test(t)), `a pulse on your rooms should be announced: ${JSON.stringify(toasts)}`);
    await T(() => {
      const W = window.__brinkhold;
      const p = W.B.roomCentre(W.M.sides[0], W.M.sides[0].byId.get(W.M.sides[0].coreId));
      W.M.events.push({ t: 'ignite', side: 0, x: p.x, y: p.y, n: 2 });
      W.fast(0);
    });
    await sleep(150);
    toasts = await page.locator('.kit-toast').allInnerTexts();
    check(!toasts.some((t) => /on fire/.test(t)), `a blaze right behind a pulse should not bury the toast: ${JSON.stringify(toasts)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.M.time += 12;
      const p = W.B.roomCentre(W.M.sides[0], W.M.sides[0].byId.get(W.M.sides[0].coreId));
      W.M.events.push({ t: 'ignite', side: 0, x: p.x, y: p.y, n: 2 });
      W.fast(0);
    });
    await sleep(150);
    await shot('ignite');
    toasts = await page.locator('.kit-toast').allInnerTexts();
    check(toasts.some((t) => /2 rooms on fire/.test(t)), `a blaze later on should be announced: ${JSON.stringify(toasts)}`);
    // Their rooms stopping or burning is not a toast: you did it.
    await T(() => {
      const W = window.__brinkhold;
      W.M.time += 12;
      W.M.events.push({ t: 'pulse', side: 1, x: 5000, y: 300, r: 80, n: 4 });
      W.fast(0);
    });
    await sleep(150);
    toasts = await page.locator('.kit-toast').allInnerTexts();
    check(!toasts.some((t) => /A pulse stopped/.test(t)), `a pulse on their rooms is yours: it should not toast ${JSON.stringify(toasts)}`);
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the cards fit and the panel reads
await run(
  'brinkhold-weapons2-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true);
    await T(() => window.__brinkhold.setPaused(true));
    const tab = page.locator('.bh-cat', { hasText: 'Weapons' });
    await tab.tap();
    await sleep(250);
    const box = await page.locator('.bh-pal[data-type="arc"]').boundingBox();
    check(box && box.width > 40 && box.height > 40, `the Arc Projector card should be on the phone screen (${JSON.stringify(box)})`);
    await shot('palette');
  },
  { query: '?debug', device: 'iPhone 13' },
);
})();
