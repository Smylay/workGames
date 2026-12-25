// Contrail: menus, the base screen, mouse-aim flight and the other controls, the flight model
// (lift, gravity, stalls, corner speed), every contract type and boss on the debug autopilot,
// the enemy attack limit, the two-missile rule, the retro look (screen filter and its resolution
// slider, textured models, shock rings, lens flare), the two manufacturers (picker, sign-on, house
// colours and lettering, faction-only jets, specials and part prices, loading screens), the run
// economy (single-level upgrades, seven contracts and a boss per act), the new special weapons,
// the see-through effects (puff clouds, layered trees, mist, cloud whiteout), the single cannon,
// gun and launch smoke, railgun rings, incoming-missile markers, camera shake and its option,
// low-flying spray and shadow, death, and the mid-sortie quit rule. Terrain has its own test
// (t-contrail-terrain).
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const C = (page, fn, arg) => page.evaluate(fn, arg);

run(
  'contrail',
  async (page, { shot }) => {
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(() => (location.hash = '/play/contrail'));
    // Boot: Contrail's brand sheet covers the view while the first theatre is built.
    await page.waitForSelector('.ct-load:not([hidden]) .ct-sheet[data-house="contrail"]', { timeout: 60000 });
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    await sleep(600);
    await shot('title');
    assert((await page.locator('.kit-title').textContent()) === 'Contrail', 'title screen');
    assert(await page.locator('.ct-load').isHidden(), 'the boot screen is gone once the title is up');
    // Headings, buttons and figures are set in Contrail's own lettering: an inline drawing for the
    // eye and the original text, hidden, for screen readers and for text search.
    const lettered = await C(page, () =>
      [...document.querySelectorAll('.kit-title, .kit-overlay .btn, .kit-stat dd, .kit-seg__btn')].map((el) => ({
        drawn: !!el.querySelector('svg.vt path[d]'),
        text: el.textContent.trim(),
        loose: [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()),
      })),
    );
    assert(lettered.length > 8 && lettered.every((l) => l.drawn && l.text && !l.loose), `menu lettering drawn, text kept (${JSON.stringify(lettered.filter((l) => !l.drawn || l.loose))})`);
    assert((await page.locator('.kit-overlay .ct-lockup').evaluateAll((els) => els.map((e) => e.dataset.house))).join() === 'korvan,lyrae', 'the title screen shows both manufacturers');
    assert((await C(page, () => document.querySelector('.ct').dataset.house)) === 'contrail', 'menus in Contrail colours before a manufacturer is chosen');

    // The retro screen filter: on by default, the 3D view drawn at 360 lines and scaled up to the
    // screen; off, at the full resolution of the screen. Title options apply when a button is
    // pressed, so each choice is followed by How to fly and Back.
    const filtered = await C(page, () => window.__contrail.view);
    assert(filtered.filter && filtered.lines === 360 && filtered.lines < filtered.screen, `filter on by default at 360 lines (${filtered.lines} of ${filtered.screen} lines)`);
    // The slider under it sets the resolution straight away, and it is saved.
    const slider = page.locator('.ct-lines__range');
    await slider.fill('200');
    const low = await C(page, () => ({ lines: window.__contrail.view.lines, saved: JSON.parse(localStorage.getItem('workgames:game:contrail:prefs')).lines, label: document.querySelector('.ct-lines__value').textContent }));
    assert(low.lines === 200 && low.saved === 200 && low.label === '200 lines', `resolution slider (${JSON.stringify(low)})`);
    await slider.fill('720');
    assert((await C(page, () => window.__contrail.view.lines)) === 720, 'slider at its top end');
    await slider.fill('360');
    const pickFilter = async (label) => {
      await page.locator('.kit-option', { hasText: 'Retro filter' }).getByRole('radio', { name: label }).click();
      await page.getByRole('button', { name: 'How to fly' }).click();
      await sleep(200);
      const view = await C(page, () => window.__contrail.view);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      return view;
    };
    const unfiltered = await pickFilter('Off');
    assert(!unfiltered.filter && unfiltered.lines === unfiltered.screen, `filter off draws at full resolution (${unfiltered.lines} of ${unfiltered.screen})`);
    assert(await slider.isDisabled(), 'the resolution slider is greyed out with the filter off');
    assert((await C(page, () => JSON.parse(localStorage.getItem('workgames:game:contrail:prefs')).filter)) === 'off', 'filter choice saved');
    assert((await pickFilter('On')).filter, 'filter back on');
    // Camera shake: off, low or full (the default), saved like the other options.
    const shakeOpt = page.locator('.kit-option', { hasText: 'Camera shake' });
    assert((await shakeOpt.getByRole('radio').allTextContents()).join() === 'Off,Low,Full', 'camera shake has three settings');
    assert((await shakeOpt.getByRole('radio', { name: 'Full' }).getAttribute('aria-checked')) === 'true', 'camera shake is full by default');
    await shakeOpt.getByRole('radio', { name: 'Low' }).click();
    await page.getByRole('button', { name: 'How to fly' }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    assert((await C(page, () => JSON.parse(localStorage.getItem('workgames:game:contrail:prefs')).shake)) === 'low', 'camera shake choice saved');
    await page.locator('.kit-option', { hasText: 'Camera shake' }).getByRole('radio', { name: 'Full' }).click();
    await page.getByRole('button', { name: 'How to fly' }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    // The HUD uses the same lettering, scaled: 'msl 60' is 29 units wide, 11 units to 12 px.
    const font = await C(page, () => {
      const A = window.__contrail;
      return { w: A.textWidth('MSL 60', 12), big: A.textWidth('MSL 60', 24), ok: (() => { try { A.hudText('Lantern: ‘hold’ — 3× ↑ ▶ … 100% · ? é', 10, 20, '#fff', 12); return true; } catch { return false; } })() };
    });
    assert(Math.abs(font.w - (29 * 12) / 11) < 0.01 && Math.abs(font.big - 2 * font.w) < 0.01 && font.ok, `HUD lettering widths and fallbacks (${JSON.stringify(font)})`);

    // How to fly, then back.
    await page.getByRole('button', { name: 'How to fly' }).click();
    assert(await page.getByText('Fire missile or special').isVisible() && (await page.getByText('Rudder: yaw left / right').isVisible()), 'controls list');
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    // New run: both manufacturers side by side, each with its whole line of six jets. Only each
    // one's free jet and the one the starting credits buy can be picked; the rest show their price.
    await page.getByRole('button', { name: 'New run' }).click();
    assert((await page.locator('.ct-maker').evaluateAll((els) => els.map((e) => e.dataset.house))).join() === 'korvan,lyrae', 'two manufacturers to choose from');
    const prices = await page.locator('.ct-maker [data-airframe]').evaluateAll((els) => els.map((e) => [e.dataset.airframe, e.disabled, e.querySelector('.ct-price').textContent, e.closest('.ct-maker').dataset.house, !!e.querySelector('img')]));
    const open = prices.filter(([, off]) => !off).map(([id]) => id);
    const data = await C(page, () => {
      const { AIRFRAMES } = window.__contrail.data;
      return Object.fromEntries(Object.entries(AIRFRAMES).map(([id, af]) => [id, { faction: af.faction, price: af.price, tier: af.tier }]));
    });
    assert(prices.length === 12 && open.join() === 'mallet,anvil,wren,shrike', `four jets to start with, the rest on show (${JSON.stringify(prices)})`);
    assert(prices.every(([id, , p, house]) => house === data[id].faction && p === (data[id].price ? `${data[id].price.toLocaleString('en-GB')} cr` : 'Free')), `each jet in its maker's column with its price (${JSON.stringify(prices)})`);
    assert(prices.every((p) => p[4]), 'each jet has a hangar picture');
    assert(open.every((id) => data[id].price <= 6500) && prices.filter(([, off]) => off).every(([id]) => data[id].price > 6500), 'the starting credits buy exactly the open jets');
    await shot('airframes');
    // Each airframe has its own model, all about a real fighter's size (the hit radius assumes it).
    const models = await C(page, () => {
      const A = window.__contrail;
      return Object.keys(A.data.AIRFRAMES).map((id) => {
        const m = A.fighterMesh(0xffffff, 0xff0000, id);
        const b = new THREE.Box3().setFromObject(m);
        const geos = new Set();
        let tris = 0;
        let meshes = 0;
        m.traverse((o) => {
          if (!o.isMesh) return;
          meshes++;
          geos.add(o.geometry.uuid);
          tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        });
        return { id, len: +(b.max.z - b.min.z).toFixed(1), span: +(b.max.x - b.min.x).toFixed(1), geos: [...geos].sort().join(), tris, meshes };
      });
    });
    console.log(`  models ${models.map((m) => `${m.id} ${m.len}×${m.span} m`).join(', ')}`);
    for (const m of models) assert(m.len > 14 && m.len < 25 && m.span > 9 && m.span < 17, `${m.id}: a fighter-sized model (${m.len} × ${m.span} m)`);
    assert(models.length === 12 && new Set(models.map((m) => m.geos)).size === 12, 'each airframe has its own model');
    // Late-90s polygon budget with mecha-style detail: hundreds of triangles, not thousands, and
    // the whole jet baked into a few meshes (one per material), so the detail costs no draw calls.
    for (const m of models) assert(m.tris > 300 && m.tris < 2000 && m.meshes <= 16, `${m.id}: a low-poly model (${m.tris} triangles in ${m.meshes} meshes)`);
    // Every model is textured: the jets and the ground units, ships, bomber and bosses.
    const textured = await C(page, () => {
      const A = window.__contrail;
      const built = { wren: A.fighterMesh(0xffffff, 0xff0000, 'wren'), bomber: A.models.bomberMesh(0x59606b, 0xd64545), leviathan: A.models.leviathanMesh(), bastion: A.models.bastionMesh() };
      for (const kind of ['sam', 'aa', 'radar', 'depot']) built[kind] = A.models.groundMesh(kind);
      const out = {};
      for (const [id, g] of Object.entries(built)) {
        let lit = 0;
        let mapped = 0;
        g.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of [].concat(o.material)) {
            if (!m.isMeshLambertMaterial && !m.isMeshPhongMaterial && !m.isMeshStandardMaterial) continue;
            lit++;
            if (m.userData.surface) mapped++;
          }
        });
        out[id] = `${mapped}/${lit}`;
      }
      return out;
    });
    assert(Object.values(textured).every((v) => +v.split('/')[0] > 0), `every model has surface textures (${JSON.stringify(textured)})`);
    // Picking the Wren offers Lyrae's contract, in Lyrae's colours, with the Wren behind it.
    await page.locator('[data-airframe="wren"]').click();
    await page.waitForSelector('.ct-offer[data-airframe="wren"]');
    assert((await C(page, () => document.querySelector('.ct').dataset.house)) === 'lyrae', 'the offer is in Lyrae colours');
    await shot('offer');
    // Back returns to both manufacturers in Contrail's colours.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForSelector('.ct-makers');
    assert((await C(page, () => document.querySelector('.ct').dataset.house)) === 'contrail', 'back to Contrail colours');
    await page.locator('[data-airframe="wren"]').click();
    // Signing shows Lyrae's brand sheet while the base is set up. A loading screen can be gone before a click returns on a
    // busy computer, so start looking for it first.
    const lyraeSheet = () => page.waitForSelector('.ct-load:not([hidden]) .ct-sheet[data-house="lyrae"]');
    await Promise.all([lyraeSheet(), page.getByRole('button', { name: 'Sign with Lyrae' }).click()]);
    await shot('sign-on');
    await page.waitForSelector('.ct-base:not([hidden])');
    const signed = await C(page, () => ({ faction: window.__contrail.run.faction, house: document.querySelector('.ct').dataset.house, head: document.querySelector('.ct-head .ct-lockup').dataset.house }));
    assert(signed.faction === 'lyrae' && signed.house === 'lyrae' && signed.head === 'lyrae', `signed with Lyrae, and the base wears its brand (${JSON.stringify(signed)})`);
    // A fixed run seed, so the board, shop and contract flown below are the same every time: its
    // first card is an air-superiority sortie over flatlands. (A random board sometimes put an
    // escort or intercept first, which the long hands-off control checks below lose.)
    await C(page, () => {
      const A = window.__contrail;
      A.run.seed = 10000;
      A.run.board = null;
      A.run.shop = null; // stocked from the old seed when the base opened
      A.enterBase();
    });
    await sleep(400);
    await shot('base');
    assert((await page.locator('.ct-card').count()) === 3, 'three contracts on the board');
    assert(/Turns best at 750 km\/h; stalls below \d+ km\/h/.test(await page.locator('.ct-base').innerText()), 'the base screen gives the best-turn and stall speeds');
    assert((await page.locator('.ct-card__terrain').count()) === 3, 'each contract says what terrain it is over');
    // Seven contracts and a boss to an act.
    assert((await page.locator('.ct-step').allTextContents()).join() === '1,2,3,4,5,6,7,Boss', 'seven contracts, then the boss');

    // The Wren is free, so the run starts with all 6,500 cr. Parts are bought once; Lyrae sells
    // them at 80% of the going rate (2,560 cr, rare ones 3,360, in Act I), so two empty the wallet.
    const before = await C(page, () => window.__contrail.run.credits);
    assert(before === 6500, `the Wren leaves every starting credit (${before})`);
    const partPrices = await page.locator('.ct-hangar .ct-row button', { hasText: 'cr' }).allTextContents();
    assert(partPrices.length === 3 && partPrices.every((t) => t === '2,560 cr' || t === '3,360 cr'), `Lyrae part prices (${partPrices})`);
    const buy = page.locator('.ct-hangar .ct-row button:not([disabled])', { hasText: 'cr' }).first();
    await buy.click();
    const after = await C(page, () => ({ credits: window.__contrail.run.credits, mods: Object.entries(window.__contrail.run.mods) }));
    assert(after.credits <= before - 2560 && after.mods.length === 1 && after.mods[0][1] === 1, `bought a part (${before} → ${after.credits}, ${JSON.stringify(after.mods)})`);
    const owned = after.mods[0][0];
    assert(!(await page.locator('.ct-hangar .ct-row button', { hasText: 'cr' }).allTextContents()).some((t) => t === owned), 'an owned part is not for sale again');
    for (let i = 0; i < 2 && (await page.locator('.ct-hangar .ct-row button:not([disabled])', { hasText: 'cr' }).count()); i++) {
      await page.locator('.ct-hangar .ct-row button:not([disabled])', { hasText: 'cr' }).first().click();
    }
    const broke = await C(page, () => ({ credits: window.__contrail.run.credits, mods: Object.keys(window.__contrail.run.mods).length }));
    assert(broke.mods === 2 && broke.credits < 2560 && (await page.locator('.ct-hangar .ct-row button:not([disabled])', { hasText: 'cr' }).count()) === 0, `two parts and the wallet is empty (${JSON.stringify(broke)})`);
    // The hangar keeps the flagship in view: the Vega, and how much is still to save.
    const goal = await page.locator('.ct-goal').innerText();
    assert(/vega/i.test(goal) && /to go/i.test(goal), `flagship savings shown (${goal})`);

    // Signed with Lyrae: only Lyrae jets to change to, at their full price (no trade-in), and only
    // Lyrae special weapons.
    await C(page, () => {
      window.__contrail.run.credits = 50000;
      window.__contrail.enterBase();
    });
    await page.locator('.ct-hangar .ct-row', { hasText: 'Wren' }).getByRole('button', { name: 'Change' }).click();
    const swaps = await page.locator('.kit-overlay [data-airframe]').evaluateAll((els) => els.map((e) => e.dataset.airframe));
    assert(swaps.join() === 'wren,shrike,squall,gale,nightjar,vega', `only Lyrae jets on offer (${swaps})`);
    const swapPrices = await page.locator('.kit-overlay [data-airframe] .ct-price').allTextContents();
    assert(swapPrices.join('|') === 'Flying it now|6,500 cr|22,000 cr|25,000 cr|28,000 cr|38,500 cr', `full prices, no trade-in (${swapPrices})`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.locator('.ct-hangar .ct-row', { hasText: 'Special' }).getByRole('button', { name: 'Change' }).click();
    const specials = await page.locator('.kit-overlay .ct-pickcard strong').allTextContents();
    const lyraeSpecials = await C(page, () => Object.values(window.__contrail.data.SPECIALS).filter((s) => s.faction === 'lyrae').map((s) => s.name));
    assert(specials.join() === lyraeSpecials.join() && specials.length === 7, `only Lyrae special weapons (${specials})`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await C(page, () => {
      window.__contrail.run.credits = 0;
      window.__contrail.enterBase();
    });

    // Brief and launch a contract.
    const card0 = await C(page, () => {
      const c = window.__contrail.run.board[0];
      return { type: c.type, threat: c.threat, mod: c.mod, seed: c.seed, terrain: `${c.terrain.biome ? c.terrain.biome + ':' : ''}${c.terrain.type}${c.terrain.mix ? '>' + c.terrain.mix : ''}` };
    });
    assert(card0.type === 'sweep', `the seeded board starts with an air-superiority contract (${JSON.stringify(card0)})`);
    await page.locator('.ct-card').first().click();
    const briefTerrain = await page.locator('.ct-brief dt', { hasText: 'Terrain' }).locator('xpath=following-sibling::dd').innerText();
    const cardTerrain = await page.locator('.ct-card__terrain').first().innerText();
    assert(briefTerrain.toLowerCase() === cardTerrain.toLowerCase(), `the brief names the card's terrain (${briefTerrain} / ${cardTerrain})`);
    // A loading screen in the manufacturer's colours, naming the contract, while the theatre is built.
    await Promise.all([lyraeSheet(), page.getByRole('button', { name: 'Launch' }).click()]);
    assert((await page.locator('.ct-load .ct-sheet__rows').innerText()).toLowerCase().includes('air superiority'), 'the loading screen names the contract');
    await page.waitForFunction(() => window.__contrail.state === 'flying');
    assert(await page.locator('.ct-load').isHidden(), 'the loading screen is gone in flight');
    await sleep(1200);
    await shot('flight');
    const saved = await C(page, () => JSON.parse(localStorage.getItem('workgames:game:contrail:run')).inSortie);
    assert(saved === true, 'the run is marked as mid-sortie while flying');

    // Controls. The mouse aims and the flight assist flies the jet there; W/S move a throttle
    // that holds; A/D are the rudder; arrows and Q/E fly by hand (↓ pulls up by default).
    const level = () =>
      C(page, () => {
        const A = window.__contrail;
        const P = A.player;
        P.quat.set(0, 0, 0, 1);
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0);
        P.path.copy(P.fwd); // the flight path too, or the jet starts out mid-turn
        P.stalled = false;
        P.pitchRate = P.rollRate = P.yawRate = 0;
        P.pos.y = Math.max(P.pos.y, 1500);
        A.aimOff(0, 0);
      });
    const rightWingY = () => C(page, () => { const P = window.__contrail.player; return P.fwd.clone().cross(P.up).y; });
    // Hold the real key but step the simulation a fixed time, so a slow headless frame rate can't matter.
    const hold = async (code, seconds) => {
      await page.keyboard.down(code);
      await C(page, (s) => window.__contrail.simulate(s, { auto: false, god: true }), seconds);
      await page.keyboard.up(code);
    };
    await level();
    const y0 = await C(page, () => window.__contrail.player.pos.y);
    await hold('ArrowDown', 1.2);
    const y1 = await C(page, () => window.__contrail.player.pos.y);
    assert(y1 > y0 + 20, `↓ climbs (${y0.toFixed(0)} → ${y1.toFixed(0)})`);
    await level();
    await hold('KeyE', 0.9);
    const bank1 = await rightWingY();
    assert(bank1 < -0.2, `E rolls right (right wing y ${bank1.toFixed(2)})`);
    // Let go and the assist holds the heading you had, wings level.
    await C(page, () => window.__contrail.simulate(2.5, { auto: false, god: true }));
    const bank2 = await rightWingY();
    assert(Math.abs(bank2) < 0.08, `letting go levels the wings (right wing y ${bank1.toFixed(2)} → ${bank2.toFixed(2)})`);
    await level();
    // D is the rudder: the nose swings right (towards -x) and the wings stay level.
    await hold('KeyD', 0.9);
    const yawed = await C(page, () => { const P = window.__contrail.player; return { x: P.fwd.x, wing: P.fwd.clone().cross(P.up).y }; });
    assert(yawed.x < -0.05 && Math.abs(yawed.wing) < 0.1, `D yaws right with level wings (${JSON.stringify(yawed)})`);
    await level();
    // Mouse: clicking the view captures the pointer; moving it right swings the aim right, and
    // the jet rolls right and turns until its nose is on the aim.
    // (Headless Chromium's own mouse moves arrive as cancelling pairs, so send the movement directly.)
    const view = await page.locator('.ct-canvas').boundingBox();
    await page.mouse.click(view.x + view.width / 2, view.y + view.height / 2);
    await page.waitForFunction(() => document.pointerLockElement === document.querySelector('.ct-canvas'));
    await level();
    const move = (dx, dy, n) =>
      C(
        page,
        async ({ dx, dy, n }) => {
          const c = document.querySelector('.ct-canvas');
          for (let i = 0; i < n; i++) {
            c.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true }));
            await new Promise((r) => setTimeout(r, 16));
          }
        },
        { dx, dy, n },
      );
    await move(12, 0, 30);
    const turn = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const aim = A.aim;
      // The deepest bank over the turn, in game time: headless Chromium runs the game loop only
      // now and then while the mouse moves arrive, so a single read can come before the roll does.
      const out = { aimX: aim.x, wing: P.fwd.clone().cross(P.up).y };
      for (let i = 0; i < 240; i++) {
        A.simulate(1 / 60, { auto: false, god: true });
        out.wing = Math.min(out.wing, P.fwd.clone().cross(P.up).y);
      }
      out.off = (Math.acos(Math.max(-1, Math.min(1, P.fwd.dot(aim)))) * 180) / Math.PI;
      out.x = P.fwd.x;
      out.v = Math.round(P.speed);
      out.stalled = P.stalled;
      return out;
    });
    assert(turn.aimX < -0.3, `moving the mouse right swings the aim right (${JSON.stringify(turn)})`);
    assert(turn.wing < -0.2, `the jet rolls right into the turn (${JSON.stringify(turn)})`);
    assert(turn.off < 4 && turn.x < -0.3, `and its nose comes round onto the aim (${JSON.stringify(turn)})`);
    await shot('mouse-aim');
    await level();
    await move(0, -12, 20);
    const climb = await C(page, () => {
      const A = window.__contrail;
      const y = A.player.pos.y;
      A.simulate(2, { auto: false, god: true });
      return { dy: A.player.pos.y - y, fy: A.player.fwd.y };
    });
    assert(climb.dy > 150 && climb.fy > 0.2, `moving the mouse up climbs (${JSON.stringify(climb)})`);
    // The assist puts the nose on aim points all round, rolling to pull rather than skidding
    // (and the flight path follows: the nose holds just enough angle of attack against gravity).
    const conv = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const deg = Math.PI / 180;
      return [[30, 0], [-90, 0], [0, -20], [0, -50], [150, 0], [-175, 0], [120, -30]].map(([r, u]) => {
        P.pos.set(0, 2500, 0);
        P.quat.set(0, 0, 0, 1);
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0);
        P.path.copy(P.fwd);
        P.stalled = false;
        P.speed = 250;
        P.throttle = 0.7;
        P.pitchRate = P.rollRate = P.yawRate = 0;
        A.aimOff(r * deg, u * deg);
        const aim = A.aim;
        let t = null;
        let worst = 0;
        for (let i = 0; i < 360; i++) {
          A.simulate(1 / 60, { auto: false, god: true });
          const off = Math.acos(Math.max(-1, Math.min(1, P.fwd.dot(aim)))) / deg;
          if (t === null && off < 3) t = (i + 1) / 60;
          else if (t !== null && i / 60 > t + 0.5) worst = Math.max(worst, off);
        }
        return { aim: [r, u], t, worst: +worst.toFixed(1) };
      });
    });
    for (const c of conv) assert(c.t !== null && c.t < 3.5 && c.worst < 3, `the assist settles on an aim point ${c.aim} (${JSON.stringify(c)})`);
    await level();
    const t0 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed }));
    await hold('KeyW', 1.5);
    await C(page, () => window.__contrail.simulate(0.5, { auto: false, god: true }));
    const t1 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed, boosting: window.__contrail.player.boosting }));
    assert(t1.throttle > t0.throttle + 0.2, `W opens the throttle (${t0.throttle.toFixed(2)} → ${t1.throttle.toFixed(2)})`);
    assert(t1.speed > t0.speed + 20 && t1.boosting, `afterburner holds after letting go (${t0.speed.toFixed(0)} → ${t1.speed.toFixed(0)}, boosting ${t1.boosting})`);
    await shot('afterburner');
    await hold('KeyS', 1.2);
    const t2 = await C(page, () => ({ throttle: window.__contrail.player.throttle, speed: window.__contrail.player.speed }));
    assert(t2.throttle < t1.throttle - 0.4 && t2.speed < t1.speed - 30, `S closes the throttle (${t1.throttle.toFixed(2)} → ${t2.throttle.toFixed(2)}, ${t1.speed.toFixed(0)} → ${t2.speed.toFixed(0)})`);
    await page.keyboard.down('KeyS');
    const t3 = await C(page, () => {
      const A = window.__contrail;
      const v = A.player.speed;
      A.simulate(1, { auto: false, god: true });
      return { braking: A.player.braking, drop: v - A.player.speed };
    });
    await page.keyboard.up('KeyS');
    assert(t3.braking && t3.drop > 60, `S held at idle airbrakes (${JSON.stringify(t3)})`);
    await level();
    await page.keyboard.press('KeyR');
    assert((await C(page, () => window.__contrail.player.weapon)) === 'sp', 'R selects the special');
    await page.keyboard.press('KeyR');
    const flares = await C(page, () => window.__contrail.player.flares);
    await page.keyboard.press('KeyF');
    assert((await C(page, () => window.__contrail.player.flares)) === flares - 1, 'F drops flares');
    const m0 = await C(page, () => window.__contrail.player.missiles);
    await page.keyboard.press('Space');
    await sleep(200);
    assert((await C(page, () => window.__contrail.player.missiles)) === m0 - 1, 'Space fires a missile');
    // (Escort contracts start with an empty sky, so give the first wave time to arrive.)
    await C(page, () => window.__contrail.simulate(12, { auto: false, god: true }));
    await page.keyboard.press('KeyT');
    assert(await C(page, () => !!window.__contrail.player.target), 'T picks a target');
    // Right click changes target and doesn't fire.
    const rc = await C(page, () => {
      const A = window.__contrail;
      A.player.target = null;
      return A.player.missiles;
    });
    const box = await page.locator('.ct-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await sleep(100);
    const rc2 = await C(page, () => ({ target: !!window.__contrail.player.target, missiles: window.__contrail.player.missiles }));
    assert(rc2.target && rc2.missiles === rc, `right click picks a target without firing (${JSON.stringify(rc2)})`);
    await page.keyboard.press('KeyP');
    assert((await C(page, () => window.__contrail.state)) === 'paused', 'P pauses');
    assert(await C(page, () => !document.pointerLockElement), 'pausing released the mouse');
    await shot('paused');
    await page.keyboard.press('Escape');
    assert((await C(page, () => window.__contrail.state)) === 'flying', 'Esc resumes');

    // Hard turns bleed speed; afterburner about holds it. (A 4 s level turn at full pull.)
    const bleed = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const turn = (throttle) => {
        P.quat.setFromAxisAngle(P.fwd.clone().set(0, 0, 1), Math.PI / 2);
        P.pos.y = 2500;
        P.speed = 255;
        P.throttle = throttle;
        P.pitchRate = P.rollRate = P.yawRate = 0;
        A.stick = { pitch: 1 };
        A.simulate(4, { auto: false, god: true });
        A.stick = null;
        return P.speed / 255;
      };
      return { cruise: turn(0.7), burner: turn(1) };
    });
    assert(bleed.cruise < 0.85 && bleed.cruise > 0.6, `a hard turn at cruise bleeds speed (${bleed.cruise.toFixed(2)})`);
    assert(bleed.burner > 0.95, `afterburner holds speed in a hard turn (${bleed.burner.toFixed(2)})`);

    // Lift and inertia: in a hard level turn the nose leads the flight path, and the path
    // catches up once you let go. A faster jet needs less angle of attack for the same pull,
    // a slow one stalls in it, and hands off, a slow jet sinks faster than a fast one.
    const flight = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const deg = 180 / Math.PI;
      const reset = (speed, throttle, bank = 0) => {
        P.pos.set(0, 2500, 0);
        P.quat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), bank);
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0).applyQuaternion(P.quat);
        P.path.copy(P.fwd);
        P.stalled = false;
        P.speed = speed;
        P.throttle = throttle;
        P.pitchRate = P.rollRate = P.yawRate = 0;
      };
      const turn = (speed) => {
        reset(speed, 1, Math.PI / 2);
        A.stick = { pitch: 1 };
        A.simulate(1, { auto: false, god: true });
        const pulled = { aoa: P.aoa * deg, split: Math.acos(Math.min(1, P.fwd.dot(P.path))) * deg };
        A.stick = { pitch: 0, roll: 0, yaw: 0 };
        A.simulate(0.5, { auto: false, god: true });
        A.stick = null;
        return { ...pulled, after: P.aoa * deg };
      };
      const slow = turn(200);
      const fast = turn(330);
      // Slow and at idle, a full pull reaches the stall; letting go, it recovers. (Held, the
      // old low-speed nose drop unloads the wing, so it mushes at the edge of the stall.)
      reset(125, 0);
      A.stick = { pitch: 1 };
      let stalled = false;
      for (let i = 0; i < 180 && !stalled; i++) {
        A.simulate(1 / 60, { auto: false, god: true });
        stalled = P.stalled;
      }
      A.stick = { pitch: 0, roll: 0, yaw: 0 };
      let recovered = null;
      for (let i = 0; i < 300 && recovered === null; i++) {
        A.simulate(1 / 60, { auto: false, god: true });
        if (!P.stalled) recovered = (i + 1) / 60;
      }
      const sink = (speed, throttle) => {
        reset(speed, throttle);
        A.stick = { pitch: 0, roll: 0, yaw: 0 };
        const y0 = P.pos.y;
        A.simulate(5, { auto: false, god: true });
        A.stick = null;
        return y0 - P.pos.y;
      };
      return { slow, fast, stalled, recovered, sinkSlow: sink(140, 0), sinkFast: sink(260, 0.7) };
    });
    const f1 = (x) => (typeof x === 'number' ? +x.toFixed(1) : x);
    console.log(`  flight ${JSON.stringify(flight, (k, v) => f1(v))}`);
    assert(flight.slow.aoa > 6 && flight.slow.split > 5, `in a hard turn the nose leads the flight path (${JSON.stringify(flight.slow)})`);
    assert(flight.slow.after < flight.slow.aoa * 0.4, `the path catches up after letting go (${f1(flight.slow.aoa)}° → ${f1(flight.slow.after)}°)`);
    assert(flight.fast.aoa < flight.slow.aoa * 0.75, `more speed, more lift: less angle of attack for the same pull (${f1(flight.fast.aoa)}° vs ${f1(flight.slow.aoa)}°)`);
    assert(flight.stalled, 'a slow full pull reaches the stall');
    assert(flight.recovered !== null && flight.recovered < 4, `letting go recovers from the stall (${flight.recovered}s)`);
    assert(flight.sinkSlow > flight.sinkFast * 1.3 && flight.sinkFast > 0, `a slow jet sinks faster than a fast one hands off (${f1(flight.sinkSlow)} vs ${f1(flight.sinkFast)} m in 5 s)`);
    await level();

    // Gravity and lift: with the stick let go, a banked jet drops while a level one holds its
    // height. The jet turns fastest at its airframe's corner speed and slower either side.
    // Left at idle it slows into a stall even under the mouse assist (warning first), and full
    // throttle with the nose down recovers it. Climbing costs speed unless the afterburner is lit.
    const g = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const step = (s) => A.simulate(s, { auto: false, god: true });
      const reset = (speed, throttle, bank = 0) => {
        P.pos.set(0, 2500, 0);
        P.quat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), bank);
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0).applyQuaternion(P.quat);
        P.path.copy(P.fwd);
        P.speed = speed;
        P.throttle = throttle;
        P.pitchRate = P.rollRate = P.yawRate = 0;
        P.stalled = false;
        A.aimOff(0, 0);
      };
      const drop = (bank) => {
        reset(255, 0.7, bank);
        A.stick = { pitch: 0, roll: 0, yaw: 0 };
        step(5);
        A.stick = null;
        return 2500 - P.pos.y;
      };
      // Full pull, wings level, speed held: how fast the flight path turns, in degrees a second.
      const rate = (v) => {
        reset(v, 1);
        A.stick = { pitch: 1, roll: 0, yaw: 0 };
        let a0 = null;
        for (let i = 0; i < 54; i++) {
          P.speed = v;
          step(1 / 60);
          if (i === 23) a0 = P.path.clone();
        }
        A.stick = null;
        return (Math.acos(Math.min(1, a0.dot(P.path))) / 0.5) * (180 / Math.PI);
      };
      const c = A.stats.corner;
      const turn = { slow: rate(c * 0.6), corner: rate(c), fast: rate(c * 1.5) };
      reset(200, 0);
      let warned = null;
      let stallAt = null;
      for (let i = 0; i < 1200 && stallAt === null; i++) {
        step(1 / 60);
        if (warned === null && P.speed < A.stats.stallSpeed * 1.35) warned = (i + 1) / 60;
        if (P.stalled) stallAt = (i + 1) / 60;
      }
      P.throttle = 1;
      A.aimOff(0, -0.5);
      let recovered = null;
      for (let i = 0; i < 600 && recovered === null; i++) {
        step(1 / 60);
        if (!P.stalled) recovered = (i + 1) / 60;
      }
      const climb = (throttle) => {
        reset(255, throttle);
        A.aimOff(0, Math.PI / 4);
        step(10);
        return P.speed;
      };
      const out = { level: drop(0), bank: drop(Math.PI / 3), turn, warned, stallAt, recovered, climbMil: climb(0.84), climbBurner: climb(1) };
      reset(255, 0.7);
      return out;
    });
    console.log(`  gravity ${JSON.stringify(g, (k, v) => f1(v))}`);
    assert(g.bank > 50 && g.level < g.bank / 4, `stick released, a banked jet drops and a level one holds (${f1(g.bank)} vs ${f1(g.level)} m in 5 s)`);
    assert(g.turn.corner > g.turn.slow * 1.5 && g.turn.corner > g.turn.fast * 1.15, `the best turn is at the corner speed (${JSON.stringify(g.turn, (k, v) => f1(v))} °/s)`);
    assert(g.stallAt !== null && g.stallAt < 20 && g.warned !== null && g.warned < g.stallAt - 0.5, `left at idle the jet warns, then stalls (${g.warned}s, ${g.stallAt}s)`);
    assert(g.recovered !== null && g.recovered < 4, `full throttle and the nose down recover (${g.recovered}s)`);
    assert(g.climbMil < 255 * 0.9 && g.climbBurner > g.climbMil + 60, `climbing bleeds speed; the afterburner holds more (${f1(g.climbMil)} vs ${f1(g.climbBurner)} m/s)`);
    // The low-speed warning on the HUD.
    await C(page, () => {
      const P = window.__contrail.player;
      P.speed = window.__contrail.stats.stallSpeed * 1.25;
      P.throttle = 0;
    });
    await sleep(150);
    await shot('low-speed');
    await level();
    await C(page, () => {
      const P = window.__contrail.player;
      P.speed = 255;
      P.throttle = 0.7;
      P.stalled = false;
      P.path.copy(P.fwd);
    });

    // The damage outline: a hit lands on the section facing it, and repairs clear the sections
    // in proportion. Then fire a missile so a rail shows refilling.
    await level();
    const zones = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const at = (x, y, z) => P.pos.clone().add(new THREE.Vector3(x, y, z));
      const max = A.stats.maxHp;
      P.hp = max;
      for (const k in P.zones) P.zones[k] = 0;
      A.hurt(12, at(30, 0, 2)); // left (body x is left)
      A.hurt(10, at(-30, 0, -2)); // right
      A.hurt(8, at(0, 1, -30)); // behind
      A.hurt(6, at(0, 0, 40)); // ahead
      const hit = { ...P.zones };
      P.hp = max - 18; // half repaired
      A.simulate(0.05, { auto: false });
      const sum = Object.values(P.zones).reduce((a, b) => a + b, 0);
      return { hit, sum, lost: max - P.hp };
    });
    assert(zones.hit.lwing === 12 && zones.hit.rwing === 10 && zones.hit.tail === 8 && zones.hit.nose === 6, `hits land on the section facing them (${JSON.stringify(zones.hit)})`);
    assert(Math.abs(zones.sum - zones.lost) < 0.5, `repairs clear the sections in proportion (${zones.sum.toFixed(1)} vs ${zones.lost})`);
    const rails = await C(page, () => {
      const A = window.__contrail;
      A.player.weapon = 'msl';
      A.press('Space');
      A.simulate(0.3, { auto: false });
      return A.player.rails.slice();
    });
    assert(rails.some((t) => t > 0) && rails.some((t) => t <= 0), `one rail reloads while the other stays ready (${rails})`);
    await sleep(100);
    await shot('damage-outline');

    // The afterburner is just the top speed: no fuel gauge, no time limit. A minute at full
    // throttle (flown in 5 s legs from the middle of the map) and it's still lit at top speed.
    const longBurn = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      P.throttle = 1;
      let lit = true;
      for (let i = 0; i < 12; i++) {
        P.pos.set(0, 2500, 0);
        P.quat.set(0, 0, 0, 1);
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0);
        P.pitchRate = P.rollRate = P.yawRate = 0;
        A.aimOff(0, 0);
        A.simulate(5, { auto: false, god: true });
        lit = lit && P.boosting;
      }
      return { lit, speed: P.speed, top: 390 * A.stats.speed, hasGauge: 'boost' in P };
    });
    assert(longBurn.lit && longBurn.speed > longBurn.top * 0.97 && !longBurn.hasGauge, `the afterburner lasts a minute at top speed (${JSON.stringify(longBurn)})`);

    // A missile from the side: a hard 1.8 s break at 500 m beats it, but only because missiles
    // turn worse against a hard-turning player (the same break with that switched off is hit).
    const breakVs = (evade) =>
      C(
        page,
        (evade) => {
          const A = window.__contrail;
          const P = A.player;
          P.pos.set(0, 2000, 0);
          P.quat.set(0, 0, 0, 1);
          P.fwd.set(0, 0, 1);
          P.up.set(0, 1, 0);
          P.path.copy(P.fwd);
          P.stalled = false;
          P.speed = 255;
          P.throttle = 0.7;
          P.pitchRate = P.rollRate = P.yawRate = 0;
          for (const m of A.missiles) m.life = 0;
          A.simulate(2 / 60, { auto: false, god: true });
          const m = A.missiles[A.shootAtPlayer([1800, 1960, 0], 'enemy', evade === null ? {} : { evade }) - 1];
          let t = null;
          let L = null;
          for (let i = 0; i < 700 && !m.dead && A.state === 'flying'; i++) {
            const rel = m.pos.clone().sub(P.pos);
            if (t === null && rel.length() < 500) {
              t = 0;
              L = rel.addScaledVector(P.fwd, -rel.dot(P.fwd)).negate().normalize(); // away from it
            }
            let stick = {};
            if (t !== null && t < 1.8) {
              const want = L.clone().addScaledVector(P.fwd, -L.dot(P.fwd)).normalize();
              const ang = Math.acos(Math.max(-1, Math.min(1, P.up.dot(want))));
              const sgn = Math.sign(P.fwd.dot(P.up.clone().cross(want))) || 1;
              stick = { roll: Math.max(-1, Math.min(1, sgn * ang * 2.5)), pitch: ang < 0.6 ? 1 : 0 };
            }
            if (t !== null) t += 1 / 60;
            A.stick = stick;
            A.simulate(1 / 60, { auto: false, god: true });
          }
          A.stick = null;
          return m.pos.distanceTo(P.pos) < P.radius + 25;
        },
        evade,
      );
    assert((await breakVs(0)) === true, 'without the hard-turn rule, the break is hit');
    assert((await breakVs(null)) === false, 'with it, the same break makes the missile miss');

    // Fly it out on autopilot, then land back at base: only a boss gives a free upgrade. The contract starts
    // again first: the checks above ran partly in real time, so the world they leave varies.
    const result = await C(
      page,
      (c) => {
        const A = window.__contrail;
        A.seedDice(1); // the fight's dice, seeded: the same fight every time
        try {
          A.fly(c.type, c.threat, c.mod, c.terrain, c.seed);
          return A.simulate(240, { auto: true, god: true });
        } finally {
          A.seedDice(null);
        }
      },
      card0,
    );
    console.log(`  first contract (${card0.terrain}): ${result.status} in ${Math.round(result.time)}s, ${result.kills} kills`);
    assert(result.status === 'won', `contract won on autopilot (${JSON.stringify(result)})`);
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('results');
    await page.getByRole('button', { name: 'Back to base' }).click();
    await page.waitForSelector('.ct-base:not([hidden])');
    const step = await C(page, () => ({ step: window.__contrail.run.step, saved: JSON.parse(localStorage.getItem('workgames:game:contrail:run')).step }));
    assert(step.step === 1 && step.saved === 1, `on to contract 2 (${JSON.stringify(step)})`);

    // Every contract type and boss, on autopilot with god mode.
    const types = [
      ['sweep', 3],
      ['intercept', 3],
      ['strike', 3],
      ['escort', 2],
      ['shipping', 3],
      ['bounty', 3],
      ['leviathan', 3],
      ['bastion', 3],
      ['wraith', 3],
    ];
    for (const [type, threat] of types) {
      const out = await C(
        page,
        ({ type, threat }) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('wren');
          A.run.act = type === 'bastion' ? 1 : type === 'wraith' ? 2 : 0;
          A.run.hp = 100;
          A.seedDice(1);
          try {
            A.fly(type, threat);
            const start = { units: A.units.length, targets: A.units.filter((u) => u.isTarget).length };
            const r = A.simulate(300, { auto: true, god: true });
            return { ...r, ...start, objective: A.sortie.objective().join(' | ') };
          } finally {
            A.seedDice(null);
          }
        },
        { type, threat },
      );
      console.log(`  ${type} ${threat}: ${out.status} in ${Math.round(out.time)}s, ${out.kills} kills · ${out.objective}`);
      assert(out.targets > 0 || type === 'escort', `${type} has objectives`);
      assert(out.status === 'won', `${type} won on autopilot`);
      if (type === 'leviathan' || type === 'bastion') {
        // Show the boss mid-fight in a fresh sortie.
        await C(page, (type) => {
          const A = window.__contrail;
          A.fly(type, 3);
          A.simulate(type === 'leviathan' ? 14 : 30, { auto: true, god: true });
        }, type);
        await sleep(600);
        await shot(type);
        await C(page, () => window.__contrail.press('Escape'));
        await page.getByRole('button', { name: 'Abort contract' }).click();
      }
    }

    // The manufacturers' special weapons, each fired at two fighters put in front of the nose:
    // flak hits everything close, the railgun passes through both, the EMP silences both, drones
    // launch in pairs, the stealth field starts, heavy missiles blast both, multi-lock salvos hit.
    const fired = await C(page, () => {
      const A = window.__contrail;
      const res = {};
      const cases = [['mallet', 'flak', 300], ['squall', 'rail', 1200], ['wren', 'emp', 900], ['vega', 'drones', 1500], ['nightjar', 'cloak', 1500], ['ram', 'sledge', 1400], ['colossus', 'barrage', 1400], ['mastiff', 'salvo', 1400]];
      for (const [af, sp, dist] of cases) {
        A.newRun(af);
        A.run.special = sp;
        A.seedDice(5);
        try {
          A.fly('sweep', 1, null, 'flatlands', 777);
          const P = A.player;
          P.pos.y = Math.max(P.pos.y, 2000);
          const foes = A.units.filter((u) => u.team === 'red' && u.alive && u.kind === 'air').slice(0, 2);
          foes.forEach((u, i) => {
            u.pos.copy(P.pos).addScaledVector(P.fwd, dist + i * 60);
            if (u.vel) u.vel.copy(P.fwd).multiplyScalar(P.speed * 0.6);
          });
          const hp0 = foes.map((u) => u.hp);
          const hits = () => foes.map((u, i) => Math.round(hp0[i] - (u.alive ? u.hp : 0)));
          A.press('KeyR');
          A.simulate(1.2, { auto: false, god: true });
          const ammo0 = P.special;
          A.press('Space');
          A.simulate(0.4, { auto: false, god: true });
          const t = { used: ammo0 - P.special, hit: hits(), stunned: A.units.filter((u) => u.stunT > 0).length, drones: A.units.filter((u) => u.type === 'drone' && u.alive).length, cloak: P.cloakT > 0 };
          A.simulate(3, { auto: false, god: true });
          t.later = hits();
          res[sp] = t;
        } finally {
          A.seedDice(null);
        }
      }
      return res;
    });
    console.log(`  specials ${Object.entries(fired).map(([k, v]) => `${k} ${v.later}`).join(', ')}`);
    assert(Object.values(fired).every((v) => v.used >= 1), `every special fires (${JSON.stringify(fired)})`);
    assert(fired.flak.hit.every((d) => d > 0), `flak screen hits both close fighters (${fired.flak.hit})`);
    assert(fired.rail.hit.every((d) => d > 0), `the railgun slug passes through both (${fired.rail.hit})`);
    assert(fired.emp.stunned >= 2, `the EMP silences both (${fired.emp.stunned})`);
    assert(fired.drones.drones === 2, `two drones launch (${fired.drones.drones})`);
    assert(fired.cloak.cloak, 'the stealth field starts');
    assert(fired.sledge.later.every((d) => d > 0), `a heavy missile's blast catches both (${fired.sledge.later})`);
    assert(fired.barrage.later[0] > 0 && fired.salvo.later[0] > 0, 'multi-lock salvos hit');

    // Mist rises off low ground on high graphics, but only in low fog and storms. Wisps come at random (rarely over open
    // sea), so give the first one a few seconds.
    const mist = {};
    for (const weather of ['clear', 'lowfog']) {
      await C(
        page,
        (weather) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('mastiff');
          A.fly('sweep', 1, null, 'coast', 77, weather);
          A.god = true;
          A.stick = { pitch: 0, roll: 0, yaw: 0 };
          A.player.pos.set(0, Math.max(A.ground(0, -5000), 0) + 900, -5000);
          for (const u of A.units) if (u !== A.player && u.kind === 'air') u.pos.y += 4000;
        },
        weather,
      );
      await page.waitForFunction(() => window.__contrail.fx.mist > 0, null, { timeout: weather === 'clear' ? 2500 : 8000 }).catch(() => {});
      mist[weather] = await C(page, () => window.__contrail.fx.mist);
    }
    assert(mist.lowfog > 0 && mist.clear === 0, `mist rises off low ground in fog, and not in clear weather (${JSON.stringify(mist)})`);

    // See-through effects. Clouds are clusters of small stippled puffs, not single sprites; trees
    // and bushes are layered cards, detailed near the camera and simple far off.
    await C(page, () => {
      const A = window.__contrail;
      // The Mastiff, as the specials left it (the act-end check below expects its hull).
      A.newRun('mastiff');
      A.run.special = 'rail';
      A.seedDice(7);
      A.fly('sweep', 1, null, 'coast', 77);
      A.seedDice(null);
      A.god = true;
      A.stick = { pitch: 0, roll: 0, yaw: 0 };
      const P = A.player;
      P.pos.set(0, Math.max(A.ground(0, -5000), 0) + 900, -5000);
      for (const u of A.units) if (u !== P && u.kind === 'air') u.pos.y += 4000;
    });
    await sleep(1200);
    const look = await C(page, () => {
      const A = window.__contrail;
      return { puffs: A.fx.clouds.count, foliage: A.fx.foliage.meshes };
    });
    const kinds = Object.fromEntries(look.foliage.map((f) => [f.kind, f]));
    // (Coast seed 77 has clear weather, a few thin wisps; the cumulus check is with the skies below.)
    assert(look.puffs > 100, `clouds built from small puffs (${look.puffs})`);
    assert(kinds['conifer-far'] && kinds['conifer-near'] && kinds['broadleaf-far'] && kinds['bush-near'], `layered trees and bushes (${JSON.stringify(look.foliage)})`);
    assert(kinds['conifer-near'].tris > kinds['conifer-far'].tris * 4 && kinds['conifer-near'].count < kinds['conifer-far'].count, `detailed trees only near the camera (${JSON.stringify(look.foliage)})`);
    // Flying into a cloud whites the view out.
    const veil = await C(page, () => {
      const A = window.__contrail;
      const c = A.fx.clouds.puffs;
      const t = A.fx.clouds.time.value;
      const w = A.fx.clouds.wind;
      A.player.pos.set(c[0] + w.x * t, c[1], c[2] + w.y * t);
      return A.fx.clouds.depthAt(A.player.pos);
    });
    await sleep(700);
    assert(veil > 0.5 && (await C(page, () => window.__contrail.fx.clouds.veil.value)) > 0.3, `inside a cloud the view whites out (${veil})`);
    await C(page, () => window.__contrail.player.pos.set(0, Math.max(window.__contrail.ground(0, -5000), 0) + 900, -5000));
    await sleep(400);

    // One cannon: every round leaves from the jet's centreline (there were two, either side),
    // with a puff of gun smoke and a steady rumble while it fires.
    const haze0 = await C(page, () => window.__contrail.fx.haze);
    await page.keyboard.down('KeyJ');
    const gun = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const lat = [];
      for (let i = 0; i < 20; i++) {
        A.simulate(1 / 60, { auto: false, god: true });
        const right = P.up.clone().cross(P.fwd).normalize();
        for (const b of A.fx.bullets) if (b.owner === P && b.life > 1.4 - 0.02) lat.push(Math.abs((b.x - P.pos.x) * right.x + (b.y - P.pos.y) * right.y + (b.z - P.pos.z) * right.z));
      }
      return { lat, floor: A.fx.quake.floor, haze: A.fx.haze };
    });
    await page.keyboard.up('KeyJ');
    assert(gun.lat.length >= 5 && Math.max(...gun.lat) < 0.6, `one stream from the centreline (${gun.lat.map((v) => v.toFixed(2))})`);
    assert(gun.haze > haze0 && gun.floor >= 0.2, `gun smoke and rumble (${JSON.stringify({ haze0, haze: gun.haze, floor: gun.floor })})`);

    // The railgun winds rings of sparks down its path and kicks the view.
    const rail = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      A.fx.quake.trauma = 0;
      const fire0 = A.fx.fire;
      P.weapon = 'sp';
      P.special = 5;
      P.spT = 0;
      A.press('Space');
      A.simulate(1 / 60, { auto: false, god: true });
      return { sparks: A.fx.fire - fire0, trauma: A.fx.quake.trauma };
    });
    assert(rail.sparks > 300 && rail.trauma > 0.3, `railgun rings and kick (${JSON.stringify(rail)})`);

    // Missiles launch in a puff of smoke (a billow off the ground). Each one homing on you gets a
    // red marker on a sphere round the jet, on its side; spoofed, it drops off.
    const launch = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const haze0 = A.fx.haze;
      const ahead = P.pos.clone().addScaledVector(P.fwd, 1500);
      A.shootAtPlayer([ahead.x, A.ground(ahead.x, ahead.z) + 5, ahead.z], 'sam');
      const behind = P.pos.clone().addScaledVector(P.fwd, -2500);
      A.shootAtPlayer([behind.x, behind.y + 300, behind.z], 'enemy');
      return { puff: A.fx.haze - haze0 };
    });
    await sleep(300);
    const marks = await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      const homing = A.missiles.filter((m) => !m.dead && m.target === P);
      const near = (t) => Math.hypot(t.x - P.pos.x, t.y - P.pos.y, t.z - P.pos.z);
      return {
        homing: homing.length,
        shown: A.fx.threats.length,
        // Each marker sits on the sphere on the side its missile comes from.
        sides: A.fx.threats.map((t) => {
          const d = near(t);
          return Math.max(...homing.map((m) => ((t.x - P.pos.x) * (m.pos.x - P.pos.x) + (t.y - P.pos.y) * (m.pos.y - P.pos.y) + (t.z - P.pos.z) * (m.pos.z - P.pos.z)) / d / m.pos.distanceTo(P.pos)));
        }),
        radius: A.fx.threats.map(near),
      };
    });
    assert(launch.puff >= 20, `launch smoke (${launch.puff} puffs)`);
    assert(marks.homing === 2 && marks.shown === 2 && marks.sides.every((c) => c > 0.99) && marks.radius.every((r) => Math.abs(r - 14) < 1), `a marker for each missile homing on you, on its side (${JSON.stringify(marks)})`);
    await shot('missile-markers');
    await C(page, () => {
      for (const m of window.__contrail.missiles) m.target = null;
    });
    await sleep(200);
    assert((await C(page, () => window.__contrail.fx.threats.length)) === 0, 'markers drop off once the missiles lose you');

    // Skimming the sea: spray, a stippled shadow below, and a rumble.
    await C(page, () => {
      const A = window.__contrail;
      const P = A.player;
      let z = -6000;
      while (A.heightAt(0, z) > -5 && z < 6000) z += 100;
      P.pos.set(0, 15, z);
      P.speed = 320;
    });
    await sleep(500);
    const skim = await C(page, () => ({ shadow: window.__contrail.fx.shadow, haze: window.__contrail.fx.haze, floor: window.__contrail.fx.quake.floor }));
    assert(skim.shadow > 0.5 && skim.haze > 10 && skim.floor > 0.05, `spray, drop shadow and rumble when skimming the sea (${JSON.stringify(skim)})`);

    // The sonic pop punches the view out by 2.5° on top of the eased field of view, never
    // piling up frame on frame; with Camera shake off it doesn't punch at all.
    const popFov = () =>
      C(page, async () => {
        const A = window.__contrail;
        A.player.speed = 250;
        A.player._coneState = { pulse: 1, wasFast: true };
        let most = 0;
        const t0 = performance.now();
        while (performance.now() - t0 < 900) {
          await new Promise(requestAnimationFrame);
          most = Math.max(most, A.camera.fov);
        }
        return most;
      });
    await sleep(800);
    const pop = await popFov();
    assert(pop > 69 && pop < 68 + 2.5 + 0.2, `the sonic pop widens the view by up to 2.5° (${pop.toFixed(2)})`);
    const shakeTo = async (label) => {
      await C(page, () => window.__contrail.press('Escape'));
      await page.locator('.kit-option', { hasText: 'Camera shake' }).getByRole('radio', { name: label }).click();
      // Options on the pause screen take effect through its buttons.
      await page.getByRole('button', { name: 'Resume' }).click();
      await page.waitForFunction(() => window.__contrail.state === 'flying');
    };
    await shakeTo('Off');
    await sleep(800);
    const still = await popFov();
    assert(still < 68.05, `no sonic-pop punch with Camera shake off (${still.toFixed(2)})`);
    await shakeTo('Full');
    await C(page, () => window.__contrail.press('Escape'));
    await page.getByRole('button', { name: 'Abort contract' }).click();

    // Skies by weather. Clear weather is a scatter of thin high wisps, not a cumulus field; an
    // overcast deck covers the whole theatre (every row of its grid, within the puff cap); and
    // the sky's drift restarts with each sortie, so it never starts blown off the map.
    const skies = await C(page, () => {
      const A = window.__contrail;
      const sky = (terrain, seed, weather) => {
        A.fly('strike', 1, null, terrain, seed, weather);
        const low = A.fx.clouds.shelves.filter((s) => s[1] < 4000);
        return { mode: A.fx.clouds.mode, puffs: A.fx.clouds.count, time: A.fx.clouds.time.value, rows: [...new Set(low.map((s) => Math.round(s[2] / 3400)))].sort((a, b) => a - b).join() };
      };
      return { cumulus: sky('temperate:flatlands', 1, 'cumulus'), clear: sky('temperate:flatlands', 3, 'clear'), overcast: sky('arctic:mountains', 5, 'overcast') };
    });
    assert(skies.cumulus.mode === 'cumulus' && skies.cumulus.puffs > 55 * 15, `cumulus weather is a field of many small puffs (${JSON.stringify(skies.cumulus)})`);
    assert(skies.clear.mode === 'cirrus' && skies.clear.puffs > 100 && skies.clear.puffs < 700, `clear weather is a few thin wisps (${JSON.stringify(skies.clear)})`);
    assert(skies.overcast.mode === 'overcast' && skies.overcast.rows === '-3,-1,1,3' && skies.overcast.puffs <= 3400, `an overcast deck covers every row of the theatre (${JSON.stringify(skies.overcast)})`);
    assert(skies.clear.time < 1 && skies.overcast.time < 1, `the sky's drift restarts with each sortie (${skies.clear.time}, ${skies.overcast.time})`);

    // Woods: thinned evenly to the tree cap (no bare bands across the map), no tree above the
    // tree line, and no grove over a road.
    const woods = await C(page, () => {
      const A = window.__contrail;
      const out = [];
      for (const [terrain, seed] of [['tropical:coast', 9], ['arctic:mountains', 31]]) {
        A.fly('strike', 1, null, terrain, seed);
        const trees = A.fx.trees();
        const rows = new Set(trees.map((t) => Math.round((t[2] + 10400) / 130)));
        const groves = trees.filter((t) => t[3].startsWith('grove'));
        const roads = A.fx.roads;
        const onRoad = groves.filter((g) => roads.some(([x, z]) => Math.hypot(x - g[0], z - g[2]) < 40)).length;
        out.push({ terrain, trees: trees.length, rows: rows.size, above: trees.filter((t) => t[1] > A.fx.treeLine + 2).length, groves: groves.length, roads: roads.length, onRoad });
      }
      return out;
    });
    for (const w of woods) {
      assert(w.trees > 3000 && w.rows >= 150, `${w.terrain}: woods spread over the whole map (${JSON.stringify(w)})`);
      assert(w.above === 0, `${w.terrain}: no tree above the tree line (${JSON.stringify(w)})`);
      assert(w.groves > 100 && w.roads > 0 && w.onRoad === 0, `${w.terrain}: no grove over a road (${JSON.stringify(w)})`);
    }

    // Ground: lowland farmland carries a patchwork of fields, deserts only a few plots and the
    // arctic none; each map lays its fields out differently. The frame is drawn so a broken
    // ground shader shows up as a console error.
    const fields = await C(page, () => {
      const A = window.__contrail;
      const out = {};
      for (const [name, terrain, seed] of [['farmland', 'temperate:flatlands', 5], ['other', 'temperate:flatlands', 6], ['desert', 'desert:flatlands', 4], ['arctic', 'arctic:mountains', 31]]) {
        A.fly('strike', 1, null, terrain, seed);
        const { uniforms, farm } = A.fx.fields;
        const land = A.terrainMesh.geometry.getAttribute('position');
        let n = 0;
        let farmed = 0;
        for (let i = 0; i < farm.length; i++) if (land.getY(i) > 10) (n++, farm[i] > 0.05 && farmed++);
        A.drawFrame();
        out[name] = { share: +(farmed / n).toFixed(3), angle: +uniforms.fieldAngle.value.toFixed(3), seed: uniforms.fieldSeed.value.toArray().map(Math.round).join() };
      }
      return out;
    });
    assert(fields.farmland.share > 0.4, `lowland farmland is mostly fields (${JSON.stringify(fields.farmland)})`);
    assert(fields.desert.share > 0 && fields.desert.share < 0.08, `the desert has only a few irrigated plots (${JSON.stringify(fields.desert)})`);
    assert(fields.arctic.share === 0, `the arctic has no fields (${JSON.stringify(fields.arctic)})`);
    assert(fields.other.seed !== fields.farmland.seed && fields.other.angle !== fields.farmland.angle, `each map lays out its fields differently (${JSON.stringify(fields)})`);
    await C(page, () => window.__contrail.press('Escape'));
    await page.getByRole('button', { name: 'Abort contract' }).click();

    // Enemies take turns: however many are up, only a few attack the player at once (three, or
    // four in Act III); the rest circle out of the way. Aces are exempt, so use a sweep.
    for (const act of [0, 2]) {
      const most = await C(page, (act) => {
        const A = window.__contrail;
        if (!A.run) A.newRun('wren');
        A.run.act = act;
        A.seedDice(1);
        try {
          A.fly('sweep', 3, 'reinforced');
          let most = 0;
          let up = 0;
          for (let i = 0; i < 240 && A.sortie.status === 'active'; i++) {
            A.simulate(0.25, { auto: true, god: true });
            const red = A.units.filter((u) => u.kind === 'air' && u.team === 'red' && u.alive && !u.dying);
            up = Math.max(up, red.length);
            most = Math.max(most, red.filter((u) => u.ai.target === A.player).length);
          }
          return { most, up };
        } finally {
          A.seedDice(null);
        }
      }, act);
      const cap = act >= 2 ? 4 : 3;
      assert(most.up > cap + 1 && most.most <= cap, `act ${act + 1}: at most ${cap} of ${most.up} fighters attack the player at once (${most.most})`);
    }
    // Every enemy aircraft takes at least two missiles, however hard the missile hits.
    const twoHits = await C(page, () => {
      const A = window.__contrail;
      A.run.act = 0;
      A.seedDice(1);
      A.fly('sweep', 1, null, 'flatlands', 77);
      A.seedDice(null);
      return ['kite', 'talon'].map((type) => {
        const u = A.units.find((f) => f.kind === 'air' && f.team === 'red' && f.type === type && f.alive && !f.dying && f.hp === f.maxHp);
        if (!u) return { type, missing: true };
        A.missileHit(u, 400);
        const one = u.alive && !u.dying;
        A.missileHit(u, 400);
        return { type, one, two: u.alive && !u.dying };
      });
    });
    for (const h of twoHits) assert(h.one && !h.two, `a ${h.type} survives one missile and not two (${JSON.stringify(h)})`);
    // Effects: a kill-sized explosion throws a shock ring and a flak burst doesn't; the lens
    // flare shows while facing the sun and fades facing away.
    const rings = await C(page, () => {
      const A = window.__contrail;
      A.fx.shock.clear();
      const p = A.player.pos.clone().addScaledVector(A.player.fwd, 400);
      A.fx.flak(p);
      const flak = A.fx.shock.count;
      A.fx.explosion(p, 1.3);
      return { flak, boom: A.fx.shock.count };
    });
    assert(rings.flak === 0 && rings.boom === 1, `shock rings (${JSON.stringify(rings)})`);
    const flareFacing = async (toSun) => {
      await C(page, (toSun) => {
        const A = window.__contrail;
        const P = A.player;
        const s = A.fx.sunDir;
        P.pos.y = Math.max(P.pos.y, 2000);
        if (toSun) P.fwd.copy(s);
        else P.fwd.set(-s.x, 0.1, -s.z).normalize();
        P.path.copy(P.fwd);
        A.fx.aim.dir.copy(P.fwd);
        A.fx.aim.yaw = Math.atan2(P.fwd.x, P.fwd.z);
        A.fx.aim.pitch = Math.asin(P.fwd.y);
      }, toSun);
      // The flare eases in and out per rendered frame, and software rendering is slow, so wait
      // for it to settle rather than a fixed time.
      await page.waitForFunction((toSun) => (toSun ? window.__contrail.fx.flare.seen > 0.9 : window.__contrail.fx.flare.seen < 0.05), toSun, { timeout: 8000 }).catch(() => {});
      return C(page, () => window.__contrail.fx.flare.seen);
    };
    const sunward = await flareFacing(true);
    const away = await flareFacing(false);
    assert(sunward > 0.5 && away < 0.1, `lens flare facing the sun ${sunward.toFixed(2)}, away ${away.toFixed(2)}`);
    await C(page, () => window.__contrail.press('Escape'));
    await page.getByRole('button', { name: 'Abort contract' }).click();

    // Beating a boss: the hull is repaired and one of three upgrades is free.
    const boss = await C(page, () => {
      const A = window.__contrail;
      if (!A.run) A.newRun('wren');
      Object.assign(A.run, { act: 0, step: 7, hp: 30, board: null, shop: null });
      A.seedDice(1);
      try {
        A.fly('leviathan', 3);
        const r = A.simulate(300, { auto: true, god: true });
        return r;
      } finally {
        A.seedDice(null);
      }
    });
    assert(boss.status === 'won', `act 1 boss won on autopilot (${JSON.stringify(boss)})`);
    await page.waitForSelector('.kit-overlay:not([hidden])');
    const mods0 = await C(page, () => Object.keys(window.__contrail.run.mods).length);
    await page.getByRole('button', { name: 'Choose a reward' }).click();
    await sleep(300);
    await shot('reward');
    assert((await page.locator('[data-mod]').count()) === 3, 'three upgrades to pick from');
    await page.locator('[data-mod]').first().click();
    await page.waitForSelector('.ct-base:not([hidden])');
    const act2 = await C(page, () => {
      const A = window.__contrail;
      return { act: A.run.act, step: A.run.step, hp: A.run.hp, mods: Object.keys(A.run.mods).length };
    });
    // The boss was flown on 30 hull, so a full hull now means the act's end repaired it.
    assert(act2.act === 1 && act2.step === 0 && act2.hp >= 100 && act2.mods === mods0 + 1, `on to act 2, repaired, with a free upgrade (${JSON.stringify(act2)})`);

    // Death ends the run.
    await C(page, () => {
      const A = window.__contrail;
      if (!A.run) A.newRun('wren');
      A.run.earned = 5000;
      A.fly('sweep', 3);
      A.player.hp = 1;
    });
    for (let i = 0; i < 30 && (await C(page, () => window.__contrail.state)) === 'flying'; i++) {
      await C(page, () => window.__contrail.simulate(5, { auto: false }));
    }
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(300);
    await shot('run-over');
    const dead = await C(page, () => ({ run: window.__contrail.run, meta: window.__contrail.meta, stored: localStorage.getItem('workgames:game:contrail:run') }));
    assert(dead.run === null && dead.stored === null, 'the run is gone after being shot down');
    assert(!('rep' in dead.meta) && dead.meta.runs >= 1 && dead.meta.bestEarned >= 5000, `run records kept, no reputation (${JSON.stringify(dead.meta)})`);

    // Quitting mid-sortie counts as a failed contract next time.
    await page.getByRole('button', { name: 'New run' }).click();
    await page.locator('[data-airframe="mallet"]').click();
    await page.getByRole('button', { name: 'Sign with Korvan' }).click();
    await page.waitForSelector('.ct-base:not([hidden])');
    // Korvan: parts at 150% of the going rate, and its own colours.
    const korvan = await C(page, () => ({ house: document.querySelector('.ct').dataset.house, credits: window.__contrail.run.credits, parts: [...document.querySelectorAll('.ct-hangar .ct-row button')].map((b) => b.textContent).filter((t) => t.endsWith(' cr')) }));
    assert(korvan.house === 'korvan' && korvan.credits === 6500 && korvan.parts.every((t) => t === '4,800 cr' || t === '6,300 cr'), `Korvan run, Korvan prices (${JSON.stringify(korvan)})`);
    await page.locator('.ct-card').first().click();
    await page.getByRole('button', { name: 'Launch' }).click();
    await page.waitForFunction(() => window.__contrail.state === 'flying');
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    assert(await C(page, () => !window.__contrail), 'debug hook removed on exit');
    await page.evaluate(() => (location.hash = '/play/contrail'));
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    await page.waitForSelector('.kit-toast');
    const back = await C(page, () => window.__contrail.run);
    assert(back.step === 1 && back.inSortie === false, `abandoned contract counted (${back.step})`);
    await page.getByRole('button', { name: /Continue/ }).click();
    await page.waitForSelector('.ct-base:not([hidden])');

    // Narrow window: the base screen stacks into one column.
    await page.setViewportSize({ width: 760, height: 620 });
    await sleep(400);
    await shot('base-narrow');
    const overflow = await C(page, () => document.querySelector('.ct-base').scrollWidth > document.querySelector('.ct-base').clientWidth + 1);
    assert(!overflow, 'no sideways scrolling on the base screen');
  },
  { query: '?debug', args: GPU_ARGS },
);
