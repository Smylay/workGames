// Blackseam level parser: turns a level definition (maps.js) into the flat arrays the rules, the renderer and the tests use.
// Plain JS with no DOM, so a Node test can use it too.
//
// A level is either ASCII rows (`map`) or a size and a list of rooms cut out of the rock (`size`, and zones with `cut`), with
// single cells filled in from `put`: { h: '12,4 13,6', D: '20,8' }. The letters are the same in both:
//   #  wall in the zone's default texture    1-9 wall texture (1 rock 2 brick 3 timber 4 plate 5 concrete 6 ore 7 pipes 8 flesh 9 hazard)
//   L  lit lamp panel (wall)                 space  solid rock        .  floor        ~  slag (burns)       =  sludge (burns, mildly)
//   D  door    Q  crimson door    W  cobalt door    Z  brass door    ?  secret door    X  exit switch (wall)
//   @  player start
//   monsters   h hollowed  f foreman  s slagger  r rockjaw  g gloamer  (UPPER CASE = only on Veteran and Nightmare)   B boss
//   items      ! tonic  + medkit  v vest  p plate  a bullets  e shells  c charges  l cells  q satchel
//              y scattergun  i spinner  t thumper  u sunlamp   K crimson key  N cobalt key  Y brass key
//   decor      o barrel  O burning barrel  | lamp  P post  x crate  d corpse  * gibs
//
// Heights (all in blocks; one block is as wide as a cell). Each cell has a floor and a ceiling, and may have a slab
// between them (a bridge or gallery) that splits it into two storeys. Zones are applied in order. A zone can set:
//   cut / rock  true: hollow the cells out, or fill them in again
//   f  floor height        c  ceiling height        h  ceiling as so much above the floor
//   ramp: ['x' | 'y', from, to]   the floor climbs one step per cell across the zone
//   slab: [underside, top, flat]  a bridge or gallery        noslab  true: take it away again
//   hazard: 'slag' | 'sludge'     a pool, at the zone's own floor height
//   side  wall texture for the sides of raised floor        up: [height, texture]  another wall texture above a height
//   lamp: [colour, strength, reach, spacing]   a grid of hanging lamps
//   secret  true, or { z, how }: counts as found when the player stands in it (above height z). how: 'open' if anyone can
//           walk or jump there and it is only out of sight
// above lists things that stand on a slab, lamps the lamps ([x, y, z, colour, strength, reach, kind, on]; one with `on` is
// dark until that signal comes) and deco the scenery (see models.js). A def with no lamps at all gets a grid of them.
//
// The machines (machines.js has the rules, and explains signals):
//   panels    [x, y, kind, id, { glyph, dots, text, time, n, start, z, up, face, lit, size }]   kind: button lever dial target sign note plunger
//   puzzles   { out, order | all | set | wires | enter | clear | taken | boss, say, wrong, quiet }
//   gates     { at, on, hidden, say }                      cracks  { at, on }
//   lifts     { r, lo, hi, on, down, speed }               no `on`: it rises when you step on it
//   pools     { r, hi, lo, kind, on, fills, speed }        a pool that drains (or fills) over whatever floor lies below it
//   crushers  { r, gap, wait, phase, stop }    belts { r, dx, dy, speed, stop }    vents { r, up, on }
//   tubs      { at, to }  on rails between the two         plates { at, id }           skips { at, z, on }
//
// What a body can climb: 0.3 by walking, about 0.6 by jumping, 1.2 by jumping and pulling up, 2 or so with a blast.
// Two rules every level keeps, and the tests check: falling never kills and every pit has a way out, and no key, door
// or exit needs more than walking, dropping, riding and working the machines. Jumps and blasts are for shortcuts and secrets.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  const DOORS = { D: { kind: 'plain', tex: 10 }, Q: { kind: 'crimson', tex: 11, key: 'crimson' }, W: { kind: 'cobalt', tex: 12, key: 'cobalt' }, Z: { kind: 'brass', tex: 13, key: 'brass' }, '?': { kind: 'secret', tex: 0 } };
  const ITEMS = { '!': 'tonic', '+': 'medkit', v: 'vest', p: 'plate', a: 'bullets', e: 'shells', c: 'charges', l: 'cells', q: 'satchel', y: 'scattergun', i: 'spinner', t: 'thumper', u: 'sunlamp', K: 'keyCrimson', N: 'keyCobalt', Y: 'keyBrass' };
  const MONSTERS = { h: 'hollowed', f: 'foreman', s: 'slagger', r: 'rockjaw', g: 'gloamer', B: 'motherlode' };
  const DECOR = { o: 'barrel', O: 'fireBarrel', '|': 'lamp', P: 'post', x: 'crate', d: 'corpse', '*': 'gibs' };
  const FLAT_ID = { dirt: 1, gravel: 2, tile: 3, plank: 4, grate: 5, slag: 6, sludge: 7, rock: 8, beams: 9, panel: 10, sky: 11 };

  const PANELS = { button: 1, lever: 1, dial: 1, target: 1, sign: 1, note: 1, plunger: 1 };
  // what a button, dial or sign can show; a panel's glyph is a place in this list
  const GLYPHS = ['pick', 'lamp', 'drop', 'gear', 'bird', 'bell'];

  // lamp colours
  const COLOURS = { warm: [1, 0.6, 0.26], fire: [1, 0.46, 0.14], cool: [0.75, 0.88, 1], ice: [0.4, 0.8, 1], green: [0.35, 1, 0.7], red: [1, 0.22, 0.16], white: [1, 0.92, 0.78] };
  // how high rooms are when a zone does not say, by what the ceiling is made of
  const ROOM = { rock: 1.5, beams: 1.8, panel: 1.35, sky: 4.5 };

  /** Turn a level definition into flat typed arrays the game and the tests both use. */
  function parse(def) {
    const rows = def.map;
    const h = rows ? rows.length : def.size[1];
    const w = rows ? rows[0].length : def.size[0];
    if (rows) rows.forEach((r, y) => {
      if (r.length !== w) throw new Error(`${def.id}: row ${y} is ${r.length} wide, expected ${w}`);
    });
    const n = w * h;
    const L = {
      id: def.id, name: def.name, w, h, par: def.par || 300, text: def.text || {}, sky: false,
      solid: new Uint8Array(n), wall: new Uint8Array(n), floor: new Uint8Array(n), ceil: new Uint8Array(n), dark: new Uint8Array(n), flick: new Uint8Array(n), hazard: new Uint8Array(n),
      flo: new Float32Array(n), cei: new Float32Array(n), slab: new Uint8Array(n), sLo: new Float32Array(n), sHi: new Float32Array(n),
      plain: new Uint8Array(n), base: new Uint8Array(n), side: new Uint8Array(n), upZ: new Float32Array(n).fill(99), upT: new Uint8Array(n),
      doorAt: new Int16Array(n), doors: [], things: [], switches: [], secretZones: [], lifts: [], lamps: [], powered: [], deco: def.deco || [], start: null,
      panels: [], panelAt: new Int16Array(n), puzzles: def.puzzles || [], gates: [], cracks: [], crushers: [], belts: [], vents: [], tubs: [], plates: [], skips: [],
      pools: [], poolAt: new Int16Array(n), bed: null, // bed: the floor under a pool that can drain
    };
    const cut = new Uint8Array(n);
    const inMap = ([x0, y0, x1, y1]) => x0 >= 0 && y0 >= 0 && x1 < w && y1 < h && x0 <= x1 && y0 <= y1;
    const base = def.base || {};
    // zones first: they say what each cell is made of
    const zoneWall = new Uint8Array(n).fill(base.wall || 1);
    for (let i = 0; i < n; i++) {
      L.floor[i] = FLAT_ID[base.floor || 'gravel'];
      L.ceil[i] = FLAT_ID[base.ceil || 'rock'];
      L.dark[i] = base.light === undefined ? 14 : base.light;
      L.flo[i] = base.f || 0;
      L.cei[i] = L.flo[i] + (base.h || ROOM[base.ceil || 'rock']);
    }
    for (const z of def.zones || []) {
      const [x0, y0, x1, y1] = z.r;
      if (!inMap(z.r)) throw new Error(`${def.id}: zone ${z.r} is not on the map`);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * w + x;
          if (z.cut) {
            cut[i] = 1;
            L.hazard[i] = L.slab[i] = 0;
          }
          if (z.rock) cut[i] = 0;
          if (z.noslab) L.slab[i] = 0;
          if (z.hazard) {
            L.hazard[i] = z.hazard === 'slag' ? 1 : 2;
            L.floor[i] = FLAT_ID[z.hazard];
          } else if (z.floor) L.hazard[i] = 0;
          if (z.floor) L.floor[i] = FLAT_ID[z.floor];
          if (z.ceil) L.ceil[i] = FLAT_ID[z.ceil];
          if (z.light !== undefined) L.dark[i] = z.light;
          if (z.wall) zoneWall[i] = z.wall;
          if (z.flicker) L.flick[i] = z.flicker;
          if (z.f !== undefined) L.flo[i] = z.f;
          if (z.ramp) {
            const [axis, a, b] = z.ramp;
            const t = axis === 'x' ? (x - x0) / Math.max(1, x1 - x0) : (y - y0) / Math.max(1, y1 - y0);
            L.flo[i] = a + (b - a) * t;
          }
          if (z.c !== undefined) L.cei[i] = z.c;
          else if (z.h) L.cei[i] = L.flo[i] + z.h;
          else if (z.ceil) L.cei[i] = L.flo[i] + ROOM[z.ceil];
          if (z.slab) {
            L.sLo[i] = z.slab[0];
            L.sHi[i] = z.slab[1];
            L.slab[i] = FLAT_ID[z.slab[2] || 'grate'];
          }
          if (z.side) L.side[i] = z.side;
          if (z.up) {
            L.upZ[i] = z.up[0];
            L.upT[i] = z.up[1];
          }
        }
      }
      if (z.secret) L.secretZones.push({ x0, y0, x1, y1, z: z.secret.z === undefined ? -99 : z.secret.z, how: z.secret.how || '' });
    }
    // cells
    const sink = base.sink === undefined ? 0.15 : base.sink; // pools lie a little below the floor around them
    /** Put one map letter in its cell. */
    function cell(ch, x, y) {
      const i = y * w + x;
      if (!inMap([x, y, x, y])) throw new Error(`${def.id}: '${ch}' at ${x},${y} is not on the map`);
      if (ch === '#') { L.solid[i] = 1; L.wall[i] = zoneWall[i]; L.plain[i] = 1; } // plain: takes the look of the room it faces
      else if (ch === ' ') { L.solid[i] = 1; L.wall[i] = 1; }
      else if (ch >= '1' && ch <= '9') { L.solid[i] = 1; L.wall[i] = +ch; L.plain[i] = 0; }
      else if (ch === 'L') { L.solid[i] = 1; L.wall[i] = 16; }
      else if (ch === 'X') { L.solid[i] = 1; L.wall[i] = 14; L.switches.push({ x, y, cell: i }); }
      else if (DOORS[ch]) door(x, y, DOORS[ch]);
      else if (ch === '.') { /* floor */ }
      else if (ch === '~') { L.hazard[i] = 1; L.floor[i] = FLAT_ID.slag; L.flo[i] -= sink; }
      else if (ch === '=') { L.hazard[i] = 2; L.floor[i] = FLAT_ID.sludge; L.flo[i] -= sink; }
      else if (ch === '@') L.start = { x: x + 0.5, y: y + 0.5, angle: ((def.angle === undefined ? 0 : def.angle) * Math.PI) / 180 };
      else if (L.solid[i]) throw new Error(`${def.id}: '${ch}' at ${x},${y} is inside the rock`);
      else place(ch, x, y, L.flo[i]);
    }
    function door(x, y, d) {
      const i = y * w + x;
      L.solid[i] = 2;
      const it = { x, y, cell: i, kind: d.kind, key: d.key || null, tex: d.tex, secret: d.kind === 'secret', axis: 0, open: 0, dir: 0, timer: 0 };
      L.doors.push(it);
      L.doorAt[i] = L.doors.length;
      return it;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cell(rows ? rows[y][x] : cut[y * w + x] ? '.' : '#', x, y);
    // the parts of machines that take up cells come before the things that may stand beside them
    /** [[x, y], ...] from '1,2 3,4' */
    const spots = (list) => list.trim().split(/\s+/).map((q) => q.split(',').map(Number));
    for (const [x, y, kind, id, o] of def.panels || []) {
      const i = y * w + x;
      if (!PANELS[kind]) throw new Error(`${def.id}: unknown panel '${kind}'`);
      if (L.solid[i] !== 1) throw new Error(`${def.id}: panel ${id || kind} at ${x},${y} must be in a wall`);
      L.wall[i] = 20;
      L.plain[i] = 0;
      L.panels.push({ x, y, cell: i, kind, id: id || '', glyph: 0, dots: 0, text: '', time: 0, n: 6, up: false, ...o, state: (o && o.start) || 0, locked: false, left: 0, z: o && o.z !== undefined ? o.z : null });
      L.panelAt[i] = L.panels.length;
    }
    for (const g of def.gates || []) {
      const d = door(g.at[0], g.at[1], { kind: 'gate', tex: 17 });
      d.secret = !!g.hidden;
      d.open = 0;
      L.gates.push({ ...g, door: d, kept: false });
    }
    for (const c of def.cracks || []) {
      const d = door(c.at[0], c.at[1], { kind: 'crack', tex: 1 });
      d.secret = true;
      L.cracks.push({ ...c, door: d });
    }
    for (const [ch, list] of Object.entries(def.put || {})) for (const [x, y] of spots(list)) cell(ch, x, y);
    /** A monster, pickup or prop from its map letter, standing at height z. */
    function place(ch, x, y, z) {
      const at = { x: x + 0.5, y: y + 0.5, z, cx: x, cy: y };
      const low = ch.toLowerCase();
      if (ch === 'B') L.things.push({ kind: 'monster', type: 'motherlode', ...at, tier: 0 });
      else if (MONSTERS[low]) L.things.push({ kind: 'monster', type: MONSTERS[low], ...at, tier: ch === low ? 0 : 2 });
      else if (ITEMS[ch]) L.things.push({ kind: 'item', type: ITEMS[ch], ...at, tier: 0 });
      else if (DECOR[ch]) L.things.push({ kind: 'decor', type: DECOR[ch], ...at, tier: 0 });
      else throw new Error(`${def.id}: unknown character '${ch}' at ${x},${y}`);
    }
    const above = Array.isArray(def.above || []) ? def.above || [] : Object.entries(def.above).flatMap(([ch, list]) => spots(list).map(([x, y]) => [x, y, ch]));
    for (const [x, y, ch] of above) {
      if (!L.slab[y * w + x]) throw new Error(`${def.id}: nothing to stand on above ${x},${y}`);
      place(ch, x, y, L.sHi[y * w + x]);
    }
    for (const lf of def.lifts || []) {
      const [x0, y0, x1, y1] = lf.r;
      const cells = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(y * w + x);
      const z = lf.down ? lf.hi : lf.lo;
      for (const i of cells) L.flo[i] = z;
      L.lifts.push({ speed: 1.3, on: null, down: false, ...lf, x0, y0, x1, y1, cells, z, pz: z, dir: 0, timer: 0 });
    }
    const cellsOf = (r) => {
      const [x0, y0, x1, y1] = r.length === 2 ? [r[0], r[1], r[0], r[1]] : r;
      if (!inMap([x0, y0, x1, y1])) throw new Error(`${def.id}: machine at ${r} is not on the map`);
      const cells = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (L.solid[y * w + x] === 0) cells.push(y * w + x);
      return { x0, y0, x1, y1, cells };
    };
    L.bed = L.flo.slice();
    for (const q of def.pools || []) {
      const at = cellsOf(q.r);
      const deep = Math.min(...at.cells.map((i) => L.flo[i]));
      const pool = { on: null, fills: false, speed: 0.55, lo: deep - 0.08, kind: 'sludge', ...q, ...at };
      pool.hz = pool.kind === 'slag' ? 1 : 2;
      pool.z = pool.pz = pool.fills ? pool.lo : pool.hi;
      L.pools.push(pool);
      for (const i of at.cells) {
        L.poolAt[i] = L.pools.length;
        L.flo[i] = Math.max(L.bed[i], pool.z);
        L.hazard[i] = pool.z > L.bed[i] + 0.01 ? pool.hz : 0;
      }
    }
    for (const q of def.crushers || []) {
      const at = cellsOf(q.r);
      L.crushers.push({ gap: 0.14, wait: 1.5, phase: 0, stop: null, ...q, ...at, top: L.cei[at.cells[0]], bottom: L.flo[at.cells[0]] + (q.gap || 0.14), k: 0, pk: 0, t: q.phase || 0, hit: 0 });
    }
    for (const q of def.belts || []) L.belts.push({ dx: 0, dy: 0, speed: 1.6, stop: null, ...q, ...cellsOf(q.r) });
    for (const q of def.vents || []) L.vents.push({ on: null, ...q, ...cellsOf(q.r) });
    for (const q of def.plates || []) L.plates.push({ ...q, cell: q.at[1] * w + q.at[0], down: false });
    for (const q of def.skips || []) L.skips.push({ r: 1.4, dmg: 260, ...q, x: q.at[0], y: q.at[1], fallen: 0 });
    for (const q of def.tubs || []) L.tubs.push({ x: q.at[0] + 0.5, y: q.at[1] + 0.5, tx: q.to[0] + 0.5, ty: q.to[1] + 0.5 });
    if (!L.start) throw new Error(`${def.id}: no player start (@)`);
    L.start.z = L.flo[Math.floor(L.start.y) * w + Math.floor(L.start.x)];
    L.base.set(zoneWall);
    for (let i = 0; i < n; i++) if (!L.side[i]) L.side[i] = zoneWall[i];
    // doors need walls on both sides: that decides which way they slide
    for (const d of L.doors) {
      const s = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 1 : L.solid[y * w + x]);
      if (s(d.x - 1, d.y) && s(d.x + 1, d.y) && !s(d.x, d.y - 1) && !s(d.x, d.y + 1)) d.axis = 0;
      else if (s(d.x, d.y - 1) && s(d.x, d.y + 1) && !s(d.x - 1, d.y) && !s(d.x + 1, d.y)) d.axis = 1;
      else throw new Error(`${def.id}: door at ${d.x},${d.y} must have walls on exactly two opposite sides`);
      if (d.secret) {
        // looks like the wall beside it
        const a = d.axis === 0 ? [[d.x - 1, d.y], [d.x + 1, d.y]] : [[d.x, d.y - 1], [d.x, d.y + 1]];
        const nb = a.map(([x, y]) => y * w + x).find((i) => L.wall[i] > 0 && L.wall[i] < 10);
        d.tex = nb === undefined ? 1 : L.wall[nb];
        d.plain = nb === undefined || L.plain[nb] === 1;
      }
      // a doorway is one block high and stands on the higher of the two floors it joins
      const sides = d.axis === 0 ? [d.cell - w, d.cell + w] : [d.cell - 1, d.cell + 1];
      L.flo[d.cell] = L.bed[d.cell] = Math.max(L.flo[sides[0]], L.flo[sides[1]]);
      L.cei[d.cell] = L.flo[d.cell] + 1;
      L.ceil[d.cell] = FLAT_ID.panel;
      L.slab[d.cell] = 0;
    }
    // a panel is one block of a wall, standing on the floor in front of it unless it says otherwise
    for (const p of L.panels) {
      const front = [['e', p.cell + 1], ['w', p.cell - 1], ['s', p.cell + w], ['n', p.cell - w]].filter(([f, i]) => L.solid[i] === 0 && (!p.face || p.face === f)).map((q) => q[1]);
      if (front.length !== 1) throw new Error(`${def.id}: panel ${p.id || p.kind} at ${p.x},${p.y} must face exactly one open cell, not ${front.length} (say which with face: 'n', 'e', 's' or 'w')`);
      p.front = front[0];
      if (p.z === null) p.z = p.up ? L.sHi[p.front] : L.bed[p.front];
    }
    L.sky = Array.from(L.ceil).some((c) => c === 11);
    lights(L, def);
    return L;
  }

  /** Every lamp in the level: { x, y, z, col, k: strength, r: reach, kind, flick }. The renderer bakes their light. */
  function lights(L, def) {
    const { w, h } = L;
    const add = (kind, x, y, z, col, k, r, flick) => L.lamps.push({ kind, x, y, z, col: COLOURS[col], k, r, flick: flick || 0 });
    for (const [x, y, z, col, k, r, kind, on] of def.lamps || []) {
      if (on) L.powered.push({ x, y, z, col: COLOURS[col], k, r, on });
      else add(kind || 'hang', x, y, z, col, k || 2, r || 7);
    }
    for (const z of def.zones || []) {
      if (!z.lamp) continue;
      const [col, k, r = 7, every = 6] = z.lamp;
      const [x0, y0, x1, y1] = z.r;
      const nx = Math.max(1, Math.round((x1 - x0 + 1) / every));
      const ny = Math.max(1, Math.round((y1 - y0 + 1) / every));
      for (let b = 0; b < ny; b++) {
        for (let a = 0; a < nx; a++) {
          const x = Math.floor(x0 + ((a + 0.5) * (x1 - x0 + 1)) / nx);
          const y = Math.floor(y0 + ((b + 0.5) * (y1 - y0 + 1)) / ny);
          if (L.solid[y * w + x] === 0) add('hang', x + 0.5, y + 0.5, L.cei[y * w + x] - 0.35, col, k, r, z.flicker);
        }
      }
    }
    // lit wall panels throw their light into the room beside them
    for (let i = 0; i < w * h; i++) {
      if (L.solid[i] !== 1 || L.wall[i] !== 16) continue;
      const x = i % w;
      const y = (i / w) | 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || L.solid[ny * w + nx] !== 0) continue;
        add('wall', x + 0.5 + ox * 0.62, y + 0.5 + oy * 0.62, L.flo[ny * w + nx] + 0.55, 'white', 1.5, 5);
      }
    }
    for (const t of L.things) {
      if (t.type === 'lamp') add('post', t.x, t.y, t.z + 0.86, 'warm', 1.7, 6);
      else if (t.type === 'fireBarrel') add('fire', t.x, t.y, t.z + 0.85, 'fire', 1.9, 6.5);
    }
    if (def.lamps || (def.zones || []).some((z) => z.lamp)) return;
    // the levels without a lighting plan: a hanging lamp every few cells, brighter where the zone is meant to be bright
    for (const z of def.zones || []) {
      if (z.light === undefined || z.ceil === 'sky') continue;
      const [x0, y0, x1, y1] = z.r;
      const k = 2.4 * (1 - z.light / 22);
      const nx = Math.max(1, Math.round((x1 - x0 + 1) / 6));
      const ny = Math.max(1, Math.round((y1 - y0 + 1) / 6));
      const col = { panel: 'cool', beams: 'warm', rock: 'fire' }[z.ceil] || 'warm';
      for (let b = 0; b < ny; b++) {
        for (let a = 0; a < nx; a++) {
          let x = Math.floor(x0 + ((a + 0.5) * (x1 - x0 + 1)) / nx);
          const y = Math.floor(y0 + ((b + 0.5) * (y1 - y0 + 1)) / ny);
          if (L.solid[y * w + x] !== 0 && x + 1 < w) x++;
          if (L.solid[y * w + x] !== 0) continue;
          add('hang', x + 0.5, y + 0.5, L.cei[y * w + x] - 0.3, col, k, 7, z.flicker);
        }
      }
    }
  }

  /** The loadout for starting level `index` fresh (from the level menu) instead of carrying one over from the last level. */
  BS.startKit = function startKit(index) {
    const def = BS.levels[index];
    if (index === 0 || !def.start) return null;
    const owned = [true, true, false, false, false, false];
    for (const i of def.start.weapons || []) owned[i] = true;
    return {
      health: 100, armor: def.start.armor || 0, armorType: def.start.armorType || 0, owned,
      ammo: { bullets: 50, shells: 0, charges: 0, cells: 0, ...(def.start.ammo || {}) },
      maxAmmo: { ...BS.MAX_AMMO }, weapon: def.start.weapon === undefined ? 1 : def.start.weapon,
    };
  };
  BS.levels = [];
  BS.parseLevel = parse;
  BS.levelLegend = { DOORS, ITEMS, MONSTERS, DECOR, GLYPHS };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
