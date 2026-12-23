// Brinkhold's five economy rooms in the browser: the Battery Bank, Deep Well, Crystal Refinery, Mess Hall and Assembly Line
// each get a palette card with a picture of their own and a panel that says what they do and what they are doing now; the
// bank reports charging, powering the hold, full, holding and empty; the power bar shows what is stored and does not cry
// "short" while a bank is covering the shortfall; the five research nodes sit in the tree without crowding it. Looks at the
// desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const NEW = ['battery', 'reclaimer', 'refinery', 'mess', 'assembly'];
const NAMES = { battery: 'Battery Bank', reclaimer: 'Deep Well', refinery: 'Crystal Refinery', mess: 'Mess Hall', assembly: 'Assembly Line' };
const CATS = { battery: 'Life', reclaimer: 'Life', mess: 'Life', refinery: 'Industry', assembly: 'Industry' };

/** Start a match (no ceasefire), everything researched and stocked, the five rooms placed and two unmanned sentries as a load. */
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
    // The starting core makes 8 and the rooms want more, and they want hands: either would make the panel say "short of power" or
    // "no crew" before it said anything about the room. The sim tests cover both; this test is about what the panel says.
    for (const t of ['reclaimer', 'refinery', 'mess', 'assembly']) {
      B.ROOMS[t].power = 0;
      B.ROOMS[t].crew = 0;
    }
    const spot = (type, minRow = 0) => {
      for (let d = 2; d < 30; d++) {
        for (let dr = -4; dr <= 8; dr++) {
          for (const dc of [d, -d]) {
            const c = core.c + dc;
            const r = core.r + dr;
            if (r < minRow) continue;
            if (B.checkPlace(F, type, c, r, { dig: true }).ok) {
              // a room that has to be dug out is dug out: open its cells, as a crew would have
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
            }
          }
        }
      }
      return null;
    };
    const ids = {};
    // the reclaimer goes well down, where the depth bonus is large enough to see in the panel
    for (const t of ['battery', 'reclaimer', 'refinery', 'mess', 'assembly']) ids[t] = (spot(t, t === 'reclaimer' ? core.r + 6 : 0) || {}).id;
    ids.loadA = (spot('sentry') || {}).id;
    ids.loadB = (spot('sentry') || {}).id;
    W.fast(3);
    return ids;
  }, grant);
}

