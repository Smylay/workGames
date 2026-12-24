// Menu styles ("skins"). The menu page (#/) can be drawn several ways: Classic (src/views/home.js)
// and the styles in src/skins/. Each one registers itself here with
//   WG.skins.register({ id, label, render(outlet) => cleanup? })
// and is drawn by WG.renderHome, the view the router uses for #/. The choice is saved in
// localStorage; WG.skins.picker() is the "Style" dropdown each style puts in its top bar.
// Each style's CSS lives in src/styles/skin-<id>.css, scoped under its own root class.
(function (WG) {
  'use strict';
  const { h } = WG;

  const list = [];

  function register(skin) {
    list.push(skin);
  }

  /** The saved style, or the first registered (Classic) when none is saved or it is unknown. */
  function current() {
    const id = WG.store.skin.get();
    return list.find((skin) => skin.id === id) || list[0];
  }

  function set(id) {
    if (!list.some((skin) => skin.id === id)) return;
    WG.store.skin.set(id);
    window.scrollTo(0, 0);
    WG.router.refresh();
    // Keep keyboard users on the picker they just used.
    const select = document.querySelector('.skin-picker__select');
    if (select) select.focus({ preventScroll: true });
  }

  /** Router view for #/: draws the current style. */
  function renderHome(outlet) {
    const skin = current();
    document.documentElement.dataset.skin = skin.id;
    const cleanup = skin.render(outlet);
    return () => {
      delete document.documentElement.dataset.skin;
      if (typeof cleanup === 'function') cleanup();
    };
  }

  /** The "Style" dropdown. Each style places it in its own top bar and styles it. */
  function picker(className = '') {
    const active = current();
    const select = h(
      'select',
      { class: 'skin-picker__select', 'aria-label': 'Menu style' },
      list.map((skin) => h('option', { value: skin.id, selected: skin === active }, skin.label)),
    );
    select.addEventListener('change', () => set(select.value));
    return h('label', { class: `skin-picker ${className}`, title: 'Change how the menu looks' }, h('span', { class: 'skin-picker__label' }, 'Style'), select);
  }

  // ---------- helpers the styles share ----------

  // Main colour of each cover (its most used saturated colour), for spines, plates and tints.
  // A game missing here gets a colour made from its id.
  const ACCENT = {
    'ace-high': '#1c7ed6', 'apex-circuit': '#ff3030', 'atom-works': '#4cc9f0', blackseam: '#ffb23e',
    'brick-breaker': '#feca57', brinkhold: '#46e8ff', contrail: '#4cc9f0', 'copy-that': '#50ff96',
    'daily-grind': '#ffd700', 'fast-lane': '#ff2e3d', 'four-in-a-row': '#d9a300', 'last-light': '#4dabf7',
    'launch-lab': '#ffd23f', 'memory-match': '#ffb703', 'mine-field': '#4cc9f0', 'number-merge': '#4895ef',
    'paddle-ball': '#e2602a', 'pip-roll': '#f08c00', 'ruin-runner': '#ffa62b', 'siege-line': '#ff4d6d',
    'sliding-puzzle': '#2aa39b', snake: '#25b872', 'space-rocks': '#ff9f1c', sudoku: '#7b8cde',
    swarmbreak: '#c7f464', throughput: '#ff4b3e', 'tic-tac-toe': '#ff2e88', trundlers: '#c0692a',
    'word-guess': '#f59e0b', 'word-scramble': '#ff9e00',
  };

  function hslHex(hue, sat, light) {
    const a = sat * Math.min(light, 1 - light);
    const f = (n) => {
      const k = (n + hue / 30) % 12;
      const c = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(c * 255).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  function accent(game) {
    if (ACCENT[game.id]) return ACCENT[game.id];
    let hash = 0;
    for (const ch of game.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return hslHex(hash % 360, 0.7, 0.55);
  }

  /** Blend two #rrggbb colours: mix('#ff0000', '#000000', 0.5) → '#800000'. */
  function mix(a, b, t) {
    const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  /** "2–5 min" → { lo: 2, hi: 5 }; "10 min" → { lo: 10, hi: 10 }; "Any time" → null. */
  function minutes(game) {
    const m = String(game.playtime || '').match(/(\d+)(?:\s*[–-]\s*(\d+))?\s*min/);
    return m ? { lo: +m[1], hi: +(m[2] || m[1]) } : null;
  }

  /** "1 Player" → "1P", "1–2 Players" → "1–2P", "1 Player vs AI" → "1P+AI". */
  function shortPlayers(game) {
    return (game.players || '1 Player').replace(/ Players?/, 'P').replace(' vs AI', '+AI');
  }

  function startOfDay(time) {
    const d = new Date(time);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** "Today", "Yesterday", "3 days ago", "12 Dec", or null if never played. */
  function playedLabel(id) {
    const at = WG.store.recent.playedAt(id);
    if (at == null) return null;
    const days = Math.round((startOfDay(Date.now()) - startOfDay(at)) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function playedToday(id) {
    const at = WG.store.recent.playedAt(id);
    return at != null && startOfDay(at) === startOfDay(Date.now());
  }

  /** Games played most recently first. */
  function recentGames(limit = 12) {
    return WG.catalog.gamesByIds(WG.store.recent.ids()).slice(0, limit);
  }

  /** Set of ids matching a search query (same rules as the Classic search), or null for no query. */
  function searchIds(query) {
    const q = String(query || '').trim();
    return q ? new Set(WG.catalog.searchGames(q).map((g) => g.id)) : null;
  }

  let uid = 0;
  /** Unique id for SVG defs (patterns, gradients) inside one page. */
  function nextId(prefix) {
    uid += 1;
    return `${prefix}-${uid}`;
  }

  WG.skins = { register, current, set, picker, list };
  WG.skinKit = { accent, mix, minutes, shortPlayers, playedLabel, playedToday, recentGames, searchIds, nextId };
  WG.renderHome = renderHome;
})(window.WorkGames);
