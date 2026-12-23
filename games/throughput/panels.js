// Throughput: the cards that open when you click a junction, a road or a building.
// Plain script: adds WorkGames.throughput.createPanels(G), where G is the running game (game.js).
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { clamp } = TP;

  const TURNS = ['L', 'S', 'R'];
  const TURN_NAME = { L: 'left', S: 'ahead', R: 'right' };
  const SIGN_NAME = { major: 'goes first', yield: 'gives way', stop: 'stops' };
  const CAUSE = {
    red: ['Most are waiting at red.', 'Give the busy road longer, or add turn lanes.'],
    gap: ['Most are waiting for a gap.', 'Lights or a roundabout would share it out.'],
    stop: ['Most are held up by the stop sign.', 'Lights or a roundabout let more through.'],
    full: ['The road ahead is full.', 'The real problem is further along.'],
    box: ['Cars are blocking the middle.', 'A roundabout or longer lights help it clear.'],
  };

  TP.createPanels = function (G) {
    const { h, ico, money } = G;
    const el = h('section', { class: 'tp-card tp-panel', hidden: true, 'aria-label': 'Details' });
    let shape = ''; // what the card was last built for
    let live = []; // small updates to run a few times a second
    let phase = 0; // the light phase being edited

    const city = () => G.city;
    const button = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: 'tp-btn ' + cls, onclick, ...extra }, label);
    const svg = (html, cls, box = '0 0 24 24') => {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', box);
      s.setAttribute('class', cls);
      s.innerHTML = html;
      return s;
    };
    const head = (title, sub) => h('header', { class: 'tp-panel__head' }, h('div', {}, h('h2', {}, title), sub), button(ico('close'), () => G.select(null), 'tp-btn--icon', { 'aria-label': 'Close' }));

    /** Everything queuing on the way into a junction: { n, why }. */
    function waiting(N) {
      const by = {};
      let n = 0;
      for (const a of N.arms) {
        if (!a.inLink) continue;
        for (const v of a.inLink.vehicles) {
          if (v.wait < 3) continue;
          n++;
          if (v.why) by[v.why] = (by[v.why] || 0) + 1;
        }
      }
      const why = Object.keys(by).sort((p, q) => by[q] - by[p])[0];
      return { n, why };
    }
    G.waiting = waiting;
    G.causeOf = (N) => CAUSE[waiting(N).why] || null;

    // ================================================================ junctions
    function setControl(id, patch, tag) {
      const plan = TP.copyPlan(city().plan);
      plan.n[id].ctl = Object.assign(plan.n[id].ctl || { type: 'none' }, patch);
      return G.edit({ plan, made: [] }, tag);
    }
    const spin = () => (G.view.eye.yaw * Math.PI) / 180;
    const letter = (i) => 'ABCDE'[i];

    /** The junction from above, turned the way the camera sees it. */
    function sketch(N) {
      const a0 = spin();
      const C = 110;
      const at = (ang, r, lat = 0) => [C + Math.cos(ang) * r - Math.sin(ang) * lat, C + Math.sin(ang) * r + Math.cos(ang) * lat];
      const f = (p) => p.map((v) => v.toFixed(1)).join(' ');
      let road = '';
      let over = '';
      const lights = N.ctl.type === 'lights';
      const P = lights ? N.ctl.phases[phase] : null;
      N.arms.forEach((a, i) => {
        const t = a.ang + a0;
        const w = clamp(a.half * 1.5, 13, 30) * 2;
        road += `<path d="M${f(at(t, 0))}L${f(at(t, 84))}" stroke="#7a6a68" stroke-width="${w}"/>`;
        const [x, y] = at(t, 98);
        if (!lights && N.type !== 'round') {
          const s = a.inLink ? N.ctl.signs[a.key] : null;
          const mark =
            s === 'major' ? '<rect x="-8" y="-8" width="16" height="16" rx="2" transform="rotate(45)" fill="#f7c33c" stroke="#fff" stroke-width="3"/>'
            : s === 'yield' ? '<path d="M-11 -9H11L0 10Z" fill="#fff" stroke="#d2402f" stroke-width="4" stroke-linejoin="round"/>'
            : s === 'stop' ? '<path d="M-5 -12H5L12 -5V5L5 12H-5L-12 5V-5Z" fill="#d2402f" stroke="#fff" stroke-width="2.500"/><path d="M-6 0H6" stroke="#fff" stroke-width="4"/>'
            : '<circle r="5" fill="#b9a48d"/>'; // prettier-ignore
          over += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" ${s ? `data-sign="${a.key}" role="button" tabindex="0" aria-label="Road ${letter(i)} ${SIGN_NAME[s]}. Click to change"` : ''}><circle r="19" fill="transparent"/>${mark}</g>`;
        } else over += `<text x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}" class="tp-sketch__tag">${letter(i)}</text>`;
      });
      if (N.type === 'round') road += `<circle cx="${C}" cy="${C}" r="44" fill="#7a6a68"/><circle cx="${C}" cy="${C}" r="20" fill="#9dbb66"/>`;
      if (lights) {
        const seen = new Set();
        N.arms.forEach((a, i) => {
          if (!a.inLink) return;
          for (const way of a.inLink.next) {
            const key = `${a.key}:${way.turn}`;
            const b = N.arms.find((q) => q.outLink === way.out);
            const t = a.ang + a0;
            const q = b.ang + a0;
            const on = P.moves.includes(key);
            // Traffic keeps left: into the junction on its left side, out on the left of the next road.
            const lat = { L: 19, S: 12, R: 5 }[way.turn] || 12;
            const p0 = at(t, 76, lat);
            const p1 = at(t, 24, lat);
            const p2 = at(q, 24, -10);
            const p3 = at(q, 50, -10);
            const path = `M${f(p0)}C${f(p1)} ${f(p2)} ${f(p3)}`;
            const tip = at(q, 60, -10);
            const l = at(q, 49, -17);
            const r = at(q, 49, -3);
            const label = `From ${letter(i)}, ${TURN_NAME[way.turn]}: ${on ? 'green' : 'red'}`;
            const g = `<g class="tp-move${on ? ' is-on' : ''}" data-move="${key}" ${seen.has(key) ? '' : `role="button" tabindex="0" aria-label="${label}"`}><path class="tp-move__hit" d="${path}"/><path class="tp-move__line" d="${path}"/><path class="tp-move__tip" d="M${f(tip)}L${f(l)}L${f(r)}Z"/></g>`;
            seen.add(key);
            if (on) over += g;
            else over = g + over;
          }
        });
      }
      const s = svg(`<g fill="none">${road}</g><circle cx="${C}" cy="${C}" r="${N.type === 'round' ? 0 : 24}" fill="#7a6a68"/>${over}`, 'tp-sketch', '-12 -12 244 244');
      const act = (e) => {
        const sign = e.target.closest('[data-sign]');
        const move = e.target.closest('[data-move]');
        if (sign) {
          const k = sign.dataset.sign;
          const next = { major: 'yield', yield: 'stop', stop: 'major' }[N.ctl.signs[k]];
          setControl(N.id, { signs: { ...N.ctl.signs, [k]: next } }, 'sign' + N.id);
        } else if (move) {
          const phases = phasesOf(N);
          const list = phases[phase].moves;
          const k = move.dataset.move;
          if (!list.includes(k)) list.push(k);
          else if (list.length > 1) list.splice(list.indexOf(k), 1);
          else return G.toast('Something has to be green');
          setControl(N.id, { phases });
        } else return;
        e.preventDefault();
      };
      s.addEventListener('click', act);
      s.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && act(e));
      return s;
    }
    const phasesOf = (N) => N.ctl.phases.map((p) => ({ dur: p.dur, moves: p.moves.slice() }));

    function phaseRows(N) {
      const list = N.ctl.phases;
      const rows = list.map((p, i) => {
        const bar = h('i');
        live.push(() => {
          const M = city().sim.net.nodes.get(N.id);
          if (!M || M.ctl.type !== 'lights') return;
          const now = M.ph === i;
          bar.style.transform = `scaleX(${now ? clamp(M.lt / p.dur, 0, 1) : 0})`;
        });
        const step = (d) => () => {
          const phases = phasesOf(N);
          phases[i].dur = clamp(phases[i].dur + d, 4, 60);
          phase = i;
          setControl(N.id, { phases }, 'dur' + N.id + i);
        };
        return h(
          'div',
          { class: 'tp-phase' + (i === phase ? ' is-on' : '') },
          button(String(i + 1), () => ((phase = i), build(true)), 'tp-phase__no', { 'aria-label': `Edit phase ${i + 1}`, 'aria-pressed': String(i === phase) }),
          h('span', { class: 'tp-phase__bar' }, bar),
          button(ico('minus'), step(-2), 'tp-btn--icon', { 'aria-label': `Shorten phase ${i + 1}` }),
          h('span', { class: 'tp-phase__dur' }, `${p.dur} s`),
          button(ico('plus'), step(2), 'tp-btn--icon', { 'aria-label': `Lengthen phase ${i + 1}` }),
          button(
            ico('close'),
            () => {
              const phases = phasesOf(N);
              phases.splice(i, 1);
              phase = Math.max(0, Math.min(phase, phases.length - 1));
              setControl(N.id, { phases });
            },
            'tp-btn--icon',
            { 'aria-label': `Remove phase ${i + 1}`, disabled: list.length < 2 },
          ),
        );
      });
      const add = () => {
        const busy = N.arms.filter((a) => a.inLink).sort((a, b) => b.inLink.vehicles.length - a.inLink.vehicles.length)[0];
        const phases = phasesOf(N);
        phases.push({ dur: 8, moves: [...busy.inLink.have].map((t) => `${busy.key}:${t}`) });
        phase = phases.length - 1;
        setControl(N.id, { phases });
      };
      const auto = !(city().plan.n[N.id].ctl || {}).phases;
      return h(
        'div',
        { class: 'tp-phases' },
        h('p', { class: 'tp-soft tp-tip' }, 'The time is the longest a phase stays green. It ends early once its queue has gone, and a phase nobody is waiting for is skipped.'),
        rows,
        h(
          'div',
          { class: 'tp-row' },
          button('Add phase', add, '', { disabled: list.length >= 5 }),
          button('Automatic', () => ((phase = 0), setControl(N.id, { phases: undefined })), '', { disabled: auto }),
        ),
      );
    }

    /** Which way each lane may go. Shown as the driver sees them, left lane first. */
    function laneRows(N) {
      const rows = [];
      N.arms.forEach((a, i) => {
        const L = a.inLink;
        if (!L || N.type === 'round') return;
        const m = L.n + (L.pocket ? 1 : 0);
        if (m < 2 || L.have.length < 2) return;
        const options = TURNS.flatMap((x, p) => [x, ...TURNS.slice(p + 1).map((y) => x + y)]).concat('LSR').filter((o) => [...o].every((t) => L.have.includes(t)));
        const lanes = [];
        for (let k = m - 1; k >= 0; k--) {
          const now = L.arrows[k];
          const works = options.filter((o) => {
            const all = L.arrows.map((q, j) => (j === k ? o : q)).join('');
            return [...L.have].every((t) => all.includes(t));
          });
          const next = works[(works.indexOf(now) + 1) % works.length];
          lanes.push(
            button(
              arrowIcon(now),
              () => {
                const arrows = L.arrows.slice();
                arrows[k] = next;
                G.edit(TP.changeRoad(city().plan, a.key, { [a.atA ? 'ta' : 'tb']: arrows }, city().env), 'arrows' + a.key);
              },
              'tp-lane',
              { disabled: works.length < 2, 'aria-label': `Road ${letter(i)}, lane: ${[...now].map((t) => TURN_NAME[t]).join(' and ')}. Click to change` },
            ),
          );
        }
        rows.push(h('div', { class: 'tp-lanes' }, h('b', {}, letter(i)), lanes));
      });
      return rows.length ? h('div', {}, h('h3', {}, 'Lane arrows'), rows) : null;
    }
    const arrowIcon = (turns) =>
      svg(
        (turns.includes('S') ? '<path d="M12 21V4M8.500 7.500 12 4l3.500 3.500"/>' : '') +
          (turns.includes('L') ? '<path d="M12 21v-6a4 4 0 0 0-4-4H4M7 7.500 3.500 11 7 14.500"/>' : '') +
          (turns.includes('R') ? '<path d="M12 21v-6a4 4 0 0 1 4-4h4M17 7.500 20.500 11 17 14.500"/>' : ''),
        'tp-ico',
      );

    function junction(N) {
      const type = N.type === 'round' ? 'round' : N.ctl.type;
      if (type === 'lights') phase = Math.min(phase, N.ctl.phases.length - 1);
      const kinds = [
        ['none', 'Give way', 'yield'],
        ['stop', 'Stop', 'stop'],
        ['lights', 'Lights', 'lights'],
        ['round', 'Round', 'round'],
      ];
      const count = h('p', { class: 'tp-soft' });
      const cause = h('p', { class: 'tp-cause' });
      live.push(() => {
        const M = city().sim.net.nodes.get(N.id);
        if (!M) return;
        const w = waiting(M);
        count.textContent = w.n ? `${w.n} car${w.n > 1 ? 's' : ''} waiting` : 'Flowing';
        const c = w.n > 3 && CAUSE[w.why];
        cause.hidden = !c;
        if (c) cause.textContent = c.join(' ');
      });
      const tip = { none: 'Click a sign to change who goes first.', stop: 'Click a sign to change who stops.', lights: 'Click arrows to choose what is green in this phase.', round: 'Cars on the roundabout go first.' }[type];
      return [
        head('Junction', count),
        cause,
        h(
          'div',
          { class: 'tp-seg', role: 'group', 'aria-label': 'How this junction works' },
          kinds.map(([id, name, icon]) => button([ico(icon), name], () => type !== id && ((phase = 0), G.edit(TP.setControl(city().plan, N.id, id, city().env))), '', { 'aria-pressed': String(type === id) })),
        ),
        sketch(N),
        h('p', { class: 'tp-soft tp-tip' }, tip),
        type === 'lights' && phaseRows(N),
        laneRows(N),
        heightRow([N.id], N.lv),
      ];
    }

    /** Buttons to raise or lower some points of the roads. */
    function heightRow(nodes, lv) {
      const T = G.tools;
      return h(
        'div',
        { class: 'tp-dir tp-heightrow' },
        h('span', {}, 'Height'),
        button(ico('down'), () => T.raise(-1), 'tp-btn--icon', { 'aria-label': 'Lower', title: 'Lower (Page Down)', disabled: lv <= TP.LEVELS.min }),
        h('b', {}, T.levelName(lv)),
        button(ico('up'), () => T.raise(1), 'tp-btn--icon', { 'aria-label': 'Higher', title: 'Higher (Page Up)', disabled: lv >= TP.LEVELS.max }),
      );
    }

    // ================================================================ roads
    function road(id) {
      const P = city().plan;
      const S = P.s[id];
      const pl = TP.curveOf(P, S);
      const back = -city().priceOf(TP.removeRoad(P, id));
      const count = h('p', { class: 'tp-soft' });
      live.push(() => {
        const R = city().sim.net.roads.get(id);
        if (!R) return;
        const cars = [...(R.fwd ? R.fwd.vehicles : []), ...(R.back ? R.back.vehicles : [])];
        const stuck = cars.filter((v) => v.wait > 3).length;
        count.textContent = `${Math.round(pl.len / 2)} m, ${cars.length} car${cars.length === 1 ? '' : 's'}${stuck ? `, ${stuck} waiting` : ''}`;
      });
      const mid = TP.along(pl, pl.len / 2, {}).ang + spin();
      const change = (patch) => () => G.edit(TP.changeRoad(P, id, patch, city().env));
      const dir = (k, ang, name) => {
        const n = S[k];
        const other = S[k === 'f' ? 'r' : 'f'];
        const arrow = svg('<path d="M4 12h15M13 6l6 6-6 6"/>', 'tp-ico');
        arrow.style.transform = `rotate(${(ang * 180) / Math.PI}deg)`;
        const less = { [k]: n - 1 };
        if (n === 1) less[k === 'f' ? 'pb' : 'pa'] = 0;
        return h(
          'div',
          { class: 'tp-dir' },
          arrow,
          button(ico('minus'), change(less), 'tp-btn--icon', { 'aria-label': `Fewer lanes ${name}`, disabled: !n || (n === 1 && !other) }),
          h('b', {}, n ? `${n} lane${n > 1 ? 's' : ''}` : 'Closed'),
          button(ico('plus'), change({ [k]: n + 1 }), 'tp-btn--icon', { 'aria-label': `More lanes ${name}`, disabled: n >= 3 }),
        );
      };
      const slip = !!(S.sa || S.sb) && !(S.f && S.r);
      const [la, lb] = [TP.nodeLevel(P, S.a), TP.nodeLevel(P, S.b)];
      const shaped = `Drag the round handles to bend it. The arrows at each end raise or lower that end.`;
      const kind = S.free === 'county' ? 'County road' : slip ? 'Slip road' : S.mw ? 'Motorway' : S.lv > 0 || (la > 0 && la === lb) ? 'Bridge' : S.lv < 0 || (la < 0 && la === lb) ? 'Tunnel' : la !== lb ? 'Ramp' : S.f && S.r ? 'Street' : 'One-way street';
      return [
        head(kind, count),
        dir('f', mid, 'this way'),
        dir('r', mid + Math.PI, 'the other way'),
        S.free === 'county' ? h('p', { class: 'tp-soft tp-tip' }, 'The county looks after this road. You can widen it but not move it.') : h('p', { class: 'tp-soft tp-tip' }, slip ? `Traffic merges here without stopping. ${shaped}` : S.mw ? `Fast, with no homes along it. ${shaped}` : shaped),
        S.lv ? heightRow(null, S.lv) : null,
        !slip && button([ico('road'), S.mw ? 'Turn into a street' : 'Turn into a motorway'], change({ mw: S.mw ? null : 1 }), 'tp-btn--wide', S.mw || !TP.grounded(P, S) ? {} : { title: 'Homes along it will have to go' }),
        !S.free && button([ico('demolish'), city().endless ? 'Demolish' : `Demolish, ${money(back)} back`], () => G.edit(TP.removeRoad(P, id)), 'tp-btn--wide'),
      ];
    }

    // ================================================================ buildings
    function place(p) {
      const T = TP.PLACES[p.type];
      const staff = h('dd', {});
      live.push(() => {
        const mine = city().workers.filter((w) => w.place === p);
        const here = mine.filter((w) => w.st === 'work').length;
        staff.textContent = `${mine.length}, ${here} here now`;
      });
      const facts = [['Workers', staff]];
      if (T.visits) facts.push(['Visitors', h('dd', {}, p.type === 'school' ? 'Mostly mornings' : 'All day')]);
      if (T.loads) facts.push(['Lorries', h('dd', {}, p.type === 'farm' ? 'Few, until harvest' : 'All day')]);
      return [
        head(T.name, h('p', { class: 'tp-soft' }, ['', 'Small', 'Medium', 'Large'][p.size])),
        p.linked ? null : h('p', { class: 'tp-cause' }, 'Needs a road from its drive to the rest of town. While it waits, gridlock rises.'),
        h('dl', { class: 'tp-facts' }, facts.map(([k, dd]) => h('div', {}, h('dt', {}, k), dd))),
      ];
    }

    /** A road out of town. */
    function exitCard(e) {
      const wait = h('dd', {});
      live.push(() => (wait.textContent = String(e.wait)));
      return [
        head(`Road from ${e.name}`, h('p', { class: 'tp-soft' }, e.linked ? 'Joined to your town' : 'Not joined up yet')),
        e.linked ? null : h('p', { class: 'tp-cause' }, 'Run one of your roads to its loose end. The cars waiting will come in at once.'),
        h('p', {}, 'It brings in people who work, shop or visit here, and cars and lorries passing through to another road out. Your own lorries can leave by it too.'),
        !e.linked && !e.paid && !city().endless ? h('p', {}, `Joining it earns a ${money(TP.RULES.welcome)} grant.`) : null,
        e.linked ? null : h('dl', { class: 'tp-facts' }, h('div', {}, h('dt', {}, 'Cars waiting'), wait)),
      ];
    }

    // ================================================================ putting it on screen
    function build(force) {
      const sel = G.tools.sel;
      const c = city();
      let key = 'none';
      if (sel) {
        key = `${sel.kind}:${sel.id}:`;
        if (sel.kind === 'place') {
          const p = c.places.find((q) => q.id === sel.id);
          if (p) key += p.size + ':' + p.linked;
          else return G.select(null);
        } else if (sel.kind === 'exit') key += c.exits.some((e) => e.id === sel.id && e.linked);
        else key += Math.round(G.view.eye.yaw / 6);
      }
      if (!force && key === shape && c.plan === built) return undefined;
      const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
      if (key.split(':')[1] !== shape.split(':')[1]) phase = 0;
      shape = key;
      built = c.plan;
      live = [];
      let parts = null;
      if (sel && sel.kind === 'node') {
        const N = c.sim.net.nodes.get(sel.id);
        if (N && N.arms.length > 2) parts = junction(N);
      } else if (sel && sel.kind === 'road' && c.plan.s[sel.id]) parts = road(sel.id);
      else if (sel && sel.kind === 'exit') parts = exitCard(c.exits.find((e) => e.id === sel.id));
      else if (sel && sel.kind === 'place') parts = place(c.places.find((q) => q.id === sel.id));
      el.hidden = !parts;
      el.replaceChildren(...(parts || []).filter((p) => p instanceof Node));
      for (const fn of live) fn();
      if (keep) {
        // Keep the keyboard where it was through a rebuild.
        const again = [...el.querySelectorAll('button, [tabindex]')].find((b) => (b.getAttribute('aria-label') || b.textContent) === keep);
        if (again) again.focus({ preventScroll: true });
      }
      return undefined;
    }
    let built = null;
    return {
      el,
      build,
      tick() {
        build();
        for (const fn of live) fn();
      },
    };
  };
})(window.WorkGames);
