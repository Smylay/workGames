// Games with two looks (kit.looks): the new one is the default, the picker swaps them at once and at any
// time, the choice is remembered, Classic really is Classic, and neither look touches the rules.
//   node dev/tests/t-looks.cjs            all of them
//   node dev/tests/t-looks.cjs snake      one game
const fs = require('fs');
const path = require('path');
const { run, sleep, ROOT } = require('./harness.cjs');

// Every game folder whose game.js asks for two looks is checked, so a new one can't be forgotten.
const only = process.argv[2];
const GAMES = fs
  .readdirSync(path.join(ROOT, 'games'))
  .filter((id) => fs.existsSync(path.join(ROOT, 'games', id, 'game.js')) && fs.readFileSync(path.join(ROOT, 'games', id, 'game.js'), 'utf8').includes('kit.looks('))
  .filter((id) => !only || id === only);

const check = (ok, what) => {
  if (!ok) throw new Error(what);
};

const POLL = { polling: 50, timeout: 15000 }; // by the clock: the frozen page below has no frames

// A clock and dice the test controls, so the same round can be played twice.
const FROZEN = () => {
  let seed = 1;
  let now = 0;
  const queue = [];
  Math.random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  window.requestAnimationFrame = (fn) => queue.push(fn);
  window.cancelAnimationFrame = () => {};
  performance.now = () => now;
  window.__seed = (n) => (seed = n);
  window.__frames = (n) => {
    for (let i = 0; i < n; i++) {
      now += 1000 / 60;
      for (const fn of queue.splice(0)) fn(now);
    }
  };
};

