// Fast Lane: an endless motorway traffic weaver. Thread through cars, vans, lorries and coaches on
// an infinite motorway that gets faster the further you go. Rubbing panels or clipping a corner
// costs speed; ploughing square into the back of anything ends the run. Five roads, from a quiet
// forest valley to a packed elevated city motorway at midnight.
// Uses three.js (games/_shared/vendor, MIT).
//
// This file is the rules, the shape of the road, the traffic, the camera, the sound and the menus.
// The drawing is in comic.js (the main look) and classic.js (how the game looked before that), and
// Look on the start screen swaps one for the other. Neither affects the rules or the scores.
WorkGames.registerGame('fast-lane', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    let prefs = { map: 'pinewood', view: 'cockpit', sound: 'off', quality: 'high', look: 'comic', ...storage.get('prefs', {}) };

    // Each look has its own stylesheet for the same page, so only one of the two may apply at a time.
    // It loads last: the other look is still on screen until then.
    const LOOK_FILES = {
      comic: {
        name: 'Comic',
        css: 'games/fast-lane/style.css',
        load: () =>
          Promise.all([
            kit.css('games/_shared/cockpit.css'),
            kit.css('games/_shared/ink.css'),
            kit.script('games/_shared/toon-cars-data.js'),
            kit.script('games/_shared/cockpit.js'),
            kit.script('games/_shared/toon-cars.js'),
            kit.script('games/fast-lane/comic.js'),
          ])
            .then(() => WorkGames.ink.fontReady())
            .then(() => kit.css('games/fast-lane/style.css')),
      },
      classic: {
        name: 'Classic',
        css: 'games/fast-lane/classic.css',
        load: () => kit.script('games/fast-lane/classic.js').then(() => kit.css('games/fast-lane/classic.css')),
      },
    };
    const LOOK_IDS = Object.keys(LOOK_FILES);
    if (!LOOK_IDS.includes(prefs.look)) prefs.look = 'comic';
    // ink.js is needed for either look: the road maker keeps a custom road's art style.
    await Promise.all([kit.script('games/_shared/vendor/three.min.js'), kit.script('games/_shared/ink.js'), kit.script('games/_shared/toon-scenery.js')]);
    await LOOK_FILES[prefs.look].load();
    if (signal.aborted) return null;
    const { LOOKS, SCENES } = WorkGames.ink;
    const THREE = window.THREE;
    const DEBUG = /[?&]debug\b/.test(location.search);
    // Tests and screenshots want a fixed picture size, unless they ask for the adaptive one.
    const ADAPT = !DEBUG || /[?&]adapt\b/.test(location.search);

    // ================================================================ tuning
    const CHUNK = 40; // metres of road per built chunk
    const STEP = 5; // metres between road cross-sections
    const BEHIND = 90; // metres of world kept behind the car
    const DASH = 9; // lane-line period (m): a 3 m line and a 6 m gap
    const ROAD_TEX = 18; // the road texture repeats every two dash periods
    const EDGE = 0.9; // tarmac between the outer lane lines and the barriers
    const PW = 0.92; // player half width
    const PL = 2.15; // player half length
    const NEAR = 1.2; // lateral gap (m) that still counts as a near miss
    const REAR_SPIN = 35; // km/h of closing speed at which a hit from behind spins you out
    const COMBO_TIME = 4; // seconds a near-miss combo survives without another
    const SUB = 1 / 120; // physics step
    const SEA_Y = -14;
    const ms = (kmh) => kmh / 3.6;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const ease = (t) => t * t * (3 - 2 * t);

    // ================================================================ roads
    // Each road is the same game with different weather, scenery and traffic rules. Difficulty
    // comes from lane count, traffic density, how often (and how late) traffic changes lane, how
    // far you can see, how wide a gap the traffic must leave, and how fast you go.
    const MAPS = [
      {
        id: 'pinewood',
        name: 'Pinewood Valley',
        tier: 'Easy',
        level: 1,
        blurb: 'Four wide lanes through sunny pine forest. Light traffic and plenty of room.',
        radio: 'PINE FM 97.1',
        ui: ['#e8662a', '#4f9150'],
        lanes: 4,
        laneW: 3.8,
        median: 'grass',
        medianW: 9,
        startKmh: 130,
        maxKmh: 285,
        ramp: 7000,
        density: 7,
        laneKmh: [85, 122],
        mix: { car: 26, hatch: 18, estate: 12, suv: 12, van: 10, pickup: 5, box: 6, lorry: 6, coach: 2, caravan: 3 },
        changeRate: 0.02,
        signal: 1.9,
        changeTime: 2.4,
        cutTime: 3.2,
        wallGap: 26,
        freeLanes: 2,
        crashOverlap: 0.8,
        bends: { straight: [700, 1500], turn: [0.05, 0.12], hmax: 0.12, grip: 0.35 },
        hill: [[14, 700], [4, 200]],
        tunnels: null,
        works: null,
        forks: { every: [3500, 6000], hold: [300, 700], width: [14, 26] },
        theme: 'forest',
        signs: [['Larchmoor 4', 'Cobble Fell 17', 'Pinehurst 32'], ['Thornby 6', 'Elderwick 21'], ['Pinehurst 12', 'The North 46']],
        look: { fogNear: 140, fogFar: 620 },
      },
      {
        id: 'saltmarsh',
        name: 'Saltmarsh Coast',
        tier: 'Medium',
        level: 2,
        blurb: 'Three lanes on a clifftop above the sea. Busier, twistier, and caravans everywhere.',
        radio: 'SURF 101.4',
        ui: ['#2486ee', '#ffd23a'],
        lanes: 3,
        laneW: 3.7,
        median: 'concrete',
        startKmh: 140,
        maxKmh: 300,
        ramp: 6500,
        density: 9,
        laneKmh: [80, 118],
        mix: { car: 22, hatch: 18, estate: 10, suv: 10, van: 10, pickup: 3, box: 6, lorry: 6, coach: 6, caravan: 9 },
        changeRate: 0.035,
        signal: 1.6,
        changeTime: 2.1,
        cutTime: 2.6,
        wallGap: 22,
        freeLanes: 1,
        crashOverlap: 0.72,
        bends: { straight: [350, 900], turn: [0.08, 0.18], hmax: 0.18, grip: 0.45 },
        hill: [[12, 520], [4, 170]],
        hillBase: 16,
        tunnels: null,
        works: null,
        forks: { every: [3000, 5000], hold: [250, 600], width: [10, 20] },
        theme: 'coast',
        signs: [['Gullhaven 3', 'Saltmarsh Bay 14', 'Cape Ardent 38'], ['Shingle Point 8', 'Westcliff 25'], ['Port Merrow 11', 'Lighthouse 5']],
        look: { fogNear: 150, fogFar: 600 },
      },
      {
        id: 'redmesa',
        name: 'Red Mesa',
        tier: 'Hard',
        level: 3,
        blurb: 'Desert straights into a low sun, packed with lorries, tankers and pickups. Roadworks too.',
        radio: 'MESA 88.9',
        ui: ['#d42a24', '#f2b32a'],
        lanes: 3,
        laneW: 3.7,
        median: 'sand',
        medianW: 16,
        startKmh: 150,
        maxKmh: 320,
        ramp: 6000,
        density: 9.5,
        laneKmh: [80, 120],
        mix: { car: 14, hatch: 6, estate: 6, suv: 12, van: 8, pickup: 16, box: 8, lorry: 16, tanker: 8, coach: 3, caravan: 3 },
        changeRate: 0.035,
        signal: 1.5,
        changeTime: 2.0,
        cutTime: 2.4,
        wallGap: 20,
        freeLanes: 1,
        crashOverlap: 0.68,
        bends: { straight: [500, 1200], turn: [0.08, 0.2], hmax: 0.2, grip: 0.5 },
        hill: [[18, 800], [6, 230]],
        tunnels: null,
        works: { every: [3000, 5000], len: [260, 380] },
        forks: { every: [2500, 4500], hold: [400, 800], width: [24, 45] },
        theme: 'desert',
        signs: [['Dry Creek 12', 'Copper Butte 48', 'Sundown 95'], ['Rattler Springs 27', 'Mesa Ridge 61'], ['Last Fuel 4', 'Red Rock 33']],
        look: { fogNear: 170, fogFar: 720 },
      },
      {
        id: 'frostline',
        name: 'Frostline Pass',
        tier: 'Very hard',
        level: 4,
        blurb: 'Snow, fog and mountain tunnels. Short sight lines, steep hills and lane closures.',
        radio: 'SNOWLINE 92.6',
        ui: ['#3560a8', '#d9483b'],
        lanes: 3,
        laneW: 3.6,
        median: 'concrete',
        startKmh: 150,
        maxKmh: 320,
        ramp: 6000,
        density: 10,
        laneKmh: [75, 112],
        mix: { car: 18, hatch: 12, estate: 14, suv: 18, van: 10, pickup: 4, box: 6, lorry: 10, tanker: 4, coach: 4 },
        changeRate: 0.05,
        signal: 1.3,
        changeTime: 1.8,
        cutTime: 2.1,
        wallGap: 18,
        freeLanes: 1,
        crashOverlap: 0.62,
        bends: { straight: [200, 600], turn: [0.12, 0.28], hmax: 0.28, grip: 0.65 },
        hill: [[26, 600], [7, 200], [1.5, 70]],
        tunnels: { every: [1500, 2600], len: [260, 480] },
        works: { every: [2200, 3600], len: [260, 400] },
        forks: { every: [2500, 4000], hold: [250, 500], width: [10, 22] },
        theme: 'alpine',
        signs: [['Frostline Tunnel 2', 'Hollow Peak 19', 'Alder Pass 44'], ['Snowcap 7', 'Glacier View 23'], ['Summit 9', 'Lower Vale 31']],
        look: { fogNear: 45, fogFar: 330 },
      },
      {
        id: 'neon',
        name: 'Neon Sprawl',
        tier: 'Insane',
        level: 5,
        blurb: 'Five lanes of elevated city motorway at midnight. Dense, fast, and everyone changes lanes.',
        radio: 'NEON 104.0',
        ui: ['#ff2f9e', '#21b8e0'],
        lanes: 5,
        laneW: 3.5,
        median: 'concrete',
        startKmh: 165,
        maxKmh: 360,
        ramp: 5000,
        density: 12,
        laneKmh: [70, 115],
        mix: { car: 22, hatch: 16, estate: 6, suv: 10, taxi: 14, van: 12, box: 8, lorry: 6, coach: 6 },
        changeRate: 0.08,
        signal: 1.05,
        changeTime: 1.5,
        cutTime: 1.7,
        wallGap: 14,
        freeLanes: 1,
        crashOverlap: 0.56,
        bends: { straight: [250, 700], turn: [0.1, 0.24], hmax: 0.24, grip: 0.6 },
        hill: [[14, 520], [5, 170]],
        tunnels: null,
        works: { every: [1700, 2900], len: [240, 380] },
        forks: { every: [2000, 3500], hold: [300, 600], width: [12, 26] },
        theme: 'city',
        signs: [['Downtown 3', 'Harbour 9', 'Airport 21'], ['Uptown 5', 'Neon Strip 2', 'Ring Road'], ['Stadium 4', 'Docklands 12']],
        look: { fogNear: 90, fogFar: 460, night: true },
      },
    ];

    // Vehicle sizes (m), top speed caps (km/h) and how readily they change lane.
    const VEH = {
      car: { name: 'saloon', w: 1.8, l: 4.5, change: 1 },
      hatch: { name: 'hatchback', w: 1.74, l: 3.9, change: 1 },
      estate: { name: 'estate car', w: 1.8, l: 4.8, change: 1 },
      suv: { name: '4×4', w: 1.95, l: 4.8, change: 1 },
      taxi: { name: 'taxi', w: 1.8, l: 4.6, change: 1.4 },
      van: { name: 'van', w: 2.0, l: 5.4, cap: 115, change: 0.8 },
      pickup: { name: 'pickup', w: 2.0, l: 5.4, change: 0.9 },
      box: { name: 'box van', w: 2.4, l: 8.0, cap: 100, change: 0.45, big: true },
      lorry: { name: 'lorry', w: 2.5, l: 16.5, cap: 90, change: 0.3, big: true },
      tanker: { name: 'tanker', w: 2.5, l: 14.5, cap: 90, change: 0.3, big: true },
      coach: { name: 'coach', w: 2.55, l: 12.5, cap: 100, change: 0.4, big: true },
      caravan: { name: 'car and caravan', w: 2.2, l: 10.6, cap: 95, change: 0.3, big: true },
      works: { name: 'roadworks truck', w: 2.4, l: 7.5, change: 0, big: true },
    };
    for (const def of Object.values(VEH)) {
      def.hw = def.w / 2;
      def.hl = def.l / 2;
    }
    // How many paints there are to pick from. The colours belong to the look.
    const PAINTS = { car: 12, cab: 7, box: 6 };

    // ================================================================ custom road
    // The road maker exposes the same knobs the built-in roads use, with friendlier units. A
    // custom road borrows its scenery (sky, theme, signs) from one of the built-in roads.
    const MIX_TYPES = ['car', 'hatch', 'estate', 'suv', 'taxi', 'van', 'pickup', 'box', 'lorry', 'tanker', 'coach', 'caravan'];
    const MIX_LABEL = { car: 'Saloons', hatch: 'Hatchbacks', estate: 'Estate cars', suv: '4×4s', taxi: 'Taxis', van: 'Vans', pickup: 'Pickups', box: 'Box vans', lorry: 'Lorries', tanker: 'Tankers', coach: 'Coaches', caravan: 'Caravans' };
    const CUSTOM_FIELDS = [
      { group: 'Road', id: 'lanes', label: 'Lanes', min: 1, max: 100, step: 1 },
      { group: 'Road', id: 'laneW', label: 'Lane width', min: 2.5, max: 6, step: 0.1, unit: 'm' },
      { group: 'Road', id: 'bends', label: 'Bends', min: 0, max: 10, step: 1, hint: '0 is dead straight' },
      { group: 'Road', id: 'sharpness', label: 'Bend sharpness', min: 0.1, max: 0.9, step: 0.05, hint: 'share of full lock a bend takes at top speed' },
      { group: 'Road', id: 'hillHeight', label: 'Hill height', min: 0, max: 80, step: 1, unit: 'm' },
      { group: 'Road', id: 'hillSpacing', label: 'Hill spacing', min: 300, max: 12000, step: 100, unit: 'm' },
      { group: 'Road', id: 'sight', label: 'Sight distance', min: 150, max: 1500, step: 10, unit: 'm', hint: 'fog' },
      { group: 'Speed', id: 'startKmh', label: 'Start speed', min: 30, max: 999, step: 1, unit: 'km/h' },
      { group: 'Speed', id: 'maxKmh', label: 'Top speed', min: 30, max: 999, step: 1, unit: 'km/h' },
      { group: 'Speed', id: 'rampKm', label: 'Speed build-up', min: 0.5, max: 30, step: 0.5, unit: 'km', hint: 'distance to cover most of the climb' },
      { group: 'Speed', id: 'crashOverlap', label: 'Crash overlap', min: 0.3, max: 2, step: 0.05, unit: 'm', hint: 'how square a hit must be to end the run; 2 turns crashes off' },
      { group: 'Traffic', id: 'density', label: 'Density', min: 0, max: 40, step: 0.5, unit: '/lane/km' },
      { group: 'Traffic', id: 'trafficMin', label: 'Slowest lane', min: 10, max: 400, step: 1, unit: 'km/h' },
      { group: 'Traffic', id: 'trafficMax', label: 'Fastest lane', min: 10, max: 400, step: 1, unit: 'km/h' },
      { group: 'Traffic', id: 'changes', label: 'Lane changes', min: 0, max: 30, step: 0.5, hint: 'how often drivers switch lanes' },
      { group: 'Traffic', id: 'signal', label: 'Indicator time', min: 0.3, max: 4, step: 0.05, unit: 's', hint: 'warning before a lane change' },
      { group: 'Traffic', id: 'changeTime', label: 'Lane change time', min: 0.8, max: 4, step: 0.05, unit: 's' },
      { group: 'Traffic', id: 'freeLanes', label: 'Lanes kept clear', min: 0, max: 5, step: 1, hint: 'traffic never blocks more than lanes minus this' },
      { group: 'Features', id: 'tunnelsKm', label: 'Tunnels every', min: 0, max: 20, step: 0.5, unit: 'km', hint: '0 for none' },
      { group: 'Features', id: 'worksKm', label: 'Roadworks every', min: 0, max: 20, step: 0.5, unit: 'km', hint: '0 for none' },
      { group: 'Features', id: 'forksKm', label: 'Forks every', min: 0, max: 20, step: 0.5, unit: 'km', hint: '0 for none' },
      { group: 'Features', id: 'forkWidth', label: 'Fork split', min: 4, max: 120, step: 1, unit: 'm', hint: 'how far each branch moves out' },
      { group: 'Features', id: 'forkLength', label: 'Fork branch length', min: 100, max: 4000, step: 50, unit: 'm' },
      ...MIX_TYPES.map((id) => ({ group: 'Traffic mix', id: `mix.${id}`, label: MIX_LABEL[id], min: 0, max: 40, step: 1 })),
    ];
    // How a custom road is drawn: 'match' uses the style that goes with its scenery.
    const ART = [['match', 'Match the scenery'], ...Object.entries(LOOKS).map(([id, l]) => [id, l.name])];
    const artOf = (m) => (m.art && LOOKS[m.art] ? m.art : SCENES[m.theme].look);
    /** Settings that reproduce one of the built-in roads (close enough to start from). */
    function customFrom(id) {
      const m = MAPS.find((x) => x.id === id) || MAPS[0];
      const hillHeight = m.hill.reduce((a, [h]) => a + h, 0);
      return {
        name: `My ${m.name}`,
        scenery: m.id,
        lanes: m.lanes,
        laneW: m.laneW,
        bends: Math.round(m.bends.hmax / 0.03),
        sharpness: m.bends.grip,
        hillHeight,
        hillSpacing: Math.round((m.hill[0][1] * Math.PI * 2) / 100) * 100,
        sight: m.look.fogFar,
        startKmh: m.startKmh,
        maxKmh: m.maxKmh,
        rampKm: m.ramp / 1000,
        crashOverlap: m.crashOverlap,
        density: m.density,
        trafficMin: m.laneKmh[0],
        trafficMax: m.laneKmh[1],
        changes: m.changeRate * 100,
        signal: m.signal,
        changeTime: m.changeTime,
        freeLanes: m.freeLanes,
        tunnelsKm: m.tunnels ? (m.tunnels.every[0] + m.tunnels.every[1]) / 2000 : 0,
        worksKm: m.works ? (m.works.every[0] + m.works.every[1]) / 2000 : 0,
        forksKm: m.forks ? (m.forks.every[0] + m.forks.every[1]) / 2000 : 0,
        forkWidth: m.forks ? Math.round((m.forks.width[0] + m.forks.width[1]) / 2) : 20,
        forkLength: m.forks ? Math.round((m.forks.hold[0] + m.forks.hold[1]) / 100) * 50 : 500,
        mix: Object.fromEntries(MIX_TYPES.map((t) => [t, m.mix[t] || 0])),
      };
    }
    const getField = (c, id) => (id.startsWith('mix.') ? c.mix[id.slice(4)] : c[id]);
    function setField(c, id, v) {
      if (id.startsWith('mix.')) c.mix[id.slice(4)] = v;
      else c[id] = v;
    }
    /** Fill gaps and pull every number into range, whatever was stored or pasted. */
    function cleanCustom(raw) {
      const base = customFrom(raw && MAPS.some((m) => m.id === raw.scenery) ? raw.scenery : MAPS[0].id);
      const c = { ...base, mix: { ...base.mix } };
      if (raw && typeof raw === 'object') {
        if (raw.art !== 'match' && ART.some(([id]) => id === raw.art)) c.art = raw.art;
        if (typeof raw.name === 'string') c.name = raw.name.replace(/[\u0000-\u001f]/g, '').slice(0, 28);
        const rawMix = raw.mix && typeof raw.mix === 'object' ? raw.mix : {};
        for (const f of CUSTOM_FIELDS) {
          const v = Number(f.id.startsWith('mix.') ? rawMix[f.id.slice(4)] : raw[f.id]);
          if (Number.isFinite(v)) setField(c, f.id, clamp(Math.round(v / f.step) * f.step, f.min, f.max));
        }
      }
      for (const f of CUSTOM_FIELDS) setField(c, f.id, +getField(c, f.id).toFixed(2));
      if (!c.name.trim()) c.name = 'Custom road';
      return c;
    }
    /** The playable road for a set of custom settings. */
    function customMap(c) {
      const base = MAPS.find((m) => m.id === c.scenery) || MAPS[0];
      const b = c.bends / 10;
      const hl = c.hillSpacing / (Math.PI * 2);
      const mix = Object.fromEntries(MIX_TYPES.filter((t) => c.mix[t] > 0).map((t) => [t, c.mix[t]]));
      const every = (km) => (km > 0 ? [km * 800, km * 1200] : null);
      return {
        ...base,
        id: 'custom',
        custom: true,
        art: c.art || 'match',
        ui: c.art ? [LOOKS[c.art].ui.a, LOOKS[c.art].ui.b] : base.ui,
        name: c.name,
        tier: 'Custom',
        blurb: `${c.lanes} lane${c.lanes === 1 ? '' : 's'} · ${c.startKmh}–${Math.max(c.startKmh, c.maxKmh)} km/h · ${base.name} scenery`,
        lanes: c.lanes,
        laneW: c.laneW,
        startKmh: c.startKmh,
        maxKmh: Math.max(c.startKmh, c.maxKmh),
        ramp: c.rampKm * 1000,
        density: c.density,
        laneKmh: [Math.min(c.trafficMin, c.trafficMax), Math.max(c.trafficMin, c.trafficMax)],
        mix: Object.keys(mix).length ? mix : { car: 1 },
        changeRate: c.changes / 100,
        signal: c.signal,
        changeTime: c.changeTime,
        cutTime: c.changeTime * 1.25,
        wallGap: 20,
        freeLanes: Math.min(c.freeLanes, c.lanes - 1),
        crashOverlap: c.crashOverlap,
        bends: b > 0 ? { straight: [lerp(2500, 150, b), lerp(5000, 500, b)], turn: [0.01 * c.bends, 0.025 * c.bends], hmax: 0.03 * c.bends, grip: c.sharpness } : { straight: [1e6, 1e6], turn: [0, 0], hmax: 0, grip: 0.5 },
        hill: c.hillHeight > 0 ? [[c.hillHeight * 0.75, hl], [c.hillHeight * 0.25, hl * 0.3]] : [],
        hillBase: base.theme === 'coast' ? c.hillHeight + 6 : 0,
        tunnels: every(c.tunnelsKm) && { every: every(c.tunnelsKm), len: [260, 480] },
        works: every(c.worksKm) && { every: every(c.worksKm), len: [240, 400] },
        forks: every(c.forksKm) && { every: every(c.forksKm), hold: [c.forkLength * 0.7, c.forkLength * 1.3], width: [c.forkWidth * 0.8, c.forkWidth * 1.2], first: 1200 },
        look: { ...base.look, fogNear: Math.round((c.sight * base.look.fogNear) / base.look.fogFar), fogFar: c.sight },
      };
    }
    /** Share codes: the settings as base64 JSON behind a short tag. */
    const CODE_TAG = 'FL1.';
    function customCode(c) {
      return CODE_TAG + btoa(unescape(encodeURIComponent(JSON.stringify(c))));
    }
    function parseCode(text) {
      const t = String(text || '').trim();
      if (!t.startsWith(CODE_TAG)) return null;
      try {
        return cleanCustom(JSON.parse(decodeURIComponent(escape(atob(t.slice(CODE_TAG.length))))));
      } catch {
        return null;
      }
    }
    /**
     * Bests for a custom road are kept per set of settings, so changing it starts a fresh best.
     * The art style only changes how it looks, so it is left out.
     */
    function customKey(c) {
      const json = JSON.stringify({ ...c, name: '', art: undefined });
      let hsh = 5381;
      for (let i = 0; i < json.length; i++) hsh = ((hsh * 33) ^ json.charCodeAt(i)) >>> 0;
      return `custom:${hsh.toString(36)}`;
    }
    let custom = cleanCustom(storage.get('custom', null));
    let customRoad = customMap(custom);
    const mapById = (id) => (id === 'custom' ? customRoad : MAPS.find((x) => x.id === id) || MAPS[0]);
    const bestKey = (m) => (m.custom ? customKey(custom) : m.id);

    // Some people get motion sick from the blur and flashing lines; respect the system setting.
    const calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The cameras, in the order C goes through them, and where each one sits by default. A look can
    // differ (its `cam`), and the camera menu changes them for good (prefs.cams).
    const VIEW_NAMES = { cockpit: 'Cockpit', roof: 'Roof', bumper: 'Bumper', chase: 'Chase', top: 'Top-down' };
    const VIEWS = Object.keys(VIEW_NAMES);
    const DEG = Math.PI / 180;
    const CAM_BASE = {
      cockpit: { height: 1.02, ahead: -0.1, side: 0, tilt: 0, lean: 0.03 / DEG, shake: 100 },
      roof: { height: 1.7, ahead: 0.45, tilt: -6, shake: 100 },
      bumper: { height: 0.55, ahead: 1.9, tilt: 0, lean: 0.02 / DEG, shake: 100 },
      chase: { tilt: 0, lag: 0.2, shake: 100 },
      top: { reach: 70, widen: 130, place: 18, tilt: 0, turn: 100, fov: 30, shake: 100 },
    };
    // What the camera menu offers for each camera: [setting, label, unit, least, most, step, note].
    const CAM_SHAKE = ['shake', 'Shake', '%', 0, 200, 5, 'Road buzz and knocks', true];
    const CAM_WIDEN = ['widen', 'Widen with speed', '°', 0, 50, 1, 'How much the view opens up between 100 and 360 km/h', true];
    const CAM_FIELDS = {
      cockpit: [
        ['fov', 'Field of view', '°', 45, 115, 1],
        ['height', 'Height', 'm', 0.8, 1.4, 0.01],
        ['ahead', 'Forward', 'm', -0.5, 0.8, 0.05],
        ['side', 'Left or right', 'm', -0.6, 0.6, 0.02],
        ['tilt', 'Tilt', '°', -15, 15, 0.5],
        CAM_WIDEN,
        ['lean', 'Lean in turns', '°', 0, 10, 0.1],
        CAM_SHAKE,
      ],
      roof: [
        ['fov', 'Field of view', '°', 45, 115, 1],
        ['height', 'Height', 'm', 1.35, 2.5, 0.05],
        ['ahead', 'Forward', 'm', -1, 1, 0.05],
        ['tilt', 'Tilt', '°', -30, 15, 0.5],
        CAM_WIDEN,
        CAM_SHAKE,
      ],
      bumper: [
        ['fov', 'Field of view', '°', 45, 115, 1],
        ['height', 'Height', 'm', 0.25, 1.2, 0.05],
        ['tilt', 'Tilt', '°', -15, 15, 0.5],
        CAM_WIDEN,
        ['lean', 'Lean in turns', '°', 0, 10, 0.1],
        CAM_SHAKE,
      ],
      chase: [
        ['fov', 'Field of view', '°', 40, 110, 1],
        ['back', 'Distance', 'm', 3.5, 16, 0.1],
        ['height', 'Height', 'm', 0.9, 8, 0.05],
        ['tilt', 'Tilt', '°', -20, 20, 0.5],
        ['lag', 'Swing', 's', 0, 0.6, 0.02, 'How late the camera follows the car round. 0 is fixed behind it'],
        CAM_WIDEN,
        ['lean', 'Lean in turns', '°', 0, 10, 0.1],
        CAM_SHAKE,
      ],
      top: [
        ['reach', 'Road in view', 'm', 40, 250, 5, 'How many metres of road fit from the bottom of the screen to the top'],
        ['widen', 'Zoom out with speed', '%', 0, 200, 5, 'How much more road you see at 360 km/h', true],
        ['place', 'Car position', '%', 10, 50, 1, 'How far up the screen the car sits'],
        ['tilt', 'Tilt', '°', 0, 50, 1, '0 looks straight down'],
        ['turn', 'Turn with the road', '%', 0, 100, 5, '0 keeps the same way up through every bend'],
        ['fov', 'Depth', '°', 8, 70, 1, 'Low is flat, like a drawn 2D game. High makes tall things lean outwards'],
      ],
    };
    /** Saved camera settings with anything unknown or out of range put right. */
    function cleanCams(raw) {
      const out = {};
      for (const v of VIEWS) {
        out[v] = {};
        for (const [id, , , min, max] of CAM_FIELDS[v]) {
          const x = raw && raw[v] && raw[v][id];
          if (typeof x === 'number' && Number.isFinite(x)) out[v][id] = clamp(x, min, max);
        }
      }
      return out;
    }
    prefs.cams = cleanCams(prefs.cams);
    // Every camera as it is right now: the defaults, then the look's, then the player's.
    let cams = {};
    function tuneCams() {
      cams = Object.fromEntries(VIEWS.map((v) => [v, { ...CAM_BASE[v], ...art.cam[v], ...prefs.cams[v] }]));
    }
    if (prefs.map !== 'custom' && !MAPS.some((m) => m.id === prefs.map)) prefs.map = MAPS[0].id;
    if (!VIEWS.includes(prefs.view)) prefs.view = 'cockpit';
    const bests = storage.get('bests', {});

    // ================================================================ DOM
    const mirrorEl = h('div', { class: 'fl-mirror', 'aria-hidden': 'true' });
    const vignette = h('div', { class: 'fl-vignette' });
    const flashEl = h('div', { class: 'fl-flash' });
    const speedoNum = h('span', { class: 'fl-speedo__num' }, '0');
    const speedoBar = h('i');
    const speedo = h('div', { class: 'fl-speedo' }, speedoNum, h('span', { class: 'fl-speedo__unit' }, 'km/h'), h('span', { class: 'fl-speedo__bar' }, speedoBar));
    const comboMult = h('span', { class: 'fl-combo__mult' }, '×1');
    const comboBar = h('span', { class: 'fl-combo__bar' });
    const comboEl = h('div', { class: 'fl-combo' }, h('span', { class: 'fl-combo__label' }, 'Near-miss combo'), comboMult, h('span', { class: 'fl-combo__track' }, comboBar));
    const popsEl = h('div', { class: 'fl-pops', 'aria-live': 'polite' });
    const bannerEl = h('div', { class: 'fl-banner' });
    const brakeEl = h('div', { class: 'fl-brake' }, 'Braking');
    const rearEl = h('div', { class: 'fl-rear', role: 'status' }, 'Traffic closing behind');
    const helpEl = h('div', { class: 'fl-help' }, '← → steer · ↓ or Space brake · C camera · M sound · Esc pause');
    const app = h('div', { class: 'fl' }, vignette, mirrorEl, speedo, comboEl, popsEl, bannerEl, brakeEl, rearEl, helpEl, flashEl);
    root.append(app);
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score', value: '0' },
      { id: 'dist', label: 'Distance', value: '0.00 km' },
      { id: 'best', label: 'Best', value: '0' },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ the look
    // Whichever of comic.js and classic.js is drawing now. It is created near the end, once
    // everything it reads is in place.
    let art = null;

    // ================================================================ randomness & noise
    function mulberry(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const hash2 = (x, y) => {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    function noise2(x, y) {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);
      const a = hash2(xi, yi);
      const b = hash2(xi + 1, yi);
      const c = hash2(xi, yi + 1);
      const d = hash2(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    function weighted(entries, rnd) {
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let r = rnd() * total;
      for (const [v, w] of entries) if ((r -= w) < 0) return v;
      return entries[0][0];
    }

    // ================================================================ the road
    // s is distance along the road and u the sideways offset (right is positive). The centre line
    // runs along -z; x(s) bends it sideways and y(s) lifts it. Bends are straights joined by smooth
    // curves: each curve eases the heading h = dx/ds from one value to the next, so the curvature
    // is zero on the straights and rises and falls smoothly through a curve. Hills are sines.
    const GRIP = 18; // m/s² of sideways acceleration at full lock
    let bends = [];
    let bendEnd = 0;
    let bendH = 0;
    let bendX = 0;
    let rngRoad = Math.random;
    let hillK = [];
    let hillBase = 0;
    function bendsUpTo(s) {
      const c = map.bends;
      const vmax = ms(map.maxKmh);
      // The tightest curvature, so that holding the line at top speed takes `grip` of full lock.
      const kMax = (c.grip * GRIP) / (vmax * vmax);
      while (bendEnd < s) {
        const straight = bends.length ? c.straight[0] + rngRoad() * (c.straight[1] - c.straight[0]) : 350 + rngRoad() * 250;
        const s0 = bendEnd + straight;
        const x0 = bendX + bendH * straight;
        let sign = rngRoad() < 0.5 ? -1 : 1;
        if (Math.abs(bendH + sign * c.turn[0]) > c.hmax) sign = -sign;
        const h1 = clamp(bendH + sign * (c.turn[0] + rngRoad() * (c.turn[1] - c.turn[0])), -c.hmax, c.hmax);
        const dh = h1 - bendH;
        const L = Math.max(160, (1.5 * Math.abs(dh)) / kMax);
        bends.push({ s0, L, h0: bendH, dh, x0 });
        bendX = x0 + bendH * L + dh * L * 0.5;
        bendH = h1;
        bendEnd = s0 + L;
      }
    }
    /** Index of the last bend starting at or before s, or -1 on the opening straight. */
    function bendIndex(s) {
      if (s > bendEnd - 400) bendsUpTo(s + 2500);
      let lo = 0;
      let hi = bends.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (bends[mid].s0 <= s) {
          found = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return found;
    }
    function rx(s) {
      const i = bendIndex(s);
      if (i < 0) return 0;
      const b = bends[i];
      const d = s - b.s0;
      if (d >= b.L) return b.x0 + b.h0 * b.L + b.dh * b.L * 0.5 + (b.h0 + b.dh) * (d - b.L);
      const t = d / b.L;
      return b.x0 + b.h0 * d + b.dh * b.L * (t * t * t - (t * t * t * t) / 2);
    }
    function rdx(s) {
      const i = bendIndex(s);
      if (i < 0) return 0;
      const b = bends[i];
      const t = Math.min(1, (s - b.s0) / b.L);
      return b.h0 + b.dh * t * t * (3 - 2 * t);
    }
    /** d²x/ds²: positive while the road turns right. */
    function rkx(s) {
      const i = bendIndex(s);
      if (i < 0) return 0;
      const b = bends[i];
      const t = (s - b.s0) / b.L;
      return t >= 1 ? 0 : (b.dh / b.L) * 6 * t * (1 - t);
    }
    const ry = (s) => hillK.reduce((v, c) => v + c.a * Math.sin(s / c.l + c.p), hillBase);
    const rdy = (s) => hillK.reduce((v, c) => v + (c.a / c.l) * Math.cos(s / c.l + c.p), 0);
    /** World metres per metre of s (s is measured along -z, not along the curve). */
    function stretch(s) {
      const a = rdx(s);
      const b = rdy(s);
      return Math.sqrt(1 + a * a + b * b);
    }
    /** How fast the road turns right, in radians per world metre. */
    function turnRate(s) {
      const a = rdx(s);
      return rkx(s) / ((1 + a * a) * stretch(s));
    }
    let warp = false; // true while building scenery: shift positions through forks
    function at(s, u, up, out = [0, 0, 0]) {
      if (warp && forks.length) u = shiftU(s, u);
      const dx = rdx(s);
      const n = Math.sqrt(1 + dx * dx);
      out[0] = rx(s) + u / n;
      out[1] = ry(s) + up;
      out[2] = -s + (u * dx) / n;
      return out;
    }
    /** The car's world direction: the road's direction at s turned right by `head` radians. */
    function carDir(s, head, out = [0, 0, 0]) {
      const a = rdx(s);
      const b = rdy(s);
      const n = Math.sqrt(1 + a * a + b * b);
      const m = Math.sqrt(1 + a * a);
      const c = Math.cos(head);
      const sn = Math.sin(head);
      out[0] = (a / n) * c + (1 / m) * sn;
      out[1] = (b / n) * c;
      out[2] = (-1 / n) * c + (a / m) * sn;
      return out;
    }
    const yawAt = (s) => -Math.atan(rdx(s));
    const pitchAt = (s) => Math.atan(rdy(s));

    let map = null;
    const X = {}; // cross-section of the current map: refilled by setMap, so the looks can hold on to it
    let runSeed = 1;
    let rngRun = Math.random;
    const laneU = (i) => (i - (X.lanes - 1) / 2) * X.laneW;
    const rr = ([a, b]) => a + rngRun() * (b - a);

    // ---------------------------------------------------------------- tunnels and roadworks
    let tunnels = [];
    let works = [];
    let cones = [];
    let nextTunnel = Infinity;
    let nextWorks = Infinity;
    /**
     * Push the span [s0, s0 + len] forward until it is clear of every zone in `rules`, each given as
     * [zones, gap needed before a zone, gap needed after it]. Spans only ever move forward, so it
     * settles; the cap is a backstop.
     */
    function clearSpan(s0, len, rules) {
      for (let moved = true, n = 0; moved && n < 60; n++) {
        moved = false;
        for (const [list, before, after] of rules) {
          for (const z of list) {
            if (s0 + len > z.s0 - before && s0 < z.s1 + after) {
              s0 = z.s1 + after;
              moved = true;
            }
          }
        }
      }
      return s0;
    }
    // Forks, tunnels and roadworks never overlap: a tunnel through a fork or a closure inside one
    // would be unreadable, and a closed lane in a one-lane branch is a wall.
    const tunnelRules = () => [[forks, 200, 150], [works, 150, 300]];
    const worksRules = () => [[tunnels, 300, 150], [forks, 500, 100]];
    const forkRules = () => [[tunnels, 200, 150], [works, 100, 500]];
    function zonesUpTo(s) {
      forksUpTo(s + 3000);
      while (map.tunnels && nextTunnel < s + 1500) {
        const len = rr(map.tunnels.len);
        const s0 = clearSpan(nextTunnel, len, tunnelRules());
        tunnels.push({ s0, s1: s0 + len });
        nextTunnel = s0 + len + rr(map.tunnels.every);
      }
      while (map.works && nextWorks < s) {
        const len = rr(map.works.len);
        const s0 = clearSpan(nextWorks, len, worksRules());
        const lane = rngRun() < 0.5 ? 0 : X.lanes - 1;
        const z = { s0, s1: s0 + len, lane, side: lane === 0 ? -1 : 1 };
        works.push(z);
        placeCones(z);
        addTraffic('works', lane, s0 + 52, 0, { static: true, zone: z });
        nextWorks = z.s1 + rr(map.works.every);
      }
    }
    function placeCones(z) {
      const outer = laneU(z.lane) + z.side * (X.laneW / 2 - 0.3);
      const inner = laneU(z.lane) - z.side * (X.laneW / 2 - 0.15);
      const add = (s, u) => cones.length < MAX_CONES && cones.push({ s, u, hit: false, pos: null, vel: null, rot: null, spin: null });
      for (let s = z.s0; s <= z.s0 + 45; s += 4.5) add(s, lerp(outer, inner, (s - z.s0) / 45));
      for (let s = z.s0 + 54; s < z.s1 - 30; s += 9) add(s, inner);
      for (let s = z.s1 - 30; s <= z.s1; s += 6) add(s, lerp(inner, outer, (s - (z.s1 - 30)) / 30));
    }
    const inTunnel = (s, pad = 0) => tunnels.some((t) => s > t.s0 - pad && s < t.s1 + pad);
    const laneClosed = (L, s, before = 120, after = 25) => works.some((z) => z.lane === L && s > z.s0 - before && s < z.s1 + after);
    const closedAhead = (L, s, look) => works.find((z) => z.lane === L && s < z.s1 && z.s0 - s < look) || null;

    // ---------------------------------------------------------------- forks
    // A fork splits the carriageway into two branches around an island, then joins them again.
    // Lanes 0..k-1 take the left branch and k.. the right. Everything left of the split line uB
    // moves left by o(s) and everything right of it moves right, so the island opens up in the
    // middle. Traffic and the player drive in true road coordinates; the scenery is built from the
    // normal cross-section and shifted (see `warp` in at()).
    let forks = [];
    let nextFork = Infinity;
    let rngFork = Math.random;
    const FORK_NOSE = 0.6; // half width of the crash cushion at the island's nose
    const rrF = ([a, b]) => a + rngFork() * (b - a);
    function invEase(y) {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2;
        if (ease(m) < y) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    }
    function forksUpTo(s) {
      const F = map.forks;
      if (!F || X.lanes < 2) return;
      while (nextFork < s) {
        const W = Math.max(4, rrF(F.width));
        // Long enough that following a branch at top speed takes under a third of full lock.
        const vmax = ms(map.maxKmh);
        const L = Math.max(260, Math.sqrt((6 * W * vmax * vmax) / (0.3 * GRIP)));
        const hold = rrF(F.hold);
        const s0 = clearSpan(nextFork, 2 * L + hold, forkRules());
        const k = 1 + Math.floor(rngFork() * (X.lanes - 1));
        const f = { s0, h0: s0 + L, h1: s0 + L + hold, s1: s0 + 2 * L + hold, L, W, k, uB: X.uL + EDGE + k * X.laneW, seed: (rngFork() * 1e9) >>> 0 };
        // The island (and its crash cushion) starts where the gap is wide enough for both shoulders
        // and the cushion.
        const tN = invEase((EDGE + FORK_NOSE) / W);
        f.sN = s0 + L * tN;
        f.sT = f.s1 - L * tN;
        forks.push(f);
        nextFork = f.s1 + rrF(F.every);
      }
    }
    /** The fork whose span contains s, if any. Forks are sorted and never overlap. */
    function forkAt(s) {
      for (let i = forks.length - 1; i >= 0; i--) {
        const f = forks[i];
        if (f.s1 < s) return null;
        if (s >= f.s0) return f;
      }
      return null;
    }
    const inFork = (s, pad = 0) => forks.some((f) => s > f.s0 - pad && s < f.s1 + pad);
    /** How far each branch has moved out from the middle at s. */
    function forkO(f, s) {
      if (!f || s <= f.s0 || s >= f.s1) return 0;
      if (s < f.h0) return f.W * ease((s - f.s0) / f.L);
      if (s <= f.h1) return f.W;
      return f.W * ease((f.s1 - s) / f.L);
    }
    /** d(o)/ds and d²(o)/ds²: the branch's sideways slope and curvature. */
    function forkD1(f, s) {
      if (!f || s <= f.s0 || s >= f.s1 || (s >= f.h0 && s <= f.h1)) return 0;
      const t = s < f.h0 ? (s - f.s0) / f.L : (f.s1 - s) / f.L;
      return ((s < f.h0 ? 1 : -1) * f.W * 6 * t * (1 - t)) / f.L;
    }
    function forkD2(f, s) {
      if (!f || s <= f.s0 || s >= f.s1 || (s >= f.h0 && s <= f.h1)) return 0;
      const t = s < f.h0 ? (s - f.s0) / f.L : (f.s1 - s) / f.L;
      return (f.W * (6 - 12 * t)) / (f.L * f.L);
    }
    const forkSide = (f, u) => (u < f.uB ? -1 : u > f.uB ? 1 : 0);
    /** A position on the normal cross-section, moved to where it sits at s. */
    function shiftU(s, u) {
      const f = forkAt(s);
      return f ? u + forkSide(f, u) * forkO(f, s) : u;
    }
    /** A true position back on the normal cross-section (what the lane logic works in). */
    function baseU(s, u) {
      const f = forkAt(s);
      return f ? u - forkSide(f, u) * forkO(f, s) : u;
    }
    /** Can something move between lanes a and b around s without crossing a fork's split? */
    function forkBetween(a, b, s, ahead) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      return forks.some((f) => lo < f.k && hi >= f.k && s + ahead > f.s0 - 30 && s < f.s1 + 30);
    }

    // ---------------------------------------------------------------- the road in view
    const MAX_CONES = 260;
    const chunks = new Map();
    function dropChunks(keep = () => false) {
      for (const [k, c] of [...chunks]) {
        if (keep(k)) continue;
        art.dropChunk(c);
        chunks.delete(k);
      }
    }
    /** Build the stretches of road that are in view, at most `budget` of them now. */
    function ensureChunks(budget) {
      const k0 = Math.floor((run.s - BEHIND) / CHUNK);
      const k1 = Math.floor((run.s + map.look.fogFar + 40) / CHUNK);
      dropChunks((k) => k >= k0 && k <= k1 + 1);
      for (let k = k0; k <= k1 && budget > 0; k++) {
        if (chunks.has(k)) continue;
        chunks.set(k, art.chunk(k));
        budget--;
      }
    }
    /** Where the k-th overpass sits: roughly every 2.1 km, kept clear of the sign gantries. */
    function bridgeS(k) {
      let s = 1500 + k * 2100 + (mulberry((runSeed * 31 + k * 104729) >>> 0)() - 0.5) * 900;
      const g = (((s - 640) % 1000) + 1000) % 1000;
      if (g < 40 || g > 960) s += 90;
      return s;
    }
    function setMap(m) {
      if (map === m) return;
      dropChunks();
      map = m;
      const LW = m.lanes * m.laneW;
      const uL = -LW / 2 - EDGE;
      const uR = LW / 2 + EDGE;
      const medianW = m.median === 'concrete' ? 0.6 : m.medianW;
      const on0 = uR + medianW;
      Object.assign(X, { LW, uL, uR, on0, on1: on0 + LW + 2 * EDGE, medianW, lanes: m.lanes, laneW: m.laneW });
      app.dataset.night = m.look.night ? 'true' : 'false';
      art.setMap(m);
    }


    // ================================================================ traffic
    let traffic = [];
    let oncoming = [];
    let nextId = 1;
    const occ = (t) => (t.t < 1 ? [t.from, t.lane] : [t.lane]);
    /** Where the vehicle sits on the normal cross-section (the lane logic works in this). */
    function uOf(t) {
      return lerp(laneU(t.from), laneU(t.lane), ease(t.t)) + t.nudge;
    }
    /** Where it really is: through a fork its branch has moved out from the middle. */
    function trueU(t) {
      const f = forkAt(t.s);
      if (!f) return t.bu;
      const side = t.t < 1 ? forkSide(f, t.bu) : t.lane < f.k ? -1 : 1;
      return t.bu + side * forkO(f, t.s);
    }
    function addTraffic(type, lane, s, v, extra = {}) {
      const def = VEH[type];
      const rnd = rngRun;
      let paint = ['car', Math.floor(rnd() * PAINTS.car)];
      let trim = null;
      if (def.big && type !== 'caravan' && type !== 'coach') {
        paint = ['cab', Math.floor(rnd() * PAINTS.cab)];
        trim = Math.floor(rnd() * PAINTS.box);
      }
      if (type === 'coach') paint = ['cab', Math.floor(rnd() * PAINTS.cab)];
      const t = {
        id: nextId++,
        type,
        def,
        hw: def.hw,
        hl: def.hl,
        s,
        lane,
        from: lane,
        t: 1,
        u: laneU(lane),
        bu: laneU(lane),
        v,
        want: v,
        target: v,
        sig: 0,
        pend: -1,
        cool: 1 + rnd() * 3,
        nudge: 0,
        nudgeV: 0,
        passed: false,
        minGap: Infinity,
        touched: false,
        prevOx: -1,
        prevOz: -1,
        lastHit: -9,
        wrecked: false,
        static: false,
        fixed: false,
        paint,
        trim,
        ...extra,
      };
      t.mesh = meshFor(t);
      t.u = trueU(t);
      traffic.push(t);
      return t;
    }
    /** A vehicle's model in the current look. */
    const meshFor = (t) => art.vehicle(t.type, t.paint, t.trim, t.zone ? t.zone.side : 0);
    function removeTraffic(t) {
      art.remove(t.mesh);
    }
    /** How many lanes would be blocked near s if a vehicle of half length hl sat in `lanes`. */
    function addClosed(set, s, hl) {
      for (const z of works) if (s + hl > z.s0 - 20 && s - hl < z.s1) set.add(z.lane);
    }
    function blockedLanes(self, s, hl, lanesHere) {
      const set = new Set(lanesHere);
      addClosed(set, s, hl + map.wallGap);
      for (const o of traffic) {
        if (o === self || Math.abs(o.s - s) > hl + o.hl + map.wallGap) continue;
        for (const l of occ(o)) set.add(l);
        if (o.pend >= 0) set.add(o.pend);
      }
      return set;
    }
    const maxBlocked = () => X.lanes - map.freeLanes;
    /**
     * Would these blocked lanes wall off the road at s? Across the whole road traffic leaves
     * `freeLanes` open; through a fork, each branch of two or more lanes keeps one open too.
     */
    function walled(set, s) {
      if (set.size > maxBlocked()) return true;
      const f = forks.length ? forkAt(s) : null;
      if (!f) return false;
      let left = 0;
      for (const l of set) if (l < f.k) left++;
      const right = set.size - left;
      return (f.k >= 2 && left >= f.k) || (X.lanes - f.k >= 2 && right >= X.lanes - f.k);
    }

    /**
     * Add one vehicle. With `flow`, traffic faster than the player arrives from behind instead of
     * appearing ahead, so slowing down never empties the road: it fills up from the mirror.
     */
    function spawnTraffic(sMin, sMax, attempts, flow = false) {
      const mixList = Object.entries(map.mix);
      for (let a = 0; a < attempts; a++) {
        const type = weighted(mixList, rngRun);
        const def = VEH[type];
        const lw = [];
        for (let i = 0; i < X.lanes; i++) lw.push([i, def.big ? Math.max(0.15, 3 - i * 1.3) : 1 + (i > 0 && i < X.lanes - 1 ? 0.3 : 0)]);
        const lane = weighted(lw, rngRun);
        const [lo, hi] = map.laneKmh;
        let kmh = lerp(lo, hi, X.lanes > 1 ? lane / (X.lanes - 1) : 0.5) * (0.92 + rngRun() * 0.16);
        if (def.cap) kmh = Math.min(kmh, def.cap * (0.92 + rngRun() * 0.08));
        let s = sMin + rngRun() * (sMax - sMin);
        if (flow && ms(kmh) > run.speed + 1.5) s = run.s - BEHIND + 4 + rngRun() * 16;
        if (laneClosed(lane, s, 900, 30)) continue;
        if (traffic.some((o) => occ(o).includes(lane) && Math.abs(o.s - s) < def.hl + o.hl + 16)) continue;
        if (walled(blockedLanes(null, s, def.hl, [lane]), s)) continue;
        addTraffic(type, lane, s, ms(kmh));
        return true;
      }
      return false;
    }
    function spawnOncoming(s) {
      const types = ['car', 'hatch', 'estate', 'suv', 'van', 'box', 'lorry'];
      const type = types[Math.floor(rngRun() * types.length)];
      const lane = Math.floor(rngRun() * X.lanes);
      const u = X.on0 + EDGE + (lane + 0.5) * X.laneW;
      if (oncoming.some((o) => o.lane === lane && Math.abs(o.s - s) < 30)) return;
      const def = VEH[type];
      const paint = def.big ? ['cab', Math.floor(rngRun() * PAINTS.cab)] : ['car', Math.floor(rngRun() * PAINTS.car)];
      const o = { type, lane, s, u, v: ms(def.big ? 85 : 100 + rngRun() * 30), paint, trim: 0 };
      o.mesh = meshFor(o);
      oncoming.push(o);
    }

    /** Can vehicle t start moving into lane L now? */
    function laneOk(t, L) {
      if (L < 0 || L >= X.lanes) return false;
      if (laneClosed(L, t.s, 120, 25)) return false;
      if (forks.length && forkBetween(t.lane, L, t.s, t.v * (map.signal + map.changeTime * 1.3) + 40)) return false;
      for (const o of traffic) {
        if (o === t) continue;
        if (!occ(o).includes(L) && o.pend !== L) continue;
        const ds = o.s - t.s;
        const need = t.hl + o.hl + (ds > 0 ? 6 + Math.max(0, t.v - o.v) * 1.5 : 8 + Math.max(0, o.v - t.v) * 2.5);
        if (Math.abs(ds) < need) return false;
      }
      if (walled(blockedLanes(t, t.s, t.hl, [...occ(t), L]), t.s)) return false;
      // Never cut in front of the player too late for them to react to the indicator.
      if (run && !run.attract && (state === 'running' || state === 'menu')) {
        if (Math.abs(baseU(run.s, run.u) - laneU(L)) < X.laneW / 2 + PW + 0.2) {
          const gap = t.s - t.hl - (run.s + PL);
          const react = Math.max(0, run.speed - t.v) * map.cutTime + 8;
          if (gap > -(t.hl + PL + 3) && gap < react) return false;
        }
      }
      return true;
    }

    function think(t, dt) {
      if (t.fixed) {
        t.target = t.v;
        return;
      }
      if (t.static) {
        t.target = 0;
        return;
      }
      if (t.wrecked) {
        t.target = 0;
        return;
      }
      // Follow whatever is ahead in our path (including the player and closed lanes).
      let gap = Infinity;
      let leadV = 0;
      for (const o of traffic) {
        if (o === t) continue;
        const ds = o.s - t.s;
        if (ds <= 0 || ds > 140) continue;
        if (Math.abs(o.u - t.u) > t.hw + o.hw + 0.3) continue;
        const g = ds - t.hl - o.hl;
        if (g < gap) {
          gap = g;
          leadV = o.v;
        }
      }
      // The player, if they are in our path. Drivers expect the car ahead to be doing motorway
      // speed, so a crawling player is noticed late; brake too hard and you get hit.
      let pGap = Infinity;
      if (run && (state === 'running' || state === 'crashing' || state === 'over')) {
        const ds = run.s - t.s;
        if (ds > 0 && ds < 140 && Math.abs(run.u - t.u) < t.hw + PW + 0.3) pGap = ds - t.hl - PL;
      }
      const zone = closedAhead(t.lane, t.s, 700);
      if (zone) {
        const g = zone.s0 - 8 - t.s - t.hl;
        if (g < gap) {
          gap = g;
          leadV = 0;
        }
      }
      let target = t.want;
      const safe = 5 + t.v * 0.9;
      if (gap < safe * 2.2) target = Math.min(target, leadV + (gap - safe) * 0.6);
      if (pGap < safe) target = Math.min(target, run.speed + (pGap - safe * 0.6) * 0.5);
      // Don't drive alongside others so that every lane is blocked: hang back instead.
      let rearmost = true;
      let aheadV = Infinity;
      const set = new Set(occ(t));
      addClosed(set, t.s, t.hl + map.wallGap);
      for (const o of traffic) {
        if (o === t || Math.abs(o.s - t.s) > t.hl + o.hl + map.wallGap) continue;
        for (const l of occ(o)) set.add(l);
        if (o.s < t.s) rearmost = false;
        else aheadV = Math.min(aheadV, o.v);
      }
      if (walled(set, t.s) && rearmost && aheadV < Infinity) target = Math.min(target, aheadV - 2);
      t.target = Math.max(0, target);

      // Lane changes.
      if (t.t >= 1 && t.sig <= 0 && t.cool <= 0 && t.def.change > 0) {
        let dir = 0;
        let urgent = false;
        // Heading for a fork in the narrower branch's lanes: lorries, and half the cars, move over
        // to the wider branch while they still can, so the narrow one is the quiet choice.
        const fk = forks.length ? forks.find((f) => f.s0 - t.s > 230 && f.s0 - t.s < 1000) : null;
        const fkSide = fk ? (t.lane < fk.k ? -1 : 1) : 0;
        const narrow = fk && (fkSide < 0 ? fk.k : X.lanes - fk.k) < X.lanes / 2 && (t.def.big || t.id % 2 === 0);
        if (zone) {
          dir = t.lane === 0 ? 1 : -1;
          urgent = true;
        } else if (narrow && rngRun() < dt * 2) dir = -fkSide;
        else if (pGap < safe * 1.6 && run.speed < t.v - 3 && rngRun() < dt * 3 * t.def.change) dir = rngRun() < 0.5 ? 1 : -1;
        else if (gap < 45 && leadV < t.want - 3 && rngRun() < dt * 1.2 * t.def.change) dir = rngRun() < 0.75 ? 1 : -1;
        else if (rngRun() < dt * map.changeRate * t.def.change) dir = rngRun() < 0.5 ? 1 : -1;
        if (dir) {
          const L = t.lane + dir;
          if (laneOk(t, L)) {
            t.sig = map.signal * (0.8 + rngRun() * 0.45) * (urgent ? 0.75 : 1) * (t.def.big ? 1.2 : 1);
            t.pend = L;
          } else t.cool = urgent ? 0.25 : 0.6 + rngRun();
        }
      }
    }

    function stepTraffic(dt, thinkNow, thinkDt) {
      for (const t of traffic) {
        if (thinkNow) think(t, thinkDt);
        if (t.sig > 0) {
          t.sig -= dt;
          if (t.sig <= 0) {
            if (t.pend >= 0 && laneOk(t, t.pend)) {
              t.from = t.lane;
              t.lane = t.pend;
              t.t = 0;
            } else t.cool = 0.8 + rngRun();
            t.pend = -1;
          }
        }
        if (t.t < 1) t.t = Math.min(1, t.t + dt / (map.changeTime * (t.def.big ? 1.3 : 1)));
        if (t.cool > 0) t.cool -= dt;
        const dv = t.target - t.v;
        t.v += clamp(dv, -(t.wrecked ? 9 : 7) * dt, 2.2 * dt);
        if (t.v < 0) t.v = 0;
        t.s += (t.v * dt) / stretch(t.s);
        if (t.fixed) t.nudgeV *= Math.exp(-3 * dt);
        else t.nudgeV += (-t.nudge * 5 - t.nudgeV * 3) * dt;
        t.nudge += t.nudgeV * dt;
        t.bu = uOf(t);
        t.u = trueU(t);
      }
      for (const o of oncoming) o.s -= (o.v * dt) / stretch(o.s);
    }

    // ================================================================ run state
    let state = 'menu'; // menu | running | paused | crashing | over
    let run = null;
    let clock = 0;
    let thinkAcc = 0;
    const baseSpeed = (s) => ms(map.startKmh + (map.maxKmh - map.startKmh) * (1 - Math.exp(-Math.max(0, s) / map.ramp)));
    /** Turn rate at full lock: limited by grip at speed, and by the steering at a crawl. */
    const yawMax = (v) => Math.min(1.2, GRIP / Math.max(1, v));
    /** Set the sideways speed by turning the car relative to the road. */
    function setVu(vu) {
      const r = run;
      r.head = Math.asin(clamp(vu / Math.max(1, r.speed), -0.5, 0.5));
      r.vu = r.speed * Math.sin(r.head);
    }

    function clearWorld() {
      dropChunks();
      for (const t of traffic) removeTraffic(t);
      for (const o of oncoming) removeTraffic(o);
      traffic = [];
      oncoming = [];
      cones = [];
      tunnels = [];
      works = [];
      forks = [];
      art.clearEffects();
    }
    function newRun(m, { attract = false, seed } = {}) {
      setMap(m);
      clearWorld();
      runSeed = seed != null ? seed >>> 0 : (Math.random() * 4294967295) >>> 0;
      rngRun = mulberry(runSeed);
      thinkAcc = 0;
      nextId = 1; // some choices go by a vehicle's number, so a seed always replays the same run
      rngRoad = mulberry((runSeed ^ 0x5bd1e995) >>> 0);
      bends = [];
      bendEnd = 0;
      bendH = 0;
      bendX = 0;
      hillK = m.hill.map(([a, l]) => ({ a, l, p: rngRoad() * Math.PI * 2 }));
      hillBase = m.hillBase || 0;
      nextTunnel = m.tunnels ? 700 + rngRun() * 500 : Infinity;
      nextWorks = m.works ? 1300 + rngRun() * 700 : Infinity;
      rngFork = mulberry((runSeed ^ 0x2545f491) >>> 0);
      forks = [];
      nextFork = m.forks ? (m.forks.first || 1800) + rngFork() * 900 : Infinity;
      const lane = Math.floor((X.lanes - 1) / 2);
      run = {
        attract,
        auto: attract,
        s: 0,
        u: laneU(lane),
        vu: 0,
        steer: 0,
        speed: baseSpeed(0),
        brake: false,
        time: 0,
        score: 0,
        near: 0,
        combo: 0,
        comboT: 0,
        bestCombo: 0,
        top: 0,
        scrapes: 0,
        conesHit: 0,
        overtakes: 0,
        shake: 0,
        grind: 0,
        lastNear: { t: -9, side: 0 },
        crash: null,
        head: 0,
        autoU: laneU(lane),
        autoBrake: false,
        fovKick: 0,
        slowT: 0,
        passedBy: 0,
        rearTTC: Infinity,
        lastHorn: -9,
      };
      zonesUpTo(0);
      // Fill the road ahead with traffic, leaving the first stretch clear.
      const far = spawnFar();
      for (let i = 0; i < MAX_TRAFFIC * 1.5 && liveCount() < targetCount(); i++) spawnTraffic(90, far, 1);
      for (let i = 0; i < 40; i++) spawnOncoming(-BEHIND + rngRun() * (far + BEHIND));
      camU = run.u;
      camHead = 0;
      ensureChunks(999);
      placeAll(0);
    }
    const spawnFar = () => Math.min(map.look.fogFar, 650) + 60;
    const liveCount = () => traffic.reduce((n, t) => n + (t.static ? 0 : 1), 0);
    // Capped so a 100-lane custom road stays playable.
    const MAX_TRAFFIC = 320;
    const targetCount = () => Math.min(MAX_TRAFFIC, Math.round(map.density * X.lanes * ((spawnFar() + BEHIND) / 1000)));

    function maintainTraffic() {
      const r = run;
      const far = spawnFar();
      const lostAhead = Math.max(map.look.fogFar, far) + 40;
      if (liveCount() < targetCount()) spawnTraffic(r.s + far - 140, r.s + far, 4, true);
      const kept = [];
      for (const t of traffic) {
        // Gone behind, or out of sight ahead and pulling away (that frees a slot for one from behind).
        const gone = t.s < r.s - BEHIND || (!t.static && (t.s > r.s + far + 400 || (t.s > r.s + lostAhead && t.v > r.speed)));
        if (gone) removeTraffic(t);
        else kept.push(t);
      }
      traffic = kept;
      const onTarget = Math.min(90, Math.round(map.density * 0.3 * X.lanes * ((far + BEHIND) / 1000)));
      if (oncoming.length < onTarget) spawnOncoming(r.s + far - rngRun() * 60);
      oncoming = oncoming.filter((o) => {
        if (o.s > r.s - BEHIND) return true;
        removeTraffic(o);
        return false;
      });
      cones = cones.filter((c) => c.s > r.s - BEHIND && (!c.pos || c.pos[1] > -50));
    }

    // ---------------------------------------------------------------- input
    const touch = { pointers: new Map(), steer: 0, brake: false };
    function readTouch() {
      let left = 0;
      let right = 0;
      for (const side of touch.pointers.values()) side < 0 ? left++ : right++;
      touch.brake = left > 0 && right > 0;
      touch.steer = touch.brake ? 0 : (right > 0 ? 1 : 0) - (left > 0 ? 1 : 0);
    }
    app.addEventListener(
      'pointerdown',
      (e) => {
        if (overlay.visible || state !== 'running' || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const rect = app.getBoundingClientRect();
        touch.pointers.set(e.pointerId, e.clientX - rect.left < rect.width / 2 ? -1 : 1);
        readTouch();
      },
      { signal },
    );
    const release = (e) => {
      if (touch.pointers.delete(e.pointerId)) readTouch();
    };
    window.addEventListener('pointerup', release, { signal });
    window.addEventListener('pointercancel', release, { signal });

    const keys = kit.keyboard(signal, (event) => {
      if (event.repeat) return;
      const k = event.code;
      if (k === 'Escape' || k === 'KeyP') {
        if (camMenu) camMenu.close();
        else if (state === 'running') pause();
        else if (state === 'paused') resume();
        return;
      }
      if (k === 'KeyM') {
        prefs.sound = prefs.sound === 'on' ? 'off' : 'on';
        storage.set('prefs', prefs);
        audio.set(prefs.sound === 'on' && state === 'running');
        toast(prefs.sound === 'on' ? 'Sound on' : 'Sound off');
        return;
      }
      if (overlay.visible) return;
      if (k === 'KeyC') {
        prefs.view = VIEWS[(VIEWS.indexOf(prefs.view) + 1) % VIEWS.length];
        storage.set('prefs', prefs);
        toast(`Camera: ${VIEW_NAMES[prefs.view]}`);
      }
    });
    kit.onHide(signal, () => state === 'running' && pause());

    // ================================================================ simulation
    function step(dt) {
      if (!run || state === 'paused') return;
      const r = run;
      clock += dt;
      thinkAcc += dt;
      const thinkNow = thinkAcc >= 1 / 30 - 1e-9;
      const thinkDt = thinkAcc;
      if (thinkNow) thinkAcc = 0;
      zonesUpTo(r.s + 1800);
      if (state === 'running' || state === 'menu') stepPlayer(dt, thinkNow);
      else stepCrash(dt);
      stepTraffic(dt, thinkNow, thinkDt);
      if (state === 'running') {
        collide(dt);
        hitCones();
      }
      stepCones(dt);
      if (thinkNow) maintainTraffic();
    }

    function stepPlayer(dt, thinkNow) {
      const r = run;
      r.time += dt;
      let input = 0;
      let brake = false;
      if (r.auto) {
        if (thinkNow) autopilot();
        input = autoSteerInput();
        brake = r.autoBrake;
      } else {
        if (keys.isDown('ArrowLeft', 'KeyA')) input -= 1;
        if (keys.isDown('ArrowRight', 'KeyD')) input += 1;
        input = clamp(input + touch.steer, -1, 1);
        brake = keys.isDown('ArrowDown', 'KeyS', 'Space') || touch.brake;
      }
      r.brake = brake;
      const base = baseSpeed(r.s);
      // Braking goes below the slowest traffic, so a queue ahead is always escapable; the traffic
      // behind is the price.
      const want = brake ? Math.min(base, ms(10)) : base;
      if (r.speed > want) r.speed = Math.max(want, r.speed - (brake ? 26 : 9) * dt);
      else r.speed = Math.min(want, r.speed + 7 * dt);
      // Steering turns the car; nothing straightens it but you. Let go and the wheel centres, but
      // the car keeps its heading, and on a bend the road turns away underneath it.
      const rate = input === 0 ? 8 : 5;
      r.steer += clamp(input - r.steer, -rate * dt, rate * dt);
      const v = r.speed;
      r.head = clamp(r.head + (r.steer * yawMax(v) - turnRate(r.s) * v) * dt, -0.5, 0.5);
      r.vu = v * Math.sin(r.head);
      r.u += r.vu * dt;
      barriers(dt);
      const wd = v * Math.cos(r.head) * dt;
      const prevS = r.s;
      r.s += wd / stretch(r.s);
      if (state === 'running' && forks.length) forkNose(prevS);
      if (state === 'running') {
        r.score += (wd * (v * 3.6)) / 100;
        r.top = Math.max(r.top, v);
        if (r.comboT > 0 && (r.comboT -= dt) <= 0) r.combo = 0;
        // Crawling loses the chain.
        if (v < base * 0.6) {
          r.slowT += dt;
          if (r.slowT > 0.8 && r.combo > 0) {
            r.combo = 0;
            r.comboT = 0;
            pop('Too slow · combo lost', 'bad');
          }
        } else r.slowT = 0;
      }
      r.shake = Math.max(0, r.shake - dt * 2.2);
      r.fovKick = Math.max(0, r.fovKick - dt * 3);
    }

    /**
     * The crash cushion at the front of a fork's island. Square on it ends the run; clip the
     * corner and you glance off into a branch.
     */
    function forkNose(prevS) {
      const r = run;
      for (const f of forks) {
        const c0 = f.sN - 3;
        if (!(prevS + PL < c0 && r.s + PL >= c0)) continue;
        const ov = PW + FORK_NOSE - Math.abs(r.u - f.uB);
        if (ov <= 0) return;
        const side = r.u < f.uB ? -1 : 1;
        if (ov > 0.55) {
          crash({ type: 'cushion', def: { name: 'crash cushion' }, v: 0, nudgeV: 0, static: true, cushion: true }, -side);
          return;
        }
        r.u = f.uB + side * (PW + FORK_NOSE);
        setVu(side * 3);
        r.speed = Math.max(ms(60), r.speed - 8);
        r.shake = Math.max(r.shake, 0.8);
        r.scrapes++;
        r.combo = 0;
        audio.scrape();
        pop('Clipped the cushion!', 'bad');
        return;
      }
    }

    /** Autopilot steering: head for r.autoU (a lane-frame position), allowing for the bend. */
    function autoSteerInput() {
      const r = run;
      const v = Math.max(3, r.speed);
      const f = forks.length ? forkAt(r.s) : null;
      const side = f ? forkSide(f, r.autoU) : 0;
      const target = r.autoU + (f ? side * forkO(f, r.s) : 0);
      const wantVu = clamp((target - r.u) * 2.5, -9, 9) + (f ? side * forkD1(f, r.s) * v : 0);
      const acc = clamp((wantVu - r.vu) * 5 + (f ? side * forkD2(f, r.s) * v * v : 0), -GRIP, GRIP);
      return clamp((acc / v + turnRate(r.s) * v) / yawMax(v), -1, 1);
    }

    function barriers(dt) {
      const r = run;
      let lo = X.uL + PW;
      let hi = X.uR - PW;
      const f = forks.length ? forkAt(r.s) : null;
      if (f) {
        // Through a fork the outer barriers move out with the branches, and the island's barriers
        // close off the middle.
        const o = forkO(f, r.s);
        lo -= o;
        hi += o;
        if (r.s >= f.sN && r.s <= f.sT) {
          if (r.u < f.uB) hi = Math.min(hi, f.uB - o + EDGE - PW);
          else lo = Math.max(lo, f.uB + o - EDGE + PW);
        }
      }
      r.grind = Math.max(0, r.grind - dt);
      if (r.u >= lo && r.u <= hi) return;
      const side = r.u < lo ? -1 : 1;
      r.u = side < 0 ? lo : hi;
      const impact = Math.abs(r.vu);
      if (state === 'crashing') {
        if (Math.sign(r.vu) === side) r.vu = -side * Math.min(4, impact * 0.35);
      } else if (Math.sign(r.vu) === side) setVu(-side * Math.min(4, impact * 0.35));
      if (state !== 'running') return;
      if (impact > 2.5 && r.grind <= 0) {
        r.speed -= Math.min(6, impact * 0.5);
        r.shake = Math.max(r.shake, 0.5);
        audio.scrape();
      }
      r.speed = Math.max(ms(60), r.speed - 5 * dt);
      r.grind = 0.25;
      if (Math.random() < 0.5) {
        const p = at(r.s, r.u + side * PW, 0.4);
        art.sparkBurst(p, 3, side);
      }
    }

    function collide() {
      const r = run;
      r.rearTTC = Infinity;
      for (const t of traffic) {
        const dx = t.u - r.u;
        const ds = t.s - r.s;
        const ox = PW + t.hw - Math.abs(dx);
        const oz = PL + t.hl - Math.abs(ds);
        if (oz > 0 && !t.touched) t.minGap = Math.min(t.minGap, -ox);
        if (ox > 0 && oz > 0) {
          const frontal = t.prevOz <= 0;
          if (frontal && ox > map.crashOverlap) {
            // Square into the back of something ends the run; something square into the back of
            // us spins us out if it was much faster, or just shunts us along.
            if (ds > 0) {
              crash(t, dx, false);
              return;
            }
            if (t.v - r.speed > ms(REAR_SPIN)) {
              crash(t, dx, true);
              return;
            }
            shunt(t, t.v - r.speed);
          } else contact(t, frontal ? 'clip' : 'side', dx, ox, ds);
        }
        t.prevOx = ox;
        t.prevOz = oz;
        // Warn about anything closing fast from behind in our path.
        if (ds < 0 && ox > -0.3 && t.v > r.speed + 2) r.rearTTC = Math.min(r.rearTTC, Math.max(0, -ds - PL - t.hl) / (t.v - r.speed));
        if (t.wasAhead === false && ds > 0) r.passedBy++;
        t.wasAhead = ds > 0;
        if (!t.passed && ds < -(PL + t.hl)) {
          t.passed = true;
          r.overtakes++;
          if (!t.touched && t.minGap < NEAR && r.speed - t.v > ms(25)) nearMiss(t, Math.max(0, t.minGap), Math.sign(dx) || 1);
        }
      }
      if (r.rearTTC < 1.6 && clock - r.lastHorn > 2.5) {
        r.lastHorn = clock;
        audio.horn();
      }
    }

    function shunt(t, closing) {
      const r = run;
      t.s = r.s - PL - t.hl - 0.05;
      t.bu = uOf(t);
      t.u = trueU(t);
      t.touched = true;
      if (clock - t.lastHit > 0.35) {
        t.lastHit = clock;
        const dv = Math.max(0, closing);
        r.speed += dv * 0.6;
        t.v = Math.max(0, t.v - dv * 0.7);
        t.target = Math.min(t.target, r.speed - 1);
        r.shake = Math.max(r.shake, 0.7);
        r.scrapes++;
        if (r.combo > 0) pop('Combo lost', 'bad');
        r.combo = 0;
        r.comboT = 0;
        pop('Shunted!', 'warn');
        audio.scrape();
        art.sparkBurst(at(r.s - PL, r.u, 0.5), 12, 0);
      }
    }

    function contact(t, kind, dx, ox, ds) {
      const r = run;
      const dir = dx > 0 ? 1 : -1; // the vehicle is on this side of us
      r.u -= dir * (ox + 0.02);
      t.nudgeV += dir * (kind === 'clip' ? 2.2 : 1.2);
      t.touched = true;
      if (clock - t.lastHit > 0.35) {
        t.lastHit = clock;
        r.speed *= kind === 'clip' ? 0.88 : 0.95;
        if (ds < 0) t.target = Math.min(t.target, r.speed - 2);
        setVu(-dir * Math.max(2.5, Math.abs(r.vu) * 0.6));
        r.shake = Math.max(r.shake, kind === 'clip' ? 0.8 : 0.45);
        r.scrapes++;
        if (r.combo > 0) pop('Combo lost', 'bad');
        r.combo = 0;
        r.comboT = 0;
        pop(kind === 'clip' ? 'Clipped!' : 'Paint swap!', 'warn');
        audio.scrape();
        const p = at(r.s + clamp(ds, -PL, PL), r.u + dir * PW, 0.6);
        art.sparkBurst(p, 14, dir);
      } else r.speed = Math.max(ms(60), r.speed - 3 * SUB);
      barriers(0);
    }

    function nearMiss(t, gap, side) {
      const r = run;
      const q = 1 - gap / NEAR;
      let label = gap < 0.35 ? 'Razor!' : gap < 0.75 ? 'Close!' : 'Near miss';
      let pts = (50 + 150 * q) * ((r.speed * 3.6) / 100);
      if (t.def.big) pts *= 1.5;
      if (clock - r.lastNear.t < 0.3 && r.lastNear.side !== side) {
        pts *= 2;
        label = 'Threaded it!';
      }
      r.lastNear = { t: clock, side };
      const mult = 1 + Math.min(9, r.combo);
      pts = Math.round(pts * mult);
      r.score += pts;
      r.near++;
      r.combo++;
      r.comboT = COMBO_TIME;
      r.bestCombo = Math.max(r.bestCombo, r.combo);
      r.fovKick = Math.min(1, r.fovKick + 0.6);
      pop(`${label} +${pts.toLocaleString('en-US')}`, gap < 0.35 ? 'razor' : 'good');
      audio.whoosh(q);
    }

    function crash(t, dx, rear = false) {
      const r = run;
      state = 'crashing';
      const closing = Math.round(Math.abs(t.v - r.speed) * 3.6);
      const spin = (dx > 0 ? -1 : 1) * (rear ? 6 + Math.random() * 3 : 3 + Math.random() * 3);
      r.crash = { t: 0, by: t, rear, closing, kmh: Math.round(r.speed * 3.6), spin, yaw: 0, y: 0, vy: rear ? 1.5 : 2 + r.speed * 0.05, roll: 0 };
      if (rear) {
        const vp = r.speed;
        r.speed = Math.max(r.speed, t.v * 0.75);
        t.v = Math.max(0, (t.v + vp) * 0.4);
      } else t.v += r.speed * 0.3;
      t.nudgeV += Math.sign(dx || 1) * 3;
      t.wrecked = !t.static;
      r.vu = -Math.sign(dx || 1) * 4;
      r.shake = 1.6;
      r.combo = 0;
      flashEl.classList.remove('is-on');
      void flashEl.offsetWidth;
      flashEl.classList.add('is-on');
      const p = at(r.s + (rear ? -PL : PL), r.u + dx * 0.5, 0.8);
      art.sparkBurst(p, 60, 0);
      art.crashSmoke(p);
      audio.crash();
      pop(rear ? 'Spun out!' : 'Wrecked!', 'bad');
    }

    function stepCrash(dt) {
      const r = run;
      const c = r.crash;
      if (!c) return;
      c.t += dt;
      r.speed = Math.max(0, r.speed - 24 * dt);
      r.s += r.speed * dt;
      r.vu *= Math.exp(-2 * dt);
      r.u += r.vu * dt;
      barriers(dt);
      c.vy -= 22 * dt;
      c.y += c.vy * dt;
      if (c.y < 0) {
        c.y = 0;
        c.vy = Math.abs(c.vy) > 2 ? -c.vy * 0.3 : 0;
      }
      c.yaw += c.spin * dt;
      c.spin *= Math.exp(-1.6 * dt);
      c.roll = Math.sin(c.t * 9) * Math.exp(-c.t * 2) * 0.25;
      r.shake = Math.max(0, r.shake - dt * 1.5);
      if (c.t < 1.2 && Math.random() < 0.5) {
        const p = at(r.s, r.u, 0.6);
        art.wreckSmoke(p);
      }
      if (state === 'crashing' && c.t > 1.7) gameOver();
    }

    // ---------------------------------------------------------------- cones
    function hitCones() {
      const r = run;
      for (const c of cones) {
        if (c.hit) continue;
        const ds = c.s - r.s;
        if (ds > PL + 0.3 || ds < -PL - 0.3) continue;
        if (Math.abs(c.u - r.u) > PW + 0.22) continue;
        c.hit = true;
        const p = at(c.s, c.u, 0);
        const dx = rdx(c.s);
        const n = Math.sqrt(1 + dx * dx);
        const side = Math.sign(c.u - r.u) || 1;
        c.pos = p;
        c.vel = [(dx / n) * r.speed * 0.75 + (side / n) * (2 + Math.random() * 4), 4 + Math.random() * 5, (-1 / n) * r.speed * 0.75 + ((side * dx) / n) * 3];
        c.rot = [0, 0, 0];
        c.spin = [(Math.random() - 0.5) * 20, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 20];
        r.speed *= 0.985;
        r.conesHit++;
        r.score += 10;
        r.shake = Math.max(r.shake, 0.2);
        audio.cone();
        if (r.conesHit % 5 === 1) pop('Cone!', 'cone');
      }
    }
    function stepCones(dt) {
      for (const c of cones) {
        if (!c.pos) continue;
        c.vel[1] -= 20 * dt;
        for (let i = 0; i < 3; i++) {
          c.pos[i] += c.vel[i] * dt;
          c.rot[i] += c.spin[i] * dt;
        }
        const floor = ry(-c.pos[2]);
        if (c.pos[1] < floor && c.vel[1] < 0) {
          c.pos[1] = floor;
          c.vel[1] *= -0.35;
          c.vel[0] *= 0.6;
          c.vel[2] *= 0.6;
          c.spin = c.spin.map((v) => v * 0.6);
        }
      }
    }

    // ---------------------------------------------------------------- autopilot (attract mode and tests)
    function predictU(t, tau) {
      const ct = map.changeTime * (t.def.big ? 1.3 : 1);
      if (t.t < 1) return lerp(laneU(t.from), laneU(t.lane), ease(Math.min(1, t.t + tau / ct)));
      if (t.sig > 0 && t.pend >= 0) {
        if (tau < t.sig) return t.bu;
        return lerp(laneU(t.lane), laneU(t.pend), ease(Math.min(1, (tau - t.sig) / ct)));
      }
      return t.bu;
    }
    function autopilot() {
      const r = run;
      const bu = baseU(r.s, r.u);
      // A fork ahead: lanes on the far side of its split are a wall from the cushion on.
      const fork = forks.find((f) => f.s0 - r.s < 450 && r.s < f.s1);
      const mySide = fork ? (forkAt(r.s) === fork ? forkSide(fork, r.u) || -1 : bu < fork.uB ? -1 : 1) : 0;
      const cands = [];
      for (let i = 0; i < X.lanes; i++) cands.push(laneU(i));
      let lo = X.uL + PW + 0.2;
      let hi = X.uR - PW - 0.2;
      if (fork && r.s > fork.s0 - 60) {
        if (mySide < 0) hi = Math.min(hi, fork.uB - X.laneW / 2);
        else lo = Math.max(lo, fork.uB + X.laneW / 2);
      }
      cands.push(clamp(bu, lo, hi));
      // Before the split, lean towards the branch with more lanes and less slow traffic in it.
      let prefer = 0;
      if (fork && r.s < fork.s0 - 30) {
        const rate = (side) => {
          const lanes = side < 0 ? fork.k : X.lanes - fork.k;
          let slow = 0;
          for (const t of traffic) {
            if (t.s < r.s || t.s > fork.sN + 350) continue;
            if ((t.lane < fork.k ? -1 : 1) !== side) continue;
            if (t.static || t.v < r.speed - 8) slow += t.def.big ? 1.5 : 1;
          }
          return lanes * 2 - (slow * 6) / lanes;
        };
        prefer = rate(-1) >= rate(1) ? -1 : 1;
      }
      let best = null;
      for (const cu of cands) {
        const tl = 0.2 + 0.55 * Math.sqrt(Math.abs(cu - bu));
        let hit = Infinity;
        for (const t of traffic) {
          const ds = t.s - r.s;
          if (ds < -(PL + t.hl + 2) || ds > 300) continue;
          const vr = r.speed - t.v;
          const m = PL + t.hl + 1.5;
          let t0;
          let t1;
          if (vr > 0.5) {
            t0 = (ds - m) / vr;
            t1 = (ds + m) / vr;
          } else if (Math.abs(ds) < m + 4) {
            t0 = 0;
            t1 = 3;
          } else continue;
          if (t1 < 0 || t0 > 5) continue;
          t0 = Math.max(0, t0);
          t1 = Math.min(5, t1);
          for (let k = 0; k <= 5; k++) {
            const tau = t0 + ((t1 - t0) * k) / 5;
            const pu = bu + (cu - bu) * Math.min(1, tau / tl);
            const tu = predictU(t, tau);
            const tuNow = t.sig > 0 && t.pend >= 0 ? Math.min(Math.abs(pu - tu), Math.abs(pu - t.bu)) : Math.abs(pu - tu);
            if (tuNow < PW + t.hw + 0.45) {
              hit = Math.min(hit, tau);
              break;
            }
          }
        }
        // Closed lanes count as a wall where the cones start.
        for (const z of works) {
          if (z.s1 < r.s - 5 || z.s0 - r.s > 400) continue;
          if (Math.abs(cu - laneU(z.lane)) > X.laneW / 2 + PW - 0.3) continue;
          hit = Math.min(hit, Math.max(0.05, (z.s0 - 25 - r.s) / Math.max(5, r.speed)));
        }
        if (fork && (cu - fork.uB) * mySide < 0) hit = Math.min(hit, r.s < fork.sN - 40 ? Math.max(0.05, (fork.sN - 40 - r.s) / Math.max(5, r.speed)) : 0.05);
        let score = (hit === Infinity ? 100 : hit * 10) - Math.abs(cu - bu) * 0.4;
        if (prefer && (cu - fork.uB) * prefer > 0) score += 12;
        if (!best || score > best.score) best = { cu, hit, score };
      }
      r.autoU = best.cu;
      r.autoBrake = best.hit < 2.2;
    }


    // ---------------------------------------------------------------- sound (synthesised, off by default)
    const audio = (() => {
      let ac = null;
      let master;
      let eng1;
      let eng2;
      let engGain;
      let windGain;
      let windFilter;
      let noise;
      let enabled = false;
      function init() {
        if (ac) return true;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.4;
        master.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 650;
        engGain = ac.createGain();
        engGain.gain.value = 0;
        eng1 = ac.createOscillator();
        eng1.type = 'sawtooth';
        eng2 = ac.createOscillator();
        eng2.type = 'square';
        const g2 = ac.createGain();
        g2.gain.value = 0.4;
        eng1.connect(lp);
        eng2.connect(g2).connect(lp);
        lp.connect(engGain).connect(master);
        eng1.start();
        eng2.start();
        const wind = ac.createBufferSource();
        wind.buffer = noise;
        wind.loop = true;
        windFilter = ac.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.Q.value = 0.6;
        windGain = ac.createGain();
        windGain.gain.value = 0;
        wind.connect(windFilter).connect(windGain).connect(master);
        wind.start();
        return true;
      }
      function burst(dur, type, f0, f1, gain) {
        if (!ac || !enabled) return;
        const t = ac.currentTime;
        const src = ac.createBufferSource();
        src.buffer = noise;
        const f = ac.createBiquadFilter();
        f.type = type;
        f.frequency.setValueAtTime(f0, t);
        f.frequency.exponentialRampToValueAtTime(f1, t + dur);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f).connect(g).connect(master);
        src.start(t, Math.random());
        src.stop(t + dur + 0.05);
      }
      return {
        set(on) {
          enabled = on && init();
          if (!ac) return;
          if (enabled) ac.resume();
          else ac.suspend();
        },
        update(v, running) {
          if (!ac || !enabled) return;
          const t = ac.currentTime;
          const kmh = v * 3.6;
          const rpm = 0.25 + ((kmh % 75) / 75) * 0.75;
          eng1.frequency.setTargetAtTime(45 + rpm * 85 + kmh * 0.12, t, 0.06);
          eng2.frequency.setTargetAtTime((45 + rpm * 85 + kmh * 0.12) * 0.5, t, 0.06);
          engGain.gain.setTargetAtTime(running ? 0.12 : 0, t, 0.15);
          const w = clamp(kmh / 360, 0, 1);
          windGain.gain.setTargetAtTime(running ? 0.03 + w * w * 0.22 : 0, t, 0.2);
          windFilter.frequency.setTargetAtTime(500 + w * 1600, t, 0.2);
        },
        whoosh(q) {
          burst(0.38, 'bandpass', 2600, 380, 0.25 + q * 0.35);
        },
        scrape() {
          burst(0.25, 'highpass', 3200, 1800, 0.3);
        },
        cone() {
          burst(0.12, 'bandpass', 900, 500, 0.25);
        },
        horn() {
          if (!ac || !enabled) return;
          const t = ac.currentTime;
          const g = ac.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.09, t + 0.03);
          g.gain.setValueAtTime(0.09, t + 0.38);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
          g.connect(master);
          for (const f of [392, 494]) {
            const o = ac.createOscillator();
            o.type = 'square';
            o.frequency.value = f;
            o.connect(g);
            o.start(t);
            o.stop(t + 0.5);
          }
        },
        crash() {
          burst(1.3, 'lowpass', 1600, 90, 0.9);
          burst(0.5, 'highpass', 4000, 2000, 0.35);
        },
        close() {
          if (ac) ac.close();
        },
      };
    })();

    // ================================================================ HUD & overlays
    function toast(text) {
      kit.toast(root, text);
    }
    function pop(text, kind) {
      if (!run || run.attract) return;
      const el = h('div', { class: `fl-pop fl-pop--${kind}` }, text);
      popsEl.prepend(el);
      while (popsEl.children.length > 2) popsEl.lastChild.remove();
      setTimeout(() => el.remove(), 1300);
    }
    const fmt = (n) => Math.round(n).toLocaleString('en-US');
    function bestFor(id) {
      return bests[id] || { score: 0, dist: 0 };
    }
    function updateHud() {
      if (!run) return;
      hud.set('score', fmt(run.score));
      hud.set('dist', `${(run.s / 1000).toFixed(2)} km`);
      hud.set('best', fmt(Math.max(bestFor(bestKey(map)).score, run.attract ? 0 : run.score)));
    }
    function showBanner() {
      bannerEl.replaceChildren(h('b', {}, map.name), h('span', {}, `${map.tier} · ${map.lanes} lanes`));
      bannerEl.classList.remove('is-on');
      void bannerEl.offsetWidth;
      bannerEl.classList.add('is-on');
    }

    // The road cards on the start screen take their picture and colours from the look.
    let cards = [];
    function dressCards() {
      for (const { btn, swatch, m } of cards) {
        const [a, b] = art.ui(m);
        btn.style.setProperty('--fl-a', a);
        btn.style.setProperty('--fl-b', b);
        swatch.innerHTML = art.swatch(m);
      }
    }

    function mapPicker() {
      const wrap = h('div', { class: 'fl-maps', role: 'radiogroup', 'aria-label': 'Road' });
      const buttons = MAPS.map((m) => {
        const b = bestFor(m.id);
        const pips = h('span', { class: 'fl-pips', 'aria-label': `Difficulty ${m.level} of 5` }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= m.level ? 'is-on' : '' })));
        const btn = h(
          'button',
          {
            class: 'fl-map',
            type: 'button',
            role: 'radio',
            'aria-checked': String(m.id === prefs.map),
            onclick: () => pick(btn, m),
          },
          h('span', { class: 'fl-map__swatch' }),
          h('span', { class: 'fl-map__text' }, h('b', {}, m.name), h('small', {}, m.blurb)),
          h('span', { class: 'fl-map__meta' }, h('span', { class: 'fl-map__tier' }, m.tier), pips, h('small', {}, b.score ? `Best ${fmt(b.score)}` : 'No runs yet')),
        );
        return btn;
      });
      // Your own road, with a button into the road maker.
      const cb = bestFor(customKey(custom));
      const customBtn = h(
        'button',
        {
          class: 'fl-map fl-map--custom',
          type: 'button',
          role: 'radio',
          'aria-checked': String(prefs.map === 'custom'),
          onclick: () => pick(customBtn, customRoad),
        },
        h('span', { class: 'fl-map__swatch' }),
        h('span', { class: 'fl-map__text' }, h('b', {}, custom.name), h('small', {}, customRoad.blurb)),
        h('span', { class: 'fl-map__meta' }, h('span', { class: 'fl-map__tier' }, 'Custom'), h('small', {}, cb.score ? `Best ${fmt(cb.score)}` : 'No runs yet')),
      );
      buttons.push(customBtn);
      cards = buttons.map((btn, i) => ({ btn, swatch: btn.querySelector('.fl-map__swatch'), m: MAPS[i] || customRoad }));
      dressCards();
      function pick(btn, m) {
        prefs.map = m.id;
        for (const other of buttons) other.setAttribute('aria-checked', String(other === btn));
        storage.set('prefs', prefs);
        newRun(m, { attract: true });
      }
      const edit = h('button', { class: 'btn btn--secondary fl-edit', type: 'button', onclick: showEditor }, 'Road maker');
      wrap.append(...buttons.slice(0, -1), h('div', { class: 'fl-custom' }, customBtn, edit));
      return wrap;
    }

    // ---------------------------------------------------------------- road maker
    let editorOpen = false;
    function showEditor() {
      editorOpen = true;
      const draft = cleanCustom(custom);
      let previewTimer = 0;
      // Save as you go; rebuild the road behind the panel once the sliders settle.
      const commit = () => {
        custom = cleanCustom(draft);
        customRoad = customMap(custom);
        storage.set('custom', custom);
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => {
          if (editorOpen && state === 'menu') newRun(customRoad, { attract: true });
        }, 350);
      };
      prefs.map = 'custom';
      storage.set('prefs', prefs);
      newRun(customRoad, { attract: true });
      const leave = (then) => () => {
        clearTimeout(previewTimer);
        custom = cleanCustom(draft);
        customRoad = customMap(custom);
        storage.set('custom', custom);
        editorOpen = false;
        then();
      };
      overlay.show({
        title: 'Road maker',
        text: 'The same settings the built-in roads use. Saved on this computer as you go.',
        content: editorForm(draft, commit),
        buttons: [
          { label: 'Drive', primary: true, onClick: leave(() => start()) },
          { label: 'Back', onClick: leave(showStart) },
        ],
      });
    }
    function editorForm(draft, commit) {
      const rows = new Map();
      const nameIn = h('input', {
        type: 'text',
        class: 'fl-ed-name',
        maxlength: 28,
        value: draft.name,
        'aria-label': 'Road name',
        oninput: () => {
          draft.name = nameIn.value;
          commit();
        },
      });
      const scenery = h(
        'select',
        {
          class: 'fl-ed-select',
          'aria-label': 'Scenery',
          onchange: () => {
            draft.scenery = scenery.value;
            commit();
          },
        },
        MAPS.map((m) => h('option', { value: m.id, selected: m.id === draft.scenery }, `${m.name} scenery`)),
      );
      const artIn = h(
        'select',
        {
          class: 'fl-ed-select',
          'aria-label': 'Art style',
          onchange: () => {
            draft.art = artIn.value;
            commit();
          },
        },
        ART.map(([id, label]) => h('option', { value: id, selected: id === (draft.art || 'match') }, id === 'match' ? 'Art style: match the scenery' : `Art style: ${label}`)),
      );
      const refresh = () => {
        nameIn.value = draft.name;
        scenery.value = draft.scenery;
        artIn.value = draft.art || 'match';
        for (const [id, r] of rows) {
          const v = getField(draft, id);
          r.range.value = v;
          r.num.value = v;
        }
      };
      const load = (c) => {
        Object.assign(draft, { art: 'match' }, c, { mix: { ...c.mix } });
        refresh();
        commit();
      };
      const presets = h(
        'div',
        { class: 'fl-ed-presets' },
        h('span', {}, 'Start from'),
        MAPS.map((m) => h('button', { type: 'button', class: 'fl-ed-chip', style: `--fl-a:${art.ui(m)[0]}`, onclick: () => load(customFrom(m.id)) }, m.name)),
      );
      const row = (f) => {
        const set = (v) => {
          if (!Number.isFinite(v)) v = getField(draft, f.id);
          v = +clamp(Math.round(v / f.step) * f.step, f.min, f.max).toFixed(2);
          setField(draft, f.id, v);
          range.value = v;
          num.value = v;
          commit();
        };
        const range = h('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: getField(draft, f.id), 'aria-label': f.label, oninput: () => set(+range.value) });
        const num = h('input', { type: 'number', min: f.min, max: f.max, step: f.step, value: getField(draft, f.id), 'aria-label': `${f.label} value`, onchange: () => set(+num.value) });
        rows.set(f.id, { range, num });
        return h('label', { class: 'fl-ed-row', 'data-field': f.id, title: f.hint || null }, h('span', {}, f.label, f.unit ? h('small', {}, ` ${f.unit}`) : null), num, range);
      };
      const groups = [...new Set(CUSTOM_FIELDS.map((f) => f.group))].map((g) =>
        h('fieldset', { class: `fl-ed-group${g === 'Traffic mix' ? ' fl-ed-group--mix' : ''}` }, h('legend', {}, g), CUSTOM_FIELDS.filter((f) => f.group === g).map(row)),
      );
      // Share a road as a short code.
      const code = h('input', { type: 'text', class: 'fl-ed-code', placeholder: 'Paste a road code here', 'aria-label': 'Road code', spellcheck: 'false' });
      const getCode = h('button', {
        type: 'button',
        class: 'fl-ed-chip',
        onclick: () => {
          code.value = customCode(cleanCustom(draft));
          code.select();
          try {
            navigator.clipboard.writeText(code.value).then(() => toast('Road code copied'), () => toast('Select the code and copy it'));
          } catch {
            toast('Select the code and copy it');
          }
        },
      }, 'Get code');
      const useCode = h('button', {
        type: 'button',
        class: 'fl-ed-chip',
        onclick: () => {
          const c = parseCode(code.value);
          if (!c) {
            toast("That isn't a Fast Lane road code");
            return;
          }
          load(c);
          toast(`Loaded ${c.name}`);
        },
      }, 'Load code');
      return h(
        'div',
        { class: 'fl-editor' },
        // Art styles are comic-book ones. In the classic look the setting is kept but not shown.
        h('div', { class: 'fl-ed-top' }, nameIn, scenery, art.id === 'comic' ? artIn : null),
        presets,
        h('div', { class: 'fl-ed-groups' }, groups),
        h('div', { class: 'fl-ed-share' }, code, getCode, useCode),
      );
    }

    function showStart() {
      state = 'menu';
      audio.set(false);
      app.classList.remove('is-playing');
      const m = mapById(prefs.map);
      newRun(m, { attract: true });
      overlay.show({
        title: 'Fast Lane',
        text: 'Speed only climbs. Skim traffic for near-miss points. Scrapes cost speed; a square hit ends the run, and so does crawling until the traffic behind runs into you.',
        content: mapPicker(),
        options: [
          { id: 'sound', label: 'Sound', value: prefs.sound, choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
          { id: 'quality', label: 'Graphics', value: prefs.quality, choices: [{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }] },
          { id: 'look', label: 'Look', value: prefs.look, choices: LOOK_IDS.map((id) => ({ value: id, label: LOOK_FILES[id].name })) },
        ],
        buttons: [
          { label: 'Drive', primary: true, onClick: (values) => start(values) },
          { label: `Camera: ${VIEW_NAMES[prefs.view]}`, onClick: (values) => (keepOptions(values), showCameras(showStart)) },
          { label: 'Menu', onClick: exit },
        ],
      });
      // Change the look as soon as it is picked, so you can see what you are choosing.
      lookButtons().forEach((btn, i) => btn.addEventListener('click', () => LOOK_IDS[i] !== prefs.look && setLook(LOOK_IDS[i])));
    }

    /** Save what is picked on the start screen. */
    function keepOptions(values) {
      const qualityChanged = values.quality && values.quality !== prefs.quality;
      // The look is not taken from here: it was already changed, or failed to load, when picked.
      prefs = { ...prefs, ...values, look: prefs.look };
      storage.set('prefs', prefs);
      if (qualityChanged) applyQuality();
    }

    // ---------------------------------------------------------------- camera menu
    // A panel at the side, with the road in full view beside it through the camera being changed. From
    // the start screen the demo car keeps driving behind it; from the pause screen it is your own run,
    // stopped where it was.
    let camMenu = null; // { back, fast }: open when set. `fast` shows the view as at top speed
    function showCameras(back) {
      camMenu = { back, fast: false };
      const close = () => {
        camMenu = null;
        back();
      };
      const sliders = h('div', { class: 'fl-cam-rows' });
      const note = h('p', { class: 'fl-cam-note', role: 'status' });
      const reset = h('button', {
        type: 'button',
        class: 'fl-ed-chip',
        onclick: () => {
          prefs.cams[prefs.view] = {};
          changed(false);
          fill();
        },
      });
      const tabs = VIEWS.map((v) =>
        h('button', {
          type: 'button',
          class: 'kit-seg__btn',
          role: 'radio',
          onclick: () => {
            prefs.view = v;
            changed(false);
            fill();
          },
        }, VIEW_NAMES[v]),
      );
      function changed(fast) {
        camMenu.fast = fast;
        note.textContent = fast ? 'Shown as at 360 km/h' : '';
        tuneCams();
        storage.set('prefs', prefs);
        reset.disabled = !Object.keys(prefs.cams[prefs.view]).length;
      }
      function fill() {
        const view = prefs.view;
        tabs.forEach((tab, i) => tab.setAttribute('aria-checked', String(VIEWS[i] === view)));
        reset.textContent = `Reset ${VIEW_NAMES[view]}`;
        sliders.replaceChildren(
          ...CAM_FIELDS[view].map(([id, label, unit, min, max, step, hint, fast]) => {
            const digits = (String(step).split('.')[1] || '').length;
            const show = () => {
              const x = +cams[view][id].toFixed(digits);
              range.value = x;
              num.value = x;
            };
            const set = (value) => {
              if (!Number.isFinite(value)) return show();
              prefs.cams[view][id] = clamp(value, min, max);
              changed(!!fast);
              show();
            };
            const range = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => set(+range.value) });
            const num = h('input', { type: 'number', min, max, step, 'aria-label': `${label} value`, onchange: () => set(num.value === '' ? NaN : +num.value) });
            show();
            return h('label', { class: 'fl-ed-row', 'data-field': id, title: hint || null }, h('span', {}, label, h('small', {}, ` ${unit}`)), num, range);
          }),
        );
      }
      const content = h('div', { class: 'fl-cams' }, h('div', { class: 'kit-seg', role: 'radiogroup', 'aria-label': 'Camera' }, tabs), sliders, h('div', { class: 'fl-cam-foot' }, reset, note));
      // The keyboard helper leaves form fields alone, so Esc has to be caught here as well.
      content.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      });
      camMenu.close = close;
      changed(false);
      fill();
      overlay.show({ title: 'Camera', content, buttons: [{ label: 'Done', primary: true, onClick: close }] });
    }

    function start(values) {
      camMenu = null;
      if (values) keepOptions(values);
      const m = mapById(prefs.map);
      newRun(m);
      overlay.hide();
      state = 'running';
      touch.pointers.clear();
      readTouch();
      audio.set(prefs.sound === 'on');
      app.classList.add('is-playing');
      helpEl.classList.remove('is-gone');
      clearTimeout(helpTimer);
      helpTimer = setTimeout(() => helpEl.classList.add('is-gone'), 7000);
      showBanner();
      updateHud();
    }
    let helpTimer = 0;

    function pause() {
      if (state !== 'running') return;
      state = 'paused';
      audio.set(false);
      showPaused();
    }
    function showPaused() {
      overlay.show({
        title: 'Paused',
        text: `${map.name} · ${(run.s / 1000).toFixed(2)} km · ${fmt(run.score)} points`,
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => start() },
          { label: `Camera: ${VIEW_NAMES[prefs.view]}`, onClick: () => showCameras(showPaused) },
          { label: 'Change road', onClick: showStart },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    function resume() {
      if (state !== 'paused') return;
      overlay.hide();
      state = 'running';
      touch.pointers.clear();
      readTouch();
      audio.set(prefs.sound === 'on');
    }

    function gameOver() {
      const r = run;
      state = 'over';
      audio.set(false);
      app.classList.remove('is-playing');
      const key = bestKey(map);
      const prev = bestFor(key);
      const record = r.score > prev.score;
      bests[key] = { score: Math.max(prev.score, Math.round(r.score)), dist: Math.max(prev.dist, Math.round(r.s)) };
      storage.set('bests', bests);
      updateHud();
      const by = r.crash.by;
      const what = by.cushion ? 'the crash cushion where the road splits' : by.static ? 'the roadworks truck' : `the back of a ${by.def.name}`;
      const how = r.crash.rear
        ? `A ${by.def.name} ran into the back of you, ${r.crash.closing} km/h faster than you.`
        : `You hit ${what} at ${r.crash.kmh} km/h.`;
      overlay.show({
        kicker: record ? 'New best!' : map.name,
        title: `${fmt(r.score)} points`,
        text: how,
        stats: [
          ['Distance', `${(r.s / 1000).toFixed(2)} km`],
          ['Top speed', `${Math.round(r.top * 3.6)} km/h`],
          ['Near misses', String(r.near)],
          ['Best chain', String(r.bestCombo)],
        ],
        buttons: [
          { label: 'Drive again', primary: true, onClick: () => start() },
          { label: 'Change road', onClick: showStart },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ rendering
    let camU = 0;
    let camHead = 0;
    const fwd = [0, 0, 0];
    const look = new THREE.Vector3();
    const tmp = [0, 0, 0];
    const tmp2 = [0, 0, 0];
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
    let W = 1;
    let H = 1;

    function placeVehicle(group, s, u, yawExtra, flip) {
      const p = at(s, u, 0, tmp);
      group.position.set(p[0], p[1], p[2]);
      group.rotation.set(pitchAt(s) * (flip ? -1 : 1), yawAt(s) + yawExtra + (flip ? Math.PI : 0), 0);
    }
    function placeAll(dt) {
      const r = run;
      const vis = map.look.fogFar + 30;
      const blink = clock % 0.66 < 0.36;
      for (const t of traffic) {
        const ds = t.s - r.s;
        const g = t.mesh.group;
        g.visible = ds < vis && ds > -BEHIND;
        if (!g.visible) continue;
        const ct = map.changeTime * (t.def.big ? 1.3 : 1);
        let dudt = t.t < 1 ? ((laneU(t.lane) - laneU(t.from)) * 6 * t.t * (1 - t.t)) / ct : 0;
        const f = forks.length ? forkAt(t.s) : null;
        if (f) dudt += (t.lane < f.k ? -1 : 1) * forkD1(f, t.s) * t.v;
        placeVehicle(g, t.s, t.u, -Math.atan2(dudt + t.nudgeV * 0.4, Math.max(5, t.v)), false);
        const dir = t.sig > 0 ? Math.sign(t.pend - t.lane) : t.t < 1 ? Math.sign(t.lane - t.from) : 0;
        const hazard = t.wrecked;
        t.mesh.ind[0].visible = blink && (hazard || dir < 0);
        t.mesh.ind[1].visible = blink && (hazard || dir > 0);
        if (t.mesh.arrow) t.mesh.arrow.visible = clock % 1 < 0.6;
      }
      for (const o of oncoming) {
        const ds = o.s - r.s;
        o.mesh.group.visible = ds < vis;
        if (o.mesh.group.visible) placeVehicle(o.mesh.group, o.s, shiftU(o.s, o.u), 0, true);
      }
      // Player.
      const c = r.crash;
      placeVehicle(art.player.group, r.s, r.u, -r.head + (c ? c.yaw : 0), false);
      art.player.group.position.y += c ? c.y : 0;
      art.poseCar(dt);
      // Cones.
      let n = 0;
      for (const cn of cones) {
        const ds = cn.s - r.s;
        if (!cn.pos && (ds > vis || ds < -BEHIND)) continue;
        if (n >= MAX_CONES) break;
        if (cn.pos) {
          dummy.position.set(cn.pos[0], cn.pos[1], cn.pos[2]);
          dummy.rotation.set(cn.rot[0], cn.rot[1], cn.rot[2]);
        } else {
          const p = at(cn.s, cn.u, 0, tmp2);
          dummy.position.set(p[0], p[1], p[2]);
          dummy.rotation.set(0, yawAt(cn.s), 0);
        }
        dummy.updateMatrix();
        art.coneMesh.setMatrixAt(n++, dummy.matrix);
      }
      art.coneMesh.count = n;
      art.coneMesh.instanceMatrix.needsUpdate = true;
    }

    /** The camera moves are the same in both looks; the numbers behind them are in `cams`. */
    function placeCamera(dt) {
      const r = run;
      const { camera } = art;
      let view = prefs.view;
      if (state === 'menu') view = camMenu ? prefs.view : 'attract';
      else if (r.crash && r.crash.t > 0.15) view = 'crash';
      app.dataset.view = view;
      const cam = cams[view];
      const kmh = r.speed * 3.6;
      const sr = camMenu && camMenu.fast ? 1 : clamp((kmh - 100) / 260, 0, 1);
      const rough = cam ? cam.shake / 100 : 1;
      const shake = (r.shake * 0.09 + sr * 0.012) * rough;
      const jx = (Math.random() - 0.5) * shake;
      const jy = (Math.random() - 0.5) * shake;
      // How late the camera follows; the same as the chase camera's default everywhere else.
      const quick = view === 'chase' ? 0.2 / Math.max(0.001, cam.lag) : 1;
      camU += (r.u - camU) * (1 - Math.exp(-6 * quick * dt || 0));
      camHead += (r.head - camHead) * (1 - Math.exp(-5 * quick * dt || 0));
      // A fast, fine road buzz on top of the impact shake.
      const buzz = (sr * 0.006 * Math.sin(clock * 53) + sr * 0.004 * Math.sin(clock * 31 + 1)) * rough;
      let fov = 64;
      let near = camera.userData.near;
      fogLift = 0;
      camera.up.set(0, 1, 0);
      const F = carDir(r.s, r.head, fwd);
      if (view === 'cockpit') {
        fov = cam.fov + sr * cam.widen;
        const p = at(r.s + cam.ahead, r.u + cam.side, cam.height, tmp);
        camera.position.set(p[0] + jx, p[1] + jy + buzz, p[2]);
        look.set(p[0] + F[0] * 40, p[1] + F[1] * 40 - 0.3, p[2] + F[2] * 40);
        camera.lookAt(look);
        camera.rotateX(cam.tilt * DEG);
        camera.rotateZ(-r.steer * cam.lean * DEG);
      } else if (view === 'roof') {
        // Bolted to the bodywork: it pitches, dives and rolls with the car instead of smoothing it out.
        const { group, body } = art.player;
        fov = cam.fov + sr * cam.widen;
        camera.quaternion.copy(group.quaternion).multiply(body.quaternion);
        camera.position.set(jx, cam.height + jy + buzz, -cam.ahead).applyQuaternion(camera.quaternion).add(group.position);
        camera.rotateX(cam.tilt * DEG);
      } else if (view === 'bumper') {
        fov = cam.fov + sr * cam.widen;
        const p = at(r.s, r.u, cam.height, tmp);
        camera.position.set(p[0] + F[0] * cam.ahead + jx, p[1] + F[1] * cam.ahead + jy + buzz, p[2] + F[2] * cam.ahead);
        look.set(camera.position.x + F[0] * 40, camera.position.y + F[1] * 40 - 0.15, camera.position.z + F[2] * 40);
        camera.lookAt(look);
        camera.rotateX(cam.tilt * DEG);
        camera.rotateZ(-r.steer * cam.lean * DEG);
      } else if (view === 'chase') {
        const [closer, lower] = cam.pull;
        fov = cam.fov + sr * cam.widen;
        // Low and close behind the car, swinging round with its heading a little late.
        const back = cam.back - sr * closer * (cam.back / art.cam.chase.back);
        const p = at(r.s - back * Math.cos(camHead), camU - back * Math.sin(camHead), cam.height - sr * lower, tmp);
        camera.position.set(p[0] + jx, p[1] + jy + buzz * 0.5, p[2]);
        const c = at(r.s, r.u, cam.aim, tmp2);
        look.set(c[0] + F[0] * 14, c[1] + F[1] * 14, c[2] + F[2] * 14);
        camera.lookAt(look);
        camera.rotateX(cam.tilt * DEG);
        camera.rotateZ(-r.steer * cam.lean * DEG);
      } else if (view === 'top') {
        fov = cam.fov;
        near = 2;
        // Metres of road from the bottom of the screen to the top, within what has been built.
        const up = cam.place / 100;
        const reach = Math.min(cam.reach * (1 + (sr * cam.widen) / 100), (BEHIND - 5) / up, map.look.fogFar);
        const half = Math.tan((fov * DEG) / 2);
        const high = reach / 2 / half;
        const ct = Math.cos(cam.tilt * DEG);
        const st = Math.sin(cam.tilt * DEG);
        // How far ahead of the car to look, so that it sits `up` the screen at any tilt.
        const low = 1 - 2 * up;
        const lead = (low * reach) / 2 / (ct + low * half * st);
        // Which way is up: along the road from here to that point, or always the same.
        const p = at(r.s, camU, 0, tmp);
        const q = at(r.s + lead * 1.5 + 20, camU, 0, tmp2);
        const turn = Math.atan2(q[0] - p[0], p[2] - q[2]) * (cam.turn / 100);
        const fx = Math.sin(turn);
        const fz = -Math.cos(turn);
        look.set(p[0] + fx * lead + jx * reach * 0.05, p[1], p[2] + fz * lead + jy * reach * 0.05);
        camera.position.set(look.x - fx * st * high, look.y + ct * high, look.z - fz * st * high);
        camera.up.set(fx, 0, fz);
        camera.lookAt(look);
        fogLift = camera.position.distanceTo(art.player.group.position);
      } else if (view === 'attract') {
        fov = 58;
        const a = clock * 0.12;
        const p = at(r.s - 9 + Math.sin(a) * 3, camU + Math.sin(a * 1.7) * 3.5, 3.2 + Math.sin(a * 0.8) * 0.8, tmp);
        camera.position.set(p[0], p[1], p[2]);
        const l = at(r.s + 16, r.u, 0.8, tmp2);
        look.set(l[0], l[1], l[2]);
        camera.lookAt(look);
      } else {
        fov = 60;
        const c = r.crash;
        const a = c.t * 0.55 + 0.6;
        const p = at(r.s, r.u, 0, tmp);
        camera.position.set(p[0] + Math.sin(a) * 9 + jx, p[1] + 3.6 + jy, p[2] + Math.cos(a) * 9);
        look.set(p[0], p[1] + 0.8, p[2]);
        camera.lookAt(look);
      }
      fov += r.fovKick * (view === 'top' ? 0.6 : 4);
      if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== near) {
        camera.fov = fov;
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      const inside = view === 'cockpit' || view === 'bumper';
      art.player.group.visible = !inside;
      // From above, bridges, sign gantries and tunnel roofs would hide the road.
      for (const c of chunks.values()) c.overhead.visible = view !== 'top';
      art.dash(view, kmh, sr, dt);
      speedoNum.textContent = String(Math.round(kmh));
      speedoBar.style.transform = `scaleX(${clamp(kmh / (map.maxKmh * 1.02), 0, 1).toFixed(3)})`;
      return view;
    }
    let fogLift = 0; // how much further off the haze starts, for a camera high above the road

    /**
     * The rear-view mirror: render backwards into a small target, then draw it flipped in the frame.
     * Each look makes one of these for its own renderer; the result draws into the given rectangle.
     */
    function mirror({ renderer, scene, player, keep, before }) {
      const target = keep(new THREE.WebGLRenderTarget(512, 128));
      const cam = new THREE.PerspectiveCamera(32, 4, 0.5, 900);
      const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const glass = new THREE.Scene();
      const geo = keep(new THREE.PlaneGeometry(2, 2));
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      glass.add(new THREE.Mesh(geo, keep(new THREE.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false }))));
      return (rect) => {
        const r = run;
        const p = at(r.s - 0.2, r.u + 0.1, 1.2, tmp);
        cam.position.set(p[0], p[1], p[2]);
        const F = carDir(r.s, r.head, fwd);
        cam.lookAt(p[0] - F[0] * 60, p[1] - F[1] * 60 - 0.3, p[2] - F[2] * 60);
        before(cam);
        const shown = player.group.visible;
        player.group.visible = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, cam);
        renderer.setRenderTarget(null);
        player.group.visible = shown;
        const y = H - rect.y - rect.h;
        renderer.autoClear = false;
        renderer.setScissorTest(true);
        renderer.setScissor(rect.x, y, rect.w, rect.h);
        renderer.setViewport(rect.x, y, rect.w, rect.h);
        renderer.render(glass, flat);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, W, H);
        renderer.autoClear = true;
      };
    }

    function render(dt) {
      if (!run || !map) return;
      const r = run;
      ensureChunks(state === 'menu' ? 2 : 3);
      placeAll(dt);
      const view = placeCamera(dt);
      const tun = inTunnel(r.s, 10) ? 1 : 0;
      tunnelFade += (tun - tunnelFade) * (1 - Math.exp(-4 * dt));
      // The speed to show: nothing rushes past while the car is crashing or on the menu, nor seen from above.
      const v = (state === 'running' || state === 'menu') && view !== 'attract' && view !== 'top' ? r.speed : 0;
      const [darkAt, dark] = art.vignette;
      vignette.style.opacity = String(clamp((v * 3.6 - 150) / darkAt, 0, dark));
      brakeEl.classList.toggle('is-on', state === 'running' && r.brake);
      const rearWarn = state === 'running' && r.rearTTC < 2.5;
      rearEl.classList.toggle('is-on', rearWarn);
      mirrorEl.classList.toggle('is-warn', rearWarn);
      comboEl.classList.toggle('is-on', state === 'running' && r.combo > 0);
      if (r.combo > 0) {
        comboMult.textContent = `×${1 + Math.min(9, r.combo)}`;
        comboBar.style.transform = `scaleX(${clamp(r.comboT / COMBO_TIME, 0, 1).toFixed(3)})`;
      }
      audio.update(r.speed, state === 'running');
      art.draw(dt, view, v);
      let pillTop = 72;
      if (view === 'cockpit') {
        const m = art.mirror;
        pillTop = Math.max(pillTop, Math.round(m.y + m.h + art.mirrorGap));
      }
      if (pillTop !== lastPillTop) {
        lastPillTop = pillTop;
        app.style.setProperty('--fl-pill', `${pillTop}px`);
      }
    }
    let lastPillTop = -1;
    let tunnelFade = 0;

    /**
     * Height of the flat floor that fills in past the terrain. It sits under the lowest stretch of
     * road in sight, not under the car: tied to the car, a downhill ran the road ahead beneath it
     * and the floor showed as a flat wall of haze.
     */
    function floorY(s, under) {
      const far = map.look.fogFar + 80;
      let lo = Infinity;
      for (let k = s - 120; k <= s + far; k += 20) lo = Math.min(lo, ry(k));
      return lo + under;
    }

    function applyQuality() {
      art.setQuality(prefs.quality === 'low');
      resize();
    }
    function resize() {
      W = Math.max(1, app.clientWidth);
      H = Math.max(1, app.clientHeight);
      art.resize(W, H);
      const m = art.mirror;
      mirrorEl.style.cssText = `left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px`;
      art.camera.aspect = W / H;
      art.camera.updateProjectionMatrix();
    }

    // ================================================================ changing the look
    /** A canvas and its renderer. Throws with `noWebGL` set when this PC cannot do 3D. */
    function newRenderer({ antialias }) {
      const canvas = h('canvas', { class: 'fl-canvas' });
      try {
        return { canvas, renderer: new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' }) };
      } catch (error) {
        throw Object.assign(new Error('WebGL unavailable'), { noWebGL: true, cause: error });
      }
    }
    // What a look may use. The getters are the things that change while the game runs.
    const G = {
      THREE, h, root, app, mirrorEl, artOf, calm, adapt: ADAPT,
      CHUNK, STEP, DASH, ROAD_TEX, EDGE, SEA_Y, GRIP, MAX_CONES, VEH, X,
      DEG, clamp, lerp, mulberry, hash2, noise2,
      at, yawAt, rdx, ry, bridgeS, forkAt, forkO, inFork, inTunnel, floorY,
      newRenderer, mirror, applyQuality,
      get map() {
        return map;
      },
      get run() {
        return run;
      },
      get state() {
        return state;
      },
      get prefs() {
        return prefs;
      },
      get forks() {
        return forks;
      },
      get tunnels() {
        return tunnels;
      },
      get works() {
        return works;
      },
      get runSeed() {
        return runSeed;
      },
      get tunnelFade() {
        return tunnelFade;
      },
      get fogLift() {
        return fogLift;
      },
      get warp() {
        return warp;
      },
      set warp(on) {
        warp = on;
      },
    };
    const lookButtons = () => [...overlay.el.querySelectorAll('.kit-seg[aria-label="Look"] .kit-seg__btn')];
    /** Put on a look whose files are loaded. Works at any moment: a run in progress carries on. */
    function wear(id) {
      const next = WorkGames.fastLaneLooks[id](G);
      if (art) {
        dropChunks();
        art.dispose();
        art.canvas.remove();
        art.interior.remove();
      }
      art = next;
      art.camera.userData.near = art.camera.near;
      tuneCams();
      for (const look of Object.values(LOOK_FILES)) {
        const link = document.head.querySelector(`link[href="${look.css}"]`);
        if (link && link.sheet) link.sheet.disabled = look !== LOOK_FILES[id];
      }
      app.prepend(art.canvas);
      mirrorEl.before(art.interior);
      if (map) {
        art.setMap(map);
        for (const t of traffic) t.mesh = meshFor(t);
        for (const o of oncoming) o.mesh = meshFor(o);
      }
      applyQuality();
      if (run) {
        ensureChunks(999);
        placeAll(0);
      }
      dressCards();
    }
    /** Switch look, loading it first if need be. The last one asked for wins. */
    async function setLook(id) {
      const was = art.id;
      prefs.look = id;
      storage.set('prefs', prefs);
      try {
        await LOOK_FILES[id].load();
        if (signal.aborted || prefs.look !== id || art.id === id) return;
        wear(id);
      } catch (error) {
        console.warn(`[fast-lane] could not switch to the ${id} look`, error);
        if (signal.aborted || prefs.look !== id) return;
        prefs.look = was;
        storage.set('prefs', prefs);
        toast("That look wouldn't load");
        lookButtons()[LOOK_IDS.indexOf(was)]?.click(); // show the one still in use as picked
      }
    }

    try {
      wear(prefs.look);
    } catch (error) {
      if (!error.noWebGL) throw error;
      console.warn('[fast-lane] WebGL unavailable', error.cause);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'This game needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return null;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(app);

    let hudTimer = 0;
    const loop = kit.loop(signal, (dt) => {
      const steps = Math.max(1, Math.round(dt / SUB));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) step(sub);
      hudTimer -= dt;
      if (hudTimer <= 0 && run && !run.attract) {
        hudTimer = 0.1;
        updateHud();
      }
      render(dt);
    });
    loop.start();
    showStart();

    // ================================================================ debug
    if (DEBUG) {
      window.__fastLane = {
        maps: MAPS.map((m) => m.id),
        get state() {
          return state;
        },
        get run() {
          return run;
        },
        get traffic() {
          return traffic;
        },
        get cones() {
          return cones;
        },
        get works() {
          return works;
        },
        get tunnels() {
          return tunnels;
        },
        get chunks() {
          return chunks.size;
        },
        /** Built stretches of road with something over them, and how many of those are showing it. */
        get overheads() {
          const over = [...chunks.values()].filter((c) => c.overhead.children.length);
          return { built: over.length, shown: over.filter((c) => c.overhead.visible).length };
        },
        get X() {
          return X;
        },
        get map() {
          return map && map.id;
        },
        get fogFar() {
          return map && map.look.fogFar;
        },
        /** The drawing style in use, and the styles a custom road can pick from. */
        get look() {
          return art.look;
        },
        /** Which way the game is drawn: 'comic' or 'classic'. */
        get wearing() {
          return art.id;
        },
        setLook,
        /** Draw a frame now, so its pixels can be read. */
        draw: () => render(0),
        paints: PAINTS,
        get lookPaints() {
          return art.paints;
        },
        arts: ART.map(([id]) => id),
        get scale() {
          return art.scale;
        },
        customKey: (c) => customKey(c),
        laneU: (i) => laneU(i),
        roadY: (s) => ry(s),
        get forks() {
          return forks;
        },
        forkO: (s) => forkO(forkAt(s), s),
        baseU: (s, u) => baseU(s, u),
        sizes: { EDGE, PW, PL, FORK_NOSE },
        /** Lay out forks, tunnels and roadworks up to s without driving there. */
        zonesUpTo: (s) => zonesUpTo(s),
        cleanCustom: (raw) => cleanCustom(raw),
        customCode: (c) => customCode(c),
        parseCode: (text) => parseCode(text),
        get custom() {
          return custom;
        },
        /** Use a set of custom settings for this session (not saved). */
        setCustom(raw) {
          custom = cleanCustom(raw);
          customRoad = customMap(custom);
          return custom;
        },
        get dialLabels() {
          return art.dialLabels();
        },
        floorY: (s) => (art.floor != null ? floorY(s, art.floor) : null),
        get bends() {
          return bends;
        },
        /** Shape of the first `len` metres of road: share that is curved, tightest radius, steepest grade. */
        roadStats(len) {
          let curved = 0;
          let maxTurn = 0;
          let maxGrade = 0;
          for (let s = 0; s < len; s += 10) {
            const k = Math.abs(turnRate(s));
            if (k > 1e-6) curved += 10;
            maxTurn = Math.max(maxTurn, k);
            maxGrade = Math.max(maxGrade, Math.abs(rdy(s)));
          }
          return { curvedShare: +(curved / len).toFixed(3), minRadius: maxTurn ? Math.round(1 / maxTurn) : null, maxGrade: +maxGrade.toFixed(3) };
        },
        /** Start a run on a road, optionally seeded, optionally driven by the autopilot. */
        start(id, { seed, auto = false } = {}) {
          prefs.map = id || prefs.map;
          start();
          if (seed != null) {
            newRun(map, { seed });
            state = 'running';
          }
          run.auto = auto;
          return { map: map.id, seed: runSeed };
        },
        setView(v) {
          prefs.view = v;
        },
        /** Put the camera where it belongs without drawing anything. */
        aim(dt = 0) {
          placeAll(dt);
          placeCamera(dt);
        },
        views: VIEWS,
        camFields: CAM_FIELDS,
        /** Every camera as it is now, and the picture's own camera. */
        get cams() {
          return cams;
        },
        get camera() {
          return art.camera;
        },
        get player() {
          return art.player;
        },
        clearTraffic() {
          for (const t of traffic) removeTraffic(t);
          traffic = [];
          cones = [];
          works = [];
          nextWorks = Infinity;
        },
        /** Put a vehicle `ahead` metres in front, `offset` metres to the side of the player. */
        place(type, ahead, offset, kmh = 60) {
          const t = addTraffic(type, 0, run.s + ahead, ms(kmh), { fixed: true });
          t.nudge = baseU(run.s, run.u) + offset - laneU(0);
          t.bu = uOf(t);
          t.u = trueU(t);
          return t.id;
        },
        /** Advance the game by `seconds` without rendering. */
        simulate(seconds) {
          const dt = SUB;
          const n = Math.round(seconds / dt);
          for (let i = 0; i < n && (state === 'running' || state === 'crashing'); i++) step(dt);
          updateHud();
          return {
            state,
            dist: Math.round(run.s),
            kmh: Math.round(run.speed * 3.6),
            score: Math.round(run.score),
            near: run.near,
            scrapes: run.scrapes,
            cones: run.conesHit,
            traffic: traffic.length,
            crash: run.crash ? `${run.crash.rear ? 'rear-ended by ' : ''}${run.crash.by.type} at ${run.crash.kmh} km/h` : null,
            passedBy: run.passedBy,
          };
        },
      };
    }

    return () => {
      observer.disconnect();
      clearTimeout(helpTimer);
      if (window.__fastLane) delete window.__fastLane;
      audio.close();
      clearWorld();
      art.dispose();
    };
  },
});
