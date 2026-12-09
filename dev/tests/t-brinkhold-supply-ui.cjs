// Brinkhold's Training Yard and Magazine in the browser: each gets a palette card with a picture of its own and a panel that says
// what it does and what it is doing now. The yard says how fast it drills (following its power and its own number), that there is
// no Barracks when there is none, and the magazine says it is feeding, ready, empty or has nothing to feed, with its shelf and the
// guns in reach in the panel; its belt picture changes while it feeds. The two research nodes sit in the tree without crowding it.
// Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const NEW = ['yard', 'magazine'];
const NAMES = { yard: 'Training Yard', magazine: 'Magazine' };
const CATS = { yard: 'Life', magazine: 'Industry' };

/** Start a match (no ceasefire), everything researched and stocked, a barracks, a yard and a magazine with a gun beside it. */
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
    // The starting core makes 8 and the rooms want more: either would make the panel say "short of power" before it said anything about
    // the room. The sim tests cover power; this test is about what the panel says.
    B.ROOMS.yard.power = 0;
    B.ROOMS.magazine.power = 0;
    B.ROOMS.barracks.power = 0;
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
    const ids = {};
    for (const t of ['barracks', 'yard', 'magazine']) ids[t] = (spot(t) || {}).id;
    const mag = F.byId.get(ids.magazine);
    // two one-cell guns on the magazine's row: one touching its east end (a gap of 1 cell) and one 4 cells off
    ids.gun = carve('autocannon', mag.c + mag.w, mag.r).id;
    ids.gun2 = carve('autocannon', mag.c + mag.w + 3, mag.r).id;
    W.fast(3);
    return ids;
  }, grant);
}

