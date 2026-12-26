// Rally: the workshop, a panel beside the picture (T). It shows what each tyre is doing, and has a slider for every
// number that decides how the car feels. "Copy settings" gives only what was changed, as text, so that numbers found by
// driving can go back into surfaces.js, car.js and driver.js.
//
//   const panel = Rally.makePanel(root, { car, record, signal, storage, onChange });   // record: see contact.js
//   panel.open = true;  panel.frame(driver);  panel.tuned   // true: something differs from the defaults
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const { SURFACES, SPEC, HANDS, shape } = Rally;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const round = (v) => +v.toPrecision(4);

  // [field, label, least, most, step, what it does]
  const TYRE = [
    ['mu', 'Grip', 0.1, 1.4, 0.01, 'How hard the tyre can pull before it slides'],
    ['angle', 'Slip angle', 2, 30, 0.5, 'Degrees where it grips best. Low is sharp, high wants the car sideways'],
    ['slip', 'Wheelspin', 0.03, 0.5, 0.01, 'Wheelspin or locking where it grips best'],
    ['slide', 'Grip in a slide', 0.5, 0.99, 0.01, 'Grip left when it slides far. High is forgiving, low lets go'],
    ['build', 'Bite', 1.5, 3, 0.05, 'How early the grip comes'],
    ['plough', 'Digging in', 0, 0.5, 0.01, 'Drag from pushing loose stuff aside'],
    ['roll', 'Rolling drag', 0, 0.2, 0.002, 'What slows the car on a straight'],
    ['lag', 'Tyre lag', 0.1, 1.2, 0.02, 'Metres before a turn of the wheel is felt'],
    ['rough', 'Bumps', 0, 4500, 10, 'How rough it is'],
  ];
  const CAR = [
    ['tyreSpring', 'Tyre stiffness', 110000, 320000, 2500, 'N/m. Lower tyre pressure makes it softer, and it stays on the ground better'],
    ['power', 'Power', 0.5, 1.6, 0.02, '1 is about 285 hp'],
    ['spring.0', 'Front springs', 15000, 80000, 500, 'N/m at the wheel'],
    ['spring.1', 'Rear springs', 15000, 80000, 500, 'N/m at the wheel'],
    ['bump.0', 'Front bump', 800, 7000, 50, 'Damping as the wheel goes up'],
    ['bump.1', 'Rear bump', 800, 7000, 50, 'Damping as the wheel goes up'],
    ['rebound.0', 'Front rebound', 1200, 9000, 50, 'Damping as the wheel comes down'],
    ['rebound.1', 'Rear rebound', 1200, 9000, 50, 'Damping as the wheel comes down'],
    ['bar.0', 'Front anti-roll bar', 0, 40000, 500, 'Stiffer: less turn-in'],
    ['bar.1', 'Rear anti-roll bar', 0, 40000, 500, 'Stiffer: the tail comes round sooner'],
    ['hold', 'Cornering grip', 0.6, 1.8, 0.05, 'Grip across the tyres, on top of the grip setting (H). Never more than about 1.3 g, or the car falls over'],
    ['bias', 'Brakes at the front', 0.4, 0.85, 0.01, 'Share of the braking. Lower: the tail comes round under braking'],
    ['bite', 'Brake grip', 0.6, 2, 0.05, 'Grip under braking, on top of the brake setting (B). This is what makes the car stop harder'],
    ['brakes', 'Brake power', 2000, 16000, 100, 'Nm. More than the tyres can hold only locks the wheels'],
    ['handbrake', 'Handbrake', 1000, 6000, 100, 'Nm'],
    ['lsd.rear.1', 'Rear diff on power', 0, 0.9, 0.02, ''],
    ['lsd.rear.2', 'Rear diff off power', 0, 0.9, 0.02, 'Higher: steadier when you lift'],
    ['centre', 'Front-to-rear lock', 0, 3000, 50, 'Nm'],
  ];
  const DRIVER = [
    ['reach', 'Steering, slow', 0.4, 2, 0.05, 'How far a held key turns the tyres. 1 is their best'],
    ['fast', 'Steering, fast', 0.3, 2, 0.05, 'The same at 130 km/h'],
    ['quick', 'Hands, slow', 1, 14, 0.2, 'How fast a key turns the wheel'],
    ['calm', 'Hands, fast', 0.5, 14, 0.1, 'The same at 130 km/h'],
    ['back', 'Unwinding', 1, 20, 0.5, 'How fast it comes back when you let go'],
    ['follow', 'Self-centring', 0, 1, 0.01, 'Steering help on Some: how much a slide straightens itself with no key pressed. 0 keeps turning, 1 is the same as Full'],
    ['foresee', 'Catching slides', 0, 0.5, 0.01, 'Seconds the hands think ahead'],
  ];
  const dig = (o, path) => path.split('.').reduce((q, k) => q[k], o);
  const bury = (o, path, v) => {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((q, k) => q[k], o)[last] = v;
  };

  const CORNERS = ['Front left', 'Front right', 'Rear left', 'Rear right'];

  function makePanel(root, { car, record, signal, storage, onChange = () => {} }) {
    const { h } = WorkGames;
    // What the numbers were before anybody touched them. Kept on Rally, because the game can be opened twice.
    const stock = (Rally.stock ||= {
      surfaces: Object.fromEntries(Object.entries(SURFACES).map(([id, s]) => [id, Object.fromEntries(TYRE.map(([k]) => [k, s[k]]))])),
      car: Object.fromEntries(CAR.map(([k]) => [k, dig(SPEC, k)])),
      driver: Object.fromEntries(DRIVER.map(([k]) => [k, HANDS[k]])),
    });
    let tune = storage.get('tune', null) || {};
    // The car reads its own copy of the numbers, so that the defaults stay what they are.
    for (const key of ['spring', 'bump', 'rebound', 'bar']) car.spec[key] = [...SPEC[key]];
    car.spec.lsd = { front: [...SPEC.lsd.front], rear: [...SPEC.lsd.rear] };

    function apply() {
      for (const [id, s] of Object.entries(SURFACES)) shape(Object.assign(s, stock.surfaces[id], (tune.surfaces || {})[id]));
      for (const [k] of CAR) bury(car.spec, k, ((tune.car || {})[k]) ?? stock.car[k]);
      Object.assign(HANDS, stock.driver, tune.driver);
      car.retune();
    }
    const tuned = () => Object.values(tune).some((part) => Object.keys(part).length);
    function put(part, id, k, v) {
      const base = part === 'surfaces' ? stock.surfaces[id][k] : stock[part][k];
      const home = (tune[part] ||= {});
      const own = part === 'surfaces' ? (home[id] ||= {}) : home;
      if (Math.abs(v - base) < 1e-9) delete own[k];
      else own[k] = v;
      if (part === 'surfaces' && !Object.keys(own).length) delete home[id];
      storage.set('tune', tune);
      apply();
      onChange();
    }

    const scope = h('canvas', { class: 'rl-scope', width: 520, height: 330, 'aria-hidden': 'true' });
    const g = scope.getContext('2d');
    // How each tyre was loaded over the last seconds.
    const chart = h('canvas', { class: 'rl-scope', width: 520, height: 252, 'aria-hidden': 'true' });
    const cg = chart.getContext('2d');
    const lists = {};
    const names = {};
    const group = (id, title) => {
      names[id] = h('h3', { class: 'rl-group' }, title);
      lists[id] = h('div', { class: 'rl-sliders' });
      return [names[id], lists[id]];
    };
    const note = h('p', { class: 'rl-note', role: 'status' });
    const say = (text) => {
      note.textContent = text;
    };
    const copied = h('textarea', { class: 'rl-text', rows: '4', readonly: '', hidden: true, 'aria-label': 'Changed settings' });
    const el = h(
      'aside',
      { class: 'rl-panel', hidden: true, 'aria-label': 'Workshop' },
      scope,
      h(
        'div',
        { class: 'rl-tools' },
        h('button', { class: 'rl-btn', type: 'button', onclick: copy }, 'Copy settings'),
        h('button', { class: 'rl-btn', type: 'button', onclick: reset }, 'Put all back'),
      ),
      note,
      copied,
      h('h3', { class: 'rl-group' }, 'On the ground'),
      chart,
      h('p', { class: 'rl-key' }, h('i', { class: 'is-load' }), 'load ', h('i', { class: 'is-rest' }), 'at rest ', h('i', { class: 'is-air' }), 'in the air, last 4 seconds'),
      ...group('surfaces', 'Tyres'),
      ...group('car', 'Car'),
      ...group('driver', 'Hands (keyboard)'),
    );
    root.append(el);
    // A slider or button that keeps the focus would also keep the arrow keys and Space.
    for (const type of ['change', 'pointerup', 'click']) el.addEventListener(type, () => setTimeout(() => el.contains(document.activeElement) && document.activeElement !== copied && document.activeElement.blur(), 0), { signal });

    function slider(part, id, [k, label, min, max, step, title]) {
      const base = part === 'surfaces' ? stock.surfaces[id][k] : stock[part][k];
      const now = part === 'surfaces' ? SURFACES[id][k] : part === 'car' ? dig(car.spec, k) : HANDS[k];
      const value = h('output', { class: 'rl-value' }, String(round(now)));
      const input = h('input', { type: 'range', min, max, step: 'any', value: String(now), 'aria-label': label });
      const row = h('label', { class: 'rl-slider', title: `${title ? `${title}. ` : ''}Normally ${round(base)}. Double-click to put it back.` }, h('span', {}, label), input, value);
      const mark = () => row.classList.toggle('is-changed', Math.abs(+input.value - base) > 1e-6);
      const set = (v) => {
        put(part, id, k, v);
        value.textContent = String(round(v));
        mark();
      };
      input.addEventListener('input', () => {
        // Steps are counted from the normal value, so that it can always be found again.
        const v = base + Math.round((+input.value - base) / step) * step;
        set(clamp(round(v), min, max));
      });
      row.addEventListener('dblclick', () => {
        input.value = String(base);
        set(base);
      });
      mark();
      return row;
    }
    let shown = null;
    function fill() {
      names.surfaces.textContent = `Tyres on ${SURFACES[shown].name.toLowerCase()}`;
      lists.surfaces.replaceChildren(...TYRE.map((t) => slider('surfaces', shown, t)));
    }
    function fillAll() {
      fill();
      lists.car.replaceChildren(...CAR.map((t) => slider('car', null, t)));
      lists.driver.replaceChildren(...DRIVER.map((t) => slider('driver', null, t)));
    }

    async function copy() {
      const text = tuned() ? JSON.stringify(tune, null, 1) : 'Nothing has been changed.';
      copied.value = text;
      copied.hidden = false;
      try {
        await navigator.clipboard.writeText(text);
        say('Copied. The text is also below.');
      } catch {
        copied.select();
        say('Select the text below and copy it.');
      }
    }
    function reset() {
      tune = {};
      storage.set('tune', tune);
      apply();
      fillAll();
      copied.hidden = true;
      say('Everything is back to normal.');
      onChange();
    }

    // ---------------------------------------------------------------- the picture: four tyres, the forces, the pedals
    const HOT = ['#3d8f6f', '#c9a23c', '#cf5b3a'];
    function frame(driver) {
      if (el.hidden) return;
      const id = panel.surface;
      if (id !== shown && SURFACES[id] && !lists.surfaces.contains(document.activeElement)) {
        shown = id;
        fill();
      }
      g.clearRect(0, 0, 520, 330);
      g.lineWidth = 2;
      // Tyres: each stands on six patches, brighter the more load they carry. The colour is the slip: green is below the
      // best slip, red is far past it.
      for (const w of car.wheels) {
        const x = 78 + (w.i % 2) * 104;
        const y = 84 + w.axle * 150;
        g.save();
        g.translate(x, y);
        g.rotate(-w.steer);
        g.strokeStyle = 'rgba(255,255,255,0.35)';
        g.strokeRect(-23, -46, 46, 92);
        g.fillStyle = w.rho < 1 ? HOT[0] : w.rho < 2.5 ? HOT[1] : HOT[2];
        for (let q = 0; q < 6; q++) {
          g.globalAlpha = clamp(w.cells[q] / 1400) ** 0.6;
          if (w.down) g.fillRect(-21 + (q % 3) * 14.5, q < 3 ? -44 : 1, 13, 43);
        }
        g.globalAlpha = 1;
        // the force it puts into the car: up the picture is forwards
        g.strokeStyle = '#fff';
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo((w.fy / 7000) * 80, (-w.fx / 7000) * 80);
        g.stroke();
        g.restore();
        g.fillStyle = '#cfd4d8';
        g.font = '20px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText(w.down ? w.rho.toFixed(1) : 'air', x, y + 68);
      }
      // Forces on the car, in g
      const cx = 372;
      const cy = 102;
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      for (const q of [0.5, 1]) {
        g.beginPath();
        g.arc(cx, cy, 70 * q, 0, 7);
        g.stroke();
      }
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(cx + car.gLat * 70, cy - car.gLong * 70, 7, 0, 7);
      g.fill();
      g.textAlign = 'left';
      g.fillStyle = '#9aa3aa';
      g.fillText('1 g', cx + 76, cy + 6);
      const rows = [
        ['Slide', `${Math.abs((car.slide * 180) / Math.PI).toFixed(0)}°`, null],
        ['Gas', null, car.throttle, driver.gas],
        ['Brake', null, car.brake, driver.stop],
        ['Turbo', null, car.boost],
      ];
      rows.forEach(([label, text, v, asked], i) => {
        const y = 214 + i * 30;
        g.fillStyle = '#9aa3aa';
        g.fillText(label, 268, y);
        g.fillStyle = '#fff';
        if (text) g.fillText(text, 336, y);
        else {
          g.globalAlpha = 0.3;
          g.fillRect(336, y - 13, 160 * clamp(asked ?? 1), 12); // pale: what the keys ask for
          g.globalAlpha = 1;
          g.fillRect(336, y - 13, 160 * clamp(v), 12);
        }
      });
      if (record) strips();
    }

    /** One strip for each tyre: the least and the most load in every fiftieth of a second, and where it left the ground. */
    function strips() {
      const { strips: s } = record;
      const X = 126, WIDE = 310, HIGH = 46, MOST = 3; // of the resting load
      cg.clearRect(0, 0, 520, 252);
      cg.font = '23px system-ui, sans-serif';
      for (let i = 0; i < 4; i++) {
        const base = 50 + i * 64;
        const y = (load) => base - (Math.min(MOST, load / s.rest[i]) / MOST) * HIGH;
        cg.fillStyle = 'rgba(255,255,255,0.18)';
        cg.fillRect(X, y(s.rest[i]), WIDE, 1);
        cg.fillRect(X, base, WIDE, 1);
        for (let j = 1; j < s.span; j++) {
          const k = (s.at + 1 + j) % s.span; // the oldest first; the newest is still being filled
          const low = s.low[i][k];
          if (k === s.at || Number.isNaN(low) || low === Infinity) continue;
          const x = X + (WIDE * j) / s.span;
          const top = y(s.high[i][k]);
          cg.fillStyle = '#338ced';
          if (s.high[i][k] > 0) cg.fillRect(x, top, 1.8, Math.max(2, y(low) - top));
          if (s.air[i][k] > 0) {
            cg.fillStyle = '#dc3c3d';
            cg.fillRect(x, base + 2, 1.8, 6);
          }
        }
        cg.textAlign = 'left';
        cg.fillStyle = '#c6ccd1';
        cg.fillText(CORNERS[i], 4, base - 14);
        cg.textAlign = 'right';
        cg.fillStyle = '#fff';
        cg.fillText(`${Math.floor(record.lately(i) * 100)}%`, 514, base - 14);
      }
    }

    apply();
    shown = 'hardpack';
    fillAll();
    const panel = {
      el,
      surface: shown, // whose sliders to show
      frame,
      get tuned() {
        return tuned();
      },
      /** What was changed with the sliders. */
      get tune() {
        return tune;
      },
      get settings() {
        return tuned() ? JSON.stringify(tune) : 'normal';
      },
      get open() {
        return !el.hidden;
      },
      set open(v) {
        el.hidden = !v;
        root.classList.toggle('has-panel', v);
      },
    };
    return panel;
  }

  Object.assign(Rally, { makePanel });
})();
