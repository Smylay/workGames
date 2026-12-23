// Brinkhold: two holds dug into facing cliffs across a bottomless chasm. Dig into the rock, crew
// and power your hold, haul ore out of the wall and scrap out of the void, then arm the cliff face
// and break the Command Core across the gap before they break yours. The rules live in sim.js;
// this file draws the world and runs the controls.
WorkGames.registerGame('brinkhold', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/brinkhold/style.css'), kit.script('games/brinkhold/sim.js')]);
    // The proposed look, for trying out: rock with real depth and light (games/brinkhold/relief.js). Off unless asked for.
    let relief = null;
    if (/[?&]look=relief\b/.test(location.search)) {
      await kit.script('games/_shared/relief.js');
      await kit.script('games/brinkhold/relief.js');
      relief = WorkGames.holdRelief;
    }
    if (signal.aborted) return null;
    const B = WorkGames.brinkhold;
    const { C, GW, GH, SKY, ROCK, WORLD_W, GROUND_Y, BOTTOM_Y, STONE, OPEN, AIR, VOID, RUBBLE, LADDER, BEAM } = B;
    // Rooms and the structure pieces (ladders, beams, reinforcement) in one table: a piece is a 1×1 build.
    const ROOMS = Object.assign({}, B.ROOMS);
    for (const k in B.FIX) ROOMS[k] = { ...B.FIX[k], w: 1, h: 1, mount: 'fix', crew: 0, power: 0 };
    const isFixType = (t) => !!B.FIX[t];
    const BLIMP_HP = B.BLIMP.hp;
    const DEBUG = /[?&]debug\b/.test(location.search);
    const DT = 1 / 30; // simulation step (s)

    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
    const lerp = (a, b, k) => a + (b - a) * k;
    const fmtTime = kit.formatTime;
    const fmt1 = (v) => String(Math.round(v * 10) / 10);
    const hash = (a, b) => {
      let x = Math.imul((a | 0) * 374761393 + (b | 0) * 668265263, 1274126177);
      x ^= x >>> 13;
      x = Math.imul(x, 1274126177);
      return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
    };
    const hexA = (hex, a) => {
      const n = parseInt(hex.slice(1), 16);
      return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
    };

    const RES_INFO = {
      water: { name: 'Water', color: '#5ec8ff' },
      food: { name: 'Food', color: '#8fe36b' },
      ore: { name: 'Ore', color: '#ff9a4a' },
      alloy: { name: 'Alloy', color: '#d7dde6' },
      shells: { name: 'Shells', color: '#ffcf4a' },
      missiles: { name: 'Missiles', color: '#ff5f7a' },
      crystal: { name: 'Crystal', color: '#6ff3ff' },
    };
    const ACCENT = {
      core: '#46e8ff', geo: '#ff7a2f', condenser: '#5ec8ff', farm: '#7dff9a', quarters: '#ffcf86', mine: '#ffa64d',
      grapple: '#c9d2de', foundry: '#ff5a1f', shellworks: '#ffcf4a', missilefab: '#ff4a6a', depot: '#a9b3c4', repair: '#6bff9e',
      plate: '#8a929f', flak: '#ffe066', autocannon: '#ff7a4a', howitzer: '#ff9442', missile: '#ff4a6a', lance: '#7af0ff',
      lab: '#b48cff', breaker: '#ffb36b', ladder: '#c9a86a', beam: '#9aa6b4', reinforce: '#7f8c9c',
      barracks: '#ffcf86', hydro: '#7dff9a', fogcol: '#5ec8ff', geoplant: '#ff7a2f', reactor: '#9fffe0',
      vault: '#a9b3c4', smelter: '#ff5a1f', armoury: '#ffcf4a', institute: '#b48cff', bulkhead: '#8a929f',
      twincannon: '#ff9a5a', mortar: '#ffd27a', cluster: '#ff6a4a', buster: '#ff7a3a', railgun: '#c8ff7a',
      incendiary: '#ff8a3a', emp: '#6ff3ff', arc: '#b99cff', heavyflak: '#ffd23a', pointdef: '#9affb0', reactiveplate: '#ffb347', shieldproj: '#6fd8ff',
      beacon: '#ff6a8a', sentry: '#ffa05a', mesh: '#8fb8dc',
      battery: '#f2ee6a', reclaimer: '#38d6b8', refinery: '#ff8ae6', mess: '#ff9a6a', assembly: '#c7e05a',
      sickbay: '#f4f8ff', drone: '#9d7aff', yard: '#b8ff6a', magazine: '#ffb84a', seismic: '#ff8a5c',
    };
    const CATS = [
      { id: 'structure', name: 'Structure' },
      { id: 'life', name: 'Life' },
      { id: 'industry', name: 'Industry' },
      { id: 'defence', name: 'Defence' },
      { id: 'weapons', name: 'Weapons' },
    ];
    const MOUNT_TEXT = {
      inside: 'Goes in dug-out rock, or on solid ground',
      face: 'Hangs on the cliff face, open to the chasm',
      clad: 'Bolts onto rock or any room',
      fix: 'Drag to lay a run of them',
    };
    // Weather: names and words for the opening ceasefire's cause and for the lulls (B.WX.KINDS: gale, eclipse, ion, fog).
    const WX_NAME = { gale: 'Gale', eclipse: 'Eclipse', ion: 'Ion storm', fog: 'Fog' };
    const WX_SHORT = { gale: 'Gale', eclipse: 'Eclipse', ion: 'Ion', fog: 'Fog' };
    const WX_THE = { gale: 'the gale', eclipse: 'the eclipse', ion: 'the ion storm', fog: 'the fog' };
    const WX_OPEN = {
      gale: 'A gale is howling down the chasm: no shell would fly true.',
      eclipse: 'The long eclipse: it is too dark to aim across the chasm.',
      ion: 'An ion storm has blinded every gunsight.',
      fog: 'A fog bank fills the chasm: nobody can see across.',
    };
    const WX_RISING = { gale: 'A gale is rising', eclipse: 'An eclipse is coming', ion: 'An ion storm is rising', fog: 'A fog bank is rolling in' };
    const WX_PASSED = { gale: 'The gale has passed', eclipse: 'The eclipse has passed', ion: 'The ion storm has passed', fog: 'The fog has lifted' };
    const WX_EXTRA = { fog: 'Condensers make triple water while it lasts.', ion: 'Sentry guns and shields are down too.' };
    // The weather over the world: [r, g, b, alpha at full cover]. Near opaque, so nothing shows through but what is cleared of it.
    const WX_VEIL = { gale: [74, 54, 34, 1], eclipse: [3, 3, 7, 1], ion: [6, 13, 40, 1], fog: [152, 158, 164, 1] };
    // The clouds that drift over the weather: patches a little lighter and a little darker than the kind's colour (the weather stays fully opaque far from your hold; only its colour varies).
    const WX_CLOUD = {
      gale: { light: [112, 84, 52], dark: [34, 24, 14], aL: 0.55, aD: 0.55, v: 70 },
      eclipse: { light: [16, 17, 30], dark: [0, 0, 2], aL: 0.6, aD: 0.5, v: 8 },
      ion: { light: [20, 40, 100], dark: [2, 6, 20], aL: 0.5, aD: 0.5, v: 26 },
      fog: { light: [198, 204, 210], dark: [118, 124, 132], aL: 0.55, aD: 0.55, v: 14 },
    };
    const WX_CLEAR = 1; // cells around your hold that the weather lifts off completely
    const WX_FADE = 6; // cells from your hold where it is back at full weather
    // How much of the weather stays inside your own dug-out hold: a light touch, the eclipse darkest (your lamps light it).
    const WX_INSIDE = { gale: 0.1, eclipse: 0.42, ion: 0.08, fog: 0.14 };
    const WX_TOP = 0.3; // how much of the weather lifts off your clifftop, so the surface shows faintly
    const WX_BUILT = 0.62; // and how much more off your own rooms and blueprints up there
    const STATUS_TEXT = {
      ceasefire: 'Ready, holding fire for the ceasefire',
      firing: 'Firing',
      reloading: 'Reloading',
      charging: 'Charging',
      'no target': 'Nothing to aim at',
      'no power': 'No power',
      stunned: 'Stopped by a pulse',
      watching: 'Watching the sky',
    };

    // ================================================================ state
    let M = null;
    let speed = 1;
    let paused = false;
    let showStruct = false; // structure view: which ceilings hold and which will crack
    let structTip = false;
    let mode = 'select'; // 'select' | 'dig' | 'build' | 'target'
    let buildType = null;
    let cat = 'life';
    let selected = null; // { side, id } | { side: 0, plan }
    let raidN = 3; // soldiers to send on the next blimp
    let targeting = null; // ids of your guns being aimed
    let hover = null; // { x, y, sx, sy }
    let ghost = null;
    let bridgeHint = null; // cells the 'Lay ladders' button would lay, lit while the pointer is on it
    let ghostKey = '';
    let hints = null;
    let view = 'home';
    let flight = null;
    let endT = 0;
    let shake = 0;
    let warned60 = false;
    let wreckTips = 0;
    const cam = { x: 400, y: 400, z: 0.8 };
    const fx = { parts: [], floaters: [], tracers: [], decals: [] };
    const bakes = [null, null];

    // ================================================================ DOM
    const ui = h('div', { class: 'bh' });
    const canvas = h('canvas', { class: 'bh-canvas' });
    const vignette = h('div', { class: 'bh-vignette' }); // a CSS overlay: the screen-wide gradient is the GPU's job, not the canvas's
    const g = canvas.getContext('2d');

    const warLabel = h('span', { class: 'bh-war__label' }, 'Ceasefire');
    const warTime = h('span', { class: 'bh-war__time' }, '0:00');
    const coreBar = (who, name) => {
      const fill = h('i');
      const el = h('div', { class: `bh-core bh-core--${who}`, title: name }, h('span', { class: 'bh-core__name' }, name), h('span', { class: 'bh-core__bar' }, fill));
      return { el, fill };
    };
    const myCore = coreBar('you', 'Your core');
    const foeCore = coreBar('foe', 'Their core');
    const speedBtns = [0, 1, 2, 3].map((v) =>
      h('button', { type: 'button', class: 'bh-speed__btn', title: v ? `${v}× speed (${v})` : 'Pause (Space)', 'aria-label': v ? `${v}× speed` : 'Pause', 'aria-pressed': 'false', onclick: () => setSpeed(v) }, v ? `${v}×` : '❚❚'),
    );
    const menuBtn = h('button', { type: 'button', class: 'bh-iconbtn', title: 'Menu (Esc)', 'aria-label': 'Menu', onclick: () => openMenu() }, '☰');
    const structBtn = h('button', { type: 'button', class: 'bh-iconbtn', title: 'Structure view (G): which ceilings hold and which will crack', 'aria-label': 'Structure view', 'aria-pressed': 'false', onclick: () => toggleStruct() }, '▦');
    const researchBtn = h('button', { type: 'button', class: 'bh-iconbtn', title: 'Research (R)', 'aria-label': 'Research', onclick: () => showResearch() }, '⚗');
    const topBar = h('div', { class: 'bh-top bh-box' }, h('div', { class: 'bh-war' }, warLabel, warTime), myCore.el, foeCore.el, h('div', { class: 'bh-speed' }, speedBtns), structBtn, researchBtn, menuBtn);

    const mini = h('canvas', { class: 'bh-mini', width: 480, height: 150, title: 'Click to look there' });
    const gm = mini.getContext('2d');
    const banner = h('div', { class: 'bh-banner', hidden: true });
    const pausedTag = h('div', { class: 'bh-paused', hidden: true }, 'Paused');
    const hint = h('div', { class: 'bh-hint', hidden: true });
    const tip = h('div', { class: 'bh-tip', hidden: true });

    // Panel over the chasm
    const homeBtn = h('button', { type: 'button', class: 'bh-view', 'aria-pressed': 'true', title: 'Your hold (H)', onclick: () => frameView('home') }, 'Home');
    const foeBtn = h('button', { type: 'button', class: 'bh-view', 'aria-pressed': 'false', title: 'Their hold (Tab)', onclick: () => frameView('enemy') }, 'Enemy');
    const minBtn = h('button', { type: 'button', class: 'bh-iconbtn bh-panel__min', title: 'Fold the panel', 'aria-label': 'Fold the panel', 'aria-expanded': 'true', onclick: () => togglePanel() }, '▾');
    const stockEls = {};
    const stocks = h(
      'div',
      { class: 'bh-stocks' },
      B.RES.map((k) => {
        const val = h('b');
        const cap = h('span', { class: 'bh-stock__cap' });
        const rate = h('span', { class: 'bh-stock__rate' });
        const el = h('div', { class: 'bh-stock', title: `${RES_INFO[k].name}: in store / limit, and change per minute` }, h('span', { class: 'bh-stock__name' }, h('i', { style: `background:${RES_INFO[k].color}` }), RES_INFO[k].name, rate), h('span', { class: 'bh-stock__val' }, val, cap));
        stockEls[k] = { el, val, cap, rate };
        return el;
      }),
    );
    const crewVal = h('b');
    const crewSub = h('span', { class: 'bh-stock__cap' });
    const crewEl = h('div', { class: 'bh-stock', title: 'Crew / bunks. Crew not running a room dig.' }, h('span', { class: 'bh-stock__name' }, h('i', { style: 'background:#ffd38a' }), 'Crew'), h('span', { class: 'bh-stock__val' }, crewVal, crewSub));
    stocks.append(crewEl);
    const powFill = h('i');
    const powText = h('span', { class: 'bh-power__text' });
    const powerEl = h('div', { class: 'bh-power', title: 'Power used / made. Short power slows every powered room.' }, h('span', { class: 'bh-power__name' }, 'Power'), h('span', { class: 'bh-power__bar' }, powFill), powText);

    const toolSelect = h('button', { type: 'button', class: 'bh-tool', 'aria-pressed': 'true', title: 'Select (Esc)', onclick: () => setMode('select') }, 'Select');
    const toolDig = h('button', { type: 'button', class: 'bh-tool', 'aria-pressed': 'false', title: 'Mark rock to dig (X)', onclick: () => setMode(mode === 'dig' ? 'select' : 'dig') }, 'Dig');
    const catBtns = {};
    const cats = h(
      'div',
      { class: 'bh-cats', role: 'tablist' },
      CATS.map((c) => {
        catBtns[c.id] = h('button', { type: 'button', class: 'bh-cat', role: 'tab', 'aria-selected': String(c.id === cat), onclick: () => setCat(c.id) }, c.name);
        return catBtns[c.id];
      }),
    );
    const palette = h('div', { class: 'bh-palette' });
    const palBtns = {};
    const ctxEl = h('div', { class: 'bh-ctx' });
    const panelBody = h('div', { class: 'bh-panel__body' }, h('div', { class: 'bh-tools' }, toolSelect, toolDig), cats, palette, ctxEl);
    const panel = h(
      'div',
      { class: 'bh-panel bh-box' },
      h('div', { class: 'bh-panel__head' }, h('span', { class: 'bh-panel__title' }, 'Brinkhold'), homeBtn, foeBtn, minBtn),
      stocks,
      powerEl,
      panelBody,
    );

    ui.append(canvas, vignette, topBar, mini, panel, banner, pausedTag, hint, tip);
    root.append(ui);
    const overlay = kit.overlay(root);
    overlay.el.classList.add('bh-overlay');

    // ================================================================ camera
    let cw = 1;
    let ch = 1;
    let dpr = 1;
    // Adaptive sharpness. Frame time here is nearly all canvas fill (about 3,000 rects a frame by the late game),
    // so it scales with pixel count: on a PC that can't hold 60 fps the picture is drawn at fewer pixels
    // (the CSS size stays put) and sharpens again once the PC keeps up.
    // It judges frame cadence (the gap between animation frames), never the time a draw call takes: Chrome defers
    // canvas rasterisation, so a call returns long before its pixels exist. And a step down has to prove it bought
    // something. A browser capped at 30 fps (battery saver, remote desktop) is slow whatever is drawn, so a step that
    // does not speed the frames up is undone, and the match stops stepping down.
    const QUALITY = [1, 0.8, 0.65, 0.5, 0.4];
    const Q = {
      SLOW: 0.024, // a median frame gap above this (under about 42 fps) is slow
      SEVERE: 0.045, // above this (under about 22 fps) skips a level
      FAST: 0.0185, // below this (over about 54 fps) the PC has room to spare
      WINDOW: 1.5, // seconds one steady reading covers
      SETTLE: 1, // seconds ignored after a change: the canvas is reallocated and the backdrop baked again
      TRIAL: 2.5, // seconds a step down is judged over
      GAIN: 0.85, // a step down must cut the median gap to this fraction of before, or it did not help
      CALM: 20, // seconds of fast readings before a sharper level is tried
      PROBE: 40, // a sharper level that turns slow within this long failed
      HOLD: 45, // seconds to wait before the next try after a failed one; doubles each time
      HOLD_MAX: 900,
      DEEP: 3, // a step that shows no gain is followed by one this many levels below where the trial began, before giving up
    };
    let qLevel = 0;
    let qToast = false;
    let qLive = true; // debug: a test switches the live feed off and feeds frame gaps itself
    // cap: the gap a failed trial found drawing less could not beat (a 30 fps cap), or 0 while none is known.
    const qs = { clock: 0, last: 0, gaps: [], span: 0, settle: 0, trial: null, calm: 0, probeAt: -1, fails: 0, holdUntil: 0, stopped: false, cap: 0 };
    /** A fresh match starts sharp and adapts again from scratch: nothing learned in the last one carries over. */
    function qReset() {
      Object.assign(qs, { clock: 0, last: 0, gaps: [], span: 0, settle: 0, trial: null, calm: 0, probeAt: -1, fails: 0, holdUntil: 0, stopped: false, cap: 0 });
      if (qLevel !== 0) setQuality(0);
    }
    /** Called every frame with the browser's own timestamp: the loop's dt is capped at 0.05 s, which would hide a 30 fps cap. */
    function adaptQuality(now) {
      if (!qLive) return;
      const t = now / 1000;
      const gap = qs.last ? t - qs.last : 0;
      qs.last = t;
      if (document.hidden || overlay.visible || !M) {
        // Not playing: forget the reading, and re-judge any trial from a fresh start once play resumes.
        qs.last = 0;
        qs.gaps.length = 0;
        qs.span = 0;
        qs.settle = Q.SETTLE;
        return;
      }
      if (gap > 0 && gap <= 0.25) qSample(gap); // a longer gap is a tab switch or a stall, not the PC's speed
    }
    function qSample(gap) {
      qs.clock += gap;
      if (qs.clock < 2) return; // start-up hitches don't count
      if (qs.settle > 0) {
        qs.settle -= gap;
        return;
      }
      qs.gaps.push(gap);
      qs.span += gap;
      if (qs.span < (qs.trial ? Q.TRIAL : Q.WINDOW)) return;
      const sorted = qs.gaps.slice().sort((a, b) => a - b);
      const m = sorted[sorted.length >> 1]; // the median: one long frame (garbage collection, a toast) doesn't move it
      const span = qs.span;
      qs.gaps.length = 0;
      qs.span = 0;
      if (qs.trial) qVerdict(m);
      else qRead(m, span);
    }
    function qRead(m, span) {
      if (qs.cap && m > qs.cap * 1.4) {
        qs.cap = 0; // much worse than when it gave up: it is the game's drawing now, so look again
        qs.stopped = false;
      }
      const atCap = qs.cap > 0 && m <= qs.cap * 1.15; // as good as this browser lets the match get
      if (m > Q.SLOW && !atCap) {
        qs.calm = 0;
        if (qs.probeAt >= 0 && qs.clock - qs.probeAt < Q.PROBE) {
          // The sharper level didn't hold: go back, and wait longer before the next try.
          qs.fails++;
          qs.holdUntil = qs.clock + Math.min(Q.HOLD_MAX, Q.HOLD * 2 ** (qs.fails - 1));
          qs.probeAt = -1;
          qSet(Math.min(QUALITY.length - 1, qLevel + 1));
          return;
        }
        if (qs.stopped || qLevel >= QUALITY.length - 1) return;
        // Step softer (two steps if it is bad) and see whether the frames really come faster.
        qs.trial = { from: qLevel, base: m, deep: false };
        qSet(Math.min(QUALITY.length - 1, qLevel + (m > Q.SEVERE ? 2 : 1)));
        return;
      }
      if (qs.probeAt >= 0 && qs.clock - qs.probeAt >= Q.PROBE) {
        qs.probeAt = -1; // the sharper level held
        qs.fails = 0;
      }
      // Room to spare: fast in itself, or as fast as the browser's cap allows. (A 50 Hz display never gets under 18.5 ms,
      // so one that was softened in a battle stays soft until the next match: told apart from a PC that merely sits at 20 ms,
      // it would make that PC test a sharper level every few minutes for nothing.)
      const calm = m < Q.FAST || atCap;
      qs.calm = calm ? qs.calm + span : 0;
      if (qs.calm >= Q.CALM && qLevel > 0 && qs.clock >= qs.holdUntil) {
        qs.probeAt = qs.clock;
        qSet(qLevel - 1);
      }
    }
    function qVerdict(m) {
      const tr = qs.trial;
      if (m <= tr.base * Q.GAIN) {
        qs.trial = null;
        if (!qToast) {
          qToast = true;
          toast('Frame rate is low, so the picture is drawn softer. It sharpens again if your PC keeps up.', 4500);
        }
        return;
      }
      // No gain. A 60 Hz display shows whole multiples of 16.7 ms, so one step can leave a 19 ms frame still waiting for
      // the next refresh: try a deeper step before deciding that drawing less changes nothing.
      const deep = Math.min(QUALITY.length - 1, tr.from + Q.DEEP);
      if (!tr.deep && qLevel < deep) {
        tr.deep = true;
        qSet(deep);
        return;
      }
      qs.trial = null;
      qSet(tr.from); // even the deep step changed nothing, so the cap is outside the game: put the picture back
      qs.stopped = true;
      qs.cap = tr.base;
    }
    function qSet(level) {
      setQuality(level);
      qs.calm = 0;
    }
    function setQuality(level) {
      qLevel = level;
      qs.gaps.length = 0;
      qs.span = 0;
      qs.settle = Q.SETTLE;
      resize();
    }
    function resize() {
      dpr = Math.max(0.4, Math.min(window.devicePixelRatio || 1, 2) * QUALITY[qLevel]);
      cw = Math.max(1, ui.clientWidth);
      ch = Math.max(1, ui.clientHeight);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      const vi = Math.round(Math.min(cw, ch) * 0.35);
      const vo = Math.round(Math.max(cw, ch) * 0.75);
      vignette.style.background = `radial-gradient(circle ${vo}px at 50% 50%, rgba(0,0,0,0) ${vi}px, rgba(0,0,0,0.5) ${vo}px)`;
      clampCam();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(ui);
    signal.addEventListener('abort', () => ro.disconnect());
    const toWorld = (sx, sy) => ({ x: (sx - cw / 2) / cam.z + cam.x, y: (sy - ch / 2) / cam.z + cam.y });
    const toScreen = (x, y) => ({ x: (x - cam.x) * cam.z + cw / 2, y: (y - cam.y) * cam.z + ch / 2 });
    function clampCam() {
      cam.z = clamp(cam.z, 0.22, 2.4);
      cam.x = clamp(cam.x, -500, WORLD_W + 500);
      cam.y = clamp(cam.y, -400, BOTTOM_Y + 600);
    }
    function zoomAt(f, sx = cw / 2, sy = ch / 2) {
      const before = toWorld(sx, sy);
      cam.z = clamp(cam.z * f, 0.22, 2.4);
      cam.x = before.x - (sx - cw / 2) / cam.z;
      cam.y = before.y - (sy - ch / 2) / cam.z;
      clampCam();
      flight = null;
    }
    /** The part of the screen not covered by the panel and the top bar. */
    function freeArea() {
      const r = ui.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const t = topBar.getBoundingClientRect();
      const a = { x0: 0, x1: cw, y0: Math.max(0, t.bottom - r.top) + 6, y1: ch };
      if (p.width && p.left - r.left > cw * 0.4) a.x1 = p.left - r.left - 6;
      else if (p.height && p.top - r.top > ch * 0.3) a.y1 = p.top - r.top - 4;
      return a;
    }
    function frameView(which, instant) {
      view = which;
      homeBtn.setAttribute('aria-pressed', String(which === 'home'));
      foeBtn.setAttribute('aria-pressed', String(which === 'enemy'));
      const a = freeArea();
      const fw = Math.max(80, a.x1 - a.x0);
      const fh = Math.max(80, a.y1 - a.y0);
      const wide = fw > 600;
      const span = GW * C + (wide ? 240 : 60);
      const bx0 = which === 'home' ? -40 : WORLD_W - span;
      const bx1 = which === 'home' ? span - 40 : WORLD_W + 40;
      const by0 = 0;
      const by1 = SKY * C + 520;
      const z = clamp(Math.min(fw / (bx1 - bx0), fh / (by1 - by0)), 0.3, 1.6);
      const x = (bx0 + bx1) / 2 - ((a.x0 + a.x1) / 2 - cw / 2) / z;
      const y = (by0 + by1) / 2 - ((a.y0 + a.y1) / 2 - ch / 2) / z;
      if (instant) {
        cam.x = x;
        cam.y = y;
        cam.z = z;
        flight = null;
        clampCam();
      } else flight = { x, y, z, t: 0, from: { ...cam } };
    }

    // ================================================================ art
    const glowCache = new Map();
    function glowSprite(color) {
      let c = glowCache.get(color);
      if (c) return c;
      c = document.createElement('canvas');
      c.width = c.height = 64;
      const t = c.getContext('2d');
      const gr = t.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, color);
      gr.addColorStop(0.3, hexA(color, 0.42));
      gr.addColorStop(1, hexA(color, 0));
      t.fillStyle = gr;
      t.fillRect(0, 0, 64, 64);
      glowCache.set(color, c);
      return c;
    }
    function glow(t, x, y, r, color, a) {
      if (a <= 0.01 || r <= 0) return;
      const op = t.globalCompositeOperation;
      const ga = t.globalAlpha;
      t.globalCompositeOperation = 'lighter';
      t.globalAlpha = ga * clamp(a, 0, 1);
      t.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
      t.globalCompositeOperation = op;
      t.globalAlpha = ga;
    }
    function rr(t, x, y, w, hh, r) {
      t.beginPath();
      if (t.roundRect) t.roundRect(x, y, w, hh, r);
      else t.rect(x, y, w, hh);
    }
    function circle(t, x, y, r) {
      t.beginPath();
      t.arc(x, y, r, 0, Math.PI * 2);
    }

    function shellInside(t, x, y, w, hh) {
      t.fillStyle = '#0c0e12';
      t.fillRect(x + 1, y + 1, w - 2, hh - 2);
      t.fillStyle = '#14181e';
      for (let cx = x; cx < x + w - 1; cx += C) t.fillRect(cx + 4, y + 5, C - 8, hh - 11);
      t.fillStyle = '#29303a';
      t.fillRect(x + 1, y + hh - 5, w - 2, 4);
      t.fillRect(x + 1, y + 1, w - 2, 3);
      t.strokeStyle = '#3a434f';
      t.lineWidth = 2;
      t.strokeRect(x + 2, y + 2, w - 4, hh - 4);
    }
    function shellFace(t, x, y, w, hh) {
      t.fillStyle = '#15181d';
      t.fillRect(x - 3, y + hh * 0.25, 8, hh * 0.5);
      t.fillStyle = '#242930';
      rr(t, x + 1, y + 3, w - 3, hh - 6, 4);
      t.fill();
      t.fillStyle = '#343b46';
      t.fillRect(x + 3, y + 4, w - 7, 3);
      t.strokeStyle = '#0a0c10';
      t.lineWidth = 1.5;
      rr(t, x + 1, y + 3, w - 3, hh - 6, 4);
      t.stroke();
    }
    function lamp(t, x, y, color, a) {
      t.fillStyle = a > 0.3 ? color : '#2a2e35';
      t.fillRect(x - 1.5, y - 1.5, 3, 3);
      glow(t, x, y, 9, color, a * 0.8);
    }
    function barrel(t, px, py, ang, len, wid, back, col) {
      t.save();
      t.translate(px, py);
      t.rotate(ang);
      t.fillStyle = col || '#7d8794';
      t.fillRect(-4 - back, -wid / 2, len, wid);
      t.fillStyle = 'rgba(255,255,255,0.18)';
      t.fillRect(-4 - back, -wid / 2, len, Math.max(1, wid * 0.25));
      t.fillStyle = '#2a2f37';
      t.fillRect(len - 9 - back, -wid / 2 - 1, 5, wid + 2);
      t.restore();
    }
    function dome(t, x, y, r) {
      t.fillStyle = '#353c47';
      t.beginPath();
      t.arc(x, y, r, Math.PI, Math.PI * 2);
      t.lineTo(x + r, y + 4);
      t.lineTo(x - r, y + 4);
      t.closePath();
      t.fill();
      t.strokeStyle = '#4f5866';
      t.lineWidth = 1.5;
      t.stroke();
    }

    /**
     * Draw one room in its fortress's own frame: x grows towards the chasm. o carries the moving
     * parts: { t, lit 0..1, ang (barrel angle), recoil 0..1, charge 0..1, loaded, hook }.
     */
    function art(t, type, x, y, w, hh, o) {
      const acc = ACCENT[type];
      const lit = o.lit;
      const time = o.t;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.2);
      switch (type) {
        case 'core': {
          t.fillStyle = '#10141a';
          rr(t, x + 2, y + 8, w - 4, hh - 9, 6);
          t.fill();
          t.strokeStyle = '#3f4a58';
          t.lineWidth = 2;
          t.stroke();
          t.fillStyle = '#262d37';
          t.beginPath();
          t.moveTo(x + 2, y + 16);
          t.lineTo(x + w * 0.24, y + 3);
          t.lineTo(x + w * 0.76, y + 3);
          t.lineTo(x + w - 2, y + 16);
          t.closePath();
          t.fill();
          t.strokeStyle = '#46505e';
          t.stroke();
          const cx = x + w / 2;
          const cy = y + hh * 0.58;
          const R = Math.min(w, hh) * 0.2;
          glow(t, cx, cy, R * 3.4, acc, (0.3 + 0.35 * pulse) * lit);
          t.fillStyle = '#061317';
          circle(t, cx, cy, R + 4);
          t.fill();
          t.strokeStyle = acc;
          t.lineWidth = 2;
          t.stroke();
          t.fillStyle = hexA(acc, 0.35 + 0.5 * pulse * lit);
          circle(t, cx, cy, R * 0.7);
          t.fill();
          for (let k = 0; k < 3; k++) lamp(t, x + 12 + k * 7, y + hh - 9, '#ffb547', lit);
          for (let k = 0; k < 3; k++) lamp(t, x + w - 12 - k * 7, y + hh - 9, '#ffb547', lit * (k === 1 ? 0.4 : 1));
          t.strokeStyle = '#5b6573';
          t.lineWidth = 2;
          t.beginPath();
          t.moveTo(x + w * 0.72, y + 4);
          t.lineTo(x + w * 0.72, y - 16);
          t.stroke();
          if (Math.sin(time * 3) > 0.2) lamp(t, x + w * 0.72, y - 17, '#ff3b3b', 1);
          break;
        }
        case 'geo': {
          shellInside(t, x, y, w, hh);
          t.fillStyle = '#1b0c07';
          rr(t, x + 7, y + 9, w * 0.5, hh - 17, 3);
          t.fill();
          const heat = lit * (0.75 + 0.25 * Math.sin(time * 5));
          t.fillStyle = hexA('#ff6a24', 0.25 + 0.6 * heat);
          rr(t, x + 10, y + 12, w * 0.5 - 6, hh - 23, 2);
          t.fill();
          glow(t, x + 7 + w * 0.25, y + hh / 2, 30, acc, 0.5 * heat);
          t.fillStyle = '#4a525e';
          t.fillRect(x + w * 0.64, y + 4, 5, hh - 9);
          t.fillRect(x + w * 0.76, y + 4, 5, hh - 9);
          t.strokeStyle = '#8a94a3';
          t.lineWidth = 1.5;
          circle(t, x + w - 9, y + hh / 2, 5);
          t.stroke();
          t.beginPath();
          t.moveTo(x + w - 9, y + hh / 2);
          t.lineTo(x + w - 9 + Math.cos(-2 + lit * 2.4) * 4, y + hh / 2 + Math.sin(-2 + lit * 2.4) * 4);
          t.stroke();
          break;
        }
        case 'condenser': {
          shellFace(t, x, y, w, hh);
          t.strokeStyle = '#7b8796';
          t.lineWidth = 1.5;
          for (let k = 0; k < 5; k++) {
            t.beginPath();
            t.moveTo(x + w * 0.35, y + 8 + k * 5);
            t.lineTo(x + w + 7, y + 8 + k * 5);
            t.stroke();
          }
          t.fillStyle = '#0b1a24';
          rr(t, x + 5, y + hh - 15, w * 0.5, 10, 2);
          t.fill();
          t.fillStyle = hexA(acc, 0.35 + 0.5 * lit);
          t.fillRect(x + 7, y + hh - 11, (w * 0.5 - 4) * (0.4 + 0.5 * pulse), 5);
          const dk = (time * 0.8) % 1;
          if (lit > 0.3) {
            t.fillStyle = hexA(acc, 1 - dk);
            circle(t, x + w * 0.62, y + 30 + dk * 6, 1.6);
            t.fill();
          }
          break;
        }
        case 'farm': {
          shellInside(t, x, y, w, hh);
          for (let k = 0; k < 2; k++) {
            const vx = x + 6 + (k * w) / 2;
            const vw = w / 2 - 12;
            t.fillStyle = '#0b1810';
            rr(t, vx, y + 12, vw, hh - 18, 4);
            t.fill();
            t.strokeStyle = '#2f4a3a';
            t.lineWidth = 1.5;
            t.stroke();
            glow(t, vx + vw / 2, y + hh * 0.55, 20, acc, 0.35 * lit * (0.8 + 0.2 * Math.sin(time * 1.3 + k)));
            for (let m = 0; m < 3; m++) {
              const mx = vx + 5 + m * ((vw - 10) / 2);
              t.fillStyle = hexA(acc, 0.3 + 0.6 * lit);
              t.beginPath();
              t.ellipse(mx, y + hh - 12 - (m % 2) * 4, 4, 2.5, 0, Math.PI, Math.PI * 2);
              t.fill();
              t.fillRect(mx - 0.8, y + hh - 12 - (m % 2) * 4, 1.6, 5 + (m % 2) * 4);
            }
          }
          break;
        }
        case 'quarters': {
          shellInside(t, x, y, w, hh);
          const n = 4;
          const ww = (w - 12) / n;
          for (let k = 0; k < n; k++) {
            const on = lit > 0.3 && hash(k, Math.floor(time / 7) + x) > 0.25;
            t.fillStyle = on ? hexA(acc, 0.55 + 0.35 * lit) : '#1b1d22';
            t.fillRect(x + 6 + k * ww, y + 9, ww - 5, 9);
            if (on) glow(t, x + 6 + k * ww + ww / 2 - 2, y + 13, 10, acc, 0.25);
          }
          t.fillStyle = '#3a414c';
          t.fillRect(x + 6, y + hh - 14, w - 12, 2);
          t.fillRect(x + 6, y + hh - 9, w - 12, 2);
          break;
        }
        case 'mine': {
          shellInside(t, x, y, w, hh);
          t.strokeStyle = '#4a525e';
          t.lineWidth = 2;
          t.beginPath();
          t.moveTo(x + 9, y + 4);
          t.lineTo(x + 9, y + hh - 5);
          t.moveTo(x + w - 9, y + 4);
          t.lineTo(x + w - 9, y + hh - 5);
          for (let yy = y + 12; yy < y + hh - 18; yy += 12) {
            t.moveTo(x + 9, yy);
            t.lineTo(x + w - 9, yy + 12);
          }
          t.stroke();
          const bob = (Math.sin(time * 1.4) * 0.5 + 0.5) * (hh - 44);
          t.fillStyle = '#5a4a36';
          t.fillRect(x + 13, y + 10 + bob, w - 26, 8);
          t.fillStyle = '#ff9a4a';
          t.fillRect(x + 15, y + 9 + bob, w - 30, 2);
          const spin = (time * 22 * lit) % 6;
          t.fillStyle = '#8a929e';
          t.beginPath();
          t.moveTo(x + w / 2 - 9, y + hh - 24);
          t.lineTo(x + w / 2 + 9, y + hh - 24);
          t.lineTo(x + w / 2, y + hh - 5);
          t.closePath();
          t.fill();
          t.strokeStyle = '#3a414c';
          t.lineWidth = 1.5;
          for (let k = 0; k < 3; k++) {
            const yy = y + hh - 22 + k * 6 + spin * 0.6;
            const half = 8 * (1 - (yy - (y + hh - 24)) / 19);
            t.beginPath();
            t.moveTo(x + w / 2 - half, yy);
            t.lineTo(x + w / 2 + half, yy + 2);
            t.stroke();
          }
          lamp(t, x + w / 2, y + 7, acc, lit);
          break;
        }
        case 'grapple': {
          shellFace(t, x, y, w, hh);
          const hk = o.hook || { tipX: x + w + 22, tipY: y - 4, x: x + w + 22, y: y + 10 };
          t.fillStyle = '#3a414c';
          circle(t, x + w * 0.4, y + hh * 0.58, 7);
          t.fill();
          t.strokeStyle = '#6c7685';
          t.lineWidth = 1.5;
          t.stroke();
          t.strokeStyle = '#9aa4b2';
          t.lineWidth = 4;
          t.beginPath();
          t.moveTo(x + w * 0.4, y + hh * 0.45);
          t.lineTo(hk.tipX, hk.tipY);
          t.stroke();
          t.fillStyle = '#c9d2de';
          circle(t, hk.tipX, hk.tipY, 3);
          t.fill();
          t.strokeStyle = 'rgba(205,214,226,0.75)';
          t.lineWidth = 1;
          t.beginPath();
          t.moveTo(hk.tipX, hk.tipY);
          t.lineTo(hk.x, hk.y);
          t.stroke();
          t.strokeStyle = '#c9d2de';
          t.lineWidth = 2;
          t.beginPath();
          t.arc(hk.x - 3, hk.y + 3, 3.5, 0, Math.PI);
          t.moveTo(hk.x + 0.5, hk.y + 3);
          t.lineTo(hk.x + 0.5, hk.y - 2);
          t.stroke();
          if (hk.load) {
            t.fillStyle = '#6b5a48';
            t.fillRect(hk.x - 6, hk.y + 6, 12, 7);
            t.fillStyle = '#ff9a4a';
            t.fillRect(hk.x - 4, hk.y + 7, 3, 3);
          }
          lamp(t, x + w * 0.4, y + hh * 0.58, '#ffb547', lit * (0.6 + 0.4 * pulse));
          break;
        }
        case 'foundry': {
          shellInside(t, x, y, w, hh);
          const heat = lit * (0.7 + 0.3 * Math.sin(time * 3.1));
          t.fillStyle = '#26140e';
          t.beginPath();
          t.moveTo(x + 8, y + 12);
          t.lineTo(x + w * 0.55, y + 12);
          t.lineTo(x + w * 0.5, y + hh - 7);
          t.lineTo(x + 13, y + hh - 7);
          t.closePath();
          t.fill();
          t.fillStyle = hexA('#ff5a1f', 0.3 + 0.65 * heat);
          t.fillRect(x + 11, y + 13, w * 0.55 - 6, 6);
          glow(t, x + w * 0.3, y + 16, 26, acc, 0.55 * heat);
          t.fillStyle = '#3b424d';
          t.fillRect(x + w - 16, y + 4, 9, hh - 9);
          t.fillStyle = hexA('#ffb547', 0.4 * heat);
          t.fillRect(x + w * 0.6, y + hh - 10, w * 0.25, 3);
          break;
        }
        case 'shellworks': {
          shellInside(t, x, y, w, hh);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 5, y + hh - 15, w - 10, 5);
          const run = time * 18 * (lit > 0.3 ? lit : 0);
          t.fillStyle = '#4a525e';
          for (let k = 0; k < 8; k++) t.fillRect(x + 5 + ((k * 10 + run) % (w - 12)), y + hh - 14, 2, 3);
          t.fillStyle = acc;
          for (let k = 0; k < 3; k++) {
            const px = x + 7 + ((k * 22 + run) % (w - 18));
            rr(t, px, y + hh - 22, 8, 7, 3);
            t.fill();
          }
          const press = Math.max(0, Math.sin(time * 3 * (lit > 0.3 ? 1 : 0)));
          t.fillStyle = '#5b6573';
          t.fillRect(x + w / 2 - 6, y + 6, 12, 4 + press * 8);
          lamp(t, x + w - 9, y + 9, acc, lit);
          break;
        }
        case 'missilefab': {
          shellInside(t, x, y, w, hh);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 10, y + hh - 18, w - 20, 6);
          const my = y + hh * 0.62;
          t.fillStyle = '#c9ced6';
          rr(t, x + 14, my - 5, w * 0.6, 10, 5);
          t.fill();
          t.fillStyle = acc;
          t.beginPath();
          t.moveTo(x + 14 + w * 0.6 - 2, my - 5);
          t.lineTo(x + 14 + w * 0.6 + 10, my);
          t.lineTo(x + 14 + w * 0.6 - 2, my + 5);
          t.fill();
          t.fillStyle = '#7d8794';
          t.fillRect(x + 12, my - 9, 6, 18);
          t.strokeStyle = '#6c7685';
          t.lineWidth = 3;
          const reach = Math.sin(time * 1.2) * 10;
          t.beginPath();
          t.moveTo(x + w * 0.55, y + 5);
          t.lineTo(x + w * 0.5 + reach, y + 22);
          t.lineTo(x + w * 0.45 + reach, my - 8);
          t.stroke();
          lamp(t, x + w - 10, y + 10, '#ff3b3b', lit * (Math.sin(time * 4) > 0 ? 1 : 0.3));
          break;
        }
        case 'depot': {
          shellInside(t, x, y, w, hh);
          const crate = (cx, cy) => {
            t.fillStyle = '#4b3e2c';
            t.fillRect(cx, cy, 13, 11);
            t.strokeStyle = '#8a7350';
            t.lineWidth = 1;
            t.strokeRect(cx + 0.5, cy + 0.5, 12, 10);
            t.beginPath();
            t.moveTo(cx, cy);
            t.lineTo(cx + 13, cy + 11);
            t.stroke();
          };
          crate(x + 5, y + hh - 16);
          crate(x + 21, y + hh - 16);
          crate(x + 13, y + hh - 27);
          break;
        }
        case 'repair': {
          shellInside(t, x, y, w, hh);
          const cx = x + w * 0.28;
          const cy = y + hh / 2;
          t.fillStyle = hexA(acc, 0.35 + 0.55 * lit);
          t.fillRect(cx - 7, cy - 2.5, 14, 5);
          t.fillRect(cx - 2.5, cy - 7, 5, 14);
          glow(t, cx, cy, 18, acc, 0.35 * lit);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + w * 0.55, y + hh - 9, w * 0.35, 3);
          const dy = Math.sin(time * 3) * 3;
          t.fillStyle = '#9aa4b2';
          t.beginPath();
          t.ellipse(x + w * 0.72, y + hh / 2 + dy, 7, 3, 0, 0, Math.PI * 2);
          t.fill();
          lamp(t, x + w * 0.72, y + hh / 2 + dy + 3, acc, lit);
          break;
        }
        case 'plate': {
          t.fillStyle = '#3a4049';
          rr(t, x + 1, y + 1, w - 2, hh - 2, 3);
          t.fill();
          t.fillStyle = '#4d5560';
          t.fillRect(x + 2, y + 2, w - 4, 3);
          t.fillRect(x + 2, y + 2, 3, hh - 4);
          t.fillStyle = '#22262d';
          t.fillRect(x + 2, y + hh - 5, w - 4, 3);
          t.fillRect(x + w - 5, y + 2, 3, hh - 4);
          t.save();
          rr(t, x + 6, y + hh - 12, w - 12, 5, 1);
          t.clip();
          for (let k = -2; k < 8; k++) {
            t.fillStyle = k % 2 ? '#1a1b1e' : '#c8a032';
            t.beginPath();
            t.moveTo(x + 6 + k * 6, y + hh - 7);
            t.lineTo(x + 12 + k * 6, y + hh - 12);
            t.lineTo(x + 18 + k * 6, y + hh - 12);
            t.lineTo(x + 12 + k * 6, y + hh - 7);
            t.fill();
          }
          t.restore();
          t.fillStyle = '#6c7480';
          for (const [px, py] of [[7, 7], [w - 7, 7], [7, hh - 17], [w - 7, hh - 17]]) {
            circle(t, x + px, y + py, 1.6);
            t.fill();
          }
          break;
        }
        case 'reactiveplate': {
          t.fillStyle = '#3a4049';
          rr(t, x + 1, y + 1, w - 2, hh - 2, 3);
          t.fill();
          t.fillStyle = '#4d5560';
          t.fillRect(x + 2, y + 2, w - 4, 3);
          t.fillStyle = '#22262d';
          t.fillRect(x + 2, y + hh - 5, w - 4, 3);
          // the crumple layer: ribbed, orange-edged, so it does not read as a plain plate
          t.save();
          rr(t, x + 5, y + 8, w - 10, hh - 17, 2);
          t.clip();
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 5, y + 8, w - 10, hh - 17);
          for (let k = 0; k < 5; k++) {
            t.fillStyle = hexA(acc, 0.3 + 0.55 * lit * (0.6 + 0.4 * pulse));
            t.beginPath();
            t.moveTo(x + 5, y + 12 + k * 6);
            t.lineTo(x + w / 2, y + 7 + k * 6);
            t.lineTo(x + w - 5, y + 12 + k * 6);
            t.lineTo(x + w - 5, y + 14 + k * 6);
            t.lineTo(x + w / 2, y + 9 + k * 6);
            t.lineTo(x + 5, y + 14 + k * 6);
            t.closePath();
            t.fill();
          }
          t.restore();
          t.strokeStyle = hexA(acc, 0.8);
          t.lineWidth = 1.5;
          rr(t, x + 5, y + 8, w - 10, hh - 17, 2);
          t.stroke();
          t.fillStyle = '#6c7480';
          for (const [px, py] of [[7, 6], [w - 7, 6], [7, hh - 6], [w - 7, hh - 6]]) {
            circle(t, x + px, y + py, 1.5);
            t.fill();
          }
          break;
        }
        case 'flak': {
          shellFace(t, x, y, w, hh);
          const px = x + w - 15;
          const py = y + hh / 2 + 3;
          const ang = o.ang;
          const ox = -Math.sin(ang) * 3;
          const oy = Math.cos(ang) * 3;
          barrel(t, px + ox, py + oy, ang, 20, 3, o.recoil * 4, '#8d97a4');
          barrel(t, px - ox, py - oy, ang, 20, 3, o.recoil * 4, '#8d97a4');
          dome(t, px, py + 2, 10);
          lamp(t, px - 4, py - 3, acc, lit * (0.6 + 0.4 * pulse));
          break;
        }
        case 'heavyflak': {
          shellFace(t, x, y, w, hh);
          const px = x + w - 24;
          const py = y + hh * 0.44;
          const ang = o.ang;
          const ox = -Math.sin(ang) * 7;
          const oy = Math.cos(ang) * 7;
          barrel(t, px + ox, py + oy, ang, 40, 5, o.recoil * 8, '#8d97a4');
          barrel(t, px - ox, py - oy, ang, 40, 5, o.recoil * 8, '#8d97a4');
          // an ammunition drum on the back of the mount
          t.fillStyle = '#262c35';
          rr(t, x + 8, y + hh - 30, 26, 18, 4);
          t.fill();
          t.strokeStyle = '#4b5563';
          t.lineWidth = 1.5;
          t.stroke();
          t.fillStyle = '#3b4350';
          for (let k = 0; k < 3; k++) t.fillRect(x + 12 + k * 7, y + hh - 27, 4, 12);
          dome(t, px, py + 6, 16);
          lamp(t, px - 7, py - 4, acc, lit * (0.6 + 0.4 * pulse));
          lamp(t, x + 12, y + 12, '#ffb547', lit * pulse);
          break;
        }
        case 'pointdef': {
          shellFace(t, x, y, w, hh);
          const px = x + w - 15;
          const py = y + hh / 2 + 3;
          const ang = o.ang;
          // three short barrels in a fan: it works through a burst, not a shot
          for (const d of [-0.12, 0, 0.12]) barrel(t, px, py, ang + d, 15, 2, o.recoil * 3, '#9aa5b3');
          dome(t, px, py + 2, 8);
          lamp(t, px - 3, py - 2, acc, lit * (0.5 + 0.5 * pulse));
          break;
        }
        case 'autocannon': {
          shellFace(t, x, y, w, hh);
          const px = x + w - 15;
          const py = y + hh / 2;
          barrel(t, px, py, o.ang, 26, 5, o.recoil * 6, '#7d8794');
          dome(t, px, py + 3, 11);
          lamp(t, px - 5, py - 2, acc, lit);
          break;
        }
        case 'howitzer': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.55;
          const py = y + hh * 0.48;
          t.fillStyle = '#1d2128';
          t.fillRect(x + 6, y + hh - 22, w - 14, 12);
          barrel(t, px, py, o.ang, 54, 11, o.recoil * 10, '#6f7987');
          t.fillStyle = '#2f3641';
          circle(t, px, py, 19);
          t.fill();
          t.strokeStyle = '#4b5563';
          t.lineWidth = 2;
          t.stroke();
          t.fillStyle = '#4b5563';
          circle(t, px, py, 6);
          t.fill();
          lamp(t, px - 11, py - 9, acc, lit);
          lamp(t, x + 10, y + hh - 16, '#ffb547', lit * pulse);
          break;
        }
        case 'missile': {
          shellFace(t, x, y, w, hh);
          const ang = clamp(o.ang, -1.25, -0.35);
          for (const fy of [0.32, 0.68]) {
            const px = x + w * 0.42;
            const py = y + hh * fy;
            t.save();
            t.translate(px, py);
            t.rotate(ang);
            t.fillStyle = '#39404b';
            t.fillRect(-6, -6, 30, 12);
            t.strokeStyle = '#59636f';
            t.lineWidth = 1.5;
            t.strokeRect(-6, -6, 30, 12);
            if (o.loaded) {
              t.fillStyle = '#d7dbe2';
              t.fillRect(4, -3, 18, 6);
              t.fillStyle = acc;
              t.beginPath();
              t.moveTo(22, -3);
              t.lineTo(28, 0);
              t.lineTo(22, 3);
              t.fill();
            }
            t.restore();
          }
          lamp(t, x + 8, y + 10, acc, lit);
          break;
        }
        case 'twincannon': {
          shellFace(t, x, y, w, hh);
          const px = x + w - 15;
          const py = y + hh / 2;
          for (const dy of [-12, 12]) {
            barrel(t, px, py + dy, o.ang, 26, 5, o.recoil * 6, '#7d8794');
            dome(t, px, py + dy + 3, 10);
          }
          t.fillStyle = '#2f3641';
          t.fillRect(px - 6, py - 14, 8, 28);
          lamp(t, px - 12, py, acc, lit);
          break;
        }
        case 'mortar': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.5;
          const py = y + hh * 0.62;
          t.fillStyle = '#1d2128';
          t.fillRect(x + 6, y + hh - 14, w - 12, 8);
          barrel(t, px, py, clamp(o.ang, -1.5, -0.95), 24, 9, o.recoil * 7, '#6f7987');
          t.fillStyle = '#2f3641';
          circle(t, px, py + 2, 11);
          t.fill();
          lamp(t, px - 8, py + 4, acc, lit);
          break;
        }
        case 'cluster': {
          shellFace(t, x, y, w, hh);
          const ang = clamp(o.ang, -1.25, -0.35);
          for (const fy of [0.2, 0.4, 0.6, 0.8]) {
            const px = x + w * 0.4;
            const py = y + hh * fy;
            t.save();
            t.translate(px, py);
            t.rotate(ang);
            t.fillStyle = '#39404b';
            t.fillRect(-5, -5, 22, 10);
            t.strokeStyle = '#59636f';
            t.lineWidth = 1.2;
            t.strokeRect(-5, -5, 22, 10);
            if (o.loaded) {
              t.fillStyle = acc;
              for (const k of [0, 1, 2]) circle(t, 3 + k * 5, 0, 2);
              t.fill();
            }
            t.restore();
          }
          lamp(t, x + 8, y + 10, acc, lit);
          break;
        }
        case 'buster': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.5;
          const py = y + hh * 0.5;
          t.fillStyle = '#1d2128';
          t.fillRect(x + 6, y + hh - 22, w - 14, 12);
          barrel(t, px, py, o.ang, 50, 13, o.recoil * 9, '#5d6673');
          // the burrowing nose: a cone on the muzzle
          t.save();
          t.translate(px, py);
          t.rotate(o.ang);
          t.fillStyle = acc;
          t.beginPath();
          t.moveTo(50 - o.recoil * 9, -8);
          t.lineTo(66 - o.recoil * 9, 0);
          t.lineTo(50 - o.recoil * 9, 8);
          t.closePath();
          t.fill();
          t.restore();
          t.fillStyle = '#2f3641';
          circle(t, px, py, 20);
          t.fill();
          t.strokeStyle = '#4b5563';
          t.lineWidth = 2;
          t.stroke();
          for (let k = 0; k < 4; k++) {
            t.fillStyle = k % 2 ? '#1a1b1e' : '#c8a032';
            t.fillRect(x + 8 + k * 9, y + hh - 18, 6, 4);
          }
          lamp(t, px - 12, py - 10, acc, lit);
          break;
        }
        case 'railgun': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.3;
          const py = y + hh / 2;
          const ch_ = o.charge || 0;
          t.save();
          t.translate(px, py);
          t.rotate(o.ang);
          for (const dy of [-7, 7]) {
            t.fillStyle = '#39404b';
            rr(t, -8, dy - 3, 70, 6, 2);
            t.fill();
            t.strokeStyle = hexA(acc, 0.3 + 0.7 * ch_ * lit);
            t.lineWidth = 1.5;
            t.stroke();
          }
          for (let k = 0; k < 3; k++) {
            t.strokeStyle = hexA(acc, 0.25 + 0.7 * ch_ * lit);
            t.lineWidth = 2.5;
            t.beginPath();
            t.ellipse(6 + k * 18, 0, 3, 13, 0, 0, Math.PI * 2);
            t.stroke();
          }
          glow(t, 62, 0, 8 + 22 * ch_, acc, (0.2 + 0.8 * ch_) * lit);
          t.restore();
          t.fillStyle = '#2f3641';
          circle(t, px, py, 13);
          t.fill();
          lamp(t, px, py, acc, lit * (0.4 + 0.6 * ch_));
          break;
        }
        case 'lance': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.38;
          const py = y + hh / 2;
          const ch_ = o.charge || 0;
          t.save();
          t.translate(px, py);
          t.rotate(o.ang);
          t.fillStyle = '#2c333d';
          rr(t, -10, -11, 54, 22, 6);
          t.fill();
          t.strokeStyle = '#4b5563';
          t.lineWidth = 1.5;
          t.stroke();
          for (let k = 0; k < 4; k++) {
            t.strokeStyle = hexA(acc, 0.25 + 0.7 * ch_ * lit);
            t.lineWidth = 2.5;
            t.beginPath();
            t.moveTo(2 + k * 9, -12);
            t.lineTo(2 + k * 9, 12);
            t.stroke();
          }
          t.strokeStyle = '#8b96a5';
          t.lineWidth = 3;
          t.beginPath();
          t.ellipse(46, 0, 4, 13, 0, 0, Math.PI * 2);
          t.stroke();
          glow(t, 46, 0, 10 + 26 * ch_, acc, (0.25 + 0.75 * ch_) * lit);
          t.restore();
          t.fillStyle = '#2f3641';
          circle(t, px, py, 13);
          t.fill();
          lamp(t, px, py, acc, lit * (0.4 + 0.6 * ch_));
          break;
        }
        case 'incendiary': {
          shellFace(t, x, y, w, hh);
          const px = x + w * 0.56;
          const py = y + hh * 0.6;
          const a = clamp(o.ang, -1.5, -0.95);
          t.fillStyle = '#1d2128';
          t.fillRect(x + 6, y + hh - 14, w - 12, 8);
          // the fuel drum behind the tube, with a flame stencilled on it
          t.fillStyle = '#6e2a14';
          rr(t, x + 7, y + 10, 15, hh - 26, 4);
          t.fill();
          t.strokeStyle = '#2f1810';
          t.lineWidth = 1.5;
          t.stroke();
          const fl = x + 14.5;
          const fy = y + hh * 0.4;
          t.fillStyle = hexA(acc, 0.55 + 0.4 * lit);
          t.beginPath();
          t.moveTo(fl, fy - 9);
          t.quadraticCurveTo(fl + 6, fy - 1, fl + 3, fy + 5);
          t.quadraticCurveTo(fl, fy + 8, fl - 3, fy + 5);
          t.quadraticCurveTo(fl - 6, fy - 1, fl, fy - 9);
          t.fill();
          barrel(t, px, py, a, 22, 10, o.recoil * 6, '#6f7987');
          t.fillStyle = '#2f3641';
          circle(t, px, py + 2, 10);
          t.fill();
          // a pilot flame at the muzzle
          glow(t, px + Math.cos(a) * 16, py + Math.sin(a) * 16, 8 + 4 * pulse, '#ff8a3a', 0.55 * lit);
          lamp(t, px - 8, py + 5, acc, lit);
          break;
        }
        case 'emp': {
          shellFace(t, x, y, w, hh);
          const ch_ = o.charge || 0;
          const px = x + w * 0.42;
          const py = y + hh / 2;
          t.fillStyle = '#1d2128';
          t.fillRect(x + 6, y + hh - 14, w - 12, 8);
          t.fillStyle = '#2f3641';
          rr(t, x + 8, py - 9, 12, 18, 3);
          t.fill();
          t.save();
          t.translate(px, py);
          t.rotate(clamp(o.ang, -1.1, 0.7));
          // the dish, open towards the target, with the emitter rod standing in it
          t.strokeStyle = '#59636f';
          t.lineWidth = 5;
          t.beginPath();
          t.arc(12, 0, 20, Math.PI - 1.05, Math.PI + 1.05);
          t.stroke();
          t.strokeStyle = '#8b96a5';
          t.lineWidth = 2;
          t.beginPath();
          t.moveTo(8, 0);
          t.lineTo(26, 0);
          t.stroke();
          for (let k = 0; k < 3; k++) {
            t.strokeStyle = hexA(acc, (0.12 + 0.55 * ch_) * (1 - k / 3) * lit);
            t.lineWidth = 2;
            t.beginPath();
            t.arc(26 + k * 7, 0, 5 + k * 4, -0.9, 0.9);
            t.stroke();
          }
          glow(t, 26, 0, 8 + 16 * ch_, acc, (0.25 + 0.75 * ch_) * lit);
          t.restore();
          lamp(t, x + 10, y + 10, acc, lit);
          break;
        }
        case 'arc': {
          shellFace(t, x, y, w, hh);
          const ch_ = o.charge || 0;
          const px = x + w * 0.34;
          const py = y + hh / 2;
          t.fillStyle = '#1d2128';
          t.fillRect(x + 8, y + hh - 16, w - 20, 8);
          // the coil: a stack of rings round a core rod
          t.fillStyle = '#2c333d';
          rr(t, px - 8, y + 12, 16, hh - 28, 5);
          t.fill();
          for (let k = 0; k < 4; k++) {
            t.strokeStyle = hexA(acc, 0.3 + 0.6 * ch_ * lit);
            t.lineWidth = 3;
            t.beginPath();
            t.ellipse(px, y + 22 + k * ((hh - 48) / 3), 15, 4.5, 0, 0, Math.PI * 2);
            t.stroke();
          }
          t.save();
          t.translate(px, py);
          t.rotate(clamp(o.ang, -1.1, 0.7));
          // two prongs; a spark jumps between their tips once the capacitors are up
          t.strokeStyle = '#8b96a5';
          t.lineWidth = 3;
          t.beginPath();
          t.moveTo(8, -6);
          t.lineTo(54, -11);
          t.moveTo(8, 6);
          t.lineTo(54, 11);
          t.stroke();
          if (ch_ > 0.25 && lit > 0.3) {
            const seed = Math.floor(time * 18);
            t.strokeStyle = hexA('#e6dcff', 0.4 + 0.5 * ch_);
            t.lineWidth = 1.6;
            t.beginPath();
            t.moveTo(54, -11);
            for (let k = 1; k < 5; k++) t.lineTo(54 + (hash(k, seed) - 0.5) * 8, -11 + k * 5.5);
            t.lineTo(54, 11);
            t.stroke();
          }
          glow(t, 54, -11, 6 + 10 * ch_, acc, (0.2 + 0.8 * ch_) * lit);
          glow(t, 54, 11, 6 + 10 * ch_, acc, (0.2 + 0.8 * ch_) * lit);
          t.restore();
          lamp(t, x + 12, y + 12, acc, lit);
          break;
        }
        // ---- the bunker rooms: bigger halls, drawn to scale with the room
        case 'barracks': {
          shellInside(t, x, y, w, hh);
          const per = 6;
          const bw = (w - 14) / per;
          const tier = (hh - 22) / 2;
          for (let row = 0; row < 2; row++) {
            for (let k = 0; k < per; k++) {
              const on = lit > 0.3 && hash(k + row * 7, Math.floor(time / 9) + x) > 0.3;
              const bx = x + 7 + k * bw;
              const by = y + 8 + row * (tier + 3);
              t.fillStyle = '#23262c';
              t.fillRect(bx, by, bw - 3, tier - 2);
              t.fillStyle = on ? hexA(acc, 0.5 + 0.35 * lit) : '#2d3138';
              t.fillRect(bx + 1, by + 2, bw - 5, tier - 6);
              t.fillStyle = '#d7dbe2';
              t.fillRect(bx + 1, by + 2, 4, 4);
              if (on) glow(t, bx + bw / 2, by + tier / 2, 12, acc, 0.18);
            }
          }
          t.fillStyle = '#3a414c';
          t.fillRect(x + 6, y + hh - 7, w - 12, 2);
          lamp(t, x + w / 2, y + hh - 11, '#ffcf86', lit);
          break;
        }
        case 'hydro': {
          shellInside(t, x, y, w, hh);
          const n = 4;
          const rw = (w - 16) / n;
          for (let k = 0; k < n; k++) {
            const rx = x + 8 + k * rw;
            t.fillStyle = '#0b1810';
            rr(t, rx, y + 7, rw - 6, hh - 14, 3);
            t.fill();
            t.strokeStyle = '#2f4a3a';
            t.lineWidth = 1.5;
            t.stroke();
            t.fillStyle = hexA('#c58bff', 0.25 + 0.5 * lit); // the grow lamp
            t.fillRect(rx + 4, y + 10, rw - 14, 2);
            for (let lv = 0; lv < 3; lv++) {
              const ly = y + 18 + lv * ((hh - 34) / 3);
              t.fillStyle = hexA(acc, 0.22 + 0.5 * lit * (0.8 + 0.2 * Math.sin(time * 1.4 + k + lv)));
              t.fillRect(rx + 4, ly + 6, rw - 14, 3);
              for (let m = 0; m < 3; m++) {
                t.beginPath();
                t.ellipse(rx + 7 + m * ((rw - 20) / 2), ly + 6, 3.5, 3, 0, Math.PI, Math.PI * 2);
                t.fillStyle = hexA(acc, 0.3 + 0.6 * lit);
                t.fill();
              }
            }
          }
          glow(t, x + w / 2, y + hh / 2, w * 0.45, acc, 0.14 * lit);
          break;
        }
        case 'fogcol': {
          shellFace(t, x, y, w, hh);
          t.strokeStyle = '#7b8796';
          t.lineWidth = 1.5;
          const teeth = 9;
          for (let k = 0; k < teeth; k++) {
            const yy = y + 7 + k * ((hh - 34) / (teeth - 1));
            t.beginPath();
            t.moveTo(x + w * 0.3, yy);
            t.lineTo(x + w + 7, yy);
            t.stroke();
          }
          t.fillStyle = '#0b1a24';
          rr(t, x + 5, y + hh - 22, w * 0.55, 15, 2);
          t.fill();
          t.fillStyle = hexA(acc, 0.35 + 0.5 * lit);
          t.fillRect(x + 7, y + hh - 18, (w * 0.55 - 4) * (0.4 + 0.5 * pulse), 8);
          if (lit > 0.3) {
            for (let d = 0; d < 3; d++) {
              const dk = (time * 0.8 + d / 3) % 1;
              t.fillStyle = hexA(acc, 1 - dk);
              circle(t, x + w * 0.5, y + 30 + d * 20 + dk * 8, 1.6);
              t.fill();
            }
          }
          break;
        }
        case 'geoplant': {
          shellInside(t, x, y, w, hh);
          const heat = lit * (0.75 + 0.25 * Math.sin(time * 5));
          t.fillStyle = '#1b0c07';
          rr(t, x + 7, y + 9, w * 0.34, hh - 18, 3);
          t.fill();
          t.fillStyle = hexA('#ff6a24', 0.25 + 0.6 * heat);
          rr(t, x + 10, y + 13, w * 0.34 - 6, hh - 26, 2);
          t.fill();
          glow(t, x + 7 + w * 0.17, y + hh / 2, 38, acc, 0.55 * heat);
          t.fillStyle = '#4a525e';
          t.fillRect(x + w * 0.42, y + hh * 0.46, w * 0.14, 6);
          const tx = x + w * 0.72;
          const ty = y + hh * 0.5;
          const R = Math.min(w * 0.2, hh * 0.34);
          t.strokeStyle = '#8a94a3';
          t.lineWidth = 2;
          circle(t, tx, ty, R);
          t.stroke();
          const spin = time * (lit > 0.3 ? 4 * lit : 0);
          t.beginPath();
          for (let k = 0; k < 6; k++) {
            t.moveTo(tx, ty);
            t.lineTo(tx + Math.cos(spin + (k * Math.PI) / 3) * R * 0.9, ty + Math.sin(spin + (k * Math.PI) / 3) * R * 0.9);
          }
          t.stroke();
          t.fillStyle = '#4a525e';
          circle(t, tx, ty, 4);
          t.fill();
          break;
        }
        case 'reactor': {
          shellInside(t, x, y, w, hh);
          const cx = x + w / 2;
          const cy = y + hh * 0.5;
          const R = Math.min(w, hh) * 0.25;
          glow(t, cx, cy, R * 3.4, acc, (0.3 + 0.35 * pulse) * lit);
          t.fillStyle = '#061317';
          circle(t, cx, cy, R + 7);
          t.fill();
          t.strokeStyle = acc;
          t.lineWidth = 2;
          t.stroke();
          t.fillStyle = hexA(acc, 0.35 + 0.5 * pulse * lit);
          circle(t, cx, cy, R * 0.75);
          t.fill();
          t.strokeStyle = hexA(acc, 0.5);
          t.lineWidth = 1.5;
          for (let k = 0; k < 8; k++) {
            const a = time * 0.6 * lit + (k * Math.PI) / 4;
            t.beginPath();
            t.moveTo(cx + Math.cos(a) * (R + 9), cy + Math.sin(a) * (R + 9));
            t.lineTo(cx + Math.cos(a) * (R + 14), cy + Math.sin(a) * (R + 14));
            t.stroke();
          }
          t.fillStyle = '#4a525e';
          for (let k = 0; k < 3; k++) t.fillRect(x + w * (0.25 + k * 0.25) - 2, y + 4, 4, hh * 0.18);
          for (let k = 0; k < 4; k++) lamp(t, x + 12 + k * 8, y + hh - 9, '#ffb547', lit * (k === 2 ? 0.4 : 1));
          break;
        }
        case 'shieldproj': {
          shellInside(t, x, y, w, hh);
          const cx = x + w / 2;
          const cy = y + hh * 0.52;
          // an emitter on a pylon: a ring of coils round a lens that brightens with the field's charge
          const k = clamp(o.charge || 0, 0, 1);
          glow(t, cx, cy, Math.min(w, hh) * 0.75, acc, (0.2 + 0.4 * k) * lit);
          t.fillStyle = '#10161d';
          circle(t, cx, cy, Math.min(w, hh) * 0.3);
          t.fill();
          t.strokeStyle = hexA(acc, 0.45 + 0.5 * lit);
          t.lineWidth = 2;
          t.stroke();
          for (let j = 0; j < 6; j++) {
            const a = time * 0.8 * lit + (j * Math.PI) / 3;
            const rx = cx + Math.cos(a) * Math.min(w, hh) * 0.4;
            const ry = cy + Math.sin(a) * Math.min(w, hh) * 0.4;
            t.fillStyle = '#3a4350';
            circle(t, rx, ry, 3.5);
            t.fill();
            t.fillStyle = hexA(acc, 0.35 + 0.6 * k * lit);
            circle(t, rx, ry, 1.8);
            t.fill();
          }
          t.fillStyle = hexA(acc, 0.25 + 0.65 * k * lit);
          circle(t, cx, cy, Math.min(w, hh) * 0.16 * (0.8 + 0.2 * pulse));
          t.fill();
          t.fillStyle = '#4a525e';
          t.fillRect(cx - 4, y + hh - 14, 8, 10);
          lamp(t, x + 10, y + hh - 9, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 9, acc, lit * (k > 0.05 ? 1 : 0.3));
          break;
        }
        case 'beacon': {
          shellFace(t, x, y, w, hh);
          // a bait mast: a thin pylon with crossbars, a dish and a lamp that blinks like a radio fix
          const mx = x + w - 15;
          const on = Math.sin(time * 5 + 1) > 0.15 ? 1 : 0.2;
          t.fillStyle = '#505967';
          t.fillRect(mx - 1.5, y + 11, 3, hh - 19);
          t.fillRect(mx - 8, y + 19, 16, 2);
          t.fillRect(mx - 5, y + 29, 10, 2);
          t.strokeStyle = '#6a7482';
          t.lineWidth = 1;
          t.beginPath();
          t.moveTo(mx - 8, y + 20);
          t.lineTo(mx, y + 38);
          t.lineTo(mx + 8, y + 20);
          t.stroke();
          glow(t, mx, y + 9, 20, acc, 0.55 * on * (0.3 + 0.7 * lit));
          lamp(t, mx, y + 9, acc, on * (0.3 + 0.7 * lit));
          lamp(t, mx - 8, y + 20, '#ffb547', 0.5 + 0.5 * pulse);
          lamp(t, mx + 8, y + 20, '#ffb547', 0.5 + 0.5 * pulse);
          break;
        }
        case 'sentry': {
          shellInside(t, x, y, w, hh);
          // a low turret on a plate: a swivel, a short heavy barrel and a lens, with no seat for a gunner
          const px = x + w / 2;
          const py = y + hh * 0.62;
          t.fillStyle = '#2d343d';
          rr(t, x + 6, y + hh - 16, w - 12, 9, 3);
          t.fill();
          barrel(t, px, py, o.ang, 24, 5, o.recoil * 4, '#8a95a4');
          dome(t, px, py + 2, 10);
          glow(t, px, py - 2, 14, acc, 0.35 * lit);
          lamp(t, px - 3, py - 3, acc, lit * (0.5 + 0.5 * pulse));
          lamp(t, x + 9, y + hh - 11, '#ffb547', lit);
          lamp(t, x + w - 9, y + hh - 11, acc, lit);
          break;
        }
        case 'seismic': {
          shellInside(t, x, y, w, hh);
          // a geophone: a spike pinned into the floor with a coil on it, and rings that spread from its tip while it is powered (faster and red while a tremor is coming)
          const cx = x + w / 2;
          const by = y + hh - 12;
          t.fillStyle = '#3a414c';
          t.fillRect(cx - 12, by, 24, 4);
          t.fillStyle = '#5a6574';
          t.beginPath();
          t.moveTo(cx - 3, by);
          t.lineTo(cx + 3, by);
          t.lineTo(cx, by + 9);
          t.closePath();
          t.fill();
          t.fillStyle = '#2b3037';
          rr(t, cx - 6, by - 17, 12, 17, 3);
          t.fill();
          t.strokeStyle = hexA(acc, 0.35 + 0.6 * lit);
          t.lineWidth = 1.6;
          for (let k = 0; k < 3; k++) t.strokeRect(cx - 5, by - 15 + k * 5, 10, 2);
          const speed = o.ping ? 2.6 : 0.7;
          for (let k = 0; k < 3; k++) {
            const ph = (time * speed * lit + k / 3) % 1;
            t.strokeStyle = o.ping ? `rgba(255,90,70,${0.7 * (1 - ph) * lit})` : hexA(acc, 0.5 * (1 - ph) * lit);
            t.lineWidth = 1.3;
            t.beginPath();
            t.arc(cx, by + 2, 5 + ph * (w / 2 - 6), Math.PI * 1.1, Math.PI * 1.9);
            t.stroke();
          }
          lamp(t, x + 7, y + 7, o.ping ? '#ff5a46' : acc, lit);
          break;
        }
        case 'mesh': {
          shellInside(t, x, y, w, hh);
          // a lattice of wire in a frame: bolted diamonds that read as a net, not as plate
          t.save();
          rr(t, x + 4, y + 6, w - 8, hh - 14, 3);
          t.clip();
          t.fillStyle = '#161b21';
          t.fillRect(x + 4, y + 6, w - 8, hh - 14);
          t.strokeStyle = hexA(acc, 0.35 + 0.5 * lit);
          t.lineWidth = 1.3;
          const step = 9;
          for (let k = -hh; k < w + hh; k += step) {
            t.beginPath();
            t.moveTo(x + k, y + 6);
            t.lineTo(x + k + hh, y + hh - 8);
            t.moveTo(x + k + hh, y + 6);
            t.lineTo(x + k, y + hh - 8);
            t.stroke();
          }
          t.restore();
          t.strokeStyle = '#5a6574';
          t.lineWidth = 2;
          rr(t, x + 4, y + 6, w - 8, hh - 14, 3);
          t.stroke();
          t.fillStyle = '#8a95a4';
          for (const [bx, by] of [[x + 7, y + 9], [x + w - 7, y + 9], [x + 7, y + hh - 11], [x + w - 7, y + hh - 11]]) {
            circle(t, bx, by, 1.8);
            t.fill();
          }
          break;
        }
        case 'battery': {
          shellInside(t, x, y, w, hh);
          // a rack of tall cells whose fill is the stored charge: the stack fills left to right, so the level reads at a glance
          const n = 4;
          const cw = (w - 18) / n;
          const top = y + 14;
          const hgt = hh - 34;
          for (let k = 0; k < n; k++) {
            const cx = x + 9 + k * cw;
            t.fillStyle = '#10141a';
            rr(t, cx + 2, top, cw - 4, hgt, 3);
            t.fill();
            const fill = clamp(o.charge * n - k, 0, 1);
            const fh = (hgt - 4) * fill;
            t.fillStyle = hexA(acc, 0.3 + 0.55 * lit);
            t.fillRect(cx + 4, top + hgt - 2 - fh, cw - 8, fh);
            t.fillStyle = '#4a525e';
            t.fillRect(cx + cw / 2 - 3, top - 5, 6, 5);
          }
          t.fillStyle = '#2d343d';
          t.fillRect(x + 6, y + hh - 17, w - 12, 5);
          glow(t, x + w / 2, top + hgt / 2, w * 0.4, acc, 0.22 * o.charge * lit);
          lamp(t, x + 10, y + hh - 9, acc, lit * (0.4 + 0.6 * o.charge));
          lamp(t, x + w - 10, y + hh - 9, '#ffb547', lit);
          break;
        }
        case 'reclaimer': {
          shellInside(t, x, y, w, hh);
          // a pump head over a drop pipe that runs down through the floor, and drops that fall while it works
          const px = x + w * 0.34;
          t.fillStyle = '#2d343d';
          rr(t, px - 13, y + 5, 26, hh - 14, 4);
          t.fill();
          dome(t, px, y + 10, 9);
          t.fillStyle = '#4a525e';
          t.fillRect(px - 3, y + hh - 12, 6, 12);
          const run = lit > 0.3 ? time * 26 * lit : 0;
          for (let k = 0; k < 3; k++) {
            const dy = (k * 11 + run) % (hh - 20);
            t.fillStyle = hexA('#5ec8ff', 0.35 + 0.5 * lit);
            circle(t, px, y + 16 + dy, 1.8);
            t.fill();
          }
          // a small tank at the other end, with a water line
          t.fillStyle = '#10141a';
          rr(t, x + w * 0.62, y + 8, w * 0.3, hh - 16, 3);
          t.fill();
          t.fillStyle = hexA('#5ec8ff', 0.3 + 0.4 * lit);
          t.fillRect(x + w * 0.62 + 2, y + hh * 0.45, w * 0.3 - 4, hh * 0.55 - 10);
          glow(t, x + w * 0.77, y + hh * 0.6, 16, acc, 0.3 * lit);
          lamp(t, x + 9, y + hh - 6, acc, lit * (0.5 + 0.5 * pulse));
          break;
        }
        case 'refinery': {
          shellInside(t, x, y, w, hh);
          // a squat crucible over a fire, a pipe in from the ore side and a tray of cut crystal at the foot
          const heat = lit * (0.7 + 0.3 * Math.sin(time * 2.7));
          const cx = x + w * 0.4;
          t.fillStyle = '#26140e';
          t.beginPath();
          t.moveTo(cx - w * 0.2, y + 12);
          t.lineTo(cx + w * 0.2, y + 12);
          t.lineTo(cx + w * 0.14, y + hh - 28);
          t.lineTo(cx - w * 0.14, y + hh - 28);
          t.closePath();
          t.fill();
          t.fillStyle = hexA('#ff9a4a', 0.3 + 0.6 * heat);
          t.fillRect(cx - w * 0.17, y + 14, w * 0.34, 8);
          glow(t, cx, y + 20, 34, '#ff9a4a', 0.4 * heat);
          t.fillStyle = '#4a525e';
          t.fillRect(x + 6, y + 16, cx - w * 0.2 - x - 4, 4);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 8, y + hh - 18, w - 16, 7);
          for (let k = 0; k < 5; k++) {
            const gx = x + w * 0.5 + k * 11;
            t.fillStyle = hexA(acc, 0.45 + 0.4 * lit);
            t.beginPath();
            t.moveTo(gx, y + hh - 18);
            t.lineTo(gx + 4, y + hh - 28);
            t.lineTo(gx + 8, y + hh - 18);
            t.closePath();
            t.fill();
          }
          glow(t, x + w * 0.72, y + hh - 22, 20, acc, 0.3 * lit);
          lamp(t, x + w - 10, y + hh - 6, acc, lit * (0.5 + 0.5 * pulse));
          break;
        }
        case 'mess': {
          shellInside(t, x, y, w, hh);
          // a long table under a lamp, with bowls on it and steam rising: it reads as a canteen, not a store
          const ty = y + hh * 0.58;
          t.fillStyle = '#3b3128';
          t.fillRect(x + 8, ty, w - 16, 7);
          t.fillStyle = '#2a221b';
          t.fillRect(x + 12, ty + 7, 4, hh - (ty - y) - 13);
          t.fillRect(x + w - 16, ty + 7, 4, hh - (ty - y) - 13);
          t.fillStyle = '#2d343d';
          t.fillRect(x + 8, ty + 17, w - 16, 4);
          for (let k = 0; k < 3; k++) {
            const bx = x + w * (0.25 + 0.25 * k);
            t.fillStyle = '#8a929f';
            t.beginPath();
            t.arc(bx, ty, 6, 0, Math.PI);
            t.fill();
            for (let q = 0; q < 2; q++) {
              const rise = (time * 14 + k * 9 + q * 13) % 22;
              t.fillStyle = hexA('#e8eef5', (0.35 - rise / 70) * lit);
              circle(t, bx + Math.sin(time * 2 + k + q) * 3, ty - 6 - rise, 2 + rise / 9);
              t.fill();
            }
          }
          glow(t, x + w / 2, y + 12, 40, acc, 0.35 * lit);
          t.fillStyle = '#4a525e';
          t.fillRect(x + w / 2 - 12, y + 6, 24, 4);
          lamp(t, x + w / 2, y + 12, acc, lit);
          break;
        }
        case 'assembly': {
          shellInside(t, x, y, w, hh);
          // a gantry over a belt: a carriage that travels the rail, an arm that drops a welding spark, a part on the belt
          t.fillStyle = '#4a525e';
          t.fillRect(x + 6, y + 10, w - 12, 5);
          t.fillRect(x + 6, y + 10, 5, hh - 26);
          t.fillRect(x + w - 11, y + 10, 5, hh - 26);
          const run = lit > 0.3 ? time * lit : 0;
          const car = x + 22 + (0.5 + 0.5 * Math.sin(run * 1.3)) * (w - 56);
          t.fillStyle = '#6a7482';
          t.fillRect(car - 8, y + 13, 16, 8);
          t.fillRect(car - 2, y + 21, 4, hh * 0.28);
          const spark = lit > 0.3 && Math.sin(time * 19) > 0.2 ? 1 : 0;
          glow(t, car, y + 21 + hh * 0.28, 22, acc, 0.6 * spark);
          lamp(t, car, y + 21 + hh * 0.28, '#ffffff', spark * 0.9);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 8, y + hh - 18, w - 16, 7);
          for (let k = 0; k < 4; k++) {
            t.fillStyle = hexA(acc, 0.3 + 0.4 * lit);
            t.fillRect(x + 12 + ((k * 40 + run * 30) % (w - 34)), y + hh - 28, 16, 10);
          }
          lamp(t, x + 10, y + hh - 6, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 6, acc, lit);
          break;
        }
        case 'sickbay': {
          shellInside(t, x, y, w, hh);
          // a cross on the back wall, two cots under it and a pulse monitor beside them: a ward, not a bunk hall
          const cx = x + w / 2;
          const cy = y + hh * 0.3;
          glow(t, cx, cy, 34, acc, 0.3 * lit);
          t.fillStyle = hexA(acc, 0.35 + 0.6 * lit);
          t.fillRect(cx - 4, cy - 12, 8, 24);
          t.fillRect(cx - 12, cy - 4, 24, 8);
          const cw = (w - 36) / 2;
          for (let k = 0; k < 2; k++) {
            const bx = x + 10 + k * (cw + 16);
            t.fillStyle = '#3a4350';
            t.fillRect(bx, y + hh - 24, cw, 6);
            t.fillRect(bx + 2, y + hh - 18, 3, 12);
            t.fillRect(bx + cw - 5, y + hh - 18, 3, 12);
            t.fillStyle = '#aeb8c6';
            t.fillRect(bx + 2, y + hh - 30, cw - 4, 7);
            t.fillStyle = '#e8eef5';
            t.fillRect(bx + 3, y + hh - 34, 12, 5);
          }
          t.fillStyle = '#10161c';
          t.fillRect(x + w - 34, y + 10, 24, 16);
          t.strokeStyle = hexA('#7dffb0', 0.35 + 0.55 * lit);
          t.lineWidth = 1.2;
          t.beginPath();
          for (let q = 0; q <= 20; q += 2) {
            const ph = (q + time * 14 * lit) % 20;
            const dy = ph > 8 && ph < 11 ? -6 : ph >= 11 && ph < 13 ? 4 : 0;
            if (q === 0) t.moveTo(x + w - 32 + q, y + 18 + dy);
            else t.lineTo(x + w - 32 + q, y + 18 + dy);
          }
          t.stroke();
          lamp(t, x + 10, y + 10, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 8, acc, lit);
          break;
        }
        case 'drone': {
          shellInside(t, x, y, w, hh);
          // a launch pad with two drones: parked and dim while idle, hovering with their rotors a blur while they mend
          const up = o.mend;
          t.fillStyle = '#4a525e';
          t.fillRect(x + 6, y + hh - 12, w - 12, 5);
          t.fillStyle = hexA(acc, 0.25 + 0.4 * lit);
          for (let k = 0; k < 2; k++) t.fillRect(x + w * (0.3 + 0.4 * k) - 9, y + hh - 12, 18, 2);
          for (let k = 0; k < 2; k++) {
            const dx = x + w * (0.3 + 0.4 * k);
            const dy = y + hh - 21 - up * (7 + Math.sin(time * 5 + k * 2) * 2);
            t.fillStyle = '#aab4c3';
            rr(t, dx - 8, dy - 4, 16, 8, 3);
            t.fill();
            t.fillStyle = '#7d8896';
            t.fillRect(dx - 14, dy - 1, 28, 3);
            for (const sx of [-13, 13]) {
              const spin = up && lit > 0.3 ? 0.4 + 0.6 * Math.abs(Math.sin(time * 40 + k + sx)) : 0.3;
              t.fillStyle = hexA(acc, 0.25 + 0.5 * up * lit);
              t.fillRect(dx + sx - 5 * spin, dy - 4, 10 * spin, 2);
            }
            glow(t, dx, dy, 14, acc, 0.4 * up * lit);
            lamp(t, dx, dy, acc, lit * (0.35 + 0.65 * up));
          }
          lamp(t, x + 10, y + hh - 6, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 6, acc, lit);
          break;
        }
        case 'yard': {
          shellInside(t, x, y, w, hh);
          // a drill ground: veteran chevrons on the back wall, painted marks on the floor and two dummies that sway while it is working
          for (let k = 0; k < 3; k++) {
            const cx = x + w / 2 + (k - 1) * 26;
            t.fillStyle = hexA(acc, 0.25 + 0.65 * lit);
            t.beginPath();
            t.moveTo(cx - 9, y + 20);
            t.lineTo(cx, y + 11);
            t.lineTo(cx + 9, y + 20);
            t.lineTo(cx + 9, y + 25);
            t.lineTo(cx, y + 16);
            t.lineTo(cx - 9, y + 25);
            t.closePath();
            t.fill();
          }
          t.fillStyle = '#3a414c';
          t.fillRect(x + 6, y + hh - 9, w - 12, 3);
          t.fillStyle = hexA(acc, 0.2 + 0.5 * lit);
          for (let k = 0; k < 7; k++) t.fillRect(x + 12 + k * ((w - 36) / 6), y + hh - 8, 9, 1);
          for (let k = 0; k < 2; k++) {
            const dx = x + w * (0.25 + 0.5 * k);
            const sway = Math.sin(time * 3 + k * 2) * 3 * lit;
            t.fillStyle = '#5a626e';
            t.fillRect(dx - 1.5, y + hh - 34, 3, 26);
            t.fillStyle = '#a89870';
            t.beginPath();
            t.ellipse(dx + sway, y + hh - 38, 8, 11, 0, 0, Math.PI * 2);
            t.fill();
            t.strokeStyle = hexA(acc, 0.35 + 0.55 * lit);
            t.lineWidth = 1.5;
            t.beginPath();
            t.arc(dx + sway, y + hh - 39, 4, 0, Math.PI * 2);
            t.stroke();
          }
          lamp(t, x + 10, y + hh - 14, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 14, acc, lit);
          break;
        }
        case 'magazine': {
          shellInside(t, x, y, w, hh);
          // racked rounds on the back wall and a feed belt along the floor whose links crawl while it is loading a gun
          const rounds = 7;
          for (let k = 0; k < rounds; k++) {
            const sx = x + 10 + k * ((w - 26) / (rounds - 1));
            const missile = k % 3 === 2;
            t.fillStyle = missile ? '#c9d0da' : '#b68a34';
            t.fillRect(sx, y + 12, 6, hh - 32);
            t.fillStyle = missile ? '#ff5a7a' : '#3a3f48';
            t.fillRect(sx, y + 8, 6, 5);
          }
          t.fillStyle = '#242830';
          t.fillRect(x + 6, y + hh - 13, w - 12, 6);
          for (let q = 0; q < 8; q++) {
            const bx = x + 8 + ((q * ((w - 22) / 8) + time * 55 * o.feed) % (w - 22));
            t.fillStyle = hexA(acc, 0.25 + 0.6 * o.feed * lit);
            t.fillRect(bx, y + hh - 12, 7, 4);
          }
          glow(t, x + w - 12, y + hh - 10, 12, acc, 0.35 * o.feed * lit);
          lamp(t, x + 10, y + hh - 4, '#ffb547', lit);
          lamp(t, x + w - 10, y + hh - 4, acc, lit);
          break;
        }
        case 'vault': {
          t.fillStyle = '#2b3037';
          rr(t, x + 1, y + 1, w - 2, hh - 2, 4);
          t.fill();
          t.strokeStyle = '#4f5866';
          t.lineWidth = 2;
          t.stroke();
          t.fillStyle = '#3a414c';
          rr(t, x + 8, y + 9, w - 16, hh - 18, 8);
          t.fill();
          t.strokeStyle = '#6c7685';
          t.lineWidth = 1.5;
          t.stroke();
          const cx = x + w / 2;
          const cy = y + hh / 2;
          const R = Math.min(w, hh) * 0.22;
          t.strokeStyle = '#aab3c0';
          t.lineWidth = 3;
          circle(t, cx, cy, R);
          t.stroke();
          t.beginPath();
          for (let k = 0; k < 4; k++) {
            t.moveTo(cx - Math.cos(0.4 + (k * Math.PI) / 2) * R, cy - Math.sin(0.4 + (k * Math.PI) / 2) * R);
            t.lineTo(cx + Math.cos(0.4 + (k * Math.PI) / 2) * R, cy + Math.sin(0.4 + (k * Math.PI) / 2) * R);
          }
          t.stroke();
          t.fillStyle = '#6c7480';
          for (const [px, py] of [[12, 13], [w - 12, 13], [12, hh - 13], [w - 12, hh - 13], [12, hh / 2], [w - 12, hh / 2]]) {
            circle(t, x + px, y + py, 1.8);
            t.fill();
          }
          lamp(t, x + w - 12, y + hh - 13, '#ffcf4a', 0.9);
          break;
        }
        case 'smelter': {
          shellInside(t, x, y, w, hh);
          const heat = lit * (0.7 + 0.3 * Math.sin(time * 3.1));
          for (let k = 0; k < 2; k++) {
            const fx = x + 8 + k * w * 0.3;
            const fw = w * 0.26;
            t.fillStyle = '#26140e';
            t.beginPath();
            t.moveTo(fx, y + 14);
            t.lineTo(fx + fw, y + 14);
            t.lineTo(fx + fw - 4, y + hh - 22);
            t.lineTo(fx + 4, y + hh - 22);
            t.closePath();
            t.fill();
            t.fillStyle = hexA('#ff5a1f', 0.3 + 0.65 * heat);
            t.fillRect(fx + 3, y + 15, fw - 6, 7);
            glow(t, fx + fw / 2, y + 18, 30, acc, 0.5 * heat);
          }
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 6, y + hh - 17, w - 12, 6);
          const run = time * 16 * (lit > 0.3 ? lit : 0);
          for (let k = 0; k < 7; k++) {
            t.fillStyle = hexA('#ffb547', 0.35 + 0.4 * heat);
            t.fillRect(x + 8 + ((k * 24 + run) % (w - 22)), y + hh - 16, 9, 4);
          }
          t.fillStyle = '#3b424d';
          t.fillRect(x + w - 15, y + 4, 8, hh * 0.45);
          break;
        }
        case 'armoury': {
          shellInside(t, x, y, w, hh);
          const per = 6;
          const sw = (w * 0.56) / per;
          for (let row = 0; row < 2; row++) {
            t.fillStyle = '#2a2f37';
            t.fillRect(x + 6, y + 8 + row * 20 + 14, w * 0.58, 3);
            for (let k = 0; k < per; k++) {
              const sx = x + 8 + k * sw;
              const sy = y + 8 + row * 20;
              t.fillStyle = '#8a94a3';
              rr(t, sx, sy, sw - 3, 14, 2);
              t.fill();
              t.fillStyle = acc;
              t.fillRect(sx, sy, sw - 3, 4);
            }
          }
          const press = Math.max(0, Math.sin(time * 3 * (lit > 0.3 ? 1 : 0)));
          t.fillStyle = '#5b6573';
          t.fillRect(x + w * 0.76, y + 6, 12, 8 + press * 10);
          t.fillStyle = '#2a2f37';
          t.fillRect(x + w * 0.68, y + hh - 15, w * 0.28, 5);
          lamp(t, x + w - 9, y + 9, acc, lit);
          break;
        }
        case 'institute': {
          shellInside(t, x, y, w, hh);
          const n = 3;
          const sw = (w - 12) / n;
          for (let k = 0; k < n; k++) {
            const sx = x + 6 + k * sw;
            t.fillStyle = '#0a0c12';
            rr(t, sx, y + 8, sw - 5, 20, 2);
            t.fill();
            t.strokeStyle = hexA(acc, 0.3 + 0.6 * lit);
            t.lineWidth = 1.2;
            t.beginPath();
            for (let m = 0; m < 6; m++) {
              const px = sx + 3 + m * ((sw - 11) / 5);
              const py = y + 24 - 12 * hash(m + k * 9, Math.floor(time / 2) + x);
              if (m) t.lineTo(px, py);
              else t.moveTo(px, py);
            }
            t.stroke();
          }
          t.fillStyle = '#2a2f37';
          t.fillRect(x + 6, y + hh - 11, w - 12, 4);
          glow(t, x + w / 2, y + hh - 24, 22, acc, (0.3 + 0.3 * pulse) * lit);
          t.fillStyle = hexA(acc, 0.4 + 0.5 * pulse * lit);
          circle(t, x + w / 2, y + hh - 24, 6);
          t.fill();
          break;
        }
        case 'bulkhead': {
          art(t, 'plate', x, y, w, hh, o);
          t.strokeStyle = '#22262d';
          t.lineWidth = 2;
          for (const f of [1 / 3, 2 / 3]) {
            t.beginPath();
            t.moveTo(x + 2, y + hh * f);
            t.lineTo(x + w - 2, y + hh * f);
            t.stroke();
            t.fillStyle = '#6c7480';
            circle(t, x + 7, y + hh * f - 5, 1.6);
            t.fill();
            circle(t, x + w - 7, y + hh * f - 5, 1.6);
            t.fill();
          }
          break;
        }
        case 'ladder':
          drawLadder(t, x, y, 1);
          break;
        case 'beam':
          drawBeam(t, x, y, 1);
          break;
        case 'reinforce':
          t.fillStyle = '#3a332e';
          t.fillRect(x, y, w, hh);
          drawPlating(t, x, y, 1);
          break;
        default:
          shellInside(t, x, y, w, hh);
      }
    }
    /** A steel ladder: two rails with rungs between, rusting as it wears. */
    function drawLadder(t, x, y, hp) {
      const worn = hp < 0.5;
      t.fillStyle = worn ? '#8a6a58' : '#a9b4c2';
      t.fillRect(x + 10, y, 3, C);
      t.fillRect(x + C - 13, y, 3, C);
      t.fillStyle = worn ? '#6e5244' : '#7d8999';
      for (let k = 4; k < C; k += 9) t.fillRect(x + 10, y + k, C - 20, 2.5);
      t.fillStyle = 'rgba(255,255,255,0.35)';
      t.fillRect(x + 10, y, 1, C);
      t.fillRect(x + C - 13, y, 1, C);
    }
    /** What shows of a beam that stands behind a room: only its brackets, top and bottom, and a thin edge. */
    function drawBracket(t, x, y, hp) {
      t.fillStyle = hp < 0.5 ? 'rgba(154,106,90,0.85)' : 'rgba(154,166,180,0.85)';
      t.fillRect(x + 12, y + 1, 16, 3);
      t.fillRect(x + 12, y + C - 4, 16, 3);
      t.fillStyle = 'rgba(20,24,30,0.55)';
      t.fillRect(x + 12, y + 4, 1, 4);
      t.fillRect(x + 27, y + 4, 1, 4);
      t.fillRect(x + 12, y + C - 8, 1, 4);
      t.fillRect(x + 27, y + C - 8, 1, 4);
    }
    function drawBeam(t, x, y, hp) {
      t.fillStyle = hp < 0.5 ? '#7a5a50' : '#6d7784';
      t.fillRect(x + 15, y, 10, C);
      t.fillStyle = hp < 0.5 ? '#9a6a5a' : '#9aa6b4';
      t.fillRect(x + 12, y, 16, 4);
      t.fillRect(x + 12, y + C - 4, 16, 4);
      t.fillStyle = 'rgba(0,0,0,0.35)';
      t.fillRect(x + 22, y + 4, 3, C - 8);
      t.fillStyle = '#c9d2de';
      t.fillRect(x + 18, y + 8, 2, 2);
      t.fillRect(x + 18, y + C - 10, 2, 2);
    }
    function drawPlating(t, x, y, k) {
      // Steel plates bolted to the rock; rust creeps in as they wear.
      t.fillStyle = k > 0.5 ? `rgba(120,132,148,${0.35 + 0.35 * k})` : `rgba(150,92,60,${0.35 + 0.4 * k})`;
      t.fillRect(x + 3, y + 3, C - 6, C - 6);
      t.strokeStyle = 'rgba(20,22,26,0.7)';
      t.lineWidth = 1;
      t.strokeRect(x + 3.5, y + 3.5, C - 7, C - 7);
      t.beginPath();
      t.moveTo(x + C / 2, y + 3);
      t.lineTo(x + C / 2, y + C - 3);
      t.stroke();
      t.fillStyle = '#d7dde6';
      for (const [bx, by] of [[7, 7], [C - 9, 7], [7, C - 9], [C - 9, C - 9]]) t.fillRect(x + bx, y + by, 2, 2);
    }
    /** A crew member, feet at (x, y). */
    function drawCrew(t, cr, side) {
      const walking = cr.act === 'walk';
      const climbing = walking && cr.path && cr.path[cr.pi] != null && Math.abs(cr.path[cr.pi] - cr.at) === GW;
      const ph = M.time * 9 + cr.id * 1.7;
      const bob = walking ? Math.abs(Math.sin(ph)) * 1.5 : 0;
      const x = cr.x * C;
      const y = cr.y * C - 1;
      const resting = cr.job && cr.job.k === 'rest' && cr.act === 'work';
      const sol = !!cr.sol;
      const suit = sol ? (side === 0 ? '#2b4a63' : '#63342b') : side === 0 ? '#3c6f8f' : '#8f4a3c';
      if (resting) {
        t.fillStyle = suit;
        t.fillRect(x - 9, y - 6, 14, 5);
        t.fillStyle = '#e0bf9c';
        t.fillRect(x + 5, y - 7, 5, 5);
        return;
      }
      const sw = walking && !climbing ? Math.sin(ph) * 3 : 0;
      t.strokeStyle = '#1d2228';
      t.lineWidth = 2.5;
      t.beginPath();
      t.moveTo(x - 1.5, y - 8 - bob);
      t.lineTo(x - 1.5 + sw, y);
      t.moveTo(x + 1.5, y - 8 - bob);
      t.lineTo(x + 1.5 - sw, y);
      t.stroke();
      t.fillStyle = suit;
      t.fillRect(x - 4, y - 17 - bob, 8, 10);
      const starving = cr.water <= 0 || cr.food <= 0;
      t.fillStyle = starving ? '#b98f8a' : '#e0bf9c';
      t.beginPath();
      t.arc(x, y - 20.5 - bob, 3.5, 0, Math.PI * 2);
      t.fill();
      t.fillStyle = sol ? '#9aa5b5' : '#ffcf4a';
      t.fillRect(x - 4, y - 25 - bob, 8, sol ? 4 : 3);
      if (sol) drawArms(t, cr, x, y - bob, side === 0 ? '#e7eef7' : '#f0c8c0');
      if (cr.act === 'work' && cr.job && (cr.job.k === 'dig' || cr.job.k === 'build' || cr.job.k === 'repair')) {
        // Swinging a tool
        const a = Math.sin(M.time * 14 + cr.id) * 0.8 - 0.4;
        t.strokeStyle = '#c9d2de';
        t.lineWidth = 2;
        t.beginPath();
        t.moveTo(x + 3 * cr.face, y - 14);
        t.lineTo(x + (3 + Math.cos(a) * 9) * cr.face, y - 14 + Math.sin(a) * 9);
        t.stroke();
      }
      if (cr.carry) {
        t.fillStyle = (RES_INFO[cr.carry.k] || {}).color || '#ccc';
        t.fillRect(x - 4, y - 33 - bob, 8, 6);
        t.strokeStyle = 'rgba(0,0,0,0.5)';
        t.lineWidth = 1;
        t.strokeRect(x - 4, y - 33 - bob, 8, 6);
      }
      if (cr.act === 'work' && cr.job && cr.job.k === 'op') {
        t.fillStyle = 'rgba(255,207,74,0.9)';
        t.fillRect(x - 1, y - 29 - bob, 2, 2);
      }
    }

    /** A soldier's plate on the chest and a rifle held out in front; it flashes when it strikes. */
    function drawArms(t, cr, x, y, plate) {
      t.fillStyle = plate;
      t.fillRect(x - 3, y - 16, 6, 4);
      const f = cr.face || 1;
      t.strokeStyle = '#2a3038';
      t.lineWidth = 2;
      t.beginPath();
      t.moveTo(x - 2 * f, y - 12);
      t.lineTo(x + 10 * f, y - 14);
      t.stroke();
      if (cr.blow != null && M.time - cr.blow < 0.18) {
        t.fillStyle = 'rgba(255,224,140,0.95)';
        t.beginPath();
        t.arc(x + 13 * f, y - 14, 4, 0, Math.PI * 2);
        t.fill();
      }
    }
    /** A raider in a dark suit with a red visor, and a thin health bar once hurt. */
    function drawRaider(t, rd) {
      const walking = rd.path && rd.pi < rd.path.length;
      const ph = M.time * 9 + rd.id * 1.3;
      const bob = walking ? Math.abs(Math.sin(ph)) * 1.5 : 0;
      const x = rd.x * C;
      const y = rd.y * C - 1;
      const sw = walking ? Math.sin(ph) * 3 : 0;
      t.strokeStyle = '#14171b';
      t.lineWidth = 2.5;
      t.beginPath();
      t.moveTo(x - 1.5, y - 8 - bob);
      t.lineTo(x - 1.5 + sw, y);
      t.moveTo(x + 1.5, y - 8 - bob);
      t.lineTo(x + 1.5 - sw, y);
      t.stroke();
      t.fillStyle = '#2b2326';
      t.fillRect(x - 4.5, y - 17 - bob, 9, 10);
      t.fillStyle = '#4a3b3f';
      t.beginPath();
      t.arc(x, y - 20.5 - bob, 4, 0, Math.PI * 2);
      t.fill();
      t.fillStyle = '#ff5a4a';
      t.fillRect(x + (rd.face > 0 ? 0 : -3), y - 21.5 - bob, 3, 2);
      drawArms(t, rd, x, y - bob, '#6a2a2a');
      if (rd.hp < rd.mx) {
        t.fillStyle = 'rgba(0,0,0,0.55)';
        t.fillRect(x - 8, y - 32 - bob, 16, 3);
        t.fillStyle = '#ff6a5a';
        t.fillRect(x - 8, y - 32 - bob, (16 * Math.max(0, rd.hp)) / rd.mx, 3);
      }
    }
    /** A knotted rope down a shaft the raiders dug. */
    function drawRopes(F) {
      if (!F.ropes) return;
      g.lineCap = 'round';
      for (let i = 0; i < F.rope.length; i++) {
        if (!F.rope[i]) continue;
        const x = (i % GW) * C + C / 2;
        const y = Math.floor(i / GW) * C;
        if (!seen(x, y, 0, C, 40)) continue;
        g.strokeStyle = '#8a6a3a';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + C);
        g.stroke();
        g.strokeStyle = '#d2b074';
        g.lineWidth = 1.2;
        g.stroke();
        g.fillStyle = '#e9d29a';
        for (let k = 1; k < 4; k++) g.fillRect(x - 3, y + k * 10 - 1, 6, 2.4);
      }
      g.lineCap = 'butt';
    }

    // ================================================================ v2 sim glue
    /** Fields the panel reads, worked out from the crew and the rooms each frame. */
    function derive(F) {
      F.stock = F.totals || {};
      let store = 0;
      for (const room of F.rooms) if (room.built !== 0 && B.ROOMS[room.type].store) store += B.ROOMS[room.type].store;
      // The stores' shelves are shared by everything: show how full they are against alloy's line.
      F.cap = {};
      for (const k of B.RES) F.cap[k] = k === 'alloy' ? store : 0;
      F.housing = F.beds || 0;
      let idle = 0;
      let diggers = 0;
      let soldiers = 0;
      let drilling = 0;
      let starving = false;
      for (const cr of F.crew) {
        if (cr.sol) soldiers++;
        else if (cr.job && cr.job.k === 'drill') drilling++;
        else if (!cr.post && (!cr.job || cr.act === 'idle')) idle++;
        if (cr.job && cr.job.k === 'dig') diggers++;
        if (cr.water <= 0 || cr.food <= 0) starving = true;
      }
      F.idle = idle;
      F.soldiers = soldiers;
      F.drilling = drilling;
      F.diggers = diggers;
      F.starving = starving;
      // Rebuilt every frame (1,400 cells is nothing) so marks laid while paused show at once.
      const marks = F.marks || (F.marks = []);
      marks.length = 0;
      for (let i = 0; i < GW * GH; i++) if (F.mark[i]) marks.push(i);
      for (const room of F.rooms) {
        room.staffed = room.type === 'core' || (room.staff || 0) > 0;
        room.build = room.built === 0 || room.built === false ? 1 : 0;
      }
    }
    function canAfford(F, type) {
      const cost = ROOMS[type].cost || {};
      for (const k in cost) if ((F.totals[k] || 0) < cost[k]) return false;
      return true;
    }
    function missingRes(F, type) {
      const cost = ROOMS[type].cost || {};
      const out = [];
      for (const k in cost) if ((F.totals[k] || 0) < cost[k]) out.push(k);
      return out.join(' and ') || 'supplies';
    }
    const diggable = (F, i) => !(F.unsafe && F.unsafe[i]);

    // ================================================================ terrain textures
    const vnoise = (x, y) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const sm = (v) => v * v * (3 - 2 * v);
      const xf = sm(x - xi);
      const yf = sm(y - yi);
      return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), xf), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), xf), yf);
    };
    function rockCell(t, x, y, c, r, vein) {
      // Smooth shading in half-cell blocks, so the rock doesn't read as a grid of tiles
      const half = C / 2;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const n = vnoise((c * 2 + sx) / 5, (r * 2 + sy) / 5) * 0.75 + hash(c * 2 + sx, r * 2 + sy) * 0.25;
          const sh = 29 + Math.floor(n * 11);
          t.fillStyle = `rgb(${sh + 9},${sh + 1},${sh - 3})`;
          t.fillRect(x + sx * half, y + sy * half, half, half);
        }
      }
      if (hash(r, 7) < 0.35) {
        const sy = y + 8 + Math.floor(hash(r, 9) * 22);
        t.fillStyle = 'rgba(0,0,0,0.2)';
        t.fillRect(x, sy, C, 2);
        t.fillStyle = 'rgba(255,220,190,0.04)';
        t.fillRect(x, sy - 1, C, 1);
      }
      for (let k = 0; k < 7; k++) {
        const a = hash(c * 13 + k, r * 7 + k);
        const b = hash(c * 5 + k * 3, r * 11 + k);
        t.fillStyle = a > 0.5 ? 'rgba(255,230,210,0.06)' : 'rgba(0,0,0,0.24)';
        t.fillRect(x + a * (C - 4), y + b * (C - 3), 2 + ((a * 3) | 0), 2);
      }
      // Grime: broad dark seams and rusty mineral stains, at a larger scale than the cells so they run across them.
      const grime = vnoise(c / 9 + 31, r / 7 + 17);
      if (grime > 0.55) {
        t.fillStyle = `rgba(0,0,0,${(grime - 0.55) * 0.5})`;
        t.fillRect(x, y, C, C);
      }
      const rust = vnoise(c / 6 + 80, r / 6 + 3);
      if (rust > 0.62) {
        t.fillStyle = `rgba(150,62,26,${(rust - 0.62) * 0.35})`;
        t.fillRect(x, y, C, C);
      }
      // Pebbles, lit on top and shadowed under.
      for (let k = 0; k < 3; k++) {
        const a = hash(c * 23 + k, r * 19 + k * 7);
        if (a > 0.55) continue;
        const b = hash(c * 3 + k * 13, r * 29 + k);
        const px = x + 3 + a * 1.7 * (C - 10);
        const py = y + 3 + b * (C - 10);
        const sz = 2.5 + a * 4;
        t.fillStyle = 'rgba(0,0,0,0.35)';
        t.fillRect(px + 1, py + 1.5, sz, sz * 0.7);
        t.fillStyle = 'rgba(120,100,86,0.35)';
        t.fillRect(px, py, sz, sz * 0.7);
        t.fillStyle = 'rgba(255,235,215,0.1)';
        t.fillRect(px, py, sz, 1);
      }
      // A hairline crack now and then, with a faint lit lower lip.
      if (hash(c * 3 + 1, r * 7 + 2) < 0.22) {
        let px = x + hash(c, r * 3) * C;
        let py = y + hash(c * 7, r) * C;
        let a = hash(c * 11, r * 13) * Math.PI * 2;
        t.beginPath();
        t.moveTo(px, py);
        for (let k = 0; k < 5; k++) {
          a += (hash(c * 5 + k, r * 9) - 0.5) * 1.2;
          px += Math.cos(a) * 6;
          py += Math.sin(a) * 6;
          t.lineTo(px, py);
        }
        t.strokeStyle = 'rgba(255,225,200,0.05)';
        t.lineWidth = 1;
        t.save();
        t.translate(0.6, 0.8);
        t.stroke();
        t.restore();
        t.strokeStyle = 'rgba(0,0,0,0.45)';
        t.lineWidth = 1.1;
        t.stroke();
      }
      if (vein === 1) {
        t.save();
        t.shadowColor = '#ff6a1a';
        t.shadowBlur = 8;
        for (let k = 0; k < 6; k++) {
          const a = hash(c * 17 + k, r * 3 + k * 5);
          const b = hash(c * 7 + k * 11, r * 13 + k);
          const px = x + 5 + a * (C - 12);
          const py = y + 5 + b * (C - 12);
          t.fillStyle = k % 2 ? '#ff8a3c' : '#ffb067';
          t.beginPath();
          t.moveTo(px, py - 3);
          t.lineTo(px + 3.5, py);
          t.lineTo(px + 1, py + 3);
          t.lineTo(px - 3, py + 1);
          t.closePath();
          t.fill();
        }
        t.restore();
      } else if (vein === 2) {
        t.save();
        t.shadowColor = '#5ef2ff';
        t.shadowBlur = 10;
        for (let k = 0; k < 3; k++) {
          const a = hash(c * 19 + k, r * 23 + k);
          const b = hash(c * 29 + k, r * 31 + k);
          const px = x + 8 + a * (C - 16);
          const py = y + 12 + b * (C - 18);
          const ang = -1.2 + a * 1.4;
          t.fillStyle = k % 2 ? '#3fd4ff' : '#9ff8ff';
          t.beginPath();
          t.moveTo(px - 2.5, py);
          t.lineTo(px + Math.cos(ang) * 11, py + Math.sin(ang) * 11);
          t.lineTo(px + 2.5, py);
          t.closePath();
          t.fill();
        }
        t.restore();
      }
    }
    let rockPat = null;
    function makeRockPattern() {
      const c = document.createElement('canvas');
      c.width = c.height = C * 4;
      const t = c.getContext('2d');
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) rockCell(t, k * C, r * C, 100 + k, 200 + r, 0);
      rockPat = g.createPattern(c, 'repeat');
    }

    /** A dug cell's back wall: steel panels with seams and rivets, a pipe under the ceiling, drips, a grated floor, and hazard paint where it opens onto the chasm. */
    function tunnelGrime(t, x, y, c, r, rocky, right) {
      t.fillStyle = 'rgba(0,0,0,0.35)';
      t.fillRect(x + C - 1, y + 4, 1, C - 8);
      t.fillStyle = 'rgba(255,230,200,0.035)';
      t.fillRect(x, y + 4, 1, C - 8);
      t.fillStyle = '#26232a';
      for (const [rx, ry] of [[4, 16], [C - 6, 16], [4, C - 10], [C - 6, C - 10]]) t.fillRect(x + rx, y + ry, 1.5, 1.5);
      if (hash(c * 19, r * 23) < 0.35) {
        // Rust weeping down the panel.
        const px = x + 6 + hash(c * 3, r * 31) * (C - 14);
        const len = 8 + hash(c * 29, r * 7) * 18;
        const gr = t.createLinearGradient(0, y + 14, 0, y + 14 + len);
        gr.addColorStop(0, 'rgba(120,52,24,0.35)');
        gr.addColorStop(1, 'rgba(120,52,24,0)');
        t.fillStyle = gr;
        t.fillRect(px, y + 14, 2.5, len);
      }
      if (rocky(c, r - 1)) {
        // A pipe run along the ceiling, bracketed once a cell.
        t.fillStyle = '#121014';
        t.fillRect(x, y + 9, C, 5);
        t.fillStyle = '#2c3036';
        t.fillRect(x, y + 8, C, 4);
        t.fillStyle = 'rgba(255,255,255,0.1)';
        t.fillRect(x, y + 8, C, 1);
        t.fillStyle = '#1a1c20';
        t.fillRect(x + 18, y + 6, 3, 7);
      }
      if (rocky(c, r + 1)) {
        // Grime piled against the floor, and a grating along it.
        const gr = t.createLinearGradient(0, y + C - 16, 0, y + C - 4);
        gr.addColorStop(0, 'rgba(0,0,0,0)');
        gr.addColorStop(1, 'rgba(10,6,4,0.35)');
        t.fillStyle = gr;
        t.fillRect(x, y + C - 16, C, 12);
        t.fillStyle = '#34302c';
        t.fillRect(x, y + C - 6, C, 2);
        t.fillStyle = '#0d0b0c';
        for (let k = 2; k < C; k += 5) t.fillRect(x + k, y + C - 6, 2, 2);
      }
      if (right === VOID || right === AIR) {
        // Hazard paint where the tunnel opens onto the drop.
        t.fillStyle = '#16130f';
        t.fillRect(x + C - 6, y + 4, 4, C - 8);
        t.fillStyle = 'rgba(240,170,40,0.75)';
        for (let yy = y + 4; yy < y + C - 6; yy += 8) t.fillRect(x + C - 6, yy, 4, 4);
      }
    }

    /** The rock and tunnels of one hold, drawn once into its own canvas until the cells change. */
    function bake(F) {
      const cv = document.createElement('canvas');
      cv.width = GW * C;
      cv.height = GH * C;
      const t = cv.getContext('2d');
      const lamps = [];
      const rocky = (c, r) => {
        const k = B.kAt(F, c, r);
        return k === STONE || k === B.BED;
      };
      for (let r = 0; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const i = B.idx(c, r);
          const k = F.kind[i];
          const x = c * C;
          const y = r * C;
          if (k === STONE) rockCell(t, x, y, c, r, F.vein[i]);
          else if (k === RUBBLE) {
            t.fillStyle = '#141316';
            t.fillRect(x, y, C, C);
            for (let n = 0; n < 9; n++) {
              const a = hash(c * 13 + n, r * 7);
              const b = hash(c + n * 3, r * 11);
              t.fillStyle = n % 3 ? '#4a3f37' : '#5d4f44';
              const sz = 8 + a * 10;
              t.fillRect(x + a * (C - sz), y + C - sz - b * (C - sz) * 0.8, sz, sz * 0.8);
            }
          } else if (k === OPEN) {
            t.fillStyle = '#0d0c0e';
            t.fillRect(x, y, C, C);
            t.fillStyle = '#141316';
            t.fillRect(x + 2, y + 2, C - 4, C - 4);
            t.fillStyle = '#1b191d';
            t.fillRect(x, y + 12, C, 2);
            t.fillStyle = '#2b2520';
            if (rocky(c - 1, r)) t.fillRect(x, y, 4, C);
            if (rocky(c + 1, r)) t.fillRect(x + C - 4, y, 4, C);
            if (rocky(c, r - 1)) {
              t.fillRect(x, y, C, 4);
              if (hash(c * 3, r * 5) < 0.4) lamps.push({ x: x + C / 2, y: y + 6, f: hash(c, r * 9) });
            }
            if (rocky(c, r + 1)) {
              t.fillStyle = '#25201d';
              t.fillRect(x, y + C - 4, C, 4);
            }
            // Shadow cast by the rock above into the tunnel
            if (rocky(c, r - 1)) {
              const gr = t.createLinearGradient(0, y + 4, 0, y + 16);
              gr.addColorStop(0, 'rgba(0,0,0,0.45)');
              gr.addColorStop(1, 'rgba(0,0,0,0)');
              t.fillStyle = gr;
              t.fillRect(x, y + 4, C, 12);
            }
            tunnelGrime(t, x, y, c, r, rocky, B.kAt(F, c + 1, r));
          }
        }
      }
      // Edges of the rock: lit lips, smog-red cliff face, shadows underneath
      for (let r = 0; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          if (F.kind[B.idx(c, r)] !== STONE) continue;
          const x = c * C;
          const y = r * C;
          const up = B.kAt(F, c, r - 1);
          if (up === AIR) {
            t.fillStyle = '#54433a';
            t.fillRect(x, y, C, 4);
            t.fillStyle = '#3a2e28';
            for (let k = 0; k < 3; k++) {
              const a = hash(c * 41 + k, r);
              if (a < 0.45) t.fillRect(x + a * 2 * (C - 2), y - 3 - a * 8, 1.5, 3 + a * 8);
            }
          } else if (up === VOID || up === OPEN) {
            t.fillStyle = up === VOID ? '#5a3a30' : '#3a302a';
            t.fillRect(x, y, C, 2);
            if (up === OPEN) {
              // Damp seeping down out of the tunnel floor above.
              for (let k = 0; k < 2; k++) {
                const a = hash(c * 17 + k, r * 5 + 3);
                if (a > 0.5) continue;
                const len = 10 + hash(c + k * 7, r * 3) * 26;
                const gr = t.createLinearGradient(0, y + 2, 0, y + 2 + len);
                gr.addColorStop(0, 'rgba(10,8,8,0.4)');
                gr.addColorStop(1, 'rgba(10,8,8,0)');
                t.fillStyle = gr;
                t.fillRect(x + 4 + a * 2 * (C - 10), y + 2, 2 + a * 3, len);
              }
            }
          }
          if (B.kAt(F, c, r + 1) === OPEN && hash(c * 3, (r + 1) * 5) < 0.4) {
            // Soot above a work lamp.
            const gr = t.createRadialGradient(x + C / 2, y + C, 0, x + C / 2, y + C, 22);
            gr.addColorStop(0, 'rgba(0,0,0,0.4)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            t.fillStyle = gr;
            t.fillRect(x, y + C - 22, C, 22);
          }
          if (!rocky(c, r + 1)) {
            t.fillStyle = 'rgba(0,0,0,0.5)';
            t.fillRect(x, y + C - 3, C, 3);
          }
          const out = B.kAt(F, c + 1, r);
          if (out === VOID || out === AIR) {
            t.fillStyle = '#5c3129';
            t.fillRect(x + C - 3, y, 3, C);
            t.fillStyle = 'rgba(255,90,60,0.08)';
            t.fillRect(x + C - 10, y, 7, C);
            // Rust and soot run down the cliff face.
            const a = hash(c * 7 + 5, r * 3 + 1);
            if (a < 0.45) {
              t.fillStyle = a < 0.2 ? 'rgba(140,58,24,0.28)' : 'rgba(0,0,0,0.28)';
              t.fillRect(x + C - 6 - a * 10, y, 1.5 + a * 4, C);
            }
          } else if (out === OPEN) {
            t.fillStyle = 'rgba(0,0,0,0.35)';
            t.fillRect(x + C - 3, y, 3, C);
          }
          if (B.kAt(F, c - 1, r) === OPEN) {
            t.fillStyle = 'rgba(255,220,190,0.06)';
            t.fillRect(x, y, 2, C);
          }
        }
      }
      return { cv, lamps, ver: F.ver };
    }

    // Grime laid over every room: rust weeping from rivet lines, soot blooms and scratches. One pattern fill a room.
    let grimePat = null;
    function makeGrime() {
      const S = 160;
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const t = c.getContext('2d');
      let seed = 4242;
      const rnd = () => {
        seed = (seed * 1103515245 + 12345) >>> 0;
        return seed / 4294967296;
      };
      for (let k = 0; k < 18; k++) {
        const x = rnd() * S;
        const y = rnd() * S;
        const len = 10 + rnd() * 40;
        const gr = t.createLinearGradient(0, y, 0, y + len);
        const col = rnd() < 0.55 ? '130,58,26' : '8,6,6';
        gr.addColorStop(0, `rgba(${col},${0.25 + rnd() * 0.25})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        t.fillStyle = gr;
        t.fillRect(x, y, 1 + rnd() * 2.5, len);
      }
      for (let k = 0; k < 9; k++) {
        const x = rnd() * S;
        const y = rnd() * S;
        const r = 8 + rnd() * 22;
        const gr = t.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(0,0,0,${0.12 + rnd() * 0.18})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        t.fillStyle = gr;
        t.fillRect(x - r, y - r, r * 2, r * 2);
      }
      t.strokeStyle = 'rgba(255,240,220,0.06)';
      t.lineWidth = 0.8;
      for (let k = 0; k < 26; k++) {
        const x = rnd() * S;
        const y = rnd() * S;
        const a = (rnd() - 0.5) * 0.8;
        const l = 3 + rnd() * 9;
        t.beginPath();
        t.moveTo(x, y);
        t.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        t.stroke();
      }
      grimePat = g.createPattern(c, 'repeat');
    }
    // A blast mark: a dark scorched splash with rays, left where a shell lands.
    let scorchSprite = null;
    function makeScorch() {
      const c = document.createElement('canvas');
      c.width = c.height = 96;
      const t = c.getContext('2d');
      const gr = t.createRadialGradient(48, 48, 2, 48, 48, 46);
      gr.addColorStop(0, 'rgba(6,4,4,0.7)');
      gr.addColorStop(0.45, 'rgba(10,7,6,0.4)');
      gr.addColorStop(1, 'rgba(10,7,6,0)');
      t.fillStyle = gr;
      t.fillRect(0, 0, 96, 96);
      t.strokeStyle = 'rgba(6,4,4,0.5)';
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2 + Math.sin(k * 7.3) * 0.3;
        const l = 26 + Math.abs(Math.sin(k * 3.1)) * 18;
        t.lineWidth = 1 + Math.abs(Math.sin(k * 5.7)) * 2;
        t.beginPath();
        t.moveTo(48 + Math.cos(a) * 12, 48 + Math.sin(a) * 12);
        t.lineTo(48 + Math.cos(a) * l, 48 + Math.sin(a) * l);
        t.stroke();
      }
      scorchSprite = c;
    }
    // Scorch marks are painted into a layer per hold, the size of its baked rock, and cut to that rock's shape, so a mark on the
    // cliff edge never hangs out over the drop. The layer fades a little every few seconds.
    const decalLayers = [null, null];
    let decalFade = 0;
    function scorch(side, x, y, r) {
      fx.decals.push({ x, y, r, life: 0.9, max: 0.9 });
      if (fx.decals.length > 60) fx.decals.shift();
      const bk = bakes[side];
      if (!bk) return;
      let L = decalLayers[side];
      if (!L) {
        const cv = document.createElement('canvas');
        cv.width = GW * C;
        cv.height = GH * C;
        L = decalLayers[side] = { cv, t: cv.getContext('2d') };
      }
      const lx = side === 0 ? x : WORLD_W - x;
      const t = L.t;
      t.globalAlpha = 0.5;
      t.drawImage(scorchSprite, lx - r, y - r, r * 2, r * 2);
      t.globalAlpha = 1;
      t.save();
      t.beginPath();
      t.rect(lx - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
      t.clip();
      t.globalCompositeOperation = 'destination-in';
      t.drawImage(bk.cv, bk.ox || 0, bk.oy || 0);
      t.restore();
    }
    /** After a rebake, cut the marks to the hold's new shape. */
    function trimDecals(side) {
      const L = decalLayers[side];
      if (!L || !bakes[side]) return;
      L.t.globalCompositeOperation = 'destination-in';
      L.t.drawImage(bakes[side].cv, bakes[side].ox || 0, bakes[side].oy || 0);
      L.t.globalCompositeOperation = 'source-over';
    }
    function fadeDecals(dt) {
      decalFade += dt;
      if (decalFade < 4) return;
      decalFade = 0;
      for (const L of decalLayers) {
        if (!L) continue;
        L.t.globalCompositeOperation = 'destination-out';
        L.t.fillStyle = 'rgba(0,0,0,0.06)';
        L.t.fillRect(0, 0, L.cv.width, L.cv.height);
        L.t.globalCompositeOperation = 'source-over';
      }
    }
    /** Fresh blast marks still glow for a moment. */
    function drawDecals() {
      for (const d of fx.decals) {
        if (d.x + d.r < cull.x0 || d.x - d.r > cull.x1 || d.y + d.r < cull.y0 || d.y - d.r > cull.y1) continue;
        glow(g, d.x, d.y, d.r * 0.5, '#ff5a1a', (d.life / d.max) * 0.5);
      }
    }

    let hatch = null;
    function makeHatch() {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const t = c.getContext('2d');
      t.strokeStyle = 'rgba(255,200,60,0.55)';
      t.lineWidth = 3;
      t.beginPath();
      for (let k = -16; k < 32; k += 8) {
        t.moveTo(k, 16);
        t.lineTo(k + 16, 0);
      }
      t.stroke();
      hatch = g.createPattern(c, 'repeat');
    }

    // ================================================================ backdrop: far walls, fog, ash
    const far = (() => {
      let seed = 90210;
      const rnd = () => {
        seed = (seed * 1103515245 + 12345) >>> 0;
        return seed / 4294967296;
      };
      const mid = WORLD_W / 2;
      const layers = [
        { p: 0.2, zk: 0.6, col: '#1a1214', edge: 330, top: GROUND_Y - 150, light: '#ff8f4a' },
        { p: 0.45, zk: 0.8, col: '#120c0f', edge: 700, top: GROUND_Y - 80, light: '#ff5a4a' },
      ];
      for (const L of layers) {
        const path = new Path2D();
        const lights = [];
        for (const dir of [-1, 1]) {
          const edgeX = mid + dir * L.edge;
          const outerX = mid + dir * 7000;
          path.moveTo(outerX, BOTTOM_Y + 4000);
          let x = outerX;
          const pts = [];
          while (dir < 0 ? x < edgeX : x > edgeX) {
            const tower = rnd() < 0.18;
            const hgt = tower ? 40 + rnd() * 200 : rnd() * 24;
            const wdt = tower ? 30 + rnd() * 70 : 40 + rnd() * 120;
            pts.push([x, L.top - hgt]);
            x += -dir * wdt;
            if (dir < 0 ? x > edgeX : x < edgeX) x = edgeX;
            pts.push([x, L.top - hgt]);
            if (tower && rnd() < 0.6) lights.push({ x: x + dir * wdt * 0.5, y: L.top - hgt - 4, blink: true, r: rnd() });
          }
          for (const [px, py] of pts) path.lineTo(px, py);
          for (let y = L.top; y < BOTTOM_Y + 4000; y += 70) {
            const jag = (rnd() - 0.5) * 60 + (y > L.top + 600 ? -dir * (y - L.top - 600) * 0.04 : 0);
            path.lineTo(edgeX + jag, y);
            if (y < L.top + 1100 && rnd() < 0.55) lights.push({ x: edgeX + jag - dir * (20 + rnd() * 260), y: y + rnd() * 60, blink: rnd() < 0.15, r: rnd() });
          }
          path.closePath();
        }
        L.path = path;
        L.lights = lights;
      }
      // A broken bridge in the middle distance, and its hanging cables
      const bridge = new Path2D();
      const L2 = layers[1];
      const by = L2.top + 150;
      bridge.rect(mid - L2.edge - 40, by, 260, 14);
      bridge.rect(mid + L2.edge - 170, by + 6, 210, 14);
      L2.bridge = { path: bridge, by, x1: mid - L2.edge + 220, x2: mid + L2.edge - 170 };
      return { layers, mid };
    })();
    const fogs = Array.from({ length: 16 }, (_, k) => ({
      x: (k / 16) * WORLD_W + Math.random() * 200,
      y: GROUND_Y + 80 + Math.random() * (BOTTOM_Y - GROUND_Y + 300),
      r: 160 + Math.random() * 220,
      v: 6 + Math.random() * 12,
      a: 0.04 + Math.random() * 0.07,
    }));
    let fogSprite = null;
    function makeFogSprite() {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const t = c.getContext('2d');
      const gr = t.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(160,120,115,1)');
      gr.addColorStop(1, 'rgba(160,120,115,0)');
      t.fillStyle = gr;
      t.fillRect(0, 0, 128, 128);
      fogSprite = c;
    }
    const ash = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.2 + Math.random() * 0.8, s: 1 + Math.random() * 1.6, a: 0.12 + Math.random() * 0.25, ember: Math.random() < 0.12 }));

    // ================================================================ effects
    function spark(x, y, n, color, speedK = 1) {
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const sp = (60 + Math.random() * 220) * speedK;
        fx.parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0.3 + Math.random() * 0.5, max: 0.8, color });
      }
    }
    function smoke(x, y, n, size = 1, color = '60,54,54') {
      for (let k = 0; k < n; k++) fx.parts.push({ kind: 'smoke', x: x + (Math.random() - 0.5) * 12 * size, y: y + (Math.random() - 0.5) * 12 * size, vx: (Math.random() - 0.5) * 20, vy: -10 - Math.random() * 20, life: 1 + Math.random() * 1.4, max: 2.4, size: (8 + Math.random() * 12) * size, color });
    }
    function debris(x, y, n, color, speedK = 1) {
      for (let k = 0; k < n; k++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
        const sp = (60 + Math.random() * 180) * speedK;
        fx.parts.push({ kind: 'debris', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 2.5 + Math.random() * 1.5, max: 4, size: 2 + Math.random() * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, color });
      }
    }
    function flash(x, y, size, color) {
      fx.parts.push({ kind: 'flash', x, y, life: 0.22, max: 0.22, size, color });
    }
    function explode(x, y, k = 1) {
      flash(x, y, 50 * k, '#ffb35a');
      flash(x, y, 13 * k, '#ffe2b8');
      fx.parts.push({ kind: 'ring', x, y, life: 0.3, max: 0.3, size: 70 * k, color: '#ffd8a0', a: 0.45 });
      spark(x, y, Math.round(14 * k), '#ffd27a', k * 1.15);
      smoke(x, y, Math.round(5 * k), k);
      smoke(x, y - 6, Math.max(1, Math.round(2 * k)), k * 1.5, '28,24,24');
      debris(x, y, Math.round(5 * k), '#3a332e', k);
      // Hot shards that glow as they fly and cool as they fall.
      const n = Math.round(3 * k);
      debris(x, y, n, '#5a3a2a', k * 1.1);
      for (let i = fx.parts.length - n; i < fx.parts.length; i++) if (i >= 0) fx.parts[i].hot = fx.parts[i].life; // glows for its first 0.7 s
    }
    function floater(x, y, text, color = '#e8eef5') {
      // "+8 ore" labels that pile up in the same spot (fast speed, busy hauling) merge into one total.
      const m = /^([+−-])(\d+) (.+)$/.exec(text);
      // Rooms finishing together (fast speed, a big queue clearing) become one "3 rooms ready" label.
      if (/ ready$/.test(text)) {
        for (const f of fx.floaters) {
          if (!f.ready || f.life < 0.5 || Math.abs(f.x - x) > 520 || Math.abs(f.y - y) > 260) continue;
          f.ready++;
          f.text = `${f.ready} rooms ready`;
          f.life = f.max;
          return;
        }
        fx.floaters.push({ x, y, text, color, life: 1.8, max: 1.8, merge: null, ready: 1 });
        return;
      }
      if (m) {
        for (const f of fx.floaters) {
          if (!f.merge || f.merge.unit !== m[3] || f.merge.sign !== m[1] || f.life < 0.5 || Math.abs(f.x - x) > 70 || Math.abs(f.y - y) > 50) continue;
          f.merge.n += Number(m[2]);
          f.text = `${m[1]}${f.merge.n} ${m[3]}`;
          f.life = f.max;
          return;
        }
      }
      fx.floaters.push({ x, y, text, color, life: 1.8, max: 1.8, merge: m ? { sign: m[1], n: Number(m[2]), unit: m[3] } : null });
    }
    const seen2 = (x, y) => x > cull.x0 - 200 && x < cull.x1 + 200 && y > cull.y0 - 200 && y < cull.y1 + 200;
    function capParts() {
      if (fx.parts.length > 900) fx.parts.splice(0, fx.parts.length - 900);
    }
    function updateFx(dt, rdt) {
      for (let i = fx.parts.length - 1; i >= 0; i--) {
        const p = fx.parts[i];
        p.life -= dt;
        if (p.life <= 0) {
          fx.parts.splice(i, 1);
          continue;
        }
        if (p.kind === 'spark' || p.kind === 'debris') {
          p.vy += 300 * dt;
          p.vx *= 1 - 0.6 * dt;
        } else if (p.kind === 'smoke') {
          p.size += 10 * dt;
          p.vx *= 1 - 0.5 * dt;
        } else if (p.kind === 'flame') {
          p.size *= 1 - 0.6 * dt;
        }
        if (p.rot != null) p.rot += p.vr * dt;
        p.x += (p.vx || 0) * dt;
        p.y += (p.vy || 0) * dt;
      }
      for (let i = fx.floaters.length - 1; i >= 0; i--) {
        const f = fx.floaters[i];
        f.life -= rdt;
        if (f.life <= 0) fx.floaters.splice(i, 1);
      }
      for (let i = fx.tracers.length - 1; i >= 0; i--) {
        fx.tracers[i].life -= dt;
        if (fx.tracers[i].life <= 0) fx.tracers.splice(i, 1);
      }
      for (let i = fx.decals.length - 1; i >= 0; i--) {
        const d = fx.decals[i];
        d.life -= dt;
        if (d.life <= 0) fx.decals.splice(i, 1);
      }
      fadeDecals(dt);
      for (const f of fogs) {
        f.x += f.v * rdt;
        if (f.x - f.r * 1.6 > WORLD_W + 400) f.x = -400 - f.r;
      }
      for (const a of ash) {
        a.y += (a.ember ? -0.02 : 0.012) * a.v * rdt;
        a.x += 0.006 * a.v * rdt + Math.sin(a.y * 9 + a.v * 7) * 0.0004;
        if (a.y > 1.02) a.y -= 1.04;
        if (a.y < -0.02) a.y += 1.04;
        if (a.x > 1.02) a.x -= 1.04;
      }
      if (M && dt > 0) {
        // Missile exhaust and dust where the crews dig
        for (const p of M.shots) if (p.kind === 'missile' && Math.random() < 0.8) smoke(p.x, p.y, 1, 0.45, '120,110,110');
        // A burning room throws flames and smoke
        for (const F of M.sides) {
          for (const room of F.rooms) {
            if (!(room.burn > 0)) continue;
            const rc = B.roomRect(F, room);
            if (!seen(rc.x, rc.y, rc.w, rc.h)) continue;
            if (Math.random() < dt * 9) fx.parts.push({ kind: 'flame', x: rc.x + Math.random() * rc.w, y: rc.y + rc.h * (0.4 + Math.random() * 0.6), vx: (Math.random() - 0.5) * 16, vy: -30 - Math.random() * 40, life: 0.5 + Math.random() * 0.5, max: 1, size: 4 + Math.random() * 5 });
            if (Math.random() < dt * 3) smoke(rc.x + Math.random() * rc.w, rc.y + 4, 1, 0.8, '50,44,42');
          }
          for (const room of F.rooms) {
            if (room.build > 0 || !(room.hp < ROOMS[room.type].hp * 0.45) || room.burn > 0) continue;
            if (Math.random() > dt * 1.5) continue;
            const rc = B.roomRect(F, room);
            if (!seen(rc.x, rc.y, rc.w, rc.h)) continue;
            spark(rc.x + Math.random() * rc.w, rc.y + Math.random() * rc.h * 0.6, 3, '#ffcf6a', 0.5);
            if (Math.random() < 0.5) smoke(rc.x + Math.random() * rc.w, rc.y + 4, 1, 0.6, '40,36,36');
          }
        }
        for (const F of M.sides) {
          let n = F.diggers;
          for (const i of F.marks) {
            if (!n) break;
            if (!F.mark[i] || F.kind[i] !== STONE || !diggable(F, i)) continue;
            n--;
            if (Math.random() < dt * 4) {
              const c = i % GW;
              const r = (i / GW) | 0;
              const x = B.cellX(F, c) + C / 2;
              smoke(x + (Math.random() - 0.5) * 20, r * C + C - 6, 1, 0.5, '90,78,66');
              if (Math.random() < 0.5) spark(x, r * C + C / 2, 2, '#ffcf6a', 0.4);
            }
          }
        }
      }
      capParts();
      if (shake > 0) shake = Math.max(0, shake - rdt * 2.5);
      if (M && M.ev && M.ev.phase === 'quake') shake = Math.max(shake, 0.5);
    }

    // ================================================================ moving parts
    function aimAngle(F, room) {
      const s = ROOMS[room.type];
      if (!room.aimX && !room.aimY) return -0.3;
      if (s.shot === 'missile') return -0.8;
      const m = B.muzzle(F, room);
      let dx = room.aimX - m.x;
      let dy = room.aimY - m.y;
      if (s.speed) {
        const T = Math.hypot(dx, dy) / s.speed;
        dx /= T;
        dy = dy / T - 0.5 * B.GRAV * T;
      }
      const lx = F.side === 0 ? dx : -dx;
      return clamp(Math.atan2(dy, lx), -1.35, 0.95);
    }
    function hookOf(F, room) {
      const tipX = (room.c + room.w) * C + 22;
      const tipY = room.r * C - 4;
      if (room.build > 0) return { tipX, tipY, x: tipX, y: tipY + 12 };
      if (room.snag) {
        const gl = M.wreck.find((q) => q.id === room.snag);
        const k = clamp(room.snagT / (room.snagDur || B.SNAG_TIME), 0, 1);
        if (gl) {
          const gx = F.side === 0 ? gl.x : WORLD_W - gl.x;
          const out = k < 0.5 ? k * 2 : 2 - k * 2;
          const e = out * out * (3 - 2 * out);
          return { tipX, tipY, x: lerp(tipX, gx, e), y: lerp(tipY + 12, gl.y, e), carrying: k > 0.5 };
        }
      }
      // Idle: the hook hangs and sways a little.
      return { tipX, tipY, x: tipX + Math.sin(M.time * 0.9 + room.id) * 5, y: tipY + 30 + Math.sin(M.time * 0.7 + room.id) * 4 };
    }
    let frameDt = 0;
    // The weather: in the opening ceasefire and in a lull it covers the whole world but your own dug-out hold, fading in over the
    // warning and out over 2 s.
    let wxVis = 0;
    let wxKind = '';
    let wxWarnLen = 20;
    const WX_X0 = WORLD_W - GW * C - 12; // where their hold begins, with a little air in front of the cliff face
    let wxLayer = null; // the weather is drawn here at the canvas's size, your hold cut out of it, then laid over the canvas
    let wxL = null;
    let wxEdge = null; // the ion glimpse's soft edge in front of their cliff, a gradient of wxL's (world coordinates, so it is made once)
    let wxMask = null; // where the weather lifts off your hold: your dug cells and rooms, then a wide smooth fade into the rock
    let wxMaskKey = '';
    let wxWisps = []; // anchors in the fade band, where soft puffs of weather drift
    let wxVeinMask = null; // your own ore and crystal veins, which show through the weather
    let wxSil = null; // their hold's dark shape for a gale: blurred, drawn once per change
    let wxSilKey = '';
    let wxNoise = null; // the cloud texture's values, made once
    const wxClouds = {}; // per kind: the light and dark cloud canvases
    const wxPuffs = {}; // per kind: a soft tinted puff
    let wxStreak = null;
    let wxNoClouds = false; // ?debug: a test can switch the clouds, wisps and gale streaks off to measure against the plain weather colour
    let wxDisc = null;
    let wxTopMask = null; // your clifftop, feathered at its ends and above and below: where the weather thins
    let wxClock = null; // ?debug: a fixed time for the weather's animation, so a test can catch a lightning flash
    const wxNow = () => (wxClock != null ? wxClock : performance.now() / 1000);
    let lastCondToast = -99; // a stun or fire toast at most every few seconds, so a busy fight does not bury the others
    /** A projector's field on the canvas: a dome that fills with charge, flares when struck, and shows a broken ring while it is down. */
    function drawField(F, room, sh, cx, cy, R) {
      const k = clamp(room.shield / sh.cap, 0, 1);
      const flare = clamp(1 - (M.time - (room.shHit != null ? room.shHit : -9)) / 0.4, 0, 1);
      g.save();
      if (room.shield > 0) {
        const grad = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
        grad.addColorStop(0, hexA('#6fd8ff', 0.02 + 0.03 * k));
        grad.addColorStop(0.8, hexA('#6fd8ff', 0.05 + 0.1 * k + 0.25 * flare));
        grad.addColorStop(1, hexA('#bff4ff', 0.18 + 0.3 * k + 0.4 * flare));
        g.fillStyle = grad;
        circle(g, cx, cy, R);
        g.fill();
        g.strokeStyle = hexA('#bff4ff', 0.35 + 0.35 * k + 0.3 * flare);
        g.lineWidth = 1.5 + 2 * flare;
        g.setLineDash([14, 7]);
        g.lineDashOffset = -M.time * 12;
        circle(g, cx, cy, R);
        g.stroke();
      } else if (room.built && (room.shDown > 0 || room.stun > 0 || room.eff <= 0)) {
        // spent, stopped or unpowered: a few dying arcs, not a field
        const seed = Math.floor(M.time * 6);
        g.strokeStyle = hexA('#6fd8ff', 0.18 + 0.2 * hash(seed, room.id));
        g.lineWidth = 1.5;
        g.setLineDash([6, 18]);
        g.lineDashOffset = -hash(seed, room.id + 5) * 40;
        circle(g, cx, cy, R);
        g.stroke();
      } else {
        // charging from nothing: a thin ring that grows
        g.strokeStyle = hexA('#6fd8ff', 0.2);
        g.lineWidth = 1;
        g.setLineDash([3, 9]);
        circle(g, cx, cy, R);
        g.stroke();
      }
      g.restore();
    }
    function drawRoom(F, room) {
      const s = ROOMS[room.type];
      const x = room.c * C;
      const y = room.r * C;
      const w = room.w * C;
      const hh = room.h * C;
      const building = room.build > 0;
      const lit = building ? 0 : room.eff > 0 ? 0.35 + 0.65 * room.eff : 0.1;
      let want = -0.3;
      if (s.cat === 'weapons') want = aimAngle(F, room);
      else if (s.intercept) {
        if (room._ft != null && M.time - room._ft < 3) {
          const m = B.muzzle(F, room);
          const dx = room._fx - m.x;
          want = clamp(Math.atan2(room._fy - m.y, F.side === 0 ? dx : -dx), -1.45, 0.9);
        } else want = -0.9;
      }
      else if (s.sentry) {
        // it swings across the hold while idle, and holds its barrel on the last raider it hit for a moment
        if (room._ft != null && M.time - room._ft < 0.7) want = Math.atan2(room._fy - (room.r + room.h / 2) * C, room._fx - (room.c + room.w / 2) * C);
        else want = -0.3 + Math.sin(M.time * 0.7 + room.id) * 0.5;
      }
      if (room._ang == null) room._ang = want;
      room._ang += (want - room._ang) * Math.min(1, frameDt * 5);
      const o = {
        t: M.time,
        lit,
        ang: room._ang,
        recoil: clamp(1 - (M.time - (room.fired != null ? room.fired : -9)) / 0.3, 0, 1),
        charge: s.reload ? clamp(room.timer / s.reload, 0, 1) : s.shield ? clamp(room.shield / s.shield.cap, 0, 1) : s.battery ? clamp(room.charge / s.battery.cap, 0, 1) : 0,
        loaded: s.shot === 'missile' && room.timer >= s.reload - 0.01,
        hook: room.type === 'grapple' ? hookOf(F, room) : null,
        mend: room.mend > 0 ? 1 : 0,
        feed: room.feed > 0 ? 1 : 0,
        ping: ROOMS[room.type].sensor && room.eff > 0 && M.ev && ((M.ev.phase === 'warn' && M.ev.told[F.side]) || M.ev.phase === 'quake') ? 1 : 0,
      };
      if (building) g.globalAlpha = 0.4;
      art(g, room.type, x, y, w, hh, o);
      g.globalAlpha = 1;
      if (!building) {
        if (relief) relief.roomShade(g, x, y, w, hh, lit);
        // No dirt over a sensor's alarm: a warning has to stay easy to see.
        if (!o.ping) {
          g.globalAlpha = 0.5;
          g.fillStyle = grimePat;
          g.fillRect(x + 1, y + 1, w - 2, hh - 2);
          g.globalAlpha = 1;
        }
        // Battle damage: soot builds up and the worst-hit rooms glow through their cracks.
        const dmg = 1 - clamp(room.hp / s.hp, 0, 1);
        if (dmg > 0.25) {
          g.fillStyle = `rgba(8,6,6,${Math.min(0.45, (dmg - 0.25) * 0.6)})`;
          g.fillRect(x + 1, y + 1, w - 2, hh - 2);
          if (dmg > 0.55) {
            g.strokeStyle = `rgba(255,110,40,${0.35 + 0.25 * Math.sin(M.time * 6 + room.id)})`;
            g.lineWidth = 1.2;
            g.beginPath();
            for (let k = 0; k < 2; k++) {
              const sx = x + w * (0.2 + 0.6 * hash(room.id, k));
              g.moveTo(sx, y + 3);
              g.lineTo(sx + (hash(room.id * 3, k) - 0.5) * 12, y + hh * 0.45);
              g.lineTo(sx + (hash(room.id * 7, k) - 0.5) * 16, y + hh - 3);
            }
            g.stroke();
          }
        }
      }
      if (!building && lit < 1) {
        g.fillStyle = `rgba(0,0,0,${(1 - lit) * 0.4})`;
        g.fillRect(x, y, w, hh);
      }
      if (building) {
        g.strokeStyle = 'rgba(255,190,70,0.7)';
        g.lineWidth = 1.5;
        g.strokeRect(x + 2, y + 2, w - 4, hh - 4);
        g.beginPath();
        for (let k = 0; k < w + hh; k += 14) {
          g.moveTo(x + Math.min(k, w), y + Math.max(0, k - w));
          g.lineTo(x + Math.max(0, k - hh), y + Math.min(k, hh));
        }
        g.strokeStyle = 'rgba(255,190,70,0.25)';
        g.stroke();
        const k = 0.5;
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(x + 4, y + hh - 8, w - 8, 4);
        g.fillStyle = '#ffb547';
        g.fillRect(x + 4, y + hh - 8, (w - 8) * k, 4);
      }
      if (M.time - (room.hit != null ? room.hit : -9) < 0.12) {
        g.fillStyle = 'rgba(255,120,80,0.35)';
        g.fillRect(x, y, w, hh);
      }
      if (!building && room.stun > 0) {
        // Stopped by a pulse: dull, with blue-white crackle running through it
        g.fillStyle = 'rgba(16,56,78,0.4)';
        g.fillRect(x, y, w, hh);
        const seed = Math.floor(M.time * 14);
        g.strokeStyle = hexA('#9ff6ff', 0.55 + 0.35 * hash(seed, room.id));
        g.lineWidth = 1.5;
        g.beginPath();
        for (let a = 0; a < 3; a++) {
          g.moveTo(x + hash(seed + a, room.id) * w, y + 2);
          for (let k = 1; k <= 4; k++) g.lineTo(x + hash(seed * 7 + a * 5 + k, room.id) * w, y + (hh * k) / 4);
        }
        g.stroke();
        glow(g, x + w / 2, y + hh / 2, Math.max(w, hh) * 0.6, '#6ff3ff', 0.2);
      }
      if (!building && room.burn > 0) {
        // On fire: tongues of flame along the floor, and a red cast over the room
        g.fillStyle = 'rgba(255,80,20,0.14)';
        g.fillRect(x, y, w, hh);
        const n = Math.max(3, Math.round(w / 14));
        const bw = w / n;
        const flick = Math.floor(M.time * 10);
        for (let k = 0; k < n; k++) {
          const up = (8 + 16 * hash(k + room.id * 3, flick)) * Math.min(1.6, 0.6 + hh / 80);
          const cx = x + (k + 0.5) * bw;
          const base = y + hh - 2;
          const sway = (hash(k * 5 + room.id, flick + 3) - 0.5) * bw * 0.5;
          g.fillStyle = 'rgba(255,110,30,0.85)';
          g.beginPath();
          g.moveTo(cx - bw * 0.42, base);
          g.quadraticCurveTo(cx - bw * 0.3, base - up * 0.55, cx + sway, base - up);
          g.quadraticCurveTo(cx + bw * 0.3, base - up * 0.55, cx + bw * 0.42, base);
          g.closePath();
          g.fill();
          g.fillStyle = 'rgba(255,220,120,0.9)';
          g.beginPath();
          g.moveTo(cx - bw * 0.2, base);
          g.quadraticCurveTo(cx - bw * 0.14, base - up * 0.3, cx + sway * 0.5, base - up * 0.55);
          g.quadraticCurveTo(cx + bw * 0.14, base - up * 0.3, cx + bw * 0.2, base);
          g.closePath();
          g.fill();
        }
        glow(g, x + w / 2, y + hh * 0.7, Math.max(w, hh) * 0.7, '#ff7a2a', 0.25);
      }
    }

    // ================================================================ drawing
    // The sky, sun and far walls only change when the camera moves, so once it has sat still for a few frames
    // they are drawn once into an offscreen picture and blitted. Only the blinking lights stay live.
    // What the camera sees, in world units and (per fortress, in its own mirrored frame) in cells. The draw loops skip
    // everything outside it: a late-game hold has hundreds of rooms, beams and crew, and the screen shows a slice.
    let cull = { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 };
    let frameNo = 0;
    const drawnAt = DEBUG ? new Map() : null; // debug: which rooms the last frame drew (a test reads it through __brinkhold.drawn)
    let fv = { x0: -1e9, x1: 1e9, y0: -1e9, y1: 1e9, c0: 0, c1: GW - 1, r0: 0, r1: GH - 1 };
    const seen = (x, y, w, h, m = 80) => x + w + m >= fv.x0 && x - m <= fv.x1 && y + h + m >= fv.y0 && y - m <= fv.y1;
    let bdCache = null;
    let bdKey = '';
    let bdStill = 0;
    function drawBackdropStatic(t) {
      const Y = (wy) => (wy - cam.y) * cam.z + ch / 2;
      const y0 = Y(-1200);
      const y1 = Y(BOTTOM_Y + 600);
      const f = (wy) => clamp((wy + 1200) / (BOTTOM_Y + 1800), 0, 1);
      const gr = t.createLinearGradient(0, y0, 0, Math.max(y0 + 1, y1));
      gr.addColorStop(0, '#050408');
      gr.addColorStop(f(-300), '#120a0f');
      gr.addColorStop(f(GROUND_Y - 140), '#2c1314');
      gr.addColorStop(f(GROUND_Y + 10), '#47201a');
      gr.addColorStop(f(GROUND_Y + 260), '#1e100f');
      gr.addColorStop(f(BOTTOM_Y - 200), '#0a0709');
      gr.addColorStop(1, '#030204');
      t.fillStyle = gr;
      t.fillRect(0, 0, cw, ch);
      // A sick sun behind the smog
      const sp = 0.06;
      const sx = (WORLD_W * 0.62 - (far.mid + (cam.x - far.mid) * sp)) * cam.z * 0.6 + cw / 2;
      const sy = (-420 - (GROUND_Y + (cam.y - GROUND_Y) * sp)) * cam.z * 0.6 + ch / 2;
      if (relief) relief.sky(t, sx, sy + 60 * cam.z, cam.z, cw, ch, Y(GROUND_Y));
      else glow(t, sx, sy, 260 * cam.z, '#ff5a3a', 0.22);
      if (!relief) {
        t.fillStyle = 'rgba(255,150,120,0.18)';
        circle(t, sx, sy, 34 * cam.z);
        t.fill();
      }
      // Far walls
      for (const L of relief ? far.layers.slice(1) : far.layers) {
        const zl = cam.z * L.zk;
        const lx = far.mid + (cam.x - far.mid) * L.p;
        const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
        t.setTransform(dpr * zl, 0, 0, dpr * zl, dpr * (cw / 2 - lx * zl), dpr * (ch / 2 - ly * zl));
        t.fillStyle = L.col;
        t.fill(L.path);
        if (L.bridge) {
          t.fillStyle = '#1a1316';
          t.fill(L.bridge.path);
          t.strokeStyle = 'rgba(40,30,34,0.9)';
          t.lineWidth = 2;
          t.beginPath();
          t.moveTo(L.bridge.x1, L.bridge.by + 14);
          t.quadraticCurveTo(L.bridge.x1 + 40, L.bridge.by + 220, L.bridge.x1 + 10, L.bridge.by + 420);
          t.moveTo(L.bridge.x2, L.bridge.by + 20);
          t.quadraticCurveTo(L.bridge.x2 - 30, L.bridge.by + 160, L.bridge.x2 - 6, L.bridge.by + 300);
          t.stroke();
        }
        for (const l of L.lights) {
          if (l.blink) continue;
          t.fillStyle = hexA(L.light, 0.35 + l.r * 0.4);
          t.fillRect(l.x - 2, l.y - 2, 4, 4);
        }
      }
      t.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Smog haze over the horizon
      const hy = Y(GROUND_Y);
      const haze = t.createLinearGradient(0, hy - 260 * cam.z, 0, hy + 340 * cam.z);
      haze.addColorStop(0, 'rgba(90,40,34,0)');
      haze.addColorStop(0.45, 'rgba(90,40,34,0.22)');
      haze.addColorStop(1, 'rgba(40,20,20,0)');
      t.fillStyle = haze;
      t.fillRect(0, hy - 260 * cam.z, cw, 600 * cam.z);
    }
    function drawBackdrop() {
      const key = `${cam.x.toFixed(2)}|${cam.y.toFixed(2)}|${cam.z.toFixed(4)}|${cw}|${ch}|${dpr}`;
      if (key !== bdKey) {
        bdKey = key;
        bdStill = 0;
        bdCache = null;
      } else bdStill++;
      if (bdCache) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(bdCache, 0, 0);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else if (bdStill >= 3) {
        // Still for three frames: bake it (this frame's draw goes to the picture, then the picture to the screen).
        bdCache = document.createElement('canvas');
        bdCache.width = canvas.width;
        bdCache.height = canvas.height;
        const t = bdCache.getContext('2d');
        t.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawBackdropStatic(t);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(bdCache, 0, 0);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else drawBackdropStatic(g); // the camera is moving: straight onto the screen as before
      // Blinking lights on the far walls
      const now = performance.now() / 1000;
      if (relief) {
        const L = far.layers[0];
        const zl = cam.z * L.zk;
        const lx = far.mid + (cam.x - far.mid) * L.p;
        const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
        g.setTransform(dpr * zl, 0, 0, dpr * zl, dpr * (cw / 2 - lx * zl), dpr * (ch / 2 - ly * zl));
        relief.farWar(g, L, far.mid, now, glow);
        // The nearer, darker walls stand in front of it.
        const L2 = far.layers[1];
        const z2 = cam.z * L2.zk;
        const x2 = far.mid + (cam.x - far.mid) * L2.p;
        const y2 = GROUND_Y + (cam.y - GROUND_Y) * L2.p;
        g.setTransform(dpr * z2, 0, 0, dpr * z2, dpr * (cw / 2 - x2 * z2), dpr * (ch / 2 - y2 * z2));
        g.fillStyle = L2.col;
        g.fill(L2.path);
        for (const l of L2.lights) {
          g.fillStyle = hexA(L2.light, 0.35 + l.r * 0.4);
          g.fillRect(l.x - 2, l.y - 2, 4, 4);
        }
      }
      for (const L of relief ? [] : far.layers) {
        let setup = false;
        for (const l of L.lights) {
          if (!l.blink) continue;
          if (!(Math.sin(now * (1.5 + l.r * 2) + l.r * 20) > 0.3)) continue;
          if (!setup) {
            const zl = cam.z * L.zk;
            const lx = far.mid + (cam.x - far.mid) * L.p;
            const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
            g.setTransform(dpr * zl, 0, 0, dpr * zl, dpr * (cw / 2 - lx * zl), dpr * (ch / 2 - ly * zl));
            setup = true;
          }
          g.fillStyle = hexA(L.light, 0.35 + l.r * 0.4);
          g.fillRect(l.x - 2, l.y - 2, 4, 4);
          glow(g, l.x, l.y, 16, '#ff3b3b', 0.5);
        }
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function worldTransform() {
      const jx = shake ? (Math.random() - 0.5) * shake * 8 : 0;
      const jy = shake ? (Math.random() - 0.5) * shake * 8 : 0;
      g.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * (cw / 2 - cam.x * cam.z + jx), dpr * (ch / 2 - cam.y * cam.z + jy));
    }
    function drawFog(front) {
      const vx0 = cam.x - cw / 2 / cam.z - 80;
      const vx1 = cam.x + cw / 2 / cam.z + 80;
      const vy0 = cam.y - ch / 2 / cam.z - 80;
      const vy1 = cam.y + ch / 2 / cam.z + 80;
      for (let k = 0; k < fogs.length; k++) {
        if ((k % 3 === 0) !== front) continue;
        const f = fogs[k];
        if (f.x + f.r * 1.6 < vx0 || f.x - f.r * 1.6 > vx1 || f.y + f.r * 0.5 < vy0 || f.y - f.r * 0.5 > vy1) continue;
        g.globalAlpha = f.a * (front ? 0.7 : 1);
        g.drawImage(fogSprite, f.x - f.r * 1.6, f.y - f.r * 0.5, f.r * 3.2, f.r);
      }
      g.globalAlpha = 1;
    }
    /** What the camera sees, in the fortress's own frame (mirrored on x for the far side). */
    function viewOf(F) {
      const lx0 = F.side === 1 ? WORLD_W - cull.x1 : cull.x0;
      const lx1 = F.side === 1 ? WORLD_W - cull.x0 : cull.x1;
      return {
        x0: lx0,
        x1: lx1,
        y0: cull.y0,
        y1: cull.y1,
        c0: clamp(Math.floor(lx0 / C) - 1, 0, GW - 1),
        c1: clamp(Math.floor(lx1 / C) + 1, 0, GW - 1),
        r0: clamp(Math.floor(cull.y0 / C) - 1, 0, GH - 1),
        r1: clamp(Math.floor(cull.y1 / C) + 1, 0, GH - 1),
      };
    }
    /**
     * Is any of this room in view? A grapple arm on a hook also counts when only the hook is: the cable and hook are
     * drawn with the arm, and the hook reaches up to CLICK_REACH away. hookOf and fv are both in the fortress's frame.
     */
    function roomSeen(F, room) {
      if (seen(room.c * C, room.r * C, room.w * C, room.h * C, 200)) return true;
      if (room.type !== 'grapple' || !room.snag) return false;
      const hk = hookOf(F, room);
      const x0 = Math.min(room.c * C, hk.x, hk.tipX);
      const x1 = Math.max((room.c + room.w) * C, hk.x, hk.tipX);
      const y0 = Math.min(room.r * C, hk.y, hk.tipY);
      const y1 = Math.max((room.r + room.h) * C, hk.y, hk.tipY);
      return seen(x0, y0, x1 - x0, y1 - y0 + 20, 40);
    }
    function drawFortress(F) {
      g.save();
      if (F.side === 1) g.transform(-1, 0, 0, 1, WORLD_W, 0);
      fv = viewOf(F);
      g.fillStyle = rockPat;
      g.fillRect(-3000, GROUND_Y, 3000, BOTTOM_Y - GROUND_Y + 4000);
      g.fillRect(0, BOTTOM_Y, F.face[ROCK - 1] * C, 4000);
      g.fillStyle = '#54433a';
      g.fillRect(-3000, GROUND_Y, 3000, 4);
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(F.face[ROCK - 1] * C - 3, BOTTOM_Y, 3, 4000);
      let bk = bakes[F.side];
      // The lit rock takes seconds to make, so a hold gets it once it is on screen; until then it has the plain one.
      const lit = relief && (F.side === 0 ? cull.x0 < GW * C : cull.x1 > WORLD_W - GW * C);
      if (!bk || bk.ver !== F.ver || (lit && !bk.update)) {
        if (lit && !(bk && bk.update)) bk = relief.create(F, B, hash);
        bk = bakes[F.side] = bk && bk.update ? bk.update() : bake(F);
        trimDecals(F.side);
      }
      if (bk.update) {
        g.drawImage(bk.cv, bk.ox, bk.oy, bk.w, bk.h);
        // The few brightest flashes light the rock; more than that at once only burns it white.
        const lx = (p) => (F.side === 1 ? WORLD_W - p.x : p.x);
        const near = fx.parts.filter((p) => p.kind === 'flash' && p.size > 16 && lx(p) < GW * C + 160);
        near.sort((a, b) => (b.life / b.max) * b.size - (a.life / a.max) * a.size);
        near.slice(0, 3).forEach((p, k) => WorkGames.relief.flash(g, bk, lx(p), p.y, Math.min(320, p.size * 3.8 + 50), p.color, ((p.life / p.max) * 0.8) / (k + 1)));
      } else g.drawImage(bk.cv, 0, 0);
      if (decalLayers[F.side]) g.drawImage(decalLayers[F.side].cv, 0, 0);
      const now = performance.now() / 1000;
      for (const l of bk.lamps) {
        if (!seen(l.x, l.y, 0, 0, 30)) continue;
        const a = 0.55 + 0.25 * Math.sin(now * 2 + l.f * 30) * (l.f < 0.15 ? 1 : 0.2);
        g.fillStyle = '#ffcf7a';
        g.fillRect(l.x - 2, l.y - 1, 4, 2);
        glow(g, l.x, l.y + 2, 18, '#ffb547', a * 0.6);
      }
      // Damaged rock
      g.strokeStyle = 'rgba(0,0,0,0.65)';
      g.lineWidth = 1.5;
      for (let r = fv.r0; r <= fv.r1; r++) for (let c = fv.c0; c <= fv.c1; c++) {
        const i = r * GW + c;
        if (F.kind[i] !== STONE) continue;
        const max = F.vein[i] ? 70 : 50;
        const dmg = 1 - F.rockHp[i] / max;
        if (dmg < 0.05) continue;
        const n = 1 + Math.floor(dmg * 4);
        g.beginPath();
        for (let k = 0; k < n; k++) {
          const a = hash(c * 7 + k, r * 3);
          const b = hash(c + k * 5, r * 17);
          const x = c * C + 6 + a * (C - 12);
          const y = r * C + 6 + b * (C - 12);
          g.moveTo(x, y);
          g.lineTo(x + (b - 0.5) * 22, y + (a - 0.5) * 22);
          g.lineTo(x + (a - 0.3) * 16, y + 10);
        }
        g.stroke();
      }
      drawStructure(F);
      if (F.side === 0) {
        // Marked rock and how far the digging has got
        g.fillStyle = hatch;
        for (const i of F.marks) {
          if (!F.mark[i] || F.kind[i] !== STONE) continue;
          const c = i % GW;
          const r = (i / GW) | 0;
          g.fillRect(c * C, r * C, C, C);
        }
        g.strokeStyle = 'rgba(255,200,60,0.7)';
        g.lineWidth = 1.5;
        for (const i of F.marks) {
          if (!F.mark[i] || F.kind[i] !== STONE) continue;
          const c = i % GW;
          const r = (i / GW) | 0;
          g.strokeRect(c * C + 1, r * C + 1, C - 2, C - 2);
          if (F.digP[i] > 0) {
            g.fillStyle = 'rgba(0,0,0,0.65)';
            g.fillRect(c * C + 5, r * C + C - 9, C - 10, 4);
            g.fillStyle = '#ffcf4a';
            g.fillRect(c * C + 5, r * C + C - 9, (C - 10) * F.digP[i], 4);
            g.fillStyle = hatch;
          }
        }
        // Blueprints
        g.setLineDash([6, 4]);
        for (const p of F.plans) {
          const s = ROOMS[p.type];
          g.globalAlpha = 0.28;
          art(g, p.type, p.c * C, p.r * C, s.w * C, s.h * C, { t: 0, lit: 0.5, ang: -0.3, recoil: 0, charge: 0, loaded: false, hook: null });
          g.globalAlpha = 1;
          g.strokeStyle = p.status === 'waiting' ? '#ffb547' : '#6fd8ff';
          g.lineWidth = 2;
          g.strokeRect(p.c * C + 2, p.r * C + 2, s.w * C - 4, s.h * C - 4);
        }
        g.setLineDash([]);
      }
      for (const room of F.rooms) {
        if (!roomSeen(F, room)) continue;
        drawRoom(F, room);
        if (drawnAt) drawnAt.set(`${F.side}:${room.id}`, frameNo);
      }
      // A beam behind a room shows only its brackets over the room's wall.
      for (const room of F.rooms) {
        if (!seen(room.c * C, room.r * C, room.w * C, room.h * C, 40)) continue;
        for (let y = room.r; y < room.r + room.h; y++) {
          for (let x = room.c; x < room.c + room.w; x++) {
            const i = y * GW + x;
            if (F.fix[i] === BEAM) drawBracket(g, x * C, y * C, F.fixHp[i] / ROOMS.beam.hp);
          }
        }
      }
      if (showStruct && F.side === 0) drawStructView(F);
      drawRopes(F);
      for (const cr of F.crew) if (seen(cr.x * C, cr.y * C, 0, 0, 40)) drawCrew(g, cr, F.side);
      for (const rd of F.raid) if (seen(rd.x * C, rd.y * C, 0, 0, 40)) drawRaider(g, rd);
      // Shield fields: a faint dome over what a projector covers, brighter when it takes a hit, a broken ring while it is down
      for (const room of F.rooms) {
        const sh = ROOMS[room.type].shield;
        if (!sh || !room.built || room.build > 0) continue;
        const cx = (room.c + room.w / 2) * C;
        const cy = (room.r + room.h / 2) * C;
        const R = sh.r * C;
        if (!seen(cx - R, cy - R, R * 2, R * 2, 40)) continue;
        drawField(F, room, sh, cx, cy, R);
      }
      // A selected mesh shows how far it reaches (the cells where a raider digs slowly), and a selected drone bay how far its drones fly
      if (selected && selected.side === F.side) {
        const room = F.byId.get(selected.id);
        const sp = room && room.built && (ROOMS[room.type].mesh || ROOMS[room.type].drone);
        const reach = sp ? (sp.r != null ? sp.r : sp.range) : 0;
        if (reach) {
          const x0 = Math.max(0, room.c - reach) * C;
          const y0 = Math.max(0, room.r - reach) * C;
          const x1 = Math.min(GW, room.c + room.w + reach) * C;
          const y1 = Math.min(GH, room.r + room.h + reach) * C;
          g.save();
          g.fillStyle = hexA(ACCENT[room.type], 0.08);
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
          g.strokeStyle = hexA(ACCENT[room.type], 0.6);
          g.lineWidth = 1.5;
          g.setLineDash([10, 6]);
          g.lineDashOffset = -M.time * 10;
          g.strokeRect(x0, y0, x1 - x0, y1 - y0);
          g.restore();
        }
      }
      // Repair drones: a spark flies from the bay to the room it is mending and back
      for (const room of F.rooms) {
        if (!ROOMS[room.type].drone || !room.built || !room.mend) continue;
        const o = F.byId.get(room.mend);
        if (!o) continue;
        const k = 0.5 - 0.5 * Math.cos(M.time * 1.3 + room.id);
        const x = lerp((room.c + room.w / 2) * C, (o.c + o.w / 2) * C, k);
        const y = lerp((room.r + room.h / 2) * C, (o.r + o.h / 2) * C, k) - Math.sin(k * Math.PI) * 30;
        g.fillStyle = '#e4dcff';
        circle(g, x, y, 3);
        g.fill();
        glow(g, x, y, 12, ACCENT.drone, 0.6);
      }
      g.restore();
    }
    /** Structure view, drawn over the rooms: every ceiling green where it holds, orange where it will crack, and the beams that stand on something. */
    function drawStructView(F) {
      const pulse = 0.5 + 0.5 * Math.sin(M.time * 6);
      for (let r = Math.max(1, fv.r0); r <= fv.r1; r++) {
        for (let c = fv.c0; c <= fv.c1; c++) {
          const i = r * GW + c;
          const f = F.fix[i];
          if (F.kind[i] === OPEN && B.isRockK(F.kind[i - GW])) {
            const weak = F.weak[i];
            g.fillStyle = weak ? `rgba(255,150,40,${0.22 + 0.12 * pulse})` : 'rgba(80,220,140,0.13)';
            g.fillRect(c * C, r * C, C, C);
            g.fillStyle = weak ? 'rgba(255,170,60,0.95)' : 'rgba(110,240,170,0.8)';
            g.fillRect(c * C, r * C, C, 3);
          }
          if (f === BEAM) {
            g.fillStyle = F.ground[i] ? 'rgba(110,240,170,0.95)' : 'rgba(255,110,90,0.95)';
            g.fillRect(c * C + 8, r * C + 1, C - 16, 4);
          }
        }
      }
    }
    /** Ladders, beams, plating on the rock, and ceilings that are cracking. */
    function drawStructure(F) {
      const N = GW * GH;
      const rmax = B.reinfMax(F);
      const pulse = 0.5 + 0.5 * Math.sin(M.time * 8);
      for (let r = fv.r0; r <= fv.r1; r++) for (let c = fv.c0; c <= fv.c1; c++) {
        const i = r * GW + c;
        const x = c * C;
        const y = r * C;
        const f = F.fix[i];
        if (f === LADDER) drawLadder(g, x, y, F.fixHp[i] / ROOMS.ladder.hp);
        else if (f === BEAM && !F.roomAt[i]) drawBeam(g, x, y, F.fixHp[i] / ROOMS.beam.hp);
        if (F.reinf[i] > 0 && F.kind[i] === STONE) drawPlating(g, x, y, clamp(F.reinf[i] / rmax, 0, 1));
        if (F.crack[i] > 0) {
          // About to come down: red flicker and dust off the ceiling.
          g.fillStyle = `rgba(255,70,40,${0.12 + 0.18 * pulse})`;
          g.fillRect(x, y, C, C);
          g.strokeStyle = 'rgba(255,110,70,0.9)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(x + 4, y + 2);
          g.lineTo(x + 14, y + 8);
          g.lineTo(x + 22, y + 3);
          g.lineTo(x + 34, y + 9);
          g.stroke();
          if (Math.random() < 0.05) debris(B.cellX(F, c) + C / 2, y + 4, 1, '#5a4a3e', 0.3);
        } else if (F.side === 0 && F.weak && F.weak[i]) {
          g.strokeStyle = 'rgba(255,160,60,0.55)';
          g.setLineDash([4, 4]);
          g.lineWidth = 1.5;
          g.strokeRect(x + 2, y + 2, C - 4, C - 4);
          g.setLineDash([]);
        }
        if (F.side === 0 && F.mark[i] && F.unsafe && F.unsafe[i]) {
          g.strokeStyle = `rgba(255,80,80,${0.5 + 0.3 * pulse})`;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(x + 8, y + 8);
          g.lineTo(x + C - 8, y + C - 8);
          g.moveTo(x + C - 8, y + 8);
          g.lineTo(x + 8, y + C - 8);
          g.stroke();
        }
      }
    }
    const WRECK_NAME = { scrap: 'Drifting scrap', crystal: 'Crystal pod', hulk: 'Hull plate', crate: 'Supply crate' };
    const lootText = (loot) => Object.entries(loot).map(([k, v]) => `${v} ${k}`).join(', ');
    /** Wreckage riding the updraft out of the valley: scrap, crystal pods and whole hull plates. */
    function drawWreck() {
      const now = performance.now() / 1000;
      const hov = hoverWreck();
      for (const p of M.wreck) {
        let x = p.x;
        let y = p.y;
        if (p.snag) {
          const F = M.sides[p.by];
          const room = F && F.byId.get(p.snag);
          if (room) {
            const hk = hookOf(F, room);
            if (hk.carrying) {
              x = F.side === 0 ? hk.x : WORLD_W - hk.x;
              y = hk.y + 8;
            }
          }
        }
        const tw = 0.7 + 0.3 * Math.sin(now * 4 + p.id);
        g.save();
        g.translate(x, y);
        g.rotate(Math.sin(now * 0.6 + p.id) * 0.5 + p.id);
        if (p.kind === 'crystal') {
          glow(g, 0, 0, 46, '#7ff3ff', 0.55 * tw);
          g.fillStyle = '#9ff7ff';
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const r = k % 2 ? 7 : 15;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          g.closePath();
          g.fill();
          g.strokeStyle = '#2b7f8c';
          g.lineWidth = 1.5;
          g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.7)';
          g.fillRect(-2, -9, 3, 7);
        } else if (p.kind === 'crate') {
          // a crate under a small canopy: it drifts up the way it came down
          g.rotate(-(Math.sin(now * 0.6 + p.id) * 0.5 + p.id));
          glow(g, 0, -6, 56, '#7affc8', 0.35 * tw);
          g.fillStyle = '#e8e1c8';
          g.beginPath();
          g.arc(0, -16, 17, Math.PI, 0);
          g.closePath();
          g.fill();
          g.strokeStyle = '#8c7f5c';
          g.lineWidth = 1.5;
          g.stroke();
          g.beginPath();
          g.moveTo(-16, -16);
          g.lineTo(-7, 5);
          g.moveTo(16, -16);
          g.lineTo(7, 5);
          g.moveTo(0, -16);
          g.lineTo(0, 5);
          g.stroke();
          g.fillStyle = '#9b7a45';
          g.fillRect(-9, 5, 18, 13);
          g.strokeStyle = '#4a3a20';
          g.lineWidth = 1.5;
          g.strokeRect(-9, 5, 18, 13);
          g.fillStyle = '#4a3a20';
          g.fillRect(-9, 10, 18, 2);
          g.fillStyle = '#7affc8';
          g.fillRect(-2, 7, 4, 3);
        } else if (p.kind === 'hulk') {
          glow(g, 0, 0, 52, '#ffb547', 0.4 * tw);
          g.fillStyle = '#76808f';
          g.beginPath();
          g.moveTo(-22, -6);
          g.lineTo(18, -10);
          g.lineTo(24, 4);
          g.lineTo(-12, 10);
          g.closePath();
          g.fill();
          g.strokeStyle = '#2d333c';
          g.lineWidth = 2;
          g.stroke();
          g.fillStyle = '#c3ccd8';
          for (const [bx, by] of [[-15, -2], [-4, -3], [8, -3], [17, 0]]) g.fillRect(bx, by, 2.5, 2.5);
          g.fillStyle = '#ffb547';
          g.fillRect(-20, 6, 24, 2);
        } else {
          g.scale(1.3, 1.3);
          g.fillStyle = '#6a625a';
          g.beginPath();
          for (let k = 0; k < 7; k++) {
            const a = (k / 7) * Math.PI * 2;
            const r = 8 + hash(p.id, k) * 6;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          g.closePath();
          g.fill();
          g.strokeStyle = '#2f2a25';
          g.lineWidth = 1.5;
          g.stroke();
          g.fillStyle = '#8f877b';
          g.fillRect(-3, -4, 5, 3);
          g.fillStyle = `rgba(255,217,160,${0.5 * tw})`;
          g.fillRect(2, 2, 3, 2);
        }
        g.restore();
        if (p.rare && !p.snag) {
          // A rare piece pulses, so it reads from across the chasm.
          g.strokeStyle = `rgba(255,255,255,${0.15 + 0.2 * tw})`;
          g.lineWidth = 1.5 / cam.z;
          circle(g, x, y, 30 + 4 * Math.sin(now * 3 + p.id));
          g.stroke();
        }
        if (hov === p) {
          g.strokeStyle = 'rgba(191,248,255,0.9)';
          g.lineWidth = 1.5 / cam.z;
          circle(g, x, y, 24);
          g.stroke();
          const label = `${WRECK_NAME[p.kind]} · ${lootText(p.loot)}`;
          g.font = `${12 / cam.z}px system-ui, sans-serif`;
          g.fillStyle = 'rgba(8,10,14,0.8)';
          const w = g.measureText(label).width + 12 / cam.z;
          // Keep the label clear of the side panel instead of sliding under it.
          const pl = panel.getBoundingClientRect().left - ui.getBoundingClientRect().left;
          const visR = pl > cw * 0.5 ? pl - 8 : cw - 8;
          const lx = x - Math.max(0, toScreen(x + w / 2, y).x - visR) / cam.z;
          g.fillRect(lx - w / 2, y - 48 / cam.z - 8 / cam.z, w, 18 / cam.z);
          g.fillStyle = '#e8f6ff';
          g.textAlign = 'center';
          g.fillText(label, lx, y - 48 / cam.z + 5 / cam.z);
          g.textAlign = 'start';
        }
      }
    }
    /** A blimp: a ribbed envelope with fins, a gondola slung under it, a spinning propeller, and the rope the raiders go down. */
    function drawBlimps() {
      for (const b of M.blimps) {
        if (b.x < cull.x0 - 160 || b.x > cull.x1 + 160) continue;
        const mine = b.owner === 0;
        // Bound for the other side's clifftop, then back: world x grows to the east, and side 0's foe is east.
        const out = b.phase === 'leave' ? -1 : 1;
        const dir = (mine ? 1 : -1) * out;
        const bob = Math.sin(M.time * 1.3 + b.id * 2) * 3;
        const hue = mine ? { top: '#f1f6fa', bot: '#8fa7ba', band: '#2fb7c9', dark: '#4b6272' } : { top: '#e9b9a4', bot: '#8f4c40', band: '#2a1d1d', dark: '#4a2b27' };
        g.save();
        g.translate(b.x, b.y + bob);
        g.scale(dir, 1);
        // The rope hangs while they climb down.
        if (b.phase === 'hang') {
          g.strokeStyle = '#d2b074';
          g.lineWidth = 2;
          for (const ox of [-10, 8]) {
            g.beginPath();
            g.moveTo(ox, 34);
            g.lineTo(ox, GROUND_Y - (b.y + bob) - 2);
            g.stroke();
          }
        }
        // Tail fins.
        g.fillStyle = hue.dark;
        g.beginPath();
        g.moveTo(-50, -2);
        g.lineTo(-76, -26);
        g.lineTo(-70, -2);
        g.lineTo(-76, 22);
        g.closePath();
        g.fill();
        // Envelope.
        const gr = g.createLinearGradient(0, -26, 0, 26);
        gr.addColorStop(0, hue.top);
        gr.addColorStop(1, hue.bot);
        g.fillStyle = gr;
        g.beginPath();
        g.ellipse(0, 0, 64, 25, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = hue.dark;
        g.lineWidth = 1.2;
        for (let k = -3; k <= 3; k++) {
          g.beginPath();
          g.ellipse(k * 15, 0, 5 + Math.abs(k) * -0.2, 24 * Math.sqrt(1 - (k * 15) ** 2 / 64 ** 2), 0, -Math.PI / 2, Math.PI / 2);
          g.stroke();
        }
        g.fillStyle = hue.band;
        g.beginPath();
        g.ellipse(0, 3, 64, 5, 0, 0, Math.PI);
        g.fill();
        // Gondola, struts, windows.
        g.strokeStyle = hue.dark;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-14, 22);
        g.lineTo(-12, 31);
        g.moveTo(14, 22);
        g.lineTo(12, 31);
        g.stroke();
        g.fillStyle = hue.dark;
        rr(g, -20, 30, 40, 13, 4);
        g.fill();
        g.fillStyle = '#ffe9a6';
        for (let k = 0; k < Math.max(1, b.cargo.length); k++) g.fillRect(-14 + k * 9, 33, 6, 6);
        // Propeller.
        const a = M.time * 28 + b.id;
        g.strokeStyle = 'rgba(230,236,244,0.8)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(-22, 36.5 + Math.sin(a) * 8);
        g.lineTo(-22, 36.5 - Math.sin(a) * 8);
        g.stroke();
        g.restore();
        if (b.hp < BLIMP_HP) {
          g.fillStyle = 'rgba(0,0,0,0.55)';
          g.fillRect(b.x - 30, b.y + bob - 46, 60, 5);
          g.fillStyle = b.hp / BLIMP_HP > 0.4 ? '#9ff0b8' : '#ff6a5a';
          g.fillRect(b.x - 30, b.y + bob - 46, (60 * Math.max(0, b.hp)) / BLIMP_HP, 5);
        }
      }
    }
    function drawShots() {
      for (const p of M.shots) {
        if (p.kind === 'missile') {
          const a = Math.atan2(p.vy, p.vx);
          glow(g, p.x - Math.cos(a) * 9, p.y - Math.sin(a) * 9, 16, '#ff8a4a', 0.8);
          g.save();
          g.translate(p.x, p.y);
          g.rotate(a);
          g.fillStyle = '#d7dbe2';
          g.fillRect(-9, -2, 14, 4);
          g.fillStyle = '#ff4a6a';
          g.beginPath();
          g.moveTo(5, -2);
          g.lineTo(9, 0);
          g.lineTo(5, 2);
          g.fill();
          g.restore();
        } else if (p.kind === 'emp') {
          const a = Math.atan2(p.vy, p.vx);
          glow(g, p.x - Math.cos(a) * 12, p.y - Math.sin(a) * 12, 18, '#6ff3ff', 0.45);
          glow(g, p.x, p.y, 22, '#6ff3ff', 0.9);
          g.strokeStyle = 'rgba(200,250,255,0.9)';
          g.lineWidth = 2;
          circle(g, p.x, p.y, 5 + 1.5 * Math.sin(M.time * 30));
          g.stroke();
        } else if (p.kind === 'fire') {
          const a = Math.atan2(p.vy, p.vx);
          glow(g, p.x - Math.cos(a) * 12, p.y - Math.sin(a) * 12, 18, '#ff5a1a', 0.7);
          glow(g, p.x, p.y, 13, '#ffb04a', 0.95);
          g.fillStyle = '#ffe9b0';
          circle(g, p.x, p.y, 2.4);
          g.fill();
        } else {
          const heavy = p.kind === 'heavy' || p.kind === 'buster' || p.kind === 'cluster';
          g.strokeStyle = heavy ? 'rgba(255,170,90,0.9)' : 'rgba(255,224,140,0.85)';
          g.lineWidth = heavy ? 4 : 2.5;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          g.lineTo(p.x, p.y);
          g.stroke();
          glow(g, p.x, p.y, heavy ? 14 : 8, heavy ? '#ff9a4a' : '#ffd27a', 0.8);
        }
      }
      for (const b of M.beams) {
        const a = clamp(b.t / 0.5, 0, 1);
        const col = b.rail ? '#c8ff7a' : b.arc ? '#b99cff' : '#7af0ff';
        g.lineCap = 'round';
        g.strokeStyle = hexA(col, 0.22 * a);
        g.lineWidth = 16;
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        if (b.arc) {
          // lightning: the path kinks a little every frame
          const dx = b.x2 - b.x1;
          const dy = b.y2 - b.y1;
          const len = Math.hypot(dx, dy) || 1;
          const seed = Math.floor(M.time * 24) + (b.y2 | 0);
          for (let k = 1; k < 9; k++) {
            const j = (hash(k * 13 + (b.x1 | 0), seed) - 0.5) * 22;
            g.lineTo(b.x1 + (dx * k) / 9 - (dy / len) * j, b.y1 + (dy * k) / 9 + (dx / len) * j);
          }
        }
        g.lineTo(b.x2, b.y2);
        g.stroke();
        g.strokeStyle = hexA(col, 0.7 * a);
        g.lineWidth = 6;
        g.stroke();
        g.strokeStyle = `rgba(255,255,255,${a})`;
        g.lineWidth = 2;
        g.stroke();
        glow(g, b.x2, b.y2, 40, col, a);
      }
      for (const t of fx.tracers) {
        g.strokeStyle = `rgba(${t.rgb},${t.life / t.max})`;
        g.lineWidth = t.wid;
        g.beginPath();
        g.moveTo(t.x1, t.y1);
        g.lineTo(t.x2, t.y2);
        g.stroke();
      }
      g.lineCap = 'butt';
    }
    function drawParts() {
      for (const p of fx.parts) {
        if (p.x < cull.x0 - 60 || p.x > cull.x1 + 60 || p.y < cull.y0 - 60 || p.y > cull.y1 + 60) continue;
        const k = p.life / p.max;
        if (p.kind === 'flash') glow(g, p.x, p.y, p.size * (1.3 - k * 0.3), p.color, k);
        else if (p.kind === 'spark') {
          g.strokeStyle = p.color;
          g.globalAlpha = Math.min(1, k * 2);
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          g.stroke();
        } else if (p.kind === 'smoke') {
          g.fillStyle = `rgba(${p.color},${0.35 * k})`;
          circle(g, p.x, p.y, p.size);
          g.fill();
        } else if (p.kind === 'ring') {
          g.strokeStyle = hexA(p.color, 0.8 * k * (p.a || 1));
          g.lineWidth = 2 + 3 * k;
          circle(g, p.x, p.y, p.size * (0.2 + 0.8 * (1 - k)));
          g.stroke();
        } else if (p.kind === 'flame') {
          glow(g, p.x, p.y, p.size * 2.2, k > 0.5 ? '#ffb04a' : '#ff5a1a', k * 0.9);
        } else if (p.kind === 'debris') {
          if (p.hot && p.life > p.hot - 0.7) glow(g, p.x, p.y, p.size * 2.6, '#ff7a2a', (p.life - (p.hot - 0.7)) / 0.7);
          g.globalAlpha = Math.min(1, k * 1.5);
          g.save();
          g.translate(p.x, p.y);
          g.rotate(p.rot);
          g.fillStyle = p.color;
          g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
          g.restore();
        }
        g.globalAlpha = 1;
      }
    }
    function drawDepth(v) {
      const top = BOTTOM_Y - 160;
      const bot = BOTTOM_Y + 700;
      const gr = g.createLinearGradient(0, top, 0, bot);
      gr.addColorStop(0, 'rgba(3,2,4,0)');
      gr.addColorStop(1, 'rgba(3,2,4,0.96)');
      g.fillStyle = gr;
      g.fillRect(v.x0, top, v.x1 - v.x0, bot - top);
      if (v.y1 > bot) {
        g.fillStyle = 'rgba(3,2,4,0.96)';
        g.fillRect(v.x0, bot, v.x1 - v.x0, v.y1 - bot);
      }
      drawBrood(v);
    }
    // The brood lives at the bottom of the chasm (Swarmbreak is the war against it up on the rim roads). Here it only watches:
    // pairs of goo-green eyes down in the dark, and a few climbers that crawl partway up the cliffs under each hold and drop back.
    const broodEyes = Array.from({ length: 26 }, (_, k) => ({
      x: GW * C + 160 + hash(k, 1) * (WORLD_W - 2 * GW * C - 320),
      y: BOTTOM_Y + 160 + hash(k, 2) * 520,
      ph: hash(k, 3) * 40,
      s: 0.7 + hash(k, 4) * 0.8,
    }));
    const climbers = Array.from({ length: 8 }, (_, k) => ({ side: k % 2, off: 4 + hash(k, 9) * 30, ph: hash(k, 7), v: 18 + hash(k, 8) * 16 }));
    function drawBrood(v) {
      const now = performance.now() / 1000;
      for (const e of broodEyes) {
        if (e.x < v.x0 - 20 || e.x > v.x1 + 20 || e.y < v.y0 - 20 || e.y > v.y1 + 20) continue;
        const open = Math.sin(now * 0.45 + e.ph) > -0.2 && Math.sin(now * 3.1 + e.ph * 2) > -0.95;
        if (!open) continue;
        const gap = 5 * e.s;
        const a = 0.35 + 0.25 * Math.sin(now * 0.8 + e.ph);
        for (const dx of [-gap, gap]) {
          g.fillStyle = `rgba(190,250,110,${a + 0.3})`;
          g.fillRect(e.x + dx - 1.2 * e.s, e.y - 0.8 * e.s, 2.4 * e.s, 1.6 * e.s);
        }
        glow(g, e.x, e.y, 14 * e.s, '#8fd63a', a);
      }
      for (const cl of climbers) {
        const F = M.sides[cl.side];
        const fx0 = F.face[ROCK - 1] * C + cl.off;
        const x = cl.side === 0 ? fx0 : WORLD_W - fx0;
        const span = 520;
        const k = ((now * cl.v) / span + cl.ph) % 1;
        const y = BOTTOM_Y + 640 - k * span;
        if (x < v.x0 - 20 || x > v.x1 + 20 || y < v.y0 - 20 || y > v.y1 + 20) continue;
        const fade = Math.min(1, k * 5, (1 - k) * 5);
        const step = Math.sin(now * 14 + cl.ph * 30);
        g.globalAlpha = fade * 0.9;
        g.strokeStyle = '#1a0f1c';
        g.lineWidth = 1.2;
        g.beginPath();
        for (const sgn of [-1, 1]) {
          for (let l = 0; l < 3; l++) {
            const ly = y - 4 + l * 4;
            g.moveTo(x, ly);
            g.lineTo(x + sgn * 6, ly + (l - 1) * 2 + sgn * step * 1.5);
          }
        }
        g.stroke();
        g.fillStyle = '#2a1830';
        g.beginPath();
        g.ellipse(x, y, 3.2, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(190,250,110,0.9)';
        g.fillRect(x - 2, y - 6, 1.3, 1.3);
        g.fillRect(x + 0.7, y - 6, 1.3, 1.3);
        glow(g, x, y - 5, 8, '#8fd63a', 0.5 * fade);
      }
    }
    const ICON = {
      crew: (x, y) => {
        g.fillStyle = '#ff6b6b';
        circle(g, x, y - 2.5, 2.2);
        g.fill();
        g.fillRect(x - 2.5, y + 0.5, 5, 4);
      },
      power: (x, y) => {
        g.fillStyle = '#ffd54a';
        g.beginPath();
        g.moveTo(x + 1, y - 5);
        g.lineTo(x - 3, y + 1);
        g.lineTo(x, y + 1);
        g.lineTo(x - 1, y + 5);
        g.lineTo(x + 3, y - 1);
        g.lineTo(x, y - 1);
        g.closePath();
        g.fill();
      },
      off: (x, y) => {
        g.strokeStyle = '#9aa4b2';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(x, y + 0.5, 3.5, -1.1, 4.2);
        g.moveTo(x, y - 4);
        g.lineTo(x, y);
        g.stroke();
      },
      ammo: (x, y) => {
        g.strokeStyle = '#ff6b6b';
        g.lineWidth = 1.5;
        rr(g, x - 2, y - 4, 4, 8, 2);
        g.stroke();
        g.beginPath();
        g.moveTo(x - 4, y + 4);
        g.lineTo(x + 4, y - 4);
        g.stroke();
      },
      blocked: (x, y) => {
        g.strokeStyle = '#ff6b6b';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 3, y - 3);
        g.lineTo(x + 3, y + 3);
        g.moveTo(x + 3, y - 3);
        g.lineTo(x - 3, y + 3);
        g.stroke();
      },
      hungry: (x, y) => {
        g.fillStyle = '#ffb547';
        g.fillRect(x - 1, y - 4, 2, 5);
        g.fillRect(x - 1, y + 2.5, 2, 2);
      },
      stun: (x, y) => {
        g.strokeStyle = '#6ff3ff';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(x + 1, y - 5);
        g.lineTo(x - 2.5, y - 0.5);
        g.lineTo(x + 2, y + 0.5);
        g.lineTo(x - 1, y + 5);
        g.stroke();
      },
      fire: (x, y) => {
        g.fillStyle = '#ff8a3a';
        g.beginPath();
        g.moveTo(x, y - 5);
        g.quadraticCurveTo(x + 4.5, y - 1, x + 3, y + 3);
        g.quadraticCurveTo(x, y + 6, x - 3, y + 3);
        g.quadraticCurveTo(x - 4.5, y - 1, x, y - 5);
        g.fill();
        g.fillStyle = '#ffd27a';
        circle(g, x, y + 2.5, 1.6);
        g.fill();
      },
    };
    function iconFor(F, room) {
      const st = roomState(F, room);
      return st.icon || null;
    }
    function drawMarkers() {
      const k = 1 / cam.z;
      const big = clamp(k, 1, 2.2);
      for (const F of M.sides) {
        for (const room of F.rooms) {
          const rc = B.roomRect(F, room);
          const max = ROOMS[room.type].hp;
          if (room.hp < max - 0.5 || M.time - (room.hit != null ? room.hit : -9) < 2) {
            const bw = rc.w - 8;
            const f = clamp(room.hp / max, 0, 1);
            g.fillStyle = 'rgba(0,0,0,0.75)';
            g.fillRect(rc.x + 4, rc.y - 4 - 4 * big, bw, 4 * big);
            g.fillStyle = f > 0.5 ? '#5fe08a' : f > 0.25 ? '#ffb547' : '#ff5a5a';
            g.fillRect(rc.x + 4, rc.y - 4 - 4 * big, bw * f, 4 * big);
          }
          if (F.side === 0 && room.build === 0) {
            const ic = iconFor(F, room);
            if (ic) {
              g.save();
              g.translate(rc.x + 9, rc.y + 9);
              g.scale(big, big);
              g.fillStyle = 'rgba(8,10,14,0.85)';
              circle(g, 0, 0, 7);
              g.fill();
              ICON[ic](0, 0);
              g.restore();
            }
          }
        }
      }
      // Your guns' chosen targets, and the auto target
      const F0 = M.sides[0];
      const F1 = M.sides[1];
      const marked = new Map();
      for (const room of F0.rooms) {
        if (ROOMS[room.type].cat !== 'weapons' || !room.target) continue;
        const key = room.target.room ? `r${room.target.room}` : `c${room.target.c},${room.target.r}`;
        if (!marked.has(key)) marked.set(key, room.target);
      }
      const reticle = (x, y, w, hh, col, a) => {
        g.strokeStyle = hexA(col, a);
        g.lineWidth = 2 * Math.min(k, 2);
        const l = Math.min(w, hh) * 0.3;
        g.beginPath();
        for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + hh, 1, -1], [x + w, y + hh, -1, -1]]) {
          g.moveTo(cx, cy + dy * l);
          g.lineTo(cx, cy);
          g.lineTo(cx + dx * l, cy);
        }
        g.stroke();
      };
      const anyAuto = F0.rooms.some((r) => ROOMS[r.type].cat === 'weapons' && !r.target && r.build === 0);
      if (anyAuto && !B.gunsSilent(M)) {
        if (F0.autoCell >= 0) {
          // Auto fire is breaching the rock over their buried core.
          reticle(B.cellX(F1, F0.autoCell % GW) - 2, ((F0.autoCell / GW) | 0) * C - 2, C + 4, C + 4, '#ff9a6a', 0.45);
        } else if (F1.byId.get(F0.autoTgt)) {
          const rc = B.roomRect(F1, F1.byId.get(F0.autoTgt));
          reticle(rc.x - 3, rc.y - 3, rc.w + 6, rc.h + 6, '#ff9a6a', 0.45);
        }
      }
      for (const t of marked.values()) {
        if (t.room) {
          const o = F1.byId.get(t.room);
          if (!o) continue;
          const rc = B.roomRect(F1, o);
          reticle(rc.x - 4, rc.y - 4, rc.w + 8, rc.h + 8, '#ff4a4a', 0.95);
        } else {
          reticle(B.cellX(F1, t.c) - 2, t.r * C - 2, C + 4, C + 4, '#ff4a4a', 0.95);
        }
      }
      // Selection
      const sel = selectedRoom();
      if (sel) {
        const F = M.sides[selected.side];
        const rc = B.roomRect(F, sel);
        g.strokeStyle = selected.side === 0 ? '#ffd34a' : '#ff6a6a';
        g.lineWidth = 2.5 * Math.min(k, 2.2);
        g.strokeRect(rc.x - 2, rc.y - 2, rc.w + 4, rc.h + 4);
        if (selected.side === 0 && ROOMS[sel.type].cat === 'weapons' && (sel.aimX || sel.aimY) && sel.build === 0) {
          const m = B.muzzle(F, sel);
          g.setLineDash([10, 8]);
          g.strokeStyle = 'rgba(255,211,74,0.45)';
          g.lineWidth = 1.5 * k;
          g.beginPath();
          const s = ROOMS[sel.type];
          if (s.speed && s.shot !== 'missile') {
            const dist = Math.hypot(sel.aimX - m.x, sel.aimY - m.y);
            const T = dist / s.speed;
            const vx = (sel.aimX - m.x) / T;
            const vy = (sel.aimY - m.y) / T - 0.5 * B.GRAV * T;
            g.moveTo(m.x, m.y);
            for (let i = 1; i <= 30; i++) {
              const tt = (T * i) / 30;
              g.lineTo(m.x + vx * tt, m.y + vy * tt + 0.5 * B.GRAV * tt * tt);
            }
          } else {
            g.moveTo(m.x, m.y);
            g.lineTo(sel.aimX, sel.aimY);
          }
          g.stroke();
          g.setLineDash([]);
        }
      } else if (selected && selected.plan) {
        const p = selected.plan;
        const s = ROOMS[p.type];
        g.strokeStyle = '#ffd34a';
        g.lineWidth = 2.5 * Math.min(k, 2.2);
        g.strokeRect(p.c * C - 2, p.r * C - 2, s.w * C + 4, s.h * C + 4);
      } else if (selected && selected.fix != null) {
        g.strokeStyle = '#ffd34a';
        g.lineWidth = 2.5 * Math.min(k, 2.2);
        g.strokeRect((selected.fix % GW) * C - 2, ((selected.fix / GW) | 0) * C - 2, C + 4, C + 4);
      }
      // Hover
      if (hover && (mode === 'select' || mode === 'target')) {
        const hit = pick(hover);
        if (hit && hit.id && !(selected && selected.side === hit.side && selected.id === hit.id)) {
          const F = M.sides[hit.side];
          const room = F.byId.get(hit.id);
          if (room && (mode === 'select' || hit.side === 1)) {
            const rc = B.roomRect(F, room);
            g.strokeStyle = mode === 'target' ? 'rgba(255,90,90,0.9)' : 'rgba(255,255,255,0.45)';
            g.lineWidth = 1.5 * Math.min(k, 2.2);
            g.strokeRect(rc.x - 1, rc.y - 1, rc.w + 2, rc.h + 2);
          }
        } else if (hit && hit.fix != null && mode === 'select' && !(selected && selected.fix === hit.fix)) {
          g.strokeStyle = 'rgba(255,255,255,0.45)';
          g.lineWidth = 1.5 * Math.min(k, 2.2);
          g.strokeRect((hit.fix % GW) * C - 1, ((hit.fix / GW) | 0) * C - 1, C + 2, C + 2);
        } else if (mode === 'target' && !hit) {
          const { c, r } = B.cellAt(F1, hover.x, hover.y);
          if (B.inGrid(c, r) && F1.kind[B.idx(c, r)] === STONE) {
            g.strokeStyle = 'rgba(255,90,90,0.8)';
            g.lineWidth = 1.5 * Math.min(k, 2.2);
            g.strokeRect(B.cellX(F1, c), r * C, C, C);
          }
        }
      }
      // The ladders the 'Lay ladders to reach it' button would lay, while the pointer is on it
      if (bridgeHint && bridgeHint.length) {
        const F0_ = M.sides[0];
        for (const i of bridgeHint) {
          const x = B.cellX(F0_, i % GW);
          const y = ((i / GW) | 0) * C;
          g.fillStyle = 'rgba(255,181,71,0.35)';
          g.fillRect(x, y, C, C);
          g.strokeStyle = '#ffb547';
          g.lineWidth = 2 * Math.min(k, 2.2);
          g.strokeRect(x + 1, y + 1, C - 2, C - 2);
        }
      }
      // Where the chosen room fits, and the ghost under the pointer
      if (mode === 'build' && buildType) {
        const s = ROOMS[buildType];
        const sp = buildHints();
        for (const [c, r, ok] of sp) {
          g.fillStyle = ok ? 'rgba(95,224,138,0.75)' : 'rgba(255,181,71,0.45)';
          circle(g, (c + s.w / 2) * C, (r + s.h / 2) * C, (ok ? 4 : 3) * Math.min(k, 2.4));
          g.fill();
        }
        if (ghost) {
          const col = !ghost.ok ? '#ff5a5a' : ghost.cells.length || !ghost.afford ? '#ffb547' : '#5fe08a';
          const x = ghost.c * C;
          const y = ghost.r * C;
          if (ghost.cells.length) {
            g.fillStyle = 'rgba(255,181,71,0.22)';
            for (const i of ghost.cells) g.fillRect((i % GW) * C, ((i / GW) | 0) * C, C, C);
            g.strokeStyle = 'rgba(255,181,71,0.6)';
            g.lineWidth = 1;
            for (const i of ghost.cells) g.strokeRect((i % GW) * C + 0.5, ((i / GW) | 0) * C + 0.5, C - 1, C - 1);
          }
          g.globalAlpha = ghost.ok ? 0.75 : 0.4;
          art(g, buildType, x, y, s.w * C, s.h * C, { t: M.time, lit: 1, ang: -0.3, recoil: 0, charge: 0.5, loaded: true, hook: null });
          g.globalAlpha = 1;
          g.strokeStyle = col;
          g.lineWidth = 2 * Math.min(k, 2.2);
          g.strokeRect(x + 1, y + 1, s.w * C - 2, s.h * C - 2);
          g.fillStyle = hexA(col, 0.12);
          g.fillRect(x, y, s.w * C, s.h * C);
        }
      }
    }
    function drawScreenFx() {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.textAlign = 'center';
      g.font = '600 13px system-ui, sans-serif';
      for (const f of fx.floaters) {
        const k = f.life / f.max;
        const p = toScreen(f.x, f.y - (1 - k) * 40);
        g.globalAlpha = Math.min(1, k * 2);
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.fillText(f.text, p.x + 1, p.y + 1);
        g.fillStyle = f.color;
        g.fillText(f.text, p.x, p.y);
      }
      g.globalAlpha = 1;
      for (const a of ash) {
        const x = a.x * cw;
        const y = a.y * ch;
        if (a.ember) {
          g.fillStyle = `rgba(255,140,70,${a.a * 1.6})`;
          g.fillRect(x, y, a.s, a.s);
        } else {
          g.fillStyle = `rgba(170,160,158,${a.a})`;
          g.fillRect(x, y, a.s * 1.4, a.s);
        }
      }
    }
    /** How hidden the enemy hold is: 1 in the opening ceasefire and while a lull is on, rising over the warning, and falling over 2 s afterwards. */
    function updateWx(dt) {
      const w = M.wx;
      let target = 0;
      if (w) {
        if (M.ceasefire > 0) (wxKind = w.open), (target = 1);
        else if (w.phase === 'on') (wxKind = w.kind), (target = 1);
        else if (w.phase === 'warn') (wxKind = w.kind), (target = clamp(1 - (w.start - M.time) / wxWarnLen, 0, 1));
      }
      wxVis = target >= wxVis ? target : Math.max(target, wxVis - dt / 2);
    }
    /** A soft white disc: the weather lifts fully over its middle and not at all at its rim. */
    function wxDiscSprite() {
      if (wxDisc) return wxDisc;
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const t = c.getContext('2d');
      const gr = t.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.4, 'rgba(255,255,255,1)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      t.fillStyle = gr;
      t.fillRect(0, 0, 64, 64);
      return (wxDisc = c);
    }
    const WX_MASK_K = 0.25; // pixels per world pixel for the clifftop and silhouette masks: they are only ever soft
    const WX_FPX = 4; // pixels per cell in the fade field
    const WX_LIP = 2; // cells above the ground line that your hold's clearing carries up into, thinning to nothing
    const WX_PAD = WX_FADE + 1; // cells of fade field past the left and bottom of the map, so the fade does not stop dead at its edge (the right is the cliff face: a real edge)
    /**
     * Where the weather lifts off your hold, in your hold's frame at WX_FPX pixels per cell, as alpha: 1 over every dug cell, every
     * room below the lip and every cell marked to dig (a blueprint in rock marks its cells), and about a cell around them; then
     * a smooth fall (a smoothstep of the distance to the nearest of those cells, so no rings or diamonds) to nothing WX_FADE cells
     * out. The field runs WX_PAD cells past the map's left and bottom edges (its pixel 0 is column -WX_PAD), so a hold dug to the
     * map's edge fades on past it instead of ending in a straight line. It stops at the cliff face, where the chasm stays weathered. Remade only when the hold or the marks change (marking does
     * not bump F.ver).
     */
    function wxClearMask(F) {
      let mk = 0;
      for (const i of F.marks || []) mk += i + 1; // F.marks is rebuilt every frame: its sum tells one set of marks from another
      const key = `${F.ver}:${F.rooms.length}:${(F.marks || []).length}:${mk}`;
      if (wxMask && wxMaskKey === key) return wxMask;
      if (!wxMask) wxMask = document.createElement('canvas');
      const W = (GW + WX_PAD) * WX_FPX;
      const H = (GH + WX_PAD) * WX_FPX;
      wxMask.width = W;
      wxMask.height = H;
      const clear = new Uint8Array(GW * GH);
      for (let r = SKY; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const k = F.kind[B.idx(c, r)];
          if (k === OPEN || k === RUBBLE) clear[r * GW + c] = 1;
        }
      }
      for (const room of F.rooms) {
        for (let r = Math.max(SKY, room.r); r < Math.min(GH, room.r + room.h); r++) for (let c = Math.max(0, room.c); c < Math.min(GW, room.c + room.w); c++) clear[r * GW + c] = 1;
      }
      for (const i of F.marks || []) if (((i / GW) | 0) >= SKY) clear[i] = 1;
      // the cleared cells that touch an uncleared one: the nearest cleared point to anything outside is on one of these
      const edge = new Uint8Array(GW * GH);
      const reach = Math.ceil(WX_CLEAR + WX_FADE) + 1;
      const near = new Uint8Array(GW * GH); // cells with an edge cell within reach: the rest are fully weathered
      for (let r = SKY; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const i = r * GW + c;
          if (!clear[i]) continue;
          if ((c > 0 && !clear[i - 1]) || (c < GW - 1 && !clear[i + 1]) || (r > SKY && !clear[i - GW]) || (r < GH - 1 && !clear[i + GW]) || c === 0 || c === GW - 1 || r === GH - 1) {
            edge[i] = 1;
            for (let rr = Math.max(SKY, r - reach); rr <= Math.min(GH - 1, r + reach); rr++) for (let cc = Math.max(0, c - reach); cc <= Math.min(GW - 1, c + reach); cc++) near[rr * GW + cc] = 1;
          }
        }
      }
      const t = wxMask.getContext('2d');
      const img = t.createImageData(W, H);
      const d8 = img.data;
      const fade = (d) => {
        if (d <= WX_CLEAR) return 1;
        if (d >= WX_FADE) return 0;
        const u = (d - WX_CLEAR) / (WX_FADE - WX_CLEAR);
        return 1 - u * u * (3 - 2 * u);
      };
      const cand = [];
      for (let py = SKY * WX_FPX; py < H; py++) {
        const cy = (py + 0.5) / WX_FPX;
        const r0 = Math.floor(cy);
        for (let px = 0; px < W; px++) {
          const cx = (px + 0.5) / WX_FPX - WX_PAD;
          const c0 = Math.floor(cx);
          const inside = c0 >= 0 && r0 < GH;
          // past the map's edge: weathered, unless the nearest cell on the map is near your hold
          const i0 = inside ? r0 * GW + c0 : Math.min(GH - 1, r0) * GW + Math.max(0, c0);
          let a = 0;
          if (inside && clear[i0]) a = 1;
          else if (near[i0]) {
            let best = 1e9;
            for (let rr = Math.max(SKY, r0 - reach); rr <= Math.min(GH - 1, r0 + reach); rr++) {
              for (let cc = Math.max(0, c0 - reach); cc <= Math.min(GW - 1, c0 + reach); cc++) {
                if (!edge[rr * GW + cc]) continue;
                const dx = Math.max(cc - cx, 0, cx - (cc + 1));
                const dy = Math.max(rr - cy, 0, cy - (rr + 1));
                const dd = dx * dx + dy * dy;
                if (dd < best) best = dd;
              }
            }
            a = fade(Math.sqrt(best));
          }
          d8[(py * W + px) * 4 + 3] = Math.round(a * 255);
        }
      }
      // Above the lip: the clearing carries on a little into the air over your hold and thins to nothing WX_LIP cells up, so the
      // ground line is not a ruler-straight step from clear rock to the clifftop's weather.
      const lip = SKY * WX_FPX;
      for (let py = lip - 1; py >= Math.max(0, lip - WX_LIP * WX_FPX); py--) {
        const u = (lip - py - 0.5) / (WX_LIP * WX_FPX);
        const k = 1 - u * u * (3 - 2 * u);
        for (let px = 0; px < W; px++) d8[(py * W + px) * 4 + 3] = Math.round(d8[(lip * W + px) * 4 + 3] * k);
      }
      t.putImageData(img, 0, 0);
      // anchors for the drifting wisps: cells about half way through the fade, picked by hash so they spread along the edge
      wxWisps = [];
      for (let r = SKY; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const a = d8[((r * WX_FPX + 2) * W + (c + WX_PAD) * WX_FPX + 2) * 4 + 3] / 255;
          if (a > 0.06 && a < 0.45 && hash(c, r + 4000) < 0.16) cand.push({ x: (c + 0.5) * C, y: (r + 0.5) * C, ph: hash(c, r + 77) * 6.283 });
        }
      }
      for (let n = 0; n < cand.length && wxWisps.length < 18; n++) wxWisps.push(cand[Math.floor((n * cand.length) / Math.min(18, cand.length))]);
      // your own veins, which show through the weather wherever they lie in your rock
      if (!wxVeinMask) wxVeinMask = document.createElement('canvas');
      wxVeinMask.width = GW * WX_FPX;
      wxVeinMask.height = GH * WX_FPX;
      const v = wxVeinMask.getContext('2d');
      if ('filter' in v) v.filter = 'blur(1.6px)'; // a vein glows through as a soft patch, not a square hole in the weather
      v.fillStyle = '#fff';
      for (let r = SKY; r < GH; r++) for (let c = 0; c < GW; c++) if (F.kind[B.idx(c, r)] === STONE && F.vein[B.idx(c, r)]) v.fillRect(c * WX_FPX, r * WX_FPX, WX_FPX, WX_FPX);
      wxMaskKey = key;
      return wxMask;
    }
    /** Their hold as a dark smudge for a gale: dug cells and rooms in their frame (unmirrored), heavily blurred. It has WX_SIL_PAD of margin all round. */
    const WX_SIL_PAD = 100;
    function wxSilhouette(F) {
      const key = `${F.ver}:${F.rooms.length}`;
      if (wxSil && wxSilKey === key) return wxSil;
      if (!wxSil) wxSil = document.createElement('canvas');
      wxSil.width = Math.ceil((GW * C + WX_SIL_PAD * 2) * WX_MASK_K);
      wxSil.height = Math.ceil((GH * C + WX_SIL_PAD * 2) * WX_MASK_K);
      const t = wxSil.getContext('2d');
      t.clearRect(0, 0, wxSil.width, wxSil.height);
      if ('filter' in t) t.filter = `blur(${(C * 0.8 * WX_MASK_K).toFixed(1)}px)`;
      t.setTransform(WX_MASK_K, 0, 0, WX_MASK_K, WX_SIL_PAD * WX_MASK_K, WX_SIL_PAD * WX_MASK_K);
      t.fillStyle = 'rgb(10,6,3)';
      for (let r = SKY; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const k = F.kind[B.idx(c, r)];
          if (k === OPEN || k === RUBBLE) t.fillRect(c * C, r * C, C, C);
        }
      }
      for (const room of F.rooms) t.fillRect(room.c * C, room.r * C, room.w * C, room.h * C);
      wxSilKey = key;
      return wxSil;
    }
    /** The cloud texture: smooth value noise that tiles, 256 by 128, three octaves. */
    function wxCloudVals() {
      if (wxNoise) return wxNoise;
      const W = 256;
      const H = 128;
      const vals = new Float32Array(W * H);
      const sm = (u) => u * u * (3 - 2 * u);
      let lo = 1e9;
      let hi = -1e9;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let n = 0;
          for (let o = 0; o < 3; o++) {
            const gx = 4 << o;
            const gy = 2 << o;
            const fx = (x / W) * gx;
            const fy = (y / H) * gy;
            const xi = Math.floor(fx);
            const yi = Math.floor(fy);
            const u = sm(fx - xi);
            const w = sm(fy - yi);
            const h = (i, j) => hash((i % gx) + o * 100, (j % gy) + 31 * o);
            const v = h(xi, yi) * (1 - u) * (1 - w) + h(xi + 1, yi) * u * (1 - w) + h(xi, yi + 1) * (1 - u) * w + h(xi + 1, yi + 1) * u * w;
            n += v * [0.6, 0.3, 0.1][o];
          }
          vals[y * W + x] = n;
          if (n < lo) lo = n;
          if (n > hi) hi = n;
        }
      }
      for (let i = 0; i < vals.length; i++) vals[i] = (vals[i] - lo) / (hi - lo);
      return (wxNoise = vals);
    }
    /** The kind's two cloud canvases: lighter patches and darker patches, as alpha in the kind's colours. */
    function wxCloudsFor(kind) {
      if (wxClouds[kind]) return wxClouds[kind];
      const vals = wxCloudVals();
      const W = 256;
      const H = 128;
      const out = {};
      for (const side of ['light', 'dark']) {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const t = c.getContext('2d');
        const img = t.createImageData(W, H);
        const col = WX_CLOUD[kind][side];
        for (let i = 0; i < vals.length; i++) {
          const n = side === 'light' ? Math.max(0, vals[i] - 0.45) / 0.55 : Math.max(0, 0.55 - vals[i]) / 0.55;
          img.data[i * 4] = col[0];
          img.data[i * 4 + 1] = col[1];
          img.data[i * 4 + 2] = col[2];
          img.data[i * 4 + 3] = Math.round(Math.min(1, n * 1.5) * 255);
        }
        t.putImageData(img, 0, 0);
        out[side] = c;
      }
      return (wxClouds[kind] = out);
    }
    /** A soft puff in the kind's colour, a little lighter: the wisps that drift over the fade. */
    function wxPuffFor(kind) {
      if (wxPuffs[kind]) return wxPuffs[kind];
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const t = c.getContext('2d');
      const lc = WX_CLOUD[kind].light;
      const v = WX_VEIL[kind];
      const col = [0, 1, 2].map((i) => Math.round((lc[i] + v[i]) / 2));
      const gr = t.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, `rgba(${col},1)`);
      gr.addColorStop(0.5, `rgba(${col},0.45)`);
      gr.addColorStop(1, `rgba(${col},0)`);
      t.fillStyle = gr;
      t.fillRect(0, 0, 64, 64);
      return (wxPuffs[kind] = c);
    }
    /** A streak of blown dust with a soft head and a long tapering tail (the head on the right). */
    function wxStreakSprite() {
      if (wxStreak) return wxStreak;
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 8;
      const t = c.getContext('2d');
      const gx = t.createLinearGradient(0, 0, 128, 0);
      gx.addColorStop(0, 'rgba(222,184,126,0)');
      gx.addColorStop(0.8, 'rgba(222,184,126,1)');
      gx.addColorStop(1, 'rgba(222,184,126,0)');
      t.fillStyle = gx;
      t.fillRect(0, 0, 128, 8);
      t.globalCompositeOperation = 'destination-in';
      const gy = t.createLinearGradient(0, 0, 0, 8);
      gy.addColorStop(0, 'rgba(0,0,0,0)');
      gy.addColorStop(0.5, 'rgba(0,0,0,1)');
      gy.addColorStop(1, 'rgba(0,0,0,0)');
      t.fillStyle = gy;
      t.fillRect(0, 0, 128, 8);
      return (wxStreak = c);
    }
    const WX_TOP_X0 = -3 * C; // the clifftop mask's corner, in your hold's frame
    const WX_TOP_Y0 = GROUND_Y - 6 * C;
    /** Your clifftop, where the weather thins (your hold's frame at WX_MASK_K, from WX_TOP_X0, WX_TOP_Y0): a soft band along the lip. It never changes. */
    function wxTopSprite() {
      if (wxTopMask) return wxTopMask;
      const c = document.createElement('canvas');
      c.width = Math.ceil((GW + 6) * C * WX_MASK_K);
      c.height = Math.ceil(8 * C * WX_MASK_K);
      const t = c.getContext('2d');
      t.setTransform(WX_MASK_K, 0, 0, WX_MASK_K, -WX_TOP_X0 * WX_MASK_K, -WX_TOP_Y0 * WX_MASK_K);
      const disc = wxDiscSprite();
      const R = C * 2.2;
      for (let col = 0; col < GW; col++) t.drawImage(disc, (col + 0.5) * C - R, GROUND_Y - 1.6 * C - R, R * 2, R * 2);
      return (wxTopMask = c);
    }
    /** An ion storm's lightning at this moment: 1 in a flash, a little between the two flickers of one, else 0. About one flash in three seconds. */
    function wxFlash(now) {
      const slot = Math.floor(now / 1.6);
      if (hash(slot, 9157) < 0.45) return 0;
      const t = now - slot * 1.6 - hash(slot, 31) * 1.3;
      if (t < 0 || t > 0.18) return 0;
      return t < 0.06 || t > 0.11 ? 1 : 0.35;
    }
    /** How much of the enemy hold really shows through the weather, 0 to 1: nothing through fog, an eclipse (their lamps are drawn on top) or a gale (only a dark smudge of it, drawn over the weather), and all of it dimly in an ion storm's lightning flash. */
    function wxGlimpse(kind, now) {
      if (kind === 'ion') return 0.5 * wxFlash(now);
      return 0;
    }
    /**
     * The weather (world transform). It is drawn over the whole view on a layer the canvas's size; your dug-out hold is cut out of
     * it with a light touch left inside, your clifftop is thinned and your buildings up there show, and the enemy's hold shows as
     * much as the kind allows; then the layer goes over the canvas. Last, by kind: your lamps and their lit windows in an eclipse,
     * a lightning tint over them and flickers on your powered rooms in an ion storm.
     */
    function drawWeatherVeil(now) {
      const cv = g.canvas;
      if (!wxLayer) wxLayer = document.createElement('canvas');
      if (wxLayer.width !== cv.width || wxLayer.height !== cv.height) {
        wxLayer.width = cv.width;
        wxLayer.height = cv.height;
        wxL = null;
        wxEdge = null;
      }
      const L = wxL || (wxL = wxLayer.getContext('2d'));
      const kind = wxKind;
      const F = M.sides[0];
      const [vr, vg, vb, va] = WX_VEIL[kind];
      const x0 = cull.x0;
      const x1 = cull.x1;
      const y0 = cull.y0;
      const y1 = cull.y1;
      const sw = x1 - x0;
      const sh = y1 - y0;
      if (sw <= 0 || sh <= 0) return;
      L.setTransform(1, 0, 0, 1, 0, 0);
      L.globalCompositeOperation = 'source-over';
      L.globalAlpha = 1;
      L.clearRect(0, 0, wxLayer.width, wxLayer.height);
      L.setTransform(g.getTransform());
      L.fillStyle = `rgba(${vr},${vg},${vb},${va})`;
      L.fillRect(x0, y0, sw, sh);
      // Clouds: patches a little lighter and darker than the weather's colour, drifting with the wind. Only the colour varies;
      // the weather stays fully opaque, so nothing of theirs shows through.
      if (!wxNoClouds) {
        const cl = wxCloudsFor(kind);
        const wc = WX_CLOUD[kind];
        const tw = 2800;
        const th = 1400;
        // A repeating pattern, not tiles side by side: tiles drawn edge to edge leave (or, overlapped, double) a line of cloud
        // where they meet, and that seam showed as a dark line across a gale.
        const tile = (img, ox, oy) => {
          if (!img.wxPat) img.wxPat = L.createPattern(img, 'repeat');
          const pat = img.wxPat;
          if (!pat || !pat.setTransform || typeof DOMMatrix === 'undefined') return; // an old browser: plain weather, no clouds
          pat.setTransform(new DOMMatrix().translate(ox, oy).scale(tw / img.width, th / img.height));
          L.fillStyle = pat;
          L.fillRect(x0, y0, x1 - x0, y1 - y0);
        };
        L.globalAlpha = wc.aL;
        tile(cl.light, now * wc.v, 140);
        L.globalAlpha = wc.aD;
        tile(cl.dark, now * wc.v * 0.6 + 900, 700 + now * 3);
        L.globalAlpha = 1;
      }
      if (kind === 'gale' && !wxNoClouds) {
        const st = wxStreakSprite();
        L.globalAlpha = 0.3;
        for (let i = 0; i < 30; i++) {
          const len = 200 + (i % 4) * 90;
          const x = x0 + ((((i * 313.7 + now * (900 + (i % 5) * 260)) % (sw + len)) + sw + len) % (sw + len)) - len;
          L.drawImage(st, x, y0 + ((i * 0.6180339) % 1) * sh, len, 4 + (i % 3) * 2);
        }
        L.globalAlpha = 1;
      } else if (kind === 'ion') {
        for (let i = 0; i < 16; i++) {
          const on = Math.sin(now * (9 + (i % 5)) + i * 7.3);
          if (on < 0.35) continue;
          L.fillStyle = `rgba(130,180,255,${(on - 0.35) * 0.7})`;
          const y = y0 + ((i * 0.7548776) % 1) * sh;
          L.fillRect(x0, y, sw, i % 3 === 0 ? 3 : 1.5);
          L.fillRect(x0 + ((i * 211) % sw), y - 14, 30 + (i % 4) * 20, 2);
        }
      }
      // Lift it off what is yours.
      L.globalCompositeOperation = 'destination-out';
      L.globalAlpha = WX_TOP;
      const tm = wxTopSprite();
      L.drawImage(tm, WX_TOP_X0, WX_TOP_Y0, tm.width / WX_MASK_K, tm.height / WX_MASK_K);
      L.globalAlpha = WX_BUILT;
      L.fillStyle = '#000';
      const up = (c, r, w, h) => {
        if (r < SKY) L.fillRect(c * C - 6, r * C - 6, w * C + 12, Math.min(h, SKY - r) * C + 12);
      };
      for (const room of F.rooms) up(room.c, room.r, room.w, room.h);
      for (const p of F.plans) if (ROOMS[p.type]) up(p.c, p.r, ROOMS[p.type].w, ROOMS[p.type].h);
      L.globalAlpha = 1 - WX_INSIDE[kind];
      L.drawImage(wxClearMask(F), -WX_PAD * C, 0, (GW + WX_PAD) * C, (GH + WX_PAD) * C);
      // your own veins show through wherever they lie in your rock
      L.globalAlpha = 0.8;
      L.drawImage(wxVeinMask, 0, 0, GW * C, GH * C);
      const see = wxGlimpse(kind, now);
      if (see > 0 && x1 > WX_X0 - 160) {
        // an ion storm's lightning: over their hold, fading in across the chasm in front of it
        if (!wxEdge) {
          wxEdge = L.createLinearGradient(WX_X0 - 160, 0, WX_X0, 0);
          wxEdge.addColorStop(0, 'rgba(0,0,0,0)');
          wxEdge.addColorStop(1, 'rgba(0,0,0,1)');
        }
        L.globalAlpha = see;
        L.fillStyle = wxEdge;
        L.fillRect(WX_X0 - 160, y0, x1 - WX_X0 + 160, sh);
      }
      L.globalCompositeOperation = 'source-over';
      // Soft puffs of weather drifting over the fade, so its edge moves like fog.
      {
        const pf = wxPuffFor(kind);
        const sp = kind === 'eclipse' ? 0.4 : kind === 'gale' ? 1.6 : 1;
        for (let i = 0; i < (wxNoClouds ? 0 : wxWisps.length); i++) {
          const w = wxWisps[i];
          const r = 80 + (i % 3) * 14;
          const x = w.x + Math.cos(now * 0.11 * sp + w.ph) * 60 + Math.sin(now * 0.05 * sp + w.ph * 2) * 30;
          const y = w.y + Math.sin(now * 0.09 * sp + w.ph * 1.3) * 36;
          L.globalAlpha = 0.26 + 0.1 * Math.sin(now * 0.2 + w.ph);
          L.drawImage(pf, x - r, y - r * 0.8, r * 2, r * 1.6);
        }
      }
      // A gale hides their hold and leaves a dark smudge where it is: no more than a shape in the dust.
      if (kind === 'gale' && x1 > WORLD_W - GW * C - WX_SIL_PAD - 40) {
        const sil = wxSilhouette(M.sides[1]);
        L.save();
        L.translate(WORLD_W + Math.sin(now * 0.35) * 5, Math.cos(now * 0.27) * 3);
        L.scale(-1, 1);
        L.globalAlpha = 0.6 + 0.06 * Math.sin(now * 0.5);
        L.drawImage(sil, -WX_SIL_PAD, -WX_SIL_PAD, sil.width / WX_MASK_K, sil.height / WX_MASK_K);
        L.restore();
      }
      // The light touch inside your hold: fog creeping down the tops of your shafts, the gale's dust blowing in under the lip.
      L.globalCompositeOperation = 'source-over';
      if (kind === 'fog') {
        L.globalAlpha = 0.3;
        for (let i = 0; i < 6; i++) {
          const r = 110 + (i % 3) * 40;
          const span = GW * C + r * 3;
          const x = ((((i * 263 + now * (12 + i * 4)) % span) + span) % span) - r * 1.6;
          L.drawImage(fogSprite, x, GROUND_Y - r * 0.2 + (i % 3) * C * 0.7, r * 3.2, r);
        }
      } else if (kind === 'gale') {
        L.globalAlpha = 0.5;
        L.fillStyle = 'rgb(214,176,118)';
        const span = GW * C + 40;
        for (let i = 0; i < 28; i++) {
          const x = ((((i * 97.3 + now * (260 + (i % 5) * 90)) % span) + span) % span) - 20;
          L.fillRect(x, GROUND_Y + hash(i, 5) * C * 3 + Math.sin(now * 3 + i) * 6, 6 + (i % 3) * 4, 1.5);
        }
      }
      L.globalAlpha = 1;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = wxVis;
      g.drawImage(wxLayer, 0, 0);
      g.restore();
      const inView = (x, y, m) => x + m >= x0 && x - m <= x1 && y + m >= y0 && y - m <= y1;
      if (kind === 'eclipse') {
        // Your lamps light your rooms; theirs show only as points of light.
        const k0 = bakes[0];
        if (k0) for (const l of k0.lamps) if (inView(l.x, l.y, 40)) glow(g, l.x, l.y + 4, 30, '#ffb547', 0.32 * wxVis);
        const k1 = bakes[1];
        if (k1) {
          for (const l of k1.lamps) {
            const x = WORLD_W - l.x;
            if (!inView(x, l.y, 20)) continue;
            g.globalAlpha = wxVis * 0.9;
            g.fillStyle = '#ffcf7a';
            g.fillRect(x - 1.5, l.y - 1, 3, 2);
            g.globalAlpha = 1;
            glow(g, x, l.y + 1, 8, '#ffb547', 0.45 * wxVis);
          }
        }
      } else if (kind === 'ion') {
        const fl = wxFlash(now);
        if (fl > 0) {
          g.fillStyle = `rgba(170,200,255,${0.08 * fl * wxVis})`; // lightning lights the whole sky
          g.fillRect(x0, y0, sw, sh);
        }
        // Flickers on your powered rooms.
        g.lineWidth = 2;
        for (const room of F.rooms) {
          if (room.built === 0 || room.built === false || !ROOMS[room.type].power) continue;
          const on = Math.sin(now * (11 + (room.id % 5)) + room.id * 2.7);
          if (on < 0.9 || !inView(room.c * C, room.r * C, room.w * C + 40)) continue;
          g.strokeStyle = `rgba(140,190,255,${Math.min(1, (on - 0.9) * 6) * wxVis})`;
          g.strokeRect(room.c * C + 2, room.r * C + 2, room.w * C - 4, room.h * C - 4);
        }
      }
    }
    function draw() {
      frameNo++;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBackdrop();
      if (!M) return;
      for (const F of M.sides) derive(F);
      worldTransform();
      const a = toWorld(0, 0);
      const b = toWorld(cw, ch);
      const v = { x0: a.x - 50, y0: a.y - 50, x1: b.x + 50, y1: b.y + 50 };
      cull = v;
      drawFog(false);
      for (const F of M.sides) drawFortress(F);
      drawDecals();
      // Wreckage rides above the weather while the grapples can still go for it (the opening ceasefire, a lull's warning): a pod
      // the player is told about must be seen. In a lull the grapples are reeled in, and it stays under the weather with the rest.
      const wreckOver = !!(wxKind && M.wx && !B.lullOn(M));
      if (!wreckOver) drawWreck();
      drawBlimps();
      drawShots();
      drawParts();
      updateWx(frameDt);
      if (wxVis > 0.003 && wxKind) drawWeatherVeil(wxNow());
      if (wreckOver) drawWreck();
      drawFog(true);
      drawDepth(v);
      drawMarkers();
      drawScreenFx();
    }

    /** One hold on the minimap (its own frame, mirrored for the far side): its rock and dug cells, then its rooms. With dug set, only what is dug out and built: the part the weather lifts off. */
    function miniHold(F, dug, flat) {
      gm.save();
      if (F.side === 1) gm.transform(-1, 0, 0, 1, WORLD_W, 0);
      if (!dug) {
        gm.fillStyle = '#3a302a';
        gm.fillRect(-200, GROUND_Y, 200, BOTTOM_Y);
      }
      for (let r = 0; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const kd = F.kind[B.idx(c, r)];
          if (kd === STONE && !dug) gm.fillStyle = '#3a302a';
          else if (kd === OPEN) gm.fillStyle = flat || '#121014';
          else continue;
          gm.fillRect(c * C, r * C, C + 1, C + 1);
        }
      }
      for (const room of F.rooms) {
        gm.fillStyle = flat || (room.type === 'core' ? '#46e8ff' : ROOMS[room.type].cat === 'weapons' ? (F.side ? '#ff5a5a' : '#ffd34a') : '#7d8796');
        gm.fillRect(room.c * C, room.r * C, room.w * C, room.h * C);
      }
      gm.restore();
    }
    function drawMini() {
      const W = mini.width;
      const H = mini.height;
      const k = W / (WORLD_W + 400);
      const oy = 6;
      gm.setTransform(1, 0, 0, 1, 0, 0);
      gm.fillStyle = '#07070a';
      gm.fillRect(0, 0, W, H);
      gm.setTransform(k, 0, 0, k, 200 * k, oy);
      for (const F of M.sides) miniHold(F, false);
      if (wxVis > 0.01 && wxKind) {
        // The weather over the whole map, as in the main view: your hold shows through it, theirs only as much as the kind allows.
        const v = WX_VEIL[wxKind];
        gm.globalAlpha = wxVis;
        gm.fillStyle = `rgb(${v[0]},${v[1]},${v[2]})`;
        gm.fillRect(-200, 0, WORLD_W + 400, BOTTOM_Y + 200);
        gm.globalAlpha = wxVis * (1 - WX_INSIDE[wxKind]);
        miniHold(M.sides[0], true);
        const see = wxGlimpse(wxKind, wxNow());
        if (see > 0) {
          gm.globalAlpha = wxVis * see;
          miniHold(M.sides[1], true);
        }
        if (wxKind === 'gale') {
          // a gale leaves only the dark shape of their hold, as in the main view
          gm.globalAlpha = wxVis * 0.55;
          miniHold(M.sides[1], true, 'rgb(14,9,5)');
        }
        if (wxKind === 'eclipse' && bakes[1]) {
          // their lamps, as in the main view: points of light, not their rooms
          gm.globalAlpha = wxVis;
          gm.fillStyle = '#ffcf7a';
          for (const l of bakes[1].lamps) gm.fillRect(WORLD_W - l.x - 16, l.y - 16, 32, 32);
        }
        gm.globalAlpha = 1;
      }
      gm.fillStyle = '#ffd27a';
      for (const p of M.shots) gm.fillRect(p.x - 15, p.y - 15, 30, 30);
      for (const b of M.blimps) {
        gm.fillStyle = b.owner === 0 ? '#9fe8ff' : '#ff7a6a';
        gm.fillRect(b.x - 70, b.y - 26, 140, 52);
      }
      const a = toWorld(0, 0);
      const b = toWorld(cw, ch);
      gm.strokeStyle = 'rgba(255,255,255,0.75)';
      gm.lineWidth = 2 / k;
      gm.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }

    // ================================================================ rules helpers for the UI
    const F0 = () => M.sides[0];
    function selectedRoom() {
      if (!selected || selected.plan || selected.fix != null || !M) return null;
      return M.sides[selected.side].byId.get(selected.id) || null;
    }
    function roomState(F, room) {
      const s = ROOMS[room.type];
      if (F.idle == null) derive(F);
      if (room.build > 0) return { text: `Building, ${Math.ceil(room.build)} s left`, lvl: 'info' };
      if (room.burn > 0) return { text: `On fire, ${Math.ceil(room.burn)} s left: it burns through armour, and crew inside put it out twice as fast`, lvl: 'bad', icon: 'fire' };
      if (room.stun > 0) return { text: `Stopped by a pulse, back in ${Math.ceil(room.stun)} s: no power, no work, no fire`, lvl: 'bad', icon: 'stun' };
      if (room.type === 'core' && room.cut) return { text: 'Cut off: none of the crew can walk to the core. Its stores are out of reach and it cannot be mended. Use the button below to lay ladders back to it.', lvl: 'bad', icon: 'blocked' };
      if (room.type === 'core') return F.starving ? { text: 'Crew going hungry', lvl: 'bad', icon: 'hungry' } : { text: 'Holding', lvl: 'ok' };
      if (!room.enabled) return { text: 'Switched off', lvl: 'warn', icon: 'off' };
      if (room.cut && (s.crew || s.store)) return { text: `Cut off: nobody can walk to it from the rest of the hold. A shell has probably broken the floor of a walkway. Use the button below to lay ladders across the gap.`, lvl: 'bad', icon: 'blocked' };
      if (room.status === 'ceasefire' && M.ceasefire <= 0 && M.wx && B.lullOn(M) && (s.cat === 'weapons' || s.intercept || room.type === 'grapple')) {
        // The weather holds the guns and gun crews go to other work: say that, not that nobody has come.
        if (room.type === 'grapple') return { text: `Reeled in until ${WX_THE[M.wx.kind]} passes`, lvl: 'ok' };
        return { text: `${statusText(room)}${room.staffed ? '' : '. The crew are on other work until it clears'}`, lvl: 'ok' };
      }
      if (!room.staffed && s.crew) return { text: `No crew at it yet: posts go to the most needed rooms first`, lvl: 'bad', icon: 'crew' };
      if (s.mount === 'face' && !B.canSee(F, room)) return { text: 'Blocked: needs open air on the chasm side', lvl: 'bad', icon: 'blocked' };
      if (s.cat === 'weapons' && room.status === 'no ammo') return { text: `Out of ${Object.keys(s.ammo).join(' and ')}`, lvl: 'bad', icon: 'ammo' };
      if (s.power && F.power.ratio < 0.9) return { text: `Short of power: working at ${Math.round(F.power.ratio * 100)}%`, lvl: 'warn', icon: 'power' };
      if (F.starving) return { text: 'Crew hungry: half speed', lvl: 'warn', icon: 'hungry' };
      if (s.cat === 'weapons' || s.intercept) return { text: statusText(room), lvl: room.status === 'no target' ? 'warn' : 'ok' };
      if (s.battery) {
        const pw = F.power;
        if (pw.flow < -0.05) return { text: `Powering the hold: ${Math.round(pw.stored)} of ${pw.cap} left (−${fmt1(-pw.flow)}/s)`, lvl: 'warn', icon: 'power' };
        if (pw.flow > 0.05) return { text: `Charging: ${Math.round(pw.stored)} of ${pw.cap} (+${fmt1(pw.flow)}/s)`, lvl: 'ok' };
        if (pw.stored >= pw.cap - 0.5) return { text: `Full: ${pw.cap} stored`, lvl: 'ok' };
        if (pw.stored <= 0.5) return { text: 'Empty: no spare power to store', lvl: 'warn' };
        return { text: `Holding ${Math.round(pw.stored)} of ${pw.cap}`, lvl: 'ok' };
      }
      if (s.mess) return { text: `Serving: new hands arrive every ${Math.round(B.ARRIVE / (1 + B.bonusOf(F, 'mess', 'arrive')))} s, not ${B.ARRIVE}`, lvl: 'ok' };
      if (s.assembly) return { text: `Running: builds go up ${Math.round(B.bonusOf(F, 'assembly', 'build') * 100)}% faster`, lvl: 'ok' };
      if (s.ward) {
        const n = room.sleepers || 0;
        return n ? { text: `Healing ${n} of ${s.ward.beds} cots: ${fmt1(s.ward.rate * room.eff + 0.5)} HP a second each`, lvl: 'ok' } : { text: `Ready: ${s.ward.beds} free cots for crew hurt below ${Math.round(B.WARD_BELOW * 100)}%`, lvl: 'ok' };
      }
      if (s.drone) {
        const o = room.mend && F.byId.get(room.mend);
        if (o) return { text: `Mending ${ROOMS[o.type].name}: ${fmt1(s.drone.rate * room.eff)} HP a second`, lvl: 'ok' };
        if (room.mendWhy === 'keep') return { text: `Holding back: repairs leave ${B.REPAIR_KEEP} alloy in the stores for building`, lvl: 'warn' };
        if (room.mendWhy === 'alloy') return { text: 'Short of alloy: the stores cannot pay for repairs', lvl: 'warn' };
        return { text: `Nothing to mend within ${s.drone.range} cells`, lvl: 'ok' };
      }
      if (s.yard) {
        if (!B.barracksFor(F)) return { text: 'No working Barracks: nobody is drilled until one stands', lvl: 'warn' };
        return { text: `Working: recruits drill in ${Math.round(B.DRILL_TIME / (1 + (s.yard.rate - 1) * room.eff))} s, not ${B.DRILL_TIME}, and finish as veterans of ${B.SOLDIER_HP + B.VET_HP}`, lvl: 'ok' };
      }
      if (s.feed) {
        if (room.feedWhy === 'none') return { text: `No gun within ${s.feed.range} cells to feed`, lvl: 'warn' };
        if (room.feedWhy === 'empty') return { text: 'Empty: haulers will stock it, and the guns wait on them', lvl: 'warn' };
        if (room.feed > 0) return { text: `Feeding: ${fmt1(s.feed.rate * room.eff)} rounds a second to guns within ${s.feed.range} cells`, lvl: 'ok' };
        return { text: `Ready: every gun within ${s.feed.range} cells is full`, lvl: 'ok' };
      }
      if (s.decoy) {
        const w = B.targetWeight(F, room, 3);
        const seen = F.stats.beaconsLost || 0;
        return { text: w <= B.DECOY_FLOOR ? `The enemy has seen through ${seen} of them: no pull left (${w})` : seen ? `Drawing own-pick fire: pull ${w} (they have seen through ${seen})` : `Drawing own-pick fire: pull ${w}`, lvl: w <= B.DECOY_FLOOR ? 'warn' : 'ok' };
      }
      if (s.sentry) return { text: room._ft != null && M.time - room._ft < 1.5 ? 'Firing on a raider' : 'On watch: shoots any raider it can walk to', lvl: 'ok' };
      if (s.sensor) {
        const ev = M.ev;
        if (!ev) return { text: 'Listening: this siege has no tremors', lvl: 'ok' };
        if (ev.phase === 'quake') return { text: 'Tremor: the ground is shaking', lvl: 'warn' };
        if (ev.phase === 'warn' && ev.told[F.side]) return { text: `Tremor in ${Math.max(0, Math.ceil(ev.strike - M.time))} s`, lvl: 'warn' };
        return { text: `Listening: a tremor is announced ${s.sensor.warn} s ahead`, lvl: 'ok' };
      }
      if (s.mesh) return { text: `Laid: raiders dig at ${Math.round(s.mesh.slow * 100)}% speed within ${s.mesh.r} cells`, lvl: 'ok' };
      if (s.shield) {
        if (room.shDown > 0) return { text: `Field broken, back in ${Math.ceil(room.shDown)} s: it restarts from empty`, lvl: 'bad', icon: 'power' };
        if (room.shield >= s.shield.cap - 0.5) return { text: `Field full: ${s.shield.cap}`, lvl: 'ok' };
        if (room.shield > 0 && room.shDelay > 0) return { text: `Field ${Math.round(room.shield)} of ${s.shield.cap}: holding, charging in ${Math.ceil(room.shDelay)} s`, lvl: 'warn' };
        return { text: `Field ${Math.round(room.shield)} of ${s.shield.cap}: charging`, lvl: 'warn' };
      }
      if (room.status && room.status !== 'working') {
        const st = room.status;
        const bad = /^needs|full/.test(st);
        if (st === 'ceasefire' && M.wx && B.lullOn(M)) return { text: `Reeled in until ${WX_THE[M.wx.kind]} passes`, lvl: 'ok' };
        return { text: st === 'shelves full' ? 'Shelves full: haulers or a Depot needed' : st[0].toUpperCase() + st.slice(1), lvl: bad ? 'warn' : 'ok' };
      }
      return { text: 'Working', lvl: 'ok' };
    }
    const INTERCEPT_NAME = { missile: 'missiles', cluster: 'cluster rounds', emp: 'pulse rounds', fire: 'fire shells', bomblet: 'bomblets' };
    function effectLine(type) {
      const s = ROOMS[type];
      const parts = [];
      if (s.gen) parts.push(`${s.gen} power${s.genDepth ? `, +${s.genDepth} per row deep` : ''}`);
      if (s.in) for (const k in s.in) parts.push(`−${fmt1(s.in[k] * 60)} ${k}/min`);
      if (s.out) for (const k in s.out) parts.push(`+${fmt1(s.out[k] * 60)} ${k}/min`);
      if (s.vein) parts.push(`+${fmt1(s.vein * 60)} more per touching ore vein`);
      if (s.beds) parts.push(`${s.beds} bunks`);
      if (s.drill) parts.push(`drills soldiers: ${costText(B.KIT)} each`);
      if (s.store) parts.push('raises every storage limit');
      if (type === 'grapple') parts.push('catches wreckage: scrap, crystal, alloy');
      if (s.repair) parts.push(`mends ${s.repair} HP/s using alloy`);
      if (s.range) parts.push(`range ${s.range}`);
      if (s.intercept) {
        const ic = s.intercept;
        parts.push(ic.kinds ? `shoots down ${ic.kinds.map((k) => INTERCEPT_NAME[k] || k).join(', ')} only` : `shoots down any shell or missile${ic.blimps ? ' and blimps' : ''}`);
        parts.push(`${ic.volley > 1 ? `${ic.volley} shots` : 'one shot'} every ${s.cool} s`);
        if (ic.mul > 1) parts.push(`×${ic.mul} the usual odds`);
        if (ic.hit) parts.push(`${ic.hit} damage to a blimp a hit`);
      }
      if (s.dmg) parts.push(`${s.dmg} damage${s.salvo ? ` ×${s.salvo}` : ''} every ${s.reload} s`);
      if (s.ammo) for (const k in s.ammo) parts.push(`${s.ammo[k]} ${k === 'shells' ? (s.ammo[k] > 1 ? 'shells' : 'shell') : 'missile'} a shot`);
      if (s.pen > 1) parts.push(`pierces ${s.pen} cells`);
      if (s.stun) parts.push(`stops every room within ${s.stun.r} cells for ${s.stun.t} s, through rock`);
      if (s.burn) parts.push(`sets rooms alight for ${s.burn} s: burns through armour`);
      if (s.arc) parts.push(`ignores armour, then arcs to the ${s.arc.chain} nearest rooms and stops them for ${s.arc.stun} s`);
      if (s.splash) parts.push('splash');
      if (s.cap) parts.push(`no single hit takes more than ${s.cap}: fire and arcs ignore it`);
      if (s.shield) parts.push(`field over rooms within ${s.shield.r} cells: ${s.shield.cap} charge, +${s.shield.regen}/s once ${s.shield.delay} s unhit, ${s.shield.down} s down when broken, a pulse costs ${s.shield.pulse} and a fire shell ${s.shield.fire}`);
      if (s.decoy) parts.push('draws guns that pick their own mark; aimed shots ignore it; fades as the enemy shoots some down');
      if (s.sentry) parts.push(`shoots a raider it can walk to within ${s.sentry.range} cells: ${s.sentry.hit} every ${s.sentry.cool} s, no crew or ammo`);
      if (s.sensor) parts.push(`no crew: a tremor is announced ${s.sensor.warn} s before it strikes instead of ${B.BASE_WARN}; sensors do not stack`);
      if (s.mesh) parts.push(`raiders digging within ${s.mesh.r} cells work at ${Math.round(s.mesh.slow * 100)}% speed; meshes do not stack`);
      if (s.battery) parts.push(`stores ${s.battery.cap} power, ${s.battery.rate} a second in or out; banks share one pool`);
      if (s.ward) parts.push(`${s.ward.beds} cots, no crew: crew hurt below ${Math.round(B.WARD_BELOW * 100)}% mend ${fmt1(s.ward.rate + 0.5)} HP a second, not 0.5, until well; not in a raid`);
      if (s.drone) parts.push(`mends the most damaged room within ${s.drone.range} cells, ${s.drone.rate} HP a second (a crew member does ${B.REPAIR_RATE}) for ${Math.round(1 / B.REPAIR_COST)} HP to the alloy; leaves rooms a crew member is mending`);
      if (s.yard) parts.push(`no crew: recruits drill ${s.yard.rate}x as fast while it is powered and finish as veterans with ${B.VET_HP} more health; needs a working Barracks; yards do not stack`);
      if (s.feed) parts.push(`holds ${s.feed.cap.shells} shells and ${s.feed.cap.missiles} missiles; loads guns within ${s.feed.range} cells ${s.feed.rate} rounds a second with no hauling`);
      if (s.depthGain) parts.push(`+${Math.round(s.depthGain * 100)}% for every row below the lip`);
      if (s.mess) parts.push(`new hands arrive ${Math.round(s.mess.arrive * 100)}% faster; halls do not stack`);
      if (s.assembly) parts.push(`every build goes up ${Math.round(s.assembly.build * 100)}% faster; lines do not stack`);
      parts.push(`${s.hp} HP`);
      return parts.join(' · ');
    }
    function specLine(type) {
      const s = ROOMS[type];
      const bits = [`${s.w}×${s.h}`];
      bits.push(s.crew ? `crew ${s.crew}` : 'no crew');
      if (s.power) bits.push(`power ${s.power}`);
      return bits.join(' · ');
    }
    function mountLine(type) {
      const s = ROOMS[type];
      return MOUNT_TEXT[s.mount] + (s.deep ? ', underground only' : '');
    }
    function costNodes(cost) {
      return Object.entries(cost).map(([k, v]) => h('span', { class: `bh-cost bh-cost--${k}` }, h('i', { style: `background:${RES_INFO[k].color}` }), String(v)));
    }
    function costText(cost) {
      return Object.entries(cost)
        .map(([k, v]) => `${v} ${k}`)
        .join(', ');
    }
    function advice() {
      const F = F0();
      derive(F);
      const out = [];
      const n = (t) => F.rooms.filter((r) => r.type === t).length;
      const guns = F.rooms.filter((r) => ROOMS[r.type].cat === 'weapons');
      // First, so the five-line cut never drops them: the crew cannot reach the core, or a source of water or food.
      const core0 = F.byId.get(F.coreId);
      if (core0 && core0.cut) out.push({ lvl: 'bad', text: 'Your Command Core is cut off from the crew: its stores are out of reach and it cannot be mended. Open it to lay ladders back to it.' });
      const cutSource = F.rooms.find((r) => r.built && r.cut && ROOMS[r.type].out && (ROOMS[r.type].out.water || ROOMS[r.type].out.food));
      if (cutSource) {
        const item = ROOMS[cutSource.type].out.water ? 'water' : 'food';
        out.push({ lvl: 'bad', text: `Your ${ROOMS[cutSource.type].name} is cut off: its ${item} is stranded. Lay a Ladder in the gap in its walkway.` });
      }
      // Then thirst and hunger: what the crew can reach: stock in cut-off rooms and output of cut-off rooms do not count, and the crew drink and eat too.
      const runsDry = (k, hint) => {
        const stock = F.stock[k] - ((F.stranded && F.stranded[k]) || 0);
        const net = ((F.prodOk && F.prodOk[k]) || 0) - F.use[k] - F.crew.length * (k === 'water' ? B.THIRST : B.HUNGER);
        if (net < -0.001 && stock / -net < 240) {
          const left = stock / -net;
          return { lvl: left < 90 || stock < 20 ? 'bad' : 'warn', text: `${k === 'water' ? 'Water runs dry' : 'Food runs out'} in ${fmtTime(left)}. ${hint}` };
        }
        return null;
      };
      const dryW = runsDry('water', 'Build a Mist Condenser on the cliff face.');
      if (dryW) out.push(dryW);
      const dryF = runsDry('food', 'Build a Fungus Vat.');
      if (dryF) out.push(dryF);
      if (M.ceasefire > 0 && M.wx) out.push({ lvl: 'info', text: WX_OPEN[M.wx.open] });
      if (M.ceasefire > 0) out.push({ lvl: M.ceasefire < 60 ? 'warn' : 'info', text: `Ceasefire: ${fmtTime(M.ceasefire)} left. Get guns on the cliff face before it ends.` });
      if (F.raid.length) out.push({ lvl: 'bad', text: `${F.raid.length} raider${F.raid.length > 1 ? 's' : ''} in your hold${F.soldiers ? `: ${F.soldiers} soldier${F.soldiers > 1 ? 's' : ''} on the way` : ' and no soldiers. Drill some at a Barracks.'}` });
      for (const b of M.blimps) {
        const eta = Math.ceil(B.blimpEta(M, b));
        if (b.owner === 1) {
          const flak = F.rooms.filter((r) => ROOMS[r.type].intercept && ROOMS[r.type].intercept.blimps && r.built && r.eff > 0).length;
          out.push({ lvl: 'bad', text: `Enemy blimp ${b.phase === 'fly' ? `lands in ${eta} s` : b.phase === 'hang' ? 'is unloading' : 'is leaving'}, ${b.cargo.length} aboard. ${flak ? `${flak} flak gun${flak > 1 ? 's' : ''} ready.` : B.unlocked(F, 'flak') ? 'No flak: build Flak Points on the cliff face.' : 'Keep soldiers at the Barracks.'}` });
        } else out.push({ lvl: 'info', text: `Your blimp ${b.phase === 'fly' ? `lands in ${eta} s` : b.phase === 'hang' ? 'is unloading' : 'is heading home'}.` });
      }
      const digging = M.sides[1].raid.filter((rd) => rd.owner === 0).length;
      if (digging) out.push({ lvl: 'info', text: `${digging} of your raider${digging > 1 ? 's are' : ' is'} in their hold. No orders: they dig down and go for crew and the most valuable rooms.` });
      const hurtCrew = F.crew.filter((cr) => cr.hp < B.maxHp(cr) * B.WARD_BELOW).length;
      if (hurtCrew >= 2 && B.unlocked(F, 'sickbay') && !n('sickbay')) out.push({ lvl: 'info', text: `${hurtCrew} crew are badly hurt and mending half a point a second. A Sickbay (Life) mends them ${fmt1((ROOMS.sickbay.ward.rate + 0.5) / 0.5)} times as fast.` });
      if (F.starving) out.push({ lvl: 'bad', text: 'Your crew are out of food or water. Everything runs at half speed, and crew lose health and die if water or food does not come.' });
      if (M.sides[1].easing) out.push({ lvl: 'info', text: `You are far behind, so on Easy the enemy eases off until you catch up: its guns load at half speed and it sends no blimps.` });
      if (B.repairFree(F) < 1 && F.rooms.some((r) => r.built && r.type !== 'core' && r.hp < ROOMS[r.type].hp * 0.85)) out.push({ lvl: 'info', text: `Repairs are waiting: they leave ${B.REPAIR_KEEP} alloy in the stores for building. The core is always mended.` });
      if (F.power.demand > F.power.supply + 0.01 && F.power.flow < -0.05 && F.power.ratio >= 0.999) {
        out.push({ lvl: 'warn', text: `Running on batteries: ${Math.round(F.power.stored)} left, about ${Math.ceil(F.power.stored / -F.power.flow)} s at this draw. Build more power.` });
      } else if (F.power.demand > F.power.supply + 0.01) out.push({ lvl: 'bad', text: `Power short (${fmt1(F.power.supply)} made, ${fmt1(F.power.demand)} wanted). Build a Geotherm Tap: deeper ones make more.` });
      if (Object.keys(B.TECH).some((id) => !F.tech[id])) {
        const node = F.project && B.TECH[F.project];
        if (!n('lab') && !n('institute')) out.push({ lvl: 'info', text: 'Build a Research Lab (Industry) to unlock new rooms and guns. R shows the research tree.' });
        else if (node) out.push({ lvl: 'info', text: `Researching ${node.name}: ${Math.floor(((F.tprog[node.id] || 0) / node.cost) * 100)}%${node.crystal ? ' (burns crystal)' : ''}. R opens the tree to pick something else.` });
      }
      if (F.crack && F.crack.some((v) => v > 0)) out.push({ lvl: 'bad', text: 'A ceiling is cracking! Prop it with a Support Beam (Structure) before it caves in.' });
      if (F.marks.some((i) => F.unsafe && F.unsafe[i])) out.push({ lvl: 'warn', text: 'Some marked rock is too wide to dig safely. Add Support Beams: rock ceilings only hold two cells from a beam or wall.' });
      if (!n('foundry')) out.push({ lvl: 'warn', text: 'Build a Foundry (Industry). It turns ore into alloy, and alloy builds everything.' });
      if (!n('mine') && !n('grapple')) out.push({ lvl: 'warn', text: 'No steady ore: build a Mine Shaft in the rock, or a Grapple Arm on the cliff face.' });
      const idle = F.rooms.filter((r) => r.build === 0 && r.enabled && !r.staffed && ROOMS[r.type].crew).length;
      if (idle && F.crew.length >= F.beds) out.push({ lvl: 'warn', text: `${idle} room${idle > 1 ? 's have' : ' has'} no crew. Build a Bunkhouse: new crew arrive while there are spare bunks.` });
      if (!guns.length) out.push({ lvl: M.ceasefire > 0 && M.ceasefire < 90 ? 'bad' : 'info', text: 'No guns yet. Autocannons are cheap and fire shells, which a Shell Works makes.' });
      else if (guns.some((r) => r.status === 'no ammo')) out.push({ lvl: 'bad', text: 'Guns are out of ammo. Shell Works make shells; a Missile Fab makes missiles.' });
      if (guns.some((r) => r.status === 'blocked')) out.push({ lvl: 'warn', text: 'A gun is walled in. Face rooms need open air on the chasm side.' });
      if (M.wreck.some((p) => p.rare && !p.snag && p.side === 0)) out.push({ lvl: 'info', text: n('grapple') ? 'A rare piece of wreckage is rising: click it to send a grapple before it climbs out of reach.' : 'Wreckage is rising from the valley. A Grapple Arm can catch it.' });
      if (M.wx && M.ceasefire <= 0) {
        // Weather lines go after the urgent ones, so a raid or a dry store is never pushed off the list.
        const wl = [];
        const w = M.wx;
        if (w.phase === 'warn') wl.push({ lvl: 'warn', text: `${WX_RISING[w.kind]}: the guns fall silent in ${Math.max(1, Math.ceil(w.start - M.time))} s. Blimps turn home.` });
        else if (w.phase === 'on') {
          const left = B.quietLeft(M);
          wl.push({ lvl: 'info', text: `${WX_NAME[w.kind]}: guns silent for ${fmtTime(left)}. Repairs cost no alloy now.` });
          if (guns.length && left > 45) wl.push({ lvl: 'info', text: 'Gun crews have gone to other work until it clears.' });
          if (WX_EXTRA[w.kind]) wl.push({ lvl: 'info', text: WX_EXTRA[w.kind] });
        }
        if (w.boon === 'rich') wl.push({ lvl: 'info', text: `A rich seam: mines dig twice the ore for ${fmtTime(w.boonEnd - M.time)}.` });
        else if (w.boon === 'dew') wl.push({ lvl: 'info', text: `Dew rain: condensers make double water for ${fmtTime(w.boonEnd - M.time)}.` });
        let at = out.length;
        while (at > 0 && out[at - 1].lvl !== 'bad') at--;
        out.splice(at, 0, ...wl);
      }
      if (out.length < 2) out.push({ lvl: 'info', text: 'Click their rooms across the chasm to aim every gun at one, or select a gun to give it its own target.' });
      return out.slice(0, 5);
    }

    // ================================================================ panel
    let live = [];
    const liveText = (fn, cls) => {
      const el = h('span', { class: cls || '' }, fn());
      live.push(() => {
        const v = fn();
        if (el.textContent !== v) el.textContent = v;
      });
      return el;
    };
    const refreshLive = () => {
      for (const f of live) f(); // a click should show at once, even while the game is paused
    };
    const liveBar = (fn) => {
      const fill = h('i');
      const el = h('span', { class: 'bh-bar' }, fill);
      const upd = () => {
        const v = clamp(fn(), 0, 1);
        fill.style.width = `${(v * 100).toFixed(1)}%`;
        el.classList.toggle('is-low', v < 0.3);
        el.classList.toggle('is-mid', v >= 0.3 && v < 0.6);
      };
      upd();
      live.push(upd);
      return el;
    };
    const row = (label, value) => h('div', { class: 'bh-row' }, h('span', { class: 'bh-row__label' }, label), value);
    const btn = (label, onclick, opts = {}) => h('button', { type: 'button', class: `bh-btn${opts.primary ? ' bh-btn--primary' : ''}${opts.danger ? ' bh-btn--danger' : ''}`, onclick, title: opts.title || label, disabled: !!opts.disabled }, label);
    /** A gun's or flak's status line: while a lull is on it holds fire for the weather, not the opening ceasefire. */
    function statusText(room) {
      if (room.status === 'ceasefire' && M.ceasefire <= 0 && M.wx && B.lullOn(M)) return `Ready, holding fire for ${WX_THE[M.wx.kind]}`;
      return STATUS_TEXT[room.status] || 'Ready';
    }
    function liveState(F, room) {
      const el = h('p', { class: 'bh-state' });
      const upd = () => {
        const st = roomState(F, room);
        if (el.textContent !== st.text) el.textContent = st.text;
        el.dataset.lvl = st.lvl;
      };
      upd();
      live.push(upd);
      return el;
    }

    function renderCtx() {
      live = [];
      if (!M) return ctxEl.replaceChildren();
      let parts;
      if (mode === 'build' && buildType) parts = ctxBuild(buildType);
      else if (mode === 'dig') parts = ctxDig();
      else if (mode === 'target') parts = ctxTarget();
      else if (selected && selected.plan) parts = ctxPlan(selected.plan);
      else if (selected && selected.fix != null) parts = ctxFix(selected.fix);
      else if (selectedRoom()) parts = selected.side === 0 ? ctxRoom(F0(), selectedRoom()) : ctxFoe(selectedRoom());
      else parts = ctxAdvice();
      ctxEl.replaceChildren(...parts.filter(Boolean));
    }
    function head(type, sub) {
      return h('div', { class: 'bh-ctx__head', style: `--acc:${ACCENT[type]}` }, h('span', { class: 'bh-ctx__title' }, ROOMS[type].name), sub ? h('span', { class: 'bh-ctx__sub' }, sub) : null);
    }
    function ctxBuild(type) {
      const s = ROOMS[type];
      const place = liveText(() => {
        if (!ghost) return 'Point at your hold to place it.';
        if (!ghost.ok) return ghost.why;
        if (ghost.cells.length) return `Click to plan it: your crew dig ${ghost.cells.length} cell${ghost.cells.length > 1 ? 's' : ''}, then it builds.`;
        if (!ghost.afford) return `Short of ${missingRes(F0(), type)}: click to plan it, and it builds when you can pay.`;
        return 'Click to build.';
      }, 'bh-place');
      return [
        head(type, h('span', { class: 'bh-ctx__cost' }, costNodes(s.cost))),
        h('p', { class: 'bh-text' }, s.text),
        h('p', { class: 'bh-facts' }, effectLine(type)),
        h('p', { class: 'bh-facts' }, `${specLine(type)} · ${mountLine(type)}`),
        place,
        h('p', { class: 'bh-small' }, 'Green dots fit now; amber ones need digging first. Right-click or Esc to stop.'),
      ];
    }
    function ctxDig() {
      return [
        h('div', { class: 'bh-ctx__head', style: '--acc:#ffcf4a' }, h('span', { class: 'bh-ctx__title' }, 'Dig')),
        h('p', { class: 'bh-text' }, 'Drag over rock to mark it; drag over marked rock to clear it. Crew who are not running a room dig, and so does the core’s drone. Rock must touch your tunnels to be dug.'),
        h('p', { class: 'bh-text' }, 'Orange veins give 6 ore; cyan crystal gives 2 crystal. A Mine Shaft beside ore veins bores faster.'),
        row('Diggers', liveText(() => `${F0().diggers}`)),
        row('Marked', liveText(() => `${F0().marks.filter((i) => F0().mark[i] && F0().kind[i] === STONE).length} cells`)),
        h('div', { class: 'bh-actions' }, btn('Clear all marks', () => {
          const F = F0();
          for (const i of [...F.marks]) if (!F.plans.some((p) => p.cells.includes(i))) B.setMark(F, i % GW, (i / GW) | 0, false);
        })),
      ];
    }
    function ctxTarget() {
      const n = targeting ? targeting.length : 0;
      return [
        h('div', { class: 'bh-ctx__head', style: '--acc:#ff5a5a' }, h('span', { class: 'bh-ctx__title' }, 'Choose a target')),
        h('p', { class: 'bh-text' }, `Click one of their rooms, or a rock cell to blast a way in. ${n === 1 ? 'This gun' : `${n} guns`} will keep firing at it until it is gone.`),
        h('div', { class: 'bh-actions' }, btn('Cancel', () => {
          setMode('select');
          frameView('home');
        })),
      ];
    }
    function ctxPlan(plan) {
      const F = F0();
      const s = ROOMS[plan.type];
      const parts = [
        head(plan.type, 'Blueprint'),
        h('p', { class: 'bh-text' }, s.text),
        row('Status', liveText(() => {
          const left = plan.cells.filter((i) => F.kind[i] === STONE).length;
          if (left) return `Digging, ${left} cell${left > 1 ? 's' : ''} to go`;
          if (plan.status === 'queued') {
            const q = B.planQueue(F, plan);
            // What it still lacks, not what the core lacks: the core may hold enough for this one alone.
            const need = B.planNeeds(plan);
            const short = Object.keys(need).filter((k) => need[k] - (plan.inc[k] || 0) > 0).join(' and ') || 'supplies';
            return `Queued: ${q.ahead} blueprint${q.ahead === 1 ? '' : 's'} ahead take${q.ahead === 1 ? 's' : ''} the ${short} first`;
          }
          return plan.status === 'building' || canAfford(F, plan.type) ? 'Building' : `Waiting for ${missingRes(F, plan.type)}`;
        })),
        row('Cost', h('span', {}, costNodes(s.cost))),
      ];
      // Rooms are supplied in the order they were laid; these change it. Ladders, beams and plates always go first.
      if (!isFixType(plan.type)) {
        parts.push(row('Queue', liveText(() => {
          const q = B.planQueue(F, plan);
          return q.of > 1 ? `${ordinal(q.ahead + 1)} of ${q.of} room blueprints` : 'The only room blueprint';
        })));
      }
      const acts = [];
      if (!isFixType(plan.type) && F.plans.filter((p) => !isFixType(p.type)).length > 1) {
        acts.push(btn('Build next', () => (B.movePlan(F, plan, true), renderCtx()), { title: 'Supply and build this before the other room blueprints' }));
        acts.push(btn('Move to back', () => (B.movePlan(F, plan, false), renderCtx()), { title: 'Let the other room blueprints go first' }));
      }
      acts.push(btn('Cancel blueprint', () => {
        B.cancelPlan(F, plan);
        select(null);
      }, { danger: true }));
      parts.push(h('div', { class: 'bh-actions' }, acts));
      return parts;
    }
    /** The run of ladder cells above and below cell i, top to bottom. */
    function ladderRun(F, i) {
      let top = i;
      while (top - GW >= 0 && F.fix[top - GW] === LADDER) top -= GW;
      const run = [];
      for (let j = top; j < GW * GH && F.fix[j] === LADDER; j += GW) run.push(j);
      return run;
    }
    /** A built ladder, beam or reinforcement: what it is, how it stands, and pulling it out for half its alloy. */
    function ctxFix(i) {
      const F = F0();
      const type = B.fixType(F, i);
      if (!type) return [];
      const s = ROOMS[type];
      const back = Math.floor(s.cost.alloy / 2);
      const hp = () => (type === 'reinforce' ? F.reinf[i] / B.reinfMax(F) : F.fixHp[i] / s.hp);
      const parts = [head(type, 'Structure'), h('p', { class: 'bh-text' }, s.text)];
      parts.push(row('Health', h('span', { class: 'bh-row__bar' }, liveBar(() => clamp(hp(), 0, 1)), liveText(() => `${Math.round(clamp(hp(), 0, 1) * 100)}%`))));
      const holds = type === 'ladder' ? 0 : B.fixHolds(F, i);
      if (type !== 'ladder') parts.push(row('Holds up', h('span', {}, holds ? `${holds} cell${holds > 1 ? 's' : ''} of ceiling` : 'Nothing: safe to remove')));
      const gone = (n) => {
        select(null);
        toast(`Pulled out: +${n * back} alloy back in the core's stores.`, 2200);
      };
      const busy = () => toast('Someone is on that ladder. Try again in a moment.', 2400);
      const acts = [];
      // A beam or plate holding a ceiling up asks twice: the ceiling cracks, then caves in a minute later.
      let armed = false;
      const one = btn(`Remove (+${back} alloy)`, () => {
        if (holds && !armed) {
          armed = true;
          one.textContent = `Confirm: ${holds} cell${holds > 1 ? 's' : ''} of ceiling will crack`;
          setTimeout(() => {
            armed = false;
            if (one.isConnected) one.textContent = `Remove (+${back} alloy)`;
          }, 3000);
          return;
        }
        if (B.removeFix(M, F, i)) gone(1);
        else busy();
      }, { danger: true, title: 'Pull it out: half its alloy comes back' });
      acts.push(one);
      if (type === 'ladder') {
        const run = ladderRun(F, i);
        if (run.length > 1) {
          acts.push(btn(`Remove all ${run.length} (+${run.length * back} alloy)`, () => {
            if (run.some((j) => B.crewOnLadder(F, j))) return busy();
            let n = 0;
            for (const j of run) if (B.removeFix(M, F, j)) n++;
            gone(n);
          }, { danger: true, title: 'Pull out the whole ladder, top to bottom' }));
        }
      }
      parts.push(h('div', { class: 'bh-actions' }, acts));
      return parts;
    }
    /** For a cut-off room: a button that lays the fewest ladders to walk to it again, or says why it cannot. */
    function bridgeBlock(F, room) {
      const s = ROOMS[room.type];
      const wrap = h('div', { class: 'bh-bridge' });
      const note = h('p', { class: 'bh-small' });
      const cost = B.FIX.ladder.cost.alloy;
      let cells = null;
      // Ladders already planned on the way that wait their turn like any other: the button puts them first.
      const slowPlans = () => (B.bridgeCells(F, room, true) || []).map((i) => F.planAt[i] && B.planById(F, F.planAt[i])).filter((p) => p && p.type === 'ladder' && !p.bridge);
      const lay = btn('', () => {
        const now = B.bridgeCells(F, room);
        if (!now) return refreshLive();
        let n = 0;
        for (const i of now) if (B.placePlan(M, F, 'ladder', i % GW, (i / GW) | 0, { first: true, bridge: true }).ok) n++;
        const slow = slowPlans();
        for (const p of slow) {
          p.bridge = true;
          B.movePlan(F, p, true);
        }
        bridgeHint = null;
        if (n) toast(`${n} ${n === 1 ? 'ladder' : 'ladders'} laid to reach the ${s.name}: builders go there first.`, 3500);
        else if (slow.length) toast(`The planned ${slow.length === 1 ? 'ladder' : 'ladders'} to the ${s.name} go first now.`, 3500);
        refreshLive();
      }, { primary: true });
      lay.addEventListener('pointerenter', () => (bridgeHint = cells), { signal });
      lay.addEventListener('pointerleave', () => (bridgeHint = null), { signal });
      lay.addEventListener('focus', () => (bridgeHint = cells), { signal });
      lay.addEventListener('blur', () => (bridgeHint = null), { signal });
      const upd = () => {
        const cut = room.built && room.cut && (s.crew || s.store);
        wrap.hidden = !cut;
        if (!cut) {
          cells = null;
          return;
        }
        cells = B.bridgeCells(F, room);
        let label = '';
        let msg = '';
        if (cells === null) {
          label = `No way across within ${B.BRIDGE_MAX} ladders`;
          msg = 'Lay ladders or dig a path yourself.';
        } else if (!cells.length) {
          const slow = slowPlans().length;
          label = slow ? `Build the planned ${slow === 1 ? 'ladder' : 'ladders'} first` : 'Ladders to reach it are planned';
          msg = slow ? 'They wait their turn now: this puts them ahead of mending the core.' : '';
        } else {
          label = `Lay ${cells.length} ${cells.length === 1 ? 'ladder' : 'ladders'} to reach it (${cells.length * cost} alloy)`;
          msg = 'Builders supply and build them before mending the core.';
        }
        if (lay.textContent !== label) lay.textContent = label;
        lay.title = msg ? `${label}. ${msg}` : label;
        lay.disabled = !cells || (!cells.length && !slowPlans().length);
        if (note.textContent !== msg) note.textContent = msg;
        note.hidden = !msg;
        wrap.dataset.bridge = cells === null ? 'none' : cells.length ? 'lay' : 'planned';
      };
      upd();
      live.push(upd);
      wrap.append(h('div', { class: 'bh-actions' }, lay), note);
      return wrap;
    }
    function ctxRoom(F, room) {
      const s = ROOMS[room.type];
      const parts = [head(room.type, room.type === 'core' ? 'Your heart' : null), liveState(F, room)];
      parts.push(bridgeBlock(F, room)); // hidden unless the room is cut off; the core is too when the crew are all elsewhere
      parts.push(row('Health', h('span', { class: 'bh-row__bar' }, liveBar(() => room.hp / s.hp), liveText(() => `${Math.ceil(room.hp)}/${s.hp}`))));
      if (s.crew) parts.push(row('Crew', liveText(() => `${room.here || 0} of ${s.crew} at work`)));
      parts.push(row(s.store ? 'Stored' : 'Holding', liveText(() => {
        const held = Object.entries(room.inv || {}).filter(([, v]) => v >= 0.5).map(([k, v]) => `${Math.floor(v)} ${k}`).join(', ');
        return (held || 'Nothing') + (s.store ? ` (${Math.floor(B.invTotal(room))}/${s.store})` : '');
      })));
      if (s.gen) parts.push(row('Power made', liveText(() => fmt1(room.staffed || room.type === 'core' ? s.gen + (s.genDepth ? s.genDepth * Math.max(0, room.r - SKY + 0.5) : 0) : 0))));
      if (s.power) parts.push(row('Power used', h('span', {}, String(s.power))));
      if (s.beds) parts.push(row('Bunks', h('span', {}, String(s.beds))));
      if (s.drill) {
        parts.push(row('Soldiers', liveText(() => `${F.soldiers || 0} on strength${F.drilling ? `, ${F.drilling} drilling` : ''}`)));
        const gar = liveText(() => String(F.garrison));
        const less = btn('−', () => (B.setGarrison(F, F.garrison - 1), refreshLive()), { title: 'Wanted soldiers: one fewer' });
        const more = btn('+', () => (B.setGarrison(F, Math.min(F.garrison + 1, B.garrisonMax(F))), refreshLive()), { title: 'Wanted soldiers: one more' });
        parts.push(row('Garrison', h('span', { class: 'bh-step' }, less, gar, more)));
        parts.push(row('Drill', liveText(() => {
          if (!room.enabled) return 'Switched off';
          if (F.garrison <= (F.soldiers || 0) + (F.drilling || 0)) return F.garrison ? 'Garrison full' : 'No garrison wanted';
          if (B.garrisonMax(F) <= (F.soldiers || 0) + (F.drilling || 0)) return `Workers must stay: at least ${B.DRAFT_MIN} or half the crew`;
          const t = F.totals || {};
          for (const k in B.KIT) if ((t[k] || 0) < B.KIT[k]) return `Waiting for ${RES_INFO[k].name.toLowerCase()}`;
          return F.drilling ? 'Drilling' : 'Calling a worker';
        })));
        parts.push(h('p', { class: 'bh-small' }, `A worker drilled for ${B.DRILL_TIME} s becomes a soldier and is issued ${costText(B.KIT)}. Soldiers do no work, but they eat, sleep, and fight raiders in the hold. At least ${B.DRAFT_MIN} workers, or half the crew, always stay at work.`));
        const lessR = btn('−', () => ((raidN = Math.max(1, raidN - 1)), refreshLive()), { title: 'Soldiers to send: one fewer' });
        const moreR = btn('+', () => ((raidN = Math.min(B.BLIMP.cap, raidN + 1)), refreshLive()), { title: 'Soldiers to send: one more' });
        parts.push(row('Raid party', h('span', { class: 'bh-step' }, lessR, liveText(() => String(raidN)), moreR)));
        parts.push(row('Blimp', liveText(() => B.whyNoRaid(M, F, raidN) || `Ready: ${costText(B.BLIMP.cost)}`)));
        parts.push(
          h(
            'div',
            { class: 'bh-actions' },
            btn(
              'Launch raid',
              () => {
                const why = B.whyNoRaid(M, F, raidN);
                if (why) toast(why, 2600);
                else B.launchBlimp(M, F, raidN);
                refreshLive();
              },
              { primary: true, title: `Send ${raidN} soldier${raidN > 1 ? 's' : ''} over the chasm on a blimp` },
            ),
          ),
        );
        parts.push(h('p', { class: 'bh-small' }, `A blimp carries up to ${B.BLIMP.cap} soldiers from the Barracks to the other clifftop (about a minute), where they rope down and dig for the hold. It costs ${costText(B.BLIMP.cost)} and needs the ${B.TECH[B.BLIMP.tech].name} research and the ceasefire over. Their flak can shoot it down with everyone aboard. Raiders get no orders: they dig in and fight. Soldiers who leave on the blimp are replaced from your workers up to the garrison you set, and each replacement costs a kit.`));
      }
      if (s.out) {
        for (const k in s.out) {
          parts.push(row(RES_INFO[k].name, liveText(() => {
            const mul = (s.vein ? 1 + (s.vein / s.out.ore) * B.veinsTouching(F, room) : 1) * (s.depthGain ? 1 + s.depthGain * Math.max(0, room.r - B.SKY) : 1);
            return `+${fmt1(s.out[k] * mul * F.income * room.eff * 60)}/min`;
          })));
        }
      }
      if (s.in) for (const k in s.in) parts.push(row(`${RES_INFO[k].name} in`, liveText(() => `−${fmt1(s.in[k] * room.eff * 60)}/min`)));
      if (s.vein) parts.push(row('Ore veins', liveText(() => `${B.veinsTouching(F, room)} touching`)));
      if (room.type === 'grapple') {
        parts.push(row('Hook', liveText(() => (room.snag ? 'Out after wreckage' : room.eff > 0 ? 'Watching for wreckage' : 'Stopped'))));
        parts.push(h('p', { class: 'bh-small' }, 'Takes small pieces drifting close by itself. Click a pulsing rare piece in the chasm to send it out.'));
      }
      if (s.drone) parts.push(row('Mending', liveText(() => {
        const o = room.mend && F.byId.get(room.mend);
        return o ? `${ROOMS[o.type].name} (${Math.round((o.hp / ROOMS[o.type].hp) * 100)}%)` : room.mendWhy === 'keep' ? 'Holding back' : room.mendWhy === 'alloy' ? 'Short of alloy' : 'Nothing in reach';
      })));
      if (s.ward) parts.push(row('Patients', liveText(() => `${room.sleepers || 0} of ${s.ward.beds} cots`)));
      if (s.yard) parts.push(row('Drill', liveText(() => `${Math.round(B.DRILL_TIME / (1 + (s.yard.rate - 1) * room.eff))} s a recruit (barracks ${B.DRILL_TIME} s)`)));
      if (s.feed) {
        parts.push(row('Shelf', liveText(() => `${Math.floor(room.inv.shells || 0)} of ${s.feed.cap.shells} shells, ${Math.floor(room.inv.missiles || 0)} of ${s.feed.cap.missiles} missiles`)));
        parts.push(row('In reach', liveText(() => {
          const n = F.rooms.filter((o) => o.built && ROOMS[o.type].mag && B.roomDist(room, o) <= s.feed.range).length;
          return `${n} ${n === 1 ? 'gun' : 'guns'}`;
        })));
      }
      if (ROOMS[room.type].intercept) parts.push(row('Shot down', liveText(() => `${F.stats.intercepts} by all flak`)));
      if (s.sensor) parts.push(row('Warning', liveText(() => `${s.sensor.warn} s ahead of a tremor (${B.BASE_WARN} s without one)`)));
      if (s.decoy) parts.push(row('Enemy pull', liveText(() => `${B.targetWeight(F, room, 3)} (a gun is 8 to 15; ${F.stats.beaconsLost || 0} shot down)`)));
      if (s.battery) parts.push(row('Pool', liveText(() => `${Math.round(F.power.stored)} of ${F.power.cap} stored${Math.abs(F.power.flow) > 0.05 ? `, ${F.power.flow > 0 ? '+' : '−'}${fmt1(Math.abs(F.power.flow))}/s` : ''}`)));
      if (s.mess) parts.push(row('New hands', liveText(() => `every ${Math.round(B.ARRIVE / (1 + B.bonusOf(F, 'mess', 'arrive')))} s (${B.ARRIVE} s with no hall)`)));
      if (s.assembly) parts.push(row('Build speed', liveText(() => `+${Math.round(B.bonusOf(F, 'assembly', 'build') * 100)}% on every build`)));
      if (ROOMS[room.type].shield) parts.push(row('Soaked', liveText(() => `${Math.round(room.soaked)} so far`)));
      if (s.store) parts.push(h('p', { class: 'bh-small' }, `Shelves for ${s.store} of anything. Every store raises the hold's limit by that much.`));
      if (s.cat === 'weapons') {
        parts.push(row('Damage', h('span', {}, `${s.dmg}${s.salvo ? ` ×${s.salvo}` : ''} every ${s.reload} s${s.pen > 1 ? `, pierces ${s.pen}` : ''}${s.splash ? ', splash' : ''}`)));
        if (s.ammo) for (const k in s.ammo) parts.push(row('Ammo', liveText(() => `${s.ammo[k]} a shot, ${Math.floor(F.stock[k])} in store`)));
        parts.push(row('Target', liveText(() => targetName(room))));
        parts.push(
          h(
            'div',
            { class: 'bh-actions' },
            btn('Choose target', () => startTargeting([room.id]), { primary: true, title: 'Choose target (T)' }),
            btn('Auto', () => {
              room.target = null;
              renderCtx();
            }, { disabled: !room.target, title: 'Fire at whatever looks most dangerous' }),
          ),
        );
      }
      if (room.type !== 'core') {
        const acts = [];
        if (s.crew || s.power) acts.push(btn(room.enabled ? 'Switch off' : 'Switch on', () => {
          room.enabled = !room.enabled;
          renderCtx();
        }, { title: room.enabled ? 'Free its crew and power for other rooms' : 'Put it back to work' }));
        const refund = Object.fromEntries(Object.entries(s.cost).map(([k, v]) => [k, Math.floor(room.build > 0 ? v : v / 2)]));
        let armed = false;
        const demo = btn(`Demolish`, () => {
          if (!armed) {
            armed = true;
            demo.textContent = `Confirm: get back ${costText(refund) || 'nothing'}`;
            setTimeout(() => {
              armed = false;
              if (demo.isConnected) demo.textContent = 'Demolish';
            }, 3000);
            return;
          }
          B.demolish(M, F, room);
          select(null);
        }, { danger: true });
        acts.push(demo);
        // Beams standing behind the room: say so, and let them be pulled out.
        const beams = [];
        for (let y = room.r; y < room.r + room.h; y++) for (let x = room.c; x < room.c + room.w; x++) if (F.fix[y * GW + x] === BEAM) beams.push(y * GW + x);
        if (beams.length) {
          parts.push(row('Beams behind', h('span', {}, `${beams.length} holding up the roof`)));
          let sure = false;
          const pull = btn('Pull out beams', () => {
            if (!sure) {
              sure = true;
              pull.textContent = 'Confirm: the roof may crack';
              setTimeout(() => {
                sure = false;
                if (pull.isConnected) pull.textContent = 'Pull out beams';
              }, 3000);
              return;
            }
            for (const i of beams) B.removeFix(M, F, i);
            renderCtx();
          }, { danger: true });
          acts.push(pull);
        }
        parts.push(h('div', { class: 'bh-actions' }, acts));
      }
      return parts;
    }
    function targetName(room) {
      const F1 = M.sides[1];
      if (!room.target) {
        const o = F1.byId.get(M.sides[0].autoTgt);
        if (M.sides[0].autoCell >= 0) return 'Auto: blasting through to their core';
        return `Auto${o ? `: their ${ROOMS[o.type].name}` : ''}`;
      }
      if (room.target.room) {
        const o = F1.byId.get(room.target.room);
        return o ? `Their ${ROOMS[o.type].name}` : 'Auto';
      }
      return 'Their rock';
    }
    function ctxFoe(room) {
      const F1 = M.sides[1];
      const s = ROOMS[room.type];
      const n = F0().rooms.filter((r) => ROOMS[r.type].cat === 'weapons').length;
      return [
        h('div', { class: 'bh-ctx__head', style: `--acc:${ACCENT[room.type]}` }, h('span', { class: 'bh-ctx__title' }, `Their ${s.name}`), h('span', { class: 'bh-ctx__sub' }, 'Enemy')),
        h('p', { class: 'bh-text' }, s.text),
        row('Health', h('span', { class: 'bh-row__bar' }, liveBar(() => room.hp / s.hp), liveText(() => `${Math.ceil(room.hp)}/${s.hp}`))),
        row('Your guns on it', liveText(() => `${F0().rooms.filter((r) => r.target && r.target.room === room.id).length} of ${n}`)),
        h(
          'div',
          { class: 'bh-actions' },
          btn('Aim every gun here', () => {
            const ids = aimAll({ room: room.id });
            toast(ids ? `${ids} gun${ids > 1 ? 's' : ''} aimed at their ${s.name}.` : 'You have no guns yet.');
            renderCtx();
          }, { primary: true, disabled: !n }),
          btn('All guns on auto', () => {
            for (const r of F0().rooms) if (ROOMS[r.type].cat === 'weapons') r.target = null;
            renderCtx();
          }, { disabled: !n }),
        ),
        F1.byId.get(room.id) ? null : h('p', { class: 'bh-small' }, 'Destroyed.'),
      ];
    }
    function aimAll(target) {
      let n = 0;
      for (const r of F0().rooms) {
        if (ROOMS[r.type].cat !== 'weapons') continue;
        r.target = { ...target };
        n++;
      }
      return n;
    }
    function ctxAdvice() {
      const list = h('ul', { class: 'bh-advice' });
      let last = '';
      const upd = () => {
        const a = advice();
        const key = a.map((x) => x.lvl + x.text).join('|');
        if (key === last) return;
        last = key;
        list.replaceChildren(...a.map((x) => h('li', { 'data-lvl': x.lvl }, x.text)));
      };
      upd();
      live.push(upd);
      return [h('div', { class: 'bh-ctx__head', style: '--acc:#46e8ff' }, h('span', { class: 'bh-ctx__title' }, 'Orders'), h('span', { class: 'bh-ctx__sub' }, 'Destroy their Command Core')), list];
    }

    function renderStocks() {
      const F = F0();
      derive(F);
      for (const k of B.RES) {
        const e = stockEls[k];
        const v = String(Math.floor(F.stock[k]));
        if (e.val.textContent !== v) e.val.textContent = v;
        const cap = k === 'water' || k === 'food' || !F.cap[k] ? '' : `/${F.cap[k]}`;
        if (e.cap.textContent !== cap) e.cap.textContent = cap;
        const net = ((F.prod[k] || 0) - (F.use[k] || 0)) * 60;
        const txt = Math.abs(net) < 0.05 ? '' : `${net > 0 ? '+' : '−'}${Math.abs(net) < 10 ? fmt1(Math.abs(net)) : Math.round(Math.abs(net))}`;
        if (e.rate.textContent !== txt) e.rate.textContent = txt;
        e.rate.dataset.dir = net > 0 ? 'up' : 'down';
        e.el.classList.toggle('is-full', F.cap[k] > 0 && F.stock[k] >= F.cap[k] - 0.5);
        e.el.classList.toggle('is-empty', F.stock[k] < 1 && (k === 'water' || k === 'food'));
      }
      crewVal.textContent = String(F.crew.length);
      crewSub.textContent = `/${F.housing} · ${F.idle} spare`;
      crewEl.title = `Crew / bunks, and the workers with nothing to do.${F.soldiers ? ` ${F.soldiers} of the crew are soldiers: they do no work.` : ''}`;
      const sup = F.power.supply;
      const dem = F.power.demand;
      powFill.style.width = `${clamp(sup > 0 ? dem / sup : 1, 0, 1) * 100}%`;
      powerEl.classList.toggle('is-short', dem > sup + Math.max(0, -F.power.flow) + 0.01);
      const bank = F.power.cap > 0 ? ` · ${Math.round(F.power.stored)}` : '';
      powText.textContent = `${fmt1(dem)} / ${fmt1(sup)}${bank}`;
      const tip = F.power.cap > 0 ? `Power used / made, then stored in batteries: ${Math.round(F.power.stored)} of ${F.power.cap}. Short power slows every powered room.` : 'Power used / made. Short power slows every powered room.';
      if (powerEl.title !== tip) powerEl.title = tip;
      for (const type of B.BUILDABLE) {
        const b = palBtns[type];
        if (!b) continue;
        b.classList.toggle('is-poor', !canAfford(F, type));
        b.classList.toggle('is-locked', !B.unlocked(F, type));
      }
    }
    function renderHud() {
      if (!M) return;
      const cease = M.ceasefire > 0;
      const w = M.wx;
      const lull = !cease && !!w && w.phase === 'on';
      const warn = !cease && !!w && w.phase === 'warn';
      let label = cease ? 'Ceasefire' : 'War';
      let clock = cease ? M.ceasefire : M.time;
      if (cease && w) label = WX_SHORT[w.open]; // the cause alone: 'Gale ceasefire' will not fit a phone's top bar (the title says the rest)
      else if (lull) (label = WX_SHORT[w.kind]), (clock = B.quietLeft(M));
      else if (warn) (label = `${WX_SHORT[w.kind]} in`), (clock = w.start - M.time);
      warLabel.title = cease && w ? `Ceasefire: ${WX_THE[w.open]}` : '';
      warLabel.textContent = M.over ? (M.winner === 0 ? 'Victory' : 'Defeat') : label;
      warTime.textContent = fmtTime(clock);
      topBar.classList.toggle('is-war', !cease && !lull);
      const c0 = M.sides[0].byId.get(M.sides[0].coreId);
      const c1 = M.sides[1].byId.get(M.sides[1].coreId);
      myCore.fill.style.width = `${c0 ? (c0.hp / ROOMS.core.hp) * 100 : 0}%`;
      foeCore.fill.style.width = `${c1 ? (c1.hp / ROOMS.core.hp) * 100 : 0}%`;
      speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === 0 ? paused : !paused && speed === i)));
      pausedTag.hidden = !paused || overlay.visible;
    }
    function setSpeed(v) {
      if (v === 0) paused = !paused;
      else {
        speed = v;
        paused = false;
      }
      renderHud();
    }
    function setCat(id) {
      cat = id;
      for (const c of CATS) catBtns[c.id].setAttribute('aria-selected', String(c.id === id));
      palette.replaceChildren(...B.BUILDABLE.filter((t) => ROOMS[t].cat === id).map((t) => palBtns[t]));
    }
    function setMode(m) {
      mode = m;
      if (m !== 'build') buildType = null;
      if (m !== 'target') targeting = null;
      if (m !== 'select') selected = m === 'target' ? selected : null;
      toolSelect.setAttribute('aria-pressed', String(m === 'select'));
      toolDig.setAttribute('aria-pressed', String(m === 'dig'));
      for (const t in palBtns) palBtns[t].setAttribute('aria-pressed', String(m === 'build' && buildType === t));
      ghost = null;
      ghostKey = '';
      hints = null;
      hint.hidden = true;
      updateGhost();
      updateCursor();
      renderCtx();
    }
    function chooseBuild(type) {
      if (mode === 'build' && buildType === type) return setMode('select');
      if (ROOMS[type].cat !== cat) setCat(ROOMS[type].cat);
      buildType = type;
      setMode('build');
      buildType = type;
      for (const t in palBtns) palBtns[t].setAttribute('aria-pressed', String(t === type));
      updateGhost();
      renderCtx();
    }
    function select(sel) {
      selected = sel;
      if (mode !== 'select') {
        mode = 'select';
        buildType = null;
        targeting = null;
        toolSelect.setAttribute('aria-pressed', 'true');
        toolDig.setAttribute('aria-pressed', 'false');
        for (const t in palBtns) palBtns[t].setAttribute('aria-pressed', 'false');
      }
      updateCursor();
      renderCtx();
      if (panel.classList.contains('is-min') && sel) togglePanel(false);
    }
    function startTargeting(ids) {
      if (!ids.length) return;
      const keep = selected;
      setMode('target');
      selected = keep;
      targeting = ids;
      renderCtx();
      frameView('enemy');
    }
    function togglePanel(force) {
      const min = force != null ? force : !panel.classList.contains('is-min');
      panel.classList.toggle('is-min', min);
      minBtn.textContent = min ? '▴' : '▾';
      minBtn.setAttribute('aria-expanded', String(!min));
      minBtn.title = min ? 'Open the panel' : 'Fold the panel';
    }
    function showTip(el, type) {
      const s = ROOMS[type];
      tip.replaceChildren(
        h('b', {}, s.name),
        h('span', { class: 'bh-tip__cost' }, costNodes(s.cost)),
        h('p', {}, s.text),
        h('p', { class: 'bh-facts' }, effectLine(type)),
        h('p', { class: 'bh-facts' }, `${specLine(type)} · ${mountLine(type)}`),
        ...(M && !B.unlocked(F0(), type) ? [h('p', { class: 'bh-tip__lock' }, `${B.needsText(type)}. R opens the research tree.`)] : []),
      );
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const ur = ui.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      if (pr.left - ur.left > ur.width * 0.4) {
        tip.style.right = `${ur.right - pr.left + 8}px`;
        tip.style.left = 'auto';
        tip.style.top = `${clamp(r.top - ur.top, 8, ur.height - 160)}px`;
        tip.style.bottom = 'auto';
      } else {
        tip.style.left = '8px';
        tip.style.right = 'auto';
        tip.style.top = 'auto';
        tip.style.bottom = `${ur.bottom - pr.top + 8}px`;
      }
    }
    function toast(text, ms = 2600) {
      for (const el of ui.querySelectorAll(':scope > .kit-toast')) el.remove();
      kit.toast(ui, text, ms);
    }
    let bannerT = 0;
    function showBanner(text, kind, long) {
      banner.textContent = text;
      banner.dataset.kind = kind || '';
      banner.dataset.long = long ? '1' : ''; // a sentence, not a word: smaller, and it may wrap
      banner.hidden = false;
      bannerT = 3;
    }

    // ================================================================ placing, picking, digging
    function pick(p) {
      for (let s = 0; s < 2; s++) {
        const F = M.sides[s];
        const { c, r } = B.cellAt(F, p.x, p.y);
        if (!B.inGrid(c, r)) continue;
        const id = F.roomAt[B.idx(c, r)];
        if (id) return { side: s, id };
        if (s === 0) {
          const plan = F.plans.find((pl) => c >= pl.c && c < pl.c + ROOMS[pl.type].w && r >= pl.r && r < pl.r + ROOMS[pl.type].h);
          if (plan) return { side: 0, plan };
          // A built ladder, beam or reinforcement: select it to see it or pull it out.
          if (B.fixType(F, B.idx(c, r))) return { side: 0, fix: B.idx(c, r) };
        }
      }
      return null;
    }
    function hoverWreck() {
      if (!hover || !M) return null;
      const lim = Math.max(30, 18 / cam.z);
      let best = null;
      for (const p of M.wreck) {
        if (p.snag) continue;
        const d = Math.hypot(p.x - hover.x, p.y - hover.y);
        if (d < lim && (!best || d < best.d)) best = { p, d };
      }
      return best ? best.p : null;
    }
    function anchorFor(p, type) {
      const s = ROOMS[type];
      const { c, r } = B.cellAt(F0(), p.x, p.y);
      return { c: c - Math.floor((s.w - 1) / 2), r: r - Math.floor((s.h - 1) / 2) };
    }
    function updateGhost() {
      if (mode !== 'build' || !buildType || !hover || !M) {
        ghost = null;
        ghostKey = '';
        return;
      }
      const F = F0();
      const { c, r } = anchorFor(hover, buildType);
      const s = ROOMS[buildType];
      if (c < -1 || r < -1 || c + s.w > GW + 1 || r + s.h > GH + 1) {
        ghost = null;
        ghostKey = '';
        return;
      }
      const key = `${buildType}:${c}:${r}:${F.ver}:${F.plans.length}`;
      if (key !== ghostKey) {
        ghostKey = key;
        const chk = B.checkPlan(F, buildType, c, r);
        ghost = { c, r, ok: chk.ok, why: chk.why, cells: chk.cells || [], afford: canAfford(F, buildType) };
      } else ghost.afford = canAfford(F, buildType);
    }
    function buildHints() {
      const F = F0();
      const key = `${buildType}:${F.ver}:${F.plans.length}`;
      if (hints && hints.key === key) return hints.spots;
      const spots = [];
      const s = ROOMS[buildType];
      // Only offer spots the crew can walk to from home: a spot on the far side of solid rock is no hint at all.
      const reachable = (c, r) => B.planStands(F, { type: buildType, c, r }).length > 0;
      for (let r = 0; r + s.h <= GH; r++) {
        for (let c = 0; c + s.w <= GW; c++) {
          if (B.checkPlace(F, buildType, c, r).ok) {
            if (reachable(c, r)) spots.push([c, r, true]);
            continue;
          }
          let rock = 0;
          let blocked = false;
          for (let y = r; y < r + s.h; y++) for (let x = c; x < c + s.w; x++) {
            const k = F.kind[B.idx(x, y)];
            if (k === STONE) rock++;
            if (F.roomAt[B.idx(x, y)]) blocked = true;
          }
          if (blocked || (s.mount !== 'inside' && rock)) continue;
          const chk = B.checkPlan(F, buildType, c, r);
          if (chk.ok && chk.cells.length <= 3 && reachable(c, r)) spots.push([c, r, false]);
        }
      }
      hints = { key, spots };
      return spots;
    }
    function placeAt() {
      if (!ghost) return;
      const F = F0();
      if (!ghost.ok) return toast(ghost.why);
      const type = buildType;
      const res = B.placePlan(M, F, type, ghost.c, ghost.r);
      if (!res.ok) return toast(res.why);
      if (res.room) {
        const p = B.roomCentre(F, res.room);
        floater(p.x, p.y - 10, `−${costText(ROOMS[type].cost)}`, '#ffd27a');
      } else toast(res.plan.cells.length ? `Blueprint laid: ${res.plan.cells.length} cell${res.plan.cells.length > 1 ? 's' : ''} to dig first.` : `Blueprint laid: it builds when you have the ${missingRes(F, type)}.`);
      ghostKey = '';
      hints = null;
      updateGhost();
    }
    function targetAt(p) {
      const F1 = M.sides[1];
      const { c, r } = B.cellAt(F1, p.x, p.y);
      let tgt = null;
      let name = '';
      if (B.inGrid(c, r)) {
        const id = F1.roomAt[B.idx(c, r)];
        if (id) {
          tgt = { room: id };
          name = `their ${ROOMS[F1.byId.get(id).type].name}`;
        } else if (F1.kind[B.idx(c, r)] === STONE) {
          tgt = { c, r };
          name = 'their rock';
        }
      }
      if (!tgt) return toast('Click one of their rooms, or a rock cell in their wall.');
      const ids = targeting || [];
      for (const id of ids) {
        const room = F0().byId.get(id);
        if (room) room.target = { ...tgt };
      }
      toast(`${ids.length === 1 ? 'Gun' : `${ids.length} guns`} aimed at ${name}.`);
      const keep = selected;
      setMode('select');
      selected = keep;
      renderCtx();
      frameView('home');
    }
    let paint = null;
    function paintAt(p) {
      const F = F0();
      const from = paint.last || p;
      const steps = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / (C / 3)));
      for (let k = 1; k <= steps; k++) {
        const q = { x: lerp(from.x, p.x, k / steps), y: lerp(from.y, p.y, k / steps) };
        const { c, r } = B.cellAt(F, q.x, q.y);
        if (!B.inGrid(c, r)) continue;
        const i = B.idx(c, r);
        if (paint.fix) {
          const chk = B.checkPlan(F, paint.fix, c, r);
          if (!chk.ok) {
            paint.why = chk.why;
            continue;
          }
          if (B.placePlan(M, F, paint.fix, c, r).ok) paint.n++;
          continue;
        }
        if (paint.on === null) {
          if (F.kind[i] !== STONE) continue;
          paint.on = !F.mark[i];
        }
        if (paint.on || !F.plans.some((pl) => pl.cells.includes(i))) B.setMark(F, c, r, paint.on);
      }
      paint.last = p;
    }
    function snag(p) {
      const why = B.snagWreck(M, 0, p.id);
      if (why) toast(why);
      else floater(p.x, p.y - 16, 'Grapple away', '#bff8ff');
    }
    function clickAt(sx, sy) {
      const p = toWorld(sx, sy);
      hover = { ...p, sx, sy };
      if (mode === 'build') {
        updateGhost(); // a tap has no hover before it, so aim the ghost where it landed
        return placeAt();
      }
      if (mode === 'target') return targetAt(p);
      if (mode === 'dig') return;
      const piece = hoverWreck();
      if (piece) return snag(piece);
      const hit = pick(p);
      select(hit);
    }
    function cancelAction() {
      if (mode === 'target') {
        setMode('select');
        frameView('home');
      } else if (mode !== 'select') setMode('select');
      else if (selected) select(null);
    }
    function updateCursor() {
      let c = 'default';
      if (mode === 'build' || mode === 'target') c = 'crosshair';
      else if (mode === 'dig') c = 'cell';
      else if (hover && M && (hoverWreck() || pick(hover))) c = 'pointer';
      if (drag && drag.moved && !paint) c = 'grabbing';
      if (canvas.style.cursor !== c) canvas.style.cursor = c;
    }
    function updateHint() {
      if (!hover || !M || (mode !== 'build' && mode !== 'target')) {
        hint.hidden = true;
        return;
      }
      let text = '';
      let lvl = 'info';
      if (mode === 'build' && ghost) {
        if (!ghost.ok) {
          text = ghost.why;
          lvl = 'bad';
        } else if (ghost.cells.length) {
          text = `Dig ${ghost.cells.length}, then build`;
          lvl = 'warn';
        } else if (!ghost.afford) {
          text = `Needs ${missingRes(F0(), buildType)}: plan it`;
          lvl = 'warn';
        } else {
          text = `Build ${ROOMS[buildType].name}`;
          lvl = 'ok';
        }
      } else if (mode === 'target') {
        const hit = pick(hover);
        if (hit && hit.side === 1) text = `Target their ${ROOMS[M.sides[1].byId.get(hit.id).type].name}`;
        else text = 'Pick a target across the chasm';
      }
      if (!text) {
        hint.hidden = true;
        return;
      }
      if (hint.textContent !== text) hint.textContent = text;
      hint.dataset.lvl = lvl;
      hint.hidden = false;
      const x = clamp(hover.sx + 16, 4, cw - hint.offsetWidth - 4);
      const y = clamp(hover.sy + 18, 4, ch - 30);
      hint.style.transform = `translate(${x}px, ${y}px)`;
    }

    // ================================================================ input
    const pointers = new Map();
    let drag = null;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!M) return;
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        hideTip();
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          drag = { pinch: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: cam.z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, cx: cam.x, cy: cam.y, moved: true };
          paint = null;
          return;
        }
        if (pointers.size > 2) return;
        const pan = e.button === 1 || e.button === 2;
        drag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y, moved: false, button: e.button, pan };
        if (!pan && e.button === 0 && mode === 'dig') {
          paint = { on: null, last: null };
          paintAt(toWorld(e.offsetX, e.offsetY));
        } else if (!pan && e.button === 0 && mode === 'build' && isFixType(buildType)) {
          paint = { fix: buildType, last: null, n: 0, why: '' };
          paintAt(toWorld(e.offsetX, e.offsetY));
        }
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        if (drag && drag.pinch && pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const z = clamp((drag.z * d) / drag.pinch, 0.22, 2.4);
          const wx = (drag.mx - cw / 2) / drag.z + drag.cx;
          const wy = (drag.my - ch / 2) / drag.z + drag.cy;
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          cam.z = z;
          cam.x = wx - (mx - cw / 2) / z;
          cam.y = wy - (my - ch / 2) / z;
          clampCam();
          flight = null;
          return;
        }
        const p = toWorld(e.offsetX, e.offsetY);
        hover = { ...p, sx: e.offsetX, sy: e.offsetY };
        if (drag && pointers.size === 1) {
          const dx = e.offsetX - drag.x;
          const dy = e.offsetY - drag.y;
          if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
          if (paint) {
            paintAt(p);
            return;
          }
          if (drag.moved) {
            cam.x = drag.cx - dx / cam.z;
            cam.y = drag.cy - dy / cam.z;
            clampCam();
            flight = null;
            updateCursor();
          }
          return;
        }
        updateGhost();
        updateCursor();
      },
      { signal },
    );
    const endPointer = (e) => {
      const d = drag;
      pointers.delete(e.pointerId);
      if (paint) {
        if (paint.fix && !paint.n && paint.why) toast(paint.why);
        paint = null;
        ghostKey = '';
        hints = null;
        updateGhost();
      }
      else if (d && !d.pinch && !d.moved && M) {
        if (d.button === 0) clickAt(e.offsetX, e.offsetY);
        else if (d.button === 2) cancelAction();
      }
      if (pointers.size === 0) drag = null;
      updateCursor();
    };
    canvas.addEventListener('pointerup', endPointer, { signal });
    canvas.addEventListener(
      'pointercancel',
      (e) => {
        pointers.delete(e.pointerId);
        paint = null;
        if (pointers.size === 0) drag = null;
      },
      { signal },
    );
    canvas.addEventListener(
      'pointerleave',
      () => {
        if (!drag) {
          hover = null;
          ghost = null;
          ghostKey = '';
          hint.hidden = true;
        }
      },
      { signal },
    );
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
        if (hover) {
          const p = toWorld(e.offsetX, e.offsetY);
          hover = { ...p, sx: e.offsetX, sy: e.offsetY };
          updateGhost();
        }
      },
      { signal, passive: false },
    );
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    function hideTip() {
      tip.hidden = true;
    }
    mini.addEventListener(
      'pointerdown',
      (e) => {
        if (!M) return;
        const k = mini.width / (WORLD_W + 400);
        const r = mini.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * mini.width;
        const y = ((e.clientY - r.top) / r.height) * mini.height;
        cam.x = x / k - 200;
        cam.y = (y - 6) / k;
        flight = null;
        clampCam();
        view = cam.x < WORLD_W / 2 ? 'home' : 'enemy';
        homeBtn.setAttribute('aria-pressed', String(view === 'home'));
        foeBtn.setAttribute('aria-pressed', String(view === 'enemy'));
      },
      { signal },
    );

    const researchOpen = () => overlay.visible && !!overlay.el.querySelector('.bh-tree');
    const keys = kit.keyboard(signal, (e) => {
      if (!M) return;
      if (overlay.visible) {
        // The research screen is only a look, so R (which opened it) or Esc puts it away. Held keys repeat: ignore those.
        if (!e.repeat && (e.code === 'KeyR' || e.code === 'Escape') && researchOpen()) overlay.hide();
        return;
      }
      if (e.code === 'Tab') {
        if (e.target instanceof HTMLButtonElement) return; // let keyboard users move through the panel
        e.preventDefault();
        return frameView(view === 'home' ? 'enemy' : 'home');
      }
      if (e.code === 'Escape') {
        if (mode !== 'select' || selected) return cancelAction();
        return openMenu();
      }
      if (e.repeat) return;
      if (e.code === 'Space') return setSpeed(0);
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') return setSpeed(Number(e.code.slice(5)));
      if (e.code === 'KeyH') return frameView('home');
      if (e.code === 'KeyG') return toggleStruct();
      if (e.code === 'KeyR') return showResearch();
      if (e.code === 'KeyX') return setMode(mode === 'dig' ? 'select' : 'dig');
      if (e.code === 'KeyT') {
        const room = selectedRoom();
        if (room && selected.side === 0 && ROOMS[room.type].cat === 'weapons') startTargeting([room.id]);
        return;
      }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(1.2);
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(1 / 1.2);
    });

    // ================================================================ events from the sim
    let raidToastAt = 0;
    function handleEvents() {
      if (!M) return;
      const ev = M.events;
      M.events = [];
      const cutOffs = []; // rooms of ours cut off in this batch: one toast for all of them
      for (const e of ev) {
        const F = e.side != null ? M.sides[e.side] : null;
        switch (e.t) {
          case 'tech':
            if (e.side === 0) {
              const node = B.TECH[e.id];
              const next = ev.find((x) => x.t === 'techPick' && x.side === 0);
              toast(`Research done: ${node.name}.${node.unlocks.length ? ` ${node.unlocks.map(typeName).join(', ')} unlocked.` : ''}${next ? ` Labs move on to ${B.TECH[next.id].name}.` : ' Open the tree (R) to pick the next one.'}`, 4200);
            }
            break;
          case 'techPick':
            // A node finishing says this itself; this is the labs picking their first job, or the next one after a gap.
            if (e.side === 0 && !ev.some((x) => x.t === 'tech' && x.side === 0)) toast(`Labs started on ${B.TECH[e.id].name}. R opens the research tree.`, 3000);
            break;
          case 'cracking':
            if (e.side === 0) toast('A ceiling is cracking: prop it with a beam!', 3000);
            break;
          case 'tremor':
            if (e.side !== 0) break;
            if (e.phase === 'warn') {
              toast(e.in > 10 ? `Seismic Sensor: a tremor will strike in ${e.in} s. Beam open ceilings and keep crew out of fresh digs.` : `Tremor in ${e.in} s! Beam any open ceiling now.`, 4600);
              showBanner(`Tremor in ${e.in} s`, 'warn');
            } else if (e.phase === 'quake') {
              showBanner('Tremor', 'war');
              shake = 1;
            } else toast('The ground is still.', 2200);
            break;
          case 'supply':
            if (e.side === 0) toast(F.rooms.some((r) => r.type === 'grapple') ? 'A supply crate is rising out of the valley. Click it to send a grapple.' : 'A supply crate is rising out of the valley. A Grapple Arm on the cliff face could catch it.', 4600);
            break;
          case 'storm':
            if (e.side === 0) toast('Wreck storm: scrap is rising on both cliffs. Grapple arms take what comes close.', 4600);
            break;
          case 'collapse': {
            const F2 = M.sides[e.side];
            const y = (e.r + 0.5) * C;
            for (let c = e.c0; c <= e.c1; c++) {
              const x = B.cellX(F2, c) + C / 2;
              debris(x, y, 6, '#5a4a3e', 0.8);
              smoke(x, y, 3, 1.4, '90,78,66');
            }
            if (e.side === 0) {
              shake = Math.min(1, shake + 0.5);
              toast('Cave-in! Rubble has to be dug out again.', 3200);
            }
            break;
          }
          case 'crewDied':
            if (e.side === 0 && (e.why === 'thirst' || e.why === 'hunger')) toast(`A crew member died of ${e.why}.`, 2600);
            if (e.side === 0 && e.why === 'raid') floater(e.x * C, e.y * C - 30, 'Crew lost', '#ff8a7a');
            break;
          case 'drafted':
            if (e.side === 0) {
              floater(e.x * C, e.y * C - 30, '+1 soldier', '#9fd0ff');
              toast(`Soldier drilled: ${B.soldierCount(F0())} on strength.`, 2400);
            }
            break;
          case 'raiders':
            if (e.side === 0) {
              shake = Math.min(1, shake + 0.3);
              if (!e.dig) toast('Raiders in your hold! Soldiers will go for them.', 3600);
              else if (!raidToastAt || M.time - raidToastAt > 8) {
                raidToastAt = M.time;
                toast(`Raiders have roped down onto your clifftop and are digging in${F0().soldiers ? ': your soldiers are moving to meet them.' : ', and you have no soldiers.'}`, 4200);
              }
            } else if (e.owner === 0 && e.dig && (!raidToastAt || M.time - raidToastAt > 8)) {
              raidToastAt = M.time;
              toast('Your raiders are down on their clifftop and digging in.', 3200);
            }
            flash(e.x * C, e.y * C - 14, 30, '#ff6a5a');
            break;
          case 'blimpUp':
            if (e.side === 0) toast(`Blimp away with ${e.n} soldier${e.n > 1 ? 's' : ''}. It takes about ${Math.round(B.blimpEta(M, M.blimps.find((b) => b.id === e.id)))} s to reach them.`, 3600);
            else toast('An enemy blimp is crossing the chasm! Flak can shoot it down; soldiers at the Barracks will meet whoever lands.', 4800);
            break;
          case 'blimpDown': {
            explode(e.x, e.y, 2.2);
            debris(e.x, e.y, 12, '#6a6f7a', 1.4);
            smoke(e.x, e.y, 6, 2, '70,70,70');
            if (e.side === 0) {
              shake = Math.min(1, shake + 0.4);
              toast(e.n ? `Your blimp was shot down: ${e.n} soldier${e.n > 1 ? 's' : ''} lost.` : 'Your blimp was shot down on its way home.', 3600);
            } else toast(e.n ? `Their blimp is down with ${e.n} aboard.` : 'Their empty blimp was shot down.', 3200);
            break;
          }
          case 'raiderDied':
            explode(e.x * C, e.y * C - 14, 0.6);
            break;
          case 'fire':
            flash(e.x, e.y, e.kind === 'heavy' || e.kind === 'buster' ? 40 : e.kind === 'beam' ? 46 : 22, e.kind === 'beam' ? '#7af0ff' : e.kind === 'emp' ? '#6ff3ff' : e.kind === 'fire' ? '#ff8a3a' : e.kind === 'missile' || e.kind === 'cluster' ? '#ff8a5a' : '#ffd27a');
            if (e.kind !== 'beam') smoke(e.x, e.y, e.kind === 'heavy' ? 3 : 1, 0.6);
            if (e.kind !== 'beam' && e.kind !== 'emp' && seen2(e.x, e.y)) {
              // Muzzle blast: a cone of sparks and a shove of smoke out along the barrel.
              const rm = M.sides[e.side] && M.sides[e.side].byId.get(e.id);
              const la = rm && rm._ang != null ? rm._ang : -0.3;
              const wa = e.side === 0 ? la : Math.PI - la;
              const heavy = e.kind === 'heavy' || e.kind === 'buster' || e.kind === 'missile';
              for (let k = 0; k < (heavy ? 4 : 2); k++) {
                const sp = 30 + k * 26;
                fx.parts.push({ kind: 'smoke', x: e.x, y: e.y, vx: Math.cos(wa) * sp + (Math.random() - 0.5) * 12, vy: Math.sin(wa) * sp - 6, life: 0.8 + Math.random() * 0.6, max: 1.4, size: (heavy ? 7 : 4) + k * 2, color: '150,140,132' });
              }
              for (let k = 0; k < (heavy ? 6 : 3); k++) {
                const a = wa + (Math.random() - 0.5) * 0.5;
                const sp = 180 + Math.random() * 160;
                fx.parts.push({ kind: 'spark', x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.15 + Math.random() * 0.15, max: 0.3, color: '#ffe09a' });
              }
            }
            break;
          case 'pulse': {
            fx.parts.push({ kind: 'ring', x: e.x, y: e.y, life: 0.9, max: 0.9, size: e.r, color: '#6ff3ff' });
            flash(e.x, e.y, e.r * 0.9, '#6ff3ff');
            spark(e.x, e.y, 14, '#bff8ff', 0.8);
            if (e.side === 0) {
              shake = Math.min(1, shake + 0.15);
              if (e.n && M.time - lastCondToast > 10) {
                lastCondToast = M.time;
                toast(`A pulse stopped ${e.n} of your room${e.n > 1 ? 's' : ''} for a few seconds.`, 3200);
              }
            }
            break;
          }
          case 'shieldDown': {
            const room = F.byId.get(e.id);
            if (room) {
              const p = B.roomCentre(F, room);
              const R = ROOMS[room.type].shield.r * C;
              fx.parts.push({ kind: 'ring', x: p.x, y: p.y, life: 0.8, max: 0.8, size: R, color: '#bff4ff' });
              flash(p.x, p.y, R * 0.8, '#6fd8ff');
              spark(p.x, p.y, 16, '#bff4ff', 0.9);
            }
            if (e.side === 0) {
              shake = Math.min(1, shake + 0.25);
              toast(`A shield broke: it is down for ${ROOMS.shieldproj.shield.down} s, then restarts from empty.`, 3400);
            } else toast('Their shield broke. Hit them now.', 2600);
            break;
          }
          case 'ignite': {
            flash(e.x, e.y, 54, '#ff8a3a');
            for (let k = 0; k < 10; k++) fx.parts.push({ kind: 'flame', x: e.x + (Math.random() - 0.5) * 44, y: e.y + (Math.random() - 0.5) * 22, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 70, life: 0.6 + Math.random() * 0.7, max: 1.3, size: 5 + Math.random() * 7 });
            smoke(e.x, e.y, 3, 1, '50,44,42');
            if (e.side === 0 && e.n && M.time - lastCondToast > 10) {
              lastCondToast = M.time;
              toast(`${e.n} room${e.n > 1 ? 's' : ''} on fire. Crew at a burning room put it out twice as fast.`, 3600);
            }
            break;
          }
          case 'hit': {
            if (e.kind === 'emp') {
              flash(e.x, e.y, 30, '#6ff3ff'); // the pulse event draws the rest
              break;
            }
            const k = e.kind === 'heavy' || e.kind === 'buster' ? 1.6 : e.kind === 'missile' ? 1.3 : 0.7;
            explode(e.x, e.y, k);
            scorch(e.side, e.x, e.y, 16 + 14 * k);
            if (e.side === 0) shake = Math.min(1, shake + (e.kind === 'heavy' ? 0.35 : 0.12));
            break;
          }
          case 'split':
            explode(e.x, e.y, 0.5);
            flash(e.x, e.y, 30, '#ff8a5a');
            break;
          case 'rock': {
            const x = B.cellX(F, e.c) + C / 2;
            debris(x, e.r * C + C / 2, 6, '#4a3c33');
            smoke(x, e.r * C + C / 2, 2, 0.8, '90,78,66');
            break;
          }
          case 'destroyed': {
            const r = e.rect;
            explode(r.x + r.w / 2, r.y + r.h / 2, 2.2);
            scorch(e.side, r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.8);
            for (let k = 0; k < 3; k++) explode(r.x + Math.random() * r.w, r.y + Math.random() * r.h, 0.6);
            debris(r.x + r.w / 2, r.y + r.h / 2, 14, '#4a525e', 1.3);
            if (selected && selected.side === e.side && selected.id === e.id) select(null);
            if (e.side === 0) {
              shake = 1;
              toast(e.type === 'core' ? 'Your core is gone.' : `Lost your ${ROOMS[e.type].name}.`);
            } else toast(e.type === 'core' ? 'Their core is breached!' : `Destroyed their ${ROOMS[e.type].name}.`);
            break;
          }
          case 'flak': {
            const room = F.byId.get(e.id);
            const kind = room && room.type;
            const fast = kind === 'pointdef';
            const life = fast ? 0.09 : 0.15;
            fx.tracers.push({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, life, max: life, rgb: fast ? '154,255,176' : kind === 'heavyflak' ? '255,210,58' : '255,236,150', wid: kind === 'heavyflak' ? 2.5 : fast ? 1 : 1.5 });
            if (room) {
              room._fx = e.x2;
              room._fy = e.y2;
              room._ft = M.time;
            }
            smoke(e.x2, e.y2, 1, 0.5, '80,80,80');
            if (e.hit) {
              const col = kind === 'pointdef' ? '#9affb0' : kind === 'heavyflak' ? '#ffd23a' : '#ffe066';
              flash(e.x2, e.y2, kind === 'heavyflak' ? 36 : kind === 'pointdef' ? 16 : 26, col);
              spark(e.x2, e.y2, kind === 'heavyflak' ? 9 : 6, col, 0.6);
            }
            break;
          }
          case 'sentry': {
            const room = F.byId.get(e.id);
            if (room) {
              room._fx = e.x2 * C;
              room._fy = e.y2 * C;
              room._ft = M.time;
              room.fired = M.time;
            }
            const wx = (v) => (e.side === 0 ? v * C : WORLD_W - v * C);
            fx.tracers.push({ x1: wx(e.x1), y1: e.y1 * C, x2: wx(e.x2), y2: e.y2 * C, life: 0.1, max: 0.1, rgb: '255,160,90', wid: 2 });
            flash(wx(e.x2), e.y2 * C, 12, '#ffa05a');
            spark(wx(e.x2), e.y2 * C, 3, '#ffa05a', 0.4);
            break;
          }
          case 'dug':
            if (e.side === 0 && e.vein) {
              const x = B.cellX(F, e.c) + C / 2;
              floater(x, e.r * C + C / 2, e.vein === 1 ? `+${Math.round(6 * F.income)} ore` : '+2 crystal', e.vein === 1 ? RES_INFO.ore.color : RES_INFO.crystal.color);
            }
            break;
          case 'built':
            if (e.side === 0) {
              const room = F.byId.get(e.id);
              if (room) {
                const p = B.roomCentre(F, room);
                floater(p.x, p.y, `${ROOMS[e.type].name} ready`, '#9ff0b8');
              }
            }
            break;
          case 'haul':
            if (e.side === 0) {
              const room = F.byId.get(e.id);
              if (room) {
                const p = B.roomCentre(F, room);
                floater(p.x + 30, p.y - 10, Object.entries(e.got).map(([k, v]) => `+${v} ${k}`).join(' '), RES_INFO.ore.color);
              }
            }
            break;
          case 'salvage':
            if (e.side === 0) {
              // Common pieces the arms take on their own are a floater only; a toast is for one you clicked or a rare one.
              if (e.ordered || e.rare) toast(`Salvage hauled in: ${Object.entries(e.got).map(([k, v]) => `+${v} ${k}`).join(', ')}.`);
              const room = F.byId.get(e.id);
              if (room) {
                const p = B.roomCentre(F, room);
                floater(p.x + 30, p.y - 10, Object.entries(e.got).map(([k, v]) => `+${v} ${k}`).join(' '), RES_INFO.crystal.color);
              }
            }
            break;
          case 'snagLost':
            if (e.side === 0 && e.ordered) toast('A grapple let go of its piece: the arm has been left without crew or power. Switch it on or crew it to try again.', 4200);
            break;
          case 'wreck':
            if (e.side === 0 && e.rare && wreckTips < 3 && !B.lullOn(M)) {
              wreckTips++;
              toast(F.rooms.some((r) => r.type === 'grapple') ? 'Something rare is rising out of the valley. Click it to send a grapple.' : 'Something rare is rising out of the valley. A Grapple Arm could catch it.');
            }
            break;
          case 'starving':
            if (e.side === 0) toast('Your crew are out of food or water. Everything slows, and crew will lose health and die if water or food does not come.', 4000);
            break;
          case 'crewLeft':
            if (e.side === 0) toast('A hungry crew member walked out.');
            break;
          case 'arrive':
            if (e.side === 0) {
              const core = F.byId.get(F.coreId);
              if (core) {
                const p = B.roomCentre(F, core);
                floater(p.x, p.y - 30, '+1 crew', '#ffd38a');
              }
            }
            break;
          case 'planFailed':
            if (e.side === 0) toast(`Blueprint dropped (${ROOMS[e.type].name}): ${e.why}.`, 3500);
            break;
          case 'cutOff':
            if (e.side === 0) cutOffs.push(e);
            break;
          case 'easing':
            if (e.side === 1 && e.on) toast('You are far behind: on Easy the enemy eases off until you catch up.', 4000);
            break;
          case 'ceasefireOver':
            showBanner('The ceasefire is over', 'war');
            break;
          case 'lull':
            if (e.phase === 'warn') {
              wxWarnLen = Math.max(1, e.in);
              if (e.in > 0) showBanner(`${WX_RISING[e.kind]}: the guns fall silent in ${e.in} s`, 'warn', true);
            } else if (e.phase === 'on') {
              showBanner(`${WX_NAME[e.kind]}: the guns are silent for ${fmtTime(e.left)}. Repairs cost no alloy.${e.long ? ' A long one.' : ''}`, '', true);
              if (WX_EXTRA[e.kind]) toast(WX_EXTRA[e.kind], 4200);
            } else {
              showBanner(`${WX_PASSED[e.kind]}: the guns open again`, 'war', true);
              if (e.kind === 'gale') toast('The gale has blown scrap onto the clifftops. Grapple arms can take it.', 4200);
            }
            break;
          case 'boon':
            if (e.kind === 'relief') {
              toast(e.side === 0 ? `A relief column has reached you: ${e.n} new hands.` : 'A relief column has reached the enemy.', 4200);
            } else if (e.phase === 'on') {
              if (e.kind === 'rich') toast(`A rich seam: mines dig twice the ore for ${fmtTime(e.left)}.`, 4200);
              else {
                const got = Math.round(e.water[0]);
                toast(got > 0 ? `Dew rain: ${got} water in your stores, and condensers make double for ${fmtTime(e.left)}.` : `Dew rain: your stores are full, and condensers make double water for ${fmtTime(e.left)}.`, 4200);
              }
            } else toast(e.kind === 'rich' ? 'The rich seam is spent.' : 'The dew rain has dried up.', 2600);
            break;
          case 'blimpTurned':
            if (e.side === 0) toast(e.n > 0 ? `The weather turned your blimp back: ${e.n} soldier${e.n > 1 ? 's are' : ' is'} home again.` : 'The weather turned your blimp back.', 3600);
            else toast('The enemy blimp turned back for the weather.', 3200);
            break;
          case 'over':
            endT = 1.8;
            break;
        }
      }
      if (cutOffs.length === 1) toast(`${ROOMS[cutOffs[0].type].name} cut off: nobody can walk to it. Open it to lay ladders across the gap.`, 4500);
      else if (cutOffs.length > 1) toast(`${cutOffs.length} rooms cut off from the rest of the hold: a shell broke a walkway. Open one to lay ladders across the gap.`, 4500);
      if (M.ceasefire > 0 && M.ceasefire <= 60 && !warned60) {
        warned60 = true;
        showBanner('One minute of ceasefire left', 'warn');
      }
    }

    // ================================================================ match flow
    function startMatch(opts) {
      M = B.createMatch({ seed: opts.seed, diff: opts.diff, events: true, weather: true, doctrine: opts.doctrine }); // the New siege dialog asks for a mix of styles; a test may name one
      afterLoad();
      save();
    }
    function afterLoad() {
      qReset();
      lastCondToast = -99;
      fx.parts.length = 0;
      fx.floaters.length = 0;
      fx.tracers.length = 0;
      bakes[0] = bakes[1] = null;
      decalLayers[0] = decalLayers[1] = null;
      fx.decals.length = 0;
      selected = null;
      targeting = null;
      buildType = null;
      mode = 'select';
      endT = 0;
      shake = 0;
      warned60 = M.ceasefire <= 60;
      if (M.time === 0) B.step(M, DT); // fills in housing, power and rates before the first frame
      paused = false;
      speed = 1;
      banner.hidden = true;
      setMode('select');
      setCat(cat);
      frameView('home', true);
      renderStocks();
      renderHud();
    }
    function save() {
      if (!M) return;
      try {
        if (M.over) storage.remove('save');
        else storage.set('save', B.serialise(M));
      } catch (err) {
        // storage full or unavailable: keep playing
      }
    }
    /** Set when a saved siege was there but could not be resumed: the new-siege dialog says so. */
    let lostSave = '';
    function loadSave() {
      const s = storage.get('save', null);
      if (!s) return null;
      try {
        const m = B.restore(s);
        if (!m) lostSave = "Your saved siege is from an older version and can't be continued.";
        return m;
      } catch (err) {
        console.warn('[brinkhold] could not read the saved siege', err);
        lostSave = "Your saved siege couldn't be read.";
        return null;
      }
    }
    function bestText(d) {
      const b = storage.get(`best-${d}`, null);
      return b == null ? '—' : fmtTime(b);
    }
    function randSeed() {
      return 1 + Math.floor(Math.random() * 99999);
    }
    function newMatchDialog(canCancel) {
      const seedIn = h('input', { class: 'bh-input', type: 'text', inputmode: 'numeric', maxlength: '6', value: String(randSeed()), 'aria-label': 'Wall seed' });
      const content = h(
        'div',
        { class: 'bh-newgame' },
        !canCancel && lostSave && h('p', { class: 'bh-note', role: 'status' }, `${lostSave} Start a new one.`),
        h('label', { class: 'bh-field' }, h('span', {}, 'Wall seed'), h('span', { class: 'bh-field__row' }, seedIn, h('button', { type: 'button', class: 'bh-btn', onclick: () => (seedIn.value = String(randSeed())) }, 'Random'))),
        h('p', { class: 'bh-small' }, 'Both holds get the same cliff. The enemy setting decides how deep each core is buried: on Easy yours is deep and theirs is shallow, on Hard the other way round.'),
      );
      overlay.show({
        kicker: 'Brinkhold',
        title: canCancel ? 'New siege' : 'Hold the brink',
        text: 'Two holds face each other across a bottomless chasm. Dig in, crew and power your hold, arm the cliff face, and break their Command Core before they break yours.',
        content,
        stats: [
          ['Fastest win, Easy', bestText('easy')],
          ['Normal', bestText('normal')],
          ['Hard', bestText('hard')],
        ],
        options: [{ id: 'diff', label: 'Enemy', value: storage.get('diff', 'normal'), choices: ['easy', 'normal', 'hard'].map((d) => ({ value: d, label: B.DIFFS[d].name })) }],
        buttons: [
          {
            label: 'Start',
            primary: true,
            onClick: (v) => {
              storage.set('diff', v.diff);
              const seed = Math.max(1, Math.min(999999, parseInt(seedIn.value, 10) || randSeed()));
              overlay.hide();
              startMatch({ seed, diff: v.diff, doctrine: 'mix' });
              if (!storage.get('seenHelp', false)) {
                storage.set('seenHelp', true);
                showHelp();
              } else toast(`${M.wx ? `${WX_OPEN[M.wx.open]} ` : ''}Ceasefire for ${fmtTime(M.ceasefire)}. Build up before the guns open.`, M.wx ? 5200 : 3500);
            },
          },
          canCancel && { label: 'Back', onClick: () => openMenu() },
        ].filter(Boolean),
      });
    }
    function toggleStruct() {
      showStruct = !showStruct;
      structBtn.setAttribute('aria-pressed', String(showStruct));
      if (showStruct && !structTip) {
        structTip = true;
        toast('Structure view: green ceilings hold, orange ones will crack in a minute, red × marks a dig that is too wide. A beam only holds a ceiling when it stands on rock, a room or another beam.', 4200);
      }
    }
    /** A room's or fixture's name (a node can unlock either). */
    function typeName(t) {
      return (ROOMS[t] || B.FIX[t]).name;
    }
    // ---------------------------------------------------------------- the research tree drawn as a tree
    const TG = { w: 172, h: 44, gx: 52, gy: 8, rows: 7, pad: 10 }; // card size, gaps, cards a column holds, margin
    let techPlan = null;
    /**
     * Where each node sits in the branching view: { pos: {id: {c, r}}, cols, rows }. A node goes in the first column
     * right of everything it needs that has room (seven cards), cheapest first, so the tree reads left to right in
     * the order it is researched. Each column is then sorted to sit level with what it needs and what it opens, which
     * keeps the lines short and few of them cross.
     */
    function techLayout() {
      if (techPlan) return techPlan;
      const T = B.TECH;
      const ids = Object.keys(T);
      const br = Object.keys(B.BRANCHES);
      const order = ids.slice().sort((a, b) => B.techDepth(a) - B.techDepth(b) || T[a].cost - T[b].cost || br.indexOf(T[a].branch) - br.indexOf(T[b].branch));
      const col = {};
      const cols = [];
      for (const id of order) {
        let c = 0;
        for (const p of T[id].needs) c = Math.max(c, col[p] + 1);
        while ((cols[c] || []).length >= TG.rows) c++;
        col[id] = c;
        (cols[c] = cols[c] || []).push(id);
      }
      for (const k of cols) k.sort((a, b) => br.indexOf(T[a].branch) - br.indexOf(T[b].branch) || T[a].cost - T[b].cost);
      const kids = {};
      for (const id of ids) for (const p of T[id].needs) (kids[p] = kids[p] || []).push(id);
      const row = {};
      const setRows = () => cols.forEach((k) => k.forEach((id, i) => (row[id] = i)));
      const level = (k, near) => {
        const key = new Map(k.map((id) => [id, near(id).length ? near(id).reduce((a, o) => a + row[o], 0) / near(id).length : row[id]]));
        k.sort((a, b) => key.get(a) - key.get(b));
        setRows();
      };
      setRows();
      for (let sweep = 0; sweep < 6; sweep++) {
        for (let c = 1; c < cols.length; c++) level(cols[c], (id) => T[id].needs);
        for (let c = cols.length - 2; c >= 0; c--) level(cols[c], (id) => kids[id] || []);
      }
      const pos = {};
      for (const id of ids) pos[id] = { c: col[id], r: row[id] };
      techPlan = { pos, cols: cols.length, rows: Math.max(...cols.map((k) => k.length)) };
      return techPlan;
    }
    const SVGNS = 'http://www.w3.org/2000/svg';
    function svgEl(tag, attrs) {
      const el = document.createElementNS(SVGNS, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      return el;
    }
    /**
     * The branching view: a card per node in columns, lines from what it needs, scrolling sideways. Hover or focus a
     * card (tap on a phone) to light the chain still needed to reach it. Returns the pane and its cards for update().
     */
    function techGraph(choose, explain) {
      const T = B.TECH;
      const L = techLayout();
      const x = (c) => TG.pad + c * (TG.w + TG.gx);
      const y = (r) => TG.pad + r * (TG.h + TG.gy);
      const width = x(L.cols) - TG.gx + TG.pad;
      const height = y(L.rows) - TG.gy + TG.pad;
      const svg = svgEl('svg', { class: 'bh-graph__lines', width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
      const field = h('div', { class: 'bh-graph__field', style: `width:${width}px;height:${height}px` }, svg);
      const edges = [];
      const nodes = {};
      for (const id in T) {
        const n = T[id];
        const p = L.pos[id];
        for (const m of n.needs) {
          const q = L.pos[m];
          const x1 = x(q.c) + TG.w;
          const y1 = y(q.r) + TG.h / 2;
          const x2 = x(p.c);
          const y2 = y(p.r) + TG.h / 2;
          const bend = Math.min(TG.gx * 0.8, (x2 - x1) / 2);
          const path = svgEl('path', { d: `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, 'data-from': m, 'data-to': id });
          svg.append(path);
          edges.push({ from: m, to: id, path });
        }
        const bar = h('i');
        const state = h('span', { class: 'bh-gnode__state' });
        const el = h(
          'button',
          {
            type: 'button',
            class: 'bh-gnode',
            'data-id': id,
            style: `left:${x(p.c)}px;top:${y(p.r)}px;width:${TG.w}px;height:${TG.h}px;--bc:${B.BRANCHES[n.branch].colour}`,
            onclick: () => {
              pinned = id;
              choose(id);
            },
            onpointerenter: () => light(id),
            onpointerleave: () => light(pinned),
            onfocus: () => light(id),
          },
          h('b', { class: 'bh-gnode__name' }, n.name),
          state,
          h('span', { class: 'bh-node__bar' }, bar),
        );
        nodes[id] = { el, bar, state };
        field.append(el);
      }
      let pinned = null;
      /** Light node id and every node and line on the way to it that is not researched yet. */
      function light(id) {
        const F = F0();
        const chain = new Set();
        const walk = (k) => {
          if (chain.has(k)) return;
          chain.add(k);
          for (const m of T[k].needs) if (!F.tech[m]) walk(m);
        };
        if (id) walk(id);
        for (const k in nodes) {
          nodes[k].el.classList.toggle('is-path', chain.has(k) && k !== id);
          nodes[k].el.classList.toggle('is-focus', k === id);
        }
        for (const e of edges) e.path.classList.toggle('is-path', chain.has(e.to) && chain.has(e.from) && !F.tech[e.from]);
        explain(id);
      }
      // Listeners on this scroller go with it when the screen is closed and rebuilt, so they take no signal: the
      // game's signal would keep every closed tree alive until the game itself closes.
      const scroller = h('div', { class: 'bh-graph', tabindex: '-1' }, field);
      // A mouse wheel turned over the tree scrolls it sideways, unless the tree or the panel round it has to scroll
      // up or down (then the wheel does that, and Shift+wheel, a trackpad or a drag goes sideways).
      scroller.addEventListener(
        'wheel',
        (e) => {
          if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
          const outer = scroller.closest('.kit-content');
          if (scroller.scrollWidth <= scroller.clientWidth + 1 || scroller.scrollHeight > scroller.clientHeight + 1) return;
          if (outer && outer.scrollHeight > outer.clientHeight + 1) return;
          scroller.scrollLeft += e.deltaY;
          e.preventDefault();
        },
        { passive: false },
      );
      // Drag the tree with the mouse to move about it (a finger already scrolls it).
      let drag = null;
      scroller.addEventListener(
        'pointerdown',
        (e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('.bh-gnode')) return;
          drag = { x: e.clientX, y: e.clientY, l: scroller.scrollLeft, t: scroller.scrollTop, id: e.pointerId };
          scroller.setPointerCapture(e.pointerId);
          scroller.classList.add('is-dragging');
        },
      );
      scroller.addEventListener(
        'pointermove',
        (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          scroller.scrollLeft = drag.l - (e.clientX - drag.x);
          scroller.scrollTop = drag.t - (e.clientY - drag.y);
        },
      );
      const endDrag = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag = null;
        scroller.classList.remove('is-dragging');
      };
      scroller.addEventListener('pointerup', endDrag);
      scroller.addEventListener('pointercancel', endDrag);
      return {
        scroller,
        nodes,
        edges,
        light,
        /** Bring a node into the middle of the view (or as near as the ends allow). */
        reveal(id) {
          if (!id) return;
          scroller.scrollLeft = Math.max(0, x(L.pos[id].c) + TG.w / 2 - scroller.clientWidth / 2);
        },
        set pinned(id) {
          pinned = id;
        },
        get pinned() {
          return pinned;
        },
      };
    }
    /**
     * The research screen, in two tabs: by branch (a section per branch, a card per node) and as a tree (columns of
     * nodes with lines from what each needs, scrolling sideways). Click an open node to point the labs at it. The
     * sim is paused while this is open, so it only redraws on a click.
     */
    function showResearch() {
      if (!M) return;
      for (const el of ui.querySelectorAll(':scope > .kit-toast')) el.remove(); // a toast left over would sit on the title
      const F = F0();
      const ids = Object.keys(B.TECH);
      const nameOf = (id) => B.TECH[id].name;
      const now = h('p', { class: 'bh-tree__now' });
      let refused = ''; // what a click on a locked node said, shown until the next click
      const cards = {};
      const list = h('div', { class: 'bh-tree__list', role: 'tabpanel', id: 'bh-research-list' });
      for (const bid in B.BRANCHES) {
        const mine = ids.filter((id) => B.TECH[id].branch === bid).sort((a, b) => B.techDepth(a) - B.techDepth(b));
        if (!mine.length) continue;
        const row = h('div', { class: 'bh-tree__row' });
        for (const id of mine) {
          const n = B.TECH[id];
          const bar = h('i');
          const state = h('span', { class: 'bh-node__state' });
          const card = h(
            'button',
            { type: 'button', class: 'bh-node', 'data-id': id, onclick: () => choose(id) },
            h('span', { class: 'bh-node__head' }, h('b', {}, n.name), h('span', { class: 'bh-node__cost' }, `${n.cost} RP${n.crystal ? ' + crystal' : ''}`)),
            n.unlocks.length ? h('span', { class: 'bh-node__unlocks' }, `Unlocks ${n.unlocks.map(typeName).join(', ')}`) : null,
            h('span', { class: 'bh-node__text' }, n.text),
            h('span', { class: 'bh-node__bar' }, bar),
            state,
          );
          cards[id] = { card, bar, state };
          row.append(card);
        }
        list.append(h('section', { class: 'bh-branch', style: `--bc:${B.BRANCHES[bid].colour}` }, h('h3', {}, B.BRANCHES[bid].name), row));
      }
      // The tree tab: a key to the branch colours, a line about the node under the pointer, and the tree.
      const detail = h('p', { class: 'bh-graph__detail' });
      const graph = techGraph(choose, explain);
      const key = h(
        'div',
        { class: 'bh-graph__key' },
        Object.keys(B.BRANCHES).map((bid) => h('span', { style: `--bc:${B.BRANCHES[bid].colour}` }, B.BRANCHES[bid].name)),
      );
      const treePane = h('div', { class: 'bh-tree__graph', role: 'tabpanel', id: 'bh-research-tree' }, detail, graph.scroller);
      let view = storage.get('researchView', 'list') === 'tree' ? 'tree' : 'list';
      const tabBtn = (v, label, pane) =>
        h('button', { type: 'button', class: 'bh-tab', role: 'tab', 'aria-controls': pane, 'data-view': v, onclick: () => setView(v) }, label);
      const tabs = h('div', { class: 'bh-tabs', role: 'tablist', 'aria-label': 'Research view' }, tabBtn('list', 'By branch', 'bh-research-list'), tabBtn('tree', 'Tree', 'bh-research-tree'));
      const tree = h('div', { class: 'bh-tree' }, now, h('div', { class: 'bh-tree__bar' }, tabs, key), list, treePane);
      function setView(v) {
        view = v;
        storage.set('researchView', v);
        for (const t of tabs.children) t.setAttribute('aria-selected', String(t.dataset.view === v));
        list.hidden = v !== 'list';
        treePane.hidden = v !== 'tree';
        tree.classList.toggle('is-graph', v === 'tree');
        key.hidden = v !== 'tree';
        if (v === 'tree') {
          const first = F.project && !F.tech[F.project] ? F.project : ids.find((id) => B.techAvail(F, id));
          graph.light(graph.pinned);
          graph.reveal(graph.pinned || first);
        }
      }
      /** The tree tab's line about one node: what it costs, what it opens, and what it still needs. */
      function explain(id) {
        if (!id) {
          detail.textContent = 'Point at a node to see what it opens and the chain it needs. Lines run from what a node needs to what it opens.';
          return;
        }
        const n = B.TECH[id];
        const bits = [`${n.name} (${B.BRANCHES[n.branch].name}): ${n.cost} RP${n.crystal ? ' + crystal' : ''}`];
        if (n.unlocks.length) bits.push(`unlocks ${n.unlocks.map(typeName).join(', ')}`);
        bits.push(stateText(id));
        detail.textContent = `${bits.join(' · ')}. ${n.text}`;
      }
      function choose(id) {
        refused = '';
        if (!B.setProject(F, id) && !F.tech[id]) refused = `${nameOf(id)} needs ${B.TECH[id].needs.filter((n) => !F.tech[n]).map(nameOf).join(' and ')} first.`;
        graph.pinned = id;
        update();
        if (view === 'tree') graph.light(id);
      }
      let rate = 0;
      let stall = '';
      let labs = [];
      /** A node's state in words: done, what it still needs, being researched, or open. */
      function stateText(id) {
        const n = B.TECH[id];
        const have = !!F.tech[id];
        const open = B.techAvail(F, id);
        const active = F.project === id && !have;
        const banked = have ? n.cost : Math.min(F.tprog[id] || 0, n.cost);
        if (have) return 'Done';
        if (!open) return `Needs ${n.needs.filter((m) => !F.tech[m]).map(nameOf).join(' and ')}`;
        if (active) return `${labs.length ? 'Researching' : 'Chosen'} · ${Math.floor(banked)} of ${n.cost}${rate > 0 ? ` · about ${Math.max(1, Math.ceil((n.cost - banked) / rate / 60))} min at ${fmt1(rate)}/s` : stall ? ` · ${stall}` : ''}`;
        return banked > 0 ? `Click to resume · ${Math.floor(banked)} of ${n.cost} banked` : 'Click to research';
      }
      function update() {
        labs = F.rooms.filter((r) => ROOMS[r.type].research && r.built !== 0); // labs and institutes
        rate = 0;
        for (const r of labs) if (r.status === 'researching') rate += ROOMS[r.type].research * (r.eff || 0) * F.income;
        stall = !labs.length ? '' : rate > 0 ? '' : labs.some((r) => r.status === 'needs crystal') ? 'the labs need crystal' : 'the labs are stalled (crew or power)';
        for (const id of ids) {
          const n = B.TECH[id];
          const have = !!F.tech[id];
          const open = B.techAvail(F, id);
          const active = F.project === id && !have;
          const banked = have ? n.cost : Math.min(F.tprog[id] || 0, n.cost);
          const width = `${Math.round((banked / n.cost) * 100)}%`;
          const txt = stateText(id);
          const c = cards[id];
          const g = graph.nodes[id];
          for (const el of [c.card, g.el]) {
            el.classList.toggle('is-done', have);
            el.classList.toggle('is-open', open && !active);
            el.classList.toggle('is-active', active);
            el.classList.toggle('is-locked', !have && !open);
            el.setAttribute('aria-disabled', String(have || !open));
          }
          // Two or more steps from anything open: shown small, so a big tree stays short to scroll.
          c.card.classList.toggle('is-far', !have && !open && n.needs.some((m) => !F.tech[m] && !B.techAvail(F, m)));
          c.bar.style.width = width;
          g.bar.style.width = width;
          if (c.state.textContent !== txt) c.state.textContent = txt;
          const short = have ? 'Done' : active ? `${labs.length ? 'Researching' : 'Chosen'} · ${Math.floor(banked)}/${n.cost}` : open ? `${n.cost} RP${n.crystal ? ' + crystal' : ''}` : `Locked · ${n.cost} RP`;
          if (g.state.textContent !== short) g.state.textContent = short;
          g.el.title = `${n.name}: ${txt}`;
        }
        for (const e of graph.edges) e.path.classList.toggle('is-met', !!F.tech[e.from]);
        const cur = F.project && B.TECH[F.project];
        let msg;
        if (!labs.length) msg = `Build a Research Lab (Industry) to start. ${cur ? `${cur.name} is chosen and waits for it.` : 'Pick a node below.'}`;
        else if (cur) msg = `The labs are working on ${cur.name}.${stall ? ` Stalled: ${stall}.` : ''} Click an open node to switch; progress on the others is kept.`;
        else msg = done === ids.length ? 'Everything is researched.' : 'Nothing is being researched: click an open node.';
        now.textContent = refused || msg;
        now.classList.toggle('is-warn', !!refused);
        explain(graph.pinned);
      }
      const done = ids.filter((id) => F.tech[id]).length; // nothing finishes while this is open: the sim is paused
      overlay.show({
        kicker: 'Research',
        title: `${done} of ${ids.length} researched`,
        content: tree,
        buttons: [{ label: 'Back to the siege', primary: true, onClick: () => overlay.hide() }],
      });
      update();
      setView(view);
    }
    function helpList() {
      return h(
        'ul',
        { class: 'bh-help' },
        h('li', {}, h('b', {}, 'Win: '), 'destroy their Command Core across the chasm. It is buried in the rock near the top corner, so shells must blast through the cover first. Lose yours and it is over. The ceasefire at the start is your time to build.'),
        h('li', {}, h('b', {}, 'Weather: '), 'now and then a lull falls over the chasm and silences the guns of both sides for a while. Lulls come more often when one side is far behind. Gun crews go to other work and repairs cost no alloy while one lasts. In the opening ceasefire and in every lull the weather covers everything but your own dug-out hold, which fades into it gradually, and your own ore and crystal veins show through it: you cannot see across, and only a gale’s dark shapes in the dust, an eclipse’s lamps or an ion storm’s lightning let anything of theirs show.'),
        h('li', {}, h('b', {}, 'Dig: '), 'press Dig (X) and drag over rock. Spare crew walk over and dig it out. Orange veins give ore, cyan veins give crystal.'),
        h('li', {}, h('b', {}, 'Build: '), 'pick a room in the panel and click your hold. Inside rooms go in tunnels or on the ground; guns, condensers, grapples and flak hang on the cliff face and need open air in front. Placed on rock, a room becomes a blueprint that digs itself in.'),
        h('li', {}, h('b', {}, 'Crew: '), 'every job is done by a crew member who walks there. They walk along floors and only climb on ladders, carry goods between rooms and stores, man the works, and stop to drink, eat and sleep. Rooms that share a wall hand goods straight through it.'),
        h('li', {}, h('b', {}, 'Structure: '), 'a rock ceiling holds two cells either side of a wall or a Support Beam. Dig wider and it cracks, then caves in after a minute. Beams can stand behind rooms, so a room needs no gap for them (ladders still need their own column). Reinforcement plates rock: it soaks fire and stretches the span, but rusts near the chasm and needs mending. Their guns can bring your halls down too.'),
        h('li', {}, h('b', {}, 'Keep it running: '), 'crew need water and food; bunkhouses bring more crew. Geotherm Taps make power, more the deeper they sit. Research Labs work through a tree of branches (R): click a node to point the labs at it. Nodes unlock rooms, guns and blimps, and some need two others first.'),
        h('li', {}, h('b', {}, 'Industry: '), 'Mine Shafts and Grapple Arms bring ore, the Foundry makes alloy, Shell Works make shells and the Missile Fab makes missiles (it needs crystal). Grapple Arms catch wreckage rising from the valley: small pieces on their own, rare ones when you click them.'),
        h('li', {}, h('b', {}, 'Fight: '), 'guns pick targets on their own. Select a gun and press Choose target (T), or click one of their rooms and aim every gun at it. Plates soak hits, flak shoots down shells, a Repair Bay patches damage.'),
        h('li', {}, h('b', {}, 'Below: '), 'the brood lives at the bottom of the chasm. It swarms the rim roads elsewhere; it has not climbed this far. Yet.'),
        h('li', {}, h('b', {}, 'Controls: '), 'drag, WASD or arrows to pan, wheel to zoom, Tab to look across, H for home, G for structure view, R for research, Space to pause, 1–3 for speed, Esc or right-click to cancel.'),
      );
    }
    function showHelp(fromMenu) {
      overlay.show({
        kicker: 'Brinkhold',
        title: 'How to hold the brink',
        content: helpList(),
        buttons: [{ label: fromMenu ? 'Back' : 'Dig in', primary: true, onClick: () => (fromMenu ? openMenu() : overlay.hide()) }],
      });
    }
    function openMenu() {
      if (!M) return newMatchDialog(false);
      const c0 = M.sides[0].byId.get(M.sides[0].coreId);
      const c1 = M.sides[1].byId.get(M.sides[1].coreId);
      const pct = (c) => `${c ? Math.ceil((c.hp / ROOMS.core.hp) * 100) : 0}%`;
      overlay.show({
        kicker: `${B.DIFFS[M.diff].name} · wall ${M.seed}`,
        title: M.over ? (M.winner === 0 ? 'Victory' : 'Defeat') : 'Paused',
        stats: [
          ['Time', fmtTime(M.time)],
          ['Your core', pct(c0)],
          ['Their core', pct(c1)],
        ],
        buttons: [
          !M.over && { label: 'Resume', primary: true, onClick: () => overlay.hide() },
          { label: 'How to play', onClick: () => showHelp(true) },
          { label: 'New siege', primary: !!M.over, onClick: () => newMatchDialog(true) },
          { label: 'Leave', onClick: () => exit() },
        ].filter(Boolean),
      });
    }
    function endMatch() {
      const won = M.winner === 0;
      for (const el of ui.querySelectorAll(':scope > .kit-toast')) el.remove(); // the results card says it all
      storage.remove('save');
      let best = null;
      if (won) best = kit.best(storage, `best-${M.diff}`, Math.round(M.time), { lowerIsBetter: true });
      const S0 = M.sides[0].stats;
      const S1 = M.sides[1].stats;
      const rows = [
        ['Rooms built', 'built'],
        ['Rock dug', 'dug'],
        ['Shots fired', 'shots'],
        ['Hits', 'hits'],
        ['Damage dealt', 'dealt'],
        ['Rooms lost', 'lost'],
        ['Shots downed', 'intercepts'],
        ['Grapple hauls', 'hauls'],
      ];
      const table = h(
        'table',
        { class: 'bh-results' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'You'), h('th', {}, 'Them'))),
        h('tbody', {}, rows.map(([label, k]) => h('tr', {}, h('th', {}, label), h('td', {}, String(Math.round(S0[k]))), h('td', {}, String(Math.round(S1[k])))))),
      );
      overlay.show({
        kicker: won ? 'Victory' : 'Defeat',
        title: won ? 'Their core is rubble' : 'Your core has fallen',
        text: `${B.DIFFS[M.diff].name} · ${fmtTime(M.time)}${best && best.isNew ? ' · fastest win yet' : best ? ` · fastest ${fmtTime(best.best)}` : ''} · Their style: ${M.doctrine && M.doctrine[1] ? B.DOCTRINES[M.doctrine[1]].name : 'Standard'}`,
        content: table,
        buttons: [
          { label: 'New siege', primary: true, onClick: () => newMatchDialog(false) },
          { label: 'Look around', onClick: () => overlay.hide() },
          { label: 'Leave', onClick: () => exit() },
        ],
      });
    }

    // ================================================================ main loop
    let acc = 0;
    let uiT = 0;
    let miniT = 0;
    let saveT = 0;
    const loop = kit.loop(signal, (dt, now) => {
      frameDt = dt;
      adaptQuality(now);
      if (M) for (const F of M.sides) derive(F);
      if (M && !overlay.visible) {
        const pan = (700 / cam.z) * dt;
        let moved = false;
        if (keys.isDown('KeyA', 'ArrowLeft')) (cam.x -= pan), (moved = true);
        if (keys.isDown('KeyD', 'ArrowRight')) (cam.x += pan), (moved = true);
        if (keys.isDown('KeyW', 'ArrowUp')) (cam.y -= pan), (moved = true);
        if (keys.isDown('KeyS', 'ArrowDown')) (cam.y += pan), (moved = true);
        if (moved) {
          flight = null;
          clampCam();
          if (hover) {
            const p = toWorld(hover.sx, hover.sy);
            hover = { ...p, sx: hover.sx, sy: hover.sy };
            updateGhost();
          }
        }
      }
      if (flight) {
        flight.t = Math.min(1, flight.t + dt * 2.4);
        const e = flight.t * flight.t * (3 - 2 * flight.t);
        cam.x = lerp(flight.from.x, flight.x, e);
        cam.y = lerp(flight.from.y, flight.y, e);
        cam.z = lerp(flight.from.z, flight.z, e);
        clampCam();
        if (flight.t >= 1) flight = null;
      }
      let simDt = 0;
      if (M && !paused && !overlay.visible && !M.over) {
        acc += dt * speed;
        let n = 0;
        while (acc >= DT && n < 12) {
          B.step(M, DT);
          acc -= DT;
          n++;
        }
        if (n >= 12) acc = 0;
        simDt = dt * speed;
      }
      handleEvents();
      updateFx(simDt, dt);
      draw();
      if (bannerT > 0) {
        bannerT -= dt;
        if (bannerT <= 0) banner.hidden = true;
      }
      if (endT > 0 && M) {
        endT -= dt;
        if (endT <= 0) {
          endT = 0;
          renderHud();
          endMatch();
        }
      }
      if (!M) return;
      uiT += dt;
      if (uiT > 0.25) {
        uiT = 0;
        renderStocks();
        renderHud();
        if (selected && selected.plan && !F0().plans.includes(selected.plan)) select(null);
        if (selected && selected.fix != null && !B.fixType(F0(), selected.fix)) select(null);
        if (selected && !selected.plan && selected.fix == null && !selectedRoom()) select(null);
        for (const f of live) f();
        updateGhost();
      }
      updateHint();
      miniT += dt;
      if (miniT > 0.2) {
        miniT = 0;
        drawMini();
      }
      saveT += dt;
      if (saveT > 20) {
        saveT = 0;
        save();
      }
    });

    // ================================================================ start
    makeRockPattern();
    makeHatch();
    makeGrime();
    makeScorch();
    makeFogSprite();
    for (const type of B.BUILDABLE) {
      const s = ROOMS[type];
      const icon = h('canvas', { class: 'bh-pal__icon', width: 104, height: 72, 'aria-hidden': 'true' });
      const t = icon.getContext('2d');
      const extra = s.mount === 'face' ? 26 : 0;
      const k = Math.min(92 / (s.w * C + extra), 62 / (s.h * C + (type === 'grapple' ? 10 : 0)));
      t.setTransform(k, 0, 0, k, (104 - (s.w * C + extra) * k) / 2 + 2, (72 - s.h * C * k) / 2 + (type === 'grapple' ? 4 : 0));
      art(t, type, 0, 0, s.w * C, s.h * C, { t: 0.4, lit: 1, ang: -0.35, recoil: 0, charge: 0.7, loaded: true, hook: null });
      const b = h('button', { type: 'button', class: 'bh-pal', 'aria-pressed': 'false', 'data-type': type, onclick: () => chooseBuild(type) }, icon, h('span', { class: 'bh-pal__name' }, s.name), h('span', { class: 'bh-pal__cost' }, costNodes(s.cost)));
      if (B.TECH_OF[type]) b.dataset.tech = B.TECH_OF[type];
      b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && showTip(b, type), { signal });
      b.addEventListener('pointerleave', hideTip, { signal });
      palBtns[type] = b;
    }
    setCat('life');
    resize();

    const existing = loadSave();
    loop.start();
    if (existing) {
      M = existing;
      afterLoad();
      toast(`Back on the brink: ${B.DIFFS[M.diff].name}, ${fmtTime(M.time)} in.`);
    } else newMatchDialog(false);

    window.addEventListener('pagehide', save, { signal });
    window.addEventListener(
      'blur',
      () => {
        save();
        if (M && !M.over) {
          paused = true;
          renderHud();
        }
      },
      { signal },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) return;
        save();
        if (M && !M.over) {
          paused = true;
          renderHud();
        }
      },
      { signal },
    );

    if (DEBUG) {
      window.__brinkhold = {
        B,
        get M() {
          return M;
        },
        get wxClock() {
          return wxClock;
        },
        set wxClock(v) {
          wxClock = v;
        },
        wxFlash,
        wxGlimpse,
        get wxNoClouds() {
          return wxNoClouds;
        },
        set wxNoClouds(v) {
          wxNoClouds = !!v;
        },
        lamps: (side) => (bakes[side] ? bakes[side].lamps.map((l) => ({ x: side ? WORLD_W - l.x : l.x, y: l.y })) : []),
        get cam() {
          return cam;
        },
        get mode() {
          return mode;
        },
        get selected() {
          return selected;
        },
        get ghost() {
          return ghost;
        },
        get paused() {
          return paused;
        },
        get quality() {
          return qLevel;
        },
        floater,
        get floaters() {
          return fx.floaters;
        },
        setQuality(level) {
          qs.trial = null;
          qs.probeAt = -1;
          setQuality(level);
        },
        /** Sharpness controller, for tests: stop the live feed, then feed frame gaps (seconds) as a function of the current level. */
        qLive(on) {
          qLive = on;
          qs.last = 0;
        },
        qFeed(secs, gapOf) {
          for (let t = 0; t < secs; ) {
            const gap = gapOf(qLevel);
            qSample(gap);
            t += gap;
          }
        },
        qState() {
          return { level: qLevel, stopped: qs.stopped, hold: Math.max(0, qs.holdUntil - qs.clock), probing: qs.probeAt >= 0, trial: !!qs.trial, fails: qs.fails, clock: qs.clock };
        },
        /** Did the last frame draw this room? */
        drawn(side, id) {
          return drawnAt.get(`${side}:${id}`) === frameNo;
        },
        get speed() {
          return speed;
        },
        start(opts = {}) {
          overlay.hide();
          startMatch({ seed: 7, diff: 'normal', ...opts });
          return M.seed;
        },
        fast(seconds) {
          const n = Math.round(seconds / DT);
          for (let i = 0; i < n && !M.over; i++) B.step(M, DT);
          handleEvents();
          renderStocks();
          renderHud();
          for (const f of live) f();
        },
        screenOf(x, y) {
          const r = canvas.getBoundingClientRect();
          const p = toScreen(x, y);
          return { x: r.left + p.x, y: r.top + p.y };
        },
        cellScreen(side, c, r) {
          const F = M.sides[side];
          return this.screenOf(B.cellX(F, c) + C / 2, r * C + C / 2);
        },
        frame(which) {
          frameView(which, true);
        },
        look(x, y, z) {
          flight = null;
          cam.x = x;
          cam.y = y;
          if (z) cam.z = z;
          clampCam();
        },
        setPaused(v) {
          paused = v;
          renderHud();
        },
        save,
      };
    }

    return () => {
      save();
      if (DEBUG) delete window.__brinkhold;
    };
  },
});
