// Fast Lane: an endless motorway traffic weaver. Thread through cars, vans, lorries and coaches on
// an infinite motorway that gets faster the further you go. Rubbing panels or clipping a corner
// costs speed; ploughing square into the back of anything ends the run. Five roads, from a quiet
// forest valley to a packed elevated city motorway at midnight.
// Uses three.js (games/_shared/vendor, MIT).
WorkGames.registerGame('fast-lane', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/fast-lane/style.css'), kit.script('games/_shared/vendor/three.min.js')]);
    if (signal.aborted) return null;
    const THREE = window.THREE;
    const DEBUG = /[?&]debug\b/.test(location.search);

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
        ui: ['#3f7fd0', '#4c7a33'],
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
        look: {
          skyTop: 0x3f7fd0, skyMid: 0x8dbfe8, horizon: 0xd6e6ea, below: 0x7d9a74, fog: 0xcadcdf, fogNear: 140, fogFar: 620,
          hemiSky: 0xe8f3ff, hemiGround: 0x51703c, hemi: 0.85, sun: 0xfff2d8, sunI: 0.85, sunDir: [-0.45, 0.75, -0.35],
          asphalt: '#4a4d52', sprite: { color: '255,247,224', size: 260 },
        },
      },
      {
        id: 'saltmarsh',
        name: 'Saltmarsh Coast',
        tier: 'Medium',
        level: 2,
        blurb: 'Three lanes on a clifftop above the sea. Busier, twistier, and caravans everywhere.',
        radio: 'SURF 101.4',
        ui: ['#2f7fd6', '#e7e4da'],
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
        look: {
          skyTop: 0x2f7fd6, skyMid: 0x83c3f0, horizon: 0xe4f0f4, below: 0x5f93ad, fog: 0xd5e7ee, fogNear: 150, fogFar: 600,
          hemiSky: 0xf0f8ff, hemiGround: 0x6f8a5a, hemi: 0.9, sun: 0xfff5e0, sunI: 0.8, sunDir: [0.55, 0.45, -0.6],
          asphalt: '#53565c', sprite: { color: '255,251,232', size: 240 },
        },
      },
      {
        id: 'redmesa',
        name: 'Red Mesa',
        tier: 'Hard',
        level: 3,
        blurb: 'Desert straights into a low sun, packed with lorries, tankers and pickups. Roadworks too.',
        radio: 'MESA 88.9',
        ui: ['#d9805a', '#3b3f8f'],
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
        look: {
          skyTop: 0x3a3d8c, skyMid: 0xd9805a, horizon: 0xffc58a, below: 0xc98a58, fog: 0xf0b487, fogNear: 170, fogFar: 720,
          hemiSky: 0xffd9b0, hemiGround: 0x8a4a2a, hemi: 0.85, sun: 0xffb070, sunI: 0.95, sunDir: [0.08, 0.1, -1],
          asphalt: '#55504c', sprite: { color: '255,179,92', size: 620 },
        },
      },
      {
        id: 'frostline',
        name: 'Frostline Pass',
        tier: 'Very hard',
        level: 4,
        blurb: 'Snow, fog and mountain tunnels. Short sight lines, steep hills and lane closures.',
        radio: 'SNOWLINE 92.6',
        ui: ['#b8c4cf', '#4a5560'],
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
        look: {
          skyTop: 0x8a98a8, skyMid: 0xb8c4cf, horizon: 0xdfe6ec, below: 0xd5dce2, fog: 0xdde4ea, fogNear: 45, fogFar: 330,
          hemiSky: 0xf4f8ff, hemiGround: 0x9aa4ad, hemi: 1.0, sun: 0xffffff, sunI: 0.35, sunDir: [0.2, 1, 0.1],
          asphalt: '#3d4045', sprite: null,
        },
      },
      {
        id: 'neon',
        name: 'Neon Sprawl',
        tier: 'Insane',
        level: 5,
        blurb: 'Five lanes of elevated city motorway at midnight. Dense, fast, and everyone changes lanes.',
        radio: 'NEON 104.0',
        ui: ['#ff3fa4', '#1c1240'],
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
        look: {
          skyTop: 0x05040f, skyMid: 0x1a1238, horizon: 0x4a2a5e, below: 0x120f1c, fog: 0x2a1d40, fogNear: 90, fogFar: 460, night: true,
          hemiSky: 0x6a70b0, hemiGround: 0x1a1426, hemi: 0.6, sun: 0x9fb4ff, sunI: 0.3, sunDir: [-0.3, 0.8, -0.5],
          asphalt: '#34363e', sprite: { color: '232,236,255', size: 90, dir: [-0.35, 0.3, -0.88] },
        },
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
    const CAR_PAINT = [0xc9ced4, 0xf2f2ee, 0x1d1f24, 0x1f3f7a, 0xb3202a, 0x5c6168, 0x2e7d7a, 0x2f5d3a, 0xd9b23a, 0x7a2340, 0x3a76c4, 0xe86a1c];
    const CAB_PAINT = [0xf2f2ee, 0x2c4f8f, 0xb5322b, 0x2f6e3f, 0xe0a326, 0x6b6f75, 0x1d1f24];
    const BOX_PAINT = [0xeeeeea, 0xd8dade, 0xf2f2ee, 0x3d6fb6, 0xc23a30, 0x2f6e3f];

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
    /** Bests for a custom road are kept per set of settings, so changing it starts a fresh best. */
    function customKey(c) {
      const json = JSON.stringify({ ...c, name: '' });
      let hsh = 5381;
      for (let i = 0; i < json.length; i++) hsh = ((hsh * 33) ^ json.charCodeAt(i)) >>> 0;
      return `custom:${hsh.toString(36)}`;
    }
    let custom = cleanCustom(storage.get('custom', null));
    let customRoad = customMap(custom);
    const mapById = (id) => (id === 'custom' ? customRoad : MAPS.find((x) => x.id === id) || MAPS[0]);
    const bestKey = (m) => (m.custom ? customKey(custom) : m.id);

    let prefs = { map: MAPS[0].id, view: 'cockpit', sound: 'off', quality: 'high', ...storage.get('prefs', {}) };
    const VIEWS = ['cockpit', 'chase', 'bumper'];
    if (prefs.map !== 'custom' && !MAPS.some((m) => m.id === prefs.map)) prefs.map = MAPS[0].id;
    if (!VIEWS.includes(prefs.view)) prefs.view = 'cockpit';
    const bests = storage.get('bests', {});

    // ================================================================ DOM
    const canvas = h('canvas', { class: 'fl-canvas' });
    const cockpit = h('div', { class: 'fl-cockpit', 'aria-hidden': 'true' });
    cockpit.innerHTML = cockpitSvg();
    const wheelEl = cockpit.querySelector('.fl-wheel');
    const needleEl = cockpit.querySelector('.fl-needle');
    const dialLabels = cockpit.querySelector('.fl-dial-labels');
    let dialMax = 400;
    /** The dial reads to 400 km/h, or further on a faster custom road. */
    function setDial(maxKmh) {
      const top = maxKmh <= 380 ? 400 : Math.ceil((maxKmh * 1.05) / 200) * 200;
      if (top === dialMax) return;
      dialMax = top;
      let labels = '';
      for (let k = 0; k <= 40; k += 10) {
        const a = ((-120 + (240 * k) / 40) * Math.PI) / 180;
        labels += `<text x="${(Math.sin(a) * 44).toFixed(1)}" y="${(-Math.cos(a) * 44 + 5).toFixed(1)}">${Math.round((top * k) / 40)}</text>`;
      }
      dialLabels.innerHTML = labels;
    }
    const digEl = cockpit.querySelector('.fl-dig');
    const radioEl = cockpit.querySelector('.fl-radio');
    const mirrorEl = h('div', { class: 'fl-mirror', 'aria-hidden': 'true' });
    const vignette = h('div', { class: 'fl-vignette' });
    const flashEl = h('div', { class: 'fl-flash' });
    const speedoNum = h('span', { class: 'fl-speedo__num' }, '0');
    const speedo = h('div', { class: 'fl-speedo' }, speedoNum, h('span', { class: 'fl-speedo__unit' }, 'km/h'));
    const comboMult = h('span', { class: 'fl-combo__mult' }, '×1');
    const comboBar = h('span', { class: 'fl-combo__bar' });
    const comboEl = h('div', { class: 'fl-combo' }, h('span', { class: 'fl-combo__label' }, 'Near-miss combo'), comboMult, h('span', { class: 'fl-combo__track' }, comboBar));
    const popsEl = h('div', { class: 'fl-pops', 'aria-live': 'polite' });
    const bannerEl = h('div', { class: 'fl-banner' });
    const brakeEl = h('div', { class: 'fl-brake' }, 'Braking');
    const rearEl = h('div', { class: 'fl-rear', role: 'status' }, 'Traffic closing behind');
    const helpEl = h('div', { class: 'fl-help' }, '← → steer · ↓ or Space brake · C camera · M sound · Esc pause');
    const app = h('div', { class: 'fl' }, canvas, vignette, cockpit, mirrorEl, speedo, comboEl, popsEl, bannerEl, brakeEl, rearEl, helpEl, flashEl);
    root.append(app);
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score', value: '0' },
      { id: 'dist', label: 'Distance', value: '0.00 km' },
      { id: 'best', label: 'Best', value: '0' },
    ]);
    const overlay = kit.overlay(root);

    function cockpitSvg() {
      // Right-hand drive: the camera sits in the right seat, so the near A-pillar is the thick one.
      let ticks = '';
      let labels = '';
      for (let k = 0; k <= 40; k++) {
        const a = ((-120 + (240 * k) / 40) * Math.PI) / 180;
        const r0 = k % 5 === 0 ? 58 : 66;
        ticks += `M${(Math.sin(a) * r0).toFixed(1)} ${(-Math.cos(a) * r0).toFixed(1)}L${(Math.sin(a) * 72).toFixed(1)} ${(-Math.cos(a) * 72).toFixed(1)}`;
        if (k % 10 === 0) labels += `<text x="${(Math.sin(a) * 44).toFixed(1)}" y="${(-Math.cos(a) * 44 + 5).toFixed(1)}">${k * 10}</text>`;
      }
      return `
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="flDash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2f36"/><stop offset=".3" stop-color="#1b1d22"/><stop offset="1" stop-color="#0b0c0f"/></linearGradient>
          <linearGradient id="flPilL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0c0d10"/><stop offset="1" stop-color="#24272d"/></linearGradient>
          <linearGradient id="flPilR" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#0c0d10"/><stop offset="1" stop-color="#26292f"/></linearGradient>
          <radialGradient id="flDial" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#16232d"/><stop offset="1" stop-color="#04070a"/></radialGradient>
          <linearGradient id="flSleeve" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4a63"/><stop offset="1" stop-color="#1d2533"/></linearGradient>
        </defs>
        <path d="M0 0H1600V40Q800 64 0 40Z" fill="#131417"/>
        <path d="M790 40h20v26h-20z" fill="#0d0e10"/>
        <path d="M0 40L92 44L352 606L246 636L0 636Z" fill="url(#flPilL)"/>
        <path d="M1600 40L1452 46L1342 602L1462 648L1600 648Z" fill="url(#flPilR)"/>
        <path d="M0 626C300 598 520 586 800 588C1080 590 1300 602 1600 640V900H0Z" fill="url(#flDash)"/>
        <path d="M0 626C300 598 520 586 800 588C1080 590 1300 602 1600 640" fill="none" stroke="#3b3f47" stroke-width="3"/>
        <path d="M640 640Q800 606 960 640L948 690Q800 664 652 690Z" fill="#0a0b0e"/>
        <g fill="#0d0e11" stroke="#25282e" stroke-width="2">
          <rect x="190" y="652" width="130" height="38" rx="9"/>
          <rect x="1290" y="664" width="110" height="36" rx="9"/>
        </g>
        <g stroke="#1d2025" stroke-width="3"><path d="M200 664H310M200 676H310M1300 676H1390M1300 688H1390"/></g>
        <rect x="222" y="746" width="210" height="58" rx="7" fill="#07090b" stroke="#2c3036" stroke-width="2"/>
        <text class="fl-radio" x="327" y="783" text-anchor="middle">FM</text>
        <g transform="translate(800 742)">
          <circle r="80" fill="url(#flDial)" stroke="#2f343c" stroke-width="5"/>
          <path d="${ticks}" stroke="#cfe8f2" stroke-width="2.5"/>
          <g class="fl-dial-labels" text-anchor="middle">${labels}</g>
          <g class="fl-needle"><path d="M-3.5 10L0 -70L3.5 10Z" fill="#ff5a36"/></g>
          <circle r="8" fill="#1c2026"/>
          <text class="fl-dig" y="48" text-anchor="middle">0</text>
          <text class="fl-dig-u" y="63" text-anchor="middle">km/h</text>
        </g>
        <g class="fl-wheel">
          <path d="M392 920L470 812L560 830L520 920Z" fill="url(#flSleeve)"/>
          <path d="M1208 920L1130 812L1040 830L1080 920Z" fill="url(#flSleeve)"/>
          <circle cx="800" cy="950" r="340" fill="none" stroke="#101114" stroke-width="42"/>
          <circle cx="800" cy="950" r="356" fill="none" stroke="#24272c" stroke-width="3"/>
          <circle cx="800" cy="950" r="95" fill="#121316" stroke="#24272c" stroke-width="3"/>
          <path d="M786 612h28v18h-28z" fill="#ff7b1c"/>
          <g fill="#1b1a19" stroke="#34312e" stroke-width="3">
            <ellipse cx="512" cy="786" rx="50" ry="36" transform="rotate(-30 512 786)"/>
            <ellipse cx="1088" cy="786" rx="50" ry="36" transform="rotate(30 1088 786)"/>
          </g>
          <g stroke="#3a3632" stroke-width="3" fill="none">
            <path d="M488 760q16 -10 34 -4M498 776q16 -10 34 -4M508 792q14 -8 30 -4"/>
            <path d="M1112 760q-16 -10 -34 -4M1102 776q-16 -10 -34 -4M1092 792q-14 -8 -30 -4"/>
          </g>
        </g>
      </svg>`;
    }

    // ================================================================ renderer
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (error) {
      console.warn('[fast-lane] WebGL unavailable', error);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'This game needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return null;
    }
    renderer.autoClear = true;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables = [];
    const keep = (x) => (disposables.push(x), x);
    let mapDisposables = [];
    const keepMap = (x) => (mapDisposables.push(x), x);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xffffff, 100, 600);
    const camera = new THREE.PerspectiveCamera(66, 1, 0.1, 3200);
    scene.add(camera);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    scene.add(sun, sun.target);
    const headlight = new THREE.SpotLight(0xfff1d0, 0, 150, 0.45, 0.6, 1);
    scene.add(headlight, headlight.target);

    // ---------------------------------------------------------------- colours & textures
    const colorCache = new Map();
    function C(hex) {
      let c = colorCache.get(hex);
      if (!c) {
        c = [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
        colorCache.set(hex, c);
      }
      return c;
    }
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
    const cssHex = (hex) => '#' + hex.toString(16).padStart(6, '0');

    function canvasTex(w, hgt, draw, { repeat = false, keepFn = keep } = {}) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hgt;
      draw(c.getContext('2d'), w, hgt);
      const tex = keepFn(new THREE.CanvasTexture(c));
      if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = Math.min(8, maxAniso);
      return tex;
    }
    // Fine grit for the ground either side, multiplied with each strip's colour. Without it the
    // verges are flat colour and give the eye nothing to track, which makes speed feel slow.
    const groundTex = canvasTex(
      256,
      256,
      (g, w, hgt) => {
        g.fillStyle = '#f2f2f2';
        g.fillRect(0, 0, w, hgt);
        for (let i = 0; i < 16; i++) {
          const x = Math.random() * w;
          const y = Math.random() * hgt;
          const rad = 18 + Math.random() * 40;
          const grad = g.createRadialGradient(x, y, 0, x, y, rad);
          grad.addColorStop(0, 'rgba(0,0,0,0.09)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grad;
          g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
        for (let i = 0; i < 1400; i++) {
          const v = Math.floor(140 + Math.random() * 90);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 2.5, 2 + Math.random() * 5);
        }
        g.fillStyle = 'rgba(255,255,255,0.6)';
        for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 1.5, 1 + Math.random() * 2);
      },
      { repeat: true },
    );
    groundTex.anisotropy = Math.min(16, maxAniso);
    const softTex = canvasTex(64, 64, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
    const poolTex = canvasTex(128, 128, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,0.9)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
    const winTex = canvasTex(
      256,
      256,
      (g, s) => {
        g.fillStyle = '#0c0d12';
        g.fillRect(0, 0, s, s);
        const cell = s / 8;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const r = Math.random();
            g.fillStyle = r < 0.34 ? '#ffd596' : r < 0.46 ? '#bcdcff' : r < 0.52 ? '#ff9fd8' : '#1b1e28';
            g.fillRect(x * cell + 5, y * cell + 6, cell - 10, cell - 11);
          }
        }
      },
      { repeat: true },
    );
    const arrowTex = [-1, 1].map((dir) =>
      canvasTex(128, 128, (g, s) => {
        g.fillStyle = '#0a0a0a';
        g.fillRect(0, 0, s, s);
        g.fillStyle = '#ffb31a';
        g.save();
        g.translate(s / 2, s / 2);
        g.scale(dir, 1);
        g.beginPath();
        g.moveTo(-44, 0);
        g.lineTo(-6, -36);
        g.lineTo(-6, -14);
        g.lineTo(42, -14);
        g.lineTo(42, 14);
        g.lineTo(-6, 14);
        g.lineTo(-6, 36);
        g.closePath();
        g.fill();
        g.restore();
      }),
    );
    const forkSignTex = canvasTex(256, 256, (g, s) => {
      g.fillStyle = '#1d4fa5';
      g.fillRect(0, 0, s, s);
      g.strokeStyle = '#f4f4f0';
      g.lineWidth = 8;
      g.strokeRect(10, 10, s - 20, s - 20);
      g.lineWidth = 20;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(s / 2, 225);
      g.lineTo(s / 2, 140);
      g.lineTo(70, 70);
      g.moveTo(s / 2, 140);
      g.lineTo(s - 70, 70);
      g.stroke();
      g.fillStyle = '#f4f4f0';
      for (const [x, dir] of [[62, -1], [s - 62, 1]]) {
        g.beginPath();
        g.moveTo(x - dir * 4, 42);
        g.lineTo(x + dir * 30, 40 + 6);
        g.lineTo(x - dir * 2, 86);
        g.closePath();
        g.fill();
      }
    });
    const worksSignTex = canvasTex(256, 256, (g, s) => {
      g.fillStyle = '#f2f2ee';
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#c8102e';
      g.beginPath();
      g.moveTo(s / 2, 18);
      g.lineTo(s - 30, 150);
      g.lineTo(30, 150);
      g.closePath();
      g.fill();
      g.fillStyle = '#f2f2ee';
      g.beginPath();
      g.moveTo(s / 2, 50);
      g.lineTo(s - 62, 132);
      g.lineTo(62, 132);
      g.closePath();
      g.fill();
      g.fillStyle = '#111';
      g.font = 'bold 64px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText('!', s / 2, 126);
      g.font = 'bold 30px Arial, sans-serif';
      g.fillText('LANE', s / 2, 196);
      g.fillText('CLOSED', s / 2, 232);
    });
    const NEON_SIGNS = [
      ['VOLTA', '#ff3fa4'],
      ['NOODLES 24H', '#39e6ff'],
      ['HOTEL ORBIT', '#ffd23f'],
      ['ZIPP', '#7cff6b'],
      ['MEGABYTE', '#b77bff'],
      ['ARCADE', '#ff6a3d'],
    ];
    const neonTex = NEON_SIGNS.map(([text, color]) =>
      canvasTex(512, 256, (g, w, hgt) => {
        g.fillStyle = '#07060c';
        g.fillRect(0, 0, w, hgt);
        g.strokeStyle = color;
        g.lineWidth = 6;
        g.shadowColor = color;
        g.shadowBlur = 18;
        g.strokeRect(14, 14, w - 28, hgt - 28);
        g.font = `bold ${text.length > 8 ? 62 : 92}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.shadowBlur = 26;
        g.fillText(text, w / 2, hgt / 2);
        g.fillText(text, w / 2, hgt / 2);
      }),
    );

    // ---------------------------------------------------------------- materials
    const MAT = {
      solid: keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
      terrain: keep(new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex, side: THREE.DoubleSide })),
      glow: keep(new THREE.MeshBasicMaterial({ vertexColors: true })),
      road: keep(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      win: keep(new THREE.MeshBasicMaterial({ map: winTex, vertexColors: true })),
      pool: keep(new THREE.MeshBasicMaterial({ map: poolTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })),
      backdrop: keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
      backdropWin: keep(new THREE.MeshBasicMaterial({ map: winTex, vertexColors: true, fog: false })),
      indicator: keep(new THREE.MeshBasicMaterial({ color: 0xffa31a })),
      shadow: keep(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })),
      cone: keep(new THREE.MeshLambertMaterial({ vertexColors: true })),
      worksSign: keep(new THREE.MeshBasicMaterial({ map: worksSignTex })),
      forkSign: keep(new THREE.MeshBasicMaterial({ map: forkSignTex })),
      arrows: arrowTex.map((map) => keep(new THREE.MeshBasicMaterial({ map }))),
      neon: neonTex.map((map) => keep(new THREE.MeshBasicMaterial({ map }))),
      signs: [],
    };
    const PLANE = {
      sign: keep(new THREE.PlaneGeometry(7.6, 3.8)),
      neon: keep(new THREE.PlaneGeometry(11, 5.5)),
      works: keep(new THREE.PlaneGeometry(2.4, 2.4)),
      arrow: keep(new THREE.PlaneGeometry(1.7, 1.7)),
      indicator: keep(new THREE.BoxGeometry(0.22, 0.12, 0.05)),
      shadow: keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    };

    // ---------------------------------------------------------------- geometry builder
    // Everything static is merged into a few vertex-coloured meshes per chunk, so a whole stretch
    // of road with its trees, barriers and buildings costs a handful of draw calls.
    function tpl(geo) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.computeVertexNormals();
      geo.dispose();
      return keep(g);
    }
    const T = {
      box: tpl(new THREE.BoxGeometry(1, 1, 1)),
      wheel: tpl(new THREE.CylinderGeometry(1, 1, 1, 12).rotateZ(Math.PI / 2)),
      cylZ: tpl(new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2)),
      pole: tpl(new THREE.CylinderGeometry(1, 1, 1, 6)),
      cone: tpl(new THREE.ConeGeometry(1, 1, 7, 1, true)),
      peak: tpl(new THREE.ConeGeometry(1, 1, 6)),
      ico: tpl(new THREE.IcosahedronGeometry(1, 0)),
    };
    const bucket = () => ({ p: [], n: [], c: [], t: [] });
    const builder = (ox = 0, oy = 0, oz = 0) => ({ ox, oy, oz, solid: bucket(), terrain: bucket(), glow: bucket(), road: bucket(), win: bucket(), pool: bucket() });

    function tri(B, key, a, b, c, col, ta, tb, tc) {
      const k = B[key];
      const ax = a[0] - B.ox;
      const ay = a[1] - B.oy;
      const az = a[2] - B.oz;
      const bX = b[0] - B.ox;
      const bY = b[1] - B.oy;
      const bZ = b[2] - B.oz;
      const cX = c[0] - B.ox;
      const cY = c[1] - B.oy;
      const cZ = c[2] - B.oz;
      const ux = bX - ax;
      const uy = bY - ay;
      const uz = bZ - az;
      const vx = cX - ax;
      const vy = cY - ay;
      const vz = cZ - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      k.p.push(ax, ay, az, bX, bY, bZ, cX, cY, cZ);
      k.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      k.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
      if (ta) k.t.push(ta[0], ta[1], tb[0], tb[1], tc[0], tc[1]);
    }
    function quad(B, key, a, b, c, d, col, ta, tb, tc, td) {
      tri(B, key, a, b, c, col, ta, tb, tc);
      tri(B, key, a, c, d, col, ta, tc, td);
    }
    const _v = new THREE.Vector3();
    const _n = new THREE.Vector3();
    const _m = new THREE.Matrix4();
    const _nm = new THREE.Matrix3();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();
    const _p = new THREE.Vector3();
    const _s = new THREE.Vector3();
    /** Add a template shape at world position (x, y, z), scaled and turned. */
    function addGeo(B, key, geo, x, y, z, sx, sy, sz, yaw, col, pitch = 0, roll = 0) {
      _e.set(pitch, yaw, roll, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x - B.ox, y - B.oy, z - B.oz);
      _s.set(sx, sy, sz);
      _m.compose(_p, _q, _s);
      _nm.getNormalMatrix(_m);
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      const k = B[key];
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
        _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
        k.p.push(_v.x, _v.y, _v.z);
        k.n.push(_n.x, _n.y, _n.z);
        k.c.push(col[0], col[1], col[2]);
      }
    }
    const box = (B, key, x, y, z, sx, sy, sz, col, yaw = 0, pitch = 0) => addGeo(B, key, T.box, x, y, z, sx, sy, sz, yaw, col, pitch);

    function geoFrom(k) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(k.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(k.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(k.c, 3));
      if (k.t.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(k.t, 2));
      g.computeBoundingSphere();
      return g;
    }
    function meshesFrom(B, group, mats = MAT) {
      const geos = [];
      for (const key of ['solid', 'terrain', 'glow', 'road', 'win', 'pool']) {
        if (!B[key].p.length) continue;
        const geo = geoFrom(B[key]);
        geos.push(geo);
        group.add(new THREE.Mesh(geo, mats[key]));
      }
      return geos;
    }

    // ---------------------------------------------------------------- vehicle models
    // Built facing -z, origin at the middle of the footprint on the ground.
    const K = {
      glass: C(0x26333f),
      tyre: C(0x16171a),
      hub: C(0x9aa0a6),
      trim: C(0x25272c),
      plateR: C(0xf2c41c),
      plateF: C(0xeeeeea),
      tail: C(0xff2a2a),
      head: C(0xfff3d6),
      black: C(0x111214),
      chassis: C(0x202226),
      amber: C(0xffa31a),
      cream: C(0xece6d4),
      chrome: C(0xc8ccd2),
      white: C(0xf1f1ee),
      orange: C(0xf28c28),
    };
    function wheel(B, x, z, r, w) {
      addGeo(B, 'solid', T.wheel, x, r, z, w, r, r, 0, K.tyre);
      addGeo(B, 'solid', T.wheel, x, r, z, w + 0.02, r * 0.5, r * 0.5, 0, K.hub);
    }
    function lamps(B, W, L, yTail, yHead, tw = 0.36) {
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.28), yTail, L / 2 + 0.01, tw, 0.14, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.28), yHead, -L / 2 - 0.01, 0.34, 0.13, 0.03, K.head);
      }
    }
    function plates(B, L, yR, yF) {
      box(B, 'solid', 0, yR, L / 2 + 0.005, 0.52, 0.12, 0.03, K.plateR);
      box(B, 'solid', 0, yF, -L / 2 - 0.005, 0.52, 0.12, 0.03, K.plateF);
    }
    function mCar(B, kind, P) {
      const d = VEH[kind];
      const L = d.l;
      const W = d.w;
      const suv = kind === 'suv';
      const clr = suv ? 0.36 : 0.27;
      const bh = suv ? 0.78 : 0.6;
      const top = clr + bh;
      box(B, 'solid', 0, clr + bh / 2, 0, W, bh, L, P);
      let c0 = -L * 0.22;
      let c1 = L * 0.25;
      if (kind === 'hatch') [c0, c1] = [-L * 0.16, L * 0.47];
      else if (kind === 'estate' || suv) [c0, c1] = [-L * 0.2, L * 0.45];
      const ch = suv ? 0.62 : 0.5;
      const cz = (c0 + c1) / 2;
      const cl = c1 - c0;
      box(B, 'solid', 0, top + ch / 2, cz, W - 0.18, ch, cl, K.glass);
      box(B, 'solid', 0, top + ch + 0.035, cz + 0.06, W - 0.26, 0.07, cl - 0.3, P);
      box(B, 'solid', 0, top + ch / 2, cz + cl * 0.08, W - 0.16, ch, 0.14, P);
      for (const z of [-1, 1]) box(B, 'solid', 0, clr + 0.1, z * (L / 2 - 0.07), W + 0.04, 0.2, 0.16, K.trim);
      plates(B, L, clr + 0.32, clr + 0.2);
      const wr = suv ? 0.38 : 0.32;
      const wz = L / 2 - (suv ? 0.95 : 0.82);
      for (const z of [-wz, wz]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, wr, 0.26);
      lamps(B, W, L, top - 0.13, clr + bh * 0.62);
      if (kind === 'taxi') box(B, 'glow', 0, top + ch + 0.16, cz, 0.62, 0.18, 0.26, C(0xffe066));
      if (suv) addGeo(B, 'solid', T.cylZ, 0, clr + bh * 0.55, L / 2 + 0.12, 0.34, 0.34, 0.22, 0, K.tyre);
      return { ind: [W / 2 - 0.06, top - 0.13, L / 2 + 0.02] };
    }
    function mVan(B, P) {
      const L = VEH.van.l;
      const W = VEH.van.w;
      box(B, 'solid', 0, 1.35, 0.45, W, 2.0, L - 0.9, P);
      box(B, 'solid', 0, 0.78, -L / 2 + 0.46, W - 0.04, 0.8, 0.92, P);
      addGeo(B, 'solid', T.box, 0, 1.66, -L / 2 + 0.98, W - 0.14, 0.82, 0.08, 0, K.glass, -0.35);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 + 0.005), 1.68, -L / 2 + 1.4, 0.02, 0.6, 0.8, K.glass);
      for (const z of [-1, 1]) box(B, 'solid', 0, 0.42, z * (L / 2 - 0.06), W + 0.04, 0.2, 0.16, K.trim);
      box(B, 'solid', 0, 1.35, L / 2 + 0.006, 0.03, 1.8, 0.02, K.trim);
      plates(B, L, 0.62, 0.5);
      for (const z of [-L / 2 + 0.85, L / 2 - 0.95]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, 0.36, 0.26);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.12), 1.0, L / 2 + 0.01, 0.14, 0.45, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.3), 0.92, -L / 2 - 0.01, 0.34, 0.13, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.12, 1.32, L / 2 + 0.02] };
    }
    function mPickup(B, P) {
      const L = VEH.pickup.l;
      const W = VEH.pickup.w;
      box(B, 'solid', 0, 0.84, -L / 2 + 0.6, W, 0.92, 1.2, P);
      box(B, 'solid', 0, 0.84, -0.6, W, 0.92, 1.8, P);
      box(B, 'solid', 0, 1.6, -0.55, W - 0.12, 0.66, 1.6, K.glass);
      box(B, 'solid', 0, 1.96, -0.55, W - 0.16, 0.07, 1.5, P);
      box(B, 'solid', 0, 0.7, 1.55, W, 0.6, 2.5, P);
      box(B, 'solid', 0, 1.02, 1.55, W - 0.2, 0.06, 2.4, K.chassis);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.05), 1.22, 1.55, 0.1, 0.44, 2.5, P);
      box(B, 'solid', 0, 1.22, L / 2 - 0.05, W, 0.44, 0.1, P);
      for (const z of [-1, 1]) box(B, 'solid', 0, 0.45, z * (L / 2 - 0.05), W + 0.04, 0.2, 0.14, K.chrome);
      plates(B, L, 0.66, 0.6);
      for (const z of [-1.85, 1.75]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, 0.38, 0.28);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.1), 1.08, L / 2 + 0.01, 0.14, 0.36, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.3), 1.0, -L / 2 - 0.01, 0.36, 0.14, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.1, 1.32, L / 2 + 0.02] };
    }
    function mBox(B, P, Q, works) {
      const L = VEH[works ? 'works' : 'box'].l;
      const W = VEH.box.w;
      box(B, 'solid', 0, 1.75, -L / 2 + 1.1, W - 0.1, 2.5, 2.2, P);
      box(B, 'solid', 0, 2.35, -L / 2 - 0.01, W - 0.3, 1.0, 0.04, K.glass);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.045), 2.35, -L / 2 + 0.9, 0.02, 0.8, 1.2, K.glass);
      box(B, 'solid', 0, 0.78, 0.6, 1.2, 0.36, L - 1.4, K.chassis);
      for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.2), -L / 2 + 1.0, 0.5, 0.3);
      for (const x of [-1, 1]) for (const xo of [0.2, 0.52]) wheel(B, x * (W / 2 - xo), L / 2 - 1.6, 0.5, 0.28);
      box(B, 'solid', 0, 0.55, L / 2 - 0.05, W - 0.1, 0.16, 0.1, K.chassis);
      plates(B, L, 0.72, 0.7);
      if (works) {
        box(B, 'solid', 0, 1.05, 1.1, W, 0.3, L - 2.3, K.chassis);
        box(B, 'solid', 0, 2.5, L / 2 - 0.35, 2.1, 2.0, 0.14, K.black);
        for (let i = 0; i < 6; i++) box(B, 'solid', -W / 2 + 0.2 + i * 0.4, 0.9, L / 2 + 0.01, 0.2, 0.36, 0.02, i % 2 ? K.amber : C(0xd12b2b));
        for (const x of [-0.7, 0.7]) box(B, 'glow', x, 3.08, -L / 2 + 1.2, 0.28, 0.18, 0.28, K.amber);
      } else {
        box(B, 'solid', 0, 2.45, 1.15, W, 3.0, L - 2.3, Q);
        box(B, 'solid', 0, 1.4, 1.15, W + 0.02, 0.24, L - 2.3, P);
        box(B, 'solid', 0, 2.45, L / 2 + 0.006, 0.03, 2.8, 0.02, K.trim);
        for (const x of [-1, 1]) box(B, 'glow', x * (W / 2 - 0.08), 3.9, L / 2 + 0.01, 0.1, 0.08, 0.03, K.amber);
      }
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.25), 0.78, L / 2 + 0.01, 0.3, 0.16, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 1.0, -L / 2 - 0.01, 0.36, 0.16, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.08, 0.78, L / 2 + 0.02], arrow: works ? [0, 2.5, L / 2 - 0.27] : null };
    }
    function mLorry(B, P, Q, tanker) {
      const L = VEH[tanker ? 'tanker' : 'lorry'].l;
      const W = VEH.lorry.w;
      box(B, 'solid', 0, 2.0, -L / 2 + 1.2, W - 0.05, 2.9, 2.4, P);
      box(B, 'solid', 0, 3.75, -L / 2 + 1.5, W - 0.2, 0.6, 1.8, P);
      box(B, 'solid', 0, 2.55, -L / 2 - 0.01, W - 0.3, 1.1, 0.04, K.glass);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.02), 2.55, -L / 2 + 0.9, 0.02, 0.9, 1.1, K.glass);
      box(B, 'solid', 0, 0.85, 0.6, W - 0.3, 0.5, L - 1.4, K.chassis);
      if (tanker) {
        addGeo(B, 'solid', T.cylZ, 0, 2.35, 1.6, 1.22, 1.22, L - 3.4, 0, Q);
        box(B, 'solid', 0, 3.62, 1.6, 0.5, 0.12, L - 4, K.chassis);
      } else {
        box(B, 'solid', 0, 2.6, 1.4, W, 2.9, L - 2.8, Q);
        box(B, 'solid', 0, 2.75, 1.4, W + 0.02, 0.5, L - 6, P);
        box(B, 'solid', 0, 2.6, L / 2 + 0.006, 0.03, 2.7, 0.02, K.trim);
      }
      for (const x of [-1, 1]) {
        wheel(B, x * (W / 2 - 0.2), -L / 2 + 0.9, 0.52, 0.3);
        wheel(B, x * (W / 2 - 0.2), -L / 2 + 3.2, 0.52, 0.3);
        for (const z of [L / 2 - 3.6, L / 2 - 2.3, L / 2 - 1.0]) wheel(B, x * (W / 2 - 0.2), z, 0.5, 0.3);
      }
      box(B, 'solid', 0, 0.55, L / 2 - 0.08, W - 0.2, 0.14, 0.1, K.chassis);
      plates(B, L, 0.75, 0.8);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.25), 0.88, L / 2 + 0.01, 0.34, 0.16, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 1.05, -L / 2 - 0.01, 0.38, 0.16, 0.03, K.head);
        box(B, 'glow', x * (W / 2 - 0.08), 3.95, L / 2 + 0.01, 0.1, 0.08, 0.03, K.amber);
      }
      return { ind: [W / 2 - 0.08, 0.88, L / 2 + 0.02] };
    }
    function mCoach(B, P) {
      const L = VEH.coach.l;
      const W = VEH.coach.w;
      box(B, 'solid', 0, 1.95, 0, W, 3.1, L, P);
      box(B, 'solid', 0, 2.55, -0.3, W + 0.03, 1.05, L - 1.6, K.glass);
      box(B, 'solid', 0, 2.3, -L / 2 - 0.01, W - 0.2, 1.7, 0.04, K.glass);
      box(B, 'solid', 0, 2.9, L / 2 + 0.01, W - 0.5, 0.7, 0.03, K.glass);
      box(B, 'solid', 0, 0.9, 0, W + 0.02, 0.18, L - 0.6, K.white);
      for (const z of [-L / 2 + 2.4, L / 2 - 3.0, L / 2 - 1.9]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.2), z, 0.5, 0.3);
      plates(B, L, 0.7, 0.6);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.12), 1.2, L / 2 + 0.01, 0.16, 0.6, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 0.8, -L / 2 - 0.01, 0.4, 0.16, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.1, 1.7, L / 2 + 0.02] };
    }
    function mCaravan(B, P) {
      const L = VEH.caravan.l;
      // Car at the front: shift the builder origin so the car model lands at the front.
      const shift = -L / 2 + 2.25;
      B.oz -= shift;
      mCar(B, 'car', P);
      B.oz += shift;
      box(B, 'solid', 0, 0.5, 0.15, 0.12, 0.08, 1.2, K.chassis);
      box(B, 'solid', 0, 1.55, 2.7, 2.2, 2.2, 5.2, K.cream);
      box(B, 'solid', 0, 1.15, 2.7, 2.22, 0.15, 5.2, P);
      box(B, 'solid', 0, 1.85, 2.4, 2.23, 0.55, 2.2, K.glass);
      for (const x of [-1, 1]) wheel(B, x * 1.0, 2.7, 0.32, 0.24);
      box(B, 'solid', 0, 0.7, L / 2 + 0.005, 0.52, 0.12, 0.03, K.plateR);
      for (const x of [-1, 1]) box(B, 'glow', x * 0.85, 0.75, L / 2 + 0.01, 0.3, 0.14, 0.03, K.tail);
      return { ind: [1.02, 0.75, L / 2 + 0.02] };
    }
    function mPlayer(B) {
      const L = 4.3;
      const W = 1.86;
      const P = C(0xff7b1c);
      box(B, 'solid', 0, 0.52, 0.05, W, 0.52, L - 0.1, P);
      addGeo(B, 'solid', T.box, 0, 0.66, -L / 2 + 0.5, W - 0.04, 0.22, 1.0, 0, P, 0.12);
      box(B, 'solid', 0, 0.98, 0.25, W - 0.26, 0.42, 1.9, K.glass);
      box(B, 'solid', 0, 1.21, 0.3, W - 0.34, 0.06, 1.45, P);
      for (const x of [-0.2, 0.2]) {
        box(B, 'solid', x, 0.785, -1.2, 0.16, 0.012, 1.6, K.black);
        box(B, 'solid', x, 1.243, 0.3, 0.16, 0.012, 1.45, K.black);
        box(B, 'solid', x, 0.785, 1.65, 0.16, 0.012, 0.8, K.black);
      }
      box(B, 'solid', 0, 1.03, L / 2 - 0.22, W - 0.1, 0.06, 0.36, K.black);
      for (const x of [-0.65, 0.65]) box(B, 'solid', x, 0.9, L / 2 - 0.22, 0.06, 0.2, 0.12, K.black);
      box(B, 'solid', 0, 0.3, 0, W + 0.02, 0.12, L - 1.2, K.black);
      for (const z of [-1, 1]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.1), z * 1.35, 0.34, 0.3);
      box(B, 'glow', 0, 0.72, L / 2 + 0.01, W - 0.3, 0.1, 0.03, K.tail);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.3), 0.64, -L / 2 - 0.01, 0.4, 0.1, 0.03, K.head);
        addGeo(B, 'solid', T.cylZ, x * 0.45, 0.34, L / 2 + 0.03, 0.05, 0.05, 0.14, 0, K.chrome);
      }
      plates(B, L, 0.5, 0.42);
    }
    const MODELS = {
      car: (B, P) => mCar(B, 'car', P),
      hatch: (B, P) => mCar(B, 'hatch', P),
      estate: (B, P) => mCar(B, 'estate', P),
      suv: (B, P) => mCar(B, 'suv', P),
      taxi: (B) => mCar(B, 'taxi', C(0xf2c230)),
      van: mVan,
      pickup: mPickup,
      box: (B, P, Q) => mBox(B, P, Q, false),
      works: (B) => mBox(B, K.orange, K.orange, true),
      lorry: (B, P, Q) => mLorry(B, P, Q, false),
      tanker: (B, P) => mLorry(B, P, K.chrome, true),
      coach: mCoach,
      caravan: mCaravan,
    };
    const vehCache = new Map();
    function vehicleGeo(type, paint, trim) {
      const key = `${type}|${paint}|${trim}`;
      let v = vehCache.get(key);
      if (!v) {
        const B = builder();
        const info = MODELS[type](B, C(paint), C(trim));
        v = { solid: keep(geoFrom(B.solid)), glow: keep(geoFrom(B.glow)), ind: info.ind, arrow: info.arrow };
        vehCache.set(key, v);
      }
      return v;
    }
    function vehicleMesh(type, paint, trim) {
      const v = vehicleGeo(type, paint, trim);
      const def = VEH[type];
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const shadow = new THREE.Mesh(PLANE.shadow, MAT.shadow);
      shadow.scale.set(def.w + 0.3, 1, def.l + 0.5);
      shadow.position.y = 0.03;
      group.add(shadow, new THREE.Mesh(v.solid, MAT.solid), new THREE.Mesh(v.glow, MAT.glow));
      const ind = [-1, 1].map((side) => {
        const m = new THREE.Mesh(PLANE.indicator, MAT.indicator);
        m.position.set(side * v.ind[0], v.ind[1], v.ind[2]);
        m.visible = false;
        group.add(m);
        return m;
      });
      let arrow = null;
      if (v.arrow) {
        arrow = new THREE.Mesh(PLANE.arrow, MAT.arrows[0]);
        arrow.position.set(v.arrow[0], v.arrow[1], v.arrow[2] + 0.08);
        group.add(arrow);
      }
      scene.add(group);
      return { group, ind, arrow };
    }

    // Player car.
    const player = (() => {
      const B = builder();
      mPlayer(B);
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const body = new THREE.Group();
      body.rotation.order = 'YXZ';
      group.add(body);
      for (const g of meshesFrom(B, body)) keep(g);
      const shadow = new THREE.Mesh(PLANE.shadow, MAT.shadow);
      shadow.scale.set(2.2, 1, 4.8);
      shadow.position.y = 0.03;
      group.add(shadow);
      scene.add(group);
      return { group, body };
    })();

    // Cones live in one instanced mesh so a lane closure is a single draw call.
    const MAX_CONES = 260;
    const coneGeo = (() => {
      const B = builder();
      addGeo(B, 'solid', T.box, 0, 0.03, 0, 0.42, 0.06, 0.42, 0, C(0x1b1b1b));
      addGeo(B, 'solid', T.cone, 0, 0.42, 0, 0.17, 0.76, 0.17, 0, C(0xff6a10));
      addGeo(B, 'solid', T.cone, 0, 0.47, 0, 0.12, 0.2, 0.12, 0, C(0xf5f5f5));
      return keep(geoFrom(B.solid));
    })();
    const coneMesh = new THREE.InstancedMesh(coneGeo, MAT.cone, MAX_CONES);
    coneMesh.count = 0;
    coneMesh.frustumCulled = false;
    scene.add(coneMesh);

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
    let X = null; // cross-section of the current map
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

    // ---------------------------------------------------------------- themes
    const ground = (side, d, s) => at(s, (side < 0 ? X.uL - 0.35 : X.on1 + 0.35) + side * d, THEME.height(side, d, s));
    const PINES = [0x2f5a2c, 0x3b6b33, 0x264d27, 0x45733a].map(C);
    function pine(B, p, H, col, snow) {
      addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.12, p[2], 0.25, H * 0.25, 0.25, 0, C(0x5b3d26));
      addGeo(B, 'solid', T.cone, p[0], p[1] + H * 0.5, p[2], H * 0.3, H * 0.62, H * 0.3, 0, col);
      addGeo(B, 'solid', T.cone, p[0], p[1] + H * 0.76, p[2], H * 0.21, H * 0.46, H * 0.21, 0, snow ? K.white : shade(col, 1.12));
    }
    function lampPost(B, s, u, armDir, rnd, double) {
      const p = at(s, u, 0);
      const yaw = yawAt(s);
      addGeo(B, 'solid', T.pole, p[0], p[1] + 5, p[2], 0.12, 10, 0.12, 0, C(0x3a3d44));
      for (const dir of double ? [-1, 1] : [armDir]) {
        const a = at(s, u + dir * 1.2, 9.9);
        box(B, 'solid', a[0], a[1], a[2], 2.4, 0.14, 0.14, C(0x3a3d44), yaw);
        const hd = at(s, u + dir * 2.3, 9.75);
        box(B, 'glow', hd[0], hd[1], hd[2], 0.8, 0.16, 0.34, C(0xfff0c8), yaw);
        // A pool of light on the road under the lamp.
        const c = [at(s - 9, u + dir * 2.3 - 9, 0.04), at(s - 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 - 9, 0.04)];
        quad(B, 'pool', c[0], c[1], c[2], c[3], [0.42, 0.3, 0.16], [0, 0], [1, 0], [1, 1], [0, 1]);
      }
      void rnd;
    }
    function building(B, s, side, d, fw, fd, hgt, tint, rnd) {
      const dx = rdx(s);
      const n = Math.sqrt(1 + dx * dx);
      const R = [1 / n, dx / n];
      const F = [dx / n, -1 / n];
      const c = ground(side, d + fd / 2, s);
      const y0 = c[1];
      const y1 = y0 + hgt;
      const corner = (a, b) => [c[0] + R[0] * b + F[0] * a, c[2] + R[1] * b + F[1] * a];
      const pts = [corner(-fw / 2, -fd / 2), corner(-fw / 2, fd / 2), corner(fw / 2, fd / 2), corner(fw / 2, -fd / 2)];
      const lens = [fd, fw, fd, fw];
      let uAcc = rnd() * 4;
      for (let i = 0; i < 4; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 4];
        const u0 = uAcc;
        const u1 = uAcc + lens[i] / 28;
        uAcc = u1;
        quad(B, 'win', [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], tint, [u0, 0], [u1, 0], [u1, hgt / 28], [u0, hgt / 28]);
      }
      quad(B, 'solid', [pts[0][0], y1, pts[0][1]], [pts[1][0], y1, pts[1][1]], [pts[2][0], y1, pts[2][1]], [pts[3][0], y1, pts[3][1]], C(0x1c1e26));
      if (hgt > 90) box(B, 'glow', c[0], y1 + 1.5, c[2], 0.8, 0.8, 0.8, C(0xff2a2a));
    }

    const THEMES = {
      forest: {
        D: [0, 2, 5, 9, 15, 24, 36, 52, 75, 105, 145, 200, 270, 360],
        height(side, d, s) {
          if (d < 2) return -0.25;
          const nz = noise2(s * 0.012 + side * 50, d * 0.04);
          return (d - 2) * 0.1 + nz * 5 * Math.min(1, d / 30) + Math.max(0, d - 90) * 0.28;
        },
        color(side, d, hgt, slope, s) {
          const g = mix(C(0x5f8f3e), C(0x4a7a33), hash2(Math.floor(s / 10) * 3 + side, Math.floor(d / 3)));
          return d < 2 ? shade(g, 0.85) : g;
        },
        median: C(0x5a8a3c),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 24 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 5 + Math.pow(rnd(), 1.5) * 220;
              const p = ground(side, d, s);
              if (rnd() < 0.86) pine(B, p, 9 + rnd() * 10, PINES[Math.floor(rnd() * PINES.length)]);
              else {
                const H = 7 + rnd() * 5;
                addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.3, p[2], 0.18, H * 0.6, 0.18, 0, C(0xe6e2d6));
                addGeo(B, 'solid', T.ico, p[0], p[1] + H * 0.72, p[2], H * 0.28, H * 0.34, H * 0.28, rnd() * 3, C(0x7aa64a));
              }
            }
            if (rnd() < 0.5) {
              const p = ground(side, 4 + rnd() * 30, s0 + rnd() * CHUNK);
              addGeo(B, 'solid', T.ico, p[0], p[1] + 0.3, p[2], 1 + rnd(), 0.8 + rnd() * 0.6, 1 + rnd(), rnd() * 3, C(0x8a8d86));
            }
          }
          // A few shrubs in the central reservation.
          for (let i = 0; i < 3 * dens; i++) {
            const s = s0 + rnd() * CHUNK;
            const p = at(s, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.5, p[2], 0.9, 0.8, 0.9, rnd() * 3, C(0x3f6b30));
          }
        },
      },
      coast: {
        D: [0, 2, 5, 7, 9, 13, 18, 26, 40, 60, 90, 140, 200, 280],
        height(side, d, s) {
          const nz = noise2(s * 0.015 + side * 9, d * 0.05);
          if (side < 0) {
            const sea = SEA_Y - 3 - ry(s);
            if (d <= 7) return -0.15 + d * 0.02;
            if (d >= 13) return sea;
            return lerp(0, sea, (d - 7) / 6) + nz;
          }
          if (d < 3) return 0;
          if (d < 9) return (d - 3) * 0.25;
          if (d < 18) return 1.5 + (d - 9) * 2.6 + nz * 1.5;
          return 25 + (d - 18) * 0.06 + noise2(s * 0.01, d * 0.03) * 5;
        },
        color(side, d, hgt, slope, s) {
          if (slope > 1.2) return mix(C(0xe7e4da), C(0xcfcabd), hash2(Math.floor(s / 5), d));
          if (side < 0 && d > 12) return C(0x8c7f63);
          return mix(C(0x7aa356), C(0x6a9448), hash2(Math.floor(s / 10) + side, Math.floor(d / 4)));
        },
        median: C(0x7aa356),
        decor(B, s0, s1, rnd, dens) {
          // Fence posts along the cliff edge, rocks in the surf, cottages and gorse on top.
          for (let s = Math.ceil(s0 / 5) * 5; s < s1; s += 5) {
            const p = ground(-1, 5.5, s);
            addGeo(B, 'solid', T.box, p[0], p[1] + 0.5, p[2], 0.12, 1.0, 0.12, 0, C(0x6b5639));
          }
          for (let i = 0; i < 3 * dens; i++) {
            const s = s0 + rnd() * CHUNK;
            const p = at(s, X.uL - 14 - rnd() * 40, 0);
            addGeo(B, 'solid', T.ico, p[0], SEA_Y + rnd(), p[2], 2 + rnd() * 3, 1.5 + rnd() * 2, 2 + rnd() * 3, rnd() * 3, C(0x9a958a));
          }
          for (let i = 0; i < 10 * dens; i++) {
            const p = ground(1, 20 + rnd() * 200, s0 + rnd() * CHUNK);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.4, p[2], 1.2 + rnd(), 0.8, 1.2 + rnd(), rnd() * 3, rnd() < 0.4 ? C(0xc8b23a) : C(0x4f7a37));
          }
          if (rnd() < 0.35 * dens) {
            const s = s0 + rnd() * CHUNK;
            const p = ground(1, 30 + rnd() * 70, s);
            const yaw = yawAt(s) + (rnd() - 0.5) * 0.6;
            box(B, 'solid', p[0], p[1] + 2, p[2], 9, 4, 6, C(0xf1efe8), yaw);
            for (const dir of [-1, 1]) {
              addGeo(B, 'solid', T.box, p[0] + Math.sin(yaw) * dir * 1.5, p[1] + 4.9, p[2] + Math.cos(yaw) * dir * 1.5, 9.4, 0.25, 3.6, yaw, C(0x4b5563), dir * 0.55);
            }
          }
        },
      },
      desert: {
        D: [0, 2, 6, 12, 20, 32, 50, 75, 110, 160, 230, 320],
        height(side, d, s) {
          if (d < 2) return -0.1;
          return noise2(s * 0.008 + side * 31, d * 0.02) * 2.2 - 0.3;
        },
        color(side, d, hgt, slope, s) {
          return mix(C(0xd8955a), C(0xc4794a), hash2(Math.floor(s / 12) + side * 5, Math.floor(d / 6)) * 0.8);
        },
        median: C(0xcf8a52),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 5 * dens; i++) {
              const p = ground(side, 6 + rnd() * 160, s0 + rnd() * CHUNK);
              const H = 3 + rnd() * 4;
              const green = C(0x4f7a3a);
              addGeo(B, 'solid', T.pole, p[0], p[1] + H / 2, p[2], 0.35, H, 0.35, 0, green);
              for (const dir of [-1, 1]) {
                if (rnd() < 0.3) continue;
                const ay = p[1] + H * (0.35 + rnd() * 0.25);
                addGeo(B, 'solid', T.pole, p[0] + dir * 0.6, ay, p[2], 0.22, 0.3, 0.22, 0, green, 0, Math.PI / 2);
                addGeo(B, 'solid', T.pole, p[0] + dir * 0.85, ay + 0.6, p[2], 0.22, 1.3, 0.22, 0, green);
              }
            }
            for (let i = 0; i < 9 * dens; i++) {
              const p = ground(side, 3 + rnd() * 200, s0 + rnd() * CHUNK);
              const big = rnd() < 0.3;
              addGeo(B, 'solid', T.ico, p[0], p[1] + (big ? 0.8 : 0.25), p[2], big ? 2 + rnd() * 2 : 0.6, big ? 1.5 + rnd() : 0.45, big ? 2 + rnd() * 2 : 0.6, rnd() * 3, big ? C(0xa8553a) : C(0x8a7a45));
            }
          }
          for (let s = Math.ceil(s0 / 45) * 45; s < s1; s += 45) {
            const p = ground(-1, 10, s);
            const yaw = yawAt(s);
            addGeo(B, 'solid', T.pole, p[0], p[1] + 4.5, p[2], 0.14, 9, 0.14, 0, C(0x5a4030));
            box(B, 'solid', p[0], p[1] + 8.4, p[2], 2.2, 0.14, 0.14, C(0x5a4030), yaw);
          }
          for (let i = 0; i < 2 * dens; i++) {
            const p = at(s0 + rnd() * CHUNK, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.25, p[2], 0.6, 0.45, 0.6, rnd() * 3, C(0x8a7a45));
          }
          if (rnd() < 0.07) {
            const side = rnd() < 0.5 ? -1 : 1;
            const s = s0 + rnd() * CHUNK;
            const p = ground(side, 170 + rnd() * 80, s);
            const w = 60 + rnd() * 60;
            const hh = 40 + rnd() * 40;
            box(B, 'solid', p[0], p[1] + hh / 2 - 2, p[2], w, hh, w * 0.8, C(0xa8553a), yawAt(s) + rnd());
            box(B, 'solid', p[0], p[1] + hh - 1, p[2], w * 0.9, 3, w * 0.72, C(0x8e4430), yawAt(s) + rnd());
          }
        },
      },
      alpine: {
        D: [0, 2, 4, 7, 11, 16, 23, 32, 45, 62, 85, 115, 155, 210, 280],
        height(side, d, s) {
          if (d < 2) return -0.1;
          const x = d - 2;
          return 0.32 * Math.pow(x, 1.3) + noise2(s * 0.01 + side * 13, d * 0.025) * 9 * Math.min(1, x / 25);
        },
        color(side, d, hgt, slope, s) {
          const n = hash2(Math.floor(s / 8) + side * 3, Math.floor(d / 5));
          if (slope > 1.05 && n > 0.25) return mix(C(0x6f757c), C(0x878d94), n);
          return mix(C(0xf2f5f8), C(0xdde5ee), n);
        },
        median: C(0xe8edf2),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 20 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 6 + Math.pow(rnd(), 1.4) * 140;
              if (d < 45 && inTunnel(s, 20)) continue;
              const p = ground(side, d, s);
              pine(B, p, 7 + rnd() * 8, PINES[Math.floor(rnd() * PINES.length)], true);
            }
            for (let i = 0; i < 3 * dens; i++) {
              const p = ground(side, 8 + rnd() * 120, s0 + rnd() * CHUNK);
              addGeo(B, 'solid', T.ico, p[0], p[1] + 1, p[2], 2 + rnd() * 3, 2 + rnd() * 2, 2 + rnd() * 3, rnd() * 3, C(0x777d84));
            }
          }
          for (let s = Math.ceil(s0 / 25) * 25; s < s1; s += 25) {
            if (inTunnel(s)) continue;
            const p = at(s, X.uL - 0.7, 0);
            addGeo(B, 'solid', T.box, p[0], p[1] + 0.8, p[2], 0.08, 1.6, 0.08, 0, C(0x1d1f22));
            addGeo(B, 'solid', T.box, p[0], p[1] + 1.5, p[2], 0.09, 0.3, 0.09, 0, C(0xff6a10));
          }
        },
      },
      city: {
        D: [0, 1.0, 1.05, 8, 25, 55, 100, 160, 240, 330],
        height(side, d) {
          return d <= 1.0 ? 0 : -18;
        },
        color(side, d, hgt, slope, s) {
          if (slope > 3) return C(0x5d6068);
          return mix(C(0x16171d), C(0x23252e), hash2(Math.floor(s / 20) + side, Math.floor(d / 10)));
        },
        median: C(0x5d6068),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 3 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 12 + Math.pow(rnd(), 0.8) * 210;
              const hgt = 22 + Math.pow(rnd(), 2) * 150 + d * 0.15;
              const t = 0.55 + rnd() * 0.45;
              building(B, s, side, d, 16 + rnd() * 20, 16 + rnd() * 20, hgt, [t, t * (0.9 + rnd() * 0.1), Math.min(1, t * 1.1)], rnd);
            }
          }
          for (let s = Math.ceil(s0 / 40) * 40; s < s1; s += 40) {
            lampPost(B, s, X.uL - 0.4, 1, rnd, false);
            lampPost(B, s + 20, X.uR + 0.3, 0, rnd, true);
            lampPost(B, s, X.on1 + 0.4, -1, rnd, false);
          }
          for (let s = Math.ceil(s0 / 30) * 30; s < s1; s += 30) {
            for (const u of [0, (X.on0 + X.on1) / 2]) {
              const p = at(s, u, -9.3);
              box(B, 'solid', p[0], p[1], p[2], 3, 17.4, 2, C(0x4c4f57), yawAt(s));
            }
          }
          for (let s = s0; s < s1 - 1e-6; s += STEP) {
            const f = forks.length ? forkAt(s) || forkAt(s + STEP) : null;
            const spans = f ? [[X.uL - 1.1, f.uB - 1e-4], [f.uB + 1e-4, X.on1 + 1.1]] : [[X.uL - 1.1, X.on1 + 1.1]];
            for (const [ua, ub] of spans) quad(B, 'solid', at(s, ua, -0.9), at(s, ub, -0.9), at(s + STEP, ub, -0.9), at(s + STEP, ua, -0.9), C(0x3c3f47));
          }
        },
      },
    };
    let THEME = THEMES.forest;

    // ---------------------------------------------------------------- chunks
    const chunks = new Map();
    const viewAhead = () => map.look.fogFar + 40;
    function dens() {
      return prefs.quality === 'low' ? 0.5 : 1;
    }
    function buildChunk(k) {
      warp = true;
      try {
        return buildChunkWarped(k);
      } finally {
        warp = false;
      }
    }
    function buildChunkWarped(k) {
      const s0 = k * CHUNK;
      const s1 = s0 + CHUNK;
      const o = at(s0, 0, 0);
      const B = builder(o[0], o[1], o[2]);
      const rnd = mulberry((runSeed * 9973 + k * 7919) >>> 0);
      const group = new THREE.Group();
      group.position.set(o[0], o[1], o[2]);
      const extras = [];
      const extra = (mesh, s, u, up, yawOff = 0) => {
        const p = at(s, u, up);
        mesh.position.set(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
        mesh.rotation.y = yawAt(s) + yawOff;
        extras.push(mesh);
      };
      // Ground texture runs along s; restart it every kilometre (a whole number of tiles) so the
      // coordinates stay small.
      const tBase = Math.floor(s0 / 1000) * 1000;
      const tv = (x) => (x - tBase) / 4;
      // Road surfaces: ours, and the oncoming carriageway beyond the central reservation.
      for (let s = s0; s < s1 - 1e-6; s += STEP) {
        const sb = s + STEP;
        const va = s / ROAD_TEX;
        const vb = sb / ROAD_TEX;
        const f = forks.length ? forkAt(s) || forkAt(sb) : null;
        if (f && (forkO(f, s) > 0 || forkO(f, sb) > 0)) {
          // Through a fork our carriageway is two strips, one per branch.
          const e = 1e-4;
          const tB = (f.uB - X.uL) / (X.uR - X.uL);
          quad(B, 'road', at(s, X.uL, 0), at(s, f.uB - e, 0), at(sb, f.uB - e, 0), at(sb, X.uL, 0), K.white, [0, va], [tB, va], [tB, vb], [0, vb]);
          quad(B, 'road', at(s, f.uB + e, 0), at(s, X.uR, 0), at(sb, X.uR, 0), at(sb, f.uB + e, 0), K.white, [tB, va], [1, va], [1, vb], [tB, vb]);
        } else quad(B, 'road', at(s, X.uL, 0), at(s, X.uR, 0), at(sb, X.uR, 0), at(sb, X.uL, 0), K.white, [0, va], [1, va], [1, vb], [0, vb]);
        quad(B, 'road', at(s, X.on0, 0), at(s, X.on1, 0), at(sb, X.on1, 0), at(sb, X.on0, 0), K.white, [1, va], [0, va], [0, vb], [1, vb]);
        if (X.medianW > 1.5) {
          const mw = (X.on0 - X.uR - 0.6) / 4;
          quad(B, 'terrain', at(s, X.uR + 0.3, -0.12), at(s, X.on0 - 0.3, -0.12), at(sb, X.on0 - 0.3, -0.12), at(sb, X.uR + 0.3, -0.12), THEME.median, [0, tv(s)], [mw, tv(s)], [mw, tv(sb)], [0, tv(sb)]);
        }
        else quad(B, 'solid', at(s, X.uR, 0), at(s, X.on0, 0), at(sb, X.on0, 0), at(sb, X.uR, 0), C(0x55585e));
      }
      // Ground on both sides.
      const D = THEME.D;
      for (const side of [-1, 1]) {
        for (let s = s0; s < s1 - 1e-6; s += STEP) {
          for (let i = 0; i < D.length - 1; i++) {
            const da = D[i];
            const db = D[i + 1];
            const ha = THEME.height(side, da, s);
            const hb = THEME.height(side, db, s);
            const col = THEME.color(side, (da + db) / 2, (ha + hb) / 2, Math.abs(hb - ha) / (db - da), s);
            quad(B, 'terrain', ground(side, da, s), ground(side, db, s), ground(side, db, s + STEP), ground(side, da, s + STEP), col, [da / 4, tv(s)], [db / 4, tv(s)], [db / 4, tv(s + STEP)], [da / 4, tv(s + STEP)]);
          }
        }
      }
      // Barriers.
      const city = map.theme === 'city';
      if (city) {
        concrete(B, s0, s1, X.uL - 0.3, 1.05);
        concrete(B, s0, s1, X.on1 + 0.3, 1.05);
      } else {
        guardrail(B, s0, s1, X.uL - 0.05, 1);
        guardrail(B, s0, s1, X.on1 + 0.05, -1);
      }
      if (map.median === 'concrete') concrete(B, s0, s1, X.uR + 0.3, 0.85);
      else {
        guardrail(B, s0, s1, X.uR + 0.05, -1);
        guardrail(B, s0, s1, X.on0 - 0.05, 1);
      }
      // Road studs every 18 m: white on the lane lines, red at the left edge, amber by the central
      // reservation. Tiny, but they flick past right beside the car.
      for (let s = Math.ceil((s0 - 6) / ROAD_TEX) * ROAD_TEX + 6; s < s1; s += ROAD_TEX) {
        if (s < s0) continue;
        const yaw = yawAt(s);
        const f = forks.length ? forkAt(s) : null;
        for (let i = 0; i <= X.lanes; i++) {
          const edge = i === 0 ? -0.1 : i === X.lanes ? 0.1 : 0;
          const u = X.uL + EDGE + i * X.laneW + edge;
          // At a fork's split line the studs follow both branches.
          for (const uu of f && i === f.k && forkO(f, s) > 0.05 ? [u - 0.01, u + 0.01] : [u]) {
            const p = at(s, uu, 0.025);
            addGeo(B, 'glow', T.box, p[0], p[1], p[2], 0.11, 0.05, 0.17, yaw, i === 0 ? STUD.red : i === X.lanes ? STUD.amber : STUD.white);
          }
        }
      }
      // Overpasses: driving under something is one of the strongest cues for speed.
      const kb0 = Math.max(0, Math.floor((s0 - 1500) / 2100) - 1);
      for (let kb = kb0; kb < kb0 + 3; kb++) {
        const sb = bridgeS(kb);
        if (sb >= s0 && sb < s1 && !inTunnel(sb, 60) && !inFork(sb, 60)) overpass(B, sb);
      }
      // Marker posts every 50 m (a cheap but strong cue for speed).
      if (!city) {
        for (let s = Math.ceil(s0 / 50) * 50; s < s1; s += 50) {
          if (inTunnel(s)) continue;
          const p = at(s, X.uL - 0.75, 0);
          addGeo(B, 'solid', T.box, p[0], p[1] + 0.55, p[2], 0.14, 1.1, 0.14, 0, K.white);
          addGeo(B, 'glow', T.box, p[0], p[1] + 0.95, p[2] + 0.075, 0.08, 0.14, 0.02, yawAt(s), C(0xff8a1a));
        }
      }
      buildTunnels(B, s0, s1);
      THEME.decor(B, s0, s1, rnd, dens());
      // Overhead sign gantries every kilometre.
      for (let s = Math.ceil((s0 - 640) / 1000) * 1000 + 640; s < s1; s += 1000) {
        if (s < s0 || s < 600 || inTunnel(s, 30) || inFork(s, 40)) continue;
        const uA = X.uL - 0.7;
        const uB = X.uR + 0.4;
        for (const u of [uA, uB]) {
          const p = at(s, u, 0);
          box(B, 'solid', p[0], p[1] + 3.7, p[2], 0.35, 7.4, 0.35, C(0x8a8f97), yawAt(s));
        }
        const m = at(s, (uA + uB) / 2, 6.5);
        box(B, 'solid', m[0], m[1], m[2], uB - uA, 0.5, 0.5, C(0x8a8f97), yawAt(s));
        const back = at(s + 0.12, 0, 8.4);
        box(B, 'solid', back[0], back[1], back[2], 7.8, 4.0, 0.15, C(0x2b2f36), yawAt(s));
        extra(new THREE.Mesh(PLANE.sign, MAT.signs[Math.floor(s / 1000) % MAT.signs.length]), s, 0, 8.4);
      }
      // Forks: warning signs, then the gap, island and cushion.
      for (const f of forks) {
        for (const ahead of [480, 240]) {
          const s = f.s0 - ahead;
          if (s < s0 || s >= s1) continue;
          for (const u of [X.uL - 1.4, X.uR + 0.3]) {
            const p = at(s, u, 0);
            addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.1, 2.4, 0.1, 0, C(0x8a8f97));
            extra(new THREE.Mesh(PLANE.works, MAT.forkSign), s, u, 3.4);
          }
        }
        if (f.s1 > s0 && f.s0 < s1) forkGeometry(B, f, Math.max(s0, f.s0), Math.min(s1, f.s1), rnd);
      }
      // Roadworks warning signs and billboards.
      for (const z of works) {
        for (const ahead of [500, 250]) {
          const s = z.s0 - ahead;
          if (s < s0 || s >= s1) continue;
          const u = z.side < 0 ? X.uL - 1.4 : X.uR + 0.3;
          const p = at(s, u, 0);
          addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.1, 2.4, 0.1, 0, C(0x8a8f97));
          extra(new THREE.Mesh(PLANE.works, MAT.worksSign), s, u, 3.4);
        }
      }
      if (city && rnd() < 0.3) {
        const side = rnd() < 0.5 ? -1 : 1;
        const s = s0 + rnd() * CHUNK;
        const u = side < 0 ? X.uL - 7 : X.on1 + 7;
        const p = at(s, u, -18);
        box(B, 'solid', p[0], p[1] + 13, p[2], 0.5, 26, 0.5, C(0x2a2c33));
        extra(new THREE.Mesh(PLANE.neon, MAT.neon[Math.floor(rnd() * MAT.neon.length)]), s, u, 11, -side * 0.45);
      }
      const geos = meshesFrom(B, group);
      for (const e of extras) group.add(e);
      scene.add(group);
      return { group, geos };
    }
    const STUD = { white: C(0xe6ebef), red: C(0xff3a30), amber: C(0xffa62a) };
    /** Where the k-th overpass sits: roughly every 2.1 km, kept clear of the sign gantries. */
    function bridgeS(k) {
      let s = 1500 + k * 2100 + (mulberry((runSeed * 31 + k * 104729) >>> 0)() - 0.5) * 900;
      const g = (((s - 640) % 1000) + 1000) % 1000;
      if (g < 40 || g > 960) s += 90;
      return s;
    }
    function overpass(B, s) {
      const yaw = yawAt(s);
      const city = map.theme === 'city';
      const face = city ? C(0x2c2f37) : C(0xb3afa6);
      const under = city ? C(0x1d1f25) : C(0x8a867e);
      const uA = X.uL - 9;
      const uB = X.on1 + 9;
      const uM = (uA + uB) / 2;
      const deck = at(s, uM, 7.1);
      box(B, 'solid', deck[0], deck[1], deck[2], uB - uA, 1.1, 9, under, yaw);
      for (const e of [-4.45, 4.45]) {
        const q = at(s + e, uM, 8.1);
        box(B, 'solid', q[0], q[1], q[2], uB - uA, 0.95, 0.35, face, yaw);
      }
      const piers = [X.uL - 4, X.on1 + 4];
      if (X.on0 - X.uR > 2.5) piers.push((X.uR + X.on0) / 2);
      for (const u of piers) {
        const p = at(s, u, 0);
        box(B, 'solid', p[0], p[1] + 3.3, p[2], 1.3, 6.6, 2.4, face, yaw);
      }
      if (city) {
        for (const e of [-4.6, 4.6]) {
          const q = at(s + e, uM, 7.5);
          box(B, 'glow', q[0], q[1], q[2], uB - uA, 0.12, 0.05, C(0x48e0ff), yaw);
        }
      }
    }
    /** `u` is a sideways position, or a function of s for barriers that move (fork islands). */
    function guardrail(B, s0, s1, u, face) {
      const col = C(0xb4bac2);
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        if (inTunnel(s + step / 2)) continue;
        quad(B, 'solid', at(s, uf(s), 0.48), at(sb, uf(sb), 0.48), at(sb, uf(sb), 0.82), at(s, uf(s), 0.82), col);
      }
      for (let s = Math.ceil(s0 / 4) * 4; s < s1; s += 4) {
        if (inTunnel(s)) continue;
        const p = at(s, uf(s) - face * 0.12, 0);
        addGeo(B, 'solid', T.box, p[0], p[1] + 0.42, p[2], 0.12, 0.84, 0.12, yawAt(s), C(0x6d727a));
      }
    }
    function concrete(B, s0, s1, u, hgt) {
      const col = C(0xc9c6bd);
      const side = C(0xb2afa6);
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        const ua = uf(s);
        const ub = uf(sb);
        quad(B, 'solid', at(s, ua - 0.3, 0), at(sb, ub - 0.3, 0), at(sb, ub - 0.11, hgt), at(s, ua - 0.11, hgt), side);
        quad(B, 'solid', at(s, ua + 0.3, 0), at(sb, ub + 0.3, 0), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), side);
        quad(B, 'solid', at(s, ua - 0.11, hgt), at(sb, ub - 0.11, hgt), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), col);
      }
    }

    // ---------------------------------------------------------------- fork scenery
    const ISLAND = { forest: C(0x5f8f3e), coast: C(0x7aa356), desert: C(0xd8955a), alpine: C(0xe7e4da), city: C(0x1b1c22) };
    /**
     * Everything in a fork's gap between s = a and b: tarmac and hatching before the island,
     * shoulders, kerbs, barriers and scenery on it, and the crash cushion at its nose. Built in
     * true road positions (no warp).
     */
    function forkGeometry(B, f, a, b, rnd) {
      const was = warp;
      warp = false;
      const city = map.theme === 'city';
      const tu = 0.35 / (X.uR - X.uL); // a plain strip of asphalt in the road texture
      const line = C(0xdcdcd6);
      const kerb = C(0xb9bcc2);
      const pts = [a];
      for (let s = Math.ceil(a / STEP) * STEP; s < b; s += STEP) if (s > a + 0.01) pts.push(s);
      for (const s of [f.sN, f.sT]) if (s > a + 0.01 && s < b - 0.01) pts.push(s);
      pts.push(b);
      pts.sort((x, y) => x - y);
      const oOf = (s) => forkO(f, s);
      for (let j = 0; j < pts.length - 1; j++) {
        const sa = pts[j];
        const sb = pts[j + 1];
        const oa = oOf(sa);
        const ob = oOf(sb);
        if (oa < 0.01 && ob < 0.01) continue;
        const va = sa / ROAD_TEX;
        const vb = sb / ROAD_TEX;
        const island = sa >= f.sN - 1e-6 && sb <= f.sT + 1e-6;
        const tar = (ua, ub, uc, ud) => quad(B, 'road', at(sa, ua, 0), at(sa, ub, 0), at(sb, uc, 0), at(sb, ud, 0), K.white, [tu, va], [tu, va], [tu, vb], [tu, vb]);
        if (!island) tar(f.uB - oa, f.uB + oa, f.uB + ob, f.uB - ob);
        else {
          tar(f.uB - oa, f.uB - oa + EDGE, f.uB - ob + EDGE, f.uB - ob);
          tar(f.uB + oa - EDGE, f.uB + oa, f.uB + ob, f.uB + ob - EDGE);
        }
        // Solid edge lines where the two carriageways part.
        if (oa > 0.12 || ob > 0.12) {
          quad(B, 'glow', at(sa, f.uB - oa, 0.012), at(sa, f.uB - oa + 0.15, 0.012), at(sb, f.uB - ob + 0.15, 0.012), at(sb, f.uB - ob, 0.012), line);
          quad(B, 'glow', at(sa, f.uB + oa - 0.15, 0.012), at(sa, f.uB + oa, 0.012), at(sb, f.uB + ob, 0.012), at(sb, f.uB + ob - 0.15, 0.012), line);
        }
        if (!island) continue;
        const iLa = f.uB - oa + EDGE;
        const iLb = f.uB - ob + EDGE;
        const iRa = f.uB + oa - EDGE;
        const iRb = f.uB + ob - EDGE;
        if (city) {
          // The decks part over a drop to the street.
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, -18), at(sa, iLa, -18), C(0x3c3f47));
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, -18), at(sb, iRb, -18), C(0x3c3f47));
          quad(B, 'terrain', at(sa, iLa, -18), at(sa, iRa, -18), at(sb, iRb, -18), at(sb, iLb, -18), ISLAND.city, [0, sa / 4], [(iRa - iLa) / 4, sa / 4], [(iRb - iLb) / 4, sb / 4], [0, sb / 4]);
        } else {
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, 0.15), at(sa, iLa, 0.15), kerb);
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, 0.15), at(sb, iRb, 0.15), kerb);
          const tb = Math.floor(sa / 1000) * 1000;
          quad(B, 'terrain', at(sa, iLa, 0.15), at(sa, iRa, 0.15), at(sb, iRb, 0.15), at(sb, iLb, 0.15), ISLAND[map.theme] || ISLAND.forest, [0, (sa - tb) / 4], [(iRa - iLa) / 4, (sa - tb) / 4], [(iRb - iLb) / 4, (sb - tb) / 4], [0, (sb - tb) / 4]);
        }
      }
      // Hatching in the gap before the island and after it.
      for (let sc = Math.ceil(a / 9) * 9; sc < b; sc += 9) {
        const o = oOf(sc);
        if (o < 0.7 || (sc + 4.5 > f.sN - 3 && sc < f.sT)) continue;
        const o2 = oOf(sc + 4);
        for (const side of [-1, 1]) {
          const e0 = f.uB + side * (o - 0.25);
          const e1 = f.uB + side * Math.min(0.15, o2 - 0.25);
          const pa = at(sc, e0, 0.012);
          const pb = at(sc + 0.5, e0, 0.012);
          const pc = at(sc + 4.5, e1, 0.012);
          const pd = at(sc + 4, e1, 0.012);
          if (side < 0) quad(B, 'glow', pa, pd, pc, pb, line);
          else quad(B, 'glow', pa, pb, pc, pd, line);
        }
      }
      // Barriers along the island.
      const ia = Math.max(a, f.sN);
      const ib = Math.min(b, f.sT);
      if (ib > ia) {
        if (city) {
          concrete(B, ia, ib, (s) => f.uB - oOf(s) + EDGE + 0.3, 1.05);
          concrete(B, ia, ib, (s) => f.uB + oOf(s) - EDGE - 0.3, 1.05);
        } else {
          guardrail(B, ia, ib, (s) => f.uB - oOf(s) + EDGE + 0.05, -1);
          guardrail(B, ia, ib, (s) => f.uB + oOf(s) - EDGE - 0.05, 1);
        }
        forkDecor(B, f, ia, ib, rnd);
      }
      // The crash cushion: yellow and black, right where the island begins.
      if (f.sN - 3 >= a && f.sN - 3 < b) {
        for (let i = 0; i < 4; i++) {
          const sc = f.sN - 3 + i * 0.75 + 0.375;
          const p = at(sc, f.uB, 0.45);
          box(B, 'solid', p[0], p[1], p[2], 1.1, 0.9, 0.74, i % 2 ? C(0x1d1f22) : C(0xf2c21a), yawAt(sc));
        }
        const p = at(f.sN - 3.05, f.uB, 0.6);
        box(B, 'glow', p[0], p[1], p[2], 1.1, 0.5, 0.04, C(0xffc21a), yawAt(f.sN));
      }
      warp = was;
    }
    /** Trees, rocks, a stepped butte or a tower on a fork's island, by theme. */
    function forkDecor(B, f, a, b, rnd) {
      const theme = map.theme;
      const widthAt = (s) => 2 * forkO(f, s) - 2 * EDGE;
      // Big centrepieces where the island is wide: built in 20 m slices so they span chunks.
      for (let s = Math.ceil(a / 20) * 20; s < b; s += 20) {
        const w = widthAt(s + 10);
        const env = clamp(Math.min(s - f.sN - 40, f.sT - 40 - s) / 120, 0, 1);
        const hz = hash2(f.seed % 1000, Math.floor(s / 20));
        if (theme === 'desert' && w > 22 && env > 0) {
          const H = env * (18 + 26 * hash2(f.seed % 977, Math.floor(s / 60)));
          const p = at(s + 10, f.uB, 0);
          box(B, 'solid', p[0], p[1] + H / 2, p[2], w - 12, H, 20.5, mix(C(0xa0503a), C(0x8c4230), hz), yawAt(s + 10));
          box(B, 'solid', p[0], p[1] + H + 1, p[2], (w - 12) * 0.92, 2, 19, C(0x7e3a2a), yawAt(s + 10));
        } else if (theme === 'city' && w > 18 && env > 0 && hz < 0.6) {
          const H = 30 + 120 * hash2(f.seed % 911, Math.floor(s / 40));
          const p = at(s + 10, f.uB, -18);
          const fw = Math.min(w - 8, 26);
          box(B, 'solid', p[0], p[1] + H / 2, p[2], fw, H, 16, C(0x2a2c33), yawAt(s + 10));
          for (let y = 6; y < H - 2; y += 7) {
            const q = at(s + 1.9, f.uB, -18 + y);
            box(B, 'glow', q[0], q[1], q[2], fw * 0.8, 1.2, 0.05, hash2(y, s) < 0.5 ? C(0xffd9a0) : C(0x9fd6ff), yawAt(s + 10));
          }
        } else if (theme === 'alpine' && w > 16 && env > 0 && hz < 0.5) {
          const H = 10 + 25 * env * hash2(f.seed % 733, Math.floor(s / 20));
          const p = at(s + 10, f.uB + (hz - 0.25) * (w - 16), 0);
          const rad = Math.min(w - 8, 22) / 2;
          addGeo(B, 'solid', T.peak, p[0], p[1] + H / 2, p[2], rad, H, 9, hz * 6, C(0x6d7580));
          addGeo(B, 'solid', T.peak, p[0], p[1] + H * 0.8, p[2], rad * 0.4, H * 0.4, 3.6, hz * 6, K.white);
        }
      }
      // Smaller things scattered over the rest.
      const n = Math.min(14, Math.round(((b - a) * Math.max(0, widthAt((a + b) / 2))) / 260 * dens()));
      for (let i = 0; i < n; i++) {
        const s = a + rnd() * (b - a);
        const w = widthAt(s);
        if (w < 5) continue;
        const env = clamp(Math.min(s - f.sN - 40, f.sT - 40 - s) / 120, 0, 1);
        // Keep clear of the centrepiece.
        let u = f.uB + (rnd() - 0.5) * (w - 3);
        if ((theme === 'desert' && w > 22 && env > 0) || (theme === 'city' && w > 18)) {
          const half = theme === 'city' ? Math.min(w - 8, 26) / 2 + 1 : (w - 12) / 2 + 1;
          if (Math.abs(u - f.uB) < half) continue;
        }
        if (theme === 'city') continue;
        const p = at(s, u, 0.15);
        if (theme === 'forest') pine(B, p, 8 + rnd() * 9, PINES[Math.floor(rnd() * PINES.length)]);
        else if (theme === 'alpine') {
          if (rnd() < 0.6) pine(B, p, 6 + rnd() * 7, PINES[Math.floor(rnd() * PINES.length)], true);
          else addGeo(B, 'solid', T.ico, p[0], p[1] + 0.6, p[2], 1.5 + rnd() * 2, 1.2 + rnd(), 1.5 + rnd() * 2, rnd() * 3, C(0x777d84));
        } else if (theme === 'desert') {
          const H = 3 + rnd() * 3;
          addGeo(B, 'solid', T.pole, p[0], p[1] + H / 2, p[2], 0.35, H, 0.35, 0, C(0x4f7a3a));
          if (rnd() < 0.6) addGeo(B, 'solid', T.pole, p[0] + 0.7, p[1] + H * 0.6, p[2], 0.22, 1.3, 0.22, 0, C(0x4f7a3a));
        } else addGeo(B, 'solid', T.ico, p[0], p[1] + 0.4, p[2], 1.2 + rnd(), 0.8, 1.2 + rnd(), rnd() * 3, rnd() < 0.4 ? C(0xc8b23a) : C(0x4f7a37));
      }
    }
    function buildTunnels(B, s0, s1) {
      for (const t of tunnels) {
        const a = Math.max(s0, t.s0);
        const b = Math.min(s1, t.s1);
        if (a >= b) continue;
        const uA = X.uL - 0.3;
        const uB = X.on1 + 0.3;
        const tile = C(0xc9c3b2);
        const dark = C(0x3b3e44);
        for (let s = a; s < b - 1e-6; s = Math.min(b, s + STEP)) {
          const sn = Math.min(b, s + STEP);
          for (const [u, dir] of [
            [uA, 1],
            [uB, -1],
          ]) {
            quad(B, 'solid', at(s, u, 0), at(sn, u, 0), at(sn, u, 2.6), at(s, u, 2.6), tile);
            quad(B, 'solid', at(s, u, 2.6), at(sn, u, 2.6), at(sn, u, 5.6), at(s, u, 5.6), dark);
            quad(B, 'solid', at(s, u, 5.6), at(sn, u, 5.6), at(sn, u + dir * 1.6, 6.7), at(s, u + dir * 1.6, 6.7), dark);
          }
          quad(B, 'solid', at(s, uA + 1.6, 6.7), at(sn, uA + 1.6, 6.7), at(sn, uB - 1.6, 6.7), at(s, uB - 1.6, 6.7), C(0x2c2e33));
          quad(B, 'solid', at(s, uA - 26, 15), at(sn, uA - 26, 15), at(sn, uB + 26, 15), at(s, uB + 26, 15), C(0xeef2f6));
        }
        for (let s = Math.ceil(a / 7) * 7; s < b; s += 7) {
          for (const u of [uA + 0.9, uB - 0.9]) {
            const p = at(s, u, 6.05);
            box(B, 'glow', p[0], p[1], p[2], 0.5, 0.12, 1.8, C(0xffcf7a), yawAt(s));
          }
        }
        for (const s of [t.s0, t.s1]) {
          if (s < s0 || s >= s1) continue;
          const rock = C(0x6d6a66);
          quad(B, 'solid', at(s, uA - 26, -2), at(s, uA, -2), at(s, uA, 15), at(s, uA - 26, 15), rock);
          quad(B, 'solid', at(s, uB, -2), at(s, uB + 26, -2), at(s, uB + 26, 15), at(s, uB, 15), rock);
          quad(B, 'solid', at(s, uA, 6.7), at(s, uB, 6.7), at(s, uB, 15), at(s, uA, 15), rock);
          const fr = C(0xa9a59b);
          quad(B, 'solid', at(s, uA - 0.8, 6.7), at(s, uB + 0.8, 6.7), at(s, uB + 0.8, 7.6), at(s, uA - 0.8, 7.6), fr);
        }
      }
    }
    function dropChunk(k, c) {
      scene.remove(c.group);
      for (const g of c.geos) g.dispose();
      chunks.delete(k);
    }
    function ensureChunks(budget) {
      const k0 = Math.floor((run.s - BEHIND) / CHUNK);
      const k1 = Math.floor((run.s + viewAhead()) / CHUNK);
      for (const [k, c] of chunks) if (k < k0 || k > k1 + 1) dropChunk(k, c);
      for (let k = k0; k <= k1 && budget > 0; k++) {
        if (chunks.has(k)) continue;
        chunks.set(k, buildChunk(k));
        budget--;
      }
    }

    // ---------------------------------------------------------------- environment per road
    let backdrop = null;
    let sea = null;
    let sunSprite = null;
    let stars = null;
    function setMap(m) {
      if (map === m) return;
      map = m;
      THEME = THEMES[m.theme];
      for (const [k, c] of [...chunks]) dropChunk(k, c);
      for (const d of mapDisposables) d.dispose();
      mapDisposables = [];
      const LW = m.lanes * m.laneW;
      const uL = -LW / 2 - EDGE;
      const uR = LW / 2 + EDGE;
      const medianW = m.median === 'concrete' ? 0.6 : m.medianW;
      const on0 = uR + medianW;
      X = { LW, uL, uR, on0, on1: on0 + LW + 2 * EDGE, medianW, lanes: m.lanes, laneW: m.laneW };
      const L = m.look;
      // Sky gradient, fog and lights.
      scene.background = canvasTex(
        4,
        512,
        (g, w, hgt) => {
          const grad = g.createLinearGradient(0, 0, 0, hgt);
          grad.addColorStop(0, cssHex(L.skyTop));
          grad.addColorStop(0.4, cssHex(L.skyMid));
          grad.addColorStop(0.5, cssHex(L.horizon));
          grad.addColorStop(0.54, cssHex(L.fog));
          grad.addColorStop(1, cssHex(L.below));
          g.fillStyle = grad;
          g.fillRect(0, 0, w, hgt);
        },
        { keepFn: keepMap },
      );
      scene.fog.color.setHex(L.fog);
      scene.fog.near = L.fogNear;
      scene.fog.far = L.fogFar;
      hemi.color.setHex(L.hemiSky);
      hemi.groundColor.setHex(L.hemiGround);
      sun.color.setHex(L.sun);
      sun.position.set(L.sunDir[0], L.sunDir[1], L.sunDir[2]);
      sun.target.position.set(0, 0, 0);
      app.dataset.night = L.night ? 'true' : 'false';
      radioEl.textContent = m.radio;
      setDial(m.maxKmh);
      // Road texture: asphalt, lane lines, and an emissive copy of the lines for night driving.
      const drawRoad = (lines) => (g, w, hgt) => {
        const px = w / (LW + 2 * EDGE);
        if (!lines) {
          g.fillStyle = L.asphalt;
          g.fillRect(0, 0, w, hgt);
          // Repair patches and seams, then fine grit: detail that streams past at speed.
          for (let i = 0; i < 5; i++) {
            g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.035)';
            g.fillRect(Math.random() * w, Math.random() * hgt, (1 + Math.random() * 2.5) * px, (1.5 + Math.random() * 4) * (hgt / ROAD_TEX));
          }
          for (let i = 0; i < (9000 * w) / 512; i++) {
            g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.1)';
            g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 2, 1 + Math.random() * 2);
          }
          g.fillStyle = 'rgba(0,0,0,0.18)';
          for (let k = 0; k < 2; k++) g.fillRect(0, (k * 0.5 + 0.3) * hgt, w, 1.5);
          for (let i = 0; i < m.lanes; i++) {
            for (const off of [-0.85, 0.85]) {
              g.fillStyle = 'rgba(0,0,0,0.12)';
              g.fillRect((EDGE + (i + 0.5) * m.laneW + off - 0.3) * px, 0, 0.6 * px, hgt);
            }
          }
        } else {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, hgt);
        }
        g.fillStyle = '#f1f1ec';
        g.fillRect((EDGE - 0.2) * px, 0, 0.2 * px, hgt);
        g.fillStyle = '#e8c547';
        g.fillRect((EDGE + LW) * px, 0, 0.2 * px, hgt);
        g.fillStyle = '#f1f1ec';
        for (let i = 1; i < m.lanes; i++) {
          const x = (EDGE + i * m.laneW - 0.075) * px;
          for (let k = 0; k < ROAD_TEX / DASH; k++) g.fillRect(x, ((k * DASH) / ROAD_TEX) * hgt, 0.15 * px, hgt * (3 / ROAD_TEX));
        }
      };
      // Wide custom roads get a wider texture, or their lane lines would be thinner than a pixel.
      const texW = Math.min(4096, Math.max(512, 2 ** Math.ceil(Math.log2(m.lanes * 110))));
      const roadTex = canvasTex(texW, 1024, drawRoad(false), { repeat: true, keepFn: keepMap });
      roadTex.wrapS = THREE.ClampToEdgeWrapping;
      roadTex.anisotropy = Math.min(16, maxAniso);
      const lineTex = canvasTex(texW, 1024, drawRoad(true), { repeat: true, keepFn: keepMap });
      lineTex.wrapS = THREE.ClampToEdgeWrapping;
      MAT.road.map = roadTex;
      MAT.road.emissiveMap = lineTex;
      MAT.road.emissive.setHex(L.night ? 0x5a5a55 : 0x000000);
      MAT.road.needsUpdate = true;
      // Gantry signs with made-up place names.
      MAT.signs = m.signs.map((lines) => {
        const tex = canvasTex(
          512,
          256,
          (g, w, hgt) => {
            g.fillStyle = '#1d4fa5';
            g.fillRect(0, 0, w, hgt);
            g.strokeStyle = '#f4f4f0';
            g.lineWidth = 8;
            g.strokeRect(12, 12, w - 24, hgt - 24);
            g.fillStyle = '#f4f4f0';
            g.font = 'bold 44px Arial, sans-serif';
            g.textBaseline = 'middle';
            lines.forEach((line, i) => {
              const parts = line.match(/^(.*?)(\s+\d+)?$/);
              const y = hgt / 2 + (i - (lines.length - 1) / 2) * 62;
              g.textAlign = 'left';
              g.fillText(parts[1], 40, y);
              if (parts[2]) {
                g.textAlign = 'right';
                g.fillText(parts[2].trim(), w - 40, y);
              }
            });
          },
          { keepFn: keepMap },
        );
        return keepMap(new THREE.MeshBasicMaterial({ map: tex }));
      });
      buildBackdrop(m);
    }

    function buildBackdrop(m) {
      if (backdrop) {
        scene.remove(backdrop);
        backdrop = null;
      }
      if (sea) scene.remove(sea);
      if (sunSprite) scene.remove(sunSprite);
      if (stars) scene.remove(stars);
      sea = sunSprite = stars = null;
      const L = m.look;
      const rnd = mulberry(m.level * 1013);
      const B = builder();
      const hz = C(L.horizon);
      backdrop = new THREE.Group();
      const ring = (n, r0, r1, fn) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rnd() * 0.1;
          const r = r0 + rnd() * (r1 - r0);
          fn(Math.cos(a) * r, Math.sin(a) * r, (r - r0) / (r1 - r0 || 1));
        }
      };
      if (m.theme === 'forest') {
        ring(46, 1500, 2100, (x, z, f) => {
          const H = 160 + rnd() * 300;
          const W = 260 + rnd() * 280;
          addGeo(B, 'solid', T.peak, x, H / 2 - 50, z, W, H, W, rnd() * 3, mix(C(0x4f7a5e), hz, 0.38 + f * 0.3));
        });
      } else if (m.theme === 'coast') {
        ring(18, 1700, 2300, (x, z, f) => {
          if (x > -200) return; // headlands only out over the sea, on the left
          const H = 60 + rnd() * 90;
          addGeo(B, 'solid', T.peak, x, H / 2 - 30, z, 400 + rnd() * 300, H, 300, rnd() * 3, mix(C(0x6f8f6a), hz, 0.5 + f * 0.2));
        });
        // A lighthouse on a far headland, and a few boats.
        const lx = -900;
        const lz = -1400;
        addGeo(B, 'solid', T.peak, lx, 10, lz, 220, 80, 160, 0, mix(C(0x6f8f6a), hz, 0.45));
        for (let i = 0; i < 6; i++) addGeo(B, 'solid', T.pole, lx, 50 + i * 7, lz, 5 - i * 0.3, 7, 5 - i * 0.3, 0, mix(i % 2 ? C(0xf2f2ee) : C(0xc8302b), hz, 0.3));
        for (let i = 0; i < 7; i++) {
          const bx = -300 - rnd() * 900;
          const bz = -200 - rnd() * 1600;
          addGeo(B, 'solid', T.box, bx, SEA_Y + 1, bz, 3, 1.5, 9, 0.3, C(0xf2f2ee));
          addGeo(B, 'solid', T.peak, bx, SEA_Y + 6, bz, 2.5, 9, 0.3, 0, C(0xfafafa));
        }
        sea = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshPhongMaterial({ color: 0x2a7ea8, shininess: 90, specular: 0x9fd6ff })));
        sea.position.y = SEA_Y;
        scene.add(sea);
      } else if (m.theme === 'desert') {
        ring(34, 1400, 2200, (x, z, f) => {
          const w = 120 + rnd() * 280;
          const H = 60 + rnd() * 120;
          addGeo(B, 'solid', T.box, x, H / 2 - 60, z, w, H + 80, w * 0.7, rnd() * 3, mix(C(0xa0503a), hz, 0.35 + f * 0.3));
          addGeo(B, 'solid', T.box, x, H - 18, z, w * 0.92, 6, w * 0.64, rnd() * 3, mix(C(0x7e3a2a), hz, 0.35 + f * 0.3));
        });
        const ground2 = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshLambertMaterial({ color: 0xcf8a52 })));
        ground2.userData.follow = -2.5;
        sea = ground2;
        scene.add(sea);
      } else if (m.theme === 'alpine') {
        ring(40, 1400, 2300, (x, z, f) => {
          const H = 450 + rnd() * 500;
          const W = 340 + rnd() * 300;
          const yaw = rnd() * 3;
          addGeo(B, 'solid', T.peak, x, H / 2 - 80, z, W, H, W, yaw, mix(C(0x5d6670), hz, 0.62 + f * 0.2));
          addGeo(B, 'solid', T.peak, x, H - 80 - H * 0.2, z, W * 0.4, H * 0.4, W * 0.4, yaw, mix(C(0xffffff), hz, 0.4));
        });
      } else if (m.theme === 'city') {
        const W2 = builder();
        ring(110, 1200, 1900, (x, z, f) => {
          const w = 40 + rnd() * 80;
          const H = 60 + Math.pow(rnd(), 1.6) * 360;
          const t = 0.55 - f * 0.2;
          const pts = [
            [x - w / 2, z - w / 2],
            [x + w / 2, z - w / 2],
            [x + w / 2, z + w / 2],
            [x - w / 2, z + w / 2],
          ];
          for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            quad(W2, 'win', [a[0], -90, a[1]], [b[0], -90, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], [t, t, t * 1.1], [0, 0], [w / 40, 0], [w / 40, (H + 50) / 40], [0, (H + 50) / 40]);
          }
          if (H > 300) box(B, 'glow', x, H + 4, z, 4, 4, 4, C(0xff2a2a));
        });
        const geo = keepMap(geoFrom(W2.win));
        backdrop.add(new THREE.Mesh(geo, MAT.backdropWin));
        // Stars.
        const pos = [];
        for (let i = 0; i < 500; i++) {
          const a = rnd() * Math.PI * 2;
          const e = 0.12 + rnd() * 1.3;
          pos.push(Math.cos(a) * Math.cos(e) * 2600, Math.sin(e) * 2600, Math.sin(a) * Math.cos(e) * 2600);
        }
        const sg = keepMap(new THREE.BufferGeometry());
        sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        stars = new THREE.Points(sg, keepMap(new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false })));
        backdrop.add(stars);
        stars = null;
        const ground2 = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshLambertMaterial({ color: 0x15161c })));
        ground2.userData.follow = -18.6;
        sea = ground2;
        scene.add(sea);
      }
      if (B.solid.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.solid)), MAT.backdrop));
      if (B.glow.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.glow)), keepMap(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))));
      scene.add(backdrop);
      if (L.sprite) {
        const col = L.sprite.color;
        const tex = canvasTex(
          256,
          256,
          (g, s) => {
            const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
            grad.addColorStop(0, `rgba(${col},1)`);
            grad.addColorStop(0.22, `rgba(${col},1)`);
            grad.addColorStop(0.3, `rgba(${col},0.45)`);
            grad.addColorStop(1, `rgba(${col},0)`);
            g.fillStyle = grad;
            g.fillRect(0, 0, s, s);
          },
          { keepFn: keepMap },
        );
        sunSprite = new THREE.Sprite(keepMap(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true })));
        sunSprite.scale.setScalar(L.sprite.size);
        const d = new THREE.Vector3(...(L.sprite.dir || L.sunDir)).normalize();
        sunSprite.userData.dir = d;
        scene.add(sunSprite);
      }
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
      let paint = CAR_PAINT[Math.floor(rnd() * CAR_PAINT.length)];
      let trim = 0;
      if (def.big && type !== 'caravan' && type !== 'coach') {
        paint = CAB_PAINT[Math.floor(rnd() * CAB_PAINT.length)];
        trim = BOX_PAINT[Math.floor(rnd() * BOX_PAINT.length)];
      }
      if (type === 'coach') paint = CAB_PAINT[Math.floor(rnd() * CAB_PAINT.length)];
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
        mesh: vehicleMesh(type, paint, trim),
        ...extra,
      };
      if (t.static && t.mesh.arrow) t.mesh.arrow.material = MAT.arrows[t.zone.side < 0 ? 1 : 0];
      t.u = trueU(t);
      traffic.push(t);
      return t;
    }
    function removeTraffic(t) {
      scene.remove(t.mesh.group);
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
      const paint = def.big ? CAB_PAINT[Math.floor(rngRun() * CAB_PAINT.length)] : CAR_PAINT[Math.floor(rngRun() * CAR_PAINT.length)];
      oncoming.push({ type, lane, s, u, v: ms(def.big ? 85 : 100 + rngRun() * 30), mesh: vehicleMesh(type, paint, BOX_PAINT[0]) });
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
      for (const [k, c] of [...chunks]) dropChunk(k, c);
      for (const t of traffic) removeTraffic(t);
      for (const o of oncoming) scene.remove(o.mesh.group);
      traffic = [];
      oncoming = [];
      cones = [];
      tunnels = [];
      works = [];
      forks = [];
      particles.clear();
    }
    function newRun(m, { attract = false, seed } = {}) {
      setMap(m);
      clearWorld();
      runSeed = seed != null ? seed >>> 0 : (Math.random() * 4294967295) >>> 0;
      rngRun = mulberry(runSeed);
      thinkAcc = 0;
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
        scene.remove(o.mesh.group);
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
        if (state === 'running') pause();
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
        toast(`Camera: ${prefs.view}`);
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
        sparkBurst(p, 3, side);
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
        sparkBurst(at(r.s - PL, r.u, 0.5), 12, 0);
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
        sparkBurst(p, 14, dir);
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
      sparkBurst(p, 60, 0);
      for (let i = 0; i < 26; i++) particles.emit(particles.smoke, p[0], p[1], p[2], (Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4 - r.speed * 0.2, 1.6 + Math.random());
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
        particles.emit(particles.smoke, p[0], p[1], p[2], (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.4);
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

    // ================================================================ effects
    const particles = (() => {
      function system(n, color, size, additive) {
        const pos = new Float32Array(n * 3).fill(-1e5);
        const geo = keep(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const mat = keep(
          new THREE.PointsMaterial({ color, size, map: softTex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: additive ? 1 : 0.55 }),
        );
        const pts = new THREE.Points(geo, mat);
        pts.frustumCulled = false;
        scene.add(pts);
        return { pts, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), n, i: 0, gravity: additive ? -14 : 1.2, drag: additive ? 1.5 : 0.8 };
      }
      const api = {
        sparks: system(320, 0xffb347, 0.22, true),
        smoke: system(140, 0x6c6c70, 3.2, false),
        emit(P, x, y, z, vx, vy, vz, life) {
          const i = (P.i = (P.i + 1) % P.n);
          P.pos[i * 3] = x;
          P.pos[i * 3 + 1] = y;
          P.pos[i * 3 + 2] = z;
          P.vel[i * 3] = vx;
          P.vel[i * 3 + 1] = vy;
          P.vel[i * 3 + 2] = vz;
          P.life[i] = life;
        },
        update(dt) {
          for (const P of [api.sparks, api.smoke]) {
            const damp = Math.exp(-P.drag * dt);
            for (let i = 0; i < P.n; i++) {
              if (P.life[i] <= 0) continue;
              P.life[i] -= dt;
              if (P.life[i] <= 0) {
                P.pos[i * 3 + 1] = -1e5;
                continue;
              }
              P.vel[i * 3] *= damp;
              P.vel[i * 3 + 1] = P.vel[i * 3 + 1] * damp + P.gravity * dt;
              P.vel[i * 3 + 2] *= damp;
              P.pos[i * 3] += P.vel[i * 3] * dt;
              P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt;
              P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
            }
            P.pts.geometry.attributes.position.needsUpdate = true;
          }
        },
        clear() {
          for (const P of [api.sparks, api.smoke]) {
            P.life.fill(0);
            P.pos.fill(-1e5);
            P.pts.geometry.attributes.position.needsUpdate = true;
          }
        },
      };
      return api;
    })();
    function sparkBurst(p, n, side) {
      const r = run;
      const dx = rdx(r.s);
      const nn = Math.sqrt(1 + dx * dx);
      for (let i = 0; i < n; i++) {
        const sp = r.speed * (0.55 + Math.random() * 0.35);
        const lat = (side || (Math.random() - 0.5) * 2) * (1 + Math.random() * 3);
        particles.emit(particles.sparks, p[0], p[1], p[2], (dx / nn) * sp + lat / nn + (Math.random() - 0.5) * 2, 1 + Math.random() * 4, (-1 / nn) * sp + (lat * dx) / nn + (Math.random() - 0.5) * 2, 0.25 + Math.random() * 0.35);
      }
    }

    // Speed streaks around the camera.
    const LINES = 90;
    const lineData = new Float32Array(LINES * 6);
    const lineState = [];
    const lineGeo = keep(new THREE.BufferGeometry());
    lineGeo.setAttribute('position', new THREE.BufferAttribute(lineData, 3));
    const lineMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    const speedLines = new THREE.LineSegments(lineGeo, lineMat);
    speedLines.frustumCulled = false;
    camera.add(speedLines);
    for (let i = 0; i < LINES; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 1.4 + Math.random() * 4.5;
      lineState.push({ x: Math.cos(a) * rad * 1.6, y: Math.sin(a) * rad, z: -Math.random() * 70 });
    }
    function updateSpeedLines(dt, v) {
      const kmh = v * 3.6;
      lineMat.opacity = clamp((kmh - 130) / 230, 0, 0.4);
      speedLines.visible = lineMat.opacity > 0.01;
      if (!speedLines.visible) return;
      const len = 1 + v * 0.07;
      for (let i = 0; i < LINES; i++) {
        const L = lineState[i];
        L.z += v * 1.1 * dt;
        if (L.z > 1) {
          const a = Math.random() * Math.PI * 2;
          const rad = 1.4 + Math.random() * 4.5;
          L.x = Math.cos(a) * rad * 1.6;
          L.y = Math.sin(a) * rad;
          L.z = -60 - Math.random() * 20;
        }
        lineData.set([L.x, L.y, L.z, L.x, L.y, L.z - len], i * 6);
      }
      lineGeo.attributes.position.needsUpdate = true;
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
            style: `--fl-a:${m.ui[0]};--fl-b:${m.ui[1]}`,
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
          style: `--fl-a:${customRoad.ui[0]};--fl-b:${customRoad.ui[1]}`,
          onclick: () => pick(customBtn, customRoad),
        },
        h('span', { class: 'fl-map__swatch' }),
        h('span', { class: 'fl-map__text' }, h('b', {}, custom.name), h('small', {}, customRoad.blurb)),
        h('span', { class: 'fl-map__meta' }, h('span', { class: 'fl-map__tier' }, 'Custom'), h('small', {}, cb.score ? `Best ${fmt(cb.score)}` : 'No runs yet')),
      );
      buttons.push(customBtn);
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
      const refresh = () => {
        nameIn.value = draft.name;
        scenery.value = draft.scenery;
        for (const [id, r] of rows) {
          const v = getField(draft, id);
          r.range.value = v;
          r.num.value = v;
        }
      };
      const load = (c) => {
        Object.assign(draft, c, { mix: { ...c.mix } });
        refresh();
        commit();
      };
      const presets = h(
        'div',
        { class: 'fl-ed-presets' },
        h('span', {}, 'Start from'),
        MAPS.map((m) => h('button', { type: 'button', class: 'fl-ed-chip', style: `--fl-a:${m.ui[0]}`, onclick: () => load(customFrom(m.id)) }, m.name)),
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
        h('div', { class: 'fl-ed-top' }, nameIn, scenery),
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
          { id: 'view', label: 'Camera', value: prefs.view, choices: [{ value: 'cockpit', label: 'Cockpit' }, { value: 'chase', label: 'Chase' }, { value: 'bumper', label: 'Bumper' }] },
          { id: 'sound', label: 'Sound', value: prefs.sound, choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
          { id: 'quality', label: 'Graphics', value: prefs.quality, choices: [{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }] },
        ],
        buttons: [
          { label: 'Drive', primary: true, onClick: (values) => start(values) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function start(values) {
      if (values) {
        const qualityChanged = values.quality && values.quality !== prefs.quality;
        prefs = { ...prefs, ...values };
        storage.set('prefs', prefs);
        if (qualityChanged) applyQuality();
      }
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
      overlay.show({
        title: 'Paused',
        text: `${map.name} · ${(run.s / 1000).toFixed(2)} km · ${fmt(run.score)} points`,
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => start() },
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
    const camPos = new THREE.Vector3();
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
      placeVehicle(player.group, r.s, r.u, -r.head + (c ? c.yaw : 0), false);
      player.group.position.y += c ? c.y : 0;
      player.body.rotation.z = c ? c.roll : -r.steer * GRIP * 0.0012;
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
        coneMesh.setMatrixAt(n++, dummy.matrix);
      }
      coneMesh.count = n;
      coneMesh.instanceMatrix.needsUpdate = true;
      void dt;
    }

    function placeCamera(dt) {
      const r = run;
      let view = prefs.view;
      if (state === 'menu') view = 'attract';
      else if (r.crash && r.crash.t > 0.15) view = 'crash';
      app.dataset.view = view;
      const kmh = r.speed * 3.6;
      const sr = clamp((kmh - 100) / 260, 0, 1);
      const shake = r.shake * 0.09 + sr * 0.012;
      const jx = (Math.random() - 0.5) * shake;
      const jy = (Math.random() - 0.5) * shake;
      camU += (r.u - camU) * (1 - Math.exp(-6 * dt || 0));
      camHead += (r.head - camHead) * (1 - Math.exp(-5 * dt || 0));
      // A fast, fine road buzz on top of the impact shake.
      const buzz = sr * 0.006 * Math.sin(clock * 53) + sr * 0.004 * Math.sin(clock * 31 + 1);
      let fov = 64;
      camera.up.set(0, 1, 0);
      const F = carDir(r.s, r.head, fwd);
      if (view === 'cockpit') {
        fov = 72 + sr * 20;
        const p = at(r.s - 0.1, r.u + 0.32, 1.02, tmp);
        camera.position.set(p[0] + jx, p[1] + jy + buzz, p[2]);
        look.set(p[0] + F[0] * 40, p[1] + F[1] * 40 - 0.3, p[2] + F[2] * 40);
        camera.lookAt(look);
        camera.rotateZ(-r.steer * 0.03);
      } else if (view === 'bumper') {
        fov = 74 + sr * 22;
        const p = at(r.s, r.u, 0.55, tmp);
        camera.position.set(p[0] + F[0] * 1.9 + jx, p[1] + F[1] * 1.9 + jy + buzz, p[2] + F[2] * 1.9);
        look.set(camera.position.x + F[0] * 40, camera.position.y + F[1] * 40 - 0.15, camera.position.z + F[2] * 40);
        camera.lookAt(look);
        camera.rotateZ(-r.steer * 0.02);
      } else if (view === 'chase') {
        fov = 64 + sr * 18;
        // Low and close behind the car, swinging round with its heading a little late.
        const back = 6.2 - sr * 0.6;
        const p = at(r.s - back * Math.cos(camHead), camU - back * Math.sin(camHead), 2.05 - sr * 0.25, tmp);
        camera.position.set(p[0] + jx, p[1] + jy + buzz * 0.5, p[2]);
        const c = at(r.s, r.u, 0.85, tmp2);
        look.set(c[0] + F[0] * 14, c[1] + F[1] * 14, c[2] + F[2] * 14);
        camera.lookAt(look);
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
      fov += r.fovKick * 4;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      const inside = view === 'cockpit' || view === 'bumper';
      player.group.visible = !inside;
      cockpit.hidden = view !== 'cockpit';
      wheelEl.setAttribute('transform', `rotate(${(r.steer * 65).toFixed(1)} 800 950)`);
      needleEl.setAttribute('transform', `rotate(${(-120 + clamp(kmh / dialMax, 0, 1) * 240).toFixed(1)})`);
      digEl.textContent = String(Math.round(kmh));
      speedoNum.textContent = String(Math.round(kmh));
      return view;
    }

    // Rear-view mirror: render backwards into a small target, then draw it flipped in the frame.
    const mirrorRT = keep(new THREE.WebGLRenderTarget(512, 128));
    const mirrorCam = new THREE.PerspectiveCamera(32, 4, 0.5, 900);
    const mirrorScene = new THREE.Scene();
    const mirrorQuadGeo = keep(new THREE.PlaneGeometry(2, 2));
    const uv = mirrorQuadGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    const mirrorQuad = new THREE.Mesh(mirrorQuadGeo, keep(new THREE.MeshBasicMaterial({ map: mirrorRT.texture, depthTest: false, depthWrite: false })));
    mirrorScene.add(mirrorQuad);
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    function mirrorRect() {
      const scale = Math.max(W / 1600, H / 900);
      const ox = (W - 1600 * scale) / 2;
      const oy = H - 900 * scale;
      const w = 320 * scale;
      const hh = 78 * scale;
      return { x: ox + 640 * scale, y: Math.max(8, oy + 66 * scale), w, h: hh };
    }
    function renderMirror() {
      const r = run;
      const p = at(r.s - 0.2, r.u + 0.1, 1.2, tmp);
      mirrorCam.position.set(p[0], p[1], p[2]);
      const F = carDir(r.s, r.head, fwd);
      mirrorCam.lookAt(p[0] - F[0] * 60, p[1] - F[1] * 60 - 0.3, p[2] - F[2] * 60);
      speedLines.visible = false;
      const playerVis = player.group.visible;
      player.group.visible = false;
      renderer.setRenderTarget(mirrorRT);
      renderer.render(scene, mirrorCam);
      renderer.setRenderTarget(null);
      player.group.visible = playerVis;
      const m = mirrorRect();
      mirrorEl.style.cssText = `left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px`;
      renderer.autoClear = false;
      renderer.setScissorTest(true);
      renderer.setScissor(m.x, H - m.y - m.h, m.w, m.h);
      renderer.setViewport(m.x, H - m.y - m.h, m.w, m.h);
      renderer.render(mirrorScene, orthoCam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, W, H);
      renderer.autoClear = true;
    }

    // ---------------------------------------------------------------- speed blur
    // On High graphics the scene renders into a target, then one full-screen pass smears it
    // outwards from the middle in proportion to speed, with a little colour fringing at the
    // edges. The centre stays sharp, so you can still read the traffic ahead.
    const post = { rt: null, size: new THREE.Vector2(), scene: new THREE.Scene() };
    post.mat = keep(
      new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, fringe: { value: 0 }, center: { value: new THREE.Vector2(0.5, 0.52) } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float amount;
          uniform float fringe;
          uniform vec2 center;
          varying vec2 vUv;
          void main() {
            vec2 d = vUv - center;
            float r = length(d * vec2(1.0, 0.7));
            float k = amount * smoothstep(0.1, 0.75, r);
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 8; i++) {
              acc += texture2D(tDiffuse, vUv - d * (k * float(i) / 7.0)).rgb;
            }
            acc /= 8.0;
            float f = fringe * smoothstep(0.3, 0.85, r);
            acc.r = mix(acc.r, texture2D(tDiffuse, vUv - d * (k * 0.5 + f)).r, 0.5);
            acc.b = mix(acc.b, texture2D(tDiffuse, vUv - d * (k * 0.5 - f)).b, 0.5);
            gl_FragColor = vec4(acc, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const postQuad = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), post.mat);
    postQuad.frustumCulled = false;
    post.scene.add(postQuad);
    function renderScene(blur) {
      if (blur < 0.002) {
        renderer.render(scene, camera);
        return;
      }
      renderer.getDrawingBufferSize(post.size);
      if (!post.rt) post.rt = new THREE.WebGLRenderTarget(post.size.x, post.size.y, { samples: 4 });
      else if (post.rt.width !== post.size.x || post.rt.height !== post.size.y) post.rt.setSize(post.size.x, post.size.y);
      renderer.setRenderTarget(post.rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      post.mat.uniforms.tDiffuse.value = post.rt.texture;
      post.mat.uniforms.amount.value = blur;
      post.mat.uniforms.fringe.value = blur * 0.06;
      renderer.render(post.scene, orthoCam);
    }

    function render(dt) {
      if (!run || !map) return;
      const r = run;
      ensureChunks(state === 'menu' ? 2 : 3);
      placeAll(dt);
      const view = placeCamera(dt);
      // Things that follow the camera.
      if (backdrop) backdrop.position.set(camera.position.x, 0, camera.position.z);
      if (sea) sea.position.set(camera.position.x, sea.userData.follow != null ? floorY(r.s) : SEA_Y, camera.position.z);
      if (sunSprite) sunSprite.position.copy(camera.position).addScaledVector(sunSprite.userData.dir, 2000);
      // Tunnels dim the daylight; night roads and tunnels switch the headlights on.
      const tun = inTunnel(r.s, 10) ? 1 : 0;
      tunnelFade += (tun - tunnelFade) * (1 - Math.exp(-4 * dt));
      hemi.intensity = map.look.hemi * (1 - tunnelFade * 0.55);
      sun.intensity = map.look.sunI * (1 - tunnelFade * 0.8);
      headlight.intensity = map.look.night ? 1.6 : tunnelFade * 1.2;
      const hp = at(r.s + 1.5, r.u, 0.8, tmp);
      headlight.position.set(hp[0], hp[1], hp[2]);
      const ht = at(r.s + 40, r.u, 0, tmp2);
      headlight.target.position.set(ht[0], ht[1], ht[2]);
      particles.update(dt);
      const moving = state === 'running' || state === 'menu';
      updateSpeedLines(dt, moving && view !== 'attract' ? r.speed : 0);
      vignette.style.opacity = String(moving && view !== 'attract' ? clamp((r.speed * 3.6 - 150) / 220, 0, 0.75) : 0);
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
      const sr = clamp((r.speed * 3.6 - 120) / 240, 0, 1);
      renderScene(prefs.quality !== 'low' && moving && view !== 'attract' ? sr * sr * 0.07 : 0);
      const mirror = view === 'cockpit' && prefs.quality !== 'low';
      mirrorEl.hidden = !mirror;
      if (mirror) renderMirror();
      let pillTop = 72;
      if (view === 'cockpit') {
        const m = mirrorRect();
        pillTop = Math.max(pillTop, Math.round(m.y + m.h + 10));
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
    function floorY(s) {
      const far = map.look.fogFar + 80;
      let lo = Infinity;
      for (let k = s - 120; k <= s + far; k += 20) lo = Math.min(lo, ry(k));
      return lo + sea.userData.follow;
    }

    function applyQuality() {
      renderer.setPixelRatio(prefs.quality === 'low' ? 0.7 : Math.min(window.devicePixelRatio || 1, 1.5));
      resize();
    }
    function resize() {
      W = Math.max(1, app.clientWidth);
      H = Math.max(1, app.clientHeight);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(app);
    applyQuality();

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
        get X() {
          return X;
        },
        get map() {
          return map && map.id;
        },
        get fogFar() {
          return map && map.look.fogFar;
        },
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
          return [...dialLabels.children].map((l) => l.textContent);
        },
        floorY: (s) => (sea && sea.userData.follow != null ? floorY(s) : null),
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
      for (const d of mapDisposables) d.dispose();
      for (const d of disposables) d.dispose && d.dispose();
      if (post.rt) post.rt.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  },
});
