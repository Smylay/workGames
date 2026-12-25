// Copy That: a lane battle inside a computer.
//
// This file is the shell: loading, menus, keys, the bar at the top, sound and saves. The rest:
//   rules.js    the whole game, without page code (it also runs in Node)
//   build.js    a mesh builder, the scripts, the terminals and the power-ups
//   rooms.js    the ten sectors: colours, floors, scenery
//   bugs.js     the ten kinds of bug
//   bosses.js   the ten bosses
//   look.js     draws a run with three.js
// Test hooks live on window.__copyThat when the URL has ?debug.
WorkGames.registerGame('copy-that', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const DIR = 'games/copy-that/';
    await Promise.all([kit.css(`${DIR}font.css`), kit.css(`${DIR}style.css`), kit.script('games/_shared/vendor/three.min.js'), kit.script(`${DIR}rules.js`)]);
    for (const f of ['build', 'rooms', 'bugs', 'bosses', 'look']) await kit.script(`${DIR}${f}.js`);
    // Signs are painted on canvases, which do not wait for a font.
    await Promise.race([Promise.all([400, 700].map((w) => document.fonts.load(`${w} 20px "Azeret Mono"`))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
    if (signal.aborted) return;

    const CT = window.CopyThat;
    const { DT, SECTORS, BOSSES, UPGRADES, UPGRADE, THEMES, levelsOf, upgradePrice, upgradesAt, nextPick, makeRun, clamp } = CT;
    const DEBUG = /[?&]debug\b/.test(location.search);
    root.classList.add('ct');
    const overlay = kit.overlay(root);
    const screen = (name) => (root.dataset.screen = name);

    const scene = h('canvas', { class: 'ct-scene' });
    const signs = h('canvas', { class: 'ct-signs' });
    root.prepend(scene, signs);
    const look = CT.makeLook(scene, signs);
    if (!look) {
      screen('sorry');
      overlay.show({
        title: 'No 3D graphics',
        text: 'Copy That needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Menu', primary: true, onClick: exit }],
      });
      return;
    }
    signal.addEventListener('abort', () => look.stop());

    const fmt = (n) => {
      n = Math.max(0, Math.round(n));
      if (n >= 100000) return `${Math.round(n / 1000)}k`;
      if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
      return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    };

    // ============================================================ saves
    // The names coins and overtime are from before the game moved inside the computer: they hold the
    // bits and the best loop. rev 2 has new bosses, so the best times of rev 1 do not count.
    const REV = 2;
    const progress = { coins: 0, up: {}, unlocked: 1, best: [], overtime: 0, met: [], ...storage.get('progress', {}) };
    progress.up = { ...(progress.up || {}) };
    if (progress.rev !== REV) Object.assign(progress, { rev: REV, best: [], met: [] });
    progress.unlocked = clamp(progress.unlocked, 1, SECTORS.length);
    const prefs = { sound: 'off', camera: 'high', ...storage.get('prefs', {}) };
    const saveProgress = () => storage.set('progress', progress);
    const savePrefs = () => storage.set('prefs', prefs);

    // ============================================================ sound (made here, off by default)
    const audio = (() => {
      let ac = null;
      let master = null;
      let on = false;
      const last = {};
      const rand = (a, b) => a + Math.random() * (b - a);
      function ensure() {
        if (ac) return true;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.22;
        master.connect(ac.destination);
        return true;
      }
      function tone(freq, dur, type, vol, slide = 1, delay = 0) {
        const t = ac.currentTime + delay;
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(master);
        o.start(t);
        o.stop(t + dur + 0.02);
      }
      const tune = (list, dur, type, vol, step, slide) => list.forEach((f, i) => tone(f, dur, type, vol, slide, i * step));
      const GAP = { launch: 90, fork: 110, feed: 70, clash: 130, bite: 160, return: 200 };
      const SOUNDS = {
        launch: () => tone(rand(520, 600), 0.05, 'square', 0.045, 0.6),
        fork: () => tone(rand(900, 1100), 0.12, 'sine', 0.06, 1.6),
        feed: () => tone(rand(300, 340), 0.06, 'triangle', 0.08, 0.8),
        clash: () => tone(rand(140, 190), 0.09, 'sawtooth', 0.04, 0.5),
        bite: () => tone(90, 0.16, 'sawtooth', 0.1, 0.4),
        return: () => tone(rand(210, 260), 0.1, 'square', 0.03, 1.8),
        buy: () => tune([523, 659, 784, 1046], 0.14, 'square', 0.07, 0.07),
        bomb: () => tone(120, 0.5, 'sawtooth', 0.12, 0.3),
        boss: () => tone(70, 0.6, 'sawtooth', 0.12, 0.5),
        cast: () => tune([330, 247, 330, 247], 0.16, 'square', 0.06, 0.17),
        move: () => tune([196, 147, 98], 0.22, 'sawtooth', 0.09, 0.06, 0.7),
        broke: () => tone(180, 0.4, 'sawtooth', 0.09, 0.3),
        bossdown: () => tune([392, 523, 659, 784, 1046, 1318], 0.2, 'triangle', 0.1, 0.07),
        wave: () => tone(240, 0.45, 'triangle', 0.06, 2),
        bits: () => tune([1318, 1760], 0.08, 'square', 0.05, 0.06),
        win: () => tune([523, 659, 784, 1046, 1318], 0.22, 'triangle', 0.1, 0.1),
        lose: () => tune([392, 330, 262, 196], 0.3, 'sawtooth', 0.07, 0.16, 0.9),
      };
      return {
        set(value) {
          on = value;
          if (on && ensure() && ac.state === 'suspended') ac.resume();
        },
        play(name) {
          if (!on || !ac || !SOUNDS[name]) return;
          const now = performance.now();
          if (GAP[name] && now - (last[name] || 0) < GAP[name]) return;
          last[name] = now;
          SOUNDS[name]();
        },
        close() {
          if (ac) ac.close().catch(() => {});
        },
      };
    })();
    signal.addEventListener('abort', () => audio.close());

    // ============================================================ state
    let state = 'demo'; // demo | play | paused | ending | over
    let run = null;
    let G = null;
    let banked = false;
    let earned = 0;
    let endT = 0;
    let picked = Math.min(progress.unlocked, SECTORS.length) - 1; // the sector chosen on the title
    // About what each sector needs, so that the battle behind the title holds its own.
    const DEMO_UPGRADES = [18, 30, 44, 59, 71, 81, 100, 114, 128, 149];

    function newRun(opts) {
      banked = false;
      earned = 0;
      const demo = state === 'demo';
      run = makeRun({
        seed: (Math.random() * 2 ** 31) | 0,
        ...opts,
        on(name, data) {
          if (run.quiet) return;
          look.event(name, data);
          if (demo) return;
          audio.play(name);
          if (name === 'boss' && !progress.met[data.b.kind]) {
            progress.met[data.b.kind] = true;
            saveProgress();
          }
        },
      });
      G = run.G;
    }
    /** Bits go into the save once a run, however it ends. */
    function bank() {
      if (banked || !G || state === 'demo') return;
      banked = true;
      earned = Math.floor(G.bits);
      progress.coins += earned;
      saveProgress();
    }

    // ============================================================ the bar at the top
    const ui = {};
    const el = (key, tag, props, ...kids) => (ui[key] = h(tag, props, ...kids));
    const bar = h(
      'div',
      { class: 'ct-bar' },
      h(
        'div',
        { class: 'ct-meter' },
        h('div', { class: 'ct-side' }, el('mine', 'b', {}, '0'), h('span', {}, 'scripts')),
        h('div', { class: 'ct-track' }, el('fill', 'i', {}), el('note', 'em', {})),
        h('div', { class: 'ct-side ct-side--bugs' }, el('theirs', 'b', {}, '0'), h('span', {}, 'bugs')),
      ),
      h('div', { class: 'ct-bits', title: 'Bits: spend them on upgrades between runs' }, el('bits', 'b', {}, '0'), h('span', {}, 'bits')),
      el('camera', 'button', { class: 'ct-btn', type: 'button', title: 'Switch between the high and the low camera (C)', onclick: () => setCamera(look.low ? 'high' : 'low') }),
      h('button', { class: 'ct-btn', type: 'button', title: 'Pause (Esc or P)', 'aria-label': 'Pause', onclick: () => pause() }, h('i', { class: 'ct-pause' })),
    );
    root.append(bar);
    const shown = {};
    function put(key, text) {
      if (shown[key] === text) return;
      shown[key] = text;
      ui[key].textContent = text;
    }
    function updateBar() {
      // Stuxnet shows you what it wants you to see.
      const fake = G.fake > 0 && G.fakeCount;
      const [a, b] = fake ? G.fakeCount : [G.crowd, G.bugs];
      put('mine', fmt(a));
      put('theirs', fmt(b));
      put('note', fake ? 'All readings normal' : G.mode === 'loop' ? `Loop ${G.wave}` : SECTORS[G.sector].name);
      put('bits', fmt(banked ? progress.coins : progress.coins + Math.floor(G.bits)));
      const share = a + b ? a / (a + b) : 0.5;
      const w = `${(share * 100).toFixed(1)}%`;
      if (shown.w !== w) ui.fill.style.width = shown.w = w;
    }
    function setCamera(value) {
      prefs.camera = value;
      savePrefs();
      look.low = value === 'low';
      ui.camera.textContent = look.low ? 'Low camera' : 'High camera';
      wake = 1;
      for (const b of root.querySelectorAll('[data-pref="camera"]')) b.replaceWith(prefButton('camera'));
    }
    function setSound(value) {
      prefs.sound = value;
      savePrefs();
      audio.set(value === 'on');
      for (const b of root.querySelectorAll('[data-pref="sound"]')) b.replaceWith(prefButton('sound'));
    }
    /** The two switches that the title and the pause screen share. */
    function prefButton(id) {
      const camera = id === 'camera';
      const text = camera ? `Camera: ${prefs.camera}` : `Sound: ${prefs.sound}`;
      const flip = camera ? () => setCamera(prefs.camera === 'low' ? 'high' : 'low') : () => setSound(prefs.sound === 'on' ? 'off' : 'on');
      return h('button', { class: 'ct-pref', type: 'button', 'data-pref': id, title: camera ? 'Key: C' : 'Key: M', onclick: flip }, text);
    }
    const prefRow = () => h('div', { class: 'ct-prefs' }, prefButton('camera'), prefButton('sound'));

    // ============================================================ flow
    /** The menus wear the colours of the sector behind them. */
    function wear(i) {
      const T = THEMES[i];
      root.style.setProperty('--ct-hot', T.enemy);
      root.style.setProperty('--ct-deep', T.fog);
      root.style.setProperty('--ct-far', T.far);
    }
    function begin(opts, banner) {
      state = 'play';
      newRun({ ...opts, up: progress.up });
      G.banner = { t: 0, ...banner };
      look.shift = 0;
      look.load(run);
      wear(look.room);
      overlay.hide();
      screen('play');
      root.focus({ preventScroll: true });
    }
    function startSector(i) {
      picked = i;
      begin({ mode: 'sector', sector: i }, { text: SECTORS[i].name, sub: `Sector ${i + 1}. ${fmt(SECTORS[i].bugs)} bugs, and ${BOSSES[i].name} behind them.` });
    }
    function startLoop() {
      begin({ mode: 'loop' }, { text: 'Infinite Loop', sub: 'Waves without end. Your terminals stay. Every third wave has a boss.' });
    }
    const restart = () => (G.mode === 'loop' ? startLoop() : startSector(G.sector));

    function finish() {
      bank();
      state = 'ending';
      endT = 0;
      audio.play(G.over);
    }

    // ============================================================ upgrades
    const priceOf = (u) => upgradePrice(u, progress.up);
    function buy(id) {
      const u = UPGRADE[id];
      const L = progress.up[id] || 0;
      const p = priceOf(u);
      if (L >= u.max || progress.coins < p) return false;
      progress.coins -= p;
      progress.up[id] = L + 1;
      saveProgress();
      return true;
    }
    /** The upgrade buttons, drawn again after every purchase. */
    function shopPanel() {
      const wrap = h('div', { class: 'ct-shop' });
      const render = (focus) => {
        const grid = h('div', { class: 'ct-shop__grid' });
        for (const u of UPGRADES) {
          const L = progress.up[u.id] || 0;
          const max = L >= u.max;
          const p = priceOf(u);
          const click = () => {
            if (!buy(u.id)) return;
            audio.play('buy');
            render(u.id);
          };
          grid.append(
            h(
              'button',
              { class: 'ct-up', type: 'button', disabled: max || progress.coins < p, 'data-up': u.id, onclick: click },
              h('span', { class: 'ct-up__name' }, u.name),
              h('span', { class: 'ct-up__price' }, max ? 'Max' : fmt(p)),
              h('span', { class: 'ct-up__info' }, u.what, ' ', h('b', {}, u.show(u.val(L))), max ? '' : ` → ${u.show(u.val(L + 1))}`),
              h('span', { class: 'ct-up__lvl', style: `--at:${L / u.max}`, title: `Level ${L} of ${u.max}` }),
            ),
          );
        }
        wrap.replaceChildren(
          h('p', { class: 'ct-shop__head' }, h('b', {}, `${fmt(progress.coins)} bits`), 'Upgrades are kept for good. Each one raises the price of the next.'),
          grid,
        );
        if (focus) wrap.querySelector(`[data-up="${focus}"]:not(:disabled)`)?.focus({ preventScroll: true });
      };
      render();
      return wrap;
    }
    const statList = (stats) =>
      h(
        'dl',
        { class: 'ct-stats' },
        stats.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))),
      );
    function showShop() {
      screen('shop');
      overlay.show({ kicker: 'Upgrades', title: 'Spend your bits', content: shopPanel(), buttons: [{ label: 'Back', primary: true, onClick: showTitle }] });
    }

    // ============================================================ how a run ends
    const TIPS = [
      'Every bug you delete pays bits, win or lose. Spend them and go again.',
      'The fork only stays hot while scripts keep running through it.',
      'A tri-core launches three scripts at a time.',
      'Keep a crowd in front of the boss, or it walks straight through.',
      'Buy terminals first. Everything else multiplies them.',
      'A throttle also slows the boss.',
      'Your terminals spread out as you add them. Aim so that every one feeds the place you want.',
      'A boss says what it is about to do a second before it does it.',
    ];
    const tip = () => TIPS[Math.floor(Math.random() * TIPS.length)];
    function showResult() {
      state = 'over';
      const say = (o) => overlay.show({ ...o, content: h('div', { class: 'ct-result' }, statList(o.list), shopPanel()) });
      if (G.mode === 'loop') {
        const record = G.wave > (progress.overtime || 0);
        if (record) {
          progress.overtime = G.wave;
          saveProgress();
        }
        screen('lose');
        say({
          kicker: record ? 'New best' : 'Loop broken',
          title: `Loop ${G.wave}`,
          text: tip(),
          list: [
            ['Best loop', String(progress.overtime)],
            ['Bits earned', fmt(earned)],
            ['Terminals', String(G.terms.length)],
          ],
          buttons: [
            { label: 'Run it again', primary: true, onClick: startLoop },
            { label: 'Sectors', onClick: showTitle },
            { label: 'Menu', onClick: exit },
          ],
        });
        return;
      }
      const i = G.sector;
      const b = BOSSES[i];
      if (G.over === 'win') {
        const prev = progress.best[i];
        const isNew = prev == null || G.t < prev;
        if (isNew) progress.best[i] = Math.round(G.t * 10) / 10;
        progress.unlocked = Math.max(progress.unlocked, Math.min(SECTORS.length, i + 2));
        saveProgress();
        const last = i === SECTORS.length - 1;
        screen('win');
        say({
          kicker: last ? 'System clean' : 'Sector clean',
          title: `${b.name} deleted`,
          text: h('span', {}, h('b', {}, `The real one, ${b.year}: `), b.fact),
          list: [
            ['Time', kit.formatTime(G.t)],
            [isNew ? 'New best' : 'Best', kit.formatTime(progress.best[i])],
            ['Bits earned', fmt(earned)],
            ['Of that, bonus', fmt(G.bonus)],
          ],
          buttons: [
            last ? { label: 'Infinite Loop', primary: true, onClick: startLoop } : { label: `Next: ${SECTORS[i + 1].name}`, primary: true, onClick: () => startSector(i + 1) },
            { label: 'Again', onClick: () => startSector(i) },
            { label: 'Sectors', onClick: showTitle },
          ],
        });
      } else {
        screen('lose');
        say({
          kicker: 'Infected',
          title: 'The bugs got root',
          text: tip(),
          list: [
            ['Deleted', `${Math.floor(run.cleared() * 100)}%`],
            ['Bits earned', fmt(earned)],
            ['Terminals', String(G.terms.length)],
          ],
          buttons: [
            { label: 'Try again', primary: true, onClick: () => startSector(i) },
            { label: 'Sectors', onClick: showTitle },
            { label: 'Menu', onClick: exit },
          ],
        });
      }
    }

    // ============================================================ pause
    /** Leaving a run early still pays for what was deleted. */
    const leave = (then) => () => {
      bank();
      then();
    };
    function pause() {
      if (state !== 'play') return;
      state = 'paused';
      screen('pause');
      const b = G.boss && G.boss.alive ? G.boss : null;
      overlay.show({
        kicker: G.mode === 'loop' ? `Infinite Loop, wave ${G.wave}` : `Sector ${G.sector + 1}, ${SECTORS[G.sector].name}`,
        title: 'Paused',
        content: h('div', { class: 'ct-paused' }, b && h('p', { class: 'ct-threat' }, h('b', {}, `${b.name}, ${b.year}`), b.move), prefRow()),
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: leave(restart) },
          { label: 'Sectors', onClick: leave(showTitle) },
          { label: 'Menu', onClick: leave(exit) },
        ],
      });
    }
    function resume() {
      state = 'play';
      overlay.hide();
      screen('play');
      root.focus({ preventScroll: true });
    }

    // ============================================================ title
    /** The battle behind the title, already under way. */
    function demo() {
      state = 'demo';
      newRun({ mode: 'sector', sector: picked, up: upgradesAt(DEMO_UPGRADES[picked]) });
      run.quiet = true;
      run.play(15, 'show');
      run.quiet = false;
      G.banner = null;
      look.load(run);
      wear(picked);
    }
    function showTitle() {
      screen('title');
      demo();
      const card = h('div', { class: 'ct-card' });
      const tiles = SECTORS.map((s, i) => {
        const locked = i >= progress.unlocked;
        const time = progress.best[i];
        return h(
          'button',
          {
            class: 'ct-tile',
            type: 'button',
            disabled: locked,
            style: `--ct-hot:${THEMES[i].enemy}`,
            title: locked ? 'Clear the sector before this one to open it' : '',
            'data-sector': String(i),
            onclick: () => pick(i),
            ondblclick: () => startSector(i),
          },
          h('b', {}, String(i + 1)),
          h('span', {}, s.name),
          h('i', {}, locked ? 'Locked' : time != null ? kit.formatTime(time) : 'Open'),
        );
      });
      function pick(i, load = true) {
        picked = i;
        tiles.forEach((t, k) => t.setAttribute('aria-pressed', String(k === i)));
        const b = BOSSES[i];
        const met = progress.met[i];
        card.replaceChildren(
          h('p', { class: 'ct-card__top' }, h('b', {}, met ? b.name : 'Unknown malware'), h('span', {}, met ? `Found ${b.year}` : `${fmt(SECTORS[i].bugs)} bugs in front of it`)),
          h('p', {}, met ? b.move : `Something from ${b.year} is loose in here. You will see what it does when it comes.`),
        );
        const go = root.querySelector('.kit-buttons .btn--primary');
        if (go) go.textContent = `Run ${SECTORS[i].name}`;
        if (load) demo();
      }
      const loop = h(
        'button',
        { class: 'ct-tile ct-tile--loop', type: 'button', 'data-loop': '1', onclick: startLoop },
        h('b', {}, '∞'),
        h('span', {}, 'Infinite Loop'),
        h('i', {}, progress.overtime ? `Best: loop ${progress.overtime}` : 'Waves without end'),
      );
      overlay.show({
        title: h('span', { class: 'ct-logo' }, h('i', {}, '>'), 'copy that', h('u', {})),
        text: 'Launch scripts, run them through the fork to copy them by the dozen, and send the crowd at the bugs. Aim at the side columns to buy power-ups. Each sector hides a piece of real, famous malware.',
        content: h('div', { class: 'ct-pick' }, h('div', { class: 'ct-tiles' }, tiles), loop, card, prefRow()),
        buttons: [
          { label: `Run ${SECTORS[picked].name}`, primary: true, onClick: () => startSector(picked) },
          { label: `Upgrades (${fmt(progress.coins)} bits)`, onClick: showShop },
          { label: 'Menu', onClick: exit },
        ],
      });
      pick(picked, false);
    }

    // ============================================================ input
    const keys = kit.keyboard(signal, (event) => {
      if (event.repeat) return;
      if (event.code === 'KeyM') {
        setSound(prefs.sound === 'on' ? 'off' : 'on');
        kit.toast(root, prefs.sound === 'on' ? 'Sound on' : 'Sound off');
      } else if (event.code === 'KeyC') setCamera(look.low ? 'high' : 'low');
      else if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'play') pause();
        else if (state === 'paused') resume();
        else if (root.dataset.screen === 'shop') showTitle();
      }
    });
    kit.onHide(signal, () => pause());

    let dragging = false;
    const aim = (event) => state === 'play' && (G.targetX = look.aim(event.clientX));
    signs.addEventListener('pointermove', (e) => (e.pointerType === 'mouse' || dragging) && aim(e), { signal });
    signs.addEventListener(
      'pointerdown',
      (e) => {
        dragging = true;
        aim(e);
        if (e.pointerType !== 'mouse') signs.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    for (const name of ['pointerup', 'pointercancel']) signs.addEventListener(name, () => (dragging = false), { signal });

    look.onlost = () => {
      pause();
      bank();
      state = 'over';
      screen('sorry');
      overlay.show({
        title: 'The graphics stopped',
        text: 'The browser took the 3D picture away. Your bits are saved. Open the game again to carry on.',
        buttons: [{ label: 'Menu', primary: true, onClick: exit }],
      });
    };

    // ============================================================ loop
    let acc = 0;
    let wake = 1; // seconds of drawing left while nothing moves
    let policy = null; // debug: an autopilot at the wheel of a real run
    let size = '';
    function layout() {
      const now = `${root.clientWidth}x${root.clientHeight}${root.dataset.screen}`;
      if (now === size) return;
      size = now;
      wake = 1;
      look.top = bar.offsetParent ? bar.offsetTop + bar.offsetHeight : 0;
      // On a wide screen the menus stand at the left, and the battle moves over.
      const docked = root.dataset.screen !== 'play' && root.dataset.screen !== 'pause' && root.clientWidth > 1080 && root.clientWidth > root.clientHeight * 1.3;
      root.classList.toggle('is-docked', docked);
      look.shift = docked ? 0.19 : 0;
    }
    kit
      .loop(signal, (dt) => {
        layout();
        if (state === 'play' || state === 'demo') {
          if (state === 'play') {
            const dir = keys.isDown('ArrowRight', 'KeyD') - keys.isDown('ArrowLeft', 'KeyA');
            if (dir) G.targetX = clamp(G.targetX + dir * 620 * dt, -(G.court - 24), G.court - 24);
          }
          acc = Math.min(acc + dt, 0.25);
          while (acc >= DT && !G.over) {
            acc -= DT;
            if (state === 'demo') run.policies.show();
            else if (policy) run.policies[policy]();
            run.step();
          }
          if (G.over) {
            acc = 0;
            if (state === 'demo') demo();
            else finish();
          }
        } else if (state === 'ending') {
          endT += dt;
          if (endT > (G.over === 'win' ? 1.9 : 1.3)) showResult();
        }
        // Behind a menu nothing moves, so there is nothing to draw.
        const still = state === 'paused' || state === 'over';
        wake = still ? wake - dt : 1;
        if (wake > 0) {
          look.draw(dt, state === 'ending' ? 'over' : still ? 'paused' : state);
          updateBar();
        }
      })
      .start();

    if (prefs.sound === 'on') audio.set(true);
    setCamera(prefs.camera === 'low' ? 'low' : 'high');
    showTitle();

    // Leaving in the middle of a run (the back arrow) still pays for what was deleted.
    signal.addEventListener('abort', () => (state === 'play' || state === 'paused') && bank());

    // ============================================================ test hooks
    if (DEBUG) {
      const summary = () => ({
        state,
        t: Math.round(G.t * 10) / 10,
        bugs: G.bugs,
        crowd: G.crowd,
        front: run.front() == null ? null : Math.round(run.front()),
        terminals: G.terms.length,
        tricores: G.terms.filter((l) => l.kind === 'tri').length,
        boss: G.boss ? { id: G.boss.id, hp: Math.round(G.boss.hp), alive: G.boss.alive } : null,
        over: G.over,
        wave: G.wave,
        heat: Math.round(G.heat * 100) / 100,
        mult: Math.round(run.mult() * 100) / 100,
        bits: Math.floor(G.bits),
        earned,
        cleared: Math.round(run.cleared() * 1000) / 1000,
        bought: G.cols.map((c) => `${c.type}:${c.bought}`).join(' '),
        stats: { ...G.stats },
      });
      /** Run ahead without drawing. */
      const ahead = (seconds, name) => {
        run.quiet = true;
        run.play(seconds, name);
        run.quiet = false;
        look.load(run);
        wake = 1;
        return summary();
      };
      window.__copyThat = {
        get state() {
          return state;
        },
        get run() {
          return run;
        },
        get game() {
          return G;
        },
        progress,
        prefs,
        look,
        start: startSector,
        loop: startLoop,
        title: showTitle,
        summary,
        buy,
        priceOf: (id) => priceOf(UPGRADE[id]),
        upgradesAt,
        nextPick,
        levels: () => levelsOf(progress.up),
        /** Replace the save: upgrade levels, bits and sectors open. */
        setSave({ up = {}, coins = 0, unlocked = 1 } = {}) {
          Object.assign(progress, { up: { ...up }, coins, unlocked });
          saveProgress();
        },
        drive: (name) => (policy = name),
        simulate: (seconds, name = 'bot') => ahead(seconds, name),
        /** Play a sector to the end; returns the summary. */
        playOut(i, name = 'bot') {
          startSector(i);
          return ahead(600, name);
        },
        /** Where on the page to point to steer the terminals to x (the camera pans as they move). */
        aimPoint(x) {
          const r = signs.getBoundingClientRect();
          return { x: look.pageX(x), y: r.top + r.height * 0.8 };
        },
      };
      signal.addEventListener('abort', () => delete window.__copyThat);
    }
  },
});
