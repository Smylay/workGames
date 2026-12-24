// Hock and Hoof: the ring on paper, seen from above. The small plan while riding, and the big one on the judge's sheet.
//
//   HockAndHoof.plan(canvas, { test, from, to, trail, horse: { x, z, heading } })
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  const INK = '#2b2320';
  const PAD = 4.6; // room round the ring for the letters
  const GAIT = { halt: '#3a2a24', walk: '#3f78a8', trot: '#8d7f68', canter: '#c8452a', gallop: '#5a2d6e' };
  H.GAIT_COLOURS = GAIT;

  H.plan = function (canvas, { test = null, from = 0, to = 1e9, trail = null, horse = null } = {}) {
    const { long: L, wide: W } = H.RING;
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(60, Math.round((box.width || 220) * dpr));
    const h = Math.round((w * (W + PAD)) / (L + PAD));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const pen = canvas.getContext('2d');
    const k = w / ((L + PAD) * 2);
    pen.setTransform(k, 0, 0, k, w / 2, h / 2);
    pen.clearRect(-99, -99, 198, 198);
    pen.fillStyle = '#ecd8b0';
    pen.fillRect(-L, -W, L * 2, W * 2);
    pen.lineWidth = 0.45;
    pen.strokeStyle = INK;
    pen.strokeRect(-L, -W, L * 2, W * 2);
    pen.fillStyle = INK;
    pen.font = `800 ${Math.max(3, 10.5 / (k / dpr))}px "Hoof Text", sans-serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineCap = pen.lineJoin = 'round';
    for (const name in H.LETTERS) {
      const [x, z] = H.LETTERS[name];
      const [ix, iz] = [Math.abs(x) === L ? Math.sign(x) * 2.7 : 0, Math.abs(z) === W ? Math.sign(z) * 2.7 : 0];
      pen.fillText(name, x + ix, z + iz);
    }
    const thin = Math.max(0.35, (1.6 * dpr) / k);
    if (test) {
      const end = Math.min(to, test.halt);
      const run = (a, b, alpha, dash) => {
        pen.globalAlpha = alpha;
        pen.setLineDash(dash);
        pen.lineWidth = thin * 1.35;
        for (let s = a; s < b; ) {
          const gait = test.paceAt(s + 0.01).gait;
          pen.strokeStyle = trail ? INK : GAIT[gait];
          pen.beginPath();
          const p = test.path.at(s);
          pen.moveTo(p.x, p.z);
          while (s < b && test.paceAt(s + 0.01).gait === gait) {
            s = Math.min(b, s + 0.8);
            const q = test.path.at(s);
            pen.lineTo(q.x, q.z);
          }
          pen.stroke();
        }
        pen.setLineDash([]);
        pen.globalAlpha = 1;
      };
      run(from, end, trail ? 0.55 : 1, trail ? [0.8, 1.1] : []);
    }
    if (trail) {
      pen.lineWidth = thin * 1.1;
      for (let i = 1; i < trail.length; ) {
        const gait = trail[i][2];
        pen.strokeStyle = GAIT[gait];
        pen.beginPath();
        pen.moveTo(trail[i - 1][0], trail[i - 1][1]);
        while (i < trail.length && trail[i][2] === gait) pen.lineTo(trail[i][0], trail[i++][1]);
        pen.stroke();
      }
    }
    if (horse) {
      pen.save();
      pen.translate(horse.x, horse.z);
      pen.rotate(-horse.heading);
      const r = Math.max(1.5, (7 * dpr) / k);
      pen.beginPath();
      pen.moveTo(r, 0);
      pen.lineTo(-r * 0.8, r * 0.72);
      pen.lineTo(-r * 0.4, 0);
      pen.lineTo(-r * 0.8, -r * 0.72);
      pen.closePath();
      pen.fillStyle = INK;
      pen.strokeStyle = '#fbf3e0';
      pen.lineWidth = thin * 0.8;
      pen.fill();
      pen.stroke();
      pen.restore();
    }
  };
})();
