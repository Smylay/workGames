// Launcher menu style: a desktop game-library client. Every game in a sidebar list, a banner for
// the selected game with a Play bar, then recent games and a capsule grid per genre.
// Click selects, double-click or Enter on the selected game plays. Styles: src/styles/skin-launcher.css.
(function (WG) {
  'use strict';
  const { h, icon } = WG;
  const kit = WG.skinKit;

  // Kept between visits to the menu, so coming back from a game shows the same place.
  let selectedId = null;
  let mainScroll = 0;
  const collapsed = new Set();

  function render(outlet) {
    const { catalog, store } = WG;
    document.title = 'WorkGames · Library';
    let query = '';

    if (!catalog.getGame(selectedId)) {
      const recent = kit.recentGames(1)[0];
      selectedId = (recent || catalog.featuredGame()).id;
    }
    const selected = () => catalog.getGame(selectedId);

    // ---- top bar
    const top = h(
      'header',
      { class: 'ln-top' },
      h('div', { class: 'ln-logo' }, h('i', { 'aria-hidden': 'true' }, 'W'), 'WorkGames'),
      h('span', { class: 'ln-tab' }, 'LIBRARY'),
      h('span', { class: 'ln-count' }, `${catalog.allGames.length} games`),
      h('span', { class: 'ln-grow' }),
      WG.skins.picker('skin-picker--launcher'),
    );

    // ---- sidebar
    const input = h('input', { class: 'ln-search', type: 'search', placeholder: 'Search by title, genre or tag', 'aria-label': 'Search games', autocomplete: 'off', spellcheck: 'false' });
    const list = h('div', { class: 'ln-list', role: 'listbox', 'aria-label': 'Games' });
    const side = h('aside', { class: 'ln-side' }, h('div', { class: 'ln-side__search' }, input), list);

    function sideRow(game) {
      const on = game.id === selectedId;
      return h(
        'button',
        {
          class: 'ln-row' + (on ? ' is-on' : ''),
          type: 'button',
          role: 'option',
          'aria-selected': String(on),
          'data-id': game.id,
          onclick: () => select(game.id),
          ondblclick: () => WG.router.playGame(game.id),
        },
        h('img', { src: game.cover, alt: '', loading: 'lazy', draggable: 'false' }),
        h('span', {}, game.title),
      );
    }

    function renderSide() {
      const hits = kit.searchIds(query);
      const keep = (game) => !hits || hits.has(game.id);
      const byTitle = (a, b) => a.title.localeCompare(b.title);
      const groups = [
        { id: 'list', label: 'MY LIST', games: catalog.gamesByIds(store.myList.ids()) },
        ...catalog.genres.map((genre) => ({ id: genre.id, label: genre.label.toUpperCase(), games: catalog.allGames.filter((g) => g.genre === genre.id) })),
      ];
      const known = new Set(catalog.genres.map((g) => g.id));
      const other = catalog.allGames.filter((g) => !known.has(g.genre));
      if (other.length) groups.push({ id: 'other', label: 'OTHER', games: other });

      const nodes = groups.map((group) => {
        const games = group.games.filter(keep).sort(byTitle);
        if (!games.length) return null;
        const shut = collapsed.has(group.id) && !query;
        return h(
          'div',
          { class: 'ln-group' },
          h(
            'button',
            {
              class: 'ln-group__head',
              type: 'button',
              'aria-expanded': String(!shut),
              onclick: () => {
                if (collapsed.has(group.id)) collapsed.delete(group.id);
                else collapsed.add(group.id);
                renderSide();
              },
            },
            h('span', { class: 'ln-caret', 'aria-hidden': 'true' }, shut ? '▸' : '▾'),
            group.label,
            h('em', {}, `(${games.length})`),
          ),
          shut ? null : games.map(sideRow),
        );
      });
      list.replaceChildren(...nodes.filter(Boolean));
      if (!list.children.length) list.append(h('p', { class: 'ln-empty' }, `No games match “${query}”.`));
    }

    // Arrow keys move through the list; Enter plays the selected game.
    list.addEventListener('keydown', (event) => {
      const rows = [...list.querySelectorAll('.ln-row')];
      const index = rows.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const next = rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
        if (next) {
          select(next.dataset.id, { keepScroll: true });
          const again = list.querySelector(`.ln-row[data-id="${next.dataset.id}"]`);
          if (again) again.focus();
        }
      } else if (event.key === 'Enter' && index >= 0 && rows[index].dataset.id === selectedId) {
        event.preventDefault();
        WG.router.playGame(selectedId);
      }
    });

    // ---- main pane
    const main = h('main', { class: 'ln-main' });

    function capsule(game, wide) {
      const when = wide ? kit.playedLabel(game.id) : null;
      return h(
        'button',
        {
          class: 'ln-cap' + (wide ? ' ln-cap--wide' : '') + (game.id === selectedId ? ' is-on' : ''),
          type: 'button',
          'aria-label': game.title,
          onclick: () => select(game.id),
          ondblclick: () => WG.router.playGame(game.id),
        },
        h('img', { src: game.cover, alt: '', loading: 'lazy', draggable: 'false' }),
        when ? h('small', { class: 'ln-cap__when' }, when) : null,
        h('b', { class: 'ln-cap__title' }, game.title),
      );
    }

    function stat(label, value) {
      return h('div', { class: 'ln-stat' }, h('small', {}, label), h('span', {}, value));
    }

    function renderMain(keepScroll) {
      const game = selected();
      const genre = catalog.genreOf(game);
      const hits = kit.searchIds(query);
      const inList = store.myList.has(game.id);
      const star = h(
        'button',
        {
          class: 'ln-icon-btn' + (inList ? ' is-on' : ''),
          type: 'button',
          'aria-pressed': String(inList),
          title: inList ? 'Remove from My List' : 'Add to My List',
          'aria-label': inList ? `Remove ${game.title} from My List` : `Add ${game.title} to My List`,
          onclick: () => store.myList.toggle(game.id),
        },
        h('span', { 'aria-hidden': 'true' }, inList ? '★' : '☆'),
      );

      const recent = kit.recentGames(5);
      const shelves = catalog.genres
        .map((g) => ({ genre: g, games: catalog.allGames.filter((x) => x.genre === g.id && (!hits || hits.has(x.id))) }))
        .filter((s) => s.games.length);

      main.replaceChildren(
        h(
          'section',
          { class: 'ln-hero' },
          h('div', { class: 'ln-hero__blur', style: `background-image: url("${game.cover}")` }),
          h('img', { class: 'ln-hero__art', src: game.cover, alt: '', draggable: 'false' }),
          h(
            'div',
            { class: 'ln-hero__logo' },
            h('h1', {}, game.title),
            h('p', {}, [genre && genre.label, ...game.tags].filter(Boolean).join(' · ').toUpperCase()),
          ),
        ),
        h(
          'div',
          { class: 'ln-playbar' },
          h('button', { class: 'ln-play', type: 'button', onclick: () => WG.router.playGame(game.id) }, icon('play'), 'PLAY'),
          stat('LAST PLAYED', kit.playedLabel(game.id) || 'Never'),
          stat('SESSION', game.playtime || '—'),
          stat('PLAYERS', game.players || '1 Player'),
          h('span', { class: 'ln-grow' }),
          star,
        ),
        h(
          'div',
          { class: 'ln-detail' },
          h(
            'div',
            {},
            h('h2', { class: 'ln-h' }, 'ABOUT THIS GAME'),
            h('p', { class: 'ln-desc' }, game.description),
            game.controls ? [h('h2', { class: 'ln-h' }, 'CONTROLS'), h('p', { class: 'ln-controls' }, game.controls)] : null,
          ),
          h(
            'div',
            { class: 'ln-card' },
            h('h2', { class: 'ln-h' }, 'DETAILS'),
            h(
              'dl',
              { class: 'ln-kv' },
              h('dt', {}, 'Genre'), h('dd', {}, genre ? genre.label : '—'),
              h('dt', {}, 'Players'), h('dd', {}, game.players || '1 Player'),
              h('dt', {}, 'Session'), h('dd', {}, game.playtime || '—'),
              h('dt', {}, 'Runs'), h('dd', {}, 'Offline, in this browser'),
            ),
            game.tags.length ? h('div', { class: 'ln-chips' }, game.tags.map((t) => h('span', {}, t))) : null,
          ),
        ),
        h(
          'section',
          { class: 'ln-shelf' },
          !hits && recent.length
            ? [h('h2', { class: 'ln-shelf__head' }, 'RECENT GAMES'), h('div', { class: 'ln-recent' }, recent.map((g) => capsule(g, true)))]
            : null,
          hits && !hits.size ? h('p', { class: 'ln-empty' }, `No games match “${query}”.`) : null,
          shelves.map((s) => [
            h('h2', { class: 'ln-shelf__head', id: `ln-${s.genre.id}` }, s.genre.title.toUpperCase(), h('em', {}, `(${s.games.length})`)),
            h('div', { class: 'ln-grid' }, s.games.map((g) => capsule(g))),
          ]),
        ),
      );
      if (keepScroll !== undefined) main.scrollTop = keepScroll;
    }

    function select(id, { keepScroll = false } = {}) {
      if (!catalog.getGame(id)) return;
      const changed = id !== selectedId;
      selectedId = id;
      renderSide();
      renderMain(main.scrollTop);
      if (changed && !keepScroll) main.scrollTo({ top: 0, behavior: 'smooth' });
    }

    let searchTimer = 0;
    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        query = input.value.trim();
        renderSide();
        renderMain(main.scrollTop);
      }, 120);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        input.value = '';
        query = '';
        renderSide();
        renderMain(main.scrollTop);
      } else if (event.key === 'Enter') {
        const first = list.querySelector('.ln-row');
        if (first) select(first.dataset.id);
      }
    });

    const unsubscribe = store.subscribe((change) => {
      if (change.type !== 'list') return;
      renderSide();
      renderMain(main.scrollTop);
    });

    const status = h(
      'footer',
      { class: 'ln-status' },
      h('span', {}, h('i', { class: 'ln-dot', 'aria-hidden': 'true' }), 'Offline: everything runs in this browser'),
      h('span', {}, 'Double-click a game, or press Enter on it, to play'),
    );

    const root = h('div', { class: 'ln' }, top, h('div', { class: 'ln-body' }, side, main), status);
    outlet.append(root);
    renderSide();
    renderMain(mainScroll);
    const current = list.querySelector('.ln-row.is-on');
    if (current) current.scrollIntoView({ block: 'center' });

    return () => {
      mainScroll = main.scrollTop;
      clearTimeout(searchTimer);
      unsubscribe();
    };
  }

  WG.skins.register({ id: 'launcher', label: 'Launcher', render });
})(window.WorkGames);
