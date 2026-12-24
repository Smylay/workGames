// The rider: a grown woman out riding in her own clothes. Long straight blonde hair parted near the
// middle, darker at the roots, with a thin braid each side; round wire glasses; a ribbed vest top,
// breeches and long boots. Only the solid parts are here: rig.js adds the hair, glasses and beads.
'use strict';
const { tube: rawTube, blob: rawBlob, field, L } = require('./bake-engine.cjs');

const RISE = 0.042; // how far she sits above the heights written below
const tube = (pts, k, o) => rawTube(pts.map((p) => [p[0], p[1] + RISE, ...p.slice(2)]), k, o);
const blob = (x, y, ...a) => rawBlob(x, y + RISE, ...a);

const BONES = [
  ['pelvis', 'back', 0.03, 1.665, 0],
  ['waist', 'pelvis', 0.03, 1.82, 0],
  ['ribs', 'waist', 0.035, 1.98, 0],
  ['rneck', 'ribs', 0.022, 2.185, 0],
  ['rhead', 'rneck', 0.034, 2.268, 0],
  ['rthighR', 'pelvis', 0.05, 1.655, 0.105],
  ['rshinR', 'rthighR', 0.42, 1.36, 0.305],
  ['rfootR', 'rshinR', 0.235, 0.97, 0.325],
  ['rarmR', 'ribs', 0.026, 2.118, 0.155],
  ['rforeR', 'rarmR', 0.075, 1.862, 0.205],
  ['rhandR', 'rforeR', 0.322, 1.765, 0.105],
].map(([n, p, x, y, z]) => [n, p, x, +(y + RISE).toFixed(4), z]);

// ---------------------------------------------------------------- head: u forward, v up, from between the eyes
const EYES = [0.036, 2.355];
const h = (u, v, w, a, b, c, bone = 'rhead') => [EYES[0] + u, EYES[1] + v, w, a, b, c, bone];
const hb = (u, v, w, a, b, c, k, deg = 0, sub = false) => blob(EYES[0] + u, EYES[1] + v, w, a, b, c, 'rhead', k, deg, sub);
const head = field([
  hb(-0.012, 0.03, 0, 0.09, 0.076, 0.071, 0.03), // skull
  tube([
    h(0.012, 0.055, 0, 0.061, 0.06, 0.062),
    h(0.014, 0.02, 0, 0.0585, 0.06, 0.067),
    h(0.0155, -0.015, 0, 0.0565, 0.06, 0.066),
    h(0.019, -0.042, 0, 0.0525, 0.055, 0.059),
    h(0.0245, -0.0625, 0, 0.0455, 0.048, 0.046),
    h(0.033, -0.079, 0, 0.034, 0.038, 0.026),
  ], 0.022, { seg: 10 }),
  hb(0.046, -0.03, 0.036, 0.022, 0.025, 0.02, 0.028), // cheek
  hb(0.057, 0.021, 0.027, 0.013, 0.009, 0.027, 0.02), // brow
  hb(0.0815, 0.001, 0.031, 0.0125, 0.0115, 0.017, 0.016, 0, true), // eye socket
  hb(0.0535, -0.001, 0.031, 0.0142, 0.0132, 0.0165, 0.005), // eye
  tube([h(0.066, 0.012, 0, 0.0065, 0.012, 0.0065), h(0.075, -0.008, 0, 0.0065, 0.012, 0.007), h(0.0845, -0.0265, 0, 0.0075, 0.012, 0.0085), h(0.088, -0.0355, 0, 0.0085, 0.011, 0.0098)], 0.013), // nose
  hb(0.0795, -0.0395, 0.0098, 0.0095, 0.0066, 0.006, 0.006, 12), // nostril wing
  hb(0.0565, -0.055, 0, 0.0185, 0.021, 0.027, 0.018), // the gentle mound the mouth sits on
  hb(0.0695, -0.0573, 0, 0.0084, 0.0054, 0.019, 0.009), // upper lip
  hb(0.069, -0.0662, 0, 0.009, 0.0062, 0.0165, 0.009), // lower lip
  hb(0.0815, -0.077, 0, 0.006, 0.0045, 0.015, 0.016, 0, true), // dip under it
  hb(0.0585, -0.0885, 0, 0.012, 0.012, 0.016, 0.024), // chin
  hb(-0.006, -0.016, 0.0665, 0.0145, 0.026, 0.0095, 0.008, -10), // ear
  hb(-0.002, -0.013, 0.0785, 0.0075, 0.015, 0.006, 0.006, -10, true),
  tube([h(0.0, -0.045, 0, 0.042, 0.048, 0.045), h(-0.01, -0.105, 0, 0.0385, 0.043, 0.0405, 'rneck'), h(-0.014, -0.16, 0, 0.041, 0.046, 0.0435, { rneck: 0.7, ribs: 0.3 }), h(-0.012, -0.195, 0, 0.056, 0.062, 0.074, 'ribs')], 0.018),
  tube([h(-0.012, -0.05, 0.05, 0.01, 0.01, 0.009, { rhead: 0.7, rneck: 0.3 }), h(0.012, -0.125, 0.032, 0.0095, 0.0095, 0.009, 'rneck'), h(0.03, -0.17, 0.012, 0.009, 0.009, 0.009, 'ribs')], 0.02), // the muscle down the side of the neck
]);

