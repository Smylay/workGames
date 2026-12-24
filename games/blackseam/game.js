// Blackseam: a first-person shooter in a haunted deep mine. Fight down through the pits, find the coloured keys, work
// out the secrets and put an end to whatever is breeding at the bottom of the seam.
//
// This file is the shell: menus, controls, settings and the loop. The rules run at 35 tics a second in sim.js / ai.js and
// can be driven without a browser. render.js draws the world with WebGL, from the light and faces worked out in world.js,
// the guns, monsters and scenery in models.js and the sparks and smoke in fx.js; hud.js paints the numbers over the top
// and menu.js the pictures on the menus.
// Everything is made in code. Open the page with ?debug to get window.__blackseam for tests.
WorkGames.registerGame('blackseam', {
  async mount(root, { game, signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const base = 'games/blackseam/';
    await kit.css(`${base}style.css`);
    await kit.script('games/_shared/vendor/three.min.js');
    await kit.script(`${base}art.js`);
    await kit.script(`${base}sprites.js`);
    await kit.script(`${base}levels.js`); // maps.js adds the levels to it
    await kit.script(`${base}sim.js`); // ai.js reads its numbers as it loads
    await Promise.all(['maps', 'machines', 'machine-art', 'ai', 'world', 'models', 'fx', 'render', 'hud', 'sound', 'menu'].map((name) => kit.script(`${base}${name}.js`)));
    if (signal.aborted) return null;
    const THREE = window.THREE;
    const BS = WorkGames.blackseam;
    const DEBUG = /[?&]debug\b/.test(location.search);

    // ================================================================ set-up
    const TIC = 1 / BS.TICRATE;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const LEVELS = BS.levels;

    root.classList.add('bs');
    const canvas = h('canvas', { class: 'bs-view' });
    const hudCanvas = h('canvas', { class: 'bs-hud' });
    root.append(canvas, hudCanvas);
    const overlay = kit.overlay(root);
    const menu = BS.makeMenu(h, LEVELS);
    menu.dress(root);
    /** name: which screen this is, for style.css */
    const showPanel = (name, panel) => {
      root.dataset.screen = name;
      overlay.show(panel);
    };
    let view;
    try {
      // Ask on a spare canvas first: Three.js fills the console with errors if there is no WebGL.
      const spare = document.createElement('canvas');
      const gl = spare.getContext('webgl2');
      if (!gl) throw new Error('no WebGL 2 context');
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      view = BS.makeRenderer(THREE, canvas);
    } catch (error) {
      console.info('[blackseam] WebGL unavailable', error);
      showPanel('message', {
        kicker: 'Blackseam',
        title: '3D graphics are turned off',
        text: 'Blackseam needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return undefined;
    }
    const hud = BS.makeHud(hudCanvas);
    const audio = BS.makeAudio();

    const settings = Object.assign({ skill: 1, crosshair: true, alwaysRun: true, sens: 1, look: 'lamp', invert: false }, storage.get('settings', null) || {});
    let state = 'menu'; // menu | playing | paused | over | done
    let sim = null;
    let levelIndex = 0;
    let mine = null; // the cutaway on the title
    let pickedLevel = storage.get('lastLevel', 0) | 0;
    let entryCarry = null; // what you walked into the level with, for Retry
    let acc = 0;
    let lastAlpha = 0; // how far between two tics the last playing frame was drawn, so a pause freezes that frame
    let showMap = false;
    let note = ''; // the last notice read in this level, shown with the map
    let msg = { text: '', lines: [], t: 0 };
    let lockLostAt = -1e9;
    let faceLook = { mode: 'calm', t: 0 };
    let pendingSlot = -1;
    let clock = 0;
    let keyAim = true; // aimed with the keys last, not the mouse: the rules then help with up and down
    const mouse = { dx: 0, dy: 0, fire: false, use: false };
    const latch = { fire: false, use: false, jump: false }; // a tap shorter than a tic still counts
    const sway = { x: 0, y: 0 }; // how fast the view is turning, for the gun to lag behind
    const debug = { cmd: null, hold: false };

    // ================================================================ levels, progress
    const unlockedLevels = () => clamp(storage.get('unlocked', 1) | 0, 1, LEVELS.length);
    const startKit = (index) => BS.startKit(index);
    const bestKey = (index) => `best-${LEVELS[index].id}${LEVELS[index].rev ? `-${LEVELS[index].rev}` : ''}`;
    function startLevel(index, skill, carry, seed) {
      levelIndex = pickedLevel = index; // the cage on the title waits where you last were
      storage.set('lastLevel', index);
      settings.skill = skill;
      entryCarry = carry ? { ...carry, ammo: { ...carry.ammo }, maxAmmo: { ...carry.maxAmmo }, owned: carry.owned.slice() } : null;
      sim = BS.makeSim(LEVELS[index], { skill, seed: seed == null ? (Math.random() * 1e9) | 0 : seed, carry });
      view.setLevel(sim);
      acc = 0;
      showMap = false;
      note = '';
      mouse.dx = mouse.dy = 0;
      pendingSlot = -1;
      latch.fire = latch.use = latch.jump = false;
      msg = { text: '', lines: [], t: 0 };
      state = 'playing';
      root.classList.add('bs--play');
      overlay.hide();
      if (LEVELS[index].text && LEVELS[index].text.intro) addMsg(LEVELS[index].text.intro, 140);
      audio.music(index);
    }

    // ================================================================ messages, face
    function addMsg(text, tics = 105) {
      msg = { text, lines: hud.wrap(text), t: tics };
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
        else if (e.code === 'KeyE') latch.use = true;
        else if (e.code === 'Space') latch.jump = true;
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
        mouse.dy += clamp(e.movementY || 0, -250, 250);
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
        ['W A S D', 'Move (↑ ↓ also walk, ← → turn)'],
        ['Mouse', 'Look (click the view to capture the mouse)'],
        ['Space', 'Jump; hold it to pull yourself up a ledge'],
        ['Click or F', 'Fire'],
        ['E or right click', 'Open doors, press switches'],
        ['Shift', settings.alwaysRun ? 'Walk' : 'Run'],
        ['Page Up / Down', 'Look up and down without a mouse'],
        ['1 - 6 or wheel', 'Choose weapon (Q: last used)'],
        ['Tab', 'Automap'],
        ['M', 'Sound on / off'],
        ['Esc or P', 'Pause'],
      ];
      return h('dl', { class: 'bs-keys' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
    }
    function showControls(back) {
      showPanel('controls', {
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
      const about = h('div', { class: 'bs-level', 'aria-live': 'polite' });
      mine = menu.mine({
        value: Math.min(unlocked - 1, pickedLevel),
        unlocked,
        still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        onPick: (i) => {
          const L = LEVELS[i];
          pickedLevel = i;
          const best = storage.get(bestKey(i), null);
          about.replaceChildren(
            h('h3', {}, `${i + 1} ${L.name}`),
            h('p', {}, L.text.intro.replace(/^[A-Z ]+\. /, '')),
            h('p', { class: 'bs-level__times' }, `Par ${kit.formatTime(L.par)}${best === null ? '' : ` · Best ${kit.formatTime(best)}`}`),
          );
        },
      });
      showPanel('title', {
        kicker: 'WorkGames presents',
        title: menu.logo(),
        text: 'The lift is dead and something below is awake. Fight down through the pits, find the keys, and end it.',
        content: h('div', {}, mine.el, about),
        options: [{ id: 'skill', label: 'Skill', value: settings.skill, choices: BS.SKILLS.map((s, i) => ({ value: i, label: s.name })) }],
        buttons: [
          { label: 'Descend', primary: true, onClick: (v) => begin(v) },
          { label: 'Settings', onClick: (v) => { keepChoice(v); showSettings(showTitle); } },
          { label: 'Controls', onClick: (v) => { keepChoice(v); showControls(showTitle); } },
          { label: 'Menu', onClick: exit },
        ],
      });
      fitMine();
    }
    /** The mine takes the height of the window, or its width where it goes under the name. */
    function fitMine() {
      if (!mine) return;
      const wide = root.clientWidth >= 860;
      const left = 240 * parseFloat(getComputedStyle(root).getPropertyValue('--u'));
      mine.fit(wide ? root.clientWidth - left - 72 : root.clientWidth - 44, wide ? root.clientHeight - 84 : 1e4);
    }
    /** The skill and level picked on the title survive a visit to another screen. */
    function keepChoice(v) {
      settings.skill = v.skill;
      storage.set('settings', settings);
      storage.set('lastLevel', pickedLevel);
    }
    function showSettings(back) {
      const options = [
        { id: 'look', label: 'Look', value: settings.look, choices: [{ value: 'lamp', label: 'Lamplight' }, { value: 'crunch', label: 'Crunch (faster)' }] },
        { id: 'sens', label: 'Mouse', value: settings.sens, choices: [{ value: 0.6, label: 'Slow' }, { value: 1, label: 'Medium' }, { value: 1.7, label: 'Fast' }] },
        { id: 'invert', label: 'Invert mouse', value: settings.invert, choices: [{ value: false, label: 'Off' }, { value: true, label: 'On' }] },
        { id: 'run', label: 'Always run', value: settings.alwaysRun, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
        { id: 'cross', label: 'Crosshair', value: settings.crosshair, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
      ];
      showPanel('settings', {
        kicker: 'Blackseam',
        title: 'Settings',
        options,
        buttons: [{ label: 'Done', primary: true, onClick: (v) => { applySettings(v); back(); } }],
      });
    }
    function applySettings(v) {
      const relook = settings.look !== v.look;
      Object.assign(settings, { look: v.look, sens: v.sens, invert: v.invert, alwaysRun: v.run, crosshair: v.cross });
      storage.set('settings', settings);
      if (relook) view.setLook(v.look);
    }
    function begin(v) {
      settings.skill = v.skill;
      storage.set('settings', settings);
      const index = pickedLevel;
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
      showPanel('paused', {
        kicker: LEVELS[levelIndex].name,
        title: 'Paused',
        stats: [['Kills', `${sim.stats.kills}/${sim.stats.killsTotal}`], ['Secrets', `${sim.stats.secrets}/${sim.stats.secretsTotal}`], ['Time', kit.formatTime(sim.timeSeconds())]],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart level', onClick: () => restart() },
          { label: 'Settings', onClick: () => showSettings(pause2) },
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
      showPanel('died', {
        kicker: LEVELS[levelIndex].name,
        title: 'You died',
        content: menu.face('dead'),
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
      const record = kit.best(storage, bestKey(levelIndex), t, { lowerIsBetter: true });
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
      showPanel('done', {
        content: menu.face('0grin'),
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
        use: latch.use || mouse.use || k.isDown('KeyE'),
        jump: latch.jump || k.isDown('Space'),
        look: (k.isDown('PageUp') ? 1 : 0) - (k.isDown('PageDown') ? 1 : 0),
        assist: false,
        slot: pendingSlot,
      };
      if (cmd.turn || cmd.look) keyAim = true;
      cmd.assist = keyAim;
      pendingSlot = -1;
      latch.fire = latch.use = latch.jump = false;
      if (!debug.cmd) return cmd;
      return { ...debug.cmd, slot: cmd.slot >= 0 || debug.cmd.slot === undefined ? cmd.slot : debug.cmd.slot };
    }
    function stepSim() {
      sim.tic(buildCmd());
      const p = sim.player;
      if (p.weapon !== trackedWeapon) {
        previousWeapon = trackedWeapon;
        trackedWeapon = p.weapon;
      }
      for (const e of sim.events) {
        if (e.n === 'msg') {
          addMsg(e.text, e.tics);
          if (e.note) note = e.text;
        }
        else if (e.n === 'fx') view.event(e);
        else audio.play(e.n, e.x, e.y, e.v);
      }
      sim.events.length = 0;
      if (msg.t > 0) msg.t--;
      if (sim.state === 'done') levelDone();
      else if (p.dead && p.deathT > 52 && state === 'playing') died();
    }
    function applyMouse(dt) {
      const p = sim.player;
      const turn = mouse.dx * 0.0026 * settings.sens;
      const tilt = mouse.dy * 0.0026 * settings.sens * (settings.invert ? 1 : -1);
      if ((mouse.dx || mouse.dy) && !p.dead && sim.state === 'play') {
        keyAim = false;
        p.angle = BS.normAngle(p.angle + turn);
        p.pAngle += turn;
        const to = clamp(p.pitch + tilt, -1.5, 1.5);
        p.pPitch += to - p.pitch;
        p.pitch = to;
      }
      mouse.dx = mouse.dy = 0;
      sway.x = dt > 0 ? turn / dt / 6 : 0;
      sway.y = dt > 0 ? tilt / dt / 6 : 0;
    }

    // ================================================================ drawing
    /** dt: seconds since the last picture; 0 redraws the same moment (a pause). */
    function draw(alpha, dt = 0) {
      const p = sim.player;
      const menu = state === 'menu';
      view.frame(sim, { alpha, dt, gun: !menu, sway, still: menu });
      hud.clear();
      if (menu) return;
      if (showMap && state === 'playing') hud.map(sim, note);
      else if (settings.crosshair && state === 'playing' && !p.dead) hud.crosshair(false);
      if (msg.t > 0 && !(showMap && msg.text === note)) hud.messages(msg.lines, 22);
      hud.status(p, faceKey());
    }
    function fit() {
      if (root.clientWidth < 2 || root.clientHeight < 2) return;
      view.resize();
      hud.resize();
      fitMine();
      if (msg.t > 0) msg.lines = hud.wrap(msg.text);
    }
    // When the PC cannot keep up, Lamplight draws fewer rows. If that is not enough, say what else would help, once.
    let poor = 0;
    let advised = false;
    function watchSpeed(dt) {
      poor = Math.max(0, poor + (dt > 1 / 40 ? dt : -dt * 1.5));
      if (poor < 2.5) return;
      poor = 0;
      if (view.ease() || advised || settings.look === 'crunch') return;
      advised = true;
      kit.toast(root, 'Running slowly? Pause and try the Crunch look in Settings.', 4000);
    }

    // ================================================================ the loop
    sim = BS.makeSim(LEVELS[0], { skill: 1, seed: 11 });
    view.setLook(settings.look);
    hud.resize();
    view.setLevel(sim);
    window.addEventListener('resize', fit, { signal });
    const ATTRACT = { angle: -1.12, pitch: 0.16 }; // the title looks up at the winding tower and the moon
    kit
      .loop(signal, (dt) => {
        if (debug.hold) return;
        clock += dt;
        const p = sim.player;
        if (state === 'menu') {
          p.angle = p.pAngle = ATTRACT.angle + Math.sin(clock * 0.2) * 0.3;
          p.pitch = p.pPitch = ATTRACT.pitch + Math.sin(clock * 0.13) * 0.06;
          draw(0, dt);
          if (mine) mine.tick(dt);
          return;
        }
        if (state === 'playing') {
          applyMouse(dt);
          acc += dt;
          let n = 0;
          while (acc >= TIC && n < 6) {
            stepSim();
            acc -= TIC;
            n++;
            if (state !== 'playing') break;
          }
          if (n >= 6) acc = 0;
          audio.setListener(p.x, p.y, p.angle);
          watchSpeed(dt);
        }
        const live = state === 'playing';
        if (live) lastAlpha = acc / TIC;
        draw(live || state === 'paused' ? lastAlpha : 0, state === 'paused' ? 0 : dt);
      })
      .start();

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
        view,
        hud,
        get showMap() {
          return showMap;
        },
        get message() {
          return msg.t > 0 ? msg.text : '';
        },
        get note() {
          return note;
        },
        get messageLines() {
          return msg.t > 0 ? msg.lines : [];
        },
        start(index = 0, skill = 1, seed = 1, carry = null) {
          startLevel(index, skill, carry, seed);
        },
        // run n tics right now with this command (null: the keyboard; a function: a command for each tic), then draw
        advance(n, cmd) {
          if (state !== 'playing') return;
          for (let i = 0; i < n && state === 'playing'; i++) {
            debug.cmd = typeof cmd === 'function' ? cmd(i) : cmd || null;
            stepSim();
          }
          debug.cmd = null;
          draw(1, n * TIC);
        },
        // stop the clock, so a test can look at one exact moment
        hold: (on = true) => (debug.hold = on),
        setCmd(cmd) {
          debug.cmd = cmd;
        },
        draw: (dt = 0) => draw(1, dt),
        setLook: (name) => view.setLook(name),
        toggleMap: () => (showMap = !showMap),
        canvasWheel: (deltaY) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true, bubbles: true })),
      };
    }

    showTitle();
    return () => {
      audio.close();
      releaseMouse();
      view.dispose();
      if (DEBUG) delete window.__blackseam;
    };
  },
});
