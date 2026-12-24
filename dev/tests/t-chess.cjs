// Chess in the page: a game against the computer with the mouse, dragging and the keyboard, taking back, hints,
// promotion, the clock, saving, the review, the puzzles, giving up on 3D, and a phone. The rules and the engine
// have their own test, t-chess-rules.cjs.
const { run, sleep } = require('./harness.cjs');

const check = (ok, what) => {
  if (!ok) throw new Error(what);
};
const open = async (page) => {
  await page.evaluate(() => (location.hash = '/play/chess'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  // Draw few dots: these machines have no graphics card.
  await page.evaluate(() => __chess.art.fix && __chess.art.fix(4));
};
const sans = (page) => page.evaluate(() => __chess.game.sans.join(' '));
const at = (page, square) =>
  page.evaluate((s) => {
    const o = __chess.art.centre(__chess.R.square(s));
    return [o.x, o.y];
  }, square);
const click = async (page, square) => page.mouse.click(...(await at(page, square)));
const reply = (page, n) => page.waitForFunction((want) => __chess.game.moves.length === want, n, { timeout: 15000 });
const from = (page, start, more = {}) => page.evaluate(([fen, o]) => __chess.begin({ mode: '2p', level: 'easy', me: null, start: fen, moves: [], sans: [], minutes: 0, clocks: [0, 0], times: [], hints: 0, over: null, ...o }), [start, more]);
const press = (page, name) => page.locator('.kit-overlay').getByRole('button', { name, exact: true }).click();

async function game(page, { shot }) {
  await open(page);
  await page.getByRole('radio', { name: 'White' }).click();
  await press(page, 'Play');

  // By clicking, by dragging, and with the keyboard.
  await click(page, 'e2');
  await sleep(150);
  await click(page, 'e4');
  await reply(page, 2);
  await sleep(500);
  await page.mouse.move(...(await at(page, 'g1')));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 'g2')));
  await page.mouse.move(...(await at(page, 'f3')));
  await sleep(150);
  await shot('drag');
  await page.mouse.up();
  await reply(page, 4);
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'Enter', 'ArrowUp', 'Enter']) await page.keyboard.press(key); // the first shows the cursor, on e1; then g2, and g3
  await reply(page, 6);
  const played = (await sans(page)).split(' ');
  check(played[0] === 'e4' && played[2] === 'Nf3' && played[4] === 'g3', `the moves were not what was asked for: ${played}`);

  // A move that isn't allowed does nothing.
  await click(page, 'a1');
  await click(page, 'a5');
  check((await sans(page)).split(' ').length === 6, 'a rook went through a pawn');

  await page.keyboard.press('KeyU');
  await sleep(200);
  check((await sans(page)).split(' ').length === 4, 'taking back should undo both moves');
  await page.getByRole('button', { name: 'Hint' }).click();
  await page.waitForFunction(() => !__chess.thinker.busy);
  await sleep(300);
  await shot('hint');

  // Leaving and coming back: the game is waiting.
  const fen = await page.evaluate(() => __chess.fen());
  await page.evaluate(() => (location.hash = '/'));
  await page.waitForSelector('.hero');
  check(await page.evaluate(() => !window.__chess && !document.querySelector('canvas.fe-canvas')), 'the game left something behind');
  await open(page);
  await press(page, 'Continue');
  check((await page.evaluate(() => __chess.fen())) === fen, 'the saved game is not the one that was left');

  // Black against the computer: the board is turned and White begins.
  await page.keyboard.press('Escape');
  await press(page, 'Main menu');
  await page.getByRole('radio', { name: 'Black' }).click();
  await press(page, 'New game');
  await reply(page, 1);
  const [low, high] = [await at(page, 'e7'), await at(page, 'e2')];
  check(low[1] > high[1], 'Black should be at the bottom');
  await page.keyboard.press('Escape');
  await press(page, 'Resign');
  await page.waitForSelector('.kit-title:has-text("You lose")');
  console.log('a game against the computer: played, taken back, hinted, saved, resumed, resigned');
}

