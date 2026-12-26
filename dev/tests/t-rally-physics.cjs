// Rally's driving in Node. Not "does it run" but "does it drive like a car": sprints, stops and corners on every surface
// against ranges for a real one, what a lift, a flick, a handbrake and a jump do, and a scripted driver on keys who has
// to get round everything. About 15 seconds; the long drives run side by side.
const assert = require('assert');
const os = require('os');
const { execFile } = require('child_process');
const B = require('./rally-bench.cjs');
const { Rally, KMH, DEG } = B;
const { SURFACES, PICK } = Rally;
const say = (...a) => console.log('[rally-physics]', ...a);
const between = (v, a, b, what) => assert(v >= a && v <= b, `${what}: ${v.toFixed(3)}, wanted ${a} to ${b}`);

// ---------------------------------------------------------------- the tyre curves
for (const [id, s] of Object.entries(SURFACES)) {
  between(Rally.curve(s, 1), 0.999, 1.001, `${id}: grip at the best slip`);
  between(Rally.curve(s, 60), s.slide - 0.06, s.slide + 0.06, `${id}: grip in a long slide`);
  for (let r = 0.02; r < 1; r += 0.02) assert(Rally.curve(s, r) > Rally.curve(s, r - 0.02), `${id}: grip falls before its best`);
}

// ---------------------------------------------------------------- standing still
for (const id of ['tarmac', 'ice', 'mud']) {
  const rig = B.setUp(id, { slope: 0.08 });
  const at = [rig.car.x, rig.car.z];
  B.run(rig, 2, () => ({ handbrake: 1, brake: 0 }));
  const moved = Math.hypot(rig.car.x - at[0], rig.car.z - at[1]);
  if (id !== 'ice') between(moved, 0, 0.1, `${id}: a parked car on a slope creeps`);
}
{
  const rig = B.setUp('tarmac');
  B.run(rig, 4, () => ({}));
  between(rig.car.y, 0.495, 0.505, 'height at rest');
  between(rig.car.speed, 0, 0.002, 'speed at rest');
  const load = rig.car.wheels.reduce((s, w) => s + w.load, 0);
  between(load, 1390 * 9.81 * 0.99, 1390 * 9.81 * 1.01, 'the wheels carry the car');
}
say('stands still, at the right height, on four wheels');

// Pulling away: the driver slips the clutch, so the engine never drops to a crawl.
for (const id of ['tarmac', 'hardpack', 'gravel', 'snow']) {
  const rig = B.setUp(id);
  B.run(rig, 0.6, () => ({}));
  let low = Infinity;
  B.run(rig, 2.5, () => ({ throttle: 1 }), (t, c) => void (t > 0.35 && (low = Math.min(low, c.rpm))));
  between(low, 2000, 7500, `${id}: lowest revs while pulling away`);
}
say('pulls away without bogging down');

// ---------------------------------------------------------------- sprints, stops and corners
//            0-100 s       100-0 m      corner g
const REAL = {
  tarmac: [[4.4, 6.0], [36, 46], [0.8, 1.05]],
  wet: [[5.4, 7.5], [50, 66], [0.55, 0.75]],
  hardpack: [[5.3, 7.2], [50, 70], [0.52, 0.7]],
  gravel: [[6, 8.5], [55, 78], [0.45, 0.62]],
  mud: [[7, 11], [68, 100], [0.36, 0.5]],
  snow: [[7, 11], [75, 110], [0.33, 0.48]],
  ice: [[11, 18], [160, 230], [0.16, 0.26]],
  grass: [[6.5, 10], [65, 95], [0.38, 0.55]],
  // in the rain
  slick: [[5.6, 7.6], [60, 82], [0.44, 0.58]],
  sodden: [[6.2, 9], [64, 88], [0.38, 0.54]],
  soaked: [[8, 13], [90, 130], [0.26, 0.4]],
};
const { IN_RAIN } = Rally;
/** The way to a stop with every wheel kept turning, near its best slip: what brakes that never lock would do. */
const rolling = (id) => {
  const rig = B.setUp(id, { kmh: 100, feet: 'off' });
  let foot = 0;
  let most = 0;
  B.run(rig, 0.4, () => ({}));
  rig.car.vx = 100 / 3.6;
  const { x } = rig.car;
  B.run(rig, 40, () => {
    foot = Math.min(1, Math.max(0, foot + (Math.max(...rig.car.wheels.map((w) => -w.rhoX)) > 1 ? -0.02 : 0.006)));
    return { brake: foot, analog: true };
  }, (_, c) => {
    if (c.speed > 6) most = Math.max(most, ...c.wheels.map((w) => -w.rhoX * w.g.surface.kx));
    return c.speed < 0.3;
  });
  assert(most < 0.8, `${id}: these wheels should not lock, but they slip ${(most * 100).toFixed(0)}%`);
  return rig.car.x - x;
};
const seen = {};
for (const id of [...PICK, ...Object.values(IN_RAIN).filter((id) => !PICK.includes(id))]) {
  const go = B.sprint(id, 100);
  const helped = B.stop(id);
  const locked = B.stop(id, 100, { feet: 'off' });
  const turn = B.corner(id, id === 'ice' ? 45 : 60);
  seen[id] = { rolling: rolling(id), go: go.t, helped: helped.d, locked: locked.d, g: turn.g, slide: turn.slide };
  const [a, b, c] = REAL[id];
  between(go.t, ...a, `${id}: 0-100 km/h`);
  between(helped.d, ...b, `${id}: 100-0 km/h`);
  between(turn.g, ...c, `${id}: cornering`);
  between(Math.abs(helped.yaw), 0, 8, `${id}: stops straight`);
  say(`${SURFACES[id].name.padEnd(13)} 0-100 ${go.t.toFixed(1).padStart(4)} s   100-0 ${helped.d.toFixed(0).padStart(3)} m, wheels locked ${locked.d.toFixed(0).padStart(3)} m, kept turning ${seen[id].rolling.toFixed(0).padStart(3)} m   corners at ${turn.g.toFixed(2)} g, ${Math.max(0, turn.slide).toFixed(0)}° sideways`);
}
// On loose ground a locked wheel builds a wedge in front of itself and stops sooner. On hard ground it just slides.
for (const id of ['gravel', 'mud', 'snow']) assert(seen[id].locked < seen[id].rolling * 0.96, `${id}: locked wheels should win: ${seen[id].locked.toFixed(0)} m, ${seen[id].rolling.toFixed(0)} m kept turning`);
// Pedal help knows: it may not stop the car later than no help at all, whatever the ground.
for (const [id, q] of Object.entries(seen)) assert(q.helped < q.locked * 1.04, `${id}: pedal help makes the way to a stop longer: ${q.helped.toFixed(0)} m, ${q.locked.toFixed(0)} m without`);
for (const id of ['tarmac', 'wet']) assert(seen[id].locked > seen[id].helped * 1.08, `${id}: locked wheels should lose`);
// Loose ground is quickest sideways, hard ground is not.
for (const id of ['gravel', 'mud', 'snow']) for (const hard of ['tarmac', 'wet', 'ice']) assert(seen[id].slide > seen[hard].slide + 3, `${id} should want more slide than ${hard}`);
say('locked wheels win on gravel, mud and snow, and lose on tarmac; loose ground wants the car sideways');
// Rain takes something from all of it.
for (const [dry, wet] of Object.entries(IN_RAIN)) assert(seen[wet].go > seen[dry].go && seen[wet].helped > seen[dry].helped * 1.05 && seen[wet].g < seen[dry].g * 0.95, `${dry} in the rain: ${JSON.stringify([seen[dry], seen[wet]])}`);

