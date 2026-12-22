// Last Light: the rules of the game. No DOM and no drawing, so the tests can play whole runs in Node.
//   const S = LastLightSim.create({ kind: 'planet', seed: 7, weather: 'snow' });
//   S.step(dt, { x, z, dash })   x, z: which way to walk, in map directions, length up to 1
// The view reads S.foes, S.shots, S.zones, S.fx and so on; S.events holds what just happened (sounds, banners).
(function (G) {
  'use strict';
  const inNode = typeof window === 'undefined';
  const D = inNode ? require('./data.js') : G.LastLightData;
  const { World } = inNode ? require('./world.js') : G.LastLightWorld;
  const { PLAYER, WORLDS, FOES, WEAPONS, FUSIONS, PASSIVES, xpNeeded } = D;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const TAU = Math.PI * 2;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  /** Distance from a point to a line segment, and how far along the segment the nearest point is (0 to 1). */
  function toSegment(px, pz, x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const k = clamp(((px - x0) * dx + (pz - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return { d: Math.hypot(px - x0 - dx * k, pz - z0 - dz * k), k };
  }

  function create({ kind = 'planet', seed = 1, weather = null, carry = null, tier = 0 } = {}) {
    const W = WORLDS[kind];
    const world = World(kind, seed);
    const { U, N } = world;
    const M = N * U; // one map piece, in metres
    let rs = (Math.imul(seed, 2654435761) ^ 0x5bd1e995) >>> 0 || 1;
    const R = () => {
      rs = (rs + 0x6d2b79f5) | 0;
      let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rand = (a, b) => a + R() * (b - a);
    const pick = (list) => list[Math.floor(R() * list.length)];

    const wx = kind === 'planet' ? weather : null;
    const [sx, sz] = world.start();
    const player = {
      x: (sx + 0.5) * U,
      z: (sz + 0.5) * U,
      vx: 0,
      vz: 0,
      face: 0.8,
      hp: PLAYER.hp,
      max: PLAYER.hp,
      power: 100,
      grace: 1,
      hurt: 0,
      dashT: 0,
      dashCd: 0,
      dashX: 0,
      dashZ: 1,
      slow: 0,
      sinceDash: 9,
      walk: 0,
    };
    const S = {
      kind,
      seed,
      weather: wx,
      tier,
      world,
      player,
      state: 'play',
      time: 0,
      kills: 0,
      level: 1,
      xp: 0,
      heat: 0,
      foes: [],
      shots: [],
      bolts: [],
      gems: [],
      drops: [],
      zones: [],
      warns: [],
      sweeps: [],
      fx: [],
      nums: [],
      events: [],
      weapons: {},
      passives: {},
      dealt: {},
      choices: null,
      rerolls: PLAYER.rerolls,
      crates: 0,
      pending: 0,
      goal: null,
      used: new Set(),
      trail: new Map(),
      wakes: 0,
      hunted: 0,
      boss: null,
      arena: null,
      beam: null,
      acid: 0,
      wind: null,
      changed: [],
    };
    const { foes } = S;
    const say = (k, data) => S.events.push({ k, ...data });
    const fx = (k, o) => {
      if (S.fx.length < 160) S.fx.push({ k, t: 0, ...o });
    };

    // ================================================================ upgrades in effect
    const pas = (id) => S.passives[id] || 0;
    const area = () => 1 + 0.1 * pas('reach');
    const speedOf = () => PLAYER.speed * (1 + 0.06 * pas('boots')) * (wx === 'snow' ? 0.94 : 1) * (player.slow > 0 ? 0.55 : 1);
    /** How far the lamp reaches, which is also how far weapons can aim. It fades below 35% power. */
    S.lampRange = () =>
      PLAYER.lamp.range * (0.5 + 0.5 * Math.min(1, player.power / 35)) * (1 + 0.05 * pas('cell')) * (wx === 'fog' ? 0.75 : wx === 'clear' ? 1.25 : 1);
    const maxHp = () => PLAYER.hp + 20 * pas('hull');

    // ================================================================ ground
    const at = (x, z) => world.code(Math.floor(x / U), Math.floor(z / U));
    const wall = (x, z) => at(x, z) === 1;
    /** Can something of size r stand here? fly 1: over props and gaps, 2: anywhere. big: tramples props. */
    function fits(x, z, r, fly, big) {
      if (fly === 2) return true;
      for (let i = 0; i < 4; i++) {
        const c = at(x + (i & 1 ? r : -r), z + (i & 2 ? r : -r));
        if (c === 1 || (c === 2 && !fly && !big) || (c === 3 && !fly)) return false;
      }
      return true;
    }
    S.fits = fits;
    /** How far a line gets from (x, z) along (dx, dz) before it meets a wall. */
    function reach(x, z, dx, dz, max) {
      for (let d = 0.4; d < max; d += 0.4) if (wall(x + dx * d, z + dz * d)) return d;
      return max;
    }
    function sight(x0, z0, x1, z1) {
      const d = Math.hypot(x1 - x0, z1 - z0);
      return d < 0.8 || reach(x0, z0, (x1 - x0) / d, (z1 - z0) / d, d) >= d;
    }

    // One flood fill from the player tells every creature which way to walk round walls. Big ones get their own,
    // which only uses gaps they fit through, so they never queue at the mouth of a duct.
    const G0 = 72;
    const flow = new Int16Array(G0 * G0);
    const wide = new Int16Array(G0 * G0);
    let ox = 0;
    let oz = 0;
    let cells = [];
    let flowKey = '';
    const roomy = (a, b) => {
      for (let j = -1; j < 2; j++)
        for (let i = -1; i < 2; i++) {
          const c = world.code(a + i, b + j);
          if (c === 1 || c === 3) return false;
        }
      return true;
    };
    function flood() {
      const cx = Math.floor(player.x / U);
      const cz = Math.floor(player.z / U);
      const key = `${cx},${cz}`;
      if (key === flowKey) return;
      flowKey = key;
      ox = cx - G0 / 2;
      oz = cz - G0 / 2;
      for (const field of [flow, wide]) {
        field.fill(-1);
        const list = [(G0 / 2) * G0 + G0 / 2];
        field[list[0]] = 0;
        for (let h = 0; h < list.length; h++) {
          const c = list[h];
          const x = c % G0;
          const y = (c / G0) | 0;
          for (let d = 0; d < 4; d++) {
            const a = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
            const b = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
            if (a < 0 || b < 0 || a >= G0 || b >= G0) continue;
            const o = b * G0 + a;
            if (field[o] >= 0) continue;
            const ok = field === flow ? world.code(ox + a, oz + b) === 0 : field[c] < 3 ? world.code(ox + a, oz + b) !== 1 : roomy(ox + a, oz + b);
            if (!ok) continue;
            field[o] = field[c] + 1;
            list.push(o);
          }
        }
        if (field === flow) cells = list;
      }
    }
    const gridOf = (x, z) => {
      const a = Math.floor(x / U) - ox;
      const b = Math.floor(z / U) - oz;
      return a < 0 || b < 0 || a >= G0 || b >= G0 ? -1 : b * G0 + a;
    };
    /** Steps to the player on foot, or -1 if there is no way. */
    const stepsTo = (f) => {
      const c = gridOf(f.x, f.z);
      return c < 0 ? -1 : (f.t.big ? wide : flow)[c];
    };
    function downhill(f) {
      const field = f.t.big ? wide : flow;
      const c = gridOf(f.x, f.z);
      if (c < 0 || field[c] < 0) return null;
      const x = c % G0;
      const y = (c / G0) | 0;
      let best = field[c];
      let bx = 0;
      let by = 0;
      for (let j = -1; j < 2; j++) {
        for (let i = -1; i < 2; i++) {
          const a = x + i;
          const b = y + j;
          if ((!i && !j) || a < 0 || b < 0 || a >= G0 || b >= G0) continue;
          const v = field[b * G0 + a];
          if (v < 0 || v >= best || (i && j && (field[y * G0 + a] < 0 || field[b * G0 + x] < 0))) continue;
          best = v;
          bx = i;
          by = j;
        }
      }
      if (!bx && !by) return null;
      const tx = (ox + x + bx + 0.5) * U - f.x;
      const tz = (oz + y + by + 0.5) * U - f.z;
      const l = Math.hypot(tx, tz) || 1;
      return [tx / l, tz / l];
    }
    /** A random reachable spot lo to hi metres away. ahead: an angle to prefer, spread: how strictly. */
    function spotNear(lo, hi, r, big, { ahead = null, spread = 1.3, hidden = false } = {}) {
      flood();
      for (let k = 0; k < 40; k++) {
        const c = cells[Math.floor(R() * cells.length)];
        const x = (ox + (c % G0) + 0.5) * U;
        const z = (oz + ((c / G0) | 0) + 0.5) * U;
        const d = Math.hypot(x - player.x, z - player.z);
        if (d < lo || d > hi) continue;
        if (ahead != null && k < 30 && Math.abs(wrap(Math.atan2(z - player.z, x - player.x) - ahead)) > spread) continue;
        if (hidden && d < 17 && k < 34 && sight(x, z, player.x, player.z)) continue;
        if (big && wide[c] < 0) continue;
        if (fits(x, z, r, 0, big)) return { x, z };
      }
      return null;
    }

    // ================================================================ creatures
    let ids = 0;
    function spawn(kind, x, z, { elite = false, rise = 0.5, hp } = {}) {
      const t = FOES[kind];
      const tough = (t.boss ? 1 + tier * 0.4 : W.tough * (1 + S.heat * 0.3)) * (elite ? 7 : 1);
      const f = {
        id: ++ids,
        kind,
        t,
        x,
        z,
        y: 0,
        ry: R() * TAU,
        r: t.r * (elite ? 1.3 : 1),
        hp: hp || t.hp * tough,
        scale: elite ? 1.35 : 1,
        elite,
        rise,
        chill: 0,
        stun: 0,
        frozen: 0,
        bleed: 0,
        flash: 0,
        kx: 0,
        kz: 0,
        px: 0,
        pz: 0,
        seen: false,
        look: R() * 0.25,
        touch: 0,
        cd: rand(1.2, 3),
        st: '',
        t0: 0,
        phase: R() * 6,
        side: R() < 0.5 ? -1 : 1,
        lost: 0,
        under: false,
        calm: t.ai === 'graze',
        tick: 0,
      };
      f.max = f.hp;
      foes.push(f);
      return f;
    }
    S.spawn = spawn;
    const speedUp = () => 1 + Math.min(0.25, S.heat * 0.012);

    function choose(mix) {
      let total = 0;
      const live = [];
      for (const [k, from, w] of mix) {
        let weight = S.heat >= from ? w * Math.min(1, 0.35 + (S.heat - from) * 0.4) : 0;
        if (k === 'watcher') weight = S.goal ? S.goal.n * 0.5 : 0;
        if (k === mix[0][0]) weight *= Math.max(0.45, 1 - S.heat * 0.05); // fewer small fry later on
        if (weight > 0) live.push([k, weight]);
        total += weight;
      }
      let r = R() * total;
      for (const [k, w] of live) if ((r -= w) <= 0) return k;
      return live[0][0];
    }
    const count = (k) => foes.reduce((n, f) => n + (f.kind === k ? 1 : 0), 0);
    const CAPS = { maw: 7, strider: 5, worm: 3, ram: 5, ray: 12, spider: 8, golem: 5, watcher: 3, sentry: 6, loader: 3, warden: 16 };

    let owed = 0;
    let nextElite = 80;
    let nextRush = 50;
    function director(dt) {
      const h = S.heat;
      const busy = S.goal && S.goal.on ? 1.45 : 1;
      const boss = S.boss ? 0.45 : 1;
      const target = Math.min(190, W.crowd * (10 + h * 10 + h * h * 0.8) * (S.goal && S.goal.on ? 1.2 : 1) * (wx === 'clear' ? 1.12 : 1) * boss);
      if (foes.length < target) owed += W.crowd * (1.1 + h * 1.5) * busy * boss * dt;
      while (owed >= 1) {
        owed -= 1;
        let k = choose(W.mix);
        if (CAPS[k] && count(k) >= CAPS[k]) k = W.mix[0][0];
        const t = FOES[k];
        const p = spotNear(k === 'welder' ? 11 : 17, 31, t.r, t.big, { hidden: true });
        if (p) spawn(k, p.x, p.z);
      }
      if (S.time >= nextRush && !S.boss) {
        nextRush += rand(34, 50);
        const ahead = R() * TAU;
        const k = pick(W.pack);
        for (let i = 0; i < Math.round((6 + h * 1.6) * W.crowd); i++) {
          const p = spotNear(17, 30, 0.6, false, { ahead, spread: 0.7, hidden: true });
          if (p) spawn(k, p.x, p.z);
        }
      }
      if (S.time >= nextElite && !S.boss) {
        nextElite += 70;
        const k = choose(W.mix.filter(([id]) => !/maw|strider|worm|ray|watcher/.test(id)));
        const t = FOES[k];
        const p = spotNear(18, 32, t.r * 1.3, t.big, { hidden: true });
        if (p) {
          spawn(k, p.x, p.z, { elite: true });
          say('elite');
        }
      }
    }

    // Walking back over old ground wakes it. This is what stops you circling for ever.
    let here = '';
    let nextWake = 0;
    // Stay in one place too long, on your feet or going round it, and you are hunted: more and more comes, and it is
    // worth next to nothing. New ground, a landmark's ring or the boss lets you off.
    let stayed = 0;
    function lingering(dt) {
      const L = PLAYER.linger;
      stayed = (S.goal && S.goal.on) || S.boss || S.bossIn ? Math.max(0, stayed - dt * 4) : stayed + dt;
      const was = S.hunted;
      S.hunted = Math.max(0, (stayed - L.free * (W.patience || 1)) / L.per);
      if (S.hunted && !was) say('hunted');
    }
    function waking() {
      const key = `${Math.floor(player.x / M)},${Math.floor(player.z / M)}`;
      if (key === here) return;
      const left = S.trail.get(key);
      if (left === undefined) stayed = Math.max(0, stayed - PLAYER.linger.step);
      const g = S.goal;
      const home = g && Math.hypot(g.x - player.x, g.z - player.z) < 16;
      if (left !== undefined && S.time - left > W.wake.after && S.time > nextWake && !home && !S.boss) {
        nextWake = S.time + 3;
        S.wakes += 1;
        const ahead = Math.atan2(player.vz, player.vx);
        const n = Math.round(W.wake.pack * (1 + S.heat * 0.1));
        for (let i = 0; i < n; i++) {
          const k = pick(W.pack);
          const p = spotNear(5.5, 10, 0.6, false, { ahead, spread: 1.2 });
          if (p) {
            spawn(k, p.x, p.z, { rise: 0.75 });
            fx('burst', { x: p.x, z: p.z, r: 1.3, life: 0.6 });
          }
        }
        say('wake');
      }
      if (here) S.trail.set(here, S.time);
      if (S.trail.size > 600) S.trail.delete(S.trail.keys().next().value);
      here = key;
    }

    // ---------------------------------------------------------------- hurting things
    function hurt(f, amount, src, { knock = 0, x = player.x, z = player.z, shot = false, quiet = false } = {}) {
      if (f.dead || f.under || amount <= 0) return 0;
      let d = amount * (1 + 0.1 * pas('power')) * (f.chill > 0 || f.frozen > 0 ? 1.25 : 1);
      if (f.t.shield && shot && f.stun <= 0 && f.frozen <= 0 && Math.abs(wrap(Math.atan2(x - f.x, z - f.z) - f.ry)) < 1) {
        d *= 0.15;
        fx('spark', { x: f.x + Math.sin(f.ry) * 0.8, z: f.z + Math.cos(f.ry) * 0.8, life: 0.15, m: 'white' });
      }
      if (f.t.armour) d = Math.max(d * 0.35, d - f.t.armour);
      f.hp -= d;
      f.calm = false;
      if (!f.t.boss || S.time > (f.flashAt || 0)) {
        f.flash = 0.07;
        f.flashAt = S.time + 0.45;
      } // a boss under steady fire shouldn't glow the whole time
      S.dealt[src] = (S.dealt[src] || 0) + Math.min(d, f.hp + d);
      if (knock && !f.t.boss && !f.elite && f.t.speed) {
        const a = Math.atan2(f.z - z, f.x - x);
        const k = f.t.big ? knock * 0.25 : knock;
        f.kx += Math.cos(a) * k;
        f.kz += Math.sin(a) * k;
      }
      if (!quiet && S.nums.length < 26 && d >= 4) S.nums.push({ x: f.x + rand(-0.4, 0.4), z: f.z, y: f.t.r * 2, v: Math.round(d), t: 0 });
      if (f.hp <= 0) kill(f, src);
      return d;
    }
    const luck = {};
    const LUCK = [
      ['kit', 0.02, 13],
      ['cell', wx === 'ash' ? 0.035 : 0.016, wx === 'ash' ? 9 : 18],
      ['magnet', 0.004, 45],
    ];
    function kill(f, src) {
      if (f.dead) return;
      f.dead = true;
      S.kills += 1;
      fx('pop', { x: f.x, z: f.z, r: f.r, kind: f.kind, life: 0.32 });
      if (f.t.boss) return bossDown(f);
      drop(f.x, f.z, f.t.xp * (f.elite ? 5 : 1) * (S.hunted ? PLAYER.linger.worth : 1));
      if (f.elite) S.drops.push({ k: 'crate', x: f.x, z: f.z, t: 0 });
      else if (!S.hunted) {
        // Each kind of drop has a chance per kill and a shortest gap, so a massacre doesn't rain health.
        for (const [k, chance, gap] of LUCK) {
          if (S.time < (luck[k] || 0) || R() > chance) continue;
          luck[k] = S.time + gap;
          S.drops.push({ k, x: f.x, z: f.z, t: 0 });
          break;
        }
      }
      const g = S.goal;
      if (g && g.on && Math.hypot(f.x - g.x, f.z - g.z) < g.r + 3) g.charge += 0.3 * Math.pow(f.t.xp, 0.7);
      if (f.kind === 'spider') for (let i = 0; i < 4; i++) spawn('hatchling', f.x + rand(-0.8, 0.8), f.z + rand(-0.8, 0.8), { rise: 0.2 });
      if (f.kind === 'golem') for (let i = 0; i < 3; i++) spawnIfFits('shard', f.x + rand(-1, 1), f.z + rand(-1, 1));
      if (src === 'seekers' && S.weapons.seekers && S.weapons.seekers.path === 'a' && S.shots.length < 70)
        seeker(f.x, f.z, WEAPONS.seekers.dmg[S.weapons.seekers.level - 1], 'seekers');
      if (wx === 'spores') {
        fx('boom', { x: f.x, z: f.z, r: 2, life: 0.25, m: 'acc' });
        for (const o of foes) if (!o.dead && !o.t.boss && (o.x - f.x) ** 2 + (o.z - f.z) ** 2 < 4.4) hurt(o, 7 + S.heat * 2.2, 'spores', { quiet: true });
      }
      say('kill', { big: f.t.xp > 4 });
    }
    function spawnIfFits(k, x, z) {
      const t = FOES[k];
      const ok = fits(x, z, t.r, t.fly, t.big);
      return spawn(k, ok ? x : player.x + rand(8, 12), ok ? z : player.z, { rise: 0.2 });
    }
    function drop(x, z, v) {
      if (S.gems.length > 260) {
        const g = pick(S.gems);
        g.v += v;
        return;
      }
      S.gems.push({ x: x + rand(-0.3, 0.3), z: z + rand(-0.3, 0.3), v, pull: 0 });
    }

    function hurtPlayer(amount, from = null) {
      const p = player;
      if (p.grace > 0 || S.state !== 'play') return false;
      const w = S.weapons.deflector;
      if (w && w.cd <= 0) {
        const L = w.level - 1;
        const d = WEAPONS.deflector;
        w.cd = d.cd[L] * Math.pow(0.93, pas('cycle'));
        p.grace = 0.45;
        blast(p.x, p.z, d.r[L] * area(), d.dmg[L], 'deflector', 9, 'white');
        if (w.path === 'b') S.zones.push({ k: 'decoy', x: p.x, z: p.z, r: 1, t: 0, life: 2.6 });
        say('ward');
        return false;
      }
      const taken = Math.max(1, amount * (1 + S.heat * 0.03) - pas('armour'));
      p.hp -= taken;
      p.hurt = 0.3;
      p.grace = PLAYER.grace;
      say('hurt', { v: taken, from });
      if (p.hp <= 0) die();
      return true;
    }
    function die() {
      player.hp = 0;
      S.state = 'dead';
      say('dead');
    }
    /** Hurt everything in a circle, with the flash that goes with it. */
    function blast(x, z, r, dmg, src, knock = 6, m = 'hot', life = 0.3) {
      fx('boom', { x, z, r, life, m });
      let n = 0;
      for (const f of foes)
        if (!f.dead && !f.under && (f.x - x) ** 2 + (f.z - z) ** 2 < (r + f.r) ** 2) {
          hurt(f, dmg, src, { knock, x, z });
          n++;
        }
      return n;
    }

    // ---------------------------------------------------------------- how each kind moves
    /** Walk (or fly) along a direction, pushed about by neighbours, knocks, fences and holes in the hull. */
    function go(f, dx, dz, speed, dt, turn = 7) {
      const v = speed * (f.chill > 0 ? 0.5 : 1) * speedUp();
      let mx = dx * v + f.kx + f.px;
      let mz = dz * v + f.kz + f.pz;
      const fade = Math.pow(0.01, dt);
      f.kx *= fade;
      f.kz *= fade;
      if (S.wind && f.t.fly) {
        mx += S.wind.x * 0.6;
        mz += S.wind.z * 0.6;
      }
      const x0 = f.x;
      const z0 = f.z;
      const { fly, big } = f.t;
      const r = f.t.r * 0.82;
      if (fits(f.x + mx * dt, f.z, r, fly, big)) f.x += mx * dt;
      if (fits(f.x, f.z + mz * dt, r, fly, big)) f.z += mz * dt;
      if (fly !== 2 && !f.t.boss) {
        for (const q of S.zones) {
          if (q.k !== 'fence' && q.k !== 'ice') continue;
          const s0 = (x0 - q.x) * q.nx + (z0 - q.z) * q.nz;
          const s1 = (f.x - q.x) * q.nx + (f.z - q.z) * q.nz;
          const along = Math.abs((f.x - q.x) * q.nz - (f.z - q.z) * q.nx);
          const gap = f.r * 0.6 + 0.25;
          if (along > q.half + 0.3 || Math.abs(s0) > 3 || (Math.sign(s0) === Math.sign(s1) && Math.abs(s1) > gap)) continue;
          const side = Math.sign(s0) || 1;
          const nx = f.x + q.nx * (side * gap - s1);
          const nz = f.z + q.nz * (side * gap - s1);
          if (fits(nx, nz, r, fly, big)) {
            f.x = nx;
            f.z = nz;
          } else {
            f.x = x0;
            f.z = z0;
          }
          f.pressed = q;
        }
      }
      if (dx || dz) {
        const want = Math.atan2(dx, dz);
        f.ry += wrap(want - f.ry) * Math.min(1, dt * turn);
      }
      f.phase += (Math.hypot(f.x - x0, f.z - z0) * 2.6) / Math.sqrt(f.t.r + 0.3);
    }
    /** The way to whatever this creature is after: straight if it can see you, else round the walls. */
    function toward(f) {
      const q = S.decoy && Math.hypot(S.decoy.x - f.x, S.decoy.z - f.z) < 13 ? S.decoy : player;
      const dx = q.x - f.x;
      const dz = q.z - f.z;
      const d = Math.hypot(dx, dz) || 1;
      if (q === player && !f.seen && f.t.fly !== 2) return downhill(f) || [dx / d, dz / d];
      return [dx / d, dz / d];
    }
    const lead = (f, time) => ({ x: player.x + player.vx * time, z: player.z + player.vz * time });
    const warn = (o) => {
      S.warns.push({ t: 0, ...o });
      return o;
    };
    function shootAt(f, k, speed, dmg, spread = 0, angle = null) {
      const a = (angle == null ? Math.atan2(player.x - f.x, player.z - f.z) : angle) + spread;
      S.bolts.push({ k, x: f.x + Math.sin(a) * f.r, z: f.z + Math.cos(a) * f.r, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, r: 0.28, dmg, life: 3 });
    }
    const inLine = (x, z, a, len, w) => {
      const dx = player.x - x;
      const dz = player.z - z;
      const u = dx * Math.sin(a) + dz * Math.cos(a);
      return u > 0 && u < len && Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) < w + PLAYER.r;
    };
    /** Hold a distance from you while you are in view; otherwise come looking. */
    function hold(f, d, near, far, speed, dt) {
      const [dx, dz] = toward(f);
      if (!f.seen || d > far) go(f, dx, dz, speed, dt);
      else if (d < near) go(f, -dx, -dz, speed, dt, 0);
      else go(f, -dz * f.side * 0.5, dx * f.side * 0.5, speed * 0.6, dt, 0);
      if (f.seen) f.ry += wrap(Math.atan2(player.x - f.x, player.z - f.z) - f.ry) * Math.min(1, dt * 6);
    }

    const AI = {
      chase(f, dt, d) {
        const [dx, dz] = toward(f);
        go(f, dx, dz, f.t.speed, dt);
      },
      // Runners head for where you are going, from the side, then lunge and peel away.
      pack(f, dt, d) {
        f.t0 -= dt;
        if (f.st === 'lunge') {
          go(f, f.ax, f.az, f.t.speed * 1.45, dt, 12);
          if (f.t0 <= 0) {
            f.st = 'peel';
            f.t0 = rand(0.7, 1.3);
          }
        } else if (f.st === 'peel') {
          const dx = (player.x - f.x) / d;
          const dz = (player.z - f.z) / d;
          go(f, -dz * f.side - dx * 0.35, dx * f.side - dz * 0.35, f.t.speed * 0.9, dt);
          if (f.t0 <= 0) f.st = '';
        } else if (f.seen && d < 4.2) {
          f.st = 'lunge';
          f.t0 = 0.55;
          f.ax = (player.x - f.x) / d;
          f.az = (player.z - f.z) / d;
        } else if (f.seen && !S.decoy) {
          const p = lead(f, 0.8);
          const dx = (player.x - f.x) / d;
          const dz = (player.z - f.z) / d;
          const off = Math.min(6, d * 0.4) * f.side;
          const tx = p.x - dz * off - f.x;
          const tz = p.z + dx * off - f.z;
          const l = Math.hypot(tx, tz) || 1;
          go(f, tx / l, tz / l, f.t.speed, dt);
        } else AI.chase(f, dt, d);
      },
      swoop(f, dt, d) {
        f.t0 -= dt;
        const dx = (player.x - f.x) / d;
        const dz = (player.z - f.z) / d;
        if (f.st === 'dive') {
          go(f, f.ax, f.az, 11, dt, 9);
          if (f.t0 <= 0) {
            f.st = '';
            f.t0 = rand(2.6, 4.4);
          }
        } else if (f.t0 <= 0 && d < 13) {
          f.st = 'dive';
          f.t0 = 1.5;
          f.ax = dx;
          f.az = dz;
        } else {
          const pull = d > 10 ? 1 : d < 7 ? -0.6 : 0.1;
          go(f, dx * pull - dz * f.side * 0.8, dz * pull + dx * f.side * 0.8, f.t.speed, dt, 3);
        }
      },
      plant(f, dt, d) {
        f.ry += wrap(Math.atan2(player.x - f.x, player.z - f.z) - f.ry) * Math.min(1, dt * 3);
        f.cd -= dt;
        if (!f.seen || f.cd > 0) return;
        if (d < 3.2) {
          f.cd = 1.5;
          warn({ k: 'circle', x: f.x, z: f.z, r: 2.9, life: 0.55, f, then: () => Math.hypot(player.x - f.x, player.z - f.z) < 3.1 && hurtPlayer(f.t.dmg, f) });
        } else if (d < 17) {
          f.cd = rand(2.2, 3);
          shootAt(f, 'seed', 9, f.t.dmg * 0.6);
        }
      },
      graze(f, dt, d) {
        f.t0 -= dt;
        if (f.calm) {
          if (f.t0 <= 0) {
            f.t0 = rand(2, 5);
            f.ax = Math.sin(f.phase * 9);
            f.az = Math.cos(f.phase * 9);
          }
          go(f, f.ax, f.az, f.t.speed * 0.5, dt, 1.5);
        } else {
          const [dx, dz] = toward(f);
          go(f, dx, dz, f.t.speed * 1.55, dt);
        }
      },
      burrow(f, dt, d) {
        f.t0 -= dt;
        if (f.st === 'up') {
          if (f.t0 <= 0) {
            f.st = '';
            f.under = true;
            f.cd = rand(1.4, 2.6);
          }
        } else if (f.st !== 'aim') {
          f.under = true;
          f.cd -= dt;
          const p = lead(f, 0.5);
          const l = Math.hypot(p.x - f.x, p.z - f.z) || 1;
          if (l > 1) go(f, (p.x - f.x) / l, (p.z - f.z) / l, f.t.speed, dt);
          if ((f.tick -= dt) <= 0) {
            f.tick = 0.16;
            fx('dust', { x: f.x, z: f.z, r: 0.9, life: 0.7 });
          }
          if (l < 3.5 && f.cd <= 0) {
            const q = lead(f, 0.55);
            f.st = 'aim';
            f.x = q.x;
            f.z = q.z;
            warn({
              k: 'circle',
              x: q.x,
              z: q.z,
              r: 2.1,
              life: 0.95,
              then: () => {
                if (f.dead) return;
                f.st = 'up';
                f.under = false;
                f.t0 = 2.4;
                f.ry = Math.atan2(player.x - f.x, player.z - f.z);
                fx('burst', { x: f.x, z: f.z, r: 2.4, life: 0.5 });
                if (Math.hypot(player.x - f.x, player.z - f.z) < 2.3) hurtPlayer(f.t.dmg, f);
              },
            });
          }
        }
      },
      charge(f, dt, d) {
        f.t0 -= dt;
        f.cd -= dt;
        if (f.st === 'wind') {
          f.ry += wrap(f.aim - f.ry) * Math.min(1, dt * 10);
          if (f.t0 <= 0) {
            f.st = 'rush';
            f.t0 = 1.25;
          }
        } else if (f.st === 'rush') {
          const x0 = f.x;
          const z0 = f.z;
          go(f, Math.sin(f.aim), Math.cos(f.aim), f.t.rush, dt, 20);
          const moved = Math.hypot(f.x - x0, f.z - z0);
          if (f.t0 <= 0 || moved < f.t.rush * dt * 0.4) {
            f.st = '';
            f.cd = rand(3, 4.5);
            if (f.t0 > 0) {
              f.stun = 1.5;
              fx('burst', { x: f.x + Math.sin(f.aim) * f.r, z: f.z + Math.cos(f.aim) * f.r, r: 1.8, life: 0.5 });
              say('crash');
            }
          }
        } else if (f.seen && d < 13 && d > 3 && f.cd <= 0) {
          f.st = 'wind';
          f.t0 = f.t.wind;
          f.aim = Math.atan2(player.x + player.vx * 0.35 - f.x, player.z + player.vz * 0.35 - f.z);
          warn({
            k: 'line',
            x: f.x,
            z: f.z,
            a: f.aim,
            len: Math.min(f.t.rush * 1.25, reach(f.x, f.z, Math.sin(f.aim), Math.cos(f.aim), f.t.rush * 1.25)),
            w: f.r,
            life: f.t.wind,
            f,
          });
        } else AI.chase(f, dt, d);
      },
      web(f, dt, d) {
        f.cd -= dt;
        AI.chase(f, dt, d);
        if (f.seen && d > 4 && d < 13 && f.cd <= 0) {
          f.cd = rand(4, 6);
          const p = lead(f, 0.7);
          warn({
            k: 'circle',
            x: p.x,
            z: p.z,
            r: 2.3,
            life: 0.7,
            soft: true,
            from: f,
            lob: 'web',
            then: () => S.zones.push({ k: 'web', x: p.x, z: p.z, r: 2.3, t: 0, life: 5.5 }),
          });
        }
      },
      hurl(f, dt, d) {
        f.cd -= dt;
        if (f.st === 'throw') {
          f.t0 -= dt;
          if (f.t0 <= 0) f.st = '';
          return;
        }
        AI.chase(f, dt, d);
        if (f.seen && d > 5 && d < 18 && f.cd <= 0) {
          f.cd = rand(4, 5.5);
          f.st = 'throw';
          f.t0 = 0.5;
          rock(f, 0.75);
        }
      },
      beam(f, dt, d) {
        f.cd -= dt;
        f.t0 -= dt;
        if (f.st === 'aim') {
          if (f.t0 > 0.45) f.aim = Math.atan2(player.x - f.x, player.z - f.z);
          f.ry = f.aim;
          f.w.a = f.aim;
          f.w.len = reach(f.x, f.z, Math.sin(f.aim), Math.cos(f.aim), 22);
          if (f.t0 <= 0) {
            f.st = '';
            f.cd = rand(4, 5.5);
            fx('line', { x0: f.x, z0: f.z, x1: f.x + Math.sin(f.aim) * f.w.len, z1: f.z + Math.cos(f.aim) * f.w.len, w: 0.5, life: 0.22, m: 'acc', y: 2.2 });
            say('zap');
            if (inLine(f.x, f.z, f.aim, f.w.len, 0.3)) {
              hurtPlayer(f.t.dmg, f);
              S.marked = 4;
            }
          }
        } else {
          hold(f, d, 7, 13, f.t.speed, dt);
          if (f.seen && d < 18 && f.cd <= 0) {
            f.st = 'aim';
            f.t0 = 1.15;
            f.aim = Math.atan2(player.x - f.x, player.z - f.z);
            f.w = warn({ k: 'line', x: f.x, z: f.z, a: f.aim, len: 18, w: 0.12, life: 1.15, f });
          }
        }
      },
      gun(f, dt, d) {
        f.cd -= dt;
        f.t0 -= dt;
        if (f.st === 'aim') {
          f.ry += wrap(f.aim - f.ry) * Math.min(1, dt * 12);
          if (f.t0 <= 0) {
            f.st = 'fire';
            f.t0 = 0;
            f.n = 5;
          }
        } else if (f.st === 'fire') {
          if (f.t0 <= 0) {
            f.t0 = 0.11;
            shootAt(f, 'round', 19, f.t.dmg, rand(-0.05, 0.05), f.aim);
            say('gun');
            if (--f.n <= 0) {
              f.st = '';
              f.cd = rand(2.4, 3.4);
            }
          }
        } else {
          hold(f, d, 6, 15, f.t.speed, dt);
          if (f.seen && d < 18 && f.cd <= 0) {
            f.st = 'aim';
            f.t0 = 0.85;
            f.aim = Math.atan2(player.x - f.x, player.z - f.z);
            warn({ k: 'line', x: f.x, z: f.z, a: f.aim, len: reach(f.x, f.z, Math.sin(f.aim), Math.cos(f.aim), 20), w: 0.1, life: 0.85, f });
          }
        }
      },

      // ------------------------------------------------ the three at the end
      matriarch(f, dt, d) {
        f.t0 -= dt;
        const angry = f.hp < f.max * 0.5;
        if (f.st === 'up') {
          f.ry += wrap(Math.atan2(player.x - f.x, player.z - f.z) - f.ry) * Math.min(1, dt * 2);
          if ((f.cd -= dt) <= 0) {
            f.cd = angry ? 0.85 : 1.15;
            for (let i = -3; i <= 3; i++) shootAt(f, 'seed', 9.5, 8, i * 0.2);
            say('spit');
          }
          if (f.t0 <= 0) {
            f.st = '';
            f.under = true;
            f.t0 = 0.8;
            f.n = angry ? 3 : 1;
          }
        } else if (f.st === '') {
          f.under = true;
          const l = d || 1;
          go(f, (player.x - f.x) / l, (player.z - f.z) / l, 7.5, dt);
          if ((f.tick -= dt) <= 0) {
            f.tick = 0.1;
            fx('dust', { x: f.x, z: f.z, r: 2.2, life: 0.8 });
          }
          if (f.t0 <= 0 && d < 9) {
            const last = --f.n <= 0;
            const p = lead(f, last ? 0.7 : 0.5);
            f.st = 'aim';
            f.x = p.x;
            f.z = p.z;
            const r = last ? 4.6 : 3.2;
            warn({
              k: 'circle',
              x: p.x,
              z: p.z,
              r,
              life: last ? 1.15 : 0.85,
              then: () => {
                if (f.dead) return;
                fx('burst', { x: f.x, z: f.z, r: r + 1, life: 0.6 });
                say('slam');
                if (Math.hypot(player.x - f.x, player.z - f.z) < r + 0.2) hurtPlayer(f.t.dmg, f);
                if (!last) {
                  f.st = '';
                  f.t0 = 0.35;
                  f.quick = 0.4;
                  return;
                }
                f.st = 'up';
                f.under = false;
                f.t0 = angry ? 5.2 : 6;
                f.cd = 0.9;
                for (let i = 0; i < 14; i++) shootAt(f, 'seed', 7.5, 8, 0, (i / 14) * TAU);
                for (let i = 0; i < (angry ? 6 : 4); i++) {
                  const q = spotNear(8, 16, 0.6, false);
                  if (q) spawn('runner', q.x, q.z, { rise: 0.7 });
                }
              },
            });
          }
        }
      },
      heart(f, dt, d) {
        f.t0 -= dt;
        f.cd -= dt;
        const k = f.hp / f.max;
        for (const mark of [0.66, 0.33]) {
          if (k < mark && !(f.broke || []).includes(mark)) {
            f.broke = [...(f.broke || []), mark];
            for (let i = 0; i < 5; i++) spawnIfFits('shard', f.x + Math.cos(i * 1.26) * 3, f.z + Math.sin(i * 1.26) * 3);
            say('slam');
          }
        }
        if (f.st === 'slam') {
          if (f.t0 <= 0) f.st = '';
          return;
        }
        AI.chase(f, dt, d);
        if (f.cd > 0) return;
        if (d < 6.5) {
          f.st = 'slam';
          f.t0 = 1.5;
          f.cd = 2.6;
          warn({
            k: 'circle',
            x: f.x,
            z: f.z,
            r: 6.2,
            life: 1.05,
            f,
            then: () => {
              fx('boom', { x: f.x, z: f.z, r: 6.2, life: 0.35, m: 'acc' });
              say('slam');
              if (Math.hypot(player.x - f.x, player.z - f.z) < 6.3) hurtPlayer(f.t.dmg, f);
            },
          });
        } else if (k < 0.6 && R() < 0.5) {
          f.cd = 6;
          sweep(f, k < 0.3 ? 3 : 2, 15, 1.05 * f.side, 4.6, 18);
        } else {
          f.cd = 3.4;
          for (let i = 0; i < (k < 0.5 ? 5 : 3); i++) rock(f, 0.25 + i * 0.4, rand(-2.4, 2.4), rand(-2.4, 2.4));
        }
      },
      overseer(f, dt, d) {
        f.t0 -= dt;
        f.cd -= dt;
        const k = f.hp / f.max;
        if (!S.arena) {
          S.arena = { x: player.x, z: player.z, r: 19 };
          say('arena');
        }
        S.arena.r += ((k < 0.4 ? 13 : 19) - S.arena.r) * Math.min(1, dt * 0.6);
        const c = Math.hypot(S.arena.x - f.x, S.arena.z - f.z) || 1;
        if (c > S.arena.r - 4) go(f, (S.arena.x - f.x) / c, (S.arena.z - f.z) / c, f.t.speed, dt);
        else hold(f, d, 6, 11, f.t.speed, dt);
        if (f.n > 0 && f.t0 <= 0) {
          f.n--;
          f.t0 = 0.09;
          shootAt(f, 'round', 15, 9, rand(-0.12, 0.12));
          say('gun');
        }
        if (f.cd > 0) return;
        f.turn = ((f.turn || 0) + 1) % 3;
        if (f.turn === 0) {
          f.cd = 4.2;
          for (let i = 0; i < (k < 0.5 ? 9 : 6); i++) {
            const q = spotNear(7, 15, 0.5, false);
            if (q) spawn('drone', q.x, q.z, { rise: 0.6 });
          }
        } else if (f.turn === 1) {
          f.cd = 6.2;
          f.side = -f.side;
          sweep(f, k < 0.5 ? 4 : 3, 17, (k < 0.5 ? 0.62 : 0.52) * f.side, 5.2, 16);
        } else {
          f.cd = 3;
          f.n = k < 0.5 ? 20 : 12;
          f.t0 = 0.4;
        }
      },
    };
    function rock(f, wait, jx = 0, jz = 0) {
      const p = lead(f, 0.6);
      warn({
        k: 'circle',
        x: p.x + jx,
        z: p.z + jz,
        r: 2.2,
        life: wait + 0.75,
        from: f,
        lob: 'rock',
        then: (w) => {
          fx('burst', { x: w.x, z: w.z, r: 2.2, life: 0.4 });
          say('crash');
          if (Math.hypot(player.x - w.x, player.z - w.z) < 2.4) hurtPlayer(f.t.boss ? 20 : f.t.dmg * 0.8, f);
        },
      });
    }
    /** Turning beams. They glow harmlessly for the first second. */
    function sweep(f, spokes, len, spin, life, dmg) {
      S.sweeps.push({ f, spokes, len, spin, life, dmg, t: 0, a: R() * TAU, lens: [] });
      say('charge');
    }

    let grid = new Map();
    function updateFoes(dt) {
      S.decoy = S.zones.find((q) => q.k === 'decoy') || null;
      S.marked = Math.max(0, (S.marked || 0) - dt);
      grid = new Map();
      for (const f of foes) {
        const key = Math.floor(f.x / 3) * 65536 + Math.floor(f.z / 3);
        const list = grid.get(key);
        if (list) list.push(f);
        else grid.set(key, [f]);
      }
      for (const f of foes) {
        if (f.dead) continue;
        f.age = (f.age || 0) + dt;
        f.flash = Math.max(0, f.flash - dt);
        f.chill = Math.max(0, f.chill - dt);
        f.stun = Math.max(0, f.stun - dt);
        f.frozen = Math.max(0, f.frozen - dt);
        f.touch = Math.max(0, f.touch - dt);
        f.sawCd = Math.max(0, (f.sawCd || 0) - dt);
        if (f.rise > 0) {
          f.rise -= dt;
          continue;
        }
        if (f.bleed > 0) {
          f.bleed -= dt;
          if ((f.bt = (f.bt || 0) - dt) <= 0) {
            f.bt = 0.4;
            hurt(f, f.bleedBy, 'harpoon', { quiet: true });
            if (f.dead) continue;
          }
        }
        const d = Math.hypot(player.x - f.x, player.z - f.z) || 0.01;
        // Look around a few times a second, not every frame.
        if ((f.look -= dt) <= 0) {
          f.look = 0.18 + R() * 0.12;
          const eyes = wx === 'fog' ? 14 : 30;
          f.seen = d < eyes && (f.t.fly === 2 || sight(f.x, f.z, player.x, player.z));
          const steps = f.t.fly === 2 ? d / U : stepsTo(f);
          f.lost = steps < 0 ? f.lost + 0.25 : 0;
          f.px = 0;
          f.pz = 0;
          if (kind === 'station' && f.t.r < 0.9) suck(f);
          // Anything left far behind, or stuck with no way to you, turns up again near where you are going.
          if (!f.t.boss && (d > 46 || f.lost > 2.5)) {
            const p = spotNear(18, 32, f.t.r, f.t.big, { ahead: Math.atan2(player.vz, player.vx), spread: 1.6, hidden: true });
            if (p) {
              f.x = p.x;
              f.z = p.z;
              f.lost = 0;
              f.st = '';
              f.seen = false;
            }
          }
        }
        if (f.dead) continue;
        // Keep apart.
        const gx = Math.floor(f.x / 3);
        const gz = Math.floor(f.z / 3);
        if (!f.under) {
          for (let i = -1; i < 2; i++) {
            for (let j = -1; j < 2; j++) {
              const list = grid.get((gx + i) * 65536 + gz + j);
              if (!list) continue;
              for (const o of list) {
                if (o === f || o.under || o.dead) continue;
                const ex = f.x - o.x;
                const ez = f.z - o.z;
                const min = f.r + o.r;
                const e = ex * ex + ez * ez;
                if (e >= min * min || e === 0) continue;
                const l = Math.sqrt(e);
                const push = ((min - l) / l) * (o.t.big && !f.t.big ? 5 : 3);
                f.kx += ex * push * dt * 9;
                f.kz += ez * push * dt * 9;
              }
            }
          }
        }
        if (f.stun > 0 || f.frozen > 0) {
          if (f.st !== 'up' && f.t.ai !== 'burrow' && !f.t.boss) f.st = '';
          if (f.frozen <= 0) go(f, 0, 0, 0, dt);
          continue;
        }

        f.boost = (S.marked > 0 ? 1.2 : 1) * (wx === 'snow' && !f.seen ? 1.25 : 1) * (wx === 'fog' && !f.seen ? 0.6 : 1);
        f.kx += f.px * dt;
        f.kz += f.pz * dt;
        AI[f.t.ai](f, f.boost === 1 ? dt : dt * f.boost, d);

        if (!f.under && !f.calm && f.t.speed && d < f.r + PLAYER.r + 0.12 && f.touch <= 0) {
          f.touch = 0.6;
          if (hurtPlayer(f.t.dmg * (f.elite ? 1.3 : 1), f) && f.t.drain) player.power = Math.max(0, player.power - f.t.drain);
        }
        if (f.t.merge && f.age > 6 && !f.elite) merge(f);
      }
      for (let i = foes.length - 1; i >= 0; i--) if (foes[i].dead) foes.splice(i, 1);
    }
    /** Three shards left standing together become a golem. */
    function merge(f) {
      if (Math.floor(f.age * 2) === Math.floor((f.age - 0.02) * 2) || count('golem') >= CAPS.golem) return;
      const near = foes.filter((o) => o.kind === 'shard' && !o.dead && !o.elite && o.age > 6 && (o.x - f.x) ** 2 + (o.z - f.z) ** 2 < 5);
      if (near.length < 3 || !fits(f.x, f.z, 1.2, 0, true)) return;
      for (const o of near.slice(0, 3)) {
        o.dead = true;
        fx('pop', { x: o.x, z: o.z, r: o.r, kind: o.kind, life: 0.3 });
      }
      spawn('golem', f.x, f.z, { rise: 0.6 });
      say('merge');
    }

    // Holes in the station's hull pull in whatever is close.
    function hole(x, z, far) {
      let best = null;
      const q = Math.ceil(far / U);
      const cx = Math.floor(x / U);
      const cz = Math.floor(z / U);
      for (let j = -q; j <= q; j++) {
        for (let i = -q; i <= q; i++) {
          if (world.code(cx + i, cz + j) !== 3) continue;
          const dx = (cx + i + 0.5) * U - x;
          const dz = (cz + j + 0.5) * U - z;
          const d = Math.hypot(dx, dz);
          if (d < far && (!best || d < best.d)) best = { dx: dx / (d || 1), dz: dz / (d || 1), d };
        }
      }
      return best;
    }
    function suck(f) {
      const h = hole(f.x, f.z, 3.6);
      if (!h) return;
      f.px = h.dx * 16;
      f.pz = h.dz * 16;
      if (h.d < U * 1.05 && !f.elite && R() < 0.22) {
        fx('sucked', { x: f.x, z: f.z, kind: f.kind, dx: h.dx * h.d, dz: h.dz * h.d, life: 0.5 });
        f.x -= h.dx * 1.5;
        f.z -= h.dz * 1.5;
        kill(f, 'breach');
      }
    }

    // ================================================================ weapons
    const lit = (f) => !f.dead && !f.under && !f.calm && f.rise < 0.3;
    /** Nearest creature your lamp can see. */
    function nearest(max, skip) {
      let best = null;
      let bd = max * max;
      for (const f of foes) {
        if (!lit(f) || !f.seen || (skip && skip.has(f))) continue;
        const d = (f.x - player.x) ** 2 + (f.z - player.z) ** 2;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      return best;
    }
    function nearestTo(x, z, max, skip, see = true) {
      let best = null;
      let bd = max * max;
      for (const f of foes) {
        if (!lit(f) || (skip && skip.has(f))) continue;
        const d = (f.x - x) ** 2 + (f.z - z) ** 2;
        if (d < bd && (!see || sight(x, z, f.x, f.z))) {
          bd = d;
          best = f;
        }
      }
      return best;
    }
    const within = (x, z, r, fn) => {
      for (const f of foes) if (!f.dead && !f.under && (f.x - x) ** 2 + (f.z - z) ** 2 < (r + f.r) ** 2) fn(f);
    };
    /** The middle of the thickest crowd in view. */
    function crowdSpot(max) {
      const list = foes.filter((f) => lit(f) && f.seen && (f.x - player.x) ** 2 + (f.z - player.z) ** 2 < max * max);
      let best = null;
      let bn = -1;
      for (let i = 0; i < Math.min(10, list.length); i++) {
        const f = list[Math.floor((i * list.length) / Math.min(10, list.length))];
        let n = 0;
        for (const o of list) if ((o.x - f.x) ** 2 + (o.z - f.z) ** 2 < 12) n++;
        if (n > bn) {
          bn = n;
          best = f;
        }
      }
      return best;
    }
    const aim = (f) => Math.atan2(f.x - player.x, f.z - player.z);
    function rivet(a, dmg, src, o = {}) {
      S.shots.push({
        k: 'rivet',
        src,
        x: player.x + Math.sin(a) * 0.6,
        z: player.z + Math.cos(a) * 0.6,
        vx: Math.sin(a) * 27,
        vz: Math.cos(a) * 27,
        r: 0.25,
        dmg,
        life: 0.85,
        pierce: 1,
        hit: new Set(),
        ...o,
      });
    }
    /** A drone that follows the shortest way round cover to its target. */
    function seeker(x, z, dmg, src, o = {}) {
      const pool = foes.filter((f) => lit(f) && (f.x - x) ** 2 + (f.z - z) ** 2 < 20 * 20);
      const target = pool.length ? pick(pool) : null;
      const a = R() * TAU;
      S.shots.push({
        k: 'seeker',
        src,
        x,
        z,
        vx: Math.sin(a) * 7,
        vz: Math.cos(a) * 7,
        r: 0.35,
        dmg,
        life: 4,
        pierce: 1,
        hit: new Set(),
        target,
        home: true,
        ...o,
      });
    }
    function lightning(points) {
      fx('arc', { pts: points, life: 0.17, m: 'white' });
    }
    function burn(x, z, r, life, dmg, src) {
      if (S.zones.length > 90) return;
      S.zones.push({ k: 'fire', x, z, r, t: 0, life: life * (wx === 'rain' ? 0.55 : 1), dmg, src, tick: 0 });
    }
    function lob(k, tx, tz, o) {
      S.shots.push({ k, lob: true, x: player.x, z: player.z, sx: player.x, sz: player.z, tx, tz, t: 0, dur: 0.55, life: 1, r: 0, hit: null, ...o });
    }
    function slash(a, r, dmg, src, full, o = {}) {
      fx('slash', { x: player.x, z: player.z, a, r, full, life: 0.2, m: o.m || 'white', follow: true });
      const hits = [];
      within(player.x, player.z, r, (f) => {
        if (!full && Math.abs(wrap(aim(f) - a)) > 1.25) return;
        if (f.t.fly !== 2 && !sight(player.x, player.z, f.x, f.z)) return;
        hits.push(f);
      });
      for (const f of hits) {
        if (o.each) o.each(f);
        hurt(f, dmg, src, { knock: 8 });
      }
      say('slash');
    }
    /** A straight line laid across the way to a crowd: used by the fence and the ice wall. */
    function barrier(k, len, o) {
      const f = nearest(13);
      if (!f) return false;
      const a = aim(f);
      const d = Math.min(3.4, Math.max(1.6, Math.hypot(f.x - player.x, f.z - player.z) - 1.2));
      const nx = Math.sin(a);
      const nz = Math.cos(a);
      let x = player.x + nx * d;
      let z = player.z + nz * d;
      if (wall(x, z)) return false;
      const left = reach(x, z, nz, -nx, len / 2);
      const right = reach(x, z, -nz, nx, len / 2);
      x += (nz * (left - right)) / 2;
      z += (-nx * (left - right)) / 2;
      S.zones.push({ k, x, z, nx, nz, half: (left + right) / 2, r: 0, t: 0, life: 4, tick: 0, ...o });
      return true;
    }
    const swing = (w, f, rate, dt) => {
      if (w.a == null) w.a = player.face;
      const want = f ? aim(f) : player.face;
      w.a += clamp(wrap(want - w.a), -rate * dt, rate * dt);
    };

    // Each returns false if it had nothing to do, in which case it tries again very soon.
    const FIRE = {
      rivet(w, d, L) {
        const used = new Set();
        const range = S.lampRange();
        for (let i = 0; i < d.n[L]; i++) {
          const f = nearest(range, used) || nearest(range);
          if (!f) return i > 0;
          const again = used.has(f);
          used.add(f);
          rivet(aim(f) + (again ? (i % 2 ? 0.12 : -0.12) : 0), d.dmg[L], 'rivet', w.path === 'b' ? { pierce: 6 } : w.path === 'a' ? { fork: 2 } : {});
        }
        say('shoot');
      },
      coolant(w, d, L) {
        const r = d.r[L] * area();
        if (!foes.some((f) => !f.dead && (f.x - player.x) ** 2 + (f.z - player.z) ** 2 < (r + 1.5) ** 2)) return false;
        fx('ring', { x: player.x, z: player.z, r, life: 0.42, m: 'white' });
        within(player.x, player.z, r, (f) => {
          f.chill = 2.4;
          if (w.path === 'a' && !f.t.boss) f.frozen = f.elite ? 0.4 : 1.1;
          hurt(f, d.dmg[L], 'coolant', { knock: 4 });
        });
        if (w.path === 'b') {
          const f = crowdSpot(16);
          const a = f ? aim(f) : player.face;
          S.shots.push({
            k: 'front',
            src: 'coolant',
            x: player.x,
            z: player.z,
            vx: Math.sin(a) * 11,
            vz: Math.cos(a) * 11,
            r: 2.6 * area(),
            dmg: d.dmg[L] * 0.9,
            life: 1.5,
            pierce: 99,
            hit: new Set(),
            chill: 2.6,
            ghost: true,
          });
        }
        say('hiss');
      },
      coil(w, d, L, id = 'coil', mul = 1) {
        const jumps = d.n[L] + (wx === 'rain' ? 2 : 0);
        let f = nearest(S.lampRange());
        if (!f) return false;
        if (w.path === 'b') {
          // Leech: hold the toughest thing in reach.
          const list = foes.filter((o) => lit(o) && o.seen && (o.x - player.x) ** 2 + (o.z - player.z) ** 2 < 12 ** 2);
          if (!list.length) return false;
          w.lock = list.reduce((a, b) => (b.hp > a.hp ? b : a));
          w.lockT = 1.05;
          w.lockN = 0;
          say('zap');
          return true;
        }
        const seen = new Set();
        const pts = [[player.x, player.z, 1.8]];
        let last = null;
        for (let j = 0; f && j <= jumps; j++) {
          seen.add(f);
          last = f;
          pts.push([f.x, f.z, f.t.r * 2 + 0.7]);
          hurt(f, d.dmg[L] * mul, id);
          f = nearestTo(f.x, f.z, 5 * area(), seen);
        }
        lightning(pts);
        if (w.path === 'a' && last) blast(last.x, last.z, 2.6 * area(), d.dmg[L] * 0.9, id, 7, 'white');
        say('zap');
      },
      thermite(w, d, L) {
        const f = crowdSpot(14);
        if (!f) return false;
        const long = w.path === 'b' ? 3 : 1;
        const o = { dmg: d.dmg[L], blast: d.r[L] * area() * (w.path === 'b' ? 1.15 : 1), src: 'thermite', burn: 2.4 * long, heat: w.path === 'b' ? 0.55 : 0.8 };
        if (w.path === 'a') {
          const a = aim(f);
          for (let i = 0; i < 5; i++)
            lob('charge', player.x + Math.sin(a) * (3 + i * 2.5), player.z + Math.cos(a) * (3 + i * 2.5), {
              ...o,
              dmg: o.dmg * 0.7,
              blast: o.blast * 0.8,
              dur: 0.4 + i * 0.12,
            });
        } else for (let i = 0; i < d.n[L]; i++) lob('charge', f.x + (i ? rand(-3, 3) : 0), f.z + (i ? rand(-3, 3) : 0), { ...o, dur: 0.55 + i * 0.1 });
        say('lob');
      },
      cutter(w, d, L) {
        const r = d.r[L] * area();
        const f = nearest(r + 1.5);
        if (!f) return false;
        if (w.path === 'a') return slash(player.face, r, d.dmg[L], 'cutter', true);
        const a = aim(f);
        slash(a, r, d.dmg[L], 'cutter', false);
        slash(a + Math.PI, r, d.dmg[L], 'cutter', false);
      },
      ricochet(w, d, L) {
        const f = nearest(S.lampRange());
        if (!f) return false;
        for (let i = 0; i < (w.path === 'a' ? 2 : 1); i++) {
          const a = aim(f) + (i ? 0.5 : 0);
          S.shots.push({
            k: 'disc',
            src: 'ricochet',
            x: player.x,
            z: player.z,
            vx: Math.sin(a) * 15,
            vz: Math.cos(a) * 15,
            r: 0.55,
            dmg: d.dmg[L],
            life: 3.2,
            pierce: 99,
            hit: new Set(),
            bounce: d.n[L],
            grow: 1.22,
            props: true,
            stick: w.path === 'b',
          });
        }
        say('disc');
      },
      fence(w, d, L) {
        const ok = barrier('fence', d.len[L] * area(), { dmg: d.dmg[L] * (w.path === 'a' ? 2 : 1), src: 'fence', burst: w.path === 'b' ? d.dmg[L] * 4 : 0 });
        if (ok) say('fence');
        return ok;
      },
      seekers(w, d, L) {
        if (!foes.some(lit)) return false;
        for (let i = 0; i < d.n[L]; i++) seeker(player.x, player.z, d.dmg[L] * (w.path === 'b' ? 1.5 : 1), 'seekers', { fetch: w.path === 'b' });
        say('swarm');
      },
      harpoon(w, d, L) {
        const list = foes.filter((f) => lit(f) && f.seen && (f.x - player.x) ** 2 + (f.z - player.z) ** 2 < 14 ** 2);
        if (!list.length) return false;
        const first = list.reduce((a, b) => (b.hp > a.hp ? b : a));
        harpoon(first, d.dmg[L], w);
        if (w.path === 'a') {
          const back = list.filter((f) => Math.abs(wrap(aim(f) - aim(first))) > 1.6);
          if (back.length)
            harpoon(
              back.reduce((a, b) => (b.hp > a.hp ? b : a)),
              d.dmg[L],
              w,
            );
        }
        say('harpoon');
      },
      sonar(w, d, L) {
        const r = d.r[L] * area();
        if (!foes.some((f) => lit(f) && (f.x - player.x) ** 2 + (f.z - player.z) ** 2 < r * r)) return false;
        ping(r, d.dmg[L], d.stun[L], w.path === 'b', 'sonar');
        if (w.path === 'a') w.echo = 0.55;
      },
      mine(w, d, L) {
        const f = crowdSpot(12);
        if (!f) return false;
        const dense = w.path === 'a';
        lob('mine', f.x, f.z, {
          src: 'mine',
          mine: { r: d.r[L] * area(), life: dense ? 3 : 1.6, dmg: d.dmg[L] * (dense ? 1.35 : 1), cluster: w.path === 'b' },
        });
        say('lob');
      },

      // ------------------------------------------------ fusions
      pinball() {
        const f = nearest(S.lampRange());
        if (!f) return false;
        for (let i = -1; i <= 1; i++) rivet(aim(f) + i * 0.16, 38, 'pinball', { bounce: 4, split: true, life: 1.7, pierce: 2, props: true });
        say('shoot');
      },
      cryogate() {
        const ok = barrier('ice', 10 * area(), { dmg: 30, src: 'cryogate', burst: 130 });
        if (ok) say('hiss');
        return ok;
      },
      livewire() {
        const f = nearest(14);
        if (!f) return false;
        const a = aim(f);
        const b = reach(player.x, player.z, Math.sin(a), Math.cos(a), 15);
        const c = reach(player.x, player.z, -Math.sin(a), -Math.cos(a), 15);
        S.zones.push({
          k: 'cable',
          x: player.x,
          z: player.z,
          x0: player.x - Math.sin(a) * c,
          z0: player.z - Math.cos(a) * c,
          x1: player.x + Math.sin(a) * b,
          z1: player.z + Math.cos(a) * b,
          r: 0,
          t: 0,
          life: 3.4,
          dmg: 30,
          src: 'livewire',
          tick: 0,
        });
        say('harpoon');
      },
      firebugs() {
        if (!foes.some(lit)) return false;
        for (let i = 0; i < 6; i++) seeker(player.x, player.z, 30, 'firebugs', { boom: 2.4 * area() });
        say('swarm');
      },
      coldcutter() {
        const r = 5.4 * area();
        if (!nearest(r + 1.5)) return false;
        slash(player.face, r, 50, 'coldcutter', true, {
          each(f) {
            if (f.chill > 0) {
              fx('boom', { x: f.x, z: f.z, r: 1.8, life: 0.22, m: 'white' });
              within(f.x, f.z, 1.8, (o) => hurt(o, 32, 'coldcutter', { quiet: true }));
            }
            f.chill = 2.4;
          },
        });
      },
      thunderhead() {
        const r = 13 * area();
        if (!foes.some((f) => lit(f) && (f.x - player.x) ** 2 + (f.z - player.z) ** 2 < r * r)) return false;
        const hit = ping(r, 28, 1.3, false, 'thunderhead');
        for (const f of hit.slice(0, 16)) {
          fx('arc', {
            pts: [
              [f.x + rand(-1, 1), f.z + rand(-1, 1), 11],
              [f.x + rand(-0.6, 0.6), f.z, 5],
              [f.x, f.z, 0.5],
            ],
            life: 0.2,
            m: 'white',
          });
          hurt(f, 78, 'thunderhead', { quiet: true });
        }
        say('zap');
      },
      horizon() {
        const f = crowdSpot(13);
        if (!f) return false;
        lob('mine', f.x, f.z, { src: 'horizon', mine: { r: 7.2 * area(), life: 2.7, dmg: 125, blades: 26 } });
        say('lob');
      },
      sunlance() {
        // Point it wherever the line crosses the most.
        const list = foes.filter((f) => lit(f) && f.seen);
        if (!list.length) return false;
        let best = null;
        let bn = -1;
        for (let i = 0; i < Math.min(12, list.length); i++) {
          const a = aim(list[Math.floor((i * list.length) / Math.min(12, list.length))]);
          let n = 0;
          for (const f of list) if (Math.abs(wrap(aim(f) - a)) < 0.12) n += f.t.xp;
          if (n > bn) {
            bn = n;
            best = a;
          }
        }
        const len = reach(player.x, player.z, Math.sin(best), Math.cos(best), 26);
        const x1 = player.x + Math.sin(best) * len;
        const z1 = player.z + Math.cos(best) * len;
        fx('line', { x0: player.x, z0: player.z, x1, z1, w: 1.5, life: 0.28, m: 'hot', y: 1.3 });
        for (const f of foes)
          if (!f.dead && !f.under && toSegment(f.x, f.z, player.x, player.z, x1, z1).d < f.r + 0.9 * area()) hurt(f, 175, 'sunlance', { knock: 9 });
        say('lance');
      },
    };
    const FUSED_CD = { pinball: 0.6, cryogate: 4.4, livewire: 2.5, firebugs: 1.5, coldcutter: 0.8, thunderhead: 2.7, horizon: 3.1, sunlance: 1.7 };

    function harpoon(f, dmg, w) {
      fx('line', { x0: player.x, z0: player.z, x1: f.x, z1: f.z, w: 0.16, life: 0.25, m: 'white', y: 1.1 });
      const a = aim(f);
      for (const o of foes)
        if (o !== f && !o.dead && !o.under && toSegment(o.x, o.z, player.x, player.z, f.x, f.z).d < o.r + 0.7) hurt(o, dmg * 0.7, 'harpoon', { knock: 5 });
      if (w.path === 'b') {
        f.bleed = 4;
        f.bleedBy = dmg * 0.22;
      }
      if (!f.t.boss && !f.t.big && f.t.speed) {
        const d = Math.hypot(f.x - player.x, f.z - player.z);
        const pull = Math.max(0, d - 2);
        for (let q = pull; q > 0; q -= 0.5) {
          const x = f.x - Math.sin(a) * q;
          const z = f.z - Math.cos(a) * q;
          if (fits(x, z, f.t.r * 0.8, f.t.fly, f.t.big)) {
            f.x = x;
            f.z = z;
            break;
          }
        }
        f.stun = Math.max(f.stun, 0.5);
      }
      hurt(f, dmg, 'harpoon', { shot: true });
    }
    function ping(r, dmg, stun, finish, src) {
      fx('ring', { x: player.x, z: player.z, r, life: 0.55, m: 'hot' });
      say('ping');
      const hit = [];
      within(player.x, player.z, r, (f) => hit.push(f));
      for (const f of hit) {
        if (!f.t.boss) f.stun = Math.max(f.stun, f.elite ? stun * 0.4 : stun);
        if (finish && !f.t.boss && f.hp < f.max * 0.25) hurt(f, f.hp + 50, src, { quiet: true });
        else hurt(f, dmg, src);
      }
      return hit.filter((f) => !f.dead);
    }
    /** Turn one enemy shot round. */
    function turnShot(b, dmg, n, src) {
      b.life = 0;
      const f = nearest(22);
      const a = f ? Math.atan2(f.x - b.x, f.z - b.z) : Math.atan2(-b.vx, -b.vz);
      for (let i = 0; i < n; i++)
        S.shots.push({
          k: 'turned',
          src,
          x: b.x,
          z: b.z,
          vx: Math.sin(a + (i - (n - 1) / 2) * 0.3) * 20,
          vz: Math.cos(a + (i - (n - 1) / 2) * 0.3) * 20,
          r: 0.3,
          dmg,
          life: 1.4,
          pierce: 2,
          hit: new Set(),
        });
      say('ward');
    }

    function updateWeapons(dt) {
      const speed = Math.pow(0.93, pas('cycle'));
      S.beam = null;
      S.orbit = null;
      for (const [id, w] of Object.entries(S.weapons)) {
        const d = WEAPONS[id];
        const L = w.level - 1;
        if (id === 'saws' || id === 'mirrors') {
          const m = id === 'mirrors';
          const wideRing = w.path === 'a';
          const tight = w.path === 'b';
          const r = (m ? 3.5 : d.r[L] * (wideRing ? 1.65 : tight ? 0.72 : 1)) * area();
          const n = m ? 5 : d.n[L];
          const dmg = m ? 40 : d.dmg[L] * (wideRing ? 1.6 : tight ? 0.8 : 1);
          w.a = (w.a || 0) + (m ? 3.2 : d.spin[L] * (wideRing ? 0.75 : tight ? 1.5 : 1)) * dt;
          S.orbit = { n, r, a: w.a, mirror: m };
          for (let i = 0; i < n; i++) {
            const a = w.a + (i / n) * TAU;
            const x = player.x + Math.sin(a) * r;
            const z = player.z + Math.cos(a) * r;
            for (const f of foes) {
              if (f.dead || f.under || f.sawCd > 0 || (f.x - x) ** 2 + (f.z - z) ** 2 > (f.r + 0.55) ** 2) continue;
              f.sawCd = tight ? 0.14 : 0.4;
              hurt(f, dmg, id, { knock: 5, x: player.x, z: player.z });
            }
          }
          if (m) {
            for (const b of S.bolts)
              if (b.life > 0 && (b.x - player.x) ** 2 + (b.z - player.z) ** 2 < (r + 0.6) ** 2) {
                b.life = 0;
                for (let i = 0; i < 2; i++) seeker(b.x, b.z, 55, id);
              }
            if ((w.cd -= dt) <= 0) {
              w.cd = 0.7 * speed;
              if (foes.some(lit)) seeker(player.x + Math.sin(w.a) * r, player.z + Math.cos(w.a) * r, 55, id);
            }
          }
          continue;
        }
        if (id === 'flood' || id === 'daybreak') {
          const day = id === 'daybreak';
          const spot = w.path === 'a';
          const broad = w.path === 'b';
          swing(w, nearest(S.lampRange()), 3.4, dt);
          const power = 0.45 + 0.55 * Math.min(1, player.power / 60);
          const r = (day ? 11 : d.r[L] * (spot ? 1.5 : 1)) * area() * power;
          const arc = day ? 0.5 : d.arc * (spot ? 0.5 : broad ? 2 : 1);
          S.beam = { a: w.a, r, arc, day };
          if ((w.cd -= dt) > 0) continue;
          w.cd = 0.16;
          const dmg = (day ? 105 : d.dps[L] * (spot ? 1.7 : 1)) * 0.16;
          within(player.x, player.z, r, (f) => {
            if (Math.abs(wrap(aim(f) - w.a)) > arc + f.r / Math.max(1.5, Math.hypot(f.x - player.x, f.z - player.z)) || (f.t.fly !== 2 && !f.seen)) return;
            if (broad) f.chill = Math.max(f.chill, 0.4);
            hurt(f, dmg, id, { quiet: R() < 0.7 });
          });
          if (day && (w.n = (w.n || 0) + 1) % 2 === 0) {
            const q = rand(2, r);
            const a = w.a + rand(-arc, arc) * 0.8;
            if (q < reach(player.x, player.z, Math.sin(a), Math.cos(a), r)) burn(player.x + Math.sin(a) * q, player.z + Math.cos(a) * q, 1.5, 2, 20, id);
          }
          continue;
        }
        if (id === 'deflector') {
          w.cd -= dt;
          const dmg = d.dmg[L] * 0.5;
          for (const b of S.bolts) if (b.life > 0 && (b.x - player.x) ** 2 + (b.z - player.z) ** 2 < 2.3 ** 2) turnShot(b, dmg, w.path === 'a' ? 3 : 1, id);
          continue;
        }
        if (w.echo > 0 && (w.echo -= dt) <= 0) ping(d.r[L] * area(), d.dmg[L] * 0.5, d.stun[L], false, 'sonar');
        if (w.lockT > 0) {
          const f = w.lock;
          w.lockT -= dt;
          if (f.dead || f.under || Math.hypot(f.x - player.x, f.z - player.z) > 14) w.lockT = 0;
          else if ((w.lockN -= dt) <= 0) {
            w.lockN = 0.15;
            lightning([
              [player.x, player.z, 1.8],
              [f.x, f.z, f.t.r * 2 + 0.7],
            ]);
            hurt(f, d.dmg[L] * 1.15, 'coil', { quiet: true });
            player.hp = Math.min(player.max, player.hp + 0.12);
          }
        }
        w.cd -= dt;
        if (w.cd > 0) continue;
        const fired = FIRE[id](w, d, L);
        w.cd = fired === false ? 0.12 : (d ? d.cd[L] : FUSED_CD[id]) * speed;
      }
    }

    function updateShots(dt) {
      for (const s of S.shots) {
        if (s.lob) {
          s.t += dt;
          const k = Math.min(1, s.t / s.dur);
          s.x = s.sx + (s.tx - s.sx) * k;
          s.z = s.sz + (s.tz - s.sz) * k;
          s.y = 1.4 + Math.sin(k * Math.PI) * 3.4;
          if (k < 1) continue;
          s.life = 0;
          if (s.mine) S.zones.push({ k: 'mine', x: s.x, z: s.z, t: 0, tick: 0, src: s.src, ...s.mine });
          else {
            blast(s.x, s.z, s.blast, s.dmg, s.src, 6);
            burn(s.x, s.z, s.blast * 0.85, s.burn, (6 + s.dmg * 0.12) * s.heat, s.src);
            say('boom');
          }
          continue;
        }
        s.life -= dt;
        if (s.home) steer(s, dt);
        if (S.wind && !s.ghost) {
          s.vx += S.wind.x * dt * 3;
          s.vz += S.wind.z * dt * 3;
        }
        const nx = s.x + s.vx * dt;
        const nz = s.z + s.vz * dt;
        const stops = (x, z) => {
          const c = at(x, z);
          return c === 1 || (s.props && c === 2);
        };
        if (!s.ghost && !s.over && stops(nx, nz)) {
          const bx = stops(nx, s.z);
          const bz = stops(s.x, nz);
          if (s.bounce > 0) {
            s.bounce -= 1;
            if (bx || !bz) s.vx = -s.vx;
            if (bz || !bx) s.vz = -s.vz;
            if (s.grow) s.dmg *= s.grow;
            s.hit.clear();
            fx('spark', { x: s.x, z: s.z, life: 0.15, m: 'hot' });
            if (s.split && S.shots.length < 90) {
              const a = Math.atan2(s.vx, s.vz) + rand(0.3, 0.7) * (R() < 0.5 ? -1 : 1);
              S.shots.push({ ...s, hit: new Set(), vx: Math.sin(a) * 27, vz: Math.cos(a) * 27, dmg: s.dmg * 0.75, bounce: s.bounce - 1 });
            }
            say('tink');
          } else if (s.stick) {
            s.life = 0;
            S.zones.push({ k: 'stuck', x: s.x, z: s.z, r: 1.5 * area(), t: 0, life: 3, dmg: s.dmg * 0.4, src: s.src, tick: 0 });
          } else {
            s.life = 0;
            fx('spark', { x: s.x, z: s.z, life: 0.12, m: 'hot' });
          }
          continue;
        }
        s.x = nx;
        s.z = nz;
        for (const f of foes) {
          if (f.dead || f.under || f.calm || s.hit.has(f) || (f.x - s.x) ** 2 + (f.z - s.z) ** 2 > (f.r + s.r) ** 2) continue;
          s.hit.add(f);
          if (s.chill) f.chill = s.chill;
          if (s.boom) {
            blast(s.x, s.z, s.boom, s.dmg * 1.4, s.src, 6);
            burn(s.x, s.z, s.boom * 0.8, 2, 12, s.src);
            s.life = 0;
            say('boom');
            break;
          }
          hurt(f, s.dmg, s.src, { knock: s.k === 'front' ? 9 : 3, x: s.x - s.vx, z: s.z - s.vz, shot: true });
          if (s.fork) {
            const a = Math.atan2(s.vx, s.vz);
            for (const q of [-0.6, 0.6])
              S.shots.push({ ...s, fork: 0, pierce: 1, life: 0.4, dmg: s.dmg * 0.8, vx: Math.sin(a + q) * 24, vz: Math.cos(a + q) * 24, hit: new Set([f]) });
            s.fork = 0;
          }
          if (--s.pierce <= 0) {
            s.life = 0;
            break;
          }
        }
        if (s.fetch) for (const g of S.gems) if ((g.x - s.x) ** 2 + (g.z - s.z) ** 2 < 12) g.pull = Math.max(g.pull, 0.01);
      }
      S.shots = S.shots.filter((s) => s.life > 0);

      for (const b of S.bolts) {
        b.life -= dt;
        if (S.wind) {
          b.vx += S.wind.x * dt * 3;
          b.vz += S.wind.z * dt * 3;
        }
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        if (wall(b.x, b.z)) b.life = 0;
        else if (b.life > 0 && (b.x - player.x) ** 2 + (b.z - player.z) ** 2 < (b.r + PLAYER.r + 0.05) ** 2) {
          b.life = 0;
          hurtPlayer(b.dmg);
        }
      }
      S.bolts = S.bolts.filter((b) => b.life > 0);
    }
    function steer(s, dt) {
      let f = s.target;
      if (!f || f.dead || f.under) {
        f = s.target = nearestTo(s.x, s.z, 16, null, false);
        s.path = null;
      }
      if (!f) return;
      let tx = f.x;
      let tz = f.z;
      s.over = f.t.fly === 2; // chasing something above the walls
      if (!s.over && (s.look = (s.look || 0) - dt) <= 0) {
        s.look = 0.15;
        s.clear = sight(s.x, s.z, f.x, f.z);
      }
      if (!s.over && !s.clear) {
        // Follow the creature's own way to the player, backwards.
        if (!s.path) {
          s.path = [];
          let c = gridOf(f.x, f.z);
          while (c >= 0 && flow[c] > 0 && s.path.length < 60) {
            s.path.push([(ox + (c % G0) + 0.5) * U, (oz + ((c / G0) | 0) + 0.5) * U]);
            const here0 = flow[c];
            const n = [c + 1, c - 1, c + G0, c - G0].find((q) => q >= 0 && q < flow.length && flow[q] === here0 - 1);
            if (n === undefined) break;
            c = n;
          }
        }
        while (s.path.length > 1 && Math.hypot(s.path[s.path.length - 1][0] - s.x, s.path[s.path.length - 1][1] - s.z) < 1.3) s.path.pop();
        if (s.path.length) [tx, tz] = s.path[s.path.length - 1];
      }
      const l = Math.hypot(tx - s.x, tz - s.z) || 1;
      const k = Math.min(1, dt * 11);
      s.vx += (((tx - s.x) / l) * 14 - s.vx) * k;
      s.vz += (((tz - s.z) / l) * 14 - s.vz) * k;
    }

    function updateZones(dt) {
      let webbed = false;
      for (const q of S.zones) {
        q.t += dt;
        const over = q.t >= q.life;
        if (q.k === 'fire' || q.k === 'stuck') {
          if ((q.tick -= dt) <= 0) {
            q.tick = q.k === 'fire' ? 0.4 : 0.2;
            within(q.x, q.z, q.r, (f) => f.t.fly !== 2 && hurt(f, q.dmg, q.src, { quiet: true }));
          }
        } else if (q.k === 'web') {
          if (Math.hypot(player.x - q.x, player.z - q.z) < q.r) webbed = true;
        } else if (q.k === 'fence' || q.k === 'ice') {
          if ((q.tick -= dt) <= 0) {
            q.tick = 0.3;
            for (const f of foes) {
              if (f.dead || f.under) continue;
              const near =
                f.pressed === q ||
                (Math.abs((f.x - q.x) * q.nx + (f.z - q.z) * q.nz) < f.r + 0.3 && Math.abs((f.x - q.x) * q.nz - (f.z - q.z) * q.nx) < q.half + f.r);
              f.pressed = null;
              if (!near) continue;
              if (q.k === 'ice') {
                f.chill = 2;
                if (!f.t.boss) f.frozen = 0.7;
              }
              hurt(f, q.dmg, q.src, { quiet: true });
            }
          }
          if (over && q.burst) {
            const n = Math.max(1, Math.round(q.half / 2.2));
            for (let i = -n; i <= n; i++) {
              const u = (i / Math.max(1, n)) * q.half;
              fx('boom', { x: q.x + q.nz * u, z: q.z - q.nx * u, r: 2.4, life: 0.3, m: q.k === 'ice' ? 'white' : 'hot' });
            }
            for (const f of foes)
              if (
                !f.dead &&
                !f.under &&
                Math.abs((f.x - q.x) * q.nx + (f.z - q.z) * q.nz) < 3 + f.r &&
                Math.abs((f.x - q.x) * q.nz - (f.z - q.z) * q.nx) < q.half + 2
              )
                hurt(f, q.burst, q.src, { knock: 8 });
            say('boom');
          }
        } else if (q.k === 'cable') {
          if ((q.tick -= dt) <= 0) {
            q.tick = 0.3;
            for (const f of foes)
              if (!f.dead && !f.under && toSegment(f.x, f.z, q.x0, q.z0, q.x1, q.z1).d < f.r + 0.5) {
                hurt(f, q.dmg, q.src, { quiet: true });
                const o = nearestTo(f.x, f.z, 4 + (wx === 'rain' ? 2 : 0), new Set([f]));
                if (o && R() < 0.5) {
                  lightning([
                    [f.x, f.z, 1],
                    [o.x, o.z, 1],
                  ]);
                  hurt(o, q.dmg * 0.6, q.src, { quiet: true });
                }
              }
          }
        } else if (q.k === 'mine') {
          for (const f of foes) {
            if (f.dead || f.under || f.t.boss || !f.t.speed) continue;
            const dx = q.x - f.x;
            const dz = q.z - f.z;
            const l = Math.hypot(dx, dz);
            if (l > q.r + f.r || l < 0.5) continue;
            const pull = (f.t.big || f.elite ? 10 : 34) * dt;
            f.kx += (dx / l) * pull;
            f.kz += (dz / l) * pull;
          }
          if (q.blades && (q.tick -= dt) <= 0) {
            q.tick = 0.2;
            within(q.x, q.z, 3, (f) => hurt(f, q.blades, q.src, { quiet: true }));
          }
          if (over) {
            blast(q.x, q.z, q.r, q.dmg, q.src, 4);
            say('boom');
            if (q.cluster)
              for (let i = 0; i < 3; i++) {
                const a = i * 2.1 + q.x;
                S.zones.push({
                  k: 'mine',
                  x: q.x + Math.sin(a) * 3,
                  z: q.z + Math.cos(a) * 3,
                  r: q.r * 0.6,
                  t: 0,
                  life: 0.7 + i * 0.12,
                  dmg: q.dmg * 0.55,
                  src: q.src,
                  tick: 0,
                });
              }
          }
        }
      }
      S.zones = S.zones.filter((q) => q.t < q.life);
      player.slow = webbed ? 0.15 : Math.max(0, player.slow - dt);

      for (const w of S.warns) {
        w.t += dt;
        if (w.f && (w.f.dead || w.f.stun > 0 || w.f.frozen > 0)) {
          w.t = 1e9;
          w.then = null;
        }
        if (w.t >= w.life && w.then) {
          const then = w.then;
          w.then = null;
          then(w);
        }
      }
      S.warns = S.warns.filter((w) => w.t < w.life);

      for (const s of S.sweeps) {
        s.t += dt;
        if (s.f.dead) s.t = 1e9;
        s.live = s.t > 1;
        s.x = s.f.x;
        s.z = s.f.z;
        if (s.live) s.a += s.spin * dt;
        for (let i = 0; i < s.spokes; i++) {
          const a = s.a + (i / s.spokes) * TAU;
          s.lens[i] = reach(s.x, s.z, Math.sin(a), Math.cos(a), s.len);
          if (s.live && inLine(s.x, s.z, a, s.lens[i], 0.25)) hurtPlayer(s.dmg, s.f);
        }
      }
      S.sweeps = S.sweeps.filter((s) => s.t < s.life);
    }

    // ================================================================ the job: landmarks, then the boss
    const TARGET = { x: 0, y: 2 }; // the cell to stand on, counted from the middle of the piece
    const goalCell = (l) => [l.x * N + 2 + TARGET.x, l.y * N + 2 + TARGET.y];
    let search = null; // a route being worked out, a little each frame
    function nextGoal() {
      const px = Math.floor(player.x / M);
      const pz = Math.floor(player.z / M);
      const n = S.goal ? S.goal.n : 0;
      let list = [];
      for (let far = 0; !list.length; far += 4)
        list = world.landmarks(px, pz, Math.max(6, 120 / M - far), 185 / M + far).filter((l) => !S.used.has(`${l.x},${l.y}`));
      // Prefer pressing on: away from where the last leg came from.
      const from = S.goal ? Math.atan2(pz - S.goal.fromZ, px - S.goal.fromX) : R() * TAU;
      list.sort((a, b) => Math.abs(wrap(Math.atan2(a.y - pz, a.x - px) - from)) - Math.abs(wrap(Math.atan2(b.y - pz, b.x - px) - from)));
      const l = list[Math.floor(R() * Math.min(3, list.length))];
      S.goal = {
        n,
        need: W.goal.need,
        mx: l.x,
        my: l.y,
        x: (l.x * N + 2.5) * U,
        z: (l.y * N + 2.5) * U,
        r: 9,
        on: false,
        charge: 0,
        full: W.goal.charge[Math.min(n, W.goal.charge.length - 1)] * (1 + tier * 0.15),
        path: null,
        at: 0,
        fromX: px,
        fromZ: pz,
      };
      findWay();
    }
    function findWay() {
      const [bx, by] = goalCell({ x: S.goal.mx, y: S.goal.my });
      search = world.route(Math.floor(player.x / U), Math.floor(player.z / U), bx, by);
    }
    let guideT = 0;
    function guide(dt) {
      const g = S.goal;
      if (!g) return;
      if (search) {
        const solved = world.stats.solves;
        for (let i = 0; i < 10 && search && world.stats.solves === solved; i++) {
          const r = search.next();
          if (!r.done) continue;
          search = null;
          if (r.value) {
            g.path = r.value;
            g.at = 0;
          } else if (!g.path) {
            S.used.add(`${g.mx},${g.my}`);
            nextGoal();
            return;
          }
        }
      }
      if ((guideT -= dt) > 0 || !g.path) return;
      guideT = 0.2;
      const cx = Math.floor(player.x / U);
      const cz = Math.floor(player.z / U);
      let best = 1e9;
      let bi = g.at;
      for (let i = Math.max(0, g.at - 30); i < Math.min(g.path.length, g.at + 50); i++) {
        const d = Math.abs(g.path[i][0] - cx) + Math.abs(g.path[i][1] - cz);
        if (d <= best) {
          best = d;
          bi = i;
        }
      }
      g.at = bi;
      if (best > 11 && !search) findWay();
      // Point at the furthest step of the route you can see, so the arrow never leads into a wall.
      let q = null;
      for (let i = 14; i > 0 && !q; i -= 2) {
        const [a, b] = g.path[Math.min(g.path.length - 1, bi + i)];
        if (i <= 2 || sight(player.x, player.z, (a + 0.5) * U, (b + 0.5) * U)) q = [(a + 0.5) * U, (b + 0.5) * U];
      }
      g.way = Math.atan2(q[0] - player.x, q[1] - player.z);
      g.left = (g.path.length - bi) * U;
    }

    let lightT = 0;
    let near = null;
    function landmarks(dt) {
      const p = player;
      if ((lightT -= dt) <= 0) {
        lightT = 0.25;
        near =
          world
            .landmarks(Math.floor(p.x / M), Math.floor(p.z / M), 0, 2.5)
            .map((l) => ({ key: `${l.x},${l.y}`, x: (l.x * N + 2.5) * U, z: (l.y * N + 2.5) * U }))
            .find((l) => Math.hypot(l.x - p.x, l.z - p.z) < 7.5) || null;
      }
      S.feeding = false;
      if (near && !S.used.has(near.key) && p.power < 100) {
        p.power = Math.min(100, p.power + 38 * dt);
        S.feeding = true;
        if (p.power >= 100) {
          S.used.add(near.key);
          say('fed');
        }
      }
      const g = S.goal;
      if (!g || S.boss) return;
      const d = Math.hypot(g.x - p.x, g.z - p.z);
      const on = d < g.r;
      if (on && !g.on && !g.met) {
        g.met = true;
        say('goal', { n: g.n });
      }
      g.on = on;
      if (on) {
        g.charge += dt * 1.1;
        p.power = Math.min(100, p.power + 6 * dt);
      }
      if (g.charge >= g.full) goalDone(g);
    }
    function goalDone(g) {
      g.n += 1;
      S.used.add(`${g.mx},${g.my}`);
      player.hp = Math.min(player.max, player.hp + 40);
      player.power = 100;
      S.drops.push({ k: 'crate', x: player.x, z: player.z, t: 0 });
      fx('ring', { x: g.x, z: g.z, r: 22, life: 0.9, m: 'hot' });
      for (const f of foes)
        if (!f.t.boss && Math.hypot(f.x - g.x, f.z - g.z) < 20) {
          f.stun = 1.5;
          hurt(f, 30 + S.heat * 12, 'goal', { knock: 12, x: g.x, z: g.z, quiet: true });
        }
      say('done', { n: g.n, need: g.need });
      if (g.n >= g.need) {
        S.bossIn = 5;
        S.goal = null;
        search = null;
        return;
      }
      const old = { x: g.mx, y: g.my };
      nextGoal();
      if (kind === 'caves') shortcut(old, S.goal);
    }
    /** The old machines open a way through the rock, towards the next engine. */
    function shortcut(a, b) {
      const list = [];
      let x = a.x * N + 2;
      let y = a.y * N + 2;
      const tx = b.mx * N + 2;
      const ty = b.my * N + 2;
      for (let i = 0; i < 70 && (x !== tx || y !== ty); i++) {
        if (Math.abs(tx - x) > Math.abs(ty - y)) x += Math.sign(tx - x);
        else y += Math.sign(ty - y);
        for (let q = -1; q < 2; q++) for (let r = -1; r < 2; r++) list.push([x + q, y + r]);
      }
      const hit = world.carve(list);
      if (!hit.size) return;
      S.changed.push(...hit);
      flowKey = '';
      findWay();
      say('open');
    }
    function bossTime(dt) {
      if (!S.bossIn) return;
      S.bossIn -= dt;
      if (S.bossIn > 0) return;
      S.bossIn = 0;
      const t = FOES[W.boss];
      const p = spotNear(9, 16, Math.min(t.r, 1.4), t.big) || { x: player.x + 9, z: player.z };
      S.boss = spawn(W.boss, p.x, p.z, { rise: W.boss === 'matriarch' ? 0 : 1.4 });
      S.boss.t0 = 1;
      S.boss.n = 1;
      S.boss.cd = 2.5;
      say('boss', { name: t.name });
    }
    function bossDown(f) {
      S.sweeps = [];
      S.bolts = [];
      S.warns = [];
      S.arena = null;
      S.ending = 2.4;
      fx('boom', { x: f.x, z: f.z, r: 9, life: 0.8, m: 'hot' });
      for (const o of foes)
        if (!o.dead) {
          o.dead = true;
          fx('pop', { x: o.x, z: o.z, r: o.r, kind: o.kind, life: 0.4 });
        }
      say('bossdown');
    }

    // ================================================================ picking things up, levelling
    function pickups(dt) {
      const p = player;
      const r = PLAYER.pickup * (1 + 0.35 * pas('magnet'));
      for (const g of S.gems) {
        const dx = p.x - g.x;
        const dz = p.z - g.z;
        const d = Math.hypot(dx, dz) || 0.01;
        if (!g.pull && d < r) g.pull = 0.01;
        if (g.pull) {
          g.pull += dt;
          const v = 7 + g.pull * 26;
          g.x += (dx / d) * v * dt;
          g.z += (dz / d) * v * dt;
        }
        if (d < 0.8) {
          g.got = true;
          gain(g.v);
        } else if (d > 70) g.got = true;
      }
      S.gems = S.gems.filter((g) => !g.got);
      for (const q of S.drops) {
        q.t += dt;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        if (d < 2.6 && q.k !== 'crate') {
          q.x += ((p.x - q.x) / (d || 1)) * 9 * dt;
          q.z += ((p.z - q.z) / (d || 1)) * 9 * dt;
        }
        if (d > 1.1 || q.t < 0.25) continue;
        q.got = true;
        if (q.k === 'kit') p.hp = Math.min(p.max, p.hp + 30);
        if (q.k === 'cell') p.power = Math.min(100, p.power + 35);
        if (q.k === 'magnet') for (const g of S.gems) g.pull = 0.3;
        if (q.k === 'crate') S.pending += 1;
        say('pickup', { what: q.k });
      }
      S.drops = S.drops.filter((q) => !q.got);
    }
    function gain(v) {
      S.xp += v;
      let up = false;
      while (S.xp >= xpNeeded(S.level)) {
        S.xp -= xpNeeded(S.level);
        S.level += 1;
        S.pending += 1;
        up = true;
      }
      if (up) say('level');
    }
    S.gain = gain;

    const ready = () =>
      Object.entries(FUSIONS)
        .filter(([, f]) => f.from.every((id) => S.weapons[id] && S.weapons[id].level >= PLAYER.maxLevel))
        .map(([id]) => id);
    S.ready = ready;
    /** Cards to choose from. Each: { type, id, path?, name, info, level } */
    function deal() {
      const held = Object.keys(S.weapons);
      const pool = [];
      const add = (w, card) => pool.push({ w, card });
      for (const id of held) {
        const w = S.weapons[id];
        if (!WEAPONS[id] || w.level >= PLAYER.maxLevel) continue;
        const d = WEAPONS[id];
        // A partner already held makes both halves of a fusion more likely to turn up.
        const pal = Object.values(FUSIONS).some((f) => f.from.includes(id) && f.from.every((x) => S.weapons[x]));
        if (w.level === 2) add(5, { type: 'path', id, name: d.name, a: d.a, b: d.b, level: 3 });
        else add(pal ? 4.5 : 3.2, { type: 'weapon', id, name: d.name, info: w.path ? d[w.path].info : d.info, level: w.level + 1 });
      }
      if (held.length < PLAYER.slots) {
        for (const id of Object.keys(WEAPONS)) {
          if (S.weapons[id]) continue;
          const pal = Object.values(FUSIONS).some((f) => f.from.includes(id) && f.from.some((x) => S.weapons[x]));
          add((held.length < 2 ? 1.6 : 0.8) * (pal ? 1.7 : 1), { type: 'weapon', id, name: WEAPONS[id].name, info: WEAPONS[id].info, level: 1 });
        }
      }
      const mine = Object.keys(S.passives);
      for (const id of Object.keys(PASSIVES)) {
        const l = S.passives[id] || 0;
        if (l >= PLAYER.maxLevel || (!l && mine.length >= PLAYER.passives)) continue;
        add(l ? 1.7 : 0.75, { type: 'passive', id, ...PASSIVES[id], level: l + 1 });
      }
      const out = ready()
        .slice(0, 1)
        .map((id) => ({ type: 'fusion', id, name: FUSIONS[id].name, info: FUSIONS[id].info, from: FUSIONS[id].from }));
      while (out.length < 3 && pool.length) {
        let r = pool.reduce((s, q) => s + q.w, 0) * R();
        const i = pool.findIndex((q) => (r -= q.w) <= 0);
        const { card } = pool.splice(i < 0 ? 0 : i, 1)[0];
        if (card.type === 'path') {
          // The fork takes two of the three places.
          if (out.length > 1) continue;
          for (const path of ['a', 'b']) out.push({ type: 'path', id: card.id, path, name: card[path].name, info: card[path].info, of: card.name, level: 3 });
        } else out.push(card);
      }
      if (!out.length) out.push({ type: 'heal', id: 'heal', name: 'Patch up', info: 'Restores 40 health and fills the lamp' });
      return out;
    }
    function take(card) {
      if (card.type === 'fusion') {
        for (const id of card.from) delete S.weapons[id];
        S.weapons[card.id] = { level: 5, cd: 0.4, fused: true };
        say('fusion', { name: card.name });
      } else if (card.type === 'passive') {
        S.passives[card.id] = (S.passives[card.id] || 0) + 1;
        if (card.id === 'hull') player.hp += 20;
        player.max = maxHp();
      } else if (card.type === 'heal') {
        player.hp = Math.min(player.max, player.hp + 40);
        player.power = 100;
      } else {
        const w = (S.weapons[card.id] = S.weapons[card.id] || { level: 0, cd: 0.4, path: null });
        w.level += 1;
        if (card.path) w.path = card.path;
      }
    }
    S.give = (id, level = 1, path = null) => {
      S.weapons[id] = { level, cd: 0.2, path, fused: !!FUSIONS[id] };
    };
    S.choose = (i) => {
      const card = S.choices && S.choices[i];
      if (!card) return false;
      take(card);
      S.choices = null;
      S.pending -= 1;
      S.state = 'play';
      player.grace = Math.max(player.grace, 0.5);
      return true;
    };
    S.reroll = () => {
      if (!S.choices || S.rerolls <= 0) return false;
      S.rerolls -= 1;
      S.choices = deal();
      return true;
    };

    // ================================================================ the player
    function movePlayer(dt, input) {
      const p = player;
      let { x = 0, z = 0 } = input;
      const l = Math.hypot(x, z);
      if (l > 1) {
        x /= l;
        z /= l;
      }
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.sinceDash += dt;
      if (input.dash && p.dashCd <= 0 && p.dashT <= 0) {
        const a = l > 0.1 ? Math.atan2(x, z) : p.face;
        p.dashX = Math.sin(a);
        p.dashZ = Math.cos(a);
        p.dashT = PLAYER.dash.time;
        p.dashCd = PLAYER.dash.cd * Math.pow(0.85, pas('dash'));
        p.grace = Math.max(p.grace, PLAYER.dash.grace);
        p.sinceDash = 0;
        fx('dash', { x: p.x, z: p.z, a, life: 0.3 });
        say('dash');
        const w = S.weapons.cutter;
        if (w && w.path === 'b') slash(a, WEAPONS.cutter.r[w.level - 1] * area() * 1.15, WEAPONS.cutter.dmg[w.level - 1] * 2.5, 'cutter', true);
      }
      let vx = x * speedOf();
      let vz = z * speedOf();
      if (p.dashT > 0) {
        p.dashT -= dt;
        vx = p.dashX * PLAYER.dash.speed;
        vz = p.dashZ * PLAYER.dash.speed;
        if (pas('dash'))
          within(p.x, p.z, 1.2, (f) => {
            if (f.dashed !== p.dashCd) hurt(f, 9 * pas('dash'), 'dash', { knock: 9 });
          });
      }
      if (S.wind) {
        vx += S.wind.x;
        vz += S.wind.z;
      }
      if (kind === 'station') {
        const h = hole(p.x, p.z, 4.2);
        if (h) {
          const pull = 3.4 * (1 - h.d / 4.6);
          vx += h.dx * pull;
          vz += h.dz * pull;
          if (h.d < U * 0.95) hurtPlayer(7);
        }
      }
      // Short steps, so a dash can't jump through a wall.
      const n = Math.max(1, Math.ceil((Math.hypot(vx, vz) * dt) / 0.3));
      const x0 = p.x;
      const z0 = p.z;
      for (let i = 0; i < n; i++) {
        if (fits(p.x + (vx * dt) / n, p.z, PLAYER.r)) p.x += (vx * dt) / n;
        if (fits(p.x, p.z + (vz * dt) / n, PLAYER.r)) p.z += (vz * dt) / n;
      }
      if (S.arena) {
        const dx = p.x - S.arena.x;
        const dz = p.z - S.arena.z;
        const d = Math.hypot(dx, dz);
        if (d > S.arena.r - 0.5) {
          const k = (S.arena.r - 0.6) / d;
          if (fits(S.arena.x + dx * k, S.arena.z + dz * k, PLAYER.r)) {
            p.x = S.arena.x + dx * k;
            p.z = S.arena.z + dz * k;
          } else {
            p.x = x0;
            p.z = z0;
          }
          hurtPlayer(6);
        }
      }
      const k = Math.min(1, dt * 12);
      p.vx += ((p.x - x0) / dt - p.vx) * k;
      p.vz += ((p.z - z0) / dt - p.vz) * k;
      p.walk += Math.hypot(p.x - x0, p.z - z0);
      if (l > 0.1) p.face += wrap(Math.atan2(x, z) - p.face) * Math.min(1, dt * 11);
      p.grace = Math.max(0, p.grace - dt);
      p.hurt = Math.max(0, p.hurt - dt);
      if (pas('repair')) p.hp = Math.min(p.max, p.hp + 0.4 * pas('repair') * dt);
      p.power = Math.max(0, p.power - ((100 / PLAYER.lamp.life) * (wx === 'ash' ? 1.6 : 1) * dt) / (1 + 0.25 * pas('cell')));
      if (p.power < 20 && !p.low) {
        p.low = true;
        say('lowpower');
      } else if (p.power > 40) p.low = false;
    }

    function skies(dt) {
      if (wx === 'dust') {
        const a = S.time * 0.13 + seed;
        const gust = 0.9 + 0.9 * Math.max(0, Math.sin(S.time * 0.55));
        S.wind = { x: Math.sin(a) * gust, z: Math.cos(a) * gust };
      }
      if (wx === 'acid') {
        // Twelve seconds of downpour every forty, with three seconds of warning.
        const t = S.time % 40;
        const was = S.acid;
        S.acid = t > 28 ? 2 : t > 25 ? 1 : 0;
        if (S.acid !== was && S.acid) say(S.acid === 1 ? 'acidsoon' : 'acid');
        S.shelter = S.acid === 2 && sheltered(player.x, player.z);
        if (S.acid === 2 && !S.shelter) {
          player.hp -= 3.2 * dt;
          player.hurt = Math.max(player.hurt, 0.05);
          if (player.hp <= 0) die();
        }
      }
    }
    function sheltered(x, z) {
      const cx = Math.floor(x / U);
      const cz = Math.floor(z / U);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (world.code(cx + i, cz + j) === 1) return true;
      return false;
    }

    S.step = (dt, input = {}) => {
      if (S.state !== 'play') return;
      S.events.length = 0;
      S.time += dt;
      const minutes = S.time / 60;
      S.heat =
        minutes * (0.85 + tier * 0.1) +
        (S.goal ? S.goal.n : W.goal.need) * 0.7 +
        tier * 1.1 +
        S.hunted * PLAYER.linger.heat +
        Math.max(0, minutes - PLAYER.late) ** 2 * 0.5;
      for (const e of S.fx) e.t += dt;
      S.fx = S.fx.filter((e) => e.t < e.life);
      for (const n of S.nums) n.t += dt;
      S.nums = S.nums.filter((n) => n.t < 0.6);
      if (S.ending) {
        S.ending -= dt;
        player.grace = 1;
        movePlayer(dt, input);
        for (const g of S.gems) g.pull = g.pull || 0.2;
        pickups(dt);
        S.pending = 0;
        if (S.ending <= 0) {
          S.state = 'won';
          say('won');
        }
        for (let i = foes.length - 1; i >= 0; i--) if (foes[i].dead) foes.splice(i, 1);
        return;
      }
      if (!S.goal && !S.boss && !S.bossIn) nextGoal();
      skies(dt);
      movePlayer(dt, input);
      if (S.state !== 'play') return;
      world.scout(Math.floor(player.x / M), Math.floor(player.z / M));
      flood();
      waking();
      lingering(dt);
      guide(dt);
      landmarks(dt);
      bossTime(dt);
      director(dt);
      updateFoes(dt);
      updateWeapons(dt);
      updateShots(dt);
      updateZones(dt);
      pickups(dt);
      if (S.pending > 0 && S.state === 'play' && !S.ending) {
        S.state = 'levelup';
        S.choices = deal();
      }
    };

    if (carry) {
      Object.assign(S, {
        weapons: carry.weapons,
        passives: carry.passives,
        level: carry.level,
        xp: carry.xp,
        kills: carry.kills,
        rerolls: carry.rerolls + 1,
        dealt: carry.dealt,
      });
      player.max = maxHp();
      player.hp = Math.min(player.max, carry.hp + player.max * 0.5);
    } else S.give('rivet');
    while (world.scout(Math.floor(player.x / M), Math.floor(player.z / M)));
    flood();
    return S;
  }

  /** What a finished world hands to the next one on the Climb. */
  const carryFrom = (S) => ({
    weapons: S.weapons,
    passives: S.passives,
    level: S.level,
    xp: S.xp,
    kills: S.kills,
    rerolls: S.rerolls,
    dealt: S.dealt,
    hp: S.player.hp,
  });

  G.LastLightSim = { create, carryFrom };
  if (typeof module !== 'undefined') module.exports = G.LastLightSim;
})(typeof window !== 'undefined' ? window : globalThis);
