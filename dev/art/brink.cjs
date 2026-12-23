// Paints Brinkhold's and Swarmbreak's pictures ahead of time and packs them into plain scripts:
//   games/_shared/brink-atlas.js   rock, smoke and blasts, used by both games
//   games/brinkhold/atlas.js       rooms, guns, people, rods, bugs, the chasm behind
//   games/swarmbreak/atlas.js      bugs and guns from above, the core, the road
// Stored as WebP data inside a script rather than image files because the app runs from file://, where a canvas that has drawn
// an image file can no longer be read back, and the tests and the cover script read it.
// Development only; needs Playwright and Python with Pillow.
//
//   node dev/art/brink.cjs                    paints everything (about two minutes) and writes the atlases
//   node dev/art/brink.cjs swarmbreak         only that atlas
//   node dev/art/brink.cjs --look <dir> set…  paints some sets into <dir>/<set>.png to look at; writes no atlas
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = ['paint', 'world', 'cast', 'works', 'boards', 'sprites', 'rooms', 'cliff', 'crew', 'chasm', 'canyon', 'above', 'smoke'].map((f) => path.join(__dirname, 'brink', `${f}.js`));
const ATLASES = {
  shared: { file: 'games/_shared/brink-atlas.js', sets: ['rock', 'smoke'] },
  brinkhold: { file: 'games/brinkhold/atlas.js', sets: ['roomsA', 'roomsB', 'roomsC', 'guns', 'face', 'rods', 'crewA', 'crewB', 'climbers', 'veins', 'sky', 'spires', 'spiresCamp', 'spiresTown', 'deep', 'drift'] },
  canyon: { file: 'games/brinkhold/canyon-atlas.js', sets: ['canyonWallA', 'canyonWallB', 'canyonMoon', 'canyonSky'] },
  swarmbreak: { file: 'games/swarmbreak/atlas.js', sets: ['bugsA', 'bugsB', 'gunsTopA', 'gunsTopB', 'yard', 'rim'] },
};
const WORKERS = 4;

(async () => {
  const args = process.argv.slice(2);
  const look = args[0] === '--look' ? args[1] : null;
  const names = look ? [] : (args.length ? args : Object.keys(ATLASES));
  const jobs = look ? args.slice(2).map((s) => ['look', s]) : names.flatMap((n) => ATLASES[n].sets.map((s) => [n, s]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brink-'));
  const meta = {};
  const browser = await chromium.launch();
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, async () => {
    // one browser context per worker: pages of one context share a process, and painting is all processor time
    for (let job; (job = jobs.shift());) {
      const [atlas, set] = job;
      const own = await chromium.launch();
      const page = await own.newPage();
      page.on('pageerror', (e) => { console.error(set, e.stack); process.exitCode = 1; });
      for (const f of SRC) if (fs.existsSync(f)) await page.addScriptTag({ path: f });
      const t = Date.now();
      const list = await page.evaluate((s) => SPRITES.run([s]).map((q) => ({ id: q.id, ax: q.ax, ay: q.ay, s: q.s, q: q.q || 0, pins: q.pins, url: q.cv.toDataURL() })), set);
      list.forEach((q, i) => {
        const file = `${atlas}-${set}-${i}.png`;
        fs.writeFileSync(path.join(dir, file), Buffer.from(q.url.split(',')[1], 'base64'));
        (meta[atlas] = meta[atlas] || []).push({ id: q.id, file, ax: q.ax, ay: q.ay, s: q.s, q: q.q, pins: q.pins, set });
      });
      console.log(`${set.padEnd(11)} ${String(list.length).padStart(4)} pictures  ${((Date.now() - t) / 1000).toFixed(1)} s`);
      await own.close();
    }
  }));
  await browser.close();
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  execFileSync('python3', ['-I', path.join(__dirname, 'brink-pack.py'), dir, ROOT, JSON.stringify(Object.fromEntries(Object.entries(ATLASES).map(([k, v]) => [k, v.file]))), look || ''], { stdio: 'inherit' });
  fs.rmSync(dir, { recursive: true });
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
})();
