/* Brinkhold's people, frame by frame, and the bugs that climb up at them. Dev only (see sprites.js). */
(() => {
  const SP = window.SPRITES, K = window.CAST; const { people, bugs } = K; const TAU = Math.PI * 2;
  /** A stride: hip, knee and foot of both legs at phase t. */
  const stride = (t, len = 13, up = 8) => { const leg = (p, hip) => { const f = Math.cos(p) * len, l = Math.max(0, -Math.sin(p)) * up; return [hip, 46, hip * 0.4 + f * 0.45 + 5, 26 + l * 0.7, f - 1, 4 + l]; }; return { a: leg(t * TAU, 3), b: leg(t * TAU + Math.PI, -3) }; };
  const rung = (t) => { const leg = (p, hip) => { const l = (0.5 + 0.5 * Math.sin(p)) * 16; return [hip, 46, hip + 11, 30 + l * 0.6, hip + 5, 5 + l]; }; return { a: leg(t * TAU, 3), b: leg(t * TAU + Math.PI, -2) }; };
  const k = 0.285; const BOX = [-17, -36, 17, 2];
  /** Lit half by daylight, half by their own lamp, and a little brighter than the rooms so they read at a distance. */
  const light = { up: '#b09a88', down: '#33383a', amb: 0.85, key: { dir: [0.6, -0.7, 0.3], col: '#f0dcc2', k: 0.75 }, rim: { dir: [0.92, -0.38], col: '#ecd9c2', k: 1.1 } };
  function figure(who, side, o) {
    const put = (n, q) => SP.add(`c.${who}.${side}.${n}`, BOX, 3.4, (S, x, y) => { people[who](S, x, y - (q.lift || 0) * k, k, { side, col: o.col, ...q }); S.lights.forEach((l) => (l.k *= 0.75)); }, { light, bloom: 0.5, shadow: 0.45, dab: 0.32, keep: 0.5, grade: { sat: 0.8 } });
    for (let i = 0; i < 6; i++) put('walk' + i, { pose: 'stand', legs: stride(i / 6), lift: Math.abs(Math.sin((i / 6) * TAU)) * 1.6 });
    for (let i = 0; i < 6; i++) put('haul' + i, { pose: 'haul', legs: stride(i / 6, 11, 6), lift: Math.abs(Math.sin((i / 6) * TAU)) * 1.4 });
    for (let i = 0; i < 4; i++) put('gun' + i, { pose: 'gun', legs: stride(i / 4, 12, 7) });
    for (let i = 0; i < 4; i++) put('dig' + i, { pose: 'dig', hand: [[21, 76], [24, 70], [25, 60], [23, 66]][i], swing: [-0.7, 0.1, 0.75, 0.2][i] });
    for (let i = 0; i < 4; i++) put('climb' + i, { pose: 'stand', legs: rung(i / 4), hand: [15, [92, 84, 74, 84][i]] });
    for (let i = 0; i < 2; i++) put('work' + i, { pose: 'stand', hand: [19, [58, 66][i]] });
    put('stand', { pose: 'stand' }); put('guard', { pose: 'gun' });
  }
  SP.sets.crewA = () => { figure('lampback', 'blue', {}); figure('lampback', 'red', {}); };
  SP.sets.crewB = () => { figure('runner', 'blue', {}); figure('runner', 'red', {}); };

  SP.sets.climbers = () => {
    // seen side on, climbing a wall: drawn walking right and turned by the game
    for (const [id, box, s, wob] of [['angler', [-34, -32, 24, 3], 2.6, 0.02], ['boneback', [-34, -24, 24, 3], 2.6, 0], ['stilt', [-32, -40, 34, 3], 2.6, 0]]) for (let i = 0; i < 2; i++) SP.add(`bug.${id}.${i}`, box, s, (S, x, y) => bugs[id](S, x, y - i * 0.6, 0.26 * (1 + i * wob), {}), { light: { ...SP.LIGHT, amb: 0.6 }, bloom: 0.6, shadow: 0.3, dab: 0.4, keep: 0.45, grade: { sat: 0.72 } });
  };
})();
