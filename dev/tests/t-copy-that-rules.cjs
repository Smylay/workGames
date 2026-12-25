// Copy That's rules in Node: every sector has its own boss, every boss does what its card says, a fresh save loses but
// is paid, and the autopilot gets through the whole game at a steady pace. No page is opened.
const assert = require('assert');
const path = require('path');
require(path.join(__dirname, '../../games/copy-that/rules.js'));
const C = globalThis.CopyThat;
const { SECTORS, BOSSES, UPGRADES, WARES } = C;
const say = (...a) => console.log('[copy-that-rules]', ...a);
const near = (a, b, by, what) => assert(Math.abs(a - b) <= by, `${what}: ${a}, expected about ${b}`);

// ---------------------------------------------------------------- the ten sectors
assert.strictEqual(SECTORS.length, 10);
assert.strictEqual(new Set(BOSSES.map((b) => b.id)).size, 10, 'ten different bosses');
for (const s of SECTORS) {
  const cols = [...s.left, ...s.right];
  assert(s.boss && s.boss.move && s.boss.fact && s.boss.year > 1980, `${s.name} has a boss with a card`);
  assert(cols.includes('terminal') && cols.includes('tricore'), `${s.name} sells terminals and tri-cores`);
  assert(cols.every((t) => WARES[t]) && new Set(cols).size === cols.length, `${s.name} sells things that exist, once each`);
}

// ---------------------------------------------------------------- what the bosses do
/** Play a sector until its boss has moved `times` times; check(before, G, move) runs right after each move. */
function moves(i, times, check, upgrades = [30, 45, 60, 70, 85, 95, 100, 130, 145, 165][i]) {
  let before = null;
  let seen = 0;
  let warned = null;
  const r = C.makeRun({
    sector: i,
    seed: 5,
    up: C.upgradesAt(upgrades),
    on(name, d) {
      if (name === 'cast') warned = r.G.t;
      if (name !== 'move') return;
      if (++seen > times) return;
      if (d.b.id !== 'morris') near(r.G.t - warned, C.WARN, 0.05, `${d.b.name} warns before it moves`);
      check(before, r.G, d);
    },
  });
  const snap = () => {
    const G = r.G;
    return { crowd: G.crowd, bugs: G.bugs, bits: G.bits, heat: G.heat, lv: { ...G.lv }, rate: r.fireRate(), t: G.t };
  };
  while (!r.G.over && seen < times) {
    r.policies[i === 6 || i === 9 ? 'bot' : 'show']();
    before = snap();
    r.step();
  }
  assert(seen >= times, `${SECTORS[i].name}: the boss moved ${seen} times, wanted ${times}`);
  return r;
}
moves(0, 2, (a, G, d) => {
  near(a.crowd - G.crowd, d.n, 12, 'ILOVEYOU: scripts leave the crowd');
  assert(G.bugs > a.bugs - 12, 'ILOVEYOU: and come back as bugs');
});
moves(1, 1, (a, G) => assert(G.flood > 3, 'Mirai: a flood'));
{
  const r = moves(2, 1, (a, G) => near(G.stolen, a.bits * 0.15, 1, 'Zeus: takes 15% of the bits'));
  const took = r.G.stolen;
  r.play(600);
  assert(r.G.over === 'win' && r.G.stolen === 0 && took > 1, 'Zeus: deleting it gives the bits back');
}
moves(3, 1, (a, G) => near(G.bugs - a.bugs, 50, 12, 'Melissa: 50 more bugs'));
moves(4, 1, (a, G) => near(G.heat, a.heat * 0.25, 0.02, 'Chernobyl: the fork goes cold'));
moves(5, 1, (a, G) => {
  const shut = G.cols.filter((c) => c.lock > 0);
  assert(shut.length >= 1 && shut.length <= 2, `WannaCry: locks a column on each side (${shut.length})`);
});
{
  const r = moves(6, 1, (a, G) => assert(G.reboot > 3, 'Blaster: the terminals restart'));
  near(r.G.t, 61, 1.5, 'Blaster: not before a minute is up');
}
moves(
  7,
  1,
  (a, G) => {
    const sum = (lv) => Object.values(lv).reduce((p, q) => p + (q || 0), 0);
    assert.strictEqual(sum(a.lv) - sum(G.lv), 1, 'Michelangelo: wipes one level');
  },
  150,
);
{
  const r = moves(8, 1, (a, G) => {
    assert(
      G.terms.some((l) => l.spin > 0),
      'Stuxnet: some terminals spin',
    );
    assert(G.fake > 5 && G.fakeCount, 'Stuxnet: and the readings are false');
  });
  r.play(4, 'show');
  assert(
    r.G.terms.some((l) => l.down > 0),
    'Stuxnet: until they break',
  );
}
{
  let back = 0;
  let splits = 0;
  const r = C.makeRun({ sector: 9, up: C.upgradesAt(170), seed: 3, on: (name, d) => (name === 'return' ? (back += d.n) : name === 'move' && splits++) });
  r.play(600);
  assert.strictEqual(r.G.over, 'win');
  assert.strictEqual(splits, 2, 'Morris Worm: splits twice');
  near(back / r.G.stats.deleted, 1 / 7, 0.03, 'Morris Worm: one bug in seven comes back');
}
say('every boss does what its card says');

