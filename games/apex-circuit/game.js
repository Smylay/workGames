// Apex Circuit: 3D circuit racer. Uses three.js (games/_shared/vendor, MIT).
// Drawn as an inked cartoon: every setting has its own drawing style (games/_shared/ink.js).
WorkGames.registerGame('apex-circuit', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([
      kit.css('games/_shared/cockpit.css'),
      kit.css('games/_shared/ink.css').then(() => kit.css('games/apex-circuit/style.css')),
      kit.script('games/_shared/vendor/three.min.js'),
      kit.script('games/_shared/ink.js'),
      kit.script('games/_shared/cockpit.js'),
      kit.script('games/_shared/toon-scenery.js'),
      kit.script('games/_shared/toon-cars-data.js'),
      kit.script('games/_shared/toon-cars.js'),
    ]);
    await WorkGames.ink.fontReady();
    if (signal.aborted) return null;
    const THREE = window.THREE;
    const { LOOKS, SCENES, FONT, theme: applyTheme, mulberry } = WorkGames.ink;

    // ================================================================ constants
    // Track control points: [x, elevation, z]. Driving direction is the order listed.
    const CONTROL = [
      [0, 0, 120], [0, 0, -160], [10, 1, -330], [70, 4, -450], [190, 9, -510], [330, 13, -500],
      [430, 14, -450], [470, 13, -380], [440, 11, -320], [370, 8, -320], [320, 6, -270], [300, 3, -190], [290, 2, -110],
      [340, 2, -20], [450, 4, 40], [560, 8, 130], [580, 12, 250], [510, 12, 360],
      [380, 9, 400], [240, 5, 380], [150, 2, 320], [40, 0, 260],
    ];
    const N = 2400; // track samples
    const ROAD_HALF = 7;
    const KERB_W = 1.3;
    const WALL = 17; // wall distance from the centre line
    const CAR_HALF_W = 0.95;
    const CAR_HALF_L = 2.2;
    const TOP_SPEED = 72; // m/s (≈259 km/h)
    const ACCEL = 8.8;
    const BRAKE = 21;
    const GRIP_ROAD = 17; // max lateral acceleration, m/s²
    const GRIP_GRASS = 8;
    const GEARS = [0, 14, 25, 36, 47, 58, TOP_SPEED + 1]; // gear changes, m/s
    const AI_NAMES = ['Vega', 'Rook', 'Nova', 'Blaze', 'Kite', 'Orion', 'Juno'];
    const AI_COLORS = [0x2f7df6, 0xffc81f, 0x1fb866, 0xff7a1a, 0x8a4bff, 0xf4f2ec, 0x33d0f0];
    const PLAYER_COLOR = 0xff2438;
    const DIFFICULTY = { easy: 0.8, normal: 0.9, hard: 0.98 };

    // The same circuit in five places. `id` is a scene in ink.js, which also picks the drawing style.
    const SETTINGS = [
      { id: 'coast', name: 'Island', fog: [220, 1150], dust: '#fff0c8' },
      { id: 'forest', name: 'Greenwood', fog: [190, 950], dust: '#eadcae' },
      { id: 'desert', name: 'Red Rock', fog: [240, 1250], dust: '#f3cf98' },
      { id: 'alpine', name: 'Snowfield', fog: [120, 760], dust: '#ffffff' },
      { id: 'city', name: 'Neon Night', fog: [140, 900], dust: '#a79be0' },
    ];
    let prefs = { difficulty: 'normal', laps: '3', view: 'cockpit', units: 'kmh', sound: 'off', quality: 'high', setting: 'coast', ...storage.get('prefs', {}) };
    const VIEWS = ['cockpit', 'hood', 'chase'];
    if (!SETTINGS.some((x) => x.id === prefs.setting)) prefs.setting = 'coast';
    if (!VIEWS.includes(prefs.view)) prefs.view = 'cockpit';

    // ================================================================ DOM
    const canvas = h('canvas', { class: 'ac-canvas' });
    // The race car's interior is games/_shared/cockpit.js.
    const cockpit = WorkGames.cockpit({ kind: 'race', hand: 'left' });
    cockpit.el.style.setProperty('--ck-paint', '#ff2438');
    const speedEl = h('span', { class: 'ac-speed' }, '0');
    const unitEl = h('span', { class: 'ac-unit' }, 'km/h');
    const gearEl = h('span', { class: 'ac-gear' }, 'N');
    const rpmEl = h('span', { class: 'ac-rpm__fill' });
    const cluster = h(
      'div',
      { class: 'ac-cluster' },
      h('div', { class: 'ac-rpm' }, rpmEl),
      h('div', { class: 'ac-readout' }, gearEl, h('div', { class: 'ac-speedbox' }, speedEl, unitEl)),
    );
    const minimap = h('canvas', { class: 'ac-minimap', width: 200, height: 200 });
    const lights = h('div', { class: 'ac-lights', hidden: true }, [0, 1, 2].map(() => h('span')));
    const banner = h('div', { class: 'ac-banner', hidden: true });
    const help = h('div', { class: 'ac-help' }, '↑ accelerate · ↓ brake · ← → steer · Space handbrake · C camera · R reset · Esc pause');
    const container = h('div', { class: 'ac' }, canvas, cockpit.el, cluster, minimap, lights, banner, help);
    root.append(container);
    const hud = kit.hud(root, [
      { id: 'pos', label: 'Pos', value: '-' },
      { id: 'lap', label: 'Lap', value: '-' },
      { id: 'time', label: 'Time', value: '0:00.0' },
      { id: 'best', label: 'Best lap', value: '--' },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ renderer
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    } catch (error) {
      console.warn('[apex-circuit] WebGL unavailable', error);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'This game needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return null;
    }
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(74, 1, 0.15, 3600);
    const ink = WorkGames.ink.create(THREE, renderer);
    scene.add(ink.sky);
    let fogFar = 900;
    // Some people get motion sick from the blur and flashing lines; respect the system setting.
    const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const DEBUG = /[?&]debug\b/.test(location.search);
    // Tests and screenshots want a fixed picture size, unless they ask for the adaptive one.
    const ADAPT = !DEBUG || /[?&]adapt\b/.test(location.search);
    function applyQuality() {
      const low = prefs.quality === 'low';
      ink.setLow(low);
      renderer.setPixelRatio(low ? 0.6 : Math.min(window.devicePixelRatio || 1, 1.5) * ink.scale);
      resize();
    }
    /** Switch scenery and drawing style. Rebuilds the scenery only when something has changed. */
    function applySetting() {
      const set = SETTINGS.find((x) => x.id === prefs.setting);
      const look = SCENES[set.id].look;
      fogFar = set.fog[1];
      ink.setLook(look, { fogNear: set.fog[0], fogFar });
      applyTheme(root, look);
      buildWorld();
      dust.color(set.dust);
      mapColors = null;
    }

    // ---------------------------------------------------------------- helpers
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const smooth = (a, b, x) => {
      const t = clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

    function canvasTexture(width, height, draw, repeat = true) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      draw(c.getContext('2d'), width, height);
      const texture = new THREE.CanvasTexture(c);
      if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = maxAniso;
      return texture;
    }

    // Seeded value noise for the hills.
    function hash(x, z) {
      const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
      return s - Math.floor(s);
    }
    function valueNoise(x, z) {
      const xi = Math.floor(x);
      const zi = Math.floor(z);
      const xf = x - xi;
      const zf = z - zi;
      const u = xf * xf * (3 - 2 * xf);
      const v = zf * zf * (3 - 2 * zf);
      return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), u), lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v);
    }
    const fbm = (x, z) => valueNoise(x / 260, z / 260) * 0.6 + valueNoise(x / 110, z / 110) * 0.3 + valueNoise(x / 45, z / 45) * 0.1;

    // ================================================================ track
    const curve = new THREE.CatmullRomCurve3(
      CONTROL.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal',
    );
    const LENGTH = curve.getLength();
    const DS = LENGTH / N;
    const T = curve
      .getSpacedPoints(N)
      .slice(0, N)
      .map((p) => ({ x: p.x, y: p.y, z: p.z }));
    T.forEach((p, i) => {
      const a = T[(i - 1 + N) % N];
      const b = T[(i + 1) % N];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      p.fx = (b.x - a.x) / len; // forward
      p.fz = (b.z - a.z) / len;
      p.lx = p.fz; // left
      p.lz = -p.fx;
      p.angle = Math.atan2(-p.fx, -p.fz); // matches object rotation.y
    });
    T.forEach((p, i) => {
      const a = T[(i - 6 + N) % N];
      const b = T[(i + 6) % N];
      p.curv = wrapAngle(b.angle - a.angle) / (12 * DS); // signed, + = left turn
    });

    // Spatial hash for nearest-sample queries while building the scenery.
    const CELL = 40;
    const cellKey = (cx, cz) => (cx + 2048) * 4096 + (cz + 2048);
    const grid = new Map();
    T.forEach((p, i) => {
      const key = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    });
    function forEachNear(x, z, radius, fn) {
      const r = Math.ceil(radius / CELL);
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          const list = grid.get(cellKey(cx + i, cz + j));
          if (list) for (let k = 0; k < list.length; k++) fn(list[k]);
        }
      }
    }
    function nearestInfo(x, z) {
      let best = -1;
      let bestD = Infinity;
      forEachNear(x, z, 80, (i) => {
        const d = (x - T[i].x) ** 2 + (z - T[i].z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best < 0) return { dist: Infinity, y: 0 };
      return { dist: Math.sqrt(bestD), y: T[best].y, index: best };
    }

    const BOUNDS = { minX: -380, maxX: 960, minZ: -900, maxZ: 780 };
    /**
     * What the ground height depends on: distance to the track, the height beside it, the average
     * height of the track around here, and distance to the edge of the map.
     */
    function landAt(x, z) {
      const near = nearestInfo(x, z);
      let sum = 0;
      let wsum = 0;
      forEachNear(x, z, 160, (i) => {
        if (i % 4) return;
        const w = 1 / ((x - T[i].x) ** 2 + (z - T[i].z) ** 2 + 400);
        sum += T[i].y * w;
        wsum += w;
      });
      return [Math.min(near.dist, 1e4), near.y - 0.3, wsum ? sum / wsum : 0, Math.min(x - BOUNDS.minX, BOUNDS.maxX - x, z - BOUNDS.minZ, BOUNDS.maxZ - z)];
    }

    /**
     * Locate a world position relative to the track. `hint` (a sample index) limits the
     * search to the neighbourhood. Returns index, lateral offset (+ = left) and height.
     */
    function locate(x, z, hint) {
      let best = 0;
      let bestD = Infinity;
      const range = hint == null ? N : 70;
      const start = hint == null ? 0 : hint - 35;
      for (let k = 0; k < range; k++) {
        const i = (((start + k) % N) + N) % N;
        const d = (x - T[i].x) ** 2 + (z - T[i].z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      let i = best;
      let t = ((x - T[i].x) * T[i].fx + (z - T[i].z) * T[i].fz) / DS;
      if (t < 0) {
        i = (i - 1 + N) % N;
        t += 1;
      }
      t = clamp(t, 0, 1);
      const a = T[i];
      const b = T[(i + 1) % N];
      const px = lerp(a.x, b.x, t);
      const pz = lerp(a.z, b.z, t);
      return {
        index: i,
        s: (i + t) * DS,
        lateral: (x - px) * a.lx + (z - pz) * a.lz,
        y: lerp(a.y, b.y, t),
        px,
        pz,
        lx: a.lx,
        lz: a.lz,
      };
    }

    /** World position for a track distance and lateral offset. */
    function pointAt(s, lateral) {
      const f = (((s / DS) % N) + N) % N;
      const i = Math.floor(f);
      const t = f - i;
      const a = T[i];
      const b = T[(i + 1) % N];
      const x = lerp(a.x, b.x, t);
      const z = lerp(a.z, b.z, t);
      const angle = a.angle + wrapAngle(b.angle - a.angle) * t;
      return { x: x + a.lx * lateral, z: z + a.lz * lateral, y: lerp(a.y, b.y, t), angle, index: i };
    }

    // ================================================================ scenery
    // One circuit, five settings. Each has its own drawing style (games/_shared/ink.js), props and
    // horizon. Everything static is merged into chunks along the lap, so what is behind the camera or
    // lost in the haze is skipped.
    const disposables = [];
    const track = (obj) => {
      disposables.push(obj);
      return obj;
    };
    const kitS = track(WorkGames.toonScenery(THREE));
    const { C, mix, shade, pick, T: SHAPE, tri, quad, addGeo, box, geoFrom } = kitS;
    const WHITE = C('#fbfaf6');
    const BLACK = C('#16151b');
    let PAL = null;

    const FAMILY = (px, italic = true) => `${italic ? 'italic ' : ''}900 ${px}px ${FONT}`;
    // Trackside boards: invented sponsors, one per row, then the circuit's name and the brake markers.
    const BOARDS = [
      ['BRINK FUEL', '#ffd23a', '#1c1a22'], ['OKTO TYRES', '#1c1a22', '#ffffff'], ['ZIPPA COLA', '#ff2b3f', '#ffffff'], ['MOSSWORTH', '#1f8f5a', '#fff6d0'],
      ['HEXBOLT', '#2459d8', '#ffffff'], ['TURBO BEAN', '#fff6e0', '#a8341f'], ['APEX CIRCUIT', '#1c1a22', '#ffffff'], ['', '#ffffff', '#1c1a22'],
    ];
    const NAME_ROW = 6;
    const boardTex = track(
      canvasTexture(1024, 1024, (g, w, h) => {
        const rh = h / BOARDS.length;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        BOARDS.forEach(([text, bg, fg], i) => {
          const y = i * rh;
          g.fillStyle = bg;
          g.fillRect(0, y, w, rh);
          if (!text) {
            // Brake markers: 150, 100 and 50 m to the corner.
            ['150', '100', '50'].forEach((t, k) => {
              g.fillStyle = '#ffffff';
              g.fillRect(k * 200, y, 196, rh);
              g.fillStyle = '#e5202b';
              for (let q = 0; q < 3 - k; q++) g.fillRect(k * 200 + 14 + q * 24, y + 12, 14, rh - 24);
              g.fillStyle = fg;
              g.font = FAMILY(74);
              g.fillText(t, k * 200 + 128, y + rh / 2 + 6, 120);
            });
            return;
          }
          // A slanted flash of the lettering colour at each end.
          g.fillStyle = fg;
          for (const [x, d] of [[0, 1], [w, -1]]) {
            for (const [a, b] of [[20, 44], [60, 72]]) {
              g.beginPath();
              g.moveTo(x + d * (a + 26), y);
              g.lineTo(x + d * (b + 26), y);
              g.lineTo(x + d * b - (d < 0 ? 26 : 0), y + rh);
              g.lineTo(x + d * a - (d < 0 ? 26 : 0), y + rh);
              g.fill();
            }
          }
          g.font = FAMILY(104);
          g.fillText(text, w / 2, y + rh / 2 + 8, w - 230);
        });
      }, false),
    );
    /** Texture box of a board row: [u0, v0, u1, v1]. */
    const boardUv = (row, u0 = 0, u1 = 1) => [u0, 1 - (row + 1) / BOARDS.length + 0.002, u1, 1 - row / BOARDS.length - 0.002];

    const crowdCanvas = document.createElement('canvas');
    crowdCanvas.width = 1024;
    crowdCanvas.height = 96;
    const crowdTex = track(new THREE.CanvasTexture(crowdCanvas));
    crowdTex.wrapS = THREE.RepeatWrapping;
    crowdTex.anisotropy = maxAniso;
    /** A row of cartoon spectators, cheering. */
    function paintCrowd(scene, ink) {
      const S = SCENES[scene];
      const g = crowdCanvas.getContext('2d');
      const rnd = mulberry(5);
      g.fillStyle = S.stand[1];
      g.fillRect(0, 0, 1024, 96);
      g.lineWidth = 5;
      g.strokeStyle = ink;
      const skin = ['#f4c9a0', '#c98a5a', '#8a5636', '#f7d9b8', '#a86c44'];
      for (let i = 0; i < 24; i++) {
        const x = (i + 0.5) * (1024 / 24) + (rnd() - 0.5) * 8;
        const y = 44 + rnd() * 12;
        const top = S.crowd[Math.floor(rnd() * S.crowd.length)];
        const face = skin[Math.floor(rnd() * skin.length)];
        if (rnd() < 0.4) {
          // Arms up.
          for (const s of [-1, 1]) {
            g.strokeStyle = ink;
            g.lineWidth = 15;
            g.beginPath();
            g.moveTo(x + s * 14, y + 34);
            g.lineTo(x + s * 21, y - 18);
            g.stroke();
            g.strokeStyle = top;
            g.lineWidth = 8;
            g.stroke();
          }
          g.lineWidth = 5;
          g.strokeStyle = ink;
        }
        g.fillStyle = top;
        g.beginPath();
        g.roundRect(x - 18, y + 16, 36, 60, 12);
        g.stroke();
        g.fill();
        g.fillStyle = face;
        g.beginPath();
        g.arc(x, y, 14, 0, 7);
        g.stroke();
        g.fill();
        g.fillStyle = rnd() < 0.5 ? S.crowd[Math.floor(rnd() * S.crowd.length)] : ink;
        g.beginPath();
        g.arc(x, y - 3, 14, Math.PI, 0);
        g.fill();
      }
      crowdTex.needsUpdate = true;
    }

    // Tarmac: one flat colour, a darker groove where everyone drives, and the lines.
    const roadCanvas = document.createElement('canvas');
    roadCanvas.width = 512;
    roadCanvas.height = 512;
    const roadTex = track(new THREE.CanvasTexture(roadCanvas));
    roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
    roadTex.anisotropy = maxAniso;
    const ROAD_REPEATS = Math.round(LENGTH / 14);
    function paintRoad(scene) {
      const S = SCENES[scene];
      const g = roadCanvas.getContext('2d');
      g.fillStyle = S.road;
      g.fillRect(0, 0, 512, 512);
      g.fillStyle = 'rgba(20,10,40,0.13)';
      for (const x of [0.22, 0.38, 0.56, 0.72]) g.fillRect(x * 512, 0, 34, 512);
      g.fillStyle = S.line;
      g.fillRect(10, 0, 12, 512);
      g.fillRect(490, 0, 12, 512);
      g.fillRect(251, 0, 10, 190);
      roadTex.needsUpdate = true;
    }

    const both = THREE.DoubleSide;
    const MAT = {
      solid: ink.mat({ vertexColors: true, side: both }),
      rock: ink.mat({ vertexColors: true, side: both, paint: 'strata', uv: 0.07 }),
      terrain: ink.mat({ vertexColors: true, side: both, kind: 'ground', paint: 'terrain', uv: 4, hatch: 0.5, grime: 0 }),
      glow: ink.mat({ vertexColors: true, side: both, kind: 'glow', spot: 1 }),
      road: ink.mat({ map: roadTex, kind: 'ground', id: 7, paint: 'road', a: new THREE.Vector3(14, LENGTH / ROAD_REPEATS, 1), side: both, hatch: 0, grime: 0 }),
      decal: ink.mat({ vertexColors: true, kind: 'ground', id: 7, side: both, hatch: 0, grime: 0, offset: 3 }),
      win: ink.mat({ vertexColors: true, side: both, paint: 'windows', uv: 28, grime: 0.4 }),
      pool: ink.wash({ color: '#ffffff', opacity: 1, add: true, vertexColors: true }),
      board: ink.mat({ map: boardTex, side: both, glow: 0.35, hatch: 0.3, grime: 0.7, spot: 1 }),
      crowd: ink.mat({ map: crowdTex, side: both, glow: 0.25, hatch: 0, grime: 0 }),
      backdrop: ink.mat({ vertexColors: true, side: both, fog: 'back', hatch: 0.6, grime: 0 }),
      backdropRock: ink.mat({ vertexColors: true, side: both, fog: 'back', paint: 'strata', uv: 0.012, hatch: 0.6, grime: 0 }),
      backdropWin: ink.mat({ vertexColors: true, side: both, fog: 'back', paint: 'windows', uv: 110, hatch: 0, grime: 0 }),
      backdropGlow: ink.mat({ vertexColors: true, kind: 'glow', fog: 'none', spot: 1 }),
      floor: ink.mat({ kind: 'ground', paint: 'floor', hatch: 0, grime: 0 }),
      sea: ink.mat({ kind: 'ground', id: 10, paint: 'sea', hatch: 0, grime: 0 }),
      car: ink.mat({ vertexColors: true, shine: 1, grime: 0.6 }),
      hero: ink.mat({ vertexColors: true, kind: 'hero', shine: 1, spot: 1 }),
      heroGlow: ink.mat({ vertexColors: true, kind: 'hero', glow: 1, spot: 1 }),
      shadow: ink.wash({ color: '#0c0a1c', opacity: 0.42 }),
      flame: ink.mat({ color: '#ffb02a', kind: 'hero', glow: 1, spot: 1 }),
      lamps: [0, 1, 2].map(() => ink.mat({ color: '#3a3844', kind: 'glow', spot: 1 })),
    };
    for (const id of ['rock', 'backdropRock']) ['a', 'b', 'c'].forEach((k, i) => MAT[id].uniforms[`u${k.toUpperCase()}`].value.set(SCENES.desert.range[i]));
    for (const id of ['win', 'backdropWin']) SCENES.city.win.forEach((c, i) => MAT[id].uniforms[['uA', 'uB', 'uC'][i]].value.set(c));
    MAT.sea.uniforms.uA.value.set(SCENES.coast.sea[0]);
    MAT.sea.uniforms.uB.value.set(SCENES.coast.sea[1]);

    // ---------------------------------------------------------------- where the corners are
    const inCorner = new Array(N).fill(false);
    // Tyre walls guard the outside of tight corners: +1 left, -1 right, 0 none.
    const tyres = new Array(N).fill(0);
    T.forEach((p, i) => {
      const c = Math.abs(p.curv);
      if (c > 1 / 160) for (let k = -18; k <= 18; k++) inCorner[(i + k + N) % N] = true;
      if (c > 1 / 70) for (let k = -8; k <= 14; k++) tyres[(i + k + N) % N] = -Math.sign(p.curv);
    });
    const wrapI = (i) => ((i % N) + N) % N;
    /** World point beside the track: sample i, lateral offset (+ is left), height, metres further on. */
    const spot = (i, lat, y = 0, on = 0) => {
      const p = T[wrapI(i)];
      return [p.x + p.lx * lat + p.fx * on, p.y + y, p.z + p.lz * lat + p.fz * on];
    };
    // How far the verge can run on past the wall before it meets another part of the track.
    const verge = [1, -1].map((side) => T.map((_, i) => {
      const q = spot(i, side * (WALL + 7));
      return nearestInfo(q[0], q[2]).dist > WALL + 5 ? WALL + 7 : WALL + 1.2;
    }));
    // Turn-in points of the big corners, for the brake markers.
    const brakeZones = [];
    for (let i = 0; i < N; i++) {
      if (Math.abs(T[i].curv) <= 1 / 70 || Math.abs(T[wrapI(i - 1)].curv) > 1 / 70) continue;
      if (brakeZones.some((b) => Math.abs(b - i) < 160)) continue;
      brakeZones.push(i);
    }

    // ---------------------------------------------------------------- the lie of the land
    const STEP = 8;
    const COLS = Math.floor((BOUNDS.maxX - BOUNDS.minX) / STEP) + 1;
    const ROWS = Math.floor((BOUNDS.maxZ - BOUNDS.minZ) / STEP) + 1;
    // The slow part (distance to the track) is the same everywhere, so work it out once.
    const landInfo = (() => {
      const out = new Float32Array(COLS * ROWS * 4);
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) out.set(landAt(BOUNDS.minX + q * STEP, BOUNDS.minZ + r * STEP), (r * COLS + q) * 4);
      return out;
    })();
    const HILLS = { forest: 46, coast: 30, desert: 22, alpine: 74, city: 3 };
    const SEA_Y = -7;
    function landHeight(scene, x, z, info) {
      const [dist, shoulder, base, edge] = info;
      let h0 = lerp(base, 0, smooth(160, 320, dist)) + fbm(x, z) * HILLS[scene] * smooth(30, 220, dist) * smooth(0, 160, edge) - 0.4 * (1 - smooth(0, 160, edge));
      const away = smooth(WALL + 8, WALL + 90, dist);
      if (scene === 'coast') {
        // An island: the land falls into the sea all round, and close by along the main straight.
        const sink = Math.max(1 - smooth(10, 150, edge), 1 - smooth(-150, -64, x)) * smooth(WALL + 12, WALL + 60, dist);
        h0 = lerp(h0, -20, sink);
        return lerp(shoulder, h0, Math.max(away, sink));
      }
      return lerp(shoulder, h0, away);
    }

    // ---------------------------------------------------------------- building a setting
    const SEGS = 16;
    const world = { key: '', group: null, parts: [], made: [], crowds: [] };
    const GRAVEL = { forest: '#dcc793', coast: '#f6e2b0', desert: '#efcf94', alpine: '#b9c8e4', city: '#4a4680' };

    function dropWorld() {
      if (!world.group) return;
      scene.remove(world.group);
      for (const g of world.made) g.dispose();
      Object.assign(world, { key: '', group: null, parts: [], made: [], crowds: [] });
    }
    function buildWorld() {
      const id = prefs.setting;
      const low = prefs.quality === 'low';
      if (world.key === `${id}/${low}`) return;
      dropWorld();
      const group = new THREE.Group();
      const own = (g) => (world.made.push(g), g);
      PAL = kitS.setPalette(id);
      const look = LOOKS[SCENES[id].look];
      const rnd = mulberry(91);
      paintRoad(id);
      paintCrowd(id, look.ink);
      MAT.road.uniforms.uB.value.set(look.night ? '#ffffff' : '#000000');
      MAT.floor.uniforms.uColor.value.set(SCENES[id].land[0]);

      const bucket = () => ({ p: [], n: [], c: [], t: [] });
      const Bs = Array.from({ length: SEGS }, () => ({ ...kitS.builder(), decal: bucket(), board: bucket() }));
      const seg = (i) => Bs[Math.floor((wrapI(i) / N) * SEGS)];

      // Road, kerbs, verges and walls.
      const vScale = ROAD_REPEATS / N;
      const grassA = PAL.land[0];
      const grassB = mix(PAL.land[0], PAL.land[1], 0.75);
      const gravel = C(GRAVEL[id]);
      for (let i = 0; i < N; i++) {
        const B = seg(i);
        const j = i + 1;
        const v0 = i * vScale;
        const v1 = j * vScale;
        quad(B, 'road', spot(i, ROAD_HALF, 0.02), spot(i, -ROAD_HALF, 0.02), spot(j, -ROAD_HALF, 0.02), spot(j, ROAD_HALF, 0.02), WHITE, [0, v0], [1, v0], [1, v1], [0, v1]);
        const stripe = Math.floor(i / 9) % 2 ? grassA : grassB;
        const block = Math.floor(i / 4) % 2;
        for (const s of [1, -1]) {
          const strip = (a, ya, b, yb, col, key = 'terrain') => {
            const q = [spot(i, s * a, ya), spot(i, s * b, yb), spot(j, s * b, yb), spot(j, s * a, ya)];
            quad(B, key, ...q, col, [a / 4, (i * DS) / 4], [b / 4, (i * DS) / 4], [b / 4, (j * DS) / 4], [a / 4, (j * DS) / 4]);
          };
          const edge = ROAD_HALF + KERB_W;
          if (inCorner[i]) strip(ROAD_HALF, 0.02, edge, 0.1, PAL.kerb[Math.floor(i / 3) % 2], 'solid');
          else strip(ROAD_HALF, 0.02, edge, 0, stripe);
          const trap = tyres[i] === s;
          strip(edge, 0, edge + 2.4, -0.28, stripe);
          strip(edge + 2.4, -0.28, WALL + 1, -0.28, trap ? gravel : stripe);
          strip(WALL + 1, -0.28, verge[s > 0 ? 0 : 1][i], -0.3, stripe);

          // The wall. It steps back behind the tyres so they stand where the car really stops.
          const wa = WALL + (trap ? 0.9 : 0);
          const wb = WALL + (tyres[wrapI(j)] === s ? 0.9 : 0);
          const slot = i % 12;
          let straight = slot < 8;
          if (straight) for (let k = i - slot; k < i - slot + 9; k++) if (inCorner[wrapI(k)] || tyres[wrapI(k)]) straight = false;
          const col = inCorner[i] ? PAL.kerb[block] : PAL.wall[block];
          const face = [spot(i, s * wa, -0.5), spot(j, s * wb, -0.5), spot(j, s * wb, 1.1), spot(i, s * wa, 1.1)];
          if (straight) {
            const row = Math.floor(i / 12 + (s > 0 ? 0 : 3)) % NAME_ROW;
            const a = s > 0 ? slot / 8 : 1 - slot / 8;
            const b = s > 0 ? (slot + 1) / 8 : 1 - (slot + 1) / 8;
            const [, lo, , hi] = boardUv(row);
            quad(B, 'board', ...face, WHITE, [a, lo], [b, lo], [b, hi], [a, hi]);
          } else quad(B, 'solid', ...face, col);
          quad(B, 'solid', spot(i, s * wa, 1.1), spot(j, s * wb, 1.1), spot(j, s * (wb + 0.35), 1.1), spot(i, s * (wa + 0.35), 1.1), PAL.concrete);
          if (trap) {
            const p = spot(i, s * (WALL + 0.24), 0.3);
            addGeo(B, 'solid', SHAPE.pole, p[0], p[1], p[2], 0.6, 1.25, 0.6, i, Math.floor(i / 3) % 2 ? PAL.kerb[Math.floor(i / 6) % 2] : BLACK);
          }
        }
        // Flags or street lamps, close enough to the track to whip past.
        if (id === 'city' ? i % 27 === 0 : i % 22 === 0) {
          const s = Math.floor(i / 22) % 2 ? 1 : -1;
          if (verge[s > 0 ? 0 : 1][i] > WALL + 2 || id === 'city') {
            if (id === 'city') lamp(B, i, s);
            else flag(B, i, s * (WALL + 1.6), pick(PAL.crowd, rnd));
          }
        }
      }

      // Painted grid slots and the chequered line.
      const B0 = seg(0);
      const Bn = seg(N - 1);
      const paint = (i, lat, on, w, l, col) => quad(i < 0 ? Bn : B0, 'decal', spot(i, lat + w / 2, 0.02, on - l / 2), spot(i, lat - w / 2, 0.02, on - l / 2), spot(i, lat - w / 2, 0.02, on + l / 2), spot(i, lat + w / 2, 0.02, on + l / 2), col);
      for (let k = 0; k < 8; k++) {
        const g = gridSlot(k);
        const i = Math.round(g.s / DS);
        paint(i, g.lateral, 2.9, 2.8, 0.22, PAL.edge ? C(SCENES[id].line) : WHITE);
        for (const q of [-1.4, 1.4]) paint(i, g.lateral + q, 2.3, 0.2, 1.2, C(SCENES[id].line));
      }
      for (let c = 0; c < 14; c++) for (let r = 0; r < 3; r++) paint(0, 6.5 - c, r - 0.5, 1, 1, (c + r) % 2 ? BLACK : WHITE);

      // Arches over the track; the first carries the circuit's name and the starting lights.
      arch(B0, 4, NAME_ROW, true);
      for (const [f, row] of [[0.31, 0], [0.55, 4], [0.8, 2]]) {
        let i = Math.round(f * N);
        while (inCorner[wrapI(i)]) i += 5;
        if (verge[0][wrapI(i)] > WALL + 2 && verge[1][wrapI(i)] > WALL + 2) arch(seg(i), i, row, false);
      }
      for (const z of brakeZones) {
        [132, 88, 44].forEach((back, k) => {
          const i = z - back;
          const s = -Math.sign(T[z].curv) || 1;
          const B = seg(i);
          const lat = s * (WALL + 0.9);
          const [, lo, , hi] = boardUv(7);
          const u = [(k * 200 + 2) / 1024, (k * 200 + 194) / 1024];
          const w = 1.5;
          quad(B, 'board', spot(i, lat + w, 1.3), spot(i, lat - w, 1.3), spot(i, lat - w, 3.2), spot(i, lat + w, 3.2), WHITE, [u[0], lo], [u[1], lo], [u[1], hi], [u[0], hi]);
          for (const q of [-1, 1]) {
            const p = spot(i, lat + q, 0.5, 0.1);
            box(B, 'solid', p[0], p[1], p[2], 0.16, 2.2, 0.16, PAL.post);
          }
        });
      }

      // Grandstands, and the pits opposite the first one.
      const crowds = [bucket(), bucket()].map((b) => ({ ox: 0, oy: 0, oz: 0, crowd: b }));
      const solidSpots = [];
      const clear = (i, s, depth, len) => {
        for (const on of [-len / 2, 0, len / 2]) for (const d of [WALL + 4, WALL + 4 + depth]) {
          const q = spot(i, s * d, 0, on);
          if (nearestInfo(q[0], q[2]).dist < WALL + 3) return false;
        }
        return true;
      };
      grandstand(Bn, N - 42, -1, 110);
      pits(Bn, N - 34, 1, 84);
      let extra = 0;
      for (const f of [0.2, 0.36, 0.47, 0.62, 0.71, 0.9]) {
        const i = Math.round(f * N);
        const s = -Math.sign(T[i].curv) || 1;
        if (extra < 3 && clear(i, s, 18, 46)) {
          grandstand(seg(i), i, s, 46);
          extra++;
        }
      }

      function flag(B, i, lat, col) {
        const p = spot(i, lat, 0);
        addGeo(B, 'solid', SHAPE.pole, p[0], p[1] + 2.8, p[2], 0.1, 6.2, 0.1, 0, PAL.post);
        const a = spot(i, lat, 5.8);
        const b = spot(i, lat, 4.5);
        const c = spot(i, lat + 0.5, 5.0, -2.3);
        tri(B, 'solid', a, b, c, col);
      }
      function lamp(B, i, s) {
        const p = spot(i, s * (WALL + 1.2), 0);
        addGeo(B, 'solid', SHAPE.pole, p[0], p[1] + 4.6, p[2], 0.2, 10, 0.2, 0, PAL.post);
        const a = spot(i, s * (WALL - 1.4), 9.5);
        box(B, 'solid', a[0], a[1], a[2], 5.4, 0.24, 0.24, PAL.post, T[wrapI(i)].angle);
        const hd = spot(i, s * (WALL - 3.8), 9.3);
        box(B, 'glow', hd[0], hd[1], hd[2], 1.6, 0.26, 0.6, C('#fff0c8'), T[wrapI(i)].angle);
        // Neon tube along the wall between lamps.
        const col = PAL.neon[Math.floor(i / 108) % 2];
        for (const q of [1, -1]) for (let k = 0; k < 18; k += 2) quad(B, 'glow', spot(i + k, q * (WALL + 0.36), 1.25), spot(i + k + 2, q * (WALL + 0.36), 1.25), spot(i + k + 2, q * (WALL + 0.36), 1.45), spot(i + k, q * (WALL + 0.36), 1.45), col);
      }
      function arch(B, i, row, start) {
        const yaw = T[wrapI(i)].angle;
        const col = start ? C('#24222c') : PAL.gantry;
        const span = WALL + 1.6;
        for (const s of [-1, 1]) {
          const p = spot(i, s * span, 0);
          box(B, 'solid', p[0], p[1] + 4.4, p[2], 1.1, 9.8, 1.1, col, yaw);
          box(B, 'solid', p[0], p[1] + 0.3, p[2], 1.8, 1.4, 1.8, PAL.kerb[0], yaw);
        }
        const m = spot(i, 0, 8.6);
        box(B, 'solid', m[0], m[1], m[2], span * 2 + 1.2, 1.3, 0.8, col, yaw);
        const [u0, lo, u1, hi] = boardUv(row);
        const w = start ? 9.6 : 8;
        const y = 8.6;
        for (const d of [-1, 1]) {
          const q = (lat, yy) => spot(i, lat, yy, d * 0.62);
          quad(B, 'board', q(-d * w, y - w / 8), q(d * w, y - w / 8), q(d * w, y + w / 8), q(-d * w, y + w / 8), WHITE, [u0, lo], [u1, lo], [u1, hi], [u0, hi]);
        }
        box(B, 'solid', m[0], m[1], m[2], w * 2 + 0.5, w / 4 + 0.5, 1.1, col, yaw);
        if (look.night) for (const [yy, c] of [[y + w / 8 + 0.4, 0], [y - w / 8 - 0.4, 1]]) quad(B, 'glow', spot(i, w, yy - 0.09, -0.7), spot(i, -w, yy - 0.09, -0.7), spot(i, -w, yy + 0.09, -0.7), spot(i, w, yy + 0.09, -0.7), PAL.neon[c]);
        if (start) {
          // Starting lights hang under the arch.
          const h0 = spot(i, 0, y - w / 8 - 1.15);
          box(B, 'solid', h0[0], h0[1], h0[2], 6, 1.7, 0.6, C('#24222c'), yaw);
          MAT.lamps.forEach((mat, k) => {
            const p = spot(i, 1.8 - k * 1.8, y - w / 8 - 1.15, -0.32);
            const l = new THREE.Mesh(own(new THREE.CylinderGeometry(0.62, 0.62, 0.2, 14).rotateX(Math.PI / 2)), mat);
            l.position.set(p[0], p[1], p[2]);
            l.rotation.y = yaw;
            group.add(l);
          });
        }
      }
      /** Block helper: x runs away from the track, z along it, from a corner of the building's plot. */
      function plot(B, i, s, off) {
        const yaw = T[wrapI(i)].angle;
        return {
          at: (x, y, z) => spot(i, s * (off + x), y, z),
          box: (x, y, z, sx, sy, sz, col, key = 'solid') => {
            const p = spot(i, s * (off + x), y, z);
            box(B, key, p[0], p[1], p[2], sx, sy, sz, col, yaw);
          },
        };
      }
      function grandstand(B, i, s, len) {
        const P = plot(B, i, s, WALL + 5);
        solidSpots.push([i, s, WALL + 3, WALL + 27, len / 2 + 5]);
        const tiers = 7;
        P.box(7, -1.5, 0, 18, 3, len + 2, PAL.stand[1]);
        for (let k = 0; k < tiers; k++) {
          P.box(k * 2.2 + 1.1, 0.4 + k * 0.6, 0, 2.2, 1.2 + k * 1.2, len, PAL.stand[k % 2]);
          const y = 1 + k * 1.2;
          const B2 = crowds[k % 2];
          for (let z = -len / 2; z < len / 2 - 0.1; z += len / 4) {
            const z1 = z + len / 4;
            const u = (q) => (q / 21) * (s > 0 ? -1 : 1) + k * 0.37;
            quad(B2, 'crowd', P.at(k * 2.2 + 0.9, y, z), P.at(k * 2.2 + 0.9, y, z1), P.at(k * 2.2 + 0.9, y + 1.7, z1), P.at(k * 2.2 + 0.9, y + 1.7, z), WHITE, [u(z), 0], [u(z1), 0], [u(z1), 1], [u(z), 1]);
          }
        }
        // Back wall, pillars, and a striped awning.
        const back = tiers * 2.2 + 0.6;
        P.box(back, 6, 0, 0.8, 15, len, PAL.stand[1]);
        for (let z = -len / 2 + 1; z <= len / 2; z += (len - 2) / 4) P.box(1.2, 6.6, z, 0.4, 13.4, 0.4, PAL.post);
        for (let z = -len / 2, k = 0; z < len / 2 - 0.1; z += len / 16, k++) {
          const c = k % 2 ? WHITE : PAL.crowd[0];
          quad(B, 'solid', P.at(-1.8, 12.4, z), P.at(-1.8, 12.4, z + len / 16), P.at(back + 0.6, 14.2, z + len / 16), P.at(back + 0.6, 14.2, z), c);
          quad(B, 'solid', P.at(-1.8, 12.4, z), P.at(-1.8, 12.4, z + len / 16), P.at(-1.8, 11.4, z + len / 16), P.at(-1.8, 11.4, z), c);
        }
        for (let z = -len / 2 + 3; z < len / 2; z += 14) {
          const p = P.at(back, 15.5, z);
          addGeo(B, 'solid', SHAPE.pole, p[0], p[1], p[2], 0.09, 4, 0.09, 0, PAL.post);
          tri(B, 'solid', P.at(back, 17.5, z), P.at(back, 16.1, z), P.at(back + 0.3, 16.7, z - 2.4), pick(PAL.crowd, rnd));
        }
        if (look.night) quad(B, 'glow', P.at(-1.9, 12.6, -len / 2), P.at(-1.9, 12.6, len / 2), P.at(-1.9, 12.9, len / 2), P.at(-1.9, 12.9, -len / 2), PAL.neon[0]);
      }
      function pits(B, i, s, len) {
        const P = plot(B, i, s, WALL + 4);
        solidSpots.push([i, s, WALL + 2, WALL + 18, len / 2 + 5]);
        P.box(6, 1.6, 0, 10, 6, len, PAL.concrete);
        P.box(6, 5.6, 0, 11.4, 2.4, len + 1, shade(PAL.stand[0], 0.95));
        P.box(6.4, 7.2, 0, 12.4, 0.7, len + 2, PAL.wall[1]);
        for (let z = -len / 2 + 6, k = 0; z < len / 2 - 3; z += 12, k++) {
          P.box(0.95, 1.6, z, 0.3, 3.4, 8.4, k % 3 ? C('#24222c') : pick(PAL.crowd, rnd));
          const [u0, lo, u1, hi] = boardUv(k % NAME_ROW);
          const f = s > 0 ? [u0, u1] : [u1, u0];
          quad(B, 'board', P.at(0.12, 5.1, z - 4.8), P.at(0.12, 5.1, z + 4.8), P.at(0.12, 6.3, z + 4.8), P.at(0.12, 6.3, z - 4.8), WHITE, [f[0], lo], [f[1], lo], [f[1], hi], [f[0], hi]);
        }
      }
      const built = (x, z, room) => solidSpots.some(([i, s, a, b, half]) => {
        const p = T[wrapI(i)];
        const lat = ((x - p.x) * p.lx + (z - p.z) * p.lz) * s;
        const on = (x - p.x) * p.fx + (z - p.z) * p.fz;
        return lat > a - room && lat < b + room && Math.abs(on) < half + room;
      });

      // Trees, rocks and buildings.
      const wanted = id === 'city' ? (low ? 90 : 170) : low ? 330 : 950;
      const taken = [];
      for (let n = 0, tries = 0; n < wanted && tries < wanted * 8; tries++) {
        const x = lerp(BOUNDS.minX + 20, BOUNDS.maxX - 20, rnd());
        const z = lerp(BOUNDS.minZ + 20, BOUNDS.maxZ - 20, rnd());
        const info = landAt(x, z);
        const near = nearestInfo(x, z);
        if (near.dist < WALL + 9 || near.dist > 300 || (near.dist > 130 && rnd() < 0.55)) continue;
        const B = Bs[Math.floor(((near.index == null ? 0 : near.index) / N) * SEGS)];
        if (id === 'city') {
          const w = 15 + rnd() * 15;
          const room = w * 0.75;
          if (near.dist < WALL + 9 + room || built(x, z, room) || taken.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2] + room)) continue;
          taken.push([x, z, room]);
          tower(B, x, landHeight(id, x, z, info) - 1, z, w, 14 + Math.pow(rnd(), 2) * 95 + near.dist * 0.12, near.index || 0);
          n++;
          continue;
        }
        const y = landHeight(id, x, z, info) - 0.3;
        const r = 0.6 + rnd() * 1.6;
        if (built(x, z, 5)) continue;
        const k = rnd();
        if (id === 'coast' && y < SEA_Y + 1) {
          if (y < SEA_Y - 8 || k > 0.3) continue;
          kitS.boulder(B, [x, SEA_Y, z], r * 1.8, rnd);
        } else if (id === 'forest') {
          if (k < 0.6) kitS.pine(B, [x, y, z], 8 + rnd() * 9, pick(PAL.leaf, rnd), false);
          else if (k < 0.8) kitS.leafy(B, [x, y, z], 7 + rnd() * 6, pick(PAL.leafy, rnd));
          else if (k < 0.94) kitS.bush(B, [x, y, z], r * 1.4, pick(PAL.leafy, rnd), rnd);
          else kitS.boulder(B, [x, y, z], r, rnd);
        } else if (id === 'coast') {
          if (k < 0.42) palm(B, [x, y, z], 7 + rnd() * 5);
          else if (k < 0.7) kitS.leafy(B, [x, y, z], 6 + rnd() * 6, pick(PAL.leaf, rnd));
          else if (k < 0.92) kitS.bush(B, [x, y, z], r * 1.5, pick(PAL.leafy, rnd), rnd);
          else kitS.boulder(B, [x, y, z], r, rnd);
        } else if (id === 'desert') {
          if (rnd() < 0.35) continue;
          if (k < 0.4) kitS.cactus(B, [x, y, z], 3 + rnd() * 4, rnd);
          else if (k < 0.66) kitS.bush(B, [x, y, z], r, pick(PAL.leafy, rnd), rnd);
          else if (k < 0.96 || near.dist < 70) kitS.boulder(B, [x, y, z], r * 1.5, rnd);
          else {
            const w = 12 + rnd() * 16;
            const hh = 14 + rnd() * 22;
            addGeo(B, 'rock', SHAPE.mesa, x, y + hh / 2 - 2, z, w, hh, w * 0.8, rnd() * 3, WHITE);
            addGeo(B, 'rock', SHAPE.mesa, x, y + 2, z, w * 1.35, 9, w * 1.15, rnd() * 3, WHITE);
          }
        } else if (k < 0.88) kitS.pine(B, [x, y, z], 7 + rnd() * 10, pick(PAL.leaf, rnd), true);
        else {
          kitS.boulder(B, [x, y, z], r * 1.4, rnd);
          addGeo(B, 'solid', SHAPE.blob, x, y + r * 1.15, z, r * 1.35, r * 0.6, r * 1.35, 0, WHITE);
        }
        n++;
      }
      function palm(B, p, H) {
        const lean = (rnd() - 0.5) * 0.5;
        const dir = rnd() * 6;
        let x = p[0];
        let z = p[2];
        for (let k = 0; k < 4; k++) {
          addGeo(B, 'solid', SHAPE.pole, x, p[1] + (k + 0.5) * (H / 4), z, 0.3 - k * 0.04, H / 4 + 0.2, 0.3 - k * 0.04, 0, k % 2 ? C('#a87a52') : C('#8f6442'));
          x += Math.sin(dir) * lean * (k + 1) * 0.55;
          z += Math.cos(dir) * lean * (k + 1) * 0.55;
        }
        const col = pick(PAL.leaf, rnd);
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2 + dir;
          const l = 2.6 + rnd() * 0.8;
          const mid = [x + Math.sin(a) * l * 0.55, p[1] + H + 0.5, z + Math.cos(a) * l * 0.55];
          const tip = [x + Math.sin(a) * l * 1.15, p[1] + H - 0.9, z + Math.cos(a) * l * 1.15];
          const wide = [Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55];
          const c = shade(col, k % 2 ? 1.08 : 0.88);
          const root = [x, p[1] + H, z];
          for (const q of [-1, 1]) {
            const e = [mid[0] + wide[0] * q, mid[1] - 0.25, mid[2] + wide[2] * q];
            tri(B, 'solid', root, mid, e, c);
            tri(B, 'solid', mid, tip, e, c);
          }
        }
      }
      function tower(B, x, y, z, w, hgt, i) {
        const a = T[wrapI(i)].angle;
        const d = w * (0.8 + rnd() * 0.5);
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        const cn = [[-w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2]].map(([q, r]) => [x + q * cs + r * sn, z - q * sn + r * cs]);
        const col = shade(pick(PAL.tower, rnd), 0.85 + rnd() * 0.3);
        const y1 = y + hgt;
        let u = rnd() * 4;
        const neon = rnd() < 0.45 ? pick(PAL.neon, rnd) : null;
        cn.forEach((p, k) => {
          const q = cn[(k + 1) % 4];
          const u1 = u + (k % 2 ? w : d) / 28;
          quad(B, 'win', [p[0], y, p[1]], [q[0], y, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], col, [u, 0], [u1, 0], [u1, hgt / 28], [u, hgt / 28]);
          if (neon) quad(B, 'glow', [p[0], y1 - 1.6, p[1]], [q[0], y1 - 1.6, q[1]], [q[0], y1 - 0.7, q[1]], [p[0], y1 - 0.7, p[1]], neon);
          u = u1;
        });
        quad(B, 'solid', ...cn.map((p) => [p[0], y1, p[1]]), shade(col, 0.6));
        if (hgt > 70) {
          addGeo(B, 'solid', SHAPE.pole, x, y1 + 7, z, 0.35, 14, 0.35, 0, PAL.post);
          box(B, 'glow', x, y1 + 14.5, z, 1.4, 1.4, 1.4, C('#ff2a35'));
        }
      }

      // Hand the chunks over.
      const add = (geo, mat, parent = group) => {
        const m = new THREE.Mesh(own(geo), mat);
        parent.add(m);
        world.parts.push(m);
        return m;
      };
      for (const B of Bs) for (const key of ['solid', 'rock', 'terrain', 'glow', 'road', 'decal', 'win', 'pool', 'board']) if (B[key].p.length) add(geoFrom(B[key]), MAT[key]);
      world.crowds = crowds.map((b) => add(geoFrom(b.crowd), MAT.crowd));

      // The ground, in tiles.
      const heights = new Float32Array(COLS * ROWS);
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
        const k = r * COLS + q;
        const info = landInfo.subarray(k * 4, k * 4 + 4);
        // Tucked under the verge beside the track, so the two never fight for the same pixels.
        heights[k] = landHeight(id, BOUNDS.minX + q * STEP, BOUNDS.minZ + r * STEP, info) - (info[0] < WALL + 4 ? 1.6 : 0);
      }
      const hAt = (q, r) => heights[clamp(r, 0, ROWS - 1) * COLS + clamp(q, 0, COLS - 1)];
      const sand = C(GRAVEL.coast);
      const TILE = 21;
      for (let r0 = 0; r0 < ROWS - 1; r0 += TILE) for (let q0 = 0; q0 < COLS - 1; q0 += TILE) {
        const nq = Math.min(TILE, COLS - 1 - q0);
        const nr = Math.min(TILE, ROWS - 1 - r0);
        const b = bucket();
        const index = [];
        for (let r = r0; r <= r0 + nr; r++) for (let q = q0; q <= q0 + nq; q++) {
          const x = BOUNDS.minX + q * STEP;
          const z = BOUNDS.minZ + r * STEP;
          const y = hAt(q, r);
          b.p.push(x, y, z);
          const gx = (hAt(q - 1, r) - hAt(q + 1, r)) / (2 * STEP);
          const gz = (hAt(q, r - 1) - hAt(q, r + 1)) / (2 * STEP);
          const l = Math.hypot(gx, 1, gz);
          b.n.push(gx / l, 1 / l, gz / l);
          const v = hash(Math.floor(x / 48), Math.floor(z / 48));
          let c = mix(PAL.land[0], v < 0.5 ? PAL.land[1] : PAL.land[2], 0.55);
          if (id === 'coast' && y < SEA_Y + 5) c = mix(sand, c, smooth(SEA_Y + 2, SEA_Y + 5, y));
          if (id === 'alpine' && l > 1.12) c = mix(c, PAL.rock, 0.7);
          b.c.push(...c);
          b.t.push(x / 4, z / 4);
        }
        for (let r = 0; r < nr; r++) for (let q = 0; q < nq; q++) {
          const a = r * (nq + 1) + q;
          index.push(a, a + nq + 1, a + 1, a + 1, a + nq + 1, a + nq + 2);
        }
        const geo = geoFrom(b);
        geo.setIndex(index);
        add(geo, MAT.terrain);
      }

      // Beyond it: sea or plain, then the horizon.
      const flat = new THREE.Mesh(own(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), id === 'coast' ? MAT.sea : MAT.floor);
      flat.position.set(300, id === 'coast' ? SEA_Y : -0.9, -60);
      group.add(flat);
      group.add(horizon(id, rnd, own));
      scene.add(group);
      world.group = group;
      world.key = `${id}/${low}`;
    }

    /** Far scenery, all the way round. Fogged by a fixed amount so it always reads as far away. */
    function horizon(id, rnd, own) {
      const B = kitS.builder();
      const g = new THREE.Group();
      g.position.set(300, 0, -60);
      const R = PAL.range;
      const ring = (n, r0, r1, fn) => {
        for (let i = 0; i < n; i++) {
          const a = ((i + (rnd() - 0.5) * 0.7) / n) * Math.PI * 2;
          const f = rnd();
          const r = lerp(r0, r1, f);
          fn(Math.sin(a) * r, Math.cos(a) * r, f, i);
        }
      };
      if (id === 'forest') {
        ring(34, 1500, 2300, (x, z, f) => addGeo(B, 'solid', SHAPE.blob, x, -40, z, 330 + rnd() * 260, 150 + rnd() * 220 + f * 90, 300, rnd() * 3, R[f > 0.6 ? 0 : f > 0.3 ? 1 : 2]));
      } else if (id === 'coast') {
        ring(9, 1700, 2300, (x, z, f) => addGeo(B, 'solid', SHAPE.blob, x, -30, z, 220 + rnd() * 260, 80 + rnd() * 120, 200, rnd() * 3, R[f > 0.5 ? 1 : 0]));
        // A striped lighthouse off the main straight, and sails on the water.
        const lx = -900;
        const lz = -420;
        addGeo(B, 'solid', SHAPE.blob, lx, -14, lz, 90, 36, 70, 0, R[0]);
        for (let i = 0; i < 6; i++) addGeo(B, 'solid', SHAPE.pole, lx, 26 + i * 11, lz, 11 - i * 0.9, 11, 11 - i * 0.9, 0, i % 2 ? WHITE : C('#ff3b4e'));
        addGeo(B, 'glow', SHAPE.pole, lx, 94, lz, 7, 9, 7, 0, C('#ffe66a'));
        addGeo(B, 'solid', SHAPE.peak, lx, 103, lz, 10, 9, 10, 0, C('#ff3b4e'));
        ring(16, 760, 1200, (x, z) => {
          addGeo(B, 'solid', SHAPE.box, x, SEA_Y + 1.8, z, 4.4, 3, 14, 0.4, C('#ff3b4e'));
          addGeo(B, 'solid', SHAPE.peak, x, SEA_Y + 13, z, 6.5, 20, 0.5, 0.4, WHITE);
        });
      } else if (id === 'desert') {
        ring(26, 1300, 2200, (x, z, f) => {
          const w = 80 + rnd() * 190;
          const hh = 110 + rnd() * 190 + f * 80;
          const yaw = rnd() * 3;
          addGeo(B, 'rock', SHAPE.mesa, x, hh / 2 - 60, z, w, hh + 60, w * 0.8, yaw, WHITE);
          addGeo(B, 'rock', SHAPE.mesa, x, -10, z, w * 1.6, 90, w * 1.4, yaw, WHITE);
        });
      } else if (id === 'alpine') {
        ring(34, 1500, 2300, (x, z, f) => {
          const hh = 430 + rnd() * 460;
          const w = 330 + rnd() * 300;
          const yaw = rnd() * 3;
          addGeo(B, 'solid', SHAPE.peak, x, hh / 2 - 80, z, w, hh, w, yaw, R[f > 0.5 ? 1 : 0]);
          addGeo(B, 'solid', SHAPE.peak, x, hh - 78 - hh * 0.21, z, w * 0.44, hh * 0.43, w * 0.44, yaw, R[2]);
        });
      } else {
        ring(100, 1200, 1900, (x, z, f) => {
          const w = 50 + rnd() * 90;
          const hh = 60 + Math.pow(rnd(), 1.6) * 360;
          const t = shade(pick(PAL.tower, rnd), 1 - f * 0.25);
          const q = [[x - w / 2, z - w / 2], [x + w / 2, z - w / 2], [x + w / 2, z + w / 2], [x - w / 2, z + w / 2]];
          for (let i = 0; i < 4; i++) {
            const a = q[i];
            const b = q[(i + 1) % 4];
            quad(B, 'win', [a[0], -90, a[1]], [b[0], -90, b[1]], [b[0], hh, b[1]], [a[0], hh, a[1]], t, [0, 0], [w / 400, 0], [w / 400, (hh + 90) / 400], [0, (hh + 90) / 400]);
          }
          if (hh > 220) box(B, 'glow', x, hh + 4, z, w * 0.5, 7, w * 0.5, pick(PAL.neon, rnd));
        });
      }
      for (const [key, mat] of [['solid', MAT.backdrop], ['rock', MAT.backdropRock], ['win', MAT.backdropWin], ['glow', MAT.backdropGlow]]) if (B[key].p.length) g.add(new THREE.Mesh(own(geoFrom(B[key])), mat));
      return g;
    }
    /** Skip chunks that the haze hides anyway. */
    function cullWorld() {
      const far = fogFar + 30;
      for (const m of world.parts) {
        const s = m.geometry.boundingSphere;
        m.visible = s.center.distanceTo(camera.position) - s.radius < far;
      }
    }

    // ================================================================ cars
    const shadowGeo = track(
      new THREE.ShapeGeometry(
        new THREE.Shape(
          Array.from({ length: 28 }, (_, i) => {
            const a = (i / 28) * Math.PI * 2;
            const q = (v) => Math.sign(v) * Math.sqrt(Math.abs(v)) * 0.5;
            return new THREE.Vector2(q(Math.cos(a)), q(Math.sin(a)));
          }),
        ),
      ).rotateX(-Math.PI / 2),
    );
    const flameGeo = track(new THREE.ConeGeometry(0.13, 0.9, 6).rotateX(Math.PI / 2).translate(0, 0, 0.45));
    const carArt = WorkGames.toonCars(THREE);
    const hexOf = (n) => `#${n.toString(16).padStart(6, '0')}`;

    /** An exaggerated racer (games/_shared/toon-cars.js). The player's stays sharp in the motion blur. */
    function makeCar(color, { hero = false, stripe = '#ffffff', accent = '#ffc21a' } = {}) {
      const m = carArt.hero('gt', { paint: hexOf(color), stripe, accent });
      for (const g of [m.body, m.glow, m.front, m.rear]) track(g);
      const mat = hero ? MAT.hero : MAT.car;
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const body = new THREE.Group();
      body.rotation.order = 'YXZ';
      body.add(new THREE.Mesh(m.body, mat), new THREE.Mesh(m.glow, hero ? MAT.heroGlow : MAT.glow));
      group.add(body);
      const wheels = [];
      for (const [part, axle] of [['front', m.axles.front], ['rear', m.axles.rear]]) {
        for (const side of [1, -1]) {
          const hub = new THREE.Group(); // steers
          const spin = new THREE.Group(); // rolls
          const mesh = new THREE.Mesh(m[part], mat);
          if (side < 0) mesh.rotation.y = Math.PI;
          spin.add(mesh);
          hub.add(spin);
          hub.position.set(side * axle.x, axle.r, axle.z);
          group.add(hub);
          wheels.push({ hub, spin, r: axle.r, front: part === 'front' });
        }
      }
      const shadow = new THREE.Mesh(shadowGeo, MAT.shadow);
      shadow.scale.set(2.5, 1, 4.9);
      shadow.position.set(0.15, 0.03, 0);
      group.add(shadow);
      const flames = [];
      if (hero) {
        for (const x of [-0.42, 0.42]) {
          const f = new THREE.Mesh(flameGeo, MAT.flame);
          f.position.set(x, 0.36, 2.2);
          f.visible = false;
          body.add(f);
          flames.push(f);
        }
      }
      scene.add(group);
      return { group, body, wheels, flames };
    }

    // ================================================================ race state
    const player = makeCar(PLAYER_COLOR, { hero: true });
    const opponents = AI_COLORS.slice(0, 5).map((color, i) => ({
      name: AI_NAMES[i],
      color,
      model: makeCar(color, { stripe: ['#ffffff', '#1c1a22', '#fff6d0', '#1c1a22', '#ffd23a'][i], accent: ['#ffd23a', '#ff3b4e', '#ffffff', '#2459d8', '#35ff9e'][i] }),
    }));

    // AI target speeds from curvature, then a backwards pass so they brake in time.
    function speedProfile(grip) {
      const v = T.map((p) => Math.min(TOP_SPEED, Math.sqrt(grip / Math.max(Math.abs(p.curv), 1e-5))));
      for (let pass = 0; pass < 2; pass++) {
        for (let k = N - 1; k >= 0; k--) {
          const next = v[(k + 1) % N];
          v[k] = Math.min(v[k], Math.sqrt(next * next + 2 * 13 * DS));
        }
      }
      return v;
    }

    let state = 'menu'; // menu | countdown | racing | paused | finished
    let pausedFrom = 'racing';
    let raceTime = 0;
    let countdown = 0;
    let totalLaps = 3;
    let viewIndex = 0;
    let car; // player physics state
    let ais = [];
    let profile = [];
    let shake = 0;
    let bannerTimer = 0;
    let wrongWayFor = 0;
    let finishOrder = [];

    function gridSlot(k) {
      return { s: -14 - Math.floor(k / 2) * 9, lateral: k % 2 === 0 ? 3.2 : -3.2 };
    }

    function setupRace() {
      const skill = DIFFICULTY[prefs.difficulty];
      totalLaps = Number(prefs.laps);
      profile = speedProfile(15.5 * skill);
      const order = kit.shuffle(opponents.slice());
      ais = order.map((o, k) => {
        const slot = gridSlot(k);
        return {
          name: o.name,
          color: o.color,
          model: o.model,
          s: (slot.s + LENGTH) % LENGTH,
          progress: slot.s,
          lateral: slot.lateral,
          lane: slot.lateral,
          v: 0,
          skill: skill * (0.97 + Math.random() * 0.05),
          laps: 0,
          lapStart: 0,
          finishTime: null,
        };
      });
      const slot = gridSlot(ais.length);
      const start = pointAt(slot.s, slot.lateral);
      car = {
        x: start.x,
        z: start.z,
        y: start.y,
        heading: start.angle,
        vx: 0,
        vz: 0,
        steer: 0,
        hint: start.index,
        progress: slot.s,
        lastS: locate(start.x, start.z, start.index).s,
        laps: 0,
        lapStart: 0,
        lastLap: null,
        bestLap: null,
        finishTime: null,
        pitch: 0,
        grade: 0,
        gear: 1,
        flame: 0,
        roll: 0,
        slip: 0,
        onGrass: false,
      };
      raceTime = 0;
      finishOrder = [];
      wrongWayFor = 0;
      viewIndex = Math.max(0, VIEWS.indexOf(prefs.view));
      placeModels(0);
      updateHud();
    }

    // ================================================================ input
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'racing' || state === 'countdown') pause();
        else if (state === 'paused') resume();
      } else if (event.code === 'KeyR' && !event.repeat && state === 'racing') {
        resetCar();
      } else if (event.code === 'KeyC' && !event.repeat) {
        viewIndex = (viewIndex + 1) % VIEWS.length;
        prefs.view = VIEWS[viewIndex];
        storage.set('prefs', prefs);
      }
    });
    kit.onHide(signal, () => (state === 'racing' || state === 'countdown') && pause());

    // ================================================================ audio (optional)
    let audio = null;
    function startAudio() {
      if (prefs.sound !== 'on' || audio) return;
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const master = ctx.createGain();
        master.gain.value = 0.18;
        master.connect(ctx.destination);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        filter.connect(master);
        const a = ctx.createOscillator();
        a.type = 'sawtooth';
        const b = ctx.createOscillator();
        b.type = 'square';
        const ga = ctx.createGain();
        const gb = ctx.createGain();
        ga.gain.value = 0.5;
        gb.gain.value = 0.25;
        a.connect(ga).connect(filter);
        b.connect(gb).connect(filter);
        a.start();
        b.start();
        // Tyre squeal: filtered noise.
        const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 1400;
        band.Q.value = 3;
        const squeal = ctx.createGain();
        squeal.gain.value = 0;
        noise.connect(band).connect(squeal).connect(master);
        noise.start();
        audio = { ctx, a, b, filter, squeal, master };
      } catch (error) {
        console.warn('[apex-circuit] audio unavailable', error);
      }
    }
    function updateAudio(rpm, throttle, slip) {
      if (!audio) return;
      const now = audio.ctx.currentTime;
      const f = 28 + (rpm / 7500) * 150;
      audio.a.frequency.setTargetAtTime(f, now, 0.03);
      audio.b.frequency.setTargetAtTime(f / 2, now, 0.03);
      audio.filter.frequency.setTargetAtTime(500 + throttle * 1400 + rpm / 6, now, 0.05);
      audio.squeal.gain.setTargetAtTime(clamp((slip - 2.5) / 6, 0, 0.35), now, 0.05);
    }
    function suspendAudio(on) {
      if (audio) (on ? audio.ctx.suspend() : audio.ctx.resume()).catch(() => {});
    }

    // ================================================================ simulation
    function gearFor(speed) {
      let gear = 1;
      while (gear < GEARS.length - 1 && speed >= GEARS[gear]) gear += 1;
      return gear;
    }
    function rpmFor(speed) {
      const gear = gearFor(speed);
      const lo = GEARS[gear - 1];
      const hi = Math.min(GEARS[gear], TOP_SPEED);
      return 1100 + clamp((speed - lo) / (hi - lo), 0, 1) * 6400;
    }

    /** Put the car back on the track, facing the right way (R key). */
    function resetCar() {
      const here = locate(car.x, car.z, car.hint);
      const p = pointAt(here.s, clamp(here.lateral, -4, 4));
      car.x = p.x;
      car.z = p.z;
      car.y = p.y;
      car.heading = p.angle;
      car.vx = car.vz = 0;
      car.steer = 0;
      car.hint = p.index;
      stuckFor = 0;
      flash('Reset', 700);
    }

    let throttle = 0;
    let stuckFor = 0;
    function stepPlayer(dt, controls) {
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      const rx = Math.cos(car.heading);
      const rz = -Math.sin(car.heading);
      let fwd = car.vx * fx + car.vz * fz;
      let side = car.vx * rx + car.vz * rz;

      const where = locate(car.x, car.z, car.hint);
      const offRoad = Math.abs(where.lateral) > ROAD_HALF + KERB_W + 0.4;
      car.onGrass = offRoad;
      const grip = offRoad ? GRIP_GRASS : GRIP_ROAD;

      // Steering: less lock at speed, yaw limited by grip.
      const target = controls.steer;
      car.steer += (target - car.steer) * Math.min(1, dt * (target === 0 ? 7 : 4.5));
      const speedAbs = Math.abs(fwd);
      const lock = lerp(0.6, 0.1, clamp(speedAbs / 55, 0, 1));
      let yaw = (fwd / 2.6) * Math.tan(car.steer * lock);
      let yawLimit = grip / Math.max(speedAbs, 3);
      if (controls.handbrake) yawLimit *= 1.7;
      yaw = clamp(yaw, -yawLimit, yawLimit);
      car.heading -= yaw * dt;

      // Engine, brakes, drag.
      if (controls.throttle && fwd > -0.5) {
        fwd += ACCEL * Math.max(0, 1 - (fwd / TOP_SPEED) ** 2) * dt;
      } else if (controls.brake) {
        if (fwd > 0.5) fwd = Math.max(0, fwd - BRAKE * dt);
        else fwd = Math.max(-11, fwd - 6 * dt);
      } else if (controls.throttle && fwd <= -0.5) {
        fwd = Math.min(0, fwd + BRAKE * dt);
      }
      const coast = 0.8 + 0.00035 * fwd * fwd;
      if (!controls.throttle || fwd < 0) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), coast * dt);
      if (controls.handbrake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 5 * dt);
      if (offRoad) {
        const grassDrag = 2.5 + 0.012 * fwd * fwd;
        fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), grassDrag * dt);
      }

      // Velocity keeps its old direction; grip pulls it towards the new heading.
      const vx = fx * fwd + rx * side;
      const vz = fz * fwd + rz * side;
      const nfx = -Math.sin(car.heading);
      const nfz = -Math.cos(car.heading);
      const nrx = Math.cos(car.heading);
      const nrz = -Math.sin(car.heading);
      fwd = vx * nfx + vz * nfz;
      side = vx * nrx + vz * nrz;
      const gripRate = controls.handbrake ? 1.6 : offRoad ? 3.5 : 9;
      side *= Math.exp(-gripRate * dt);
      fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), Math.abs(side) * 0.35 * dt); // scrub
      car.slip = Math.abs(side);
      car.vx = nfx * fwd + nrx * side;
      car.vz = nfz * fwd + nrz * side;
      car.x += car.vx * dt;
      car.z += car.vz * dt;

      // Walls.
      const after = locate(car.x, car.z, where.index);
      const limit = WALL - CAR_HALF_W - 0.35;
      if (Math.abs(after.lateral) > limit) {
        const sign = Math.sign(after.lateral);
        car.x = after.px + after.lx * limit * sign;
        car.z = after.pz + after.lz * limit * sign;
        const vn = car.vx * after.lx * sign + car.vz * after.lz * sign;
        if (vn > 0) {
          car.vx -= after.lx * sign * vn * 1.3;
          car.vz -= after.lz * sign * vn * 1.3;
          const loss = clamp(1 - vn / 40, 0.55, 0.97);
          car.vx *= loss;
          car.vz *= loss;
          shake = Math.min(1, shake + vn / 18);
          if (vn > 1.5) sparkBurst(sign, Math.min(26, 6 + vn * 2));
        }
        // Glance off: turn the car partly towards the wall's direction so it doesn't stay nosed in.
        const along = T[after.index].angle;
        const diff = wrapAngle(along - car.heading);
        const target = Math.abs(diff) > Math.PI / 2 ? wrapAngle(along + Math.PI) : along;
        car.heading += wrapAngle(target - car.heading) * Math.min(1, 6 * dt);
      }
      const final = locate(car.x, car.z, after.index);
      car.hint = final.index;
      const edge = smooth(ROAD_HALF + KERB_W, ROAD_HALF + KERB_W + 2.5, Math.abs(final.lateral));
      car.y = final.y + 0.02 - edge * 0.3;

      // Progress: signed distance travelled along the track.
      let delta = final.s - car.lastS;
      if (delta > LENGTH / 2) delta -= LENGTH;
      if (delta < -LENGTH / 2) delta += LENGTH;
      car.progress += delta;
      car.lastS = final.s;
      const trackAngle = T[final.index].angle;
      const heading = Math.abs(fwd) > 3 ? Math.atan2(-car.vx, -car.vz) : car.heading;
      car.wrongWay = Math.abs(wrapAngle(heading - trackAngle)) > 2.0 && Math.abs(fwd) > 4;

      // Visual pitch/roll.
      car.pitch = lerp(car.pitch, clamp((controls.brake && fwd > 1 ? 0.03 : 0) - (controls.throttle ? 0.012 : 0), -0.03, 0.04), dt * 5);
      car.roll = lerp(car.roll, clamp(yaw * fwd * 0.0022, -0.05, 0.05), dt * 5);
      throttle = controls.throttle ? 1 : 0;
      return fwd;
    }

    function stepAI(ai, dt, others) {
      const idx = Math.floor(((ai.s % LENGTH) + LENGTH) % LENGTH / DS) % N;
      const ahead = Math.floor(idx + 25) % N;
      let rubber = 1;
      const gap = ai.progress - car.progress;
      if (gap > 120) rubber = 0.95;
      else if (gap < -160) rubber = 1.05;
      let target = profile[idx] * rubber * (ai.skill / DIFFICULTY[prefs.difficulty]);
      target = Math.min(target, TOP_SPEED * ai.skill * rubber);

      // Inside line through corners.
      let lane = ai.lane - Math.sign(T[ahead].curv) * clamp(Math.abs(T[ahead].curv) * 260, 0, 3.2);

      // Traffic: slow down or move over for anything just ahead.
      for (const o of others) {
        if (o === ai) continue;
        let d = o.progress - ai.progress;
        if (d < 0 || d > 16) continue;
        if (Math.abs(o.lateral - ai.lateral) < 2.4) {
          if (o.v < ai.v) {
            const room = o.lateral > 0 ? -1 : 1;
            lane = clamp(o.lateral + room * 3.4, -ROAD_HALF + 1.4, ROAD_HALF - 1.4);
            if (d < 8) target = Math.min(target, o.v * 0.98);
          }
        }
      }
      lane = clamp(lane, -ROAD_HALF + 1.2, ROAD_HALF - 1.2);
      ai.lateral += clamp(lane - ai.lateral, -2.6 * dt, 2.6 * dt);

      if (ai.v < target) ai.v += ACCEL * ai.skill * Math.max(0, 1 - (ai.v / TOP_SPEED) ** 2) * dt;
      else ai.v = Math.max(target, ai.v - 16 * dt);
      ai.s = (ai.s + ai.v * dt) % LENGTH;
      ai.progress += ai.v * dt;
    }

    /** Push overlapping cars apart in track space. */
    function collide(playerFwd) {
      const p = locate(car.x, car.z, car.hint);
      for (const ai of ais) {
        let ds = ai.progress - car.progress;
        const dl = ai.lateral - p.lateral;
        if (Math.abs(ds) > CAR_HALF_L * 2 || Math.abs(dl) > CAR_HALF_W * 2) continue;
        const overlapS = CAR_HALF_L * 2 - Math.abs(ds);
        const overlapL = CAR_HALF_W * 2 - Math.abs(dl);
        if (overlapL < overlapS) {
          // Side by side: push sideways.
          const push = (overlapL / 2 + 0.05) * Math.sign(dl || 1);
          ai.lateral = clamp(ai.lateral + push, -WALL + 2, WALL - 2);
          car.x -= p.lx * push;
          car.z -= p.lz * push;
          const vn = car.vx * p.lx + car.vz * p.lz;
          if (vn * Math.sign(dl || 1) > 0) {
            car.vx -= p.lx * vn * 0.8;
            car.vz -= p.lz * vn * 0.8;
          }
          shake = Math.min(1, shake + 0.25);
        } else if (ds > 0) {
          // Player hits the car in front.
          const speed = Math.hypot(car.vx, car.vz);
          const k = Math.min(1, (ai.v * 0.95) / Math.max(speed, 0.1));
          if (playerFwd > ai.v) {
            car.vx *= k;
            car.vz *= k;
            ai.v = Math.min(TOP_SPEED, ai.v + 1.5);
          }
          ai.progress += overlapS;
          ai.s = (ai.s + overlapS) % LENGTH;
          shake = Math.min(1, shake + 0.3);
        } else {
          // Car behind hits the player.
          ai.v = Math.min(ai.v, Math.max(0, playerFwd * 0.95));
          ai.progress -= overlapS;
          ai.s = (ai.s - overlapS + LENGTH) % LENGTH;
        }
      }
      // AI vs AI: keep them from overlapping lengthwise.
      for (const a of ais) for (const b of ais) {
        if (a === b) continue;
        const ds = b.progress - a.progress;
        if (ds <= 0 || ds > CAR_HALF_L * 2 || Math.abs(b.lateral - a.lateral) > CAR_HALF_W * 2) continue;
        a.progress = b.progress - CAR_HALF_L * 2;
        a.s = ((b.s - CAR_HALF_L * 2) % LENGTH + LENGTH) % LENGTH;
        a.v = Math.min(a.v, b.v);
      }
    }

    function lapCheck(entity, isPlayer) {
      if (entity.finishTime != null) return;
      const lapsDone = Math.floor(entity.progress / LENGTH);
      if (entity.progress >= 0 && lapsDone > entity.laps) {
        const lapTime = raceTime - entity.lapStart;
        if (entity.laps >= 0 && entity.lapStartSet) {
          if (isPlayer) {
            car.lastLap = lapTime;
            const record = kit.best(storage, 'bestLap', Math.round(lapTime * 100) / 100, { lowerIsBetter: true });
            if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
            if (lapsDone < totalLaps) flash(record.isNew ? `Lap record! ${fmt(lapTime)}` : lapsDone === totalLaps - 1 ? 'Final lap' : `Lap ${lapsDone + 1}`);
          }
        }
        entity.laps = lapsDone;
        entity.lapStart = raceTime;
        entity.lapStartSet = true;
        if (lapsDone >= totalLaps) {
          entity.finishTime = raceTime;
          finishOrder.push(entity);
        }
      } else if (entity.progress >= 0 && !entity.lapStartSet) {
        entity.lapStart = raceTime;
        entity.lapStartSet = true;
      }
    }

    // ================================================================ effects
    const smoke = ink.puffs(70, '#ece6ef');
    const dust = ink.puffs(50, '#c8a878');
    const sparks = ink.sparks(120, '#ffd23a');
    scene.add(smoke.mesh, dust.mesh, sparks.mesh);
    function sparkBurst(side, n) {
      const p = T[car.hint];
      for (let i = 0; i < n; i++) {
        const k = 0.35 + Math.random() * 0.5;
        const out = -side * (1 + Math.random() * 3);
        const on = (Math.random() - 0.5) * 3.6;
        sparks.emit(car.x + p.lx * side * 0.95 + p.fx * on, car.y + 0.3 + Math.random() * 0.5, car.z + p.lz * side * 0.95 + p.fz * on, car.vx * k + p.lx * out, 1.5 + Math.random() * 4, car.vz * k + p.lz * out, 0.3 + Math.random() * 0.4);
      }
    }
    let puffClock = 0;
    /** Tyre smoke when the car slides, dust on the grass. */
    function wheelSmoke(dt) {
      const speed = Math.hypot(car.vx, car.vz);
      const sliding = car.slip > 2.2 && speed > 6;
      const dusty = car.onGrass && speed > 5;
      if (!sliding && !dusty) return;
      puffClock -= dt;
      if (puffClock > 0) return;
      puffClock = 0.045;
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      for (const side of [-1, 1]) {
        const x = car.x - fx * 1.5 - fz * side * 0.9;
        const z = car.z - fz * 1.5 + fx * side * 0.9;
        const pool = dusty ? dust : smoke;
        // Small, and left behind quickly: they must never hide the car from the chase camera.
        pool.emit(x, car.y + 0.12, z, car.vx * 0.12 + (Math.random() - 0.5) * 2, 0.5 + Math.random() * 0.6, car.vz * 0.12 + (Math.random() - 0.5) * 2, 0.3 + Math.random() * 0.22, 0.24 + Math.min(0.22, car.slip * 0.03) + Math.random() * 0.12);
      }
    }

    // ================================================================ render helpers
    const gradeAt = (i) => (T[(i + 4) % N].y - T[(i - 4 + N) % N].y) / (8 * DS);
    function rollWheels(model, dist, steer) {
      for (const w of model.wheels) {
        w.spin.rotation.x -= dist / w.r;
        if (w.front) w.hub.rotation.y = -steer * 0.45;
      }
    }
    function placeModels(dt) {
      const pm = player.group;
      const speed = Math.hypot(car.vx, car.vz);
      const along = Math.cos(wrapAngle(T[car.hint].angle - car.heading));
      car.grade = lerp(car.grade, gradeAt(car.hint) * along, dt ? 1 - Math.exp(-8 * dt) : 1);
      pm.position.set(car.x, car.y, car.z);
      pm.rotation.set(Math.atan(car.grade), car.heading, 0);
      // The body leans and dives on its springs, more than a real one would.
      player.body.rotation.set(-car.pitch * 1.5, 0, car.roll * 1.7);
      rollWheels(player, speed * dt, car.steer);
      // A pop of flame from the exhausts on the way up through the gears.
      const gear = gearFor(speed);
      if (gear > car.gear && throttle) car.flame = 0.16;
      car.gear = gear;
      car.flame = Math.max(0, car.flame - dt);
      for (const f of player.flames) {
        f.visible = car.flame > 0;
        f.scale.set(1, 1, 0.6 + Math.random() * 0.9);
      }

      for (const ai of ais) {
        const p = pointAt(ai.s, ai.lateral);
        const dLat = ai.prevLateral == null ? 0 : (ai.lateral - ai.prevLateral) / Math.max(dt, 1e-3);
        ai.prevLateral = ai.lateral;
        const g = ai.model.group;
        const curv = T[p.index].curv;
        g.position.set(p.x, p.y + 0.02, p.z);
        g.rotation.set(Math.atan(gradeAt(p.index)), p.angle + Math.atan2(dLat, Math.max(ai.v, 5)) * 0.8, 0);
        const lean = clamp(-curv * ai.v * ai.v * 0.0045, -0.08, 0.08);
        ai.lean = lerp(ai.lean || 0, lean, 1 - Math.exp(-5 * dt));
        ai.model.body.rotation.z = ai.lean;
        rollWheels(ai.model, ai.v * dt, clamp(-curv * 14, -0.6, 0.6));
      }
    }

    const camPos = new THREE.Vector3();
    const camLook = new THREE.Vector3();
    const camTarget = new THREE.Vector3();
    let clock = 0;
    let rush = 0;
    function placeCamera(dt, fwd) {
      const menu = state === 'menu';
      const view = menu ? 'menu' : VIEWS[viewIndex];
      const speed = Math.abs(fwd);
      const sr = clamp(speed / TOP_SPEED, 0, 1);
      clock += dt;
      rush = menu ? 0 : clamp((speed * 3.6 - 70) / 185, 0, 1);
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      shake = Math.max(0, shake - dt * 2.5);
      const wobble = shake * 0.14 + (car.onGrass ? 0.04 * Math.min(1, speed / 20) : 0) + (calm ? 0 : sr * 0.012);
      const bump = (Math.random() - 0.5) * wobble + (calm ? 0 : Math.sin(clock * 53) * 0.005 * sr);
      const sway = (Math.random() - 0.5) * wobble * 0.7;
      let fov;
      camera.up.set(0, 1, 0);
      if (view === 'menu') {
        // Slowly round the grid while the menu is up.
        fov = 52;
        const a = car.heading + Math.PI + 0.75 + Math.sin(clock * 0.13) * 0.5;
        camera.position.set(car.x - Math.sin(a) * 8.2, car.y + 2.2 + Math.sin(clock * 0.21) * 0.4, car.z - Math.cos(a) * 8.2);
        camera.lookAt(camLook.set(car.x + fx * 2.5, car.y + 0.9, car.z + fz * 2.5));
        camPos.set(0, 0, 0);
      } else if (view === 'chase') {
        fov = 72 + sr * 28;
        const back = 5.9 - sr * 0.9;
        const target = camTarget.set(car.x - fx * back, car.y + 2.15 - sr * 0.2 - car.grade * back * 0.6, car.z - fz * back);
        if (dt === 0 || camPos.distanceToSquared(target) > 900) camPos.copy(target);
        else {
          // Trail behind sideways only: any lag along the road would leave the car behind at speed.
          camPos.x += car.vx * dt;
          camPos.z += car.vz * dt;
          camPos.lerp(target, 1 - Math.exp(-dt * 7));
        }
        camera.position.set(camPos.x + sway, camPos.y + bump, camPos.z);
        camera.lookAt(camLook.set(car.x + fx * 9, car.y + 1.0 + car.grade * 9, car.z + fz * 9));
        camera.rotateZ(-car.steer * 0.04 * sr);
      } else {
        const inside = view === 'cockpit';
        fov = inside ? 76 + sr * 24 : 80 + sr * 26;
        const eye = inside ? { up: 1.12, fwd: 0.05 } : { up: 0.98, fwd: 1.2 };
        camera.position.set(car.x + fx * eye.fwd - fz * sway, car.y + eye.up + bump, car.z + fz * eye.fwd + fx * sway);
        camera.lookAt(camLook.set(car.x + fx * 40, car.y + eye.up - 0.5 + car.grade * 36, car.z + fz * 40));
        camera.rotateZ(-car.roll * 0.7 - car.steer * 0.02);
        camPos.set(0, 0, 0);
      }
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      player.group.visible = view === 'chase' || view === 'menu';
      cockpit.el.hidden = view !== 'cockpit';
      container.dataset.view = view;
      if (view === 'cockpit') {
        const kph = prefs.units === 'mph' ? 2.237 : 3.6;
        cockpit.set({ speed: speed * kph, rpm: (engine - 800) / 6900, gear: gearText(fwd), pos: hudPos, steer: car.steer, buzz: calm ? 0 : sr * 0.7 + shake + (car.onGrass ? 0.6 : 0), dt });
      }
    }
    let engine = 800;
    let hudPos = '-';
    const gearText = (fwd) => (fwd < -0.5 ? 'R' : Math.abs(fwd) < 0.5 && !throttle ? 'N' : String(gearFor(Math.abs(fwd))));

    // Rear-view mirror, drawn small and flipped inside the frame of the cockpit's mirror.
    const mirrorRT = track(new THREE.WebGLRenderTarget(512, 128));
    const mirrorCam = new THREE.PerspectiveCamera(32, 4, 0.5, 900);
    const mirrorScene = new THREE.Scene();
    const mirrorGeo = track(new THREE.PlaneGeometry(2, 2));
    for (let i = 0; i < 4; i++) mirrorGeo.attributes.uv.setX(i, 1 - mirrorGeo.attributes.uv.getX(i));
    mirrorScene.add(new THREE.Mesh(mirrorGeo, track(new THREE.MeshBasicMaterial({ map: mirrorRT.texture, depthTest: false, depthWrite: false }))));
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    function drawMirror() {
      const fx = -Math.sin(car.heading);
      const fz = -Math.cos(car.heading);
      mirrorCam.position.set(car.x - fx * 0.5, car.y + 1.25, car.z - fz * 0.5);
      mirrorCam.lookAt(car.x - fx * 60, car.y + 0.9 - car.grade * 55, car.z - fz * 60);
      ink.sky.position.copy(mirrorCam.position);
      renderer.setRenderTarget(mirrorRT);
      renderer.render(scene, mirrorCam);
      renderer.setRenderTarget(null);
      const m = cockpit.mirror;
      const y = root.clientHeight - m.y - m.h;
      renderer.autoClear = false;
      renderer.setScissorTest(true);
      renderer.setScissor(m.x, y, m.w, m.h);
      renderer.setViewport(m.x, y, m.w, m.h);
      renderer.render(mirrorScene, orthoCam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, root.clientWidth, root.clientHeight);
      renderer.autoClear = true;
    }
    function draw(dt) {
      cullWorld();
      smoke.update(dt);
      dust.update(dt);
      sparks.update(dt, [0, 0, 0]);
      // Headlights at night.
      const night = ink.look.night;
      ink.U.uHead.value = night && state !== 'menu' ? 0.8 : 0;
      if (night) {
        const fx = -Math.sin(car.heading);
        const fz = -Math.cos(car.heading);
        ink.U.uHeadPos.value.set(car.x + fx * 1.5, car.y + 0.8, car.z + fz * 1.5);
        ink.U.uHeadDir.value.set(fx, car.grade - 0.02, fz).normalize();
      }
      // The crowd bounces, louder when you are near.
      world.crowds.forEach((m, i) => (m.position.y = calm ? 0 : Math.abs(Math.sin(clock * 5.2 + i * 1.6)) * 0.22));
      const inside = VIEWS[viewIndex] === 'cockpit';
      ink.render(scene, camera, {
        speed: rush,
        blur: calm ? 0 : (inside ? 0.17 : 0.21) * Math.pow(rush, 1.2),
        lines: rush > 0 ? clamp(rush * 0.95 - 0.12, 0, 1) * (calm ? 0.3 : 1) : 0,
      });
      if (ADAPT && state === 'racing' && ink.pacing()) applyQuality();
      const mirror = inside && state !== 'menu' && prefs.quality !== 'low';
      cockpit.live(mirror);
      if (mirror) drawMirror();
    }

    // Minimap.
    const mapCtx = minimap.getContext('2d');
    const xs = T.map((p) => p.x);
    const zs = T.map((p) => p.z);
    const mapBounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    const mapScale = 170 / Math.max(mapBounds.maxX - mapBounds.minX, mapBounds.maxZ - mapBounds.minZ);
    const mapX = (x) => 100 + (x - (mapBounds.minX + mapBounds.maxX) / 2) * mapScale;
    const mapY = (z) => 100 + (z - (mapBounds.minZ + mapBounds.maxZ) / 2) * mapScale;
    const mapPath = new Path2D();
    T.forEach((p, i) => (i ? mapPath.lineTo(mapX(p.x), mapY(p.z)) : mapPath.moveTo(mapX(p.x), mapY(p.z))));
    mapPath.closePath();
    let mapColors = null;
    function drawMinimap() {
      if (!mapColors) {
        const ui = LOOKS[SCENES[prefs.setting].look].ui;
        mapColors = { ink: ui.ink, road: ui.hud, line: ui.a };
      }
      const dot = (x, z, r, col) => {
        mapCtx.fillStyle = col;
        mapCtx.beginPath();
        mapCtx.arc(mapX(x), mapY(z), r, 0, Math.PI * 2);
        mapCtx.stroke();
        mapCtx.fill();
      };
      mapCtx.clearRect(0, 0, 200, 200);
      mapCtx.lineJoin = 'round';
      mapCtx.strokeStyle = mapColors.ink;
      mapCtx.lineWidth = 15;
      mapCtx.stroke(mapPath);
      mapCtx.strokeStyle = mapColors.road;
      mapCtx.lineWidth = 7;
      mapCtx.stroke(mapPath);
      mapCtx.fillStyle = mapColors.line;
      mapCtx.fillRect(mapX(T[0].x) - 8, mapY(T[0].z) - 2, 16, 4);
      mapCtx.strokeStyle = mapColors.ink;
      mapCtx.lineWidth = 4;
      for (const ai of ais) {
        const p = pointAt(ai.s, ai.lateral);
        dot(p.x, p.z, 5, hexOf(ai.color));
      }
      dot(car.x, car.z, 8, hexOf(PLAYER_COLOR));
    }

    // ================================================================ HUD
    const fmt = (t) => {
      if (t == null) return '--';
      const m = Math.floor(t / 60);
      const s = t - m * 60;
      return `${m}:${s.toFixed(2).padStart(5, '0')}`;
    };
    function standings() {
      const all = [{ isPlayer: true, name: 'You', progress: car.progress, finishTime: car.finishTime }, ...ais.map((a) => ({ ...a, isPlayer: false }))];
      return all.sort((a, b) => {
        if (a.finishTime != null && b.finishTime != null) return a.finishTime - b.finishTime;
        if (a.finishTime != null) return -1;
        if (b.finishTime != null) return 1;
        return b.progress - a.progress;
      });
    }
    function updateHud(fwd = 0) {
      const order = standings();
      const pos = order.findIndex((e) => e.isPlayer) + 1;
      hudPos = `${pos}/${order.length}`;
      hud.set('pos', hudPos);
      hud.set('lap', `${clamp(car.laps + 1, 1, totalLaps)}/${totalLaps}`);
      hud.set('time', fmt(raceTime).replace(/(\.\d)\d$/, '$1'));
      hud.set('best', fmt(car.bestLap));
      const speed = Math.abs(fwd);
      speedEl.textContent = Math.round(speed * (prefs.units === 'mph' ? 2.237 : 3.6));
      unitEl.textContent = prefs.units === 'mph' ? 'mph' : 'km/h';
      gearEl.textContent = gearText(fwd);
      const rpm = state === 'countdown' ? 1100 + throttle * 5200 : rpmFor(speed);
      rpmEl.style.transform = `scaleX(${clamp((rpm - 800) / 6900, 0, 1).toFixed(3)})`;
      rpmEl.classList.toggle('is-red', rpm > 6900);
      engine = rpm;
      return rpm;
    }
    function flash(text, ms = 1600) {
      banner.textContent = text;
      banner.hidden = false;
      // Restart the pop animation.
      banner.style.animation = 'none';
      void banner.offsetWidth;
      banner.style.animation = '';
      bannerTimer = ms / 1000;
    }

    // ================================================================ flow
    function startRace(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      applyQuality();
      applySetting();
      setupRace();
      smoke.clear();
      dust.clear();
      sparks.clear();
      cockpit.unit(prefs.units === 'mph' ? 'mph' : 'km/h');
      rush = 0;
      startAudio();
      suspendAudio(false);
      state = 'countdown';
      countdown = 0;
      lights.hidden = false;
      setLights('');
      overlay.hide();
      help.classList.remove('is-hidden');
    }

    /** Both sets of starting lights: on the screen and on the arch. */
    function setLights(cls, n = 3) {
      [...lights.children].forEach((l, i) => (l.className = i < n ? cls : ''));
      MAT.lamps.forEach((m, i) => m.uniforms.uColor.value.set(i < n && cls ? (cls === 'is-green' ? '#35ff7a' : '#ff2438') : '#3a3844'));
    }

    function pause() {
      pausedFrom = state;
      state = 'paused';
      suspendAudio(true);
      overlay.show({
        title: 'Paused',
        stats: [
          ['Position', hudText('pos')],
          ['Lap', hudText('lap')],
          ['Best lap', fmt(car.bestLap)],
        ],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => startRace() },
          { label: 'Change settings', onClick: showStart },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    const hudText = (id) => hud.el.querySelectorAll('.kit-hud__value')[['pos', 'lap', 'time', 'best'].indexOf(id)].textContent;

    function resume() {
      state = pausedFrom;
      suspendAudio(false);
      overlay.hide();
    }

    function finishRace() {
      state = 'finished';
      suspendAudio(true);
      lights.hidden = true;
      const order = standings();
      const pos = order.findIndex((e) => e.isPlayer) + 1;
      const suffix = pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th';
      const best = storage.get('bestLap', null);
      const table = h(
        'ol',
        { class: 'ac-results' },
        order.map((e, i) => {
          let time = '';
          if (e.finishTime != null) time = fmt(e.finishTime);
          else {
            const remaining = totalLaps * LENGTH - e.progress;
            time = `+${Math.max(1, Math.round(remaining / 40))}s`;
          }
          return h(
            'li',
            { class: e.isPlayer ? 'is-player' : '' },
            h('span', { class: 'ac-results__pos' }, i + 1),
            h('span', { class: 'ac-results__swatch', style: `background:#${(e.isPlayer ? PLAYER_COLOR : e.color).toString(16).padStart(6, '0')}` }),
            h('span', { class: 'ac-results__name' }, e.name),
            h('span', { class: 'ac-results__time' }, time),
          );
        }),
      );
      overlay.show({
        kicker: pos === 1 ? 'Winner!' : 'Race complete',
        title: `${pos}${suffix} place`,
        stats: [
          ['Race time', fmt(car.finishTime)],
          ['Best lap', fmt(car.bestLap)],
          ['Lap record', fmt(best)],
        ],
        content: table,
        buttons: [
          { label: 'Race again', primary: true, onClick: () => startRace() },
          { label: 'Settings', onClick: showStart },
          { label: 'Menu', onClick: exit },
        ],
      });
      const mine = table.querySelector('.is-player');
      if (mine) mine.scrollIntoView({ block: 'nearest' });
    }

    /** Tiles for the five settings. Choosing one changes the scene behind the menu straight away. */
    function settingPicker() {
      const wrap = h('div', { class: 'ac-settings', role: 'radiogroup', 'aria-label': 'Setting' });
      const tiles = SETTINGS.map((set) => {
        const art = h('span', { class: 'ac-setting__art' });
        art.innerHTML = WorkGames.toonScenery.swatch(set.id, SCENES[set.id].look);
        const tile = h('button', { class: 'ac-setting', type: 'button', role: 'radio', 'data-setting': set.id, 'aria-checked': String(set.id === prefs.setting), onclick: () => choose(set.id) }, art, h('b', {}, set.name));
        return tile;
      });
      function choose(id) {
        prefs.setting = id;
        storage.set('prefs', prefs);
        tiles.forEach((t, i) => t.setAttribute('aria-checked', String(SETTINGS[i].id === id)));
        applySetting();
      }
      wrap.append(...tiles);
      return wrap;
    }

    function showStart() {
      state = 'menu';
      suspendAudio(true);
      lights.hidden = true;
      overlay.show({
        title: 'Apex Circuit',
        text: 'Six cars, one hilly 2.7 km circuit. Arrow keys or WASD to drive, Space for the handbrake, C to change camera, R if you get stuck.',
        content: settingPicker(),
        options: [
          { id: 'difficulty', label: 'Opponents', value: prefs.difficulty, choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
          { id: 'laps', label: 'Laps', value: prefs.laps, choices: [{ value: '1', label: '1' }, { value: '3', label: '3' }, { value: '5', label: '5' }] },
          { id: 'view', label: 'Camera', value: prefs.view, choices: [{ value: 'cockpit', label: 'Cockpit' }, { value: 'hood', label: 'Hood' }, { value: 'chase', label: 'Chase' }] },
          { id: 'units', label: 'Speed', value: prefs.units, choices: [{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }] },
          { id: 'sound', label: 'Engine sound', value: prefs.sound, choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
          { id: 'quality', label: 'Graphics', value: prefs.quality, choices: [{ value: 'high', label: 'High' }, { value: 'low', label: 'Low (slow PCs)' }] },
        ],
        buttons: [
          { label: 'Race', primary: true, onClick: startRace },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ main loop
    function resize() {
      const w = root.clientWidth;
      const hgt = root.clientHeight;
      renderer.setSize(w, hgt, false);
      camera.aspect = w / Math.max(1, hgt);
      camera.updateProjectionMatrix();
      cockpit.layout(w, Math.max(1, hgt));
    }
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    applyQuality();
    applySetting();

    let lastFwd = 0;
    kit.loop(signal, (dt) => {
      const controls = {
        throttle: keys.isDown('ArrowUp', 'KeyW'),
        brake: keys.isDown('ArrowDown', 'KeyS'),
        steer: (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0),
        handbrake: keys.isDown('Space'),
      };

      if (state === 'countdown') {
        countdown += dt;
        const lit = Math.min(3, Math.floor(countdown / 0.9));
        setLights('is-red', lit);
        throttle = controls.throttle ? 1 : 0;
        if (countdown >= 3.6) {
          setLights('is-green');
          state = 'racing';
          flash('GO!', 900);
          setTimeout(() => {
            if (state !== 'countdown') lights.hidden = true;
          }, 1000);
        }
        car.steer += (controls.steer - car.steer) * Math.min(1, dt * 5);
      } else if (state === 'racing') {
        raceTime += dt;
        // Fixed sub-steps keep the handling stable at low frame rates.
        const steps = Math.ceil(dt / (1 / 120));
        for (let k = 0; k < steps; k++) {
          lastFwd = stepPlayer(dt / steps, controls);
          const pack = [...ais, { progress: car.progress, lateral: locate(car.x, car.z, car.hint).lateral, v: lastFwd }];
          for (const ai of ais) stepAI(ai, dt / steps, pack);
        }
        collide(lastFwd);
        lapCheck(car, true);
        for (const ai of ais) lapCheck(ai, false);
        stuckFor = controls.throttle && Math.abs(lastFwd) < 1 ? stuckFor + dt : 0;
        if (stuckFor > 2.5 && bannerTimer <= 0) flash('Stuck? Press R', 1500);
        wrongWayFor = car.wrongWay ? wrongWayFor + dt : 0;
        if (wrongWayFor > 1.2) {
          banner.textContent = 'Wrong way';
          banner.hidden = false;
          bannerTimer = 0.2;
        }
        if (car.finishTime != null) finishRace();
        if (raceTime > 3) help.classList.add('is-hidden');
      }

      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0) banner.hidden = true;
      }

      if (state !== 'paused') {
        placeModels(state === 'racing' ? dt : 0);
        const rpm = updateHud(state === 'racing' ? lastFwd : 0);
        if (state === 'racing') wheelSmoke(dt);
        placeCamera(dt, state === 'racing' || state === 'finished' ? lastFwd : 0);
        updateAudio(rpm, throttle, state === 'racing' ? car.slip : 0);
        drawMinimap();
        draw(dt);
      }
    }).start();

    setupRace();
    showStart();

    // Read-only hook for automated tests and debugging: open index.html?debug#/play/apex-circuit
    if (DEBUG) {
      window.__apexCircuit = {
        T, LENGTH, N, SETTINGS,
        get car() { return car; },
        get ais() { return ais; },
        get state() { return state; },
        get setting() { return prefs.setting; },
        get look() { return ink.lookId; },
        get drawn() { return world.parts.filter((m) => m.visible).length; },
        /** Put the player down at a sample, moving. */
        warp({ at = 0, lateral = 0, kmh = 0, turn = 0, view } = {}) {
          const p = pointAt(at * DS, lateral);
          Object.assign(car, { x: p.x, z: p.z, y: p.y, heading: p.angle + turn, hint: p.index, lastS: at * DS, progress: at * DS });
          const f = [-Math.sin(p.angle), -Math.cos(p.angle)];
          car.vx = (f[0] * kmh) / 3.6;
          car.vz = (f[1] * kmh) / 3.6;
          if (view) viewIndex = VIEWS.indexOf(view);
          camPos.set(0, 0, 0);
          // Bring the others along, just ahead.
          ais.forEach((ai, i) => {
            ai.s = (at * DS + 14 + i * 11) % LENGTH;
            ai.progress = at * DS + 14 + i * 11;
            ai.lateral = ai.lane = i % 2 ? 3 : -3;
            ai.prevLateral = null;
            ai.v = kmh / 3.6;
          });
        },
      };
    }

    return () => {
      if (window.__apexCircuit) delete window.__apexCircuit;
      observer.disconnect();
      if (audio) audio.ctx.close().catch(() => {});
      dropWorld();
      for (const item of disposables) item.dispose && item.dispose();
      ink.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  },
});