(async () => {
await run(
  'brinkhold-economy-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && NEW.every((t) => ids[t]) && ids.loadA && ids.loadB, `setup: every room should have found a place (${JSON.stringify(ids)})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: every card in the Life and Industry tabs has a picture of its own, and the new ones are named
    for (const cat of ['Life', 'Industry']) {
      await page.locator('.bh-cat', { hasText: cat }).click();
      await sleep(200);
      const types = await T((c) => {
        const B = window.__brinkhold.B;
        return B.BUILDABLE.filter((t) => (B.ROOMS[t] || {}).cat === c.toLowerCase());
      }, cat);
      const urls = new Set();
      for (const type of types) {
        const card = page.locator(`.bh-pal[data-type="${type}"]`);
        check((await card.count()) === 1, `there should be a palette card for ${type}`);
        if (NAMES[type]) check((await card.locator('.bh-pal__name').innerText()) === NAMES[type], `${type} card should be named ${NAMES[type]}`);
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
        if (NAMES[type]) {
          // a room with no art of its own falls back to a bare steel shell, which has no bright pixel at all (real art has 140 to 570)
          check(pic.bright > 80, `the ${type} card should show art of its own, not a bare shell (${pic.bright} bright pixels)`);
        }
        urls.add(pic.url);
      }
      check(urls.size === types.length, `the ${cat} cards should not share a picture (${urls.size} different of ${types.length})`);
      for (const t of NEW.filter((n) => CATS[n] === cat)) check(types.includes(t), `${t} should be in the ${cat} tab`);
      await shot(`palette-${cat.toLowerCase()}`);
    }

    // ---- what the card says each does
    for (const [type, cat, want] of [
      ['battery', 'Life', /stores 400 power, 12 a second in or out; banks share one pool/],
      ['reclaimer', 'Life', /\+20\.4 water\/min · \+5% for every row below the lip/],
      ['mess', 'Life', /new hands arrive 50% faster; halls do not stack/],
      ['refinery', 'Industry', /−60 ore\/min · \+2\.7 crystal\/min/],
      ['assembly', 'Industry', /every build goes up 50% faster; lines do not stack/],
    ]) {
      await page.locator('.bh-cat', { hasText: cat }).click();
      await sleep(100);
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const facts = await page.locator('.bh-facts').first().innerText();
      check(want.test(facts), `the ${type} panel should say what it does: ${JSON.stringify(facts)}`);
      await page.keyboard.press('Escape');
      await sleep(100);
    }

    // the card's facts are read from the room's numbers, not written in: a better hall or line changes them
    for (const [type, cat, field, key, want] of [
      ['mess', 'Life', 'mess', 'arrive', /new hands arrive 100% faster/],
      ['assembly', 'Industry', 'assembly', 'build', /every build goes up 100% faster/],
    ]) {
      await T(([t, f, k]) => (window.__brinkhold.B.ROOMS[t][f][k] = 1), [type, field, key]);
      await page.locator('.bh-cat', { hasText: cat }).click();
      await sleep(100);
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const facts = await page.locator('.bh-facts').first().innerText();
      check(want.test(facts), `the ${type} card should follow the room's own number: ${JSON.stringify(facts)}`);
      await T(([t, f, k]) => (window.__brinkhold.B.ROOMS[t][f][k] = 0.5), [type, field, key]);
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
    const state = async () => (await page.locator('.bh-state').first().innerText()).trim();
    /** Set the hold's power (what the core makes) and the bank's charge, and step the sim so the pool reads it. */
    const power = (gen, charge, load) =>
      T(([gen, charge, load, id, a, b]) => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        W.B.ROOMS.core.gen = gen;
        F.byId.get(id).charge = charge;
        for (const l of [a, b]) F.byId.get(l).enabled = load;
        W.fast(0.3);
      }, [gen, charge, load, ids.battery, ids.loadA, ids.loadB]);

    // ---- the battery bank: charging, full, holding, empty, and powering the hold
    await select('battery');
    await power(8, 0, false); // 8 made, nothing wanted
    await sleep(200);
    let st = await state();
    check(/^Charging: \d+ of 400 \(\+8\/s\)$/.test(st), `a bank with spare power should say it is charging: ${JSON.stringify(st)}`);
    let panel = await page.locator('.bh-panel').first().innerText();
    check(/Pool/.test(panel) && /\d+ of 400 stored, \+8\/s/.test(panel), `the panel should show the pool and the rate: ${JSON.stringify(panel)}`);
    await shot('battery-charging');
    await power(8, 400, false);
    await sleep(200);
    st = await state();
    check(/^Full: 400 stored$/.test(st), `a full bank should say so: ${JSON.stringify(st)}`);
    await power(0, 100, false); // nothing made, nothing wanted: the charge just sits
    await sleep(200);
    st = await state();
    check(/^Holding 100 of 400$/.test(st), `a bank with nothing to do should say what it holds: ${JSON.stringify(st)}`);
    await power(0, 0, false);
    await sleep(200);
    st = await state();
    check(/^Empty: no spare power to store$/.test(st), `an empty bank with nothing flowing should say so: ${JSON.stringify(st)}`);
    // the cells fill with the charge: the bank's own picture differs between empty and full, and is steady between two looks at the same charge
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
    const picture = async () => {
      const q = await T((id) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        const a = W.cellScreen(0, room.c, room.r);
        const z = W.cellScreen(0, room.c + room.w - 1, room.r + room.h - 1);
        const n = W.cellScreen(0, room.c + 1, room.r);
        return { a, z, step: n.x - a.x };
      }, ids.battery);
      return page.screenshot({ clip: { x: q.a.x - q.step / 2 + 8, y: q.a.y - q.step / 2 + 8, width: q.z.x - q.a.x + q.step - 16, height: q.z.y - q.a.y + q.step - 16 } });
    };
    await power(0, 0, false);
    await sleep(250);
    const emptyA = await picture();
    const emptyB = await picture();
    await power(0, 400, false);
    await sleep(250);
    const full = await picture();
    await power(0, 200, false);
    await sleep(250);
    const half = await picture();
    const still = await apart(emptyA, emptyB);
    const fill = await apart(emptyA, full);
    const mid = await apart(half, full);
    check(still < 2, `setup: the bank's picture should be steady between two looks (${still.toFixed(2)})`);
    check(fill > 22, `a full bank should look different from an empty one (${fill.toFixed(2)})`);
    check(mid > 11, `and a half-full one different from a full one (${mid.toFixed(2)})`);
    await shot('battery-full');
    await power(0, 300, true); // two sentries want 6 and nothing is made
    await sleep(200);
    st = await state();
    check(/^Powering the hold: \d+ of 400 left \(−6\/s\)$/.test(st), `a bank covering a shortfall should say so: ${JSON.stringify(st)}`);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/−6\/s/.test(panel), `and the panel should show it falling (${JSON.stringify(panel)})`);
    await shot('battery-powering');

    // ---- the power bar: it shows what is stored, and is not "short" while the bank covers the shortfall
    const bar = () =>
      T(() => {
        const el = document.querySelector('.bh-power');
        return { text: el.querySelector('.bh-power__text').textContent, short: el.classList.contains('is-short'), title: el.title };
      });
    let b = await bar();
    check(/^6 \/ 0 · \d+$/.test(b.text), `the bar should show used / made and the stored charge: ${JSON.stringify(b.text)}`);
    check(!b.short, 'the bar should not be marked short while a bank covers the shortfall');
    check(/stored in batteries: \d+ of 400/.test(b.title), `and its tooltip should explain the stored figure: ${JSON.stringify(b.title)}`);
    // the orders list shows only while nothing is selected
    const advice = async () => {
      // (Escape with nothing selected opens the pause menu, so only press it when a room's panel is open)
      if (await page.locator('.bh-state').count()) {
        await page.keyboard.press('Escape');
        await sleep(250);
      }
      return (await page.locator('.bh-advice').first().innerText()).replace(/\s+/g, ' ');
    };
    let adv = await advice();
    check(/Running on batteries: \d+ left, about 50 s at this draw\. Build more power\./.test(adv), `the advice should say the hold is on batteries: ${JSON.stringify(adv)}`);
    check(!/Power short/.test(adv), 'and not call it a shortage');
    await power(0, 0, true); // the bank runs dry
    await sleep(250);
    b = await bar();
    check(b.short, 'the bar should go short once the bank is dry');
    adv = await advice();
    check(/Power short \(0 made, 6 wanted\)/.test(adv), `and the advice should say so: ${JSON.stringify(adv)}`);
    // a bank can give only 12 a second: if more than that is missing, the hold is short even with charge left
    const sentryPower = await T(() => {
      const B = window.__brinkhold.B;
      const was = B.ROOMS.sentry.power;
      B.ROOMS.sentry.power = 20; // two of them: 40 wanted
      return was;
    });
    await power(0, 300, true);
    await sleep(250);
    b = await bar();
    check(b.short, 'the bar should be short when the bank cannot keep up');
    adv = await advice();
    check(/Power short \(0 made, 40 wanted\)/.test(adv) && !/Running on batteries/.test(adv), `and the advice should call it a shortage, not batteries: ${JSON.stringify(adv)}`);
    // a hold a hair short with nothing in the bank is a shortage too: the ratio is above 0.999 but no bank is giving
    await T(() => (window.__brinkhold.B.ROOMS.sentry.power = 10)); // two of them: 20 wanted
    await power(19.98, 0, true);
    await sleep(250);
    adv = await advice();
    check(/Power short \(20 made, 20 wanted\)/.test(adv) && !/Running on batteries/.test(adv), `a hold 0.02 short with an empty bank should be called short, not on batteries: ${JSON.stringify(adv)}`);
    await T((was) => (window.__brinkhold.B.ROOMS.sentry.power = was), sentryPower);
    await power(8, 0, false);

    // ---- the water reclaimer: the panel's output includes the depth bonus
    await select('reclaimer');
    const rc = await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const room = F.byId.get(id);
      return { r: room.r, income: F.income, sky: W.B.SKY };
    }, ids.reclaimer);
    const per = Math.round(0.34 * (1 + 0.05 * Math.max(0, rc.r - rc.sky)) * rc.income * 60 * 10) / 10;
    panel = await page.locator('.bh-panel').first().innerText();
    check(new RegExp(`Water\\s*\\+${String(per).replace('.', '\\.')}/min`).test(panel), `the panel should show ${per} water a minute at row ${rc.r}: ${JSON.stringify(panel)}`);
    check(per > Math.round(0.34 * rc.income * 60 * 10) / 10 + 0.05, `setup: the reclaimer should be deep enough for the bonus to show (row ${rc.r}, ${per})`);
    await shot('reclaimer');
    await page.keyboard.press('Escape');

    // ---- the refinery: it says it needs ore, then that it works
    await select('refinery');
    await T(() => window.__brinkhold.fast(0.5));
    await sleep(200);
    st = await state();
    check(/^Needs ore$/.test(st), `a refinery with no ore should say so: ${JSON.stringify(st)}`);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).inv.ore = 20;
      W.fast(0.5);
    }, ids.refinery);
    await sleep(200);
    st = await state();
    check(/^Working$/.test(st), `and that it works once it has some: ${JSON.stringify(st)}`);
    await shot('refinery');
    await page.keyboard.press('Escape');

    // ---- the mess hall and the assembly line say what they are doing for the hold
    await select('mess');
    st = await state();
    check(/^Serving: new hands arrive every 16 s, not 24$/.test(st), `a mess hall should say how fast hands arrive: ${JSON.stringify(st)}`);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/New hands\s*every 16 s \(24 s with no hall\)/.test(panel), `and the panel should say it too: ${JSON.stringify(panel)}`);
    await shot('mess');
    // the text follows the room's number and not a fixed one: a hall twice as good halves the wait
    await T(() => {
      window.__brinkhold.B.ROOMS.mess.mess.arrive = 1;
      window.__brinkhold.fast(0.3);
    });
    await sleep(250);
    st = await state();
    panel = await page.locator('.bh-panel').first().innerText();
    check(/^Serving: new hands arrive every 12 s, not 24$/.test(st) && /New hands\s*every 12 s/.test(panel), `a better hall should say so: ${JSON.stringify(st)}`);
    await T(() => (window.__brinkhold.B.ROOMS.mess.mess.arrive = 0.5));
    await page.keyboard.press('Escape');
    await select('assembly');
    st = await state();
    check(/^Running: builds go up 50% faster$/.test(st), `an assembly line should say what it does for builds: ${JSON.stringify(st)}`);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/Build speed\s*\+50% on every build/.test(panel), `and the panel should say it too: ${JSON.stringify(panel)}`);
    await shot('assembly');
    await T(() => {
      window.__brinkhold.B.ROOMS.assembly.assembly.build = 1;
      window.__brinkhold.fast(0.3);
    });
    await sleep(250);
    st = await state();
    panel = await page.locator('.bh-panel').first().innerText();
    check(/^Running: builds go up 100% faster$/.test(st) && /Build speed\s*\+100% on every build/.test(panel), `a better line should say so: ${JSON.stringify(st)}`);
    await T(() => (window.__brinkhold.B.ROOMS.assembly.assembly.build = 0.5));
    // a stopped hall or line stops claiming it: the line is dead weight while it is off
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.3);
    }, ids.assembly);
    await sleep(200);
    st = await state();
    check(/^Switched off$/.test(st), `a switched-off line should say so, not claim a bonus: ${JSON.stringify(st)}`);
    await page.keyboard.press('Escape');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: five new nodes, each saying what it unlocks, none on top of another
