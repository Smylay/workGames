// Memory Match: flip two cards at a time and find every pair.
//
// This file is the rules, the controls and the menus. night.js and night.css draw the main look, classic.js
// and classic.css how the game looked before that. Look in the menus swaps one for the other.
WorkGames.registerGame('memory-match', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    let art = null; // the look: what is on the cards, and its effects
    const looks = await kit.looks(root, { signal, storage }, {
      theme: 'memory-match',
      name: 'Night Garden',
      load: () => Promise.all([kit.css('games/memory-match/night.css'), kit.css('games/memory-match/foil.css'), kit.script('games/memory-match/night.js')]).then(() => WorkGames.memoryMatch.loadNight()),
      loadClassic: () => Promise.all([kit.css('games/memory-match/classic.css'), kit.script('games/memory-match/classic.js')]),
      onSwitch: wear,
    });
    if (signal.aborted) return null;

    const SIZES = {
      small: { cols: 4, rows: 3, label: 'Small · 6 pairs' },
      medium: { cols: 4, rows: 4, label: 'Medium · 8 pairs' },
      large: { cols: 6, rows: 4, label: 'Large · 12 pairs' },
    };
    const MISMATCH_MS = 850;

    // The twelve faces. Each look draws them its own way.
    const ICON_IDS = ['star', 'heart', 'moon', 'bolt', 'gem', 'drop', 'leaf', 'sun', 'note', 'crown', 'cloud', 'flame'];

    let prefs = { size: 'medium', ...storage.get('prefs', {}) };
    let deck = []; // [{ icon, el, matched, up }]
    let open = []; // indexes of face-up unmatched cards (max 2)
    let moves = 0;
    let pairsFound = 0;
    let elapsed = 0;
    let timing = false;
    let playing = false;
    let flipBackTimer = 0;

    const hud = kit.hud(root, [
      { id: 'pairs', label: 'Pairs', value: '0/0' },
      { id: 'moves', label: 'Moves' },
      { id: 'time', label: 'Time', value: '0:00' },
    ]);
    const board = h('div', { class: 'mm-board', role: 'grid', 'aria-label': 'Cards' });
    kit.screen(root, board);
    const overlay = kit.overlay(root);

    // What a look may use. Looks never change the game.
    const G = {
      kit, board,
      get deck() { return deck; },
    };

    function wear() {
      if (art) art.remove();
      art = looks.id === 'new' ? WorkGames.memoryMatch.night(G) : WorkGames.memoryMatch.classic(G);
      deck.forEach((card, i) => {
        card.front.replaceChildren(art.face(card.icon));
        label(card, i);
      });
    }

    function deal(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      clearTimeout(flipBackTimer);
      const { cols, rows } = SIZES[prefs.size];
      const pairs = (cols * rows) / 2;
      const icons = kit.shuffle(ICON_IDS.slice()).slice(0, pairs);
      const faces = kit.shuffle([...icons, ...icons]);

      board.style.setProperty('--cols', cols);
      board.style.setProperty('--rows', rows);
      deck = faces.map((icon, index) => {
        const front = h('span', { class: 'mm-card__face mm-card__front', 'data-icon': icon }, art.face(icon));
        const el = h(
          'button',
          { class: 'mm-card', type: 'button', 'data-index': index, onclick: () => flip(index) },
          h(
            'span',
            { class: 'mm-card__inner' },
            h('span', { class: 'mm-card__face mm-card__back' }),
            front,
          ),
        );
        return { icon, el, front, matched: false, up: false };
      });
      board.replaceChildren(...deck.map((card) => card.el));
      deck.forEach((card, i) => {
        card.el.tabIndex = i === 0 ? 0 : -1; // roving focus: arrow keys move between cards
        label(card, i);
      });

      open = [];
      moves = 0;
      pairsFound = 0;
      elapsed = 0;
      timing = false;
      playing = true;
      updateHud();
      art.on('deal');
      overlay.hide();
      deck[0].el.focus({ preventScroll: true });
    }

    function label(card, index) {
      const state = card.matched ? `${art.name(card.icon)}, matched` : card.up ? art.name(card.icon) : 'face down';
      card.el.setAttribute('aria-label', `Card ${index + 1}: ${state}`);
    }

    function setUp(index, up) {
      const card = deck[index];
      card.up = up;
      card.el.classList.toggle('is-up', up);
      label(card, index);
    }

    function flip(index) {
      const card = deck[index];
      if (!playing || card.matched || card.up) return;
      // Clicking a third card while a wrong pair is showing flips that pair back immediately.
      if (open.length === 2) flipBack();
      timing = true;
      setUp(index, true);
      open.push(index);
      if (open.length < 2) return;

      moves += 1;
      const [a, b] = open;
      if (deck[a].icon === deck[b].icon) {
        for (const i of open) {
          deck[i].matched = true;
          deck[i].el.classList.add('is-matched');
          label(deck[i], i);
        }
        art.on('match', [deck[a], deck[b]]);
        open = [];
        pairsFound += 1;
        if (pairsFound === deck.length / 2) finish();
      } else {
        for (const i of open) deck[i].el.classList.add('is-wrong');
        flipBackTimer = setTimeout(flipBack, MISMATCH_MS);
      }
      updateHud();
    }

    function flipBack() {
      clearTimeout(flipBackTimer);
      for (const i of open) {
        deck[i].el.classList.remove('is-wrong');
        setUp(i, false);
      }
      open = [];
    }

    function updateHud() {
      hud.set('pairs', `${pairsFound}/${deck.length / 2}`);
      hud.set('moves', moves);
      hud.set('time', kit.formatTime(elapsed));
    }

    function finish() {
      playing = false;
      timing = false;
      const fewest = kit.best(storage, `moves:${prefs.size}`, moves, { lowerIsBetter: true });
      const fastest = kit.best(storage, `time:${prefs.size}`, Math.floor(elapsed), { lowerIsBetter: true });
      setTimeout(() => {
        overlay.show({
          kicker: fewest.isNew || fastest.isNew ? 'New best!' : 'All pairs found',
          title: `${moves} moves`,
          stats: [
            ['Time', kit.formatTime(elapsed)],
            ['Fewest moves', fewest.best],
            ['Fastest', kit.formatTime(fastest.best)],
          ],
          options: [...sizeOption(), looks.option()],
          buttons: [
            { label: 'Play again', primary: true, onClick: deal },
            { label: 'Menu', onClick: exit },
          ],
        });
      }, 700);
    }

    function sizeOption() {
      return [
        {
          id: 'size',
          label: 'Board',
          value: prefs.size,
          choices: Object.entries(SIZES).map(([value, size]) => ({ value, label: size.label })),
        },
      ];
    }

    function pause() {
      if (!playing) return;
      const wasTiming = timing;
      timing = false;
      overlay.show({
        title: 'Paused',
        stats: [
          ['Moves', moves],
          ['Time', kit.formatTime(elapsed)],
        ],
        options: [looks.option()],
        buttons: [
          {
            label: 'Resume',
            primary: true,
            onClick: () => {
              timing = wasTiming;
              overlay.hide();
            },
          },
          { label: 'New game', onClick: showStart },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showStart() {
      playing = false;
      timing = false;
      overlay.show({
        title: 'Memory Match',
        text: 'Flip two cards at a time to find matching pairs. Fewer moves is better. Click, or use the arrow keys and Enter.',
        options: [...sizeOption(), looks.option()],
        buttons: [
          { label: 'Play', primary: true, onClick: deal },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // Arrow keys move focus around the grid.
    kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (!overlay.visible) pause();
        return;
      }
      if (overlay.visible || !deck.length) return;
      const moveBy = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.code];
      if (!moveBy) return;
      const { cols, rows } = SIZES[prefs.size];
      const current = Math.max(0, deck.findIndex((card) => card.el === document.activeElement));
      const col = Math.min(cols - 1, Math.max(0, (current % cols) + moveBy[0]));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(current / cols) + moveBy[1]));
      const target = deck[row * cols + col];
      deck.forEach((card) => (card.el.tabIndex = card === target ? 0 : -1));
      target.el.focus({ preventScroll: true });
    });
    kit.onHide(signal, () => playing && !overlay.visible && pause());

    kit.loop(signal, (dt) => {
      if (!timing) return;
      elapsed += dt;
      hud.set('time', kit.formatTime(elapsed));
    }).start();

    wear();
    deal(); // show a face-down board behind the start panel
    showStart();
    if (/[?&]debug\b/.test(location.search)) window.__memoryMatch = { G, looks, get moves() { return moves; }, get pairs() { return pairsFound; } };
    return () => {
      clearTimeout(flipBackTimer);
      art.remove();
      delete window.__memoryMatch;
    };
  },
});
