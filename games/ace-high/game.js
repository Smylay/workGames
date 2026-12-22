// Boomtown: a poker roguelike where your cards are the stages of a firework.
//
// It replaced a game called Ace High, and keeps that game's id so My List, best round and wins carry over.
//   rules.js   what a hand is worth, the shop, the run (no page, so the tests can play it in Node)
//   art.js     colours, brush strokes, faces, the rocket       town.js   the town and what's in the sky
//   world.js   the animated scene                              labels.js logo, packets and badges as SVG
//   sound.js   the noises                                      this file the page: panels, cards, shop, menus
WorkGames.registerGame('ace-high', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    const at = 'games/ace-high/';
    const loading = [kit.css(`${at}font.css`), kit.css(`${at}style.css`)];
    for (const file of ['rules', 'art', 'town', 'world', 'labels', 'sound']) await kit.script(`${at}${file}.js`);
    await Promise.all(loading);
    // The canvas writes with these fonts, so wait for them (they are inside the stylesheet).
    if (document.fonts) {
      const fonts = ['900 40px "Boomtown Display"', '800 40px "Boomtown Display"', '600 18px "Boomtown Text"', '700 18px "Boomtown Text"'];
      await Promise.race([Promise.all(fonts.map((f) => document.fonts.load(f))), new Promise((done) => setTimeout(done, 1500))]).catch(() => {});
    }
    if (signal.aborted) return undefined;

    const { rules: R, art, labels, town, World, createSound } = WorkGames.boomtown;
    const { SUITS, HANDS, HAND_TYPES, FITTINGS } = R;
    const { SUIT_ART, P } = art;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** An element filled with markup from labels.js. Nothing in it comes from outside the game. */
    const drawn = (tag, props, markup) => {
      const el = h(tag, props);
      el.innerHTML = markup;
      return el;
    };

    // ================================================================ options and saves
    const DEFAULTS = { sound: false, shake: 1, filter: true, effects: 'auto', speed: 'normal' };
    const options = { ...DEFAULTS, ...storage.get('options', {}) };
    const sound = createSound();
    let sortBy = storage.get('sort', 'rank') === 'suit' ? 'suit' : 'rank';

    let run = null; // see rules.newRun()
    let stack = []; // the cards on the rocket, bottom first (the same objects as in run.hand)
    let selected = null; // a stage picked up for swapping
    let mode = 'title'; // title | build | fly | land | shop | over
    let shownScore = 0; // the score on the panel lags behind run.score until the rocket has landed

    const save = () => {
      if (run && (run.phase === 'build' || run.phase === 'shop')) storage.set('run', run);
      else storage.remove('run');
    };
    function loadRun() {
      const saved = storage.get('run', null);
      if (!saved || saved.v !== 2 || !['build', 'shop'].includes(saved.phase)) return null;
      const whole = Array.isArray(saved.hand) && saved.hand.length && Array.isArray(saved.deck) && saved.fittings.every((f) => FITTINGS[f.id]) && HAND_TYPES.every((t) => saved.levels[t] >= 1);
      return whole && (saved.phase === 'build' || saved.shop) ? saved : null;
    }
    /** Best round and wins are shared with the old game. Heights are new. */
    function recordBests() {
      kit.best(storage, 'bestRound', R.roundOf(run));
      kit.best(storage, 'bestReach', run.stats.best);
    }

    // ================================================================ the page
    root.classList.add('bt-root');
    signal.addEventListener('abort', () => root.classList.remove('bt-root'));
    for (const name of ['band', 'awning', 'wallpaper']) root.style.setProperty(`--bt-${name}`, labels[name]());

    const scene = h('canvas', { class: 'bt-scene', role: 'img', 'aria-label': 'Your rocket over Boomtown' });

    // Left: how the sky is going.
    const el = {};
    const make = (name, tag, props, ...children) => (el[name] = h(tag, props, ...children));
    const scorePanel = h(
      'section',
      { class: 'bt-panel bt-score', 'aria-label': 'This sky' },
      h('div', { class: 'bt-score__top' }, make('where', 'span', { class: 'bt-label' }), make('cash', 'span', { class: 'bt-cash' })),
      make('score', 'div', { class: 'bt-score__value' }),
      make('goal', 'div', { class: 'bt-score__goal' }),
      make('bars', 'div', { class: 'bt-bars', 'aria-hidden': 'true' }, Array.from({ length: 16 }, () => h('i'))),
      h('div', { class: 'bt-rockets' }, make('rocketIcons', 'span', { class: 'bt-rockets__icons', 'aria-hidden': 'true' }), make('rockets', 'span', {}), make('stars', 'span', { class: 'bt-stars', title: 'Every star makes every rocket ×1.1 for the rest of the run' })),
    );
    const planPanel = h('section', { class: 'bt-panel bt-panel--small bt-plan', 'aria-label': 'Your rocket' }, make('planA', 'div', {}), make('planB', 'div', { class: 'bt-plan__more' }));
    const bossPanel = make('boss', 'section', { class: 'bt-panel bt-panel--small bt-boss', 'aria-label': 'Boss sky' });
    const leftSide = h('div', { class: 'bt-left' }, scorePanel, bossPanel, planPanel);

    // Right: fittings and the small buttons.
    make('fittings', 'div', { class: 'bt-fittings' });
    const smallButton = (label, onclick, title) => h('button', { class: 'bt-small', type: 'button', onclick, title }, label);
    const rightSide = h(
      'div',
      { class: 'bt-right' },
      el.fittings,
      h('div', { class: 'bt-smalls' }, smallButton('Blasts', () => showBlasts(), 'What every poker hand is worth'), smallButton('Deck', () => showDeck(), 'Cards still to come'), smallButton('Menu', () => showMenu(), 'Pause (Esc)')),
    );

    // Over the scene.
    make('hand', 'div', { class: 'bt-hand' }, make('handName', 'span', {}), make('handBlast', 'span', { class: 'bt-hand__blast' }));
    const stageButtons = Array.from({ length: R.MAX_STAGES }, (_, i) => h('button', { class: 'bt-stage', type: 'button', onclick: () => tapStage(i) }));
    const stageTags = stageButtons.map(() => h('div', { class: 'bt-tag', 'aria-hidden': 'true' }, h('b'), h('span')));
    make('stages', 'div', { class: 'bt-stages' }, stageButtons, stageTags);
    make('caption', 'div', { class: 'bt-caption', 'aria-hidden': 'true' });
    make('height', 'div', { class: 'bt-height', 'aria-hidden': 'true' });
    make('hit', 'div', { class: 'bt-hit', 'aria-hidden': 'true' });
    make('slam', 'div', { class: 'bt-slam', 'aria-hidden': 'true' });
    make('live', 'div', { class: 'bt-live', 'aria-live': 'polite' });
    make('faster', 'button', { class: 'bt-small bt-faster', type: 'button', onclick: () => go() }, 'Speed up');

    // Bottom: the cards, and the result that slides up in their place.
    make('cards', 'div', { class: 'bt-cards' });
    make('redraw', 'button', { class: 'bt-btn bt-btn--pine bt-redraw', type: 'button', onclick: () => redraw(), title: 'Swap every card that isn’t on the rocket (D)' });
    make('ignite', 'button', { class: 'bt-btn bt-ignite', type: 'button', onclick: () => go(), title: 'Launch (Enter)' }, 'Ignite');
    make('hint', 'p', { class: 'bt-hint' });
    make('sort', 'button', { class: 'bt-small bt-sort', type: 'button', onclick: () => toggleSort(), title: 'Sort by rank or suit (S)' });
    const tray = h('section', { class: 'bt-tray', 'aria-label': 'Your cards' }, el.cards, h('div', { class: 'bt-actions' }, el.redraw, el.ignite, h('div', { class: 'bt-tray__foot' }, el.hint, el.sort)));
    make('next', 'button', { class: 'bt-btn bt-next', type: 'button', onclick: () => go() });
    const landing = h(
      'section',
      { class: 'bt-landing', 'aria-label': 'Result' },
      h('div', { class: 'bt-seen' }, make('seenLead', 'div', { class: 'bt-seen__lead' }), make('seen', 'div', { class: 'bt-seen__place' }), make('recap', 'div', { class: 'bt-seen__recap' })),
      el.next,
    );

    const table = h('div', { class: 'bt-ui bt-table' }, el.hand, el.stages, leftSide, rightSide, tray, landing, el.caption, el.height, el.hit, el.slam, el.faster, el.live);
    const shopLayer = h('div', { class: 'bt-shop', hidden: true });
    const filter = h('div', { class: 'bt-filter', 'aria-hidden': 'true' });
    root.append(scene, table, shopLayer);
    const overlay = kit.overlay(root);
    root.append(filter);
    // Keep focus where it was when clicking, so Enter still launches afterwards.
    root.addEventListener(
      'mousedown',
      (event) => {
        if (event.target.closest('.bt-table button, .bt-shop button')) event.preventDefault();
      },
      { signal },
    );

    // ================================================================ the scene
    const world = new World(scene, {
      calm,
      on: {
        height: (metres) => setHeight(metres),
        caption: (text) => (el.caption.textContent = text),
        hit: (text, color, repeat, stage) => popHit(text, color, repeat, stage),
        slam: (text, color) => popSlam(text, color),
        sound: (kind, volume, step) => sound.play(kind, volume, step),
        done: () => land(),
      },
    });

    let ui = { k: 1, tall: false }; // page pixels per interface unit, and whether it is a phone-shaped screen
    const sharpness = { most: 1.5, now: 1.5 };
    function layout() {
      const [w, hh] = [root.clientWidth || 1, root.clientHeight || 1];
      const tall = w / hh < 0.9;
      const k = tall ? Math.min(w / 420, hh / 780) : Math.min(w / 1280, hh / 780);
      ui = { k, tall };
      root.classList.toggle('is-tall', tall);
      root.style.setProperty('--bt-k', k);
      sharpness.now = Math.min(sharpness.now, sharpness.most);
      const onTitle = mode === 'title';
      world.setView({
        w, h: hh,
        res: Math.min(window.devicePixelRatio || 1, sharpness.now),
        bottom: (onTitle ? 16 : tall ? 306 : 168) * k,
        inset: tall && !onTitle ? 170 * k : 0, // the top of a phone screen belongs to the score panel
      });
      placeStages();
      if (onTitle && !world.leaving) world.title(TITLE_CARDS);
    }
    /** Scene units to interface units. */
    const toUi = (x, y) => world.toPage(x, y).map((n) => n / ui.k);
    function placeStages() {
      const step = (art.STAGE_H * world.view.k) / ui.k;
      stageButtons.forEach((button, i) => {
        const [x, y] = toUi(640 - art.STAGE_W / 2, 612 - art.STAGE_H * (i + 1));
        Object.assign(button.style, { left: `${x}px`, top: `${y}px`, width: `${(art.STAGE_W * world.view.k) / ui.k}px`, height: `${step}px` });
        const [tx] = toUi(640 + art.STAGE_W / 2 + 3, 0);
        Object.assign(stageTags[i].style, { left: `${tx}px`, top: `${y}px`, height: `${step}px` });
      });
    }

    function applyOptions() {
      sound.on = options.sound;
      world.shakeScale = options.shake;
      sharpness.most = options.effects === 'light' ? 0.75 : 1.5;
      if (options.effects !== 'light' && sharpness.now < 1) sharpness.now = 1;
      world.light = options.effects === 'light';
      root.classList.toggle('has-filter', options.filter && options.effects !== 'light');
      storage.set('options', options);
      layout();
    }

    let paper = null;
    labels.paperTile().then((url) => {
      if (signal.aborted) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      paper = url;
      if (url) filter.style.backgroundImage = `url(${url})`;
    });

    // Draw every frame, and quietly lower the quality on a machine that can't keep up.
    let average = 0.016;
    let slowFor = 0;
    const loop = kit.loop(signal, (dt) => {
      if (!shopLayer.hidden) return; // the shop covers the scene
      if (!(overlay.visible && mode === 'fly')) world.step(dt); // a menu pauses the flight
      world.draw();
      const [sx, sy] = world.shift;
      table.style.translate = Math.abs(sx) + Math.abs(sy) > 0.6 ? `${(-sx * 0.4).toFixed(1)}px ${(sy * 0.4).toFixed(1)}px` : 'none';
      average += (dt - average) * 0.04;
      slowFor = average > 0.025 ? slowFor + dt : 0;
      if (slowFor < 1.2 || document.hidden) return;
      slowFor = 0;
      average = 0.016;
      if (sharpness.now > 1) sharpness.now = 1;
      else if (options.effects === 'auto' && !world.light) {
        world.light = true;
        sharpness.now = 0.75;
        root.classList.remove('has-filter');
        kit.toast(root, 'Effects turned down to keep it smooth');
      } else return;
      layoutWhenStill = true;
    });
    // Changing the canvas size mid-flight would show, so wait for the rocket to come down.
    let layoutWhenStill = false;

    // ================================================================ big words
    /** A font size that fits these words into this many units of width. */
    const fit = (text, most, width) => Math.min(most, Math.floor(width / (0.44 * Math.max(1, text.length))));
    let lastHeight = '';
    function setHeight(metres) {
      const text = R.say(metres);
      if (text === lastHeight) return;
      lastHeight = text;
      el.height.textContent = text;
      const low = world.phase === 'wide' || world.phase === 'rest'; // after the bang it drops to the foot of the screen
      root.classList.toggle('is-low', low);
      el.height.style.fontSize = `${ui.tall ? fit(text, 60, 380) : low ? fit(text, 100, 560) : fit(text, 126, 400)}px`;
    }
    function restart(node, words, color) {
      node.textContent = words;
      node.style.color = color;
      node.classList.remove('is-on');
      void node.offsetWidth; // so the animation starts again
      node.classList.add('is-on');
    }
    function popHit(text, color, repeat, stage) {
      const side = stage % 2 ? 1 : -1;
      const [x, y] = toUi(ui.tall ? 725 : 806 + repeat * 14, 300 + (stage % 2) * 44 - Math.min(repeat, 6) * 24);
      Object.assign(el.hit.style, { left: `${x}px`, top: `${y}px`, rotate: `${side * (3 + Math.min(repeat, 5) * 2)}deg` });
      restart(el.hit, text, color);
    }
    function popSlam(text, color) {
      const [x, y] = toUi(640, 250);
      Object.assign(el.slam.style, { left: `${x}px`, top: `${y}px`, fontSize: `${fit(text, 300, (ui.tall ? 1.05 : 0.85) * (root.clientWidth / ui.k))}px` });
      restart(el.slam, text, color);
    }

    // ================================================================ the table
    const handOrder = (a, b) => (sortBy === 'suit' ? a.s - b.s || b.r - a.r : b.r - a.r || a.s - b.s);
    const known = new WeakSet(); // cards already dealt on screen
    const color = (suit) => SUIT_ART[suit].bright;

    function cardButton(card, i) {
      const on = stack.includes(card);
      const { name, job } = SUITS[card.s];
      const fresh = !known.has(card);
      known.add(card);
      const button = h(
        'button',
        { class: `bt-card bt-card--${card.s}${on ? ' is-used' : ''}${fresh && !calm ? ' is-new' : ''}`, type: 'button', style: `--i:${i}`, 'data-card': `${card.r}.${card.s}`, 'aria-pressed': String(on), 'aria-label': `${R.rankLabel(card.r)} of ${name}, ${job}`, onclick: () => toggleCard(card) },
        h('span', { class: 'bt-card__face' }, h('span', { class: 'bt-card__rank' }, R.rankLabel(card.r)), h('span', { class: 'bt-card__job' }, job)),
      );
      button.firstChild.insertAdjacentHTML('beforeend', labels.pip(card.s, 27) + labels.cardFoot(card.s));
      return button;
    }

    /** What the rocket on the pad would do, or null if it has no stages. */
    const plan = () => (stack.length ? R.fly(run, stack) : null);

    function renderTable() {
      const building = mode === 'build';
      root.dataset.mode = mode;
      run.hand.sort(handOrder);
      stack = stack.filter((c) => run.hand.includes(c));
      const flight = building ? plan() : null;

      // Score panel
      el.where.textContent = `Round ${skyShown.round}, ${['first', 'second', 'boss'][skyShown.index]} sky`;
      el.cash.textContent = `$${run.money}`;
      const words = R.say(shownScore);
      el.score.textContent = words;
      el.score.style.fontSize = `${fit(words, ui.tall ? 46 : 72, ui.tall ? 190 : 282)}px`;
      el.goal.textContent = `Be seen from ${R.place(skyShown.target)}: ${R.say(skyShown.target)}`;
      const share = shownScore / skyShown.target;
      const lit = Math.min(16, Math.round(share * 16));
      [...el.bars.children].forEach((bar, i) => (bar.className = i >= lit ? '' : share >= 1 ? 'is-won' : i > 11 ? 'is-hot' : i > 5 ? 'is-warm' : 'is-lit'));
      el.rocketIcons.innerHTML = Array.from({ length: skyShown.rockets }, (_, i) => labels.rocketIcon(i < skyShown.left)).join('');
      el.rockets.textContent = skyShown.left === 1 ? '1 rocket left' : `${skyShown.left} rockets left`;
      el.stars.textContent = skyShown.stars ? `★ ${skyShown.stars}` : '';
      const boss = R.BOSSES[skyShown.bossId];
      el.boss.classList.toggle('is-now', skyShown.boss);
      el.boss.replaceChildren(h('b', {}, skyShown.boss ? boss.name : `Boss ahead: ${boss.name}`), ' ', skyShown.bossRule);

      // Plan panel and the name of the hand
      el.planA.textContent = flight ? `Lifts off at ${R.say(flight.lift)}` : 'No stages yet';
      el.planB.textContent = flight ? (flight.bonuses.length ? flight.bonuses.join(', ') : `${stack.length} ${stack.length === 1 ? 'stage' : 'stages'}, then the blast ×${flight.blast}`) : 'The first card goes at the bottom';
      el.handName.textContent = flight ? HANDS[flight.hand.type].name : 'Pick your cards';
      el.handBlast.textContent = flight ? `×${flight.blast}` : '';

      // The stages on the rocket
      stageButtons.forEach((button, i) => {
        const card = stack[i];
        const step = flight && flight.steps[i];
        button.disabled = !card || !building;
        button.setAttribute('aria-label', card ? `Stage ${i + 1}, ${R.rankLabel(card.r)} of ${SUITS[card.s].name}, ${SUITS[card.s].job}, ${step ? step.label : ''}` : `Empty stage ${i + 1}`);
        button.setAttribute('aria-pressed', String(selected === i));
        const tag = stageTags[i];
        tag.hidden = !step;
        if (!step) return;
        tag.style.setProperty('--c', color(card.s));
        tag.children[0].textContent = step.label;
        tag.children[1].textContent = step.times > 1 ? `Fires ${{ 2: 'twice', 3: 'three times' }[step.times] || `${step.times} times`}` : card.s === R.CHAIN && i < stack.length - 1 ? 'Next one fires again' : 'Fires once';
      });
      if (building) {
        world.cards = Array.from({ length: R.MAX_STAGES }, (_, i) => stack[i] || null);
        world.selected = selected;
      }

      // Fittings
      el.fittings.replaceChildren(
        ...run.fittings.map((f) => {
          const def = FITTINGS[f.id];
          const off = f.id === run.off;
          const item = h('div', { class: `bt-fitting${off ? ' is-off' : ''}`, tabindex: '0', title: `${def.name}: ${def.text}`, style: `--shadow:${labels.shadowOf(f.id)}` }, h('span', { class: 'bt-fitting__words' }, h('b', {}, def.name), h('span', {}, off ? 'Switched off in this sky' : fittingText(f))));
          item.insertAdjacentHTML('afterbegin', labels.badge(f.id, def.badge));
          return item;
        }),
        ...(run.fittings.length ? [] : [h('p', { class: 'bt-fittings__none' }, 'No fittings yet. The shop opens when you clear a sky.')]),
      );

      // Cards and buttons
      el.cards.replaceChildren(...run.hand.map(cardButton));
      el.redraw.textContent = `Redraw ${run.redraws}`;
      el.redraw.disabled = !building || run.redraws <= 0 || !run.deck.length || stack.length >= run.hand.length;
      el.ignite.disabled = !building || !stack.length;
      el.sort.textContent = sortBy === 'rank' ? 'By suit' : 'By rank';
      el.hint.textContent = selected != null ? 'Tap another stage to swap them, or this one again to take it off.' : stack.length > 1 ? 'The bottom stage burns first. Drag stages, or tap two, to change the order.' : 'Tap cards to stack them. Redraw swaps the ones you leave.';
    }
    function fittingText(f) {
      if (f.id === 'gossip') return `Now +${6 * (f.n || 0)}%, +6% for every rocket`;
      if (f.id === 'encore') return run.lastHand ? `Another ${HANDS[run.lastHand].name}: ×${1 + 0.25 * ((f.n || 0) + 1)}` : FITTINGS.encore.text;
      return FITTINGS[f.id].text;
    }

    // The panel keeps showing the sky you just launched in until you move on, even though run is already past it.
    let skyShown = null;
    function noteSky() {
      const boss = R.isBoss(run);
      skyShown = {
        round: R.roundOf(run), index: run.sky % 3, boss, bossId: run.boss.id, bossRule: R.BOSSES[run.boss.id].rule(run.boss), target: run.target,
        rockets: run.rockets + run.launched, left: run.rockets, stars: run.stars,
      };
      shownScore = run.score;
    }

    // ---------------------------------------------------------------- building
    function toggleCard(card) {
      if (mode !== 'build') return;
      selected = null;
      if (stack.includes(card)) stack = stack.filter((c) => c !== card);
      else if (stack.length < R.MAX_STAGES) {
        stack = [...stack, card];
        world.bump();
        sound.play('hit', 0.25, 0);
      } else {
        kit.toast(root, 'Five stages is the most a rocket can carry');
        return;
      }
      renderTable();
    }
    function moveStage(from, to) {
      const next = stack.slice();
      next.splice(to, 0, ...next.splice(from, 1));
      stack = next;
      world.bump(3, 0.1);
      sound.play('tick', 0.6);
    }
    let justDragged = false;
    function tapStage(i) {
      if (mode !== 'build' || !stack[i]) return;
      if (justDragged) {
        justDragged = false;
        return;
      }
      if (selected == null) selected = i;
      else if (selected === i) {
        stack = stack.filter((c, k) => k !== i);
        selected = null;
      } else {
        const next = stack.slice();
        [next[i], next[selected]] = [next[selected], next[i]];
        stack = next;
        selected = null;
        world.bump(5, 0.16);
        sound.play('hit', 0.3, 0);
      }
      renderTable();
    }
    // Drag a stage up or down the rocket; the others make room as it passes.
    let drag = null;
    el.stages.addEventListener(
      'pointerdown',
      (event) => {
        justDragged = false;
        const i = stageButtons.indexOf(event.target.closest('.bt-stage'));
        if (mode !== 'build' || i < 0 || !stack[i]) return;
        drag = { id: event.pointerId, i, y: event.clientY, moved: false };
      },
      { signal },
    );
    window.addEventListener(
      'pointermove',
      (event) => {
        const rect = root.getBoundingClientRect();
        const [x, y] = [event.clientX - rect.left, event.clientY - rect.top];
        const [cx, cy] = mode === 'title' ? [rect.width * 0.4, rect.height * 0.5] : world.toPage(640, 290);
        world.look = [art.clamp((x - cx) / (rect.width * 0.26), -1, 1), art.clamp((y - cy) / (rect.height * 0.33), -1, 1)];
        if (mode === 'title') {
          root.style.setProperty('--bt-gaze-x', `${art.clamp((x / rect.width - 0.2) * 34, -14, 18).toFixed(0)}px`);
          root.style.setProperty('--bt-gaze-y', `${art.clamp((y / rect.height - 0.3) * 26, -12, 14).toFixed(0)}px`);
        }
        if (!drag || event.pointerId !== drag.id || mode !== 'build') return;
        if (!drag.moved && Math.abs(event.clientY - drag.y) < 10) return;
        if (!drag.moved) {
          drag.moved = true;
          selected = drag.i;
          renderTable();
        }
        const [, base] = world.toPage(0, 612);
        const to = art.clamp(Math.floor((base - y) / (art.STAGE_H * world.view.k)), 0, stack.length - 1);
        if (to === drag.i) return;
        moveStage(drag.i, to);
        drag.i = selected = to;
        renderTable();
      },
      { signal },
    );
    const endDrag = () => {
      if (drag && drag.moved) {
        justDragged = true;
        setTimeout(() => (justDragged = false), 60); // the click that follows a drag isn't a tap
        selected = null;
        if (mode === 'build') renderTable();
      }
      drag = null;
    };
    window.addEventListener('pointerup', endDrag, { signal });
    window.addEventListener('pointercancel', endDrag, { signal });

    function redraw() {
      if (mode !== 'build' || !R.redraw(run, stack.map((c) => run.hand.indexOf(c)))) return;
      selected = null;
      sound.play('tick', 0.8);
      save();
      renderTable();
    }
    function toggleSort() {
      sortBy = sortBy === 'rank' ? 'suit' : 'rank';
      storage.set('sort', sortBy);
      renderTable();
    }

    // ---------------------------------------------------------------- launching
    /** The big button, whatever it is just now. */
    function go() {
      if (mode === 'build') launch();
      else if (mode === 'fly') {
        world.fast = 2.8;
        el.faster.hidden = true;
      } else if (mode === 'land') moveOn();
    }

    function launch() {
      if (!stack.length) return;
      const cards = stack.slice();
      skyShown.left = run.rockets - 1;
      const flight = R.launch(run, cards.map((c) => run.hand.indexOf(c)));
      if (!flight) return;
      // The result is settled and saved before the rocket moves, so closing the game can't undo it.
      save();
      recordBests();
      if (run.phase === 'won' && !run.endless) storage.set('wins', storage.get('wins', 0) + 1);
      const show = { ...flight, cards, name: HANDS[flight.hand.type].name, tier: run.last.tier };
      mode = 'fly';
      stack = [];
      selected = null;
      lastHeight = '';
      el.faster.hidden = false;
      renderTable();
      if (calm) {
        world.still(show);
        land();
        return;
      }
      setHeight(0);
      world.launch(show);
      if (options.speed === 'fast') world.fast = 1.9;
    }

    function land() {
      const { last } = run;
      mode = 'land';
      shownScore = run.score;
      skyShown.stars = run.stars;
      lastHeight = '';
      setHeight(last.end);
      el.caption.textContent = 'This rocket';
      renderTable();
      const place = R.place(last.end);
      const won = last.cleared;
      const almost = last.end < skyShown.target && place === R.place(skyShown.target); // that place is the target, so it doesn't count yet
      el.seenLead.textContent = `${won ? `Sky cleared${last.stars ? `, ${last.stars} ${last.stars === 1 ? 'star' : 'stars'} earned` : ''}. ` : ''}${almost ? 'Not quite seen from' : 'Seen from'}`;
      el.seen.textContent = place[0].toUpperCase() + place.slice(1);
      el.seen.style.fontSize = `${fit(place, ui.tall ? 50 : 70, ui.tall ? 380 : 420)}px`;
      const paid = last.pay.reduce((sum, [, n]) => sum + n, 0);
      el.recap.textContent = won
        ? `Paid $${paid}: ${last.pay.map(([what, n]) => `${what.toLowerCase()} $${n}`).join(', ')}`
        : `${R.say(last.climb)} climb × ${last.blast} blast. ${R.say(skyShown.target - run.score)} to go`;
      el.next.textContent = { build: 'Build again', shop: 'To the shop', lost: 'Last orders', won: 'Take a bow' }[run.phase];
      el.live.textContent = `This rocket reached ${R.say(last.end)}, ${almost ? 'not quite ' : ''}seen from ${place}. ${won ? 'Sky cleared.' : ''}`;
      if (layoutWhenStill) {
        layoutWhenStill = false;
        layout();
      }
    }

    function moveOn() {
      root.classList.remove('is-low');
      if (run.phase === 'build') build();
      else if (run.phase === 'shop') openShop();
      else if (run.phase === 'won') showWon();
      else showLost();
    }

    function build() {
      mode = 'build';
      stack = [];
      selected = null;
      shopLayer.hidden = true;
      overlay.hide();
      noteSky();
      world.reset();
      world.setRound(Math.min(8, R.roundOf(run)));
      layout();
      renderTable();
    }

    // ================================================================ the corner shop
    let keeperMood = 'calm';
    function openShop() {
      mode = 'shop';
      keeperMood = 'calm';
      shopLayer.hidden = false;
      overlay.hide();
      renderShop(0);
    }

    // Some fittings can't show a gain on one sample rocket. Say what they depend on instead.
    const DEPENDS = { hat: 'Pays every sky', again: 'Helps every sky', spare: 'Helps every sky', gossip: 'Grows as you fly', encore: 'Grows as you repeat', opening: 'First rocket only', finale: 'Last rocket only' };
    function reach(fittings) {
      return R.fly({ ...run, off: null, fittings, rockets: 2, launched: 1, lastHand: null }, run.last.cards).end;
    }
    function shake(size) {
      if (calm || !options.shake) return;
      shopLayer.style.setProperty('--bt-jolt', `${size * options.shake}px`);
      shopLayer.classList.remove('is-jolted');
      void shopLayer.offsetWidth;
      shopLayer.classList.add('is-jolted');
    }
    function shopDo(reason, size) {
      if (reason) {
        keeperMood = 'no';
        shake(6);
        kit.toast(root, reason);
      } else {
        keeperMood = 'glad';
        shake(size);
        sound.play('hit', 0.7, 0);
        save();
      }
      renderShop();
    }

    function renderShop(scroll = shopLayer.querySelector('.bt-shop__scroll')?.scrollTop || 0) {
      root.dataset.mode = 'shop';
      const now = reach(run.fittings);
      const full = run.fittings.length >= R.MAX_FITTINGS;
      const nextBoss = (run.sky + 1) % 3 === 2;
      const nextTarget = R.targetFor(run.sky + 1) * (nextBoss && run.boss.id === 'cloud' ? 3 : 1);
      const nextRound = Math.floor((run.sky + 1) / 3) + 1;

      const fittingCard = (offer, i) => {
        const def = FITTINGS[offer.id];
        const gain = offer.sold ? 0 : Math.round((reach([...run.fittings, { id: offer.id }]) / now - 1) * 100);
        const verdict = offer.sold ? 'Bolted on' : DEPENDS[offer.id] || (gain > 0 ? `+${gain.toLocaleString('en-US')}% on that rocket` : 'No gain on that rocket');
        const card = h(
          'article',
          { class: `bt-pack${offer.sold ? ' is-sold' : ''}`, style: `--shadow:${offer.sold ? P.mint : labels.shadowOf(offer.id)}` },
          def.rarity > 1 && h('span', { class: `bt-pack__rarity is-${def.rarity}` }, R.RARITY[def.rarity]),
          drawn('div', { class: 'bt-pack__art' }, labels.packet(offer.id)),
          h('h3', { class: 'bt-pack__name' }, def.name),
          h('p', { class: 'bt-pack__text' }, def.text),
          h('div', { class: 'bt-pack__tags' }, def.tags.map((t) => h('span', {}, t))),
          h('div', { class: `bt-pack__gain${offer.sold || gain > 0 || DEPENDS[offer.id] ? ' is-good' : ''}` }, verdict),
          h('button', { class: `bt-buy${!offer.sold && run.money >= offer.price && !full ? '' : ' is-poor'}`, type: 'button', disabled: offer.sold, 'aria-label': `Buy ${def.name} for $${offer.price}`, onclick: () => shopDo(R.buy(run, i), 22) }, offer.sold ? 'Owned' : `Buy $${offer.price}`),
        );
        return card;
      };
      const blastCard = (offer, i) => {
        const hand = HANDS[offer.type];
        const level = run.levels[offer.type];
        const before = R.blastOf(run, offer.type) - (offer.sold ? hand.upBlast : 0);
        return h(
          'article',
          { class: `bt-blast${offer.sold ? ' is-sold' : ''}` },
          h('h3', {}, hand.name, h('small', {}, offer.sold ? `Level ${level}` : `To level ${level + 1}`)),
          h('div', { class: 'bt-blast__change' }, h('span', {}, `×${before}`), h('i', { 'aria-hidden': 'true' }, '→'), h('b', {}, `×${before + hand.upBlast}`), h('small', {}, `+${hand.upLift} m lift`)),
          h('button', { class: `bt-buy bt-buy--wide${!offer.sold && run.money >= offer.price ? '' : ' is-poor'}`, type: 'button', disabled: offer.sold, 'aria-label': `Upgrade ${hand.name} for $${offer.price}`, onclick: () => shopDo(R.buy(run, i), 12) }, offer.sold ? 'Upgraded' : `Upgrade $${offer.price}`),
        );
      };

      const offers = run.shop.offers.map((offer, i) => [offer, offer.kind === 'fitting' ? fittingCard(offer, i) : blastCard(offer, i)]);
      const { reroll } = run.shop;
      const rack = h(
        'div',
        { class: 'bt-rack' },
        Array.from({ length: R.MAX_FITTINGS }, (_, i) => {
          const f = run.fittings[i];
          if (!f) return h('div', { class: 'bt-slot is-empty' }, 'Empty slot');
          const def = FITTINGS[f.id];
          const price = R.sellPrice(f.id);
          const sell = h('button', { class: 'bt-small', type: 'button', 'aria-label': `Sell ${def.name} for $${price}`, onclick: () => shopDo(R.sell(run, i) ? null : 'Nothing to sell', 8) }, `Sell $${price}`);
          const slot = h('div', { class: 'bt-slot', title: `${def.name}: ${def.text}` }, h('b', {}, def.name), sell);
          slot.insertAdjacentHTML('afterbegin', labels.badge(f.id, def.badge));
          return slot;
        }),
      );
      const shelves = h(
        'div',
        { class: 'bt-shop__scroll' },
        h('header', { class: 'bt-shop__head' }, h('h1', {}, 'The corner shop'), drawn('div', { class: 'bt-keeper' }, labels.shopkeeper(keeperMood)), h('div', { class: 'bt-shop__cash' }, h('span', {}, 'Cash'), h('b', {}, `$${run.money}`))),
        h('div', { class: 'bt-packs' }, offers.filter(([o]) => o.kind === 'fitting').map(([, card]) => card)),
        h('div', { class: 'bt-blasts' }, h('h2', {}, 'Bigger blasts'), offers.filter(([o]) => o.kind === 'blast').map(([, card]) => card), h('p', {}, `“That rocket” is your last one, bottom to top: ${run.last.cards.map(R.cardName).join(' ')}`)),
        ui.tall && rack, // a phone has no room for it in the footer
      );
      shopLayer.replaceChildren(
        h(
          'div',
          { class: 'bt-ui bt-shop__in' },
          shelves,
          h(
            'footer',
            { class: 'bt-shop__foot' },
            h('div', { class: 'bt-shop__reach' }, h('span', {}, 'That rocket would now reach'), h('b', { style: `font-size:${fit(R.say(now), 62, 400)}px` }, R.say(now))),
            h('div', { class: 'bt-shop__next' }, h('span', {}, `Next: round ${nextRound}, ${['first', 'second', 'boss'][(run.sky + 1) % 3]} sky`), h('b', {}, R.say(nextTarget)), h('span', { class: nextBoss ? 'is-boss' : '' }, `${nextBoss ? '' : 'Boss ahead: '}${R.BOSSES[run.boss.id].rule(run.boss)}`)),
            h(
              'div',
              { class: 'bt-shop__buttons' },
              h('button', { class: `bt-btn bt-btn--pine bt-reroll${run.money < reroll ? ' is-poor' : ''}`, type: 'button', title: 'New stock (R)', onclick: () => restock() }, `Reroll $${reroll}`),
              h('button', { class: 'bt-btn bt-leave', type: 'button', title: 'On to the next sky (Enter)', onclick: () => leaveShop() }, 'Next sky'),
            ),
            !ui.tall && rack,
          ),
        ),
      );
      shelves.scrollTop = scroll;
    }
    const restock = () => shopDo(R.reroll(run) ? null : 'Not enough cash', 10);
    function leaveShop() {
      if (mode !== 'shop' || !R.leaveShop(run)) return;
      save();
      build();
      recordBests();
      popSlam(R.isBoss(run) ? 'Boss sky' : run.sky % 3 === 0 ? `Round ${R.roundOf(run)}` : 'Next sky', P.mustard);
      sound.play('hit', 0.6, 0);
    }

    // ================================================================ title and menus
    const TITLE_CARDS = [[6, 1], [13, 0], [13, 2], [13, 1], [6, 3]].map(([r, s]) => ({ r, s }));
    const show = (o, kind = '') => {
      overlay.el.className = `kit-overlay ${kind}`;
      overlay.show(o);
    };

    function showTitle() {
      mode = 'title';
      run = null;
      root.dataset.mode = 'title';
      root.classList.remove('is-low');
      shopLayer.hidden = true;
      layout();
      const saved = loadRun();
      const old = storage.get('run', null);
      const oldGame = old && old.v === 1;
      const reach = storage.get('bestReach', null);
      const stats = [
        ['Furthest seen', reach ? R.say(reach) : 'Not yet'],
        ['Best round', storage.get('bestRound', null) || 'None'],
        ['Runs won', storage.get('wins', 0)],
      ];
      show(
        {
          title: 'Boomtown',
          content: drawn('div', {}, labels.logo()),
          text: oldGame ? 'Ace High is now Boomtown. Your best round and wins are safe, but the old run can’t carry on.' : 'Build a rocket. Light it. Wake the neighbours.',
          stats,
          buttons: [
            saved && { label: `Continue, round ${R.roundOf(saved)}`, primary: true, onClick: () => resume(saved) },
            { label: 'New run', primary: !saved, onClick: () => (saved ? confirmNewRun(saved) : newRun()) },
            { label: 'How to play', onClick: () => showHelp(showTitle) },
            { label: 'Options', onClick: () => showOptions(showTitle) },
          ].filter(Boolean),
        },
        'is-title',
      );
    }
    function newRun() {
      run = R.newRun();
      save();
      kit.best(storage, 'bestRound', 1);
      const start = () => {
        build();
        if (!storage.get('helped', false)) {
          storage.set('helped', true);
          showHelp(() => overlay.hide());
        }
      };
      overlay.hide();
      world.sendOff(start);
    }
    function resume(saved) {
      run = saved;
      noteSky();
      if (run.phase === 'shop') {
        world.reset();
        openShop();
      } else build();
    }
    function confirmNewRun(saved) {
      show({ title: 'Start again?', text: `This throws away your run in round ${R.roundOf(saved)}.`, buttons: [{ label: 'Keep it', primary: true, onClick: showTitle }, { label: 'New run', onClick: newRun }] });
    }

    /** Menus opened during a run come back to it. */
    const back = () => overlay.hide();
    function showMenu() {
      if (mode === 'title' || mode === 'over') return;
      show({
        title: 'Paused',
        stats: [['Round', R.roundOf(run)], ['Best rocket', run.stats.best ? R.say(run.stats.best) : 'None yet']],
        buttons: [
          { label: 'Carry on', primary: true, onClick: back },
          { label: 'How to play', onClick: () => showHelp(showMenu) },
          { label: 'Blasts', onClick: () => showBlasts(showMenu) },
          { label: 'Deck', onClick: () => showDeck(showMenu) },
          { label: 'Options', onClick: () => showOptions(showMenu) },
          { label: 'Give up this run', onClick: confirmGiveUp },
          { label: 'Save and quit', onClick: exit },
        ],
      });
    }
    function confirmGiveUp() {
      show({
        title: 'Give up this run?',
        text: 'It can’t be brought back.',
        buttons: [
          { label: 'Keep playing', primary: true, onClick: back },
          {
            label: 'Give up',
            onClick: () => {
              run.phase = 'lost';
              save();
              showLost();
            },
          },
        ],
      });
    }

    function showHelp(then) {
      const suit = (s, text) => {
        const row = h('li', { style: `--c:${color(s)}` }, h('span', {}, h('b', {}, `${SUITS[s].job} `), text));
        row.insertAdjacentHTML('afterbegin', labels.pip(s, 26, color(s)));
        return row;
      };
      show(
        {
          title: 'How to play',
          content: h(
            'div',
            { class: 'bt-help' },
            h('p', {}, 'Every card you stack is a stage of the rocket. They burn ', h('b', {}, 'from the bottom up'), ', and each suit does its own job:'),
            h('ul', { class: 'bt-help__suits' }, suit(0, 'adds height'), suit(1, 'multiplies the height so far'), suit(2, 'makes the next stage fire again'), suit(3, 'copies the stage below it')),
            h('p', {}, 'So order matters: fuel first and boosts on top beats the other way round. Then the ', h('b', {}, 'poker hand'), ' goes off at the top and multiplies everything.'),
            h('p', {}, 'Reach the target with four rockets to clear the sky, then spend your money in the shop. Every third sky has a boss. Clear eight rounds to win.'),
            h('p', {}, h('b', {}, 'Beat a target ten times over'), ' to earn a star: every star makes every rocket ×1.1 for the rest of the run. Your best rocket in one sky also gives the next sky a head start.'),
            h('p', { class: 'bt-help__keys' }, h('b', {}, 'Keys: '), '1–8 cards, Enter ignite, D redraw, S sort, ↑ ↓ move the picked stage, Esc menu'),
          ),
          buttons: [{ label: 'Got it', primary: true, onClick: then }],
        },
        'is-wide',
      );
    }

    function showBlasts(then = back) {
      show(
        {
          title: 'Blasts',
          text: 'Upgrade them in the shop.',
          content: h(
            'table',
            { class: 'bt-table-list' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Hand'), h('th', {}, 'Level'), h('th', {}, 'Lift'), h('th', {}, 'Blast'))),
            h('tbody', {}, HAND_TYPES.slice().reverse().map((t) => h('tr', { class: run.levels[t] > 1 ? 'is-up' : '' }, h('td', {}, HANDS[t].name), h('td', {}, run.levels[t]), h('td', {}, `${R.liftOf(run, t)} m`), h('td', {}, `×${R.blastOf(run, t)}`)))),
          ),
          buttons: [{ label: 'Back', primary: true, onClick: then }],
        },
      );
    }
    function showDeck(then = back) {
      const left = new Set(run.deck.map((c) => `${c.r}.${c.s}`));
      show(
        {
          title: 'Still to come',
          text: `${run.deck.length} cards left in the deck.`,
          content: h(
            'div',
            { class: 'bt-deck' },
            SUITS.map((_, s) => {
              const row = h('div', { style: `--c:${color(s)}` }, Array.from({ length: 13 }, (__, i) => h('span', { class: left.has(`${14 - i}.${s}`) ? 'is-left' : '' }, R.rankLabel(14 - i))));
              row.insertAdjacentHTML('afterbegin', labels.pip(s, 20, color(s)));
              return row;
            }),
          ),
          buttons: [{ label: 'Back', primary: true, onClick: then }],
        },
        'is-wide',
      );
    }

    function showOptions(then) {
      const yesNo = [{ value: true, label: 'On' }, { value: false, label: 'Off' }];
      show({
        title: 'Options',
        options: [
          { id: 'sound', label: 'Sound', value: options.sound, choices: yesNo },
          { id: 'shake', label: 'Screen shake', value: options.shake, choices: [{ value: 1, label: 'Full' }, { value: 0.4, label: 'Low' }, { value: 0, label: 'Off' }] },
          { id: 'speed', label: 'Launches', value: options.speed, choices: [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }] },
          { id: 'filter', label: 'Print filter', value: options.filter, choices: yesNo },
          { id: 'effects', label: 'Effects', value: options.effects, choices: [{ value: 'auto', label: 'Automatic' }, { value: 'full', label: 'Full' }, { value: 'light', label: 'Light' }] },
        ],
        buttons: [
          {
            label: 'Done',
            primary: true,
            onClick: (values) => {
              Object.assign(options, values);
              sharpness.now = 1.5;
              applyOptions();
              sound.play('hit', 0.6, 0);
              then();
            },
          },
        ],
      });
    }

    // ---------------------------------------------------------------- endings
    const summary = () => [
      ['Best rocket', run.stats.best ? R.say(run.stats.best) : 'None'],
      ['Seen from', run.stats.best ? R.place(run.stats.best).replace(/^the /, '') : 'Nowhere'],
      ['Stars', run.stars],
    ];
    function showLost() {
      mode = 'over';
      shopLayer.hidden = true;
      root.dataset.mode = 'over';
      const short = run.target > run.score ? `You needed ${R.say(run.target)} and got to ${R.say(run.score)}. ` : '';
      show({
        kicker: `Round ${R.roundOf(run)}, ${['first', 'second', 'boss'][run.sky % 3]} sky`,
        title: 'The town goes back to bed',
        text: `${short}${run.endless ? 'You had already won, so the neighbours forgive you.' : 'They were promised a show.'}`,
        stats: summary(),
        buttons: [{ label: 'New run', primary: true, onClick: () => again() }, { label: 'Title screen', onClick: showTitle }, { label: 'Quit', onClick: exit }],
      });
    }
    function showWon() {
      mode = 'over';
      root.dataset.mode = 'over';
      const last = run.endless;
      show({
        kicker: last ? 'There is nowhere further to go' : 'All eight rounds cleared',
        title: last ? 'You ran out of numbers' : 'They saw that from the Sun',
        text: last ? 'No target is left that a computer can count to. That really is the end.' : 'You have won. You can stop here, or keep going into endless skies, where the targets run away from you.',
        stats: summary(),
        buttons: [
          !last && {
            label: 'Keep going',
            primary: true,
            onClick: () => {
              R.goOn(run);
              save();
              openShop();
            },
          },
          { label: 'New run', primary: last, onClick: () => again() },
          { label: 'Title screen', onClick: showTitle },
        ].filter(Boolean),
      });
    }
    function again() {
      run = R.newRun();
      save();
      build();
    }

    // ================================================================ keys
    kit.keyboard(signal, (event) => {
      // Without this, the Enter that ends a run would also press the button on the screen it opens.
      if (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space') event.preventDefault();
      if (event.code === 'Escape') {
        if (!overlay.visible) showMenu();
        else if (mode !== 'title' && mode !== 'over') back();
        return;
      }
      if (overlay.visible || event.repeat) return;
      if (mode === 'shop') {
        if (event.code === 'Enter') leaveShop();
        else if (event.code === 'KeyR') restock();
        return;
      }
      if (event.code === 'Enter' || event.code === 'NumpadEnter' || (event.code === 'Space' && mode !== 'build')) {
        go();
        return;
      }
      if (mode !== 'build') return;
      const digit = /^(?:Digit|Numpad)([1-8])$/.exec(event.code);
      if (digit) {
        const card = run.hand[digit[1] - 1];
        if (card) toggleCard(card);
      } else if (event.code === 'KeyD') redraw();
      else if (event.code === 'KeyS') toggleSort();
      else if (event.code === 'Backspace') {
        stack = [];
        selected = null;
        renderTable();
      } else if ((event.code === 'ArrowUp' || event.code === 'ArrowDown') && stack.length) {
        // The first press picks up the top stage; after that the arrows carry it.
        const to = selected == null ? stack.length - 1 : selected + (event.code === 'ArrowUp' ? 1 : -1);
        if (to < 0 || to >= stack.length) return;
        if (selected != null) moveStage(selected, to);
        selected = to;
        renderTable();
      } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        if (!stack.length) return;
        const from = selected == null ? (event.code === 'ArrowLeft' ? stack.length : -1) : selected;
        selected = art.clamp(from + (event.code === 'ArrowRight' ? 1 : -1), 0, stack.length - 1);
        renderTable();
      }
    });

    new ResizeObserver(() => {
      if (signal.aborted) return;
      layout();
      if (mode === 'shop') renderShop();
      else if (run) renderTable();
    }).observe(root);

    applyOptions();
    showTitle();
    loop.start();

    const debug = new URLSearchParams(location.search).has('debug');
    if (debug) {
      window.__boomtown = {
        rules: R,
        world,
        options,
        get run() {
          return run;
        },
        get mode() {
          return mode;
        },
        get stack() {
          return stack;
        },
        /** Drop straight into a run object, for screenshots of late rounds. */
        load(saved) {
          run = saved;
          overlay.hide();
          resume(saved);
        },
        stackCards(cards) {
          stack = cards.map(([r, s]) => run.hand.find((c) => c.r === r && c.s === s)).filter(Boolean);
          renderTable();
        },
        go,
      };
    }

    return () => {
      sound.close();
      if (paper) URL.revokeObjectURL(paper);
      town.release();
      scene.width = scene.height = 1;
      if (debug) delete window.__boomtown;
    };
  },
});
