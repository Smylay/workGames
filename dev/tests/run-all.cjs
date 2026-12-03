// Run every test in this folder one after another and print a pass/fail table.
//   node dev/tests/run-all.cjs            all tests
//   node dev/tests/run-all.cjs atom lab   only files whose name contains "atom" or "lab"
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const filters = process.argv.slice(2);
const files = fs
  .readdirSync(__dirname)
  .filter((f) => /^t-.*\.cjs$/.test(f))
  .filter((f) => !filters.length || filters.some((w) => f.includes(w)))
  .sort();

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
