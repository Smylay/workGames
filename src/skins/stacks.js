// "The Stacks" menu style: a games library. Each genre is a shelf of boxed games, spine out
// (thicker for longer games); small genres share a shelf. The top shelf holds the staff pick and
// what you played last. Click a spine to pull the box out. My List shows as a "Reserved" slip.
// Styles: src/styles/skin-stacks.css.
(function (WG) {
  'use strict';
  const { h, icon } = WG;
  const kit = WG.skinKit;

  const BIG_SHELF = 6; // genres with this many games get a shelf of their own

  function widthFor(game) {
    const m = kit.minutes(game);
    const hi = m ? m.hi : 30;
    return hi <= 5 ? 34 : hi <= 15 ? 40 : hi <= 40 ? 48 : 56;
  }

  function heightFor(game) {
    const m = kit.minutes(game);
    return m && m.hi > 40 ? 240 : 222;
  }

  function colours(game) {
    const a = kit.accent(game);
    return `--c:${kit.mix(a, '#0d0a08', 0.58)};--a:${a};`;
  }

  /** The first sentence of the description, for the staff pick card. */
  function firstSentence(text) {
    const m = String(text || '').match(/^.*?[.!?](?=\s|$)/);
    return m ? m[0] : text;
  }

  function render(outlet) {
    const { catalog, store } = WG;
    document.title = 'WorkGames · The Stacks';
    const featured = catalog.featuredGame();

    // ---- hover card
    const tip = h('div', { class: 'st-tip', 'aria-hidden': 'true' });
    function showTip(game, el) {
      tip.replaceChildren(
        h('img', { src: game.cover, alt: '' }),
        h('b', {}, game.title),
        h('small', {}, [catalog.genreOf(game) && catalog.genreOf(game).label, game.playtime].filter(Boolean).join(' · ')),
      );
      const r = el.getBoundingClientRect();
      tip.style.left = `${Math.min(innerWidth - 250, Math.max(10, r.left + r.width / 2 - 118))}px`;
      tip.style.top = `${Math.max(10, r.top - 196)}px`;
      tip.classList.add('is-on');
    }
    const hideTip = () => tip.classList.remove('is-on');
    const hover = (game) => ({
      onmouseenter: (e) => showTip(game, e.currentTarget),
      onmouseleave: hideTip,
      onfocus: (e) => showTip(game, e.currentTarget),
      onblur: hideTip,
    });

    // ---- the pieces on a shelf
    const reserved = () => new Set(store.myList.ids());
    let reservedIds = reserved();
    const slip = (game) => (reservedIds.has(game.id) ? h('span', { class: 'st-slip' }, 'RESERVED') : null);

    function spine(game) {
      const size = game.title.length > 15 ? 12 : game.title.length > 11 ? 13 : 15;
      return h(
        'button',
        {
          class: 'st-spine st-item',
          type: 'button',
          'data-id': game.id,
          'aria-label': game.title,
          style: `--w:${widthFor(game)}px;--h:${heightFor(game)}px;${colours(game)}`,
          onclick: () => openCase(game),
          ...hover(game),
        },
        h('span', { class: 'st-spine__top' }, game.isNew ? h('em', {}, 'NEW') : h('i', {}, 'W')),
        h('span', { class: 'st-spine__title', style: `font-size:${size}px` }, game.title),
        h('span', { class: 'st-spine__band' }),
        h('span', { class: 'st-spine__foot' }, kit.shortPlayers(game)),
        slip(game),
      );
    }

    function box(game, { lean = false, stamp = null } = {}) {
      const genre = catalog.genreOf(game);
      return h(
        'button',
        {
          class: 'st-box st-item' + (lean ? ' st-box--lean' : ''),
          type: 'button',
          'data-id': game.id,
          'aria-label': game.title,
          style: `--a:${kit.accent(game)};`,
          onclick: () => openCase(game),
        },
        h('img', { src: game.cover, alt: '', draggable: 'false', loading: 'lazy' }),
        h('span', { class: 'st-box__band' }, h('small', {}, `WORKGAMES · ${genre ? genre.label.toUpperCase() : 'GAME'}`), h('b', {}, game.title)),
        stamp ? h('span', { class: 'st-box__stamp' }, stamp) : null,
        slip(game),
      );
    }

    function flat(game, length) {
      return h(
        'button',
        {
          class: 'st-flat st-item',
          type: 'button',
          'data-id': game.id,
          'aria-label': game.title,
          style: `--len:${length}px;${colours(game)}`,
          onclick: () => openCase(game),
          ...hover(game),
        },
        h('i', {}, 'W'),
        h('span', {}, game.title),
      );
    }

    const bookend = () => h('span', { class: 'st-bookend', 'aria-hidden': 'true' });
    const gap = () => h('span', { class: 'st-gap', 'aria-hidden': 'true' });
    const plant = () =>
      h('span', { class: 'st-plant', 'aria-hidden': 'true' }, h('i', { class: 'st-plant__cac' }), h('i', { class: 'st-plant__arm st-plant__arm--l' }), h('i', { class: 'st-plant__arm st-plant__arm--r' }), h('i', { class: 'st-plant__rim' }), h('i', { class: 'st-plant__pot' }));

    function shelf(label, kids, id) {
      return h(
        'section',
        { class: 'st-shelf', id, 'aria-label': label },
        h('div', { class: 'st-shelf__space' }, kids),
        h('div', { class: 'st-plank' }, h('span', { class: 'st-label' }, label)),
      );
    }

    // ---- shelves
    function staffShelf() {
      const recent = kit.recentGames(4);
      const shown = recent.length ? recent : catalog.allGames.filter((g) => g.trending && g !== featured).slice(0, 4);
      const stampFor = (game) => {
        if (!recent.length) return game.isNew ? 'NEW IN' : null;
        const when = kit.playedLabel(game.id);
        if (!when) return null;
        return `Borrowed ${/^\d+ [A-Z]/.test(when) ? when : when.toLowerCase()}`; // "12 Dec" keeps its capital
      };
      return shelf(
        recent.length ? 'STAFF PICK · RECENTLY BORROWED' : 'STAFF PICK · NEW IN',
        [
          featured
            ? h('div', { class: 'st-talker' }, h('b', {}, 'STAFF PICK'), `“${featured.title}. ${firstSentence(featured.description)}”`)
            : null,
          featured ? box(featured) : null,
          gap(),
          shown.map((game) => box(game, { stamp: stampFor(game) })),
          bookend(),
        ],
        'st-staff',
      );
    }

    function genreShelves() {
      const known = new Set(catalog.genres.map((g) => g.id));
      const groups = catalog.genres
        .map((genre) => ({ id: genre.id, label: genre.label.toUpperCase(), games: catalog.allGames.filter((g) => g.genre === genre.id) }))
        .filter((g) => g.games.length);
      const other = catalog.allGames.filter((g) => !known.has(g.genre));
      if (other.length) groups.push({ id: 'other', label: 'OTHER', games: other });

      // Big genres get their own shelf; runs of small ones share.
      const rows = [];
      let small = null;
      for (const group of groups) {
        if (group.games.length >= BIG_SHELF) {
          if (small) rows.push(small);
          small = null;
          rows.push([group]);
        } else {
          small = small || [];
          small.push(group);
        }
      }
      if (small) rows.push(small);

      let bigIndex = 0;
      return rows.map((row) => {
        const label = row.map((g) => `${g.label} · ${g.games.length}`).join('   ·   ');
        const id = `st-${row.map((g) => g.id).join('-')}`;
        if (row.length === 1 && row[0].games.length >= BIG_SHELF) {
          const { games } = row[0];
          // A face-out pick (trending or top-ranked, not the staff pick), the three longest titles
          // lying flat (they read better), the rest spine out.
          const pick =
            games.find((g) => g.trending && g !== featured) ||
            games.filter((g) => g.rank).sort((a, b) => a.rank - b.rank)[0] ||
            games.find((g) => g !== featured) ||
            games[0];
          const rest = games.filter((g) => g !== pick);
          const flats = games.length >= 8 ? [...rest].sort((a, b) => b.title.length - a.title.length).slice(0, 3) : [];
          const spines = rest.filter((g) => !flats.includes(g));
          const index = bigIndex++;
          return shelf(
            label,
            [
              bookend(),
              spines.map(spine),
              flats.length ? h('div', { class: 'st-stack' }, flats.map((g, i) => flat(g, 216 - i * 14))) : null,
              gap(),
              index % 2 === 1 ? plant() : null,
              box(pick, { lean: index % 2 === 0 }),
            ],
            id,
          );
        }
        return shelf(
          label,
          row.map((group, i) => [i ? gap() : null, bookend(), group.games.map(spine), bookend()]),
          id,
        );
      });
    }

    const bookcase = h('main', { class: 'st-case' });
    function renderShelves() {
      reservedIds = reserved();
      bookcase.replaceChildren(staffShelf(), ...genreShelves());
      applySearch();
    }

    // ---- card-catalogue search: dims what doesn't match
    const input = h('input', { class: 'st-search', type: 'search', placeholder: 'Title, genre or tag…', 'aria-label': 'Search the shelves', autocomplete: 'off', spellcheck: 'false' });
    const count = h('span', { class: 'st-count', 'aria-live': 'polite' });
    function applySearch() {
      const hits = kit.searchIds(input.value);
      for (const el of bookcase.querySelectorAll('.st-item')) el.classList.toggle('is-dim', !!hits && !hits.has(el.dataset.id));
      count.textContent = hits ? `${hits.size} found` : '';
    }
    input.addEventListener('input', applySearch);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        input.value = '';
        applySearch();
      } else if (event.key === 'Enter') {
        const hits = kit.searchIds(input.value);
        const first = hits && [...bookcase.querySelectorAll('.st-shelf:not(#st-staff) .st-item')].find((el) => hits.has(el.dataset.id));
        if (first) openCase(catalog.getGame(first.dataset.id));
      }
    });

    // ---- the open case
    const veil = h('div', { class: 'st-veil', hidden: true });
    let openGame = null;
    let returnFocus = null;
    veil.addEventListener('mousedown', (event) => {
      if (event.target === veil) closeCase();
    });

    function openCase(game) {
      hideTip();
      if (!openGame) returnFocus = document.activeElement;
      openGame = game;
      const genre = catalog.genreOf(game);
      const when = kit.playedLabel(game.id);
      const inList = store.myList.has(game.id);
      const play = h('button', { class: 'st-btn st-btn--play', type: 'button', onclick: () => WG.router.playGame(game.id) }, icon('play'), 'Play now');
      veil.replaceChildren(
        h(
          'div',
          { class: 'st-open', role: 'dialog', 'aria-modal': 'true', 'aria-label': game.title },
          h(
            'div',
            { class: 'st-open__front', style: `--a:${kit.accent(game)};` },
            h('img', { src: game.cover, alt: '' }),
            h('span', { class: 'st-box__band' }, h('small', {}, `WORKGAMES · ${genre ? genre.label.toUpperCase() : 'GAME'}`), h('b', {}, game.title)),
          ),
          h(
            'div',
            { class: 'st-open__page' },
            when ? h('div', { class: 'st-open__stamp' }, `BORROWED ${when.toUpperCase()}`) : null,
            h('h2', {}, game.title),
            h('div', { class: 'st-open__meta' }, [genre && genre.label, ...game.tags].filter(Boolean).join('  ·  ').toUpperCase()),
            h('p', {}, game.description),
            h(
              'div',
              { class: 'st-card' },
              h('div', {}, h('small', {}, 'PLAYERS'), h('b', {}, game.players || '1 Player')),
              h('div', {}, h('small', {}, 'SESSION'), h('b', {}, game.playtime || '—')),
              h('div', {}, h('small', {}, 'LAST BORROWED'), h('b', {}, when || 'Never')),
            ),
            game.controls ? h('p', { class: 'st-open__ctl' }, h('b', {}, 'How to play: '), game.controls) : null,
            h(
              'div',
              { class: 'st-acts' },
              play,
              h(
                'button',
                { class: 'st-btn st-btn--ghost', type: 'button', 'aria-pressed': String(inList), onclick: () => store.myList.toggle(game.id) },
                inList ? 'Cancel reservation' : 'Reserve (My List)',
              ),
              h('button', { class: 'st-btn st-btn--ghost', type: 'button', onclick: closeCase }, 'Put it back'),
            ),
          ),
        ),
      );
      veil.hidden = false;
      document.body.classList.add('is-locked');
      play.focus({ preventScroll: true });
    }

    function closeCase() {
      if (!openGame) return;
      openGame = null;
      veil.hidden = true;
      document.body.classList.remove('is-locked');
      if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    }

    const onKey = (event) => {
      if (event.key === 'Escape' && openGame) closeCase();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hideTip, { passive: true });

    const unsubscribe = store.subscribe((change) => {
      if (change.type !== 'list') return;
      renderShelves();
      if (openGame) openCase(openGame);
    });

    const head = h(
      'header',
      { class: 'st-head' },
      h('div', { class: 'st-plaque' }, h('h1', {}, 'THE WORKGAMES LIBRARY'), h('p', {}, `${catalog.allGames.length} titles on the shelves · borrow anything, return whenever`)),
      h('span', { class: 'st-grow' }),
      h('label', { class: 'st-catalogue' }, h('small', {}, 'CARD CATALOGUE · SEARCH', count), input),
      WG.skins.picker('skin-picker--stacks'),
    );

    outlet.append(h('div', { class: 'st' }, head, bookcase, tip, veil));
    renderShelves();

    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hideTip);
      document.body.classList.remove('is-locked');
      unsubscribe();
    };
  }

  WG.skins.register({ id: 'stacks', label: 'The Stacks', render });
})(window.WorkGames);
