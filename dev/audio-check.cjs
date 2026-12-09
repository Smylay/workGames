#!/usr/bin/env node
// Progress report for the audio assets: what ASSETS.md lists, what is in assets/audio, and what breaks a rule.
// Read-only. Usage: node dev/audio-check.cjs [--missing] [--dir <audio folder>]
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const onlyMissing = args.includes('--missing');
const di = args.indexOf('--dir');
const ROOT = path.resolve(di >= 0 ? args[di + 1] : path.join(__dirname, '..', 'assets', 'audio'));
const EXTS = ['.ogg', '.mp3', '.wav'];
const KB = 1024;
const budget = (stem, type) => (stem.includes('/music/') ? 3072 * KB : type === 'loop' ? 1536 * KB : 150 * KB);

// The rows of ASSETS.md: | P1 | `pack/folder/name` | 0.3 s | shot | text |
const listPath = path.join(ROOT, 'ASSETS.md');
if (!fs.existsSync(listPath)) {
  console.error(`Cannot find ${listPath}.`);
  process.exit(1);
}
const rows = [];
for (const line of fs.readFileSync(listPath, 'utf8').split('\n')) {
  const m = /^\| (P\d) \| `([a-z0-9/-]+)` \| [^|]+ \| (shot|loop) \|/.exec(line);
  if (m) rows.push({ pri: m[1], stem: m[2], type: m[3], pack: m[2].split('/')[0] });
}
if (!rows.length) {
  console.error(`No rows found in ${path.join(ROOT, 'ASSETS.md')}.`);
  process.exit(1);
}
const listed = new Set(rows.map((r) => r.stem));

// Every file under the folder.
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name !== '.gitkeep' && !/\.md$/i.test(e.name)) files.push(p);
  }
})(ROOT);
const byStem = new Map(); // stem -> [{ ext, size }]
const wrongFormat = [];
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  const ext = path.extname(rel).toLowerCase();
  if (!EXTS.includes(ext)) { wrongFormat.push(rel); continue; }
  const stem = rel.slice(0, -path.extname(rel).length);
  if (!byStem.has(stem)) byStem.set(stem, []);
  byStem.get(stem).push({ ext, size: fs.statSync(f).size, rel });
}

const credits = fs.existsSync(path.join(ROOT, 'CREDITS.md')) ? fs.readFileSync(path.join(ROOT, 'CREDITS.md'), 'utf8').split('\n').filter((l) => l.startsWith('|')) : [];
const problems = [];
const noCredit = [];
for (const r of rows) {
  const got = byStem.get(r.stem);
  if (!got) continue;
  if (got.length > 1) problems.push(`${r.stem}: more than one file (${got.map((g) => g.ext).join(', ')}); keep one`);
  for (const g of got) {
    if (r.type === 'loop' && g.ext === '.mp3') problems.push(`${g.rel}: a loop must be .ogg or .wav (an .mp3 leaves a gap at the join)`);
    if (g.size > budget(r.stem, r.type)) problems.push(`${g.rel}: ${Math.round(g.size / KB)} KB is over its ${Math.round(budget(r.stem, r.type) / KB)} KB budget`);
    if (g.size === 0) problems.push(`${g.rel}: the file is empty`);
  }
  if (!credits.some((l) => l.includes(r.stem))) noCredit.push(r.stem);
}
const unlisted = [...byStem.keys()].filter((s) => !listed.has(s)).sort();
const missing = rows.filter((r) => !byStem.has(r.stem));

const missingText = () => {
  const out = [];
  for (const pack of [...new Set(rows.map((r) => r.pack))]) {
    const m = missing.filter((r) => r.pack === pack);
    out.push(`${pack}: ${m.length} missing`);
    for (const r of m) out.push(`  ${r.pri}  ${r.stem}  (${r.type})`);
  }
  return out.join('\n');
};

if (onlyMissing) {
  console.log(missingText());
  process.exit(0);
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('pack', 12)}${pad('have', 12)}${pad('P1 have', 12)}`);
for (const pack of [...new Set(rows.map((r) => r.pack))]) {
  const all = rows.filter((r) => r.pack === pack);
  const p1 = all.filter((r) => r.pri === 'P1');
  const have = (xs) => xs.filter((r) => byStem.has(r.stem)).length;
  console.log(`${pad(pack, 12)}${pad(`${have(all)} / ${all.length}`, 12)}${pad(`${have(p1)} / ${p1.length}`, 12)}`);
}
const total = rows.filter((r) => byStem.has(r.stem)).length;
console.log(`${pad('total', 12)}${pad(`${total} / ${rows.length}`, 12)}${pad(`${rows.filter((r) => r.pri === 'P1' && byStem.has(r.stem)).length} / ${rows.filter((r) => r.pri === 'P1').length}`, 12)}`);

const section = (title, list) => {
  if (!list.length) return;
  console.log(`\n${title} (${list.length})`);
  for (const x of list) console.log(`  ${x}`);
};
section('Breaks a rule', problems);
section('Not in ASSETS.md (rename it, or add a row)', unlisted);
section('Not .ogg, .mp3 or .wav', wrongFormat.sort());
section('Has no row in CREDITS.md', noCredit);
console.log(`\n${missing.length} still missing. Run with --missing to list them.`);