await run(
  'brinkhold-economy-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    const plain = await T(() => ({ text: document.querySelector('.bh-power__text').textContent, title: document.querySelector('.bh-power').title }));
    check(/^0 \/ 8$/.test(plain.text) && !/batter/.test(plain.title), `with no bank the power bar should show no stored figure: ${JSON.stringify(plain)}`);
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    for (const [id, name, unlocks] of [
      ['batteries', 'Battery Banks', 'Battery Bank'],
      ['aquifers', 'Deep Wells', 'Deep Well'],
      ['refining', 'Crystal Refining', 'Crystal Refinery'],
      ['messhalls', 'Mess Halls', 'Mess Hall'],
      ['assembly', 'Assembly Lines', 'Assembly Line'],
    ]) {
      const node = page.locator(`${overlay} .bh-node[data-id="${id}"]`);
      check((await node.count()) === 1, `the tree should have ${name}`);
      check((await node.locator('.bh-node__head b').innerText()) === name, `${id} should be named ${name}`);
      check((await node.locator('.bh-node__unlocks').innerText()) === `Unlocks ${unlocks}`, `${name} should say it unlocks ${unlocks}`);
    }
    await page.locator(`${overlay} .bh-node[data-id="assembly"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Assembly Lines needs .+ first\.$/.test(warn), `a locked click on Assembly Lines should say why: ${JSON.stringify(warn)}`);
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
        const c = boxes[j];
        const hit = a.x < c.x + c.w - 1 && c.x < a.x + a.w - 1 && a.y < c.y + c.h - 1 && c.y < a.y + a.h - 1;
        check(!hit, `tree nodes ${a.id} and ${c.id} should not overlap`);
      }
    }
    await page.locator(`${overlay} .bh-node[data-id="assembly"]`).scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the Life and Industry cards fit and read, and the power bar still fits with a bank
await run(
  'brinkhold-economy-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, true, true);
    await T(() => window.__brinkhold.setPaused(true));
    for (const cat of ['Life', 'Industry']) {
      await page.locator('.bh-cat', { hasText: cat }).tap();
      await sleep(250);
      for (const type of NEW.filter((n) => CATS[n] === cat)) {
        const box = await page.locator(`.bh-pal[data-type="${type}"]`).boundingBox();
        check(box && box.width > 40 && box.height > 40, `the ${NAMES[type]} card should be on the phone screen (${JSON.stringify(box)})`);
      }
      await shot(`palette-${cat.toLowerCase()}`);
    }
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).charge = 250;
      W.fast(0.3);
    }, ids.battery);
    await sleep(250);
    const fit = await T(() => {
      const el = document.querySelector('.bh-power');
      const r = el.getBoundingClientRect();
      const t = el.querySelector('.bh-power__text');
      return { right: r.right, vw: window.innerWidth, over: t.scrollWidth > t.clientWidth + 1, text: t.textContent };
    });
    check(fit.right <= fit.vw && !fit.over, `the power bar with a bank should fit on the phone: ${JSON.stringify(fit)}`);
    await shot('power-bar');
  },
  { query: '?debug', device: 'iPhone 13' },
);

// ---- a hold short of power says what to do about the power rooms it has before it asks for another, and an empty one says why
await run(
  'brinkhold-economy-ui-taps',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/brinkhold'));
    await page.waitForFunction(() => window.__brinkhold);
    const T = (fn, arg) => page.evaluate(fn, arg);
    const id = await T(() => {
      const W = window.__brinkhold;
      W.start({ seed: 7, diff: 'normal' });
      W.setPaused(true);
      const { B, M } = W;
      const F = M.sides[0];
      B.grantTech(F, 'all');
      for (let r = B.SKY + 2; r < B.GH; r++) {
        for (let c = 0; c < B.GW; c++) {
          if (!B.checkPlace(F, 'geo', c, r).ok) continue;
          const room = B.addRoom(F, 'geo', c, r);
          room.built = true;
          return room.id;
        }
      }
      return 0;
    });
    check(id, 'setup: a tap should fit in the hold');
    /** The hold 4 short, with its one tap empty for the reason given: the advice, and the tap's own line. */
    const look = async (why, short = true) => {
      await T(([id, why, short]) => {
        const F = window.__brinkhold.M.sides[0];
        Object.assign(F.byId.get(id), { staff: 0, enabled: true, cut: false, postless: '', ...why });
        for (const cr of F.crew) cr.post = 0;
        if (why.coming) F.crew[0].post = id;
        Object.assign(F.power, { supply: short ? 8 : 20, demand: 12, ratio: short ? 0.67 : 1, flow: 0 });
      }, [id, why, short]);
      await page.waitForTimeout(350);
      const advice = (await page.locator('.bh-advice').first().innerText()).replace(/\s+/g, ' ');
      const q = await T((id) => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        const p = W.B.roomCentre(F, F.byId.get(id));
        W.look(p.x, p.y, 1.2);
        return new Promise((ok) => setTimeout(() => ok(W.cellScreen(0, F.byId.get(id).c, F.byId.get(id).r)), 150));
      }, id);
      await page.mouse.click(q.x + 8, q.y + 8);
      await page.waitForTimeout(250);
      const state = (await page.locator('.bh-state').first().innerText()).trim();
      await shot(why.name);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      return { advice, state };
    };
    let r = await look({ name: 'coming', coming: true });
    check(/Power short \(8 made, 12 wanted\)\. Crew are on their way to your Geotherm Tap\./.test(r.advice), `crew on their way: ${r.advice}`);
    check(/Its crew are on their way/.test(r.state), `and the tap should say so: ${r.state}`);
    r = await look({ name: 'no-hands', postless: 'short' });
    check(/Your Geotherm Tap is short of crew\. Build a Bunkhouse\./.test(r.advice), `no hands for it: ${r.advice}`);
    check(/No crew free for it/.test(r.state), `and the tap should say so: ${r.state}`);
    r = await look({ name: 'off', enabled: false });
    check(/Your Geotherm Tap is switched off\./.test(r.advice), `switched off: ${r.advice}`);
    r = await look({ name: 'cut', cut: true });
    check(/Your Geotherm Tap is cut off/.test(r.advice), `cut off: ${r.advice}`);
    r = await look({ name: 'standby', postless: 'rest' }, false);
    check(!/Power short|have no crew|has no crew/.test(r.advice), `a tap on standby is nothing to fix: ${r.advice}`);
    check(/On standby/.test(r.state), `and it should say it is on standby: ${r.state}`);
    // nothing standing idle: only then does it ask for another
    await T((id) => (window.__brinkhold.M.sides[0].byId.get(id).staff = 1), id);
    await T(() => Object.assign(window.__brinkhold.M.sides[0].power, { supply: 8, ratio: 0.67 }));
    await page.waitForTimeout(350);
    const adv = (await page.locator('.bh-advice').first().innerText()).replace(/\s+/g, ' ');
    check(/Power short \(8 made, 12 wanted\)\. Build a Geotherm Tap/.test(adv), `every tap at work: ${adv}`);
  },
  { query: '?debug' },
);
})();
