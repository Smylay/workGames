// Throughput: build the roads of a growing town and keep it moving.
//
// Files, in the order they load:
//   net.js     the road plan the player draws, prices, and the lane network built from it
//   shapes.js  ways to draw a road: straight, smooth, arcs, circles, angle snapping
//   land.js    rivers, hills and seas, and the areas an endless town adds
//   sim.js     the traffic
//   parking.js drives and car parks: where cars go when they aren't on the road
//   city.js    places, homes, money, seasons, the gridlock meter, saving
//   models.js  buildings, trees and vehicles; view.js draws the town
//   tools.js   camera and building tools; panels.js the junction, road and building cards
//   game.js    this file: loading, the screen round the town, menus and the clock
WorkGames.registerGame('throughput', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const at = 'games/throughput/';
    await Promise.all([kit.css(at + 'font.css'), kit.css(at + 'style.css'), kit.script('games/_shared/vendor/three.min.js')]);
    for (const f of ['net', 'shapes', 'land', 'sim', 'parking', 'city', 'models', 'view', 'tools', 'panels']) await kit.script(`${at}${f}.js`);
    if (document.fonts) await document.fonts.load('600 20px Fredoka').catch(() => {});
    if (signal.aborted) return null;
    const TP = WorkGames.throughput;
    const THREE = window.THREE;
    const DEBUG = /[?&]debug\b/.test(location.search);
    // Tests and screenshots want a fixed picture size, unless they ask for the adaptive one.
    const ADAPT = !DEBUG || /[?&]adapt\b/.test(location.search);
    const { clamp } = TP;

    // ================================================================ icons
    const PATHS = {
      road: '<path d="M8 21 10 3M16 21 14 3M12 4v3M12 11v3M12 18v3"/>',
      bridge: '<path d="M2 16h20M2 16c3-9 17-9 20 0M7 11.500V16M12 9.300V16M17 11.500V16M5 16v4M19 16v4"/>',
      tunnel: '<path d="M3 20V13a9 9 0 0 1 18 0v7M7 20v-6a5 5 0 0 1 10 0v6M12 15v1M12 19v1M2 20h20"/>',
      lane: '<path d="M4 21V3M12 21V3M8 5v3M8 11v3M8 17v3M18 9v6M15 12h6"/>',
      oneway: '<rect x="2.500" y="7" width="19" height="10" rx="2.500"/><path d="M6 12h11M14 9.500 17 12l-3 2.500"/>',
      turn: '<path d="M7 21v-8a4 4 0 0 1 4-4h8M15.500 5 19.500 9l-4 4"/>',
      round: '<path d="M18.500 8.500A7.500 7.500 0 0 0 5 9M5.500 15.500A7.500 7.500 0 0 0 19 15M19.500 4.500v4.200h-4.200M4.500 19.500v-4.200h4.200"/><circle cx="12" cy="12" r="2"/>',
      lights: '<rect x="8" y="2" width="8" height="16" rx="3"/><path d="M12 18v4"/><path d="M12 6v.01M12 10v.01M12 14v.01" stroke-width="3"/>',
      stop: '<path d="M8.300 2h7.400L20 6.300v5.400L15.700 16H8.300L4 11.700V6.300zM12 16v6M8.500 9h7"/>',
      yield: '<path d="M3.500 4h17L12 18.500zM12 18.500V22"/>',
      demolish: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
      undo: '<path d="M8 5 3.500 9.500 8 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-3"/>',
      close: '<path d="M6 6l12 12M18 6 6 18"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      minus: '<path d="M5 12h14"/>',
      menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
      pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
      play: '<path d="M8 5l10 7-10 7z" fill="currentColor"/>',
      fast: '<path d="M4 5l8 7-8 7zM13 5l8 7-8 7z" fill="currentColor"/>',
      faster: '<path d="M2 6l6 6-6 6zM9 6l6 6-6 6zM16 6l6 6-6 6z" fill="currentColor"/>',
      all: '<path d="M2 9c4-6 16-6 20 0M5 9v5M19 9v5M3 19h18"/>',
      ground: '<path d="M2 9c4-6 16-6 20 0M5 9v5M19 9v5" opacity=".3"/><path d="M3 19h18" stroke-width="3"/>',
      flow: '<path d="M4 18c5 0 4-12 9-12h7M4 21h3M12 21h3M16.500 2.500 20 6l-3.500 3.500"/><path d="M11 18h9" opacity=".4"/>',
      below: '<path d="M3 6h18" opacity=".4"/><path d="M4 20v-5a8 6 0 0 1 16 0v5"/>',
      spring: '<circle cx="12" cy="12" r="2.200"/><path d="M12 9.500c-3-6 3-6 0 0M14.300 11.200c5.500-3.500 5.500 3 0 0M13.500 14c4 5.500-2.500 6 0 0M10.500 14c-1 6-7 2.500 0 0M9.700 11c-6-2-2-7 0 0"/>',
      summer: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.700 1.700M17.300 17.300 19 19M5 19l1.700-1.700M17.300 6.700 19 5"/>',
      autumn: '<path d="M5 20c0-9 4-15 15-16 0 10-5 14-12 13M5 20c2-5 5-8 9-10"/>',
      winter: '<path d="M12 2v20M3.500 7l17 10M20.500 7l-17 10M9.500 3.500 12 6l2.500-2.500M9.500 20.500 12 18l2.500 2.500"/>',
      office: '<path d="M5 21V4h9v17M14 10h5v11M3 21h18M8 8h3M8 12h3M8 16h3"/>',
      shop: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5"/>',
      school: '<path d="M2 9.500 12 5l10 4.500L12 14zM6 11.500V17c3 2.500 9 2.500 12 0v-5.500M22 9.500V15"/>',
      factory: '<path d="M3 21V10l6 4v-4l6 4V4h5v17zM7 17.500h.01M11 17.500h.01M15 17.500h.01"/>',
      depot: '<path d="M3 20V9l9-5 9 5v11M7 20v-8h10v8M7 16h10"/>',
      farm: '<path d="M4 21V11l5-5 5 5v10zM14 21h6V9a3 3 0 0 0-6 0M7 21v-5h4v5"/>',
      lake: '<path d="M12 3v11M12 4c4 2 5 5 5 8h-5M5 16h14l-2 4H7zM2 21c2 1 4-1 6 0s4 1 6 0 5 1 8 0"/>',
      green: '<path d="M12 21v-7M12 14c-9 1-8-6-4-7 0-5 8-5 8 0 4 1 5 8-4 7M8 21h8"/>',
      sign: '<path d="M7 21V4M17 21V4"/><rect x="3" y="4" width="18" height="9" rx="1.500"/><path d="M7 8.500h9M13.500 6 16 8.500 13.500 11"/>',
      land: '<path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3zM9 4v13M15 7v13"/>',
      car: '<path d="M4 16v-3l2-5h12l2 5v3zM4 16v2.500M20 16v2.500M7.500 13h.01M16.500 13h.01"/>',
      smooth: '<path d="M4 20C16 20 8 4 20 4"/><circle cx="4" cy="20" r="1.500"/><circle cx="20" cy="4" r="1.500"/>',
      straight: '<path d="M4 20 20 4"/><circle cx="4" cy="20" r="1.500"/><circle cx="20" cy="4" r="1.500"/>',
      arc: '<path d="M4 20A16 16 0 0 1 20 4"/><circle cx="4" cy="20" r="1.500"/><circle cx="20" cy="4" r="1.500"/>',
      circle: '<circle cx="12" cy="12" r="8.500"/><path d="M12 12h.01" stroke-width="3"/>',
      angle: '<path d="M4 20h17M4 20 16 5M12 20a8 8 0 0 0-3-6.200"/>',
      up: '<path d="M6 15l6-6 6 6"/>',
      down: '<path d="M6 9l6 6 6-6"/>',
    };
    /** A road type as a small picture seen from above: lanes, reservation, and which way it runs. */
    function roadPicture({ f, r, mw }) {
      const lanes = f + r;
      const gap = mw && r ? 3 : 0;
      const w = lanes * 5.4 + gap;
      const x0 = 20 - w / 2;
      const at = (k) => x0 + k * 5.4 + (k >= f && r ? gap : 0);
      const slip = mw && !r;
      let g = `<rect x="${x0 - 1.4}" y="-4" width="${w + 2.8}" height="40" fill="#e9dfca"/><rect x="${x0}" y="-4" width="${w}" height="40" fill="#75696a"/>`;
      if (gap) g += `<rect x="${at(f) - gap}" y="-4" width="${gap}" height="40" fill="#93b552"/>`;
      for (let k = 1; k < lanes; k++) if (!gap || k !== f) g += `<path d="M${at(k)} -2v36" stroke="#fff6e0" stroke-width="1" stroke-dasharray="${k === f && r ? '' : '4 4'}"/>`;
      if (!r) for (let k = 0; k < f; k++) g += `<path d="M${at(k) + 2.7} 22V10m-2 3 2-3.600 2 3.600" stroke="#fff6e0" stroke-width="1.300" fill="none"/>`;
      // A slip road is shown peeling away from the motorway beside it.
      if (slip) g = `<g transform="rotate(-24 20 40) translate(-4 0)">${g}</g><rect x="27" y="-4" width="17" height="40" fill="#e9dfca"/><rect x="28.400" y="-4" width="16" height="40" fill="#75696a"/><path d="M34 -2v36" stroke="#fff6e0" stroke-width="1" stroke-dasharray="4 4"/>`;
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 40 32');
      s.setAttribute('class', 'tp-lanes-pic');
      s.setAttribute('aria-hidden', 'true');
      s.innerHTML = g;
      return s;
    }
    function ico(name) {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 24 24');
      s.setAttribute('class', 'tp-ico');
      s.setAttribute('aria-hidden', 'true');
      s.innerHTML = PATHS[name] || '';
      return s;
    }

    // ================================================================ the running game
    const prefs = Object.assign({ quality: 'high', pace: 'standard', map: 'river', mode: 'town' }, storage.get('prefs', {}));
    const savePrefs = () => storage.set('prefs', prefs);
    storage.remove('save'); // towns from the old goods-hauling version can't be carried over
    // One saved town of each kind.
    const slotOf = (city) => (city.endless ? 'endless' : 'town');
    const SAVE = ['town', 'endless'];

    const stage = kit.screen(root);
    stage.classList.add('tp');
    const canvas = h('canvas', { class: 'tp-canvas', 'aria-label': 'The town. Drag to move, scroll to zoom, right-drag to turn.' });
    const hud = h('div', { class: 'tp-hud', hidden: true });
    const loading = h('p', { class: 'tp-loading' }, 'Building the town…');
    stage.append(canvas, hud, loading);
    const overlay = kit.overlay(stage);

    const G = { kit, h, ico, root, stage, signal, storage, prefs, city: null, view: null, speed: 0, lastSpeed: 1, playing: false, looking: false };
    G.menuOpen = () => overlay.visible || !G.playing;
    if (DEBUG) window.__throughput = G;

    function makeView() {
      const low = prefs.quality === 'low';
      const v = TP.createView(THREE, canvas, { low, pictures: low });
      G.view = v;
      perf.reset(low ? 1 : 0);
    }

    // ---------------------------------------------------------------- keeping the frame rate up
    // Level 0 draws everything afresh. 1 keeps still pictures of the town and redraws only the
    // traffic. 2 and 3 also draw fewer pixels, and fewer still while the camera moves.
    const perf = {
      level: 0,
      sum: 0,
      n: 0,
      rest: 0,
      reset(level) {
        Object.assign(perf, { level, sum: 0, n: 0, rest: 2 });
        perf.apply();
      },
      apply() {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const k = [1, 1, 0.75, 0.55][perf.level];
        const slow = perf.level > 1 && G.view.moving ? 0.62 : 1;
        G.view.pictures = perf.level > 0;
        G.view.resize((perf.level ? Math.min(dpr, 1) : dpr) * k * slow);
      },
      tick(dt) {
        if (perf.level > 1) perf.apply();
        if (!ADAPT || document.hidden) return;
        if (perf.rest > 0) {
          perf.rest -= dt;
          return;
        }
        perf.sum += dt;
        if (++perf.n < 40) return;
        const mean = perf.sum / perf.n;
        perf.sum = perf.n = 0;
        if (mean > (perf.level ? 0.045 : 0.031) && perf.level < 3) perf.reset(perf.level + 1);
      },
    };

    /** Put a town on screen. */
    function open(city) {
      G.city = city;
      tools.clear();
      tools.sel = null;
      tools.layer = 'all';
      G.view.layer = 'all';
      G.view.setCity(city);
      clearPins();
      G.stopChoosing();
      news.replaceChildren();
      banner.hidden = true;
      panels.build(true);
    }
    let undoTag = null;
    let undoAt = 0;
    /** Make a change to the roads. Returns null when done, or why not (and says so). */
    G.edit = function (result, tag) {
      if (G.city.over) return G.toast('This town has seized up'), 'over';
      const depth = G.city.undo.length;
      const why = G.city.edit(result);
      if (why) {
        G.toast(why);
        return why;
      }
      // A run of small tweaks to one thing is a single step to undo.
      const now = performance.now();
      if (tag && tag === undoTag && now - undoAt < 2500 && G.city.undo.length > 1 && depth) G.city.undo.pop();
      undoTag = tag || null;
      undoAt = now;
      tools.refresh();
      paint();
      return null;
    };
    G.undo = function () {
      const why = G.city.undoLast();
      if (why) G.toast(why);
      undoTag = null;
      tools.refresh();
      paint();
    };
    G.built = function () {
      if (!started) {
        started = true;
        G.setSpeed(1);
      }
    };
    let started = true; // the clock waits for the first road in a new town
    G.select = function (sel, quiet) {
      tools.sel = sel ? { ...sel, quiet: !!quiet } : null;
      tools.refresh();
      panels.build(true);
      panels.el.hidden = panels.el.hidden || !!quiet;
    };
    G.setSpeed = function (n) {
      if (!started && n) {
        G.toast('Build a road first: the clock starts then');
        return;
      }
      G.speed = n;
      if (n) G.lastSpeed = n;
      speeds.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
    };
    G.worst = function () {
      const q = hotspots()[0];
      if (!q) return G.toast('No queues to speak of');
      tools.fly(q.N.x, q.N.y, Math.min(tools.goal.span, 330));
      if (q.N.arms.length > 2) G.select({ kind: 'node', id: q.N.id });
      return undefined;
    };
    /** Junctions with the longest waits: [{ N, n, wait }]. */
    function hotspots() {
      const by = new Map();
      for (const q of G.city.queues()) {
        const e = by.get(q.link.to) || { N: q.link.to, n: 0, wait: 0 };
        e.n += q.n;
        e.wait += q.wait;
        by.set(q.link.to, e);
      }
      return [...by.values()].filter((e) => e.n >= 3).sort((a, b) => b.wait - a.wait);
    }

    // ================================================================ the screen round the town
    const btn = (cls, label, onclick, ...kids) => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, onclick }, ...kids);
    const T$ = (n) => '£' + Math.round(n).toLocaleString('en-GB');
    G.money = T$;

    const when = h('p', { class: 'tp-soft' });
    const yearBar = [0, 1, 2, 3].map(() => h('i', {}, h('b')));
    const soonIcon = h('span');
    const soonText = h('span');
    const town = h('section', { class: 'tp-card tp-town' }, h('h1', {}), when, h('div', { class: 'tp-year' }, yearBar), h('div', { class: 'tp-soon' }, soonIcon, soonText));
    const jamText = h('span');
    const jamFill = h('i');
    const jam = h('button', { type: 'button', class: 'tp-card tp-jam', title: 'Go to the worst queue (N)', onclick: () => G.worst() }, h('span', { class: 'tp-jam__row' }, h('b', {}, 'Gridlock'), jamText), h('span', { class: 'tp-jam__bar' }, jamFill));
    const cash = h('b', { class: 'tp-cash__sum' });
    const cashNote = h('p', { class: 'tp-soft' });
    // Endless towns show how far off the next piece of land is, in place of the money.
    const goalFill = h('b');
    const goalBar = h('div', { class: 'tp-goal', hidden: true }, goalFill);
    const goalGo = h('button', { type: 'button', class: 'tp-btn tp-btn--go', hidden: true, onclick: () => chooseLand() }, ico('land'), 'Choose new land');
    const speeds = [
      ['pause', 'Pause (Space)'],
      ['play', 'Normal speed (1)'],
      ['fast', 'Double speed (2)'],
      ['faster', 'Triple speed (3)'],
    ].map(([icon, label], i) => btn('tp-btn tp-btn--icon', label, () => G.setSpeed(i), ico(icon)));
    const purse = h('section', { class: 'tp-card tp-cash' }, h('div', { class: 'tp-cash__row' }, h('div', {}, cash, cashNote), btn('tp-btn tp-btn--icon', 'Menu (Esc)', () => G.pauseMenu(), ico('menu'))), goalBar, goalGo, h('div', { class: 'tp-speed', role: 'group', 'aria-label': 'Speed' }, speeds));

    const toolButtons = new Map();
    const bar = h(
      'section',
      { class: 'tp-card tp-tools', 'aria-label': 'Building tools' },
      TP.TOOLS.map((t) => {
        if (!t) return h('hr');
        const b = h('button', { type: 'button', class: 'tp-tool', title: `${t.name} (${t.key})`, 'aria-pressed': 'false', onclick: () => tools.pick(t.id) }, ico(t.id), h('span', {}, t.name));
        toolButtons.set(t.id, b);
        return b;
      }),
      h('hr'),
      h('button', { type: 'button', class: 'tp-tool', title: 'Undo (Z)', onclick: () => G.undo() }, ico('undo'), h('span', {}, 'Undo')),
    );
    const extras = h('div', { class: 'tp-extras' });
    const tip = h('p', { class: 'tp-hint' });
    const strip = h('section', { class: 'tp-card tp-options', hidden: true }, extras, tip);
    const layers = [
      ['all', 'All'],
      ['ground', 'Ground'],
      ['below', 'Tunnels'],
      ['flow', 'Traffic'],
    ].map(([id, name]) => h('button', { type: 'button', class: 'tp-btn', 'data-layer': id, onclick: () => tools.setLayer(id) }, ico(id), name));
    const layerBox = h('section', { class: 'tp-card tp-layers', role: 'group', 'aria-label': 'What to show (U, or F for traffic)' }, layers);
    const flowNow = h('b');
    const flowKey = h('div', { class: 'tp-flowkey', hidden: true }, flowNow, h('i'), h('span', {}, 'Moving'), h('span', {}, 'Stuck'));
    layerBox.append(flowKey);

    const news = h('div', { class: 'tp-news', role: 'log' });
    const banner = h('section', { class: 'tp-card tp-banner', role: 'status', hidden: true });
    const quote = h('div', { class: 'tp-card tp-quote', hidden: true });
    const pins = h('div', { class: 'tp-pins' });
    const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lines.setAttribute('class', 'tp-lines');
    lines.innerHTML = '<line/><line/>';
    const knobs = {};
    for (const k of ['a', 'b', 'c1', 'c2']) {
      knobs[k] = h('span', { class: 'tp-knob' + (k.length < 2 ? ' tp-knob--end' : ''), 'data-k': k });
      if (k.length < 2) continue;
      const el = knobs[k];
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        tools.grab(k);
      });
      el.addEventListener('pointermove', (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        const r = stage.getBoundingClientRect();
        pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
        tools.pull(pointer.x, pointer.y);
      });
      for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => tools.drop());
    }
    // Buttons at each end of the chosen road, to raise or lower that end.
    const lifts = {};
    for (const k of ['a', 'b']) {
      const at = () => [tools.handles().S[k]];
      const now = h('b');
      const el = h('span', { class: 'tp-lift' }, btn('tp-lift__btn', 'Raise this end', () => tools.lift(at(), 1), ico('up')), now, btn('tp-lift__btn', 'Lower this end', () => tools.lift(at(), -1), ico('down')));
      lifts[k] = { el, now };
    }
    const handleBox = h('div', { class: 'tp-handles', hidden: true }, lines, Object.values(knobs), lifts.a.el, lifts.b.el);
    // A post from the ground up (or down) to each end of the road being drawn, so its height can be seen.
    const postBox = h('div', { class: 'tp-posts' });
    postBox.innerHTML = '<svg class="tp-lines"><line/><line/></svg><b class="tp-post"></b><b class="tp-post"></b>';
    const postLines = postBox.querySelectorAll('line');
    const postTags = postBox.querySelectorAll('b');
    const chooser = h('section', { class: 'tp-card tp-chooser', 'aria-label': 'New land', hidden: true });
    const coach = h('section', { class: 'tp-card tp-coach', role: 'status', hidden: true });

    G.toast = (text) => {
      for (const t of stage.querySelectorAll('.kit-toast')) t.remove();
      kit.toast(stage, text, 2200);
      return undefined;
    };
    let pointer = null;
    stage.addEventListener(
      'pointermove',
      (e) => {
        const r = stage.getBoundingClientRect();
        pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      },
      { signal },
    );
    G.quote = function (text, bad) {
      quote.hidden = !text;
      if (!text) return;
      quote.textContent = text;
      quote.classList.toggle('is-bad', !!bad);
    };

    const tools = TP.createTools(G);
    G.tools = tools;
    const panels = TP.createPanels(G);
    tools.attach(canvas);
    hud.append(pins, postBox, handleBox, town, jam, purse, news, panels.el, layerBox, strip, bar, coach, chooser, banner, quote);

    G.toolChanged = function () {
      for (const [id, b] of toolButtons) b.setAttribute('aria-pressed', String(id === tools.tool));
      for (const b of layers) b.setAttribute('aria-pressed', String(b.dataset.layer === tools.layer));
      const t = TP.TOOLS.find((q) => q && q.id === tools.tool);
      flowKey.hidden = tools.layer !== 'flow';
      strip.hidden = !t;
      stage.dataset.tool = tools.tool || '';
      if (!t) return;
      const laying = ['road', 'bridge', 'tunnel'].includes(t.id);
      const type = TP.LANES[tools.lanes];
      const shape = TP.SHAPES.find((q) => q.id === tools.shape);
      const plainTip = shape.id === 'smooth' ? ((t.id === 'road' || (type.mw && !type.r)) && type.tip) || t.tip : shape.tip;
      tip.replaceChildren(...(laying ? [h('b', {}, `${type.name}. `), plainTip] : [t.tip]));
      const seg = (list, now, pick) => h('div', { class: 'tp-seg' }, list.map(([id, name]) => h('button', { type: 'button', class: 'tp-btn', 'aria-pressed': String(id === now), onclick: () => (pick(id), tools.refresh(), G.toolChanged()) }, name)));
      const parts = [];
      if (laying) {
        const pic = (l, i) => h('button', { type: 'button', class: 'tp-lanebtn', title: l.name, 'aria-label': l.name, 'aria-pressed': String(i === tools.lanes), onclick: () => ((tools.lanes = i), tools.refresh(), G.toolChanged()) }, roadPicture(l));
        const all = TP.LANES.map(pic);
        parts.push(h('div', { class: 'tp-lanepick' }, all.slice(0, 5), h('hr'), all.slice(5)));
        const pick = (q) => h('button', { type: 'button', class: 'tp-btn', title: `${q.name} (H for the next)`, 'aria-pressed': String(q === shape), onclick: () => tools.setShape(q.id) }, ico(q.id), h('span', {}, q.name));
        const l = tools.level();
        const lift = (step, name, icon) => h('button', { type: 'button', class: 'tp-btn tp-btn--icon', title: `${name} (${step > 0 ? 'Page Up' : 'Page Down'}, with Shift for half steps)`, 'aria-label': name, onclick: (e) => tools.raise(e.shiftKey ? step / 2 : step) }, ico(icon));
        parts.push(
          h(
            'div',
            { class: 'tp-how' },
            h('div', { class: 'tp-seg', role: 'group', 'aria-label': 'Shape' }, TP.SHAPES.map(pick)),
            h('button', { type: 'button', class: 'tp-btn', title: 'Round off angles to 15° and lengths to 5 m (J)', 'aria-label': 'Snap angles', 'aria-pressed': String(tools.snaps[shape.id]), onclick: () => tools.setSnap(!tools.snaps[shape.id]) }, ico('angle'), h('span', {}, 'Snap')),
            h('div', { class: 'tp-height', role: 'group', 'aria-label': 'Height' }, lift(-1, 'Lower', 'down'), h('b', { 'aria-live': 'polite', 'data-level': l > 0 ? 'up' : l < 0 ? 'down' : 'ground' }, tools.levelName(l)), lift(1, 'Higher', 'up')),
          ),
        );
      }
      if (t.id === 'lane') parts.push(seg([[true, 'Both directions'], [false, 'Just the side I click']], tools.laneBoth, (v) => (tools.laneBoth = v))); // prettier-ignore
      extras.replaceChildren(...parts);
    };

    // ---------------------------------------------------------------- pins over the town
    const pinMap = new Map();
    function clearPins() {
      for (const p of pinMap.values()) p.el.remove();
      pinMap.clear();
    }
    function pin(key, make) {
      let p = pinMap.get(key);
      if (!p) {
        p = make();
        pins.append(p.el);
        pinMap.set(key, p);
      }
      p.keep = true;
      return p;
    }
    function updatePins() {
      for (const p of pinMap.values()) p.keep = false;
      const c = G.city;
      for (const q of c.places) {
        if (q.linked || G.choosing) continue;
        const name = TP.PLACES[q.type].name;
        const p = pin('p' + q.id, () => {
          const ringEl = h('i', { class: 'tp-pin__ring' });
          const el = btn('tp-pin', `${name} needs a road`, () => {
            tools.fly(q.x, q.y);
            G.select({ kind: 'place', id: q.id });
          }, ringEl, ico(q.type)); // prettier-ignore
          return { el, ringEl, x: q.x, y: q.y, z: 34 };
        });
        const left = clamp(1 - q.off / TP.RULES.grace, 0, 1);
        p.ringEl.style.setProperty('--left', left.toFixed(3));
        p.el.classList.toggle('is-late', left <= 0);
      }
      for (const e of c.exits) {
        if (e.linked || G.choosing) continue;
        const end = c.plan.n[`x${e.id}_e`];
        if (!end) continue;
        const p = pin('x' + e.id, () => {
          const n = h('b');
          const el = btn('tp-pin tp-pin--road', `Road from ${e.name}: not joined up yet`, () => showExit(e), ico('sign'), n);
          return { el, n, x: end.x, y: end.y, z: 24 };
        });
        p.n.textContent = e.wait || '';
      }
      if (G.choosing && !G.choosing.spot)
        for (const q of G.choosing.spots) pin(`n${q.i},${q.j}`, () => ({ el: btn('tp-pin tp-pin--land', 'Build here next', () => chooseKind(q), ico('plus')), x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2, z: 0 }));
      for (const e of G.choosing ? [] : hotspots().slice(0, 4)) {
        if (e.n < 4) continue;
        const p = pin('q' + e.N.id, () => {
          const n = h('b');
          const el = btn('tp-pin tp-pin--queue', 'Queue', () => {
            const N = G.city.sim.net.nodes.get(e.N.id);
            if (!N) return;
            tools.fly(N.x, N.y, Math.min(tools.goal.span, 330));
            if (N.arms.length > 2) G.select({ kind: 'node', id: N.id });
          }, ico('car'), n); // prettier-ignore
          return { el, n, x: e.N.x, y: e.N.y, z: (e.N.z || 0) + 16 };
        });
        p.n.textContent = e.n;
        const why = G.causeOf(e.N);
        p.el.title = `${e.n} cars waiting. ${why ? why.join(' ') : ''}`;
        p.el.setAttribute('aria-label', p.el.title);
      }
      for (const [key, p] of pinMap) {
        if (p.keep) continue;
        p.el.remove();
        pinMap.delete(key);
      }
    }
    function movePins() {
      const w = stage.clientWidth;
      const hh = stage.clientHeight;
      for (const p of pinMap.values()) {
        const q = G.view.project(p.x, p.y, p.z);
        const x = clamp(q.x, 34, w - 34);
        const y = clamp(q.y, 118, hh - 128);
        const off = Math.abs(x - q.x) + Math.abs(y - q.y) > 2;
        p.el.classList.toggle('is-off', off);
        p.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      }
      const hs = tools.handles();
      handleBox.hidden = !hs;
      if (hs) {
        const s = {};
        for (const k in lifts) {
          const { el, now } = lifts[k];
          el.hidden = !!hs[k].stuck;
          const q = G.view.project(hs[k].x, hs[k].y, hs[k].z);
          // Beyond the end of the road, out of the way of the handles that bend it.
          const o = hs[k === 'a' ? 'c1' : 'c2'];
          const e = G.view.project(o.x, o.y, o.z);
          const far = Math.hypot(q.x - e.x, q.y - e.y) || 1;
          el.style.transform = `translate(${(q.x + ((q.x - e.x) / far) * 46).toFixed(1)}px,${(q.y + ((q.y - e.y) / far) * 58).toFixed(1)}px) translate(-50%,-50%)`;
          const name = tools.levelName(hs[k].lv);
          if (now.textContent !== name) now.textContent = name;
        }
        for (const k in knobs) {
          s[k] = G.view.project(hs[k].x, hs[k].y, hs[k].z);
          knobs[k].style.transform = `translate(${s[k].x.toFixed(1)}px,${s[k].y.toFixed(1)}px)`;
        }
        [[s.a, s.c1], [s.b, s.c2]].forEach(([p, q], i) => {
          const l = lines.children[i];
          l.setAttribute('x1', p.x);
          l.setAttribute('y1', p.y);
          l.setAttribute('x2', q.x);
          l.setAttribute('y2', q.y);
        }); // prettier-ignore
      }
      const posts = tools.posts();
      postLines.forEach((l, i) => {
        const p = posts[i];
        postTags[i].hidden = !p;
        l.style.display = p ? '' : 'none';
        if (!p) return;
        const [a, b] = [G.view.project(p.x, p.y, 0), G.view.project(p.x, p.y, p.z)];
        for (const [k, v] of [['x1', a.x], ['y1', a.y], ['x2', b.x], ['y2', b.y]]) l.setAttribute(k, v);
        const name = tools.levelName(p.lv);
        if (postTags[i].textContent !== name) postTags[i].textContent = name;
        postTags[i].dataset.level = p.lv < 0 ? 'down' : 'up';
        postTags[i].style.transform = `translate(${(b.x + 12).toFixed(1)}px,${(b.y - 13).toFixed(1)}px)`;
      }); // prettier-ignore
      if (!quote.hidden && pointer) {
        const half = quote.offsetWidth / 2 + 8;
        const y = pointer.y < 90 ? pointer.y + 26 : pointer.y - 22 - quote.offsetHeight;
        quote.style.transform = `translate(${clamp(pointer.x, half, w - half) - half + 8}px,${y}px)`;
      }
    }

    // ---------------------------------------------------------------- the readouts
    const SEASON_ICON = ['spring', 'summer', 'autumn', 'winter'];
    function paint() {
      const c = G.city;
      if (!c || !G.playing) return;
      const k = c.clock();
      when.textContent = `${TP.SEASONS[k.season]}, year ${k.year}`;
      yearBar.forEach((b, i) => (b.firstChild.style.transform = `scaleX(${i < k.season ? 1 : i === k.season ? k.phase : 0})`));
      const now = c.event();
      const next = c.event(1);
      const showNext = k.phase > 0.5 || !now.on;
      const e = showNext ? next : now;
      const nextSeason = (k.season + 1) % 4;
      soonIcon.replaceChildren(ico(SEASON_ICON[showNext ? nextSeason : k.season]));
      soonText.textContent = showNext ? (next.on ? `Next: ${e.name.toLowerCase()}. ${e.note}` : `${TP.SEASONS[nextSeason]} is next`) : `${e.name}. ${e.note}`;
      if (c.endless) paintGoal(c);
      else {
        cash.textContent = T$(Math.max(0, c.cash()));
        cashNote.textContent = `+${T$(TP.RULES.grant(k.year))} next spring`;
      }
      const pc = Math.round(c.meter * 100);
      const left = Math.max(0, TP.RULES.countdown - c.alarm);
      jamText.textContent = c.stalled ? 'Growth paused' : c.alarm ? `${left} s to clear it` : pc < 2 && c.trend <= 0 ? 'Flowing' : `${pc}%${c.trend > 0.0004 ? ', rising' : c.trend < -0.0004 ? ', easing' : ''}`;
      jamFill.style.clipPath = `inset(0 ${(100 - c.meter * 100).toFixed(1)}% 0 0 round 8px)`;
      flowNow.textContent = `${Math.round(c.flow * 100)}% flowing`;
      jam.classList.toggle('is-bad', c.stalled || c.meter > 0.7);
      jam.classList.toggle('is-alarm', c.alarm > 0);
      updatePins();
      panels.tick();
      if (tools.sel && tools.sel.quiet) panels.el.hidden = true;
      coaching();
    }
    function paintGoal(c) {
      const n = c.residents();
      const need = c.target();
      const { good, ready } = c.goal;
      const full = !ready && !c.frontier().length;
      goalGo.hidden = !ready || !!G.choosing;
      goalBar.hidden = ready || full;
      const people = `${n.toLocaleString('en-GB')} residents`;
      if (full) {
        cash.textContent = people;
        cashNote.textContent = 'The map is as big as it gets';
      } else if (ready) {
        cash.textContent = people;
        cashNote.textContent = 'You’ve earned more land';
      } else if (n < need) {
        cash.textContent = `${n} of ${need}`;
        cashNote.textContent = 'residents for more land';
        goalFill.style.transform = `scaleX(${clamp(n / need, 0, 1)})`;
      } else {
        const wait = c.meter >= TP.ENDLESS.calm;
        cash.textContent = people;
        cashNote.textContent = wait ? 'Clear the queues to earn land' : `${TP.ENDLESS.good - good} s of good traffic to go`;
        goalFill.style.transform = `scaleX(${clamp(good / TP.ENDLESS.good, 0, 1)})`;
      }
    }
    function showExit(e) {
      const p = G.city.plan.n[`x${e.id}_e`] || e;
      tools.fly(p.x, p.y, Math.min(tools.goal.span, 520));
      G.select({ kind: 'exit', id: e.id });
    }

    // ---------------------------------------------------------------- choosing new land
    G.choosing = null; // { spots, spot, was }
    const plot = (q, k, tint) => {
      const m = 12;
      const pts = [[q.x0 + m, q.y0 + m], [q.x1 - m, q.y0 + m], [q.x1 - m, q.y1 - m], [q.x0 + m, q.y1 - m], [q.x0 + m, q.y0 + m]].map(([x, y]) => ({ x, y })); // prettier-ignore
      G.view.strip('plot' + k, q && { pl: TP.polyline(pts), half: 9, y: 2, tint, solid: 1 });
    };
    function chooseLand() {
      const c = G.city;
      if (!c.goal.ready || G.choosing) return;
      const spots = c.frontier();
      const was = G.speed;
      G.setSpeed(0);
      if (tools.tool) tools.pick(tools.tool);
      if (tools.layer !== 'all') tools.setLayer('all');
      G.select(null);
      G.choosing = { spots, spot: null, was };
      stage.dataset.choosing = '';
      spotsScreen();
      paint();
    }
    function spotsScreen() {
      const ch = G.choosing;
      ch.spot = null;
      ch.todo = null;
      ch.spots.forEach((q, k) => plot(q, k, 'move'));
      const b = G.city.box();
      const wide = stage.clientWidth / stage.clientHeight;
      const w = b.x1 - b.x0 + TP.AREA.x * 2;
      const d = b.y1 - b.y0 + TP.AREA.y * 2;
      Object.assign(tools.goal, { yaw: -14, pitch: 58 });
      tools.fly((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2 + d * 0.13, Math.max(w * 1.12, d * wide * 1.12));
      chooser.replaceChildren(
        h('h2', {}, 'Where next?'),
        h('p', {}, 'Click a side to see what the land there could be.'),
        h('div', { class: 'tp-chooser__row' }, h('button', { type: 'button', class: 'tp-btn', onclick: () => G.stopChoosing() }, 'Decide later')),
      ); // prettier-ignore
      chooser.hidden = false;
      paint();
    }
    function chooseKind(q) {
      const ch = G.choosing;
      ch.spot = q;
      ch.spots.forEach((o, k) => (o === q ? plot(o, k, 'move') : G.view.strip('plot' + k, null)));
      tools.fly((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2 + TP.AREA.y * 0.4, 2300);
      const cards = G.city.choices(q.i, q.j).map((kind) => {
        const pic = h('canvas', { width: 192, height: 132 });
        const card = h('button', { type: 'button', class: 'tp-map tp-map--tall', disabled: true, onclick: () => takeLand(q, kind) }, pic, h('b', {}, TP.LANDS[kind].name), h('span', {}, TP.LANDS[kind].note));
        return { kind, pic, card };
      });
      ch.todo = cards.slice();
      chooser.replaceChildren(
        h('h2', {}, 'What’s out there?'),
        h('div', { class: 'tp-maps tp-maps--three' }, cards.map((k) => k.card)),
        h('div', { class: 'tp-chooser__row' }, h('button', { type: 'button', class: 'tp-btn', onclick: spotsScreen }, 'Another side'), h('button', { type: 'button', class: 'tp-btn', onclick: () => G.stopChoosing() }, 'Decide later')),
      ); // prettier-ignore
      paint();
    }
    /** Working out what land would look like takes a moment, so do one a frame. */
    function survey() {
      const ch = G.choosing;
      if (!ch || !ch.todo || !ch.todo.length || (ch.beat = !ch.beat)) return;
      const { kind, pic, card } = ch.todo.shift();
      const a = G.city.look(ch.spot.i, ch.spot.j, kind);
      const at = (key, x, y) => {
        const u = clamp((x - a.ox) / 10, 0, a.gw - 1.001); // see CELL in land.js
        const v = clamp((y - a.oy) / 10, 0, a.gh - 1.001);
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const g = a[key];
        const k = j * a.gw + i;
        const [p, q] = [u - i, v - j];
        return (g[k] * (1 - p) + g[k + 1] * p) * (1 - q) + (g[k + a.gw] * (1 - p) + g[k + a.gw + 1] * p) * q;
      };
      drawLand(pic, a, (x, y) => at('wat', x, y), (x, y) => at('hil', x, y));
      card.disabled = false;
    }
    function takeLand(q, kind) {
      if (!G.city.expand(q.i, q.j, kind)) return;
      const { was } = G.choosing;
      G.stopChoosing();
      G.setSpeed(was || 1);
      tools.fly((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 1500);
      tools.goal.pitch = 46;
      save();
    }
    G.chooseLand = chooseLand;
    G.stopChoosing = function () {
      const ch = G.choosing;
      if (!ch) return;
      ch.spots.forEach((q, k) => G.view.strip('plot' + k, null));
      G.choosing = null;
      delete stage.dataset.choosing;
      chooser.hidden = true;
      if (ch.was) G.setSpeed(ch.was);
      tools.fly(tools.goal.x, tools.goal.y);
      paint();
    };

    function tell(icon, text, go) {
      const el = h('button', { type: 'button', class: 'tp-card tp-note', onclick: () => go && go() }, ico(icon), h('span', {}, text));
      news.append(el);
      while (news.children.length > 3) news.firstChild.remove();
      setTimeout(() => el.classList.add('is-leaving'), 9000);
      setTimeout(() => el.remove(), 9400);
    }
    let bannerTimer = 0;
    function announce(icon, title, rows, ms = 6000) {
      banner.replaceChildren(ico(icon), h('div', {}, h('h2', {}, title), rows.filter(Boolean).map((r) => h('p', {}, r))));
      banner.hidden = false;
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => (banner.hidden = true), ms);
    }

    // ---------------------------------------------------------------- what the town has to say
    let lastArea = null;
    const hooks = {
      changed() {
        if (!G.view || !G.city) return;
        G.view.changed('roads');
        G.view.changed('homes');
        tools.refresh();
      },
      say(kind, data) {
        if (!G.view || !G.city) return;
        const p = data && data.place;
        const goTo = p && (() => (tools.fly(p.x, p.y), G.select({ kind: 'place', id: p.id })));
        const name = p && TP.PLACES[p.type].name;
        if (kind === 'place') {
          G.view.changed('places');
          if (G.playing) tell(p.type, name === 'Shops' ? 'New shops have opened. They need a road.' : `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name.toLowerCase()} has opened. It needs a road.`, goTo);
        } else if (kind === 'bigger') {
          G.view.changed('places');
          tell(p.type, `${name} has grown. Expect more traffic.`, goTo);
        } else if (kind === 'linked') {
          if (G.playing) tell(p.type, `${name}: connected.`, goTo);
        } else if (kind === 'home') G.view.fresh(data.home);
        else if (kind === 'homegone') G.view.changed('homes');
        else if (kind === 'moved') tell('demolish', data.n > 1 ? `${data.n} homes made way for the change.` : 'A home made way for the change.');
        else if (kind === 'season') {
          G.view.changed('places');
          const e = data.event;
          announce(SEASON_ICON[data.season], data.season ? TP.SEASONS[data.season] : `Spring, year ${data.year}`, [
            e.on && `${e.name}. ${e.note}`,
            data.grant > 0 && `New budget: ${T$(data.grant)}. The town limits have grown.`,
            data.road && `A road from ${data.road.name} has reached the map. Join it to yours to let its traffic in, for a ${T$(TP.RULES.welcome)} grant.`,
            data.tax > 0 && `Road tax: ${T$(data.tax)}`,
          ]);
          save();
        } else if (kind === 'road') {
          if (!G.playing) return;
          const e = data.exit;
          tell('sign', `The road from ${e.name} isn’t joined up yet.`, () => showExit(e));
          if (G.city.endless) announce('land', 'The map has grown', [`${TP.LANDS[lastArea.kind].name}. ${TP.LANDS[lastArea.kind].note}`, `A road from ${e.name} has reached it. Join it to yours to let its traffic in.`], 8000);
        } else if (kind === 'welcome') {
          if (G.playing) tell('sign', `${data.exit.name} is connected.${data.sum ? ` Grant: ${T$(data.sum)}.` : ''} Expect visitors.`, () => showExit(data.exit));
        } else if (kind === 'area') {
          lastArea = data.area;
          if (G.playing) announce('land', 'The map has grown', [`${TP.LANDS[lastArea.kind].name}. ${TP.LANDS[lastArea.kind].note}`]);
        } else if (kind === 'ready') {
          if (G.playing) announce('land', 'More land is yours', ['The town is big enough and the traffic is moving. Choose where it grows next, top right.'], 9000);
          save();
        } else if (kind === 'stall') announce('car', 'Gridlock', ['Nobody new will move in, and nothing will open, until the queues ease.'], 9000);
        else if (kind === 'unstall') announce('car', 'Growing again', ['The roads are clear enough for people to move in.'], 4500);
        else if (kind === 'alarm') announce('car', 'Gridlock!', ['The town is seizing up. Clear the worst queues before the time runs out.'], 9000);
        else if (kind === 'calm') announce('car', 'Moving again', ['That was close.'], 3500);
        else if (kind === 'over') finish();
      },
    };

    // ---------------------------------------------------------------- first-run help
    const lesson = { step: -1 };
    function startLesson() {
      lesson.step = 0;
      lesson.shown = null;
    }
    function coaching() {
      const c = G.city;
      if (lesson.step < 0) return;
      const linked = c.places.filter((p) => p.linked).length;
      const say = (n, title, text, last) => {
        if (lesson.shown === n) return;
        lesson.shown = n;
        coach.replaceChildren(h('h2', {}, title), h('p', {}, text), h('button', { type: 'button', class: 'tp-btn', onclick: endLesson }, last ? 'Got it' : 'Skip the tips'));
        coach.hidden = false;
      };
      if (!linked) {
        say(0, 'Connect the office', 'Drag from the end of the county road to the end of the office’s drive. Follow the green line.');
        const a = c.plan.n.x0_e;
        const p = c.places[0];
        const b = p && c.plan.n[p.join];
        if (a && b && tools.tool === 'road') {
          const [c1, c2] = TP.autoCurve(c.plan, { node: 'x0_e', ...a }, { node: p.join, ...b });
          G.view.strip('guide', { pl: TP.polyline(TP.bezierPts(a, c1, c2, b, 24)), half: 3, tint: 'move', solid: 0.55 });
        } else G.view.strip('guide', null);
        return;
      }
      G.view.strip('guide', null);
      if (linked < 2) say(1, 'Now the shops', 'Run a road from there to the shops. Homes appear along your roads by themselves, and the people in them drive to work.');
      else if (!lesson.queue) {
        say(2, 'Keep it moving', 'New places keep opening and the traffic keeps growing. When cars queue, click the junction: signs, lights, a roundabout or another lane. ' + (c.endless ? 'If the gridlock bar fills up, the town stops growing until you clear it. Grow to the target, top right, and you can add land.' : 'If the gridlock bar fills up and stays full, the run is over.'), true);
      }
    }
    function endLesson() {
      lesson.step = -1;
      coach.hidden = true;
      if (G.view) G.view.strip('guide', null);
      prefs.taught = true;
      savePrefs();
    }

    // ================================================================ saving
    function save() {
      if (!G.city || G.city.over || !G.playing || G.city.time < 1) return;
      storage.set(slotOf(G.city), G.city.save());
      if (prefs.last !== slotOf(G.city)) {
        prefs.last = slotOf(G.city);
        savePrefs();
      }
      if (G.city.endless) {
        const now = { residents: G.city.residents(), areas: G.city.land.areas.length };
        if (now.residents > storage.get('best:endless', { residents: 0 }).residents) storage.set('best:endless', now);
      }
    }
    kit.onHide(signal, save);

    // ================================================================ menus
    const newSeed = () => Math.floor(Math.random() * 1e6) + 1;
    let seeds = {};
    let lands = {};
    const bestOf = (map) => storage.get('best:' + map, 0);
    /** Paint a picture of the land in rectangle q. */
    function drawLand(c, q, water, hill) {
      const { width: W, height: H } = c;
      const g = c.getContext('2d');
      const im = g.createImageData(W, H);
      const sx = (q.x1 - q.x0) / W;
      const sy = (q.y1 - q.y0) / H;
      for (let j = 0; j < H; j++) {
        for (let i = 0; i < W; i++) {
          const x = q.x0 + (i + 0.5) * sx;
          const y = q.y0 + (j + 0.5) * sy;
          const w = water(x, y);
          const s = hill(x, y);
          const lit = clamp((s - hill(x + 14, y + 10)) * 5, -34, 34);
          const col = w < 0 ? [84, 160, 168] : w < 7 ? [226, 205, 158] : [152 + s * 0.9 + lit, 184 - s * 0.6 + lit, 98 + s * 0.8 + lit];
          im.data.set([...col, 255], (j * W + i) * 4);
        }
      }
      g.putImageData(im, 0, 0);
      return c;
    }
    /** Endless towns start on the middle of the map, so that's all their picture shows. */
    function thumb(map, endless) {
      const land = lands[map] || (lands[map] = TP.makeLand(map, seeds[map]));
      const { x, y } = endless ? TP.START : TP.FULL;
      return drawLand(h('canvas', { width: 170, height: 115 }), { x0: -x, y0: -y, x1: x, y1: y }, land.water, land.hill);
    }
    function enter(city) {
      if (city !== G.city) open(city);
      G.playing = true;
      G.looking = false;
      stage.dataset.mode = slotOf(city);
      hud.hidden = false;
      started = Object.values(city.plan.s).some((S) => !S.free);
      town.querySelector('h1').textContent = TP.MAPS[city.map].name;
      overlay.hide();
      tools.sel = null;
      if (tools.tool) tools.pick(tools.tool);
      G.toolChanged();
      G.setSpeed(started ? 1 : 0);
      if (!started) {
        speeds.forEach((b) => b.setAttribute('aria-pressed', 'false'));
        tools.pick('road');
        if (!prefs.taught) startLesson();
      }
      tools.look(framing(city));
      paint();
    }
    /** A camera position that takes in everything built so far. */
    function framing(city) {
      const pts = [...city.places, ...city.homes, ...Object.values(city.plan.n)].filter((p) => city.inside(p.x, p.y, 30));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const wide = stage.clientWidth / stage.clientHeight;
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 12, span: clamp(Math.max(x1 - x0 + 190, (y1 - y0 + 170) * wide * 0.78), 520, 1300), yaw: -14, pitch: 42 };
    }
    const fresh = (map, pace, endless) => TP.createCity({ map, seed: seeds[map], pace, endless }, hooks);

    function chooseTown() {
      G.playing = false;
      hud.hidden = true;
      seeds = { river: newSeed(), lakes: newSeed(), coast: newSeed(), hills: newSeed() };
      lands = {};
      let map = TP.MAPS[prefs.map] ? prefs.map : 'river';
      let mode = prefs.mode === 'endless' ? 'endless' : 'town';
      const show = () => {
        open(fresh(map, prefs.pace, mode === 'endless'));
        tools.look({ x: -130, y: 40, span: 1380, yaw: -14, pitch: 42 });
      };
      const maps = h('div', { class: 'tp-maps' });
      const drawMaps = () => {
        const cards = Object.entries(TP.MAPS).map(([id, m]) => {
          const best = mode === 'town' && bestOf(id);
          const b = h(
            'button',
            {
              type: 'button',
              class: 'tp-map',
              'aria-pressed': String(id === map),
              onclick: () => {
                map = id;
                for (const o of cards) o.setAttribute('aria-pressed', String(o === b));
                show();
              },
            },
            thumb(id, mode === 'endless'),
            h('b', {}, m.name),
            h('span', {}, m.note),
            best ? h('em', {}, `Best: ${best.toLocaleString('en-GB')} trips`) : null,
          );
          return b;
        });
        maps.replaceChildren(...cards);
      };
      const top = storage.get('best:endless', null);
      const modes = [
        ['town', 'Town', 'A yearly budget on one map. Last as long as you can before the traffic seizes up.', null],
        ['endless', 'Endless', 'No budget and no game over. Grow, keep traffic moving, and add land in any direction.', top && `Best: ${top.residents.toLocaleString('en-GB')} residents`],
      ].map(([id, name, note, best]) => {
        const b = h('button', { type: 'button', class: 'tp-map tp-mode', 'aria-pressed': String(id === mode), onclick: () => {
          if (mode === id) return;
          mode = id;
          for (const o of modes) o.setAttribute('aria-pressed', String(o === b));
          drawMaps();
          show();
        } }, h('b', {}, name), h('span', {}, note), best ? h('em', {}, best) : null); // prettier-ignore
        return b;
      });
      drawMaps();
      show();
      const begin = (v) => {
        Object.assign(prefs, { map, mode, pace: v.pace });
        useGraphics(v);
        savePrefs();
        storage.remove(mode);
        const city = fresh(map, v.pace, mode === 'endless');
        open(city);
        enter(city);
      };
      const ask = () =>
        overlay.show({
          title: 'Throughput',
          text: 'Offices, shops and factories keep opening. Connect them, then stop the traffic seizing up.',
          content: h('div', {}, h('div', { class: 'tp-maps' }, modes), maps),
          options: [
            {
              id: 'pace',
              label: 'Growth',
              value: prefs.pace,
              choices: [
                { value: 'gentle', label: 'Gentle' },
                { value: 'standard', label: 'Standard' },
                { value: 'rush', label: 'Rush' },
              ],
            },
            graphics(),
          ],
          buttons: [
            {
              label: 'Start building',
              primary: true,
              onClick: (v) => {
                const old = mode === 'endless' && storage.get('endless', null);
                if (!old) return begin(v);
                // An endless town can be hours of work, so it isn't replaced without asking.
                overlay.show({
                  title: 'Replace your endless town?',
                  text: `${TP.MAPS[old.map].name} has ${(old.areas || []).length + 1} area${(old.areas || []).length ? 's' : ''} and will be gone for good. There’s room for one endless town at a time.`,
                  buttons: [
                    { label: 'Keep it', primary: true, onClick: () => (Object.assign(prefs, { pace: v.pace }), ask()) },
                    { label: 'Replace it', onClick: () => begin(v) },
                  ],
                });
                return undefined;
              },
            },
            SAVE.some((k) => storage.get(k, null)) ? { label: 'Back', onClick: title } : { label: 'Leave', onClick: exit },
          ],
        });
      ask();
    }
    const graphics = () => ({
      id: 'quality',
      label: 'Graphics',
      value: prefs.quality,
      choices: [
        { value: 'high', label: 'High' },
        { value: 'low', label: 'Low' },
      ],
    });
    function useGraphics(v) {
      if (v.quality === prefs.quality) return;
      prefs.quality = v.quality;
      savePrefs();
      perf.reset(v.quality === 'low' ? 1 : 0);
    }
    function load(slot) {
      const s = storage.get(slot, null);
      if (!s || s.v !== 2) return null;
      try {
        return TP.createCity({ save: s }, hooks);
      } catch (error) {
        console.warn('[Throughput] The saved town could not be read, so it has been set aside.', error.message);
        storage.remove(slot);
        return null;
      }
    }
    /** The way in: carry on with a saved town, or pick a new one. */
    function title() {
      const first = prefs.last === 'endless' ? 'endless' : 'town';
      const other = first === 'town' ? 'endless' : 'town';
      let city = load(first);
      const two = city ? storage.get(other, null) : null;
      if (!city) city = load(other);
      if (!city) return chooseTown();
      G.playing = false;
      hud.hidden = true;
      open(city);
      const b = city.box();
      tools.look({ x: (b.x0 + b.x1) / 2 - 70, y: (b.y0 + b.y1) / 2 + 20, span: Math.min(1500, (b.x1 - b.x0) * 0.95), yaw: -14, pitch: 42 });
      const k = city.clock();
      const { name } = TP.MAPS[city.map];
      const date = `${TP.SEASONS[k.season].toLowerCase()} of year ${k.year}`;
      const go = (v, c) => {
        useGraphics(v);
        if (!c) return title();
        return enter(c);
      };
      overlay.show({
        title: 'Throughput',
        text: city.endless
          ? `Your endless town, ${name}, is waiting for you: ${date}, ${city.residents().toLocaleString('en-GB')} residents on ${city.land.areas.length} area${city.land.areas.length > 1 ? 's' : ''}.`
          : `${name} is waiting for you: ${date}, ${city.trips.toLocaleString('en-GB')} trips so far.`,
        options: [graphics()],
        buttons: [
          { label: 'Carry on', primary: true, onClick: (v) => go(v, city) },
          two && { label: other === 'endless' ? 'Open the endless town' : `Open ${TP.MAPS[two.map] ? TP.MAPS[two.map].name : 'the other town'}`, onClick: (v) => go(v, load(other)) },
          { label: 'New town', onClick: (v) => (useGraphics(v), chooseTown()) },
          { label: 'Leave', onClick: exit },
        ].filter(Boolean),
      });
      return undefined;
    }
    const KEYS = [
      ['Move the view', 'WASD, arrows or drag'],
      ['Turn and tilt', 'Right-drag, or Q and E'],
      ['Zoom', 'Wheel, or + and −'],
      ['Pause, speed', 'Space, 1, 2, 3'],
      ['Motorway, slip road', 'M'],
      ['Higher, lower', 'Page Up, Page Down'],
      ['Shape, snapping', 'H, J'],
      ['Undo', 'Z'],
      ['Worst queue', 'N'],
      ['Traffic view', 'F'],
      ['Bridges, tunnels', 'U'],
      ['Put the tool down', 'Esc or right-click'],
    ];
    G.pauseMenu = function () {
      if (!G.playing || overlay.visible) return;
      G.stopChoosing();
      const was = G.speed;
      G.setSpeed(0);
      save();
      const resume = (v) => {
        useGraphics(v);
        overlay.hide();
        if (was) G.setSpeed(was);
      };
      overlay.show({
        title: 'Paused',
        content: h('dl', { class: 'tp-keys' }, KEYS.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
        options: [graphics()],
        buttons: [
          { label: 'Carry on', primary: true, onClick: resume },
          { label: 'New town', onClick: (v) => (useGraphics(v), chooseTown()) },
          { label: 'Save and leave', onClick: exit },
        ],
      });
      const esc = (e) => {
        if (!overlay.visible) return window.removeEventListener('keydown', esc);
        if (e.key !== 'Escape') return undefined;
        e.stopPropagation();
        window.removeEventListener('keydown', esc);
        return resume({ quality: prefs.quality });
      };
      setTimeout(() => window.addEventListener('keydown', esc, { signal }), 0);
    };
    function finish() {
      const c = G.city;
      storage.remove(slotOf(c));
      G.setSpeed(0);
      endLesson();
      banner.hidden = true;
      const s = c.score();
      const { best, isNew } = kit.best(storage, 'best:' + c.map, s.trips);
      const worst = hotspots()[0];
      if (worst) tools.fly(worst.N.x, worst.N.y, 420);
      setTimeout(() => {
        if (signal.aborted || G.city !== c) return;
        ending(s, best, isNew);
      }, 1500);
    }
    function ending(s, best, isNew) {
      overlay.show({
        kicker: isNew ? 'New best' : null,
        title: 'Gridlock',
        text: s.years < 1 ? 'The town seized up in its first year.' : `The town kept moving for ${s.years} year${s.years > 1 ? 's' : ''}.`,
        stats: [
          ['Trips', s.trips.toLocaleString('en-GB')],
          ['Best', best.toLocaleString('en-GB')],
          ['Drivers', s.people],
          ['Places', s.places],
        ],
        buttons: [
          { label: 'New town', primary: true, onClick: chooseTown },
          {
            label: 'Look around',
            onClick: () => {
              overlay.hide();
              if (tools.tool) tools.pick(tools.tool);
              tell('car', 'Open the menu when you’re done.', () => ending(s, best, isNew));
            },
          },
          { label: 'Leave', onClick: exit },
        ],
      });
    }

    // ================================================================ the clock
    let last = 0;
    let beat = 0;
    let autosave = 0;
    const loop = kit.loop(signal, (_dt, now) => {
      // The shared loop caps its step; on a slow computer the town should still keep time.
      const dt = clamp((now - last) / 1000, 0, 0.25);
      last = now;
      const c = G.city;
      if (!c) return;
      if (G.playing && !overlay.visible && G.speed && !c.over) {
        const run = dt * G.speed;
        const n = Math.min(15, Math.ceil(run / 0.05));
        for (let i = 0; i < n; i++) c.step(run / n);
        if ((autosave += dt) > 12) {
          autosave = 0;
          save();
        }
      }
      survey();
      tools.update(dt);
      if (!G.playing && !G.view.pictures) tools.goal.yaw += dt * 1.1;
      G.view.frame(dt);
      if (G.playing) {
        if ((beat += dt) > 0.22) {
          beat = 0;
          paint();
        }
        movePins();
      }
      perf.tick(dt);
    });
    G.step = (seconds) => {
      for (let t = 0; t < seconds; t += 0.05) G.city.step(0.05);
      paint();
    };
    G.enter = enter;
    G.open = open;
    G.hooks = hooks;
    G.perf = perf;

    try {
      makeView();
    } catch (error) {
      console.warn('[Throughput]', error.message);
      loading.textContent = 'Throughput needs 3D graphics (WebGL), and this browser has them switched off.';
      return null;
    }
    window.addEventListener('resize', () => perf.apply(), { signal });
    title();
    loading.remove();
    last = performance.now();
    loop.start();

    return () => {
      save();
      loop.stop();
      G.view.dispose();
      if (DEBUG) delete window.__throughput;
    };
  },
});
