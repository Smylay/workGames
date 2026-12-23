// The painted look Brinkhold and Swarmbreak share. The pictures are made ahead of time (dev/art/brink.cjs), and a missing one
// draws nothing without an error, so this checks that every picture the games ask for exists, that each difficulty and map gets
// its own chasm, that both games draw something lit, and that a gun really falls when its rock is shot away.
const { run } = require('./harness.cjs');
globalThis.WorkGames = {};
for (const f of ['brinkhold/atlas.js', '_shared/brink-atlas.js', 'swarmbreak/atlas.js', 'brinkhold/sim.js']) require('../../games/' + f);
const { brinkArt, brinkhold: B } = globalThis.WorkGames;
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

function pictures() {
  const have = new Set();
  for (const atlas of Object.values(brinkArt)) for (const id in atlas.frames) have.add(id);
  const want = [];
  const each = (ids, pre = '') => ids.forEach((id) => want.push(pre + id));
  const n = (id, count) => each(Array.from({ length: count }, (_, i) => `${id}.${i}`));
  // Brinkhold: every room, lit and unlit
  for (const type in B.ROOMS) {
    if (type === 'grapple') continue;
    const id = ['r.', 'g.', 'f.'].map((p) => p + type).find((i) => have.has(i));
    check(id, `no picture for the ${type}`);
    want.push(id + '.off');
  }
  n('rod.whip', 4);
  each(['rod.derrick', 'rod.net', 'end.whip', 'end.derrick', 'end.net', 'sky.pale', 'sky.dusk', 'lure', 'rock']);
  n('spire.bare', 4);
  n('spire.camp', 3);
  n('spire.town', 3);
  n('brood', 4);
  // Swarmbreak
  for (const m of ['mite', 'skitter', 'drone', 'glider', 'shell', 'mother', 'brute', 'titan']) n('m.' + m, 4);
  for (const t of ['gun', 'flame', 'mortar', 'rail', 'arc', 'cryo']) each(['1', '2', '3', 's0', 's1'], `t.${t}.`);
  each(['t.legs', 't.fan', 'core', 'road', 'lamp', 'pit.mist', 'pit.lure', 'pit.brood']);
  each(['crates', 'drums', 'bags', 'pipe', 'scrap', 'hut'], 'junk.');
  n('stone', 5);
  // both
  for (const tone of ['soot', 'dust', 'steam']) n('puff.' + tone, 5);
  n('blast.0', 10);
  n('blast.1', 10);
  n('flame', 6);
  const missing = want.filter((id) => !have.has(id));
  check(!missing.length, `missing pictures: ${missing.join(', ')}`);
  return have.size;
}

/** How dark the darkest tenth of a canvas is, and how light its lightest twentieth. */
const spread = (page, sel) =>
  page.evaluate((s) => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const g = c.getContext('2d');
    g.drawImage(document.querySelector(s), 0, 0, 160, 90);
    const d = g.getImageData(0, 0, 160, 90).data;
    const v = [];
    for (let i = 0; i < d.length; i += 4) v.push(d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1);
    v.sort((a, b) => a - b);
    return { dark: v[(v.length * 0.1) | 0], light: v[(v.length * 0.95) | 0], mean: Math.round(v.reduce((a, b) => a + b, 0) / v.length) };
  }, sel);

async function swarmbreak(page, { shot }) {
  await page.evaluate(() => (location.hash = '/play/swarmbreak'));
  await page.waitForSelector('.sb-mode');
  await page.waitForTimeout(400);
  const menu = await spread(page, '.kit-canvas');
  check(menu.light - menu.dark > 25, `the clifftop should show behind the menu: ${JSON.stringify(menu)}`);
  await shot('menu');
  const deep = await page.evaluate(() => {
    const S = window.__swarm;
    return S.MAPS.map((m, i) => {
      S.start('campaign', i);
      return `${m.id} ${m.diff} ${S.game.ground.deep}`;
    });
  });
  check(new Set(deep.map((d) => d.split(' ')[2])).size === 3, `the maps should use all three chasms: ${deep.join(', ')}`);
  for (const d of deep) {
    const [id, diff, look] = d.split(' ');
    check(look === (diff <= 1 ? 'mist' : diff < 1.7 ? 'lure' : 'brood'), `${id} is a ${diff} map, so ${look} is the wrong chasm`);
  }
  const seen = await page.evaluate(() => {
    const S = window.__swarm;
    S.start('campaign', 0);
    S.game.cash = 4000;
    S.bot(true);
    const kinds = new Set();
    for (let i = 0; i < 220; i++) {
      S.simulate(0.25);
      for (const p of S.game.particles) kinds.add(p.kind);
    }
    return [...kinds];
  });
  for (const k of ['blast', 'smoke', 'flash']) check(seen.includes(k), `a fight should make a ${k}; it made ${seen.join(', ')}`);
  await page.waitForTimeout(500);
  const s = await spread(page, '.kit-canvas');
  check(s.light - s.dark > 45, `the ground should run from shadow to lamplight: ${JSON.stringify(s)}`);
  await shot('swarmbreak');
}

