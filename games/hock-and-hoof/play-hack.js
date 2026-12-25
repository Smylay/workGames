// Hock and Hoof: the play for riding out. A path, a few things to jump, water, and things to spot for the notebook.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  let country = null; // kept from one ride to the next: it takes a moment to make
  H.PLAYS.hack = (G) => {
    const { view, prefs, h, say } = G;
    let me = null;
    let trail = null;
    let out = null;
    let doneFor = 0;
    let looked = 0; // seconds until she can look again
    let fresh = []; // seen today for the first time

    const book = () => G.storage.get('notebook', {});
    const play = {
      space: true, // Space is for looking, not for steady strides
      get out() { return out; },
      get trail() { return trail; },
      get country() { return country; },
      paused: 'Nobody is in a hurry.',
      again: () => ({ trail: trail.id, seed: trail.seed }),
      map(canvas) {
        H.trailPlan(canvas, trail, { horse: view.horse.at, seen: out.seen });
      },
      leave() {
        view.outside(null);
      },
    };
    play.begin = ({ trail: id = prefs.trail, seed = G.kit.randInt(1e6) } = {}) => {
      trail = H.makeTrail(id, seed, { known: Object.keys(book()) });
      if (!country || country.id !== id || country.view !== view) {
        if (country) country.dispose();
        country = H.Country(window.THREE, view.paint, trail);
        country.view = view;
      } else country.about(trail.sights);
      view.outside(country);
      me = G.saddle({ at: trail.start, ring: { long: 1e4, wide: 1e4 } });
      out = H.outing(view.horse, G.rider, trail, { ...me, seed: G.kit.randInt(1e6) });
      doneFor = looked = 0;
      fresh = [];
    };

    play.step = (dt, { steer, stride }) => {
      const { horse } = view;
      const { rider } = G;
      looked = Math.max(0, looked - dt);
      const lots = prefs.help === 'lots';
      const guide = lots && !doneFor && Math.abs(out.line.off) < 2.5 ? { k: trail.path.at(out.s + horse.speed * 0.3).k, off: out.line.off, turned: out.line.turned, help: 0.6 } : null;
      rider.step(dt, { steer: doneFor ? 0 : steer, stride }, guide);
      if (!doneFor) out.before(dt);
      horse.step(dt);
      if (!doneFor) {
        out.after(dt);
        out.news.forEach(tell);
      } else doneFor += dt;
      if (doneFor > 2.4) results();
    };

    const lower = (t) => t[0].toLowerCase() + t.slice(1);
    const JUMPS = { log: 'A fallen log', wall: 'A low wall', bales: 'Straw bales', drift: 'Driftwood' };
    const OVER = { log: 'Over the log', wall: 'Over the wall', bales: 'Over the bales', drift: 'Over the driftwood' };
    function tell(n) {
      if (n.kind === 'clear') {
        G.pop({ badge: '✓', title: OVER[trail.logs[n.fence].look], note: n.neat ? 'Spot on' : n.note || 'Clear', tone: 'good' });
        G.sound.mark(n.neat ? 8 : 6);
      } else if (n.kind === 'refuse') G.pop({ badge: '!', title: 'Not that one', note: `${me.name} goes round it`, tone: 'fair' });
      else if (n.kind === 'balk') G.pop({ badge: '!', title: `${me.name} stops to look`, note: 'Water needs thinking about', tone: 'fair' });
      else if (n.kind === 'ford') G.pop({ badge: '✓', title: `Across the ${trail.brook}`, note: n.straight ? 'Straight in, no fuss' : 'In the end', tone: n.straight ? 'good' : 'fair' });
      else if (n.kind === 'splash') {
        G.pop({ badge: '✓', title: 'Through the waves', note: 'Wet to the knees', tone: 'good' });
        G.sound.mark(8);
      } else if (n.kind === 'flown') {
        country.flee(trail.sights.find((q) => q.what === n.what), view.horse.at);
        G.pop({ badge: '!', title: n.what === 'waders' ? 'There they go' : `There goes a ${lower(H.SIGHTS[n.what].name)}`, note: 'Too fast to be quiet', tone: 'fair' });
      } else if (n.kind === 'home') {
        doneFor = 0.001;
        G.rider.ask(1);
      }
    }
    /** Look at what is there: Space, or the button on a phone. */
    play.look = () => {
      if (looked || doneFor) return;
      looked = 1.2;
      const q = out.look();
      if (!q) {
        G.pop({ badge: '–', title: 'Nothing there', tone: 'fair' });
        return;
      }
      const S = H.SIGHTS[q.what];
      const all = book();
      const first = !all[q.what];
      if (first) fresh.push(q.what);
      G.storage.set('notebook', { ...all, [q.what]: (all[q.what] || 0) + 1 });
      view.glance(country.eye(q));
      G.pop({ badge: first ? 'New' : '✓', title: S.name, note: S.line, tone: 'good' });
      G.sound.mark(9);
    };
    play.key = (code) => code === 'Space' && play.look();

    function coach() {
      const { horse } = view;
      const { rider, key } = G;
      const touch = G.touchy();
      if (doneFor) return say('done', 'Home again');
      if (out.round) return say('round', `${me.name} is going round it`);
      if (out.shy) return say('shy', 'Give it a moment');
      if (rider.gait === 0 && horse.doing !== 'refuse') return say('start', key(touch ? 'Faster' : '↑'), out.water === 'balk' && !out.crossed ? 'to walk in' : 'to walk on');
      const seen = trail.sights.filter((q) => out.view(q) > 0).sort((a, b) => out.view(b) - out.view(a))[0];
      if (seen && prefs.help !== 'none') return say(`look${G.sideOf(seen)}`, `Something ${G.sideOf(seen)}`, key(touch ? 'Look' : 'Space'));
      if (out.line.lost) return say('lost', `The path is ${G.sideOf(trail.path.at(Math.min(trail.path.length, out.s + 4)))}`);
      const s = out.sight;
      if (s && s.cantering && prefs.help !== 'none' && !out.locked && s.strides < 4 && !s.ok) return G.sayStride(s.over > 0 ? 1 : -1);
      if (prefs.help === 'lots' || G.teach) {
        const shy = trail.sights.find((q) => !q.seen && !q.gone && H.SIGHTS[q.what].shy && q.s - out.s > 6 && q.s - out.s < 46);
        if (shy && rider.gait > 2) return say('quiet', 'Something shy ahead.', key(touch ? 'Slower' : '↓'), 'to a trot');
        if (trail.ford && !out.water && trail.ford[0] - out.s > 0 && trail.ford[0] - out.s < 26 && rider.gait > 1) return say('ford', 'Water ahead.', key(touch ? 'Slower' : '↓'), 'to a walk');
      }
      if (trail.sea && !out.splash && prefs.help !== 'none' && rider.gait > 2 && trail.shore(horse.at.x, horse.at.z) < 7) return say('sea', touch ? 'Left' : key('←'), 'to canter in the shallows');
      if (G.rode < 16 && G.rode > 3) return say('teach', touch ? 'Press Look when you see something' : [key('Space')], touch ? '' : 'when you see something');
      return say('');
    }
    play.readouts = () => {
      coach();
      const s = out.s;
      const log = trail.logs.find((l) => l.s > s - 1);
      const wet = trail.ford && trail.ford[0] > s ? trail.ford[0] : 1e9;
      const next = Math.min(log ? log.s : 1e9, wet);
      const what = next === 1e9 ? 'Home' : next === wet ? `The ${trail.brook}` : JUMPS[log.look];
      const far = Math.max(0, Math.round((next === 1e9 ? trail.path.length : next) - s));
      G.card({ name: trail.name, way: `${what} in ${far} m`, next: `Seen ${out.seen.length} of ${trail.sights.length}` });
      G.pointAt(null);
    };

    function results() {
      const { seen, jumped } = out;
      const missed = trail.sights.length - seen.length;
      const drawing = h('canvas');
      const n = Object.keys(book()).length;
      G.over({ quality: out.quality() }, {
        title: missed === 0 ? 'Nothing missed' : seen.length ? 'A good ride' : 'Fresh air, at least',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, `${seen.length} of ${trail.sights.length}`), h('span', {}, 'things spotted. ', h('br'), `${[`${jumped.size} of ${trail.logs.length} jumps cleared`, trail.ford && (out.water === 'straight' ? `straight through the ${trail.brook}` : `through the ${trail.brook} after a look`), out.splash > 1.5 && 'a canter in the sea'].filter(Boolean).join(', ')}.`)),
          drawing,
          h('div', { class: 'hh-list', tabindex: '0' }, h('table', {}, h('tbody', {}, [
            ...seen.map((q) => h('tr', {}, h('td', {}, fresh.includes(q.what) ? 'New' : '✓'), h('td', {}, H.SIGHTS[q.what].name), h('td', {}, H.SIGHTS[q.what].line))),
            missed > 0 && h('tr', {}, h('td', {}, '?'), h('td', {}, `${missed} more`), h('td', {}, trail.sights.some((q) => q.gone) ? 'Something ran off. Trot, do not canter, past shy animals' : 'Keep looking to both sides')),
          ].filter(Boolean)))),
          h('p', { class: 'hh-soft' }, `Your notebook has ${n} of ${Object.keys(H.SIGHTS).length}.`),
        ),
        buttons: [
          { label: 'Ride out again', primary: true, onClick: () => G.restart({ trail: trail.id }) },
          { label: 'Change horse or ride', onClick: G.practice },
        ],
      });
      H.trailPlan(drawing, trail, { seen, trail: out.trail });
    }
    return play;
  };

  /** How much of what there is to see on a trail is in the notebook. */
  H.found = (G, id) => {
    const book = G.storage.get('notebook', {});
    const all = H.TRAILS[id].sights.map(([what]) => what);
    return `${all.filter((w) => book[w]).length} of ${all.length} sights in your notebook`;
  };
  /** The notebook: everything that can be seen, and what has been. */
  H.notebook = (G) => {
    const { h, storage } = G;
    const seen = storage.get('notebook', {});
    return h('div', { class: 'hh-list hh-book', tabindex: '0' }, h('table', {}, h('tbody', {}, Object.entries(H.SIGHTS).map(([id, S]) => h('tr', { class: seen[id] ? '' : 'is-blank' }, h('td', {}, seen[id] ? `${seen[id]}×` : '?'), h('td', {}, seen[id] ? S.name : 'Not seen yet'), h('td', {}, seen[id] ? S.line : S.shy ? 'Shy' : ''))))));
  };
})();
