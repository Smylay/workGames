// Chess: against the computer, against somebody at the same PC, or alone with a checkmate puzzle.
//
// This file is the flow of the game, the controls, the side panel and the menus, and draws no board. The rules are
// in rules.js, the computer in engine.js and the puzzles in puzzles.js. frost.js draws the main look, Frost &
// Ember, in 3D; classic.js the flat Classic board, which slow PCs fall back to.
WorkGames.registerGame('chess', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.script('games/chess/rules.js');
    await Promise.all([kit.script('games/chess/engine.js'), kit.script('games/chess/puzzles.js')]);
    let art = null; // the look: frost.js or classic.js
    const looks = await kit.looks(root, { signal, storage }, {
      theme: 'chess',
      name: 'Frost & Ember',
      load: () =>
        Promise.all([kit.css('games/chess/chess.css'), kit.css('games/chess/frost.css'), kit.script('games/_shared/vendor/three.min.js'), kit.script('games/chess/pieces.js'), kit.script('games/chess/ground.js'), kit.script('games/chess/frost.js')]).then(() => WorkGames.chess.loadFrost()),
      loadClassic: () => Promise.all([kit.css('games/chess/chess.css'), kit.css('games/chess/classic.css'), kit.script('games/chess/classic.js')]),
      onSwitch: wear,
    });
    if (signal.aborted) return null;

    const R = WorkGames.chess.rules;
    const { WHITE, BLACK } = R;
    const chance = (score) => 1 / (1 + Math.exp(-Math.max(-2000, Math.min(2000, score)) / 270)); // to win, from 0 to 1
    const PUZZLES = WorkGames.chess.PUZZLES;
    const LEVELS = { beginner: 'Beginner', easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert', master: 'Master' };
    const WORTH = [0, 1, 3, 3, 5, 9, 0];
    const PIECES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
    const CPU_DELAY = 650; // the least a move of the computer takes, so it can be followed
    // How much of the chance to win a move may give away before it gets a mark in the review.
    const MARKS = [
      { id: 'blunder', sign: '??', loss: 0.25, name: 'Blunder', many: 'Blunders' },
      { id: 'mistake', sign: '?', loss: 0.14, name: 'Mistake', many: 'Mistakes' },
      { id: 'slip', sign: '?!', loss: 0.08, name: 'Slip', many: 'Slips' },
    ];

    const prefs = { mode: 'cpu', level: 'easy', side: 'white', clock: '0', ...storage.get('prefs', {}) };
    const thinker = WorkGames.chess.thinker(signal);
    let game = null; // { mode, level, me, start, moves, sans, minutes, clocks, times, hints, over, puzzle }
    let p = R.position(); // where the game stands
    let legal = [];
    let shown = 0; // how many moves the board shows: fewer than were played while looking back
    let picked = -1;
    let cursor = -1; // the square the arrow keys are on
    let hint = null; // { from, to }
    let flipped = false;
    let phase = 'menu'; // menu, play, over, review
    let review = null; // { at: [{ score, move }], marks: [], done }
    let turnStart = 0; // when the running clock was last brought up to date
    let timer = 0;

    const mine = (side) => game.me === null || game.me === side;
    const sideName = (side) => art.names[side >> 3];
    const playing = () => phase === 'play' && !overlay.visible;
    const canMove = () => playing() && !game.over && shown === game.moves.length && mine(p.side) && !game.waiting;

    // ---------------------------------------------------------------- the page
    const stage = h('div', { class: 'ch-stage' });
    const chooser = h('div', { class: 'ch-chooser', role: 'dialog', 'aria-label': 'Promote to', hidden: true });
    const makePlayer = () => {
      const o = { name: h('span', { class: 'ch-player__name' }), men: h('span', { class: 'ch-player__men' }), clock: h('span', { class: 'ch-player__clock' }) };
      o.el = h('div', { class: 'ch-player' }, h('div', { class: 'ch-player__row' }, o.name, o.clock), o.men);
      return o;
    };
    const top = makePlayer();
    const bottom = makePlayer();
    const status = h('p', { class: 'ch-status', 'aria-live': 'polite' });
    const list = h('ol', { class: 'ch-moves', 'aria-label': 'Moves' });
    const graph = h('div', { class: 'ch-graph', hidden: true });
    const tools = h('div', { class: 'ch-tools' });
    const side = h('aside', { class: 'ch-side' }, top.el, h('div', { class: 'ch-middle' }, status, graph, list), tools, bottom.el);
    root.append(h('div', { class: 'ch' }, h('div', { class: 'ch-board' }, stage, chooser), side));
    const overlay = kit.overlay(root);

    // What a look may use. Looks never change the game.
    const G = {
      h, root, stage, signal, R,
      get flipped() { return flipped; },
      get position() { return game && shown < game.moves.length ? positionAt(shown) : p; },
      tooSlow: () => debug || giveUp(),
    };
    const debug = /[?&]debug\b/.test(location.search);

    /** 3D is hopeless on this PC. */
    function giveUp() {
      if (storage.get('slow', false) || looks.id !== 'new') return;
      storage.set('slow', true); // say it once; whoever goes back to 3D means it
      looks.set('classic');
      kit.toast(root, '3D is slow on this PC, so this is the Classic board. You can change it in the menu.');
    }

    function wear() {
      const kept = art ? stage.querySelector('.ch-chooser') : null;
      if (kept) kept.remove();
      if (art) art.remove();
      art = looks.id === 'new' ? WorkGames.chess.frost(G) : WorkGames.chess.classic(G);
      art.turn(flipped, false);
      show(false);
    }
    const tell = (name, data) => art.on(name, data);

    // ---------------------------------------------------------------- what is on the board
    /** Every piece the game began with, and where it is after n moves: { id, v, s }, with s -1 once taken. */
    function men(n) {
      const q = R.position(game ? game.start : R.START);
      const out = [];
      const on = new Map();
      for (let s = 0; s < 120; s++) {
        if (s & 0x88 || !q.b[s]) continue;
        const man = { id: s, v: q.b[s], s };
        out.push(man);
        on.set(s, man);
      }
      const put = (a, z) => {
        const man = on.get(a);
        on.delete(a);
        man.s = z;
        on.set(z, man);
        return man;
      };
      for (let i = 0; i < n; i++) {
        const m = game.moves[i];
        const a = R.from(m);
        const z = R.to(m);
        const us = on.get(a).v & 8;
        const hit = R.flag(m) === R.EP ? z + (us ? 16 : -16) : z;
        const taken = on.get(hit);
        if (taken) {
          taken.s = -1;
          taken.gone = i;
          on.delete(hit);
        }
        const man = put(a, z);
        if (R.promotion(m)) man.v = R.promotion(m) | us;
        if (R.flag(m) === R.CASTLE) put(z > a ? z + 1 : z - 2, z > a ? z - 1 : z + 1);
      }
      return out;
    }

    function positionAt(n) {
      const q = R.position(game ? game.start : R.START);
      for (let i = 0; i < n; i++) R.make(q, game.moves[i]);
      return q;
    }

    /** Bring the board and the panel up to date. */
    function show(animate = true) {
      const now = men(shown);
      art.place(now, animate);
      showMarks();
      showSide(now);
    }

    function showMarks() {
      const last = game && shown ? game.moves[shown - 1] : 0;
      const q = G.position;
      const targets = picked >= 0 && canMove() ? [...new Set(legal.filter((m) => R.from(m) === picked).map(R.to))] : [];
      const better = phase === 'review' && review && review.marks[shown - 1] ? review.at[shown - 1].move : 0;
      art.marks({
        last: last ? [R.from(last), R.to(last)] : null,
        picked,
        targets: targets.map((s) => ({ s, take: Boolean(p.b[s]) || (s === p.ep && (p.b[picked] & 7) === R.PAWN) })),
        check: game && R.inCheck(q) ? q.kings[q.side >> 3] : -1,
        hint: hint || (better ? { from: R.from(better), to: R.to(better) } : null),
        cursor,
      });
    }

    const clockText = (ms) => {
      const s = Math.max(0, ms) / 1000;
      return s < 20 ? `0:${String(Math.floor(s)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}` : kit.formatTime(Math.ceil(s));
    };

    function showSide(now = men(shown)) {
      const q = G.position;
      const lost = { [WHITE]: [], [BLACK]: [] };
      for (const man of now) if (man.s < 0) lost[man.v & 8].push(man);
      const sum = (c) => now.reduce((n, man) => n + (man.s >= 0 && (man.v & 8) === c ? WORTH[man.v & 7] : 0), 0);
      for (const [seat, c] of [[bottom, flipped ? BLACK : WHITE], [top, flipped ? WHITE : BLACK]]) {
        const who = !game || game.me === null ? '' : game.puzzle ? (c === game.me ? 'You' : '') : c === game.me ? 'You' : `Computer, ${LEVELS[game.level].toLowerCase()}`;
        seat.name.replaceChildren(sideName(c), who ? h('small', {}, who) : '');
        const lead = sum(c) - sum(c ^ 8);
        seat.men.replaceChildren(
          ...(game && !game.puzzle ? lost[c ^ 8].sort((a, b) => WORTH[b.v & 7] - WORTH[a.v & 7]).map((man) => art.icon(man.v)) : []),
          game && !game.puzzle && lead > 0 ? h('b', {}, `+${lead}`) : '',
        );
        seat.el.dataset.side = c ? 'black' : 'white';
        seat.el.classList.toggle('is-turn', Boolean(game) && !game.over && !game.solved && phase === 'play' && q.side === c);
        seat.clock.hidden = !game || !game.minutes;
        if (game && game.minutes) seat.clock.textContent = clockText(game.clocks[c >> 3]);
      }
      showStatus(q);
      showMoves();
      showTools();
    }

    const ENDS = {
      mate: 'Checkmate',
      stalemate: 'Stalemate',
      material: 'Draw: not enough left to give mate',
      fifty: 'Draw: 50 moves without a capture or a pawn move',
      repetition: 'Draw: the same position for the third time',
      time: 'Out of time',
      dead: 'Draw: out of time, but there is nothing left to give mate with',
      resigned: 'Resigned',
      agreed: 'Draw by agreement',
    };

    function showStatus(q = p) {
      let words = '';
      if (!game) words = '';
      else if (phase === 'review') words = reviewText();
      else if (game.puzzle) words = game.solved ? 'Solved!' : `${sideName(game.me)} to move. Mate in ${game.left}.`;
      else if (game.over) words = game.over.winner === null ? ENDS[game.over.kind] : `${ENDS[game.over.kind]}. ${sideName(game.over.winner)} wins.`;
      else if (shown < game.moves.length) words = 'Looking back. Pick the last move to go on.';
      else if (game.me !== null && p.side !== game.me) words = 'The computer is thinking…';
      else {
        const last = game.me !== null && game.moves.length ? `The computer played ${game.sans[game.sans.length - 1]}. ` : '';
        words = `${last}${R.inCheck(q) ? 'Check! ' : ''}${game.me === null ? `${sideName(p.side)} to move.` : 'Your move.'}`;
      }
      if (status.dataset.words !== words) {
        status.dataset.words = words;
        status.textContent = words;
      }
    }

    function showMoves() {
      const sans = game && !game.puzzle ? game.sans : [];
      const black = game && R.position(game.start).side ? 1 : 0;
      const rows = [];
      for (let i = 0; i < sans.length; i++) {
        if ((i + black) % 2 === 0 || !i) rows.push(h('li', {}, h('span', { class: 'ch-moves__n' }, `${((i + black) >> 1) + 1}.`)));
        const mark = phase === 'review' && review ? review.marks[i] : null;
        rows[rows.length - 1].append(
          h('button', { type: 'button', class: `ch-move${i + 1 === shown ? ' is-on' : ''}${mark ? ` is-${mark.id}` : ''}`, title: mark ? mark.name : null, onclick: () => look(i + 1) }, sans[i] + (mark ? mark.sign : '')),
        );
      }
      list.replaceChildren(...rows);
      list.hidden = !rows.length;
      const on = list.querySelector('.is-on');
      if (on) {
        // Only the list may scroll, never the page.
        const box = list.getBoundingClientRect();
        const at = on.getBoundingClientRect();
        if (at.top < box.top) list.scrollTop -= box.top - at.top + 6;
        else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom + 6;
        if (at.left < box.left || at.right > box.right) list.scrollLeft += at.left - box.left - box.width / 2;
      }
    }

    function showTools() {
      const tool = (label, onclick, { disabled = false, key = '', primary = false } = {}) => h('button', { type: 'button', class: `ch-tool${primary ? ' ch-tool--primary' : ''}`, disabled, title: key ? `${label} (${key})` : null, onclick }, label);
      let row;
      if (phase === 'review') {
        const next = review.marks.findIndex((mark, i) => mark && i >= shown);
        row = [
          tool('First', () => look(0), { disabled: !shown, key: 'Home' }),
          tool('Back', () => look(shown - 1), { disabled: !shown, key: '←' }),
          tool('Next', () => look(shown + 1), { disabled: shown >= game.moves.length, key: '→' }),
          tool('Next mistake', () => look(next + 1), { disabled: next < 0, key: 'N' }),
          tool('Turn board', turnBoard, { key: 'F' }),
          tool('Done', showStart, { key: 'Esc' }),
        ];
      } else if (game && game.puzzle) {
        row = [
          tool('Start again', () => startPuzzle(game.puzzle), { disabled: !game.moves.length || game.solved }),
          tool('Hint', askHint, { disabled: !canMove(), key: 'H' }),
          tool(game.solved ? 'Next puzzle' : 'Skip', () => startPuzzle(nextPuzzle(game.puzzle)), { primary: game.solved }),
          tool('All puzzles', showPuzzles, { key: 'Esc' }),
        ];
      } else {
        row = [
          tool('Take back', takeBack, { disabled: !canTakeBack(), key: 'U' }),
          tool('Hint', askHint, { disabled: !canMove(), key: 'H' }),
          tool('Turn board', turnBoard, { key: 'F' }),
          tool('Menu', pause, { key: 'Esc' }),
        ];
      }
      // Keep the focus where it was: these buttons are made anew after every move.
      const had = [...tools.children].indexOf(document.activeElement);
      tools.dataset.n = row.length;
      tools.replaceChildren(...row);
      if (had >= 0 && row[had] && !row[had].disabled) row[had].focus({ preventScroll: true });
    }

    /** Show the board as it was after n moves. */
    function look(n) {
      if (!game) return;
      shown = Math.max(0, Math.min(game.moves.length, n));
      picked = -1;
      hint = null;
      hideChooser();
      show();
      if (phase === 'review') drawGraph();
    }

    // ---------------------------------------------------------------- playing
    function begin(next) {
      thinker.stop();
      clearTimeout(timer);
      hideChooser();
      game = next;
      p = R.position(game.start);
      for (const m of game.moves) R.make(p, m);
      legal = R.moves(p);
      shown = game.moves.length;
      picked = cursor = -1;
      hint = null;
      review = null;
      graph.hidden = true;
      phase = 'play';
      flipped = game.me === null ? false : game.me === BLACK;
      overlay.hide();
      turnStart = performance.now();
      tell('new');
      art.turn(flipped, false);
      show(false);
      root.focus({ preventScroll: true });
      next.over ? finish(next.over) : askComputer();
    }

    function newGame(options) {
      if (options) {
        Object.assign(prefs, options);
        storage.set('prefs', prefs);
      }
      const minutes = Number(prefs.clock);
      const me = prefs.mode === '2p' ? null : prefs.side === 'white' ? WHITE : prefs.side === 'black' ? BLACK : Math.random() < 0.5 ? WHITE : BLACK;
      begin({ mode: prefs.mode, level: prefs.level, me, start: R.START, moves: [], sans: [], minutes, clocks: [minutes * 60000, minutes * 60000], times: [], hints: 0, over: null });
      save();
    }

    function save() {
      if (!game || game.puzzle || game.over || phase !== 'play') return;
      const { mode, level, me, start, moves, sans, minutes, clocks, times, hints } = game;
      storage.set('game', { mode, level, me, start, moves, sans, minutes, clocks, times, hints });
    }
    /** A saved game, or null if there is none or it doesn't add up. */
    function saved(key) {
      const g = storage.get(key, null);
      if (!g || !Array.isArray(g.moves) || !LEVELS[g.level]) return null;
      try {
        const q = R.position(g.start);
        for (const m of g.moves) {
          if (!R.moves(q).includes(m)) return null;
          R.make(q, m);
        }
        return g;
      } catch {
        return null;
      }
    }

    function commit(m) {
      const took = p.b[R.to(m)] || R.flag(m) === R.EP;
      const san = R.san(p, m);
      runClock();
      R.make(p, m);
      game.moves.push(m);
      game.sans.push(san);
      game.times.push([...game.clocks]);
      legal = R.moves(p);
      shown = game.moves.length;
      picked = -1;
      hint = null;
      show();
      tell('moved', { m, took, check: R.inCheck(p) });
      const over = game.puzzle ? null : R.result(p);
      if (over) finish(over);
      else {
        save();
        askComputer();
      }
    }

    function askComputer() {
      if (game.puzzle || game.over || game.me === null || p.side === game.me) return;
      const at = game;
      const n = game.moves.length;
      const from = performance.now();
      const left = game.minutes ? Math.max(80, game.clocks[p.side >> 3] / 28) : undefined; // don't lose on time
      thinker.ask({ do: 'choose', start: game.start, moves: game.moves, level: game.level, seed: Math.floor(Math.random() * 2 ** 32), ms: left }).then((out) => {
        if (!out || game !== at || game.moves.length !== n) return;
        const wait = () => {
          if (game !== at || game.moves.length !== n || at.over) return;
          if (overlay.visible) timer = setTimeout(wait, 200); // paused: it moves when the game goes on
          else commit(out.move);
        };
        timer = setTimeout(wait, Math.max(0, CPU_DELAY - (performance.now() - from)));
      });
    }

    function play(from, to) {
      const ways = legal.filter((m) => R.from(m) === from && R.to(m) === to);
      if (!ways.length) return false;
      if (ways.length > 1) choosePromotion(ways, to);
      else human(ways[0]);
      return true;
    }
    function human(m) {
      if (!game.puzzle) return commit(m);
      return tryMove(m);
    }

    function choosePromotion(ways, to) {
      const done = (m) => {
        hideChooser();
        root.focus({ preventScroll: true });
        if (m) human(m);
        else {
          picked = -1;
          show();
        }
      };
      chooser.replaceChildren(
        ...[R.QUEEN, R.ROOK, R.BISHOP, R.KNIGHT].map((kind) => {
          const m = ways.find((w) => R.promotion(w) === kind);
          return h('button', { type: 'button', 'aria-label': PIECES[kind], title: PIECES[kind], onclick: () => done(m) }, art.icon(kind | p.side));
        }),
      );
      chooser.hidden = false;
      const box = chooser.parentElement.getBoundingClientRect();
      const at = art.centre(to);
      const w = chooser.offsetWidth;
      chooser.style.left = `${Math.max(6, Math.min(box.width - w - 6, at.x - box.left - w / 2))}px`;
      chooser.style.top = `${Math.max(6, Math.min(box.height - chooser.offsetHeight - 6, at.y - box.top - chooser.offsetHeight / 2))}px`;
      chooser.firstChild.focus({ preventScroll: true });
      chooser.done = done;
    }
    function hideChooser() {
      chooser.hidden = true;
      chooser.replaceChildren();
    }

    const canTakeBack = () => phase === 'play' && game && !game.over && !game.puzzle && game.moves.length > (game.me === BLACK ? 1 : 0);
    function takeBack() {
      if (!canTakeBack()) return;
      thinker.stop();
      clearTimeout(timer);
      hideChooser();
      // Against the computer: back to where you had the move.
      const n = game.me === null ? 1 : p.side === game.me ? 2 : 1;
      for (let i = 0; i < n && game.moves.length; i++) {
        R.undo(p);
        game.moves.pop();
        game.sans.pop();
        game.times.pop();
      }
      if (game.minutes) game.clocks = game.times.length ? [...game.times[game.times.length - 1]] : [game.minutes * 60000, game.minutes * 60000];
      turnStart = performance.now();
      legal = R.moves(p);
      shown = game.moves.length;
      picked = -1;
      hint = null;
      show();
      save();
      askComputer();
    }

    function askHint() {
      if (!canMove() || thinker.busy) return;
      const at = game;
      const n = game.moves.length;
      const job = game.puzzle ? { do: 'first', left: game.left } : { do: 'best', nodes: 500000, ms: 1100 };
      game.hints += 1;
      status.textContent = 'Looking…';
      status.dataset.words = '';
      thinker.ask({ ...job, start: game.start, moves: game.moves }).then((out) => {
        if (!out || !out.move || game !== at || game.moves.length !== n) return;
        // In a puzzle only the piece to move, so there is something left to find.
        hint = { from: R.from(out.move), to: game.puzzle ? -1 : R.to(out.move) };
        showMarks();
        showStatus();
      });
    }

    function turnBoard() {
      flipped = !flipped;
      hideChooser();
      art.turn(flipped, true);
      showSide();
    }

    // ---------------------------------------------------------------- the clocks
    function runClock() {
      const now = performance.now();
      if (game && game.minutes && phase === 'play' && !game.over && !overlay.visible && game.moves.length) game.clocks[p.side >> 3] -= now - turnStart; // it starts with the first move
      turnStart = now;
    }
    const ticking = setInterval(() => {
      if (!game || !game.minutes || phase !== 'play' || game.over) return;
      runClock();
      const c = p.side;
      if (game.clocks[c >> 3] <= 0) {
        game.clocks[c >> 3] = 0;
        finish(R.canMate(p, c ^ 8) ? { kind: 'time', winner: c ^ 8 } : { kind: 'dead', winner: null });
        return;
      }
      for (const [seat, s] of [[bottom, flipped ? BLACK : WHITE], [top, flipped ? WHITE : BLACK]]) {
        const words = clockText(game.clocks[s >> 3]);
        if (seat.clock.textContent !== words) seat.clock.textContent = words;
        seat.clock.classList.toggle('is-low', game.clocks[s >> 3] < 20000);
      }
    }, 100);

    // ---------------------------------------------------------------- the end
    function finish(over) {
      thinker.stop();
      clearTimeout(timer);
      hideChooser();
      game.over = over;
      phase = 'over';
      picked = -1;
      storage.remove('game');
      const { mode, level, me, start, moves, sans, minutes, clocks, times, hints } = game;
      if (moves.length) storage.set('last', { mode, level, me, start, moves, sans, minutes, clocks, times, hints, over });
      if (me !== null) {
        const record = storage.get('record', {});
        const mark = record[level] || { won: 0, drawn: 0, lost: 0 };
        mark[over.winner === null ? 'drawn' : over.winner === me ? 'won' : 'lost'] += 1;
        storage.set('record', { ...record, [level]: mark });
      }
      show();
      tell('over', over);
      timer = setTimeout(showEnd, over.kind === 'mate' ? 2100 : 900);
    }

    function showEnd() {
      const { over, me } = game;
      const mark = me !== null && storage.get('record', {})[game.level];
      overlay.show({
        kicker: me === null ? '2 players' : `Computer, ${LEVELS[game.level].toLowerCase()}`,
        title: over.winner === null ? 'Draw' : me === null ? `${sideName(over.winner)} wins` : over.winner === me ? 'You win' : 'You lose',
        text: over.winner === null ? `${ENDS[over.kind].replace(/^Draw: |^Draw by /, '').replace(/^./, (c) => c.toUpperCase())}.` : `${ENDS[over.kind]} after ${Math.ceil(game.moves.length / 2)} moves${game.hints ? `, with ${game.hints} hint${game.hints > 1 ? 's' : ''}` : ''}.`,
        stats: mark ? [['Won', mark.won], ['Drawn', mark.drawn], ['Lost', mark.lost]] : null,
        options: [looks.option()],
        buttons: [
          { label: 'Play again', primary: true, onClick: () => newGame() },
          game.moves.length > 3 && { label: 'Review', onClick: startReview },
          { label: 'Main menu', onClick: showStart },
        ].filter(Boolean),
      });
    }

    // ---------------------------------------------------------------- looking back over a game
    async function startReview() {
      const at = game;
      phase = 'review';
      overlay.hide();
      tell('new');
      review = { at: [], marks: [], done: false };
      graph.hidden = false;
      look(0);
      const n = game.moves.length;
      for (let i = 0; i <= n; i++) {
        const q = positionAt(i);
        const over = R.result(q);
        const out = over ? { score: over.kind === 'mate' ? -30000 : 0, move: 0, line: [] } : await thinker.ask({ do: 'best', start: at.start, moves: at.moves.slice(0, i), nodes: 160000, ms: 420 });
        if (!out || game !== at || phase !== 'review') return;
        review.at.push({ ...out, white: q.side ? -out.score : out.score });
        if (i) {
          const was = review.at[i - 1];
          const lost = chance(was.score) - chance(-out.score);
          review.marks[i - 1] = at.moves[i - 1] === was.move ? null : MARKS.find((mark) => lost >= mark.loss) || null;
        }
        drawGraph();
        showStatus();
        if (i === shown || i % 6 === 0) {
          showMoves();
          showTools();
          if (i === shown) showMarks();
        }
      }
      review.done = true;
      show();
      drawGraph();
    }

    function reviewText() {
      const n = game.moves.length;
      const mark = shown ? review.marks[shown - 1] : null;
      if (mark) {
        const was = review.at[shown - 1];
        const q = positionAt(shown - 1);
        const words = [];
        for (const m of was.line.slice(0, 3)) {
          words.push(R.san(q, m));
          R.make(q, m);
        }
        return `${mark.name}. Better was ${words[0]}${words.length > 1 ? `, then ${words.slice(1).join(' ')}` : ''}.`;
      }
      if (shown) return `${game.sans[shown - 1]}: ${shown < review.at.length ? 'nothing wrong with it.' : 'not looked at yet.'}`;
      if (!review.done) return `Looking at move ${Math.min(n, review.at.length)} of ${n}…`;
      return [WHITE, BLACK]
        .map((c) => {
          const counts = MARKS.map((kind) => {
            const k = review.marks.filter((m, i) => m === kind && positionSide(i) === c).length;
            return k ? `${k} ${(k === 1 ? kind.name : kind.many).toLowerCase()}` : '';
          }).filter(Boolean);
          return `${sideName(c)}: ${counts.join(', ') || 'no mistakes'}.`;
        })
        .join(' ');
    }
    const positionSide = (i) => (i % 2 ? 8 : 0) ^ R.position(game.start).side;

    /** White's chance to win, move by move. */
    function drawGraph() {
      const n = Math.max(1, game.moves.length);
      const w = 300;
      const tall = 76;
      const x = (i) => (i / n) * w;
      const y = (o) => tall - 3 - chance(o.white) * (tall - 6);
      const points = review.at.map((o, i) => `${x(i).toFixed(1)},${y(o).toFixed(1)}`);
      const dots = review.marks.map((mark, i) => (mark && review.at[i + 1] ? `<circle class="is-${mark.id}" cx="${x(i + 1).toFixed(1)}" cy="${y(review.at[i + 1]).toFixed(1)}" r="3.4"/>` : '')).join('');
      graph.innerHTML = `<svg viewBox="0 0 ${w} ${tall}" preserveAspectRatio="none" role="img" aria-label="Who was winning, move by move"><rect class="ch-graph__back" width="${w}" height="${tall}"/>${points.length > 1 ? `<path class="ch-graph__white" d="M0,${tall} L${points.join(' L')} L${x(points.length - 1).toFixed(1)},${tall} Z"/>` : ''}<line class="ch-graph__even" x1="0" x2="${w}" y1="${tall / 2}" y2="${tall / 2}"/><line class="ch-graph__now" x1="${x(shown).toFixed(1)}" x2="${x(shown).toFixed(1)}" y1="0" y2="${tall}"/>${dots}</svg>`;
    }
    graph.addEventListener('click', (event) => {
      const box = graph.getBoundingClientRect();
      look(Math.round(((event.clientX - box.left) / box.width) * game.moves.length));
    }, { signal });

    // ---------------------------------------------------------------- puzzles
    // Solved ones are kept by their position, so they stay solved if the list ever changes.
    const solvedOnes = () => new Set(storage.get('solved', []));
    const keyOf = ({ n, i }) => PUZZLES[n][i].split(' ')[0];

    function startPuzzle(which) {
      const fen = `${PUZZLES[which.n][which.i]} 0 1`;
      storage.set('puzzle', which);
      begin({ mode: 'puzzle', level: prefs.level, puzzle: which, left: which.n, me: R.position(fen).side, start: fen, moves: [], sans: [], minutes: 0, clocks: [0, 0], times: [], hints: 0, over: null });
    }

    /** The next unsolved puzzle after this one, or simply the next. */
    function nextPuzzle({ n, i }) {
      const solved = solvedOnes();
      const all = [1, 2, 3].flatMap((k) => PUZZLES[k].map((_, j) => ({ n: k, i: j })));
      const at = all.findIndex((o) => o.n === n && o.i === i);
      const after = [...all.slice(at + 1), ...all.slice(0, at)];
      return after.find((o) => !solved.has(keyOf(o))) || after[0];
    }

    /** A move in a puzzle: it stands only if it still forces mate in time. */
    function tryMove(m) {
      const at = game;
      const before = [...game.moves];
      const left = game.left;
      commit(m);
      game.waiting = true;
      showTools();
      thinker.ask({ do: 'solve', start: game.start, moves: before, move: m, left }).then((out) => {
        if (!out || game !== at) return;
        const later = (fn, ms) => (timer = setTimeout(() => game === at && fn(), ms));
        if (!out.ok) {
          later(() => {
            kit.toast(root, left === 1 ? 'That isn’t mate. Try again.' : 'That lets them off the hook. Try again.');
            R.undo(p);
            game.moves.pop();
            game.sans.pop();
            game.times.pop();
            legal = R.moves(p);
            shown = game.moves.length;
            game.waiting = false;
            show();
          }, 650);
        } else if (out.mate) {
          game.waiting = false;
          game.solved = true;
          const solved = solvedOnes();
          solved.add(keyOf(game.puzzle));
          storage.set('solved', [...solved]);
          tell('over', { kind: 'mate', winner: game.me });
          show();
          const next = tools.querySelector('.ch-tool--primary');
          if (next) next.focus({ preventScroll: true });
        } else {
          later(() => {
            game.waiting = false;
            game.left = left - 1;
            commit(out.reply);
          }, 550);
        }
      });
    }

    function showPuzzles() {
      thinker.stop();
      clearTimeout(timer);
      const solved = solvedOnes();
      const last = storage.get('puzzle', { n: 1, i: 0 });
      const rows = [1, 2, 3].map((n) => {
        const done = PUZZLES[n].filter((_, i) => solved.has(keyOf({ n, i }))).length;
        return h(
          'section',
          { class: 'ch-puzzles' },
          h('h3', {}, `Mate in ${n}`, h('small', {}, `${done} of ${PUZZLES[n].length}`)),
          h('div', {}, PUZZLES[n].map((_, i) => {
            const ok = solved.has(keyOf({ n, i }));
            return h('button', { type: 'button', class: `${ok ? 'is-solved' : ''}${last.n === n && last.i === i ? ' is-last' : ''}`, 'aria-label': `Mate in ${n}, puzzle ${i + 1}${ok ? ', solved' : ''}`, onclick: () => startPuzzle({ n, i }) }, i + 1);
          })),
        );
      });
      const first = PUZZLES[last.n] && PUZZLES[last.n][last.i] ? last : { n: 1, i: 0 };
      const go = solved.has(keyOf(first)) ? nextPuzzle(first) : first;
      overlay.show({
        title: 'Checkmate puzzles',
        text: 'Force mate in the number of moves given. The other side defends as well as it can.',
        content: h('div', {}, rows),
        buttons: [
          { label: solved.size ? 'Continue' : 'Start', primary: true, onClick: () => startPuzzle(go) },
          { label: 'Main menu', onClick: showStart },
        ],
      });
    }

    // ---------------------------------------------------------------- menus
    function showStart() {
      save();
      thinker.stop();
      clearTimeout(timer);
      hideChooser();
      phase = 'menu';
      graph.hidden = true;
      review = null;
      const open = saved('game');
      const last = saved('last');
      if (open) {
        begin({ ...open, over: null });
        thinker.stop();
      } else {
        game = null;
        p = R.position();
        legal = [];
        shown = 0;
        picked = cursor = -1;
        hint = null;
        flipped = false;
        tell('new');
        art.turn(false, false);
        show(false);
      }
      phase = 'menu';
      showSide();
      const choice = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
      overlay.show({
        title: 'Chess',
        text: open ? `Your game against ${open.me === null ? 'a friend' : `the computer (${LEVELS[open.level].toLowerCase()})`} is waiting at move ${Math.floor(open.moves.length / 2) + 1}.` : 'Click a piece and then a square, or drag it. With the keyboard: arrow keys and Enter.',
        options: [
          { id: 'mode', label: 'Opponent', value: prefs.mode, choices: choice({ cpu: 'Computer', '2p': '2 players' }) },
          { id: 'level', label: 'Computer', value: prefs.level, choices: choice(LEVELS) },
          { id: 'side', label: 'You play', value: prefs.side, choices: choice({ white: 'White', random: 'Random', black: 'Black' }) },
          { id: 'clock', label: 'Minutes a side', value: prefs.clock, choices: [{ value: '0', label: 'No clock' }, { value: '3', label: '3' }, { value: '5', label: '5' }, { value: '10', label: '10' }] },
          looks.option(),
        ],
        buttons: [
          open && { label: 'Continue', primary: true, onClick: () => begin({ ...open, over: null }) },
          { label: open ? 'New game' : 'Play', primary: !open, onClick: newGame },
          { label: 'Puzzles', onClick: showPuzzles },
          !open && last && last.moves.length > 3 && {
            label: 'Review last game',
            onClick: () => {
              game = last;
              p = positionAt(last.moves.length);
              flipped = last.me === BLACK;
              art.turn(flipped, false);
              startReview();
            },
          },
          { label: 'Menu', onClick: exit },
        ].filter(Boolean),
      });
    }

    function pause() {
      if (phase === 'over') return showEnd();
      if (phase !== 'play') return showStart();
      if (game.puzzle) return showPuzzles();
      runClock();
      save();
      picked = -1;
      hideChooser();
      showMarks();
      overlay.show({
        title: 'Paused',
        text: game.moves.length ? 'The game is saved. You can leave and carry on later.' : null,
        options: [looks.option()],
        buttons: [
          {
            label: 'Resume',
            primary: true,
            onClick: () => {
              turnStart = performance.now();
              overlay.hide();
              showSide();
              root.focus({ preventScroll: true });
            },
          },
          game.moves.length > 0 && game.me === null && { label: 'Agree a draw', onClick: () => endEarly({ kind: 'agreed', winner: null }) },
          game.moves.length > 0 && { label: game.me === null ? `${sideName(p.side)} resigns` : 'Resign', onClick: () => endEarly({ kind: 'resigned', winner: (game.me === null ? p.side : game.me) ^ 8 }) },
          { label: 'Main menu', onClick: showStart },
        ].filter(Boolean),
      });
    }
    function endEarly(over) {
      overlay.hide();
      finish(over);
    }

    // ---------------------------------------------------------------- controls
    function press(s) {
      if (!canMove()) return false;
      if (picked >= 0 && legal.some((m) => R.from(m) === picked && R.to(m) === s)) {
        play(picked, s);
        return false;
      }
      const own = p.b[s] && (p.b[s] & 8) === p.side;
      const again = own && picked === s;
      picked = own && !again ? s : -1;
      showMarks();
      return own ? { again } : false;
    }

    let drag = null; // { s, x, y, moved, again, id }
    stage.addEventListener('pointerdown', (event) => {
      if (event.button || !chooser.hidden) {
        if (!chooser.hidden && chooser.done) chooser.done(0);
        return;
      }
      if (phase === 'play' && game && shown < game.moves.length && !overlay.visible) return look(game.moves.length);
      cursor = -1;
      const s = art.squareAt(event.clientX, event.clientY);
      if (s < 0) {
        if (picked >= 0) {
          picked = -1;
          showMarks();
        }
        return;
      }
      const got = press(s);
      if (got) {
        if (got.again) {
          picked = s; // it may be the start of a drag: let go of it only if it isn't
          showMarks();
        }
        drag = { s, x: event.clientX, y: event.clientY, moved: false, again: got.again, id: event.pointerId };
        stage.setPointerCapture(event.pointerId);
      }
    }, { signal });
    stage.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) {
        if (!drag && event.pointerType === 'mouse') {
          const s = canMove() ? art.squareAt(event.clientX, event.clientY) : -1;
          stage.classList.toggle('is-hot', s >= 0 && ((p.b[s] && (p.b[s] & 8) === p.side) || (picked >= 0 && legal.some((m) => R.from(m) === picked && R.to(m) === s))));
        }
        return;
      }
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.moved = true;
      art.drag(drag.s, event.clientX, event.clientY);
    }, { signal });
    const drop = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const was = drag;
      drag = null;
      if (was.moved) {
        const s = event.type === 'pointerup' ? art.squareAt(event.clientX, event.clientY, true) : -1;
        art.drag(-1);
        if (s >= 0 && s !== was.s && canMove() && play(was.s, s)) return;
        show();
      } else if (was.again) {
        picked = -1;
        showMarks();
      }
    };
    stage.addEventListener('pointerup', drop, { signal });
    stage.addEventListener('pointercancel', drop, { signal });

    kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (!chooser.hidden) chooser.done(0);
        else if (overlay.visible) {
          if (phase === 'play' && game && !game.puzzle) {
            turnStart = performance.now();
            overlay.hide();
          }
        } else pause();
        return;
      }
      if (overlay.visible || !chooser.hidden || !game) return;
      if (event.code === 'KeyF') return turnBoard();
      if (phase === 'review') {
        const step = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: game.moves.length, ArrowUp: 0, ArrowDown: game.moves.length }[event.code];
        if (step !== undefined) look(step);
        if (event.code === 'KeyN') {
          const next = review.marks.findIndex((mark, i) => mark && i >= shown);
          if (next >= 0) look(next + 1);
        }
        return;
      }
      if (event.code === 'KeyU') return takeBack();
      if (event.code === 'KeyH') return askHint();
      const way = { ArrowUp: 16, ArrowDown: -16, ArrowLeft: -1, ArrowRight: 1 }[event.code];
      if (way) {
        if (cursor < 0) cursor = picked >= 0 ? picked : p.kings[(game.me === null ? p.side : game.me) >> 3];
        else {
          const next = cursor + (flipped ? -way : way);
          if (!(next & 0x88)) cursor = next;
        }
        showMarks();
      } else if ((event.code === 'Enter' || event.code === 'Space') && cursor >= 0 && !event.repeat) press(cursor);
    });
    kit.onHide(signal, () => {
      // A clock shouldn't run while nobody is looking.
      if (playing() && game.minutes && game.moves.length && !game.over) pause();
      save();
    });

    wear();
    showStart();
    if (debug) {
      window.__chess = {
        G, R, looks, thinker, giveUp,
        get art() { return art; },
        get game() { return game; },
        get review() { return review; },
        get phase() { return phase; },
        get shown() { return shown; },
        fen: () => R.fen(p),
        newGame, startPuzzle, begin,
        play(words) {
          const m = legal.find((o) => R.text(o) === words);
          if (!m) throw new Error(`${words} is not a move here: ${R.fen(p)}`);
          human(m);
        },
      };
    }
    return () => {
      save();
      clearInterval(ticking);
      clearTimeout(timer);
      thinker.stop();
      art.remove();
      delete window.__chess;
    };
  },
});
