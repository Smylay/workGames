// Copy That: a lane battle in an office overrun by living ink.
//
// Printers at the foot of each floor fire paper people up the lane. The copier bar across the
// middle turns every one that walks through it into a crowd of copies, and the copies soak up
// the ink horde one for one. Steer the printers over the side bays instead to unbox another
// printer (left) or upgrade one into a three-tray press (right). Clear the horde, jam the
// shredder that walks behind it, and don't let the ink reach the desk line.
//
// The sim runs at a fixed 60 Hz in lane coordinates (x across, z up the lane); drawing projects
// them in perspective. Crowds are counts, not agents: the ink horde and the paper block are
// drawn as pre-rendered rows, and only the sheets walking between the printers and the front
// are individual. Test hooks live on window.__copyThat when the URL has ?debug.
WorkGames.registerGame('copy-that', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/copy-that/style.css');
    if (signal.aborted) return;
    root.classList.add('ct');
    const DEBUG = /[?&]debug\b/.test(location.search);
    const TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

    // ============================================================ geometry and tuning
    const WORLD = { width: 600, height: 820 };
    const DT = 1 / 60;
    const RES = 2; // sprite pixels per world pixel
    const TAU = Math.PI * 2;
    const CORR = 150; // half-width of the ink lane, and of the copier
    // Side columns, either side of the lane between low walls. Column i (0 nearest the lane) is
    // centred at colX(i); a floor is as wide as its side with the most columns.
    const COL_W = 120;
    const COL_GAP = 10;
    const colX = (i) => CORR + COL_GAP + COL_W / 2 + i * (COL_W + COL_GAP);
    const GATE_Z = 380; // the copier bar
    const LOSE_Z = 60; // the desk line: ink here ends the floor
    const TOP_Z = 1900; // far end of what is drawn
    const START_Z = 1250; // where a horde's front starts
    const PUSH_LIMIT = 1400; // paper can't push the front further than this
    // Perspective: scale sc(z) = PD / (PD + z); screen y = Y0 - PK * (1 - sc(z)).
    const Y0 = 700;
    const PD = 1975;
    const PK = 1580;
    // Crowds: both blocks are COLS wide and one row is SPZ deep.
    const COLS = 22;
    const SPX = (CORR * 2) / COLS;
    const SPZ = 15;
    const SHEET_SPEED = 230;
    const COPY_SPEED = 320;
    const PAPER_MARCH = 90; // the paper block walking up to meet the enemy
    const BATTERY_SPEED = 1100;
    const FIRE_EVERY = 0.5; // a printer sheet, or a press volley of three (Fast feed shortens it)
    const PRESS_SHOTS = 3;
    const MAX_LAUNCHERS = 16;
    const PCAP = COLS * 18; // paper rows that fight at once (deeper rows only push)
    const KILL_PER_SHEET = 0.5; // each fighting sheet spends itself at this rate, hitting for its strength
    const PUSH_SPEED = 34;
    const BOSS_HOLD = 120; // paper needed in front of a shredder to stop it walking
    const BOSS_BITE = 40; // a shredder eats at full speed once this much paper is at its blades
    const UNIT_K = 1.15; // drawn size of sheets and blots
    const LAUNCHER_K = 1.2; // drawn size of printers and presses
    // The copier charges while sheets keep walking through it and drains when they stop.
    const FED_GRACE = 0.35; // seconds after the last sheet that still count as fed
    const RAMP = 12; // seconds from cold to hot, before upgrades
    const DRAIN = 6; // seconds from hot to cold
    // Economy. Mopping a whole floor (ink and shredder) pays PAY0 * PAY_G^k coins on floor k, and
    // every blot pays its share, so a lost play still earns. Clearing it adds CLEAR_BONUS of that.
    // Upgrade prices climb PRICE_GROWTH with every upgrade bought: a little faster than PAY_G every
    // 14 upgrades (about what the autopilot needs to clear the next floor), to absorb Overtime pay,
    // so a play buys about one upgrade.
    const PAY0 = 100;
    const PAY_G = 1.6;
    const CLEAR_BONUS = 0.25;
    const OT_PAY = 0.1; // an Overtime wave pays this share of a floor of the same difficulty
    const PRICE0 = 40;
    const PRICE_GROWTH = 1.038;
    const BOSS_SHARE = 0.35; // shredder health, as a share of the floor's ink strength
    const BOSS_EAT = 1 / 70; // shredder bite: strength a second, as a share of the ink strength

    const TINTS = [
      ['#5c6577', '#2b303b', '#ffb02e'],
      ['#6b5b4c', '#30261f', '#ffd166'],
      ['#4f6b73', '#20323a', '#7dffb0'],
      ['#71506b', '#33202f', '#ff8fb1'],
      ['#4d5a80', '#1f2640', '#8fd3ff'],
      ['#7a5a3a', '#3a2412', '#ff9f43'],
      ['#3f4a55', '#14181d', '#ff5f5f'],
    ];

    // Side columns. Each one stacks: every buy adds a level for the rest of the floor and doubles
    // its price (base, in sheets, before the floor's cost and Bulk buy). The toner bomb is the one
    // exception: a blast at the front each time it fills. Effects read G.lv (levels by type).
    const OBJ = {
      printer: { cap: '+1 PRINTER', color: '#ffd166', base: 4 },
      press: { cap: 'PRESS ×3', color: '#8fd3ff', base: 30 },
      coffee: { cap: 'FIRE RATE +20%', color: '#ffb27a', base: 20 },
      stapler: { cap: 'STAPLER +1', color: '#ff8fb1', base: 30 },
      refill: { cap: 'COPIER MAX +1', color: '#7dffb0', base: 30 },
      cash: { cap: 'COINS +25%', color: '#9dff8a', base: 15 },
      fan: { cap: 'INK SPEED −12%', color: '#bfe6ff', base: 20, debuff: true },
      blotter: { cap: 'INK HEALTH −7%', color: '#d6b3ff', base: 25, debuff: true },
      jam: { cap: 'SHRED BITE −15%', color: '#ff9f43', base: 25, debuff: true },
      toner: { cap: 'TONER BOMB', color: '#c9a0ff', base: 40 },
    };
    const COL_GROWTH = 2;
    const COFFEE_STEP = 0.2; // fire rate per coffee level
    const FAN_STEP = 0.88; // ink and shredder walking speed, per fan level
    const BLOT_STEP = 0.93; // ink toughness, per blotter level
    const JAM_STEP = 0.85; // shredder bite, per jam level
    const CASH_STEP = 0.25; // coins from this floor, per petty cash level
    const STAPLE_SHARE = 0.4; // each stapler level hits for this share of the printers' raw output
    const TONER_SHARE = 0.08; // a toner bomb takes this share of the floor's ink strength

    // Ten floors. ink: blots in the horde; tough: strength of one blot (a sheet starts at 1);
    // speed: how fast it walks (lane units a second); push: how hard it shoves (paper at the
    // front needed to hold it, as a share of 18 full rows); cost: scales column prices; left and
    // right: the side columns, nearest the lane first.
    const FLOORS = [
      { name: 'Mailroom', tough: 8.4, left: ['printer', 'coffee'], right: ['press', 'cash'], boss: { name: 'Shredlet', size: 0.62, tint: 0 } },
      { name: 'Reception', tough: 24.7, left: ['printer', 'fan'], right: ['press', 'coffee'], boss: { name: 'Paper Jaws', size: 0.7, tint: 1 } },
      { name: 'Accounts', tough: 17.1, left: ['printer', 'cash', 'toner'], right: ['press', 'blotter'], boss: { name: 'The Auditor', size: 0.78, tint: 2 } },
      { name: 'Human Resources', tough: 42.5, left: ['coffee', 'printer'], right: ['press', 'stapler', 'fan'], boss: { name: 'Confidential Bin', size: 0.85, tint: 3 } },
      { name: 'IT Support', tough: 24.5, left: ['printer', 'stapler', 'cash'], right: ['refill', 'press', 'coffee'], boss: { name: 'Cross-Cut 3000', size: 0.92, tint: 4 } },
      { name: 'Legal', tough: 33.8, left: ['printer', 'toner', 'jam'], right: ['press', 'fan', 'blotter'], boss: { name: 'The Redactor', size: 1, tint: 6 } },
      { name: 'Marketing', tough: 44.9, left: ['coffee', 'printer', 'refill'], right: ['press', 'stapler', 'cash'], boss: { name: 'Brand Grinder', size: 1.06, tint: 5 } },
      { name: 'Archives', tough: 39.6, left: ['printer', 'fan', 'toner'], right: ['press', 'refill', 'jam'], boss: { name: 'Archive Eater', size: 1.12, tint: 1 } },
      { name: 'R&D', tough: 62, left: ['stapler', 'printer', 'blotter'], right: ['press', 'coffee', 'cash'], boss: { name: 'Prototype X', size: 1.18, tint: 2 } },
      { name: 'Boardroom', tough: 77, left: ['printer', 'refill', 'fan'], right: ['press', 'jam', 'blotter'], boss: { name: 'The Shred King', size: 1.26, tint: 6 } },
    ];
    FLOORS.forEach((f, k) => {
      f.ink = Math.round(360 * Math.pow(1.25, k));
      f.speed = 15 + 0.8 * k;
      f.push = 0.35 + 0.05 * k;
      f.cost = 1 + 0.15 * k;
      f.boss.speed = 11 + 0.4 * k;
      f.pay = PAY0 * Math.pow(PAY_G, k);
    });
    const BOSS_NAMES = FLOORS.map((f) => f.boss.name);
    /** A floor's full config: the shredder's health and bite scale with the ink's strength. */
    function withBoss(f) {
      const S = f.ink * f.tough;
      return { ...f, boss: f.boss ? { ...f.boss, hp: S * BOSS_SHARE, chomp: S * BOSS_EAT } : null };
    }

    /** Overtime: endless waves that keep your printers. Two waves for every floor of difficulty. */
    const OT_LEFT = ['printer', 'coffee', 'toner'];
    const OT_RIGHT = ['press', 'stapler', 'fan'];
    function overtimeWave(w) {
      const k = (w - 1) / 2;
      const last = FLOORS.length - 1;
      const lo = Math.min(last - 1, Math.floor(k));
      const t = k - lo;
      const a = FLOORS[lo];
      const b = FLOORS[lo + 1];
      const lerp = (p, q) => p + (q - p) * t;
      const bossNo = Math.floor(w / 3);
      return withBoss({
        name: 'Overtime',
        ink: Math.round(a.ink * Math.pow(b.ink / a.ink, t)),
        tough: a.tough * Math.pow(b.tough / a.tough, t),
        speed: Math.min(30, lerp(a.speed, b.speed)),
        push: lerp(a.push, b.push),
        cost: lerp(a.cost, b.cost),
        pay: OT_PAY * PAY0 * Math.pow(PAY_G, k),
        left: OT_LEFT,
        right: OT_RIGHT,
        boss:
          w % 3 === 0
            ? { name: BOSS_NAMES[(bossNo - 1) % BOSS_NAMES.length], speed: lerp(a.boss.speed, b.boss.speed), size: Math.min(1.26, 0.62 + 0.06 * bossNo), tint: bossNo % TINTS.length }
            : null,
      });
    }

    // Upgrades, bought between plays and kept for good. val(level) is the stat; every upgrade
    // bought raises the price of the next (w weights the price of the big ones).
    const UPGRADES = [
      { id: 'paper', name: 'Card stock', what: 'Sheet strength', max: 40, val: (L) => Math.pow(1.07, L), show: (v) => `×${v.toFixed(2)}` },
      { id: 'rate', name: 'Fast feed', what: 'Fire rate', max: 30, val: (L) => Math.pow(0.965, L), show: (v) => `×${(1 / v).toFixed(2)}` },
      { id: 'base', name: 'Base copies', what: 'Cold copier', max: 24, val: (L) => 1.5 + 0.25 * L, show: (v) => `×${v.toFixed(2)}` },
      { id: 'peak', name: 'Max copies', what: 'Hot copier', max: 24, val: (L) => 4 + 0.5 * L, show: (v) => `×${v.toFixed(1)}` },
      { id: 'warm', name: 'Warm-up', what: 'Cold to hot', max: 20, val: (L) => Math.pow(0.93, L), show: (v) => `${(RAMP * v).toFixed(1)} s` },
      { id: 'start', name: 'Spare printer', what: 'Printers at start', max: 6, w: 3, val: (L) => 1 + L, show: (v) => String(v) },
      { id: 'bulk', name: 'Bulk buy', what: 'Column prices', max: 15, val: (L) => Math.pow(0.95, L), show: (v) => `${Math.round(v * 100)}%` },
      { id: 'pay', name: 'Overtime pay', what: 'Coins', max: 20, val: (L) => Math.pow(1.04, L), show: (v) => `×${v.toFixed(2)}` },
    ];
    const UPGRADE = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
    const levelsOf = (up) => UPGRADES.reduce((n, u) => n + (up[u.id] || 0), 0);
    const upgradePrice = (u, up) => Math.round(PRICE0 * Math.pow(PRICE_GROWTH, levelsOf(up)) * (u.w || 1));
    /** What a set of upgrade levels does in play. */
    function statsFor(up) {
      const v = (id) => UPGRADE[id].val(up[id] || 0);
      return { str: v('paper'), fireEvery: FIRE_EVERY * v('rate'), base: v('base'), peak: v('peak'), ramp: RAMP * v('warm'), drain: DRAIN / v('warm'), start: v('start'), bulk: v('bulk'), pay: v('pay') };
    }

    // Battery formation: a hex blob that grows outwards from the middle.
    const SLOTS = (() => {
      const out = [];
      for (let r = -3; r <= 1; r++) {
        for (let c = -4; c <= 4; c++) {
          const x = c * 30 + (r & 1 ? 15 : 0);
          const z = r * 25;
          out.push({ x, z, d: x * x + (z - 5) * (z - 5) * 1.6 });
        }
      }
      out.sort((a, b) => a.d - b.d || a.x - b.x);
      return out.slice(0, MAX_LAUNCHERS);
    })();

    // ============================================================ helpers
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const rand = (a, b) => a + Math.random() * (b - a);
    function rng(seed) {
      let s = seed >>> 0 || 1;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const fmt = (n) => {
      n = Math.max(0, Math.round(n));
      if (n >= 100000) return `${Math.round(n / 1000)}k`;
      if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
      return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    };
    const FONT = getComputedStyle(document.body).fontFamily || 'Arial, sans-serif';
    const font = (weight, size) => `${weight} ${Math.max(1, size).toFixed(1)}px ${FONT}`;

    // Projection. cx follows the canvas width (fit: 'height' shows more office on wide screens).
    let cx = WORLD.width / 2;
    const sc = (z) => PD / (PD + z);
    const py = (z) => Y0 - PK * (1 - sc(z));
    const px = (x, z) => cx + (x - camX) * sc(z);

    function roundRect(g, x, y, w, hh, r) {
      r = Math.min(r, w / 2, hh / 2);
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + hh, r);
      g.arcTo(x + w, y + hh, x, y + hh, r);
      g.arcTo(x, y + hh, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }
    function ellipse(g, x, y, rx, ry) {
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
    }

    // ============================================================ sprites (drawn once, in code)
    /** A sprite is w x h world units, anchored at its bottom centre (its feet). */
    function makeSprite(w, hh, paint) {
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * RES);
      c.height = Math.ceil(hh * RES);
      const g = c.getContext('2d');
      g.scale(RES, RES);
      paint(g, w, hh);
      return { img: c, w, h: hh };
    }

    function paintSheet(g, fill, edge, glow) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      ellipse(g, 8, 22.6, 6, 1.7);
      const path = () => {
        g.beginPath();
        g.arc(8, 5, 3.4, 0, TAU);
        g.moveTo(5.2, 8.4);
        g.lineTo(10.8, 8.4);
        g.lineTo(12.8, 17.2);
        g.lineTo(3.2, 17.2);
        g.closePath();
        roundRect(g, 0.8, 9.2, 14.4, 2.5, 1.2);
        g.rect(4.7, 16.5, 2.6, 5.9);
        g.rect(8.7, 16.5, 2.6, 5.9);
      };
      if (glow) {
        g.shadowColor = glow;
        g.shadowBlur = 5;
      }
      path();
      g.strokeStyle = edge;
      g.lineWidth = 1.8;
      g.lineJoin = 'round';
      g.stroke();
      g.shadowBlur = 0;
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.09)';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(8, 2);
      g.lineTo(8, 22);
      g.stroke();
      g.fillStyle = '#3a3f47';
      ellipse(g, 6.8, 4.7, 0.5, 0.55);
      ellipse(g, 9.2, 4.7, 0.5, 0.55);
    }

    function paintBlot(g, seed, light, dark) {
      const r = rng(seed);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      ellipse(g, 9, 20.8, 7, 1.8);
      const n = 9;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const rr = 6.4 + r() * 1.7;
        pts.push([9 + Math.cos(a) * rr, 12.6 + Math.sin(a) * rr * 0.95]);
      }
      g.beginPath();
      g.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2);
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const q = pts[(i + 1) % n];
        g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      }
      g.closePath();
      g.moveTo(7.6, 18.8);
      g.arc(5.6, 18.8, 2, 0, TAU);
      g.moveTo(13.6, 19.2);
      g.arc(12.2, 19.2, 1.4, 0, TAU);
      const grad = g.createRadialGradient(6.5, 9, 0.5, 9, 12.5, 9.5);
      grad.addColorStop(0, light);
      grad.addColorStop(1, dark);
      g.fillStyle = grad;
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.32)';
      ellipse(g, 6, 8.3, 1.8, 1.1);
      g.fillStyle = '#fff';
      ellipse(g, 6.5, 12.3, 1.8, 2.1);
      ellipse(g, 11.5, 12.3, 1.8, 2.1);
      g.fillStyle = '#120e24';
      ellipse(g, 6.8, 13, 0.9, 1);
      ellipse(g, 11.2, 13, 0.9, 1);
      g.strokeStyle = '#120e24';
      g.lineWidth = 1.1;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(4.4, 9.6);
      g.lineTo(7.9, 10.7);
      g.moveTo(13.6, 9.6);
      g.lineTo(10.1, 10.7);
      g.stroke();
    }

    const SHEET = makeSprite(16, 24, (g) => paintSheet(g, '#fbfaf5', '#8792a0'));
    const COPY = makeSprite(16, 24, (g) => paintSheet(g, '#e6ffee', '#3fcf7c', 'rgba(80,255,150,0.9)'));
    const BLOTS = [
      ['#6a5ac4', '#1d1740'],
      ['#7b4fb0', '#24123d'],
      ['#4c5fb8', '#151b3e'],
      ['#5d4aa0', '#191433'],
    ].map(([light, dark], i) => makeSprite(18, 22, (g) => paintBlot(g, 11 + i * 7, light, dark)));

    const PRINTER = makeSprite(34, 32, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.28)';
      ellipse(g, 17, 30.4, 15.5, 2.4);
      g.fillStyle = '#d6cdb6';
      g.strokeStyle = '#776f5c';
      g.lineWidth = 1;
      g.beginPath();
      roundRect(g, 3, 12.5, 28, 17, 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#f4efe2';
      g.beginPath();
      g.moveTo(5.5, 6);
      g.lineTo(28.5, 6);
      g.lineTo(31, 12.5);
      g.lineTo(3, 12.5);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.fillRect(11, 1.5, 12, 7.5);
      g.strokeStyle = '#c5cbd3';
      g.lineWidth = 0.6;
      g.strokeRect(11, 1.5, 12, 7.5);
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        g.moveTo(12.5, 3.4 + i * 1.6);
        g.lineTo(21.5 - i * 2, 3.4 + i * 1.6);
      }
      g.stroke();
      g.fillStyle = '#2b2d33';
      g.fillRect(9, 8.2, 16, 2.2);
      g.fillStyle = '#4f7a80';
      g.fillRect(6, 15.5, 9, 4.2);
      g.fillStyle = '#9ff3e0';
      g.fillRect(7, 16.5, 5, 1.2);
      g.fillStyle = '#45f08a';
      ellipse(g, 26, 17.4, 1.4, 1.4);
      g.fillStyle = '#bdb39a';
      g.fillRect(7.5, 23.5, 19, 4);
      g.fillStyle = '#fff';
      g.fillRect(9.5, 22.3, 15, 2);
    });

    const PRESS = makeSprite(44, 40, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.3)';
      ellipse(g, 22, 38.4, 20, 3);
      g.strokeStyle = '#2e3a46';
      g.lineWidth = 1;
      g.fillStyle = '#5f7489';
      g.beginPath();
      roundRect(g, 3, 15, 38, 22, 2.5);
      g.fill();
      g.stroke();
      g.fillStyle = '#93a9bc';
      g.beginPath();
      g.moveTo(6, 7);
      g.lineTo(38, 7);
      g.lineTo(41, 15);
      g.lineTo(3, 15);
      g.closePath();
      g.fill();
      g.stroke();
      for (let i = 0; i < 3; i++) {
        const x = 8.5 + i * 10;
        g.fillStyle = '#fff';
        g.fillRect(x + 0.8, 1.5, 6, 7);
        g.fillStyle = '#1f262e';
        g.fillRect(x, 8.4, 7.6, 2.2);
      }
      g.fillStyle = '#f39237';
      g.fillRect(3, 27, 38, 3.2);
      g.fillStyle = '#e8eef2';
      ellipse(g, 11, 21, 3.2, 3.2);
      g.strokeStyle = '#c0392b';
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(11, 21);
      g.lineTo(13, 19.2);
      g.stroke();
      g.strokeStyle = '#3a4856';
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < 4; i++) {
        g.moveTo(20 + i * 4.5, 18.5);
        g.lineTo(20 + i * 4.5, 24.5);
      }
      g.stroke();
      g.fillStyle = '#45f08a';
      ellipse(g, 37, 20, 1.4, 1.4);
      g.fillStyle = '#2b3540';
      g.fillRect(6, 31.5, 32, 3);
    });

    const BOX = makeSprite(40, 34, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.28)';
      ellipse(g, 20, 32.4, 18, 2.4);
      g.strokeStyle = '#7b5530';
      g.lineWidth = 1;
      g.fillStyle = '#c38f55';
      g.fillRect(3, 11, 34, 21);
      g.strokeRect(3, 11, 34, 21);
      g.fillStyle = '#d9a86e';
      g.beginPath();
      g.moveTo(6, 4);
      g.lineTo(34, 4);
      g.lineTo(37, 11);
      g.lineTo(3, 11);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#ead6a0';
      g.beginPath();
      g.moveTo(18, 4);
      g.lineTo(22, 4);
      g.lineTo(22.4, 11);
      g.lineTo(17.6, 11);
      g.closePath();
      g.fill();
      g.fillRect(17.6, 11, 4.8, 6);
      g.strokeStyle = '#5a3d22';
      g.lineWidth = 1.1;
      g.strokeRect(11, 20, 18, 8);
      g.fillStyle = '#5a3d22';
      g.fillRect(14, 18, 12, 2);
      g.beginPath();
      g.moveTo(6, 22);
      g.lineTo(7.5, 19.5);
      g.lineTo(9, 22);
      g.moveTo(31, 22);
      g.lineTo(32.5, 19.5);
      g.lineTo(34, 22);
      g.stroke();
    });

    const CRATE = makeSprite(50, 42, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.3)';
      ellipse(g, 25, 40.4, 23, 3);
      g.strokeStyle = '#5b3816';
      g.lineWidth = 1;
      g.fillStyle = '#b07b45';
      g.fillRect(3, 13, 44, 26);
      g.strokeRect(3, 13, 44, 26);
      g.fillStyle = '#c99257';
      g.beginPath();
      g.moveTo(7, 5);
      g.lineTo(43, 5);
      g.lineTo(47, 13);
      g.lineTo(3, 13);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = 'rgba(70,40,15,0.55)';
      g.beginPath();
      for (let i = 1; i < 4; i++) {
        g.moveTo(3, 13 + i * 6.5);
        g.lineTo(47, 13 + i * 6.5);
      }
      g.moveTo(3, 13);
      g.lineTo(47, 39);
      g.stroke();
      g.fillStyle = 'rgba(40,25,10,0.8)';
      g.font = `800 8px ${FONT}`;
      g.textAlign = 'center';
      g.fillText('PRESS', 25, 30);
    });

    const COPIER = makeSprite(42, 74, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.3)';
      ellipse(g, 21, 72.4, 19, 3);
      g.strokeStyle = '#6b6658';
      g.lineWidth = 1;
      g.fillStyle = '#ddd7c8';
      g.beginPath();
      roundRect(g, 4, 22, 34, 49, 3);
      g.fill();
      g.stroke();
      g.fillStyle = '#c5bfae';
      g.beginPath();
      roundRect(g, 1.5, 13, 39, 10, 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#7fb8c9';
      g.fillRect(6, 15.5, 30, 3);
      g.fillStyle = '#34424d';
      g.fillRect(7, 25, 28, 7);
      g.fillStyle = '#45f08a';
      ellipse(g, 11, 28.5, 1.3, 1.3);
      g.fillStyle = '#ffb02e';
      ellipse(g, 15.5, 28.5, 1.3, 1.3);
      g.fillStyle = '#9ff3e0';
      g.fillRect(20, 27, 12, 3);
      g.strokeStyle = '#a69f8c';
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        g.moveTo(6, 40 + i * 10);
        g.lineTo(36, 40 + i * 10);
      }
      g.stroke();
      g.fillStyle = '#8a8472';
      for (let i = 0; i < 3; i++) g.fillRect(17, 43 + i * 10, 8, 2);
      g.fillStyle = '#4b4f57';
      g.fillRect(6, 68, 30, 3);
    });

    const DESK = makeSprite(96, 66, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      ellipse(g, 48, 64, 44, 4);
      g.fillStyle = '#3e3328';
      g.fillRect(8, 34, 5, 30);
      g.fillRect(83, 34, 5, 30);
      g.fillStyle = '#7a5f45';
      g.fillRect(2, 28, 92, 8);
      g.fillStyle = '#8f7254';
      g.fillRect(2, 26, 92, 3);
      g.fillStyle = '#1d222b';
      g.fillRect(30, 4, 36, 22);
      g.fillStyle = '#3d6f8f';
      g.fillRect(32, 6, 32, 17);
      g.fillStyle = 'rgba(160,220,255,0.35)';
      g.fillRect(34, 8, 14, 3);
      g.fillStyle = '#2a2f38';
      g.fillRect(45, 23, 6, 4);
      g.fillStyle = '#efe9da';
      g.fillRect(70, 20, 12, 7);
      g.fillStyle = '#c9c2b0';
      g.fillRect(72, 18, 8, 3);
    });

    const PLANT = makeSprite(32, 58, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      ellipse(g, 16, 56, 11, 2.5);
      const leaf = (x, y, a, c) => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.fillStyle = c;
        g.beginPath();
        g.ellipse(0, -9, 3.6, 10, 0, 0, TAU);
        g.fill();
        g.restore();
      };
      for (let i = 0; i < 9; i++) leaf(16, 38, -1.1 + i * 0.28, i % 2 ? '#3f8f5a' : '#2f7449');
      g.fillStyle = '#b0623c';
      g.beginPath();
      g.moveTo(8, 38);
      g.lineTo(24, 38);
      g.lineTo(22, 55);
      g.lineTo(10, 55);
      g.closePath();
      g.fill();
      g.fillStyle = '#c97a50';
      g.fillRect(7, 37, 18, 3);
    });

    const CABINET = makeSprite(36, 66, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      ellipse(g, 18, 64, 16, 2.5);
      g.fillStyle = '#7d8691';
      g.fillRect(3, 4, 30, 60);
      g.strokeStyle = '#4b525b';
      g.lineWidth = 1;
      g.strokeRect(3, 4, 30, 60);
      for (let i = 0; i < 4; i++) {
        g.strokeRect(6, 7 + i * 14.5, 24, 12.5);
        g.fillStyle = '#c3c9d0';
        g.fillRect(14, 11 + i * 14.5, 8, 2);
      }
    });

    const COOLER = makeSprite(26, 66, (g) => {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      ellipse(g, 13, 64, 10, 2.2);
      g.fillStyle = '#e8ecef';
      g.fillRect(5, 28, 16, 36);
      g.fillStyle = 'rgba(120,190,255,0.75)';
      g.beginPath();
      roundRect(g, 6, 3, 14, 26, 5);
      g.fill();
      g.fillStyle = '#4aa3ff';
      g.fillRect(9, 36, 3, 3);
      g.fillStyle = '#ff6b6b';
      g.fillRect(14, 36, 3, 3);
    });

    // Column props: what each side column delivers, standing behind its pad.
    const PROPS = {
      coffee: makeSprite(40, 52, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 20, 50, 17, 2.6);
        g.fillStyle = '#2d2f36';
        g.beginPath();
        roundRect(g, 5, 6, 30, 43, 3);
        g.fill();
        g.fillStyle = '#4a4d57';
        g.fillRect(5, 6, 30, 9);
        g.fillStyle = '#ff6b4a';
        ellipse(g, 29, 10.5, 1.6, 1.6);
        g.fillStyle = '#16171b';
        g.fillRect(9, 18, 22, 20);
        g.fillStyle = 'rgba(200,230,255,0.55)';
        g.beginPath();
        roundRect(g, 12, 24, 16, 13, 3);
        g.fill();
        g.fillStyle = '#6b3b1f';
        g.fillRect(13, 30, 14, 6);
        g.fillStyle = '#f4efe2';
        g.beginPath();
        roundRect(g, 14, 40, 12, 8, 2);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.7)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(17, 4);
        g.quadraticCurveTo(14, 1, 17, -2);
        g.moveTo(23, 4);
        g.quadraticCurveTo(26, 1, 23, -2);
        g.stroke();
      }),
      fan: makeSprite(48, 56, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 24, 54, 15, 2.4);
        g.fillStyle = '#5d6470';
        g.fillRect(21, 32, 6, 18);
        g.beginPath();
        roundRect(g, 12, 48, 24, 5, 2);
        g.fill();
        g.fillStyle = '#cfe9ff';
        ellipse(g, 24, 22, 20, 20);
        g.fillStyle = '#7fb7e6';
        for (let i = 0; i < 3; i++) {
          g.save();
          g.translate(24, 22);
          g.rotate((i * TAU) / 3 + 0.4);
          g.beginPath();
          g.ellipse(0, -9, 5, 9, 0.3, 0, TAU);
          g.fill();
          g.restore();
        }
        g.fillStyle = '#3c4350';
        ellipse(g, 24, 22, 3.5, 3.5);
        g.strokeStyle = '#8d97a5';
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(24, 22, 20, 0, TAU);
        for (let i = 0; i < 8; i++) {
          const a = (i * TAU) / 8;
          g.moveTo(24, 22);
          g.lineTo(24 + Math.cos(a) * 20, 22 + Math.sin(a) * 20);
        }
        g.stroke();
      }),
      stapler: makeSprite(56, 34, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 28, 32, 25, 2.6);
        g.fillStyle = '#2a2d33';
        g.beginPath();
        roundRect(g, 3, 24, 50, 7, 3);
        g.fill();
        g.fillStyle = '#e0435a';
        g.beginPath();
        g.moveTo(6, 22);
        g.lineTo(46, 9);
        g.quadraticCurveTo(54, 8, 53, 15);
        g.lineTo(52, 20);
        g.lineTo(8, 25);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.3)';
        g.beginPath();
        g.moveTo(10, 20);
        g.lineTo(46, 11);
        g.lineTo(46, 13);
        g.lineTo(10, 22);
        g.closePath();
        g.fill();
        g.fillStyle = '#9aa3ad';
        ellipse(g, 8, 23, 3, 3);
      }),
      toner: makeSprite(50, 34, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 25, 32, 22, 2.6);
        g.fillStyle = '#2b2440';
        g.beginPath();
        roundRect(g, 4, 12, 42, 18, 6);
        g.fill();
        g.fillStyle = '#7d5bd6';
        g.fillRect(8, 16, 34, 6);
        g.fillStyle = '#c9a0ff';
        g.fillRect(8, 16, 12, 6);
        g.strokeStyle = '#d9c38a';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(42, 13);
        g.quadraticCurveTo(48, 4, 44, 1);
        g.stroke();
        g.fillStyle = '#ffd166';
        ellipse(g, 44, 1.5, 2.2, 2.2);
      }),
      cash: makeSprite(44, 42, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 22, 40, 19, 2.6);
        g.fillStyle = '#2f6b45';
        g.beginPath();
        roundRect(g, 4, 14, 36, 25, 3);
        g.fill();
        g.fillStyle = '#3f8a5a';
        g.beginPath();
        g.moveTo(7, 6);
        g.lineTo(37, 6);
        g.lineTo(40, 14);
        g.lineTo(4, 14);
        g.closePath();
        g.fill();
        g.fillStyle = '#c8f7c5';
        g.fillRect(12, 2, 20, 6);
        g.fillStyle = '#d7f5d0';
        g.font = `900 16px ${FONT}`;
        g.textAlign = 'center';
        g.fillText('$', 22, 33);
      }),
      refill: makeSprite(44, 40, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 22, 38, 19, 2.6);
        g.fillStyle = '#123a28';
        g.strokeStyle = '#9dffc6';
        g.lineWidth = 1.5;
        g.beginPath();
        roundRect(g, 4, 10, 36, 26, 5);
        g.fill();
        g.stroke();
        g.fillStyle = '#7dffb0';
        g.font = `900 15px ${FONT}`;
        g.textAlign = 'center';
        g.fillText('+1', 22, 29);
        g.fillStyle = '#d6cdb6';
        g.fillRect(10, 4, 24, 6);
      }),
      blotter: makeSprite(48, 34, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 24, 32, 21, 2.6);
        g.fillStyle = '#5b3a24';
        g.beginPath();
        roundRect(g, 3, 20, 42, 11, 3);
        g.fill();
        g.fillStyle = '#efe6f7';
        g.beginPath();
        g.moveTo(5, 21);
        g.quadraticCurveTo(24, 6, 43, 21);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(90,60,170,0.55)';
        ellipse(g, 18, 18, 4, 2);
        ellipse(g, 29, 16, 3, 1.6);
        g.fillStyle = '#8a5a35';
        g.fillRect(21, 5, 6, 9);
        ellipse(g, 24, 5, 5, 2.5);
      }),
      jam: makeSprite(46, 40, (g) => {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        ellipse(g, 23, 38, 20, 2.6);
        g.fillStyle = '#f4efe2';
        g.strokeStyle = '#9aa3ad';
        g.lineWidth = 1;
        for (const [x, y, r] of [[15, 30, 8], [30, 31, 7], [22, 22, 9]]) {
          g.beginPath();
          for (let i = 0; i < 9; i++) {
            const a = (i * TAU) / 9;
            const rr = r * (i % 2 ? 0.75 : 1);
            g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          g.closePath();
          g.fill();
          g.stroke();
        }
        g.fillStyle = '#ff9f43';
        g.beginPath();
        g.moveTo(34, 2);
        g.lineTo(44, 18);
        g.lineTo(24, 18);
        g.closePath();
        g.fill();
        g.fillStyle = '#2a1a08';
        g.fillRect(33, 7, 2, 6);
        g.fillRect(33, 14.5, 2, 2);
      }),
    };

    const bossSprites = new Map();
    function bossSprite(tint, open) {
      const key = `${tint}:${open ? 1 : 0}`;
      if (!bossSprites.has(key)) {
        const [body, dark, eye] = TINTS[tint % TINTS.length];
        bossSprites.set(
          key,
          makeSprite(150, 160, (g) => {
            g.fillStyle = 'rgba(0,0,0,0.35)';
            ellipse(g, 75, 156, 62, 8);
            g.fillStyle = '#1e2129';
            g.beginPath();
            roundRect(g, 38, 126, 20, 30, 5);
            roundRect(g, 92, 126, 20, 30, 5);
            g.fill();
            g.fillStyle = '#2b2f38';
            g.beginPath();
            roundRect(g, 32, 148, 30, 9, 4);
            roundRect(g, 88, 148, 30, 9, 4);
            g.fill();
            // clamp arms
            g.strokeStyle = dark;
            g.lineWidth = 9;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(22, 70);
            g.lineTo(6, 96);
            g.lineTo(14, 116);
            g.moveTo(128, 70);
            g.lineTo(144, 96);
            g.lineTo(136, 116);
            g.stroke();
            g.fillStyle = '#c9ced8';
            ellipse(g, 14, 118, 6, 5);
            ellipse(g, 136, 118, 6, 5);
            // body
            const grad = g.createLinearGradient(0, 40, 0, 136);
            grad.addColorStop(0, body);
            grad.addColorStop(1, dark);
            g.fillStyle = grad;
            g.strokeStyle = '#111318';
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(20, 44);
            g.lineTo(130, 44);
            g.lineTo(124, 136);
            g.lineTo(26, 136);
            g.closePath();
            g.fill();
            g.stroke();
            // bin window full of shreds
            g.fillStyle = 'rgba(10,12,16,0.65)';
            g.beginPath();
            roundRect(g, 40, 108, 70, 22, 4);
            g.fill();
            g.strokeStyle = 'rgba(255,255,255,0.75)';
            g.lineWidth = 1.2;
            g.beginPath();
            for (let i = 0; i < 14; i++) {
              const x = 44 + i * 4.6;
              g.moveTo(x, 128);
              g.lineTo(x + (i % 3) - 1, 113 + (i % 4) * 2);
            }
            g.stroke();
            // lid
            g.fillStyle = '#8b93a5';
            g.strokeStyle = '#111318';
            g.lineWidth = 2;
            g.beginPath();
            roundRect(g, 12, 28, 126, 20, 5);
            g.fill();
            g.stroke();
            g.fillStyle = 'rgba(255,255,255,0.25)';
            g.fillRect(18, 31, 114, 4);
            g.fillStyle = '#ff4d4d';
            ellipse(g, 124, 38, 3, 3);
            // eyes
            g.fillStyle = '#0d0f14';
            g.beginPath();
            roundRect(g, 36, 56, 30, 18, 6);
            roundRect(g, 84, 56, 30, 18, 6);
            g.fill();
            g.shadowColor = eye;
            g.shadowBlur = 8;
            g.fillStyle = eye;
            g.beginPath();
            g.moveTo(40, 60);
            g.lineTo(62, 66);
            g.lineTo(60, 71);
            g.lineTo(42, 71);
            g.closePath();
            g.moveTo(110, 60);
            g.lineTo(88, 66);
            g.lineTo(90, 71);
            g.lineTo(108, 71);
            g.closePath();
            g.fill();
            g.shadowBlur = 0;
            // the feed slot, with teeth
            const mh = open ? 20 : 7;
            const my = 84;
            g.fillStyle = '#050507';
            g.beginPath();
            roundRect(g, 30, my, 90, mh, 4);
            g.fill();
            g.fillStyle = '#e9edf2';
            g.beginPath();
            for (let i = 0; i < 11; i++) {
              const x = 32 + i * 8;
              g.moveTo(x, my);
              g.lineTo(x + 8, my);
              g.lineTo(x + 4, my + (open ? 7 : 4));
              g.moveTo(x, my + mh);
              g.lineTo(x + 8, my + mh);
              g.lineTo(x + 4, my + mh - (open ? 7 : 4));
            }
            g.fill();
            g.fillStyle = 'rgba(255,255,255,0.55)';
            g.font = `900 9px ${FONT}`;
            g.textAlign = 'center';
            g.fillText('SHRED', 75, 52);
          }),
        );
      }
      return bossSprites.get(key);
    }

    // Rows: COLS units across the lane, pre-drawn as strips. LAYOUTS keep each unit's spot so the
    // front ink row and the back paper row can be drawn unit by unit in the same places.
    const STRIP_PAD = 16;
    const STRIP_W = CORR * 2 + STRIP_PAD * 2;
    const STRIP_H = 36;
    const STRIP_BASE = 32;
    const RANK = (() => {
      const r = rng(99);
      const order = [...Array(COLS).keys()];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const rank = [];
      order.forEach((col, i) => (rank[col] = i));
      return rank;
    })();
    function layout(kind, seed, shift) {
      const r = rng(seed);
      const units = [];
      for (let i = 0; i < COLS; i++) {
        units.push({
          col: i,
          x: -CORR + SPX * (i + 0.25 + shift * 0.5) + (r() - 0.5) * 5,
          y: (r() - 0.5) * 4,
          k: UNIT_K * (0.92 + r() * 0.16),
          sp: kind === 'ink' ? BLOTS[Math.floor(r() * BLOTS.length)] : SHEET,
        });
      }
      units.sort((a, b) => a.y - b.y);
      return units;
    }
    function stripOf(units) {
      return makeSprite(STRIP_W, STRIP_H, (g) => {
        for (const u of units) {
          const w = u.sp.w * u.k;
          const hh = u.sp.h * u.k;
          g.drawImage(u.sp.img, u.x + CORR + STRIP_PAD - w / 2, STRIP_BASE + u.y - hh, w, hh);
        }
      });
    }
    const INK_LAYOUTS = [0, 1, 2, 3].map((i) => layout('ink', 300 + i, i % 2));
    const PAPER_LAYOUTS = [0, 1, 2, 3].map((i) => layout('paper', 400 + i, i % 2));
    const INK_STRIPS = INK_LAYOUTS.map(stripOf);
    const PAPER_STRIPS = PAPER_LAYOUTS.map(stripOf);

    // Scenery on the open-plan floor either side of the play area (seen on wide screens).
    const sceneryCache = new Map();
    function sceneryFor(court) {
      if (sceneryCache.has(court)) return sceneryCache.get(court);
      const o = court - 280; // the layout below was drawn for a floor 280 wide each side
      const out = [];
      for (const side of [-1, 1]) {
        for (let row = 0; row < 10; row++) {
          const z = -160 + row * 240;
          out.push({ x: side * (o + 400 + (row % 2) * 50), z, sp: DESK });
          out.push({ x: side * (o + 318), z: z + 120, sp: row % 3 === 1 ? COOLER : PLANT });
          out.push({ x: side * (o + 610 + (row % 2) * 40), z: z + 70, sp: CABINET });
          out.push({ x: side * (o + 820), z: z + 30, sp: DESK });
          out.push({ x: side * (o + 1060), z: z + 150, sp: row % 2 ? PLANT : CABINET });
          out.push({ x: side * (o + 1280), z: z + 60, sp: DESK });
        }
      }
      out.sort((a, b) => b.z - a.z);
      sceneryCache.set(court, out);
      return out;
    }

    // ============================================================ DOM
    const view = kit.viewport(root, signal, { ...WORLD, background: '#1c2028', fit: 'height' });
    const hud = kit.hud(root, [
      { id: 'floor', label: 'Floor', value: '1' },
      { id: 'ink', label: 'Ink', value: '0' },
      { id: 'coins', label: 'Coins', value: '0' },
    ]);
    const help = h('div', { class: 'ct-help' }, 'Mouse or ← → to aim the printers · Esc pause · M sound');
    root.append(help);
    const overlay = kit.overlay(root);

    let progress = { unlocked: 1, best: {}, overtime: 0, coins: 0, ...storage.get('progress', {}) };
    progress.up = { ...(progress.up || {}) };
    let prefs = { sound: 'off', ...storage.get('prefs', {}) };
    const saveProgress = () => storage.set('progress', progress);

    // ============================================================ sound (synthesised, off by default)
    const audio = (() => {
      let ac = null;
      let master = null;
      let on = false;
      const last = {};
      function ensure() {
        if (ac) return true;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.22;
        master.connect(ac.destination);
        return true;
      }
      function tone(freq, dur, type, vol, slide, delay = 0) {
        const t = ac.currentTime + delay;
        const o = ac.createOscillator();
        const gn = ac.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
        gn.gain.setValueAtTime(vol, t);
        gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(gn).connect(master);
        o.start(t);
        o.stop(t + dur + 0.02);
      }
      const GAP = { print: 90, copy: 110, feed: 70, clash: 130, chomp: 160 };
      return {
        set(value) {
          on = value;
          if (on && ensure() && ac.state === 'suspended') ac.resume();
        },
        play(name) {
          if (!on || !ac) return;
          const now = performance.now();
          if (GAP[name] && now - (last[name] || 0) < GAP[name]) return;
          last[name] = now;
          if (name === 'print') tone(rand(520, 600), 0.05, 'square', 0.05, 0.6);
          else if (name === 'copy') tone(rand(900, 1100), 0.12, 'sine', 0.06, 1.6);
          else if (name === 'feed') tone(rand(300, 340), 0.06, 'triangle', 0.08, 0.8);
          else if (name === 'clash') tone(rand(140, 190), 0.09, 'sawtooth', 0.04, 0.5);
          else if (name === 'chomp') tone(90, 0.16, 'sawtooth', 0.1, 0.4);
          else if (name === 'unlock') [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.14, 'square', 0.07, 1, i * 0.07));
          else if (name === 'win') [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.22, 'triangle', 0.1, 1, i * 0.1));
          else if (name === 'lose') [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'sawtooth', 0.07, 0.9, i * 0.16));
          else if (name === 'boss') tone(70, 0.6, 'sawtooth', 0.12, 0.5);
          else if (name === 'coin') [1318, 1760].forEach((f, i) => tone(f, 0.08, 'square', 0.05, 1, i * 0.06));
          else if (name === 'blast') tone(120, 0.5, 'sawtooth', 0.12, 0.3);
          else if (name === 'wind') tone(240, 0.45, 'triangle', 0.06, 2);
        },
        close() {
          if (ac) ac.close().catch(() => {});
        },
      };
    })();
    signal.addEventListener('abort', () => audio.close());
    function setSound(value) {
      prefs.sound = value;
      storage.set('prefs', prefs);
      audio.set(value === 'on');
    }

    // ============================================================ state
    let state = 'demo'; // demo | play | paused | ending | over
    let G = null;
    let particles = [];
    let decals = [];
    let time = 0;
    let demoFloor = 0;
    let camX = 0; // camera pan across the floor, in lane units (drawing only)
    // The attract demo plays with a middling set of upgrades so it holds its own.
    const DEMO_UP = { paper: 16, rate: 12, base: 8, peak: 10, warm: 8, start: 3, bulk: 6, pay: 0 };

    function newGame(mode, floorIndex, up = progress.up) {
      const cfg = mode === 'overtime' ? overtimeWave(1) : withBoss(FLOORS[floorIndex]);
      const P = statsFor(up);
      G = {
        mode,
        floorIndex,
        cfg,
        P,
        wave: 1,
        t: 0,
        bx: 0,
        targetX: 0,
        charge: 0,
        fedT: 9,
        copyAcc: 0,
        launchers: [],
        sheets: [],
        copies: [],
        ink: 0,
        inkMax: 0,
        inkHurt: 0,
        zR: START_Z,
        boss: null,
        paper: 0,
        zB: 0,
        killAcc: 0,
        bossAcc: 0,
        contact: false,
        cols: [],
        court: 0,
        lv: {},
        coins: 0,
        earned: 0,
        bonus: 0,
        banked: false,
        stats: { printed: 0, copies: 0, mopped: 0 },
        over: null,
        endT: 0,
        banner: null,
        quiet: false,
      };
      particles = [];
      decals = [];
      camX = 0;
      setColumns(cfg);
      for (let i = 0; i < P.start; i++) addLauncher();
      spawnHorde(cfg, START_Z);
    }

    function setColumns(cfg) {
      const make = (type, side, i) => {
        const c = { type, side, i, x: side * colX(i), bought: 0, price: 0, left: 0, pop: 0 };
        c.price = c.left = colPrice(c);
        return c;
      };
      G.left = cfg.left.map((t, i) => make(t, -1, i));
      G.right = cfg.right.map((t, i) => make(t, 1, i));
      G.cols = [...G.left, ...G.right];
      G.lv = Object.fromEntries(Object.keys(OBJ).map((k) => [k, 0]));
      G.court = CORR + COL_GAP + Math.max(G.left.length, G.right.length) * (COL_W + COL_GAP);
    }
    const colPrice = (c) => Math.max(1, Math.round(OBJ[c.type].base * Math.pow(COL_GROWTH, c.bought) * G.cfg.cost * G.P.bulk));
    /** The column a sheet at x walks into (sheets wide of the walls land in the nearest one). */
    function columnAt(x) {
      const list = x < 0 ? G.left : G.right;
      return list[clamp(Math.floor((Math.abs(x) - CORR - COL_GAP / 2) / (COL_W + COL_GAP)), 0, list.length - 1)];
    }
    function colState(c) {
      if (c.type === 'printer') return G.launchers.length >= MAX_LAUNCHERS ? 'full' : 'open';
      if (c.type === 'press') return G.launchers.some((l) => l.kind === 'printer') ? 'open' : 'full';
      if (c.type === 'jam') return G.boss && G.boss.alive ? 'open' : 'idle';
      if (c.type === 'toner') return enemyFront() != null ? 'open' : 'idle';
      return 'open';
    }

    function spawnHorde(cfg, z) {
      G.ink = Math.ceil(cfg.ink / COLS) * COLS;
      G.inkMax = G.ink;
      G.inkHurt = 0;
      G.zR = z;
      G.killAcc = 0;
      G.bossAcc = 0;
      G.boss = cfg.boss ? { ...cfg.boss, hpMax: cfg.boss.hp, z: z + inkDepth() + 40, alive: true, anim: 0, seen: false } : null;
      // Coins per point of strength: the whole wave (ink and shredder) is worth cfg.pay.
      G.coinRate = cfg.pay / (G.ink * cfg.tough + (G.boss ? G.boss.hpMax : 0));
    }

    const inkDepth = () => Math.ceil(G.ink / COLS) * SPZ;
    const paperDepth = () => Math.ceil(G.paper / COLS) * SPZ;
    function enemyFront() {
      if (G.ink > 0) return G.zR;
      if (G.boss && G.boss.alive) return G.boss.z;
      return null;
    }
    /** Where newcomers join the paper block. A block reaching past the copier is drawn squeezed. */
    function paperBack() {
      const back = G.zB - paperDepth();
      return G.zB >= GATE_Z + 8 ? Math.max(back, GATE_Z + 8) : back;
    }
    const fireEvery = () => G.P.fireEvery / (1 + COFFEE_STEP * G.lv.coffee);
    // Enemy stats after this floor's debuffs.
    const inkSpeed = () => G.cfg.speed * Math.pow(FAN_STEP, G.lv.fan);
    const bossSpeed = () => G.boss.speed * Math.pow(FAN_STEP, G.lv.fan);
    const tough = () => G.cfg.tough * Math.pow(BLOT_STEP, G.lv.blotter);
    const bite = () => G.boss.chomp * Math.pow(JAM_STEP, G.lv.jam);
    /** Sheets a second the printers put out. */
    const fireRate = () => G.launchers.reduce((n, l) => n + (l.kind === 'press' ? PRESS_SHOTS : 1), 0) / fireEvery();
    const mult = () => G.P.base + (G.P.peak + G.lv.refill - G.P.base) * G.charge;
    /** The floor's ink strength, and what clearing all of it is worth. */
    const inkStrength = () => G.inkMax * G.cfg.tough;
    const coinMult = () => G.P.pay * (1 + CASH_STEP * G.lv.cash);
    const floorValue = () => G.cfg.pay * coinMult();
    /** How much of the floor's strength (ink and shredder) has been mopped, 0 to 1. */
    function cleared() {
      const ink = G.inkMax > 0 ? G.ink / G.inkMax : 0;
      if (!G.boss) return 1 - ink;
      const boss = G.boss.alive ? G.boss.hp / G.boss.hpMax : 0;
      return clamp(1 - (ink + boss * BOSS_SHARE) / (1 + BOSS_SHARE), 0, 1);
    }

    function addLauncher() {
      const slot = G.launchers.length;
      G.launchers.push({ kind: 'printer', slot, timer: ((slot * 0.137) % FIRE_EVERY) + 0.05, flash: 0, pop: 0 });
      return G.launchers[slot];
    }

    function feed(c, x) {
      if (colState(c) !== 'open') {
        puff(x, GATE_Z, '#9aa3ad', 3);
        return;
      }
      c.left -= 1;
      c.pop = 1;
      puff(x, GATE_Z, OBJ[c.type].color, 2);
      sfx('feed');
      if (c.left > 0) return;
      c.bought += 1;
      trigger(c);
      sfx('unlock');
      c.price = c.left = colPrice(c);
    }

    /** A column has been paid for: add a level (or set off a toner bomb). */
    function trigger(c) {
      const o = OBJ[c.type];
      const at = (l) => [G.bx + SLOTS[l.slot].x, SLOTS[l.slot].z];
      G.lv[c.type] += 1;
      const n = G.lv[c.type];
      switch (c.type) {
        case 'printer': {
          const l = addLauncher();
          l.pop = 1;
          floatText(...at(l), '+1 PRINTER', o.color);
          ring(...at(l), o.color, 60);
          return;
        }
        case 'press': {
          const l = G.launchers.find((p) => p.kind === 'printer');
          l.kind = 'press';
          l.pop = 1;
          floatText(...at(l), 'PRESS ×3', o.color);
          ring(...at(l), o.color, 60);
          return;
        }
        case 'toner': {
          const z = enemyFront();
          hurtFront(inkStrength() * TONER_SHARE);
          sfx('blast');
          if (z != null && !G.quiet) {
            ring(0, z, o.color, 220);
            for (let i = 0; i < 50; i++) addParticle({ kind: 'drop', x: rand(-CORR, CORR), z: z + rand(0, 80), h: rand(5, 30), vx: rand(-120, 120), vz: rand(-60, 120), vh: rand(100, 300), g: 380, life: 1, max: 1, size: rand(2, 4) });
          }
          return;
        }
        case 'coffee':
          for (const l of G.launchers) l.pop = 0.6;
          floatText(c.x, GATE_Z + 40, `Fire rate +${Math.round(COFFEE_STEP * 100 * n)}%`, o.color);
          return;
        case 'refill':
          ring(0, GATE_Z, o.color, 200);
          floatText(0, GATE_Z + 50, `Copier max +${n}`, o.color);
          return;
        case 'cash':
          sfx('coin');
          floatText(c.x, GATE_Z + 40, `Coins +${Math.round(CASH_STEP * 100 * n)}%`, o.color);
          return;
        case 'stapler':
          floatText(c.x, GATE_Z + 40, `Stapler level ${n}`, o.color);
          return;
        default: {
          // Debuffs land on the enemy.
          const f = enemyFront();
          const pct = { fan: 1 - Math.pow(FAN_STEP, n), blotter: 1 - Math.pow(BLOT_STEP, n), jam: 1 - Math.pow(JAM_STEP, n) }[c.type];
          const what = { fan: 'Ink speed', blotter: 'Ink health', jam: 'Shredder bite' }[c.type];
          floatText(0, (f != null ? f : GATE_Z + 200) + 30, `${what} −${Math.round(pct * 100)}%`, o.color);
          if (f != null) ring(0, f, o.color, 180);
          if (c.type === 'fan') {
            sfx('wind');
            if (!G.quiet) for (let i = 0; i < 30; i++) addParticle({ kind: 'wind', x: rand(-CORR, CORR), z: rand(GATE_Z, GATE_Z + 300), h: rand(5, 40), vx: 0, vz: rand(300, 500), vh: 0, g: 0, life: 0.8, max: 0.8 });
          }
        }
      }
    }

    const earn = (strength) => (G.coins += strength * G.coinRate * coinMult());
    /** Strength damage to the ink: blots die when a whole blot's worth has landed. */
    function hurtInk(dmg) {
      G.inkHurt += dmg;
      const T = tough();
      const k = Math.min(G.ink, Math.floor(G.inkHurt / T + 1e-9));
      if (k <= 0) return 0;
      G.ink -= k;
      G.inkHurt -= k * T;
      if (G.ink === 0) G.inkHurt = 0;
      G.stats.mopped += k;
      earn(k * G.cfg.tough);
      return k;
    }
    function hurtBoss(dmg) {
      const b = G.boss;
      if (!b || !b.alive) return;
      const d = Math.min(dmg, b.hp);
      b.hp -= d;
      earn(d);
      if (b.hp <= 1e-6) bossDown();
    }
    function hurtFront(dmg) {
      if (G.ink > 0) hurtInk(dmg);
      else hurtBoss(dmg);
    }

    function copy(x) {
      G.fedT = 0;
      G.copyAcc += mult();
      const n = Math.floor(G.copyAcc);
      G.copyAcc -= n;
      if (n <= 0) return;
      G.stats.copies += n;
      x = clamp(x, -CORR + 22, CORR - 22);
      sfx('copy');
      if (!G.quiet) {
        addParticle({ kind: 'beam', x, z: GATE_Z, h: 0, vx: 0, vz: 0, vh: 0, g: 0, life: 0.25, max: 0.25 });
        for (let i = 0; i < 2; i++) addParticle({ kind: 'spark', x: x + rand(-10, 10), z: GATE_Z, h: rand(4, 20), vx: rand(-30, 30), vz: rand(0, 40), vh: rand(30, 90), g: 60, life: 0.6, max: 0.6, size: rand(1.5, 3) });
      }
      for (const c of G.copies) {
        if (c.age < 0.2 && Math.abs(c.x - x) < 24) {
          c.n += n;
          return;
        }
      }
      G.copies.push({ x, z: GATE_Z + 6, n, age: 0 });
    }

    function join(n) {
      if (G.paper === 0) {
        const f = enemyFront();
        G.zB = f != null ? f : GATE_Z + 300;
      }
      G.paper += n;
    }

    // ============================================================ simulation step
    function step() {
      G.t += DT;
      const reach = G.court - 24;
      G.targetX = clamp(G.targetX, -reach, reach);
      G.bx += clamp(G.targetX - G.bx, -BATTERY_SPEED * DT, BATTERY_SPEED * DT);
      for (const c of G.cols) c.pop = Math.max(0, c.pop - DT * 4);
      if (G.banner) {
        G.banner.t += DT;
        if (G.banner.t > 2.4) G.banner = null;
      }

      // The copier charges while fed and drains when not.
      G.fedT += DT;
      if (G.fedT < FED_GRACE) G.charge = Math.min(1, G.charge + DT / G.P.ramp);
      else G.charge = Math.max(0, G.charge - DT / G.P.drain);

      // Printers fire.
      const every = fireEvery();
      for (const l of G.launchers) {
        l.flash = Math.max(0, l.flash - DT);
        l.pop = Math.max(0, l.pop - DT * 2);
        l.timer -= DT;
        if (l.timer > 0) continue;
        l.timer += every;
        const s = SLOTS[l.slot];
        const x = G.bx + s.x;
        if (l.kind === 'press') {
          for (let i = -1; i <= 1; i++) G.sheets.push({ x: x + i * 8, z: s.z + 12 });
          G.stats.printed += PRESS_SHOTS;
        } else {
          G.sheets.push({ x, z: s.z + 12 });
          G.stats.printed += 1;
        }
        l.flash = 0.14;
        sfx('print');
      }

      // Single sheets walk to the copier, a side column, or into a crowd below the copier.
      let front = enemyFront();
      for (let i = G.sheets.length - 1; i >= 0; i--) {
        const d = G.sheets[i];
        const z0 = d.z;
        d.z += SHEET_SPEED * DT;
        let gone = false;
        if (Math.abs(d.x) < CORR) {
          const back = G.paper > 0 ? paperBack() : front != null ? front : Infinity;
          if (back < GATE_Z + 1 && d.z >= back) {
            join(1);
            gone = true;
          } else if (z0 < GATE_Z && d.z >= GATE_Z) {
            copy(d.x);
            gone = true;
          }
        } else if (z0 < GATE_Z && d.z >= GATE_Z) {
          feed(columnAt(d.x), d.x);
          gone = true;
        }
        if (gone || d.z > TOP_Z) {
          G.sheets[i] = G.sheets[G.sheets.length - 1];
          G.sheets.pop();
        }
      }

      // Copies run up to the back of the paper block (or straight into the enemy).
      for (let i = G.copies.length - 1; i >= 0; i--) {
        const c = G.copies[i];
        c.z += COPY_SPEED * DT;
        c.age += DT;
        const back = G.paper > 0 ? paperBack() : front != null ? front : GATE_Z + 300;
        if (c.z >= back) {
          join(c.n);
          G.copies[i] = G.copies[G.copies.length - 1];
          G.copies.pop();
        }
      }

      // Staplers fire into whatever is in front, whether or not the paper has reached it.
      if (G.lv.stapler > 0 && enemyFront() != null) {
        hurtFront(G.lv.stapler * STAPLE_SHARE * fireRate() * G.P.str * DT);
        if (!G.quiet && Math.random() < 0.25 * G.lv.stapler) {
          const c = G.cols.find((k) => k.type === 'stapler');
          if (c) addParticle({ kind: 'staple', x: c.x, z: GATE_Z + 110, h: 30, vx: -c.x * 2, vz: (enemyFront() - GATE_Z - 110) * 2, vh: 0, g: 0, life: 0.5, max: 0.5 });
        }
      }

      // The front. Sheets trade blows strength for strength: the front rows spend themselves at
      // KILL_PER_SHEET a second each, and every sheet spent takes its strength off the ink.
      front = enemyFront();
      G.contact = false;
      const D = G.P.str;
      if (front != null && G.paper > 0 && G.zB >= front - 0.5) {
        G.contact = true;
        if (G.ink > 0) {
          G.killAcc += KILL_PER_SHEET * Math.min(G.paper, PCAP) * DT;
          const spent = Math.min(Math.floor(G.killAcc), G.paper);
          G.killAcc -= Math.floor(G.killAcc);
          if (spent) {
            G.paper -= spent;
            const k = hurtInk(spent * D);
            if (k || spent) clash(Math.max(k, 1));
          }
          // Tug of war in strength: a crowd stronger than the ink's shove pushes it back, a
          // weaker one gives way. A desk fan holds the line while it blows.
          if (G.ink > 0) {
            const pB = Math.min(G.paper, PCAP * 2) * D;
            const pR = Math.max(1e-6, Math.min(G.ink, PCAP) * tough() * G.cfg.push);
            const v = pB >= pR ? PUSH_SPEED * Math.min(1, (pB - pR) / pR) : -inkSpeed() * Math.min(1, ((pR - pB) / pR) * 2);
            G.zR = Math.min(PUSH_LIMIT, G.zR + v * DT);
            G.zB = G.zR;
          }
        } else {
          const b = G.boss;
          {
            // A shredder eats a fixed strength a second, so stronger sheets last longer.
            G.bossAcc += (bite() / D) * Math.min(1, G.paper / BOSS_BITE) * DT;
            const k = Math.min(Math.floor(G.bossAcc), G.paper);
            G.bossAcc -= Math.floor(G.bossAcc);
            G.paper -= k;
            b.anim += DT;
            if (k) {
              chomp(k);
              hurtBoss(k * D);
            }
            if (b.alive) {
              const hold = Math.min(1, G.paper / BOSS_HOLD);
              b.z -= bossSpeed() * (1 - hold) * DT;
              G.zB = b.z;
            }
          }
        }
      } else if (front != null) {
        if (G.ink > 0) G.zR -= inkSpeed() * DT;
        else G.boss.z -= bossSpeed() * DT;
        if (G.paper > 0) G.zB = Math.min(G.zB + PAPER_MARCH * DT, enemyFront());
      }
      if (G.ink > 0 && G.boss) G.boss.z = G.zR + inkDepth() + 40;
      if (G.boss && G.boss.alive && !G.boss.seen && !G.banner && G.boss.z < TOP_Z - 120) {
        G.boss.seen = true;
        sfx('boss');
        G.banner = { text: `${G.boss.name} is coming`, sub: 'Keep paper in front of it to jam the blades', t: 0, color: '#ff8a5c' };
      }

      front = enemyFront();
      if (front == null) {
        if (G.mode === 'overtime') nextWave();
        else gameOver('win');
      } else if (front <= LOSE_Z) gameOver('lose');
    }

    function bossDown() {
      const b = G.boss;
      b.hp = 0;
      b.alive = false;
      sfx('win');
      if (G.quiet) return;
      for (let i = 0; i < 90; i++) {
        addParticle({ kind: 'scrap', x: rand(-60, 60) * b.size, z: b.z + rand(0, 40), h: rand(20, 120) * b.size, vx: rand(-160, 160), vz: rand(-60, 120), vh: rand(60, 260), g: 260, life: rand(1, 2), max: 2, size: rand(2, 4), rot: rand(0, 6), vr: rand(-10, 10), color: i % 3 ? '#fbfaf5' : '#9aa3ad' });
      }
      ring(0, b.z, '#ffd166', 160 * b.size);
    }

    function nextWave() {
      G.wave += 1;
      G.cfg = overtimeWave(G.wave);
      spawnHorde(G.cfg, Math.min(TOP_Z - 200, Math.max(START_Z, (G.paper > 0 ? G.zB : 0) + 260)));
      G.banner = { text: `Wave ${G.wave}`, sub: G.boss ? `${G.boss.name} is behind this one` : 'The ink keeps coming', t: 0, color: '#7dffb0' };
      sfx('unlock');
    }

    /** Pay this play's coins into the bank (once). */
    function bank() {
      if (!G || G.banked || state === 'demo') return;
      G.banked = true;
      G.earned = Math.floor(G.coins);
      progress.coins += G.earned;
      saveProgress();
    }

    // ============================================================ effects (lane space)
    function sfx(name) {
      if (!G.quiet) audio.play(name);
    }
    function addParticle(p) {
      if (G.quiet || particles.length > 900) return;
      particles.push(p);
    }
    function ring(x, z, color, size) {
      addParticle({ kind: 'ring', x, z, h: 0, vx: 0, vz: 0, vh: 0, g: 0, life: 0.6, max: 0.6, size, color });
    }
    function floatText(x, z, text, color) {
      addParticle({ kind: 'text', x, z, h: 40, vx: 0, vz: 0, vh: 46, g: 0, life: 1.3, max: 1.3, text, color });
    }
    function puff(x, z, color, n) {
      for (let i = 0; i < n; i++) {
        addParticle({ kind: 'scrap', x: x + rand(-8, 8), z, h: rand(4, 16), vx: rand(-60, 60), vz: rand(-20, 50), vh: rand(40, 120), g: 320, life: 0.5, max: 0.5, size: rand(1.5, 3), rot: rand(0, 6), vr: rand(-12, 12), color });
      }
    }
    function clash(k) {
      if (G.quiet) return;
      sfx('clash');
      const z = G.zR;
      for (let i = 0; i < Math.min(k, 3); i++) {
        const x = rand(-CORR + 10, CORR - 10);
        addParticle({ kind: 'drop', x, z: z + rand(-4, 6), h: rand(6, 14), vx: rand(-50, 50), vz: rand(-40, 30), vh: rand(60, 150), g: 380, life: 0.7, max: 0.7, size: rand(1.4, 2.6) });
        addParticle({ kind: 'scrap', x: x + rand(-10, 10), z: z - rand(0, 8), h: rand(6, 14), vx: rand(-60, 60), vz: rand(-50, 20), vh: rand(50, 140), g: 320, life: 0.8, max: 0.8, size: rand(1.4, 2.6), rot: rand(0, 6), vr: rand(-12, 12), color: '#fbfaf5' });
      }
      if (Math.random() < 0.3) addParticle({ kind: 'ghost', x: rand(-CORR + 12, CORR - 12), z, h: 0, vx: 0, vz: 10, vh: 50, g: 0, life: 0.8, max: 0.8, ink: Math.random() < 0.5 });
      if (Math.random() < 0.22) {
        decals.push({ x: rand(-CORR + 8, CORR - 8), z: z + rand(-12, 12), r: rand(5, 12), rot: rand(0, 3) });
        if (decals.length > 160) decals.shift();
      }
    }
    function chomp(k) {
      if (G.quiet) return;
      sfx('chomp');
      const b = G.boss;
      for (let i = 0; i < Math.min(k, 3); i++) {
        addParticle({ kind: 'scrap', x: rand(-40, 40) * b.size, z: b.z + 10, h: rand(10, 40) * b.size, vx: rand(-90, 90), vz: rand(-90, 10), vh: rand(20, 120), g: 300, life: 0.9, max: 0.9, size: rand(1.2, 2.2), rot: rand(0, 6), vr: rand(-14, 14), color: '#fbfaf5', strip: true });
      }
      if (Math.random() < 0.2) addParticle({ kind: 'ghost', x: rand(-50, 50) * b.size, z: b.z - 6, h: 0, vx: 0, vz: 30, vh: 60, g: 0, life: 0.6, max: 0.6, ink: false });
    }

    function updateParticles(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles[i] = particles[particles.length - 1];
          particles.pop();
          continue;
        }
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.h += p.vh * dt;
        p.vh -= p.g * dt;
        if (p.rot != null) p.rot += p.vr * dt;
        if (p.h < 0) {
          p.h = 0;
          p.vh *= -0.25;
          p.vx *= 0.5;
          p.vz *= 0.5;
          if (p.vr) p.vr *= 0.5;
        }
      }
    }

    // ============================================================ autopilot (attract mode and tests)
    function botAim() {
      const f = enemyFront();
      const fire = Math.max(0.1, fireRate());
      const walk = G.ink > 0 ? G.cfg.speed : G.boss ? G.boss.speed : 1;
      const secs = f == null ? 99 : (f - GATE_Z) / Math.max(1, walk);
      // Safe to spend while the front is far off, or while a big crowd holds it above the copier.
      const buffer = G.contact ? G.paper : 0;
      const room = f == null || f > GATE_Z + 80;
      const calm = secs > 40 || buffer > 300;
      const boss = G.boss && G.boss.alive ? G.boss : null;
      // With a crowd holding the line it can afford to save up longer, and it wants enough
      // strength a second to out-feed the shredder it can see coming.
      const hungry = boss && fire * mult() * G.P.str < boss.chomp * 1.2;
      const patience = calm ? (hungry ? 10 : 6) : 2.4;
      let aim = 0;
      let best = Infinity;
      for (const c of G.cols) {
        if (colState(c) !== 'open') continue;
        const t = c.left / fire;
        // How many seconds of fire each column is worth right now.
        let limit = 0;
        const spare = room && (secs > 22 || buffer > 350);
        switch (c.type) {
          case 'printer':
          case 'coffee':
            if (room && (secs > 20 || buffer > 300)) limit = patience;
            break;
          case 'press':
            if (room && (secs > 28 || buffer > 500)) limit = patience * 1.4;
            break;
          case 'refill':
          case 'stapler':
          case 'fan':
          case 'blotter':
          case 'jam':
            if (spare) limit = patience * 0.8;
            break;
          case 'cash':
            if (spare) limit = patience * 0.5;
            break;
          case 'toner':
            if (f != null && (secs < 15 || G.contact)) limit = 2.5;
            break;
        }
        if (t <= limit && t < best) {
          best = t;
          aim = c.x;
        }
      }
      G.targetX = aim;
    }
    const POLICIES = {
      bot: botAim,
      hold: () => {},
      center: () => (G.targetX = 0),
      // Always feeding the cheapest open column.
      greedy: () => {
        let best = null;
        for (const c of G.cols) if (colState(c) === 'open' && (!best || c.left < best.left)) best = c;
        G.targetX = best ? best.x : 0;
      },
      left: () => (G.targetX = G.left[0].x),
      // A slower, sloppier player: decides every 1.5 s and aims 20 units off.
      lazy: () => {
        if (G.t - (G.lazyT == null ? -9 : G.lazyT) >= 1.5) {
          botAim();
          G.lazyAim = G.targetX + 20;
          G.lazyT = G.t;
        }
        G.targetX = G.lazyAim;
      },
    };

    /** The autopilot's shopping: spread levels by weight, never past an upgrade's max. */
    const BUY_WEIGHTS = { paper: 3, rate: 2, peak: 2, base: 1.5, warm: 1, start: 0.6, bulk: 0.8, pay: 1 };
    const nextPick = (up) => {
      let pick = null;
      let score = Infinity;
      for (const u of UPGRADES) {
        const L = up[u.id] || 0;
        if (L >= u.max) continue;
        const s = (L + 1) / BUY_WEIGHTS[u.id];
        if (s < score) {
          score = s;
          pick = u;
        }
      }
      return pick;
    };
    /** The levels the autopilot owns after n upgrades. */
    function upgradesAt(n) {
      const up = {};
      for (let i = 0; i < n; i++) {
        const u = nextPick(up);
        if (!u) break;
        up[u.id] = (up[u.id] || 0) + 1;
      }
      return up;
    }
    function autoBuy() {
      let n = 0;
      for (;;) {
        const pick = nextPick(progress.up);
        if (!pick || !buy(pick.id)) return n;
        n++;
      }
    }

    // ============================================================ drawing
    function spr(g, sp, x, z, k = 1) {
      const s = sc(z) * k;
      const w = sp.w * s;
      const hh = sp.h * s;
      g.drawImage(sp.img, px(x, z) - w / 2, py(z) - hh, w, hh);
    }
    /** Draw a sprite with the top `cut` fraction removed (a box being pulled down off its contents). */
    function sprCut(g, sp, x, z, k, cut) {
      const s = sc(z) * k;
      const c = clamp(cut, 0, 1) * sp.h;
      if (c >= sp.h - 0.5) return;
      const w = sp.w * s;
      g.drawImage(sp.img, 0, c * RES, sp.w * RES, (sp.h - c) * RES, px(x, z) - w / 2, py(z) - (sp.h - c) * s, w, (sp.h - c) * s);
    }
    function quad(g, x1, z1, x2, z2) {
      g.beginPath();
      g.moveTo(px(x1, z1), py(z1));
      g.lineTo(px(x2, z1), py(z1));
      g.lineTo(px(x2, z2), py(z2));
      g.lineTo(px(x1, z2), py(z2));
      g.closePath();
    }
    function seams(g, x1, x2, z1, z2, stepX, stepZ, color) {
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      for (let x = x1; x <= x2 + 0.1; x += stepX) {
        g.moveTo(px(x, z1), py(z1));
        g.lineTo(px(x, z2), py(z2));
      }
      for (let z = Math.ceil(z1 / stepZ) * stepZ; z <= z2; z += stepZ) {
        g.moveTo(px(x1, z), py(z));
        g.lineTo(px(x2, z), py(z));
      }
      g.stroke();
    }
    function wall(g, x, z1, z2, height, face, top) {
      g.fillStyle = face;
      g.beginPath();
      g.moveTo(px(x, z1), py(z1));
      g.lineTo(px(x, z2), py(z2));
      g.lineTo(px(x, z2), py(z2) - height * sc(z2));
      g.lineTo(px(x, z1), py(z1) - height * sc(z1));
      g.closePath();
      g.fill();
      g.strokeStyle = top;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(px(x, z1), py(z1) - height * sc(z1));
      g.lineTo(px(x, z2), py(z2) - height * sc(z2));
      g.stroke();
    }

    function drawBackdrop(g) {
      g.fillStyle = '#272c36';
      g.fillRect(0, 0, view.width, WORLD.height);
      const far = py(TOP_Z + 200);
      const grad = g.createLinearGradient(0, far, 0, far + 220);
      grad.addColorStop(0, 'rgba(10,12,18,0.85)');
      grad.addColorStop(1, 'rgba(10,12,18,0)');
      const C = G ? G.court : 420;
      // Carpet lines on the open-plan floor.
      g.strokeStyle = 'rgba(255,255,255,0.035)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = C + 20; x < C + 2400; x += 110) {
        for (const sx of [-x, x]) {
          g.moveTo(px(sx, -260), py(-260));
          g.lineTo(px(sx, TOP_Z + 200), py(TOP_Z + 200));
        }
      }
      for (let z = -200; z < TOP_Z + 200; z += 110) {
        g.moveTo(px(-C - 2400, z), py(z));
        g.lineTo(px(-C, z), py(z));
        g.moveTo(px(C, z), py(z));
        g.lineTo(px(C + 2400, z), py(z));
      }
      g.stroke();
      for (const it of sceneryFor(C)) {
        const s = sc(it.z);
        const sx = px(it.x, it.z);
        const half = (it.sp.w * s) / 2;
        if (sx + half < 0 || sx - half > view.width) continue;
        spr(g, it.sp, it.x, it.z);
      }
      g.fillStyle = 'rgba(28,32,40,0.35)';
      g.fillRect(0, 0, view.width, WORLD.height);
      g.fillStyle = grad;
      g.fillRect(0, far, view.width, 220);
      g.fillStyle = 'rgba(10,12,18,0.85)';
      g.fillRect(0, 0, view.width, Math.max(0, far));
    }

    function drawFloor(g) {
      const far = TOP_Z + 200;
      const C = G.court;
      // Open floor below the copier.
      g.fillStyle = '#b4bbc5';
      quad(g, -C, -260, C, GATE_Z);
      g.fill();
      seams(g, -C, C, -260, GATE_Z, 40, 40, 'rgba(70,80,95,0.22)');
      // The ink lane, and the side columns on a darker floor.
      g.fillStyle = '#b09c7c';
      quad(g, -CORR, GATE_Z, CORR, far);
      g.fill();
      seams(g, -CORR, CORR, GATE_Z, far, 50, 50, 'rgba(70,52,30,0.18)');
      g.fillStyle = '#4b5560';
      quad(g, -C, GATE_Z, -CORR, far);
      g.fill();
      quad(g, CORR, GATE_Z, C, far);
      g.fill();
      for (const c of G.cols) {
        const x1 = c.x - COL_W / 2;
        const x2 = c.x + COL_W / 2;
        g.fillStyle = '#6c7a72';
        quad(g, x1, GATE_Z, x2, far);
        g.fill();
        seams(g, x1, x2, GATE_Z, far, 60, 60, 'rgba(20,30,25,0.18)');
      }
      // Ink stains where the fighting was.
      g.fillStyle = 'rgba(35,25,70,0.42)';
      for (const d of decals) {
        const s = sc(d.z);
        g.beginPath();
        g.ellipse(px(d.x, d.z), py(d.z), d.r * s, d.r * s * 0.42, d.rot * 0.15, 0, TAU);
        g.fill();
      }
      // A mat in front of each column, in its colour.
      for (const c of G.cols) {
        const x1 = c.x - COL_W / 2 + 6;
        const x2 = c.x + COL_W / 2 - 6;
        g.fillStyle = '#2f3640';
        quad(g, x1, GATE_Z - 36, x2, GATE_Z + 26);
        g.fill();
        g.strokeStyle = OBJ[c.type].color;
        g.lineWidth = 2;
        g.setLineDash([6, 5]);
        quad(g, x1 + 4, GATE_Z - 32, x2 - 4, GATE_Z + 22);
        g.stroke();
        g.setLineDash([]);
      }
      // Copier glow on the floor, brighter as it charges.
      const pulse = 0.55 + 0.25 * Math.sin(time * 4);
      g.fillStyle = `rgba(90,255,160,${(0.1 + 0.25 * G.charge) * pulse})`;
      quad(g, -CORR, GATE_Z - 26, CORR, GATE_Z + 14);
      g.fill();
      // The desk line.
      const zl = LOSE_Z;
      g.fillStyle = '#f2c94c';
      quad(g, -C, zl - 4, C, zl + 4);
      g.fill();
      g.fillStyle = '#22262d';
      for (let x = -C; x < C; x += 24) {
        g.beginPath();
        g.moveTo(px(x, zl - 4), py(zl - 4));
        g.lineTo(px(x + 10, zl - 4), py(zl - 4));
        g.lineTo(px(x + 16, zl + 4), py(zl + 4));
        g.lineTo(px(x + 6, zl + 4), py(zl + 4));
        g.closePath();
        g.fill();
      }
    }

    function drawWalls(g) {
      const far = TOP_Z + 200;
      const C = G.court;
      wall(g, -C, -260, far, 34, '#3d4552', '#8b96a3');
      wall(g, C, -260, far, 34, '#3d4552', '#8b96a3');
      for (const list of [G.left, G.right]) {
        for (let i = 1; i < list.length; i++) {
          const x = list[i].side * (CORR + i * (COL_W + COL_GAP) + COL_GAP / 2);
          wall(g, x, GATE_Z + 30, far, 16, '#4f5866', '#a7b1bc');
        }
      }
      // Column contents back to front: queues of boxed printers and crated presses, or a prop.
      const items = [];
      for (const c of G.cols) {
        if (c.type === 'printer' || c.type === 'press') {
          const step = c.type === 'printer' ? 92 : 108;
          for (let i = 16; i >= 0; i--) {
            const z = GATE_Z + (c.type === 'printer' ? 64 : 70) + i * step;
            if (z < TOP_Z) items.push({ z, c, i });
          }
        } else items.push({ z: GATE_Z + 110, c, i: -1 });
      }
      items.sort((a, b) => b.z - a.z);
      for (const { z, c, i } of items) {
        const open = colState(c) === 'open';
        const p = 1 - c.left / c.price;
        if (c.type === 'printer') {
          if (i > 0) spr(g, BOX, c.x, z, 1.15);
          else if (open) {
            spr(g, PRINTER, c.x, z, 1.15);
            sprCut(g, BOX, c.x, z, 1.2, p * 0.92);
          }
        } else if (c.type === 'press') {
          if (i > 0) spr(g, CRATE, c.x, z, 1.15);
          else if (open) {
            spr(g, PRESS, c.x, z, 1.1);
            sprCut(g, CRATE, c.x, z, 1.15, p * 0.92);
          }
        } else {
          const busy = c.bought > 0 && c.type !== 'toner';
          const k = 1.35 * (1 + c.pop * 0.12 + (busy ? 0.02 * Math.sin(time * 8 + c.x) : 0));
          if (!open) g.globalAlpha = 0.45;
          spr(g, PROPS[c.type], c.x, z, k);
          g.globalAlpha = 1;
          // A fill gauge under the prop.
          if (open) {
            const s = sc(z);
            const w = 64 * s;
            const x0 = px(c.x, z) - w / 2;
            const y0 = py(z) + 6 * s;
            g.fillStyle = 'rgba(10,12,16,0.75)';
            g.fillRect(x0, y0, w, 5 * s);
            g.fillStyle = OBJ[c.type].color;
            g.fillRect(x0, y0, w * clamp(p, 0, 1), 5 * s);
          }
        }
      }
      wall(g, -CORR, GATE_Z + 30, far, 22, '#56606d', '#b8c1cc');
      wall(g, CORR, GATE_Z + 30, far, 22, '#56606d', '#b8c1cc');
    }

    // Items drawn back to front: rows, the boss, the scrum, copies, sheets, the copier, printers.
    const K_INK = 0;
    const K_INK_FRONT = 1;
    const K_BOSS = 2;
    const K_SCRUM = 3;
    const K_PAPER = 4;
    const K_PAPER_BACK = 5;
    const K_COPIES = 6;
    const K_SHEET = 7;
    const K_GATE = 8;
    const K_LAUNCHER = 9;

    function drawUnits(g) {
      const items = [];
      const t = time;
      if (G.ink > 0) {
        const behind = Math.floor((G.ink - 1) / COLS);
        const frontCount = G.ink - behind * COLS;
        const f = 1 - frontCount / COLS;
        const frontId = Math.floor((G.inkMax - G.ink) / COLS);
        const z0 = G.zR + SPZ * (0.5 - f);
        items.push({ z: z0, k: K_INK_FRONT, a: frontCount, b: frontId });
        for (let i = 1; i <= behind; i++) {
          const z = z0 + i * SPZ;
          if (z > TOP_Z + 40) break;
          items.push({ z, k: K_INK, a: frontId + i });
        }
      }
      if (G.boss && G.boss.alive && G.boss.z < TOP_Z + 60) items.push({ z: G.boss.z + 30, k: K_BOSS });
      if (G.contact) items.push({ z: G.zB + 1, k: K_SCRUM });
      if (G.paper > 0) {
        const rows = Math.ceil(G.paper / COLS);
        const full = Math.floor(G.paper / COLS);
        const rem = G.paper - full * COLS;
        let gap = SPZ;
        let shown = rows;
        if (G.zB >= GATE_Z + 8) {
          const room = G.zB - (GATE_Z + 8);
          if (rows * SPZ > room) {
            shown = Math.max(1, Math.min(rows, 120, Math.floor(room / 2.5)));
            gap = room / shown;
          }
        } else shown = Math.min(rows, 40);
        for (let j = 0; j < shown; j++) {
          const z = G.zB - gap * (j + 0.5);
          if (j === rows - 1 && rem > 0) items.push({ z, k: K_PAPER_BACK, a: rem, b: j });
          else items.push({ z, k: K_PAPER, a: j });
        }
      }
      for (const c of G.copies) items.push({ z: c.z, k: K_COPIES, o: c });
      for (const d of G.sheets) items.push({ z: d.z, k: K_SHEET, o: d });
      items.push({ z: GATE_Z - 0.5, k: K_GATE });
      for (const l of G.launchers) items.push({ z: SLOTS[l.slot].z, k: K_LAUNCHER, o: l });
      items.sort((a, b) => b.z - a.z);

      for (const it of items) {
        const z = it.z;
        const s = sc(z);
        switch (it.k) {
          case K_INK: {
            const bob = Math.sin(t * 9 + it.a * 1.7) * 1.1 * s;
            const strip = INK_STRIPS[it.a % 4];
            g.drawImage(strip.img, px(-CORR - STRIP_PAD, z), py(z) - STRIP_BASE * s + bob, STRIP_W * s, STRIP_H * s);
            break;
          }
          case K_INK_FRONT: {
            const units = INK_LAYOUTS[it.b % 4];
            const y = py(z);
            for (const u of units) {
              if (RANK[u.col] >= it.a) continue;
              const k = u.k * s;
              const jig = G.contact ? Math.sin(t * 22 + u.col * 2.3) * 1.5 : 0;
              g.drawImage(u.sp.img, px(u.x + jig, z) - (u.sp.w * k) / 2, y + u.y * s - u.sp.h * k, u.sp.w * k, u.sp.h * k);
            }
            break;
          }
          case K_BOSS:
            drawBoss(g);
            break;
          case K_SCRUM: {
            const y = py(z);
            g.fillStyle = 'rgba(240,240,250,0.16)';
            g.beginPath();
            g.ellipse(px(0, z), y - 8 * s, (CORR + 6) * s, 12 * s, 0, 0, TAU);
            g.fill();
            const n = 18;
            for (let i = 0; i < n; i++) {
              const x = -CORR + 10 + (((i * 61.7) % (CORR * 2 - 20)) + (Math.sin(t * 5 + i) * 6));
              const zz = z + Math.sin(t * 17 + i * 1.9) * 5;
              const sp = i % 2 ? SHEET : BLOTS[i % BLOTS.length];
              g.globalAlpha = 0.85;
              spr(g, sp, x, zz, UNIT_K * (0.95 + 0.1 * Math.sin(t * 11 + i)));
            }
            g.globalAlpha = 1;
            break;
          }
          case K_PAPER: {
            const bob = Math.sin(t * 10 + it.a * 2.1) * 1 * s;
            const strip = PAPER_STRIPS[it.a % 4];
            g.drawImage(strip.img, px(-CORR - STRIP_PAD, z), py(z) - STRIP_BASE * s + bob, STRIP_W * s, STRIP_H * s);
            break;
          }
          case K_PAPER_BACK: {
            const units = PAPER_LAYOUTS[it.b % 4];
            const y = py(z);
            for (const u of units) {
              if (RANK[u.col] >= it.a) continue;
              const k = u.k * s;
              g.drawImage(SHEET.img, px(u.x, z) - (SHEET.w * k) / 2, y + u.y * s - SHEET.h * k, SHEET.w * k, SHEET.h * k);
            }
            break;
          }
          case K_COPIES: {
            const c = it.o;
            const shown = Math.min(c.n, 10);
            const fresh = clamp(1 - c.age / 0.35, 0, 1);
            for (let i = 0; i < shown; i++) {
              const row = Math.floor(i / 5);
              const x = c.x + ((i % 5) - 2) * 8.5 + (row % 2 ? 4 : 0);
              const zz = c.z - row * 9;
              if (fresh > 0) {
                g.globalAlpha = 0.35 + 0.65 * (1 - fresh);
                spr(g, COPY, x, zz, UNIT_K);
              } else spr(g, SHEET, x, zz, UNIT_K);
            }
            g.globalAlpha = 1;
            break;
          }
          case K_SHEET:
            spr(g, SHEET, it.o.x, z, UNIT_K);
            break;
          case K_GATE:
            drawGate(g);
            break;
          case K_LAUNCHER: {
            const l = it.o;
            const sl = SLOTS[l.slot];
            const k = LAUNCHER_K * (1 + l.flash * 1.2 + l.pop * 0.5);
            spr(g, l.kind === 'press' ? PRESS : PRINTER, G.bx + sl.x, sl.z, k);
            if (l.flash > 0.06) {
              const y = py(sl.z) - (l.kind === 'press' ? 40 : 32) * sc(sl.z) * k + 4 * s;
              g.fillStyle = `rgba(140,255,190,${l.flash * 3})`;
              ellipse(g, px(G.bx + sl.x, sl.z), y, 9 * s, 5 * s);
            }
            break;
          }
        }
      }
    }

    function drawGate(g) {
      const z = GATE_Z;
      const s = sc(z);
      const y = py(z);
      const xl = px(-CORR, z);
      const xr = px(CORR, z);
      const top = y - 26 * s;
      const hh = 18 * s;
      g.fillStyle = 'rgba(12,40,28,0.82)';
      g.beginPath();
      roundRect(g, xl, top, xr - xl, hh, 4 * s);
      g.fill();
      // The charge fills the bar from the middle out; a shimmer runs along the charged part.
      const half = ((xr - xl) / 2 - 3 * s) * G.charge;
      const mid = px(0, z);
      if (half > 1) {
        const grad = g.createLinearGradient(mid - half, 0, mid + half, 0);
        const sweep = (time * 0.9) % 1;
        grad.addColorStop(0, 'rgba(70,240,140,0.6)');
        grad.addColorStop(clamp(sweep - 0.1, 0, 1), 'rgba(70,240,140,0.6)');
        grad.addColorStop(sweep, 'rgba(210,255,225,0.95)');
        grad.addColorStop(clamp(sweep + 0.1, 0, 1), 'rgba(70,240,140,0.6)');
        grad.addColorStop(1, 'rgba(70,240,140,0.6)');
        g.fillStyle = grad;
        g.beginPath();
        roundRect(g, mid - half, top + 3 * s, half * 2, hh - 6 * s, 3 * s);
        g.fill();
      }
      g.strokeStyle = G.charge > 0.999 ? '#e6fff0' : '#9dffc6';
      g.lineWidth = 1.5;
      g.beginPath();
      roundRect(g, xl, top, xr - xl, hh, 4 * s);
      g.stroke();
      // Copier towers either end.
      spr(g, COPIER, -CORR - 4, z + 2, 0.95);
      spr(g, COPIER, CORR + 4, z + 2, 0.95);
    }

    /** The copier's ×N plate, drawn over the crowds so a big crowd never hides it. */
    function drawGatePlate(g) {
      const z = GATE_Z;
      const s = sc(z);
      const top = py(z) - 26 * s;
      const hh = 18 * s;
      const mid = px(0, z);
      const m = mult();
      const label = `×${m < 10 ? m.toFixed(1) : Math.round(m)}`;
      g.font = font(900, 26 * s);
      const tw = g.measureText(label).width;
      const pw = tw + 22 * s;
      g.fillStyle = '#0f3b27';
      g.strokeStyle = '#9dffc6';
      g.lineWidth = 2;
      g.beginPath();
      roundRect(g, mid - pw / 2, top - 8 * s, pw, hh + 16 * s, 6 * s);
      g.fill();
      g.stroke();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4 * s;
      g.strokeStyle = '#06170f';
      g.strokeText(label, mid, top + hh / 2 + 1 * s);
      g.fillStyle = '#ffffff';
      g.fillText(label, mid, top + hh / 2 + 1 * s);
      g.textBaseline = 'alphabetic';
    }

    function drawBoss(g) {
      const b = G.boss;
      const z = b.z + 30;
      const fighting = G.contact && G.ink === 0;
      const open = fighting ? Math.floor(b.anim * 7) % 2 === 0 : false;
      const sp = bossSprite(b.tint, open);
      const wob = fighting ? Math.sin(time * 30) * 1.2 : Math.sin(time * 4) * 0.8;
      const s = sc(z) * b.size;
      const w = sp.w * s;
      const hh = sp.h * s;
      const x = px(wob, z) - w / 2;
      const y = py(z) - hh - Math.abs(Math.sin(time * 4)) * 3 * s;
      g.drawImage(sp.img, x, y, w, hh);
      // Health bar.
      const bw = Math.max(110, 150 * s);
      const bx = px(0, z) - bw / 2;
      const by = Math.max(8, y - 24);
      g.fillStyle = 'rgba(10,10,14,0.85)';
      g.beginPath();
      roundRect(g, bx - 3, by - 3, bw + 6, 16, 6);
      g.fill();
      g.fillStyle = '#ff7a3d';
      g.beginPath();
      roundRect(g, bx, by, Math.max(0, bw * (b.hp / b.hpMax)), 10, 4);
      g.fill();
      g.font = font(800, 12);
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(b.name, bx + bw / 2, by - 7);
      g.fillStyle = '#ffe3d0';
      g.fillText(b.name, bx + bw / 2, by - 7);
    }

    /** The size of the paper crowd, on a tag at its back. */
    function drawCrowdBadge(g) {
      if (G.paper < 1) return;
      const z = Math.max(paperBack(), GATE_Z + 20);
      const s = sc(z);
      const text = fmt(G.paper);
      g.font = font(900, 15 * s + 3);
      const w = g.measureText(text).width + 14;
      const x = px(0, z);
      // Kept above the copier's ×N plate (drawGate) when the crowd is pressed against it.
      const plateTop = py(GATE_Z) - 34 * sc(GATE_Z);
      const y = Math.min(py(z) + 14 * s, plateTop - 3 * s - 7);
      g.fillStyle = 'rgba(245,247,250,0.92)';
      g.beginPath();
      roundRect(g, x - w / 2, y - 12 * s - 6, w, 15 * s + 9, 8);
      g.fill();
      g.fillStyle = '#25303d';
      g.textAlign = 'center';
      g.fillText(text, x, y);
    }

    /** The number on each column's mat: sheets still to feed it. */
    function drawPads(g) {
      for (const c of G.cols) {
        const o = OBJ[c.type];
        const z = GATE_Z - 6;
        const s = sc(z);
        const st = colState(c);
        const text = st === 'open' ? String(c.left) : st === 'idle' ? '—' : 'MAX';
        const size = (st === 'open' ? 32 : 22) * s * (1 + c.pop * 0.25);
        const x = px(c.x, z);
        const y = py(z) + 2 * s;
        g.font = font(900, size);
        g.textAlign = 'center';
        g.lineJoin = 'round';
        g.lineWidth = 6 * s;
        g.strokeStyle = 'rgba(15,18,24,0.9)';
        g.strokeText(text, x, y);
        g.fillStyle = '#ffffff';
        g.fillText(text, x, y);
        const cap = o.cap;
        // Levels bought so far, on a tab above the number.
        if (c.bought > 0 && c.type !== 'printer' && c.type !== 'press') {
          const tag = c.type === 'toner' ? `×${c.bought}` : `Lv ${c.bought}`;
          g.font = font(900, 11 * s);
          const w = g.measureText(tag).width + 10 * s;
          const ty = y - size * 0.95;
          g.fillStyle = o.color;
          g.beginPath();
          roundRect(g, x - w / 2, ty - 10 * s, w, 13 * s, 6 * s);
          g.fill();
          g.fillStyle = '#14181d';
          g.fillText(tag, x, ty);
        }
        g.font = font(800, 10.5 * s);
        g.lineWidth = 3 * s;
        g.strokeText(cap, x, y + 15 * s);
        g.fillStyle = o.color;
        g.fillText(cap, x, y + 15 * s);
      }
    }

    function drawParticles(g) {
      for (const p of particles) {
        const s = sc(p.z);
        const x = px(p.x, p.z);
        const y = py(p.z) - p.h * s;
        const a = clamp(p.life / p.max, 0, 1);
        switch (p.kind) {
          case 'scrap':
            g.save();
            g.translate(x, y);
            g.rotate(p.rot);
            g.globalAlpha = Math.min(1, a * 2);
            g.fillStyle = p.color;
            if (p.strip) g.fillRect(-p.size * 0.3 * s, -p.size * 2 * s, p.size * 0.6 * s, p.size * 4 * s);
            else g.fillRect(-p.size * s, -p.size * 0.7 * s, p.size * 2 * s, p.size * 1.4 * s);
            g.restore();
            break;
          case 'drop':
            g.globalAlpha = Math.min(1, a * 2);
            g.fillStyle = '#2a1f55';
            ellipse(g, x, y, p.size * s, p.size * s);
            break;
          case 'spark':
            g.globalAlpha = a;
            g.fillStyle = '#b8ffd6';
            ellipse(g, x, y, p.size * s, p.size * s);
            break;
          case 'beam': {
            g.globalAlpha = a * 0.8;
            const grad = g.createLinearGradient(0, y - 60 * s, 0, y);
            grad.addColorStop(0, 'rgba(120,255,180,0)');
            grad.addColorStop(1, 'rgba(160,255,200,0.9)');
            g.fillStyle = grad;
            g.fillRect(x - 7 * s, y - 60 * s, 14 * s, 60 * s);
            break;
          }
          case 'ring':
            g.globalAlpha = a;
            g.strokeStyle = p.color;
            g.lineWidth = 3;
            g.beginPath();
            g.ellipse(x, y, p.size * (1.2 - a) * s, p.size * (1.2 - a) * s * 0.4, 0, 0, TAU);
            g.stroke();
            break;
          case 'wind':
            g.globalAlpha = a * 0.6;
            g.strokeStyle = '#e6f6ff';
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(px(p.x, p.z - 40), py(p.z - 40) - p.h * sc(p.z - 40));
            g.stroke();
            break;
          case 'staple':
            g.globalAlpha = 1;
            g.strokeStyle = '#dfe5ec';
            g.lineWidth = 2 * s;
            g.beginPath();
            g.moveTo(x - 3 * s, y + 2 * s);
            g.lineTo(x - 3 * s, y);
            g.lineTo(x + 3 * s, y);
            g.lineTo(x + 3 * s, y + 2 * s);
            g.stroke();
            break;
          case 'ghost':
            g.globalAlpha = a * 0.55;
            spr(g, p.ink ? BLOTS[0] : SHEET, p.x, p.z, UNIT_K);
            break;
          case 'text':
            g.globalAlpha = Math.min(1, a * 2);
            g.font = font(900, 18 * s);
            g.textAlign = 'center';
            g.lineWidth = 4 * s;
            g.strokeStyle = 'rgba(15,18,24,0.9)';
            g.strokeText(p.text, x, y);
            g.fillStyle = p.color;
            g.fillText(p.text, x, y);
            break;
        }
      }
      g.globalAlpha = 1;
    }

    function drawBanner(g) {
      const b = G.banner;
      if (!b) return;
      const a = clamp(Math.min(b.t / 0.25, (2.4 - b.t) / 0.4), 0, 1);
      g.globalAlpha = a;
      const y = 250;
      g.fillStyle = 'rgba(12,14,20,0.72)';
      g.fillRect(0, y - 40, view.width, 70);
      g.textAlign = 'center';
      g.font = font(900, 30);
      g.fillStyle = b.color;
      g.fillText(b.text, cx, y);
      g.font = font(600, 14);
      g.fillStyle = '#e6e9ef';
      g.fillText(b.sub, cx, y + 20);
      g.globalAlpha = 1;
    }

    function drawHints(g) {
      if (G.mode !== 'floor' || G.floorIndex > 0 || state !== 'play' || G.t > 16) return;
      const a = clamp(Math.min(G.t / 0.6, (16 - G.t) / 1.2), 0, 1);
      g.globalAlpha = a;
      const bubble = (x, z, text, color) => {
        g.font = font(800, 13);
        const w = g.measureText(text).width + 18;
        const sx = clamp(px(x, z), w / 2 + 4, view.width - w / 2 - 4);
        const sy = py(z);
        g.fillStyle = 'rgba(12,14,20,0.85)';
        g.beginPath();
        roundRect(g, sx - w / 2, sy - 22, w, 26, 8);
        g.fill();
        g.fillStyle = color;
        g.textAlign = 'center';
        g.fillText(text, sx, sy - 4);
      };
      bubble(G.left[0].x, GATE_Z - 70, 'Feed me: +1 printer', '#ffd166');
      bubble(G.right[0].x, GATE_Z - 70, 'Upgrade to a press', '#8fd3ff');
      bubble(0, GATE_Z + 70, 'Keep feeding the copier to heat it up', '#7dffb0');
      bubble(0, 170, TOUCH ? 'Drag to aim the printers' : 'Move the mouse or ← → to aim', '#ffffff');
      g.globalAlpha = 1;
    }

    function drawEnding(g) {
      if (state !== 'ending' && state !== 'over') return;
      if (G.over === 'lose') {
        const a = clamp(G.endT / 1.2, 0, 0.55);
        g.fillStyle = `rgba(30,18,60,${a})`;
        g.fillRect(0, 0, view.width, WORLD.height);
      }
    }

    /** How far the camera follows the printers: not at all when the whole floor fits the screen.
     * It pans by a fixed share of the printers' position, so they stay under the pointer. */
    const camK = () => clamp(1 - (cx - 100) / Math.max(1, G.court - 24), 0, 0.85);
    function draw(dt) {
      const g = view.ctx;
      view.begin();
      cx = view.width / 2;
      if (!G) return;
      camX += (G.bx * camK() - camX) * Math.min(1, dt * 10);
      drawBackdrop(g);
      drawFloor(g);
      drawWalls(g);
      drawUnits(g);
      drawPads(g);
      drawParticles(g);
      drawGatePlate(g);
      drawCrowdBadge(g);
      drawBanner(g);
      drawHints(g);
      drawEnding(g);
    }

    // ============================================================ HUD
    const hudCache = {};
    function setHud(id, value) {
      if (hudCache[id] === value) return;
      hudCache[id] = value;
      hud.set(id, value);
    }
    function updateHud() {
      if (!G) return;
      setHud('floor', G.mode === 'overtime' ? `OT ${G.wave}` : String(G.floorIndex + 1));
      setHud('ink', fmt(G.ink));
      setHud('coins', fmt(progress.coins + (state === 'demo' || G.banked ? 0 : Math.floor(G.coins))));
    }

    // ============================================================ flow
    function setPlaying(on) {
      root.classList.toggle('is-playing', on);
    }

    function startFloor(i) {
      newGame('floor', i);
      state = 'play';
      overlay.hide();
      setPlaying(true);
      G.banner = { text: `Floor ${i + 1}: ${FLOORS[i].name}`, sub: `${fmt(G.ink)} ink, each as tough as ${G.cfg.tough < 10 ? G.cfg.tough.toFixed(1) : fmt(G.cfg.tough)} sheets`, t: 0, color: '#ffffff' };
      root.focus({ preventScroll: true });
    }
    function startOvertime() {
      newGame('overtime', 0);
      state = 'play';
      overlay.hide();
      setPlaying(true);
      G.banner = { text: 'Overtime', sub: 'Endless waves. Your printers stay between waves.', t: 0, color: '#7dffb0' };
      root.focus({ preventScroll: true });
    }
    function restart() {
      if (G.mode === 'overtime') startOvertime();
      else startFloor(G.floorIndex);
    }

    function gameOver(result) {
      G.over = result;
      G.endT = 0;
      if (G.quiet) G.quiet = false;
      if (state === 'demo') return;
      if (result === 'win' && G.mode === 'floor') {
        G.bonus = Math.round(floorValue() * CLEAR_BONUS);
        G.coins += G.bonus;
      }
      bank();
      state = 'ending';
      sfx(result === 'win' ? 'win' : 'lose');
      if (result === 'lose') {
        for (let i = 0; i < 40; i++) addParticle({ kind: 'drop', x: rand(-G.court, G.court), z: rand(LOSE_Z - 20, LOSE_Z + 120), h: rand(0, 30), vx: rand(-60, 60), vz: rand(-60, 60), vh: rand(80, 240), g: 380, life: 1.2, max: 1.2, size: rand(2, 4) });
      }
    }

    function tipFor() {
      const tips = [
        'Every blot you mop pays coins, win or lose. Spend them below and go again.',
        'The copier only stays hot while sheets keep walking through it.',
        'A press fires three sheets a volley, three times a printer.',
        'Keep a crowd in front of the shredder or it walks straight through.',
        'Coffee doubles your fire rate for ten seconds. Time it for the push.',
        'A desk fan blows the ink back when it gets close.',
        'Your printers spread out as you add them. Aim so every one feeds where you want.',
      ];
      return tips[Math.floor(Math.random() * tips.length)];
    }

    // ============================================================ upgrades and the shop
    const priceOf = (u) => upgradePrice(u, progress.up);
    function buy(id) {
      const u = UPGRADE[id];
      const L = progress.up[id] || 0;
      if (L >= u.max) return false;
      const p = priceOf(u);
      if (progress.coins < p) return false;
      progress.coins -= p;
      progress.up[id] = L + 1;
      saveProgress();
      return true;
    }
    /** The upgrade buttons, redrawn in place after each purchase. */
    function shopPanel() {
      const wrap = h('div', { class: 'ct-shop' });
      const render = () => {
        const grid = h('div', { class: 'ct-shop__grid' });
        for (const u of UPGRADES) {
          const L = progress.up[u.id] || 0;
          const maxed = L >= u.max;
          const p = priceOf(u);
          const now = u.show(u.val(L));
          grid.append(
            h(
              'button',
              {
                class: 'ct-up',
                type: 'button',
                disabled: maxed || progress.coins < p,
                'data-up': u.id,
                onclick: () => {
                  if (!buy(u.id)) return;
                  audio.play('unlock');
                  render();
                },
              },
              h('span', { class: 'ct-up__name' }, u.name),
              h('span', { class: 'ct-up__lvl' }, maxed ? 'Max' : `${L}/${u.max}`),
              h('span', { class: 'ct-up__info' }, `${u.what} ${now}${maxed ? '' : ` → ${u.show(u.val(L + 1))}`}`),
              h('span', { class: 'ct-up__price' }, maxed ? '' : `${fmt(p)} coins`),
            ),
          );
        }
        const head = h('p', { class: 'ct-shop__head' }, h('strong', {}, `${fmt(progress.coins)} coins`), ' · every upgrade raises the price of the next');
        wrap.replaceChildren(head, grid);
      };
      render();
      return wrap;
    }
    /** Result numbers, then the shop. */
    function resultContent(stats) {
      const dl = h(
        'dl',
        { class: 'kit-stats' },
        stats.map(([label, value]) => h('div', { class: 'kit-stat' }, h('dt', {}, label), h('dd', {}, value))),
      );
      return h('div', { class: 'ct-result' }, dl, shopPanel());
    }
    function showShop(back) {
      overlay.show({
        kicker: 'Supply cupboard',
        title: 'Upgrades',
        text: 'Kept for good. Coins come from every blot you mop, so a lost floor still pays.',
        content: shopPanel(),
        buttons: [{ label: 'Back', primary: true, onClick: back }],
      });
    }

    function showResult() {
      state = 'over';
      setPlaying(false);
      const st = G.stats;
      if (G.mode === 'overtime') {
        const record = G.wave > (progress.overtime || 0);
        if (record) {
          progress.overtime = G.wave;
          saveProgress();
        }
        overlay.show({
          kicker: record ? 'New best wave' : 'Overtime over',
          title: `Wave ${G.wave}`,
          text: tipFor(),
          content: resultContent([
            ['Best wave', String(progress.overtime)],
            ['Coins earned', fmt(G.earned)],
            ['Printers', String(G.launchers.length)],
          ]),
          buttons: [
            { label: 'Try again', primary: true, onClick: startOvertime },
            { label: 'Floors', onClick: showTitle },
            { label: 'Menu', onClick: exit },
          ],
        });
        return;
      }
      const i = G.floorIndex;
      const f = FLOORS[i];
      if (G.over === 'win') {
        const prev = progress.best[i];
        const isNew = prev == null || G.t < prev;
        if (isNew) progress.best[i] = Math.round(G.t * 10) / 10;
        progress.unlocked = Math.max(progress.unlocked, Math.min(FLOORS.length, i + 2));
        saveProgress();
        const last = i === FLOORS.length - 1;
        overlay.show({
          kicker: isNew ? 'New best time' : 'Floor cleared',
          title: last ? 'The building is clean' : `${f.name} is clean`,
          text: last ? `You jammed ${f.boss.name}. Overtime has no end, if you want more.` : `Next up: ${FLOORS[i + 1].name}. It is a lot tougher.`,
          content: resultContent([
            ['Time', kit.formatTime(G.t)],
            ['Best', kit.formatTime(progress.best[i])],
            ['Coins earned', fmt(G.earned)],
            ['Clear bonus', fmt(G.bonus)],
          ]),
          buttons: [
            last ? { label: 'Overtime', primary: true, onClick: startOvertime } : { label: `Floor ${i + 2}`, primary: true, onClick: () => startFloor(i + 1) },
            { label: 'Replay', onClick: () => startFloor(i) },
            { label: 'Floors', onClick: showTitle },
          ],
        });
      } else {
        overlay.show({
          kicker: 'Overrun',
          title: 'The ink reached your desk',
          text: tipFor(),
          content: resultContent([
            ['Cleared', `${Math.floor(cleared() * 100)}%`],
            ['Coins earned', fmt(G.earned)],
            ['Printers', String(G.launchers.length)],
          ]),
          buttons: [
            { label: 'Try again', primary: true, onClick: () => startFloor(i) },
            { label: 'Floors', onClick: showTitle },
            { label: 'Menu', onClick: exit },
          ],
        });
      }
    }

    /** Leaving a play early still pays what was mopped. */
    const leave = (then) => () => {
      bank();
      then();
    };
    function pause() {
      if (state !== 'play') return;
      state = 'paused';
      setPlaying(false);
      overlay.show({
        title: 'Paused',
        text: G.mode === 'overtime' ? `Overtime, wave ${G.wave}` : `Floor ${G.floorIndex + 1}: ${FLOORS[G.floorIndex].name}`,
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: leave(restart) },
          { label: 'Floors', onClick: leave(showTitle) },
          { label: 'Menu', onClick: leave(exit) },
        ],
      });
    }
    function resume() {
      state = 'play';
      overlay.hide();
      setPlaying(true);
    }

    function floorGrid() {
      const grid = h('div', { class: 'ct-floors' });
      FLOORS.forEach((f, i) => {
        const locked = i >= progress.unlocked;
        const best = progress.best[i];
        grid.append(
          h(
            'button',
            { class: 'ct-floor', type: 'button', disabled: locked, title: locked ? 'Clear the floor before to open this one' : `Play ${f.name}`, onclick: () => startFloor(i) },
            h('span', { class: 'ct-floor__n' }, String(i + 1)),
            h('span', { class: 'ct-floor__name' }, f.name),
            h('span', { class: 'ct-floor__best' }, locked ? 'Locked' : best != null ? kit.formatTime(best) : 'New'),
          ),
        );
      });
      const sound = h('button', { class: 'ct-toggle', type: 'button', 'aria-pressed': String(prefs.sound === 'on') }, `Sound: ${prefs.sound === 'on' ? 'On' : 'Off'}`);
      sound.addEventListener('click', () => {
        setSound(prefs.sound === 'on' ? 'off' : 'on');
        sound.textContent = `Sound: ${prefs.sound === 'on' ? 'On' : 'Off'}`;
        sound.setAttribute('aria-pressed', String(prefs.sound === 'on'));
      });
      const ot = h(
        'button',
        { class: 'ct-floor ct-floor--ot', type: 'button', onclick: startOvertime },
        h('span', { class: 'ct-floor__n' }, '∞'),
        h('span', { class: 'ct-floor__name' }, 'Overtime'),
        h('span', { class: 'ct-floor__best' }, progress.overtime ? `Best wave ${progress.overtime}` : 'Endless'),
      );
      const wallet = h('p', { class: 'ct-wallet' }, `${fmt(progress.coins)} coins · ${levelsOf(progress.up)} upgrades bought`);
      return h('div', { class: 'ct-pick' }, grid, ot, wallet, sound);
    }

    function showTitle() {
      state = 'demo';
      setPlaying(false);
      newGame('floor', demoFloor, DEMO_UP);
      const next = Math.min(progress.unlocked - 1, FLOORS.length - 1);
      overlay.show({
        kicker: 'Print · Copy · Mop up',
        title: 'Copy That',
        text: 'Living ink is flooding the office. Aim your printers: through the copier to multiply the paper (it charges while you keep feeding it), or into the side columns for printers, presses and tricks. You will lose at first. Every blot mopped pays coins for upgrades that you keep.',
        content: floorGrid(),
        buttons: [
          { label: `Play ${FLOORS[next].name}`, primary: true, onClick: () => startFloor(next) },
          { label: 'Upgrades', onClick: () => showShop(showTitle) },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ============================================================ input
    const keys = kit.keyboard(signal, (event) => {
      if (event.code === 'KeyM' && !event.repeat) {
        setSound(prefs.sound === 'on' ? 'off' : 'on');
        kit.toast(root, prefs.sound === 'on' ? 'Sound on' : 'Sound off');
      } else if ((event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) {
        if (state === 'play') pause();
        else if (state === 'paused') resume();
      }
    });
    kit.onHide(signal, () => state === 'play' && pause());

    let dragging = false;
    function aimAt(clientX, clientY) {
      if (state !== 'play') return;
      const w = view.toWorld(clientX, clientY);
      G.targetX = (w.x - cx) / (1 - camK());
    }
    view.canvas.addEventListener('pointermove', (e) => (e.pointerType === 'mouse' || dragging) && aimAt(e.clientX, e.clientY), { signal });
    view.canvas.addEventListener(
      'pointerdown',
      (e) => {
        dragging = true;
        aimAt(e.clientX, e.clientY);
        if (e.pointerType !== 'mouse') view.canvas.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    const stopDrag = () => (dragging = false);
    view.canvas.addEventListener('pointerup', stopDrag, { signal });
    view.canvas.addEventListener('pointercancel', stopDrag, { signal });
    view.canvas.style.touchAction = 'none';

    // ============================================================ loop
    let acc = 0;
    let policy = null; // debug: an autopilot driving a real game
    kit
      .loop(signal, (dt) => {
        time += dt;
        if (state === 'play' || state === 'demo') {
          if (state === 'play') {
            const dir = keys.isDown('ArrowRight', 'KeyD') - keys.isDown('ArrowLeft', 'KeyA');
            if (dir) G.targetX = clamp(G.targetX + dir * 620 * dt, -(G.court - 24), G.court - 24);
          }
          acc = Math.min(acc + dt, 0.25);
          while (acc >= DT) {
            acc -= DT;
            if (state === 'demo') botAim();
            else if (policy) POLICIES[policy]();
            step();
            if (G.over) break;
          }
          if (state === 'demo' && G.over) {
            demoFloor = (demoFloor + 1) % 4;
            newGame('floor', demoFloor, DEMO_UP);
          }
        } else if (state === 'ending') {
          G.endT += dt;
          if (G.endT > 1.4) showResult();
        }
        if (state !== 'paused') updateParticles(dt);
        draw(dt);
        updateHud();
      })
      .start();

    if (prefs.sound === 'on') audio.set(true);
    showTitle();

    // Leaving the game mid-play (the back arrow) still pays what was mopped.
    signal.addEventListener('abort', () => (state === 'play' || state === 'paused') && bank());

    // ============================================================ test hooks
    if (DEBUG) {
      const summary = () => ({
        state,
        t: Math.round(G.t * 10) / 10,
        ink: G.ink,
        paper: G.paper,
        front: enemyFront() == null ? null : Math.round(enemyFront()),
        launchers: G.launchers.length,
        presses: G.launchers.filter((l) => l.kind === 'press').length,
        boss: G.boss ? { hp: Math.round(G.boss.hp), alive: G.boss.alive } : null,
        over: G.over,
        wave: G.wave,
        charge: Math.round(G.charge * 100) / 100,
        mult: Math.round(mult() * 100) / 100,
        coins: Math.floor(G.coins),
        earned: G.earned,
        cleared: Math.round(cleared() * 1000) / 1000,
        bought: G.cols.map((c) => `${c.type}:${c.bought}`).join(' '),
        stats: { ...G.stats },
      });
      window.__copyThat = {
        get state() {
          return state;
        },
        get game() {
          return G;
        },
        get progress() {
          return progress;
        },
        get camX() {
          return camX;
        },
        FLOORS,
        UPGRADES,
        SLOTS,
        GATE_Z,
        colX,
        start: startFloor,
        overtime: startOvertime,
        colState,
        fireRate,
        mult,
        summary,
        priceOf: (id) => priceOf(UPGRADE[id]),
        buy,
        autoBuy,
        upgradesAt,
        levels: () => levelsOf(progress.up),
        /** Replace the save: upgrade levels, coins and floors open. */
        setSave({ up = {}, coins = 0, unlocked = 1 } = {}) {
          progress.up = { ...up };
          progress.coins = coins;
          progress.unlocked = unlocked;
          saveProgress();
        },
        drive(name) {
          policy = name;
        },
        /** Run the sim headless for up to `seconds` under an autopilot policy. */
        simulate(seconds, name = 'bot') {
          G.quiet = true;
          const steps = Math.round(seconds / DT);
          for (let i = 0; i < steps && state === 'play' && !G.over; i++) {
            POLICIES[name]();
            step();
          }
          G.quiet = false;
          return summary();
        },
        /** Play a floor to the end under a policy, headless; returns the summary. */
        playOut(i, name = 'bot') {
          startFloor(i);
          G.quiet = true;
          for (let k = 0; k < 60 * 600 && state === 'play' && !G.over; k++) {
            POLICIES[name]();
            step();
          }
          G.quiet = false;
          return summary();
        },
        /** Client coordinates of lane point (x, z) on the ground, as drawn now. */
        toClient(x, z) {
          const rect = view.canvas.getBoundingClientRect();
          return { x: rect.left + view.offsetX + px(x, z) * view.scale, y: rect.top + view.offsetY + py(z) * view.scale };
        },
        /** Where to point to steer the printers to x (the camera pans as they move). */
        aimPoint(x) {
          const rect = view.canvas.getBoundingClientRect();
          return { x: rect.left + view.offsetX + (cx + x * (1 - camK())) * view.scale, y: rect.top + view.offsetY + py(0) * view.scale };
        },
      };
      signal.addEventListener('abort', () => delete window.__copyThat);
    }
  },
});
