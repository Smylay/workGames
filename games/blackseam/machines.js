// Blackseam machines: everything in a level that you press, pull, shoot, push or ride, and what it sets off. Plain JS with
// no DOM, like the rest of the rules; levels.js reads the lists out of a level and sim.js calls in here.
//
// Machines talk through signals: a signal is a name that is on or off. A button or a plate turns on the signal with its own
// id, and gates, lifts, pools and the rest wait for the signal in their `on`. In between can sit a puzzle, which watches
// several things and turns on its `out` signal once it is solved:
//   order: [ids]         press these buttons in this order; a wrong one starts it over
//   all: [signals]       everything on at once
//   set: { id: value }   dials at the right face, levers up (1) or down (0)
//   wires: { lever: [signals] }   each lever flips those signals; solved when every one of them is on (start: ones already on)
//   enter: [x0, y0, x1, y1]       the player walks in (z: and stands at least this high)
//   clear: [x0, y0, x1, y1]       nothing is left alive in there, once `after` is on
//   taken: 'crimson'     the key is picked up         boss: 0.5   the boss is down to this share of its health
// A solved puzzle stays solved and its buttons lock, so nothing the player does can undo it. A button with a `time` turns
// itself off again, but a gate it holds open stays open for good once the player has been through.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.makeMachines = function makeMachines(sim, host) {
    const { L, player: p, snd, fx, msg } = sim;
    const { w, flo, cei, hazard, bed, solid, doors, doorAt } = L;
    const TIC = 1 / BS.TICRATE;
    const signals = {};
    const kept = {}; // signals that may not go off again
    const byId = {};
    for (const q of L.panels) if (q.id) byId[q.id] = q;
    const on = (name) => !!signals[name];
    const inside = (e, r) => e.x >= r.x0 && e.x < r.x1 + 1 && e.y >= r.y0 && e.y < r.y1 + 1;
    const rect = (r) => ({ x0: r[0], y0: r[1], x1: r[2], y1: r[3] });
    const midOf = (q) => [(q.x0 + q.x1 + 1) / 2, (q.y0 + q.y1 + 1) / 2];
    function set(name, value) {
      if (!name || on(name) === value || (!value && kept[name])) return;
      signals[name] = value;
    }

    // ------------------------------------------------------------------ puzzles
    const puzzles = L.puzzles.map((q) => ({ ...q, solved: false, step: 0, wait: 0, lamps: q.wires ? [...new Set(Object.values(q.wires).flat())] : null }));
    for (const q of puzzles) for (const s of q.start || []) signals[s] = true;
    /** The puzzle a panel belongs to, if any. */
    const partOf = (id) => puzzles.find((q) => (q.order && q.order.includes(id)) || (q.set && id in q.set) || (q.wires && id in q.wires));
    function solve(q) {
      q.solved = true;
      signals[q.out] = kept[q.out] = true;
      for (const id of [...(q.order || []), ...Object.keys(q.set || {}), ...Object.keys(q.wires || {})]) if (byId[id]) byId[id].locked = true;
      for (const s of q.lamps || []) kept[s] = true;
      if (q.quiet) return;
      snd('solved');
      if (q.say) msg(q.say, 150);
    }
    function tickPuzzles() {
      for (const q of puzzles) {
        if (q.solved) continue;
        let done = false;
        if (q.all) done = q.all.every(on);
        else if (q.set) done = Object.entries(q.set).every(([id, v]) => byId[id].state === v);
        else if (q.wires) done = q.lamps.every(on);
        else if (q.enter) done = !p.dead && inside(p, rect(q.enter)) && p.z >= (q.z === undefined ? -99 : q.z);
        else if (q.taken) done = !!p.keys[q.taken];
        else if (q.boss) done = sim.monsters.some((m) => m.def.boss && m.hp <= m.def.hp * q.boss);
        else if (q.clear) {
          // give whatever was let out a moment to step into the room
          if (q.after && !on(q.after)) continue;
          if (++q.wait < 30) continue;
          const r = rect(q.clear);
          done = !sim.monsters.some((m) => !m.dead && inside(m, r));
        }
        if (done) solve(q);
      }
    }

    // ------------------------------------------------------------------ panels
    const at = (q) => [(q.front % w) + 0.5, ((q.front / w) | 0) + 0.5];
    function press(q) {
      const [x, y] = at(q);
      if (q.kind === 'note') {
        msg(q.text, 260, true);
        snd('note');
        return;
      }
      if (q.kind === 'sign') return;
      if (q.kind === 'target') {
        msg('Out of reach of a hand. Not of a bullet.');
        return;
      }
      if (q.locked) {
        snd('locked', x, y);
        return;
      }
      const puzzle = partOf(q.id);
      if (q.kind === 'dial') {
        q.state = (q.state + 1) % q.n;
        snd('dial', x, y);
      } else if (q.kind === 'lever') {
        q.state = q.state ? 0 : 1;
        snd('lever', x, y);
        if (puzzle && puzzle.wires) for (const s of puzzle.wires[q.id]) signals[s] = !signals[s];
        else set(q.id, !!q.state);
      } else if (puzzle && puzzle.order) {
        if (q.state) return;
        q.state = 1;
        if (puzzle.order[puzzle.step] === q.id) {
          puzzle.step++;
          snd('button', x, y, puzzle.step);
          if (puzzle.step === puzzle.order.length) solve(puzzle);
        } else {
          puzzle.step = 0;
          for (const id of puzzle.order) byId[id].state = 0;
          snd('buzz', x, y);
          msg(puzzle.wrong || 'Wrong. It all resets.');
        }
      } else if (!q.state || q.time) {
        q.state = 1;
        q.left = Math.round(q.time * BS.TICRATE);
        set(q.id, true);
        if (!q.time) kept[q.id] = q.locked = true;
        snd(q.kind === 'plunger' ? 'plunger' : 'button', x, y, 1);
      }
    }
    /** The panel in `cell`, if the last ray cast struck the side it is on. */
    function struck(cell) {
      const q = L.panelAt[cell] ? L.panels[L.panelAt[cell] - 1] : null;
      return q && cell + sim.ray.nx + sim.ray.ny * w === q.front ? q : null;
    }
    /** Use whatever is on the wall in `cell`, reached for at height z. Returns true if there was something. */
    function use(cell, z) {
      const q = struck(cell);
      if (!q || z < q.z - 0.1 || z > q.z + 1.1) return false;
      press(q);
      return true;
    }
    /** A shot or a blast hit the wall in `cell` at height z. */
    function shot(cell, z) {
      const q = struck(cell);
      if (q && z >= q.z && z <= q.z + 1) ring(q);
    }
    function ring(q) {
      if (q.kind !== 'target' || q.state) return;
      q.state = 1;
      q.locked = true;
      kept[q.id] = true;
      signals[q.id] = true;
      const [x, y] = at(q);
      snd('gong', x, y);
      fx('gong', x, y, q.z + 0.5, {});
    }
    function tickPanels() {
      for (const q of L.panels) {
        if (!q.left) continue;
        if (kept[q.id]) {
          q.left = 0;
          q.locked = true;
          continue;
        }
        q.left--;
        if (q.left % 35 === 0 && q.left > 0) snd('tick', null, null, q.left <= 105 ? 1 : 0);
        if (q.left > 0) continue;
        q.state = 0;
        signals[q.id] = false;
        const [x, y] = at(q);
        snd('buzz', x, y);
      }
    }

    // ------------------------------------------------------------------ gates and cracked walls
    function tickGates() {
      for (const g of L.gates) {
        const d = g.door;
        const wants = (g.on && on(g.on)) || (g.open && !(g.shut && on(g.shut)));
        const x = d.x + 0.5;
        const y = d.y + 0.5;
        if (wants && d.open < 1) {
          if (d.open === 0) {
            snd('gate', x, y);
            // whatever was shut in behind it comes out looking for you
            if (g.hidden) for (const m of sim.monsters) if (!m.dead && Math.hypot(m.x - x, m.y - y) < 5) m.alerted = true;
          }
          d.open = Math.min(1, d.open + 1 / 24);
        } else if (!wants && d.open > 0 && !host.thingInCell(d.x, d.y)) {
          if (d.open === 1) snd('gate', x, y);
          d.open = Math.max(0, d.open - 1 / 14);
          if (d.open === 0) snd('doorshut', x, y);
        }
        // made it through in time: it stays open
        if (d.open >= 0.8 && g.on && !kept[g.on] && on(g.on) && p.cellIndex === d.cell) {
          kept[g.on] = true;
          msg('It locks open behind you.');
        }
      }
      for (const c of L.cracks) if (c.on && on(c.on) && c.door.open < 1) collapse(c.door, true);
    }
    function collapse(d, bang) {
      d.open = 1;
      const f = flo[d.cell];
      fx('rubble', d.x + 0.5, d.y + 0.5, f + 0.5, { axis: d.axis });
      snd('rubble', d.x + 0.5, d.y + 0.5);
      if (bang) {
        fx('boom', d.x + 0.5, d.y + 0.5, f + 0.5, { r: 1.6 });
        snd('boom', d.x + 0.5, d.y + 0.5);
      }
      for (const m of sim.monsters) if (!m.dead && Math.hypot(m.x - d.x - 0.5, m.y - d.y - 0.5) < 5) m.alerted = true;
    }
    /** A blast went off at (x, y, z): cracked walls close by come down, and targets ring. */
    function blast(x, y, z, r) {
      for (const c of L.cracks) {
        const d = c.door;
        if (d.open >= 1 || c.on) continue;
        const f = flo[d.cell];
        const dx = d.x + 0.5 - x;
        const dy = d.y + 0.5 - y;
        const far = Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dy) - 0.5));
        if (far > r * 0.6 || z < f - 0.8 || z > f + 1.8) continue;
        const l = Math.hypot(dx, dy) || 1;
        sim.cast(x, y, Math.min(f + 0.9, Math.max(f + 0.1, z)), dx / l, dy / l, 0, l);
        if (l < 0.6 || sim.ray.cell === d.cell) collapse(d, false);
      }
      for (const q of L.panels) {
        if (q.kind !== 'target' || q.state) continue;
        const [fx0, fy0] = at(q);
        if (Math.hypot(fx0 - x, fy0 - y, q.z + 0.5 - z) < r && sim.sees(x, y, z, fx0, fy0, q.z + 0.5)) ring(q);
      }
    }

    // ------------------------------------------------------------------ lifts: a block of floor that moves. With no signal it
    // rises when stepped on and comes back when left; with one it goes over when the signal comes on, and stays.
    function tickLifts() {
      for (const lf of L.lifts) {
        lf.pz = lf.z;
        const go = lf.speed * TIC;
        if (lf.on) {
          const want = on(lf.on) !== lf.down ? lf.hi : lf.lo;
          if (lf.z === want) continue;
          if (lf.dir === 0) snd('lift', ...midOf(lf));
          lf.dir = Math.sign(want - lf.z);
          lf.z += lf.dir * Math.min(go, Math.abs(want - lf.z));
          if (Math.abs(lf.z - want) < 1e-6) {
            lf.z = want;
            lf.dir = 0;
            snd('doorshut', ...midOf(lf));
          }
        } else {
          const onIt = (e) => !e.dead && e.x > lf.x0 - e.r * 0.5 && e.x < lf.x1 + 1 + e.r * 0.5 && e.y > lf.y0 - e.r * 0.5 && e.y < lf.y1 + 1 + e.r * 0.5 && e.z > lf.z - 0.1 && e.z < lf.z + 0.3;
          const rider = onIt(p) || sim.monsters.some(onIt);
          if (lf.dir === 0) {
            lf.timer = lf.z === lf.lo ? (rider ? lf.timer + 1 : 0) : rider ? 0 : lf.timer + 1;
            if (lf.timer > (lf.z === lf.lo ? 8 : 50)) {
              lf.dir = lf.z === lf.lo ? 1 : -1;
              lf.timer = 0;
              snd('lift', ...midOf(lf));
            }
          } else {
            lf.z += lf.dir * go;
            if (lf.z >= lf.hi || lf.z <= lf.lo) {
              lf.z = lf.dir > 0 ? lf.hi : lf.lo;
              lf.dir = 0;
              snd('doorshut', ...midOf(lf));
            }
          }
        }
        for (const i of lf.cells) {
          flo[i] = lf.z;
          if (lf.wet) hazard[i] = lf.z > lf.lo + 0.08 ? 0 : lf.wet === 'slag' ? 1 : 2;
        }
      }
    }

    // ------------------------------------------------------------------ pools that drain away, or rise
    function tickPools() {
      for (const q of L.pools) {
        q.pz = q.z;
        const full = q.on ? on(q.on) === q.fills : !q.fills;
        const want = full ? q.hi : q.lo;
        if (q.z === want) continue;
        if (!q.moving) {
          q.moving = true;
          snd('drain', ...midOf(q));
        }
        const go = Math.min(q.speed * TIC, Math.abs(want - q.z));
        q.z += Math.sign(want - q.z) * go;
        if (Math.abs(q.z - want) < 1e-6) {
          q.z = want;
          q.moving = false;
        }
        for (const i of q.cells) {
          flo[i] = Math.max(bed[i], q.z);
          hazard[i] = q.z > bed[i] + 0.01 ? q.hz : 0;
        }
      }
    }

    // ------------------------------------------------------------------ crushers: up, down with a bang, a moment, slowly up again
    const DROP = 0.16;
    const HOLD = 0.3;
    const RISE = 1.1;
    function tickCrushers() {
      for (const q of L.crushers) {
        q.pk = q.k;
        if (q.hit > 0) q.hit--;
        if (q.stop && on(q.stop) && q.k === 0) continue;
        q.t += TIC;
        const t = q.t - q.wait;
        const k = t < 0 ? 0 : t < DROP ? t / DROP : t < DROP + HOLD ? 1 : Math.max(0, 1 - (t - DROP - HOLD) / RISE);
        if (k === 1 && q.k < 1) {
          snd('stamp', ...midOf(q));
          fx('stamp', midOf(q)[0], midOf(q)[1], q.bottom, { r: Math.max(q.x1 - q.x0, q.y1 - q.y0) / 2 + 0.6 });
        }
        q.k = k;
        if (t >= DROP + HOLD + RISE) q.t = 0;
        const z = q.top + (q.bottom - q.top) * k;
        for (const i of q.cells) cei[i] = z;
        if (t < 0 || t > DROP + HOLD) continue;
        const under = (e) => e.x > q.x0 - e.r * 0.5 && e.x < q.x1 + 1 + e.r * 0.5 && e.y > q.y0 - e.r * 0.5 && e.y < q.y1 + 1 + e.r * 0.5 && e.z + e.tall > z + 0.02 && e.z < q.top;
        if (!p.dead && !q.hit && under(p)) {
          q.hit = 40;
          host.hurtPlayer(40, null, null, 'the stamps');
        }
        for (const m of sim.monsters) if (!m.dead && under(m)) BS.ai.damage(sim, m, 500, m.x, m.y, z, true);
      }
    }
    /** How long, in seconds, a crusher will stay up from now (0 if it is not up). For the test bot and the lamp over it. */
    const stayUp = (q) => (q.stop && on(q.stop) ? 99 : q.k > 0 ? 0 : Math.max(0, q.wait - q.t));

    // ------------------------------------------------------------------ belts, updraughts, tubs, plates and hanging skips
    const FALL = BS.MOVE.gravity * TIC * TIC;
    function carry(e) {
      const i = sim.cellOf(e.x, e.y);
      if (e.z > flo[i] + 0.05) return;
      for (const q of L.belts) if (inside(e, q) && !(q.stop && on(q.stop))) host.moveEntity(e, q.dx * q.speed * TIC, q.dy * q.speed * TIC);
      for (const q of L.vents) {
        if (!inside(e, q) || (q.on && !on(q.on))) continue;
        e.vz = Math.sqrt(2 * FALL * (q.up + 0.3));
        e.ground = false;
        if (e === p) {
          e.vx *= 0.2;
          e.vy *= 0.2;
          e.air = 9;
        }
        snd('vent', e.x, e.y);
        fx('gust', e.x, e.y, flo[i], {});
      }
    }
    const tubs = sim.decor.filter((d) => d.rail);
    /** The player walks into a tub: it rolls along its rails if pushed that way. Returns how far they may step, or null. */
    function push(dx, dy) {
      for (const d of tubs) {
        const { rail } = d;
        const along = rail.ux ? dx * rail.ux : dy * rail.uy;
        if (!along || Math.abs(p.z - d.z) > 0.3) continue;
        const gap = rail.ux ? (d.x - p.x) * Math.sign(dx) : (d.y - p.y) * Math.sign(dy);
        const off = rail.ux ? Math.abs(d.y - p.y) : Math.abs(d.x - p.x);
        if (gap <= 0 || off > 0.36 || gap > p.r + d.r + Math.abs(dx + dy) + 0.02) continue;
        const go = Math.min(1.9 * TIC, Math.abs(dx + dy));
        const t = Math.min(rail.len, Math.max(0, rail.t + Math.sign(along) * go));
        const nx = rail.x + rail.ux * t;
        const ny = rail.y + rail.uy * t;
        if (t === rail.t || sim.monsters.some((m) => !m.dead && Math.hypot(m.x - nx, m.y - ny) < m.r + d.r && Math.abs(m.z - d.z) < 0.6)) continue;
        rail.t = t;
        d.x = nx;
        d.y = ny;
        if (sim.tics % 9 === 0) snd('roll', d.x, d.y);
        const room = Math.sqrt((p.r + d.r) ** 2 - off * off); // two round things: off to one side they sit closer
        const far = (rail.ux ? Math.abs(d.x - p.x) : Math.abs(d.y - p.y)) - room - 1e-3;
        return Math.sign(dx + dy) * Math.min(Math.abs(dx + dy), Math.max(0, far));
      }
      return null;
    }
    function tickPlates() {
      for (const q of L.plates) {
        const x = q.at[0] + 0.5;
        const y = q.at[1] + 0.5;
        const z = flo[q.cell];
        const presses = (e) => !e.dead && !e.gone && Math.abs(e.x - x) < 0.5 && Math.abs(e.y - y) < 0.5 && e.z < z + 0.08;
        const down = presses(p) || tubs.some(presses) || sim.monsters.some((m) => m.def.how !== 'fly' && presses(m));
        if (down !== q.down) snd(down ? 'plate' : 'plateup', x, y);
        q.down = down;
        set(q.id, down);
      }
    }
    function tickSkips() {
      for (const q of L.skips) {
        if (q.fallen > 1 || !on(q.on)) continue;
        if (!q.fallen) {
          q.fallen = 1;
          q.vz = 0;
          snd('chain', q.x + 0.5, q.y + 0.5);
        }
        q.vz += BS.MOVE.gravity * TIC;
        q.z -= q.vz * TIC;
        const f = flo[q.y * w + q.x];
        if (q.z > f) continue;
        q.z = f;
        q.fallen = 2;
        const x = q.x + 0.5;
        const y = q.y + 0.5;
        snd('stamp', x, y);
        snd('boom', x, y);
        fx('boom', x, y, f + 0.3, { r: q.r });
        fx('rubble', x, y, f + 0.4, { axis: 0 });
        for (const m of sim.monsters) {
          if (m.dead || Math.hypot(m.x - x, m.y - y) > q.r + m.r || Math.abs(m.z - f) > 1.2) continue;
          BS.ai.damage(sim, m, q.dmg, x, y, f + 1, true);
          if (!m.dead) {
            m.state = 'pain'; // knocked silly
            m.painT = 90;
          }
        }
        if (!p.dead && Math.hypot(p.x - x, p.y - y) < q.r + p.r && Math.abs(p.z - f) < 1) host.hurtPlayer(30, x, y, 'a falling skip');
      }
    }

    // ------------------------------------------------------------------ a tic, in two halves: what moves the floor comes
    // before the player moves, and what the player set off comes after
    function before() {
      tickLifts();
      tickPools();
      tickCrushers();
      tickGates();
    }
    function after() {
      if (!p.dead && p.ground) carry(p);
      if (L.belts.length || L.vents.length) for (const m of sim.monsters) if (!m.dead && m.ground && m.def.how !== 'fly' && !m.def.boss) carry(m);
      tickPlates();
      tickPanels();
      tickPuzzles();
      tickSkips();
    }
    const stuckDoor = (d) => {
      const g = L.gates.find((q) => q.door === d);
      return (g && g.say) || 'It will not budge. Something else works it.';
    };
    return { before, after, use, shot, blast, push, on, stayUp, stuckDoor, puzzles, partOf, byId, signals, solidAt: (i) => solid[i] === 2 && doors[doorAt[i] - 1] };
  };
})(typeof window !== 'undefined' ? window.WorkGames : (globalThis.WorkGames = globalThis.WorkGames || {}));
