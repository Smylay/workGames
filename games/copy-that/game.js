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
    const COURT = 280; // half-width of the open floor below the copier
    const CORR = 150; // half-width of the ink lane, and of the copier
    const PAD_X = 215; // centre of each side bay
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
    const FIRE_EVERY = 0.5; // a printer sheet, or a press volley of three
    const PRESS_SHOTS = 3;
    const MAX_LAUNCHERS = 16;
    const PCAP = COLS * 18; // paper rows that fight at once (deeper rows only push)
    const KILL_PER_SHEET = 0.5; // blots each fighting sheet takes out a second, one for one
    const PUSH_SPEED = 34;
    const BOSS_HOLD = 120; // paper needed in front of a shredder to stop it walking
    const BOSS_BITE = 40; // a shredder eats at full speed once this much paper is at its blades
    const UNIT_K = 1.15; // drawn size of sheets and blots
    const LAUNCHER_K = 1.2; // drawn size of printers and presses

    const TINTS = [
      ['#5c6577', '#2b303b', '#ffb02e'],
      ['#6b5b4c', '#30261f', '#ffd166'],
      ['#4f6b73', '#20323a', '#7dffb0'],
      ['#71506b', '#33202f', '#ff8fb1'],
      ['#4d5a80', '#1f2640', '#8fd3ff'],
      ['#7a5a3a', '#3a2412', '#ff9f43'],
      ['#3f4a55', '#14181d', '#ff5f5f'],
    ];

    // ink: horde size; speed: how fast it walks (lane units a second); push: how hard it shoves
    // (paper at the front needed to hold it, as a share of 18 full rows); mult: the copier;
    // start: printers you begin with; cost: scales the bay prices.
    const FLOORS = [
      { name: 'Mailroom', ink: 260, speed: 8, push: 0.25, mult: 5, start: 1, cost: 1, boss: { name: 'Shredlet', hp: 90, chomp: 30, speed: 10, size: 0.62, tint: 0 } },
      { name: 'Reception', ink: 600, speed: 9, push: 0.35, mult: 5, start: 1, cost: 1, boss: { name: 'Paper Jaws', hp: 200, chomp: 45, speed: 10, size: 0.7, tint: 1 } },
      { name: 'Accounts', ink: 1200, speed: 10, push: 0.45, mult: 6, start: 1, cost: 1, boss: { name: 'The Auditor', hp: 380, chomp: 65, speed: 11, size: 0.78, tint: 2 } },
      { name: 'Human Resources', ink: 2200, speed: 12, push: 0.6, mult: 6, start: 1, cost: 1.1, boss: { name: 'Confidential Bin', hp: 650, chomp: 85, speed: 11, size: 0.85, tint: 3 } },
      { name: 'IT Support', ink: 3600, speed: 14, push: 0.75, mult: 8, start: 1, cost: 1.2, boss: { name: 'Cross-Cut 3000', hp: 1000, chomp: 110, speed: 12, size: 0.92, tint: 4 } },
      { name: 'Legal', ink: 5400, speed: 15, push: 0.85, mult: 8, start: 1, cost: 1.3, boss: { name: 'The Redactor', hp: 1500, chomp: 140, speed: 12, size: 1, tint: 6 } },
      { name: 'Marketing', ink: 7600, speed: 16, push: 0.95, mult: 8, start: 2, cost: 1.4, boss: { name: 'Brand Grinder', hp: 2100, chomp: 175, speed: 13, size: 1.06, tint: 5 } },
      { name: 'Archives', ink: 10000, speed: 17, push: 1.05, mult: 10, start: 2, cost: 1.5, boss: { name: 'Archive Eater', hp: 2900, chomp: 215, speed: 13, size: 1.12, tint: 1 } },
      { name: 'R&D', ink: 13000, speed: 18, push: 1.15, mult: 10, start: 2, cost: 1.6, boss: { name: 'Prototype X', hp: 3900, chomp: 260, speed: 14, size: 1.18, tint: 2 } },
      { name: 'Boardroom', ink: 16000, speed: 19, push: 1.25, mult: 12, start: 2, cost: 1.7, boss: { name: 'The Shred King', hp: 5200, chomp: 320, speed: 14, size: 1.26, tint: 6 } },
    ];
    const BOSS_NAMES = ['Shredlet', 'Paper Jaws', 'The Auditor', 'Confidential Bin', 'Cross-Cut 3000', 'The Redactor', 'Brand Grinder', 'Archive Eater', 'Prototype X', 'The Shred King'];

    /** Overtime: endless waves that keep your printers between waves. */
    function overtimeWave(w) {
      const bossNo = Math.floor(w / 3);
      return {
        // Linear growth in size, steady growth in speed and shove: past a push of 2 no crowd can
        // hold the line, so a run ends by pressure rather than by ever-longer waves.
        name: 'Overtime',
        ink: 300 + 450 * (w - 1),
        speed: Math.min(34, 8 + 1.2 * (w - 1)),
        push: 0.3 + 0.15 * (w - 1),
        mult: Math.min(20, 5 + Math.floor((w - 1) / 2)),
        start: 1,
        cost: 1,
        boss:
          w % 3 === 0
            ? {
                name: BOSS_NAMES[(bossNo - 1) % BOSS_NAMES.length],
                hp: Math.round(110 * Math.pow(1.55, bossNo)),
                chomp: Math.round(30 + 11 * w),
                speed: Math.min(16, 10 + 0.4 * w),
                size: Math.min(1.26, 0.62 + 0.06 * bossNo),
                tint: bossNo % TINTS.length,
              }
            : null,
      };
    }

    const printerPrice = (n, cost) => Math.round((3 + 2.2 * n + 0.45 * n * n) * cost);
    const pressPrice = (n, cost) => Math.round((40 + 35 * n + 12 * n * n) * cost);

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
    const px = (x, z) => cx + x * sc(z);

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

    // Scenery on the open-plan floor either side of the lane (seen on wide screens).
    const SCENERY = (() => {
      const out = [];
      for (const side of [-1, 1]) {
        for (let row = 0; row < 10; row++) {
          const z = -160 + row * 240;
          out.push({ x: side * (400 + (row % 2) * 50), z, sp: DESK });
          out.push({ x: side * 318, z: z + 120, sp: row % 3 === 1 ? COOLER : PLANT });
          out.push({ x: side * (610 + (row % 2) * 40), z: z + 70, sp: CABINET });
          out.push({ x: side * 820, z: z + 30, sp: DESK });
          out.push({ x: side * 1060, z: z + 150, sp: row % 2 ? PLANT : CABINET });
          out.push({ x: side * 1280, z: z + 60, sp: DESK });
        }
      }
      return out.sort((a, b) => b.z - a.z);
    })();

    // ============================================================ DOM
    const view = kit.viewport(root, signal, { ...WORLD, background: '#1c2028', fit: 'height' });
    const hud = kit.hud(root, [
      { id: 'floor', label: 'Floor', value: '1' },
      { id: 'ink', label: 'Ink', value: '0' },
      { id: 'paper', label: 'Paper', value: '0' },
    ]);
    const help = h('div', { class: 'ct-help' }, 'Mouse or ← → to aim the printers · Esc pause · M sound');
    root.append(help);
    const overlay = kit.overlay(root);

    let progress = { unlocked: 1, best: {}, overtime: 0, ...storage.get('progress', {}) };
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
    let demoFloor = 2;

    function newGame(mode, floorIndex, quiet = false) {
      const cfg = mode === 'overtime' ? overtimeWave(1) : FLOORS[floorIndex];
      G = {
        mode,
        floorIndex,
        cfg,
        wave: 1,
        t: 0,
        bx: 0,
        targetX: 0,
        mult: cfg.mult,
        launchers: [],
        sheets: [],
        copies: [],
        ink: 0,
        inkMax: 0,
        zR: START_Z,
        boss: null,
        paper: 0,
        zB: 0,
        killAcc: 0,
        bossAcc: 0,
        contact: false,
        pads: {
          left: { bought: 0, price: printerPrice(0, cfg.cost), left: printerPrice(0, cfg.cost), pop: 0 },
          right: { bought: 0, price: pressPrice(0, cfg.cost), left: pressPrice(0, cfg.cost), pop: 0 },
        },
        stats: { printed: 0, copies: 0, mopped: 0 },
        over: null,
        endT: 0,
        banner: null,
        quiet,
      };
      particles = [];
      decals = [];
      for (let i = 0; i < cfg.start; i++) addLauncher();
      spawnHorde(cfg, START_Z);
    }

    function spawnHorde(cfg, z) {
      G.ink = Math.ceil(cfg.ink / COLS) * COLS;
      G.inkMax = G.ink;
      G.zR = z;
      G.killAcc = 0;
      G.bossAcc = 0;
      G.boss = cfg.boss
        ? { ...cfg.boss, hpMax: cfg.boss.hp, z: z + inkDepth() + 40, alive: true, anim: 0, seen: false }
        : null;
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
    const fireRate = () => G.launchers.reduce((n, l) => n + (l.kind === 'press' ? PRESS_SHOTS : 1) / FIRE_EVERY, 0);

    function addLauncher() {
      const slot = G.launchers.length;
      G.launchers.push({ kind: 'printer', slot, timer: ((slot * 0.137) % FIRE_EVERY) + 0.05, flash: 0, pop: 0 });
      return G.launchers[slot];
    }

    function padState(side) {
      if (side === 'left') return G.launchers.length >= MAX_LAUNCHERS ? 'full' : 'open';
      return G.launchers.some((l) => l.kind === 'printer') ? 'open' : 'full';
    }

    function feed(side, x) {
      const pad = G.pads[side];
      if (padState(side) === 'full') {
        puff(x, GATE_Z, '#9aa3ad', 3);
        return;
      }
      pad.left -= 1;
      pad.pop = 1;
      puff(x, GATE_Z, side === 'left' ? '#d9a86e' : '#c99257', 3);
      sfx('feed');
      if (pad.left > 0) return;
      pad.bought += 1;
      let at;
      if (side === 'left') {
        at = addLauncher();
        floatText(G.bx + SLOTS[at.slot].x, SLOTS[at.slot].z, '+1 PRINTER', '#ffd166');
      } else {
        at = G.launchers.find((l) => l.kind === 'printer');
        at.kind = 'press';
        floatText(G.bx + SLOTS[at.slot].x, SLOTS[at.slot].z, 'PRESS ×3', '#8fd3ff');
      }
      at.pop = 1;
      ring(G.bx + SLOTS[at.slot].x, SLOTS[at.slot].z, side === 'left' ? '#ffd166' : '#8fd3ff', 60);
      sfx('unlock');
      pad.price = side === 'left' ? printerPrice(pad.bought, G.cfg.cost) : pressPrice(pad.bought, G.cfg.cost);
      pad.left = pad.price;
    }

    function copy(x) {
      const n = G.mult;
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
      G.targetX = clamp(G.targetX, -(COURT - 24), COURT - 24);
      G.bx += clamp(G.targetX - G.bx, -BATTERY_SPEED * DT, BATTERY_SPEED * DT);
      for (const side of ['left', 'right']) G.pads[side].pop = Math.max(0, G.pads[side].pop - DT * 4);
      if (G.banner) {
        G.banner.t += DT;
        if (G.banner.t > 2.4) G.banner = null;
      }

      // Printers fire.
      for (const l of G.launchers) {
        l.flash = Math.max(0, l.flash - DT);
        l.pop = Math.max(0, l.pop - DT * 2);
        l.timer -= DT;
        if (l.timer > 0) continue;
        l.timer += FIRE_EVERY;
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

      // Single sheets walk to the copier, a side bay, or into a crowd below the copier.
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
          feed(d.x < 0 ? 'left' : 'right', d.x);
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

      // The front.
      front = enemyFront();
      G.contact = false;
      if (front != null && G.paper > 0 && G.zB >= front - 0.5) {
        G.contact = true;
        if (G.ink > 0) {
          // Only the first rows of paper are in the melee, so kills grow with the crowd up to a cap.
          G.killAcc += KILL_PER_SHEET * Math.min(G.paper, PCAP) * DT;
          const whole = Math.floor(G.killAcc);
          G.killAcc -= whole;
          const k = Math.min(whole, G.paper, G.ink);
          G.paper -= k;
          G.ink -= k;
          G.stats.mopped += k;
          if (k) clash(k);
          // Tug of war: a crowd deeper than the ink's pressure pushes it back, a thinner one gives way.
          // Paper under half the shove gives way at the ink's full walking pace; twice the shove
          // pushes it back at full PUSH_SPEED.
          const pB = Math.min(G.paper, PCAP * 2);
          const pR = Math.max(1, Math.min(G.ink, PCAP) * G.cfg.push);
          const v = pB >= pR ? PUSH_SPEED * Math.min(1, (pB - pR) / pR) : -G.cfg.speed * Math.min(1, ((pR - pB) / pR) * 2);
          G.zR = Math.min(PUSH_LIMIT, G.zR + v * DT);
          G.zB = G.zR;
        } else {
          const b = G.boss;
          G.bossAcc += b.chomp * Math.min(1, G.paper / BOSS_BITE) * DT;
          const whole = Math.floor(G.bossAcc);
          G.bossAcc -= whole;
          const k = Math.min(whole, G.paper);
          G.paper -= k;
          b.hp -= k;
          b.anim += DT;
          if (k) chomp(k);
          const hold = Math.min(1, G.paper / BOSS_HOLD);
          b.z -= b.speed * (1 - hold) * DT;
          G.zB = b.z;
          if (b.hp <= 0) bossDown();
        }
      } else if (front != null) {
        if (G.ink > 0) G.zR -= G.cfg.speed * DT;
        else G.boss.z -= G.boss.speed * DT;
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
      G.mult = G.cfg.mult;
      spawnHorde(G.cfg, Math.min(TOP_Z - 200, Math.max(START_Z, (G.paper > 0 ? G.zB : 0) + 260)));
      G.banner = { text: `Wave ${G.wave}`, sub: `Copier upgraded to ×${G.mult}`, t: 0, color: '#7dffb0' };
      sfx('unlock');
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
      const fire = fireRate();
      const secs = f == null ? 99 : (f - GATE_Z) / Math.max(1, G.boss && G.ink === 0 ? G.boss.speed : G.cfg.speed);
      // Safe to spend while the front is far off, or while a big crowd holds it above the copier.
      const buffer = G.contact ? G.paper : 0;
      const room = f == null || f > GATE_Z + 80;
      const L = G.pads.left;
      const P = G.pads.right;
      // With a crowd holding the line it can afford to save up longer, and it wants enough
      // copies a second to out-feed the shredder it can see coming.
      const calm = secs > 40 || buffer > 300;
      const hungry = G.boss && G.boss.alive && fire * G.mult < G.boss.chomp * 1.2;
      const patience = calm ? (hungry ? 10 : 6) : 2.4;
      let aim = 0;
      if (padState('left') === 'open' && L.left <= fire * patience && room && (secs > 20 || buffer > 300)) aim = -PAD_X;
      else if (padState('right') === 'open' && P.left <= fire * patience * 1.4 && room && (secs > 28 || buffer > 500)) aim = PAD_X;
      G.targetX = aim;
    }
    const POLICIES = {
      bot: botAim,
      center: () => (G.targetX = 0),
      greedy: () => (G.targetX = padState('left') === 'open' ? -PAD_X : padState('right') === 'open' ? PAD_X : 0),
      left: () => (G.targetX = -PAD_X),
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
      // Carpet lines on the open-plan floor.
      g.strokeStyle = 'rgba(255,255,255,0.035)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 300; x < 2600; x += 110) {
        for (const sx of [-x, x]) {
          g.moveTo(px(sx, -260), py(-260));
          g.lineTo(px(sx, TOP_Z + 200), py(TOP_Z + 200));
        }
      }
      for (let z = -200; z < TOP_Z + 200; z += 110) {
        g.moveTo(px(-2600, z), py(z));
        g.lineTo(px(2600, z), py(z));
      }
      g.stroke();
      for (const it of SCENERY) {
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
      // Open floor below the copier.
      g.fillStyle = '#b4bbc5';
      quad(g, -COURT, -260, COURT, GATE_Z);
      g.fill();
      seams(g, -COURT, COURT, -260, GATE_Z, 40, 40, 'rgba(70,80,95,0.22)');
      // The ink lane and the two bays.
      g.fillStyle = '#b09c7c';
      quad(g, -CORR, GATE_Z, CORR, far);
      g.fill();
      seams(g, -CORR, CORR, GATE_Z, far, 50, 50, 'rgba(70,52,30,0.18)');
      g.fillStyle = '#6c7a72';
      quad(g, -COURT, GATE_Z, -CORR, far);
      g.fill();
      quad(g, CORR, GATE_Z, COURT, far);
      g.fill();
      seams(g, -COURT, -CORR, GATE_Z, far, 65, 60, 'rgba(20,30,25,0.18)');
      seams(g, CORR, COURT, GATE_Z, far, 65, 60, 'rgba(20,30,25,0.18)');
      // Ink stains where the fighting was.
      g.fillStyle = 'rgba(35,25,70,0.42)';
      for (const d of decals) {
        const s = sc(d.z);
        g.beginPath();
        g.ellipse(px(d.x, d.z), py(d.z), d.r * s, d.r * s * 0.42, d.rot * 0.15, 0, TAU);
        g.fill();
      }
      // Bay mats.
      for (const side of [-1, 1]) {
        const x1 = side < 0 ? -COURT + 8 : CORR + 8;
        const x2 = side < 0 ? -CORR - 8 : COURT - 8;
        g.fillStyle = '#2f3640';
        quad(g, x1, GATE_Z - 36, x2, GATE_Z + 26);
        g.fill();
        g.strokeStyle = side < 0 ? '#f2c94c' : '#6fc3ff';
        g.lineWidth = 2;
        g.setLineDash([6, 5]);
        quad(g, x1 + 4, GATE_Z - 32, x2 - 4, GATE_Z + 22);
        g.stroke();
        g.setLineDash([]);
      }
      // Copier glow strip on the floor.
      const pulse = 0.55 + 0.25 * Math.sin(time * 4);
      g.fillStyle = `rgba(90,255,160,${0.18 * pulse})`;
      quad(g, -CORR, GATE_Z - 26, CORR, GATE_Z + 14);
      g.fill();
      // The desk line.
      const zl = LOSE_Z;
      g.fillStyle = '#f2c94c';
      quad(g, -COURT, zl - 4, COURT, zl + 4);
      g.fill();
      g.fillStyle = '#22262d';
      for (let x = -COURT; x < COURT; x += 24) {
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
      wall(g, -COURT, -260, far, 34, '#3d4552', '#8b96a3');
      wall(g, COURT, -260, far, 34, '#3d4552', '#8b96a3');
      // Bay shelves: boxed printers on the left, crated presses on the right.
      const left = G ? G.pads.left : null;
      const right = G ? G.pads.right : null;
      for (let i = 16; i >= 0; i--) {
        const zl = GATE_Z + 64 + i * 92;
        const zr = GATE_Z + 70 + i * 108;
        if (zr < TOP_Z) {
          if (i > 0) spr(g, CRATE, PAD_X, zr, 1.15);
          else if (G && padState('right') === 'open') {
            const p = 1 - right.left / right.price;
            spr(g, PRESS, PAD_X, zr, 1.1);
            sprCut(g, CRATE, PAD_X, zr, 1.15, p * 0.92);
          }
        }
        if (zl < TOP_Z) {
          if (i > 0) spr(g, BOX, -PAD_X, zl, 1.15);
          else if (G && padState('left') === 'open') {
            const p = 1 - left.left / left.price;
            spr(g, PRINTER, -PAD_X, zl, 1.15);
            sprCut(g, BOX, -PAD_X, zl, 1.2, p * 0.92);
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
            g.drawImage(strip.img, cx - (CORR + STRIP_PAD) * s, py(z) - STRIP_BASE * s + bob, STRIP_W * s, STRIP_H * s);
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
            g.ellipse(cx, y - 8 * s, (CORR + 6) * s, 12 * s, 0, 0, TAU);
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
            g.drawImage(strip.img, cx - (CORR + STRIP_PAD) * s, py(z) - STRIP_BASE * s + bob, STRIP_W * s, STRIP_H * s);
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
      const sweep = (time * 0.7) % 1.4 - 0.2;
      const grad = g.createLinearGradient(xl, 0, xr, 0);
      const c0 = clamp(sweep - 0.12, 0, 1);
      const c1 = clamp(sweep, 0, 1);
      const c2 = clamp(sweep + 0.12, 0, 1);
      grad.addColorStop(0, 'rgba(70,240,140,0.35)');
      if (c0 > 0 && c0 < 1) grad.addColorStop(c0, 'rgba(70,240,140,0.35)');
      if (c1 > 0 && c1 < 1) grad.addColorStop(c1, 'rgba(200,255,220,0.95)');
      if (c2 > 0 && c2 < 1) grad.addColorStop(c2, 'rgba(70,240,140,0.35)');
      grad.addColorStop(1, 'rgba(70,240,140,0.35)');
      g.fillStyle = grad;
      g.beginPath();
      roundRect(g, xl + 3 * s, top + 3 * s, xr - xl - 6 * s, hh - 6 * s, 3 * s);
      g.fill();
      g.strokeStyle = '#9dffc6';
      g.lineWidth = 1.5;
      g.beginPath();
      roundRect(g, xl, top, xr - xl, hh, 4 * s);
      g.stroke();
      // Label plate.
      const label = `×${G.mult}`;
      g.font = font(900, 26 * s);
      const tw = g.measureText(label).width;
      const pw = tw + 22 * s;
      g.fillStyle = '#0f3b27';
      g.strokeStyle = '#9dffc6';
      g.lineWidth = 2;
      g.beginPath();
      roundRect(g, cx - pw / 2, top - 8 * s, pw, hh + 16 * s, 6 * s);
      g.fill();
      g.stroke();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4 * s;
      g.strokeStyle = '#06170f';
      g.strokeText(label, cx, top + hh / 2 + 1 * s);
      g.fillStyle = '#ffffff';
      g.fillText(label, cx, top + hh / 2 + 1 * s);
      g.textBaseline = 'alphabetic';
      // Copier towers either end.
      spr(g, COPIER, -CORR - 4, z + 2, 0.95);
      spr(g, COPIER, CORR + 4, z + 2, 0.95);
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

    function drawPads(g) {
      for (const side of ['left', 'right']) {
        const pad = G.pads[side];
        const x = side === 'left' ? -PAD_X : PAD_X;
        const z = GATE_Z - 6;
        const s = sc(z);
        const open = padState(side) === 'open';
        const text = open ? String(pad.left) : 'MAX';
        const size = (open ? 34 : 24) * s * (1 + pad.pop * 0.25);
        g.font = font(900, size);
        g.textAlign = 'center';
        g.lineJoin = 'round';
        g.lineWidth = 6 * s;
        g.strokeStyle = 'rgba(15,18,24,0.9)';
        const y = py(z) + 2 * s;
        g.strokeText(text, px(x, z), y);
        g.fillStyle = '#ffffff';
        g.fillText(text, px(x, z), y);
        g.font = font(800, 11 * s);
        g.lineWidth = 3 * s;
        const cap = side === 'left' ? '+1 PRINTER' : 'PRESS ×3';
        g.strokeText(cap, px(x, z), y + 15 * s);
        g.fillStyle = side === 'left' ? '#ffd166' : '#8fd3ff';
        g.fillText(cap, px(x, z), y + 15 * s);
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
      bubble(-PAD_X, GATE_Z - 70, 'Feed me: +1 printer', '#ffd166');
      bubble(PAD_X, GATE_Z - 70, 'Upgrade to a press', '#8fd3ff');
      bubble(0, GATE_Z + 70, 'Walk through to copy', '#7dffb0');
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

    function draw() {
      const g = view.ctx;
      view.begin();
      cx = view.width / 2;
      drawBackdrop(g);
      drawFloor(g);
      drawWalls(g);
      if (!G) return;
      drawUnits(g);
      drawCrowdBadge(g);
      drawPads(g);
      drawParticles(g);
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
      let paper = G.paper;
      for (const c of G.copies) paper += c.n;
      setHud('paper', fmt(paper));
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
      G.banner = { text: `Floor ${i + 1}: ${FLOORS[i].name}`, sub: `${fmt(G.ink)} ink · copier ×${G.mult}`, t: 0, color: '#ffffff' };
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
      state = 'ending';
      sfx(result === 'win' ? 'win' : 'lose');
      if (result === 'lose') {
        for (let i = 0; i < 40; i++) addParticle({ kind: 'drop', x: rand(-COURT, COURT), z: rand(LOSE_Z - 20, LOSE_Z + 120), h: rand(0, 30), vx: rand(-60, 60), vz: rand(-60, 60), vh: rand(80, 240), g: 380, life: 1.2, max: 1.2, size: rand(2, 4) });
      }
    }

    function tipFor() {
      const tips = [
        'Feed the left bay early: each printer pays for itself many times over.',
        'Don’t starve the copier while the ink closes in. Invest when the front is far away.',
        'A press fires three sheets a volley, three times a printer.',
        'Keep a crowd in front of the shredder or it walks straight through.',
        'Your printers spread out as you add them. Aim so every one feeds where you want.',
      ];
      return tips[Math.floor(Math.random() * tips.length)];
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
          stats: [
            ['Best wave', String(progress.overtime)],
            ['Ink mopped', fmt(st.mopped)],
            ['Printers', String(G.launchers.length)],
          ],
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
          text: last ? `You jammed ${f.boss.name}. Overtime has no end, if you want more.` : `Next up: ${FLOORS[i + 1].name}.`,
          stats: [
            ['Time', kit.formatTime(G.t)],
            ['Best', kit.formatTime(progress.best[i])],
            ['Printed', fmt(st.printed)],
            ['Copies', fmt(st.copies)],
          ],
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
          stats: [
            ['Ink left', fmt(G.ink)],
            ['Mopped', fmt(st.mopped)],
            ['Printers', String(G.launchers.length)],
          ],
          buttons: [
            { label: 'Try again', primary: true, onClick: () => startFloor(i) },
            { label: 'Floors', onClick: showTitle },
            { label: 'Menu', onClick: exit },
          ],
        });
      }
    }

    function pause() {
      if (state !== 'play') return;
      state = 'paused';
      setPlaying(false);
      overlay.show({
        title: 'Paused',
        text: G.mode === 'overtime' ? `Overtime, wave ${G.wave}` : `Floor ${G.floorIndex + 1}: ${FLOORS[G.floorIndex].name}`,
        buttons: [
          { label: 'Resume', primary: true, onClick: resume },
          { label: 'Restart', onClick: restart },
          { label: 'Floors', onClick: showTitle },
          { label: 'Menu', onClick: exit },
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
      return h('div', { class: 'ct-pick' }, grid, ot, sound);
    }

    function showTitle() {
      state = 'demo';
      setPlaying(false);
      newGame('floor', demoFloor);
      const next = Math.min(progress.unlocked - 1, FLOORS.length - 1);
      overlay.show({
        kicker: 'Print · Copy · Mop up',
        title: 'Copy That',
        text: 'Living ink is flooding the office. Your printers fire paper people up the floor: aim them through the copier to multiply them, or into the side bays to unbox more printers and presses. Clear each floor before the ink reaches your desk.',
        content: floorGrid(),
        buttons: [
          { label: `Play ${FLOORS[next].name}`, primary: true, onClick: () => startFloor(next) },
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
      G.targetX = (w.x - cx) / sc(0);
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
            if (dir) G.targetX = clamp(G.targetX + dir * 620 * dt, -(COURT - 24), COURT - 24);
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
            demoFloor = (demoFloor + 1) % 5;
            newGame('floor', demoFloor);
          }
        } else if (state === 'ending') {
          G.endT += dt;
          if (G.endT > 1.4) showResult();
        }
        if (state !== 'paused') updateParticles(dt);
        draw();
        updateHud();
      })
      .start();

    if (prefs.sound === 'on') audio.set(true);
    showTitle();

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
        boss: G.boss ? { hp: G.boss.hp, alive: G.boss.alive } : null,
        over: G.over,
        wave: G.wave,
        stats: { ...G.stats },
      });
      window.__copyThat = {
        get state() {
          return state;
        },
        get game() {
          return G;
        },
        FLOORS,
        SLOTS,
        PAD_X,
        GATE_Z,
        start: startFloor,
        overtime: startOvertime,
        padState,
        fireRate,
        summary,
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
        /** Client coordinates of lane point (x, z) on the ground. */
        toClient(x, z) {
          const rect = view.canvas.getBoundingClientRect();
          return { x: rect.left + view.offsetX + px(x, z) * view.scale, y: rect.top + view.offsetY + py(z) * view.scale };
        },
      };
      signal.addEventListener('abort', () => delete window.__copyThat);
    }
  },
});