// ---------------------------------------------------------------- what the driver can do with it
/** The biggest slide and yaw to the left, and where it ends. */
function watch(id, kmh, seconds, keys, o) {
  const rig = B.setUp(id, { kmh, ...o });
  const out = { slide: -99, yaw: 0, worst: 0, car: rig.car };
  B.run(rig, seconds, keys, (t, c) => {
    out.slide = Math.max(out.slide, c.slide * DEG);
    out.worst = Math.max(out.worst, Math.abs(c.slide) * DEG);
    out.yaw = Math.max(out.yaw, c.turning * DEG);
  });
  return out;
}
{
  // Lift in the middle of a corner: the weight goes forward and the nose tucks in.
  const steady = (gas) => {
    let g = 0;
    const rig = B.setUp('tarmac', { kmh: 70 });
    B.run(rig, 2.3, (t) => ({ throttle: t < 1.8 ? 0.55 : gas, steer: t > 0.3 ? 0.6 : 0, analog: true }), (t, c) => t > 1.9 && (g = Math.max(g, c.turning * c.speed / 9.81)));
    return g;
  };
  const kept = steady(0.55);
  const lifted = steady(0);
  assert(lifted > kept + 0.04, `lifting should tighten the line: ${kept.toFixed(2)} g with the foot down, ${lifted.toFixed(2)} g without`);

  // The flick: turn the wrong way first, and the car comes round faster.
  const keys = (flick) => (t) => ({ throttle: t < 0.3 ? 0.6 : t < 0.95 ? 0 : t > 1.9 ? 1 : 0, brake: t > 0.7 && t < 1.3 ? 0.5 : 0, steer: flick && t > 0.3 && t < 0.75 ? -1 : t >= 0.75 && t < 2.2 ? 1 : 0 });
  for (const id of ['hardpack', 'gravel', 'snow']) {
    const plain = watch(id, 85, 3, keys(false));
    const flick = watch(id, 85, 3, keys(true));
    assert(flick.yaw > plain.yaw * 1.35, `${id}: a flick should turn faster: ${plain.yaw.toFixed(0)} and ${flick.yaw.toFixed(0)} degrees a second`);
  }

  // The handbrake brings the tail round, and letting go of everything ends the slide.
  for (const id of ['tarmac', 'hardpack', 'gravel', 'snow', 'ice']) {
    const long = id === 'ice' ? 2 : 1; // everything takes longer on ice
    const pull = (t) => ({ steer: t > 0.2 && t < long ? 1 : 0, handbrake: t > 0.35 && t < long ? 1 : 0 });
    const r = watch(id, 55, 6, pull);
    const no = watch(id, 55, 6, (t) => ({ ...pull(t), handbrake: 0 }));
    assert(r.slide > no.slide + 8, `${id}: the handbrake should bring the tail round: ${no.slide.toFixed(0)}° without, ${r.slide.toFixed(0)}° with`);
    between(Math.abs(r.car.slide) * DEG, 0, 6, `${id}: hands off the keys after a handbrake turn, still sideways`);
  }

  // Full power and full lock: with help it is a slide that can be held, without help it is a spin.
  const power = (t) => ({ throttle: 1, steer: t > 0.3 && t < 3 ? 1 : 0 });
  const held = watch('gravel', 70, 5, power);
  between(held.slide, 15, 45, 'power slide on gravel');
  between(Math.abs(held.car.slide) * DEG, 0, 6, 'the power slide ends when the key is let go');
  const alone = watch('gravel', 70, 5, power, { steering: 'off', feet: 'off' });
  assert(alone.worst > 60, `with no help at all it should spin, and only reached ${alone.worst.toFixed(0)}°`);
}
{
  // With steering help on Some, which is how the game starts, a car that is sideways goes on turning when the key is let
  // go, and does not come back by itself. Full does bring it back. Steering the other way catches it on both.
  const after = (id, kmh, steering, other, grip = 'real') => {
    const rig = B.setUp(id, { kmh, steering });
    rig.car.grip = Rally.GRIPS[grip];
    const out = { on: 0, soon: 0, most: 0, past: 0, end: 0 };
    let last = 0;
    let before = 0;
    let caught = false;
    B.run(rig, 5.4, (t, c) => {
      if (t < 1.4) return { throttle: t < 0.2 ? 0.4 : 1, steer: t > 0.2 ? 1 : 0 };
      if (other && t > 1.75 && c.slide * DEG < 6) caught = true;
      return { throttle: other ? 0 : 1, steer: other && t > 1.75 && !caught ? -1 : 0 };
    }, (t, c) => {
      const turned = c.heading - last;
      last = c.heading;
      if (t < 1.4) {
        before = c.turning;
        return;
      }
      if (t < 2.1) out.on += Math.atan2(Math.sin(turned), Math.cos(turned)) * DEG;
      if (t < 1.65) out.soon = c.turning / before;
      out.most = Math.max(out.most, c.slide * DEG);
      out.past = Math.max(out.past, -c.slide * DEG);
      out.end = Math.abs(c.slide) * DEG;
    });
    return out;
  };
  for (const [id, kmh] of [['hardpack', 70], ['gravel', 70], ['gravel', 90], ['snow', 70], ['ice', 60]]) {
    const some = after(id, kmh, 'some');
    const full = after(id, kmh, 'full');
    assert(some.soon > 0.6, `${id} at ${kmh}: a quarter of a second after the key is let go only ${(some.soon * 100).toFixed(0)}% of the turning is left`);
    assert(some.on > 4 && some.on > full.on + 6, `${id} at ${kmh}: the nose goes on for ${some.on.toFixed(0)}°, and for ${full.on.toFixed(0)}° with full help`);
    assert(full.soon < 0.2, `${id} at ${kmh}: full help should stop the turn, and ${(full.soon * 100).toFixed(0)}% is left`);
    const caught = after(id, kmh, 'some', true);
    assert(caught.most < 60 && caught.past < caught.most / 2 && caught.end < 6, `${id} at ${kmh}: the other key should catch it: ${caught.most.toFixed(0)}° at most, ${caught.past.toFixed(0)}° past, ${caught.end.toFixed(0)}° at the end`);
    say(`${id} at ${kmh}: let go, and the nose goes on for ${some.on.toFixed(0)}° (${full.on.toFixed(0)}° on full help); caught with the other key at ${caught.most.toFixed(0)}°`);
  }
  // The same with the grip the game starts with. The car slides less, so there is less of it, but it must not come back.
  for (const [id, kmh] of [['hardpack', 70], ['gravel', 70], ['gravel', 90], ['snow', 70]]) {
    const some = after(id, kmh, 'some', false, 'more');
    const full = after(id, kmh, 'full', false, 'more');
    assert(some.soon > 0.4 && some.on > 2 && some.on > full.on + 2, `${id} at ${kmh}, more grip: the nose goes on for ${some.on.toFixed(0)}° (${full.on.toFixed(0)}° on full help), with ${(some.soon * 100).toFixed(0)}% of the turning left`);
    const caught = after(id, kmh, 'some', true, 'more');
    assert(caught.most < 60 && caught.end < 6, `${id} at ${kmh}, more grip: caught at ${caught.most.toFixed(0)}°, ${caught.end.toFixed(0)}° at the end`);
    say(`${id} at ${kmh}, more grip: let go, and the nose goes on for ${some.on.toFixed(0)}° (${full.on.toFixed(0)}° on full help)`);
  }
  // The very first step, before any wheel has felt the ground.
  const rig = B.setUp('gravel', { steering: 'some' });
  B.run(rig, 0.3, () => ({ steer: 1 }));
  assert(rig.driver.wheel > 0.1, `the wheel does not turn on the spot: ${rig.driver.wheel}`);
}
say('lifting tightens the line, a flick turns in faster, the handbrake brings the tail round, slides can be held and caught');

