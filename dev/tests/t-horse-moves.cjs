// The movement and coats of games/_shared/horse, in Node: no page, no graphics. Hooves must reach the ground and stay
// where they are put, fences must be cleared, a foal must move as well as a grown horse, and foals must take
// after their parents as often as odds() says.
const path = require('path');
const assert = require('assert');
const KIT = path.resolve(__dirname, '..', '..', 'games', '_shared');
global.window = {};
const THREE = require(path.join(KIT, 'vendor', 'three.min.js'));
require(path.join(KIT, 'horse', 'mesh.js'));
require(path.join(KIT, 'horse', 'rig.js'));
const Moves = require(path.join(KIT, 'horse', 'moves.js'));
const Coats = require(path.join(KIT, 'horse', 'coats.js'));

const DT = 1 / 60;
const flat = () => 0;
const rigs = {};
const rigOf = (age) => (rigs[age] = rigs[age] || window.HorseRig(THREE, { age, rider: age >= 4, tack: age >= 4 ? 'saddle' : 'none' }));

/** Run a horse for some seconds and measure every frame after `from`: all lengths in metres. */
function ride(age, secs, { from = 0, ground = flat, each, watch } = {}) {
  const rig = rigOf(age);
  const horse = Moves.create({ bones: rig.frame.bones, ground });
  const seen = { short: 0, sink: 0, slip: 0, low: 0, jerk: 0, gaits: new Set(), events: [] };
  const planted = {};
  let last = null;
  for (let t = 0; t < secs; t += DT) {
    if (each) each(horse, t);
    horse.step(DT);
    const pose = horse.pose();
    const { sink, short } = rig.pose(pose);
    for (const e of horse.events) seen.events.push({ ...e, at: t });
    if (t < from) continue;
    seen.gaits.add(horse.doing === 'go' ? horse.gait : horse.doing);
    seen.short = Math.max(seen.short, short);
    seen.sink = Math.max(seen.sink, sink);
    if (last !== null) seen.jerk = Math.max(seen.jerk, Math.abs(pose.at[1] - last));
    last = pose.at[1];
    const c = Math.cos(horse.at.heading);
    const s = Math.sin(horse.at.heading);
    const world = (v) => [horse.at.x + v.x * c + v.z * s, v.y + horse.at.y, horse.at.z - v.x * s + v.z * c];
    for (const id of Moves.LEGS) {
      const [toe, heel] = rig.sole(id).map(world);
      for (const p of [toe, heel]) seen.low = Math.min(seen.low, p[1] - ground(p[0], p[2]));
      if (!pose.legs[id].down) planted[id] = null;
      else if (planted[id]) seen.slip = Math.max(seen.slip, Math.hypot(toe[0] - planted[id][0], toe[2] - planted[id][2]));
      else planted[id] = toe;
    }
    if (watch) watch(horse, rig, world, t);
  }
  return { horse, ...seen };
}
const under = (got, most, what) => assert(got <= most, `${what}: ${(got * 1000).toFixed(0)} mm, at most ${(most * 1000).toFixed(0)} mm`);

// ---- every gait at every age: legs reach, hooves neither slide nor go through the ground
for (const age of [0, 0.5, 1, 2, 4]) {
  const pace = Math.sqrt(Moves.measure(rigOf(age).frame.bones).k);
  for (const [gait, speed] of [['walk', 1.5], ['trot', 3.5], ['canter', 5.8], ['gallop', 12]]) {
    const r = ride(age, 7, { from: 5, each: (h) => (h.ask.speed = speed * pace) });
    const what = `${gait} at ${age} years`;
    assert.deepStrictEqual([...r.gaits], [gait], what);
    under(r.short, 0.001, `${what}, a leg falls short by`);
    under(r.sink, 0.015, `${what}, the body dips by`);
    under(r.slip, 0.004, `${what}, a planted hoof slides`);
    under(-r.low, 0.01, `${what}, a hoof is under the ground by`);
  }
}
console.log('gaits: walk, trot, canter and gallop at five ages');

