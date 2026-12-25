// Hock and Hoof: the yard on screen. Choosing a horse and a job, the end of a day, shows and prizes. The rules are in
// yard.js; this only asks them and says what they answer.
//
//   const page = HockAndHoof.YardPage(G);
//   page.open();                     // go to the yard
//   page.yard, page.save()           // the yard itself, and keeping it
//   page.JOBS[id] = { …how a job is started from the yard }
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});

  H.YardPage = (G) => {
    const { h, kit, view, overlay, storage, prefs } = G;
    const { Yard } = H;
    const Coats = window.HorseCoats;
    let yard = Yard.open(storage.get('yard', null), kit.randInt(1e6) + 1, storage.get('horses', null));
    const save = () => storage.set('yard', yard);
    const find = (id) => yard.horses.find((x) => x.id === id);
    let who = null; // the horse being looked at
    let news = null; // what there is to tell this morning
    const Cap = (t) => t[0].toUpperCase() + t.slice(1);
    const brushed = {}; // coats as the brush left them today, by horse: { day, data }
    /** What a horse looks like today: as it was left, if it was groomed, or as mud and shine say. */
    const coat = (x) => {
      const b = brushed[x.id];
      return { ...Yard.coat(x, yard.day), data: b && b.day === yard.day ? b.data : undefined };
    };
    const wear = () => {
      const t = Yard.TACK.find((x) => x.id === yard.tack) || Yard.TACK[0];
      view.paint.tack(t.pad, t.trim);
    };

    // ================================================================ small pieces
    const RIBBON = { 1: ['#b93f26', '#8c2a18'], 2: ['#35638c', '#234867'], 3: ['#dba63e', '#a87520'] };
    /** A rosette for first, second or third place. */
    function rosette(place, size = 46) {
      const [a, b] = RIBBON[place];
      const frill = Array.from({ length: 16 }, (_, i) => {
        const t = (i / 16) * Math.PI * 2;
        return `<circle cx="${(32 + Math.cos(t) * 19).toFixed(1)}" cy="${(27 + Math.sin(t) * 19).toFixed(1)}" r="6.2"/>`;
      }).join('');
      const el = h('span', { class: 'hh-rosette', role: 'img', 'aria-label': ['', 'First', 'Second', 'Third'][place] });
      el.innerHTML = `<svg viewBox="0 0 64 84" width="${size}" height="${Math.round((size * 84) / 64)}" aria-hidden="true"><path d="M24 40 16 80l9-6 6 8 4-38z" fill="${b}" stroke="#2b2320" stroke-width="2"/><path d="m40 40 8 40-9-6-6 8-3-38z" fill="${a}" stroke="#2b2320" stroke-width="2"/><g fill="${a}" stroke="#2b2320" stroke-width="2">${frill}</g><circle cx="32" cy="27" r="19" fill="${a}"/><circle cx="32" cy="27" r="13.5" fill="#f8eed8" stroke="#2b2320" stroke-width="2"/><text x="32" y="34" text-anchor="middle" font-family="Hoof Display, Georgia, serif" font-size="20" fill="#2b2320">${place}</text></svg>`;
      return el;
    }
    const STATS = [['trust', 'Trust'], ['schooling', 'Schooling'], ['fitness', 'Fitness'], ['shine', 'Shine']];
    const pct = (v) => Math.round(v * 100);
    const stat = (name, v) => h('div', { class: 'hh-stat' }, h('span', {}, name), G.bar(v), h('b', {}, pct(v)));
    /** What a job did: the bars that moved, with how far. */
    const gains = (list) =>
      list.length
        ? h('div', { class: 'hh-gains' }, list.map((d) => {
            const by = pct(d.to) - pct(d.from);
            return h('div', { class: 'hh-stat' }, h('span', {}, STATS.find(([k]) => k === d.what)[1]), h('div', { class: 'hh-bar' }, h('i', { class: 'is-new', style: `width: ${pct(d.to)}%` }), h('i', { style: `width: ${pct(d.from)}%` })), h('b', {}, `${by > 0 ? '+' : ''}${by}`));
          }))
        : null;

    // ---------------------------------------------------------------- the strip along the top
    const dayName = h('strong');
    const pips = h('span', { class: 'hh-pips', role: 'img' });
    const showIn = h('span');
    const wins = h('button', { type: 'button', class: 'hh-wins', onclick: () => board() });
    const strip = h('div', { class: 'hh-day', hidden: true }, h('div', {}, dayName, showIn), pips, wins);
    G.root.append(strip);
    function tellDay() {
      const gap = (Yard.SHOW - (yard.day % Yard.SHOW)) % Yard.SHOW;
      const n = Yard.left(yard);
      dayName.textContent = `Day ${yard.day}`;
      showIn.textContent = gap === 0 ? 'Show day' : gap === 1 ? 'Show tomorrow' : `Show in ${gap} days`;
      pips.hidden = gap === 0;
      pips.setAttribute('aria-label', `${n} ${n === 1 ? 'job' : 'jobs'} left today`);
      pips.replaceChildren(...Array.from({ length: Yard.JOBS }, (_, i) => h('i', { class: i < n ? '' : 'is-done' })), h('em', {}, n ? `${n} ${n === 1 ? 'job' : 'jobs'} left` : 'Day done'));
      const all = Yard.rosettes(yard);
      wins.replaceChildren(rosette(1, 22), h('b', {}, all), h('span', {}, all === 1 ? 'rosette' : 'rosettes'));
      strip.hidden = false;
    }

    // ================================================================ the scene
    const rides = () => Yard.inStalls(yard);
    const inField = () => yard.horses.filter((x) => Yard.stageOf(x, yard.day) !== 'working');
    const part = (x, at, tack = 'collar') => ({ id: x.id, genes: x.genes, seed: x.seed, age: x.visiting ? x.years : Yard.ageOf(x, yard.day), tack, x: at.x, z: at.z, h: at.h, coat: x.visiting ? null : coat(x) });
    let staged = '';
    let extra = null; // somebody else to show beside the horse looked at: a stallion on a visit
    /** The horse stands in the yard, or in the field, with one or two others near it. */
    function stage() {
      const key = `${who.id} ${yard.day} ${yard.horses.length} ${who.retired} ${who.out} ${who.mud} ${who.shine} ${extra ? extra.id : ''}`;
      if (key === staged && G.scene === 'yard') return;
      staged = key;
      G.scene = 'yard';
      G.jumps.set(null);
      view.arena.setTest(null);
      const list = rides();
      view.barn.names(list.map((x) => x.name));
      view.barn.bunting(Yard.isShow(yard.day));
      const i = list.indexOf(who);
      if (extra) {
        // the two of them nose to nose in the field
        view.cast([part(who, { x: 3.4, z: 27.2, h: 2.95 }), part(extra, { x: 0.1, z: 28.4, h: 0.12 })]);
        view.orbit = { far: 11.4, up: 2.2, turn: -1.4, side: 0.9, look: 1.1, swing: 0.06, low: 2.6 };
      } else if (i >= 0) {
        const near = [i - 1, i + 1, i - 2, i + 2].filter((k) => list[k]).slice(0, 2);
        const at = view.barn.stall(i).out;
        view.cast([part(who, at), ...near.map((k) => part(list[k], view.barn.stall(k).in))]);
        view.orbit = { far: 9.4, up: 2.05, turn: 3.0, side: 2.0, look: 1.3, swing: 0.07, low: 2.3 };
      } else {
        // the field runs along the far side of the ring
        // a foal and its mother go together
        const [foal, dam] = [H.Family.atFoot(yard, who), who.from && find(who.from.dam.id)];
        const small = Yard.ageOf(who, yard.day) < 1;
        const kin = [foal, small && dam].filter(Boolean);
        const others = [...kin, ...inField().filter((x) => x !== who && !kin.includes(x))].slice(0, 2);
        const spots = [{ x: 3, z: 27, h: 2.75 }, kin.length ? { x: small ? 1.4 : 3.6, z: small ? 28.9 : 25.6, h: 2.95 } : { x: -3.6, z: 32.5, h: 0.6 }, { x: 8.6, z: 34, h: 3.6 }];
        view.cast([who, ...others].map((x, k) => part(x, spots[k])));
        view.orbit = { far: small ? 7.4 : 8.6, up: small ? 1.7 : 2.1, turn: -1.35, side: small ? 1.7 : 1.9, look: small ? 0.85 : 1.05, swing: 0.1, low: 2.3 };
      }
      view.cut = true;
      idle.length = 0;
    }
    const idle = [];
    /** Horses with nothing to do: they look about, rest a leg, and graze if there is grass. */
    function live(dt) {
      const out = who && (extra || Yard.stageOf(who, yard.day) !== 'working');
      view.actors.forEach(({ horse }, i) => {
        const me = (idle[i] = idle[i] || { wait: 0.5 + i, look: 0 });
        if ((me.wait -= dt) < 0) {
          me.wait = 2 + Math.random() * 5;
          me.look = (Math.random() - 0.5) * (i ? 34 : 22);
          me.graze = out && Math.random() < (i ? 0.75 : 0.4);
        }
        Object.assign(horse.ask, { speed: 0, turn: 0, rest: !out, graze: !!me.graze, look: me.graze ? 0 : me.look });
        horse.step(dt);
      });
    }

    // ================================================================ the panel
    const bestOf = (x) => x.best || {};
    /** The names along the top of the panel: a horse in each stall, and the ones in the field. */
    function picker() {
      const box = h('div', { class: 'hh-stalls', role: 'group', 'aria-label': 'Horses' });
      const put = (x, where) => h('button', { type: 'button', class: `hh-stall is-${where}`, 'aria-pressed': String(x === who), onclick: () => choose(x) }, x.name);
      const list = rides();
      box.append(...list.map((x) => put(x, 'in')));
      const caller = H.Family.free(yard) && page.empty && page.empty(); // somebody who would like the empty one
      for (let i = list.length; i < Yard.stalls(yard); i++) {
        if (caller && i === list.length) box.append(h('button', { type: 'button', class: 'hh-stall is-new', onclick: caller.go }, `Meet ${caller.name}`));
        else box.append(h('span', { class: 'hh-stall is-empty' }, 'Empty'));
      }
      const out = inField();
      return [box, out.length > 0 && h('div', { class: 'hh-stalls is-field', role: 'group', 'aria-label': 'In the field' }, out.map((x) => put(x, 'out')))];
    }
    function about(x) {
      const s = Yard.stageOf(x, yard.day);
      return `${Coats.name(x.genes, Yard.ageOf(x, yard.day))} ${Yard.sexOf(x, yard.day)}, ${Yard.ageText(x, yard.day)}${s === 'retired' ? ', retired' : ''}`;
    }
    /** How each job is started from the yard: line(horse) says what it will be today, go(horse, job) starts it. */
    const JOBS = {
      flat: {
        line: (x) => `${H.GRADES[Yard.gradeFor(x)].name}. ${Yard.WORK.flat.line}`,
        go: (x, job) => G.begin('ring', { grade: Yard.gradeFor(x) }, job),
      },
      jump: {
        line: (x) => `${H.LEVELS[Yard.levelFor(x)].name}, up to ${H.LEVELS[Yard.levelFor(x)].to.toFixed(2)} m. ${Yard.WORK.jump.line}`,
        go: (x, job) => G.begin('jump', { course: H.makeCourse({ level: Yard.levelFor(x), seed: (yard.seed + yard.day * 97 + yard.done.length * 13) % 1e6, name: 'today\'s course' }) }, job),
      },
    };
    JOBS.music = {
      line: (x) => `${H.Music.LEVELS[Yard.gradeFor(x)].name}. ${Yard.WORK.music.line}`,
      go: (x, job) => G.begin('music', { level: Yard.gradeFor(x) }, job),
    };
    JOBS.hack = {
      line: () => {
        const open = Yard.trails(yard);
        return open.length > 1 ? `${open.length} trails to choose from. ${Yard.WORK.hack.line}` : `${H.TRAILS[open[0]].name}. ${Yard.WORK.hack.line}`;
      },
      go(x, job) {
        const ride = (trail) => G.begin('hack', { trail, seed: yard.seed + yard.day * 31 + yard.done.length }, job);
        const open = Yard.trails(yard);
        if (open.length < 2) return ride(open[0]);
        overlay.show({
          title: 'Which way?',
          content: h('div', { class: 'hh-jobs' }, Object.entries(H.TRAILS).map(([id, T]) => h('button', { type: 'button', class: 'hh-job', disabled: !open.includes(id), onclick: () => ride(id) }, h('strong', {}, T.name), h('em', {}, open.includes(id) ? H.found(G, id) : `at ${T.at} rosettes`), h('span', {}, T.line)))),
          buttons: [{ label: 'Back', onClick: draw }],
        });
      },
    };
    const brushes = (x) => ({ horse: { ...x, age: Yard.ageOf(x, yard.day) }, seed: Yard.coat(x, yard.day).seed });
    JOBS.groom = {
      line: (x) => (x.mud < 0.25 && x.shine > 0.6 ? 'Hardly a mark on it: this will not take long' : x.mud > 0.6 ? 'It has been rolling. Get the mud off' : Yard.WORK.groom.line),
      go: (x, job) => G.begin('groom', brushes(x), job),
    };
    JOBS.trust = {
      line: (x) => (x.learnt >= 4 ? 'It follows you anywhere. Lead it a little further' : `Next: ${H.Trust.STAGES[H.Trust.aimOf(x)].name}`),
      go: (x, job) => {
        const as = (q) => ({ ...q, bold: q.talent.bold, age: Yard.ageOf(q, yard.day), coat: coat(q) });
        // its mother, or whoever else is out there with it
        const other = (x.from && find(x.from.dam.id)) || inField().find((q) => q !== x && Yard.ageOf(q, yard.day) >= 1);
        G.begin('trust', { foal: as(x), other: other && as(other), seed: yard.seed + yard.day * 37 + yard.done.length }, job);
      },
    };
    /** A groom is over: what came of it. */
    function groomed(x, result) {
      if (result.likes) x.likes = result.likes;
      brushed[x.id] = { day: yard.day, data: result.coat };
      return Yard.train(x, 'groom', result.quality, yard.day, { mud: result.mud });
    }
    /** A job in the day: what the ride is told, and what happens after it. */
    function work(x, id) {
      return {
        horse: x,
        kind: 'day',
        title: `${Yard.WORK[id].name}, ${x.name}`,
        leave: { label: 'Back to the yard', go: () => open(x.id) },
        done(result) {
          if (id === 'trust') x.learnt = Math.max(x.learnt || 0, result.reached);
          const did = id === 'groom' ? groomed(x, result) : Yard.train(x, id, result.quality, yard.day);
          yard.done.push({ horse: x.id, job: id });
          if (result.best) Object.assign(x.best, result.best);
          save();
          return { extra: gains(did), button: { label: 'Back to the yard', onClick: () => open(x.id) } };
        },
      };
    }

    /** The jobs of today. field: only those that can be done with a horse that is not ridden. */
    function jobs(field = false) {
      return h('div', { class: 'hh-jobs' }, Object.keys(Yard.WORK).filter((id) => yard.offers.includes(id) && JOBS[id] && (!field || Yard.WORK[id].who) && (!Yard.WORK[id].young || Yard.ageOf(who, yard.day) < Yard.GROWN)).map((id) => {
        const why = Yard.cannot(yard, who, id);
        return h('button', { type: 'button', class: 'hh-job', disabled: !!why, onclick: () => JOBS[id].go(who, work(who, id)) }, h('strong', {}, Yard.WORK[id].name), h('em', {}, why || (Yard.isFree(yard, id) ? `${Yard.WORK[id].what}, on top of your ${Yard.JOBS === 3 ? 'three' : Yard.JOBS} jobs` : Yard.WORK[id].what)), h('span', {}, JOBS[id].line(who)));
      }));
    }
    let level = 0; // the show picked
    function shows() {
      if (!level || level > yard.level) level = yard.level;
      const L = Yard.LEVEL[level];
      return h(
        'div',
        { class: 'hh-shows' },
        yard.level > 1 && h('div', { class: 'hh-tabs' }, Yard.LEVELS.filter((l) => l <= yard.level).map((l) => h('button', { type: 'button', class: 'hh-tab', 'aria-pressed': String(l === level), onclick: () => ((level = l), draw()) }, Yard.LEVEL[l].short))),
        h('h3', {}, L.name),
        h('p', {}, L.line),
        h('p', { class: 'hh-soft' }, `Classes: ${Yard.classesOf(level, yard.day).map((c) => Yard.CLASS[c].toLowerCase()).join(', ')}. ${level === yard.level && level < 4 ? 'Finish in the top three to open the next show.' : ''}`),
      );
    }

    function draw() {
      extra = null;
      for (const f of FIRST) if (f()) return;
      if (!who || !find(who.id)) who = rides()[0] || yard.horses[0];
      stage();
      tellDay();
      const show = Yard.isShow(yard.day);
      const s = Yard.stageOf(who, yard.day);
      const able = s === 'working' && !(show && Yard.cannotShow(yard, who));
      const age = Yard.ageOf(who, yard.day);
      const buttons = [];
      if (show) {
        if (able) buttons.push({ label: `Take ${who.name}`, primary: true, onClick: () => goShow(level) });
        buttons.push({ label: 'Skip the show', onClick: () => night() });
      } else buttons.push({ label: Yard.left(yard) ? 'End the day early' : 'End the day', primary: !Yard.left(yard), onClick: () => night() });
      buttons.push({ label: 'More', onClick: more });
      overlay.show({
        content: h(
          'div',
          { class: 'hh-yard' },
          news && h('ul', { class: 'hh-news' }, news.map((n) => h('li', {}, n))),
          picker(),
          h('h2', { class: 'kit-title' }, who.name),
          h('p', { class: 'hh-about' }, about(who), who.foal && `. In foal to ${who.foal.sire.name}, due ${who.foal.due - yard.day === 1 ? 'tomorrow' : `in ${who.foal.due - yard.day} days`}`, who.likes && `. Loves having ${H.PLACES[who.likes].name} brushed`),
          s === 'working' || s === 'retired' || s === 'out' ? h('div', { class: 'hh-stats' }, STATS.map(([k, name]) => stat(name, who[k]))) : null,
          show && !able && h('p', { class: 'hh-news' }, `${Yard.cannotShow(yard, who)}. Pick another horse to take to the show.`),
          show ? shows() : s === 'working' ? jobs() : h('div', { class: 'hh-idle' }, h('p', {}, idleLine(who, s)), ...PANELS.map((f) => f(who, s)).filter(Boolean), jobs(true)),
          h('div', { class: 'hh-links' }, [
            ...LINKS.flatMap((f) => f(who, s)),
            ...(!show && s === 'working' && age >= Yard.REST ? [[`Retire ${who.name} to the field`, () => retire(who)]] : []),
          ].map(([label, go]) => h('button', { type: 'button', class: 'hh-link', onclick: go }, label))),
        ),
        buttons,
      });
      const at = document.activeElement;
      if (!at || !at.classList.contains('btn--primary')) overlay.el.querySelector('.hh-stall[aria-pressed="true"]').focus({ preventScroll: true });
    }
    const FIRST = []; // things that come before the yard is shown: each says whether it has taken the screen
    const PANELS = []; // more to say about a horse in the field
    const LINKS = []; // small links under the jobs: (horse, stage) => [[label, what it does], …]
    const idleLine = (x, s) => (s === 'retired' ? 'Retired, with nothing to do but eat and be admired.' : s === 'out' ? 'Living in the field for now. It cannot be ridden from there.' : s === 'foal' ? 'Out in the field, learning what legs are for.' : `Growing up in the field. Old enough to ride at ${Yard.GROWN}.`);

    function retire(x) {
      overlay.show({
        title: `Retire ${x.name}?`,
        text: `${x.name} will live in the field from now on, and cannot be ridden again. It leaves a stall free. Horses that stay at work retire by themselves at ${Yard.OLD}.`,
        buttons: [
          { label: `Retire ${x.name}`, primary: true, onClick: () => ((x.retired = true), save(), draw()) },
          { label: 'Not yet', onClick: draw },
        ],
      });
    }
    function choose(x) {
      who = x;
      prefs.horse = x.id;
      G.savePrefs();
      draw();
    }

    // ================================================================ night
    const NEWS = {
      grown: (x) => `${x.name} is ${Yard.GROWN} and has come in from the field. Time to be ridden.`,
      yearling: (x) => `${x.name} is a year old today.`,
      retired: (x) => `${x.name} is ${Yard.OLD} and has retired to the field.`,
    };
    function night() {
      const told = Yard.endDay(yard);
      news = told.map((n) => NEWS[n.kind] && NEWS[n.kind](find(n.horse), n)).filter(Boolean);
      for (const id in brushed) delete brushed[id];
      if (!news.length) news = null;
      save();
      level = 0;
      const veil = h('div', { class: 'hh-night' }, h('strong', {}, `Day ${yard.day}`), h('span', {}, Yard.isShow(yard.day) ? 'Show day' : ''));
      G.root.append(veil);
      setTimeout(() => veil.remove(), 1500);
      draw();
      news = null;
    }

    // ================================================================ shows
    const nameOf = (id) => (id === 'me' ? 'You' : Yard.RIVALS.find((r) => r.id === id).name);
    const horseOf = (id, s) => (id === 'me' ? find(s.horse).name : Yard.RIVALS.find((r) => r.id === id).horse);
    const scoreOf = (kind, r) => (kind === 'jump' ? `${r.faults === 0 ? 'clear' : r.faults === 1 ? '1 fault' : `${r.faults} faults`}, ${r.time.toFixed(1)} s` : `${r.score}%`);
    const table = (rows, s, last) =>
      h('div', { class: 'hh-list', tabindex: '0' }, h('table', { class: 'hh-places' }, h('tbody', {}, rows.map((r) => h('tr', { class: r.id === 'me' ? 'is-me' : '' }, h('td', {}, r.place), h('td', {}, nameOf(r.id)), h('td', {}, horseOf(r.id, s)), h('td', {}, last(r)))))));

    function goShow(l) {
      const s = Yard.show(yard, l);
      s.horse = who.id;
      strip.hidden = true;
      enter(s);
    }
    /** Before a class: what it is, and what there is to beat. She rides last. */
    function enter(s) {
      const c = s.classes[s.at];
      const x = find(s.horse);
      G.stand(x, true);
      if (c.kind === 'jump') c.course = c.course || H.makeCourse({ level: c.level, seed: c.seed, name: s.name });
      const allowed = c.course && c.course.allowed;
      const so = Yard.rank(c.kind, c.kind === 'jump' ? { faults: 1e6, time: 0 } : { score: -1 }, Yard.rivalsIn(c.kind, s.level, c.seed, allowed, s.ease)).filter((r) => r.id !== 'me');
      const [top] = so;
      const target = c.kind === 'jump' ? (top.faults ? `${top.faults - 1 ? `${top.faults - 1} faults or fewer` : 'a clear round'}` : `a clear round under ${top.time.toFixed(1)} seconds`) : `${top.score}% or better`;
      const go = () => {
        return CLASSES[c.kind](x, c, ride);
      };
      const ride = {
        horse: x,
        kind: 'show',
        title: `${s.name}: ${c.name.toLowerCase()}`,
        leave: { label: c.kind === 'turnout' ? 'Stop there' : 'Give up this class', go: () => finish(c.kind === 'jump' ? { faults: 99, time: 0 } : { score: c.kind === 'turnout' ? Yard.turnout(x) : 0 }) },
        done(result) {
          if (c.kind === 'turnout') {
            groomed(x, result);
            return { button: { label: 'Go before the judge', onClick: () => finish({ score: Yard.turnout(x) }) } };
          }
          if (result.best) Object.assign(x.best, result.best);
          return { button: { label: 'See the results', onClick: () => finish(c.kind === 'jump' ? { faults: result.faults, time: result.time } : { score: result.score }) } };
        },
      };
      const finish = (mine) => {
        Yard.judged(s, s.at, mine, allowed);
        placed(s);
      };
      overlay.show({
        title: c.name,
        text: `${s.name}, class ${s.at + 1} of ${s.classes.length}. ${c.kind === 'turnout' ? 'No riding: the judge wants a clean horse with a shine on it.' : 'You ride last.'}`,
        content: h('div', { class: 'hh-sheet' }, table(so, s, (r) => scoreOf(c.kind, r)), h('p', { class: 'hh-beat' }, 'To win: ', h('b', {}, target))),
        buttons: [
          { label: c.kind === 'turnout' ? `Groom ${x.name} first` : 'Ride', primary: true, onClick: go },
          c.kind === 'turnout' ? { label: 'Go as you are', onClick: ride.leave.go } : { label: 'Miss this class', onClick: ride.leave.go },
        ],
      });
    }
    const CLASSES = {
      turnout: (x, c, ride) => G.begin('groom', brushes(x), ride),
      flat: (x, c, ride) => G.begin('ring', { grade: c.grade }, ride),
      music: (x, c, ride) => G.begin('music', { level: c.grade }, ride),
      jump: (x, c, ride) => G.begin('jump', { course: c.course }, ride),
    };
    const PLACE = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Last'];
    function placed(s) {
      const c = s.classes[s.at];
      const { place } = c.table.find((r) => r.id === 'me');
      G.stand(find(s.horse), true);
      G.sound.mark(place <= 3 ? 9 : 5);
      s.at++;
      overlay.show({
        title: `${PLACE[place]} place`,
        content: h('div', { class: 'hh-sheet' }, h('div', { class: 'hh-prizes' }, place <= 3 && rosette(place, 58), h('p', {}, h('strong', {}, c.name), h('br'), place === 1 ? 'Nobody did better.' : `${nameOf(c.table[0].id)} won.`)), table(c.table, s, (r) => (r.faults === 99 || (r.id === 'me' && c.mine.score === 0) ? 'did not finish' : scoreOf(c.kind, r)))),
        buttons: [{ label: s.at < s.classes.length ? `Next: ${s.classes[s.at].name.toLowerCase()}` : 'The prizegiving', primary: true, onClick: () => (s.at < s.classes.length ? enter(s) : prizes(s)) }],
      });
    }
    function prizes(s) {
      const x = find(s.horse);
      const r = Yard.settle(yard, s);
      save();
      const lines = [];
      if (r.opened) lines.push(`${Yard.LEVEL[yard.level].name} is open to you now.`);
      if (r.stall) lines.push(`Another stall is ready: you have ${Yard.stalls(yard)}.`);
      for (const t of r.tack) lines.push(`New tack: ${t.name.toLowerCase()}.`);
      for (const id of r.trails) lines.push(`A new trail to ride out on: ${H.TRAILS[id].name}.`);
      G.stand(x, true);
      G.sound.mark(r.place <= 3 ? 10 : 6);
      overlay.show({
        title: r.place === 1 ? 'Champion of the show' : r.place <= 3 ? `${PLACE[r.place]} overall` : 'A day out',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('div', { class: 'hh-prizes' }, r.won.map((w) => h('figure', {}, rosette(w.place, 52), h('figcaption', {}, w.name))), !r.won.length && h('p', {}, s.level === yard.level ? `No rosettes this time. ${x.name} is a little wiser for it.` : 'No rosettes this time.')),
          table(r.table, s, (q) => `${q.score} points`),
          lines.length > 0 && h('ul', { class: 'hh-news' }, lines.map((l) => h('li', {}, l))),
        ),
        buttons: [{ label: 'Home to the yard', primary: true, onClick: () => ((who = x), G.home(), night()) }],
      });
    }

    // ================================================================ rosettes, tack and the rest
    function board() {
      const n = Yard.rosettes(yard);
      const next = Yard.STALL_AT.find((a) => a > n);
      const count = (p) => h('figure', {}, rosette(p, 48), h('figcaption', {}, String(yard.rosettes[p] || 0)));
      overlay.show({
        title: 'Rosettes and tack',
        content: h(
          'div',
          { class: 'hh-board' },
          h('div', { class: 'hh-prizes' }, [1, 2, 3].map(count)),
          h('p', {}, (() => {
            const id = Object.keys(H.TRAILS).find((t) => H.TRAILS[t].at > n);
            return id ? `${H.TRAILS[id].name}, the next trail, opens at ${H.TRAILS[id].at} rosettes.` : 'Every trail is open.';
          })()),
          h('p', {}, next ? `${next - n} more ${next - n === 1 ? 'rosette' : 'rosettes'} for the next stall. You have ${Yard.stalls(yard)}.` : `All ${Yard.stalls(yard)} stalls are yours.`),
          h('div', { class: 'hh-tack', role: 'radiogroup', 'aria-label': 'Tack' }, Yard.TACK.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(yard.tack === t.id), disabled: n < t.at, onclick: () => ((yard.tack = t.id), save(), wear(), board()) }, h('i', { style: `background: ${t.pad}; border-color: ${t.trim}` }), h('span', {}, t.name, n < t.at && h('em', {}, `at ${t.at} rosettes`))))),
        ),
        buttons: [{ label: 'Back', primary: true, onClick: draw }],
      });
    }
    const MORE = [];
    function more() {
      overlay.show({
        title: 'The yard',
        content: h('div', { class: 'hh-jobs' }, [
          ['Rosettes and tack', 'What you have won, and the colours it opened', board],
          ['Notebook', 'What you have seen on the way', () => overlay.show({ title: 'Notebook', text: 'Things seen while riding out.', content: H.notebook(G), buttons: [{ label: 'Back', primary: true, onClick: more }] })],
          ...MORE,
          !G.board.full() && ['Design a course', 'Lay out fences of your own, and jump them', () => (leave(), G.board.open(null, () => open()))],
          ['Practice', 'Ride anything, any time. It changes nothing here', () => (leave(), G.practice())],
          ['Settings', 'Camera, sound and picture', () => G.settingsPanel(draw)],
          ['Title page', '', () => (leave(), G.menu())],
        ].filter(Boolean).map(([name, line, go]) => h('button', { type: 'button', class: 'hh-job', onclick: go }, h('strong', {}, name), h('span', {}, line)))),
        buttons: [{ label: 'Back', primary: true, onClick: draw }],
      });
    }
    const leave = () => {
      strip.hidden = true;
      staged = '';
    };
    /** Go to the yard. */
    function open(id = prefs.horse) {
      who = find(id) || rides()[0] || yard.horses[0];
      G.home();
      draw();
      return who;
    }
    function startAgain() {
      yard = Yard.fresh(kit.randInt(1e6) + 1);
      who = null;
      staged = '';
      save();
      wear();
    }
    wear();
    const page = {
      open, draw, live, leave, save, coat, startAgain, stage, tellDay, JOBS, CLASSES, FIRST, PANELS, LINKS, NEWS, MORE, rosette, stat, gains, find, about, work, Cap,
      get yard() { return yard; },
      get who() { return who; },
      set who(x) { who = x; },
      get extra() { return extra; },
      set extra(x) { extra = x; },
      get started() { return yard.day > 1 || yard.done.length > 0; },
      hide: () => (strip.hidden = true),
      bestOf,
    };
    return page;
  };
})();
