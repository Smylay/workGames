// Hock and Hoof: the play of riding to music. The strip along the foot shows what to ask for and when; the rules and the
// tunes are in music.js.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  const KEY = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyE: 'long', KeyQ: 'steady', Space: 'change' };
  const BAND = ['bass and chords', 'and the fiddle', 'a second fiddle', 'and bells: the whole band'];
  const AHEAD = 0.16; // seconds of music handed over in advance

  // ================================================================ the strip
  const INK = '#2b2320';
  const TINT = { gait: '#c2412c', turn: '#2b2320', hold: '#2f6b66', change: '#b0771c' };
  const ROW = { up: -13, left: 0, right: 0, change: 0, long: -13, steady: 13, down: 13 };
  function strip(canvas, touch) {
    const pen = canvas.getContext('2d');
    const flashes = [];
    /** A key: an arrow, a letter or a word. */
    const cap = (cue, x, y, size, alpha = 1) => {
      const word = touch ? { up: 'Faster', down: 'Slower', long: 'Long', steady: 'Steady', change: 'Leg' }[cue.key] : { long: 'E', steady: 'Q', change: 'Space' }[cue.key];
      const w = word && word.length > 1 ? size * (word.length > 4 ? 1.85 : 1.6) : size;
      pen.globalAlpha = alpha;
      pen.fillStyle = TINT[cue.kind];
      pen.strokeStyle = INK;
      pen.lineWidth = 2;
      pen.beginPath();
      pen.roundRect(x - w / 2, y - size / 2, w, size, 6);
      pen.fill();
      pen.stroke();
      pen.fillStyle = pen.strokeStyle = '#fdf6e6';
      if (word) {
        pen.font = `800 ${Math.round(size * (word.length > 1 ? 0.44 : 0.62))}px "Hoof Text", sans-serif`;
        pen.textAlign = 'center';
        pen.textBaseline = 'middle';
        pen.fillText(word, x, y + 1);
      } else {
        const a = { up: -Math.PI / 2, down: Math.PI / 2, left: Math.PI, right: 0 }[cue.key];
        const r = size * 0.27;
        pen.save();
        pen.translate(x, y);
        pen.rotate(a);
        pen.lineWidth = size * 0.1;
        pen.lineCap = pen.lineJoin = 'round';
        pen.beginPath();
        pen.moveTo(-r, 0);
        pen.lineTo(r, 0);
        pen.moveTo(r * 0.15, -r * 0.8);
        pen.lineTo(r, 0);
        pen.lineTo(r * 0.15, r * 0.8);
        pen.stroke();
        pen.restore();
      }
      pen.globalAlpha = 1;
    };
    return {
      flash: (words, q, cue) => {
        flashes.push({ words, q, cue, at: 0 });
        if (flashes.length > 3) flashes.shift();
      },
      draw(dance, dt) {
        const { song, t } = dance;
        const box = canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const [w, tall] = [box.width || 640, box.height || 92];
        if (canvas.width !== Math.round(w * dpr)) [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(tall * dpr)];
        pen.setTransform(dpr, 0, 0, dpr, 0, 0);
        pen.clearRect(0, 0, w, tall);
        const mid = tall * 0.56;
        const hit = Math.max(74, w * 0.2);
        const speed = w < 460 ? 92 : 128; // pixels a second
        const X = (sec) => hit + (sec - t) * speed;
        // five lines, and a bar line every four beats
        pen.strokeStyle = 'rgba(43, 35, 32, 0.22)';
        pen.lineWidth = 1.5;
        for (let i = -2; i <= 2; i++) {
          pen.beginPath();
          pen.moveTo(0, mid + i * 11);
          pen.lineTo(w, mid + i * 11);
          pen.stroke();
        }
        const [from, to] = [Math.ceil(song.countAt(t - hit / speed)), Math.floor(song.countAt(t + (w - hit) / speed))];
        for (let c = Math.max(-H.Music.LEAD_IN, from); c <= Math.min(song.beats, to); c++) {
          const x = X(song.timeAt(c));
          const bar = c % 4 === 0;
          pen.fillStyle = bar ? 'rgba(43, 35, 32, 0.45)' : 'rgba(43, 35, 32, 0.26)';
          pen.fillRect(x - 1, mid - 22, bar ? 2 : 1.2, 44);
          pen.beginPath();
          pen.arc(x, tall - 9, bar ? 3 : 2, 0, 7);
          pen.fill();
        }
        // where to press, breathing with the beat
        const beat = dance.c - Math.floor(dance.c);
        const pulse = Math.max(0, 1 - beat * 3);
        pen.strokeStyle = '#c2412c';
        pen.lineWidth = 3 + pulse * 2;
        pen.beginPath();
        pen.arc(hit, mid, 27 + pulse * 3, 0, 7);
        pen.stroke();
        pen.fillStyle = `rgba(194, 65, 44, ${0.08 + pulse * 0.14})`;
        pen.fill();
        // what is to come, the nearest on top
        const size = 32;
        for (let i = dance.cues.length - 1; i >= 0; i--) {
          const q = dance.cues[i];
          const end = q.t2 || q.t;
          if (X(end) < -60 || X(q.t) > w + 60) continue;
          if (q.q !== null && !q.missed && !q.to) continue;
          const y = mid + ROW[q.key];
          if (q.to) {
            const a = q.held ? hit : X(q.t);
            if (q.q !== null && !q.missed) continue;
            pen.globalAlpha = q.missed ? 0.25 : 1;
            pen.fillStyle = q.held ? '#3c8a80' : 'rgba(47, 107, 102, 0.5)';
            pen.strokeStyle = INK;
            pen.lineWidth = 1.5;
            pen.beginPath();
            pen.roundRect(a, y - 8, Math.max(4, X(end) - a), 16, 5);
            pen.fill();
            pen.stroke();
            pen.globalAlpha = 1;
            cap(q, a, y, size, q.missed ? 0.25 : 1);
          } else cap(q, X(q.t), y, size, q.missed ? 0.25 : 1);
        }
        // how the last one was
        for (const f of flashes) f.at += dt;
        while (flashes.length && flashes[0].at > 0.9) flashes.shift();
        const f = flashes[flashes.length - 1];
        for (const g of flashes) if (g.cue && g.q > 0 && g.at < 0.28) cap(g.cue, hit, mid + ROW[g.cue.key] * (1 - g.at * 3), size * (1 + g.at * 1.7), 1 - g.at / 0.28);
        if (f) {
          pen.globalAlpha = Math.min(1, (0.9 - f.at) * 4);
          pen.font = '800 15px "Hoof Text", sans-serif';
          pen.textAlign = 'left';
          pen.textBaseline = 'alphabetic';
          pen.lineWidth = 4;
          pen.lineJoin = 'round';
          pen.strokeStyle = '#f7edd8';
          pen.strokeText(f.words, 12, 17);
          pen.fillStyle = f.q >= 0.75 ? '#2c5f4a' : f.q > 0.05 ? '#96590a' : '#a5341d';
          pen.fillText(f.words, 12, 17);
          pen.globalAlpha = 1;
        }
        // the band: a note for each part that plays
        for (let i = 0; i < 4; i++) {
          const x = w - 78 + i * 18;
          pen.globalAlpha = i < dance.full ? 1 : 0.22;
          pen.fillStyle = pen.strokeStyle = i < dance.full ? '#2f6b66' : INK;
          pen.lineWidth = 1.8;
          pen.beginPath();
          pen.ellipse(x, 15, 4.6, 3.4, -0.4, 0, 7);
          pen.fill();
          pen.beginPath();
          pen.moveTo(x + 4, 14);
          pen.lineTo(x + 4, 3);
          pen.quadraticCurveTo(x + 6, 6, x + 9, 7);
          pen.stroke();
        }
        pen.globalAlpha = 1;
      },
    };
  }

  // ================================================================ the play
  H.PLAYS.music = (G) => {
    const { view, prefs, h, say, sound } = G;
    let me = null; // the horse
    let song = null;
    let dance = null;
    let lead = null;
    let lane = null;
    let level = 1;
    let next = 0; // the next note to hand to the band
    let clock = null; // what the band's clock says when the song is at 0
    let ticked = 0;
    let drawn = 0;
    let was = { steer: 0, stride: 0 };
    let pressed = { key: '', at: -9 };
    let figure = 0;

    const play = {
      get test() { return song; },
      get song() { return song; },
      get dance() { return dance; },
      get lead() { return lead; },
      paused: 'The band waits for you.',
      lookName: 'Leg',
      again: () => ({ song }),
      wants: () => null,
      plan: () => ({ test: song, from: Math.max(0, lead.s - 4), to: Math.min(song.path.length, lead.s + 45) }),
    };
    play.begin = ({ song: old = null, level: which = prefs.tune } = {}) => {
      me = G.horseOf();
      const last = G.storage.get('last', {});
      song = old || H.makeSong({ level: which, seed: G.kit.randInt(1e9), pace: me.pace, not: last[`m${which}`] || '' });
      level = song.level;
      G.storage.set('last', { ...last, [`m${level}`]: song.key });
      view.arena.setTest(song);
      G.saddle({ at: song.start, me });
      dance = H.dance(song, { schooling: me.schooling, lag: Math.max(0, Math.min(0.1, prefs.lag || 0)) });
      lead = H.partner(dance, view.horse, G.rider);
      const canvas = h('canvas', { class: 'hh-strip', 'aria-label': 'What to press, and when' });
      G.bench(canvas);
      lane = strip(canvas, G.touchy());
      next = ticked = figure = 0;
      clock = null;
      was = { steer: 0, stride: 0 };
      sound.hush();
    };
    play.leave = () => {
      G.bench();
      sound.hush();
    };

    const down = (key) => {
      if (!key || !dance || dance.done) return;
      if (key === pressed.key && dance.t - pressed.at < 0.05 && dance.t >= pressed.at) return; // a key and a finger at once
      pressed = { key, at: dance.t };
      dance.press(key);
      hear();
    };
    play.press = (code) => down(KEY[code]);
    play.look = () => down('change');

    /** What came of a press: a word, and a bright note in tune with the band. */
    function hear() {
      for (const n of dance.news.splice(0)) {
        lead.told.push(n);
        lane.flash(n.words, n.q, n.cue);
        if (n.cue && n.q > 0.3 && (n.holding || !n.cue.to)) sound.bell(song.toneAt(n.cue.c, n.cue.c), n.q);
        else if (n.cue && !n.cue.missed && n.cue.to && n.q >= 0.75) sound.bell(song.toneAt(n.cue.to, 1), 0.6);
        else if (!n.cue || n.q <= 0.05) sound.dull();
        if (dance.run && dance.run % 12 === 0 && n.q >= 0.75 && !n.holding) G.pop({ badge: dance.run, title: 'in a row', note: BAND[dance.full - 1] });
      }
    }
    /** Hand the band what comes next. The song keeps the time; the band's own clock only has to agree with it. */
    function band() {
      const now = sound.now();
      const { t } = dance;
      if (now !== null) {
        const at = now - t;
        clock = clock === null || Math.abs(at - clock) > 0.07 ? at : clock + (at - clock) * 0.06;
      } else clock = null;
      for (; next < song.notes.length; next++) {
        const n = song.notes[next];
        const at = song.timeAt(n.c);
        if (at > t + AHEAD) break;
        if (clock === null || n.layer > dance.full || at < t - 0.05) continue;
        const to = song.timeAt(Math.min(n.c + n.d, song.beats + 6));
        sound.play(n.voice, n.m, clock + at, Math.max(0.08, to - at), n.g);
      }
      for (; ticked < H.Music.LEAD_IN; ticked++) {
        const at = song.timeAt(ticked - H.Music.LEAD_IN);
        if (at > t + AHEAD) break;
        if (clock !== null) sound.play('tick', ticked ? 76 : 83, clock + at, 0.08, 1);
      }
    }

    play.step = (dt, { steer, stride }) => {
      if (G.touchy()) {
        // fingers do not send keys
        const way = Math.abs(steer) > 0.45 ? Math.sign(steer) : Math.abs(steer) < 0.2 ? 0 : was.steer;
        if (way && way !== was.steer) down(way > 0 ? 'left' : 'right');
        was.steer = way;
        if (stride && stride !== was.stride) down(stride > 0 ? 'long' : 'steady');
      }
      if (was.stride && stride !== was.stride) dance.release(was.stride > 0 ? 'long' : 'steady'), hear();
      was.stride = stride;
      dance.step(dt);
      hear();
      band();
      lead.step(dt);
      view.horse.step(dt);
      view.arena.showLine(lead.s);
      drawn += dt;
      if (dance.done) results();
    };

    play.readouts = (dt) => {
      if (!dance) return;
      lane.draw(dance, dt);
      while (figure < song.figures.length - 1 && dance.c >= song.figures[figure + 1].c) figure++;
      const f = song.figures[figure];
      const start = dance.c < song.bits[0].c1;
      G.card({ name: song.title, way: start ? 'Walk on' : f.name, gait: dance.gait === 'halt' ? null : dance.gait, next: `Playing: ${BAND.slice(0, 1)}${dance.full > 1 ? ', fiddle' : ''}${dance.full > 2 ? 's' : ''}${dance.full > 3 ? ', bells' : ''}` });
      if (dance.c < 0) say('count', `${Math.max(1, Math.ceil(-dance.c))}…`);
      else if (G.teach || !prefs.seenBeat) {
        const q = dance.cues.find((x) => x.q === null);
        if (dance.c < 10) say('ring', 'Press each key as it reaches the ring');
        else if (q && q.to && q.t - dance.t < 1.6) say('hold', 'Hold it until the end of the bar');
        else say('');
      } else say('');
    };

    function results() {
      const { score, hit, cues, best: row, lean, marks } = dance;
      prefs.lag = +Math.max(0, Math.min(0.1, dance.lag)).toFixed(3);
      if (!prefs.seenBeat) prefs.seenBeat = true;
      G.savePrefs();
      const id = `m${level}`;
      const old = me.best[id];
      const isBest = !old || score > old;
      const off = lean - dance.lag;
      const tip = hit > cues.length * 0.96 ? 'You and the band were one.' : off < -0.03 ? 'You press a little early. Listen for the bass.' : off > 0.05 ? 'You press a little late. Look further along the strip.' : dance.strays > 6 ? 'Fewer keys: only press what is on the strip.' : `${me.name} keeps time. Trust the hoofbeats.`;
      G.bench();
      G.over({ quality: H.Yard.quality(score), score, best: { [id]: isBest ? score : old } }, {
        title: score >= 95 ? 'The whole band' : score >= 85 ? 'In step' : score >= 70 ? 'A good tune' : 'Finding the beat',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, `${score}%`), h('span', {}, `${hit} of ${cues.length} on the beat, ${row} in a row. `, isBest ? (old ? `Your best on ${me.name}. It was ${old}%.` : `Your first tune at this level on ${me.name}.`) : `Your best on ${me.name} is ${old}%.`)),
          h('div', { class: 'hh-list', tabindex: '0' }, h('table', {}, h('caption', {}, `${song.title}. ${H.Music.LEVELS[level].name}.`), h('tbody', {}, marks.filter((m) => m.of).map((m) => h('tr', {}, h('td', {}, m.mark), h('td', {}, m.name), h('td', {}, `${m.hit} of ${m.of}`)))))),
          h('p', { class: 'hh-tip' }, tip),
        ),
        buttons: [
          { label: 'Another tune', primary: true, onClick: () => G.restart({ level }) },
          { label: 'Same again', onClick: () => G.restart({ song }) },
          { label: 'Change horse or tune', onClick: G.practice },
        ],
      });
    }
    return play;
  };
})();
