// Paddle Ball, Centre Court: the controls and menus of the tennis game. tennis.js has the rules, and
// court.js draws it.
WorkGames.paddleBall = WorkGames.paddleBall || {};
WorkGames.paddleBall.centre = function centre(root, { signal, storage, exit, looks }) {
  const kit = WorkGames.kit;
  const { tennis, court } = WorkGames.paddleBall;
  const { W, H, LEVELS, LENGTHS } = tennis;

  let prefs = { mode: 'cpu', level: 'normal', length: 'short', ...storage.get('tennis', {}) };
  if (!LENGTHS[prefs.length]) prefs.length = 'short';
  let state = 'menu'; // menu | play | paused | over
  let match = tennis({ length: prefs.length }); // an empty court behind the first menu
  let mouse = null; // { x, y, hard, soft }: where the pointer is on the court, until a key is used
  let calls = []; // what the umpire has still to say: { text, small, wait, time }

  const view = kit.viewport(root, signal, { width: W, height: H, background: '#26140f' });
  const overlay = kit.overlay(root);
  const names = () => (prefs.mode === 'cpu' ? ['You', 'Computer'] : ['Left', 'Right']);

  // ---------------------------------------------------------------- controls
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const keys = kit.keyboard(signal, (event) => {
    if (event.code === 'Escape' || event.code === 'KeyP') {
      if (state === 'play') pause();
      else if (state === 'paused') resume();
    } else if (MOVE.includes(event.code)) mouse = null;
  });
  kit.onHide(signal, () => state === 'play' && pause());

  const point = (event) => {
    if (prefs.mode !== 'cpu') return;
    const { x, y } = view.toWorld(event.clientX, event.clientY);
    mouse = { hard: false, soft: false, ...mouse, x, y };
    return mouse;
  };
  view.canvas.style.touchAction = 'none';
  view.canvas.addEventListener('pointermove', point, { signal });
  view.canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!point(event)) return;
      // A finger on the screen moves the player, so it only counts as a swing for the serve.
      if (event.pointerType !== 'mouse') mouse.hard = match.server === 0 && (match.phase === 'ready' || match.phase === 'toss');
      else if (event.button === 2) mouse.soft = true;
      else mouse.hard = true;
    },
    { signal },
  );
  window.addEventListener('pointerup', () => mouse && Object.assign(mouse, { hard: false, soft: false }), { signal });
  view.canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });

  const axis = (less, more) => (keys.isDown(...more) ? 1 : 0) - (keys.isDown(...less) ? 1 : 0);
  function acts() {
    if (prefs.mode === '2p') {
      return [
        { x: axis(['KeyA'], ['KeyD']), y: axis(['KeyW'], ['KeyS']), hard: keys.isDown('KeyF', 'Space'), soft: keys.isDown('KeyG') },
        { x: axis(['ArrowLeft'], ['ArrowRight']), y: axis(['ArrowUp'], ['ArrowDown']), hard: keys.isDown('KeyL', 'Enter', 'NumpadEnter'), soft: keys.isDown('KeyK') },
      ];
    }
    const act = {
      x: axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']),
      y: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
      hard: keys.isDown('Space', 'KeyF', 'Enter', 'NumpadEnter'),
      soft: keys.isDown('KeyE', 'KeyG'),
    };
    if (mouse) {
      act.to = { x: mouse.x, y: mouse.y };
      act.aim = Math.max(-1, Math.min(1, (mouse.y - (match.phase === 'toss' ? H / 2 : match.players[0].y)) / (match.phase === 'toss' ? 170 : 60)));
      act.hard = act.hard || mouse.hard;
      act.soft = act.soft || mouse.soft;
    }
    return [act, {}];
  }

  // ---------------------------------------------------------------- the umpire
  /** Queue a call. small: a second, smaller line. wait: seconds after the call before it. */
  const say = (text, time = 1, small = '') => calls.push({ text, small, time, age: 0 });

  const WHY = { out: 'Out!', net: 'Net', ace: 'Ace!', winner: '', 'double fault': 'Double fault' };
  function heard(name, data) {
    if (art) art.on(name, data);
    if (name === 'fault') {
      calls = [];
      say(data.why, 0.7);
      say('Second serve', 0.8);
    } else if (name === 'let') {
      calls = [];
      say('Let', 0.8, 'Serve again');
    } else if (name === 'point') {
      calls = [];
      if (WHY[data.why]) say(WHY[data.why], 0.75);
      else if (match.rally >= 12) say(`${match.rally} shots!`, 0.75);
      if (data.over) return;
      if (data.game) say(prefs.mode === 'cpu' && data.winner === 0 ? 'Your game!' : `Game, ${names()[data.winner]}`, 1.4, match.tiebreak ? 'Tiebreak' : `Games ${match.games.join(' – ')}`);
      else say(match.call(names()), 1.1);
    } else if (name === 'over') setTimeout(() => !signal.aborted && match.winner !== null && state === 'play' && finish(data.winner), 1100);
  }

  // ---------------------------------------------------------------- game flow
  function start(options) {
    if (options) {
      prefs = { ...prefs, ...options };
      storage.set('tennis', prefs);
    }
    calls = [];
    mouse = null;
    overlay.hide();
    match = tennis({ length: prefs.length, cpu: prefs.mode === 'cpu' ? prefs.level : null, server: Math.random() < 0.5 ? 0 : 1, on: heard });
    state = 'play';
    art.on('start');
    say(prefs.length === 'tiebreak' ? 'Tiebreak' : 'Play', 1.1, `${names()[match.server]} to serve`);
  }

  function finish(winner) {
    state = 'over';
    const cpu = prefs.mode === 'cpu';
    let kicker = `${names()[winner]} wins`;
    if (cpu) kicker = winner === 0 ? 'Game, set and match!' : 'The computer wins';
    const key = `tennis:wins:${prefs.level}`;
    if (cpu && winner === 0) storage.set(key, storage.get(key, 0) + 1);
    const breaker = match.tiebreak ? match.points : null;
    overlay.show({
      kicker,
      title: prefs.length === 'tiebreak' ? match.points.join(' – ') : match.games.join(' – '),
      text: breaker && prefs.length !== 'tiebreak' ? `Tiebreak ${breaker.join(' – ')}` : undefined,
      stats: [['Aces', match.aces[0]], ['Longest rally', match.longest], ...(cpu ? [[`Wins vs ${LEVELS[prefs.level].label}`, storage.get(key, 0)]] : [])],
      options: options(),
      buttons: [
        { label: 'Play again', primary: true, onClick: start },
        { label: 'Menu', onClick: exit },
      ],
    });
  }

  function pause() {
    state = 'paused';
    overlay.show({
      title: 'Paused',
      text: help(),
      stats: [['Games', match.games.join(' – ')], ['Points', match.board().map((p) => p || '–').join(' – ')]],
      buttons: [
        { label: 'Resume', primary: true, onClick: resume },
        { label: 'Restart', onClick: () => start() },
        { label: 'Menu', onClick: exit },
      ],
    });
  }

  function resume() {
    state = 'play';
    overlay.hide();
  }

  const help = () =>
    prefs.mode === 'cpu'
      ? 'Run with WASD, the arrows or the mouse; you swing by yourself. Hold Space or click to hit hard, E or right-click for a lob or a drop shot.'
      : 'Left: W A S D to run, F to hit hard, G for a lob or a drop shot. Right: the arrows, L and K.';

  const options = () => [
    { id: 'mode', label: 'Opponent', value: prefs.mode, choices: [{ value: 'cpu', label: 'Computer' }, { value: '2p', label: '2 Players' }] },
    { id: 'level', label: 'Computer', value: prefs.level, choices: Object.entries(LEVELS).map(([value, l]) => ({ value, label: l.label })) },
    { id: 'length', label: 'Match', value: prefs.length, choices: Object.entries(LENGTHS).map(([value, l]) => ({ value, label: l.label })) },
    looks.option(),
  ];

  // What the drawing may read. It never changes the game.
  const G = {
    kit, view, W, H,
    get match() { return match; },
    get prefs() { return prefs; },
    get state() { return state; },
    get names() { return names(); },
    get call() { return calls[0] || null; },
    get human() { return state === 'play' && (prefs.mode === '2p' || match.server === 0); },
  };
  const art = court(G);
  view.setMargin(art.margin);

  kit.loop(signal, (dt) => {
    if (state === 'play') {
      if (calls.length && (calls[0].age += dt) > calls[0].time) calls.shift();
      match.step(dt, acts());
    }
    art.draw(state === 'paused' ? 0 : dt);
  }).start();

  overlay.show({
    title: 'Paddle Ball',
    text: help(),
    options: options(),
    buttons: [
      { label: 'Play', primary: true, onClick: start },
      { label: 'Menu', onClick: exit },
    ],
  });

  return { G, art, start, get state() { return state; }, get match() { return match; } };
};
