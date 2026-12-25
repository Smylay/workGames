// Draws the flat pictures laid on the rider: her face (from the front) and the line tattoo on her left arm.
// They are drawn here with canvas paths, so there are no image files. Both have a clear background.
(function () {
  'use strict';
  const make = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'));
    return c;
  };
  // The face picture covers this much of the head, in metres from the point between the eyes.
  const FACE = { z: 0.08, top: 0.075, low: -0.125 };

  /** big: how much larger the eyes are drawn (1 is lifelike). bold: how strong the lines are. shut: mid-blink. */
  function face({ big = 1, bold = 1, shut = false } = {}) {
    const W = 1024;
    const k = W / (FACE.z * 2);
    const H = Math.round((FACE.top - FACE.low) * k);
    return make(W, H, (g) => {
      g.setTransform(k, 0, 0, -k, W / 2, FACE.top * k); // now in metres, y up
      g.lineCap = g.lineJoin = 'round';
      const soft = (x, y, rx, ry, rgb, a) => {
        g.save();
        g.translate(x, y);
        g.scale(rx, ry);
        const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        r.addColorStop(0, `rgba(${rgb},${a})`);
        r.addColorStop(0.5, `rgba(${rgb},${a * 0.55})`);
        r.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = r;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      };
      const path = (p, close) => {
        g.beginPath();
        g.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 6) g.bezierCurveTo(...p.slice(i, i + 6));
        if (close) g.closePath();
      };
      for (const m of [1, -1]) {
        g.save();
        g.scale(m, 1);
        soft(0.043, -0.032, 0.024, 0.018, '226,104,92', 0.3); // cheeks
        soft(0.0125, -0.022, 0.007, 0.026, '176,104,78', 0.16); // side of the nose
        soft(0.0165, 0.006, 0.01, 0.012, '150,86,76', 0.24); // inner corner
        g.translate(0.031, -0.001);
        g.scale(big, big);
        // eyeshadow and the hollow of the lid
        soft(0.001, 0.008, 0.023, 0.012, '142,82,98', 0.42);
        soft(0.0, -0.009, 0.02, 0.008, '168,104,98', 0.2);
        if (shut) {
          // the lid down over the eye, and the lashes lying along it
          path([-0.0148, -0.0035, -0.0095, 0.0052, 0.0035, 0.0086, 0.0158, 0.0018, 0.0095, -0.0074, -0.0055, -0.0092, -0.0148, -0.0035], true);
          g.fillStyle = '#d99f86';
          g.fill();
          g.strokeStyle = '#1d1216';
          g.lineWidth = 0.0019 * bold;
          path([-0.0146, -0.0036, -0.0055, -0.0088, 0.009, -0.0074, 0.0168, 0.0004]);
          g.stroke();
          g.lineWidth = 0.0007 * bold;
          for (let i = 0; i < 7; i++) {
            const t = i / 6;
            const x = -0.003 + t * 0.018;
            g.beginPath();
            g.moveTo(x, -0.0078 + t * t * 0.006);
            g.lineTo(x + 0.001 + t * 0.002, -0.0106 + t * t * 0.0062);
            g.stroke();
          }
        } else {
          // white of the eye
          const upper = [-0.0148, -0.0035, -0.0095, 0.0052, 0.0035, 0.0086, 0.0158, 0.0018];
          const eye = [...upper, 0.0095, -0.0062, -0.0055, -0.0078, -0.0148, -0.0035];
          path(eye, true);
          g.save();
          g.clip();
          g.fillStyle = '#f6f1ec';
          g.fillRect(-0.03, -0.03, 0.06, 0.06);
          // iris: grey green, dark at the rim
          const c = [0.0002, 0.0002];
          const r = 0.0071;
          const iris = g.createRadialGradient(c[0], c[1] - 0.002, 0.001, c[0], c[1], r);
          iris.addColorStop(0, '#a9c08c');
          iris.addColorStop(0.55, '#6d9680');
          iris.addColorStop(0.86, '#3f6a62');
          iris.addColorStop(1, '#1f3a3a');
          g.fillStyle = iris;
          g.beginPath();
          g.arc(c[0], c[1], r, 0, 7);
          g.fill();
          g.strokeStyle = 'rgba(214,226,178,.35)';
          g.lineWidth = 0.00035;
          for (let i = 0; i < 26; i++) {
            const a = (i / 26) * 6.283 + (i % 3) * 0.05;
            g.beginPath();
            g.moveTo(c[0] + Math.cos(a) * 0.0034, c[1] + Math.sin(a) * 0.0034);
            g.lineTo(c[0] + Math.cos(a) * (0.0052 + (i % 4) * 0.0003), c[1] + Math.sin(a) * (0.0052 + (i % 4) * 0.0003));
            g.stroke();
          }
          g.fillStyle = '#120d10';
          g.beginPath();
          g.arc(c[0], c[1], 0.0031, 0, 7);
          g.fill();
          // the lid's shadow on the eye
          g.strokeStyle = 'rgba(60,34,40,.42)';
          g.lineWidth = 0.0045;
          path(upper);
          g.stroke();
          g.restore();
          // catchlight, on the same side in both eyes
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(c[0] + 0.0024 * m, c[1] + 0.0026, 0.0014, 0, 7);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,.55)';
          g.beginPath();
          g.arc(c[0] - 0.0026 * m, c[1] - 0.003, 0.0008, 0, 7);
          g.fill();
          // liner with a small wing
          g.fillStyle = '#1d1216';
          path([-0.0152, -0.0038, -0.0098, 0.0058, 0.0035, 0.0102, 0.0165, 0.003, 0.019, 0.0042, 0.0212, 0.0058, 0.0234, 0.0078, 0.0212, 0.0044, 0.019, 0.0018, 0.0158, 0.0006, 0.006, 0.0066, -0.0085, 0.0046, -0.0152, -0.0038], true);
          g.fill();
          // lashes
          g.strokeStyle = '#1d1216';
          g.lineWidth = 0.0006 * bold;
          for (let i = 0; i < 7; i++) {
            const t = i / 6;
            const x = 0.0005 + t * 0.0145;
            const y = 0.0066 - t * t * 0.0042;
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + 0.0004 + t * 0.001, y + 0.0014, x + 0.001 + t * 0.0026, y + 0.0024 + t * 0.0006);
            g.stroke();
          }
          g.strokeStyle = 'rgba(86,48,46,.62)';
          g.lineWidth = 0.0008 * bold;
          path([-0.0138, -0.0044, -0.0055, -0.0086, 0.0085, -0.0072, 0.0152, 0.0004]);
          g.stroke();
        }
        // the crease above the lid
        g.strokeStyle = 'rgba(116,62,62,.6)';
        g.lineWidth = 0.0009 * bold;
        path([-0.0125, 0.0042, -0.006, 0.0118, 0.0075, 0.0138, 0.0172, 0.0074]);
        g.stroke();
        g.restore();
        // brow: nearly straight, thicker at the inner end
        g.save();
        g.scale(m, 1);
        const lift = (big - 1) * 0.02;
        const brow = g.createLinearGradient(0.013, 0, 0.054, 0);
        brow.addColorStop(0, 'rgba(134,92,58,.55)');
        brow.addColorStop(0.25, 'rgba(120,80,48,.95)');
        brow.addColorStop(1, 'rgba(120,80,48,.85)');
        g.fillStyle = brow;
        path([0.0135, 0.0165 + lift, 0.022, 0.0195 + lift, 0.034, 0.0232 + lift, 0.0415, 0.0222 + lift, 0.047, 0.0212 + lift, 0.051, 0.0182 + lift, 0.0545, 0.0138 + lift, 0.0495, 0.0168 + lift, 0.045, 0.0185 + lift, 0.0405, 0.0187 + lift, 0.032, 0.0189 + lift, 0.0225, 0.0148 + lift, 0.0142, 0.0124 + lift, 0.0125, 0.0135 + lift, 0.0125, 0.0155 + lift, 0.0135, 0.0165 + lift], true);
        g.fill();
        // nostril
        g.fillStyle = 'rgba(96,42,38,.75)';
        path([0.0034, -0.0462, 0.005, -0.0438, 0.0088, -0.0432, 0.0106, -0.0452, 0.0088, -0.0468, 0.0054, -0.0476, 0.0034, -0.0462], true);
        g.fill();
        g.strokeStyle = 'rgba(150,80,66,.45)';
        g.lineWidth = 0.0009 * bold;
        path([0.0146, -0.0335, 0.0172, -0.0372, 0.0166, -0.0425, 0.0128, -0.0445]);
        g.stroke();
        g.restore();
      }
      // a few freckles over the nose
      g.fillStyle = 'rgba(176,104,70,.3)';
      let s = 11;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 46; i++) {
        g.beginPath();
        g.arc((rnd() + rnd() - 1) * 0.056, -0.024 + (rnd() + rnd() - 1) * 0.015, 0.0004 + rnd() * 0.0004, 0, 7);
        g.fill();
      }
      // mouth: a small closed smile
      g.translate(0, -0.0085);
      g.scale(0.86, 0.86);
      const mid = [-0.0236, -0.0606, -0.014, -0.0676, -0.0052, -0.0658, 0, -0.067, 0.0052, -0.0658, 0.014, -0.0676, 0.0236, -0.0606];
      soft(0, -0.0835, 0.014, 0.005, '160,84,72', 0.2);
      const lip = g.createLinearGradient(0, -0.054, 0, -0.078);
      lip.addColorStop(0, '#cd8076');
      lip.addColorStop(0.5, '#bf6c67');
      lip.addColorStop(1, '#db9186');
      g.fillStyle = lip;
      path([-0.0222, -0.062, -0.014, -0.0582, -0.0075, -0.0545, -0.004, -0.0545, -0.0022, -0.0545, -0.0012, -0.0562, 0, -0.0562, 0.0012, -0.0562, 0.0022, -0.0545, 0.004, -0.0545, 0.0075, -0.0545, 0.014, -0.0582, 0.0222, -0.062, 0.0155, -0.0735, 0.008, -0.0775, 0, -0.0775, -0.008, -0.0775, -0.0155, -0.0735, -0.0222, -0.062], true);
      g.fill();
      soft(0.001, -0.0718, 0.009, 0.003, '255,214,204', 0.55);
      g.strokeStyle = 'rgba(104,38,40,.9)';
      g.lineWidth = 0.0011 * bold;
      path(mid);
      g.stroke();
      for (const m of [1, -1]) {
        g.strokeStyle = 'rgba(150,78,66,.5)';
        g.lineWidth = 0.0009 * bold;
        path([0.0236 * m, -0.0606, 0.0252 * m, -0.0594, 0.026 * m, -0.058, 0.026 * m, -0.0562]);
        g.stroke();
      }
    });
  }

  // Curling cloud lines from shoulder to elbow. An original pattern: scrolls with puffed tops and long tails.
  const ARM = { x: [-0.05, 0.07], y: [0.05, -0.17] }; // forward and up from the top of the arm
  function tattoo() {
    const k = 4600;
    return make(Math.round((ARM.x[1] - ARM.x[0]) * k), Math.round((ARM.y[0] - ARM.y[1]) * k), (g) => {
      g.setTransform(k, 0, 0, -k, -ARM.x[0] * k, ARM.y[0] * k);
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = 'rgba(44,42,54,.8)';
      const middle = (y) => 0.002 - (y + 0.03) * 0.17; // the arm leans forward as it goes down
      // one cloud: a scroll that opens into a long tail, puffs along its top, and wind lines under it
      const cloud = (dx, y, r, dir, tilt) => {
        g.save();
        g.translate(middle(y) + dx, y);
        g.scale(dir, 1);
        g.rotate(tilt);
        g.lineWidth = 0.0013;
        g.beginPath();
        for (let i = 0; i <= 70; i++) {
          const t = i / 70;
          const q = r * (0.16 + 0.62 * t);
          const e = -1.571 + (t - 1) * 8.4; // ends at the bottom, heading outwards
          if (i) g.lineTo(Math.cos(e) * q, Math.sin(e) * q);
          else g.moveTo(Math.cos(e) * q, Math.sin(e) * q);
        }
        g.bezierCurveTo(r * 0.7, -r * 0.78, r * 1.1, -r * 0.35, r * 1.75, -r * 0.55);
        g.stroke();
        g.lineWidth = 0.0011;
        for (const [px, py, pr, from, to] of [[-0.62, 0.55, 0.42, 1.2, 4.1], [0.05, 0.88, 0.46, 0.25, 2.95], [0.78, 0.62, 0.36, -0.5, 2.3], [1.28, 0.2, 0.26, -0.7, 1.9]]) {
          g.beginPath();
          g.arc(px * r, py * r, pr * r, from, to);
          g.stroke();
        }
        for (const [x0, x1, yy] of [[-0.75, 1.15, -1.05], [-0.2, 1.5, -1.3]]) {
          g.beginPath();
          g.moveTo(x0 * r, yy * r);
          g.bezierCurveTo((x0 + 0.5) * r, (yy - 0.22) * r, (x1 - 0.6) * r, (yy + 0.28) * r, x1 * r, yy * r);
          g.stroke();
        }
        g.restore();
      };
      cloud(-0.01, 0.006, 0.0165, 1, 0.1);
      cloud(0.01, -0.037, 0.0165, -1, 0.12);
      cloud(-0.01, -0.079, 0.0155, 1, 0.08);
      cloud(0.009, -0.119, 0.0145, -1, 0.1);
      g.lineWidth = 0.001;
      for (const [dx, y] of [[0.022, 0.026], [-0.024, -0.02], [0.024, -0.062], [-0.02, -0.103], [0.012, -0.149]]) {
        const x = middle(y) + dx;
        g.beginPath();
        g.moveTo(x - 0.0034, y);
        g.lineTo(x + 0.0034, y);
        g.moveTo(x, y - 0.0034);
        g.lineTo(x, y + 0.0034);
        g.stroke();
      }
    });
  }
  window.HorseFace = { face, tattoo, FACE, ARM };
})();