// ---- up and down through the gaits, turning, stopping, spinning on the spot, uneven ground
for (const age of [0, 4]) {
  const change = ride(age, 22, { each: (h, t) => (h.ask.speed = t < 4 ? 3 : t < 7 ? 0 : t < 13 ? 11 : t < 17 ? 1.5 : 6) });
  assert(['halt', 'walk', 'trot', 'canter', 'gallop'].every((g) => change.gaits.has(g)), `changes: ${[...change.gaits]}`);
  under(change.short, 0.002, 'changing gait, a leg falls short by');
  under(change.sink, 0.07, 'changing gait, the body dips by');
  under(-change.low, 0.012, 'changing gait, a hoof is under the ground by');
  under(change.jerk, 0.05, 'changing gait, the body jumps in one frame by');
  for (const turn of [0.7, -0.7]) {
    const r = ride(age, 9, { from: 6, each: (h) => Object.assign(h.ask, { speed: 5.6, turn }) });
    assert.strictEqual(r.horse.lead, turn > 0 ? 'L' : 'R', 'it should lead with the inside leg');
    under(r.sink, 0.02, 'turning, the body dips by');
  }
  under(ride(age, 6, { each: (h) => (h.ask.turn = 0.8) }).sink, 0.02, 'turning on the spot, the body dips by');
  const bumps = ride(age, 9, { from: 3, ground: (x, z) => 0.25 * Math.sin(x * 0.4) + 0.1 * Math.sin(z * 0.7 + x), each: (h) => (h.ask.speed = 5) });
  under(bumps.short, 0.002, 'on bumps, a leg falls short by');
  under(-bumps.low, 0.02, 'on bumps, a hoof is under the ground by');
}
console.log('changes of gait, turns, spins and bumps');

// ---- jumping: it meets the fence by itself and clears it, whatever the fence, the speed and the distance
for (const [height, speed, distance] of [[0.6, 5.2, 21], [0.9, 5.6, 25], [1.1, 5.8, 20], [1.1, 5.8, 22.5], [1.1, 6.2, 26], [1.3, 6.2, 30]]) {
  let rail = null;
  let least = 9;
  let hit = '';
  const r = ride(4, 11, {
    from: 4,
    each: (h, t) => {
      h.ask.speed = speed;
      if (t >= 4 && !rail) {
        rail = h.at.x + distance;
        assert(h.jump({ height, distance }), 'it would not jump');
      }
    },
    watch: (h, rig, world) => {
      for (const id of Moves.LEGS)
        for (const p of rig.sole(id).map(world))
          if (Math.abs(p[0] - rail) < 0.1 && p[1] - height < least) [least, hit] = [p[1] - height, id];
    },
  });
  const what = `${height} m fence from ${distance} m`;
  assert(least > -0.02 && least < 1, `${what}: ${hit} clears it by ${least.toFixed(2)} m`);
  const off = r.events.find((e) => e.type === 'take-off');
  const land = r.events.find((e) => e.type === 'land');
  assert(off && land && land.at - off.at > 0.5 && land.at - off.at < 1.2, `${what}: take-off ${off && off.at}, landing ${land && land.at}`);
  under(r.short, 0.002, `${what}, a leg falls short by`);
  under(r.sink, 0.05, `${what}, the body dips by`);
  under(-r.low, 0.012, `${what}, a hoof is under the ground by`);
  assert(r.gaits.has('canter') && r.horse.doing === 'go', `${what}: it should canter on`);
}
// a refusal ends short of the rail, nose and all
{
  let rail = null;
  let nose = -9;
  const r = ride(4, 12, {
    from: 4,
    each: (h, t) => {
      if (t < 4) h.ask.speed = 5.8;
      else if (!rail) (rail = h.at.x + 24), assert(h.refuse({ distance: 24 }));
    },
    watch: (h, rig, world) => (nose = Math.max(nose, world(rig.carry('head', new THREE.Vector3(...rig.anchors.muzzle)))[0])),
  });
  assert(r.gaits.has('refuse') && r.horse.doing === 'halt' && r.events.some((e) => e.type === 'stop'), 'it should stop');
  assert(nose < rail + 0.15 && nose > rail - 1.5, `it stopped with its nose ${(rail - nose).toFixed(2)} m from the fence`);
}
console.log('fences: six cleared, one refused');

