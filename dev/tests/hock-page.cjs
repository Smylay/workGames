// What the browser tests of Hock and Hoof share: opening the game, riding it with real key events, and looking at it.
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/hock-and-hoof'));
  await page.waitForFunction(() => window.__hockAndHoof, null, { timeout: 60000 });
  await page.evaluate(() => {
    const G = (window.G = window.__hockAndHoof);
    G.loop.stop(); // the software renderer is slow, so the test moves time on and paints only when it looks
    const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    window.tap = (code) => (send('keydown', code), send('keyup', code));
    window.go = (secs) => {
      for (let t = 0; t < secs; t += 1 / 60) G.step(1 / 60, false);
    };
    window.look = () => G.view.frame(1 / 60);
    /** Ride the test with the keys, as well as a careful person would. */
    window.rideOn = (secs) => {
      const { H } = G;
      const held = { steer: '', stride: '' };
      const hold = (what, code) => {
        if (held[what] === code) return;
        if (held[what]) send('keyup', held[what]);
        if (code) send('keydown', code);
        held[what] = code;
      };
      let wait = 0;
      let t = 0;
      for (; t < secs && G.mode === 'ride' && !G.judge.done; t += 1 / 60) {
        const { judge, test, rider } = G;
        const horse = G.view.horse;
        const q = test.path.at(judge.s + 1.8 + horse.speed * 0.7);
        const a = H.near(Math.atan2(-(q.z - horse.at.z), q.x - horse.at.x) - horse.at.heading);
        hold('steer', Math.abs(a) < 0.06 ? '' : a > 0 ? 'ArrowLeft' : 'ArrowRight');
        const next = test.changes.find((c) => c.s > judge.s - 0.5);
        const want = test.paceAt(judge.s);
        const gait = next && next.s - judge.s < (next.to === 'halt' ? horse.speed ** 2 / 5 + 1 : horse.speed * 0.5) ? next.to : want.gait;
        const by = H.GAITS.indexOf(gait) - rider.gait;
        if ((wait -= 1 / 60) <= 0 && by) tap(by > 0 ? 'ArrowUp' : 'ArrowDown'), (wait = 0.12);
        hold('stride', want.stride > 0 ? 'KeyE' : want.stride < 0 ? 'KeyQ' : '');
        G.step(1 / 60, false);
      }
      hold('steer', '');
      hold('stride', '');
      return t;
    };
    /** Jump the course with the keys. until: stop when this is true. bad: ask for the wrong strides on purpose. */
    window.jumpOn = (secs, until, bad = false) => {
      const { H } = G;
      const held = { steer: '', stride: '' };
      const hold = (what, code) => {
        if (held[what] === code) return;
        if (held[what]) send('keyup', held[what]);
        if (code) send('keydown', code);
        held[what] = code;
      };
      let wait = 0;
      let t = 0;
      for (; t < secs && G.mode === 'ride' && !(until && until()); t += 1 / 60) {
        const { round, rider } = G;
        const horse = G.view.horse;
        const { path } = round.way;
        const at = (d) => path.at(Math.min(path.length, round.line.s + d));
        const q = at(1.5 + horse.speed * (Math.abs(at(2).k) > 0.05 ? 0.42 : 0.62));
        const a = H.near(Math.atan2(-(q.z - horse.at.z), q.x - horse.at.x) - horse.at.heading);
        hold('steer', Math.abs(a) < 0.05 ? '' : a > 0 ? 'ArrowLeft' : 'ArrowRight');
        if ((wait -= 1 / 60) <= 0 && rider.gait < 3 && horse.doing !== 'refuse' && !(horse.speed < 0.3 && Math.abs(a) > 0.6) && !round.done) tap('ArrowUp'), (wait = 0.25);
        const s = round.sight;
        hold('stride', !s || Math.abs(s.over) < 0.12 ? '' : (s.over > 0) !== bad ? 'KeyE' : 'KeyQ');
        G.step(1 / 60, false);
      }
      hold('steer', '');
      hold('stride', '');
      return t;
    };
    /** Ride out along the path with the keys, as far as s metres. pace: 1 walk to 4 gallop. */
    window.hackOn = (to, pace = 3) => {
      const { H } = G;
      let held = '';
      let wait = 0;
      let t = 0;
      for (; t < 260 && G.mode === 'ride' && G.play.out.s < to && !G.play.out.done; t += 1 / 60) {
        const { out, trail } = G.play;
        const horse = G.view.horse;
        const p = trail.path.at(out.s + 2.5 + horse.speed * 0.75);
        const a = H.near(Math.atan2(-(p.z - horse.at.z), p.x - horse.at.x) - horse.at.heading);
        const code = Math.abs(a) < 0.05 ? '' : a > 0 ? 'ArrowLeft' : 'ArrowRight';
        if (code !== held) {
          if (held) send('keyup', held);
          if (code) send('keydown', code);
          held = code;
        }
        if ((wait -= 1 / 60) < 0) {
          wait = 0.3;
          if (G.rider.gait < pace) tap('ArrowUp');
          else if (G.rider.gait > pace) tap('ArrowDown');
        }
        G.step(1 / 60, false);
      }
      if (held) send('keyup', held);
      return t;
    };
    /** How many colours the picture has: 1 is an empty canvas. */
    window.colours = () => {
      look();
      const s = document.createElement('canvas');
      [s.width, s.height] = [64, 36];
      const g = s.getContext('2d');
      g.drawImage(document.querySelector('.hh-view'), 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return seen.size;
    };
  });
};
const button = (page, name) => page.click(`.kit-btn:text-is("${name}")`);
const pick = (page, name) => page.click(`.kit-seg__btn:text-is("${name}")`);
const text = (page, css) => page.textContent(css);
const saved = (page, key) => page.evaluate((k) => {
  const raw = Object.entries(localStorage).find(([n]) => n.includes('hock-and-hoof') && n.endsWith(k));
  return raw ? JSON.parse(raw[1]) : null;
}, key);
/** To the practice menu, and onto a horse. */
const practice = async (page, name = 'Pewter') => {
  await button(page, 'Practice');
  await page.selectOption('.hh-pick select[aria-label="Horse"]', { label: name });
};
/** A horse of the yard, as it was saved. */
const horse = async (page, id) => ((await saved(page, 'yard')) || { horses: [] }).horses.find((x) => x.id === id);
/** Put a job on today's list. A day offers four of them, and which ones is luck. */
const offer = (page, id) =>
  page.evaluate((job) => {
    const { yard, open } = G.page;
    if (!yard.offers.includes(job)) yard.offers[0] = job;
    const now = document.querySelector('.hh-stall[aria-pressed="true"]'); // the yard is on screen: show the new list
    if (now) open(yard.horses.find((x) => x.name === now.textContent).id);
  }, id);
module.exports = { args, offer, open, button, pick, text, saved, practice, horse };
