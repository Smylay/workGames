// Copy That: the rules. No page code, so this file also runs in Node (the tests and the balance
// checks load it there). game.js is the shell, look.js draws.
//
// Terminals at the foot of a sector launch scripts up the lane. The fork across the middle turns
// every script that runs through it into a crowd of copies, and the crowd deletes the bugs, blow
// for blow. Scripts sent into the side columns buy power-ups instead. A piece of famous malware
// walks behind the bugs, with one move of its own, taken from what the real one did.
//
// Lane space: x across, z up the lane. Fixed 60 steps a second. Crowds are counts, not agents:
// only the scripts running between the terminals and the front are individual here.
(() => {
  const CT = (globalThis.CopyThat = globalThis.CopyThat || {});

  // ============================================================ geometry and tuning
  const DT = 1 / 60;
  const CORR = 150; // half-width of the lane, and of the fork
  const COL_W = 120; // side columns: column i (0 nearest the lane) is centred at colX(i)
  const COL_GAP = 10;
  const colX = (i) => CORR + COL_GAP + COL_W / 2 + i * (COL_W + COL_GAP);
  const GATE_Z = 380; // the fork
  const LOSE_Z = 60; // root: a bug here ends the sector
  const TOP_Z = 1900; // far end of what is drawn
  const START_Z = 1250; // where the bugs start
  const PUSH_LIMIT = 1400; // a crowd can't push the front further than this
  const COLS = 22; // both crowds are COLS wide, and one row is SPZ deep
  const SPZ = 15;
  const RUN_SPEED = 230;
  const COPY_SPEED = 320;
  const MARCH = 90; // the crowd walking up to meet the bugs
  const BANK_SPEED = 1100; // the terminals sliding sideways
  const FIRE_EVERY = 0.5; // one script a terminal, or three from a tri-core (Clock speed shortens it)
  const TRI = 3;
  const MAX_TERMINALS = 16;
  // The fork makes CROWD times as many copies as the prices and strengths below are worked out
  // for, and each is worth that much less: it fills the lane without changing who wins.
  const CROWD = 3;
  const SPEND = 0.5; // each script in the crowd spends itself at this rate, hitting for its strength
  const PUSH_SPEED = 34;
  const BOSS_HOLD = 120 * CROWD; // scripts needed in front of a boss to stop it walking
  const BOSS_BITE = 40 * CROWD; // a boss eats at full speed once this many are in reach
  // The fork heats up while scripts keep running through it and cools when they stop.
  const FED_GRACE = 0.35;
  const RAMP = 12; // seconds from cold to hot, before upgrades
  const DRAIN = 9; // seconds from hot to cold: long enough to go and buy something
  // Economy. Deleting a whole sector (bugs and boss) pays PAY0 * PAY_G^k bits on sector k, and
  // every bug pays its share, so a lost run still earns. Clearing it adds CLEAR_BONUS of that.
  // Upgrade prices climb PRICE_GROWTH with every upgrade bought: a little faster than PAY_G every
  // 14 upgrades (about what the autopilot needs to clear the next sector), so a run buys about one.
  const PAY0 = 100;
  const PAY_G = 1.6;
  const CLEAR_BONUS = 0.25;
  const LOOP_PAY = 0.1; // a wave of the Infinite Loop pays this share of a sector as hard
  const PRICE0 = 40;
  const PRICE_GROWTH = 1.038;
  const BOSS_SHARE = 0.35; // boss health, as a share of the sector's bug strength
  const BOSS_EAT = 1 / 70; // boss bite: strength a second, as a share of the bug strength

  // Side columns. Each one stacks: every buy adds a level for the rest of the run and doubles its
  // price (base, in scripts, before the sector's cost and Compression). A logic bomb is the one
  // exception: a blast at the front each time it fills. Effects read G.lv (levels by type).
  const WARES = {
    terminal: { name: 'Terminal', does: '+1', base: 4 },
    tricore: { name: 'Tri-core', does: '×3', base: 30 },
    overclock: { name: 'Overclock', does: '+20%', what: 'Launch rate', base: 20 },
    debugger: { name: 'Debugger', does: '+1', what: 'Debugger', base: 30 },
    ram: { name: 'More RAM', does: '+1', what: 'Fork max', base: 30 },
    miner: { name: 'Data miner', does: '+25%', what: 'Bits', base: 15 },
    throttle: { name: 'Throttle', does: '−12%', what: 'Bug speed', base: 20 },
    patch: { name: 'Patch', does: '−7%', what: 'Bug health', base: 25 },
    lock: { name: 'Write protect', does: '−15%', what: 'Boss bite', base: 25 },
    bomb: { name: 'Logic bomb', does: 'BOOM', what: 'Blast', base: 40 },
  };
  const COL_GROWTH = 2;
  const CLOCK_STEP = 0.2; // launch rate per overclock level
  const THROTTLE_STEP = 0.88; // bug and boss walking speed, per throttle level
  const PATCH_STEP = 0.93; // bug toughness, per patch level
  const LOCK_STEP = 0.85; // boss bite, per write protect level
  const MINER_STEP = 0.25; // bits from this run, per data miner level
  const DEBUG_SHARE = 0.4; // each debugger level hits for this share of the terminals' raw output
  const BOMB_SHARE = 0.08; // a logic bomb takes this share of the sector's bug strength

  // The bosses, one a sector: famous malware, the year it was found, what it really did, and the
  // move that comes from it. every: seconds between moves; first: seconds from sight to the first
  // (early: from the start of the wave).
  const BOSSES = [
    {
      id: 'iloveyou',
      name: 'ILOVEYOU',
      year: 2000,
      every: 12,
      first: 7,
      call: 'You have mail',
      move: 'Its love letters turn your scripts into bugs.',
      fact: 'An email with a love letter attached. Opening it sent the same letter to everyone in your address book, and it reached millions of PCs within days.',
    },
    {
      id: 'mirai',
      name: 'Mirai',
      year: 2016,
      every: 13,
      first: 7,
      call: 'Flood',
      move: 'It floods you with junk traffic: your terminals run at half speed.',
      fact: 'It logged in to cameras and routers that still had their factory passwords, then used them all at once to flood websites until they went offline.',
    },
    {
      id: 'zeus',
      name: 'Zeus',
      year: 2007,
      every: 12,
      first: 6,
      call: 'Bank details',
      move: 'It steals your bits. Delete it to get them back.',
      fact: 'It sat quietly on a PC until the owner logged in to their bank, then copied what they typed.',
    },
    {
      id: 'melissa',
      name: 'Melissa',
      year: 1999,
      every: 17,
      first: 9,
      call: 'Reply all',
      move: 'It mails itself to 50 contacts: 50 more bugs each time.',
      fact: 'A Word document that emailed itself to the first 50 people in your address book, who opened it because it came from you.',
    },
    {
      id: 'chernobyl',
      name: 'Chernobyl',
      year: 1998,
      every: 15,
      first: 8,
      call: 'Overwrite',
      move: 'It overwrites the fork, and the fork goes cold.',
      fact: 'Also called CIH. It wrote over the chip that starts the PC, so some machines never switched on again.',
    },
    {
      id: 'wannacry',
      name: 'WannaCry',
      year: 2017,
      every: 19,
      first: 7,
      call: 'Files encrypted',
      move: 'It locks a column on each side until its timer runs out.',
      fact: 'It locked people’s files, showed a countdown and asked for $300 in Bitcoin. A researcher stopped it by registering a web address it kept checking.',
    },
    {
      id: 'blaster',
      name: 'Blaster',
      year: 2003,
      every: 16,
      first: 60,
      early: true,
      call: 'Shutting down',
      move: 'You have 60 seconds. After that your terminals keep restarting.',
      fact: 'It crashed a part of Windows that Windows could not run without, so PCs announced that they would shut down in 60 seconds. Then they did it again.',
    },
    {
      id: 'michelangelo',
      name: 'Michelangelo',
      year: 1991,
      every: 16,
      first: 8,
      call: 'Wipe',
      move: 'It wipes a level off one of your power-ups.',
      fact: 'It slept all year. On 6 March, the artist’s birthday, it wrote over the start of the disk and everything on it was lost.',
    },
    {
      id: 'stuxnet',
      name: 'Stuxnet',
      year: 2010,
      every: 13,
      first: 6,
      call: 'All readings normal',
      move: 'It spins your terminals until they break, and fakes your readings.',
      fact: 'It spun centrifuges in a uranium plant until they broke, while it showed the control room a recording of everything running normally.',
    },
    {
      id: 'morris',
      name: 'Morris Worm',
      year: 1988,
      every: 0,
      first: 0,
      call: 'Fork',
      move: 'One bug in seven comes back, and it splits when it is hurt.',
      fact: 'One of the first worms loose on the internet. When a machine said it was already infected, one time in seven it moved in anyway, until nothing else could run.',
    },
  ];
  const WARN = 1.3; // seconds between a boss starting its move and the move landing
  const LETTER_SHARE = 0.1; // ILOVEYOU: this share of the crowd opens the letter, up to LETTER_MAX
  const LETTER_MAX = 60;
  const FLOOD_TIME = 3.5;
  const STEAL = 0.15; // Zeus: share of this run's bits
  const REPLY = 50;
  const CHILL = 0.25; // Chernobyl: how much heat the fork keeps
  const LOCK_TIME = 8;
  const REBOOT_TIME = 4;
  const SPIN_SHARE = 0.25; // Stuxnet: this share of the terminals run double for SPIN_TIME, then are down for BREAK_TIME
  const SPIN_TIME = 3;
  const BREAK_TIME = 9;
  const RETURN_ONE_IN = 7;
  const SPLIT = 44;

  // Ten sectors. bugs: how many; tough: strength of one bug (a script starts at 1 / CROWD);
  // speed: how fast they walk (lane units a second); push: how hard they shove; cost: scales
  // column prices; left and right: the side columns, nearest the lane first.
  const SECTORS = [
    { id: 'spam', name: 'Spam Folder', tough: 8.7, left: ['terminal', 'overclock'], right: ['tricore', 'miner'], size: 0.72 },
    { id: 'login', name: 'Login', tough: 24.5, left: ['terminal', 'throttle'], right: ['tricore', 'overclock'], size: 0.76 },
    { id: 'sheet', name: 'Spreadsheet', tough: 20.3, left: ['terminal', 'miner', 'bomb'], right: ['tricore', 'patch'], size: 0.8 },
    { id: 'chat', name: 'Group Chat', tough: 94, left: ['overclock', 'terminal'], right: ['tricore', 'debugger', 'throttle'], size: 0.86 },
    { id: 'board', name: 'Motherboard', tough: 51, left: ['terminal', 'debugger', 'miner'], right: ['ram', 'tricore', 'overclock'], size: 0.92 },
    { id: 'terms', name: 'Terms and Conditions', tough: 86, left: ['terminal', 'bomb', 'lock'], right: ['tricore', 'throttle', 'patch'], size: 0.96 },
    { id: 'popups', name: 'Pop-Ups', tough: 111, left: ['overclock', 'terminal', 'ram'], right: ['tricore', 'debugger', 'miner'], size: 1 },
    { id: 'backups', name: 'Backups', tough: 142, left: ['terminal', 'throttle', 'bomb'], right: ['tricore', 'ram', 'lock'], size: 1.04 },
    { id: 'sandbox', name: 'Sandbox', tough: 200, left: ['debugger', 'terminal', 'patch'], right: ['tricore', 'overclock', 'miner'], size: 1.08 },
    { id: 'kernel', name: 'Kernel', tough: 430, left: ['terminal', 'ram', 'throttle'], right: ['tricore', 'lock', 'patch'], size: 1.16 },
  ];
  SECTORS.forEach((f, k) => {
    f.look = k;
    f.bugs = Math.round(360 * Math.pow(1.25, k));
    f.speed = 15;
    f.push = 0.35 + 0.05 * k;
    f.cost = 1 + 0.03 * k;
    f.pay = PAY0 * Math.pow(PAY_G, k);
    f.boss = { ...BOSSES[k], kind: k, size: f.size, speed: 11 + 0.4 * k };
  });
  /** A sector's full config: the boss's health and bite scale with the bugs' strength. */
  function withBoss(f) {
    const S = f.bugs * f.tough;
    return { ...f, boss: f.boss ? { ...f.boss, hp: S * BOSS_SHARE, chomp: S * BOSS_EAT } : null };
  }

  /** The Infinite Loop: endless waves that keep your terminals. Two waves for every sector of
   * difficulty; every third wave ends with a boss, and the room changes after it. */
  const LOOP_LEFT = ['terminal', 'overclock', 'bomb'];
  const LOOP_RIGHT = ['tricore', 'debugger', 'throttle'];
  function loopWave(w) {
    const k = (w - 1) / 2;
    const lo = Math.min(SECTORS.length - 2, Math.floor(k));
    const t = k - lo;
    const a = SECTORS[lo];
    const b = SECTORS[lo + 1];
    const lerp = (p, q) => p + (q - p) * t;
    const room = Math.floor((w - 1) / 3) % SECTORS.length;
    return withBoss({
      name: 'Infinite Loop',
      look: room,
      bugs: Math.round(a.bugs * Math.pow(b.bugs / a.bugs, t)),
      tough: a.tough * Math.pow(b.tough / a.tough, t),
      speed: Math.min(30, lerp(a.speed, b.speed)),
      push: lerp(a.push, b.push),
      cost: lerp(a.cost, b.cost),
      pay: LOOP_PAY * PAY0 * Math.pow(PAY_G, k),
      left: LOOP_LEFT,
      right: LOOP_RIGHT,
      boss: w % 3 === 0 ? { ...SECTORS[room].boss, speed: lerp(a.boss.speed, b.boss.speed) } : null,
    });
  }

  // Upgrades, bought between runs and kept for good. val(level) is the stat; every upgrade bought
  // raises the price of the next (w weights the price of the big ones). The ids are in saves.
  const UPGRADES = [
    { id: 'paper', name: 'Hardened code', what: 'Script strength', max: 40, val: (L) => Math.pow(1.07, L), show: (v) => `×${v.toFixed(2)}` },
    { id: 'rate', name: 'Clock speed', what: 'Launch rate', max: 30, val: (L) => Math.pow(0.965, L), show: (v) => `×${(1 / v).toFixed(2)}` },
    { id: 'base', name: 'Base forks', what: 'Cold fork', max: 24, val: (L) => 1.5 + 0.25 * L, show: (v) => `×${(v * CROWD).toFixed(1)}` },
    { id: 'peak', name: 'Max forks', what: 'Hot fork', max: 24, val: (L) => 4 + 0.5 * L, show: (v) => `×${(v * CROWD).toFixed(1)}` },
    { id: 'warm', name: 'Cache', what: 'Cold to hot', max: 20, val: (L) => Math.pow(0.93, L), show: (v) => `${(RAMP * v).toFixed(1)} s` },
    { id: 'start', name: 'Autostart', what: 'Terminals at start', max: 6, w: 3, val: (L) => 1 + L, show: (v) => String(v) },
    { id: 'bulk', name: 'Compression', what: 'Column prices', max: 15, val: (L) => Math.pow(0.95, L), show: (v) => `${Math.round(v * 100)}%` },
    { id: 'pay', name: 'Bit rate', what: 'Bits earned', max: 20, val: (L) => Math.pow(1.04, L), show: (v) => `×${v.toFixed(2)}` },
  ];
  const UPGRADE = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
  const levelsOf = (up) => UPGRADES.reduce((n, u) => n + (up[u.id] || 0), 0);
  const upgradePrice = (u, up) => Math.round(PRICE0 * Math.pow(PRICE_GROWTH, levelsOf(up)) * (u.w || 1));
  /** What a set of upgrade levels does in a run. */
  function statsFor(up) {
    const v = (id) => UPGRADE[id].val(up[id] || 0);
    return {
      str: v('paper') / CROWD,
      fireEvery: FIRE_EVERY * v('rate'),
      base: v('base') * CROWD,
      peak: v('peak') * CROWD,
      ramp: RAMP * v('warm'),
      drain: DRAIN / v('warm'),
      start: v('start'),
      bulk: v('bulk'),
      pay: v('pay'),
    };
  }

  /** The autopilot's shopping: spread levels by weight, never past an upgrade's max. */
  const BUY_WEIGHTS = { paper: 3, rate: 2, peak: 2, base: 1.5, warm: 1, start: 0.6, bulk: 0.8, pay: 1 };
  function nextPick(up) {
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
  }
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

  // How the terminals stand: a hex blob that grows outwards from the middle.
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
    return out.slice(0, MAX_TERMINALS);
  })();

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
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

  /**
   * One run. on(name, data) hears about everything worth a sound or a spark; it may be left out.
   *   makeRun({ mode: 'sector' | 'loop', sector, up, seed, on })
   * run.G is the state, which the look reads and nothing outside this file writes, apart from
   * targetX (where the terminals should go).
   */
  function makeRun({ mode = 'sector', sector = 0, up = {}, seed = 1, on = () => {} }) {
    const P = statsFor(up);
    const rand = rng(seed);
    const G = {
      mode,
      sector,
      cfg: mode === 'loop' ? loopWave(1) : withBoss(SECTORS[sector]),
      P,
      wave: 1,
      t: 0,
      bx: 0, // where the terminals are, and where they are going
      targetX: 0,
      heat: 0, // the fork, 0 cold to 1 hot
      fedT: 9,
      forkAcc: 0,
      terms: [],
      runners: [], // scripts between a terminal and the fork, a column or the crowd
      copies: [], // batches of copies on their way to the crowd
      bugs: 0,
      bugsMax: 0,
      extra: 0, // bugs a boss added: they pay nothing
      hurt: 0,
      zR: START_Z, // the front row of bugs
      boss: null,
      crowd: 0,
      zB: 0, // the front row of the crowd
      spendAcc: 0,
      biteAcc: 0,
      contact: false,
      cols: [],
      court: 0,
      lv: {},
      bits: 0,
      stolen: 0,
      bonus: 0,
      flood: 0, // seconds left of a Mirai flood, a Blaster restart, and Stuxnet's false readings
      reboot: 0,
      fake: 0,
      fakeCount: null,
      back: 0,
      stats: { launched: 0, copies: 0, deleted: 0 },
      over: null,
      banner: null,
    };

    // ---------------------------------------------------------- columns
    const colPrice = (c) => Math.max(1, Math.round(WARES[c.type].base * Math.pow(COL_GROWTH, c.bought) * G.cfg.cost * P.bulk));
    function setColumns(cfg) {
      const make = (type, side, i) => {
        const c = { type, side, i, x: side * colX(i), bought: 0, price: 0, left: 0, pop: 0, lock: 0 };
        c.price = c.left = colPrice(c);
        return c;
      };
      G.left = cfg.left.map((t, i) => make(t, -1, i));
      G.right = cfg.right.map((t, i) => make(t, 1, i));
      G.cols = [...G.left, ...G.right];
      G.lv = Object.fromEntries(Object.keys(WARES).map((k) => [k, 0]));
      G.court = CORR + COL_GAP + Math.max(G.left.length, G.right.length) * (COL_W + COL_GAP);
    }
    /** The column a script at x runs into (scripts wide of the walls land in the nearest one). */
    function columnAt(x) {
      const list = x < 0 ? G.left : G.right;
      return list[clamp(Math.floor((Math.abs(x) - CORR - COL_GAP / 2) / (COL_W + COL_GAP)), 0, list.length - 1)];
    }
    function colState(c) {
      if (c.lock > 0) return 'locked';
      if (c.type === 'terminal') return G.terms.length >= MAX_TERMINALS ? 'full' : 'open';
      if (c.type === 'tricore') return G.terms.some((l) => l.kind === 'one') ? 'open' : 'full';
      if (c.type === 'lock') return G.boss && G.boss.alive ? 'open' : 'idle';
      if (c.type === 'bomb') return front() != null ? 'open' : 'idle';
      return 'open';
    }

    // ---------------------------------------------------------- where things stand
    const bugDepth = () => Math.ceil(G.bugs / COLS) * SPZ;
    const crowdDepth = () => Math.ceil(G.crowd / COLS) * SPZ;
    /** The nearest enemy: the front row of bugs, or the boss once they are gone. */
    function front() {
      if (G.bugs > 0) return G.zR;
      if (G.boss && G.boss.alive) return G.boss.z;
      return null;
    }
    /** Where newcomers join the crowd. A crowd reaching past the fork is squeezed. */
    function crowdBack() {
      const back = G.zB - crowdDepth();
      return G.zB >= GATE_Z + 8 ? Math.max(back, GATE_Z + 8) : back;
    }
    const fireEvery = () => (P.fireEvery / (1 + CLOCK_STEP * G.lv.overclock)) * (G.flood > 0 ? 2 : 1);
    const slowed = () => Math.pow(THROTTLE_STEP, G.lv.throttle);
    const tough = () => G.cfg.tough * Math.pow(PATCH_STEP, G.lv.patch);
    const bite = () => G.boss.chomp * Math.pow(LOCK_STEP, G.lv.lock);
    /** Scripts a second the terminals put out. */
    const fireRate = () => G.terms.reduce((n, l) => n + (l.down > 0 ? 0 : l.kind === 'tri' ? TRI : 1), 0) / fireEvery();
    /** Copies the fork makes of each script right now. */
    const mult = () => P.base + (P.peak + G.lv.ram * CROWD - P.base) * G.heat;
    const bugStrength = () => G.bugsMax * G.cfg.tough;
    const bitMult = () => P.pay * (1 + MINER_STEP * G.lv.miner);
    const sectorValue = () => G.cfg.pay * bitMult();
    /** How much of the sector's strength (bugs and boss) has been deleted, 0 to 1. */
    function cleared() {
      const bugs = G.bugsMax > 0 ? Math.min(1, G.bugs / G.bugsMax) : 0;
      if (!G.boss) return 1 - bugs;
      const boss = G.boss.alive ? G.boss.hp / G.boss.hpMax : 0;
      return clamp(1 - (bugs + boss * BOSS_SHARE) / (1 + BOSS_SHARE), 0, 1);
    }

    // ---------------------------------------------------------- the horde
    function spawn(cfg, z) {
      G.bugs = Math.ceil(cfg.bugs / COLS) * COLS;
      G.bugsMax = G.bugs;
      G.extra = G.back = G.hurt = 0;
      G.zR = z;
      G.spendAcc = G.biteAcc = 0;
      G.boss = cfg.boss ? { ...cfg.boss, hpMax: cfg.boss.hp, z: z + bugDepth() + 40, alive: true, seen: false, wait: cfg.boss.first, cast: 0, split: 0, eat: 0 } : null;
      // Bits per point of strength: the whole wave (bugs and boss) is worth cfg.pay.
      G.bitRate = cfg.pay / (G.bugs * cfg.tough + (G.boss ? G.boss.hpMax : 0));
    }
    /** Bugs a boss brings in: they join the back of the horde, or stand in front of a lone boss. */
    function addBugs(n) {
      const b = G.boss;
      if (G.bugs === 0 && b && b.alive) {
        G.bugs = n;
        G.hurt = 0;
        G.zR = Math.max(LOSE_Z + 60, b.z - bugDepth() - 40);
        if (G.crowd > 0) G.zB = Math.min(G.zB, G.zR);
      } else G.bugs += n;
      G.extra += n;
      if (b && b.alive) b.z = G.zR + bugDepth() + 40;
    }

    // ---------------------------------------------------------- terminals, columns and the fork
    function addTerminal() {
      const slot = G.terms.length;
      const l = { kind: 'one', slot, timer: ((slot * 0.137) % FIRE_EVERY) + 0.05, flash: 0, pop: 0, spin: 0, down: 0 };
      G.terms.push(l);
      return l;
    }
    function feed(c, x) {
      const st = colState(c);
      if (st !== 'open') {
        on('waste', { c, x, st });
        return;
      }
      c.left -= 1;
      c.pop = 1;
      on('feed', { c, x });
      if (c.left > 0) return;
      c.bought += 1;
      trigger(c);
      c.price = c.left = colPrice(c);
    }
    /** A column has been paid for: add a level (or set off a logic bomb). */
    function trigger(c) {
      G.lv[c.type] += 1;
      const n = G.lv[c.type];
      let l = null;
      if (c.type === 'terminal') {
        l = addTerminal();
        l.pop = 1;
      } else if (c.type === 'tricore') {
        l = G.terms.find((p) => p.kind === 'one');
        l.kind = 'tri';
        l.pop = 1;
      } else if (c.type === 'bomb') {
        const z = front();
        hurtFront(bugStrength() * BOMB_SHARE);
        on('bomb', { z });
      } else if (c.type === 'overclock') for (const p of G.terms) p.pop = 0.6;
      const pct = { overclock: CLOCK_STEP * n, miner: MINER_STEP * n, throttle: 1 - slowed(), patch: 1 - Math.pow(PATCH_STEP, n), lock: 1 - Math.pow(LOCK_STEP, n) }[c.type];
      on('buy', { c, n, l, pct: pct == null ? null : Math.round(pct * 100) });
    }
    function fork(x) {
      G.fedT = 0;
      G.forkAcc += mult();
      const n = Math.floor(G.forkAcc);
      G.forkAcc -= n;
      if (n <= 0) return;
      G.stats.copies += n;
      x = clamp(x, -CORR + 22, CORR - 22);
      on('fork', { x, n });
      for (const c of G.copies) {
        if (c.age < 0.2 && Math.abs(c.x - x) < 24) {
          c.n += n;
          return;
        }
      }
      G.copies.push({ x, z: GATE_Z + 6, n, age: 0 });
    }
    function join(n) {
      if (G.crowd === 0) {
        const f = front();
        G.zB = f != null ? f : GATE_Z + 300;
      }
      G.crowd += n;
    }

    // ---------------------------------------------------------- damage and pay
    const earn = (strength) => (G.bits += strength * G.bitRate * bitMult());
    /** Damage to the bugs: they go when a whole bug's worth has landed. */
    function hurtBugs(dmg) {
      G.hurt += dmg;
      const T = tough();
      const k = Math.min(G.bugs, Math.floor(G.hurt / T + 1e-9));
      if (k <= 0) return 0;
      G.bugs -= k;
      G.hurt -= k * T;
      if (G.bugs === 0) G.hurt = 0;
      G.stats.deleted += k;
      const free = Math.min(k, G.extra);
      G.extra -= free;
      earn((k - free) * G.cfg.tough);
      // The Morris Worm: one in seven moves back in.
      if (G.boss && G.boss.alive && G.boss.id === 'morris') {
        G.back += k;
        const n = Math.floor(G.back / RETURN_ONE_IN);
        G.back -= n * RETURN_ONE_IN;
        if (n) {
          addBugs(n);
          on('return', { n });
        }
      }
      return k;
    }
    function hurtBoss(dmg) {
      const b = G.boss;
      if (!b || !b.alive) return;
      const d = Math.min(dmg, b.hp);
      b.hp -= d;
      earn(d);
      if (b.hp <= 1e-6) {
        b.hp = 0;
        b.alive = false;
        G.flood = G.reboot = G.fake = 0;
        for (const c of G.cols) c.lock = 0;
        for (const l of G.terms) l.spin = l.down = 0;
        const got = Math.round(G.stolen);
        G.bits += G.stolen;
        G.stolen = 0;
        on('bossdown', { b, got });
      } else if (b.id === 'morris' && b.split < 2 && b.hp < b.hpMax * (1 - (b.split + 1) / 3)) {
        b.split += 1;
        addBugs(SPLIT);
        on('move', { b, text: `It split: ${SPLIT} more bugs` });
      }
    }
    function hurtFront(dmg) {
      if (G.bugs > 0) hurtBugs(dmg);
      else hurtBoss(dmg);
    }

    // ---------------------------------------------------------- what each boss does
    const MOVES = {
      iloveyou() {
        const n = Math.min(LETTER_MAX, Math.floor(G.crowd * LETTER_SHARE));
        if (n < 5) return null;
        G.crowd -= n;
        addBugs(Math.ceil(n / 5));
        return { text: `${n} scripts opened it`, n };
      },
      mirai() {
        G.flood = FLOOD_TIME;
        return { text: 'Terminals at half speed' };
      },
      zeus() {
        const n = G.bits * STEAL;
        if (n < 1) return null;
        G.bits -= n;
        G.stolen += n;
        return { text: `${Math.round(n)} bits stolen`, n: Math.round(n) };
      },
      melissa() {
        addBugs(REPLY);
        return { text: `${REPLY} more bugs` };
      },
      chernobyl() {
        G.heat *= CHILL;
        return { text: 'Fork overwritten' };
      },
      wannacry() {
        const hit = [G.left, G.right].map((list) => {
          const open = list.filter((c) => c.lock <= 0 && colState(c) === 'open');
          const c = open[Math.floor(rand() * open.length)];
          if (c) c.lock = LOCK_TIME;
          return c;
        });
        return hit.some(Boolean) ? { text: 'Columns encrypted', cols: hit.filter(Boolean) } : null;
      },
      blaster() {
        G.reboot = REBOOT_TIME;
        return { text: 'Terminals restarting' };
      },
      michelangelo() {
        const list = G.cols.filter((c) => c.bought > 0 && !['terminal', 'tricore', 'bomb'].includes(c.type));
        if (!list.length) return null;
        const top = Math.max(...list.map((c) => c.bought));
        const best = list.filter((c) => c.bought === top);
        const c = best[Math.floor(rand() * best.length)];
        c.bought -= 1;
        G.lv[c.type] -= 1;
        c.price = colPrice(c);
        c.left = Math.min(c.left, c.price);
        return { text: `${WARES[c.type].name} lost a level`, cols: [c] };
      },
      stuxnet() {
        const list = G.terms.filter((l) => l.spin <= 0 && l.down <= 0);
        const tri = list.filter((l) => l.kind === 'tri');
        const from = tri.length ? tri : list;
        if (!from.length) return null;
        for (let n = Math.ceil(G.terms.length * SPIN_SHARE); n > 0 && from.length; n--) from.splice(Math.floor(rand() * from.length), 1)[0].spin = SPIN_TIME;
        G.fake = SPIN_TIME + BREAK_TIME;
        G.fakeCount = [G.crowd, G.bugs];
        return { text: 'All readings normal' };
      },
    };
    function bossStep() {
      const b = G.boss;
      if (!b || !b.alive) return;
      if (!b.seen) {
        if (b.z < TOP_Z - 120) {
          b.seen = true;
          on('boss', { b });
          G.banner = { text: `${b.name} is coming`, sub: b.move, t: 0, bad: true };
        }
        if (!b.early) return;
      }
      if (b.cast > 0) {
        b.cast -= DT;
        if (b.cast > 0) return;
        b.cast = 0;
        const did = MOVES[b.id]();
        if (did) on('move', { b, ...did });
      } else if (b.every) {
        b.wait -= DT;
        if (b.wait > 0) return;
        b.wait = b.every - WARN;
        b.cast = WARN;
        on('cast', { b });
      }
    }

    // ---------------------------------------------------------- one step
    function step() {
      if (G.over) return;
      G.t += DT;
      const reach = G.court - 24;
      G.targetX = clamp(G.targetX, -reach, reach);
      G.bx += clamp(G.targetX - G.bx, -BANK_SPEED * DT, BANK_SPEED * DT);
      for (const c of G.cols) {
        c.pop = Math.max(0, c.pop - DT * 4);
        c.lock = Math.max(0, c.lock - DT);
      }
      if (G.banner) {
        G.banner.t += DT;
        if (G.banner.t > (G.banner.bad ? 3.4 : 2.4)) G.banner = null;
      }
      G.flood = Math.max(0, G.flood - DT);
      G.reboot = Math.max(0, G.reboot - DT);
      G.fake = Math.max(0, G.fake - DT);
      bossStep();

      // The fork heats up while fed and cools when not.
      G.fedT += DT;
      if (G.fedT < FED_GRACE) G.heat = Math.min(1, G.heat + DT / P.ramp);
      else G.heat = Math.max(0, G.heat - DT / P.drain);

      // Terminals launch.
      const every = fireEvery();
      for (const l of G.terms) {
        l.flash = Math.max(0, l.flash - DT);
        l.pop = Math.max(0, l.pop - DT * 2);
        if (l.down > 0) {
          l.down = Math.max(0, l.down - DT);
          continue;
        }
        if (G.reboot > 0) continue;
        l.timer -= l.spin > 0 ? DT * 2 : DT;
        if (l.spin > 0) {
          l.spin -= DT;
          if (l.spin <= 0) {
            l.spin = 0;
            l.down = BREAK_TIME;
            on('broke', { l });
          }
        }
        if (l.timer > 0) continue;
        l.timer += every;
        const s = SLOTS[l.slot];
        const x = G.bx + s.x;
        const n = l.kind === 'tri' ? TRI : 1;
        for (let i = 0; i < n; i++) G.runners.push({ x: x + (i - (n - 1) / 2) * 8, z: s.z + 12 });
        G.stats.launched += n;
        l.flash = 0.14;
        on('launch', { l });
      }

      // Single scripts run to the fork, a side column, or into a crowd below the fork.
      let f = front();
      for (let i = G.runners.length - 1; i >= 0; i--) {
        const d = G.runners[i];
        const z0 = d.z;
        d.z += RUN_SPEED * DT;
        let gone = false;
        if (Math.abs(d.x) < CORR) {
          const back = G.crowd > 0 ? crowdBack() : f != null ? f : Infinity;
          if (back < GATE_Z + 1 && d.z >= back) {
            join(CROWD);
            gone = true;
          } else if (z0 < GATE_Z && d.z >= GATE_Z) {
            fork(d.x);
            gone = true;
          }
        } else if (z0 < GATE_Z && d.z >= GATE_Z) {
          feed(columnAt(d.x), d.x);
          gone = true;
        }
        if (gone || d.z > TOP_Z) {
          G.runners[i] = G.runners[G.runners.length - 1];
          G.runners.pop();
        }
      }

      // Copies run up to the back of the crowd (or straight into the enemy).
      f = front();
      for (let i = G.copies.length - 1; i >= 0; i--) {
        const c = G.copies[i];
        c.z += COPY_SPEED * DT;
        c.age += DT;
        const back = G.crowd > 0 ? crowdBack() : f != null ? f : GATE_Z + 300;
        if (c.z >= back) {
          join(c.n);
          G.copies[i] = G.copies[G.copies.length - 1];
          G.copies.pop();
        }
      }

      // Debuggers fire at whatever is in front, whether or not the crowd has reached it.
      if (G.lv.debugger > 0 && front() != null) {
        hurtFront(G.lv.debugger * DEBUG_SHARE * fireRate() * P.str * CROWD * DT);
        on('shots', { n: G.lv.debugger });
      }

      // The front. Scripts trade blows strength for strength: they spend themselves at SPEND a
      // second each, and every script spent takes its strength off the bugs. The whole crowd counts:
      // while only the front rows did, more terminals were worth nothing once the lane was full.
      f = front();
      G.contact = false;
      if (f != null && G.crowd > 0 && G.zB >= f - 0.5) {
        G.contact = true;
        if (G.bugs > 0) {
          G.spendAcc += SPEND * G.crowd * DT;
          const spent = Math.min(Math.floor(G.spendAcc), G.crowd);
          G.spendAcc -= Math.floor(G.spendAcc);
          if (spent) {
            G.crowd -= spent;
            hurtBugs(spent * P.str);
            on('clash', { spent });
          }
          // Tug of war in strength: a crowd stronger than the bugs' shove pushes them back, a
          // weaker one gives way.
          if (G.bugs > 0) {
            const pB = G.crowd * P.str;
            const pR = Math.max(1e-6, Math.min(G.bugs, COLS * 18) * tough() * G.cfg.push);
            const v = pB >= pR ? PUSH_SPEED * Math.min(1, (pB - pR) / pR) : -G.cfg.speed * slowed() * Math.min(1, ((pR - pB) / pR) * 2);
            G.zR = Math.min(PUSH_LIMIT, G.zR + v * DT);
            G.zB = G.zR;
          }
        } else {
          const b = G.boss;
          // A boss eats a fixed strength a second, so stronger scripts last longer.
          G.biteAcc += (bite() / P.str) * Math.min(1, G.crowd / BOSS_BITE) * DT;
          const k = Math.min(Math.floor(G.biteAcc), G.crowd);
          G.biteAcc -= Math.floor(G.biteAcc);
          G.crowd -= k;
          b.eat += DT;
          if (k) {
            on('bite', { k });
            hurtBoss(k * P.str);
          }
          if (b.alive && G.bugs === 0) {
            b.z -= b.speed * slowed() * (1 - Math.min(1, G.crowd / BOSS_HOLD)) * DT;
            G.zB = b.z;
          }
        }
      } else if (f != null) {
        if (G.bugs > 0) G.zR -= G.cfg.speed * slowed() * DT;
        else G.boss.z -= G.boss.speed * slowed() * DT;
        if (G.crowd > 0) G.zB = Math.min(G.zB + MARCH * DT, front());
      }
      if (G.bugs > 0 && G.boss) G.boss.z = G.zR + bugDepth() + 40;

      f = front();
      if (f == null) {
        if (mode === 'loop') nextWave();
        else finish('win');
      } else if (f <= LOSE_Z) finish('lose');
    }

    function nextWave() {
      G.wave += 1;
      G.cfg = loopWave(G.wave);
      spawn(G.cfg, Math.min(TOP_Z - 200, Math.max(START_Z, (G.crowd > 0 ? G.zB : 0) + 260)));
      G.banner = { text: `Loop ${G.wave}`, sub: G.boss ? `${G.boss.name} is behind this one` : 'The bugs keep coming', t: 0 };
      on('wave', { n: G.wave });
    }
    function finish(result) {
      G.over = result;
      if (result === 'win' && mode === 'sector') {
        G.bonus = Math.round(sectorValue() * CLEAR_BONUS);
        G.bits += G.bonus;
      }
      on('over', { result });
    }

    // ---------------------------------------------------------- the autopilot (demo and tests)
    function bot() {
      const f = front();
      const fire = Math.max(0.1, fireRate());
      const walk = G.bugs > 0 ? G.cfg.speed : G.boss ? G.boss.speed : 1;
      const secs = f == null ? 99 : (f - GATE_Z) / Math.max(1, walk);
      // Safe to spend while the front is far off, or while a big crowd holds it above the fork.
      const buffer = G.contact ? G.crowd / CROWD : 0;
      const room = f == null || f > GATE_Z + 80;
      const calm = secs > 40 || buffer > 300;
      const boss = G.boss && G.boss.alive ? G.boss : null;
      // With a crowd holding the line it can afford to save up longer, and it wants enough
      // strength a second to out-feed the boss it can see coming.
      const hungry = boss && fire * mult() * P.str < boss.chomp * 1.2;
      const patience = calm ? (hungry ? 10 : 6) : 2.4;
      const spare = room && (secs > 22 || buffer > 350);
      let aim = 0;
      let best = Infinity;
      for (const c of G.cols) {
        if (colState(c) !== 'open') continue;
        const t = c.left / fire;
        // How many seconds of launching each column is worth right now.
        let limit = 0;
        if (c.type === 'terminal' || c.type === 'overclock') limit = room && (secs > 20 || buffer > 300) ? patience : 0;
        else if (c.type === 'tricore') limit = room && (secs > 28 || buffer > 500) ? patience * 1.4 : 0;
        else if (c.type === 'miner') limit = spare ? patience * 0.5 : 0;
        else if (c.type === 'bomb') limit = f != null && (secs < 15 || G.contact) ? 2.5 : 0;
        else limit = spare ? patience * 0.8 : 0;
        if (t <= limit && t < best) {
          best = t;
          aim = c.x;
        }
      }
      G.targetX = aim;
    }
    let lazyT = -9;
    let lazyAim = 0;
    const policies = {
      bot,
      hold() {},
      center: () => (G.targetX = 0),
      left: () => (G.targetX = G.left[0].x),
      // Always feeding the cheapest open column.
      greedy() {
        let best = null;
        for (const c of G.cols) if (colState(c) === 'open' && (!best || c.left < best.left)) best = c;
        G.targetX = best ? best.x : 0;
      },
      // A slower, sloppier player: decides every 1.5 s and aims 20 units off.
      lazy() {
        if (G.t - lazyT >= 1.5) {
          bot();
          lazyAim = G.targetX + 20;
          lazyT = G.t;
        }
        G.targetX = lazyAim;
      },
      // For the title: fill the lane first, then go shopping.
      show() {
        if (G.crowd < 620 || !G.contact) G.targetX = 0;
        else bot();
      },
    };

    setColumns(G.cfg);
    for (let i = 0; i < P.start; i++) addTerminal();
    spawn(G.cfg, START_Z);

    return {
      G,
      step,
      policies,
      colState,
      columnAt,
      front,
      crowdBack,
      bugDepth,
      fireEvery,
      fireRate,
      mult,
      cleared,
      /** Scripts it takes to delete one bug. */
      perBug: () => tough() / P.str,
      /** Run up to `seconds` under a policy; stops when the run is over. */
      play(seconds, name = 'bot') {
        for (let i = Math.round(seconds / DT); i > 0 && !G.over; i--) {
          policies[name]();
          step();
        }
        return G;
      },
    };
  }

  Object.assign(CT, {
    DT,
    CORR,
    GATE_Z,
    LOSE_Z,
    TOP_Z,
    START_Z,
    COLS,
    SPZ,
    CROWD,
    MAX_TERMINALS,
    WARN,
    REBOOT_TIME,
    LOCK_TIME,
    colX,
    WARES,
    BOSSES,
    SECTORS,
    UPGRADES,
    UPGRADE,
    SLOTS,
    levelsOf,
    upgradePrice,
    upgradesAt,
    nextPick,
    loopWave,
    makeRun,
    clamp,
    rng,
  });
})();
