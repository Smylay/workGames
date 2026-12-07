// Brinkhold's adaptive sharpness, fed synthetic frame gaps. The game's live feed is switched off, so the
// headless browser's own frames don't mix in; the controller sees only what this test gives it.
//   - a browser capped at 30 fps (battery saver, remote desktop) is slow whatever is drawn: the game must
//     try softer pictures, see that the frames did not speed up, put the picture back and stop; and a cap
//     that arrives later, after the picture was already softened, must still end sharp
//   - a PC whose frame time follows the pixel count steps down, says why, and stays down. On a 60 Hz display
//     frame gaps come in whole multiples of 16.7 ms, so one step can show no gain at all (a 19 ms frame still
//     waits for the next refresh): such a PC must still get the level that reaches 60 fps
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

    // ---- 30 fps whatever we draw: trials find no gain, back to sharp, and stop. On a smooth timer and on a 60 Hz display.
    for (const [label, vsync] of [['smooth', false], ['60 Hz', true]]) {
      if (label === '60 Hz') {
        await T(() => window.__brinkhold.start({ seed: 7 }));
        await T(() => {
          window.__brinkhold.qLive(false);
          window.__brinkhold.setPaused(true);
        });
      }
      const capped = await T((vsync) => {
        const W = window.__brinkhold;
        const w0 = document.querySelector('canvas').width;
        const seen = new Set();
        const gap = () => (vsync ? Math.ceil((1 / 30) / (1 / 60) - 1e-9) / 60 : 1 / 30);
        for (let k = 0; k < 40; k++) {
          W.qFeed(1, gap);
          seen.add(W.qState().level);
        }
        return { ...W.qState(), levels: [...seen], same: document.querySelector('canvas').width === w0 };
      }, vsync);
      check(capped.level === 0 && capped.same, `${label}: a 30 fps cap must end back at full sharpness: ${JSON.stringify(capped)}`);
      check(capped.stopped, `${label}: the failed trials should stop it stepping down again: ${JSON.stringify(capped)}`);
      check(Math.max(...capped.levels) <= 3, `${label}: it should not walk down to the bottom for nothing: ${JSON.stringify(capped)}`);
      check((await softToasts()) === 0, `${label}: it must not claim the picture is drawn softer when the steps were undone`);
    }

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

    // ---- a PC that draws a full frame in 30 ms, on a 60 Hz display: 33 ms gaps, and one step down (19 ms) is still 33.
    // Judging each step alone would call that "no gain" and freeze it at 30 fps; level 2 or lower reaches 60 fps.
    await T(() => window.__brinkhold.start({ seed: 7 }));
    await T(() => {
      window.__brinkhold.qLive(false);
      window.__brinkhold.setPaused(true);
    });
    const vs = await T(() => {
      const W = window.__brinkhold;
      const Q = [1, 0.8, 0.65, 0.5, 0.4];
      const pc = (lvl) => Math.ceil((0.030 * Q[lvl] * Q[lvl]) / (1 / 60) - 1e-9) / 60;
      W.qFeed(90, pc);
      return { ...W.qState(), gap: pc(W.qState().level) };
    });
    check(vs.level >= 2 && !vs.stopped && vs.gap < 0.0175, `a 60 Hz PC needing level 2 should get 60 fps, not be frozen at 30: ${JSON.stringify(vs)}`);

    // ---- a 30 fps cap that arrives after the picture was already softened must not leave it soft for good
    const late = await T(() => {
      const W = window.__brinkhold;
      W.start({ seed: 7 });
      W.qLive(false);
      W.setPaused(true);
      W.setQuality(1);
      W.qFeed(150, () => 1 / 30);
      return W.qState();
    });
    check(late.level === 0 && late.stopped, `a cap that arrives at level 1 should still end sharp: ${JSON.stringify(late)}`);

    // ---- a sharper level that fails is undone, held off for a while, then tried again
    const recover = await T(() => {
      const W = window.__brinkhold;
      W.start({ seed: 7 }); // its own match: a battle has pushed the picture down, then the fight is over
      W.qLive(false);
      W.setPaused(true);
      const Q = [1, 0.8, 0.65, 0.5, 0.4];
      const busy = (lvl) => 0.012 + 0.034 * Q[lvl] * Q[lvl];
      const calm = () => 0.0111;
      W.qFeed(40, busy);
      const out = { from: W.qState().level };
      let k = 0;
      while (W.qState().level >= out.from && k++ < 120) W.qFeed(1, calm); // calm until it tries a sharper level
      out.tried = W.qState().level;
      out.probing = W.qState().probing;
      W.qFeed(10, busy); // the battle starts again at once: the sharper level fails
      out.after = W.qState();
      W.qFeed(500, calm); // and then it is calm for a long time
      out.end = W.qState();
      return out;
    });
    check(recover.tried < recover.from && recover.probing, `calm frames should make it try a sharper level: ${JSON.stringify(recover)}`);
    check(recover.after.level === recover.from && recover.after.fails === 1 && recover.after.hold > 0, `a failed try should be undone and held off: ${JSON.stringify(recover)}`);
    check(recover.end.level === 0, `after a long calm it must sharpen all the way back, not stay capped: ${JSON.stringify(recover)}`);

    // ---- the live loop still drives it: with the synthetic feed off, real frames move the controller's clock
    await T(() => {
      window.__brinkhold.start({ seed: 7 });
      window.__brinkhold.qLive(true);
    });
    const before = await T(() => window.__brinkhold.qState().clock);
    await sleep(1500);
    const live = await T(() => window.__brinkhold.qState());
    check(live.clock > before + 0.3, `real frames should be reaching the controller (clock ${before} -> ${live.clock})`);
    check(live.level >= 0 && live.level <= 4, `the live feed left the controller in a bad state: ${JSON.stringify(live)}`);
  },
  { query: '?debug' },
);
