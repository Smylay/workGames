// Hock and Hoof: the drawing board for courses. A plan of the ring where fences are dragged about, with the real ones behind
// it on the sand. What makes a course one that can be ridden is in design.js.
//
//   const board = HockAndHoof.DesignPage(G);
//   board.list                    // the courses kept: [{ id, name, items }]
//   board.course(id)              // one of them, ready to ride, or null
//   board.open(id, back)          // change it; without an id, begin a new one. back: where Done goes
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  const KEEP = 12; // courses

  H.DesignPage = (G) => {
    const { h, overlay, view, jumps, storage, kit } = G;
    const D = H.Design;
    const { wide: W, long: L } = H.RING;
    const list = (storage.get('courses', []) || []).map((c) => D.tidy(c)).filter((c) => c && c.id).slice(0, KEEP);
    const save = () => storage.set('courses', list);
    const slotOf = (d) => `own:${d.id}`;
    const get = (id) => list.find((c) => c.id === id);
    /** Nobody has ridden it now that it is another course. */
    const forget = (d) => {
      for (const x of G.page.yard.horses) if (x.best) delete x.best[slotOf(d)];
      G.page.save();
    };
    const course = (id) => {
      const d = get(id);
      return d ? Object.assign(D.build(d), { id }) : null;
    };
    const newName = () => {
      for (let i = 1; ; i++) {
        const name = i === 1 ? 'My course' : `My course ${i}`;
        if (!list.some((c) => c.name === name)) return name;
      }
    };

    let d = null; // the one on the board
    let was = ''; // as it came
    let made = null; // as it would be ridden
    let picked = 0;
    let back = null;
    let drag = null;
    let late = 0; // a slow look at it is due
    let shown = '';
    const plan = h('canvas', { class: 'hh-board', tabindex: '0', role: 'application', 'aria-label': 'Plan of the ring. Drag the fences. Arrow keys move the picked one, comma and full stop turn it, Delete takes it away' });
    const note = h('p', { class: 'hh-note', role: 'status' });
    const tools = h('div', { class: 'hh-kit' });

    // ---------------------------------------------------------------- drawing
    const scale = () => plan.width / ((L + H.PLAN_PAD) * 2);
    const metres = (e) => {
      const b = plan.getBoundingClientRect();
      const k = b.width / ((L + H.PLAN_PAD) * 2);
      return { x: (e.clientX - b.left - b.width / 2) / k, z: (e.clientY - b.top - b.height / 2) / k, k };
    };
    const handleOf = (it) => {
      const a = D.turnOf(it.q);
      const far = it.double ? H.DOUBLE + 4.4 : 4.4;
      return { x: it.x + Math.cos(a) * far, z: it.z - Math.sin(a) * far };
    };
    function draw() {
      const { fences, path, wrong } = made;
      const bad = new Set(wrong.map((w) => w.item));
      H.plan(plan, { fences, path, horse: { x: made.start.x, z: made.start.z, heading: made.start.h }, marks: fences.map((f, fence) => ({ fence, kind: bad.has(f.item) ? 'knock' : '' })) });
      const it = d.items[picked];
      if (!it) return;
      // the picked one: a ring round it, and a knob to turn it by
      const pen = plan.getContext('2d');
      const px = window.devicePixelRatio / scale();
      const knob = handleOf(it);
      pen.lineWidth = 2 * px;
      pen.strokeStyle = '#2f6b66';
      pen.fillStyle = 'rgba(47, 107, 102, 0.16)';
      for (const f of fences) if (f.item === picked) {
        pen.beginPath();
        pen.arc(f.x, f.z, 3.1, 0, 7);
        pen.fill();
        pen.stroke();
      }
      pen.beginPath();
      pen.moveTo(it.x + (knob.x - it.x) * (it.double ? 0.92 : 0.72), it.z + (knob.z - it.z) * (it.double ? 0.92 : 0.72));
      pen.lineTo(knob.x, knob.z);
      pen.stroke();
      pen.fillStyle = '#2f6b66';
      pen.beginPath();
      pen.arc(knob.x, knob.z, 7 * px, 0, 7);
      pen.fill();
    }
    /** The fences on the sand, and the camera on the picked one. */
    function show() {
      const now = JSON.stringify(d.items);
      if (now !== shown) {
        shown = now;
        jumps.set(made);
      }
      const { start } = made;
      view.place(start.x, start.z, start.h);
      const it = d.items[picked] || { x: 0, z: 0, q: 0 };
      const old = view.orbit;
      // from in front of it or from behind, whichever is further from the rail
      const face = -D.turnOf(it.q) + 0.5;
      const inside = (a) => Math.hypot(it.x / 2 + Math.cos(a) * 9.5, it.z + Math.sin(a) * 9.5);
      const turn = [face, face + Math.PI, face - 1, face + Math.PI - 1].reduce((a, b) => (inside(b) < inside(a) - 0.5 ? b : a));
      view.orbit = { at: [it.x, 0, it.z], far: 9.5, up: 3.2, turn, side: 3, look: 0.8, swing: 0.12, low: 3, fov: 42, glide: 2.2, time: old && old.time };
    }
    const words = () => {
      const bad = made.wrong[0];
      const first = bad && made.fences.findIndex((f) => f.item === bad.item) + 1;
      if (bad) return `Fence ${first}: ${bad.why[0].toLowerCase()}${bad.why.slice(1)}.`;
      if (made.few) return `${made.few} more ${made.few === 1 ? 'fence' : 'fences'}, and it is a course.`;
      const top = Math.max(...made.fences.map((f) => f.h));
      return `It can be ridden. ${made.fences.length} fences up to ${top.toFixed(2)} m, ${Math.round(made.metres)} metres, ${made.allowed} seconds.`;
    };
    /** Something changed. moving: it still is, so only a quick look. */
    function change(moving = false) {
      made = D.build(d, moving);
      late = moving ? 0.25 : 0;
      if (!moving) {
        note.textContent = words();
        note.classList.toggle('is-bad', !made.ready);
        for (const b of document.querySelectorAll('.hh-needs-ready')) b.disabled = !made.ready;
        show();
      }
      draw();
    }
    const alter = (to) => {
      if (!d.items[picked]) return;
      D.place(d, picked, to);
      change();
      fill();
    };

    // ---------------------------------------------------------------- the tools under it
    const button = (label, go, more = {}) => h('button', { type: 'button', class: 'hh-mini', onclick: go, ...more }, label);
    function fill() {
      const it = d.items[picked];
      const active = document.activeElement;
      const keep = tools.contains(active) && active.dataset.k;
      const type = h('select', { 'aria-label': 'Kind of fence', 'data-k': 'type', onchange: (e) => alter({ type: e.target.value }) }, D.TYPES.map((t) => h('option', { value: t }, H.FENCES[t].name)));
      if (it) type.value = it.type;
      const number = it ? made.fences.findIndex((f) => f.item === picked) + 1 : 0;
      const swap = (by) => {
        const n = picked + by;
        [d.items[picked], d.items[n]] = [d.items[n], d.items[picked]];
        picked = n;
        change();
        fill();
      };
      tools.replaceChildren(
        ...(it
          ? [
              h('strong', {}, it.double ? `Fences ${number} and ${number + 1}` : `Fence ${number}`),
              type,
              h('div', { class: 'hh-step', role: 'group', 'aria-label': 'Height' }, button('−', () => alter({ h: it.h - D.STEP }), { 'aria-label': 'Lower', 'data-k': 'low', disabled: it.h <= D.LOW + 0.001 }), h('span', {}, `${it.h.toFixed(2)} m`), button('+', () => alter({ h: it.h + D.STEP }), { 'aria-label': 'Higher', 'data-k': 'high', disabled: it.h >= H.FENCES[it.type].most - 0.001 })),
              h('div', { class: 'hh-step', role: 'group', 'aria-label': 'Turn' }, button('↺', () => alter({ q: it.q + 1 }), { 'aria-label': 'Turn left', 'data-k': 'left' }), h('span', {}, 'Turn'), button('↻', () => alter({ q: it.q - 1 }), { 'aria-label': 'Turn right', 'data-k': 'right' })),
              button('Turn about', () => alter({ q: it.q + D.STEPS / 2 }), { 'data-k': 'about' }),
              button('Double', () => alter({ double: !it.double }), { 'aria-pressed': String(it.double), 'data-k': 'double' }),
              button('Earlier', () => swap(-1), { disabled: picked === 0, 'data-k': 'early' }),
              button('Later', () => swap(1), { disabled: picked === d.items.length - 1, 'data-k': 'late' }),
              button('Take away', takeAway, { 'data-k': 'away' }),
            ]
          : [h('strong', {}, 'No fence picked')]),
        button('Add a fence', another, { class: 'hh-mini is-main', disabled: d.items.length >= D.MOST, 'data-k': 'add' }),
      );
      if (keep) {
        const again = tools.querySelector(`[data-k="${keep}"]:not(:disabled)`);
        if (again) again.focus({ preventScroll: true });
      }
    }
    function takeAway() {
      if (!d.items[picked]) return;
      d.items.splice(picked, 1);
      picked = Math.min(picked, d.items.length - 1);
      change();
      fill();
    }
    function another() {
      let n = D.add(d, kit.randInt(1e6) + 1);
      const lost = n < 0;
      // no place that works: here is one to find a place for
      if (lost) D.place(d, (n = d.items.push({ x: 0, z: 0, q: 0, type: 'upright', h: 0.7, double: false }) - 1), {});
      picked = n;
      change();
      fill();
      if (lost && !made.ready) note.textContent = 'I found no easy place for one more. Drag this one to where it fits.';
    }

    // ---------------------------------------------------------------- the hand
    plan.addEventListener('pointerdown', (e) => {
      const p = metres(e);
      const it = d.items[picked];
      const near = (q, r) => Math.hypot(q.x - p.x, q.z - p.z) < r;
      const grab = 15 / p.k; // about a fingertip
      plan.focus({ preventScroll: true });
      if (it && near(handleOf(it), Math.max(1.4, grab))) drag = { turn: true };
      else {
        let best = null;
        for (const f of made.fences) {
          const off = Math.hypot(f.x - p.x, f.z - p.z);
          if (off < Math.max(3.2, grab) && (!best || off < best.off)) best = { off, f };
        }
        if (!best) return;
        picked = best.f.item;
        const own = d.items[picked];
        drag = { x: own.x - p.x, z: own.z - p.z };
        fill();
        draw();
      }
      try {
        plan.setPointerCapture(e.pointerId);
      } catch { /* the pointer is gone already */ }
      e.preventDefault();
    });
    plan.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = metres(e);
      const it = d.items[picked];
      const before = `${it.x},${it.z},${it.q}`;
      if (drag.turn) D.place(d, picked, { q: (Math.atan2(-(p.z - it.z), p.x - it.x) / (Math.PI * 2)) * D.STEPS });
      else D.place(d, picked, { x: p.x + drag.x, z: p.z + drag.z });
      if (`${it.x},${it.z},${it.q}` !== before) change(true);
    });
    const drop = () => {
      if (!drag) return;
      drag = null;
      change();
      fill();
    };
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) plan.addEventListener(end, drop);
    plan.addEventListener('keydown', (e) => {
      const it = d.items[picked];
      const go = {
        ArrowLeft: () => alter({ x: it.x - 0.5 }), ArrowRight: () => alter({ x: it.x + 0.5 }), ArrowUp: () => alter({ z: it.z - 0.5 }), ArrowDown: () => alter({ z: it.z + 0.5 }),
        Comma: () => alter({ q: it.q + 1 }), Period: () => alter({ q: it.q - 1 }), Delete: takeAway, Backspace: takeAway,
      }[e.code];
      if (!it || !go || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      go();
    });

    // ---------------------------------------------------------------- keeping it
    /** Put it with the others. */
    function keep() {
      if (!d) return;
      const now = JSON.stringify(d.items);
      const old = get(d.id);
      if (!old) {
        // a new one that nobody touched is not worth keeping
        if (now === was && d.untouched) return;
        delete d.untouched;
        list.push(d);
      } else if (now !== was) forget(d);
      was = now;
      save();
    }
    function open(id = null, then = null) {
      if (then) back = then;
      G.stand();
      const old = get(id);
      if (old) d = old;
      else d = { id: `c${Date.now().toString(36)}${kit.randInt(1296).toString(36)}`, untouched: true, ...D.fresh(newName()) };
      was = JSON.stringify(d.items);
      picked = 0;
      page();
    }
    function page() {
      shown = '';
      const name = h('input', { class: 'hh-name', type: 'text', maxlength: '24', value: d.name, 'aria-label': 'Name of the course', autocomplete: 'off', spellcheck: 'false', oninput: (e) => ((d.name = e.target.value.trim() || 'My course'), delete d.untouched) });
      overlay.show({
        content: h('div', { class: 'hh-drawing' }, name, plan, note, tools),
        buttons: [
          { label: 'Ride it', primary: true, onClick: ride },
          { label: 'Done', onClick: done },
          { label: 'Surprise me', onClick: surprise },
          { label: 'Codes', onClick: codes },
          get(d.id) && { label: 'Throw away', onClick: throwAway },
        ].filter(Boolean),
      });
      const first = [...document.querySelectorAll('.kit-overlay .kit-btn')].find((b) => b.textContent === 'Ride it');
      if (first) first.classList.add('hh-needs-ready');
      change();
      fill();
    }
    function done() {
      keep();
      jumps.set(null);
      const go = back || G.practice;
      d = null;
      go();
    }
    function ride() {
      if (!made.ready) return;
      delete d.untouched;
      if (!get(d.id)) was = '';
      keep();
      const { id } = d;
      Object.assign(G.prefs, { what: 'jump', own: id });
      G.savePrefs();
      d = null;
      G.begin('jump');
    }
    function surprise() {
      delete d.untouched;
      const it = D.surprise(1 + kit.randInt(4), 1 + kit.randInt(1e5), d.name);
      d.items = it.items;
      picked = 0;
      change();
      fill();
    }
    function throwAway() {
      overlay.show({
        title: `Throw away ${d.name}?`,
        text: 'The course is gone for good. You can keep its code somewhere first.',
        buttons: [
          { label: 'Keep it', primary: true, onClick: page },
          { label: 'Throw it away', onClick: () => { forget(d); list.splice(list.indexOf(d), 1); save(); if (G.prefs.own === d.id) G.prefs.own = ''; G.savePrefs(); d = null; jumps.set(null); (back || G.practice)(); } },
        ],
      });
    }
    /** To send a course to somebody, or to put in one that was sent. */
    function codes() {
      const text = h('textarea', { class: 'hh-code', rows: '3', spellcheck: 'false', 'aria-label': 'Code' });
      text.value = D.code(d);
      const said = h('p', { class: 'hh-note', role: 'status' }, 'This is the whole course but its name. Send it to somebody, or paste one of theirs over it.');
      overlay.show({
        title: 'Codes',
        content: h('div', {}, text, said),
        buttons: [
          { label: 'Copy', primary: true, onClick() {
            text.select();
            const fine = () => (said.textContent = 'Copied.');
            if (navigator.clipboard) navigator.clipboard.writeText(text.value).then(fine, () => document.execCommand('copy') && fine());
            else if (document.execCommand('copy')) fine();
          } },
          { label: 'Use this code', onClick() {
            const it = D.read(text.value, d.name);
            said.classList.toggle('is-bad', !it);
            if (!it) return void (said.textContent = 'That is not a course. A code begins with HH1 and has to be whole.');
            d.items = it.items;
            delete d.untouched;
            picked = 0;
            return page();
          } },
          { label: 'Back', onClick: page },
        ],
      });
    }

    new ResizeObserver(() => d && made && plan.isConnected && draw()).observe(plan);
    return {
      list, get, course, open, slotOf, full: () => list.length >= KEEP,
      /** Every frame: while a fence is dragged, the slow look at it comes when the hand rests. */
      step(dt) {
        if (!d || !late || (late -= dt) > 0) return;
        late = 0;
        const b = D.build(d);
        made = b;
        note.textContent = words();
        note.classList.toggle('is-bad', !b.ready);
        show();
        draw();
      },
      get design() { return d; },
      get made() { return made; },
      get picked() { return picked; },
    };
  };
})();