// ---------------------------------------------------------------- the hair against her head
// Centre parting; it covers the ears and leaves an open face. Loose hair is laid over this by rig.js.
const cap = field([
  hb(-0.014, 0.032, 0, 0.0985, 0.084, 0.081, 0.03),
  hb(-0.03, -0.02, 0, 0.074, 0.075, 0.079, 0.04),
  hb(-0.036, -0.07, 0, 0.056, 0.055, 0.066, 0.04),
], (d, x, y, z) => {
  const [u, v] = [x - EYES[0], y - RISE - EYES[1]];
  // the open face: an egg, narrower at the top where the hair falls each side of the parting
  const wide = 0.0685 - 0.008 * Math.max(0, Math.min(1, (v - 0.012) / 0.06)) ** 1.4;
  const face = 1 - Math.hypot(z / wide, (v + 0.02) / 0.091);
  const front = u - 0.004 - 0.018 * Math.max(0, v / 0.07);
  return Math.max(d, Math.min(face * 0.05, front));
});

// ---------------------------------------------------------------- body
const torso = (g) => [
  tube([
    [0.022, 1.75, 0, 0.088 + g, 0.095 + g, 0.134 + g, { pelvis: 0.6, waist: 0.4 }],
    [0.028, 1.85, 0, 0.074 + g, 0.075 + g, 0.113 + g, 'waist'],
    [0.034, 1.96, 0, 0.086 + g, 0.085 + g, 0.124 + g, { waist: 0.4, ribs: 0.6 }],
    [0.03, 2.06, 0, 0.09 + g, 0.096 + g, 0.134 + g, 'ribs'],
    [0.022, 2.13, 0, 0.06 + g, 0.076 + g, 0.124 + g, 'ribs'],
    [0.02, 2.17, 0, 0.044 + g, 0.052 + g, 0.075 + g, 'ribs'],
  ], 0.04),
  blob(0.088, 2.022, 0.058, 0.045 + g, 0.048 + g, 0.052 + g, 'ribs', 0.05),
  blob(-0.035, 2.07, 0.075, 0.045 + g, 0.075 + g, 0.055 + g, 'ribs', 0.05), // shoulder blade
];
// the slope from neck to shoulder
const yoke = (g) => tube([[0.012, 2.185, 0.03, 0.03 + g, 0.04 + g, 0.035 + g, 'ribs'], [0.01, 2.15, 0.085, 0.03 + g, 0.038 + g, 0.034 + g, 'ribs'], [0.016, 2.13, 0.115, 0.034 + g, 0.04 + g, 0.036 + g, { ribs: 0.7, rarmR: 0.3 }]], 0.035);
const arm = tube([
  [0.022, 2.122, 0.115, 0.04, 0.046, 0.042, { ribs: 0.5, rarmR: 0.5 }],
  [0.027, 2.088, 0.156, 0.041, 0.044, 0.04, 'rarmR'],
  [0.043, 1.995, 0.184, 0.036, 0.039, 0.034, 'rarmR'],
  [0.062, 1.905, 0.202, 0.032, 0.034, 0.031, 'rarmR'],
  [0.078, 1.862, 0.204, 0.031, 0.034, 0.031, { rarmR: 0.5, rforeR: 0.5 }],
  [0.13, 1.833, 0.19, 0.034, 0.033, 0.033, 'rforeR'],
  [0.215, 1.803, 0.154, 0.028, 0.028, 0.028, 'rforeR'],
  [0.29, 1.775, 0.12, 0.0205, 0.0205, 0.0225, 'rforeR'],
  [0.318, 1.767, 0.107, 0.0205, 0.0205, 0.022, { rforeR: 0.4, rhandR: 0.6 }],
], 0.03, { seg: 10 });
// Her fist round the rein: palm, four curled fingers, thumb on top.
const finger = (dy, r, k) => tube([[0.383, 1.757 + dy, 0.096 + k, r, r, r, 'rhandR'], [0.41, 1.752 + dy, 0.084 + k, r, r, r, 'rhandR'], [0.414, 1.748 + dy, 0.062 + k, r * 0.95, r * 0.95, r * 0.95, 'rhandR'], [0.392, 1.746 + dy, 0.054 + k, r * 0.85, r * 0.85, r * 0.85, 'rhandR']], 0.006);
const hand = [
  tube([[0.31, 1.77, 0.11, 0.019, 0.019, 0.021, { rforeR: 0.4, rhandR: 0.6 }], [0.35, 1.757, 0.096, 0.027, 0.03, 0.016, 'rhandR'], [0.385, 1.746, 0.088, 0.028, 0.032, 0.014, 'rhandR']], 0.02),
  finger(0.02, 0.0092, 0), finger(0.003, 0.0095, 0.001), finger(-0.0145, 0.0092, 0), finger(-0.031, 0.008, -0.003),
  tube([[0.352, 1.777, 0.085, 0.012, 0.012, 0.011, 'rhandR'], [0.383, 1.785, 0.068, 0.0098, 0.0098, 0.0098, 'rhandR'], [0.41, 1.779, 0.06, 0.0085, 0.0085, 0.0085, 'rhandR']], 0.01),
];
const skin = field([
  ...torso(0), arm,
  yoke(0),
  tube([[0.062, 2.158, 0.016, 0.0085, 0.0085, 0.009, 'ribs'], [0.05, 2.165, 0.07, 0.007, 0.007, 0.008, 'ribs'], [0.026, 2.158, 0.125, 0.007, 0.007, 0.008, { ribs: 0.7, rarmR: 0.3 }]], 0.022, { side: [0, 1, 0] }), // collarbone
], (d, x, y) => Math.max(d, 1.8 + RISE - y - Math.max(0, x - 0.1) * 9));
const hands = field(hand);
// The vest top: her torso a hair bigger, with a scooped neck and cut-away arms.
const top = field([...torso(0.006), yoke(0.008)], (d, x, y0, z) => {
  const y = y0 - RISE;
  const front = x > 0.014;
  const scoop = front ? 2.088 + 0.12 * Math.min(1, (z / 0.074) ** 2.4) : 2.12 + 0.09 * Math.min(1, (z / 0.072) ** 2.4);
  const neck = (y - scoop) * 0.7;
  // the straps lie on her shoulders, whatever shape those are
  d = Math.min(d, Math.max(skin(x, y0, z) - 0.0055, 2.05 - y));
  const sleeve = 0.082 - Math.hypot((x - 0.02) * 0.92, (y - 2.088) * 0.72, z - 0.19);
  return Math.max(d, z < 0.074 ? neck : -1, sleeve, 1.772 - y);
});
const breeches = field([
  tube([[0.02, 1.62, 0, 0.1, 0.11, 0.13, 'pelvis'], [0.018, 1.7, 0, 0.1, 0.115, 0.15, 'pelvis'], [0.022, 1.785, 0, 0.0975, 0.102, 0.1405, { pelvis: 0.7, waist: 0.3 }]], 0.05),
  blob(-0.055, 1.655, 0.065, 0.07, 0.075, 0.075, 'pelvis', 0.05),
  tube([
    [0.03, 1.665, 0.085, 0.1, 0.1, 0.085, { pelvis: 0.6, rthighR: 0.4 }],
    [0.13, 1.6, 0.155, 0.086, 0.086, 0.077, 'rthighR'],
    [0.27, 1.485, 0.245, 0.071, 0.07, 0.064, 'rthighR'],
    [0.405, 1.375, 0.3, 0.058, 0.056, 0.053, { rthighR: 0.55, rshinR: 0.45 }],
    [0.4, 1.29, 0.312, 0.05, 0.053, 0.048, 'rshinR'],
    [0.36, 1.2, 0.317, 0.047, 0.054, 0.046, 'rshinR'],
  ], 0.04),
], (d, x, y) => Math.max(d, y - RISE - 1.806 + 0.04 * x));
const boots = field([
  tube([
    [0.395, 1.285, 0.312, 0.056, 0.058, 0.054, 'rshinR'],
    [0.36, 1.2, 0.317, 0.053, 0.06, 0.052, 'rshinR'],
    [0.315, 1.11, 0.32, 0.046, 0.051, 0.045, 'rshinR'],
    [0.262, 1.01, 0.324, 0.039, 0.04, 0.037, { rshinR: 0.8, rfootR: 0.2 }],
    [0.235, 0.955, 0.326, 0.041, 0.045, 0.037, { rshinR: 0.2, rfootR: 0.8 }],
  ], 0.03),
  tube([[0.205, 0.925, 0.327, 0.036, 0.036, 0.033, 'rfootR'], [0.28, 0.93, 0.34, 0.036, 0.032, 0.038, 'rfootR'], [0.36, 0.925, 0.355, 0.026, 0.026, 0.041, 'rfootR'], [0.405, 0.922, 0.362, 0.018, 0.02, 0.03, 'rfootR']], 0.03),
  tube([[0.195, 0.893, 0.327, 0.02, 0.018, 0.03, 'rfootR'], [0.215, 0.89, 0.329, 0.018, 0.018, 0.03, 'rfootR']], 0.012), // heel
], (d, x, y) => Math.max(d, y - RISE - 0.55 * (x - 0.39) - 1.292));

// ---------------------------------------------------------------- saddle
const saddle = (horse) => field([
  tube([
    [-0.232, 1.632, 0, 0.026, 0.05, 0.12, 'back'],
    [-0.19, 1.622, 0, 0.034, 0.07, 0.165, 'back'],
    [-0.1, 1.59, 0, 0.034, 0.07, 0.17, 'back'],
    [0.04, 1.575, 0, 0.028, 0.06, 0.135, 'back'],
    [0.17, 1.592, 0, 0.028, 0.07, 0.1, 'back'],
    [0.255, 1.622, 0, 0.028, 0.08, 0.078, 'back'],
    [0.292, 1.624, 0, 0.018, 0.06, 0.056, 'back'],
  ], 0.03),
  tube([[-0.2, 1.565, 0.11, 0.034, 0.035, 0.055, 'back'], [0.0, 1.52, 0.13, 0.03, 0.035, 0.055, 'back'], [0.26, 1.56, 0.1, 0.03, 0.035, 0.045, 'back']], 0.04),
], (d, x, y, z) => Math.max(d, 0.004 - horse(x, y, z)));

module.exports = { BONES, RISE, EYES: [EYES[0], EYES[1] + RISE], head, cap, skin, hands, top, breeches, boots, saddle, L };
