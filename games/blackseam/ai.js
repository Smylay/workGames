// Blackseam monsters: what each Hollowed creature is, and how it sleeps, wakes, chases, attacks, flinches and dies.
// They use height: Foremen hold a gallery and shoot down from it, Slaggers lob slag in an arc, Hollowed and Rockjaws jump
// down after you, and Gloamers fly over whatever is in the way.
// Like the simulation this is plain JS with no DOM. Timings are in tics (35 a second).
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});
  const TICRATE = 35;

  // hp, r (collision radius), tall (height), spd (cells per second), pain (chance out of 256 to flinch when hit), how it gets
  // about (walk: keeps off drops, drop: jumps down, fly), melee/ranged: wind = tics of wind-up, rel = tics of follow-through.
  // The blow lands between the two.
  const MON = {
    hollowed: {
      name: 'a Hollowed', hp: 30, r: 0.27, tall: 0.78, spd: 3.0, pain: 200, react: 8, how: 'drop',
      melee: { range: 0.7, wind: 10, rel: 8, dmg: (n) => 2 * n(1, 6) },
    },
    foreman: {
      name: 'a Foreman', hp: 45, r: 0.27, tall: 0.82, spd: 3.2, pain: 200, react: 8, how: 'walk', drop: 'clip',
      ranged: { kind: 'hit', wind: 14, rel: 8, dmg: (n) => 3 * n(1, 5), spread: 0.39 },
    },
    slagger: {
      name: 'a Slagger', hp: 70, r: 0.3, tall: 0.84, spd: 3.4, pain: 200, react: 8, how: 'walk',
      melee: { range: 0.75, wind: 8, rel: 8, dmg: (n) => 3 * n(1, 8) },
      ranged: { kind: 'proj', proj: 'slag', wind: 10, rel: 8 },
    },
    rockjaw: {
      name: 'a Rockjaw', hp: 130, r: 0.36, tall: 0.72, spd: 5.6, pain: 180, react: 8, how: 'drop',
      melee: { range: 0.8, wind: 8, rel: 8, dmg: (n) => 4 * n(1, 10) },
    },
    gloamer: {
      name: 'a Gloamer', hp: 220, r: 0.4, tall: 0.72, spd: 3.0, pain: 128, react: 8, how: 'fly',
      melee: { range: 0.9, wind: 10, rel: 8, dmg: (n) => 10 * n(1, 6) },
      ranged: { kind: 'proj', proj: 'gloam', wind: 12, rel: 8 },
    },
    motherlode: {
      name: 'the Mother Lode', hp: 2600, r: 0.75, tall: 2, spd: 2.2, pain: 8, react: 4, how: 'walk', boss: true,
      melee: { range: 1.35, wind: 14, rel: 10, dmg: (n) => 12 * n(1, 8) },
      ranged: { kind: 'volley', proj: 'boulder', wind: 18, rel: 12, count: 3 },
    },
  };
  BS.ai = { MON };

  const scaled = (sim, tics) => Math.max(2, Math.round(sim.skill.fast ? tics * 0.6 : tics));

  BS.ai.spawn = function spawn(sim, th) {
    const def = MON[th.type];
    if (!def) throw new Error(`unknown monster ${th.type}`);
    const m = {
      isMonster: true, id: (sim.monsterCount = (sim.monsterCount || 0) + 1), type: th.type, def, x: th.x, y: th.y, z: 0, px: th.x, py: th.y, pz: 0, r: def.r, tall: def.tall, hp: def.hp,
      vz: 0, kx: 0, ky: 0, ground: true, wantZ: 0, // kx, ky: being thrown by a blast
      state: 'idle', timer: 0, painT: 0, age: sim.rnd(0, 30), facing: sim.rnd(0, 7) * (Math.PI / 4), dir: 0, moveCount: 0,
      reaction: def.react, alerted: false, dead: false, deathT: 0, xdeath: false, los: false, atkKind: '', stuck: 0, cool: 0,
      hit: null, // the last thing that hurt it: which way its pieces fly
    };
    const floor = th.z === undefined ? sim.floorAt(th.x, th.y, sim.player.z + 0.3) : th.z;
    m.z = m.pz = m.wantZ = floor + (def.how === 'fly' ? 0.3 : 0);
    return m;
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
      if (d < 24 && sim.canSee(m, p)) {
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
  /** Heading for the next cell on the way to the player, or null if this creature cannot get there. */
  function wayAngle(sim, m) {
    const n = sim.stepTowards(m, m.def.how);
    if (!n) return null;
    if (m.def.how === 'fly') m.wantZ = Math.min(n.hi - m.tall - 0.06, Math.max(n.lo + 0.12, sim.player.z + 0.15));
    return Math.atan2(n.y - m.y, n.x - m.x);
  }
  function newDir(sim, m, dist) {
    const p = sim.player;
    m.moveCount = sim.rnd(0, 15);
    let a;
    // straight at the player if there is nothing in between and nothing to climb; otherwise by the map
    const dz = p.z - m.z;
    const plain = m.def.how === 'fly' ? dist < 3 : Math.abs(dz) < 0.35 || (m.def.how === 'drop' && dz < 0);
    if (m.los && dist < 30 && plain) {
      a = Math.atan2(p.y - m.y, p.x - m.x);
      m.wantZ = p.z + 0.15;
    } else {
      const fa = wayAngle(sim, m);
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
    if (sim.moveEntity(m, dx, dy, def.how === 'fly' ? 0.12 : 0.3, def.how === 'walk' ? 0.4 : 99)) return true;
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
  /** Close enough to hit, sideways and up or down? */
  const inReach = (m, p, dist) => dist < m.def.melee.range + p.r + 0.2 && p.z < m.z + m.tall + 0.35 && p.z + p.tall > m.z - 0.35;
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
    const hand = m.z + m.tall * 0.7; // where its shots leave from
    m.facing = aim;
    if (m.atkKind === 'melee') {
      sim.snd('melee', m.x, m.y, m.type);
      if (!p.dead && inReach(m, p, dist) && sim.canSee(m, p)) {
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
      const pitch = Math.atan2(p.z + p.tall * 0.6 - hand, dist) + (sim.rand() - sim.rand()) * 0.05;
      const ux = Math.cos(ang) * Math.cos(pitch);
      const uy = Math.sin(ang) * Math.cos(pitch);
      const uz = Math.sin(pitch);
      const wd = sim.cast(m.x, m.y, hand, ux, uy, uz, 40);
      const wall = sim.ray.cell >= 0 ? { nx: sim.ray.nx, ny: sim.ray.ny, nz: sim.ray.nz } : null;
      const t = sim.rayBody(m.x, m.y, hand, ux, uy, uz, p);
      if (!p.dead && t !== null && t < wd) sim.hurtPlayer(spec.dmg(sim.rnd), m.x, m.y, def.name);
      else if (wall) {
        sim.fx('chip', m.x + ux * wd, m.y + uy * wd, hand + uz * wd, wall);
        sim.fx('mark', m.x + ux * wd, m.y + uy * wd, hand + uz * wd, { ...wall, size: 0.1, what: 'hole' });
      }
      sim.fx('flash', m.x + Math.cos(aim) * 0.45, m.y + Math.sin(aim) * 0.45, hand - 0.05, { what: 'gun' });
      return;
    }
    // aim at the chest, and lead nothing: a moving player should be able to dodge
    const tz = p.z + p.tall * 0.55;
    sim.snd('shoot', m.x, m.y, m.type);
    const count = spec.kind === 'volley' ? spec.count : 1;
    for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) / 2) * 0.22;
      const a = aim + off;
      const out = Math.max(0, sim.cast(m.x, m.y, hand, Math.cos(a), Math.sin(a), 0, m.r + 0.1) - 0.05);
      sim.throwAt(spec.proj, m.x + Math.cos(a) * out, m.y + Math.sin(a) * out, hand, p.x, p.y, tz, m, off);
    }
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
    if ((sim.tics + m.id) % 2 === 0) m.los = sim.canSee(m, p);
    if (def.melee && m.los && inReach(m, p, dist)) {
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
  BS.ai.damage = function damage(sim, m, dmg, sx, sy, sz, blast) {
    if (m.dead) return;
    const def = m.def;
    m.hp -= dmg;
    m.alerted = true;
    m.hit = { x: sx, y: sy, z: sz, dmg, blast: !!blast };
    if (sx != null && !def.boss && !blast) {
      const d = Math.hypot(m.x - sx, m.y - sy) || 1;
      const k = Math.min(0.2, dmg * 0.0035);
      sim.moveEntity(m, ((m.x - sx) / d) * k, ((m.y - sy) / d) * k, 0.3, def.how === 'walk' ? 0.4 : 99);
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
    m.xdeath = !def.boss && (m.hp < -def.hp * 0.5 || (m.hit && m.hit.blast));
    sim.stats.kills++;
    sim.snd(m.xdeath ? 'gib' : 'die', m.x, m.y, m.type);
    sim.fx('die', m.x, m.y, m.z, { id: m.id, type: m.type });
    if (def.drop) sim.dropItem(def.drop, m.x, m.y, m.z + 0.1);
    if (def.boss) sim.bossDead = true;
  }

  // ---------------------------------------------------------------- weight: falling, hovering, being thrown by a blast
  const GRAVITY = BS.MOVE.gravity / TICRATE / TICRATE;
  function body(sim, m) {
    if (m.kx || m.ky) {
      if (!sim.moveEntity(m, m.kx, m.ky)) m.kx = m.ky = 0;
      const k = m.ground ? 0.75 : 0.97;
      m.kx = Math.abs(m.kx) < 0.004 ? 0 : m.kx * k;
      m.ky = Math.abs(m.ky) < 0.004 ? 0 : m.ky * k;
    }
    if (m.def.how !== 'fly') {
      sim.fall(m, GRAVITY);
      return;
    }
    // a flyer drifts towards the height it wants, bobbing, and never through the floor or the roof
    const want = m.wantZ + Math.sin(m.age * 0.09) * 0.05;
    const dz = Math.max(-0.045, Math.min(0.045, want - m.z)) + m.vz;
    m.vz *= 0.85;
    if (sim.fit(m.x, m.y, m.z + dz, m.r, m.tall, 0.12)) m.z = Math.max(m.z + dz, sim.floorAt(m.x, m.y, m.z + dz) + 0.04);
    else m.vz = 0;
  }

  // ---------------------------------------------------------------- one tic for every monster
  BS.ai.tick = function tick(sim) {
    for (const m of sim.monsters) {
      m.px = m.x;
      m.py = m.y;
      m.pz = m.z;
      m.age++;
      if (m.dead) {
        m.deathT++;
        continue;
      }
      body(sim, m);
      if (!m.ground && m.def.how !== 'fly' && (m.kx || m.ky)) continue; // off its feet: it can only fly through the air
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
