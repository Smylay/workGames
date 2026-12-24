// Word Scramble, Soup of the Day look: where the seven pasta letters float in the bowl, how a stir of the
// spoon moves them, and the steam. The bowl, the plate and the order pad are styled by soup.css. It reads
// the game through G and changes nothing in it.
WorkGames.wordScramble = WorkGames.wordScramble || {};
(function (S) {
  'use strict';
  const at = (name) => `games/word-scramble/${name}.webp`;
  // Where the letters float: from the middle of the bowl, in bowl widths, and how far each has turned.
  const SPOTS = [
    [-0.215, -0.125, -11], [0.005, -0.235, 7], [0.220, -0.115, 13], [0.012, -0.004, -5],
    [-0.215, 0.115, 9], [0.000, 0.232, -9], [0.222, 0.120, -13],
  ];
  let ready = null;

  /** The bowl, the pasta, the counter and the lettering, before the first bowl is served. */
  S.loadSoup = () => {
    ready = ready || Promise.all([
      WorkGames.kit.images({ bowl: at('bowl'), letters: at('letters'), counter: at('counter') }),
      document.fonts.load('20px "Diner"').catch(() => {}),
      document.fonts.load('20px "Waiter"').catch(() => {}),
    ]);
    return ready;
  };

  S.soup = function soup(G) {
    const { h } = WorkGames;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const steam = h('div', { class: 'so-steam-box', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    G.rackEl.after(steam);
    let places = new Map(); // tile → the spot it floated in when the bowl was last drawn
    let length = 0; // of the word on the plate, to know which letter has just landed

    /** The picture of a letter: its column and row on the sheet. */
    function pasta(el, letter) {
      const n = letter.charCodeAt(0) - 97;
      el.style.setProperty('--c', n % 7);
      el.style.setProperty('--r', Math.floor(n / 7));
    }

    function float() {
      const now = performance.now() / 1000;
      const next = new Map();
      [...G.rackEl.children].forEach((el, i) => {
        const tile = G.rack[i];
        const [x, y, turn] = SPOTS[i];
        pasta(el, tile.letter);
        el.style.setProperty('--x', x);
        el.style.setProperty('--y', y);
        el.style.setProperty('--turn', `${turn}deg`);
        el.style.setProperty('--clock', `${-(now + i * 1.7)}s`); // they are all made anew each time, and must not jump
        next.set(tile, i);
        const was = places.get(tile);
        if (was === undefined || was === i || calm) return;
        // Stirred: round the bowl to the new spot, not straight through the middle.
        const from = SPOTS[was];
        const size = G.rackEl.clientWidth;
        const a = [(from[0] - x) * size, (from[1] - y) * size];
        const swing = [((from[0] + x) / 2 * 1.5 - x) * size - y * size * 0.25, ((from[1] + y) / 2 * 1.5 - y) * size + x * size * 0.25];
        el.animate(
          [{ transform: `translate(${a[0]}px, ${a[1]}px) rotate(-160deg)` }, { transform: `translate(${swing[0]}px, ${swing[1]}px) rotate(-60deg)`, offset: 0.5 }, { transform: 'none' }],
          { duration: 520, easing: 'cubic-bezier(0.3, 0.1, 0.3, 1)' },
        );
      });
      places = next;
    }

    function serve() {
      const letters = [...G.currentEl.querySelectorAll('.ws-letter')];
      letters.forEach((el, i) => {
        pasta(el, G.rack[G.picked[i]].letter);
        el.style.setProperty('--tilt', `${[-4, 3, -2, 5, -3, 2, -5][i]}deg`);
        el.classList.toggle('is-new', i === letters.length - 1 && letters.length > length);
      });
      length = letters.length;
    }

    return {
      on(name, data) {
        if (name === 'rack') float();
        else if (name === 'word') serve();
        else if (name === 'found') {
          for (const li of G.foundEl.querySelectorAll('li')) li.classList.toggle('is-new', li.textContent === data);
        }
      },
      remove() {
        steam.remove();
        for (const el of [...G.rackEl.children, ...G.currentEl.children]) el.removeAttribute('style');
      },
    };
  };
})(WorkGames.wordScramble);
