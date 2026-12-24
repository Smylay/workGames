// Word Guess: find the hidden five-letter word in six tries.
// Daily mode gives everyone the same word each day; Practice is unlimited.
//
// This file is the rules, the page and the menus. How the tiles and keys show letters is in
// station.js (the main look) and classic.js (how the game looked before that), and Look in the menus
// swaps one for the other.
WorkGames.registerGame('word-guess', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    let art = null; // the look that is drawing
    const [looks] = await Promise.all([
      kit.looks(root, { signal, storage }, {
        theme: 'word-guess',
        name: 'Departures',
        load: () => Promise.all([kit.css('games/word-guess/station.css'), kit.script('games/word-guess/station.js')]).then(() => WorkGames.wordGuess.loadStation()),
        loadClassic: () => Promise.all([kit.css('games/word-guess/classic.css'), kit.script('games/word-guess/classic.js')]),
        onSwitch: () => {
          wear();
          if (game) renderAll();
        },
      }),
      kit.script('games/word-guess/words.js'),
    ]);
    if (signal.aborted) return null;

    const LENGTH = 5;
    const TRIES = 6;
    const FLIP_MS = 260; // per tile
    const ANSWERS = WorkGames.wordGuessWords.answers.split(' ');
    const VALID = new Set(WorkGames.wordGuessWords.guesses.split(' '));
    for (const a of ANSWERS) VALID.add(a);
    const RANK = { absent: 1, present: 2, correct: 3 };
    const PRAISE = ['Genius!', 'Brilliant!', 'Great!', 'Nice!', 'Good!', 'Phew!'];

    // ---------------------------------------------------------------- state
    let mode = 'daily';
    let game = null; // { answer, guesses: [], done, won, day? }
    let current = '';
    let busy = false;

    const today = () => {
      const d = new Date();
      return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    };
    const dayLabel = (day) => new Date(day * 86400000).toISOString().slice(0, 10);
    // Same word for everyone on the same date, spread through the list.
    const dailyAnswer = (day) => ANSWERS[(day * 7919 + 13) % ANSWERS.length];

    function score(guess, answer) {
      const result = Array(LENGTH).fill('absent');
      const left = {};
      for (let i = 0; i < LENGTH; i++) {
        if (guess[i] === answer[i]) result[i] = 'correct';
        else left[answer[i]] = (left[answer[i]] || 0) + 1;
      }
      for (let i = 0; i < LENGTH; i++) {
        if (result[i] === 'correct') continue;
        if (left[guess[i]]) {
          result[i] = 'present';
          left[guess[i]] -= 1;
        }
      }
      return result;
    }

    // ---------------------------------------------------------------- DOM
    const rows = Array.from({ length: TRIES }, () => {
      const tiles = Array.from({ length: LENGTH }, () => h('div', { class: 'wg-tile' }));
      return { el: h('div', { class: 'wg-row' }, tiles), tiles };
    });
    const board = h('div', { class: 'wg-board', role: 'grid', 'aria-label': 'Guesses' }, rows.map((r) => r.el));
    const keyEls = {};
    const keyboard = h(
      'div',
      { class: 'wg-keyboard', 'aria-label': 'Keyboard' },
      ['qwertyuiop', 'asdfghjkl', '+zxcvbnm-'].map((line) =>
        h(
          'div',
          { class: 'wg-keyrow' },
          [...line].map((ch) => {
            const label = ch === '+' ? 'Enter' : ch === '-' ? '⌫' : ch;
            const btn = h(
              'button',
              {
                class: `wg-key${ch === '+' || ch === '-' ? ' wg-key--wide' : ''}`,
                type: 'button',
                'aria-label': ch === '+' ? 'Enter' : ch === '-' ? 'Backspace' : ch,
                onclick: () => press(ch === '+' ? 'Enter' : ch === '-' ? 'Backspace' : ch),
              },
              label,
            );
            if (ch !== '+' && ch !== '-') keyEls[ch] = btn;
            return btn;
          }),
        ),
      ),
    );
    keyboard.addEventListener('mousedown', (e) => e.preventDefault());
    const modeTag = h('p', { class: 'wg-mode' });
    const page = h('div', { class: 'wg' }, modeTag, board, keyboard);
    const screen = kit.screen(root, page);
    const overlay = kit.overlay(root);

    // What a look may use. Looks never change the game.
    const G = {
      kit, signal, screen, page, modeTag, board, rows, keyboard, keyEls, LENGTH, TRIES, FLIP_MS,
      get game() { return game; },
      get mode() { return mode; },
    };

    function wear() {
      if (art) art.remove();
      for (const { el, tiles } of rows) {
        el.className = 'wg-row';
        for (const tile of tiles) {
          tile.className = 'wg-tile';
          tile.removeAttribute('style');
          tile.replaceChildren();
        }
      }
      art = looks.id === 'new' ? WorkGames.wordGuess.station(G) : WorkGames.wordGuess.classic(G);
    }
    wear();

    // ---------------------------------------------------------------- rendering
    function paintKeyboard() {
      const best = {};
      for (const guess of game.guesses) {
        score(guess, game.answer).forEach((s, i) => {
          const ch = guess[i];
          if (!best[ch] || RANK[s] > RANK[best[ch]]) best[ch] = s;
        });
      }
      for (const [ch, el] of Object.entries(keyEls)) el.className = `wg-key${best[ch] ? ` is-${best[ch]}` : ''}`;
    }

    function renderAll() {
      rows.forEach((_, r) => {
        const guess = game.guesses[r];
        if (guess) art.paintRow(r, guess, score(guess, game.answer), false);
        else art.paintRow(r, r === game.guesses.length ? current : '', null, false);
      });
      paintKeyboard();
      modeTag.textContent = mode === 'daily' ? `Daily word · ${dayLabel(game.day)}` : 'Practice';
      art.on('open');
    }

    function shakeRow(r) {
      rows[r].el.classList.remove('is-shake');
      void rows[r].el.offsetWidth;
      rows[r].el.classList.add('is-shake');
    }

    // ---------------------------------------------------------------- input
    function press(key) {
      if (!game || game.done || busy || overlay.visible) return;
      const r = game.guesses.length;
      if (key === 'Enter') return submit();
      if (key === 'Backspace') current = current.slice(0, -1);
      else if (/^[a-z]$/.test(key) && current.length < LENGTH) {
        current += key;
        art.on('type', { r, i: current.length - 1 });
      }
      art.paintRow(r, current, null, false);
    }

    function submit() {
      const r = game.guesses.length;
      if (current.length < LENGTH) {
        shakeRow(r);
        kit.toast(root, 'Not enough letters', 1000);
        return;
      }
      if (!VALID.has(current)) {
        shakeRow(r);
        kit.toast(root, 'Not in word list', 1000);
        return;
      }
      const guess = current;
      game.guesses.push(guess);
      current = '';
      const statuses = score(guess, game.answer);
      game.won = guess === game.answer;
      game.done = game.won || game.guesses.length === TRIES;
      save();
      busy = true;
      art.paintRow(r, guess, statuses, true);
      setTimeout(() => {
        busy = false;
        paintKeyboard();
        art.on('scored', { r });
        if (!game.done) return;
        recordStats();
        if (game.won) {
          rows[r].el.classList.add('is-win');
          art.on('win', { r });
          kit.toast(root, PRAISE[r], 1400);
        } else {
          kit.toast(root, game.answer.toUpperCase(), 2600);
          art.on('lose', { r });
        }
        setTimeout(showResult, game.won ? 1500 : 2200);
      }, LENGTH * FLIP_MS + 250);
    }

    kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (!overlay.visible && game) showMenu();
        return;
      }
      if (event.code === 'Enter') press('Enter');
      else if (event.code === 'Backspace') press('Backspace');
      else if (/^Key[A-Z]$/.test(event.code)) press(event.code.slice(3).toLowerCase());
    });

    // ---------------------------------------------------------------- persistence & stats
    function save() {
      storage.set(mode, { ...game, current });
    }

    const statsKey = () => `stats:${mode}`;
    function loadStats() {
      return { played: 0, won: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0, 0], lastWinDay: null, ...storage.get(statsKey(), {}) };
    }

    function recordStats() {
      if (game.counted) return;
      game.counted = true;
      save();
      const s = loadStats();
      s.played += 1;
      if (game.won) {
        s.won += 1;
        s.dist[game.guesses.length - 1] += 1;
        const continues = mode === 'daily' ? s.lastWinDay === game.day - 1 : true;
        s.streak = continues ? s.streak + 1 : 1;
        s.maxStreak = Math.max(s.maxStreak, s.streak);
        s.lastWinDay = game.day ?? null;
      } else s.streak = 0;
      storage.set(statsKey(), s);
    }

    function statsContent() {
      const s = loadStats();
      const top = Math.max(1, ...s.dist);
      const lastRow = game && game.won ? game.guesses.length - 1 : -1;
      return h(
        'div',
        { class: 'wg-dist' },
        h('p', { class: 'wg-dist__title' }, 'Guesses needed'),
        s.dist.map((n, i) =>
          h(
            'div',
            { class: 'wg-dist__row' },
            h('span', {}, i + 1),
            h('span', { class: `wg-dist__bar${i === lastRow ? ' is-last' : ''}`, style: `width:${Math.max(8, (n / top) * 100)}%` }, n),
          ),
        ),
      );
    }

    function statsList() {
      const s = loadStats();
      return [
        ['Played', s.played],
        ['Win %', s.played ? Math.round((s.won / s.played) * 100) : 0],
        ['Streak', s.streak],
        ['Best', s.maxStreak],
      ];
    }

    function shareText() {
      const marks = { correct: '🟩', present: '🟨', absent: '⬛' };
      const head = `Word Guess ${mode === 'daily' ? dayLabel(game.day) : 'practice'} ${game.won ? game.guesses.length : 'X'}/${TRIES}`;
      const grid = game.guesses.map((g) => score(g, game.answer).map((s) => marks[s]).join('')).join('\n');
      return `${head}\n${grid}`;
    }

    async function copyResult() {
      const text = shareText();
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = h('textarea', { style: 'position:fixed;opacity:0' });
        area.value = text;
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      kit.toast(root, 'Result copied', 1200);
    }

    // ---------------------------------------------------------------- flow
    function startDaily() {
      mode = 'daily';
      const day = today();
      const saved = storage.get('daily', null);
      game = saved && saved.day === day ? saved : { day, answer: dailyAnswer(day), guesses: [], done: false, won: false };
      current = saved && saved.day === day ? saved.current || '' : '';
      overlay.hide();
      renderAll();
      if (game.done) showResult();
    }

    function startPractice(fresh = false) {
      mode = 'practice';
      const saved = storage.get('practice', null);
      if (!fresh && saved && !saved.done && saved.answer) {
        game = saved;
        current = saved.current || '';
      } else {
        game = { answer: ANSWERS[kit.randInt(ANSWERS.length)], guesses: [], done: false, won: false };
        current = '';
        save();
      }
      overlay.hide();
      renderAll();
    }

    function showResult() {
      const dailyDone = mode === 'daily';
      overlay.show({
        kicker: game.won ? PRAISE[game.guesses.length - 1] : 'Out of guesses',
        title: game.won ? `Solved in ${game.guesses.length}` : `The word was ${game.answer.toUpperCase()}`,
        text: dailyDone ? 'A new daily word arrives tomorrow.' : undefined,
        stats: statsList(),
        content: statsContent(),
        buttons: [
          dailyDone
            ? { label: 'Practice game', primary: true, onClick: () => startPractice(true) }
            : { label: 'New word', primary: true, onClick: () => startPractice(true) },
          { label: 'Copy result', onClick: copyResult },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showMenu() {
      const daily = storage.get('daily', null);
      const playedToday = daily && daily.day === today() && daily.done;
      overlay.show({
        title: 'Word Guess',
        text: 'Guess the five-letter word in six tries. Teal: right letter, right spot. Amber: in the word, wrong spot. Grey: not in the word.',
        options: [looks.option()],
        buttons: [
          { label: playedToday ? 'Today’s result' : 'Daily word', primary: true, onClick: startDaily },
          { label: 'Practice', onClick: () => startPractice(false) },
          ...(game && !game.done ? [{ label: 'Keep playing', onClick: () => overlay.hide() }] : []),
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    showMenu();
    if (/[?&]debug\b/.test(location.search)) window.__wordGuess = { G, looks, get art() { return art; } };
    return () => {
      delete window.__wordGuess;
      if (game) save();
    };
  },
});
