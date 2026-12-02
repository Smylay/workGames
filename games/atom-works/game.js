// Atom Works: build a little factory of robot arms and glyphs on a hexagonal table, program
// each arm's looping timeline, and assemble the requested molecules from incoming atoms.
WorkGames.registerGame('atom-works', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/atom-works/style.css');

    // ================================================================ hex geometry
    // Axial coordinates (q, r), pointy-top hexes. Directions run clockwise on screen.
    const COLS = 13;
    const ROWS = 9;
    const D = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; // E SE SW W NW NE
    const key = (q, r) => `${q},${r}`;
    const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
    const mul = (a, k) => [a[0] * k, a[1] * k];
    const rotCW = ([q, r]) => [-r, q + r];
    const rotCCW = ([q, r]) => [q + r, -q];
    const rotN = (v, n) => {
      let out = v;
      for (let i = 0; i < ((n % 6) + 6) % 6; i++) out = rotCW(out);
      return out;
    };
    const inBoard = (q, r) => r >= 0 && r < ROWS && q + (r >> 1) >= 0 && q + (r >> 1) < COLS;
    const hexDist = (a, b) => {
      const dq = a[0] - b[0];
      const dr = a[1] - b[1];
      return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
    };

    // ================================================================ rules & content
    const STEPS = 30; // timeline length
    const MAX_LEN = 3;
    const CYCLE_LIMIT = 4000;
    const HISTORY_LIMIT = 600; // cycles kept for stepping back
    const ARM_COLORS = ['#ffd166', '#4cc9f0', '#f72585', '#80ed99', '#b197fc', '#ff9f1c', '#e9ecef', '#ff6b6b', '#63e6be', '#ffa8a8'];
    const MAX_ARMS = ARM_COLORS.length;
    const ELEMENTS = {
      H: { name: 'Hydrogen', fill: '#f1f3f5', text: '#212529' },
      O: { name: 'Oxygen', fill: '#ff6b6b', text: '#2b0000' },
      C: { name: 'Carbon', fill: '#495057', text: '#f8f9fa' },
      N: { name: 'Nitrogen', fill: '#4dabf7', text: '#001b33' },
      Z: { name: 'Blank', fill: '#adb5bd', text: '#343a40', label: '?' },
    };
    // Arms carry grippers at these direction offsets. Glyph cells are offsets before rotation.
    const PARTS = {
      arm: { name: 'Arm', cost: 20, kind: 'arm', grippers: [0], info: 'Rotates, grabs and drops. Set its length with [ and ].' },
      piston: { name: 'Piston', cost: 40, kind: 'arm', grippers: [0], piston: true, info: 'An arm that can also extend (E) and retract (C) while running.' },
      twin: { name: 'Twin Arm', cost: 30, kind: 'arm', grippers: [0, 3], info: 'Two grippers on opposite sides.' },
      tri: { name: 'Tri Arm', cost: 30, kind: 'arm', grippers: [0, 2, 4], info: 'Three grippers, 120° apart.' },
      hexa: { name: 'Hex Arm', cost: 30, kind: 'arm', grippers: [0, 1, 2, 3, 4, 5], info: 'A gripper on every side.' },
      track: { name: 'Track', cost: 5, kind: 'track', info: 'Drag across cells to lay track (5 per cell). Arms on it move with F and B. End next to the start for a loop.' },
      bonder: { name: 'Bonder', cost: 10, kind: 'glyph', cells: [[0, 0], [1, 0]], bonding: true, info: 'Bonds two atoms that sit on it.' },
      tribonder: { name: 'Tri-Bonder', cost: 25, kind: 'glyph', cells: [[0, 0], [1, 0], [0, 1]], bonding: true, info: 'Bonds every pair of the three atoms on its triangle.' },
      unbonder: { name: 'Unbonder', cost: 10, kind: 'glyph', cells: [[0, 0], [1, 0]], info: 'Breaks the bond between two atoms on it.' },
      disposal: { name: 'Disposal', cost: 10, kind: 'glyph', cells: [[0, 0]], info: 'Destroys any molecule dropped on it.' },
      duplicator: { name: 'Duplicator', cost: 20, kind: 'glyph', cells: [[0, 0], [1, 0]], info: 'A blank (?) atom on the arrow end becomes a copy of the atom on the “src” end.' },
    };
    const INSTR = {
      R: { name: 'Rotate clockwise', cls: 'rot' },
      L: { name: 'Rotate counter-clockwise', cls: 'rot' },
      E: { name: 'Extend (piston)', cls: 'len' },
      C: { name: 'Retract (piston)', cls: 'len' },
      G: { name: 'Grab', cls: 'grab' },
      D: { name: 'Drop', cls: 'drop' },
      P: { name: 'Pivot held molecule clockwise', cls: 'pivot' },
      O: { name: 'Pivot held molecule counter-clockwise', cls: 'pivot' },
      F: { name: 'Track forward', cls: 'track' },
      B: { name: 'Track back', cls: 'track' },
      X: { name: 'Reset: drop and return to start', cls: 'reset' },
    };

    // Puzzle pieces: atoms are [dq, dr, element] offsets from (q, r); bonds index atoms.
    const single = (q, r, el, extra = {}) => ({ q, r, atoms: [[0, 0, el]], bonds: [], ...extra });
    const PUZZLES = [
      {
        id: 'delivery',
        name: 'First Delivery',
        text: 'Carry each hydrogen from the green input to the gold output. Try: place an arm, make it 2 long, point it at the input, then type G R R R D L L L in its timeline.',
        inputs: [single(1, 4, 'H')],
        outputs: [{ ...single(5, 4, 'H'), count: 4 }],
        parts: ['arm'],
      },
      {
        id: 'h2',
        name: 'Hydrogen Pair',
        text: 'Bond two hydrogens into H₂. Atoms on both cells of a bonder at the end of a cycle get bonded.',
        inputs: [single(1, 4, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'H'], [0, 1, 'H']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'bonder'],
      },
      {
        id: 'water',
        name: 'Water',
        text: 'H–O–H. Bonders may share a cell, so the oxygen can take both bonds at once. A piston can push the result into place.',
        inputs: [single(1, 3, 'H'), single(7, 3, 'H'), single(4, 5, 'O')],
        outputs: [{ q: 3, r: 1, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]], count: 4 }],
        parts: ['arm', 'piston', 'bonder'],
      },
      {
        id: 'relay',
        name: 'Long Haul',
        text: 'The output is far away. Lay a track and let an arm ride it (F and B), or hand atoms along a chain of arms. X sends an arm straight home.',
        inputs: [single(0, 4, 'N')],
        outputs: [{ ...single(9, 4, 'N'), count: 4 }],
        parts: ['arm', 'piston', 'track'],
      },
      {
        id: 'ammonia',
        name: 'Ammonia',
        text: 'NH₃. Hold the nitrogen still and add hydrogens one at a time; pivot (P / O) turns a held molecule around its gripper to free up a side.',
        inputs: [single(3, 6, 'N'), single(0, 6, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'N'], [1, 0, 'H'], [-1, 1, 'H'], [0, -1, 'H']], bonds: [[0, 1], [0, 2], [0, 3]], count: 3 }],
        parts: ['arm', 'piston', 'bonder', 'track'],
      },
      {
        id: 'split',
        name: 'Splitting Hairs',
        text: 'Hydrogen arrives already paired. Break each H₂ apart with an unbonder and deliver the single atoms.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'H']], bonds: [[0, 1]] }],
        outputs: [{ ...single(4, 4, 'H'), count: 6 }],
        parts: ['arm', 'piston', 'twin', 'unbonder', 'bonder'],
      },
      {
        id: 'ozone',
        name: 'Ozone',
        text: 'Three oxygens in a closed triangle, every pair bonded. A tri-bonder bonds all three pairs.',
        inputs: [single(4, 6, 'O')],
        outputs: [{ q: 3, r: 3, atoms: [[0, 0, 'O'], [1, 0, 'O'], [0, 1, 'O']], bonds: [[0, 1], [1, 2], [0, 2]], count: 3 }],
        parts: ['arm', 'piston', 'tri', 'bonder', 'tribonder'],
      },
      {
        id: 'cleanup',
        name: 'Clean-Up Crew',
        text: 'Each input is a water molecule, but only its oxygen is wanted. Strip the hydrogens off and dispose of them. Glyphs can share cells.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]] }],
        outputs: [{ ...single(4, 6, 'O'), count: 4 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'unbonder', 'disposal', 'track'],
      },
      {
        id: 'electrolysis',
        name: 'Electrolysis',
        text: 'Split water into hydrogen gas and oxygen. Two products, each with its own output.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]] }],
        outputs: [
          { q: 6, r: 2, atoms: [[0, 0, 'H'], [0, 1, 'H']], bonds: [[0, 1]], count: 3 },
          { ...single(4, 6, 'O'), count: 3 },
        ],
        parts: ['arm', 'piston', 'twin', 'tri', 'bonder', 'unbonder', 'disposal', 'track'],
      },
      {
        id: 'copies',
        name: 'Carbon Copies',
        text: 'Only one carbon ever arrives. Park it on a duplicator’s “src” end, then turn the blank (?) atoms into carbon.',
        inputs: [single(3, 2, 'C', { once: true }), single(5, 5, 'Z')],
        outputs: [{ q: 7, r: 1, atoms: [[0, 0, 'C'], [0, 1, 'C']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'duplicator', 'track'],
      },
      {
        id: 'methane',
        name: 'Methane',
        text: 'CH₄: a carbon with four hydrogens. Mind which way each one faces.',
        inputs: [single(3, 6, 'C'), single(0, 6, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'C'], [-1, 1, 'H'], [-1, 0, 'H'], [1, -1, 'H'], [1, 0, 'H']], bonds: [[0, 1], [0, 2], [0, 3], [0, 4]], count: 3 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'hexa', 'bonder', 'tribonder', 'track'],
      },
      {
        id: 'ring',
        name: 'Carbon Ring',
        text: 'Six carbons bonded in a closed ring. A hex arm can hold a whole ring at once.',
        inputs: [single(2, 4, 'C')],
        outputs: [{ q: 8, r: 2, atoms: [[1, 0, 'C'], [0, 1, 'C'], [-1, 1, 'C'], [-1, 0, 'C'], [0, -1, 'C'], [1, -1, 'C']], bonds: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], count: 2 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'hexa', 'bonder', 'tribonder', 'unbonder', 'track'],
      },
    ];

    // ================================================================ state
    let puzzle = null;
    let design = null; // { arms: [{type,q,r,dir,len,prog}], glyphs: [{type,q,r,o}], tracks: [{cells:[[q,r]]}] }
    let sim = null; // running simulation, null while editing
    let history = []; // previous sim snapshots, for stepping back
    let selected = null; // { kind: 'arm'|'glyph'|'track', index }
    let placing = null; // part type id
    let cursor = null; // { arm, step } selected timeline cell
    let running = false;
    let speed = 1;
    let anim = 1;
    let transition = null;
    let message = '';
    let msgTimer = 0;
    let undoStack = [];
    let redoStack = [];
    let clipboard = null;
    let trackDraft = null; // index of the track being drawn

    const glyphCells = (gl) => PARTS[gl.type].cells.map((c) => add([gl.q, gl.r], rotN(c, gl.o)));
    const pieceCells = (piece) => piece.atoms.map(([dq, dr]) => [piece.q + dq, piece.r + dr]);
    const reservedCells = () => {
      const set = new Set();
      for (const p of [...puzzle.inputs, ...puzzle.outputs]) for (const [q, r] of pieceCells(p)) set.add(key(q, r));
      return set;
    };
    const periodOf = (arms) => Math.max(1, ...arms.map((a) => a.prog.reduce((last, ins, i) => (ins ? i + 1 : last), 0)));
    const costOf = (d) =>
      d.arms.reduce((s, a) => s + PARTS[a.type].cost, 0) +
      d.glyphs.reduce((s, gl) => s + PARTS[gl.type].cost, 0) +
      d.tracks.reduce((s, t) => s + t.cells.length * PARTS.track.cost, 0);
    const isLoop = (t) => t.cells.length >= 3 && hexDist(t.cells[0], t.cells[t.cells.length - 1]) === 1;
    const trackAt = (q, r) => design.tracks.findIndex((t) => t.cells.some(([tq, tr]) => tq === q && tr === r));

    function saveDesign() {
      storage.set(`sol:${puzzle.id}`, design);
    }

    // ---------------------------------------------------------------- undo / redo
    function commit() {
      undoStack.push(JSON.stringify(design));
      if (undoStack.length > 200) undoStack.shift();
      redoStack = [];
    }
    function undo() {
      if (sim || !undoStack.length) return;
      redoStack.push(JSON.stringify(design));
      design = JSON.parse(undoStack.pop());
      afterHistory();
    }
    function redo() {
      if (sim || !redoStack.length) return;
      undoStack.push(JSON.stringify(design));
      design = JSON.parse(redoStack.pop());
      afterHistory();
    }
    function afterHistory() {
      selected = null;
      trackDraft = null;
      cursor = cursor && cursor.arm < design.arms.length ? cursor : null;
      saveDesign();
      render();
    }

    // ================================================================ simulation
    function startSim() {
      sim = {
        arms: design.arms.map((a) => {
          const ti = trackAt(a.q, a.r);
          const tpos = ti >= 0 ? design.tracks[ti].cells.findIndex(([q, r]) => q === a.q && r === a.r) : -1;
          const home = { q: a.q, r: a.r, dir: a.dir, len: a.len, tpos };
          return { type: a.type, prog: a.prog.slice(), q: a.q, r: a.r, dir: a.dir, len: a.len, track: ti, tpos, home, held: PARTS[a.type].grippers.map(() => null) };
        }),
        glyphs: design.glyphs.map((gl) => ({ ...gl, cells: glyphCells(gl) })),
        tracks: design.tracks.map((t) => ({ cells: t.cells.map((c) => c.slice()), loop: isLoop(t) })),
        atoms: new Map(),
        bonds: new Set(),
        nextId: 1,
        cycle: 0,
        period: periodOf(design.arms),
        produced: puzzle.outputs.map(() => 0),
        crash: null,
        done: false,
        area: new Set(),
        spawnedOnce: new Set(),
      };
      for (const gl of sim.glyphs) for (const [q, r] of gl.cells) sim.area.add(key(q, r));
      for (const t of sim.tracks) for (const [q, r] of t.cells) sim.area.add(key(q, r));
      spawnInputs();
      touchArea();
      history = [];
      transition = null;
      anim = 1;
      message = '';
      msgTimer = 0;
    }

    function spawnInputs() {
      puzzle.inputs.forEach((inp, i) => {
        if (inp.once && sim.spawnedOnce.has(i)) return;
        if (pieceCells(inp).some(([q, r]) => atomAt(q, r))) return;
        const ids = inp.atoms.map(([dq, dr, el]) => {
          const id = sim.nextId++;
          sim.atoms.set(id, { id, el, q: inp.q + dq, r: inp.r + dr, born: true });
          return id;
        });
        for (const [a, b] of inp.bonds) sim.bonds.add(bondKey(ids[a], ids[b]));
        sim.spawnedOnce.add(i);
      });
    }

    function atomAt(q, r) {
      for (const a of sim.atoms.values()) if (a.q === q && a.r === r) return a;
      return null;
    }
    const bondKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

    /** Every atom id bonded (directly or through others) to the given atom. */
    function moleculeOf(id) {
      const adj = new Map();
      for (const k of sim.bonds) {
        const [a, b] = k.split(':').map(Number);
        if (!adj.has(a)) adj.set(a, []);
        if (!adj.has(b)) adj.set(b, []);
        adj.get(a).push(b);
        adj.get(b).push(a);
      }
      const seen = new Set([id]);
      const stack = [id];
      while (stack.length) {
        for (const n of adj.get(stack.pop()) || []) {
          if (seen.has(n)) continue;
          seen.add(n);
          stack.push(n);
        }
      }
      return seen;
    }

    function molecules() {
      const out = [];
      const seen = new Set();
      for (const id of sim.atoms.keys()) {
        if (seen.has(id)) continue;
        const m = moleculeOf(id);
        for (const a of m) seen.add(a);
        out.push(m);
      }
      return out;
    }

    const armGrippers = (arm) => PARTS[arm.type].grippers.map((off) => add([arm.q, arm.r], mul(D[(arm.dir + off) % 6], arm.len)));

    function heldAtoms() {
      const held = new Set();
      for (const arm of sim.arms) for (const id of arm.held) if (id != null) for (const a of moleculeOf(id)) held.add(a);
      return held;
    }

    function touchArea() {
      for (const a of sim.atoms.values()) sim.area.add(key(a.q, a.r));
      for (const arm of sim.arms) {
        sim.area.add(key(arm.q, arm.r));
        for (const [q, r] of armGrippers(arm)) sim.area.add(key(q, r));
      }
    }

    function crash(text, q, r) {
      sim.crash = { text, q, r };
      running = false;
      message = text;
    }

    const armState = (arm) => ({ q: arm.q, r: arm.r, dir: arm.dir, len: arm.len });

    /** Run one cycle. Returns the motion needed to animate it. */
    function cycle() {
      const step = sim.cycle % sim.period;
      const tr = { arms: [], moves: new Map(), removed: [], step, flashes: [] };
      for (const a of sim.atoms.values()) a.born = false;

      // 1. Grabs and drops.
      for (const arm of sim.arms) {
        const ins = arm.prog[step];
        if (ins === 'G') {
          armGrippers(arm).forEach(([q, r], gi) => {
            if (arm.held[gi] != null) return;
            const atom = atomAt(q, r);
            if (atom) arm.held[gi] = atom.id;
          });
        } else if (ins === 'D' || ins === 'X') arm.held = arm.held.map(() => null);
      }

      // 2. Plan every arm's motion.
      const plans = sim.arms.map((arm) => {
        const ins = arm.prog[step];
        const from = armState(arm);
        let plan = null;
        if (ins === 'R' || ins === 'L') plan = { kind: 'rot', sign: ins === 'R' ? 1 : -1, center: [arm.q, arm.r] };
        else if (ins === 'E' || ins === 'C') {
          const ext = ins === 'E' ? 1 : -1;
          const len = arm.len + ext;
          if (PARTS[arm.type].piston && len >= 1 && len <= MAX_LEN) plan = { kind: 'lin', delta: mul(D[arm.dir], ext), extend: ext };
        } else if ((ins === 'F' || ins === 'B') && arm.track >= 0) {
          const t = sim.tracks[arm.track];
          let next = arm.tpos + (ins === 'F' ? 1 : -1);
          if (t.loop) next = (next + t.cells.length) % t.cells.length;
          if (next >= 0 && next < t.cells.length) plan = { kind: 'lin', delta: sub(t.cells[next], [arm.q, arm.r]), tpos: next };
        } else if (ins === 'P' || ins === 'O') plan = { kind: 'pivot', sign: ins === 'P' ? 1 : -1 };
        else if (ins === 'X') plan = { kind: 'reset' };
        return { from, plan };
      });

      // A molecule held by two different arms can't be moved by either of them.
      const holders = new Map(); // atom id -> [{ arm, gi }]
      sim.arms.forEach((arm, ai) =>
        arm.held.forEach((id, gi) => {
          if (id == null) return;
          for (const a of moleculeOf(id)) {
            if (!holders.has(a)) holders.set(a, []);
            holders.get(a).push({ arm: ai, gi });
          }
        }),
      );
      const moves = (ai) => !!plans[ai].plan && plans[ai].plan.kind !== 'reset';
      for (const [id, list] of holders) {
        const arms = [...new Set(list.map((x) => x.arm))];
        const atom = sim.atoms.get(id);
        if (arms.length > 1 && arms.some(moves)) {
          finishTr(tr, plans);
          crash('A molecule was pulled by two arms at once', atom.q, atom.r);
          return tr;
        }
        const plan = plans[arms[0]].plan;
        if (list.length > 1 && plan && plan.kind === 'pivot') {
          finishTr(tr, plans);
          crash('A molecule can’t pivot around two grippers', atom.q, atom.r);
          return tr;
        }
      }

      // 3. Apply the motions.
      const pending = new Map();
      sim.arms.forEach((arm, ai) => {
        const { plan } = plans[ai];
        if (!plan) return;
        const grips = armGrippers(arm);
        const moved = new Set();
        if (plan.kind !== 'reset') {
          arm.held.forEach((id, gi) => {
            if (id == null) return;
            for (const aid of moleculeOf(id)) {
              if (moved.has(aid)) continue;
              moved.add(aid);
              const atom = sim.atoms.get(aid);
              const p = [atom.q, atom.r];
              let to;
              const center = plan.kind === 'rot' ? plan.center : grips[gi];
              if (plan.kind === 'lin') to = add(p, plan.delta);
              else to = add(center, (plan.sign > 0 ? rotCW : rotCCW)(sub(p, center)));
              pending.set(aid, to);
              tr.moves.set(aid, { kind: plan.kind, center, sign: plan.sign, from: p, to });
            }
          });
        }
        if (plan.kind === 'rot') arm.dir = (arm.dir + (plan.sign > 0 ? 1 : 5)) % 6;
        else if (plan.kind === 'lin' && plan.extend) arm.len += plan.extend;
        else if (plan.kind === 'lin') {
          arm.q += plan.delta[0];
          arm.r += plan.delta[1];
          arm.tpos = plan.tpos;
        } else if (plan.kind === 'reset') {
          Object.assign(arm, { q: arm.home.q, r: arm.home.r, dir: arm.home.dir, len: arm.home.len, tpos: arm.home.tpos });
        }
      });
      for (const [id, [q, r]] of pending) {
        const atom = sim.atoms.get(id);
        atom.q = q;
        atom.r = r;
      }
      finishTr(tr, plans);
      for (const id of pending.keys()) {
        const atom = sim.atoms.get(id);
        if (!inBoard(atom.q, atom.r)) {
          const [q, r] = clampToBoard(atom.q, atom.r);
          crash('An atom left the table', q, r);
          return tr;
        }
      }

      // 4. Collisions.
      const at = new Map();
      for (const a of sim.atoms.values()) {
        const k = key(a.q, a.r);
        if (at.has(k)) {
          crash('Two atoms collided', a.q, a.r);
          return tr;
        }
        at.set(k, a);
      }
      const atomOn = ([q, r]) => at.get(key(q, r));
      const held = heldAtoms();

      // 5. Glyphs: duplicators, then bonders, then unbonders, then disposal.
      for (const gl of sim.glyphs) {
        if (gl.type !== 'duplicator') continue;
        const src = atomOn(gl.cells[0]);
        const dst = atomOn(gl.cells[1]);
        if (src && dst && dst.el === 'Z' && src.el !== 'Z') {
          dst.el = src.el;
          tr.flashes.push(gl.cells[1]);
        }
      }
      for (const gl of sim.glyphs) {
        if (!PARTS[gl.type].bonding) continue;
        const atoms = gl.cells.map(atomOn);
        for (let i = 0; i < atoms.length; i++) {
          for (let j = i + 1; j < atoms.length; j++) {
            if (!atoms[i] || !atoms[j]) continue;
            const k = bondKey(atoms[i].id, atoms[j].id);
            if (sim.bonds.has(k)) continue;
            sim.bonds.add(k);
            tr.flashes.push(gl.cells[i], gl.cells[j]);
          }
        }
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'unbonder') continue;
        const a = atomOn(gl.cells[0]);
        const b = atomOn(gl.cells[1]);
        if (a && b && sim.bonds.delete(bondKey(a.id, b.id))) tr.flashes.push(gl.cells[0], gl.cells[1]);
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'disposal') continue;
        const a = atomOn(gl.cells[0]);
        if (!a || held.has(a.id) || !sim.atoms.has(a.id)) continue;
        removeMolecule(moleculeOf(a.id), tr);
        tr.flashes.push(gl.cells[0]);
      }

      // 6. Outputs.
      for (const mol of molecules()) {
        if ([...mol].some((id) => held.has(id))) continue;
        const oi = puzzle.outputs.findIndex((out) => matches(mol, out));
        if (oi < 0) continue;
        removeMolecule(mol, tr);
        sim.produced[oi] += 1;
      }

      // 7. Inputs refill.
      spawnInputs();
      sim.cycle += 1;
      touchArea();
      if (puzzle.outputs.every((out, i) => sim.produced[i] >= out.count)) {
        sim.done = true;
        running = false;
      } else if (sim.cycle >= CYCLE_LIMIT) crash(`No result after ${CYCLE_LIMIT} cycles`, 0, 0);
      return tr;
    }

    function finishTr(tr, plans) {
      tr.arms = sim.arms.map((arm, ai) => ({ from: plans[ai].from, to: armState(arm), plan: plans[ai].plan }));
      return tr;
    }

    function clampToBoard(q, r) {
      const rr = Math.min(ROWS - 1, Math.max(0, r));
      const col = Math.min(COLS - 1, Math.max(0, q + (rr >> 1)));
      return [col - (rr >> 1), rr];
    }

    function removeMolecule(mol, tr) {
      for (const id of mol) {
        const a = sim.atoms.get(id);
        if (!a) continue;
        tr.removed.push({ ...a });
        sim.atoms.delete(id);
      }
      for (const k of [...sim.bonds]) if (k.split(':').some((id) => mol.has(Number(id)))) sim.bonds.delete(k);
    }

    function matches(mol, out) {
      if (mol.size !== out.atoms.length) return false;
      const placed = out.atoms.map(([dq, dr, el]) => {
        const a = atomAt(out.q + dq, out.r + dr);
        return a && a.el === el && mol.has(a.id) ? a : null;
      });
      if (placed.some((a) => !a)) return false;
      const wanted = new Set(out.bonds.map(([i, j]) => bondKey(placed[i].id, placed[j].id)));
      const actual = [...sim.bonds].filter((k) => k.split(':').every((id) => mol.has(Number(id))));
      return actual.length === wanted.size && actual.every((k) => wanted.has(k));
    }

    // ================================================================ DOM
    const canvas = h('canvas', { class: 'aw-board' });
    const g = canvas.getContext('2d');
    const titleEl = h('h2', { class: 'aw-title' });
    const textEl = h('p', { class: 'aw-text' });
    const goalEl = h('div', { class: 'aw-goal' });
    const partsEl = h('div', { class: 'aw-parts' });
    const selPanel = h('div', { class: 'aw-sel' });
    const statusEl = h('div', { class: 'aw-status', 'aria-live': 'polite' });
    const runBtn = h('button', { class: 'btn btn--primary aw-run', type: 'button', onclick: () => toggleRun() });
    const backBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => stepBack(), title: 'Step back one cycle (Shift+S)' }, '◀');
    const stepBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => stepOnce(), title: 'Step one cycle (S)' }, 'Step ▶');
    const finishBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => finishNow(), title: 'Run to the end instantly (Ctrl+Enter)' }, 'Finish');
    const resetBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => stopSim(), title: 'Back to editing (Esc)' }, 'Reset');
    const speedBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => cycleSpeed(), title: 'Speed' });
    const undoBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => undo(), title: 'Undo (Ctrl+Z)' }, '↶');
    const redoBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => redo(), title: 'Redo (Ctrl+Y)' }, '↷');
    const clearBtn = h('button', { class: 'aw-ctrl aw-ctrl--danger', type: 'button', onclick: () => clearDesign(), title: 'Remove every part (undoable)' }, 'Clear');
    const side = h(
      'aside',
      { class: 'aw-side' },
      titleEl,
      textEl,
      goalEl,
      h('h3', { class: 'aw-sub' }, 'Parts'),
      partsEl,
      selPanel,
      h('div', { class: 'aw-runrow' }, runBtn),
      h('div', { class: 'aw-ctrls' }, backBtn, stepBtn, finishBtn, resetBtn, speedBtn),
      statusEl,
      h(
        'div',
        { class: 'aw-ctrls' },
        undoBtn,
        redoBtn,
        clearBtn,
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showPuzzles() }, 'Puzzles'),
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showHelp(), title: 'Controls (H)' }, 'Help'),
      ),
    );
    const palette = h(
      'div',
      { class: 'aw-palette' },
      Object.entries(INSTR).map(([k, ins]) => h('button', { class: `aw-ins aw-ins--${ins.cls}`, type: 'button', title: `${ins.name} (${k})`, onclick: () => setInstr(k) }, k)),
      h('button', { class: 'aw-ins aw-ins--clear', type: 'button', title: 'Clear cell (Backspace)', onclick: () => setInstr('') }, '⌫'),
      h('button', { class: 'aw-ins aw-ins--edit', type: 'button', title: 'Insert an empty step at the cursor (Insert)', onclick: () => shiftSteps(1) }, '+step'),
      h('button', { class: 'aw-ins aw-ins--edit', type: 'button', title: 'Remove the step at the cursor (Shift+Delete)', onclick: () => shiftSteps(-1) }, '−step'),
      h('span', { class: 'aw-palette__hint' }, 'Click a timeline cell and type. Hover a letter for its meaning.'),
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
    function setPlacing(type) {
      if (sim) stopSim();
      placing = placing === type ? null : type;
      selected = null;
      cursor = null;
      trackDraft = null;
      render();
    }

    /** Why a part can't go on these cells, or '' if it can. ignore = the part being moved. */
    function blockedReason(type, cells, ignore) {
      const reserved = reservedCells();
      const def = PARTS[type];
      const skip = (kind, i) => ignore && ignore.kind === kind && ignore.index === i;
      for (const [q, r] of cells) {
        if (!inBoard(q, r)) return 'That doesn’t fit on the table.';
        if (reserved.has(key(q, r))) return 'Inputs and outputs must stay clear.';
        const armHere = design.arms.some((a, i) => !skip('arm', i) && a.q === q && a.r === r);
        const glyphHere = design.glyphs.some((gl, i) => !skip('glyph', i) && glyphCells(gl).some(([gq, gr]) => gq === q && gr === r));
        const trackHere = design.tracks.some((t, i) => !skip('track', i) && t.cells.some(([tq, tr]) => tq === q && tr === r));
        if (def.kind === 'arm') {
          if (armHere) return 'There is already an arm there.';
          if (glyphHere) return 'Arms can’t sit on glyphs.';
        } else if (def.kind === 'glyph') {
          if (armHere || trackHere) return 'Glyphs need cells clear of arms and track.';
        } else if (def.kind === 'track') {
          if (glyphHere || trackHere) return 'Track can’t cross glyphs or other track.';
        }
      }
      return '';
    }

    function partAt(q, r) {
      const ai = design.arms.findIndex((a) => a.q === q && a.r === r);
      if (ai >= 0) return { kind: 'arm', index: ai };
      const gi = design.glyphs.findIndex((gl) => glyphCells(gl).some(([gq, gr]) => gq === q && gr === r));
      if (gi >= 0) return { kind: 'glyph', index: gi };
      const ti = trackAt(q, r);
      if (ti >= 0) return { kind: 'track', index: ti };
      return null;
    }

    function placeAt(q, r) {
      const def = PARTS[placing];
      if (def.kind === 'arm') {
        if (design.arms.length >= MAX_ARMS) return flashMsg('That’s the maximum number of arms.');
        const why = blockedReason(placing, [[q, r]]);
        if (why) return flashMsg(why);
        commit();
        design.arms.push({ type: placing, q, r, dir: 0, len: 1, prog: Array(STEPS).fill('') });
        selected = { kind: 'arm', index: design.arms.length - 1 };
      } else {
        // Glyphs: use the first orientation that fits.
        let placed = false;
        for (let o = 0; o < 6 && !placed; o++) {
          const gl = { type: placing, q, r, o };
          if (blockedReason(placing, glyphCells(gl))) continue;
          commit();
          design.glyphs.push(gl);
          selected = { kind: 'glyph', index: design.glyphs.length - 1 };
          placed = true;
        }
        if (!placed) return flashMsg(blockedReason(placing, glyphCells({ type: placing, q, r, o: 0 })));
      }
      placing = null;
      saveDesign();
      render();
    }

    // Track drawing: press on a cell and drag (or click cell after cell).
    function trackPoint(q, r, starting) {
      const t = trackDraft != null ? design.tracks[trackDraft] : null;
      if (t) {
        const last = t.cells[t.cells.length - 1];
        if (last[0] === q && last[1] === r) return;
        const prev = t.cells[t.cells.length - 2];
        if (prev && prev[0] === q && prev[1] === r) {
          t.cells.pop(); // dragging back shortens it
          saveDesign();
          return render();
        }
        if (hexDist(last, [q, r]) === 1) {
          const why = blockedReason('track', [[q, r]]);
          if (why) return flashMsg(why);
          t.cells.push([q, r]);
          saveDesign();
          return render();
        }
        if (!starting) return;
      }
      const why = blockedReason('track', [[q, r]]);
      if (why) return flashMsg(why);
      commit();
      design.tracks.push({ cells: [[q, r]] });
      trackDraft = design.tracks.length - 1;
      saveDesign();
      render();
    }

    function removePart(part) {
      if (!part) return;
      commit();
      if (part.kind === 'arm') {
        design.arms.splice(part.index, 1);
        if (cursor) cursor = cursor.arm === part.index ? null : cursor.arm > part.index ? { ...cursor, arm: cursor.arm - 1 } : cursor;
      } else if (part.kind === 'glyph') design.glyphs.splice(part.index, 1);
      else design.tracks.splice(part.index, 1);
      selected = null;
      trackDraft = null;
      saveDesign();
      render();
    }

    function rotateSelected(dirn = 1) {
      if (!selected || sim) return;
      if (selected.kind === 'arm') {
        commit();
        const arm = design.arms[selected.index];
        arm.dir = (arm.dir + (dirn > 0 ? 1 : 5)) % 6;
      } else if (selected.kind === 'glyph') {
        const gl = design.glyphs[selected.index];
        let turned = false;
        for (let k = 1; k < 6 && !turned; k++) {
          const o = (gl.o + (dirn > 0 ? k : 6 - k)) % 6;
          if (blockedReason(gl.type, glyphCells({ ...gl, o }), selected)) continue;
          commit();
          gl.o = o;
          turned = true;
        }
        if (!turned) return flashMsg('No room to turn it.');
      } else return;
      saveDesign();
      render();
    }

    function setLength(delta) {
      if (!selected || selected.kind !== 'arm' || sim) return;
      const arm = design.arms[selected.index];
      const len = Math.min(MAX_LEN, Math.max(1, arm.len + delta));
      if (len === arm.len) return;
      commit();
      arm.len = len;
      saveDesign();
      render();
    }

    function movePart(part, q, r) {
      const item = part.kind === 'arm' ? design.arms[part.index] : design.glyphs[part.index];
      if (!item || (item.q === q && item.r === r)) return;
      const cells = part.kind === 'arm' ? [[q, r]] : glyphCells({ ...item, q, r });
      const why = blockedReason(item.type, cells, part);
      if (why) return flashMsg(why);
      commit();
      item.q = q;
      item.r = r;
      saveDesign();
      render();
    }

    function clearDesign() {
      if (sim) stopSim();
      if (!design.arms.length && !design.glyphs.length && !design.tracks.length) return;
      commit();
      design = { arms: [], glyphs: [], tracks: [] };
      selected = null;
      cursor = null;
      trackDraft = null;
      saveDesign();
      flashMsg('Cleared. Undo (Ctrl+Z) brings it back.');
    }

    function validFor(arm, k) {
      if ((k === 'E' || k === 'C') && !PARTS[arm.type].piston) return 'Only pistons can extend and retract.';
      if ((k === 'F' || k === 'B') && trackAt(arm.q, arm.r) < 0) return 'F and B move an arm along track. Put this arm on a track first.';
      return '';
    }

    function setInstr(k) {
      if (!cursor || sim) return;
      const arm = design.arms[cursor.arm];
      if (!arm) return;
      const why = k && validFor(arm, k);
      if (why) return flashMsg(why);
      commit();
      arm.prog[cursor.step] = k;
      if (k) cursor = { arm: cursor.arm, step: Math.min(STEPS - 1, cursor.step + 1) };
      saveDesign();
      render();
    }

    function shiftSteps(dirn) {
      if (!cursor || sim) return;
      const prog = design.arms[cursor.arm].prog;
      commit();
      if (dirn > 0) {
        prog.splice(cursor.step, 0, '');
        prog.length = STEPS;
      } else {
        prog.splice(cursor.step, 1);
        prog.push('');
      }
      saveDesign();
      render();
    }

    function flashMsg(text) {
      message = text;
      msgTimer = 2.8;
      render();
    }

    // ================================================================ running
    function toggleRun() {
      if (sim && (sim.done || sim.crash)) return stopSim();
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        startSim();
      }
      running = !running;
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

    function stepBack() {
      if (!sim || !history.length) return;
      running = false;
      sim = history.pop();
      transition = null;
      anim = 1;
      message = '';
      render();
    }

    function finishNow() {
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        startSim();
      }
      running = false;
      while (!sim.done && !sim.crash) {
        pushHistory();
        cycle();
      }
      transition = null;
      anim = 1;
      render();
      if (sim.done) solved();
    }

    function stopSim() {
      sim = null;
      history = [];
      running = false;
      transition = null;
      message = '';
      render();
    }

    function cycleSpeed() {
      speed = speed === 1 ? 4 : speed === 4 ? 16 : 1;
      render();
    }

    function pushHistory() {
      history.push(structuredClone(sim));
      if (history.length > HISTORY_LIMIT) history.shift();
    }

    function advance() {
      pushHistory();
      transition = cycle();
      anim = 0;
      if (sim.done) setTimeout(() => sim && sim.done && !overlay.visible && solved(), 450);
    }

    function solved() {
      const result = { cycles: sim.cycle, cost: costOf(design), area: sim.area.size };
      const prev = storage.get(`best:${puzzle.id}`, null);
      const best = prev ? { cycles: Math.min(prev.cycles, result.cycles), cost: Math.min(prev.cost, result.cost), area: Math.min(prev.area, result.area) } : result;
      storage.set(`best:${puzzle.id}`, best);
      const solvedSet = new Set(storage.get('solved', []));
      solvedSet.add(puzzle.id);
      storage.set('solved', [...solvedSet]);
      const next = PUZZLES[PUZZLES.indexOf(puzzle) + 1];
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
          { label: 'Keep improving', primary: !next, onClick: () => (overlay.hide(), stopSim()) },
          { label: 'All puzzles', onClick: showPuzzles },
        ],
      });
    }

    // ================================================================ puzzles
    function loadPuzzle(p) {
      puzzle = p;
      storage.set('last', p.id);
      const saved = storage.get(`sol:${p.id}`, null);
      const ok = saved && Array.isArray(saved.arms) && Array.isArray(saved.glyphs) && Array.isArray(saved.tracks);
      design = ok ? saved : { arms: [], glyphs: [], tracks: [] };
      for (const arm of design.arms) arm.prog = Array.from({ length: STEPS }, (_, i) => (arm.prog && arm.prog[i]) || '');
      // Drop anything a changed puzzle layout has made invalid.
      const reserved = reservedCells();
      const clear = (cells) => cells.every(([q, r]) => inBoard(q, r) && !reserved.has(key(q, r)));
      design.arms = design.arms.filter((a) => PARTS[a.type] && clear([[a.q, a.r]]));
      design.glyphs = design.glyphs.filter((gl) => PARTS[gl.type] && clear(glyphCells(gl)));
      design.tracks = design.tracks.filter((t) => Array.isArray(t.cells) && clear(t.cells));
      sim = null;
      history = [];
      running = false;
      selected = null;
      placing = null;
      cursor = null;
      trackDraft = null;
      message = '';
      undoStack = [];
      redoStack = [];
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
            { class: `aw-list__item${solvedSet.has(p.id) ? ' is-solved' : ''}${puzzle === p ? ' is-current' : ''}`, type: 'button', disabled: !open, onclick: () => loadPuzzle(p) },
            h('span', { class: 'aw-list__num' }, i + 1),
            h('span', { class: 'aw-list__name' }, p.name),
            h('span', { class: 'aw-list__best' }, best ? `${best.cycles} cyc · ${best.cost} cost · ${best.area} area` : open ? 'Not solved yet' : 'Locked'),
          );
        }),
      );
      overlay.show({
        title: 'Atom Works',
        text: 'Place arms and glyphs, program each arm’s looping timeline, and press Run. Atoms arrive on the green inputs; deliver finished molecules to the gold outputs.',
        content: list,
        buttons: [
          ...(puzzle ? [{ label: 'Back to puzzle', primary: true, onClick: () => overlay.hide() }] : []),
          { label: 'Help', onClick: () => showHelp(showPuzzles) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showHelp(back) {
      const rows = [
        ['Place a part', 'Click it in the Parts list, then click the table'],
        ['Lay track', 'Pick Track, then drag across cells. End next to the start for a loop.'],
        ['Move a part', 'Drag it'],
        ['Turn / length', 'Q (Shift+Q turns back) · [ and ]'],
        ['Delete', 'Del, or right-click'],
        ['Program', 'Click a timeline cell, then type a letter'],
        ['Edit steps', 'Insert adds a step · Shift+Delete removes one · Ctrl+C / Ctrl+V copy an arm’s program'],
        ['Run', 'Space run/pause · S step · Shift+S step back · Ctrl+Enter finish · Esc reset'],
        ['Undo', 'Ctrl+Z · Ctrl+Y redo'],
      ];
      const instr = Object.entries(INSTR).map(([k, ins]) => h('li', {}, h('b', { class: `aw-key aw-ins--${ins.cls}` }, k), ins.name));
      overlay.show({
        title: 'How to play',
        content: h(
          'div',
          { class: 'aw-help' },
          h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b))))),
          h('ul', { class: 'aw-help__instr' }, instr),
          h('p', {}, 'Every cycle each arm runs one step of its row; the program loops after the last used step. A grabbed atom moves together with everything bonded to it. Glyphs may share cells and act in this order: duplicate, bond, unbond, dispose. Crashes: two atoms in one cell, an atom pushed off the table, or one molecule moved by two arms.'),
        ),
        buttons: [{ label: back ? 'Back' : 'Close', primary: true, onClick: back || (() => overlay.hide()) }],
      });
    }

    // ================================================================ rendering (DOM)
    function render() {
      if (!puzzle) return;
      titleEl.textContent = `${PUZZLES.indexOf(puzzle) + 1}. ${puzzle.name}`;
      textEl.textContent = puzzle.text;
      goalEl.replaceChildren(
        ...puzzle.outputs.map((out, i) => h('span', {}, `Make ${sim ? `${sim.produced[i]}/` : ''}${out.count}${puzzle.outputs.length > 1 ? ` at output ${i + 1}` : ''}`)),
        h('span', { class: 'aw-goal__cost' }, `Cost ${costOf(design)}`),
      );
      partsEl.replaceChildren(
        ...puzzle.parts.map((type) =>
          h(
            'button',
            { class: `aw-part${placing === type ? ' is-active' : ''}`, type: 'button', title: PARTS[type].info, onclick: () => setPlacing(type) },
            h('span', { class: `aw-part__icon aw-part__icon--${type}` }),
            PARTS[type].name,
            h('small', {}, type === 'track' ? `${PARTS[type].cost}/cell` : `${PARTS[type].cost}`),
          ),
        ),
      );

      if (selected && !sim) {
        const isArm = selected.kind === 'arm';
        const part = isArm ? design.arms[selected.index] : selected.kind === 'glyph' ? design.glyphs[selected.index] : null;
        const t = selected.kind === 'track' ? design.tracks[selected.index] : null;
        selPanel.replaceChildren(
          h('h3', { class: 'aw-sub' }, t ? 'Track' : `${PARTS[part.type].name}${isArm ? ` ${selected.index + 1}` : ''}`),
          h('p', { class: 'aw-hint' }, t ? `${t.cells.length} cells${isLoop(t) ? ', loop' : ''}` : PARTS[part.type].info),
          h(
            'div',
            { class: 'aw-selbtns' },
            !t && h('button', { class: 'aw-ctrl', type: 'button', onclick: () => rotateSelected(1), title: 'Turn (Q)' }, 'Turn'),
            isArm && h('button', { class: 'aw-ctrl', type: 'button', onclick: () => setLength(-1), title: 'Shorter ([)' }, '−'),
            isArm && h('span', { class: 'aw-len' }, `length ${part.len}`),
            isArm && h('button', { class: 'aw-ctrl', type: 'button', onclick: () => setLength(1), title: 'Longer (])' }, '+'),
            h('button', { class: 'aw-ctrl aw-ctrl--danger', type: 'button', onclick: () => removePart(selected), title: 'Delete (Del)' }, 'Delete'),
          ),
        );
      } else if (placing) {
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, placing === 'track' ? 'Drag across cells to lay track. Press Esc when done.' : `Click a cell. ${PARTS[placing].info}`));
      } else {
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, sim ? 'Running. Press Reset to edit.' : 'Click a part to select it, drag to move it. Right-click deletes.'));
      }

      runBtn.textContent = sim && (sim.done || sim.crash) ? 'Reset' : running ? 'Pause' : sim ? 'Resume' : 'Run';
      speedBtn.textContent = `${speed}×`;
      backBtn.disabled = !sim || !history.length;
      undoBtn.disabled = !!sim || !undoStack.length;
      redoBtn.disabled = !!sim || !redoStack.length;
      const parts = [];
      if (sim) parts.push(h('span', {}, `Cycle ${sim.cycle}`));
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
          h('span', { class: 'aw-row__label', title: PARTS[arm.type].name }, h('i', { style: `background:${ARM_COLORS[ai]}` }), `${ai + 1} ${PARTS[arm.type].name}`),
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
                  selected = { kind: 'arm', index: ai };
                  placing = null;
                  render();
                },
              },
              ins,
            );
            cell.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              if (sim || !arm.prog[si]) return;
              commit();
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
    const SQ3 = Math.sqrt(3);
    let size = 24; // hex radius in px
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
      size = Math.max(9, Math.min((w - 16) / (SQ3 * (COLS + 0.5)), (hh - 16) / (1.5 * (ROWS - 1) + 2)));
      ox = (w - SQ3 * size * (COLS + 0.5)) / 2 + (SQ3 * size) / 2;
      oy = (hh - size * (1.5 * (ROWS - 1) + 2)) / 2 + size;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const ro = new ResizeObserver(() => resize());
    ro.observe(boardWrap);
    signal.addEventListener('abort', () => ro.disconnect());

    const px = (q, r) => [ox + SQ3 * size * (q + r / 2), oy + 1.5 * size * r];

    function toCell(event) {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left - ox;
      const y = event.clientY - rect.top - oy;
      const qf = ((SQ3 / 3) * x - y / 3) / size;
      const rf = ((2 / 3) * y) / size;
      const sf = -qf - rf;
      let rq = Math.round(qf);
      let rr = Math.round(rf);
      const rs = Math.round(sf);
      const dq = Math.abs(rq - qf);
      const dr = Math.abs(rr - rf);
      const ds = Math.abs(rs - sf);
      if (dq > dr && dq > ds) rq = -rr - rs;
      else if (dr > ds) rr = -rq - rs;
      return inBoard(rq, rr) ? [rq, rr] : null;
    }

    function hexPath(x, y, s) {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 180) * (60 * i - 30);
        const vx = x + s * Math.cos(a);
        const vy = y + s * Math.sin(a);
        if (i === 0) g.moveTo(vx, vy);
        else g.lineTo(vx, vy);
      }
      g.closePath();
    }

    function drawAtom(x, y, el, alpha = 1, scale = 1) {
      const e = ELEMENTS[el];
      const rad = size * 0.56 * scale;
      g.globalAlpha = alpha;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath();
      g.arc(x + 2, y + 3, rad, 0, Math.PI * 2);
      g.fill();
      const grad = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, 1, x, y, rad);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, e.fill);
      grad.addColorStop(1, e.fill);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = e.text;
      g.font = `800 ${Math.round(rad * 0.95)}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(e.label || el, x, y + 1);
      g.globalAlpha = 1;
    }

    function drawPiece(piece, alpha, color) {
      const pts = piece.atoms.map(([dq, dr]) => px(piece.q + dq, piece.r + dr));
      g.strokeStyle = color;
      g.globalAlpha = alpha;
      g.lineWidth = size * 0.16;
      for (const [i, j] of piece.bonds) {
        g.beginPath();
        g.moveTo(...pts[i]);
        g.lineTo(...pts[j]);
        g.stroke();
      }
      g.globalAlpha = 1;
      piece.atoms.forEach(([, , el], i) => drawAtom(pts[i][0], pts[i][1], el, alpha, 0.85));
    }

    /** Where an atom is drawn part-way through the current cycle. */
    function atomPos(atom, t) {
      const mv = transition && transition.moves.get(atom.id);
      if (!mv || t >= 1) return px(atom.q, atom.r);
      const [fx, fy] = px(...mv.from);
      if (mv.kind === 'lin') {
        const [tx, ty] = px(...mv.to);
        return [fx + (tx - fx) * t, fy + (ty - fy) * t];
      }
      const [cxp, cyp] = px(...mv.center);
      const a = ((mv.sign * Math.PI) / 3) * t;
      const dx = fx - cxp;
      const dy = fy - cyp;
      return [cxp + dx * Math.cos(a) - dy * Math.sin(a), cyp + dx * Math.sin(a) + dy * Math.cos(a)];
    }

    /** Arm pose part-way through the cycle: base pixel, angle (radians) and length. */
    function armPose(arm, i, t) {
      const tr = sim && transition ? transition.arms[i] : null;
      if (!tr || t >= 1) return { base: px(arm.q, arm.r), angle: (arm.dir * Math.PI) / 3, len: arm.len };
      const { from, to, plan } = tr;
      const fb = px(from.q, from.r);
      const tb = px(to.q, to.r);
      const base = [fb[0] + (tb[0] - fb[0]) * t, fb[1] + (tb[1] - fb[1]) * t];
      let turn = 0;
      if (plan && plan.kind === 'rot') turn = plan.sign;
      else if (plan && plan.kind === 'reset') turn = ((((to.dir - from.dir) % 6) + 9) % 6) - 3;
      return { base, angle: ((from.dir + turn * t) * Math.PI) / 3, len: from.len + (to.len - from.len) * t };
    }

    const GLYPH_COLORS = { bonder: '#b197fc', tribonder: '#da77f2', unbonder: '#ff8787', disposal: '#868e96', duplicator: '#63e6be' };

    function drawGlyph(gl, sel) {
      const pts = glyphCells(gl).map(([q, r]) => px(q, r));
      const color = GLYPH_COLORS[gl.type];
      for (const [x, y] of pts) {
        hexPath(x, y, size * 0.86);
        g.fillStyle = `${color}${sel ? '55' : '2b'}`;
        g.fill();
        g.strokeStyle = color;
        g.lineWidth = sel ? 3 : 2;
        g.stroke();
      }
      g.strokeStyle = color;
      g.lineWidth = 3;
      if (PARTS[gl.type].bonding) {
        g.setLineDash([5, 5]);
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        if (pts.length > 2) g.closePath();
        g.stroke();
        g.setLineDash([]);
      } else if (gl.type === 'unbonder') {
        const mx = (pts[0][0] + pts[1][0]) / 2;
        const my = (pts[0][1] + pts[1][1]) / 2;
        const s = size * 0.25;
        g.beginPath();
        g.moveTo(mx - s, my - s);
        g.lineTo(mx + s, my + s);
        g.moveTo(mx + s, my - s);
        g.lineTo(mx - s, my + s);
        g.stroke();
      } else if (gl.type === 'disposal') {
        const [x, y] = pts[0];
        g.beginPath();
        g.arc(x, y, size * 0.45, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(x, y, size * 0.2, 0, Math.PI * 2);
        g.fillStyle = color;
        g.fill();
      } else if (gl.type === 'duplicator') {
        const [a, b] = pts;
        g.save();
        g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
        g.beginPath();
        g.moveTo(-size * 0.3, -size * 0.22);
        g.lineTo(size * 0.2, 0);
        g.lineTo(-size * 0.3, size * 0.22);
        g.stroke();
        g.restore();
        g.fillStyle = color;
        g.font = `800 ${Math.round(size * 0.38)}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('src', a[0], a[1] - size * 0.62);
      }
    }

    function drawTrack(t, sel) {
      const pts = t.cells.map(([q, r]) => px(q, r));
      const path = () => {
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        if (isLoop(t)) g.closePath();
      };
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = sel ? '#e9ecef' : '#6c7a92';
      g.lineWidth = size * 0.5;
      g.globalAlpha = 0.35;
      path();
      g.stroke();
      g.globalAlpha = 1;
      g.lineWidth = 2;
      g.strokeStyle = sel ? '#ffffff' : '#9aa7bd';
      g.setLineDash([size * 0.18, size * 0.18]);
      path();
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#9aa7bd';
      for (const [x, y] of pts) {
        g.beginPath();
        g.arc(x, y, size * 0.12, 0, Math.PI * 2);
        g.fill();
      }
    }

    function draw() {
      if (!puzzle) return;
      g.clearRect(0, 0, boardWrap.clientWidth, boardWrap.clientHeight);
      // Table.
      for (let r = 0; r < ROWS; r++) {
        for (let col = 0; col < COLS; col++) {
          const q = col - (r >> 1);
          const [x, y] = px(q, r);
          hexPath(x, y, size * 0.97);
          g.fillStyle = (((q - r) % 3) + 3) % 3 === 0 ? '#171e2b' : '#121824';
          g.fill();
        }
      }
      // Inputs and outputs.
      for (const inp of puzzle.inputs) {
        for (const [q, r] of pieceCells(inp)) {
          const [x, y] = px(q, r);
          hexPath(x, y, size * 0.9);
          g.strokeStyle = '#46d369';
          g.lineWidth = 3;
          g.stroke();
        }
        if (!sim) drawPiece(inp, 0.5, '#e9ecef');
        if (inp.once) {
          const [x, y] = px(inp.q, inp.r);
          g.fillStyle = '#46d369';
          g.font = `800 ${Math.round(size * 0.36)}px Arial, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('ONCE', x, y - size * 1.1);
        }
      }
      puzzle.outputs.forEach((out, oi) => {
        for (const [q, r] of pieceCells(out)) {
          const [x, y] = px(q, r);
          hexPath(x, y, size * 0.9);
          g.fillStyle = 'rgba(255, 209, 102, 0.1)';
          g.fill();
          g.strokeStyle = 'rgba(255, 209, 102, 0.85)';
          g.lineWidth = 2;
          g.stroke();
        }
        drawPiece(out, 0.3, '#ffd166');
        if (puzzle.outputs.length > 1) {
          const [x, y] = px(out.q, out.r);
          g.fillStyle = '#ffd166';
          g.font = `800 ${Math.round(size * 0.4)}px Arial, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(`OUT ${oi + 1}`, x, y - size * 1.1);
        }
      });

      design.tracks.forEach((t, i) => drawTrack(t, !sim && selected && selected.kind === 'track' && selected.index === i));
      design.glyphs.forEach((gl, i) => drawGlyph(gl, !sim && selected && selected.kind === 'glyph' && selected.index === i));

      const t = sim ? Math.min(1, anim) : 1;
      const arms = sim ? sim.arms : design.arms;
      const poses = arms.map((arm, i) => armPose(arm, i, t));
      const gripPoints = (arm, pose) =>
        PARTS[arm.type].grippers.map((off) => {
          const a = pose.angle + (off * Math.PI) / 3;
          return [pose.base[0] + Math.cos(a) * pose.len * SQ3 * size, pose.base[1] + Math.sin(a) * pose.len * SQ3 * size];
        });

      // Arm bodies under the atoms.
      arms.forEach((arm, i) => {
        const pose = poses[i];
        const color = ARM_COLORS[i % ARM_COLORS.length];
        const sel = !sim && selected && selected.kind === 'arm' && selected.index === i;
        const [bx, by] = pose.base;
        g.lineCap = 'round';
        for (const [gx, gy] of gripPoints(arm, pose)) {
          g.strokeStyle = '#2b3245';
          g.lineWidth = size * 0.26;
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(gx, gy);
          g.stroke();
          g.strokeStyle = color;
          g.lineWidth = size * (PARTS[arm.type].piston ? 0.17 : 0.1);
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(gx, gy);
          g.stroke();
        }
        g.fillStyle = '#1d2333';
        g.strokeStyle = sel ? '#ffffff' : color;
        g.lineWidth = sel ? 4 : 3;
        hexPath(bx, by, size * 0.52);
        g.fill();
        g.stroke();
        g.fillStyle = color;
        g.font = `800 ${Math.round(size * 0.46)}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(i + 1, bx, by + 1);
      });

      // Bonds and atoms.
      if (sim) {
        const pos = new Map();
        for (const a of sim.atoms.values()) pos.set(a.id, atomPos(a, t));
        g.strokeStyle = '#e9ecef';
        g.lineWidth = size * 0.18;
        g.lineCap = 'round';
        for (const k of sim.bonds) {
          const [a, b] = k.split(':').map(Number);
          const pa = pos.get(a);
          const pb = pos.get(b);
          if (!pa || !pb) continue;
          g.beginPath();
          g.moveTo(...pa);
          g.lineTo(...pb);
          g.stroke();
        }
        for (const a of sim.atoms.values()) {
          const p = pos.get(a.id);
          drawAtom(p[0], p[1], a.el, a.born && transition ? Math.min(1, t * 1.5) : 1);
        }
        if (transition) {
          for (const r of transition.removed) {
            const [x, y] = px(r.q, r.r);
            drawAtom(x, y, r.el, 1 - t, 1 + t * 0.4);
          }
          if (t < 1) {
            g.lineWidth = 3;
            g.strokeStyle = `rgba(255,255,255,${1 - t})`;
            for (const [q, r] of transition.flashes) {
              const [x, y] = px(q, r);
              hexPath(x, y, size * (0.7 + t * 0.4));
              g.stroke();
            }
          }
        }
      }

      // Grippers over the atoms.
      arms.forEach((arm, i) => {
        const color = ARM_COLORS[i % ARM_COLORS.length];
        gripPoints(arm, poses[i]).forEach(([gx, gy], gi) => {
          g.strokeStyle = color;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(gx, gy, size * 0.66, 0, Math.PI * 2);
          g.stroke();
          if (sim && arm.held[gi] != null) {
            g.fillStyle = `${color}33`;
            g.fill();
          }
        });
      });

      // Crash marker.
      if (sim && sim.crash) {
        const [x, y] = px(sim.crash.q, sim.crash.r);
        g.strokeStyle = '#ff4d4d';
        g.lineWidth = 4;
        g.beginPath();
        g.arc(x, y, size * 0.9 + Math.sin(performance.now() / 120) * 3, 0, Math.PI * 2);
        g.stroke();
      }
      // Placement and drag ghosts.
      if (!sim && hover && (placing || (drag && drag.moved))) {
        let cells = [hover];
        if (placing && PARTS[placing].kind === 'glyph') cells = glyphCells({ type: placing, q: hover[0], r: hover[1], o: 0 });
        g.globalAlpha = 0.45;
        g.fillStyle = placing === 'track' ? '#9aa7bd' : placing && PARTS[placing].kind === 'glyph' ? GLYPH_COLORS[placing] : '#ffd166';
        for (const [q, r] of cells) {
          const [x, y] = px(q, r);
          hexPath(x, y, size * 0.8);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    }

    // ================================================================ input
    let hover = null;
    let drag = null; // { part, start: [q, r], moved } or { track: true }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || sim) return;
        const c = toCell(e);
        if (!c) {
          selected = null;
          placing = null;
          trackDraft = null;
          return render();
        }
        if (placing === 'track') {
          canvas.setPointerCapture(e.pointerId);
          drag = { track: true };
          return trackPoint(c[0], c[1], true);
        }
        if (placing) return placeAt(c[0], c[1]);
        const part = partAt(c[0], c[1]);
        selected = part;
        if (!part || part.kind !== 'arm' || !cursor || cursor.arm !== part.index) cursor = null;
        if (part && part.kind !== 'track') {
          canvas.setPointerCapture(e.pointerId);
          drag = { part, start: c, moved: false };
        }
        render();
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        hover = toCell(e);
        if (!drag || !hover) return;
        if (drag.track) return trackPoint(hover[0], hover[1], false);
        if (hover[0] !== drag.start[0] || hover[1] !== drag.start[1]) drag.moved = true;
      },
      { signal },
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        const c = toCell(e);
        if (drag && drag.part && drag.moved && c) {
          const item = drag.part.kind === 'arm' ? design.arms[drag.part.index] : design.glyphs[drag.part.index];
          // Glyphs keep the offset of the cell you picked them up by.
          const off = sub(drag.start, [item.q, item.r]);
          const [q, r] = sub(c, off);
          movePart(drag.part, q, r);
        }
        drag = null;
      },
      { signal },
    );
    canvas.addEventListener('pointerleave', () => (hover = null), { signal });
    canvas.addEventListener(
      'contextmenu',
      (e) => {
        e.preventDefault();
        if (sim) return;
        const c = toCell(e);
        if (c) removePart(partAt(c[0], c[1]));
      },
      { signal },
    );

    // Ctrl shortcuts (the kit's keyboard helper leaves modified keys to the browser).
    window.addEventListener(
      'keydown',
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || overlay.visible) return;
        const k = event.code;
        let handled = true;
        if (k === 'KeyZ') event.shiftKey ? redo() : undo();
        else if (k === 'KeyY') redo();
        else if (k === 'Enter') finishNow();
        else if (k === 'KeyC' && cursor && !sim) {
          clipboard = design.arms[cursor.arm].prog.slice();
          flashMsg(`Copied arm ${cursor.arm + 1}’s program.`);
        } else if (k === 'KeyV' && cursor && !sim && clipboard) {
          const arm = design.arms[cursor.arm];
          const bad = clipboard.find((ins) => ins && validFor(arm, ins));
          if (bad) flashMsg(validFor(arm, bad));
          else {
            commit();
            arm.prog = clipboard.slice();
            saveDesign();
            render();
          }
        } else handled = false;
        if (handled) event.preventDefault();
      },
      { signal },
    );

    kit.keyboard(signal, (event) => {
      if (overlay.visible) return;
      const k = event.code;
      if (k === 'Escape') {
        if (sim) stopSim();
        else if (placing || selected || cursor || trackDraft != null) {
          placing = null;
          selected = null;
          cursor = null;
          trackDraft = null;
          render();
        } else showPuzzles();
        return;
      }
      if (k === 'Space') return toggleRun();
      if (cursor && !sim) {
        const arm = design.arms[cursor.arm];
        const letter = k.startsWith('Key') ? k.slice(3) : '';
        if (INSTR[letter]) return setInstr(letter);
        if (k === 'Insert') return shiftSteps(1);
        if (k === 'Delete' && event.shiftKey) return shiftSteps(-1);
        if (k === 'Backspace' || k === 'Delete') {
          if (arm.prog[cursor.step]) {
            commit();
            arm.prog[cursor.step] = '';
            saveDesign();
          }
          cursor = { arm: cursor.arm, step: Math.max(0, cursor.step - (k === 'Backspace' ? 1 : 0)) };
          return render();
        }
        if (k === 'ArrowRight') cursor = { arm: cursor.arm, step: Math.min(STEPS - 1, cursor.step + 1) };
        if (k === 'ArrowLeft') cursor = { arm: cursor.arm, step: Math.max(0, cursor.step - 1) };
        if (k === 'ArrowDown') cursor = { arm: Math.min(design.arms.length - 1, cursor.arm + 1), step: cursor.step };
        if (k === 'ArrowUp') cursor = { arm: Math.max(0, cursor.arm - 1), step: cursor.step };
        if (k.startsWith('Arrow')) return render();
      }
      if (k === 'KeyS') return event.shiftKey ? stepBack() : stepOnce();
      if (k === 'KeyH') return showHelp();
      if (selected && !sim) {
        if (k === 'KeyQ') rotateSelected(event.shiftKey ? -1 : 1);
        else if (k === 'BracketLeft') setLength(-1);
        else if (k === 'BracketRight') setLength(1);
        else if (k === 'Delete' || k === 'Backspace') removePart(selected);
      }
    });

    // ================================================================ loop
    let frame = 0;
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
        const extra = speed >= 16 ? 3 : 0; // several cycles per frame at top speed
        for (let i = 0; i <= extra && running && !sim.done && !sim.crash; i++) advance();
        if (extra) anim = 0.6;
        frame += 1;
        if (frame % 2 === 0 || !running) render();
      }
      draw();
    }).start();

    // ================================================================ start
    // Version 2 moved to a hex table: bests and designs from the square-grid version no longer apply.
    if (storage.get('version', 1) < 2) {
      for (const id of ['delivery', 'h2', 'water', 'peroxide', 'ammonia', 'methane']) {
        storage.remove(`best:${id}`);
        storage.remove(`sol:${id}`);
      }
      storage.remove('solved');
      storage.remove('last');
      storage.set('version', 2);
    }
    const lastId = storage.get('last', null);
    loadPuzzle(PUZZLES.find((p) => p.id === lastId) || PUZZLES[0]);
    showPuzzles();

    if (/[?&]debug\b/.test(location.search)) {
      window.__atomWorks = {
        PUZZLES,
        load(id, solution) {
          loadPuzzle(PUZZLES.find((p) => p.id === id));
          design = JSON.parse(JSON.stringify({ arms: [], glyphs: [], tracks: [], ...solution }));
          for (const arm of design.arms) arm.prog = Array.from({ length: STEPS }, (_, i) => arm.prog[i] || '');
          saveDesign();
          render();
        },
        get sim() {
          return sim;
        },
        get design() {
          return design;
        },
        run(maxCycles = 800) {
          startSim();
          while (!sim.done && !sim.crash && sim.cycle < maxCycles) cycle();
          return { done: sim.done, crash: sim.crash, cycle: sim.cycle, produced: sim.produced, area: sim.area.size, cost: costOf(design) };
        },
        /** Molecules after each of the first n cycles (* = held). For designing puzzles. */
        trace(n = 30) {
          startSim();
          const out = [];
          for (let i = 0; i < n && !sim.crash && !sim.done; i++) {
            cycle();
            const held = heldAtoms();
            const mols = molecules().map((m) => {
              const atoms = [...m].map((id) => sim.atoms.get(id)).map((a) => `${a.el}${a.q},${a.r}`);
              return `${[...m].some((id) => held.has(id)) ? '*' : ''}[${atoms.join(' ')}]`;
            });
            out.push(`${sim.cycle}: ${mols.join(' ')} made ${sim.produced.join('/')}`);
          }
          if (sim.crash) out.push(`CRASH ${sim.crash.text} at ${sim.crash.q},${sim.crash.r}`);
          return out;
        },
      };
    }
    return () => {
      if (window.__atomWorks) delete window.__atomWorks;
    };
  },
});
