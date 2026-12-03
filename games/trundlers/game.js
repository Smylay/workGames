// Trundlers: little blobs pour out of a hatch and walk blindly forward. Give some of them jobs
// (climb, glide, dig, tunnel, bridge, stop or pop) so that enough of them reach the exit.
WorkGames.registerGame('trundlers', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/trundlers/style.css');

    // ================================================================ tuning (world pixels, 30 ticks a second)
    const TICK = 1 / 30;
    const VIEW_H = 540;
    const BODY = 16; // walker height
    const STEP_UP = 6; // tallest step a walker climbs without help
    const STEP_DOWN = 4; // deeper than this and it falls
    const FALL_SPEED = 3;
    const GLIDE_SPEED = 1;
    const SAFE_FALL = 84; // longer falls splat (unless gliding)
    const POP_TICKS = 90; // popper countdown (3 s)
    const POP_RADIUS = 22;
    const BRICKS = 12;
    const BRICK_TICKS = 6;
    const EMPTY = 0;
    const EARTH = 1;
    const STEEL = 2;
    const BRICK = 3;

    const SKILLS = [
      { id: 'climber', name: 'Climber', info: 'Climbs any wall it meets (permanent).' },
      { id: 'glider', name: 'Glider', info: 'Glides down safely from any height (permanent).' },
      { id: 'popper', name: 'Popper', info: 'Pops after 3 seconds, blasting a hole. It doesn’t survive.' },
      { id: 'stopper', name: 'Stopper', info: 'Stands still and turns the others around.' },
      { id: 'bridger', name: 'Bridger', info: 'Builds a 12-brick staircase up and forward.' },
      { id: 'tunneler', name: 'Tunneler', info: 'Digs straight ahead through earth.' },
      { id: 'digger', name: 'Digger', info: 'Digs straight down through earth.' },
    ];
    const skill = (id) => SKILLS.find((s) => s.id === id);

    // Shapes: ['rect', x, y, w, h] earth · ['steel', x, y, w, h] · ['poly', [[x, y], ...]] earth.
    // water: [x, y, w, h]. Walkers stand on the top row of a shape (its y).
    const LEVELS = [
      {
        name: 'Off We Go',
        width: 1200,
        spawn: [120, 360],
        exit: [1080, 400],
        count: 10,
        need: 7,
        interval: 2.5,
        time: 120,
        skills: {},
        shapes: [['rect', 40, 400, 1120, 140], ['poly', [[300, 400], [420, 345], [560, 345], [680, 400]]], ['rect', 40, 300, 16, 100], ['rect', 1144, 300, 16, 100]],
        tip: 'Trundlers walk on their own. This time, just watch them go home.',
      },
      {
        name: 'Dig Deep',
        width: 1000,
        spawn: [200, 220],
        exit: [700, 335],
        count: 10,
        need: 8,
        interval: 2.5,
        time: 150,
        skills: { digger: 2 },
        shapes: [['rect', 100, 260, 700, 30], ['steel', 84, 160, 16, 130], ['steel', 800, 160, 16, 130], ['rect', 40, 335, 920, 205], ['rect', 40, 285, 16, 50], ['rect', 944, 285, 16, 50]],
        tip: 'They’re trapped on a ledge. Pick Digger (key 7), then click a trundler.',
      },
      {
        name: 'Mind the Gap',
        width: 1100,
        spawn: [110, 340],
        exit: [980, 380],
        count: 10,
        need: 8,
        interval: 3,
        time: 150,
        skills: { bridger: 3 },
        shapes: [['rect', 40, 380, 480, 160], ['rect', 560, 380, 500, 160], ['rect', 40, 300, 16, 80], ['rect', 1044, 300, 16, 80]],
        water: [[520, 470, 40, 70]],
        tip: 'Bridgers build a staircase. Start one right at the edge of the gap.',
      },
      {
        name: 'Through the Wall',
        width: 1100,
        spawn: [110, 340],
        exit: [980, 380],
        count: 10,
        need: 9,
        interval: 2.5,
        time: 150,
        skills: { tunneler: 2 },
        shapes: [['rect', 40, 380, 1020, 160], ['rect', 560, 180, 60, 200], ['rect', 40, 300, 16, 80], ['rect', 1044, 300, 16, 80]],
        tip: 'A Tunneler digs straight ahead. Give the job when one reaches the wall.',
      },
      {
        name: 'Up and Over',
        width: 1100,
        spawn: [120, 360],
        exit: [980, 470],
        count: 8,
        need: 5,
        interval: 3,
        time: 180,
        skills: { climber: 6, glider: 6 },
        shapes: [['rect', 40, 400, 500, 140], ['steel', 540, 150, 40, 390], ['rect', 580, 470, 480, 70], ['rect', 40, 320, 16, 80], ['rect', 1044, 400, 16, 70]],
        tip: 'Climb the wall, then glide down the far side. Each trundler needs both. Press N to pop the leftovers.',
      },
      {
        name: 'Hold the Line',
        width: 1100,
        spawn: [300, 260],
        exit: [120, 375],
        count: 12,
        need: 9,
        interval: 2.5,
        time: 180,
        skills: { stopper: 2, digger: 2 },
        shapes: [['rect', 40, 300, 800, 30], ['rect', 40, 200, 16, 100], ['rect', 40, 375, 700, 165], ['rect', 720, 335, 20, 40], ['rect', 40, 335, 16, 40]],
        water: [[740, 470, 360, 70]],
        tip: 'Stop them walking into the water, then dig down to the exit below.',
      },
      {
        name: 'Rock Bottom',
        width: 1000,
        spawn: [200, 220],
        exit: [700, 330],
        count: 10,
        need: 8,
        interval: 2.5,
        time: 150,
        skills: { popper: 2 },
        shapes: [['rect', 100, 260, 700, 10], ['steel', 84, 150, 16, 120], ['steel', 800, 150, 16, 120], ['rect', 40, 330, 920, 210], ['rect', 40, 270, 16, 60], ['rect', 944, 270, 16, 60]],
        tip: 'No diggers this time. A popper blasts a hole wherever it is after 3 seconds.',
      },
      {
        name: 'Grand Tour',
        width: 1600,
        spawn: [110, 260],
        exit: [1450, 380],
        count: 20,
        need: 15,
        interval: 2.5,
        time: 300,
        skills: { bridger: 2, tunneler: 2, digger: 2, stopper: 1 },
        shapes: [
          ['rect', 40, 300, 460, 240],
          ['rect', 40, 220, 16, 80],
          ['rect', 540, 300, 310, 240],
          ['rect', 780, 120, 50, 180],
          ['rect', 850, 300, 250, 22],
          ['steel', 1084, 220, 16, 80],
          ['rect', 850, 380, 710, 160],
          ['rect', 1544, 300, 16, 80],
        ],
        water: [[500, 470, 40, 70]],
        tip: 'Bridge the gap, tunnel through the wall, then dig down to the exit.',
      },
    ];

    // ================================================================ DOM
    const view = kit.viewport(root, signal, { width: 960, height: VIEW_H, background: '#0d1117', fit: 'height', insetBottom: 76 });
    const g = view.ctx;
    const hud = kit.hud(root, [
      { id: 'out', label: 'Out', value: '0' },
      { id: 'home', label: 'Home', value: '0' },
      { id: 'need', label: 'Need', value: '0' },
      { id: 'time', label: 'Time', value: '0:00' },
    ]);
    const overlay = kit.overlay(root);
    const skillBtns = SKILLS.map((s, i) =>
      h(
        'button',
        { class: 'tr-skill', type: 'button', title: `${s.name} (${i + 1}): ${s.info}`, onclick: () => selectSkill(s.id) },
        h('span', { class: `tr-skill__icon tr-skill__icon--${s.id}` }),
        h('span', { class: 'tr-skill__name' }, s.name),
        h('b', { class: 'tr-skill__count' }, '0'),
        h('small', { class: 'tr-skill__key' }, String(i + 1)),
      ),
    );
    const rateEl = h('b', { class: 'tr-rate__value' });
    const pauseBtn = h('button', { class: 'tr-ctrl', type: 'button', title: 'Pause (P or Space)', onclick: () => togglePause() }, 'Pause');
    const fastBtn = h('button', { class: 'tr-ctrl', type: 'button', title: 'Fast forward (F)', onclick: () => toggleFast() }, '▶▶');
    const nukeBtn = h('button', { class: 'tr-ctrl tr-ctrl--danger', type: 'button', title: 'Pop everyone to end the level (N twice)', onclick: () => nuke() }, 'Pop all');
    const bar = h(
      'div',
      { class: 'tr-bar' },
      h('div', { class: 'tr-skills' }, skillBtns),
      h(
        'div',
        { class: 'tr-ctrls' },
        h(
          'div',
          { class: 'tr-rate', title: 'How quickly trundlers come out (− / +)' },
          h('button', { class: 'tr-ctrl', type: 'button', onclick: () => changeRate(-1) }, '−'),
          h('span', {}, 'Rate ', rateEl),
          h('button', { class: 'tr-ctrl', type: 'button', onclick: () => changeRate(1) }, '+'),
        ),
        pauseBtn,
        fastBtn,
        nukeBtn,
        h('button', { class: 'tr-ctrl', type: 'button', title: 'Restart the level (R)', onclick: () => startLevel(levelIndex) }, 'Restart'),
      ),
    );
    root.append(bar);
    bar.addEventListener('mousedown', (e) => e.target.closest('button') && e.preventDefault());

    // ================================================================ level state
    let levelIndex = 0;
    let L = null;
    let W = 0;
    let mask = null;
    let terrainCanvas = null;
    let terrainCtx = null;
    let terrainImg = null;
    let dirty = null;
    let walkers = [];
    let counts = {};
    let state = 'menu'; // menu | playing | paused | over
    let fast = false;
    let ticks = 0;
    let timeLeft = 0;
    let spawned = 0;
    let spawnTimer = 0;
    let rate = 0; // 0..max; each step shortens the release interval
    let saved = 0;
    let nextId = 0;
    let nuking = false;
    let nukeArmed = 0;
    let selected = 'digger';
    let hovered = null;
    let camX = 0;
    let effects = [];
    let progress = storage.get('progress', { unlocked: 1, best: {} });

    const solidAt = (x, y) => x >= 0 && x < W && y >= 0 && y < VIEW_H && mask[y * W + x] !== EMPTY;
    const kindAt = (x, y) => (x >= 0 && x < W && y >= 0 && y < VIEW_H ? mask[y * W + x] : EMPTY);
    const interval = () => Math.max(0.6, L.interval - rate * 0.25);

    // ---------------------------------------------------------------- terrain
    function hash(x, y) {
      let n = (x * 374761393 + y * 668265263) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function paint(x, y, kind) {
      const i = (y * W + x) * 4;
      const d = terrainImg.data;
      if (kind === EMPTY) {
        d[i + 3] = 0;
      } else {
        const n = hash(x, y);
        let c;
        if (kind === EARTH) {
          const top = !solidAt(x, y - 1) || !solidAt(x, y - 2) || !solidAt(x, y - 3);
          c = top ? [70 + n * 30, 150 + n * 40, 60 + n * 20] : n < 0.08 ? [120, 92, 60] : [140 + n * 30, 98 + n * 22, 58 + n * 14];
        } else if (kind === STEEL) {
          const rivet = x % 16 === 4 && y % 16 === 4;
          c = rivet ? [210, 215, 225] : [110 + n * 20 + (x % 16 === 0 || y % 16 === 0 ? -30 : 0), 118 + n * 20, 132 + n * 20];
        } else c = (x >> 2) % 2 ? [214, 176, 112] : [196, 156, 96];
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = 255;
      }
      if (!dirty) dirty = [x, y, x, y];
      else {
        dirty[0] = Math.min(dirty[0], x);
        dirty[1] = Math.min(dirty[1], y);
        dirty[2] = Math.max(dirty[2], x);
        dirty[3] = Math.max(dirty[3], y);
      }
    }

    function set(x, y, kind) {
      if (x < 0 || x >= W || y < 0 || y >= VIEW_H) return;
      mask[y * W + x] = kind;
      paint(x, y, kind);
      // Re-shade the cells just below: they may have become (or stopped being) the surface.
      for (let k = 1; k <= 3; k++) if (y + k < VIEW_H && mask[(y + k) * W + x] === EARTH) paint(x, y + k, EARTH);
    }

    /** Remove earth and bricks (never steel) in a rectangle. Returns true if steel was hit. */
    function carveRect(x0, y0, x1, y1) {
      let steel = false;
      for (let y = Math.max(0, y0); y < Math.min(VIEW_H, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
          const k = mask[y * W + x];
          if (k === STEEL) steel = true;
          else if (k !== EMPTY) set(x, y, EMPTY);
        }
      }
      return steel;
    }

    function carveCircle(cx, cy, r) {
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
          const k = kindAt(x, y);
          if (k === EARTH || k === BRICK) set(x, y, EMPTY);
        }
      }
    }

    function pointInPoly(x, y, pts) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }

    function buildTerrain() {
      W = L.width;
      mask = new Uint8Array(W * VIEW_H);
      for (const sh of L.shapes) {
        if (sh[0] === 'rect' || sh[0] === 'steel') {
          const [, x, y, w, hh] = sh;
          for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) if (xx >= 0 && xx < W && yy >= 0 && yy < VIEW_H) mask[yy * W + xx] = sh[0] === 'steel' ? STEEL : EARTH;
        } else if (sh[0] === 'poly') {
          const pts = sh[1];
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          for (let yy = Math.min(...ys); yy <= Math.max(...ys); yy++) {
            for (let xx = Math.min(...xs); xx <= Math.max(...xs); xx++) if (pointInPoly(xx + 0.5, yy + 0.5, pts)) mask[yy * W + xx] = EARTH;
          }
        }
      }
      terrainCanvas = document.createElement('canvas');
      terrainCanvas.width = W;
      terrainCanvas.height = VIEW_H;
      terrainCtx = terrainCanvas.getContext('2d');
      terrainImg = terrainCtx.createImageData(W, VIEW_H);
      for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) paint(x, y, mask[y * W + x]);
      dirty = [0, 0, W - 1, VIEW_H - 1];
    }

    function flushTerrain() {
      if (!dirty) return;
      const [x0, y0, x1, y1] = dirty;
      terrainCtx.putImageData(terrainImg, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      dirty = null;
    }

    // ================================================================ walkers
    function spawnWalker() {
      walkers.push({ id: nextId++, x: L.spawn[0], y: L.spawn[1], dir: 1, state: 'falling', fall: 0, climber: false, glider: false, pop: -1, bricks: 0, t: 0, anim: Math.random() * 10 });
      spawned += 1;
    }

    const alive = (w) => !['exiting', 'splat', 'drowned', 'popped', 'gone'].includes(w.state);
    const onGround = (w) => solidAt(w.x, w.y);

    function walk(w) {
      // Stoppers turn walkers around.
      for (const s of walkers) {
        if (s === w || s.state !== 'stopper' || Math.abs(s.y - w.y) > 12) continue;
        const ahead = (s.x - w.x) * w.dir;
        if (ahead > 0 && ahead <= 7) {
          w.dir = -w.dir;
          return;
        }
      }
      const nx = w.x + w.dir;
      if (nx < 0 || nx >= W) {
        w.dir = -w.dir;
        return;
      }
      let up = 0;
      while (up <= STEP_UP && solidAt(nx, w.y - 1 - up)) up++;
      if (up > STEP_UP) {
        if (w.climber) {
          w.state = 'climbing';
          return;
        }
        w.dir = -w.dir;
        return;
      }
      w.x = nx;
      w.y -= up;
      if (up === 0) {
        let down = 0;
        while (down <= STEP_DOWN && !solidAt(nx, w.y + down)) down++;
        if (down > STEP_DOWN) {
          w.state = 'falling';
          w.fall = 0;
        } else w.y += down;
      }
    }

    function fall(w) {
      const speed = w.glider && w.fall > 20 ? GLIDE_SPEED : FALL_SPEED;
      for (let k = 0; k < speed; k++) {
        if (solidAt(w.x, w.y)) {
          if (w.fall > SAFE_FALL && !w.glider) {
            w.state = 'splat';
            w.t = 0;
            burst(w.x, w.y - 4, '#ff9f43', 14);
          } else w.state = 'walking';
          return;
        }
        w.y += 1;
        w.fall += 1;
      }
    }

    function climb(w) {
      if (solidAt(w.x, w.y - BODY - 1)) {
        // Hit an overhang: let go and fall back.
        w.dir = -w.dir;
        w.state = 'falling';
        w.fall = 0;
        return;
      }
      w.y -= 1;
      if (!solidAt(w.x + w.dir, w.y - 1)) {
        w.x += w.dir;
        w.state = onGround(w) ? 'walking' : 'falling';
        w.fall = 0;
      }
    }

    function bridge(w) {
      w.t += 1;
      if (w.t % BRICK_TICKS) return;
      // Something in the way of the next step? Stop and turn around.
      if (solidAt(w.x + w.dir * 5, w.y - 3) || solidAt(w.x + w.dir * 4, w.y - BODY - 2)) {
        w.state = 'walking';
        w.dir = -w.dir;
        return;
      }
      for (let k = 0; k < 8; k++) {
        const x = w.x + w.dir * k;
        for (const y of [w.y - 2, w.y - 1]) if (kindAt(x, y) === EMPTY) set(x, y, BRICK);
      }
      w.x += w.dir * 4;
      w.y -= 2;
      w.bricks -= 1;
      if (w.bricks <= 0) w.state = 'walking';
    }

    function tunnel(w) {
      w.t += 1;
      const x0 = w.dir > 0 ? w.x + 2 : w.x - 10;
      const steel = carveRect(x0, w.y - BODY, x0 + 8, w.y);
      if (steel) {
        w.state = 'walking';
        w.dir = -w.dir;
        return;
      }
      if (w.t % 2 === 0) {
        const nx = w.x + w.dir;
        if (!solidAt(nx, w.y - 1)) w.x = nx;
      }
      if (!onGround(w)) {
        w.state = 'falling';
        w.fall = 0;
        return;
      }
      // Nothing left to dig in front: walk on.
      let left = 0;
      for (let dx = 2; dx < 18; dx++) for (let dy = 1; dy < BODY; dy += 3) if (solidAt(w.x + w.dir * dx, w.y - dy)) left++;
      if (!left) w.state = 'walking';
    }

    function dig(w) {
      w.t += 1;
      if (w.t % 2) return;
      for (let x = w.x - 5; x <= w.x + 5; x++) {
        if (kindAt(x, w.y) === STEEL) {
          w.state = 'walking';
          return;
        }
      }
      carveRect(w.x - 5, w.y, w.x + 6, w.y + 1);
      w.y += 1;
      let below = false;
      for (let x = w.x - 5; x <= w.x + 5 && !below; x++) below = solidAt(x, w.y);
      if (!below) {
        w.state = 'falling';
        w.fall = 0;
      }
    }

    function updateWalker(w) {
      w.anim += 0.25;
      if (w.pop >= 0 && alive(w)) {
        w.pop -= 1;
        if (w.pop < 0) {
          carveCircle(w.x, w.y - 6, POP_RADIUS);
          w.state = 'popped';
          w.t = 0;
          burst(w.x, w.y - 8, '#ffd166', 24);
          burst(w.x, w.y - 8, '#ff6b35', 16);
          return;
        }
      }
      switch (w.state) {
        case 'walking':
          if (!onGround(w)) {
            w.state = 'falling';
            w.fall = 0;
          } else walk(w);
          break;
        case 'falling':
          fall(w);
          break;
        case 'climbing':
          climb(w);
          break;
        case 'stopper':
          if (!onGround(w)) {
            w.state = 'falling';
            w.fall = 0;
          }
          break;
        case 'bridging':
          bridge(w);
          break;
        case 'tunneling':
          tunnel(w);
          break;
        case 'digging':
          dig(w);
          break;
        default:
          w.t += 1;
          if (w.t > (w.state === 'exiting' ? 14 : 24)) {
            if (w.state === 'exiting') saved += 1;
            w.state = 'gone';
          }
          return;
      }
      // Hazards and the exit.
      if (w.y >= VIEW_H - 1) {
        w.state = 'drowned';
        w.t = 0;
        return;
      }
      for (const [x, y, ww, hh] of L.water || []) {
        if (w.x >= x && w.x < x + ww && w.y > y + 4 && w.y < y + hh + 40) {
          w.state = 'drowned';
          w.t = 0;
          burst(w.x, y + 4, '#4dabf7', 12);
          return;
        }
      }
      const [ex, ey] = L.exit;
      if ((w.state === 'walking' || w.state === 'falling') && Math.abs(w.x - ex) <= 6 && w.y >= ey - 14 && w.y <= ey + 2) {
        w.state = 'exiting';
        w.t = 0;
      }
    }

    // ================================================================ skills
    function canTake(w, id) {
      if (!alive(w)) return false;
      if (id === 'climber') return !w.climber;
      if (id === 'glider') return !w.glider;
      if (id === 'popper') return w.pop < 0;
      if (w.state === 'stopper') return false;
      return ['walking', 'bridging', 'tunneling', 'digging'].includes(w.state) && onGround(w);
    }

    function assign(w, id) {
      if (!w || !counts[id] || !canTake(w, id)) return false;
      counts[id] -= 1;
      if (id === 'climber') w.climber = true;
      else if (id === 'glider') w.glider = true;
      else if (id === 'popper') w.pop = POP_TICKS;
      else {
        w.state = { stopper: 'stopper', bridger: 'bridging', tunneler: 'tunneling', digger: 'digging' }[id];
        w.t = 0;
        if (id === 'bridger') w.bricks = BRICKS;
      }
      renderBar();
      return true;
    }

    function selectSkill(id) {
      selected = id;
      renderBar();
    }

    function changeRate(d) {
      rate = Math.max(0, Math.min(8, rate + d));
      renderBar();
    }

    function nuke() {
      if (state !== 'playing' && state !== 'paused') return;
      if (nukeArmed <= 0) {
        nukeArmed = 2;
        nukeBtn.textContent = 'Sure?';
        return;
      }
      nuking = true;
      nukeArmed = 0;
      let k = 0;
      for (const w of walkers) if (alive(w) && w.pop < 0) w.pop = 8 + 3 * k++;
      renderBar();
    }

    // ================================================================ loop
    function tick() {
      if (state !== 'playing') return;
      ticks += 1;
      timeLeft = Math.max(0, L.time - ticks * TICK);
      if (!nuking && spawned < L.count) {
        spawnTimer -= TICK;
        if (spawnTimer <= 0) {
          spawnWalker();
          spawnTimer = interval();
        }
      }
      for (const w of walkers) updateWalker(w);
      walkers = walkers.filter((w) => w.state !== 'gone');
      for (const e of effects) {
        e.x += e.vx * TICK;
        e.y += e.vy * TICK;
        e.vy += 400 * TICK;
        e.life -= TICK;
      }
      effects = effects.filter((e) => e.life > 0);
      const remaining = walkers.length;
      if ((spawned >= L.count || nuking) && remaining === 0) finish();
      else if (timeLeft <= 0) finish();
    }

    function burst(x, y, color, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 40 + Math.random() * 120;
        effects.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.4 + Math.random() * 0.5, color });
      }
    }

    function finish() {
      state = 'over';
      const win = saved >= L.need;
      const best = Math.max(progress.best[levelIndex] || 0, saved);
      progress.best[levelIndex] = best;
      if (win) progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, levelIndex + 2));
      storage.set('progress', progress);
      const last = levelIndex === LEVELS.length - 1;
      overlay.show({
        kicker: win ? (last ? 'Every level cleared!' : 'Level complete') : 'Not enough made it',
        title: `${saved} of ${L.count} home`,
        text: win ? `You needed ${L.need}.` : `You needed ${L.need}. Try a different plan.`,
        stats: [
          ['Needed', String(L.need)],
          ['Best', String(best)],
          ['Time', kit.formatTime(ticks * TICK)],
        ],
        buttons: [
          ...(win && !last ? [{ label: 'Next level', primary: true, onClick: () => showIntro(levelIndex + 1) }] : []),
          { label: 'Retry', primary: !win || last, onClick: () => startLevel(levelIndex) },
          { label: 'Levels', onClick: showLevels },
        ],
      });
    }

    // ================================================================ screens
    function loadLevel(i) {
      levelIndex = i;
      L = LEVELS[i];
      buildTerrain();
      walkers = [];
      effects = [];
      counts = Object.fromEntries(SKILLS.map((s) => [s.id, L.skills[s.id] || 0]));
      selected = SKILLS.find((s) => counts[s.id]) ? SKILLS.find((s) => counts[s.id]).id : 'digger';
      ticks = 0;
      timeLeft = L.time;
      spawned = 0;
      spawnTimer = 1;
      rate = 0;
      saved = 0;
      nextId = 0;
      nuking = false;
      nukeArmed = 0;
      camX = Math.max(0, Math.min(W - view.width, L.spawn[0] - view.width * 0.3));
      renderBar();
    }

    function startLevel(i) {
      loadLevel(i);
      overlay.hide();
      state = 'playing';
      fast = false;
      renderBar();
    }

    function showIntro(i) {
      loadLevel(i);
      state = 'menu';
      const tools = SKILLS.filter((s) => counts[s.id]).map((s) => `${counts[s.id]} × ${s.name}`);
      overlay.show({
        kicker: `Level ${i + 1} of ${LEVELS.length}`,
        title: L.name,
        text: L.tip,
        stats: [
          ['Trundlers', String(L.count)],
          ['Save', String(L.need)],
          ['Time', kit.formatTime(L.time)],
        ],
        content: h('p', { class: 'tr-tools' }, tools.length ? `Jobs: ${tools.join(' · ')}` : 'No jobs needed.'),
        buttons: [
          { label: 'Go!', primary: true, onClick: () => startLevel(i) },
          { label: 'Levels', onClick: showLevels },
        ],
      });
    }

    function showLevels() {
      state = 'menu';
      const grid = h(
        'div',
        { class: 'tr-levels' },
        LEVELS.map((lv, i) => {
          const open = i < progress.unlocked;
          const best = progress.best[i];
          return h(
            'button',
            { class: 'tr-level', type: 'button', disabled: !open, onclick: () => showIntro(i) },
            h('span', { class: 'tr-level__num' }, i + 1),
            h('span', { class: 'tr-level__name' }, lv.name),
            h('span', { class: 'tr-level__best' }, open ? (best != null ? `Best ${best}/${lv.count}` : `Save ${lv.need}/${lv.count}`) : 'Locked'),
          );
        }),
      );
      overlay.show({
        title: 'Trundlers',
        text: 'Trundlers walk straight ahead and turn at walls. Pick a job, then click a trundler to give it that job. Get enough of them to the exit.',
        content: grid,
        buttons: [
          { label: `Play level ${Math.min(progress.unlocked, LEVELS.length)}`, primary: true, onClick: () => showIntro(Math.min(progress.unlocked, LEVELS.length) - 1) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function togglePause() {
      if (state === 'playing') state = 'paused';
      else if (state === 'paused') state = 'playing';
      renderBar();
    }

    function toggleFast() {
      fast = !fast;
      renderBar();
    }

    function renderBar() {
      SKILLS.forEach((s, i) => {
        const btn = skillBtns[i];
        btn.classList.toggle('is-selected', selected === s.id);
        btn.disabled = !counts[s.id];
        btn.querySelector('.tr-skill__count').textContent = counts[s.id] || '0';
      });
      rateEl.textContent = String(rate + 1);
      pauseBtn.textContent = state === 'paused' ? 'Resume' : 'Pause';
      pauseBtn.classList.toggle('is-on', state === 'paused');
      fastBtn.classList.toggle('is-on', fast);
      if (nukeArmed <= 0) nukeBtn.textContent = 'Pop all';
    }

    function updateHud() {
      if (!L) return;
      hud.set('out', walkers.filter(alive).length);
      hud.set('home', saved);
      hud.set('need', L.need);
      hud.set('time', kit.formatTime(timeLeft));
    }

    // ================================================================ input
    const keys = kit.keyboard(signal, (event) => {
      const k = event.code;
      if (k === 'Escape') {
        if (state === 'playing' || state === 'paused') pauseMenu();
        return;
      }
      if (overlay.visible) return;
      const n = Number(event.key);
      if (n >= 1 && n <= SKILLS.length) selectSkill(SKILLS[n - 1].id);
      else if (k === 'KeyP' || k === 'Space') togglePause();
      else if (k === 'KeyF') toggleFast();
      else if (k === 'KeyN') nuke();
      else if (k === 'KeyR') startLevel(levelIndex);
      else if (k === 'Equal' || k === 'NumpadAdd') changeRate(1);
      else if (k === 'Minus' || k === 'NumpadSubtract') changeRate(-1);
    });
    kit.onHide(signal, () => state === 'playing' && ((state = 'paused'), renderBar()));

    function pauseMenu() {
      const was = state;
      state = 'paused';
      renderBar();
      overlay.show({
        title: 'Paused',
        buttons: [
          { label: 'Resume', primary: true, onClick: () => ((state = was === 'paused' ? 'paused' : 'playing'), overlay.hide(), renderBar()) },
          { label: 'Restart level', onClick: () => startLevel(levelIndex) },
          { label: 'Levels', onClick: showLevels },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    const MINI = { w: 220, h: 0 };
    function miniRect() {
      MINI.h = Math.round((MINI.w * VIEW_H) / W);
      return { x: view.width - MINI.w - 10, y: VIEW_H - MINI.h - 10, w: MINI.w, h: MINI.h };
    }

    function pointerWorld(e) {
      const p = view.toWorld(e.clientX, e.clientY);
      return { sx: p.x, sy: p.y, x: p.x + camX, y: p.y };
    }

    function pickWalker(x, y) {
      let best = null;
      let bestD = Infinity;
      for (const w of walkers) {
        if (!alive(w)) continue;
        if (Math.abs(w.x - x) > 9 || y < w.y - BODY - 6 || y > w.y + 4) continue;
        // Prefer one that can take the chosen job, then the nearest.
        const d = Math.abs(w.x - x) + Math.abs(w.y - 8 - y) * 0.5 - (canTake(w, selected) ? 100 : 0);
        if (d < bestD) {
          bestD = d;
          best = w;
        }
      }
      return best;
    }

    let dragMini = false;
    view.canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!L || overlay.visible) return;
        const p = pointerWorld(e);
        const m = miniRect();
        if (p.sx >= m.x && p.sx <= m.x + m.w && p.sy >= m.y && p.sy <= m.y + m.h) {
          dragMini = true;
          view.canvas.setPointerCapture(e.pointerId);
          camX = Math.max(0, Math.min(W - view.width, ((p.sx - m.x) / m.w) * W - view.width / 2));
          return;
        }
        const w = pickWalker(p.x, p.y);
        if (w && (state === 'playing' || state === 'paused')) assign(w, selected);
      },
      { signal },
    );
    view.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!L) return;
        const p = pointerWorld(e);
        if (dragMini) {
          const m = miniRect();
          camX = Math.max(0, Math.min(W - view.width, ((p.sx - m.x) / m.w) * W - view.width / 2));
          return;
        }
        hovered = pickWalker(p.x, p.y);
        edgeScroll = p.sx < 40 ? -1 : p.sx > view.width - 40 && p.sy < VIEW_H - MINI.h - 20 ? 1 : 0;
      },
      { signal },
    );
    view.canvas.addEventListener('pointerup', () => (dragMini = false), { signal });
    view.canvas.addEventListener('pointerleave', () => ((hovered = null), (edgeScroll = 0)), { signal });
    let edgeScroll = 0;

    // ================================================================ drawing
    function drawWalker(w) {
      const x = w.x;
      const y = w.y;
      const t = w.anim;
      g.save();
      g.translate(x, y);
      if (w.state === 'exiting') {
        const k = 1 - w.t / 14;
        g.globalAlpha = k;
        g.translate(0, -w.t * 0.6);
      }
      if (w.state === 'splat') {
        g.fillStyle = '#ff9f43';
        g.beginPath();
        g.ellipse(0, -2, 8, 2.5, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
        return;
      }
      if (w.state === 'drowned' || w.state === 'popped') {
        g.restore();
        return;
      }
      const flip = w.dir;
      g.scale(flip, 1);
      const walking = w.state === 'walking';
      const step = walking ? Math.sin(t * 2) * 2 : 0;
      // Feet.
      g.fillStyle = '#7a3b12';
      g.fillRect(-4 + step, -3, 3, 3);
      g.fillRect(1 - step, -3, 3, 3);
      // Body.
      const bodyY = w.state === 'digging' ? -9 + Math.abs(Math.sin(t * 3)) : -9;
      g.fillStyle = w.state === 'stopper' ? '#ff6b6b' : '#ff922b';
      g.beginPath();
      g.ellipse(0, bodyY, 6, 7, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffc078';
      g.beginPath();
      g.ellipse(1, bodyY - 2, 3, 3, 0, 0, Math.PI * 2);
      g.fill();
      // Eye.
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(2.5, bodyY - 2, 2.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.beginPath();
      g.arc(3.3, bodyY - 2, 1.1, 0, Math.PI * 2);
      g.fill();
      // Leaf sprout (a glider's leaf is open wide).
      g.fillStyle = '#51cf66';
      if (w.glider && w.state === 'falling' && w.fall > 20) {
        g.beginPath();
        g.ellipse(0, bodyY - 14, 12, 4, 0, Math.PI, 0);
        g.fill();
        g.strokeStyle = '#2b8a3e';
        g.beginPath();
        g.moveTo(0, bodyY - 6);
        g.lineTo(0, bodyY - 14);
        g.stroke();
      } else {
        g.beginPath();
        g.ellipse(-1, bodyY - 8, 2, 4, -0.5, 0, Math.PI * 2);
        g.fill();
      }
      // Job props.
      if (w.state === 'stopper') {
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-8, bodyY - 1);
        g.lineTo(-11, bodyY - 5);
        g.moveTo(8, bodyY - 1);
        g.lineTo(11, bodyY - 5);
        g.stroke();
      } else if (w.state === 'tunneling' || w.state === 'digging') {
        g.strokeStyle = '#ced4da';
        g.lineWidth = 2;
        const a = Math.sin(t * 4) * 0.8;
        g.beginPath();
        g.moveTo(3, bodyY);
        g.lineTo(3 + Math.cos(a) * 8, bodyY + Math.sin(a) * 8 + (w.state === 'digging' ? 4 : 0));
        g.stroke();
      } else if (w.state === 'bridging') {
        g.fillStyle = '#d6b070';
        g.fillRect(4, bodyY + 1, 5, 3);
      } else if (w.state === 'climbing') {
        g.fillStyle = '#ffc078';
        g.fillRect(5, bodyY - 5 + Math.sin(t * 3) * 2, 3, 3);
      }
      g.restore();
      // Badges for permanent skills and the popper countdown.
      if (w.climber || w.glider) {
        g.fillStyle = w.climber ? '#74c0fc' : '#51cf66';
        g.fillRect(x - 5, y + 2, 4, 2);
        if (w.climber && w.glider) {
          g.fillStyle = '#51cf66';
          g.fillRect(x + 1, y + 2, 4, 2);
        }
      }
      if (w.pop >= 0) {
        g.fillStyle = '#fff';
        g.font = '900 11px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(String(Math.ceil(w.pop / 30)), x, y - 26);
      }
    }

    function drawBackground() {
      const sky = g.createLinearGradient(0, 0, 0, VIEW_H);
      sky.addColorStop(0, '#1b2440');
      sky.addColorStop(1, '#3c2f4f');
      g.fillStyle = sky;
      g.fillRect(0, 0, view.width, VIEW_H);
      g.fillStyle = 'rgba(255,255,255,0.04)';
      for (let i = 0; i < 12; i++) {
        const x = ((i * 233 - camX * 0.3) % (view.width + 300)) - 150;
        g.beginPath();
        g.arc(x, 120 + (i % 3) * 70, 60 + (i % 4) * 20, 0, Math.PI * 2);
        g.fill();
      }
    }

    function drawLevel() {
      // Water.
      for (const [x, y, ww, hh] of L.water || []) {
        g.fillStyle = 'rgba(56, 132, 230, 0.85)';
        g.beginPath();
        g.moveTo(x, y + hh);
        for (let xx = x; xx <= x + ww; xx += 6) g.lineTo(xx, y + Math.sin(xx / 9 + ticks / 6) * 2);
        g.lineTo(x + ww, y + hh);
        g.closePath();
        g.fill();
      }
      flushTerrain();
      g.drawImage(terrainCanvas, 0, 0);
      // Hatch.
      const [sx, sy] = L.spawn;
      g.fillStyle = '#5c3d2e';
      g.fillRect(sx - 18, sy - 34, 36, 14);
      g.fillStyle = '#2b1b14';
      g.fillRect(sx - 12, sy - 22, 24, 4);
      // Exit: a little burrow door with a glow.
      const [ex, ey] = L.exit;
      const glow = g.createRadialGradient(ex, ey - 14, 2, ex, ey - 14, 30);
      glow.addColorStop(0, 'rgba(255, 220, 120, 0.5)');
      glow.addColorStop(1, 'rgba(255, 220, 120, 0)');
      g.fillStyle = glow;
      g.fillRect(ex - 30, ey - 44, 60, 50);
      g.fillStyle = '#6d4c2f';
      g.beginPath();
      g.moveTo(ex - 14, ey);
      g.lineTo(ex - 14, ey - 18);
      g.arc(ex, ey - 18, 14, Math.PI, 0);
      g.lineTo(ex + 14, ey);
      g.closePath();
      g.fill();
      g.fillStyle = '#1a120c';
      g.beginPath();
      g.moveTo(ex - 9, ey);
      g.lineTo(ex - 9, ey - 17);
      g.arc(ex, ey - 17, 9, Math.PI, 0);
      g.lineTo(ex + 9, ey);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffd43b';
      g.font = '900 10px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText('HOME', ex, ey - 36);
      for (const w of walkers) drawWalker(w);
      for (const e of effects) {
        g.globalAlpha = Math.min(1, e.life * 2);
        g.fillStyle = e.color;
        g.fillRect(e.x - 1.5, e.y - 1.5, 3, 3);
      }
      g.globalAlpha = 1;
      // Cursor box on the trundler under the mouse.
      if (hovered && alive(hovered)) {
        const ok = canTake(hovered, selected) && counts[selected];
        g.strokeStyle = ok ? '#ffffff' : 'rgba(255,255,255,0.35)';
        g.lineWidth = 1.5;
        g.strokeRect(hovered.x - 9, hovered.y - BODY - 6, 18, BODY + 8);
      }
    }

    function drawMinimap() {
      const m = miniRect();
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4);
      g.drawImage(terrainCanvas, m.x, m.y, m.w, m.h);
      const k = m.w / W;
      g.fillStyle = '#ffd43b';
      for (const w of walkers) if (alive(w)) g.fillRect(m.x + w.x * k - 1, m.y + w.y * k - 2, 2, 2);
      g.strokeStyle = '#fff';
      g.lineWidth = 1;
      g.strokeRect(m.x + camX * k, m.y, view.width * k, m.h);
    }

    function draw() {
      view.begin();
      g.save();
      g.beginPath();
      g.rect(0, 0, view.width, VIEW_H);
      g.clip();
      drawBackground();
      if (L) {
        g.save();
        g.translate(-Math.round(camX), 0);
        drawLevel();
        g.restore();
        if (W > view.width) drawMinimap();
        if (state === 'paused' && !overlay.visible) {
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.fillRect(0, 0, view.width, 44);
          g.fillStyle = '#fff';
          g.font = '900 20px Arial, sans-serif';
          g.textAlign = 'center';
          g.fillText('Paused — you can still hand out jobs', view.width / 2, 30);
        }
      }
      g.restore();
    }

    let acc = 0;
    let hudTimer = 0;
    kit.loop(signal, (dt) => {
      if (L) {
        const pan = (keys.isDown('ArrowLeft', 'KeyA') ? -1 : 0) + (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) + edgeScroll;
        camX = Math.max(0, Math.min(Math.max(0, W - view.width), camX + pan * 600 * dt));
      }
      acc = Math.min(acc + dt * (fast ? 3 : 1), 0.5);
      while (acc >= TICK) {
        tick();
        acc -= TICK;
      }
      if (nukeArmed > 0 && (nukeArmed -= dt) <= 0) renderBar();
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 0.2;
        updateHud();
      }
      draw();
    }).start();

    showLevels();

    // ================================================================ debug
    if (/[?&]debug\b/.test(location.search)) {
      window.__trundlers = {
        LEVELS,
        get walkers() {
          return walkers;
        },
        get state() {
          return state;
        },
        startLevel,
        tick,
        get camX() {
          return camX;
        },
        /** Where a world point is on screen (client pixels), for tests. */
        toScreen(x, y) {
          const r = view.canvas.getBoundingClientRect();
          return { x: r.left + view.offsetX + (x - camX) * view.scale, y: r.top + view.offsetY + y * view.scale };
        },
        assign: (id, skillId) => assign(walkers.find((w) => w.id === id), skillId),
        /** Play a level headlessly with a script of jobs: [{ id, skill, when: { x, dir, tick } }]. */
        runScript(i, script, { maxSeconds = 400 } = {}) {
          startLevel(i);
          const todo = script.map((s) => ({ ...s }));
          let guard = 0;
          while (state === 'playing' && guard++ < maxSeconds * 30) {
            for (const s of todo) {
              if (s.done) continue;
              const w = walkers.find((x) => x.id === s.id);
              if (!w) continue;
              const c = s.when || {};
              const okX = c.x == null || (c.dir || 1) * (w.x - c.x) >= 0;
              const okDir = c.dir == null || w.dir === c.dir;
              const okT = c.tick == null || ticks >= c.tick;
              if (okX && okDir && okT && assign(w, s.skill)) s.done = true;
            }
            tick();
          }
          return { level: i, saved, need: L.need, count: L.count, won: saved >= L.need, seconds: Math.round(ticks * TICK), unused: script.filter((s, k) => !todo[k].done).map((s) => `${s.id}:${s.skill}`) };
        },
      };
    }

    return () => {
      if (window.__trundlers) delete window.__trundlers;
      storage.set('progress', progress);
    };
  },
});
