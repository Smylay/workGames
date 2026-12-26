// Packs the fonts of the asset library (games/_shared/library/fonts/), one stylesheet per font with every weight in it,
// cut down to the characters the games use (dev/art/font.py). Development only; needs npm, and Python with fonttools.
//
//   python3 -m venv /tmp/fonts && /tmp/fonts/bin/pip install fonttools brotli
//   PYTHON=/tmp/fonts/bin/python node dev/art/library-fonts.cjs          every font
//   PYTHON=/tmp/fonts/bin/python node dev/art/library-fonts.cjs inter    only that one
//
// To add a font: a line in FONTS in games/_shared/library/core.js (an SIL Open Font License font on Fontsource), run
// this, and add a line to INDEX.md and to the list in the README. Fonts are embedded in the stylesheet because a page opened from disk can't load web fonts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'games', '_shared', 'library', 'fonts');
const PYTHON = process.env.PYTHON || 'python3';

// The list of fonts is FONTS in the library's core.js: the page and the tests read it too. pkg: the Fontsource package,
// when it is not called the same as the id.
const FONTS = require(path.join(ROOT, 'games', '_shared', 'library', 'core.js')).FONTS;

function pack() {
  const only = process.argv.slice(2);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'library-fonts-'));
  fs.mkdirSync(OUT, { recursive: true });

  for (const f of FONTS.filter((x) => !only.length || only.includes(x.id))) {
    const dir = path.join(tmp, f.id);
    fs.mkdirSync(dir);
    const tgz = execFileSync('npm', ['pack', `@fontsource/${f.pkg || f.id}`, '--silent'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').pop();
    execFileSync('tar', ['xzf', tgz], { cwd: dir });
    const pkg = path.join(dir, 'package');
    const faces = f.weights.map((w) => {
      const file = path.join(pkg, 'files', `${f.pkg || f.id}-latin-${w}-normal.woff2`);
      if (!fs.existsSync(file)) throw new Error(`${f.id}: no weight ${w} in the package`);
      return execFileSync(PYTHON, [path.join(__dirname, 'font.py'), file, f.family, String(w)], { encoding: 'utf8' }).trim();
    });
    const head = `/* ${f.family}: ${f.use}. Weights ${f.weights.join(', ')}. From the asset library; made by dev/art/library-fonts.cjs.\n   SIL Open Font License: ${f.id.toUpperCase()}-LICENSE.txt beside this file. */\n`;
    fs.writeFileSync(path.join(OUT, `${f.id}.css`), head + faces.join('\n') + '\n');
    const licence = ['LICENSE', 'LICENSE.md', 'OFL.txt'].map((n) => path.join(pkg, n)).find((p) => fs.existsSync(p));
    if (!licence) throw new Error(`${f.id}: no licence file in the package`);
    fs.copyFileSync(licence, path.join(OUT, `${f.id.toUpperCase()}-LICENSE.txt`));
    console.log(`${f.id}.css: ${f.family} ${f.weights.join(' ')}, ${Math.round(fs.statSync(path.join(OUT, `${f.id}.css`)).size / 1024)} KB`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (require.main === module) pack();
module.exports = { FONTS };