(async () => {
await run(
  'brinkhold-supply-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && ids.barracks && ids.yard && ids.magazine && ids.gun && ids.gun2, `setup: every room should have found a place (${JSON.stringify(ids)})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: each card has a picture of its own, named, in its tab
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
        if (NAMES[type]) check(pic.bright > 80, `the ${type} card should show art of its own, not a bare shell (${pic.bright} bright pixels)`);
        urls.add(pic.url);
      }
      check(urls.size === types.length, `the ${cat} cards should not share a picture (${urls.size} different of ${types.length})`);
      for (const t of NEW.filter((n) => CATS[n] === cat)) check(types.includes(t), `${t} should be in the ${cat} tab`);
      await shot(`palette-${cat.toLowerCase()}`);
    }

    // ---- what the card says each does, read from the room's own numbers
    const facts = async (type, cat) => {
      await page.locator('.bh-cat', { hasText: cat }).click();
      await sleep(100);
      await page.locator(`.bh-pal[data-type="${type}"]`).click();
      await sleep(200);
      const text = await page.locator('.bh-facts').first().innerText();
      await page.keyboard.press('Escape');
      await sleep(100);
      return text;
    };
    let f = await facts('yard', 'Life');
    check(/no crew: recruits drill 2x as fast while it is powered and finish as veterans with 40 more health; needs a working Barracks; yards do not stack/.test(f), `the yard card should say what it does: ${JSON.stringify(f)}`);
    f = await facts('magazine', 'Industry');
    check(/holds 80 shells and 16 missiles; loads guns within 6 cells 3 rounds a second with no hauling/.test(f), `the magazine card should say what it does: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.yard.yard.rate = 3;
      B.VET_HP = 50;
      B.ROOMS.magazine.feed.cap.shells = 100;
      B.ROOMS.magazine.feed.cap.missiles = 20;
      B.ROOMS.magazine.feed.range = 4;
      B.ROOMS.magazine.feed.rate = 5;
    });
    f = await facts('yard', 'Life');
    check(/recruits drill 3x as fast while it is powered and finish as veterans with 50 more health/.test(f), `the yard card should follow the room's own rate and the veterans' bonus: ${JSON.stringify(f)}`);
    f = await facts('magazine', 'Industry');
    check(/holds 100 shells and 20 missiles; loads guns within 4 cells 5 rounds a second/.test(f), `and so should the magazine card: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.yard.yard.rate = 2;
      B.VET_HP = 40;
      B.ROOMS.magazine.feed.cap.shells = 80;
      B.ROOMS.magazine.feed.cap.missiles = 16;
      B.ROOMS.magazine.feed.range = 6;
      B.ROOMS.magazine.feed.rate = 3;
    });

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
    const panelText = async () => await page.locator('.bh-panel').first().innerText();

    // pixels of a room's accent colour: how bright its picture is (amber for the belt, lime for the chevrons)
    const accent = async (id, kind) => {
      const q = await T((id) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        const a = W.cellScreen(0, room.c, room.r);
        const z = W.cellScreen(0, room.c + room.w - 1, room.r + room.h - 1);
        const n = W.cellScreen(0, room.c + 1, room.r);
        return { a, z, step: n.x - a.x };
      }, id);
      const buf = await page.screenshot({ clip: { x: q.a.x - q.step / 2 + 8, y: q.a.y - q.step / 2 + 8, width: q.z.x - q.a.x + q.step - 16, height: q.z.y - q.a.y + q.step - 16 } });
      return T(async ([b64, kind]) => {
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
          const amber = d[k] > 215 && d[k + 1] > 150 && d[k + 1] < 215 && d[k + 2] < 130;
          const lime = d[k] > 130 && d[k] < 215 && d[k + 1] > 215 && d[k + 2] < 160;
          if (kind === 'lime' ? lime : amber) n++;
        }
        return n;
      }, [buf.toString('base64'), kind]);
    };

    // ---- the yard: how fast it drills, following its rate and its power, and no barracks
    await select('yard');
    await T(() => window.__brinkhold.fast(0.3));
    await sleep(200);
    let st = await state();
    check(/^Working: recruits drill in 15 s, not 30, and finish as veterans of 190$/.test(st), `a working yard should say how fast it drills: ${JSON.stringify(st)}`);
    let panel = await panelText();
    check(/Drill\s+15 s a recruit \(barracks 30 s\)/.test(panel), `and the panel should give the drill time: ${JSON.stringify(panel)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.yard.yard.rate = 3;
      W.B.VET_HP = 50;
      W.B.SOLDIER_HP = 160;
      W.fast(0.2);
    });
    await sleep(250);
    st = await state();
    check(/^Working: recruits drill in 10 s, not 30, and finish as veterans of 210$/.test(st), `the yard line should follow the room's own rate and the health numbers: ${JSON.stringify(st)}`);
    panel = await panelText();
    check(/Drill\s+10 s a recruit \(barracks 30 s\)/.test(panel), `and so should the panel's drill time: ${JSON.stringify(panel)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.yard.yard.rate = 2;
      W.B.VET_HP = 40;
      W.B.SOLDIER_HP = 150;
      W.fast(0.2);
    });
    // a little short of power (92%: the generic "short" line shows below 90%): the drill time follows it, 30 / (1 + 0.92) = 15.6.
    // The page's drill time is raised to 300 for the check, so that 300 / 1.92 = 156 cannot be mistaken for 300 / (2 * 0.92) = 163.
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 7.36;
      W.B.ROOMS.yard.power = 8;
      W.B.DRILL_TIME = 300;
      W.fast(0.3);
    });
    await sleep(250);
    st = await state();
    check(/^Working: recruits drill in 156 s, not 300, /.test(st), `a yard at 92% power should say 156 s of a 300 s drill: ${JSON.stringify(st)}`);
    panel = await panelText();
    check(/Drill\s+156 s a recruit \(barracks 300 s\)/.test(panel), `and so should the panel: ${JSON.stringify(panel)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 8;
      W.B.ROOMS.yard.power = 0;
      W.B.DRILL_TIME = 30;
      W.fast(0.3);
    });
    await shot('yard-working');
    const chevronsOn = await accent(ids.yard, 'lime');
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.3);
    }, ids.barracks);
    await sleep(250);
    st = await state();
    check(/^No working Barracks: nobody is drilled until one stands$/.test(st), `a yard with no barracks should say so: ${JSON.stringify(st)}`);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = true;
      W.fast(0.3);
    }, ids.barracks);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.3);
    }, ids.yard);
    await sleep(250);
    st = await state();
    check(/^Switched off$/.test(st), `a switched-off yard should say so: ${JSON.stringify(st)}`);
    const chevronsOff = await accent(ids.yard, 'lime');
    check(chevronsOn > chevronsOff + 15, `a working yard's chevrons should be brighter than a switched-off one's (${chevronsOn} lime pixels, off ${chevronsOff})`);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = true;
      W.fast(0.3);
    }, ids.yard);

    // ---- the magazine: feeding, ready, empty, nothing in reach; its shelf, its guns, and a belt that moves while it feeds
    await T(() => {
      // nothing in the core to restock the shelf or the gun, so the numbers below are the belt's alone
      const W = window.__brinkhold;
      const core = W.M.sides[0].byId.get(W.M.sides[0].coreId);
      core.inv.shells = 0;
      core.inv.missiles = 0;
    });
    await select('magazine');
    await T(([id, gunId, gun2Id]) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      F.byId.get(id).inv = { shells: 40 };
      F.byId.get(gunId).inv = {};
      F.byId.get(gun2Id).inv = {};
      W.fast(0.5);
    }, [ids.magazine, ids.gun, ids.gun2]);
    await sleep(250);
    st = await state();
    check(/^Feeding: 3 rounds a second to guns within 6 cells$/.test(st), `a magazine loading a gun should say so: ${JSON.stringify(st)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.magazine.feed.rate = 5;
      B.ROOMS.magazine.feed.range = 4;
      window.__brinkhold.fast(0.2);
    });
    await sleep(250);
    st = await state();
    check(/^Feeding: 5 rounds a second to guns within 4 cells$/.test(st), `the feeding line should follow the room's own rate and range: ${JSON.stringify(st)}`);
    await T(() => {
      window.__brinkhold.B.ROOMS.magazine.feed.rate = 3;
      window.__brinkhold.B.ROOMS.magazine.feed.range = 6;
    });
    // a little short of power (92%): the rounds a second follow it, 3 * 0.92
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 7.36;
      W.B.ROOMS.magazine.power = 8;
      W.fast(0.3);
    });
    await sleep(250);
    st = await state();
    check(/^Feeding: 2\.8 rounds a second to guns within 6 cells$/.test(st), `a magazine at 92% power should say 2.8 rounds a second: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 8;
      W.B.ROOMS.magazine.power = 0;
      W.fast(0.2);
    });
    await shot('magazine-feeding');
    await T(() => window.__brinkhold.fast(9));
    await sleep(250);
    st = await state();
    check(/^Ready: every gun within 6 cells is full$/.test(st), `a magazine with every gun full should say so: ${JSON.stringify(st)}`);
    panel = await panelText();
    check(/Shelf\s+16 of 80 shells, 0 of 16 missiles/.test(panel), `the panel should show the shelf (two guns of 12 have taken 24 of 40): ${JSON.stringify(panel)}`);
    check(/In reach\s+2 guns/.test(panel), `and the guns in reach: ${JSON.stringify(panel)}`);
    // a gun still on the plans is not in reach
    const plan = await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const m = F.byId.get(id);
      const p = W.B.addRoom(F, 'autocannon', m.c + m.w + 1, m.r, 0);
      W.fast(0.05);
      return p && p.id;
    }, ids.magazine);
    check(plan, 'setup: a gun on the plans should have found a place beside the magazine');
    await sleep(250);
    panel = await panelText();
    check(/In reach\s+2 guns/.test(panel), `a gun on the plans should not count as in reach: ${JSON.stringify(panel)}`);
    await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      W.B.demolish(W.M, F, F.byId.get(id));
    }, plan);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.magazine.feed.cap.shells = 100;
      W.B.ROOMS.magazine.feed.cap.missiles = 20;
      W.fast(0.1);
    });
    await sleep(250);
    panel = await panelText();
    check(/Shelf\s+16 of 100 shells, 0 of 20 missiles/.test(panel), `the shelf line should follow the room's own caps: ${JSON.stringify(panel)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.magazine.feed.cap.shells = 80;
      W.B.ROOMS.magazine.feed.cap.missiles = 16;
    });
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.magazine.feed.range = 2;
      W.fast(0.3);
    });
    await sleep(250);
    st = await state();
    check(/^Ready: every gun within 2 cells is full$/.test(st), `the ready line should follow the room's own range: ${JSON.stringify(st)}`);
    panel = await panelText();
    check(/In reach\s+1 gun\b/.test(panel), `and so should the count of guns in reach (the far gun is 4 cells off): ${JSON.stringify(panel)}`);
    await T(() => (window.__brinkhold.B.ROOMS.magazine.feed.range = 6));
    // empty: the shelf is bare and the gun is short
    await T(([id, gunId, gun2Id]) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      F.byId.get(id).inv = {};
      F.byId.get(gunId).inv = {};
      F.byId.get(gun2Id).inv = {};
      W.fast(0.3);
    }, [ids.magazine, ids.gun, ids.gun2]);
    await sleep(250);
    st = await state();
    check(/^Empty: haulers will stock it, and the guns wait on them$/.test(st), `a bare shelf with a gun to feed should say so: ${JSON.stringify(st)}`);
    await T((id) => (window.__brinkhold.M.sides[0].byId.get(id).feed = 0), ids.magazine);
    await sleep(200);
    const idle = await accent(ids.magazine, 'amber');
    await T((id) => (window.__brinkhold.M.sides[0].byId.get(id).feed = 0.6), ids.magazine);
    await sleep(200);
    const feeding = await accent(ids.magazine, 'amber');
    check(feeding > idle + 20, `a magazine's belt should glow while it feeds (${feeding} amber pixels, idle ${idle})`);
    await T((id) => (window.__brinkhold.M.sides[0].byId.get(id).feed = 0), ids.magazine);
    // nothing in reach: both guns are gone
    await T(([a, b]) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      W.B.demolish(W.M, F, F.byId.get(a));
      W.B.demolish(W.M, F, F.byId.get(b));
      W.B.ROOMS.magazine.feed.range = 2;
      W.fast(0.3);
    }, [ids.gun, ids.gun2]);
    await sleep(250);
    st = await state();
    check(/^No gun within 2 cells to feed$/.test(st), `a magazine with no gun in reach should say so: ${JSON.stringify(st)}`);
    panel = await panelText();
    check(/In reach\s+0 guns/.test(panel), `and the panel should count none: ${JSON.stringify(panel)}`);
    await T(() => (window.__brinkhold.B.ROOMS.magazine.feed.range = 6));
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.3);
    }, ids.magazine);
    await sleep(250);
    st = await state();
    check(/^Switched off$/.test(st), `a switched-off magazine should say so: ${JSON.stringify(st)}`);
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: two new nodes, each saying what it unlocks, none on top of another
await run(
  'brinkhold-supply-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    for (const [id, name, unlocks] of [
      ['veterans', 'Veteran Drill', 'Training Yard'],
      ['magazines', 'Ammunition Stores', 'Magazine'],
    ]) {
      const node = page.locator(`${overlay} .bh-node[data-id="${id}"]`);
      check((await node.count()) === 1, `the tree should have ${name}`);
      check((await node.locator('.bh-node__head b').innerText()) === name, `${id} should be named ${name}`);
      check((await node.locator('.bh-node__unlocks').innerText()) === `Unlocks ${unlocks}`, `${name} should say it unlocks ${unlocks}`);
    }
    await page.locator(`${overlay} .bh-node[data-id="magazines"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Ammunition Stores needs .+ first\.$/.test(warn), `a locked click on Ammunition Stores should say why: ${JSON.stringify(warn)}`);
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
    await page.locator(`${overlay} .bh-node[data-id="magazines"]`).scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the Life and Industry cards fit and read
await run(
  'brinkhold-supply-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true, true);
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
  },
  { query: '?debug', device: 'iPhone 13' },
);
})();