// How to play a set round of each game, and what to compare afterwards. Looks throw their own dice
// for sparks, so the dice are set again before each part of the rules that rolls them. (Paddle Ball is
// not here: its two looks are two games.)
const ROUNDS = {
  snake: {
    async play(page) {
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        __snake.pose({ food: { x: 12, y: 8 } });
        __frames(70);
        __snake.pose({ food: { x: 14, y: 5 } });
      });
      await page.keyboard.press('ArrowUp');
      await page.evaluate(() => __frames(22));
      await page.keyboard.press('ArrowRight');
      await page.evaluate(() => __frames(30));
    },
    state: () => JSON.stringify([__snake.G.snake, __snake.G.score, __snake.G.state, __snake.G.dir, __snake.G.stepTime]),
  },
  'brick-breaker': {
    async play(page) {
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        __frames(3);
        __seed(5);
      });
      await page.keyboard.press('Space');
      await page.evaluate(() => {
        for (let i = 0; i < 400; i++) {
          // Set the dice before every frame: a brick rolls for a capsule as it breaks.
          __seed(700 + i);
          const [ball] = __brickBreaker.balls;
          const at = __brickBreaker.toScreen(ball.x + 30 * Math.sin(i), 560);
          document.querySelector('canvas').dispatchEvent(new PointerEvent('pointermove', { clientX: at.x, clientY: at.y }));
          __frames(1);
        }
      });
    },
    state: () => JSON.stringify([__brickBreaker.balls, __brickBreaker.score, __brickBreaker.lives, __brickBreaker.bricks.length, __brickBreaker.paddleX, __brickBreaker.state]),
  },
  'number-merge': {
    async play(page) {
      await page.evaluate(() => __seed(21));
      await page.keyboard.press('Enter');
      for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowLeft', 'ArrowUp', 'ArrowLeft', 'ArrowUp']) {
        await page.keyboard.press(key);
        await page.evaluate(() => __frames(10));
      }
    },
    state: () => JSON.stringify([[...__numberMerge.G.tiles.values()].map((t) => [t.r, t.c, t.value]), __numberMerge.score]),
  },
  'mine-field': {
    async play(page) {
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        const cell = (i) => document.querySelector(`.mf-cell[data-i="${i}"]`);
        __seed(12);
        cell(40).click();
        const { cells } = __mineField.G;
        cells.forEach((c, i) => c.mine && i % 2 && cell(i).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
        const safe = cells.findIndex((c) => !c.mine && !c.open);
        if (safe >= 0) cell(safe).click();
        __frames(30);
      });
    },
    state: () => JSON.stringify(__mineField.G.cells.map((c) => [c.mine, c.open, c.flag, c.adj].map(Number).join(''))),
  },
  'memory-match': {
    async play(page) {
      await page.evaluate(() => __seed(31));
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        const { deck } = __memoryMatch.G;
        const twin = deck.findIndex((card, i) => i && card.icon === deck[0].icon);
        const other = deck.findIndex((card, i) => i && i !== twin);
        for (const i of [0, twin, other, deck.findIndex((card, k) => k && k !== twin && k !== other && card.icon !== deck[other].icon)]) deck[i].el.click();
        __frames(30);
      });
    },
    state: () => JSON.stringify([__memoryMatch.G.deck.map((card) => [card.icon, card.matched]), __memoryMatch.moves, __memoryMatch.pairs]),
  },
  'sliding-puzzle': {
    async play(page) {
      await page.evaluate(() => __seed(41));
      await page.keyboard.press('Enter');
      for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key);
      await page.evaluate(() => __frames(20));
    },
    state: () => JSON.stringify([__slidingPuzzle.G.tiles, __slidingPuzzle.moves]),
  },
  sudoku: {
    async play(page) {
      await page.evaluate(() => __seed(12));
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sd-cell.is-given');
      await page.evaluate(() => {
        const { G, select, enter, setNoteMode } = __sudoku;
        const open = [...Array(81).keys()].filter((i) => !G.game.puzzle[i]);
        for (const i of open.filter((at) => G.BOX(at) === 0)) { select(i); enter(G.game.solution[i]); }
        select(open[open.length - 1]);
        setNoteMode(true);
        enter(2);
        enter(6);
        setNoteMode(false);
      });
      for (const key of ['ArrowLeft', 'Digit5', 'KeyZ', 'Digit3', 'KeyH', 'ArrowUp', 'Shift+Digit8']) await page.keyboard.press(key);
    },
    state: () => JSON.stringify([{ ...__sudoku.G.game, elapsed: 0 }, __sudoku.selected]),
  },
  'four-in-a-row': {
    async play(page) {
      await page.evaluate(() => __seed(3));
      await page.getByRole('radio', { name: '2 Players' }).click();
      await page.keyboard.press('Enter');
      for (const key of ['4', '4', '3', '5', '2', '3', '6']) {
        await page.keyboard.press(key);
        await sleep(450); // a lantern or a disc comes down by the clock, not by frames
      }
    },
    state: () => JSON.stringify([__fourInARow.G.board, __fourInARow.G.tally, __fourInARow.G.turn]),
  },
  'tic-tac-toe': {
    async play(page) {
      await page.evaluate(() => __seed(9));
      await page.getByRole('radio', { name: '2 Players' }).click();
      await page.keyboard.press('Enter');
      for (const key of ['5', '1', '3', '7', '4', '6', '8', '2']) await page.keyboard.press(key);
      await page.evaluate(() => __frames(10));
    },
    state: () => JSON.stringify([__ticTacToe.G.board, __ticTacToe.G.tally, __ticTacToe.G.turn]),
  },
  'word-scramble': {
    async play(page) {
      await page.evaluate(() => __seed(17));
      await page.getByRole('radio', { name: 'Relaxed' }).click();
      await page.keyboard.press('Enter');
      const type = async (word) => { for (const c of word) await page.keyboard.press(`Key${c.toUpperCase()}`); };
      const words = await page.evaluate(() => {
        const pool = __wordScramble.G.rack.map((t) => t.letter);
        const can = (w) => { const p = pool.slice(); return [...w].every((c) => p.includes(c) && p.splice(p.indexOf(c), 1)); };
        return WorkGames.wordScrambleWords.dictionary.split(' ').filter((w) => w.length >= 3 && can(w)).slice(0, 4);
      });
      for (const word of words) { await type(word); await page.keyboard.press('Enter'); }
      await page.keyboard.press('Space');
      await type(words[0].slice(0, 2));
      await page.keyboard.press('Space');
      for (let i = 0; i < 2; i++) await page.keyboard.press('Backspace'); // Esc would clear the word, not open the menu
    },
    state: () => { const { rack, picked, found, score } = __wordScramble.G; return JSON.stringify([rack, picked, found, score]); },
  },
  chess: {
    async play(page) {
      await page.getByRole('radio', { name: '2 players' }).click();
      await page.keyboard.press('Enter');
      // Both ways of taking, castling, a move taken back, and a pawn that gets to the end.
      const moves = 'e2e4 d7d5 e4e5 f7f5 e5f6 b8c6 f6g7 c8g4 g1f3 d8d6 f1e2 e8c8 e1g1 g4f3 g7h8q f3e2'.split(' ');
      await page.evaluate((list) => { for (const m of list) __chess.play(m); }, moves);
      await page.keyboard.press('KeyU');
      // The queen from h8 to g8, by the arrow keys: they start at the king on c8.
      await page.evaluate(() => __chess.play('f3e4'));
      for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'Enter', 'ArrowLeft', 'Enter']) await page.keyboard.press(key);
      await page.evaluate(() => __frames(10));
    },
    state: () => JSON.stringify([__chess.fen(), __chess.game.sans]),
  },
  'daily-grind': {
    back: 'Keep brewing',
    async play(page) {
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        __seed(3);
        for (let i = 0; i < 60; i++) document.querySelector('.dg-cup').click();
        document.querySelector('.dg-prod').click();
        __frames(120);
        Object.assign(__dailyGrind.s, { cups: 4e5, total: 4e5 });
        __frames(30);
        for (const n of [0, 1, 1, 2, 3, 3, 4]) document.querySelectorAll('.dg-prod')[n].click();
        document.querySelectorAll('.dg-upgrade')[1].click();
        __dailyGrind.spawnGolden();
        __frames(20);
        __dailyGrind.catchGolden();
        __frames(200);
        window.__brewed = [__dailyGrind.s.cups, __dailyGrind.s.total]; // the team goes on brewing behind the menu
      });
    },
    state: () => { const { s, cps, clickValue } = __dailyGrind; return JSON.stringify([__brewed, s.clicks, s.owned, s.upgrades, s.goldenClicks, cps(), clickValue()]); },
  },
  'pip-roll': {
    async play(page) {
      // Level 4 has spikes, a spring and a drop: run, jump, and die at least once.
      await page.evaluate(() => {
        __frames(3);
        __pipRoll.startLevel(3);
      });
      await page.keyboard.down('ArrowRight');
      for (let i = 0; i < 700; i += 35) {
        await page.keyboard.down('Space');
        await page.evaluate(() => __frames(20));
        await page.keyboard.up('Space');
        await page.evaluate(() => __frames(15));
      }
      await page.keyboard.up('ArrowRight');
    },
    state: () => { const { ball, world, state } = __pipRoll; return JSON.stringify([ball.x, ball.y, ball.vx, ball.angle, state, world.t, world.stars.map((s) => s.got), world.checkpoints.map((c) => c.on)]); },
  },
  'space-rocks': {
    async play(page) {
      await page.evaluate(() => __seed(21));
      await page.keyboard.press('Enter');
      const hold = { 0: ['ArrowUp', 'Space'], 60: ['ArrowUp', 'ArrowLeft', 'Space'], 120: ['ArrowRight', 'Space'], 260: ['ArrowUp', 'Space'], 300: ['ArrowLeft', 'Space'] };
      let down = [];
      for (let i = 0; i < 600; i += 20) {
        if (hold[i]) {
          for (const key of down) await page.keyboard.up(key);
          for (const key of (down = hold[i])) await page.keyboard.down(key);
        }
        await page.evaluate(() => __frames(20));
      }
      for (const key of down) await page.keyboard.up(key);
    },
    state: () => { const { ship, rocks, score, lives, wave } = __spaceRocks; return JSON.stringify([ship, rocks.map((r) => [r.x, r.y, r.size, r.rot]), score, lives, wave]); },
  },
  'word-guess': {
    back: 'Keep playing', // what goes back to the round from the menu, if not Resume
    async play(page) {
      await page.evaluate(() => localStorage.setItem('workgames:game:word-guess:practice', JSON.stringify({ answer: 'speed', guesses: [], done: false, won: false })));
      await page.getByRole('button', { name: 'Practice' }).click();
      for (const word of ['erase', 'geese', 'sp']) {
        for (const c of word) await page.keyboard.press(`Key${c.toUpperCase()}`);
        if (word.length === 5) await page.keyboard.press('Enter');
        await sleep(1700); // the row turns over by the clock, not by frames
      }
      await page.keyboard.press('Backspace');
    },
    // The save, what every tile says and what colour it is, and the colours of the keys.
    state: () => {
      const colour = (el) => (el.className.match(/is-(correct|present|absent)/) || [])[1];
      const { guesses, answer, done, won } = JSON.parse(localStorage.getItem('workgames:game:word-guess:practice'));
      const tiles = [...document.querySelectorAll('.wg-tile')].map((t) => `${t.textContent.toLowerCase()}:${colour(t) || '-'}`).join(' ');
      const keys = [...document.querySelectorAll('.wg-key')].map((k) => `${k.textContent}:${colour(k) || '-'}`).join(' ');
      return JSON.stringify([guesses, answer, done, won, tiles, keys]);
    },
  },
};

