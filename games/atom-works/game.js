// The Shipyards: set up robot arms and tools on a hexagonal deck, program each arm's looping
// timeline, and assemble the ships on the blueprints from the rooms that arrive.
//
// The game began as a chemistry set called Atom Works. Its id, the element codes (H, Fe…) and the
// part ids (bonder, charger…) are in people's saved designs and lab codes, so they stay. In the
// code an atom is a room, a molecule is a ship and a glyph is a tool. art.js does the drawing.
WorkGames.registerGame('atom-works', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/atom-works/style.css'), kit.script('games/atom-works/art.js')]);
    const art = WorkGames.shipyardArt;
    // The board draws with these fonts, so wait for them (they are inside the stylesheet).
    if (document.fonts) await Promise.race([document.fonts.load(`700 16px ${art.FONT}`), new Promise((done) => setTimeout(done, 800))]).catch(() => {});
    root.classList.add('aw-root');
    signal.addEventListener('abort', () => root.classList.remove('aw-root'));

    // ================================================================ hex geometry
    // Axial coordinates (q, r), pointy-top hexes. Directions run clockwise on screen.
    // Board size, timeline length and arm limit depend on the puzzle (the Random Lab is huge).
    let COLS = 13;
    let ROWS = 9;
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
    let STEPS = 30; // timeline length
    const MAX_LEN = 3;
    const CYCLE_LIMIT = 4000;
    const HISTORY_LIMIT = 600; // cycles kept for stepping back
    const { ARM_COLORS } = art;
    let MAX_ARMS = 10;
    const ELEMENTS = {
      H: { name: 'Node' },
      O: { name: 'Water tank' },
      C: { name: 'Habitat' },
      N: { name: 'Garden' },
      Z: { name: 'Empty hull' },
      S: { name: 'Cargo hold' },
      Fe: { name: 'Workshop' },
      Cu: { name: 'Laboratory' },
      Ag: { name: 'Observatory' },
      Au: { name: 'Command' },
      Sp: { name: 'Power cell' },
    };
    // Specialised rooms climb a ladder: an upgrade bay (with a power cell) or a merger (two of a kind) moves one rung up.
    const METALS = ['Fe', 'Cu', 'Ag', 'Au'];
    const nextMetal = (el) => (METALS.indexOf(el) >= 0 ? METALS[METALS.indexOf(el) + 1] : undefined);
    const PLAIN = ['H', 'O', 'C', 'N', 'S'];
    // Arms carry grippers at these direction offsets. Glyph cells are offsets before rotation.
    const PARTS = {
      arm: { name: 'Arm', cost: 20, kind: 'arm', grippers: [0], info: 'Rotates, grabs and drops. Set its length with [ and ].' },
      piston: { name: 'Piston', cost: 40, kind: 'arm', grippers: [0], piston: true, info: 'An arm that can also extend (E) and retract (C) while running.' },
      twin: { name: 'Twin Arm', cost: 30, kind: 'arm', grippers: [0, 3], info: 'Two grippers on opposite sides.' },
      tri: { name: 'Tri Arm', cost: 30, kind: 'arm', grippers: [0, 2, 4], info: 'Three grippers, 120° apart.' },
      hexa: { name: 'Hex Arm', cost: 30, kind: 'arm', grippers: [0, 1, 2, 3, 4, 5], info: 'A gripper on every side.' },
      track: { name: 'Track', cost: 5, kind: 'track', info: 'Drag across cells to lay track (5 per cell). Arms on it move with F and B. End next to the start for a loop.' },
      bonder: { name: 'Coupler', cost: 10, kind: 'glyph', cells: [[0, 0], [1, 0]], bonding: true, info: 'Joins two rooms that sit on it into one hull.' },
      tribonder: { name: 'Tri-Coupler', cost: 25, kind: 'glyph', cells: [[0, 0], [1, 0], [0, 1]], bonding: true, info: 'Joins every pair of the three rooms on its triangle.' },
      unbonder: { name: 'Splitter', cost: 10, kind: 'glyph', cells: [[0, 0], [1, 0]], info: 'Breaks the join between two rooms on it.' },
      disposal: { name: 'Airlock', cost: 10, kind: 'glyph', cells: [[0, 0]], info: 'Jettisons any ship dropped on it.' },
      duplicator: { name: 'Fitting Bay', cost: 20, kind: 'glyph', cells: [[0, 0], [1, 0]], info: 'Fits out an empty hull on the hollow end as a copy of the room on the solid end.' },
      charger: { name: 'Upgrade Bay', cost: 20, kind: 'glyph', cells: [[0, 0], [1, 0]], info: 'Uses up a loose power cell on the bolt end to raise the room on the chevron end one rung: workshop → laboratory → observatory → command.' },
      fuser: { name: 'Merger', cost: 25, kind: 'glyph', cells: [[0, 0], [1, 0], [0, 1]], info: 'Turns two loose, matching specialised rooms on the two small dots into one room of the next rung on the big dot.' },
      neutralizer: { name: 'Strip Bay', cost: 15, kind: 'glyph', cells: [[0, 0]], info: 'Strips a loose basic room (node, water tank, habitat, garden or cargo hold) back to an empty hull, ready for a fitting bay.' },
    };
    const INSTR = {
      R: { name: 'Rotate clockwise', cls: 'rot', tip: 'Swings the arm one 60° step clockwise around its base. Anything it holds swings with it.' },
      L: { name: 'Rotate counter-clockwise', cls: 'rot', tip: 'Swings the arm one 60° step counter-clockwise around its base. Anything it holds swings with it.' },
      E: { name: 'Extend', cls: 'len', tip: 'Pistons only. Pushes the gripper one cell further out (up to length 3), carrying whatever it holds.' },
      C: { name: 'Retract', cls: 'len', tip: 'Pistons only. Pulls the gripper one cell back in (down to length 1), carrying whatever it holds.' },
      G: { name: 'Grab', cls: 'grab', tip: 'Every gripper with a room under it grabs that room. The whole ship it belongs to moves along with the arm from now on.' },
      D: { name: 'Drop', cls: 'drop', tip: 'Lets go of everything. A dropped ship that exactly matches a blueprint is delivered at the end of the cycle.' },
      P: { name: 'Pivot clockwise', cls: 'pivot', tip: 'Turns the held ship 60° clockwise around the gripper. The arm itself doesn’t move.' },
      O: { name: 'Pivot counter-clockwise', cls: 'pivot', tip: 'Turns the held ship 60° counter-clockwise around the gripper. The arm itself doesn’t move.' },
      F: { name: 'Track forward', cls: 'track', tip: 'Moves the arm’s base one cell forward along its track (in the direction it was drawn). On a loop it wraps around.' },
      B: { name: 'Track back', cls: 'track', tip: 'Moves the arm’s base one cell back along its track.' },
      X: { name: 'Reset', cls: 'reset', tip: 'Drops everything, then undoes the arm’s moves since the start (or its last X) the shortest way, one move per cycle: rotation, length, then track. The extra cycles show faded after it. Put it at the end of a row so every loop starts from the same place.' },
      Y: { name: 'Repeat', cls: 'repeat', tip: 'Replays this arm’s instructions since the start (or its last X / Y), running on into the next slots, which show faded. Type Y several times in a row (Y Y Y) to repeat that many times.' },
      W: { name: 'Wait for a room', cls: 'wait', tip: 'This arm stays on this step until a loose (unheld) room is under one of its grippers. Other arms keep going. Use it before G to pick up rooms whenever they arrive.' },
      V: { name: 'Wait until taken', cls: 'wait', tip: 'This arm stays on this step until no loose room is under its grippers, e.g. until another arm has picked up what it dropped.' },
    };
    // The palette groups related instructions; a group opens with a click.
    const INSTR_GROUPS = [
      { id: 'rotate', name: 'Rotate', keys: ['R', 'L'] },
      { id: 'grab', name: 'Grab / drop', keys: ['G', 'D'] },
      { id: 'pivot', name: 'Pivot', keys: ['P', 'O'] },
      { id: 'piston', name: 'Extend', keys: ['E', 'C'] },
      { id: 'track', name: 'Track', keys: ['F', 'B'] },
      { id: 'flow', name: 'Flow', keys: ['X', 'Y', 'W', 'V'] },
    ];

    // Puzzle pieces: atoms are [dq, dr, element] offsets from (q, r); bonds index atoms.
    const single = (q, r, el, extra = {}) => ({ q, r, atoms: [[0, 0, el]], bonds: [], ...extra });
    const PUZZLES = [
      {
        id: 'delivery',
        name: 'First Delivery',
        text: 'Carry each node from the green pad to the gold blueprint. Try: place an arm, make it 2 long, point it at the pad, then type G R R R D L L L in its timeline.',
        inputs: [single(1, 4, 'H')],
        outputs: [{ ...single(5, 4, 'H'), count: 4 }],
        parts: ['arm'],
      },
      {
        id: 'h2',
        name: 'Docking Practice',
        text: 'Join two nodes into one hull. Rooms on both cells of a coupler at the end of a cycle get joined.',
        inputs: [single(1, 4, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'H'], [0, 1, 'H']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'bonder'],
      },
      {
        id: 'water',
        name: 'Water Shuttle',
        text: 'A water tank with a node at each end. Couplers may share a cell, so the tank can take both joins at once. A piston can push the result into place.',
        inputs: [single(1, 3, 'H'), single(7, 3, 'H'), single(4, 5, 'O')],
        outputs: [{ q: 3, r: 1, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]], count: 4 }],
        parts: ['arm', 'piston', 'bonder'],
      },
      {
        id: 'relay',
        name: 'Long Haul',
        text: 'The blueprint is far away. Lay a track and let an arm ride it (F and B), or hand rooms along a chain of arms. X walks an arm back home, one cell per cycle.',
        inputs: [single(0, 4, 'N')],
        outputs: [{ ...single(9, 4, 'N'), count: 4 }],
        parts: ['arm', 'piston', 'track'],
      },
      {
        id: 'ammonia',
        name: 'Greenhouse',
        text: 'A garden with three nodes. Hold the garden still and add nodes one at a time; pivot (P / O) turns a held ship around its gripper to free up a side.',
        inputs: [single(3, 6, 'N'), single(0, 6, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'N'], [1, 0, 'H'], [-1, 1, 'H'], [0, -1, 'H']], bonds: [[0, 1], [0, 2], [0, 3]], count: 3 }],
        parts: ['arm', 'piston', 'bonder', 'track'],
      },
      {
        id: 'split',
        name: 'Breaking Up',
        text: 'Nodes arrive already joined. Break each pair apart with a splitter and deliver the single nodes.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'H']], bonds: [[0, 1]] }],
        outputs: [{ ...single(4, 4, 'H'), count: 6 }],
        parts: ['arm', 'piston', 'twin', 'unbonder', 'bonder'],
      },
      {
        id: 'ozone',
        name: 'Reservoir',
        text: 'Three water tanks in a closed triangle, every pair joined. A tri-coupler joins all three pairs, and a closed triangle earns a dome.',
        inputs: [single(4, 6, 'O')],
        outputs: [{ q: 3, r: 3, atoms: [[0, 0, 'O'], [1, 0, 'O'], [0, 1, 'O']], bonds: [[0, 1], [1, 2], [0, 2]], count: 3 }],
        parts: ['arm', 'piston', 'tri', 'bonder', 'tribonder'],
      },
      {
        id: 'cleanup',
        name: 'Salvage Crew',
        text: 'Each shuttle that arrives has one water tank worth keeping. Split the nodes off and send them out of the airlock. Tools can share cells.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]] }],
        outputs: [{ ...single(4, 6, 'O'), count: 4 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'unbonder', 'disposal', 'track'],
      },
      {
        id: 'electrolysis',
        name: 'Stripped for Parts',
        text: 'Turn each shuttle into a joined pair of nodes and a separate water tank. Two products, each with its own blueprint.',
        inputs: [{ q: 1, r: 4, atoms: [[0, 0, 'H'], [1, 0, 'O'], [2, 0, 'H']], bonds: [[0, 1], [1, 2]] }],
        outputs: [
          { q: 6, r: 2, atoms: [[0, 0, 'H'], [0, 1, 'H']], bonds: [[0, 1]], count: 3 },
          { ...single(4, 6, 'O'), count: 3 },
        ],
        parts: ['arm', 'piston', 'twin', 'tri', 'bonder', 'unbonder', 'disposal', 'track'],
      },
      {
        id: 'copies',
        name: 'Copy Shop',
        text: 'Only one habitat ever arrives. Park it on the solid end of a fitting bay, then fit out the empty hulls as habitats.',
        inputs: [single(3, 2, 'C', { once: true }), single(5, 5, 'Z')],
        outputs: [{ q: 7, r: 1, atoms: [[0, 0, 'C'], [0, 1, 'C']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'duplicator', 'track'],
      },
      {
        id: 'methane',
        name: 'Crossroads',
        text: 'A habitat with four nodes. Mind which way each one faces.',
        inputs: [single(3, 6, 'C'), single(0, 6, 'H')],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'C'], [-1, 1, 'H'], [-1, 0, 'H'], [1, -1, 'H'], [1, 0, 'H']], bonds: [[0, 1], [0, 2], [0, 3], [0, 4]], count: 3 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'hexa', 'bonder', 'tribonder', 'track'],
      },
      {
        id: 'ring',
        name: 'Ring Station',
        text: 'Six habitats joined in a closed ring. A hex arm can hold a whole ring at once.',
        inputs: [single(2, 4, 'C')],
        outputs: [{ q: 8, r: 2, atoms: [[1, 0, 'C'], [0, 1, 'C'], [-1, 1, 'C'], [-1, 0, 'C'], [0, -1, 'C'], [1, -1, 'C']], bonds: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], count: 2 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'hexa', 'bonder', 'tribonder', 'unbonder', 'track'],
      },
      {
        id: 'so2',
        name: 'Boomerang',
        text: 'Cargo holds arrive: a new room. Build a bent freighter with a water tank at each end: hold the cargo, add a tank, pivot, add another.',
        inputs: [{ q: 5, r: 5, atoms: [[0, 0, 'S']], bonds: [] }, { q: 2, r: 5, atoms: [[0, 0, 'O']], bonds: [] }],
        outputs: [{ q: 9, r: 1, atoms: [[0, 0, 'S'], [0, 1, 'O'], [1, -1, 'O']], bonds: [[0, 1], [0, 2]], count: 4 }],
        parts: ['arm', 'piston', 'bonder', 'track'],
      },
      {
        id: 'handoff',
        name: 'Hand to Hand',
        text: 'No track this time. Pass each garden down a line of arms. W (wait for a room) and V (wait until it’s taken) keep them in step without counting cycles.',
        inputs: [{ q: 0, r: 4, atoms: [[0, 0, 'N']], bonds: [] }],
        outputs: [{ q: 10, r: 4, atoms: [[0, 0, 'N']], bonds: [], count: 4 }],
        parts: ['arm'],
      },
      {
        id: 'spark',
        name: 'Power Up',
        text: 'Specialised rooms climb a ladder: workshop → laboratory → observatory → command. Put a workshop on the chevron end of an upgrade bay and a loose power cell on the bolt end, and the cell turns it into a laboratory.',
        inputs: [{ q: 2, r: 4, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 2, r: 6, atoms: [[0, 0, 'Sp']], bonds: [] }],
        outputs: [{ q: 4, r: 3, atoms: [[0, 0, 'Cu']], bonds: [], count: 4 }],
        parts: ['arm', 'piston', 'charger'],
      },
      {
        id: 'fusion',
        name: 'Two Into One',
        text: 'No power cells here. A merger turns two loose workshops into one laboratory on its third cell. Something has to fetch the laboratory whenever it appears.',
        inputs: [{ q: 2, r: 4, atoms: [[0, 0, 'Fe']], bonds: [] }],
        outputs: [{ q: 7, r: 2, atoms: [[0, 0, 'Cu']], bonds: [], count: 3 }],
        parts: ['arm', 'piston', 'fuser'],
      },
      {
        id: 'silver',
        name: 'Stargazer',
        text: 'Two power cells, two rungs: workshop to laboratory to observatory. A room stays on the upgrade bay while it’s held.',
        inputs: [{ q: 6, r: 3, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 6, r: 5, atoms: [[0, 0, 'Sp']], bonds: [] }],
        outputs: [{ q: 8, r: 2, atoms: [[0, 0, 'Ag']], bonds: [], count: 3 }],
        parts: ['arm', 'piston', 'charger', 'fuser'],
      },
      {
        id: 'neutral',
        name: 'Clean Slate',
        text: 'Only one garden ever arrives, but nodes keep coming. A strip bay turns a loose node into an empty hull; a fitting bay can then copy the garden onto it. Tools can share a cell.',
        inputs: [{ q: 5, r: 3, atoms: [[0, 0, 'N']], bonds: [], once: true }, { q: 7, r: 6, atoms: [[0, 0, 'H']], bonds: [] }],
        outputs: [{ q: 9, r: 2, atoms: [[0, 0, 'N'], [0, 1, 'N']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'duplicator', 'neutralizer', 'track'],
      },
      {
        id: 'patina',
        name: 'Research Vessel',
        text: 'A laboratory joined to a water tank. The upgrade bay works on a room even while it’s joined or held.',
        inputs: [{ q: 3, r: 5, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 3, r: 7, atoms: [[0, 0, 'Sp']], bonds: [] }, { q: 8, r: 5, atoms: [[0, 0, 'O']], bonds: [] }],
        outputs: [{ q: 5, r: 4, atoms: [[0, 0, 'Cu'], [1, -1, 'O']], bonds: [[0, 1]], count: 4 }],
        parts: ['arm', 'piston', 'bonder', 'charger', 'fuser', 'track'],
      },
      {
        id: 'chain',
        name: 'Long Ship',
        text: 'Four habitats in a straight line. Build it one room at a time on a conveyor. Repeat (Y) saves typing the same steps over and over.',
        inputs: [{ q: 4, r: 5, atoms: [[0, 0, 'C']], bonds: [] }],
        outputs: [{ q: 6, r: 4, atoms: [[0, 0, 'C'], [1, 0, 'C'], [2, 0, 'C'], [3, 0, 'C']], bonds: [[0, 1], [1, 2], [2, 3]], count: 3 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'track'],
      },
      {
        id: 'gold',
        name: 'Command Post',
        text: 'All the way to the top: workshop to command. That’s three rungs.',
        inputs: [{ q: 7, r: 5, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 7, r: 7, atoms: [[0, 0, 'Sp']], bonds: [] }],
        outputs: [{ q: 9, r: 4, atoms: [[0, 0, 'Au']], bonds: [], count: 2 }],
        parts: ['arm', 'piston', 'charger', 'fuser', 'track'],
      },
      {
        id: 'pyrite',
        name: 'Repair Barge',
        text: 'A workshop with a cargo hold at each end.',
        inputs: [{ q: 3, r: 5, atoms: [[0, 0, 'S']], bonds: [] }, { q: 9, r: 5, atoms: [[0, 0, 'S']], bonds: [] }, { q: 6, r: 7, atoms: [[0, 0, 'Fe']], bonds: [] }],
        outputs: [{ q: 5, r: 3, atoms: [[0, 0, 'S'], [1, 0, 'Fe'], [2, 0, 'S']], bonds: [[0, 1], [1, 2]], count: 4 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'tribonder', 'track'],
      },
      {
        id: 'wire',
        name: 'Triple Lab',
        text: 'Three laboratories in a line, made from workshops on the way. Upgrade each one as it joins the ship.',
        inputs: [{ q: 4, r: 5, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 3, r: 4, atoms: [[0, 0, 'Sp']], bonds: [] }],
        outputs: [{ q: 6, r: 4, atoms: [[0, 0, 'Cu'], [1, 0, 'Cu'], [2, 0, 'Cu']], bonds: [[0, 1], [1, 2]], count: 3 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'charger', 'fuser', 'track'],
      },
      {
        id: 'brass',
        name: 'Twin Labs',
        text: 'A joined pair of laboratories, from nothing but workshops. Merge, fetch, merge again, join.',
        inputs: [{ q: 2, r: 6, atoms: [[0, 0, 'Fe']], bonds: [] }],
        outputs: [{ q: 7, r: 5, atoms: [[0, 0, 'Cu'], [-1, 1, 'Cu']], bonds: [[0, 1]], count: 2 }],
        parts: ['arm', 'piston', 'twin', 'bonder', 'charger', 'fuser', 'track'],
      },
      {
        id: 'standard',
        name: 'Flagship',
        text: 'The finale: a command room joined to a cargo hold. Turn a workshop into command with three power cells, and join the cargo on along the way.',
        inputs: [{ q: 5, r: 4, atoms: [[0, 0, 'Fe']], bonds: [] }, { q: 5, r: 6, atoms: [[0, 0, 'Sp']], bonds: [] }, { q: 10, r: 4, atoms: [[0, 0, 'S']], bonds: [] }],
        outputs: [{ q: 7, r: 3, atoms: [[0, 0, 'Au'], [1, -1, 'S']], bonds: [[0, 1]], count: 2 }],
        parts: ['arm', 'piston', 'twin', 'tri', 'hexa', 'track', 'bonder', 'tribonder', 'unbonder', 'disposal', 'duplicator', 'charger', 'fuser', 'neutralizer'],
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
    const usedLength = (ops) => ops.reduce((last, ins, i) => (ins ? i + 1 : last), 0);

    /** What expanding a reset needs to know about an arm. Without one, a plain arm off track. */
    function armContext(a) {
      const ti = a ? trackAt(a.q, a.r) : -1;
      const t = ti >= 0 ? design.tracks[ti] : null;
      return {
        piston: !!(a && PARTS[a.type].piston),
        len: a ? a.len : 1,
        track: t ? { length: t.cells.length, loop: isLoop(t) } : null,
        tpos: t ? t.cells.findIndex(([q, r]) => q === a.q && r === a.r) : -1,
      };
    }

    /**
     * The moves that undo ops[from..to): the shortest way back to the rotation, length and
     * track spot the arm had at `from`. Moves that would do nothing (past a track end, beyond
     * the piston's reach) are skipped, exactly as the simulation skips them.
     */
    function undoMoves(ops, from, to, ctx) {
      let turn = 0;
      let len = ctx.len;
      let tpos = ctx.tpos;
      const n = ctx.track ? ctx.track.length : 0;
      for (let k = from; k < to; k++) {
        const ins = ops[k];
        if (ins === 'R') turn = (turn + 1) % 6;
        else if (ins === 'L') turn = (turn + 5) % 6;
        else if ((ins === 'E' || ins === 'C') && ctx.piston) {
          const next = len + (ins === 'E' ? 1 : -1);
          if (next >= 1 && next <= MAX_LEN) len = next;
        } else if ((ins === 'F' || ins === 'B') && ctx.track) {
          let next = tpos + (ins === 'F' ? 1 : -1);
          if (ctx.track.loop) next = (next + n) % n;
          if (next >= 0 && next < n) tpos = next;
        }
      }
      const out = [];
      const repeat = (letter, times) => {
        for (let k = 0; k < times; k++) out.push(letter);
      };
      repeat(turn <= 3 ? 'L' : 'R', turn <= 3 ? turn : 6 - turn);
      repeat(len > ctx.len ? 'C' : 'E', Math.abs(len - ctx.len));
      let back = tpos - ctx.tpos; // track cells to go back
      if (ctx.track && ctx.track.loop) {
        back = ((back % n) + n) % n;
        if (back > n / 2) back -= n;
      }
      repeat(back > 0 ? 'B' : 'F', Math.abs(back));
      return out;
    }

    /**
     * Expand repeats and resets.
     * Y replays the instructions since the start of the program (or the last X or Y), beginning
     * in its own slot and running on into the slots after it.
     * X drops everything, then undoes the arm's moves since the start (or the last X), one move
     * per cycle: the first in its own slot, the rest in the slots after it.
     * Expanded slots show faded; a real instruction placed under them is a conflict.
     */
    function expandProgram(prog, ctx = armContext(null)) {
      const ops = prog.slice();
      const ghost = new Set();
      const resetGhost = new Set();
      const resetMove = new Map(); // X slot -> the undo move made in that same cycle
      let problem = null;
      let segStart = 0;
      let resetStart = 0;
      let lastBlock = null;
      const fill = (i, list) => {
        list.forEach((ins, k) => {
          const j = i + k;
          if (prog[j] && !problem) problem = { step: j, text: `Step ${j + 1} is underneath the reset at step ${i}. Clear it or move the reset.` };
          ops[j] = ins;
          ghost.add(j);
          resetGhost.add(j);
        });
      };
      for (let i = 0; i < ops.length; i++) {
        const ins = ops[i];
        if (ins === 'Y' && !ghost.has(i)) {
          let first = segStart;
          while (first < i && !ops[first]) first++;
          // A repeat straight after another repeat plays the same block again.
          const block = first < i ? ops.slice(first, i) : lastBlock || [];
          lastBlock = block;
          if (!block.length) {
            problem = problem || { step: i, text: `Nothing to repeat before step ${i + 1}.` };
            ops[i] = '';
            continue;
          }
          // Y Y Y typed together means "three more times".
          let times = 1;
          while (prog[i + times] === 'Y') times++;
          const total = block.length * times;
          for (let k = 0; k < total; k++) {
            const j = i + k;
            const typedY = k < times;
            if (!typedY && ops[j] && !problem) problem = { step: j, text: `Step ${j + 1} is underneath the repeat at step ${i + 1}. Clear it or move the repeat.` };
            ops[j] = block[k % block.length];
            ghost.add(j);
          }
          segStart = i + total;
          i = segStart - 1;
        } else if (ins === 'X' && !ghost.has(i)) {
          const undo = undoMoves(ops, resetStart, i, ctx);
          if (undo.length) resetMove.set(i, undo[0]);
          fill(i + 1, undo.slice(1));
          segStart = resetStart = i + Math.max(1, undo.length);
          lastBlock = null;
          i = segStart - 1;
        }
      }
      return { ops, ghost, resetGhost, resetMove, problem };
    }
    const periodOf = (arms) => Math.max(1, ...arms.map((a) => usedLength(expandProgram(a.prog, armContext(a)).ops)));
    const costOf = (d) =>
      d.arms.reduce((s, a) => s + PARTS[a.type].cost, 0) +
      d.glyphs.reduce((s, gl) => s + PARTS[gl.type].cost, 0) +
      d.tracks.reduce((s, t) => s + t.cells.length * PARTS.track.cost, 0);
    const isLoop = (t) => t.cells.length >= 3 && hexDist(t.cells[0], t.cells[t.cells.length - 1]) === 1;
    const trackAt = (q, r) => design.tracks.findIndex((t) => t.cells.some(([tq, tr]) => tq === q && tr === r));

    // ================================================================ solution slots
    // Each puzzle keeps several designs, for example a fast one and a cheap one.
    // storage slots:<puzzle id> = { active, seq, list: [{ id, name, design, score }] }
    // score is that design's last solve: { cycles, cost, area, hash } (hash = the design then).
    const MAX_SLOTS = 12;
    const NAME_MAX = 28;
    let slots = { active: 0, seq: 2, list: [] };
    const slotUndo = new Map(); // slot id → { undo, redo }, kept while the puzzle stays open
    const emptyDesign = () => ({ arms: [], glyphs: [], tracks: [] });
    const activeSlot = () => slots.list[slots.active];

    function readSlots(p) {
      const s = storage.get(`slots:${p.id}`, null) || {};
      let list = Array.isArray(s.list) ? s.list.filter((x) => x && typeof x === 'object').slice(0, MAX_SLOTS) : [];
      if (!list.length) {
        // Before slots, each puzzle kept one design under sol:<id>. It becomes the first slot.
        const old = storage.get(`sol:${p.id}`, null);
        list = [{ id: 1, name: 'Design 1', design: old, score: null }];
        if (old) {
          storage.set(`slots:${p.id}`, { active: 0, seq: 2, list });
          storage.remove(`sol:${p.id}`);
        }
      }
      let seq = Math.max(1, Number(s.seq) || 1);
      for (const x of list) {
        if (!Number.isInteger(x.id)) x.id = seq;
        seq = Math.max(seq, x.id + 1);
        x.name = String(x.name || 'Design').slice(0, NAME_MAX);
        if (!x.score || typeof x.score !== 'object') x.score = null;
      }
      return { active: Math.min(list.length - 1, Math.max(0, Number(s.active) | 0)), seq, list };
    }

    const saveSlots = () => storage.set(`slots:${puzzle.id}`, slots);
    function saveDesign() {
      activeSlot().design = design;
      saveSlots();
    }

    /** A saved design made safe for the current puzzle: full-length programs, nothing on inputs or outputs. */
    function normalizeDesign(saved) {
      const d = saved && typeof saved === 'object' && Array.isArray(saved.arms) ? saved : emptyDesign();
      if (!Array.isArray(d.glyphs)) d.glyphs = [];
      if (!Array.isArray(d.tracks)) d.tracks = [];
      for (const arm of d.arms) arm.prog = Array.from({ length: STEPS }, (_, i) => (arm.prog && arm.prog[i]) || '');
      // Drop anything a changed puzzle layout has made invalid.
      const reserved = reservedCells();
      const clear = (cells) => cells.every(([q, r]) => inBoard(q, r) && !reserved.has(key(q, r)));
      d.arms = d.arms.filter((a) => PARTS[a.type] && clear([[a.q, a.r]]));
      d.glyphs = d.glyphs.filter((gl) => PARTS[gl.type] && clear(glyphCells(gl)));
      d.tracks = d.tracks.filter((t) => Array.isArray(t.cells) && clear(t.cells));
      return d;
    }

    /** Make the active slot's design the live one, with its own undo history. */
    function openSlot() {
      const slot = activeSlot();
      design = normalizeDesign(slot.design);
      slot.design = design;
      const memo = slotUndo.get(slot.id);
      undoStack = memo ? memo.undo : [];
      redoStack = memo ? memo.redo : [];
      selected = null;
      placing = null;
      cursor = null;
      trackDraft = null;
    }

    function switchSlot(i) {
      if (i === slots.active || !slots.list[i]) return;
      if (sim) stopSim();
      slotUndo.set(activeSlot().id, { undo: undoStack, redo: redoStack });
      slots.active = i;
      openSlot();
      saveSlots();
      renderSlots();
      render();
    }

    function addSlot(copy) {
      if (slots.list.length >= MAX_SLOTS) return flashMsg(`A puzzle keeps at most ${MAX_SLOTS} designs. Delete one first.`);
      const from = activeSlot();
      const names = new Set(slots.list.map((x) => x.name));
      let name = copy ? `${from.name} copy`.slice(0, NAME_MAX) : '';
      for (let n = 1; !name || names.has(name); n++) name = copy ? `${from.name.slice(0, NAME_MAX - 8)} copy ${n + 1}` : `Design ${n}`;
      const slot = { id: slots.seq++, name, design: copy ? JSON.parse(JSON.stringify(design)) : emptyDesign(), score: copy && from.score ? { ...from.score } : null };
      slots.list.splice(slots.active + 1, 0, slot);
      switchSlot(slots.active + 1);
      flashMsg(copy ? `Copied to “${name}”.` : `Started “${name}”. Your other designs are in the list.`);
    }

    function renameSlot() {
      const slot = activeSlot();
      const input = h('input', { class: 'aw-slotname', type: 'text', maxlength: String(NAME_MAX), 'aria-label': 'Design name' });
      input.value = slot.name;
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        const name = input.value.trim().slice(0, NAME_MAX);
        if (keep && name && name !== slot.name) {
          slot.name = name;
          saveSlots();
        }
        renderSlots();
      };
      input.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Enter') finish(true);
          else if (e.key === 'Escape') finish(false);
        },
        { signal },
      );
      input.addEventListener('blur', () => finish(true), { signal });
      slotBox.replaceChildren(input);
      input.focus();
      input.select();
    }

    function deleteSlot() {
      if (slots.list.length < 2) return flashMsg('This is your only design. Use Clear to empty it.');
      const slot = activeSlot();
      running = false;
      overlay.show({
        title: `Delete “${slot.name}”?`,
        text: 'The design is removed for good. Undo can’t bring it back.',
        buttons: [
          { label: 'Keep it', primary: true, onClick: () => overlay.hide() },
          { label: 'Delete', onClick: () => (overlay.hide(), removeSlot(slot.id)) },
        ],
      });
    }

    function removeSlot(id) {
      const i = slots.list.findIndex((x) => x.id === id);
      if (i < 0 || slots.list.length < 2) return;
      if (sim) stopSim();
      const [gone] = slots.list.splice(i, 1);
      slotUndo.delete(id);
      slots.active = Math.min(i, slots.list.length - 1);
      openSlot();
      saveSlots();
      renderSlots();
      render();
      flashMsg(`Deleted “${gone.name}”.`);
    }

    /** Short fingerprint of a design, to tell whether a slot's score still matches it. */
    function designHash(d) {
      const text = JSON.stringify(d);
      let x = 2166136261;
      for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 16777619);
      return (x >>> 0).toString(36);
    }

    const scoreText = (sc) => `${sc.cycles} cycles · ${sc.cost} cost · ${sc.area} area`;

    function renderSlots() {
      const select = h(
        'select',
        { class: 'aw-slots', 'aria-label': 'Saved designs for this puzzle', title: 'Saved designs for this puzzle', onchange: (e) => switchSlot(Number(e.target.value)) },
        slots.list.map((x, i) => h('option', { value: String(i) }, `${x.name}${x.score ? ` · ${x.score.cycles} cyc` : ''}`)),
      );
      select.value = String(slots.active);
      slotBox.replaceChildren(select);
      slotDelBtn.disabled = slots.list.length < 2;
      slotNewBtn.disabled = slotCopyBtn.disabled = slots.list.length >= MAX_SLOTS;
      renderSlotHint();
    }

    function renderSlotHint() {
      const slot = activeSlot();
      const sc = slot && slot.score;
      slotHint.textContent = !sc ? 'Not solved with this design yet.' : sc.hash === designHash(design) ? `Solved: ${scoreText(sc)}` : `Changed since it solved (${scoreText(sc)})`;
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
    /** Why the machine can't start (a repeat conflict), or ''. */
    function programProblem() {
      for (let i = 0; i < design.arms.length; i++) {
        const { problem } = expandProgram(design.arms[i].prog, armContext(design.arms[i]));
        if (problem) return `Arm ${i + 1}: ${problem.text}`;
      }
      return '';
    }

    function startSim() {
      const problem = programProblem();
      if (problem) {
        flashMsg(problem);
        return false;
      }
      sim = {
        arms: design.arms.map((a) => {
          const ti = trackAt(a.q, a.r);
          const tpos = ti >= 0 ? design.tracks[ti].cells.findIndex(([q, r]) => q === a.q && r === a.r) : -1;
          const { ops, resetMove } = expandProgram(a.prog, armContext(a));
          return { type: a.type, ops, resetMove, pc: 0, waiting: false, ins: '', q: a.q, r: a.r, dir: a.dir, len: a.len, track: ti, tpos, held: PARTS[a.type].grippers.map(() => null) };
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
        stuck: 0,
      };
      for (const gl of sim.glyphs) for (const [q, r] of gl.cells) sim.area.add(key(q, r));
      for (const t of sim.tracks) for (const [q, r] of t.cells) sim.area.add(key(q, r));
      spawnInputs();
      touchArea();
      history = [];
      transition = null;
      grow.clear();
      anim = 1;
      message = '';
      msgTimer = 0;
      return true;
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
      // Every arm has its own program counter. Without waits they all move in step.
      // joined / split: links made or broken, was: what a changed room used to be. All of them happen
      // at the end of the cycle, so the board shows them only once the arms have finished moving.
      const tr = { arms: [], moves: new Map(), removed: [], pcs: sim.arms.map((a) => a.pc), flashes: [], joined: [], split: [], was: new Map() };
      const change = (a, el) => {
        if (!tr.was.has(a.id)) tr.was.set(a.id, a.el);
        a.el = el;
      };
      for (const a of sim.atoms.values()) a.born = false;

      // 0. Waits: W needs a loose (unheld) atom under a gripper, V needs none.
      // A waiting arm does nothing this cycle and stays on the same step.
      const heldBefore = heldAtoms();
      for (const arm of sim.arms) {
        const ins = arm.ops[arm.pc] || '';
        arm.waiting = false;
        arm.ins = ins;
        if (ins === 'W' || ins === 'V') {
          const spots = armGrippers(arm).map(([q, r]) => atomAt(q, r));
          const loose = spots.some((a) => a && !heldBefore.has(a.id));
          const ok = ins === 'W' ? loose : !loose;
          arm.waiting = !ok;
          arm.ins = '';
        }
      }

      // 1. Grabs and drops.
      for (const arm of sim.arms) {
        const ins = arm.ins;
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
        // A reset's own slot makes the first of its undo moves.
        const ins = arm.ins === 'X' ? arm.resetMove.get(arm.pc) || '' : arm.ins;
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
      const moves = (ai) => !!plans[ai].plan;
      for (const [id, list] of holders) {
        const arms = [...new Set(list.map((x) => x.arm))];
        const atom = sim.atoms.get(id);
        if (arms.length > 1 && arms.some(moves)) {
          finishTr(tr, plans);
          crash('A ship was pulled by two arms at once', atom.q, atom.r);
          return tr;
        }
        const plan = plans[arms[0]].plan;
        if (list.length > 1 && plan && plan.kind === 'pivot') {
          finishTr(tr, plans);
          crash('A ship can’t pivot around two grippers', atom.q, atom.r);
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
        {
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
              if (plan.kind !== 'lin') atom.turn = ((atom.turn || 0) + plan.sign + 6) % 6;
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
          crash('A room left the deck', q, r);
          return tr;
        }
      }

      // 4. Collisions.
      const at = new Map();
      for (const a of sim.atoms.values()) {
        const k = key(a.q, a.r);
        if (at.has(k)) {
          crash('Two rooms collided', a.q, a.r);
          return tr;
        }
        at.set(k, a);
      }
      const atomOn = ([q, r]) => at.get(key(q, r));
      const held = heldAtoms();

      // 5. Glyphs, in this order: neutralizers, duplicators, chargers, fusers, bonders, unbonders, disposal.
      const lone = (a) => moleculeOf(a.id).size === 1;
      for (const gl of sim.glyphs) {
        if (gl.type !== 'neutralizer') continue;
        const a = atomOn(gl.cells[0]);
        if (a && !held.has(a.id) && PLAIN.includes(a.el)) {
          change(a, 'Z');
          tr.flashes.push(gl.cells[0]);
        }
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'duplicator') continue;
        const src = atomOn(gl.cells[0]);
        const dst = atomOn(gl.cells[1]);
        if (src && dst && dst.el === 'Z' && src.el !== 'Z') {
          change(dst, src.el);
          tr.flashes.push(gl.cells[1]);
        }
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'charger') continue;
        const metal = atomOn(gl.cells[0]);
        const spark = atomOn(gl.cells[1]);
        if (!metal || !spark || spark.el !== 'Sp' || held.has(spark.id) || !lone(spark) || !nextMetal(metal.el)) continue;
        removeMolecule(new Set([spark.id]), tr, 'used');
        at.delete(key(...gl.cells[1]));
        change(metal, nextMetal(metal.el));
        tr.flashes.push(gl.cells[0], gl.cells[1]);
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'fuser') continue;
        const a = atomOn(gl.cells[0]);
        const b = atomOn(gl.cells[1]);
        const outCell = gl.cells[2];
        if (!a || !b || a.el !== b.el || !nextMetal(a.el) || atomOn(outCell)) continue;
        if (held.has(a.id) || held.has(b.id) || !lone(a) || !lone(b)) continue;
        const el = nextMetal(a.el);
        for (const x of [a, b]) removeMolecule(new Set([x.id]), tr, 'used');
        at.delete(key(...gl.cells[0]));
        at.delete(key(...gl.cells[1]));
        const id = sim.nextId++;
        const made = { id, el, q: outCell[0], r: outCell[1], born: true };
        sim.atoms.set(id, made);
        at.set(key(...outCell), made);
        tr.flashes.push(...gl.cells);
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
            tr.joined.push(k);
            tr.flashes.push(gl.cells[i], gl.cells[j]);
          }
        }
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'unbonder') continue;
        const a = atomOn(gl.cells[0]);
        const b = atomOn(gl.cells[1]);
        if (a && b && sim.bonds.delete(bondKey(a.id, b.id))) {
          tr.split.push(bondKey(a.id, b.id));
          tr.flashes.push(gl.cells[0], gl.cells[1]);
        }
      }
      for (const gl of sim.glyphs) {
        if (gl.type !== 'disposal') continue;
        const a = atomOn(gl.cells[0]);
        if (!a || held.has(a.id) || !sim.atoms.has(a.id)) continue;
        removeMolecule(moleculeOf(a.id), tr, 'waste');
        tr.flashes.push(gl.cells[0]);
      }

      // 6. Outputs.
      for (const mol of molecules()) {
        if ([...mol].some((id) => held.has(id))) continue;
        const oi = puzzle.outputs.findIndex((out) => matches(mol, out));
        if (oi < 0) continue;
        removeMolecule(mol, tr, 'launched');
        sim.produced[oi] += 1;
      }

      // 7. Inputs refill, and each arm that isn't waiting moves on to its next step.
      spawnInputs();
      sim.cycle += 1;
      for (const arm of sim.arms) if (!arm.waiting) arm.pc = (arm.pc + 1) % sim.period;
      if (sim.arms.length && sim.arms.every((arm) => arm.waiting)) {
        sim.stuck += 1;
        if (sim.stuck >= 3) {
          const arm = sim.arms[0];
          crash('Every arm is waiting, so the yard is stuck', arm.q, arm.r);
          return tr;
        }
      } else sim.stuck = 0;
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

    /** Take a ship off the board. how: 'launched' (delivered), 'waste' or 'used'; it decides how it leaves. */
    function removeMolecule(mol, tr, how) {
      const gone = { how, atoms: [], bonds: [] };
      for (const id of mol) {
        const a = sim.atoms.get(id);
        if (!a) continue;
        gone.atoms.push({ ...a });
        sim.atoms.delete(id);
      }
      for (const k of [...sim.bonds]) {
        if (!k.split(':').some((id) => mol.has(Number(id)))) continue;
        gone.bonds.push(k);
        sim.bonds.delete(k);
      }
      tr.removed.push(gone);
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
    let g = canvas.getContext('2d'); // swapped for an offscreen one while recording a GIF
    const titleEl = h('h2', { class: 'aw-title' });
    const textEl = h('p', { class: 'aw-text' });
    const goalEl = h('div', { class: 'aw-goal' });
    const legendEl = h('div', { class: 'aw-legend' });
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
    const slotBox = h('div', { class: 'aw-slotbox' });
    const slotHint = h('p', { class: 'aw-hint aw-slothint' });
    const slotNewBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => addSlot(false), title: 'Start another, empty design for this puzzle' }, 'New');
    const slotCopyBtn = h('button', { class: 'aw-ctrl', type: 'button', onclick: () => addSlot(true), title: 'Copy this design into a new slot, to try a variation' }, 'Copy');
    const slotDelBtn = h('button', { class: 'aw-ctrl aw-ctrl--danger', type: 'button', onclick: () => deleteSlot(), title: 'Delete this design (asks first)' }, 'Delete');
    const gifBtn = h('button', { class: 'aw-ctrl aw-ctrl--gif', type: 'button', onclick: () => makeGif(), title: 'Replay this design from the start and save it as an animated GIF' }, 'GIF');
    const side = h(
      'aside',
      { class: 'aw-side' },
      titleEl,
      textEl,
      goalEl,
      legendEl,
      h('h3', { class: 'aw-sub' }, 'Parts'),
      partsEl,
      selPanel,
      h('div', { class: 'aw-runrow' }, runBtn),
      h('div', { class: 'aw-ctrls' }, backBtn, stepBtn, finishBtn, resetBtn, speedBtn),
      statusEl,
      h('h3', { class: 'aw-sub' }, 'Designs'),
      h('div', { class: 'aw-slotrow' }, slotBox, gifBtn),
      h(
        'div',
        { class: 'aw-ctrls aw-ctrls--tight' },
        slotNewBtn,
        slotCopyBtn,
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => renameSlot(), title: 'Rename this design' }, 'Rename'),
        slotDelBtn,
      ),
      slotHint,
      h(
        'div',
        { class: 'aw-ctrls' },
        undoBtn,
        redoBtn,
        clearBtn,
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showPuzzles() }, 'Puzzles'),
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showLog(), title: 'Every ship you’ve built' }, 'Ship log'),
        h('button', { class: 'aw-ctrl', type: 'button', onclick: () => showHelp(), title: 'Controls (H)' }, 'Help'),
      ),
    );
    const paletteGroups = h('div', { class: 'aw-groups' });
    const paletteHint = h('span', { class: 'aw-palette__hint' });
    const palette = h(
      'div',
      { class: 'aw-palette' },
      paletteGroups,
      h(
        'div',
        { class: 'aw-groups' },
        h('button', { class: 'aw-ins aw-ins--clear', type: 'button', title: 'Clear the cell at the cursor (Backspace)', onclick: () => setInstr('') }, '⌫'),
        h('button', { class: 'aw-ins aw-ins--edit', type: 'button', title: 'Insert an empty step at the cursor, pushing the rest right (Insert)', onclick: () => shiftSteps(1) }, '+step'),
        h('button', { class: 'aw-ins aw-ins--edit', type: 'button', title: 'Remove the step at the cursor, pulling the rest left (Shift+Delete)', onclick: () => shiftSteps(-1) }, '−step'),
      ),
      paletteHint,
    );
    let openGroups = new Set(storage.get('paletteOpen', ['rotate', 'grab']));
    let paletteSig = '';

    /** The arm whose instructions the palette offers: the timeline cursor's, or the selected arm. */
    function paletteArm() {
      if (cursor && design.arms[cursor.arm]) return design.arms[cursor.arm];
      if (selected && selected.kind === 'arm') return design.arms[selected.index];
      return null;
    }
    function paletteHintText() {
      const arm = paletteArm();
      if (!arm) return 'Select an arm to see only the instructions it can use. Hover one for what it does.';
      return cursor ? `Arm ${cursor.arm + 1}: click an instruction or type its letter. Hover one for what it does.` : 'Click a cell in this arm’s timeline row, then an instruction.';
    }
    function renderPalette() {
      const arm = paletteArm();
      const usable = (k) => !arm || !validFor(arm, k);
      const sig = `${arm ? `${arm.type}|${trackAt(arm.q, arm.r) >= 0}` : 'none'}|${[...openGroups].join()}|${!!cursor}`;
      if (sig === paletteSig) return;
      paletteSig = sig;
      paletteGroups.replaceChildren(
        ...INSTR_GROUPS.map((gr) => {
          const keys = gr.keys.filter(usable);
          if (!keys.length) return null;
          const open = openGroups.has(gr.id);
          const chip = h(
            'button',
            {
              class: `aw-group aw-ins--${INSTR[keys[0]].cls}${open ? ' is-open' : ''}`,
              type: 'button',
              title: open ? `Hide ${gr.name}` : `Show ${gr.name}: ${keys.join(' ')}`,
              onclick: () => {
                if (open) openGroups.delete(gr.id);
                else openGroups.add(gr.id);
                storage.set('paletteOpen', [...openGroups]);
                renderPalette();
              },
            },
            gr.name,
            h('span', { class: 'aw-group__caret' }, open ? '◂' : `▸ ${keys.join(' ')}`),
          );
          const btns = open
            ? keys.map((k) => {
                const b = h('button', { class: `aw-ins aw-ins--${INSTR[k].cls}`, type: 'button', title: `${INSTR[k].name} (${k}): ${INSTR[k].tip}`, onclick: () => setInstr(k) }, k);
                b.addEventListener('mouseenter', () => (paletteHint.textContent = `${k} · ${INSTR[k].name}: ${INSTR[k].tip}`));
                b.addEventListener('mouseleave', () => (paletteHint.textContent = paletteHintText()));
                return b;
              })
            : [];
          return h('div', { class: `aw-groupwrap${open ? ' is-open' : ''}` }, chip, ...btns);
        }).filter(Boolean),
      );
      paletteHint.textContent = paletteHintText();
    }
    const timeline = h('div', { class: 'aw-timeline' });
    const zoomBar = h(
      'div',
      { class: 'aw-zoom' },
      h('button', { class: 'aw-ctrl', type: 'button', title: 'Zoom out (−)', onclick: () => zoomBy(1 / 1.25) }, '−'),
      h('button', { class: 'aw-ctrl', type: 'button', title: 'Zoom in (+)', onclick: () => zoomBy(1.25) }, '+'),
      h('button', { class: 'aw-ctrl', type: 'button', title: 'Fit everything on screen (0)', onclick: () => ((cam.fit = true), applyView()) }, 'Fit'),
      h('span', { class: 'aw-zoom__hint' }, 'Scroll to zoom · drag empty space to pan'),
    );
    const boardWrap = h('div', { class: 'aw-boardwrap' }, canvas, zoomBar);
    const main = h('section', { class: 'aw-main' }, boardWrap, palette, timeline);
    const app = h('div', { class: 'aw' }, side, main);
    root.append(app);
    app.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    const overlay = kit.overlay(root);

    // ================================================================ editing
    let placeRot = 0; // rotation of the part being placed (scroll or Q to turn)
    let placeLen = 1; // arm length while placing ([ and ])
    function setPlacing(type) {
      if (sim) stopSim();
      placing = placing === type ? null : type;
      placeRot = 0;
      placeLen = 1;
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
        if (!inBoard(q, r)) return 'That doesn’t fit on the deck.';
        if (reserved.has(key(q, r))) return 'Pads and blueprints must stay clear.';
        const armHere = design.arms.some((a, i) => !skip('arm', i) && a.q === q && a.r === r);
        const glyphHere = design.glyphs.some((gl, i) => !skip('glyph', i) && glyphCells(gl).some(([gq, gr]) => gq === q && gr === r));
        const trackHere = design.tracks.some((t, i) => !skip('track', i) && t.cells.some(([tq, tr]) => tq === q && tr === r));
        if (def.kind === 'arm') {
          if (armHere) return 'There is already an arm there.';
          if (glyphHere) return 'Arms can’t sit on tools.';
        } else if (def.kind === 'glyph') {
          if (armHere || trackHere) return 'Tools need cells clear of arms and track.';
        } else if (def.kind === 'track') {
          if (glyphHere || trackHere) return 'Track can’t cross tools or other track.';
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
        design.arms.push({ type: placing, q, r, dir: placeRot, len: placeLen, prog: Array(STEPS).fill('') });
        selected = { kind: 'arm', index: design.arms.length - 1 };
      } else {
        // Glyphs go down exactly as the ghost shows them.
        const gl = { type: placing, q, r, o: placeRot };
        const why = blockedReason(placing, glyphCells(gl));
        if (why) return flashMsg(`${why} Scroll or press Q to turn it.`);
        commit();
        design.glyphs.push(gl);
        selected = { kind: 'glyph', index: design.glyphs.length - 1 };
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

    /** Where a dragged part would land (and its new rotation), given the cell under the pointer. */
    function dragTarget(c) {
      const item = drag.part.kind === 'arm' ? design.arms[drag.part.index] : design.glyphs[drag.part.index];
      if (drag.part.kind === 'arm') return { item, q: c[0], r: c[1], turned: { ...item, q: c[0], r: c[1], dir: (item.dir + drag.rot) % 6 } };
      // Glyphs keep the cell you picked them up by under the pointer, even while turning.
      const off = rotN(sub(drag.start, [item.q, item.r]), drag.rot);
      const [q, r] = sub(c, off);
      return { item, q, r, turned: { ...item, q, r, o: (item.o + drag.rot) % 6 } };
    }

    function movePart(part, q, r, rot = 0) {
      const item = part.kind === 'arm' ? design.arms[part.index] : design.glyphs[part.index];
      if (!item || (item.q === q && item.r === r && !rot)) return;
      const cells = part.kind === 'arm' ? [[q, r]] : glyphCells({ ...item, q, r, o: (item.o + rot) % 6 });
      const why = blockedReason(item.type, cells, part);
      if (why) return flashMsg(why);
      commit();
      item.q = q;
      item.r = r;
      if (part.kind === 'arm') item.dir = (item.dir + rot) % 6;
      else item.o = (item.o + rot) % 6;
      saveDesign();
      render();
    }

    /** Turn whatever is being placed or dragged. */
    function turnPending(d) {
      if (drag && drag.part) drag.rot = (drag.rot + d + 6) % 6;
      else if (placing && placing !== 'track') placeRot = (placeRot + d + 6) % 6;
    }
    const turningSomething = () => !sim && ((placing && placing !== 'track') || (drag && drag.part));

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
        if (!startSim()) return;
      }
      running = !running;
      render();
    }

    function stepOnce() {
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        if (!startSim()) return;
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
      grow.clear();
      anim = 1;
      message = '';
      render();
    }

    function finishNow() {
      if (!sim) {
        if (!design.arms.length) return flashMsg('Place an arm first.');
        if (!startSim()) return;
      }
      running = false;
      while (!sim.done && !sim.crash) {
        pushHistory();
        cycle();
      }
      transition = null;
      grow.clear();
      anim = 1;
      render();
      if (sim.done) solved();
    }

    function stopSim() {
      sim = null;
      history = [];
      running = false;
      transition = null;
      grow.clear();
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
      noteJoins(transition);
      anim = 0;
      if (sim.done) setTimeout(() => sim && sim.done && !overlay.visible && solved(), 450);
    }

    function solved() {
      const result = { cycles: sim.cycle, cost: costOf(design), area: sim.area.size };
      const prev = storage.get(`best:${puzzle.id}`, null);
      const best = prev ? { cycles: Math.min(prev.cycles, result.cycles), cost: Math.min(prev.cost, result.cost), area: Math.min(prev.area, result.area) } : result;
      storage.set(`best:${puzzle.id}`, best);
      activeSlot().score = { ...result, hash: designHash(design) };
      saveSlots();
      renderSlots();
      if (!puzzle.lab) {
        const solvedSet = new Set(storage.get('solved', []));
        solvedSet.add(puzzle.id);
        storage.set('solved', [...solvedSet]);
      }
      const built = logShips(puzzle);
      const next = puzzle.lab ? null : PUZZLES[PUZZLES.indexOf(puzzle) + 1];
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
        content: h('div', {}, builtShips(built), h('p', { class: 'aw-best' }, `Your bests: ${best.cycles} cycles · ${best.cost} cost · ${best.area} area. Saved as the score of “${activeSlot().name}”.`)),
        buttons: [
          ...(next ? [{ label: `Next: ${next.name}`, primary: true, onClick: () => loadPuzzle(next) }] : []),
          { label: 'Keep improving', primary: !next, onClick: () => (overlay.hide(), stopSim()) },
          { label: 'Save as GIF', onClick: () => makeGif() },
          ...(puzzle.lab ? [{ label: 'New order', onClick: () => showLab(puzzle.settings) }] : []),
          { label: 'All puzzles', onClick: showPuzzles },
        ],
      });
    }

    // ================================================================ puzzles
    function loadPuzzle(p) {
      puzzle = p;
      COLS = p.cols || 13;
      ROWS = p.rows || 9;
      STEPS = p.steps || 30;
      MAX_ARMS = p.maxArms || 10;
      timeline.style.setProperty('--steps', String(STEPS));
      cam.fit = true;
      storage.set('last', p.id);
      if (gifJob) gifJob.cancelled = true;
      slots = readSlots(p);
      slotUndo.clear();
      openSlot();
      sim = null;
      history = [];
      running = false;
      message = '';
      overlay.hide();
      resize();
      renderSlots();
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
            open && art.still(84, 44, 'aw-list__ship', (c) => art.fitShip(c, p.outputs[0], 0, 0, 84, 44, { max: 13, open: false, blueprint: !solvedSet.has(p.id) })),
          );
        }),
      );
      const lab = h(
        'button',
        { class: `aw-list__item aw-list__item--lab${puzzle && puzzle.lab ? ' is-current' : ''}`, type: 'button', onclick: () => showLab(puzzle && puzzle.lab ? puzzle.settings : null) },
        h('span', { class: 'aw-list__num' }, '∞'),
        h('span', { class: 'aw-list__name' }, 'Random Orders'),
        h('span', { class: 'aw-list__best' }, 'Endless ships from a seed, on a huge deck with every part'),
      );
      list.prepend(lab);
      overlay.show({
        title: 'The Shipyards',
        text: 'Place arms and tools, program each arm’s looping timeline, and press Run. Rooms arrive on the green pads; join them up and deliver finished ships to the gold blueprints.',
        content: list,
        buttons: [
          ...(puzzle ? [{ label: 'Back to puzzle', primary: true, onClick: () => overlay.hide() }] : []),
          { label: 'Ship log', onClick: () => showLog(showPuzzles) },
          { label: 'Help', onClick: () => showHelp(showPuzzles) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showHelp(back) {
      const rows = [
        ['Place a part', 'Click it in the Parts list, then click the deck'],
        ['Lay track', 'Pick Track, then drag across cells. End next to the start for a loop.'],
        ['Move a part', 'Drag it. The faded copy shows where the whole part will land.'],
        ['Turn / length', 'Scroll the wheel or press Q (Shift+Q turns back) while placing or dragging · [ and ] set arm length'],
        ['Instructions', 'Click a group (Rotate, Grab / drop…) to open it. With an arm selected, only the instructions that arm can use are shown. Hover one for what it does.'],
        ['Delete', 'Del, or right-click'],
        ['Program', 'Click a timeline cell, then type a letter'],
        ['Edit steps', 'Insert adds a step · Shift+Delete removes one · Ctrl+C / Ctrl+V copy an arm’s program'],
        ['Run', 'Space run/pause · S step · Shift+S step back · Ctrl+Enter finish · Esc reset'],
        ['Undo', 'Ctrl+Z · Ctrl+Y redo'],
        ['Zoom', 'Scroll over the deck, or press + and − (0 fits it again). Zoom in far enough and the roofs come off.'],
        ['Designs', 'Each puzzle keeps up to 12 designs: New starts an empty one, Copy duplicates the open one so you can try a variation. Each remembers its last solve.'],
        ['GIF', 'Replays the open design from the start and saves it as an animated GIF to download. Copy puts a still of the last frame on the clipboard.'],
      ];
      const instr = Object.entries(INSTR).map(([k, ins]) => h('li', {}, h('b', { class: `aw-key aw-ins--${ins.cls}` }, k), ins.name));
      overlay.show({
        title: 'How to play',
        content: h(
          'div',
          { class: 'aw-help' },
          h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b))))),
          h('ul', { class: 'aw-help__instr' }, instr),
          h('p', {}, 'Every cycle each arm runs one step of its row; the program loops after the last used step. A grabbed room moves together with the whole ship it belongs to. Tools may share cells and act in this order: strip down, fit out, upgrade, merge, join, split, airlock. The run stops if two rooms land in one cell, a room leaves the deck, or two arms pull on one ship.'),
          h('p', {}, 'Repeat (Y) replays the arm’s instructions since the start or its last X / Y, running on into the next slots (shown faded). Several Ys in a row (Y Y Y) repeat the block that many times. Reset (X) drops, then walks the arm back to where it started, one move per cycle: rotation, length, then track. Wait (W / V) holds an arm on its step until a room is there, or gone.'),
          h('ul', { class: 'aw-help__rooms' }, Object.keys(ELEMENTS).map((el) => h('li', {}, art.roomChip(el, 30), ELEMENTS[el].name))),
          h('p', {}, 'The dots under a specialised room show its rung: workshop, laboratory, observatory, command. An upgrade bay spends a loose power cell to raise a room one rung. A merger turns two loose, matching specialised rooms into one of the next rung on its third cell. A strip bay turns a loose basic room into an empty hull, which a fitting bay turns into a copy of another room.'),
          h('p', {}, 'Joined rooms share one hull, and some shapes earn extras: a straight run of three gets engines, a closed triangle gets a dome and a closed ring gets a hub. They are only for show. A ship counts as finished when its rooms and joins match the blueprint exactly, so look for gaps in the hull.'),
        ),
        buttons: [{ label: back ? 'Back' : 'Close', primary: true, onClick: back || (() => overlay.hide()) }],
      });
    }


    // ================================================================ ship log
    // Every different ship the player has delivered, with a name and a class. The name comes from the
    // shape, so the same ship gets the same name on any computer.
    const SHIP_FIRST = ['Amber', 'Distant', 'Silver', 'Quiet', 'Northern', 'Lucky', 'Velvet', 'Second', 'Paper', 'Winter', 'Golden', 'Restless', 'Crooked', 'Morning', 'Hollow', 'Patient', 'Scarlet', 'Wandering', 'Little', 'Last', 'Copper', 'Midnight', 'Gentle', 'Stubborn'];
    const SHIP_SECOND = ['Meridian', 'Heron', 'Lantern', 'Compass', 'Orchard', 'Comet', 'Kestrel', 'Harbour', 'Sparrow', 'Tide', 'Almanac', 'Beacon', 'Thistle', 'Voyager', 'Anchor', 'Marigold', 'Signal', 'Otter', 'Horizon', 'Teacup', 'Lighthouse', 'Magpie', 'Promise', 'Juniper'];

    /** The same text for a ship however it is turned or placed. A mirror image counts as another ship. */
    function shipKey(piece) {
      let best = null;
      for (let turn = 0; turn < 6; turn++) {
        const cells = piece.atoms.map(([q, r, el]) => [...rotN([q, r], turn), el]);
        const q0 = Math.min(...cells.map((c) => c[0]));
        const r0 = Math.min(...cells.map((c) => c[1]));
        const spot = ([q, r]) => (r - r0) * 100 + (q - q0);
        const order = cells.map((_, i) => i).sort((a, b) => spot(cells[a]) - spot(cells[b]));
        const place = new Map(order.map((i, n) => [i, n]));
        const text = `${order.map((i) => `${spot(cells[i])}${cells[i][2]}`).join(' ')}|${piece.bonds.map(([a, b]) => [place.get(a), place.get(b)].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((b) => b.join('-')).join(' ')}`;
        if (best === null || text < best) best = text;
      }
      return best;
    }

    function shipClass(piece) {
      const n = piece.atoms.length;
      const { domes, hubs, engines, degree } = art.shape(art.modelOf(piece));
      const most = Math.max(...degree);
      if (n === 1) return 'Module';
      if (n === 2) return 'Shuttle';
      if (hubs.some((x) => x[2] === 'core')) return 'Citadel';
      if (hubs.length) return 'Ring station';
      const [a, b] = piece.atoms;
      const straight = D.some((d) => {
        const along = piece.atoms.map(([q, r]) => [q - a[0], r - a[1]]);
        return b && along.every(([q, r]) => q * d[1] === r * d[0]);
      });
      if (straight) return n === 3 ? 'Courier' : n === 4 ? 'Cruiser' : 'Liner';
      if (n === 3) return domes.length ? 'Lander' : 'Skiff';
      if (piece.bonds.length === n - 1 && most === n - 1) return n === 4 ? 'Trident' : 'Crossship';
      if (engines.length) return n < 8 ? 'Freighter' : 'Carrier';
      return n < 8 ? 'Outpost' : 'Colony';
    }

    const readLog = () => storage.get('log', []);
    /** Add a solved puzzle's ships to the log. Returns [{ entry, isNew }], one per different ship. */
    function logShips(p) {
      const log = readLog();
      const built = [];
      for (const out of p.outputs) {
        const k = shipKey(out);
        if (built.some((b) => b.entry.k === k)) continue;
        let entry = log.find((e) => e.k === k);
        const isNew = !entry;
        if (isNew) {
          const [a, b] = cyrb128(k);
          const taken = new Set(log.map((e) => e.name));
          let name = '';
          for (let i = 0; !name || (taken.has(name) && i < 600); i++) name = `${SHIP_FIRST[(a + i) % SHIP_FIRST.length]} ${SHIP_SECOND[(b + Math.floor(i / SHIP_FIRST.length)) % SHIP_SECOND.length]}`;
          entry = { k, name, atoms: out.atoms, bonds: out.bonds, from: p.lab ? p.name : p.id };
          log.push(entry);
        }
        built.push({ entry, isNew });
      }
      if (built.some((b) => b.isNew)) storage.set('log', log);
      return built;
    }

    const shipCard = (entry, note, isNew) =>
      h(
        'figure',
        { class: `aw-ship${isNew ? ' is-new' : ''}` },
        art.still(168, 104, 'aw-ship__pic', (c) => art.fitShip(c, entry, 6, 4, 156, 96, { max: 40, open: false })),
        h('figcaption', {}, h('b', {}, entry.name), h('span', {}, `${shipClass(entry)} · ${entry.atoms.length} room${entry.atoms.length === 1 ? '' : 's'}`), h('small', {}, note)),
      );
    const builtShips = (built) => h('div', { class: 'aw-built' }, built.map(({ entry, isNew }) => shipCard(entry, isNew ? 'New in your ship log' : 'Already in your ship log', isNew)));

    function showLog(back) {
      running = false;
      const log = readLog();
      const byKey = new Map(log.map((e) => [e.k, e]));
      const cards = [];
      const seen = new Set();
      PUZZLES.forEach((p, i) => {
        for (const out of p.outputs) {
          const k = shipKey(out);
          if (seen.has(k)) continue;
          seen.add(k);
          const entry = byKey.get(k);
          cards.push(
            entry
              ? shipCard(entry, `${i + 1}. ${p.name}`, false)
              : h(
                  'figure',
                  { class: 'aw-ship is-missing' },
                  art.still(168, 104, 'aw-ship__pic', (c) => art.fitShip(c, out, 14, 10, 140, 84, { max: 30, blueprint: true })),
                  h('figcaption', {}, h('b', {}, 'Not built yet'), h('span', {}, shipClass(out)), h('small', {}, `${i + 1}. ${p.name}`)),
                ),
          );
        }
      });
      const others = log.filter((e) => !seen.has(e.k)).reverse();
      const done = [...seen].filter((k) => byKey.has(k)).length;
      overlay.show({
        kicker: `${done} of ${seen.size} puzzle ships · ${others.length} from Random Orders`,
        title: 'Ship log',
        content: h('div', { class: 'aw-log' }, ...cards, ...others.map((e) => shipCard(e, e.from, false))),
        buttons: [{ label: back ? 'Back' : 'Close', primary: true, onClick: back || (() => overlay.hide()) }],
      });
    }

    // ================================================================ Random Lab
    // Puzzles generated from a seed. Everything below uses 32-bit integer maths and a fixed
    // order of operations, so the same seed and settings give the same puzzle on any machine.
    const LAB_COLS = 80;
    const LAB_ROWS = 60;
    const LAB_VERSION = 1;
    const INPUT_STYLES = { a: 'Single rooms', f: 'Sections', m: 'Messy sections' };
    const COMPLEXITY_NAMES = ['Chain', 'Branched', 'Tangled', 'Ringed', 'Wild'];
    // Basic is the original generator. Its codes have six fields and must keep giving the same
    // puzzles, because saved designs are filed under them. The others add a seventh field.
    const CHEMISTRY = {
      b: { name: 'Basic', info: 'Habitats, nodes, water tanks and gardens only.' },
      x: { name: 'All rooms', info: 'Adds cargo holds and the four specialised rooms, all delivered ready to use.' },
      r: { name: 'Raw materials', info: 'Every room, but you make some yourself: specialised rooms arrive a rung or more too low (upgrade them with power cells, or merge them), and some rooms arrive only once, to be copied onto empty hulls.' },
    };
    const LAB_LIMITS = { atoms: [2, 16], complexity: [1, 5], elements: [1, 9], count: [1, 12] };
    const VALENCE = { C: 4, N: 3, O: 2, H: 1, S: 4, Fe: 4, Cu: 4, Ag: 4, Au: 4 };
    const PALETTE = ['C', 'H', 'O', 'N'];
    const elementMax = (chem) => (chem === 'b' ? PALETTE.length : LAB_LIMITS.elements[1]);

    function cyrb128(str) {
      let h1 = 1779033703;
      let h2 = 3144134277;
      let h3 = 1013904242;
      let h4 = 2773480762;
      for (let i = 0; i < str.length; i++) {
        const k = str.charCodeAt(i);
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
        h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
        h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
      }
      h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
      h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
      h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
      h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
      h1 ^= h2 ^ h3 ^ h4;
      h2 ^= h1;
      h3 ^= h1;
      h4 ^= h1;
      return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
    }

    /** sfc32: a small, fast PRNG. Returns integers in [0, n). */
    function makeRng(text) {
      let [a, b, c, d] = cyrb128(text);
      const next = () => {
        a >>>= 0;
        b >>>= 0;
        c >>>= 0;
        d >>>= 0;
        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return t >>> 0;
      };
      for (let i = 0; i < 12; i++) next();
      const int = (n) => next() % n; // tiny modulo bias is irrelevant here, and it's exact integer maths
      return { int, chance: (percent) => int(100) < percent, pick: (list) => list[int(list.length)] };
    }

    const cleanSeed = (seed) => String(seed || '').replace(/[~\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'lab';
    const clampSetting = (k, v) => Math.min(LAB_LIMITS[k][1], Math.max(LAB_LIMITS[k][0], Math.round(Number(v) || LAB_LIMITS[k][0])));
    function normalizeSettings(st) {
      const chem = CHEMISTRY[st.chem] ? st.chem : 'b';
      return {
        seed: cleanSeed(st.seed),
        atoms: clampSetting('atoms', st.atoms),
        complexity: clampSetting('complexity', st.complexity),
        elements: Math.min(elementMax(chem), clampSetting('elements', st.elements)),
        input: INPUT_STYLES[st.input] ? st.input : 'a',
        count: clampSetting('count', st.count),
        chem,
      };
    }
    const labCode = (st) => [st.seed, st.atoms, st.complexity, st.elements, st.input, st.count, ...(st.chem && st.chem !== 'b' ? [st.chem] : [])].join('~');
    function parseLabCode(code) {
      const parts = String(code || '').trim().split('~');
      if (parts.length !== 6 && parts.length !== 7) return null;
      const [seed, atoms, complexity, elements, input, count, chem = 'b'] = parts;
      if (!INPUT_STYLES[input] || !CHEMISTRY[chem]) return null;
      return normalizeSettings({ seed, atoms, complexity, elements, input, count, chem });
    }

    function shuffled(list, rng) {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    }

    /** Rotate a piece's atom offsets by n × 60° about its first atom. */
    function rotatePiece(atoms, n) {
      return atoms.map(([q, r, el]) => [...rotN([q, r], n), el]);
    }

    /**
     * The target molecule: grown atom by atom on the hex lattice from a seed. Higher complexity
     * branches more, allows atoms to touch without bonding, and closes rings.
     */
    function generateMolecule(st) {
      const rng = makeRng(`atomworks-lab-v${LAB_VERSION}|${labCode(st)}`);
      const cx = st.complexity - 1;
      const branchPct = [10, 30, 50, 70, 90][cx];
      const ringPct = [0, 20, 40, 65, 90][cx];
      const maxDeg = [2, 3, 3, 4, 4][cx];
      const target = st.atoms <= 3 ? st.atoms : st.atoms - rng.int(Math.ceil(st.atoms * 0.35));
      const cells = [[0, 0]];
      const deg = [0];
      const bonds = [];
      const at = new Map([[key(0, 0), 0]]);
      let last = 0;
      for (let guard = 0; cells.length < target && guard < 2000; guard++) {
        const from = rng.chance(branchPct) ? rng.int(cells.length) : last;
        if (deg[from] >= maxDeg) {
          last = rng.int(cells.length);
          continue;
        }
        const cell = add(cells[from], D[rng.int(6)]);
        if (at.has(key(...cell))) continue;
        const touching = D.map((v) => at.get(key(...add(cell, v)))).filter((i) => i !== undefined && i !== from);
        if (cx === 0 && touching.length) continue; // the simplest setting keeps a clean chain
        const idx = cells.length;
        cells.push(cell);
        deg.push(0);
        at.set(key(...cell), idx);
        bonds.push([from, idx]);
        deg[from] += 1;
        deg[idx] += 1;
        for (const o of touching) {
          if (deg[o] < maxDeg && deg[idx] < maxDeg && rng.chance(ringPct)) {
            bonds.push([o, idx]);
            deg[o] += 1;
            deg[idx] += 1;
          }
        }
        last = idx;
      }
      if (st.chem !== 'b') {
        const els = pickElements(st, deg, rng);
        return { atoms: cells.map(([q, r], i) => [q, r, els[i]]), bonds };
      }
      // Elements: any element whose valence covers the atom's bonds (C always does).
      const palette = PALETTE.slice(0, st.elements);
      const els = deg.map((d) => {
        const fits = palette.filter((e) => VALENCE[e] >= d);
        if (d === 1 && fits.includes('H') && rng.chance(55)) return 'H';
        return rng.pick(fits);
      });
      return { atoms: cells.map(([q, r], i) => [q, r, els[i]]), bonds };
    }

    /**
     * Elements for the wider chemistries. The seed picks which ones, always with a metal and (from
     * two elements up) a plain atom, and each one picked gets at least one atom that can carry it.
     */
    function pickElements(st, deg, rng) {
      const n = Math.min(st.elements, deg.length);
      // Raw materials needs a metal above iron, or there would be nothing to refine. Gold is rare: it's three rungs up.
      const metal = st.chem === 'r' ? rng.pick(['Cu', 'Cu', 'Cu', 'Ag', 'Ag', 'Au']) : rng.pick(METALS);
      const palette = [metal];
      if (n > 1) palette.push(rng.pick(PLAIN));
      for (const el of shuffled([...PLAIN, ...METALS], rng)) if (palette.length < n && !palette.includes(el)) palette.push(el);
      const els = deg.map(() => null);
      const free = (el) => deg.map((_, i) => i).filter((i) => !els[i] && deg[i] <= VALENCE[el]);
      // Fussiest first, so hydrogen gets an end atom before anything else takes it.
      for (const el of palette.slice().sort((a, b) => VALENCE[a] - VALENCE[b] || [...PLAIN, ...METALS].indexOf(a) - [...PLAIN, ...METALS].indexOf(b))) {
        const spots = free(el);
        if (spots.length) els[rng.pick(spots)] = el;
      }
      return els.map((el, i) => {
        if (el) return el;
        const fits = palette.filter((e) => VALENCE[e] >= deg[i]);
        if (deg[i] === 1 && fits.includes('H') && rng.chance(45)) return 'H';
        const pick = rng.pick(fits);
        // Refined metals are the hard part to make, so they come up less often.
        return st.chem === 'r' && METALS.indexOf(pick) > 0 ? rng.pick(fits) : pick;
      });
    }

    const loneAtom = (el, extra = {}) => ({ atoms: [[0, 0, el]], bonds: [], ...extra });

    /**
     * Raw materials, single atoms: one unrefined metal stands in for every metal in the target, and
     * one plain element may arrive only once, with blanks (or atoms to neutralize) to copy it onto.
     */
    function rawAtoms(st, mol, rng) {
      const has = (el) => mol.atoms.some((a) => a[2] === el);
      const rungs = METALS.map((el, i) => (has(el) ? i : -1)).filter((i) => i >= 0);
      const plain = PLAIN.filter(has);
      const out = [];
      if (rungs.length) {
        const top = Math.max(...rungs);
        let raw = rng.chance(75) ? 0 : rng.int(Math.min(...rungs) + 1);
        if (raw === top) raw = 0;
        out.push(loneAtom(METALS[raw]));
        // No sparks means fusing. Gold from iron that way takes eight irons, so a climb of three always gets sparks.
        if (top > raw && (top - raw > 2 || rng.chance(70))) out.push(loneAtom('Sp'));
      }
      const scarce = plain.filter((el) => mol.atoms.filter((a) => a[2] === el).length * st.count > 1);
      const once = scarce.length && rng.chance(60) ? rng.pick(scarce) : null;
      for (const el of plain) out.push(loneAtom(el, el === once ? { once: true } : {}));
      if (once && !(plain.length > 1 && rng.chance(50))) out.push(loneAtom('Z'));
      return out;
    }

    /**
     * Raw materials, fragments: change the target's atoms before it is cut up, so the pieces come
     * with metals a rung or more too low and with blanks where a plain atom belongs.
     * Returns the changed atoms and the extra inputs that put them right.
     */
    function rawFragments(mol, rng) {
      const atoms = mol.atoms.map((a) => a.slice());
      const extra = [];
      const refined = atoms.filter((a) => METALS.indexOf(a[2]) > 0);
      let lowered = 0;
      refined.forEach((a, i) => {
        if (!rng.chance(75) && (lowered || i < refined.length - 1)) return;
        a[2] = METALS[rng.int(METALS.indexOf(a[2]))];
        lowered += 1;
      });
      if (lowered) extra.push(loneAtom('Sp')); // bonded metal can't be fused, only charged
      const plain = PLAIN.filter((el) => atoms.some((a) => a[2] === el));
      if (plain.length && rng.chance(55)) {
        const el = rng.pick(plain);
        const spots = atoms.filter((a) => a[2] === el);
        const sure = rng.int(spots.length);
        spots.forEach((a, i) => {
          if (i === sure || rng.chance(50)) a[2] = 'Z';
        });
        extra.push(loneAtom(el, { once: true }));
      }
      return { atoms, extra };
    }

    /** Split the target into input pieces according to the input style. */
    function generateInputs(st, target) {
      const rng = makeRng(`atomworks-lab-inputs-v${LAB_VERSION}|${labCode(st)}`);
      let mol = target;
      let extra = [];
      if (st.input === 'a') {
        if (st.chem === 'r') return rawAtoms(st, mol, rng);
        const used = (st.chem === 'b' ? PALETTE : [...PLAIN, ...METALS]).filter((e) => mol.atoms.some((a) => a[2] === e));
        return used.map((el) => loneAtom(el));
      }
      if (st.chem === 'r') {
        const raw = rawFragments(mol, rng);
        mol = { atoms: raw.atoms, bonds: target.bonds };
        extra = raw.extra;
      }
      // Fragments: keep a random subset of bonds, capping fragment size; the rest the player makes.
      const maxSize = [2, 2, 3, 3, 4][st.complexity - 1];
      const parent = mol.atoms.map((_, i) => i);
      const sizeOf = mol.atoms.map(() => 1);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const order = mol.bonds.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      const kept = [];
      for (const bi of order) {
        const [a, b] = mol.bonds[bi];
        const ra = find(a);
        const rb = find(b);
        if (ra === rb) kept.push(bi);
        else if (sizeOf[ra] + sizeOf[rb] <= maxSize && rng.chance(80)) {
          parent[rb] = ra;
          sizeOf[ra] += sizeOf[rb];
          kept.push(bi);
        }
      }
      const groups = new Map();
      mol.atoms.forEach((_, i) => {
        const root = find(i);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(i);
      });
      const pieces = [];
      const seen = new Set();
      for (const members of groups.values()) {
        const base = mol.atoms[members[0]];
        let atoms = members.map((i) => [mol.atoms[i][0] - base[0], mol.atoms[i][1] - base[1], mol.atoms[i][2]]);
        const local = new Map(members.map((m, k) => [m, k]));
        const bonds = kept.map((bi) => mol.bonds[bi]).filter(([a, b]) => local.has(a) && local.has(b)).map(([a, b]) => [local.get(a), local.get(b)]);
        if (st.complexity >= 3) atoms = rotatePiece(atoms, rng.int(6));
        if (st.input === 'm') {
          // Messy: one extra blank atom stuck on, to strip off (or recycle with a duplicator).
          const occupied = new Set(atoms.map(([q, r]) => key(q, r)));
          const host = rng.int(atoms.length);
          const spots = D.map((v) => add(atoms[host], v)).filter(([q, r]) => !occupied.has(key(q, r)));
          if (spots.length) {
            const [q, r] = rng.pick(spots);
            atoms.push([q, r, 'Z']);
            bonds.push([host, atoms.length - 1]);
          }
        }
        const sig = JSON.stringify([atoms, bonds]);
        if (seen.has(sig)) continue; // identical pieces share one input
        seen.add(sig);
        pieces.push({ atoms, bonds });
      }
      return [...pieces, ...extra];
    }

    const LAB_WORK_GAP = 4; // hex steps from every input atom to the nearest target atom: 3 clear cells to work in
    const LAB_PIECE_GAP = 3; // hex steps between atoms of different inputs: 2 clear cells
    const LAB_SEARCH = 18; // how far from the target to look for input spots, in rows and columns
    // Its own copy of the hex distance, so this section stays self-contained (the tests lift it out to run in Node).
    const labDist = (a, b) => {
      const dq = a[0] - b[0];
      const dr = a[1] - b[1];
      return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) >> 1;
    };

    /**
     * Put the target in the middle of the table and each input at the nearest free spot to it,
     * filling the left side first. Integer maths and a fixed search order, so it is deterministic.
     */
    function layoutLab(mol, pieces) {
      const x2 = ([q, r]) => 2 * q + r; // horizontal position in half-cells
      const midRow = LAB_ROWS >> 1;
      const midX2 = LAB_COLS; // the middle column, in half-cells
      const trs = mol.atoms.map((a) => a[1]);
      const txs = mol.atoms.map(x2);
      const or = midRow - ((Math.min(...trs) + Math.max(...trs)) >> 1);
      const oq = (midX2 - or - ((Math.min(...txs) + Math.max(...txs)) >> 1)) >> 1;
      const target = mol.atoms.map(([q, r]) => [oq + q, or + r]);
      const targetX2Sum = Math.min(...target.map(x2)) + Math.max(...target.map(x2));
      const targetRow2 = Math.min(...target.map((c) => c[1])) + Math.max(...target.map((c) => c[1]));
      const onBoard = ([q, r]) => r >= 0 && r < LAB_ROWS && q + (r >> 1) >= 0 && q + (r >> 1) < LAB_COLS;
      const distMemo = new Map();
      const distToTarget = (c) => {
        const k = key(c[0], c[1]);
        if (!distMemo.has(k)) distMemo.set(k, Math.min(...target.map((t) => labDist(c, t))));
        return distMemo.get(k);
      };
      const blocked = new Set(); // cells too close to an input already placed
      const inputs = [];
      for (const p of pieces) {
        let best = null;
        for (let r = midRow - LAB_SEARCH; r <= midRow + LAB_SEARCH; r++) {
          for (let col = (LAB_COLS >> 1) - LAB_SEARCH; col <= (LAB_COLS >> 1) + LAB_SEARCH; col++) {
            const q = col - (r >> 1);
            const cells = p.atoms.map(([dq, dr]) => [q + dq, r + dr]);
            if (!cells.every(onBoard) || cells.some((c) => blocked.has(key(c[0], c[1])))) continue;
            const d = Math.min(...cells.map(distToTarget));
            if (d < LAB_WORK_GAP) continue;
            // Nearest first; the right-hand side counts as two steps further; then level with the target, then left, then top.
            const right = Math.min(...cells.map(x2)) + Math.max(...cells.map(x2)) > targetX2Sum ? 2 : 0;
            const level = Math.abs(Math.min(...cells.map((c) => c[1])) + Math.max(...cells.map((c) => c[1])) - targetRow2);
            const score = [d + right, level, x2([q, r]), r];
            if (!best || lexLess(score, best.score)) best = { q, r, cells, score };
          }
        }
        for (const c of best.cells) for (const [bq, br] of ringCells(c, LAB_PIECE_GAP - 1)) blocked.add(key(bq, br));
        inputs.push({ q: best.q, r: best.r, atoms: p.atoms, bonds: p.bonds, ...(p.once ? { once: true } : {}) });
      }
      return { oq, or, inputs };
    }

    /** True if list a sorts before list b, comparing item by item. */
    function lexLess(a, b) {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
      return false;
    }

    /** Every cell within n steps of c. */
    function ringCells(c, n) {
      const out = [];
      for (let dq = -n; dq <= n; dq++)
        for (let dr = Math.max(-n, -dq - n); dr <= Math.min(n, -dq + n); dr++) out.push([c[0] + dq, c[1] + dr]);
      return out;
    }

    /** What the player has to make for themselves, in words. */
    function labHints(mol, inputs) {
      const supplied = new Set(inputs.flatMap((p) => p.atoms.map((a) => a[2])));
      const loose = new Set(inputs.filter((p) => p.atoms.length === 1).map((p) => p.atoms[0][2]));
      const hints = [];
      const word = (el) => ELEMENTS[el].name.toLowerCase();
      if (supplied.has('Sp')) hints.push('Power cells on an upgrade bay raise a room one rung: workshop → laboratory → observatory → command.');
      else if (mol.atoms.some((a) => METALS.includes(a[2]) && !supplied.has(a[2]))) hints.push('No power cells here: raise specialised rooms by merging pairs.');
      const once = inputs.find((p) => p.once);
      if (once) {
        const el = once.atoms[0][2];
        const hulls = supplied.has('Z') ? 'the empty hulls' : `empty hulls, which a strip bay makes from a spare ${PLAIN.filter((e) => e !== el && loose.has(e)).map(word).join(' or ')}`;
        hints.push(`Only one ${word(el)} arrives, so copy it with a fitting bay onto ${hulls}.`);
      }
      return hints.map((t) => `${t} `).join('');
    }

    /** Build a full Random Lab puzzle (deterministic for the settings). */
    function labPuzzle(settings) {
      const st = normalizeSettings(settings);
      const mol = generateMolecule(st);
      const pieces = generateInputs(st, mol);
      const { oq, or, inputs } = layoutLab(mol, pieces);
      const kinds = [...new Set(mol.atoms.map((a) => ELEMENTS[a[2]].name.toLowerCase()))];
      const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}` : kinds[0];
      return {
        id: `lab:${labCode(st)}`,
        lab: true,
        settings: st,
        code: labCode(st),
        name: `Order · ${st.seed}`,
        text: `${[8, 11].includes(mol.atoms.length) ? 'An' : 'A'} ${mol.atoms.length}-room ship (${list}) with ${mol.bonds.length} join${mol.bonds.length === 1 ? '' : 's'}, from ${INPUT_STYLES[st.input].toLowerCase()}. ${st.chem === 'b' ? '' : labHints(mol, inputs)}Every part is available. Order code: ${labCode(st)}`,
        inputs,
        outputs: [{ q: oq, r: or, atoms: mol.atoms, bonds: mol.bonds, count: st.count }],
        parts: Object.keys(PARTS),
        cols: LAB_COLS,
        rows: LAB_ROWS,
        steps: 60,
        maxArms: ARM_COLORS.length,
      };
    }

    const SEED_WORDS = ['amber', 'basil', 'cobalt', 'delta', 'ember', 'fable', 'garnet', 'harbor', 'indigo', 'juniper', 'krypton', 'lumen', 'maple', 'nectar', 'onyx', 'pepper', 'quartz', 'raven', 'saffron', 'tundra', 'umber', 'velvet', 'willow', 'xenon', 'yarrow', 'zephyr'];
    const randomSeed = () => `${SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)]}-${SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)]}-${Math.floor(Math.random() * 1000)}`;

    /** The order form's picture: the finished ship, with the pieces it is made from in a row below. */
    function drawPreview(ctx, pz, w, hh) {
      ctx.clearRect(0, 0, w, hh);
      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, hh);
      const row = hh * 0.24;
      art.fitShip(ctx, pz.outputs[0], 12, 10, w - 24, hh - row - 20, { max: 62 });
      ctx.fillStyle = '#121b2a';
      ctx.fillRect(0, hh - row, w, row);
      const slot = Math.min(w / pz.inputs.length, row * 1.5);
      const x0 = (w - slot * pz.inputs.length) / 2;
      const once = pz.inputs.some((p) => p.once);
      pz.inputs.forEach((p, i) => {
        art.fitShip(ctx, p, x0 + slot * i + 4, hh - row + 6, slot - 8, row - (once ? 26 : 12), { max: 34, open: false });
        if (p.once) art.label(ctx, 'ONCE', x0 + slot * (i + 0.5), hh - 11, 15, '#62e6a6');
      });
    }

    function showLab(initial) {
      running = false;
      const saved = storage.get('labSettings', null);
      // Settings saved before there was a choice of supplies open on the new default.
      let st = normalizeSettings(initial || (saved ? { chem: 'r', ...saved } : { seed: randomSeed(), atoms: 6, complexity: 2, elements: 4, input: 'a', count: 4, chem: 'r' }));
      const preview = h('canvas', { class: 'aw-lab__preview', width: 720, height: 520 });
      const info = h('p', { class: 'aw-lab__info' });
      const codeEl = h('input', { class: 'aw-lab__code', type: 'text', spellcheck: 'false', 'aria-label': 'Order code' });
      const seedEl = h('input', { class: 'aw-lab__seed', type: 'text', spellcheck: 'false', maxlength: '40', 'aria-label': 'Seed' });
      const sliders = {};
      const valueEls = {};
      const describe = {
        atoms: (v) => `up to ${v}`,
        complexity: (v) => COMPLEXITY_NAMES[v - 1],
        elements: (v) => `up to ${v}`,
        count: (v) => `${v} to make`,
      };
      const slider = (k, label) => {
        sliders[k] = h('input', { type: 'range', min: LAB_LIMITS[k][0], max: LAB_LIMITS[k][1], step: 1 });
        valueEls[k] = h('span', { class: 'aw-lab__value' });
        sliders[k].addEventListener('input', () => update({ [k]: Number(sliders[k].value) }));
        return h('label', { class: 'aw-lab__row' }, h('span', { class: 'aw-lab__label' }, label), sliders[k], valueEls[k]);
      };
      const styleBtns = Object.entries(INPUT_STYLES).map(([k, name]) =>
        h('button', { class: 'kit-seg__btn', type: 'button', role: 'radio', onclick: () => update({ input: k }) }, name),
      );
      const chemBtns = Object.entries(CHEMISTRY).map(([k, c]) =>
        h('button', { class: 'kit-seg__btn', type: 'button', role: 'radio', title: c.info, onclick: () => update({ chem: k }) }, c.name),
      );
      const chemInfo = h('p', { class: 'aw-lab__note' });
      function update(patch, fromCode = false) {
        st = normalizeSettings({ ...st, ...patch });
        sliders.elements.max = String(elementMax(st.chem));
        Object.keys(CHEMISTRY).forEach((k, i) => chemBtns[i].setAttribute('aria-checked', String(k === st.chem)));
        chemInfo.textContent = CHEMISTRY[st.chem].info;
        if (document.activeElement !== seedEl) seedEl.value = st.seed;
        for (const k of Object.keys(sliders)) {
          sliders[k].value = String(st[k]);
          valueEls[k].textContent = describe[k](st[k]);
        }
        Object.keys(INPUT_STYLES).forEach((k, i) => styleBtns[i].setAttribute('aria-checked', String(k === st.input)));
        if (!fromCode) codeEl.value = labCode(st);
        const pz = labPuzzle(st);
        drawPreview(preview.getContext('2d'), pz, preview.width, preview.height);
        const tgt = pz.outputs[0];
        info.textContent = `${tgt.atoms.length} rooms · ${tgt.bonds.length} joins · ${pz.inputs.length} pad${pz.inputs.length === 1 ? '' : 's'} (shown below the ship)`;
      }
      seedEl.addEventListener('input', () => update({ seed: seedEl.value }));
      codeEl.addEventListener('input', () => {
        const parsed = parseLabCode(codeEl.value);
        codeEl.classList.toggle('is-bad', !parsed);
        if (parsed) update(parsed, true);
      });
      const codeRow = h(
        'div',
        { class: 'aw-lab__row' },
        h('span', { class: 'aw-lab__label' }, 'Code'),
        codeEl,
        h(
          'button',
          {
            class: 'aw-ctrl',
            type: 'button',
            title: 'Copy the order code to share it',
            onclick: () => {
              codeEl.select();
              if (navigator.clipboard) navigator.clipboard.writeText(codeEl.value).catch(() => {});
              else document.execCommand('copy');
            },
          },
          'Copy',
        ),
      );
      const form = h(
        'div',
        { class: 'aw-lab' },
        h(
          'div',
          { class: 'aw-lab__col' },
          h(
            'div',
            { class: 'aw-lab__row' },
            h('span', { class: 'aw-lab__label' }, 'Seed'),
            seedEl,
            h('button', { class: 'aw-ctrl', type: 'button', title: 'A new random seed', onclick: () => update({ seed: randomSeed() }) }, 'Random'),
          ),
          h('div', { class: 'aw-lab__row' }, h('span', { class: 'aw-lab__label' }, 'Supplies'), h('div', { class: 'kit-seg', role: 'radiogroup', 'aria-label': 'Supplies' }, chemBtns)),
          chemInfo,
          slider('atoms', 'Rooms'),
          slider('complexity', 'Complexity'),
          slider('elements', 'Room types'),
          h('div', { class: 'aw-lab__row' }, h('span', { class: 'aw-lab__label' }, 'Arrives as'), h('div', { class: 'kit-seg', role: 'radiogroup', 'aria-label': 'Input style' }, styleBtns)),
          slider('count', 'Make'),
        ),
        h('div', { class: 'aw-lab__col' }, preview, info, codeRow),
      );
      overlay.show({
        title: 'Random Orders',
        text: 'A ship generated from a seed. The same seed and settings give the same order on any computer: share the code, or paste someone else’s.',
        content: form,
        buttons: [
          {
            label: 'Build it',
            primary: true,
            onClick: () => {
              storage.set('labSettings', st);
              loadPuzzle(labPuzzle(st));
            },
          },
          { label: 'Back', onClick: showPuzzles },
        ],
      });
      update({});
    }

    // ================================================================ rendering (DOM)
    function render() {
      if (!puzzle) return;
      titleEl.textContent = puzzle.lab ? puzzle.name : `${PUZZLES.indexOf(puzzle) + 1}. ${puzzle.name}`;
      textEl.textContent = puzzle.text;
      goalEl.replaceChildren(
        ...puzzle.outputs.map((out, i) => h('span', {}, `Build ${sim ? `${sim.produced[i]}/` : ''}${out.count}${puzzle.outputs.length > 1 ? ` of ship ${i + 1}` : ''}`)),
        h('span', { class: 'aw-goal__cost' }, `Cost ${costOf(design)}`),
      );
      renderLegend();
      partsEl.replaceChildren(
        ...puzzle.parts.map((type) =>
          h(
            'button',
            { class: `aw-part${placing === type ? ' is-active' : ''}`, type: 'button', title: PARTS[type].info, onclick: () => setPlacing(type) },
            h('span', { class: 'aw-part__icon', style: `background-image:${art.partIcon(type, 28, 22)}` }),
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
        const turnHint = ' Scroll or Q to turn it.';
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, placing === 'track' ? 'Drag across cells to lay track. Press Esc when done.' : `Click a cell to place it.${turnHint} ${PARTS[placing].info}`));
      } else {
        selPanel.replaceChildren(h('p', { class: 'aw-hint' }, sim ? 'Running. Press Reset to edit. Zoom in to see inside the rooms.' : 'Click a part to select it, drag to move it. Right-click deletes.'));
      }

      runBtn.textContent = sim && (sim.done || sim.crash) ? 'Reset' : running ? 'Pause' : sim ? 'Resume' : 'Run';
      speedBtn.textContent = `${speed}×`;
      backBtn.disabled = !sim || !history.length;
      undoBtn.disabled = !!sim || !undoStack.length;
      redoBtn.disabled = !!sim || !redoStack.length;
      gifBtn.disabled = !design.arms.length || !!gifJob;
      if (!sim) renderSlotHint();
      const parts = [];
      if (sim) parts.push(h('span', {}, `Cycle ${sim.cycle}`));
      if (message) parts.push(h('span', { class: sim && sim.crash ? 'is-bad' : '' }, message));
      statusEl.replaceChildren(...parts);
      renderPalette();
      renderTimeline();
    }

    /** Which rooms this puzzle uses, with their symbols: everything on its pads and blueprints, and what can be made of it. */
    let legendFor = null;
    function renderLegend() {
      if (legendFor === puzzle) return;
      legendFor = puzzle;
      const used = new Set([...puzzle.inputs, ...puzzle.outputs].flatMap((p) => p.atoms.map((a) => a[2])));
      const rungs = METALS.map((el, i) => (used.has(el) ? i : -1)).filter((i) => i >= 0);
      if (rungs.length) METALS.slice(Math.min(...rungs), Math.max(...rungs) + 1).forEach((el) => used.add(el));
      legendEl.replaceChildren(...Object.keys(ELEMENTS).filter((el) => used.has(el)).map((el) => h('span', { class: 'aw-room' }, art.roomChip(el, 22), ELEMENTS[el].name)));
    }

    function renderTimeline() {
      // Each arm row highlights its own current step (waits can put arms out of step).
      const pcOf = (ai) => (!sim ? -1 : transition && transition.pcs ? transition.pcs[ai] : sim.arms[ai] ? sim.arms[ai].pc : -1);
      const period = periodOf(design.arms);
      const header = h(
        'div',
        { class: 'aw-row aw-row--head' },
        h('span', { class: 'aw-row__label' }, period > STEPS ? `Step (${period} long)` : 'Step'),
        Array.from({ length: STEPS }, (_, i) => h('span', { class: `aw-cell aw-cell--head${i >= period ? ' is-out' : ''}` }, i + 1)),
      );
      const rows = design.arms.map((arm, ai) => {
        const { ops, ghost, resetGhost, problem } = expandProgram(arm.prog, armContext(arm));
        const now = pcOf(ai);
        const waiting = sim && sim.arms[ai] && sim.arms[ai].waiting;
        const runLength = usedLength(ops);
        return h(
          'div',
          { class: 'aw-row' },
          h(
            'span',
            { class: 'aw-row__label', title: `${PARTS[arm.type].name}${runLength > STEPS ? ` · its program runs ${runLength} steps with repeats` : ''}` },
            h('i', { style: `background:${ARM_COLORS[ai]}` }),
            `${ai + 1} ${PARTS[arm.type].name}`,
          ),
          arm.prog.map((ins, si) => {
            const shown = ins || (ghost.has(si) ? ops[si] : '');
            const isGhost = !ins && ghost.has(si);
            const conflict = problem && problem.step === si;
            const cell = h(
              'button',
              {
                class: `aw-cell${shown ? ` aw-ins--${INSTR[shown].cls}` : ''}${isGhost ? ' is-ghost' : ''}${conflict ? ' is-conflict' : ''}${cursor && cursor.arm === ai && cursor.step === si ? ' is-cursor' : ''}${si === now ? (waiting ? ' is-now is-waiting' : ' is-now') : ''}${si >= period ? ' is-out' : ''}`,
                type: 'button',
                title: conflict ? problem.text : isGhost ? `${INSTR[shown].name} (${resetGhost.has(si) ? 'part of the reset, one move per cycle back to the start' : 'from the repeat'}): ${INSTR[shown].tip}` : ins ? `${INSTR[ins].name} (${ins}): ${INSTR[ins].tip}` : 'Empty: the arm does nothing this step.',
                onclick: () => {
                  if (sim) return;
                  cursor = { arm: ai, step: si };
                  selected = { kind: 'arm', index: ai };
                  placing = null;
                  render();
                },
              },
              shown,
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
        );
      });
      timeline.replaceChildren(header, ...rows);
      if (!design.arms.length) timeline.append(h('p', { class: 'aw-hint aw-hint--pad' }, 'Place an arm to give it a timeline.'));
    }

    // ================================================================ rendering (board)
    const SQ3 = Math.sqrt(3);
    const STEP = Math.PI / 3;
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
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      applyView();
    }

    // The camera: x/y is the world point (at zoom 1) shown at the centre. A puzzle's deck fills the
    // board until you zoom in; the Random Orders deck is too big for that, so it frames the work.
    const BASE = 26;
    const cam = { x: 0, y: 0, zoom: 1, fit: true };
    const ZOOM_MIN = 0.3;
    const ZOOM_MAX = 2.2;
    const ZOOM_FIT_MAX = 1.65; // framing the work never opens the roofs by itself
    const ROOFS_OFF = 45; // hex radius in px from which rooms are drawn with their roofs off
    let wholeZoom = 1; // the zoom that shows a puzzle's whole deck
    const worldXY = (q, r) => [SQ3 * BASE * (q + r / 2), 1.5 * BASE * r];
    /** Dragging the deck moves the view: always on the big deck, and on the others once zoomed in. */
    const canPan = () => !!puzzle && (!!puzzle.lab || !cam.fit);
    const roofsOff = () => size >= ROOFS_OFF && (viewW ? false : canPan());

    function applyView() {
      const w = boardWrap.clientWidth;
      const hh = boardWrap.clientHeight;
      if (!puzzle) return;
      if (!puzzle.lab) {
        wholeZoom = Math.max(9, Math.min((w - 16) / (SQ3 * (COLS + 0.5)), (hh - 16) / (1.5 * (ROWS - 1) + 2))) / BASE;
        if (cam.fit || cam.zoom <= wholeZoom) {
          cam.fit = true;
          cam.zoom = wholeZoom;
          cam.x = (SQ3 * BASE * (COLS - 0.5)) / 2;
          cam.y = (1.5 * BASE * (ROWS - 1)) / 2;
        }
        // Keep the zoom buttons off the deck: in a column beside it, or in a row under it if it fills the width.
        zoomBar.dataset.place = w - SQ3 * BASE * wholeZoom * (COLS + 0.5) > 120 ? 'side' : 'below';
      } else {
        zoomBar.dataset.place = 'corner';
        if (cam.fit && w > 0 && hh > 0) fitCamera(w, hh);
      }
      // Keep the centre of the view over the deck so you can't get lost in empty space.
      cam.x = Math.min(SQ3 * BASE * (COLS - 0.5), Math.max(0, cam.x));
      cam.y = Math.min(1.5 * BASE * (ROWS - 1), Math.max(0, cam.y));
      size = BASE * cam.zoom;
      ox = w / 2 - cam.x * cam.zoom;
      oy = hh / 2 - cam.y * cam.zoom;
    }

    /** Frame the inputs, outputs and every placed part. */
    function fitCamera(w, hh) {
      cam.fit = false;
      const cells = [...puzzle.inputs, ...puzzle.outputs].flatMap(pieceCells);
      for (const a of design ? design.arms : []) cells.push([a.q, a.r]);
      for (const gl of design ? design.glyphs : []) cells.push(...glyphCells(gl));
      for (const t of design ? design.tracks : []) cells.push(...t.cells);
      const pts = cells.map(([q, r]) => worldXY(q, r));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const pad = BASE * 4;
      const bw = Math.max(...xs) - Math.min(...xs) + pad * 2;
      const bh = Math.max(...ys) - Math.min(...ys) + pad * 2;
      cam.zoom = Math.min(ZOOM_FIT_MAX, Math.max(ZOOM_MIN, Math.min(w / bw, hh / bh)));
      cam.x = (Math.max(...xs) + Math.min(...xs)) / 2;
      cam.y = (Math.max(...ys) + Math.min(...ys)) / 2;
    }

    function zoomBy(factor, sx, sy) {
      if (!puzzle) return;
      const w = boardWrap.clientWidth;
      const hh = boardWrap.clientHeight;
      if (sx == null) [sx, sy] = [w / 2, hh / 2];
      const wx = (sx - w / 2) / cam.zoom + cam.x;
      const wy = (sy - hh / 2) / cam.zoom + cam.y;
      const [min, max] = puzzle.lab ? [ZOOM_MIN, ZOOM_MAX] : [wholeZoom, Math.max(ZOOM_MAX, wholeZoom * 2.2)];
      cam.zoom = Math.min(max, Math.max(min, cam.zoom * factor));
      cam.fit = !puzzle.lab && cam.zoom <= wholeZoom * 1.001;
      cam.x = wx - (sx - w / 2) / cam.zoom;
      cam.y = wy - (sy - hh / 2) / cam.zoom;
      applyView();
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
      const a = mv.sign * STEP * t;
      const dx = fx - cxp;
      const dy = fy - cyp;
      return [cxp + dx * Math.cos(a) - dy * Math.sin(a), cyp + dx * Math.sin(a) + dy * Math.cos(a)];
    }

    /** Arm pose part-way through the cycle: base pixel, angle (radians) and length. */
    function armPose(arm, i, t) {
      const tr = sim && transition ? transition.arms[i] : null;
      if (!tr || t >= 1) return { base: px(arm.q, arm.r), angle: arm.dir * STEP, len: arm.len };
      const { from, to, plan } = tr;
      const fb = px(from.q, from.r);
      const tb = px(to.q, to.r);
      const base = [fb[0] + (tb[0] - fb[0]) * t, fb[1] + (tb[1] - fb[1]) * t];
      let turn = 0;
      if (plan && plan.kind === 'rot') turn = plan.sign;
      return { base, angle: (from.dir + turn * t) * STEP, len: from.len + (to.len - from.len) * t };
    }

    // Joins close up over half a cycle once the arms have stopped. bond key -> progress, where -1
    // means the arms are still moving, so the rooms haven't met yet.
    let grow = new Map();
    /** A new cycle has begun: start closing the last one's joins, and note the ones this one makes. */
    function noteJoins(tr) {
      for (const [k, p] of grow) if (p < 0) grow.set(k, 0);
      for (const k of tr.joined) if (sim.bonds.has(k)) grow.set(k, -1);
    }
    function growJoins(cycles) {
      for (const [k, p] of grow) {
        if (p < 0 && anim < 1) continue;
        const next = Math.max(0, p) + cycles / 0.5;
        if (next >= 1 || !sim || !sim.bonds.has(k)) grow.delete(k);
        else grow.set(k, next);
      }
    }

    /** Group rooms into ships. Returns lists of rooms, each sorted by id, with their links as index pairs. */
    function shipsOf(atoms, links) {
      const parent = new Map(atoms.map((a) => [a.id, a.id]));
      const find = (id) => {
        let x = id;
        while (parent.get(x) !== x) x = parent.get(x);
        return x;
      };
      const pairs = [];
      for (const k of links) {
        const [a, b] = k.split(':').map(Number);
        if (!parent.has(a) || !parent.has(b)) continue;
        pairs.push([a, b, k]);
        parent.set(find(a), find(b));
      }
      const ships = new Map();
      for (const a of atoms) {
        const id = find(a.id);
        if (!ships.has(id)) ships.set(id, { rooms: [], links: [] });
        ships.get(id).rooms.push(a);
      }
      for (const [a, b, k] of pairs) ships.get(find(a)).links.push([a, b, k]);
      for (const ship of ships.values()) {
        ship.rooms.sort((a, b) => a.id - b.id);
        const index = new Map(ship.rooms.map((a, i) => [a.id, i]));
        ship.links = ship.links.map(([a, b, k]) => [index.get(a), index.get(b), k]);
      }
      return [...ships.values()];
    }

    /** Draw one ship where its first room is, turned as far as the current move has got. */
    function drawFleetShip({ rooms, links }, t, open) {
      const [first] = rooms;
      const mv = transition && t < 1 ? transition.moves.get(first.id) : null;
      const was = transition && t < 1 ? transition.was : null;
      const model = {
        cells: rooms.map((a) => [a.q - first.q, a.r - first.r, (was && was.get(a.id)) || a.el, a.turn || 0]),
        bonds: links.map(([a, b]) => [a, b]),
      };
      let closing = null;
      for (const [a, b, k] of links) {
        if (!grow.has(k)) continue;
        closing = closing || new Map();
        const p = Math.max(0, grow.get(k));
        closing.set(art.linkKey(a, b), p * p * (3 - 2 * p));
      }
      const [x, y] = atomPos(first, t);
      art.drawShip(g, model, x, y, size, { open, angle: mv && mv.kind !== 'lin' ? mv.sign * STEP * (t - 1) : 0, grow: closing });
    }

    /** Something leaving the board: a finished ship lifts off, waste and used-up rooms shrink away. */
    function drawLeaving(gone, t, open) {
      const [ship] = shipsOf(gone.atoms, gone.bonds);
      const pts = ship.rooms.map((a) => px(a.q, a.r));
      const mid = [0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2);
      const k = gone.how === 'launched' ? 1 + 0.35 * t * t : 1 - 0.7 * t;
      g.save();
      g.globalAlpha = 1 - t * t;
      g.translate(...mid);
      g.scale(k, k);
      g.translate(-mid[0], -mid[1]);
      const model = { cells: ship.rooms.map((a) => [a.q - ship.rooms[0].q, a.r - ship.rooms[0].r, a.el, a.turn || 0]), bonds: ship.links.map(([a, b]) => [a, b]) };
      // Drawn at its normal size and stretched, so growing it doesn't mean a new picture every frame.
      art.drawShip(g, model, ...pts[0], size, { open, stretch: k });
      g.restore();
    }

    /** A see-through copy of a part where it would go; red if it can't go there. */
    function drawGhost(part, ignore) {
      const def = PARTS[part.type];
      const cells = def.kind === 'arm' ? [[part.q, part.r]] : glyphCells(part);
      const ok = !blockedReason(part.type, cells, ignore);
      g.save();
      g.globalAlpha = 0.65;
      if (def.kind === 'glyph') art.drawTools(g, size, [{ type: part.type, pts: cells.map(([q, r]) => px(q, r)), selected: true }]);
      else drawArm(part, { base: px(part.q, part.r), angle: part.dir * STEP, len: part.len }, '#ffffff', '', true);
      if (!ok) {
        g.globalAlpha = 0.5;
        g.fillStyle = '#ff4d4d';
        for (const [q, r] of cells) {
          art.hex(g, ...px(q, r), size * 0.85);
          g.fill();
        }
      }
      g.restore();
    }

    const gripAngles = (arm, pose) => PARTS[arm.type].grippers.map((off) => pose.angle + off * STEP);
    const gripPoint = (pose, a) => [pose.base[0] + Math.cos(a) * pose.len * SQ3 * size, pose.base[1] + Math.sin(a) * pose.len * SQ3 * size];
    /** A whole arm with empty grippers. */
    function drawArm(arm, pose, color, number, selectedArm) {
      art.drawArm(g, size, arm.type, pose.base, pose.angle, pose.len * SQ3 * size, color, number, selectedArm);
      for (const a of gripAngles(arm, pose)) art.drawClamp(g, size, ...gripPoint(pose, a), a, false, color);
    }

    // Everything that holds still (deck, pads, blueprints, track, tools) is painted once and reused
    // until something about it changes.
    const stills = new Map(); // 'board' or 'gif' -> { key, canvas }
    function drawStill(vw, vh) {
      const scale = g.getTransform().a;
      const sel = !sim && selected && selected.kind !== 'arm' ? `${selected.kind}${selected.index}` : '';
      const key = JSON.stringify([size, ox, oy, vw, vh, scale, puzzle.id, !!sim, roofsOff(), sel, design.tracks, design.glyphs]);
      const slot = viewW ? 'gif' : 'board';
      let still = stills.get(slot);
      if (!still) stills.set(slot, (still = { key: '', canvas: h('canvas') }));
      if (still.key !== key) {
        still.key = key;
        still.canvas.width = Math.max(1, Math.ceil(vw * scale));
        still.canvas.height = Math.max(1, Math.ceil(vh * scale));
        const c = still.canvas.getContext('2d');
        c.scale(scale, scale);
        paintStill(c, vw, vh);
      }
      g.drawImage(still.canvas, 0, 0, still.canvas.width / scale, still.canvas.height / scale);
    }

    function paintStill(c, vw, vh) {
      // Deck (only the cells on screen).
      const cells = [];
      const r0 = Math.max(0, Math.floor((-size * 2 - oy) / (1.5 * size)));
      const r1 = Math.min(ROWS - 1, Math.ceil((vh + size * 2 - oy) / (1.5 * size)));
      const c0 = Math.max(0, Math.floor((-size * 2 - ox) / (SQ3 * size) - 1));
      const c1 = Math.min(COLS - 1, Math.ceil((vw + size * 2 - ox) / (SQ3 * size)));
      for (let r = r0; r <= r1; r++) {
        for (let col = c0; col <= c1; col++) cells.push([...px(col - (r >> 1), r), col * 13 + r * 29, r === 0 || col === 0 || r === ROWS - 1 || col === COLS - 1]);
      }
      art.drawTable(c, size, vw, vh, cells);
      const tag = (piece, text, color) => {
        const [x, y] = px(piece.q, piece.r);
        art.label(c, text, x, y - size * 1.12, Math.max(9, size * 0.36), color);
      };
      for (const inp of puzzle.inputs) {
        art.drawInput(c, size, pieceCells(inp).map(([q, r]) => px(q, r)), inp.bonds);
        if (!sim) {
          c.globalAlpha = 0.75;
          art.drawShip(c, art.modelOf(inp), ...px(inp.q, inp.r), size, { open: roofsOff() });
          c.globalAlpha = 1;
        }
      }
      for (const out of puzzle.outputs) art.drawBlueprint(c, art.modelOf(out), ...px(out.q, out.r), size);
      const chosen = (kind, i) => !sim && !!selected && selected.kind === kind && selected.index === i;
      design.tracks.forEach((t, i) => art.drawTrack(c, size, t.cells.map(([q, r]) => px(q, r)), isLoop(t), chosen('track', i)));
      art.drawTools(c, size, design.glyphs.map((gl, i) => ({ type: gl.type, pts: glyphCells(gl).map(([q, r]) => px(q, r)), selected: chosen('glyph', i) })));
      for (const inp of puzzle.inputs) if (inp.once) tag(inp, 'ONCE', '#62e6a6');
      if (puzzle.outputs.length > 1) puzzle.outputs.forEach((out, i) => tag(out, `SHIP ${i + 1}`, '#f3e3b4'));
    }

    function draw() {
      if (!puzzle) return;
      const vw = viewW || boardWrap.clientWidth;
      const vh = viewH || boardWrap.clientHeight;
      if (vw < 1 || vh < 1) return;
      drawStill(vw, vh);

      const linear = sim ? Math.min(1, anim) : 1;
      const t = linear * linear * (3 - 2 * linear); // arms ease in and out of every step
      const open = roofsOff();
      const arms = sim ? sim.arms : design.arms;
      const poses = arms.map((arm, i) => armPose(arm, i, t));
      const color = (i) => ARM_COLORS[i % ARM_COLORS.length];

      // Arms under the ships, then their grippers on top.
      arms.forEach((arm, i) => {
        const sel = !sim && !!selected && selected.kind === 'arm' && selected.index === i;
        art.drawArm(g, size, arm.type, poses[i].base, poses[i].angle, poses[i].len * SQ3 * size, color(i), i + 1, sel);
      });

      if (sim) {
        const moving = !!transition && t < 1;
        const links = new Set(sim.bonds);
        if (moving) {
          for (const k of transition.joined) links.delete(k);
          for (const k of transition.split) if (!transition.joined.includes(k)) links.add(k);
        }
        const ships = shipsOf([...sim.atoms.values()], links);
        const fresh = moving ? ships.filter((s) => s.rooms.every((a) => a.born)) : [];
        // New arrivals fade in last thing, once whatever stood on the pad has gone.
        for (const s of fresh) {
          g.globalAlpha = Math.max(0, Math.min(1, (linear - 0.4) / 0.5));
          if (g.globalAlpha > 0) drawFleetShip(s, t, open);
        }
        g.globalAlpha = 1;
        for (const s of ships) if (!fresh.includes(s)) drawFleetShip(s, t, open);
        if (moving) for (const gone of transition.removed) drawLeaving(gone, linear, open);
        if (moving) for (const [q, r] of transition.flashes) art.drawBurst(g, size, ...px(q, r), linear);
      }

      arms.forEach((arm, i) => {
        gripAngles(arm, poses[i]).forEach((a, gi) => art.drawClamp(g, size, ...gripPoint(poses[i], a), a, !!sim && arm.held[gi] != null, color(i)));
      });

      // Crash marker.
      if (sim && sim.crash) {
        const [x, y] = px(sim.crash.q, sim.crash.r);
        const r = size * 0.95 + Math.sin(performance.now() / 120) * 3;
        for (const [w, col] of [[9, 'rgba(6,9,14,.8)'], [4, '#ff4d4d']]) {
          g.strokeStyle = col;
          g.lineWidth = w;
          art.disc(g, x, y, r);
          g.stroke();
        }
      }
      // Placement and drag ghosts: the whole part, turned the way it will go down.
      if (!sim && hover && !viewW) {
        if (placing === 'track') {
          g.globalAlpha = 0.6;
          art.drawTrack(g, size, [px(...hover)], false, true);
          g.globalAlpha = 1;
        } else if (placing) {
          const ghost = PARTS[placing].kind === 'arm' ? { type: placing, q: hover[0], r: hover[1], dir: placeRot, len: placeLen } : { type: placing, q: hover[0], r: hover[1], o: placeRot };
          drawGhost(ghost, null);
        } else if (drag && drag.part && (drag.moved || drag.rot)) {
          drawGhost(dragTarget(hover).turned, drag.part);
        }
      }
    }

    // ================================================================ GIF export
    // Replays the current design from cycle 0 on an offscreen canvas and encodes it with
    // games/_shared/gif.js. The live board is left alone: the recording's sim, design and view
    // are swapped in around each batch of frames and swapped back out before anything else runs.
    const GIF_MAX_W = 640;
    const GIF_MAX_H = 420;
    const GIF_MIN_W = 440;
    const GIF_FOOT = 26;
    const GIF_MAX_CYCLES = 200;
    const GIF_BG = '#04070c';
    let viewW = 0; // the view size draw() uses while drawing a GIF frame (0 = the board's)
    let viewH = 0;
    let gifJob = null; // { cancelled } while recording
    let gifUrl = null;
    let lastGif = null;
    signal.addEventListener('abort', () => {
      if (gifJob) gifJob.cancelled = true;
      if (gifUrl) URL.revokeObjectURL(gifUrl);
    });

    /** Run fn with a recording's sim, design and view in place of the live ones. */
    function withRec(rec, fn) {
      const live = { sim, transition, grow, anim, g, size, ox, oy, viewW, viewH, design, running, message, msgTimer, history };
      ({ sim, transition, grow, anim, g, size, ox, oy } = rec);
      viewW = rec.w;
      viewH = rec.h;
      design = rec.design;
      running = false;
      try {
        return fn();
      } finally {
        rec.sim = sim;
        rec.transition = transition;
        rec.grow = grow;
        rec.anim = anim;
        ({ sim, transition, grow, anim, g, size, ox, oy, viewW, viewH, design, running, message, msgTimer, history } = live);
      }
    }

    /** A replay of `snapshot` from the start, drawn with the given view. */
    function newReplay(snapshot, view) {
      const rec = { design: snapshot, sim: null, transition: null, grow: new Map(), anim: 1, sub: 0, ...view };
      withRec(rec, () => startSim());
      return rec;
    }

    /** Move a replay on one frame (F frames per cycle). False once the run is over. */
    function replayNext(rec, F) {
      return withRec(rec, () => {
        if (transition && rec.sub < F) {
          rec.sub += 1;
          anim = rec.sub / F;
          growJoins(1 / F);
          return true;
        }
        if (sim.done || sim.crash || sim.cycle >= GIF_MAX_CYCLES) return false;
        transition = cycle();
        noteJoins(transition);
        rec.sub = 1;
        anim = 1 / F;
        growJoins(1 / F);
        return true;
      });
    }

    // Yield to the page between batches. A message, unlike setTimeout, isn't slowed to once a
    // second when the tab is in the background.
    const nextTick = () =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => (channel.port1.close(), resolve());
        channel.port2.postMessage(0);
      });

    async function makeGif() {
      if (gifJob || !puzzle) return;
      if (!design.arms.length) return flashMsg('Place an arm first.');
      const problem = programProblem();
      if (problem) return flashMsg(problem);
      const job = { cancelled: false };
      gifJob = job;
      running = false;
      render();
      const bar = h('progress', { class: 'aw-gifbar', max: '1', value: '0' });
      const label = h('p', { class: 'aw-hint' }, 'Running the design…');
      overlay.show({
        kicker: 'Save as GIF',
        title: 'Recording',
        text: 'Replaying this design from the start. Your board stays as it is.',
        content: h('div', {}, bar, label),
        buttons: [{ label: 'Cancel', onClick: () => ((job.cancelled = true), overlay.hide()) }],
      });
      try {
        await kit.script('games/_shared/gif.js');
        const res = await recordGif(job, (value, text) => {
          bar.value = value;
          label.textContent = text;
        });
        if (res && !job.cancelled) showGif(res);
      } catch (err) {
        if (!job.cancelled) {
          overlay.show({
            title: 'Couldn’t make the GIF',
            text: String((err && err.message) || err),
            buttons: [{ label: 'Close', primary: true, onClick: () => overlay.hide() }],
          });
        }
      } finally {
        if (gifJob === job) gifJob = null;
        render();
      }
    }

    async function recordGif(job, progress) {
      const snapshot = JSON.parse(JSON.stringify(design));
      const at = puzzle;
      const stop = () => job.cancelled || puzzle !== at || signal.aborted;
      let deadline = performance.now() + 25;
      const breathe = async () => {
        if (performance.now() < deadline) return;
        await nextTick();
        deadline = performance.now() + 25;
      };

      // 1. Run it once to learn its length and how far atoms and arms reach (in hex-size units).
      const unit = { g: h('canvas').getContext('2d'), size: 1, ox: 0, oy: 0, w: 1, h: 1 };
      const probe = newReplay(snapshot, unit);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      const see = ([x, y]) => {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      };
      const reach = () =>
        withRec(probe, () => {
          const t = Math.min(1, anim);
          sim.arms.forEach((arm, i) => {
            const pose = armPose(arm, i, t);
            see(pose.base);
            for (const off of PARTS[arm.type].grippers) {
              const a = pose.angle + (off * Math.PI) / 3;
              see([pose.base[0] + Math.cos(a) * pose.len * SQ3, pose.base[1] + Math.sin(a) * pose.len * SQ3]);
            }
          });
          for (const a of sim.atoms.values()) see(atomPos(a, t));
        });
      withRec(probe, () => {
        const cells = [...puzzle.inputs, ...puzzle.outputs].flatMap(pieceCells);
        for (const gl of design.glyphs) cells.push(...glyphCells(gl));
        for (const t of design.tracks) cells.push(...t.cells);
        for (const a of design.arms) cells.push([a.q, a.r]);
        for (const [q, r] of cells) see(px(q, r));
      });
      reach();
      while (replayNext(probe, 2)) {
        reach();
        await breathe();
        if (stop()) return null;
      }
      const end = probe.sim;
      const cycles = end.cycle;

      // 2. Frame it: hex size so the whole run fits, plus a caption strip.
      x0 -= 1.3;
      x1 += 1.3;
      y0 -= 1.8; // room for the ONCE / OUT labels above a cell
      y1 += 1.3;
      const s = Math.max(5, Math.min(26, GIF_MAX_W / (x1 - x0), GIF_MAX_H / (y1 - y0)));
      const W = Math.max(GIF_MIN_W, Math.ceil((x1 - x0) * s));
      const BH = Math.ceil((y1 - y0) * s);
      const H = BH + GIF_FOOT;
      const canvas = h('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const view = { g: ctx, size: s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: -y0 * s, w: W, h: BH };
      const F = cycles <= 40 ? 6 : cycles <= 100 ? 4 : 3; // frames per cycle; a cycle lasts 0.24 s
      const delay = 24 / F;
      const goal = at.outputs.reduce((n, o) => n + o.count, 0);
      const name = at.lab ? at.name : `${PUZZLES.indexOf(at) + 1}. ${at.name}`;
      const ending = end.done
        ? { text: `Solved · ${cycles} cycles · ${costOf(snapshot)} cost · ${end.area.size} area`, color: '#46d369' }
        : end.crash
          ? { text: `Crashed at cycle ${cycles}: ${end.crash.text}`, color: '#ff6b6b' }
          : { text: `First ${cycles} cycles (not finished)`, color: '#ffd166' };

      const paint = (rec, last) => {
        ctx.clearRect(0, 0, W, H);
        withRec(rec, () => draw());
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = GIF_BG;
        ctx.fillRect(0, 0, W, BH);
        ctx.globalCompositeOperation = 'source-over';
        const made = rec.sim.produced.reduce((n, v) => n + v, 0);
        const right = last ? ending : { text: `Cycle ${rec.sim.cycle} · made ${made}/${goal}`, color: '#e9ecef' };
        ctx.fillStyle = '#0a1019';
        ctx.fillRect(0, BH, W, GIF_FOOT);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fillRect(0, BH, W, 1);
        ctx.font = `700 13px ${art.FONT}`;
        ctx.textBaseline = 'middle';
        const mid = BH + GIF_FOOT / 2 + 1;
        ctx.textAlign = 'right';
        ctx.fillStyle = right.color;
        ctx.fillText(right.text, W - 10, mid);
        let left = `THE SHIPYARDS · ${name}`;
        const room = W - 30 - ctx.measureText(right.text).width;
        while (left.length > 12 && ctx.measureText(left).width > room) left = `${left.slice(0, -2)}…`;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#9aa7bd';
        ctx.fillText(left, 10, mid);
        return ctx.getImageData(0, 0, W, H).data;
      };
      const total = 1 + cycles * F;

      // 3. Pick the palette from every other frame, then 4. encode every frame.
      const pal = WorkGames.gif.palette();
      let rec = newReplay(snapshot, view);
      let n = 0;
      let more = true;
      while (more) {
        more = replayNext(rec, F);
        if (n % 2 === 0 || !more) pal.add(paint(rec, !more), 2);
        n += 1;
        progress((0.3 * n) / total, `Choosing colours… ${Math.round((100 * n) / total)}%`);
        await breathe();
        if (stop()) return null;
      }
      const seeds = [GIF_BG, '#0a1019', '#121b2a', '#141d2d', '#46d369', '#62e6a6', '#0c2a20', '#f3e3b4', '#2a2516', '#ffd166', '#e9ecef', '#ff4d4d', '#ff6b6b', '#ee7b4d', '#9aa7bd', '#ffffff', art.SILVER, art.BLACK];
      const seen = new Set([...at.inputs, ...at.outputs].flatMap((p) => p.atoms.map((a) => a[2])));
      if (seen.has('Fe') || seen.has('Cu') || seen.has('Ag')) METALS.forEach((el) => seen.add(el));
      const hex6 = (rgba) => `#${rgba.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
      for (const el of seen) seeds.push(...[0, -0.34, -0.62].map((k) => hex6(art.tint(art.ROOMS[el].color, k))));
      seeds.push(...ARM_COLORS.slice(0, snapshot.arms.length));
      for (const type of new Set(snapshot.glyphs.map((gl) => gl.type))) seeds.push(art.TOOLS[type], hex6(art.tint(art.TOOLS[type], -0.78)));
      const enc = WorkGames.gif.encoder(W, H, pal.build(seeds));
      rec = newReplay(snapshot, view);
      enc.add(paint(rec, false), 60); // hold the start for a moment
      n = 1;
      more = true;
      while (more) {
        more = replayNext(rec, F);
        enc.add(paint(rec, !more), delay);
        n += 1;
        progress(0.3 + (0.7 * n) / total, `Encoding frame ${n} of ${total}…`);
        await breathe();
        if (stop()) return null;
      }
      enc.hold(250); // and the end
      const blob = enc.finish();
      const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      return { blob, png, name, w: W, h: H, frames: enc.frames, cycles, done: end.done, crash: !!end.crash, summary: ending.text, fileName: `shipyards-${slug}-${cycles}-cycles.gif` };
    }

    function showGif(res) {
      lastGif = res;
      if (gifUrl) URL.revokeObjectURL(gifUrl);
      gifUrl = URL.createObjectURL(res.blob);
      const kb = res.blob.size < 1e6 ? `${Math.max(1, Math.round(res.blob.size / 1024))} KB` : `${(res.blob.size / 1048576).toFixed(1)} MB`;
      const note = h('p', { class: 'aw-hint aw-gifnote' }, 'Browsers can only copy still pictures, so Copy puts the last frame on the clipboard. To share the animation, download the GIF and attach the file.');
      overlay.show({
        kicker: 'GIF ready',
        title: res.name,
        text: res.summary,
        content: h(
          'div',
          { class: 'aw-gifbox' },
          h('img', { class: 'aw-gif', src: gifUrl, width: String(res.w), height: String(res.h), alt: `Replay of the design: ${res.summary}` }),
          h('p', { class: 'aw-hint' }, `${res.w}×${res.h} · ${res.frames} frames · ${kb}`),
          note,
        ),
        buttons: [
          { label: 'Download GIF', primary: true, onClick: () => downloadGif(res) },
          { label: 'Copy still', onClick: () => copyStill(res, note) },
          { label: 'Close', onClick: () => overlay.hide() },
        ],
      });
    }

    function downloadGif(res) {
      const a = h('a', { href: gifUrl, download: res.fileName, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
    }

    async function copyStill(res, note) {
      try {
        if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === 'undefined') throw new Error('this browser can’t copy pictures');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': res.png })]);
        note.textContent = 'Copied the last frame as a picture. For the animation, use Download GIF.';
      } catch (err) {
        note.textContent = `Couldn’t copy: ${(err && err.message) || err}. Use Download GIF instead.`;
      }
    }

    // ================================================================ input
    let hover = null;
    let wheelAcc = 0;
    let drag = null; // { part, start: [q, r], moved } or { track: true } or { pan: true, ... }
    const startPan = (e, deselect) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { pan: true, x0: e.clientX, y0: e.clientY, cx: cam.x, cy: cam.y, moved: false, deselect };
    };
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        const roam = canPan();
        // Middle-drag pans; so does dragging empty space (or anything while running).
        if (roam && (e.button === 1 || (e.button === 0 && sim))) {
          e.preventDefault();
          return startPan(e, false);
        }
        if (e.button !== 0 || sim) return;
        const c = toCell(e);
        if (roam && !placing && (!c || !partAt(c[0], c[1]))) {
          selected = null;
          cursor = null;
          render();
          return startPan(e, true);
        }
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
          drag = { part, start: c, moved: false, rot: 0 };
        }
        render();
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        hover = toCell(e);
        if (drag && drag.pan) {
          const dx = e.clientX - drag.x0;
          const dy = e.clientY - drag.y0;
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
          cam.x = drag.cx - dx / cam.zoom;
          cam.y = drag.cy - dy / cam.zoom;
          applyView();
          return;
        }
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
        if (drag && drag.part && (drag.moved || drag.rot) && c) {
          const t = dragTarget(c);
          movePart(drag.part, t.q, t.r, drag.rot);
        }
        drag = null;
      },
      { signal },
    );
    canvas.addEventListener('pointerleave', () => (hover = null), { signal });
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (turningSomething()) {
          // Scrolling turns the part being placed or dragged, one notch per step.
          e.preventDefault();
          wheelAcc += e.deltaY;
          if (Math.abs(wheelAcc) >= 40) {
            turnPending(wheelAcc > 0 ? 1 : -1);
            wheelAcc = 0;
          }
          return;
        }
        if (!puzzle) return;
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
      },
      { signal, passive: false },
    );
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
      if (k === 'Equal' || k === 'NumpadAdd') return zoomBy(1.25);
      if (k === 'Minus' || k === 'NumpadSubtract') return zoomBy(1 / 1.25);
      if (k === 'Digit0' || k === 'Numpad0') return (cam.fit = true), applyView();
      if (turningSomething()) {
        if (k === 'KeyQ') return turnPending(event.shiftKey ? -1 : 1);
        if (placing && PARTS[placing].kind === 'arm' && (k === 'BracketLeft' || k === 'BracketRight')) {
          placeLen = Math.min(MAX_LEN, Math.max(1, placeLen + (k === 'BracketRight' ? 1 : -1)));
          return;
        }
      }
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
      if (grow.size) growJoins((dt * speed) / 0.42);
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
    // Puzzles solved before there was a ship log count too.
    if (!storage.get('log', null)) for (const id of storage.get('solved', [])) if (PUZZLES.some((p) => p.id === id)) logShips(PUZZLES.find((p) => p.id === id));
    const lastId = storage.get('last', null);
    const lastLab = typeof lastId === 'string' && lastId.startsWith('lab:') ? parseLabCode(lastId.slice(4)) : null;
    loadPuzzle(lastLab ? labPuzzle(lastLab) : PUZZLES.find((p) => p.id === lastId) || PUZZLES[0]);
    showPuzzles();

    if (/[?&]debug\b/.test(location.search)) {
      window.__atomWorks = {
        PUZZLES,
        labPuzzle,
        labCode,
        parseLabCode,
        showLab,
        showLog,
        shipKey,
        shipClass,
        art,
        get size() {
          return size;
        },
        get cam() {
          return cam;
        },
        loadLab(settings, solution) {
          loadPuzzle(labPuzzle(settings));
          if (solution) {
            design = JSON.parse(JSON.stringify({ arms: [], glyphs: [], tracks: [], ...solution }));
            for (const arm of design.arms) arm.prog = Array.from({ length: STEPS }, (_, i) => arm.prog[i] || '');
            saveDesign();
            render();
          }
        },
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
        get slots() {
          return slots;
        },
        get lastGif() {
          return lastGif;
        },
        get recording() {
          return !!gifJob;
        },
        makeGif,
        expandProgram,
        run(maxCycles = 800) {
          if (!startSim()) return { done: false, problem: message };
          while (!sim.done && !sim.crash && sim.cycle < maxCycles) cycle();
          return { done: sim.done, crash: sim.crash, cycle: sim.cycle, produced: sim.produced, area: sim.area.size, cost: costOf(design) };
        },
        /** Molecules after each of the first n cycles (* = held). For designing puzzles. */
        trace(n = 30) {
          if (!startSim()) return [message];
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
