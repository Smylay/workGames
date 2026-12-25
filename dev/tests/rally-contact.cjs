// How well each tyre stays on the ground: the scripted driver takes the rough road, and every section gets a line per tyre.
//   node dev/tests/rally-contact.cjs [km/h] [surface|built]     at most this fast (normally 70)
// t-rally-contact.cjs checks the numbers.
const { Rally, setUp, run: go } = require('./rally-bench.cjs');
const { drive, stageFor } = require('./rally-driver.cjs');

/** Drive the rough road. Returns { sections: { washboard: [4 tyres] }, ride: { washboard: g }, all, run }. */
function measure({ kmh = 70, surface = null, spec, skill = 0.8, road = 'rough' } = {}) {
  const stage = stageFor(road);
  stage.override = surface;
  let rec;
  const run = drive(stage, { kmh, spec, skill, watch: (car) => (rec = Rally.makeRecorder(car, (i) => (i >= 0 && stage.within[i] >= 0 ? stage.sections[stage.within[i]].id : null))).step });
  stage.override = null;
  const ids = stage.sections.map((q) => q.id);
  return { run, sections: Object.fromEntries(ids.map((id) => [id, rec.report(id)])), ride: Object.fromEntries(ids.map((id) => [id, rec.ride(id)])), all: rec.report() };
}
/**
 * One thing from ROUGH on a straight, level lane at a steady speed, with nothing else going on: the way to compare two
 * settings of the car. `height` puts a shape of your own there: (u, d) => metres. Returns { tyres, ride, off }: off is how far it was led from the middle, in metres.
 */
function lane(id, kmh, { spec, surface = 'hardpack', length = 70, height = Rally.ROUGH[id].make(length, 3.6, Rally.dice(5)) } = {}) {
  const s = Rally.SURFACES[surface];
  const from = kmh / 3.6 + 4; // a second to settle
  const ease = (t) => Math.max(0, Math.min(1, t));
  const ground = (x, z, out) => {
    Rally.blend(out.surface, s, s, 0);
    Object.assign(out, { h: 0, nx: 0, ny: 1, nz: 0, i: x > from && x < from + length ? 1 : 0 });
    return out;
  };
  ground.long = (x, z) => Rally.longBumps(x, z, s.rough);
  ground.short = (x, z) => {
    const u = x - from;
    return Rally.shortBumps(x, z, s.rough) + (u > 0 && u < length ? height(u, z) * ease(u / 3) * ease((length - u) / 3) : 0);
  };
  const rig = setUp(surface, { kmh, ground, spec });
  rig.car.z = 0;
  const rec = Rally.makeRecorder(rig.car, (i) => (i ? id : null));
  let off = 0;
  go(rig, (from + length + 8) / (kmh / 3.6) + 2, (t, c) => ({ steer: Math.max(-1, Math.min(1, c.z * 0.25 + (c.vz / Math.max(c.speed, 3)) * 2)), throttle: ease((kmh / 3.6 - c.speed) * 0.4 + 0.18), analog: true }), (t, c) => {
    rec.step();
    off = Math.max(off, Math.abs(c.z));
    return c.x > from + length + 3;
  });
  return { tyres: rec.report(id), ride: rec.ride(id), off };
}
const TYRES = ['front left', 'front right', 'rear left', 'rear right'];
if (require.main === module) {
  const [kmh = 70, surface = 'built'] = process.argv.slice(2);
  const { sections, ride, run } = measure({ kmh: +kmh, surface: surface === 'built' ? null : surface });
  console.log('section     tyre          km/h  touching  hardly  load spread  longest hop  hops  hardest  bump stop  body');
  for (const [id, tyres] of Object.entries(sections)) {
    if (!tyres) console.log(id, 'not reached');
    else tyres.forEach((q, i) => console.log((i ? '' : id).padEnd(11), TYRES[i].padEnd(12), q.speed.toFixed(0).padStart(5), `${(q.down * 100).toFixed(1)}%`.padStart(9), `${(q.light * 100).toFixed(0)}%`.padStart(7), q.spread.toFixed(2).padStart(12), `${(q.hop * 1000).toFixed(0)} ms`.padStart(12), String(q.hops).padStart(5), `${q.top.toFixed(1)}x`.padStart(8), String(q.stops).padStart(10), i ? '' : `${ride[id].toFixed(2)} g`.padStart(6)));
  }
  console.log(`${run.finished ? `${run.time.toFixed(1)} s` : 'did not finish'}, off the road ${run.off.toFixed(1)} s, resets ${run.resets}, most sideways ${run.slide.toFixed(0)}°`);
}
module.exports = { measure, lane, TYRES };
