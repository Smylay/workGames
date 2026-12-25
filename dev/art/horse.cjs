// Builds the horse, its tack and its rider, and writes them as games/_shared/horse/mesh.js.
// Development only: a game loads the file this writes.
//
//   node dev/art/horse.cjs              everything, about half a minute
//   node dev/art/horse.cjs face cap     only those parts, the rest kept as they were
//
// shape-horse.cjs and shape-rider.cjs hold the shapes; engine.cjs turns shapes into surfaces.
// The horse faces +x, y is up, and only the +z (right) half is built: the page mirrors it.
'use strict';
const fs = require('fs');
const path = require('path');
const { cat, blob, field, weightsAt, mesh, drape, strap, join, L } = require('./horse/engine.cjs');
const { BONES: HORSE_BONES, horse, H, FACE, EYE } = require('./horse/shape-horse.cjs');
const R = require('./horse/shape-rider.cjs');

const BONES = [...HORSE_BONES, ...R.BONES];
const B = Object.fromEntries(BONES.map((b, i) => [b[0], i]));

// ================================================================ cloth and leather laid on the horse
const pad = drape(horse, 22, 18, (u, v) => {
  const s = v * (0.5 + 0.05 * u);
  const back = L(-0.27, -0.235, v);
  const front = L(0.4, 0.36, v);
  const round = v > 0.82 ? 0.05 * (1 - Math.sqrt(Math.max(0, 1 - ((v - 0.82) / 0.18) ** 2))) : 0;
  return [L(back + round, front - round, u), s];
}, 0.012, 0.012);
const flap = drape(horse, 16, 16, (u, v) => {
  const s = 0.13 + v * 0.4;
  const front = 0.255 + 0.125 * Math.sin(Math.min(1, v * 1.25) * Math.PI * 0.62);
  const back = L(-0.02, 0.09, Math.pow(v, 0.8));
  const round = v > 0.75 ? 0.09 * (1 - Math.sqrt(Math.max(0, 1 - ((v - 0.75) / 0.25) ** 2))) : 0;
  return [L(back + round, front - round, u), s];
}, 0.024, 0.014);
const girth = drape(horse, 4, 40, (u, v) => [L(0.235, 0.305, u) , 0.5 + v * 0.46], 0.016, 0.014);
const PI = Math.PI;
const FACING = FACE.deg + 90; // straight out of the face
const bridle = join(
  strap(horse, H(0.425, 0.0), FACING, 0.0125, 0, PI, 40, 0.007, 'head'), // noseband
  strap(horse, H(0.095, 0.0), FACING + 10, 0.01, 0, PI * 0.72, 30, 0.009, 'head'), // browband
  strap(horse, [0.978, 1.87], 86, 0.0105, 0, PI, 40, 0.007, 'head'), // headpiece and throat lash
);
// a headcollar for the stable: a noseband that sits higher and looser, and a strap behind the ears
const collar = join(
  strap(horse, H(0.345, 0.0), FACING, 0.0145, 0, PI, 40, 0.011, 'head'),
  strap(horse, [0.978, 1.87], 86, 0.0135, 0, PI, 40, 0.009, 'head'),
);

