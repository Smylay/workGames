// Sudoku, Ink look: how the brush writes a digit, the circle painted round a finished box, and the seal
// stamped on a solved page. The page is styled by ink.css. It reads the game through G and changes nothing in it.
WorkGames.sudoku = WorkGames.sudoku || {};
(function (S) {
  'use strict';
  const at = (name) => `games/sudoku/${name}.webp`;
  let ready = null;

  /** The page, the landscape and the lettering, before the grid is first shown. */
  S.loadInk = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ grid: at('grid'), page: at('page'), ring: at('ring'), seal: at('seal'), scroll: at('scroll') }),
      document.fonts.load('20px "Ink"').catch(() => {}),
    ]);
    return ready;
  };

  S.ink = function ink(G) {
    const { h } = WorkGames;
    const { grid, cellEls } = G;
    const rings = Array.from({ length: 9 }, (_, box) => {
      const el = h('span', { class: 'ik-ring' });
      el.style.setProperty('--x', box % 3);
      el.style.setProperty('--y', Math.floor(box / 3));
      el.style.setProperty('--turn', `${box * 77}deg`);
      return el;
    });
    const seal = h('span', { class: 'ik-seal' });
    const layer = h('div', { class: 'ik-layer', 'aria-hidden': 'true' }, rings, seal);
    grid.append(layer);
    const drying = new Map(); // cell → the timer that ends its fresh stroke

    /** A box is finished once its nine digits are right, and its circle goes if one is taken away. */
    function circles() {
      const { game } = G;
      const right = Array(9).fill(true);
      game.values.forEach((v, i) => {
        if (v !== game.solution[i]) right[G.BOX(i)] = false;
      });
      rings.forEach((el, box) => el.classList.toggle('is-on', right[box]));
    }

    function stroke(i) {
      const el = cellEls[i];
      clearTimeout(drying.get(i));
      el.classList.remove('is-fresh');
      void el.offsetWidth;
      el.classList.add('is-fresh');
      drying.set(i, setTimeout(() => el.classList.remove('is-fresh'), 700));
    }

    return {
      on(name, data) {
        if (name === 'render') circles();
        else if (name === 'write') stroke(data);
        else if (name === 'solved') seal.textContent = data;
      },
      remove() {
        layer.remove();
        for (const [i, timer] of drying) {
          clearTimeout(timer);
          cellEls[i].classList.remove('is-fresh');
        }
      },
    };
  };
})(WorkGames.sudoku);
