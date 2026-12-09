// Brinkhold's AI doctrines in the browser (stages E2a and E2b). The New siege dialog starts a match with a mix of styles (what each seed
// gets is the sim's own hash: seed 6 gives the enemy the Rusher, seed 12 the Turtle), a match started by a test with no name gets the
// standard AI, and the results card says which style the enemy played, on a desktop screen and on a phone. Looks at the card.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Read until `ok` holds (the page redraws on its own clock, which a loaded machine stretches), or fail with what it last saw. */
async function until(read, ok, what, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

const overlay = '.kit-overlay:not([hidden])';

/** Open the game and press Start in the New siege dialog on the given seed. */
async function newSiege(page, T, tap, seed) {
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill(String(seed));
  const btn = page.locator(`${overlay} button`, { hasText: /^Start$/ });
  if (tap) await btn.tap();
  else await btn.click();
  await page.waitForSelector(`${overlay} .bh-help`);
  const dig = page.locator(`${overlay} button`, { hasText: 'Dig in' });
  if (tap) await dig.tap();
  else await dig.click();
}

/** End the running match as a win for us and wait for the results card; return its subtitle. */
async function finish(page, T, winner) {
  await T((w) => {
    const W = window.__brinkhold;
    W.M.over = true;
    W.M.winner = w;
    W.M.events.push({ t: 'over', winner: w });
    W.fast(0); // handleEvents: the card follows 1.8 s later
  }, winner);
  await page.waitForSelector(`${overlay} .bh-results`, { timeout: 8000 });
  return page.locator(`${overlay} .kit-panel`).innerText();
}

(async () => {
  await run(
    'brinkhold-doctrines-ui',
    async (page, { shot }) => {
      const T = (fn, arg) => page.evaluate(fn, arg);
      await newSiege(page, T, false, 6);
      const made = await T(() => {
        const M = window.__brinkhold.M;
        return { doctrine: M.doctrine, name: M.sides[1].ai.doc && M.sides[1].ai.doc.name, mine: !!M.sides[0].ai };
      });
      check(JSON.stringify(made.doctrine) === JSON.stringify([null, 'rusher']) && made.name === 'Rusher' && !made.mine, `the New siege dialog should give the enemy a style from the mix (seed 6: the Rusher): ${JSON.stringify(made)}`);
      const rusher = await finish(page, T, 0);
      check(rusher.includes('Their style: Rusher'), `the results card should name the enemy's style: ${JSON.stringify(rusher)}`);
      check(/victory/i.test(rusher), 'and still be the victory card');
      await shot('results-rusher');

      // a match started through the debug hook, with no name, is the standard AI
      await page.locator(`${overlay} button`, { hasText: 'Look around' }).click();
      const plain = await T(() => {
        window.__brinkhold.start({ seed: 7, diff: 'normal' });
        const M = window.__brinkhold.M;
        return { doctrine: M.doctrine, ai: M.sides[1].ai.doc };
      });
      check(plain.doctrine === null && plain.ai === null, `a test's start with no name should be the standard AI: ${JSON.stringify(plain)}`);
      const std = await finish(page, T, 1);
      check(std.includes('Their style: Standard') && /defeat/i.test(std), `the standard AI should be called Standard, on a defeat card too: ${JSON.stringify(std)}`);

      // and a name given to the hook is played, the Turtle's too
      await page.locator(`${overlay} button`, { hasText: 'Look around' }).click();
      const named = await T(() => {
        window.__brinkhold.start({ seed: 7, diff: 'normal', doctrine: 'raider' });
        return window.__brinkhold.M.doctrine;
      });
      check(JSON.stringify(named) === JSON.stringify([null, 'raider']), `a style named to the hook should be played: ${JSON.stringify(named)}`);
      const raider = await finish(page, T, 0);
      check(raider.includes('Their style: Raider'), `the card should say Raider: ${JSON.stringify(raider)}`);
      await page.locator(`${overlay} button`, { hasText: 'Look around' }).click();
      const turtle = await T(() => {
        window.__brinkhold.start({ seed: 7, diff: 'normal', doctrine: 'turtle' });
        const M = window.__brinkhold.M;
        return { doctrine: M.doctrine, name: M.sides[1].ai.doc && M.sides[1].ai.doc.name };
      });
      check(JSON.stringify(turtle.doctrine) === JSON.stringify([null, 'turtle']) && turtle.name === 'Turtle', `a style named to the hook should be played, the Turtle too: ${JSON.stringify(turtle)}`);
      const turtleCard = await finish(page, T, 0);
      check(turtleCard.includes('Their style: Turtle'), `the card should say Turtle: ${JSON.stringify(turtleCard)}`);

      // a saved siege keeps its style: leave the card, save, reload the page's game and look
      await page.locator(`${overlay} button`, { hasText: 'Look around' }).click();
      await T(() => {
        const W = window.__brinkhold;
        W.start({ seed: 9, diff: 'normal', doctrine: 'rusher' });
      });
      const saved = await until(
        () => T(() => Object.entries(localStorage).filter(([k]) => k.includes('brinkhold') && k.endsWith('save')).map(([, v]) => v)),
        (v) => v.length === 1,
        'the siege should be saved',
      );
      check(JSON.parse(saved[0]).doctrine.join() === ',rusher', `the save should hold the style: ${saved[0].slice(0, 200)}`);
    },
    { query: '?debug', viewport: { width: 1280, height: 760 } },
  );

  await run(
    'brinkhold-doctrines-ui-phone',
    async (page, { shot }) => {
      const T = (fn, arg) => page.evaluate(fn, arg);
      await newSiege(page, T, true, 12);
      const made = await T(() => window.__brinkhold.M.doctrine);
      check(JSON.stringify(made) === JSON.stringify([null, 'turtle']), `the New siege dialog should give the enemy a style from the mix (seed 12: the Turtle): ${JSON.stringify(made)}`);
      const card = await finish(page, T, 0);
      check(card.includes('Their style: Turtle'), `the phone's results card should name the style: ${JSON.stringify(card)}`);
      await sleep(300);
      const fit = await page.locator(`${overlay} .kit-panel`).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, w: r.width, vw: window.innerWidth, over: el.scrollWidth > el.clientWidth + 1 };
      });
      check(fit.x >= 0 && fit.x + fit.w <= fit.vw + 1 && !fit.over, `the results card should fit the phone screen: ${JSON.stringify(fit)}`);
      await shot('results-phone');
    },
    { query: '?debug', device: 'iPhone 13' },
  );
})();