// ---------------------------------------------------------------- how a run goes
const run = (i, n, seed, policy) => {
  const r = C.makeRun({ sector: i, up: C.upgradesAt(n), seed });
  r.play(600, policy);
  return r;
};
const fresh = run(0, 0, 1);
assert(fresh.G.over === 'lose' && fresh.G.bits > 10 && fresh.G.bits < 120, `a fresh save loses the first sector and earns a little (${fresh.G.bits})`);
// What the autopilot needs in each sector. Standing still on the fork must be worth a lot less than going shopping, so
// it has to lose with 10 upgrades more than that. (It used to win sectors 5 to 8 with about as many.)
[16, 28, 42, 57, 69, 80, 98, 112, 126, 146].forEach((need, i) => {
  const wins = (n, policy) => [1, 2, 3].filter((seed) => run(i, n, seed, policy).G.over === 'win').length;
  assert(wins(need + 2, 'bot') >= 2, `${SECTORS[i].name} should fall to ${need + 2} upgrades`);
  assert(wins(need - 8, 'bot') === 0, `${SECTORS[i].name} should not fall to ${need - 8} upgrades`);
  assert(wins(need + 10, 'center') === 0, `${SECTORS[i].name} should not be won by standing still with ${need + 10} upgrades`);
});
say('standing still loses in every sector');
assert.strictEqual(run(4, 100, 1, 'left').G.over, 'lose', 'and nothing is won by only shopping');
{
  // hundreds against hundreds, which is what the game is for
  const r = C.makeRun({ sector: 4, up: C.upgradesAt(74), seed: 2 });
  let both = 0;
  while (!r.G.over && r.G.t < 60) {
    r.play(0.5, 'show');
    if (r.G.crowd >= 300 && r.G.bugs >= 300) both += 0.5;
  }
  say(`Motherboard: ${both} s with 300 or more on both sides`);
  assert(both > 10, 'hundreds against hundreds');
}
{
  const r = C.makeRun({ mode: 'loop', up: C.upgradesAt(60), seed: 1 });
  const met = new Set();
  while (!r.G.over && r.G.t < 400) {
    r.play(1);
    if (r.G.boss) met.add(r.G.boss.id);
  }
  say(`Infinite Loop with 60 upgrades: wave ${r.G.wave} after ${Math.round(r.G.t)} s, ${met.size} bosses`);
  assert(r.G.wave >= 8 && met.size >= 3, 'the loop goes on, with a boss every third wave');
}

// ---------------------------------------------------------------- the whole game, from a fresh save
// Play the newest sector, spend what it paid, go again.
for (const seed of [1, 2]) {
  const up = {};
  const rows = [];
  let bits = 0;
  let row = { plays: 0, bought: 0 };
  for (let k = 0; k < 400 && rows.length < 10; k++) {
    const r = C.makeRun({ sector: rows.length, up, seed: seed * 1000 + k });
    r.play(600);
    bits += Math.floor(r.G.bits);
    let n = 0;
    for (let u; (u = C.nextPick(up)) && bits >= C.upgradePrice(u, up); n++) {
      bits -= C.upgradePrice(u, up);
      up[u.id] = (up[u.id] || 0) + 1;
    }
    row.plays++;
    row.bought += n;
    assert(n <= 4, `one run paid for ${n} upgrades`);
    if (r.G.over === 'win') {
      rows.push(row);
      row = { plays: 0, bought: 0 };
    }
  }
  const plays = rows.reduce((a, b) => a + b.plays, 0);
  say(`campaign ${seed}: ${rows.map((x) => `${x.plays}/${x.bought}`).join(' ')} (runs/upgrades a sector), ${plays} runs`);
  assert.strictEqual(rows.length, 10, `the autopilot reaches sector ${rows.length + 1} and no further`);
  rows.forEach((x, i) => assert(x.bought >= 7 && x.bought <= 24, `${SECTORS[i].name} takes ${x.bought} upgrades`));
  assert(plays > 100 && plays < 170, `${plays} runs`);
}
{
  // prices: every purchase raises all of them
  const a = C.upgradePrice(UPGRADES[0], {});
  assert(C.upgradePrice(UPGRADES[0], { rate: 1 }) > a);
}
say('all good');