async function clocks(page, { shot }) {
  await open(page);
  // A pawn that gets to the end: a knight, by choice.
  await from(page, '8/P1k5/8/8/8/8/8/4K3 w - - 0 1');
  await sleep(200);
  await click(page, 'a7');
  await click(page, 'a8');
  await page.waitForSelector('.ch-chooser:not([hidden])');
  await sleep(200);
  await shot('promotion');
  await page.keyboard.press('Escape');
  check((await sans(page)) === '', 'Escape should call the move off');
  await click(page, 'a7');
  await click(page, 'a8');
  await page.locator('.ch-chooser').getByRole('button', { name: 'knight' }).click();
  check((await sans(page)) === 'a8=N+', `the pawn became ${await sans(page)}`);

  // Out of time loses, unless the other side has nothing to mate with.
  for (const [fen, title] of [['4k3/7p/8/8/8/8/P7/4K3 w - - 0 1', 'Black wins|Ember wins'], ['4k3/8/8/8/8/8/P7/4K3 b - - 0 1', 'White wins|Frost wins'], ['4k3/8/8/8/8/8/P7/4K3 w - - 0 1', 'Draw']]) {
    await from(page, fen, { minutes: 3, clocks: [60000, 60000] });
    await page.evaluate(() => {
      __chess.play(__chess.R.text(__chess.R.moves(__chess.R.position(__chess.fen()))[0]));
      __chess.play(__chess.R.text(__chess.R.moves(__chess.R.position(__chess.fen()))[0]));
      __chess.game.clocks[__chess.R.position(__chess.fen()).side >> 3] = 300;
    });
    await page.waitForSelector('.kit-overlay:not([hidden])');
    const got = await page.textContent('.kit-title');
    check(new RegExp(title).test(got), `${fen}: ${got} instead of ${title}`);
  }

  // Scholar's mate, then the review finds what went wrong.
  await from(page, await page.evaluate(() => __chess.R.START));
  await page.evaluate(() => { for (const m of ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']) __chess.play(m); });
  await sleep(900);
  await shot('mate');
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await press(page, 'Review');
  await page.waitForFunction(() => __chess.review && __chess.review.done, null, { timeout: 30000 });
  check(await page.evaluate(() => __chess.review.marks[5] && __chess.review.marks[5].id === 'blunder'), 'letting the queen mate on f7 is not marked as a blunder');
  await page.keyboard.press('End');
  check((await page.evaluate(() => __chess.shown)) === 7, 'End should show the last move');
  await page.keyboard.press('Home');
  while (await page.getByRole('button', { name: 'Next mistake' }).isEnabled()) await page.getByRole('button', { name: 'Next mistake' }).click();
  await sleep(500);
  await shot('review');
  // The same from the menu, later: the last move is a mate, and shown as one.
  await page.keyboard.press('Escape');
  await press(page, 'Review last game');
  await page.keyboard.press('End');
  check((await page.evaluate(() => __chess.R.fen(__chess.G.position))).startsWith('r1bqkb1r/pppp1Qpp/'), 'the review from the menu has the wrong last position');
  await page.keyboard.press('Home');
  await page.waitForFunction(() => __chess.review.done, null, { timeout: 30000 });
  while (await page.getByRole('button', { name: 'Next mistake' }).isEnabled()) await page.getByRole('button', { name: 'Next mistake' }).click();
  check(/^Blunder\. Better was /.test(await page.textContent('.ch-status')), `the last mistake reads: ${await page.textContent('.ch-status')}`);
  console.log('promotion, the clock, mate and the review');
}

async function puzzles(page, { shot }) {
  await open(page);
  await press(page, 'Puzzles');
  await sleep(200);
  await shot('list');
  await page.getByRole('button', { name: 'Mate in 2, puzzle 1', exact: true }).click();
  // A wrong move is taken back.
  await page.evaluate(async () => {
    const { R, game, play, thinker } = __chess;
    const { move } = await thinker.ask({ do: 'first', left: 2, start: game.start, moves: [] });
    play(R.text(R.moves(R.position(game.start)).find((m) => m !== move && !R.promotion(m))));
  });
  await page.waitForFunction(() => __chess.game.moves.length === 0, null, { timeout: 8000 });
  for (const left of [2, 1]) {
    await page.evaluate(async (n) => {
      const { R, game, play, thinker } = __chess;
      const { move } = await thinker.ask({ do: 'first', left: n, start: game.start, moves: game.moves });
      play(R.text(move));
    }, left);
    await page.waitForFunction((n) => __chess.game.solved || (__chess.game.left === n - 1 && !__chess.game.waiting && __chess.game.moves.length === 2), left, { timeout: 8000 });
  }
  check(await page.evaluate(() => __chess.game.solved), 'the puzzle is not solved');
  await sleep(600);
  await shot('solved');
  await page.keyboard.press('Escape');
  check(/1 of/.test(await page.textContent('.ch-puzzles:nth-child(2) small')), 'the solved puzzle is not counted');
  console.log('a puzzle: a wrong move, then the right ones');
}

async function slow(page, { shot }) {
  await open(page);
  await from(page, await page.evaluate(() => __chess.R.START));
  await page.evaluate(() => __chess.play('d2d4'));
  await page.evaluate(() => __chess.giveUp());
  await page.waitForFunction(() => document.querySelector('.player').dataset.theme === 'chess-classic');
  check((await page.locator('.cc-man:not(.is-gone)').count()) === 32 && (await sans(page)) === 'd4', 'the game changed on the way to the Classic board');
  await sleep(300);
  await shot('classic');
  await click(page, 'd7');
  await click(page, 'd5');
  check((await sans(page)) === 'd4 d5', 'the Classic board does not take moves');
  // Whoever goes back to 3D is left alone.
  await page.evaluate(() => __chess.looks.set('new'));
  await page.waitForFunction(() => document.querySelector('.player').dataset.theme === 'chess-new');
  await page.evaluate(() => __chess.giveUp());
  await sleep(200);
  check(await page.evaluate(() => document.querySelector('.player').dataset.theme === 'chess-new'), '3D was taken away twice');
  console.log('a slow PC gets the Classic board, once');
}

async function flat(page) {
  // The kit says on the console that the look did not load. That is the point here, so let it pass.
  await page.evaluate(() => {
    const log = console.error;
    console.error = (...words) => /did not load/.test(words[0]) || log(...words);
  });
  await page.evaluate(() => (location.hash = '/play/chess'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  check(await page.evaluate(() => document.querySelector('.player').dataset.theme === 'chess-classic'), 'without WebGL there should be the Classic board');
  await press(page, 'Play');
  await click(page, 'e2');
  await click(page, 'e4');
  await reply(page, 2);
  console.log('without WebGL: Classic, and it plays');
}

async function phone(page, { shot }) {
  await open(page);
  await shot('menu');
  await from(page, await page.evaluate(() => __chess.R.START), { minutes: 5, clocks: [300000, 300000] });
  await sleep(200);
  for (const s of ['e2', 'e4', 'e7', 'e5']) {
    await page.touchscreen.tap(...(await at(page, s)));
    await sleep(350);
  }
  check((await sans(page)) === 'e4 e5', `tapping played ${await sans(page)}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('.ch-tool, .ch-player')].every((el) => { const b = el.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }));
  check(wide, 'something is off the screen on a phone');
  await shot('play');
  console.log('a phone: tapped two moves, everything on the screen');
}

(async () => {
  await Promise.all([run('chess-game', game, { query: '?debug' }), run('chess-clocks', clocks, { query: '?debug' })]);
  await Promise.all([run('chess-puzzles', puzzles, { query: '?debug' }), run('chess-slow', slow, { query: '?debug', viewport: { width: 1366, height: 700 } }), run('chess-phone', phone, { query: '?debug', device: 'iPhone 13' }), run('chess-flat', flat, { query: '?debug', args: ['--disable-gpu', '--disable-software-rasterizer', '--disable-webgl', '--disable-webgl2'] })]);
})();
