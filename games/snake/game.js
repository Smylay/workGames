// Snake: eat, grow, don't hit yourself (or the walls, if they're on).
//
// This file is the rules, the controls and the menus. The drawing is in jade.js (the main look) and
// classic.js (how the game looked before that), and Look in the menus swaps one for the other.
WorkGames.registerGame('snake', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;

    const COLS = 28;
    const ROWS = 16;
    const CELL = 30;
    const W = COLS * CELL;
    const H = ROWS * CELL;
    const STEP = { slow: 0.15, normal: 0.11, fast: 0.075 }; // seconds per move
    const SPEED_UP = 0.985; // each meal makes the snake this much faster...
    const MAX_SPEED_UP = 0.6; // ...down to this fraction of the starting step time
    const DIRS = {
      ArrowUp: [0, -1], KeyW: [0, -1],
      ArrowDown: [0, 1], KeyS: [0, 1],
      ArrowLeft: [-1, 0], KeyA: [-1, 0],
      ArrowRight: [1, 0], KeyD: [1, 0],
    };

    let art = null; // the look that is drawing
    const looks = await kit.looks(root, { signal, storage }, {
      theme: 'snake',
      name: 'Jade Temple',
      load: () =>
        Promise.all([kit.css('games/snake/jade.css'), kit.script('games/snake/jade.js')]).then(() => WorkGames.snake.loadJade()),
      loadClassic: () => kit.script('games/snake/classic.js'),
      onSwitch: wear,
    });
    if (signal.aborted) return null;

    const view = kit.viewport(root, signal, { width: W, height: H });
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score' },
      { id: 'best', label: 'Best' },
    ]);
    const overlay = kit.overlay(root);

    let prefs = { speed: 'normal', walls: 'on', ...storage.get('prefs', {}) };
    let state = 'menu'; // menu | playing | paused | dying | over
    let snake = [];
    let previousTail = null;
    let dir = [1, 0];
    let queue = [];
    let food = null;
    let score = 0;
    let stepTime = STEP.normal;
    let acc = 0;
    let delay = 0;
    let dyingFor = 0;
    let time = 0;

    const bestKey = () => `best:${prefs.speed}:${prefs.walls}`;

    kit.keyboard(signal, (event) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (state === 'playing') pause();
        else if (state === 'paused') resume();
        return;
      }
      const next = DIRS[event.code];
      if (next && state === 'playing') turn(next);
    });
    kit.swipe(root, signal, (direction) => {
      if (state !== 'playing') return;
      turn({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[direction]);
    });
    kit.onHide(signal, () => state === 'playing' && pause());

    // Queue turns so two quick key presses between moves both count.
    function turn(next) {
      const last = queue.length ? queue[queue.length - 1] : dir;
      if (next[0] === last[0] && next[1] === last[1]) return;
      if (next[0] === -last[0] && next[1] === -last[1]) return; // no reversing into yourself
      if (queue.length < 3) queue.push(next);
    }

    function placeFood() {
      const taken = new Set(snake.map((p) => p.x + p.y * COLS));
      const free = [];
      for (let i = 0; i < COLS * ROWS; i++) if (!taken.has(i)) free.push(i);
      if (!free.length) return null;
      const index = free[kit.randInt(free.length)];
      return { x: index % COLS, y: Math.floor(index / COLS) };
    }

    function start(options) {
      if (options) {
        prefs = { ...prefs, ...options };
        storage.set('prefs', prefs);
      }
      const y = Math.floor(ROWS / 2);
      snake = [{ x: 6, y }, { x: 5, y }, { x: 4, y }];
      previousTail = { x: 3, y };
      dir = [1, 0];
      queue = [];
      score = 0;
      stepTime = STEP[prefs.speed];
      acc = 0;
      delay = 0.5; // short beat before moving
      food = placeFood();
      hud.set('score', 0);
      hud.set('best', storage.get(bestKey(), 0));
      state = 'playing';
      art.on('start');
      overlay.hide();
    }

    function step() {
      if (queue.length) dir = queue.shift();
      let x = snake[0].x + dir[0];
      let y = snake[0].y + dir[1];
      if (prefs.walls === 'off') {
        x = (x + COLS) % COLS;
        y = (y + ROWS) % ROWS;
      } else if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
        return die();
      }
      const eating = food && x === food.x && y === food.y;
      // The tail moves out of the way this step unless we're growing.
      const body = eating ? snake : snake.slice(0, -1);
      if (body.some((p) => p.x === x && p.y === y)) return die();

      previousTail = snake[snake.length - 1];
      snake = [{ x, y }, ...body];
      if (eating) {
        score += 1;
        hud.set('score', score);
        stepTime = Math.max(STEP[prefs.speed] * MAX_SPEED_UP, stepTime * SPEED_UP);
        art.on('eat', { x, y });
        food = placeFood();
        if (!food) return finish(true);
      }
    }

    function die() {
      state = 'dying';
      dyingFor = 0;
      art.on('die');
    }

    function finish(won = false) {
      state = 'over';
      const record = kit.best(storage, bestKey(), score);
      hud.set('best', record.best);
      overlay.show({
        kicker: won ? 'You filled the board!' : record.isNew && score > 0 ? 'New best!' : 'Game over',
        title: `${score} ${score === 1 ? 'apple' : 'apples'}`,
        stats: [['Best', record.best]],
        options: menuOptions(),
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
        options: [looks.option()],
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: () => start() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function resume() {
      state = 'playing';
      overlay.hide();
    }

    function menuOptions() {
      return [
        {
          id: 'speed',
          label: 'Speed',
          value: prefs.speed,
          choices: [
            { value: 'slow', label: 'Slow' },
            { value: 'normal', label: 'Normal' },
            { value: 'fast', label: 'Fast' },
          ],
        },
        {
          id: 'walls',
          label: 'Walls',
          value: prefs.walls,
          choices: [
            { value: 'on', label: 'Solid walls' },
            { value: 'off', label: 'Wrap around' },
          ],
        },
        looks.option(),
      ];
    }

    function update(dt) {
      time += dt;
      if (state === 'dying') {
        dyingFor += dt;
        if (dyingFor > 0.7) finish();
        return;
      }
      if (state !== 'playing') return;
      if (delay > 0) {
        delay -= dt;
        return;
      }
      acc += dt;
      while (acc >= stepTime && state === 'playing') {
        acc -= stepTime;
        step();
      }
    }

    // What a look may read. Looks never change the game.
    const G = {
      kit, view, COLS, ROWS, CELL, W, H,
      get prefs() { return prefs; },
      get state() { return state; },
      get snake() { return snake; },
      get previousTail() { return previousTail; },
      get dir() { return dir; },
      get food() { return food; },
      get score() { return score; },
      get stepTime() { return stepTime; },
      get acc() { return acc; },
      get delay() { return delay; },
      get dyingFor() { return dyingFor; },
      get time() { return time; },
    };

    function wear() {
      art = looks.id === 'new' ? WorkGames.snake.jade(G) : WorkGames.snake.classic(G);
      view.setMargin(art.margin);
    }
    wear();

    kit.loop(signal, (dt) => {
      update(dt);
      art.draw(dt);
    }).start();

    // Show a board behind the menu.
    start();
    state = 'menu';
    hud.set('best', storage.get(bestKey(), 0));
    overlay.show({
      title: 'Snake',
      text: 'Eat the apples and grow. Don’t bite your own tail. Arrow keys, WASD or swipe to steer; Esc to pause.',
      options: menuOptions(),
      buttons: [
        { label: 'Play', primary: true, onClick: start },
        { label: 'Menu', onClick: exit },
      ],
    });

    if (/[?&]debug\b/.test(location.search)) {
      window.__snake = {
        G,
        looks,
        get art() { return art; },
        /** Put the game in a given position, for tests and pictures. */
        pose(next) {
          if (next.snake) [snake, previousTail] = [next.snake, next.previousTail || next.snake[next.snake.length - 1]];
          if (next.dir) dir = next.dir;
          if (next.food) food = next.food;
          if (next.state) state = next.state;
          if (next.score != null) score = next.score;
        },
      };
    }
    return () => delete window.__snake;
  },
});
