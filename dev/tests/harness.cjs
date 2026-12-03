// Shared Playwright harness: opens index.html straight from disk (the way players do),
// fails the test on any console error, page error or network request.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = pathToFileURL(path.join(ROOT, 'index.html')).href;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run one test.
 * fn(page, { shot }) does the work; shot(label) saves shots/<name>-<label>.png.
 * Options: viewport, device (a Playwright device name), substitute ({ file, as }: load a game
 * script under another id), args (Chromium flags), query (e.g. '?debug' to expose test hooks).
 */
async function run(name, fn, { viewport = { width: 1280, height: 800 }, device, substitute, args = [], query = '' } = {}) {
  const browser = await chromium.launch({ args });
  const context = device ? await browser.newContext({ ...devices[device] }) : await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const problems = [];
  const external = [];
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall due to ReadPixels/.test(m.text())) problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) external.push(r.url());
  });
  await page.goto(BASE + query + '#/');
  await page.waitForSelector('.hero');
  if (substitute) {
    await page.evaluate(
      ({ file, as }) =>
        new Promise((resolve) => {
          const original = WorkGames.registerGame;
          WorkGames.registerGame = (_id, def) => original(as, def);
          const s = document.createElement('script');
          s.src = file;
          s.onload = () => {
            WorkGames.registerGame = original;
            resolve();
          };
          document.head.append(s);
        }),
      substitute,
    );
  }
  const shot = (label) => page.screenshot({ path: path.join(SHOTS, `${name}-${label}.png`) });
  let failed = null;
  try {
    await fn(page, { shot });
  } catch (error) {
    failed = error;
  }
  console.log(`[${name}] external requests: ${external.length ? external.join(', ') : 'none'}`);
  console.log(`[${name}] problems: ${problems.length ? '\n  ' + problems.join('\n  ') : 'none'}`);
  if (failed) {
    await shot('FAILED').catch(() => {});
    console.log(`[${name}] FAILED: ${failed.stack}`);
  }
  await browser.close();
  if (failed || problems.length || external.length) process.exitCode = 1;
}

module.exports = { run, sleep, ROOT };
