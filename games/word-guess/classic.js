// Word Guess, Classic look: how the game looked before Departures. Kept as it was; see station.js for
// the look that is worked on. Uses the page through G and changes nothing in the game.
WorkGames.wordGuess = WorkGames.wordGuess || {};
WorkGames.wordGuess.classic = function classic(G) {
  'use strict';
  const { rows, FLIP_MS } = G;

  function paintRow(r, guess, statuses, animate) {
    rows[r].tiles.forEach((tile, i) => {
      tile.textContent = guess[i] || '';
      tile.className = 'wg-tile' + (guess[i] ? ' is-filled' : '');
      if (statuses) {
        if (animate) {
          tile.style.animationDelay = `${i * FLIP_MS}ms`;
          tile.classList.add('is-flipping');
          setTimeout(() => live && tile.classList.add(`is-${statuses[i]}`), i * FLIP_MS + FLIP_MS / 2);
        } else tile.classList.add(`is-${statuses[i]}`);
      }
    });
  }

  let live = true; // false once the player has switched to the other look

  function on(name, data) {
    if (name !== 'type') return;
    const tile = rows[data.r].tiles[data.i];
    tile.classList.remove('is-pop');
    void tile.offsetWidth;
    tile.classList.add('is-pop');
  }

  return {
    paintRow,
    on,
    remove() {
      live = false;
    },
  };
};
