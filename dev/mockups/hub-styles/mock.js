// Shared data and helpers for the hub style mockups in this folder. The app does not load this.
// Each mockup is a plain page that loads ../../../games/registry.js first, then this file, so it
// works by double-clicking, like the real hub.
(function () {
  'use strict';

  const WG = window.WorkGames;
  const ROOT = '../../../';

  // Main colour of each cover (most used saturated colour in its SVG), for spines, lamps and tints.
  const ACCENT = {
    'ace-high': '#1c7ed6', 'apex-circuit': '#ff3030', 'atom-works': '#4cc9f0', blackseam: '#ffb23e',
    'brick-breaker': '#feca57', brinkhold: '#46e8ff', contrail: '#4cc9f0', 'copy-that': '#50ff96',
    'daily-grind': '#ffd700', 'fast-lane': '#ff2e3d', 'four-in-a-row': '#d9a300', 'last-light': '#4dabf7',
    'launch-lab': '#ffd23f', 'memory-match': '#ffb703', 'mine-field': '#4cc9f0', 'number-merge': '#4895ef',
    'paddle-ball': '#3a6fd8', 'pip-roll': '#f08c00', 'ruin-runner': '#ffa62b', 'siege-line': '#ff4d6d',
    'sliding-puzzle': '#2aa39b', snake: '#3dff8f', 'space-rocks': '#ff9f1c', sudoku: '#7b8cde',
    swarmbreak: '#c7f464', throughput: '#ff4b3e', 'tic-tac-toe': '#ff2e88', trundlers: '#c0692a',
    'word-guess': '#f59e0b', 'word-scramble': '#ff9e00',
  };

  const genreLabel = Object.fromEntries(WG.genres.map((g) => [g.id, g.label]));

  /** "2–5 min" → { lo: 2, hi: 5 }; "Any time" → null. */
  function minutes(text) {
    const m = String(text || '').match(/(\d+)(?:\s*[–-]\s*(\d+))?\s*min/);
    return m ? { lo: +m[1], hi: +(m[2] || m[1]) } : null;
  }

  const games = WG.games.map((g) =>
    Object.freeze({
      ...g,
      cover: ROOT + (g.cover || `games/${g.id}/cover.svg`),
      accent: ACCENT[g.id] || '#8899aa',
      genreLabel: genreLabel[g.genre] || g.genre,
      minutes: minutes(g.playtime),
      tags: g.tags || [],
    }),
  );
  const byId = new Map(games.map((g) => [g.id, g]));

  function readArray(key) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  // The real hub's "Continue Playing" list. A fresh browser has none, so the mockups fall back to
  // a few games to show what the section looks like.
  const storedRecent = readArray('workgames:recent').filter((id) => byId.has(id));
  const recentIds = storedRecent.length ? storedRecent : ['contrail', 'atom-works', 'snake', 'blackseam', 'sudoku'];

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'style' && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) k.startsWith('--') ? el.style.setProperty(k, v) : (el.style[k] = v);
      }
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    (function add(list) {
      for (const c of list) {
        if (c == null || c === false || c === true) continue;
        if (Array.isArray(c)) add(c);
        else el.append(c instanceof Node ? c : String(c));
      }
    })(children);
    return el;
  }

  /** Mix a hex colour towards another: mix('#ff0000', '#000000', 0.5) → '#800000'. */
  function mix(a, b, t) {
    const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  function play(id) {
    location.href = `${ROOT}index.html#/play/${id}`;
  }

  const MOCKS = [
    { file: 'a-launcher.html', name: 'Launcher' },
    { file: 'b-stacks.html', name: 'The Stacks' },
    { file: 'c-test-hall.html', name: 'Test Hall' },
    { file: 'd-breaktime.html', name: 'Breaktime' },
    { file: 'e-cover-sheet.html', name: 'Cover Sheet' },
  ];

  /** Small floating pill to flip between mockups. Hidden inside the overview's previews. */
  function switcher(file) {
    if (window.self !== window.top) return;
    const i = MOCKS.findIndex((m) => m.file === file);
    const prev = MOCKS[(i + MOCKS.length - 1) % MOCKS.length];
    const next = MOCKS[(i + 1) % MOCKS.length];
    const css = h(
      'style',
      {},
      `.mock-switch{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:2px;
        padding:4px;border-radius:999px;background:rgba(12,12,14,.86);color:#fff;font:600 12px/1 "Segoe UI",Inter,Arial,sans-serif;
        box-shadow:0 6px 24px rgba(0,0,0,.4);backdrop-filter:blur(6px)}
       .mock-switch a{color:#fff;text-decoration:none;padding:7px 11px;border-radius:999px}
       .mock-switch a:hover{background:rgba(255,255,255,.14)}
       .mock-switch span{padding:0 8px;opacity:.75;white-space:nowrap}`,
    );
    document.head.append(css);
    document.body.append(
      h(
        'nav',
        { class: 'mock-switch', 'aria-label': 'Mockups' },
        h('a', { href: prev.file, title: prev.name }, '‹'),
        h('span', {}, `Mockup ${i + 1} of ${MOCKS.length} · ${MOCKS[i].name}`),
        h('a', { href: next.file, title: next.name }, '›'),
        h('a', { href: 'index.html' }, 'All'),
      ),
    );
  }

  window.Mock = { games, genres: WG.genres, byId, recentIds, h, mix, play, switcher, MOCKS };
})();
