// Renders concept boards to PNG: node dev/art/brink/render.cjs <outdir> <name> [name...]
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
(async () => {
  const [out, ...names] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const page = await b.newPage(); page.on('pageerror', (e) => console.log('ERR', e.message)); page.on('console', (m) => console.log(m.text()));
  for (const f of ['paint.js', 'world.js', 'cast.js', 'works.js', 'boards.js']) if (fs.existsSync(path.join(__dirname, f))) await page.addScriptTag({ path: path.join(__dirname, f) });
  for (const n of names) { const t = Date.now(); const url = await page.evaluate((n) => { const c = window.BOARDS[n](); return c.toDataURL('image/png'); }, n); fs.writeFileSync(path.join(out, `${n}.png`), Buffer.from(url.split(',')[1], 'base64')); console.log(n, Date.now() - t, 'ms'); }
  await b.close();
})();
