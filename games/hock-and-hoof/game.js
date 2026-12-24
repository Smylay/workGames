// Hock and Hoof: a stable to run, one mini-game at a time. For now there is the ring: ride a schooling test, or just ride.
//
//   ring.js   the letters, the figures, the tests and the marks    arena.js  the ring as it is seen
//   ride.js   what the player asks for, and how a horse answers     view.js   the horse and the camera
//   plan.js   the ring on paper    sound.js  hoofbeats               this file the page: menus, keys, readouts, saving
// The horse herself is games/_shared/horse/. The plan for the rest of the game is in ROADMAP.md.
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
    for (const f of ['ring', 'ride', 'arena', 'view', 'plan', 'sound']) await kit.script(`${base}${f}.js`);
    await Promise.all(['400 40px "Hoof Display"', '500 16px "Hoof Text"', '800 16px "Hoof Text"'].map((f) => document.fonts.load(f))).catch(() => {});
    if (signal.aborted) return undefined;
    const H = window.HockAndHoof;
    const debug = /[?&]debug\b/.test(location.search);

    // ================================================================ what is kept
    const prefs = { horse: 'pewter', grade: 1, help: 'some', camera: 'behind', sound: 'off', picture: 'auto', scale: 1, seen: false, ...storage.get('prefs', {}) };
    if (!H.HORSES.some((x) => x.id === prefs.horse)) prefs.horse = 'pewter';
    if (!H.CAMERAS.includes(prefs.camera)) prefs.camera = 'behind';
    if (!H.GRADES[prefs.grade]) prefs.grade = 1;
    const savePrefs = () => storage.set('prefs', prefs);
    const horses = storage.get('horses', {});
    /** A horse as it is now: born with one schooling, and what it has learnt since. */
    const horseOf = (id = prefs.horse) => {
      const born = H.HORSES.find((x) => x.id === id);
      return { ...born, rides: 0, best: {}, ...horses[id] };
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
    const hud = h('div', { class: 'hh-hud', hidden: true }, now, h('div', { class: 'hh-map' }, map), marks, foot);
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
    let test = null;
    let judge = null;
    let rider = null;
    let doneFor = 0;
    let rode = 0; // seconds in the saddle this time
    let teach = false; // the first ride: say more
    let lastFigure = null;
    let mapFor = 0;

    function sit(id) {
      const me = horseOf(id);
      view.mount(window.HorseCoats.STOCK[me.coat], me.seed);
      return me;
    }
    /** Behind the menus: the horse stands in the ring and the camera goes slowly round. */
    function backdrop() {
      mode = 'menu';
      test = judge = rider = null;
      hud.hidden = true;
      if (touch) touch.el.hidden = true;
      sit();
      view.arena.setTest(null);
      view.arena.rake();
      view.place(4, -2, -3.3);
      view.orbit = { far: 6.6, up: 1.7, turn: 2.45, side: 1.75 };
    }

    function begin({ free = false, again = false } = {}) {
      const me = sit();
      teach = !prefs.seen;
      if (free) {
        test = judge = null;
        view.arena.setTest(null);
        view.place(-24, H.RING.wide - H.RING.inset, 0);
      } else {
        if (!again || !test) test = H.makeTest({ grade: prefs.grade, seed: kit.randInt(1e9), not: storage.get('last', {})[prefs.grade] || '' });
        storage.set('last', { ...storage.get('last', {}), [test.grade]: test.key });
        judge = H.judge(test);
        view.arena.setTest(test);
        view.place(test.start.x, test.start.z, test.start.h);
      }
      view.arena.rake();
      rider = H.rider(view.horse, me);
      view.orbit = null;
      view.camera = prefs.camera;
      view.cut = true;
      doneFor = rode = 0;
      lastFigure = null;
      marks.replaceChildren();
      now.hidden = free;
      hud.hidden = false;
      if (touch) touch.el.hidden = false;
      overlay.hide();
      mode = 'ride';
      readouts(1);
      root.focus({ preventScroll: true });
    }

    function pause() {
      if (mode !== 'ride') return;
      mode = 'paused';
      overlay.show({
        title: 'Whoa there',
        text: judge ? 'The test waits for you.' : 'Take your time.',
        options: settings(['camera', 'sound', 'help']),
        buttons: [
          { label: 'Ride on', primary: true, onClick: resume },
          { label: 'Start again', onClick: () => begin({ free: !judge, again: true }) },
          { label: 'Stop riding', onClick: menu },
        ],
      });
    }
    function resume() {
      overlay.hide();
      mode = 'ride';
      root.focus({ preventScroll: true });
    }

    function popMark(m) {
      const el = h('div', { class: `hh-mark${m.mark >= 7 ? '' : m.mark >= 5 ? ' is-fair' : ' is-poor'}` }, h('b', {}, m.mark), h('span', {}, h('strong', {}, m.name), h('em', {}, m.note)));
      marks.append(el);
      while (marks.children.length > 2) marks.firstChild.remove();
      setTimeout(() => el.classList.add('is-leaving'), 2600);
      setTimeout(() => el.remove(), 3100);
      sound.mark(m.mark);
    }

    // ================================================================ readouts
    const touchy = () => touch && !touch.el.hidden;
    const key = (k) => h('kbd', {}, k);
    let said = '';
    function say(id, ...parts) {
      if (id === said) return;
      said = id;
      hint.replaceChildren(...parts);
    }
    function steer() {
      const { x, z, heading } = view.horse.at;
      const p = test.path.at(judge.s + 3);
      const a = H.near(Math.atan2(-(p.z - z), p.x - x) - heading);
      return Math.abs(a) > 2.2 ? 'behind you' : a > 0 ? 'to your left' : 'to your right';
    }
    /** One line of advice: the next thing to press, and no more. */
    function coach() {
      const horse = view.horse;
      const upKey = touchy() ? 'Faster' : '↑';
      const downKey = touchy() ? 'Slower' : '↓';
      if (!judge) {
        if (rode < 14 && rider.gait === 0) return say('free', key(upKey), 'walk on, and again for a faster gait');
        if (rode < 22 && rode > 6) return say('free2', touchy() ? 'Drag on the left to steer' : [key('←'), key('→')], touchy() ? '' : 'to steer');
        return say('');
      }
      if (doneFor) return say('done', 'Test finished');
      if (horse.doing === 'halt' && judge.s < 8) return say('start', key(upKey), 'to walk on');
      if (judge.lost) return say(`lost${steer()}`, `The line is ${steer()}`);
      const next = test.changes.find((c) => c.s > judge.s - 0.4);
      const gap = next ? next.s - judge.s : 99;
      const press = (to, start) => {
        const by = H.GAITS.indexOf(to) - rider.gait;
        if (!by) return false;
        const k = by > 0 ? upKey : downKey;
        say(`${start}${to}${by}`, start, ...Array.from({ length: Math.abs(by) }, () => key(k)), to === 'halt' ? 'to halt' : `to ${to}`);
        return true;
      };
      if (next && gap < 13 && press(next.to, `At ${next.letter}:`)) return undefined;
      const want = test.paceAt(judge.s + 1);
      if (gap > 4 && judge.s > 7 && want.gait !== 'halt' && press(want.gait, 'Now')) return undefined;
      if (want.stride !== rider.stride && gap > 4) {
        if (want.stride > 0) return say('long', touchy() ? 'Hold Long' : [key('E')], touchy() ? '' : 'hold for longer strides');
        if (want.stride < 0) return say('short', touchy() ? 'Hold Steady' : [key('Q')], touchy() ? '' : 'hold for steadier strides');
        return say('let', 'Let go: ordinary strides here');
      }
      if (teach && judge.s > 8 && judge.s < 26) return say('teach', touchy() ? 'Drag on the left to stay on the line' : [key('←'), key('→')], touchy() ? '' : 'to stay on the line');
      return say('');
    }

    function readouts(dt) {
      const want = judge && !doneFor ? test.paceAt(judge.s + 1.5) : null;
      steps.forEach((el, i) => {
        el.classList.toggle('is-asked', i === rider.gait);
        el.classList.toggle('is-wanted', !!want && H.GAITS[i] === want.gait);
      });
      strideTag.textContent = rider.stride > 0 ? 'Long strides' : rider.stride < 0 ? 'Steady strides' : '';
      strideTag.hidden = !rider.stride;
      coach();
      if (judge) {
        const i = test.figures.findIndex((f) => judge.s < f.to);
        const f = test.figures[i < 0 ? test.figures.length - 1 : i];
        const leadIn = judge.s < test.changes[0].s; // the few metres walked before the first letter
        const showing = leadIn ? -1 : i;
        if (showing !== lastFigure) {
          lastFigure = showing;
          nowName.textContent = f.name;
          nowWay.textContent = leadIn ? 'Walk' : f.way;
          nowDash.style.setProperty('--c', colour[leadIn ? 'walk' : f.gait]);
        }
        const next = test.changes.find((c) => c.s > judge.s);
        const gap = next ? Math.ceil(next.s - judge.s) : 0;
        nextLine.hidden = !next;
        if (next) {
          nextDash.style.setProperty('--c', colour[next.to]);
          nextText.textContent = `${next.name} in ${gap} m`;
        }
      }
      if ((mapFor -= dt) <= 0) {
        mapFor = 0.1;
        const f = judge && test.figures[Math.max(0, lastFigure)];
        H.plan(map, { test: judge ? test : null, from: judge ? Math.max(0, f.from) : 0, to: judge ? f.to + 6 : 0, horse: view.horse.at });
      }
    }

    // ================================================================ menus
    const words = { behind: 'Behind', above: 'Above', saddle: 'Saddle' };
    const CHOICES = {
      camera: () => ({ label: 'Camera', choices: H.CAMERAS.map((c) => ({ value: c, label: words[c] })), after: () => ((view.camera = prefs.camera), (view.cut = true)) }),
      sound: () => ({ label: 'Hoofbeats', choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }], after: () => (sound.on = prefs.sound === 'on') }),
      picture: () => ({ label: 'Picture', choices: [{ value: 'auto', label: 'Auto' }, { value: 'sharp', label: 'Sharp' }, { value: 'fast', label: 'Fast' }], after: () => ((prefs.scale = 1), fit()) }),
      help: () => ({ label: 'Help with the line', choices: [{ value: 'lots', label: 'A lot' }, { value: 'some', label: 'A little' }, { value: 'none', label: 'None' }] }),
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

    const bar = (v) => h('div', { class: 'hh-bar' }, h('i', { style: `width: ${Math.round(v * 100)}%` }));
    function menu() {
      if (mode !== 'menu') backdrop();
      const card = h('div', { class: 'hh-horse' });
      const tell = () => {
        const me = horseOf();
        const best = me.best[prefs.grade];
        card.replaceChildren(
          h('p', {}, me.note),
          h('div', { class: 'hh-school' }, 'Schooling', bar(me.schooling), h('b', {}, Math.round(me.schooling * 100))),
          h('p', { style: 'margin: 8px 0 0; min-height: 0' }, `${H.GRADES[prefs.grade].line} ${best ? `Best so far: ${best}%.` : 'Not ridden yet.'}`),
        );
      };
      tell();
      overlay.show({
        title: 'Hock and Hoof',
        text: 'Ride the line on the sand, and change pace at the letters.',
        content: card,
        options: settings(['horse', 'grade', 'help'], tell),
        buttons: [
          { label: 'Ride a test', primary: true, onClick: () => (prefs.seen ? begin() : how(() => begin())) },
          { label: 'Just ride', onClick: () => begin({ free: true }) },
          { label: 'How to ride', onClick: () => how() },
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
    function how(then) {
      const row = (keys, text) => [h('dt', {}, keys.map(key)), h('dd', {}, text)];
      overlay.show({
        title: 'How to ride',
        content: h(
          'dl',
          { class: 'hh-keys' },
          row(['↑', '↓'], 'One gait faster or slower: halt, walk, trot, canter, gallop'),
          row(['←', '→'], 'Steer. Tap for a little, hold for more'),
          row(['E'], 'Hold for longer strides'),
          row(['Q'], 'Hold for steadier strides. They turn tighter too'),
          row(['C'], 'Change the camera'),
          row(['P'], 'Pause'),
          h('p', {}, 'The colour of the line is the gait: blue for walk, white for trot, red for canter. Long dashes mean long strides. Change pace as you cross a bar, and stop in the square at X.'),
          h('p', {}, 'A horse needs a moment to answer, a green one longer, so ask a little early. W, A, S and D work as well.'),
        ),
        buttons: [{ label: then ? 'Ride' : 'Back', primary: true, onClick: () => ((prefs.seen = prefs.seen || !!then), savePrefs(), then ? ((teach = true), then(), (teach = true)) : menu()) }],
      });
    }

    function results() {
      mode = 'over';
      hud.hidden = true;
      if (touch) touch.el.hidden = true;
      const me = horseOf();
      const { score } = judge;
      const old = me.best[test.grade];
      const isBest = !old || score > old;
      const schooling = H.learn(me.schooling, score);
      horses[me.id] = { schooling, rides: me.rides + 1, best: { ...me.best, [test.grade]: isBest ? score : old } };
      storage.set('horses', horses);
      const drawing = h('canvas');
      const [a, b] = [me.schooling, schooling].map((v) => Math.round(v * 100));
      const line = (c, text) => h('span', {}, h('i', { style: `--c: ${c}` }), text);
      view.orbit = { far: 7.2, up: 1.8, turn: 0.75 - view.horse.at.heading, side: 2.1 };
      overlay.show({
        title: H.sayMark(score / 10),
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, `${score}%`), h('span', {}, isBest ? (old ? `Your best on ${me.name}. It was ${old}%.` : `Your first ride at this level on ${me.name}.`) : `Your best on ${me.name} is ${old}%.`, h('br'), b > a ? `Schooling went from ${a} to ${b}.` : `Schooling: ${b}.`)),
          drawing,
          h('div', { class: 'hh-key' }, h('span', {}, h('i', { class: 'is-dash' }), 'The line'), h('span', {}, 'You:'), line(H.GAIT_COLOURS.walk, 'walk'), line(H.GAIT_COLOURS.trot, 'trot'), line(H.GAIT_COLOURS.canter, 'canter')),
          h('div', { class: 'hh-list', tabindex: '0' }, h('table', {}, h('caption', {}, 'Shapes count double in the total.'), h('tbody', {}, judge.marks.map((m) => h('tr', {}, h('td', {}, m.mark), h('td', {}, m.name), h('td', {}, m.note)))))),
        ),
        buttons: [
          { label: 'Another test', primary: true, onClick: () => begin() },
          { label: 'Same again', onClick: () => begin({ again: true }) },
          { label: 'Change horse or test', onClick: menu },
        ],
      });
      H.plan(drawing, { test, trail: judge.trail });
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
        let guide = null;
        if (judge && !judge.lost && !doneFor) guide = { k: test.path.at(judge.s + horse.speed * 0.3).k, off: judge.off, turned: judge.turned, help: H.HELP[prefs.help] };
        rider.step(dt, { steer: doneFor ? 0 : pull, stride }, guide);
        horse.step(dt);
        if (judge && !doneFor) {
          judge.step(dt, { x: horse.at.x, z: horse.at.z, heading: horse.at.heading, gait: H.gaitOf(horse), speed: horse.speed, pace: rider.pace });
          view.arena.showLine(judge.s);
          judge.news.forEach(popMark);
          if (judge.done) {
            doneFor = 0.001;
            rider.ask(0);
          }
        } else if (doneFor) doneFor += dt;
        for (const e of horse.events) if (e.type === 'hoof') sound.hoof(e);
        readouts(dt);
      } else {
        horse.ask.speed = horse.ask.turn = 0;
        horse.step(dt);
      }
      view.frame(dt, { draw });
      if (doneFor > 2.1 && mode === 'ride') results();
    }
    const loop = kit.loop(signal, (dt) => {
      watchSpeed(dt);
      step(dt);
    });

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
        view, prefs, loop, step, begin, menu, pause, results, H,
        get mode() { return mode; },
        get test() { return test; },
        get judge() { return judge; },
        get rider() { return rider; },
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
