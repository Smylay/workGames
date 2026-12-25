// Courses the player lays out in Hock and Hoof, in Node: what counts as one that can be ridden really can be, what cannot
// says why, fences stay in the ring, and a code brings back the same course.
const assert = require('assert');
const { jump, H } = require('./hock-jumper.cjs');
require('../../games/hock-and-hoof/design.js');
const { Design: D, RING } = H;
const say = (...a) => console.log('[hock-design]', ...a);
const rnd = H.dice(11);
const any = () => ({ x: rnd() * 90 - 45, z: rnd() * 60 - 30, q: Math.floor(rnd() * 80) - 30, type: D.TYPES[Math.floor(rnd() * D.TYPES.length)], h: rnd() * 2, double: rnd() < 0.2 });

// ---------------------------------------------------------------- the grid
for (let i = 0; i < 400; i++) {
  const d = { name: 'x', items: [any()] };
  const it = D.place(d, 0, {});
  for (const f of D.fences(d)) for (const s of [-1, 1]) {
    const [x, z] = [f.x + Math.sin(f.turn) * s * H.HALF_FENCE, f.z + Math.cos(f.turn) * s * H.HALF_FENCE];
    assert(Math.abs(x) < RING.long && Math.abs(z) < RING.wide, `it stands in the ring: ${JSON.stringify(it)}`);
  }
  assert(it.h >= D.LOW && it.h <= H.FENCES[it.type].most && it.q >= 0 && it.q < D.STEPS);
}

// ---------------------------------------------------------------- codes
for (let i = 0; i < 200; i++) {
  const d = { name: 'Mine', items: Array.from({ length: 1 + (i % D.MOST) }, any) };
  d.items.forEach((_, n) => D.place(d, n, {}));
  const code = D.code(d);
  assert.deepStrictEqual(D.read(code, 'Mine'), d, code);
  assert.deepStrictEqual(D.read(` ${code.toLowerCase().replace(/-/g, ' \n')} `, 'Mine'), d, 'spaces and small letters do not matter');
  const at = 5 + Math.floor(rnd() * (code.length - 8));
  const wrong = code.slice(0, at) + (code[at] === '7' ? '8' : '7') + code.slice(at + 1);
  if (code[at] !== '-') assert.strictEqual(D.read(wrong), null, `a slip is noticed: ${code} ${wrong}`);
}
for (const bad of ['', 'HH1', 'HH1-ZZ', 'hello', 'HH1-ZZZZZ-00', null, undefined, 'HH2-ABCDE-00']) assert.strictEqual(D.read(bad), null, String(bad));
assert.strictEqual(D.tidy({ items: 'x' }), null);
assert.strictEqual(D.tidy({ name: 5, items: [{ x: 1 }, any(), null] }).items.length, 1, 'a damaged save loses only what is damaged');

// ---------------------------------------------------------------- what is wrong with one
const only = (...items) => D.build({ name: 'x', items: items.map((it) => ({ type: 'upright', h: 0.7, double: false, ...it })) });
const first = (c) => (c.wrong[0] || { why: '' }).why;
assert(D.build(D.fresh()).ready, 'a new one can be ridden as it is');
assert(only({ x: 0, z: 0, q: 0 }).few === 2 && !only({ x: 0, z: 0, q: 0 }).ready);
assert(/too near the rail to come/.test(first(only({ x: 0, z: 11, q: 6 }))), first(only({ x: 0, z: 11, q: 6 })));
assert(/too near the rail to land/.test(first(only({ x: 0, z: -11, q: 6 }))));
assert(/stands in/.test(first(only({ x: 0, z: 0, q: 0 }, { x: 1, z: 0, q: 6 }))));
assert(/stands in the way/.test(first(only({ x: 0, z: 0, q: 0 }, { x: -5, z: 1, q: 6 }))));
assert(/12 metres/.test(first(only({ x: -10, z: 0, q: 0 }, { x: -2, z: 0, q: 0 }))) || /in the way/.test(first(only({ x: -10, z: 0, q: 0 }, { x: -2, z: 0, q: 0 }))));
assert(!only({ x: -8, z: -8, q: 0, double: true }).wrong.length, 'a double is fine');

// ---------------------------------------------------------------- adding, surprises, and riding them
const took = [];
let ridden = 0;
let clear = 0;
for (let k = 0; k < 9; k++) {
  const d = k % 3 ? D.surprise(1 + (k % 4), 50 + k * 13, 'x') : D.fresh();
  if (!(k % 3)) for (let i = 0; i < 3; i++) {
    const was = d.items.length;
    const t = Date.now();
    const n = D.add(d, k * 5 + i);
    took.push(Date.now() - t);
    assert(n < 0 ? d.items.length === was : d.items.length === was + 1);
  }
  const c = D.build(d);
  assert(c.ready, `${k}: ${JSON.stringify(c.wrong)}`);
  // no bend tighter than a canter can make, and all of the way inside the ring
  for (let s = 0; s < c.path.length - 8; s += 0.5) {
    const p = c.path.at(s);
    assert(Math.abs(p.k) < 1 / 6.9, 'no bend is too tight');
    assert(Math.abs(p.x) < RING.long - 1.5 && Math.abs(p.z) < RING.wide - 1.5, `${k}: it stays inside`);
  }
  const round = jump({ course: c, seed: k + 1, skill: 0.95, horse: H.HORSES[2] });
  assert(round.done, `${k}: a good rider gets round`);
  ridden++;
  clear += round.total <= 8;
}
say(`${ridden} ridden, ${clear} with two poles or fewer; adding a fence takes ${Math.round(took.reduce((a, b) => a + b) / took.length)} ms, at most ${Math.max(...took)}`);
assert(clear >= ridden * 0.7, `${clear} of ${ridden}`);
say('ok');
