const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const { run, sleep, ROOT } = require('./harness.cjs');

// A spread of setting combinations (fixed list so every run checks the same ones).
const CODES = [];
const seeds = ['amber', 'x', 'Ünïcødé-seed', '12345', 'copper-moth', 'zephyr-onyx-7', 'a-b-c'];
for (const seed of seeds)
  for (const atoms of [2, 3, 5, 8, 12, 16])
    for (const cx of [1, 3, 5])
      for (const el of [1, 2, 4])
        for (const inp of ['a', 'f', 'm']) CODES.push(`${seed}~${atoms}~${cx}~${el}~${inp}~${(atoms % 12) + 1}`);
// The wider chemistries: x = every element, r = raw materials.
const WIDE = [];
for (const seed of ['amber', 'copper-moth', 'onyx-9'])
  for (const atoms of [2, 5, 9, 16])
    for (const cx of [1, 5])
      for (const el of [1, 3, 9])
        for (const inp of ['a', 'f', 'm']) for (const chem of ['x', 'r']) WIDE.push(`${seed}~${atoms}~${cx}~${el}~${inp}~4~${chem}`);
CODES.push(...WIDE);

// Generator run outside the browser: lift the Random Lab source out of game.js and evaluate it in Node.
function nodeGenerator() {
  const src = fs.readFileSync(path.join(ROOT, 'games/atom-works/game.js'), 'utf8');
  const start = src.indexOf('    const LAB_COLS = 80;');
  const end = src.indexOf('    const SEED_WORDS');
  const body = src.slice(start, end);
  const D = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  const key = (q, r) => `${q},${r}`;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const rotCW = ([q, r]) => [-r, q + r];
  const rotN = (v, n) => {
    let out = v;
    for (let i = 0; i < ((n % 6) + 6) % 6; i++) out = rotCW(out);
    return out;
  };
  // The real part list, so the generated puzzles compare equal field for field.
  const partsSrc = src.slice(src.indexOf('const PARTS = {'), src.indexOf('\n    };', src.indexOf('const PARTS = {')));
  const PARTS = Object.fromEntries([...partsSrc.matchAll(/^      (\w+): \{/gm)].map((m) => [m[1], 1]));
  const roomsSrc = src.slice(src.indexOf('const ELEMENTS = {'), src.indexOf('\n    };', src.indexOf('const ELEMENTS = {')));
  const ELEMENTS = Object.fromEntries([...roomsSrc.matchAll(/^      (\w+): \{ name: '([^']+)'/gm)].map((m) => [m[1], { name: m[2] }]));
  const ARM_COLORS = new Array(16).fill('#fff');
  const fn = new Function('D', 'key', 'add', 'rotN', 'PARTS', 'ARM_COLORS', 'METALS', 'PLAIN', 'ELEMENTS', `${body}; return { labPuzzle, parseLabCode };`);
  return fn(D, key, add, rotN, PARTS, ARM_COLORS, ['Fe', 'Cu', 'Ag', 'Au'], ['H', 'O', 'C', 'N', 'S'], ELEMENTS);
}

const arm = (type, q, r, dir, len, prog) => ({ type, q, r, dir, len, prog: prog.split('').map((c) => (c === '_' ? '' : c)) });
// demo~2~1~1~a~2: carbon input at (20,31), the C–C target on (24,31) and (25,30).
// Arm 1 builds the pair on a bonder; arm 2 swings it half a turn onto the target.
const DEMO_SOLUTION = {
  tracks: [],
  glyphs: [{ type: 'bonder', q: 21, r: 32, o: 5 }],
  arms: [arm('arm', 21, 31, 3, 1, 'GLLDRRGRRRDLLL'), arm('arm', 23, 31, 3, 1, '___________GRRRDLLL')],
};

// Iron with a blank stuck to it at (20,31), sparks at (20,34), and a single sulfur
// at (24,27). The target is copper bonded to sulfur. Arm 1 carries the piece along a track and stops
// halfway, where the spark turns iron into copper and the sulfur is copied onto the blank.
const RAW_CODE = 'a7~2~1~2~f~2~r';
const RAW_SOLUTION = {
  tracks: [{ cells: [[20, 28], [21, 28], [22, 28], [23, 28], [24, 28]] }],
  glyphs: [{ type: 'charger', q: 22, r: 31, o: 1 }, { type: 'duplicator', q: 24, r: 29, o: 2 }],
  arms: [arm('arm', 20, 28, 1, 3, 'GFF__FFDX'), arm('arm', 21, 33, 2, 1, 'GRRRDLLL'), arm('arm', 26, 27, 3, 2, 'GLDR')],
};

// The Node copy of every puzzle is made on a second thread while the browser works.
if (!isMainThread) {
  const G = nodeGenerator();
  parentPort.postMessage(CODES.map((c) => JSON.stringify(G.labPuzzle(G.parseLabCode(c)))));
} else run('lab2', async (page, { shot }) => {
  const nodeRun = new Promise((resolve, reject) => new Worker(__filename).once('message', resolve).once('error', reject));
  await page.evaluate(() => (location.hash = '/play/atom-works'));
  await page.waitForFunction(() => window.__atomWorks);

  // 1. Validity sweep.
  const report = await page.evaluate((codes) => {
    const A = window.__atomWorks;
    const D = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
    const VAL = { C: 4, N: 3, O: 2, H: 1, Z: 6, S: 4, Fe: 4, Cu: 4, Ag: 4, Au: 4 };
    const METALS = ['Fe', 'Cu', 'Ag', 'Au'];
    const PLAIN = ['H', 'O', 'C', 'N', 'S'];
    const seenEls = {};
    const needs = { charger: 0, fuser: 0, duplicator: 0, neutralizer: 0 };
    const problems = [];
    const sizes = [];
    const made = [];
    const inBoard = (q, r, cols, rows) => r >= 0 && r < rows && q + (r >> 1) >= 0 && q + (r >> 1) < cols;
    for (const code of codes) {
      const st = A.parseLabCode(code);
      if (!st) {
        problems.push(`${code}: did not parse`);
        continue;
      }
      const p = A.labPuzzle(st);
      made.push(JSON.stringify(p));
      const out = p.outputs[0];
      const n = out.atoms.length;
      sizes.push(n);
      if (n < 2 || n > st.atoms) problems.push(`${code}: ${n} atoms`);
      const cells = new Set(out.atoms.map(([q, r]) => `${q},${r}`));
      if (cells.size !== n) problems.push(`${code}: duplicate cells`);
      const deg = out.atoms.map(() => 0);
      const adj = out.atoms.map(() => []);
      for (const [i, j] of out.bonds) {
        const dq = out.atoms[j][0] - out.atoms[i][0];
        const dr = out.atoms[j][1] - out.atoms[i][1];
        if (!D.some(([a, b]) => a === dq && b === dr)) problems.push(`${code}: bond between non-neighbours`);
        deg[i]++;
        deg[j]++;
        adj[i].push(j);
        adj[j].push(i);
      }
      out.atoms.forEach((a, i) => deg[i] > VAL[a[2]] && problems.push(`${code}: valence ${a[2]} ${deg[i]}`));
      const seen = new Set([0]);
      const stack = [0];
      while (stack.length) for (const k of adj[stack.pop()]) if (!seen.has(k)) (seen.add(k), stack.push(k));
      if (seen.size !== n) problems.push(`${code}: not connected`);
      // Placement.
      const all = [];
      for (const piece of [...p.inputs, out]) for (const [dq, dr] of piece.atoms) all.push(`${piece.q + dq},${piece.r + dr}`);
      if (new Set(all).size !== all.length) problems.push(`${code}: pieces overlap`);
      for (const c of all) {
        const [q, r] = c.split(',').map(Number);
        if (!inBoard(q, r, p.cols, p.rows)) problems.push(`${code}: off board ${c}`);
      }
      // Every input sits 4 to 7 hex steps from the nearest target atom: room to work, but close.
      const hd = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[0] - b[0] + a[1] - b[1])) / 2;
      const tCells = out.atoms.map(([dq, dr]) => [out.q + dq, out.r + dr]);
      for (const inp of p.inputs) {
        const d = Math.min(...inp.atoms.flatMap(([dq, dr]) => tCells.map((t) => hd([inp.q + dq, inp.r + dr], t))));
        if (d < 4 || d > 7) problems.push(`${code}: input ${d} steps from the target`);
      }
      const need = new Set(out.atoms.map((a) => a[2]));
      const have = new Set(p.inputs.flatMap((i) => i.atoms.map((a) => a[2])));
      if (st.chem === 'r') {
        // Not everything arrives ready made, but the glyphs must be able to make the rest.
        const stream = new Set(p.inputs.filter((i) => !i.once).flatMap((i) => i.atoms.map((a) => a[2])));
        const low = METALS.findIndex((m) => stream.has(m));
        let work = stream.has('Sp');
        if (work) needs.charger++;
        for (const e of need) {
          if (stream.has(e)) continue;
          work = true;
          if (METALS.includes(e)) {
            if (low < 0 || low > METALS.indexOf(e)) problems.push(`${code}: no way to make ${e}`);
            else if (!stream.has('Sp')) needs.fuser++;
          } else if (!have.has(e)) problems.push(`${code}: no ${e} to copy`);
          else if (stream.has('Z')) needs.duplicator++;
          else if (PLAIN.some((x) => stream.has(x))) needs.neutralizer++;
          else problems.push(`${code}: nothing to copy ${e} onto`);
        }
        if (!work) problems.push(`${code}: raw materials with nothing to refine`);
        for (const e of [...need, ...have]) seenEls[e] = (seenEls[e] || 0) + 1;
      } else for (const e of need) if (!have.has(e)) problems.push(`${code}: no input for ${e}`);
      if (st.chem !== 'b' && ![...need].some((e) => METALS.includes(e))) problems.push(`${code}: no metal in the target`);
      if (st.input === 'a' && p.inputs.some((i) => i.atoms.length !== 1)) problems.push(`${code}: atom inputs not single`);
      if (st.input === 'm' && !p.inputs.filter((i) => st.chem !== 'r' || i.atoms.length > 1).every((i) => i.atoms.some((a) => a[2] === 'Z'))) problems.push(`${code}: messy input without junk`);
    }
    return { problems: problems.slice(0, 20), count: problems.length, sizes, seenEls, needs, made };
  }, CODES);
  const hist = {};
  for (const s of report.sizes) hist[s] = (hist[s] || 0) + 1;
  console.log(`validity: ${CODES.length} puzzles, ${report.count} problems; atom counts:`, JSON.stringify(hist));
  for (const pr of report.problems) console.log('   ', pr);
  console.log('raw materials: elements', JSON.stringify(report.seenEls), '| puzzles that need', JSON.stringify(report.needs));
  if (Object.keys(report.seenEls).length !== 11) throw new Error('Raw materials should use all 11 kinds of atom');
  if (Object.values(report.needs).some((n) => !n)) throw new Error('Some glyph is never needed');

  // 2. Determinism: browser now, browser after reload, and Node.
  const snap = () => page.evaluate((codes) => codes.map((c) => JSON.stringify(window.__atomWorks.labPuzzle(window.__atomWorks.parseLabCode(c)))), CODES);
  const a1 = report.made;
  await page.reload();
  await page.waitForFunction(() => window.__atomWorks);
  const a2 = await snap();
  const G = nodeGenerator();
  const a3 = await nodeRun;
  const diff12 = a1.filter((x, i) => x !== a2[i]).length;
  const diff13 = a1.filter((x, i) => x !== a3[i]).length;
  console.log(`determinism: reload differs on ${diff12}/${CODES.length}, Node differs on ${diff13}/${CODES.length}`);
  if (diff12 || diff13) throw new Error('Random Lab is not deterministic');
  if (report.count) throw new Error('Random Lab produced invalid puzzles');
  const distinct = new Set(a1.map((x) => JSON.stringify(JSON.parse(x).outputs))).size;
  console.log(`distinct target molecules: ${distinct}/${CODES.length}`);
  // Codes from before the chemistry setting must keep their puzzles: saved designs are filed under them.
  const pinned = JSON.stringify(['copper-moth~10~4~3~f~4', 's220~16~1~4~m~4', 'amber~8~5~4~a~3'].map((c) => G.labPuzzle(G.parseLabCode(c))).map((p) => [p.id, p.inputs, p.outputs]));
  const print = require('crypto').createHash('sha1').update(pinned).digest('hex').slice(0, 12);
  console.log('basic fingerprint:', print);
  if (print !== '90bc7a2c19b7') throw new Error('Basic Random Lab codes no longer give the same puzzles');

  // 3. Solve a generated puzzle end to end on the big board.
  const solved = await page.evaluate((sol) => {
    const A = window.__atomWorks;
    A.loadLab({ seed: 'demo', atoms: 2, complexity: 1, elements: 1, input: 'a', count: 2 }, sol);
    return A.run(400);
  }, DEMO_SOLUTION);
  console.log('demo solved:', JSON.stringify(solved));
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Puzzle solved');
  console.log('solved overlay buttons:', (await page.locator('.kit-overlay:not([hidden]) .kit-buttons').innerText()).replace(/\s+/g, ' | '));
  await page.getByRole('button', { name: 'Keep improving' }).click();
  await sleep(200);
  await shot('demo-design');

  // A raw-materials puzzle, solved: charging and copying onto a piece while an arm holds it.
  const raw = await page.evaluate(([code, sol]) => {
    const A = window.__atomWorks;
    A.loadLab(A.parseLabCode(code), sol);
    return A.run(400);
  }, [RAW_CODE, RAW_SOLUTION]);
  console.log('raw materials solved:', JSON.stringify(raw));
  if (!raw.done) throw new Error('The raw materials puzzle was not solved');
  await page.evaluate((sol) => window.__atomWorks.loadLab({ seed: 'demo', atoms: 2, complexity: 1, elements: 1, input: 'a', count: 2 }, sol), DEMO_SOLUTION);

  // 4. Pan, zoom, place a part far away, persistence.
  const box = await page.locator('canvas.aw-board').boundingBox();
  const cam0 = await page.evaluate(() => ({ ...window.__atomWorks.cam }));
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.85);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  const cam1 = await page.evaluate(() => ({ ...window.__atomWorks.cam }));
  console.log('pan moved camera by', Math.round(cam1.x - cam0.x), Math.round(cam1.y - cam0.y), '| selection after pan:', await page.locator('.aw-sel').innerText());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -600);
  await sleep(100);
  const cam2 = await page.evaluate(() => ({ ...window.__atomWorks.cam }));
  console.log('zoom', cam1.zoom.toFixed(2), '->', cam2.zoom.toFixed(2));
  // Zoom right out and place an arm near the far corner of the table.
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 800);
  await page.evaluate(() => {
    const A = window.__atomWorks;
    A.cam.x = 0;
    A.cam.y = 0;
  });
  await page.locator('.aw-zoom button', { hasText: '+' }).click();
  await page.locator('.aw-zoom button', { hasText: '−' }).click();
  await page.locator('.aw-part', { hasText: 'Hex Arm' }).click();
  await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 + 40);
  const far = await page.evaluate(() => window.__atomWorks.design.arms.slice(-1)[0]);
  console.log('far arm placed at', far.q, far.r, 'type', far.type, '| arms:', await page.evaluate(() => window.__atomWorks.design.arms.length));
  await shot('zoomed-out');
  await page.locator('.aw-zoom button', { hasText: 'Fit' }).click();
  await sleep(100);
  await shot('fit');
  // Reload: the lab puzzle and its design come back.
  await page.reload();
  await page.waitForSelector('.kit-overlay:not([hidden]) .aw-list');
  console.log('after reload:', await page.locator('.aw-title').innerText(), '| arms', await page.evaluate(() => window.__atomWorks.design.arms.length), '| zoom bar shown', await page.locator('.aw-zoom:not([hidden])').count());
  // Campaign puzzles open with the whole deck in view.
  await page.locator('.aw-list__item', { hasText: 'First Delivery' }).click();
  await sleep(150);
  const fitted = await page.evaluate(() => window.__atomWorks.cam.fit);
  console.log('campaign deck fitted:', fitted, '| title', await page.locator('.aw-title').innerText());
  if (!fitted) throw new Error('A puzzle should open with its whole deck in view');
}, { query: '?debug' });