// ---------------------------------------------------------------- bumps, jumps and landings
{
  // The same drop, nose level and nose down: it lands on its wheels and settles.
  const rig = B.setUp('hardpack', { kmh: 90 });
  rig.car.y += 1.2;
  let landed = 0;
  B.run(rig, 3, () => ({ throttle: 0.3 }), (t, c) => {
    for (const e of c.events) if (e.type === 'land') landed++;
    c.events.length = 0;
  });
  assert(landed >= 1 && landed <= 4, `one drop, ${landed} landings`);
  // An ordinary jump is landed once: the springs must not throw the car back up.
  const jump = B.setUp('hardpack', { kmh: 90 });
  jump.car.y += 0.8;
  let down = false;
  let again = 0;
  B.run(jump, 3, () => ({ throttle: 0.4 }), (t, c) => {
    const any = c.wheels.some((w) => w.down);
    down = down || any;
    if (down && !any) again += B.Rally.DT;
  });
  between(again, 0, 0.08, 'seconds in the air again after landing a jump');
  between(rig.car.y, 0.4, 0.6, 'height after a drop');
  assert(!rig.car.onRoof, 'on its roof after a drop');
  // In the air the pedals still move the nose: braking drops it.
  const nose = (keys) => {
    const r = B.setUp('hardpack', { kmh: 90 });
    r.car.y += 3;
    r.car.vy = 3;
    B.run(r, 0.7, () => keys);
    return Math.asin(r.car.f[1]) * DEG;
  };
  const braked = nose({ brake: 1 });
  const pushed = nose({ throttle: 1 });
  assert(braked < pushed - 2, `braking in the air should drop the nose: ${braked.toFixed(1)}° and ${pushed.toFixed(1)}°`);
  // Rough roads shake the car, smooth ones do not, and neither throws it off the ground at 70.
  const shake = (id) => {
    const r = B.setUp(id, { kmh: 70, bumpy: true });
    let sum = 0;
    let n = 0;
    let off = 0;
    B.run(r, 6, (t, c) => ({ throttle: c.speed * KMH < 70 ? 0.6 : 0.1 }), (t, c) => {
      if (t < 1) return;
      sum += (c.gUp - 1) ** 2;
      n++;
      for (const w of c.wheels) if (!w.down) off++;
    });
    return { g: Math.sqrt(sum / n), off: off / n / 4 };
  };
  const [smooth, hard, loose] = ['tarmac', 'hardpack', 'gravel'].map(shake);
  assert(smooth.g < hard.g && hard.g < loose.g, `bumps: tarmac ${smooth.g.toFixed(3)}, hard ${hard.g.toFixed(3)}, loose ${loose.g.toFixed(3)} g`);
  for (const [id, r] of [['tarmac', smooth], ['hardpack', hard], ['gravel', loose]]) between(r.off, 0, 0.06, `${id}: share of the time a wheel is off the ground`);
}
say('drops land once and settle, the brakes drop the nose in the air, rough roads are felt');