async function brinkhold(page, { shot }) {
  await page.evaluate(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold);
  for (const diff of ['easy', 'normal', 'hard']) {
    await page.evaluate((d) => {
      window.__brinkhold.start({ seed: 7, diff: d, weather: false });
      window.__brinkhold.M.ceasefire = 0; // a clear sky
    }, diff);
    await page.waitForTimeout(500);
    const s = await spread(page, '.bh-canvas');
    check(s.light - s.dark > 40, `${diff}: the cliff should run from shadow to lamplight: ${JSON.stringify(s)}`);
    await page.evaluate(() => window.__brinkhold.look(2400, 1500, 0.45));
    await page.waitForTimeout(300);
    await shot(`chasm-${diff}`);
  }
  // Inside the rock has to be readable on an office monitor, in the darkest weather too.
  for (const [kind, least] of [['gale', 47], ['eclipse', 30]]) {
    await page.evaluate((k) => {
      const W = window.__brinkhold;
      W.start({ seed: 7, diff: 'normal' });
      W.M.wx.open = k;
      const F = W.M.sides[0];
      const core = F.byId.get(F.coreId);
      W.look((core.c + 1) * W.B.C, (core.r + 1) * W.B.C, 3); // the rock and rooms round the core
    }, kind);
    await page.waitForTimeout(1200);
    const s = await spread(page, '.bh-canvas');
    check(s.mean > least, `${kind}: the rock is too dark to read: ${JSON.stringify(s)}`);
    await shot(`inside-${kind}`);
  }
  const rods = await page.evaluate(() => {
    const { rodOf } = window.__brinkhold;
    const out = [];
    for (let id = 1; id <= 60; id++) out.push(rodOf(7, id));
    return { count: out.reduce((a, k) => ({ ...a, [k]: (a[k] || 0) + 1 }), {}), same: out.every((k, i) => k === rodOf(7, i + 1)) };
  });
  check(Object.keys(rods.count).length === 3 && Object.values(rods.count).every((n) => n > 8), `grapple arms should use all three rods: ${JSON.stringify(rods.count)}`);
  check(rods.same, 'a grapple arm should keep its rod');
  // A gun whose rock is shot out goes down the chasm, and the player is told.
  const said = await page.evaluate(async () => {
    const { B: R, M, look, setPaused } = window.__brinkhold;
    const F = M.sides[0];
    let at = null;
    for (let r = R.SKY + 6; r < R.GH && !at; r++) for (let c = R.GW - 1; c >= 0 && !at; c--) if (R.checkPlace(F, 'autocannon', c, r).ok) at = [c, r];
    const [c, r] = at;
    const gun = R.addRoom(F, 'autocannon', c, r);
    look(c * 40, r * 40, 1.6);
    setPaused(false);
    // shoot away the rock round it, and the ledge that leaves
    const { w, h } = gun;
    for (const under of [0, 1]) for (const [x, y] of R.around(c, r, w, h)) for (let k = 0; k < 40 && R.rockAt(F, x, y + under); k++) R.damageCell(M, M.sides[1], F, x, y + under, 60, 1);
    const gone = !F.byId.get(gun.id);
    await new Promise((ok) => setTimeout(ok, 500));
    return { gone, text: document.body.innerText };
  });
  check(said.gone, 'a gun with no rock left should be gone');
  check(/Autocannon lost its footing and fell into the chasm/.test(said.text), 'the player should be told that their gun fell');
  await shot('falling');
}

(async () => {
  const n = pictures();
  console.log(`[brink-look] ${n} pictures, none missing`);
  await Promise.all([run('brink-look-swarmbreak', swarmbreak, { query: '?debug' }), run('brink-look-brinkhold', brinkhold, { query: '?debug' })]);
})();