// ================================================================ write it out
function pack(m) {
  const n = m.pos.length;
  const bytes = Buffer.alloc(n * 20);
  m.pos.forEach((p, i) => {
    const o = i * 20;
    p.forEach((v, j) => bytes.writeInt16LE(Math.round(v * 10000), o + j * 2));
    m.nor[i].forEach((v, j) => bytes.writeInt8(Math.round(Math.max(-1, Math.min(1, v)) * 127), o + 6 + j));
    bytes.writeUInt8(Math.round(m.ao[i] * 255), o + 9);
    bytes.writeUInt8(Math.round(m.fold[i] * 255), o + 10);
    let w = Object.entries(m.W[i]).map(([k, v]) => [B[k], v]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = w.reduce((a, x) => a + x[1], 0);
    let left = 255;
    w.forEach(([b, v], j) => {
      const q = j === w.length - 1 ? left : Math.min(left, Math.round((v / s) * 255));
      left -= q;
      bytes.writeUInt8(b, o + 12 + j);
      bytes.writeUInt8(q, o + 16 + j);
    });
  });
  const u16 = (a) => Buffer.from(Uint16Array.from(a).buffer).toString('base64');
  if (n > 65535) throw new Error('too many points for 16-bit indices');
  return { n, v: bytes.toString('base64'), t: u16(m.tri), m: Buffer.from(Uint32Array.from(m.mid).buffer).toString('base64') };
}
// ================================================================ build
const only = process.argv.slice(2);
const file = path.join(__dirname, '..', '..', 'games', '_shared', 'horse', 'mesh.js');
const was = only.length ? new Function('window', fs.readFileSync(file, 'utf8') + ';return window.HORSE_MESH;')({}) : null;
const parts = {};
const add = (name, make) => {
  if (was && !only.includes(name)) return void (parts[name] = was.parts[name]);
  const m = make();
  parts[name] = pack(m);
  console.log(name.padEnd(9), String(m.pos.length * 2).padStart(6), 'points', String(((m.tri.length * 2 + m.mid.length) / 3) | 0).padStart(6), 'triangles');
};
const y = R.RISE;
console.time('built');
add('horse', () => mesh(horse, [-1.0, -0.03, 0], [1.42, 2.12, 0.36], 0.0125, { fine: [[0, 0.95, 1.45, 0.0065], [1, 1.47, 2.12, 0.0085], [2, 0, 0.12, 0.0085]] }));
add('face', () => mesh(R.head, [-0.1, 2.14 + y, 0], [0.18, 2.52 + y, 0.1], 0.0048, { smooth: 8 }));
add('hands', () => mesh(R.hands, [0.27, 1.69 + y, 0.03], [0.45, 1.82 + y, 0.15], 0.0048));
add('arms', () => mesh(R.skin, [-0.14, 1.72 + y, 0], [0.36, 2.26 + y, 0.26], 0.0095));
add('top', () => mesh(R.top, [-0.14, 1.72 + y, 0], [0.2, 2.24 + y, 0.2], 0.0075, { smooth: 6 }));
add('breeches', () => mesh(R.breeches, [-0.16, 1.1 + y, 0], [0.5, 1.84 + y, 0.4], 0.0135));
add('boots', () => mesh(R.boots, [0.12, 0.84 + y, 0], [0.5, 1.4 + y, 0.43], 0.01));
add('cap', () => mesh(R.cap, [-0.14, 2.2 + y, 0], [0.16, 2.52 + y, 0.12], 0.0055, { rigid: 'rhead' }));
add('saddle', () => mesh(R.saddle(horse), [-0.28, 1.44 + y, 0], [0.36, 1.74 + y, 0.21], 0.0115, { rigid: 'back' }));
add('pad', () => pad);
add('flap', () => join(flap, girth));
add('bridle', () => bridle);
add('collar', () => collar);
console.timeEnd('built');

// ================================================================ points the page hangs things on
const ray = (F, o, d, far = 0.5) => {
  let [lo, hi] = [0, far];
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (F(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) < 0) lo = m;
    else hi = m;
  }
  return o.map((v, j) => +(v + d[j] * lo).toFixed(4));
};
const onSkin = (F, o, d, far) => {
  const p = ray(F, o, d, far);
  const w = Object.entries(weightsAt(F.prims, ...p)).sort((a, b) => b[1] - a[1]).slice(0, 2);
  const t = w.reduce((a, x) => a + x[1], 0);
  return { p, w: w.map(([n, v]) => [n, +(v / t).toFixed(3)]) };
};
const anchors = { rise: y, eyes: R.EYES, face: FACE, mane: [], tail: [], locks: [] };
const crest = [[0.975, 1.94], [0.872, 1.815], [0.748, 1.668], [0.59, 1.49], [0.45, 1.42]];
for (let i = 0; i <= 32; i++) {
  const t = (i / 32) * (crest.length - 1);
  const k = Math.min(crest.length - 2, t | 0);
  const [a, b, c, d] = [crest[Math.max(0, k - 1)], crest[k], crest[k + 1], crest[Math.min(crest.length - 1, k + 2)]];
  const q = Math.atan2(b[1] - c[1], b[0] - c[0]) + PI / 2;
  anchors.mane.push(onSkin(horse, [cat(a[0], b[0], c[0], d[0], t - k), cat(a[1], b[1], c[1], d[1], t - k), 0], [Math.cos(q), Math.sin(q), 0]));
}
for (const [x, v] of [[-0.8, 1.478], [-0.835, 1.455], [-0.87, 1.42], [-0.9, 1.375], [-0.92, 1.345]]) anchors.tail.push({ p: [x, v, 0], w: [['dock', 1]] });
anchors.eye = ray(horse, [...EYE, 0], [0, 0, 1], 0.2);
anchors.nostril = ray(horse, [...H(0.58, 0.066), 0], [0, 0, 1], 0.2);
anchors.muzzle = H(0.6, 0.02);
anchors.mouth = [H(0.51, -0.02), H(0.665, -0.021)];
anchors.bit = ray(horse, [...H(0.512, -0.022), 0], [0, 0, 1], 0.2);
anchors.ear = ray(horse, [1.02, 1.95, 0.042], [0.12, 0.98, 0.16], 0.2);
anchors.cheek = [H(0.43, -0.022), H(0.34, -0.024), H(0.24, -0.02), H(0.15, -0.022), H(0.075, -0.045)].map((p) => ray(horse, [...p, 0], [0, 0, 1], 0.2));
anchors.forelock = [0, 1, 2, 3, 4, 5, 6].map((i) => ray(horse, [0.99 + i * 0.006, 1.97, (i - 3) * 0.008], [0.12, 0.99, 0], 0.2));