// ---------------------------------------------------------------- half on, half off
{
  // Braking with the right wheels on ice pulls the car to the left, and full help keeps it from turning round.
  const rig = B.setUp('tarmac', { kmh: 80, right: 'ice' });
  let most = 0;
  B.run(rig, 3, () => ({ brake: 1 }), (t, c) => (most = Math.max(most, c.heading * DEG)));
  assert(most > 0.5, 'braking with one side on ice should pull towards the grip');
  assert(most < 60, `braking with one side on ice turned the car ${most.toFixed(0)}°`);
}

// ---------------------------------------------------------------- a held key turns the car as tightly as the tyres can
{
  // The car as the game starts it, on real (bumpy) ground: hold a speed, hold the key, and see how tight a circle it makes.
  const { GRIPS } = Rally;
  const circle = (id, kmh, grip) => {
    const rig = B.setUp(id, { kmh, steering: 'some', bumpy: true });
    const { car } = rig;
    car.grip = GRIPS[grip];
    B.run(rig, 0.5, () => ({ throttle: 0.25, analog: true }));
    const out = { quarter: 9, front: 0, rear: 0 };
    let [turned, last, speed, yaw, n] = [0, car.heading, 0, 0, 0];
    const slip = (w) => (Math.atan2(Math.abs(w.vy), Math.max(0.5, Math.abs(w.vx))) * DEG) / 2;
    B.run(rig, 2.5, () => ({ steer: 1, throttle: Math.max(0, Math.min(1, (kmh / 3.6 - car.speed) * 0.6 + 0.15)) }), (t, c) => {
      const d = c.heading - last;
      last = c.heading;
      turned += Math.atan2(Math.sin(d), Math.cos(d)) * DEG;
      if (out.quarter === 9 && turned > 30) out.quarter = t;
      if (t < 1) return;
      n++;
      speed += c.speed;
      yaw += c.turning;
      out.front += slip(c.wheels[0]) + slip(c.wheels[1]);
      out.rear += slip(c.wheels[2]) + slip(c.wheels[3]);
    });
    out.front /= n;
    out.rear /= n;
    out.radius = speed / yaw;
    out.best = Math.max(4.2, (speed / n) ** 2 / (SURFACES[id].mu * 9.81)); // with nothing but the grip of the surface
    return out;
  };
  for (const id of ['tarmac', 'hardpack', 'gravel', 'snow']) {
    const said = [];
    const hard = id === 'tarmac' || id === 'hardpack';
    for (const kmh of [30, 50]) {
      const [real, more, lots] = ['real', 'more', 'lots'].map((g) => circle(id, kmh, g));
      // Nose first, wide of every corner: at 30 km/h on tarmac the front tyres stood at 21 degrees, and the circle was 1.6
      // times the smallest one possible.
      between(real.radius / real.best, 0.7, 1.26, `${id} at ${kmh}: the circle against the smallest possible`);
      between(real.front, 0, SURFACES[id].angle * (hard ? 1.45 : 1.9), `${id} at ${kmh}: how far the front tyres are dragged sideways`);
      // On loose ground the car slides round with real grip, which tightens the circle too, so there is less to win.
      assert(more.radius < real.radius * (hard ? 0.93 : 0.97) && lots.radius < more.radius * 1.02, `${id} at ${kmh}: more grip should turn tighter: ${[real, more, lots].map((r) => r.radius.toFixed(1)).join(', ')} m`);
      assert(more.quarter < real.quarter * 0.94, `${id} at ${kmh}: more grip should turn in faster: ${real.quarter.toFixed(2)} and ${more.quarter.toFixed(2)} s`);
      said.push(`${kmh} km/h: ${[real, more, lots].map((r) => r.radius.toFixed(0)).join(', ')} m`);
      // The hairpins of the roads have a radius of 12 m.
      if (kmh === 30 && id !== 'snow') assert(more.radius < 11.5, `${id}: at 30 km/h the car runs wide in a hairpin: ${more.radius.toFixed(1)} m`);
    }
    say(`${SURFACES[id].name.padEnd(13)} circles with real, more and lots of grip   ${said.join('   ')}`);
  }
  for (const grip of Object.keys(GRIPS)) {
    // The extra is only for corners.
    for (const id of ['tarmac', 'gravel']) {
      const way = (q) => {
        const rig = B.setUp(id, { kmh: 100 });
        rig.car.grip = GRIPS[q];
        const { x, z } = rig.car;
        B.run(rig, 14, () => ({ brake: 1 }), (_, c) => c.speed < 0.3);
        return Math.hypot(rig.car.x - x, rig.car.z - z);
      };
      between(way(grip) / way('real'), 0.99, 1.01, `${id}, ${grip} grip: the way to a stop`);
    }
    // Full lock at speed, and a flick the other way: the car stays on its wheels.
    for (const kmh of [70, 110]) {
      const rig = B.setUp('tarmac', { kmh, steering: 'some', bumpy: true });
      rig.car.grip = GRIPS[grip];
      let lean = 0;
      B.run(rig, 3.5, (t) => ({ steer: t < 0.6 ? 1 : -1, throttle: 0.5 }), (_, c) => (lean = Math.max(lean, Math.acos(Math.min(1, c.u[1])) * DEG)));
      assert(lean < 9, `${grip} grip: the car leans ${lean.toFixed(0)}° at ${kmh} km/h`);
    }
    // Braking in the middle of a corner does not spin it, with the grip and the brakes the game starts with.
    if (grip === 'real') continue;
    for (const id of ['tarmac', 'hardpack', 'gravel']) {
      const rig = B.setUp(id, { kmh: 80, steering: 'some', bumpy: true });
      rig.car.grip = GRIPS[grip];
      rig.car.brakes = Rally.BRAKES.strong;
      let wide = 0;
      B.run(rig, 3.5, (t) => (t < 1.3 ? { steer: 1, throttle: 0.5 } : { steer: 1, brake: 1 }), (_, c) => c.speed > 4 && (wide = Math.max(wide, Math.abs(c.slide) * DEG)));
      assert(wide < 40, `${id}, ${grip} grip: braking in a corner turns the car ${wide.toFixed(0)}° sideways`);
    }
  }
}
say('a held key makes the smallest circle the tyres allow, more grip a smaller one, and the car stays on its wheels');

