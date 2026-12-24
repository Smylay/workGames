// Word Guess, Departures look: the split-flap board of an old railway station. Every letter is a
// real pair of flaps that rattles through the alphabet before it lands. The station behind it is
// rendered ahead of time by dev/art/word-guess.py. It uses the page through G and changes nothing in
// the game.
WorkGames.wordGuess = WorkGames.wordGuess || {};
(function (W) {
  'use strict';
  const { h, kit } = WorkGames;
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const STATUS_LEN = 22; // flaps in the line at the top of the board
  const TICK = 62; // ms for one flap to fall

  W.loadStation = () =>
    Promise.all([kit.images({ hall: 'games/word-guess/hall.webp' }), document.fonts.load('600 40px "Station Board"').catch(() => {})]);

  W.station = function station(G) {
    const { signal, screen, page, modeTag, board, rows, TRIES, FLIP_MS } = G;
    const calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = new Set();
    const later = (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    };
    const drop = (id) => {
      clearTimeout(id);
      timers.delete(id);
    };

    // ---------------------------------------------------------------- one flap module
    /** Turns el into a split-flap module. set(char, state, …) makes it rattle to a new letter. */
    function flap(el) {
      const half = (name) => h('i', { class: `sf-half sf-${name}`, 'aria-hidden': 'true' });
      const [top, bottom, fall, land] = ['top', 'bottom', 'fall', 'land'].map(half);
      const said = h('span', { class: 'sf-said' });
      el.classList.add('sf');
      el.replaceChildren(said, top, bottom, fall, land);
      const paint = (part, [ch, state]) => {
        part.dataset.c = ch;
        if (state) part.dataset.s = state;
        else delete part.dataset.s;
      };
      let shown = ['', '']; // the letter and colour showing
      let goal = ['', ''];
      let pending = 0;
      for (const part of [top, bottom, fall, land]) paint(part, shown);

      function turn(next, ms) {
        // The top half of the old letter falls away, and the bottom half of the new one lands.
        paint(fall, shown);
        paint(bottom, shown);
        paint(top, next);
        paint(land, next);
        const from = shown;
        shown = next;
        if (calm || from.join() === next.join()) {
          paint(bottom, next);
          return;
        }
        fall.animate([{ transform: 'rotateX(0)', filter: 'brightness(1)' }, { transform: 'rotateX(-90deg)', filter: 'brightness(0.45)' }], { duration: ms * 0.5, easing: 'ease-in', fill: 'both' });
        land.animate(
          [{ transform: 'rotateX(90deg)', filter: 'brightness(1.5)' }, { transform: 'rotateX(0)', filter: 'brightness(1)' }],
          { duration: ms * 0.5, delay: ms * 0.5, easing: 'ease-out', fill: 'both' },
        );
      }

      return {
        /** spin: letters to rattle through first. wait: ms before it starts. done: called when it lands. */
        set(ch, state = '', { spin = 0, wait = 0, tick = TICK, done } = {}) {
          said.textContent = ch;
          if (goal[0] === ch && goal[1] === state && !pending && !spin) {
            if (done) done();
            return;
          }
          goal = [ch, state];
          drop(pending);
          let left = calm ? 0 : spin;
          let at = Math.floor(Math.random() * 26);
          const next = () => {
            pending = 0;
            if (left > 0) {
              left -= 1;
              at = (at + 1) % 26;
              turn([ALPHABET[at], ''], tick);
              pending = later(next, tick);
            } else {
              turn(goal, tick * 1.6);
              if (done) done();
            }
          };
          if (wait > 0) pending = later(next, wait);
          else next();
        },
      };
    }

    // ---------------------------------------------------------------- the board
    const cells = rows.map(({ tiles }) => tiles.map(flap));
    const lamps = rows.map(({ el }, r) => {
      const lamp = h('i', { class: 'st-lamp', 'aria-hidden': 'true' });
      el.append(lamp);
      el.prepend(h('b', { class: 'st-no', 'aria-hidden': 'true' }, r + 1));
      return lamp;
    });
    const line = Array.from({ length: STATUS_LEN }, () => h('span', { class: 'st-chip', 'aria-hidden': 'true' }));
    const lineFlaps = line.map(flap);
    const status = h('div', { class: 'st-status', 'aria-hidden': 'true' }, line);
    const housing = h('div', { class: 'st-housing' });
    board.replaceWith(housing);
    housing.append(status, board);

    function say(text) {
      const words = text.toUpperCase().slice(0, STATUS_LEN);
      const pad = Math.floor((STATUS_LEN - words.length) / 2);
      lineFlaps.forEach((f, i) => f.set((words[i - pad] || '').trim(), '', { spin: 2 + (i % 3), wait: i * 16, tick: 48 }));
    }

    // The clock hangs beside the board and tells the real time.
    const ticks = Array.from({ length: 60 }, (_, i) => `<rect x="${i % 5 ? 98.8 : 97.4}" y="9" width="${i % 5 ? 2.4 : 5.2}" height="${i % 5 ? 8 : 21}" transform="rotate(${i * 6} 100 100)"/>`).join('');
    const clock = h('div', { class: 'st-clock', 'aria-hidden': 'true' });
    clock.innerHTML =
      `<span class="st-rod"></span><svg viewBox="0 0 200 200"><defs><radialGradient id="st-face" cx="50%" cy="38%"><stop offset="0" stop-color="#fffdf2"/><stop offset="0.75" stop-color="#fbe9bf"/><stop offset="1" stop-color="#e2b979"/></radialGradient></defs>` +
      `<circle cx="100" cy="100" r="99" fill="#15110d"/><circle cx="100" cy="100" r="96" fill="none" stroke="#b98a45" stroke-width="3"/><circle cx="100" cy="100" r="92" fill="url(#st-face)"/>` +
      `<g fill="#1d1712">${ticks}<g data-hand="h"><rect x="95.5" y="46" width="9" height="66" rx="1.5"/></g><g data-hand="m"><rect x="96.8" y="21" width="6.4" height="92" rx="1.5"/></g></g>` +
      `<g data-hand="s" fill="#c63a22"><rect x="98.9" y="30" width="2.2" height="92"/><circle cx="100" cy="42" r="6.5"/><circle cx="100" cy="100" r="5"/></g></svg>`;
    const hands = Object.fromEntries([...clock.querySelectorAll('[data-hand]')].map((el) => [el.dataset.hand, el]));
    const nextWord = h('p', { class: 'st-next' });
    const right = h('div', { class: 'st-side st-side--right' }, clock, nextWord);

    // An enamel sign on the other side explains the colours.
    const sample = (letter, state, text) => {
      const el = h('span', { class: 'st-sample' });
      flap(el).set(letter, state);
      return h('li', {}, el, h('span', {}, text));
    };
    const sign = h(
      'div',
      { class: 'st-side st-side--left', 'aria-hidden': 'true' },
      h('div', { class: 'st-sign' }, h('strong', {}, 'Reading the board'), h('ul', {}, sample('A', 'correct', 'Right letter, right place'), sample('B', 'present', 'In the word, wrong place'), sample('C', 'absent', 'Not in the word'))),
    );
    screen.append(sign, right);
    page.classList.add('st-page');

    const two = (n) => String(n).padStart(2, '0');
    function tick() {
      const now = new Date();
      const s = now.getSeconds();
      const m = now.getMinutes() + s / 60;
      const spin = (el, deg) => el.setAttribute('transform', `rotate(${deg.toFixed(2)} 100 100)`);
      spin(hands.h, ((now.getHours() % 12) + m / 60) * 30);
      spin(hands.m, m * 6);
      spin(hands.s, s * 6);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const left = Math.max(0, Math.floor((midnight - now) / 1000));
      nextWord.textContent = `Next daily word in ${two(Math.floor(left / 3600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
    }
    tick();
    const clockwork = setInterval(tick, 1000);
    signal.addEventListener('abort', remove);

    // ---------------------------------------------------------------- what the game asks for
    let typed = null; // the flap that a key press has just changed

    function paintRow(r, guess, statuses, animate) {
      rows[r].tiles.forEach((tile, i) => {
        const ch = (guess[i] || '').toUpperCase();
        const state = statuses ? statuses[i] : '';
        tile.className = `wg-tile sf${ch ? ' is-filled' : ''}`;
        if (!statuses) {
          cells[r][i].set(ch, '', { spin: typed && typed.r === r && typed.i === i ? 2 : 0, tick: 44 });
        } else if (animate) {
          // The same beat as the rules expect: one tile every FLIP_MS.
          cells[r][i].set(ch, state, { spin: 4, wait: i * FLIP_MS, done: () => tile.classList.add(`is-${state}`) });
        } else {
          tile.classList.add(`is-${state}`);
          cells[r][i].set(ch, state);
        }
      });
      typed = null;
      light();
    }

    function light() {
      const { game } = G;
      if (!game) return;
      lamps.forEach((lamp, r) => {
        const used = r < game.guesses.length;
        const now = r === game.guesses.length && !game.done;
        lamp.dataset.on = used ? (game.won && r === game.guesses.length - 1 ? 'won' : 'used') : now ? 'now' : 'off';
      });
    }

    function progress() {
      const { game } = G;
      if (game.won) return say(`Solved in ${game.guesses.length}`);
      if (game.done) return say(`It was ${game.answer}`);
      return say(`Guess ${game.guesses.length + 1} of ${TRIES}`);
    }

    function on(name, data) {
      if (name === 'type') typed = data;
      else if (name === 'open') {
        // The whole board clatters round to the new game.
        const { game } = G;
        rows.forEach(({ tiles }, r) =>
          tiles.forEach((tile, i) => {
            const guess = game.guesses[r];
            const ch = guess ? guess[i].toUpperCase() : tile.querySelector('.sf-said').textContent;
            const state = guess ? (tile.className.match(/is-(correct|present|absent)/) || [])[1] || '' : '';
            cells[r][i].set(ch, state, { spin: 2 + ((r * 2 + i * 3) % 4), wait: (r + i) * 34 });
          }),
        );
        say(modeTag.textContent.replace(' · ', '  '));
        light();
        if (!game.done) later(progress, 2600);
      } else if (name === 'scored') {
        light();
        if (!G.game.done) progress();
      } else if (name === 'win') {
        progress();
        // The solved word rattles round once more, and the rows it didn't need wave it off.
        cells[data.r].forEach((cell, i) => cell.set(G.game.answer[i].toUpperCase(), 'correct', { spin: 5, wait: i * 70 }));
        for (let r = data.r + 1; r < TRIES; r++) cells[r].forEach((cell, i) => cell.set('', '', { spin: 7, wait: (r - data.r) * 90 + i * 60 }));
      } else if (name === 'lose') progress();
    }

    function remove() {
      clearInterval(clockwork);
      for (const id of timers) clearTimeout(id);
      timers.clear();
      sign.remove();
      right.remove();
      for (const { el } of rows) for (const extra of el.querySelectorAll('.st-no, .st-lamp')) extra.remove();
      if (housing.isConnected) housing.replaceWith(board);
      page.classList.remove('st-page');
    }

    return { paintRow, on, remove };
  };
})(WorkGames.wordGuess);
