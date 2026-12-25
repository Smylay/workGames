// Riding to music in Hock and Hoof, in Node: every tune fits its ride and its horse, the horse keeps time and stays on its
// line, the tune is in tune, better hands score more, and hammering on the keys does not pay.
const assert = require('assert');
const { dance, H } = require('./hock-dancer.cjs');
const say = (...a) => console.log('[hock-music]', ...a);
const { RING, Music } = H;

// ---------------------------------------------------------------- the songs
const seen = new Set();
for (let i = 0; i < 90; i++) {
  const level = 1 + (i % 3);
  const pace = [0.94, 1, 1.08][Math.floor(i / 3) % 3];
  const song = H.makeSong({ level, seed: i * 7 + 1, pace });
  const at = `level ${level}, seed ${i * 7 + 1}`;
  seen.add(song.key);
  const seconds = song.timeAt(song.beats);
  assert(seconds > 60 && seconds < 175, `${at}: ${seconds.toFixed(0)} s`);
  let last = { c: -9 };
  let longest = 0;
  for (const q of song.cues) {
    assert(Music.KEYS.includes(q.key) && Number.isInteger(q.c) && q.c >= 0 && q.c <= song.beats, at);
    assert(q.c > (last.to || last.c), `${at}: two things on beat ${q.c}`);
    if (q.key === 'change') assert.strictEqual(song.gaitAt(q.c), 'canter', `${at}: a change of leg only in canter`);
    if (q.to) assert(q.to - q.c >= 2 && q.to <= song.beats, at);
    longest = Math.max(longest, song.timeAt(q.c) - song.timeAt(Math.max(0, last.to || last.c)));
    last = q;
  }
  assert(longest < 7, `${at}: nothing to do for ${longest.toFixed(1)} s`);
  // the gaits asked for add up, and it ends standing at X
  const gaits = song.cues.filter((q) => q.kind === 'gait');
  gaits.forEach((q, n) => assert.strictEqual(Math.abs(H.GAITS.indexOf(q.gait) - H.GAITS.indexOf(n ? gaits[n - 1].gait : 'halt')), 1, at));
  assert.strictEqual(gaits[gaits.length - 1].gait, 'halt');
  const X = song.path.at(song.placeAt(song.beats));
  assert(Math.hypot(X.x, X.z) < 0.3, `${at}: the last beat is at X`);
  // no stretch hurries or holds the horse much
  for (const b of song.bits.slice(1)) {
    const v = (b.s1 - b.s0) / ((b.c1 - b.c0) * b.T) / H.speedOf(b.gait, 0, pace);
    assert(v > 0.88 && v < 1.12, `${at}: ${b.gait} at ${v.toFixed(2)} of its pace`);
  }
  for (let c = 0, was = 0; c < song.beats; c += 0.25) {
    assert(song.placeAt(c) >= was - 1e-6, 'always forward');
    was = song.placeAt(c);
    assert(Math.abs(song.countAt(song.timeAt(c)) - c) < 1e-6);
  }
  // in tune: every note from one scale
  const scale = { major: [0, 2, 4, 5, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], dorian: [0, 2, 3, 5, 7, 9, 10] }[song.mode];
  for (const n of song.notes) {
    assert(scale.includes((((n.m - song.root) % 12) + 12) % 12), `${at}: a wrong note`);
    assert(n.m >= 36 && n.m < 108 && n.d > 0 && n.c >= 0);
  }
  const tune = song.notes.filter((n) => n.voice === 'tune');
  let still = 0;
  tune.forEach((n, k) => {
    if (k) assert(Math.abs(n.m - tune[k - 1].m) <= 19, `${at}: a leap of ${n.m - tune[k - 1].m}`);
    still = k && n.m === tune[k - 1].m ? still + 1 : 0;
    assert(still < 4, `${at}: stuck on a note`);
  });
}
assert(seen.size > 40, `${seen.size} different rides`);

// ---------------------------------------------------------------- the horse
let off = 0;
const slips = [];
for (const level of [1, 2, 3]) for (const horse of H.HORSES) {
  const r = dance({
    level, horse, seed: level * 11 + 2, skill: 1,
    each({ dance: d, lead, horse: me, song }) {
      off = Math.max(off, Math.abs(lead.off));
      assert(Math.abs(lead.off) < 2.4, `${horse.name} at level ${level}: ${lead.off.toFixed(1)} m off the line`);
      assert(Math.abs(me.at.x) < RING.long && Math.abs(me.at.z) < RING.wide);
      const b = song.bits.find((q) => d.c < q.c1);
      if (b && d.c > b.c0 + 5 && d.c < b.c1 - 1 && me.gait === d.gait && d.gait === b.gait) slips.push(Math.abs(lead.slip) * b.T * (b.gait === 'walk' ? 2 : 1));
      if (d.done) {
        assert.strictEqual(me.doing, 'halt', 'it stands at the end');
        assert(Math.hypot(me.at.x, me.at.z) < 1.4, `${horse.name}: stands ${Math.hypot(me.at.x, me.at.z).toFixed(1)} m from X`);
      }
    },
  });
  assert(r.done && r.score >= 95, `${horse.name}: ${r.score}`);
}
slips.sort((a, b) => a - b);
const late = slips[Math.floor(slips.length * 0.95)] * 1000;
say(`never more than ${off.toFixed(1)} m off the line; 95 of 100 strides land within ${late.toFixed(0)} ms of the beat`);
assert(late < 40);

// ---------------------------------------------------------------- the hands
const mean = (skill, level, more = {}) => [3, 14, 25, 36, 47].reduce((a, seed) => a + dance({ skill, level, seed, ...more }).score, 0) / 5;
for (const level of [1, 2, 3]) {
  const [poor, fair, good] = [0, 0.5, 1].map((s) => mean(s, level));
  say(`level ${level}: ${poor.toFixed(0)}, ${fair.toFixed(0)}, ${good.toFixed(0)}%`);
  assert(good > fair + 2 && fair > poor + 4, 'better hands score more');
  assert(poor > 55, 'and a first go is no disaster');
}
// always the same bit late, as with a slow screen or wireless keys: learned, and not held against anybody
const slow = mean(0.9, 2, { late: 0.085 });
say(`always 85 ms late: ${slow.toFixed(0)}%`);
assert(slow > 88);
const by = (fn) => {
  const song = H.makeSong({ level: 2, seed: 5 });
  const d = H.dance(song, H.HORSES[1]);
  for (let i = 0; !d.done && i < 60 * 300; i++) {
    d.step(1 / 60);
    fn(d, i);
  }
  return d;
};
const none = by(() => {});
assert(none.done && none.score === 0 && none.full === 1, 'with no keys at all the horse still finishes, and the bass still plays');
const mash = by((d, i) => i % 6 === 0 && Music.KEYS.forEach((k) => (d.press(k), d.release(k))));
say(`every key all the time: ${mash.score}%`);
assert(mash.score < 60, `hammering does not pay: ${mash.score}`);
say('ok');
