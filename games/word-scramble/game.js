// Word Scramble: make as many words as you can from seven letters before time runs out.
//
// This file is the rules, the controls and the menus. soup.js and soup.css draw the main look, classic.css
// how the game looked before that. Look in the menus swaps one for the other.
WorkGames.registerGame('word-scramble', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    let art = null; // the look's own parts; Classic has none
    const [looks] = await Promise.all([
      kit.looks(root, { signal, storage }, {
        theme: 'word-scramble',
        name: 'Soup of the Day',
        load: () => Promise.all([kit.css('games/word-scramble/soup.css'), kit.script('games/word-scramble/soup.js')]).then(() => WorkGames.wordScramble.loadSoup()),
        loadClassic: () => kit.css('games/word-scramble/classic.css'),
        onSwitch: wear,
      }),
      kit.script('games/word-scramble/words.js'),
    ]);
    if (signal.aborted) return null;

    const SEEDS = WorkGames.wordScrambleWords.seeds.split(' ');
    const BY_SIGNATURE = new Map();
    for (const word of WorkGames.wordScrambleWords.dictionary.split(' ')) {
      const sig = [...word].sort().join('');
      if (!BY_SIGNATURE.has(sig)) BY_SIGNATURE.set(sig, []);
      BY_SIGNATURE.get(sig).push(word);
    }
    const POINTS = { 3: 100, 4: 200, 5: 400, 6: 800, 7: 1500 };
    const MODES = { 2: { seconds: 120, label: '2 minutes' }, 4: { seconds: 240, label: '4 minutes' }, relaxed: { seconds: 0, label: 'Relaxed' } };

    /** Every dictionary word that can be built from the letters (each used once). */
    function wordsFrom(letters) {
      const sorted = [...letters].sort();
      const found = new Set();
      for (let mask = 1; mask < 1 << sorted.length; mask++) {
        let sig = '';
        for (let i = 0; i < sorted.length; i++) if (mask & (1 << i)) sig += sorted[i];
        if (sig.length >= 3) for (const w of BY_SIGNATURE.get(sig) || []) found.add(w);
      }
      return found;
    }

    // ---------------------------------------------------------------- state
    let prefs = { mode: '2', ...storage.get('prefs', {}) };
    let seed = '';
    let rack = []; // [{ letter, used }]
    let picked = []; // indexes into rack, in typed order
    let all = new Set();
    let found = [];
    let score = 0;
    let timeLeft = 0;
    let elapsed = 0;
    let playing = false;

    // ---------------------------------------------------------------- DOM
    const currentEl = h('div', { class: 'ws-current', 'aria-live': 'polite' });
    const rackEl = h('div', { class: 'ws-rack' });
    const shuffleBtn = h('button', { class: 'ws-btn', type: 'button', onclick: () => shuffleRack() }, 'Shuffle', h('kbd', {}, 'Space'));
    const clearBtn = h('button', { class: 'ws-btn', type: 'button', onclick: () => clearWord() }, 'Clear', h('kbd', {}, 'Esc'));
    const enterBtn = h('button', { class: 'ws-btn ws-btn--primary', type: 'button', onclick: () => submit() }, 'Enter', h('kbd', {}, '↵'));
    const finishBtn = h('button', { class: 'ws-btn ws-finish', type: 'button', onclick: () => finish() }, 'Finish');
    const foundEl = h('div', { class: 'ws-found' });
    const actions = h('div', { class: 'ws-actions' }, shuffleBtn, clearBtn, enterBtn);
    actions.addEventListener('mousedown', (e) => e.preventDefault());
    rackEl.addEventListener('mousedown', (e) => e.preventDefault());
    kit.screen(root, h('div', { class: 'ws' }, currentEl, rackEl, actions, foundEl, finishBtn));
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score' },
      { id: 'words', label: 'Words', value: '0/0' },
      { id: 'time', label: 'Time', value: '2:00' },
    ]);
    const overlay = kit.overlay(root);

    // What a look may use. Looks never change the game.
    const G = {
      rackEl,
      currentEl,
      foundEl,
      get rack() { return rack; },
      get picked() { return picked; },
      get found() { return found; },
      get score() { return score; },
    };

    function wear() {
      if (art) art.remove();
      art = looks.id === 'new' ? WorkGames.wordScramble.soup(G) : null;
      if (art) {
        art.on('rack');
        art.on('word');
      }
    }
    const tell = (name, data) => art && art.on(name, data);

    // ---------------------------------------------------------------- rendering
    function renderRack() {
      rackEl.replaceChildren(
        ...rack.map((tile, i) =>
          h(
            'button',
            { class: `ws-tile${tile.used ? ' is-used' : ''}`, type: 'button', 'aria-label': tile.letter, onclick: () => pick(i) },
            tile.letter,
          ),
        ),
      );
      tell('rack');
    }

    function renderCurrent() {
      currentEl.replaceChildren(...picked.map((i) => h('span', { class: 'ws-letter' }, rack[i].letter)));
      currentEl.classList.toggle('is-empty', picked.length === 0);
      if (!picked.length) currentEl.append(h('span', { class: 'ws-placeholder' }, 'Type or click letters'));
      tell('word');
    }

    function renderFound() {
      const groups = {};
      for (const w of found) (groups[w.length] = groups[w.length] || []).push(w);
      const lengths = [3, 4, 5, 6, 7].filter((n) => [...all].some((w) => w.length === n));
      foundEl.replaceChildren(
        ...lengths.map((n) => {
          const total = [...all].filter((w) => w.length === n).length;
          const mine = (groups[n] || []).sort();
          return h(
            'section',
            { class: 'ws-group' },
            h('h3', {}, `${n} letters`, h('span', {}, `${mine.length}/${total}`)),
            h('ul', {}, mine.map((w) => h('li', { class: n === 7 ? 'is-seven' : '' }, w))),
          );
        }),
      );
    }

    function updateHud() {
      hud.set('score', score);
      hud.set('words', `${found.length}/${all.size}`);
      hud.set('time', MODES[prefs.mode].seconds ? kit.formatTime(Math.ceil(timeLeft)) : kit.formatTime(elapsed));
    }

    // ---------------------------------------------------------------- actions
    function pick(i) {
      if (!playing || rack[i].used) return;
      rack[i].used = true;
      picked.push(i);
      renderRack();
      renderCurrent();
    }

    function typeLetter(letter) {
      const i = rack.findIndex((t) => t.letter === letter && !t.used);
      if (i >= 0) pick(i);
      else nudge();
    }

    function backspace() {
      const i = picked.pop();
      if (i === undefined) return;
      rack[i].used = false;
      renderRack();
      renderCurrent();
    }

    function clearWord() {
      for (const i of picked) rack[i].used = false;
      picked = [];
      renderRack();
      renderCurrent();
    }

    function shuffleRack() {
      const word = picked.map((i) => rack[i]);
      kit.shuffle(rack);
      picked = word.map((tile) => rack.indexOf(tile));
      renderRack();
    }

    function nudge() {
      currentEl.classList.remove('is-shake');
      void currentEl.offsetWidth;
      currentEl.classList.add('is-shake');
    }

    function submit() {
      if (!playing) return;
      const word = picked.map((i) => rack[i].letter).join('');
      if (word.length < 3) {
        nudge();
        kit.toast(root, 'At least 3 letters', 900);
        return;
      }
      if (found.includes(word)) {
        nudge();
        kit.toast(root, 'Already found', 900);
        clearWord();
        return;
      }
      if (!all.has(word)) {
        nudge();
        kit.toast(root, 'Not in the word list', 900);
        return;
      }
      found.push(word);
      const gained = POINTS[word.length];
      score += gained;
      kit.toast(root, word.length === 7 ? `Seven-letter word! +${gained}` : `+${gained}`, 900);
      currentEl.classList.remove('is-good');
      void currentEl.offsetWidth;
      currentEl.classList.add('is-good');
      clearWord();
      renderFound();
      tell('found', word);
      updateHud();
      if (found.length === all.size) finish();
    }

    // ---------------------------------------------------------------- flow
    function newRound(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      const recent = storage.get('recent', []);
      do seed = SEEDS[kit.randInt(SEEDS.length)];
      while (recent.includes(seed) && recent.length < SEEDS.length);
      storage.set('recent', [seed, ...recent].slice(0, 50));
      all = wordsFrom(seed);
      rack = kit.shuffle([...seed]).map((letter) => ({ letter, used: false }));
      // Never start with the seven-letter answer already spelled out.
      while (rack.map((t) => t.letter).join('') === seed) kit.shuffle(rack);
      picked = [];
      found = [];
      score = 0;
      timeLeft = MODES[prefs.mode].seconds;
      elapsed = 0;
      playing = true;
      finishBtn.hidden = MODES[prefs.mode].seconds > 0;
      renderRack();
      renderCurrent();
      renderFound();
      updateHud();
      overlay.hide();
    }

    function finish() {
      if (!playing) return;
      playing = false;
      const record = kit.best(storage, `best:${prefs.mode}`, score);
      const missed = [...all].filter((w) => !found.includes(w)).sort((a, b) => b.length - a.length || a.localeCompare(b));
      const list = h(
        'div',
        { class: 'ws-missed' },
        h('p', { class: 'ws-missed__title' }, missed.length ? `Words you missed (${missed.length})` : 'You found every word!'),
        h('p', { class: 'ws-missed__words' }, missed.map((w) => h('span', { class: w.length === 7 ? 'is-seven' : '' }, w))),
      );
      overlay.show({
        kicker: record.isNew && score > 0 ? 'New best!' : found.length === all.size ? 'Perfect!' : 'Time’s up',
        title: `${score} points`,
        stats: [
          ['Words', `${found.length}/${all.size}`],
          ['Best', record.best],
        ],
        content: list,
        options: [...modeOption(), looks.option()],
        buttons: [
          { label: 'Play again', primary: true, onClick: newRound },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function modeOption() {
      return [
        {
          id: 'mode',
          label: 'Time',
          value: prefs.mode,
          choices: Object.entries(MODES).map(([value, m]) => ({ value, label: m.label })),
        },
      ];
    }

    function pause() {
      if (!playing || overlay.visible) return;
      playing = false;
      rackEl.classList.add('is-hidden');
      overlay.show({
        title: 'Paused',
        stats: [['Score', score], ['Words', `${found.length}/${all.size}`]],
        options: [looks.option()],
        buttons: [
          {
            label: 'Resume',
            primary: true,
            onClick: () => {
              rackEl.classList.remove('is-hidden');
              playing = true;
              overlay.hide();
            },
          },
          { label: 'End round', onClick: () => { rackEl.classList.remove('is-hidden'); playing = true; finish(); } },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showStart() {
      playing = false;
      overlay.show({
        title: 'Word Scramble',
        text: 'Make words of 3 or more letters from the seven tiles, using each tile once. Longer words score more. Use all seven for a big bonus.',
        options: [...modeOption(), looks.option()],
        buttons: [
          { label: 'Play', primary: true, onClick: newRound },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ---------------------------------------------------------------- input
    kit.keyboard(signal, (event) => {
      if (overlay.visible) return;
      if (event.code === 'Escape') {
        if (picked.length) clearWord();
        else pause();
      } else if (event.code === 'Enter') submit();
      else if (event.code === 'Backspace') backspace();
      else if (event.code === 'Space') shuffleRack();
      else if (/^Key[A-Z]$/.test(event.code) && playing) typeLetter(event.code.slice(3).toLowerCase());
    });
    kit.onHide(signal, () => playing && MODES[prefs.mode].seconds > 0 && pause());

    kit.loop(signal, (dt) => {
      if (!playing) return;
      elapsed += dt;
      if (MODES[prefs.mode].seconds) {
        timeLeft -= dt;
        hud.el.classList.toggle('ws-hurry', timeLeft < 10);
        if (timeLeft <= 0) {
          timeLeft = 0;
          updateHud();
          finish();
          return;
        }
      }
      updateHud();
    }).start();

    wear();
    showStart();
    if (/[?&]debug\b/.test(location.search)) {
      window.__wordScramble = { G, looks, serve(letters) { seed = letters; all = wordsFrom(letters); rack = [...letters].map((letter) => ({ letter, used: false })); picked = []; found = []; renderRack(); renderCurrent(); renderFound(); } };
    }
    return () => {
      if (art) art.remove();
      delete window.__wordScramble;
    };
  },
});
