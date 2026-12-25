// Hock and Hoof: the play over fences. One of the six courses, or any other course that is handed to it.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  H.PLAYS.jump = (G) => {
    const { view, prefs, h, say, jumps } = G;
    let me = null;
    let course = null;
    let round = null;
    let doneFor = 0;
    let shown = null; // the way round that is drawn on the sand
    let stopped = 0; // seconds since a stop

    const play = {
      get round() { return round; },
      get course() { return course; },
      paused: 'The clock waits for you.',
      again: () => ({ course, slot: play.slot }),
      wants: () => (doneFor ? null : 'canter'),
      plan: () => ({ fences: course.fences, next: round.next, path: prefs.help === 'lots' ? round.way.path : null }),
    };

    /** course: a made one. slot: what its best is saved as. */
    play.begin = ({ course: given = null, slot = null } = {}) => {
      const own = !given && prefs.own && G.board.course(prefs.own); // one the player laid out
      if (given || own) (course = given || own), (play.slot = own ? `own:${prefs.own}` : slot);
      else {
        course = H.makeCourse(H.COURSES[prefs.course]);
        play.slot = `c${prefs.course}`;
      }
      jumps.set(course);
      me = G.saddle({ at: course.start });
      round = H.jumper(view.horse, G.rider, course, { ...me, seed: G.kit.randInt(1e6) });
      doneFor = stopped = 0;
      shown = null;
    };

    const lined = (way) => ({ path: way.path, halt: way.path.length, changes: [], paceAt: () => ({ gait: 'canter', stride: 0 }) });
    play.step = (dt, { steer, stride }) => {
      const { horse } = view;
      const { rider } = G;
      const { line } = round;
      const lots = prefs.help === 'lots';
      let guide = null;
      if (lots && !line.lost && !doneFor) guide = { k: round.way.path.at(line.s + horse.speed * 0.3).k, off: line.off, turned: line.turned, help: 0.5 };
      rider.step(dt, { steer: doneFor ? 0 : steer, stride }, guide);
      if (!doneFor) round.before(dt);
      horse.step(dt);
      if (!doneFor) {
        round.after(dt);
        round.news.forEach(tell);
      } else doneFor += dt;
      if (lots && !doneFor) {
        if (shown !== round.way) view.arena.setTest(lined((shown = round.way)));
        view.arena.showLine(round.line.s);
      } else if (shown) {
        view.arena.setTest(null);
        shown = null;
      }
      stopped = Math.max(0, stopped - dt);
      jumps.sight(!doneFor && prefs.help !== 'none' && horse.doing === 'go' && !round.locked ? round.sight : null, before);
      if (doneFor > 2.4) results();
    };
    /** The place this many metres before the fence in sight, and which way the horse will face there. */
    function before(back) {
      const s = round.sight;
      if (s.bend) return round.way.path.at(Math.max(0, round.line.s + s.d - back));
      const { x, z, heading } = view.horse.at;
      return { x: x + Math.cos(heading) * (s.d - back), z: z - Math.sin(heading) * (s.d - back), h: heading };
    }

    function tell(n) {
      const name = n.fence === undefined ? '' : `Fence ${n.fence + 1}`;
      if (n.wrong) G.pop({ badge: '+4', title: n.note, note: `Fence ${round.next + 1} is next`, tone: 'poor' });
      if (n.kind === 'knock') {
        jumps.knock(n.fence, n.way);
        G.sound.pole();
        if (!n.wrong) G.pop({ badge: '+4', title: `${name}: pole down`, note: n.note, tone: 'poor' });
      } else if (n.kind === 'clear' && !n.wrong) {
        G.pop({ badge: '✓', title: name, note: n.neat ? 'Spot on' : n.note || 'Clear', tone: n.neat || !n.note ? 'good' : 'fair' });
        G.sound.mark(n.neat ? 8 : 6);
      } else if (n.kind === 'refuse') {
        stopped = 6;
        G.pop(n.waved ? { badge: '→', title: 'Waved on', note: 'Go on to the next one', tone: 'fair' } : { badge: '+4', title: 'Stopped', note: n.note, tone: 'poor' });
      } else if (n.kind === 'both') {
        G.pop({ badge: '↺', title: 'Both parts again', note: `Back to fence ${n.fence + 1}`, tone: 'fair' });
      } else if (n.kind === 'done' || n.kind === 'bell') {
        if (n.kind === 'bell') G.pop({ badge: '!', title: 'The bell', note: 'Out of time', tone: 'poor' });
        doneFor = 0.001;
        G.rider.ask(2);
      }
    }

    function coach() {
      const { horse } = view;
      const { rider } = G;
      if (doneFor) return say('done', round.total ? 'Course finished' : 'Clear round!');
      const s = round.sight;
      const f = course.fences[round.next];
      if (stopped && horse.speed < 1.5) return say('again', 'Turn round and come again');
      if (rider.gait < 3 && horse.doing !== 'refuse') return G.sayGait('canter', round.running || G.rode > 8 ? '' : 'Start with');
      if (rider.gait > 3) return G.sayGait('canter', 'Too fast:');
      if (s && s.right && s.cantering && prefs.help !== 'none' && !round.locked) {
        if (!s.ok) return s.over > 0 ? G.sayStride(1, ': they fall short') : G.sayStride(-1, ': they fall past');
        return say('keep', 'That fits. Keep it');
      }
      if (round.line.lost && horse.doing === 'go' && !s) {
        const side = G.sideOf(f);
        return say(`to${round.next}${side}`, `Fence ${round.next + 1} is ${side}`);
      }
      return say('');
    }

    play.readouts = () => {
      coach();
      const f = course.fences[Math.min(round.next, course.fences.length - 1)];
      const left = course.allowed - round.time;
      const time = !round.running ? `${course.allowed} seconds allowed` : left >= 0 ? `${Math.ceil(left)} seconds left` : `${round.timeFaults} time ${round.timeFaults === 1 ? 'fault' : 'faults'}`;
      G.card({ name: round.done ? course.name : `Fence ${round.next + 1} of ${course.fences.length}`, way: round.faults ? `${round.faults} faults` : round.next ? 'Clear so far' : `${H.FENCES[f.type].name}, ${f.h.toFixed(2)} m`, next: time });
      G.pointAt(doneFor || view.horse.doing === 'jump' ? null : [f.x, f.h + 1.15, f.z], round.next + 1);
    };

    function results() {
      const { total, faults, timeFaults } = round;
      const old = me.best[play.slot];
      const isBest = old === undefined || total < old;
      const drawing = h('canvas');
      const rows = round.marks.map((m) => [m.fence + 1, `${H.FENCES[course.fences[m.fence].type].name}, ${course.fences[m.fence].h.toFixed(2)} m`, [m.stops && `Stopped ${m.stops === 1 ? 'once' : m.stops === 2 ? 'twice' : `${m.stops} times`}`, m.kind === 'knock' && 'Pole down', m.note].filter(Boolean).join('. ') || 'Clear']);
      G.over({ quality: 1 - total / 24, faults: total, time: +round.time.toFixed(1), best: play.slot ? { [play.slot]: isBest ? total : old } : null }, {
        title: total === 0 ? 'Clear round' : total <= 4 ? 'So close' : total <= 12 ? 'A few to fix' : 'Rough ride',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, total), h('span', {}, total ? `${total === 1 ? 'fault' : 'faults'} on ${course.name}: ${faults || 'none'} over the fences, ${timeFaults || 'none'} for time.` : `faults on ${course.name}.`, h('br'), `${round.time.toFixed(1)} seconds, ${course.allowed} allowed. `, play.slot ? (isBest ? `${me.name}'s best here.` : `${me.name}'s best here is ${old}.`) : '')),
          drawing,
          h('div', { class: 'hh-list', tabindex: '0' }, h('table', {}, h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))),
        ),
        buttons: [
          { label: 'Jump it again', primary: true, onClick: () => G.restart(play.again()) },
          course.own && { label: 'Change the course', onClick: () => G.board.open(course.id) },
          { label: course.own ? 'Other horses and courses' : 'Change horse or course', onClick: G.practice },
        ].filter(Boolean),
      });
      H.plan(drawing, { fences: course.fences, trail: round.trail, marks: round.marks });
    }
    return play;
  };
})();
