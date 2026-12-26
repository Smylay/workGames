// Rally: the paint on the car. All of it is drawn on one sheet: right side, left side, top, nose and tail, and the shader
// of the car (CAR_F in shaders.js) picks the place. Every name on it is made up.
//
//   Rally.livery(g, Rally.PAINTS.works)     g: a 2D canvas context, 2048 by 3072
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  // plan: one of the PLANS below. base, a, b: its colours. ink: the lettering (2 low, 3 on the roof, 4 on the tail). rim: the wheels
  const PAINTS = {
    works: { name: 'Works', plan: 'works', base: '#f1eee4', a: '#c3160f', b: '#e9a90c', ink: '#f6f2e6', ink2: '#f6f2e6', ink3: '#b3130d', ink4: '#f6f2e6', number: '7', rim: [0.74, 0.74, 0.72] },
    harbour: { name: 'Harbour', plan: 'sweep', base: '#e9e7e1', a: '#0f3d63', b: '#e2571c', ink: '#0d1b28', ink2: '#f2efe6', ink3: '#0d1b28', ink4: '#f2efe6', number: '14', rim: [0.62, 0.63, 0.65] },
    signal: { name: 'Signal', plan: 'plain', base: '#f3b50a', a: '#17191c', b: '#f4f4f0', ink: '#f3b50a', ink2: '#17191c', ink3: '#17191c', ink4: '#17191c', number: '31', rim: [0.045, 0.045, 0.05] },
    ember: { name: 'Ember', plan: 'steps', base: '#ee6a22', a: '#f1e6cf', b: '#15264d', ink: '#f1e6cf', ink3: '#f1e6cf', number: '22', rim: [0.7, 0.52, 0.18] },
    pine: { name: 'Pine', plan: 'sweep', base: '#0f4b3a', a: '#efe6cf', b: '#d9803a', ink: '#efe6cf', ink2: '#0f3b2e', ink3: '#efe6cf', ink4: '#0f3b2e', number: '9', rim: [0.7, 0.7, 0.68] },
  };
  const S = 480;
  const PLANS = {
    // broad bands that sweep up to the tail
    sweep(g, q, side) {
      if (side === 'top') { band(g, q.a, [[-2.1, -0.30], [2.1, -0.18], [2.1, 0.18], [-2.1, 0.30]]); band(g, q.b, [[-2.1, 0.36], [2.1, 0.22], [2.1, 0.30], [-2.1, 0.50]]); return; }
      if (side === 'nose') { band(g, q.a, [[-1, 0.20], [1, 0.20], [1, 0.47], [-1, 0.47]]); band(g, q.b, [[-1, 0.50], [1, 0.50], [1, 0.56], [-1, 0.56]]); return; }
      if (side === 'tail') { band(g, q.a, [[-1, 0.60], [1, 0.60], [1, 1.10], [-1, 1.10]]); band(g, q.b, [[-1, 1.14], [1, 1.14], [1, 1.22], [-1, 1.22]]); return; }
      band(g, q.a, [[2.2, 0.20], [2.2, 0.47], [-0.2, 0.55], [-2.2, 1.14], [-2.2, 0.62], [-0.4, 0.20]]);
      band(g, q.b, [[2.2, 0.50], [2.2, 0.56], [-0.2, 0.64], [-2.2, 1.26], [-2.2, 1.18], [-0.2, 0.59]]);
    },
    // red to the belt, white above it, as works cars had it
    works(g, q, side) {
      if (side === 'top') { band(g, q.a, [[0.62, -1], [2.1, -1], [2.1, 1], [0.62, 1]]); band(g, q.a, [[-2.1, -1], [-1.66, -1], [-1.66, 1], [-2.1, 1]]); return; }
      if (side === 'nose' || side === 'tail') { band(g, q.a, [[-1, 0], [1, 0], [1, 1.04], [-1, 1.04]]); return; }
      band(g, q.a, [[-2.2, 0], [2.2, 0], [2.2, 0.93], [-2.2, 0.93]]);
      band(g, q.b, [[-2.2, 0.865], [2.2, 0.865], [2.2, 0.90], [-2.2, 0.90]]);
      band(g, q.base, [[-2.2, 0.90], [2.2, 0.90], [2.2, 0.935], [-2.2, 0.935]]);
    },
    // one flat colour and a dark nose
    plain(g, q, side) {
      if (side === 'top') { band(g, q.a, [[0.55, -1], [2.1, -1], [2.1, 1], [0.95, 1]]); return; }
      if (side === 'nose') { band(g, q.a, [[-1, 0], [1, 0], [1, 1.6], [-1, 1.6]]); return; }
      if (side === 'tail') { band(g, q.a, [[-1, 0], [1, 0], [1, 0.46], [-1, 0.46]]); return; }
      band(g, q.a, [[2.2, 0], [2.2, 1.6], [0.98, 1.6], [0.40, 0]]);
      band(g, q.b, [[0.93, 1.6], [0.88, 1.6], [0.30, 0], [0.35, 0]]);
    },
    // steps of light along the side
    steps(g, q, side) {
      if (side === 'top') { for (let i = 0; i < 5; i++) band(g, i % 2 ? q.b : q.a, [[2.1 - i * 0.30, -0.60], [1.93 - i * 0.30, -0.60], [1.93 - i * 0.30, 0.60], [2.1 - i * 0.30, 0.60]]); return; }
      if (side === 'nose' || side === 'tail') { band(g, q.a, [[-1, 0.2], [1, 0.2], [1, 0.42], [-1, 0.42]]); return; }
      for (let i = 0; i < 9; i++) band(g, i % 2 ? q.b : q.a, [[-2.2 + i * 0.27, 0], [-2.03 + i * 0.27 - i * 0.012, 0], [-1.75 + i * 0.27 - i * 0.012, 1.6], [-1.92 + i * 0.27, 1.6]]);
    },
  };
  function band(g, colour, points) { g.fillStyle = colour; g.beginPath(); points.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); g.fill(); }
  /** Words with their middle at x, y (metres), h high; the sheet is drawn with y up, so letters are turned back. */
  function words(g, t, x, y, h, colour, { mirror = 1, font = 'Archivo Narrow', lean = 0 } = {}) {
    g.save(); g.translate(x, y); g.transform(mirror, 0, 0, -1, 0, 0); g.transform(1, 0, -lean, 1, 0, 0); g.scale(h / 100, h / 100);
    g.font = `700 138px "${font}", "Arial Narrow", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = colour; g.fillText(t, 0, 6); g.restore();
  }
  function plate(g, x, y, number, mirror, r = 0.25) { // the number, on its square
    g.fillStyle = '#f3f1ea'; g.fillRect(x - r * 1.12, y - r, r * 2.24, r * 2); g.fillStyle = '#111'; g.fillRect(x - r * 1.12, y - r, r * 2.24, r * 0.34);
    words(g, 'STAGE RALLY', x, y - r * 0.83, r * 0.17, '#f3f1ea', { mirror }); words(g, number, x, y + r * 0.18, r * 1.22, '#111', { mirror });
  }
  Rally.PAINTS = PAINTS;
  Rally.livery = (g, q) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = q.base; g.fillRect(0, 0, 2048, 3072);
    const plan = PLANS[q.plan];
    const seams = (list) => { g.strokeStyle = 'rgba(0,0,0,0.80)'; g.lineWidth = 0.009; g.lineJoin = 'round'; for (const l of list) { g.beginPath(); l.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.stroke(); } };
    for (const right of [true, false]) {
      g.save(); g.beginPath(); g.rect(0, right ? 0 : 696, 2048, 696); g.clip();
      if (right) g.setTransform(S, 0, 0, -S, 2.05 * S, 1.55 * S); else g.setTransform(-S, 0, 0, -S, 2.15 * S, 696 + 1.55 * S);
      const mirror = right ? 1 : -1;
      plan(g, q, 'side');
      plate(g, -0.16, 0.60, q.number, mirror);
      words(g, 'TARNOIL', 1.17, 0.80, 0.085, q.ink, { mirror });
      words(g, 'MOORLAMP', -1.28, 0.86, 0.075, q.ink2 || q.ink, { mirror });
      words(g, 'GRIST TOOLS', -0.10, 0.275, 0.060, q.ink2 || q.ink, { mirror });
      words(g, 'OSSEL', -0.72, 1.30, 0.06, q.ink3 || q.ink, { mirror });
      seams([[[0.62, 0.92], [0.60, 0.35], [0.52, 0.24], [-0.62, 0.24], [-0.74, 0.40], [-0.82, 0.92]], [[1.98, 0.62], [1.62, 0.66]], [[-1.62, 0.70], [-1.98, 0.66]]]);
      g.fillStyle = '#0a0a0a'; g.fillRect(-0.72, 0.79, 0.16, 0.030); // the door handle
      g.beginPath(); g.arc(-1.30, 0.74, 0.055, 0, 7); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 0.007; g.stroke();
      g.restore();
    }
    g.save(); g.beginPath(); g.rect(0, 1392, 2048, 912); g.clip(); g.setTransform(S, 0, 0, S, 2.05 * S, 1392 + 0.95 * S);
    plan(g, q, 'top');
    g.save(); g.scale(1, -1); // letters here stand the other way up
    g.translate(-0.46, 0); g.rotate(-Math.PI / 2); words(g, q.number, 0, 0, 0.42, q.ink3 || q.ink); g.restore();
    g.save(); g.scale(1, -1); g.translate(1.28, 0); g.rotate(-Math.PI / 2); words(g, 'TARNOIL', 0, 0, 0.15, q.ink); g.restore();
    seams([[[0.78, -0.70], [1.82, -0.62], [1.86, 0], [1.82, 0.62], [0.78, 0.70]]]);
    g.fillStyle = '#0a0a0a'; for (const z of [-0.40, 0.40]) for (let i = 0; i < 4; i++) g.fillRect(1.02 + i * 0.055, z - 0.13, 0.026, 0.26); // vents
    g.fillStyle = '#c9ccd0'; for (const z of [-0.56, 0.56]) { g.beginPath(); g.arc(1.74, z, 0.022, 0, 7); g.fill(); }
    g.restore();
    for (const nose of [true, false]) {
      g.save(); g.beginPath(); g.rect(nose ? 0 : 912, 2304, 912, 768); g.clip();
      g.setTransform(S, 0, 0, -S, (nose ? 0 : 912) + 0.95 * S, 2304 + 1.55 * S);
      plan(g, q, nose ? 'nose' : 'tail');
      g.fillStyle = '#ecebe4'; g.fillRect(-0.24, nose ? 0.345 : 0.50, 0.48, 0.105); words(g, 'WG 26 RLY', 0, nose ? 0.395 : 0.55, 0.075, '#111');
      if (!nose) { words(g, 'MOORLAMP', 0, 0.93, 0.085, q.ink4 || q.ink); seams([[[-0.62, 0.98], [-0.60, 0.44], [0.60, 0.44], [0.62, 0.98]]]); } else words(g, 'OSSEL', 0.52, 0.70, 0.05, q.ink);
      g.restore();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  };
})();
