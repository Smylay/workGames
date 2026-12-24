// Hock and Hoof: the play in the riding ring. A schooling test with a judge's sheet, or riding with nothing to do.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  H.PLAYS.ring = (G) => {
    const { view, prefs, h, say } = G;
    let me = null; // the horse
    let test = null;
    let judge = null;
    let doneFor = 0;
    let lastFigure = -1;

    const play = {
      get test() { return test; },
      get judge() { return judge; },
      get paused() { return judge ? 'The test waits for you.' : 'Take your time.'; },
      again: () => ({ free: !judge, test }),
      wants: () => (judge && !doneFor ? test.paceAt(judge.s + 1.5).gait : null),
      plan() {
        const f = judge && test.figures[Math.max(0, lastFigure)];
        return { test, from: f ? Math.max(0, f.from) : 0, to: f ? f.to + 6 : 0 };
      },
    };

    /** free: no test. test: ride this one again. grade: which to make. */
    play.begin = ({ free = false, test: old = null, grade = prefs.grade } = {}) => {
      test = judge = null;
      if (!free) {
        test = old || H.makeTest({ grade, seed: G.kit.randInt(1e9), not: G.storage.get('last', {})[grade] || '' });
        G.storage.set('last', { ...G.storage.get('last', {}), [test.grade]: test.key });
        judge = H.judge(test);
        view.arena.setTest(test);
      }
      me = G.saddle({ at: test ? test.start : { x: -24, z: H.RING.wide - H.RING.inset, h: 0 }, card: !free });
      doneFor = 0;
      lastFigure = -1;
    };

    play.step = (dt, { steer, stride }) => {
      const { horse } = view;
      const { rider } = G;
      let guide = null;
      if (judge && !judge.lost && !doneFor) guide = { k: test.path.at(judge.s + horse.speed * 0.3).k, off: judge.off, turned: judge.turned, help: H.HELP[prefs.help] };
      rider.step(dt, { steer: doneFor ? 0 : steer, stride }, guide);
      horse.step(dt);
      if (judge && !doneFor) {
        judge.step(dt, { x: horse.at.x, z: horse.at.z, heading: horse.at.heading, gait: H.gaitOf(horse), speed: horse.speed, pace: rider.pace });
        view.arena.showLine(judge.s);
        for (const m of judge.news) {
          G.pop({ badge: m.mark, title: m.name, note: m.note, tone: m.mark >= 7 ? 'good' : m.mark >= 5 ? 'fair' : 'poor' });
          G.sound.mark(m.mark);
        }
        if (judge.done) {
          doneFor = 0.001;
          rider.ask(0);
        }
      } else if (doneFor) doneFor += dt;
      if (doneFor > 2.1) results();
    };

    /** One line of advice: the next thing to press, and no more. */
    function coach() {
      const { horse } = view;
      const { rider, key } = G;
      const touch = G.touchy();
      if (!judge) {
        if (G.rode < 14 && rider.gait === 0) return say('free', key(touch ? 'Faster' : '↑'), 'walk on, and again for a faster gait');
        if (G.rode < 22 && G.rode > 6) return say('free2', touch ? 'Drag on the left to steer' : [key('←'), key('→')], touch ? '' : 'to steer');
        return say('');
      }
      if (doneFor) return say('done', 'Test finished');
      if (horse.doing === 'halt' && judge.s < 8) return say('start', key(touch ? 'Faster' : '↑'), 'to walk on');
      if (judge.lost) {
        const side = G.sideOf(test.path.at(judge.s + 3));
        return say(`lost${side}`, `The line is ${side}`);
      }
      const next = test.changes.find((c) => c.s > judge.s - 0.4);
      const gap = next ? next.s - judge.s : 99;
      if (next && gap < 13 && G.sayGait(next.to, `At ${next.letter}:`)) return undefined;
      const want = test.paceAt(judge.s + 1);
      if (gap > 4 && judge.s > 7 && want.gait !== 'halt' && G.sayGait(want.gait, 'Now')) return undefined;
      if (want.stride !== rider.stride && gap > 4) return want.stride ? G.sayStride(want.stride) : say('let', 'Let go: ordinary strides here');
      if (G.teach && judge.s > 8 && judge.s < 26) return say('teach', touch ? 'Drag on the left to stay on the line' : [key('←'), key('→')], touch ? '' : 'to stay on the line');
      return say('');
    }

    play.readouts = () => {
      coach();
      if (!judge) return;
      const i = test.figures.findIndex((f) => judge.s < f.to);
      const f = test.figures[i < 0 ? test.figures.length - 1 : i];
      const leadIn = judge.s < test.changes[0].s; // the few metres walked before the first letter
      lastFigure = leadIn ? -1 : i;
      const next = test.changes.find((c) => c.s > judge.s);
      G.card({ name: f.name, way: leadIn ? 'Walk' : f.way, gait: leadIn ? 'walk' : f.gait, next: next ? `${next.name} in ${Math.ceil(next.s - judge.s)} m` : '', nextGait: next && next.to });
    };

    function results() {
      const { score } = judge;
      const old = me.best[test.grade];
      const isBest = !old || score > old;
      const schooling = H.learn(me.schooling, score);
      G.keep(me, { schooling, best: { [test.grade]: isBest ? score : old } });
      const drawing = h('canvas');
      const [a, b] = [me.schooling, schooling].map((v) => Math.round(v * 100));
      const line = (c, text) => h('span', {}, h('i', { style: `--c: ${c}` }), text);
      G.sheet({
        title: H.sayMark(score / 10),
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, `${score}%`), h('span', {}, isBest ? (old ? `Your best on ${me.name}. It was ${old}%.` : `Your first ride at this level on ${me.name}.`) : `Your best on ${me.name} is ${old}%.`, h('br'), b > a ? `Schooling went from ${a} to ${b}.` : `Schooling: ${b}.`)),
          drawing,
          h('div', { class: 'hh-key' }, h('span', {}, h('i', { class: 'is-dash' }), 'The line'), h('span', {}, 'You:'), line(H.GAIT_COLOURS.walk, 'walk'), line(H.GAIT_COLOURS.trot, 'trot'), line(H.GAIT_COLOURS.canter, 'canter')),
          h('div', { class: 'hh-list', tabindex: '0' }, h('table', {}, h('caption', {}, 'Shapes count double in the total.'), h('tbody', {}, judge.marks.map((m) => h('tr', {}, h('td', {}, m.mark), h('td', {}, m.name), h('td', {}, m.note)))))),
        ),
        buttons: [
          { label: 'Another test', primary: true, onClick: () => G.restart({}) },
          { label: 'Same again', onClick: () => G.restart({ test }) },
          { label: 'Change horse or test', onClick: G.menu },
        ],
      });
      H.plan(drawing, { test, trail: judge.trail });
    }
    return play;
  };
})();
