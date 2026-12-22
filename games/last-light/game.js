// Last Light: menus, controls, readouts and the run itself.
// The rules are in sim.js, the numbers in data.js, the maps in world.js and the drawing in view.js and shapes.js.
WorkGames.registerGame('last-light', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const base = 'games/last-light/';
    root.classList.add('lt');
    await Promise.all([
      kit.css(`${base}style.css`),
      kit.script('games/_shared/vendor/three.min.js'),
      kit.script(`${base}data.js`),
      kit.script(`${base}world.js`),
      kit.script(`${base}shapes.js`),
      kit.script(`${base}icons.js`),
    ]);
    await Promise.all([kit.script(`${base}sim.js`), kit.script(`${base}view.js`)]);
    if (signal.aborted) return undefined;

    const { WORLDS, WEATHER, WEAPONS, FUSIONS, PASSIVES, FOES, PLAYER, xpNeeded } = window.LastLightData;
    const { create, carryFrom } = window.LastLightSim;
    const debug = /[?&]debug\b/.test(location.search);
    const icon = (id) => window.LastLightIcons.icon(id, FUSIONS);
    const KINDS = ['planet', 'caves', 'station'];
    const CLIMB = [
      { kind: 'planet', line: 'You came down hard. Wake three monoliths and the ground will open.' },
      { kind: 'caves', line: 'Under the surface. Start three engines and the old lift will run.' },
      { kind: 'station', line: 'The lift stops at the station that shot you down.' },
    ];

    let prefs = { world: 'planet', graphics: 'auto', dots: 'full', shake: 'on', scale: 1, ...storage.get('prefs', {}) };
    const savePrefs = () => storage.set('prefs', prefs);
    const records = storage.get('worlds', {});
    const recordOf = (k) => ({ wins: 0, best: 0, tries: 0, far: 0, ...records[k] });
    const unlocked = () => KINDS.every((k) => recordOf(k).wins > 0);

    // ================================================================ page
    const canvas = h('canvas', { class: 'lt-canvas' });
    const over = h('canvas', { class: 'lt-canvas lt-over' });
    const pen = over.getContext('2d');
    const bar = (name, label) => {
      const fill = h('i');
      const text = h('span', {}, label);
      return { el: h('div', { class: `lt-bar lt-bar--${name}` }, fill, text), fill, text };
    };
    const hp = bar('hp', 'Health');
    const lamp = bar('lamp', 'Lamp');
    const dash = bar('dash', 'Dash');
    const xp = bar('xp', 'Level 1');
    const build = h('div', { class: 'lt-build' });
    const goalText = h('strong');
    const goalNote = h('span');
    const goalFill = h('i');
    const goalBar = h('div', { class: 'lt-goal__bar' }, goalFill);
    const goalEl = h('div', { class: 'lt-goal' }, goalText, goalNote, goalBar);
    const clock = h('div', { class: 'lt-clock' });
    const mapCanvas = h('canvas', { class: 'lt-map', width: 300, height: 300 });
    const mapPen = mapCanvas.getContext('2d');
    const banner = h('div', { class: 'lt-banner', 'aria-live': 'polite' });
    const dashButton = h('button', { class: 'lt-dash', type: 'button', hidden: true }, 'Dash');
    const hud = h('div', { class: 'lt-hud', hidden: true }, xp.el, h('div', { class: 'lt-stats' }, hp.el, lamp.el, dash.el, build), goalEl, clock, mapCanvas);
    root.append(canvas, over, hud, banner, dashButton);
    const overlay = kit.overlay(root);

    let view;
    try {
      // Ask on a spare canvas first: Three.js fills the console with errors if there is no WebGL.
      const spare = document.createElement('canvas');
      const gl = spare.getContext('webgl2') || spare.getContext('webgl');
      if (!gl) throw new Error('no WebGL context');
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      view = window.LastLightView.View(canvas);
    } catch (error) {
      console.info('[last-light] WebGL unavailable', error);
      overlay.show({
        kicker: 'Last Light',
        title: '3D graphics are turned off',
        text: 'Last Light needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return undefined;
    }

    // ================================================================ graphics settings
    let slow = 0; // how long the frame rate has been poor
    const fit = () => {
      const w = root.clientWidth;
      const t = root.clientHeight;
      if (w < 2 || t < 2) return;
      const dpr = window.devicePixelRatio || 1;
      view.size(w, t, prefs.graphics === 'sharp' ? Math.min(2, dpr) : prefs.graphics === 'fast' ? 0.6 : prefs.scale);
      const k = Math.min(2, dpr);
      over.width = w * k;
      over.height = t * k;
      pen.setTransform(k, 0, 0, k, 0, 0);
    };
    function applyPrefs() {
      view.setDots({ full: 1, soft: 0.55, off: 0.1 }[prefs.dots]);
      fit();
    }
    const watcher = new ResizeObserver(fit);
    watcher.observe(root);
    signal.addEventListener('abort', () => watcher.disconnect());
    /** On Auto, draw fewer pixels when the PC can't keep up. */
    function watchSpeed(dt) {
      if (prefs.graphics !== 'auto' || prefs.scale <= 0.5) return;
      slow = Math.max(0, slow + (dt > 1 / 42 ? dt : -dt * 1.5));
      if (slow < 2.5) return;
      slow = 0;
      prefs.scale = Math.max(0.5, +(prefs.scale - 0.15).toFixed(2));
      savePrefs();
      fit();
    }

    // ================================================================ the run
    let S = null;
    let mode = 'menu'; // menu, play, cards, paused, over
    let climb = null; // { at, time } while on the Climb
    let took = {}; // damage taken, by what dealt it
    let marks = []; // when each landmark was finished
    let clockTime = 0;
    let menuTurn = 0;

    function begin(kind, { carry = null, tier = 0, seed, weather } = {}) {
      const wx = weather || WEATHER[kit.randInt(WEATHER.length)].id;
      S = create({ kind, seed: seed || 1 + kit.randInt(1e9), weather: kind === 'planet' ? wx : null, carry, tier });
      const colours = view.setRun(S);
      for (const [k, v] of Object.entries(colours)) root.style.setProperty(`--lt-${k}`, v);
      view.dist = { planet: 50, caves: 44, station: 40 }[kind];
      view.yaw = Math.PI / 4;
      marks = [];
      shown = {};
      drawBuild();
    }
    function play(kind, opts) {
      took = {};
      begin(kind, opts);
      mode = 'play';
      hud.hidden = false;
      overlay.hide();
      root.classList.remove('lt--menu');
      dashButton.hidden = !matchMedia('(pointer: coarse)').matches;
      const W = WORLDS[kind];
      if (kind === 'planet') {
        const w = WEATHER.find((q) => q.id === S.weather);
        announce(w.name, w.rule);
      } else announce(W.name, W.wake.line);
      root.focus({ preventScroll: true });
    }

    // ---------------------------------------------------------------- controls
    const pointer = { on: false, touch: false, x: 0, y: 0, x0: 0, y0: 0 };
    let wantDash = false;
    const keys = kit.keyboard(signal, (event) => {
      const { code } = event;
      if (mode === 'play') {
        if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') wantDash = !event.repeat || wantDash;
        if ((code === 'Escape' || code === 'KeyP') && !event.repeat) pause();
      } else if (mode === 'paused' && (code === 'Escape' || code === 'KeyP') && !event.repeat) resume();
      else if (mode === 'cards' && !event.repeat) {
        const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
        const m = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4'].indexOf(code);
        if (n >= 0 || m >= 0) choose(Math.max(n, m));
        if (code === 'KeyR') reroll();
      }
    });
    over.addEventListener(
      'pointerdown',
      (e) => {
        if (mode !== 'play') return;
        if (e.button === 2 || (e.pointerType !== 'mouse' && pointer.on)) {
          wantDash = true;
          return;
        }
        if (e.button !== 0) return;
        Object.assign(pointer, { on: true, id: e.pointerId, touch: e.pointerType !== 'mouse', x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY });
        over.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    over.addEventListener(
      'pointermove',
      (e) => {
        if (pointer.on && e.pointerId === pointer.id) {
          pointer.x = e.offsetX;
          pointer.y = e.offsetY;
        }
      },
      { signal },
    );
    for (const k of ['pointerup', 'pointercancel'])
      over.addEventListener(
        k,
        (e) => {
          if (e.pointerId === pointer.id) pointer.on = false;
        },
        { signal },
      );
    over.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    dashButton.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        wantDash = true;
      },
      { signal },
    );

    /** Which way to walk, turned from screen directions to map directions. */
    function steer() {
      let x = (keys.isDown('ArrowRight', 'KeyD') ? 1 : 0) - (keys.isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      let y = (keys.isDown('ArrowDown', 'KeyS') ? 1 : 0) - (keys.isDown('ArrowUp', 'KeyW') ? 1 : 0);
      if (!x && !y && pointer.on) {
        const [cx, cy] = pointer.touch ? [pointer.x0, pointer.y0] : [root.clientWidth / 2, root.clientHeight / 2];
        const dx = pointer.x - cx;
        const dy = pointer.y - cy;
        const d = Math.hypot(dx, dy);
        if (d > 12) {
          x = dx / d;
          y = dy / d;
        }
      }
      const out = { x: (x + y) * Math.SQRT1_2, z: (y - x) * Math.SQRT1_2, dash: wantDash };
      wantDash = false;
      return out;
    }

    // ---------------------------------------------------------------- what just happened
    let bannerOff = 0;
    function announce(title, text = '', long = 3.4) {
      banner.replaceChildren(h('strong', {}, title), text ? h('span', {}, text) : '');
      banner.classList.remove('is-on');
      void banner.offsetWidth; // restart the animation
      banner.classList.add('is-on');
      bannerOff = clockTime + long;
    }
    const goalLine = () => WORLDS[S.kind].goal;
    const HEAR = {
      hurt(e) {
        const who = e.from ? FOES[e.from.kind].name : 'Shots and hazards';
        took[who] = (took[who] || 0) + e.v;
        if (prefs.shake === 'on') view.bump(0.35);
      },
      slam: () => prefs.shake === 'on' && view.bump(0.6),
      wake: () => announce('Old ground', WORLDS[S.kind].wake.line, 2.4),
      hunted: () => announce('Hunted', 'You stayed too long. More are coming, and they pay little', 3.4),
      elite: () => announce('Something big', 'It carries a crate', 2.2),
      lowpower: () => announce('Lamp low', `Any unlit ${goalLine().thing} fills it once`, 2.8),
      acidsoon: () => announce('Acid coming', 'Get close to rock or ruins', 2.8),
      goal: () => announce(`Hold the ring`, `${goalLine().verb} the ${goalLine().thing}: standing here charges it, and so do kills`, 3.6),
      done(e) {
        marks.push(Math.round(S.time));
        if (e.n < e.need)
          announce(`${e.n} of ${e.need}`, S.kind === 'caves' ? 'The old machines are waking' : `Follow the arrow to the next ${goalLine().thing}`);
        else announce('That woke something', 'Get ready');
      },
      open: () => announce('A way opens', 'The engine has cut a path to the next one', 3),
      boss: (e) => announce(e.name, 'Finish it'),
      arena: () => announce('Locked in', 'The ring burns', 2.2),
      merge: () => announce('Golem', 'Shards left together join up', 2),
      fusion: (e) => announce(e.name, 'Two weapons become one'),
      bossdown: () => {
        announce('It is done');
        if (prefs.shake === 'on') view.bump(1);
      },
      level: drawBuild,
    };

    function step(dt) {
      const n = dt > 0.034 ? 2 : 1;
      const go = steer();
      for (let i = 0; i < n && S.state === 'play'; i++) {
        S.step(dt / n, go);
        go.dash = false;
        for (const e of S.events) if (HEAR[e.k]) HEAR[e.k](e);
      }
      if (S.state === 'levelup') showCards();
      else if (S.state === 'dead') finish(false);
      else if (S.state === 'won') finish(true);
    }

    // ================================================================ choosing upgrades
    let cardsAt = 0;
    const pairOf = (id) =>
      Object.values(FUSIONS)
        .filter((f) => f.from.includes(id))
        .map((f) => ({ f, other: f.from.find((x) => x !== id) }));
    function cardNote(c) {
      if (c.type === 'fusion') return `${WEAPONS[c.from[0]].name} + ${WEAPONS[c.from[1]].name}. Frees a slot.`;
      if (c.type === 'passive' || c.type === 'heal') return '';
      const pal = pairOf(c.id).find((p) => S.weapons[p.other]);
      if (pal) return `With ${WEAPONS[pal.other].name}, both at level ${PLAYER.maxLevel}: ${pal.f.name}`;
      return '';
    }
    /** What one more level changes, read straight from the numbers in data.js. */
    function gains(id, level) {
      const d = WEAPONS[id];
      const at = (k) => [d[k][level - 2], d[k][level - 1]];
      const out = [];
      for (const [k, name] of [
        ['dmg', 'Damage'],
        ['dps', 'Damage a second'],
      ])
        if (d[k]) out.push(`${name} ${at(k).join(' to ')}`);
      if (d.n && at('n')[0] !== at('n')[1]) out.push(id === 'ricochet' ? 'one more bounce' : id === 'coil' ? 'one more jump' : 'one more at a time');
      for (const [k, name] of [
        ['r', 'more reach'],
        ['len', 'longer'],
        ['stun', 'longer stun'],
      ])
        if (d[k]) out.push(`${Math.round((at(k)[1] / at(k)[0] - 1) * 100)}% ${name}`);
      if (d.cd) out.push(`fires ${Math.round((1 - at('cd')[1] / at('cd')[0]) * 100)}% sooner`);
      return `${out.join(', ')}.`;
    }
    function showCards() {
      mode = 'cards';
      cardsAt = performance.now();
      const what = (c) =>
        ({
          fusion: 'Fusion',
          path: `${c.of}: path`,
          weapon: c.level === 1 ? 'New weapon' : `Level ${c.level}`,
          passive: c.level === 1 ? 'New system' : `System level ${c.level}`,
          heal: 'Repair',
        })[c.type];
      const cards = h(
        'div',
        { class: 'lt-cards' },
        S.choices.map((c, i) => {
          const note = cardNote(c);
          return h(
            'button',
            { class: `lt-card lt-card--${c.type}`, type: 'button', onclick: () => choose(i) },
            h('span', { class: 'lt-card__key' }, String(i + 1)),
            h('span', { class: 'lt-card__icon' }, icon(c.id)),
            h('span', { class: 'lt-card__what' }, what(c)),
            h('strong', {}, c.name),
            h('span', { class: 'lt-card__info' }, c.type === 'weapon' && c.level > 1 ? gains(c.id, c.level) : c.info),
            note ? h('em', {}, note) : '',
          );
        }),
      );
      overlay.show({
        kicker: S.pending > 1 ? `${S.pending} to choose` : `Level ${S.level}`,
        title: S.choices.some((c) => c.type === 'path') ? 'Choose a path' : 'Choose an upgrade',
        content: h('div', {}, cards, matchMedia('(pointer: coarse)').matches ? '' : h('p', { class: 'lt-hint' }, 'Press 1, 2 or 3')),
        buttons: S.rerolls > 0 ? [{ label: `Deal again (${S.rerolls})`, onClick: reroll }] : [],
      });
      overlay.el.querySelector('.lt-card').focus({ preventScroll: true });
    }
    function choose(i) {
      // A short pause, so a key you were already holding doesn't pick for you.
      if (mode !== 'cards' || performance.now() - cardsAt < 220 || !S.choose(i)) return;
      drawBuild();
      overlay.hide();
      mode = 'play';
      wantDash = false;
    }
    function reroll() {
      if (mode === 'cards' && S.reroll()) showCards();
    }

    // ================================================================ readouts
    let shown = {};
    const put = (key, value, fn) => {
      if (shown[key] !== value) {
        shown[key] = value;
        fn(value);
      }
    };
    const pips = (n, max) =>
      h(
        'span',
        { class: 'lt-pips' },
        Array.from({ length: max }, (_, i) => h('i', { class: i < n ? 'on' : '' })),
      );
    function drawBuild() {
      if (!S) return;
      const slots = [];
      const guns = Object.entries(S.weapons);
      for (let i = 0; i < PLAYER.slots; i++) {
        const [id, w] = guns[i] || [];
        const name = id && (FUSIONS[id] || WEAPONS[id]).name;
        slots.push(
          h(
            'div',
            { class: `lt-slot${id ? '' : ' is-empty'}${w && w.fused ? ' is-fused' : ''}`, title: name || 'Empty' },
            id ? icon(id) : '',
            id && !w.fused ? pips(w.level, PLAYER.maxLevel) : '',
          ),
        );
      }
      const systems = Object.entries(S.passives).map(([id, n]) =>
        h('div', { class: 'lt-slot lt-slot--small', title: `${PASSIVES[id].name} ${n}` }, icon(id), pips(n, PLAYER.maxLevel)),
      );
      build.replaceChildren(h('div', { class: 'lt-slots' }, slots), h('div', { class: 'lt-slots' }, systems));
    }
    function readouts() {
      const p = S.player;
      const pct = (v) => `${Math.max(0, Math.min(100, v)).toFixed(0)}%`;
      put('hp', pct((p.hp / p.max) * 100), (v) => (hp.fill.style.width = v));
      put('hpt', `Health ${Math.ceil(p.hp)}`, (v) => (hp.text.textContent = v));
      put('lamp', pct(p.power), (v) => (lamp.fill.style.width = v));
      put('lampt', S.feeding ? 'Lamp filling' : p.power < 20 ? 'Lamp low' : 'Lamp', (v) => (lamp.text.textContent = v));
      put('low', p.power < 20, (v) => lamp.el.classList.toggle('is-low', v));
      const cd = PLAYER.dash.cd * Math.pow(0.85, S.passives.dash || 0);
      put('dash', pct((1 - p.dashCd / cd) * 100), (v) => (dash.fill.style.width = v));
      put('xp', pct((S.xp / xpNeeded(S.level)) * 100), (v) => (xp.fill.style.width = v));
      put('level', `Level ${S.level}`, (v) => (xp.text.textContent = v));
      put('clock', `${kit.formatTime(Math.floor((climb ? climb.time : 0) + S.time))}  ·  ${S.kills} kills`, (v) => (clock.textContent = v));

      const g = S.goal;
      const G0 = goalLine();
      let title = '';
      let note = '';
      let fill = null;
      if (S.boss) {
        title = S.boss.t.name;
        fill = S.boss.hp / S.boss.max;
      } else if (g) {
        title = `${G0.verb} the ${G0.thing}`;
        note = `${g.n + 1} of ${g.need}${!g.on && g.left ? `, ${Math.max(5, Math.round(g.left / 5) * 5)} m` : ''}`;
        if (g.on || g.charge) fill = g.charge / g.full;
        if (g.charge && !g.on) note = 'Get back in the ring';
        if (S.hunted) note = 'Hunted: move on to new ground';
      } else title = 'Something is coming';
      put('gt', title, (v) => (goalText.textContent = v));
      put('gn', note, (v) => (goalNote.textContent = v));
      put('gb', fill == null, (v) => (goalBar.hidden = v));
      put('gf', pct((fill || 0) * 100), (v) => (goalFill.style.width = v));
      put('ghunt', S.hunted > 0, (v) => goalEl.classList.toggle('is-hunted', v));
      put('gboss', !!S.boss, (v) => goalEl.classList.toggle('is-boss', v));
    }

    // Damage numbers and the arrows around you.
    let refuel = null;
    let refuelAt = 0;
    function drawOver(time) {
      const w = root.clientWidth;
      const t = root.clientHeight;
      pen.clearRect(0, 0, w, t);
      if (mode === 'menu') return;
      const c = view.colours;
      const p = S.player;
      const spot = (x, y, z) => {
        const [a, b] = view.project(x, y, z);
        return [a * w, b * t];
      };
      pen.textAlign = 'center';
      pen.lineJoin = 'round';
      for (const n of S.nums) {
        const [x, y] = spot(n.x, n.y + 0.6 + n.t * 2.2, n.z);
        pen.globalAlpha = Math.min(1, (0.6 - n.t) * 5);
        pen.font = `900 ${Math.min(30, 13 + Math.sqrt(n.v) * 0.9)}px Impact, Haettenschweiler, "Arial Narrow", sans-serif`;
        pen.lineWidth = 4;
        pen.strokeStyle = c.ink;
        pen.fillStyle = n.v >= 60 ? c.hot : c.paper;
        pen.strokeText(n.v, x, y);
        pen.fillText(n.v, x, y);
      }
      pen.globalAlpha = 1;
      if (mode !== 'play') return;
      const [cx, cy] = spot(p.x, 0.8, p.z);
      const arrow = (a, far, size, colour) => {
        const [x, y] = spot(p.x + Math.sin(a) * 5, 0.8, p.z + Math.cos(a) * 5);
        const q = Math.atan2(y - cy, x - cx);
        pen.save();
        pen.translate(cx + Math.cos(q) * far, cy + Math.sin(q) * far * 0.86);
        pen.rotate(q);
        pen.beginPath();
        pen.moveTo(size, 0);
        pen.lineTo(-size * 0.7, size * 0.75);
        pen.lineTo(-size * 0.3, 0);
        pen.lineTo(-size * 0.7, -size * 0.75);
        pen.closePath();
        pen.lineWidth = 4;
        pen.strokeStyle = c.ink;
        pen.stroke();
        pen.fillStyle = colour;
        pen.fill();
        pen.restore();
      };
      const g = S.goal;
      const out = Math.min(w, t) * 0.27;
      if (g && !g.on && g.way != null) arrow(g.way, out + Math.sin(time * 5) * 6, 24, c.paper);
      if (S.boss && Math.hypot(S.boss.x - p.x, S.boss.z - p.z) > 14) arrow(Math.atan2(S.boss.x - p.x, S.boss.z - p.z), out, 24, c.acc);
      // Running low: also point at the nearest place that can fill the lamp.
      if (p.power < 35 && time > refuelAt) {
        refuelAt = time + 1;
        const M = S.world.U * S.world.N;
        const near = S.world
          .landmarks(Math.floor(p.x / M), Math.floor(p.z / M), 0, 26)
          .filter((l) => !S.used.has(`${l.x},${l.y}`))
          .sort((a, b) => a.d - b.d)[0];
        refuel = near ? { x: (near.x + 0.5) * M, z: (near.y + 0.5) * M } : null;
      }
      if (p.power < 35 && refuel && !S.feeding) arrow(Math.atan2(refuel.x - p.x, refuel.z - p.z), out - 40, 15, c.hot);
      if (p.dashCd > 0) {
        pen.beginPath();
        pen.lineWidth = 4;
        pen.strokeStyle = c.paper;
        pen.arc(cx, cy + 6, 40, Math.PI * 0.75, Math.PI * (0.75 - 0.5 * (1 - p.dashCd / (PLAYER.dash.cd * Math.pow(0.85, S.passives.dash || 0)))), true);
        pen.stroke();
      }
    }

    // The small map: what is around you, and the ground you have already crossed.
    const cellsWide = 76;
    const plan = document.createElement('canvas');
    plan.width = plan.height = cellsWide;
    const planPen = plan.getContext('2d');
    const planData = planPen.createImageData(cellsWide, cellsWide);
    let planAt = 0;
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    function drawMap(time) {
      if (time - planAt < 0.2 && time > planAt) return;
      planAt = time;
      const { world, player: p } = S;
      const { U, N } = world;
      const cx = Math.floor(p.x / U);
      const cz = Math.floor(p.z / U);
      const [ground, stale] = [rgb(view.colours.ink2), rgb(view.colours.acc)];
      for (let j = 0; j < cellsWide; j++) {
        for (let i = 0; i < cellsWide; i++) {
          const x = cx + i - cellsWide / 2;
          const z = cz + j - cellsWide / 2;
          const o = (j * cellsWide + i) * 4;
          const open = world.code(x, z) !== 1;
          const left = S.trail.get(`${Math.floor(x / N)},${Math.floor(z / N)}`);
          const c = left !== undefined && S.time - left > S.wakeAfter ? stale : ground;
          planData.data[o] = c[0];
          planData.data[o + 1] = c[1];
          planData.data[o + 2] = c[2];
          planData.data[o + 3] = open ? (c === stale ? 130 : 200) : 0;
        }
      }
      planPen.putImageData(planData, 0, 0);
      const size = mapCanvas.width;
      const k = (size / cellsWide) * 1.12;
      mapPen.setTransform(1, 0, 0, 1, 0, 0);
      mapPen.clearRect(0, 0, size, size);
      mapPen.save();
      mapPen.beginPath();
      mapPen.arc(size / 2, size / 2, size / 2 - 4, 0, 7);
      mapPen.fillStyle = view.colours.ink;
      mapPen.fill();
      mapPen.clip();
      mapPen.translate(size / 2, size / 2);
      mapPen.rotate(Math.PI / 4); // to match the camera
      mapPen.imageSmoothingEnabled = false;
      mapPen.drawImage(plan, (-cellsWide / 2 - (p.x / U - cx)) * k, (-cellsWide / 2 - (p.z / U - cz)) * k, cellsWide * k, cellsWide * k);
      const pin = (x, z, r, colour, edge) => {
        let a = ((x - p.x) / U) * k;
        let b = ((z - p.z) / U) * k;
        const d = Math.hypot(a, b);
        const far = size / 2 - 16;
        if (d > far) {
          if (!edge) return;
          a *= far / d;
          b *= far / d;
        }
        mapPen.beginPath();
        mapPen.arc(a, b, r, 0, 7);
        mapPen.fillStyle = colour;
        mapPen.fill();
        mapPen.lineWidth = 3;
        mapPen.strokeStyle = view.colours.ink;
        mapPen.stroke();
      };
      for (const f of S.foes) if (f.elite) pin(f.x, f.z, 7, view.colours.acc, true);
      const M = U * N;
      for (const l of world.landmarks(Math.floor(p.x / M), Math.floor(p.z / M), 0, 11))
        if (!S.used.has(`${l.x},${l.y}`)) pin((l.x + 0.5) * M, (l.y + 0.5) * M, 8, view.colours.paper);
      if (S.goal) pin(S.goal.x, S.goal.z, 12, view.colours.hot, true);
      if (S.boss) pin(S.boss.x, S.boss.z, 12, view.colours.acc, true);
      pin(p.x, p.z, 7, view.colours.paper);
      mapPen.restore();
    }

    // ================================================================ screens
    const nameOf = (id) =>
      (
        WEAPONS[id] ||
        FUSIONS[id] ||
        { goal: { name: 'Landmarks' }, spores: { name: 'Spores' }, dash: { name: 'Dash Coil' }, breach: { name: 'Hull breach' } }[id] || { name: id }
      ).name;
    /** A small table of who did what, for the pause and end screens. */
    function tally(title, list, unit = '') {
      const rows = Object.entries(list)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 7);
      if (!rows.length) return '';
      const top = rows[0][1];
      return h(
        'div',
        { class: 'lt-tally' },
        h('h3', {}, title),
        rows.map(([k, v]) =>
          h('div', {}, h('span', {}, k), h('i', { style: `width:${(v / top) * 100}%` }), h('b', {}, `${Math.round(v).toLocaleString('en-GB')}${unit}`)),
        ),
      );
    }
    const named = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [nameOf(k), v]));
    const report = () => h('div', { class: 'lt-report' }, tally('Damage you dealt', named(S.dealt)), tally('Damage you took', took));
    /** Everything worth knowing about a run, as plain text to paste somewhere. */
    function notes(won) {
      const list = (o) =>
        Object.entries(o)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${Math.round(v)}`)
          .join(', ') || 'none';
      return [
        `Last Light run: ${climb ? `the Climb, part ${climb.at + 1}, ` : ''}${WORLDS[S.kind].name}${S.weather ? `, ${WEATHER.find((w) => w.id === S.weather).name}` : ''}, map ${S.seed}`,
        `${won ? 'Won' : 'Died'} at ${kit.formatTime(Math.floor(S.time))}, level ${S.level}, ${S.kills} kills, old ground woken ${S.wakes} times`,
        `Landmarks done at: ${marks.map((m) => kit.formatTime(m)).join(', ') || 'none'}${S.boss ? `; boss at ${Math.max(0, Math.round((S.boss.hp / S.boss.max) * 100))}% health` : ''}`,
        `Weapons: ${Object.entries(S.weapons)
          .map(([k, w]) => `${nameOf(k)}${w.fused ? '' : ` ${w.level}${w.path ? ` (${WEAPONS[k][w.path].name})` : ''}`}`)
          .join(', ')}`,
        `Systems: ${
          Object.entries(S.passives)
            .map(([k, n]) => `${PASSIVES[k].name} ${n}`)
            .join(', ') || 'none'
        }`,
        `Dealt: ${list(named(S.dealt))}`,
        `Taken: ${list(took)}`,
      ].join('\n');
    }
    async function copyNotes(won) {
      const text = notes(won);
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        const box = h('textarea', { style: 'position:fixed;opacity:0' });
        box.value = text;
        root.append(box);
        box.select();
        ok = document.execCommand('copy');
        box.remove();
      }
      kit.toast(root, ok ? 'Run notes copied' : 'This browser blocked copying');
    }

    const settings = () => [
      {
        id: 'graphics',
        label: 'Graphics',
        value: prefs.graphics,
        choices: [
          { value: 'auto', label: 'Auto' },
          { value: 'sharp', label: 'Sharp' },
          { value: 'fast', label: 'Fast' },
        ],
      },
      {
        id: 'dots',
        label: 'Print dots',
        value: prefs.dots,
        choices: [
          { value: 'full', label: 'Full' },
          { value: 'soft', label: 'Soft' },
          { value: 'off', label: 'Off' },
        ],
      },
      {
        id: 'shake',
        label: 'Screen shake',
        value: prefs.shake,
        choices: [
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
      },
    ];
    // Settings take effect as you click them, so you can see what they do to the picture behind.
    overlay.el.addEventListener(
      'click',
      (event) => {
        const pill = event.target.closest('.kit-seg__btn');
        const option = pill && settings().find((o) => o.label === pill.parentElement.getAttribute('aria-label'));
        if (!option) return;
        const { value } = option.choices.find((c) => c.label === pill.textContent);
        if (option.id === 'graphics' && value === 'auto' && prefs.graphics !== 'auto') prefs.scale = 1;
        prefs[option.id] = value;
        savePrefs();
        applyPrefs();
      },
      { signal },
    );

    function pause() {
      if (mode !== 'play') return;
      mode = 'paused';
      banner.classList.remove('is-on');
      overlay.show({
        kicker: WORLDS[S.kind].name,
        title: 'Paused',
        content: report(),
        options: settings(),
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          {
            label: 'Give up',
            onClick: () => {
              climb = null;
              menu();
            },
          },
        ],
      });
    }
    function resume() {
      if (mode !== 'paused') return;
      overlay.hide();
      mode = 'play';
      wantDash = false;
    }
    kit.onHide(signal, pause);

    function finish(won) {
      mode = 'over';
      banner.classList.remove('is-on');
      const id = climb ? 'climb' : S.kind;
      const total = Math.floor((climb ? climb.time : 0) + S.time);
      const last = !climb || climb.at === CLIMB.length - 1;
      const r = recordOf(id);
      const opened = !unlocked();
      if (won && last) {
        r.wins += 1;
        r.best = r.best ? Math.min(r.best, total) : total;
      }
      if (!won || last) r.tries += 1;
      r.far = Math.max(r.far, climb ? climb.at + (won ? 1 : 0) : S.goal ? S.goal.n : 3);
      records[id] = r;
      storage.set('worlds', records);
      const stats = [
        ['Time', kit.formatTime(total)],
        ['Level', S.level],
        ['Kills', S.kills],
      ];
      const copy = { label: 'Copy run notes', onClick: () => copyNotes(won) };
      const back = {
        label: 'Worlds',
        onClick: () => {
          climb = null;
          menu();
        },
      };
      if (won && !last) {
        const next = CLIMB[climb.at + 1];
        const carry = carryFrom(S);
        overlay.show({
          kicker: `The Climb, ${climb.at + 1} of ${CLIMB.length}`,
          title: `${WORLDS[S.kind].name} cleared`,
          text: next.line,
          stats,
          content: report(),
          buttons: [
            {
              label: `On to ${WORLDS[next.kind].name}`,
              primary: true,
              onClick: () => {
                climb.time += S.time;
                climb.at += 1;
                play(next.kind, { carry, tier: climb.at });
              },
            },
            copy,
            back,
          ],
        });
        return;
      }
      const again = climb ? 'planet' : S.kind;
      overlay.show({
        kicker: climb ? 'The Climb' : WORLDS[S.kind].name,
        title: won ? (climb ? 'You made it home' : 'The light holds') : 'The light went out',
        text:
          won && opened && unlocked()
            ? 'All three worlds beaten. The Climb is open: all of them in one run, keeping your weapons.'
            : won
              ? `${FOES[WORLDS[S.kind].boss].name} is down.`
              : whatKilled(),
        stats,
        content: report(),
        buttons: [
          {
            label: 'Again',
            primary: true,
            onClick: () => {
              if (climb) climb = { at: 0, time: 0 };
              play(again);
            },
          },
          copy,
          back,
        ],
      });
    }
    function whatKilled() {
      const worst = Object.entries(took).sort((a, b) => b[1] - a[1])[0];
      const done = S.goal ? S.goal.n : 3;
      return `${done} of 3 ${WORLDS[S.kind].goal.thing}s${worst ? `. Most damage from: ${worst[0].toLowerCase()}` : ''}.`;
    }

    function menu() {
      mode = 'menu';
      hud.hidden = true;
      dashButton.hidden = true;
      banner.classList.remove('is-on');
      root.classList.add('lt--menu');
      if (prefs.world === 'climb' && !unlocked()) prefs.world = 'planet';
      const cards = h('div', { class: 'lt-worlds', role: 'radiogroup', 'aria-label': 'World' });
      const scene = (id) => begin(id === 'climb' ? 'planet' : id);
      const pickWorld = (id, focus) => {
        prefs.world = id;
        savePrefs();
        for (const c of cards.children) c.setAttribute('aria-checked', String(c.dataset.id === id));
        if (focus) scene(id);
      };
      const tile = (id, name, grade, blurb, locked) => {
        const r = recordOf(id);
        const line = locked
          ? 'Beat all three worlds to open'
          : r.wins
            ? `Won ${r.wins}, best ${kit.formatTime(r.best)}`
            : r.tries
              ? id === 'climb'
                ? `Reached world ${Math.min(3, r.far + 1)}`
                : `Got to ${r.far} of 3`
              : 'Not tried yet';
        return h(
          'button',
          {
            class: `lt-world lt-world--${id}`,
            type: 'button',
            role: 'radio',
            'data-id': id,
            'aria-checked': 'false',
            disabled: locked || null,
            onclick: () => pickWorld(id, true),
            ondblclick: start,
            onkeydown: (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                pickWorld(id, true);
                start();
              }
            },
          },
          h('span', { class: 'lt-world__grade' }, grade),
          h('strong', {}, name),
          h('span', {}, blurb),
          h('small', {}, line),
        );
      };
      function start() {
        climb = prefs.world === 'climb' ? { at: 0, time: 0 } : null;
        play(climb ? 'planet' : prefs.world);
      }
      cards.append(
        ...KINDS.map((k) => tile(k, WORLDS[k].name, WORLDS[k].grade, WORLDS[k].blurb)),
        tile('climb', 'The Climb', 'All three', 'One run, keeping your weapons', !unlocked()),
      );
      overlay.show({
        title: 'Last Light',
        text: 'Your weapons fire on their own at whatever your lamp can reach. Reach three landmarks, hold each one while it wakes, then beat what comes. Keep moving on: ground you have already crossed wakes up behind you.',
        content: cards,
        options: settings(),
        buttons: [
          { label: 'Start', primary: true, onClick: start },
          { label: 'Weapons', onClick: codex },
        ],
      });
      pickWorld(prefs.world, true);
      overlay.el.querySelector('.btn--primary').focus({ preventScroll: true });
    }
    function codex() {
      const row = (id, d, extra) =>
        h(
          'div',
          { class: 'lt-codex__row' },
          h('span', { class: 'lt-card__icon' }, icon(id)),
          h('div', {}, h('strong', {}, d.name), h('p', {}, d.info), extra || ''),
        );
      overlay.show({
        title: 'Weapons',
        text: `You carry ${PLAYER.slots}. At level 3 each one splits into one of two paths. Two at level ${PLAYER.maxLevel} can fuse into one, which frees a slot.`,
        content: h(
          'div',
          { class: 'lt-codex' },
          h('h3', {}, 'Fusions'),
          Object.entries(FUSIONS).map(([id, d]) => row(id, d, h('small', {}, `${WEAPONS[d.from[0]].name} + ${WEAPONS[d.from[1]].name}`))),
          h('h3', {}, 'Weapons'),
          Object.entries(WEAPONS).map(([id, d]) => row(id, d, h('small', {}, `${d.a.name}: ${d.a.info} `, h('br'), `${d.b.name}: ${d.b.info}`))),
        ),
        buttons: [{ label: 'Back', primary: true, onClick: menu }],
      });
      overlay.el.querySelector('.lt-codex').scrollTop = 0;
    }

    // ================================================================ go
    const loop = kit.loop(signal, (dt, now) => {
      const time = now / 1000;
      clockTime = time;
      if (bannerOff && time > bannerOff) {
        bannerOff = 0;
        banner.classList.remove('is-on');
      }
      if (mode === 'play') {
        step(dt);
        watchSpeed(dt);
      }
      if (mode === 'menu') {
        // Look about slowly, with you standing to the right of the panel.
        menuTurn += dt;
        view.yaw = Math.PI / 4 + Math.sin(menuTurn * 0.12) * 0.7;
        const aside = root.clientWidth > 900 ? view.dist * 0.24 : 0;
        view.look = { x: S.player.x - Math.cos(view.yaw) * aside, z: S.player.z + Math.sin(view.yaw) * aside };
      } else view.look = null;
      view.render(time, mode === 'play' || mode === 'menu' ? dt : 0);
      if (mode !== 'menu') {
        readouts();
        drawMap(time);
      }
      drawOver(time);
    });
    applyPrefs();
    menu();
    loop.start();

    if (debug) {
      window.__lastLight = {
        get S() {
          return S;
        },
        get mode() {
          return mode;
        },
        get climb() {
          return climb;
        },
        get prefs() {
          return prefs;
        },
        view,
        play,
        menu,
        choose,
        finish,
        notes,
        loop,
        setClimb: (c) => (climb = c),
        records,
        /** Run the rules without waiting for the clock. act(dt) says where to go. */
        skip(seconds, act) {
          for (let t = 0; t < seconds && S.state === 'play'; t += 1 / 30) {
            S.step(1 / 30, act ? act(1 / 30) : {});
            for (const e of S.events) if (HEAR[e.k]) HEAR[e.k](e);
          }
        },
      };
    }
    return () => {
      loop.stop();
      view.dispose();
      root.classList.remove('lt', 'lt--menu');
      if (debug) delete window.__lastLight;
    };
  },
});