// Her hair: each lock starts at the parting, lies along the head down to the level of the jaw, and
// falls free from there. turn is how far round the head it goes: 0 is forward, 180 is behind.
const [ex, ey] = R.EYES;
const mid = [ex - 0.018, ey + 0.02, 0];
const lockPath = (from, turn, low, lift, open = 0) => {
  const a = [ex + from, ey + 0.09, 0.0022];
  const s = [a[0] - mid[0], a[1] - mid[1], a[2] - mid[2]];
  const t = (turn * PI) / 180;
  const e = [Math.cos(t) * 0.075, low - 0.02, Math.sin(t) * 0.075];
  const out = [];
  for (let i = 0; i <= 6; i++) {
    const f = i / 6;
    // swing out and round first, then drop
    const g = Math.pow(f, 0.8);
    const drop = open ? Math.pow(f, 1.7) : g;
    const d = s.map((v, j) => (j === 1 ? v * (1 - drop) + e[j] * drop : v * (1 - g) + e[j] * g));
    d[2] += Math.sin(f * PI) * 0.03 * Math.abs(Math.sin(t));
    const l = Math.hypot(...d);
    const n = d.map((v) => v / l);
    const p = ray(hood, mid, n, 0.3);
    out.push(p.map((v, j) => +(v + n[j] * lift).toFixed(4)));
  }
  return out;
};
// the same shape as the cap, without the opening for the face
const hood = field([
  blob(ex - 0.014, ey + 0.032, 0, 0.0985, 0.084, 0.081, 'rhead', 0.03),
  blob(ex - 0.03, ey - 0.02, 0, 0.074, 0.075, 0.079, 'rhead', 0.04),
  blob(ex - 0.036, ey - 0.07, 0, 0.056, 0.055, 0.066, 'rhead', 0.04),
]);
const N = 15;
for (let layer = 0; layer < 2; layer++) for (let i = 0; i < N; i++) {
  const f = (i + layer * 0.5) / (N - 1 + layer * 0.5);
  const from = 0.062 - 0.125 * Math.pow(f, 0.9);
  const turn = 62 + 118 * f;
  anchors.locks.push({ path: lockPath(from, turn, layer ? -0.045 : -0.06, 0.002 + layer * 0.004), f: +f.toFixed(3), layer });
}
// the fringe: parted, and swept to each side of her face
for (let i = 0; i < 4; i++) anchors.locks.push({ path: lockPath(0.066 - i * 0.007, 50 + i * 6, -0.035, 0.004, 1), f: 0, layer: 1, fringe: 1 });
anchors.braid = lockPath(0.03, 86, -0.05, 0.011);
// where her beads and the cord of her charm lie on her skin, from the back round to the front
const body = (x, y, z) => Math.min(R.head(x, y, z), R.skin(x, y, z));
anchors.beads = Array.from({ length: 16 }, (_, i) => {
  const c = -Math.cos((i / 15) * PI);
  const s = Math.sin((i / 15) * PI);
  return ray(body, [ex - 0.011, ey - 0.139 - 0.011 * c, 0], [c, 0, s], 0.2).map((v, j) => +(v + [c, 0, s][j] * 0.0025).toFixed(4));
});
anchors.cord = Array.from({ length: 13 }, (_, i) => {
  const t = i / 12;
  const d = [[-0.5, 0.9, 0.5], [0.3, 0.9, 1.05], [0.95, -0.34, 0]].reduce((o, p, k) => o.map((v, j) => v + p[j] * [(1 - t) ** 2, 2 * t * (1 - t), t * t][k]), [0, 0, 0]);
  const l = Math.hypot(...d);
  return ray(body, [0.012, 2.15 + R.RISE, 0], d.map((v) => v / l), 0.25).map((v, j) => +(v + (d[j] / l) * 0.0012).toFixed(4));
});
const js = `// Generated by dev/art/horse.cjs. Don't edit by hand.\nwindow.HORSE_MESH = ${JSON.stringify({ bones: BONES, anchors, parts })};\n`;
fs.writeFileSync(file, js);
console.log('mesh.js', (js.length / 1024) | 0, 'KB');
