// Tic-Tac-Toe, Stitchwork look: the gold thread sewn through the winning three, one stitch at a time. The
// hoop, the crosses and the buttons are styled by stitchwork.css. It changes nothing in the game.
WorkGames.ticTacToe = WorkGames.ticTacToe || {};
(function (T) {
  'use strict';
  const at = (name) => `games/tic-tac-toe/${name}.webp`;
  const STITCHES = 11;
  let ready = null;

  /** The hoop, the marks, the table and the lettering, before the board is first shown. */
  T.loadStitchwork = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ hoop: at('hoop'), x: at('x'), o: at('o'), table: at('table'), felt: at('felt') }),
      document.fonts.load('700 20px "Stitchwork"').catch(() => {}),
    ]);
    return ready;
  };

  T.stitchwork = function stitchwork(G) {
    const { h } = WorkGames;
    let seam = null;

    /** Sew from the middle of the first square to the middle of the last, and a little past both. */
    function sew([a, , c]) {
      const from = [(a % 3) + 0.5, Math.floor(a / 3) + 0.5];
      const to = [(c % 3) + 0.5, Math.floor(c / 3) + 0.5];
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const long = Math.hypot(dx, dy);
      const over = 0.40;
      const step = (long + over * 2) / STITCHES;
      seam = h('div', { class: 'sw-seam', 'aria-hidden': 'true' });
      seam.style.setProperty('--angle', `${Math.atan2(dy, dx)}rad`);
      for (let i = 0; i < STITCHES; i++) {
        const t = (-over + (i + 0.5) * step) / long;
        const stitch = h('span', { class: 'sw-stitch' });
        stitch.style.setProperty('--x', from[0] + dx * t);
        stitch.style.setProperty('--y', from[1] + dy * t);
        stitch.style.setProperty('--long', step * 0.74);
        stitch.style.setProperty('--i', i);
        seam.append(stitch);
      }
      G.boardEl.append(seam);
    }

    function unpick() {
      if (seam) seam.remove();
      seam = null;
    }

    return {
      on(name, data) {
        unpick();
        if (name === 'win') sew(data);
      },
      remove: unpick,
    };
  };
})(WorkGames.ticTacToe);
