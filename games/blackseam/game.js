// Blackseam: a first-person shooter in a haunted deep mine. Fight down through the pits, find the coloured keys, work
// out the secrets and put an end to whatever is breeding at the bottom of the seam.
//
// Everything on screen (walls, monsters, weapons, the status bar) is drawn in code into a 320 x 200 buffer by a small
// software raycaster (render.js) and scaled up crisp. The rules run at 35 tics a second in sim.js / ai.js and can be
// driven without a browser. Open the page with ?debug to get window.__blackseam for tests.
WorkGames.registerGame('blackseam', {
  async mount(root, { game, signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const base = 'games/blackseam/';
    await kit.css(`${base}style.css`);
    await kit.script(`${base}art.js`);
    await kit.script(`${base}sprites.js`);
    await Promise.all(['items', 'weapons', 'levels', 'sim', 'ai', 'render', 'sound'].map((name) => kit.script(`${base}${name}.js`)));
    if (signal.aborted) return null;
    const BS = WorkGames.blackseam;
    const DEBUG = /[?&]debug\b/.test(location.search);

    // ================================================================ set-up
    const TIC = 1 / BS.TICRATE;
    const { R, c } = BS.art;
    const W = 320;
    const VH = 168;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const renderer = BS.makeRenderer();
    const S = BS.sprites.build();
    const audio = BS.makeAudio();
    const MON = BS.ai.MON;
    const LEVELS = BS.levels;

    root.classList.add('bs');
    const view = kit.viewport(root, signal, { width: 320, height: 240, insetTop: 40, padding: 6, background: '#000' });
    const canvas = view.canvas;
    const overlay = kit.overlay(root);

    const settings = Object.assign({ skill: 1, crosshair: true, alwaysRun: false, sens: 1 }, storage.get('settings', null) || {});
    let state = 'menu'; // menu | playing | paused | over | done
    let sim = null;
    let levelIndex = 0;
    let entryCarry = null; // what you walked into the level with, for Retry
    let acc = 0;
    let lastAlpha = 0; // how far between two tics the last playing frame was drawn, so a pause freezes that frame
    let showMap = false;
    let msg = { text: '', lines: [], t: 0 };
    let lockLostAt = -1e9;
    let faceLook = { mode: 'calm', t: 0 };
    let pendingSlot = -1;
    let clock = 0;
    const mouse = { dx: 0, fire: false, use: false };
    const latch = { fire: false, use: false }; // a tap shorter than a tic still counts
    const debug = { cmd: null };

    // ================================================================ levels, progress
    const unlockedLevels = () => clamp(storage.get('unlocked', 1) | 0, 1, LEVELS.length);
    const startKit = (index) => BS.startKit(index);
    function startLevel(index, skill, carry, seed) {
      levelIndex = index;
      settings.skill = skill;
      entryCarry = carry ? { ...carry, ammo: { ...carry.ammo }, maxAmmo: { ...carry.maxAmmo }, owned: carry.owned.slice() } : null;
      sim = BS.makeSim(LEVELS[index], { skill, seed: seed == null ? (Math.random() * 1e9) | 0 : seed, carry });
      prepareWorld();
      acc = 0;
      showMap = false;
      mouse.dx = 0;
      pendingSlot = -1;
      latch.fire = latch.use = false;
      msg = { text: '', lines: [], t: 0 };
      state = 'playing';
      root.classList.add('bs--play');
      overlay.hide();
      if (LEVELS[index].text && LEVELS[index].text.intro) addMsg(LEVELS[index].text.intro, 140);
      audio.music(index);
    }

    // ================================================================ the world as the renderer wants it
    let world = null;
    let liveDark = null;
    let flickCells = [];
    function prepareWorld() {
      const L = sim.L;
      liveDark = Uint8Array.from(L.dark);
      flickCells = [];
      for (let i = 0; i < L.flick.length; i++) if (L.flick[i]) flickCells.push(i);
      world = { w: L.w, h: L.h, solid: L.solid, wall: L.wall, floor: L.floor, ceil: L.ceil, dark: liveDark, doorAt: L.doorAt, doors: L.doors, time: 0 };
    }
    function updateFlicker() {
      const L = sim.L;
      for (const i of flickCells) {
        const ph = (Math.imul((sim.tics >> 2) + 7, 2654435761) ^ Math.imul(i + 1, 40503)) >>> 13;
        liveDark[i] = Math.min(31, L.dark[i] + (ph % 5 < 2 ? L.flick[i] : 0));
      }
    }

    // ================================================================ messages, face
    function addMsg(text, tics = 105) {
      msg = { text, lines: wrapMessage(text), t: tics };
    }
    function faceKey() {
      const p = sim.player;
      if (p.dead) return 'dead';
      const hp = p.health;
      const tier = hp >= 80 ? 0 : hp >= 60 ? 1 : hp >= 40 ? 2 : hp >= 20 ? 3 : 4;
      let mode = 'calm';
      if (p.hurtT > 22) mode = 'pain';
      else if (p.hurtT > 0 && Math.abs(p.hurtAngle) > 0.6) mode = p.hurtAngle < 0 ? 'left' : 'right';
      else if (p.grinT > 0) mode = 'grin';
      else if (p.rageT > 70) mode = 'rage';
      else {
        if (--faceLook.t <= 0) {
          faceLook = { mode: ['calm', 'calm', 'left', 'calm', 'right'][(Math.random() * 5) | 0], t: 20 + ((Math.random() * 45) | 0) };
        }
        mode = faceLook.mode;
      }
      return tier + mode;
    }

    // ================================================================ mouse capture (the same dance Contrail does)
    const pointerLocked = () => document.pointerLockElement === canvas;
    function captureMouse() {
      if (pointerLocked() || !canvas.requestPointerLock) return;
      try {
        const r = canvas.requestPointerLock();
        if (r && r.catch) r.catch(() => {}); // refused (no click yet, or just released): click the view
      } catch (err) {
        // older browsers throw instead; same fix
      }
    }
    function releaseMouse() {
      if (pointerLocked()) document.exitPointerLock();
    }

    // ================================================================ input
    function cycleWeapon(dir) {
      const p = sim.player;
      for (let k = 1; k <= 6; k++) {
        const i = (p.weapon + dir * k + 12) % 6;
        const wp = BS.WEAPONS[i];
        if (p.owned[i] && (!wp.ammo || p.ammo[wp.ammo] >= 1)) {
          pendingSlot = i;
          return;
        }
      }
    }
    function onKey(e) {
      if (e.repeat) {
        if (e.code === 'Tab') e.preventDefault();
        return;
      }
      if (state === 'playing') {
        const m = /^(?:Digit|Numpad)([1-6])$/.exec(e.code);
        if (e.code === 'KeyF') latch.fire = true;
        else if (e.code === 'KeyE' || e.code === 'Space') latch.use = true;
        if (m) pendingSlot = +m[1] - 1;
        else if (e.code === 'Tab') {
          e.preventDefault();
          showMap = !showMap;
        } else if (e.code === 'KeyQ') pendingSlot = lastWeapon();
        else if (e.code === 'KeyM') toggleSound();
        else if (e.code === 'Escape' || e.code === 'KeyP') pause();
      } else if (state === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) {
        // the Esc that released the mouse (and so paused) must not also resume
        if (performance.now() - lockLostAt > 400) resume();
      } else if (e.code === 'KeyM') toggleSound();
    }
    let previousWeapon = 1;
    let trackedWeapon = 1;
    function lastWeapon() {
      return previousWeapon;
    }
    const keys = kit.keyboard(signal, onKey);
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (state !== 'playing') return;
        captureMouse();
        if (e.button === 0) mouse.fire = latch.fire = true;
        else if (e.button === 2) mouse.use = latch.use = true;
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.button === 0) mouse.fire = false;
        else if (e.button === 2) mouse.use = false;
      },
      { signal },
    );
    window.addEventListener(
      'blur',
      () => {
        mouse.fire = false;
        mouse.use = false;
      },
      { signal },
    );
    canvas.addEventListener(
      'mousemove',
      (e) => {
        if (state !== 'playing' || !pointerLocked()) return;
        e.stopPropagation(); // keep the player's top bar from waking on every mouse movement
        mouse.dx += clamp(e.movementX || 0, -250, 250);
      },
      { signal },
    );
    // A mouse notch is one event of about 100 px; a trackpad or a free-spinning wheel sends dozens of small ones.
    // Add them up and take one step per 60 px, then ignore the wheel for a moment, so a swipe is a step or two, not a blur.
    let wheelSum = 0;
    let wheelAt = 0;
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (state !== 'playing') return;
        e.preventDefault();
        const now = performance.now();
        if (now - wheelAt < 150) return;
        const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1); // lines and pages to pixels
        wheelSum = Math.sign(wheelSum) === Math.sign(dy) ? wheelSum + dy : dy;
        if (Math.abs(wheelSum) < 60) return;
        cycleWeapon(wheelSum > 0 ? 1 : -1);
        wheelSum = 0;
        wheelAt = now;
      },
      { passive: false, signal },
    );
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (pointerLocked()) return;
        // Esc (or switching window) released the mouse: pause, so the view doesn't swing about unattended
        if (state === 'playing') {
          lockLostAt = performance.now();
          pause();
        }
      },
      { signal },
    );
    kit.onHide(signal, () => state === 'playing' && pause());

    function toggleSound() {
      audio.setEnabled(!audio.enabled);
      kit.toast(root, audio.enabled ? 'Sound on' : 'Sound off', 1000);
    }

    // ================================================================ screens
    function controlsList() {
      const rows = [
        ['W A S D', 'Move and strafe (↑ ↓ also move)'],
        ['Mouse or ← →', 'Turn (click the view to capture the mouse)'],
        ['Click or F', 'Fire'],
        ['E, Space or right click', 'Open doors, press switches'],
        ['Shift', 'Run'],
        ['1 - 6 or wheel', 'Choose weapon (Q: last used)'],
        ['Tab', 'Automap'],
        ['M', 'Sound on / off'],
        ['Esc or P', 'Pause'],
      ];
      return h('dl', { class: 'bs-keys' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
    }
    function showControls(back) {
      overlay.show({
        kicker: 'Blackseam',
        title: 'Controls',
        content: controlsList(),
        buttons: [{ label: 'Back', primary: true, onClick: back }],
      });
    }
    function showTitle() {
      state = 'menu';
      root.classList.remove('bs--play');
      const unlocked = unlockedLevels();
      const options = [
        { id: 'skill', label: 'Skill', value: settings.skill, choices: BS.SKILLS.map((s, i) => ({ value: i, label: s.name })) },
      ];
      if (unlocked > 1) options.push({ id: 'level', label: 'Level', value: Math.min(unlocked - 1, storage.get('lastLevel', 0) | 0), choices: LEVELS.slice(0, unlocked).map((l, i) => ({ value: i, label: `${i + 1}. ${l.name}` })) });
      options.push(
        { id: 'cross', label: 'Crosshair', value: settings.crosshair, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
        { id: 'run', label: 'Always run', value: settings.alwaysRun, choices: [{ value: false, label: 'Off' }, { value: true, label: 'On' }] },
        { id: 'sens', label: 'Mouse', value: settings.sens, choices: [{ value: 0.6, label: 'Slow' }, { value: 1, label: 'Medium' }, { value: 1.7, label: 'Fast' }] },
      );
      overlay.show({
        kicker: 'WorkGames presents',
        title: 'Blackseam',
        text: 'The lift is dead and something below is awake. Fight down through the pits, find the keys, and end it.',
        options,
        buttons: [
          { label: 'Descend', primary: true, onClick: (v) => begin(v) },
          { label: 'Controls', onClick: () => showControls(showTitle) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    function begin(v) {
      settings.skill = v.skill;
      settings.crosshair = v.cross;
      settings.alwaysRun = v.run;
      settings.sens = v.sens;
      storage.set('settings', settings);
      const index = v.level || 0;
      storage.set('lastLevel', index);
      audio.start(); // inside the click, so the browser allows sound
      startLevel(index, v.skill, startKit(index));
      captureMouse();
    }
    function pause() {
      if (state !== 'playing') return;
      state = 'paused';
      mouse.fire = false;
      mouse.use = false;
      audio.suspend();
      releaseMouse();
      overlay.show({
        kicker: LEVELS[levelIndex].name,
        title: 'Paused',
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart level', onClick: () => restart() },
          { label: 'Controls', onClick: () => showControls(pause2) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    function pause2() {
      state = 'playing';
      pause();
    }
    function resume() {
      if (state !== 'paused') return;
      state = 'playing';
      root.classList.add('bs--play');
      overlay.hide();
      audio.resume();
      captureMouse();
    }
    function restart() {
      audio.resume();
      startLevel(levelIndex, settings.skill, entryCarry && { ...entryCarry });
      captureMouse();
    }
    function died() {
      state = 'over';
      root.classList.remove('bs--play');
      releaseMouse();
      audio.stopMusic();
      const st = sim.stats;
      overlay.show({
        kicker: LEVELS[levelIndex].name,
        title: 'You died',
        text: sim.player.killedBy ? `Killed by ${sim.player.killedBy}.` : 'The mine took you.',
        stats: [['Kills', `${st.kills}/${st.killsTotal}`], ['Time', kit.formatTime(sim.timeSeconds())]],
        buttons: [
          { label: 'Try again', primary: true, onClick: () => restart() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    function levelDone() {
      state = 'done';
      root.classList.remove('bs--play');
      releaseMouse();
      audio.stopMusic();
      const st = sim.stats;
      const L = sim.L;
      const t = sim.timeSeconds();
      const record = kit.best(storage, `best-${L.id}`, t, { lowerIsBetter: true });
      const last = levelIndex >= LEVELS.length - 1;
      if (!last) storage.set('unlocked', Math.max(unlockedLevels(), levelIndex + 2));
      else storage.set('cleared', true);
      const carry = sim.carry();
      const stats = [
        ['Kills', `${st.kills}/${st.killsTotal}`],
        ['Items', `${st.items}/${st.itemsTotal}`],
        ['Secrets', `${st.secrets}/${st.secretsTotal}`],
        ['Time', kit.formatTime(t)],
        ['Par', kit.formatTime(L.par)],
      ];
      if (!record.isNew) stats.push(['Best', kit.formatTime(record.best)]);
      overlay.show({
        kicker: record.isNew ? 'New best time!' : last ? 'The seam is sealed' : 'Level complete',
        title: last ? 'Out alive' : L.name,
        text: (L.text && L.text.outro) || '',
        stats,
        buttons: last
          ? [{ label: 'Play again', primary: true, onClick: showTitle }, { label: 'Menu', onClick: exit }]
          : [{ label: 'Next level', primary: true, onClick: () => { audio.resume(); startLevel(levelIndex + 1, settings.skill, carry); captureMouse(); } }, { label: 'Menu', onClick: exit }],
      });
    }

    // ================================================================ one frame of simulation
    function buildCmd() {
      const k = keys;
      const cmd = {
        fwd: (k.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (k.isDown('KeyS', 'ArrowDown') ? 1 : 0),
        side: (k.isDown('KeyD') ? 1 : 0) - (k.isDown('KeyA') ? 1 : 0),
        turn: (k.isDown('ArrowRight') ? 1 : 0) - (k.isDown('ArrowLeft') ? 1 : 0),
        run: k.isDown('ShiftLeft', 'ShiftRight') !== settings.alwaysRun,
        fire: latch.fire || mouse.fire || k.isDown('KeyF'),
        use: latch.use || mouse.use || k.isDown('KeyE', 'Space'),
        slot: pendingSlot,
      };
      pendingSlot = -1;
      latch.fire = latch.use = false;
      return debug.cmd ? { ...debug.cmd, slot: cmd.slot } : cmd;
    }
    function stepSim() {
      sim.tic(buildCmd());
      const p = sim.player;
      if (p.weapon !== trackedWeapon) {
        previousWeapon = trackedWeapon;
        trackedWeapon = p.weapon;
      }
      for (const e of sim.events) {
        if (e.n === 'msg') addMsg(e.text);
        else audio.play(e.n, e.x, e.y, e.v);
      }
      sim.events.length = 0;
      if (msg.t > 0) msg.t--;
      if (sim.state === 'done') levelDone();
      else if (p.dead && p.deathT > 52 && state === 'playing') died();
    }
    function applyMouse() {
      if (!mouse.dx) return;
      const p = sim.player;
      if (!p.dead && sim.state === 'play') {
        const turn = mouse.dx * 0.0031 * settings.sens;
        p.angle = BS.normAngle(p.angle + turn);
        p.pAngle += turn;
      }
      mouse.dx = 0;
    }

    // ================================================================ drawing the world
    const list = [];
    const cam = { x: 0, y: 0, angle: 0, bob: 0, tint: 0, flash: 0, eye: 0.5 };
    const SIZES = {
      tonic: [0.42, 0.42], medkit: [0.46, 0.46], vest: [0.5, 0.5], plate: [0.55, 0.55], bullets: [0.42, 0.42], clip: [0.3, 0.3], shells: [0.42, 0.42], charges: [0.44, 0.44], cells: [0.42, 0.42], satchel: [0.5, 0.5],
      keyCrimson: [0.34, 0.4], keyCobalt: [0.34, 0.4], keyBrass: [0.34, 0.4],
      scattergun: [0.66, 0.33], spinner: [0.66, 0.33], thumper: [0.66, 0.33], sunlamp: [0.66, 0.33],
    };
    function monsterSprite(m, sp) {
      switch (m.state) {
        case 'dead': {
          const frames = m.xdeath ? sp.xdeath : sp.death;
          return frames[Math.min(frames.length - 1, (m.deathT / 4) | 0)];
        }
        case 'pain':
          return sp.pain[0];
        case 'wind':
          return sp.attack[0];
        case 'release':
          return sp.attack[1];
        case 'chase':
          return sp.walk[((m.age / 5) | 0) & 3];
        default:
          return sp.stand;
      }
    }
    function buildList(alpha) {
      list.length = 0;
      const lerp = (a, b) => a + (b - a) * alpha;
      for (const m of sim.monsters) {
        const sp = S.monsters[m.type] || S.monsters.rockjaw;
        const d = m.def;
        list.push({ x: lerp(m.px, m.x), y: lerp(m.py, m.y), z: -0.047 * d.sh + (d.hover || 0), sw: d.sw, sh: d.sh, s: monsterSprite(m, sp), flip: (m.id & 1) === 1, full: false });
      }
      for (const it of sim.items) {
        const sz = SIZES[it.type] || [0.4, 0.4];
        const s = S.items[it.type === 'clip' ? 'bullets' : it.type];
        if (s) list.push({ x: it.x, y: it.y, z: 0, sw: sz[0], sh: sz[1], s, flip: false, full: false });
      }
      for (const d of sim.decor) {
        if (d.gone) continue;
        let s;
        let sz;
        let z = 0;
        switch (d.type) {
          case 'barrel':
            s = S.decor.barrel;
            sz = [0.42, 0.62];
            break;
          case 'fireBarrel':
            s = S.decor.fireBarrel[((sim.tics >> 3) + d.seed) & 1];
            sz = [0.42, 0.84];
            break;
          case 'lamp':
            s = S.decor.lamp;
            sz = [0.3, 0.8];
            break;
          case 'post':
            s = S.decor.post;
            sz = [0.34, 0.92];
            break;
          case 'crate':
            s = S.decor.crate;
            sz = [0.62, 0.56];
            break;
          case 'corpse':
            s = S.decor.corpse;
            sz = [0.8, 0.8];
            z = -0.04;
            break;
          default:
            s = S.decor.gibs;
            sz = [0.85, 0.85];
            z = -0.04;
        }
        list.push({ x: d.x, y: d.y, z, sw: sz[0], sh: sz[1], s, flip: (d.seed & 1) === 1, full: d.type === 'lamp' });
      }
      const pl = sim.player;
      for (const pr of sim.projectiles) {
        // a charge you just fired starts at your face and would fill the screen; the muzzle flash covers for it
        if (pr.def.fromPlayer && Math.hypot(pr.x - pl.x, pr.y - pl.y) < 1.1) continue;
        const frames = S.fx[pr.def.fx];
        const size = pr.kind === 'boulder' ? 0.6 : pr.kind === 'charge' ? 0.36 : 0.3;
        list.push({ x: lerp(pr.px, pr.x), y: lerp(pr.py, pr.y), z: 0.45 - size / 2, sw: size, sh: size, s: frames[(pr.age >> 2) % frames.length], flip: false, full: true });
      }
      for (const f of sim.fx) {
        const frames = S.fx[f.kind];
        const fi = Math.min(frames.length - 1, (f.t / f.tpf) | 0);
        list.push({ x: f.x, y: f.y, z: f.z - f.size / 2, sw: f.size, sh: f.size, s: frames[fi], flip: false, full: f.kind === 'boom' });
      }
    }
    function tintLevel(p) {
      if (p.dead) return 4;
      if (p.damageCount > 0) return Math.min(5, (p.damageCount + 7) >> 3);
      if (p.bonusCount > 0) return 5 + Math.min(3, (p.bonusCount + 7) >> 3);
      return 0;
    }
    function drawWeapon(p, alpha) {
      const ws = p.ws;
      if (ws.y >= 1 && p.dead) return;
      const frames = S.weapons[BS.WEAPONS[p.weapon].id];
      const f = frames[ws.frame] || frames[0];
      const bobX = Math.sin(p.bobPhase) * p.bobAmp * 6;
      const bobY = Math.abs(Math.cos(p.bobPhase)) * p.bobAmp * 4;
      const x = Math.round(W / 2 - f.ax + bobX);
      const y = Math.round(VH - f.ay + ws.y * (f.h + 6) + bobY);
      const L = sim.L;
      const cell = clamp(Math.floor(p.y), 0, L.h - 1) * L.w + clamp(Math.floor(p.x), 0, L.w - 1);
      const light = clamp(Math.round(liveDark[cell] * 0.6 - p.flash * 3), 0, 31);
      renderer.blit(f, x, y, light);
    }
    function drawCrosshair() {
      const col = c(R.bone, 14);
      const cx = W >> 1;
      const cy = VH >> 1;
      for (const [dx, dy] of [[-3, 0], [-2, 0], [2, 0], [3, 0], [0, -2], [0, 2], [0, -3], [0, 3]]) renderer.plot(cx + dx, cy + dy, col);
    }
    // The message line wraps at the screen edge (at most three lines) instead of running off it.
    function wrapMessage(text) {
      const room = Math.floor((W - 8 + 1) / 6);
      const lines = [];
      let line = '';
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (next.length <= room || !line) line = next;
        else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
      return lines.slice(0, 3).map((l) => l.slice(0, room));
    }
    function drawMessage() {
      if (msg.t <= 0 || !msg.text) return;
      msg.lines.forEach((line, i) => renderer.text(line, 4, (showMap ? 16 : 4) + i * 9, c(R.gold, 13), 1));
    }
    function drawMap() {
      const L = sim.L;
      const p = sim.player;
      renderer.fill(0, 0, W, VH, c(R.stone, 1));
      const sc = Math.max(2, Math.min(Math.floor((W - 8) / L.w), Math.floor((VH - 20) / L.h)));
      const ox = ((W - L.w * sc) / 2) | 0;
      const oy = (((VH - L.h * sc) / 2) | 0) + 6;
      for (let y = 0; y < L.h; y++) {
        for (let x = 0; x < L.w; x++) {
          const i = y * L.w + x;
          if (!sim.seen[i]) continue;
          let col;
          const s = L.solid[i];
          if (s === 1) col = L.wall[i] === 14 || L.wall[i] === 15 ? c(R.acid, 12) : c(R.stone, 9);
          else if (s === 2) {
            const d = L.doors[L.doorAt[i] - 1];
            col = d.key === 'crimson' ? c(R.blood, 12) : d.key === 'cobalt' ? c(R.ice, 12) : d.key === 'brass' ? c(R.gold, 12) : d.kind === 'secret' ? c(R.stone, 9) : c(R.gold, 8);
          } else col = L.hazard[i] ? c(R.fire, 7) : c(R.stone, 4);
          renderer.fill(ox + x * sc, oy + y * sc, sc, sc, col);
        }
      }
      const px = ox + p.x * sc;
      const py = oy + p.y * sc;
      renderer.line(px, py, px + Math.cos(p.angle) * sc * 2.2, py + Math.sin(p.angle) * sc * 2.2, c(R.white, 15));
      renderer.fill(Math.round(px) - 1, Math.round(py) - 1, 3, 3, c(R.white, 15));
      renderer.text(`${L.name} - automap`, 4, 4, c(R.gold, 13), 1);
    }
    function drawStatusBar() {
      const p = sim.player;
      renderer.blit(S.hudBar, 0, VH, 0);
      renderer.blit(S.faces[faceKey()] || S.faces['0calm'], 4, VH + 3, 0);
      const hpCol = p.health >= 50 ? c(R.gold, 13) : p.health >= 25 ? c(R.fire, 11) : c(R.blood, 13);
      renderer.text(String(Math.max(0, p.health)), 36, VH + 15, hpCol, 2);
      renderer.text('%', 36 + String(Math.max(0, p.health)).length * 12 + 1, VH + 15 + 7, hpCol, 1);
      const arCol = p.armorType === 2 ? c(R.ice, 13) : p.armorType === 1 ? c(R.moss, 13) : c(R.stone, 8);
      renderer.text(String(p.armor), 92, VH + 15, arCol, 2);
      renderer.text('%', 92 + String(p.armor).length * 12 + 1, VH + 15 + 7, arCol, 1);
      let k = 0;
      for (const name of ['crimson', 'cobalt', 'brass']) {
        if (p.keys[name]) renderer.blit(S.keyIcons[name], 142 + k * 9, VH + 14, 0);
        k++;
      }
      for (let i = 0; i < 6; i++) {
        const x = 175 + i * 10;
        if (i === p.weapon) renderer.fill(x, VH + 12, 9, 11, c(R.gold, 8));
        const col = p.owned[i] ? (i === p.weapon ? c(R.stone, 1) : c(R.gold, 13)) : c(R.stone, 5);
        renderer.text(String(i + 1), x + 2, VH + 14, col, 1, false);
      }
      const wp = BS.WEAPONS[p.weapon];
      const ammoNow = wp.ammo ? p.ammo[wp.ammo] : null;
      renderer.text(ammoNow === null ? '--' : String(ammoNow), 243, VH + 15, ammoNow !== null && ammoNow <= 5 ? c(R.blood, 13) : c(R.gold, 13), 2);
      const barCols = { bullets: c(R.gold, 12), shells: c(R.blood, 12), charges: c(R.fire, 11), cells: c(R.ice, 13) };
      BS.AMMO_TYPES.forEach((a, i) => {
        const y = VH + 6 + i * 6;
        renderer.fill(283, y, 32, 4, c(R.stone, 2));
        renderer.fill(284, y + 1, Math.round((30 * p.ammo[a]) / p.maxAmmo[a]), 2, a === wp.ammo ? c(R.white, 15) : barCols[a]);
      });
    }
    function draw(alpha) {
      const p = sim.player;
      cam.x = p.px + (p.x - p.px) * alpha;
      cam.y = p.py + (p.y - p.py) * alpha;
      cam.angle = p.pAngle + BS.normAngle(p.angle - p.pAngle) * alpha;
      cam.bob = p.dead ? 0 : Math.round(Math.sin(p.bobPhase) * p.bobAmp * 2.4);
      cam.eye = p.eye;
      cam.tint = tintLevel(p);
      cam.flash = p.flash * 1.4;
      world.time = (sim.tics + alpha) * TIC;
      updateFlicker();
      buildList(alpha);
      renderer.render(world, cam, list);
      if (state !== 'menu') drawWeapon(p, alpha);
      if (settings.crosshair && state === 'playing' && !showMap && !p.dead) drawCrosshair();
      if (showMap && state === 'playing') drawMap();
      if (state !== 'menu') drawMessage();
      drawStatusBar();
      view.begin();
      renderer.present(view.ctx, 0, 0, 320, 240);
    }

    // ================================================================ the loop
    sim = BS.makeSim(LEVELS[0], { skill: 1, seed: 11 });
    prepareWorld();
    const attract = { x: sim.player.x, y: sim.player.y, angle: sim.player.angle };
    loopStart();
    function loopStart() {
      kit
        .loop(signal, (dt) => {
          clock += dt;
          if (state === 'menu') {
            const p = sim.player;
            p.angle = p.pAngle = attract.angle + Math.sin(clock * 0.25) * 0.55;
            draw(0);
            return;
          }
          if (state === 'playing') {
            applyMouse();
            acc += dt;
            let n = 0;
            while (acc >= TIC && n < 6) {
              stepSim();
              acc -= TIC;
              n++;
              if (state !== 'playing') break;
            }
            if (n >= 6) acc = 0;
            const p = sim.player;
            audio.setListener(p.x, p.y, p.angle);
          }
          if (state === 'playing') lastAlpha = acc / TIC;
          draw(state === 'playing' || state === 'paused' ? lastAlpha : 0);
        })
        .start();
    }

    // ================================================================ test hooks (only with ?debug)
    if (DEBUG) {
      window.__blackseam = {
        get sim() {
          return sim;
        },
        get state() {
          return state;
        },
        get settings() {
          return settings;
        },
        levels: LEVELS,
        BS,
        audio,
        renderer,
        get showMap() {
          return showMap;
        },
        get message() {
          return msg.t > 0 ? msg.text : '';
        },
        get messageLines() {
          return msg.t > 0 ? msg.lines : [];
        },
        start(index = 0, skill = 1, seed = 1, carry = null) {
          startLevel(index, skill, carry, seed);
        },
        // run n tics right now with this command (null: the keyboard), then draw
        advance(n, cmd) {
          if (state !== 'playing') return;
          debug.cmd = cmd || null;
          for (let i = 0; i < n && state === 'playing'; i++) stepSim();
          debug.cmd = null;
          draw(0);
        },
        setCmd(cmd) {
          debug.cmd = cmd;
        },
        draw: () => draw(0),
        toggleMap: () => (showMap = !showMap),
        canvasWheel: (deltaY) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true, bubbles: true })),
      };
    }

    showTitle();
    return () => {
      audio.close();
      releaseMouse();
      if (DEBUG) delete window.__blackseam;
    };
  },
});