// ---- grazing reaches the grass (a newborn's neck is too short, as in life)
for (const age of [0.5, 1, 4]) {
  let y = 9;
  ride(age, 6, { from: 5, each: (h) => (h.ask.graze = true), watch: (h, rig) => (y = Math.min(y, rig.carry('head', new THREE.Vector3(...rig.anchors.muzzle)).y)) });
  assert(y > 0 && y < 0.06, `at ${age} years the muzzle is ${y.toFixed(2)} m up when grazing`);
}

// hair can be moved on without calling settle() first, and stays with the horse
{
  const rig = window.HorseRig(THREE, { age: 4, rider: true, tack: 'all' });
  const horse = Moves.create({ bones: rig.frame.bones });
  horse.ask.speed = 6;
  for (let i = 0; i < 240; i++) {
    horse.step(DT);
    rig.pose(horse.pose());
    rig.flow(DT, [-horse.speed, 0, 0]);
  }
  rig.finish();
  let far = 0;
  rig.group.traverse((m) => {
    if (!m.isMesh || m.isSkinnedMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getY(i) - 1.2, p.getZ(i)));
  });
  assert(far > 1 && far < 2.6, `hair, reins or straps reach ${far.toFixed(2)} m from the horse`);
  rig.dispose();
}
console.log('grazing, hair and tack');

// ---- coats
let seed = 11;
const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const names = {};
for (const k in Coats.STOCK) names[k] = Coats.name(Coats.STOCK[k], 5);
assert.strictEqual(new Set(Object.values(names)).size, Object.keys(names).length, `two stock coats share a name: ${JSON.stringify(names)}`);
for (const [mother, father] of [['chestnut', 'grey'], ['palomino', 'palomino'], ['blueRoan', 'skewbald'], ['dun', 'bay'], ['black', 'chestnut']]) {
  const [m, f] = [Coats.STOCK[mother], Coats.STOCK[father]];
  const odds = Coats.odds(m, f);
  const total = odds.reduce((a, o) => a + o.chance, 0);
  assert(Math.abs(total - 1) < 1e-9, `${mother} and ${father}: the chances add up to ${total}`);
  const N = 6000;
  const count = {};
  for (let i = 0; i < N; i++) {
    const n = Coats.name(Coats.breed(m, f, rng), 9);
    const kind = n.startsWith('Grey') || /grey/i.test(n) ? 'Grey' : n;
    count[kind] = (count[kind] || 0) + 1;
  }
  for (const o of odds) {
    const got = (count[/grey/i.test(o.name) ? 'Grey' : o.name] || 0) / N;
    assert(Math.abs(got - o.chance) < 0.03, `${mother} and ${father}: ${o.name} came ${got.toFixed(3)}, odds say ${o.chance.toFixed(3)}. Bred: ${JSON.stringify(count)}`);
  }
}
// two chestnuts can only have chestnuts, and every coat can be drawn at every age
for (let i = 0; i < 200; i++) assert(/chestnut/i.test(Coats.name(Coats.breed(Coats.STOCK.chestnut, Coats.STOCK.chestnut, rng), 5)));
for (let i = 0; i < 300; i++) {
  const g = Coats.random(rng);
  for (const age of [0, 1, 4, 15]) {
    const look = Coats.look(g, age);
    for (const c of ['base', 'deep', 'light', 'points', 'mane']) assert(/^#[0-9a-f]{6}$/i.test(look[c]), `${c} is ${look[c]}`);
    assert(Coats.describe(g, age).length > 2);
  }
}
console.log('coats: named, drawn at every age, and inherited as often as the odds say');
