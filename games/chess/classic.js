// Chess, Classic look: a flat board with plain pieces, light enough for any PC. It reads the game through G and
// changes nothing in it.
WorkGames.chess.classic = function classic(G) {
  'use strict';
  const { h, stage } = G;
  const NS = 'http://www.w3.org/2000/svg';
  const FOOT = '<path d="M11 38.5h26V42H11Z"/>';
  const SHAPES = [
    '',
    `<path d="M24 9a6.4 6.4 0 0 1 4.4 11c3.2 1.5 4.3 3 4.3 5h-4.4c.3 5 2 8.2 6 11.5H13.7c4-3.3 5.7-6.5 6-11.5h-4.4c0-2 1.1-3.5 4.3-5A6.4 6.4 0 0 1 24 9Z"/>${FOOT}`,
    `<path d="M16.5 36.5c0-8 7-10.5 7-16.5-3 .8-4.8 3.6-8.2 4.8-2.2.8-4.5-.6-4.3-3 .2-2 3.6-6.2 5.3-9.4 1-1.9 2.9-3.5 4.7-4l.7-4 3.9 3.3c7.6 1 12 7.6 12 16.3 0 5-1 8.5-.8 12.5Z"/><path class="cc-line" d="M20.2 13.8v.1M29 12.5c3 2.5 4.4 6.5 4.3 11.5"/>${FOOT}`,
    `<path d="M24 5a3 3 0 0 1 2.3 4.9c4.7 3.7 7.4 8 7.4 12.6 0 3.2-1.5 5.7-4 7.5H18.3c-2.5-1.8-4-4.3-4-7.5 0-4.6 2.7-8.9 7.4-12.6A3 3 0 0 1 24 5Z"/><path d="M17.5 32h13l2.2 4.5H15.3Z"/><path class="cc-line" d="M24 15.5v9M19.7 19.5h8.6"/>${FOOT}`,
    `<path d="M12 9h5.8v3.8h3.6V9h5.2v3.8h3.6V9H36v8.5l-4 3.7v11l2.8 4.3H13.2L16 32.2v-11l-4-3.7Z"/><path class="cc-line" d="M16 21.2h16M16 32.2h16"/>${FOOT}`,
    `<path d="M8.5 15 14 28l1.6-16.5L21 27l3-18.5L27 27l5.4-15.5L34 28l5.5-13-3.5 18H12Z"/><path d="M12.3 34.5h23.4l.8 2.5h-25Z"/><circle cx="8.5" cy="13" r="2.3"/><circle cx="15.5" cy="9.5" r="2.3"/><circle cx="24" cy="6.8" r="2.3"/><circle cx="32.5" cy="9.5" r="2.3"/><circle cx="39.5" cy="13" r="2.3"/>${FOOT}`,
    `<path d="M22.4 4h3.2v3.2h3.2v3.2h-3.2v4h-3.2v-4h-3.2V7.2h3.2Z"/><path d="M24 17c3.5-4 15-4.6 15 4.2 0 5-5 7.3-5.5 12.3h-19C14 28.5 9 26.2 9 21.2 9 12.4 20.5 13 24 17Z"/><path class="cc-line" d="M24 17v12"/><path d="M13.3 35h21.4l.9 2H12.4Z"/>${FOOT}`,
  ];
  const picture = (v) => {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', '0 0 48 48');
    el.setAttribute('class', `cc-piece cc-piece--${v & 8 ? 'black' : 'white'}`);
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = SHAPES[v & 7];
    return el;
  };

  let flipped = false;
  const squares = new Map();
  const grid = h('div', { class: 'cc-squares' });
  const layer = h('div', { class: 'cc-men' });
  const arrow = document.createElementNS(NS, 'svg');
  arrow.setAttribute('class', 'cc-arrow');
  arrow.setAttribute('viewBox', '0 0 80 80');
  const board = h('div', { class: 'cc-board' }, grid, layer, arrow);
  stage.append(board);
  const col = (s) => (flipped ? 7 - (s & 7) : s & 7);
  const row = (s) => (flipped ? s >> 4 : 7 - (s >> 4));

  function fit() {
    const size = Math.floor(Math.min(stage.clientWidth - 28, stage.clientHeight - 26) / 8) * 8;
    board.style.setProperty('--size', `${Math.max(160, size)}px`);
  }
  const watch = new ResizeObserver(fit);
  watch.observe(stage);
  fit();

  function draw() {
    grid.replaceChildren();
    squares.clear();
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const f = flipped ? 7 - x : x;
        const r = flipped ? y : 7 - y;
        const el = h('div', { class: `cc-sq${(f + r) % 2 ? '' : ' is-dark'}` }, x === 0 ? h('i', { class: 'cc-rank' }, r + 1) : '', y === 7 ? h('i', { class: 'cc-file' }, 'abcdefgh'[f]) : '');
        squares.set((r << 4) | f, el);
        grid.append(el);
      }
    }
  }
  draw();

  const men = new Map(); // id → { el, v, s }
  function put(man) {
    if (man.s < 0) return;
    man.el.style.setProperty('--x', col(man.s));
    man.el.style.setProperty('--y', row(man.s));
  }

  let marked = [];
  return {
    names: ['White', 'Black'],
    icon: picture,
    place(now, animate) {
      layer.classList.toggle('is-moving', animate);
      const seen = new Set();
      for (const { id, v, s } of now) {
        seen.add(id);
        let man = men.get(id);
        if (!man) {
          man = { el: h('div', { class: 'cc-man' }), v: 0, s: -1 };
          men.set(id, man);
          layer.append(man.el);
        }
        if (man.v !== v) {
          man.v = v;
          man.el.replaceChildren(picture(v));
        }
        man.s = s;
        man.el.classList.toggle('is-gone', s < 0);
        man.el.style.transform = '';
        put(man);
      }
      for (const [id, man] of men) {
        if (seen.has(id)) continue;
        man.el.remove();
        men.delete(id);
      }
    },
    marks({ last, picked, targets, check, hint, cursor }) {
      for (const el of marked) el.className = el.className.split(' ').filter((c) => c === 'cc-sq' || c === 'is-dark').join(' ');
      marked = [];
      const mark = (s, name) => {
        const el = squares.get(s);
        if (!el) return;
        el.classList.add(name);
        marked.push(el);
      };
      if (last) last.forEach((s) => mark(s, 'is-last'));
      mark(picked, 'is-picked');
      mark(check, 'is-check');
      mark(cursor, 'is-cursor');
      for (const t of targets) mark(t.s, t.take ? 'is-take' : 'is-target');
      arrow.replaceChildren();
      if (hint) mark(hint.from, 'is-hint');
      if (hint && hint.to >= 0) {
        const [x0, y0, x1, y1] = [col(hint.from), row(hint.from), col(hint.to), row(hint.to)].map((n) => n * 10 + 5);
        const d = Math.hypot(x1 - x0, y1 - y0);
        const [ux, uy] = [(x1 - x0) / d, (y1 - y0) / d];
        arrow.innerHTML = `<line x1="${x0 + ux * 2.5}" y1="${y0 + uy * 2.5}" x2="${x1 - ux * 3.6}" y2="${y1 - uy * 3.6}"/><path d="M${x1} ${y1}L${x1 - ux * 4.4 - uy * 2.4} ${y1 - uy * 4.4 + ux * 2.4}L${x1 - ux * 4.4 + uy * 2.4} ${y1 - uy * 4.4 - ux * 2.4}Z"/>`;
      }
    },
    turn(next) {
      if (next === flipped) return;
      flipped = next;
      marked = [];
      draw();
      layer.classList.remove('is-moving');
      for (const man of men.values()) put(man);
    },
    squareAt(x, y) {
      const box = board.getBoundingClientRect();
      const c = Math.floor(((x - box.left) / box.width) * 8);
      const r = Math.floor(((y - box.top) / box.height) * 8);
      if (c < 0 || c > 7 || r < 0 || r > 7) return -1;
      return flipped ? (r << 4) | (7 - c) : ((7 - r) << 4) | c;
    },
    centre(s) {
      const box = board.getBoundingClientRect();
      return { x: box.left + ((col(s) + 0.5) * box.width) / 8, y: box.top + ((row(s) + 0.5) * box.height) / 8 };
    },
    drag(s, x, y) {
      for (const man of men.values()) {
        const held = s >= 0 && man.s === s;
        man.el.classList.toggle('is-held', held);
        if (!held) continue;
        const box = board.getBoundingClientRect();
        const size = box.width / 8;
        man.el.style.transform = `translate(${x - box.left - size / 2}px, ${y - box.top - size / 2}px) scale(1.12)`;
      }
    },
    on() {},
    remove() {
      watch.disconnect();
      board.remove();
    },
  };
};