// ---------------------------------------------------------------- the brake settings
{
  const { BRAKES } = Rally;
  /** From 95 to 48 km/h as the game starts, with the steering held at `steer`. turn: degrees that the way bends per 10 m. */
  const slow = (id, brakes, steer = 0) => {
    const rig = B.setUp(id, { kmh: 95, bumpy: true, steering: 'some' });
    const { car } = rig;
    car.brakes = BRAKES[brakes];
    B.run(rig, 0.5, () => ({ throttle: 0.4 }));
    const [v, x, z, way] = [car.speed, car.x, car.z, Math.atan2(-car.vz, car.vx)];
    let most = 0;
    const t = B.run(rig, 12, () => ({ brake: 1, steer }), (_, c) => {
      most = Math.max(most, Math.abs(c.slide) * DEG);
      return c.speed < v / 2;
    });
    const d = Math.hypot(car.x - x, car.z - z);
    return { d, g: (v - car.speed) / t / 9.81, most, turn: (((Math.atan2(-car.vz, car.vx) - way) * DEG) / d) * 10 };
  };
  for (const id of PICK) {
    const at = Object.fromEntries(Object.keys(BRAKES).map((b) => [b, [slow(id, b), slow(id, b, 1)]]));
    const [real, held] = at.real;
    for (const [b, [straight]] of Object.entries(at)) assert(straight.most < 8, `${id}, ${b}: ${straight.most.toFixed(0)}° sideways after braking in a straight line`);
    between(at.strong[0].d / real.d, 0.68, 0.84, `${id}: strong brakes against real ones`);
    between(at.fierce[0].d / real.d, 0.5, 0.72, `${id}: fierce brakes against real ones`);
    // In a corner they stop harder as well, and the car still turns about as much. (On ice it hardly turns with any.)
    for (const b of ['strong', 'fierce']) {
      const corner = at[b][1];
      assert(corner.d < held.d * 0.97, `${id}: ${b} brakes should stop harder in a corner too: ${corner.d.toFixed(0)} m, real ones ${held.d.toFixed(0)} m`);
      assert(corner.turn > held.turn * 0.75 - 0.3, `${id}: ${b} brakes take away the steering: ${corner.turn.toFixed(1)}° in 10 m, real ones ${held.turn.toFixed(1)}°`);
    }
    // Locked wheels do not steer. They dig in on loose ground and slide on hard ground.
    assert(Math.abs(at.locking[1].turn) < 0.5, `${id}: locked wheels steer ${at.locking[1].turn.toFixed(1)}° in 10 m`);
    // On loose ground the pedal help lets the wheels lock when the car goes straight, so there the two are the same.
    if (['gravel', 'snow'].includes(id)) between(at.locking[0].d / at.strong[0].d, 0.95, 1.03, `${id}: locking against strong`);
    if (['tarmac', 'wet'].includes(id)) assert(at.locking[0].d > at.strong[0].d * 1.05, `${id}: locking should stop later than strong`);
    say(`${SURFACES[id].name.padEnd(13)} braking ${Object.entries(at).map(([b, [s, c]]) => `${b} ${s.g.toFixed(2)} g, ${c.g.toFixed(2)} in a corner`).join('   ')}`);
  }
  // Swing: brake, tap the steering, and the tail comes round on hard ground. The other key catches it.
  const tap = (id, brakes) => {
    const rig = B.setUp(id, { kmh: 90, bumpy: true, steering: 'some' });
    rig.car.brakes = BRAKES[brakes];
    let most = 0;
    B.run(rig, 1.8, (t) => ({ throttle: t < 0.5 ? 0.4 : 0, brake: t > 0.5 ? 1 : 0, steer: t > 0.7 && t < 1.05 ? 1 : 0 }), (_, c) => (most = Math.max(most, c.slide * DEG)));
    B.run(rig, 1.8, () => ({ throttle: 0.6, steer: rig.car.slide > 0.08 ? -1 : 0 }));
    return { most, end: Math.abs(rig.car.slide) * DEG };
  };
  for (const id of ['tarmac', 'hardpack']) {
    const [plain, swing] = [tap(id, 'strong'), tap(id, 'swing')];
    assert(swing.most > plain.most * 1.6, `${id}: swing brakes should bring the tail round: ${swing.most.toFixed(0)}°, strong ones ${plain.most.toFixed(0)}°`);
    between(swing.end, 0, 15, `${id}: the slide of swing brakes, caught`);
  }
  // On a slope the car stands still with any brakes, facing up or down.
  for (const b of Object.keys(BRAKES)) {
    for (const slope of [0.15, -0.15]) {
      const rig = B.setUp('gravel', { slope });
      rig.car.brakes = BRAKES[b];
      rig.car.hold = true;
      B.run(rig, 1.5, () => ({ brake: 1 }));
      const x = rig.car.x;
      B.run(rig, 2, () => ({ brake: 1 }));
      assert(Math.abs(rig.car.x - x) < 0.08, `${b} brakes: the car moves ${(rig.car.x - x).toFixed(2)} m on a slope`);
    }
  }
}
say('every brake setting stops straight; strong and fierce still steer, locked wheels do not, swing brings the tail round');

