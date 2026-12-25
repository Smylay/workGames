// Hock and Hoof: riding to music. A tune is written for the horse, at the pace of its own strides, and with it a ride:
// what to ask for, and on which beat. The tune is the clock. The horse follows its line by itself and keeps time; the
// player asks for each change, turn and stretch on the beat. No page code, so it also runs in Node.
//
//   const song = HockAndHoof.makeSong({ level: 1, seed: 7, pace: 1 });
//   song.cues                 [{ c, key, kind, to }]: c is the beat, counted from when the horse walks on. to: hold till then
//   song.timeAt(c), song.countAt(t), song.placeAt(c)   beats, seconds and metres along song.path
//   song.notes                [{ c, d, m, voice, layer }]: beat, length in beats, MIDI pitch
//   const dance = HockAndHoof.dance(song, { schooling: 0.5 });
//   dance.press(key); dance.release(key); dance.step(dt)    then read .t, .c, .news, .full (1 to 4: how much of the band plays)
//   const lead = HockAndHoof.partner(dance, horse, rider);  lead.step(dt) moves the horse to it
//
// A beat is one stride of a trot or a canter, and half a stride of a walk.
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const H = (root.HockAndHoof = root.HockAndHoof || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const near0 = (v) => v - Math.round(v);
  const KEYS = ['up', 'down', 'left', 'right', 'long', 'steady', 'change'];

  // gap: beats between two things to do, at least. fill: a longer wait than this gets something to do
  const LEVELS = {
    1: { name: 'First tune', line: 'Walk and trot. One thing at a time.', gap: 2, fill: 4, good: 0.066,
      plan: [['trot'], ['trot', 'walkbit']],
      may: [['loop', 'trot'], ['serpentine', 'trot'], ['diagonal', 'trot'], ['back', 'trot'], ['eight', 'trot']] },
    2: { name: 'Country dance', line: 'Canter, circles, and a change of leg.', gap: 2, fill: 4, good: 0.062,
      plan: [['trot'], ['canter'], ['canter', 'trotbit'], ['canter']],
      may: [['serpentine', 'trot'], ['eight', 'trot'], ['circle12', 'trot'], ['circle20', 'canter'], ['loop', 'canter'], ['diagonal', 'canter'], ['large', 'canter']] },
    3: { name: 'Full band', line: 'Quick changes, one after another.', gap: 1, fill: 2, good: 0.052,
      plan: [['trot'], ['canter'], ['canter', 'trotbit'], ['canter'], ['trot', 'walkbit']],
      may: [['eight', 'trot'], ['circle12', 'trot'], ['back', 'trot'], ['serpentine', 'canter'], ['circle20', 'canter'], ['loop', 'canter'], ['diagonal', 'canter'], ['large', 'canter']] },
  };
  const LEAD_IN = 4; // beats counted before the horse walks on
  const LATE = 0.26; // seconds either side of a beat that still count for something

  /** Seconds a beat takes, for this horse in this gait. */
  function beatOf(gait, pace = 1) {
    const g = gait === 'halt' ? 'walk' : gait;
    return root.HorseMoves.GAITS[g].beat(H.speedOf(g, 0, pace)) * (g === 'walk' ? 0.5 : 1);
  }

  // ================================================================ the ride
  function makeSong({ level = 1, seed = 1, pace = 1, not = '' } = {}) {
    const L = LEVELS[level];
    let rnd;
    let list;
    let key;
    for (let go = 0; ; go++) {
      rnd = H.dice(seed + go * 911);
      const left = L.may.slice();
      list = L.plan.map(([gait, extra]) => {
        if (extra) return ['large', gait, 0, extra];
        const fits = left.filter((f) => f[1] === gait);
        const f = fits[Math.floor(rnd() * fits.length)];
        for (let i = left.length - 1; i >= 0; i--) if (left[i][0] === f[0]) left.splice(i, 1);
        return [f[0], f[1], 0];
      });
      key = list.map((f) => f.join('-')).join('/');
      if (key !== not || go > 20) break;
    }
    const last = list[list.length - 1][1];
    const ride = H.build(list, { rein: rnd() < 0.5 ? 1 : -1, end: last });
    const { path } = ride;
    const song = Object.assign(ride, { level, seed, key, tempo: pace, good: L.good });

    // ---------------------------------------------------------------- stretches in one gait, each a whole number of half bars
    const bits = [];
    let c = 0;
    let t = 0;
    let gait = 'walk';
    let s = 0;
    for (const ch of ride.changes) {
      const own = beatOf(gait, pace);
      const strides = (ch.s - s) / (H.speedOf(gait, 0, pace) * own);
      const n = bits.length ? Math.max(2, 2 * Math.round(strides / 2)) : 8;
      // where that does not come out even, the horse goes half of it by the length of its strides, and the band the other half by the beat
      const T = bits.length ? own * Math.sqrt(n / strides) ** -1 : own;
      bits.push({ gait, c0: c, c1: c + n, t0: t, T, s0: s, s1: ch.s });
      c += n;
      t += n * T;
      s = ch.s;
      gait = ch.to;
    }
    const bitAt = (at) => bits.find((b) => at < b.c1) || bits[bits.length - 1];
    song.bits = bits;
    song.beats = c;
    song.timeAt = (at) => {
      const b = bitAt(at);
      return b.t0 + (at - b.c0) * b.T;
    };
    song.countAt = (sec) => {
      const b = bits.find((q) => sec < q.t0 + (q.c1 - q.c0) * q.T) || bits[bits.length - 1];
      return b.c0 + (sec - b.t0) / b.T;
    };
    song.beatAt = (at) => bitAt(Math.max(0, at)).T;
    song.gaitAt = (at) => (at < 0 || at >= song.beats ? 'halt' : bitAt(at).gait);

    // ---------------------------------------------------------------- what to do, and on which beat
    const cues = [];
    const free = (a, b = a) => cues.every((q) => (q.to || q.c) + L.gap <= a || q.c >= b + L.gap);
    const put = (cue) => cues.push({ to: 0, ...cue });
    const order = H.GAITS;
    let was = 'halt';
    [{ at: 0, to: 'walk' }, ...bits.map((b, i) => ({ at: b.c1, to: ride.changes[i].to }))].forEach(({ at, to }) => {
      const by = order.indexOf(to) - order.indexOf(was);
      const way = Math.sign(by);
      for (let i = 1; i <= Math.abs(by); i++) put({ c: at - Math.abs(by) + i, key: way > 0 ? 'up' : 'down', kind: 'gait', gait: order[order.indexOf(was) + way * i] });
      was = to;
    });
    // where the line begins to bend another way
    const turns = [];
    for (let d = 0, sign = 0, run = null; d < path.length; d += 0.25) {
      const { k } = path.at(d);
      const now = k > 0.02 ? 1 : k < -0.02 ? -1 : 0;
      if (now !== sign && now) turns.push((run = { s: d, way: now, angle: 0 }));
      if (now) run.angle += Math.abs(k) * 0.25;
      sign = now;
    }
    const rough = (d) => {
      const b = bits.find((q) => d < q.s1) || bits[bits.length - 1];
      return b.c0 + ((d - b.s0) / (b.s1 - b.s0)) * (b.c1 - b.c0);
    };
    for (const turn of turns) {
      const at = Math.round(rough(turn.s) - 0.25);
      if (at < 9 || at > c - 4) continue;
      const key = turn.way > 0 ? 'left' : 'right';
      const twice = level > 1 && turn.angle > 2.9 && free(at - 1, at);
      if (twice) put({ c: at - 1, key, kind: 'turn', first: true });
      if (twice || free(at)) put({ c: at, key, kind: 'turn' });
      else if (free(at + 1)) put({ c: at + 1, key, kind: 'turn' });
      else if (free(at - 1)) put({ c: at - 1, key, kind: 'turn' });
    }
    cues.sort((a, b) => a.c - b.c);
    // and something to do in between
    const bendIn = (a, b) => {
      let most = 0;
      for (let q = a; q <= b; q += 0.5) {
        const m = bitAt(q);
        most = Math.max(most, Math.abs(path.at(m.s0 + ((q - m.c0) / (m.c1 - m.c0)) * (m.s1 - m.s0)).k));
      }
      return most;
    };
    const fill = (a, b) => {
      const room = b - a;
      if (room <= L.fill || room < 4) return;
      const g = bitAt(a + 0.5).gait;
      if (g === 'canter' && level > 1 && room >= 5) {
        // changes of leg, where it goes straight on
        const most = level === 2 ? 1 : Math.min(3, Math.floor((room - 2) / 2));
        const spots = Array.from({ length: Math.max(0, room - 3) }, (_, i) => a + 2 + i);
        if (level === 2) spots.sort((p, q) => Math.abs(p - (a + b) / 2) - Math.abs(q - (a + b) / 2)); // one, in the middle
        for (let n = most; n > 0; n--) for (const from of spots) {
          if (from + (n - 1) * 2 > b - 2) continue;
          if (bendIn(from - 0.5, from + (n - 1) * 2 + 1) > 0.02) continue;
          for (let i = 0; i < n; i++) put({ c: from + i * 2, key: 'change', kind: 'change' });
          fill(a, from);
          return void fill(from + (n - 1) * 2, b);
        }
      }
      const most = room - 2; // a beat to breathe before and after
      const long = room < 7 || (level === 3 && rnd() < 0.6) ? 2 : room > 9 && rnd() < 0.4 ? 4 : 3;
      const from = room > 9 ? a + 2 + Math.floor(rnd() * 2) : a + Math.floor((room - Math.min(long, most)) / 2);
      put({ c: from, to: from + long, key: g !== 'walk' && bendIn(from, from + long) > 0.09 ? 'steady' : 'long', kind: 'hold' });
      fill(from + long, b);
    };
    const set = cues.map((q) => q.c);
    for (let i = 1; i < set.length; i++) if (set[i - 1] >= 0) fill(set[i - 1], set[i]);
    cues.sort((a, b) => a.c - b.c);
    cues.forEach((q) => {
      q.t = song.timeAt(q.c);
      if (q.to) q.t2 = song.timeAt(q.to);
    });
    song.cues = cues;

    // ---------------------------------------------------------------- where the horse is on each beat
    const FINE = 4;
    for (const b of bits) {
      const sum = [0];
      const weight = (at) => (cues.some((q) => q.to && at >= q.c && at < q.to) ? (cues.find((q) => q.to && at >= q.c && at < q.to).key === 'long' ? 1.2 : 0.84) : 1);
      for (let i = 0; i < (b.c1 - b.c0) * FINE; i++) sum.push(sum[i] + weight(b.c0 + i / FINE));
      b.sum = sum;
    }
    song.placeAt = (at) => {
      if (at <= 0) return 0;
      if (at >= song.beats) return bits[bits.length - 1].s1;
      const b = bitAt(at);
      const i = (at - b.c0) * FINE;
      const f = Math.floor(i);
      return b.s0 + ((b.sum[f] + ((b.sum[f + 1] || b.sum[f]) - b.sum[f]) * (i - f)) / b.sum[b.sum.length - 1]) * (b.s1 - b.s0);
    };
    // the line on the sand shows the long and the steady strides too
    for (const q of cues) if (q.to) {
      ride.pace.push({ s: song.placeAt(q.c), gait: bitAt(q.c).gait, stride: q.key === 'long' ? 1 : -1 }, { s: song.placeAt(q.to), gait: bitAt(q.to - 0.01).gait, stride: 0 });
    }
    ride.pace.sort((p, q) => p.s - q.s);
    ride.figures.forEach((f) => (f.c = rough(f.from)));
    Object.assign(song, compose(song, H.dice(seed * 3 + level)));
    return song;
  }

  // ================================================================ the tune
  const MODES = { major: [0, 2, 4, 5, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };
  // chords as steps of the scale, one for every two beats of a phrase of eight
  const CHORDS = {
    major: { A: [[0, 3, 0, 4], [0, 5, 3, 4], [0, 0, 3, 4]], B: [[5, 3, 0, 4], [3, 0, 1, 4], [3, 4, 5, 4]] },
    mixolydian: { A: [[0, 6, 3, 0], [0, 3, 6, 0], [0, 0, 6, 3]], B: [[3, 0, 6, 3], [5, 3, 6, 6], [3, 6, 0, 6]] },
    dorian: { A: [[0, 3, 0, 6], [0, 6, 3, 0], [0, 2, 3, 6]], B: [[2, 6, 3, 0], [2, 3, 6, 6], [3, 0, 6, 0]] },
  };
  const third = 1 / 3;
  // two beats of melody, as lengths. A canter goes in threes
  const RHYTHM = {
    walk: [[1, 1], [0.5, 0.5, 1], [1.5, 0.5], [1, 0.5, 0.5]],
    trot: [[0.5, 0.5, 0.5, 0.5], [0.5, 0.25, 0.25, 0.5, 0.5], [1, 0.5, 0.5], [0.75, 0.25, 0.5, 0.5], [0.5, 0.5, 0.5, 0.25, 0.25]],
    canter: [[2 * third, third, 2 * third, third], [third, third, third, 1], [1, 2 * third, third], [third, third, third, 2 * third, third]],
  };
  const REST = { walk: [2], trot: [1, 1], canter: [1, 1] };
  const FORM = 'AABACCBA';
  // how a line of eight beats rises and falls, in steps of the scale
  const SHAPES = [[0, 2, 4, 2, 5, 4, 2, 0], [0, -1, 2, 4, 5, 3, 1, 0], [4, 5, 4, 2, 3, 1, -1, 0], [0, 2, 1, 3, 2, 5, 4, 0], [2, 4, 6, 4, 2, 1, -1, 0], [4, 2, 0, 2, 4, 5, 2, 0]];

  function compose(song, rnd) {
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const mode = pick(['major', 'major', 'mixolydian', 'dorian']);
    const scale = MODES[mode];
    const root0 = 43 + Math.floor(rnd() * 8); // from G to D
    const pitch = (step) => root0 + 12 * Math.floor(step / 7) + scale[((step % 7) + 7) % 7];
    // what each part of the form sounds like: the same dice every time it comes back
    const parts = {};
    for (const p of 'ABC') {
      parts[p] = { chords: pick(CHORDS[mode][p === 'A' ? 'A' : 'B']), seed: Math.floor(rnd() * 1e6), high: p === 'A' ? 0 : p === 'B' ? 2 : 1 };
    }
    const notes = [];
    const put = (c, d, m, voice, layer, g = 1) => notes.push({ c, d, m, voice, layer, g });
    const chordAt = [];
    let phrase = 0;
    for (const [n, b] of song.bits.entries()) {
      if (!n) {
        // walking on: only the bass and a chord, to find the beat by
        for (let c = 0; c < b.c1; c += 2) {
          const deg = c % 8 === 6 ? 4 : 0;
          chordAt[c / 2] = deg;
          bed(c, deg, 'walk');
        }
        continue;
      }
      for (let c = b.c0; c < b.c1; phrase++) {
        const len = Math.min(8, b.c1 - c);
        const part = parts[FORM[phrase % FORM.length]];
        const dice = H.dice(part.seed);
        const cells = [Math.floor(dice() * 9), Math.floor(dice() * 9)];
        const shape = SHAPES[Math.floor(dice() * SHAPES.length)];
        const end = c + len >= song.beats;
        const degs = Array.from({ length: len / 2 }, (_, i) => {
          if (end && len / 2 - i <= 2) return i === len / 2 - 1 ? 0 : 4;
          return part.chords[(i + (len < 8 ? 4 - len / 2 : 0)) % 4];
        });
        // first a chord note for every beat, near the shape and never the same one twice running if it can be helped
        const strong = [];
        for (let i = 0; i < len; i++) {
          const deg = degs[i >> 1];
          const want = 14 + part.high + shape[(i + 8 - len) % 8];
          const tones = [0, 2, 4].flatMap((q) => [deg + q + 7, deg + q + 14, deg + q + 21]).filter((q) => q >= 11 && q <= 21);
          const cost = (q) => Math.abs(q - want) + (q === strong[i - 1] ? 2.2 : 0) + (i && Math.abs(q - strong[i - 1]) > 4 ? 2 : 0);
          strong.push(tones.reduce((p, q) => (cost(q) < cost(p) ? q : p)));
        }
        for (let i = 0; i < len / 2; i++) {
          const closing = i === len / 2 - 1;
          const deg = degs[i];
          const at = c + i * 2;
          chordAt[at / 2] = deg;
          bed(at, deg, b.gait);
          const all = RHYTHM[b.gait];
          const lens = closing ? REST[b.gait] : all[cells[i % 2] % all.length];
          let on = 0;
          for (const [j, d] of lens.entries()) {
            if (closing && j && !end) break; // a breath at the end of a line
            const beat = Math.floor(on + 0.01);
            const from = strong[i * 2 + beat];
            const to = strong[Math.min(len - 1, i * 2 + beat + 1)];
            const part2 = on + 0.01 - beat; // how far between this beat and the next
            let step = from;
            if (part2 > 0.1) {
              // on the way to the next: through the notes between, or round it if there are none
              const gap = to - from;
              step = Math.abs(gap) > 1 ? from + Math.sign(gap) * Math.max(1, Math.round(Math.abs(gap) * part2)) : from + (gap === 0 ? (dice() < 0.5 ? 1 : -1) : -Math.sign(gap)) * (part2 > 0.6 ? 1 : 2);
            }
            const first = part2 < 0.1;
            put(at + on, d * (closing ? 1.3 : 0.92), pitch(step), 'tune', 2, first ? 1 : 0.8);
            // the second voice, a third or a sixth under it
            if (first) put(at + on, d * 0.92, pitch(step - ([2, 4].includes((((step - deg) % 7) + 7) % 7) ? 2 : 3)), 'second', 3, 0.8);
            on += d;
          }
          // little bells on top
          for (const [j, q] of [0, 4, 2, 4].entries()) if (b.gait !== 'walk' || j % 2 === 0) put(at + j * 0.5 * (b.gait === 'canter' ? (j % 2 ? 4 / 3 : 1) : 1), 0.5, pitch(deg % 7 + q + 21), 'bell', 4, j ? 0.6 : 1);
        }
        c += len;
      }
    }
    /** Bass and chords under two beats. */
    function bed(c, deg, gait) {
      const low = deg > 4 ? deg - 7 : deg;
      put(c, gait === 'walk' ? 1.8 : 0.8, pitch(low), 'bass', 1);
      put(c + 1, 0.8, pitch(low + (low > 0 ? -3 : 4)), 'bass', 1, 0.8);
      const three = [0, 2, 4].map((q) => pitch(((deg + q) % 7) + 7));
      const when = { walk: [[0, 1.9]], trot: [[0.5, 0.32], [1.5, 0.32]], canter: [[third, 0.24], [2 * third, 0.24], [1 + third, 0.24], [1 + 2 * third, 0.24]] }[gait];
      for (const [on, d] of when) for (const m of three) put(c + on, d, m, 'chord', 1, gait === 'canter' && Math.abs((on % 1) - third) > 0.01 ? 0.7 : 1);
    }
    // and the last chord, held while the horse stands
    for (const q of [0, 4, 7, 9, 11, 14]) put(song.beats, 5, pitch(q), q < 5 ? 'bass' : 'chord', 1);
    put(song.beats, 5, pitch(21), 'tune', 2);
    for (const [i, q] of [14, 16, 18, 21, 23, 25, 28].entries()) put(song.beats + i * 0.25, 2, pitch(q), 'bell', 1);
    notes.sort((a, b) => a.c - b.c);
    const NAMES = ['Hay for Two', 'The Long Way Home', 'Buttercup Lane', 'Rosin and Rye', 'Six Gates', 'The Miller\'s Grey', 'Sunday Boots', 'Larks on the Wire', 'Barn Swallow', 'Two Mile Tune', 'Clover Honey', 'The Ferryman\'s Mare', 'Applejack', 'Low Bridge', 'Lantern Night', 'Three Rivers'];
    return {
      notes, mode, root: root0, title: pick(NAMES),
      /** A bright note that fits the chord on this beat: what a well-timed press sounds like. */
      toneAt: (c, n = 0) => pitch((chordAt[clamp(Math.floor(c / 2), 0, chordAt.length - 1)] % 7) + [0, 2, 4][n % 3] + 21),
    };
  }

  // ================================================================ the player's hands
  function dance(song, { schooling = 0.5, lag = 0 } = {}) {
    // a schooled horse makes more of a press that was not quite on the beat
    const good = song.good * lerp(0.8, 1.25, schooling);
    const cues = song.cues.map((q) => ({ ...q, off: null, q: null, held: false }));
    const me = {
      song, cues, good,
      t: song.timeAt(-LEAD_IN), c: -LEAD_IN,
      lag, // seconds: how late this player and this machine are, learned on the way
      full: 2, run: 0, best: 0, // how much of the band plays; good ones in a row
      strays: 0, news: [], done: false, score: 0,
      gait: 'halt',
    };
    const offs = [];
    const settle = (cue, q, words) => {
      cue.q = q;
      const fine = q >= 0.75;
      me.run = fine ? me.run + 1 : q > 0.3 ? me.run : 0;
      me.best = Math.max(me.best, me.run);
      if (fine && me.run && me.run % 4 === 0) me.full = Math.min(4, me.full + 1);
      if (q <= 0.05) me.full = Math.max(1, me.full - 1);
      me.news.push({ cue, q, words });
    };
    const worth = (off, wide = 1) => 1 - clamp((Math.abs(off) - good * wide) / (LATE - good * wide));
    const say = (off, q) => (q >= 0.999 ? 'On the beat' : `${Math.abs(off) < 0.15 ? 'A little ' : 'Too '}${off < 0 ? 'early' : 'late'}`);
    const take = (cue) => {
      if (cue.kind === 'gait') me.gait = cue.gait;
      cue.at = me.t;
    };

    me.press = (key) => {
      if (me.done || me.t < -0.6) return null;
      const open = cues.filter((q) => q.q === null && q.off === null && q.key === key && Math.abs(me.t - q.t) < LATE);
      const cue = open.sort((a, b) => Math.abs(me.t - a.t) - Math.abs(me.t - b.t))[0];
      if (!cue) {
        me.strays++;
        me.run = 0;
        me.news.push({ cue: null, q: 0, words: 'Not now', key });
        return null;
      }
      const raw = me.t - cue.t;
      offs.push(raw);
      cue.off = raw - me.lag;
      // everybody is a little late, and so is every keyboard: what is always the same does not count
      const some = offs.slice(-9).sort((a, b) => a - b);
      if (offs.length >= 5) me.lag += (clamp(some[some.length >> 1], -0.08, 0.12) - me.lag) * 0.3;
      take(cue);
      const q = worth(cue.off);
      if (cue.to) {
        cue.held = true;
        cue.start = q;
        me.news.push({ cue, q, words: say(cue.off, q), holding: true });
      } else settle(cue, q, say(cue.off, q));
      return cue;
    };
    me.release = (key) => {
      const cue = cues.find((q) => q.held && q.key === key);
      if (!cue) return;
      cue.held = false;
      const off = me.t - cue.t2 - me.lag;
      const end = off > 0 ? worth(off, 1.6) : Math.max(worth(off, 1.6), clamp((me.t - cue.t) / (cue.t2 - cue.t)) * 0.7);
      settle(cue, cue.start * 0.6 + end * 0.4, end >= 0.999 ? say(cue.off, cue.start) : off < 0 ? 'Let go early' : 'Held too long');
    };
    me.step = (dt) => {
      me.news = [];
      if (me.done) return;
      me.t += dt;
      me.c = song.countAt(me.t);
      for (const q of cues) {
        if (q.t > me.t) break;
        if (q.q !== null) continue;
        if (q.held && me.t > q.t2 + LATE) me.release(q.key);
        else if (q.off === null && me.t > q.t + LATE) {
          q.missed = true;
          take(q); // the horse knows the ride too, and does it by itself, late
          settle(q, 0, 'Missed');
        }
      }
      if (me.t > song.timeAt(song.beats) + 1.9) finish();
    };
    function finish() {
      me.done = true;
      const of = cues.length;
      me.hit = cues.filter((q) => q.q >= 0.75).length;
      const sum = cues.reduce((a, q) => a + q.q, 0) / of;
      me.score = Math.round(clamp(100 * sum - Math.min(18, me.strays * 1.2), 0, 100));
      const { figures } = song;
      me.marks = figures.map((f, i) => {
        const mine = cues.filter((q) => q.c >= f.c - 1.5 && (i === figures.length - 1 || q.c < figures[i + 1].c - 1.5));
        const got = mine.filter((q) => q.q >= 0.75).length;
        return { name: f.name, way: f.way, of: mine.length, hit: got, mark: mine.length ? Math.round((mine.reduce((a, q) => a + q.q, 0) / mine.length) * 20) / 2 : 10 };
      });
      const real = offs.reduce((a, v) => a + v, 0) / Math.max(1, offs.length);
      me.lean = real;
    }
    return me;
  }

  // ================================================================ the horse, keeping time
  /** Leads the horse along the song's line. rider: HockAndHoof.rider(horse, …). */
  function partner(dance, horse, rider) {
    const { song } = dance;
    const { path } = song;
    // told: news from the hands that came between two steps
    const me = { s: 0, off: 0, turned: 0, behind: 0, told: [] };
    let wide = 0;
    let look = 0;
    let lead = null;
    me.step = (dt) => {
      const { x, z, heading } = horse.at;
      // where on the line it is
      const p = path.at(me.s);
      me.s = clamp(me.s + (x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h), Math.max(0, me.s - 0.5), me.s + 0.5);
      const q = path.at(me.s);
      me.off = -(x - q.x) * Math.sin(q.h) - (z - q.z) * Math.cos(q.h);
      me.turned = H.near(heading - q.h);
      for (const n of [...me.told.splice(0), ...dance.news]) {
        if (!n.cue || n.cue.heard) continue;
        n.cue.heard = true;
        const { key, kind } = n.cue;
        if (kind === 'turn') {
          const way = key === 'left' ? 1 : -1;
          if (n.cue.missed) wide = -way * 0.55; // nobody told it, so it swings out
          else look = way * 0.7;
        }
        if (kind === 'change' && !n.cue.missed) lead = (lead || horse.lead) === 'L' ? 'R' : 'L';
      }
      wide *= Math.exp(-dt * 0.9);
      look = Math.sign(look) * Math.max(0, Math.abs(look) - dt);
      const bend = Math.abs(path.at(me.s + horse.speed * 0.35).k);
      if (bend > 0.03) lead = null; // on a bend it goes on the inside leg

      const to = H.GAITS.indexOf(dance.gait);
      if (rider.gait !== to) rider.ask(to);
      // it holds the line by itself; if it ever gets well off it, it is turned towards the line further on
      let steer = 0;
      if (Math.abs(me.off) > 1.3 || Math.abs(me.turned) > 0.6) {
        const on = path.at(me.s + 3 + horse.speed * 0.5);
        steer = clamp(H.near(Math.atan2(-(on.z - z), on.x - x) - heading) * 2.2, -1, 1);
      }
      rider.step(dt, { steer, stride: 0 }, { k: path.at(me.s + horse.speed * 0.3).k, off: me.off - wide, turned: me.turned, help: 1 });
      horse.ask.lead = lead;
      if (look) horse.ask.look = look * 22;

      // as fast as the music wants it, and a little more or less to be in the right place
      const c = dance.c;
      const should = song.placeAt(c);
      me.behind = should - me.s;
      const T = song.beatAt(c);
      const v = (song.placeAt(c + 0.6) - song.placeAt(c)) / (0.6 * T);
      if (dance.gait === 'halt') horse.ask.speed = 0;
      else {
        const [least, most] = { walk: [0.9, 2.3], trot: [2.2, 4.6], canter: [4, 7.6] }[dance.gait];
        horse.ask.speed = clamp(v + clamp(me.behind * 0.45, -0.14 * v, 0.14 * v), least, most);
        // hoof on the beat: the stride is made as long as a beat, then hurried or held a little until it falls right
        const stride = horse.stride();
        const own = stride.seconds * horse.ask.tempo;
        const beat = T * (dance.gait === 'walk' ? 2 : 1);
        const turnsIn = { walk: 2, trot: 2, canter: 1 }[dance.gait]; // times the same thing happens in a stride
        const want = c * (dance.gait === 'walk' ? 0.5 : 1);
        me.slip = near0((want - stride.beat) * turnsIn) / turnsIn; // strides it is behind the beat
        horse.ask.tempo = dance.gait === song.gaitAt(c) && horse.gait === dance.gait ? clamp((own / beat) * (1 + clamp(me.slip * 0.5, -0.1, 0.1)), 0.85, 1.15) : 1;
      }
    };
    return me;
  }

  H.Music = { LEVELS, KEYS, LEAD_IN, LATE, beatOf };
  Object.assign(H, { makeSong, dance, partner });
  if (typeof module !== 'undefined' && module.exports) module.exports = H;
})();
