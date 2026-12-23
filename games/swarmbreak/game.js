// Swarmbreak: hold the line against a bio-swarm. Hundreds of small creatures flood fixed paths
// towards your base, with armoured brutes among them. Build fast-firing, splash and piercing
// turrets and grind them into goo. Three modes: Campaign, Endless and Swarm Run (a roguelite).
WorkGames.registerGame('swarmbreak', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/swarmbreak/style.css');
    const DEBUG = /[?&]debug\b/.test(location.search);
    // The proposed look, for trying out: ground with real height and light (games/swarmbreak/relief.js). Off unless asked for.
    let relief = null;
    if (/[?&]look=relief\b/.test(location.search)) {
      await kit.script('games/_shared/relief.js');
      await kit.script('games/swarmbreak/relief.js');
      relief = WorkGames.swarmRelief;
      root.classList.add('sb--relief');
    }

    // ================================================================ world
    const TILE = 32;
    const COLS = 32;
    const ROWS = 18;
    const W = COLS * TILE; // 1024
    const H = ROWS * TILE; // 576
    const DT = 1 / 60;
    const PATH_HALF = 24; // half a path's width, px
    const GRID = 48; // spatial hash cell, px
    const GW = Math.ceil(W / GRID) + 2; // one spare column each side for mobs just off the map
    const GH = Math.ceil(H / GRID) + 2;
    const BASE_HP = 100;
    const SELL_BACK = 0.7;
    const GOO_SCALE = 2; // goo layer resolution per world px
    const SPRITE_SCALE = 3; // mob sprite resolution per world px
    const MAX_PARTICLES = 1600;

    const rand = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    function rng(seed) {
      let s = seed >>> 0 || 1;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    // ================================================================ the swarm
    // r: radius (px), speed: px/s, armor: flat damage taken off each hit (at least 25% gets
    // through), leak: base damage if it gets through, bounty: cash per kill.
    const MOBS = {
      mite: { name: 'Mite', r: 3.4, hp: 7, speed: 80, armor: 0, bounty: 1, leak: 1, shell: '#5b3a68', plate: '#cdbfa3', goo: '#7ab831' },
      skitter: { name: 'Skitterling', r: 4.3, hp: 15, speed: 120, armor: 0, bounty: 1, leak: 1, shell: '#6e2f4f', plate: '#d8c9a8', goo: '#85c033' },
      drone: { name: 'Drone', r: 6.2, hp: 60, speed: 62, armor: 1, bounty: 3, leak: 2, shell: '#4a2f66', plate: '#e0d4b8', goo: '#6db22c' },
      glider: { name: 'Glider', r: 5.4, hp: 30, speed: 88, armor: 0, bounty: 3, leak: 2, air: true, shell: '#5d3a7a', plate: '#d6cab0', goo: '#8dc03f' },
      shell: { name: 'Shellback', r: 8.6, hp: 170, speed: 46, armor: 5, bounty: 7, leak: 2, shell: '#3d2a55', plate: '#efe5cc', goo: '#5ca627' },
      mother: { name: 'Broodmother', r: 11, hp: 420, speed: 38, armor: 2, bounty: 14, leak: 4, split: 14, shell: '#6b2a5e', plate: '#e8d9b8', goo: '#9ac543' },
      brute: { name: 'Brute', r: 14.5, hp: 480, speed: 30, armor: 7, bounty: 30, leak: 8, shell: '#3a2340', plate: '#f2e8d0', goo: '#519b24' },
      titan: { name: 'Hive Titan', r: 26, hp: 7000, speed: 17, armor: 14, bounty: 300, leak: 60, boss: true, shell: '#2c1a35', plate: '#f5ecd6', goo: '#438c1e' },
    };
    const SMALL = new Set(['mite', 'skitter']);

    // ================================================================ towers
    // lv: stats for levels 1-3. specs: the two level-4 specialisations; pick one.
    const TOWERS = {
      gun: {
        name: 'Chaingun',
        hot: '1',
        cost: 90,
        air: true,
        color: '#9fb4c7',
        text: 'Very fast fire at one target. Weak against armour.',
        lv: [
          { range: 112, rate: 9, dmg: 4 },
          { range: 120, rate: 12, dmg: 5 },
          { range: 128, rate: 15, dmg: 6.5 },
        ],
        specs: [
          { id: 'shredder', name: 'Shredder', text: 'Four barrels: double the fire rate.', range: 132, rate: 32, dmg: 6.5 },
          { id: 'pen', name: 'Penetrator', text: 'Heavy rounds go through 4 mobs and ignore half their armour.', range: 150, rate: 13, dmg: 13, pierce: 4, ap: 0.5 },
        ],
      },
      flame: {
        name: 'Flamer',
        hot: '2',
        cost: 140,
        air: false,
        color: '#ff9f43',
        text: 'A short cone of fire that hits everything in it and sets mobs burning. Burning ignores armour. Ground only.',
        lv: [
          { range: 76, cone: 0.55, dmg: 2, burn: 5 },
          { range: 82, cone: 0.6, dmg: 2.8, burn: 7 },
          { range: 88, cone: 0.65, dmg: 3.6, burn: 10 },
        ],
        specs: [
          { id: 'inferno', name: 'Inferno', text: 'A wider, longer flame and a fiercer burn.', range: 106, cone: 0.9, dmg: 5, burn: 18 },
          { id: 'napalm', name: 'Napalm', text: 'Coats the path in burning gel that keeps burning for 4 seconds.', range: 92, cone: 0.65, dmg: 4, burn: 12, napalm: 1 },
        ],
      },
      mortar: {
        name: 'Mortar',
        hot: '3',
        cost: 200,
        air: false,
        color: '#c9b37e',
        text: 'Long-range shells that splash a crowd. Cannot hit anything closer than 1.5 tiles. Ground only.',
        lv: [
          { range: 220, min: 48, rate: 0.5, dmg: 40, splash: 44 },
          { range: 232, min: 48, rate: 0.6, dmg: 56, splash: 48 },
          { range: 244, min: 48, rate: 0.7, dmg: 76, splash: 52 },
        ],
        specs: [
          { id: 'cluster', name: 'Cluster', text: 'Each shell scatters six bomblets over a wide area.', range: 250, min: 48, rate: 0.7, dmg: 76, splash: 52, cluster: 6 },
          { id: 'siege', name: 'Siege', text: 'Huge shells: enormous damage and a wider blast.', range: 270, min: 64, rate: 0.45, dmg: 280, splash: 72 },
        ],
      },
      rail: {
        name: 'Lancer',
        hot: '4',
        cost: 260,
        air: true,
        color: '#74c0fc',
        text: 'A rail beam that pierces every mob in a line and ignores armour. Slow to recharge.',
        lv: [
          { range: 210, rate: 0.55, dmg: 80 },
          { range: 222, rate: 0.6, dmg: 120 },
          { range: 234, rate: 0.65, dmg: 170 },
        ],
        specs: [
          { id: 'overcharge', name: 'Overcharge', text: 'One devastating beam.', range: 260, rate: 0.6, dmg: 480 },
          { id: 'splitter', name: 'Splitter', text: 'Fires three beams in a fan.', range: 240, rate: 0.7, dmg: 170, beams: 3 },
        ],
      },
      arc: {
        name: 'Arc Coil',
        hot: '5',
        cost: 180,
        air: true,
        color: '#ffe066',
        text: 'Lightning that jumps from mob to mob.',
        lv: [
          { range: 104, rate: 1.3, dmg: 24, chains: 5, jump: 50 },
          { range: 110, rate: 1.5, dmg: 30, chains: 7, jump: 52 },
          { range: 116, rate: 1.7, dmg: 38, chains: 9, jump: 54 },
        ],
        specs: [
          { id: 'storm', name: 'Storm', text: 'Jumps to 16 mobs and fires faster.', range: 120, rate: 2, dmg: 38, chains: 16, jump: 60 },
          { id: 'overload', name: 'Overload', text: 'Harder strikes that stun for half a second.', range: 120, rate: 1.7, dmg: 50, chains: 9, jump: 56, stun: 0.5 },
        ],
      },
      cryo: {
        name: 'Cryo Vent',
        hot: '6',
        cost: 120,
        air: true,
        color: '#99e9f2',
        text: 'Pulses of cold that slow everything nearby, so the swarm bunches up for your splash towers.',
        lv: [
          { range: 84, rate: 1, slow: 0.35, dur: 1.4, dmg: 1 },
          { range: 92, rate: 1, slow: 0.42, dur: 1.6, dmg: 2 },
          { range: 100, rate: 1, slow: 0.5, dur: 1.8, dmg: 3 },
        ],
        specs: [
          { id: 'deep', name: 'Deep Freeze', text: 'Slows by two thirds.', range: 108, rate: 1, slow: 0.66, dur: 2, dmg: 4 },
          { id: 'brittle', name: 'Brittle', text: 'Chilled mobs take 35% more damage from everything.', range: 100, rate: 1, slow: 0.5, dur: 1.8, dmg: 3, brittle: 0.35 },
        ],
      },
    };
    const TOWER_IDS = Object.keys(TOWERS);
    const upgradeCost = (type, level) => Math.round(TOWERS[type].cost * (level === 1 ? 0.7 : level === 2 ? 1.1 : 2.2));

    // ================================================================ maps
    // Routes are waypoints in tiles (x, y), from a spawn to the base. Several routes may start
    // at the same spawn (a fork); mobs pick one at random. Fliers ignore routes and fly straight.
    // Every map is a stretch of the chasm's rim, the same scarred rock the holds of Brinkhold are dug into. lo/hi
    // darken and lift the rock, path* is the trampled road, edge its dug lip, haze the smog colour over the top of the map.
    const THEMES = {
      dust: { ground: '#4b3b2f', lo: '#241b14', hi: '#86705a', speck: '#957d64', path: '#6e5b48', pathLo: '#3f3227', pathHi: '#9a856c', edge: '#1d1611', rock: '#5c4b3c', rockHi: '#94806a', rockLo: '#261d16', haze: '120,52,34' },
      ash: { ground: '#3d3b3b', lo: '#1d1c1c', hi: '#6c6764', speck: '#7f7a76', path: '#625d59', pathLo: '#383533', pathHi: '#8a847e', edge: '#171616', rock: '#4e4a48', rockHi: '#7e7874', rockLo: '#1e1d1c', haze: '96,58,52' },
      rust: { ground: '#4d2f24', lo: '#241510', hi: '#81503c', speck: '#9a654d', path: '#74503f', pathLo: '#462e24', pathHi: '#9e745e', edge: '#1f120c', rock: '#5f3c2d', rockHi: '#946250', rockLo: '#26150f', haze: '130,50,28' },
      basalt: { ground: '#2c2b30', lo: '#121115', hi: '#4b4a53', speck: '#5d5c66', path: '#4b4950', pathLo: '#2a2930', pathHi: '#6c6a73', edge: '#0f0e12', rock: '#3b3a43', rockHi: '#66656f', rockLo: '#141318', haze: '120,40,30', magma: true },
      ice: { ground: '#5a6773', lo: '#34404b', hi: '#93a4b2', speck: '#bccbd6', path: '#8796a2', pathLo: '#5d6a76', pathHi: '#c3d0da', edge: '#28313a', rock: '#6b7a88', rockHi: '#cad7e1', rockLo: '#323d47', haze: '70,82,110', frost: true },
      scrub: { ground: '#3b3927', lo: '#1d1c12', hi: '#646045', speck: '#777254', path: '#645e46', pathLo: '#3c3829', pathHi: '#888163', edge: '#191810', rock: '#4d4a37', rockHi: '#7d785b', rockLo: '#1e1d14', haze: '110,80,40', scrub: true },
      dusk: { ground: '#382c3b', lo: '#1a131c', hi: '#5f4c65', speck: '#735f79', path: '#5f4e64', pathLo: '#3a2f3e', pathHi: '#847089', edge: '#160f18', rock: '#4b3c50', rockHi: '#7b6782', rockLo: '#1c141e', haze: '110,46,70' },
      hive: { ground: '#33233a', lo: '#150c18', hi: '#553b5e', speck: '#684a72', path: '#21162a', pathLo: '#120a17', pathHi: '#3a2945', edge: '#0d0710', rock: '#432f4b', rockHi: '#6d5177', rockLo: '#160d19', haze: '80,34,90', hive: true },
    };

    const MAPS = [
      {
        id: 'landfall',
        name: 'Landfall',
        text: 'One spawn, one winding road. Learn the swarm.',
        theme: 'dust',
        waves: 12,
        diff: 0.85,
        cash: 320,
        routes: [[[-1.5, 3.5], [6.5, 3.5], [6.5, 13.5], [14.5, 13.5], [14.5, 4.5], [22.5, 4.5], [22.5, 12.5], [28.5, 12.5]]],
      },
      {
        id: 'gullies',
        name: 'Twin Gullies',
        text: 'Two spawns meet at a junction. Hold the crossroads.',
        theme: 'ash',
        waves: 12,
        diff: 0.95,
        cash: 340,
        routes: [
          [[-1.5, 2.5], [8.5, 2.5], [8.5, 8.5], [20.5, 8.5], [20.5, 3.5], [28.5, 3.5], [28.5, 9.5]],
          [[-1.5, 15.5], [8.5, 15.5], [8.5, 8.5], [20.5, 8.5], [20.5, 3.5], [28.5, 3.5], [28.5, 9.5]],
        ],
      },
      {
        id: 'fork',
        name: 'The Fork',
        text: 'The road splits around a wide plateau and meets again at your gate.',
        theme: 'rust',
        waves: 12,
        diff: 1,
        cash: 380,
        routes: [
          [[-1.5, 8.5], [7.5, 8.5], [7.5, 3.5], [22.5, 3.5], [22.5, 8.5], [29.5, 8.5]],
          [[-1.5, 8.5], [7.5, 8.5], [7.5, 13.5], [22.5, 13.5], [22.5, 8.5], [29.5, 8.5]],
        ],
      },
      {
        id: 'spiral',
        name: 'Spiral',
        text: 'A long spiral into a basalt crater. A Hive Titan leads the last wave.',
        theme: 'basalt',
        waves: 15,
        diff: 1.6,
        cash: 380,
        boss: 1,
        routes: [[[-1.5, 2.5], [27.5, 2.5], [27.5, 14.5], [4.5, 14.5], [4.5, 6.5], [21.5, 6.5], [21.5, 10.5], [13.5, 10.5]]],
      },
      {
        id: 'skyfall',
        name: 'Skyfall',
        text: 'Gliders take to the air and fly straight at your base. Ground-only towers can’t touch them.',
        theme: 'ice',
        waves: 15,
        diff: 1.45,
        cash: 400,
        air: true,
        boss: 1,
        routes: [[[-1.5, 15.5], [5.5, 15.5], [5.5, 2.5], [12.5, 2.5], [12.5, 15.5], [19.5, 15.5], [19.5, 2.5], [26.5, 2.5], [26.5, 9.5]]],
      },
      {
        id: 'mouths',
        name: 'Three Mouths',
        text: 'Three tunnels open onto one road. The junction is yours to hold.',
        theme: 'scrub',
        waves: 15,
        diff: 1.8,
        cash: 420,
        boss: 1,
        routes: [
          [[-1.5, 9.5], [9.5, 9.5], [17.5, 9.5], [17.5, 3.5], [24.5, 3.5], [24.5, 14.5], [29.5, 14.5]],
          [[9.5, -1.5], [9.5, 9.5], [17.5, 9.5], [17.5, 3.5], [24.5, 3.5], [24.5, 14.5], [29.5, 14.5]],
          [[9.5, 19.5], [9.5, 9.5], [17.5, 9.5], [17.5, 3.5], [24.5, 3.5], [24.5, 14.5], [29.5, 14.5]],
        ],
      },
      {
        id: 'crossfire',
        name: 'Crossfire',
        text: 'Two roads cross on the way in and slam together in front of your gate. Gliders overhead.',
        theme: 'dusk',
        waves: 15,
        diff: 1.4,
        cash: 440,
        air: true,
        boss: 1,
        routes: [
          [[-1.5, 2.5], [10.5, 2.5], [10.5, 14.5], [20.5, 14.5], [20.5, 8.5], [28.5, 8.5]],
          [[-1.5, 8.5], [15.5, 8.5], [15.5, 2.5], [20.5, 2.5], [20.5, 8.5], [28.5, 8.5]],
        ],
      },
      {
        id: 'core',
        name: 'Hive Core',
        text: 'Into the hive itself. Two broods, gliders, and two Titans at the end.',
        theme: 'hive',
        waves: 15,
        diff: 1.75,
        cash: 460,
        air: true,
        boss: 2,
        routes: [
          [[-1.5, 1.5], [28.5, 1.5], [28.5, 6], [3.5, 6], [3.5, 11.5], [15.5, 11.5]],
          [[33.5, 15.5], [8.5, 15.5], [8.5, 11.5], [15.5, 11.5]],
        ],
      },
    ];

    // ================================================================ Swarm Run (roguelite)
    const RUN_WAVES = 20;
    const RUN_BOSSES = { 10: 1, 20: 2 };
    const DRAFT_EVERY = 2;
    // Cards: apply(game) changes game.mods. `tower` limits a card to runs where it's unlocked.
    const CARDS = [
      { id: 'gunRate', title: 'Belt feed', text: 'Chainguns fire 25% faster.', tower: 'gun', apply: (g) => (g.mods.rate.gun *= 1.25) },
      { id: 'flameHot', title: 'Promethium', text: 'Flamers deal 40% more damage and burn hotter.', tower: 'flame', apply: (g) => (g.mods.dmg.flame *= 1.4) },
      { id: 'mortarSplash', title: 'Shaped charges', text: 'Mortar blasts are 30% wider.', tower: 'mortar', apply: (g) => (g.mods.splash *= 1.3) },
      { id: 'railDmg', title: 'Capacitor banks', text: 'Lancers deal 35% more damage.', tower: 'rail', apply: (g) => (g.mods.dmg.rail *= 1.35) },
      { id: 'arcChain', title: 'Conductive goo', text: 'Arcs jump to 3 more mobs.', tower: 'arc', apply: (g) => (g.mods.chains += 3) },
      { id: 'cryoSlow', title: 'Coolant loop', text: 'Cryo slows 10% more and reaches 15% further.', tower: 'cryo', apply: (g) => ((g.mods.slow += 0.1), (g.mods.range.cryo *= 1.15)) },
      { id: 'range', title: 'Rangefinders', text: 'Every tower reaches 10% further.', apply: (g) => TOWER_IDS.forEach((t) => (g.mods.range[t] *= 1.1)) },
      { id: 'rate', title: 'Overclock', text: 'Every tower fires 10% faster.', apply: (g) => TOWER_IDS.forEach((t) => (g.mods.rate[t] *= 1.1)) },
      { id: 'ap', title: 'Tungsten cores', text: 'All hits ignore 3 points of armour.', apply: (g) => (g.mods.ap += 3) },
      { id: 'cash', title: 'Supply drop', text: '+250 cash now.', apply: (g) => (g.cash += 250) },
      { id: 'bounty', title: 'Bounty contract', text: 'Kills pay 25% more.', apply: (g) => (g.mods.bounty *= 1.25) },
      { id: 'interest', title: 'War bonds', text: 'After each wave, gain 8% of your cash (up to 120).', apply: (g) => (g.mods.interest += 0.08) },
      { id: 'discount', title: 'Field engineers', text: 'Towers and upgrades cost 12% less.', apply: (g) => (g.mods.discount *= 0.88) },
      { id: 'repair', title: 'Patch the wall', text: 'Repair 35 core HP.', apply: (g) => (g.hp = Math.min(g.maxHp, g.hp + 35)) },
      { id: 'wall', title: 'Bulwark', text: '+25 max core HP, and repair 25.', apply: (g) => ((g.maxHp += 25), (g.hp = Math.min(g.maxHp, g.hp + 25))) },
    ];
    // Meta perks, bought with gene samples between runs.
    const PERKS = [
      { id: 'cash', name: 'Forward depot', text: '+60 starting cash per level.', cost: [20, 40, 70] },
      { id: 'hp', name: 'Reinforced wall', text: '+15 core HP per level.', cost: [25, 50, 80] },
      { id: 'reroll', name: 'Requisitions', text: '+1 draft reroll per run per level.', cost: [30, 70] },
      { id: 'tower', name: 'Engineering corps', text: 'Start each run with one more tower type unlocked.', cost: [60] },
      { id: 'choice', name: 'Command staff', text: 'Drafts offer 4 cards instead of 3.', cost: [90] },
    ];

    // ================================================================ storage
    const prefs = { speed: 1, auto: false, ...storage.get('prefs', {}) };
    const progress = { stars: [], best: [], ...storage.get('progress', {}) }; // per map index
    const meta = { samples: 0, perks: {}, runs: 0, wins: 0, bestRun: 0, ...storage.get('meta', {}) };
    const savePrefs = () => storage.set('prefs', prefs);
    const saveProgress = () => storage.set('progress', progress);
    const saveMeta = () => storage.set('meta', meta);
    const perkLevel = (id) => meta.perks[id] || 0;
    const mapUnlocked = (i) => i === 0 || (progress.stars[i - 1] || 0) > 0;

    // ================================================================ DOM
    root.classList.add('sb');
    const view = kit.viewport(root, signal, { width: W, height: H, insetTop: 56, padding: 8, insetBottom: 100, background: '#050407' });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'cash', label: 'Cash', value: '0' },
      { id: 'base', label: 'Core', value: '100' },
      { id: 'wave', label: 'Wave', value: '0' },
    ]);
    hud.el.hidden = true;
    const overlay = kit.overlay(root);

    // ================================================================ paths
    function hashStr(str) {
      let x = 2166136261;
      for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619);
      return x >>> 0;
    }

    /** Waypoints (px) → a smooth polyline sampled every 4 px, with tangents and normals. */
    const STEP = 4;
    function samplePath(points) {
      // Round each corner with a quadratic curve so mobs on the outside of a bend don't jump.
      const dense = [points[0]];
      for (let i = 1; i < points.length - 1; i++) {
        const [px, py] = points[i];
        const [ax, ay] = points[i - 1];
        const [bx, by] = points[i + 1];
        const la = Math.hypot(px - ax, py - ay);
        const lb = Math.hypot(bx - px, by - py);
        const rc = Math.min(30, la / 2, lb / 2);
        const s = [px - ((px - ax) / la) * rc, py - ((py - ay) / la) * rc];
        const e = [px + ((bx - px) / lb) * rc, py + ((by - py) / lb) * rc];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          dense.push([(1 - t) * (1 - t) * s[0] + 2 * (1 - t) * t * px + t * t * e[0], (1 - t) * (1 - t) * s[1] + 2 * (1 - t) * t * py + t * t * e[1]]);
        }
      }
      dense.push(points[points.length - 1]);
      // Resample evenly.
      const xs = [];
      const ys = [];
      let seg = 0;
      let segPos = 0;
      let d = 0;
      const segLen = (i) => Math.hypot(dense[i + 1][0] - dense[i][0], dense[i + 1][1] - dense[i][1]);
      let total = 0;
      for (let i = 0; i < dense.length - 1; i++) total += segLen(i);
      while (d <= total) {
        while (seg < dense.length - 2 && segPos > segLen(seg)) {
          segPos -= segLen(seg);
          seg++;
        }
        const L = segLen(seg) || 1;
        const t = Math.min(1, segPos / L);
        xs.push(lerp(dense[seg][0], dense[seg + 1][0], t));
        ys.push(lerp(dense[seg][1], dense[seg + 1][1], t));
        d += STEP;
        segPos += STEP;
      }
      const n = xs.length;
      const angs = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(n - 1, i + 1);
        angs[i] = Math.atan2(ys[b] - ys[a], xs[b] - xs[a]);
      }
      return { xs: Float32Array.from(xs), ys: Float32Array.from(ys), angs, n, len: (n - 1) * STEP, pts: dense };
    }

    /** Position on a route at distance d with a sideways offset. Writes into out. */
    function routePos(route, d, off, out) {
      let i;
      let x;
      let y;
      let a;
      if (d <= 0) {
        a = route.angs[0];
        x = route.xs[0] + Math.cos(a) * d;
        y = route.ys[0] + Math.sin(a) * d;
      } else {
        const f = d / STEP;
        i = Math.min(route.n - 2, Math.floor(f));
        const t = Math.min(1, f - i);
        x = lerp(route.xs[i], route.xs[i + 1], t);
        y = lerp(route.ys[i], route.ys[i + 1], t);
        a = route.angs[i];
      }
      out.x = x - Math.sin(a) * off;
      out.y = y + Math.cos(a) * off;
      out.a = a;
      return out;
    }

    function distToPolyline(x, y, pts) {
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const dx = bx - ax;
        const dy = by - ay;
        const L2 = dx * dx + dy * dy || 1;
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1);
        best = Math.min(best, Math.hypot(x - (ax + dx * t), y - (ay + dy * t)));
      }
      return best;
    }

    // Cell states.
    const FREE = 0;
    const PATH = 1;
    const ROCK = 2;
    const BLOCK = 3;

    function buildMap(index) {
      const def = MAPS[index];
      const map = { index, def, theme: THEMES[def.theme], routes: [], spawns: [], rocks: [] };
      const end = def.routes[0][def.routes[0].length - 1];
      map.base = { x: end[0] * TILE, y: end[1] * TILE };
      for (const pts of def.routes) {
        const key = pts[0].join(',');
        let sp = map.spawns.find((s) => s.key === key);
        if (!sp) {
          sp = { key, x: pts[0][0] * TILE, y: pts[0][1] * TILE, routes: [] };
          map.spawns.push(sp);
        }
        const route = samplePath(pts.map(([x, y]) => [x * TILE, y * TILE]));
        map.routes.push(route);
        sp.routes.push(route);
      }
      for (const sp of map.spawns) {
        sp.air = samplePath([[sp.x, sp.y], [map.base.x, map.base.y]]);
        // Where its road comes onto the map: the breach is drawn there.
        const route = sp.routes[0];
        let i = 0;
        while (i < route.n - 1 && (route.xs[i] < 0 || route.xs[i] > W || route.ys[i] < 0 || route.ys[i] > H)) i++;
        sp.mx = clamp(route.xs[i], 18, W - 18);
        sp.my = clamp(route.ys[i], 18, H - 18);
        sp.ma = route.angs[i];
      }
      // Work lamps on the road's lip, every so often, alternating sides; none near the core or a breach.
      map.lamps = [];
      for (const route of map.routes) {
        let side = 1;
        for (let i = 30; i < route.n - 20; i += 42) {
          side = -side;
          const a = route.angs[i];
          const x = route.xs[i] - Math.sin(a) * side * (PATH_HALF + 6);
          const y = route.ys[i] + Math.cos(a) * side * (PATH_HALF + 6);
          if (x < 10 || y < 10 || x > W - 10 || y > H - 10) continue;
          if (Math.hypot(x - map.base.x, y - map.base.y) < 80) continue;
          if (map.spawns.some((s) => Math.hypot(x - s.mx, y - s.my) < 70)) continue;
          if (map.lamps.some((l) => Math.hypot(x - l.x, y - l.y) < 90)) continue;
          let d = Infinity;
          for (const r2 of map.routes) d = Math.min(d, distToPolyline(x, y, r2.pts));
          if (d < PATH_HALF + 3) continue;
          map.lamps.push({ x, y, f: (i * 0.37) % 1 });
        }
      }
      map.cells = new Uint8Array(COLS * ROWS);
      const R = rng(hashStr(def.id));
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const cx = (c + 0.5) * TILE;
          const cy = (r + 0.5) * TILE;
          let d = Infinity;
          for (const route of map.routes) d = Math.min(d, distToPolyline(cx, cy, route.pts));
          let v = FREE;
          if (d < PATH_HALF + 8) v = PATH;
          else if (Math.hypot(cx - map.base.x, cy - map.base.y) < 46) v = BLOCK;
          else if (R() < 0.035) {
            v = ROCK;
            map.rocks.push({ c, r, seed: Math.floor(R() * 1e9) });
          }
          map.cells[r * COLS + c] = v;
        }
      }
      return map;
    }

    // ================================================================ terrain art
    // Additive light: a soft radial sprite per colour, drawn with 'lighter' so flashes, lamps and flames light what is under them.
    const hexA = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
    const glowCache = new Map();
    function glowSprite(color) {
      let cv = glowCache.get(color);
      if (cv) return cv;
      cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const t = cv.getContext('2d');
      const gr = t.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, color);
      gr.addColorStop(0.3, hexA(color, 0.42));
      gr.addColorStop(1, hexA(color, 0));
      t.fillStyle = gr;
      t.fillRect(0, 0, 64, 64);
      glowCache.set(color, cv);
      return cv;
    }
    function glow(c, x, y, r, color, a) {
      if (a <= 0.01 || r <= 0) return;
      const op = c.globalCompositeOperation;
      const ga = c.globalAlpha;
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = ga * clamp(a, 0, 1);
      c.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
      c.globalCompositeOperation = op;
      c.globalAlpha = ga;
    }
    function rr(c, x, y, w, hh, r) {
      c.beginPath();
      if (c.roundRect) c.roundRect(x, y, w, hh, r);
      else c.rect(x, y, w, hh);
    }
    const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    /** One octave of value noise: a small canvas of random light and dark pixels, smoothed when it is drawn large. */
    function octave(R, cols, rows, light, dark, amp) {
      const cv = document.createElement('canvas');
      cv.width = cols;
      cv.height = rows;
      const t = cv.getContext('2d');
      const img = t.createImageData(cols, rows);
      const d = img.data;
      for (let i = 0; i < cols * rows; i++) {
        const v = R() * 2 - 1;
        const rgb = v > 0 ? light : dark;
        d[i * 4] = rgb[0];
        d[i * 4 + 1] = rgb[1];
        d[i * 4 + 2] = rgb[2];
        d[i * 4 + 3] = Math.abs(v) ** 1.3 * 255 * amp;
      }
      t.putImageData(img, 0, 0);
      return cv;
    }
    function layer(s) {
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(W * s);
      cv.height = Math.ceil(H * s);
      const t = cv.getContext('2d');
      t.scale(s, s);
      t.lineCap = 'round';
      t.lineJoin = 'round';
      return [cv, t];
    }
    /** A crack that wanders and sometimes forks: a dark line with a faint lit lower edge. */
    function crack(c, R, x, y, a, len, w, col, depth = 0) {
      const pts = [[x, y]];
      let n = Math.max(2, Math.round(len / 6));
      for (let i = 0; i < n; i++) {
        a += (R() - 0.5) * 0.9;
        x += Math.cos(a) * 6;
        y += Math.sin(a) * 6;
        pts.push([x, y]);
        if (depth < 2 && R() < 0.08) crack(c, R, x, y, a + (R() < 0.5 ? -1 : 1) * (0.6 + R() * 0.6), len * 0.45, w * 0.7, col, depth + 1);
      }
      const line = (dx, dy) => {
        c.beginPath();
        pts.forEach(([px, py], i) => (i ? c.lineTo(px + dx, py + dy) : c.moveTo(px + dx, py + dy)));
        c.stroke();
      };
      c.lineWidth = w;
      c.strokeStyle = 'rgba(255,232,205,0.09)';
      line(0.7, 0.9);
      c.strokeStyle = col;
      line(0, 0);
      return pts;
    }

    function drawRock(c, x, y, seed, th) {
      const R = rng(seed);
      const n = 7 + Math.floor(R() * 3);
      const rad = 9 + R() * 4;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R() * 0.4;
        const rr2 = rad * (0.7 + R() * 0.35);
        pts.push([x + Math.cos(a) * rr2, y + Math.sin(a) * rr2 * 0.85]);
      }
      const poly = (dx, dy, k = 1) => {
        c.beginPath();
        pts.forEach(([px, py], i) => (i ? c.lineTo(x + (px - x) * k + dx, y + (py - y) * k + dy) : c.moveTo(x + (px - x) * k + dx, y + (py - y) * k + dy)));
        c.closePath();
      };
      // Contact shadow, then a long soft one away from the light (top left).
      c.fillStyle = 'rgba(0,0,0,0.22)';
      poly(5, 6, 1.12);
      c.fill();
      c.fillStyle = 'rgba(0,0,0,0.4)';
      poly(2, 3);
      c.fill();
      c.fillStyle = th.rockLo;
      poly(0, 0);
      c.fill();
      c.fillStyle = th.rock;
      poly(-1, -1.5, 0.86);
      c.fill();
      c.fillStyle = th.rockHi;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.moveTo(x - rad * 0.1, y - rad * 0.15);
      for (let i = Math.floor(n * 0.45); i < Math.floor(n * 0.85); i++) c.lineTo(x + (pts[i][0] - x) * 0.78 - 1, y + (pts[i][1] - y) * 0.78 - 1.5);
      c.closePath();
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = th.rockLo;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(x - rad * 0.4, y + rad * (R() - 0.5) * 0.6);
      c.lineTo(x + (R() - 0.5) * rad * 0.4, y + (R() - 0.5) * rad * 0.3);
      c.lineTo(x + rad * 0.45, y + rad * (R() - 0.2) * 0.5);
      c.stroke();
      if (th.frost) {
        c.fillStyle = 'rgba(235,245,255,0.7)';
        poly(-1.5, -2.5, 0.55);
        c.fill();
      }
    }

    /** Where the swarm comes up: a breach torn in the rim, glowing with the brood's goo down in the dark. */
    function drawBreach(c, x, y, ang, R) {
      c.save();
      c.translate(x, y);
      c.rotate(ang);
      // Ooze stained into the rock around it.
      const gr = c.createRadialGradient(6, 0, 4, 6, 0, 58);
      gr.addColorStop(0, 'rgba(40,70,12,0.75)');
      gr.addColorStop(0.55, 'rgba(30,40,10,0.35)');
      gr.addColorStop(1, 'rgba(20,20,10,0)');
      c.fillStyle = gr;
      c.beginPath();
      c.ellipse(6, 0, 58, 50, 0, 0, Math.PI * 2);
      c.fill();
      // A jagged split across the road.
      const n = 18;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const rx = 15 + R() * 6;
        const ry = 33 + R() * 8;
        const jag = i % 2 ? 0.72 : 1;
        pts.push([Math.cos(t) * rx * jag, Math.sin(t) * ry * jag]);
      }
      const poly = (k, dx = 0, dy = 0) => {
        c.beginPath();
        pts.forEach(([px, py], i) => (i ? c.lineTo(px * k + dx, py * k + dy) : c.moveTo(px * k + dx, py * k + dy)));
        c.closePath();
      };
      c.fillStyle = 'rgba(0,0,0,0.45)';
      poly(1.25, 2, 3);
      c.fill();
      c.fillStyle = '#2a2420';
      poly(1.14);
      c.fill();
      c.fillStyle = 'rgba(255,225,190,0.12)';
      poly(1.1, -1, -1.5);
      c.fill();
      c.fillStyle = '#050304';
      poly(1);
      c.fill();
      const deep = c.createRadialGradient(4, 0, 1, 4, 0, 30);
      deep.addColorStop(0, 'rgba(170,240,70,0.75)');
      deep.addColorStop(0.35, 'rgba(70,130,20,0.45)');
      deep.addColorStop(1, 'rgba(10,20,4,0)');
      c.fillStyle = deep;
      poly(0.92);
      c.fill();
      // Shards of rock leaning over the drop.
      c.fillStyle = '#3a312b';
      for (let i = 0; i < 7; i++) {
        const t = R() * Math.PI * 2;
        const px = Math.cos(t) * 17;
        const py = Math.sin(t) * 36;
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px * 0.55 + (R() - 0.5) * 4, py * 0.62);
        c.lineTo(px + (R() - 0.5) * 8, py + (R() - 0.5) * 8);
        c.fill();
      }
      // Goo dripping over the lip and trailed up the road.
      c.fillStyle = 'rgba(143,214,58,0.55)';
      for (let i = 0; i < 16; i++) {
        c.beginPath();
        c.arc(14 + R() * 60, (R() - 0.5) * 34, 1 + R() * 3.2, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    /** Leftovers of older fighting on the rim: plating, girders, spent shell cases and craters. */
    function drawJunk(c, R, x, y, th) {
      const kind = R();
      c.save();
      c.translate(x, y);
      c.rotate(R() * Math.PI * 2);
      if (kind < 0.32) {
        // A buckled armour plate, rusted and riveted, half buried.
        const w = 14 + R() * 12;
        const hh = 9 + R() * 7;
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillRect(-w / 2 + 2, -hh / 2 + 2.5, w, hh);
        c.fillStyle = '#3b3330';
        c.fillRect(-w / 2, -hh / 2, w, hh);
        c.fillStyle = 'rgba(150,70,30,0.45)';
        c.fillRect(-w / 2 + w * R() * 0.5, -hh / 2, w * 0.4, hh);
        c.fillStyle = 'rgba(255,230,200,0.12)';
        c.fillRect(-w / 2, -hh / 2, w, 1.2);
        c.fillStyle = '#1e1a18';
        for (const [rx, ry] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.fillRect(rx * (w / 2 - 2.5) - 0.7, ry * (hh / 2 - 2.5) - 0.7, 1.4, 1.4);
      } else if (kind < 0.55) {
        // A snapped girder.
        const len = 22 + R() * 20;
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillRect(-len / 2 + 2, -2 + 2.5, len, 4.5);
        c.fillStyle = '#4a3a30';
        c.fillRect(-len / 2, -2.2, len, 4.4);
        c.fillStyle = '#2a211c';
        c.fillRect(-len / 2, -0.6, len, 1.2);
        c.fillStyle = 'rgba(160,80,40,0.5)';
        c.fillRect(len / 2 - 5, -2.2, 5, 4.4);
      } else if (kind < 0.78) {
        // A scatter of spent shell cases.
        for (let i = 0; i < 4 + Math.floor(R() * 5); i++) {
          c.save();
          c.translate((R() - 0.5) * 18, (R() - 0.5) * 18);
          c.rotate(R() * 6);
          c.fillStyle = R() < 0.6 ? '#8a6a32' : '#5a4628';
          c.fillRect(-2.5, -0.9, 5, 1.8);
          c.restore();
        }
      } else {
        // An old crater: a dark scorched bowl with a raised, lit rim.
        const r = 9 + R() * 9;
        const gr = c.createRadialGradient(0, 0, 1, 0, 0, r * 1.5);
        gr.addColorStop(0, 'rgba(10,8,6,0.55)');
        gr.addColorStop(0.65, 'rgba(10,8,6,0.25)');
        gr.addColorStop(1, 'rgba(10,8,6,0)');
        c.fillStyle = gr;
        c.beginPath();
        c.arc(0, 0, r * 1.5, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = hexA(th.hi, 0.3);
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(0.5, 0.8, r, Math.PI * 0.05, Math.PI * 0.95);
        c.stroke();
        c.strokeStyle = 'rgba(0,0,0,0.35)';
        c.beginPath();
        c.arc(0, 0, r, Math.PI * 1.1, Math.PI * 1.9);
        c.stroke();
      }
      c.restore();
    }

    /** The whole static terrain, at `s` canvas pixels per world px. */
    function drawGround(c, map, s) {
      const th = map.theme;
      const R = rng(hashStr(map.def.id) + 11);
      const lo = rgbOf(th.lo);
      const hi = rgbOf(th.hi);
      c.save();
      c.scale(s, s);
      c.imageSmoothingEnabled = true;
      c.fillStyle = th.ground;
      c.fillRect(0, 0, W, H);
      // Rock: five octaves of noise, broad shading down to grit.
      for (const [cols, amp] of [[12, 0.55], [24, 0.5], [48, 0.42], [96, 0.32], [192, 0.24]]) c.drawImage(octave(R, cols, Math.ceil((cols * H) / W), hi, lo, amp), 0, 0, W, H);
      // Strata: faint wavy bands across the rim.
      for (let k = 0; k < 11; k++) {
        const y0 = R() * H;
        const f = 0.004 + R() * 0.006;
        const ph = R() * 6;
        const amp = 8 + R() * 26;
        const band = (dy, col, w) => {
          c.strokeStyle = col;
          c.lineWidth = w;
          c.beginPath();
          for (let x = -10; x <= W + 10; x += 16) {
            const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph * 2) * amp * 0.25 + dy;
            if (x < 0) c.moveTo(x, y);
            else c.lineTo(x, y);
          }
          c.stroke();
        };
        band(0, 'rgba(0,0,0,0.16)', 2 + R() * 4);
        band(-2.5, 'rgba(255,230,200,0.04)', 1.2);
      }
      // Grime blotches and damp stains.
      for (let i = 0; i < 46; i++) {
        c.globalAlpha = 0.05 + R() * 0.12;
        c.fillStyle = R() < 0.65 ? th.lo : th.hi;
        c.beginPath();
        c.ellipse(R() * W, R() * H, 16 + R() * 70, 10 + R() * 34, R() * 3, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
      const crackCol = hexA(th.rockLo, 0.85);
      for (let i = 0; i < 34; i++) {
        const pts = crack(c, R, R() * W, R() * H, R() * Math.PI * 2, 30 + R() * 110, 0.9 + R() * 0.9, crackCol);
        if (th.magma && R() < 0.4) {
          // Basalt: some cracks still glow with heat from below.
          c.save();
          c.shadowColor = '#ff5a14';
          c.shadowBlur = 6 * s;
          c.strokeStyle = 'rgba(255,110,30,0.75)';
          c.lineWidth = 1.1;
          c.beginPath();
          pts.forEach(([px, py], j) => (j ? c.lineTo(px, py) : c.moveTo(px, py)));
          c.stroke();
          c.restore();
        }
      }
      // Pebbles and grit, each lit on top.
      for (let i = 0; i < 1500; i++) {
        const x = R() * W;
        const y = R() * H;
        const sz = 0.7 + R() * (R() < 0.08 ? 3.5 : 1.6);
        c.globalAlpha = 0.35 + R() * 0.45;
        c.fillStyle = R() < 0.55 ? th.speck : th.lo;
        c.fillRect(x, y, sz, sz);
        if (sz > 2) {
          c.fillStyle = 'rgba(0,0,0,0.5)';
          c.fillRect(x + 0.6, y + sz, sz, 0.8);
        }
      }
      c.globalAlpha = 1;
      if (th.frost) {
        for (let i = 0; i < 40; i++) {
          const x = R() * W;
          const y = R() * H;
          const r = 14 + R() * 50;
          const gr = c.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, 'rgba(235,244,255,0.22)');
          gr.addColorStop(1, 'rgba(235,244,255,0)');
          c.fillStyle = gr;
          c.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      if (th.scrub) {
        c.strokeStyle = 'rgba(140,130,70,0.55)';
        c.lineWidth = 0.8;
        for (let i = 0; i < 90; i++) {
          const x = R() * W;
          const y = R() * H;
          c.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = -Math.PI / 2 + (R() - 0.5) * 2.2;
            const l = 2 + R() * 5;
            c.moveTo(x, y);
            c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
          }
          c.stroke();
        }
      }
      if (th.hive) {
        // The hive has grown over the rock: veins of brood tissue with goo blisters.
        for (let i = 0; i < 26; i++) {
          const pts = crack(c, R, R() * W, R() * H, R() * Math.PI * 2, 60 + R() * 140, 2.4 + R() * 2, 'rgba(70,30,70,0.75)');
          c.fillStyle = 'rgba(160,230,70,0.55)';
          for (let k = 0; k < pts.length; k += 5) {
            if (R() < 0.5) continue;
            c.beginPath();
            c.arc(pts[k][0], pts[k][1], 1.2 + R() * 2.2, 0, Math.PI * 2);
            c.fill();
          }
        }
      }
      // War junk off the road.
      for (let i = 0; i < 16; i++) {
        const x = 20 + R() * (W - 40);
        const y = 20 + R() * (H - 40);
        let d = Infinity;
        for (const route of map.routes) d = Math.min(d, distToPolyline(x, y, route.pts));
        if (d < PATH_HALF + 16 || Math.hypot(x - map.base.x, y - map.base.y) < 70) continue;
        drawJunk(c, R, x, y, th);
      }

      // The road: a trench worn into the rock, shadowed under its top lip and lit along the bottom one.
      const strokeRoutes = (t, width, dx = 0, dy = 0) => {
        t.lineWidth = width;
        for (const route of map.routes) {
          t.beginPath();
          route.pts.forEach(([x, y], i) => (i ? t.lineTo(x + dx, y + dy) : t.moveTo(x + dx, y + dy)));
          t.stroke();
        }
      };
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = 'rgba(0,0,0,0.3)';
      strokeRoutes(c, PATH_HALF * 2 + 18, 1, 3);
      c.strokeStyle = hexA(th.hi, 0.28);
      strokeRoutes(c, PATH_HALF * 2 + 11, -0.8, -1.4);
      c.strokeStyle = th.edge;
      strokeRoutes(c, PATH_HALF * 2 + 7);
      const [mask, mt] = layer(s);
      mt.strokeStyle = '#fff';
      strokeRoutes(mt, PATH_HALF * 2);
      const [road, rt] = layer(s);
      rt.fillStyle = th.path;
      rt.fillRect(0, 0, W, H);
      const plo = rgbOf(th.pathLo);
      const phi = rgbOf(th.pathHi);
      for (const [cols, amp] of [[48, 0.45], [128, 0.4], [256, 0.35]]) rt.drawImage(octave(R, cols, Math.ceil((cols * H) / W), phi, plo, amp), 0, 0, W, H);
      for (const route of map.routes) {
        // Ruts worn by the swarm, along the middle of the road.
        for (const off of [-PATH_HALF * 0.42, PATH_HALF * 0.38]) {
          rt.strokeStyle = hexA(th.pathLo, 0.3);
          rt.lineWidth = 5;
          rt.beginPath();
          for (let i = 0; i < route.n; i += 3) {
            const a = route.angs[i];
            const o = off + Math.sin(i * 0.05) * 2;
            const x = route.xs[i] - Math.sin(a) * o;
            const y = route.ys[i] + Math.cos(a) * o;
            if (i) rt.lineTo(x, y);
            else rt.moveTo(x, y);
          }
          rt.stroke();
        }
        // Claw scratches and gravel.
        for (let k = 0; k < route.n / 2; k++) {
          const i = Math.floor(R() * route.n);
          const off = (R() * 2 - 1) * PATH_HALF * 0.95;
          const a = route.angs[i] + (R() - 0.5) * 0.4;
          const x = route.xs[i] - Math.sin(route.angs[i]) * off;
          const y = route.ys[i] + Math.cos(route.angs[i]) * off;
          rt.globalAlpha = 0.3 + R() * 0.35;
          if (R() < 0.6) {
            rt.fillStyle = R() < 0.5 ? th.pathLo : th.pathHi;
            const sz = 1 + R() * 2;
            rt.fillRect(x, y, sz, sz);
          } else {
            rt.strokeStyle = th.pathLo;
            rt.lineWidth = 0.8;
            rt.beginPath();
            for (const k2 of [-1.6, 0, 1.6]) {
              rt.moveTo(x - Math.sin(a) * k2, y + Math.cos(a) * k2);
              rt.lineTo(x - Math.sin(a) * k2 + Math.cos(a) * 7, y + Math.cos(a) * k2 + Math.sin(a) * 7);
            }
            rt.stroke();
          }
        }
        rt.globalAlpha = 1;
      }
      // Lamp light pooled on the road.
      for (const l of map.lamps) {
        const gr = rt.createRadialGradient(l.x, l.y, 0, l.x, l.y, 46);
        gr.addColorStop(0, 'rgba(255,190,100,0.2)');
        gr.addColorStop(1, 'rgba(255,190,100,0)');
        rt.fillStyle = gr;
        rt.fillRect(l.x - 46, l.y - 46, 92, 92);
      }
      // Bevel: the shifted road shape cut out of a dark sheet leaves a shadow under the top lip, and of a light one a lit bottom lip.
      const bevel = (col, dx, dy, blur) => {
        const [sh, st] = layer(s);
        st.fillStyle = col;
        st.fillRect(0, 0, W, H);
        st.globalCompositeOperation = 'destination-out';
        st.drawImage(mask, dx, dy, W, H);
        rt.save();
        rt.setTransform(1, 0, 0, 1, 0, 0);
        if (blur) rt.filter = `blur(${blur * s}px)`;
        rt.drawImage(sh, 0, 0);
        rt.restore();
      };
      bevel('rgba(0,0,0,0.6)', 2, 5, 2.5);
      bevel('rgba(255,236,210,0.14)', -1, -2.5, 0.8);
      rt.save();
      rt.setTransform(1, 0, 0, 1, 0, 0);
      rt.globalCompositeOperation = 'destination-in';
      rt.drawImage(mask, 0, 0);
      rt.restore();
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(road, 0, 0);
      c.restore();
      // Hazard paint along both lips for the last stretch before the core.
      c.lineCap = 'butt';
      for (const route of map.routes) {
        const from = Math.max(0, route.n - Math.round(170 / STEP));
        for (const side of [-1, 1]) {
          const off = side * (PATH_HALF + 2.5);
          const path = () => {
            c.beginPath();
            for (let i = from; i < route.n; i++) {
              const a = route.angs[i];
              const x = route.xs[i] - Math.sin(a) * off;
              const y = route.ys[i] + Math.cos(a) * off;
              if (i > from) c.lineTo(x, y);
              else c.moveTo(x, y);
            }
          };
          c.setLineDash([]);
          c.strokeStyle = '#141210';
          c.lineWidth = 3.5;
          path();
          c.stroke();
          c.setLineDash([5, 5]);
          c.strokeStyle = 'rgba(240,180,40,0.8)';
          c.lineWidth = 3;
          path();
          c.stroke();
        }
      }
      c.setLineDash([]);
      c.lineCap = 'round';
      for (const rock of map.rocks) drawRock(c, (rock.c + 0.5) * TILE, (rock.r + 0.5) * TILE, rock.seed, th);
      for (const sp of map.spawns) drawBreach(c, sp.mx, sp.my, sp.ma, R);
      // Lamp posts on the road's lip: a post, its shadow, a hooded housing.
      for (const l of map.lamps) {
        c.fillStyle = 'rgba(0,0,0,0.45)';
        c.beginPath();
        c.ellipse(l.x + 3, l.y + 4, 4.5, 3, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#15181d';
        rr(c, l.x - 3.5, l.y - 3.5, 7, 7, 1.5);
        c.fill();
        c.fillStyle = '#3a414c';
        c.fillRect(l.x - 3, l.y - 3.5, 6, 1.6);
        c.fillStyle = '#ffcf7a';
        c.fillRect(l.x - 1.8, l.y - 1, 3.6, 3);
        if (l.f >= 0.15) glow(c, l.x, l.y + 1, 34, '#ffb547', 0.38);
      }
      // The core's deck: a steel octagon with bolts and a hazard ring.
      const { x: bx, y: by } = map.base;
      const oct = (r, dx = 0, dy = 0) => {
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          c[i ? 'lineTo' : 'moveTo'](bx + dx + Math.cos(a) * r, by + dy + Math.sin(a) * r);
        }
        c.closePath();
      };
      c.fillStyle = 'rgba(0,0,0,0.45)';
      oct(46, 3, 5);
      c.fill();
      c.fillStyle = '#1d2128';
      oct(45);
      c.fill();
      c.strokeStyle = '#0a0c10';
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = '#2a3039';
      oct(41);
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.07)';
      c.lineWidth = 1;
      for (let i = -3; i <= 3; i++) {
        c.beginPath();
        c.moveTo(bx + i * 11, by - 38);
        c.lineTo(bx + i * 11, by + 38);
        c.stroke();
      }
      c.save();
      c.setLineDash([6, 6]);
      c.lineWidth = 5;
      c.strokeStyle = '#121212';
      c.beginPath();
      c.arc(bx, by, 37, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = 'rgba(240,180,40,0.85)';
      c.lineDashOffset = 6;
      c.stroke();
      c.restore();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = bx + Math.cos(a) * 42;
        const py = by + Math.sin(a) * 42;
        c.fillStyle = '#4f5866';
        c.beginPath();
        c.arc(px, py, 1.6, 0, Math.PI * 2);
        c.fill();
      }
      // Scorch and goo from earlier assaults on the deck's edge.
      for (let i = 0; i < 5; i++) {
        const a = R() * Math.PI * 2;
        const gr = c.createRadialGradient(bx + Math.cos(a) * 40, by + Math.sin(a) * 40, 1, bx + Math.cos(a) * 40, by + Math.sin(a) * 40, 16);
        gr.addColorStop(0, 'rgba(10,8,6,0.5)');
        gr.addColorStop(1, 'rgba(10,8,6,0)');
        c.fillStyle = gr;
        c.fillRect(bx - 70, by - 70, 140, 140);
      }
      drawAtmos(c, map);
      c.restore();
    }

    /** Smog and a vignette over the whole field, made once per map and laid over every frame. */
    function drawAtmos(c, map) {
      const th = map.theme;
      const top = c.createLinearGradient(0, 0, 0, H);
      top.addColorStop(0, `rgba(${th.haze},0.3)`);
      top.addColorStop(0.35, `rgba(${th.haze},0.06)`);
      top.addColorStop(1, `rgba(${th.haze},0)`);
      c.fillStyle = top;
      c.fillRect(0, 0, W, H);
      const vg = c.createRadialGradient(W / 2, H * 0.55, H * 0.35, W / 2, H * 0.55, W * 0.68);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      c.fillStyle = vg;
      c.fillRect(0, 0, W, H);
    }

    // ================================================================ mob sprites
    function drawBug(c, type, M, phase) {
      const r = M.r;
      const big = type === 'brute' || type === 'titan';
      const dark = M.shell;
      // Legs: three pairs, walking.
      c.strokeStyle = '#24131f';
      c.lineCap = 'round';
      c.lineWidth = Math.max(0.55, r * (big ? 0.16 : 0.13));
      const legLen = type === 'skitter' ? 1.55 : type === 'glider' ? 0.9 : 1.3;
      for (let i = 0; i < 3; i++) {
        for (const side of [-1, 1]) {
          const swing = Math.sin(phase * Math.PI * 2 + i * 2.1 + (side > 0 ? Math.PI : 0)) * 0.38;
          const bx = r * (0.35 - 0.42 * i);
          const kx = bx + Math.cos(-0.5 + i * 0.55 + swing) * r * 0.55;
          const ky = side * r * 0.95;
          const fx = kx + Math.cos(-0.6 + i * 0.6 + swing) * r * 0.5 * legLen;
          const fy = side * r * (0.95 + 0.45 * legLen);
          c.beginPath();
          c.moveTo(bx, side * r * 0.3);
          c.lineTo(kx, ky);
          c.lineTo(fx, fy);
          c.stroke();
        }
      }
      if (type === 'glider') {
        const flap = 0.55 + Math.sin(phase * Math.PI * 2) * 0.45;
        c.fillStyle = 'rgba(150, 90, 170, 0.75)';
        for (const side of [-1, 1]) {
          c.beginPath();
          c.moveTo(r * 0.3, side * r * 0.2);
          c.quadraticCurveTo(-r * 0.2, side * r * (1.2 + 1.6 * flap), -r * 1.1, side * r * (0.6 + 1.4 * flap));
          c.quadraticCurveTo(-r * 0.6, side * r * 0.5, -r * 0.3, side * r * 0.15);
          c.fill();
        }
      }
      // Abdomen.
      const abdR = type === 'mother' ? 1.05 : big ? 0.75 : 0.68;
      c.fillStyle = type === 'mother' ? '#b97aa6' : dark;
      c.beginPath();
      c.ellipse(-r * 0.5, 0, r * abdR, r * abdR * 0.78, 0, 0, Math.PI * 2);
      c.fill();
      if (type === 'mother') {
        c.fillStyle = '#b6f05a';
        for (let i = 0; i < 6; i++) {
          c.beginPath();
          c.arc(-r * 0.5 + Math.cos(i * 1.7) * r * 0.55, Math.sin(i * 1.7) * r * 0.45, r * 0.12, 0, Math.PI * 2);
          c.fill();
        }
      }
      // Bone plates across the back.
      c.strokeStyle = M.plate;
      c.lineWidth = Math.max(0.5, r * 0.12);
      const plates = type === 'mite' ? 1 : type === 'mother' ? 2 : 3;
      for (let i = 0; i < plates; i++) {
        c.beginPath();
        c.ellipse(-r * (0.2 + i * 0.32), 0, r * 0.18, r * abdR * 0.7, 0, -1.2, 1.2);
        c.stroke();
      }
      // Thorax.
      c.fillStyle = type === 'shell' || type === 'drone' || big ? M.plate : dark;
      c.beginPath();
      c.ellipse(r * 0.12, 0, r * (type === 'shell' ? 0.62 : 0.42), r * (type === 'shell' ? 0.62 : 0.44), 0, 0, Math.PI * 2);
      c.fill();
      if (type === 'shell') {
        c.strokeStyle = dark;
        c.lineWidth = Math.max(0.5, r * 0.08);
        for (let i = -1; i <= 1; i++) {
          c.beginPath();
          c.moveTo(r * 0.12 + i * r * 0.25, -r * 0.55);
          c.lineTo(r * 0.12 + i * r * 0.25, r * 0.55);
          c.stroke();
        }
      }
      // Spikes along the back of the big ones.
      if (big) {
        c.fillStyle = M.plate;
        for (let i = 0; i < (type === 'titan' ? 5 : 3); i++) {
          const sx = -r * (0.1 + i * 0.25);
          for (const side of [-1, 1]) {
            c.beginPath();
            c.moveTo(sx, side * r * 0.35);
            c.lineTo(sx - r * 0.1, side * r * 0.75);
            c.lineTo(sx - r * 0.18, side * r * 0.32);
            c.fill();
          }
        }
      }
      // Head.
      c.fillStyle = dark;
      c.beginPath();
      c.ellipse(r * 0.62, 0, r * 0.3, r * 0.28, 0, 0, Math.PI * 2);
      c.fill();
      // Claws or mandibles.
      c.strokeStyle = M.plate;
      c.lineWidth = Math.max(0.6, r * (big ? 0.15 : 0.1));
      const claw = type === 'skitter' || big ? 1 : 0.55;
      for (const side of [-1, 1]) {
        const swing = big ? Math.sin(phase * Math.PI * 2 + (side > 0 ? 0 : Math.PI)) * 0.15 : 0;
        c.beginPath();
        c.moveTo(r * 0.55, side * r * 0.3);
        c.quadraticCurveTo(r * (0.9 + claw * 0.5), side * r * (0.75 + claw * 0.4 + swing), r * (1.0 + claw * 0.55), side * r * (0.12 + swing));
        c.stroke();
      }
      // Eyes.
      c.fillStyle = type === 'titan' ? '#ff5d5d' : '#c7f464';
      const er = Math.max(0.45, r * 0.07);
      for (const side of [-1, 1]) {
        c.beginPath();
        c.arc(r * 0.72, side * r * 0.13, er, 0, Math.PI * 2);
        c.fill();
      }
    }

    const sprites = {};
    for (const [type, M] of Object.entries(MOBS)) {
      const size = Math.ceil(M.r * (type === 'glider' ? 6.4 : 5.2));
      const px = size * SPRITE_SCALE;
      const frames = [];
      const extra = { body: [], dark: [], rim: [] };
      for (let f = 0; f < 4; f++) {
        const body = document.createElement('canvas');
        body.width = body.height = px;
        const c = body.getContext('2d');
        c.scale(SPRITE_SCALE, SPRITE_SCALE);
        c.translate(size / 2, size / 2);
        drawBug(c, type, M, f / 4);
        // A black silhouette of it gives a contact shadow and a dark outline, so the swarm reads on any ground.
        const sil = document.createElement('canvas');
        sil.width = sil.height = px;
        const st = sil.getContext('2d');
        st.drawImage(body, 0, 0);
        st.globalCompositeOperation = 'source-in';
        st.fillStyle = '#080508';
        st.fillRect(0, 0, px, px);
        const cv = document.createElement('canvas');
        cv.width = cv.height = px;
        const out = cv.getContext('2d');
        if (!M.air) {
          const o = (0.8 + M.r * 0.12) * SPRITE_SCALE;
          out.globalAlpha = 0.4;
          out.drawImage(sil, o * 0.6, o);
        }
        out.globalAlpha = 0.7;
        const k = SPRITE_SCALE * (M.r < 5 ? 0.3 : 0.45);
        for (const [dx, dy] of [[-k, 0], [k, 0], [0, -k], [0, k]]) out.drawImage(sil, dx, dy);
        out.globalAlpha = 1;
        out.drawImage(body, 0, 0);
        frames.push(cv);
        if (relief) {
          const tint = (col) => {
            const k2 = document.createElement('canvas');
            k2.width = k2.height = px;
            const q = k2.getContext('2d');
            q.drawImage(body, 0, 0);
            q.globalCompositeOperation = 'source-in';
            q.fillStyle = col;
            q.fillRect(0, 0, px, px);
            return k2;
          };
          extra.body.push(body);
          extra.dark.push(tint('#040206'));
          extra.rim.push(tint('#ffc08a'));
        }
      }
      sprites[type] = { frames, size, ...extra };
    }

    // ================================================================ goo
    function makeSplat(color, seed) {
      const R = rng(seed);
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d');
      c.translate(32, 32);
      const blobs = [];
      for (let i = 0; i < 9; i++) blobs.push([(R() - 0.5) * 16, (R() - 0.5) * 16, 6 + R() * 8]);
      const drops = [];
      for (let i = 0; i < 14; i++) {
        const a = R() * Math.PI * 2;
        const d = 14 + R() * 15;
        drops.push([Math.cos(a) * d, Math.sin(a) * d, 0.8 + R() * 2.4]);
      }
      const paint = (grow) => {
        c.beginPath();
        for (const [x, y, r] of blobs) {
          c.moveTo(x + r + grow, y);
          c.arc(x, y, r + grow, 0, Math.PI * 2);
        }
        for (const [x, y, r] of drops) {
          c.moveTo(x + r + grow * 0.5, y);
          c.arc(x, y, r + grow * 0.5, 0, Math.PI * 2);
        }
        c.fill();
      };
      // A dark wet rim, the goo, then a sheen and a few bubbles.
      c.fillStyle = '#1a2a08';
      c.globalAlpha = 0.7;
      paint(1.6);
      c.globalAlpha = 1;
      c.fillStyle = color;
      paint(0);
      c.globalAlpha = 0.4;
      c.fillStyle = '#25420c';
      c.beginPath();
      c.arc((R() - 0.5) * 6, (R() - 0.5) * 6, 7 + R() * 4, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 0.45;
      c.fillStyle = '#efffc8';
      for (const [x, y, r] of blobs.slice(0, 4)) {
        c.beginPath();
        c.ellipse(x - r * 0.3, y - r * 0.35, r * 0.35, r * 0.18, -0.6, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 0.6;
      for (let i = 0; i < 5; i++) {
        c.beginPath();
        c.arc((R() - 0.5) * 20, (R() - 0.5) * 20, 0.6 + R() * 0.8, 0, Math.PI * 2);
        c.fill();
      }
      return cv;
    }
    const splats = {};
    for (const [type, M] of Object.entries(MOBS)) splats[type] = [0, 1, 2].map((i) => makeSplat(M.goo, hashStr(type) + i * 97));
    const scorch = (() => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d');
      const gr = c.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, 'rgba(20,14,10,0.55)');
      gr.addColorStop(1, 'rgba(20,14,10,0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 64, 64);
      return cv;
    })();
    const gooCanvas = document.createElement('canvas');
    gooCanvas.width = W * GOO_SCALE;
    gooCanvas.height = H * GOO_SCALE;
    const gooCtx = gooCanvas.getContext('2d');
    const groundCanvas = document.createElement('canvas');
    groundCanvas.width = W * 2;
    groundCanvas.height = H * 2;
    const groundCtx = groundCanvas.getContext('2d');
    // Ash and embers drifting over the rim.
    const ash = Array.from({ length: 60 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 0.4 + Math.random(), s: 0.8 + Math.random() * 1.4, a: 0.15 + Math.random() * 0.3, ember: Math.random() < 0.15 }));

    function stain(img, x, y, size, alpha) {
      const a = Math.random() * Math.PI * 2;
      const s = GOO_SCALE;
      gooCtx.setTransform(Math.cos(a) * s, Math.sin(a) * s, -Math.sin(a) * s, Math.cos(a) * s, x * s, y * s);
      gooCtx.globalAlpha = alpha;
      gooCtx.drawImage(img, -size / 2, -size / 2, size, size);
      gooCtx.setTransform(1, 0, 0, 1, 0, 0);
      gooCtx.globalAlpha = 1;
    }

    // ================================================================ tower art
    /** A turret's deck: a gunmetal plate like a hold's rooms, bevelled, riveted, with a hazard corner and an amber lamp. */
    function towerDeck(c, lampOn) {
      c.fillStyle = 'rgba(0,0,0,0.45)';
      rr(c, -12, -10, 28, 26, 4);
      c.fill();
      c.fillStyle = '#242930';
      rr(c, -13, -13, 26, 26, 4);
      c.fill();
      c.fillStyle = '#343b46';
      c.fillRect(-11, -12, 22, 2.5);
      c.fillStyle = '#15181d';
      c.fillRect(-11, 9.6, 22, 2.4);
      c.save();
      c.beginPath();
      c.moveTo(-13, -13);
      c.lineTo(-3, -13);
      c.lineTo(-13, -3);
      c.closePath();
      c.clip();
      c.fillStyle = '#16140f';
      c.fillRect(-13, -13, 10, 10);
      c.strokeStyle = 'rgba(240,180,40,0.9)';
      c.lineWidth = 1.8;
      c.beginPath();
      for (let k = -16; k < 4; k += 4.5) {
        c.moveTo(k, -13);
        c.lineTo(k + 10, -3);
      }
      c.stroke();
      c.restore();
      c.strokeStyle = '#0a0c10';
      c.lineWidth = 1.5;
      rr(c, -13, -13, 26, 26, 4);
      c.stroke();
      for (const [bx, by] of [[9, -9], [-9, 9], [9, 9]]) {
        c.fillStyle = '#0d0f13';
        c.fillRect(bx - 0.6, by - 0.4, 2, 2);
        c.fillStyle = '#5b6573';
        c.fillRect(bx - 1, by - 1, 1.8, 1.8);
      }
      c.fillStyle = lampOn ? '#ffcf7a' : '#5a4020';
      c.fillRect(-10.5, 6.5, 2.4, 2.4);
      if (lampOn) glow(c, -9.3, 7.7, 7, '#ffb547', 0.7);
    }
    /** A turret's round housing, lit from the top left. */
    function hub(c, x, y, r, base, hiCol) {
      c.fillStyle = '#0d0f13';
      c.beginPath();
      c.arc(x + 0.8, y + 1.2, r + 0.8, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = base;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = hiCol;
      c.beginPath();
      c.arc(x - r * 0.25, y - r * 0.25, r * 0.62, 0, Math.PI * 2);
      c.fill();
    }
    function muzzle(c, x, y, size, color) {
      glow(c, x, y, size * 2.4, color, 0.9);
      c.fillStyle = '#fff6d8';
      c.beginPath();
      c.moveTo(x - size * 0.3, -size * 0.45);
      c.lineTo(x + size * 1.1, 0);
      c.lineTo(x - size * 0.3, size * 0.45);
      c.closePath();
      c.fill();
    }

    function drawTower(c, type, ang, level, spec, flash, time) {
      const T = TOWERS[type];
      towerDeck(c, flash > 0 || Math.sin(time * 2 + level) > -0.6);
      c.save();
      if (type !== 'arc' && type !== 'cryo') c.rotate(ang);
      if (type === 'gun') {
        const barrels = spec === 0 ? [-4.5, -1.5, 1.5, 4.5] : [-3, 3];
        const len = spec === 1 ? 19 : 16;
        const kick = flash > 0 ? 1.5 : 0;
        for (const o of barrels) {
          c.fillStyle = '#16191e';
          c.fillRect(2 - kick, o - 1.3, len, 2.6);
          c.fillStyle = '#4a525e';
          c.fillRect(2 - kick, o - 1.3, len, 0.8);
          c.fillStyle = '#0a0b0d';
          c.fillRect(len - 1 - kick, o - 1.5, 3, 3);
        }
        hub(c, 0, 0, 8.5, '#3a414c', '#59636e');
        c.fillStyle = '#20242a';
        c.fillRect(-7, -3, 5, 6);
        c.fillStyle = T.color;
        c.fillRect(-5, -1.8, 6, 3.6);
        if (flash > 0) muzzle(c, len + 4, 0, 5, '#ffcf6a');
      } else if (type === 'flame') {
        c.fillStyle = '#1b1b1b';
        c.fillRect(4, -2.6, spec === 0 ? 14 : 12, 5.2);
        c.fillStyle = '#3d3d3d';
        c.fillRect(4, -2.6, spec === 0 ? 14 : 12, 1.2);
        c.fillStyle = '#2a0e06';
        rr(c, -9.6, -8.6, 16, 17, 4);
        c.fill();
        c.fillStyle = '#8f4422';
        rr(c, -9, -8, 15, 16, 4);
        c.fill();
        c.fillStyle = '#b85c2c';
        c.fillRect(-8, -7.4, 13, 2);
        for (const o of [-3.5, 3.5]) hub(c, -4, o, 3, '#b8691e', '#f0a040');
        c.strokeStyle = 'rgba(20,10,5,0.7)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(-9, 0);
        c.lineTo(6, 0);
        c.stroke();
        const tip = spec === 0 ? 18 : 16;
        c.fillStyle = flash > 0 ? '#ffe08a' : '#ff922b';
        c.beginPath();
        c.arc(tip, 0, flash > 0 ? 2.6 : 1.6, 0, Math.PI * 2);
        c.fill();
        glow(c, tip, 0, flash > 0 ? 14 : 6, '#ff7a1a', flash > 0 ? 0.9 : 0.5);
      } else if (type === 'mortar') {
        const R1 = spec === 1 ? 11.5 : 10;
        hub(c, 0, 0, R1, '#575240', '#77705a');
        c.strokeStyle = 'rgba(20,18,12,0.6)';
        c.lineWidth = 1;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          c.beginPath();
          c.moveTo(Math.cos(a) * R1 * 0.7, Math.sin(a) * R1 * 0.7);
          c.lineTo(Math.cos(a) * R1, Math.sin(a) * R1);
          c.stroke();
        }
        hub(c, 3, 0, spec === 1 ? 7.5 : 6.5, '#3e3a2c', '#57513e');
        c.fillStyle = '#0c0b08';
        c.beginPath();
        c.arc(4, 0, spec === 1 ? 5 : 4, 0, Math.PI * 2);
        c.fill();
        if (flash > 0) glow(c, 4, 0, 14, '#ffb35a', flash * 5);
        if (spec === 0) {
          for (const o of [-6, 6]) hub(c, -4, o, 2.2, '#8a3a2a', T.color);
        }
      } else if (type === 'rail') {
        const offs = spec === 1 ? [-4, 0, 4] : [0];
        const len = spec === 0 ? 26 : 22;
        const charge = clamp(flash, 0, 1);
        for (const o of offs) {
          c.fillStyle = '#1e2832';
          c.fillRect(-6, o - 2.4, len, 4.8);
          c.fillStyle = '#4a5c6e';
          c.fillRect(-6, o - 2.4, len, 1.2);
          for (const rx of [3, 8, 13, 18]) {
            if (rx > len - 8) break;
            c.fillStyle = hexA(T.color, 0.45 + 0.55 * charge);
            c.fillRect(rx, o - 3.2, 2, 6.4);
          }
        }
        hub(c, -4, 0, 7, '#252e38', '#384452');
        c.fillStyle = `rgba(116,192,252,${0.45 + 0.55 * charge})`;
        c.beginPath();
        c.arc(-4, 0, 3, 0, Math.PI * 2);
        c.fill();
        glow(c, -4, 0, 10, '#74c0fc', 0.35 + 0.6 * charge);
        if (flash > 0.6) muzzle(c, len - 2, 0, 6, '#9fd8ff');
      } else if (type === 'arc') {
        hub(c, 0, 0, 10.5, '#5a3618', '#7a4a22');
        c.strokeStyle = '#d08c45';
        c.lineWidth = 1.6;
        for (const r2 of [8, 5.5]) {
          c.beginPath();
          c.arc(0, 0, r2, 0, Math.PI * 2);
          c.stroke();
        }
        c.fillStyle = '#2a1a0c';
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          c.fillRect(Math.cos(a) * 9 - 1.5, Math.sin(a) * 9 - 1.5, 3, 3);
        }
        const pulse = 0.6 + 0.4 * Math.sin(time * 7);
        const col = spec === 1 ? '#ff8787' : T.color;
        const k = Math.max(pulse, clamp(flash * 5, 0, 1));
        c.fillStyle = col;
        c.globalAlpha = 0.5 + 0.5 * k;
        c.beginPath();
        c.arc(0, 0, 4 + (flash > 0 ? 1.5 : 0), 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
        glow(c, 0, 0, 10 + 8 * k, col, 0.35 + 0.5 * k);
      } else if (type === 'cryo') {
        const hex = (r2) => {
          c.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r2, Math.sin(a) * r2);
          }
          c.closePath();
        };
        c.fillStyle = '#0d0f13';
        c.save();
        c.translate(0.8, 1.2);
        hex(11);
        c.fill();
        c.restore();
        c.fillStyle = '#3f5a64';
        hex(10.5);
        c.fill();
        c.fillStyle = '#5a7d89';
        hex(7.8);
        c.fill();
        c.fillStyle = '#0e1a1f';
        c.beginPath();
        c.arc(0, 0, 6.5, 0, Math.PI * 2);
        c.fill();
        const col = spec === 1 ? '#e599f7' : T.color;
        c.strokeStyle = col;
        c.lineWidth = 1.6;
        const spin = time * 4;
        for (let i = 0; i < 3; i++) {
          const a = spin + (i / 3) * Math.PI * 2;
          c.beginPath();
          c.moveTo(0, 0);
          c.lineTo(Math.cos(a) * 6, Math.sin(a) * 6);
          c.stroke();
        }
        glow(c, 0, 0, 12, col, 0.3 + clamp(flash * 3, 0, 0.6));
      }
      c.restore();
      // Level lamps and the specialisation mark.
      if (spec != null) {
        c.fillStyle = '#ffd43b';
        c.beginPath();
        c.moveTo(0, 9.5);
        c.lineTo(3.5, 13);
        c.lineTo(0, 16.5);
        c.lineTo(-3.5, 13);
        c.fill();
        glow(c, 0, 13, 8, '#ffb547', 0.5);
      } else {
        for (let i = 0; i < level; i++) {
          c.fillStyle = '#0a0c10';
          c.fillRect(-7 + i * 5, 10, 4, 4);
          c.fillStyle = '#ffcf7a';
          c.fillRect(-6.5 + i * 5, 10.5, 3, 3);
        }
      }
    }

    // ================================================================ battle state
    let game = null;
    let state = 'menu'; // menu | play | paused | draft | over
    const TARGET_MODES = ['first', 'strong', 'close'];
    const TARGET_LABELS = { first: 'First', strong: 'Strongest', close: 'Closest' };

    function freshMods() {
      const mods = { rate: {}, dmg: {}, range: {}, splash: 1, chains: 0, slow: 0, ap: 0, bounty: 1, discount: 1, interest: 0 };
      for (const t of TOWER_IDS) {
        mods.rate[t] = 1;
        mods.dmg[t] = 1;
        mods.range[t] = 1;
      }
      return mods;
    }

    function newGame(mode, mapIndex, run) {
      const map = buildMap(mapIndex);
      const def = map.def;
      const maxHp = BASE_HP + (mode === 'run' ? perkLevel('hp') * 15 : 0);
      game = {
        mode,
        map,
        mods: freshMods(),
        cash: def.cash + (mode === 'run' ? perkLevel('cash') * 60 : 0),
        hp: maxHp,
        maxHp,
        wave: 0, // waves sent
        cleared: 0, // waves cleared
        totalWaves: mode === 'campaign' ? def.waves : mode === 'run' ? RUN_WAVES : Infinity,
        diff: def.diff * (mode === 'run' ? 0.95 : 1),
        mobs: [],
        towers: [],
        queue: [], // { at, type, sp, wave }
        waveLeft: {}, // wave → mobs still queued or alive
        next: null, // the next wave, pre-rolled for the preview
        time: 0,
        acc: 0,
        breakT: 0, // seconds the field has been clear
        shells: [],
        tracers: [],
        beams: [],
        bolts: [],
        rings: [],
        patches: [],
        particles: [],
        banners: [],
        shake: 0,
        hurt: 0,
        blast: 0,
        selected: null,
        build: null,
        hover: null,
        unlocked: new Set(TOWER_IDS),
        bossesKilled: 0,
        stats: { kills: 0, leaked: 0, built: 0, earned: 0, leakBy: {} },
        run: run || null,
        won: false,
        pendingClear: [],
      };
      if (mode === 'run') {
        const pool = kit.shuffle(['flame', 'cryo', 'mortar']);
        game.unlocked = new Set(['gun', pool[0]]);
        if (perkLevel('tower')) game.unlocked.add(pool[1]);
        game.run.rerolls = perkLevel('reroll');
      }
      clearGoo();
      groundCtx.setTransform(1, 0, 0, 1, 0, 0);
      groundCtx.clearRect(0, 0, groundCanvas.width, groundCanvas.height);
      if (relief) {
        // Everything on screen is ground: the field, the ridges round it and the cliff under the bar.
        const x0 = -view.offsetX / view.scale - 6;
        const y0 = -view.offsetY / view.scale - 6;
        const ext = { X0: x0, Y0: y0, X1: x0 + view.cssWidth / view.scale + 12, Y1: y0 + view.cssHeight / view.scale + 12 };
        ext.rooms = [(500 - view.offsetX) / view.scale, (view.cssWidth - 500 - view.offsetX) / view.scale];
        relief.map = relief.bake(map, { W, H, TILE, PATH_HALF, COLS, ROWS }, ext, clamp(view.scale * view.ratio, 1, 1.6), rng(hashStr(map.def.id)));
      } else drawGround(groundCtx, map, 2);
      game.next = makeWave(1);
      return game;
    }

    function clearGoo() {
      gooCtx.setTransform(1, 0, 0, 1, 0, 0);
      gooCtx.globalAlpha = 1;
      gooCtx.globalCompositeOperation = 'source-over';
      gooCtx.clearRect(0, 0, gooCanvas.width, gooCanvas.height);
    }

    /** Old goo slowly dries out: a little after every wave. */
    function fadeGoo(amount) {
      gooCtx.setTransform(1, 0, 0, 1, 0, 0);
      gooCtx.globalCompositeOperation = 'destination-out';
      gooCtx.globalAlpha = amount;
      gooCtx.fillRect(0, 0, gooCanvas.width, gooCanvas.height);
      gooCtx.globalCompositeOperation = 'source-over';
      gooCtx.globalAlpha = 1;
    }

    // ================================================================ waves
    const hpMul = (n) => 1 + 0.08 * (n - 1) + 0.005 * (n - 1) * (n - 1);
    const bossMul = (n) => 1 + 0.07 * (n - 1);

    function bossCount(n) {
      if (game.mode === 'campaign') return n === game.totalWaves ? game.map.def.boss || 0 : 0;
      if (game.mode === 'run') return RUN_BOSSES[n] || 0;
      return n % 10 === 0 ? n / 10 : 0;
    }

    /** Roll wave n: a list of { t, type, sp } plus a count per type for the preview. */
    function makeWave(n) {
      const diff = game.diff;
      const heavyDiff = 1 + (diff - 1) * 0.5; // big mobs scale more gently with map difficulty
      const map = game.map;
      const air = !!map.def.air;
      const counts = {
        mite: 0,
        skitter: 0,
        drone: n >= 3 ? Math.round((n - 2) * 2.2 * diff) : 0,
        glider: air && n >= 4 ? Math.round((n - 3) * 1.6 * diff) : 0,
        shell: n >= 5 ? Math.round((n - 4) * 0.85 * diff) : 0,
        mother: n >= 7 ? Math.floor(((n - 4) / 3) * heavyDiff) : 0,
        brute: n >= 5 ? Math.floor(((n - 2) / 3) * heavyDiff) : 0,
        titan: bossCount(n),
      };
      const small = Math.round((36 + 9 * n) * diff);
      counts.skitter = Math.round(small * clamp((n - 1) * 0.035, 0, 0.4));
      counts.mite = small - counts.skitter;
      // The swarm comes in pulses; heavies walk among them and drift to the back.
      const smalls = kit.shuffle([...Array(counts.mite).fill('mite'), ...Array(counts.skitter).fill('skitter')]);
      const heavies = kit.shuffle([
        ...Array(counts.drone).fill('drone'),
        ...Array(counts.shell).fill('shell'),
        ...Array(counts.mother).fill('mother'),
        ...Array(counts.brute).fill('brute'),
      ]);
      const PULSE = 28;
      const pulses = Math.max(1, Math.ceil(smalls.length / PULSE));
      const list = [];
      const spawns = map.spawns.length;
      for (let p = 0; p < pulses; p++) {
        const t0 = p * 4.2;
        const sp = (p + n) % spawns;
        const chunk = smalls.slice(p * PULSE, (p + 1) * PULSE);
        chunk.forEach((type, i) => list.push({ t: t0 + i * 0.055, type, sp }));
      }
      heavies.forEach((type, i) => {
        const p = i % pulses;
        list.push({ t: p * 4.2 + 0.4 + Math.floor(i / pulses) * 0.7 + Math.random() * 0.3, type, sp: (p + n) % spawns });
      });
      for (let i = 0; i < counts.glider; i++) list.push({ t: 1 + i * 0.45, type: 'glider', sp: i % spawns });
      const end = pulses * 4.2;
      for (let i = 0; i < counts.titan; i++) list.push({ t: end + 2 + i * 7, type: 'titan', sp: i % spawns });
      list.sort((a, b) => a.t - b.t);
      return { n, list, counts };
    }

    function waveSummary(w) {
      const order = ['titan', 'brute', 'mother', 'shell', 'glider', 'drone', 'skitter', 'mite'];
      return order.filter((t) => w.counts[t] > 0).map((t) => `${w.counts[t]} ${MOBS[t].name}${w.counts[t] > 1 ? 's' : ''}`);
    }

    const allSpawned = () => game.queue.length === 0;
    const fieldClear = () => game.queue.length === 0 && game.mobs.length === 0;
    const canSend = () => game.wave < game.totalWaves && allSpawned() && (state === 'play' || state === 'paused');
    const earlyBonus = () => (game.mobs.length > 0 ? 15 + 3 * game.wave : 0);

    function sendWave() {
      if (!game || !canSend()) return false;
      const bonus = earlyBonus();
      if (bonus) {
        game.cash += bonus;
        game.stats.earned += bonus;
        floatText(`Early +$${bonus}`, '#ffd43b');
      }
      const w = game.next;
      game.wave = w.n;
      for (const e of w.list) game.queue.push({ at: game.time + e.t, type: e.type, sp: e.sp, wave: w.n });
      game.queue.sort((a, b) => a.at - b.at);
      game.waveLeft[w.n] = w.list.length;
      game.banners = game.banners.filter((b) => b.small);
      game.banners.push({ text: w.counts.titan ? `Wave ${w.n}: Hive Titan` : `Wave ${w.n}`, sub: waveSummary(w).slice(0, 4).join(' · '), life: 3, max: 3, boss: w.counts.titan > 0 });
      game.next = game.wave < game.totalWaves ? makeWave(game.wave + 1) : null;
      game.breakT = 0;
      ui.refresh();
      return true;
    }

    function waveCleared(n) {
      delete game.waveLeft[n];
      game.cleared++;
      const bonus = 30 + 6 * n;
      game.cash += bonus;
      game.stats.earned += bonus;
      let note = `Wave ${n} cleared +$${bonus}`;
      if (game.mods.interest > 0) {
        const extra = Math.min(120, Math.floor(game.cash * game.mods.interest));
        game.cash += extra;
        game.stats.earned += extra;
        note += ` · bonds +$${extra}`;
      }
      floatText(note, '#b2f2bb');
      fadeGoo(0.04);
      if (game.wave >= game.totalWaves && fieldClear()) return finish(true);
      if (game.mode === 'run' && n % DRAFT_EVERY === 0 && n < game.totalWaves) openDraft();
      ui.refresh();
    }

    // ================================================================ mobs
    const tmp = { x: 0, y: 0, a: 0 };
    let mobId = 0;

    function spawnMob(type, wave, sp, from) {
      const M = MOBS[type];
      const spawn = game.map.spawns[sp % game.map.spawns.length];
      const air = !!M.air;
      const route = from ? from.route : air ? spawn.air : spawn.routes[Math.floor(Math.random() * spawn.routes.length)];
      const spread = air ? 14 : Math.max(0, PATH_HALF - 4 - M.r);
      // Endless keeps compounding past wave 15 so a run ends eventually.
      const endless = game.mode === 'endless' && wave > 15 ? Math.pow(1.07, wave - 15) : 1;
      const hp = M.hp * (M.boss ? bossMul(wave) : hpMul(wave)) * endless;
      const m = {
        id: ++mobId,
        type,
        M,
        air,
        route,
        wave,
        d: from ? Math.max(0, from.d + rand(-M.r * 3, M.r * 3)) : -rand(0, 24),
        off: (Math.random() * 2 - 1) * spread,
        offT: (Math.random() * 2 - 1) * spread,
        spread,
        speed: M.speed * rand(0.9, 1.1),
        hp,
        maxHp: hp,
        armor: M.armor,
        x: 0,
        y: 0,
        a: 0,
        slow: 0,
        slowT: 0,
        burnT: 0,
        burnDps: 0,
        stunT: 0,
        brittle: 0,
        brittleT: 0,
        flash: 0,
        phase: Math.random(),
        dead: false,
      };
      routePos(route, m.d, m.off, tmp);
      m.x = tmp.x;
      m.y = tmp.y;
      m.a = tmp.a;
      game.mobs.push(m);
      return m;
    }

    function damage(m, dmg, ap, pure) {
      if (m.dead) return 0;
      let eff = dmg;
      if (!pure) {
        const armor = Math.max(0, m.armor * (1 - (ap || 0)) - game.mods.ap);
        eff = Math.max(dmg * 0.25, dmg - armor);
      }
      if (m.brittleT > 0) eff *= 1 + m.brittle;
      // Rounds glancing off a heavy carapace throw sparks.
      if (!pure && m.armor >= 5 && eff < dmg * 0.7 && Math.random() < 0.25) {
        const p = particle(m.x + rand(-m.M.r, m.M.r) * 0.6, m.y + rand(-m.M.r, m.M.r) * 0.6, rand(-140, 140), rand(-140, 140), 0.16, 'streak', 1, '#ffe8a0');
        if (p && Math.random() < 0.4) flashAt(p.x, p.y, 7, '#ffd27a', 0.06);
      }
      m.hp -= eff;
      m.flash = 0.08;
      if (m.hp <= 0) kill(m);
      return eff;
    }

    function kill(m) {
      m.dead = true;
      const M = m.M;
      const bounty = M.bounty * game.mods.bounty;
      game.cash += bounty;
      game.stats.earned += bounty;
      game.stats.kills++;
      const splatSize = M.r * (m.air ? 4.5 : 6) + 4;
      stain(splats[m.type][Math.floor(Math.random() * 3)], m.x, m.y, splatSize, m.air ? 0.6 : 0.88);
      gibs(m.x, m.y, M, m.air);
      if (M.split) {
        for (let i = 0; i < M.split; i++) spawnMob('mite', m.wave, 0, m);
        game.waveLeft[m.wave] = (game.waveLeft[m.wave] || 0) + M.split;
        burst(m.x, m.y, 12, M.goo, 70, 0.5, 2.2);
      }
      if (M.boss) {
        game.bossesKilled++;
        game.shake = Math.max(game.shake, 12);
        game.blast = 0.7;
        flashAt(m.x, m.y, 160, '#d8ff8a', 0.5);
        ring(m.x, m.y, 10, 160, 0.6, '#c0eb75');
        spray(m.x, m.y, 24, 'chunk', M.plate, 220, 1.1, 5);
        smoke(m.x, m.y, 10, 16, '40,52,26', 2.4);
        for (let i = 0; i < 4; i++) stain(splats.titan[i % 3], m.x + rand(-30, 30), m.y + rand(-30, 30), 70, 0.9);
        floatText('Hive Titan destroyed', '#c0eb75');
      }
      mobGone(m);
    }

    function mobGone(m) {
      const left = (game.waveLeft[m.wave] || 0) - 1;
      game.waveLeft[m.wave] = left;
      if (left <= 0) game.pendingClear.push(m.wave);
    }

    function leak(m) {
      m.dead = true;
      game.hp -= m.M.leak;
      game.stats.leaked++;
      game.stats.leakBy[m.type] = (game.stats.leakBy[m.type] || 0) + 1;
      game.hurt = Math.min(1, game.hurt + 0.15 + m.M.leak * 0.02);
      game.shake = Math.max(game.shake, Math.min(8, 1.5 + m.M.leak * 0.3));
      burst(m.x, m.y, 6, '#ff8787', 60, 0.4, 2);
      flashAt(m.x, m.y, 26 + m.M.leak * 3, '#46e8ff', 0.2);
      spray(m.x, m.y, 5, 'streak', '#bff8ff', 160, 0.25, 1);
      mobGone(m);
      if (game.hp <= 0) {
        game.hp = 0;
        game.losing = true;
      }
    }

    function moveMobs(dt) {
      for (const m of game.mobs) {
        if (m.dead) continue;
        if (m.flash > 0) m.flash -= dt;
        if (m.burnT > 0) {
          m.burnT -= dt;
          const dealt = damage(m, m.burnDps * dt, 0, true);
          if (m.burnSrc) m.burnSrc.dealt += dealt;
          if (m.dead) continue;
          if (Math.random() < dt * 6) spark(m.x + rand(-m.M.r, m.M.r), m.y + rand(-m.M.r, m.M.r), 'fire');
        }
        if (m.slowT > 0 && (m.slowT -= dt) <= 0) m.slow = 0;
        if (m.brittleT > 0) m.brittleT -= dt;
        if (m.stunT > 0) {
          m.stunT -= dt;
          continue;
        }
        const v = m.speed * (1 - m.slow);
        m.d += v * dt;
        m.phase += (v * dt) / (m.M.r * 4.5);
        if (!m.air) {
          if (Math.random() < dt * 0.4) m.offT = (Math.random() * 2 - 1) * m.spread;
          m.off += (m.offT - m.off) * Math.min(1, dt * 0.9);
        }
        routePos(m.route, m.d, m.off, tmp);
        m.x = tmp.x;
        m.y = tmp.y;
        m.a = tmp.a;
        if (m.d >= m.route.len - 26) leak(m);
      }
    }

    // ================================================================ spatial hash
    const hashCount = new Int32Array(GW * GH + 1);
    let hashItems = [];
    function cellOf(x, y) {
      const cx = clamp(Math.floor(x / GRID) + 1, 0, GW - 1);
      const cy = clamp(Math.floor(y / GRID) + 1, 0, GH - 1);
      return cy * GW + cx;
    }
    function rebuildHash() {
      hashCount.fill(0);
      const mobs = game.mobs;
      for (const m of mobs) {
        m.cell = cellOf(m.x, m.y);
        hashCount[m.cell + 1]++;
      }
      for (let i = 1; i < hashCount.length; i++) hashCount[i] += hashCount[i - 1];
      const fill = hashCount.slice();
      if (hashItems.length < mobs.length) hashItems = new Array(mobs.length * 2);
      for (const m of mobs) hashItems[fill[m.cell]++] = m;
    }
    /** Living mobs within r of (x, y), touching edges count. air: true / false / undefined (both). */
    const found = [];
    function query(x, y, r, air) {
      found.length = 0;
      const x0 = clamp(Math.floor((x - r - 30) / GRID) + 1, 0, GW - 1);
      const x1 = clamp(Math.floor((x + r + 30) / GRID) + 1, 0, GW - 1);
      const y0 = clamp(Math.floor((y - r - 30) / GRID) + 1, 0, GH - 1);
      const y1 = clamp(Math.floor((y + r + 30) / GRID) + 1, 0, GH - 1);
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const c = cy * GW + cx;
          for (let i = hashCount[c]; i < hashCount[c + 1]; i++) {
            const m = hashItems[i];
            if (m.dead || (air !== undefined && m.air !== air)) continue;
            const rr = r + m.M.r;
            const dx = m.x - x;
            const dy = m.y - y;
            if (dx * dx + dy * dy <= rr * rr) found.push(m);
          }
        }
      }
      return found;
    }

    // ================================================================ towers
    function towerStats(t) {
      const T = TOWERS[t.type];
      const base = t.spec != null ? T.specs[t.spec] : T.lv[t.level - 1];
      const mods = game.mods;
      return {
        ...base,
        range: base.range * mods.range[t.type],
        rate: (base.rate || 0) * mods.rate[t.type],
        dmg: base.dmg * mods.dmg[t.type],
        burn: (base.burn || 0) * mods.dmg[t.type],
        splash: (base.splash || 0) * mods.splash,
        chains: (base.chains || 0) + mods.chains,
        slow: Math.min(0.8, (base.slow || 0) + mods.slow),
      };
    }

    const cost = (type) => Math.round(TOWERS[type].cost * game.mods.discount);
    function nextUpgrade(t) {
      if (t.spec != null) return null;
      if (t.level < 3) return { cost: Math.round(upgradeCost(t.type, t.level) * game.mods.discount) };
      return { cost: Math.round(upgradeCost(t.type, 3) * game.mods.discount), spec: true };
    }
    const towerAt = (c, r) => game.towers.find((t) => t.c === c && t.r === r) || null;
    function canBuildAt(c, r) {
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return false;
      return game.map.cells[r * COLS + c] === FREE && !towerAt(c, r);
    }

    function placeTower(type, c, r) {
      if (!game || !game.unlocked.has(type) || !canBuildAt(c, r)) return null;
      const price = cost(type);
      if (game.cash < price) return null;
      game.cash -= price;
      const t = { type, c, r, x: (c + 0.5) * TILE, y: (r + 0.5) * TILE, level: 1, spec: null, ang: -Math.PI / 2, cd: 0, target: null, mode: 'first', spent: price, flash: 0, dealt: 0, aux: 0 };
      game.towers.push(t);
      game.stats.built++;
      ring(t.x, t.y, 4, 22, 0.3, '#e9ecef');
      ui.refresh();
      return t;
    }

    function upgradeTower(t, spec) {
      const up = t && nextUpgrade(t);
      if (!up || game.cash < up.cost) return false;
      if (up.spec && spec !== 0 && spec !== 1) return false;
      game.cash -= up.cost;
      t.spent += up.cost;
      if (up.spec) t.spec = spec;
      else t.level++;
      ring(t.x, t.y, 6, 30, 0.4, '#ffd43b');
      ui.refresh();
      return true;
    }

    function sellTower(t) {
      const i = game.towers.indexOf(t);
      if (i < 0) return;
      const back = Math.round(t.spent * SELL_BACK);
      game.cash += back;
      game.towers.splice(i, 1);
      if (game.selected === t) game.selected = null;
      burst(t.x, t.y, 10, '#adb5bd', 60, 0.5, 2);
      ui.refresh();
    }

    /** Best target in range for this tower's targeting mode. */
    function pickTarget(t, range, airOk, minRange) {
      const list = query(t.x, t.y, range, airOk ? undefined : false);
      let best = null;
      let score = -Infinity;
      for (const m of list) {
        const dx = m.x - t.x;
        const dy = m.y - t.y;
        if (minRange && dx * dx + dy * dy < minRange * minRange) continue;
        if (m.d < 0) continue; // still in the tunnel
        let s;
        if (t.mode === 'first') s = m.d - m.route.len;
        else if (t.mode === 'strong') s = m.hp + m.M.armor * 50;
        else s = -(dx * dx + dy * dy);
        if (s > score) {
          score = s;
          best = m;
        }
      }
      return best;
    }

    function inRange(t, m, range) {
      if (!m || m.dead || m.d < 0) return false;
      const rr = range + m.M.r;
      return (m.x - t.x) ** 2 + (m.y - t.y) ** 2 <= rr * rr;
    }

    function turn(t, target, rate, dt) {
      const want = Math.atan2(target.y - t.y, target.x - t.x);
      let diff = want - t.ang;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const step = rate * dt;
      t.ang += clamp(diff, -step, step);
      return Math.abs(diff) < 0.25;
    }

    /** All mobs along a line from (x, y) in direction a, sorted by distance. */
    function lineHits(x, y, a, len, width, airOk) {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const cx = x + ca * len * 0.5;
      const cy = y + sa * len * 0.5;
      const hits = [];
      for (const m of query(cx, cy, len * 0.5 + 4, airOk ? undefined : false)) {
        const dx = m.x - x;
        const dy = m.y - y;
        const along = dx * ca + dy * sa;
        if (along < 0 || along > len + m.M.r) continue;
        const across = Math.abs(-dx * sa + dy * ca);
        if (across <= width + m.M.r) hits.push({ m, along });
      }
      hits.sort((p, q) => p.along - q.along);
      return hits;
    }

    function towerStep(t, dt) {
      const T = TOWERS[t.type];
      const s = towerStats(t);
      if (t.flash > 0) t.flash -= dt;
      t.cd -= dt;
      const airOk = T.air;
      if (t.type === 'cryo') {
        if (t.cd > 0) return;
        const hit = query(t.x, t.y, s.range);
        if (!hit.length) return;
        t.cd = 1 / s.rate;
        for (const m of hit) {
          const slow = s.slow * (m.M.boss ? 0.5 : 1);
          m.slow = Math.max(m.slow, slow);
          m.slowT = Math.max(m.slowT, s.dur);
          if (s.brittle) {
            m.brittle = s.brittle;
            m.brittleT = s.dur;
          }
          t.dealt += damage(m, s.dmg, 0, false);
        }
        ring(t.x, t.y, 8, s.range, 0.45, T.color);
        t.flash = 0.2;
        return;
      }
      if (!inRange(t, t.target, s.range) || (s.min && (t.target.x - t.x) ** 2 + (t.target.y - t.y) ** 2 < s.min * s.min)) {
        t.target = null;
      }
      // Re-pick a target now and then, so "First" keeps following the front of the swarm.
      t.aux -= dt;
      if (!t.target || t.aux <= 0) {
        t.target = pickTarget(t, s.range, airOk, s.min);
        t.aux = 0.25;
      }
      const target = t.target;
      if (!target) {
        if (t.cd < 0) t.cd = 0;
        return;
      }
      const aimed = turn(t, target, t.type === 'rail' ? 6 : 14, dt);
      if (t.type === 'gun') {
        let shots = 0;
        while (t.cd <= 0 && shots < 4) {
          t.cd += 1 / s.rate;
          shots++;
          if (!aimed) continue;
          const mx = t.x + Math.cos(t.ang) * 20;
          const my = t.y + Math.sin(t.ang) * 20;
          if (s.pierce) {
            const hits = lineHits(t.x, t.y, Math.atan2(target.y - t.y, target.x - t.x), s.range, 3, true);
            let last = target;
            for (let i = 0; i < Math.min(s.pierce, hits.length); i++) {
              t.dealt += damage(hits[i].m, s.dmg, s.ap, false);
              last = hits[i].m;
              if (Math.random() < 0.4) spark(last.x, last.y, 'goo', last.M.goo);
            }
            tracer(mx, my, last.x + rand(-2, 2), last.y + rand(-2, 2), 2);
          } else {
            t.dealt += damage(target, s.dmg, 0, false);
            tracer(mx, my, target.x + rand(-target.M.r, target.M.r), target.y + rand(-target.M.r, target.M.r), 1);
            if (Math.random() < 0.3) spark(target.x, target.y, 'goo', target.M.goo);
          }
          t.flash = 0.04;
          if (Math.random() < 0.5) {
            // Spent cases out of the side of the breech.
            const sa = t.ang + Math.PI / 2 + rand(-0.4, 0.4);
            const p = particle(t.x + Math.cos(t.ang) * 2, t.y + Math.sin(t.ang) * 2, Math.cos(sa) * rand(50, 90), Math.sin(sa) * rand(50, 90), 0.5, 'casing', 1, '#c8a050');
            if (p) {
              p.rot = t.ang;
              p.vr = rand(-20, 20);
            }
          }
        }
        if (t.cd < -0.1) t.cd = -0.1;
      } else if (t.type === 'flame') {
        if (t.cd > 0) return;
        t.cd += 0.1;
        if (!aimed) return;
        const half = s.cone / 2;
        for (const m of query(t.x, t.y, s.range, false)) {
          let da = Math.atan2(m.y - t.y, m.x - t.x) - t.ang;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          if (Math.abs(da) > half + m.M.r / Math.max(20, Math.hypot(m.x - t.x, m.y - t.y))) continue;
          t.dealt += damage(m, s.dmg, 0, false);
          if (m.dead) continue;
          m.burnT = 2;
          if (s.burn >= m.burnDps) {
            m.burnDps = s.burn;
            m.burnSrc = t;
          }
        }
        for (let i = 0; i < 7; i++) {
          const a = t.ang + rand(-half, half) * 0.9;
          const sp = s.range * rand(1.6, 2.4);
          particle(t.x + Math.cos(t.ang) * 16, t.y + Math.sin(t.ang) * 16, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.32, 0.45), 'flame', rand(3, 6));
        }
        t.flash = 0.12;
        if (s.napalm && (t.napalmCd = (t.napalmCd || 0) - 0.1) <= 0) {
          t.napalmCd = 0.6;
          game.patches.push({ x: target.x, y: target.y, r: 20, life: 4, max: 4, dps: s.burn, src: t, tick: 0 });
        }
      } else if (t.type === 'mortar') {
        if (t.cd > 0 || !aimed) return;
        t.cd = 1 / s.rate;
        const dist = Math.hypot(target.x - t.x, target.y - t.y);
        const T2 = 0.5 + dist / 450;
        // Lead the target: where it will be when the shell lands.
        routePos(target.route, target.d + target.speed * (1 - target.slow) * T2, target.off, tmp);
        fireShell(t, tmp.x, tmp.y, T2, s, false);
        t.flash = 0.15;
        burst(t.x + Math.cos(t.ang) * 8, t.y + Math.sin(t.ang) * 8, 5, '#d8d0c0', 40, 0.5, 2.5);
        smoke(t.x + Math.cos(t.ang) * 6, t.y + Math.sin(t.ang) * 6, 3, 4, '120,112,100', 1.1);
        flashAt(t.x + Math.cos(t.ang) * 5, t.y + Math.sin(t.ang) * 5, 18, '#ffb35a', 0.1);
      } else if (t.type === 'rail') {
        if (t.cd > 0 || !aimed) return;
        t.cd = 1 / s.rate;
        const a0 = Math.atan2(target.y - t.y, target.x - t.x);
        const angles = s.beams ? [a0 - 0.18, a0, a0 + 0.18] : [a0];
        for (const a of angles) {
          for (const { m } of lineHits(t.x, t.y, a, s.range, 3, true)) {
            t.dealt += damage(m, s.dmg, 0, true);
            if (Math.random() < 0.5) spark(m.x, m.y, 'goo', m.M.goo);
          }
          game.beams.push({ x0: t.x + Math.cos(a) * 14, y0: t.y + Math.sin(a) * 14, x1: t.x + Math.cos(a) * s.range, y1: t.y + Math.sin(a) * s.range, life: 0.3, max: 0.3, w: t.spec === 0 ? 5 : 3 });
        }
        t.flash = 1;
        game.shake = Math.max(game.shake, t.spec === 0 ? 2.5 : 1);
        flashAt(t.x + Math.cos(a0) * 22, t.y + Math.sin(a0) * 22, 26, '#9fd8ff', 0.15);
      } else if (t.type === 'arc') {
        if (t.cd > 0) return;
        t.cd = 1 / s.rate;
        const hitSet = new Set();
        let cur = target;
        const pts = [[t.x, t.y - 4]];
        for (let i = 0; i <= s.chains && cur; i++) {
          hitSet.add(cur);
          pts.push([cur.x, cur.y]);
          t.dealt += damage(cur, s.dmg * Math.pow(0.9, i), 0, false);
          if (s.stun && !cur.dead && !cur.M.boss) cur.stunT = Math.max(cur.stunT, s.stun);
          let next = null;
          let bd = Infinity;
          for (const m of query(cur.x, cur.y, s.jump, airOk ? undefined : false)) {
            if (hitSet.has(m)) continue;
            const d2 = (m.x - cur.x) ** 2 + (m.y - cur.y) ** 2;
            if (d2 < bd) {
              bd = d2;
              next = m;
            }
          }
          cur = next;
        }
        game.bolts.push({ pts: jag(pts), life: 0.2, max: 0.2, color: t.spec === 1 ? '#ffa8a8' : '#fff3bf' });
        t.flash = 0.2;
      }
    }

    function fireShell(t, x, y, T2, s, bomblet) {
      game.shells.push({ x0: t.x, y0: t.y, x1: x, y1: y, t: 0, T: T2, dmg: s.dmg * (bomblet ? 0.35 : 1), splash: s.splash * (bomblet ? 0.55 : 1), cluster: bomblet ? 0 : s.cluster || 0, src: t, big: t.spec === 1, bomblet });
    }

    function explode(sh) {
      for (const m of query(sh.x1, sh.y1, sh.splash, false)) {
        const dist = Math.hypot(m.x - sh.x1, m.y - sh.y1);
        sh.src.dealt += damage(m, sh.dmg * (1 - 0.5 * clamp(dist / sh.splash, 0, 1)), 0, false);
      }
      const big = sh.big ? 1.6 : sh.bomblet ? 0.6 : 1;
      const { x1: x, y1: y } = sh;
      stain(scorch, x, y, sh.splash * 1.5, 0.8);
      flashAt(x, y, sh.splash * 1.5, '#ff9a3c', 0.28);
      flashAt(x, y, sh.splash * 0.55, '#fff1c8', 0.12);
      ring(x, y, 4, sh.splash * 1.1, 0.3, '#fff1d0');
      burst(x, y, Math.round(8 * big), '#ffb347', 120 * big, 0.4, 3);
      spray(x, y, Math.round(7 * big), 'ember', '#ffb347', 150 * big, 0.7, 1.6);
      spray(x, y, Math.round(5 * big), 'chunk', '#3a2e26', 110 * big, 0.7, 2.6);
      smoke(x, y, Math.round(4 * big), 6 * big, '42,34,30', 1.8);
      game.shake = Math.max(game.shake, sh.big ? 5 : sh.bomblet ? 0.8 : 2.2);
      if (sh.big) game.blast = Math.max(game.blast, 0.12);
      if (sh.cluster) {
        for (let i = 0; i < sh.cluster; i++) {
          const a = rand(0, Math.PI * 2);
          const d = rand(18, 56);
          game.shells.push({ x0: sh.x1, y0: sh.y1, x1: sh.x1 + Math.cos(a) * d, y1: sh.y1 + Math.sin(a) * d, t: 0, T: rand(0.2, 0.4), dmg: sh.dmg * 0.35, splash: sh.splash * 0.55, cluster: 0, src: sh.src, big: false, bomblet: true });
        }
      }
    }

    function jag(pts) {
      const out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        out.push([ax, ay]);
        const n = 3;
        for (let k = 1; k < n; k++) out.push([lerp(ax, bx, k / n) + rand(-5, 5), lerp(ay, by, k / n) + rand(-5, 5)]);
      }
      out.push(pts[pts.length - 1]);
      return out;
    }

    // ================================================================ effects
    // Kinds: dot (falls flat), flame, smoke (rises and spreads), ember (glows), flash (a burst of light), chunk (a spinning
    // shard), casing (a spent brass case), streak (a spark drawn along its path).
    function particle(x, y, vx, vy, life, kind, size, color) {
      if (game.particles.length >= MAX_PARTICLES) return null;
      const p = { x, y, vx, vy, life, max: life, kind, size, color, rot: 0, vr: 0 };
      game.particles.push(p);
      return p;
    }
    function burst(x, y, n, color, speed, life, size) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2);
        const v = speed * rand(0.3, 1);
        particle(x, y, Math.cos(a) * v, Math.sin(a) * v, life * rand(0.6, 1.2), 'dot', size * rand(0.6, 1.2), color);
      }
    }
    function spray(x, y, n, kind, color, speed, life, size) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2);
        const v = speed * rand(0.3, 1);
        const p = particle(x, y, Math.cos(a) * v, Math.sin(a) * v, life * rand(0.6, 1.3), kind, size * rand(0.6, 1.3), color);
        if (p) p.vr = rand(-14, 14);
      }
    }
    function smoke(x, y, n, size, color = '38,32,30', life = 1.6) {
      for (let i = 0; i < n; i++) particle(x + rand(-size, size), y + rand(-size, size), rand(-10, 10), rand(-18, -4), life * rand(0.7, 1.3), 'smoke', size * rand(0.7, 1.2), color);
    }
    function flashAt(x, y, size, color, life = 0.18) {
      particle(x, y, 0, 0, life, 'flash', size, color);
    }
    function spark(x, y, kind, color) {
      if (kind === 'fire') particle(x, y, rand(-8, 8), rand(-30, -10), 0.35, 'flame', rand(2, 3.5));
      else particle(x, y, rand(-50, 50), rand(-50, 50), 0.3, 'dot', rand(1, 2), color);
    }
    function gibs(x, y, M, air) {
      const n = Math.min(14, 3 + Math.round(M.r * 0.8));
      burst(x, y, n, M.goo, 40 + M.r * 6, 0.45, Math.max(1.2, M.r * 0.3));
      if (M.r > 5) spray(x, y, Math.min(10, Math.round(M.r / 2)), 'chunk', M.plate, 60 + M.r * 5, 0.7, Math.max(1.6, M.r * 0.3));
      if (M.r > 5) spray(x, y, Math.min(8, Math.round(M.r / 3)), 'chunk', M.shell, 50 + M.r * 4, 0.8, Math.max(1.6, M.r * 0.28));
      if (M.r >= 10) {
        ring(x, y, M.r * 0.5, M.r * 3, 0.35, M.goo);
        game.shake = Math.max(game.shake, M.r >= 20 ? 6 : 2.2);
      }
      if (air) burst(x, y, 4, M.shell, 50, 0.6, 2);
    }
    function tracer(x0, y0, x1, y1, w) {
      if (game.tracers.length < 400) game.tracers.push({ x0, y0, x1, y1, life: 0.06, w });
    }
    function ring(x, y, r0, r1, life, color) {
      game.rings.push({ x, y, r0, r1, life, max: life, color });
    }
    function floatText(text, color) {
      game.banners.push({ text, small: true, color, life: 2.2, max: 2.2 });
    }

    function updateEffects(dt) {
      const ps = game.particles;
      let j = 0;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.life -= dt;
        if (p.life <= 0) continue;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const k = p.kind;
        const drag = k === 'flame' ? 2.2 : k === 'smoke' ? 1.2 : k === 'ember' ? 1.6 : k === 'chunk' || k === 'casing' ? 3.2 : 4.5;
        p.vx -= p.vx * drag * dt;
        p.vy -= p.vy * drag * dt;
        if (k === 'smoke') p.size += dt * 7;
        else if (k === 'ember') p.vy -= 14 * dt;
        if (p.vr) p.rot += p.vr * dt * (1 - drag * 0.1);
        ps[j++] = p;
      }
      ps.length = j;
      for (const list of [game.tracers, game.beams, game.bolts, game.rings, game.banners]) {
        let k = 0;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          e.life -= dt;
          if (e.life > 0) list[k++] = e;
        }
        list.length = k;
      }
      game.shake = Math.max(0, game.shake - dt * 18);
      game.hurt = Math.max(0, game.hurt - dt * 1.2);
      game.blast = Math.max(0, game.blast - dt * 2.5);
      // Spores drifting up out of each breach.
      for (const sp of game.map.spawns) if (Math.random() < dt * 4) particle(sp.mx + rand(-12, 12), sp.my + rand(-24, 24), rand(-8, 8), rand(-20, -6), rand(1.2, 2.2), 'ember', rand(0.8, 1.4), '#9be03c');
    }

    // ================================================================ step
    function step() {
      const dt = DT;
      game.time += dt;
      game.pendingClear = [];
      // Spawn.
      while (game.queue.length && game.queue[0].at <= game.time) {
        const e = game.queue.shift();
        spawnMob(e.type, e.wave, e.sp);
      }
      moveMobs(dt);
      rebuildHash();
      for (const t of game.towers) towerStep(t, dt);
      // Mortar shells.
      const shells = game.shells;
      let k = 0;
      for (const sh of shells) {
        sh.t += dt;
        if (sh.t >= sh.T) explode(sh);
        else shells[k++] = sh;
      }
      shells.length = k;
      // Napalm.
      k = 0;
      for (const p of game.patches) {
        p.life -= dt;
        if (p.life <= 0) continue;
        game.patches[k++] = p;
        if ((p.tick -= dt) > 0) continue;
        p.tick = 0.1;
        for (const m of query(p.x, p.y, p.r, false)) {
          m.burnT = Math.max(m.burnT, 1);
          if (p.dps >= m.burnDps) {
            m.burnDps = p.dps;
            m.burnSrc = p.src;
          }
        }
        if (Math.random() < 0.6) spark(p.x + rand(-p.r, p.r) * 0.7, p.y + rand(-p.r, p.r) * 0.7, 'fire');
      }
      game.patches.length = k;
      // Remove the dead.
      const mobs = game.mobs;
      k = 0;
      for (const m of mobs) if (!m.dead) mobs[k++] = m;
      mobs.length = k;
      updateEffects(dt);
      if (game.losing) return finish(false);
      for (const n of game.pendingClear) if (state !== 'over' && game.waveLeft[n] !== undefined && game.waveLeft[n] <= 0) waveCleared(n);
      if (state !== 'play') return;
      // Auto-send: once the field is clear, the next wave goes after a short breather.
      if (fieldClear()) {
        game.breakT += dt;
        if ((prefs.auto || game.botOn) && game.breakT > (game.botOn ? 0.5 : 3) && canSend()) sendWave();
      }
      if (game.botOn) botAct(dt);
    }

    // ================================================================ render
    let baseS = 1;
    let baseX = 0;
    let baseY = 0;
    function resetTransform() {
      g.setTransform(baseS, 0, 0, baseS, baseX, baseY);
    }
    function drawSprite(img, x, y, a, size) {
      const c = Math.cos(a) * baseS;
      const s = Math.sin(a) * baseS;
      g.setTransform(c, s, -s, c, baseX + x * baseS, baseY + y * baseS);
      g.drawImage(img, -size / 2, -size / 2, size, size);
    }

    function drawMob(m) {
      const sp = sprites[m.type];
      const frame = Math.floor(m.phase * 4) & 3;
      if (relief) {
        // A long shadow away from the low sun, and its warm light along the near edge.
        const off = Math.max(-m.x, -m.y, m.x - W, m.y - H);
        if (off > 0) g.globalAlpha = clamp(1 - off / 44, 0, 1);
        const a0 = g.globalAlpha;
        const r = m.M.r;
        if (!m.air) {
          g.globalAlpha = a0 * 0.42;
          drawSprite(sp.dark[frame], m.x + r * 0.55 + 1, m.y + r * 0.4 + 0.8, m.a, sp.size * 1.06);
        }
        g.globalAlpha = a0 * 0.95;
        const e = r < 5 ? 0.55 : 0.95;
        drawSprite(sp.rim[frame], m.x - e, m.y - e * 0.85, m.a, sp.size);
        g.globalAlpha = a0;
        drawSprite(sp.body[frame], m.x, m.y, m.a, sp.size);
        g.globalAlpha = 1;
        return;
      }
      drawSprite(sp.frames[frame], m.x, m.y, m.a, sp.size);
    }

    /** The hold's Command Core, seen from above: an armoured housing round a cyan heart, amber lamps, an aerial. */
    function drawBase(map) {
      const { x, y } = map.base;
      const frac = game ? clamp(game.hp / game.maxHp, 0, 1) : 1;
      const t = game ? game.time : 0;
      const flicker = frac < 0.35 ? (Math.sin(t * 23) > 0.2 ? 1 : 0.35) : 1;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      g.save();
      g.translate(x, y);
      const oct = (r) => {
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
      };
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.save();
      g.translate(3, 5);
      oct(30);
      g.fill();
      g.restore();
      g.fillStyle = '#10141a';
      oct(30);
      g.fill();
      g.strokeStyle = '#3f4a58';
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = '#262d37';
      oct(25);
      g.fill();
      g.strokeStyle = '#46505e';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#343b46';
      g.beginPath();
      g.moveTo(-22, -10);
      g.lineTo(-10, -22);
      g.lineTo(10, -22);
      g.lineTo(4, -17);
      g.lineTo(-6, -17);
      g.lineTo(-17, -6);
      g.closePath();
      g.fill();
      // Vents round the housing.
      g.fillStyle = '#0a0c10';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.save();
        g.rotate(a);
        g.fillRect(19, -2.5, 4, 5);
        g.restore();
      }
      // The heart: a ring of cyan round a deep well.
      const acc = '#46e8ff';
      glow(g, 0, 0, 46, acc, (0.3 + 0.3 * pulse) * flicker * (0.4 + 0.6 * frac));
      g.fillStyle = '#061317';
      g.beginPath();
      g.arc(0, 0, 13, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = acc;
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = hexA(acc, (0.35 + 0.5 * pulse) * flicker);
      g.beginPath();
      g.arc(0, 0, 7.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#e8fdff';
      g.beginPath();
      g.arc(-2, -2, 2, 0, Math.PI * 2);
      g.fill();
      // Amber lamps on the rim, one dimmed.
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const on = i === 4 ? 0.35 : 1;
        const lx = Math.cos(a) * 26.5;
        const ly = Math.sin(a) * 26.5;
        g.fillStyle = '#ffcf7a';
        g.globalAlpha = on;
        g.fillRect(lx - 1.3, ly - 1.3, 2.6, 2.6);
        g.globalAlpha = 1;
        glow(g, lx, ly, 8, '#ffb547', 0.6 * on * flicker);
      }
      // Aerial and a light that blinks faster as the core weakens.
      g.strokeStyle = '#5b6573';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(12, -12);
      g.lineTo(22, -26);
      g.stroke();
      const blink = Math.sin(t * (frac < 0.35 ? 14 : 3)) > 0.2;
      if (blink) {
        g.fillStyle = '#ff3b3b';
        g.fillRect(20.5, -27.5, 3, 3);
        glow(g, 22, -26, 12, '#ff3b3b', 0.8);
      }
      // Cracks as it takes damage, with sparks out of the worst.
      if (frac < 0.7) {
        g.strokeStyle = '#05070a';
        g.lineWidth = 1.3;
        const cracks = frac < 0.35 ? 6 : 3;
        for (let i = 0; i < cracks; i++) {
          const a = i * 2.3 + 0.4;
          g.beginPath();
          g.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
          g.lineTo(Math.cos(a + 0.2) * 21, Math.sin(a + 0.2) * 21);
          g.lineTo(Math.cos(a - 0.1) * 29, Math.sin(a - 0.1) * 29);
          g.stroke();
        }
        if (game && state === 'play' && Math.random() < (frac < 0.35 ? 0.25 : 0.06)) {
          const a = rand(0, Math.PI * 2);
          particle(x + Math.cos(a) * 18, y + Math.sin(a) * 18, Math.cos(a) * 90, Math.sin(a) * 90, 0.25, 'streak', 1, '#ffe0a0');
          if (frac < 0.35 && Math.random() < 0.3) smoke(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 1, 5, '30,30,32', 1.4);
        }
      }
      // Integrity ring.
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.beginPath();
      g.arc(0, 0, 36, 0, Math.PI * 2);
      g.stroke();
      const ringCol = frac > 0.5 ? acc : frac > 0.25 ? '#ffb547' : '#ff5a5a';
      g.strokeStyle = ringCol;
      g.beginPath();
      g.arc(0, 0, 36, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      g.stroke();
      g.restore();
    }

    function drawRange(x, y, r, ok, minR) {
      g.fillStyle = ok ? 'rgba(140, 233, 154, 0.1)' : 'rgba(255, 107, 107, 0.12)';
      g.strokeStyle = ok ? 'rgba(140, 233, 154, 0.7)' : 'rgba(255, 107, 107, 0.75)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (minR) {
        g.setLineDash([4, 4]);
        g.beginPath();
        g.arc(x, y, minR, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    }

    function draw() {
      view.begin();
      if (!game) return;
      const map = game.map;
      const shx = game.shake > 0 ? rand(-game.shake, game.shake) : 0;
      const shy = game.shake > 0 ? rand(-game.shake, game.shake) : 0;
      baseS = view.ratio * view.scale;
      baseX = view.ratio * view.offsetX + shx * baseS;
      baseY = view.ratio * view.offsetY + shy * baseS;
      resetTransform();
      g.save();
      g.beginPath();
      if (relief) g.rect(-view.offsetX / view.scale, -view.offsetY / view.scale, view.cssWidth / view.scale, view.cssHeight / view.scale);
      else g.rect(0, 0, W, H);
      g.clip();
      if (relief) {
        relief.ground(g, relief.map, gooCanvas, W, H, view, shx * baseS, shy * baseS);
        relief.flashes(g, relief.map, game);
      } else {
        g.drawImage(groundCanvas, 0, 0, W, H);
        g.drawImage(gooCanvas, 0, 0, W, H);
      }

      // Burning napalm.
      for (const p of game.patches) {
        const a = clamp(p.life / p.max, 0, 1);
        const gr = g.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r * 1.2);
        gr.addColorStop(0, `rgba(60, 20, 6, ${0.55 * a})`);
        gr.addColorStop(1, 'rgba(30, 10, 4, 0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(p.x, p.y, p.r * 1.2, 0, Math.PI * 2);
        g.fill();
        glow(g, p.x, p.y, p.r * 1.6, '#ff7a1a', 0.55 * a * (0.8 + 0.2 * Math.sin(game.time * 17 + p.x)));
        for (let k = 0; k < 4; k++) {
          const fx = p.x + Math.sin(k * 2.4 + p.y) * p.r * 0.6;
          const fy = p.y + Math.cos(k * 1.7 + p.x) * p.r * 0.5;
          glow(g, fx, fy, 6 + 4 * Math.abs(Math.sin(game.time * 11 + k * 3)), '#ffc04a', 0.7 * a);
        }
      }
      // Work lamps on the road and the brood's glow down in each breach.
      // (Steady lamps are baked into the ground; the odd failing one flickers.)
      for (const l of map.lamps) {
        if (l.f >= 0.15) continue;
        const fl = Math.sin(game.time * 9 + l.f * 40) > -0.3 ? 1 : 0.2;
        if (relief) {
          WorkGames.relief.flash(g, relief.map, l.x, l.y - 4, 84, '#ffa040', 0.9 * fl);
          glow(g, l.x, l.y - 15, 13, '#ffb547', 0.9 * fl);
        } else glow(g, l.x, l.y + 1, 34, '#ffb547', 0.38 * fl);
      }
      for (const sp of map.spawns) glow(g, sp.mx - (relief ? Math.cos(sp.ma) * 46 : 0), sp.my - (relief ? Math.sin(sp.ma) * 46 : 0), relief ? 90 : 52, '#8fd63a', 0.28 + 0.14 * Math.sin(game.time * 2.2 + sp.mx));

      // Build grid while placing.
      if (game.build) {
        g.strokeStyle = 'rgba(255,255,255,0.07)';
        g.lineWidth = 1;
        g.beginPath();
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) if (map.cells[r * COLS + c] === FREE && !towerAt(c, r)) g.rect(c * TILE + 1.5, r * TILE + 1.5 - (relief ? 5 : 0), TILE - 3, TILE - 3);
        }
        g.stroke();
      }

      // Ground swarm: small first so the big ones walk over them.
      const mobs = game.mobs;
      for (let pass = 0; pass < 3; pass++) {
        for (const m of mobs) {
          if (m.air) continue;
          const r = m.M.r;
          if ((pass === 0 && r >= 5) || (pass === 1 && (r < 5 || r >= 10)) || (pass === 2 && r < 10)) continue;
          drawMob(m);
        }
      }
      resetTransform();
      for (const m of mobs) {
        if (m.air) continue;
        if (m.slowT > 0) {
          g.fillStyle = 'rgba(153, 233, 242, 0.32)';
          g.beginPath();
          g.arc(m.x, m.y, m.M.r + 1.5, 0, Math.PI * 2);
          g.fill();
        }
        if (m.flash > 0 && m.M.r >= 6) {
          g.fillStyle = 'rgba(255,255,255,0.3)';
          g.beginPath();
          g.arc(m.x, m.y, m.M.r * 0.9, 0, Math.PI * 2);
          g.fill();
        }
      }

      if (relief) {
        relief.drum(g, map.base);
        g.save();
        g.translate(0, -relief.LIFT - 5);
        drawBase(map);
        g.restore();
        game.towers.sort((a, b) => a.y - b.y);
      } else drawBase(map);

      for (const t of game.towers) {
        g.save();
        if (relief) {
          relief.plinth(g, t, t.flash > 0 || Math.sin(game.time * 2 + t.x) > -0.8);
          g.translate(t.x, t.y - relief.LIFT);
          g.scale(1.08, 1.08);
          relief.rimLight(g);
        } else g.translate(t.x, t.y);
        drawTower(g, t.type, t.ang, t.level, t.spec, t.flash, game.time);
        g.restore();
      }

      // Shots.
      g.lineCap = 'round';
      g.globalCompositeOperation = 'lighter';
      for (const tr of game.tracers) {
        const a = clamp(tr.life / 0.06, 0, 1);
        g.strokeStyle = `rgba(255, 170, 70, ${a * 0.35})`;
        g.lineWidth = tr.w + 2.5;
        g.beginPath();
        g.moveTo(tr.x0, tr.y0 - (relief ? relief.LIFT : 0));
        g.lineTo(tr.x1, tr.y1);
        g.stroke();
        g.strokeStyle = `rgba(255, 240, 190, ${a * 0.95})`;
        g.lineWidth = tr.w;
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      g.globalCompositeOperation = 'lighter';
      for (const b of game.beams) {
        const a = clamp(b.life / b.max, 0, 1);
        g.strokeStyle = `rgba(116, 192, 252, ${0.35 * a})`;
        g.lineWidth = b.w * 3 * a + 1;
        g.beginPath();
        g.moveTo(b.x0, b.y0 - (relief ? relief.LIFT : 0));
        g.lineTo(b.x1, b.y1);
        g.stroke();
        g.strokeStyle = `rgba(231, 245, 255, ${a})`;
        g.lineWidth = b.w * a + 0.5;
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      for (const bolt of game.bolts) {
        const a = clamp(bolt.life / bolt.max, 0, 1);
        g.strokeStyle = bolt.color;
        g.globalAlpha = a;
        g.lineWidth = 2.2;
        g.beginPath();
        bolt.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
        g.globalAlpha = a * 0.35;
        g.lineWidth = 6;
        g.stroke();
        g.globalAlpha = 1;
        const end = bolt.pts[bolt.pts.length - 1];
        glow(g, end[0], end[1], 22, bolt.color, a);
        glow(g, bolt.pts[0][0], bolt.pts[0][1], 18, bolt.color, a * 0.8);
      }
      for (const sh of game.shells) {
        const f = clamp(sh.t / sh.T, 0, 1);
        const x = lerp(sh.x0, sh.x1, f);
        const y = lerp(sh.y0, sh.y1, f);
        const hgt = Math.sin(f * Math.PI) * (sh.bomblet ? 14 : 30 + Math.hypot(sh.x1 - sh.x0, sh.y1 - sh.y0) * 0.18);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.beginPath();
        g.ellipse(x, y, 3, 2, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = sh.big ? '#495057' : '#343a40';
        g.beginPath();
        g.arc(x, y - hgt, sh.big ? 4.5 : sh.bomblet ? 2 : 3, 0, Math.PI * 2);
        g.fill();
        glow(g, x, y - hgt, sh.big ? 9 : 6, '#ff8a3a', 0.6);
      }
      for (const rg of game.rings) {
        const f = 1 - clamp(rg.life / rg.max, 0, 1);
        g.strokeStyle = rg.color;
        g.globalAlpha = 1 - f;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(rg.x, rg.y, lerp(rg.r0, rg.r1, f), 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;

      // Fliers, with shadows.
      for (const m of mobs) {
        if (!m.air) continue;
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.beginPath();
        g.ellipse(m.x + 7, m.y + 11, m.M.r * 1.4, m.M.r * 0.8, 0, 0, Math.PI * 2);
        g.fill();
      }
      for (const m of mobs) if (m.air) drawMob(m);
      resetTransform();

      // Particles: solid ones first, then everything that gives off light.
      for (const p of game.particles) {
        const f = p.life / p.max;
        const k = p.kind;
        if (k === 'smoke') {
          g.globalAlpha = Math.min(1, f * 1.5) * 0.32;
          g.fillStyle = `rgb(${p.color})`;
          g.beginPath();
          g.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          g.fill();
        } else if (k === 'chunk' || k === 'casing') {
          g.globalAlpha = Math.min(1, f * 2.5);
          g.save();
          g.translate(p.x, p.y);
          g.rotate(p.rot);
          g.fillStyle = 'rgba(0,0,0,0.4)';
          if (k === 'casing') {
            g.fillRect(-1.4, -0.3, 3, 1.4);
            g.fillStyle = p.color;
            g.fillRect(-1.6, -0.7, 3.2, 1.4);
          } else {
            g.fillRect(-p.size / 2 + 0.8, -p.size * 0.3 + 1, p.size, p.size * 0.6);
            g.fillStyle = p.color;
            g.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
          }
          g.restore();
        } else if (k === 'dot') {
          g.fillStyle = p.color;
          g.globalAlpha = Math.min(1, f * 1.8);
          g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
      }
      g.globalAlpha = 1;
      for (const p of game.particles) {
        const f = p.life / p.max;
        const k = p.kind;
        if (k === 'flame') {
          const s = p.size * (1.6 - f * 0.7);
          glow(g, p.x, p.y, s * 2.2, f > 0.6 ? '#ffd27a' : f > 0.3 ? '#ff8a2a' : '#c8400a', Math.min(1, f * 1.6) * 0.8);
          if (f > 0.45) {
            g.fillStyle = 'rgba(255,245,210,0.75)';
            g.fillRect(p.x - s * 0.25, p.y - s * 0.25, s * 0.5, s * 0.5);
          }
        } else if (k === 'ember') {
          glow(g, p.x, p.y, p.size * 3.5, p.color, f);
          g.fillStyle = '#fff2c0';
          g.globalAlpha = f;
          g.fillRect(p.x - 0.6, p.y - 0.6, 1.2, 1.2);
          g.globalAlpha = 1;
        } else if (k === 'flash') glow(g, p.x, p.y, p.size * (1.25 - f * 0.25), p.color, f);
        else if (k === 'streak') {
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = p.color;
          g.globalAlpha = Math.min(1, f * 2);
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
          g.stroke();
          g.globalAlpha = 1;
          g.globalCompositeOperation = 'source-over';
        }
      }

      // Health bars on the big ones.
      for (const m of mobs) {
        if (m.maxHp < 150 || m.hp >= m.maxHp || m.M.boss) continue;
        const w = Math.max(14, m.M.r * 2);
        const y = m.y - m.M.r - 6;
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(m.x - w / 2 - 1, y - 1, w + 2, 4);
        g.fillStyle = m.M.armor >= 5 ? '#ffd43b' : '#ff8787';
        g.fillRect(m.x - w / 2, y, w * clamp(m.hp / m.maxHp, 0, 1), 2);
      }

      // Selection and placement.
      const sel = game.selected;
      if (sel) {
        const s = towerStats(sel);
        drawRange(sel.x, sel.y, s.range, true, s.min);
        g.strokeStyle = '#ffd43b';
        g.lineWidth = 2;
        g.strokeRect(sel.x - 15, sel.y - 15 - (relief ? relief.LIFT : 0), 30, 30);
      }
      if (game.build && game.hover) {
        const c = Math.floor(game.hover.x / TILE);
        const r = Math.floor(game.hover.y / TILE);
        if (c >= 0 && r >= 0 && c < COLS && r < ROWS) {
          const ok = canBuildAt(c, r) && game.cash >= cost(game.build);
          const T = TOWERS[game.build];
          const x = (c + 0.5) * TILE;
          const y = (r + 0.5) * TILE;
          const s = T.lv[0];
          drawRange(x, y, s.range * game.mods.range[game.build], ok, s.min);
          g.globalAlpha = 0.65;
          g.save();
          g.translate(x, y - (relief ? relief.LIFT : 0));
          drawTower(g, game.build, -Math.PI / 2, 1, null, 0, game.time);
          g.restore();
          g.globalAlpha = 1;
        }
      }
      if (relief) relief.over(g, relief.map, W, H, game.time, map.base);
      // Drifting ash over the field (the smog and vignette are baked into the ground).
      for (const p of ash) {
        p.y += (p.ember ? -0.25 : 0.18) * p.v;
        p.x += 0.12 * p.v + Math.sin(p.y * 0.02 + p.v * 7) * 0.15;
        if (p.y > H + 4) p.y -= H + 8;
        if (p.y < -4) p.y += H + 8;
        if (p.x > W + 4) p.x -= W + 8;
        if (p.ember) glow(g, p.x, p.y, 4, '#ff8a3a', p.a * 2);
        else {
          g.fillStyle = `rgba(200,180,170,${p.a})`;
          g.fillRect(p.x, p.y, p.s, p.s);
        }
      }
      if (game.blast > 0.01) {
        g.fillStyle = `rgba(255,240,215,${0.35 * game.blast})`;
        g.fillRect(relief ? -400 : 0, relief ? -100 : 0, relief ? W + 800 : W, relief ? H + 300 : H);
      }
      g.restore(); // clip

      // Boss bar.
      const titans = mobs.filter((m) => m.M.boss);
      titans.forEach((m, i) => {
        const w = 360;
        const x = W / 2 - w / 2;
        const y = 14 + i * 22;
        g.fillStyle = 'rgba(8, 10, 14, 0.9)';
        g.fillRect(x - 4, y - 4, w + 8, 18);
        g.strokeStyle = 'rgba(143, 214, 58, 0.45)';
        g.lineWidth = 1;
        g.strokeRect(x - 3.5, y - 3.5, w + 7, 17);
        g.fillStyle = '#2a1430';
        g.fillRect(x, y, w, 10);
        const k = clamp(m.hp / m.maxHp, 0, 1);
        g.fillStyle = '#8fd63a';
        g.fillRect(x, y, w * k, 10);
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.fillRect(x, y, w * k, 3);
        glow(g, x + w * k, y + 5, 14, '#8fd63a', 0.6);
        g.fillStyle = '#f8f9fa';
        g.font = '700 10px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(`H I V E   T I T A N    ${Math.ceil(m.hp)}`, W / 2, y + 5);
      });

      // Banners.
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let smallY = 70 + titans.length * 22;
      for (const b of game.banners) {
        const f = b.life / b.max;
        const a = Math.min(1, f * 4, (1 - f) * 8 + 0.2);
        if (b.small) {
          g.globalAlpha = Math.min(1, f * 3);
          g.font = '600 15px system-ui, sans-serif';
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(0,0,0,0.65)';
          g.strokeText(b.text, W / 2, smallY - (1 - f) * 10);
          g.fillStyle = b.color;
          g.fillText(b.text, W / 2, smallY - (1 - f) * 10);
          smallY += 24;
        } else {
          g.globalAlpha = a;
          g.font = '800 40px system-ui, sans-serif';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(0,0,0,0.6)';
          g.strokeText(b.text, W / 2, H * 0.32);
          g.fillStyle = b.boss ? '#c0eb75' : '#f8f9fa';
          g.fillText(b.text, W / 2, H * 0.32);
          if (b.sub) {
            g.font = '600 16px system-ui, sans-serif';
            g.lineWidth = 4;
            g.strokeText(b.sub, W / 2, H * 0.32 + 36);
            g.fillStyle = '#dee2e6';
            g.fillText(b.sub, W / 2, H * 0.32 + 36);
          }
        }
      }
      g.globalAlpha = 1;

      // Getting hit.
      if (game.hurt > 0.01) {
        const gr = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
        gr.addColorStop(0, 'rgba(255, 40, 40, 0)');
        gr.addColorStop(1, `rgba(255, 40, 40, ${0.45 * game.hurt})`);
        g.fillStyle = gr;
        g.fillRect(0, 0, W, H);
      }
    }

    // ================================================================ in-battle UI
    const noFocus = (e) => e.preventDefault(); // mouse clicks shouldn't leave focus on bar buttons (Space sends waves)
    const towerBtns = {};
    const towerRow = h('div', { class: 'sb-towers' });
    for (const type of TOWER_IDS) {
      const T = TOWERS[type];
      const icon = h('canvas', { class: 'sb-ticon', width: 72, height: 72 });
      const ic = icon.getContext('2d');
      ic.translate(36, 38);
      ic.scale(2.1, 2.1);
      drawTower(ic, type, -Math.PI / 4, 1, null, 0, 0);
      const price = h('span', { class: 'sb-tcost' }, `$${T.cost}`);
      const btn = h(
        'button',
        { class: 'sb-tbtn', type: 'button', title: `${T.name} (${T.hot})${T.air ? '' : ', ground only'}: ${T.text}`, onmousedown: noFocus, onclick: () => toggleBuild(type) },
        icon,
        h('span', { class: 'sb-tname' }, T.name),
        price,
        h('kbd', { class: 'sb-key' }, T.hot),
      );
      towerBtns[type] = { btn, price };
      towerRow.append(btn);
    }
    const nextEl = h('div', { class: 'sb-next' });
    const sendBtn = h('button', { class: 'btn btn--primary sb-send', type: 'button', title: 'Send the next wave (Space)', onmousedown: noFocus, onclick: () => sendWave() }, 'Send wave');
    const speedBtn = h('button', { class: 'sb-small', type: 'button', title: 'Game speed (F)', onmousedown: noFocus, onclick: () => cycleSpeed() }, '1×');
    const autoBtn = h('button', { class: 'sb-small', type: 'button', title: 'Send each wave automatically once the field is clear', onmousedown: noFocus, onclick: () => toggleAuto() }, 'Auto');
    const pauseBtn = h('button', { class: 'sb-small', type: 'button', title: 'Pause (P)', onmousedown: noFocus, onclick: () => pause() }, 'Pause');
    const bar = h(
      'div',
      { class: 'sb-bar', hidden: true },
      towerRow,
      h('div', { class: 'sb-ctrl' }, nextEl, h('div', { class: 'sb-ctrl__row' }, sendBtn, speedBtn, autoBtn, pauseBtn)),
    );
    const info = h('div', { class: 'sb-info', hidden: true });
    root.append(info, bar);

    function fmtRate(v) {
      return v >= 1 ? `${+v.toFixed(1)}/s` : `every ${+(1 / v).toFixed(1)} s`;
    }
    function statLines(t) {
      const s = towerStats(t);
      const lines = [['Range', Math.round(s.range)]];
      if (t.type === 'gun') {
        lines.push(['Damage', `${+s.dmg.toFixed(1)} × ${fmtRate(s.rate)}`]);
        if (s.pierce) lines.push(['Pierce', `${s.pierce} mobs, half armour`]);
      } else if (t.type === 'flame') {
        lines.push(['Damage', `${+(s.dmg * 10).toFixed(0)}/s in the cone`], ['Burn', `${+s.burn.toFixed(0)}/s for 2 s`]);
        if (s.napalm) lines.push(['Napalm', 'burning patches']);
      } else if (t.type === 'mortar') {
        lines.push(['Damage', `${Math.round(s.dmg)}, ${fmtRate(s.rate)}`], ['Blast', `${Math.round(s.splash)} radius`]);
        if (s.cluster) lines.push(['Cluster', `${s.cluster} bomblets`]);
      } else if (t.type === 'rail') {
        lines.push(['Damage', `${Math.round(s.dmg)}, ${fmtRate(s.rate)}`], ['Pierce', 'every mob in line']);
        if (s.beams) lines.push(['Beams', s.beams]);
      } else if (t.type === 'arc') {
        lines.push(['Damage', `${Math.round(s.dmg)}, ${fmtRate(s.rate)}`], ['Jumps', s.chains]);
        if (s.stun) lines.push(['Stun', `${s.stun} s`]);
      } else if (t.type === 'cryo') {
        lines.push(['Slow', `${Math.round(s.slow * 100)}% for ${s.dur} s`]);
        if (s.brittle) lines.push(['Brittle', `+${Math.round(s.brittle * 100)}% damage taken`]);
      }
      return lines;
    }

    let infoKey = '';
    let dealtEl = null;
    const infoBtns = [];
    function renderInfo() {
      const t = game && game.selected;
      if (!t || state === 'menu') {
        info.hidden = true;
        infoKey = '';
        return;
      }
      const key = `${game.towers.indexOf(t)}|${t.type}|${t.level}|${t.spec}|${t.mode}|${[...game.unlocked].join()}|${Math.round(game.mods.discount * 100)}`;
      info.hidden = false;
      info.classList.toggle('is-right', t.x < W * 0.45);
      if (key === infoKey) return;
      infoKey = key;
      const T = TOWERS[t.type];
      const up = nextUpgrade(t);
      infoBtns.length = 0;
      const actions = [];
      if (up && !up.spec) {
        const b = h('button', { class: 'btn btn--primary sb-act', type: 'button', onmousedown: noFocus, onclick: () => upgradeTower(t) }, `Upgrade to level ${t.level + 1} · $${up.cost}`);
        infoBtns.push([b, up.cost]);
        actions.push(b);
      } else if (up && up.spec) {
        T.specs.forEach((sp, i) => {
          const b = h(
            'button',
            { class: 'sb-spec', type: 'button', onmousedown: noFocus, onclick: () => upgradeTower(t, i) },
            h('strong', {}, `${sp.name} · $${up.cost}`),
            h('span', {}, sp.text),
          );
          infoBtns.push([b, up.cost]);
          actions.push(b);
        });
      } else {
        actions.push(h('p', { class: 'sb-maxed' }, 'Fully upgraded'));
      }
      dealtEl = h('dd', {}, '0');
      info.replaceChildren(
        h(
          'div',
          { class: 'sb-info__head' },
          h('strong', {}, T.name),
          h('span', {}, t.spec != null ? T.specs[t.spec].name : `Level ${t.level}`),
          h('button', { class: 'sb-x', type: 'button', 'aria-label': 'Close', onmousedown: noFocus, onclick: () => select(null) }, '×'),
        ),
        h(
          'dl',
          { class: 'sb-stats' },
          statLines(t).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(v)))),
          h('div', {}, h('dt', {}, 'Damage dealt'), dealtEl),
        ),
        ...actions,
        h(
          'div',
          { class: 'sb-info__row' },
          t.type === 'cryo' ? null : h('button', { class: 'sb-small', type: 'button', title: 'Targeting (T)', onmousedown: noFocus, onclick: () => cycleTarget(t) }, `Target: ${TARGET_LABELS[t.mode]}`),
          h('button', { class: 'sb-small sb-sell', type: 'button', title: 'Sell (Delete)', onmousedown: noFocus, onclick: () => sellTower(t) }, `Sell +$${Math.round(t.spent * SELL_BACK)}`),
        ),
      );
    }

    const ui = {
      /** Rebuild anything that depends on what's unlocked or selected. */
      refresh() {
        if (!game) return;
        for (const type of TOWER_IDS) {
          const { btn, price } = towerBtns[type];
          const locked = !game.unlocked.has(type);
          btn.disabled = locked;
          btn.classList.toggle('is-locked', locked);
          btn.classList.toggle('is-active', game.build === type);
          price.textContent = locked ? 'Locked' : `$${cost(type)}`;
        }
        renderInfo();
        ui.tick();
      },
      /** Cheap per-frame-ish updates: cash, affordability, the send button. */
      tick() {
        if (!game) return;
        hud.set('cash', `$${Math.floor(game.cash)}`);
        hud.set('base', Math.ceil(game.hp));
        hud.set('wave', game.totalWaves === Infinity ? game.wave : `${game.wave}/${game.totalWaves}`);
        for (const type of TOWER_IDS) towerBtns[type].btn.classList.toggle('is-poor', game.cash < cost(type));
        for (const [b, c] of infoBtns) b.disabled = game.cash < c;
        if (dealtEl && game.selected) dealtEl.textContent = Math.round(game.selected.dealt).toLocaleString();
        let label;
        if (game.wave >= game.totalWaves) label = game.mobs.length ? 'Final wave' : 'Last wave';
        else if (!allSpawned()) label = `Wave ${game.wave} incoming`;
        else if (game.mobs.length) label = `Send early +$${earlyBonus()}`;
        else label = `Send wave ${game.wave + 1}`;
        if (sendBtn.textContent !== label) sendBtn.textContent = label;
        sendBtn.disabled = !canSend() || state !== 'play';
        const nextText = game.next ? `Next: ${waveSummary(game.next).join(' · ')}` : 'No more waves after this';
        if (nextEl.textContent !== nextText) nextEl.textContent = nextText;
        speedBtn.textContent = `${prefs.speed}×`;
        autoBtn.setAttribute('aria-pressed', String(!!prefs.auto));
        autoBtn.textContent = prefs.auto ? 'Auto: on' : 'Auto: off';
      },
    };

    function toggleBuild(type) {
      if (!game || state !== 'play' || !game.unlocked.has(type)) return;
      game.build = game.build === type ? null : type;
      if (game.build) game.selected = null;
      ui.refresh();
    }
    function select(t) {
      game.selected = t;
      game.build = null;
      ui.refresh();
    }
    function cycleTarget(t) {
      if (!t || t.type === 'cryo') return;
      t.mode = TARGET_MODES[(TARGET_MODES.indexOf(t.mode) + 1) % TARGET_MODES.length];
      t.target = null;
      ui.refresh();
    }
    function cycleSpeed() {
      prefs.speed = prefs.speed >= 3 ? 1 : prefs.speed + 1;
      savePrefs();
      ui.tick();
    }
    function toggleAuto() {
      prefs.auto = !prefs.auto;
      savePrefs();
      ui.tick();
    }

    // ================================================================ input
    view.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    view.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (game) game.hover = view.toWorld(e.clientX, e.clientY);
      },
      { signal },
    );
    view.canvas.addEventListener(
      'pointerleave',
      () => {
        if (game) game.hover = null;
      },
      { signal },
    );
    view.canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!game || state !== 'play') return;
        const p = view.toWorld(e.clientX, e.clientY);
        game.hover = p;
        if (e.button === 2) {
          select(null);
          return;
        }
        if (e.button !== 0) return;
        const c = Math.floor(p.x / TILE);
        const r = Math.floor(p.y / TILE);
        const existing = c >= 0 && r >= 0 && c < COLS && r < ROWS ? towerAt(c, r) : null;
        if (game.build) {
          const type = game.build;
          if (placeTower(type, c, r)) {
            if (game.cash < cost(type)) game.build = null;
            ui.refresh();
          } else if (existing) select(existing);
          else if (canBuildAt(c, r) && game.cash < cost(type)) kit.toast(root, 'Not enough cash');
          return;
        }
        select(existing);
      },
      { signal },
    );

    kit.keyboard(signal, (e) => {
      if (!game || state === 'menu' || e.repeat) return;
      if (state === 'draft') {
        const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
        if (i >= 0) pickCard(i);
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (state === 'paused') resume();
        else if (state === 'play' && e.code === 'Escape' && (game.build || game.selected)) select(null);
        else if (state === 'play') pause();
        return;
      }
      if (state !== 'play') return;
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].indexOf(e.code);
      if (idx >= 0) return toggleBuild(TOWER_IDS[idx]);
      const t = game.selected;
      if (e.code === 'Space' || e.code === 'KeyN') sendWave();
      else if (e.code === 'KeyF') cycleSpeed();
      else if (e.code === 'KeyU' && t) {
        const up = nextUpgrade(t);
        if (up && up.spec) kit.toast(root, 'Pick a specialisation in the panel');
        else if (up && game.cash < up.cost) kit.toast(root, 'Not enough cash');
        else upgradeTower(t);
      } else if (e.code === 'KeyT' && t) cycleTarget(t);
      else if ((e.code === 'Delete' || e.code === 'Backspace') && t) sellTower(t);
    });
    kit.onHide(signal, () => {
      if (state === 'play') pause();
    });

    // ================================================================ flow
    function showBattleUi(on) {
      hud.el.hidden = !on;
      bar.hidden = !on;
      if (!on) info.hidden = true;
    }

    function start(mode, mapIndex) {
      overlay.hide();
      menu.hidden = true;
      newGame(mode, mapIndex, mode === 'run' ? { picked: [], queued: 0 } : null);
      state = 'play';
      showBattleUi(true);
      infoKey = '';
      const def = game.map.def;
      const sub = mode === 'run' ? `Swarm Run · ${RUN_WAVES} waves` : mode === 'endless' ? 'Endless' : `${def.waves} waves`;
      game.banners.push({ text: def.name, sub: `${sub} · build, then press Space to send the first wave`, life: 4.5, max: 4.5 });
      ui.refresh();
    }

    function pause() {
      if (state !== 'play') return;
      state = 'paused';
      ui.tick();
      overlay.show({
        kicker: game.map.def.name,
        title: 'Paused',
        stats: [
          ['Wave', game.totalWaves === Infinity ? game.wave : `${game.wave} / ${game.totalWaves}`],
          ['Kills', game.stats.kills.toLocaleString()],
          ['Core', `${Math.ceil(game.hp)} / ${game.maxHp}`],
        ],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'How to play', onClick: () => showHelp(pause) },
          { label: 'Restart', onClick: () => start(game.mode, game.map.index) },
          { label: 'Quit to menu', onClick: () => showMenu(game.mode === 'run' ? 'run' : game.mode === 'endless' ? 'endless' : 'campaign') },
        ],
      });
    }
    function resume() {
      if (state !== 'paused') return;
      overlay.hide();
      state = 'play';
      ui.tick();
    }

    function showHelp(back) {
      if (state === 'play') state = 'paused';
      const li = (strong, text) => h('li', {}, h('strong', {}, strong), ' ', text);
      overlay.show({
        kicker: 'Swarmbreak',
        title: 'How to play',
        content: h(
          'div',
          { class: 'sb-help' },
          h('p', { class: 'sb-lore' }, 'The holds dug into the chasm wall have a second war on their hands. The brood lives down in the dark, and it climbs. Every rim road it comes up ends at a hold’s Command Core: keep the swarm off it.'),
          h(
            'ul',
            {},
            li('Build:', 'pick a tower below (or press 1–6), then click an open tile. Right-click or Esc stops building.'),
            li('Upgrade:', 'click a tower. U upgrades, T changes what it shoots first, Delete sells it for 70%.'),
            li('Specialise:', 'a level 3 tower can become one of two specialists.'),
            li('Waves:', 'Space sends the next wave. Sending early, while mobs are still alive, pays a bonus. F changes speed, P pauses.'),
            li('Armour:', 'each hit loses that much damage, but at least a quarter always gets through. Burning, Lancer beams and the Penetrator get past it.'),
          ),
          h(
            'ul',
            { class: 'sb-help__mobs' },
            li('Mites, Skitterlings:', 'come in hundreds. Splash and fire shred them.'),
            li('Drones, Shellbacks:', 'tougher, with armour that soaks up chaingun fire.'),
            li('Broodmothers:', 'burst into a swarm of Mites when they die.'),
            li('Brutes:', 'slow, huge and heavily armoured. Use Lancers and Mortars.'),
            li('Gliders:', 'fly straight at the core. Mortars and Flamers can’t hit them.'),
            li('Hive Titans:', 'bosses. Everything you have.'),
          ),
        ),
        buttons: [{ label: 'Back', primary: true, onClick: back }],
      });
    }

    function finish(win) {
      if (state === 'over') return;
      state = 'over';
      game.won = win;
      game.build = null;
      game.selected = null;
      ui.refresh();
      const def = game.map.def;
      const i = game.map.index;
      const stats = [
        ['Waves cleared', game.totalWaves === Infinity ? game.cleared : `${game.cleared} / ${game.totalWaves}`],
        ['Kills', game.stats.kills.toLocaleString()],
        ['Leaked', game.stats.leaked.toLocaleString()],
        ['Core', `${Math.ceil(game.hp)} / ${game.maxHp}`],
      ];
      const toMenu = { label: 'Menu', onClick: () => showMenu(game.mode === 'run' ? 'run' : game.mode) };
      if (game.mode === 'campaign') {
        const stars = win ? (game.hp >= 90 ? 3 : game.hp >= 50 ? 2 : 1) : 0;
        const prev = progress.stars[i] || 0;
        if (stars > prev) {
          progress.stars[i] = stars;
          saveProgress();
        }
        const nextMap = i + 1 < MAPS.length ? i + 1 : null;
        overlay.show({
          kicker: def.name,
          title: win ? 'Line held' : 'Overrun',
          text: win ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}${stars > prev ? ' (new best)' : ''}${nextMap != null && prev === 0 ? ` · ${MAPS[nextMap].name} unlocked` : ''}` : 'The swarm broke through. Try covering the route earlier, and mix splash with armour-piercing towers.',
          stats,
          buttons: win
            ? [nextMap != null ? { label: `Next: ${MAPS[nextMap].name}`, primary: true, onClick: () => start('campaign', nextMap) } : null, { label: 'Replay', primary: nextMap == null, onClick: () => start('campaign', i) }, toMenu].filter(Boolean)
            : [{ label: 'Retry', primary: true, onClick: () => start('campaign', i) }, toMenu],
        });
      } else if (game.mode === 'endless') {
        const prev = progress.best[i] || 0;
        if (game.cleared > prev) {
          progress.best[i] = game.cleared;
          saveProgress();
        }
        overlay.show({
          kicker: `${def.name} · Endless`,
          title: `Survived ${game.cleared} wave${game.cleared === 1 ? '' : 's'}`,
          text: game.cleared > prev ? 'New best on this map.' : `Best on this map: ${prev} waves.`,
          stats,
          buttons: [{ label: 'Again', primary: true, onClick: () => start('endless', i) }, toMenu],
        });
      } else {
        const samples = 2 * game.cleared + (win ? 20 : 0) + 10 * game.bossesKilled;
        meta.samples += samples;
        meta.runs++;
        if (win) meta.wins++;
        meta.bestRun = Math.max(meta.bestRun, game.cleared);
        saveMeta();
        overlay.show({
          kicker: `Swarm Run · ${def.name}`,
          title: win ? 'Run complete' : 'Run over',
          text: `+${samples} gene samples (you have ${meta.samples}). Spend them in the Lab.`,
          stats: [...stats, ['Cards', game.run.picked.length]],
          buttons: [{ label: 'New run', primary: true, onClick: startRun }, { label: 'Lab', onClick: () => showMenu('run') }, toMenu],
        });
      }
    }

    // ================================================================ Swarm Run drafts
    function rollCards() {
      const n = 3 + (perkLevel('choice') ? 1 : 0);
      const unlocks = TOWER_IDS.filter((t) => !game.unlocked.has(t)).map((t) => ({
        id: `unlock:${t}`,
        title: `Unlock ${TOWERS[t].name}`,
        text: TOWERS[t].text,
        unlock: t,
        apply: (gm) => gm.unlocked.add(t),
      }));
      const offer = [];
      // Most drafts offer one new tower while any are still locked.
      if (unlocks.length) offer.push(kit.shuffle(unlocks.slice())[0]);
      const rest = kit.shuffle([...CARDS.filter((c) => !c.tower || game.unlocked.has(c.tower)), ...unlocks.filter((u) => u !== offer[0])]);
      while (offer.length < n && rest.length) offer.push(rest.shift());
      return kit.shuffle(offer);
    }
    function openDraft() {
      if (state === 'draft') {
        game.run.queued++;
        return;
      }
      state = 'draft';
      game.build = null;
      game.run.offer = rollCards();
      showDraft();
      ui.tick();
    }
    function showDraft() {
      const cards = h(
        'div',
        { class: 'sb-cards' },
        game.run.offer.map((card, i) =>
          h('button', { class: `sb-card${card.unlock ? ' is-unlock' : ''}`, type: 'button', onclick: () => pickCard(i) }, h('kbd', { class: 'sb-key' }, String(i + 1)), h('strong', {}, card.title), h('span', {}, card.text)),
        ),
      );
      overlay.show({
        kicker: `Wave ${game.cleared} cleared`,
        title: 'Requisition',
        text: 'Pick one card. It lasts for the rest of the run.',
        content: cards,
        buttons:
          game.run.rerolls > 0
            ? [
                {
                  label: `Reroll (${game.run.rerolls} left)`,
                  onClick: () => {
                    game.run.rerolls--;
                    game.run.offer = rollCards();
                    showDraft();
                  },
                },
              ]
            : [],
      });
    }
    function pickCard(i) {
      if (state !== 'draft') return false;
      const card = game.run.offer[i];
      if (!card) return false;
      card.apply(game);
      game.run.picked.push(card.id);
      overlay.hide();
      state = 'play';
      infoKey = '';
      if (game.run.queued > 0) {
        game.run.queued--;
        openDraft();
      }
      ui.refresh();
      return true;
    }
    function startRun() {
      start('run', Math.floor(Math.random() * MAPS.length));
    }

    // ================================================================ menus
    const menu = h('div', { class: 'sb-menu' });
    root.append(menu);
    const thumbs = [];
    function thumb(i) {
      if (!thumbs[i]) {
        const cv = h('canvas', { class: 'sb-thumb', width: 256, height: 144 });
        drawGround(cv.getContext('2d'), buildMap(i), 0.25);
        thumbs[i] = cv;
      }
      return thumbs[i];
    }
    const totalStars = () => MAPS.reduce((n, _, i) => n + (progress.stars[i] || 0), 0);

    function showMenu(screen = 'home') {
      state = 'menu';
      overlay.hide();
      showBattleUi(false);
      if (game) {
        game.build = null;
        game.selected = null;
      }
      menu.hidden = false;
      menu.scrollTop = 0;
      if (screen === 'campaign' || screen === 'endless') menu.replaceChildren(mapsScreen(screen));
      else if (screen === 'run') menu.replaceChildren(runScreen());
      else menu.replaceChildren(homeScreen());
      const focus = menu.querySelector('.sb-mode, .sb-map:not([disabled]), .btn--primary');
      if (focus) focus.focus({ preventScroll: true });
    }

    function homeScreen() {
      const mode = (id, title, text, extra) =>
        h('button', { class: `sb-mode sb-mode--${id}`, type: 'button', onclick: () => showMenu(id) }, h('strong', {}, title), h('span', {}, text), h('em', {}, extra));
      const endlessBest = Math.max(0, ...MAPS.map((_, i) => progress.best[i] || 0));
      return h(
        'div',
        { class: 'sb-home' },
        h('p', { class: 'sb-kicker' }, 'Brinkhold · Rim defence'),
        h('h1', { class: 'sb-logo' }, 'SWARM', h('span', {}, 'BREAK')),
        h('p', { class: 'sb-tag' }, 'The brood is climbing out of the chasm in its hundreds. Line the rim road to your hold’s Command Core with guns, flamers and mortars, and grind the swarm into goo.'),
        h(
          'div',
          { class: 'sb-modes' },
          mode('campaign', 'Campaign', 'Eight maps with fixed waves. Clear one to unlock the next.', `★ ${totalStars()} / ${MAPS.length * 3}`),
          mode('endless', 'Endless', 'Waves that never stop on any map you’ve unlocked.', endlessBest ? `Best: ${endlessBest} waves` : 'No record yet'),
          mode('run', 'Swarm Run', `${RUN_WAVES} waves on a random map. Draft a card every ${DRAFT_EVERY} waves. Spend gene samples in the Lab.`, `${meta.samples} samples · ${meta.wins} win${meta.wins === 1 ? '' : 's'}`),
        ),
        h(
          'div',
          { class: 'sb-foot' },
          h('button', { class: 'btn btn--secondary', type: 'button', onclick: () => showHelp(() => showMenu('home')) }, 'How to play'),
          h('button', { class: 'btn btn--secondary', type: 'button', onclick: () => exit() }, 'Back to games'),
        ),
      );
    }

    function menuHead(title, sub) {
      return h(
        'div',
        { class: 'sb-head' },
        h('button', { class: 'btn btn--secondary', type: 'button', onclick: () => showMenu('home') }, '← Back'),
        h('div', {}, h('h2', {}, title), sub ? h('p', {}, sub) : null),
      );
    }

    function mapsScreen(mode) {
      const cards = MAPS.map((def, i) => {
        const open = mapUnlocked(i);
        const stars = progress.stars[i] || 0;
        let metaLine;
        if (!open) metaLine = `Locked: clear ${MAPS[i - 1].name} first`;
        else if (mode === 'campaign') metaLine = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · ${def.waves} waves${def.air ? ' · fliers' : ''}${def.boss ? ' · Titan' : ''}`;
        else metaLine = progress.best[i] ? `Best: ${progress.best[i]} waves` : 'No record yet';
        return h(
          'button',
          { class: 'sb-map', type: 'button', disabled: !open, onclick: () => start(mode, i) },
          cloneThumb(i),
          h('strong', {}, `${i + 1}. ${def.name}`),
          h('span', {}, def.text),
          h('em', {}, metaLine),
        );
      });
      return h(
        'div',
        { class: 'sb-screen' },
        menuHead(mode === 'campaign' ? 'Campaign' : 'Endless', mode === 'campaign' ? '3 stars: finish with 90+ core HP. 2 stars: 50+.' : 'Waves get bigger and tougher forever. A Titan joins every 10th wave.'),
        h('div', { class: 'sb-maps' }, cards),
      );
    }
    function cloneThumb(i) {
      const src = thumb(i);
      const cv = h('canvas', { class: 'sb-thumb', width: src.width, height: src.height });
      cv.getContext('2d').drawImage(src, 0, 0);
      return cv;
    }

    function runScreen() {
      const perks = PERKS.map((p) => {
        const lvl = perkLevel(p.id);
        const max = p.cost.length;
        const price = lvl < max ? p.cost[lvl] : null;
        return h(
          'div',
          { class: 'sb-perk' },
          h('div', {}, h('strong', {}, p.name), h('span', {}, p.text)),
          h('span', { class: 'sb-pips' }, '●'.repeat(lvl) + '○'.repeat(max - lvl)),
          price == null
            ? h('em', {}, 'Max')
            : h(
                'button',
                {
                  class: 'btn btn--secondary sb-buy',
                  type: 'button',
                  disabled: meta.samples < price,
                  onclick: () => {
                    if (meta.samples < price) return;
                    meta.samples -= price;
                    meta.perks[p.id] = lvl + 1;
                    saveMeta();
                    showMenu('run');
                  },
                },
                `${price} samples`,
              ),
        );
      });
      return h(
        'div',
        { class: 'sb-screen' },
        menuHead('Swarm Run', `${RUN_WAVES} waves on a random map. You start with the Chaingun and one other tower; every ${DRAFT_EVERY} waves you pick a card, which can unlock more towers. Titans come at waves 10 and 20.`),
        h(
          'div',
          { class: 'sb-run' },
          h(
            'div',
            { class: 'sb-run__stats' },
            h('div', {}, h('strong', {}, String(meta.samples)), h('span', {}, 'gene samples')),
            h('div', {}, h('strong', {}, String(meta.runs)), h('span', {}, 'runs')),
            h('div', {}, h('strong', {}, String(meta.wins)), h('span', {}, 'wins')),
            h('div', {}, h('strong', {}, String(meta.bestRun)), h('span', {}, 'best wave')),
          ),
          h('h3', {}, 'The Lab'),
          h('p', { class: 'sb-note' }, 'Samples come from every run: 2 per wave cleared, 10 per Titan, 20 for finishing.'),
          h('div', { class: 'sb-perks' }, perks),
          h('button', { class: 'btn btn--primary sb-start', type: 'button', onclick: startRun }, 'Start run'),
        ),
      );
    }

    // ================================================================ autopilot (debug only, for tests and balance)
    const BOT_PLAN = ['gun', 'gun', 'flame', 'mortar', 'gun', 'rail', 'cryo', 'rail', 'mortar', 'arc', 'flame', 'rail', 'mortar', 'gun', 'rail', 'arc', 'cryo', 'mortar'];
    const BOT_SPEC = { gun: 0, flame: 0, mortar: 0, rail: 1, arc: 0, cryo: 1 };
    const BOT_CARDS = ['rate', 'ap', 'gunRate', 'range', 'railDmg', 'mortarSplash', 'flameHot', 'arcChain', 'discount', 'bounty', 'wall', 'interest', 'cash', 'cryoSlow', 'repair'];
    function botPoints() {
      if (game.botPts) return game.botPts;
      const pts = [];
      const inside = (x, y) => x >= 0 && y >= 0 && x <= W && y <= H;
      for (const route of game.map.routes) for (let i = 0; i < route.n; i += 3) if (inside(route.xs[i], route.ys[i])) pts.push({ x: route.xs[i], y: route.ys[i], air: false });
      if (game.map.def.air) for (const sp of game.map.spawns) for (let i = 0; i < sp.air.n; i += 3) if (inside(sp.air.xs[i], sp.air.ys[i])) pts.push({ x: sp.air.xs[i], y: sp.air.ys[i], air: true });
      return (game.botPts = pts);
    }
    function botSpot(type) {
      const T = TOWERS[type];
      const range = T.lv[0].range * game.mods.range[type];
      const min = T.lv[0].min || 0;
      const pts = botPoints();
      // Road that other towers already cover is worth less, so the bot spreads out.
      const weight = pts.map((p) => {
        let covered = 0;
        for (const t of game.towers) {
          if (p.air && !TOWERS[t.type].air) continue;
          const tr = towerStats(t).range;
          if ((p.x - t.x) ** 2 + (p.y - t.y) ** 2 <= tr * tr) covered++;
        }
        return p.air ? 4 * Math.pow(0.45, covered) : Math.pow(0.93, covered);
      });
      let best = null;
      let bestScore = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (!canBuildAt(c, r)) continue;
          const x = (c + 0.5) * TILE;
          const y = (r + 0.5) * TILE;
          let score = 0;
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            if (p.air && !T.air) continue;
            const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
            if (d2 <= range * range && d2 >= min * min) score += weight[i];
          }
          if (score > bestScore) {
            bestScore = score;
            best = { c, r };
          }
        }
      }
      return best;
    }
    function botAct(dt) {
      game.botT = (game.botT || 0) - dt;
      if (game.botT > 0) return;
      game.botT = 0.5;
      for (let guard = 0; guard < 4; guard++) {
        const towers = game.towers;
        const want = 3 + Math.floor(game.wave * 0.75);
        if (towers.length < want) {
          let type = BOT_PLAN[towers.length % BOT_PLAN.length];
          if (!game.unlocked.has(type)) type = BOT_PLAN.find((t, i) => i >= towers.length % BOT_PLAN.length && game.unlocked.has(t)) || 'gun';
          if (game.cash < cost(type)) return;
          const spot = botSpot(type);
          if (!spot || !placeTower(type, spot.c, spot.r)) return;
        } else {
          // Upgrade the lowest tower first, heavy hitters before chainguns (which can't hurt armour).
          const rank = (x) => x.level + (x.spec != null) + (x.type === 'gun' ? 1.5 : x.type === 'cryo' ? 1 : 0);
          const t = towers.filter((x) => nextUpgrade(x)).sort((a, b) => rank(a) - rank(b) || TOWERS[b.type].cost - TOWERS[a.type].cost)[0];
          if (!t || game.cash < nextUpgrade(t).cost) return;
          upgradeTower(t, BOT_SPEC[t.type]);
        }
      }
    }
    function botCard() {
      const offer = game.run.offer;
      const unlock = offer.findIndex((c) => c.unlock);
      if (unlock >= 0) return unlock;
      for (const id of BOT_CARDS) {
        const i = offer.findIndex((c) => c.id === id);
        if (i >= 0) return i;
      }
      return 0;
    }

    function summary() {
      if (!game) return { state };
      return {
        state,
        mode: game.mode,
        map: game.map.def.id,
        wave: game.wave,
        cleared: game.cleared,
        hp: Math.ceil(game.hp),
        cash: Math.floor(game.cash),
        mobs: game.mobs.length,
        towers: game.towers.length,
        kills: game.stats.kills,
        leaked: game.stats.leaked,
        leakBy: game.stats.leakBy,
        won: game.won,
        time: Math.round(game.time),
      };
    }

    if (DEBUG) {
      window.__swarm = {
        get state() {
          return state;
        },
        get game() {
          return game;
        },
        MAPS,
        MOBS,
        TOWERS,
        meta,
        progress,
        start: (mode, i = 0) => start(mode, i),
        startRun,
        place: (type, c, r) => placeTower(type, c, r),
        upgrade: (t, spec) => upgradeTower(t, spec),
        sell: (t) => sellTower(t),
        select: (t) => select(t),
        send: () => sendWave(),
        spot: (type) => botSpot(type),
        wave: (n) => makeWave(n),
        pickCard,
        bot(on = true) {
          game.botOn = on;
        },
        simulate(seconds, { stopAtDraft = false } = {}) {
          const steps = Math.round(seconds / DT);
          for (let i = 0; i < steps; i++) {
            if (state === 'draft' && game.botOn && !stopAtDraft) pickCard(botCard());
            if (state !== 'play') break;
            step();
          }
          ui.refresh();
          return summary();
        },
        summary,
        showMenu,
        /** Page coordinates of a world point, for clicking the canvas. */
        toClient(x, y) {
          const rect = view.canvas.getBoundingClientRect();
          return { x: rect.left + view.offsetX + x * view.scale, y: rect.top + view.offsetY + y * view.scale };
        },
        /** How many goo-layer pixels are stained (sampled every 4th pixel). */
        gooPixels() {
          const data = gooCtx.getImageData(0, 0, gooCanvas.width, gooCanvas.height).data;
          let n = 0;
          for (let i = 3; i < data.length; i += 16) if (data[i] > 40) n++;
          return n;
        },
      };
      signal.addEventListener('abort', () => delete window.__swarm);
    }

    // ================================================================ go
    kit.loop(signal, (dt) => {
      if (game && state === 'play') {
        game.acc += dt * prefs.speed;
        let n = 0;
        while (game.acc >= DT && n < 12) {
          step();
          game.acc -= DT;
          n++;
          if (state !== 'play') break;
        }
        if (n >= 12) game.acc = 0;
      }
      draw();
      if (game && state !== 'menu') ui.tick();
    }).start();

    showMenu('home');

    return () => {
      root.classList.remove('sb');
    };
  },
});
