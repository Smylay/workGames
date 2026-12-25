// Run the tests in this folder one after another and print a pass/fail table.
//   node dev/tests/run-all.cjs             all tests (about 20 minutes)
//   node dev/tests/run-all.cjs atom lab    only files whose name contains "atom" or "lab"
//   node dev/tests/run-all.cjs --changed   only what this branch can affect (see pick() below)
//   node dev/tests/run-all.cjs --changed --list   say which tests --changed would run, and why
//   node dev/tests/run-all.cjs --changed --list --files=a.js,b.js   the same, for a made-up change set
const { spawnSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const changedMode = args.includes('--changed');
const listOnly = args.includes('--list');
const filters = args.filter((a) => !a.startsWith('--'));
const given = (args.find((a) => a.startsWith('--files=')) || '').slice(8);
const all = fs
  .readdirSync(__dirname)
  .filter((f) => /^t-.*\.cjs$/.test(f))
  .sort();

// The menu (in every style) and every game mounting cleanly: cheap, and worth running for any game change.
const SMOKE = ['t-all-games.cjs', 't-home.cjs', 't-skins.cjs', 't-template.cjs'];
// Test files named after something other than the game folder.
const ALIASES = { 'atom-works': ['atom-works', 'random-lab'] };

/** Files changed on this branch since it left origin/main, plus uncommitted and new files. */
function changedFiles() {
  if (given) return given.split(',').filter(Boolean);
  const git = (cmd) => execSync(`git ${cmd}`, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  let base;
  try {
    base = git('merge-base HEAD origin/main')[0];
  } catch {
    base = git('rev-parse HEAD')[0];
  }
  return [...new Set([...git(`diff --name-only ${base}`), ...git('ls-files --others --exclude-standard')])];
}

/** Which tests a changed file needs. null means anything could break: run everything. */
function pick(file) {
  if (/\.md$|LICENSE|^dev\/tests\/shots\/|^dev\/art\/|^dev\/covers\/|^dev\/models\/|^dev\/mockups\//.test(file) || file === 'dev/tests/run-all.cjs') return [];
  let m = file.match(/^dev\/tests\/(t-.*\.cjs)$/);
  if (m) return all.includes(m[1]) ? [m[1]] : [];
  if (file === 'dev/tests/atom-works-solutions.cjs') return forGame('atom-works');
  if (/^dev\/tests\/blackseam-(bot|map)\.cjs$/.test(file)) return forGame('blackseam');
  if (file === 'dev/tests/boomtown-bot.cjs') return forGame('ace-high');
  if (file === 'dev/tests/last-light-pilot.cjs') return forGame('last-light');
  if (/^dev\/tests\/hock-\w+\.cjs$/.test(file)) return forGame('hock-and-hoof');
  if (/^dev\/tests\/rally-\w+\.cjs$/.test(file)) return forGame('rally');
  if (file === 'games/registry.js' || /^games\/[^/_]+\/cover\./.test(file)) return SMOKE;
  m = file.match(/^games\/([^/_][^/]*)\//);
  if (m) return [...forGame(m[1]), ...SMOKE];
  m = file.match(/^dev\/viewer\/([^/.-]+)/);
  if (m) return all.filter((t) => t.startsWith(`t-${m[1]}`));
  m = file.match(/^games\/_shared\/(?!kit\.js|vendor\/)([^/]+)(\/|$)/);
  if (m) {
    // A shared helper other than the kit, or a folder of them: the games that load it, and tests that name it.
    const users = fs.readdirSync(path.join(ROOT, 'games')).filter((id) => {
      const src = path.join(ROOT, 'games', id, 'game.js');
      return fs.existsSync(src) && fs.readFileSync(src, 'utf8').includes(`_shared/${m[1]}`);
    });
    const naming = all.filter((t) => fs.readFileSync(path.join(__dirname, t), 'utf8').includes(`_shared/${m[1]}`));
    return [...naming, ...users.flatMap(forGame), ...SMOKE];
  }
  return null; // src/, index.html, kit.js, vendor libraries, the harness, assets…
}

function forGame(id) {
  const names = ALIASES[id] || [id];
  const main = path.join(ROOT, 'games', id, 'game.js');
  // A game with two looks is also played in both of them.
  const looks = fs.existsSync(main) && fs.readFileSync(main, 'utf8').includes('kit.looks(') ? ['t-looks.cjs'] : [];
  return [...all.filter((t) => names.some((n) => t.startsWith(`t-${n}`))), ...looks];
}

let files;
if (changedMode) {
  const reasons = new Map();
  let everything = null;
  for (const file of changedFiles()) {
    const tests = pick(file);
    if (tests === null) {
      everything = everything || file;
      continue;
    }
    for (const t of tests) if (!reasons.has(t)) reasons.set(t, file);
  }
  files = everything ? all : [...reasons.keys()].sort();
  console.log(
    everything
      ? `--changed: ${everything} is shared by every game, so running all ${all.length} tests.`
      : `--changed: ${files.length} of ${all.length} tests.${files.length ? '' : ' Nothing this branch changed needs a browser test.'}`,
  );
  if (listOnly) for (const t of files) console.log(`  ${t.padEnd(28)} ${everything || reasons.get(t)}`);
} else {
  files = all.filter((f) => !filters.length || filters.some((w) => f.includes(w)));
}
if (listOnly) process.exit(0);

const results = [];
for (const file of files) {
  const start = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], { encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const secs = ((Date.now() - start) / 1000).toFixed(0);
  const ok = r.status === 0;
  results.push({ file, ok, secs });
  console.log(`${ok ? 'pass' : 'FAIL'}  ${file.padEnd(24)} ${secs}s`);
  if (!ok) console.log((r.stdout + r.stderr).split('\n').slice(-25).map((l) => '      ' + l).join('\n'));
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length ? 1 : 0;
