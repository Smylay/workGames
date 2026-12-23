// Blackseam's levels, in order. levels.js explains how a level is written, machines.js how its puzzles work. Each level hangs on
// one idea of its own:
//   Pithead          the climb: a yard, a loft, a lift and a catwalk
//   Galleries        bells to ring in the right order, and an ambush
//   Upcast           a ventilation shaft you climb on the fans' own wind
//   Pump Rooms       three basins, and valves that each work more than one of them
//   Stamp Mill       belts and stamps, a tub to roll, a run against the clock
//   Tally House      a vault whose combination is spread over four offices
//   Firedamp         rockfalls to blow, and slag that follows you up the pit
//   Deepest Shaft    the Mother Lode
// Give a level a new `rev` when you change its route, so that best times start afresh.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const levels = BS.levels;
  /** A zone that hollows out x0..x1, y0..y1 (cut), one that fills it in again (rock), and one that only restyles it. */
  const cut = (x0, y0, x1, y1, o) => ({ r: [x0, y0, x1, y1], cut: true, ...o });
  const rock = (x0, y0, x1, y1, o) => ({ r: [x0, y0, x1, y1], rock: true, ...o });
  const zone = (x0, y0, x1, y1, o) => ({ r: [x0, y0, x1, y1], ...o });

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
    id: 'galleries', name: 'Galleries', par: 420, angle: 0, rev: 2, size: [48, 42],
    text: { intro: 'GALLERIES. The winder waits for the shift bells. Something is hunting in the dark.', outro: 'Deeper. The air tastes of metal.' },
    base: { floor: 'gravel', ceil: 'rock', wall: 1, light: 15 },
    start: { weapons: [2], armor: 50, armorType: 1, ammo: { bullets: 60, shells: 16 }, weapon: 2 },
    zones: [
      // the hut and the timber store, where the shift board hangs
      cut(2, 30, 8, 35, { floor: 'tile', ceil: 'panel', wall: 2, light: 12, lamp: ['cool', 2, 6] }),
      cut(10, 28, 21, 36, { floor: 'plank', ceil: 'beams', c: 1.9, wall: 3, light: 14, lamp: ['warm', 1.7, 6, 5] }),
      zone(10, 34, 12, 36, { f: 0.5, side: 3 }),
      cut(16, 21, 18, 27, { floor: 'plank', ceil: 'beams', ramp: ['y', 1.5, 0], h: 1.3, wall: 3, light: 16 }),
      // the great gallery: a walkway, a floor, a chasm, and a grating high along the north wall
      cut(6, 5, 33, 16, { floor: 'gravel', ceil: 'rock', f: 0, c: 5.5, wall: 4, light: 15, side: 1, up: [2, 1] }),
      cut(6, 17, 33, 20, { floor: 'plank', ceil: 'rock', f: 1.5, c: 5.5, wall: 2, light: 15, side: 3, up: [2.5, 1] }),
      zone(6, 11, 7, 16, { floor: 'plank', ramp: ['y', 0.25, 1.5], c: 5.5, side: 3 }),
      zone(32, 7, 33, 12, { floor: 'plank', ramp: ['y', 1.25, 0], c: 5.5, side: 3 }),
      zone(11, 11, 13, 11, { floor: 'rock', ramp: ['x', -0.25, -0.75], c: 5.5, side: 1 }),
      zone(27, 11, 29, 11, { floor: 'rock', ramp: ['x', -0.75, -0.25], c: 5.5, side: 1 }),
      zone(14, 9, 26, 13, { hazard: 'slag', f: -1, side: 1 }),
      zone(17, 10, 18, 11, { floor: 'rock', f: -0.4, side: 6 }),
      zone(6, 5, 33, 6, { slab: [1.36, 1.5, 'grate'] }),
      zone(20, 7, 20, 16, { slab: [1.38, 1.5, 'plank'] }),
      zone(21, 9, 25, 13, { c: 7.5 }),
      // the tram tunnel, and the hall where it hunts
      cut(35, 17, 39, 19, { floor: 'gravel', ceil: 'beams', ramp: ['x', 1.5, 0.5], h: 1.35, wall: 3, light: 17 }),
      cut(40, 3, 46, 24, { floor: 'gravel', ceil: 'rock', f: 0.25, c: 4, wall: 6, light: 19, side: 1 }),
      zone(41, 3, 45, 5, { floor: 'tile', f: 1, side: 5 }),
      zone(43, 6, 43, 7, { floor: 'tile', ramp: ['y', 0.75, 0.5], c: 4, side: 5 }),
      zone(40, 3, 40, 7, { hazard: 'slag', f: 0.05 }),
      zone(46, 3, 46, 7, { hazard: 'slag', f: 0.05 }),
      zone(44, 21, 46, 23, { floor: 'plank', f: 1.8, side: 3, secret: true }),
      cut(36, 8, 38, 10, { floor: 'dirt', ceil: 'rock', f: 0.25, h: 1.4, wall: 6, light: 24 }),
      cut(36, 13, 38, 15, { floor: 'dirt', ceil: 'rock', f: 0.25, h: 1.4, wall: 6, light: 24 }),
      // down to the lower works
      cut(42, 25, 44, 28, { floor: 'plank', ceil: 'beams', ramp: ['y', 0, -0.75], h: 1.5, wall: 3, light: 17 }),
      cut(31, 29, 46, 39, { floor: 'grate', ceil: 'beams', f: -1, c: 1.9, wall: 4, light: 14, side: 9, up: [0.6, 5] }),
      zone(37, 33, 40, 35, { floor: 'grate', f: -0.1, side: 9 }),
      zone(36, 34, 36, 34, { floor: 'grate', f: -0.4, side: 9 }),
      zone(35, 34, 35, 34, { floor: 'grate', f: -0.7, side: 9 }),
      zone(31, 29, 33, 39, { slab: [0.36, 0.5, 'grate'] }),
      zone(34, 38, 39, 39, { floor: 'plank', ramp: ['x', 0.5, -0.75], c: 1.9, side: 3 }),
      cut(24, 31, 29, 37, { floor: 'tile', ceil: 'panel', f: -1, h: 1.4, wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      // what is hidden
      cut(1, 6, 4, 10, { floor: 'tile', ceil: 'panel', h: 1.3, wall: 5, light: 12, lamp: ['green', 1.6, 5], secret: true }),
      cut(1, 17, 4, 20, { floor: 'plank', ceil: 'beams', f: 1.5, h: 1.3, wall: 3, light: 13, lamp: ['green', 1.6, 5], secret: true }),
    ],
    panels: [
      [11, 27, 'sign', '', { glyph: 1 }], [12, 27, 'sign', '', { glyph: 2 }], [13, 27, 'sign', '', { glyph: 0 }],
      [14, 27, 'note', '', { text: 'SHIFT BELLS: RING THEM LEFT TO RIGHT, AS ON THIS BOARD, OR THE WINDER WILL NOT START. ONE ON THE WALK, ONE ON THE GRATING, ONE DOWN BY THE SLAG.' }],
      [28, 21, 'button', 'bellLamp', { glyph: 1 }], [29, 4, 'button', 'bellDrop', { glyph: 2, up: true }], [10, 4, 'button', 'bellPick', { glyph: 0 }],
      [34, 9, 'target', 'bull', { z: 3.2 }],
    ],
    puzzles: [
      { out: 'winder', order: ['bellLamp', 'bellDrop', 'bellPick'], say: 'The winder turns over. The tram gate opens.', wrong: 'A sour note. The bells start over.' },
      { out: 'hunt', taken: 'crimson', say: 'The walls are moving!' },
    ],
    gates: [
      { at: [34, 18], on: 'winder', say: 'The winder holds it shut. It is waiting for the shift bells.' },
      { at: [39, 9], on: 'hunt', hidden: true }, { at: [39, 14], on: 'hunt', hidden: true },
      { at: [5, 19], on: 'bull', hidden: true },
    ],
    put: {
      '@': '4,33', D: '9,33', Q: '30,34', '?': '5,8', X: '23,34',
      h: '13,33 19,30 24,19 10,9 25,15 37,14 36,13 36,15 38,18 41,31 44,36', H: '14,30 29,15 42,37 38,31',
      f: '20,35 31,18 36,31 27,34', F: '33,20 45,38',
      s: '29,14 11,14 45,17 42,34', S: '41,13', r: '37,9', R: '27,32', g: '43,12', G: '41,22',
      a: '21,28 8,18 46,9 34,36', e: '21,36 33,17 42,24 46,29', '+': '4,31 6,7 40,24 32,31', '!': '10,36 28,16 45,20 46,39', v: '18,11 46,22', K: '43,3', i: '39,34',
      '*': '6,9 7,7', p: '2,8', c: '2,10 45,22', q: '2,18', l: '1,20',
      o: '16,8 17,8 44,32 45,32 45,33', O: '30,7 40,18 34,33', x: '10,28 10,31 20,33 41,19 43,22', P: '14,32 18,32', d: '8,9 44,10', '|': '2,34 25,36',
    },
    above: { f: '12,5 26,6 32,34', F: '31,5 32,38', a: '33,5', e: '8,5', '!': '6,6', '+': '31,39' },
    lamps: [
      [16.14, 24.5, 1.9, 'fire', 1, 4, 'wall'], [18.86, 22.5, 2.4, 'fire', 1, 4, 'wall'],
      [9.5, 4.14, 3.2, 'warm', 2.6, 8, 'wall'], [16.5, 4.14, 3.2, 'warm', 2.6, 8, 'wall'], [23.5, 4.14, 3.2, 'warm', 2.6, 8, 'wall'], [30.5, 4.14, 3.2, 'warm', 2.6, 8, 'wall'],
      [12, 12, 4.4, 'warm', 2.4, 9], [28, 14, 4.4, 'warm', 2.4, 9], [20, 18.5, 4.4, 'warm', 2, 8], [12.5, 28.4, 1.6, 'warm', 1.6, 4], [8.5, 4.14, 1, 'green', 1.2, 5, 'wall'], [24.5, 4.14, 1, 'green', 1.2, 5, 'wall'], [6.14, 14.5, 2.4, 'fire', 1.6, 6, 'wall'], [33.86, 15.5, 1.1, 'red', 1.5, 6, 'wall'],
      [10.5, 20.86, 2.7, 'warm', 2, 7, 'wall'], [22.5, 20.86, 2.7, 'warm', 2, 7, 'wall'], [30.5, 20.86, 2.7, 'warm', 2, 7, 'wall'], [33.86, 16.8, 2.8, 'green', 1.2, 4, 'wall'],
      [37.5, 17.14, 1.6, 'fire', 1.1, 5, 'wall'], [41.2, 5.86, 2, 'red', 2, 6], [44.8, 5.86, 2, 'red', 2, 6], [46.86, 14.5, 1.6, 'ice', 1.6, 6, 'wall'], [40.14, 21.5, 1.5, 'fire', 1.4, 5, 'wall'], [45.5, 23.5, 3, 'green', 1.3, 5],
      [42.14, 26.5, 0.8, 'fire', 1.2, 5, 'wall'], [36.5, 30.5, 1.4, 'warm', 2, 7], [43.5, 30.5, 1.4, 'warm', 2, 7], [43.5, 36.5, 1.4, 'warm', 2, 7], [38.5, 34.5, 1.4, 'ice', 2.2, 6], [31.14, 36.5, -0.2, 'green', 1.2, 5, 'wall'], [31.14, 31.5, -0.2, 'green', 1.2, 5, 'wall'],
    ],
    deco: [
      ['truss', 6, 34, 8.4, 4.4], ['truss', 6, 34, 14.6, 4.4], ['cage', 23.5, 11.5, 2.4, 7.5], ['chain', 15.5, 10.5, 2.3, 5.5], ['chain', 28.5, 13, 2, 5.5],
      ['column', 9.5, 6.9, 0, 1.36], ['column', 14.5, 6.9, 0, 1.36], ['column', 24.5, 6.9, 0, 1.36], ['column', 29.5, 6.9, 0, 1.36], ['prop', 20.5, 8.4, 0, 1.38], ['prop', 20.5, 14.6, 0, 1.38],
      ['column', 33.9, 32.2, -1, 0.36], ['column', 33.9, 36.2, -1, 0.36], ['pipe', 31, 47, 39.8, 1.5], ['chain', 42.5, 35, 0.7, 1.9],
    ],
  });

  levels.push({
    id: 'upcast', name: 'Upcast', par: 420, angle: 0, size: [40, 48],
    text: { intro: 'UPCAST. The way down is choked. Ride the fans up the air shaft and find another.', outro: 'The wind dies behind you. It was the last fresh air.' },
    base: { floor: 'tile', ceil: 'rock', wall: 5, light: 14 },
    start: { weapons: [2, 3], armor: 50, armorType: 1, ammo: { bullets: 90, shells: 20 }, weapon: 3 },
    zones: [
      cut(2, 36, 8, 41, { floor: 'tile', ceil: 'panel', wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      cut(10, 38, 12, 39, { floor: 'grate', ceil: 'beams', h: 1.3, wall: 7, light: 16 }),
      // the shaft: sixteen across, open to the sky, with a ledge for each fan
      cut(13, 26, 28, 41, { floor: 'grate', ceil: 'sky', f: 0, c: 10.5, wall: 5, light: 13, side: 5, up: [3, 1] }),
      zone(13, 28, 15, 36, { floor: 'plank', f: 2.2, side: 3 }),
      zone(13, 26, 25, 27, { floor: 'grate', f: 4.4, side: 9 }),
      zone(26, 26, 28, 37, { floor: 'plank', f: 6.6, side: 3 }),
      zone(13, 26, 15, 27, { side: 2 }),
      rock(20, 33, 21, 34, { wall: 4 }),
      zone(20, 38, 21, 38, { hazard: 'sludge', f: -0.1 }), zone(22, 31, 23, 32, { hazard: 'sludge', f: -0.1 }),
      // first ledge: the engine room
      cut(3, 28, 11, 34, { floor: 'grate', ceil: 'beams', f: 2.2, c: 4, wall: 7, light: 14, side: 9, lamp: ['warm', 2, 7, 5] }),
      zone(3, 28, 5, 30, { floor: 'plank', f: 3, side: 3, c: 4.3 }),
      zone(6, 30, 6, 30, { floor: 'plank', f: 2.75, side: 3 }), zone(7, 30, 7, 30, { floor: 'plank', f: 2.5, side: 3 }),
      // second ledge: the damper room, with a gallery over it
      cut(12, 14, 26, 24, { floor: 'tile', ceil: 'rock', f: 4.4, c: 7.2, wall: 2, light: 14, side: 5, up: [5.9, 5] }),
      zone(12, 14, 26, 15, { slab: [5.7, 5.85, 'grate'] }),
      zone(12, 16, 12, 21, { floor: 'plank', ramp: ['y', 5.65, 4.65], c: 7.2, side: 3 }),
      rock(16, 18, 17, 19, { wall: 7 }), rock(21, 18, 22, 19, { wall: 7 }),
      // third ledge: over the top, and down the downcast on the other side
      cut(30, 30, 37, 36, { floor: 'plank', ceil: 'beams', f: 6.6, h: 1.7, wall: 3, light: 14, lamp: ['warm', 2, 6, 5] }),
      cut(32, 27, 34, 29, { floor: 'plank', ceil: 'beams', f: 6.6, h: 1.4, wall: 3, light: 17 }),
      cut(28, 3, 37, 26, { floor: 'gravel', ceil: 'rock', f: 0, c: 9, wall: 1, light: 15, side: 1, up: [5, 6] }),
      zone(28, 24, 37, 26, { floor: 'plank', f: 6.6, side: 3 }),
      zone(28, 20, 32, 23, { floor: 'plank', f: 5.2, side: 3 }),
      zone(33, 17, 36, 21, { floor: 'plank', f: 3.6, side: 3 }),
      zone(28, 14, 32, 19, { floor: 'plank', f: 2, side: 3 }),
      zone(28, 13, 31, 13, { floor: 'plank', f: 1, side: 3 }),
      zone(30, 5, 35, 9, { floor: 'rock', f: -0.28, side: 6 }),
      zone(31, 6, 34, 8, { hazard: 'slag', f: -0.45, side: 6 }),
      zone(33, 22, 37, 23, { floor: 'gravel', f: 0 }),
      cut(23, 3, 26, 6, { floor: 'dirt', ceil: 'rock', f: 0, h: 1.4, wall: 6, light: 24 }),
      cut(23, 9, 26, 12, { floor: 'dirt', ceil: 'rock', f: 0, h: 1.4, wall: 6, light: 24 }),
      cut(16, 3, 21, 8, { floor: 'tile', ceil: 'panel', f: 0, h: 1.4, wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      // hidden: under the first ledge, behind the engines, and high in the downcast
      cut(18, 43, 23, 45, { floor: 'grate', ceil: 'beams', f: 0, h: 1.4, wall: 7, light: 13, lamp: ['green', 1.7, 5], secret: true }),
      cut(3, 23, 7, 26, { floor: 'tile', ceil: 'panel', f: 3, h: 1.3, wall: 5, light: 12, lamp: ['green', 1.7, 5], secret: true }),
      zone(35, 10, 37, 12, { floor: 'plank', f: 1.6, side: 3, secret: true }),
    ],
    vents: [
      { r: [16, 32], up: 2.6 },
      { r: [14, 28], up: 2.6, on: 'fanTwo' },
      { r: [25, 27], up: 2.6, on: 'fanThree' },
    ],
    panels: [
      [11, 37, 'note', '', { text: 'FAN ONE NEVER STOPS. FANS TWO AND THREE ARE SWITCHED FROM THE ENGINE ROOM AND THE DAMPER ROOM. STAND ON THE GRILLE AND KEEP YOUR ARMS IN.' }],
      [2, 32, 'lever', 'fanTwo'],
      [14, 25, 'lever', 'dampA', { face: 'n' }], [16, 25, 'lever', 'dampB', { face: 'n' }], [21, 25, 'lever', 'dampC', { face: 'n' }], [23, 25, 'lever', 'dampD', { face: 'n' }],
      [18, 13, 'note', '', { text: 'DAMPERS: SET THEM AS THE FOUR LAMPS ON THE FAR WALL OF THE SHAFT. LIT IS UP, DARK IS DOWN. STAND ON THE LEDGE OUTSIDE AND LOOK ACROSS.' }],
      [18, 42, 'sign', '', { glyph: 1, z: 5, size: 1.5, face: 'n', lit: true }], [20, 42, 'sign', '', { glyph: 1, z: 5, size: 1.5, face: 'n', lit: false }], [22, 42, 'sign', '', { glyph: 1, z: 5, size: 1.5, face: 'n', lit: true }], [24, 42, 'sign', '', { glyph: 1, z: 5, size: 1.5, face: 'n', lit: true }],
      [27, 25, 'target', 'bull', { z: 8.4, face: 's' }],
    ],
    puzzles: [
      { out: 'fanThree', set: { dampA: 1, dampB: 0, dampC: 1, dampD: 1 }, say: 'The dampers bite. Fan three howls into life.' },
      { out: 'landed', enter: [28, 3, 37, 11], say: 'Something was waiting down here.' },
      { out: 'cleared', clear: [23, 3, 37, 13], after: 'landed', say: 'Quiet again. A gate rattles open.' },
    ],
    gates: [
      { at: [22, 5], on: 'cleared', say: 'Barred from the other side. Deal with what lives here first.' },
      { at: [27, 4], on: 'landed', hidden: true }, { at: [27, 10], on: 'landed', hidden: true },
      { at: [21, 42], on: 'bull', hidden: true },
    ],
    put: {
      '@': '4,38', D: '9,38 12,31 19,25 29,33', '?': '5,27', X: '15,5',
      h: '17,30 24,36 18,39 9,33 30,35 25,5 26,11 30,21', H: '23,40 14,34 36,31 24,4',
      f: '7,28 28,30 36,33 35,18 29,15', F: '28,35 36,20',
      s: '4,33 24,17 30,24 33,12', S: '19,22 36,26', r: '25,10', R: '32,4', g: '22,29 34,14', G: '17,29 30,8',
      a: '7,37 10,29 26,36 36,35 29,17', e: '7,40 4,29 25,23 31,25 36,18', '+': '14,40 3,34 35,31 29,12', '!': '27,41 13,35 13,26 28,26 37,22', v: '25,14',
      p: '19,44', q: '22,44', l: '4,24', c: '6,25 37,10',
      o: '27,38 28,40 8,34 34,35 34,36 28,9', O: '14,38 27,28 28,19', x: '3,40 3,41 11,28 37,30', d: '19,30 30,10', '|': '2,41 13,24 26,24 16,8', '*': '6,29',
    },
    above: { f: '15,14 23,15', F: '19,14', e: '26,14', '!': '12,14' },
    lamps: [
      [10.5, 38.14, 0.9, 'warm', 1, 4, 'wall'],
      [13.14, 38.5, 1.2, 'warm', 2, 7, 'wall'], [28.86, 40.5, 1.2, 'warm', 2, 7, 'wall'], [21, 32.86, 1.8, 'red', 1.7, 7, 'wall'], [19.86, 34, 1.8, 'red', 1.5, 6, 'wall'],
      [13.14, 34, 3.4, 'warm', 2.2, 8, 'wall'], [18, 26.14, 5.6, 'warm', 2.2, 8, 'wall'], [24, 26.14, 5.6, 'warm', 2, 8, 'wall'], [28.86, 31.5, 7.8, 'warm', 2.2, 8, 'wall'], [28.86, 36, 7.8, 'warm', 2, 7, 'wall'],
      [16.5, 32.5, 0.2, 'ice', 1.6, 5], [23.4, 41.86, 4.8, 'ice', 1.6, 7, 'wall'], [18.6, 41.86, 4.8, 'ice', 1.6, 7, 'wall'],
      [14.5, 14.14, 5.2, 'fire', 1.2, 5, 'wall'], [23.5, 14.14, 5.2, 'fire', 1.2, 5, 'wall'], [19.5, 17, 6.7, 'cool', 2.2, 8], [14.5, 21, 6.7, 'cool', 2, 7], [24.5, 21, 6.7, 'cool', 2, 7],
      [33.5, 27.14, 7.7, 'fire', 1, 4, 'wall'], [28.14, 25, 7.8, 'warm', 2, 7, 'wall'], [37.86, 25, 7.8, 'warm', 2, 7, 'wall'], [28.14, 21.5, 6.3, 'warm', 2, 7, 'wall'], [37.86, 19, 4.8, 'warm', 2.2, 8, 'wall'], [28.14, 16, 3.2, 'warm', 2.2, 8, 'wall'],
      [37.86, 22.5, 1.2, 'green', 1.4, 5, 'wall'], [37.86, 6, 2, 'red', 2, 8, 'wall'], [28.14, 7.5, 1.6, 'red', 1.8, 7, 'wall'], [33, 3.14, 1.8, 'warm', 2, 8, 'wall'], [37.86, 11, 2.6, 'green', 1.2, 5, 'wall'],
    ],
    deco: [
      ['truss', 13, 29, 30.5, 8.6], ['truss', 13, 29, 37.5, 8.6], ['chain', 19.5, 30.5, 5.4, 8.6], ['chain', 23.5, 37.5, 4.2, 8.6], ['cage', 24, 34, 3.4, 10.5],
      ['truss', 28, 38, 12, 7.6], ['chain', 32.5, 12, 3, 7.6], ['pipe', 3, 12, 34.8, 3.7], ['pipe', 12, 27, 24.8, 6.9], ['column', 13.5, 15.9, 4.4, 5.7], ['column', 19.5, 15.9, 4.4, 5.7], ['column', 25.5, 15.9, 4.4, 5.7],
      ['locker', 6.2, 36.3, 0], ['locker', 6.8, 36.3, 0],
    ],
  });
  levels.push({
    id: 'pump-rooms', name: 'Pump Rooms', par: 540, angle: 0, rev: 2, size: [50, 42],
    text: { intro: 'PUMP ROOMS. Three basins, full to the brim. The way on is at the bottom of one.', outro: 'One more level down. You can hear hammers.' },
    base: { floor: 'grate', ceil: 'beams', wall: 7, light: 14 },
    start: { weapons: [2, 3], armor: 100, armorType: 1, ammo: { bullets: 100, shells: 24 }, weapon: 3 },
    zones: [
      cut(2, 32, 8, 38, { floor: 'tile', ceil: 'panel', wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      // the pump hall: gantries over three basins
      cut(10, 20, 37, 38, { floor: 'grate', ceil: 'rock', f: 0, c: 4, wall: 4, light: 14, side: 5, up: [2, 1] }),
      zone(12, 22, 18, 30, { floor: 'tile', f: -2, side: 5 }), zone(12, 23, 12, 30, { floor: 'grate', ramp: ['y', -1.75, 0], c: 4, side: 9 }),
      zone(21, 22, 27, 30, { floor: 'tile', f: -2, side: 5 }), zone(21, 23, 21, 30, { floor: 'grate', ramp: ['y', -1.75, 0], c: 4, side: 9 }),
      zone(30, 22, 36, 30, { floor: 'tile', f: -2.25, side: 5 }), zone(30, 22, 30, 30, { floor: 'grate', ramp: ['y', -2, 0], c: 4, side: 9 }),
      rock(18, 26, 18, 26, { wall: 7 }), rock(36, 26, 36, 26, { wall: 7 }), // pump columns, with a valve on each
      // under the gantry, only seen from the bottom of the first basin
      zone(14, 31, 16, 33, { floor: 'tile', f: -2, slab: [-0.18, 0, 'grate'], side: 5, secret: { z: -2.5, how: 'open' } }),
      // the raised pipe walk along the south wall
      zone(20, 36, 37, 38, { floor: 'plank', f: 1.4, side: 3 }), zone(15, 36, 19, 38, { floor: 'plank', ramp: ['x', 0.25, 1.2], c: 4, side: 3 }),
      // the way down: a culvert under the north gantry
      zone(24, 20, 24, 21, { floor: 'tile', f: -2, slab: [-0.18, 0, 'grate'], side: 5 }),
      // the sump: a drowned engine hall
      cut(12, 4, 36, 18, { floor: 'tile', ceil: 'rock', f: -2, c: 3, wall: 7, light: 16, side: 5, up: [0.5, 1] }),
      zone(12, 4, 15, 18, { floor: 'grate', f: 0, side: 9 }),
      zone(16, 4, 23, 5, { floor: 'plank', ramp: ['x', -0.25, -2], c: 3, side: 3 }),
      zone(17, 8, 33, 15, { hazard: 'sludge', f: -2.25 }),
      zone(24, 8, 25, 15, { floor: 'grate', f: -2, side: 9 }),
      zone(23, 10, 26, 13, { floor: 'grate', f: -1.75, side: 9 }), zone(24, 11, 25, 12, { floor: 'grate', f: -1.5, side: 9 }),
      zone(33, 5, 36, 7, { floor: 'grate', f: -0.7, side: 9 }), zone(29, 5, 32, 5, { floor: 'grate', ramp: ['x', -1.75, -1], c: 3, side: 9 }),
      zone(33, 17, 36, 18, { floor: 'plank', f: -1.25, side: 3 }), zone(30, 17, 32, 18, { floor: 'plank', ramp: ['x', -1.75, -1.3], c: 3, side: 3 }),
      rock(20, 7, 21, 8, { wall: 7 }), rock(28, 7, 29, 8, { wall: 7 }), rock(20, 15, 21, 16, { wall: 7 }), rock(28, 15, 29, 16, { wall: 7 }),
      // the settling house, behind the cobalt door
      cut(39, 18, 47, 34, { floor: 'tile', ceil: 'rock', f: 0, c: 4, wall: 5, light: 15, side: 5, up: [2, 1] }),
      zone(41, 20, 45, 28, { floor: 'tile', f: -1, side: 5 }), zone(41, 21, 41, 24, { floor: 'grate', ramp: ['y', -0.25, -0.85], c: 4, side: 9 }), zone(42, 22, 45, 27, { hazard: 'sludge', f: -1.15 }),
      zone(43, 24, 44, 25, { floor: 'grate', f: -0.85, side: 9 }),
      zone(46, 18, 47, 28, { floor: 'plank', f: 1.4, side: 3 }), zone(46, 29, 47, 33, { floor: 'plank', ramp: ['y', 1.2, 0.2], c: 4, side: 3 }),
      cut(40, 36, 46, 39, { floor: 'tile', ceil: 'panel', wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      // hidden
      cut(39, 11, 44, 16, { floor: 'grate', ceil: 'beams', f: 0, h: 1.5, wall: 7, light: 13, lamp: ['green', 1.7, 5], secret: true }),
      cut(38, 5, 41, 8, { floor: 'dirt', ceil: 'rock', f: -0.7, h: 1.4, wall: 6, light: 16, lamp: ['green', 1.7, 5], secret: true }),
    ],
    pools: [
      { r: [12, 22, 18, 30], hi: -0.12, on: 'dryA' }, { r: [21, 22, 27, 30], hi: -0.12, on: 'dryB' }, { r: [30, 22, 36, 30], hi: -0.12, on: 'dryC' },
    ],
    panels: [
      [9, 33, 'note', '', { face: 'w', text: 'THREE VALVES. EACH WORKS MORE THAN ONE BASIN, SO MIND WHAT YOU FILL. ALL THREE DRY AND THE CULVERT GRATE DROPS.' }],
      [16, 19, 'sign', '', { face: 's', glyph: 2, size: 0.85, lit: 'dryA' }], [22, 19, 'sign', '', { face: 's', glyph: 2, size: 0.85, lit: 'dryB' }], [33, 19, 'sign', '', { face: 's', glyph: 2, size: 0.85, lit: 'dryC' }],
      [28, 19, 'lever', 'valveOne', { face: 's' }],
      [18, 26, 'lever', 'valveTwo', { face: 'w' }], [36, 26, 'lever', 'valveThree', { face: 'w' }],
      [14, 19, 'button', 'short', { glyph: 3, face: 'n' }],
      [48, 19, 'target', 'bull', { z: 2.6 }],
    ],
    puzzles: [
      { out: 'dry', wires: { valveOne: ['dryA', 'dryB'], valveTwo: ['dryB', 'dryC'], valveThree: ['dryB'] }, say: 'The last basin gurgles dry. Below you a grate drops.' },
      { out: 'sprung', taken: 'cobalt', say: 'The engines were not empty.' },
    ],
    gates: [
      { at: [24, 19], on: 'dry', say: 'The culvert grate. It drops when all three basins are dry.' },
      { at: [13, 19], on: 'short', say: 'Bolted from the other side.' },
      { at: [40, 17], on: 'bull', hidden: true },
    ],
    cracks: [{ at: [37, 6] }],
    put: {
      '@': '4,35', D: '9,35 43,35', W: '38,33', X: '47,38',
      h: '14,34 24,33 32,34 13,8 14,12 19,18 40,31 44,38', H: '17,34 28,34 15,17 41,33',
      f: '35,21 11,24 14,5 35,18 47,20', F: '29,21 13,15 47,26',
      s: '15,27 24,28 33,26 20,12 32,10 43,30', S: '25,25 30,12 41,38', r: '34,28 45,33', R: '16,25 30,17', g: '31,17 43,20', G: '19,10 40,24',
      a: '3,33 11,37 26,38 13,18 35,6 40,20', e: '7,33 37,20 34,18 47,18 46,38', c: '33,18 13,6', '+': '10,21 27,24 36,37 12,17 40,34 40,38', '!': '14,24 23,24 35,24 22,5 34,5 46,18', v: '37,38',
      t: '25,12', N: '24,11', p: '15,32', q: '40,13',
      o: '20,33 20,34 27,37 18,18 35,9 36,9 40,19', O: '10,30 29,31 16,12 45,31', x: '3,37 3,38 37,31 37,32 12,10', d: '16,24 27,17', '|': '2,32 12,4 40,39', '*': '34,24',
    },
    lamps: [
      [16.5, 20.14, 1.8, 'warm', 2.2, 8, 'wall'], [26.5, 20.14, 1.8, 'warm', 2.2, 8, 'wall'], [35.5, 20.14, 1.8, 'warm', 2.2, 8, 'wall'], [10.14, 27, 1.8, 'warm', 2, 7, 'wall'], [37.86, 29, 1.8, 'warm', 2, 7, 'wall'],
      [14, 34.5, 3.4, 'warm', 2, 7], [24, 34.5, 3.4, 'warm', 2.2, 8], [33, 34.5, 3.4, 'warm', 2.2, 8],
      [15.5, 30.86, -1, 'green', 1.6, 6, 'wall'], [18.86, 24.5, -1, 'green', 1.6, 6, 'wall'], [24.5, 30.86, -1, 'green', 1.6, 6, 'wall'], [27.86, 25, -1, 'green', 1.6, 6, 'wall'], [33.5, 30.86, -1.1, 'green', 1.6, 6, 'wall'], [36.86, 24, -1.1, 'green', 1.6, 6, 'wall'],
      [24.5, 19.94, -0.6, 'red', 1, 4, 'wall'],
      [12.14, 8, 1.6, 'warm', 2, 7, 'wall'], [12.14, 15, 1.6, 'warm', 2, 7, 'wall'], [18.5, 4.14, 0.3, 'warm', 2, 7, 'wall'], [26.5, 4.14, -0.4, 'warm', 2.2, 8, 'wall'], [34.5, 4.14, 1, 'warm', 2.2, 8, 'wall'], [36.86, 12, -0.4, 'fire', 2, 8, 'wall'], [31, 18.86, -0.5, 'warm', 2, 7, 'wall'], [22.5, 18.86, -0.6, 'fire', 1.6, 6, 'wall'], [25, 12, 1.8, 'ice', 2.4, 8],
      [39.14, 22, 1.8, 'warm', 2, 7, 'wall'], [43.5, 24.5, 3, 'ice', 2.2, 8], [47.86, 23, 2.8, 'warm', 2, 7, 'wall'], [43.5, 34.86, 1.6, 'warm', 1.8, 6, 'wall'], [39.14, 30, 1.6, 'warm', 2, 7, 'wall'], [47.86, 31, 2.2, 'red', 1.6, 6, 'wall'],
    ],
    deco: [
      ['truss', 10, 38, 21.4, 3.1], ['truss', 10, 38, 31.5, 3.1], ['truss', 12, 37, 9.5, 2.2], ['truss', 12, 37, 14.5, 2.2], ['chain', 15.5, 26, 0.9, 3.1], ['chain', 24.5, 26, 0.7, 3.1], ['chain', 33.5, 26, 0.9, 3.1],
      ['pipe', 10, 38, 20.2, 2.6], ['pipe', 10, 38, 38.8, 3], ['pipe', 16, 37, 18.8, 0.6], ['wheel', 14.5, 21, 0], ['chain', 30.5, 11.5, -0.2, 2.4], ['chain', 19.5, 13, -0.4, 2.4],
      ['column', 13.4, 30.9, -2, -0.18], ['column', 16.6, 30.9, -2, -0.18], ['locker', 6.2, 32.3, 0], ['locker', 6.8, 32.3, 0], ['pipe', 39, 48, 34.8, 2.6],
    ],
  });
  levels.push({
    id: 'stamp-mill', name: 'Stamp Mill', par: 480, angle: 0, size: [50, 42],
    text: { intro: 'STAMP MILL. The belts still run and the stamps still fall. Watch the shadows on the floor.', outro: 'The hammers stop. The silence is worse.' },
    base: { floor: 'tile', ceil: 'beams', wall: 4, light: 14 },
    start: { weapons: [2, 3, 4], armor: 100, armorType: 1, ammo: { bullets: 110, shells: 24, charges: 5 }, weapon: 3 },
    zones: [
      cut(2, 4, 8, 10, { floor: 'plank', ceil: 'beams', wall: 3, light: 12, lamp: ['warm', 2, 7, 5] }),
      // the stamp line: a belt under three heads, with a walk above it
      cut(10, 3, 45, 11, { floor: 'tile', ceil: 'rock', f: 0, c: 3.6, wall: 4, light: 14, side: 9, up: [2, 1] }),
      zone(10, 3, 45, 4, { slab: [1.45, 1.6, 'grate'] }),
      zone(40, 5, 45, 5, { floor: 'plank', ramp: ['x', 1.4, 0.15], c: 3.6, side: 3 }),
      zone(12, 6, 43, 8, { floor: 'grate' }),
      ...[15, 23, 31].flatMap((x) => [zone(x, 3, x + 2, 4, { noslab: true, f: 1.6, side: 9 }), rock(x, 5, x + 2, 5, { wall: 9 }), rock(x, 9, x + 2, 11, { wall: 9 }), zone(x, 6, x + 2, 8, { c: 1.9, floor: 'tile' })]),
      cut(24, 9, 24, 11, { floor: 'grate', ceil: 'beams', f: 0, h: 1.2, wall: 9, light: 16, secret: { how: 'open' } }),
      // down to the sorting floor
      cut(43, 12, 45, 17, { floor: 'plank', ceil: 'beams', ramp: ['y', -0.25, -1.5], h: 1.5, wall: 3, light: 16 }),
      cut(28, 14, 41, 24, { floor: 'tile', ceil: 'rock', f: -1.5, c: 2, wall: 2, light: 14, side: 5, up: [0.5, 1] }),
      cut(42, 17, 45, 19, { floor: 'tile', ceil: 'beams', f: -1.5, h: 1.6, wall: 2, light: 15 }),
      zone(28, 14, 30, 16, { floor: 'plank', f: -0.6, side: 3 }), zone(31, 14, 33, 14, { floor: 'plank', ramp: ['x', -0.8, -1.3], c: 2, side: 3 }),
      zone(33, 22, 41, 24, { floor: 'plank', f: 0.1, side: 3 }), zone(28, 24, 32, 24, { floor: 'plank', ramp: ['x', -1.3, -0.15], c: 2, side: 3 }),
      // the long row: nine heads in a line, and a stop button that does not last
      cut(5, 19, 26, 21, { floor: 'grate', ceil: 'beams', f: -1.5, c: 0.4, wall: 9, light: 15 }),
      cut(2, 17, 3, 23, { floor: 'tile', ceil: 'beams', f: -1.5, h: 1.7, wall: 5, light: 13 }),
      cut(4, 14, 9, 17, { floor: 'tile', ceil: 'beams', f: -1.5, h: 1.7, wall: 5, light: 13, lamp: ['cool', 1.8, 6] }),
      cut(2, 13, 3, 16, { floor: 'tile', ceil: 'beams', f: -1.5, h: 1.7, wall: 5, light: 13 }),
      cut(11, 14, 14, 16, { floor: 'dirt', ceil: 'rock', f: -1.5, h: 1.4, wall: 6, light: 24 }),
      // the casting floor, behind the brass door
      cut(4, 27, 44, 39, { floor: 'tile', ceil: 'rock', f: -2, c: 3.4, wall: 6, light: 16, side: 5, up: [0.4, 1] }),
      zone(33, 27, 44, 29, { floor: 'plank', f: -1.5, side: 3 }), zone(41, 30, 44, 31, { floor: 'plank', f: -1.75, side: 3 }),
      cut(35, 26, 35, 26, { floor: 'plank', ceil: 'beams', f: 0.1, h: 1.3, wall: 3, light: 16 }), zone(34, 27, 35, 27, { floor: 'plank', f: 0.1, c: 3.4, side: 3 }), zone(36, 27, 41, 27, { floor: 'plank', ramp: ['x', -0.15, -1.3], c: 3.4, side: 3 }),
      zone(12, 31, 30, 36, { hazard: 'slag', f: -2.3, side: 6 }), zone(20, 31, 21, 36, { floor: 'tile', f: -2, side: 5 }),
      zone(11, 31, 11, 36, { floor: 'rock', f: -2.15 }), zone(31, 31, 31, 36, { floor: 'rock', f: -2.15 }),
      zone(4, 27, 32, 28, { slab: [0.06, 0.2, 'grate'] }), zone(4, 29, 5, 37, { floor: 'grate', ramp: ['y', 0, -1.8], c: 3.4, side: 9 }),
      cut(6, 24, 10, 25, { floor: 'tile', ceil: 'panel', f: -2, h: 1.3, wall: 5, light: 11, lamp: ['cool', 2, 6] }),
      // hidden
      cut(43, 22, 45, 25, { floor: 'plank', ceil: 'beams', f: 0.1, h: 1.5, wall: 3, light: 13, lamp: ['green', 1.7, 5], secret: true }),
      cut(46, 34, 48, 38, { floor: 'dirt', ceil: 'rock', f: -2, h: 1.5, wall: 6, light: 14, lamp: ['green', 1.7, 5], secret: true }),
    ],
    belts: [{ r: [12, 6, 43, 8], dx: 1, speed: 1.5, stop: 'power' }, { r: [5, 19, 26, 21], dx: 1, speed: 1.2, stop: 'halt' }],
    crushers: [
      { r: [15, 6, 17, 8], wait: 1.9, stop: 'power' }, { r: [23, 6, 25, 8], wait: 1.6, phase: 0.8, stop: 'power' }, { r: [31, 6, 33, 8], wait: 1.4, phase: 1.5, stop: 'power' },
      ...[7, 11, 15, 19, 23].map((x, k) => ({ r: [x, 19, x + 1, 21], wait: 0.42, phase: k * 0.35, stop: 'halt' })),
    ],
    tubs: [{ at: [39, 20], to: [32, 20] }],
    plates: [{ at: [32, 20], id: 'plateTub' }, { at: [29, 15], id: 'plateYou' }],
    skips: [{ at: [25, 29], z: 2.4, on: 'drop', r: 1.9, dmg: 320 }],
    panels: [
      [9, 6, 'note', '', { face: 'w', text: 'NO MAN TO WALK THE BELT WHILE THE STAMPS ARE DOWN. COUNT THE BEAT, THEN GO. THE STOP CORD FOR THE LONG ROW HOLDS FOR TWELVE SECONDS. IT HAS NEVER HELD FOR THIRTEEN.' }],
      [38, 13, 'note', '', { text: 'WEIGHBRIDGE: BOTH PLATES DOWN TOGETHER OR THE CHUTE STAYS SHUT. ONE MAN AND ONE TUB WILL DO IT.' }],
      [27, 18, 'button', 'halt', { glyph: 5, face: 'e', time: 12 }],
      [45, 28, 'target', 'bull', { z: 0.6 }],
      [27, 40, 'target', 'drop', { z: -0.5 }],
    ],
    puzzles: [
      { out: 'chute', all: ['plateTub', 'plateYou'], say: 'Both plates down. The chute to the long row grinds open.' },
      { out: 'ambush', taken: 'brass', say: 'Behind the lockers!' },
      { out: 'power', enter: [2, 13, 3, 23], quiet: true },
    ],
    gates: [
      { at: [27, 20], on: 'chute', say: 'A chute, held by the weighbridge.' },
      { at: [4, 20], on: 'halt', say: 'It answers to the stop cord at the other end of the row.' },
      { at: [10, 15], on: 'ambush', hidden: true },
      { at: [42, 24], on: 'bull', hidden: true },
    ],
    cracks: [{ at: [45, 36] }],
    put: {
      '@': '4,7', D: '9,8 8,26', Z: '35,25', X: '5,24',
      h: '20,10 28,10 37,10 32,18 38,16 12,20 17,20 30,28 36,31 16,29', H: '13,10 13,14 35,17 25,38 21,20',
      f: '38,23 30,14 42,37 8,38 13,38', F: '40,23 40,37 24,28',
      s: '36,18 24,20 38,34 20,34 9,30', S: '28,30 33,38', r: '43,10 34,30 12,15', R: '30,19 8,33', g: '22,38 14,33', G: '37,37 26,32',
      a: '3,5 20,11 41,10 29,23 34,16 5,16 43,38 6,30 23,30', e: '7,9 36,10 37,24 40,15 8,14 32,38 16,30', c: '35,23 3,22 40,28 11,37', '+': '12,10 28,11 44,19 41,22 4,15 38,38 7,25 24,38', '!': '45,3 44,8 33,23 28,16 6,14 34,38 9,28', v: '20,5 36,28',
      Y: '6,16', p: '44,24', q: '47,37', l: '24,11 47,36',
      o: '13,5 36,11 37,11 34,18 33,18 40,31 41,31 32,30', O: '19,11 27,5 41,14 4,38 18,30 33,34', x: '3,9 3,10 4,10 32,17 33,17 8,17 43,27', d: '27,10 16,20 25,34', '|': '2,4 10,25', '*': '24,7 14,20',
    },
    above: { f: '20,3 28,4', F: '36,3', a: '21,4', e: '29,3', '!': '12,3', '+': '10,28', c: '18,28' },
    lamps: [
      [13, 5.2, 2.9, 'warm', 2.2, 8], [20.5, 7.5, 3, 'warm', 2.4, 8], [28.5, 7.5, 3, 'warm', 2.4, 8], [37, 7.5, 3, 'warm', 2.6, 9], [43.5, 8, 3, 'warm', 2, 7],
      [16.5, 7.5, 1.7, 'red', 1.1, 5], [24.5, 7.5, 1.7, 'red', 1.1, 5], [32.5, 7.5, 1.7, 'red', 1.1, 5], [20.5, 3.14, 1, 'green', 1.1, 5, 'wall'], [28.5, 3.14, 1, 'green', 1.1, 5, 'wall'], [38.5, 3.14, 1, 'green', 1.1, 5, 'wall'], [24.5, 11.8, 0.9, 'green', 1.2, 4],
      [43.14, 14.5, 0.6, 'fire', 1.2, 5, 'wall'], [45.86, 18.5, -0.4, 'warm', 1.6, 6, 'wall'],
      [31, 18.5, 1.4, 'warm', 2.2, 8], [37.5, 18.5, 1.4, 'warm', 2.4, 8], [32.5, 24.86, 1, 'warm', 1.8, 7, 'wall'], [39.5, 24.86, 1.2, 'warm', 2, 7, 'wall'], [28.14, 15.5, 0.6, 'ice', 1.6, 6, 'wall'], [32.5, 20.5, 1, 'ice', 1.3, 5],
      [25.8, 19.14, -0.5, 'red', 1.7, 6, 'wall'], [21.5, 19.14, -0.4, 'red', 1.7, 6, 'wall'], [17.5, 21.86, -0.4, 'red', 1.7, 6, 'wall'], [13.5, 19.14, -0.4, 'red', 1.7, 6, 'wall'], [9.5, 21.86, -0.4, 'red', 1.7, 6, 'wall'], [5.5, 19.14, -0.4, 'warm', 1.6, 5, 'wall'],
      [2.14, 20, -0.4, 'warm', 1.8, 6, 'wall'], [2.14, 14.5, -0.4, 'warm', 1.6, 6, 'wall'], [12, 14.5, -0.5, 'red', 0.9, 4],
      [38.5, 27.14, -0.2, 'warm', 2, 7, 'wall'], [43.86, 29, 0, 'warm', 2, 7, 'wall'], [43.86, 35, -0.4, 'fire', 1.8, 7, 'wall'], [36.5, 34, 2.4, 'warm', 2.4, 9], [36.5, 38.86, -0.4, 'warm', 2, 7, 'wall'], [21, 33.5, 2.2, 'fire', 2.2, 9], [27.5, 38.86, 1.2, 'ice', 1.6, 6, 'wall'], [16.5, 38.86, -0.4, 'warm', 2.2, 8, 'wall'], [8, 34, 2.2, 'warm', 2.4, 9], [16.5, 27.14, 1.2, 'warm', 2, 8, 'wall'], [26.5, 27.14, 1.2, 'warm', 2, 8, 'wall'], [16.5, 27.14, -0.9, 'green', 1.1, 5, 'wall'], [26.5, 27.14, -0.9, 'green', 1.1, 5, 'wall'],
    ],
    deco: [
      ['truss', 10, 46, 5.6, 3], ['truss', 10, 46, 9.4, 3], ['pipe', 28, 42, 23.8, 1.4], ['chain', 35.5, 16, 0.4, 2], ['chain', 31, 21, 0.6, 2],
      ['truss', 4, 45, 30.4, 2.5], ['truss', 4, 45, 36.6, 2.5], ['chain', 14.5, 33.5, 0.2, 2.5], ['chain', 29, 34, 0.6, 2.5], ['cage', 17, 34, -0.4, 3.4],
      ['column', 7.5, 28.9, -2, 0.06], ['column', 14.5, 28.9, -2, 0.06], ['column', 20.5, 28.9, -2, 0.06], ['column', 29.5, 28.9, -2, 0.06], ['wheel', 35.5, 33, -2], ['locker', 9.6, 14.3, -1.5], ['locker', 9, 14.3, -1.5],
    ],
  });
  levels.push({
    id: 'tally-house', name: 'Tally House', par: 540, angle: 270, size: [48, 46],
    text: { intro: 'TALLY HOUSE. They buried the offices with the clerks inside. The vault is still locked, and so is what they kept in it.', outro: 'The books are closed. Below here nobody kept count.' },
    base: { floor: 'plank', ceil: 'panel', wall: 3, light: 13 },
    start: { weapons: [2, 3, 4], armor: 100, armorType: 1, ammo: { bullets: 120, shells: 28, charges: 6 }, weapon: 3 },
    zones: [
      cut(20, 39, 27, 43, { floor: 'tile', ceil: 'panel', h: 1.6, wall: 5, light: 11, lamp: ['cool', 2, 7, 5] }),
      // the great hall: a mezzanine all the way round, stairs at the south end, the vault in the north wall
      cut(15, 18, 32, 36, { floor: 'tile', ceil: 'panel', f: 0, c: 4.2, wall: 3, light: 13, side: 5, up: [1.6, 2] }),
      zone(15, 18, 32, 19, { slab: [1.65, 1.8, 'plank'] }), zone(15, 20, 16, 30, { slab: [1.65, 1.8, 'plank'] }), zone(31, 20, 32, 30, { slab: [1.65, 1.8, 'plank'] }),
      zone(15, 31, 16, 36, { floor: 'plank', ramp: ['y', 1.55, 0.25], c: 4.2, side: 3 }), zone(31, 31, 32, 36, { floor: 'plank', ramp: ['y', 1.55, 0.25], c: 4.2, side: 3 }),
      zone(21, 24, 26, 30, { floor: 'gravel', f: -0.25, side: 5 }),
      zone(23, 26, 24, 28, { floor: 'rock', f: 0.5, side: 6 }),
      // east, ground floor: the ledger room, a maze of shelves
      cut(34, 21, 45, 32, { floor: 'plank', ceil: 'panel', f: 0, h: 1.9, wall: 3, light: 14, side: 3 }),
      rock(36, 23, 36, 25, { wall: 3 }), rock(36, 27, 36, 30, { wall: 3 }), rock(39, 21, 39, 24, { wall: 3 }), rock(39, 26, 39, 28, { wall: 3 }), rock(39, 30, 39, 32, { wall: 3 }), rock(42, 23, 42, 26, { wall: 3 }), rock(42, 28, 42, 31, { wall: 3 }),
      // west, ground floor: the lamp room, black as pitch until the breaker is found
      cut(2, 21, 13, 32, { floor: 'tile', ceil: 'beams', f: 0, h: 1.9, wall: 5, light: 28, side: 5 }),
      rock(4, 21, 4, 32, { wall: 7 }), rock(6, 23, 7, 24, { wall: 5 }), rock(9, 23, 10, 24, { wall: 5 }), rock(6, 28, 7, 29, { wall: 5 }), rock(9, 28, 10, 29, { wall: 5 }),
      // east, upper floor: the pay office, a counter with a drop behind it
      cut(34, 9, 45, 19, { floor: 'plank', ceil: 'panel', f: 1.8, h: 1.8, wall: 2, light: 13, side: 3, lamp: ['warm', 2, 7, 6] }),
      zone(38, 9, 45, 13, { floor: 'tile', f: 0.6, c: 3.6, side: 5 }), zone(34, 9, 37, 9, { floor: 'plank', ramp: ['x', 1.55, 0.8], c: 3.6, side: 3 }),
      // west, upper floor: the drawing office, with a skylight
      cut(2, 9, 13, 19, { floor: 'plank', ceil: 'panel', f: 1.8, h: 1.8, wall: 2, light: 13, side: 3 }),
      zone(5, 12, 10, 16, { ceil: 'sky', c: 5.2, f: 1.8 }), zone(6, 13, 9, 15, { floor: 'tile', f: 1.2, c: 5.2, side: 5 }), zone(9, 13, 9, 15, { f: 1.5 }),
      zone(2, 9, 4, 10, { floor: 'plank', f: 2.4, c: 3.9, side: 3 }), zone(5, 9, 5, 10, { floor: 'plank', f: 2.1, c: 3.9, side: 3 }),
      // the vault, with a closet on either side of it; and the way down, by the front door
      cut(18, 8, 29, 16, { floor: 'tile', ceil: 'panel', f: 0, h: 2.2, wall: 4, light: 13, side: 9, up: [1.2, 9], lamp: ['cool', 2.2, 8, 6] }),
      zone(22, 8, 25, 10, { floor: 'grate', f: 0.5, side: 9 }), zone(22, 11, 25, 11, { floor: 'grate', f: 0.25, side: 9 }),
      cut(15, 11, 16, 13, { floor: 'dirt', ceil: 'rock', f: 0, h: 1.3, wall: 6, light: 24 }), cut(31, 11, 32, 13, { floor: 'dirt', ceil: 'rock', f: 0, h: 1.3, wall: 6, light: 24 }),
      cut(10, 34, 13, 36, { floor: 'dirt', ceil: 'rock', f: 0.5, h: 1.3, wall: 6, light: 24 }), cut(34, 34, 37, 36, { floor: 'dirt', ceil: 'rock', f: 0.5, h: 1.3, wall: 6, light: 24 }),
      cut(24, 38, 24, 38, { floor: 'tile', ceil: 'panel', h: 1.2, wall: 5, light: 14 }), cut(18, 38, 18, 38, { floor: 'tile', ceil: 'panel', h: 1.2, wall: 5, light: 14 }),
      cut(9, 39, 18, 43, { floor: 'tile', ceil: 'panel', f: 0, c: 1.4, wall: 5, light: 11, side: 5, lamp: ['cool', 2, 7, 5] }), zone(9, 39, 15, 43, { floor: 'tile', ramp: ['x', -1.5, -0.25], c: 1.4, side: 5 }),
      // hidden: behind a false bookcase, under the drawing office, and on top of the pay office shelves
      cut(41, 34, 45, 38, { floor: 'plank', ceil: 'panel', f: 0, h: 1.4, wall: 3, light: 13, lamp: ['green', 1.7, 6], secret: true }),
      cut(2, 34, 7, 38, { floor: 'tile', ceil: 'beams', f: 0, h: 1.4, wall: 5, light: 14, lamp: ['green', 1.7, 6], secret: true }),
      cut(46, 15, 46, 17, { floor: 'plank', ceil: 'panel', f: 2.9, h: 0.9, wall: 3, light: 16, side: 3, secret: { how: 'open' } }),
    ],
    panels: [
      [22, 17, 'dial', 'dialOne', { face: 's', start: 3 }], [23, 17, 'dial', 'dialTwo', { face: 's', start: 5 }], [25, 17, 'dial', 'dialThree', { face: 's', start: 1 }], [26, 17, 'dial', 'dialFour', { face: 's', start: 0 }],
      [22, 38, 'note', '', { face: 's', text: 'NOTICE TO STAFF: THE LAMP ROOM IS OUT AGAIN. THE BREAKER IS ON ITS NORTH WALL. FEEL FOR IT.' }],
      [20, 17, 'note', '', { face: 's', text: 'FOUR DIALS, FOUR OFFICES. EACH OFFICE HOLDS ONE SIGN OF THE COMBINATION. THE DOTS BENEATH IT TELL YOU WHICH DIAL.' }],
      [46, 26, 'sign', '', { glyph: 2, dots: 1 }], [1, 26, 'sign', '', { glyph: 4, dots: 2 }], [42, 8, 'sign', '', { glyph: 0, dots: 3 }], [1, 9, 'sign', '', { glyph: 5, dots: 4 }],
      [11, 20, 'lever', 'breaker', { face: 's' }],
      [36, 24, 'note', '', { face: 'w', text: 'THE MISSING CLERK IS NOT MISSING. PULL THE SHELF WITH THE BIRD ON IT.' }],
      [43, 33, 'button', 'shelf', { glyph: 4, face: 'n' }],
      [33, 24, 'target', 'bull', { z: 2.9, face: 'w' }],
    ],
    puzzles: [
      { out: 'vault', set: { dialOne: 2, dialTwo: 4, dialThree: 0, dialFour: 5 }, say: 'Four clicks, and a very long groan. The vault is open.' },
      { out: 'trap', taken: 'crimson', say: 'The vault was not only for money.' },
    ],
    gates: [
      { at: [24, 17], on: 'vault', say: 'The vault. Four dials beside it, and no numbers on any of them.' },
      { at: [17, 12], on: 'trap', hidden: true }, { at: [30, 12], on: 'trap', hidden: true },
      { at: [14, 35], on: 'trap', hidden: true }, { at: [33, 35], on: 'trap', hidden: true },
      { at: [4, 26], on: 'breaker', say: 'The lamp cage. It is wired to the breaker.' },
      { at: [44, 33], on: 'shelf', hidden: true },
      { at: [5, 33], on: 'bull', hidden: true },
    ],
    put: {
      '@': '23,41', D: '24,37 33,28 14,27 33,18 14,18', Q: '18,37', X: '8,41',
      h: '19,33 28,32 18,22 30,21 37,22 41,25 44,30 35,31 40,17 36,11 5,18 11,11 22,14 26,14 11,35', H: '23,22 41,31 38,18 8,19 35,35 27,13',
      f: '43,22 43,11 3,12 32,12', F: '45,17 12,16 25,20',
      s: '8,14 42,16', S: '20,15', r: '8,26 12,30 16,12', R: '7,31 36,35', g: '24,33 40,28', G: '6,15 28,25',
      a: '21,40 29,35 35,22 45,28 5,21 36,17 12,10 27,9', e: '26,40 17,24 38,31 12,32 44,18 4,18 19,15', c: '40,10 13,35 28,15', l: '26,9 19,9', '+': '21,42 30,30 38,25 13,22 35,10 13,12 20,12', '!': '26,42 18,35 45,21 9,31 45,12 2,17 28,12 44,31', v: '37,9 2,24',
      u: '24,9', K: '23,8', p: '43,36', q: '4,36', i: '6,35',
      o: '29,20 30,20 17,28 34,30 39,29 10,17', O: '20,26 27,28 13,42', x: '21,39 27,43 18,32 34,32 37,13 13,9 3,19', d: '22,35 11,25 41,23 41,18 22,12', '|': '20,43 34,26 10,43', '*': '23,30 25,12',
    },
    above: { h: '16,22 31,27', H: '22,18', f: '20,19 31,21', F: '15,26 28,18', a: '32,29', e: '15,29', '!': '24,18 31,19' },
    lamps: [
      [24.5, 38.5, 1, 'warm', 0.9, 4],
      [20.5, 27, 3.6, 'warm', 2.4, 9], [27.5, 27, 3.6, 'warm', 2.4, 9], [24, 34, 3.6, 'warm', 2, 8], [24, 21.5, 3.6, 'warm', 2, 8],
      [19, 18.14, 1.1, 'warm', 1.7, 6, 'wall'], [29, 18.14, 1.1, 'warm', 1.7, 6, 'wall'], [24.5, 18.14, 1.3, 'red', 1.4, 5, 'wall'], [15.14, 23, 1, 'warm', 1.7, 6, 'wall'], [32.86, 23, 1, 'warm', 1.7, 6, 'wall'], [15.14, 29.5, 1, 'green', 1.2, 5, 'wall'], [32.86, 29.5, 1, 'green', 1.2, 5, 'wall'], [17.5, 36.86, 1.1, 'red', 1.5, 5, 'wall'],
      [35, 24.5, 1.5, 'warm', 1.7, 6], [37.9, 28.5, 1.5, 'warm', 1.7, 6], [40.9, 23, 1.5, 'warm', 1.6, 6], [41, 31, 1.5, 'warm', 1.5, 6], [44.4, 26.5, 1.5, 'cool', 2, 7], [44.5, 31.5, 1.5, 'green', 1.1, 5],
      [13, 25.6, 1.4, 'red', 0.8, 4], [11.5, 21.14, 1.4, 'red', 0.8, 3, 'wall'], [2.5, 26.5, 1.4, 'cool', 2, 6],
      [42.5, 9.14, 2.4, 'cool', 1.8, 6, 'wall'], [7.5, 14, 4.6, 'ice', 2.4, 8], [11.5, 17.5, 3.2, 'warm', 1.8, 7], [3, 9.14, 3.4, 'warm', 1.8, 6, 'wall'], [3.5, 17, 3.2, 'warm', 1.6, 6], [12, 10.5, 3.2, 'warm', 1.6, 6], [46.5, 16, 3.5, 'green', 1.2, 4],
      [23.5, 9, 1.8, 'ice', 2, 6],
      // the lamp room's own, once the breaker is thrown
      [5.5, 26.5, 1.7, 'warm', 2, 6.5, 'hang', 'breaker'], [8.5, 22.6, 1.7, 'warm', 2, 6, 'hang', 'breaker'], [8.5, 30.6, 1.7, 'warm', 2, 6, 'hang', 'breaker'], [11.6, 26.5, 1.7, 'warm', 1.8, 5, 'hang', 'breaker'],
    ],
    deco: [
      ['column', 16.9, 20.1, 0, 1.65], ['column', 31.1, 20.1, 0, 1.65], ['column', 21, 19.9, 0, 1.65], ['column', 27, 19.9, 0, 1.65], ['column', 16.9, 25, 0, 1.65], ['column', 31.1, 25, 0, 1.65], ['column', 16.9, 30.5, 0, 1.65], ['column', 31.1, 30.5, 0, 1.65],
      ['chain', 24, 27, 2.4, 4.2], ['truss', 15, 33, 22.5, 3.7], ['truss', 15, 33, 31.5, 3.7], ['locker', 21.2, 43.7, 0], ['locker', 21.8, 43.7, 0], ['pipe', 2, 14, 21.2, 1.7], ['pipe', 2, 14, 32.8, 1.7], ['pipe', 18, 30, 8.2, 2],
    ],
  });
  levels.push({
    id: 'firedamp', name: 'Firedamp', par: 540, angle: 0, size: [48, 46],
    text: { intro: 'FIREDAMP. The oldest workings, sealed after the fire. The rock is rotten here: some of it will come down if you ask it loudly.', outro: 'The slag closes over the pit behind you. There is one shaft left.' },
    base: { floor: 'dirt', ceil: 'rock', wall: 1, light: 16 },
    start: { weapons: [2, 3, 4, 5], armor: 100, armorType: 1, ammo: { bullets: 120, shells: 28, charges: 8, cells: 50 }, weapon: 3 },
    zones: [
      cut(2, 33, 8, 39, { floor: 'plank', ceil: 'beams', wall: 3, light: 13, lamp: ['warm', 2, 7] }),
      // the haulage road
      cut(10, 33, 32, 38, { floor: 'gravel', ceil: 'rock', f: 0, c: 2.3, wall: 1, light: 16, side: 3 }),
      zone(24, 37, 30, 38, { floor: 'plank', f: 0.6, side: 3 }), zone(20, 37, 23, 38, { floor: 'plank', ramp: ['x', 0.1, 0.5], c: 2.3, side: 3 }),
      // the powder magazine, where a full tub has to stand on the weighbridge
      cut(34, 29, 45, 43, { floor: 'plank', ceil: 'beams', f: 0, c: 3.2, wall: 3, light: 14, side: 3 }),
      zone(34, 29, 45, 31, { floor: 'plank', f: 1.4, side: 3 }), zone(44, 32, 45, 36, { floor: 'plank', ramp: ['y', 1.2, 0.2], c: 3.2, side: 3 }),
      rock(37, 34, 38, 35, { wall: 3 }), rock(41, 34, 42, 35, { wall: 3 }),
      // the shot-firer's cabin, and the fall it was wired to
      cut(20, 41, 25, 44, { floor: 'plank', ceil: 'beams', f: 0.6, h: 1.4, wall: 3, light: 13, lamp: ['warm', 1.8, 6] }),
      cut(24, 40, 24, 40, { floor: 'plank', ceil: 'beams', f: 0.6, h: 1.1, wall: 3, light: 16 }),
      cut(21, 30, 23, 31, { floor: 'gravel', ceil: 'rock', f: 0, h: 1.7, wall: 6, light: 17 }),
      // the old pit: down round the walls, or straight off the bridge; and the slag comes up after you
      cut(12, 10, 31, 29, { floor: 'gravel', ceil: 'rock', f: -5, c: 3.4, wall: 6, light: 17, side: 6, up: [0.6, 1] }),
      zone(12, 28, 31, 29, { floor: 'gravel', f: 0, side: 1 }),
      zone(30, 10, 31, 27, { floor: 'gravel', ramp: ['y', -2, -0.15], c: 3.4, side: 1 }),
      zone(12, 10, 29, 11, { floor: 'gravel', ramp: ['x', -4, -2.1], c: 3.4, side: 1 }),
      zone(12, 12, 13, 27, { floor: 'gravel', ramp: ['y', -4.05, -4.95], c: 3.4, side: 1 }),
      zone(17, 14, 19, 17, { floor: 'rock', f: -5.3 }), zone(24, 20, 27, 22, { floor: 'rock', f: -5.3 }), zone(16, 23, 18, 24, { floor: 'rock', f: -5.3 }),
      zone(21, 17, 23, 19, { floor: 'rock', f: -4.75, side: 6 }),
      zone(22, 12, 22, 27, { slab: [-0.14, 0, 'plank'] }), zone(12, 10, 28, 11, { slab: [-0.14, 0, 'plank'] }),
      // the stope to the west, with a sill to shoot from
      cut(2, 20, 10, 30, { floor: 'dirt', ceil: 'rock', f: 0, c: 3, wall: 1, light: 17, side: 1 }),
      zone(2, 20, 10, 22, { floor: 'plank', f: 1.2, side: 3 }), zone(2, 23, 3, 26, { floor: 'plank', ramp: ['y', 1, 0.2], c: 3, side: 3 }),
      // past the cobalt door: the gas gallery, two fuses and one charge
      cut(33, 9, 45, 26, { floor: 'gravel', ceil: 'beams', f: -2, c: 0.6, wall: 3, light: 16, side: 1, up: [-0.6, 1] }),
      rock(37, 12, 37, 17, { wall: 3 }), rock(37, 20, 37, 23, { wall: 3 }), rock(41, 11, 41, 15, { wall: 1 }), rock(41, 18, 41, 24, { wall: 1 }),
      zone(42, 15, 45, 18, { floor: 'plank', f: -1.2, side: 3 }), zone(43, 14, 44, 14, { floor: 'plank', f: -1.5, side: 3 }), zone(43, 19, 44, 19, { floor: 'plank', f: -1.5, side: 3 }), zone(43, 13, 44, 13, { floor: 'plank', f: -1.75, side: 3 }), zone(43, 20, 44, 20, { floor: 'plank', f: -1.75, side: 3 }),
      zone(38, 18, 40, 19, { hazard: 'slag', f: -2.1 }), zone(39, 18, 39, 19, { floor: 'plank', f: -2 }),
      cut(38, 7, 40, 7, { floor: 'gravel', ceil: 'rock', f: -2, h: 1.4, wall: 1, light: 17 }),
      cut(34, 2, 44, 6, { floor: 'tile', ceil: 'panel', f: -2, h: 1.5, wall: 5, light: 11, lamp: ['cool', 2, 7, 6] }),
      // sealed up: three walls that ring hollow, and a shelf only the slag can lift you to
      cut(11, 40, 17, 43, { floor: 'plank', ceil: 'beams', f: 0, h: 1.4, wall: 3, light: 14, lamp: ['green', 1.7, 6], secret: true }),
      cut(2, 13, 7, 18, { floor: 'dirt', ceil: 'rock', f: 1.2, h: 1.5, wall: 6, light: 16, lamp: ['green', 1.7, 6], secret: true }),
      cut(9, 13, 11, 16, { floor: 'rock', ceil: 'rock', f: -1.1, h: 1.3, wall: 6, light: 17, side: 6, lamp: ['green', 1.4, 5], secret: { how: 'open' } }),
    ],
    pools: [{ r: [12, 10, 29, 27], lo: -5.1, hi: -2.2, kind: 'slag', on: 'flood', fills: true, speed: 0.27 }],
    tubs: [{ at: [36, 40], to: [43, 40] }],
    plates: [{ at: [43, 40], id: 'weigh' }],
    panels: [
      [9, 35, 'note', '', { face: 'w', text: 'CRACKED ROCK COMES DOWN IF SOMETHING GOES OFF BESIDE IT. A BARREL WILL DO. STAND WELL BACK.' }],
      [19, 43, 'plunger', 'shotOne'],
      [35, 28, 'note', '', { face: 's', text: 'THE CABIN STAYS SHUT UNTIL THERE IS A FULL TUB ON THE WEIGHBRIDGE. PUSH. IT ROLLS.' }],
      [46, 11, 'button', 'fuseA', { glyph: 1, time: 9 }], [46, 24, 'button', 'fuseB', { glyph: 1, time: 9 }],
      [39, 27, 'note', '', { face: 'n', text: 'ONE CHARGE, TWO FUSES, NINE SECONDS. BOTH MUST BE BURNING.' }],
    ],
    puzzles: [
      { out: 'flood', taken: 'cobalt', say: 'The floor cracks. The slag is coming up. RUN.' },
      { out: 'charge', all: ['fuseA', 'fuseB'], say: 'Both fuses are lit. Down it comes.' },
    ],
    gates: [
      { at: [24, 39], on: 'weigh', say: 'The cabin. A wire runs from the lock to the weighbridge in the magazine.' },
    ],
    cracks: [{ at: [22, 32], on: 'shotOne' }, { at: [39, 8], on: 'charge' }, { at: [14, 39] }, { at: [6, 19] }],
    put: {
      '@': '4,36', D: '9,37 33,35 11,28', W: '32,11', X: '45,4',
      h: '19,34 27,34 31,37 38,37 43,42 36,32 5,28 26,29 22,30 36,14 40,22 43,22', H: '16,37 40,33 35,24 7,25',
      f: '40,30 6,21 44,16 36,25', F: '29,37 35,30 9,21 44,10',
      s: '37,42 25,18 38,13 14,28', S: '31,34 18,20 39,24', r: '20,25 27,14 35,18', R: '15,17 26,26 40,10', g: '43,37 16,20 26,24', G: '24,35 24,15 39,16',
      a: '7,34 12,38 35,37 40,42 3,28 24,29 35,10 43,25', e: '3,34 32,33 45,42 8,29 30,28 40,26', c: '21,42 44,29 10,22 45,15', l: '25,44 9,24 45,19', '+': '30,38 34,43 45,30 4,24 13,29 34,26 36,9', '!': '11,33 39,29 21,44 2,21 28,28 34,12 42,26 35,3', v: '34,33 45,9',
      N: '22,18', p: '10,14', q: '4,14',
      o: '14,38 13,38 15,38 31,33 40,37 41,37 40,38 35,34 7,20 6,20 12,29 36,21 36,22 44,25', O: '18,33 39,42 8,22 34,20', x: '2,38 3,39 35,42 34,42 45,33 28,38 9,30 40,12', d: '29,35 4,29 24,14 38,21', '|': '2,33 25,41 26,33 34,2', '*': '12,35 19,22',
    },
    above: { f: '14,11 26,11', F: '20,10 22,14', '!': '12,10', a: '12,11', c: '13,10', e: '28,10' },
    lamps: [
      [13, 35.5, 1.9, 'warm', 2, 7], [20, 35, 1.9, 'warm', 2.2, 8], [27.5, 35, 1.9, 'warm', 2, 8], [22.5, 33.14, 1.2, 'red', 1, 4, 'wall'], [14.5, 38.86, 1.4, 'fire', 0.9, 4, 'wall'],
      [38, 32.5, 2.6, 'warm', 2, 8], [43, 38.5, 2.6, 'warm', 2, 8], [37, 40.5, 2.6, 'warm', 2, 8], [43.5, 41.86, 1, 'green', 1.2, 4, 'wall'],
      [22.5, 30.5, 1.3, 'fire', 1.2, 5], [15, 29.86, 1.2, 'warm', 2, 7, 'wall'], [28.5, 29.86, 1.2, 'warm', 2, 7, 'wall'], [31.86, 24, 1, 'fire', 1.8, 7, 'wall'], [31.86, 16.5, 0, 'fire', 1.8, 7, 'wall'], [31.86, 12.6, -1, 'ice', 1.5, 5, 'wall'],
      [26, 10.14, 1.2, 'warm', 1.8, 7, 'wall'], [17, 10.14, 1.2, 'warm', 1.8, 7, 'wall'], [12.14, 19, -3.2, 'fire', 1.6, 7, 'wall'], [12.14, 25, -3.6, 'fire', 1.6, 7, 'wall'], [22.5, 18.5, -2.8, 'ice', 2.2, 8], [18.5, 16, -4.4, 'fire', 1.8, 7], [25.5, 21, -4.4, 'fire', 1.8, 7], [17, 23.5, -4.4, 'fire', 1.6, 6],
      [6, 27.5, 2.4, 'warm', 2, 8], [4.5, 20.14, 2.4, 'fire', 1.3, 5, 'wall'], [8.5, 20.14, 2.4, 'warm', 1.6, 6, 'wall'],
      [35.5, 11, 0.2, 'warm', 2, 7], [35.5, 22, 0.2, 'warm', 2, 7], [39.5, 14, 0.2, 'fire', 1.8, 7], [39.5, 23, 0.2, 'fire', 1.8, 7], [44, 16.5, 0.2, 'warm', 2, 7], [45.86, 12.2, -0.7, 'red', 1.3, 5, 'wall'], [45.86, 22.8, -0.7, 'red', 1.3, 5, 'wall'], [39.5, 9.3, 0.2, 'red', 1, 4],
    ],
    deco: [
      ['truss', 10, 33, 35.5, 1.8], ['truss', 34, 46, 33.4, 2.7], ['truss', 34, 46, 38.4, 2.7], ['prop', 16.5, 33.4, 0, 2.3], ['prop', 25.5, 33.4, 0, 2.3], ['prop', 12.5, 33.4, 0, 2.3],
      ['prop', 21.7, 14.4, -5, -0.14], ['prop', 22.9, 14.4, -5, -0.14], ['prop', 21.7, 24.4, -5, -0.14], ['prop', 22.9, 24.4, -5, -0.14], ['chain', 26.5, 17, -1.5, 3.4], ['chain', 17.5, 21, -1, 3.4], ['cage', 27.5, 25, -2, 3.4],
      ['truss', 34, 46, 12.5, 0.1], ['truss', 34, 46, 24.5, 0.1], ['wheel', 8.5, 27, 0], ['locker', 6.2, 33.3, 0],
    ],
  });
  levels.push({
    id: 'deepest-shaft', name: 'Deepest Shaft', par: 600, angle: 270, rev: 2, size: [46, 46],
    text: { intro: 'DEEPEST SHAFT. No clerks, no lamps, no bells. Take the last lift down. It is not coming back up.', outro: 'The seam is dead. Far above, the winder starts to turn. The lift is coming down for you.' },
    base: { floor: 'dirt', ceil: 'rock', wall: 8, light: 12 },
    start: { weapons: [2, 3, 4, 5], armor: 100, armorType: 1, ammo: { bullets: 130, shells: 30, charges: 10, cells: 60 }, weapon: 3 },
    zones: [
      cut(23, 37, 23, 37, { floor: 'plank', ceil: 'beams', h: 1.2, wall: 3, light: 15 }),
      cut(20, 39, 25, 43, { floor: 'plank', ceil: 'beams', wall: 3, light: 13, lamp: ['warm', 2, 7, 5] }),
      // the last landing: timber on one side, something else growing through the other
      cut(8, 28, 37, 36, { floor: 'plank', ceil: 'rock', f: 0, c: 3.6, wall: 8, light: 14, side: 3, up: [2, 1] }),
      zone(8, 28, 11, 36, { floor: 'plank', f: 1.6, side: 3 }), zone(12, 35, 17, 36, { floor: 'plank', ramp: ['x', 1.4, 0.15], c: 3.6, side: 3 }),
      zone(34, 28, 37, 36, { floor: 'plank', f: 1.6, side: 3 }), zone(28, 28, 33, 29, { floor: 'plank', ramp: ['x', 0.15, 1.4], c: 3.6, side: 3 }),
      zone(12, 31, 33, 32, { slab: [1.45, 1.6, 'grate'] }), rock(17, 29, 18, 30, { wall: 8 }), rock(27, 33, 28, 34, { wall: 8 }),
      zone(18, 34, 20, 34, { hazard: 'slag', f: -0.15 }), zone(24, 29, 25, 30, { hazard: 'slag', f: -0.15 }),
      // the lift, and the crimson door that shuts it off
      cut(20, 21, 25, 26, { floor: 'grate', ceil: 'beams', f: 0, h: 1.8, wall: 9, light: 14 }),
      // the heart of the seam: seven down, two galleries, four trenches
      cut(4, 2, 41, 19, { floor: 'gravel', ceil: 'rock', f: -7, c: 0.2, wall: 8, light: 15, side: 6, up: [-4.5, 6] }),
      zone(21, 20, 24, 20, { cut: true, floor: 'grate', ceil: 'rock', f: -7, h: 2.2, wall: 9 }),
      zone(4, 2, 41, 3, { slab: [-5, -4.85, 'grate'] }), zone(4, 4, 5, 12, { slab: [-5, -4.85, 'grate'] }), zone(40, 4, 41, 12, { slab: [-5, -4.85, 'grate'] }),
      zone(4, 13, 5, 19, { floor: 'plank', ramp: ['y', -5.1, -6.75], c: 0.2, side: 3 }),
      zone(40, 13, 41, 19, { floor: 'plank', ramp: ['y', -5.1, -6.75], c: 0.2, side: 3 }),
      zone(20, 2, 25, 4, { slab: [-5, -4.85, 'rock'] }),
      rock(12, 7, 13, 8, { wall: 6 }), rock(32, 7, 33, 8, { wall: 6 }), rock(12, 14, 13, 15, { wall: 6 }), rock(32, 14, 33, 15, { wall: 6 }),
      zone(16, 10, 29, 11, { floor: 'rock', f: -7.28 }), zone(8, 10, 9, 13, { floor: 'rock', f: -7.28 }), zone(36, 10, 37, 13, { floor: 'rock', f: -7.28 }),
      cut(1, 15, 2, 18, { floor: 'dirt', ceil: 'rock', f: -6.2, h: 1.3, wall: 8, light: 24 }), cut(43, 15, 44, 18, { floor: 'dirt', ceil: 'rock', f: -6.2, h: 1.3, wall: 8, light: 24 }),
      // hidden: behind the landing, and off the high gallery
      cut(2, 29, 6, 34, { floor: 'plank', ceil: 'beams', f: 1.6, h: 1.4, wall: 3, light: 13, lamp: ['green', 1.7, 6], secret: true }),
      cut(27, 22, 32, 26, { floor: 'dirt', ceil: 'rock', f: 0, h: 1.4, wall: 6, light: 15, lamp: ['green', 1.7, 6], secret: true }),
    ],
    lifts: [{ r: [21, 21, 24, 24], lo: -7, hi: 0, on: 'down', down: true, speed: 1.5 }],
    pools: [
      { r: [16, 10, 29, 11], lo: -7.38, hi: -7.12, kind: 'slag', on: 'half', fills: true, speed: 0.1 }, { r: [8, 10, 9, 13], lo: -7.38, hi: -7.12, kind: 'slag', on: 'half', fills: true, speed: 0.1 }, { r: [36, 10, 37, 13], lo: -7.38, hi: -7.12, kind: 'slag', on: 'half', fills: true, speed: 0.1 },
    ],
    skips: [
      { at: [16, 7], z: -1.6, on: 'hookOne', r: 2.1 }, { at: [29, 7], z: -1.6, on: 'hookTwo', r: 2.1 }, { at: [18, 15], z: -1.6, on: 'hookThree', r: 2.1 }, { at: [27, 15], z: -1.6, on: 'hookFour', r: 2.1 },
    ],
    panels: [
      [26, 23, 'lever', 'down', { face: 'w' }],
      [19, 25, 'note', '', { face: 'e', text: 'ONE WAY ONLY. THE ORE SKIPS STILL HANG OVER THE FLOOR DOWN THERE. EACH HAS ITS CATCH, HIGH ON THE WALL BEHIND IT. MIND YOUR HEAD.' }],
      [16, 1, 'target', 'hookOne', { z: -2.4 }], [29, 1, 'target', 'hookTwo', { z: -2.4 }], [18, 20, 'target', 'hookThree', { z: -2.4, face: 'n' }], [27, 20, 'target', 'hookFour', { z: -2.4, face: 'n' }],
      [38, 32, 'target', 'bull', { z: 2.4 }],
    ],
    puzzles: [
      { out: 'half', boss: 0.55, say: 'It bleeds slag. The trenches are filling.' },
    ],
    gates: [
      { at: [3, 17], on: 'half', hidden: true }, { at: [42, 17], on: 'half', hidden: true },
      { at: [7, 31], on: 'bull', hidden: true },
    ],
    cracks: [{ at: [26, 24] }],
    put: {
      '@': '23,42', D: '23,38', Q: '23,27',
      B: '22,6', K: '9,29',
      h: '15,33 22,33 30,31 29,35 9,33', H: '24,35 13,29', f: '36,31 9,31', F: '36,35', s: '31,35', S: '14,31', r: '1,16 43,16', R: '1,18 43,18', g: '20,31', G: '7,17 38,17',
      a: '21,40 35,30 10,35 9,16 36,16 20,18', e: '24,40 15,36 31,30 25,18 10,5', c: '37,29 8,35 7,15 38,15 19,8 26,8 30,25', l: '8,36 37,36 14,12 31,12 29,23', '+': '21,43 36,29 13,30 21,18 24,18 7,6 38,6', '!': '24,43 32,33 15,29 21,25 24,25 14,17 31,17', v: '37,33', p: '22,18', q: '4,30',
    },
    above: { a: '4,2 41,2', c: '22,2 6,2', l: '23,2 39,2', '+': '5,8 40,8', '!': '12,2 33,2' },
    lamps: [
      [14, 33.5, 3, 'warm', 2, 8], [22, 30, 3, 'warm', 2.2, 8], [31, 33.5, 3, 'warm', 2, 8], [8.14, 30, 2.8, 'red', 1.8, 6, 'wall'], [37.86, 34.5, 2.8, 'red', 1.8, 6, 'wall'], [23.5, 28.14, 1.4, 'red', 1.2, 4, 'wall'],
      [20.14, 22.5, 1.1, 'warm', 1.6, 5, 'wall'], [25.86, 25.5, 1.1, 'warm', 1.6, 5, 'wall'], [23, 20.3, -5.4, 'red', 1.3, 5],
      [8.5, 2.14, -3.6, 'fire', 2.4, 9, 'wall'], [22.5, 2.14, -3.4, 'red', 2.4, 9, 'wall'], [37, 2.14, -3.6, 'fire', 2.4, 9, 'wall'],
      [4.14, 9, -3.6, 'fire', 2.2, 9, 'wall'], [41.86, 9, -3.6, 'fire', 2.2, 9, 'wall'], [9, 19.86, -5.2, 'fire', 2, 8, 'wall'], [36, 19.86, -5.2, 'fire', 2, 8, 'wall'], [14.5, 19.86, -5, 'fire', 2, 8, 'wall'], [31, 19.86, -5, 'fire', 2, 8, 'wall'],
      [16.5, 7.5, -3.2, 'ice', 1.6, 6], [29.5, 7.5, -3.2, 'ice', 1.6, 6], [18.5, 15.5, -3.2, 'ice', 1.6, 6], [27.5, 15.5, -3.2, 'ice', 1.6, 6], [23, 11, -4, 'red', 2.2, 9], [12, 11, -4.2, 'fire', 1.8, 8], [34, 11, -4.2, 'fire', 1.8, 8],
      [12, 3.86, -5.5, 'green', 1.1, 5], [33, 3.86, -5.5, 'green', 1.1, 5],
    ],
    deco: [
      ['truss', 4, 42, 7.5, -0.7], ['truss', 4, 42, 15.5, -0.7], ['chain', 10, 6, -3.6, -0.7], ['chain', 35.5, 6, -3.2, -0.7], ['chain', 23, 8.5, -2.8, 0.2],
      ['column', 10, 3.9, -7, -5], ['column', 19.9, 4.4, -7, -5], ['column', 26.1, 4.4, -7, -5], ['column', 36, 3.9, -7, -5], ['column', 5.9, 7, -7, -5], ['column', 40.1, 7, -7, -5],
      ['prop', 16.5, 31.1, 0, 1.45], ['prop', 25.5, 31.1, 0, 1.45], ['prop', 30.5, 32.9, 0, 1.45], ['truss', 8, 38, 33.6, 3], ['wheel', 32.5, 34.5, 0], ['cage', 14, 34, 2, 3.6],
    ],
  });
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
