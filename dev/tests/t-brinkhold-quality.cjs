// Brinkhold's adaptive sharpness, fed synthetic frame gaps. The game's live feed is switched off, so the
// headless browser's own frames don't mix in; the controller sees only what this test gives it.
//   - a browser capped at 30 fps (battery saver, remote desktop) is slow whatever is drawn: the game must
//     try a softer picture once, see that the frames did not speed up, put the picture back and stop
//   - a PC whose frame time follows the pixel count steps down, says why, and stays down
//   - a sharper level that fails is undone, then retried after a hold: a busy battle must not cap sharpness
//     for the rest of the session
//   - a new match starts from scratch
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

run(
  'brinkhold-quality',
  async (page) => {
    const T = (fn, arg) => page.evaluate(fn, arg);
    const overlay = '.kit-overlay:not([hidden])';
    const softToasts = () => page.locator('.kit-toast', { hasText: 'drawn softer' }).count();
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForSelector(`${overlay} .bh-newgame`);
    await page.locator(`${overlay} button`, { hasText: /^Start$/ }).click();
    await page.waitForSelector(`${overlay} .bh-help`);
    await page.locator(`${overlay} button`, { hasText: 'Dig in' }).click();
    await T(() => {
      window.__brinkhold.qLive(false);
      window.__brinkhold.setPaused(true);
    });
    const start = await T(() => window.__brinkhold.qState());
    check(start.level === 0 && !start.stopped && start.hold === 0, `a new siege should start sharp and free: ${JSON.stringify(start)}`);

    // ---- 30 fps whatever we draw: one trial, no gain, back to sharp, and stop
    const capped = await T(() => {
      const W = window.__brinkhold;
      const w0 = document.querySelector('canvas').width;
      const seen = new Set();
      for (let k = 0; k < 40; k++) {
        W.qFeed(1, () => 1 / 30);
        seen.add(W.qState().level);
      }
      return { ...W.qState(), levels: [...seen], same: document.querySelector('canvas').width === w0 };
    });
    check(capped.level === 0 && capped.same, `a 30 fps cap must end back at full sharpness: ${JSON.stringify(capped)}`);
    check(capped.stopped, `the failed trial should stop it stepping down again: ${JSON.stringify(capped)}`);
    check(Math.max(...capped.levels) <= 1, `with no gain it should not walk down the levels: ${JSON.stringify(capped)}`);
    check((await softToasts()) === 0, 'it must not claim the picture is drawn softer when the step was undone');

    // ---- a new siege forgets all of that
    await T(() => window.__brinkhold.start({ seed: 7 }));
    await T(() => {
      window.__brinkhold.qLive(false);
      window.__brinkhold.setPaused(true);
    });
    const fresh = await T(() => window.__brinkhold.qState());
    check(fresh.level === 0 && !fresh.stopped && fresh.hold === 0 && fresh.fails === 0, `a new match should start with a clean controller: ${JSON.stringify(fresh)}`);

    // ---- a PC whose frame time follows the pixel count: steps down, says so once, and holds still
    const slow = await T(() => {
      const W = window.__brinkhold;
      const Q = [1, 0.8, 0.65, 0.5, 0.4];
      const pc = (lvl) => 0.012 + 0.034 * Q[lvl] * Q[lvl]; // 46 ms at full size, 20 ms at the lowest-but-one step
      W.qFeed(40, pc);
      const level = W.qState().level;
      const changes = [];
      let last = level;
      for (let k = 0; k < 60; k++) {
        W.qFeed(1, pc);
        const l = W.qState().level;
        if (l !== last) changes.push([k, l]);
        last = l;
      }
      return { level, gap: pc(level), changes, state: W.qState() };
    });
    check(slow.level >= 2 && slow.gap <= 0.024, `a slow PC should step down until the frames come: ${JSON.stringify(slow)}`);
    check(slow.changes.length === 0, `it should settle, not flicker: ${JSON.stringify(slow)}`);
    check((await softToasts()) === 1, 'once a step down has helped, it should say the picture is drawn softer');

    // ---- a sharper level that fails is undone, held off for a while, then tried again
    const recover = await T(() => {
      const W = window.__brinkhold;
      const Q = [1, 0.8, 0.65, 0.5, 0.4];
      const busy = (lvl) => 0.012 + 0.034 * Q[lvl] * Q[lvl];
      const calm = () => 0.0111;
      const out = { from: W.qState().level };
      let k = 0;
      while (W.qState().level >= out.from && k++ < 120) W.qFeed(1, calm); // calm until it tries a sharper level
      out.tried = W.qState().level;
      out.probing = W.qState().probing;
      W.qFeed(10, busy); // the battle starts again at once: the sharper level fails
      out.after = W.qState();
      W.qFeed(400, calm); // and then it is calm for a long time
      out.end = W.qState();
      return out;
    });
    check(recover.tried < recover.from && recover.probing, `calm frames should make it try a sharper level: ${JSON.stringify(recover)}`);
    check(recover.after.level === recover.from && recover.after.fails === 1 && recover.after.hold > 0, `a failed try should be undone and held off: ${JSON.stringify(recover)}`);
    check(recover.end.level === 0, `after a long calm it must sharpen all the way back, not stay capped: ${JSON.stringify(recover)}`);

    // ---- the live loop still drives it (real frames, no synthetic ones): it runs without errors, and the level is a real one
    await T(() => window.__brinkhold.qLive(true));
    await sleep(1500);
    const live = await T(() => window.__brinkhold.qState());
    check(live.level >= 0 && live.level <= 4, `the live feed left the controller in a bad state: ${JSON.stringify(live)}`);
  },
  { query: '?debug' },
);
