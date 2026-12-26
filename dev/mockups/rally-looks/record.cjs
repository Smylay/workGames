// Records 15 seconds of the scripted driver on the mixed stage (loose gravel into snow) for rally-looks.html to play back.
//   node dev/mockups/rally-looks/record.cjs [from] [to]     seconds of the run; writes drive.js
const fs = require('fs');
const path = require('path');
const tests = path.join(__dirname, '../../tests');
const { drive, stageFor } = require(path.join(tests, 'rally-driver.cjs'));
const [from, to] = [+(process.argv[2] || 128), +(process.argv[3] || 143)];
const r = (v, d = 1000) => Math.round(v * d) / d;
const frames = [];
let n = 0;
drive(stageFor('mixed'), {
  skill: 0.8, help: 'some', feet: 'full', brakes: 'strong', grip: 'more', limit: to + 0.1,
  watch: (c) => () => {
    n++;
    if (n < from * 1000 || n > to * 1000 || Math.floor((n * 60) / 1000) === Math.floor(((n - 1) * 60) / 1000)) return;
    frames.push([
      r(c.x), r(c.y), r(c.z), r(c.vx, 100), r(c.vy, 100), r(c.vz, 100), r(c.qx, 1e4), r(c.qy, 1e4), r(c.qz, 1e4), r(c.qw, 1e4), r(c.slide), r(c.gLong, 100), r(c.brake, 100), r(c.forward, 100), c.gear, Math.round(c.rpm),
      ...c.wheels.flatMap((w) => {
        const s = w.g.surface;
        return [r(w.s), r(w.steer), r(w.angle % (Math.PI * 2)), Math.round(w.load), r(w.rub, 100), w.down ? 1 : 0, r(w.px), r(w.py), r(w.pz), r(w.spin, 10), r(w.vx, 10), (s.t > 0.5 ? s.b : s.a).id];
      }),
    ]);
  },
});
fs.writeFileSync(path.join(__dirname, 'drive.js'), `// Written by record.cjs. Every frame of 15 seconds of driving: see there for the order of the numbers.\nwindow.DRIVE = { from: ${from}, frames: ${JSON.stringify(frames)} };\n`);
console.log(frames.length, 'frames');
