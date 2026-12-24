// Paddle Ball: two games behind one door, picked with Look in the menus. Centre Court is tennis, played
// on a 1970s poster; Classic is the table-top game it grew out of.
//
//   Centre Court   tennis.js (rules), centre.js (controls and menus), court.js and court.css (drawing)
//   Classic        pong.js (rules, controls and menus), classic.js (drawing)
WorkGames.registerGame('paddle-ball', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const DIR = 'games/paddle-ball/';
    let inner = null; // ends the game on screen when the other one is picked

    const looks = await kit.looks(root, { signal, storage }, {
      theme: 'paddle-ball',
      name: 'Centre Court',
      load: () =>
        Promise.all([kit.css(`${DIR}court.css`), ...['tennis', 'court', 'centre'].map((name) => kit.script(`${DIR}${name}.js`))]).then(() => WorkGames.paddleBall.loadCourt()),
      loadClassic: () => Promise.all(['pong', 'classic'].map((name) => kit.script(`${DIR}${name}.js`))),
      onSwitch: open,
    });
    if (signal.aborted) return null;

    function open() {
      if (inner) inner.abort();
      inner = new AbortController();
      root.replaceChildren();
      const play = looks.id === 'new' ? WorkGames.paddleBall.centre : WorkGames.paddleBall.pong;
      const game = play(root, { signal: inner.signal, storage, exit, looks });
      if (/[?&]debug\b/.test(location.search)) window.__paddleBall = Object.assign(game, { looks });
    }
    open();

    return () => {
      inner.abort();
      delete window.__paddleBall;
    };
  },
});
