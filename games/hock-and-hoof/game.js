// Hock and Hoof: a stable to run, one mini-game at a time.
//
// This file is the page: loading, saving, menus, keys, touch, readouts and the loop. Each mini-game is a "play" with a
// file of its own (play-*.js), which gets G, everything made here that it can use. The rules have no page code:
//   ring.js   the letters, the figures, the tests and the marks    course.js  fences, courses and jumping them
//   ride.js   what the player asks for, and how a horse answers
// and these only draw:
//   view.js   the horse and the camera    arena.js  the ring    jumps.js  the fences    shapes.js  boxes and shade
//   plan.js   the ring on paper           sound.js  hoofbeats
// The horse herself is games/_shared/horse/. The plan for the rest of the game is in ROADMAP.md.
//
// A play is made by HockAndHoof.PLAYS[id](G) and has:
//   begin(options)   set the scene; G.saddle(…) puts her on a horse
//   step(dt)         one step of the rules, while mode is 'ride'
//   readouts(dt), key(code), again(), paused()   what is on screen, extra keys, starting over, words for the pause panel
WorkGames.registerGame('hock-and-hoof', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const base = 'games/hock-and-hoof/';
    const page = root.closest('.player') || root;
    page.dataset.theme = 'hock';
    root.classList.add('hh');
    const wait = h('div', { class: 'hh-wait' }, 'Saddling up…');
    await Promise.all([kit.css(`${base}font.css`), kit.css(`${base}style.css`)]);
    root.append(wait);
    await kit.script('games/_shared/vendor/three.min.js');
    for (const f of ['mesh', 'rig', 'moves', 'coats', 'face', 'paint', 'land']) await kit.script(`games/_shared/horse/${f}.js`);
    for (const f of ['ring', 'ride', 'course', 'shapes', 'arena', 'jumps', 'view', 'plan', 'sound', 'play-ring', 'play-jump']) await kit.script(`${base}${f}.js`);
    await Promise.all(['400 40px "Hoof Display"', '500 16px "Hoof Text"', '800 16px "Hoof Text"'].map((f) => document.fonts.load(f))).catch(() => {});
    if (signal.aborted) return undefined;
    const H = window.HockAndHoof;
    const debug = /[?&]debug\b/.test(location.search);

    // ================================================================ what is kept
    const prefs = { horse: 'pewter', what: 'test', grade: 1, course: 0, help: 'some', camera: 'behind', sound: 'off', picture: 'auto', scale: 1, seen: false, ...storage.get('prefs', {}) };
    if (!H.HORSES.some((x) => x.id === prefs.horse)) prefs.horse = 'pewter';
    if (!H.CAMERAS.includes(prefs.camera)) prefs.camera = 'behind';
    if (!H.GRADES[prefs.grade]) prefs.grade = 1;
    if (!H.COURSES[prefs.course]) prefs.course = 0;
    const savePrefs = () => storage.set('prefs', prefs);
    const horses = storage.get('horses', {});
    /** A horse as it is now: born with one schooling, and what it has learnt since. */
    const horseOf = (id = prefs.horse) => {
      const born = H.HORSES.find((x) => x.id === id);
      return { rides: 0, best: {}, trust: 0.5, fitness: 0.5, ...born, ...horses[id] };
    };

    // ================================================================ page
    const canvas = h('canvas', { class: 'hh-view' });
    const nowName = h('strong');
    const nowDash = h('i');
    const nowWay = h('span');
    const nextDash = h('i');
    const nextText = h('span');
    const nextLine = h('div', { class: 'hh-next' }, nextDash, nextText);
    const now = h('div', { class: 'hh-now' }, nowName, h('div', {}, nowDash, nowWay), nextLine);
    const map = h('canvas');
    const marks = h('div', { class: 'hh-marks', 'aria-live': 'polite' });
    const hint = h('div', { class: 'hh-hint' });
    const strideTag = h('div', { class: 'hh-stride' });
    const Cap = (t) => t[0].toUpperCase() + t.slice(1);
    const colour = { ...H.GAIT_COLOURS, trot: '#fffdf4' };
    const steps = H.GAITS.map((g) => h('span', { style: `--c: ${g === 'halt' ? 'transparent' : colour[g]}` }, Cap(g)));
    const foot = h('div', { class: 'hh-foot' }, hint, strideTag, h('div', { class: 'hh-gaits' }, steps));
    const flag = h('div', { class: 'hh-flag', hidden: true }, h('b'), h('i'));
    const hud = h('div', { class: 'hh-hud', hidden: true }, flag, now, h('div', { class: 'hh-map' }, map), marks, foot);
    root.append(canvas, hud);
    const overlay = kit.overlay(root);
    const sound = H.Sound();

    let view;
    try {
      const spare = document.createElement('canvas');
      const gl = spare.getContext('webgl2');
      if (!gl) throw new Error('no WebGL 2');
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      view = H.View(canvas);
    } catch (error) {
      console.info('[hock-and-hoof] WebGL unavailable', error);
      wait.remove();
      overlay.show({
        title: '3D graphics are turned off',
        text: 'Hock and Hoof needs WebGL 2, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return undefined;
    }

    let slow = 0;
    const fit = () => {
      const [w, t] = [root.clientWidth, root.clientHeight];
      if (w < 2 || t < 2) return;
      view.size(w, t, prefs.picture === 'sharp' ? 1.15 : prefs.picture === 'fast' ? 0.5 : prefs.scale);
      if (view.horse) view.frame(0);
    };
    /** On Auto, paint fewer pixels when the machine cannot keep up. */
    function watchSpeed(dt) {
      if (prefs.picture !== 'auto' || prefs.scale <= 0.4 || debug) return;
      slow = Math.max(0, slow + (dt > 1 / 40 ? dt : -dt * 1.5));
      if (slow < 2) return;
      slow = 0;
      prefs.scale = Math.max(0.4, +(prefs.scale * 0.82).toFixed(2));
      savePrefs();
      fit();
    }

    // ================================================================ riding
    let mode = 'menu'; // menu, ride, paused, over
    let play = null; // the mini-game being played
    let rider = null;
    let rode = 0; // seconds in the saddle this time
    let mapFor = 0;
    let teach = false; // the first ride: say more
    const jumps = H.Jumps(window.THREE, view.arena, view.paint);

    function sit(id) {
      const me = horseOf(id);
      view.mount(window.HorseCoats.STOCK[me.coat], me.seed);
      return me;
    }
    const showHud = (on) => {
      hud.hidden = !on;
      if (touch) touch.el.hidden = !on;
    };
    /** Behind the menus: the horse stands in the ring and the camera goes slowly round. */
    function backdrop() {
      mode = 'menu';
      play = rider = null;
      showHud(false);
      sit();
      view.arena.setTest(null);
      jumps.set(null);
      view.arena.rake();
      view.place(4, -2, -3.3);
      view.orbit = { far: 6.6, up: 1.7, turn: 2.45, side: 1.75 };
    }

    /** Put her on a horse, somewhere in the ring, and give the player the reins. */
    function saddle({ me = horseOf(), at, card = true }) {
      view.mount(window.HorseCoats.STOCK[me.coat], me.seed);
      view.place(at.x, at.z, at.h);
      view.arena.rake();
      rider = H.rider(view.horse, me);
      view.orbit = null;
      view.camera = prefs.camera;
      view.cut = true;
      rode = mapFor = 0;
      teach = !prefs.seen;
      said = '';
      marks.replaceChildren();
      now.hidden = !card;
      flag.hidden = true;
      showHud(true);
      return me;
    }
    /** Start a mini-game. */
    function begin(id, options = {}) {
      play = H.PLAYS[id](G);
      G.play = play;
      restart(options);
    }
    function restart(options) {
      jumps.set(null);
      view.arena.setTest(null);
      overlay.hide();
      play.begin(options);
      mode = 'ride';
      readouts(1);
      root.focus({ preventScroll: true });
    }

    function pause() {
      if (mode !== 'ride') return;
      mode = 'paused';
      overlay.show({
        title: 'Whoa there',
        text: play.paused,
        options: settings(['camera', 'sound', 'help']),
        buttons: [
          { label: 'Ride on', primary: true, onClick: resume },
          { label: 'Start again', onClick: () => restart(play.again()) },
          { label: 'Stop riding', onClick: menu },
        ],
      });
    }
    function resume() {
      overlay.hide();
      mode = 'ride';
      root.focus({ preventScroll: true });
    }

    /** Something that just happened, in a pill that goes away again. tone: 'good', 'fair' or 'poor'. */
    function pop({ badge, title, note = '', tone = 'good' }) {
      const el = h('div', { class: `hh-mark is-${tone}` }, h('b', {}, badge), h('span', {}, h('strong', {}, title), h('em', {}, note)));
      marks.append(el);
      while (marks.children.length > 2) marks.firstChild.remove();
      setTimeout(() => el.classList.add('is-leaving'), 2600);
      setTimeout(() => el.remove(), 3100);
    }

    // ================================================================ readouts
    const touchy = () => touch && !touch.el.hidden;
    const key = (k) => h('kbd', {}, k);
    let said = '';
    function say(id, ...parts) {
      if (id === said) return;
      said = id;
      hint.replaceChildren(...parts.flat());
    }
    /** Which way to turn for a place: 'to your left', 'to your right' or 'behind you'. */
    const sideOf = ({ x, z }) => {
      const at = view.horse.at;
      const a = H.near(Math.atan2(-(z - at.z), x - at.x) - at.heading);
      return Math.abs(a) > 2.2 ? 'behind you' : a > 0 ? 'to your left' : 'to your right';
    };
    const words_ = { up: () => (touchy() ? 'Faster' : '↑'), down: () => (touchy() ? 'Slower' : '↓') };
    /** Say how to get to a gait from the one asked for now. False if that is the one. */
    function sayGait(to, start) {
      const by = H.GAITS.indexOf(to) - rider.gait;
      if (!by) return false;
      const k = by > 0 ? words_.up() : words_.down();
      say(`${start}${to}${by}`, start, ...Array.from({ length: Math.abs(by) }, () => key(k)), to === 'halt' ? 'to halt' : `to ${to}`);
      return true;
    }
    /** Say how to hold for longer (1) or steadier (-1) strides. */
    function sayStride(way, why = '') {
      if (way > 0) say(`long${why}`, touchy() ? 'Hold Long' : [key('E')], touchy() ? why : `hold for longer strides${why}`);
      else say(`short${why}`, touchy() ? 'Hold Steady' : [key('Q')], touchy() ? why : `hold for steadier strides${why}`);
    }

    /** The card in the corner: a name, a line under it with the colour of a gait, and a paler line. */
    const card = (() => {
      let last = '';
      return ({ name, gait = null, way = '', next = '', nextGait = null }) => {
        const all = [name, gait, way, next, nextGait].join('|');
        if (all === last) return;
        last = all;
        nowName.textContent = name;
        nowWay.textContent = way;
        nowDash.hidden = !gait;
        if (gait) nowDash.style.setProperty('--c', colour[gait]);
        nextLine.hidden = !next;
        nextText.textContent = next;
        nextDash.hidden = !nextGait;
        if (nextGait) nextDash.style.setProperty('--c', colour[nextGait]);
      };
    })();
    /** A flag over a place in the world, or an arrow at the edge of the screen towards it. */
    const spot = new window.THREE.Vector3();
    function pointAt(place, text) {
      flag.hidden = !place;
      if (!place) return;
      const [w, t] = [root.clientWidth, root.clientHeight];
      spot.set(...place).applyMatrix4(view.three.matrixWorldInverse);
      const behind = spot.z > -0.2;
      spot.applyMatrix4(view.three.projectionMatrix);
      let [x, y] = [spot.x, -spot.y];
      if (behind) [x, y] = [-x, 1];
      const off = behind || Math.abs(x) > 0.94 || y > 0.8 || y < -0.86;
      const big = Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.62, 0.001);
      if (off) [x, y] = [x / big, Math.max(-0.5, y / big)];
      flag.firstChild.textContent = text;
      flag.classList.toggle('is-off', off);
      flag.style.setProperty('--turn', `${Math.atan2(y * t, x * w)}rad`);
      flag.style.transform = `translate(${((x + 1) / 2) * w}px, ${((y + 1) / 2) * t}px)`;
    }

    function readouts(dt) {
      const want = play.wants ? play.wants() : null;
      steps.forEach((el, i) => {
        el.classList.toggle('is-asked', i === rider.gait);
        el.classList.toggle('is-wanted', H.GAITS[i] === want);
      });
      strideTag.textContent = rider.stride > 0 ? 'Long strides' : rider.stride < 0 ? 'Steady strides' : '';
      strideTag.hidden = !rider.stride;
      play.readouts(dt);
      if ((mapFor -= dt) <= 0) {
        mapFor = 0.1;
        H.plan(map, { ...play.plan(), horse: view.horse.at });
      }
    }

    // ================================================================ menus
    const words = { behind: 'Behind', above: 'Above', saddle: 'Saddle' };
    const CHOICES = {
      camera: () => ({ label: 'Camera', choices: H.CAMERAS.map((c) => ({ value: c, label: words[c] })), after: () => ((view.camera = prefs.camera), (view.cut = true)) }),
      sound: () => ({ label: 'Hoofbeats', choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }], after: () => (sound.on = prefs.sound === 'on') }),
      picture: () => ({ label: 'Picture', choices: [{ value: 'auto', label: 'Auto' }, { value: 'sharp', label: 'Sharp' }, { value: 'fast', label: 'Fast' }], after: () => ((prefs.scale = 1), fit()) }),
      help: () => ({ label: 'Help with the line', choices: [{ value: 'lots', label: 'A lot' }, { value: 'some', label: 'A little' }, { value: 'none', label: 'None' }] }),
      what: () => ({ label: 'What', choices: [{ value: 'test', label: 'Schooling test' }, { value: 'jump', label: 'Show jumping' }] }),
      grade: () => ({ label: 'Test', choices: Object.keys(H.GRADES).map((g) => ({ value: +g, label: H.GRADES[g].name })) }),
      horse: () => ({ label: 'Horse', choices: H.HORSES.map((x) => ({ value: x.id, label: x.name })), after: () => sit() }),
    };
    /** Pickers that act and are saved at once. */
    const settings = (ids, then) =>
      ids.map((id) => {
        const { after, ...o } = CHOICES[id]();
        return {
          id, ...o, value: prefs[id],
          onChange(v) {
            prefs[id] = v;
            savePrefs();
            if (after) after();
            if (then) then();
          },
        };
      });

    /** A choice shown as two or three large tabs instead of a row of buttons. */
    settings.tabs = (id, then) => {
      const { choices } = CHOICES[id]();
      return choices.map((c) => h('button', { type: 'button', class: 'hh-tab', 'aria-pressed': String(prefs[id] === c.value), onclick: () => ((prefs[id] = c.value), savePrefs(), then()) }, c.label));
    };

    const bar = (v) => h('div', { class: 'hh-bar' }, h('i', { style: `width: ${Math.round(v * 100)}%` }));
    const faultsIn = (n) => (n === 0 ? 'clear' : n === 1 ? '1 fault' : `${n} faults`);
    function menu() {
      if (mode !== 'menu') backdrop();
      const jumping = prefs.what === 'jump';
      const about = h('div', { class: 'hh-horse' });
      const tell = () => {
        const me = horseOf();
        const best = me.best[jumping ? `c${prefs.course}` : prefs.grade];
        const c = H.COURSES[prefs.course];
        const line = jumping ? `${H.LEVELS[c.level].name}: fences from ${H.LEVELS[c.level].from.toFixed(2)} to ${H.LEVELS[c.level].to.toFixed(2)} m. ${best === undefined ? 'Not jumped yet.' : `Best so far: ${faultsIn(best)}.`}` : `${H.GRADES[prefs.grade].line} ${best ? `Best so far: ${best}%.` : 'Not ridden yet.'}`;
        about.replaceChildren(h('p', {}, me.note), h('div', { class: 'hh-school' }, 'Schooling', bar(me.schooling), h('b', {}, Math.round(me.schooling * 100))), h('p', { style: 'margin: 8px 0 0; min-height: 0' }, line));
      };
      tell();
      const select = h('select', { 'aria-label': 'Course', onchange: (e) => ((prefs.course = +e.target.value), savePrefs(), tell()) }, H.COURSES.map((c, i) => h('option', { value: String(i) }, c.name)));
      select.value = String(prefs.course);
      const go = () => begin(jumping ? 'jump' : 'ring');
      const first = jumping ? 'seenJump' : 'seen';
      overlay.show({
        title: 'Hock and Hoof',
        content: h('div', {}, h('div', { class: 'hh-tabs' }, settings.tabs('what', menu)), about, jumping && h('label', { class: 'hh-pick' }, 'Course', select)),
        options: settings(jumping ? ['horse', 'help'] : ['horse', 'grade', 'help'], tell),
        buttons: [
          { label: jumping ? 'Jump the course' : 'Ride a test', primary: true, onClick: () => (prefs[first] ? go() : how(go, jumping)) },
          { label: 'Just ride', onClick: () => begin('ring', { free: true }) },
          { label: 'How to ride', onClick: () => how(null, jumping) },
          { label: 'Settings', onClick: more },
        ],
      });
    }
    function more() {
      overlay.show({
        title: 'Settings',
        options: settings(['camera', 'sound', 'picture']),
        buttons: [{ label: 'Done', primary: true, onClick: menu }],
      });
    }
    function how(then, jumping) {
      const row = (keys, text) => [h('dt', {}, keys.map(key)), h('dd', {}, text)];
      const common = [
        row(['↑', '↓'], 'One gait faster or slower: halt, walk, trot, canter, gallop'),
        row(['←', '→'], 'Steer. Tap for a little, hold for more'),
      ];
      const content = jumping
        ? [
            ...common,
            row(['E'], 'Hold for longer strides'),
            row(['Q'], 'Hold for steadier strides'),
            h('p', {}, 'Jump the fences in order, in canter, straight and over the middle. The horse takes off by itself.'),
            h('p', {}, 'Pale marks on the sand show where its next strides will fall, and the bar where it should take off. Green: the strides fit. Amber: make them longer if the last one falls short of the bar, steadier if it falls past it.'),
            h('p', {}, 'A pole down or a stop is 4 faults. So is jumping the wrong fence.'),
          ]
        : [
            ...common,
            row(['E'], 'Hold for longer strides'),
            row(['Q'], 'Hold for steadier strides. They turn tighter too'),
            row(['C'], 'Change the camera'),
            row(['P'], 'Pause'),
            h('p', {}, 'The colour of the line is the gait: blue for walk, white for trot, red for canter. Long dashes mean long strides. Change pace as you cross a bar, and stop in the square at X.'),
            h('p', {}, 'A horse needs a moment to answer, a green one longer, so ask a little early. W, A, S and D work as well.'),
          ];
      overlay.show({
        title: jumping ? 'How to jump' : 'How to ride',
        content: h('dl', { class: 'hh-keys' }, content),
        buttons: [
          {
            label: then ? 'Ride' : 'Back',
            primary: true,
            onClick() {
              if (!then) return menu();
              teach = true;
              then();
              teach = G.teach = true;
              prefs[jumping ? 'seenJump' : 'seen'] = true;
              savePrefs();
              return undefined;
            },
          },
        ],
      });
    }

    /** The sheet after a ride. The ring stays behind it. */
    function sheet(panel) {
      mode = 'over';
      showHud(false);
      // seen from the middle of the ring, so that no rail is in the way
      const { x, z } = view.horse.at;
      view.orbit = { far: 7.2, up: 1.8, turn: Math.atan2(-z, -x), side: 2.1 };
      overlay.show(panel);
    }
    /** What a ride has done for a horse is kept. */
    function keep(me, changes) {
      const old = horses[me.id] || {};
      horses[me.id] = { ...old, ...changes, rides: (old.rides || 0) + 1, best: { ...old.best, ...changes.best } };
      storage.set('horses', horses);
    }

    // ================================================================ keys and touch
    const next = (list, v) => list[(list.indexOf(v) + 1) % list.length];
    function turnCamera() {
      prefs.camera = view.camera = next(H.CAMERAS, prefs.camera);
      view.cut = true;
      savePrefs();
    }
    const keys = kit.keyboard(signal, (event) => {
      if (event.repeat) return;
      const c = event.code;
      if (mode === 'paused' && (c === 'KeyP' || c === 'Escape')) return resume();
      if (mode !== 'ride') return undefined;
      if (c === 'ArrowUp' || c === 'KeyW') rider.faster();
      else if (c === 'ArrowDown' || c === 'KeyS') rider.slower();
      else if (c === 'KeyC') turnCamera();
      else if (c === 'KeyP' || c === 'Escape') pause();
      else if (play.key) play.key(c);
      return undefined;
    });
    kit.onHide(signal, () => !debug && pause());

    let touch = null;
    function makeTouch() {
      const t = { steer: 0, stride: 0 };
      const knob = h('i', { hidden: true });
      const rein = h('div', { class: 'hh-rein' }, knob);
      let from = null;
      const on = (el, type, fn) => el.addEventListener(type, fn, { signal });
      on(rein, 'pointerdown', (e) => {
        from = { id: e.pointerId, x: e.clientX };
        rein.setPointerCapture(e.pointerId);
        const box = rein.getBoundingClientRect();
        knob.style.left = `${e.clientX - box.left}px`;
        knob.style.top = `${e.clientY - box.top}px`;
        knob.style.setProperty('--x', 0);
        knob.hidden = false;
      });
      on(rein, 'pointermove', (e) => {
        if (!from || e.pointerId !== from.id) return;
        const d = Math.max(-1, Math.min(1, (e.clientX - from.x) / 46));
        knob.style.setProperty('--x', d);
        t.steer = Math.abs(d) < 0.08 ? 0 : -d;
      });
      for (const end of ['pointerup', 'pointercancel']) on(rein, end, () => ((from = null), (t.steer = 0), (knob.hidden = true)));
      const press = (label, fn) => h('button', { type: 'button', onpointerdown: fn }, label);
      const hold = (label, v) => {
        const el = h('button', { type: 'button' }, label);
        on(el, 'pointerdown', () => (t.stride = v));
        for (const end of ['pointerup', 'pointercancel', 'pointerleave']) on(el, end, () => (t.stride = 0));
        return el;
      };
      t.el = h(
        'div',
        { class: 'hh-touch', hidden: true },
        rein,
        h('div', { class: 'hh-pads' }, hold('Long', 1), press('Faster', () => mode === 'ride' && rider.faster()), hold('Steady', -1), press('Slower', () => mode === 'ride' && rider.slower())),
        h('div', { class: 'hh-tap' }, press('View', () => mode === 'ride' && turnCamera()), press('Pause', () => pause())),
      );
      root.append(t.el);
      return t;
    }
    if (window.matchMedia('(pointer: coarse)').matches) touch = makeTouch();

    // ================================================================ one frame
    function step(dt, draw = true) {
      if (mode === 'paused') return;
      const { horse } = view;
      if (mode === 'ride') {
        rode += dt;
        const left = keys.isDown('ArrowLeft', 'KeyA');
        const right = keys.isDown('ArrowRight', 'KeyD');
        const pull = (left ? 1 : 0) - (right ? 1 : 0) || (touch ? touch.steer : 0);
        const stride = keys.isDown('KeyE') ? 1 : keys.isDown('KeyQ', 'Space') ? -1 : touch ? touch.stride : 0;
        play.step(dt, { steer: pull, stride });
        for (const e of horse.events) {
          if (e.type === 'hoof') sound.hoof(e);
          if (e.type === 'land') sound.land();
        }
        if (mode === 'ride') readouts(dt);
      } else {
        horse.ask.speed = horse.ask.turn = 0;
        horse.step(dt);
      }
      jumps.step(dt);
      view.frame(dt, { draw });
    }
    const loop = kit.loop(signal, (dt) => {
      watchSpeed(dt);
      step(dt);
    });

    // ================================================================ what a play can use
    const G = {
      H, h, kit, root, storage, prefs, savePrefs, view, jumps, sound, overlay, marks,
      begin, restart, pause, menu, saddle, sheet, keep, horseOf, settings, bar,
      card, pop, say, sayGait, sayStride, sideOf, pointAt, key, touchy, colour,
      get rider() { return rider; },
      get rode() { return rode; },
      get teach() { return teach; },
      set teach(v) { teach = v; },
    };

    // ================================================================ go
    sound.on = prefs.sound === 'on';
    backdrop();
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(root);
    wait.remove();
    menu();
    loop.start();
    if (debug) {
      window.__hockAndHoof = {
        view, prefs, loop, step, begin, restart, menu, pause, H, G, jumps,
        get mode() { return mode; },
        get play() { return play; },
        get rider() { return rider; },
        get test() { return play && play.test; },
        get judge() { return play && play.judge; },
        get round() { return play && play.round; },
      };
    }
    return () => {
      watcher.disconnect();
      sound.close();
      delete window.__hockAndHoof;
      view.dispose();
    };
  },
});
