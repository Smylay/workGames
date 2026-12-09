// Brinkhold's two care rooms in the browser: the Sickbay and the Drone Bay each get a palette card with a picture of their own
// and a panel that says what they do and what they are doing now. The Sickbay reports its free cots and its patients; the Drone
// Bay says which room it is mending and its pace, shows its reach when selected, and its picture changes while it works. The
// advice list tells a player with hurt crew and no Sickbay to build one. The two research nodes sit in the tree without crowding
// it. Looks at the desktop layout and the phone layout.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

const NEW = ['sickbay', 'drone'];
const NAMES = { sickbay: 'Sickbay', drone: 'Drone Bay' };
const CATS = { sickbay: 'Life', drone: 'Defence' };

/** Start a match (no ceasefire), everything researched and stocked, a sickbay and a drone bay placed next to the core. */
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
    B.ROOMS.sickbay.power = 0;
    B.ROOMS.drone.power = 0;
    const spot = (type) => {
      for (let d = 2; d < 30; d++) {
        for (let dr = -4; dr <= 8; dr++) {
          for (const dc of [d, -d]) {
            const c = core.c + dc;
            const r = core.r + dr;
            if (B.checkPlace(F, type, c, r, { dig: true }).ok) {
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
    for (const t of ['sickbay', 'drone']) ids[t] = (spot(t) || {}).id;
    W.fast(3);
    return ids;
  }, grant);
}

(async () => {
await run(
  'brinkhold-care-ui',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const ids = await setup(page, T, false, true);
    check(ids && NEW.every((t) => ids[t]), `setup: both rooms should have found a place (${JSON.stringify(ids)})`);
    const near = await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const dr = F.byId.get(id);
      const core = F.byId.get(F.coreId);
      const dx = Math.max(dr.c - (core.c + core.w - 1), 0, core.c - (dr.c + dr.w - 1));
      const dy = Math.max(dr.r - (core.r + core.h - 1), 0, core.r - (dr.r + dr.h - 1));
      return Math.max(dx, dy);
    }, ids.drone);
    check(near <= 6, `setup: the drone bay should be within six cells of the core, which it will be asked to mend (${near})`);
    await T(() => window.__brinkhold.setPaused(true));

    // ---- the palette: each card has a picture of its own, named, in its tab
    for (const cat of ['Life', 'Defence']) {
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
    let f = await facts('sickbay', 'Life');
    check(/2 cots, no crew: crew hurt below 75% mend 3 HP a second, not 0\.5, until well; not in a raid/.test(f), `the sickbay card should say what it does: ${JSON.stringify(f)}`);
    f = await facts('drone', 'Defence');
    check(/mends the most damaged room within 6 cells, 5 HP a second \(a crew member does 14\) for 25 HP to the alloy; leaves rooms a crew member is mending/.test(f), `the drone bay card should say what it does: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.sickbay.ward.rate = 4.5;
      B.ROOMS.sickbay.ward.beds = 3;
      B.ROOMS.drone.drone.rate = 8;
      B.ROOMS.drone.drone.range = 4;
    });
    f = await facts('sickbay', 'Life');
    check(/^.*3 cots, no crew: crew hurt below 75% mend 5 HP a second/m.test(f), `the sickbay card should follow the room's own rate and cots: ${JSON.stringify(f)}`);
    f = await facts('drone', 'Defence');
    check(/within 4 cells, 8 HP a second \(a crew member does 14\)/.test(f), `and so should the drone bay card: ${JSON.stringify(f)}`);
    await T(() => {
      const B = window.__brinkhold.B;
      B.ROOMS.sickbay.ward.rate = 2.5;
      B.ROOMS.sickbay.ward.beds = 2;
      B.ROOMS.drone.drone.rate = 5;
      B.ROOMS.drone.drone.range = 6;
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

    // ---- the sickbay: free cots, then a patient in one
    await select('sickbay');
    await T(() => window.__brinkhold.fast(0.3));
    await sleep(200);
    let st = await state();
    check(/^Ready: 2 free cots for crew hurt below 75%$/.test(st), `an empty sickbay should say it is ready: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.sickbay.ward.beds = 3;
      W.fast(0.2);
    });
    await sleep(250);
    st = await state();
    check(/^Ready: 3 free cots for crew hurt below 75%$/.test(st), `an empty three-cot sickbay should say so: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.sickbay.ward.beds = 2;
      W.fast(0.2);
    });
    await sleep(250);
    let panel = await page.locator('.bh-panel').first().innerText();
    check(/Patients\s+0 of 2 cots/.test(panel), `the panel should count the patients: ${JSON.stringify(panel)}`);
    await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const room = F.byId.get(id);
      for (const cr of F.crew.slice(0, 2)) {
        cr.hp = 40;
        cr.at = W.B.idx(room.c, room.r + room.h - 1); // in the cot's room: the walk is a step
        cr.x = room.c + 0.5;
        cr.y = room.r + room.h;
        cr.path = null;
        cr.job = null;
        cr.post = 0;
      }
      W.fast(2.5);
    }, ids.sickbay);
    await sleep(250);
    st = await state();
    check(/^Healing 2 of 2 cots: 3 HP a second each$/.test(st), `a sickbay with two patients should say so: ${JSON.stringify(st)}`);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/Patients\s+2 of 2 cots/.test(panel), `and the panel should count two: ${JSON.stringify(panel)}`);
    // the cots follow the room's own number
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.sickbay.ward.beds = 3;
      W.fast(0.2);
    });
    await sleep(250);
    st = await state();
    check(/^Healing 2 of 3 cots: /.test(st), `a three-cot sickbay should say so: ${JSON.stringify(st)}`);
    await T(() => (window.__brinkhold.B.ROOMS.sickbay.ward.beds = 2));
    await shot('sickbay-healing');
    // a little short of power (95%: the generic "short" line shows below 90%): the figure follows it, 2.5 * 0.95 + 0.5
    await T((id) => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 7.6;
      W.B.ROOMS.sickbay.power = 8;
      W.fast(0.3);
    }, ids.sickbay);
    await sleep(250);
    st = await state();
    check(/^Healing 2 of 2 cots: 2\.9 HP a second each$/.test(st), `a sickbay at 95% power should say 2.9 a second: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 8;
      W.B.ROOMS.sickbay.power = 0;
      W.fast(0.3);
    });
    // the patient is drawn lying down in the cots
    const lying = await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const cr = F.crew.find((c) => c.job && c.job.k === 'rest' && c.job.room === id);
      return cr ? { hp: cr.hp, act: cr.act } : null;
    }, ids.sickbay);
    check(lying && lying.act === 'work' && lying.hp > 40, `setup: the patient should be lying in a cot and mending (${JSON.stringify(lying)})`);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = false;
      W.fast(0.3);
    }, ids.sickbay);
    await sleep(200);
    st = await state();
    check(/^Switched off$/.test(st), `a switched-off sickbay should say so: ${JSON.stringify(st)}`);
    await T((id) => {
      const W = window.__brinkhold;
      W.M.sides[0].byId.get(id).enabled = true;
      W.fast(0.3);
    }, ids.sickbay);

    // ---- the drone bay: nothing to mend, mending the core, short of alloy; its reach, and a picture that changes while it works
    await select('drone');
    await T(() => window.__brinkhold.fast(0.3));
    await sleep(200);
    st = await state();
    check(/^Nothing to mend within 6 cells$/.test(st), `an idle drone bay should say so: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.drone.drone.range = 4;
      W.fast(0.2);
    });
    await sleep(250);
    st = await state();
    check(/^Nothing to mend within 4 cells$/.test(st), `the idle line should follow the room's own range: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.drone.drone.range = 6;
      W.fast(0.2);
    });
    await sleep(250);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/Mending/.test(panel) && /Nothing in reach/.test(panel), `the panel should say nothing is in reach: ${JSON.stringify(panel)}`);
    const picture = async () => {
      const q = await T((id) => {
        const W = window.__brinkhold;
        const room = W.M.sides[0].byId.get(id);
        const a = W.cellScreen(0, room.c, room.r);
        const z = W.cellScreen(0, room.c + room.w - 1, room.r + room.h - 1);
        const n = W.cellScreen(0, room.c + 1, room.r);
        return { a, z, step: n.x - a.x };
      }, ids.drone);
      return page.screenshot({ clip: { x: q.a.x - q.step / 2 + 8, y: q.a.y - q.step / 2 + 8, width: q.z.x - q.a.x + q.step - 16, height: q.z.y - q.a.y + q.step - 16 } });
    };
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
    const idleA = await picture();
    const idleB = await picture();
    // the core is 96% healthy: the crew leave it (they mend below 85%) and the drones take it
    await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      F.byId.get(F.coreId).hp = 4800;
      W.fast(0.4);
    });
    await sleep(250);
    st = await state();
    check(/^Mending Command Core: 5 HP a second$/.test(st), `a working drone bay should say what it is mending: ${JSON.stringify(st)}`);
    panel = await page.locator('.bh-panel').first().innerText();
    check(/Mending/.test(panel) && /Command Core \(9[67]%\)/.test(panel), `and the panel should name it and its health: ${JSON.stringify(panel)}`);
    await shot('drone-mending');
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 7.6;
      W.B.ROOMS.drone.power = 8;
      W.fast(0.3);
    });
    await sleep(250);
    st = await state();
    check(/^Mending Command Core: 4\.8 HP a second$/.test(st), `a drone bay at 95% power should say 4.8 a second: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.B.ROOMS.core.gen = 8;
      W.B.ROOMS.drone.power = 0;
      W.fast(0.3);
    });
    const working = await picture();
    const still = await apart(idleA, idleB);
    const work = await apart(idleA, working);
    check(still < 2, `setup: an idle drone bay's picture should be steady between two looks (${still.toFixed(2)})`);
    check(work > 3, `a drone bay's picture should change while its drones work (${work.toFixed(2)})`);
    // it shows its reach: a dashed violet box six cells all round the bay, nothing of the kind outside it
    await T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      const p = W.B.roomCentre(W.M.sides[0], room);
      W.look(p.x, p.y, 0.55);
    }, ids.drone);
    await sleep(300);
    const violet = (x, y, w, h) =>
      page
        .screenshot({ clip: { x, y, width: w, height: h } })
        .then((buf) =>
          T(async (b64) => {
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
            let sum = 0;
            for (let k = 0; k < d.length; k += 4) sum += d[k + 2] - d[k + 1]; // blue over green: the dark ground has none, a violet dash a lot, the mesh's pale blue little
            return sum / (d.length / 4);
          }, buf.toString('base64')),
        );
    const box = await T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      const a = W.cellScreen(0, Math.max(0, room.c - 6), Math.max(0, room.r - 6));
      const z = W.cellScreen(0, room.c + room.w + 5, room.r + room.h + 5);
      const step = W.cellScreen(0, room.c + 1, room.r).x - W.cellScreen(0, room.c, room.r).x;
      return { left: a.x - step / 2, top: a.y - step / 2, right: z.x + step / 2, bottom: z.y + step / 2, step };
    }, ids.drone);
    const vy = box.top + 20;
    const vh = box.bottom - box.top - 40;
    const onEdge = await violet(box.left - 2, vy, 5, vh);
    const outside = await violet(box.left - 30, vy, 5, vh);
    const inside = await violet(box.left + 20, vy, 5, vh);
    check(onEdge - outside > 11, `a selected drone bay should draw its reach: the box's edge should be violet (edge ${onEdge.toFixed(1)}, outside ${outside.toFixed(1)})`);
    check(inside - outside > 6, `and tint what is inside it (inside ${inside.toFixed(1)}, outside ${outside.toFixed(1)})`);
    await shot('drone-reach');
    // an alloy-short bay says so (the state is set by hand: the sim tests cover when it happens)
    await T((id) => {
      const W = window.__brinkhold;
      const room = W.M.sides[0].byId.get(id);
      room.mend = 0;
      room.mendWhy = 'alloy';
    }, ids.drone);
    await T(() => window.__brinkhold.setPaused(true));
    await sleep(300);
    st = await state();
    check(/^Short of alloy: the stores cannot pay for repairs$/.test(st), `a bay that cannot pay should say so: ${JSON.stringify(st)}`);
    await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      F.byId.get(F.coreId).hp = 5000;
    });

    // ---- the advice: hurt crew and no sickbay
    const advice = async () => {
      if (await page.locator('.bh-state').count()) {
        await page.keyboard.press('Escape');
        await sleep(250);
      }
      return (await page.locator('.bh-advice').first().innerText()).replace(/\s+/g, ' ');
    };
    let adv = await advice();
    check(!/badly hurt/.test(adv), `with a sickbay and nobody hurt the advice should not mention one: ${JSON.stringify(adv)}`);
    await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      for (const cr of F.crew) cr.hp = 100; // the patient from before is mended again
      F.crew[1].hp = 40;
      F.crew[2].hp = 50;
      F.crew[3].hp = 90; // scratched, not hurt: three quarters is the line
      W.fast(0.05);
    });
    await sleep(250);
    adv = await advice();
    check(!/badly hurt/.test(adv), `with a sickbay already built the advice should not tell the player to build one: ${JSON.stringify(adv)}`);
    await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      W.B.demolish(W.M, F, F.byId.get(id));
      delete F.tech.medicine; // not researched yet: nothing to build
      W.fast(0.05);
    }, ids.sickbay);
    await sleep(250);
    adv = await advice();
    check(!/badly hurt/.test(adv), `without the research there is nothing to build, so no advice: ${JSON.stringify(adv)}`);
    await T(() => {
      const W = window.__brinkhold;
      W.M.sides[0].tech.medicine = true;
      W.fast(0.3);
    });
    await sleep(250);
    adv = await advice();
    check(/2 crew are badly hurt and mending half a point a second\. A Sickbay \(Life\) mends them 6 times as fast\./.test(adv), `with two hurt and no sickbay the advice should say to build one: ${JSON.stringify(adv)}`);
    await T(() => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      F.crew[2].hp = 100;
      W.fast(0.3);
    });
    await sleep(250);
    adv = await advice();
    check(!/badly hurt/.test(adv), `one hurt hand is not worth a line: ${JSON.stringify(adv)}`);
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the research tree: two new nodes, each saying what it unlocks, none on top of another
await run(
  'brinkhold-care-ui-tree',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    await setup(page, T, false, false);
    await T(() => window.__brinkhold.setPaused(true));
    await page.locator('.bh-top button[aria-label="Research"]').click();
    await page.waitForSelector(`${overlay} .bh-tree`);
    for (const [id, name, unlocks] of [
      ['medicine', 'Field Medicine', 'Sickbay'],
      ['drones', 'Repair Drones', 'Drone Bay'],
    ]) {
      const node = page.locator(`${overlay} .bh-node[data-id="${id}"]`);
      check((await node.count()) === 1, `the tree should have ${name}`);
      check((await node.locator('.bh-node__head b').innerText()) === name, `${id} should be named ${name}`);
      check((await node.locator('.bh-node__unlocks').innerText()) === `Unlocks ${unlocks}`, `${name} should say it unlocks ${unlocks}`);
    }
    await page.locator(`${overlay} .bh-node[data-id="drones"]`).click({ force: true });
    const warn = await page.locator(`${overlay} .bh-tree__now.is-warn`).innerText();
    check(/^Repair Drones needs .+ first\.$/.test(warn), `a locked click on Repair Drones should say why: ${JSON.stringify(warn)}`);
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
    await page.locator(`${overlay} .bh-node[data-id="drones"]`).scrollIntoViewIfNeeded();
    await sleep(400);
    await shot('tree');
  },
  { query: '?debug', viewport: { width: 1280, height: 760 } },
);

// ---- the phone layout: the Life and Defence cards fit and read
await run(
  'brinkhold-care-ui-phone',
  async (page, { shot }) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    await setup(page, T, true, true);
    await T(() => window.__brinkhold.setPaused(true));
    for (const cat of ['Life', 'Defence']) {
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
