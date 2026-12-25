// A scripted groom for Hock and Hoof, in Node. It rubs the mud off, brushes the rest, and looks for the places the horse
// loves by watching how it feels, as a player watches its ears. For setting the numbers in groom.js.
//   node dev/tests/hock-groomer.cjs [horses]      prints how long it takes and how well it goes, by mud and skill
const path = require('path');
const base = path.resolve(__dirname, '..', '..', 'games', 'hock-and-hoof');
for (const f of ['ring', 'groom']) require(path.join(base, `${f}.js`));
const H = globalThis.HockAndHoof;
const DT = 1 / 60;
const { NX, NY, CELL, X0 } = H.COAT;

/** skill: 0 wipes about and never looks, 1 is thorough and watches. pace: metres a second. */
function groom({ horse = { seed: 1, mud: 0.5, shine: 0.4 }, seed = 1, skill = 0.8, pace = 2.4, most = 240 } = {}) {
  const g = H.grooming(horse, { seed });
  const rnd = H.dice(seed * 3 + 1);
  let at = [0, 1.3];
  let side = 0;
  let t = 0;
  const news = [];
  const go = (to, tool, until) => {
    // there in small circles, as a hand does
    while (t < most) {
      const d = Math.hypot(to[0] - at[0], to[1] - at[1]);
      if (d < 0.02 || (until && until())) return;
      const step = Math.min(d, pace * DT);
      const next = [at[0] + ((to[0] - at[0]) / d) * step, at[1] + ((to[1] - at[1]) / d) * step];
      g.stroke(side, at, next, tool, DT);
      at = next;
      g.step(DT);
      news.push(...g.news.splice(0));
      t += DT;
    }
  };
  const scrub = (x, y, r, secs, tool) => {
    const end = t + secs;
    while (t < end && t < most) go([x + (rnd() - 0.5) * r * 2, y + (rnd() - 0.5) * r * 2], tool);
  };
  /** The dirtiest place left that is worth a stroke, near the hand. */
  const worst = (layer, least) => {
    let best = null;
    let top = 0;
    for (let j = 2; j < NY; j += 4) for (let i = 2; i < NX; i += 4) {
      const [x, y] = [X0 + (i + 0.5) * CELL, (j + 0.5) * CELL];
      if (!H.onBody(x, y)) continue;
      const c = (side * NX * NY + j * NX + i) * 4;
      const v = layer(g.data, c, x, y);
      if (v < least) continue;
      const score = v - Math.hypot(x - at[0], y - at[1]) * 0.6;
      if (!best || score > top) (top = score), (best = [x, y]);
    }
    return best;
  };
  for (side = 0; side < 2; side++) {
    const limit = t + 100;
    for (let p; t < limit && (p = worst((d, c, x, y) => (y < 0.74 || x > 0.94 ? 0 : d[c] / 255), 0.55 - 0.45 * skill)); ) scrub(...p, 0.07, 0.25, 'comb');
    for (let p; t < limit && (p = worst((d, c) => Math.max(d[c] / 255, d[c + 1] / 255, (0.92 - d[c + 2] / 255) * skill), 0.6 - 0.45 * skill)); ) scrub(...p, 0.08, 0.2, 'brush');
    // now find what it loves: stay where it softens, go on where it does not
    if (skill > 0.3) for (let i = 0; i < 14 * skill && g.spots() < 2; i++) {
      let best = [-1, null];
      for (const [x, y] of [[0.28, 1.45], [0.8, 1.68], [0.6, 1.18], [-0.15, 1.45], [-0.68, 1.38], [-0.64, 1.1], [1.08, 1.8], [0.4, 1.2]]) {
        if (g.spots() === 2) break;
        scrub(x, y, 0.05, 0.35, 'brush');
        if (g.warm > best[0] && !g.loved.some((l) => l.found && Math.hypot(l.x - x, l.y - y) < 0.2)) best = [g.warm, [x, y]];
        if (g.warm > 0.8) scrub(x, y, 0.08, 2.2, 'brush');
      }
      if (best[1]) scrub(...best[1], 0.1, 1.5, 'brush');
    }
  }
  return { g, time: t, news, quality: g.quality() };
}
module.exports = { groom, H, DT };

if (require.main === module) {
  const n = +process.argv[2] || 6;
  const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  for (const [mud, shine] of [[0.1, 0.8], [0.4, 0.4], [1, 0]]) for (const skill of [0, 0.5, 1]) {
    const r = Array.from({ length: n }, (_, i) => groom({ horse: { seed: i + 1, mud, shine }, seed: i * 7 + 1, skill }));
    console.log(`mud ${mud} skill ${skill}: ${mean(r.map((x) => x.time)).toFixed(0)} s, quality ${mean(r.map((x) => x.quality)).toFixed(2)}, clean ${mean(r.map((x) => (x.g.clean(0) + x.g.clean(1)) / 2)).toFixed(2)}, gloss ${mean(r.map((x) => (x.g.gloss(0) + x.g.gloss(1)) / 2)).toFixed(2)}, spots ${mean(r.map((x) => x.g.spots())).toFixed(1)}, cross ${mean(r.map((x) => x.g.upsets)).toFixed(1)}, mud left ${mean(r.map((x) => x.g.left())).toFixed(2)}`);
  }
}
