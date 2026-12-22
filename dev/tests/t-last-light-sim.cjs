// Last Light's rules, in Node with no browser: the maps can always be crossed, each world keeps its character,
// every weapon works, a run can be won, and walking in a circle loses.
// The parts run side by side. One part on its own: node dev/tests/t-last-light-sim.cjs maps
const { spawn } = require('child_process');
const { playRun, create, D } = require('./last-light-pilot.cjs');
const { World, N } = require('../../games/last-light/world.js');
const KINDS = ['planet', 'caves', 'station'];
const check = (ok, what) => {
  console.log(`${ok ? '  ok' : 'FAIL'}: ${what}`);
  if (!ok) process.exitCode = 1;
};

const parts = {
  /** From the start you can walk to every side of the map, and open ground falls from planet to station. */
  maps() {
    const open = {};
    for (const kind of KINDS) {
      let wide = 0;
      let floor = 0;
      let worst = 1;
      for (const seed of [3, 41, 77, 1234]) {
        const w = World(kind, seed);
        const at = w.start(); // a cell
        const s = { x: Math.floor(at[0] / N), y: Math.floor(at[1] / N) };
        const R = 9;
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) w.piece(s.x + x, s.y + y);
        const size = (2 * R + 1) * N;
        const x0 = (s.x - R) * N;
        const y0 = (s.y - R) * N;
        const free = (x, y) => x >= 0 && y >= 0 && x < size && y < size && [0, 3].includes(w.code(x0 + x, y0 + y));
        const seen = new Uint8Array(size * size);
        let q = [];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!q.length && free(R * N + x, R * N + y)) q.push([R * N + x, R * N + y]);
        for (const [x, y] of q) seen[y * size + x] = 1;
        while (q.length) {
          const next = [];
          for (const [x, y] of q)
            for (const [i, j] of [
              [x + 1, y],
              [x - 1, y],
              [x, y + 1],
              [x, y - 1],
            ])
              if (free(i, j) && !seen[j * size + i]) {
                seen[j * size + i] = 1;
                next.push([i, j]);
              }
          q = next;
        }
        // Only the middle counts: ground at the rim may be reached from outside the square.
        let all = 0;
        let got = 0;
        for (let y = N * 3; y < size - N * 3; y++) {
          for (let x = N * 3; x < size - N * 3; x++) {
            if (!free(x, y)) continue;
            all += 1;
            got += seen[y * size + x];
            let run = 1;
            for (let k = 1; free(x + k, y); k++) run += 1;
            for (let k = 1; free(x - k, y); k++) run += 1;
            let down = 1;
            for (let k = 1; free(x, y + k); k++) down += 1;
            for (let k = 1; free(x, y - k); k++) down += 1;
            floor += 1;
            if (Math.min(run, down) > 8) wide += 1;
          }
        }
        worst = Math.min(worst, got / all);
      }
      open[kind] = wide / floor;
      check(worst > 0.97, `${kind}: at least ${(worst * 100).toFixed(1)}% of the floor can be walked to on 4 maps`);
    }
    check(
      open.planet > open.caves && open.caves > open.station,
      `open ground: planet ${Math.round(open.planet * 100)}%, caves ${Math.round(open.caves * 100)}%, station ${Math.round(open.station * 100)}%`,
    );
    const same = (seed) => JSON.stringify([...Array(40)].map((_, i) => World('caves', seed).code(i, 7)));
    check(same(5) === same(5), 'the same seed gives the same map');
  },

  /** Every weapon on either path, and every fusion, hurts what is around you. */
  weapons() {
    const weak = [];
    const list = [
      ...Object.keys(D.WEAPONS).flatMap((id) => [
        [id, 'a'],
        [id, 'b'],
      ]),
      ...Object.keys(D.FUSIONS).map((id) => [id, null]),
    ];
    for (const [id, path] of list) {
      const S = create({ kind: 'planet', seed: 12, weather: 'clear' });
      for (const k of Object.keys(S.weapons)) delete S.weapons[k];
      S.give(id, 5, path);
      const p = S.player;
      for (let t = 0; t < 12; t += 1 / 30) {
        p.hp = p.max;
        p.power = 100;
        if (S.foes.length < 25)
          for (let i = 0; i < 6; i++) {
            const a = i * 2.4 + t;
            const x = p.x + Math.sin(a) * 7;
            const z = p.z + Math.cos(a) * 7;
            if (S.fits(x, z, 0.6)) S.spawn(i % 3 ? 'mite' : 'ram', x, z, { rise: 0 });
          }
        if (S.state === 'levelup') S.choose(0);
        S.step(1 / 30, {});
      }
      const sum = Object.values(S.dealt).reduce((a, b) => a + b, 0);
      if (!Number.isFinite(sum) || !(S.dealt[id] > 0)) weak.push(`${id}${path || ''}`);
    }
    check(!weak.length, `all ${list.length} weapon paths and fusions do damage${weak.length ? `, except ${weak.join(', ')}` : ''}`);
    check(
      Object.values(D.FUSIONS).every((f) => f.from.length === 2 && f.from.every((id) => D.WEAPONS[id])),
      'each fusion is made from two real weapons',
    );
  },
};
// Walking in circles gets you hunted and killed, without a single landmark.
for (const kind of KINDS) {
  parts[`circle-${kind}`] = () => {
    const runs = [1, 2, 3].map((i) => playRun(kind, 300 + i * 41, { mode: 'circle', weather: kind === 'planet' ? D.WEATHER[i].id : null, limit: 700 }));
    check(
      runs.every((r) => r.S.state === 'dead' && !r.log.goals.length),
      `${kind}: circling loses all 3 times (${runs.map((r) => `${r.S.state} at ${Math.round(r.S.time)} s`).join(', ')})`,
    );
  };
  // With damage taken cut to a quarter, so this checks that a run can be finished rather than how good the bot is.
  parts[`win-${kind}`] = () => {
    const { S, log } = playRun(kind, 512, { weather: kind === 'planet' ? 'rain' : null, ease: 0.25 });
    check(
      S.state === 'won' && log.goals.length === 3 && log.boss > 0,
      `${kind}: three landmarks and the boss can be done (${S.state} at ${Math.round(S.time)} s, landmarks at ${log.goals.join(', ')} s)`,
    );
    check(log.slowest < 250, `${kind}: slowest step ${log.slowest.toFixed(0)} ms`);
  };
}

const only = process.argv[2];
if (only) parts[only]();
else {
  const names = Object.keys(parts);
  const lane = async () => {
    while (names.length) {
      const name = names.shift();
      await new Promise((done) => {
        let out = '';
        const p = spawn(process.execPath, [__filename, name]);
        p.stdout.on('data', (d) => (out += d));
        p.stderr.on('data', (d) => (out += d));
        p.on('close', (code) => {
          console.log(`[${name}]\n${out.trimEnd()}`);
          if (code) process.exitCode = 1;
          done();
        });
      });
    }
  };
  for (let i = 0; i < Math.min(4, require('os').cpus().length); i++) lane();
}
