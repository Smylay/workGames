// A bot that plays Last Light through its rules engine, with no browser. t-last-light-sim.cjs uses it to check that
// every world can be finished, and it is the quickest way to see what a change to data.js does:
//   node dev/tests/last-light-pilot.cjs planet 6          six runs at the landmarks
//   node dev/tests/last-light-pilot.cjs planet 6 circle   six runs of walking in a circle, which should lose
// It sees everything and never tires, but it only plans about a second ahead. Read its win rate as a comparison
// between worlds and between changes, not as what a person would get.
'use strict';
const path = require('path');
const dir = path.join(__dirname, '../../games/last-light');
const { create } = require(path.join(dir, 'sim.js'));
const D = require(path.join(dir, 'data.js'));

/** Returns a function that says what to do next. mode: 'goal', 'circle' or 'still'. */
function pilot(S, { mode = 'goal', seed = 1 } = {}) {
  const p = S.player;
  const { U } = S.world;
  const home = { x: p.x, z: p.z };
  let r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  let dir = [0, 0];
  let wait = 0;
  let leg = -1; // which landmark it is on, and since when
  let since = 0;

  /** The heading it would like, before looking at what is in the way. */
  function wanted() {
    if (mode === 'circle') {
      const d = Math.hypot(p.x - home.x, p.z - home.z);
      return Math.atan2(p.x - home.x, p.z - home.z) + (d < 12 ? 0.8 : d > 17 ? 2.4 : 1.57);
    }
    const b = S.boss;
    if (b) {
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      return d > 13 ? Math.atan2(b.x - p.x, b.z - p.z) : Math.atan2(p.x - b.x, p.z - b.z) + (d > 9 ? 1.7 : 1.1);
    }
    const g = S.goal;
    if (!g) return null;
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (d < g.r - 1) return Math.atan2(p.x - g.x, p.z - g.z) + (d < g.r - 3 ? 1.6 : 2.3);
    if (!g.path) return g.way == null ? null : g.way;
    const q = g.path[Math.min(g.path.length - 1, g.at + 3)];
    return Math.atan2((q[0] + 0.5) * U - p.x, (q[1] + 0.5) * U - p.z);
  }

  function decide() {
    if (mode === 'still') return;
    const want = wanted();
    if (S.goal && S.goal.n !== leg) {
      leg = S.goal.n;
      since = S.time;
    }
    const urge = 1.7 + Math.min(2.3, Math.max(0, S.time - since - 60) / 40); // the longer it takes, the bolder it gets
    const near = S.foes.filter((f) => !f.under && !f.calm && Math.hypot(f.x - p.x, f.z - p.z) < 14);
    const care = p.hp < p.max * 0.4 ? 1.5 : 1;
    let best = -Infinity;
    for (let i = 0; i <= 16; i++) {
      const still = i === 16;
      const a = (i / 16) * Math.PI * 2;
      const dx = still ? 0 : Math.sin(a);
      const dz = still ? 0 : Math.cos(a);
      let score = want == null ? 0 : still ? -0.3 : Math.cos(a - want) * urge;
      let free = 0;
      if (!still) {
        for (let q = 0.5; q <= 7 && S.fits(p.x + dx * q, p.z + dz * q, 0.42); q += 0.4) free = q;
        score -= Math.max(0, 2.6 - free) * 2.4 + (7 - free) * 0.12;
      }
      // Where will everything be a little later?
      for (const t of [0.25, 0.6, 1.1]) {
        const go = Math.min(free, 6.2 * t);
        for (const f of near) {
          const l = Math.hypot(p.x + dx * go - f.x, p.z + dz * go - f.z);
          const step = Math.min(l, f.t.speed * t * 0.8 * (f.chill > 0 ? 0.5 : 1) * (f.stun > 0 ? 0 : 1));
          const gap = l - step - f.r - 0.42;
          if (gap < 1.6) score -= (1.6 - Math.max(gap, -0.5)) * (t < 0.5 ? 1.6 : 0.7) * care;
        }
      }
      const nx = p.x + dx * 1.8;
      const nz = p.z + dz * 1.8;
      for (const b of S.bolts) {
        const d = Math.hypot(b.x + b.vx * 0.25 - nx, b.z + b.vz * 0.25 - nz);
        if (d < 1.4) score -= (1.4 - d) * 3;
      }
      for (const w of S.warns) {
        if (w.soft) continue;
        const ex = nx - w.x;
        const ez = nz - w.z;
        if (w.k === 'circle') score -= Math.max(0, w.r + 0.9 - Math.hypot(ex, ez)) * 3.5;
        else if (inside(ex, ez, w)) score -= 4;
      }
      for (const z of S.zones) if (z.k === 'web' && Math.hypot(z.x - nx, z.z - nz) < z.r) score -= 1.5;
      const pull = (q, far, k, fade) => {
        const ex = q.x - p.x;
        const ez = q.z - p.z;
        const d = Math.hypot(ex, ez);
        if (d < far && d > 0.1) score += (k * (ex * dx + ez * dz)) / d / (1 + d * fade);
      };
      if (free > 1.5) for (const g of S.gems) pull(g, 9, 0.35, 0.25);
      for (const q of S.drops) pull(q, 14, 1.2, 0);
      if (score > best) {
        best = score;
        dir = [dx, dz];
      }
    }
  }
  const inside = (ex, ez, w) => {
    const u = ex * Math.sin(w.a) + ez * Math.cos(w.a);
    return u > 0 && u < w.len && Math.abs(ex * Math.cos(w.a) - ez * Math.sin(w.a)) < w.w + 1;
  };

  return (dt) => {
    if ((wait -= dt) <= 0) {
      wait = 0.1;
      decide();
    }
    const crowd = S.foes.filter((f) => !f.under && Math.hypot(f.x - p.x, f.z - p.z) < 2.4).length;
    return { x: dir[0], z: dir[1], dash: crowd > 3 && rnd() < 0.1 };
  };
}