// ---------------------------------------------------------------- saving a spot, and the workshop's springs
{
  const rig = B.setUp('gravel', { kmh: 70, bumpy: true });
  const keys = (t) => ({ throttle: 1, steer: t > 0.2 ? 1 : 0 });
  B.run(rig, 1, keys);
  const then = JSON.parse(JSON.stringify(rig.car.save()));
  const drive = () => {
    for (let i = 0; i < 1500; i++) rig.car.step({ steer: 0.1, throttle: 0.6, brake: 0, handbrake: 0 });
    return [rig.car.x, rig.car.z, rig.car.speed];
  };
  const one = drive();
  rig.car.load(then);
  const two = drive();
  assert(one.every((v, i) => Math.abs(v - two[i]) < 0.02), `a saved spot does not repeat: ${one} and ${two}`);
  rig.car.spec.spring = [50000, 45000];
  rig.car.retune();
  rig.car.place(0, 0, 0);
  for (let i = 0; i < 2000; i++) rig.car.step({});
  const flat = B.setUp('tarmac', { spec: { spring: [50000, 45000] } });
  B.run(flat, 2, () => ({}));
  between(flat.car.y, 0.495, 0.505, 'height on stiffer springs');
}
say('a marked spot repeats, and stiffer springs keep the height');

// ---------------------------------------------------------------- stages
for (const def of Object.values(Rally.STAGES)) {
  const stage = Rally.makeStage(def);
  const out = { surface: Rally.blankSurface() };
  // No steps in the ground: not across the road, not into the land, not past the ends.
  let worst = 0;
  let where = '';
  for (let s = -12; s < stage.length + 12; s += 4) {
    const p = stage.at(Math.max(0, Math.min(stage.length, s)));
    const on = s < 0 ? s : s > stage.length ? s - stage.length : 0;
    const x0 = p.x + (stage.closed ? 0 : Math.cos(p.heading) * on);
    const z0 = p.z - (stage.closed ? 0 : Math.sin(p.heading) * on);
    let last = null;
    for (let d = -22; d <= 22; d += 0.05) {
      const x = x0 + Math.sin(p.heading) * d;
      const z = z0 + Math.cos(p.heading) * d;
      const h = stage.shapeAt(stage.nearest(x, z), x, z);
      if (last != null && Math.abs(h - last) > worst) {
        worst = Math.abs(h - last);
        where = `${s} m along, ${d} m across`;
      }
      last = h;
    }
  }
  assert(worst < 0.13, `${def.id}: a step of ${worst.toFixed(2)} m in the ground, ${where}`);
  // The road is where it says it is, and nothing stands on it.
  for (let s = 0; s < stage.length; s += 7) {
    const p = stage.at(s);
    const here = stage.locate(p.x, p.z);
    assert(Math.abs(here.d) < 0.2 && Math.min(Math.abs(here.s - s), stage.length - Math.abs(here.s - s)) < 1.5, `${def.id}: ${s} m is found at ${here.s}`);
    for (const t of stage.obstacles(p.x, p.z)) assert(Math.hypot(t.x - p.x, t.z - p.z) > p.half + 0.8, `${def.id}: a tree on the road at ${s} m`);
    for (const id of PICK) {
      stage.override = id;
      stage.ground(p.x, p.z, out);
      const got = out.surface;
      assert([got.a.id, got.b.id].includes(id), `${def.id}: laid with ${id}, but ${s} m is ${got.a.id}`);
    }
    stage.override = null;
    // Only rain changes the ground, and it changes nothing but the surface.
    const { a, h, nx } = { ...stage.ground(p.x, p.z, out), ...out.surface };
    for (const [weather, { wet }] of Object.entries(Rally.WEATHER)) {
      stage.weather = weather;
      stage.ground(p.x, p.z, out);
      assert(out.h === h && out.nx === nx, `${def.id}: the ${weather} moves the ground`);
      assert.strictEqual(out.surface.a.id, (wet && IN_RAIN[a.id]) || a.id, `${def.id}: ${a.id} at ${s} m in the ${weather}`);
    }
    stage.weather = 'clear';
  }
  assert(stage.notes.length > 5, `${def.id}: pace notes`);
  say(`${def.name}: ${(stage.length / 1000).toFixed(2)} km, ${stage.notes.length} notes, no steps in the ground`);
}

