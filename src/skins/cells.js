// "Dyno Cells" menu style: a chassis dyno test facility. Seven cells, CDC1–CDC3 in Building 12 and
// CDC4–CDC7 in Building 31. Each game is a vehicle wrapped in its cover art; each cell has one on
// the rollers and the rest of its programme parked in the hall in front. Click a parked vehicle to
// drive it in, START TEST to open the test request, BEGIN TEST to close the doors and play.
// Styles: src/styles/skin-cells.css.
(function (WG) {
  'use strict';
  const { h } = WG;
  const kit = WG.skinKit;

  const CELL_COUNT = 7;
  const buildingOf = (no) => (no <= 3 ? '12' : '31');
  const onRollers = new Map(); // cell number → game id, kept between visits to the menu

  /**
   * Share the games out over the cells. Genres stay together; small neighbouring genres share a
   * programme; then cells go to programmes by size (each gets at least one), and each programme's
   * games are split evenly over its cells. New games in the registry just join their genre.
   */
  function allocate(catalog) {
    const known = new Set(catalog.genres.map((g) => g.id));
    const groups = catalog.genres
      .map((genre) => ({ labels: [genre.label.toUpperCase()], games: catalog.allGames.filter((g) => g.genre === genre.id) }))
      .filter((g) => g.games.length);
    const other = catalog.allGames.filter((g) => !known.has(g.genre));
    if (other.length) groups.push({ labels: ['OTHER'], games: other });

    const total = catalog.allGames.length;
    const small = total / CELL_COUNT * 0.75;
    const merged = [];
    for (const group of groups) {
      const last = merged[merged.length - 1];
      if (last && last.games.length < small) {
        last.labels.push(...group.labels);
        last.games.push(...group.games);
      } else merged.push({ labels: [...group.labels], games: [...group.games] });
    }
    while (merged.length > 1 && merged[merged.length - 1].games.length < small) {
      const tail = merged.pop();
      merged[merged.length - 1].labels.push(...tail.labels);
      merged[merged.length - 1].games.push(...tail.games);
    }
    while (merged.length > CELL_COUNT) {
      let best = 0;
      for (let i = 1; i < merged.length - 1; i++) {
        if (merged[i].games.length + merged[i + 1].games.length < merged[best].games.length + merged[best + 1].games.length) best = i;
      }
      merged[best].labels.push(...merged[best + 1].labels);
      merged[best].games.push(...merged[best + 1].games);
      merged.splice(best + 1, 1);
    }

    // Seats by highest average (each programme first gets one cell).
    const seats = merged.map(() => 1);
    for (let left = CELL_COUNT - merged.length; left > 0; left--) {
      let pick = -1;
      let bestScore = 0;
      merged.forEach((group, i) => {
        if (seats[i] >= group.games.length) return;
        const score = group.games.length / (seats[i] + 1);
        if (score > bestScore) {
          bestScore = score;
          pick = i;
        }
      });
      if (pick < 0) break;
      seats[pick] += 1;
    }

    const cells = [];
    merged.forEach((group, i) => {
      const n = seats[i];
      let start = 0;
      for (let k = 0; k < n; k++) {
        const size = Math.floor(group.games.length / n) + (k < group.games.length % n ? 1 : 0);
        cells.push({ label: group.labels.join(' & '), games: group.games.slice(start, start + size) });
        start += size;
      }
    });
    while (cells.length < CELL_COUNT) cells.push({ label: 'STANDBY', games: [] });
    return cells.map((cell, i) => ({ ...cell, no: i + 1, name: `CDC${i + 1}`, building: buildingOf(i + 1) }));
  }

  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Rear view of a test vehicle, wrapped in the game's cover art, with the title on its plate. */
  function carSvg(game, className) {
    const wrap = kit.nextId('dy-wrap');
    const shade = kit.nextId('dy-shade');
    const title = game.title.toUpperCase();
    const fit = title.length * 7.4 > 68 ? ' textLength="68" lengthAdjust="spacingAndGlyphs"' : '';
    const body = 'M14 60 Q14 50 24 50 L196 50 Q206 50 206 60 L208 110 Q208 118 200 118 L20 118 Q12 118 12 110 Z';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 220 150');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `
      <defs>
        <pattern id="${wrap}" patternUnits="userSpaceOnUse" width="220" height="150">
          <image href="${esc(game.cover)}" x="-23" y="0" width="266" height="150" preserveAspectRatio="xMidYMid slice"/>
        </pattern>
        <linearGradient id="${shade}" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".12" stop-color="#000" stop-opacity="0"/>
          <stop offset=".88" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/>
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="144" rx="104" ry="6" fill="rgba(0,0,0,.35)"/>
      <rect x="18" y="104" width="34" height="40" rx="7" fill="#141414"/>
      <rect x="168" y="104" width="34" height="40" rx="7" fill="#141414"/>
      <path d="M32 52 L42 16 Q44 9 52 9 L168 9 Q176 9 178 16 L188 52 Z" fill="url(#${wrap})"/>
      <path d="M32 52 L42 16 Q44 9 52 9 L168 9 Q176 9 178 16 L188 52 Z" fill="url(#${shade})"/>
      <path d="M46 46 L54 20 Q55 16 59 16 L161 16 Q165 16 166 20 L174 46 Z" fill="#141d26"/>
      <path d="M60 19 L140 19 L104 44 L50 44 Z" fill="#fff" opacity=".07"/>
      <path d="${body}" fill="url(#${wrap})"/>
      <path d="${body}" fill="url(#${shade})"/>
      <path d="M24 51 L196 51" stroke="#fff" stroke-opacity=".35" stroke-width="1.2"/>
      <path d="M30 64 L190 64" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>
      <rect class="dy-car__lamp" x="16" y="56" width="9" height="34" rx="3"/>
      <rect class="dy-car__lamp" x="195" y="56" width="9" height="34" rx="3"/>
      <rect x="72" y="76" width="76" height="20" rx="2.5" fill="#f5c518" stroke="#1a1a1a" stroke-width="1.2"/>
      <text class="dy-car__plate" x="110" y="90.5" text-anchor="middle"${fit}>${esc(title)}</text>
      <rect x="12" y="102" width="196" height="16" rx="5" fill="#1d1d1d"/>
      <ellipse cx="46" cy="117" rx="7" ry="3.2" fill="#9aa1a5"/>
      <ellipse cx="174" cy="117" rx="7" ry="3.2" fill="#9aa1a5"/>`;
    return svg;
  }

  /** The driver's view for the test request: cluster, centre screen, wheel, robot driver. */
  function cabSvg(game, cycle) {
    const clip = kit.nextId('dy-screen');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 440 260');
    svg.setAttribute('class', 'dy-cab');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Cab view: robot driver fitted, gear in neutral, ${game.title} on the screen`);
    svg.innerHTML = `
      <defs>
        <linearGradient id="${clip}-dash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3038"/><stop offset="1" stop-color="#101418"/></linearGradient>
        <clipPath id="${clip}"><rect x="242" y="24" width="172" height="92" rx="5"/></clipPath>
      </defs>
      <rect width="440" height="260" rx="10" fill="url(#${clip}-dash)"/>
      <rect x="20" y="18" width="192" height="100" rx="16" fill="#070b0f" stroke="#2b3640"/>
      <circle cx="68" cy="62" r="34" fill="none" stroke="#2f72e0" stroke-width="4" opacity=".85"/>
      <text class="dy-cab__big" x="68" y="73" text-anchor="middle" data-speed>0</text>
      <text class="dy-cab__small" x="68" y="88" text-anchor="middle">km/h</text>
      <circle cx="162" cy="62" r="34" fill="none" stroke="#3bd16f" stroke-width="4"/>
      <text class="dy-cab__big dy-cab__gear" x="162" y="74" text-anchor="middle" data-gear>N</text>
      <text class="dy-cab__small" x="116" y="109" text-anchor="middle">CYCLE ${esc(cycle)}</text>
      <rect x="236" y="18" width="184" height="104" rx="8" fill="#000" stroke="#2b3640"/>
      <image href="${esc(game.cover)}" x="242" y="24" width="172" height="92" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>
      <path d="M268 260 L440 260 L440 170 L358 142 L292 190 Z" fill="#f1c40f"/>
      <path d="M268 260 L292 190 L358 142 L364 150 L304 198 L286 260 Z" fill="#c99a06"/>
      <rect x="372" y="148" width="22" height="64" rx="3" fill="#cfd3d6" transform="rotate(14 383 180)"/>
      <path d="M336 168 L246 194" stroke="#b9bec2" stroke-width="10" stroke-linecap="round"/>
      <circle cx="246" cy="194" r="9" fill="#8e959a"/>
      <circle cx="336" cy="168" r="8" fill="#8e959a"/>
      <circle cx="410" cy="214" r="7" fill="#e74c3c"/>
      <text class="dy-cab__robot" x="352" y="238" text-anchor="middle" transform="rotate(-18 352 238)">ROBOT DRIVER</text>
      <g transform="translate(0 14)">
      <circle cx="118" cy="200" r="84" fill="none" stroke="#1a1a1a" stroke-width="20"/>
      <circle cx="118" cy="200" r="84" fill="none" stroke="#3a3a3a" stroke-width="2"/>
      <path d="M42 204 L82 198 M194 204 L154 198 M118 232 L118 262" stroke="#202020" stroke-width="18"/>
      <rect x="76" y="168" width="84" height="62" rx="16" fill="#262626"/>
      <g transform="rotate(-12 118 199)">
        <rect x="86" y="180" width="64" height="38" rx="2" fill="#f5c518" stroke="#111" stroke-width="1.2"/>
        <text class="dy-cab__warn" x="118" y="196" text-anchor="middle">WARNING</text>
        <text class="dy-cab__warn-small" x="118" y="206" text-anchor="middle">ROBOT DRIVER</text>
        <text class="dy-cab__warn-small" x="118" y="213" text-anchor="middle">FITTED</text>
      </g>
      </g>`;
    return svg;
  }

  function render(outlet) {
    const { catalog } = WG;
    document.title = 'WorkGames · Dyno Cells';
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = new Set();
    const later = (fn, ms) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
      return t;
    };
    const intervals = new Set();

    const cells = allocate(catalog);
    for (const cell of cells) {
      if (!cell.games.length) continue;
      const kept = cell.games.find((g) => g.id === onRollers.get(cell.no));
      if (!kept) {
        const recent = WG.store.recent.ids();
        const lastPlayed = recent.map((id) => cell.games.find((g) => g.id === id)).find(Boolean);
        onRollers.set(cell.no, (lastPlayed || cell.games[0]).id);
      }
    }
    const current = (cell) => cell.games.find((g) => g.id === onRollers.get(cell.no)) || null;
    const cycleText = (game) => (game.playtime || '—').replace(/ (a|per) \w+$/, '').toUpperCase();
    let hits = null; // search matches, or null

    // ---- control-room bar
    const clock = h('div', { class: 'dy-clock', 'aria-label': 'Time' });
    const tick = () => (clock.textContent = new Date().toTimeString().slice(0, 8));
    tick();
    intervals.add(setInterval(tick, 1000));
    const search = h('input', { class: 'dy-search', type: 'search', placeholder: '> find vehicle…', 'aria-label': 'Search games', autocomplete: 'off', spellcheck: 'false' });
    const buildings = ['12', '31'].map((id) => ({ id, cells: cells.filter((c) => c.building === id) }));
    const range = (b) => (b.cells.length ? `CDC${b.cells[0].no}–${b.cells[b.cells.length - 1].no}` : '');
    const bar = h(
      'header',
      { class: 'dy-bar' },
      h('div', { class: 'dy-brand' }, h('i', { class: 'dy-hazard', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, 'CHASSIS DYNO'), h('small', {}, `CDC1–CDC${CELL_COUNT} · BUILDINGS 12 & 31`))),
      h('nav', { class: 'dy-jump', 'aria-label': 'Buildings' }, buildings.map((b) => h('button', { type: 'button', onclick: () => scrollToEl(document.getElementById(`dy-b${b.id}`)) }, h('b', {}, `B${b.id}`), range(b)))),
      h('span', { class: 'dy-grow' }),
      search,
      h('div', { class: 'dy-sys' }, h('i', { class: 'dy-lamp', 'aria-hidden': 'true' }), `${CELL_COUNT} CELLS · ${catalog.allGames.length} VEHICLES`),
      clock,
      WG.skins.picker('skin-picker--cells'),
    );

    // ---- status board
    const mimic = h('section', { class: 'dy-mimic', 'aria-label': 'Cell status' });
    function renderMimic() {
      mimic.replaceChildren(
        h('h2', {}, 'CELL', h('br'), 'STATUS'),
        ...buildings.map((b) =>
          h(
            'div',
            { class: 'dy-mimic__group' },
            h('span', { class: 'dy-mimic__b' }, `B${b.id}`),
            b.cells.map((cell) => {
              const game = current(cell);
              const ran = game && kit.playedToday(game.id);
              const match = !hits || cell.games.some((g) => hits.has(g.id));
              return h(
                'button',
                { class: 'dy-tile' + (ran ? ' is-ran' : '') + (match ? '' : ' is-dim'), type: 'button', onclick: () => focusCell(cell), title: game ? `${cell.name}: ${game.title}` : cell.name },
                h('span', { class: 'dy-tile__top' }, h('b', {}, cell.name), h('i', { 'aria-hidden': 'true' })),
                h('span', { class: 'dy-tile__game' }, game ? game.title : 'NO VEHICLE'),
                h('small', {}, `${Math.max(0, cell.games.length - 1)} QUEUED`),
              );
            }),
          ),
        ),
        h('div', { class: 'dy-legend' }, h('span', {}, h('i', { class: 'is-ready' }), 'READY'), h('span', {}, h('i', { class: 'is-ran' }), 'RAN TODAY'), h('span', {}, h('i', { class: 'is-run' }), 'TEST RUNNING')),
      );
    }

    // ---- cells
    const cellEls = new Map();

    function speedometer(el, readout) {
      let speed = 0;
      let timer = 0;
      const show = () => (readout.textContent = `${String(speed).padStart(3, '0')} km/h`);
      const start = () => {
        clearInterval(timer);
        intervals.delete(timer);
        timer = setInterval(() => {
          speed = Math.min(speed + 7, 112);
          show();
          if (speed >= 112) clearInterval(timer);
        }, 30);
        intervals.add(timer);
      };
      const stop = () => {
        clearInterval(timer);
        speed = 0;
        show();
      };
      el.addEventListener('pointerenter', start);
      el.addEventListener('pointerleave', stop);
      el.addEventListener('focusin', start);
      el.addEventListener('focusout', stop);
      show();
    }

    function cellEl(cell, arriving) {
      const game = current(cell);
      const ran = game && kit.playedToday(game.id);
      const queue = cell.games.filter((g) => g !== game);
      const speed = h('span', { class: 'dy-speed' });
      const match = (g) => !hits || hits.has(g.id);

      const room = h(
        'div',
        { class: 'dy-room' },
        h('i', { class: 'dy-gantry' }),
        h('i', { class: 'dy-lights' }),
        h('i', { class: 'dy-drop' }),
        h('i', { class: 'dy-tower' + (ran ? ' is-ran' : '') }, h('b'), h('b'), h('b')),
        h('i', { class: 'dy-fan' }),
        h('i', { class: 'dy-pit' }, h('b', { class: 'dy-roller dy-roller--l' }), h('b', { class: 'dy-roller dy-roller--r' })),
        h('i', { class: 'dy-post dy-post--l' }),
        h('i', { class: 'dy-post dy-post--r' }),
        game
          ? h(
              'button',
              { class: 'dy-car-btn' + (arriving ? ' is-arriving' : ''), type: 'button', 'data-id': game.id, 'aria-label': `${cell.name}: ${game.title}. Open the test request`, onclick: () => openRequest(cell) },
              carSvg(game, 'dy-car'),
            )
          : h('p', { class: 'dy-empty' }, 'NO VEHICLE BOOKED'),
        h('i', { class: 'dy-hose' }),
      );

      const el = h(
        'article',
        { class: 'dy-cell', id: `dy-${cell.name.toLowerCase()}`, 'data-cell': cell.no, 'aria-label': `${cell.name}, Building ${cell.building}` },
        h(
          'div',
          { class: 'dy-wallpart' },
          h(
            'header',
            { class: 'dy-cell__sign' },
            h('span', { class: 'dy-plate' }, cell.name),
            h('span', { class: 'dy-cell__prog' }, cell.label),
            h('span', { class: 'dy-cell__state' }, ran ? 'RAN TODAY' : 'DOORS OPEN'),
          ),
          h(
            'div',
            { class: 'dy-bay' },
            h('i', { class: 'dy-door dy-door--l' }),
            h('i', { class: 'dy-door dy-door--r' }, h('b', { class: 'dy-door__sign' }), h('b', { class: 'dy-door__handle' })),
            h('div', { class: 'dy-opening' }, room, h('div', { class: 'dy-shut', 'aria-hidden': 'true' }, h('i'), h('i'))),
          ),
        ),
        h(
          'div',
          { class: 'dy-apron' },
          queue.length
            ? h(
                'ul',
                { class: 'dy-queue', 'aria-label': `Parked for ${cell.name}` },
                queue.map((g, i) =>
                  h(
                    'li',
                    {},
                    h(
                      'button',
                      { class: 'dy-parked' + (match(g) ? '' : ' is-dim'), type: 'button', 'data-id': g.id, title: `Drive ${g.title} into ${cell.name}`, 'aria-label': `Drive ${g.title} into ${cell.name}`, onclick: () => driveIn(cell, g.id) },
                      h('small', { class: 'dy-parked__bay' }, `Q${i + 1}`),
                      carSvg(g, 'dy-car dy-car--mini'),
                      h('span', { class: 'dy-parked__name' }, g.title),
                    ),
                  ),
                ),
              )
            : h('p', { class: 'dy-queue-empty' }, `No other vehicles booked into ${cell.name}.`),
        ),
        h(
          'div',
          { class: 'dy-ctl' },
          h(
            'div',
            { class: 'dy-lcd' },
            h('div', {}, h('b', {}, game ? game.title.toUpperCase() : 'NO VEHICLE')),
            h('div', {}, speed, h('span', {}, game ? cycleText(game) : '')),
          ),
          game
            ? h('button', { class: 'dy-start', type: 'button', onclick: () => openRequest(cell) }, h('i', { 'aria-hidden': 'true' }), 'START TEST')
            : null,
        ),
      );
      if (hits && !cell.games.some(match)) el.classList.add('is-dim');
      speedometer(el.querySelector('.dy-bay'), speed);
      cellEls.set(cell.no, el);
      return el;
    }

    function redrawCell(cell, arriving) {
      const old = cellEls.get(cell.no);
      const fresh = cellEl(cell, arriving);
      if (old && old.isConnected) old.replaceWith(fresh);
      return fresh;
    }

    function driveIn(cell, id) {
      if (onRollers.get(cell.no) === id) return;
      onRollers.set(cell.no, id);
      const el = redrawCell(cell, !reduceMotion);
      renderMimic();
      const car = el.querySelector('.dy-car-btn');
      if (car) car.focus({ preventScroll: true });
    }

    function scrollToEl(el) {
      if (el) el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }

    function focusCell(cell) {
      const el = cellEls.get(cell.no);
      if (!el) return;
      el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      el.classList.remove('is-flash');
      void el.offsetWidth;
      el.classList.add('is-flash');
    }

    const floor = h('main', { class: 'dy-floor' });
    function renderFloor() {
      cellEls.clear();
      floor.replaceChildren(
        ...buildings.flatMap((b, i) => [
          ...(i ? [h('div', { class: 'dy-walkway', 'aria-hidden': 'true' }, h('span', {}, '▶ PEDESTRIAN WALKWAY'), h('span', {}, 'KEEP CLEAR'), h('span', {}, 'PEDESTRIAN WALKWAY ◀'))] : []),
          h(
            'section',
            { class: 'dy-building', id: `dy-b${b.id}`, 'aria-label': `Building ${b.id}` },
            h('div', { class: 'dy-wall' }, h('h2', {}, `BUILDING ${b.id}`), h('span', {}, `${range(b)} · CHASSIS DYNO`)),
            h('div', { class: 'dy-hall' }, b.cells.map((cell) => cellEl(cell))),
          ),
        ]),
      );
    }

    // ---- search: drives a matching vehicle in and dims cells with none
    function applySearch() {
      hits = kit.searchIds(search.value);
      if (hits) {
        for (const cell of cells) {
          const game = current(cell);
          if (game && hits.has(game.id)) continue;
          const match = cell.games.find((g) => hits.has(g.id));
          if (match) onRollers.set(cell.no, match.id);
        }
      }
      renderFloor();
      renderMimic();
    }
    let searchTimer = 0;
    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = later(applySearch, 150);
    });
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        search.value = '';
        applySearch();
      } else if (event.key === 'Enter') {
        clearTimeout(searchTimer);
        applySearch();
        const cell = hits && cells.find((c) => current(c) && hits.has(current(c).id));
        if (cell) openRequest(cell);
      }
    });

    // ---- test request
    const veil = h('div', { class: 'dy-veil', hidden: true });
    let request = null;
    veil.addEventListener('mousedown', (event) => {
      if (event.target === veil) closeRequest();
    });

    function openRequest(cell) {
      const game = current(cell);
      if (!game) return;
      const returnFocus = document.activeElement;
      const genre = catalog.genreOf(game);
      const cab = cabSvg(game, cycleText(game));
      const begin = h('button', { class: 'dy-begin', type: 'button', onclick: () => beginTest(cell) }, '▶ BEGIN TEST');
      const checks = ['Vehicle strapped to the rollers', 'Robot driver fitted', 'Exhaust extraction connected', 'Cooling fan running', 'Cell doors closed'];
      veil.replaceChildren(
        h(
          'div',
          { class: 'dy-req', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dy-req-title' },
          h('div', { class: 'dy-hazard dy-hazard--bar' }),
          h(
            'div',
            { class: 'dy-req__body' },
            h(
              'div',
              {},
              h('p', { class: 'dy-req__kicker' }, `TEST REQUEST · ${cell.name} · BUILDING ${cell.building}`),
              h('h2', { id: 'dy-req-title' }, game.title),
              cab,
              h(
                'dl',
                { class: 'dy-facts' },
                h('dt', {}, 'PROGRAMME'), h('dd', {}, [genre && genre.label, ...game.tags].filter(Boolean).join(' / ')),
                h('dt', {}, 'CYCLE TIME'), h('dd', {}, game.playtime || '—'),
                h('dt', {}, 'OPERATORS'), h('dd', {}, game.players || '1 Player'),
                h('dt', {}, 'LAST RUN'), h('dd', {}, kit.playedLabel(game.id) || 'No runs logged'),
              ),
            ),
            h(
              'div',
              {},
              h('h3', {}, 'PRE-TEST CHECKLIST'),
              h('ul', { class: 'dy-checks' }, checks.map((text, i) => h('li', { class: i === checks.length - 1 ? 'is-last' : '' }, h('i', { 'aria-hidden': 'true' }, '✓'), text))),
              h('h3', {}, 'TEST PROCEDURE'),
              h('p', { class: 'dy-proc' }, game.description),
              game.controls ? h('p', { class: 'dy-proc dy-proc--ctl' }, h('b', {}, 'Controls: '), game.controls) : null,
              h('div', { class: 'dy-acts' }, begin, h('button', { class: 'dy-abort', type: 'button', onclick: closeRequest }, 'ABORT')),
            ),
          ),
          h('div', { class: 'dy-hazard dy-hazard--bar' }),
        ),
      );
      veil.hidden = false;
      document.body.classList.add('is-locked');
      request = { cell, returnFocus, cab, started: false };
      begin.focus({ preventScroll: true });
    }

    function closeRequest() {
      if (!request || request.started) return;
      const { returnFocus } = request;
      request = null;
      veil.hidden = true;
      document.body.classList.remove('is-locked');
      if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    }

    /** Tick the last check, select D, close the cell doors, then start the game. */
    function beginTest(cell) {
      if (!request || request.started) return;
      request.started = true;
      const game = current(cell);
      veil.querySelector('.dy-req').classList.add('is-go');
      const gear = request.cab.querySelector('[data-gear]');
      if (gear) gear.textContent = 'D';
      const go = () => WG.router.playGame(game.id);
      if (reduceMotion) {
        go();
        return;
      }
      later(() => {
        veil.hidden = true;
        document.body.classList.remove('is-locked');
        const el = cellEls.get(cell.no);
        if (el) {
          el.classList.add('is-running');
          el.querySelector('.dy-cell__state').textContent = 'TEST RUNNING';
          el.scrollIntoView({ block: 'nearest' });
        }
        later(go, 650);
      }, 350);
    }

    const onKey = (event) => {
      if (!request) return;
      if (event.key === 'Escape') closeRequest();
      else if (event.key === 'Enter' && !event.target.closest('.dy-abort')) {
        event.preventDefault();
        beginTest(request.cell);
      }
    };
    document.addEventListener('keydown', onKey);

    outlet.append(h('div', { class: 'dy' }, bar, mimic, floor, veil));
    renderFloor();
    renderMimic();

    return () => {
      for (const t of timers) clearTimeout(t);
      for (const t of intervals) clearInterval(t);
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('is-locked');
    };
  }

  WG.skins.register({ id: 'cells', label: 'Dyno Cells', render });
})(window.WorkGames);
