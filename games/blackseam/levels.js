// Blackseam levels and the level parser. A level is ASCII rows plus rectangular "zones" that set floor, ceiling, heights,
// light and default wall for the cells they cover. The parser is plain JS with no DOM so a Node test can use it too.
//
// Row characters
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
// between them (a bridge or gallery) that splits it into two storeys. A zone can set:
//   f  floor height        c  ceiling height        h  ceiling as so much above the floor
//   ramp: ['x' | 'y', from, to]   the floor climbs one step per cell across the zone
//   slab: [underside, top, flat]  a bridge or gallery
//   side  wall texture for the sides of raised floor        up: [height, texture]  another wall texture above a height
//   sky   true: open to the night sky (the ceiling flat 'sky' does the same)
// def.above lists things that stand on a slab ([x, y, 'f']), def.lifts the moving floors, def.lamps the hanging lamps
// ([x, y, z, colour, strength, reach]) and def.deco the scenery (see models.js). A def with no lamps gets a grid of them.
//
// What a body can climb: 0.3 by walking, about 0.6 by jumping, 1.2 by jumping and pulling up, 2 or so with a blast.
// Two rules every level keeps, and the tests check: falling never kills and every pit has a way out, and no key, door
// or exit needs more than walking and dropping. Jumps and blasts are for shortcuts and secrets.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  const DOORS = { D: { kind: 'plain', tex: 10 }, Q: { kind: 'crimson', tex: 11, key: 'crimson' }, W: { kind: 'cobalt', tex: 12, key: 'cobalt' }, Z: { kind: 'brass', tex: 13, key: 'brass' }, '?': { kind: 'secret', tex: 0 } };
  const ITEMS = { '!': 'tonic', '+': 'medkit', v: 'vest', p: 'plate', a: 'bullets', e: 'shells', c: 'charges', l: 'cells', q: 'satchel', y: 'scattergun', i: 'spinner', t: 'thumper', u: 'sunlamp', K: 'keyCrimson', N: 'keyCobalt', Y: 'keyBrass' };
  const MONSTERS = { h: 'hollowed', f: 'foreman', s: 'slagger', r: 'rockjaw', g: 'gloamer', B: 'motherlode' };
  const DECOR = { o: 'barrel', O: 'fireBarrel', '|': 'lamp', P: 'post', x: 'crate', d: 'corpse', '*': 'gibs' };
  const FLAT_ID = { dirt: 1, gravel: 2, tile: 3, plank: 4, grate: 5, slag: 6, sludge: 7, rock: 8, beams: 9, panel: 10, sky: 11 };

  // lamp colours
  const COLOURS = { warm: [1, 0.6, 0.26], fire: [1, 0.46, 0.14], cool: [0.75, 0.88, 1], ice: [0.4, 0.8, 1], green: [0.35, 1, 0.7], red: [1, 0.22, 0.16], white: [1, 0.92, 0.78] };
  // how high rooms are when a zone does not say, by what the ceiling is made of
  const ROOM = { rock: 1.5, beams: 1.8, panel: 1.35, sky: 4.5 };

  /** Turn a level definition into flat typed arrays the game and the tests both use. */
  function parse(def) {
    const rows = def.map;
    const h = rows.length;
    const w = rows[0].length;
    rows.forEach((r, y) => {
      if (r.length !== w) throw new Error(`${def.id}: row ${y} is ${r.length} wide, expected ${w}`);
    });
    const n = w * h;
    const L = {
      id: def.id, name: def.name, w, h, par: def.par || 300, text: def.text || {}, sky: false,
      solid: new Uint8Array(n), wall: new Uint8Array(n), floor: new Uint8Array(n), ceil: new Uint8Array(n), dark: new Uint8Array(n), flick: new Uint8Array(n), hazard: new Uint8Array(n),
      flo: new Float32Array(n), cei: new Float32Array(n), slab: new Uint8Array(n), sLo: new Float32Array(n), sHi: new Float32Array(n),
      plain: new Uint8Array(n), base: new Uint8Array(n), side: new Uint8Array(n), upZ: new Float32Array(n).fill(99), upT: new Uint8Array(n),
      doorAt: new Int16Array(n), doors: [], things: [], switches: [], secretZones: [], lifts: [], lamps: [], deco: def.deco || [], start: null,
    };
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
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * w + x;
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
      if (z.secret) L.secretZones.push({ x0, y0, x1, y1 });
    }
    // cells
    const sink = base.sink === undefined ? 0.15 : base.sink; // pools lie a little below the floor around them
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = rows[y][x];
        const i = y * w + x;
        const cx = x + 0.5;
        const cy = y + 0.5;
        if (ch === '#') { L.solid[i] = 1; L.wall[i] = zoneWall[i]; L.plain[i] = 1; } // plain: takes the look of the room it faces
        else if (ch === ' ') { L.solid[i] = 1; L.wall[i] = 1; }
        else if (ch >= '1' && ch <= '9') { L.solid[i] = 1; L.wall[i] = +ch; }
        else if (ch === 'L') { L.solid[i] = 1; L.wall[i] = 16; }
        else if (ch === 'X') { L.solid[i] = 1; L.wall[i] = 14; L.switches.push({ x, y, cell: i }); }
        else if (DOORS[ch]) {
          L.solid[i] = 2;
          const d = DOORS[ch];
          L.doors.push({ x, y, cell: i, kind: d.kind, key: d.key || null, tex: d.tex, secret: d.kind === 'secret', axis: 0, open: 0, dir: 0, timer: 0 });
          L.doorAt[i] = L.doors.length;
        } else if (ch === '.') { /* floor */ }
        else if (ch === '~') { L.hazard[i] = 1; L.floor[i] = FLAT_ID.slag; L.flo[i] -= sink; }
        else if (ch === '=') { L.hazard[i] = 2; L.floor[i] = FLAT_ID.sludge; L.flo[i] -= sink; }
        else if (ch === '@') L.start = { x: cx, y: cy, angle: ((def.angle === undefined ? 0 : def.angle) * Math.PI) / 180 };
        else place(ch, x, y, L.flo[i]);
      }
    }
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
    for (const [x, y, ch] of def.above || []) {
      if (!L.slab[y * w + x]) throw new Error(`${def.id}: nothing to stand on above ${x},${y}`);
      place(ch, x, y, L.sHi[y * w + x]);
    }
    for (const lf of def.lifts || []) {
      const [x0, y0, x1, y1] = lf.r;
      const cells = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(y * w + x);
      for (const i of cells) L.flo[i] = lf.lo;
      L.lifts.push({ x0, y0, x1, y1, cells, lo: lf.lo, hi: lf.hi, z: lf.lo, pz: lf.lo, dir: 0, timer: 0 });
    }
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
      L.flo[d.cell] = Math.max(L.flo[sides[0]], L.flo[sides[1]]);
      L.cei[d.cell] = L.flo[d.cell] + 1;
      L.ceil[d.cell] = FLAT_ID.panel;
      L.slab[d.cell] = 0;
    }
    L.sky = Array.from(L.ceil).some((c) => c === 11);
    lights(L, def);
    return L;
  }

  /** Every lamp in the level: { x, y, z, col, k: strength, r: reach, kind, flick }. The renderer bakes their light. */
  function lights(L, def) {
    const { w, h } = L;
    const add = (kind, x, y, z, col, k, r, flick) => L.lamps.push({ kind, x, y, z, col: COLOURS[col], k, r, flick: flick || 0 });
    for (const [x, y, z, col, k, r, kind] of def.lamps || []) add(kind || 'hang', x, y, z, col, k || 2, r || 7);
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
    if (def.lamps) return;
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

  const levels = [];
  levels.push({
    id: 'pithead', name: 'Pithead', par: 300, angle: 315, rev: 2,
    text: { intro: 'PITHEAD. The lift is dead. Find the brass key.', outro: 'The lift groans. Down you go.' },
    base: { floor: 'gravel', ceil: 'rock', wall: 1, light: 16, sink: 0 },
    zones: [
      // the yard: open sky, a shed you can climb by the crates beside it
      { r: [2, 25, 14, 36], floor: 'dirt', ceil: 'sky', c: 6, wall: 3, light: 13, side: 3, up: [2, 1] },
      { r: [11, 25, 14, 28], floor: 'plank', f: 1.6 },
      { r: [9, 26, 9, 26], floor: 'plank', f: 0.5 },
      { r: [10, 26, 10, 26], floor: 'plank', f: 1.05 },
      // the lamp office, with a loft at the back
      { r: [3, 16, 13, 23], floor: 'tile', ceil: 'panel', c: 2, wall: 2, light: 12, side: 3 },
      { r: [3, 16, 5, 18], floor: 'plank', f: 0.9 },
      { r: [6, 16, 6, 18], floor: 'plank', f: 0.6 },
      { r: [7, 16, 7, 18], floor: 'plank', f: 0.3 },
      { r: [8, 20, 11, 20], floor: 'plank', f: 0.5 },
      // the low tunnel climbs to the landing
      { r: [15, 7, 17, 21], floor: 'plank', ceil: 'beams', ramp: ['y', 1.5, 0], h: 1.12, wall: 3, light: 17 },
      { r: [18, 7, 19, 7], floor: 'plank', ceil: 'beams', f: 1.5, h: 1.12, wall: 3, light: 17 },
      // the winding hall
      { r: [20, 3, 39, 18], floor: 'gravel', ceil: 'rock', c: 5.5, wall: 4, light: 15, side: 2, up: [2, 1] },
      { r: [20, 3, 23, 8], floor: 'plank', f: 1.5, side: 3 },
      { r: [20, 9, 21, 13], floor: 'plank', ramp: ['y', 1.25, 0.25], c: 5.5, side: 3 },
      { r: [25, 8, 33, 13], f: -1.2, side: 1 },
      { r: [33, 8, 33, 10], floor: 'rock', ramp: ['y', -0.3, -0.9], c: 5.5, side: 1 },
      { r: [25, 11, 25, 13], floor: 'rock', ramp: ['y', -0.9, -0.3], c: 5.5, side: 1 },
      { r: [30, 10, 31, 11], floor: 'tile', f: -0.3, side: 5 },
      { r: [27, 8, 31, 12], ceil: 'sky', c: 9 },
      { r: [27, 15, 32, 18], floor: 'plank', f: 1.5, side: 3 },
      { r: [24, 3, 39, 4], slab: [1.36, 1.5, 'grate'] },
      { r: [29, 5, 29, 14], slab: [1.38, 1.5, 'plank'] },
      { r: [38, 7, 39, 11], floor: 'grate', f: 3, side: 4, secret: true },
      { r: [36, 16, 36, 17], floor: 'plank', f: 0.5, side: 3 },
      { r: [37, 16, 37, 17], floor: 'plank', f: 1, side: 3 },
      { r: [38, 14, 39, 18], floor: 'plank', f: 1.6, side: 3 },
      { r: [40, 2, 42, 4], floor: 'tile', ceil: 'beams', h: 1.3, wall: 2, light: 15, secret: true },
      // down past the brass door to the crusher
      { r: [22, 20, 24, 24], floor: 'grate', ceil: 'beams', ramp: ['y', -0.3, -1.5], c: 1.2, wall: 4, light: 16 },
      { r: [17, 25, 38, 36], floor: 'dirt', ceil: 'rock', f: -1.5, c: 3, wall: 5, light: 16, side: 4, up: [1, 1] },
      { r: [17, 33, 20, 35], f: -1.75, side: 1 },
      { r: [26, 29, 29, 32], floor: 'grate', f: -0.5, side: 9 },
      { r: [27, 30, 28, 31], floor: 'grate', f: 0.6, side: 4 },
      { r: [25, 25, 38, 26], slab: [0.26, 0.4, 'grate'] },
    ],
    // things up on the gallery and the catwalk
    above: [[35, 3, 'f'], [38, 4, 'F'], [27, 3, 'e'], [39, 3, 'a'], [30, 25, 'f'], [35, 26, 'F'], [27, 26, '+'], [26, 25, 'a'], [33, 25, 'v']],
    lifts: [{ r: [37, 27, 38, 28], lo: -1.5, hi: 0.4 }],
    lamps: [
      // yard and office
      [5.5, 25.12, 1.35, 'warm', 2, 6, 'wall'], [12.5, 26.5, 3.2, 'warm', 1.5, 5, 'pole'],
      [5, 17.4, 1.72, 'cool', 1.9, 6], [9.5, 20.5, 1.72, 'cool', 2.1, 6], [4.5, 22.2, 1.72, 'cool', 1.4, 5], [12.4, 17.5, 1.72, 'cool', 1.4, 5],
      // tunnel
      [15.2, 21.5, 0.8, 'fire', 0.9, 4, 'wall'], [17.88, 16.5, 1.35, 'fire', 0.9, 4, 'wall'], [15.12, 12.9, 1.75, 'fire', 0.9, 4, 'wall'], [17.88, 8.6, 2.2, 'fire', 0.9, 4, 'wall'],
      // the winding hall
      [21.5, 3.14, 3.1, 'warm', 2.6, 8, 'wall'], [28.5, 3.14, 3.1, 'warm', 2.6, 8, 'wall'], [35.5, 3.14, 3.1, 'warm', 2.6, 8, 'wall'], [39.86, 5.6, 3.9, 'ice', 2.2, 7, 'wall'],
      [26.5, 3.14, 1, 'green', 1.1, 5, 'wall'], [32.5, 3.14, 1, 'green', 1.1, 5, 'wall'], [38.5, 3.14, 1, 'green', 1, 5, 'wall'],
      [20.14, 11.5, 2.5, 'fire', 2, 7, 'wall'], [23.5, 18.86, 1.45, 'warm', 1.5, 5, 'wall'], [29.5, 18.86, 3.2, 'warm', 2.6, 8, 'wall'], [39.86, 15.5, 2.8, 'red', 2, 6, 'wall'], [35.5, 18.86, 1.8, 'warm', 1.4, 5, 'wall'],
      [41.6, 4.86, 1, 'green', 1, 4, 'wall'],
      // the brass stair and the crusher hall
      [22.14, 22.5, 0.2, 'fire', 1.6, 6, 'wall'], [17.14, 28.5, 0.4, 'warm', 2.6, 9, 'wall'], [38.86, 32.5, 0.4, 'warm', 2.6, 9, 'wall'], [32.5, 25.14, 1.7, 'warm', 2.2, 8, 'wall'], [28, 31, 2.5, 'red', 2, 8],
      [21.5, 28.5, 2.3, 'warm', 2.6, 9], [34.5, 28.5, 2.3, 'warm', 2.6, 9], [32.5, 34.5, 2, 'warm', 2.4, 8], [24, 34.5, 2, 'warm', 2.2, 8],
      [28.5, 36.86, 0.2, 'green', 1.6, 6, 'wall'], [37.5, 25.14, 1.5, 'green', 1.2, 5, 'wall'], [19, 36.86, 0.4, 'fire', 1.6, 6, 'wall'],
    ],
    deco: [
      ['headframe', 8, 30, 0], ['truss', 20, 40, 5.4, 4], ['truss', 20, 40, 14, 4], ['cage', 27.6, 9.6, 2.9, 9],
      ['column', 24.2, 4.9, 0, 1.36], ['column', 28.2, 4.9, 0, 1.36], ['column', 33.2, 4.9, 0, 1.36], ['column', 37.2, 4.9, 0, 1.36],
      ['prop', 29.5, 7.6, 0, 1.38], ['prop', 29.5, 14, 0, 1.38], ['chain', 32.5, 7.5, 2.6, 5.5], ['chain', 24.5, 12.5, 2.2, 5.5], ['chain', 34.5, 13.5, 1.9, 5.5],
      ['column', 25.2, 26.9, -1.5, 0.26], ['column', 30.2, 26.9, -1.5, 0.26], ['column', 34.2, 26.9, -1.5, 0.26],
      ['wheel', 28, 31, 0.6], ['pipe', 17, 39, 36.8, 2.1], ['chain', 21.5, 30.5, 0.6, 3], ['chain', 34.5, 31.5, 0.3, 3], ['truss', 17, 39, 28.5, 2.6],
      ['locker', 12.2, 23.7, 0], ['locker', 11.6, 23.7, 0], ['locker', 11, 23.7, 0],
    ],
    map: [
      '############################################',
      '############################################',
      '#########################################!c#',
      '####################.........a.h........?.t#',
      '####################......!......!......#c.#',
      '####################................oo..####',
      '####################....................####',
      '#################...................h...####',
      '#################.##.....~~~~~~~~.....p.####',
      '#################.##.....~~~~~~~~.......####',
      '#################.##.....~~~~~q.~...S.+.####',
      '#################.##......~~~~..~~.s....####',
      '###############a..##......~~~~~~~~......####',
      '###############h..##......~~~~~~~~......####',
      '#################.##....................####',
      '#################.##..+.h...............####',
      '###e........a.###.##........h..........e####',
      '###.yf.....h..###.##...H.......Y......!.####',
      '###...........###.##P.............a.....####',
      '###.........H.###.#####Z####################',
      '###...........###.####...###################',
      '###...........D...####...###################',
      '###.....h....+########...###################',
      '###x..........########...###################',
      '#####D################...###################',
      '##.............##......................#####',
      '##.!.........v.##!.....................#####',
      '##.............##.a...+................#####',
      '##.....h...!...##.............d........#####',
      '##.......H.....##...h..................#####',
      '##..O..........##P.....*.........h.xx..#####',
      '##.........h.O.##..H...................#####',
      '##.............##......................#####',
      '##......x......##~~~~..................#####',
      '##.......x.....##~~~~....S....oo.s.r...#####',
      '##.@........a..##~~~~...o..............#####',
      '##....d........##.................!..e.#####',
      '###########################LXL##############',
      '############################################',
    ],
  });
  levels.push({
    id: 'galleries', name: 'Galleries', par: 420, angle: 0,
    text: { intro: 'GALLERIES. Crimson key, crimson door. Something is hunting in the dark.', outro: 'Deeper. The air tastes of metal.' },
    base: { floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
    start: { weapons: [2], armor: 50, armorType: 1, ammo: { bullets: 60, shells: 16 }, weapon: 2 },
    zones: [
      { r: [1, 27, 10, 34], floor: 'tile', ceil: 'panel', wall: 5, light: 8 },
      { r: [10, 28, 25, 34], floor: 'plank', ceil: 'beams', wall: 3, light: 10 },
      { r: [18, 19, 20, 29], floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
      { r: [7, 7, 32, 19], floor: 'plank', ceil: 'beams', c: 2.6, wall: 2, light: 9, up: [1, 1] },
      { r: [30, 8, 35, 12], floor: 'gravel', ceil: 'rock', wall: 6, light: 11 },
      { r: [31, 15, 38, 17], floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
      { r: [37, 5, 47, 21], floor: 'gravel', ceil: 'rock', c: 3.2, wall: 6, light: 12, flicker: 1, up: [2, 1] },
      { r: [44, 21, 46, 24], floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
      { r: [32, 23, 47, 34], floor: 'grate', ceil: 'beams', c: 2.4, wall: 4, light: 9 },
      { r: [26, 26, 32, 32], floor: 'tile', ceil: 'panel', wall: 5, light: 6 },
      { r: [16, 2, 22, 6], floor: 'tile', ceil: 'panel', wall: 5, light: 7, secret: true },
    ],
    map: [
      '################################################',
      '################################################',
      '################################################',
      '#################..p..##########################',
      '#################.....##########################',
      '#################q.e.+##########################',
      '#################.....################...~~~O..#',
      '###################?##################..e~~~...#',
      '########.......................#######...~~~..K#',
      '########.vf.........h.......fa...x.###..h~~~.s.#',
      '########........G.................i###...~~~...#',
      '########...P...P...P...P...P.....x.###....G.h..#',
      '########.......................#######.a.......#',
      '########o....aS.........se....O#######...~~~.S.#',
      '########.......................#######...~~~...#',
      '########...P...P...P...P...P...#######...~~~..h#',
      '########.......................D.........~~~...#',
      '########.!..h.......+.....h..!.#######.......f.#',
      '########.........+.............#######.........#',
      '###################D##################.+.~~~...#',
      '###################.##################...~~~O..#',
      '###################.#########################D##',
      '###################.#########################.##',
      '###################.#########################.##',
      '###################.#############|.............#',
      '###################.#############.a............#',
      '###################.#############..s....xx.S...#',
      '###################.#######.....#..............#',
      '##|.......#########.######L.....#...r..........#',
      '##......+.#...P..P....P.e#X.....Q....P....R....#',
      '##........#.........h....#L.....#..............#',
      '##..@.....D.....h........##.....#.......R......#',
      '##........#....H.......f.########.....g.....he.#',
      '##xx...o.|#.a.P..P....P..########.+...........|#',
      '################################################',
      '################################################',
    ],
  });
  levels.push({
    id: 'pump-rooms', name: 'Pump Rooms', par: 540, angle: 0,
    text: { intro: 'PUMP ROOMS. Cobalt key, cobalt door. The sludge is warm.', outro: 'One more shaft. Whatever is down there is old.' },
    base: { floor: 'gravel', ceil: 'rock', wall: 1, light: 12 },
    start: { weapons: [2, 3], armor: 100, armorType: 1, ammo: { bullets: 100, shells: 24 }, weapon: 3 },
    zones: [
      { r: [1, 29, 9, 36], floor: 'tile', ceil: 'panel', wall: 5, light: 7 },
      { r: [9, 27, 31, 37], floor: 'grate', ceil: 'beams', c: 2.2, wall: 7, light: 9, up: [1, 4] },
      { r: [19, 21, 21, 27], floor: 'gravel', ceil: 'rock', wall: 4, light: 12 },
      { r: [7, 5, 33, 21], floor: 'grate', ceil: 'beams', c: 3, wall: 4, light: 9, up: [2, 1] },
      { r: [17, 2, 23, 6], floor: 'gravel', ceil: 'rock', wall: 6, light: 11 },
      { r: [33, 12, 40, 14], floor: 'gravel', ceil: 'rock', wall: 1, light: 12 },
      { r: [39, 7, 47, 21], floor: 'tile', ceil: 'beams', c: 2.4, wall: 9, light: 10, up: [1, 4] },
      { r: [40, 21, 46, 26], floor: 'tile', ceil: 'panel', wall: 5, light: 6 },
      { r: [31, 31, 38, 33], floor: 'gravel', ceil: 'rock', wall: 1, light: 12 },
      { r: [37, 27, 47, 37], floor: 'grate', ceil: 'rock', c: 2.4, wall: 6, light: 13, flicker: 1 },
      { r: [2, 10, 6, 16], floor: 'tile', ceil: 'panel', wall: 5, light: 7, secret: true },
    ],
    map: [
      '################################################',
      '################################################',
      '################################################',
      '##################..N..#########################',
      '##################.r.r.#########################',
      '##################.....#########################',
      '########.......................p.###############',
      '########.===.....O.....O.....===.###############',
      '########.===........l........===.#######....O..#',
      '########....777...........777....#######.a.....#',
      '########..s.777.....P.....777.S..#######..f..f.#',
      '###....#....777...........777....#######.......#',
      '###.vl.#...........c.c...........#######.h.....#',
      '###....?......g.h...t...h........D.............#',
      '###.c+.#.........................#######.S.Gr..#',
      '###....#....777...........777....#######.+.....#',
      '########....777...........777....#######...H..h#',
      '########..f.777.....r.....777.f..#######.......#',
      '########.........................#######..s..S.#',
      '########.+......a.......e......+.#######.c....l#',
      '########.........................#######.......#',
      '####################D######################W####',
      '####################.####################.....##',
      '####################.####################.....##',
      '####################.####################.....##',
      '####################.####################.....##',
      '####################.#####################LXL###',
      '####################D###########################',
      '##########o+.................e.#######v.....l.q#',
      '##########....f.P....a.h...f..+#######.........#',
      '##|......#.h..................O#######.fr~~~.f.#',
      '##.a...+.#..=====..=====..===..#######...~~~...#',
      '##.......#..=====.G=====..===..D............G.+#',
      '##..@....D..=====..=====..===..#######....R....#',
      '##.......#.....................#######.s.~~~.R.#',
      '##.xx...|#.....h....s...P......#######...~~~...#',
      '##########.a.................r.#######c.l.....c#',
      '################################################',
    ],
  });
  levels.push({
    id: 'deepest-shaft', name: 'Deepest Shaft', par: 600, angle: 0,
    text: { intro: 'DEEPEST SHAFT. Crimson key. Then the Mother Lode.', outro: 'The seam is dead. The lift is waiting.' },
    base: { floor: 'dirt', ceil: 'rock', wall: 8, light: 11 },
    start: { weapons: [2, 3, 4], armor: 100, armorType: 1, ammo: { bullets: 120, shells: 24, charges: 6 }, weapon: 3 },
    zones: [
      { r: [1, 33, 9, 39], floor: 'tile', ceil: 'panel', wall: 5, light: 7 },
      { r: [9, 32, 27, 39], floor: 'dirt', ceil: 'rock', wall: 8, light: 9 },
      { r: [17, 27, 19, 32], floor: 'dirt', ceil: 'rock', wall: 1, light: 12 },
      { r: [9, 20, 27, 27], floor: 'dirt', ceil: 'rock', c: 2.4, wall: 8, light: 8 },
      { r: [27, 22, 32, 24], floor: 'dirt', ceil: 'rock', wall: 1, light: 12 },
      { r: [31, 17, 42, 31], floor: 'grate', ceil: 'beams', c: 2.4, wall: 4, light: 10 },
      { r: [9, 2, 42, 17], floor: 'dirt', ceil: 'rock', c: 4.5, wall: 8, light: 7, up: [2, 1] },
      { r: [2, 21, 8, 27], floor: 'tile', ceil: 'panel', wall: 5, light: 7, secret: true },
    ],
    map: [
      '############################################',
      '############################################',
      '############################################',
      '##########|+............................|+##',
      '##########.v...........O.........O.......p##',
      '##########...............g..........R.....##',
      '##########..........P.........P...........##',
      '##########................................##',
      '##########................................##',
      '##########.....B........G.........G.......##',
      '##########................................##',
      '##########................................##',
      '##########..........P.........P...........##',
      '##########................................##',
      '##########....R............G..............##',
      '##########................................##',
      '##########.lcal...........+.+........alclc##',
      '####################################Q#######',
      '################################|.........##',
      '################################...a.....p##',
      '################################.l....c.c.##',
      '##########.+......r........#####.....xx...##',
      '###......#.Os...........sO.#####........r.##',
      '###.ll...#........K........D..............##',
      '###...q..?.f....S...R....f.#####...h...h..##',
      '###.c..+.#....h.......h....#####........e.##',
      '###......#..a...........e..#####.f........##',
      '##################D#############..........##',
      '##################.#############..t..u.l..##',
      '##################.#############.+.......+##',
      '##################.#############.........|##',
      '##################.#########################',
      '##################D#########################',
      '##########.................#################',
      '##|......#..eP..P....P..Pf.#################',
      '##.a...+.#....h...H........#################',
      '##..@....D............h....#################',
      '##.......#...P..P....P..Pr.#################',
      '##......|#.a..............o#################',
      '############################################',
    ],
  });
  /** The loadout for starting level `index` fresh (from the level menu) instead of carrying one over from the last level. */
  BS.startKit = function startKit(index) {
    const def = levels[index];
    if (index === 0 || !def.start) return null;
    const owned = [true, true, false, false, false, false];
    for (const i of def.start.weapons || []) owned[i] = true;
    return {
      health: 100, armor: def.start.armor || 0, armorType: def.start.armorType || 0, owned,
      ammo: { bullets: 50, shells: 0, charges: 0, cells: 0, ...(def.start.ammo || {}) },
      maxAmmo: { ...BS.MAX_AMMO }, weapon: def.start.weapon === undefined ? 1 : def.start.weapon,
    };
  };
  BS.levels = levels;
  BS.parseLevel = parse;
  BS.levelLegend = { DOORS, ITEMS, MONSTERS, DECOR };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