/** Which card it takes: a fusion, then weapons, and now and then anything. */
function pickCard(S, rnd) {
  const c = S.choices;
  const by = (...types) => c.findIndex((q) => types.includes(q.type));
  if (by('fusion') >= 0) return by('fusion');
  if (rnd < 0.7 && by('weapon', 'path') >= 0) return by('weapon', 'path');
  return Math.floor(((rnd * 977) % 1) * c.length);
}

/** Play one run to the end. ease below 1 gives back part of every hit. */
function playRun(kind, seed, { mode = 'goal', weather = null, limit = 900, tier = 0, carry = null, dt = 1 / 30, ease = 1 } = {}) {
  const S = create({ kind, seed, weather, tier, carry });
  const act = pilot(S, { mode, seed });
  const log = { goals: [], boss: 0, took: {}, peak: 0, ups: 0, slowest: 0 };
  let r = seed * 7 + 1;
  while (S.time < limit && S.state !== 'dead' && S.state !== 'won') {
    if (S.state === 'levelup') {
      r = (r * 16807) % 2147483647;
      S.choose(pickCard(S, r / 2147483647));
      log.ups += 1;
      continue;
    }
    const t = performance.now();
    S.step(dt, act(dt));
    if (S.time > 2) log.slowest = Math.max(log.slowest, performance.now() - t);
    log.peak = Math.max(log.peak, S.foes.length);
    for (const e of S.events) {
      if (e.k === 'done') log.goals.push(Math.round(S.time));
      if (e.k === 'boss') log.boss = Math.round(S.time);
      if (e.k === 'hurt') {
        const who = e.from ? e.from.kind : 'other';
        log.took[who] = (log.took[who] || 0) + e.v;
        if (S.state === 'play') S.player.hp = Math.min(S.player.max, S.player.hp + e.v * (1 - ease));
      }
    }
  }
  return { S, log };
}

module.exports = { pilot, pickCard, playRun, create, D };

if (require.main === module) {
  const [, , kind = 'planet', runs = 5, mode = 'goal', tier = 0, first = 0] = process.argv;
  const top = (o) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k, v]) => `${k} ${Math.round(v)}`)
      .join(', ');
  const all = [];
  for (let i = +first; i < +first + +runs; i++) {
    const weather = kind === 'planet' ? D.WEATHER[i % D.WEATHER.length].id : null;
    const { S, log } = playRun(kind, 100 + i * 37, { mode, weather, tier: +tier });
    all.push({ S, log });
    const build = Object.entries(S.weapons)
      .map(([k, w]) => k + w.level + (w.path || ''))
      .join(' ');
    console.log(
      `${kind}${weather ? ` ${weather}` : ''}: ${S.state} at ${Math.round(S.time)}s, landmarks ${log.goals.join('/') || '-'}, boss ${log.boss || '-'}, level ${S.level}, kills ${S.kills}, most alive ${log.peak}, woke ${S.wakes}, slowest step ${log.slowest.toFixed(0)}ms\n   ${build}\n   took: ${top(log.took)} | dealt: ${top(S.dealt)}`,
    );
  }
  const mid = (f) => all.map(f).sort((a, b) => a - b)[all.length >> 1];
  console.log(
    `== ${kind} ${mode} tier ${tier}: won ${all.filter((a) => a.S.state === 'won').length} of ${all.length}, median ${Math.round(mid((a) => a.S.time))}s, ${mid((a) => a.log.ups)} upgrades, ${(all.reduce((n, a) => n + a.log.goals.length, 0) / all.length).toFixed(1)} landmarks`,
  );
}