// ---------------------------------------------------------------- when a pace note turns red
{
  const { BRAKES, GRIPS } = Rally;
  const stage = Rally.makeStage(Rally.STAGES.rough);
  const car = B.setUp('hardpack').car;
  const note = stage.notes.find((q) => q.type === 'corner' && q.grade <= 2);
  /** Metres before the corner where a car at this speed is told to brake. */
  const from = (kmh, brakes = 'real', grip = 'real', weather = 'clear') => {
    stage.weather = weather;
    car.brakes = BRAKES[brakes];
    car.grip = GRIPS[grip];
    car.speed = kmh / 3.6;
    for (let far = 250; far > 0; far--) {
      const p = stage.at(note.s - far);
      car.vx = Math.cos(p.heading) * car.speed;
      car.vz = -Math.sin(p.heading) * car.speed;
      if (Rally.makeWarning().look(stage, car, p.s) === note) return far;
    }
    return 0;
  };
  const dry = from(110);
  // 110 to 44 km/h at 0.6 g is 67 m, and half a second to do it is 15 m more.
  between(dry, 65, 110, 'metres before a tight corner that the note turns red at 110 km/h');
  assert(from(110, 'fierce') < dry - 15, `with fierce brakes later: ${from(110, 'fierce')} m, ${dry} m with real ones`);
  assert(from(110, 'real', 'more') < dry, 'with more grip later');
  assert(from(110, 'real', 'real', 'rain') > dry + 5, `in the rain sooner: ${from(110, 'real', 'real', 'rain')} m, ${dry} m in the dry`);
  assert(from(80) < dry - 20 && from(30) === 0, 'slower is later, and slow enough is never');
  const back = stage.at(note.end + 20);
  Object.assign(car, { speed: 25, vx: -Math.cos(back.heading) * 25, vz: Math.sin(back.heading) * 25 });
  assert.strictEqual(Rally.makeWarning().look(stage, car, back.s), null, 'nothing for a car that goes the wrong way');
  stage.weather = 'clear';
  say(`a corner that holds 44 km/h turns red for a car at 110 km/h: real brakes ${dry} m before it, strong ${from(110, 'strong')} m, fierce ${from(110, 'fierce')} m, real in the rain ${from(110, 'real', 'real', 'rain')} m`);
}

