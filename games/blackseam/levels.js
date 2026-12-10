// Blackseam levels and the level parser. A level is ASCII rows plus rectangular "zones" that set floor, ceiling,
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
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  const DOORS = { D: { kind: 'plain', tex: 10 }, Q: { kind: 'crimson', tex: 11, key: 'crimson' }, W: { kind: 'cobalt', tex: 12, key: 'cobalt' }, Z: { kind: 'brass', tex: 13, key: 'brass' }, '?': { kind: 'secret', tex: 0 } };
  const ITEMS = { '!': 'tonic', '+': 'medkit', v: 'vest', p: 'plate', a: 'bullets', e: 'shells', c: 'charges', l: 'cells', q: 'satchel', y: 'scattergun', i: 'spinner', t: 'thumper', u: 'sunlamp', K: 'keyCrimson', N: 'keyCobalt', Y: 'keyBrass' };
  const MONSTERS = { h: 'hollowed', f: 'foreman', s: 'slagger', r: 'rockjaw', g: 'gloamer', B: 'motherlode' };
  const DECOR = { o: 'barrel', O: 'fireBarrel', '|': 'lamp', P: 'post', x: 'crate', d: 'corpse', '*': 'gibs' };
  const FLAT_ID = { dirt: 1, gravel: 2, tile: 3, plank: 4, grate: 5, slag: 6, sludge: 7, rock: 8, beams: 9, panel: 10, sky: 11 };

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
      doorAt: new Int16Array(n), doors: [], things: [], switches: [], secretZones: [], start: null,
    };
    const base = def.base || {};
    // zones first: they say what each cell is made of
    const zoneWall = new Uint8Array(n).fill(base.wall || 1);
    for (let i = 0; i < n; i++) {
      L.floor[i] = FLAT_ID[base.floor || 'gravel'];
      L.ceil[i] = FLAT_ID[base.ceil || 'rock'];
      L.dark[i] = base.light === undefined ? 14 : base.light;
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
        }
      }
      if (z.secret) L.secretZones.push({ x0, y0, x1, y1 });
    }
    // cells
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = rows[y][x];
        const i = y * w + x;
        const cx = x + 0.5;
        const cy = y + 0.5;
        if (ch === '#') { L.solid[i] = 1; L.wall[i] = zoneWall[i]; }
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
        else if (ch === '~') { L.hazard[i] = 1; L.floor[i] = FLAT_ID.slag; }
        else if (ch === '=') { L.hazard[i] = 2; L.floor[i] = FLAT_ID.sludge; }
        else if (ch === '@') L.start = { x: cx, y: cy, angle: ((def.angle === undefined ? 0 : def.angle) * Math.PI) / 180 };
        else if (ch === 'B') L.things.push({ kind: 'monster', type: 'motherlode', x: cx, y: cy, cx: x, cy: y, tier: 0 });
        else if (MONSTERS[ch.toLowerCase()] && ch === ch.toLowerCase()) L.things.push({ kind: 'monster', type: MONSTERS[ch.toLowerCase()], x: cx, y: cy, cx: x, cy: y, tier: 0 });
        else if (MONSTERS[ch.toLowerCase()] && ch === ch.toUpperCase()) L.things.push({ kind: 'monster', type: MONSTERS[ch.toLowerCase()], x: cx, y: cy, cx: x, cy: y, tier: 2 });
        else if (ITEMS[ch]) L.things.push({ kind: 'item', type: ITEMS[ch], x: cx, y: cy, cx: x, cy: y, tier: 0 });
        else if (DECOR[ch]) L.things.push({ kind: 'decor', type: DECOR[ch], x: cx, y: cy, cx: x, cy: y, tier: 0 });
        else throw new Error(`${def.id}: unknown character '${ch}' at ${x},${y}`);
      }
    }
    if (!L.start) throw new Error(`${def.id}: no player start (@)`);
    // doors need walls on both sides: that decides which way they slide
    for (const d of L.doors) {
      const s = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 1 : L.solid[y * w + x]);
      if (s(d.x - 1, d.y) && s(d.x + 1, d.y) && !s(d.x, d.y - 1) && !s(d.x, d.y + 1)) d.axis = 0;
      else if (s(d.x, d.y - 1) && s(d.x, d.y + 1) && !s(d.x - 1, d.y) && !s(d.x + 1, d.y)) d.axis = 1;
      else throw new Error(`${def.id}: door at ${d.x},${d.y} must have walls on exactly two opposite sides`);
      if (d.secret) {
        // looks like the wall beside it
        const a = d.axis === 0 ? [[d.x - 1, d.y], [d.x + 1, d.y]] : [[d.x, d.y - 1], [d.x, d.y + 1]];
        const nb = a.map(([x, y]) => L.wall[y * w + x]).find((t) => t > 0 && t < 10);
        d.tex = nb || 1;
      }
    }
    L.sky = Array.from(L.ceil).some((c) => c === 11);
    return L;
  }

  const levels = [];
  levels.push({
    id: 'pithead', name: 'Pithead', par: 300, angle: 315,
    text: { intro: 'PITHEAD. The lift is dead. Find the brass key.', outro: 'The lift groans. Down you go.' },
    base: { floor: 'gravel', ceil: 'rock', wall: 1, light: 14 },
    zones: [
      { r: [1, 17, 16, 29], floor: 'dirt', ceil: 'sky', wall: 3, light: 9 },
      { r: [2, 11, 14, 17], floor: 'tile', ceil: 'panel', wall: 2, light: 6 },
      { r: [2, 4, 10, 11], floor: 'tile', ceil: 'panel', wall: 5, light: 5 },
      { r: [10, 4, 17, 10], floor: 'plank', ceil: 'beams', wall: 3, light: 9, secret: true },
      { r: [14, 13, 22, 15], floor: 'grate', ceil: 'beams', wall: 4, light: 11 },
      { r: [16, 15, 22, 24], floor: 'grate', ceil: 'beams', wall: 4, light: 11 },
      { r: [22, 3, 41, 18], floor: 'grate', ceil: 'beams', wall: 4, light: 8 },
      { r: [23, 18, 40, 30], floor: 'dirt', ceil: 'rock', wall: 6, light: 15 },
      { r: [24, 19, 39, 24], light: 13 },
    ],
    map: [
      '############################################',
      '############################################',
      '############################################',
      '########################7777L77777L7777#####',
      '#######################+......|..|.....!.###',
      '###|......#......######.S......Y....s....###',
      '###.ye....#....v.######..fP..........Pf..###',
      '###.e.....?......######.....~~~~~~~~.....###',
      '###.......#.!!!..######.....~~~~~~~~.....###',
      '###.....f.#....ea######..................###',
      '###.......#############O................O###',
      '######D################.....~~~~~~~~.....###',
      '###..........|#########.....~~~~~~~~.....###',
      '###.+....xxf..#########..................###',
      '###...........D.......D..................###',
      '###...d.....F.#######.#...P..........P...###',
      '###.a.........#######.#.ha....h.......eh.###',
      '########D############.#.oo...............###',
      '##..............#####.############9Z9#######',
      '##O......oo...O.#####.##...e............####',
      '##.+.|......|...#####.##..............a.####',
      '##..........h...#####.##R...........+...####',
      '##....H.........#####.##....h...........####',
      '##........h.....D.....##................####',
      '##.a............########................####',
      '##..............########........h.......####',
      '##............x.########................####',
      '##.@.........xx.########..f...........r.####',
      '##..............########.x..............####',
      '########################......|.|.......####',
      '##############################LXL###########',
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
      { r: [7, 7, 32, 19], floor: 'plank', ceil: 'beams', wall: 2, light: 9 },
      { r: [30, 8, 35, 12], floor: 'gravel', ceil: 'rock', wall: 6, light: 11 },
      { r: [31, 15, 38, 17], floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
      { r: [37, 5, 47, 21], floor: 'gravel', ceil: 'rock', wall: 6, light: 12, flicker: 1 },
      { r: [44, 21, 46, 24], floor: 'gravel', ceil: 'rock', wall: 1, light: 13 },
      { r: [32, 23, 47, 34], floor: 'grate', ceil: 'beams', wall: 4, light: 9 },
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
      { r: [9, 27, 31, 37], floor: 'grate', ceil: 'beams', wall: 7, light: 9 },
      { r: [19, 21, 21, 27], floor: 'gravel', ceil: 'rock', wall: 4, light: 12 },
      { r: [7, 5, 33, 21], floor: 'grate', ceil: 'beams', wall: 4, light: 9 },
      { r: [17, 2, 23, 6], floor: 'gravel', ceil: 'rock', wall: 6, light: 11 },
      { r: [33, 12, 40, 14], floor: 'gravel', ceil: 'rock', wall: 1, light: 12 },
      { r: [39, 7, 47, 21], floor: 'tile', ceil: 'beams', wall: 9, light: 10 },
      { r: [40, 21, 46, 26], floor: 'tile', ceil: 'panel', wall: 5, light: 6 },
      { r: [31, 31, 38, 33], floor: 'gravel', ceil: 'rock', wall: 1, light: 12 },
      { r: [37, 27, 47, 37], floor: 'grate', ceil: 'rock', wall: 6, light: 13, flicker: 1 },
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
      { r: [9, 20, 27, 27], floor: 'dirt', ceil: 'rock', wall: 8, light: 8 },
      { r: [27, 22, 32, 24], floor: 'dirt', ceil: 'rock', wall: 1, light: 12 },
      { r: [31, 17, 42, 31], floor: 'grate', ceil: 'beams', wall: 4, light: 10 },
      { r: [9, 2, 42, 17], floor: 'dirt', ceil: 'rock', wall: 8, light: 7 },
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
