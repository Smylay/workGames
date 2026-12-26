// Rally (working title). A test bed for how a rally car drives, in five kinds of weather.
//
//   surfaces.js  what each kind of ground does to a tyre        no page code, also runs in Node
//   car.js       the car: engine, wheels, springs, body         the same
//   contact.js   how well each tyre stays on the ground         the same
//   stage.js     roads, land, trees, pace notes                 the same
//   driver.js    keys or a gamepad → wheel, pedals, gears       the same
//   draw.js      the picture: land, road and cameras, and the plain look
//   real/        the real look, put over it: weather, light, trees, the car. Only loaded when it is wanted
//   sound.js     engine, tyres, stones
//   panel.js     the workshop: tyre picture and sliders
//   tape.js      a recording of a drive (V): pictures, keys and every number, in one file
//   game.js      this file: menus, keys, clock, saves
WorkGames.registerGame('rally', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const HERE = 'games/rally/';
    await Promise.all([kit.css(`${HERE}font.css`), kit.css(`${HERE}style.css`), kit.script('games/_shared/vendor/three.min.js')]);
    for (const name of ['surfaces', 'car', 'contact', 'stage', 'driver', 'draw', 'sound', 'panel', 'tape']) await kit.script(`${HERE}${name}.js`);
    if (signal.aborted) return undefined;
    const THREE = window.THREE;
    const { Rally } = globalThis;
    const { SURFACES, IN_RAIN, PICK, STAGES, WEATHER, BRAKES, GRIPS, DT } = Rally;
    const DEBUG = /[?&]debug\b/.test(location.search);
    const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

    // ================================================================ choices
    const calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const prefs = {
      road: 'loop', surface: 'hardpack', weather: 'clear', paint: 'works', picture: null, steering: 'full', feet: 'full', brakes: 'strong', grip: 'more', gears: 'auto', camera: 'chase', units: 'km/h', sound: 'off', panel: false,
      ...storage.get('prefs', {}),
    };
    if (!STAGES[prefs.road]) prefs.road = 'loop';
    if (!BRAKES[prefs.brakes]) prefs.brakes = 'strong';
    if (!GRIPS[prefs.grip]) prefs.grip = 'more';
    if (!WEATHER[prefs.weather]) prefs.weather = 'clear';
    if (prefs.surface !== 'built' && !PICK.includes(prefs.surface)) prefs.surface = 'hardpack';
    const keep = () => storage.set('prefs', prefs);

    // ================================================================ page
    const canvas = h('canvas', { class: 'rl-canvas' });
    const speedEl = h('span', { class: 'rl-speed' }, '0');
    const unitEl = h('span', { class: 'rl-unit' }, prefs.units);
    const gearEl = h('span', { class: 'rl-gear' }, '1');
    const revEl = h('span', { class: 'rl-revs__fill' });
    const underEl = h('div', { class: 'rl-under' });
    const cluster = h('div', { class: 'rl-cluster' }, h('div', { class: 'rl-revs' }, revEl), h('div', { class: 'rl-readout' }, gearEl, speedEl, unitEl), underEl);
    const notesEl = h('div', { class: 'rl-notes', 'aria-hidden': 'true' });
    const countEl = h('div', { class: 'rl-count', hidden: true });
    const hintEl = h('div', { class: 'rl-hint', role: 'status', hidden: true });
    const tellEl = h('div', { class: 'rl-tell', role: 'status', hidden: true });
    const tapeEl = h('div', { class: 'rl-tape', hidden: true });
    const waitEl = h('div', { class: 'rl-wait', role: 'status', hidden: true });
    const container = h('div', { class: 'rl' }, canvas, cluster, notesEl, countEl, hintEl, tellEl, tapeEl, waitEl);
    root.append(container);
    const hud = kit.hud(root, [
      { id: 'time', label: 'Lap', value: '0:00.0' },
      { id: 'last', label: 'Last', value: '–' },
      { id: 'best', label: 'Best', value: '–' },
    ]);
    const timeLabel = hud.el.querySelector('.kit-hud__label');
    const overlay = kit.overlay(root);
    /** One short message at a time, low down where it covers neither the road nor the pace notes. */
    let telling = 0;
    function tell(text, ms = 1600) {
      clearTimeout(telling);
      tellEl.textContent = text;
      tellEl.hidden = false;
      telling = setTimeout(() => (tellEl.hidden = true), ms);
    }

    let view;
    try {
      view = Rally.makeView(THREE, canvas);
    } catch (error) {
      console.warn('[rally] WebGL unavailable', error);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'This game needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return undefined;
    }
    view.calm = calm;
    view.camera = prefs.camera;
    view.weather = prefs.weather;
    const sound = Rally.makeSound();

    // ================================================================ the picture: full, light or plain
    const gpu = (() => {
      const gl = view.renderer.getContext();
      const more = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    })();
    // Without a graphics chip the real picture takes seconds. ?fancy asks for it all the same.
    const chip = !/swiftshader|llvmpipe|softpipe|basic render|software/i.test(gpu) || /[?&]fancy\b/.test(location.search);
    const PICTURES = { full: 'Full', light: 'Lighter', plain: 'Plain' };
    const wanted = () => (PICTURES[prefs.picture] ? prefs.picture : chip ? 'full' : 'plain');
    let picture = 'plain';
    let skin = null;
    async function loadSkin() {
      const files = ['shaders', 'looks', 'livery', 'wood', 'spray', 'real', 'art-car', 'art-ground', 'art-plants'];
      await Promise.all([...files.map((name) => kit.script(`${HERE}real/${name}.js`)), document.fonts.load('700 40px "Archivo Narrow"')]);
      if (signal.aborted) return;
      const next = Rally.makeReal(THREE, view);
      await next.ready;
      if (signal.aborted) next.close();
      else skin = next;
    }
    async function setPicture(id) {
      if (id !== 'plain' && !skin) {
        waitEl.textContent = 'Planting trees';
        waitEl.hidden = false;
        try {
          await loadSkin();
        } catch (error) {
          console.info('[rally] the real picture', error);
          id = 'plain';
          tell(REFUSED, 5000);
        }
        waitEl.hidden = true;
        if (signal.aborted) return;
      }
      picture = id;
      if (id === 'plain') view.wear(null);
      else {
        skin.level = id;
        skin.livery(prefs.paint);
        view.wear(skin);
        view.resize();
      }
    }
    let turned = false; // the next picture is the first one in this weather
    const REFUSED = 'This PC cannot show the real picture, so this is the plain one';
    /** Draw once while nothing moves, or for the first time in another weather. A shader that this PC refuses only shows then. */
    function still(dt = 0, spare = 0) {
      turned = false;
      view.frame(dt, car, spare);
      if (!view.skin || !skin.broken) return;
      console.info('[rally] this PC refused a shader, so this is the plain picture');
      picture = 'plain';
      view.wear(null);
      view.frame(0, car);
      tell(REFUSED, 5000);
    }

    // ================================================================ the car on its road
    const roads = {};
    let stage = null;
    const under = (x, z, out) => stage.ground(x, z, out);
    under.long = (x, z, out) => stage.ground.long(x, z, out);
    under.short = (x, z, out) => stage.ground.short(x, z, out);
    const car = Rally.makeCar(under);
    car.obstacles = (x, z) => stage.obstacles(x, z);
    car.brakes = BRAKES[prefs.brakes];
    car.grip = GRIPS[prefs.grip];
    const driver = Rally.makeDriver(car, { steering: prefs.steering, feet: prefs.feet, gears: prefs.gears });
    const record = Rally.makeRecorder(car, (i) => (i >= 0 && stage.within[i] >= 0 ? stage.sections[stage.within[i]].id : null));
    const panel = Rally.makePanel(container, { car, record, signal, storage, onChange: () => (run.counts = false) });

    const tape = Rally.makeTape({
      canvas, car, driver,
      about: () => ({ road: stage.id, override: stage.override, weather: stage.weather, picture, brakes: prefs.brakes, grip: prefs.grip, steering: driver.steering, feet: driver.feet, gears: driver.gears, camera: view.camera, scale: view.scale, tune: JSON.parse(JSON.stringify(panel.tune)) }),
      gpu: () => gpu,
    });

    let mode = 'menu'; // menu | count | drive | paused | done
    const run = { time: 0, last: null, s: 0, gone: 0, counts: true, started: false, count: 0 };
    let spare = 0; // seconds not yet driven
    let marked = null; // a spot to come back to
    let away = 0; // seconds stuck, upside down or lost

    const clock = (t) => `${Math.floor(t / 60)}:${(t % 60 < 10 ? '0' : '') + (Math.floor((t % 60) * 10) / 10).toFixed(1)}`;
    // Each kind of brakes and grip has best times of its own. Those from before there was a choice belong to the real ones.
    // Rain too: it takes grip away. The other kinds of weather only look different.
    const wet = () => !!WEATHER[stage.weather].wet;
    const bestKey = () => ['best', stage.id, stage.override || 'built', ...[prefs.brakes, prefs.grip].filter((id) => id !== 'real'), ...(wet() ? ['rain'] : [])].join(':');
    function showBest() {
      const best = storage.get(bestKey(), null);
      hud.set('best', best == null ? '–' : clock(best));
      hud.set('last', run.last == null ? '–' : clock(run.last));
    }

    function openRoad() {
      if (!stage || stage.id !== prefs.road) {
        stage = roads[prefs.road] ||= Rally.makeStage(STAGES[prefs.road]);
        stage.override = null;
        stage.weather = prefs.weather;
        lay(prefs.surface, false);
        view.show(stage);
        run.last = null;
        marked = null;
      } else lay(prefs.surface);
      timeLabel.textContent = stage.closed ? 'Lap' : 'Time';
    }
    /** Make the whole road one surface, or put back what it was built with. */
    function lay(id, paint = true) {
      prefs.surface = id;
      keep();
      const next = id === 'built' ? null : id;
      if (next) panel.surface = next; // the workshop shows the tyres for what is on the road
      if (stage.override === next) return;
      stage.override = next;
      run.last = null;
      run.counts = false;
      if (paint) view.paint();
      showBest();
    }

    /** Another kind of weather, at once. A lap that was partly in the rain is not kept. */
    function turn(id) {
      if (id === stage.weather) return;
      const before = wet();
      prefs.weather = stage.weather = id;
      keep();
      view.weather = id;
      turned = true;
      if (wet() === before) return;
      run.last = null;
      if (run.time > 0) run.counts = false;
      showBest();
    }

    /** Other 'brakes' or 'grip', also in the middle of a lap; that lap is then not kept. */
    const SETS = { brakes: BRAKES, grip: GRIPS };
    function fit(what, id) {
      if (id === prefs[what]) return;
      prefs[what] = id;
      keep();
      car[what] = SETS[what][id];
      run.last = null;
      if (run.time > 0) run.counts = false;
      showBest();
    }
    function next(what) {
      const all = Object.keys(SETS[what]);
      fit(what, all[(all.indexOf(prefs[what]) + 1) % all.length]);
      const { name, about } = car[what];
      tell(what === 'grip' ? `Grip: ${name.toLowerCase()}, ${about}` : `${name} brakes: ${about}`, 2600);
    }

    /** To the start line, standing. */
    function toStart() {
      const p = stage.at(stage.closed ? -12 : 14);
      put(p);
      Object.assign(run, { time: 0, s: p.s, gone: 0, counts: true, started: false });
      record.clear();
      hud.set('time', '0:00.0');
      showBest();
      notes(true);
    }
    function put(p) {
      car.place(p.x, p.z, p.heading);
      driver.reset();
      view.cut = true;
      spare = 0;
      away = 0;
      say(null);
    }
    function backOnRoad() {
      const p = stage.at(run.s);
      put(p);
      if (mode !== 'drive') return;
      if (stage.closed) run.counts = false;
      else {
        run.time += 5;
        tell('Back on the road: 5 seconds');
      }
    }
    function mark() {
      marked = { car: car.save(), s: run.s, gear: driver.reverse };
      tell('Spot marked. G brings you back here at this speed');
    }
    function toMark() {
      if (!marked) {
        tell('Press F on the way into a corner first');
        return;
      }
      car.load(marked.car);
      driver.reset();
      Object.assign(run, { s: marked.s, counts: false });
      view.cut = true;
      spare = 0;
    }

    // ================================================================ menus
    const KEYS = [
      ['Arrows or W A S D', 'Drive. Hold Down at a standstill to reverse'], ['Space', 'Handbrake'], ['1 to 8', `The road becomes ${PICK.map((id) => SURFACES[id].name.toLowerCase()).join(', ')}`], ['0', 'The road as it was built'],
      ['B', `Brakes: ${Object.values(BRAKES).map((b) => b.name.toLowerCase()).join(', ')}`], ['H', `Grip in corners: ${Object.values(GRIPS).map((g) => g.name.toLowerCase()).join(', ')}`], ['N', `Weather: ${Object.values(WEATHER).map((w) => w.name.toLowerCase()).join(', ')}`], ['F and G', 'Mark a spot, and come back to it at the same speed'], ['V', 'Record the drive, and stop to save it as a file'], ['X', 'While recording: the car just did something wrong'], ['T', 'Workshop: tyres and sliders'], ['C', 'Camera'], ['R', 'Back on the road'], ['Backspace', 'Start again'], ['Q and E', 'Gears, when manual'], ['M', 'Sound'], ['P or Esc', 'Pause'],
    ];
    const keyTable = () => h('dl', { class: 'rl-keys' }, KEYS.map(([k, what]) => h('div', {}, h('dt', {}, k), h('dd', {}, what))));

    function menu() {
      if (tape.on || tape.full) return saveTape(menu);
      mode = 'menu';
      loop.stop();
      sound.hush();
      openRoad();
      toStart();
      view.resize();
      still();
      readouts();
      overlay.show({
        kicker: 'Early build',
        title: 'In Progress Rally Game',
        text: 'One car, eight kinds of ground. Arrows or WASD to drive, Space for the handbrake, B for other brakes, H for more or less grip, N for the weather, and 1 to 8 change the road while you drive. P shows all the keys.',
        options: [
          {
            id: 'road', label: 'Road', value: prefs.road,
            choices: Object.values(STAGES).map((s) => ({ value: s.id, label: s.name })),
            onChange(v) {
              prefs.road = v;
              prefs.surface = v !== 'loop' ? 'built' : prefs.surface === 'built' ? 'hardpack' : prefs.surface;
              keep();
              menu();
            },
          },
          {
            id: 'weather', label: 'Weather (N)', value: prefs.weather,
            choices: Object.entries(WEATHER).map(([id, w]) => ({ value: id, label: w.name })),
            onChange(v) {
              turn(v);
              still();
            },
          },
          {
            id: 'surface', label: 'Surface', value: prefs.surface,
            choices: [{ value: 'built', label: prefs.road === 'mixed' ? 'As built: all of them' : 'As built' }, ...PICK.map((id) => ({ value: id, label: SURFACES[id].name }))],
            onChange(v) {
              lay(v);
              view.frame(0, car);
            },
          },
          {
            id: 'brakes', label: 'Brakes (B)', value: prefs.brakes,
            choices: Object.entries(BRAKES).map(([id, b]) => ({ value: id, label: b.name })),
            onChange: (v) => fit('brakes', v),
          },
          {
            id: 'grip', label: 'Grip (H)', value: prefs.grip,
            choices: Object.entries(GRIPS).map(([id, g]) => ({ value: id, label: g.name })),
            onChange: (v) => fit('grip', v),
          },
        ],
        buttons: [
          { label: 'Drive', primary: true, onClick: () => start() },
          { label: 'Drive and record', onClick: () => start(true) },
          { label: 'Settings', onClick: () => settings(menu) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    function settings(back) {
      const pick = (id, label, choices, then) => ({
        id, label, value: prefs[id], choices: choices.map((c) => (Array.isArray(c) ? { value: c[0], label: c[1] } : { value: c, label: c })),
        onChange(v) {
          prefs[id] = v;
          keep();
          if (then) then(v);
        },
      });
      const help = [['full', 'Full'], ['some', 'Some'], ['off', 'Off']];
      overlay.show({
        title: 'Settings',
        text: 'Steering help on Full straightens every slide for you. On Some the car goes on turning when you let go, and you catch it with the other key. Off is meant for a gamepad: on the keys the car will spin.',
        options: [
          pick('steering', 'Steering help', help, (v) => (driver.steering = v)),
          pick('feet', 'Pedal help', help, (v) => (driver.feet = v)),
          pick('gears', 'Gears', [['auto', 'Automatic'], ['manual', 'Manual (Q and E)']], (v) => (driver.gears = v)),
          pick('camera', 'Camera (C)', [['chase', 'Behind'], ['far', 'Further back'], ['bonnet', 'Bonnet']], (v) => {
            view.camera = v;
            view.cut = true;
            view.frame(0, car);
          }),
          {
            id: 'picture', label: 'Picture', value: picture, choices: Object.entries(PICTURES).map(([value, label]) => ({ value, label })),
            async onChange(v) {
              prefs.picture = v;
              keep();
              view.scale = 1;
              await setPicture(v);
              if (!signal.aborted) still();
            },
          },
          ...(picture === 'plain' ? [] : [pick('paint', 'Paint', Object.entries(Rally.PAINTS).map(([id, q]) => [id, q.name]), (v) => {
            skin.livery(v);
            view.frame(0, car);
          })]),
          pick('units', 'Speed', ['km/h', 'mph'], (v) => (unitEl.textContent = v)),
          pick('sound', 'Sound (M)', [['off', 'Off'], ['on', 'On']], hear),
        ],
        buttons: [{ label: 'Done', primary: true, onClick: back }],
      });
    }
    function hear() {
      sound.on = prefs.sound === 'on';
      if (mode !== 'drive' && mode !== 'count') sound.hush();
    }
    function pause() {
      if (mode !== 'drive' && mode !== 'count') return;
      mode = 'paused';
      loop.stop();
      sound.hush();
      overlay.show({
        title: 'Paused',
        content: keyTable(),
        buttons: [
          { label: 'Go on', primary: true, onClick: resume },
          { label: 'Start again', onClick: () => start() },
          { label: 'Settings', onClick: () => settings(paused) },
          { label: 'Change road', onClick: menu },
        ],
      });
    }
    function paused() {
      mode = 'drive';
      pause();
    }
    function resume() {
      overlay.hide();
      mode = run.count > 0 ? 'count' : 'drive';
      sound.wake();
      loop.start();
    }
    function start(record = false) {
      overlay.hide();
      if (record) tape.start();
      tellEl.hidden = true;
      toStart();
      panel.open = prefs.panel;
      hear();
      sound.wake();
      run.count = stage.closed ? 0 : 3;
      car.hold = run.count > 0;
      mode = run.count > 0 ? 'count' : 'drive';
      view.resize();
      loop.start();
      if (record) tell(TAPING, 4000);
      else if (stage.sections.length && !panel.open) tell('Press T to see what each tyre is doing', 3200);
    }
    // ================================================================ the recording
    const TAPING = 'Recording. Press X every time the car does something wrong, and V to stop';
    function tapeKey() {
      if (tape.on || tape.full) return saveTape(paused);
      tape.start();
      tell(TAPING, 4000);
      showTape();
    }
    function flag() {
      if (tape.on) tell(`Marked as wrong: ${tape.flag()}`, 1200);
    }
    let taped = '';
    function showTape() {
      const text = mode === 'paused' ? '' : tape.on ? `Recording ${clock(tape.seconds).slice(0, -2)}${tape.flags ? `, ${tape.flags} marked` : ''}. X: that was wrong. V: stop` : tape.full ? 'The recording is full. V: save it' : '';
      if (text === taped) return;
      taped = text;
      tapeEl.textContent = text;
      tapeEl.hidden = !text;
      tapeEl.classList.toggle('is-on', tape.on);
    }
    /** Stop, ask what was wrong with the car, and hand over the file. back: where to go afterwards. */
    function saveTape(back) {
      tape.stop();
      mode = 'paused';
      loop.stop();
      sound.hush();
      showTape();
      const { name } = tape;
      const words = h('textarea', { class: 'rl-text rl-words', rows: '4', 'aria-label': 'What was wrong with the car' });
      const said = h('p', { class: 'rl-about', role: 'status' });
      const done = () => {
        tape.clear();
        showTape();
        back();
      };
      const ask = () => overlay.show({
        title: 'Save the recording',
        text: 'What did the car do, and what did you want it to do? A few words are enough. They go into the file.',
        content: h('div', { class: 'rl-result' }, words, said),
        stats: [['Length', clock(tape.seconds)], ['Pictures', String(tape.pictures)], ['Marked', String(tape.flags)]],
        buttons: [{ label: 'Save file', primary: true, onClick: save }, { label: 'Throw it away', onClick: done }],
      });
      async function save() {
        said.textContent = 'Writing the file…';
        try {
          const size = await handOver(words.value.trim());
          overlay.show({
            title: 'Recording saved',
            text: `${name} (${size}) is in your Downloads folder, or wherever this browser saves files. Send that file as it is.`,
            buttons: [{ label: 'Go on', primary: true, onClick: done }, { label: 'Save it again', onClick: ask }],
          });
        } catch (error) {
          console.warn('[rally] recording', error);
          said.textContent = `The file could not be written: ${error.message}`;
        }
      }
      ask();
      words.focus();
    }
    async function handOver(words) {
      const { name } = tape;
      const blob = await tape.file(words);
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return blob.size > 1e6 ? `${(blob.size / 1e6).toFixed(1)} MB` : `${Math.ceil(blob.size / 1000)} KB`;
    }

    function finish() {
      mode = 'done';
      loop.stop();
      sound.hush();
      tape.stop();
      const counts = run.counts && !panel.tuned;
      const { best, isNew } = counts ? kit.best(storage, bestKey(), run.time, { lowerIsBetter: true }) : { best: storage.get(bestKey(), null), isNew: false };
      run.last = run.time;
      showBest();
      overlay.show({
        kicker: isNew ? 'Best time' : 'Finish',
        title: clock(run.time),
        text: counts ? null : panel.tuned ? 'The workshop settings are not the normal ones, so this time is not kept.' : 'This run is not kept: it left out part of the road, or the surface, the brakes or the grip changed on the way.',
        content: stage.sections.length ? contactTable() : null,
        stats: best == null ? [] : [['Best', clock(best)]],
        buttons: tape.full ? [{ label: 'Save the recording', primary: true, onClick: () => saveTape(menu) }] : [{ label: 'Again', primary: true, onClick: () => start() }, { label: 'Change road', onClick: menu }],
      });
    }

    /** How each tyre stayed on the ground, section by section, against the last time. */
    function contactTable() {
      const key = `contact:${stage.id}:${stage.override || 'built'}${wet() ? ':rain' : ''}`;
      const before = storage.get(key, {});
      const now = {};
      const percent = (v) => Math.round(v * 100);
      const rows = [];
      const lines = ['section, km/h, on the ground % (front left, front right, rear left, rear right), load spread, longest hop ms'];
      for (const q of stage.sections) {
        const tyres = record.report(q.id);
        if (!tyres || tyres.some((t) => t.time < 0.5)) {
          rows.push(h('tr', {}, h('th', { scope: 'row' }, q.name), h('td', { colspan: 7 }, 'not driven')));
          continue;
        }
        const down = tyres.map((t) => percent(t.down));
        const speed = Math.round((tyres[0].speed + tyres[1].speed) / 2);
        const spread = tyres.reduce((sum, t) => sum + t.spread, 0) / 4;
        const hop = Math.round(Math.max(...tyres.map((t) => t.hop)) * 1000);
        now[q.id] = down;
        lines.push([q.name, speed, down.join(' '), spread.toFixed(2), hop].join(', '));
        const old = before[q.id];
        const change = (v, i) => (old && v !== old[i] ? `${v > old[i] ? '+' : '−'}${Math.abs(v - old[i])}` : '');
        rows.push(
          h('tr', { title: q.about }, h('th', { scope: 'row' }, q.name), h('td', {}, String(Math.round(speed * (prefs.units === 'mph' ? 0.621371 : 1)))), down.map((v, i) => h('td', {}, `${v}%`, h('small', {}, change(v, i)))), h('td', {}, spread.toFixed(2)), h('td', {}, hop < 2 ? '–' : `${hop} ms`)),
        );
      }
      storage.set(key, { ...before, ...now });
      const heads = [prefs.units, 'Front left', 'Front right', 'Rear left', 'Rear right', 'Load spread', 'Longest hop'];
      const text = h('textarea', { class: 'rl-text', rows: '5', readonly: '', hidden: true, 'aria-label': 'Contact numbers' });
      const copy = h('button', {
        class: 'rl-btn', type: 'button',
        async onclick() {
          text.value = [`Rally, ${stage.name}, ${stage.override || 'as built'}, ${stage.weather}`, ...lines, `brakes: ${prefs.brakes}`, `grip: ${prefs.grip}`, `settings: ${panel.settings}`].join('\n');
          try {
            await navigator.clipboard.writeText(text.value);
            copy.textContent = 'Copied';
          } catch {
            text.hidden = false;
            text.select();
          }
        },
      }, 'Copy these numbers');
      return h(
        'div', { class: 'rl-result' },
        h('table', { class: 'rl-contact' }, h('caption', { class: 'rl-about' }, 'Share of the time each tyre was on the ground. Small numbers: the change since your last run.'), h('thead', {}, h('tr', {}, h('th', {}, ''), heads.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows)),
        h('p', { class: 'rl-about' }, 'Load spread is how much the load on a tyre jumps about. From about 0.3 it starts to leave the ground.'),
        copy, text,
      );
    }

    // ================================================================ keys and gamepad
    let was = [];
    const keys = kit.keyboard(signal, (event) => {
      const c = event.code;
      if (event.repeat) return;
      if (mode === 'paused' && overlay.el.querySelector('.kit-title')?.textContent === 'Paused' && (c === 'Escape' || c === 'KeyP')) return resume();
      if (mode !== 'drive' && mode !== 'count') return;
      if (c === 'KeyX') return flag();
      if (c === 'KeyV') {
        event.preventDefault(); // or it is typed into the box that opens
        return tapeKey();
      }
      if (/^Key[A-Z]$|^Digit|^Backspace$|^Escape$/.test(c) && !/^Key[WASD]$/.test(c)) tape.note('key', c); // the rest is in every frame
      if (c === 'Escape' || c === 'KeyP') return pause();
      if (c === 'KeyC') nextCamera();
      else if (c === 'KeyB') next('brakes');
      else if (c === 'KeyH') next('grip');
      else if (c === 'KeyN') nextWeather();
      else if (c === 'KeyM') {
        prefs.sound = prefs.sound === 'on' ? 'off' : 'on';
        keep();
        hear();
        tell(`Sound ${prefs.sound}`);
      } else if (c === 'KeyT') {
        panel.open = prefs.panel = !panel.open;
        keep();
        view.resize();
      } else if (c === 'Backspace') {
        event.preventDefault();
        start();
      } else if (mode !== 'drive') return;
      else if (c === 'KeyR') backOnRoad();
      else if (c === 'KeyF') mark();
      else if (c === 'KeyG') toMark();
      else if (c === 'KeyE') gear(1);
      else if (c === 'KeyQ') gear(-1);
      else if (/^Digit[0-8]$/.test(c)) {
        const id = c === 'Digit0' ? 'built' : PICK[+c[5] - 1];
        lay(id);
        tell(id === 'built' ? 'The road as it was built' : SURFACES[id].name);
      }
    });
    kit.onHide(signal, pause);
    function nextCamera() {
      const all = ['chase', 'far', 'bonnet'];
      view.camera = prefs.camera = all[(all.indexOf(view.camera) + 1) % 3];
      view.cut = true;
      keep();
    }
    function nextWeather() {
      const all = Object.keys(WEATHER);
      turn(all[(all.indexOf(stage.weather) + 1) % all.length]);
      const { name, about } = WEATHER[stage.weather];
      tell(`${name}: ${about[0].toLowerCase()}${about.slice(1)}`, 2600);
    }
    function gear(by) {
      if (prefs.gears === 'manual') car.shift(car.gearTo + by);
    }

    const raw = { steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false };
    function hands() {
      raw.steer = (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0) - (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0);
      raw.throttle = keys.isDown('ArrowUp', 'KeyW') ? 1 : 0;
      raw.brake = keys.isDown('ArrowDown', 'KeyS') ? 1 : 0;
      raw.handbrake = keys.isDown('Space') ? 1 : 0;
      raw.analog = false;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = [...pads].find((p) => p && p.connected && p.mapping === 'standard');
      if (!pad) return;
      const down = pad.buttons.map((b) => b.pressed);
      const hit = (i) => down[i] && !was[i];
      const x = pad.axes[0] || 0;
      const side = Math.max(0, (Math.abs(x) - 0.1) / 0.9);
      const gas = pad.buttons[7] ? pad.buttons[7].value : 0;
      const stop = pad.buttons[6] ? pad.buttons[6].value : 0;
      // The pad takes over while it is being used, and leaves the keys alone when it lies on the desk.
      if (side > 0 || gas > 0.05 || stop > 0.05 || down[0]) {
        raw.analog = true;
        if (!raw.steer) raw.steer = -Math.sign(x) * side ** 1.4;
        raw.throttle = Math.max(raw.throttle, gas);
        raw.brake = Math.max(raw.brake, stop);
        raw.handbrake = Math.max(raw.handbrake, down[0] ? 1 : 0);
      }
      // Three decimals, so that a recording has exactly what the car was given.
      if (raw.analog) for (const k of ['steer', 'throttle', 'brake']) raw[k] = Math.round(raw[k] * 1000) / 1000;
      if (hit(5)) gear(1);
      if (hit(4)) gear(-1);
      if (hit(3)) nextCamera();
      if (hit(2)) next('brakes');
      if (hit(1)) next('grip');
      if (hit(8) && mode === 'drive') backOnRoad();
      was = down;
      if (hit(9)) pause();
    }

    // ================================================================ pace notes
    const SVG = 'http://www.w3.org/2000/svg';
    /** An arrow that bends as much as the corner does. */
    function arrow(note) {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 48 48');
      const path = document.createElementNS(SVG, 'path');
      if (note.type === 'crest') path.setAttribute('d', 'M6 34 Q24 6 42 34');
      else if (note.type === 'rough') path.setAttribute('d', 'M5 28 Q9 14 14 28 T24 28 T34 28 T43 28');
      else {
        const turn = (note.hairpin ? 175 : [0, 118, 92, 72, 52, 34, 20][note.grade]) * (Math.PI / 180);
        const side = -note.dir;
        const r = note.hairpin ? 9 : 15;
        // up, round, and on
        const x0 = 24 - side * (note.hairpin ? 9 : 7);
        const end = [x0 + side * r * (1 - Math.cos(turn)), 25 - r * Math.sin(turn)];
        const on = note.hairpin ? 9 : 11;
        const tip = [end[0] + side * Math.sin(turn) * on, end[1] - Math.cos(turn) * on];
        const back = (a) => {
          const dir = Math.atan2(-Math.cos(turn), side * Math.sin(turn)) + Math.PI + a;
          return `${tip[0] + Math.cos(dir) * 10} ${tip[1] + Math.sin(dir) * 10}`;
        };
        path.setAttribute('d', `M${x0} 44 L${x0} 25 A${r} ${r} 0 0 ${side > 0 ? 1 : 0} ${end[0]} ${end[1]} L${tip[0]} ${tip[1]} M${back(0.6)} L${tip[0]} ${tip[1]} L${back(-0.6)}`);
      }
      svg.append(path);
      return svg;
    }
    const called = (n) => (n.type === 'rough' ? n.name : n.type === 'crest' ? (n.jump ? 'Jump' : 'Crest') : n.hairpin ? 'Hairpin' : `${n.dir > 0 ? 'Left' : 'Right'} ${n.grade}${n.long ? ' long' : ''}`);
    let noted = '';
    const warning = Rally.makeWarning();
    function notes(fresh) {
      const reach = 60 + car.speed * 5;
      const list = [];
      const { length } = stage;
      for (const round of stage.closed ? [0, length] : [0]) {
        for (const n of stage.notes) {
          const far = n.s + round - run.s;
          if (n.end + round - run.s > (n.type === 'corner' ? 12 : 0) && far < reach && list.length < 3) list.push([n, far]);
        }
      }
      // The corner to brake for turns red, and is always one of the three.
      const brake = mode === 'drive' ? warning.look(stage, car, run.s) : null;
      if (brake && !list.some(([n]) => n === brake)) list.splice(2, 1, [brake, (brake.s - run.s + (stage.closed ? length : 0)) % length]);
      const sign = list.map(([n]) => n.s).join();
      if (fresh || sign !== noted) {
        noted = sign;
        notesEl.replaceChildren(...list.map(([n]) => h('div', { class: `rl-note-card grade-${n.type === 'corner' ? n.grade : 'crest'}` }, arrow(n), h('strong', {}, called(n)), h('span', {}, ''))));
      }
      list.forEach(([n, far], i) => {
        const text = n === brake ? 'Brake' : far > 4 ? `${Math.max(10, Math.round(far / 10) * 10)} m` : 'now';
        notesEl.children[i].classList.toggle('is-brake', n === brake);
        const el = notesEl.children[i].lastChild;
        if (el.textContent !== text) el.textContent = text;
      });
    }

    // ================================================================ every frame
    let hint = null;
    function say(text) {
      if (text === hint) return;
      hint = text;
      hintEl.textContent = text || '';
      hintEl.hidden = !text;
    }
    function follow() {
      const here = stage.locate(car.x, car.z);
      if (here.i < 0) return;
      let ds = here.s - run.s;
      const L = stage.length;
      if (stage.closed) ds -= Math.round(ds / L) * L;
      if (Math.abs(ds) > 40 && run.started && run.counts) {
        run.counts = false;
        tell('You left out part of the road, so this one doesn’t count');
      }
      const before = run.s;
      run.s = here.s;
      const past = stage.sections.find((q) => before < q.to + 4 && here.s >= q.to + 4 && ds > 0);
      const tyres = past && record.report(past.id);
      if (tyres) tell(`${past.name}: tyres on the ground ${Math.round((tyres.reduce((sum, t) => sum + t.down, 0) / 4) * 100)}% of the time`, 2600);
      run.gone += ds;
      if (stage.closed) {
        // over the line, forwards
        if (before > L - 60 && here.s < 60 && ds > 0) {
          if (run.started && run.gone > L * 0.9) {
            run.last = run.time;
            if (run.counts && !panel.tuned) {
              const { isNew } = kit.best(storage, bestKey(), run.time, { lowerIsBetter: true });
              tell(`${clock(run.time)}${isNew ? ', your best' : ''}`, 2600);
            } else tell(`${clock(run.time)}, not kept`, 2600);
            showBest();
          }
          Object.assign(run, { started: true, time: 0, gone: 0, counts: true });
        }
      } else if (here.s > L - 12) finish();
    }

    let shownAt = 0;
    let slow = 0;
    let late = 0;
    let frames = 0;
    function frame(dt) {
      const began = performance.now();
      if (DEBUG && window.__rally.pilot) Object.assign(raw, window.__rally.pilot());
      else hands();
      if (mode !== 'drive' && mode !== 'count') return;
      if (mode === 'count') {
        run.count -= dt;
        countEl.hidden = false;
        countEl.textContent = String(Math.max(1, Math.ceil(run.count)));
        if (run.count <= 0) {
          run.count = 0;
          car.hold = false;
          run.started = true;
          mode = 'drive';
          countEl.textContent = 'Go';
          setTimeout(() => (countEl.hidden = true), 700);
        } else raw.handbrake = 1;
      }
      spare += dt;
      let steps = Math.floor(spare / DT);
      spare -= steps * DT;
      tape.before(raw, dt, steps);
      while (steps-- > 0) {
        car.step(driver.step(raw));
        if (mode === 'drive') record.step();
      }
      if (mode === 'drive') {
        if (run.started) run.time += dt;
        follow();
        if (mode !== 'drive') return;
      }
      for (const e of car.events) {
        if (e.type === 'land' || e.type === 'hit') view.shake = Math.max(view.shake, Math.min(1.4, e.force * (e.type === 'hit' ? 1.6 : 0.7)));
        if (e.type !== 'shift' && e.type !== 'limiter') tape.note(e.type, Math.round(e.force * 100) / 100);
      }
      sound.frame(car, dt, wet());
      car.events.length = 0;
      if (turned) still(dt, spare);
      else view.frame(dt, car, spare);
      const here = stage.locate(car.x, car.z);
      tape.after({ s: here.s, d: here.i < 0 ? 99 : here.d, time: run.time, work: performance.now() - began });

      // upside down, lost, or going nowhere with the foot down
      const lost = run.s < 0 || here.i < 0;
      away = car.onRoof || lost || (car.speed < 0.8 && raw.throttle > 0.5 && mode === 'drive') ? away + dt : 0;
      say(away > 1.6 ? 'Press R to get back on the road' : null);

      shownAt += dt;
      if (shownAt > 0.05) {
        shownAt = 0;
        readouts();
      }
      if (!DEBUG) {
        slow += dt;
        if (++frames === 50) {
          // Twice in a row, because another program can be busy for a second. Not when it is hardly moving.
          late = slow / frames > 1 / 42 ? late + 1 : 0;
          if (late > 1 || slow / frames > 1 / 28) {
            late = 0;
            ease();
          }
          slow = frames = 0;
        }
      }
    }
    /** A slow PC: a lighter picture, then fewer pixels, rather than fewer pictures a second. Driving needs the pictures. */
    let eased = false;
    function ease() {
      if (picture === 'full' && !prefs.picture) {
        // The player did not choose Full, so it starts with the lighter one next time as well.
        prefs.picture = picture = skin.level = 'light';
        keep();
        view.resize();
      } else if (view.scale > 0.45) {
        view.scale *= 0.8;
        view.resize();
      } else if (picture !== 'plain' && !eased) {
        eased = true;
        tell(`This PC is too slow for this picture. Pause, Settings, Picture: ${picture === 'full' ? 'Lighter or Plain' : 'Plain'}`, 6000);
      }
    }
    let was2 = '';
    function readouts() {
      const v = car.speed * (prefs.units === 'mph' ? 2.23694 : 3.6);
      speedEl.textContent = String(Math.round(v));
      gearEl.textContent = car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
      revEl.style.transform = `scaleX(${clamp((car.rpm - 900) / 6500)})`;
      cluster.classList.toggle('is-high', car.rpm > 6500);
      hud.set('time', clock(run.time));
      const w = car.wheels.find((q) => q.down);
      const s = w && w.g.surface;
      const name = s ? (s.t > 0.5 ? s.b : s.a) : null;
      const text = name ? name.name : 'In the air';
      if (text !== was2) {
        was2 = text;
        underEl.textContent = text;
        underEl.style.setProperty('--rl-tone', name ? Rally.COLOURS[name.id][0] : '#ffffff');
      }
      const laid = stage.override && wet() ? IN_RAIN[stage.override] || stage.override : stage.override;
      if (laid) panel.surface = laid;
      else if (name && (PICK.includes(name.id) || Object.values(IN_RAIN).includes(name.id))) panel.surface = name.id;
      notes();
      showTape();
      panel.frame(driver);
    }

    await setPicture(wanted());
    if (signal.aborted) {
      sound.close();
      view.close();
      return undefined;
    }
    const loop = kit.loop(signal, frame);
    const observer = new ResizeObserver(() => {
      view.resize();
      if (!loop.running) view.frame(0, car);
    });
    menu();
    observer.observe(canvas);

    if (DEBUG) {
      window.__rally = {
        car, driver, view, panel, record, run, raw, sound, prefs, tape, start, menu, frame, lay, turn, setPicture, put, readouts, loop,
        pilot: null, // () => ({ steer, throttle, brake, handbrake }): tests drive with this
        get stage() {
          return stage;
        },
        get mode() {
          return mode;
        },
        get picture() {
          return picture;
        },
      };
    }
    return () => {
      clearTimeout(telling);
      loop.stop();
      observer.disconnect();
      tape.stop();
      if (tape.full) handOver('').catch(() => {}); // left in the middle of a recording: it is not lost
      sound.close();
      view.close();
      if (skin) skin.close();
    };
  },
});