// ---------------------------------------------------------------- a driver on keys gets round
const jobs = [
  ...PICK.map((s) => ({ args: ['loop', s, '0.7', 'full'], off: 16 })),
  ...['0.3', '0.6', '0.9'].map((k) => ({ args: ['mixed', 'built', k, 'full'], off: 45 })),
  // One lap can be luck. Loose gravel is where the car would weave down a straight and spin, so several drivers try it.
  ...['0.4', '0.5', '0.6', '0.8', '0.9'].map((k) => ({ args: ['loop', 'gravel', k, 'full'], off: 25 })),
];
// Steering help on some, with real grip: the car does not catch its own slides, so it is slower and wilder. But it has to
// get round.
jobs.push(...[['loop', 'hardpack', '0.4'], ['loop', 'hardpack', '0.8'], ['loop', 'gravel', '0.4'], ['loop', 'gravel', '0.8'], ['loop', 'snow', '0.6'], ['loop', 'tarmac', '0.6'], ['mixed', 'built', '0.7']].map((a) => ({ args: [...a, 'some', 'full'], off: 100, resets: 9 })));
jobs.push(...[['loop', 'hardpack', '0.5', 'strong'], ['loop', 'gravel', '0.7', 'strong'], ['mixed', 'built', '0.7', 'strong'], ['loop', 'tarmac', '0.6', 'fierce'], ['loop', 'hardpack', '0.6', 'swing']].map(([a, b, c, brakes]) => ({ args: [a, b, c, 'some', 'full', brakes], off: 140, resets: 12 })));
// This is what the game starts with: full help, strong brakes and more grip.
jobs.push(...[['loop', 'hardpack', '0.4'], ['loop', 'hardpack', '0.65'], ['loop', 'gravel', '0.8'], ['rough', 'built', '0.4'], ['rough', 'built', '0.8'], ['mixed', 'built', '0.7']].map((a) => ({ args: [...a, 'full', 'full', 'strong', 'more'], off: a[0] === 'mixed' ? 45 : 16 })));
// With help on some it has to be easier than the real thing.
jobs.push(...[['loop', 'hardpack', '0.4'], ['loop', 'hardpack', '0.65'], ['loop', 'gravel', '0.5'], ['loop', 'gravel', '0.8'], ['loop', 'snow', '0.6'], ['loop', 'tarmac', '0.6'], ['mixed', 'built', '0.7']].map((a) => ({ args: [...a, 'some', 'full', 'strong', 'more'], off: 90, resets: 8 })));
jobs.push({ args: ['loop', 'hardpack', '0.6', 'some', 'full', 'strong', 'lots'], off: 90, resets: 8 });
// In the rain, too.
jobs.push(...[['loop', 'hardpack', '0.5'], ['loop', 'gravel', '0.7'], ['mixed', 'built', '0.6']].map((a) => ({ args: [...a, 'some', 'full', 'strong', 'more', 'rain'], off: 110, resets: 8 })));
// Somebody who brakes only when the pace note says so gets round, with weak brakes and strong ones, in the dry and the wet.
jobs.push(...[['loop', 'hardpack', '0.6', 'real', 'real', 'clear'], ['loop', 'tarmac', '0.6', 'strong', 'more', 'clear'], ['rough', 'built', '0.6', 'real', 'real', 'clear'], ['rough', 'built', '0.6', 'strong', 'more', 'clear'], ['loop', 'gravel', '0.6', 'fierce', 'more', 'rain']].map(([a, b, c, ...rest]) => ({ args: [a, b, c, 'full', 'full', ...rest, 'heed'], off: 32, resets: 2 })));
const heeded = { off: 0, laps: 0 };
const wild = { off: 0, laps: 0 };
const start = { off: 0, laps: 0 };
const loose = { off: 0, spins: 0, laps: 0 };
const times = {};
let next = 0;
let left = jobs.length;
function work() {
  const job = jobs[next++];
  if (!job) return;
  execFile(process.execPath, [require.resolve('./rally-driver.cjs'), ...job.args], (error, stdout, stderr) => {
    const [, , , , , brakes, grip, weather, heed] = job.args;
    const name = [...job.args.slice(0, job.args[3] === 'full' ? 3 : 4), ...(brakes ? [brakes] : []), ...(grip ? [grip] : []), ...(weather ? [weather] : []), ...(heed ? [heed] : [])].join(' ');
    const m = /([\d.]+) s\s+top.*off road\s+([\d.]+) s.*most\s+(\d+)°.*resets (\d+)/.exec(stdout);
    if (error || !m) {
      console.log(`[rally-physics] FAILED: ${name} did not finish: ${stdout || stderr}`);
      process.exitCode = 1;
    } else {
      times[name] = +m[1];
      say(stdout.trim() + (job.args[3] === 'full' ? '' : `   (steering help: some${brakes ? `, ${brakes} brakes` : ''}${grip ? `, ${grip} grip` : ''})`));
      if (heed) {
        heeded.off += +m[2];
        heeded.laps += job.args[0] === 'loop' ? 2 : 1;
      } else if (job.args[1] === 'gravel' && job.args[3] === 'full' && !brakes) {
        loose.off += +m[2];
        loose.spins += +m[3] > 55;
        loose.laps += 2;
      }
      if (job.args[0] === 'loop' && job.args[3] === 'some' && !brakes) {
        wild.off += +m[2];
        wild.laps += 2;
      }
      if (job.args[0] === 'loop' && job.args[3] === 'full' && grip === 'more' && !weather) {
        start.off += +m[2];
        start.laps += 2;
      }
      if (+m[2] > job.off || +m[4] > (job.resets || 1)) {
        console.log(`[rally-physics] FAILED: ${name} was off the road for ${m[2]} s and needed ${m[4]} resets`);
        process.exitCode = 1;
      }
    }
    if (--left === 0) done();
    work();
  });
}
function done() {
  if (process.exitCode) return;
  const t = (id) => times[`loop ${id} 0.7`];
  const order = ['tarmac', 'wet', 'hardpack', 'gravel', 'mud', 'ice'];
  assert(t('gravel') > t('hardpack') && t('mud') > t('gravel') && t('ice') > t('snow') && t('hardpack') > t('tarmac'), `lap times are out of order: ${order.map((id) => `${id} ${t(id)}`).join(', ')}`);
  say(`${loose.laps} laps of loose gravel: off the road ${(loose.off / loose.laps).toFixed(1)} s a lap, ${loose.spins} spins`);
  assert(loose.off / loose.laps < 2.5 && loose.spins <= 1, 'the car is hard to keep on loose gravel');
  // One of these laps can be good or bad luck, so it is the average that counts.
  say(`${wild.laps} laps with steering help on some: off the road ${(wild.off / wild.laps).toFixed(1)} s a lap`);
  assert(wild.off / wild.laps < 20, 'the car is too hard to keep on the road with real grip');
  say(`${start.laps} laps the way the game starts, with more grip: off the road ${(start.off / start.laps).toFixed(1)} s a lap`);
  assert(start.off / start.laps < 4, 'the car is too hard to keep on the road the way the game starts');
  say(`${heeded.laps} laps braking only when the pace note is red: off the road ${(heeded.off / heeded.laps).toFixed(1)} s a lap`);
  assert(heeded.off / heeded.laps < 6, 'the pace notes turn red too late');
  say(`all of it driven on keys, ${jobs.length} runs`);
}
for (let i = 0; i < Math.max(2, os.cpus().length - 1); i++) work();