// Three browsers at a time: one for every game at once would only make them all late.
const queue = [];
const test = (...args) => queue.push(args);

for (const id of GAMES) {
  const theme = (page) => page.evaluate(() => document.querySelector('.player').dataset.theme);
  // Some games pick a saved round up again without showing a menu, so start with none.
  const enter = (page) =>
    page.evaluate((game) => {
      const mine = `workgames:game:${game}:`;
      for (const key of Object.keys(localStorage)) if (key.startsWith(mine) && key !== `${mine}look`) localStorage.removeItem(key);
      location.hash = `/play/${game}`;
    }, id);
  const open = async (page) => {
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    await enter(page);
    await page.waitForSelector('.kit-overlay:not([hidden])');
  };

  test(
    `looks-${id}`,
    async (page, { shot }) => {
      const look = page.getByRole('radiogroup', { name: 'Look' });
      await open(page);
      await sleep(400);
      check((await theme(page)) === `${id}-new`, 'the new look is not the default');
      await shot('new');

      await look.getByRole('radio', { name: 'Classic' }).click();
      await page.waitForFunction((want) => document.querySelector('.player').dataset.theme === want, `${id}-classic`, POLL);
      await sleep(300);
      await shot('classic');

      await open(page);
      check((await theme(page)) === `${id}-classic`, 'the choice of Classic was not remembered');
      check((await look.getByRole('radio', { name: 'Classic' }).getAttribute('aria-checked')) === 'true', 'the picker does not show Classic');

      // There and back in a hurry: the last click wins.
      await page.evaluate(() => {
        const [fresh, classic] = document.querySelectorAll('[aria-label="Look"] button');
        fresh.click();
        classic.click();
        fresh.click();
      });
      await page.waitForFunction((want) => document.querySelector('.player').dataset.theme === want, `${id}-new`, POLL);
      await sleep(300);
      check((await theme(page)) === `${id}-new`, 'three quick clicks ended on the wrong look');

      // Nothing of either look is left behind in the menu.
      await page.evaluate(() => (location.hash = '/'));
      await page.waitForSelector('.hero');
      check((await page.locator('[data-theme]').count()) === 0, 'the look is still on the page after leaving');
      console.log(`${id}: default, switching and remembering all work`);
    },
    { query: '?debug' },
  );

  const round = ROUNDS[id];
  if (!round) continue;
  test(
    `looks-${id}-rules`,
    async (page) => {
      const played = {};
      for (const want of ['new', 'classic']) {
        await page.evaluate(([game, value]) => localStorage.setItem(`workgames:game:${game}:look`, JSON.stringify(value)), [id, want]);
        await page.addInitScript(FROZEN);
        await page.evaluate(() => (location.hash = '/'));
        await page.reload();
        await page.waitForFunction(() => document.querySelector('.hero'), null, POLL);
        await enter(page);
        await page.waitForSelector('.kit-overlay:not([hidden])');
        await sleep(200);
        await page.evaluate(() => __seed(99));
        await round.play(page);
        played[want] = await page.evaluate(round.state);

        // Swap looks in the middle of the round: the round goes on as it was.
        await page.keyboard.press('Escape');
        const other = want === 'new' ? 'classic' : 'new';
        await page.getByRole('radiogroup', { name: 'Look' }).getByRole('radio').nth(other === 'new' ? 0 : 1).click();
        await page.waitForFunction((t) => document.querySelector('.player').dataset.theme === t, `${id}-${other}`, POLL);
        await page.evaluate(() => __frames(5));
        await page.getByRole('button', { name: round.back || 'Resume' }).click();
        check((await page.evaluate(round.state)) === played[want], `switching from ${want} changed the round`);
      }
      check(played.new === played.classic, `the looks played differently:\n  new     ${played.new}\n  classic ${played.classic}`);
      console.log(`${id}: the same round in both looks, ${played.new.length} characters of state`);
    },
    { query: '?debug' },
  );
}
for (let i = 0; i < 3; i++) (async () => {
  while (queue.length) await run(...queue.shift());
})();
if (!GAMES.length) {
  console.log('no game has two looks');
  process.exitCode = 1;
}
