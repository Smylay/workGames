// How Brinkhold looks: places the painted pictures of atlas.js, and lights and moves them. It only reads the game's state.
// The rules are in sim.js, the controls and the frame loop in game.js. Pictures: dev/art/brink.cjs.
WorkGames.holdLook = ({ B, pen, glow, circle, hash, clamp, lerp, hexA, ACCENT, RES_INFO, canyonTry }) => {
  const { C, GW, GH, SKY, ROCK, WORLD_W, GROUND_Y, BOTTOM_Y, STONE, OPEN, AIR, VOID, RUBBLE } = B;
  const { put, turn } = pen;
  const W = GW * C;
  const smooth = (a, b, v) => {
    const k = clamp((v - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };

  // ================================================================ rooms and guns
  // Where each barrel turns, from the room's top left corner, and how far the mount lets it turn.
  const PIVOT = {
    autocannon: [19, 19], pointdef: [21, 19], flak: [20, 19], heavyflak: [40, 40], howitzer: [36, 40], breaker: [36, 40], twincannon: [19, 40], mortar: [20, 23],
    buster: [36, 42], railgun: [26, 40], lance: [28, 40], incendiary: [20, 23], emp: [15, 40], arc: [28, 40], missile: [19, 40], cluster: [19, 40],
  };
  const SWING = { missile: [-1.25, -0.35], cluster: [-1.25, -0.35], mortar: [-1.5, -0.95], incendiary: [-1.5, -0.95], emp: [-1.1, 0.7], arc: [-1.1, 0.7] };
  const CHARGE = { railgun: '#c8ff7a', lance: '#7af0ff', emp: '#6ff3ff', arc: '#b99cff' };
  const RODS = ['whip', 'derrick', 'net'];
  /** Where the line leaves each rod, from the arm's top left corner. b: how far the whip bends (0 to 3). */
  const rodTip = (kind, b) => (kind === 'whip' ? [124 - 2 * b, -30 + (40 * b) / 3] : kind === 'derrick' ? [124, -34] : [100, -32]);
  /** Every grapple arm gets one of the three rods for good: worked out from its number, so a saved siege keeps it. */
  const rodOf = (seed, id) => RODS[Math.floor(hash(id * 7 + 3, (seed | 0) + 41) * 3) % 3];

  /** A picture that has a dark twin: the dark one first, then the lit one as strong as the power is. */
  function lights(t, id, x, y, lit, z) {
    if (!pen.has(id + '.off')) return put(t, id, x, y, 1, 1, z); // nothing on it lights up
    if (lit < 0.97) put(t, id + '.off', x, y, 1, 1, z);
    if (lit > 0.12) put(t, id, x, y, lit < 0.97 ? lit : 1, 1, z);
  }

  function gun(t, type, x, y, o) {
    lights(t, 'g.' + type, x, y, o.lit, o.z);
    const [px, py] = PIVOT[type];
    const lim = SWING[type];
    const ang = lim ? clamp(o.ang, lim[0], lim[1]) : o.ang;
    const id = `b.${type}${o.loaded && pen.has(`b.${type}.on`) ? '.on' : ''}`;
    const f = pen.frame(id);
    const tip = f.dx + f.dw - 3;
    t.save();
    t.translate(x + px, y + py);
    t.rotate(ang);
    t.translate(-o.recoil * Math.min(9, tip * 0.16), 0);
    if (o.lit < 0.97 && pen.has(id + '.off')) put(t, id + '.off', 0, 0, 1, 1, o.z);
    if (o.lit > 0.12 || !pen.has(id + '.off')) put(t, id, 0, 0, o.lit < 0.97 && pen.has(id + '.off') ? o.lit : 1, 1, o.z);
    const col = CHARGE[type];
    if (col && o.lit > 0.2) {
      const k = o.charge * o.lit;
      for (let i = 0; i < 4; i++) glow(t, tip * (0.3 + i * 0.2), 0, 7 + 7 * k, col, 0.12 + 0.5 * k * (0.8 + 0.2 * Math.sin(o.t * 9 + i)));
      glow(t, tip, 0, 9 + 15 * k, col, 0.15 + 0.7 * k);
      if (type === 'arc' && k > 0.25) {
        t.strokeStyle = hexA('#e0d2ff', 0.7 * k);
        t.lineWidth = 1;
        t.beginPath();
        const seed = Math.floor(o.t * 18);
        for (let i = 0; i <= 5; i++) t[i ? 'lineTo' : 'moveTo'](tip * (0.35 + i * 0.13), (hash(seed, i) - 0.5) * 16);
        t.stroke();
      }
    }
    if (type === 'incendiary' && o.lit > 0.2) glow(t, tip + 2, 0, 6 + 2 * Math.sin(o.t * 17), '#ff8a3a', 0.9 * o.lit);
    if (o.recoil > 0.55 && !col) {
      // the shot leaves in a tongue of fire
      const k = (o.recoil - 0.55) / 0.45;
      const big = Math.min(22, 8 + tip * 0.22);
      glow(t, tip + big * 0.6, 0, big * 2.4, '#ffb35a', k);
      pen.blast(t, type.length, 0.02 + (1 - k) * 0.3, tip + big * 0.9, 0, big, 0, Math.min(1, k * 1.6));
    }
    t.restore();
    if (pen.has('f.' + type)) lights(t, 'f.' + type, x, y, o.lit, o.z);
  }

  function rod(t, x, y, o) {
    const hk = o.hook;
    const kind = o.rod || 'whip';
    const b = hk ? hk.bend || 0 : 0;
    lights(t, kind === 'whip' ? 'rod.whip.' + Math.round(b) : 'rod.' + kind, x, y, o.lit, o.z);
    const [tx, ty] = rodTip(kind, Math.round(b));
    const hx = hk ? hk.x : x + tx;
    const hy = hk ? hk.y : y + ty + 12;
    t.strokeStyle = '#b9b09a';
    t.lineWidth = kind === 'whip' ? 0.8 : 1.4;
    t.beginPath();
    t.moveTo(x + tx, y + ty);
    // slack while the end drifts, tight while something is on it
    const far = Math.hypot(hx - x - tx, hy - y - ty);
    t.quadraticCurveTo((x + tx + hx) / 2, (y + ty + hy) / 2 + (hk && hk.carrying ? 0 : Math.min(60, far * 0.16)), hx, hy);
    t.stroke();
    put(t, 'end.' + kind, hx, hy, 1, 1, o.z);
    if (kind === 'whip') glow(t, hx, hy + 4, 9 + 2 * Math.sin(o.t * 3), '#b9cf6a', 0.6);
  }

  const wave = (t, a, b = 0) => 0.5 + 0.5 * Math.sin(t * a + b);
  /** What moves or flickers in a room, over its picture. p: the power (0 to 1). */
  const LIVE = {
    core(t, x, y, w, hh, o, p) {
      glow(t, x + 40, y + 38, 26 + 8 * wave(o.t, 2.2), '#8fe0df', p * (0.35 + 0.25 * wave(o.t, 2.2)));
      if (Math.sin(o.t * 3) > 0.2) glow(t, x + w - 12, y + 10, 8, '#ff5a46', 0.7);
    },
    geo: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.68, 26, '#ff8a3a', p * (0.22 + 0.2 * wave(o.t, 5))),
    geoplant(t, x, y, w, hh, o, p) {
      turn(t, 'p.turbine', x + 84, y + 42, o.t * (p > 0.3 ? 4 * p : 0), 1, 1, false, 0, 0, o.z);
      glow(t, x + 34, y + hh * 0.66, 30, '#ff8a3a', p * (0.22 + 0.2 * wave(o.t, 5)));
    },
    condenser(t, x, y, w, hh, o, p) {
      const k = (o.t * 0.8) % 1;
      if (p > 0.2) t.fillStyle = `rgba(170,220,222,${1 - k * 0.5})`, t.fillRect(x + 24, y + 17 + k * k * 10, 1.4, 3);
    },
    fogcol(t, x, y, w, hh, o, p) {
      if (p <= 0.2) return;
      t.fillStyle = 'rgba(170,220,222,0.8)';
      for (let i = 0; i < 3; i++) {
        const k = (o.t * 0.6 + i / 3) % 1;
        t.fillRect(x + 24 + i * 9, y + hh * (0.2 + 0.62 * k * k), 1.4, 4);
      }
    },
    farm: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.45, w * 0.5, '#b8cf7a', p * (0.1 + 0.05 * wave(o.t, 1.3))),
    hydro: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.45, w * 0.5, '#8fcf9a', p * (0.1 + 0.05 * wave(o.t, 1.4))),
    mine: (t, x, y, w, hh, o, p) => put(t, 'p.hoist', x + 20, y + 24 + (hh - 50) * wave(p > 0.3 ? o.t : 0, 1.4), 1, 1, o.z),
    foundry: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.4, y + hh * 0.6, 34, '#ff8a3a', p * (0.2 + 0.22 * wave(o.t, 3.1))),
    smelter(t, x, y, w, hh, o, p) {
      glow(t, x + 106, y + 48, 30, '#ff9a4a', p * (0.3 + 0.25 * wave(o.t, 5)));
      glow(t, x + 40, y + hh * 0.6, 34, '#ff8a3a', p * (0.2 + 0.2 * wave(o.t, 3.1)));
    },
    refinery: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.62, 34, '#ff8a3a', p * (0.16 + 0.18 * wave(o.t, 2.7))),
    reclaimer: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.62, y + hh * 0.6, 24, '#ffb35a', p * 0.4 * (Math.sin(o.t * 21) > 0.5 ? 1 : 0.2)),
    missilefab: (t, x, y, w, hh, o, p) => glow(t, x + w - 10, y + 10, 9, '#ff5a46', p * (Math.sin(o.t * 4) > 0 ? 0.9 : 0.2)),
    lab: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.42, 28, '#69b9ba', p * (0.12 + 0.14 * hash(Math.floor(o.t * 5), 3))),
    institute: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.42, 40, '#b48cff', p * (0.1 + 0.12 * wave(o.t, 1.6))),
    reactor: (t, x, y, w, hh, o, p) => glow(t, x + 60, y + 56, 40 + 10 * wave(o.t, 2), '#8fe0df', p * (0.3 + 0.3 * wave(o.t, 2))),
    shieldproj(t, x, y, w, hh, o, p) {
      const k = clamp(o.charge, 0, 1);
      glow(t, x + 40, y + 38, 14 + 26 * k, '#6fd8ff', p * (0.25 + 0.55 * k));
      t.strokeStyle = hexA('#bff4ff', 0.6 * p * (0.3 + 0.7 * k));
      t.lineWidth = 1.2;
      for (let i = 0; i < 2; i++) {
        const a = o.t * 0.9 * p + i * Math.PI;
        t.beginPath();
        t.arc(x + 40, y + 38, 15, a, a + 1.9);
        t.stroke();
      }
    },
    battery(t, x, y, w, hh, o, p) {
      for (let i = 0; i < 4; i++) {
        const k = clamp(o.charge * 4 - i, 0, 1);
        if (k > 0) glow(t, x + 11.5 + i * 17, y + 58 - 19 * k, 15, '#8fe0c0', p * k * 0.55), (t.fillStyle = hexA('#a8f0d8', 0.45 * p)), t.fillRect(x + 8 + i * 17 + 3, y + 58 - 38 * k, 7, 38 * k);
      }
    },
    assembly(t, x, y, w, hh, o, p) {
      const run = p > 0.3 ? o.t * p : 0;
      for (let i = 0; i < 4; i++) put(t, 'p.part', x + 14 + ((i * 36 + run * 14) % 132), y + 62, 1, 1, o.z);
      const u = x + 24 + 112 * wave(run, 0.7);
      put(t, 'p.welder', u, y + 12, 1, 1, o.z);
      if (p > 0.3 && Math.sin(o.t * 19) > 0.2) glow(t, u, y + 38, 16, '#bff4ff', 0.9);
    },
    drone(t, x, y, w, hh, o, p) {
      for (let i = 0; i < 2; i++) put(t, 'p.drone', x + 24 + i * 32, y + 32 - o.mend * (7 + 2 * Math.sin(o.t * 5 + i * 2)), 1, 1, o.z);
    },
    seismic(t, x, y, w, hh, o, p) {
      // rings spread from the spike while it is powered: fast and red while a tremor is coming
      for (let k = 0; k < 3; k++) {
        const ph = (o.t * (o.ping ? 2.6 : 0.7) * p + k / 3) % 1;
        t.strokeStyle = o.ping ? `rgba(255,90,70,${0.95 * (1 - ph) * p})` : hexA('#8fe0df', 0.45 * (1 - ph) * p);
        t.lineWidth = o.ping ? 2 : 1.3;
        t.beginPath();
        t.arc(x + 20, y + hh - 9, 5 + ph * (w / 2 - 6), Math.PI * 1.1, Math.PI * 1.9);
        t.stroke();
      }
      if (!o.ping) return;
      glow(t, x + 20, y + 16, 26, '#ff5a46', 0.9 * p);
      t.fillStyle = hexA('#ff5a46', p);
      circle(t, x + 7, y + 7, 3);
      t.fill();
    },
    magazine(t, x, y, w, hh, o, p) {
      for (let i = 0; i < 7; i++) {
        // Rounds on the belt: dull while it stands still, bright and moving while it feeds a gun.
        t.fillStyle = hexA('#f6b85e', (0.18 + 0.82 * Math.min(1, o.feed * 1.7)) * p);
        t.fillRect(x + 5 + ((i * ((w - 14) / 7) + o.t * 55 * o.feed) % (w - 14)), y + 31, 6, 4);
      }
      glow(t, x + w * 0.5, y + 33, w * 0.5, '#ffb45a', 0.4 * o.feed * p);
      glow(t, x + w - 10, y + 33, 14, '#ffcf7a', 0.6 * o.feed * p);
    },
    mess(t, x, y, w, hh, o, p) {
      for (let i = 0; i < 3; i++) {
        const k = (o.t * 0.35 + i / 3) % 1;
        pen.puff(t, 'steam', i, x + w * 0.3 + Math.sin(o.t * 2 + i) * 3, y + hh * 0.55 - k * 22, 4 + k * 8, 0.3 * (1 - k) * p, i);
      }
    },
    sickbay: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + 14, 22, '#8fcf9a', p * (0.12 + 0.2 * Math.max(0, Math.sin(o.t * 6)))),
    beacon: (t, x, y, w, hh, o, p) => glow(t, x + 28, y + 5, 22, '#ff5a46', p * (Math.sin(o.t * 5 + 1) > 0.15 ? 0.9 : 0.15)),
    sentry: (t, x, y, w, hh, o) => turn(t, 'b.sentry', x + 40, y + 24, o.ang, 1, 1, false, -o.recoil * 4, 0, o.z),
    mesh: (t, x, y, w, hh, o, p) => glow(t, x + w * 0.5, y + hh * 0.5, w * 0.45, '#b39ab8', p * 0.14 * wave(o.t, 2.4)),
  };

  /**
   * One room in its hold's own frame (x grows towards the chasm). o carries what moves: { t, lit 0..1, ang (barrel), recoil 0..1,
   * charge 0..1, loaded, hook, rod, mend, feed, ping, z (pixels per unit, when it is not drawn in the world) }.
   */
  function art(t, type, x, y, w, hh, o) {
    if (type === 'grapple') rod(t, x, y, o);
    else if (type === 'ladder') ladder(t, x, y, 1, o.z);
    else if (type === 'beam') beam(t, x, y, 1, o.z);
    else if (type === 'reinforce') {
      if (rockSheet) t.drawImage(rockSheet, 200, 300, C * RS, C * RS, x, y, C, C);
      plating(t, x, y, 1, o.z);
    } else if (PIVOT[type]) gun(t, type, x, y, o);
    else {
      lights(t, 'r.' + type, x, y, o.lit, o.z);
      if (LIVE[type]) LIVE[type](t, x, y, w, hh, o, o.lit);
    }
  }
  /** The chasm side of a room whose wall has been shot away: torn edges, cables hanging out, now and then a spark. */
  function torn(t, room, x, y, w, hh, time) {
    t.fillStyle = 'rgba(16,11,9,0.9)';
    t.beginPath();
    t.moveTo(x + w + 1, y - 2);
    const n = Math.round(hh / 8);
    for (let i = 0; i <= n; i++) t.lineTo(x + w - 2 - 7 * hash(room.id * 3 + i, 5), y + (hh * i) / n);
    t.lineTo(x + w + 1, y + hh + 2);
    t.closePath();
    t.fill();
    t.lineWidth = 1.3;
    for (let i = 0; i < 3; i++) {
      const v = y + hh * (0.12 + 0.3 * i);
      const L = 12 + 16 * hash(room.id, i + 9);
      t.strokeStyle = i % 2 ? '#6b4a38' : '#2a211c';
      t.beginPath();
      t.moveTo(x + w - 4, v);
      t.quadraticCurveTo(x + w + 7, v + 2, x + w + 5 + 2 * Math.sin(time * 1.3 + i), v + L);
      t.stroke();
    }
    if (Math.sin(time * 1.7 + room.id * 5) > 0.93) glow(t, x + w + 3, y + hh * 0.4, 14, '#bff4ff', 0.9);
  }

  // ================================================================ what holds the hold up
  function ladder(t, x, y, hp, z) {
    put(t, 'l.ladder', x, y, 1, 1, z);
    if (hp < 0.5) worn(t, x + 11, y, 18, C);
  }
  function worn(t, x, y, w, hh) {
    t.strokeStyle = 'rgba(214,96,48,0.75)';
    t.lineWidth = 1.4;
    t.beginPath();
    t.moveTo(x, y + hh * 0.2);
    t.lineTo(x + w * 0.55, y + hh * 0.42);
    t.lineTo(x + w * 0.3, y + hh * 0.6);
    t.lineTo(x + w, y + hh * 0.85);
    t.stroke();
  }
  function beam(t, x, y, hp, z) {
    turn(t, 'l.beam', x + 8, y + C, -Math.PI / 2, 1, 1, false, 0, 6, z);
    if (hp < 0.5) worn(t, x + 12, y, 16, C);
  }
  /** What shows of a beam behind a room: its shoes, top and bottom. */
  function bracket(t, x, y, hp) {
    for (const v of [y, y + C - 5]) {
      t.fillStyle = '#1d1815';
      t.fillRect(x + 11, v, 18, 5);
      t.fillStyle = hp < 0.5 ? '#8a4a30' : '#4f4641';
      t.fillRect(x + 12, v + 0.8, 16, 3);
    }
  }
  const plating = (t, x, y, k, z) => put(t, 'l.bolts', x, y, 0.35 + 0.65 * k, 1, z);

  // ================================================================ people
  const STRIDE = (Math.PI * 2) / 6;
  function person(t, who, side, frame, x, y, face) {
    if (face < 0) turn(t, `c.${who}.${side}.${frame}`, x, y, 0, 1, 1, true);
    else put(t, `c.${who}.${side}.${frame}`, x, y);
  }
  const climbing = (cr) => cr.path && cr.path[cr.pi] != null && Math.abs(cr.path[cr.pi] - cr.at) === GW;
  function strike(t, cr, x, y, now) {
    if (cr.blow == null || now - cr.blow >= 0.18) return;
    const f = cr.face < 0 ? -1 : 1;
    glow(t, x + 17 * f, y - 16, 15, '#ffd27a', 1);
    pen.blast(t, cr.id, 0.1, x + 18 * f, y - 16, 5);
  }
  /** One of the crew, feet at its spot. Half carry a lantern on a rod, half wear a long scarf; soldiers hold their gun ready. */
  function crew(t, cr, side, now) {
    const x = cr.x * C;
    const y = cr.y * C - 1;
    const sol = !!cr.sol;
    const who = sol || hash(cr.id, 5) > 0.5 ? 'runner' : 'lampback';
    const col = side === 0 ? 'blue' : 'red';
    const f = cr.face < 0 ? -1 : 1;
    const walk = cr.act === 'walk';
    const job = cr.act === 'work' && cr.job ? cr.job.k : '';
    if (job === 'rest') {
      turn(t, `c.${who}.${col}.stand`, x + 13, y - 4, -Math.PI / 2, 1, 0.9);
      return;
    }
    const n = Math.floor((now * 9 + cr.id * 1.7) / STRIDE);
    let frame = sol ? 'guard' : 'stand';
    if (walk && climbing(cr)) frame = 'climb' + (Math.floor(cr.y * 7) & 3);
    else if (walk) frame = sol ? 'gun' + (n % 4) : cr.carry ? 'haul' + (n % 6) : 'walk' + (n % 6);
    else if (job === 'dig' || job === 'build' || job === 'repair') frame = 'dig' + (Math.floor(now * 9 + cr.id) & 3);
    else if (job === 'op') frame = 'work' + (Math.floor(now * 2.2 + cr.id * 0.7) & 1);
    else if (cr.carry) frame = 'haul0';
    person(t, who, col, frame, x, y, f);
    if (cr.carry) {
      // what they carry keeps its own colour, so a glance down a tunnel shows what is moving
      const bx = f > 0 ? x - 13 : x + 5;
      t.fillStyle = '#17110e';
      t.fillRect(bx - 1, y - 21, 10, 9.5);
      t.fillStyle = (RES_INFO[cr.carry.k] || {}).color || '#ccc';
      t.fillRect(bx, y - 20, 8, 7.5);
      t.fillStyle = 'rgba(20,12,8,0.45)';
      t.fillRect(bx, y - 16.8, 8, 1.2);
    }
    if (sol) strike(t, cr, x, y, now);
  }
  function raider(t, rd, side, now) {
    const x = rd.x * C;
    const y = rd.y * C - 1;
    const walk = rd.path && rd.pi < rd.path.length;
    const n = Math.floor((now * 9 + rd.id * 1.3) / STRIDE);
    glow(t, x, y - 15, 17, '#ff5a46', 0.32);
    person(t, 'runner', side === 0 ? 'red' : 'blue', walk ? 'gun' + (n % 4) : 'guard', x, y, rd.face);
    strike(t, rd, x, y, now);
    if (rd.hp < rd.mx) {
      t.fillStyle = 'rgba(0,0,0,0.55)';
      t.fillRect(x - 8, y - 37, 16, 3);
      t.fillStyle = '#ff6a5a';
      t.fillRect(x - 8, y - 37, (16 * Math.max(0, rd.hp)) / rd.mx, 3);
    }
  }

  // ================================================================ the rock
  const RS = 1.6; // pixels per unit of the rock painting, and of each hold's baked picture
  const rockSheet = pen.frame('rock').lv[0];
  const rockHalf = pen.frame('rock').lv[1];
  /** The same rock deep in shadow: the back wall of everything dug out. */
  const back = (() => {
    const c = document.createElement('canvas');
    c.width = rockHalf.width;
    c.height = rockHalf.height;
    const t = c.getContext('2d');
    t.drawImage(rockHalf, 0, 0);
    t.globalCompositeOperation = 'multiply';
    t.fillStyle = '#94898a';
    t.fillRect(0, 0, c.width, c.height);
    t.globalCompositeOperation = 'source-over';
    t.fillStyle = 'rgba(14,12,13,0.16)';
    t.fillRect(0, 0, c.width, c.height);
    return c;
  })();

  // The cells' corners and edges wander a little, the same for both cells that share them, so the rock has no grid to it.
  const cornerX = (c, r) => (c <= 0 ? 0 : (hash(c * 7 + 1, r * 13 + 5) - 0.5) * 7);
  const cornerY = (c, r) => (r <= SKY ? 0 : (hash(c * 11 + 3, r * 5 + 9) - 0.5) * 3);
  /** The points of the edge along the top of cell (c, r), left to right. */
  const along = (c, r) => [
    [c * C + cornerX(c, r), r * C + cornerY(c, r)],
    [c * C + 13, r * C + (r <= SKY ? hash(c, 71) * 3 : (hash(c * 5 + 2, r * 3) - 0.5) * 3)],
    [c * C + 27, r * C + (r <= SKY ? hash(c, 72) * 3 : (hash(c * 5 + 3, r * 3) - 0.5) * 3)],
    [(c + 1) * C + cornerX(c + 1, r), r * C + cornerY(c + 1, r)],
  ];
  /** The points of the edge down the left of cell (c, r). */
  const down = (c, r) => [
    [c * C + cornerX(c, r), r * C + cornerY(c, r)],
    [c * C + (c <= 0 ? 0 : (hash(c * 3, r * 7 + 1) - 0.5) * 9), r * C + 13],
    [c * C + (c <= 0 ? 0 : (hash(c * 3, r * 7 + 2) - 0.5) * 9), r * C + 27],
    [c * C + cornerX(c, r + 1), (r + 1) * C + cornerY(c, r + 1)],
  ];
  const trace = (p, pts, start) => pts.forEach(([x, y], i) => (i || !start ? p.lineTo(x, y) : p.moveTo(x, y)));

  const lampAt = (F, c, r) => B.kAt(F, c, r) === OPEN && B.isRockK(B.kAt(F, c, r - 1)) && hash(c * 3, r * 5) < 0.4;

  const airK = (k) => k === AIR || k === VOID;
  /** A dug cell's back wall: it runs on under the rock around it, and ends broken where it opens on the drop. */
  function mouth(p, F, c, r) {
    const x = c * C;
    const y = r * C;
    const side = (open, x0, y0, x1, y1, nx, ny, salt) => {
      for (let i = 0; i <= 5; i++) {
        const q = open ? -2 - 11 * hash(c * 17 + i + salt, r * 23 + salt) * (i % 2 ? 1 : 0.35) : 5;
        p.lineTo(x0 + ((x1 - x0) * i) / 5 + nx * q, y0 + ((y1 - y0) * i) / 5 + ny * q);
      }
    };
    const up = airK(B.kAt(F, c, r - 1));
    const rt = airK(B.kAt(F, c + 1, r));
    const dn = airK(B.kAt(F, c, r + 1));
    const lf = airK(B.kAt(F, c - 1, r));
    p.moveTo(x - (lf ? 0 : 5), y - (up ? 0 : 5));
    side(up, x - (lf ? 0 : 5), y, x + C + (rt ? 0 : 5), y, 0, -1, 1);
    side(rt, x + C, y - (up ? 0 : 5), x + C, y + C + (dn ? 0 : 5), 1, 0, 2);
    side(dn, x + C + (rt ? 0 : 5), y + C, x - (lf ? 0 : 5), y + C, 0, 1, 3);
    side(lf, x, y + C + (dn ? 0 : 5), x, y - (up ? 0 : 5), -1, 0, 4);
    p.closePath();
  }
  // How a work lamp paints the rock around it: a warm, brighter copy of the same rock, let through a soft round hole.
  const warm = (() => {
    const c = document.createElement('canvas');
    c.width = rockHalf.width;
    c.height = rockHalf.height;
    const t = c.getContext('2d');
    t.drawImage(rockHalf, 0, 0);
    t.globalCompositeOperation = 'lighter';
    t.globalAlpha = 0.85;
    t.drawImage(rockHalf, 0, 0);
    t.globalAlpha = 1;
    t.globalCompositeOperation = 'multiply';
    t.fillStyle = '#ffd9a8';
    t.fillRect(0, 0, c.width, c.height);
    return c;
  })();
  const POOL = 84;
  const pool = document.createElement('canvas');
  pool.width = pool.height = POOL * 2;
  const poolT = pool.getContext('2d');
  function lampPool(t, x, y) {
    poolT.globalCompositeOperation = 'source-over';
    poolT.clearRect(0, 0, POOL * 2, POOL * 2);
    const q = warm.width / W;
    poolT.drawImage(warm, (x - POOL) * q, (y - POOL - GROUND_Y) * q, POOL * 2 * q, POOL * 2 * q, 0, 0, POOL * 2, POOL * 2);
    poolT.globalCompositeOperation = 'destination-in';
    const gr = poolT.createRadialGradient(POOL, POOL, 3, POOL, POOL + 6, POOL - 6);
    gr.addColorStop(0, 'rgba(0,0,0,0.95)');
    gr.addColorStop(0.3, 'rgba(0,0,0,0.6)');
    gr.addColorStop(0.65, 'rgba(0,0,0,0.2)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    poolT.fillStyle = gr;
    poolT.fillRect(0, 0, POOL * 2, POOL * 2);
    t.drawImage(pool, x - POOL, y - POOL);
  }

  /** One hold's rock and tunnels as a picture. update() redraws only what changed, so digging a cell costs next to nothing. */
  function Bake(F) {
    const cv = document.createElement('canvas');
    cv.width = W * RS;
    cv.height = GH * C * RS;
    const t = cv.getContext('2d');
    let kind = null;
    const bk = { cv, lamps: [], ver: -1 };

    function region(c0, r0, c1, r1) {
      const X = c0 * C;
      const Y = r0 * C;
      const w = (c1 - c0 + 1) * C;
      const hh = (r1 - r0 + 1) * C;
      t.setTransform(RS, 0, 0, RS, 0, 0);
      t.save();
      t.beginPath();
      t.rect(X, Y, w, hh);
      t.clip();
      t.clearRect(X, Y, w, hh);
      const rock = new Path2D();
      const open = new Path2D();
      const lip = new Path2D(); // tops of the rock, where light lands
      const under = new Path2D(); // ceilings
      const inner = new Path2D(); // walls inside the hold
      const cliff = new Path2D(); // the face over the drop
      const cells = [];
      const lit = [];
      for (let r = Math.max(0, r0 - 3); r <= Math.min(GH - 1, r1 + 3); r++) for (let c = Math.max(0, c0 - 3); c <= Math.min(GW - 1, c1 + 3); c++) if (lampAt(F, c, r)) lit.push([c * C + C / 2, r * C + 11]);
      for (let r = Math.max(0, r0 - 2); r <= Math.min(GH - 1, r1 + 2); r++) {
        for (let c = Math.max(0, c0 - 2); c <= Math.min(GW - 1, c1 + 2); c++) {
          const k = B.kAt(F, c, r);
          if (k === OPEN || k === RUBBLE) {
            mouth(open, F, c, r);
            cells.push([c, r, k]);
          }
          if (k !== STONE) continue;
          cells.push([c, r, k]);
          const a = along(c, r);
          const b = down(c + 1, r);
          const d = along(c, r + 1).reverse();
          const e = down(c, r).reverse();
          trace(rock, a, true);
          trace(rock, b);
          trace(rock, d);
          trace(rock, e);
          rock.closePath();
          const up = B.kAt(F, c, r - 1);
          const dn = B.kAt(F, c, r + 1);
          const lf = B.kAt(F, c - 1, r);
          const rt = B.kAt(F, c + 1, r);
          if (!B.isRockK(up)) trace(lip, a, true);
          if (!B.isRockK(dn)) trace(under, d, true);
          if (lf === OPEN || lf === VOID || lf === AIR) trace(inner, e, true);
          if (rt === VOID || rt === AIR) trace(cliff, b, true);
          else if (rt === OPEN) trace(inner, b, true);
        }
      }
      // the back wall, with the shadow of the rock around it
      t.save();
      t.clip(open);
      t.drawImage(back, 0, GROUND_Y, W, ROCK * C);
      for (const [x, y] of lit) lampPool(t, x, y);
      t.lineJoin = 'round';
      for (const [q, a] of [[34, 0.16], [22, 0.2], [12, 0.28], [5, 0.4]]) {
        t.strokeStyle = `rgba(4,3,4,${a})`;
        t.lineWidth = q;
        t.save();
        t.translate(0, q * 0.2);
        t.stroke(under);
        t.restore();
        t.lineWidth = q * 0.7;
        t.stroke(inner);
      }
      t.restore();
      for (const [c, r, k] of cells) {
        const x = c * C;
        const y = r * C;
        if (k === RUBBLE) put(t, 'rubble.' + Math.floor(hash(c * 13, r * 7) * 3), x, y, 1, 1, RS);
        if (k !== OPEN) continue;
        if (airK(B.kAt(F, c + 1, r))) {
          t.save();
          t.clip(open);
          const gr = t.createLinearGradient(x + C, 0, x - C * 0.6, 0);
          gr.addColorStop(0, 'rgba(214,190,160,0.2)');
          gr.addColorStop(1, 'rgba(214,190,160,0)');
          t.fillStyle = gr;
          t.fillRect(x - C, y, C * 2, C);
          t.restore();
        }
        if (B.isRockK(B.kAt(F, c, r + 1))) {
          // boards laid on the rock
          t.fillStyle = '#120d0b';
          t.fillRect(x, y + C - 5, C, 6);
          for (let i = 0; i < 3; i++) {
            const q = hash(c * 9 + i, r * 11);
            t.fillStyle = ['#4a3a2e', '#54412f', '#40342b'][Math.floor(q * 3)];
            t.fillRect(x + i * 13.4 + 0.5, y + C - 4.4 + q, 12.6, 3);
            t.fillStyle = 'rgba(235,205,165,0.16)';
            t.fillRect(x + i * 13.4 + 0.5, y + C - 4.4 + q, 12.6, 0.8);
          }
        }
        if (B.isRockK(B.kAt(F, c, r - 1)) && hash(c * 5, r * 3) < 0.45) {
          // a pipe or a cable along the ceiling
          t.fillStyle = '#171210';
          t.fillRect(x, y + 6, C, 3.4);
          t.fillStyle = hash(c, r) < 0.5 ? '#5d4436' : '#4a5150';
          t.fillRect(x, y + 5.4, C, 2.6);
          t.fillStyle = 'rgba(255,235,210,0.2)';
          t.fillRect(x, y + 5.4, C, 0.7);
        }
      }
      // the rock itself
      t.save();
      t.clip(rock);
      t.drawImage(rockSheet, 0, GROUND_Y, W, ROCK * C);
      t.globalAlpha = 0.75;
      for (const [x, y] of lit) lampPool(t, x, y);
      t.globalAlpha = 1;
      for (const [q, a] of [[14, 0.16], [7, 0.26], [2.4, 0.45]]) {
        t.strokeStyle = `rgba(6,4,3,${a})`;
        t.lineWidth = q;
        t.stroke(under);
        t.stroke(inner);
      }
      for (const [q, a] of [[26, 0.07], [10, 0.12], [2.6, 0.42]]) {
        t.strokeStyle = `rgba(240,214,184,${a})`;
        t.lineWidth = q;
        t.stroke(cliff);
      }
      t.strokeStyle = 'rgba(228,196,160,0.32)';
      t.lineWidth = 2.2;
      t.stroke(lip);
      t.restore();
      t.strokeStyle = 'rgba(10,7,6,0.7)';
      t.lineWidth = 0.9;
      for (const p of [under, inner, cliff]) t.stroke(p);
      for (const [c, r, k] of cells) {
        const v = k === STONE && F.vein[B.idx(c, r)];
        if (v) put(t, `vein.${v}.${Math.floor(hash(c * 17, r * 3) * 4)}`, c * C, r * C, 1, 1, RS);
      }
      for (let r = Math.max(0, r0 - 1); r <= Math.min(GH - 1, r1 + 1); r++) for (let c = Math.max(0, c0 - 1); c <= Math.min(GW - 1, c1 + 1); c++) if (lampAt(F, c, r)) put(t, 'l.lamp', c * C + C / 2, r * C + 10, 1, 1, RS);
      t.restore();
    }

    bk.update = () => {
      if (!kind) region(0, 0, GW - 1, GH - 1);
      else {
        // group what changed into boxes, three cells wider all round: as far as a lamp reaches
        let box = null;
        for (let i = 0; i < GW * GH; i++) {
          if (kind[i] === F.kind[i]) continue;
          const c = i % GW;
          const r = (i / GW) | 0;
          if (box && (r - box[3] > 3 || Math.max(box[2], c) - Math.min(box[0], c) > 9)) {
            region(Math.max(0, box[0] - 3), Math.max(0, box[1] - 3), Math.min(GW - 1, box[2] + 3), Math.min(GH - 1, box[3] + 3));
            box = null;
          }
          if (!box) box = [c, r, c, r];
          else box = [Math.min(box[0], c), box[1], Math.max(box[2], c), r];
        }
        if (box) region(Math.max(0, box[0] - 3), Math.max(0, box[1] - 3), Math.min(GW - 1, box[2] + 3), Math.min(GH - 1, box[3] + 3));
      }
      kind = F.kind.slice();
      bk.lamps = [];
      for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) if (lampAt(F, c, r)) bk.lamps.push({ x: c * C + C / 2, y: r * C + 11, f: hash(c, r * 9) });
      bk.ver = F.ver;
      return bk;
    };
    return bk.update();
  }

  /** The rock beyond the hold: behind it, mirrored sheet after sheet, and down into the chasm. v: what is in view, in the hold's frame. */
  function cliffs(g, F, v) {
    const TH = ROCK * C;
    const im = pen.z / RS > 0.6 ? rockSheet : rockHalf;
    const tile = (i, j) => {
      const x = i * W;
      const y = GROUND_Y + j * TH;
      if (x > v.x1 || x + W < v.x0 || y > v.y1 || y + TH < v.y0) return;
      g.save();
      g.translate(i & 1 ? x + W : x, j & 1 ? y + TH : y);
      g.scale(i & 1 ? -1 : 1, j & 1 ? -1 : 1);
      g.drawImage(im, 0, 0, W, TH);
      g.restore();
    };
    for (let j = 0; j < 3; j++) for (let i = -4; i < 0; i++) tile(i, j);
    if (v.y1 > BOTTOM_Y) {
      const e = F.face[ROCK - 1] * C;
      g.save();
      g.beginPath();
      g.moveTo(0, BOTTOM_Y - 1);
      for (let y = BOTTOM_Y; y < BOTTOM_Y + 2400; y += 40) g.lineTo(e + (hash(y, 3) - 0.5) * 16 + Math.min(120, (y - BOTTOM_Y) * 0.05), y);
      g.lineTo(0, BOTTOM_Y + 2400);
      g.closePath();
      g.clip();
      tile(0, 1);
      tile(0, 2);
      g.restore();
    }
    if (v.x0 < 0) {
      g.fillStyle = 'rgba(228,196,160,0.3)';
      g.fillRect(v.x0, GROUND_Y, -v.x0, 2);
    }
  }

  // ================================================================ the sky, and what stands across the gap
  // Pale dust when a siege begins, ember dusk by the end of a long one.
  const war = (M) => clamp((M.time - B.DIFFS[M.diff].ceasefire * 0.6) / 1000, 0, 1);
  const canyon = canyonTry ? WorkGames.holdCanyon({ B, pen, glow, hash, clamp, lerp, war, version: canyonTry }) : null; // a trial: see canyon.js
  const PALE = canyon ? canyon.tones[0] : { top: [122, 108, 98], haze: [173, 157, 138], low: [99, 116, 104] };
  const DUSK = canyon ? canyon.tones[1] : { top: [58, 40, 36], haze: [126, 88, 70], low: [58, 48, 45] };
  const SKIES = canyon ? canyon.skies : ['sky.pale', 'sky.dusk'];
  // What lies in the chasm goes with the difficulty: mist, the old hunter, or the brood.
  const DEEP = { easy: { id: 'mist', far: 'bare', deep: [40, 55, 52], a: 0.86 }, normal: { id: 'lure', far: 'camp', deep: [10, 18, 18], a: 0.95 }, hard: { id: 'brood', far: 'town', deep: [30, 40, 22], a: 0.92 } };
  const mix = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const STEPS = 12;
  let sky = null; // the painting for this step, its colours, and the spires with that haze on them
  let skyKey = '';

  function skyFor(M) {
    const diff = M ? M.diff : 'normal';
    const step = M ? Math.round(war(M) * STEPS) : 0;
    const key = `${diff}|${step}`;
    if (key === skyKey) return sky;
    skyKey = key;
    const k = step / STEPS;
    const D = DEEP[diff] || DEEP.normal;
    const f = pen.frame(SKIES[0]);
    const cv = document.createElement('canvas');
    cv.width = f.w;
    cv.height = f.h;
    const t = cv.getContext('2d');
    t.drawImage(f.lv[0], 0, 0);
    if (k > 0) {
      t.globalAlpha = k;
      t.drawImage(pen.frame(SKIES[1]).lv[0], 0, 0);
      t.globalAlpha = 1;
    }
    // Packing the picture small leaves faint blocks in the smooth parts: blur them out, then lay a fine grain over it.
    t.globalCompositeOperation = 'copy';
    t.filter = 'blur(5px)';
    t.drawImage(cv, 0, 0);
    t.filter = 'none';
    t.globalCompositeOperation = 'source-over';
    const grain = document.createElement('canvas');
    grain.width = grain.height = 256;
    const gt = grain.getContext('2d');
    const gi = gt.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      gi.data[i * 4] = gi.data[i * 4 + 1] = gi.data[i * 4 + 2] = hash(i, 77) < 0.5 ? 0 : 255;
      gi.data[i * 4 + 3] = hash(i, 91) * 13;
    }
    gt.putImageData(gi, 0, 0);
    t.fillStyle = t.createPattern(grain, 'repeat');
    t.fillRect(0, 0, cv.width, cv.height);
    const tone = { top: mix(PALE.top, DUSK.top, k), haze: mix(PALE.haze, DUSK.haze, k), low: mix(PALE.low, DUSK.low, k) };
    const n = D.far === 'bare' ? 4 : 3;
    const layers = LAYERS.map((L) => {
      const cut = Array.from({ length: n }, (_, i) => {
        const id = `spire.${D.far}.${i}`;
        const s = pen.cut(id, L.res);
        const q = s.getContext('2d');
        q.globalCompositeOperation = 'source-atop';
        const gr = q.createLinearGradient(0, 0, 0, s.height);
        gr.addColorStop(0, css(tone.haze, L.fog * 0.86));
        gr.addColorStop(0.45, css(mix(tone.haze, tone.low, 0.5), L.fog));
        gr.addColorStop(1, css(tone.low, 1));
        q.fillStyle = gr;
        q.fillRect(0, 0, s.width, s.height);
        q.globalCompositeOperation = 'destination-out';
        const out = q.createLinearGradient(0, s.height * 0.5, 0, s.height);
        out.addColorStop(0, 'rgba(0,0,0,0)');
        out.addColorStop(1, 'rgba(0,0,0,1)');
        q.fillStyle = out;
        q.fillRect(0, 0, s.width, s.height);
        return { cv: s, f: pen.frame(id) };
      });
      return { ...L, cut };
    });
    const wisps = Array.from({ length: 4 }, (_, i) => {
      const s = pen.cut('wisp.' + i);
      const q = s.getContext('2d');
      q.globalCompositeOperation = 'source-atop';
      q.fillStyle = css(mix(tone.haze, [230, 220, 200], 0.15), 0.8);
      q.fillRect(0, 0, s.width, s.height);
      return s;
    });
    sky = { cv, k, tone, layers, wisps, D };
    return sky;
  }

  const mid = WORLD_W / 2;
  /** Two rows of spires. p: how much they move with the camera; zk: how much they grow with it. */
  const LAYERS = [
    { p: 0.2, zk: 0.6, fog: 0.74, res: 0.7, seed: 11, gap: 330, top: GROUND_Y - 210 },
    { p: 0.45, zk: 0.8, fog: 0.5, res: 1, seed: 29, gap: 560, top: GROUND_Y - 120 },
  ].map((L) => {
    const at = [];
    let x = mid - 5200;
    for (let i = 0; x < mid + 5200; i++) {
      const near = Math.abs(x - mid) < 420;
      at.push({ x, y: L.top + (hash(i, L.seed) - 0.35) * 260 + (near ? 150 : 0), n: Math.floor(hash(i, L.seed + 1) * 12), k: 0.8 + hash(i, L.seed + 2) * 0.7, flip: hash(i, L.seed + 3) < 0.5 });
      x += L.gap * (0.55 + hash(i, L.seed + 4) * 0.9);
    }
    return { ...L, at };
  });

  /** The still part of the backdrop. view: { cam, cw, ch, dpr }. */
  function backdrop(t, M, { cam, cw, ch, dpr }) {
    const s = skyFor(M);
    // the painting covers the screen and slides a little; low cameras see its misty lower half
    const k = Math.max(cw / s.cv.width, (ch * 1.35) / s.cv.height) * 1.12;
    const w = s.cv.width * k;
    const hh = s.cv.height * k;
    const v = clamp((cam.y + 400) / (BOTTOM_Y + 1000), 0, 1);
    const u = clamp((cam.x + 500) / (WORLD_W + 1000), 0, 1);
    t.drawImage(s.cv, -(w - cw) * u, -(hh - ch) * v, w, hh);
    if (canyon) return canyon.still(t, M, { cam, cw, ch, dpr });
    for (const L of s.layers) {
      layer(t, L, { cam, cw, ch, dpr });
      const x0 = cam.x - 6000;
      for (const p of L.at) {
        const c = L.cut[p.n % L.cut.length];
        const z = cam.z * L.zk;
        const lx = mid + (cam.x - mid) * L.p;
        if (Math.abs(p.x - lx) > cw / 2 / z + c.f.dw * p.k || x0 > 1e9) continue;
        const px = p.x + (p.flip ? -1 : 1) * c.f.dx * p.k;
        if (p.flip) {
          t.save();
          t.translate(px, 0);
          t.scale(-1, 1);
          t.drawImage(c.cv, 0, p.y + c.f.dy * p.k, c.f.dw * p.k, c.f.dh * p.k);
          t.restore();
        } else t.drawImage(c.cv, px, p.y + c.f.dy * p.k, c.f.dw * p.k, c.f.dh * p.k);
        // lamps of the camps burn through the haze
        for (const [ax, ay] of c.f.pins) glow(t, p.x + (p.flip ? -1 : 1) * ax * p.k, p.y + ay * p.k, 26 * p.k, '#ffb866', 0.95 - L.fog * 0.6);
      }
    }
    t.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function layer(t, L, { cam, cw, ch, dpr }) {
    const z = cam.z * L.zk;
    const lx = mid + (cam.x - mid) * L.p;
    const ly = GROUND_Y + (cam.y - GROUND_Y) * L.p;
    t.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cw / 2 - lx * z), dpr * (ch / 2 - ly * z));
  }
  /** Somewhere far off, other holds are at war too: a flash behind the spires now and then. */
  function farWar(t, M, view, now) {
    if (canyon) return canyon.live(t, M, view, now);
    const L = LAYERS[0];
    const n = Math.floor(now / 2.3);
    const ph = now / 2.3 - n;
    if (!M || war(M) <= 0 || hash(n, 5) > 0.35 + 0.4 * war(M) || ph > 0.32) return;
    layer(t, L, view);
    const x = mid + (hash(n, 6) - 0.5) * 2200;
    const y = GROUND_Y + hash(n, 7) * 420;
    const a = (1 - ph / 0.32) * (hash(Math.floor(now * 24), n) < 0.3 ? 0.4 : 1);
    glow(t, x, y, 130 + 120 * hash(n, 8), '#ffb06a', 0.55 * a);
    glow(t, x, y, 34, '#fff0c8', 0.6 * a);
    t.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  }

  const drift = Array.from({ length: 16 }, (_, i) => ({ x: (i / 16) * WORLD_W + hash(i, 1) * 200, y: GROUND_Y + 80 + hash(i, 2) * (BOTTOM_Y - GROUND_Y + 260), w: 480 + hash(i, 3) * 560, v: 6 + hash(i, 4) * 12, a: 0.13 + hash(i, 5) * 0.16 }));
  /** Torn wisps of dust in the gap: most behind the holds, some in front. */
  function fog(g, front, v, M, now) {
    const s = skyFor(M);
    for (let i = 0; i < drift.length; i++) {
      if ((i % 3 === 0) !== front) continue;
      const f = drift[i];
      const span = WORLD_W + 1800;
      const x = ((f.x + now * f.v) % span) - 900;
      const hh = f.w * 0.36;
      if (x + f.w < v.x0 || x > v.x1 || f.y + hh < v.y0 || f.y > v.y1) continue;
      g.globalAlpha = f.a * (front ? 0.55 : 1);
      g.drawImage(s.wisps[i % 4], x, f.y, f.w, hh);
    }
    g.globalAlpha = 1;
  }

  // ================================================================ the bottom of the chasm
  const X0 = W + 20;
  const X1 = WORLD_W - W - 20;
  const eyes = Array.from({ length: 22 }, (_, k) => ({ x: X0 + 120 + hash(k, 1) * (X1 - X0 - 240), y: BOTTOM_Y + 160 + hash(k, 2) * 520, ph: hash(k, 3) * 40, s: 0.7 + hash(k, 4) * 0.8 }));
  const motes = Array.from({ length: 34 }, (_, k) => ({ x: X0 + hash(k, 21) * (X1 - X0), y: hash(k, 22), v: 5 + hash(k, 23) * 9, ph: hash(k, 24) * 9 }));
  const climbers = Array.from({ length: 9 }, (_, k) => ({ side: k % 2, id: ['angler', 'boneback', 'stilt'][k % 3], ph: hash(k, 7), v: 15 + hash(k, 8) * 14, k: 0.7 + hash(k, 10) * 0.6, off: hash(k, 9) * 16 }));

  /** The rock and the light fade out on the way down, into whatever lives there. */
  function depth(g, v, M, now) {
    if (v.y1 < BOTTOM_Y - 160) return;
    const s = skyFor(M);
    const D = s.D;
    const c = mix(D.deep, [12, 12, 13], s.k * 0.35);
    const top = BOTTOM_Y - 160;
    const bot = BOTTOM_Y + 700;
    const gr = g.createLinearGradient(0, top, 0, bot);
    gr.addColorStop(0, css(c, 0));
    gr.addColorStop(0.5, css(c, D.a * 0.6));
    gr.addColorStop(1, css(c, D.a));
    g.fillStyle = gr;
    g.fillRect(v.x0, top, v.x1 - v.x0, Math.max(bot, v.y1) - top);
    if (D.id === 'mist') {
      for (let i = 0; i < 9; i++) {
        const w = 900 + hash(i, 31) * 700;
        const x = ((hash(i, 32) * (WORLD_W + w) + now * (5 + i * 1.7)) % (WORLD_W + w)) - w;
        const y = BOTTOM_Y + 60 + i * 66;
        if (x + w < v.x0 || x > v.x1 || y + w * 0.3 < v.y0 || y > v.y1) continue;
        g.globalAlpha = 0.34;
        g.drawImage(s.wisps[i % 4], x, y, w, w * 0.3);
      }
      g.globalAlpha = 1;
      for (const m of motes) {
        const k = (m.y + (now * m.v) / 700) % 1;
        const y = BOTTOM_Y + 640 - k * 620;
        const x = m.x + Math.sin(now * 0.5 + m.ph) * 22;
        if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
        const a = Math.min(1, k * 5, (1 - k) * 4);
        glow(g, x, y, 13, '#b9cf6a', 0.5 * a);
        g.fillStyle = `rgba(214,232,150,${0.9 * a})`;
        g.fillRect(x - 1, y - 1, 2, 2);
      }
      return;
    }
    if (D.id === 'lure') {
      // it lies across the bottom, breathing, and drifts along after the light
      const x = mid + Math.sin(now * 0.05) * 330;
      const y = BOTTOM_Y + 590 + Math.sin(now * 0.4) * 9;
      const k = 1.75;
      if (x + 520 > v.x0 && x - 560 < v.x1 && v.y1 > BOTTOM_Y + 60) {
        const near = 0.5 + 0.5 * Math.sin(now * 0.9);
        put(g, 'lure', x, y, 0.72, k);
        // the dark takes its legs: right across the view, so it has no edges
        const top = BOTTOM_Y + 360;
        const under = g.createLinearGradient(0, top, 0, top + 260);
        under.addColorStop(0, css(c, 0));
        under.addColorStop(1, css(c, 0.95));
        g.fillStyle = under;
        if (v.y1 > top) g.fillRect(v.x0, top, v.x1 - v.x0, v.y1 - top);
        const f = lureBob;
        const bx = x + f[0] * k;
        const by = y + f[1] * k;
        glow(g, bx, by, 300, '#9fb85a', 0.16 + 0.1 * near);
        glow(g, bx, by, 90 + 26 * near, '#c4d97a', 0.45 + 0.3 * near);
        glow(g, bx, by, 26, '#f4ffd0', 0.9);
      }
    }
    if (D.id === 'brood') {
      const k = 0.5 + 0.5 * Math.sin(now * 0.7);
      for (let i = 0; i < 5; i++) glow(g, X0 + ((i + 0.5) / 5) * (X1 - X0), BOTTOM_Y + 720, 460, '#8fae4c', 0.16 + 0.05 * k);
    }
    for (const e of eyes) {
      if (e.x < v.x0 - 20 || e.x > v.x1 + 20 || e.y < v.y0 - 20 || e.y > v.y1 + 20) continue;
      if (!(Math.sin(now * 0.45 + e.ph) > -0.2 && Math.sin(now * 3.1 + e.ph * 2) > -0.95)) continue;
      const a = 0.35 + 0.25 * Math.sin(now * 0.8 + e.ph);
      g.fillStyle = `rgba(200,224,130,${a + 0.3})`;
      for (const dx of [-5, 5]) g.fillRect(e.x + (dx - 1.2) * e.s, e.y - 0.8 * e.s, 2.4 * e.s, 1.6 * e.s);
      glow(g, e.x, e.y, 14 * e.s, '#9fb85a', a);
    }
  }
  const lureBob = [-137, -170]; // where its light hangs, from its feet

  /** On the cliff itself, under the hold: the brood's eggs (they climb as a siege drags on), and bugs that come up, look, and drop back. */
  function growth(g, F, M, v, now) {
    if (v.y1 < BOTTOM_Y - 1200) return;
    const s = skyFor(M);
    const edge = (y) => {
      return F.face[clamp(Math.floor(y / C) - SKY, 0, ROCK - 1)] * C + (y > BOTTOM_Y ? Math.min(120, (y - BOTTOM_Y) * 0.05) : 0);
    };
    if (s.D.id === 'brood') {
      const high = 300 + 900 * war(M);
      for (let i = 0; i < 14; i++) {
        const up = -520 + i * 110;
        if (up > high) break;
        const y = BOTTOM_Y - up;
        if (y - 330 > v.y1 || y + 20 < v.y0) continue;
        const n = Math.floor(hash(i, F.side + 51) * 4);
        const x = edge(y - 60) - 14 - 26 * hash(i, F.side + 52);
        const a = smooth(high, high - 160, up);
        put(g, 'brood.' + n, x, y, a, 1);
        const beat = 0.5 + 0.5 * Math.sin(now * 1.1 + i * 2);
        for (const [px, py] of pen.frame('brood.' + n).pins) glow(g, x + px, y + py, 22, '#a8c860', a * (0.1 + 0.2 * beat));
      }
    }
    const busy = s.D.id === 'mist' ? 3 : s.D.id === 'lure' ? 6 : 9;
    for (let i = 0; i < busy; i++) {
      const cl = climbers[i];
      if (cl.side !== F.side) continue;
      const span = s.D.id === 'brood' ? 900 : 560;
      const p = ((now * cl.v) / span + cl.ph) % 1;
      const y = BOTTOM_Y + 560 - p * span;
      if (y < v.y0 - 40 || y > v.y1 + 40) continue;
      const a = Math.min(1, p * 6, (1 - p) * 6);
      g.save();
      g.translate(edge(y) + cl.off * 0.2, y);
      g.rotate(-Math.PI / 2);
      g.scale(1, -1);
      put(g, `bug.${cl.id}.${Math.floor(now * 7 + i) & 1}`, 0, 0, a, cl.k);
      g.restore();
      glow(g, edge(y) + 12, y - 22 * cl.k, 16, '#a8c860', 0.5 * a);
    }
  }

  return { art, torn, ladder, beam, bracket, plating, crew, raider, Bake, cliffs, backdrop, farWar, fog, depth, growth, skyFor, war, rodOf, rodTip, wisps: () => skyFor(null).wisps, DEEP, W, bakeScale: RS };
};
