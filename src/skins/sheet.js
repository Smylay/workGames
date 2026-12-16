// "Cover Sheet" menu style: the menu disguised as a capacity-planning spreadsheet. Each game is a
// project row; the Project cell is a hyperlink that opens the game. Up / Down select a row, Enter
// opens it, Esc swaps the cover picture in the floating chart for a dull bar chart. Click a column
// title to sort; the tabs at the bottom filter by workstream (genre) or Priority (My List).
// The menu bar and most of the toolbar are decoration. Styles: src/styles/skin-sheet.css.
(function (WG) {
  'use strict';
  const { h } = WG;
  const kit = WG.skinKit;

  const WORKSTREAM = { arcade: 'Delivery', puzzle: 'Analysis', board: 'Governance', word: 'Comms' };
  const LETTERS = 'ABCDEFGHIJKLMNOP';
  const MAX_MINUTES = 90;
  const RAG_ORDER = { g: 0, a: 1, r: 2 };

  // Kept between visits to the menu.
  const state = { selectedId: null, sort: { key: 'ref', dir: 1 }, tab: 'all', bland: false, scrollTop: 0 };

  const workstream = (game) => {
    const genre = WG.catalog.genreOf(game);
    return WORKSTREAM[game.genre] || (genre ? genre.label : 'Other');
  };
  const resource = (game) => (game.players || '1 Player').replace(/ Players?/, ' FTE').replace(' vs AI', ' + AI');
  /** Red / amber / green by the longest session: up to 10 min green, up to 30 amber, longer red. */
  const rag = (game) => {
    const m = kit.minutes(game);
    if (!m || m.hi <= 10) return 'g';
    return m.hi <= 30 ? 'a' : 'r';
  };
  const ddmmyyyy = (time) => {
    const d = new Date(time);
    return [d.getDate(), d.getMonth() + 1].map((n) => String(n).padStart(2, '0')).join('/') + '/' + d.getFullYear();
  };

  function render(outlet) {
    const { catalog, store } = WG;
    document.title = 'Q4 Capacity Review v3 FINAL';
    const refOf = new Map(catalog.allGames.map((g, i) => [g.id, `WG-${String(i + 1).padStart(3, '0')}`]));
    let hits = null;
    let rows = [];

    const COLUMNS = [
      { key: 'ref', title: 'Ref', width: 70, value: (g) => catalog.allGames.indexOf(g) },
      { key: 'title', title: 'Project', width: 168, value: (g) => g.title.toLowerCase() },
      { key: 'stream', title: 'Workstream', width: 104, value: (g) => workstream(g) },
      { key: 'resource', title: 'Resource', width: 92, value: (g) => resource(g) },
      { key: 'effort', title: 'Est. effort', width: 150, value: (g) => (kit.minutes(g) ? kit.minutes(g).hi : 0) },
      { key: 'last', title: 'Last activity', width: 104, value: (g) => -(store.recent.playedAt(g.id) || 0) },
      { key: 'rag', title: 'RAG', width: 64, value: (g) => RAG_ORDER[rag(g)] },
      { key: 'priority', title: 'Priority', width: 86, value: (g) => (store.myList.has(g.id) ? 0 : 1) },
      { key: 'tags', title: 'Tags', width: 150, value: (g) => g.tags.join(', ').toLowerCase() },
      { key: 'notes', title: 'Notes', width: 380, value: (g) => g.description },
    ];
    const SPARE = 3; // empty columns after Notes
    const ROW_HEAD = 44;

    // ---- window chrome (decoration apart from Find and the style picker)
    const find = h('input', { class: 'sh-find', type: 'search', placeholder: 'Find in sheet', 'aria-label': 'Search games', autocomplete: 'off', spellcheck: 'false' });
    const titlebar = h(
      'header',
      { class: 'sh-title' },
      h('span', { class: 'sh-appicon', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
      h('span', { class: 'sh-docname' }, 'Q4 Capacity Review v3 FINAL'),
      h('span', { class: 'sh-saved', 'aria-hidden': 'true' }, '· All changes saved'),
      h('span', { class: 'sh-grow' }),
      h('label', { class: 'sh-findwrap' }, h('span', { 'aria-hidden': 'true' }, '⌕'), find),
      h('span', { class: 'sh-grow' }),
      h('span', { class: 'sh-win', 'aria-hidden': 'true' }, h('span', {}, '—'), h('span', {}, '▢'), h('span', {}, '✕')),
    );
    const menubar = h('div', { class: 'sh-menu', 'aria-hidden': 'true' }, ['File', 'Home', 'Insert', 'Layout', 'Formulas', 'Data', 'Review', 'View', 'Help'].map((m) => h('span', {}, m)));
    const sep = () => h('span', { class: 'sh-sep' });
    const tool = (text, cls = '') => h('span', { class: 'sh-tool ' + cls }, text);
    const toolbar = h(
      'div',
      { class: 'sh-tools' },
      h(
        'div',
        { class: 'sh-tools__deco', 'aria-hidden': 'true' },
        tool('↶'), tool('↷'), sep(),
        h('span', { class: 'sh-drop sh-drop--font' }, 'Calibri', h('i', {}, '▾')), h('span', { class: 'sh-drop' }, '11', h('i', {}, '▾')), sep(),
        tool('B', 'is-b'), tool('I', 'is-i'), tool('U', 'is-u'), sep(),
        tool('≡'), tool('≣'), sep(), tool('£'), tool('%'), tool('.00'), sep(),
        tool('⊞'), tool('A→Z'), tool('▽ Filter'), sep(), tool('Σ'),
      ),
      h('span', { class: 'sh-grow' }),
      WG.skins.picker('skin-picker--sheet'),
    );
    const nameBox = h('span', { class: 'sh-namebox', 'aria-hidden': 'true' });
    const formula = h('output', { class: 'sh-formula', 'aria-live': 'polite' });
    const fxbar = h('div', { class: 'sh-fx' }, nameBox, h('i', { 'aria-hidden': 'true' }, 'fx'), formula);

    // ---- the grid
    const colgroup = h(
      'colgroup',
      {},
      h('col', { style: `width:${ROW_HEAD}px` }),
      COLUMNS.map((c) => h('col', { style: `width:${c.width}px` })),
      Array.from({ length: SPARE }, () => h('col', { style: 'width:90px' })),
    );
    const letterRow = h(
      'tr',
      { class: 'sh-letters', 'aria-hidden': 'true' },
      h('th', { class: 'sh-corner' }),
      [...COLUMNS, ...Array(SPARE).fill(null)].map((_, i) => h('th', { 'data-col': i }, LETTERS[i])),
    );
    const titleRow = h('tr', { class: 'sh-heads' });
    const tbody = h('tbody');
    const table = h('table', { class: 'sh-table', style: `width:${ROW_HEAD + COLUMNS.reduce((s, c) => s + c.width, 0) + SPARE * 90}px` }, colgroup, h('thead', {}, letterRow, titleRow), tbody);
    const grid = h('div', { class: 'sh-grid', tabindex: '0', role: 'region', 'aria-label': 'Projects. Up and Down select a project, Enter opens it, Escape swaps the chart.' }, table);
    const chart = h('figure', { class: 'sh-chart' });
    const sheetArea = h('div', { class: 'sh-area' }, grid, chart);

    function sortRows(list) {
      const col = COLUMNS.find((c) => c.key === state.sort.key) || COLUMNS[0];
      const ref = (g) => catalog.allGames.indexOf(g);
      return [...list].sort((a, b) => {
        const va = col.value(a);
        const vb = col.value(b);
        const order = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return order * state.sort.dir || ref(a) - ref(b);
      });
    }

    function renderHeads() {
      titleRow.replaceChildren(
        h('th', { class: 'sh-rowno', 'aria-hidden': 'true' }, '1'),
        ...COLUMNS.map((c) => {
          const on = state.sort.key === c.key;
          const arrow = on ? (state.sort.dir > 0 ? '▲' : '▼') : '▾';
          return h(
            'th',
            { scope: 'col', 'aria-sort': on ? (state.sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
            h('button', { class: 'sh-sort' + (on ? ' is-on' : ''), type: 'button', title: `Sort by ${c.title}`, onclick: () => sortBy(c.key) }, h('span', {}, c.title), h('i', { 'aria-hidden': 'true' }, arrow)),
          );
        }),
        ...Array.from({ length: SPARE }, () => h('th', { 'aria-hidden': 'true' })),
      );
    }

    function sortBy(key) {
      state.sort = state.sort.key === key ? { key, dir: -state.sort.dir } : { key, dir: 1 };
      renderHeads();
      renderRows();
    }

    function effortCell(game) {
      const m = kit.minutes(game);
      const width = m ? Math.max(6, Math.round((Math.min(m.hi, MAX_MINUTES) / MAX_MINUTES) * 100)) : 0;
      return h('td', { class: 'sh-effort' }, m ? h('i', { class: 'sh-bar', style: `width:${width}%`, 'aria-hidden': 'true' }) : null, h('span', {}, game.playtime || '—'));
    }

    function starCell(game) {
      const on = store.myList.has(game.id);
      return h(
        'td',
        { class: 'sh-prio' },
        h(
          'button',
          { class: 'sh-star' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': String(on), 'aria-label': `${game.title} in My List`, title: on ? 'Remove from My List' : 'Add to My List', onclick: () => store.myList.toggle(game.id) },
          on ? '★' : '☆',
        ),
      );
    }

    function rowEl(game, i) {
      const played = store.recent.playedAt(game.id);
      const r = rag(game);
      return h(
        'tr',
        { class: 'sh-row', 'data-id': game.id, onclick: () => select(game.id), ondblclick: (e) => (e.target.closest('button') ? null : WG.router.playGame(game.id)) },
        h('th', { class: 'sh-rowno', 'aria-hidden': 'true' }, String(i + 2)),
        h('td', { class: 'sh-num' }, refOf.get(game.id)),
        h('td', { class: 'sh-project' }, h('button', { class: 'sh-link', type: 'button', title: `Open ${game.title}`, onclick: () => WG.router.playGame(game.id) }, game.title)),
        h('td', {}, workstream(game)),
        h('td', {}, resource(game)),
        effortCell(game),
        h('td', { class: 'sh-num' }, played ? ddmmyyyy(played) : ''),
        h('td', { class: `sh-rag sh-rag--${r}`, title: r === 'g' ? 'Green: 10 min or less' : r === 'a' ? 'Amber: up to 30 min' : 'Red: over 30 min' }, r.toUpperCase()),
        starCell(game),
        h('td', {}, game.tags.join(', ')),
        h('td', { class: 'sh-notes' }, game.description),
        Array.from({ length: SPARE }, () => h('td')),
      );
    }

    function blankRow(n) {
      return h('tr', { class: 'sh-blank', 'aria-hidden': 'true' }, h('th', { class: 'sh-rowno' }, String(n)), Array.from({ length: COLUMNS.length + SPARE }, () => h('td')));
    }

    function inTab(game) {
      if (state.tab === 'all') return true;
      if (state.tab === 'priority') return store.myList.has(game.id);
      return game.genre === state.tab;
    }

    function renderRows() {
      rows = sortRows(catalog.allGames.filter((g) => inTab(g) && (!hits || hits.has(g.id))));
      const filler = Math.max(8, 40 - rows.length);
      tbody.replaceChildren(
        ...rows.map(rowEl),
        ...(rows.length ? [] : [h('tr', { class: 'sh-none' }, h('th', { class: 'sh-rowno', 'aria-hidden': 'true' }, '2'), h('td', { colspan: String(COLUMNS.length + SPARE) }, hits ? `No projects match "${find.value.trim()}".` : state.tab === 'priority' ? 'No priority projects yet. Star a project to add it to My List.' : 'No projects.'))]),
        ...Array.from({ length: filler }, (_, k) => blankRow(Math.max(rows.length, 1) + 2 + k)),
      );
      if (!rows.some((g) => g.id === state.selectedId)) state.selectedId = rows.length ? rows[0].id : null;
      select(state.selectedId, { scroll: false });
      count.textContent = `Count: ${rows.length}`;
      const efforts = rows.map(kit.minutes).filter(Boolean);
      average.textContent = efforts.length ? `Average effort: ${(efforts.reduce((s, m) => s + m.hi, 0) / efforts.length).toFixed(1)} min` : '';
    }

    function select(id, { scroll = true } = {}) {
      state.selectedId = id;
      for (const tr of tbody.querySelectorAll('.sh-row.is-on')) tr.classList.remove('is-on');
      const index = rows.findIndex((g) => g.id === id);
      const game = rows[index];
      if (!game) {
        nameBox.textContent = 'B2';
        formula.textContent = '';
        drawChart(null);
        return;
      }
      const tr = tbody.querySelector(`.sh-row[data-id="${id}"]`);
      tr.classList.add('is-on');
      nameBox.textContent = `B${index + 2}`;
      formula.replaceChildren(h('b', {}, '=OPEN'), '(', h('s', {}, `"${game.title}"`), ')');
      if (scroll) {
        const top = tr.offsetTop - 48;
        const bottom = tr.offsetTop + tr.offsetHeight;
        if (top < grid.scrollTop) grid.scrollTop = top;
        else if (bottom > grid.scrollTop + grid.clientHeight) grid.scrollTop = bottom - grid.clientHeight;
      }
      drawChart(game);
    }

    function move(by) {
      if (!rows.length) return;
      const index = rows.findIndex((g) => g.id === state.selectedId);
      select(rows[Math.max(0, Math.min(rows.length - 1, index + by))].id);
    }

    // ---- floating chart
    const handles = () => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h('i', { class: `sh-handle sh-handle--${n}`, 'aria-hidden': 'true' }));
    function drawChart(game) {
      if (state.bland) {
        const data = catalog.genres.map((g, i) => ({
          label: WORKSTREAM[g.id] || g.label,
          value: catalog.allGames.filter((x) => x.genre === g.id).reduce((s, x) => s + (kit.minutes(x) ? kit.minutes(x).hi : 30), 0),
          colour: ['#5aa8b6', '#2e6f80', '#9cc9d2', '#c48a3a', '#7f8c99'][i % 5],
        }));
        const max = Math.max(1, ...data.map((d) => d.value));
        const step = Math.ceil(max / 4 / 10) * 10;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 370 220');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'Bar chart of effort by workstream');
        const slot = 320 / data.length;
        let inner = '<g class="sh-axis">';
        for (let t = 0; t <= 4; t++) {
          const y = 190 - (t * step * 168) / (step * 4);
          inner += `<line x1="40" x2="360" y1="${y}" y2="${y}"/><text x="34" y="${y + 4}" text-anchor="end">${t * step}</text>`;
        }
        data.forEach((d, i) => {
          const bh = (d.value / (step * 4)) * 168;
          const x = 40 + i * slot + slot * 0.2;
          inner += `<rect x="${x}" y="${190 - bh}" width="${slot * 0.6}" height="${bh}" fill="${d.colour}"/><text x="${x + slot * 0.3}" y="207" text-anchor="middle">${d.label}</text>`;
        });
        svg.innerHTML = inner + '</g>';
        chart.replaceChildren(...handles(), h('figcaption', {}, 'Fig. 1  Effort by workstream (mins)'), svg, h('p', {}, 'Source: resource tracker, w/c 14 Dec.'));
        return;
      }
      if (!game) {
        chart.replaceChildren(...handles(), h('figcaption', {}, 'Fig. 1  Project snapshot'), h('div', { class: 'sh-chart__empty' }, 'No project selected'));
        return;
      }
      chart.replaceChildren(
        ...handles(),
        h('figcaption', {}, `Fig. 1  Project snapshot: ${game.title}`),
        h('button', { class: 'sh-chart__open', type: 'button', title: `Open ${game.title}`, onclick: () => WG.router.playGame(game.id) }, h('img', { src: game.cover, alt: `${game.title} cover`, draggable: 'false' })),
        h('p', {}, game.description),
      );
    }

    // ---- tabs and status bar
    const tabDefs = [
      { id: 'all', label: 'All projects' },
      ...catalog.genres.map((g) => ({ id: g.id, label: WORKSTREAM[g.id] || g.label })),
      { id: 'priority', label: 'Priority' },
    ];
    const tabs = h('nav', { class: 'sh-tabs', 'aria-label': 'Sheets' });
    function renderTabs() {
      tabs.replaceChildren(
        h('span', { class: 'sh-tabs__nav', 'aria-hidden': 'true' }, '◀', '▶', '+'),
        ...tabDefs.map((t) =>
          h(
            'button',
            {
              class: 'sh-tab' + (t.id === state.tab ? ' is-on' : ''),
              type: 'button',
              'aria-pressed': String(t.id === state.tab),
              onclick: () => {
                state.tab = t.id;
                renderTabs();
                renderRows();
                grid.scrollTop = 0;
              },
            },
            t.label,
            t.id === 'priority' ? h('small', {}, String(store.myList.ids().length)) : null,
          ),
        ),
      );
    }
    const count = h('span');
    const average = h('span', { class: 'sh-avg' });
    const statusbar = h(
      'footer',
      { class: 'sh-status' },
      h('span', {}, 'Ready'),
      h('span', { class: 'sh-grow' }),
      h('span', { class: 'sh-hint' }, 'Enter opens · Esc swaps the chart'),
      average,
      count,
      h('span', { 'aria-hidden': 'true' }, '100%'),
    );

    // ---- input
    let findTimer = 0;
    find.addEventListener('input', () => {
      clearTimeout(findTimer);
      findTimer = setTimeout(() => {
        hits = kit.searchIds(find.value);
        renderRows();
        grid.scrollTop = 0;
      }, 120);
    });
    find.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        find.value = '';
        hits = null;
        renderRows();
      } else if (event.key === 'Enter' || event.key === 'ArrowDown') {
        event.preventDefault();
        clearTimeout(findTimer);
        hits = kit.searchIds(find.value);
        renderRows();
        grid.focus({ preventScroll: true });
      }
    });

    const onKey = (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const t = event.target;
      if (t.closest && t.closest('input, select, textarea')) return;
      const onButton = t.closest && t.closest('button');
      switch (event.key) {
        case 'ArrowDown':
          move(1);
          break;
        case 'ArrowUp':
          move(-1);
          break;
        case 'PageDown':
          move(10);
          break;
        case 'PageUp':
          move(-10);
          break;
        case 'Home':
          move(-rows.length);
          break;
        case 'End':
          move(rows.length);
          break;
        case 'Enter':
          if (onButton || !state.selectedId) return;
          WG.router.playGame(state.selectedId);
          break;
        case 'Escape':
          state.bland = !state.bland;
          drawChart(rows.find((g) => g.id === state.selectedId) || null);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);

    const unsubscribe = store.subscribe((change) => {
      if (change.type !== 'list') return;
      const top = grid.scrollTop;
      const hadStar = document.activeElement && document.activeElement.classList.contains('sh-star');
      renderTabs();
      renderRows();
      grid.scrollTop = top;
      if (hadStar) {
        const star = tbody.querySelector(`.sh-row[data-id="${change.id}"] .sh-star`);
        (star || grid).focus({ preventScroll: true });
      }
    });

    outlet.append(h('div', { class: 'sh' }, titlebar, menubar, toolbar, fxbar, sheetArea, tabs, statusbar));
    if (!state.selectedId || !catalog.getGame(state.selectedId)) {
      const recent = kit.recentGames(1)[0];
      state.selectedId = (recent || catalog.allGames[0]).id;
    }
    renderHeads();
    renderTabs();
    renderRows();
    if (state.scrollTop) grid.scrollTop = state.scrollTop;
    else select(state.selectedId);

    return () => {
      state.scrollTop = grid.scrollTop;
      clearTimeout(findTimer);
      document.removeEventListener('keydown', onKey);
      unsubscribe();
    };
  }

  WG.skins.register({ id: 'sheet', label: 'Cover Sheet', render });
})(window.WorkGames);
