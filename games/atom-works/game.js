// Atom Works: build a little factory of robot arms and bonding pads, program each arm's
// looping instructions, and assemble the requested molecules from incoming atoms.
WorkGames.registerGame('atom-works', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/atom-works/style.css');

    // ================================================================ rules & content
    const COLS = 12;
    const ROWS = 8;
    const STEPS = 24; // timeline length
    const MAX_LEN = 3;
    const CYCLE_LIMIT = 3000;
    const COST = { arm: 20, bonder: 10 };
    const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // E, S, W, N: clockwise on screen
    const ARM_COLORS = ['#ffd166', '#4cc9f0', '#f72585', '#80ed99', '#b197fc', '#ff9f1c', '#e9ecef', '#ff6b6b'];
    const ELEMENTS = {
      H: { name: 'Hydrogen', fill: '#f1f3f5', text: '#212529' },
      O: { name: 'Oxygen', fill: '#ff6b6b', text: '#2b0000' },
      C: { name: 'Carbon', fill: '#495057', text: '#f8f9fa' },
      N: { name: 'Nitrogen', fill: '#4dabf7', text: '#001b33' },
    };
    const INSTR = {
      R: { label: 'R', name: 'Rotate clockwise', cls: 'rot' },
      L: { label: 'L', name: 'Rotate counter-clockwise', cls: 'rot' },
      E: { label: 'E', name: 'Extend', cls: 'len' },
      C: { label: 'C', name: 'Retract', cls: 'len' },
      G: { label: 'G', name: 'Grab', cls: 'grab' },
      D: { label: 'D', name: 'Drop', cls: 'drop' },
    };
    const PUZZLES = [
      {
        id: 'delivery',
        name: 'First Delivery',
        text: 'Carry each hydrogen atom from the input (green) to the output (gold). One arm is enough.',
        inputs: [{ x: 2, y: 3, el: 'H' }],
        output: { x: 6, y: 3, atoms: [[0, 0, 'H']], bonds: [] },
        required: 4,
        parts: ['arm'],
      },
      {
        id: 'h2',
        name: 'Hydrogen Pair',
        text: 'Bond two hydrogens into H₂. Atoms sitting on both cells of a bonder at the end of a step get bonded.',
        inputs: [{ x: 1, y: 3, el: 'H' }],
        output: { x: 8, y: 3, atoms: [[0, 0, 'H'], [1, 0, 'H']], bonds: [[0, 1]] },
        required: 4,
        parts: ['arm', 'bonder'],
      },
      {
        id: 'water',
        name: 'Water',
        text: 'Build H₂O: an oxygen with a hydrogen on each side. Bonders may share a cell, so one atom can get several bonds at once.',
        inputs: [{ x: 2, y: 4, el: 'H' }, { x: 8, y: 4, el: 'H' }, { x: 5, y: 6, el: 'O' }],
        output: { x: 4, y: 2, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]] },
        required: 4,
        parts: ['arm', 'bonder'],
      },
      {
        id: 'peroxide',
        name: 'Peroxide',
        text: 'H–O–O–H: two oxygens bonded together, each with one hydrogen. Careful: a molecule held by two arms can’t move.',
        inputs: [{ x: 1, y: 2, el: 'H' }, { x: 8, y: 2, el: 'H' }, { x: 4, y: 4, el: 'O' }, { x: 5, y: 4, el: 'O' }],
        output: { x: 3, y: 0, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'O'], [3, 0, 'H']], bonds: [[0, 1], [1, 2], [2, 3]] },
        required: 3,
        parts: ['arm', 'bonder'],
      },
      {
        id: 'ammonia',
        name: 'Ammonia',
        text: 'NH₃: a nitrogen with hydrogens to the left, right and below. Mind which way up it ends.',
        inputs: [{ x: 5, y: 5, el: 'N' }, { x: 1, y: 4, el: 'H' }, { x: 2, y: 1, el: 'H' }, { x: 4, y: 5, el: 'H' }],
        output: { x: 6, y: 3, atoms: [[1, 0, 'N'], [0, 0, 'H'], [2, 0, 'H'], [1, 1, 'H']], bonds: [[0, 1], [0, 2], [0, 3]] },
        required: 3,
        parts: ['arm', 'bonder'],
      },
      {
        id: 'methane',
        name: 'Methane',
        text: 'CH₄: a carbon with a hydrogen on every side. Five inputs, one molecule. The final challenge.',
        inputs: [{ x: 6, y: 5, el: 'C' }, { x: 10, y: 4, el: 'H' }, { x: 9, y: 5, el: 'H' }, { x: 9, y: 1, el: 'H' }, { x: 7, y: 5, el: 'H' }],
        output: { x: 3, y: 2, atoms: [[1, 1, 'C'], [1, 0, 'H'], [0, 1, 'H'], [2, 1, 'H'], [1, 2, 'H']], bonds: [[0, 1], [0, 2], [0, 3], [0, 4]] },
        required: 3,
        parts: ['arm', 'bonder'],
      },
    ];

    // ================================================================ state
    let puzzle = null;
    let design = null; // { arms: [{x,y,dir,len,prog}], bonders: [{x,y,o}] }
    let sim = null; // running simulation, null while editing
    let selected = null; // { kind: 'arm'|'bonder', index }
    let placing = null; // 'arm' | 'bonder' | null
    let cursor = null; // { arm, step } selected timeline cell
    let running = false;
    let speed = 1;
    let anim = 1; // 0..1 progress of the current cycle's animation
    let transition = null;
    let message = '';

    const cellKey = (x, y) => `${x},${y}`;
    const inputCells = () => new Set(puzzle.inputs.map((i) => cellKey(i.x, i.y)));
    const outputCells = () => new Set(puzzle.output.atoms.map(([dx, dy]) => cellKey(puzzle.output.x + dx, puzzle.output.y + dy)));
    const bonderCells = (b) => [[b.x, b.y], b.o ? [b.x, b.y + 1] : [b.x + 1, b.y]];
    const gripperOf = (arm) => ({ x: arm.x + DIRS[arm.dir][0] * arm.len, y: arm.y + DIRS[arm.dir][1] * arm.len });
    const periodOf = (arms) => Math.max(1, ...arms.map((a) => a.prog.reduce((last, ins, i) => (ins ? i + 1 : last), 0)));
    const costOf = (d) => d.arms.length * COST.arm + d.bonders.length * COST.bonder;

    function saveDesign() {
      storage.set(`sol:${puzzle.id}`, design);
    }

    // ================================================================ simulation
    function startSim() {
      sim = {
        arms: design.arms.map((a) => ({ ...a, prog: a.prog.slice(), held: null })),
        bonders: design.bonders.map((b) => ({ ...b })),
        atoms: new Map(),
        bonds: new Set(),
        nextId: 1,
        nextMol: 1,
        cycle: 0,
        period: periodOf(design.arms),
        produced: 0,
        crash: null,
        done: false,
        area: new Set(),
      };
      spawnInputs();
      touchArea();
      transition = null;
      anim = 1;
      message = '';
      msgTimer = 0;
    }

    function spawnInputs() {
      for (const inp of puzzle.inputs) {
        if (atomAt(inp.x, inp.y)) continue;
        const id = sim.nextId++;
        sim.atoms.set(id, { id, el: inp.el, x: inp.x, y: inp.y, mol: sim.nextMol++, born: true });
      }
    }

    function atomAt(x, y) {
      for (const a of sim.atoms.values()) if (a.x === x && a.y === y) return a;
      return null;
    }

    const molAtoms = (mol) => [...sim.atoms.values()].filter((a) => a.mol === mol);
    const bondKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

    function touchArea() {
      for (const a of sim.atoms.values()) sim.area.add(cellKey(a.x, a.y));
      for (const arm of sim.arms) {
        sim.area.add(cellKey(arm.x, arm.y));
        const gp = gripperOf(arm);
        sim.area.add(cellKey(gp.x, gp.y));
      }
    }

    function crash(text, x, y) {
      sim.crash = { text, x, y };
      running = false;
      message = text;
    }

    /** Run one cycle. Returns the movement needed to animate it. */
    function cycle() {
      const step = sim.cycle % sim.period;
      const tr = { arms: [], moves: new Map(), removed: [], step };
      for (const a of sim.atoms.values()) a.born = false;

      // 1. Grabs and drops.
      for (const arm of sim.arms) {
        const ins = arm.prog[step];
        if (ins === 'G' && arm.held == null) {
          const gp = gripperOf(arm);
          const atom = atomAt(gp.x, gp.y);
          if (atom) arm.held = atom.mol;
        } else if (ins === 'D') arm.held = null;
      }

      // 2. Movement (all arms at once).
      const holders = new Map();
      for (const arm of sim.arms) if (arm.held != null) holders.set(arm.held, (holders.get(arm.held) || 0) + 1);
      const pending = new Map();
      for (const arm of sim.arms) {
        const ins = arm.prog[step];
        const from = { dir: arm.dir, len: arm.len };
        let kind = null;
        if (ins === 'R') {
          arm.dir = (arm.dir + 1) % 4;
          kind = 'rot';
        } else if (ins === 'L') {
          arm.dir = (arm.dir + 3) % 4;
          kind = 'rot';
        } else if (ins === 'E' && arm.len < MAX_LEN) {
          arm.len += 1;
          kind = 'lin';
        } else if (ins === 'C' && arm.len > 1) {
          arm.len -= 1;
          kind = 'lin';
        }
        tr.arms.push({ from, to: { dir: arm.dir, len: arm.len }, sign: ins === 'R' ? 1 : ins === 'L' ? -1 : 0 });
        if (!kind || arm.held == null) continue;
        if (holders.get(arm.held) > 1) return crash('A molecule was pulled by two arms at once', arm.x, arm.y), tr;
        for (const atom of molAtoms(arm.held)) {
          let x;
          let y;
          if (kind === 'rot') {
            const dx = atom.x - arm.x;
            const dy = atom.y - arm.y;
            [x, y] = ins === 'R' ? [arm.x - dy, arm.y + dx] : [arm.x + dy, arm.y - dx];
          } else {
            const [ux, uy] = DIRS[arm.dir];
            const s = ins === 'E' ? 1 : -1;
            x = atom.x + ux * s;
            y = atom.y + uy * s;
          }
          pending.set(atom.id, { x, y });
          tr.moves.set(atom.id, { kind, arm: sim.arms.indexOf(arm), sign: ins === 'R' ? 1 : -1, fx: atom.x, fy: atom.y, tx: x, ty: y });
        }
      }
      for (const [id, p] of pending) {
        const atom = sim.atoms.get(id);
        atom.x = p.x;
        atom.y = p.y;
        if (p.x < 0 || p.y < 0 || p.x >= COLS || p.y >= ROWS) return crash('An atom left the table', clamp(p.x, 0, COLS - 1), clamp(p.y, 0, ROWS - 1)), tr;
      }

      // 3. Collisions.
      const seen = new Map();
      for (const a of sim.atoms.values()) {
        const k = cellKey(a.x, a.y);
        if (seen.has(k)) return crash('Two atoms collided', a.x, a.y), tr;
        seen.set(k, a);
      }

      // 4. Bonders.
      for (const b of sim.bonders) {
        const [[x1, y1], [x2, y2]] = bonderCells(b);
        const a1 = seen.get(cellKey(x1, y1));
        const a2 = seen.get(cellKey(x2, y2));
        if (!a1 || !a2) continue;
        const key = bondKey(a1.id, a2.id);
        if (sim.bonds.has(key)) continue;
        sim.bonds.add(key);
        if (a1.mol !== a2.mol) {
          const from = a2.mol;
          for (const a of sim.atoms.values()) if (a.mol === from) a.mol = a1.mol;
          for (const arm of sim.arms) if (arm.held === from) arm.held = a1.mol;
        }
      }

      // 5. Outputs.
      const target = puzzle.output;
      const mols = new Set([...sim.atoms.values()].map((a) => a.mol));
      for (const mol of mols) {
        if (sim.arms.some((arm) => arm.held === mol)) continue;
        const atoms = molAtoms(mol);
        if (atoms.length !== target.atoms.length) continue;
        const byCell = new Map(atoms.map((a) => [cellKey(a.x, a.y), a]));
        const placed = target.atoms.map(([dx, dy, el]) => {
          const a = byCell.get(cellKey(target.x + dx, target.y + dy));
          return a && a.el === el ? a : null;
        });
        if (placed.some((a) => !a)) continue;
        const wanted = new Set(target.bonds.map(([i, j]) => bondKey(placed[i].id, placed[j].id)));
        const ids = new Set(atoms.map((a) => a.id));
        const actual = [...sim.bonds].filter((k) => k.split(':').every((id) => ids.has(Number(id))));
        if (actual.length !== wanted.size || actual.some((k) => !wanted.has(k))) continue;
        for (const a of atoms) {
          tr.removed.push({ ...a });
          sim.atoms.delete(a.id);
        }
        for (const k of actual) sim.bonds.delete(k);
        sim.produced += 1;
      }

      // 6. Inputs refill.
      spawnInputs();
      sim.cycle += 1;
      touchArea();
      if (sim.produced >= puzzle.required) {
        sim.done = true;
        running = false;
      } else if (sim.cycle >= CYCLE_LIMIT) crash(`No result after ${CYCLE_LIMIT} cycles`, 0, 0);
      return tr;
    }

    // ================================================================ DOM
    const canvas = h('canvas', { class: 'aw-board' });
    const g = canvas.getContext('2d');
    const titleEl = h('h2', { class: 'aw-title' });
    const textEl = h('p', { class: 'aw-text' });
    const goalEl = h('p', { class: 'aw-goal' });
    const partButtons = {
      arm: h('button', { class: 'aw-part', type: 'button', onclick: () => setPlacing('arm') }, h('span', { class: 'aw-part__icon aw-part__icon--arm' }), 'Arm', h('small', {}, `${COST.arm}`)),
      bonder: h('button', { class: 'aw-part', type: 'button', onclick: () => setPlacing('bonder') }, h('span', { class: 'aw-part__icon aw-part__icon--bonder' }), 'Bonder', h('small', {}, `${COST.bonder}`)),
    };
    const selPanel = h('div', { class: 'aw-sel' });
    const statusEl = h('div', { class: 'aw-status', 'aria-live': 'polite' });
    const runBtn = h('button', { class: 'btn btn--primary aw-run', type: 'button', onclick: () => toggleRun() });
    const stepBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => stepOnce(), title: 'Step one cycle (S)' }, 'Step');
    const resetBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => stopSim(), title: 'Back to editing (Esc)' }, 'Reset');
    const speedBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => cycleSpeed(), title: 'Speed' });
    const levelsBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showPuzzles() }, 'Puzzles');
    const side = h(
      'aside',
      { class: 'aw-side' },
      titleEl,
      textEl,
      goalEl,
      h('h3', { class: 'aw-sub' }, 'Parts'),
      h('div', { class: 'aw-parts' }, partButtons.arm, partButtons.bonder),
      selPanel,
      h('div', { class: 'aw-runrow' }, runBtn),
      h('div', { class: 'aw-ctrls' }, stepBtn, resetBtn, speedBtn),
      statusEl,
      levelsBtn,
    );
    const palette = h(
      'div',
      { class: 'aw-palette' },
      Object.entries(INSTR).map(([k, ins]) => h('button', { class: `aw-ins aw-ins--${ins.cls}`, type: 'button', title: `${ins.name} (${k})`, onclick: () => setInstr(k) }, ins.label)),
      h('button', { class: 'aw-ins aw-ins--clear', type: 'button', title: 'Clear (Backspace)', onclick: () => setInstr('') }, '⌫'),
      h('span', { class: 'aw-palette__hint' }, 'R/L rotate · E/C extend/retract · G grab · D drop. Click a timeline cell, then type; right-click clears.'),
    );
    const timeline = h('div', { class: 'aw-timeline' });
    const boardWrap = h('div', { class: 'aw-boardwrap' }, canvas);
    const main = h('section', { class: 'aw-main' }, boardWrap, palette, timeline);
    const app = h('div', { class: 'aw' }, side, main);
    root.append(app);
    app.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    const overlay = kit.overlay(root);

    // ================================================================ editing
    function setPlacing(kind) {
      if (sim) stopSim();
      placing = placing === kind ? null : kind;
      selected = null;
      cursor = null;
      render();
    }

    /** Is the cell unavailable? Bonders may overlap each other, so `forBonder` skips them. */
    function blocked(x, y, ignore, forBonder = false) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return true;
      const k = cellKey(x, y);
      if (inputCells().has(k) || outputCells().has(k)) return true;
      if (design.arms.some((a, i) => !(ignore && ignore.kind === 'arm' && ignore.index === i) && a.x === x && a.y === y)) return true;
      if (forBonder) return false;
      return design.bonders.some((b, i) => !(ignore && ignore.kind === 'bonder' && ignore.index === i) && bonderCells(b).some(([bx, by]) => bx === x && by === y));
    }

    function partAt(x, y) {
      const ai = design.arms.findIndex((a) => a.x === x && a.y === y);
      if (ai >= 0) return { kind: 'arm', index: ai };
      const bi = design.bonders.findIndex((b) => bonderCells(b).some(([bx, by]) => bx === x && by === y));
      if (bi >= 0) return { kind: 'bonder', index: bi };
      return null;
    }

    function boardClick(x, y, right) {
      if (sim) return;
      if (right) {
        const hit = partAt(x, y);
        if (hit) removePart(hit);
        return;
      }
      if (placing === 'arm') {
        if (blocked(x, y)) return flashMsg('That cell is taken.');
        if (design.arms.length >= ARM_COLORS.length) return flashMsg('That’s the maximum number of arms.');
        design.arms.push({ x, y, dir: 0, len: 1, prog: Array(STEPS).fill('') });
        selected = { kind: 'arm', index: design.arms.length - 1 };
        placing = null;
      } else if (placing === 'bonder') {
        const b = { x, y, o: 0 };
        const free = (bx, by) => !blocked(bx, by, null, true);
        if (!bonderCells(b).every(([bx, by]) => free(bx, by))) {
          b.o = 1;
          if (!bonderCells(b).every(([bx, by]) => free(bx, by))) return flashMsg('A bonder needs two cells clear of arms, inputs and outputs.');
        }
        design.bonders.push(b);
        selected = { kind: 'bonder', index: design.bonders.length - 1 };
        placing = null;
      } else {
        selected = partAt(x, y);
      }
      saveDesign();
      render();
    }

    function removePart(part) {
      if (part.kind === 'arm') design.arms.splice(part.index, 1);
      else design.bonders.splice(part.index, 1);
      selected = null;
      cursor = null;
      saveDesign();
      render();
    }

    function rotateSelected() {
      if (!selected || sim) return;
      if (selected.kind === 'arm') design.arms[selected.index].dir = (design.arms[selected.index].dir + 1) % 4;
      else {
        const b = design.bonders[selected.index];
        const turned = { ...b, o: 1 - b.o };
        if (bonderCells(turned).some(([bx, by]) => blocked(bx, by, selected, true))) return flashMsg('No room to turn it.');
        b.o = turned.o;
      }
      saveDesign();
      render();
    }

    function setLength(delta) {
      if (!selected || selected.kind !== 'arm' || sim) return;
      const arm = design.arms[selected.index];
      arm.len = clamp(arm.len + delta, 1, MAX_LEN);
      saveDesign();
      render();
    }

    function setInstr(k) {
      if (!cursor || sim) return;
      const arm = design.arms[cursor.arm];
      if (!arm) return;
      arm.prog[cursor.step] = k;
      if (k) cursor = { arm: cursor.arm, step: Math.min(STEPS - 1, cursor.step + 1) };
      saveDesign();
      render();
    }

    let msgTimer = 0;
    function flashMsg(text) {
      message = text;
      msgTimer = 2.5;
      render();
    }

    // ================================================================ running
    function toggleRun() {
      if (sim && (sim.done || sim.crash)) {
        stopSim();
        return;
      }
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        startSim();
      }
      running = !running;
      message = '';
      render();
    }

    function stepOnce() {
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        startSim();
      }
      if (sim.done || sim.crash) return;
      running = false;
      advance();
      render();
    }

    function stopSim() {
      sim = null;
      running = false;
      transition = null;
      message = '';
      render();
    }

    function cycleSpeed() {
      speed = speed === 1 ? 4 : speed === 4 ? 16 : 1;
      render();
    }

    function advance() {
      transition = cycle();
      anim = 0;
      if (sim.done) setTimeout(() => sim && sim.done && solved(), 450);
    }

    function solved() {
      const result = { cycles: sim.cycle, cost: costOf(design), area: sim.area.size };
      const prev = storage.get(`best:${puzzle.id}`, null);
      const best = prev
        ? { cycles: Math.min(prev.cycles, result.cycles), cost: Math.min(prev.cost, result.cost), area: Math.min(prev.area, result.area) }
        : result;
      storage.set(`best:${puzzle.id}`, best);
      const solvedSet = new Set(storage.get('solved', []));
      solvedSet.add(puzzle.id);
      storage.set('solved', [...solvedSet]);
      const index = PUZZLES.indexOf(puzzle);
      const next = PUZZLES[index + 1];
      const mark = (k) => (prev && result[k] < prev[k] ? ' ★' : '');
      overlay.show({
        kicker: 'Puzzle solved',
        title: puzzle.name,
        text: 'Lower is better for all three. Try to beat your own numbers.',
        stats: [
          ['Cycles', `${result.cycles}${mark('cycles')}`],
          ['Cost', `${result.cost}${mark('cost')}`],
          ['Area', `${result.area}${mark('area')}`],
        ],
        content: h('p', { class: 'aw-best' }, `Your bests: ${best.cycles} cycles · ${best.cost} cost · ${best.area} area`),
        buttons: [
          ...(next ? [{ label: `Next: ${next.name}`, primary: true, onClick: () => loadPuzzle(next) }] : []),
          { label: 'Keep improving', primary: !next, onClick: () => { overlay.hide(); stopSim(); } },
          { label: 'All puzzles', onClick: showPuzzles },
        ],
      });
    }

    // ================================================================ puzzles
    function loadPuzzle(p) {
      puzzle = p;
      storage.set('last', p.id);
      const saved = storage.get(`sol:${p.id}`, null);
      design = saved && Array.isArray(saved.arms) && Array.isArray(saved.bonders) ? saved : { arms: [], bonders: [] };
      for (const arm of design.arms) if (!arm.prog || arm.prog.length !== STEPS) arm.prog = Array.from({ length: STEPS }, (_, i) => (arm.prog && arm.prog[i]) || '');
      // Drop anything a changed puzzle layout has made invalid (parts on inputs or outputs).
      const reserved = (x, y) => x < 0 || y < 0 || x >= COLS || y >= ROWS || inputCells().has(cellKey(x, y)) || outputCells().has(cellKey(x, y));
      design.arms = design.arms.filter((a) => !reserved(a.x, a.y));
      design.bonders = design.bonders.filter((b) => bonderCells(b).every(([x, y]) => !reserved(x, y)));
      sim = null;
      running = false;
      selected = null;
      placing = null;
      cursor = null;
      message = '';
      overlay.hide();
      resize();
      render();
    }

    function showPuzzles() {
      running = false;
      const solvedSet = new Set(storage.get('solved', []));
      const list = h(
        'div',
        { class: 'aw-list' },
        PUZZLES.map((p, i) => {
          const open = i === 0 || solvedSet.has(PUZZLES[i - 1].id) || solvedSet.has(p.id);
          const best = storage.get(`best:${p.id}`, null);
          return h(
            'button',
            { class: `aw-list__item${solvedSet.has(p.id) ? ' is-solved' : ''}`, type: 'button', disabled: !open, onclick: () => loadPuzzle(p) },
            h('span', { class: 'aw-list__num' }, i + 1),
            h('span', { class: 'aw-list__name' }, p.name),
            h('span', { class: 'aw-list__best' }, best ? `${best.cycles} cyc · ${best.cost} cost · ${best.area} area` : open ? 'Not solved yet' : 'Locked'),
          );
        }),
      );
      overlay.show({
        title: 'Atom Works',
        text: 'Place arms and bonders, program each arm’s looping timeline, and press Run. Atoms arrive on the green inputs; deliver finished molecules to the gold output.',
        content: list,
        buttons: [
          ...(puzzle ? [{ label: 'Back to puzzle', primary: true, onClick: () => overlay.hide() }] : []),
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ rendering (DOM)
    function render() {
      if (!puzzle) return;
      titleEl.textContent = `${PUZZLES.indexOf(puzzle) + 1}. ${puzzle.name}`;
      textEl.textContent = puzzle.text;
      goalEl.replaceChildren(`Make ${puzzle.required} · cost ${costOf(design)}`);
      for (const [kind, btn] of Object.entries(partButtons)) {
        btn.hidden = !puzzle.parts.includes(kind);
        btn.classList.toggle('is-active', placing === kind);
      }

      // Selected part controls.
      if (selected && !sim) {
        const isArm = selected.kind === 'arm';
        selPanel.replaceChildren(
          h('h3', { class: 'aw-sub' }, isArm ? `Arm ${selected.index + 1}` : 'Bonder'),
          h(
            'div',
            { class: 'aw-selbtns' },
            h('button', { class: 'aw-ctrl', type: 'button', onclick: rotateSelected, title: 'Rotate (Q)' }, 'Turn'),
            isArm && h('button', { class: 'aw-ctrl', type: 'button', onclick: () => setLength(-1), title: 'Shorter ([)' }, '−'),
            isArm && h('button', { class: 'aw-ctrl', type: 'button', onclick: () => setLength(1), title: 'Longer (])' }, '+'),
            h('button', { class: 'aw-ctrl aw-ctrl--danger', type: 'button', onclick: () => removePart(selected), title: 'Delete (Del)' }, 'Delete'),
          ),
        );
      } else if (placing) {
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, `Click an empty cell to place ${placing === 'arm' ? 'an arm' : 'a bonder'}.`));
      } else {
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, sim ? 'Running. Press Reset to edit.' : 'Click a part to select it. Right-click deletes.'));
      }

      runBtn.textContent = sim && (sim.done || sim.crash) ? 'Reset' : running ? 'Pause' : sim ? 'Resume' : 'Run';
      speedBtn.textContent = `${speed}×`;
      const status = [];
      if (sim) status.push(`Cycle ${sim.cycle}`, `Made ${sim.produced}/${puzzle.required}`);
      const parts = status.map((s) => h('span', {}, s));
      if (message) parts.push(h('span', { class: sim && sim.crash ? 'is-bad' : '' }, message));
      statusEl.replaceChildren(...parts);
      renderTimeline();
    }

    function renderTimeline() {
      const step = sim && transition ? transition.step : sim ? sim.cycle % sim.period : -1;
      const period = periodOf(design.arms);
      const header = h(
        'div',
        { class: 'aw-row aw-row--head' },
        h('span', { class: 'aw-row__label' }, 'Step'),
        Array.from({ length: STEPS }, (_, i) => h('span', { class: `aw-cell aw-cell--head${i === step ? ' is-now' : ''}${i >= period ? ' is-out' : ''}` }, i + 1)),
      );
      const rows = design.arms.map((arm, ai) =>
        h(
          'div',
          { class: 'aw-row' },
          h('span', { class: 'aw-row__label' }, h('i', { style: `background:${ARM_COLORS[ai]}` }), `Arm ${ai + 1}`),
          arm.prog.map((ins, si) => {
            const cell = h(
              'button',
              {
                class: `aw-cell${ins ? ` aw-ins--${INSTR[ins].cls}` : ''}${cursor && cursor.arm === ai && cursor.step === si ? ' is-cursor' : ''}${si === step ? ' is-now' : ''}${si >= period ? ' is-out' : ''}`,
                type: 'button',
                title: ins ? INSTR[ins].name : 'Wait',
                onclick: () => {
                  if (sim) return;
                  cursor = { arm: ai, step: si };
                  selected = null;
                  placing = null;
                  render();
                },
              },
              ins ? INSTR[ins].label : '',
            );
            cell.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              if (sim) return;
              arm.prog[si] = '';
              saveDesign();
              render();
            });
            return cell;
          }),
        ),
      );
      timeline.replaceChildren(header, ...rows);
      if (!design.arms.length) timeline.append(h('p', { class: 'aw-hint aw-hint--pad' }, 'Place an arm to give it a timeline.'));
    }

    // ================================================================ rendering (board)
    let cell = 48;
    let ox = 0;
    let oy = 0;
    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = boardWrap.clientWidth;
      const hh = boardWrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * ratio));
      canvas.height = Math.max(1, Math.floor(hh * ratio));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${hh}px`;
      cell = Math.max(16, Math.floor(Math.min((w - 16) / COLS, (hh - 16) / ROWS)));
      ox = Math.floor((w - cell * COLS) / 2);
      oy = Math.floor((hh - cell * ROWS) / 2);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const ro = new ResizeObserver(() => {
      resize();
    });
    ro.observe(boardWrap);
    signal.addEventListener('abort', () => ro.disconnect());

    const cx = (x) => ox + (x + 0.5) * cell;
    const cy = (y) => oy + (y + 0.5) * cell;

    function drawAtom(x, y, el, alpha = 1, scale = 1) {
      const e = ELEMENTS[el];
      g.globalAlpha = alpha;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath();
      g.arc(x + 2, y + 3, cell * 0.33 * scale, 0, Math.PI * 2);
      g.fill();
      const grad = g.createRadialGradient(x - cell * 0.1, y - cell * 0.1, 2, x, y, cell * 0.34 * scale);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, e.fill);
      grad.addColorStop(1, e.fill);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, cell * 0.32 * scale, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = e.text;
      g.font = `800 ${Math.round(cell * 0.3 * scale)}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(el, x, y + 1);
      g.globalAlpha = 1;
    }

    function drawPattern(atoms, bonds, x0, y0, alpha) {
      g.strokeStyle = `rgba(255, 209, 102, ${alpha})`;
      g.lineWidth = cell * 0.12;
      for (const [i, j] of bonds) {
        g.beginPath();
        g.moveTo(cx(x0 + atoms[i][0]), cy(y0 + atoms[i][1]));
        g.lineTo(cx(x0 + atoms[j][0]), cy(y0 + atoms[j][1]));
        g.stroke();
      }
      for (const [dx, dy, el] of atoms) drawAtom(cx(x0 + dx), cy(y0 + dy), el, alpha, 0.85);
    }

    /** Position of an atom part-way through the current cycle's movement. */
    function atomPos(atom, t, arms) {
      const mv = transition && transition.moves.get(atom.id);
      if (!mv || t >= 1) return { x: cx(atom.x), y: cy(atom.y) };
      if (mv.kind === 'lin') return { x: cx(mv.fx + (mv.tx - mv.fx) * t), y: cy(mv.fy + (mv.ty - mv.fy) * t) };
      const arm = arms[mv.arm];
      const a = (mv.sign * Math.PI) / 2 * t;
      const dx = mv.fx - arm.x;
      const dy = mv.fy - arm.y;
      return { x: cx(arm.x + dx * Math.cos(a) - dy * Math.sin(a)), y: cy(arm.y + dx * Math.sin(a) + dy * Math.cos(a)) };
    }

    /** Draw an arm's base and boom; returns where its gripper is this frame. */
    function drawArmBody(arm, i, t) {
      const tr = sim && transition ? transition.arms[i] : null;
      let angle = (arm.dir * Math.PI) / 2;
      let len = arm.len;
      if (tr && t < 1) {
        angle = (tr.from.dir * Math.PI) / 2 + (tr.sign * Math.PI) / 2 * t;
        len = tr.from.len + (tr.to.len - tr.from.len) * t;
      }
      const bx = cx(arm.x);
      const by = cy(arm.y);
      const gx = bx + Math.cos(angle) * len * cell;
      const gy = by + Math.sin(angle) * len * cell;
      const color = ARM_COLORS[i % ARM_COLORS.length];
      const sel = !sim && selected && selected.kind === 'arm' && selected.index === i;
      g.lineCap = 'round';
      g.strokeStyle = '#2b3245';
      g.lineWidth = cell * 0.22;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(gx, gy);
      g.stroke();
      g.strokeStyle = color;
      g.lineWidth = cell * 0.1;
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(gx, gy);
      g.stroke();
      g.fillStyle = '#1d2333';
      g.strokeStyle = sel ? '#ffffff' : color;
      g.lineWidth = sel ? 4 : 3;
      g.beginPath();
      g.arc(bx, by, cell * 0.3, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = color;
      g.font = `800 ${Math.round(cell * 0.26)}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(i + 1, bx, by + 1);
      return [gx, gy];
    }

    function draw() {
      if (!puzzle) return;
      const w = boardWrap.clientWidth;
      const hh = boardWrap.clientHeight;
      g.clearRect(0, 0, w, hh);
      // Table.
      g.fillStyle = '#10141d';
      g.fillRect(ox, oy, cell * COLS, cell * ROWS);
      for (let x = 0; x < COLS; x++) {
        for (let y = 0; y < ROWS; y++) {
          g.fillStyle = (x + y) % 2 ? '#161c28' : '#131925';
          g.fillRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2);
        }
      }
      // Inputs and output.
      for (const inp of puzzle.inputs) {
        g.strokeStyle = '#46d369';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(cx(inp.x), cy(inp.y), cell * 0.42, 0, Math.PI * 2);
        g.stroke();
        if (!sim) drawAtom(cx(inp.x), cy(inp.y), inp.el, 0.55, 0.85);
      }
      const out = puzzle.output;
      for (const [dx, dy] of out.atoms) {
        g.fillStyle = 'rgba(255, 209, 102, 0.1)';
        g.fillRect(ox + (out.x + dx) * cell + 2, oy + (out.y + dy) * cell + 2, cell - 4, cell - 4);
        g.strokeStyle = 'rgba(255, 209, 102, 0.8)';
        g.lineWidth = 2;
        g.strokeRect(ox + (out.x + dx) * cell + 3, oy + (out.y + dy) * cell + 3, cell - 6, cell - 6);
      }
      drawPattern(out.atoms, out.bonds, out.x, out.y, 0.3);

      // Bonders.
      design.bonders.forEach((b, i) => {
        const [[x1, y1], [x2, y2]] = bonderCells(b);
        const sel = selected && selected.kind === 'bonder' && selected.index === i;
        g.fillStyle = sel ? 'rgba(177, 151, 252, 0.35)' : 'rgba(177, 151, 252, 0.18)';
        g.fillRect(ox + Math.min(x1, x2) * cell + 4, oy + Math.min(y1, y2) * cell + 4, (Math.abs(x2 - x1) + 1) * cell - 8, (Math.abs(y2 - y1) + 1) * cell - 8);
        g.strokeStyle = '#b197fc';
        g.lineWidth = sel ? 3 : 2;
        g.strokeRect(ox + Math.min(x1, x2) * cell + 4, oy + Math.min(y1, y2) * cell + 4, (Math.abs(x2 - x1) + 1) * cell - 8, (Math.abs(y2 - y1) + 1) * cell - 8);
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(cx(x1), cy(y1));
        g.lineTo(cx(x2), cy(y2));
        g.stroke();
        g.setLineDash([]);
      });

      const t = sim ? Math.min(1, anim) : 1;
      const arms = sim ? sim.arms : design.arms;
      const grips = arms.map((arm, i) => drawArmBody(arm, i, t));

      // Bonds and atoms.
      if (sim) {
        const pos = new Map();
        for (const a of sim.atoms.values()) pos.set(a.id, atomPos(a, t, arms));
        g.strokeStyle = '#e9ecef';
        g.lineWidth = cell * 0.14;
        g.lineCap = 'round';
        for (const k of sim.bonds) {
          const [a, b] = k.split(':').map(Number);
          const pa = pos.get(a);
          const pb = pos.get(b);
          if (!pa || !pb) continue;
          g.beginPath();
          g.moveTo(pa.x, pa.y);
          g.lineTo(pb.x, pb.y);
          g.stroke();
        }
        for (const a of sim.atoms.values()) {
          const p = pos.get(a.id);
          drawAtom(p.x, p.y, a.el, a.born && transition ? Math.min(1, t * 1.5) : 1);
        }
        if (transition) for (const r of transition.removed) drawAtom(cx(r.x), cy(r.y), r.el, 1 - t, 1 + t * 0.4);
      }

      // Grippers on top of the atoms they hold: open ring, tinted when holding.
      arms.forEach((arm, i) => {
        const color = ARM_COLORS[i % ARM_COLORS.length];
        const [gx, gy] = grips[i];
        g.strokeStyle = color;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(gx, gy, cell * 0.38, 0, Math.PI * 2);
        g.stroke();
        if (sim && arm.held != null) {
          g.fillStyle = `${color}33`;
          g.fill();
        }
      });

      // Crash marker.
      if (sim && sim.crash) {
        g.strokeStyle = '#ff4d4d';
        g.lineWidth = 4;
        const x = cx(sim.crash.x);
        const y = cy(sim.crash.y);
        g.beginPath();
        g.arc(x, y, cell * 0.48 + Math.sin(performance.now() / 120) * 3, 0, Math.PI * 2);
        g.stroke();
      }
      // Placement ghost.
      if (!sim && placing && hover) {
        g.globalAlpha = 0.45;
        g.fillStyle = placing === 'arm' ? '#ffd166' : '#b197fc';
        g.fillRect(ox + hover.x * cell + 6, oy + hover.y * cell + 6, cell - 12, cell - 12);
        g.globalAlpha = 1;
      }
    }

    // ================================================================ input
    let hover = null;
    const toCell = (event) => {
      const r = canvas.getBoundingClientRect();
      const x = Math.floor((event.clientX - r.left - ox) / cell);
      const y = Math.floor((event.clientY - r.top - oy) / cell);
      return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
    };
    canvas.addEventListener('pointermove', (e) => (hover = toCell(e)), { signal });
    canvas.addEventListener('pointerleave', () => (hover = null), { signal });
    canvas.addEventListener(
      'click',
      (e) => {
        const c = toCell(e);
        if (c) boardClick(c.x, c.y, false);
        else {
          selected = null;
          placing = null;
          render();
        }
      },
      { signal },
    );
    canvas.addEventListener(
      'contextmenu',
      (e) => {
        e.preventDefault();
        const c = toCell(e);
        if (c) boardClick(c.x, c.y, true);
      },
      { signal },
    );

    kit.keyboard(signal, (event) => {
      if (overlay.visible) return;
      const k = event.code;
      if (k === 'Escape') {
        if (sim) stopSim();
        else if (placing || selected || cursor) {
          placing = null;
          selected = null;
          cursor = null;
          render();
        } else showPuzzles();
        return;
      }
      if (k === 'Space') {
        toggleRun();
        return;
      }
      if (cursor && !sim) {
        const letter = k.startsWith('Key') ? k.slice(3) : '';
        if (INSTR[letter]) return setInstr(letter);
        if (k === 'Backspace' || k === 'Delete') {
          design.arms[cursor.arm].prog[cursor.step] = '';
          cursor = { arm: cursor.arm, step: Math.max(0, cursor.step - (k === 'Backspace' ? 1 : 0)) };
          saveDesign();
          return render();
        }
        if (k === 'ArrowRight') cursor = { arm: cursor.arm, step: Math.min(STEPS - 1, cursor.step + 1) };
        if (k === 'ArrowLeft') cursor = { arm: cursor.arm, step: Math.max(0, cursor.step - 1) };
        if (k === 'ArrowDown') cursor = { arm: Math.min(design.arms.length - 1, cursor.arm + 1), step: cursor.step };
        if (k === 'ArrowUp') cursor = { arm: Math.max(0, cursor.arm - 1), step: cursor.step };
        if (k.startsWith('Arrow')) return render();
      }
      if (k === 'KeyS') return stepOnce();
      if (selected && !sim) {
        if (k === 'KeyQ') rotateSelected();
        else if (k === 'BracketLeft') setLength(-1);
        else if (k === 'BracketRight') setLength(1);
        else if (k === 'Delete' || k === 'Backspace') removePart(selected);
      }
    });

    // ================================================================ loop
    let lastRender = 0;
    kit.loop(signal, (dt) => {
      if (msgTimer > 0) {
        msgTimer -= dt;
        if (msgTimer <= 0 && !(sim && sim.crash)) {
          message = '';
          render();
        }
      }
      if (sim && transition && anim < 1) anim += (dt * speed) / 0.42;
      if (sim && running && anim >= 1 && !sim.done && !sim.crash) {
        // At high speed several cycles can pass per frame.
        const extra = speed >= 16 ? 3 : 0;
        for (let i = 0; i <= extra && running && !sim.done && !sim.crash; i++) advance();
        if (extra) anim = 0.6;
        lastRender += 1;
        if (lastRender % 2 === 0 || !running) render();
      }
      draw();
    }).start();

    // ================================================================ start
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const lastId = storage.get('last', null);
    loadPuzzle(PUZZLES.find((p) => p.id === lastId) || PUZZLES[0]);
    showPuzzles();

    if (/[?&]debug\b/.test(location.search)) {
      window.__atomWorks = {
        PUZZLES,
        load(id, solution) {
          loadPuzzle(PUZZLES.find((p) => p.id === id));
          design = JSON.parse(JSON.stringify(solution));
          for (const arm of design.arms) arm.prog = Array.from({ length: STEPS }, (_, i) => arm.prog[i] || '');
          saveDesign();
          render();
        },
        get sim() { return sim; },
        get design() { return design; },
        run(maxCycles = 400) {
          startSim();
          while (!sim.done && !sim.crash && sim.cycle < maxCycles) cycle();
          return { done: sim.done, crash: sim.crash, cycle: sim.cycle, produced: sim.produced, area: sim.area.size };
        },
      };
    }
    return () => {
      if (window.__atomWorks) delete window.__atomWorks;
    };
  },
});
