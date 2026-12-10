// Blackseam monsters: what each Hollowed creature is, and how it sleeps, wakes, chases, attacks, flinches and dies.
// Like the simulation this is plain JS with no DOM. Timings are in tics (35 a second).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const TICRATE = 35;

  // hp, r (collision radius), spd (cells per second), pain (chance out of 256 to flinch when hit), sw/sh (drawn size in cells),
  // melee/ranged: wind = tics of wind-up, rel = tics of follow-through. The blow lands between the two.
  const MON = {
    hollowed: {
      name: 'a Hollowed', hp: 30, r: 0.27, spd: 3.0, pain: 200, react: 8, sw: 0.8, sh: 0.8,
      melee: { range: 0.7, wind: 10, rel: 8, dmg: (n) => 2 * n(1, 6) },
    },
    foreman: {
      name: 'a Foreman', hp: 45, r: 0.27, spd: 3.2, pain: 200, react: 8, sw: 0.85, sh: 0.85, drop: 'clip',
      ranged: { kind: 'hit', wind: 14, rel: 8, dmg: (n) => 3 * n(1, 5), spread: 0.39 },
    },
    slagger: {
      name: 'a Slagger', hp: 70, r: 0.3, spd: 3.4, pain: 200, react: 8, sw: 0.9, sh: 0.9,
      melee: { range: 0.75, wind: 8, rel: 8, dmg: (n) => 3 * n(1, 8) },
      ranged: { kind: 'proj', proj: 'slag', wind: 10, rel: 8 },
    },
    rockjaw: {
      name: 'a Rockjaw', hp: 130, r: 0.36, spd: 5.6, pain: 180, react: 8, sw: 0.95, sh: 0.95,
      melee: { range: 0.8, wind: 8, rel: 8, dmg: (n) => 4 * n(1, 10) },
    },
    gloamer: {
      name: 'a Gloamer', hp: 220, r: 0.4, spd: 3.0, pain: 128, react: 8, sw: 1.0, sh: 1.0, fly: true, hover: 0.14,
      melee: { range: 0.9, wind: 10, rel: 8, dmg: (n) => 10 * n(1, 6) },
      ranged: { kind: 'proj', proj: 'gloam', wind: 12, rel: 8 },
    },
    motherlode: {
      name: 'the Mother Lode', hp: 1800, r: 0.75, spd: 2.2, pain: 8, react: 4, sw: 2.2, sh: 2.2, boss: true,
      melee: { range: 1.35, wind: 14, rel: 10, dmg: (n) => 12 * n(1, 8) },
      ranged: { kind: 'volley', proj: 'boulder', wind: 18, rel: 12, count: 3 },
    },
  };
  BS.ai = { MON };

  const scaled = (sim, tics) => Math.max(2, Math.round(sim.skill.fast ? tics * 0.6 : tics));

  BS.ai.spawn = function spawn(sim, th) {
    const def = MON[th.type];
    if (!def) throw new Error(`unknown monster ${th.type}`);
    return {
      isMonster: true, id: (sim.monsterCount = (sim.monsterCount || 0) + 1), type: th.type, def, x: th.x, y: th.y, px: th.x, py: th.y, r: def.r, hp: def.hp,
      state: 'idle', timer: 0, painT: 0, age: sim.rnd(0, 30), facing: sim.rnd(0, 7) * (Math.PI / 4), dir: 0, moveCount: 0,
      reaction: def.react, alerted: false, dead: false, deathT: 0, xdeath: false, los: false, atkKind: '', stuck: 0, cool: 0,
    };
  };

  // ---------------------------------------------------------------- waking up
  function look(sim, m) {
    const p = sim.player;
    if (p.dead) return;
    let wake = m.alerted;
    if (!wake && (sim.tics + m.id) % 3 === 0) {
      const dx = p.x - m.x;
      const dy = p.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d < 24 && sim.sees(m.x, m.y, p.x, p.y)) {
        const diff = Math.abs(BS.normAngle(Math.atan2(dy, dx) - m.facing));
        if (diff < Math.PI / 2 || d < 1.5) wake = true;
      }
    }
    if (!wake) return;
    m.state = 'chase';
    m.reaction = sim.skill.fast ? 0 : m.def.react;
    m.moveCount = 0;
    sim.snd('see', m.x, m.y, m.type);
  }

  // ---------------------------------------------------------------- choosing where to walk
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  function fieldAngle(sim, m) {
    const { w, h } = sim.L;
    const f = sim.field;
    const cx = Math.floor(m.x);
    const cy = Math.floor(m.y);
    const here = f[cy * w + cx];
    if (here < 0) return null;
    if (here === 0) return Math.atan2(sim.player.y - m.y, sim.player.x - m.x);
    let best = null;
    let bestVal = here;
    for (const [ox, oy] of NEIGHBOURS) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const v = f[ny * w + nx];
      if (v < 0 || v >= bestVal) continue;
      bestVal = v;
      best = [nx, ny];
    }
    if (!best) return null;
    return Math.atan2(best[1] + 0.5 - m.y, best[0] + 0.5 - m.x);
  }
  function newDir(sim, m, dist) {
    const p = sim.player;
    m.moveCount = sim.rnd(0, 15);
    let a;
    if (m.los && dist < 30) a = Math.atan2(p.y - m.y, p.x - m.x);
    else {
      const fa = fieldAngle(sim, m);
      a = fa === null ? Math.atan2(p.y - m.y, p.x - m.x) : fa;
      if (!m.los && m.stuck > 3) a += (sim.rand() - 0.5) * 2.4;
    }
    // a little wobble so a pack does not walk in a single file
    const r = sim.rand();
    if (r < 0.22) a += 0.7;
    else if (r < 0.44) a -= 0.7;
    m.dir = a;
  }
  function step(sim, m) {
    const def = m.def;
    const sp = (def.spd * (sim.skill.fast ? 1.35 : 1)) / TICRATE;
    const dx = Math.cos(m.dir) * sp;
    const dy = Math.sin(m.dir) * sp;
    if (sim.moveEntity(m, dx, dy)) return true;
    // a plain door in the way? open it
    const ax = m.x + Math.cos(m.dir) * (m.r + 0.3);
    const ay = m.y + Math.sin(m.dir) * (m.r + 0.3);
    const ci = sim.cellOf(ax, ay);
    if (ci >= 0 && ci < sim.L.solid.length && sim.L.solid[ci] === 2) {
      const d = sim.L.doors[sim.L.doorAt[ci] - 1];
      if (d.kind === 'plain') sim.openDoor(d);
    }
    return false;
  }

  // ---------------------------------------------------------------- attacking
  function missileChance(sim, m, dist) {
    if (!m.los || m.reaction > 0 || m.cool > 0) return false;
    let d = (dist - 1) * 64;
    if (!m.def.melee) d -= 128;
    if (m.def.boss) d -= 96;
    d = Math.min(200, Math.max(0, d));
    return sim.rnd(0, 255) >= d;
  }
  function startAttack(sim, m, kind) {
    const spec = m.def[kind];
    m.atkKind = kind;
    m.state = 'wind';
    m.timer = scaled(sim, spec.wind);
    const p = sim.player;
    m.facing = Math.atan2(p.y - m.y, p.x - m.x);
    sim.snd('wind', m.x, m.y, m.type);
  }
  function performAttack(sim, m) {
    const p = sim.player;
    const def = m.def;
    const dx = p.x - m.x;
    const dy = p.y - m.y;
    const dist = Math.hypot(dx, dy);
    const aim = Math.atan2(dy, dx);
    m.facing = aim;
    if (m.atkKind === 'melee') {
      sim.snd('melee', m.x, m.y, m.type);
      if (!p.dead && dist < def.melee.range + p.r + 0.2 && sim.sees(m.x, m.y, p.x, p.y)) {
        sim.hurtPlayer(def.melee.dmg(sim.rnd), m.x, m.y, def.name);
        sim.snd('melee-hit', p.x, p.y, m.type);
      }
      return;
    }
    const spec = def.ranged;
    m.cool = scaled(sim, 14);
    if (spec.kind === 'hit') {
      sim.snd('shoot', m.x, m.y, m.type);
      const ang = aim + (sim.rand() - sim.rand()) * spec.spread;
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const wd = sim.castWall(m.x, m.y, ux, uy, 40);
      const t = sim.rayCircle(m.x, m.y, ux, uy, p.x, p.y, p.r);
      if (!p.dead && t !== null && t < wd) sim.hurtPlayer(spec.dmg(sim.rnd), m.x, m.y, def.name);
      else if (wd < 40) sim.addFx('puff', m.x + ux * (wd - 0.04), m.y + uy * (wd - 0.04), { z: 0.5, size: 0.22, tpf: 3, frames: 3 });
      return;
    }
    if (spec.kind === 'volley') {
      sim.snd('shoot', m.x, m.y, m.type);
      for (let i = 0; i < spec.count; i++) {
        const a = aim + (i - (spec.count - 1) / 2) * 0.22;
        sim.addProjectile(spec.proj, m.x + Math.cos(a) * (m.r + 0.2), m.y + Math.sin(a) * (m.r + 0.2), a, m);
      }
      return;
    }
    sim.snd('shoot', m.x, m.y, m.type);
    sim.addProjectile(spec.proj, m.x + Math.cos(aim) * (m.r + 0.1), m.y + Math.sin(aim) * (m.r + 0.1), aim, m);
  }

  // ---------------------------------------------------------------- the chase
  function chase(sim, m) {
    const p = sim.player;
    const def = m.def;
    if (p.dead) return;
    if (m.reaction > 0) m.reaction--;
    if (m.cool > 0) m.cool--;
    const dx = p.x - m.x;
    const dy = p.y - m.y;
    const dist = Math.hypot(dx, dy);
    if ((sim.tics + m.id) % 2 === 0) m.los = sim.sees(m.x, m.y, p.x, p.y);
    if (def.melee && m.los && dist < def.melee.range + p.r + 0.2) {
      startAttack(sim, m, 'melee');
      return;
    }
    if (def.ranged && m.moveCount <= 0 && missileChance(sim, m, dist)) {
      startAttack(sim, m, 'ranged');
      return;
    }
    if (--m.moveCount < 0) newDir(sim, m, dist);
    else if (!m.los && (sim.tics + m.id) % 6 === 0) newDir(sim, m, dist);
    m.facing = m.dir;
    if (!step(sim, m)) {
      m.stuck++;
      newDir(sim, m, dist);
      if (m.stuck > 6) {
        m.dir += (sim.rand() < 0.5 ? 1 : -1) * (0.8 + sim.rand() * 1.2);
        m.stuck = 0;
      }
    } else if (m.stuck > 0) m.stuck--;
  }

  // ---------------------------------------------------------------- being hit and dying
  BS.ai.damage = function damage(sim, m, dmg, sx, sy) {
    if (m.dead) return;
    const def = m.def;
    m.hp -= dmg;
    m.alerted = true;
    if (sx != null && !def.boss) {
      const d = Math.hypot(m.x - sx, m.y - sy) || 1;
      const k = Math.min(0.2, dmg * 0.0035);
      sim.moveEntity(m, ((m.x - sx) / d) * k, ((m.y - sy) / d) * k);
    }
    if (m.hp <= 0) {
      kill(sim, m);
      return;
    }
    if (m.state === 'idle') {
      m.state = 'chase';
      m.reaction = 0;
      sim.snd('see', m.x, m.y, m.type);
    }
    if (sim.rnd(0, 255) < def.pain * (sim.skill.fast ? 0.5 : 1)) {
      m.state = 'pain';
      m.painT = sim.skill.fast ? 4 : 8;
      sim.snd('pain', m.x, m.y, m.type);
    }
  };
  function kill(sim, m) {
    const def = m.def;
    m.dead = true;
    m.state = 'dead';
    m.deathT = 0;
    m.xdeath = !def.boss && m.hp < -def.hp * 0.5;
    sim.stats.kills++;
    sim.snd(m.xdeath ? 'gib' : 'die', m.x, m.y, m.type);
    if (def.drop && !m.xdeath) sim.dropItem(def.drop, m.x, m.y);
    if (def.boss) sim.bossDead = true;
  }

  // ---------------------------------------------------------------- one tic for every monster
  BS.ai.tick = function tick(sim) {
    for (const m of sim.monsters) {
      m.px = m.x;
      m.py = m.y;
      m.age++;
      if (m.dead) {
        m.deathT++;
        continue;
      }
      switch (m.state) {
        case 'idle':
          look(sim, m);
          break;
        case 'chase':
          chase(sim, m);
          break;
        case 'pain':
          if (--m.painT <= 0) {
            m.state = 'chase';
            m.moveCount = 0;
          }
          break;
        case 'wind':
          if (--m.timer <= 0) {
            performAttack(sim, m);
            m.state = 'release';
            m.timer = scaled(sim, m.def[m.atkKind].rel);
          }
          break;
        case 'release':
          if (--m.timer <= 0) {
            m.state = 'chase';
            m.moveCount = sim.rnd(4, 14);
          }
          break;
        default:
      }
    }
  };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
